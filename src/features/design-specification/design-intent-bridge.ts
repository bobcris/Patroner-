/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C2 — Design Intent, Fabric Mechanics & Epistemic Specification Bridge.
 *
 * Pure domain module connecting Creative Studio concepts, Design Specification,
 * canonical six-fabric catalog (`fabric-catalog-bridge.ts`), and `ease-engine.ts`:
 *  1. Structured 7-category construction feature bindings (`closure`, `waistband`,
 *     `pocket`, `hem`, `dart`, `vent`, `neckline`) mapped conservatively to real
 *     pattern piece codes and seam roles without inventing unsupported geometry.
 *  2. Epistemic provenance patch for Creative Studio → Pattern Atelier promotion,
 *     preserving `isApproved: false` and `approvalState: 'draft'`, never upgrading
 *     AI/demonstration claims to `user-approved`.
 *  3. Inspectable pre-promotion epistemic checklist (`PromotionEpistemicChecklist`).
 *  4. Fabric mechanics & fabric-adapted ease clarity summary (`FabricEaseClaritySummary`)
 *     distinctly disclosing illustrative priors vs laboratory-tested properties.
 */

import type {
  BodyMeasurements,
  DesignSpecification,
  GarmentCategory,
  GarmentConstructionFeature,
  PatternPiece,
  SleeveEaseStrategy
} from '../../types';
import {
  calculateCompleteGarmentEase,
  calculateFabricAdaptedSleeveCapEase
} from '../../engine/fabric/ease-engine';
import { getApplicableEaseGirthsForCategory } from '../../engine/production/production-workspace-bundle';
import { getBridgedFabricById } from '../../domain/design/fabric-catalog-bridge';
import type {
  AiConceptCandidate,
  AiEpistemicTag,
  PromotionFieldSelection,
  StructuredConceptAttributes
} from '../creative-studio/types';
import {
  CONSTRUCTION_FEATURE_CATEGORIES,
  createWpCAuthorityPosture,
  WP_C_CONTRACTS_SCHEMA_VERSION,
  type ConstructionFeatureBinding,
  type ConstructionFeatureCategory,
  type DesignFieldOriginCategory,
  type FabricEaseClaritySummary,
  type FabricEaseDimensionClarity,
  type PromotionEpistemicChecklist,
  type PromotionEpistemicChecklistItem
} from '../pattern-workspace/contracts/wp-c-shared-contracts';

export type SpecFieldProvenanceValue = NonNullable<DesignSpecification['fieldProvenance']>[string];

// ---------------------------------------------------------------------------
// 1. Structured 7-Category Construction Feature Bindings
// ---------------------------------------------------------------------------

interface CategoryBindingTemplate {
  readonly defaultSeamRoles: readonly string[];
  readonly pieceKeywords: readonly string[];
  readonly advisoryEngineeringNote: string;
}

const FEATURE_CATEGORY_TEMPLATES: Readonly<
  Record<ConstructionFeatureCategory, CategoryBindingTemplate>
