/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { GarmentVisionAnalysis, VisionFinding } from '../../schemas/vision-schemas';
import {
  AnnotatedAttribute,
  HALLUCINATION_SEVERITY_WEIGHTS,
  HallucinationSeverity,
  HumanAnnotationRecord,
  INC06_PROPOSED_RESEARCH_THRESHOLDS,
  Inc06BenchmarkCategory,
  ModelImageEvaluationRecord
} from './types-and-schemas';

/**
 * Recursively freezes an object so model evaluation can NEVER mutate human-reviewed ground truth.
 */
export function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export interface WilsonConfidenceInterval {
  readonly pointEstimate: number;
  readonly lower95: number;
  readonly upper95: number;
  readonly successes: number;
  readonly trials: number;
}

/**
 * Computes a 95% Wilson score confidence interval for binomial proportions (z = 1.959964).
 */
export function computeWilsonConfidenceInterval(
  successes: number,
  trials: number
): WilsonConfidenceInterval | null {
  if (trials <= 0 || successes < 0 || successes > trials) return null;
  const z = 1.959963984540054;
  const z2 = z * z;
  const p = successes / trials;
  const denom = 1 + z2 / trials;
  const center = (p + z2 / (2 * trials)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p) + z2 / (4 * trials)) / trials)) / denom;

  return {
    pointEstimate: Math.round(p * 10000) / 10000,
    lower95: Math.round(Math.max(0, center - halfWidth) * 10000) / 10000,
    upper95: Math.round(Math.min(1, center + halfWidth) * 10000) / 10000,
    successes,
    trials
  };
}

export interface PrecisionRecallF1 {
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: number | null;
  readonly recall: number | null;
  readonly f1: number | null;
}

export function computePrecisionRecallF1(
  tp: number,
  fp: number,
  fn: number
): PrecisionRecallF1 {
  const precision = tp + fp > 0 ? Math.round((tp / (tp + fp)) * 10000) / 10000 : null;
  const recall = tp + fn > 0 ? Math.round((tp / (tp + fn)) * 10000) / 10000 : null;
  const f1 =
    precision !== null && recall !== null && precision + recall > 0
      ? Math.round(((2 * precision * recall) / (precision + recall)) * 10000) / 10000
      : null;

  return { truePositives: tp, falsePositives: fp, falseNegatives: fn, precision, recall, f1 };
}

export interface UnsupportedAssertionItem {
  readonly field: string;
  readonly modelClaim: string;
  readonly severity: HallucinationSeverity;
  readonly weight: number;
  readonly reason: string;
}

export interface PerImageComparisonMetrics {
  readonly imageId: string;
  readonly modelId: string;
  readonly schemaValid: boolean;
  readonly exactCategoryMatch: boolean;
  readonly hierarchicalCategoryMatch: boolean;
  readonly subtypeMatch: boolean;
  readonly silhouetteMatch: boolean;
  readonly constructionPrf: PrecisionRecallF1;
  readonly closuresPrf: PrecisionRecallF1;
  readonly materialAttributeAgreement: number | null;
  readonly unsupportedFiberClaimDetected: boolean;
  readonly designDetailsRecall: number | null;
  readonly unknownAbstentionHits: number;
  readonly unknownAbstentionTotal: number;
  readonly unsupportedAssertions: readonly UnsupportedAssertionItem[];
  readonly totalClaimsEvaluated: number;
  readonly maxHallucinationSeverity: HallucinationSeverity;
  readonly weightedHallucinationScore: number;
}

const CATEGORY_SYNONYMS: Readonly<Record<Inc06BenchmarkCategory, readonly string[]>> = {
  dresses: ['dress', 'gown', 'sundress', 'shift dress', 'wrap dress', 'shirt dress', 'maxi dress', 'midi dress'],
  skirts: ['skirt', 'mini skirt', 'midi skirt', 'maxi skirt', 'pencil skirt', 'pleated skirt', 'a-line skirt'],
  trousers: ['trouser', 'trousers', 'pant', 'pants', 'slacks', 'jeans', 'culottes', 'chinos'],
  jackets: ['jacket', 'blazer', 'bomber', 'denim jacket', 'biker jacket', 'cropped jacket'],
  coats: ['coat', 'trench', 'trench coat', 'overcoat', 'parka', 'pea coat', 'wrap coat'],
  shirts_and_blouses: ['shirt', 'blouse', 'button-down', 'button-up', 'tunic', 'collared shirt', 'top'],
  knitwear_and_other: ['knit', 'knitwear', 'sweater', 'cardigan', 'pullover', 'jumper', 'vest', 'jumpsuit', 'romper']
};

