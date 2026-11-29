/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C0 Shared Contracts — Unified Pattern Quality Intelligence, Design Intent,
 * End-to-End Traceability, Advisory Manufacturing Process & Workflow Navigation.
 *
 * Strictly additive, immutable, read-only client-side advisory contracts built on top
 * of accepted WP-A and WP-B foundations.
 *
 * MANDATORY GOVERNANCE & AUTHORITY INVARIANTS (D-C1..D-C5, ADR-001):
 * - Every WP-C advisory report enforces literal:
 *     isProductionReady: false
 *     isCertified: false
 *     cutOffsetSynthesizedInTs: false
 *     externalCadInteroperabilityVerified: false
 * - Zero composite production-readiness percentages or fabricated 100-point scores.
 * - Zero mutation of Payload v2 (`patroner.pattern-edit-proposal.v2`) or
 *   Payload v3 (`patroner.pattern-edit-proposal.v3`); no Payload v4 introduced.
 * - Zero mutation of frozen paths or existing 3 independent history stacks.
 */

import type {
  EaseProfile,
  GarmentCategory,
  GarmentConstructionFeature,
  UnassessedCondition
} from '../../../types';
import type { DockTabId, SimulationProductionSubView, StudioEnvironment } from '../../../state/ViewportInteractionContext';
import type { RenderPoint2D } from './pattern-render-artifact';
import type { PreservedM043IntervalMetric } from './wp-b-shared-contracts';
import { WP_A_SUBMISSION_STATUS } from './wp-a-shared-contracts';

// ---------------------------------------------------------------------------
// 0. Schema Version & Mandatory WP-C Authority Posture
// ---------------------------------------------------------------------------

export const WP_C_CONTRACTS_SCHEMA_VERSION = 'patroner.wp-c-intelligence.v1' as const;

export const WP_C_UNVERIFIED_SEW_CONTOUR_LABEL =
  'UNVERIFIED SEW-CONTOUR ESTIMATE — CUT OFFSETS NOT REGENERATED IN TYPESCRIPT' as const;

export type WpCAuthorityTier =
  | 'C0_LEGACY_PROTOTYPE_ADVISORY'
  | 'UNVERIFIED_VISUAL_PROPOSAL';

export interface WpCAuthorityPosture {
  readonly authorityTier: WpCAuthorityTier;
  readonly submissionStatus: typeof WP_A_SUBMISSION_STATUS;
  readonly isProductionReady: false;
  readonly isCertified: false;
  readonly cutOffsetSynthesizedInTs: false;
  readonly externalCadInteroperabilityVerified: false;
  readonly disclosureText: string;
}

export const DEFAULT_WP_C_DISCLOSURE_TEXT =
  'Client-side WP-C advisory intelligence only (isCertified: false, isProductionReady: false, cutOffsetSynthesizedInTs: false, externalCadInteroperabilityVerified: false). Authoritative geometry, cutting offsets, grading, physical toile validation (AC-09), and certification remain gated on Python M01–M03 and formal governance review.';

export function createWpCAuthorityPosture(
  authorityTier: WpCAuthorityTier = 'C0_LEGACY_PROTOTYPE_ADVISORY',
  disclosureText: string = DEFAULT_WP_C_DISCLOSURE_TEXT
): WpCAuthorityPosture {
  return {
    authorityTier,
    submissionStatus: WP_A_SUBMISSION_STATUS,
    isProductionReady: false,
    isCertified: false,
    cutOffsetSynthesizedInTs: false,
    externalCadInteroperabilityVerified: false,
    disclosureText
  };
}

// ---------------------------------------------------------------------------
// 1. WP-C5 Shared Cross-Environment Workflow Navigation Contract
// ---------------------------------------------------------------------------

export type WorkflowCadViewMode = 'pieces' | 'assembly' | 'grading' | 'fit';

export interface WorkflowNavigationTarget {
  readonly targetId: string;
  readonly label: string;
  readonly environment?: StudioEnvironment;
  readonly simProdSubView?: SimulationProductionSubView;
  readonly dockTab?: DockTabId;
  readonly cadViewMode?: WorkflowCadViewMode;
  readonly pieceId?: string;
  readonly pieceCode?: string;
  readonly seamId?: string;
  readonly segmentId?: string;
  readonly diagnosticKey?: string;
  readonly assemblyNodeId?: string;
  readonly focusPointBoardCm?: RenderPoint2D | null;
}

// ---------------------------------------------------------------------------
// 2. WP-C1 Unified Pattern Quality Intelligence Contracts
// ---------------------------------------------------------------------------

