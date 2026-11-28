/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B5 — Cross-Environment Revision Drift Reconciler, Lightweight Summary Builder
 * & Deterministic Additive Payload v3 Serializer.
 *
 * STRICT INVARIANTS (WP-B5, D4, D5):
 * - Preserves original proposal history; NEVER silently rewrites or discards operations.
 * - Uses explicit operation-domain dependencies rather than blindly invalidating
 *   every operation on every source change.
 * - Preserves Payload v2 (`serializeWpAProposalPayloadV2` / `buildWpAProposalPayloadV2`)
 *   100% unchanged and embeds Payload v2 verbatim inside additive Payload v3
 *   (`patroner.pattern-edit-proposal.v3`).
 * - Repeat serialization is byte-identical for identical inputs.
 * - Zero backend submission (`READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED`).
 * - Never touches Viewport or Board history stacks.
 */

import type {
  BodiceDartStyle,
  BodyMeasurements,
  DesignSpecification,
  SleeveEaseStrategy
} from '../../types';
import type { PatternArtifactBundle } from './contracts/pattern-render-artifact';
import type {
  ParametricProposalOp,
  WpAEngineeringState
} from './contracts/wp-a-shared-contracts';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  WP_B_PAYLOAD_V3_SCHEMA_VERSION,
  type AffectedOperationDriftEntry,
  type CrossEnvProposalSummary,
  type DriftDimensionChange,
  type DriftSourceDimension,
  type GradedNestAnalysisReport,
  type ManufacturingPreflightReport,
  type OperationDriftDisposition,
  type SimulationProposalDivergenceReport,
  type UnifiedAssemblyReport,
  type WorkspaceDriftStatus,
  type WorkspaceRevisionDriftReport,
  type WorkspaceSourceContextSnapshot,
  type WpBProposalPayloadV3,
  type WpBProposalPayloadV3SerializationResult
} from './contracts/wp-b-shared-contracts';
import type {
  GeometryProposalHistoryState,
  PatternGeometryProposalState,
  ProposalIntegrityReport
} from './geometry-edit-proposal';
import {
  buildWpAProposalPayloadV2,
  createInitialWpAEngineeringState
} from './parametric-proposal-engine';
import {
  computeNonCryptographicRevisionKey,
  normalizeCanonicalZero,
  stringifyDeterministicCanonicalJson
} from './proposal/proposal-serialization';

/**
 * Computes a deterministic, non-cryptographic revision key for a `BodyMeasurements` object.
 */
export function computeMeasurementRevisionKey(measurements: BodyMeasurements): string {
  const keys = Object.keys(measurements).sort() as Array<keyof BodyMeasurements>;
  const parts = keys.map(k => {
    const v = measurements[k];
    const norm = typeof v === 'number' && Number.isFinite(v) ? normalizeCanonicalZero(v).toFixed(3) : String(v);
    return `${String(k)}=${norm}`;
  });
  return computeNonCryptographicRevisionKey(parts.join('|'));
}

export interface CaptureWorkspaceSourceContextInput {
  readonly currentSpec: DesignSpecification;
  readonly measurements: BodyMeasurements;
  readonly activeSizeLabel: string;
  readonly bodiceDartStyle: BodiceDartStyle;
  readonly sleeveEaseStrategy: SleeveEaseStrategy;
  readonly sourceArtifact: PatternArtifactBundle | null;
}

export function captureWorkspaceSourceContext(
  input: CaptureWorkspaceSourceContextInput
): WorkspaceSourceContextSnapshot {
  const { currentSpec, measurements, activeSizeLabel, bodiceDartStyle, sleeveEaseStrategy, sourceArtifact } = input;
  return {
    specificationId: currentSpec.id,
    specificationVersion: String(currentSpec.version),
    garmentCategory: currentSpec.garmentCategory,
    silhouette: currentSpec.silhouette,
    lengthCm: Number.isFinite(currentSpec.lengthCm) ? normalizeCanonicalZero(currentSpec.lengthCm) : 0,
    easeProfile: currentSpec.easeProfile,
    fabricId: currentSpec.fabric.id,
    activeSizeLabel,
    measurementRevisionKey: computeMeasurementRevisionKey(measurements),
    bodiceDartStyle,
    sleeveEaseStrategy,
    sourceArtifactRevisionId:
      sourceArtifact?.provenance.specificationRevisionId ?? `${currentSpec.id}:v${currentSpec.version}`,
    sourceGeometryFingerprint: sourceArtifact?.provenance.artifactDigestSha256 ?? 'unavailable'
  };
}