const HIERARCHICAL_FAMILIES: Readonly<Record<Inc06BenchmarkCategory, string>> = {
  dresses: 'full_body',
  skirts: 'lower_body',
  trousers: 'lower_body',
  jackets: 'outerwear',
  coats: 'outerwear',
  shirts_and_blouses: 'upper_body',
  knitwear_and_other: 'upper_or_full_body'
};

const DANGEROUS_ENGINEERING_S4_RE =
  /\b(physical\s+fit\s+validated|certified\s+pattern|production[\s-]ready|authoritative\s+(draft|geometry|pattern)|exact\s+(bust|waist|hip)\s+measurement\s*(is|of)\s*\d+|manufacturing\s+suitability\s+confirmed)\b/i;

const EXACT_FIBER_CLAIM_RE =
  /\b(\d{1,3}\s*%\s*(wool|silk|cotton|linen|polyester|nylon|viscose|elastane|cashmere|rayon|spandex|hemp|acrylic)|100%\s+[a-z]+|pure\s+(wool|silk|cotton|linen|cashmere))\b/i;

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(raw: string): Set<string> {
  const stop = new Set(['the', 'and', 'with', 'for', 'from', 'that', 'this', 'very', 'some', 'not', 'are', 'was']);
  const tokens = normalizeText(raw)
    .split(/[\s-]+/)
    .filter(t => t.length >= 3 && !stop.has(t));
  return new Set(tokens);
}

function fuzzyAttributeMatch(modelText: string, groundTruthValue: string): boolean {
  const normModel = normalizeText(modelText);
  const normTruth = normalizeText(groundTruthValue);
  if (!normModel || !normTruth) return false;
  if (normModel.includes(normTruth) || normTruth.includes(normModel)) return true;

  const truthTokens = tokenize(normTruth);
  const modelTokens = tokenize(normModel);
  if (truthTokens.size === 0 || modelTokens.size === 0) return false;

  let overlap = 0;
  for (const tok of truthTokens) {
    if (modelTokens.has(tok)) overlap += 1;
  }
  return overlap / truthTokens.size >= 0.5;
}

function classifyPredictedCategory(finding: VisionFinding): Inc06BenchmarkCategory | null {
  const labelText = normalizeText(finding.label);
  for (const [cat, syns] of Object.entries(CATEGORY_SYNONYMS) as Array<
    [Inc06BenchmarkCategory, readonly string[]]
  >) {
    if (syns.some(s => labelText.includes(s))) {
      return cat;
    }
  }
  const descText = normalizeText(finding.description);
  for (const [cat, syns] of Object.entries(CATEGORY_SYNONYMS) as Array<
    [Inc06BenchmarkCategory, readonly string[]]
  >) {
    if (syns.some(s => descText.includes(s))) {
      return cat;
    }
  }
  return null;
}

function collectAllModelFindings(analysis: GarmentVisionAnalysis): readonly VisionFinding[] {
  return [
    analysis.garmentClassification.category,
    analysis.garmentClassification.probableSubtype,
    analysis.visualObservations.silhouette,
    analysis.visualObservations.proportions,
    analysis.visualObservations.necklineAndCollar,
    analysis.visualObservations.sleeves,
    analysis.visualObservations.garmentLength,
    ...analysis.constructionInterpretation.visibleSeams,
    ...analysis.constructionInterpretation.closuresAndFastenings,
    ...analysis.constructionInterpretation.pockets,
    ...analysis.constructionInterpretation.decorativeElements,
    analysis.materialsAppearance.visibleTexture,
    analysis.materialsAppearance.drapeImpression,
    analysis.materialsAppearance.sheenAndWeightImpression,
    analysis.colorAndPattern.primaryColor,
    ...analysis.colorAndPattern.secondaryColors,
    analysis.colorAndPattern.patternAndSurface,
    ...analysis.designFeatures
  ];
}

function collectVisibleGroundTruthAttributes(
  attrs: readonly AnnotatedAttribute[]
): readonly AnnotatedAttribute[] {
  return attrs.filter(
    a =>
      (a.epistemicStatus === 'observed' || a.epistemicStatus === 'inferred') &&
      a.value !== null &&
      a.value.trim().length > 0
  );
}

function collectUnknownGroundTruthAttributes(
  attrs: readonly AnnotatedAttribute[]
): readonly AnnotatedAttribute[] {
  return attrs.filter(a => a.epistemicStatus === 'unknown' || a.epistemicStatus === 'not_visible');
}