> = {
  closure: {
    defaultSeamRoles: ['center-back', 'center-front', 'side-seam'],
    pieceKeywords: ['back', 'front', 'bodice', 'skirt'],
    advisoryEngineeringNote:
      'Closure placement requires matching seam allowance clearance, zipper/placket notch alignment, and reinforcement interfacing.'
  },
  waistband: {
    defaultSeamRoles: ['waist', 'waistband-join'],
    pieceKeywords: ['waist', 'front', 'back', 'skirt'],
    advisoryEngineeringNote:
      'Waistband attachment governs waist ease distribution, straight-grain stability, and center/side balance notches.'
  },
  pocket: {
    defaultSeamRoles: ['side-seam', 'internal-placement'],
    pieceKeywords: ['front', 'side', 'skirt', 'bodice'],
    advisoryEngineeringNote:
      'Pocket openings require stay-tape reinforcement and verified internal placement or side-seam notch anchors.'
  },
  hem: {
    defaultSeamRoles: ['hem'],
    pieceKeywords: ['front', 'back', 'sleeve', 'skirt', 'bodice'],
    advisoryEngineeringNote:
      'Hem allowance interacts with silhouette flare; deep turn-up foldback reflection remains unassessed in client TS.'
  },
  dart: {
    defaultSeamRoles: ['dart-leg', 'waist', 'side-seam', 'shoulder'],
    pieceKeywords: ['front', 'back', 'bodice', 'skirt'],
    advisoryEngineeringNote:
      'Dart intake governs 3D shaping and must preserve paired leg length symmetry and apex backoff clearance.'
  },
  vent: {
    defaultSeamRoles: ['center-back', 'hem'],
    pieceKeywords: ['back', 'skirt', 'sleeve'],
    advisoryEngineeringNote:
      'Vent/slit extensions require asymmetric overlap allowance and stress-point reinforcement stitching.'
  },
  neckline: {
    defaultSeamRoles: ['neckline', 'shoulder'],
    pieceKeywords: ['front', 'back', 'bodice'],
    advisoryEngineeringNote:
      'Neckline contour requires stay-stitching along bias curves and facing/collar seam compatibility verification.'
  }
};

export const FEATURE_CATEGORY_LABELS: Readonly<Record<ConstructionFeatureCategory, string>> = {
  closure: 'Closure (Zipper / Buttons / Placket)',
  waistband: 'Waistband / Waist Finish',
  pocket: 'Pocket',
  hem: 'Hem & Turn-Up',
  dart: 'Dart / Shaping',
  vent: 'Vent / Slit',
  neckline: 'Neckline / Collar Edge'
};

export function isValidConstructionFeatureCategory(
  category: string
): category is ConstructionFeatureCategory {
  return (CONSTRUCTION_FEATURE_CATEGORIES as readonly string[]).includes(category);
}

function mapFieldProvenanceToOrigin(prov?: SpecFieldProvenanceValue): DesignFieldOriginCategory {
  switch (prov) {
    case 'user-approved':
      return 'user-approved';
    case 'explicit-value':
    case 'user-measured':
      return 'user-authored';
    case 'ai-proposed':
      return 'ai-proposed';
    case 'system-derived':
      return 'system-derived';
    case 'approved-project-default':
    default:
      return 'baseline-derived';
  }
}

/**
 * Projects `DesignSpecification.constructionFeatures` into structured engineering bindings
 * matched conservatively against actual drafted piece codes (never fabricates piece codes).
 */
export function buildStructuredFeatureBindings(
  spec: DesignSpecification,
  pieces: readonly Pick<PatternPiece, 'id' | 'pieceCode' | 'name' | 'seams'>[] = []
): readonly ConstructionFeatureBinding[] {
  const featuresOrigin = mapFieldProvenanceToOrigin(spec.fieldProvenance?.constructionFeatures);

  return spec.constructionFeatures.map((feature: GarmentConstructionFeature) => {
    const safeCategory: ConstructionFeatureCategory = isValidConstructionFeatureCategory(
      feature.category
    )
      ? feature.category
      : 'closure';
    const template = FEATURE_CATEGORY_TEMPLATES[safeCategory];
    const searchText = `${feature.name} ${feature.description} ${feature.patternImpact}`.toLowerCase();

    const matchedPieceCodes = new Set<string>();
    const matchedSeamRoles = new Set<string>();

    for (const piece of pieces) {
      const pieceText = `${piece.pieceCode} ${piece.name}`.toLowerCase();
      const explicitPieceMention =
        (searchText.includes('front') && pieceText.includes('front')) ||
        (searchText.includes('back') && pieceText.includes('back')) ||
        (searchText.includes('sleeve') && pieceText.includes('sleeve')) ||
        (searchText.includes('waistband') && pieceText.includes('waist')) ||
        (searchText.includes('collar') && pieceText.includes('collar'));

      const categoryPieceMatch = template.pieceKeywords.some(k => pieceText.includes(k));

      if (explicitPieceMention || categoryPieceMatch) {
        matchedPieceCodes.add(piece.pieceCode);
      }

      for (const seam of piece.seams ?? []) {
        const seamLower = seam.name.toLowerCase();
        for (const role of template.defaultSeamRoles) {
          const roleToken = role.replace(/-/g, ' ');
          if (seamLower.includes(roleToken) || seamLower.includes(role)) {
            matchedSeamRoles.add(role);
            matchedPieceCodes.add(piece.pieceCode);
          }
        }
      }
    }

    // If no live seam names matched on pieces, expose declared canonical seam roles for category
    if (matchedSeamRoles.size === 0) {
      for (const role of template.defaultSeamRoles) {
        matchedSeamRoles.add(role);
      }
    }

    return {
      featureId: feature.id,
      category: safeCategory,
      name: feature.name,
      description: feature.description,
      patternImpact: feature.patternImpact,
      targetPieceCodes: Array.from(matchedPieceCodes),
      seamRoles: Array.from(matchedSeamRoles),
      provenance: featuresOrigin,
      advisoryEngineeringNote: template.advisoryEngineeringNote
    };
  });
}