/**
 * Determines which source drift dimensions affect a given parametric operation domain.
 * Prevents blindly invalidating unrelated metadata/annotations on minor upstream edits.
 */
function getDependentDriftDimensionsForOp(op: ParametricProposalOp): readonly DriftSourceDimension[] {
  switch (op.domain) {
    case 'contour':
      return ['garment-category', 'specification', 'active-size', 'measurement', 'dart-style', 'ease-strategy'];
    case 'seam-correspondence':
      return ['garment-category', 'specification', 'active-size', 'measurement', 'ease-strategy'];
    case 'dart':
      return ['garment-category', 'specification', 'active-size', 'measurement', 'dart-style'];
    case 'notch-drill':
      return ['garment-category', 'specification', 'active-size', 'measurement'];
    case 'construction':
      return ['garment-category', 'specification', 'active-size', 'measurement'];
    case 'allowance-rule':
      return ['garment-category', 'specification'];
    case 'production-annotation':
      // Piece-level text notes/fabric/cut qty survive size/measurement tweaks unless category/spec changes
      return ['garment-category', 'specification'];
    default:
      return ['garment-category', 'specification', 'active-size', 'measurement'];
  }
}

export interface EvaluateWorkspaceRevisionDriftInput {
  readonly originContext: WorkspaceSourceContextSnapshot;
  readonly currentContext: WorkspaceSourceContextSnapshot;
  readonly proposalState: PatternGeometryProposalState | null;
  readonly wpAState: WpAEngineeringState | null;
  readonly currentArtifact: PatternArtifactBundle | null;
}

/**
 * Pure deterministic WP-B5 revision drift analyzer.
 * Detects changes across measurements, active size, specification, category, dart style,
 * and ease strategy without silently mutating or discarding proposal operations.
 */
