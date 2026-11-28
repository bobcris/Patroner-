/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B2 — Unified Multi-Piece Advisory Assembly Graph Engine.
 *
 * Bridges:
 * 1. Existing `M04.3` Bodice–Sleeve assembly results (`BodiceSleeveAssemblyResult`),
 *    preserving uncertainty intervals (`±uncertaintyCm`) and the strict `±0.05 cm`
 *    uncertainty gate verbatim without collapsing intervals to scalars.
 * 2. WP-A1 interactive seam correspondences & walks (`seam-correspondence.ts`).
 * 3. Baseline multi-piece paired seams (including Skirt side seams & Bodice shoulder/side seams).
 *
 * STRICT INVARIANTS (D3, ADR-001):
 * - Zero modification of `src/engine/assembly/`.
 * - Original spatial diagnostics remain strictly anchored to the original artifact
 *   and are NEVER silently migrated onto proposal geometry.
 * - Proposal-specific seam impacts appear in a separate advisory track with explicit
 *   method attribution (`m043-interval-bounded-arc` vs `wp-a1-cubic-arc-estimate`).
 */

import type { GarmentCategory } from '../../types';
import type { BodiceSleeveAssemblyResult } from '../../engine/assembly';
import type {
  PatternArtifactBundle,
  PatternArtifactCoordinateFrame,
  PatternPieceRenderModel,
  RenderCurveSegment,
  RenderPoint2D
} from './contracts/pattern-render-artifact';
import type { WpAEngineeringState } from './contracts/wp-a-shared-contracts';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  WP_B_LEGACY_ADVISORY_TIER,
  type PreservedM043IntervalMetric,
  type UnifiedAssemblyReport,
  type UnifiedAssemblySeamNode
} from './contracts/wp-b-shared-contracts';
import type { PatternBoardSnapshot } from './board-arrangement';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import type { ResolvedArtifactDiagnostics } from './spatial-diagnostics';
import { evaluateSegmentArcLengthCm } from './seam-correspondence';
import { normalizeCanonicalZero } from './proposal/proposal-serialization';

function roundCm(val: number, digits = 3): number {
  if (!Number.isFinite(val)) return 0;
  const f = Math.pow(10, digits);
  return normalizeCanonicalZero(Math.round(val * f) / f);
}

function getBoardOffsetForPiece(
  pieceId: string,
  boardState?: PatternBoardSnapshot | null
): RenderPoint2D {
  const placement = boardState?.placementsByPieceId[pieceId];
  if (!placement) return { x: 0, y: 0 };
  return {
    x: Number.isFinite(placement.offsetXCm) ? placement.offsetXCm : 0,
    y: Number.isFinite(placement.offsetYCm) ? placement.offsetYCm : 0
  };
}

function computeChainMidpointBoardCm(
  segments: readonly RenderCurveSegment[],
  boardOffset: RenderPoint2D
): RenderPoint2D | null {
  if (segments.length === 0) return null;
  const midSeg = segments[Math.floor(segments.length / 2)];
  const mx = (midSeg.p0.x + midSeg.p3.x) * 0.5 + boardOffset.x;
  const my = (midSeg.p0.y + midSeg.p3.y) * 0.5 + boardOffset.y;
  if (!Number.isFinite(mx) || !Number.isFinite(my)) return null;
  return { x: roundCm(mx, 2), y: roundCm(my, 2) };
}