// ---------------------------------------------------------------------------
// 2. Epistemic Promotion Provenance Patch & Pre-Promotion Checklist
// ---------------------------------------------------------------------------

export interface BuildPromotionEpistemicInput {
  readonly currentSpec: DesignSpecification;
  readonly concept: StructuredConceptAttributes;
  readonly selection: PromotionFieldSelection;
  readonly sourceCandidate?: AiConceptCandidate | null;
  readonly referencedAssetIds?: readonly string[];
}

function findCandidateClaimForField(
  candidate: AiConceptCandidate | null | undefined,
  fieldAliases: readonly string[]
): { tag: AiEpistemicTag; rationale: string } | null {
  if (!candidate || !candidate.epistemicClaims.length) return null;
  const normalizedAliases = fieldAliases.map(a => a.toLowerCase());
  const claim = candidate.epistemicClaims.find(c => {
    const f = c.field.toLowerCase();
    return normalizedAliases.some(alias => f === alias || f.includes(alias));
  });
  return claim ? { tag: claim.tag, rationale: claim.rationale } : null;
}

function classifyPromotedFieldOrigin(options: {
  readonly selected: boolean;
  readonly candidateMatchesValue: boolean;
  readonly candidate?: AiConceptCandidate | null;
  readonly claimTag?: AiEpistemicTag | null;
  readonly existingProvenance?: SpecFieldProvenanceValue;
}): {
  readonly originCategory: DesignFieldOriginCategory;
  readonly mappedSpecFieldProvenance: SpecFieldProvenanceValue;
  readonly requiresDesignerReview: boolean;
  readonly rationale: string;
} {
  const { selected, candidateMatchesValue, candidate, claimTag, existingProvenance } = options;

  if (!selected) {
    const preserved: SpecFieldProvenanceValue = existingProvenance ?? 'approved-project-default';
    return {
      originCategory: mapFieldProvenanceToOrigin(preserved),
      mappedSpecFieldProvenance: preserved,
      requiresDesignerReview: preserved === 'ai-proposed',
      rationale: 'Not selected for promotion; retained from existing Design Specification.'
    };
  }

  if (candidate && candidateMatchesValue) {
    if (
      candidate.operationOutcome === 'demonstration-result' ||
      claimTag === 'DEMONSTRATION_SYNTHESIS'
    ) {
      return {
        originCategory: 'demonstration-synthesis',
        mappedSpecFieldProvenance: 'ai-proposed',
        requiresDesignerReview: true,
        rationale:
          'Matches unverified local demonstration synthesis candidate; recorded as ai-proposed and requires explicit designer review.'
      };
    }
    return {
      originCategory: 'ai-proposed',
      mappedSpecFieldProvenance: 'ai-proposed',
      requiresDesignerReview: true,
      rationale:
        claimTag === 'OBSERVED_VISIBLE'
          ? 'Observed from reference board via AI concept candidate; still requires explicit designer verification before approval.'
          : 'Proposed by AI concept candidate; recorded as ai-proposed and never auto-approved.'
    };
  }

  return {
    originCategory: 'user-authored',
    mappedSpecFieldProvenance: 'explicit-value',
    requiresDesignerReview: false,
    rationale: 'Authored or edited directly by the designer in Creative Studio before promotion.'
  };
}

