/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { z } from 'zod';
import { GARMENT_CATEGORIES } from './ai-schemas';
import type { SupportedVisionMimeType } from '../vision/image-validator';

export const VISION_SCHEMA_VERSION = 'patroner-garment-vision-v1' as const;
export const PROMPT_VERSION_VISION = 'patroner-vision-v1.0' as const;

export const VISION_EPISTEMIC_CLASSES = ['observed', 'inferred', 'unknown'] as const;
export type VisionEpistemicClass = (typeof VISION_EPISTEMIC_CLASSES)[number];

export const VISION_VIEW_REFS = ['front', 'back', 'side', 'detail', 'multiple', 'unknown'] as const;
export type VisionViewRef = (typeof VISION_VIEW_REFS)[number];

export const VISION_FINDING_CATEGORIES = [
  'garment-classification',
  'silhouette',
  'proportions',
  'neckline-collar',
  'sleeves',
  'length',
  'seams',
  'closures',
  'pockets',
  'decorative',
  'material-appearance',
  'color-pattern',
  'design-feature',
  'view-coverage'
] as const;

export type VisionFindingCategory = (typeof VISION_FINDING_CATEGORIES)[number];

export const VISION_CAPABILITY_STATUSES = [
  'UNCONFIGURED',
  'CONFIGURED_UNVERIFIED',
  'VERIFIED',
  'TEMPORARILY_UNAVAILABLE',
  'UNSUPPORTED_MODEL',
  'DISABLED',
  'AUTHENTICATION_FAILURE',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'PROVIDER_FAILURE'
] as const;

export type VisionCapabilityStatus = (typeof VISION_CAPABILITY_STATUSES)[number];

/**
 * Non-overridable governance invariants stamped on every M04a GarmentVisionAnalysis response.
 */
export const SERVER_VISION_GOVERNANCE_INVARIANTS = Object.freeze({
  m00Status: 'NOT_ACCEPTED' as const,
  isProductionReady: false as const,
  isCertified: false as const,
  externalCadInteroperabilityVerified: false as const,
  cutOffsetSynthesizedInTs: false as const,
  requiresHumanDesignerApproval: true as const,
  authorityBoundary: 'NON_AUTHORITATIVE_VISUAL_INTERPRETATION' as const,
  multimodalVisionActive: true as const,
  physicalFitValidated: false as const,
  bodyMeasurementsGenerated: false as const,
  exactFiberCompositionVerified: false as const,
  m04bStatus: 'BLOCKED' as const
});

export type ServerVisionGovernanceInvariants = typeof SERVER_VISION_GOVERNANCE_INVARIANTS;

export const VisionRequestContextSchema = z
  .object({
    designerNote: z.string().trim().max(1000, 'Designer note exceeds 1000 characters.').optional(),
    garmentCategoryHint: z.enum(GARMENT_CATEGORIES).optional(),
    viewHints: z.array(z.enum(VISION_VIEW_REFS)).max(4).optional()
  })
  .strict();

export type ValidatedVisionRequestContext = z.infer<typeof VisionRequestContextSchema>;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/**
 * Strict schema for a single finding returned by the multimodal model.
 * Extra unexpected fields (such as model-injected approvalState or isCertified) are rejected.
 */
export const ProviderVisionFindingSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    category: z.enum(VISION_FINDING_CATEGORIES),
    label: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(400),
    epistemicStatus: z.enum(VISION_EPISTEMIC_CLASSES),
    confidence: z.number().min(0).max(1).nullable(),
    uncertaintyNote: z.string().trim().max(320).nullable(),
    imageRef: z.string().trim().max(64).nullable(),
    viewRef: z.enum(VISION_VIEW_REFS).nullable()
  })
  .strict();

export const ProviderVisionUncertaintySchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    area: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(1).max(320),
    missingInformation: z.string().trim().min(1).max(320)
  })
  .strict();

/**
 * Strict provider output schema for M04a multimodal garment vision analysis.
 * Rejects extra fields (e.g., approvalState, isApproved, isCertified, isProductionReady, measurements).
 */
