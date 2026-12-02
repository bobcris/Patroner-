/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AdjudicationRecord,
  AnnotationFieldDefinition,
  AnnotationFieldKey,
  AnnotationFieldObservation,
  AnnotationRecord,
  BenchmarkSplitName,
  CategoryCollectionTarget,
  CollectionRecord,
  DatasetAtelierStoreData,
  DatasetGraphEdgeKind,
  DatasetGraphNodeKind,
  DatasetIntegrityIssue,
  DatasetIntegrityReport,
  EvidenceImageRecord,
  EvidenceViewType,
  FieldComparisonResult,
  GarmentDatasetCategory,
  GarmentRecord,
  GraphLayoutPreset,
  TechnicalPatternAuthorityLevel,
  TechnicalPatternClassification,
  TechnicalPatternFormat,
  TechnicalPatternRecord
} from './types';

/**
 * PGQ-001 Operational Collection Targets (Part XXII).
 * These are operational targets, NEVER fabricated existing records.
 */
export const PGQ_001_CATEGORY_TARGETS: readonly CategoryCollectionTarget[] = Object.freeze([
  { category: 'dresses', label: 'Dresses', shortLabel: 'Dresses', code: 'DR', targetCount: 12 },
  { category: 'skirts', label: 'Skirts', shortLabel: 'Skirts', code: 'SK', targetCount: 10 },
  { category: 'trousers', label: 'Trousers', shortLabel: 'Trousers', code: 'TR', targetCount: 10 },
  { category: 'jackets', label: 'Jackets', shortLabel: 'Jackets', code: 'JK', targetCount: 10 },
  { category: 'coats', label: 'Coats', shortLabel: 'Coats', code: 'CT', targetCount: 8 },
  {
    category: 'shirts-blouses',
    label: 'Shirts / Blouses',
    shortLabel: 'Shirts',
    code: 'SH',
    targetCount: 10
  },
  {
    category: 'knitwear-other',
    label: 'Knitwear / Other',
    shortLabel: 'Knitwear',
    code: 'KN',
    targetCount: 10
  }
]);

export const PGQ_001_TARGET_TOTAL_GARMENTS = 70;
export const PGQ_001_TARGET_MIN_PHOTOS_PER_GARMENT = 3;
export const PGQ_001_TARGET_MAX_PHOTOS_PER_GARMENT = 5;

export const REQUIRED_EVIDENCE_VIEWS: readonly EvidenceViewType[] = Object.freeze([
  'front',
  'back',
  'detail'
]);

export const ALL_EVIDENCE_VIEWS: readonly {
  readonly id: EvidenceViewType;
  readonly label: string;
  readonly required: boolean;
}[] = Object.freeze([
  { id: 'front', label: 'Front', required: true },
  { id: 'back', label: 'Back', required: true },
  { id: 'left-side', label: 'Left Side', required: false },
  { id: 'right-side', label: 'Right Side', required: false },
  { id: 'detail', label: 'Detail', required: true },
  { id: 'label', label: 'Label', required: false },
  { id: 'construction-detail', label: 'Construction Detail', required: false },
  { id: 'other', label: 'Other', required: false }
]);

