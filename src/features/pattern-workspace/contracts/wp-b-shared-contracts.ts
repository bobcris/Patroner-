/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B Shared Contracts — Cross-Environment Pattern Engineering Bridge,
 * Advisory Grading/Assembly Analysis & Hub Modularization.
 *
 * Additive, immutable, versioned contracts extending `pattern-render-artifact.ts`
 * and `wp-a-shared-contracts.ts` WITHOUT duplicating piece geometry registries,
 * without adding a fourth history stack, and without mutating frozen C0-Legacy
 * `src/engine/` or Python `services/geometry-engine/` contracts.
 *
 * MANDATORY AUTHORITY INVARIANTS (ADR-001, D-B1..D-B5):
 * - Every WP-B advisory output carries `isProductionReady: false`,
 *   `externalCadInteroperabilityVerified: false`, `cutOffsetSynthesizedInTs: false`,
 *   and `submissionStatus: 'READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED'`.
 * - Payload v3 (`patroner.pattern-edit-proposal.v3`) is an additive outer envelope
 *   that embeds verbatim Payload v2 (`patroner.pattern-edit-proposal.v2`) unchanged.
 * - Grading nest analysis is strictly restricted to authorized Bodice grading;
 *   P1-3 Skirt grading remains NOT AUTHORIZED and fails closed.
 */

import type {
  BodiceDartStyle,
  GarmentCategory,
  SleeveEaseStrategy
} from '../../../types';
import type {
  PatternArtifactCoordinateFrame,
  RenderPoint2D
} from './pattern-render-artifact';
import {
  WP_A_AUTHORITY_TIER,
  WP_A_SUBMISSION_STATUS,
  type WpAProposalPayloadV2
} from './wp-a-shared-contracts';

// ---------------------------------------------------------------------------
// 0. Schema Versions & Mandatory Advisory Authority Envelope
// ---------------------------------------------------------------------------

export const WP_B_CONTRACTS_SCHEMA_VERSION = 'patroner.wp-b-advisory.v1' as const;
export const WP_B_PAYLOAD_V3_SCHEMA_VERSION = 'patroner.pattern-edit-proposal.v3' as const;
export const WP_B_LEGACY_ADVISORY_TIER = 'C0_LEGACY_PROTOTYPE_ADVISORY' as const;

export const WP_B_ADVISORY_DISCLOSURE_TEXT =
  'Client-side WP-B advisory analysis only (isCertified: false, isProductionReady: false, externalCadInteroperabilityVerified: false, cutOffsetSynthesizedInTs: false). Authoritative geometry, cutting offsets, grading, and certification require the Python geometry engine.';

export type WpBAuthorityTier =
  | typeof WP_A_AUTHORITY_TIER
  | typeof WP_B_LEGACY_ADVISORY_TIER;

export interface WpBAdvisoryDisclosure {
  readonly authorityTier: WpBAuthorityTier;
  readonly submissionStatus: typeof WP_A_SUBMISSION_STATUS;
  readonly isCertified: false;
  readonly isProductionReady: false;
  readonly externalCadInteroperabilityVerified: false;
  readonly cutOffsetSynthesizedInTs: false;
  readonly disclosureText: string;
}

export function createWpBAdvisoryDisclosure(
  authorityTier: WpBAuthorityTier = WP_A_AUTHORITY_TIER,
  disclosureText: string = WP_B_ADVISORY_DISCLOSURE_TEXT
): WpBAdvisoryDisclosure {
  return {
    authorityTier,
    submissionStatus: WP_A_SUBMISSION_STATUS,
    isCertified: false,
    isProductionReady: false,
    externalCadInteroperabilityVerified: false,
    cutOffsetSynthesizedInTs: false,
    disclosureText
  };
}

// ---------------------------------------------------------------------------
// 1. WP-B0 / WP-B5 — Workspace Source Fingerprint & Revision Drift Contracts
// ---------------------------------------------------------------------------