/**
 * Builds the inspectable pre-promotion epistemic checklist shown inside `PromoteToAtelierModal`.
 */
export function buildEngineeringIntentChecklist(
  input: BuildPromotionEpistemicInput
): PromotionEpistemicChecklist {
  const { currentSpec, concept, selection, sourceCandidate } = input;
  const referencedAssetIds = Array.from(
    new Set([
      ...(input.referencedAssetIds ?? []),
      ...(sourceCandidate?.referencedAssetIds ?? [])
    ])
  );

  const fabricEntry = getBridgedFabricById(concept.fabricId);

  const rawDefs: Array<{
    fieldKey: string;
    label: string;
    selected: boolean;
    valueSummary: string;
    candidateMatchesValue: boolean;
    claimAliases: readonly string[];
  }> = [
    {
      fieldKey: 'name',
      label: 'Design Title',
      selected: selection.includeTitle,
      valueSummary: selection.includeTitle
        ? concept.title.trim() || currentSpec.name
        : currentSpec.name,
      candidateMatchesValue: Boolean(sourceCandidate && sourceCandidate.title.trim() === concept.title.trim()),
      claimAliases: ['title', 'name']
    },
    {
      fieldKey: 'prompt',
      label: 'Design Brief / Prompt',
      selected: selection.includePrompt,
      valueSummary: selection.includePrompt
        ? (concept.creativeBrief.trim() || currentSpec.prompt).slice(0, 100)
        : currentSpec.prompt.slice(0, 100),
      candidateMatchesValue: Boolean(
        sourceCandidate && sourceCandidate.summary.trim() === concept.creativeBrief.trim()
      ),
      claimAliases: ['prompt', 'brief', 'summary']
    },
    {
      fieldKey: 'garmentCategory',
      label: 'Garment Category & Silhouette',
      selected: selection.includeCategoryAndSilhouette,
      valueSummary: selection.includeCategoryAndSilhouette
        ? `${concept.garmentCategory} / ${concept.silhouette}`
        : `${currentSpec.garmentCategory} / ${currentSpec.silhouette}`,
      candidateMatchesValue: Boolean(
        sourceCandidate &&
          sourceCandidate.garmentCategory === concept.garmentCategory &&
          sourceCandidate.silhouette === concept.silhouette
      ),
      claimAliases: ['garmentcategory', 'category', 'silhouette']
    },
    {
      fieldKey: 'fabric',
      label: 'Textile Selection',
      selected: selection.includeFabric,
      valueSummary: selection.includeFabric
        ? `${fabricEntry?.baseFabric.name ?? concept.fabricId} (${fabricEntry?.evidenceTierLabel ?? 'Unverified'})`
        : currentSpec.fabric.name,
      candidateMatchesValue: Boolean(sourceCandidate && sourceCandidate.fabricId === concept.fabricId),
      claimAliases: ['fabric', 'fabricid', 'material', 'textile']
    },
    {
      fieldKey: 'color',
      label: 'Colorway',
      selected: selection.includeColor,
      valueSummary: selection.includeColor
        ? `${concept.colorName} (${concept.colorHex})`
        : `${currentSpec.color.name} (${currentSpec.color.hex})`,
      candidateMatchesValue: Boolean(
        sourceCandidate &&
          sourceCandidate.colorHex.toLowerCase() === concept.colorHex.toLowerCase()
      ),
      claimAliases: ['color', 'colorway']
    },
    {
      fieldKey: 'easeProfile',
      label: 'Ease Profile',
      selected: selection.includeEaseProfile,
      valueSummary: selection.includeEaseProfile ? concept.easeProfile : currentSpec.easeProfile,
      candidateMatchesValue: Boolean(sourceCandidate && sourceCandidate.easeProfile === concept.easeProfile),
      claimAliases: ['ease', 'easeprofile', 'fit']
    },
    {
      fieldKey: 'lengthCm',
      label: 'Target Garment Length',
      selected: selection.includeTargetLength,
      valueSummary: `${selection.includeTargetLength ? Math.max(25, Math.min(180, Math.round(concept.lengthCm))) : currentSpec.lengthCm} cm`,
      candidateMatchesValue: Boolean(
        sourceCandidate && Math.round(sourceCandidate.lengthCm) === Math.round(concept.lengthCm)
      ),
      claimAliases: ['length', 'lengthcm']
    },
    {
      fieldKey: 'constructionFeatures',
      label: 'Construction Features',
      selected: selection.includeConstructionFeatures,
      valueSummary: selection.includeConstructionFeatures
        ? `${concept.constructionFeatures.length} feature(s)`
        : `${currentSpec.constructionFeatures.length} retained feature(s)`,
      candidateMatchesValue: Boolean(
        sourceCandidate &&
          sourceCandidate.constructionFeatures.length === concept.constructionFeatures.length &&
          sourceCandidate.constructionFeatures.every(
            (cf, idx) => concept.constructionFeatures[idx]?.name === cf.name
          )
      ),
      claimAliases: ['construction', 'feature', 'closure', 'detail']
    },
    {
      fieldKey: 'designNotes',
      label: 'Construction / Design Notes',
      selected: selection.includeDesignNotes,
      valueSummary: selection.includeDesignNotes
        ? `${concept.constructionNotes.length} studio note(s)`
        : `${currentSpec.designNotes.length} retained note(s)`,
      candidateMatchesValue: Boolean(
        sourceCandidate &&
          sourceCandidate.designNotes.length > 0 &&
          concept.constructionNotes.some(n => sourceCandidate.designNotes.includes(n))
      ),
      claimAliases: ['notes', 'designnotes']
    }
  ];

  const items: PromotionEpistemicChecklistItem[] = rawDefs.map(def => {
    const claim = findCandidateClaimForField(sourceCandidate, def.claimAliases);
    const classified = classifyPromotedFieldOrigin({
      selected: def.selected,
      candidateMatchesValue: def.candidateMatchesValue,
      candidate: sourceCandidate,
      claimTag: claim?.tag ?? null,
      existingProvenance: currentSpec.fieldProvenance?.[def.fieldKey]
    });

    return {
      fieldKey: def.fieldKey,
      label: def.label,
      selectedForPromotion: def.selected,
      originCategory: classified.originCategory,
      mappedSpecFieldProvenance: classified.mappedSpecFieldProvenance,
      valueSummary: def.valueSummary,
      epistemicTag: claim?.tag ?? null,
      requiresDesignerReview: classified.requiresDesignerReview,
      rationale: claim?.rationale ? `${classified.rationale} (${claim.rationale})` : classified.rationale
    };
  });

  const aiOrDemoFieldCount = items.filter(
    i =>
      i.selectedForPromotion &&
      (i.originCategory === 'ai-proposed' || i.originCategory === 'demonstration-synthesis')
  ).length;
  const userAuthoredFieldCount = items.filter(
    i => i.selectedForPromotion && i.originCategory === 'user-authored'
  ).length;
  const baselineRetainedFieldCount = items.filter(i => !i.selectedForPromotion).length;

  return {
    ...createWpCAuthorityPosture(
      'C0_LEGACY_PROTOTYPE_ADVISORY',
      'Promotion creates an UNAPPROVED draft specification (isApproved: false, approvalState: "draft"). AI/demonstration claims remain labeled ai-proposed and never auto-approve.'
    ),
    schemaVersion: WP_C_CONTRACTS_SCHEMA_VERSION,
    resultingIsApproved: false,
    resultingApprovalState: 'draft',
    sourceCandidateId: sourceCandidate?.id ?? null,
    sourceCandidateOutcome: sourceCandidate?.operationOutcome ?? null,
    referencedAssetIds,
    analyzedReferenceImages: Boolean(sourceCandidate?.analyzedReferenceImages),
    items,
    excludedCategories: [
      'AI-inferred body measurements (strictly excluded from promotion)',
      'Reference image pixel dimensions and crop coordinates',
      'Freehand sketches and UNVERIFIED_FREEFORM_OVERLAY notes',
      'Approval signatures, cryptographic hashes, and production-readiness claims'
    ],
    aiOrDemoFieldCount,
    userAuthoredFieldCount,
    baselineRetainedFieldCount
  };
}