export const ProviderVisionOutputSchema = z
  .object({
    garmentClassification: z
      .object({
        category: ProviderVisionFindingSchema,
        probableSubtype: ProviderVisionFindingSchema,
        viewCoverage: z.array(z.enum(VISION_VIEW_REFS)).min(1).max(6)
      })
      .strict(),
    visualObservations: z
      .object({
        silhouette: ProviderVisionFindingSchema,
        proportions: ProviderVisionFindingSchema,
        necklineAndCollar: ProviderVisionFindingSchema,
        sleeves: ProviderVisionFindingSchema,
        garmentLength: ProviderVisionFindingSchema
      })
      .strict(),
    constructionInterpretation: z
      .object({
        visibleSeams: z.array(ProviderVisionFindingSchema).max(10),
        closuresAndFastenings: z.array(ProviderVisionFindingSchema).max(8),
        pockets: z.array(ProviderVisionFindingSchema).max(8),
        decorativeElements: z.array(ProviderVisionFindingSchema).max(8),
        hiddenConstructionNote: z.string().trim().min(1).max(400)
      })
      .strict(),
    materialsAppearance: z
      .object({
        visibleTexture: ProviderVisionFindingSchema,
        drapeImpression: ProviderVisionFindingSchema,
        sheenAndWeightImpression: ProviderVisionFindingSchema
      })
      .strict(),
    colorAndPattern: z
      .object({
        primaryColor: ProviderVisionFindingSchema,
        secondaryColors: z.array(ProviderVisionFindingSchema).max(6),
        patternAndSurface: ProviderVisionFindingSchema,
        suggestedColorHex: z.string().trim().regex(HEX_COLOR_RE).nullable()
      })
      .strict(),
    designFeatures: z.array(ProviderVisionFindingSchema).max(12),
    uncertainties: z.array(ProviderVisionUncertaintySchema).max(12),
    limitations: z.array(z.string().trim().min(1).max(320)).max(10)
  })
  .strict();

export type ValidatedProviderVisionOutput = z.infer<typeof ProviderVisionOutputSchema>;

/**
 * Compact flat slot identifiers used in the Gemini provider-facing response schema (TR-01-INC-04)
 * to eliminate 18x nested VISION_FINDING_SCHEMA repetition and serving state-space explosion.
 */
export const COMPACT_VISION_SLOTS = [
  'category',
  'probableSubtype',
  'silhouette',
  'proportions',
  'necklineAndCollar',
  'sleeves',
  'garmentLength',
  'visibleSeam',
  'closure',
  'pocket',
  'decorative',
  'visibleTexture',
  'drapeImpression',
  'sheenAndWeightImpression',
  'primaryColor',
  'secondaryColor',
  'patternAndSurface',
  'designFeature'
] as const;

export type CompactVisionSlot = (typeof COMPACT_VISION_SLOTS)[number];

export const COMPACT_SLOT_TO_CATEGORY: Readonly<Record<CompactVisionSlot, VisionFindingCategory>> =
  Object.freeze({
    category: 'garment-classification',
    probableSubtype: 'garment-classification',
    silhouette: 'silhouette',
    proportions: 'proportions',
    necklineAndCollar: 'neckline-collar',
    sleeves: 'sleeves',
    garmentLength: 'length',
    visibleSeam: 'seams',
    closure: 'closures',
    pocket: 'pockets',
    decorative: 'decorative',
    visibleTexture: 'material-appearance',
    drapeImpression: 'material-appearance',
    sheenAndWeightImpression: 'material-appearance',
    primaryColor: 'color-pattern',
    secondaryColor: 'color-pattern',
    patternAndSurface: 'color-pattern',
    designFeature: 'design-feature'
  });

export const COMPACT_SINGLE_CORE_SLOTS: readonly CompactVisionSlot[] = [
  'category',
  'probableSubtype',
  'silhouette',
  'proportions',
  'necklineAndCollar',
  'sleeves',
  'garmentLength',
  'visibleTexture',
  'drapeImpression',
  'sheenAndWeightImpression',
  'primaryColor',
  'patternAndSurface'
];

