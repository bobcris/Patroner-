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

export type BlobBucket = 'originals' | 'previews' | 'patterns';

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

export interface DatasetAtelierStorageAdapter {
  readonly storageMode: 'local-development-file-store';
  readStore(): DatasetAtelierStoreData;
  writeStore(next: DatasetAtelierStoreData): void;
  readGraphLayout(): GraphLayoutState;
  writeGraphLayout(next: GraphLayoutState): void;
  putBlob(bucket: BlobBucket, extension: string, buffer: Buffer): StoredBlobMetadata;
  readBlob(bucket: BlobBucket, sha256: string, extension: string): Buffer | null;
  blobExists(bucket: BlobBucket, sha256: string, extension: string): boolean;
  verifyBlobsOnDisk(store: DatasetAtelierStoreData): {
    readonly updatedStore: DatasetAtelierStoreData;
    readonly summary: BlobDiskVerificationSummary;
  };
  buildExportManifest(store: DatasetAtelierStoreData): {
    readonly manifest: Record<string, unknown>;
    readonly manifestSha256: string;
  };
}

export function createInitialStoreData(nowIso = new Date().toISOString()): DatasetAtelierStoreData {
  return {
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    dataset: {
      id: 'PGQ-001',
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

export function createInitialGraphLayout(nowIso = new Date().toISOString()): GraphLayoutState {
  return {
    datasetId: 'PGQ-001',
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

const ALLOWED_EXTENSIONS = new Set(['jpg', 'png', 'webp', 'pdf', 'svg', 'dxf', 'ai', 'bin']);
const SHA256_REGEX = /^[a-f0-9]{64}$/;

/**
 * Atomic, path-confined local development file-system storage adapter for Dataset Atelier.
 *
 * Strictly separates:
 * - `store.json` (authoritative PGQ-001 records, provenance, E1/E2/E3 metadata, audit log)
 * - `graph-layout.json` (node coordinates and canvas viewport only)
 * - `blobs/originals/` (immutable unmodified E1 uploads addressed by SHA-256)
 * - `blobs/previews/` (metadata-stripped E1 preview images addressed by SHA-256)
 * - `blobs/patterns/` (Technical Pattern Vault artifacts addressed by SHA-256)
 */
export class LocalFileDatasetStorageAdapter implements DatasetAtelierStorageAdapter {
  readonly storageMode = 'local-development-file-store' as const;
  private readonly baseDir: string;
  private readonly storeFilePath: string;
  private readonly layoutFilePath: string;
  private readonly bucketDirs: Record<BlobBucket, string>;

  constructor(baseDirOverride?: string) {
    const resolvedBase = path.resolve(
      baseDirOverride ??
        process.env.PATRONER_DATASET_STORE_DIR ??
        path.resolve(process.cwd(), '.patroner-local-data', 'dataset-atelier')
    );
    this.baseDir = resolvedBase;
    this.storeFilePath = path.resolve(resolvedBase, 'store.json');
    this.layoutFilePath = path.resolve(resolvedBase, 'graph-layout.json');
    this.bucketDirs = {
      originals: path.resolve(resolvedBase, 'blobs', 'originals'),
      previews: path.resolve(resolvedBase, 'blobs', 'previews'),
      patterns: path.resolve(resolvedBase, 'blobs', 'patterns')
    };

    this.ensureDirectories();
  }

  private ensureDirectories(): void {
    fs.mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
    for (const dir of Object.values(this.bucketDirs)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  private resolveConfinedBlobPath(bucket: BlobBucket, sha256: string, extension: string): string {
    const cleanExt = extension.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!SHA256_REGEX.test(sha256)) {
      throw new Error('Invalid SHA-256 digest format for blob access.');
    }
    if (!ALLOWED_EXTENSIONS.has(cleanExt)) {
      throw new Error(`Unsupported storage blob extension "${extension}".`);
    }
    const bucketDir = this.bucketDirs[bucket];
    const targetPath = path.resolve(bucketDir, `${sha256}.${cleanExt}`);
    if (!targetPath.startsWith(bucketDir + path.sep)) {
      throw new Error('Blob path escaped confined storage directory.');
    }
    return targetPath;
  }

  private writeAtomicJson(targetPath: string, payload: unknown): void {
    this.ensureDirectories();
    if (!targetPath.startsWith(this.baseDir + path.sep)) {
      throw new Error('JSON write target escaped confined base directory.');
    }
    const tmpName = `${path.basename(targetPath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    const tmpPath = path.resolve(this.baseDir, tmpName);
    const serialized = JSON.stringify(payload, null, 2);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  }

  readStore(): DatasetAtelierStoreData {
    this.ensureDirectories();
    if (!fs.existsSync(this.storeFilePath)) {
      const initial = createInitialStoreData();
      this.writeAtomicJson(this.storeFilePath, initial);
      return initial;
    }
    const raw = fs.readFileSync(this.storeFilePath, 'utf8');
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

  writeStore(next: DatasetAtelierStoreData): void {
    this.writeAtomicJson(this.storeFilePath, next);
  }

  readGraphLayout(): GraphLayoutState {
    this.ensureDirectories();
    if (!fs.existsSync(this.layoutFilePath)) {
      const initial = createInitialGraphLayout();
      this.writeAtomicJson(this.layoutFilePath, initial);
      return initial;
    }
    const raw = fs.readFileSync(this.layoutFilePath, 'utf8');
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

  writeGraphLayout(next: GraphLayoutState): void {
    this.writeAtomicJson(this.layoutFilePath, next);
  }

  putBlob(bucket: BlobBucket, extension: string, buffer: Buffer): StoredBlobMetadata {
    this.ensureDirectories();
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const targetPath = this.resolveConfinedBlobPath(bucket, sha256, extension);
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

  readBlob(bucket: BlobBucket, sha256: string, extension: string): Buffer | null {
    try {
      const targetPath = this.resolveConfinedBlobPath(bucket, sha256, extension);
      if (!fs.existsSync(targetPath)) return null;
      return fs.readFileSync(targetPath);
    } catch {
      return null;
    }
  }

  blobExists(bucket: BlobBucket, sha256: string, extension: string): boolean {
    try {
      const targetPath = this.resolveConfinedBlobPath(bucket, sha256, extension);
      return fs.existsSync(targetPath);
    } catch {
      return false;
    }
  }

  verifyBlobsOnDisk(store: DatasetAtelierStoreData): {
    readonly updatedStore: DatasetAtelierStoreData;
    readonly summary: BlobDiskVerificationSummary;
  } {
    const missingEvidenceIds: string[] = [];
    const mismatchedEvidenceIds: string[] = [];
    const missingPatternIds: string[] = [];
    const mismatchedPatternIds: string[] = [];

    const updatedEvidence: EvidenceImageRecord[] = store.evidenceImages.map(img => {
      const ext = mimeToExtension(img.detectedMimeType);
      const origBuf = this.readBlob('originals', img.originalSha256, ext);
      const prevBuf = this.readBlob('previews', img.previewSha256, ext);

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
      const buf = this.readBlob('patterns', pat.sha256, ext);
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

  buildExportManifest(store: DatasetAtelierStoreData): {
    readonly manifest: Record<string, unknown>;
    readonly manifestSha256: string;
  } {
    const integrity = computeDatasetIntegrityReport(store, { verifiedFilesOnDisk: false });
    const manifestBody = {
      schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      storageMode: this.storageMode,
      securityPosture: {
        authenticationImplemented: true,
        serverEnforcedRbac: true,
        tenantIsolationImplemented: false,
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
}