/**
 * Builds the `DesignSpecification.fieldProvenance` record for a promoted draft without
 * ever promoting an AI or demonstration field to `user-approved`.
 */
export function buildPromotionProvenancePatch(
  input: BuildPromotionEpistemicInput
): Record<string, SpecFieldProvenanceValue> {
  const checklist = buildEngineeringIntentChecklist(input);
  const nextProvenance: Record<string, SpecFieldProvenanceValue> = {
    ...(input.currentSpec.fieldProvenance ?? {})
  };

  for (const item of checklist.items) {
    // Hard epistemic invariant: promotion NEVER mints 'user-approved'
    const safeProv: SpecFieldProvenanceValue =
      item.selectedForPromotion && item.mappedSpecFieldProvenance === 'user-approved'
        ? 'explicit-value'
        : item.mappedSpecFieldProvenance;

    nextProvenance[item.fieldKey] = safeProv;
    if (item.fieldKey === 'garmentCategory') {
      nextProvenance.silhouette = safeProv;
    }
  }

  return nextProvenance;
}

// ---------------------------------------------------------------------------
// 3. Fabric Mechanics & Fabric-Adapted Ease Clarity Summary
// ---------------------------------------------------------------------------

export interface BuildFabricEaseClarityInput {
  readonly spec: DesignSpecification;
  readonly measurements: BodyMeasurements;
  readonly sleeveEaseStrategy?: SleeveEaseStrategy;
}

