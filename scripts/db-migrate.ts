/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import type { Pool } from 'pg';
import { runMigrationsUp } from '../server/db/migrator';
import {
  UnsafeDatabaseRoleError,
  assertAppRoleLeastPrivilege,
  createPostgresPool,
  grantLeastPrivilegeAppPermissions,
  isValidPostgresIdentifier,
  resolveMigratorPoolConfigFromEnv,
  resolvePostgresPoolConfigFromEnv
} from '../server/db/pool';
import { verifyRlsEnforcement } from '../server/db/tenant-context';

export interface BootstrapAndMigrateResult {
  readonly appRole: string;
  readonly roleCreated: boolean;
  readonly grantedSetRoleTo: string | null;
  readonly appliedNow: readonly string[];
  readonly alreadyApplied: readonly string[];
  readonly runtimeVerification: {
    readonly currentUser: string;
    readonly sessionUser: string;
    readonly serverVersion: string;
    readonly serverVersionNum: number;
    readonly leastPrivilegeVerified: boolean;
    readonly rlsTablesVerified: number;
    readonly rlsPoliciesVerified: number;
    readonly schemaMigrationsDenied: boolean;
    readonly auditEventsDeleteDenied: boolean;
  } | null;
}

/**
 * Idempotently provisions the dedicated least-privilege `patroner_app` role,
 * applies PF-02 versioned migrations (0001..0004), grants strict table-level permissions,
 * and verifies runtime least-privilege + FORCE RLS enforcement.
 */
export async function bootstrapRolesAndMigrate(
  migratorPool: Pool,
  options: {
    readonly appRole?: string;
    readonly grantSetRoleToUser?: string | null;
    readonly runtimePool?: Pool | null;
  } = {}
): Promise<BootstrapAndMigrateResult> {
  const appRole = (options.appRole ?? 'patroner_app').trim();
  if (!isValidPostgresIdentifier(appRole)) {
    throw new UnsafeDatabaseRoleError(`Invalid PostgreSQL application role identifier "${appRole}".`);
  }

  const grantTarget = options.grantSetRoleToUser?.trim() || null;
  if (grantTarget && !isValidPostgresIdentifier(grantTarget)) {
    throw new UnsafeDatabaseRoleError(`Invalid PostgreSQL login user identifier "${grantTarget}".`);
  }

  // 1. Idempotently create dedicated least-privilege app role (NOLOGIN NOSUPERUSER NOBYPASSRLS)
  const existingRole = await migratorPool.query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles WHERE rolname = $1`,
    [appRole]
  );
  let roleCreated = false;
  if (existingRole.rows.length === 0) {
    await migratorPool.query(
      `CREATE ROLE ${appRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
    );
    roleCreated = true;
  }

  // 2. Allow platform login user (e.g., Cloud SQL SQL_USER) to drop privileges via SET ROLE / -c role=...
  let grantedSetRoleTo: string | null = null;
  if (grantTarget && grantTarget !== appRole) {
    await migratorPool.query(
      `GRANT ${appRole} TO ${grantTarget} WITH INHERIT FALSE, SET TRUE`
    );
    grantedSetRoleTo = grantTarget;
  }

  // 3. Apply versioned PF-02 SQL migrations transactionally with SHA-256 verification
  const { appliedNow, alreadyApplied } = await runMigrationsUp(migratorPool);

  // 4. Grant strict least-privilege DML permissions (zero grants on schema_migrations; SELECT/INSERT only on append-only)
  await grantLeastPrivilegeAppPermissions(migratorPool, appRole);

  // 5. Explicitly revoke schema_migrations from appRole & PUBLIC as defense-in-depth
  await migratorPool.query(`REVOKE ALL ON TABLE schema_migrations FROM PUBLIC, ${appRole}`);

  // 6. Verify runtime role security & FORCE RLS if runtime pool is provided
  let runtimeVerification: BootstrapAndMigrateResult['runtimeVerification'] = null;
  if (options.runtimePool) {
    const roleInfo = await assertAppRoleLeastPrivilege(options.runtimePool);
    const rlsAudit = await verifyRlsEnforcement(options.runtimePool);
    if (!rlsAudit.ok) {
      throw new Error(`RLS verification failed: ${rlsAudit.violations.join('; ')}`);
    }

    // Negative check 1: patroner_app must be denied SELECT on schema_migrations (42501)
    let schemaMigrationsDenied = false;
    try {
      await options.runtimePool.query(`SELECT 1 FROM schema_migrations LIMIT 1`);
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42501') {
        schemaMigrationsDenied = true;
      } else {
        throw err;
      }
    }
    if (!schemaMigrationsDenied) {
      throw new UnsafeDatabaseRoleError(
        `Runtime role "${roleInfo.currentUser}" was unexpectedly permitted to read schema_migrations.`
      );
    }

    // Negative check 2: patroner_app must be denied DELETE on append-only audit_events (42501)
    let auditEventsDeleteDenied = false;
    try {
      await options.runtimePool.query(`DELETE FROM audit_events WHERE FALSE`);
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42501') {
        auditEventsDeleteDenied = true;
      } else {
        throw err;
      }
    }
    if (!auditEventsDeleteDenied) {
      throw new UnsafeDatabaseRoleError(
        `Runtime role "${roleInfo.currentUser}" was unexpectedly permitted to DELETE from append-only table audit_events.`
      );
    }

    const totalPolicies = rlsAudit.tables.reduce((acc, t) => acc + t.policyCount, 0);
    runtimeVerification = {
      currentUser: roleInfo.currentUser,
      sessionUser: roleInfo.sessionUser,
      serverVersion: roleInfo.serverVersion,
      serverVersionNum: roleInfo.serverVersionNum,
      leastPrivilegeVerified: roleInfo.leastPrivilegeVerified,
      rlsTablesVerified: rlsAudit.tables.length,
      rlsPoliciesVerified: totalPolicies,
      schemaMigrationsDenied,
      auditEventsDeleteDenied
    };
  }

  return {
    appRole,
    roleCreated,
    grantedSetRoleTo,
    appliedNow,
    alreadyApplied,
    runtimeVerification
  };
}

async function main(): Promise<void> {
  const migratorConfig = resolveMigratorPoolConfigFromEnv(process.env);
  if (!migratorConfig) {
    process.stderr.write(
      'Missing migrator database configuration. Provide PATRONER_MIGRATOR_DATABASE_URL or SQL_HOST/SQL_DB_NAME/SQL_ADMIN_USER/SQL_ADMIN_PASSWORD.\n'
    );
    process.exit(1);
  }

  const appRole = (process.env.PATRONER_DB_ROLE ?? 'patroner_app').trim();
  const grantTarget = process.env.SQL_USER?.trim() || null;
  const runtimeConfig = resolvePostgresPoolConfigFromEnv(process.env, { mode: 'development' });

  const migratorPool = createPostgresPool(migratorConfig);
  const runtimePool = runtimeConfig ? createPostgresPool(runtimeConfig) : null;

  try {
    const result = await bootstrapRolesAndMigrate(migratorPool, {
      appRole,
      grantSetRoleToUser: grantTarget,
      runtimePool
    });
    process.stdout.write(JSON.stringify({ ok: true, ...result }, null, 2) + '\n');
  } finally {
    await Promise.allSettled([
      migratorPool.end(),
      ...(runtimePool ? [runtimePool.end()] : [])
    ]);
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  process.argv[1].endsWith('db-migrate.ts');

if (isEntrypoint) {
  main().catch(err => {
    process.stderr.write(
      `Migration failed: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  });
}