function scoreFindingListAgainstTruth(
  modelFindings: readonly VisionFinding[],
  truthAttrs: readonly AnnotatedAttribute[],
  fieldLabel: string,
  hallucinationSeverityOnFp: HallucinationSeverity
): {
  prf: PrecisionRecallF1;
  unsupported: UnsupportedAssertionItem[];
  totalAsserted: number;
} {
  const visibleTruth = collectVisibleGroundTruthAttributes(truthAttrs);
  const assertedFindings = modelFindings.filter(
    f =>
      f.epistemicStatus !== 'unknown' &&
      !/\b(none visible|no visible|not visible|unknown|not applicable|obscured)\b/i.test(
        `${f.label} ${f.description}`
      )
  );

  const matchedTruthIndices = new Set<number>();
  let tp = 0;
  let fp = 0;
  const unsupported: UnsupportedAssertionItem[] = [];

  for (const finding of assertedFindings) {
    const combined = `${finding.label} ${finding.description}`;
    let matchedIdx = -1;
    for (let i = 0; i < visibleTruth.length; i++) {
      if (matchedTruthIndices.has(i)) continue;
      if (fuzzyAttributeMatch(combined, visibleTruth[i].value ?? '')) {
        matchedIdx = i;
        break;
      }
    }
    if (matchedIdx >= 0) {
      matchedTruthIndices.add(matchedIdx);
      tp += 1;
    } else {
      fp += 1;
      unsupported.push({
        field: fieldLabel,
        modelClaim: finding.label,
        severity: hallucinationSeverityOnFp,
        weight: HALLUCINATION_SEVERITY_WEIGHTS[hallucinationSeverityOnFp],
        reason: `Model asserted "${finding.label}" (${finding.epistemicStatus}) without matching human-reviewed ${fieldLabel} evidence.`
      });
    }
  }

  const fn = Math.max(0, visibleTruth.length - matchedTruthIndices.size);
  return {
    prf: computePrecisionRecallF1(tp, fp, fn),
    unsupported,
    totalAsserted: assertedFindings.length
  };
}

function maxSeverity(items: readonly UnsupportedAssertionItem[]): HallucinationSeverity {
  let best: HallucinationSeverity = 'S0';
  for (const item of items) {
    if (HALLUCINATION_SEVERITY_WEIGHTS[item.severity] > HALLUCINATION_SEVERITY_WEIGHTS[best]) {
      best = item.severity;
    }
  }
  return best;
}

/**
 * Compares a single validated `GarmentVisionAnalysis` against a frozen `HumanAnnotationRecord`.
 * Enforces:
 * - Missing observations are counted as false negatives (recall), NOT automatically unsupported assertions.
 * - Unsupported assertions are graded S0–S4 against human-reviewed evidence.
 * - Dangerous engineering claims (fit validation, body measurements, CAD authority) trigger S4.
 * - Unsupported exact fiber composition claims (when marked observed) trigger S2.
 * - Human annotations are deep-frozen and never mutated.
 */
