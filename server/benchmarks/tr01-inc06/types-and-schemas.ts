/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { z } from 'zod';
import {
  GarmentVisionAnalysis,
  PROMPT_VERSION_VISION,
  SERVER_VISION_GOVERNANCE_INVARIANTS,
  VISION_SCHEMA_VERSION,
  VISION_VIEW_REFS
} from '../../schemas/vision-schemas';

export const INC06_BENCHMARK_ID = 'patroner-tr01-inc06-fashion-quality' as const;
export const INC06_MANIFEST_VERSION = 'tr01-inc06-v1' as const;
export const INC06_PARENT_FRAMEWORK_VERSION = 'tr01-inc05-v1' as const;

export const INC06_BENCHMARK_CATEGORIES = [
  'dresses',
  'skirts',
  'trousers',
  'jackets',
  'coats',
  'shirts_and_blouses',
  'knitwear_and_other'
] as const;

export type Inc06BenchmarkCategory = (typeof INC06_BENCHMARK_CATEGORIES)[number];

/**
 * Proposed collection targets from TR-01-INC-06 Phase B (not mandatory ground-truth quotas).
 */
export const INC06_TARGET_CATEGORY_DISTRIBUTION: Readonly<Record<Inc06BenchmarkCategory, number>> =
  Object.freeze({
    dresses: 12,
    skirts: 10,
    trousers: 10,
    jackets: 10,
    coats: 8,
    shirts_and_blouses: 10,
    knitwear_and_other: 10
  });

export const INC06_ANNOTATION_EPISTEMIC_STATUSES = [
  'observed',
  'inferred',
  'unknown',
  'not_visible',
  'not_applicable'
] as const;

export type AnnotationEpistemicStatus = (typeof INC06_ANNOTATION_EPISTEMIC_STATUSES)[number];

export const INC06_DATASET_PARTITIONS = ['development', 'validation', 'held_out'] as const;
export type DatasetPartition = (typeof INC06_DATASET_PARTITIONS)[number];

export const INC06_HUMAN_REVIEW_MODES = ['dual_reviewed', 'adjudicated', 'single_review'] as const;
export type HumanReviewMode = (typeof INC06_HUMAN_REVIEW_MODES)[number];

export const INC06_HALLUCINATION_SEVERITIES = ['S0', 'S1', 'S2', 'S3', 'S4'] as const;
export type HallucinationSeverity = (typeof INC06_HALLUCINATION_SEVERITIES)[number];

export const HALLUCINATION_SEVERITY_WEIGHTS: Readonly<Record<HallucinationSeverity, number>> =
  Object.freeze({
    S0: 0,
    S1: 1,
    S2: 3,
    S3: 6,
    S4: 10
  });

export const INC06_EXECUTION_STATUSES = [
  'not_started',
  'not_executed',
  'blocked',
  'in_progress',
  'completed'
] as const;

export type Inc06ExecutionStatus = (typeof INC06_EXECUTION_STATUSES)[number];

export const INC06_ACCEPTED_IMAGE_FORMATS = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type Inc06AcceptedImageFormat = (typeof INC06_ACCEPTED_IMAGE_FORMATS)[number];

/**
 * Proposed research thresholds for project-owner consideration (NOT approved certification requirements).
 */
export const INC06_PROPOSED_RESEARCH_THRESHOLDS = Object.freeze({
  garmentCategoryAccuracyMin: 0.9,
  majorConstructionF1Min: 0.8,
  closureIdentificationF1Min: 0.85,
  unsupportedAssertionRateMax: 0.05,
  s3AndS4UnsupportedClaimsMax: 0,
  schemaValidityRateMin: 0.99,
  unknownHandlingAbstentionMin: 0.9,
  minimumHeldOutSampleForQualification: 36,
  minimumTotalDatasetForQualification: 60,
  isCertificationRequirement: false as const
});

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const OPAQUE_REVIEWER_ID_RE = /^rev_[a-z0-9_-]{3,24}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z)?$/;

/**
 * Schema for each genuine, authorized garment photograph ingested into INC-06.
 * Enforces explicit permission/licensing basis, original SHA-256 hash, image dimensions,
 * format bounds, garment grouping for anti-leakage, and PII minimization checks.
 */