export function evaluateWorkspaceRevisionDrift(
  input: EvaluateWorkspaceRevisionDriftInput
): WorkspaceRevisionDriftReport {
  const { originContext, currentContext, proposalState, wpAState, currentArtifact } = input;
  const changedDimensions: DriftDimensionChange[] = [];

  if (originContext.garmentCategory !== currentContext.garmentCategory) {
    changedDimensions.push({
      dimension: 'garment-category',
      label: 'Garment Category',
      originValue: originContext.garmentCategory,
      currentValue: currentContext.garmentCategory,
      severity: 'blocking',
      impactSummary: 'Piece topology changed across garment categories; previous proposals require reconciliation or explicit discard.'
    });
  }

  if (
    originContext.specificationId !== currentContext.specificationId ||
    originContext.specificationVersion !== currentContext.specificationVersion ||
    originContext.silhouette !== currentContext.silhouette ||
    originContext.lengthCm !== currentContext.lengthCm ||
    originContext.easeProfile !== currentContext.easeProfile ||
    originContext.fabricId !== currentContext.fabricId
  ) {
    changedDimensions.push({
      dimension: 'specification',
      label: 'Design Specification',
      originValue: `${originContext.specificationId} (v${originContext.specificationVersion}, ${originContext.silhouette}, ${originContext.lengthCm}cm)`,
      currentValue: `${currentContext.specificationId} (v${currentContext.specificationVersion}, ${currentContext.silhouette}, ${currentContext.lengthCm}cm)`,
      severity: 'warning',
      impactSummary: 'Upstream garment specification parameters changed; derived contour and seam proposals may be stale against the regenerated baseline.'
    });
  }

  if (originContext.activeSizeLabel !== currentContext.activeSizeLabel) {
    changedDimensions.push({
      dimension: 'active-size',
      label: 'Active Size',
      originValue: originContext.activeSizeLabel,
      currentValue: currentContext.activeSizeLabel,
      severity: 'warning',
      impactSummary: 'Active target size changed; contour, dart, seam, and anchored mark proposals were authored for the prior size.'
    });
  }

  if (originContext.measurementRevisionKey !== currentContext.measurementRevisionKey) {
    changedDimensions.push({
      dimension: 'measurement',
      label: 'Body Measurements',
      originValue: originContext.measurementRevisionKey,
      currentValue: currentContext.measurementRevisionKey,
      severity: 'warning',
      impactSummary: 'Body measurement values changed; base contour dimensions and seam arc lengths have regenerated.'
    });
  }

  if (originContext.bodiceDartStyle !== currentContext.bodiceDartStyle) {
    changedDimensions.push({
      dimension: 'dart-style',
      label: 'Bodice Dart Style',
      originValue: originContext.bodiceDartStyle,
      currentValue: currentContext.bodiceDartStyle,
      severity: 'warning',
      impactSummary: 'Bodice dart placement style changed; contour and dart proposals authored on the prior dart topology require review.'
    });
  }

  if (originContext.sleeveEaseStrategy !== currentContext.sleeveEaseStrategy) {
    changedDimensions.push({
      dimension: 'ease-strategy',
      label: 'Sleeve Ease Strategy',
      originValue: originContext.sleeveEaseStrategy,
      currentValue: currentContext.sleeveEaseStrategy,
      severity: 'warning',
      impactSummary: 'Sleeve cap ease strategy changed; sleeve contour and armhole-cap seam correspondence proposals may be stale.'
    });
  }

  const changedDimSet = new Set(changedDimensions.map(d => d.dimension));
  const currentPieceIds = new Set((currentArtifact?.pieces ?? []).map(p => p.pieceId));
  const currentSegIdsByPiece = new Map<string, Set<string>>();
  for (const piece of currentArtifact?.pieces ?? []) {
    currentSegIdsByPiece.set(piece.pieceId, new Set(piece.sewSegments.map(s => s.id)));
  }

  const ops = wpAState?.operations ?? [];
  const replayStatuses = wpAState?.replayStatuses ?? {};
  const affectedOperations: AffectedOperationDriftEntry[] = [];
  const affectedPieceSet = new Set<string>();

  for (const op of ops) {
    const replay = replayStatuses[op.opId];
    const depDims = getDependentDriftDimensionsForOp(op);
    const triggeringDimensions = depDims.filter(d => changedDimSet.has(d));

    // Check piece & segment lineage existence on current artifact
    const pieceMissing = Boolean(op.pieceId && currentArtifact && !currentPieceIds.has(op.pieceId));
    const missingSegDep = op.dependsOnIds.find(dep => {
      if (!dep.startsWith('seg:') || !op.pieceId || !currentArtifact) return false;
      const segId = dep.slice(4);
      const segSet = currentSegIdsByPiece.get(op.pieceId);
      return Boolean(segSet && !segSet.has(segId));
    });

    let disposition: OperationDriftDisposition = 'valid-against-origin';
    let reason = 'Operation remains valid against its original source lineage.';

    if (replay && (replay.status === 'invalidated-upstream' || replay.status === 'failed' || replay.status === 'cycle-rejected')) {
      disposition = 'invalidated-operation';
      reason = replay.reason ?? `Replay status: ${replay.status}.`;
    } else if (pieceMissing || missingSegDep) {
      disposition = 'unresolved-lineage-reference';
      reason = pieceMissing
        ? `Target piece "${op.pieceId}" no longer exists in the active artifact.`
        : `Referenced segment "${missingSegDep}" no longer exists in the active artifact.`;
    } else if (triggeringDimensions.length > 0) {
      disposition = 'stale-derived-proposal';
      reason = `Upstream ${triggeringDimensions.join(', ')} changed since proposal origin; preserved without silent rewrite.`;
    }

    if (disposition !== 'valid-against-origin' && op.pieceId) {
      affectedPieceSet.add(op.pieceId);
    }

    affectedOperations.push({
      opId: op.opId,
      sequence: op.sequence,
      domain: op.domain,
      kind: op.kind,
      pieceId: op.pieceId,
      disposition,
      triggeringDimensions,
      reason
    });
  }

  // Also include edited sew-contour pieces from UX-2.3.3.4 proposalState when drift occurred
  if (proposalState?.hasEdits && changedDimensions.length > 0) {
    for (const [pieceId, pieceProp] of Object.entries(proposalState.pieceProposals)) {
      if (pieceProp.modifiedFromOriginal) {
        affectedPieceSet.add(pieceId);
      }
    }
  }

  const hasCategoryMismatch = changedDimSet.has('garment-category');
  const hasProposalActivity = Boolean(proposalState?.hasEdits || ops.length > 0);
  const status: WorkspaceDriftStatus =
    !hasProposalActivity || changedDimensions.length === 0
      ? 'aligned'
      : hasCategoryMismatch
        ? 'category-mismatch-reconciliation-required'
        : 'source-changed-proposal-stale';

  const summaryMessage =
    status === 'aligned'
      ? hasProposalActivity
        ? 'Active WP-A proposals are aligned with the current workspace specification and measurements.'
        : 'No active WP-A proposals; workspace baseline is aligned.'
      : status === 'category-mismatch-reconciliation-required'
        ? `Garment category changed (${originContext.garmentCategory} → ${currentContext.garmentCategory}). Existing proposal history is preserved for review and requires explicit reconciliation or discard.`
        : `Upstream source changed (${changedDimensions.map(d => d.label).join(', ')}). ${affectedPieceSet.size} piece(s) and ${affectedOperations.filter(o => o.disposition !== 'valid-against-origin').length} operation(s) require review; original proposal history is preserved.`;

  return {
    ...createWpBAdvisoryDisclosure(
      'UNVERIFIED_VISUAL_PROPOSAL',
      'Cross-environment revision drift analysis. Original proposal history is preserved without silent geometry rewrite or operation discard.'
    ),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    status,
    originContext,
    currentContext,
    changedDimensions,
    affectedPieceIds: Array.from(affectedPieceSet).sort(),
    affectedOperations,
    preservedOriginalHistory: true,
    silentlyRewritten: false,
    silentlyDiscarded: false,
    summaryMessage
  };
}

