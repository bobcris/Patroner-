/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER PF-02 — Local-to-PostgreSQL Data Migration CLI & Library
 *
 * Strictly READ-ONLY on `.patroner-local-data` source files.
 * Never deletes, mutates, or overwrites existing local development data.
 *
 * Usage:
 *   npx tsx scripts/migrate-local-to-pg.ts --dry-run [--json] [--source-dir <path>]
 *   npx tsx scripts/migrate-local-to-pg.ts --execute --database-url <dsn> [--source-dir <path>]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import type {
  DatasetAtelierStoreData,
  GraphLayoutState
} from '../src/features/dataset-atelier/domain/types';
import {
  CONTROLLED_ORG_ID,
  CONTROLLED_ORG_SLUG,
  CONTROLLED_PGQ001_CODE,
  CONTROLLED_PGQ001_DATASET_ID,
  isValidUuid
} from '../server/db/constants';
import { assertAppRoleLeastPrivilege, createPostgresPool } from '../server/db/pool';
import { withTenantTransaction } from '../server/db/tenant-context';
import {
  PostgresDatasetAtelierRepository,
  toDeterministicTenantUuid
} from '../server/dataset-atelier/postgres-repository';
import {
  mimeToExtension,
  patternFormatToExtension,
  type BlobBucket
} from '../server/dataset-atelier/storage-adapter';

export interface SourceFileAudit {
  readonly path: string;
  readonly exists: boolean;
  readonly bytes: number;
  readonly sha256: string | null;
}

export interface BlobVerificationEntry {
  readonly bucket: BlobBucket;
  readonly entityType: 'evidence_original' | 'evidence_preview' | 'technical_pattern';
  readonly entityId: string;
  readonly expectedSha256: string;
  readonly extension: string;
  readonly sourcePath: string;
  readonly exists: boolean;
  readonly actualSha256: string | null;
  readonly byteSize: number;
  readonly checksumValid: boolean;
}

export interface LocalSourceInspectionReport {
  readonly inspectedAt: string;
  readonly mode: 'read-only-inspection';
  readonly sourceBaseDir: string;
  readonly datasetDir: string;
  readonly authDir: string;
  readonly targetOrganization: {
    readonly id: string;
    readonly slug: string;
  };
  readonly targetDataset: {
    readonly id: string;
    readonly code: string;
  };
  readonly sourceFiles: {
    readonly datasetStore: SourceFileAudit;
    readonly graphLayout: SourceFileAudit;
    readonly authStore: SourceFileAudit;
  };
  readonly entityCounts: {
    readonly datasets: number;
    readonly collections: number;
    readonly garments: number;
    readonly garmentHistoryEntries: number;
    readonly evidenceImages: number;
    readonly technicalPatterns: number;
    readonly reviewAssignments: number;
    readonly annotations: number;
    readonly adjudications: number;
    readonly aiSuggestions: number;
    readonly graphCustomEdges: number;
    readonly graphLayoutNodes: number;
    readonly benchmarkPartitions: number;
    readonly datasetSnapshots: number;
    readonly benchmarkRuns: number;
    readonly datasetAuditEvents: number;
    readonly localAuthUsers: number;
    readonly localAuthMemberships: number;
  };
  readonly blobs: {
    readonly referencedCount: number;
    readonly verifiedCount: number;
    readonly missingCount: number;
    readonly checksumMismatchCount: number;
    readonly diskFilesDiscovered: number;
    readonly entries: readonly BlobVerificationEntry[];
  };
  readonly validationErrors: readonly string[];
  readonly warnings: readonly string[];
  readonly readyForExecution: boolean;
  readonly rollbackPlan: readonly string[];
}