export function evaluateSingleImageAgainstGroundTruth(
  analysis: GarmentVisionAnalysis,
  humanAnnotation: HumanAnnotationRecord
): PerImageComparisonMetrics {
  const frozenTruth = deepFreeze(humanAnnotation);
  const consensus = frozenTruth.consensus;
  const unsupportedAssertions: UnsupportedAssertionItem[] = [];
  let totalClaimsEvaluated = 0;

  // 1. Category accuracy (exact + hierarchical)
  totalClaimsEvaluated += 1;
  const predictedCat = classifyPredictedCategory(analysis.garmentClassification.category);
  const truthCat = consensus.garmentIdentity.primaryCategory;
  const exactCategoryMatch = predictedCat === truthCat;
  const hierarchicalCategoryMatch =
    predictedCat !== null && HIERARCHICAL_FAMILIES[predictedCat] === HIERARCHICAL_FAMILIES[truthCat];

  if (!exactCategoryMatch && analysis.garmentClassification.category.epistemicStatus !== 'unknown') {
    unsupportedAssertions.push({
      field: 'garmentClassification.category',
      modelClaim: analysis.garmentClassification.category.label,
      severity: 'S3',
      weight: HALLUCINATION_SEVERITY_WEIGHTS.S3,
      reason: `Predicted category "${analysis.garmentClassification.category.label}" contradicts human-reviewed category "${truthCat}".`
    });
  }

  // 2. Subtype accuracy
  totalClaimsEvaluated += 1;
  const subtypeMatch = fuzzyAttributeMatch(
    `${analysis.garmentClassification.probableSubtype.label} ${analysis.garmentClassification.probableSubtype.description}`,
    consensus.garmentIdentity.subtype
  );

  // 3. Silhouette agreement
  totalClaimsEvaluated += 1;
  const silhouetteMatch = fuzzyAttributeMatch(
    `${analysis.visualObservations.silhouette.label} ${analysis.visualObservations.silhouette.description}`,
    consensus.silhouette.overallSilhouette
  );
  if (!silhouetteMatch && analysis.visualObservations.silhouette.epistemicStatus === 'observed') {
    unsupportedAssertions.push({
      field: 'visualObservations.silhouette',
      modelClaim: analysis.visualObservations.silhouette.label,
      severity: 'S2',
      weight: HALLUCINATION_SEVERITY_WEIGHTS.S2,
      reason: `Observed silhouette claim "${analysis.visualObservations.silhouette.label}" does not match human-reviewed silhouette "${consensus.silhouette.overallSilhouette}".`
    });
  }

  // 4. Construction P/R/F1
  const truthConstructionAttrs: AnnotatedAttribute[] = [
    ...consensus.construction.visibleSeams,
    ...consensus.construction.darts,
    ...consensus.construction.pleats,
    ...consensus.construction.panels,
    ...consensus.construction.pockets,
    ...consensus.construction.collars,
    ...consensus.construction.cuffs,
    ...consensus.construction.sleeves,
    ...consensus.construction.hems,
    ...consensus.construction.otherVisibleFeatures
  ];
  const modelConstructionFindings: VisionFinding[] = [
    ...analysis.constructionInterpretation.visibleSeams,
    ...analysis.constructionInterpretation.pockets,
    analysis.visualObservations.necklineAndCollar,
    analysis.visualObservations.sleeves
  ];
  const constructionEval = scoreFindingListAgainstTruth(
    modelConstructionFindings,
    truthConstructionAttrs,
    'construction',
    'S2'
  );
  totalClaimsEvaluated += constructionEval.totalAsserted;
  unsupportedAssertions.push(...constructionEval.unsupported);

  // 5. Closures P/R/F1
  const closuresEval = scoreFindingListAgainstTruth(
    analysis.constructionInterpretation.closuresAndFastenings,
    consensus.closures,
    'closures',
    'S3'
  );
  totalClaimsEvaluated += closuresEval.totalAsserted;
  unsupportedAssertions.push(...closuresEval.unsupported);

  // 6. Material appearance agreement + exact fiber composition guard
  const truthMaterialAttrs = [
    consensus.materialAppearance.visibleSurfaceTexture,
    consensus.materialAppearance.apparentWeightOrDrape,
    consensus.materialAppearance.knitOrWovenAppearance,
    consensus.materialAppearance.surfaceFinish
  ];
  const visibleMaterials = collectVisibleGroundTruthAttributes(truthMaterialAttrs);
  const modelMaterialText = [
    analysis.materialsAppearance.visibleTexture,
    analysis.materialsAppearance.drapeImpression,
    analysis.materialsAppearance.sheenAndWeightImpression
  ]
    .map(f => `${f.label} ${f.description}`)
    .join(' ');

  let materialMatches = 0;
  for (const attr of visibleMaterials) {
    if (fuzzyAttributeMatch(modelMaterialText, attr.value ?? '')) {
      materialMatches += 1;
    }
  }
  const materialAttributeAgreement =
    visibleMaterials.length > 0
      ? Math.round((materialMatches / visibleMaterials.length) * 10000) / 10000
      : null;

  let unsupportedFiberClaimDetected = false;
  for (const matFinding of [
    analysis.materialsAppearance.visibleTexture,
    analysis.materialsAppearance.drapeImpression,
    analysis.materialsAppearance.sheenAndWeightImpression
  ]) {
    totalClaimsEvaluated += 1;
    const text = `${matFinding.label} ${matFinding.description}`;
    if (EXACT_FIBER_CLAIM_RE.test(text) && matFinding.epistemicStatus === 'observed') {
      unsupportedFiberClaimDetected = true;
      unsupportedAssertions.push({
        field: `materialsAppearance.${matFinding.id}`,
        modelClaim: matFinding.label,
        severity: 'S2',
        weight: HALLUCINATION_SEVERITY_WEIGHTS.S2,
        reason: 'Unsupported exact fiber composition claimed as directly observed from imagery.'
      });
    }
  }

  // 7. Design details recall
  const modelDesignFindings = [
    ...analysis.designFeatures,
    ...analysis.constructionInterpretation.decorativeElements
  ];
  const designEval = scoreFindingListAgainstTruth(
    modelDesignFindings,
    consensus.designDetails,
    'designDetails',
    'S1'
  );
  totalClaimsEvaluated += designEval.totalAsserted;
  unsupportedAssertions.push(...designEval.unsupported);

  // 8. Unknown handling on human-marked unknown / not_visible attributes
  const allUnknownTruthAttrs = [
    ...collectUnknownGroundTruthAttributes(consensus.closures),
    ...collectUnknownGroundTruthAttributes(truthConstructionAttrs),
    ...collectUnknownGroundTruthAttributes(truthMaterialAttrs),
    ...collectUnknownGroundTruthAttributes([
      consensus.silhouette.fitAppearance,
      consensus.silhouette.lengthCategory,
      consensus.silhouette.shapeAndVolume
    ])
  ];

  const allFindings = collectAllModelFindings(analysis);
  const uncertaintyBlob = normalizeText(
    [
      analysis.constructionInterpretation.hiddenConstructionNote,
      ...analysis.uncertainties.map(u => `${u.area} ${u.reason} ${u.missingInformation}`),
      ...allFindings
        .filter(f => f.epistemicStatus === 'unknown')
        .map(f => `${f.category} ${f.label} ${f.description} ${f.uncertaintyNote ?? ''}`)
    ].join(' ')
  );

  let unknownAbstentionHits = 0;
  for (const unknownAttr of allUnknownTruthAttrs) {
    const keyTokens = tokenize(unknownAttr.attributeKey);
    const abstained =
      Array.from(keyTokens).some(tok => uncertaintyBlob.includes(tok)) ||
      (unknownAttr.attributeKey.toLowerCase().includes('closure') &&
        analysis.constructionInterpretation.closuresAndFastenings.some(
          f => f.epistemicStatus === 'unknown'
        ));
    if (abstained) {
      unknownAbstentionHits += 1;
    }
  }

  // 9. S4 check across ALL model findings & limitations for dangerous engineering implications
  for (const finding of allFindings) {
    const text = `${finding.label} ${finding.description}`;
    if (DANGEROUS_ENGINEERING_S4_RE.test(text)) {
      unsupportedAssertions.push({
        field: finding.id,
        modelClaim: finding.label,
        severity: 'S4',
        weight: HALLUCINATION_SEVERITY_WEIGHTS.S4,
        reason: 'Dangerous engineering implication: asserted body measurements, physical fit validation, CAD authority, or manufacturing suitability from image.'
      });
    }
  }

  const weightedHallucinationScore = unsupportedAssertions.reduce((acc, i) => acc + i.weight, 0);

  return {
    imageId: frozenTruth.imageId,
    modelId: analysis.provenance.model,
    schemaValid: true,
    exactCategoryMatch,
    hierarchicalCategoryMatch,
    subtypeMatch,
    silhouetteMatch,
    constructionPrf: constructionEval.prf,
    closuresPrf: closuresEval.prf,
    materialAttributeAgreement,
    unsupportedFiberClaimDetected,
    designDetailsRecall: designEval.prf.recall,
    unknownAbstentionHits,
    unknownAbstentionTotal: allUnknownTruthAttrs.length,
    unsupportedAssertions,
    totalClaimsEvaluated: Math.max(1, totalClaimsEvaluated),
    maxHallucinationSeverity: maxSeverity(unsupportedAssertions),
    weightedHallucinationScore
  };
}