export interface BuildCrossEnvProposalSummaryInput {
  readonly currentSpec: DesignSpecification;
  readonly activeSizeLabel: string;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly proposalState: PatternGeometryProposalState | null;
  readonly wpAState: WpAEngineeringState | null;
  readonly driftReport: WorkspaceRevisionDriftReport;
}

/**
 * Builds the lightweight read-only CrossEnvProposalSummary exposed to
 * VisualStudioShell, ProductionOverview, SimulationFitPanel, and MeasurementWorkspace.
 */
export function buildCrossEnvProposalSummary(
  input: BuildCrossEnvProposalSummaryInput
): CrossEnvProposalSummary {
  const { currentSpec, activeSizeLabel, sourceArtifact, proposalState, wpAState, driftReport } = input;
  const pieceCodeById = new Map((sourceArtifact?.pieces ?? []).map(p => [p.pieceId, p.pieceCode]));

  const editedPieceIds: string[] = [];
  const cutStalePieceIds: string[] = [];
  if (proposalState) {
    for (const [pieceId, prop] of Object.entries(proposalState.pieceProposals)) {
      if (prop.modifiedFromOriginal) editedPieceIds.push(pieceId);
      if (prop.cutContourPotentiallyStale) cutStalePieceIds.push(pieceId);
    }
  }
  editedPieceIds.sort();
  cutStalePieceIds.sort();

  const editedPieceCodes = editedPieceIds.map(id => pieceCodeById.get(id) ?? id);
  const seamPairCount = wpAState
    ? Object.values(wpAState.seamCorrespondences).filter(p => p.origin === 'user-proposal').length
    : 0;
  let declarativeSaRuleCount = 0;
  let proposedNotchCount = 0;
  let proposedDrillCount = 0;
  let proposedDartCount = 0;
  let productionAnnotationPieceCount = 0;

  const activeAllowanceOps = wpAState?.operations.filter(
    o => o.enabled && (o.domain === 'allowance-rule' || o.domain === 'production-annotation')
  ) ?? [];
  const hasUserAllowanceOpForPiece = new Set(activeAllowanceOps.map(o => o.pieceId));

  if (wpAState) {
    for (const overlay of Object.values(wpAState.pieceEngineering)) {
      proposedNotchCount += overlay.proposedNotches.filter(
        n => n.origin === 'proposal-authored'
      ).length;
      proposedDrillCount += overlay.proposedDrillHoles.filter(
        d => d.origin === 'proposal-authored'
      ).length;
      proposedDartCount += overlay.proposedDarts.filter(
        d => d.origin === 'proposal-authored'
      ).length;
      if (overlay.allowanceRules && hasUserAllowanceOpForPiece.has(overlay.pieceId)) {
        declarativeSaRuleCount += Object.keys(overlay.allowanceRules.segmentRuleOverrides ?? {}).length;
        if (
          overlay.allowanceRules.cutQuantityNote ||
          overlay.allowanceRules.fabricNote ||
          overlay.allowanceRules.interfacingNote ||
          overlay.allowanceRules.productionNotes ||
          overlay.allowanceRules.grainlineOverride ||
          typeof overlay.allowanceRules.onFoldDeclared === 'boolean'
        ) {
          productionAnnotationPieceCount += 1;
        }
      }
    }
  }

  const totalActiveOps = wpAState?.operations.filter(o => o.enabled).length ?? 0;
  const invalidatedOpCount = wpAState?.graphDiagnostic.invalidatedOpIds.length ?? 0;
  const hasActiveProposal = Boolean(
    proposalState?.hasEdits ||
      totalActiveOps > 0 ||
      seamPairCount > 0 ||
      declarativeSaRuleCount > 0 ||
      proposedNotchCount > 0 ||
      proposedDrillCount > 0 ||
      proposedDartCount > 0 ||
      productionAnnotationPieceCount > 0
  );

  const sourceArtifactRevisionId =
    sourceArtifact?.provenance.specificationRevisionId ?? `${currentSpec.id}:v${currentSpec.version}`;

  const summaryRevisionKey = computeNonCryptographicRevisionKey(
    [
      sourceArtifactRevisionId,
      currentSpec.id,
      activeSizeLabel,
      String(hasActiveProposal),
      editedPieceIds.join(','),
      String(totalActiveOps),
      String(invalidatedOpCount),
      String(seamPairCount),
      String(declarativeSaRuleCount),
      String(proposedNotchCount),
      String(proposedDrillCount),
      String(proposedDartCount),
      driftReport.status,
      driftReport.changedDimensions.map(d => d.dimension).join(',')
    ].join('|')
  );

  return {
    ...createWpBAdvisoryDisclosure(
      'UNVERIFIED_VISUAL_PROPOSAL',
      hasActiveProposal
        ? 'Unverified client-side WP-A/WP-B proposal summary (READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED; isProductionReady: false).'
        : 'No active client-side geometry proposals. Workspace baseline is C0-Legacy prototype geometry (isProductionReady: false).'
    ),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    summaryRevisionKey,
    sourceArtifactRevisionId,
    activeSpecId: currentSpec.id,
    activeSpecName: currentSpec.name,
    activeGarmentCategory: currentSpec.garmentCategory,
    activeSizeLabel,
    hasActiveProposal,
    editedPieceIds,
    editedPieceCodes,
    totalActiveOps,
    invalidatedOpCount,
    seamPairCount,
    declarativeSaRuleCount,
    proposedNotchCount,
    proposedDrillCount,
    proposedDartCount,
    productionAnnotationPieceCount,
    cutContourPotentiallyStalePieceIds: cutStalePieceIds,
    driftStatus: driftReport.status,
    driftChangedDimensions: driftReport.changedDimensions.map(d => d.dimension),
    driftSummaryMessage: driftReport.summaryMessage
  };
}