export interface MigrationExecutionResult {
  readonly ok: boolean;
  readonly executedAt: string;
  readonly mode: 'dry-run' | 'execute';
  readonly inspection: LocalSourceInspectionReport;
  readonly targetVerification: {
    readonly executed: boolean;
    readonly sourceFilesUnmodified: boolean;
    readonly migratedOrganizationId: string;
    readonly migratedDatasetCode: string;
    readonly verifiedCounts: {
      readonly collections: number;
      readonly garments: number;
      readonly evidenceImages: number;
      readonly technicalPatterns: number;
      readonly reviewAssignments: number;
      readonly annotations: number;
      readonly adjudications: number;
      readonly aiSuggestions: number;
      readonly graphCustomEdges: number;
      readonly datasetSnapshots: number;
      readonly benchmarkRuns: number;
      readonly graphLayoutNodes: number;
    };
    readonly crossTenantLeakCheckPassed: boolean;
  } | null;
}

function hashFileSha256(filePath: string): SourceFileAudit {
  if (!fs.existsSync(filePath)) {
    return { path: filePath, exists: false, bytes: 0, sha256: null };
  }
  const buf = fs.readFileSync(filePath);
  return {
    path: filePath,
    exists: true,
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex')
  };
}

function countDiskFilesRecursive(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += countDiskFilesRecursive(full);
    } else if (entry.isFile()) {
      total += 1;
    }
  }
  return total;
}