export const ProviderCompactVisionFindingSchema = z
  .object({
    slot: z.enum(COMPACT_VISION_SLOTS),
    label: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(400),
    epistemicStatus: z.enum(VISION_EPISTEMIC_CLASSES),
    confidence: z
      .number()
      .refine(
        n => Number.isFinite(n) && (n === -1 || (n >= 0 && n <= 1)),
        'Confidence must be in [0, 1] or -1 when unknown.'
      ),
    uncertaintyNote: z.string().trim().max(320),
    imageRef: z.string().trim().max(64),
    viewRef: z.enum(VISION_VIEW_REFS)
  })
  .strict();

export const ProviderCompactVisionUncertaintySchema = z
  .object({
    area: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(1).max(320),
    missingInformation: z.string().trim().min(1).max(320)
  })
  .strict();

export const ProviderCompactVisionOutputSchema = z
  .object({
    viewCoverage: z.array(z.enum(VISION_VIEW_REFS)).min(1).max(6),
    hiddenConstructionNote: z.string().trim().min(1).max(400),
    suggestedColorHex: z
      .string()
      .trim()
      .max(16)
      .refine(
        v => v === '' || HEX_COLOR_RE.test(v),
        'suggestedColorHex must be a 6-digit #RRGGBB hex string or empty string.'
      ),
    findings: z.array(ProviderCompactVisionFindingSchema).min(1).max(48),
    uncertainties: z.array(ProviderCompactVisionUncertaintySchema).max(12),
    limitations: z.array(z.string().trim().min(1).max(320)).max(10)
  })
  .strict();

export type ValidatedCompactProviderVisionOutput = z.infer<typeof ProviderCompactVisionOutputSchema>;

function toCanonicalProviderFinding(
  id: string,
  compactFinding: z.infer<typeof ProviderCompactVisionFindingSchema>
): z.infer<typeof ProviderVisionFindingSchema> {
  const confidence =
    compactFinding.epistemicStatus === 'unknown' || compactFinding.confidence < 0
      ? null
      : compactFinding.confidence;

  return {
    id,
    category: COMPACT_SLOT_TO_CATEGORY[compactFinding.slot],
    label: compactFinding.label,
    description: compactFinding.description,
    epistemicStatus: compactFinding.epistemicStatus,
    confidence,
    uncertaintyNote: compactFinding.uncertaintyNote.length > 0 ? compactFinding.uncertaintyNote : null,
    imageRef: compactFinding.imageRef.length > 0 ? compactFinding.imageRef : null,
    viewRef: compactFinding.viewRef
  };
}

function makeOmittedCoreSlotFallback(
  id: string,
  slot: CompactVisionSlot
): z.infer<typeof ProviderVisionFindingSchema> {
  return {
    id,
    category: COMPACT_SLOT_TO_CATEGORY[slot],
    label: 'Not reported from supplied image',
    description: 'Visual attribute could not be established or was not reported in the model output.',
    epistemicStatus: 'unknown',
    confidence: null,
    uncertaintyNote: 'Omitted by vision model; treat as unknown pending human visual inspection.',
    imageRef: null,
    viewRef: 'unknown'
  };
}

export type CompactVisionMappingResult =
  | { readonly ok: true; readonly output: ValidatedProviderVisionOutput }
  | { readonly ok: false; readonly reason: string };

/**
 * Deterministically converts a validated compact provider response into the canonical
 * `ValidatedProviderVisionOutput` structure and enforces all v1 bounds via `ProviderVisionOutputSchema`.
 */