export const BenchmarkImageProvenanceRecordSchema = z
  .object({
    imageId: z.string().trim().regex(/^[a-z0-9_-]{4,64}$/),
    garmentGroupId: z.string().trim().regex(/^[a-z0-9_-]{3,64}$/),
    relativePath: z.string().trim().min(1).max(260),
    source: z.string().trim().min(3).max(240),
    acquisitionMethod: z.enum([
      'direct_studio_photography',
      'explicit_owner_grant',
      'public_domain_archive',
      'open_license_verified'
    ]),
    licenseOrPermissionBasis: z.string().trim().min(4).max(240),
    acquisitionDate: z.string().trim().regex(ISO_DATE_RE),
    originalSha256: z.string().trim().regex(SHA256_HEX_RE),
    widthPx: z.number().int().min(64).max(4096),
    heightPx: z.number().int().min(64).max(4096),
    sizeBytes: z.number().int().min(100).max(8 * 1024 * 1024),
    format: z.enum(INC06_ACCEPTED_IMAGE_FORMATS),
    preprocessingApplied: z.array(z.string().trim().min(1).max(160)).max(12),
    viewTypes: z.array(z.enum(VISION_VIEW_REFS)).min(1).max(4),
    targetCategoryBucket: z.enum(INC06_BENCHMARK_CATEGORIES),
    piiMinimizedVerified: z.literal(true),
    containsIdentifiableFace: z.literal(false),
    partition: z.enum(INC06_DATASET_PARTITIONS).nullable()
  })
  .strict()
  .refine(r => r.widthPx * r.heightPx <= 16_000_000, {
    message: 'Image exceeds 16 MP limit (widthPx * heightPx > 16,000,000).'
  });

export type BenchmarkImageProvenanceRecord = z.infer<typeof BenchmarkImageProvenanceRecordSchema>;

export const AnnotatedAttributeSchema = z
  .object({
    attributeKey: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(200).nullable(),
    epistemicStatus: z.enum(INC06_ANNOTATION_EPISTEMIC_STATUSES),
    evidenceNote: z.string().trim().max(320).optional()
  })
  .strict()
  .refine(
    attr =>
      attr.epistemicStatus === 'unknown' ||
      attr.epistemicStatus === 'not_visible' ||
      attr.epistemicStatus === 'not_applicable' ||
      (attr.value !== null && attr.value.length > 0),
    {
      message: 'Observed or inferred attributes must include a non-empty value.'
    }
  );

export type AnnotatedAttribute = z.infer<typeof AnnotatedAttributeSchema>;

export const ReviewerSnapshotSchema = z
  .object({
    reviewerId: z
      .string()
      .trim()
      .regex(
        OPAQUE_REVIEWER_ID_RE,
        'Reviewer ID must be an opaque controlled token (e.g. rev_001) with zero personal data.'
      ),
    authorType: z.literal('human'),
    annotatedAt: z.string().trim().regex(ISO_DATE_RE),
    garmentIdentity: z
      .object({
        primaryCategory: z.enum(INC06_BENCHMARK_CATEGORIES),
        subtype: z.string().trim().min(1).max(120),
        visibleComponentCount: z.number().int().min(1).max(10).nullable()
      })
      .strict(),
    silhouette: z
      .object({
        overallSilhouette: z.string().trim().min(1).max(100),
        fitAppearance: AnnotatedAttributeSchema,
        lengthCategory: AnnotatedAttributeSchema,
        shapeAndVolume: AnnotatedAttributeSchema
      })
      .strict(),
    construction: z
      .object({
        visibleSeams: z.array(AnnotatedAttributeSchema).max(20),
        darts: z.array(AnnotatedAttributeSchema).max(10),
        pleats: z.array(AnnotatedAttributeSchema).max(10),
        panels: z.array(AnnotatedAttributeSchema).max(10),
        pockets: z.array(AnnotatedAttributeSchema).max(10),
        collars: z.array(AnnotatedAttributeSchema).max(8),
        cuffs: z.array(AnnotatedAttributeSchema).max(8),
        sleeves: z.array(AnnotatedAttributeSchema).max(8),
        hems: z.array(AnnotatedAttributeSchema).max(8),
        otherVisibleFeatures: z.array(AnnotatedAttributeSchema).max(12)
      })
      .strict(),
    closures: z.array(AnnotatedAttributeSchema).min(1).max(12),
    materialAppearance: z
      .object({
        visibleSurfaceTexture: AnnotatedAttributeSchema,
        apparentWeightOrDrape: AnnotatedAttributeSchema,
        knitOrWovenAppearance: AnnotatedAttributeSchema,
        surfaceFinish: AnnotatedAttributeSchema,
        exactFiberCompositionClaimed: z.literal(false)
      })
      .strict(),
    designDetails: z.array(AnnotatedAttributeSchema).max(20),
    ambiguityTags: z.array(z.string().trim().min(1).max(100)).max(12)
  })
  .strict();