export type QualitySeverity =
  | 'BLOCKING_BASELINE'
  | 'PROPOSAL_CONFLICT'
  | 'ADVISORY_WARNING'
  | 'INFO'
  | 'UNASSESSED';

export type QualityDomainId =
  | 'geometry-integrity'
  | 'seam-compatibility'
  | 'ease-distribution'
  | 'dart-integrity'
  | 'construction-consistency'
  | 'piece-completeness'
  | 'manufacturing-info-completeness'
  | 'unassessed-industrial-conditions';

export type QualityComparisonTrack =
  | 'baseline'
  | 'proposal'
  | 'baseline-vs-proposal'
  | 'unassessed';

export interface PatternQualityFinding {
  readonly findingId: string;
  readonly domainId: QualityDomainId;
  readonly severity: QualitySeverity;
  readonly track: QualityComparisonTrack;
  readonly title: string;
  readonly explanation: string;
  readonly sourceEngine: string;
  readonly sourceCheckId: string;
  readonly authorityTier: WpCAuthorityTier;
  readonly pieceId?: string;
  readonly pieceCode?: string;
  readonly seamId?: string;
  readonly segmentId?: string;
  readonly measuredValue?: string;
  readonly expectedValue?: string;
  readonly deviationCm?: number;
  readonly toleranceCm?: number;
  /** Preserved M04.3 ± uncertainty interval when sourced from bodice-sleeve assembly */
  readonly preservedInterval?: PreservedM043IntervalMetric;
  readonly suggestedAction?: string;
  readonly navigationTarget?: WorkflowNavigationTarget;
}

export interface QualityDomainSummary {
  readonly domainId: QualityDomainId;
  readonly label: string;
  readonly description: string;
  readonly blockingBaselineCount: number;
  readonly proposalConflictCount: number;
  readonly advisoryWarningCount: number;
  readonly infoCount: number;
  readonly unassessedCount: number;
  readonly totalFindings: number;
  readonly sourceEngines: readonly string[];
}

export interface QualityTrackSummary {
  readonly blockingBaselineCount: number;
  readonly proposalConflictCount: number;
  readonly advisoryWarningCount: number;
  readonly infoCount: number;
  readonly unassessedCount: number;
  readonly totalFindings: number;
}

export interface UnifiedPatternQualityReport extends WpCAuthorityPosture {
  readonly schemaVersion: typeof WP_C_CONTRACTS_SCHEMA_VERSION;
  readonly garmentCategory: GarmentCategory;
  readonly specificationRevisionId: string;
  readonly measurementRevisionId: string;
  readonly supported: boolean;
  readonly unsupportedReason: string | null;
  readonly hasActiveProposal: boolean;
  /** Explicit guarantee that active proposals never suppress baseline blocking findings */
  readonly baselineBlockingPreserved: true;
  /** Explicit guarantee that no fabricated percentage/100-point score is emitted */
  readonly compositeReadinessScoreOmitted: true;
  readonly domains: readonly QualityDomainSummary[];
  readonly findings: readonly PatternQualityFinding[];
  readonly baselineSummary: QualityTrackSummary;
  readonly proposalSummary: QualityTrackSummary;
  readonly unassessedConditions: readonly UnassessedCondition[];
  readonly preservedM043Intervals: {
    readonly front: PreservedM043IntervalMetric | null;
    readonly back: PreservedM043IntervalMetric | null;
    readonly total: PreservedM043IntervalMetric | null;
  };
  readonly limitations: readonly string[];
}

// ---------------------------------------------------------------------------
// 3. WP-C2 Design Intent, Fabric Mechanics & Epistemic Specification Contracts
// ---------------------------------------------------------------------------

export type ConstructionFeatureCategory = GarmentConstructionFeature['category'];

export const CONSTRUCTION_FEATURE_CATEGORIES: readonly ConstructionFeatureCategory[] = [
  'closure',
  'waistband',
  'pocket',
  'hem',
  'dart',
  'vent',
  'neckline'
] as const;

export interface ConstructionFeatureBinding {
  readonly featureId: string;
  readonly category: ConstructionFeatureCategory;
  readonly name: string;
  readonly description: string;
  readonly patternImpact: string;
  readonly targetPieceCodes: readonly string[];
  readonly seamRoles: readonly string[];
  readonly provenance: DesignFieldOriginCategory;
  readonly advisoryEngineeringNote: string;
}

export type DesignFieldOriginCategory =
  | 'user-authored'
  | 'user-approved'
  | 'baseline-derived'
  | 'ai-proposed'
  | 'demonstration-synthesis'
  | 'system-derived';

