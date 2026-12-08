/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type AdjudicationRecord,
  type AiSuggestionRecord,
  type AnnotationRecord,
  type AuditEventRecord,
  type BenchmarkRunRecord,
  type BenchmarkSplitName,
  type CollectionRecord,
  type DatasetAtelierStoreData,
  type DatasetSnapshotRecord,
  type EvidenceImageRecord,
  type GarmentHistoryEntry,
  type GarmentRecord,
  type GraphCustomEdgeRecord,
  type GraphLayoutState,
  type ReviewAssignmentRecord,
  type TechnicalPatternRecord
} from '../../src/features/dataset-atelier/domain/types';
import {
  CONTROLLED_DATASET_CODE,
  CONTROLLED_DATASET_ID,
  CONTROLLED_ORG_ID,
  isValidUuid
} from '../db/constants';
import { TenantContextError, withTenantTransaction } from '../db/tenant-context';
import {
  ALLOWED_BLOB_EXTENSIONS,
  SHA256_HEX_REGEX,
  buildDatasetExportManifest,
  createInitialGraphLayout,
  createInitialStoreData,
  mimeToExtension,
  patternFormatToExtension,
  type BlobBucket,
  type BlobDiskVerificationSummary,
  type DatasetAtelierStorageAdapter,
  type StoredBlobMetadata,
  type TenantStorageContext
} from './storage-adapter';

const ZERO_HASH = '0'.repeat(64);

function requireTenantCtx(ctx?: TenantStorageContext): TenantStorageContext {
  if (!ctx || !isValidUuid(ctx.organizationId)) {
    throw new TenantContextError(
      'TENANT_CONTEXT_MISSING',
      'PostgresDatasetAtelierRepository requires a valid organizationId UUID on every operation.'
    );
  }
  return ctx;
}

/**
 * Deterministic RFC-4122-shaped UUID derived from (organizationId, entityKind, logicalId).
 * If `logicalId` is already a valid UUID, returns it unchanged.
 */