export const ANNOTATION_TAXONOMY: readonly AnnotationFieldDefinition[] = Object.freeze([
  {
    key: 'garmentCategory',
    label: 'Garment Category',
    group: 'identity',
    required: true,
    hint: 'Primary physical garment category visible in evidence.',
    suggestedValues: ['Dress', 'Skirt', 'Trousers', 'Jacket', 'Coat', 'Shirt / Blouse', 'Knitwear']
  },
  {
    key: 'subtype',
    label: 'Subtype',
    group: 'identity',
    required: true,
    hint: 'Specific garment subtype (e.g., Wrap Midi Dress, Single-Breasted Blazer).'
  },
  {
    key: 'silhouette',
    label: 'Silhouette',
    group: 'form',
    required: true,
    hint: 'Overall structural silhouette observed across views.',
    suggestedValues: ['A-line', 'Straight', 'Pencil', 'Tailored', 'Flared', 'Relaxed', 'Wrap', 'Boxy']
  },
  {
    key: 'length',
    label: 'Length',
    group: 'form',
    required: true,
    hint: 'Observed garment length relative to proportion.',
    suggestedValues: ['Cropped', 'Waist', 'Hip', 'Mini', 'Knee', 'Midi', 'Maxi', 'Full-length']
  },
  {
    key: 'volume',
    label: 'Volume',
    group: 'form',
    required: false,
    hint: 'Apparent visual volume / ease.',
    suggestedValues: ['Close-fitting', 'Structured', 'Moderate ease', 'Relaxed', 'Voluminous']
  },
  {
    key: 'sleeveType',
    label: 'Sleeve Type',
    group: 'components',
    required: true,
    hint: 'Sleeve attachment or sleeveless construction.',
    suggestedValues: ['Sleeveless', 'Set-in', 'Raglan', 'Drop-shoulder', 'Dolman', 'Cap', 'Not applicable']
  },
  {
    key: 'neckline',
    label: 'Neckline',
    group: 'components',
    required: true,
    hint: 'Front neckline contour.',
    suggestedValues: ['Crew / Jewel', 'V-neck', 'Square', 'Boat', 'Scoop', 'Sweetheart', 'Not applicable']
  },
  {
    key: 'collar',
    label: 'Collar',
    group: 'components',
    required: false,
    hint: 'Collar type if present.',
    suggestedValues: ['None', 'Notched lapel', 'Peak lapel', 'Shirt collar', 'Mandarin / Stand', 'Shawl']
  },
  {
    key: 'cuff',
    label: 'Cuff',
    group: 'components',
    required: false,
    hint: 'Sleeve cuff finish.',
    suggestedValues: ['Plain hem', 'Buttoned cuff', 'Ribbed cuff', 'Turn-back cuff', 'Not applicable']
  },
  {
    key: 'hem',
    label: 'Hem',
    group: 'components',
    required: true,
    hint: 'Lower edge hem profile and visible finish.',
    suggestedValues: ['Straight blind hem', 'Topstitched hem', 'Rolled hem', 'Ribbed hem', 'Curved / Shirttail']
  },
  {
    key: 'closure',
    label: 'Closure',
    group: 'components',
    required: true,
    hint: 'Visible fastening mechanism.',
    suggestedValues: ['Concealed back zip', 'Exposed zip', 'Button placket', 'Double-breasted buttons', 'Wrap tie', 'Pull-on / Elastic']
  },
  {
    key: 'pockets',
    label: 'Pockets',
    group: 'components',
    required: false,
    hint: 'Visible pocket styles and placements.',
    suggestedValues: ['None visible', 'Side-seam', 'Welt', 'Patch', 'Flap', 'Slant / Chino']
  },
  {
    key: 'darts',
    label: 'Darts',
    group: 'construction',
    required: false,
    hint: 'Visible bust, waist, shoulder, or elbow darts.'
  },
  {
    key: 'pleats',
    label: 'Pleats',
    group: 'construction',
    required: false,
    hint: 'Visible knife, box, inverted, or waist pleats.'
  },
  {
    key: 'panels',
    label: 'Panels',
    group: 'construction',
    required: false,
    hint: 'Visible princess panels, yokes, gores, or segmented construction.'
  },
  {
    key: 'seams',
    label: 'Seams',
    group: 'construction',
    required: false,
    hint: 'Observed seam lines, topstitching, or flat-felled finishes.'
  },
  {
    key: 'visibleConstructionDetails',
    label: 'Visible Construction Details',
    group: 'construction',
    required: true,
    hint: 'Waistbands, vents, facings, belt loops, linings, or reinforcement details visible in photos.'
  },
  {
    key: 'materialAppearance',
    label: 'Material Appearance (Visual Only)',
    group: 'material',
    required: true,
    hint: 'Describe visual hand/drape/luster only — NEVER claim exact fiber composition from photos.',
    suggestedValues: ['Matte mid-weight woven', 'Crisp structured woven', 'Fluid drapey woven', 'Fine-gauge knit', 'Chunky textured knit', 'Heavy melton / wool-like appearance']
  },
  {
    key: 'surfaceTexture',
    label: 'Surface Texture',
    group: 'material',
    required: false,
    hint: 'Visible weave, twill, rib, boucle, or brushed surface cues.'
  },
  {
    key: 'designDetails',
    label: 'Design Details',
    group: 'material',
    required: false,
    hint: 'Hardware, piping, trims, contrast stitching, or decorative focal details.'
  }
]);

export function createEmptyObservation(): AnnotationFieldObservation {
  return {
    value: null,
    status: 'unknown',
    confidence: null,
    evidenceIds: [],
    note: ''
  };
}

export function createEmptyObservationMap(): Record<AnnotationFieldKey, AnnotationFieldObservation> {
  const map = {} as Record<AnnotationFieldKey, AnnotationFieldObservation>;
  for (const field of ANNOTATION_TAXONOMY) {
    map[field.key] = createEmptyObservation();
  }
  return map;
}

export function getCategoryTarget(category: GarmentDatasetCategory): CategoryCollectionTarget {
  return (
    PGQ_001_CATEGORY_TARGETS.find(c => c.category === category) ??
    PGQ_001_CATEGORY_TARGETS[PGQ_001_CATEGORY_TARGETS.length - 1]
  );
}

/**
 * Generates deterministic, non-colliding garment IDs such as `PGQ-001-DR-001`.
 */
