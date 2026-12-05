/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type DatasetAtelierStoreData,
  type EvidenceImageRecord,
  type GraphLayoutState,
  type TechnicalPatternFormat,
  type TechnicalPatternRecord
} from '../../src/features/dataset-atelier/domain/types';
import { computeDatasetIntegrityReport } from '../../src/features/dataset-atelier/domain/rules';
import { CONTROLLED_ORG_ID, isValidUuid } from '../db/constants';

export type BlobBucket = 'originals' | 'previews' | 'patterns';

export interface TenantStorageContext {
  readonly organizationId: string;
  readonly userId?: string | null;
}

export interface StoredBlobMetadata {
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly fileName: string;
}

export interface BlobDiskVerificationSummary {
  readonly checkedEvidenceCount: number;
  readonly missingEvidenceIds: readonly string[];
  readonly mismatchedEvidenceIds: readonly string[];
  readonly checkedPatternCount: number;
  readonly missingPatternIds: readonly string[];
  readonly mismatchedPatternIds: readonly string[];
}

export type DatasetStorageMode = 'local-development-file-store' | 'postgresql-rls';

export interface DatasetAtelierStorageAdapter {
  readonly storageMode: DatasetStorageMode;
  readStore(ctx?: TenantStorageContext): Promise<DatasetAtelierStoreData> | DatasetAtelierStoreData;
  writeStore(next: DatasetAtelierStoreData, ctx?: TenantStorageContext): Promise<void> | void;
  readGraphLayout(ctx?: TenantStorageContext): Promise<GraphLayoutState> | GraphLayoutState;
  writeGraphLayout(next: GraphLayoutState, ctx?: TenantStorageContext): Promise<void> | void;
  putBlob(
    bucket: BlobBucket,
    extension: string,
    buffer: Buffer,
    ctx?: TenantStorageContext
  ): Promise<StoredBlobMetadata> | StoredBlobMetadata;
  readBlob(
    bucket: BlobBucket,
    sha256: string,
    extension: string,
    ctx?: TenantStorageContext
  ): Promise<Buffer | null> | Buffer | null;
  blobExists(
    bucket: BlobBucket,
    sha256: string,
    extension: string,
    ctx?: TenantStorageContext
  ): Promise<boolean> | boolean;
  verifyBlobsOnDisk(
    store: DatasetAtelierStoreData,
    ctx?: TenantStorageContext
  ):
    | Promise<{
        readonly updatedStore: DatasetAtelierStoreData;
        readonly summary: BlobDiskVerificationSummary;
      }>
    | {
        readonly updatedStore: DatasetAtelierStoreData;
        readonly summary: BlobDiskVerificationSummary;
      };
  buildExportManifest(
    store: DatasetAtelierStoreData,
    ctx?: TenantStorageContext
  ): {
    readonly manifest: Record<string, unknown>;
    readonly manifestSha256: string;
  };
}

export function createInitialStoreData(
  nowIso = new Date().toISOString(),
  datasetCode: 'PGQ-001' = 'PGQ-001'
): DatasetAtelierStoreData {
  return {
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    dataset: {
      id: datasetCode,
      name: 'PATRONER OWNED GARMENT BENCHMARK',
      version: '1.0',
      schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
      purpose:
        "A human-reviewed, rights-cleared reference dataset built from garments owned by the project/workshop for evaluating Patroner's garment vision capabilities.",
      ownershipBasis: 'Project / workshop-owned physical garments (rights-cleared reference program)',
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
}

export function createInitialGraphLayout(
  nowIso = new Date().toISOString(),
  datasetCode = 'PGQ-001'
): GraphLayoutState {
  return {
    datasetId: datasetCode,
    layoutVersion: 1,
    activePreset: 'hierarchical',
    nodePositions: {},
    viewport: { x: 0, y: 0, zoom: 0.92 },
    updatedAt: nowIso
  };
}

export function mimeToExtension(mime: EvidenceImageRecord['detectedMimeType']): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
  }
}

export function patternFormatToExtension(format: TechnicalPatternFormat): string {
  switch (format) {
    case 'pdf':
      return 'pdf';
    case 'svg':
      return 'svg';
    case 'dxf':
      return 'dxf';
    case 'ai':
      return 'ai';
    case 'raster-png':
      return 'png';
    case 'raster-jpg':
      return 'jpg';
    case 'raster-webp':
      return 'webp';
    case 'other':
      return 'bin';
  }
}

