/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type AdjudicatedFieldDecision,
  type AdjudicationRecord,
  type AiSuggestionRecord,
  type AnnotationFieldKey,
  type AnnotationFieldObservation,
  type AnnotationRecord,
  type AnnotationRegionMarker,
  type AuditEventRecord,
  type BenchmarkSplitName,
  type CollectionRecord,
  type DatasetAtelierStoreData,
  type DatasetAtelierWorkspacePayload,
  type DatasetGraphNodeKind,
  type DatasetSnapshotRecord,
  type EvidenceImageRecord,
  type EvidenceViewType,
  type GarmentDatasetCategory,
  type GarmentRecord,
  type GraphCustomEdgeRecord,
  type GraphLayoutState,
  type ReviewAssignmentRecord,
  type ReviewerSlot,
  type RightsClearanceState,
  type TechnicalPatternClassification,
  type TechnicalPatternFormat,
  type TechnicalPatternRecord
} from '../../src/features/dataset-atelier/domain/types';
import {
  ANNOTATION_TAXONOMY,
  REQUIRED_EVIDENCE_VIEWS,
  computeDatasetIntegrityReport,
  computeReviewComparison,
  createEmptyObservation,
  createEmptyObservationMap,
  generateNextGarmentId,
  isNativePatternPreviewSupported,
  resolvePatternAuthority,
  summarizeGarmentEvidence,
  validateBenchmarkPartitions,
  validateGraphConnection
} from '../../src/features/dataset-atelier/domain/rules';
import {
  createRateLimiter,
  generateRequestId,
  sanitizeUntrustedText
} from '../security';
import {
  ImageValidationError,
  VISION_IMAGE_LIMITS,
  validateAndNormalizeImageBuffer
} from '../vision/image-validator';
import {
  MultipartParseError,
  parseMultipartUpload
} from '../vision/multipart-parser';
import {
  createCsrfOriginMiddleware,
  recordSecurityAudit,
  requireActiveOrganization,
  requireAuth,
  requirePermission,
  type AuthRuntimeConfig
} from '../auth/middleware';
import { isBreakGlassGrantActive } from '../auth/rbac';
import {
  DEFERRED_CLAMAV_SCAN_POLICY,
  type AuthenticatedContext,
  type MalwareScanPolicy
} from '../auth/types';
import {
  LocalFileDatasetStorageAdapter,
  mimeToExtension,
  patternFormatToExtension,
  type DatasetAtelierStorageAdapter,
  type TenantStorageContext
} from './storage-adapter';

export interface DatasetAtelierRouterOptions {
  readonly auth: AuthRuntimeConfig;
  readonly storage?: DatasetAtelierStorageAdapter;
  readonly storageDir?: string;
  readonly rateLimitMaxRequests?: number;
  readonly malwareScanPolicy?: MalwareScanPolicy;
}

function buildSecurityPostureDisclosure(storage: DatasetAtelierStorageAdapter) {
  const isPgRls = storage.storageMode === 'postgresql-rls';
  return Object.freeze({
    authenticationImplemented: true,
    serverEnforcedRbac: true,
    tenantIsolationImplemented: isPgRls,
    postgresRlsActive: isPgRls,
    secureMultiUserReviewerIsolation: true,
    disclosure: isPgRls
      ? 'PF-01 authentication/RBAC and PF-02 multi-tenant PostgreSQL 16+ Row-Level Security (FORCE RLS + transaction-local app.current_org_id) are active. Private cloud object storage (PF-03), ClamAV malware scanning (OD-06), production readiness, and qualification remain deferred.'
      : 'PF-01 server-enforced authentication, RBAC, and PF-02 tenant-context enforcement are active over local-development file storage. Configure PATRONER_DATABASE_URL for PostgreSQL 16+ RLS enforcement. Cloud object storage (PF-03), ClamAV (OD-06), and production readiness remain deferred.'
  });
}

const MAX_PATTERN_FILE_BYTES = 15 * 1024 * 1024; // 15 MiB

// ============================================================================
// Strict Zod Validation Schemas
// ============================================================================

const categorySchema = z.enum([
  'dresses',
  'skirts',
  'trousers',
  'jackets',
  'coats',
  'shirts-blouses',
  'knitwear-other'
]);

const knowledgeStateSchema = z.enum([
  'recorded',
  'unknown',
  'not-recorded',
  'not-applicable',
  'not-visible',
  'pending-verification'
]);

const rightsStateSchema = z.enum([
  'cleared-owned',
  'pending-verification',
  'restricted',
  'unknown',
  'withdrawn'
]);

const ownershipBasisSchema = z.enum([
  'project-owned',
  'workshop-owned',
  'unknown',
  'pending-verification'
]);

const lifecycleStateSchema = z.enum(['active', 'archived', 'withdrawn']);

const evidenceViewSchema = z.enum([
  'front',
  'back',
  'left-side',
  'right-side',
  'detail',
  'label',
  'construction-detail',
  'other'
]);

const patternFormatSchema = z.enum([
  'pdf',
  'svg',
  'dxf',
  'ai',
  'raster-png',
  'raster-jpg',
  'raster-webp',
  'other'
]);

const patternClassificationSchema = z.enum([
  'original-approved-production',
  'original-approval-not-established',
  'technical-reference',
  'ai-generated-reconstruction',
  'other-derived'
]);

const patternApprovalSchema = z.enum([
  'approved',
  'not-established',
  'rejected',
  'not-applicable'
]);

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(32),
  seasonOrGroup: z.string().trim().max(80).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const measurementEntrySchema = z.object({
  key: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  valueCm: z.number().min(0).max(400).nullable(),
  state: knowledgeStateSchema
});