// ---------------------------------------------------------------------------
// Deterministic Additive Payload v3 Serializer (Preserves v2 Verbatim)
// ---------------------------------------------------------------------------

export interface SerializeWpBProposalPayloadV3Input {
  readonly sourceArtifact: PatternArtifactBundle;
  readonly proposalHistory: GeometryProposalHistoryState;
  readonly crossEnvironmentSummary: CrossEnvProposalSummary;
  readonly revisionDrift: WorkspaceRevisionDriftReport;
  readonly integrityReport?: ProposalIntegrityReport;
  readonly gradingNest?: GradedNestAnalysisReport | null;
  readonly unifiedAssembly?: UnifiedAssemblyReport | null;
  readonly manufacturingPreflight?: ManufacturingPreflightReport | null;
  readonly simulationDivergence?: SimulationProposalDivergenceReport | null;
}

export function buildWpBProposalPayloadV3(
  input: SerializeWpBProposalPayloadV3Input
): WpBProposalPayloadV3 {
  const {
    sourceArtifact,
    proposalHistory,
    crossEnvironmentSummary,
    revisionDrift,
    integrityReport,
    gradingNest = null,
    unifiedAssembly = null,
    manufacturingPreflight = null,
    simulationDivergence = null
  } = input;

  // Build verbatim v2 payload via the unmodified WP-A v2 builder
  const safeHistory: GeometryProposalHistoryState = {
    ...proposalHistory,
    present: {
      ...proposalHistory.present,
      wpAState: proposalHistory.present.wpAState ?? createInitialWpAEngineeringState(sourceArtifact)
    }
  };
  const payloadV2 = buildWpAProposalPayloadV2(sourceArtifact, safeHistory, integrityReport);

  const unavailableSections: Array<{
    readonly section: 'gradingNest' | 'unifiedAssembly' | 'manufacturingPreflight' | 'simulationDivergence';
    readonly reason: string;
  }> = [];

  if (!gradingNest) {
    unavailableSections.push({
      section: 'gradingNest',
      reason: 'Grading nest analysis not supplied or category unsupported.'
    });
  } else if (!gradingNest.supported) {
    unavailableSections.push({
      section: 'gradingNest',
      reason: gradingNest.unsupportedReason
    });
  }
  if (!unifiedAssembly) {
    unavailableSections.push({
      section: 'unifiedAssembly',
      reason: 'Unified assembly report not supplied.'
    });
  }
  if (!manufacturingPreflight) {
    unavailableSections.push({
      section: 'manufacturingPreflight',
      reason: 'Manufacturing pre-flight report not supplied.'
    });
  }
  if (!simulationDivergence) {
    unavailableSections.push({
      section: 'simulationDivergence',
      reason: 'Simulation divergence advisory report not supplied.'
    });
  }

  return {
    ...createWpBAdvisoryDisclosure(
      'UNVERIFIED_VISUAL_PROPOSAL',
      'Read-only additive WP-B Payload v3 envelope embedding verbatim WP-A Payload v2. Local inspection/copy only (READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED); never a cryptographic approval or production certification.'
    ),
    schemaVersion: WP_B_PAYLOAD_V3_SCHEMA_VERSION,
    embeddedV2SchemaVersion: payloadV2.schemaVersion,
    coordinateFrame: sourceArtifact.coordinateFrame,
    payloadV2,
    crossEnvironmentSummary,
    revisionDrift,
    advisorySections: {
      gradingNest,
      unifiedAssembly,
      manufacturingPreflight,
      simulationDivergence
    },
    unavailableSections,
    nonCertificationNotice:
      'NON-CERTIFIED LOCAL PROPOSAL SNAPSHOT: This JSON envelope is for read-only inspection and handoff review only. It is NOT submitted to any backend, NOT cryptographically approved, and NOT certified for industrial cutting or production (isCertified: false, isProductionReady: false, externalCadInteroperabilityVerified: false, cutOffsetSynthesizedInTs: false).'
  };
}

export function serializeWpBProposalPayloadV3(
  input: SerializeWpBProposalPayloadV3Input
): WpBProposalPayloadV3SerializationResult {
  try {
    const payload = buildWpBProposalPayloadV3(input);
    const serialized = stringifyDeterministicCanonicalJson(payload, 'payloadV3');
    if (!serialized.ok) {
      return { ok: false, error: serialized.error };
    }
    return {
      ok: true,
      payload,
      json: serialized.json
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to serialize WP-B proposal payload v3.'
    };
  }
}