export const ALLOWED_BLOB_EXTENSIONS = new Set([
  'jpg',
  'png',
  'webp',
  'pdf',
  'svg',
  'dxf',
  'ai',
  'bin'
]);
export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export function buildDatasetExportManifest(params: {
  readonly store: DatasetAtelierStoreData;
  readonly storageMode: DatasetStorageMode;
  readonly organizationId?: string | null;
}): {
  readonly manifest: Record<string, unknown>;
  readonly manifestSha256: string;
} {
  const { store, storageMode, organizationId } = params;
  const integrity = computeDatasetIntegrityReport(store, { verifiedFilesOnDisk: false });
  const isPgRls = storageMode === 'postgresql-rls';
  const manifestBody = {
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    storageMode,
    organizationId: organizationId ?? CONTROLLED_ORG_ID,
    securityPosture: {
      authenticationImplemented: true,
      serverEnforcedRbac: true,
      tenantIsolationImplemented: isPgRls,
      postgresRlsActive: isPgRls,
      secureMultiUserReviewerIsolation: true,
      qualificationEstablished: false
    },
    dataset: store.dataset,
    collections: store.collections,
    garments: store.garments,
    evidenceImages: store.evidenceImages.map(e => ({
      id: e.id,
      garmentId: e.garmentId,
      evidenceLevel: e.evidenceLevel,
      revision: e.revision,
      viewType: e.viewType,
      originalFileName: e.originalFileName,
      detectedMimeType: e.detectedMimeType,
      width: e.width,
      height: e.height,
      originalSizeBytes: e.originalSizeBytes,
      originalSha256: e.originalSha256,
      previewSha256: e.previewSha256,
      previewMetadataStripped: e.previewMetadataStripped,
      sourceIdentity: e.sourceIdentity,
      captureDate: e.captureDate,
      uploadedAt: e.uploadedAt,
      uploadedBy: e.uploadedBy,
      rightsDeclaration: e.rightsDeclaration,
      integrityState: e.integrityState
    })),
    technicalPatterns: store.technicalPatterns.map((p: TechnicalPatternRecord) => ({
      id: p.id,
      garmentId: p.garmentId,
      classification: p.classification,
      authorityLevel: p.authorityLevel,
      isE3GroundTruth: p.isE3GroundTruth,
      sourceFormat: p.sourceFormat,
      originalFileName: p.originalFileName,
      fileSizeBytes: p.fileSizeBytes,
      sha256: p.sha256,
      revision: p.revision,
      sourceAttribution: p.sourceAttribution,
      approvalState: p.approvalState,
      approvalDate: p.approvalDate,
      sizeRange: p.sizeRange,
      units: p.units,
      createdAt: p.createdAt,
      createdBy: p.createdBy
    })),
    annotations: store.annotations,
    adjudications: store.adjudications,
    benchmarkPartitions: store.benchmarkPartitions,
    snapshots: store.snapshots,
    integritySummary: {
      totalGarments: integrity.totalGarments,
      activeGarments: integrity.activeGarments,
      totalEvidenceImages: integrity.totalEvidenceImages,
      garmentsEligibleForBenchmark: integrity.garmentsEligibleForBenchmark,
      duplicateDigestCount: integrity.duplicateDigestCount,
      brokenReferenceCount: integrity.brokenReferenceCount,
      exportReady: integrity.exportReady,
      qualificationEstablished: false
    }
  };

  const canonicalJson = JSON.stringify(manifestBody);
  const manifestSha256 = crypto.createHash('sha256').update(canonicalJson).digest('hex');

  return {
    manifest: {
      ...manifestBody,
      manifestSha256
    },
    manifestSha256
  };
}

interface ResolvedTenantPaths {
  readonly rootDir: string;
  readonly storeFilePath: string;
  readonly layoutFilePath: string;
  readonly bucketDirs: Record<BlobBucket, string>;
}

/**
 * Atomic, path-confined local development file-system storage adapter for Dataset Atelier.
 *
 * Preserves the legacy `.patroner-local-data/dataset-atelier/` directory layout for the
 * single controlled organization (`org_patroner_atelier`) while strictly partitioning any
 * additional organization UUIDs into isolated `tenants/<orgUuid>/` subdirectories.
 */