export function mapCompactProviderVisionToCanonicalOutput(
  compact: ValidatedCompactProviderVisionOutput
): CompactVisionMappingResult {
  const buckets = new Map<CompactVisionSlot, Array<z.infer<typeof ProviderCompactVisionFindingSchema>>>();
  for (const item of compact.findings) {
    const arr = buckets.get(item.slot);
    if (arr) arr.push(item);
    else buckets.set(item.slot, [item]);
  }

  const categoryItems = buckets.get('category') ?? [];
  if (categoryItems.length === 0) {
    return {
      ok: false,
      reason: 'Compact provider output is missing required "category" garment classification finding.'
    };
  }

  const arrayBounds: ReadonlyArray<{ slot: CompactVisionSlot; max: number }> = [
    { slot: 'visibleSeam', max: 10 },
    { slot: 'closure', max: 8 },
    { slot: 'pocket', max: 8 },
    { slot: 'decorative', max: 8 },
    { slot: 'secondaryColor', max: 6 },
    { slot: 'designFeature', max: 12 }
  ];
  for (const bound of arrayBounds) {
    const count = buckets.get(bound.slot)?.length ?? 0;
    if (count > bound.max) {
      return {
        ok: false,
        reason: `Compact provider output exceeded max limit for "${bound.slot}" (${count} > ${bound.max}).`
      };
    }
  }

  const pickSingle = (slot: CompactVisionSlot, id: string): z.infer<typeof ProviderVisionFindingSchema> => {
    const match = buckets.get(slot)?.[0];
    return match ? toCanonicalProviderFinding(id, match) : makeOmittedCoreSlotFallback(id, slot);
  };

  const mapList = (slot: CompactVisionSlot, prefix: string): Array<z.infer<typeof ProviderVisionFindingSchema>> =>
    (buckets.get(slot) ?? []).map((item, idx) => toCanonicalProviderFinding(`${prefix}-${idx + 1}`, item));

  const candidate: ValidatedProviderVisionOutput = {
    garmentClassification: {
      category: pickSingle('category', 'cls-cat'),
      probableSubtype: pickSingle('probableSubtype', 'cls-sub'),
      viewCoverage: compact.viewCoverage
    },
    visualObservations: {
      silhouette: pickSingle('silhouette', 'obs-sil'),
      proportions: pickSingle('proportions', 'obs-prop'),
      necklineAndCollar: pickSingle('necklineAndCollar', 'obs-neck'),
      sleeves: pickSingle('sleeves', 'obs-slv'),
      garmentLength: pickSingle('garmentLength', 'obs-len')
    },
    constructionInterpretation: {
      visibleSeams: mapList('visibleSeam', 'con-seam'),
      closuresAndFastenings: mapList('closure', 'con-close'),
      pockets: mapList('pocket', 'con-pock'),
      decorativeElements: mapList('decorative', 'con-deco'),
      hiddenConstructionNote: compact.hiddenConstructionNote
    },
    materialsAppearance: {
      visibleTexture: pickSingle('visibleTexture', 'mat-tex'),
      drapeImpression: pickSingle('drapeImpression', 'mat-drape'),
      sheenAndWeightImpression: pickSingle('sheenAndWeightImpression', 'mat-weight')
    },
    colorAndPattern: {
      primaryColor: pickSingle('primaryColor', 'col-prim'),
      secondaryColors: mapList('secondaryColor', 'col-sec'),
      patternAndSurface: pickSingle('patternAndSurface', 'col-pat'),
      suggestedColorHex: compact.suggestedColorHex.length > 0 ? compact.suggestedColorHex : null
    },
    designFeatures: mapList('designFeature', 'feat'),
    uncertainties: compact.uncertainties.map((u, idx) => ({
      id: `unc-${idx + 1}`,
      area: u.area,
      reason: u.reason,
      missingInformation: u.missingInformation
    })),
    limitations: compact.limitations
  };

  const verified = ProviderVisionOutputSchema.safeParse(candidate);
  if (!verified.success) {
    return {
      ok: false,
      reason: 'Mapped canonical vision payload failed strict ProviderVisionOutputSchema validation.'
    };
  }

  return { ok: true, output: verified.data };
}

/**
 * Validates provider JSON returned by either the compact Gemini schema or canonical v1 payload,
 * strictly enforcing rejection of unexpected fields, invalid enums, and out-of-range values.
 */
