/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Pool } from 'pg';
import { runMigrationsUp } from '../../db/migrator';
import {
  assertAppRoleLeastPrivilege,
  createPostgresPool,
  grantLeastPrivilegeAppPermissions
} from '../../db/pool';

const PG_BIN_DIR = '/usr/lib/postgresql/16/bin';

export interface EphemeralPgCluster {
  readonly port: number;
  readonly dataDir: string;
  readonly socketDir: string;
  readonly superuserDatabaseUrl: string;
  readonly migratorDatabaseUrl: string;
  readonly appDatabaseUrl: string;
  readonly superuserPool: Pool;
  readonly migratorPool: Pool;
  readonly appPool: Pool;
  readonly createAppPool: (maxConnections?: number) => Pool;
  readonly close: () => Promise<void>;
}

function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Failed to allocate ephemeral TCP port for PostgreSQL test cluster.'));
        return;
      }
      const port = addr.port;
      server.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

function runAsPgUser(command: string): string {
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (isRoot) {
    return execFileSync('su', ['-s', '/bin/sh', 'appuser', '-c', command], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
  }
  return execFileSync('/bin/sh', ['-c', command], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function chownToPgUserIfRoot(targetPath: string): void {
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (isRoot) {
    execFileSync('chown', ['-R', 'appuser:appuser', targetPath]);
  }
}

/**
 * Starts a real ephemeral PostgreSQL 16.16 cluster on an isolated local port,
 * creates distinct `patroner_migrator` (DDL owner) and `patroner_app`
 * (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`) roles,
 * applies versioned PF-02 migrations `0001`–`0004`, and verifies least-privilege posture.
 */
export async function startEphemeralPg16Cluster(): Promise<EphemeralPgCluster> {
  if (!fs.existsSync(path.join(PG_BIN_DIR, 'initdb'))) {
    throw new Error(`PostgreSQL 16 binaries not found at ${PG_BIN_DIR}.`);
  }

  const port = await allocateFreePort();
  const suffix = crypto.randomBytes(6).toString('hex');
  const rootDir = path.join(os.tmpdir(), `patroner-pg16-${suffix}`);
  const dataDir = path.join(rootDir, 'data');
  const socketDir = path.join(rootDir, 'sock');
  const logFile = path.join(rootDir, 'postgres.log');

  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(socketDir, { recursive: true, mode: 0o755 });
  chownToPgUserIfRoot(rootDir);

  runAsPgUser(
    `${PG_BIN_DIR}/initdb -D '${dataDir}' -U postgres --auth=trust --encoding=UTF8 --locale=C`
  );

  // Listen exclusively on 127.0.0.1 ephemeral port with fast fsync=off for isolated test speed
  fs.appendFileSync(
    path.join(dataDir, 'postgresql.conf'),
    [
      `listen_addresses = '127.0.0.1'`,
      `port = ${port}`,
      `unix_socket_directories = '${socketDir}'`,
      `max_connections = 60`,
      `fsync = off`,
      `synchronous_commit = off`,
      `full_page_writes = off`
    ].join('\n') + '\n'
  );
  chownToPgUserIfRoot(path.join(dataDir, 'postgresql.conf'));

  runAsPgUser(
    `${PG_BIN_DIR}/pg_ctl -D '${dataDir}' -l '${logFile}' -w -t 15 start`
  );

  const superuserDatabaseUrl = `postgresql://postgres@127.0.0.1:${port}/patroner_test`;
  const migratorDatabaseUrl = `postgresql://patroner_migrator:migrator_test_pw@127.0.0.1:${port}/patroner_test`;
  const appDatabaseUrl = `postgresql://patroner_app:app_test_pw@127.0.0.1:${port}/patroner_test`;

  const bootstrapPool = createPostgresPool({
    connectionString: `postgresql://postgres@127.0.0.1:${port}/postgres`,
    max: 2
  });

  try {
    await bootstrapPool.query(`
      CREATE ROLE patroner_migrator LOGIN PASSWORD 'migrator_test_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    `);
    await bootstrapPool.query(`
      CREATE ROLE patroner_app LOGIN PASSWORD 'app_test_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    `);
    await bootstrapPool.query(`CREATE DATABASE patroner_test OWNER patroner_migrator;`);
  } finally {
    await bootstrapPool.end();
  }

  const superuserPool = createPostgresPool({ connectionString: superuserDatabaseUrl, max: 4 });
  const migratorPool = createPostgresPool({ connectionString: migratorDatabaseUrl, max: 4 });
  const appPool = createPostgresPool({ connectionString: appDatabaseUrl, max: 10 });
  const extraPools: Pool[] = [];

  try {
    // Allow migrator to own public schema inside patroner_test
    await superuserPool.query(`ALTER SCHEMA public OWNER TO patroner_migrator;`);

    // Apply all PF-02 migrations 0001..0004 as patroner_migrator (NOT superuser)
    await runMigrationsUp(migratorPool);

    // Grant strict least-privilege DML permissions to patroner_app
    await grantLeastPrivilegeAppPermissions(migratorPool, 'patroner_app');

    // Verify patroner_app passes least-privilege + PG16+ check
    await assertAppRoleLeastPrivilege(appPool);
  } catch (err) {
    await Promise.allSettled([superuserPool.end(), migratorPool.end(), appPool.end()]);
    try {
      runAsPgUser(`${PG_BIN_DIR}/pg_ctl -D '${dataDir}' -m immediate stop`);
    } catch {
      // ignore cleanup stop failure
    }
    fs.rmSync(rootDir, { recursive: true, force: true });
    throw err;
  }

  return {
    port,
    dataDir,
    socketDir,
    superuserDatabaseUrl,
    migratorDatabaseUrl,
    appDatabaseUrl,
    superuserPool,
    migratorPool,
    appPool,
    createAppPool(maxConnections = 1) {
      const p = createPostgresPool({ connectionString: appDatabaseUrl, max: maxConnections });
      extraPools.push(p);
      return p;
    },
    async close() {
      await Promise.allSettled([
        ...extraPools.map(p => p.end()),
        appPool.end(),
        migratorPool.end(),
        superuserPool.end()
      ]);
      try {
        runAsPgUser(`${PG_BIN_DIR}/pg_ctl -D '${dataDir}' -m fast -w -t 10 stop`);
      } catch {
        try {
          runAsPgUser(`${PG_BIN_DIR}/pg_ctl -D '${dataDir}' -m immediate stop`);
        } catch {
          // ignore
        }
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  };
}
