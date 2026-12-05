/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { APPEND_ONLY_TABLES } from './constants';

export interface PostgresRoleVerification {
  readonly currentUser: string;
  readonly isSuperuser: boolean;
  readonly canBypassRls: boolean;
  readonly serverVersionNum: number;
  readonly serverVersion: string;
  readonly leastPrivilegeVerified: boolean;
}

export class UnsafeDatabaseRoleError extends Error {
  readonly code = 'UNSAFE_DATABASE_ROLE' as const;

  constructor(message: string) {
    super(message);
    this.name = 'UnsafeDatabaseRoleError';
  }
}

export function createPostgresPool(config: string | PoolConfig): Pool {
  if (typeof config === 'string') {
    return new Pool({
      connectionString: config,
      max: 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000
    });
  }
  return new Pool({
    max: 10,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
    ...config
  });
}

/**
 * Verifies that the active PostgreSQL connection:
 * 1. Runs PostgreSQL 16+ (server_version_num >= 160000).
 * 2. Connects as a least-privilege application role (NOT superuser and NOT BYPASSRLS).
 */
export async function inspectPostgresRoleSecurity(
  clientOrPool: Pool | PoolClient
): Promise<PostgresRoleVerification> {
  const res = await clientOrPool.query<{
    current_user: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    server_version_num: string;
    server_version: string;
  }>(
    `SELECT
       current_user,
       r.rolsuper,
       r.rolbypassrls,
       current_setting('server_version_num') AS server_version_num,
       current_setting('server_version') AS server_version
     FROM pg_roles r
     WHERE r.rolname = current_user`
  );
  const row = res.rows[0];
  if (!row) {
    throw new UnsafeDatabaseRoleError('Unable to inspect current PostgreSQL role privileges.');
  }
  const versionNum = Number(row.server_version_num);
  return {
    currentUser: row.current_user,
    isSuperuser: Boolean(row.rolsuper),
    canBypassRls: Boolean(row.rolbypassrls),
    serverVersionNum: versionNum,
    serverVersion: row.server_version,
    leastPrivilegeVerified: !row.rolsuper && !row.rolbypassrls && versionNum >= 160000
  };
}

export async function assertAppRoleLeastPrivilege(
  clientOrPool: Pool | PoolClient
): Promise<PostgresRoleVerification> {
  const info = await inspectPostgresRoleSecurity(clientOrPool);
  if (info.serverVersionNum < 160000) {
    throw new UnsafeDatabaseRoleError(
      `PostgreSQL 16+ required; connected server reported version "${info.serverVersion}".`
    );
  }
  if (info.isSuperuser) {
    throw new UnsafeDatabaseRoleError(
      `Application connection role "${info.currentUser}" has SUPERUSER privilege; runtime connections must use a least-privilege role without SUPERUSER.`
    );
  }
  if (info.canBypassRls) {
    throw new UnsafeDatabaseRoleError(
      `Application connection role "${info.currentUser}" has BYPASSRLS privilege; runtime connections must NEVER bypass Row-Level Security.`
    );
  }
  return info;
}

const VALID_PG_IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Grants least-privilege DML permissions to the application database role (e.g. `patroner_app`).
 * - Grants SELECT, INSERT, UPDATE, DELETE on mutable operational tables.
 * - Grants SELECT, INSERT ONLY (NO UPDATE, NO DELETE) on append-only tables (`audit_events`,
 *   `garment_history_entries`, `dataset_snapshots`).
 * - Grants NO DDL (CREATE/DROP/ALTER) and NO BYPASSRLS/SUPERUSER privileges.
 */
export async function grantLeastPrivilegeAppPermissions(
  migratorClient: Pool | PoolClient,
  appRoleName = 'patroner_app'
): Promise<void> {
  if (!VALID_PG_IDENT.test(appRoleName)) {
    throw new Error(`Invalid PostgreSQL role identifier "${appRoleName}".`);
  }

  const mutableTables = [
    'organizations',
    'users',
    'user_oidc_identities',
    'organization_memberships',
    'membership_role_assignments',
    'auth_sessions',
    'break_glass_grants',
    'purged_organizations_tombstone',
    'datasets',
    'dataset_category_counters',
    'collections',
    'garments',
    'evidence_images',
    'technical_patterns',
    'review_assignments',
    'annotations',
    'adjudications',
    'ai_suggestions',
    'graph_custom_edges',
    'graph_layouts',
    'benchmark_partitions',
    'benchmark_runs'
  ];

  await migratorClient.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
  await migratorClient.query(`GRANT USAGE ON SCHEMA public TO ${appRoleName}`);
  await migratorClient.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${mutableTables.join(', ')} TO ${appRoleName}`
  );
  await migratorClient.query(
    `REVOKE ALL ON TABLE ${APPEND_ONLY_TABLES.join(', ')} FROM ${appRoleName}`
  );
  await migratorClient.query(
    `GRANT SELECT, INSERT ON TABLE ${APPEND_ONLY_TABLES.join(', ')} TO ${appRoleName}`
  );
  await migratorClient.query(
    `GRANT USAGE, SELECT ON SEQUENCE audit_events_seq_id_seq TO ${appRoleName}`
  );
  await migratorClient.query(
    `GRANT EXECUTE ON FUNCTION app_current_org_id(), app_auth_lookup_user_id() TO ${appRoleName}`
  );
}