export function parseAndNormalizeProviderVisionOutput(parsed: unknown): CompactVisionMappingResult {
  const compactParsed = ProviderCompactVisionOutputSchema.safeParse(parsed);
  if (compactParsed.success) {
    return mapCompactProviderVisionToCanonicalOutput(compactParsed.data);
  }

  const canonicalParsed = ProviderVisionOutputSchema.safeParse(parsed);
  if (canonicalParsed.success) {
    return { ok: true, output: canonicalParsed.data };
  }

  return {
    ok: false,
    reason: 'AI vision provider response failed strict GarmentVisionAnalysis schema validation.'
  };
}

export interface VisionFinding {
  readonly id: string;
  readonly category: VisionFindingCategory;
  readonly label: string;
  readonly description: string;
  readonly epistemicStatus: VisionEpistemicClass;
  readonly confidence: number | null;
  readonly confidenceIsCalibrated: false;
  readonly uncertaintyNote: string | null;
  readonly imageRef: string | null;
  readonly viewRef: VisionViewRef | null;
  readonly epistemicAdjustedByServer?: boolean;
}

export interface VisionSourceImageProvenance {
  readonly imageId: string;
  readonly fileName: string;
  readonly detectedFormat: SupportedVisionMimeType;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly metadataStripped: boolean;
  readonly viewHint: VisionViewRef | null;
}

export interface VisionOperationProvenance {
  readonly operationId: string;
  readonly requestId: string;
  readonly providerId: 'google-gemini';
  readonly model: string;
  readonly promptVersion: string;
  readonly schemaVersion: typeof VISION_SCHEMA_VERSION;
  readonly promptHash: string;
  readonly executedAt: string;
  readonly latencyMs: number;
}

export interface GarmentVisionAnalysis {
  readonly schemaVersion: typeof VISION_SCHEMA_VERSION;
  readonly analysisId: string;
  readonly status: 'completed';
  readonly createdAt: string;
  readonly sourceImages: readonly VisionSourceImageProvenance[];
  readonly garmentClassification: {
    readonly category: VisionFinding;
    readonly probableSubtype: VisionFinding;
    readonly viewCoverage: readonly VisionViewRef[];
  };
  readonly visualObservations: {
    readonly silhouette: VisionFinding;
    readonly proportions: VisionFinding;
    readonly necklineAndCollar: VisionFinding;
    readonly sleeves: VisionFinding;
    readonly garmentLength: VisionFinding;
  };
  readonly constructionInterpretation: {
    readonly visibleSeams: readonly VisionFinding[];
    readonly closuresAndFastenings: readonly VisionFinding[];
    readonly pockets: readonly VisionFinding[];
    readonly decorativeElements: readonly VisionFinding[];
    readonly hiddenConstructionNote: string;
  };
  readonly materialsAppearance: {
    readonly visibleTexture: VisionFinding;
    readonly drapeImpression: VisionFinding;
    readonly sheenAndWeightImpression: VisionFinding;
    readonly compositionDisclosure: string;
  };
  readonly colorAndPattern: {
    readonly primaryColor: VisionFinding;
    readonly secondaryColors: readonly VisionFinding[];
    readonly patternAndSurface: VisionFinding;
    readonly suggestedColorHex: string | null;
  };
  readonly designFeatures: readonly VisionFinding[];
  readonly uncertainties: ReadonlyArray<{
    readonly id: string;
    readonly area: string;
    readonly reason: string;
    readonly missingInformation: string;
  }>;
  readonly limitations: readonly string[];
  readonly provenance: VisionOperationProvenance;
  readonly approvalState: 'pending-review';
  readonly governance: ServerVisionGovernanceInvariants;
}

const EXACT_FIBER_CLAIM_RE =
  /\b(\d{1,3}\s*%\s*(wool|silk|cotton|linen|polyester|nylon|viscose|elastane|cashmere|rayon|spandex|hemp|acrylic)|100%\s+[a-z]+|pure\s+(wool|silk|cotton|linen|cashmere)|fiber\s+composition)\b/i;