export function generateNextGarmentId(
  datasetId: string,
  category: GarmentDatasetCategory,
  existingGarments: readonly GarmentRecord[]
): string {
  const { code } = getCategoryTarget(category);
  const prefix = `${datasetId}-${code}-`;
  let maxSeq = 0;
  for (const g of existingGarments) {
    if (g.id.startsWith(prefix)) {
      const parsed = Number.parseInt(g.id.slice(prefix.length), 10);
      if (Number.isInteger(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Enforces mandatory Technical Pattern Vault classification -> authority mapping.
 * AI-generated reconstructions can NEVER silently become E3 ground truth.
 */
export function resolvePatternAuthority(classification: TechnicalPatternClassification): {
  readonly authorityLevel: TechnicalPatternAuthorityLevel;
  readonly isE3GroundTruth: boolean;
} {
  switch (classification) {
    case 'original-approved-production':
      return { authorityLevel: 'E3_ORIGINAL_APPROVED', isE3GroundTruth: true };
    case 'original-approval-not-established':
      return { authorityLevel: 'E3_UNVERIFIED_ORIGINAL', isE3GroundTruth: false };
    case 'technical-reference':
      return { authorityLevel: 'TECHNICAL_REFERENCE', isE3GroundTruth: false };
    case 'ai-generated-reconstruction':
      return { authorityLevel: 'AI_RECONSTRUCTION_NON_GROUND_TRUTH', isE3GroundTruth: false };
    case 'other-derived':
      return { authorityLevel: 'DERIVED_NON_GROUND_TRUTH', isE3GroundTruth: false };
  }
}

export function isNativePatternPreviewSupported(format: TechnicalPatternFormat): boolean {
  return format === 'raster-png' || format === 'raster-jpg' || format === 'raster-webp';
}

// ============================================================================
// Graph Connection Semantic Validator
// ============================================================================

export interface GraphConnectionValidationResult {
  readonly valid: boolean;
  readonly edgeKind?: DatasetGraphEdgeKind;
  readonly label?: string;
  readonly rejectionReason?: string;
}

export function validateGraphConnection(params: {
  readonly sourceId: string;
  readonly sourceKind: DatasetGraphNodeKind;
  readonly targetId: string;
  readonly targetKind: DatasetGraphNodeKind;
  readonly sourceMeta?: {
    readonly isAiReconstruction?: boolean;
    readonly isAiSuggestion?: boolean;
    readonly dualReviewComplete?: boolean;
  };
  readonly targetMeta?: {
    readonly isAiReconstruction?: boolean;
    readonly isAiSuggestion?: boolean;
    readonly dualReviewComplete?: boolean;
  };
}): GraphConnectionValidationResult {
  const { sourceId, sourceKind, targetId, targetKind, sourceMeta, targetMeta } = params;

  if (sourceId === targetId) {
    return { valid: false, rejectionReason: 'Cannot connect a node to itself.' };
  }

  // Explicit forbidden authority-boundary crossings
  if (sourceKind === 'evidence-image' && targetKind === 'technical-pattern') {
    return {
      valid: false,
      rejectionReason:
        'An image cannot be linked directly as a technical pattern; E1 visual evidence and E3 pattern truth remain distinct.'
    };
  }
  if (sourceKind === 'reviewer' && targetKind === 'adjudication') {
    return {
      valid: false,
      rejectionReason:
        'A reviewer cannot be linked directly as an adjudicator; adjudication requires two independently submitted reviews.'
    };
  }
  if (sourceMeta?.isAiSuggestion && targetKind === 'annotation') {
    return {
      valid: false,
      rejectionReason:
        'AI output cannot be linked as a human-authored E2 annotation.'
    };
  }
  if (sourceKind === 'garment' && targetKind === 'technical-pattern') {
    if (targetMeta?.isAiReconstruction) {
      return {
        valid: true,
        edgeKind: 'garment-has-ai-reconstruction',
        label: 'AI Reconstruction (Non-E3)'
      };
    }
    return {
      valid: true,
      edgeKind: 'garment-has-original-pattern',
      label: 'Original Pattern Ref'
    };
  }

  // Valid canonical semantic pairs
  if (sourceKind === 'dataset' && targetKind === 'garment') {
    return { valid: true, edgeKind: 'dataset-contains-garment', label: 'Contains Garment' };
  }
  if (sourceKind === 'garment' && targetKind === 'collection') {
    return { valid: true, edgeKind: 'garment-belongs-to-collection', label: 'In Collection' };
  }
  if (sourceKind === 'collection' && targetKind === 'garment') {
    return { valid: true, edgeKind: 'garment-belongs-to-collection', label: 'Contains Garment' };
  }
  if (sourceKind === 'garment' && targetKind === 'evidence-image') {
    return { valid: true, edgeKind: 'garment-has-evidence', label: 'E1 Visual Evidence' };
  }
  if (sourceKind === 'garment' && targetKind === 'annotation') {
    return { valid: true, edgeKind: 'garment-has-annotation', label: 'E2 Human Annotation' };
  }
  if (sourceKind === 'annotation' && targetKind === 'reviewer') {
    return { valid: true, edgeKind: 'annotation-authored-by-reviewer', label: 'Authored By' };
  }
  if (sourceKind === 'annotation' && targetKind === 'adjudication') {
    return { valid: true, edgeKind: 'review-belongs-to-adjudication', label: 'Review Input' };
  }
  if (sourceKind === 'evidence-image' && targetKind === 'rights-provenance') {
    return { valid: true, edgeKind: 'evidence-derived-from-source', label: 'Provenance / Rights' };
  }
  if (sourceKind === 'garment' && targetKind === 'rights-provenance') {
    return { valid: true, edgeKind: 'evidence-derived-from-source', label: 'Ownership & Rights' };
  }
  if (sourceKind === 'garment' && targetKind === 'benchmark') {
    return { valid: true, edgeKind: 'garment-benchmark-eligibility', label: 'Benchmark Readiness' };
  }

  return {
    valid: false,
    rejectionReason: `Invalid semantic relationship: "${sourceKind}" cannot connect directly to "${targetKind}".`
  };
}

// ============================================================================
// Dual Independent Review Comparison Engine
// ============================================================================

function normalizeComparableValue(val: string | null | undefined): string {
  return (val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function computeReviewComparison(
  submissionA: AnnotationRecord,
  submissionB: AnnotationRecord
): {
  readonly fields: readonly FieldComparisonResult[];
  readonly agreedCount: number;
  readonly conflictCount: number;
  readonly missingCount: number;
  readonly confidenceDiffCount: number;
} {
  const fields: FieldComparisonResult[] = [];
  let agreedCount = 0;
  let conflictCount = 0;
  let missingCount = 0;
  let confidenceDiffCount = 0;

  for (const def of ANNOTATION_TAXONOMY) {
    const obsA = submissionA.observations[def.key] ?? createEmptyObservation();
    const obsB = submissionB.observations[def.key] ?? createEmptyObservation();

    const aEmpty = obsA.status === 'unknown' && !normalizeComparableValue(obsA.value);
    const bEmpty = obsB.status === 'unknown' && !normalizeComparableValue(obsB.value);

    let outcome: FieldComparisonResult['outcome'];
    if (aEmpty !== bEmpty) {
      outcome = 'missing-observation';
      missingCount += 1;
    } else if (
      obsA.status !== obsB.status ||
      normalizeComparableValue(obsA.value) !== normalizeComparableValue(obsB.value)
    ) {
      outcome = 'conflict';
      conflictCount += 1;
    } else if (obsA.confidence !== obsB.confidence) {
      outcome = 'confidence-diff';
      confidenceDiffCount += 1;
    } else {
      outcome = 'agreed';
      agreedCount += 1;
    }

    fields.push({
      fieldKey: def.key,
      label: def.label,
      outcome,
      reviewerA: obsA,
      reviewerB: obsB
    });
  }

  return {
    fields,
    agreedCount,
    conflictCount,
    missingCount,
    confidenceDiffCount
  };
}

// ============================================================================
// Garment Eligibility, Integrity & Health Analyzer
// ============================================================================

export interface GarmentEvidenceSummary {
  readonly garmentId: string;
  readonly evidenceCount: number;
  readonly authorizedEvidenceCount: number;
  readonly presentViews: readonly EvidenceViewType[];
  readonly missingRequiredViews: readonly EvidenceViewType[];
  readonly hasRequiredViews: boolean;
  readonly hasE1Verified: boolean;
  readonly hasE2HumanGroundTruth: boolean;
  readonly hasE3OriginalApprovedPattern: boolean;
  readonly patternCount: number;
  readonly aiReconstructionCount: number;
  readonly reviewerASubmitted: boolean;
  readonly reviewerBSubmitted: boolean;
  readonly adjudicationStatus: 'none' | 'open' | 'resolved';
  readonly benchmarkEligible: boolean;
  readonly blockers: readonly string[];
}

export function summarizeGarmentEvidence(
  garment: GarmentRecord,
  store: DatasetAtelierStoreData
): GarmentEvidenceSummary {
  const images = store.evidenceImages.filter(img => img.garmentId === garment.id);
  const authorizedImages = images.filter(
    img => img.rightsDeclaration === 'cleared-owned' && img.integrityState === 'verified'
  );
  const presentViews = Array.from(new Set(images.map(img => img.viewType)));
  const missingRequiredViews = REQUIRED_EVIDENCE_VIEWS.filter(v => !presentViews.includes(v));

  const patterns = store.technicalPatterns.filter(p => p.garmentId === garment.id);
  const hasE3OriginalApprovedPattern = patterns.some(
    p => p.isE3GroundTruth && p.classification === 'original-approved-production'
  );
  const aiReconstructionCount = patterns.filter(
    p => p.classification === 'ai-generated-reconstruction'
  ).length;

  const submittedA = store.annotations.some(
    a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-a' && a.status === 'submitted'
  );
  const submittedB = store.annotations.some(
    a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-b' && a.status === 'submitted'
  );
  const adjudication: AdjudicationRecord | undefined = store.adjudications.find(
    adj => adj.garmentId === garment.id
  );
  const adjudicationStatus: 'none' | 'open' | 'resolved' = adjudication
    ? adjudication.status
    : 'none';

  const hasE1Verified =
    garment.rightsClearanceState === 'cleared-owned' &&
    authorizedImages.length >= 1 &&
    missingRequiredViews.length === 0;

  const hasE2HumanGroundTruth =
    submittedA &&
    submittedB &&
    (adjudicationStatus === 'resolved' ||
      (adjudicationStatus === 'none' && false));

  const blockers: string[] = [];
  if (garment.lifecycleState !== 'active') {
    blockers.push(`Garment lifecycle is "${garment.lifecycleState}"`);
  }
  if (garment.rightsClearanceState !== 'cleared-owned') {
    blockers.push('Ownership & rights clearance not confirmed');
  }
  if (images.length === 0) {
    blockers.push('No E1 garment photographs uploaded');
  } else if (missingRequiredViews.length > 0) {
    blockers.push(`Missing required views: ${missingRequiredViews.join(', ')}`);
  }
  if (images.some(i => i.integrityState !== 'verified')) {
    blockers.push('One or more evidence files failed digest/existence check');
  }
  if (!submittedA || !submittedB) {
    blockers.push('Dual independent human reviews (A & B) incomplete');
  } else if (adjudicationStatus !== 'resolved') {
    blockers.push('Adjudication sign-off required');
  }

  const benchmarkEligible =
    garment.lifecycleState === 'active' &&
    hasE1Verified &&
    hasE2HumanGroundTruth &&
    blockers.length === 0;

  return {
    garmentId: garment.id,
    evidenceCount: images.length,
    authorizedEvidenceCount: authorizedImages.length,
    presentViews,
    missingRequiredViews,
    hasRequiredViews: missingRequiredViews.length === 0,
    hasE1Verified,
    hasE2HumanGroundTruth,
    hasE3OriginalApprovedPattern,
    patternCount: patterns.length,
    aiReconstructionCount,
    reviewerASubmitted: submittedA,
    reviewerBSubmitted: submittedB,
    adjudicationStatus,
    benchmarkEligible,
    blockers
  };
}

export function computeDatasetIntegrityReport(
  store: DatasetAtelierStoreData,
  options?: { readonly verifiedFilesOnDisk?: boolean }
): DatasetIntegrityReport {
  const issues: DatasetIntegrityIssue[] = [];
  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');

  let garmentsWithAuthorizedPhotos = 0;
  let garmentsWithCompleteRequiredViews = 0;
  let garmentsWithIndependentAnnotations = 0;
  let garmentsWithOriginalApprovedPatterns = 0;
  let garmentsRequiringAdjudication = 0;
  let garmentsEligibleForBenchmark = 0;
  let brokenReferenceCount = 0;

  const garmentIds = new Set(store.garments.map(g => g.id));

  // Check for duplicate evidence digests across dataset
  const digestCounts = new Map<string, EvidenceImageRecord[]>();
  for (const img of store.evidenceImages) {
    if (!garmentIds.has(img.garmentId)) {
      brokenReferenceCount += 1;
      issues.push({
        id: `broken-img-${img.id}`,
        severity: 'error',
        category: 'missing-file',
        entityId: img.id,
        message: `Evidence image "${img.originalFileName}" references unknown garment "${img.garmentId}".`,
        recommendedAction: 'Repair or remove broken evidence reference.'
      });
    }
    const list = digestCounts.get(img.originalSha256) ?? [];
    list.push(img);
    digestCounts.set(img.originalSha256, list);

    if (img.integrityState === 'digest-mismatch') {
      issues.push({
        id: `digest-${img.id}`,
        severity: 'error',
        category: 'digest-mismatch',
        garmentId: img.garmentId,
        entityId: img.id,
        message: `SHA-256 mismatch detected for "${img.originalFileName}" on ${img.garmentId}.`,
        recommendedAction: 'Quarantine corrupted file and re-upload verified original.'
      });
    } else if (img.integrityState === 'missing-file') {
      brokenReferenceCount += 1;
      issues.push({
        id: `missing-blob-${img.id}`,
        severity: 'error',
        category: 'missing-file',
        garmentId: img.garmentId,
        entityId: img.id,
        message: `Stored binary file missing on disk for "${img.originalFileName}" (${img.garmentId}).`,
        recommendedAction: 'Restore binary blob from backup or re-ingest original photograph.'
      });
    }
  }

  let duplicateDigestCount = 0;
  for (const [digest, imgs] of digestCounts.entries()) {
    if (imgs.length > 1) {
      duplicateDigestCount += imgs.length - 1;
      issues.push({
        id: `dup-${digest.slice(0, 12)}`,
        severity: 'warning',
        category: 'duplicate-digest',
        garmentId: imgs[0].garmentId,
        message: `Duplicate original image digest (${digest.slice(0, 12)}…) found across ${imgs.length} records (${imgs.map(i => i.garmentId).join(', ')}).`,
        recommendedAction: 'Verify whether duplicate photograph was uploaded across garments.'
      });
    }
  }

  for (const garment of activeGarments) {
    const summary = summarizeGarmentEvidence(garment, store);
    if (summary.authorizedEvidenceCount > 0) garmentsWithAuthorizedPhotos += 1;
    if (summary.hasRequiredViews) garmentsWithCompleteRequiredViews += 1;
    if (summary.hasE2HumanGroundTruth) garmentsWithIndependentAnnotations += 1;
    if (summary.hasE3OriginalApprovedPattern) garmentsWithOriginalApprovedPatterns += 1;
    if (summary.adjudicationStatus === 'open') garmentsRequiringAdjudication += 1;
    if (summary.benchmarkEligible) garmentsEligibleForBenchmark += 1;

    if (garment.rightsClearanceState !== 'cleared-owned') {
      issues.push({
        id: `rights-${garment.id}`,
        severity: 'warning',
        category: 'rights-pending',
        garmentId: garment.id,
        message: `${garment.id} (${garment.displayName}) has rights state "${garment.rightsClearanceState}".`,
        recommendedAction: 'Confirm workshop ownership and rights clearance in Garment Inspector.'
      });
    }
    if (summary.missingRequiredViews.length > 0) {
      issues.push({
        id: `views-${garment.id}`,
        severity: 'warning',
        category: 'missing-evidence',
        garmentId: garment.id,
        message: `${garment.id} is missing required E1 views: ${summary.missingRequiredViews.join(', ')}.`,
        recommendedAction: 'Capture missing angles in Visual Capture Studio.'
      });
    }
    if (summary.adjudicationStatus === 'open') {
      issues.push({
        id: `adj-${garment.id}`,
        severity: 'info',
        category: 'adjudication-open',
        garmentId: garment.id,
        message: `${garment.id} has completed dual reviews awaiting adjudication sign-off.`,
        recommendedAction: 'Open Review & Adjudication to resolve disagreements.'
      });
    } else if (!summary.reviewerASubmitted || !summary.reviewerBSubmitted) {
      issues.push({
        id: `rev-${garment.id}`,
        severity: 'info',
        category: 'review-incomplete',
        garmentId: garment.id,
        message: `${garment.id} dual human review incomplete (A: ${summary.reviewerASubmitted ? 'done' : 'pending'}, B: ${summary.reviewerBSubmitted ? 'done' : 'pending'}).`,
        recommendedAction: 'Complete independent Reviewer A and Reviewer B annotations.'
      });
    }

    const split = store.benchmarkPartitions[garment.id] ?? 'unassigned';
    if (summary.benchmarkEligible && split === 'unassigned') {
      issues.push({
        id: `split-${garment.id}`,
        severity: 'info',
        category: 'partition-unassigned',
        garmentId: garment.id,
        message: `Benchmark-eligible garment ${garment.id} is not yet assigned to a garment-level partition.`,
        recommendedAction: 'Assign garment to development, qualification, or holdout in Benchmark Laboratory.'
      });
    }
  }

  // Category progress against PGQ-001 targets
  const categoryProgress = PGQ_001_CATEGORY_TARGETS.map(target => ({
    category: target.category,
    label: target.label,
    current: activeGarments.filter(g => g.category === target.category).length,
    target: target.targetCount
  }));

  const nextRecommendedActions: string[] = [];
  if (activeGarments.length === 0) {
    nextRecommendedActions.push(
      'Register your first workshop-owned garment in PGQ-001 (target: 70 garments across 7 categories).'
    );
  } else {
    if (garmentsWithCompleteRequiredViews < activeGarments.length) {
      nextRecommendedActions.push(
        `Upload missing required E1 views (Front, Back, Detail) for ${activeGarments.length - garmentsWithCompleteRequiredViews} garment(s).`
      );
    }
    if (garmentsRequiringAdjudication > 0) {
      nextRecommendedActions.push(
        `Adjudicate ${garmentsRequiringAdjudication} open dual-review case(s) to lock E2 ground truth.`
      );
    }
    const awaitingDualReview = activeGarments.filter(g => {
      const s = summarizeGarmentEvidence(g, store);
      return !s.reviewerASubmitted || !s.reviewerBSubmitted;
    }).length;
    if (awaitingDualReview > 0) {
      nextRecommendedActions.push(
        `Complete independent Reviewer A & B annotations for ${awaitingDualReview} garment(s).`
      );
    }
    if (garmentsEligibleForBenchmark === 0) {
      nextRecommendedActions.push(
        'Establish at least one fully cleared, dual-reviewed, and adjudicated garment before preparing benchmark splits.'
      );
    }
  }

  return {
    datasetId: store.dataset.id,
    datasetVersion: store.dataset.version,
    generatedAt: new Date().toISOString(),
    verifiedFilesOnDisk: Boolean(options?.verifiedFilesOnDisk),
    totalGarments: store.garments.length,
    activeGarments: activeGarments.length,
    targetGarments: PGQ_001_TARGET_TOTAL_GARMENTS,
    totalEvidenceImages: store.evidenceImages.length,
    targetMinImages: PGQ_001_TARGET_TOTAL_GARMENTS * PGQ_001_TARGET_MIN_PHOTOS_PER_GARMENT,
    targetMaxImages: PGQ_001_TARGET_TOTAL_GARMENTS * PGQ_001_TARGET_MAX_PHOTOS_PER_GARMENT,
    garmentsWithAuthorizedPhotos,
    garmentsWithCompleteRequiredViews,
    garmentsWithIndependentAnnotations,
    garmentsWithOriginalApprovedPatterns,
    garmentsRequiringAdjudication,
    garmentsEligibleForBenchmark,
    duplicateDigestCount,
    brokenReferenceCount,
    categoryProgress,
    issues,
    nextRecommendedActions,
    exportReady: brokenReferenceCount === 0 && activeGarments.length > 0,
    qualificationEstablished: false
  };
}

/**
 * Validates garment-level partition assignments (zero image-level cross-partition leakage).
 */
export function validateBenchmarkPartitions(
  store: DatasetAtelierStoreData,
  partitions: Readonly<Record<string, BenchmarkSplitName>>
): {
  readonly valid: boolean;
  readonly counts: Readonly<Record<BenchmarkSplitName, number>>;
  readonly eligibleCounts: Readonly<Record<BenchmarkSplitName, number>>;
  readonly errors: readonly string[];
} {
  const counts: Record<BenchmarkSplitName, number> = {
    unassigned: 0,
    development: 0,
    qualification: 0,
    holdout: 0
  };
  const eligibleCounts: Record<BenchmarkSplitName, number> = {
    unassigned: 0,
    development: 0,
    qualification: 0,
    holdout: 0
  };
  const errors: string[] = [];
  const validGarmentIds = new Set(store.garments.map(g => g.id));

  for (const key of Object.keys(partitions)) {
    if (!validGarmentIds.has(key)) {
      errors.push(`Partition references unknown garment ID "${key}".`);
    }
  }

  for (const garment of store.garments.filter(g => g.lifecycleState === 'active')) {
    const split = partitions[garment.id] ?? 'unassigned';
    counts[split] += 1;
    if (summarizeGarmentEvidence(garment, store).benchmarkEligible) {
      eligibleCounts[split] += 1;
    }
  }

  return {
    valid: errors.length === 0,
    counts,
    eligibleCounts,
    errors
  };
}

// ============================================================================
// Pure Deterministic Graph Auto-Layout Engine
// ============================================================================

export function computeGraphLayoutPositions(params: {
  readonly preset: Exclude<GraphLayoutPreset, 'manual'>;
  readonly store: DatasetAtelierStoreData;
  readonly focusedGarmentId?: string | null;
}): Record<string, { readonly x: number; readonly y: number }> {
  const { preset, store, focusedGarmentId } = params;
  const positions: Record<string, { x: number; y: number }> = {};

  const datasetNodeId = `dataset:${store.dataset.id}`;
  const benchmarkNodeId = `benchmark:${store.dataset.id}`;
  const rightsNodeId = `rights:${store.dataset.id}`;

  const garments = store.garments.filter(g => g.lifecycleState !== 'withdrawn');
  const collections: readonly CollectionRecord[] = store.collections;

  if (preset === 'garment-centered' && focusedGarmentId) {
    const centerX = 480;
    const centerY = 300;
    positions[datasetNodeId] = { x: 40, y: 120 };
    positions[rightsNodeId] = { x: 40, y: 340 };
    positions[benchmarkNodeId] = { x: 960, y: 300 };

    const focused = garments.find(g => g.id === focusedGarmentId);
    if (focused) {
      positions[`garment:${focused.id}`] = { x: centerX, y: centerY };
      const imgs = store.evidenceImages.filter(i => i.garmentId === focused.id);
      imgs.forEach((img, idx) => {
        positions[`evidence:${img.id}`] = { x: centerX - 240 + idx * 210, y: 40 };
      });
      const patterns = store.technicalPatterns.filter(p => p.garmentId === focused.id);
      patterns.forEach((pat, idx) => {
        positions[`pattern:${pat.id}`] = { x: centerX - 180 + idx * 230, y: 560 };
      });
      const anns = store.annotations.filter(a => a.garmentId === focused.id);
      anns.forEach((ann, idx) => {
        positions[`annotation:${ann.id}`] = { x: centerX + 320, y: 120 + idx * 155 };
      });
      const adj = store.adjudications.find(a => a.garmentId === focused.id);
      if (adj) {
        positions[`adjudication:${adj.id}`] = { x: centerX + 610, y: 210 };
      }
    }

    // Place remaining garments neatly below
    garments
      .filter(g => g.id !== focusedGarmentId)
      .forEach((g, idx) => {
        positions[`garment:${g.id}`] = { x: 80 + (idx % 4) * 280, y: 780 + Math.floor(idx / 4) * 220 };
      });
    collections.forEach((c, idx) => {
      positions[`collection:${c.id}`] = { x: 40, y: 540 + idx * 130 };
    });
    return positions;
  }

  if (preset === 'collection-grouped') {
    positions[datasetNodeId] = { x: 40, y: 40 };
    positions[rightsNodeId] = { x: 380, y: 40 };
    positions[benchmarkNodeId] = { x: 720, y: 40 };

    let colX = 40;
    const groupedIds = new Set<string>();
    for (const col of collections) {
      positions[`collection:${col.id}`] = { x: colX, y: 230 };
      const members = garments.filter(g => g.collectionId === col.id);
      members.forEach((g, gIdx) => {
        groupedIds.add(g.id);
        positions[`garment:${g.id}`] = { x: colX, y: 400 + gIdx * 230 };
      });
      colX += 330;
    }

    const ungrouped = garments.filter(g => !groupedIds.has(g.id));
    ungrouped.forEach((g, idx) => {
      positions[`garment:${g.id}`] = { x: colX + (idx % 2) * 300, y: 230 + Math.floor(idx / 2) * 230 };
    });

    // Place evidence/patterns/annotations cleanly beside their garments
    for (const g of garments) {
      const gPos = positions[`garment:${g.id}`] ?? { x: 300, y: 300 };
      store.evidenceImages
        .filter(i => i.garmentId === g.id)
        .forEach((img, idx) => {
          positions[`evidence:${img.id}`] = { x: gPos.x + 270, y: gPos.y + idx * 125 };
        });
      store.technicalPatterns
        .filter(p => p.garmentId === g.id)
        .forEach((pat, idx) => {
          positions[`pattern:${pat.id}`] = { x: gPos.x + 270, y: gPos.y + 180 + idx * 125 };
        });
      store.annotations
        .filter(a => a.garmentId === g.id)
        .forEach((ann, idx) => {
          positions[`annotation:${ann.id}`] = { x: gPos.x + 520, y: gPos.y + idx * 130 };
        });
      const adj = store.adjudications.find(a => a.garmentId === g.id);
      if (adj) {
        positions[`adjudication:${adj.id}`] = { x: gPos.x + 760, y: gPos.y + 40 };
      }
    }
    return positions;
  }

  if (preset === 'evidence-focused') {
    positions[datasetNodeId] = { x: 40, y: 40 };
    positions[rightsNodeId] = { x: 40, y: 240 };
    positions[benchmarkNodeId] = { x: 1120, y: 40 };

    let rowY = 40;
    for (const g of garments) {
      positions[`garment:${g.id}`] = { x: 340, y: rowY };
      const imgs = store.evidenceImages.filter(i => i.garmentId === g.id);
      imgs.forEach((img, idx) => {
        positions[`evidence:${img.id}`] = { x: 650 + idx * 205, y: rowY };
      });
      const pats = store.technicalPatterns.filter(p => p.garmentId === g.id);
      pats.forEach((pat, idx) => {
        positions[`pattern:${pat.id}`] = { x: 650 + idx * 225, y: rowY + 150 };
      });
      const anns = store.annotations.filter(a => a.garmentId === g.id);
      anns.forEach((ann, idx) => {
        positions[`annotation:${ann.id}`] = { x: 1120, y: rowY + 180 + idx * 135 };
      });
      const adj = store.adjudications.find(a => a.garmentId === g.id);
      if (adj) {
        positions[`adjudication:${adj.id}`] = { x: 1380, y: rowY + 180 };
      }
      rowY += Math.max(260, (Math.max(imgs.length, 1) > 0 ? 310 : 250));
    }
    collections.forEach((c, idx) => {
      positions[`collection:${c.id}`] = { x: 40, y: 420 + idx * 140 };
    });
    return positions;
  }

  // Default: Hierarchical left-to-right dataset pipeline layout
  if (garments.length === 0) {
    positions[datasetNodeId] = { x: 40, y: 40 };
    positions[rightsNodeId] = { x: 350, y: 55 };
    positions[benchmarkNodeId] = { x: 640, y: 40 };
    collections.forEach((c, idx) => {
      positions[`collection:${c.id}`] = { x: 40 + idx * 240, y: 240 };
    });
    return positions;
  }

  positions[datasetNodeId] = { x: 40, y: 120 };
  positions[rightsNodeId] = { x: 40, y: 340 };
  collections.forEach((c, idx) => {
    positions[`collection:${c.id}`] = { x: 40, y: 520 + idx * 135 };
  });

  let currentY = 40;
  for (const g of garments) {
    const imgs = store.evidenceImages.filter(i => i.garmentId === g.id);
    const pats = store.technicalPatterns.filter(p => p.garmentId === g.id);
    const anns = store.annotations.filter(a => a.garmentId === g.id);
    const adj = store.adjudications.find(a => a.garmentId === g.id);
    const assignment = store.reviewAssignments.find(r => r.garmentId === g.id);

    const rowHeight = Math.max(
      240,
      imgs.length * 145,
      (pats.length + anns.length) * 140
    );

    positions[`garment:${g.id}`] = { x: 370, y: currentY + 20 };

    imgs.forEach((img, idx) => {
      positions[`evidence:${img.id}`] = { x: 690, y: currentY + idx * 145 };
    });

    pats.forEach((pat, idx) => {
      positions[`pattern:${pat.id}`] = {
        x: 690,
        y: currentY + imgs.length * 145 + idx * 135
      };
    });

    anns.forEach((ann, idx) => {
      positions[`annotation:${ann.id}`] = { x: 980, y: currentY + idx * 145 };
    });

    if (assignment) {
      if (assignment.reviewerA.status !== 'unassigned') {
        positions[`reviewer:${g.id}:reviewer-a`] = { x: 980, y: currentY + anns.length * 145 };
      }
      if (assignment.reviewerB.status !== 'unassigned') {
        positions[`reviewer:${g.id}:reviewer-b`] = { x: 980, y: currentY + anns.length * 145 + 115 };
      }
    }

    if (adj) {
      positions[`adjudication:${adj.id}`] = { x: 1260, y: currentY + 20 };
    }

    currentY += rowHeight + 60;
  }

  positions[benchmarkNodeId] = { x: 1540, y: 120 };
  return positions;
}