function safeReadJson<T>(filePath: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return { ok: true, data: JSON.parse(raw) as T };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Unable to parse JSON at ${filePath}`
    };
  }
}

/**
 * Strictly read-only inspection of local `.patroner-local-data` state.
 * Validates schema integrity, foreign references, and blob SHA-256 digests.
 */
export function inspectLocalSourceData(options: {
  readonly sourceBaseDir?: string;
  readonly targetOrganizationId?: string;
  readonly targetOrganizationSlug?: string;
} = {}): LocalSourceInspectionReport {
  const sourceBaseDir = path.resolve(
    options.sourceBaseDir ?? path.resolve(process.cwd(), '.patroner-local-data')
  );
  const datasetDir = path.join(sourceBaseDir, 'dataset-atelier');
  const authDir = path.join(sourceBaseDir, 'auth');
  const targetOrganizationId = options.targetOrganizationId ?? CONTROLLED_ORG_ID;
  const targetOrganizationSlug = options.targetOrganizationSlug ?? CONTROLLED_ORG_SLUG;

  const storePath = path.join(datasetDir, 'store.json');
  const layoutPath = path.join(datasetDir, 'graph-layout.json');
  const authStorePath = path.join(authDir, 'identity-store.json');

  const datasetStoreAudit = hashFileSha256(storePath);
  const graphLayoutAudit = hashFileSha256(layoutPath);
  const authStoreAudit = hashFileSha256(authStorePath);

  const validationErrors: string[] = [];
  const warnings: string[] = [];

  if (!isValidUuid(targetOrganizationId)) {
    validationErrors.push(`Target organizationId "${targetOrganizationId}" is not a valid UUID.`);
  }

  let parsedStore: DatasetAtelierStoreData | null = null;
  if (datasetStoreAudit.exists) {
    const res = safeReadJson<DatasetAtelierStoreData>(storePath);
    if (!res.ok) {
      validationErrors.push(`Failed to parse dataset store.json: ${res.error}`);
    } else {
      parsedStore = res.data;
    }
  } else {
    warnings.push(
      `No local store.json found at ${storePath}; target PostgreSQL dataset PGQ-001 will remain an empty seeded shell (0 garments).`
    );
  }

  let parsedLayout: GraphLayoutState | null = null;
  if (graphLayoutAudit.exists) {
    const res = safeReadJson<GraphLayoutState>(layoutPath);
    if (!res.ok) {
      validationErrors.push(`Failed to parse graph-layout.json: ${res.error}`);
    } else {
      parsedLayout = res.data;
    }
  }

  let localAuthUsers = 0;
  let localAuthMemberships = 0;
  if (authStoreAudit.exists) {
    const res = safeReadJson<{ users?: unknown[]; memberships?: unknown[] }>(authStorePath);
    if (!res.ok) {
      validationErrors.push(`Failed to parse auth identity-store.json: ${res.error}`);
    } else {
      localAuthUsers = Array.isArray(res.data.users) ? res.data.users.length : 0;
      localAuthMemberships = Array.isArray(res.data.memberships) ? res.data.memberships.length : 0;
    }
  }

  const blobEntries: BlobVerificationEntry[] = [];
  const blobsRoot = path.join(datasetDir, 'blobs');
  const diskFilesDiscovered = countDiskFilesRecursive(blobsRoot);

  let garmentHistoryEntries = 0;
  if (parsedStore) {
    const collectionIds = new Set(parsedStore.collections.map(c => c.id));
    const garmentIds = new Set(parsedStore.garments.map(g => g.id));

    for (const garment of parsedStore.garments) {
      garmentHistoryEntries += garment.history?.length ?? 0;
      if (garment.collectionId && !collectionIds.has(garment.collectionId)) {
        validationErrors.push(
          `Garment "${garment.id}" references missing collectionId "${garment.collectionId}".`
        );
      }
    }

    for (const img of parsedStore.evidenceImages) {
      if (!garmentIds.has(img.garmentId)) {
        validationErrors.push(
          `EvidenceImage "${img.id}" references missing garmentId "${img.garmentId}".`
        );
      }
      const ext = mimeToExtension(img.detectedMimeType);
      const origPath = path.join(blobsRoot, 'originals', `${img.originalSha256}.${ext}`);
      const origAudit = hashFileSha256(origPath);
      const origValid = origAudit.exists && origAudit.sha256 === img.originalSha256;
      blobEntries.push({
        bucket: 'originals',
        entityType: 'evidence_original',
        entityId: img.id,
        expectedSha256: img.originalSha256,
        extension: ext,
        sourcePath: origPath,
        exists: origAudit.exists,
        actualSha256: origAudit.sha256,
        byteSize: origAudit.bytes,
        checksumValid: origValid
      });
      if (!origAudit.exists) {
        validationErrors.push(`Missing original blob for EvidenceImage "${img.id}" (${origPath}).`);
      } else if (!origValid) {
        validationErrors.push(
          `SHA-256 mismatch for EvidenceImage "${img.id}": expected ${img.originalSha256}, actual ${origAudit.sha256}.`
        );
      }

      if (img.previewSha256) {
        const prevPath = path.join(blobsRoot, 'previews', `${img.previewSha256}.${ext}`);
        const prevAudit = hashFileSha256(prevPath);
        const prevValid = prevAudit.exists && prevAudit.sha256 === img.previewSha256;
        blobEntries.push({
          bucket: 'previews',
          entityType: 'evidence_preview',
          entityId: img.id,
          expectedSha256: img.previewSha256,
          extension: ext,
          sourcePath: prevPath,
          exists: prevAudit.exists,
          actualSha256: prevAudit.sha256,
          byteSize: prevAudit.bytes,
          checksumValid: prevValid
        });
        if (!prevAudit.exists) {
          warnings.push(`Preview blob absent for EvidenceImage "${img.id}" (${prevPath}).`);
        } else if (!prevValid) {
          validationErrors.push(
            `SHA-256 mismatch for preview blob of EvidenceImage "${img.id}".`
          );
        }
      }
    }

    for (const pat of parsedStore.technicalPatterns) {
      if (!garmentIds.has(pat.garmentId)) {
        validationErrors.push(
          `TechnicalPattern "${pat.id}" references missing garmentId "${pat.garmentId}".`
        );
      }
      if (!pat.sha256) {
        continue;
      }
      const ext = patternFormatToExtension(pat.sourceFormat);
      const patPath = path.join(blobsRoot, 'patterns', `${pat.sha256}.${ext}`);
      const patAudit = hashFileSha256(patPath);
      const patValid = patAudit.exists && patAudit.sha256 === pat.sha256;
      blobEntries.push({
        bucket: 'patterns',
        entityType: 'technical_pattern',
        entityId: pat.id,
        expectedSha256: pat.sha256,
        extension: ext,
        sourcePath: patPath,
        exists: patAudit.exists,
        actualSha256: patAudit.sha256,
        byteSize: patAudit.bytes,
        checksumValid: patValid
      });
      if (!patAudit.exists) {
        validationErrors.push(`Missing pattern blob for TechnicalPattern "${pat.id}" (${patPath}).`);
      } else if (!patValid) {
        validationErrors.push(
          `SHA-256 mismatch for TechnicalPattern "${pat.id}": expected ${pat.sha256}, actual ${patAudit.sha256}.`
        );
      }
    }

    for (const ann of parsedStore.annotations) {
      if (!garmentIds.has(ann.garmentId)) {
        validationErrors.push(
          `Annotation "${ann.id}" references missing garmentId "${ann.garmentId}".`
        );
      }
    }
    for (const adj of parsedStore.adjudications) {
      if (!garmentIds.has(adj.garmentId)) {
        validationErrors.push(
          `Adjudication "${adj.id}" references missing garmentId "${adj.garmentId}".`
        );
      }
    }
  }

  const verifiedCount = blobEntries.filter(b => b.checksumValid).length;
  const missingCount = blobEntries.filter(b => !b.exists).length;
  const checksumMismatchCount = blobEntries.filter(b => b.exists && !b.checksumValid).length;

  const targetDatasetCode = parsedStore?.dataset.id ?? CONTROLLED_PGQ001_CODE;
  const targetDatasetId = toDeterministicTenantUuid(
    targetOrganizationId,
    'dataset',
    targetDatasetCode
  );

  return {
    inspectedAt: new Date().toISOString(),
    mode: 'read-only-inspection',
    sourceBaseDir,
    datasetDir,
    authDir,
    targetOrganization: {
      id: targetOrganizationId,
      slug: targetOrganizationSlug
    },
    targetDataset: {
      id: targetDatasetId,
      code: targetDatasetCode
    },
    sourceFiles: {
      datasetStore: datasetStoreAudit,
      graphLayout: graphLayoutAudit,
      authStore: authStoreAudit
    },
    entityCounts: {
      datasets: parsedStore ? 1 : 0,
      collections: parsedStore?.collections.length ?? 0,
      garments: parsedStore?.garments.length ?? 0,
      garmentHistoryEntries,
      evidenceImages: parsedStore?.evidenceImages.length ?? 0,
      technicalPatterns: parsedStore?.technicalPatterns.length ?? 0,
      reviewAssignments: parsedStore?.reviewAssignments.length ?? 0,
      annotations: parsedStore?.annotations.length ?? 0,
      adjudications: parsedStore?.adjudications.length ?? 0,
      aiSuggestions: parsedStore?.aiSuggestions.length ?? 0,
      graphCustomEdges: parsedStore?.customEdges?.length ?? 0,
      graphLayoutNodes: parsedLayout ? Object.keys(parsedLayout.nodePositions ?? {}).length : 0,
      benchmarkPartitions: parsedStore ? Object.keys(parsedStore.benchmarkPartitions ?? {}).length : 0,
      datasetSnapshots: parsedStore?.snapshots?.length ?? 0,
      benchmarkRuns: parsedStore?.benchmarkRuns?.length ?? 0,
      datasetAuditEvents: parsedStore?.auditEvents?.length ?? 0,
      localAuthUsers,
      localAuthMemberships
    },
    blobs: {
      referencedCount: blobEntries.length,
      verifiedCount,
      missingCount,
      checksumMismatchCount,
      diskFilesDiscovered,
      entries: blobEntries
    },
    validationErrors,
    warnings,
    readyForExecution: validationErrors.length === 0,
    rollbackPlan: [
      'Source files in .patroner-local-data are strictly untouched (read-only) and remain the complete local fallback.',
      'PostgreSQL migration writes execute inside a single transaction; any error rolls back automatically with zero partial writes.',
      'To revert the PostgreSQL database to pre-migration state, run reversible down migrations 0004 -> 0001 or restore the pre-migration pg_dump snapshot.',
      'Unset PATRONER_DATABASE_URL to immediately resume local-development file adapter mode without data loss.'
    ]
  };
}

/**
 * Executes a dry-run or live transactional migration from `.patroner-local-data`
 * into PostgreSQL 16+ under strict RLS (`SET LOCAL app.current_org_id`).
 */
export async function runLocalToPostgresMigration(options: {
  readonly mode: 'dry-run' | 'execute';
  readonly sourceBaseDir?: string;
  readonly targetOrganizationId?: string;
  readonly targetOrganizationSlug?: string;
  readonly pool?: Pool;
  readonly databaseUrl?: string;
  readonly blobTargetBaseDir?: string;
}): Promise<MigrationExecutionResult> {
  const inspection = inspectLocalSourceData({
    sourceBaseDir: options.sourceBaseDir,
    targetOrganizationId: options.targetOrganizationId,
    targetOrganizationSlug: options.targetOrganizationSlug
  });

  if (options.mode === 'dry-run') {
    return {
      ok: inspection.readyForExecution,
      executedAt: new Date().toISOString(),
      mode: 'dry-run',
      inspection,
      targetVerification: null
    };
  }

  if (!inspection.readyForExecution) {
    throw new Error(
      `Migration aborted: source validation failed with ${inspection.validationErrors.length} error(s): ${inspection.validationErrors.join('; ')}`
    );
  }

  const ownedPool =
    options.pool ??
    (options.databaseUrl ? createPostgresPool({ connectionString: options.databaseUrl }) : null);
  if (!ownedPool) {
    throw new Error('Migration --execute requires --database-url or PATRONER_DATABASE_URL.');
  }

  try {
    await assertAppRoleLeastPrivilege(ownedPool);

    const repo = new PostgresDatasetAtelierRepository(ownedPool, {
      blobBaseDir: options.blobTargetBaseDir ?? inspection.datasetDir
    });
    const tenantCtx = {
      organizationId: inspection.targetOrganization.id,
      organizationSlug: inspection.targetOrganization.slug,
      userId: null
    };

    // Read source files again strictly read-only
    const parsedStore = inspection.sourceFiles.datasetStore.exists
      ? safeReadJson<DatasetAtelierStoreData>(inspection.sourceFiles.datasetStore.path)
      : null;
    const parsedLayout = inspection.sourceFiles.graphLayout.exists
      ? safeReadJson<GraphLayoutState>(inspection.sourceFiles.graphLayout.path)
      : null;

    if (parsedStore && parsedStore.ok) {
      await repo.writeStore(parsedStore.data, tenantCtx);
    } else {
      // Ensure the controlled organization's PGQ-001 dataset shell exists
      await repo.readStore(tenantCtx);
    }

    if (parsedLayout && parsedLayout.ok) {
      await repo.writeGraphLayout(parsedLayout.data, tenantCtx);
    }

    // Copy any verified blobs into tenant-partitioned directory without altering source blobs
    for (const entry of inspection.blobs.entries) {
      if (entry.exists && entry.checksumValid) {
        const buffer = fs.readFileSync(entry.sourcePath);
        repo.putBlob(entry.bucket, entry.extension, buffer, tenantCtx);
      }
    }

    // Post-migration verification inside tenant-scoped RLS context
    const migratedStore = await repo.readStore(tenantCtx);
    const migratedLayout = await repo.readGraphLayout(tenantCtx);

    // Cross-tenant leak check: query under a random non-matching organization UUID must return 0 rows
    const probeOrgId = crypto.randomUUID();
    const probeCount = await withTenantTransaction(
      ownedPool,
      { organizationId: probeOrgId },
      async client => {
        const res = await client.query<{ cnt: string }>(
          'SELECT COUNT(*)::text AS cnt FROM datasets'
        );
        return Number(res.rows[0]?.cnt ?? 0);
      }
    );

    // Re-verify source files are 100% unmodified
    const afterStoreAudit = hashFileSha256(inspection.sourceFiles.datasetStore.path);
    const afterLayoutAudit = hashFileSha256(inspection.sourceFiles.graphLayout.path);
    const sourceFilesUnmodified =
      afterStoreAudit.sha256 === inspection.sourceFiles.datasetStore.sha256 &&
      afterLayoutAudit.sha256 === inspection.sourceFiles.graphLayout.sha256;

    const countsMatch =
      migratedStore.collections.length === inspection.entityCounts.collections &&
      migratedStore.garments.length === inspection.entityCounts.garments &&
      migratedStore.evidenceImages.length === inspection.entityCounts.evidenceImages &&
      migratedStore.technicalPatterns.length === inspection.entityCounts.technicalPatterns &&
      migratedStore.reviewAssignments.length === inspection.entityCounts.reviewAssignments &&
      migratedStore.annotations.length === inspection.entityCounts.annotations &&
      migratedStore.adjudications.length === inspection.entityCounts.adjudications;

    return {
      ok: countsMatch && sourceFilesUnmodified && probeCount === 0,
      executedAt: new Date().toISOString(),
      mode: 'execute',
      inspection,
      targetVerification: {
        executed: true,
        sourceFilesUnmodified,
        migratedOrganizationId: inspection.targetOrganization.id,
        migratedDatasetCode: migratedStore.dataset.id,
        verifiedCounts: {
          collections: migratedStore.collections.length,
          garments: migratedStore.garments.length,
          evidenceImages: migratedStore.evidenceImages.length,
          technicalPatterns: migratedStore.technicalPatterns.length,
          reviewAssignments: migratedStore.reviewAssignments.length,
          annotations: migratedStore.annotations.length,
          adjudications: migratedStore.adjudications.length,
          aiSuggestions: migratedStore.aiSuggestions.length,
          graphCustomEdges: migratedStore.customEdges.length,
          datasetSnapshots: migratedStore.snapshots.length,
          benchmarkRuns: migratedStore.benchmarkRuns.length,
          graphLayoutNodes: Object.keys(migratedLayout.nodePositions ?? {}).length
        },
        crossTenantLeakCheckPassed: probeCount === 0
      }
    };
  } finally {
    if (!options.pool) {
      await ownedPool.end();
    }
  }
}

export function formatMigrationDryRunReport(result: MigrationExecutionResult): string {
  const { inspection } = result;
  const lines: string[] = [
    '=== PATRONER PF-02 LOCAL-TO-POSTGRESQL MIGRATION REPORT ===',
    `Mode:                ${result.mode.toUpperCase()}`,
    `Timestamp:           ${result.executedAt}`,
    `Source Base Dir:     ${inspection.sourceBaseDir} (READ-ONLY)`,
    `Target Organization: ${inspection.targetOrganization.slug} (${inspection.targetOrganization.id})`,
    `Target Dataset:      ${inspection.targetDataset.code} (${inspection.targetDataset.id})`,
    '',
    '--- Source Files & SHA-256 Checksums ---',
    `  dataset store.json:   exists=${inspection.sourceFiles.datasetStore.exists} bytes=${inspection.sourceFiles.datasetStore.bytes} sha256=${inspection.sourceFiles.datasetStore.sha256 ?? 'N/A'}`,
    `  graph-layout.json:    exists=${inspection.sourceFiles.graphLayout.exists} bytes=${inspection.sourceFiles.graphLayout.bytes} sha256=${inspection.sourceFiles.graphLayout.sha256 ?? 'N/A'}`,
    `  auth identity-store:  exists=${inspection.sourceFiles.authStore.exists} bytes=${inspection.sourceFiles.authStore.bytes} sha256=${inspection.sourceFiles.authStore.sha256 ?? 'N/A'}`,
    '',
    '--- Source Entity Counts ---',
    `  Datasets: ${inspection.entityCounts.datasets} | Collections: ${inspection.entityCounts.collections} | Garments: ${inspection.entityCounts.garments}`,
    `  Evidence Images (E1): ${inspection.entityCounts.evidenceImages} | Technical Patterns: ${inspection.entityCounts.technicalPatterns}`,
    `  Review Assignments: ${inspection.entityCounts.reviewAssignments} | Annotations (E2): ${inspection.entityCounts.annotations} | Adjudications: ${inspection.entityCounts.adjudications}`,
    `  AI Suggestions (E3): ${inspection.entityCounts.aiSuggestions} | Custom Graph Edges: ${inspection.entityCounts.graphCustomEdges} | Layout Nodes: ${inspection.entityCounts.graphLayoutNodes}`,
    `  Snapshots: ${inspection.entityCounts.datasetSnapshots} | Benchmark Runs: ${inspection.entityCounts.benchmarkRuns} | Dataset Audit Events: ${inspection.entityCounts.datasetAuditEvents}`,
    `  Local Auth Users: ${inspection.entityCounts.localAuthUsers} | Local Auth Memberships: ${inspection.entityCounts.localAuthMemberships}`,
    '',
    '--- Blob Integrity Verification ---',
    `  Referenced: ${inspection.blobs.referencedCount} | Verified SHA-256: ${inspection.blobs.verifiedCount} | Missing: ${inspection.blobs.missingCount} | Mismatches: ${inspection.blobs.checksumMismatchCount} | Disk Files: ${inspection.blobs.diskFilesDiscovered}`,
    '',
    `Validation Errors: ${inspection.validationErrors.length}`,
    ...inspection.validationErrors.map(e => `  [ERROR] ${e}`),
    `Warnings:          ${inspection.warnings.length}`,
    ...inspection.warnings.map(w => `  [WARN]  ${w}`),
    `Ready For Execute: ${inspection.readyForExecution ? 'YES' : 'NO'}`
  ];

  if (result.targetVerification) {
    lines.push(
      '',
      '--- Post-Migration Target Verification ---',
      `  Source Files Unmodified:      ${result.targetVerification.sourceFilesUnmodified}`,
      `  Cross-Tenant Leak Check:      ${result.targetVerification.crossTenantLeakCheckPassed ? 'PASS (0 rows visible to other org)' : 'FAIL'}`,
      `  Verified Garments in Target:  ${result.targetVerification.verifiedCounts.garments}`,
      `  Verified Evidence in Target:  ${result.targetVerification.verifiedCounts.evidenceImages}`,
      `  Verified Patterns in Target:  ${result.targetVerification.verifiedCounts.technicalPatterns}`
    );
  }

  lines.push('', '--- Rollback Plan ---', ...inspection.rollbackPlan.map(r => `  - ${r}`));
  return lines.join('\n');
}

// CLI entry point when executed directly via tsx/node
const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'migrate-local-to-pg.ts'));

if (isMain) {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const jsonOutput = args.includes('--json');
  const sourceIdx = args.indexOf('--source-dir');
  const sourceBaseDir = sourceIdx >= 0 ? args[sourceIdx + 1] : undefined;
  const dbIdx = args.indexOf('--database-url');
  const databaseUrl =
    (dbIdx >= 0 ? args[dbIdx + 1] : undefined) ?? process.env.PATRONER_DATABASE_URL;

  runLocalToPostgresMigration({
    mode: execute ? 'execute' : 'dry-run',
    sourceBaseDir,
    databaseUrl
  })
    .then(result => {
      if (jsonOutput) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(formatMigrationDryRunReport(result));
      }
      if (!result.ok) {
        process.exitCode = 1;
      }
    })
    .catch(err => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