const HIDDEN_CONSTRUCTION_CLAIM_RE =
  /\b(internal\s+(fusing|interfacing|boning|canvas|stay|lining)|hidden\s+(lining|seam|stitch|zipper|interfacing)|interior\s+construction|inside\s+seam|full\s+lining\s+inside)\b/i;

const MANDATORY_VISION_LIMITATIONS: readonly string[] = Object.freeze([
  'Visual interpretation only: exact fiber composition cannot be established reliably from photographs alone.',
  'Hidden or occluded garment construction (interior facings, interfacings, non-visible views) cannot be directly observed.',
  'No body measurements are generated and physical fit has not been validated.',
  'Confidence values are uncalibrated model indicators, not statistically calibrated probabilities.',
  'All visual findings start as pending-review and remain non-authoritative until explicitly reviewed by a designer.'
]);

function sanitizeFinding(
  raw: z.infer<typeof ProviderVisionFindingSchema>,
  context: {
    validImageIds: ReadonlySet<string>;
    viewCoverage: readonly VisionViewRef[];
    isMaterialSection?: boolean;
  }
): VisionFinding {
  let epistemicStatus: VisionEpistemicClass = raw.epistemicStatus;
  let uncertaintyNote: string | null = raw.uncertaintyNote;
  let epistemicAdjustedByServer = false;

  const combinedText = `${raw.label} ${raw.description}`;

  // Rule 1: Exact fiber composition claims or material-appearance inferences cannot be marked 'observed'
  if (
    epistemicStatus === 'observed' &&
    (EXACT_FIBER_CLAIM_RE.test(combinedText) ||
      (context.isMaterialSection && /\b(wool|silk|cotton|linen|polyester|cashmere|blend)\b/i.test(combinedText)))
  ) {
    epistemicStatus = 'inferred';
    epistemicAdjustedByServer = true;
    const addendum =
      'Downgraded to inferred by server policy: fiber composition cannot be directly verified from visual appearance alone.';
    uncertaintyNote = uncertaintyNote ? `${uncertaintyNote} ${addendum}` : addendum;
  }

  // Rule 2: Hidden/internal construction claims cannot be marked 'observed'
  if (epistemicStatus === 'observed' && HIDDEN_CONSTRUCTION_CLAIM_RE.test(combinedText)) {
    epistemicStatus = 'inferred';
    epistemicAdjustedByServer = true;
    const addendum =
      'Downgraded to inferred by server policy: internal or occluded construction is not directly observable in supplied views.';
    uncertaintyNote = uncertaintyNote ? `${uncertaintyNote} ${addendum}` : addendum;
  }

  // Rule 3: Back-view observation claimed when back view is not present in viewCoverage
  if (
    epistemicStatus === 'observed' &&
    raw.viewRef === 'back' &&
    !context.viewCoverage.includes('back') &&
    !context.viewCoverage.includes('multiple')
  ) {
    epistemicStatus = 'inferred';
    epistemicAdjustedByServer = true;
    const addendum =
      'Downgraded to inferred by server policy: back view was not established in supplied image coverage.';
    uncertaintyNote = uncertaintyNote ? `${uncertaintyNote} ${addendum}` : addendum;
  }

  const confidence =
    epistemicStatus === 'unknown'
      ? null
      : raw.confidence === null
        ? null
        : Math.round(Math.max(0, Math.min(1, raw.confidence)) * 100) / 100;

  const imageRef = raw.imageRef && context.validImageIds.has(raw.imageRef) ? raw.imageRef : null;

  return {
    id: raw.id,
    category: raw.category,
    label: raw.label,
    description: raw.description,
    epistemicStatus,
    confidence,
    confidenceIsCalibrated: false,
    uncertaintyNote,
    imageRef,
    viewRef: raw.viewRef,
    ...(epistemicAdjustedByServer ? { epistemicAdjustedByServer: true } : {})
  };
}