export interface WorkspaceSourceContextSnapshot {
  readonly specificationId: string;
  readonly specificationVersion: string;
  readonly garmentCategory: GarmentCategory;
  readonly silhouette: string;
  readonly lengthCm: number;
  readonly easeProfile: string;
  readonly fabricId: string;
  readonly activeSizeLabel: string;
  readonly measurementRevisionKey: string;
  readonly bodiceDartStyle: BodiceDartStyle;
  readonly sleeveEaseStrategy: SleeveEaseStrategy;
  readonly sourceArtifactRevisionId: string;
  readonly sourceGeometryFingerprint: string;
}

export type DriftSourceDimension =
  | 'measurement'
  | 'active-size'
  | 'specification'
  | 'garment-category'
  | 'dart-style'
  | 'ease-strategy';

export interface DriftDimensionChange {
  readonly dimension: DriftSourceDimension;
  readonly label: string;
  readonly originValue: string;
  readonly currentValue: string;
  readonly severity: 'info' | 'warning' | 'blocking';
  readonly impactSummary: string;
}

export type OperationDriftDisposition =
  | 'valid-against-origin'
  | 'stale-derived-proposal'
  | 'invalidated-operation'
  | 'unresolved-lineage-reference';

export interface AffectedOperationDriftEntry {
  readonly opId: string;
  readonly sequence: number;
  readonly domain: string;
  readonly kind: string;
  readonly pieceId: string | null;
  readonly disposition: OperationDriftDisposition;
  readonly triggeringDimensions: readonly DriftSourceDimension[];
  readonly reason: string;
}

export type WorkspaceDriftStatus =
  | 'aligned'
  | 'source-changed-proposal-stale'
  | 'category-mismatch-reconciliation-required';

export interface WorkspaceRevisionDriftReport extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
  readonly status: WorkspaceDriftStatus;
  readonly originContext: WorkspaceSourceContextSnapshot;
  readonly currentContext: WorkspaceSourceContextSnapshot;
  readonly changedDimensions: readonly DriftDimensionChange[];
  readonly affectedPieceIds: readonly string[];
  readonly affectedOperations: readonly AffectedOperationDriftEntry[];
  readonly preservedOriginalHistory: true;
  readonly silentlyRewritten: false;
  readonly silentlyDiscarded: false;
  readonly summaryMessage: string;
}

// ---------------------------------------------------------------------------
// 2. WP-B0 — Lightweight Read-Only Cross-Environment Proposal Summary
// ---------------------------------------------------------------------------

export interface CrossEnvProposalSummary extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
  /** Non-sensitive deterministic summary revision token (never a cryptographic approval) */
  readonly summaryRevisionKey: string;
  readonly sourceArtifactRevisionId: string;
  readonly activeSpecId: string;
  readonly activeSpecName: string;
  readonly activeGarmentCategory: GarmentCategory;
  readonly activeSizeLabel: string;
  readonly hasActiveProposal: boolean;
  readonly editedPieceIds: readonly string[];
  readonly editedPieceCodes: readonly string[];
  readonly totalActiveOps: number;
  readonly invalidatedOpCount: number;
  readonly seamPairCount: number;
  readonly declarativeSaRuleCount: number;
  readonly proposedNotchCount: number;
  readonly proposedDrillCount: number;
  readonly proposedDartCount: number;
  readonly productionAnnotationPieceCount: number;
  readonly cutContourPotentiallyStalePieceIds: readonly string[];
  readonly driftStatus: WorkspaceDriftStatus;
  readonly driftChangedDimensions: readonly DriftSourceDimension[];
  readonly driftSummaryMessage: string;
}

// ---------------------------------------------------------------------------
// 3. WP-B1 — Advisory Grading Nest & Vector Analysis (Bodice Only)
// ---------------------------------------------------------------------------

export type GradeNestStackAnchor =
  | 'centroid'
  | 'center-axis-waist'
  | 'shoulder-neck-point'
  | 'armhole-pitch'
  | 'bounding-box-origin';

