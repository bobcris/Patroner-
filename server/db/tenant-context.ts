/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Pool, PoolClient } from 'pg';
import { ALL_RLS_ENFORCED_TABLES, isValidUuid } from './constants';

export class TenantContextError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;

  constructor(errorCode: string, message: string, statusCode = 403) {
    super(message);
    this.name = 'TenantContextError';
    this.errorCode = errorCode;
    this.statusCode = statusCode;
  }
}

export interface TenantTransactionContext {
  readonly organizationId: string;
  readonly userId?: string | null;
}

/**
 * Single trusted transaction-scoped tenant context executor.
 *
 * Security guarantees:
 * 1. Validates `organizationId` as a strict UUID before beginning the transaction.
 * 2. Opens an explicit `BEGIN` transaction on a checked-out pooled client.
 * 3. Sets transaction-local PostgreSQL GUCs (`set_config(..., true)` === `SET LOCAL`):
 *    - `app.current_org_id`
 *    - `app.current_user_id`
 * 4. Executes `fn(client)` inside that isolated transaction so PostgreSQL `FORCE ROW LEVEL SECURITY`
 *    enforces tenant boundaries independent of application WHERE clauses.
 * 5. Commits on success or rolls back on error — automatically clearing all `SET LOCAL` values
 *    before the pooled connection is returned, preventing cross-request context bleed.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  ctx: TenantTransactionContext,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!ctx.organizationId || typeof ctx.organizationId !== 'string') {
    throw new TenantContextError(
      'TENANT_CONTEXT_MISSING',
      'Active organization context is required for tenant-scoped database access.',
      403
    );
  }
  if (!isValidUuid(ctx.organizationId)) {
    throw new TenantContextError(
      'TENANT_CONTEXT_INVALID',
      'Organization identifier is not a valid UUID.',
      400
    );
  }
  if (ctx.userId !== undefined && ctx.userId !== null && !isValidUuid(ctx.userId)) {
    throw new TenantContextError(
      'INVALID_USER_CONTEXT',
      'User identifier is not a valid UUID.',
      400
    );
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_org_id', $1, true)`, [ctx.organizationId]);
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [ctx.userId ?? '']);
    await client.query(`SELECT set_config('app.auth_lookup_user_id', '', true)`);
    await client.query(`SELECT set_config('app.audit_scope', '', true)`);

    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore secondary rollback failure; original error takes precedence
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transaction helper strictly for resolving an authenticated user's own organization memberships
 * during login / session lookup, without opening any Dataset Atelier tables.
 */
export async function withAuthLookupTransaction<T>(
  pool: Pool,
  userId: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!isValidUuid(userId)) {
    throw new TenantContextError('INVALID_USER_CONTEXT', 'Invalid user UUID.', 400);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_org_id', '', true)`);
    await client.query(`SELECT set_config('app.auth_lookup_user_id', $1, true)`, [userId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Transaction helper strictly for global platform-plane audit events (`organization_id IS NULL`).
 * Does NOT set `app.current_org_id`, so all tenant-owned tables remain fail-closed (0 rows).
 */
export async function withPlatformAuditTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_org_id', '', true)`);
    await client.query(`SELECT set_config('app.audit_scope', 'platform', true)`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

export interface RlsTableAuditEntry {
  readonly tableName: string;
  readonly rlsEnabled: boolean;
  readonly rlsForced: boolean;
  readonly policyCount: number;
}

/**
 * Audits PostgreSQL `pg_class` & `pg_policies` to verify that EVERY required tenant-owned table
 * has both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` active with explicit policies.
 */
export async function verifyRlsEnforcement(
  clientOrPool: Pool | PoolClient
): Promise<{
  readonly ok: boolean;
  readonly tables: readonly RlsTableAuditEntry[];
  readonly violations: readonly string[];
}> {
  const res = await clientOrPool.query<{
    relname: string;
    relrowsecurity: boolean;
    relforcerowsecurity: boolean;
    policy_count: string;
  }>(
    `SELECT
       c.relname,
       c.relrowsecurity,
       c.relforcerowsecurity,
       (SELECT COUNT(*)::text FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policy_count
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relname = ANY($1::text[])
     ORDER BY c.relname`,
    [Array.from(ALL_RLS_ENFORCED_TABLES)]
  );

  const byName = new Map(res.rows.map(r => [r.relname, r]));
  const tables: RlsTableAuditEntry[] = [];
  const violations: string[] = [];

  for (const expectedTable of ALL_RLS_ENFORCED_TABLES) {
    const row = byName.get(expectedTable);
    if (!row) {
      tables.push({
        tableName: expectedTable,
        rlsEnabled: false,
        rlsForced: false,
        policyCount: 0
      });
      violations.push(`Missing table "${expectedTable}".`);
      continue;
    }

    const entry: RlsTableAuditEntry = {
      tableName: expectedTable,
      rlsEnabled: Boolean(row.relrowsecurity),
      rlsForced: Boolean(row.relforcerowsecurity),
      policyCount: Number(row.policy_count)
    };
    tables.push(entry);

    if (!entry.rlsEnabled) {
      violations.push(`Table "${expectedTable}" does not have ENABLE ROW LEVEL SECURITY.`);
    }
    if (!entry.rlsForced) {
      violations.push(`Table "${expectedTable}" does not have FORCE ROW LEVEL SECURITY.`);
    }
    if (entry.policyCount === 0) {
      violations.push(`Table "${expectedTable}" has 0 RLS policies defined.`);
    }
  }

  return {
    ok: violations.length === 0,
    tables,
    violations
  };
}