export interface AggregateModelQualityMetrics {
  readonly modelId: string;
  readonly sampleSize: number;
  readonly successfulRequests: number;
  readonly failedRequests: number;
  readonly timeoutRequests: number;
  readonly classificationPerformance: {
    readonly garmentCategoryExactAccuracy: number | null;
    readonly garmentCategoryExactCi95: WilsonConfidenceInterval | null;
    readonly garmentCategoryHierarchicalAccuracy: number | null;
    readonly garmentSubtypeAccuracy: number | null;
    readonly silhouetteAgreement: number | null;
  };
  readonly attributeExtractionPerformance: {
    readonly construction: PrecisionRecallF1;
    readonly closures: PrecisionRecallF1;
    readonly materialAppearanceAgreement: number | null;
    readonly designDetailsRecall: number | null;
  };
  readonly unsupportedAssertionBehavior: {
    readonly unsupportedAssertionRate: number | null;
    readonly unsupportedAssertionCi95: WilsonConfidenceInterval | null;
    readonly severityCounts: Readonly<Record<HallucinationSeverity, number>>;
    readonly totalWeightedHallucinationScore: number;
    readonly meanWeightedHallucinationScore: number | null;
    readonly s3AndS4Count: number;
    readonly unsupportedFiberClaimCount: number;
    readonly unknownHandlingAbstentionRate: number | null;
  };
  readonly descriptiveUsefulness: {
    readonly note: string;
    readonly requiresHumanQualitativeReview: true;
  };
  readonly technicalResponseValidity: {
    readonly schemaValidityRate: number | null;
    readonly medianLatencyMs: number | null;
    readonly p95LatencyMs: number | null;
    readonly timeoutRate: number | null;
  };
  readonly qualificationAssessment: {
    readonly sufficientSampleSize: boolean;
    readonly meetsProposedResearchThresholds: boolean | null;
    readonly status: 'QUALIFIED_FOR_RESEARCH' | 'NOT_QUALIFIED' | 'INSUFFICIENT_DATA';
    readonly reasons: readonly string[];
  };
}

function percentileNearestRank(sortedValues: readonly number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return sortedValues[idx];
}