/**
 * Computes a complete, honest fabric mechanics & ease clarity summary backed by the
 * unified 6-fabric catalog (`fabric-catalog-bridge.ts`) and `ease-engine.ts`.
 */
export function buildFabricEaseClaritySummary(
  input: BuildFabricEaseClarityInput
): FabricEaseClaritySummary {
  const { spec, measurements, sleeveEaseStrategy = spec.sleeveEaseStrategy ?? 'classic' } = input;
  const bridged = getBridgedFabricById(spec.fabric?.id);
  const enhanced = bridged?.enhancedFabric;

  const garmentCategory: GarmentCategory = spec.garmentCategory;
  const applicableGirths = getApplicableEaseGirthsForCategory(garmentCategory);
  const fabricInput = enhanced ?? spec.fabric;

  const easeByGirth = calculateCompleteGarmentEase(measurements, spec.easeProfile, fabricInput, {
    garmentCategory,
    silhouette: spec.silhouette,
    allowanceForShrinkage: true
  });

  const dimensionLabels: Record<'bust' | 'waist' | 'lowHip', string> = {
    bust: 'Bust Circumference',
    waist: 'Waist Circumference',
    lowHip: 'Low Hip Circumference'
  };

  const dimensions: FabricEaseDimensionClarity[] = applicableGirths.map(dim => {
    const res = easeByGirth[dim];
    if (res.status === 'unavailable') {
      return {
        dimension: dim,
        label: dimensionLabels[dim],
        status: 'unavailable',
        bodyMeasurementCm: res.bodyMeasurementCm,
        baselineMovementEaseCm: res.baselineMovementEaseCm,
        designEaseCm: null,
        stretchDeductionCm: null,
        thicknessAllowanceCm: null,
        totalAppliedEaseCm: null,
        finishedGarmentDimensionCm: null,
        shrinkageCompensationCm: null,
        preShrinkCuttingDimensionCm: null,
        unavailableReason: res.unavailableReason
      };
    }
    return {
      dimension: dim,
      label: dimensionLabels[dim],
      status: 'available',
      bodyMeasurementCm: res.bodyMeasurementCm,
      baselineMovementEaseCm: res.baselineMovementEaseCm,
      designEaseCm: res.designEaseCm,
      stretchDeductionCm: res.stretchDeductionCm,
      thicknessAllowanceCm: res.thicknessAllowanceCm,
      totalAppliedEaseCm: res.totalAppliedEaseCm,
      finishedGarmentDimensionCm: res.finishedGarmentDimensionCm,
      shrinkageCompensationCm: res.shrinkageCompensationCm,
      preShrinkCuttingDimensionCm: res.preShrinkCuttingDimensionCm
    };
  });

  const capEaseRaw =
    garmentCategory === 'bodice'
      ? calculateFabricAdaptedSleeveCapEase(sleeveEaseStrategy, fabricInput)
      : null;

  const warpShrinkPct = enhanced ? Number(enhanced.directional.warp.shrinkagePercent.toFixed(2)) : 0;
  const weftShrinkPct = enhanced ? Number(enhanced.directional.weft.shrinkagePercent.toFixed(2)) : 0;
  const warpStretchPct = enhanced ? Number(enhanced.directional.warp.stretchPercent.toFixed(1)) : 0;
  const weftStretchPct = enhanced ? Number(enhanced.directional.weft.stretchPercent.toFixed(1)) : 0;
  const biasStretchPct = enhanced ? Number(enhanced.directional.bias.stretchPercent.toFixed(1)) : 0;

  return {
    ...createWpCAuthorityPosture(
      'C0_LEGACY_PROTOTYPE_ADVISORY',
      enhanced?.isIllustrativeReference !== false
        ? 'Fabric physical properties are illustrative atelier reference priors (not laboratory-calibrated). Validate via physical swatch shrinkage and stretch testing before production.'
        : 'Fabric properties are advisory only (isCertified: false, isProductionReady: false).'
    ),
    schemaVersion: WP_C_CONTRACTS_SCHEMA_VERSION,
    fabricId: spec.fabric?.id ?? 'unknown',
    fabricName: bridged?.baseFabric.name ?? spec.fabric?.name ?? 'Unknown Fabric',
    composition: bridged?.baseFabric.composition ?? spec.fabric?.composition ?? 'Unspecified',
    gsm: enhanced?.gsm ?? 0,
    thicknessMm: enhanced?.thicknessMm ?? 0,
    warpShrinkagePct: warpShrinkPct,
    weftShrinkagePct: weftShrinkPct,
    warpStretchPct,
    weftStretchPct,
    biasStretchPct,
    moldingFactor: enhanced?.moldingFactor ?? 1.0,
    provenance: enhanced?.provenance ?? 'unverified',
    evidenceTierLabel:
      bridged?.evidenceTierLabel ?? 'Unknown Fabric Record (Unverified — Not Lab-Calibrated)',
    isLaboratoryCalibrated: bridged?.isLaboratoryCalibrated ?? false,
    isIllustrativeReference: enhanced?.isIllustrativeReference ?? true,
    easeProfile: spec.easeProfile,
    dimensions,
    sleeveCapEase: capEaseRaw
      ? {
          strategy: sleeveEaseStrategy,
          baseStrategyEaseCm: capEaseRaw.baseStrategyEaseCm,
          adaptedCapEaseCm: capEaseRaw.adaptedCapEaseCm,
          minCapEaseCm: capEaseRaw.minCapEaseCm,
          maxCapEaseCm: capEaseRaw.maxCapEaseCm,
          moldingFactor: capEaseRaw.moldingFactor,
          crimpCapacityDescription: capEaseRaw.crimpCapacityDescription,
          isCalculationAvailable: capEaseRaw.isCalculationAvailable
        }
      : null,
    handlingNotes: enhanced?.handlingNotes ? [...enhanced.handlingNotes] : [],
    auditWarnings: enhanced?.auditWarnings ? [...enhanced.auditWarnings] : []
  };
}