export type ReviewerSnapshot = z.infer<typeof ReviewerSnapshotSchema>;

export const ReviewerDisagreementRecordSchema = z
  .object({
    disagreementId: z.string().trim().min(2).max(64),
    fieldPath: z.string().trim().min(1).max(120),
    reviewerValues: z.record(
      z.string().regex(OPAQUE_REVIEWER_ID_RE),
      z.object({
        value: z.string().nullable(),
        epistemicStatus: z.enum(INC06_ANNOTATION_EPISTEMIC_STATUSES)
      })
    ),
    adjudicatedBy: z.string().trim().regex(OPAQUE_REVIEWER_ID_RE).nullable(),
    adjudicatedAt: z.string().trim().regex(ISO_DATE_RE).nullable(),
    adjudicatedValue: z.string().nullable(),
    adjudicatedEpistemicStatus: z.enum(INC06_ANNOTATION_EPISTEMIC_STATUSES).nullable(),
    adjudicationRationale: z.string().trim().max(400).nullable()
  })
  .strict();

export type ReviewerDisagreementRecord = z.infer<typeof ReviewerDisagreementRecordSchema>;

/**
 * Canonical Human-Reviewed Ground Truth Record per image (Phase C).
 * - Enforces human-only authorship (rejects AI-generated ground truth).
 * - Preserves original reviewer snapshots and disagreement records without silent overwrite.
 * - Requires explicit reviewMode disclosure (`dual_reviewed`, `adjudicated`, or `single_review`).
 */
export const HumanAnnotationRecordSchema = z
  .object({
    annotationId: z.string().trim().min(4).max(64),
    imageId: z.string().trim().regex(/^[a-z0-9_-]{4,64}$/),
    benchmarkVersion: z.literal(INC06_MANIFEST_VERSION),
    reviewStatus: z.enum(['reviewed', 'pending_adjudication']),
    reviewMode: z.enum(INC06_HUMAN_REVIEW_MODES),
    singleReviewLimitationDisclosed: z.boolean(),
    importedOnlyMarker: z.literal(false),
    originalReviewerRecords: z.array(ReviewerSnapshotSchema).min(1).max(5),
    disagreements: z.array(ReviewerDisagreementRecordSchema).max(50),
    consensus: ReviewerSnapshotSchema
  })
  .strict()
  .superRefine((rec, ctx) => {
    const reviewerIds = new Set(rec.originalReviewerRecords.map(r => r.reviewerId));
    if (reviewerIds.size !== rec.originalReviewerRecords.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['originalReviewerRecords'],
        message: 'Independent reviewer records must use distinct controlled reviewer identifiers.'
      });
    }
    if (rec.reviewMode === 'single_review') {
      if (!rec.singleReviewLimitationDisclosed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['singleReviewLimitationDisclosed'],
          message: 'Single-reviewer records must explicitly disclose singleReviewLimitationDisclosed: true.'
        });
      }
    } else if (rec.originalReviewerRecords.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['originalReviewerRecords'],
        message: `Review mode "${rec.reviewMode}" requires at least 2 independent human reviewers.`
      });
    }
    if (rec.reviewStatus === 'reviewed' && rec.disagreements.some(d => d.adjudicatedBy === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['disagreements'],
        message: 'Cannot mark record as reviewed while material disagreements lack adjudication.'
      });
    }
  });

export type HumanAnnotationRecord = z.infer<typeof HumanAnnotationRecordSchema>;