export class LocalFileDatasetStorageAdapter implements DatasetAtelierStorageAdapter {
  readonly storageMode = 'local-development-file-store' as const;
  private readonly baseDir: string;

  constructor(baseDirOverride?: string) {
    this.baseDir = path.resolve(
      baseDirOverride ??
        process.env.PATRONER_DATASET_STORE_DIR ??
        path.resolve(process.cwd(), '.patroner-local-data', 'dataset-atelier')
    );
    this.ensureDirectoriesFor(this.resolveTenantPaths());
  }

  private resolveTenantPaths(ctx?: TenantStorageContext): ResolvedTenantPaths {
    let rootDir = this.baseDir;
    if (ctx && ctx.organizationId && ctx.organizationId !== CONTROLLED_ORG_ID) {
      if (!isValidUuid(ctx.organizationId)) {
        throw new Error('Invalid organization UUID for tenant-scoped local storage.');
      }
      rootDir = path.resolve(this.baseDir, 'tenants', ctx.organizationId);
      if (!rootDir.startsWith(this.baseDir + path.sep)) {
        throw new Error('Tenant storage root escaped confined base directory.');
      }
    }

    return {
      rootDir,
      storeFilePath: path.resolve(rootDir, 'store.json'),
      layoutFilePath: path.resolve(rootDir, 'graph-layout.json'),
      bucketDirs: {
        originals: path.resolve(rootDir, 'blobs', 'originals'),
        previews: path.resolve(rootDir, 'blobs', 'previews'),
        patterns: path.resolve(rootDir, 'blobs', 'patterns')
      }
    };
  }