export function toDeterministicTenantUuid(
  organizationId: string,
  entityKind: string,
  logicalId: string
): string {
  if (isValidUuid(logicalId)) {
    return logicalId.toLowerCase();
  }
  if (
    entityKind === 'dataset' &&
    organizationId.toLowerCase() === CONTROLLED_ORG_ID &&
    logicalId === CONTROLLED_DATASET_CODE
  ) {
    return CONTROLLED_DATASET_ID;
  }
  const digest = crypto
    .createHash('sha256')
    .update(`patroner-pf02:${organizationId.toLowerCase()}:${entityKind}:${logicalId}`)
    .digest();
  // Format first 16 bytes as valid UUID v5 / RFC-4122 variant
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toNullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function computeAuditHash(prevHash: string, payload: Record<string, unknown>): string {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${JSON.stringify(payload)}`)
    .digest('hex');
}

/**
 * Production-grade PostgreSQL 16+ Dataset Atelier repository enforcing strict
 * Row-Level Security (`SET LOCAL app.current_org_id`) on every transaction.
 *
 * Binary object storage remains tenant-partitioned local disk until PF-03 migrates
 * blobs to private object storage (OD-03).
 */
export class PostgresDatasetAtelierRepository implements DatasetAtelierStorageAdapter {
  readonly storageMode = 'postgresql-rls' as const;
  private readonly pool: Pool;
  private readonly blobBaseDir: string;

  constructor(pool: Pool, options: { readonly blobBaseDir?: string } = {}) {
    this.pool = pool;
    this.blobBaseDir = path.resolve(
      options.blobBaseDir ??
        process.env.PATRONER_DATASET_STORE_DIR ??
        path.resolve(process.cwd(), '.patroner-local-data', 'dataset-atelier')
    );
  }

  private resolveTenantBlobDir(ctx: TenantStorageContext, bucket: BlobBucket): string {
    const valid = requireTenantCtx(ctx);
    const tenantRoot = path.resolve(this.blobBaseDir, 'tenants', valid.organizationId, 'blobs', bucket);
    if (!tenantRoot.startsWith(this.blobBaseDir + path.sep)) {
      throw new Error('Tenant blob directory escaped confined storage base.');
    }
    fs.mkdirSync(tenantRoot, { recursive: true, mode: 0o700 });
    return tenantRoot;
  }

  private resolveConfinedBlobPath(
    ctx: TenantStorageContext,
    bucket: BlobBucket,
    sha256: string,
    extension: string
  ): string {
    const cleanExt = extension.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!SHA256_HEX_REGEX.test(sha256)) {
      throw new Error('Invalid SHA-256 digest format for blob access.');
    }
    if (!ALLOWED_BLOB_EXTENSIONS.has(cleanExt)) {
      throw new Error(`Unsupported storage blob extension "${extension}".`);
    }
    const dir = this.resolveTenantBlobDir(ctx, bucket);
    const target = path.resolve(dir, `${sha256}.${cleanExt}`);
    if (!target.startsWith(dir + path.sep)) {
      throw new Error('Blob path escaped confined tenant storage directory.');
    }
    return target;
  }

  private async ensureDatasetRow(
    client: PoolClient,
    organizationId: string,
    datasetCode: string = CONTROLLED_DATASET_CODE
  ): Promise<{ id: string; code: string; name: string; version: string; schema_version: string; purpose: string; ownership_basis: string; created_at: Date; updated_at: Date }> {
    const existing = await client.query(
      `SELECT id, code, name, version, schema_version, purpose, ownership_basis, created_at, updated_at
       FROM datasets
       WHERE code = $1
       LIMIT 1`,
      [datasetCode]
    );
    if (existing.rows.length > 0) {
      return existing.rows[0];
    }

    const initial = createInitialStoreData(new Date().toISOString(), 'PGQ-001').dataset;
    const datasetUuid = toDeterministicTenantUuid(organizationId, 'dataset', datasetCode);
    const inserted = await client.query(
      `INSERT INTO datasets (
         id, organization_id, code, name, version, schema_version,
         purpose, ownership_basis, target_garments, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 70, $9, $10)
       ON CONFLICT (organization_id, code) DO UPDATE
         SET updated_at = datasets.updated_at
       RETURNING id, code, name, version, schema_version, purpose, ownership_basis, created_at, updated_at`,
      [
        datasetUuid,
        organizationId,
        initial.id,
        initial.name,
        initial.version,
        initial.schemaVersion,
        initial.purpose,
        initial.ownershipBasis,
        initial.createdAt,
        initial.updatedAt
      ]
    );
    return inserted.rows[0];
  }

  async readStore(ctx?: TenantStorageContext): Promise<DatasetAtelierStoreData> {
    const validCtx = requireTenantCtx(ctx);
    return withTenantTransaction(
      this.pool,
      { organizationId: validCtx.organizationId, userId: validCtx.userId },
      async client => {
        const dsRow = await this.ensureDatasetRow(client, validCtx.organizationId);
        const datasetUuid: string = dsRow.id;
        const datasetCode: string = dsRow.code;

        const collectionsRes = await client.query(
          `SELECT * FROM collections WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const garmentsRes = await client.query(
          `SELECT * FROM garments WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const historyRes = await client.query(
          `SELECT * FROM garment_history_entries ORDER BY version DESC, created_at DESC`
        );
        const evidenceRes = await client.query(
          `SELECT * FROM evidence_images WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const patternsRes = await client.query(
          `SELECT * FROM technical_patterns WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const assignmentsRes = await client.query(
          `SELECT * FROM review_assignments WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const annotationsRes = await client.query(
          `SELECT * FROM annotations WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const adjudicationsRes = await client.query(
          `SELECT * FROM adjudications WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const suggestionsRes = await client.query(
          `SELECT * FROM ai_suggestions WHERE dataset_id = $1 ORDER BY created_at DESC`,
          [datasetUuid]
        );
        const edgesRes = await client.query(
          `SELECT * FROM graph_custom_edges WHERE dataset_id = $1 ORDER BY created_at ASC`,
          [datasetUuid]
        );
        const partitionsRes = await client.query(
          `SELECT * FROM benchmark_partitions WHERE dataset_id = $1`,
          [datasetUuid]
        );
        const snapshotsRes = await client.query(
          `SELECT * FROM dataset_snapshots WHERE dataset_id = $1 ORDER BY created_at DESC`,
          [datasetUuid]
        );
        const runsRes = await client.query(
          `SELECT * FROM benchmark_runs WHERE dataset_id = $1 ORDER BY created_at DESC`,
          [datasetUuid]
        );
        const auditsRes = await client.query(
          `SELECT * FROM audit_events
           WHERE organization_id = $1 AND dataset_id = $2
           ORDER BY seq_id DESC
           LIMIT 500`,
          [validCtx.organizationId, datasetUuid]
        );

        const garmentCodeByUuid = new Map<string, string>();
        for (const row of garmentsRes.rows) {
          garmentCodeByUuid.set(row.id, row.garment_code);
        }

        const historyByGarmentUuid = new Map<string, GarmentHistoryEntry[]>();
        for (const row of historyRes.rows) {
          const list = historyByGarmentUuid.get(row.garment_id) ?? [];
          list.push({
            id: row.id,
            version: Number(row.version),
            timestamp: toIso(row.created_at),
            actor: row.actor_label,
            action: row.action,
            summary: row.summary
          });
          historyByGarmentUuid.set(row.garment_id, list);
        }

        const collections: CollectionRecord[] = collectionsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          name: r.name,
          code: r.code,
          seasonOrGroup: r.season_or_group,
          description: r.description,
          createdAt: toIso(r.created_at),
          createdBy: r.created_by_label
        }));

        const garments: GarmentRecord[] = garmentsRes.rows.map(r => ({
          id: r.garment_code,
          datasetId: datasetCode,
          schemaVersion: r.schema_version,
          recordVersion: Number(r.record_version),
          category: r.category,
          subtype: r.subtype,
          collectionId: r.collection_id ?? null,
          displayName: r.display_name,
          description: r.description,
          physicalSizeLabel: r.physical_size_label,
          sizeLabelState: r.size_label_state,
          knownMeasurements: Array.isArray(r.known_measurements) ? r.known_measurements : [],
          ownershipBasis: r.ownership_basis,
          ownerReference: r.owner_reference,
          ownershipNotes: r.ownership_notes,
          rightsClearanceState: r.rights_clearance_state,
          lifecycleState: r.lifecycle_state,
          createdAt: toIso(r.created_at),
          createdBy: r.created_by_label,
          updatedAt: toIso(r.updated_at),
          updatedBy: r.updated_by_label,
          history: historyByGarmentUuid.get(r.id) ?? []
        }));

        const evidenceImages: EvidenceImageRecord[] = evidenceRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
          evidenceLevel: 'E1',
          revision: Number(r.revision),
          viewType: r.view_type,
          originalFileName: r.original_file_name,
          detectedMimeType: r.detected_mime_type,
          width: Number(r.width),
          height: Number(r.height),
          pixelCount: Number(r.pixel_count),
          originalSizeBytes: Number(r.original_size_bytes),
          originalSha256: String(r.original_sha256).trim(),
          previewSizeBytes: Number(r.preview_size_bytes),
          previewSha256: String(r.preview_sha256).trim(),
          previewMetadataStripped: Boolean(r.preview_metadata_stripped),
          sourceIdentity: r.source_identity,
          captureDate: r.capture_date,
          uploadedAt: toIso(r.created_at),
          uploadedBy: r.uploaded_by_label,
          rightsDeclaration: r.rights_declaration,
          integrityState: r.integrity_state,
          malwareScanStatus: r.malware_scan_status,
          qualityWarnings: Array.isArray(r.quality_warnings) ? r.quality_warnings : [],
          processingHistory: Array.isArray(r.processing_history) ? r.processing_history : [],
          originalUrl: `/api/v1/dataset-atelier/media/${r.id}/original`,
          previewUrl: `/api/v1/dataset-atelier/media/${r.id}/preview`
        }));

        const technicalPatterns: TechnicalPatternRecord[] = patternsRes.rows.map(r => {
          const sha = r.sha256 ? String(r.sha256).trim() : null;
          return {
            id: r.id,
            datasetId: datasetCode,
            garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
            classification: r.classification,
            authorityLevel: r.authority_level,
            isE3GroundTruth: Boolean(r.is_e3_ground_truth),
            sourceFormat: r.source_format,
            nativePreviewSupported: Boolean(r.native_preview_supported),
            originalFileName: r.original_file_name,
            fileSizeBytes: Number(r.file_size_bytes),
            sha256: sha,
            malwareScanStatus: r.malware_scan_status,
            revision: r.revision,
            sourceAttribution: r.source_attribution,
            approvalState: r.approval_state,
            approvalDate: r.approval_date,
            sizeRange: r.size_range,
            units: r.units,
            seamAllowanceMetadata: r.seam_allowance_metadata,
            grainlineNotchMetadata: r.grainline_notch_metadata,
            technicalDocumentation: r.technical_documentation,
            createdAt: toIso(r.created_at),
            createdBy: r.created_by_label,
            fileUrl: sha ? `/api/v1/dataset-atelier/patterns/${r.id}/file` : null
          };
        });

        const reviewAssignments: ReviewAssignmentRecord[] = assignmentsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
          reviewerA: {
            slot: 'reviewer-a',
            reviewerUserId: r.reviewer_a_user_id ?? null,
            reviewerName: r.reviewer_a_name,
            status: r.reviewer_a_status,
            latestAnnotationId: r.reviewer_a_latest_annotation_id ?? null,
            submittedAnnotationId: r.reviewer_a_submitted_annotation_id ?? null,
            submittedAt: toNullableIso(r.reviewer_a_submitted_at)
          },
          reviewerB: {
            slot: 'reviewer-b',
            reviewerUserId: r.reviewer_b_user_id ?? null,
            reviewerName: r.reviewer_b_name,
            status: r.reviewer_b_status,
            latestAnnotationId: r.reviewer_b_latest_annotation_id ?? null,
            submittedAnnotationId: r.reviewer_b_submitted_annotation_id ?? null,
            submittedAt: toNullableIso(r.reviewer_b_submitted_at)
          },
          isolationPolicyNote: r.isolation_policy_note,
          createdAt: toIso(r.created_at),
          updatedAt: toIso(r.updated_at)
        }));

        const annotations: AnnotationRecord[] = annotationsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
          evidenceLevel: r.evidence_level,
          reviewerSlot: r.reviewer_slot,
          reviewerUserId: r.author_user_id,
          reviewerName: r.reviewer_name,
          revision: Number(r.revision),
          status: r.status,
          locked: Boolean(r.locked),
          observations: r.observations ?? {},
          regionMarkers: Array.isArray(r.region_markers) ? r.region_markers : [],
          reviewerComments: r.reviewer_comments,
          createdAt: toIso(r.created_at),
          updatedAt: toIso(r.updated_at),
          submittedAt: toNullableIso(r.submitted_at)
        }));

        const adjudications: AdjudicationRecord[] = adjudicationsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
          evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH',
          reviewerASubmissionId: r.reviewer_a_submission_id,
          reviewerBSubmissionId: r.reviewer_b_submission_id,
          status: r.status,
          disagreementCount: Number(r.disagreement_count),
          adjudicatorUserId: r.adjudicator_user_id ?? null,
          adjudicatorName: r.adjudicator_name ?? null,
          summaryJustification: r.summary_justification,
          decisions: r.decisions ?? {},
          createdAt: toIso(r.created_at),
          resolvedAt: toNullableIso(r.resolved_at)
        }));

        const aiSuggestions: AiSuggestionRecord[] = suggestionsRes.rows.map(r => {
          const p = (r.payload ?? {}) as Record<string, unknown>;
          return {
            id: r.id,
            datasetId: datasetCode,
            garmentId: garmentCodeByUuid.get(r.garment_id) ?? r.garment_id,
            authority: 'AI_SUGGESTION_NON_AUTHORITATIVE',
            sourceType: r.source_type,
            modelId: r.model_id ?? null,
            createdAt: toIso(r.created_at),
            summary: String(p.summary ?? ''),
            suggestedCategory: (p.suggestedCategory as AiSuggestionRecord['suggestedCategory']) ?? 'dresses',
            suggestedSubtype: String(p.suggestedSubtype ?? ''),
            missingViews: Array.isArray(p.missingViews) ? p.missingViews : [],
            duplicateWarnings: Array.isArray(p.duplicateWarnings) ? p.duplicateWarnings : [],
            visibleDetailHints: Array.isArray(p.visibleDetailHints) ? p.visibleDetailHints : [],
            disclaimer: String(
              p.disclaimer ??
                'Non-authoritative Dataset Health Assistant guidance only. Never modifies E1 evidence, E2 human ground truth, or E3 pattern authority.'
            )
          };
        });

        const customEdges: GraphCustomEdgeRecord[] = edgesRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          kind: r.kind,
          sourceNodeId: r.source_node_id,
          sourceKind: r.source_kind,
          targetNodeId: r.target_node_id,
          targetKind: r.target_kind,
          label: r.label,
          createdAt: toIso(r.created_at)
        }));

        const benchmarkPartitions: Record<string, BenchmarkSplitName> = {};
        for (const r of partitionsRes.rows) {
          const code = garmentCodeByUuid.get(r.garment_id) ?? r.garment_id;
          benchmarkPartitions[code] = r.split_name as BenchmarkSplitName;
        }

        const snapshots: DatasetSnapshotRecord[] = snapshotsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          datasetVersion: r.dataset_version,
          label: r.label,
          createdAt: toIso(r.created_at),
          createdBy: r.created_by_label,
          totalGarments: Number(r.total_garments),
          eligibleGarments: Number(r.eligible_garments),
          totalEvidenceImages: Number(r.total_evidence_images),
          partitionSummary: r.partition_summary ?? {
            unassigned: 0,
            development: 0,
            qualification: 0,
            holdout: 0
          },
          manifestSha256: String(r.manifest_sha256).trim(),
          qualificationClaimed: false,
          notes: r.notes
        }));

        const benchmarkRuns: BenchmarkRunRecord[] = runsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          snapshotId: r.snapshot_id,
          modelConfigRef: r.model_config_ref,
          createdAt: toIso(r.created_at),
          status: r.status,
          sampleSize: Number(r.sample_size),
          honestyNote: r.honesty_note
        }));

        const auditEvents: AuditEventRecord[] = auditsRes.rows.map(r => ({
          id: r.id,
          datasetId: datasetCode,
          timestamp: toIso(r.created_at),
          actor: r.actor_label ?? r.actor_email ?? 'system',
          eventType: r.event_type,
          entityType: r.entity_type,
          entityId: r.entity_id,
          summary: r.summary
        }));

        return {
          schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
          dataset: {
            id: datasetCode as 'PGQ-001',
            name: dsRow.name as DatasetAtelierStoreData['dataset']['name'],
            version: dsRow.version as DatasetAtelierStoreData['dataset']['version'],
            schemaVersion: dsRow.schema_version as DatasetAtelierStoreData['dataset']['schemaVersion'],
            purpose: dsRow.purpose,
            ownershipBasis: dsRow.ownership_basis,
            createdAt: toIso(dsRow.created_at),
            updatedAt: toIso(dsRow.updated_at)
          },
          collections,
          garments,
          evidenceImages,
          technicalPatterns,
          reviewAssignments,
          annotations,
          adjudications,
          aiSuggestions,
          customEdges,
          benchmarkPartitions,
          snapshots,
          benchmarkRuns,
          auditEvents
        };
      }
    );
  }

  async writeStore(next: DatasetAtelierStoreData, ctx?: TenantStorageContext): Promise<void> {
    const validCtx = requireTenantCtx(ctx);
    const orgId = validCtx.organizationId;
    const actorUserId =
      validCtx.userId && isValidUuid(validCtx.userId) ? validCtx.userId : null;

    await withTenantTransaction(
      this.pool,
      { organizationId: orgId, userId: actorUserId },
      async client => {
        const dsRow = await this.ensureDatasetRow(client, orgId, next.dataset.id);
        const datasetUuid = dsRow.id;

        await client.query(
          `UPDATE datasets
           SET name = $2, version = $3, schema_version = $4, purpose = $5,
               ownership_basis = $6, updated_at = $7
           WHERE id = $1`,
          [
            datasetUuid,
            next.dataset.name,
            next.dataset.version,
            next.dataset.schemaVersion,
            next.dataset.purpose,
            next.dataset.ownershipBasis,
            next.dataset.updatedAt
          ]
        );

        // 1. Collections
        const collectionIdMap = new Map<string, string>();
        const collectionUuids: string[] = [];
        for (const col of next.collections) {
          const colUuid = toDeterministicTenantUuid(orgId, 'collection', col.id);
          collectionIdMap.set(col.id, colUuid);
          collectionUuids.push(colUuid);
          await client.query(
            `INSERT INTO collections (
               id, organization_id, dataset_id, code, name, season_or_group,
               description, created_by_user_id, created_by_label, created_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (id) DO UPDATE SET
               code = EXCLUDED.code,
               name = EXCLUDED.name,
               season_or_group = EXCLUDED.season_or_group,
               description = EXCLUDED.description`,
            [
              colUuid,
              orgId,
              datasetUuid,
              col.code,
              col.name,
              col.seasonOrGroup,
              col.description,
              actorUserId,
              col.createdBy,
              col.createdAt
            ]
          );
        }

        // 2. Garments & append-only garment_history_entries
        const garmentUuidByCode = new Map<string, string>();
        const garmentUuids: string[] = [];
        for (const g of next.garments) {
          const gUuid = toDeterministicTenantUuid(orgId, 'garment', g.id);
          garmentUuidByCode.set(g.id, gUuid);
          garmentUuids.push(gUuid);
          const colUuid = g.collectionId
            ? (collectionIdMap.get(g.collectionId) ??
              toDeterministicTenantUuid(orgId, 'collection', g.collectionId))
            : null;
          await client.query(
            `INSERT INTO garments (
               id, organization_id, dataset_id, garment_code, collection_id,
               schema_version, record_version, category, subtype, display_name,
               description, physical_size_label, size_label_state, known_measurements,
               ownership_basis, owner_reference, ownership_notes,
               rights_clearance_state, lifecycle_state,
               created_by_user_id, created_by_label, updated_by_user_id, updated_by_label,
               created_at, updated_at
             )
             VALUES (
               $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14::jsonb, $15, $16, $17, $18, $19,
               $20, $21, $22, $23, $24, $25
             )
             ON CONFLICT (id) DO UPDATE SET
               collection_id = EXCLUDED.collection_id,
               record_version = EXCLUDED.record_version,
               category = EXCLUDED.category,
               subtype = EXCLUDED.subtype,
               display_name = EXCLUDED.display_name,
               description = EXCLUDED.description,
               physical_size_label = EXCLUDED.physical_size_label,
               size_label_state = EXCLUDED.size_label_state,
               known_measurements = EXCLUDED.known_measurements,
               ownership_basis = EXCLUDED.ownership_basis,
               owner_reference = EXCLUDED.owner_reference,
               ownership_notes = EXCLUDED.ownership_notes,
               rights_clearance_state = EXCLUDED.rights_clearance_state,
               lifecycle_state = EXCLUDED.lifecycle_state,
               updated_by_user_id = EXCLUDED.updated_by_user_id,
               updated_by_label = EXCLUDED.updated_by_label,
               updated_at = EXCLUDED.updated_at`,
            [
              gUuid,
              orgId,
              datasetUuid,
              g.id,
              colUuid,
              g.schemaVersion,
              g.recordVersion,
              g.category,
              g.subtype,
              g.displayName,
              g.description,
              g.physicalSizeLabel,
              g.sizeLabelState,
              JSON.stringify(g.knownMeasurements),
              g.ownershipBasis,
              g.ownerReference,
              g.ownershipNotes,
              g.rightsClearanceState,
              g.lifecycleState,
              actorUserId,
              g.createdBy,
              actorUserId,
              g.updatedBy,
              g.createdAt,
              g.updatedAt
            ]
          );

          for (const h of g.history) {
            const histUuid = toDeterministicTenantUuid(orgId, 'garment-history', `${g.id}:${h.id}`);
            await client.query(
              `INSERT INTO garment_history_entries (
                 id, organization_id, garment_id, version, action, summary,
                 actor_user_id, actor_label, created_at
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT (id) DO NOTHING`,
              [histUuid, orgId, gUuid, h.version, h.action, h.summary, actorUserId, h.actor, h.timestamp]
            );
          }
        }

        // Remove deleted collections AFTER garments have detached collection_id = null
        if (collectionUuids.length === 0) {
          await client.query(`DELETE FROM collections WHERE dataset_id = $1`, [datasetUuid]);
        } else {
          await client.query(
            `DELETE FROM collections WHERE dataset_id = $1 AND NOT (id = ANY($2::uuid[]))`,
            [datasetUuid, collectionUuids]
          );
        }

        // Remove empty garments explicitly deleted via DELETE /garments/:id
        // Never cascade-delete rows with append-only garment_history_entries (PF-02 immutability guard).
        if (garmentUuids.length === 0) {
          await client.query(`DELETE FROM benchmark_partitions WHERE dataset_id = $1`, [datasetUuid]);
          await client.query(
            `DELETE FROM garments g
             WHERE g.dataset_id = $1
               AND NOT EXISTS (SELECT 1 FROM evidence_images e WHERE e.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM technical_patterns p WHERE p.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM annotations a WHERE a.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM garment_history_entries h WHERE h.garment_id = g.id)`,
            [datasetUuid]
          );
        } else {
          await client.query(
            `DELETE FROM garments g
             WHERE g.dataset_id = $1
               AND NOT (g.id = ANY($2::uuid[]))
               AND NOT EXISTS (SELECT 1 FROM evidence_images e WHERE e.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM technical_patterns p WHERE p.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM annotations a WHERE a.garment_id = g.id)
               AND NOT EXISTS (SELECT 1 FROM garment_history_entries h WHERE h.garment_id = g.id)`,
            [datasetUuid, garmentUuids]
          );
        }

        // 3. E1 Evidence Images
        for (const ev of next.evidenceImages) {
          const gUuid =
            garmentUuidByCode.get(ev.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', ev.garmentId);
          const evUuid = toDeterministicTenantUuid(orgId, 'evidence', ev.id);
          await client.query(
            `INSERT INTO evidence_images (
               id, organization_id, dataset_id, garment_id, evidence_level, revision,
               view_type, original_file_name, detected_mime_type, width, height,
               pixel_count, original_size_bytes, original_sha256, preview_size_bytes,
               preview_sha256, preview_metadata_stripped, source_identity, capture_date,
               uploaded_by_user_id, uploaded_by_label, rights_declaration, integrity_state,
               malware_scan_status, quality_warnings, processing_history, created_at
             )
             VALUES (
               $1, $2, $3, $4, 'E1', $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15, $16, $17, $18,
               $19, $20, $21, $22, $23, $24::jsonb, $25::jsonb, $26
             )
             ON CONFLICT (id) DO UPDATE SET
               view_type = EXCLUDED.view_type,
               rights_declaration = EXCLUDED.rights_declaration,
               source_identity = EXCLUDED.source_identity,
               capture_date = EXCLUDED.capture_date,
               integrity_state = EXCLUDED.integrity_state,
               processing_history = EXCLUDED.processing_history`,
            [
              evUuid,
              orgId,
              datasetUuid,
              gUuid,
              ev.revision,
              ev.viewType,
              ev.originalFileName,
              ev.detectedMimeType,
              ev.width,
              ev.height,
              ev.pixelCount,
              ev.originalSizeBytes,
              ev.originalSha256,
              ev.previewSizeBytes,
              ev.previewSha256,
              ev.previewMetadataStripped,
              ev.sourceIdentity,
              ev.captureDate,
              actorUserId,
              ev.uploadedBy,
              ev.rightsDeclaration,
              ev.integrityState,
              ev.malwareScanStatus ?? 'not-scanned-clamav-deferred',
              JSON.stringify(ev.qualityWarnings),
              JSON.stringify(ev.processingHistory),
              ev.uploadedAt
            ]
          );
        }

        // 4. E3 & Derived Technical Patterns
        for (const pat of next.technicalPatterns) {
          const gUuid =
            garmentUuidByCode.get(pat.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', pat.garmentId);
          const patUuid = toDeterministicTenantUuid(orgId, 'pattern', pat.id);
          await client.query(
            `INSERT INTO technical_patterns (
               id, organization_id, dataset_id, garment_id, classification,
               authority_level, is_e3_ground_truth, source_format, native_preview_supported,
               original_file_name, file_size_bytes, sha256, revision, source_attribution,
               approval_state, approval_date, size_range, units, seam_allowance_metadata,
               grainline_notch_metadata, technical_documentation, malware_scan_status,
               created_by_user_id, created_by_label, created_at
             )
             VALUES (
               $1, $2, $3, $4, $5, $6, $7, $8, $9,
               $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
               $20, $21, $22, $23, $24, $25
             )
             ON CONFLICT (id) DO NOTHING`,
            [
              patUuid,
              orgId,
              datasetUuid,
              gUuid,
              pat.classification,
              pat.authorityLevel,
              pat.isE3GroundTruth,
              pat.sourceFormat,
              pat.nativePreviewSupported,
              pat.originalFileName,
              pat.fileSizeBytes,
              pat.sha256,
              pat.revision,
              pat.sourceAttribution,
              pat.approvalState,
              pat.approvalDate,
              pat.sizeRange,
              pat.units,
              pat.seamAllowanceMetadata,
              pat.grainlineNotchMetadata,
              pat.technicalDocumentation,
              pat.malwareScanStatus ?? 'not-scanned-clamav-deferred',
              actorUserId,
              pat.createdBy,
              pat.createdAt
            ]
          );
        }

        // 5. E2 Annotations (respect locked-annotation immutability trigger!)
        const annotationUuidById = new Map<string, string>();
        for (const ann of next.annotations) {
          const gUuid =
            garmentUuidByCode.get(ann.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', ann.garmentId);
          const annUuid = toDeterministicTenantUuid(orgId, 'annotation', ann.id);
          annotationUuidById.set(ann.id, annUuid);

          const authorUuid =
            ann.reviewerUserId && isValidUuid(ann.reviewerUserId)
              ? ann.reviewerUserId
              : actorUserId;
          if (!authorUuid) {
            throw new Error(
              `Annotation "${ann.id}" requires an authenticated author user UUID in PostgreSQL mode.`
            );
          }

          // Check whether row already exists and is locked — never fire UPDATE on locked rows
          const existingAnn = await client.query<{ locked: boolean }>(
            `SELECT locked FROM annotations WHERE id = $1`,
            [annUuid]
          );
          if (existingAnn.rows.length === 0) {
            await client.query(
              `INSERT INTO annotations (
                 id, organization_id, dataset_id, garment_id, evidence_level,
                 reviewer_slot, author_user_id, reviewer_name, revision, status,
                 locked, observations, region_markers, reviewer_comments,
                 created_at, updated_at, submitted_at
               )
               VALUES (
                 $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                 $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17
               )`,
              [
                annUuid,
                orgId,
                datasetUuid,
                gUuid,
                ann.evidenceLevel,
                ann.reviewerSlot,
                authorUuid,
                ann.reviewerName,
                ann.revision,
                ann.status,
                ann.locked,
                JSON.stringify(ann.observations),
                JSON.stringify(ann.regionMarkers),
                ann.reviewerComments,
                ann.createdAt,
                ann.updatedAt,
                ann.submittedAt
              ]
            );
          } else if (!existingAnn.rows[0].locked) {
            await client.query(
              `UPDATE annotations
               SET evidence_level = $2,
                   reviewer_name = $3,
                   status = $4,
                   locked = $5,
                   observations = $6::jsonb,
                   region_markers = $7::jsonb,
                   reviewer_comments = $8,
                   updated_at = $9,
                   submitted_at = $10
               WHERE id = $1`,
              [
                annUuid,
                ann.evidenceLevel,
                ann.reviewerName,
                ann.status,
                ann.locked,
                JSON.stringify(ann.observations),
                JSON.stringify(ann.regionMarkers),
                ann.reviewerComments,
                ann.updatedAt,
                ann.submittedAt
              ]
            );
          }
        }

        // 6. Review Assignments
        for (const ra of next.reviewAssignments) {
          const gUuid =
            garmentUuidByCode.get(ra.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', ra.garmentId);
          const raUuid = toDeterministicTenantUuid(orgId, 'review-assignment', ra.id);
          const revALatest = ra.reviewerA.latestAnnotationId
            ? (annotationUuidById.get(ra.reviewerA.latestAnnotationId) ??
              toDeterministicTenantUuid(orgId, 'annotation', ra.reviewerA.latestAnnotationId))
            : null;
          const revASub = ra.reviewerA.submittedAnnotationId
            ? (annotationUuidById.get(ra.reviewerA.submittedAnnotationId) ??
              toDeterministicTenantUuid(orgId, 'annotation', ra.reviewerA.submittedAnnotationId))
            : null;
          const revBLatest = ra.reviewerB.latestAnnotationId
            ? (annotationUuidById.get(ra.reviewerB.latestAnnotationId) ??
              toDeterministicTenantUuid(orgId, 'annotation', ra.reviewerB.latestAnnotationId))
            : null;
          const revBSub = ra.reviewerB.submittedAnnotationId
            ? (annotationUuidById.get(ra.reviewerB.submittedAnnotationId) ??
              toDeterministicTenantUuid(orgId, 'annotation', ra.reviewerB.submittedAnnotationId))
            : null;

          await client.query(
            `INSERT INTO review_assignments (
               id, organization_id, dataset_id, garment_id,
               reviewer_a_user_id, reviewer_a_name, reviewer_a_status,
               reviewer_a_latest_annotation_id, reviewer_a_submitted_annotation_id, reviewer_a_submitted_at,
               reviewer_b_user_id, reviewer_b_name, reviewer_b_status,
               reviewer_b_latest_annotation_id, reviewer_b_submitted_annotation_id, reviewer_b_submitted_at,
               isolation_policy_note, created_at, updated_at
             )
             VALUES (
               $1, $2, $3, $4,
               $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15, $16,
               $17, $18, $19
             )
             ON CONFLICT (organization_id, garment_id) DO UPDATE SET
               reviewer_a_user_id = EXCLUDED.reviewer_a_user_id,
               reviewer_a_name = EXCLUDED.reviewer_a_name,
               reviewer_a_status = EXCLUDED.reviewer_a_status,
               reviewer_a_latest_annotation_id = EXCLUDED.reviewer_a_latest_annotation_id,
               reviewer_a_submitted_annotation_id = EXCLUDED.reviewer_a_submitted_annotation_id,
               reviewer_a_submitted_at = EXCLUDED.reviewer_a_submitted_at,
               reviewer_b_user_id = EXCLUDED.reviewer_b_user_id,
               reviewer_b_name = EXCLUDED.reviewer_b_name,
               reviewer_b_status = EXCLUDED.reviewer_b_status,
               reviewer_b_latest_annotation_id = EXCLUDED.reviewer_b_latest_annotation_id,
               reviewer_b_submitted_annotation_id = EXCLUDED.reviewer_b_submitted_annotation_id,
               reviewer_b_submitted_at = EXCLUDED.reviewer_b_submitted_at,
               updated_at = EXCLUDED.updated_at`,
            [
              raUuid,
              orgId,
              datasetUuid,
              gUuid,
              ra.reviewerA.reviewerUserId && isValidUuid(ra.reviewerA.reviewerUserId)
                ? ra.reviewerA.reviewerUserId
                : null,
              ra.reviewerA.reviewerName,
              ra.reviewerA.status,
              revALatest,
              revASub,
              ra.reviewerA.submittedAt,
              ra.reviewerB.reviewerUserId && isValidUuid(ra.reviewerB.reviewerUserId)
                ? ra.reviewerB.reviewerUserId
                : null,
              ra.reviewerB.reviewerName,
              ra.reviewerB.status,
              revBLatest,
              revBSub,
              ra.reviewerB.submittedAt,
              ra.isolationPolicyNote,
              ra.createdAt,
              ra.updatedAt
            ]
          );
        }

        // 7. Adjudications (DB trigger enforces OD-04 3-person SoD!)
        for (const adj of next.adjudications) {
          const gUuid =
            garmentUuidByCode.get(adj.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', adj.garmentId);
          const adjUuid = toDeterministicTenantUuid(orgId, 'adjudication', adj.id);
          const subAUuid =
            annotationUuidById.get(adj.reviewerASubmissionId) ??
            toDeterministicTenantUuid(orgId, 'annotation', adj.reviewerASubmissionId);
          const subBUuid =
            annotationUuidById.get(adj.reviewerBSubmissionId) ??
            toDeterministicTenantUuid(orgId, 'annotation', adj.reviewerBSubmissionId);

          await client.query(
            `INSERT INTO adjudications (
               id, organization_id, dataset_id, garment_id, evidence_level,
               reviewer_a_submission_id, reviewer_b_submission_id, status,
               disagreement_count, adjudicator_user_id, adjudicator_name,
               summary_justification, decisions, created_at, resolved_at
             )
             VALUES (
               $1, $2, $3, $4, 'E2_ADJUDICATED_GROUND_TRUTH',
               $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14
             )
             ON CONFLICT (organization_id, garment_id) DO UPDATE SET
               reviewer_a_submission_id = EXCLUDED.reviewer_a_submission_id,
               reviewer_b_submission_id = EXCLUDED.reviewer_b_submission_id,
               status = EXCLUDED.status,
               disagreement_count = EXCLUDED.disagreement_count,
               adjudicator_user_id = EXCLUDED.adjudicator_user_id,
               adjudicator_name = EXCLUDED.adjudicator_name,
               summary_justification = EXCLUDED.summary_justification,
               decisions = EXCLUDED.decisions,
               resolved_at = EXCLUDED.resolved_at`,
            [
              adjUuid,
              orgId,
              datasetUuid,
              gUuid,
              subAUuid,
              subBUuid,
              adj.status,
              adj.disagreementCount,
              adj.adjudicatorUserId && isValidUuid(adj.adjudicatorUserId)
                ? adj.adjudicatorUserId
                : null,
              adj.adjudicatorName,
              adj.summaryJustification,
              JSON.stringify(adj.decisions),
              adj.createdAt,
              adj.resolvedAt
            ]
          );
        }

        // 8. Non-authoritative AI suggestions
        const suggestionUuids: string[] = [];
        for (const sug of next.aiSuggestions) {
          const gUuid =
            garmentUuidByCode.get(sug.garmentId) ??
            toDeterministicTenantUuid(orgId, 'garment', sug.garmentId);
          const sugUuid = toDeterministicTenantUuid(orgId, 'ai-suggestion', sug.id);
          suggestionUuids.push(sugUuid);
          await client.query(
            `INSERT INTO ai_suggestions (
               id, organization_id, dataset_id, garment_id, authority,
               source_type, model_id, payload, created_by_user_id, created_at
             )
             VALUES ($1, $2, $3, $4, 'AI_SUGGESTION_NON_AUTHORITATIVE', $5, $6, $7::jsonb, $8, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              sugUuid,
              orgId,
              datasetUuid,
              gUuid,
              sug.sourceType,
              sug.modelId,
              JSON.stringify({
                summary: sug.summary,
                suggestedCategory: sug.suggestedCategory,
                suggestedSubtype: sug.suggestedSubtype,
                missingViews: sug.missingViews,
                duplicateWarnings: sug.duplicateWarnings,
                visibleDetailHints: sug.visibleDetailHints,
                disclaimer: sug.disclaimer
              }),
              actorUserId,
              sug.createdAt
            ]
          );
        }
        if (suggestionUuids.length === 0) {
          await client.query(`DELETE FROM ai_suggestions WHERE dataset_id = $1`, [datasetUuid]);
        } else {
          await client.query(
            `DELETE FROM ai_suggestions WHERE dataset_id = $1 AND NOT (id = ANY($2::uuid[]))`,
            [datasetUuid, suggestionUuids]
          );
        }

        // 9. Semantic Graph Custom Edges
        const edgeUuids: string[] = [];
        for (const edge of next.customEdges) {
          const edgeUuid = toDeterministicTenantUuid(orgId, 'graph-edge', edge.id);
          edgeUuids.push(edgeUuid);
          await client.query(
            `INSERT INTO graph_custom_edges (
               id, organization_id, dataset_id, kind, source_node_id, source_kind,
               target_node_id, target_kind, label, created_by_user_id, created_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (id) DO NOTHING`,
            [
              edgeUuid,
              orgId,
              datasetUuid,
              edge.kind,
              edge.sourceNodeId,
              edge.sourceKind,
              edge.targetNodeId,
              edge.targetKind,
              edge.label,
              actorUserId,
              edge.createdAt
            ]
          );
        }
        if (edgeUuids.length === 0) {
          await client.query(`DELETE FROM graph_custom_edges WHERE dataset_id = $1`, [datasetUuid]);
        } else {
          await client.query(
            `DELETE FROM graph_custom_edges WHERE dataset_id = $1 AND NOT (id = ANY($2::uuid[]))`,
            [datasetUuid, edgeUuids]
          );
        }

        // 10. Benchmark Partitions
        const partitionGarmentUuids: string[] = [];
        for (const [garmentCode, splitName] of Object.entries(next.benchmarkPartitions)) {
          const gUuid = garmentUuidByCode.get(garmentCode);
          if (!gUuid) continue;
          partitionGarmentUuids.push(gUuid);
          await client.query(
            `INSERT INTO benchmark_partitions (
               organization_id, dataset_id, garment_id, split_name, updated_by_user_id, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, NOW())
             ON CONFLICT (organization_id, dataset_id, garment_id) DO UPDATE SET
               split_name = EXCLUDED.split_name,
               updated_by_user_id = EXCLUDED.updated_by_user_id,
               updated_at = NOW()`,
            [orgId, datasetUuid, gUuid, splitName, actorUserId]
          );
        }
        if (partitionGarmentUuids.length === 0) {
          await client.query(`DELETE FROM benchmark_partitions WHERE dataset_id = $1`, [datasetUuid]);
        } else {
          await client.query(
            `DELETE FROM benchmark_partitions WHERE dataset_id = $1 AND NOT (garment_id = ANY($2::uuid[]))`,
            [datasetUuid, partitionGarmentUuids]
          );
        }

        // 11. Immutable Dataset Snapshots (append-only!)
        for (const snap of next.snapshots) {
          const snapUuid = toDeterministicTenantUuid(orgId, 'snapshot', snap.id);
          await client.query(
            `INSERT INTO dataset_snapshots (
               id, organization_id, dataset_id, dataset_version, label,
               total_garments, eligible_garments, total_evidence_images,
               partition_summary, manifest_sha256, qualification_claimed,
               notes, created_by_user_id, created_by_label, created_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, FALSE, $11, $12, $13, $14)
             ON CONFLICT (id) DO NOTHING`,
            [
              snapUuid,
              orgId,
              datasetUuid,
              snap.datasetVersion,
              snap.label,
              snap.totalGarments,
              snap.eligibleGarments,
              snap.totalEvidenceImages,
              JSON.stringify(snap.partitionSummary),
              snap.manifestSha256,
              snap.notes,
              actorUserId,
              snap.createdBy,
              snap.createdAt
            ]
          );
        }

        // 12. Append-Only Hash-Chained Dataset Audit Events
        const existingAuditsRes = await client.query<{ id: string }>(
          `SELECT id FROM audit_events WHERE organization_id = $1 AND dataset_id = $2`,
          [orgId, datasetUuid]
        );
        const existingAuditIds = new Set(existingAuditsRes.rows.map(r => r.id));

        // Insert newest-last so chronological sequence order is preserved
        const newAudits = [...next.auditEvents]
          .reverse()
          .map(e => ({
            ...e,
            uuid: toDeterministicTenantUuid(orgId, 'dataset-audit', e.id)
          }))
          .filter(e => !existingAuditIds.has(e.uuid));

        if (newAudits.length > 0) {
          const prevRes = await client.query<{ event_hash: string }>(
            `SELECT event_hash FROM audit_events WHERE organization_id = $1 ORDER BY seq_id DESC LIMIT 1`,
            [orgId]
          );
          let prevHash = prevRes.rows[0]?.event_hash?.trim() ?? ZERO_HASH;

          for (const ev of newAudits) {
            const eventHash = computeAuditHash(prevHash, {
              id: ev.uuid,
              organizationId: orgId,
              datasetId: datasetUuid,
              eventType: ev.eventType,
              entityType: ev.entityType,
              entityId: ev.entityId,
              summary: ev.summary,
              timestamp: ev.timestamp
            });
            await client.query(
              `INSERT INTO audit_events (
                 id, organization_id, dataset_id, actor_user_id, actor_label,
                 event_type, entity_type, entity_id, outcome, ip_address,
                 request_id, summary, prev_hash, event_hash, created_at
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'info', 'internal', $9, $10, $11, $12, $13)
               ON CONFLICT (id) DO NOTHING`,
              [
                ev.uuid,
                orgId,
                datasetUuid,
                actorUserId,
                ev.actor,
                ev.eventType,
                ev.entityType,
                ev.entityId,
                `ds_${ev.uuid.slice(0, 8)}`,
                ev.summary,
                prevHash,
                eventHash,
                ev.timestamp
              ]
            );
            prevHash = eventHash;
          }
        }
      }
    );
  }

  async readGraphLayout(ctx?: TenantStorageContext): Promise<GraphLayoutState> {
    const validCtx = requireTenantCtx(ctx);
    return withTenantTransaction(
      this.pool,
      { organizationId: validCtx.organizationId, userId: validCtx.userId },
      async client => {
        const dsRow = await this.ensureDatasetRow(client, validCtx.organizationId);
        const res = await client.query(
          `SELECT layout_version, active_preset, node_positions, viewport, updated_at
           FROM graph_layouts
           WHERE dataset_id = $1 AND owner_user_id IS NULL
           LIMIT 1`,
          [dsRow.id]
        );
        if (res.rows.length === 0) {
          return createInitialGraphLayout(new Date().toISOString(), dsRow.code);
        }
        const row = res.rows[0];
        return {
          datasetId: dsRow.code,
          layoutVersion: Number(row.layout_version),
          activePreset: row.active_preset,
          nodePositions: row.node_positions ?? {},
          viewport: row.viewport ?? { x: 0, y: 0, zoom: 0.92 },
          updatedAt: toIso(row.updated_at)
        };
      }
    );
  }

  async writeGraphLayout(next: GraphLayoutState, ctx?: TenantStorageContext): Promise<void> {
    const validCtx = requireTenantCtx(ctx);
    const orgId = validCtx.organizationId;
    await withTenantTransaction(
      this.pool,
      { organizationId: orgId, userId: validCtx.userId },
      async client => {
        const dsRow = await this.ensureDatasetRow(client, orgId, next.datasetId);
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM graph_layouts WHERE dataset_id = $1 AND owner_user_id IS NULL LIMIT 1`,
          [dsRow.id]
        );
        if (existing.rows.length > 0) {
          await client.query(
            `UPDATE graph_layouts
             SET layout_version = $2, active_preset = $3, node_positions = $4::jsonb,
                 viewport = $5::jsonb, updated_at = $6
             WHERE id = $1`,
            [
              existing.rows[0].id,
              next.layoutVersion,
              next.activePreset,
              JSON.stringify(next.nodePositions),
              JSON.stringify(next.viewport),
              next.updatedAt
            ]
          );
        } else {
          await client.query(
            `INSERT INTO graph_layouts (
               id, organization_id, dataset_id, owner_user_id,
               layout_version, active_preset, node_positions, viewport, updated_at
             )
             VALUES ($1, $2, $3, NULL, $4, $5, $6::jsonb, $7::jsonb, $8)`,
            [
              crypto.randomUUID(),
              orgId,
              dsRow.id,
              next.layoutVersion,
              next.activePreset,
              JSON.stringify(next.nodePositions),
              JSON.stringify(next.viewport),
              next.updatedAt
            ]
          );
        }
      }
    );
  }

  putBlob(
    bucket: BlobBucket,
    extension: string,
    buffer: Buffer,
    ctx?: TenantStorageContext
  ): StoredBlobMetadata {
    const validCtx = requireTenantCtx(ctx);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const targetPath = this.resolveConfinedBlobPath(validCtx, bucket, sha256, extension);
    if (!fs.existsSync(targetPath)) {
      const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
      fs.writeFileSync(tmpPath, buffer, { mode: 0o600 });
      fs.renameSync(tmpPath, targetPath);
    }
    return {
      sha256,
      sizeBytes: buffer.length,
      fileName: path.basename(targetPath)
    };
  }

  readBlob(
    bucket: BlobBucket,
    sha256: string,
    extension: string,
    ctx?: TenantStorageContext
  ): Buffer | null {
    try {
      const validCtx = requireTenantCtx(ctx);
      const targetPath = this.resolveConfinedBlobPath(validCtx, bucket, sha256, extension);
      if (!fs.existsSync(targetPath)) return null;
      return fs.readFileSync(targetPath);
    } catch {
      return null;
    }
  }

  blobExists(
    bucket: BlobBucket,
    sha256: string,
    extension: string,
    ctx?: TenantStorageContext
  ): boolean {
    try {
      const validCtx = requireTenantCtx(ctx);
      const targetPath = this.resolveConfinedBlobPath(validCtx, bucket, sha256, extension);
      return fs.existsSync(targetPath);
    } catch {
      return false;
    }
  }

  verifyBlobsOnDisk(
    store: DatasetAtelierStoreData,
    ctx?: TenantStorageContext
  ): {
    readonly updatedStore: DatasetAtelierStoreData;
    readonly summary: BlobDiskVerificationSummary;
  } {
    const validCtx = requireTenantCtx(ctx);
    const missingEvidenceIds: string[] = [];
    const mismatchedEvidenceIds: string[] = [];
    const missingPatternIds: string[] = [];
    const mismatchedPatternIds: string[] = [];

    const updatedEvidence: EvidenceImageRecord[] = store.evidenceImages.map(img => {
      const ext = mimeToExtension(img.detectedMimeType);
      const origBuf = this.readBlob('originals', img.originalSha256, ext, validCtx);
      const prevBuf = this.readBlob('previews', img.previewSha256, ext, validCtx);
      if (!origBuf || !prevBuf) {
        missingEvidenceIds.push(img.id);
        return { ...img, integrityState: 'missing-file' };
      }
      const actualOrig = crypto.createHash('sha256').update(origBuf).digest('hex');
      const actualPrev = crypto.createHash('sha256').update(prevBuf).digest('hex');
      if (actualOrig !== img.originalSha256 || actualPrev !== img.previewSha256) {
        mismatchedEvidenceIds.push(img.id);
        return { ...img, integrityState: 'digest-mismatch' };
      }
      return { ...img, integrityState: 'verified' };
    });

    let checkedPatternCount = 0;
    for (const pat of store.technicalPatterns) {
      if (!pat.sha256) continue;
      checkedPatternCount += 1;
      const ext = patternFormatToExtension(pat.sourceFormat);
      const buf = this.readBlob('patterns', pat.sha256, ext, validCtx);
      if (!buf) {
        missingPatternIds.push(pat.id);
      } else {
        const actual = crypto.createHash('sha256').update(buf).digest('hex');
        if (actual !== pat.sha256) {
          mismatchedPatternIds.push(pat.id);
        }
      }
    }

    return {
      updatedStore: { ...store, evidenceImages: updatedEvidence },
      summary: {
        checkedEvidenceCount: store.evidenceImages.length,
        missingEvidenceIds,
        mismatchedEvidenceIds,
        checkedPatternCount,
        missingPatternIds,
        mismatchedPatternIds
      }
    };
  }

  buildExportManifest(
    store: DatasetAtelierStoreData,
    ctx?: TenantStorageContext
  ): {
    readonly manifest: Record<string, unknown>;
    readonly manifestSha256: string;
  } {
    const validCtx = requireTenantCtx(ctx);
    return buildDatasetExportManifest({
      store,
      storageMode: this.storageMode,
      organizationId: validCtx.organizationId
    });
  }
}