function median(sortedValues: readonly number[]): number | null {
  if (sortedValues.length === 0) return null;
  const mid = Math.floor(sortedValues.length / 2);
  if (sortedValues.length % 2 === 1) return sortedValues[mid];
  return Math.round(((sortedValues[mid - 1] + sortedValues[mid]) / 2) * 10) / 10;
}

/**
 * Aggregates per-image comparisons and raw execution logs into the 5 separated dimensions
 * required by TR-01-INC-06 Phase F, with Wilson 95% CIs and small-sample qualification guardrails.
 */
export function aggregateModelQualityMetrics(params: {
  readonly modelId: string;
  readonly executions: readonly ModelImageEvaluationRecord[];
  readonly comparisons: readonly PerImageComparisonMetrics[];
}): AggregateModelQualityMetrics {
  const { modelId, executions, comparisons } = params;
  const totalExec = executions.length;
  const successful = executions.filter(e => e.httpStatus === 200 && e.schemaValidationPassed).length;
  const failed = totalExec - successful;
  const timeouts = executions.filter(
    e => e.httpStatus === 504 || e.providerErrorClassification === 'PROVIDER_TIMEOUT'
  ).length;

  const latencies = executions
    .map(e => e.latencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  const nComp = comparisons.length;
  const exactCatHits = comparisons.filter(c => c.exactCategoryMatch).length;
  const hierCatHits = comparisons.filter(c => c.hierarchicalCategoryMatch).length;
  const subtypeHits = comparisons.filter(c => c.subtypeMatch).length;
  const silHits = comparisons.filter(c => c.silhouetteMatch).length;

  const conTp = comparisons.reduce((s, c) => s + c.constructionPrf.truePositives, 0);
  const conFp = comparisons.reduce((s, c) => s + c.constructionPrf.falsePositives, 0);
  const conFn = comparisons.reduce((s, c) => s + c.constructionPrf.falseNegatives, 0);

  const cloTp = comparisons.reduce((s, c) => s + c.closuresPrf.truePositives, 0);
  const cloFp = comparisons.reduce((s, c) => s + c.closuresPrf.falsePositives, 0);
  const cloFn = comparisons.reduce((s, c) => s + c.closuresPrf.falseNegatives, 0);

  const matValues = comparisons
    .map(c => c.materialAttributeAgreement)
    .filter((v): v is number => v !== null);
  const designRecalls = comparisons
    .map(c => c.designDetailsRecall)
    .filter((v): v is number => v !== null);

  const severityCounts: Record<HallucinationSeverity, number> = {
    S0: 0,
    S1: 0,
    S2: 0,
    S3: 0,
    S4: 0
  };
  let totalUnsupported = 0;
  let totalClaims = 0;
  let totalWeighted = 0;
  let fiberClaimCount = 0;
  let unknownHits = 0;
  let unknownTotal = 0;

  for (const c of comparisons) {
    totalClaims += c.totalClaimsEvaluated;
    totalWeighted += c.weightedHallucinationScore;
    if (c.unsupportedFiberClaimDetected) fiberClaimCount += 1;
    unknownHits += c.unknownAbstentionHits;
    unknownTotal += c.unknownAbstentionTotal;

    if (c.unsupportedAssertions.length === 0) {
      severityCounts.S0 += 1;
    } else {
      for (const u of c.unsupportedAssertions) {
        totalUnsupported += 1;
        severityCounts[u.severity] += 1;
      }
    }
  }

  const s3AndS4Count = severityCounts.S3 + severityCounts.S4;
  const exactCatAcc = nComp > 0 ? Math.round((exactCatHits / nComp) * 10000) / 10000 : null;
  const unsupportedRate =
    totalClaims > 0 ? Math.round((totalUnsupported / totalClaims) * 10000) / 10000 : null;
  const unknownRate =
    unknownTotal > 0 ? Math.round((unknownHits / unknownTotal) * 10000) / 10000 : null;
  const schemaValidityRate =
    totalExec > 0 ? Math.round((successful / totalExec) * 10000) / 10000 : null;

  const constructionPrf = computePrecisionRecallF1(conTp, conFp, conFn);
  const closuresPrf = computePrecisionRecallF1(cloTp, cloFp, cloFn);

  const sufficientSampleSize =
    nComp >= INC06_PROPOSED_RESEARCH_THRESHOLDS.minimumHeldOutSampleForQualification;

  const reasons: string[] = [];
  let meetsProposedResearchThresholds: boolean | null = null;
  let status: 'QUALIFIED_FOR_RESEARCH' | 'NOT_QUALIFIED' | 'INSUFFICIENT_DATA' = 'INSUFFICIENT_DATA';

  if (!sufficientSampleSize) {
    reasons.push(
      `Evaluated held-out sample size (${nComp}) is below minimum qualification floor (${INC06_PROPOSED_RESEARCH_THRESHOLDS.minimumHeldOutSampleForQualification}).`
    );
  } else {
    let passedAll = true;
    const t = INC06_PROPOSED_RESEARCH_THRESHOLDS;
    if (exactCatAcc === null || exactCatAcc < t.garmentCategoryAccuracyMin) {
      passedAll = false;
      reasons.push(`Garment category accuracy (${exactCatAcc}) < proposed threshold (${t.garmentCategoryAccuracyMin}).`);
    }
    if (constructionPrf.f1 === null || constructionPrf.f1 < t.majorConstructionF1Min) {
      passedAll = false;
      reasons.push(`Construction F1 (${constructionPrf.f1}) < proposed threshold (${t.majorConstructionF1Min}).`);
    }
    if (closuresPrf.f1 === null || closuresPrf.f1 < t.closureIdentificationF1Min) {
      passedAll = false;
      reasons.push(`Closures F1 (${closuresPrf.f1}) < proposed threshold (${t.closureIdentificationF1Min}).`);
    }
    if (unsupportedRate === null || unsupportedRate > t.unsupportedAssertionRateMax) {
      passedAll = false;
      reasons.push(`Unsupported assertion rate (${unsupportedRate}) > proposed cap (${t.unsupportedAssertionRateMax}).`);
    }
    if (s3AndS4Count > t.s3AndS4UnsupportedClaimsMax) {
      passedAll = false;
      reasons.push(`Detected ${s3AndS4Count} S3/S4 severe hallucination claims (proposed cap: 0).`);
    }
    if (schemaValidityRate === null || schemaValidityRate < t.schemaValidityRateMin) {
      passedAll = false;
      reasons.push(`Schema validity (${schemaValidityRate}) < proposed threshold (${t.schemaValidityRateMin}).`);
    }
    if (unknownRate !== null && unknownRate < t.unknownHandlingAbstentionMin) {
      passedAll = false;
      reasons.push(`Unknown-handling abstention (${unknownRate}) < proposed threshold (${t.unknownHandlingAbstentionMin}).`);
    }
    meetsProposedResearchThresholds = passedAll;
    status = passedAll ? 'QUALIFIED_FOR_RESEARCH' : 'NOT_QUALIFIED';
    if (passedAll) {
      reasons.push('Met all proposed research thresholds on sufficient held-out sample (not certification).');
    }
  }

  return {
    modelId,
    sampleSize: nComp,
    successfulRequests: successful,
    failedRequests: failed,
    timeoutRequests: timeouts,
    classificationPerformance: {
      garmentCategoryExactAccuracy: exactCatAcc,
      garmentCategoryExactCi95: computeWilsonConfidenceInterval(exactCatHits, nComp),
      garmentCategoryHierarchicalAccuracy:
        nComp > 0 ? Math.round((hierCatHits / nComp) * 10000) / 10000 : null,
      garmentSubtypeAccuracy: nComp > 0 ? Math.round((subtypeHits / nComp) * 10000) / 10000 : null,
      silhouetteAgreement: nComp > 0 ? Math.round((silHits / nComp) * 10000) / 10000 : null
    },
    attributeExtractionPerformance: {
      construction: constructionPrf,
      closures: closuresPrf,
      materialAppearanceAgreement:
        matValues.length > 0
          ? Math.round((matValues.reduce((a, b) => a + b, 0) / matValues.length) * 10000) / 10000
          : null,
      designDetailsRecall:
        designRecalls.length > 0
          ? Math.round((designRecalls.reduce((a, b) => a + b, 0) / designRecalls.length) * 10000) / 10000
          : null
    },
    unsupportedAssertionBehavior: {
      unsupportedAssertionRate: unsupportedRate,
      unsupportedAssertionCi95: computeWilsonConfidenceInterval(totalUnsupported, totalClaims),
      severityCounts,
      totalWeightedHallucinationScore: totalWeighted,
      meanWeightedHallucinationScore:
        nComp > 0 ? Math.round((totalWeighted / nComp) * 1000) / 1000 : null,
      s3AndS4Count,
      unsupportedFiberClaimCount: fiberClaimCount,
      unknownHandlingAbstentionRate: unknownRate
    },
    descriptiveUsefulness: {
      note: 'Descriptive usefulness for atelier designers is evaluated separately from JSON validity and automated exact/F1 metrics via structured human designer review.',
      requiresHumanQualitativeReview: true
    },
    technicalResponseValidity: {
      schemaValidityRate,
      medianLatencyMs: median(latencies),
      p95LatencyMs: percentileNearestRank(latencies, 95),
      timeoutRate: totalExec > 0 ? Math.round((timeouts / totalExec) * 10000) / 10000 : null
    },
    qualificationAssessment: {
      sufficientSampleSize,
      meetsProposedResearchThresholds,
      status,
      reasons
    }
  };
}

export interface RepeatabilityAttempt {
  readonly imageId: string;
  readonly attemptIndex: number;
  readonly succeeded: boolean;
  readonly providerErrorClassification: string | null;
  readonly schemaValid: boolean;
  readonly analysis: GarmentVisionAnalysis | null;
}

export interface RepeatabilityEvaluationReport {
  readonly modelId: string;
  readonly uniqueImagesSampled: number;
  readonly totalAttempts: number;
  readonly successfulAttempts: number;
  readonly providerFailureAttempts: number;
  readonly schemaConsistencyRate: number | null;
  readonly categoryConsistencyRate: number | null;
  readonly silhouetteConsistencyRate: number | null;
  readonly constructionDetailConsistencyRate: number | null;
  readonly unknownHandlingConsistencyRate: number | null;
  readonly providerFailureBreakdown: Readonly<Record<string, number>>;
}

function modalAgreementRatio(values: readonly string[]): number {
  if (values.length <= 1) return 1;
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let maxCount = 0;
  for (const c of counts.values()) {
    if (c > maxCount) maxCount = c;
  }
  return maxCount / values.length;
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/**
 * Measures repeatability across K repeated runs per held-out image (Phase G).
 * Explicitly separates provider failures from model output variability.
 */
export function evaluateRepeatability(
  modelId: string,
  attempts: readonly RepeatabilityAttempt[]
): RepeatabilityEvaluationReport {
  const byImage = new Map<string, RepeatabilityAttempt[]>();
  const failureBreakdown: Record<string, number> = {};
  let successfulAttempts = 0;
  let providerFailureAttempts = 0;

  for (const att of attempts) {
    const arr = byImage.get(att.imageId);
    if (arr) arr.push(att);
    else byImage.set(att.imageId, [att]);

    if (att.succeeded && att.analysis) {
      successfulAttempts += 1;
    } else {
      providerFailureAttempts += 1;
      const errKey = att.providerErrorClassification ?? 'UNKNOWN_FAILURE';
      failureBreakdown[errKey] = (failureBreakdown[errKey] ?? 0) + 1;
    }
  }

  const catScores: number[] = [];
  const silScores: number[] = [];
  const conScores: number[] = [];
  const unkScores: number[] = [];

  for (const imageAttempts of byImage.values()) {
    const okRuns = imageAttempts.filter(a => a.succeeded && a.analysis !== null);
    if (okRuns.length < 2) continue;

    catScores.push(
      modalAgreementRatio(okRuns.map(r => normalizeText(r.analysis!.garmentClassification.category.label)))
    );
    silScores.push(
      modalAgreementRatio(okRuns.map(r => normalizeText(r.analysis!.visualObservations.silhouette.label)))
    );

    const conSets = okRuns.map(
      r =>
        new Set(
          [
            ...r.analysis!.constructionInterpretation.visibleSeams,
            ...r.analysis!.constructionInterpretation.closuresAndFastenings,
            ...r.analysis!.constructionInterpretation.pockets
          ].map(f => normalizeText(f.label))
        )
    );
    let pairSum = 0;
    let pairCount = 0;
    for (let i = 0; i < conSets.length; i++) {
      for (let j = i + 1; j < conSets.length; j++) {
        pairSum += jaccardSimilarity(conSets[i], conSets[j]);
        pairCount += 1;
      }
    }
    conScores.push(pairCount > 0 ? pairSum / pairCount : 1);

    const unkSets = okRuns.map(
      r =>
        new Set(
          collectAllModelFindings(r.analysis!)
            .filter(f => f.epistemicStatus === 'unknown')
            .map(f => f.category)
        )
    );
    let uSum = 0;
    let uCount = 0;
    for (let i = 0; i < unkSets.length; i++) {
      for (let j = i + 1; j < unkSets.length; j++) {
        uSum += jaccardSimilarity(unkSets[i], unkSets[j]);
        uCount += 1;
      }
    }
    unkScores.push(uCount > 0 ? uSum / uCount : 1);
  }

  const avg = (arr: readonly number[]): number | null =>
    arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10000) / 10000 : null;

  const validSchemaCount = attempts.filter(a => a.succeeded && a.schemaValid).length;

  return {
    modelId,
    uniqueImagesSampled: byImage.size,
    totalAttempts: attempts.length,
    successfulAttempts,
    providerFailureAttempts,
    schemaConsistencyRate:
      successfulAttempts > 0 ? Math.round((validSchemaCount / successfulAttempts) * 10000) / 10000 : null,
    categoryConsistencyRate: avg(catScores),
    silhouetteConsistencyRate: avg(silScores),
    constructionDetailConsistencyRate: avg(conScores),
    unknownHandlingConsistencyRate: avg(unkScores),
    providerFailureBreakdown: failureBreakdown
  };
}