export interface PromotionEpistemicChecklistItem {
  readonly fieldKey: string;
  readonly label: string;
  readonly selectedForPromotion: boolean;
  readonly originCategory: DesignFieldOriginCategory;
  readonly mappedSpecFieldProvenance:
    | 'missing'
    | 'explicit-null'
    | 'explicit-value'
    | 'approved-project-default'
    | 'system-derived'
    | 'ai-proposed'
    | 'user-measured'
    | 'user-approved';
  readonly valueSummary: string;
  readonly epistemicTag: string | null;
  readonly requiresDesignerReview: boolean;
  readonly rationale: string;
}

export interface PromotionEpistemicChecklist extends WpCAuthorityPosture {
  readonly schemaVersion: typeof WP_C_CONTRACTS_SCHEMA_VERSION;
  readonly resultingIsApproved: false;
  readonly resultingApprovalState: 'draft';
  readonly sourceCandidateId: string | null;
  readonly sourceCandidateOutcome: string | null;
  readonly referencedAssetIds: readonly string[];
  readonly analyzedReferenceImages: boolean;
  readonly items: readonly PromotionEpistemicChecklistItem[];
  readonly excludedCategories: readonly string[];
  readonly aiOrDemoFieldCount: number;
  readonly userAuthoredFieldCount: number;
  readonly baselineRetainedFieldCount: number;
}

export interface FabricEaseDimensionClarity {
  readonly dimension: 'bust' | 'waist' | 'lowHip';
  readonly label: string;
  readonly status: 'available' | 'unavailable';
  readonly bodyMeasurementCm: number;
  readonly baselineMovementEaseCm: number;
  readonly designEaseCm: number | null;
  readonly stretchDeductionCm: number | null;
  readonly thicknessAllowanceCm: number | null;
  readonly totalAppliedEaseCm: number | null;
  readonly finishedGarmentDimensionCm: number | null;
  readonly shrinkageCompensationCm: number | null;
  readonly preShrinkCuttingDimensionCm: number | null;
  readonly unavailableReason?: string;
}

export interface FabricEaseClaritySummary extends WpCAuthorityPosture {
  readonly schemaVersion: typeof WP_C_CONTRACTS_SCHEMA_VERSION;
  readonly fabricId: string;
  readonly fabricName: string;
  readonly composition: string;
  readonly gsm: number;
  readonly thicknessMm: number;
  readonly warpShrinkagePct: number;
  readonly weftShrinkagePct: number;
  readonly warpStretchPct: number;
  readonly weftStretchPct: number;
  readonly biasStretchPct: number;
  readonly moldingFactor: number;
  readonly provenance: string;
  readonly evidenceTierLabel: string;
  readonly isLaboratoryCalibrated: boolean;
  readonly isIllustrativeReference: boolean;
  readonly easeProfile: EaseProfile;
  readonly dimensions: readonly FabricEaseDimensionClarity[];
  readonly sleeveCapEase: {
    readonly strategy: string;
    readonly baseStrategyEaseCm: number;
    readonly adaptedCapEaseCm: number;
    readonly minCapEaseCm: number;
    readonly maxCapEaseCm: number;
    readonly moldingFactor: number;
    readonly crimpCapacityDescription: string;
    readonly isCalculationAvailable: boolean;
  } | null;
  readonly handlingNotes: readonly string[];
  readonly auditWarnings: readonly string[];
}

// ---------------------------------------------------------------------------
// 4. WP-C3 Design-to-Production Traceability & Revision Comparison Contracts
// ---------------------------------------------------------------------------

export type TraceabilityNodeKind =
  | 'studio-concept'
  | 'source-asset'
  | 'ai-candidate'
  | 'spec-revision'
  | 'measurement-revision'
  | 'pattern-piece'
  | 'wp-a-operation'
  | 'm05-production-sheet'
  | 'm05-bom-item'
  | 'm05-sewing-operation';

export type TraceabilityNodeStatus =
  | 'current'
  | 'advisory-proposal'
  | 'stale'
  | 'blocked'
  | 'missing-evidence'
  | 'historical';

export interface TraceabilityNode {
  readonly nodeId: string;
  readonly kind: TraceabilityNodeKind;
  readonly label: string;
  readonly subtitle: string;
  readonly status: TraceabilityNodeStatus;
  readonly authorityTier: WpCAuthorityTier;
  readonly revisionRef?: string;
  readonly pieceId?: string;
  readonly pieceCode?: string;
  readonly navigationTarget?: WorkflowNavigationTarget;
}

