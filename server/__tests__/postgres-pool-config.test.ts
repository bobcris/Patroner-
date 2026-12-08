/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Pool } from 'pg';
import {
  UnsafeDatabaseRoleError,
  assertAppRoleLeastPrivilege,
  isValidPostgresIdentifier,
  resolveMigratorPoolConfigFromEnv,
  resolvePostgresPoolConfigFromEnv
} from '../db/pool';

function makeMockPool(row: {
  current_user: string;
  session_user: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
  has_read_all_data: boolean;
  has_write_all_data: boolean;
  server_version_num: string;
  server_version: string;
}): Pool {
  return {
    query: async () => ({ rows: [row] })
  } as unknown as Pool;
}

describe('PF-02 Cloud SQL Pool Config Resolution & Least-Privilege Role Guards', () => {
  it('resolves Cloud SQL SQL_* variables using Object Method and drops privileges to patroner_app by default', () => {
    const cfg = resolvePostgresPoolConfigFromEnv(
      {
        SQL_HOST: '/cloudsql/impactful-glass-nxq1s:europe-west1:ai-studio-b034f96f',
        SQL_DB_NAME: 'cloud_sql_development_database',
        SQL_USER: 'ai_studio_app_user',
        SQL_PASSWORD: 'ephemeral_dev_value'
      },
      { mode: 'development' }
    );

    assert.ok(cfg);
    assert.equal(cfg.connectionString, undefined);
    assert.equal(cfg.host, '/cloudsql/impactful-glass-nxq1s:europe-west1:ai-studio-b034f96f');
    assert.equal(cfg.database, 'cloud_sql_development_database');
    assert.equal(cfg.user, 'ai_studio_app_user');
    assert.equal(cfg.password, 'ephemeral_dev_value');
    assert.equal(cfg.options, '-c role=patroner_app');
  });

  it('prefers PATRONER_DATABASE_URL over SQL_* and prefers dedicated PATRONER_DB_USER over SQL_USER', () => {
    const urlCfg = resolvePostgresPoolConfigFromEnv(
      {
        PATRONER_DATABASE_URL: 'postgresql://patroner_app:pw@127.0.0.1:5432/patroner',
        SQL_HOST: '/cloudsql/ignored',
        SQL_DB_NAME: 'ignored',
        SQL_USER: 'ai_studio_app_user',
        SQL_PASSWORD: 'ignored'
      },
      { mode: 'production' }
    );
    assert.deepEqual(urlCfg, {
      connectionString: 'postgresql://patroner_app:pw@127.0.0.1:5432/patroner'
    });

    const dedicatedCfg = resolvePostgresPoolConfigFromEnv(
      {
        SQL_HOST: '/cloudsql/proj:region:inst',
        SQL_DB_NAME: 'patroner_prod',
        PATRONER_DB_USER: 'patroner_app',
        PATRONER_DB_PASSWORD: 'dedicated_pw',
        SQL_USER: 'ai_studio_app_user',
        SQL_PASSWORD: 'ignored'
      },
      { mode: 'production' }
    );
    assert.ok(dedicatedCfg);
    assert.equal(dedicatedCfg.user, 'patroner_app');
    assert.equal(dedicatedCfg.password, 'dedicated_pw');
    assert.equal(dedicatedCfg.options, undefined);
  });

  it('never implicitly attaches SQL_* or PATRONER_DATABASE_URL in test mode unless explicitly passed', () => {
    const testCfg = resolvePostgresPoolConfigFromEnv(
      {
        PATRONER_DATABASE_URL: 'postgresql://patroner_app:pw@127.0.0.1:5432/patroner',
        SQL_HOST: '/cloudsql/proj:region:inst',
        SQL_DB_NAME: 'cloud_sql_development_database',
        SQL_USER: 'ai_studio_app_user',
        SQL_PASSWORD: 'pw'
      },
      { mode: 'test' }
    );
    assert.equal(testCfg, null);

    const explicitTestCfg = resolvePostgresPoolConfigFromEnv(
      { SQL_HOST: '/cloudsql/ignored' },
      { mode: 'test', databaseUrl: 'postgresql://patroner_app:pw@127.0.0.1:5432/patroner_test' }
    );
    assert.deepEqual(explicitTestCfg, {
      connectionString: 'postgresql://patroner_app:pw@127.0.0.1:5432/patroner_test'
    });
  });

  it('rejects invalid PATRONER_DB_ROLE identifiers to prevent PostgreSQL startup option injection', () => {
    assert.equal(isValidPostgresIdentifier('patroner_app'), true);
    assert.equal(isValidPostgresIdentifier('patroner_app; DROP TABLE users'), false);
    assert.equal(isValidPostgresIdentifier('-c superuser=on'), false);

    assert.throws(
      () =>
        resolvePostgresPoolConfigFromEnv({
          SQL_HOST: '/cloudsql/proj:region:inst',
          SQL_DB_NAME: 'db',
          SQL_USER: 'ai_studio_app_user',
          SQL_PASSWORD: 'pw',
          PATRONER_DB_ROLE: 'patroner_app -c session_replication_role=replica'
        }),
      UnsafeDatabaseRoleError
    );
  });

  it('resolves migrator pool strictly from PATRONER_MIGRATOR_DATABASE_URL or SQL_ADMIN_* credentials', () => {
    const adminCfg = resolveMigratorPoolConfigFromEnv({
      SQL_HOST: '/cloudsql/proj:region:inst',
      SQL_DB_NAME: 'cloud_sql_development_database',
      SQL_ADMIN_USER: 'ai_studio_admin',
      SQL_ADMIN_PASSWORD: 'admin_pw',
      SQL_USER: 'ai_studio_app_user',
      SQL_PASSWORD: 'app_pw'
    });
    assert.ok(adminCfg);
    assert.equal(adminCfg.user, 'ai_studio_admin');
    assert.equal(adminCfg.password, 'admin_pw');
    assert.equal(adminCfg.host, '/cloudsql/proj:region:inst');
    assert.equal(adminCfg.database, 'cloud_sql_development_database');

    const missingAdmin = resolveMigratorPoolConfigFromEnv({
      SQL_HOST: '/cloudsql/proj:region:inst',
      SQL_DB_NAME: 'cloud_sql_development_database',
      SQL_USER: 'ai_studio_app_user',
      SQL_PASSWORD: 'app_pw'
    });
    assert.equal(missingAdmin, null);
  });

  it('accepts least-privilege patroner_app and rejects pg_read_all_data, pg_write_all_data, SUPERUSER, BYPASSRLS, and PG < 16', async () => {
    const ok = await assertAppRoleLeastPrivilege(
      makeMockPool({
        current_user: 'patroner_app',
        session_user: 'ai_studio_app_user',
        rolsuper: false,
        rolbypassrls: false,
        has_read_all_data: false,
        has_write_all_data: false,
        server_version_num: '180006',
        server_version: '18.6'
      })
    );
    assert.equal(ok.currentUser, 'patroner_app');
    assert.equal(ok.sessionUser, 'ai_studio_app_user');
    assert.equal(ok.leastPrivilegeVerified, true);

    await assert.rejects(
      () =>
        assertAppRoleLeastPrivilege(
          makeMockPool({
            current_user: 'ai_studio_app_user',
            session_user: 'ai_studio_app_user',
            rolsuper: false,
            rolbypassrls: false,
            has_read_all_data: true,
            has_write_all_data: true,
            server_version_num: '180006',
            server_version: '18.6'
          })
        ),
      UnsafeDatabaseRoleError
    );

    await assert.rejects(
      () =>
        assertAppRoleLeastPrivilege(
          makeMockPool({
            current_user: 'patroner_app',
            session_user: 'patroner_app',
            rolsuper: false,
            rolbypassrls: true,
            has_read_all_data: false,
            has_write_all_data: false,
            server_version_num: '160016',
            server_version: '16.16'
          })
        ),
      UnsafeDatabaseRoleError
    );

    await assert.rejects(
      () =>
        assertAppRoleLeastPrivilege(
          makeMockPool({
            current_user: 'patroner_app',
            session_user: 'patroner_app',
            rolsuper: false,
            rolbypassrls: false,
            has_read_all_data: false,
            has_write_all_data: false,
            server_version_num: '150008',
            server_version: '15.8'
          })
        ),
      UnsafeDatabaseRoleError
    );
  });

  it('defers DB privilege check during startup without blocking port bind and fails closed on /api for unsafe roles', async () => {
    const { startServer } = await import('../../server');
    let queryCount = 0;
    const unsafeMockPool = {
      query: async () => {
        queryCount += 1;
        return {
          rows: [
            {
              current_user: 'ai_studio_app_user',
              session_user: 'ai_studio_app_user',
              rolsuper: false,
              rolbypassrls: false,
              has_read_all_data: true,
              has_write_all_data: true,
              server_version_num: '180006',
              server_version: '18.6'
            }
          ]
        };
      }
    } as unknown as Pool;

    const handle = await startServer(0, {
      mode: 'test',
      postgresPool: unsafeMockPool,
      deferDatabasePrivilegeCheck: true
    });

    try {
      // Zero DB queries executed during server startup / port binding
      assert.equal(queryCount, 0);

      // /healthz succeeds immediately without touching DB
      const healthRes = await fetch(`http://127.0.0.1:${handle.port}/healthz`);
      assert.equal(healthRes.status, 200);
      assert.equal(queryCount, 0);

      // First /api request runs the fail-closed check and rejects unsafe role with 503
      const apiRes = await fetch(`http://127.0.0.1:${handle.port}/api/v1/auth/bootstrap-status`);
      assert.equal(apiRes.status, 503);
      const body = (await apiRes.json()) as { ok: boolean; errorCode: string };
      assert.equal(body.ok, false);
      assert.equal(body.errorCode, 'UNSAFE_DATABASE_ROLE');
      assert.equal(queryCount, 1);
    } finally {
      await handle.close();
    }
  });
});