  private ensureDirectoriesFor(paths: ResolvedTenantPaths): void {
    fs.mkdirSync(paths.rootDir, { recursive: true, mode: 0o700 });
    for (const dir of Object.values(paths.bucketDirs)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  private resolveConfinedBlobPath(
    paths: ResolvedTenantPaths,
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
    const bucketDir = paths.bucketDirs[bucket];
    const targetPath = path.resolve(bucketDir, `${sha256}.${cleanExt}`);
    if (!targetPath.startsWith(bucketDir + path.sep)) {
      throw new Error('Blob path escaped confined storage directory.');
    }
    return targetPath;
  }

  private writeAtomicJson(paths: ResolvedTenantPaths, targetPath: string, payload: unknown): void {
    this.ensureDirectoriesFor(paths);
    if (!targetPath.startsWith(paths.rootDir + path.sep)) {
      throw new Error('JSON write target escaped confined base directory.');
    }
    const tmpName = `${path.basename(targetPath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    const tmpPath = path.resolve(paths.rootDir, tmpName);
    const serialized = JSON.stringify(payload, null, 2);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  }

  readStore(ctx?: TenantStorageContext): DatasetAtelierStoreData {
    const paths = this.resolveTenantPaths(ctx);
    this.ensureDirectoriesFor(paths);
    if (!fs.existsSync(paths.storeFilePath)) {
      const initial = createInitialStoreData();
      this.writeAtomicJson(paths, paths.storeFilePath, initial);
      return initial;
    }
    const raw = fs.readFileSync(paths.storeFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatasetAtelierStoreData>;
    const fallback = createInitialStoreData();
    return {
      schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
      dataset: parsed.dataset ?? fallback.dataset,
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      garments: Array.isArray(parsed.garments) ? parsed.garments : [],
      evidenceImages: Array.isArray(parsed.evidenceImages) ? parsed.evidenceImages : [],
      technicalPatterns: Array.isArray(parsed.technicalPatterns) ? parsed.technicalPatterns : [],
      reviewAssignments: Array.isArray(parsed.reviewAssignments) ? parsed.reviewAssignments : [],
      annotations: Array.isArray(parsed.annotations) ? parsed.annotations : [],
      adjudications: Array.isArray(parsed.adjudications) ? parsed.adjudications : [],
      aiSuggestions: Array.isArray(parsed.aiSuggestions) ? parsed.aiSuggestions : [],
      customEdges: Array.isArray(parsed.customEdges) ? parsed.customEdges : [],
      benchmarkPartitions:
        parsed.benchmarkPartitions && typeof parsed.benchmarkPartitions === 'object'
          ? parsed.benchmarkPartitions
          : {},
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      benchmarkRuns: Array.isArray(parsed.benchmarkRuns) ? parsed.benchmarkRuns : [],
      auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : []
    };
  }

  writeStore(next: DatasetAtelierStoreData, ctx?: TenantStorageContext): void {
    const paths = this.resolveTenantPaths(ctx);
    this.writeAtomicJson(paths, paths.storeFilePath, next);
  }

  readGraphLayout(ctx?: TenantStorageContext): GraphLayoutState {
    const paths = this.resolveTenantPaths(ctx);
    this.ensureDirectoriesFor(paths);
    if (!fs.existsSync(paths.layoutFilePath)) {
      const initial = createInitialGraphLayout();
      this.writeAtomicJson(paths, paths.layoutFilePath, initial);
      return initial;
    }
    const raw = fs.readFileSync(paths.layoutFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<GraphLayoutState>;
    const fallback = createInitialGraphLayout();
    return {
      datasetId: parsed.datasetId ?? fallback.datasetId,
      layoutVersion: typeof parsed.layoutVersion === 'number' ? parsed.layoutVersion : 1,
      activePreset: parsed.activePreset ?? fallback.activePreset,
      nodePositions:
        parsed.nodePositions && typeof parsed.nodePositions === 'object'
          ? parsed.nodePositions
          : {},
      viewport:
        parsed.viewport &&
        typeof parsed.viewport.x === 'number' &&
        typeof parsed.viewport.y === 'number' &&
        typeof parsed.viewport.zoom === 'number'
          ? parsed.viewport
          : fallback.viewport,
      updatedAt: parsed.updatedAt ?? fallback.updatedAt
    };
  }

  writeGraphLayout(next: GraphLayoutState, ctx?: TenantStorageContext): void {
    const paths = this.resolveTenantPaths(ctx);
    this.writeAtomicJson(paths, paths.layoutFilePath, next);
  }

  putBlob(
    bucket: BlobBucket,
    extension: string,
    buffer: Buffer,
    ctx?: TenantStorageContext
  ): StoredBlobMetadata {
    const paths = this.resolveTenantPaths(ctx);
    this.ensureDirectoriesFor(paths);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const targetPath = this.resolveConfinedBlobPath(paths, bucket, sha256, extension);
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
      const paths = this.resolveTenantPaths(ctx);
      const targetPath = this.resolveConfinedBlobPath(paths, bucket, sha256, extension);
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
      const paths = this.resolveTenantPaths(ctx);
      const targetPath = this.resolveConfinedBlobPath(paths, bucket, sha256, extension);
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
    const missingEvidenceIds: string[] = [];
    const mismatchedEvidenceIds: string[] = [];
    const missingPatternIds: string[] = [];
    const mismatchedPatternIds: string[] = [];

    const updatedEvidence: EvidenceImageRecord[] = store.evidenceImages.map(img => {
      const ext = mimeToExtension(img.detectedMimeType);
      const origBuf = this.readBlob('originals', img.originalSha256, ext, ctx);
      const prevBuf = this.readBlob('previews', img.previewSha256, ext, ctx);

      if (!origBuf || !prevBuf) {
        missingEvidenceIds.push(img.id);
        return { ...img, integrityState: 'missing-file' };
      }

      const actualOrigHash = crypto.createHash('sha256').update(origBuf).digest('hex');
      const actualPrevHash = crypto.createHash('sha256').update(prevBuf).digest('hex');
      if (actualOrigHash !== img.originalSha256 || actualPrevHash !== img.previewSha256) {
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
      const buf = this.readBlob('patterns', pat.sha256, ext, ctx);
      if (!buf) {
        missingPatternIds.push(pat.id);
      } else {
        const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
        if (actualHash !== pat.sha256) {
          mismatchedPatternIds.push(pat.id);
        }
      }
    }

    const updatedStore: DatasetAtelierStoreData = {
      ...store,
      evidenceImages: updatedEvidence
    };

    return {
      updatedStore,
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
    return buildDatasetExportManifest({
      store,
      storageMode: this.storageMode,
      organizationId: ctx?.organizationId ?? CONTROLLED_ORG_ID
    });
  }
}