export type GradedPieceSlot = 'bodice-front' | 'bodice-back' | 'sleeve';

export interface GradedNestLandmark {
  readonly landmarkId: string;
  readonly label: string;
  readonly pieceSlot: GradedPieceSlot;
  readonly localCm: RenderPoint2D;
  readonly stackedBoardCm: RenderPoint2D;
}

export interface GradedNestCardinalVector {
  readonly vectorId: string;
  readonly pieceSlot: GradedPieceSlot;
  readonly pieceCode: string;
  readonly landmarkId: string;
  readonly landmarkLabel: string;
  readonly fromSize: string;
  readonly toSize: string;
  readonly originStackedCm: RenderPoint2D;
  readonly targetStackedCm: RenderPoint2D;
  readonly dxCm: number;
  readonly dyCm: number;
  readonly magnitudeCm: number;
}

export interface GradedNestSizeMetrics {
  readonly size: string;
  readonly isBaseSize: boolean;
  readonly isValid: boolean;
  readonly bustCm: number;
  readonly waistCm: number;
  readonly hipCm: number;
  readonly bodiceArmholeTotalCm: number | null;
  readonly sleeveCapTotalCm: number | null;
  readonly capEaseCm: number | null;
  readonly capEasePct: number | null;
  readonly totalPieceAreaCm2: number;
  readonly anchorShiftBySlot: Readonly<Record<GradedPieceSlot, RenderPoint2D>>;
  readonly piecePathsBySlot: Readonly<
    Record<
      GradedPieceSlot,
      {
        readonly pieceId: string;
        readonly pieceCode: string;
        readonly cutPathData: string;
        readonly sewPathData: string | null;
        readonly boundsCm: {
          readonly minX: number;
          readonly minY: number;
          readonly maxX: number;
          readonly maxY: number;
        };
      } | null
    >
  >;
}

export interface BaseProposalGradingDivergence {
  readonly hasDivergence: boolean;
  readonly baseSize: string;
  readonly editedPieceIds: readonly string[];
  readonly editedPieceCodes: readonly string[];
  readonly perimeterDeltaByPieceCode: Readonly<Record<string, number>>;
  readonly disclosureMessage: string;
}

export type GradedNestAnalysisReport =
  | (WpBAdvisoryDisclosure & {
      readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
      readonly supported: false;
      readonly category: GarmentCategory;
      readonly unsupportedReason: string;
      readonly p13Authorized: false;
      readonly availableSizes: readonly string[];
      readonly visibleSizes: readonly string[];
      readonly stackAnchor: GradeNestStackAnchor;
      readonly sizeMetrics: readonly [];
      readonly cardinalVectors: readonly [];
      readonly baseProposalDivergence: BaseProposalGradingDivergence;
    })
  | (WpBAdvisoryDisclosure & {
      readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
      readonly supported: true;
      readonly category: 'bodice';
      readonly p13Authorized: false;
      readonly baseSize: string;
      readonly availableSizes: readonly string[];
      readonly visibleSizes: readonly string[];
      readonly stackAnchor: GradeNestStackAnchor;
      readonly slotBaseOffsetsCm: Readonly<Record<GradedPieceSlot, RenderPoint2D>>;
      readonly sizeMetrics: readonly GradedNestSizeMetrics[];
      readonly cardinalVectors: readonly GradedNestCardinalVector[];
      readonly baseProposalDivergence: BaseProposalGradingDivergence;
      readonly unavailableDataNotes: readonly string[];
    });

// ---------------------------------------------------------------------------
// 4. WP-B2 — Unified Multi-Piece Advisory Assembly Graph
// ---------------------------------------------------------------------------

export type AssemblyNodeSource =
  | 'm043-bodice-sleeve'
  | 'wp-a1-seam-pair'
  | 'baseline-piece-seam';