export const DatasetIntegrityManifestSchema = z
  .object({
    manifestVersion: z.literal(INC06_MANIFEST_VERSION),
    benchmarkId: z.literal(INC06_BENCHMARK_ID),
    parentFrameworkVersion: z.literal(INC06_PARENT_FRAMEWORK_VERSION),
    createdAt: z.string().trim().regex(ISO_DATE_RE),
    recoveredFromLq01: z.literal(false),
    integrityStatus: z.enum([
      'EMPTY_AWAITING_AUTHORIZED_INTAKE',
      'PARTIAL_INTAKE_IN_PROGRESS',
      'VERIFIED_COMPLETE'
    ]),
    totalImages: z.number().int().min(0),
    images: z.array(BenchmarkImageProvenanceRecordSchema)
  })
  .strict()
  .refine(m => m.totalImages === m.images.length, {
    message: 'totalImages must equal images.length.'
  });

export type DatasetIntegrityManifest = z.infer<typeof DatasetIntegrityManifestSchema>;

export interface ModelImageEvaluationRecord {
  readonly datasetVersion: typeof INC06_MANIFEST_VERSION;
  readonly imageId: string;
  readonly modelId: string;
  readonly promptVersion: string;
  readonly schemaVersion: typeof VISION_SCHEMA_VERSION;
  readonly requestId: string | null;
  readonly timestamp: string;
  readonly latencyMs: number | null;
  readonly httpStatus: number | null;
  readonly providerErrorClassification: string | null;
  readonly schemaValidationPassed: boolean;
  readonly canonicalResult: GarmentVisionAnalysis | null;
  readonly humanComparisonStatus: 'EVALUATED' | 'NOT_EXECUTED' | 'BLOCKED' | 'FAILED_REQUEST';
}

export interface Inc06GovernanceSnapshot {
  readonly M00: 'NOT ACCEPTED';
  readonly GateAuth2: 'CLOSED';
  readonly GateAuth3: 'CLOSED';
  readonly GateAuth4: 'CLOSED';
  readonly Dec13Stage2: 'CLOSED';
  readonly P1_3: 'NOT AUTHORIZED';
  readonly M02: 'BLOCKED ON GATE AUTH-2';
  readonly AC09: 'PENDING';
  readonly isProductionReady: false;
  readonly isCertified: false;
  readonly externalCadInteroperabilityVerified: false;
  readonly cutOffsetSynthesizedInTs: false;
  readonly payloadV2AndV3: 'FROZEN';
  readonly threeIndependentHistoryStacks: 'PRESERVED';
  readonly opp2a: 'INDEPENDENT AND UNTOUCHED';
  readonly wpD: 'NOT AUTHORIZED, NOT PREPARED, NOT STARTED';
  readonly M04a: 'ACCEPTED';
  readonly M04b: 'BLOCKED';
  readonly visionGovernanceConstants: typeof SERVER_VISION_GOVERNANCE_INVARIANTS;
  readonly visionPromptVersion: typeof PROMPT_VERSION_VISION;
  readonly visionSchemaVersion: typeof VISION_SCHEMA_VERSION;
}

export const INC06_IMMUTABLE_GOVERNANCE: Inc06GovernanceSnapshot = Object.freeze({
  M00: 'NOT ACCEPTED',
  GateAuth2: 'CLOSED',
  GateAuth3: 'CLOSED',
  GateAuth4: 'CLOSED',
  Dec13Stage2: 'CLOSED',
  P1_3: 'NOT AUTHORIZED',
  M02: 'BLOCKED ON GATE AUTH-2',
  AC09: 'PENDING',
  isProductionReady: false,
  isCertified: false,
  externalCadInteroperabilityVerified: false,
  cutOffsetSynthesizedInTs: false,
  payloadV2AndV3: 'FROZEN',
  threeIndependentHistoryStacks: 'PRESERVED',
  opp2a: 'INDEPENDENT AND UNTOUCHED',
  wpD: 'NOT AUTHORIZED, NOT PREPARED, NOT STARTED',
  M04a: 'ACCEPTED',
  M04b: 'BLOCKED',
  visionGovernanceConstants: SERVER_VISION_GOVERNANCE_INVARIANTS,
  visionPromptVersion: PROMPT_VERSION_VISION,
  visionSchemaVersion: VISION_SCHEMA_VERSION
});