export type TraceabilityEdgeRelation =
  | 'inspires'
  | 'proposes'
  | 'promotes-to'
  | 'governs-draft'
  | 'sizes-draft'
  | 'modifies-proposal'
  | 'documents-sheet'
  | 'drives-bom'
  | 'sequences-sewing';

export interface TraceabilityEdge {
  readonly edgeId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly relation: TraceabilityEdgeRelation;
  readonly label: string;
}

export type RevisionDiffAvailability =
  | 'changed'
  | 'unchanged'
  | 'missing-source-evidence';

export interface RevisionDiffFieldChange {
  readonly fieldKey: string;
  readonly label: string;
  readonly availability: RevisionDiffAvailability;
  readonly baselineValue: string | null;
  readonly targetValue: string | null;
  readonly downstreamImpact: string;
  readonly affectedNodeIds: readonly string[];
}

export interface RevisionComparisonSnapshot {
  readonly snapshotId: string;
  readonly label: string;
  readonly kind: 'concept-history' | 'committed-baseline' | 'current-working' | 'active-proposal';
  readonly revisionRef: string;
  readonly garmentCategory: GarmentCategory;
  readonly available: boolean;
}

export interface RevisionDiffComparison {
  readonly fromSnapshotId: string;
  readonly toSnapshotId: string;
  readonly fromLabel: string;
  readonly toLabel: string;
  readonly changedCount: number;
  readonly unchangedCount: number;
  readonly missingEvidenceCount: number;
  readonly fieldChanges: readonly RevisionDiffFieldChange[];
}

export interface StalenessRootCauseAttribution {
  readonly artifactNodeId: string;
  readonly artifactLabel: string;
  readonly reason: string;
  readonly upstreamCauseNodeIds: readonly string[];
  readonly upstreamCauseSummary: string;
  readonly recommendedAction: string;
  readonly navigationTarget?: WorkflowNavigationTarget;
}

export interface DesignToProductionTraceabilityReport extends WpCAuthorityPosture {
  readonly schemaVersion: typeof WP_C_CONTRACTS_SCHEMA_VERSION;
  readonly nodes: readonly TraceabilityNode[];
  readonly edges: readonly TraceabilityEdge[];
  readonly availableSnapshots: readonly RevisionComparisonSnapshot[];
  readonly defaultComparison: RevisionDiffComparison;
  readonly stalenessAttributions: readonly StalenessRootCauseAttribution[];
  readonly staleNodeCount: number;
  readonly sourceRecordsUntouched: true;
  readonly payloadV2AndV3Untouched: true;
}

// ---------------------------------------------------------------------------
// 5. WP-C4 Advisory Manufacturing Process & Workmanship Contracts
// ---------------------------------------------------------------------------

export type ManufacturingProcessStageId =
  | 'prep-stay'
  | 'sub-assembly'
  | 'main-assembly'
  | 'finishing';

export interface ManufacturingAllowanceConflictDetail {
  readonly id: string;
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly targetRef: string;
  readonly segmentId: string | null;
  readonly code: string;
  readonly severity: 'warning' | 'error';
  readonly message: string;
  readonly deltaCm: number | null;
  readonly navigationTarget?: WorkflowNavigationTarget;
}

export interface ManufacturingProcessStageSummary {
  readonly stageId: ManufacturingProcessStageId;
  readonly label: string;
  readonly description: string;
  readonly baselineOperations: readonly {
    readonly operationCode: string;
    readonly sequenceOrder: number;
    readonly title: string;
    readonly stitchClassIso4915: string;
    readonly seamAllowanceCm: number;
    readonly traceablePieceIds: readonly string[];
  }[];
  readonly proposalDeltas: readonly ManufacturingOperationDelta[];
  readonly allowanceConflicts: readonly ManufacturingAllowanceConflictDetail[];
}

export interface ManufacturingOperationDelta {
  readonly deltaId: string;
  readonly stageId: ManufacturingProcessStageId;
  readonly kind:
    | 'added-dart-operation'
    | 'modified-dart-operation'
    | 'added-internal-construction'
    | 'updated-seam-allowance'
    | 'updated-notch-alignment'
    | 'sew-contour-perimeter-shift';
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly title: string;
  readonly summary: string;
  readonly advisoryOnlyNote: string;
  readonly navigationTarget?: WorkflowNavigationTarget;
}

export interface ManufacturingNotchDelta {
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly baselineNotchCount: number;
  readonly proposedAddedNotchCount: number;
  readonly proposedDrillCount: number;
  readonly details: readonly string[];
}