export type AssemblyNumericMethod =
  | 'm043-interval-bounded-arc'
  | 'wp-a1-cubic-arc-estimate'
  | 'c0-baseline-seam-metadata';

export interface PreservedM043IntervalMetric {
  readonly label: string;
  readonly bodiceArcCm: number;
  readonly bodiceUncertaintyCm: number;
  readonly sleeveArcCm: number;
  readonly sleeveUncertaintyCm: number;
  readonly easeCm: number;
  readonly easeUncertaintyCm: number;
  readonly strictGateThresholdCm: number;
  readonly gatePassed: boolean;
}

export interface UnifiedAssemblySeamNode {
  readonly nodeId: string;
  readonly label: string;
  readonly source: AssemblyNodeSource;
  readonly primaryPieceId: string;
  readonly primaryPieceCode: string;
  readonly secondaryPieceId: string | null;
  readonly secondaryPieceCode: string | null;
  readonly primarySegmentIds: readonly string[];
  readonly secondarySegmentIds: readonly string[];
  readonly baselineMethod: AssemblyNumericMethod;
  readonly baselineLengthACm: number | null;
  readonly baselineLengthBCm: number | null;
  readonly baselineDeltaCm: number | null;
  /** Preserved verbatim from M04.3 — never collapsed to scalar */
  readonly m043Interval?: PreservedM043IntervalMetric;
  readonly proposalMethod: AssemblyNumericMethod | null;
  readonly proposalLengthACm: number | null;
  readonly proposalLengthBCm: number | null;
  readonly proposalDeltaCm: number | null;
  readonly proposalImpactDeltaCm: number | null;
  readonly targetEaseCm: number;
  readonly status:
    | 'aligned'
    | 'advisory-ease-shift'
    | 'tolerance-warning'
    | 'unresolved-or-stale';
  readonly statusNote: string;
  readonly focusPointBoardCm: RenderPoint2D | null;
  readonly diagnosticAnchorKeys: readonly string[];
}

export interface UnifiedAssemblyReport extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
  readonly category: GarmentCategory;
  readonly supported: boolean;
  readonly m043PreservedSummary: {
    readonly present: boolean;
    readonly overallStatus: string | null;
    readonly strictUncertaintyGateActive: boolean;
    readonly strictUncertaintyThresholdCm: number | null;
    readonly frontEaseInterval: PreservedM043IntervalMetric | null;
    readonly backEaseInterval: PreservedM043IntervalMetric | null;
    readonly totalEaseInterval: PreservedM043IntervalMetric | null;
    readonly governanceDisclosure: string | null;
  };
  readonly seamNodes: readonly UnifiedAssemblySeamNode[];
  readonly unresolvedOrStaleCount: number;
  readonly originalDiagnosticsAnchoredCount: number;
  readonly proposalAdvisoryCount: number;
  readonly limitations: readonly string[];
}

// ---------------------------------------------------------------------------
// 5. WP-B3 — Advisory Manufacturing Pre-Flight Report
// ---------------------------------------------------------------------------

export interface AllowanceRuleComparisonItem {
  readonly ruleId: string;
  readonly segmentId: string;
  readonly edgeRole: string;
  readonly baselineAllowanceCm: number | null;
  readonly proposedAllowanceCm: number;
  readonly deltaCm: number | null;
  readonly cornerJoinStyle: string;
  readonly conflictCount: number;
}

export interface PieceManufacturingPreflightDiff {
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly pieceName: string;
  readonly sewContourEdited: boolean;
  readonly cutContourPotentiallyStale: boolean;
  readonly baselineDefaultAllowanceCm: number | null;
  readonly proposedDefaultAllowanceCm: number | null;
  readonly baselineSeamAllowanceRoles: readonly {
    readonly role: string;
    readonly allowanceCm: number;
  }[];
  readonly proposedAllowanceComparisons: readonly AllowanceRuleComparisonItem[];
  readonly cornerOverrideCount: number;
  readonly baselineNotchCount: number;
  readonly proposedNotchCount: number;
  readonly proposedDrillCount: number;
  readonly internalLineCount: number;
  readonly proposedAnnotationSummary: {
    readonly cutQuantityNote: string | null;
    readonly onFoldDeclared: boolean | null;
    readonly fabricNote: string | null;
    readonly interfacingNote: string | null;
    readonly productionNotes: string | null;
    readonly hasGrainlineOverride: boolean;
  };
  readonly unresolvedNotes: readonly string[];
}

