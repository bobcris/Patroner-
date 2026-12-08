/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { APPEND_ONLY_TABLES } from './constants';

export interface PostgresRoleVerification {
  readonly currentUser: string;
  readonly sessionUser: string;
  readonly isSuperuser: boolean;
  readonly canBypassRls: boolean;
  readonly hasReadAllData: boolean;
  readonly hasWriteAllData: boolean;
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

const VALID_PG_IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

export function isValidPostgresIdentifier(name: string): boolean {
  return VALID_PG_IDENT.test(name);
}

/**
 * Resolves runtime PostgreSQL `PoolConfig` from environment variables.
 *
 * Precedence:
 * 1. Explicit `databaseUrl` override or `PATRONER_DATABASE_URL` (standard external/CI PostgreSQL).
 * 2. Object Method using `SQL_HOST` + `SQL_DB_NAME` + dedicated `PATRONER_DB_USER` / `PATRONER_DB_PASSWORD`.
 * 3. Object Method using AI Studio Cloud SQL `SQL_HOST` + `SQL_DB_NAME` + `SQL_USER` + `SQL_PASSWORD`,
 *    dropping privileges immediately on connect via `-c role=<patroner_app>` so runtime queries
 *    never inherit `pg_read_all_data` / `pg_write_all_data`.
 */
export function resolvePostgresPoolConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
  options: { readonly databaseUrl?: string; readonly mode?: 'development' | 'production' | 'test' } = {}
): PoolConfig | null {
  const explicitUrl = options.databaseUrl?.trim();
  if (explicitUrl) {
    return { connectionString: explicitUrl };
  }
  if (options.mode === 'test') {
    return null;
  }

  const envUrl = env.PATRONER_DATABASE_URL?.trim();
  if (envUrl) {
    return { connectionString: envUrl };
  }

  const sqlHost = env.SQL_HOST?.trim();
  const sqlDbName = env.SQL_DB_NAME?.trim();
  if (!sqlHost || !sqlDbName) {
    return null;
  }

  // Prefer dedicated direct-login runtime credentials if explicitly provided
  const dedicatedUser = env.PATRONER_DB_USER?.trim();
  const dedicatedPassword = env.PATRONER_DB_PASSWORD;
  if (dedicatedUser && dedicatedPassword !== undefined && dedicatedPassword.length > 0) {
    return {
      host: sqlHost,
      database: sqlDbName,
      user: dedicatedUser,
      password: dedicatedPassword,
      max: 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 15_000
    };
  }

  // Cloud SQL Auth Proxy Unix socket / Object Method using platform-injected SQL_* credentials
  const sqlUser = env.SQL_USER?.trim();
  const sqlPassword = env.SQL_PASSWORD;
  if (sqlUser && sqlPassword !== undefined && sqlPassword.length > 0) {
    const targetAppRole = (env.PATRONER_DB_ROLE ?? 'patroner_app').trim();
    if (targetAppRole.length > 0 && !VALID_PG_IDENT.test(targetAppRole)) {
      throw new UnsafeDatabaseRoleError(
        `Invalid PATRONER_DB_ROLE identifier "${targetAppRole}".`
      );
    }
    return {
      host: sqlHost,
      database: sqlDbName,
      user: sqlUser,
      password: sqlPassword,
      // Drop privileges to least-privilege patroner_app role on every connection when connecting via platform SQL_USER
      ...(targetAppRole.length > 0 && targetAppRole !== sqlUser
        ? { options: `-c role=${targetAppRole}` }
        : {}),
      max: 10,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 15_000
    };
  }

  return null;
}

/**
 * Resolves schema-migrator / DDL-owner `PoolConfig` for CLI migration execution ONLY.
 * Never call from runtime HTTP request paths.
 */
export function resolveMigratorPoolConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): PoolConfig | null {
  const migratorUrl = env.PATRONER_MIGRATOR_DATABASE_URL?.trim();
  if (migratorUrl) {
    return { connectionString: migratorUrl };
  }
  const sqlHost = env.SQL_HOST?.trim();
  const sqlDbName = env.SQL_DB_NAME?.trim();
  const adminUser = env.SQL_ADMIN_USER?.trim();
  const adminPassword = env.SQL_ADMIN_PASSWORD;
  if (sqlHost && sqlDbName && adminUser && adminPassword !== undefined && adminPassword.length > 0) {
    return {
      host: sqlHost,
      database: sqlDbName,
      user: adminUser,
      password: adminPassword,
      max: 4,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 15_000
    };
  }
  return null;
}

export function createPostgresPool(config: string | PoolConfig): Pool {
  const pool =
    typeof config === 'string'
      ? new Pool({
          connectionString: config,
          max: 10,
          idleTimeoutMillis: 15_000,
          connectionTimeoutMillis: 15_000
        })
      : new Pool({
          max: 10,
          idleTimeoutMillis: 15_000,
          connectionTimeoutMillis: 15_000,
          ...config
        });

  // Prevent unhandled pool-level idle client errors (e.g., Cloud SQL scale-to-zero disconnects) from crashing the server
  pool.on('error', err => {
    process.stderr.write(
      `Unexpected error on idle PostgreSQL pool client: ${err instanceof Error ? err.message : String(err)}\n`
    );
  });

  return pool;
}

/**
 * Verifies that the active PostgreSQL connection:
 * 1. Runs PostgreSQL 16+ (server_version_num >= 160000).
 * 2. Connects as a least-privilege application role (NOT superuser, NOT BYPASSRLS,
 *    and NOT granted `pg_read_all_data` or `pg_write_all_data` which would defeat table-level GRANT isolation).
 */
export async function inspectPostgresRoleSecurity(
  clientOrPool: Pool | PoolClient
): Promise<PostgresRoleVerification> {
  const res = await clientOrPool.query<{
    current_user: string;
    session_user: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    has_read_all_data: boolean;
    has_write_all_data: boolean;
    server_version_num: string;
    server_version: string;
  }>(
    `SELECT
       current_user,
       session_user,
       r.rolsuper,
       r.rolbypassrls,
       pg_has_role(current_user, 'pg_read_all_data', 'USAGE') AS has_read_all_data,
       pg_has_role(current_user, 'pg_write_all_data', 'USAGE') AS has_write_all_data,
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
  const isSuperuser = Boolean(row.rolsuper);
  const canBypassRls = Boolean(row.rolbypassrls);
  const hasReadAllData = Boolean(row.has_read_all_data);
  const hasWriteAllData = Boolean(row.has_write_all_data);
  return {
    currentUser: row.current_user,
    sessionUser: row.session_user,
    isSuperuser,
    canBypassRls,
    hasReadAllData,
    hasWriteAllData,
    serverVersionNum: versionNum,
    serverVersion: row.server_version,
    leastPrivilegeVerified:
      !isSuperuser && !canBypassRls && !hasReadAllData && !hasWriteAllData && versionNum >= 160000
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
  if (info.hasReadAllData || info.hasWriteAllData) {
    throw new UnsafeDatabaseRoleError(
      `Application connection role "${info.currentUser}" holds broad data privileges (pg_read_all_data=${info.hasReadAllData}, pg_write_all_data=${info.hasWriteAllData}); runtime connections must drop to a dedicated least-privilege role (e.g., patroner_app) without all-table data grants.`
    );
  }
  return info;
}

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
