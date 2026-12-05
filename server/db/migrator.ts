/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';

export interface MigrationDescriptor {
  readonly version: string;
  readonly name: string;
  readonly upPath: string;
  readonly downPath: string;
  readonly upSql: string;
  readonly downSql: string;
  readonly checksumSha256: string;
}

export interface AppliedMigrationRecord {
  readonly version: string;
  readonly name: string;
  readonly checksumSha256: string;
  readonly appliedAt: string;
}

export function getDefaultMigrationsDir(): string {
  return path.resolve(import.meta.dirname, 'migrations');
}

export function discoverMigrations(migrationsDir = getDefaultMigrationsDir()): readonly MigrationDescriptor[] {
  const entries = fs.readdirSync(migrationsDir);
  const upFiles = entries.filter(f => f.endsWith('.up.sql')).sort();
  return upFiles.map(upFile => {
    const base = upFile.slice(0, -'.up.sql'.length);
    const downFile = `${base}.down.sql`;
    const upPath = path.resolve(migrationsDir, upFile);
    const downPath = path.resolve(migrationsDir, downFile);
    if (!fs.existsSync(downPath)) {
      throw new Error(`Migration "${base}" is missing reversible down script "${downFile}".`);
    }
    const upSql = fs.readFileSync(upPath, 'utf8');
    const downSql = fs.readFileSync(downPath, 'utf8');
    const [version] = base.split('_');
    const checksumSha256 = crypto.createHash('sha256').update(upSql).digest('hex');
    return {
      version,
      name: base,
      upPath,
      downPath,
      upSql,
      downSql,
      checksumSha256
    };
  });
}

async function ensureSchemaMigrationsTable(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum_sha256 CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function listAppliedMigrations(pool: Pool): Promise<readonly AppliedMigrationRecord[]> {
  await ensureSchemaMigrationsTable(pool);
  const res = await pool.query<{
    version: string;
    name: string;
    checksum_sha256: string;
    applied_at: Date;
  }>(`SELECT version, name, checksum_sha256, applied_at FROM schema_migrations ORDER BY version ASC`);
  return res.rows.map(r => ({
    version: r.version,
    name: r.name,
    checksumSha256: r.checksum_sha256,
    appliedAt: r.applied_at.toISOString()
  }));
}

/**
 * Executes pending forward migrations transactionally with SHA-256 checksum verification.
 * Must be executed by the `patroner_migrator` DDL owner role (never the runtime app role).
 */
export async function runMigrationsUp(
  migratorPool: Pool,
  migrationsDir = getDefaultMigrationsDir()
): Promise<{
  readonly appliedNow: readonly string[];
  readonly alreadyApplied: readonly string[];
}> {
  await ensureSchemaMigrationsTable(migratorPool);
  const discovered = discoverMigrations(migrationsDir);
  const existing = await listAppliedMigrations(migratorPool);
  const existingByVersion = new Map(existing.map(m => [m.version, m]));

  const appliedNow: string[] = [];
  const alreadyApplied: string[] = [];

  for (const mig of discovered) {
    const prev = existingByVersion.get(mig.version);
    if (prev) {
      if (prev.checksumSha256 !== mig.checksumSha256) {
        throw new Error(
          `Migration checksum mismatch for "${mig.name}": expected ${prev.checksumSha256}, found ${mig.checksumSha256}.`
        );
      }
      alreadyApplied.push(mig.name);
      continue;
    }

    const client = await migratorPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(mig.upSql);
      await client.query(
        `INSERT INTO schema_migrations (version, name, checksum_sha256) VALUES ($1, $2, $3)`,
        [mig.version, mig.name, mig.checksumSha256]
      );
      await client.query('COMMIT');
      appliedNow.push(mig.name);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(
        `Failed applying migration "${mig.name}": ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      client.release();
    }
  }

  return { appliedNow, alreadyApplied };
}

/**
 * Reverses applied migrations in descending order down to `targetVersion` (exclusive) or all if omitted.
 */
export async function runMigrationsDown(
  migratorPool: Pool,
  options: { readonly targetVersion?: string; readonly migrationsDir?: string } = {}
): Promise<{ readonly rolledBack: readonly string[] }> {
  await ensureSchemaMigrationsTable(migratorPool);
  const discovered = discoverMigrations(options.migrationsDir);
  const byVersion = new Map(discovered.map(m => [m.version, m]));
  const applied = [...(await listAppliedMigrations(migratorPool))].reverse();

  const rolledBack: string[] = [];
  for (const rec of applied) {
    if (options.targetVersion && rec.version <= options.targetVersion) {
      break;
    }
    const desc = byVersion.get(rec.version);
    if (!desc) {
      throw new Error(`Cannot roll back unknown migration version "${rec.version}".`);
    }

    const client = await migratorPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(desc.downSql);
      await client.query(`DELETE FROM schema_migrations WHERE version = $1`, [rec.version]);
      await client.query('COMMIT');
      rolledBack.push(desc.name);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(
        `Failed rolling back migration "${desc.name}": ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      client.release();
    }
  }

  return { rolledBack };
}