export interface ManufacturingPreflightReport extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
  readonly canonicalDxfUntouched: true;
  readonly canonicalBomUntouched: true;
  readonly canonicalProductionSheetsUntouched: true;
  readonly baselineRevisionId: string | null;
  readonly exportGatePermitted: boolean;
  readonly exportGateRejectionCode: string | null;
  readonly exportGateBlockingReasons: readonly string[];
  readonly hasAnyProposalChanges: boolean;
  readonly staleCutPieceCount: number;
  readonly pieceDiffs: readonly PieceManufacturingPreflightDiff[];
  readonly notCalculatedDisclosures: readonly string[];
}

// ---------------------------------------------------------------------------
// 6. WP-B4 — 3D Simulation Proposal Divergence & AC-09 Advisory Bridge
// ---------------------------------------------------------------------------

export interface AnalyticalBenchmarkProvenanceEntry {
  readonly benchmarkId: string;
  readonly name: string;
  readonly status: 'PASS' | 'FAIL' | 'UNASSESSED';
  readonly metricSummary: string;
  readonly qualificationBoundary: string;
}

export interface SimulationProposalDivergenceReport extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_CONTRACTS_SCHEMA_VERSION;
  readonly simulationUsesBaselineGeometryOnly: true;
  readonly proposalIncorporatedIntoSimulation: false;
  readonly ac09BaselineLocked: true;
  readonly ac09Status: 'PENDING';
  readonly hasActiveProposalDivergence: boolean;
  readonly editedPieceCodes: readonly string[];
  readonly activeProposalOpCount: number;
  readonly measurementOrSpecDrifted: boolean;
  readonly solverVersion: string;
  readonly solverAuthorityNote: string;
  readonly benchmarks: readonly AnalyticalBenchmarkProvenanceEntry[];
  readonly ac09Explanation: string;
}

// ---------------------------------------------------------------------------
// 7. WP-B5 — Additive Read-Only Payload v3 Envelope (Preserving v2 Verbatim)
// ---------------------------------------------------------------------------

export interface WpBProposalPayloadV3 extends WpBAdvisoryDisclosure {
  readonly schemaVersion: typeof WP_B_PAYLOAD_V3_SCHEMA_VERSION;
  readonly embeddedV2SchemaVersion: WpAProposalPayloadV2['schemaVersion'];
  readonly coordinateFrame: PatternArtifactCoordinateFrame;
  /** Verbatim embedded Payload v2 object — strictly backward-compatible */
  readonly payloadV2: WpAProposalPayloadV2;
  readonly crossEnvironmentSummary: CrossEnvProposalSummary;
  readonly revisionDrift: WorkspaceRevisionDriftReport;
  readonly advisorySections: {
    readonly gradingNest: GradedNestAnalysisReport | null;
    readonly unifiedAssembly: UnifiedAssemblyReport | null;
    readonly manufacturingPreflight: ManufacturingPreflightReport | null;
    readonly simulationDivergence: SimulationProposalDivergenceReport | null;
  };
  readonly unavailableSections: readonly {
    readonly section: 'gradingNest' | 'unifiedAssembly' | 'manufacturingPreflight' | 'simulationDivergence';
    readonly reason: string;
  }[];
  readonly nonCertificationNotice: string;
}

export type WpBProposalPayloadV3SerializationResult =
  | {
      readonly ok: true;
      readonly payload: WpBProposalPayloadV3;
      readonly json: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };
