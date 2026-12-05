/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  ALL_RLS_ENFORCED_TABLES,
  CONTROLLED_ORG_ID,
  CONTROLLED_ORG_SLUG,
  CONTROLLED_PGQ001_CODE,
  CONTROLLED_PGQ001_DATASET_ID
} from '../db/constants';
import { runMigrationsDown, runMigrationsUp } from '../db/migrator';
import {
  UnsafeDatabaseRoleError,
  assertAppRoleLeastPrivilege,
  grantLeastPrivilegeAppPermissions
} from '../db/pool';
import {
  TenantContextError,
  verifyRlsEnforcement,
  withTenantTransaction
} from '../db/tenant-context';
import {
  inspectLocalSourceData,
  runLocalToPostgresMigration
} from '../../scripts/migrate-local-to-pg';
import {
  startEphemeralPg16Cluster,
  type EphemeralPgCluster
} from './helpers/pg-test-cluster';

const ORG_A_ID = CONTROLLED_ORG_ID;
const ORG_B_ID = '10000000-0000-4000-8000-000000000002';

describe('PF-02 Real PostgreSQL 16.16 Row-Level Security & Multi-Tenant DB Isolation', () => {
  let cluster: EphemeralPgCluster;

  before(async () => {
    cluster = await startEphemeralPg16Cluster();
  });

  after(async () => {
    if (cluster) {
      await cluster.close();
    }
  });

  it('verifies patroner_app is PostgreSQL 16+ least-privilege (NOSUPERUSER, NOBYPASSRLS) and rejects superuser runtime connections', async () => {
    const appInfo = await assertAppRoleLeastPrivilege(cluster.appPool);
    assert.equal(appInfo.currentUser, 'patroner_app');
    assert.equal(appInfo.isSuperuser, false);
    assert.equal(appInfo.canBypassRls, false);
    assert.ok(appInfo.serverVersionNum >= 160000);
    assert.equal(appInfo.leastPrivilegeVerified, true);

    await assert.rejects(
      () => assertAppRoleLeastPrivilege(cluster.superuserPool),
      UnsafeDatabaseRoleError
    );
  });

  it('enforces ENABLE + FORCE ROW LEVEL SECURITY and active policies on every tenant-owned table', async () => {
    const audit = await verifyRlsEnforcement(cluster.appPool);
    assert.equal(audit.ok, true, `RLS violations: ${audit.violations.join('; ')}`);
    assert.equal(audit.violations.length, 0);
    assert.equal(audit.tables.length, ALL_RLS_ENFORCED_TABLES.length);
    for (const s of audit.tables) {
      assert.equal(s.rlsEnabled, true, `RLS enabled on ${s.tableName}`);
      assert.equal(s.rlsForced, true, `FORCE RLS on ${s.tableName}`);
      assert.ok(s.policyCount > 0, `Policies defined on ${s.tableName}`);
    }
  });

  it('seeds exactly ONE controlled organization (org_patroner_atelier) and empty PGQ-001 dataset with zero fabricated garments', async () => {
    const orgsRes = await cluster.appPool.query<{ id: string; slug: string; status: string }>(
      `SELECT id, slug, status FROM organizations ORDER BY created_at ASC`
    );
    assert.deepEqual(orgsRes.rows, [
      { id: CONTROLLED_ORG_ID, slug: CONTROLLED_ORG_SLUG, status: 'active' }
    ]);

    const dsAndCounts = await withTenantTransaction(
      cluster.appPool,
      { organizationId: CONTROLLED_ORG_ID },
      async client => {
        const ds = await client.query<{ id: string; code: string }>(
          `SELECT id, code FROM datasets`
        );
        const garments = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM garments`
        );
        const evidence = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM evidence_images`
        );
        return {
          datasets: ds.rows,
          garmentCount: Number(garments.rows[0].cnt),
          evidenceCount: Number(evidence.rows[0].cnt)
        };
      }
    );

    assert.deepEqual(dsAndCounts.datasets, [
      { id: CONTROLLED_PGQ001_DATASET_ID, code: CONTROLLED_PGQ001_CODE }
    ]);
    assert.equal(dsAndCounts.garmentCount, 0);
    assert.equal(dsAndCounts.evidenceCount, 0);
  });

  it('supports clean reversible down/up migration round-trip (0004..0001 -> 0001..0004) and idempotent re-run', async () => {
    const downRes = await runMigrationsDown(cluster.migratorPool);
    assert.equal(downRes.rolledBack.length, 4);

    const upRes = await runMigrationsUp(cluster.migratorPool);
    assert.equal(upRes.appliedNow.length, 4);

    const idempotentRes = await runMigrationsUp(cluster.migratorPool);
    assert.equal(idempotentRes.appliedNow.length, 0);
    assert.equal(idempotentRes.alreadyApplied.length, 4);

    await grantLeastPrivilegeAppPermissions(cluster.migratorPool, 'patroner_app');
  });

  it('fails closed when app.current_org_id is missing, empty, or invalid UUID', async () => {
    const noCtx = await cluster.appPool.query(`SELECT id FROM datasets`);
    assert.equal(noCtx.rows.length, 0);

    const client = await cluster.appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_org_id', '', true)`);
      const emptyCtx = await client.query(`SELECT id FROM datasets`);
      assert.equal(emptyCtx.rows.length, 0);

      await client.query(`SELECT set_config('app.current_org_id', 'not-a-uuid', true)`);
      const badCtx = await client.query(`SELECT id FROM datasets`);
      assert.equal(badCtx.rows.length, 0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    await assert.rejects(
      () => withTenantTransaction(cluster.appPool, { organizationId: '' }, async () => 'no'),
      TenantContextError
    );
    await assert.rejects(
      () =>
        withTenantTransaction(
          cluster.appPool,
          { organizationId: 'org_patroner_atelier' },
          async () => 'no'
        ),
      TenantContextError
    );
  });

  it('prevents cross-tenant SELECT, INSERT, UPDATE, DELETE and composite FK spoofing between Org A and Org B', async () => {
    await cluster.appPool.query(
      `INSERT INTO organizations (id, slug, display_name, status)
       VALUES ($1, 'org_tenant_beta', 'Tenant Beta Atelier', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [ORG_B_ID]
    );

    const dsBId = '20000000-0000-4000-8000-000000000002';
    const colAId = crypto.randomUUID();
    const colBId = crypto.randomUUID();
    const garmAId = crypto.randomUUID();
    const garmBId = crypto.randomUUID();

    // Seed Org A collection & garment
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      await client.query(
        `INSERT INTO collections (id, organization_id, dataset_id, code, name, created_by_label)
         VALUES ($1, $2, $3, 'COL-A', 'Org A Autumn', 'seed')`,
        [colAId, ORG_A_ID, CONTROLLED_PGQ001_DATASET_ID]
      );
      await client.query(
        `INSERT INTO garments (id, organization_id, dataset_id, collection_id, garment_code, category, subtype, display_name, created_by_label)
         VALUES ($1, $2, $3, $4, 'PGQ-001-DR-001', 'dresses', 'Wrap Dress', 'Org A Silk Dress', 'seed')`,
        [garmAId, ORG_A_ID, CONTROLLED_PGQ001_DATASET_ID, colAId]
      );
    });

    // Seed Org B dataset, collection & garment (identical PGQ-001-DR-001 allowed per tenant!)
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_B_ID }, async client => {
      await client.query(
        `INSERT INTO datasets (id, organization_id, code, name, version, schema_version, purpose, ownership_basis)
         VALUES ($1, $2, 'PGQ-001', 'Org B PGQ-001', '1.0', '1.0', 'Tenant B isolation test', 'Private')`,
        [dsBId, ORG_B_ID]
      );
      await client.query(
        `INSERT INTO collections (id, organization_id, dataset_id, code, name, created_by_label)
         VALUES ($1, $2, $3, 'COL-B', 'Org B Couture', 'seed')`,
        [colBId, ORG_B_ID, dsBId]
      );
      await client.query(
        `INSERT INTO garments (id, organization_id, dataset_id, collection_id, garment_code, category, subtype, display_name, created_by_label)
         VALUES ($1, $2, $3, $4, 'PGQ-001-DR-001', 'dresses', 'Evening Gown', 'Org B Wool Gown', 'seed')`,
        [garmBId, ORG_B_ID, dsBId, colBId]
      );
    });

    // 1. Cross-tenant SELECT isolation
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      const garments = await client.query<{ id: string }>(`SELECT id FROM garments`);
      assert.deepEqual(garments.rows.map(r => r.id), [garmAId]);

      const directLookupB = await client.query(`SELECT id FROM garments WHERE id = $1`, [garmBId]);
      assert.equal(directLookupB.rows.length, 0);
    });

    // 2. Cross-tenant INSERT rejected by RLS WITH CHECK
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(
            `INSERT INTO garments (id, organization_id, dataset_id, garment_code, category, subtype, display_name, created_by_label)
             VALUES ($1, $2, $3, 'PGQ-001-DR-999', 'dresses', 'Spoof', 'Spoofed Org B Insert', 'attacker')`,
            [crypto.randomUUID(), ORG_B_ID, dsBId]
          );
        }),
      /row-level security policy/i
    );

    // 3. Cross-tenant UPDATE affects 0 rows
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      const upd = await client.query(
        `UPDATE garments SET display_name = 'Hacked' WHERE id = $1`,
        [garmBId]
      );
      assert.equal(upd.rowCount, 0);
    });

    // 4. Cross-tenant DELETE affects 0 rows
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      const del = await client.query(`DELETE FROM garments WHERE id = $1`, [garmBId]);
      assert.equal(del.rowCount, 0);
    });

    // Verify Org B row untouched
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_B_ID }, async client => {
      const check = await client.query<{ display_name: string }>(
        `SELECT display_name FROM garments WHERE id = $1`,
        [garmBId]
      );
      assert.equal(check.rows[0]?.display_name, 'Org B Wool Gown');
    });

    // 5. Cross-tenant composite FK violation (Org B garment referencing Org A collection)
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_B_ID }, async client => {
          await client.query(
            `INSERT INTO garments (id, organization_id, dataset_id, collection_id, garment_code, category, subtype, display_name, created_by_label)
             VALUES ($1, $2, $3, $4, 'PGQ-001-DR-002', 'dresses', 'Spoof', 'Cross-FK Forgery', 'attacker')`,
            [crypto.randomUUID(), ORG_B_ID, dsBId, colAId]
          );
        }),
      /foreign key constraint/i
    );
  });

  it('resets SET LOCAL app.current_org_id on ROLLBACK and prevents pooled connection context bleed (max: 1 pool)', async () => {
    const singleConnPool = cluster.createAppPool(1);

    const resA = await withTenantTransaction(
      singleConnPool,
      { organizationId: ORG_A_ID },
      async client => {
        const r = await client.query<{ id: string }>(`SELECT id FROM datasets`);
        return r.rows.map(x => x.id);
      }
    );
    assert.deepEqual(resA, [CONTROLLED_PGQ001_DATASET_ID]);

    // Intentional rollback inside Org A context
    await assert.rejects(
      () =>
        withTenantTransaction(singleConnPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(`SELECT 1`);
          throw new Error('Intentional rollback test');
        }),
      /Intentional rollback test/
    );

    // Same single pooled connection without context -> 0 rows
    const afterRollback = await singleConnPool.query(`SELECT id FROM datasets`);
    assert.equal(afterRollback.rows.length, 0);

    // Switch to Org B on the same single pooled connection -> sees ONLY Org B
    const resB = await withTenantTransaction(
      singleConnPool,
      { organizationId: ORG_B_ID },
      async client => {
        const r = await client.query<{ organization_id: string }>(
          `SELECT organization_id FROM datasets`
        );
        return r.rows.map(x => x.organization_id);
      }
    );
    assert.deepEqual(resB, [ORG_B_ID]);

    // Query again without context -> 0 rows (zero bleed)
    const afterB = await singleConnPool.query(`SELECT id FROM datasets`);
    assert.equal(afterB.rows.length, 0);
  });

  it('enforces append-only immutability, locked submitted E2 annotations, and DB-level OD-04 3-person adjudicator SoD', async () => {
    const revAUser = crypto.randomUUID();
    const revBUser = crypto.randomUUID();
    const adjUser = crypto.randomUUID();

    for (const [uid, email, name] of [
      [revAUser, 'db-reva@patroner.test', 'DB Reviewer A'],
      [revBUser, 'db-revb@patroner.test', 'DB Reviewer B'],
      [adjUser, 'db-adj@patroner.test', 'DB Adjudicator']
    ] as const) {
      await cluster.appPool.query(
        `INSERT INTO users (id, email, normalized_email, display_name, password_hash)
         VALUES ($1, $2, $2, $3, 'hash_placeholder')`,
        [uid, email, name]
      );
    }

    const garmentId = crypto.randomUUID();
    const annAId = crypto.randomUUID();
    const annBId = crypto.randomUUID();
    const auditId = crypto.randomUUID();

    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      await client.query(
        `INSERT INTO garments (id, organization_id, dataset_id, garment_code, category, subtype, display_name, created_by_label)
         VALUES ($1, $2, $3, 'PGQ-001-JK-001', 'jackets', 'Blazer', 'Tailored Blazer', 'seed')`,
        [garmentId, ORG_A_ID, CONTROLLED_PGQ001_DATASET_ID]
      );

      await client.query(
        `INSERT INTO audit_events (id, organization_id, event_type, entity_type, entity_id, outcome, request_id, summary, prev_hash, event_hash)
         VALUES ($1, $2, 'TEST_EVENT', 'garment', $3, 'allow', 'req-1', 'Initial audit row', $4, $5)`,
        [auditId, ORG_A_ID, garmentId, '0'.repeat(64), 'a'.repeat(64)]
      );

      await client.query(
        `INSERT INTO annotations (id, organization_id, dataset_id, garment_id, evidence_level, reviewer_slot, author_user_id, reviewer_name, revision, status, locked, submitted_at)
         VALUES
           ($1, $2, $3, $4, 'E2_HUMAN_SUBMITTED', 'reviewer-a', $5, 'DB Reviewer A', 1, 'submitted', TRUE, NOW()),
           ($6, $2, $3, $4, 'E2_HUMAN_SUBMITTED', 'reviewer-b', $7, 'DB Reviewer B', 1, 'submitted', TRUE, NOW())`,
        [annAId, ORG_A_ID, CONTROLLED_PGQ001_DATASET_ID, garmentId, revAUser, annBId, revBUser]
      );

      await client.query(
        `INSERT INTO review_assignments (id, organization_id, dataset_id, garment_id, reviewer_a_user_id, reviewer_a_name, reviewer_a_status, reviewer_b_user_id, reviewer_b_name, reviewer_b_status)
         VALUES ($1, $2, $3, $4, $5, 'DB Reviewer A', 'submitted', $6, 'DB Reviewer B', 'submitted')`,
        [crypto.randomUUID(), ORG_A_ID, CONTROLLED_PGQ001_DATASET_ID, garmentId, revAUser, revBUser]
      );
    });

    // 1. Append-only protection on audit_events
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(`UPDATE audit_events SET summary = 'tampered' WHERE id = $1`, [
            auditId
          ]);
        }),
      /permission denied|append-only/i
    );

    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(`DELETE FROM audit_events WHERE id = $1`, [auditId]);
        }),
      /permission denied|append-only/i
    );

    // 2. Locked E2 annotation immutability trigger blocks UPDATE
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(
            `UPDATE annotations SET reviewer_comments = 'tampered' WHERE id = $1`,
            [annAId]
          );
        }),
      /locked|immutable/i
    );

    // 3. OD-04 DB trigger blocks Reviewer A from adjudicating their own garment
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(
            `INSERT INTO adjudications (id, organization_id, dataset_id, garment_id, reviewer_a_submission_id, reviewer_b_submission_id, adjudicator_user_id, adjudicator_name, status, summary_justification)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'DB Reviewer A', 'resolved', 'Self-adjudication attempt')`,
            [
              crypto.randomUUID(),
              ORG_A_ID,
              CONTROLLED_PGQ001_DATASET_ID,
              garmentId,
              annAId,
              annBId,
              revAUser
            ]
          );
        }),
      /OD-04|separation of duties|adjudicator/i
    );

    // 4. OD-04 DB trigger blocks Reviewer B from adjudicating their own garment
    await assert.rejects(
      () =>
        withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
          await client.query(
            `INSERT INTO adjudications (id, organization_id, dataset_id, garment_id, reviewer_a_submission_id, reviewer_b_submission_id, adjudicator_user_id, adjudicator_name, status, summary_justification)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'DB Reviewer B', 'resolved', 'Reviewer B self-adjudication attempt')`,
            [
              crypto.randomUUID(),
              ORG_A_ID,
              CONTROLLED_PGQ001_DATASET_ID,
              garmentId,
              annAId,
              annBId,
              revBUser
            ]
          );
        }),
      /OD-04|separation of duties|adjudicator/i
    );

    // 5. Independent 3rd-person Adjudicator succeeds!
    await withTenantTransaction(cluster.appPool, { organizationId: ORG_A_ID }, async client => {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO adjudications (id, organization_id, dataset_id, garment_id, reviewer_a_submission_id, reviewer_b_submission_id, adjudicator_user_id, adjudicator_name, status, summary_justification)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'DB Adjudicator', 'resolved', 'Independent 3rd-person adjudication approved')
         RETURNING id`,
        [
          crypto.randomUUID(),
          ORG_A_ID,
          CONTROLLED_PGQ001_DATASET_ID,
          garmentId,
          annAId,
          annBId,
          adjUser
        ]
      );
      assert.equal(ins.rows.length, 1);
    });
  });

  it('executes local-to-PostgreSQL dry-run and live transactional migration without mutating source files', async () => {
    const migOrgId = '10000000-0000-4000-8000-000000000003';
    const migOrgSlug = 'org_migration_verify';
    await cluster.appPool.query(
      `INSERT INTO organizations (id, slug, display_name, status)
       VALUES ($1, $2, 'Migration Verification Org', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [migOrgId, migOrgSlug]
    );

    const tmpSource = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-mig-src-'));
    const tmpTargetBlobs = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-mig-dst-'));
    try {
      const dsDir = path.join(tmpSource, 'dataset-atelier');
      fs.mkdirSync(path.join(dsDir, 'blobs', 'originals'), { recursive: true });

      const nowIso = new Date().toISOString();
      const sampleStore = {
        schemaVersion: '1.0',
        dataset: {
          id: 'PGQ-001',
          name: 'Patroner Gold Qualification Dataset 001',
          version: '1.0',
          schemaVersion: '1.0',
          purpose: 'Migration verification test dataset',
          ownershipBasis: 'Patroner controlled test',
          createdAt: nowIso,
          updatedAt: nowIso
        },
        collections: [],
        garments: [],
        evidenceImages: [],
        technicalPatterns: [],
        reviewAssignments: [],
        annotations: [],
        adjudications: [],
        aiSuggestions: [],
        customEdges: [],
        benchmarkPartitions: {},
        snapshots: [],
        benchmarkRuns: [],
        auditEvents: []
      };
      fs.writeFileSync(path.join(dsDir, 'store.json'), JSON.stringify(sampleStore, null, 2));

      const inspected = inspectLocalSourceData({
        sourceBaseDir: tmpSource,
        targetOrganizationId: migOrgId,
        targetOrganizationSlug: migOrgSlug
      });
      assert.equal(inspected.readyForExecution, true);
      assert.equal(inspected.entityCounts.datasets, 1);
      assert.equal(inspected.entityCounts.garments, 0);
      assert.match(inspected.sourceFiles.datasetStore.sha256 ?? '', /^[a-f0-9]{64}$/);

      const dryRun = await runLocalToPostgresMigration({
        mode: 'dry-run',
        sourceBaseDir: tmpSource,
        targetOrganizationId: migOrgId,
        targetOrganizationSlug: migOrgSlug
      });
      assert.equal(dryRun.ok, true);
      assert.equal(dryRun.targetVerification, null);

      const liveRun = await runLocalToPostgresMigration({
        mode: 'execute',
        sourceBaseDir: tmpSource,
        targetOrganizationId: migOrgId,
        targetOrganizationSlug: migOrgSlug,
        pool: cluster.appPool,
        blobTargetBaseDir: tmpTargetBlobs
      });
      assert.equal(liveRun.ok, true);
      assert.equal(liveRun.targetVerification?.sourceFilesUnmodified, true);
      assert.equal(liveRun.targetVerification?.crossTenantLeakCheckPassed, true);
      assert.equal(liveRun.targetVerification?.migratedOrganizationId, migOrgId);
    } finally {
      fs.rmSync(tmpSource, { recursive: true, force: true });
      fs.rmSync(tmpTargetBlobs, { recursive: true, force: true });
    }
  });
});