export interface ManufacturingAllowanceDelta {
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly baselineDefaultCm: number | null;
  readonly proposedDefaultCm: number | null;
  /** Inherited source-artifact per-edge baseline seam-allowance rules (not proposal deltas) */
  readonly baselineSegmentRuleCount: number;
  /** Genuine user-authored or demonstrably modified WP-A4 segment rule overrides */
  readonly segmentOverrideCount: number;
  readonly cornerOverrideCount: number;
  /** Genuine declarative seam-allowance rule conflicts (tracked separately from distance divergence) */
  readonly conflictCount: number;
  readonly conflicts: readonly ManufacturingAllowanceConflictDetail[];
  readonly cutContourPotentiallyStale: boolean;
}

export interface PieceSewPerimeterThreadEstimate {
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly pieceName: string;
  readonly unfoldedMultiplier: number;
  readonly baselineSewPerimeterCm: number | null;
  readonly proposedSewPerimeterCm: number | null;
  readonly sewPerimeterDeltaCm: number | null;
  readonly baselineThreadMetersPerGarment: number | null;
  readonly proposedThreadMetersPerGarment: number | null;
  readonly threadDeltaMetersPerGarment: number | null;
  readonly estimateLabel: typeof WP_C_UNVERIFIED_SEW_CONTOUR_LABEL;
  readonly status: 'computed' | 'indeterminate';
  readonly note?: string;
}

export interface ManufacturingBomAdvisoryDelta {
  readonly basis: 'advisory-proposal-projection';
  readonly estimateLabel: typeof WP_C_UNVERIFIED_SEW_CONTOUR_LABEL;
  readonly cutOffsetSynthesizedInTs: false;
  readonly cuttingContourAreaRecalculated: false;
  readonly lockstitchMultiplierUsed: number;
  readonly threadWastageFactorUsed: number;
  readonly baselineTotalSewPerimeterCm: number;
  readonly proposedTotalSewPerimeterCm: number;
  readonly sewPerimeterDeltaCm: number;
  readonly baselineAdvisoryThreadMeters: number;
  readonly proposedAdvisoryThreadMeters: number;
  readonly advisoryThreadDeltaMeters: number;
  readonly pieceEstimates: readonly PieceSewPerimeterThreadEstimate[];
  readonly yieldDisclosure: string;
}

export interface FabricWorkmanshipAdvisory {
  readonly fabricId: string;
  readonly fabricName: string;
  readonly evidenceTier: string;
  readonly isLaboratoryCertified: false;
  readonly warpShrinkagePct: number;
  readonly weftShrinkagePct: number;
  readonly preWashAdvisory: string;
  readonly needleRecommendation: string;
  readonly pressingTemperatureAdvisory: string;
  readonly directionalBehaviorSummary: string;
  readonly handlingNotes: readonly string[];
  readonly auditWarnings: readonly string[];
}

export interface ManufacturingQcReference {
  readonly checkpointId: string;
  readonly checkpointName: string;
  readonly criterion: string;
  readonly toleranceSpec: string;
  readonly affectedByProposal: boolean;
  readonly proposalAdvisoryNote: string | null;
}

export interface ManufacturingProcessAdvisoryReport extends WpCAuthorityPosture {
  readonly schemaVersion: typeof WP_C_CONTRACTS_SCHEMA_VERSION;
  readonly basis: 'advisory-proposal-projection';
  readonly canonicalProductionRecordsUntouched: true;
  readonly canonicalDxfUntouched: true;
  readonly canonicalBomUntouched: true;
  readonly hasActiveProposalDeltas: boolean;
  readonly garmentCategory: GarmentCategory;
  readonly supported: boolean;
  readonly stages: readonly ManufacturingProcessStageSummary[];
  readonly operationDeltas: readonly ManufacturingOperationDelta[];
  readonly notchDeltas: readonly ManufacturingNotchDelta[];
  readonly allowanceDeltas: readonly ManufacturingAllowanceDelta[];
  /** Dedicated SA rule conflict list (independent of distance divergence) */
  readonly allowanceConflicts: readonly ManufacturingAllowanceConflictDetail[];
  readonly totalAllowanceConflictCount: number;
  readonly bomAdvisoryDelta: ManufacturingBomAdvisoryDelta;
  readonly fabricWorkmanship: FabricWorkmanshipAdvisory;
  readonly qcCheckpoints: readonly ManufacturingQcReference[];
  readonly limitations: readonly string[];
}