const createGarmentSchema = z.object({
  category: categorySchema,
  subtype: z.string().trim().min(1).max(120),
  collectionId: z.string().trim().max(80).nullable().optional().default(null),
  displayName: z.string().trim().min(1).max(140),
  description: z.string().trim().max(1000).optional().default(''),
  physicalSizeLabel: z.string().trim().max(60).optional().default(''),
  sizeLabelState: knowledgeStateSchema.optional().default('not-recorded'),
  knownMeasurements: z.array(measurementEntrySchema).max(20).optional().default([]),
  ownershipBasis: ownershipBasisSchema.optional().default('workshop-owned'),
  ownerReference: z.string().trim().max(160).optional().default(''),
  ownershipNotes: z.string().trim().max(500).optional().default(''),
  rightsClearanceState: rightsStateSchema.optional().default('pending-verification'),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const updateGarmentSchema = z.object({
  category: categorySchema.optional(),
  subtype: z.string().trim().min(1).max(120).optional(),
  collectionId: z.string().trim().max(80).nullable().optional(),
  displayName: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  physicalSizeLabel: z.string().trim().max(60).optional(),
  sizeLabelState: knowledgeStateSchema.optional(),
  knownMeasurements: z.array(measurementEntrySchema).max(20).optional(),
  ownershipBasis: ownershipBasisSchema.optional(),
  ownerReference: z.string().trim().max(160).optional(),
  ownershipNotes: z.string().trim().max(500).optional(),
  rightsClearanceState: rightsStateSchema.optional(),
  actor: z.string().trim().max(80).optional().default('Atelier Operator'),
  changeSummary: z.string().trim().max(240).optional()
});

const lifecycleUpdateSchema = z.object({
  lifecycleState: lifecycleStateSchema,
  reason: z.string().trim().max(300).optional().default(''),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const updateEvidenceSchema = z.object({
  viewType: evidenceViewSchema.optional(),
  rightsDeclaration: rightsStateSchema.optional(),
  sourceIdentity: z.string().trim().max(160).optional(),
  captureDate: z.string().trim().max(40).optional(),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const patternMetadataSchema = z.object({
  classification: patternClassificationSchema,
  sourceFormat: patternFormatSchema,
  originalFileName: z.string().trim().min(1).max(180),
  revision: z.string().trim().min(1).max(40).default('v1'),
  sourceAttribution: z.string().trim().max(200).default('Workshop archive'),
  approvalState: patternApprovalSchema.default('not-established'),
  approvalDate: z.string().trim().max(40).default('unknown'),
  sizeRange: z.string().trim().max(80).default('unknown'),
  units: z.enum(['cm', 'mm', 'in', 'unknown']).default('cm'),
  seamAllowanceMetadata: z.string().trim().max(240).default('unknown'),
  grainlineNotchMetadata: z.string().trim().max(240).default('unknown'),
  technicalDocumentation: z.string().trim().max(1000).default(''),
  actor: z.string().trim().max(80).default('Atelier Operator')
});

const reviewAssignmentSchema = z.object({
  reviewerAUserId: z.string().trim().min(1).max(80).nullable(),
  reviewerBUserId: z.string().trim().min(1).max(80).nullable()
});

const observationStatusSchema = z.enum([
  'observed',
  'inferred',
  'unknown',
  'not-visible',
  'not-applicable'
]);

const observationSchema = z.object({
  value: z.string().trim().max(400).nullable(),
  status: observationStatusSchema,
  confidence: z.enum(['high', 'medium', 'low']).nullable(),
  evidenceIds: z.array(z.string().trim().max(80)).max(20),
  note: z.string().trim().max(500)
});

const regionMarkerSchema = z.object({
  id: z.string().trim().min(1).max(80),
  evidenceId: z.string().trim().min(1).max(80),
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  label: z.string().trim().min(1).max(120),
  fieldKey: z.string().trim().max(60).optional()
});

const saveAnnotationSchema = z.object({
  reviewerName: z.string().trim().max(80).optional(),
  action: z.enum(['save-draft', 'submit', 'create-revision']).default('save-draft'),
  observations: z.record(z.string(), observationSchema),
  regionMarkers: z.array(regionMarkerSchema).max(60).optional().default([]),
  reviewerComments: z.string().trim().max(1500).optional().default('')
});

const adjudicationDecisionSchema = z.object({
  finalValue: z.string().trim().max(400).nullable(),
  finalStatus: observationStatusSchema,
  resolutionSource: z.enum(['reviewer-a', 'reviewer-b', 'synthesized', 'marked-unknown']),
  justification: z.string().trim().min(1).max(600)
});

const submitAdjudicationSchema = z.object({
  adjudicatorName: z.string().trim().max(80).optional(),
  summaryJustification: z.string().trim().min(3).max(1000),
  decisions: z.record(z.string(), adjudicationDecisionSchema)
});

const graphLayoutSchema = z.object({
  activePreset: z.enum([
    'hierarchical',
    'garment-centered',
    'evidence-focused',
    'collection-grouped',
    'manual'
  ]),
  nodePositions: z.record(
    z.string().max(140),
    z.object({
      x: z.number().finite().min(-100000).max(100000),
      y: z.number().finite().min(-100000).max(100000)
    })
  ),
  viewport: z.object({
    x: z.number().finite().min(-100000).max(100000),
    y: z.number().finite().min(-100000).max(100000),
    zoom: z.number().finite().min(0.05).max(8)
  })
});

const graphNodeKindSchema = z.enum([
  'dataset',
  'collection',
  'garment',
  'evidence-image',
  'annotation',
  'reviewer',
  'technical-pattern',
  'adjudication',
  'benchmark',
  'rights-provenance'
]);

const createGraphEdgeSchema = z.object({
  sourceNodeId: z.string().trim().min(1).max(140),
  sourceKind: graphNodeKindSchema,
  targetNodeId: z.string().trim().min(1).max(140),
  targetKind: graphNodeKindSchema,
  targetIsAiReconstruction: z.boolean().optional(),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const updatePartitionsSchema = z.object({
  partitions: z.record(
    z.string().max(80),
    z.enum(['unassigned', 'development', 'qualification', 'holdout'])
  ),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

const createSnapshotSchema = z.object({
  label: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(800).optional().default(''),
  actor: z.string().trim().max(80).optional().default('Atelier Operator')
});

// ============================================================================
// Helpers
// ============================================================================

function makeId(_prefix: string): string {
  return crypto.randomUUID();
}

function tenantCtxFromAuth(auth: AuthenticatedContext): TenantStorageContext {
  return {
    organizationId: auth.activeOrganization!.id,
    userId: auth.user.id
  };
}

function appendAudit(
  store: DatasetAtelierStoreData,
  event: Omit<AuditEventRecord, 'id' | 'datasetId' | 'timestamp'>
): readonly AuditEventRecord[] {
  const next: AuditEventRecord = {
    id: makeId('aud'),
    datasetId: store.dataset.id,
    timestamp: new Date().toISOString(),
    ...event
  };
  return [next, ...store.auditEvents].slice(0, 500);
}

function sanitizeDownloadFilename(name: string): string {
  const cleaned = sanitizeUntrustedText(name, 120)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '');
  return cleaned || 'artifact.bin';
}

function validateNonRasterPatternSignature(format: TechnicalPatternFormat, buf: Buffer): string | null {
  if (buf.length === 0) return 'Uploaded pattern file is empty.';
  if (buf.length > MAX_PATTERN_FILE_BYTES) {
    return `Uploaded pattern file exceeds maximum allowed size (${MAX_PATTERN_FILE_BYTES} bytes).`;
  }
  const headAscii = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8');
  switch (format) {
    case 'pdf':
      return headAscii.startsWith('%PDF-') ? null : 'File does not begin with a valid %PDF- signature.';
    case 'svg':
      return /<svg[\s>]/i.test(headAscii) || /<\?xml[\s\S]*<svg/i.test(buf.subarray(0, 2048).toString('utf8'))
        ? null
        : 'File does not contain a valid <svg> root signature.';
    case 'dxf':
      return /\bSECTION\b|\bHEADER\b|\bENTITIES\b|\bEOF\b/i.test(
        buf.subarray(0, Math.min(buf.length, 4096)).toString('utf8')
      )
        ? null
        : 'File does not contain recognizable ASCII DXF section markers.';
    case 'ai':
      return headAscii.startsWith('%PDF-') || headAscii.startsWith('%!PS-Adobe')
        ? null
        : 'File does not match Adobe Illustrator (%PDF- or %!PS-Adobe) header.';
    case 'other':
      return null;
    default:
      return null;
  }
}

function hasDatasetOverseerRole(auth: AuthenticatedContext, nowMs: number): boolean {
  const roles = auth.user.roles;
  if (
    roles.includes('org_admin') ||
    roles.includes('dataset_admin') ||
    roles.includes('read_only_auditor')
  ) {
    return true;
  }
  return (
    roles.includes('platform_admin') &&
    isBreakGlassGrantActive(auth.activeBreakGlass, nowMs, auth.activeOrganization?.id)
  );
}

function isUserAssignedToGarment(
  store: DatasetAtelierStoreData,
  garmentId: string,
  userId: string
): boolean {
  const assignment = store.reviewAssignments.find(r => r.garmentId === garmentId);
  if (!assignment) return false;
  return (
    assignment.reviewerA.reviewerUserId === userId ||
    assignment.reviewerB.reviewerUserId === userId
  );
}

/**
 * Server-enforced PF-01 blind dual-review & role projection boundary.
 * Client query parameters (e.g. `?viewerRole=`) are completely ignored; visibility is derived
 * exclusively from the authenticated session's verified user ID and canonical roles.
 */
function applyAuthorizedStateIsolation(
  store: DatasetAtelierStoreData,
  auth: AuthenticatedContext,
  nowMs: number
): DatasetAtelierStoreData {
  const roles = auth.user.roles;
  const userId = auth.user.id;
  const isOverseer = hasDatasetOverseerRole(auth, nowMs);
  const isAdjudicator = roles.includes('adjudicator');
  const isReviewerA = roles.includes('reviewer_a');
  const isReviewerB = roles.includes('reviewer_b');

  // Overseers (org_admin, dataset_admin, read_only_auditor, break-glass platform_admin):
  // May inspect all submitted records, E3 patterns, AI suggestions, and audit logs,
  // but NEVER unfinished reviewer drafts (PF-02 §5.2 / PF-08).
  if (isOverseer) {
    return {
      ...store,
      annotations: store.annotations.filter(a => a.status === 'submitted')
    };
  }

  // Adjudicators (without overseer role):
  // See ONLY locked submitted annotations for garments where BOTH Reviewer A and Reviewer B have submitted.
  // Never see drafts, non-authoritative AI suggestions, or org audit logs.
  if (isAdjudicator && !isReviewerA && !isReviewerB) {
    const submittedAGarments = new Set(
      store.annotations
        .filter(a => a.reviewerSlot === 'reviewer-a' && a.status === 'submitted')
        .map(a => a.garmentId)
    );
    const submittedBGarments = new Set(
      store.annotations
        .filter(a => a.reviewerSlot === 'reviewer-b' && a.status === 'submitted')
        .map(a => a.garmentId)
    );
    const bothSubmitted = new Set(
      Array.from(submittedAGarments).filter(gId => submittedBGarments.has(gId))
    );

    return {
      ...store,
      annotations: store.annotations.filter(
        a => a.status === 'submitted' && bothSubmitted.has(a.garmentId)
      ),
      aiSuggestions: [],
      auditEvents: []
    };
  }

  // Independent Reviewers (reviewer_a / reviewer_b):
  // - Own slot annotations bound strictly to auth.user.id
  // - Peer slot drafts NEVER exposed
  // - Peer slot submitted annotations hidden until THIS reviewer has locked a submission on that garment
  // - E3 technical patterns, non-authoritative AI suggestions, and audit events are hidden during review
  if (isReviewerA || isReviewerB) {
    const mySlots = new Set<ReviewerSlot>();
    if (isReviewerA) mySlots.add('reviewer-a');
    if (isReviewerB) mySlots.add('reviewer-b');

    const submittedByMe = new Set(
      store.annotations
        .filter(
          a =>
            mySlots.has(a.reviewerSlot) &&
            a.status === 'submitted' &&
            a.reviewerUserId === userId
        )
        .map(a => a.garmentId)
    );

    const filteredAnnotations = store.annotations.filter(a => {
      if (mySlots.has(a.reviewerSlot)) {
        return a.reviewerUserId === userId;
      }
      return a.status === 'submitted' && submittedByMe.has(a.garmentId);
    });

    const maskedAssignments = store.reviewAssignments.map(assignment => {
      const unlocked = submittedByMe.has(assignment.garmentId);
      const maskSlot = (slotState: ReviewAssignmentRecord['reviewerA']) => {
        if (slotState.reviewerUserId === userId || unlocked) {
          return slotState;
        }
        return {
          ...slotState,
          latestAnnotationId: null,
          submittedAnnotationId: null
        };
      };
      return {
        ...assignment,
        reviewerA: maskSlot(assignment.reviewerA),
        reviewerB: maskSlot(assignment.reviewerB)
      };
    });

    return {
      ...store,
      annotations: filteredAnnotations,
      reviewAssignments: maskedAssignments,
      adjudications: store.adjudications.filter(
        adj => adj.status === 'resolved' && submittedByMe.has(adj.garmentId)
      ),
      technicalPatterns: [],
      aiSuggestions: [],
      auditEvents: []
    };
  }

  // Fail-closed fallback
  return {
    ...store,
    annotations: [],
    adjudications: [],
    technicalPatterns: [],
    aiSuggestions: [],
    auditEvents: []
  };
}

function normalizeObservationMap(
  raw: Record<string, z.infer<typeof observationSchema>>
): Record<AnnotationFieldKey, AnnotationFieldObservation> {
  const base = createEmptyObservationMap();
  for (const field of ANNOTATION_TAXONOMY) {
    const incoming = raw[field.key];
    if (incoming) {
      base[field.key] = {
        value: incoming.value === null ? null : sanitizeUntrustedText(incoming.value, 400),
        status: incoming.status,
        confidence: incoming.confidence,
        evidenceIds: incoming.evidenceIds.map(id => sanitizeUntrustedText(id, 80)),
        note: sanitizeUntrustedText(incoming.note, 500)
      };
    } else {
      base[field.key] = createEmptyObservation();
    }
  }
  return base;
}

function getLatestAnnotationForSlot(
  annotations: readonly AnnotationRecord[],
  garmentId: string,
  slot: ReviewerSlot,
  statusFilter?: 'draft' | 'submitted'
): AnnotationRecord | undefined {
  return annotations
    .filter(
      a =>
        a.garmentId === garmentId &&
        a.reviewerSlot === slot &&
        (!statusFilter || a.status === statusFilter)
    )
    .sort((a, b) => b.revision - a.revision)[0];
}

function ensureReviewAssignment(
  store: DatasetAtelierStoreData,
  garmentId: string,
  nowIso: string
): ReviewAssignmentRecord {
  const existing = store.reviewAssignments.find(r => r.garmentId === garmentId);
  if (existing) return existing;
  return {
    id: makeId('rev'),
    datasetId: store.dataset.id,
    garmentId,
    reviewerA: {
      slot: 'reviewer-a',
      reviewerName: '',
      status: 'unassigned',
      latestAnnotationId: null,
      submittedAnnotationId: null,
      submittedAt: null
    },
    reviewerB: {
      slot: 'reviewer-b',
      reviewerName: '',
      status: 'unassigned',
      latestAnnotationId: null,
      submittedAnnotationId: null,
      submittedAt: null
    },
    isolationPolicyNote:
      'Reviewer A and Reviewer B annotations are isolated until both independent submissions are locked.',
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

async function buildWorkspacePayload(
  storage: DatasetAtelierStorageAdapter,
  auth: AuthenticatedContext,
  nowMs: number,
  verifiedFilesOnDisk = false
): Promise<DatasetAtelierWorkspacePayload> {
  const ctx = tenantCtxFromAuth(auth);
  const rawStore = await storage.readStore(ctx);
  const visibleStore = applyAuthorizedStateIsolation(rawStore, auth, nowMs);
  const graphLayout = await storage.readGraphLayout(ctx);
  const integrity = computeDatasetIntegrityReport(rawStore, { verifiedFilesOnDisk });

  return {
    ok: true,
    storageMode: storage.storageMode,
    organizationId: auth.activeOrganization?.id,
    organizationSlug: auth.activeOrganization?.slug,
    securityPosture: buildSecurityPostureDisclosure(storage),
    store: visibleStore,
    graphLayout,
    integrity
  };
}

// ============================================================================
// Express Router Factory
// ============================================================================

export function createDatasetAtelierRouter(options: DatasetAtelierRouterOptions): Router {
  const auth = options.auth;
  const malwareScanPolicy: MalwareScanPolicy =
    options.malwareScanPolicy ?? DEFERRED_CLAMAV_SCAN_POLICY;
  const storage: DatasetAtelierStorageAdapter =
    options.storage ?? new LocalFileDatasetStorageAdapter(options.storageDir);

  const router = express.Router();
  const rateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: options.rateLimitMaxRequests ?? 240
  });

  router.use(rateLimit.middleware);
  router.use(express.json({ limit: '512kb' }));

  // Handle malformed JSON cleanly
  router.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_JSON',
        message: 'Malformed JSON request body.'
      });
      return;
    }
    next(err);
  });

  // PF-01 / PF-02 Global Fail-Closed Authentication, Tenant Context & CSRF/Origin Protection on all 23 routes
  router.use(requireAuth(auth));
  router.use(requireActiveOrganization(auth));
  router.use(createCsrfOriginMiddleware(auth, { requireCsrfToken: true }));

  // --------------------------------------------------------------------------
  // GET /state — Complete authoritative workspace payload (server-derived isolation)
  // --------------------------------------------------------------------------
  router.get('/state', requirePermission(auth, 'dataset:read'), async (req, res, next) => {
    try {
      res.json(await buildWorkspacePayload(storage, req.auth!, auth.now(), false));
    } catch (err) {
      next(err);
    }
  });

  // --------------------------------------------------------------------------
  // Collections CRUD
  // --------------------------------------------------------------------------
  router.post('/collections', requirePermission(auth, 'dataset:collections:write'), async (req, res) => {
    const parsed = createCollectionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid collection payload.',
        details: parsed.error.flatten()
      });
      return;
    }

    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;
    const collection: CollectionRecord = {
      id: makeId('col'),
      datasetId: store.dataset.id,
      name: sanitizeUntrustedText(parsed.data.name, 120),
      code: sanitizeUntrustedText(parsed.data.code, 32).toUpperCase(),
      seasonOrGroup: sanitizeUntrustedText(parsed.data.seasonOrGroup, 80),
      description: sanitizeUntrustedText(parsed.data.description, 500),
      createdAt: nowIso,
      createdBy: actor
    };

    const nextStore: DatasetAtelierStoreData = {
      ...store,
      dataset: { ...store.dataset, updatedAt: nowIso },
      collections: [...store.collections, collection],
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'COLLECTION_CREATED',
        entityType: 'collection',
        entityId: collection.id,
        summary: `Created collection "${collection.name}" (${collection.code}).`
      })
    };
    await storage.writeStore(nextStore, ctx);

    res.status(201).json({
      ok: true,
      collection,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
    });
  });

  router.delete(
    '/collections/:collectionId',
    requirePermission(auth, 'dataset:collections:write'),
    async (req, res) => {
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { collectionId } = req.params;
      const target = store.collections.find(c => c.id === collectionId);
      if (!target) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Collection not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const actor = req.auth!.user.displayName;
      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        collections: store.collections.filter(c => c.id !== collectionId),
        garments: store.garments.map(g =>
          g.collectionId === collectionId ? { ...g, collectionId: null } : g
        ),
        auditEvents: appendAudit(store, {
          actor,
          eventType: 'COLLECTION_DELETED',
          entityType: 'collection',
          entityId: collectionId,
          summary: `Removed collection "${target.name}" and detached member garments.`
        })
      };
      await storage.writeStore(nextStore, ctx);
      res.json({ ok: true, workspace: await buildWorkspacePayload(storage, req.auth!, auth.now()) });
    }
  );

  // --------------------------------------------------------------------------
  // Garment Registry CRUD
  // --------------------------------------------------------------------------
  router.post('/garments', requirePermission(auth, 'garment:write'), async (req, res) => {
    const parsed = createGarmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid garment payload.',
        details: parsed.error.flatten()
      });
      return;
    }

    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    if (
      parsed.data.collectionId &&
      !store.collections.some(c => c.id === parsed.data.collectionId)
    ) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_COLLECTION',
        message: 'Referenced collection does not exist.'
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;
    const displayName = sanitizeUntrustedText(parsed.data.displayName, 140);
    const duplicateNameWarning = store.garments.some(
      g =>
        g.lifecycleState === 'active' &&
        g.displayName.trim().toLowerCase() === displayName.trim().toLowerCase()
    )
      ? `Another active garment already uses the display name "${displayName}".`
      : null;

    const garmentId = generateNextGarmentId(store.dataset.id, parsed.data.category, store.garments);
    const garment: GarmentRecord = {
      id: garmentId,
      datasetId: store.dataset.id,
      schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
      recordVersion: 1,
      category: parsed.data.category,
      subtype: sanitizeUntrustedText(parsed.data.subtype, 120),
      collectionId: parsed.data.collectionId ?? null,
      displayName,
      description: sanitizeUntrustedText(parsed.data.description, 1000),
      physicalSizeLabel: sanitizeUntrustedText(parsed.data.physicalSizeLabel, 60),
      sizeLabelState: parsed.data.sizeLabelState,
      knownMeasurements: parsed.data.knownMeasurements,
      ownershipBasis: parsed.data.ownershipBasis,
      ownerReference: sanitizeUntrustedText(parsed.data.ownerReference, 160),
      ownershipNotes: sanitizeUntrustedText(parsed.data.ownershipNotes, 500),
      rightsClearanceState: parsed.data.rightsClearanceState,
      lifecycleState: 'active',
      createdAt: nowIso,
      createdBy: actor,
      updatedAt: nowIso,
      updatedBy: actor,
      history: [
        {
          id: makeId('gh'),
          version: 1,
          timestamp: nowIso,
          actor,
          action: 'created',
          summary: `Registered garment ${garmentId} (${parsed.data.category} · ${parsed.data.subtype}).`
        }
      ]
    };

    const nextStore: DatasetAtelierStoreData = {
      ...store,
      dataset: { ...store.dataset, updatedAt: nowIso },
      garments: [...store.garments, garment],
      benchmarkPartitions: {
        ...store.benchmarkPartitions,
        [garmentId]: 'unassigned'
      },
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'GARMENT_CREATED',
        entityType: 'garment',
        entityId: garmentId,
        summary: `Registered garment ${garmentId} ("${garment.displayName}").`
      })
    };

    await storage.writeStore(nextStore, ctx);
    res.status(201).json({
      ok: true,
      garment,
      duplicateNameWarning,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
    });
  });

  router.patch('/garments/:garmentId', requirePermission(auth, 'garment:write'), async (req, res) => {
    const parsed = updateGarmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        errorCode: 'VALIDATION_ERROR',
        message: 'Invalid garment update payload.',
        details: parsed.error.flatten()
      });
      return;
    }

    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const { garmentId } = req.params;
    const existing = store.garments.find(g => g.id === garmentId);
    if (!existing) {
      res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
      return;
    }

    if (
      parsed.data.collectionId &&
      !store.collections.some(c => c.id === parsed.data.collectionId)
    ) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_COLLECTION',
        message: 'Referenced collection does not exist in this organization.'
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;
    const nextVersion = existing.recordVersion + 1;
    const summary =
      parsed.data.changeSummary && parsed.data.changeSummary.length > 0
        ? sanitizeUntrustedText(parsed.data.changeSummary, 240)
        : `Updated garment metadata (revision v${nextVersion}).`;

    const updated: GarmentRecord = {
      ...existing,
      recordVersion: nextVersion,
      category: parsed.data.category ?? existing.category,
      subtype:
        parsed.data.subtype !== undefined
          ? sanitizeUntrustedText(parsed.data.subtype, 120)
          : existing.subtype,
      collectionId:
        parsed.data.collectionId !== undefined ? parsed.data.collectionId : existing.collectionId,
      displayName:
        parsed.data.displayName !== undefined
          ? sanitizeUntrustedText(parsed.data.displayName, 140)
          : existing.displayName,
      description:
        parsed.data.description !== undefined
          ? sanitizeUntrustedText(parsed.data.description, 1000)
          : existing.description,
      physicalSizeLabel:
        parsed.data.physicalSizeLabel !== undefined
          ? sanitizeUntrustedText(parsed.data.physicalSizeLabel, 60)
          : existing.physicalSizeLabel,
      sizeLabelState: parsed.data.sizeLabelState ?? existing.sizeLabelState,
      knownMeasurements: parsed.data.knownMeasurements ?? existing.knownMeasurements,
      ownershipBasis: parsed.data.ownershipBasis ?? existing.ownershipBasis,
      ownerReference:
        parsed.data.ownerReference !== undefined
          ? sanitizeUntrustedText(parsed.data.ownerReference, 160)
          : existing.ownerReference,
      ownershipNotes:
        parsed.data.ownershipNotes !== undefined
          ? sanitizeUntrustedText(parsed.data.ownershipNotes, 500)
          : existing.ownershipNotes,
      rightsClearanceState: parsed.data.rightsClearanceState ?? existing.rightsClearanceState,
      updatedAt: nowIso,
      updatedBy: actor,
      history: [
        {
          id: makeId('gh'),
          version: nextVersion,
          timestamp: nowIso,
          actor,
          action: 'updated',
          summary
        },
        ...existing.history
      ]
    };

    const nextStore: DatasetAtelierStoreData = {
      ...store,
      dataset: { ...store.dataset, updatedAt: nowIso },
      garments: store.garments.map(g => (g.id === garmentId ? updated : g)),
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'GARMENT_UPDATED',
        entityType: 'garment',
        entityId: garmentId,
        summary
      })
    };
    await storage.writeStore(nextStore, ctx);

    res.json({
      ok: true,
      garment: updated,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
    });
  });

  router.post(
    '/garments/:garmentId/lifecycle',
    requirePermission(auth, 'garment:write'),
    async (req, res) => {
      const parsed = lifecycleUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid lifecycle request.' });
        return;
      }
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      const existing = store.garments.find(g => g.id === garmentId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const actor = req.auth!.user.displayName;
      const nextVersion = existing.recordVersion + 1;
      const reasonText = sanitizeUntrustedText(parsed.data.reason, 300);
      const summary = `Changed lifecycle state from "${existing.lifecycleState}" to "${parsed.data.lifecycleState}"${reasonText ? `: ${reasonText}` : ''}.`;

      const updated: GarmentRecord = {
        ...existing,
        recordVersion: nextVersion,
        lifecycleState: parsed.data.lifecycleState,
        rightsClearanceState:
          parsed.data.lifecycleState === 'withdrawn' ? 'withdrawn' : existing.rightsClearanceState,
        updatedAt: nowIso,
        updatedBy: actor,
        history: [
          {
            id: makeId('gh'),
            version: nextVersion,
            timestamp: nowIso,
            actor,
            action: `lifecycle:${parsed.data.lifecycleState}`,
            summary
          },
          ...existing.history
        ]
      };

      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        garments: store.garments.map(g => (g.id === garmentId ? updated : g)),
        auditEvents: appendAudit(store, {
          actor,
          eventType: 'GARMENT_LIFECYCLE_CHANGED',
          entityType: 'garment',
          entityId: garmentId,
          summary
        })
      };
      await storage.writeStore(nextStore, ctx);

      res.json({
        ok: true,
        garment: updated,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
    }
  );

  router.delete(
    '/garments/:garmentId',
    requirePermission(auth, 'garment:delete_empty'),
    async (req, res) => {
      try {
        const ctx = tenantCtxFromAuth(req.auth!);
        const store = await storage.readStore(ctx);
        const { garmentId } = req.params;
        const existing = store.garments.find(g => g.id === garmentId);
        if (!existing) {
          res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
          return;
        }

        if (req.query.confirm !== 'true') {
          res.status(400).json({
            ok: false,
            errorCode: 'CONFIRMATION_REQUIRED',
            message: 'Explicit deletion confirmation (?confirm=true) is required.'
          });
          return;
        }

        const hasEvidence = store.evidenceImages.some(e => e.garmentId === garmentId);
        const hasPatterns = store.technicalPatterns.some(p => p.garmentId === garmentId);
        const hasAnnotations = store.annotations.some(a => a.garmentId === garmentId);
        if (hasEvidence || hasPatterns || hasAnnotations) {
          res.status(409).json({
            ok: false,
            errorCode: 'EVIDENCE_PROTECTED',
            message:
              'Garment has attached E1/E2/E3 evidence records and cannot be hard-deleted. Use archive or withdraw instead to preserve provenance.'
          });
          return;
        }

        if (storage.storageMode === 'postgresql-rls' && existing.history.length > 0) {
          res.status(409).json({
            ok: false,
            errorCode: 'HISTORY_IMMUTABLE',
            message:
              'Garment has immutable PostgreSQL revision history and cannot be hard-deleted. Use Archive or Withdraw instead to preserve provenance.'
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const actor = req.auth!.user.displayName;
        const nextPartitions = { ...store.benchmarkPartitions };
        delete nextPartitions[garmentId];

        const nextStore: DatasetAtelierStoreData = {
          ...store,
          dataset: { ...store.dataset, updatedAt: nowIso },
          garments: store.garments.filter(g => g.id !== garmentId),
          benchmarkPartitions: nextPartitions,
          customEdges: store.customEdges.filter(
            e => e.sourceNodeId !== `garment:${garmentId}` && e.targetNodeId !== `garment:${garmentId}`
          ),
          auditEvents: appendAudit(store, {
            actor,
            eventType: 'GARMENT_DELETED_EMPTY',
            entityType: 'garment',
            entityId: garmentId,
            summary: `Removed empty garment record ${garmentId} (0 evidence records attached).`
          })
        };
        await storage.writeStore(nextStore, ctx);
        res.json({ ok: true, workspace: await buildWorkspacePayload(storage, req.auth!, auth.now()) });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to remove garment.';
        res.status(500).json({ ok: false, errorCode: 'DELETE_FAILED', message });
      }
    }
  );

  // --------------------------------------------------------------------------
  // E1 Visual Evidence Upload & Inspection (Multipart + Magic-Byte Verification)
  // --------------------------------------------------------------------------
  router.post(
    '/garments/:garmentId/evidence',
    requirePermission(auth, 'evidence:e1:upload'),
    async (req, res) => {
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      const garment = store.garments.find(g => g.id === garmentId);
      if (!garment) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const abortController = new AbortController();
      req.on('aborted', () => abortController.abort());

      try {
        const parsedUpload = await parseMultipartUpload(req, {
          maxFiles: 5,
          maxFileBytes: VISION_IMAGE_LIMITS.maxFileBytes,
          maxTotalBytes: 5 * VISION_IMAGE_LIMITS.maxFileBytes + VISION_IMAGE_LIMITS.maxMultipartOverheadBytes,
          maxFields: 20,
          maxFieldBytes: 4096,
          signal: abortController.signal
        });

        if (parsedUpload.files.length === 0) {
          res.status(400).json({
            ok: false,
            errorCode: 'NO_FILES',
            message: 'Select at least one JPEG, PNG, or WebP garment photograph.'
          });
          return;
        }

        const rawViewType = parsedUpload.fields.viewType ?? 'front';
        const viewParsed = evidenceViewSchema.safeParse(rawViewType);
        const viewType: EvidenceViewType = viewParsed.success ? viewParsed.data : 'other';

        const rawRights = parsedUpload.fields.rightsDeclaration ?? garment.rightsClearanceState;
        const rightsParsed = rightsStateSchema.safeParse(rawRights);
        const rightsDeclaration: RightsClearanceState = rightsParsed.success
          ? rightsParsed.data
          : 'pending-verification';

        const sourceIdentity = sanitizeUntrustedText(
          parsedUpload.fields.sourceIdentity || garment.ownerReference || 'Workshop capture',
          160
        );
        const captureDate = sanitizeUntrustedText(
          parsedUpload.fields.captureDate || 'unknown',
          40
        );
        const uploadedBy = req.auth!.user.displayName;

        const nowIso = new Date().toISOString();
        const existingDigests = new Set(store.evidenceImages.map(e => e.originalSha256));
        const newRecords: EvidenceImageRecord[] = [];
        const currentGarmentImages = store.evidenceImages.filter(e => e.garmentId === garmentId);

        for (let idx = 0; idx < parsedUpload.files.length; idx += 1) {
          const file = parsedUpload.files[idx];
          const perFileViewRaw = parsedUpload.fields[`viewType_${idx}`];
          const perFileViewParsed = perFileViewRaw ? evidenceViewSchema.safeParse(perFileViewRaw) : null;
          const resolvedViewType: EvidenceViewType =
            perFileViewParsed && perFileViewParsed.success ? perFileViewParsed.data : viewType;

          const validated = validateAndNormalizeImageBuffer({
            buffer: file.buffer,
            fileName: file.fileName,
            suppliedMimeType: file.mimeType,
            imageIndex: idx
          });

          const scanResult = await malwareScanPolicy.scanBuffer({
            fileName: file.fileName,
            mimeType: validated.detectedFormat,
            buffer: file.buffer
          });
          if (!scanResult.allowed) {
            await recordSecurityAudit(auth, {
              req,
              eventType: 'UPLOAD_MALWARE_REJECTED',
              targetType: 'garment',
              targetId: garmentId,
              outcome: 'deny',
              summary: `Rejected E1 upload "${sanitizeUntrustedText(file.fileName, 120)}": ${scanResult.detail}`
            });
            res.status(422).json({
              ok: false,
              errorCode: 'MALWARE_SCAN_REJECTED',
              message: scanResult.detail
            });
            return;
          }

          const ext = mimeToExtension(validated.detectedFormat);
          const origStored = await storage.putBlob('originals', ext, file.buffer, ctx);
          const previewStored = await storage.putBlob('previews', ext, validated.normalizedBuffer, ctx);

          const qualityWarnings: string[] = [];
          if (Math.min(validated.width, validated.height) < 640) {
            qualityWarnings.push(
              `Low resolution (${validated.width}×${validated.height}px): short edge is below 640px workshop benchmark guidance.`
            );
          }
          if (existingDigests.has(origStored.sha256)) {
            qualityWarnings.push(
              'Duplicate original SHA-256 digest detected: an identical image already exists in PGQ-001.'
            );
          }
          existingDigests.add(origStored.sha256);

          const sameViewRevisions = currentGarmentImages
            .concat(newRecords)
            .filter(img => img.viewType === resolvedViewType).length;

          const evidenceId = makeId('ev');
          const record: EvidenceImageRecord = {
            id: evidenceId,
            datasetId: store.dataset.id,
            garmentId,
            evidenceLevel: 'E1',
            revision: sameViewRevisions + 1,
            viewType: resolvedViewType,
            originalFileName: sanitizeUntrustedText(file.fileName, 160),
            detectedMimeType: validated.detectedFormat,
            width: validated.width,
            height: validated.height,
            pixelCount: validated.pixelCount,
            originalSizeBytes: origStored.sizeBytes,
            originalSha256: origStored.sha256,
            previewSizeBytes: previewStored.sizeBytes,
            previewSha256: previewStored.sha256,
            previewMetadataStripped: validated.metadataStripped,
            sourceIdentity,
            captureDate,
            uploadedAt: nowIso,
            uploadedBy,
            rightsDeclaration,
            integrityState: 'verified',
            malwareScanStatus: scanResult.status,
            qualityWarnings,
            processingHistory: [
              `Ingested unmodified original (${origStored.sizeBytes} B, SHA-256 ${origStored.sha256.slice(0, 12)}…)`,
              validated.metadataStripped
                ? `Generated EXIF/metadata-stripped preview (${previewStored.sizeBytes} B)`
                : `Verified clean preview buffer (${previewStored.sizeBytes} B)`,
              `Malware scan policy (${scanResult.scannerName}): ${scanResult.status}`
            ],
            originalUrl: `/api/v1/dataset-atelier/media/${evidenceId}/original`,
            previewUrl: `/api/v1/dataset-atelier/media/${evidenceId}/preview`
          };

          newRecords.push(record);
        }

        const nextStore: DatasetAtelierStoreData = {
          ...store,
          dataset: { ...store.dataset, updatedAt: nowIso },
          evidenceImages: [...store.evidenceImages, ...newRecords],
          auditEvents: appendAudit(store, {
            actor: uploadedBy,
            eventType: 'E1_EVIDENCE_INGESTED',
            entityType: 'garment',
            entityId: garmentId,
            summary: `Ingested ${newRecords.length} E1 garment photograph(s) for ${garmentId} (${newRecords.map(r => r.viewType).join(', ')}).`
          })
        };
        await storage.writeStore(nextStore, ctx);

        res.status(201).json({
          ok: true,
          evidenceImages: newRecords,
          workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
        });
      } catch (err) {
        if (err instanceof MultipartParseError) {
          res.status(err.statusCode).json({
            ok: false,
            errorCode: err.errorCode,
            message: err.message
          });
          return;
        }
        if (err instanceof ImageValidationError) {
          res.status(err.statusCode).json({
            ok: false,
            errorCode: err.errorCode,
            reasonCode: err.reasonCode,
            message: err.message
          });
          return;
        }
        res.status(500).json({
          ok: false,
          errorCode: 'EVIDENCE_UPLOAD_FAILED',
          message: 'Failed to ingest evidence photograph.'
        });
      }
    }
  );

  router.patch('/evidence/:evidenceId', requirePermission(auth, 'evidence:e1:upload'), async (req, res) => {
    const parsed = updateEvidenceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid evidence metadata update.' });
      return;
    }
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const { evidenceId } = req.params;
    const existing = store.evidenceImages.find(e => e.id === evidenceId);
    if (!existing) {
      res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Evidence image not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;
    const updated: EvidenceImageRecord = {
      ...existing,
      viewType: parsed.data.viewType ?? existing.viewType,
      rightsDeclaration: parsed.data.rightsDeclaration ?? existing.rightsDeclaration,
      sourceIdentity:
        parsed.data.sourceIdentity !== undefined
          ? sanitizeUntrustedText(parsed.data.sourceIdentity, 160)
          : existing.sourceIdentity,
      captureDate:
        parsed.data.captureDate !== undefined
          ? sanitizeUntrustedText(parsed.data.captureDate, 40)
          : existing.captureDate,
      processingHistory: [
        ...existing.processingHistory,
        `Metadata updated by ${actor} at ${nowIso} (original binary untouched)`
      ]
    };

    const nextStore: DatasetAtelierStoreData = {
      ...store,
      dataset: { ...store.dataset, updatedAt: nowIso },
      evidenceImages: store.evidenceImages.map(e => (e.id === evidenceId ? updated : e)),
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'E1_METADATA_UPDATED',
        entityType: 'evidence-image',
        entityId: evidenceId,
        summary: `Updated E1 metadata for ${existing.originalFileName} (view: ${updated.viewType}, rights: ${updated.rightsDeclaration}).`
      })
    };
    await storage.writeStore(nextStore, ctx);
    res.json({
      ok: true,
      evidence: updated,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
    });
  });

  // Authenticated Media Proxy (OD-05: enforces session, active org, RBAC, reviewer assignment & private no-store on originals)
  router.get('/media/:evidenceId/:variant', requirePermission(auth, 'evidence:media:read'), async (req, res) => {
    const { evidenceId, variant } = req.params;
    if (variant !== 'preview' && variant !== 'original') {
      res.status(400).json({ ok: false, errorCode: 'INVALID_VARIANT', message: 'Use preview or original.' });
      return;
    }
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const record = store.evidenceImages.find(e => e.id === evidenceId);
    if (!record) {
      res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Evidence image not found.' });
      return;
    }

    const caller = req.auth!;
    const isOverseerOrAdjudicator =
      hasDatasetOverseerRole(caller, auth.now()) || caller.user.roles.includes('adjudicator');
    if (!isOverseerOrAdjudicator && !isUserAssignedToGarment(store, record.garmentId, caller.user.id)) {
      await recordSecurityAudit(auth, {
        req,
        eventType: 'REVIEW_ISOLATION_VIOLATION',
        targetType: 'evidence-image',
        targetId: evidenceId,
        outcome: 'deny',
        summary: `Reviewer ${caller.user.email} denied media access for unassigned garment ${record.garmentId}.`
      });
      res.status(403).json({
        ok: false,
        errorCode: 'REVIEW_ISOLATION_VIOLATION',
        message: 'Reviewers may only access media for garments assigned to them.'
      });
      return;
    }

    const ext = mimeToExtension(record.detectedMimeType);
    const sha = variant === 'original' ? record.originalSha256 : record.previewSha256;
    const bucket = variant === 'original' ? 'originals' : 'previews';
    const buf = await storage.readBlob(bucket, sha, ext, ctx);
    if (!buf) {
      res.status(404).json({ ok: false, errorCode: 'BLOB_MISSING', message: 'Evidence binary missing on disk.' });
      return;
    }

    res.setHeader('Content-Type', record.detectedMimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      variant === 'original' ? 'private, no-store' : 'private, max-age=300'
    );
    if (variant === 'original') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeDownloadFilename(record.originalFileName)}"`
      );
    }
    res.send(buf);
  });

  // --------------------------------------------------------------------------
  // Technical Pattern Vault (E3 Ground Truth vs AI Reconstructions)
  // --------------------------------------------------------------------------
  router.post(
    '/garments/:garmentId/patterns',
    requirePermission(auth, 'pattern:e3:write'),
    async (req, res) => {
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      const garment = store.garments.find(g => g.id === garmentId);
      if (!garment) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const contentType = req.headers['content-type'] ?? '';
      const isMultipart = /^multipart\/form-data\b/i.test(contentType);

      try {
        let metadataInput: Record<string, unknown>;
        let fileBuffer: Buffer | null = null;
        let uploadedFileName: string | null = null;

        if (isMultipart) {
          const parsedUpload = await parseMultipartUpload(req, {
            maxFiles: 1,
            maxFileBytes: MAX_PATTERN_FILE_BYTES,
            maxTotalBytes: MAX_PATTERN_FILE_BYTES + 256 * 1024,
            maxFields: 24,
            maxFieldBytes: 4096
          });
          const uploaded = parsedUpload.files[0];
          if (uploaded) {
            fileBuffer = uploaded.buffer;
            uploadedFileName = uploaded.fileName;
          }
          metadataInput = {
            ...parsedUpload.fields,
            originalFileName: parsedUpload.fields.originalFileName || uploadedFileName || 'pattern-reference'
          };
        } else {
          metadataInput = req.body ?? {};
        }

        const parsed = patternMetadataSchema.safeParse(metadataInput);
        if (!parsed.success) {
          res.status(400).json({
            ok: false,
            errorCode: 'VALIDATION_ERROR',
            message: 'Invalid technical pattern metadata.',
            details: parsed.error.flatten()
          });
          return;
        }

        const { authorityLevel, isE3GroundTruth } = resolvePatternAuthority(parsed.data.classification);
        let sha256: string | null = null;
        let fileSizeBytes = 0;
        let malwareScanStatus: TechnicalPatternRecord['malwareScanStatus'] = undefined;

        if (fileBuffer) {
          const scanResult = await malwareScanPolicy.scanBuffer({
            fileName: parsed.data.originalFileName,
            mimeType: parsed.data.sourceFormat,
            buffer: fileBuffer
          });
          if (!scanResult.allowed) {
            await recordSecurityAudit(auth, {
              req,
              eventType: 'UPLOAD_MALWARE_REJECTED',
              targetType: 'garment',
              targetId: garmentId,
              outcome: 'deny',
              summary: `Rejected E3 pattern upload "${sanitizeUntrustedText(parsed.data.originalFileName, 120)}": ${scanResult.detail}`
            });
            res.status(422).json({
              ok: false,
              errorCode: 'MALWARE_SCAN_REJECTED',
              message: scanResult.detail
            });
            return;
          }
          malwareScanStatus = scanResult.status;

          const fmt = parsed.data.sourceFormat;
          if (fmt === 'raster-png' || fmt === 'raster-jpg' || fmt === 'raster-webp') {
            const validated = validateAndNormalizeImageBuffer({
              buffer: fileBuffer,
              fileName: parsed.data.originalFileName,
              imageIndex: 0
            });
            const ext = patternFormatToExtension(fmt);
            const stored = await storage.putBlob('patterns', ext, validated.normalizedBuffer, ctx);
            sha256 = stored.sha256;
            fileSizeBytes = stored.sizeBytes;
          } else {
            const sigError = validateNonRasterPatternSignature(fmt, fileBuffer);
            if (sigError) {
              res.status(415).json({
                ok: false,
                errorCode: 'INVALID_PATTERN_SIGNATURE',
                message: sigError
              });
              return;
            }
            const ext = patternFormatToExtension(fmt);
            const stored = await storage.putBlob('patterns', ext, fileBuffer, ctx);
            sha256 = stored.sha256;
            fileSizeBytes = stored.sizeBytes;
          }
        }

        const nowIso = new Date().toISOString();
        const patternId = makeId('pat');
        const actor = req.auth!.user.displayName;
        const nativePreviewSupported =
          Boolean(sha256) && isNativePatternPreviewSupported(parsed.data.sourceFormat);

        const record: TechnicalPatternRecord = {
          id: patternId,
          datasetId: store.dataset.id,
          garmentId,
          classification: parsed.data.classification,
          authorityLevel,
          isE3GroundTruth,
          sourceFormat: parsed.data.sourceFormat,
          nativePreviewSupported,
          originalFileName: sanitizeUntrustedText(parsed.data.originalFileName, 180),
          fileSizeBytes,
          sha256,
          malwareScanStatus,
          revision: sanitizeUntrustedText(parsed.data.revision, 40),
          sourceAttribution: sanitizeUntrustedText(parsed.data.sourceAttribution, 200),
          approvalState:
            parsed.data.classification === 'ai-generated-reconstruction'
              ? 'not-applicable'
              : parsed.data.approvalState,
          approvalDate: sanitizeUntrustedText(parsed.data.approvalDate, 40),
          sizeRange: sanitizeUntrustedText(parsed.data.sizeRange, 80),
          units: parsed.data.units,
          seamAllowanceMetadata: sanitizeUntrustedText(parsed.data.seamAllowanceMetadata, 240),
          grainlineNotchMetadata: sanitizeUntrustedText(parsed.data.grainlineNotchMetadata, 240),
          technicalDocumentation: sanitizeUntrustedText(parsed.data.technicalDocumentation, 1000),
          createdAt: nowIso,
          createdBy: actor,
          fileUrl: sha256 ? `/api/v1/dataset-atelier/patterns/${patternId}/file` : null
        };

        const nextStore: DatasetAtelierStoreData = {
          ...store,
          dataset: { ...store.dataset, updatedAt: nowIso },
          technicalPatterns: [...store.technicalPatterns, record],
          auditEvents: appendAudit(store, {
            actor,
            eventType: isE3GroundTruth ? 'E3_ORIGINAL_PATTERN_REGISTERED' : 'DERIVED_PATTERN_REGISTERED',
            entityType: 'technical-pattern',
            entityId: patternId,
            summary: `Registered pattern "${record.originalFileName}" for ${garmentId} [${record.authorityLevel}].`
          })
        };
        await storage.writeStore(nextStore, ctx);

        res.status(201).json({
          ok: true,
          pattern: record,
          workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
        });
      } catch (err) {
        if (err instanceof MultipartParseError || err instanceof ImageValidationError) {
          res.status(err.statusCode).json({
            ok: false,
            errorCode: err.errorCode,
            message: err.message
          });
          return;
        }
        res.status(500).json({
          ok: false,
          errorCode: 'PATTERN_UPLOAD_FAILED',
          message: 'Failed to register technical pattern reference.'
        });
      }
    }
  );

  // Authenticated Pattern Proxy (OD-05: reviewers denied via pattern:e3:read, Cache-Control private no-store)
  router.get('/patterns/:patternId/file', requirePermission(auth, 'pattern:e3:read'), async (req, res) => {
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const record = store.technicalPatterns.find(p => p.id === req.params.patternId);
    if (!record || !record.sha256) {
      res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Pattern file not found.' });
      return;
    }

    const ext = patternFormatToExtension(record.sourceFormat);
    const buf = await storage.readBlob('patterns', record.sha256, ext, ctx);
    if (!buf) {
      res.status(404).json({ ok: false, errorCode: 'BLOB_MISSING', message: 'Pattern binary missing on disk.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    if (record.nativePreviewSupported) {
      const mime =
        record.sourceFormat === 'raster-png'
          ? 'image/png'
          : record.sourceFormat === 'raster-jpg'
            ? 'image/jpeg'
            : 'image/webp';
      res.setHeader('Content-Type', mime);
    } else {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeDownloadFilename(record.originalFileName)}"`
      );
    }
    res.send(buf);
  });

  // --------------------------------------------------------------------------
  // Dual Independent Review & Structured Human Annotations (E2)
  // --------------------------------------------------------------------------
  router.put(
    '/garments/:garmentId/review-assignment',
    requirePermission(auth, 'review:assign'),
    async (req, res) => {
      const parsed = reviewAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid reviewer assignment. Provide reviewerAUserId and reviewerBUserId.'
        });
        return;
      }
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      if (!store.garments.some(g => g.id === garmentId)) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const { reviewerAUserId, reviewerBUserId } = parsed.data;
      if (reviewerAUserId && reviewerBUserId && reviewerAUserId === reviewerBUserId) {
        await recordSecurityAudit(auth, {
          req,
          eventType: 'SOD_REVIEWER_CONFLICT',
          targetType: 'garment',
          targetId: garmentId,
          outcome: 'deny',
          summary: `Blocked assigning the same user (${reviewerAUserId}) to both Reviewer A and Reviewer B on ${garmentId}.`
        });
        res.status(409).json({
          ok: false,
          errorCode: 'SOD_REVIEWER_CONFLICT',
          message: 'Reviewer A and Reviewer B must be two distinct user accounts.'
        });
        return;
      }

      const userA = reviewerAUserId ? await auth.repository.findUserById(reviewerAUserId) : null;
      const membershipA = reviewerAUserId
        ? await auth.repository.findMembership(ctx.organizationId, reviewerAUserId)
        : null;
      if (
        reviewerAUserId &&
        (!userA ||
          userA.status !== 'active' ||
          !membershipA ||
          membershipA.status !== 'active' ||
          !membershipA.roles.includes('reviewer_a'))
      ) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REVIEWER_ASSIGNMENT',
          message:
            'Reviewer A must be an active member of this organization with the reviewer_a role.'
        });
        return;
      }

      const userB = reviewerBUserId ? await auth.repository.findUserById(reviewerBUserId) : null;
      const membershipB = reviewerBUserId
        ? await auth.repository.findMembership(ctx.organizationId, reviewerBUserId)
        : null;
      if (
        reviewerBUserId &&
        (!userB ||
          userB.status !== 'active' ||
          !membershipB ||
          membershipB.status !== 'active' ||
          !membershipB.roles.includes('reviewer_b'))
      ) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_REVIEWER_ASSIGNMENT',
          message:
            'Reviewer B must be an active member of this organization with the reviewer_b role.'
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const base = ensureReviewAssignment(store, garmentId, nowIso);
      const nameA = userA ? userA.displayName : '';
      const nameB = userB ? userB.displayName : '';

      const updated: ReviewAssignmentRecord = {
        ...base,
        reviewerA: {
          ...base.reviewerA,
          reviewerUserId: userA?.id ?? null,
          reviewerName: nameA,
          status:
            base.reviewerA.status === 'submitted'
              ? 'submitted'
              : userA
                ? base.reviewerA.latestAnnotationId
                  ? 'in-progress'
                  : 'assigned'
                : 'unassigned'
        },
        reviewerB: {
          ...base.reviewerB,
          reviewerUserId: userB?.id ?? null,
          reviewerName: nameB,
          status:
            base.reviewerB.status === 'submitted'
              ? 'submitted'
              : userB
                ? base.reviewerB.latestAnnotationId
                  ? 'in-progress'
                  : 'assigned'
                : 'unassigned'
        },
        updatedAt: nowIso
      };

      const exists = store.reviewAssignments.some(r => r.garmentId === garmentId);
      const nextAssignments = exists
        ? store.reviewAssignments.map(r => (r.garmentId === garmentId ? updated : r))
        : [...store.reviewAssignments, updated];

      const actor = req.auth!.user.displayName;
      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        reviewAssignments: nextAssignments,
        auditEvents: appendAudit(store, {
          actor,
          eventType: 'REVIEW_ASSIGNED',
          entityType: 'garment',
          entityId: garmentId,
          summary: `Assigned independent reviewers for ${garmentId} (A: "${nameA || 'Unassigned'}", B: "${nameB || 'Unassigned'}").`
        })
      };
      await storage.writeStore(nextStore, ctx);

      await recordSecurityAudit(auth, {
        req,
        eventType: 'REVIEW_ASSIGNMENT_UPDATED',
        targetType: 'garment',
        targetId: garmentId,
        outcome: 'allow',
        summary: `Assigned Reviewer A=${userA?.id ?? 'none'}, Reviewer B=${userB?.id ?? 'none'} on ${garmentId}.`
      });

      res.json({
        ok: true,
        assignment: updated,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
    }
  );

  router.put(
    '/garments/:garmentId/annotations/:slot',
    (req, res, next) => {
      const slotParam = req.params.slot;
      if (slotParam !== 'reviewer-a' && slotParam !== 'reviewer-b') {
        res.status(400).json({ ok: false, errorCode: 'INVALID_SLOT', message: 'Slot must be reviewer-a or reviewer-b.' });
        return;
      }
      const requiredPerm =
        slotParam === 'reviewer-a' ? 'annotation:slot_a:write' : 'annotation:slot_b:write';
      return requirePermission(auth, requiredPerm)(req, res, next);
    },
    async (req, res) => {
      const slot = req.params.slot as ReviewerSlot;

      const parsed = saveAnnotationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid annotation payload.',
          details: parsed.error.flatten()
        });
        return;
      }

      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      if (!store.garments.some(g => g.id === garmentId)) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const caller = req.auth!;
      const assignment = store.reviewAssignments.find(r => r.garmentId === garmentId);
      const targetSlotState =
        slot === 'reviewer-a' ? assignment?.reviewerA : assignment?.reviewerB;
      const oppositeSlotState =
        slot === 'reviewer-a' ? assignment?.reviewerB : assignment?.reviewerA;

      // Strict slot & assignment binding: caller must be explicitly assigned to this exact slot
      if (!targetSlotState || targetSlotState.reviewerUserId !== caller.user.id) {
        await recordSecurityAudit(auth, {
          req,
          eventType: 'REVIEW_ISOLATION_VIOLATION',
          targetType: 'garment',
          targetId: garmentId,
          outcome: 'deny',
          summary: `User ${caller.user.email} (${caller.user.id}) attempted to write ${slot} on ${garmentId} without matching slot assignment.`
        });
        res.status(403).json({
          ok: false,
          errorCode: 'REVIEW_ISOLATION_VIOLATION',
          message: `You are not assigned as ${slot} for garment ${garmentId}.`
        });
        return;
      }

      if (oppositeSlotState?.reviewerUserId === caller.user.id) {
        await recordSecurityAudit(auth, {
          req,
          eventType: 'SOD_REVIEWER_CONFLICT',
          targetType: 'garment',
          targetId: garmentId,
          outcome: 'deny',
          summary: `Blocked user ${caller.user.email} assigned to both reviewer slots on ${garmentId}.`
        });
        res.status(403).json({
          ok: false,
          errorCode: 'SOD_REVIEWER_CONFLICT',
          message: 'The same user cannot author both Reviewer A and Reviewer B annotations.'
        });
        return;
      }

      const nowIso = new Date().toISOString();
      // Server-derived reviewer identity (never trust client-supplied reviewerName)
      const reviewerName = caller.user.displayName;
      const reviewerUserId = caller.user.id;
      const normalizedObs = normalizeObservationMap(parsed.data.observations);
      const regionMarkers: AnnotationRegionMarker[] = parsed.data.regionMarkers.map(m => ({
        id: sanitizeUntrustedText(m.id, 80),
        evidenceId: sanitizeUntrustedText(m.evidenceId, 80),
        xPct: m.xPct,
        yPct: m.yPct,
        label: sanitizeUntrustedText(m.label, 120),
        fieldKey: m.fieldKey as AnnotationFieldKey | undefined
      }));
      const reviewerComments = sanitizeUntrustedText(parsed.data.reviewerComments, 1500);

      const latest = getLatestAnnotationForSlot(store.annotations, garmentId, slot);
      let savedRecord: AnnotationRecord;
      let nextAnnotations: readonly AnnotationRecord[];

      if (latest && latest.locked && parsed.data.action !== 'create-revision') {
        res.status(409).json({
          ok: false,
          errorCode: 'SUBMISSION_LOCKED',
          message: `Revision v${latest.revision} for ${slot} is submitted and locked. Create a new revision explicitly to record an amended review.`
        });
        return;
      }

      if (latest && !latest.locked) {
        const isSubmit = parsed.data.action === 'submit';
        savedRecord = {
          ...latest,
          reviewerUserId,
          reviewerName,
          evidenceLevel: isSubmit ? 'E2_HUMAN_SUBMITTED' : 'E2_HUMAN_DRAFT',
          status: isSubmit ? 'submitted' : 'draft',
          locked: isSubmit,
          observations: normalizedObs,
          regionMarkers,
          reviewerComments,
          updatedAt: nowIso,
          submittedAt: isSubmit ? nowIso : null
        };
        nextAnnotations = store.annotations.map(a => (a.id === latest.id ? savedRecord : a));
      } else {
        const isSubmit = parsed.data.action === 'submit';
        const nextRevision = latest ? latest.revision + 1 : 1;
        savedRecord = {
          id: makeId('ann'),
          datasetId: store.dataset.id,
          garmentId,
          evidenceLevel: isSubmit ? 'E2_HUMAN_SUBMITTED' : 'E2_HUMAN_DRAFT',
          reviewerSlot: slot,
          reviewerUserId,
          reviewerName,
          revision: nextRevision,
          status: isSubmit ? 'submitted' : 'draft',
          locked: isSubmit,
          observations: normalizedObs,
          regionMarkers,
          reviewerComments,
          createdAt: nowIso,
          updatedAt: nowIso,
          submittedAt: isSubmit ? nowIso : null
        };
        nextAnnotations = [...store.annotations, savedRecord];
      }

      // Sync review assignment state
      const baseAssignment = ensureReviewAssignment(store, garmentId, nowIso);
      const updatedSlot = {
        slot,
        reviewerUserId,
        reviewerName,
        status: savedRecord.status === 'submitted' ? ('submitted' as const) : ('in-progress' as const),
        latestAnnotationId: savedRecord.id,
        submittedAnnotationId:
          savedRecord.status === 'submitted'
            ? savedRecord.id
            : slot === 'reviewer-a'
              ? baseAssignment.reviewerA.submittedAnnotationId
              : baseAssignment.reviewerB.submittedAnnotationId,
        submittedAt:
          savedRecord.status === 'submitted'
            ? nowIso
            : slot === 'reviewer-a'
              ? baseAssignment.reviewerA.submittedAt
              : baseAssignment.reviewerB.submittedAt
      };

      const nextAssignment: ReviewAssignmentRecord = {
        ...baseAssignment,
        reviewerA: slot === 'reviewer-a' ? updatedSlot : baseAssignment.reviewerA,
        reviewerB: slot === 'reviewer-b' ? updatedSlot : baseAssignment.reviewerB,
        updatedAt: nowIso
      };
      const nextAssignments = store.reviewAssignments.some(r => r.garmentId === garmentId)
        ? store.reviewAssignments.map(r => (r.garmentId === garmentId ? nextAssignment : r))
        : [...store.reviewAssignments, nextAssignment];

      // If both Reviewer A and Reviewer B now have submitted records, open an adjudication record if none exists
      let nextAdjudications = store.adjudications;
      const subA = getLatestAnnotationForSlot(nextAnnotations, garmentId, 'reviewer-a', 'submitted');
      const subB = getLatestAnnotationForSlot(nextAnnotations, garmentId, 'reviewer-b', 'submitted');
      if (subA && subB && !store.adjudications.some(adj => adj.garmentId === garmentId)) {
        const comparison = computeReviewComparison(subA, subB);
        const openAdj: AdjudicationRecord = {
          id: makeId('adj'),
          datasetId: store.dataset.id,
          garmentId,
          evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH',
          reviewerASubmissionId: subA.id,
          reviewerBSubmissionId: subB.id,
          status: 'open',
          disagreementCount: comparison.conflictCount + comparison.missingCount,
          adjudicatorUserId: null,
          adjudicatorName: null,
          summaryJustification: '',
          decisions: {},
          createdAt: nowIso,
          resolvedAt: null
        };
        nextAdjudications = [...store.adjudications, openAdj];
      }

      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        annotations: nextAnnotations,
        reviewAssignments: nextAssignments,
        adjudications: nextAdjudications,
        auditEvents: appendAudit(store, {
          actor: reviewerName,
          eventType:
            savedRecord.status === 'submitted'
              ? 'E2_ANNOTATION_SUBMITTED_LOCKED'
              : 'E2_ANNOTATION_DRAFT_SAVED',
          entityType: 'annotation',
          entityId: savedRecord.id,
          summary: `${reviewerName} (${slot}) ${savedRecord.status === 'submitted' ? 'submitted & locked' : 'saved draft'} E2 annotation v${savedRecord.revision} for ${garmentId}.`
        })
      };
      await storage.writeStore(nextStore, ctx);

      res.json({
        ok: true,
        annotation: savedRecord,
        workspace: await buildWorkspacePayload(storage, caller, auth.now())
      });
    }
  );

  // --------------------------------------------------------------------------
  // Adjudication Sign-off (Strict 3-Person Separation of Duties — OD-04)
  // --------------------------------------------------------------------------
  router.post(
    '/garments/:garmentId/adjudication',
    requirePermission(auth, 'adjudication:resolve'),
    async (req, res) => {
      const parsed = submitAdjudicationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          errorCode: 'VALIDATION_ERROR',
          message: 'Invalid adjudication decision payload.',
          details: parsed.error.flatten()
        });
        return;
      }

      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      const subA = getLatestAnnotationForSlot(store.annotations, garmentId, 'reviewer-a', 'submitted');
      const subB = getLatestAnnotationForSlot(store.annotations, garmentId, 'reviewer-b', 'submitted');
      if (!subA || !subB) {
        res.status(409).json({
          ok: false,
          errorCode: 'DUAL_REVIEW_INCOMPLETE',
          message: 'Both Reviewer A and Reviewer B must submit locked annotations before adjudication.'
        });
        return;
      }

      const caller = req.auth!;
      const assignment = store.reviewAssignments.find(r => r.garmentId === garmentId);

      // Fail-closed SoD defense: Reviewer A and Reviewer B must be distinct identities
      if (subA.reviewerUserId && subB.reviewerUserId && subA.reviewerUserId === subB.reviewerUserId) {
        res.status(409).json({
          ok: false,
          errorCode: 'SOD_REVIEWER_CONFLICT',
          message: 'Cannot adjudicate a garment whose Reviewer A and Reviewer B submissions share a user ID.'
        });
        return;
      }

      // OD-04 Strict 3-Person Separation of Duties:
      // Adjudicator MUST NOT be Reviewer A OR Reviewer B on this garment.
      const participatingReviewerIds = new Set(
        [
          subA.reviewerUserId,
          subB.reviewerUserId,
          assignment?.reviewerA.reviewerUserId,
          assignment?.reviewerB.reviewerUserId
        ].filter((id): id is string => typeof id === 'string' && id.length > 0)
      );

      if (participatingReviewerIds.has(caller.user.id)) {
        await recordSecurityAudit(auth, {
          req,
          eventType: 'SOD_ADJUDICATION_BLOCKED',
          targetType: 'garment',
          targetId: garmentId,
          outcome: 'deny',
          summary: `Blocked 3-person SoD violation: ${caller.user.email} attempted to adjudicate ${garmentId} after participating as a reviewer.`
        });
        res.status(403).json({
          ok: false,
          errorCode: 'SOD_ADJUDICATION_BLOCKED',
          message:
            'Separation of duties (OD-04): an adjudicator cannot resolve a garment on which they participated as Reviewer A or Reviewer B.'
        });
        return;
      }

      const comparison = computeReviewComparison(subA, subB);
      const nowIso = new Date().toISOString();
      // Server-derived adjudicator attribution (never trust client adjudicatorName)
      const adjudicatorUserId = caller.user.id;
      const adjudicatorName = caller.user.displayName;
      const summaryJustification = sanitizeUntrustedText(parsed.data.summaryJustification, 1000);

      const normalizedDecisions: Partial<Record<AnnotationFieldKey, AdjudicatedFieldDecision>> = {};
      for (const field of ANNOTATION_TAXONOMY) {
        const dec = parsed.data.decisions[field.key];
        if (dec) {
          normalizedDecisions[field.key] = {
            fieldKey: field.key,
            finalValue: dec.finalValue === null ? null : sanitizeUntrustedText(dec.finalValue, 400),
            finalStatus: dec.finalStatus,
            resolutionSource: dec.resolutionSource,
            justification: sanitizeUntrustedText(dec.justification, 600)
          };
        }
      }

      const existingAdj = store.adjudications.find(adj => adj.garmentId === garmentId);
      const resolvedAdj: AdjudicationRecord = {
        id: existingAdj?.id ?? makeId('adj'),
        datasetId: store.dataset.id,
        garmentId,
        evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH',
        reviewerASubmissionId: subA.id,
        reviewerBSubmissionId: subB.id,
        status: 'resolved',
        disagreementCount: comparison.conflictCount + comparison.missingCount,
        adjudicatorUserId,
        adjudicatorName,
        summaryJustification,
        decisions: normalizedDecisions,
        createdAt: existingAdj?.createdAt ?? nowIso,
        resolvedAt: nowIso
      };

      const nextAdjudications = existingAdj
        ? store.adjudications.map(a => (a.garmentId === garmentId ? resolvedAdj : a))
        : [...store.adjudications, resolvedAdj];

      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        adjudications: nextAdjudications,
        auditEvents: appendAudit(store, {
          actor: adjudicatorName,
          eventType: 'E2_ADJUDICATION_RESOLVED',
          entityType: 'adjudication',
          entityId: resolvedAdj.id,
          summary: `Adjudicator "${adjudicatorName}" locked E2 consensus ground truth for ${garmentId} (preserving Reviewer A & B records).`
        })
      };
      await storage.writeStore(nextStore, ctx);

      await recordSecurityAudit(auth, {
        req,
        eventType: 'E2_ADJUDICATION_RESOLVED',
        targetType: 'adjudication',
        targetId: resolvedAdj.id,
        outcome: 'allow',
        summary: `Independent adjudicator ${caller.user.email} resolved ${garmentId} (A=${subA.reviewerUserId ?? 'legacy'}, B=${subB.reviewerUserId ?? 'legacy'}).`
      });

      res.json({
        ok: true,
        adjudication: resolvedAdj,
        workspace: await buildWorkspacePayload(storage, caller, auth.now())
      });
    }
  );

  // --------------------------------------------------------------------------
  // Graph Layout Persistence (STRICTLY SEPARATE from garment/dataset store)
  // --------------------------------------------------------------------------
  router.put('/graph-layout', requirePermission(auth, 'graph:layout:write_own'), async (req, res) => {
    const parsed = graphLayoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid graph layout payload.' });
      return;
    }

    const ctx = tenantCtxFromAuth(req.auth!);
    const current = await storage.readGraphLayout(ctx);
    const nextLayout: GraphLayoutState = {
      datasetId: current.datasetId,
      layoutVersion: current.layoutVersion + 1,
      activePreset: parsed.data.activePreset,
      nodePositions: parsed.data.nodePositions,
      viewport: parsed.data.viewport,
      updatedAt: new Date().toISOString()
    };
    await storage.writeGraphLayout(nextLayout, ctx);
    res.json({ ok: true, graphLayout: nextLayout });
  });

  // Semantic Graph Custom Edges
  router.post('/graph-edges', requirePermission(auth, 'graph:edges:write'), async (req, res) => {
    const parsed = createGraphEdgeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid graph edge request.' });
      return;
    }

    const validation = validateGraphConnection({
      sourceId: parsed.data.sourceNodeId,
      sourceKind: parsed.data.sourceKind as DatasetGraphNodeKind,
      targetId: parsed.data.targetNodeId,
      targetKind: parsed.data.targetKind as DatasetGraphNodeKind,
      targetMeta: { isAiReconstruction: parsed.data.targetIsAiReconstruction }
    });

    if (!validation.valid || !validation.edgeKind) {
      res.status(422).json({
        ok: false,
        errorCode: 'INVALID_SEMANTIC_EDGE',
        message: validation.rejectionReason ?? 'Relationship violates Dataset Atelier authority boundaries.'
      });
      return;
    }

    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const duplicate = store.customEdges.find(
      e =>
        e.sourceNodeId === parsed.data.sourceNodeId &&
        e.targetNodeId === parsed.data.targetNodeId &&
        e.kind === validation.edgeKind
    );
    if (duplicate) {
      res.json({
        ok: true,
        edge: duplicate,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;
    const edge: GraphCustomEdgeRecord = {
      id: makeId('edge'),
      datasetId: store.dataset.id,
      kind: validation.edgeKind,
      sourceNodeId: parsed.data.sourceNodeId,
      sourceKind: parsed.data.sourceKind as DatasetGraphNodeKind,
      targetNodeId: parsed.data.targetNodeId,
      targetKind: parsed.data.targetKind as DatasetGraphNodeKind,
      label: validation.label ?? validation.edgeKind,
      createdAt: nowIso
    };

    let nextGarments = store.garments;
    if (edge.kind === 'garment-belongs-to-collection') {
      const gId =
        edge.sourceKind === 'garment'
          ? edge.sourceNodeId.replace(/^garment:/, '')
          : edge.targetNodeId.replace(/^garment:/, '');
      const cId =
        edge.sourceKind === 'collection'
          ? edge.sourceNodeId.replace(/^collection:/, '')
          : edge.targetNodeId.replace(/^collection:/, '');
      if (store.collections.some(c => c.id === cId)) {
        nextGarments = store.garments.map(g => (g.id === gId ? { ...g, collectionId: cId } : g));
      }
    }

    const nextStore: DatasetAtelierStoreData = {
      ...store,
      garments: nextGarments,
      customEdges: [...store.customEdges, edge],
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'GRAPH_EDGE_CREATED',
        entityType: 'graph-edge',
        entityId: edge.id,
        summary: `Connected ${edge.sourceNodeId} → ${edge.targetNodeId} (${edge.label}).`
      })
    };
    await storage.writeStore(nextStore, ctx);
    res.status(201).json({
      ok: true,
      edge,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
    });
  });

  router.delete('/graph-edges/:edgeId', requirePermission(auth, 'graph:edges:write'), async (req, res) => {
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const { edgeId } = req.params;
    const existing = store.customEdges.find(e => e.id === edgeId);
    if (!existing) {
      res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Graph edge not found.' });
      return;
    }

    const actor = req.auth!.user.displayName;
    const nextStore: DatasetAtelierStoreData = {
      ...store,
      customEdges: store.customEdges.filter(e => e.id !== edgeId),
      auditEvents: appendAudit(store, {
        actor,
        eventType: 'GRAPH_EDGE_REMOVED',
        entityType: 'graph-edge',
        entityId: edgeId,
        summary: `Removed semantic edge ${existing.sourceNodeId} → ${existing.targetNodeId}.`
      })
    };
    await storage.writeStore(nextStore, ctx);
    res.json({ ok: true, workspace: await buildWorkspacePayload(storage, req.auth!, auth.now()) });
  });

  // --------------------------------------------------------------------------
  // Benchmark Laboratory — Garment-Level Partitions & Immutable Snapshots
  // --------------------------------------------------------------------------
  router.put(
    '/benchmark/partitions',
    requirePermission(auth, 'benchmark:partitions:write'),
    async (req, res) => {
      const parsed = updatePartitionsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid partition map.' });
        return;
      }

      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const validation = validateBenchmarkPartitions(
        store,
        parsed.data.partitions as Record<string, BenchmarkSplitName>
      );
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_PARTITION_REFERENCE',
          message: validation.errors.join(' ')
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const actor = req.auth!.user.displayName;
      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        benchmarkPartitions: parsed.data.partitions,
        auditEvents: appendAudit(store, {
          actor,
          eventType: 'BENCHMARK_PARTITIONS_UPDATED',
          entityType: 'dataset',
          entityId: store.dataset.id,
          summary: `Updated garment-level partitions (dev: ${validation.counts.development}, qual: ${validation.counts.qualification}, holdout: ${validation.counts.holdout}).`
        })
      };
      await storage.writeStore(nextStore, ctx);
      res.json({
        ok: true,
        validation,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
    }
  );

  router.post(
    '/benchmark/snapshots',
    requirePermission(auth, 'benchmark:snapshots:create'),
    async (req, res) => {
      const parsed = createSnapshotSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ ok: false, errorCode: 'VALIDATION_ERROR', message: 'Invalid snapshot request.' });
        return;
      }

      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const integrity = computeDatasetIntegrityReport(store);
      const partCheck = validateBenchmarkPartitions(store, store.benchmarkPartitions);
      const { manifestSha256 } = storage.buildExportManifest(store, ctx);
      const nowIso = new Date().toISOString();
      const actor = req.auth!.user.displayName;

      const snapshot: DatasetSnapshotRecord = {
        id: makeId('snap'),
        datasetId: store.dataset.id,
        datasetVersion: store.dataset.version,
        label: sanitizeUntrustedText(parsed.data.label, 120),
        createdAt: nowIso,
        createdBy: actor,
        totalGarments: integrity.activeGarments,
        eligibleGarments: integrity.garmentsEligibleForBenchmark,
        totalEvidenceImages: integrity.totalEvidenceImages,
        partitionSummary: partCheck.counts,
        manifestSha256,
        qualificationClaimed: false,
        notes: sanitizeUntrustedText(parsed.data.notes, 800)
      };

      const nextStore: DatasetAtelierStoreData = {
        ...store,
        dataset: { ...store.dataset, updatedAt: nowIso },
        snapshots: [snapshot, ...store.snapshots],
        auditEvents: appendAudit(store, {
          actor,
          eventType: 'DATASET_SNAPSHOT_CREATED',
          entityType: 'snapshot',
          entityId: snapshot.id,
          summary: `Captured dataset snapshot "${snapshot.label}" (SHA-256 ${manifestSha256.slice(0, 12)}…, eligible: ${snapshot.eligibleGarments}/${snapshot.totalGarments}).`
        })
      };
      await storage.writeStore(nextStore, ctx);
      res.status(201).json({
        ok: true,
        snapshot,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
    }
  );

  // --------------------------------------------------------------------------
  // Live Disk Integrity Verification & Export Manifest
  // --------------------------------------------------------------------------
  router.post('/integrity/verify', requirePermission(auth, 'integrity:verify'), async (req, res) => {
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    const { updatedStore, summary } = await storage.verifyBlobsOnDisk(store, ctx);
    const nowIso = new Date().toISOString();
    const actor = req.auth!.user.displayName;

    const nextStore: DatasetAtelierStoreData = {
      ...updatedStore,
      auditEvents: appendAudit(updatedStore, {
        actor,
        eventType: 'INTEGRITY_DISK_VERIFIED',
        entityType: 'dataset',
        entityId: store.dataset.id,
        summary: `Verified ${summary.checkedEvidenceCount} E1 file(s) and ${summary.checkedPatternCount} pattern file(s) on disk (${summary.missingEvidenceIds.length} missing, ${summary.mismatchedEvidenceIds.length} mismatched).`
      }),
      dataset: { ...updatedStore.dataset, updatedAt: nowIso }
    };
    await storage.writeStore(nextStore, ctx);

    res.json({
      ok: true,
      verificationSummary: summary,
      workspace: await buildWorkspacePayload(storage, req.auth!, auth.now(), true)
    });
  });

  router.get('/export', requirePermission(auth, 'dataset:export'), async (req, res) => {
    const ctx = tenantCtxFromAuth(req.auth!);
    const store = await storage.readStore(ctx);
    // Security & rights boundary: exclude unsubmitted drafts AND withdrawn/restricted garments from exports
    const allowedGarments = store.garments.filter(
      g =>
        g.lifecycleState !== 'withdrawn' &&
        g.rightsClearanceState !== 'withdrawn' &&
        g.rightsClearanceState !== 'restricted'
    );
    const allowedGarmentIds = new Set(allowedGarments.map(g => g.id));
    const exportStore: DatasetAtelierStoreData = {
      ...store,
      garments: allowedGarments,
      evidenceImages: store.evidenceImages.filter(
        e =>
          allowedGarmentIds.has(e.garmentId) &&
          e.rightsDeclaration !== 'withdrawn' &&
          e.rightsDeclaration !== 'restricted'
      ),
      technicalPatterns: store.technicalPatterns.filter(p => allowedGarmentIds.has(p.garmentId)),
      annotations: store.annotations.filter(
        a => allowedGarmentIds.has(a.garmentId) && a.status === 'submitted'
      ),
      adjudications: store.adjudications.filter(adj => allowedGarmentIds.has(adj.garmentId)),
      reviewAssignments: store.reviewAssignments.filter(ra => allowedGarmentIds.has(ra.garmentId))
    };

    const { manifest, manifestSha256 } = storage.buildExportManifest(exportStore, ctx);

    await recordSecurityAudit(auth, {
      req,
      eventType: 'DATASET_EXPORT_DOWNLOADED',
      targetType: 'dataset',
      targetId: store.dataset.id,
      outcome: 'allow',
      summary: `Exported dataset manifest (${allowedGarments.length}/${store.garments.length} garments, SHA-256 ${manifestSha256.slice(0, 12)}…).`
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="pgq-001-manifest-${manifestSha256.slice(0, 10)}.json"`
    );
    res.json(manifest);
  });

  // --------------------------------------------------------------------------
  // Optional AI Assistance (Strictly Non-Authoritative, Never Mutates E2/E3)
  // --------------------------------------------------------------------------
  router.post(
    '/garments/:garmentId/ai-suggestions',
    requirePermission(auth, 'ai_suggestion:generate'),
    async (req, res) => {
      const ctx = tenantCtxFromAuth(req.auth!);
      const store = await storage.readStore(ctx);
      const { garmentId } = req.params;
      const garment = store.garments.find(g => g.id === garmentId);
      if (!garment) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Garment not found.' });
        return;
      }

      const summary = summarizeGarmentEvidence(garment, store);
      const garmentImgs = store.evidenceImages.filter(i => i.garmentId === garmentId);
      const duplicateWarnings = garmentImgs
        .flatMap(i => i.qualityWarnings)
        .filter(w => /duplicate|low resolution/i.test(w));

      const visibleDetailHints: string[] = [];
      if (garmentImgs.length === 0) {
        visibleDetailHints.push('Upload Front, Back, and Detail workshop photographs before starting independent review.');
      } else {
        if (summary.missingRequiredViews.length > 0) {
          visibleDetailHints.push(
            `Missing required benchmark angles: ${summary.missingRequiredViews.join(', ')}.`
          );
        }
        if (!garmentImgs.some(i => i.viewType === 'construction-detail')) {
          visibleDetailHints.push(
            'Optional: add a Construction Detail photo (seams, closure, or hem finish) to lower reviewer disagreement.'
          );
        }
        if (summary.patternCount === 0) {
          visibleDetailHints.push(
            'Optional E3: register the original workshop production pattern in Technical Pattern Vault if available.'
          );
        }
      }

      const nowIso = new Date().toISOString();
      const actor = req.auth!.user.displayName;
      const suggestion: AiSuggestionRecord = {
        id: makeId('aisug'),
        datasetId: store.dataset.id,
        garmentId,
        authority: 'AI_SUGGESTION_NON_AUTHORITATIVE',
        sourceType: 'deterministic-health-heuristic',
        modelId: null,
        createdAt: nowIso,
        summary:
          summary.missingRequiredViews.length === 0
            ? `Required E1 angles (${REQUIRED_EVIDENCE_VIEWS.join(', ')}) are present for ${garment.id}. Proceed with independent human review.`
            : `${garment.id} needs ${summary.missingRequiredViews.join(', ')} photograph(s) to complete E1 required views.`,
        suggestedCategory: garment.category as GarmentDatasetCategory,
        suggestedSubtype: garment.subtype,
        missingViews: summary.missingRequiredViews,
        duplicateWarnings,
        visibleDetailHints,
        disclaimer:
          'Non-authoritative Dataset Health Assistant guidance only. Never modifies E1 evidence, E2 human ground truth, or E3 pattern authority.'
      };

      const nextStore: DatasetAtelierStoreData = {
        ...store,
        aiSuggestions: [
          suggestion,
          ...store.aiSuggestions.filter(s => s.garmentId !== garmentId)
        ],
        auditEvents: appendAudit(store, {
          actor: `Dataset Health Assistant (requested by ${actor})`,
          eventType: 'NON_AUTHORITATIVE_SUGGESTION_RECORDED',
          entityType: 'garment',
          entityId: garmentId,
          summary: `Generated non-authoritative completeness guidance for ${garmentId}.`
        })
      };
      await storage.writeStore(nextStore, ctx);

      res.status(201).json({
        ok: true,
        suggestion,
        workspace: await buildWorkspacePayload(storage, req.auth!, auth.now())
      });
    }
  );

  // Catch-all 404 inside /api/v1/dataset-atelier
  router.use((_req, res) => {
    res.status(404).json({
      ok: false,
      requestId: generateRequestId(),
      errorCode: 'NOT_FOUND',
      message: 'Dataset Atelier API endpoint not found.'
    });
  });

  return router;
}
