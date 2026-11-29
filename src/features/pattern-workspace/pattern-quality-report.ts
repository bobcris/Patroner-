/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C1 — Unified Pattern Quality Intelligence Engine.
 *
 * Pure, deterministic, read-only evaluator consolidating existing baseline validators,
 * M04.3 bodice-sleeve assembly interval metrics, fabric ease calculations, WP-A proposal
 * integrity / dart conservation / construction / allowance checks, WP-B2/B3/B4 reports,
 * and unassessed industrial conditions into an 8-domain structured quality report.
 *
 * MANDATORY GOVERNANCE INVARIANTS:
 * - Literal `isProductionReady: false`, `isCertified: false`,
 *   `cutOffsetSynthesizedInTs: false`, `externalCadInteroperabilityVerified: false`.
 * - Literal `baselineBlockingPreserved: true` — active proposals NEVER suppress or
 *   downgrade baseline blocking findings.
 * - Literal `compositeReadinessScoreOmitted: true` — ZERO composite percentages or
 *   fabricated 100-point readiness scores.
 * - Preserves M04.3 `±uncertaintyCm` intervals verbatim (never collapses to scalars).
 * - Fails closed on unsupported garment categories (`trouser`, `dress`).
 * - Never mutates input workspace bundles, artifacts, or proposals.
 */

import type {
  BodyMeasurements,
  DesignSpecification,
  GarmentCategory,
  SleeveEaseStrategy,
  UnassessedCondition
} from '../../types';
import {
  calculateCompleteGarmentEase,
  calculateFabricAdaptedSleeveCapEase
} from '../../engine/fabric/ease-engine';
import type { AuthoritativeProductionWorkspaceBundle } from '../../engine/production';
import { getApplicableEaseGirthsForCategory } from '../../engine/production/production-workspace-bundle';
import { UNASSESSED_INDUSTRIAL_CONDITIONS } from '../../engine/validation/seam-validator';
import { getBridgedFabricById } from '../../domain/design/fabric-catalog-bridge';
import type { PatternArtifactBundle } from './contracts/pattern-render-artifact';
import type { WpAEngineeringState } from './contracts/wp-a-shared-contracts';
import type {
  CrossEnvProposalSummary,
  ManufacturingPreflightReport,
  PreservedM043IntervalMetric,
  SimulationProposalDivergenceReport,
  UnifiedAssemblyReport
} from './contracts/wp-b-shared-contracts';
import {
  createWpCAuthorityPosture,
  WP_C_CONTRACTS_SCHEMA_VERSION,
  type PatternQualityFinding,
  type QualityDomainId,
  type QualityDomainSummary,
  type QualitySeverity,
  type QualityTrackSummary,
  type UnifiedPatternQualityReport,
  type WorkflowNavigationTarget
} from './contracts/wp-c-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import { evaluateProposalIntegrity } from './proposal/proposal-integrity-checks';
import { buildUnifiedAssemblyGraph } from './unified-assembly-graph';
import { buildManufacturingPreflightReport } from './manufacturing-preflight';
import { buildSimulationProposalDivergenceReport } from './simulation-proposal-bridge';

export const QUALITY_DOMAIN_METADATA: readonly {
  readonly domainId: QualityDomainId;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    domainId: 'geometry-integrity',
    label: 'Geometry Integrity',
    description:
      'Closure, finite float64 coordinates, signed area/winding, self-intersection, cusp/foldback, and draft contour validation.'
  },
  {
    domainId: 'seam-compatibility',
    label: 'Seam Compatibility',
    description:
      'Paired seam correspondence, M04.3 interval-bounded bodice-sleeve ease, and WP-A1 seam-walk discrepancy checks.'
  },
  {
    domainId: 'ease-distribution',
    label: 'Ease Distribution',
    description:
      'Fabric-aware girth ease, sleeve cap ease moldability, and bodice-sleeve ease interval conformance.'
  },
  {
    domainId: 'dart-integrity',
    label: 'Dart Integrity',
    description:
      'Baseline dart leg symmetry and WP-A3 parametric dart conservation, apex backoff, and intake verification.'
  },
  {
    domainId: 'construction-consistency',
    label: 'Construction Consistency',
    description:
      'WP-A2 construction constraints, anchored notches, drill holes, and WP-A5 parametric operation graph integrity.'
  },
  {
    domainId: 'piece-completeness',
    label: 'Piece Completeness',
    description:
      'Piece codes, grainlines, cut counts, fold declarations, and category piece coverage.'
  },
  {
    domainId: 'manufacturing-info-completeness',
    label: 'Manufacturing Info Completeness',
    description:
      'M05 production documentation completeness, export gate prerequisites, declarative SA rule conflicts, and stale cut contours.'
  },
  {
    domainId: 'unassessed-industrial-conditions',
    label: 'Unassessed Industrial Conditions',
    description:
      'Explicit disclosure of industrial criteria not modeled or certified in client-side TypeScript (AC-09, M02e offsets, M05 interop).'
  }
] as const;

export interface BuildUnifiedPatternQualityInput {
  readonly currentSpec: DesignSpecification;
  readonly measurements: BodyMeasurements;
  readonly sleeveEaseStrategy: SleeveEaseStrategy;
  readonly workspaceBundle: AuthoritativeProductionWorkspaceBundle;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly wpAState?: WpAEngineeringState | null;
  readonly proposalSummary?: CrossEnvProposalSummary | null;
  readonly precomputedAssemblyReport?: UnifiedAssemblyReport | null;
  readonly precomputedPreflightReport?: ManufacturingPreflightReport | null;
  readonly precomputedSimulationDivergence?: SimulationProposalDivergenceReport | null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildTrackSummary(findings: readonly PatternQualityFinding[]): QualityTrackSummary {
  let blockingBaselineCount = 0;
  let proposalConflictCount = 0;
  let advisoryWarningCount = 0;
  let infoCount = 0;
  let unassessedCount = 0;

  for (const f of findings) {
    if (f.severity === 'BLOCKING_BASELINE') blockingBaselineCount += 1;
    else if (f.severity === 'PROPOSAL_CONFLICT') proposalConflictCount += 1;
    else if (f.severity === 'ADVISORY_WARNING') advisoryWarningCount += 1;
    else if (f.severity === 'INFO') infoCount += 1;
    else unassessedCount += 1;
  }

  return {
    blockingBaselineCount,
    proposalConflictCount,
    advisoryWarningCount,
    infoCount,
    unassessedCount,
    totalFindings: findings.length
  };
}

function makePieceNavTarget(
  targetId: string,
  label: string,
  pieceId?: string,
  pieceCode?: string,
  segmentId?: string,
  cadViewMode: WorkflowNavigationTarget['cadViewMode'] = 'pieces'
): WorkflowNavigationTarget {
  return {
    targetId,
    label,
    environment: 'pattern-atelier',
    cadViewMode,
    ...(pieceId ? { pieceId } : {}),
    ...(pieceCode ? { pieceCode } : {}),
    ...(segmentId ? { segmentId } : {})
  };
}

function classifyDraftCheckDomain(category: string, checkId: string, name: string): QualityDomainId {
  const lowerId = `${checkId} ${name}`.toLowerCase();
  if (lowerId.includes('dart')) return 'dart-integrity';
  if (category === 'seam' || lowerId.includes('seam') || lowerId.includes('armhole')) {
    return 'seam-compatibility';
  }
  if (category === 'grainline' || lowerId.includes('grainline') || lowerId.includes('identification') || lowerId.includes('piece existence')) {
    return 'piece-completeness';
  }
  if (category === 'allowance' || lowerId.includes('allowance') || lowerId.includes('export')) {
    return 'manufacturing-info-completeness';
  }
  return 'geometry-integrity';
}

function hasAnyActiveProposal(
  proposalState?: PatternGeometryProposalState | null,
  wpAState?: WpAEngineeringState | null
): boolean {
  if (proposalState?.hasEdits) return true;
  if (!wpAState) return false;
  if (wpAState.operations.some(op => op.enabled)) return true;
  if (Object.values(wpAState.seamCorrespondences).some(p => p.origin === 'user-proposal')) return true;
  if (Object.keys(wpAState.constructions).length > 0) return true;
  if (Object.keys(wpAState.constraints).length > 0) return true;
  return Object.values(wpAState.pieceEngineering).some(
    eng =>
      eng.proposedNotches.some(n => n.origin === 'proposal-authored') ||
      eng.proposedDrillHoles.some(d => d.origin === 'proposal-authored') ||
      eng.proposedDarts.some(d => d.origin === 'proposal-authored') ||
      Boolean(eng.allowanceRules)
  );
}

/**
 * Builds the deterministic, strictly read-only WP-C1 Unified Pattern Quality Report.
 */
export function buildUnifiedPatternQualityReport(
  input: BuildUnifiedPatternQualityInput
): UnifiedPatternQualityReport {
  const {
    currentSpec,
    measurements,
    sleeveEaseStrategy,
    workspaceBundle,
    sourceArtifact,
    proposalState,
    wpAState,
    proposalSummary
  } = input;

  const garmentCategory: GarmentCategory = currentSpec.garmentCategory;
  const specRevisionId = currentSpec.specificationRevisionId ?? `${currentSpec.id}:v${currentSpec.version}`;
  const measurementRevisionId =
    sourceArtifact?.provenance.measurementRevisionId ??
    `meas-w${measurements.waist}-h${measurements.lowHip}-b${measurements.bust ?? 'na'}`;

  const activeProposal = hasAnyActiveProposal(proposalState, wpAState);
  const findings: PatternQualityFinding[] = [];
  const limitations: string[] = [
    'WP-C1 Pattern Quality Intelligence operates on C0-Legacy client-side prototype geometry and local unverified WP-A proposals.',
    'Composite production-readiness percentage scores are intentionally omitted; blocking baseline findings are never suppressed by proposals.',
    'Authoritative cutting offsets (M02e), multi-size skirt grading (P1-3), physical toile validation (AC-09), and formal certification remain gated on Python M01–M03.'
  ];

  // Piece lookup helpers
  const pieceCodeById = new Map<string, string>();
  for (const p of workspaceBundle.pieces) {
    pieceCodeById.set(p.id, p.pieceCode);
  }
  if (sourceArtifact) {
    for (const p of sourceArtifact.pieces) {
      pieceCodeById.set(p.pieceId, p.pieceCode);
    }
  }

  const supported = workspaceBundle.isCadSupported && (garmentCategory === 'bodice' || garmentCategory === 'skirt');
  const unsupportedReason = supported
    ? null
    : workspaceBundle.unsupportedReason ??
      `Garment category "${garmentCategory}" is not supported by the current CAD drafting engine (deferred to Python M02b / fail-closed).`;

  // Always check measurement numeric finiteness (fail-closed against NaN/Infinity)
  const coreMeasurementPairs: Array<[string, number | undefined]> = [
    ['waist', measurements.waist],
    ['lowHip', measurements.lowHip],
    ...(garmentCategory === 'bodice' ? ([['bust', measurements.bust]] as Array<[string, number | undefined]>) : [])
  ];
  for (const [key, val] of coreMeasurementPairs) {
    if (val !== undefined && !Number.isFinite(val)) {
      findings.push({
        findingId: `c1-nonfinite-meas-${key}`,
        domainId: 'geometry-integrity',
        severity: 'BLOCKING_BASELINE',
        track: 'baseline',
        title: `Non-finite body measurement: ${key}`,
        explanation: `Body measurement "${key}" is non-finite (NaN or Infinity). Fail-closed guard triggered; geometry cannot be validated.`,
        sourceEngine: 'wp-c1-numeric-guard',
        sourceCheckId: `nonfinite-${key}`,
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        measuredValue: String(val),
        expectedValue: 'Finite positive number (cm)',
        suggestedAction: 'Enter a valid finite measurement in Body Measurements.',
        navigationTarget: {
          targetId: `nav-meas-${key}`,
          label: 'Open Body Measurements',
          dockTab: 'sizing-ease'
        }
      });
    }
  }

  // Unsupported category fail-closed blocking finding
  if (!supported) {
    findings.push({
      findingId: `c1-unsupported-category-${garmentCategory}`,
      domainId: 'piece-completeness',
      severity: 'BLOCKING_BASELINE',
      track: 'baseline',
      title: `Unsupported garment category: ${garmentCategory}`,
      explanation: unsupportedReason ?? `Category "${garmentCategory}" is fail-closed.`,
      sourceEngine: 'category-support',
      sourceCheckId: 'unsupported-category',
      authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
      suggestedAction: 'Select an authorized CAD garment category (bodice or skirt) in Design Specification.',
      navigationTarget: {
        targetId: 'nav-spec-category',
        label: 'Open Design Specification',
        dockTab: 'tech-spec'
      }
    });
  }

  // -------------------------------------------------------------------------
  // 1. Baseline Draft Validation (`workspaceBundle.draftValidation`)
  // -------------------------------------------------------------------------
  if (supported && workspaceBundle.draftValidation) {
    for (const check of workspaceBundle.draftValidation.checks) {
      const domainId = classifyDraftCheckDomain(check.category, check.id, check.name);
      const severity: QualitySeverity =
        check.status === 'fail'
          ? 'BLOCKING_BASELINE'
          : check.status === 'warning'
            ? 'ADVISORY_WARNING'
            : 'INFO';

      // Include all fails & warnings, plus concise pass/info findings only for key summary checks
      if (severity !== 'INFO') {
        const matchedPiece = workspaceBundle.pieces.find(
          p =>
            check.id.includes(p.id) ||
            check.name.includes(p.pieceCode) ||
            check.name.includes(p.name)
        );
        findings.push({
          findingId: `c1-draft-${check.id}`,
          domainId,
          severity,
          track: 'baseline',
          title: check.name,
          explanation: check.message,
          sourceEngine: 'seam-validator',
          sourceCheckId: check.id,
          authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
          ...(matchedPiece ? { pieceId: matchedPiece.id, pieceCode: matchedPiece.pieceCode } : {}),
          ...(check.measuredValue ? { measuredValue: check.measuredValue } : {}),
          ...(check.expectedValue ? { expectedValue: check.expectedValue } : {}),
          ...(check.deviationCm !== undefined && Number.isFinite(check.deviationCm)
            ? { deviationCm: check.deviationCm }
            : {}),
          ...(check.toleranceCm !== undefined && Number.isFinite(check.toleranceCm)
            ? { toleranceCm: check.toleranceCm }
            : {}),
          navigationTarget: makePieceNavTarget(
            `nav-draft-${check.id}`,
            matchedPiece ? `Inspect ${matchedPiece.pieceCode}` : 'Open Pattern Atelier',
            matchedPiece?.id,
            matchedPiece?.pieceCode
          )
        });
      }
    }

    // Add one concise baseline geometry summary finding when all baseline checks passed
    if (workspaceBundle.draftValidation.failureCount === 0) {
      findings.push({
        findingId: 'c1-draft-baseline-pass-summary',
        domainId: 'geometry-integrity',
        severity: 'INFO',
        track: 'baseline',
        title: `Baseline draft validation passed ${workspaceBundle.draftValidation.passedCount} checks`,
        explanation: workspaceBundle.draftValidation.declaration,
        sourceEngine: 'seam-validator',
        sourceCheckId: 'baseline-summary',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        measuredValue: `${workspaceBundle.draftValidation.passedCount} passed / ${workspaceBundle.draftValidation.warningCount} warnings / 0 failures`
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. Proposal Geometry Integrity (`evaluateProposalIntegrity`)
  // -------------------------------------------------------------------------
  if (supported && sourceArtifact && proposalState && activeProposal) {
    const integrity = evaluateProposalIntegrity(proposalState, sourceArtifact);
    for (const check of integrity.checks) {
      const domainId: QualityDomainId =
        check.id === 'paired-seam-length-delta' ? 'seam-compatibility' : 'geometry-integrity';
      const severity: QualitySeverity =
        check.status === 'invalid-proposal'
          ? 'PROPOSAL_CONFLICT'
          : check.status === 'advisory-warning'
            ? 'ADVISORY_WARNING'
            : check.status === 'unassessed'
              ? 'UNASSESSED'
              : 'INFO';

      if (severity !== 'INFO') {
        const pCode = check.pieceId ? pieceCodeById.get(check.pieceId) : undefined;
        findings.push({
          findingId: `c1-prop-integrity-${check.id}`,
          domainId,
          severity,
          track: 'proposal',
          title: `Proposal: ${check.label}`,
          explanation: check.message,
          sourceEngine: 'proposal-integrity-checks',
          sourceCheckId: check.id,
          authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
          ...(check.pieceId ? { pieceId: check.pieceId } : {}),
          ...(pCode ? { pieceCode: pCode } : {}),
          ...(check.segmentId ? { segmentId: check.segmentId } : {}),
          ...(check.metricValueCm !== undefined && Number.isFinite(check.metricValueCm)
            ? {
                measuredValue: `${check.metricValueCm.toFixed(3)} cm`,
                deviationCm: check.metricValueCm
              }
            : {}),
          suggestedAction:
            check.status === 'invalid-proposal'
              ? 'Adjust contour handles/vertices or undo the invalid edit in Pattern Atelier.'
              : 'Review sew-contour geometry proposal in Pattern Atelier.',
          navigationTarget: makePieceNavTarget(
            `nav-prop-${check.id}`,
            pCode ? `Inspect ${pCode} in Atelier` : 'Open Pattern Atelier',
            check.pieceId,
            pCode,
            check.segmentId
          )
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Seam Compatibility & M04.3 Preserved Intervals (`buildUnifiedAssemblyGraph`)
  // -------------------------------------------------------------------------
  let preservedFront: PreservedM043IntervalMetric | null = null;
  let preservedBack: PreservedM043IntervalMetric | null = null;
  let preservedTotal: PreservedM043IntervalMetric | null = null;

  if (supported && sourceArtifact) {
    const assemblyReport =
      input.precomputedAssemblyReport ??
      buildUnifiedAssemblyGraph({
        garmentCategory,
        sourceArtifact,
        assemblyResult: workspaceBundle.assemblyResult,
        proposalState,
        wpAState
      });

    preservedFront = assemblyReport.m043PreservedSummary.frontEaseInterval;
    preservedBack = assemblyReport.m043PreservedSummary.backEaseInterval;
    preservedTotal = assemblyReport.m043PreservedSummary.totalEaseInterval;

    if (assemblyReport.m043PreservedSummary.present && preservedTotal) {
      const m043Status = assemblyReport.m043PreservedSummary.overallStatus ?? 'unknown';
      const isBlocking = m043Status === 'fail' || m043Status === 'error' || !preservedTotal.gatePassed;
      const isWarning = !isBlocking && m043Status === 'warning';
      findings.push({
        findingId: 'c1-m043-total-ease-interval',
        domainId: 'seam-compatibility',
        severity: isBlocking ? 'BLOCKING_BASELINE' : isWarning ? 'ADVISORY_WARNING' : 'INFO',
        track: 'baseline',
        title: `M04.3 Bodice–Sleeve Cap Ease Interval (${m043Status.toUpperCase()})`,
        explanation:
          `Preserved interval-bounded arc ease: ${preservedTotal.easeCm.toFixed(2)} ± ${preservedTotal.easeUncertaintyCm.toFixed(3)} cm ` +
          `(Bodice armhole ${preservedTotal.bodiceArcCm.toFixed(2)} ± ${preservedTotal.bodiceUncertaintyCm.toFixed(3)} cm; ` +
          `Sleeve cap ${preservedTotal.sleeveArcCm.toFixed(2)} ± ${preservedTotal.sleeveUncertaintyCm.toFixed(3)} cm). ` +
          `Strict gate threshold: ±${preservedTotal.strictGateThresholdCm.toFixed(3)} cm (${preservedTotal.gatePassed ? 'PASS' : 'EXCEEDED'}).`,
        sourceEngine: 'm043-bodice-sleeve-assembly',
        sourceCheckId: 'm043-total-ease-interval',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        measuredValue: `${preservedTotal.easeCm.toFixed(2)} ± ${preservedTotal.easeUncertaintyCm.toFixed(3)} cm`,
        expectedValue: `Uncertainty ≤ ±${preservedTotal.strictGateThresholdCm.toFixed(3)} cm`,
        preservedInterval: preservedTotal,
        navigationTarget: {
          targetId: 'nav-m043-assembly',
          label: 'Inspect Assembly View',
          environment: 'pattern-atelier',
          cadViewMode: 'assembly'
        }
      });
    }

    for (const node of assemblyReport.seamNodes) {
      const hasProposalShift = node.proposalDeltaCm !== null && node.proposalImpactDeltaCm !== null && Math.abs(node.proposalImpactDeltaCm) > 1e-4;
      const severity: QualitySeverity =
        node.status === 'unresolved-or-stale'
          ? 'PROPOSAL_CONFLICT'
          : node.status === 'tolerance-warning'
            ? hasProposalShift
              ? 'PROPOSAL_CONFLICT'
              : 'ADVISORY_WARNING'
            : node.status === 'advisory-ease-shift'
              ? 'ADVISORY_WARNING'
              : 'INFO';

      if (severity !== 'INFO') {
        findings.push({
          findingId: `c1-seam-node-${node.nodeId}`,
          domainId: 'seam-compatibility',
          severity,
          track: hasProposalShift ? 'baseline-vs-proposal' : node.source === 'wp-a1-seam-pair' ? 'proposal' : 'baseline',
          title: `Seam Pair: ${node.label}`,
          explanation: node.statusNote,
          sourceEngine: node.source === 'm043-bodice-sleeve' ? 'm043-bodice-sleeve-assembly' : 'unified-assembly-graph',
          sourceCheckId: node.nodeId,
          authorityTier: hasProposalShift || node.source === 'wp-a1-seam-pair'
            ? 'UNVERIFIED_VISUAL_PROPOSAL'
            : 'C0_LEGACY_PROTOTYPE_ADVISORY',
          pieceId: node.primaryPieceId,
          pieceCode: node.primaryPieceCode,
          seamId: node.nodeId,
          ...(node.proposalDeltaCm !== null
            ? {
                measuredValue: `Proposal Δ ${node.proposalDeltaCm.toFixed(2)} cm (baseline ${node.baselineDeltaCm !== null ? `${node.baselineDeltaCm.toFixed(2)} cm` : 'n/a'})`,
                deviationCm: Math.abs(node.proposalDeltaCm - node.targetEaseCm)
              }
            : node.baselineDeltaCm !== null
              ? {
                  measuredValue: `Baseline Δ ${node.baselineDeltaCm.toFixed(2)} cm`,
                  deviationCm: Math.abs(node.baselineDeltaCm - node.targetEaseCm)
                }
              : {}),
          expectedValue: `Target ease ${node.targetEaseCm.toFixed(2)} cm`,
          ...(node.m043Interval ? { preservedInterval: node.m043Interval } : {}),
          navigationTarget: {
            targetId: `nav-seam-${node.nodeId}`,
            label: `Inspect ${node.label}`,
            environment: 'pattern-atelier',
            cadViewMode: 'assembly',
            pieceId: node.primaryPieceId,
            pieceCode: node.primaryPieceCode,
            seamId: node.nodeId,
            assemblyNodeId: node.nodeId,
            focusPointBoardCm: node.focusPointBoardCm
          }
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Ease Distribution (`calculateCompleteGarmentEase` + `calculateFabricAdaptedSleeveCapEase`)
  // -------------------------------------------------------------------------
  const bridgedFabric = getBridgedFabricById(currentSpec.fabric?.id);
  const fabricForEase = bridgedFabric?.enhancedFabric ?? currentSpec.fabric;
  const applicableGirths = getApplicableEaseGirthsForCategory(garmentCategory);

  if (supported && coreMeasurementPairs.every(([, v]) => v === undefined || Number.isFinite(v))) {
    const easeMap = calculateCompleteGarmentEase(measurements, currentSpec.easeProfile, fabricForEase, {
      garmentCategory,
      silhouette: currentSpec.silhouette,
      allowanceForShrinkage: true
    });

    for (const girth of applicableGirths) {
      const breakdown = easeMap[girth];
      if (!breakdown) continue;
      if (breakdown.status === 'unavailable') {
        findings.push({
          findingId: `c1-ease-unavailable-${girth}`,
          domainId: 'ease-distribution',
          severity: 'ADVISORY_WARNING',
          track: 'baseline',
          title: `Ease calculation unavailable for ${girth}`,
          explanation: breakdown.unavailableReason,
          sourceEngine: 'ease-engine',
          sourceCheckId: `ease-${girth}`,
          authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
          suggestedAction: 'Review fabric physical parameters or ease profile in Design Specification.',
          navigationTarget: {
            targetId: `nav-ease-${girth}`,
            label: 'Inspect Fabric & Ease',
            dockTab: 'tech-spec'
          }
        });
      } else {
        const appliedEase = finiteOrNull(breakdown.totalAppliedEaseCm);
        const isTightAdvisory = appliedEase !== null && appliedEase < 0;
        findings.push({
          findingId: `c1-ease-${girth}`,
          domainId: 'ease-distribution',
          severity: isTightAdvisory ? 'ADVISORY_WARNING' : 'INFO',
          track: 'baseline',
          title: `${girth === 'lowHip' ? 'Low Hip' : girth.charAt(0).toUpperCase() + girth.slice(1)} Fabric-Adapted Ease`,
          explanation:
            `Body ${breakdown.bodyMeasurementCm.toFixed(1)} cm + applied ease ${breakdown.totalAppliedEaseCm.toFixed(2)} cm ` +
            `→ finished ${breakdown.finishedGarmentDimensionCm.toFixed(2)} cm ` +
            `(pre-shrink cutting ${breakdown.preShrinkCuttingDimensionCm.toFixed(2)} cm, ` +
            `shrinkage compensation +${breakdown.shrinkageCompensationCm.toFixed(2)} cm).`,
          sourceEngine: 'ease-engine',
          sourceCheckId: `ease-${girth}`,
          authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
          measuredValue: `${breakdown.totalAppliedEaseCm >= 0 ? '+' : ''}${breakdown.totalAppliedEaseCm.toFixed(2)} cm`,
          expectedValue: `Profile: ${currentSpec.easeProfile} (${bridgedFabric?.baseFabric.name ?? currentSpec.fabric.name})`,
          navigationTarget: {
            targetId: `nav-ease-spec-${girth}`,
            label: 'Review Ease Profile',
            dockTab: 'tech-spec'
          }
        });
      }
    }

    if (garmentCategory === 'bodice') {
      const capEase = calculateFabricAdaptedSleeveCapEase(sleeveEaseStrategy, fabricForEase);
      findings.push({
        findingId: 'c1-ease-sleeve-cap',
        domainId: 'ease-distribution',
        severity: capEase.isCalculationAvailable ? 'INFO' : 'ADVISORY_WARNING',
        track: 'baseline',
        title: `Sleeve Cap Ease (${sleeveEaseStrategy} / molding ×${capEase.moldingFactor.toFixed(2)})`,
        explanation:
          `Adapted cap ease: ${capEase.adaptedCapEaseCm.toFixed(2)} cm (base strategy ${capEase.baseStrategyEaseCm.toFixed(2)} cm, ` +
          `bounds ${capEase.minCapEaseCm.toFixed(2)}–${capEase.maxCapEaseCm.toFixed(2)} cm). ${capEase.crimpCapacityDescription}`,
        sourceEngine: 'ease-engine',
        sourceCheckId: 'sleeve-cap-ease',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        measuredValue: `${capEase.adaptedCapEaseCm.toFixed(2)} cm`,
        expectedValue: `${capEase.minCapEaseCm.toFixed(2)}–${capEase.maxCapEaseCm.toFixed(2)} cm`,
        navigationTarget: {
          targetId: 'nav-ease-sleeve-cap',
          label: 'Inspect Bodice Assembly',
          environment: 'pattern-atelier',
          cadViewMode: 'assembly'
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // 5. Dart Integrity (WP-A3 Dart Models & Conservation)
  // -------------------------------------------------------------------------
  if (supported && wpAState) {
    for (const [pieceId, eng] of Object.entries(wpAState.pieceEngineering)) {
      const pieceCode = pieceCodeById.get(pieceId) ?? pieceId;
      if (eng.dartConservation) {
        const dc = eng.dartConservation;
        const severity: QualitySeverity = dc.withinAdvisoryTolerances ? 'INFO' : 'PROPOSAL_CONFLICT';
        const afterDeg = (dc.totalAngularIntakeAfterRad * 180) / Math.PI;
        const beforeDeg = (dc.totalAngularIntakeBeforeRad * 180) / Math.PI;
        const residualDeg = (dc.angularIntakeResidualRad * 180) / Math.PI;
        findings.push({
          findingId: `c1-dart-conservation-${pieceId}`,
          domainId: 'dart-integrity',
          severity,
          track: 'proposal',
          title: `Dart Intake Conservation (${pieceCode})`,
          explanation:
            `Total intake angle ${afterDeg.toFixed(2)}° vs baseline ${beforeDeg.toFixed(2)}° ` +
            `(Δ ${residualDeg.toFixed(2)}°, max leg parity Δ ${dc.maxLegLengthParityDeltaCm.toFixed(2)} cm).` +
            (dc.advisories.length > 0 ? ` ${dc.advisories.join(' ')}` : ''),
          sourceEngine: 'dart-authoring-engine',
          sourceCheckId: `dart-conservation-${pieceId}`,
          authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
          pieceId,
          pieceCode,
          measuredValue: `Δ ${residualDeg.toFixed(2)}°`,
          expectedValue: 'Within advisory dart intake conservation bounds',
          navigationTarget: makePieceNavTarget(`nav-dart-cons-${pieceId}`, `Inspect ${pieceCode}`, pieceId, pieceCode)
        });
      }

      for (const dart of eng.proposedDarts) {
        const legLengthMismatchCm = Math.abs(dart.legLengthLeftCm - dart.legLengthRightCm);
        if (legLengthMismatchCm > 0.1 || dart.backoffCm < 1.0) {
          findings.push({
            findingId: `c1-dart-geom-${pieceId}-${dart.id}`,
            domainId: 'dart-integrity',
            severity: legLengthMismatchCm > 0.25 ? 'PROPOSAL_CONFLICT' : 'ADVISORY_WARNING',
            track: 'proposal',
            title: `Proposed Dart "${dart.label}" (${pieceCode})`,
            explanation:
              `Leg mismatch ${legLengthMismatchCm.toFixed(2)} cm; apex backoff ${dart.backoffCm.toFixed(2)} cm ` +
              `(recommended ≥ 1.0 cm from bust/apex pivot).`,
            sourceEngine: 'dart-authoring-engine',
            sourceCheckId: `dart-${dart.id}`,
            authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
            pieceId,
            pieceCode,
            measuredValue: `Leg Δ ${legLengthMismatchCm.toFixed(2)} cm / Backoff ${dart.backoffCm.toFixed(2)} cm`,
            expectedValue: 'Leg Δ ≤ 0.10 cm, Backoff ≥ 1.00 cm',
            deviationCm: legLengthMismatchCm,
            toleranceCm: 0.1,
            navigationTarget: makePieceNavTarget(`nav-dart-${dart.id}`, `Edit Dart on ${pieceCode}`, pieceId, pieceCode)
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Construction Consistency (WP-A2 Constraints, Notches, Drills & WP-A5 Graph)
  // -------------------------------------------------------------------------
  if (supported && wpAState) {
    const diag = wpAState.graphDiagnostic;
    if (diag.hasCycle) {
      findings.push({
        findingId: 'c1-wpa5-cycle',
        domainId: 'construction-consistency',
        severity: 'PROPOSAL_CONFLICT',
        track: 'proposal',
        title: 'Parametric operation dependency cycle rejected',
        explanation: `Cyclic dependency detected involving operation(s): ${diag.cycleOpIds.join(', ')}.`,
        sourceEngine: 'parametric-operation-graph',
        sourceCheckId: 'graph-cycle',
        authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
        navigationTarget: {
          targetId: 'nav-wpa5-cycle',
          label: 'Inspect Operation History',
          environment: 'pattern-atelier'
        }
      });
    }
    if (diag.invalidatedOpIds.length > 0 || diag.failedOpIds.length > 0) {
      findings.push({
        findingId: 'c1-wpa5-invalid-ops',
        domainId: 'construction-consistency',
        severity: 'PROPOSAL_CONFLICT',
        track: 'proposal',
        title: `${diag.invalidatedOpIds.length} invalidated / ${diag.failedOpIds.length} failed parametric operations`,
        explanation:
          'One or more WP-A parametric operations lost upstream references or failed deterministic replay.',
        sourceEngine: 'parametric-operation-graph',
        sourceCheckId: 'graph-replay-errors',
        authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
        measuredValue: `${diag.appliedOpCount}/${diag.totalOpCount} applied`,
        navigationTarget: {
          targetId: 'nav-wpa5-invalid',
          label: 'Review Replay Status',
          environment: 'pattern-atelier'
        }
      });
    }

    for (const evaluation of Object.values(wpAState.constraintEvaluations)) {
      if (evaluation.status !== 'satisfied') {
        const constraint = wpAState.constraints[evaluation.constraintId];
        findings.push({
          findingId: `c1-constraint-${evaluation.constraintId}`,
          domainId: 'construction-consistency',
          severity: evaluation.status === 'invalidated' ? 'PROPOSAL_CONFLICT' : 'ADVISORY_WARNING',
          track: 'proposal',
          title: `Construction Constraint: ${constraint?.label ?? evaluation.constraintId}`,
          explanation: evaluation.message,
          sourceEngine: 'construction-geometry',
          sourceCheckId: evaluation.constraintId,
          authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
          ...(constraint?.pieceId ? { pieceId: constraint.pieceId, pieceCode: pieceCodeById.get(constraint.pieceId) } : {}),
          ...(evaluation.residual !== null
            ? { measuredValue: `${evaluation.residual.toFixed(3)} ${evaluation.unit}` }
            : {}),
          navigationTarget: makePieceNavTarget(
            `nav-constraint-${evaluation.constraintId}`,
            'Inspect Constraint',
            constraint?.pieceId ?? undefined,
            constraint?.pieceId ? pieceCodeById.get(constraint.pieceId) : undefined
          )
        });
      }
    }

    for (const [pieceId, eng] of Object.entries(wpAState.pieceEngineering)) {
      const pieceCode = pieceCodeById.get(pieceId) ?? pieceId;
      const invalidNotches = eng.proposedNotches.filter(
        n => n.reconciliationStatus === 'invalidated-missing-reference'
      );
      if (invalidNotches.length > 0) {
        findings.push({
          findingId: `c1-invalid-notches-${pieceId}`,
          domainId: 'construction-consistency',
          severity: 'PROPOSAL_CONFLICT',
          track: 'proposal',
          title: `${invalidNotches.length} invalidated notch anchor(s) on ${pieceCode}`,
          explanation: `Notch references no longer resolve cleanly after contour edits: ${invalidNotches.map(n => n.label || n.id).join(', ')}.`,
          sourceEngine: 'construction-geometry',
          sourceCheckId: `notches-${pieceId}`,
          authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
          pieceId,
          pieceCode,
          navigationTarget: makePieceNavTarget(`nav-notches-${pieceId}`, `Inspect ${pieceCode}`, pieceId, pieceCode)
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. Piece Completeness
  // -------------------------------------------------------------------------
  if (supported) {
    if (workspaceBundle.pieces.length === 0) {
      findings.push({
        findingId: 'c1-no-pieces',
        domainId: 'piece-completeness',
        severity: 'BLOCKING_BASELINE',
        track: 'baseline',
        title: 'No drafted pattern pieces present',
        explanation: 'The current workspace bundle produced zero pattern pieces.',
        sourceEngine: 'production-workspace-bundle',
        sourceCheckId: 'piece-count',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY'
      });
    } else {
      for (const piece of workspaceBundle.pieces) {
        if (!piece.pieceCode || !piece.name) {
          findings.push({
            findingId: `c1-piece-meta-${piece.id}`,
            domainId: 'piece-completeness',
            severity: 'BLOCKING_BASELINE',
            track: 'baseline',
            title: `Incomplete piece identification (${piece.id})`,
            explanation: 'Pattern piece is missing a standardized pieceCode or name.',
            sourceEngine: 'production-workspace-bundle',
            sourceCheckId: `piece-meta-${piece.id}`,
            authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
            pieceId: piece.id,
            navigationTarget: makePieceNavTarget(`nav-piece-meta-${piece.id}`, 'Inspect Piece', piece.id)
          });
        }
        if (!piece.cutCount || piece.cutCount <= 0) {
          findings.push({
            findingId: `c1-piece-cutcount-${piece.id}`,
            domainId: 'piece-completeness',
            severity: 'BLOCKING_BASELINE',
            track: 'baseline',
            title: `Invalid cut count on ${piece.pieceCode}`,
            explanation: `Piece "${piece.pieceCode}" has cutCount=${piece.cutCount}.`,
            sourceEngine: 'production-workspace-bundle',
            sourceCheckId: `piece-cutcount-${piece.id}`,
            authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
            pieceId: piece.id,
            pieceCode: piece.pieceCode,
            navigationTarget: makePieceNavTarget(`nav-cutcount-${piece.id}`, `Inspect ${piece.pieceCode}`, piece.id, piece.pieceCode)
          });
        }
      }

      findings.push({
        findingId: 'c1-piece-completeness-summary',
        domainId: 'piece-completeness',
        severity: 'INFO',
        track: 'baseline',
        title: `${workspaceBundle.pieces.length} pattern pieces present for ${garmentCategory}`,
        explanation: `Pieces: ${workspaceBundle.pieces.map(p => `${p.pieceCode} (${p.name})`).join(', ')}. Grading policy: ${workspaceBundle.categoryPolicy.policyLabel}.`,
        sourceEngine: 'production-workspace-bundle',
        sourceCheckId: 'piece-inventory',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        measuredValue: `${workspaceBundle.pieces.length} pieces`
      });
    }
  }

  // -------------------------------------------------------------------------
  // 8. Manufacturing Info Completeness (`buildManufacturingPreflightReport` + M05 Docs)
  // -------------------------------------------------------------------------
  const preflightReport =
    input.precomputedPreflightReport ??
    buildManufacturingPreflightReport({
      workspaceBundle,
      sourceArtifact,
      proposalState,
      wpAState
    });

  if (!preflightReport.exportGatePermitted && preflightReport.exportGateBlockingReasons.length > 0) {
    findings.push({
      findingId: 'c1-mfg-export-gate-blocked',
      domainId: 'manufacturing-info-completeness',
      severity: 'BLOCKING_BASELINE',
      track: 'baseline',
      title: `Production export gate blocked (${preflightReport.exportGateRejectionCode ?? 'GATE_BLOCKED'})`,
      explanation: preflightReport.exportGateBlockingReasons.join(' '),
      sourceEngine: 'production-export-gate',
      sourceCheckId: preflightReport.exportGateRejectionCode ?? 'export-gate',
      authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
      suggestedAction: 'Review M05 production validation prerequisites in Production Overview.',
      navigationTarget: {
        targetId: 'nav-mfg-export-gate',
        label: 'Open Production Overview',
        environment: 'simulation-production',
        simProdSubView: 'production-overview'
      }
    });
  }

  const m05Docs = workspaceBundle.m05Package?.manufacturingDocs;
  if (m05Docs && !m05Docs.completeness.isComplete) {
    findings.push({
      findingId: 'c1-mfg-docs-incomplete',
      domainId: 'manufacturing-info-completeness',
      severity: 'ADVISORY_WARNING',
      track: 'baseline',
      title: 'M05 manufacturing documentation has missing sections',
      explanation: `Missing sections: ${m05Docs.completeness.missingSections.join(', ') || 'none'}; untraced operations: ${m05Docs.completeness.untracedOperationCount}.`,
      sourceEngine: 'm05-manufacturing-docs',
      sourceCheckId: 'docs-completeness',
      authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
      navigationTarget: {
        targetId: 'nav-mfg-docs',
        label: 'Inspect Manufacturing Docs',
        environment: 'simulation-production',
        simProdSubView: 'production-overview'
      }
    });
  }

  if (preflightReport.staleCutPieceCount > 0) {
    const stalePieces = preflightReport.pieceDiffs.filter(d => d.cutContourPotentiallyStale);
    findings.push({
      findingId: 'c1-mfg-stale-cut-contours',
      domainId: 'manufacturing-info-completeness',
      severity: 'ADVISORY_WARNING',
      track: 'proposal',
      title: `${preflightReport.staleCutPieceCount} piece(s) have potentially stale cutting contours`,
      explanation:
        `Edited sew contours on ${stalePieces.map(p => p.pieceCode).join(', ')} diverge from immutable C0-Legacy cutting contours. ` +
        'Cutting offsets are NOT regenerated in TypeScript (cutOffsetSynthesizedInTs: false).',
      sourceEngine: 'manufacturing-preflight',
      sourceCheckId: 'stale-cut-contours',
      authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
      pieceId: stalePieces[0]?.pieceId,
      pieceCode: stalePieces[0]?.pieceCode,
      suggestedAction: 'Review Pre-Flight & Manufacturing Process Advisory before submitting proposals to Python M02e.',
      navigationTarget: {
        targetId: 'nav-mfg-stale-cut',
        label: 'Open Production Pre-Flight',
        environment: 'simulation-production',
        simProdSubView: 'production-overview'
      }
    });
  }

  // Declarative seam allowance conflicts from WP-A4
  if (wpAState) {
    for (const [pieceId, eng] of Object.entries(wpAState.pieceEngineering)) {
      const conflicts = eng.allowanceEvaluation?.conflicts ?? [];
      if (conflicts.length > 0) {
        const pieceCode = pieceCodeById.get(pieceId) ?? pieceId;
        findings.push({
          findingId: `c1-sa-conflicts-${pieceId}`,
          domainId: 'manufacturing-info-completeness',
          severity: 'PROPOSAL_CONFLICT',
          track: 'proposal',
          title: `${conflicts.length} declarative seam-allowance rule conflict(s) on ${pieceCode}`,
          explanation: conflicts.map(c => c.message).join(' '),
          sourceEngine: 'seam-allowance-rules',
          sourceCheckId: `sa-conflicts-${pieceId}`,
          authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
          pieceId,
          pieceCode,
          navigationTarget: makePieceNavTarget(`nav-sa-${pieceId}`, `Inspect ${pieceCode} SA Rules`, pieceId, pieceCode)
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 9. Unassessed Industrial Conditions (NEVER hidden or scored as passing)
  // -------------------------------------------------------------------------
  const unassessedConditions: UnassessedCondition[] = [
    ...(workspaceBundle.draftValidation?.unassessedConditions ?? UNASSESSED_INDUSTRIAL_CONDITIONS),
    {
      id: 'unassessed-python-m02e-cutting-offsets',
      name: 'Certified Cutting-Offset Synthesis (Python M02e / ADR-009)',
      reason: 'Client presentation layer never synthesizes cutting offsets (cutOffsetSynthesizedInTs: false).',
      milestonePrerequisite: 'Python Geometry Engine M02e (Gate Auth-2)'
    },
    {
      id: 'unassessed-ac09-physical-toile',
      name: 'Physical Toile / Real-Garment Calibration (AC-09)',
      reason: '3D simulation remains baseline-only and unverified proposals are not transferred into the solver (AC-09: PENDING).',
      milestonePrerequisite: 'Physical Toile Validation & AC-09 Sign-Off'
    }
  ];

  // Deduplicate unassessed conditions by id
  const dedupedUnassessed: UnassessedCondition[] = [];
  const seenUnassessedIds = new Set<string>();
  for (const cond of unassessedConditions) {
    if (!seenUnassessedIds.has(cond.id)) {
      seenUnassessedIds.add(cond.id);
      dedupedUnassessed.push(cond);
    }
  }

  for (const cond of dedupedUnassessed) {
    findings.push({
      findingId: `c1-unassessed-${cond.id}`,
      domainId: 'unassessed-industrial-conditions',
      severity: 'UNASSESSED',
      track: 'unassessed',
      title: cond.name,
      explanation: `${cond.reason} Prerequisite: ${cond.milestonePrerequisite}.`,
      sourceEngine: 'governance-unassessed-registry',
      sourceCheckId: cond.id,
      authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY'
    });
  }

  // Surface 3D simulation divergence when active proposal exists
  const simDivergence =
    input.precomputedSimulationDivergence ??
    (proposalSummary ? buildSimulationProposalDivergenceReport({ proposalSummary }) : null);
  if (simDivergence?.hasActiveProposalDivergence) {
    findings.push({
      findingId: 'c1-sim-proposal-divergence',
      domainId: 'unassessed-industrial-conditions',
      severity: 'UNASSESSED',
      track: 'unassessed',
      title: '3D Fit Simulation uses baseline geometry only (proposal not transferred)',
      explanation: simDivergence.ac09Explanation,
      sourceEngine: 'simulation-proposal-bridge',
      sourceCheckId: 'sim-baseline-only',
      authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
      navigationTarget: {
        targetId: 'nav-sim-divergence',
        label: 'Open 3D Fit Simulation',
        environment: 'simulation-production',
        simProdSubView: 'prototype-drape-3d'
      }
    });
  }

  // -------------------------------------------------------------------------
  // Aggregate 8 Domain Summaries & Separate Baseline vs Proposal Tracks
  // -------------------------------------------------------------------------
  const domains: QualityDomainSummary[] = QUALITY_DOMAIN_METADATA.map(meta => {
    const domainFindings = findings.filter(f => f.domainId === meta.domainId);
    const counts = buildTrackSummary(domainFindings);
    const sourceEngines = Array.from(new Set(domainFindings.map(f => f.sourceEngine)));
    return {
      domainId: meta.domainId,
      label: meta.label,
      description: meta.description,
      blockingBaselineCount: counts.blockingBaselineCount,
      proposalConflictCount: counts.proposalConflictCount,
      advisoryWarningCount: counts.advisoryWarningCount,
      infoCount: counts.infoCount,
      unassessedCount: counts.unassessedCount,
      totalFindings: counts.totalFindings,
      sourceEngines
    };
  });

  const baselineTrackFindings = findings.filter(
    f => f.track === 'baseline' || f.track === 'baseline-vs-proposal' || f.track === 'unassessed'
  );
  const proposalTrackFindings = findings.filter(
    f => f.track === 'proposal' || f.track === 'baseline-vs-proposal'
  );

  return {
    ...createWpCAuthorityPosture(
      activeProposal ? 'UNVERIFIED_VISUAL_PROPOSAL' : 'C0_LEGACY_PROTOTYPE_ADVISORY'
    ),
    schemaVersion: WP_C_CONTRACTS_SCHEMA_VERSION,
    garmentCategory,
    specificationRevisionId: specRevisionId,
    measurementRevisionId,
    supported,
    unsupportedReason,
    hasActiveProposal: activeProposal,
    baselineBlockingPreserved: true,
    compositeReadinessScoreOmitted: true,
    domains,
    findings,
    baselineSummary: buildTrackSummary(baselineTrackFindings),
    proposalSummary: buildTrackSummary(proposalTrackFindings),
    unassessedConditions: dedupedUnassessed,
    preservedM043Intervals: {
      front: preservedFront,
      back: preservedBack,
      total: preservedTotal
    },
    limitations
  };
}