/**
 * Assembles a fully governed, server-enforced `GarmentVisionAnalysis` from validated provider output
 * and server-verified source image metadata. Guarantees `approvalState: 'pending-review'` and
 * immutable governance invariants regardless of model output.
 */
export function buildValidatedGarmentVisionAnalysis(params: {
  analysisId: string;
  createdAt: string;
  sourceImages: readonly VisionSourceImageProvenance[];
  providerOutput: ValidatedProviderVisionOutput;
  provenance: VisionOperationProvenance;
}): GarmentVisionAnalysis {
  const { analysisId, createdAt, sourceImages, providerOutput, provenance } = params;
  const validImageIds = new Set(sourceImages.map(img => img.imageId));
  const viewCoverage = providerOutput.garmentClassification.viewCoverage;
  const ctx = { validImageIds, viewCoverage };
  const matCtx = { validImageIds, viewCoverage, isMaterialSection: true };

  const dedupLimitations = Array.from(
    new Set([...MANDATORY_VISION_LIMITATIONS, ...providerOutput.limitations])
  );

  return {
    schemaVersion: VISION_SCHEMA_VERSION,
    analysisId,
    status: 'completed',
    createdAt,
    sourceImages,
    garmentClassification: {
      category: sanitizeFinding(providerOutput.garmentClassification.category, ctx),
      probableSubtype: sanitizeFinding(providerOutput.garmentClassification.probableSubtype, ctx),
      viewCoverage
    },
    visualObservations: {
      silhouette: sanitizeFinding(providerOutput.visualObservations.silhouette, ctx),
      proportions: sanitizeFinding(providerOutput.visualObservations.proportions, ctx),
      necklineAndCollar: sanitizeFinding(providerOutput.visualObservations.necklineAndCollar, ctx),
      sleeves: sanitizeFinding(providerOutput.visualObservations.sleeves, ctx),
      garmentLength: sanitizeFinding(providerOutput.visualObservations.garmentLength, ctx)
    },
    constructionInterpretation: {
      visibleSeams: providerOutput.constructionInterpretation.visibleSeams.map(f => sanitizeFinding(f, ctx)),
      closuresAndFastenings: providerOutput.constructionInterpretation.closuresAndFastenings.map(f =>
        sanitizeFinding(f, ctx)
      ),
      pockets: providerOutput.constructionInterpretation.pockets.map(f => sanitizeFinding(f, ctx)),
      decorativeElements: providerOutput.constructionInterpretation.decorativeElements.map(f =>
        sanitizeFinding(f, ctx)
      ),
      hiddenConstructionNote: providerOutput.constructionInterpretation.hiddenConstructionNote
    },
    materialsAppearance: {
      visibleTexture: sanitizeFinding(providerOutput.materialsAppearance.visibleTexture, matCtx),
      drapeImpression: sanitizeFinding(providerOutput.materialsAppearance.drapeImpression, matCtx),
      sheenAndWeightImpression: sanitizeFinding(
        providerOutput.materialsAppearance.sheenAndWeightImpression,
        matCtx
      ),
      compositionDisclosure:
        'Visual surface appearance only. Exact fiber composition, GSM weight, and stretch properties cannot be established from imagery alone.'
    },
    colorAndPattern: {
      primaryColor: sanitizeFinding(providerOutput.colorAndPattern.primaryColor, ctx),
      secondaryColors: providerOutput.colorAndPattern.secondaryColors.map(f => sanitizeFinding(f, ctx)),
      patternAndSurface: sanitizeFinding(providerOutput.colorAndPattern.patternAndSurface, ctx),
      suggestedColorHex: providerOutput.colorAndPattern.suggestedColorHex
    },
    designFeatures: providerOutput.designFeatures.map(f => sanitizeFinding(f, ctx)),
    uncertainties: providerOutput.uncertainties,
    limitations: dedupLimitations,
    provenance,
    // Hard-enforced approval boundary: every new vision analysis starts pending designer review
    approvalState: 'pending-review',
    governance: SERVER_VISION_GOVERNANCE_INVARIANTS
  };
}