function computeChainArcLengthCm(
  piece: PatternPieceRenderModel | undefined,
  segmentIds: readonly string[],
  coordinateFrame: PatternArtifactCoordinateFrame,
  proposalState?: PatternGeometryProposalState | null
): { readonly resolved: boolean; readonly lengthCm: number | null; readonly segments: readonly RenderCurveSegment[] } {
  if (!piece || segmentIds.length === 0) {
    return { resolved: false, lengthCm: null, segments: [] };
  }
  const effectiveSegments = proposalState
    ? proposalState.pieceProposals[piece.pieceId]?.sewSegments ?? piece.sewSegments
    : piece.sewSegments;
  const segById = new Map(effectiveSegments.map(s => [s.id, s]));
  const lineage = proposalState?.pieceProposals[piece.pieceId]?.segmentLineage ?? {};

  const resolvedSegs: RenderCurveSegment[] = [];
  for (const id of segmentIds) {
    const direct = segById.get(id);
    if (direct) {
      resolvedSegs.push(direct);
      continue;
    }
    // Check lineage children if segment was modified or split in proposal
    const children = effectiveSegments.filter(seg => {
      const lin = lineage[seg.id];
      return Boolean(lin && lin.baseSegmentIds.includes(id));
    });
    if (children.length > 0) {
      resolvedSegs.push(...children);
      continue;
    }
    return { resolved: false, lengthCm: null, segments: [] };
  }

  let total = 0;
  for (const seg of resolvedSegs) {
    const evalRes = evaluateSegmentArcLengthCm(seg, coordinateFrame, piece.pieceId);
    if (!evalRes.ok || !Number.isFinite(evalRes.lengthCm)) {
      return { resolved: false, lengthCm: null, segments: [] };
    }
    total += evalRes.lengthCm;
  }
  if (!Number.isFinite(total)) {
    return { resolved: false, lengthCm: null, segments: [] };
  }
  return { resolved: true, lengthCm: roundCm(total, 3), segments: resolvedSegs };
}

function findDiagnosticKeysForPieceOrSegments(
  diagnostics: ResolvedArtifactDiagnostics | null | undefined,
  pieceIds: readonly string[],
  segmentIds: readonly string[]
): readonly string[] {
  if (!diagnostics || diagnostics.items.length === 0) return [];
  const pieceSet = new Set(pieceIds);
  const segSet = new Set(segmentIds);
  const matched: string[] = [];
  for (const item of diagnostics.items) {
    if (item.pieceId && pieceSet.has(item.pieceId)) {
      const segHit =
        segSet.size === 0 ||
        item.resolvedSegments.length === 0 ||
        item.resolvedSegments.some(rs => segSet.has(rs.segmentId));
      if (segHit) matched.push(item.diagnosticKey);
    }
  }
  return matched;
}

export interface BuildUnifiedAssemblyGraphInput {
  readonly garmentCategory: GarmentCategory;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly assemblyResult?: BodiceSleeveAssemblyResult | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly wpAState?: WpAEngineeringState | null;
  readonly boardState?: PatternBoardSnapshot | null;
  readonly resolvedDiagnostics?: ResolvedArtifactDiagnostics | null;
}

/**
 * Pure deterministic WP-B2 Unified Multi-Piece Advisory Assembly Graph Builder.
 */
export function buildUnifiedAssemblyGraph(
  input: BuildUnifiedAssemblyGraphInput
): UnifiedAssemblyReport {
  const {
    garmentCategory,
    sourceArtifact,
    assemblyResult,
    proposalState,
    wpAState,
    boardState,
    resolvedDiagnostics
  } = input;

  const limitations: string[] = [
    'M04.3 Bodice–Sleeve interval-bounded metrics and WP-A1 cubic arc-length estimates use distinct numerical methods and are displayed separately without conflating authority.',
    'Original spatial diagnostics remain strictly anchored to the baseline artifact (WP-A D3); proposal seam deltas appear in a separate advisory track.',
    'Authoritative paired seam walking and Class B sleeve ease resolution remain gated on Python M02b / M02f (Gate Auth-2 CLOSED).'
  ];

  const supported = garmentCategory === 'bodice' || garmentCategory === 'skirt';
  const strictThreshold =
    assemblyResult?.uncertaintyGate?.maxAllowedSingleSeamUncertaintyCm ?? null;
  const strictActive = Boolean(assemblyResult?.configValidation?.strictUncertaintyGate);

  const buildM043Interval = (
    label: string,
    side: 'front' | 'back' | 'total'
  ): PreservedM043IntervalMetric | null => {
    if (!assemblyResult) return null;
    const sc = assemblyResult.seamCompatibility[side];
    const mBod =
      side === 'front'
        ? assemblyResult.measurements.frontBodiceArmhole
        : side === 'back'
          ? assemblyResult.measurements.backBodiceArmhole
          : null;
    const mSlv =
      side === 'front'
        ? assemblyResult.measurements.frontSleeveCap
        : side === 'back'
          ? assemblyResult.measurements.backSleeveCap
          : null;

    const bodiceUnc =
      side === 'total'
        ? roundCm(
            (assemblyResult.measurements.frontBodiceArmhole?.uncertaintyCm ?? 0) +
              (assemblyResult.measurements.backBodiceArmhole?.uncertaintyCm ?? 0),
            4
          )
        : roundCm(mBod?.uncertaintyCm ?? sc.uncertaintyCm * 0.5, 4);

    const sleeveUnc =
      side === 'total'
        ? roundCm(
            (assemblyResult.measurements.frontSleeveCap?.uncertaintyCm ?? 0) +
              (assemblyResult.measurements.backSleeveCap?.uncertaintyCm ?? 0),
            4
          )
        : roundCm(mSlv?.uncertaintyCm ?? sc.uncertaintyCm * 0.5, 4);

    return {
      label,
      bodiceArcCm: roundCm(sc.armholeLengthCm, 3),
      bodiceUncertaintyCm: bodiceUnc,
      sleeveArcCm: roundCm(sc.sleeveCapLengthCm, 3),
      sleeveUncertaintyCm: sleeveUnc,
      easeCm: roundCm(sc.easeCm, 3),
      easeUncertaintyCm: roundCm(sc.uncertaintyCm, 4),
      strictGateThresholdCm: strictThreshold ?? 0.05,
      gatePassed: Boolean(assemblyResult.uncertaintyGate.passed && sc.isConfidenceIntervalSafe)
    };
  };

  const frontInterval = buildM043Interval('Front Armhole ↔ Front Sleeve Cap', 'front');
  const backInterval = buildM043Interval('Back Armhole ↔ Back Sleeve Cap', 'back');
  const totalInterval = buildM043Interval('Total Scye ↔ Total Sleeve Cap', 'total');

  const m043PreservedSummary: UnifiedAssemblyReport['m043PreservedSummary'] = {
    present: Boolean(assemblyResult),
    overallStatus: assemblyResult?.status ?? null,
    strictUncertaintyGateActive: strictActive,
    strictUncertaintyThresholdCm: strictThreshold,
    frontEaseInterval: frontInterval,
    backEaseInterval: backInterval,
    totalEaseInterval: totalInterval,
    governanceDisclosure: assemblyResult?.governance
      ? assemblyResult.governance.blockingReasons.length > 0
        ? assemblyResult.governance.blockingReasons.join('; ')
        : `Measurement provenance: ${assemblyResult.governance.measurementProvenance} (${assemblyResult.governance.measurementApprovalState}); isProductionReady: false.`
      : null
  };

  if (!supported || !sourceArtifact || sourceArtifact.pieces.length === 0) {
    return {
      ...createWpBAdvisoryDisclosure(
        WP_B_LEGACY_ADVISORY_TIER,
        `Unified assembly graph unavailable for "${garmentCategory}" (no active CAD piece artifact).`
      ),
      schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
      category: garmentCategory,
      supported: false,
      m043PreservedSummary,
      seamNodes: [],
      unresolvedOrStaleCount: 0,
      originalDiagnosticsAnchoredCount: resolvedDiagnostics?.summary.total ?? 0,
      proposalAdvisoryCount: 0,
      limitations
    };
  }

  const pieceById = new Map(sourceArtifact.pieces.map(p => [p.pieceId, p]));
  const seamNodes: UnifiedAssemblySeamNode[] = [];
  let proposalAdvisoryCount = 0;

  // 1. M04.3 Bodice–Sleeve Assembly Nodes (Preserved Intervals)
  if (assemblyResult && garmentCategory === 'bodice') {
    const frontBodice = sourceArtifact.pieces.find(
      p => p.pieceCode.includes('BOD-F') || p.pieceId.includes('front')
    );
    const backBodice = sourceArtifact.pieces.find(
      p => p.pieceCode.includes('BOD-B') || p.pieceId.includes('back')
    );
    const sleeve = sourceArtifact.pieces.find(
      p => p.pieceCode.includes('SLV') || p.pieceId.includes('sleeve')
    );

    const pushM043Side = (
      side: 'front' | 'back',
      bodicePiece: PatternPieceRenderModel | undefined,
      interval: PreservedM043IntervalMetric | null
    ) => {
      if (!interval || !bodicePiece || !sleeve) return;
      const bodiceArmholeSeam = bodicePiece.seams.find(s =>
        s.name.toLowerCase().includes('armhole') || s.name.toLowerCase().includes('scye')
      );
      const sleeveCapSeam = sleeve.seams.find(s =>
        s.name.toLowerCase().includes(side) && s.name.toLowerCase().includes('cap')
      );
      const bodSegIds = bodiceArmholeSeam?.segmentIds ?? [];
      const slvSegIds = sleeveCapSeam?.segmentIds ?? [];

      const bodOrig = computeChainArcLengthCm(bodicePiece, bodSegIds, sourceArtifact.coordinateFrame, null);
      const slvOrig = computeChainArcLengthCm(sleeve, slvSegIds, sourceArtifact.coordinateFrame, null);
      const bodProp = proposalState?.hasEdits
        ? computeChainArcLengthCm(bodicePiece, bodSegIds, sourceArtifact.coordinateFrame, proposalState)
        : null;
      const slvProp = proposalState?.hasEdits
        ? computeChainArcLengthCm(sleeve, slvSegIds, sourceArtifact.coordinateFrame, proposalState)
        : null;

      const hasPropEdit = Boolean(
        proposalState?.hasEdits &&
          (proposalState.pieceProposals[bodicePiece.pieceId]?.modifiedFromOriginal ||
            proposalState.pieceProposals[sleeve.pieceId]?.modifiedFromOriginal)
      );

      let proposalDeltaCm: number | null = null;
      let proposalImpactDeltaCm: number | null = null;
      if (hasPropEdit && bodProp?.resolved && slvProp?.resolved && bodProp.lengthCm !== null && slvProp.lengthCm !== null) {
        proposalDeltaCm = roundCm(slvProp.lengthCm - bodProp.lengthCm, 3);
        const origEstimateDelta =
          bodOrig.lengthCm !== null && slvOrig.lengthCm !== null
            ? roundCm(slvOrig.lengthCm - bodOrig.lengthCm, 3)
            : interval.easeCm;
        proposalImpactDeltaCm = roundCm(proposalDeltaCm - origEstimateDelta, 3);
        if (Math.abs(proposalImpactDeltaCm) > 0.005) {
          proposalAdvisoryCount += 1;
        }
      }

      const sc = assemblyResult.seamCompatibility[side];
      const status: UnifiedAssemblySeamNode['status'] = !sc.isValid
        ? 'tolerance-warning'
        : proposalImpactDeltaCm !== null && Math.abs(proposalImpactDeltaCm) > 0.1
          ? 'advisory-ease-shift'
          : 'aligned';

      const focusSegs = bodOrig.segments.length > 0 ? bodOrig.segments : bodicePiece.sewSegments;
      const focusPointBoardCm = computeChainMidpointBoardCm(
        focusSegs,
        getBoardOffsetForPiece(bodicePiece.pieceId, boardState)
      );

      seamNodes.push({
        nodeId: `m043::${side}-armhole-cap`,
        label: interval.label,
        source: 'm043-bodice-sleeve',
        primaryPieceId: sleeve.pieceId,
        primaryPieceCode: sleeve.pieceCode,
        secondaryPieceId: bodicePiece.pieceId,
        secondaryPieceCode: bodicePiece.pieceCode,
        primarySegmentIds: slvSegIds,
        secondarySegmentIds: bodSegIds,
        baselineMethod: 'm043-interval-bounded-arc',
        baselineLengthACm: interval.sleeveArcCm,
        baselineLengthBCm: interval.bodiceArcCm,
        baselineDeltaCm: interval.easeCm,
        m043Interval: interval,
        proposalMethod: hasPropEdit ? 'wp-a1-cubic-arc-estimate' : null,
        proposalLengthACm: hasPropEdit ? slvProp?.lengthCm ?? null : null,
        proposalLengthBCm: hasPropEdit ? bodProp?.lengthCm ?? null : null,
        proposalDeltaCm,
        proposalImpactDeltaCm,
        targetEaseCm: roundCm(sc.targetEaseCm, 3),
        status,
        statusNote:
          !sc.isValid
            ? `M04.3 flagged (${sc.blockingReasons[0] ?? 'check interval gate'}).`
            : proposalImpactDeltaCm !== null && Math.abs(proposalImpactDeltaCm) > 0.005
              ? `Advisory WP-A proposal shifts ${side} cap ease by ${proposalImpactDeltaCm >= 0 ? '+' : ''}${proposalImpactDeltaCm.toFixed(2)} cm (unverified cubic estimate).`
              : `M04.3 interval ease ${interval.easeCm.toFixed(2)} ± ${interval.easeUncertaintyCm.toFixed(3)} cm within gate.`,
        focusPointBoardCm,
        diagnosticAnchorKeys: findDiagnosticKeysForPieceOrSegments(
          resolvedDiagnostics,
          [bodicePiece.pieceId, sleeve.pieceId],
          [...bodSegIds, ...slvSegIds]
        )
      });
    };

    pushM043Side('front', frontBodice, frontInterval);
    pushM043Side('back', backBodice, backInterval);
  }

  // 2. WP-A1 Interactive Seam Correspondence Pairs
  const wpASeamPairs = wpAState
    ? Object.values(wpAState.seamCorrespondences).sort((a, b) => a.id.localeCompare(b.id))
    : [];

  for (const pair of wpASeamPairs) {
    const pieceA = pieceById.get(pair.sideA.pieceId);
    const pieceB = pieceById.get(pair.sideB.pieceId);

    const origA = computeChainArcLengthCm(pieceA, pair.sideA.segmentIds, sourceArtifact.coordinateFrame, null);
    const origB = computeChainArcLengthCm(pieceB, pair.sideB.segmentIds, sourceArtifact.coordinateFrame, null);

    // Resolve against active proposal using lineage-aware resolver
    const propResolvedA = computeChainArcLengthCm(pieceA, pair.sideA.segmentIds, sourceArtifact.coordinateFrame, proposalState ?? null);
    const propResolvedB = computeChainArcLengthCm(pieceB, pair.sideB.segmentIds, sourceArtifact.coordinateFrame, proposalState ?? null);
    const propResolvedOk =
      propResolvedA.resolved &&
      propResolvedB.resolved &&
      propResolvedA.segments.length > 0 &&
      propResolvedB.segments.length > 0;

    const propLenA = propResolvedOk ? propResolvedA.lengthCm : null;
    const propLenB = propResolvedOk ? propResolvedB.lengthCm : null;

    const baselineDeltaCm =
      origA.lengthCm !== null && origB.lengthCm !== null
        ? roundCm(origA.lengthCm - origB.lengthCm, 3)
        : null;
    const proposalDeltaCm =
      propLenA !== null && propLenB !== null ? roundCm(propLenA - propLenB, 3) : null;
    const proposalImpactDeltaCm =
      proposalDeltaCm !== null && baselineDeltaCm !== null
        ? roundCm(proposalDeltaCm - baselineDeltaCm, 3)
        : null;

    const netAfterEase =
      proposalDeltaCm !== null ? roundCm(proposalDeltaCm - pair.targetEaseCm, 3) : null;

    let status: UnifiedAssemblySeamNode['status'] = 'aligned';
    let statusNote = `WP-A1 pair resolved (target ease ${pair.targetEaseCm.toFixed(2)} cm).`;

    if (!pieceA || !pieceB || !propResolvedOk) {
      status = 'unresolved-or-stale';
      statusNote = 'Stale or missing segment/piece reference in WP-A1 seam correspondence (fail-closed).';
    } else if (netAfterEase !== null && Math.abs(netAfterEase) > 0.25) {
      status = 'tolerance-warning';
      statusNote = `Net mismatch ${netAfterEase >= 0 ? '+' : ''}${netAfterEase.toFixed(2)} cm after ${pair.targetEaseCm.toFixed(2)} cm target ease.`;
      proposalAdvisoryCount += 1;
    } else if (proposalImpactDeltaCm !== null && Math.abs(proposalImpactDeltaCm) > 0.05) {
      status = 'advisory-ease-shift';
      statusNote = `Proposal shifted seam delta by ${proposalImpactDeltaCm >= 0 ? '+' : ''}${proposalImpactDeltaCm.toFixed(2)} cm.`;
      proposalAdvisoryCount += 1;
    }

    const focusPointBoardCm =
      pieceA && propResolvedA.segments.length > 0
        ? computeChainMidpointBoardCm(
            propResolvedA.segments,
            getBoardOffsetForPiece(pieceA.pieceId, boardState)
          )
        : pieceA
          ? computeChainMidpointBoardCm(
              pieceA.sewSegments,
              getBoardOffsetForPiece(pieceA.pieceId, boardState)
            )
          : null;

    seamNodes.push({
      nodeId: `wpa1::${pair.id}`,
      label: pair.label,
      source: 'wp-a1-seam-pair',
      primaryPieceId: pair.sideA.pieceId,
      primaryPieceCode: pieceA?.pieceCode ?? pair.sideA.pieceId,
      secondaryPieceId: pair.sideB.pieceId,
      secondaryPieceCode: pieceB?.pieceCode ?? pair.sideB.pieceId,
      primarySegmentIds: pair.sideA.segmentIds,
      secondarySegmentIds: pair.sideB.segmentIds,
      baselineMethod: 'wp-a1-cubic-arc-estimate',
      baselineLengthACm: origA.lengthCm,
      baselineLengthBCm: origB.lengthCm,
      baselineDeltaCm,
      proposalMethod: propResolvedOk ? 'wp-a1-cubic-arc-estimate' : null,
      proposalLengthACm: propLenA,
      proposalLengthBCm: propLenB,
      proposalDeltaCm,
      proposalImpactDeltaCm,
      targetEaseCm: roundCm(pair.targetEaseCm, 3),
      status,
      statusNote,
      focusPointBoardCm,
      diagnosticAnchorKeys: findDiagnosticKeysForPieceOrSegments(
        resolvedDiagnostics,
        [pair.sideA.pieceId, pair.sideB.pieceId],
        [...pair.sideA.segmentIds, ...pair.sideB.segmentIds]
      )
    });
  }

  // 3. Baseline Piece-to-Piece Paired Seams (e.g., Skirt Side Seams, Bodice Shoulder/Side Seams)
  // Deduplicate symmetric pairs (A->B and B->A) and skip pairs already covered by WP-A1/M04.3
  const seenBaselinePairs = new Set<string>();
  for (const piece of sourceArtifact.pieces) {
    for (const seam of piece.seams) {
      if (!seam.pairedPieceId || !seam.pairedSeamName) continue;
      const pairedPiece = pieceById.get(seam.pairedPieceId);
      const pairedSeam = pairedPiece?.seams.find(s => s.name === seam.pairedSeamName);

      // Avoid duplicating Bodice Armhole-Sleeve Cap already covered by M04.3
      const seamLower = seam.name.toLowerCase();
      if (
        assemblyResult &&
        garmentCategory === 'bodice' &&
        (seamLower.includes('armhole') || seamLower.includes('sleeve cap'))
      ) {
        continue;
      }

      const keyParts = [
        `${piece.pieceId}:${seam.name}`,
        `${seam.pairedPieceId}:${seam.pairedSeamName}`
      ].sort();
      const dedupKey = keyParts.join('<->');
      if (seenBaselinePairs.has(dedupKey)) continue;
      seenBaselinePairs.add(dedupKey);

      const origA = computeChainArcLengthCm(piece, seam.segmentIds, sourceArtifact.coordinateFrame, null);
      const origB = pairedPiece && pairedSeam
        ? computeChainArcLengthCm(pairedPiece, pairedSeam.segmentIds, sourceArtifact.coordinateFrame, null)
        : { resolved: false, lengthCm: null, segments: [] };

      const baseLenA = origA.lengthCm ?? (Number.isFinite(seam.lengthCm) ? roundCm(seam.lengthCm, 3) : null);
      const baseLenB =
        origB.lengthCm ??
        (pairedSeam && Number.isFinite(pairedSeam.lengthCm) ? roundCm(pairedSeam.lengthCm, 3) : null);
      const baselineDeltaCm =
        baseLenA !== null && baseLenB !== null ? roundCm(baseLenA - baseLenB, 3) : null;

      const hasPropEdit = Boolean(
        proposalState?.hasEdits &&
          (proposalState.pieceProposals[piece.pieceId]?.modifiedFromOriginal ||
            (pairedPiece && proposalState.pieceProposals[pairedPiece.pieceId]?.modifiedFromOriginal))
      );

      const propA = hasPropEdit
        ? computeChainArcLengthCm(piece, seam.segmentIds, sourceArtifact.coordinateFrame, proposalState)
        : null;
      const propB =
        hasPropEdit && pairedPiece && pairedSeam
          ? computeChainArcLengthCm(pairedPiece, pairedSeam.segmentIds, sourceArtifact.coordinateFrame, proposalState)
          : null;

      const propDeltaCm =
        propA?.lengthCm !== null &&
        propA?.lengthCm !== undefined &&
        propB?.lengthCm !== null &&
        propB?.lengthCm !== undefined
          ? roundCm(propA.lengthCm - propB.lengthCm, 3)
          : null;
      const propImpact =
        propDeltaCm !== null && baselineDeltaCm !== null
          ? roundCm(propDeltaCm - baselineDeltaCm, 3)
          : null;

      let status: UnifiedAssemblySeamNode['status'] = 'aligned';
      let statusNote = 'Baseline paired seam within 0.20 cm tolerance.';

      if (!pairedPiece || !pairedSeam) {
        status = 'unresolved-or-stale';
        statusNote = `Paired seam target "${seam.pairedSeamName}" not found on piece "${seam.pairedPieceId}".`;
      } else if (
        (propDeltaCm !== null && Math.abs(propDeltaCm) > 0.2) ||
        (propDeltaCm === null && baselineDeltaCm !== null && Math.abs(baselineDeltaCm) > 0.2)
      ) {
        status = 'tolerance-warning';
        statusNote = `Seam mismatch exceeds 0.20 cm (${(propDeltaCm ?? baselineDeltaCm ?? 0).toFixed(2)} cm).`;
        if (hasPropEdit) proposalAdvisoryCount += 1;
      } else if (propImpact !== null && Math.abs(propImpact) > 0.05) {
        status = 'advisory-ease-shift';
        statusNote = `Proposal shifted seam parity by ${propImpact >= 0 ? '+' : ''}${propImpact.toFixed(2)} cm.`;
        proposalAdvisoryCount += 1;
      }

      const focusSegs = origA.segments.length > 0 ? origA.segments : piece.sewSegments;
      const focusPointBoardCm = computeChainMidpointBoardCm(
        focusSegs,
        getBoardOffsetForPiece(piece.pieceId, boardState)
      );

      seamNodes.push({
        nodeId: `baseline::${piece.pieceId}::${seam.id}`,
        label: `${piece.pieceCode} ${seam.name} ↔ ${pairedPiece?.pieceCode ?? seam.pairedPieceId} ${seam.pairedSeamName}`,
        source: 'baseline-piece-seam',
        primaryPieceId: piece.pieceId,
        primaryPieceCode: piece.pieceCode,
        secondaryPieceId: pairedPiece?.pieceId ?? seam.pairedPieceId,
        secondaryPieceCode: pairedPiece?.pieceCode ?? null,
        primarySegmentIds: seam.segmentIds,
        secondarySegmentIds: pairedSeam?.segmentIds ?? [],
        baselineMethod: origA.resolved && origB.resolved ? 'wp-a1-cubic-arc-estimate' : 'c0-baseline-seam-metadata',
        baselineLengthACm: baseLenA,
        baselineLengthBCm: baseLenB,
        baselineDeltaCm,
        proposalMethod: hasPropEdit ? 'wp-a1-cubic-arc-estimate' : null,
        proposalLengthACm: hasPropEdit ? propA?.lengthCm ?? null : null,
        proposalLengthBCm: hasPropEdit ? propB?.lengthCm ?? null : null,
        proposalDeltaCm: propDeltaCm,
        proposalImpactDeltaCm: propImpact,
        targetEaseCm: 0,
        status,
        statusNote,
        focusPointBoardCm,
        diagnosticAnchorKeys: findDiagnosticKeysForPieceOrSegments(
          resolvedDiagnostics,
          [piece.pieceId, ...(pairedPiece ? [pairedPiece.pieceId] : [])],
          [...seam.segmentIds, ...(pairedSeam?.segmentIds ?? [])]
        )
      });
    }
  }

  const unresolvedOrStaleCount = seamNodes.filter(n => n.status === 'unresolved-or-stale').length;

  return {
    ...createWpBAdvisoryDisclosure(
      WP_B_LEGACY_ADVISORY_TIER,
      'Unified multi-piece advisory assembly graph bridging M04.3 interval metrics, WP-A1 seam walks, and baseline piece seam relationships. Non-authoritative; Python M02f required for certified seam assembly.'
    ),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    category: garmentCategory,
    supported: true,
    m043PreservedSummary,
    seamNodes,
    unresolvedOrStaleCount,
    originalDiagnosticsAnchoredCount: resolvedDiagnostics?.summary.total ?? 0,
    proposalAdvisoryCount,
    limitations
  };
}
