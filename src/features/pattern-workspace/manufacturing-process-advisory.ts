/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C4 — Advisory Manufacturing Process & Workmanship Intelligence Engine.
 *
 * Pure, deterministic, strictly read-only extension over WP-B3 (`buildManufacturingPreflightReport`),
 * C0-Legacy M05 production documentation (`workspaceBundle.m05Package`), `precision-measurement.ts`,
 * and `ENHANCED_PRESET_FABRICS` (`fabric-catalog-bridge.ts`).
 *
 * MANDATORY GOVERNANCE & AUTHORITY INVARIANTS (ADR-001, D2, D-C4):
 * - ZERO TypeScript cutting-offset synthesis (`cutOffsetSynthesizedInTs: false`).
 * - ZERO recalculated cutting contour area (`cuttingContourAreaRecalculated: false`).
 * - ZERO mutation of canonical DXF, BOM, or M05 production sheets.
 * - Sew-contour perimeter & advisory thread deltas use verified `bom-engine.ts` constants
 *   (`LOCKSTITCH_MULTIPLIER = 2.8`, `THREAD_WASTAGE_FACTOR = 0.15`), strictly labeled:
 *   `UNVERIFIED SEW-CONTOUR ESTIMATE — CUT OFFSETS NOT REGENERATED IN TYPESCRIPT`.
 */

import type { DesignSpecification } from '../../types';
import type { AuthoritativeProductionWorkspaceBundle } from '../../engine/production';
import type { SewingOperationStep } from '../../engine/production/production-engineering-types';
import { getBridgedFabricById } from '../../domain/design/fabric-catalog-bridge';
import type { PatternArtifactBundle, RenderCurveSegment } from './contracts/pattern-render-artifact';
import type { WpAEngineeringState } from './contracts/wp-a-shared-contracts';
import type { ManufacturingPreflightReport } from './contracts/wp-b-shared-contracts';
import {
  createWpCAuthorityPosture,
  WP_C_CONTRACTS_SCHEMA_VERSION,
  WP_C_UNVERIFIED_SEW_CONTOUR_LABEL,
  type FabricWorkmanshipAdvisory,
  type ManufacturingAllowanceConflictDetail,
  type ManufacturingAllowanceDelta,
  type ManufacturingBomAdvisoryDelta,
  type ManufacturingNotchDelta,
  type ManufacturingOperationDelta,
  type ManufacturingProcessAdvisoryReport,
  type ManufacturingProcessStageId,
  type ManufacturingProcessStageSummary,
  type ManufacturingQcReference,
  type PieceSewPerimeterThreadEstimate
} from './contracts/wp-c-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import {
  buildManufacturingPreflightReport,
  isWpAOperationActivelyApplied
} from './manufacturing-preflight';
import { evaluateSegmentArcLengthCm } from './seam-correspondence';
import { normalizeCanonicalZero } from './proposal/proposal-serialization';
import { classifyPieceAllowanceRuleBaseline } from './seam-allowance-rules';

/**
 * Verified verbatim constants from frozen `src/engine/production/bom-engine.ts` (lines 32-33):
 *   DEFAULT_THREAD_WASTAGE_FACTOR = 0.15
 *   DEFAULT_LOCKSTITCH_MULTIPLIER = 2.8
 */
export const VERIFIED_BOM_LOCKSTITCH_MULTIPLIER = 2.8 as const;
export const VERIFIED_BOM_THREAD_WASTAGE_FACTOR = 0.15 as const;

export interface BuildManufacturingProcessAdvisoryInput {
  readonly currentSpec: DesignSpecification;
  readonly workspaceBundle: AuthoritativeProductionWorkspaceBundle;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly wpAState?: WpAEngineeringState | null;
  readonly precomputedPreflightReport?: ManufacturingPreflightReport | null;
}

const STAGE_METADATA: readonly {
  readonly stageId: ManufacturingProcessStageId;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    stageId: 'prep-stay',
    label: '1. Prep & Stay',
    description: 'Fusing, stay-stitching, dart marking, internal construction guides, and panel prep.'
  },
  {
    stageId: 'sub-assembly',
    label: '2. Sub-Assembly',
    description: 'Dart stitching, pockets, plackets, sleeve preparation, and waistband/facing units.'
  },
  {
    stageId: 'main-assembly',
    label: '3. Main Assembly',
    description: 'Shoulder seams, side seams, zipper closure, armhole/sleeve setting, and notch alignment.'
  },
  {
    stageId: 'finishing',
    label: '4. Finishing & Press',
    description: 'Hemming, final pressing, thread trimming, and DEC-11 quality checkpoint inspection.'
  }
] as const;

function roundVal(n: number, digits = 3): number {
  if (!Number.isFinite(n)) return 0;
  const f = Math.pow(10, digits);
  return normalizeCanonicalZero(Math.round(n * f) / f);
}

function classifyOperationStage(op: SewingOperationStep): ManufacturingProcessStageId {
  const text = `${op.operationCode} ${op.title} ${op.instruction}`.toLowerCase();
  if (
    text.includes('stay') ||
    text.includes('fuse') ||
    text.includes('interfac') ||
    text.includes('prep') ||
    text.includes('mark')
  ) {
    return 'prep-stay';
  }
  if (
    text.includes('hem') ||
    text.includes('press') ||
    text.includes('finish') ||
    text.includes('inspect') ||
    text.includes('topstitch')
  ) {
    return 'finishing';
  }
  if (
    text.includes('dart') ||
    text.includes('pocket') ||
    text.includes('waistband') ||
    text.includes('facing') ||
    text.includes('understitch') ||
    text.includes('ease stitch')
  ) {
    return 'sub-assembly';
  }
  return 'main-assembly';
}

function computeSewContourPerimeterCm(
  segments: readonly RenderCurveSegment[],
  coordinateFrame: PatternArtifactBundle['coordinateFrame'],
  pieceId: string
): { readonly perimeterCm: number | null; readonly note?: string } {
  if (!segments || segments.length === 0) {
    return { perimeterCm: null, note: 'No sew contour segments available.' };
  }

  let total = 0;
  for (const seg of segments) {
    const res = evaluateSegmentArcLengthCm(seg, coordinateFrame, pieceId);
    if (!res.ok || !Number.isFinite(res.lengthCm)) {
      return {
        perimeterCm: null,
        note: res.reason ?? `Indeterminate segment length on "${seg.id}".`
      };
    }
    total += res.lengthCm;
  }

  return Number.isFinite(total)
    ? { perimeterCm: roundVal(total, 3) }
    : { perimeterCm: null, note: 'Non-finite sew contour perimeter.' };
}

function computeAdvisoryThreadMeters(sewPerimeterCm: number, unfoldedMultiplier: number): number {
  const effectivePerimeterCm = sewPerimeterCm * unfoldedMultiplier;
  const baseMeters = (effectivePerimeterCm / 100) * VERIFIED_BOM_LOCKSTITCH_MULTIPLIER;
  const wasteMeters = baseMeters * VERIFIED_BOM_THREAD_WASTAGE_FACTOR;
  return roundVal(baseMeters + wasteMeters, 3);
}

function buildFabricWorkmanshipAdvisory(spec: DesignSpecification): FabricWorkmanshipAdvisory {
  const bridged = getBridgedFabricById(spec.fabric?.id);
  const enhanced = bridged?.enhancedFabric;

  const warpShrinkPct = enhanced ? roundVal(enhanced.directional.warp.shrinkagePercent, 2) : 0;
  const weftShrinkPct = enhanced ? roundVal(enhanced.directional.weft.shrinkagePercent, 2) : 0;
  const maxShrink = Math.max(warpShrinkPct, weftShrinkPct);

  const preWashAdvisory = !enhanced
    ? 'Fabric shrinkage record unavailable — perform a 30×30 cm swatch wash/steam test before cutting.'
    : maxShrink >= 3.0
      ? `High predicted shrinkage (warp ${warpShrinkPct}% / weft ${weftShrinkPct}%). Pre-wash or industrial steam-relax yardage before cutting.`
      : maxShrink >= 1.5
        ? `Moderate shrinkage (warp ${warpShrinkPct}% / weft ${weftShrinkPct}%). Steam-press or pre-shrink fabric and verify swatch recovery.`
        : `Low predicted shrinkage (warp ${warpShrinkPct}% / weft ${weftShrinkPct}%). Verify with production lot steam test.`;

  const notes = enhanced?.handlingNotes ?? [];
  const needleNote = notes.find(n => /needle|microtex|ballpoint|jeans|universal/i.test(n));
  const pressNote = notes.find(n => /press|iron|steam|temp|cloth/i.test(n));

  const needleRecommendation =
    needleNote ??
    (enhanced?.stretch === 'high-stretch'
      ? 'Ballpoint / stretch needle (75/11–80/12) recommended to avoid skipped stitches or snagged knit yarns.'
      : enhanced?.weight === 'heavy'
        ? 'Heavy-duty / denim needle (90/14–100/16) with polyester core-spun thread.'
        : enhanced?.weight === 'lightweight'
          ? 'Fine Microtex / sharp needle (60/8–70/10) to prevent seam puckering.'
          : 'Universal sharp needle (75/11–80/12) matched to medium-weight construction.');

  const pressingTemperatureAdvisory =
    pressNote ??
    (spec.fabric.id.includes('silk')
      ? 'Low-temperature dry/light steam iron with silk organza press cloth; avoid water spotting.'
      : spec.fabric.id.includes('wool')
        ? 'Medium wool steam setting with press cloth and clapper to shape molded curves.'
        : spec.fabric.id.includes('linen') || spec.fabric.id.includes('cotton') || spec.fabric.id.includes('denim')
          ? 'Medium-high steam iron on wrong side; verify shrinkage recovery on test swatch.'
          : 'Medium-low steam press with test swatch verification prior to batch fusing.');

  const directionalBehaviorSummary = enhanced
    ? `Warp stretch ${roundVal(enhanced.directional.warp.stretchPercent, 1)}% • ` +
      `Weft stretch ${roundVal(enhanced.directional.weft.stretchPercent, 1)}% • ` +
      `Bias stretch ${roundVal(enhanced.directional.bias.stretchPercent, 1)}% • ` +
      `Molding factor ×${enhanced.moldingFactor.toFixed(2)} (${enhanced.gsm} g/m², ${enhanced.thicknessMm} mm).`
    : 'Directional mechanical profile unavailable for custom/unknown fabric ID.';

  return {
    fabricId: spec.fabric?.id ?? 'unknown',
    fabricName: bridged?.baseFabric.name ?? spec.fabric?.name ?? 'Unknown Fabric',
    evidenceTier:
      bridged?.evidenceTierLabel ?? 'Unverified Fabric Record (Not Lab-Calibrated)',
    isLaboratoryCertified: false,
    warpShrinkagePct: warpShrinkPct,
    weftShrinkagePct: weftShrinkPct,
    preWashAdvisory,
    needleRecommendation,
    pressingTemperatureAdvisory,
    directionalBehaviorSummary,
    handlingNotes: [...notes],
    auditWarnings: enhanced?.auditWarnings ? [...enhanced.auditWarnings] : []
  };
}

/**
 * Builds the deterministic, strictly read-only WP-C4 Manufacturing Process Advisory Report.
 */
export function buildManufacturingProcessAdvisoryReport(
  input: BuildManufacturingProcessAdvisoryInput
): ManufacturingProcessAdvisoryReport {
  const { currentSpec, workspaceBundle, sourceArtifact, proposalState, wpAState } = input;

  const preflight =
    input.precomputedPreflightReport ??
    buildManufacturingPreflightReport({
      workspaceBundle,
      sourceArtifact,
      proposalState,
      wpAState
    });

  const m05 = workspaceBundle.m05Package;
  const supported = workspaceBundle.isCadSupported;

  // 1. Collect proposal operation deltas and genuine SA conflicts across the 4 stages
  const operationDeltas: ManufacturingOperationDelta[] = [];
  const notchDeltas: ManufacturingNotchDelta[] = [];
  const allowanceDeltas: ManufacturingAllowanceDelta[] = [];
  const allAllowanceConflicts: ManufacturingAllowanceConflictDetail[] = [];

  const pieceCodeById = new Map<string, string>();
  for (const p of workspaceBundle.pieces) pieceCodeById.set(p.id, p.pieceCode);
  for (const p of sourceArtifact?.pieces ?? []) pieceCodeById.set(p.pieceId, p.pieceCode);

  const artifactPieceById = new Map(
    (sourceArtifact?.pieces ?? []).map(p => [p.pieceId, p])
  );

  // Track genuinely enabled & applied WP-A4 segment operations (fail-closed)
  const activeSegmentOpsByPiece = new Map<string, Set<string>>();
  if (wpAState) {
    for (const op of wpAState.operations) {
      if (!isWpAOperationActivelyApplied(op, wpAState)) continue;
      if (op.kind === 'set-segment-allowance-rule' && op.params.rule?.segmentId) {
        const set = activeSegmentOpsByPiece.get(op.pieceId) ?? new Set<string>();
        set.add(op.params.rule.segmentId);
        activeSegmentOpsByPiece.set(op.pieceId, set);
      }
    }
  }

  // Proposal darts → sub-assembly deltas
  if (wpAState) {
    for (const [pieceId, eng] of Object.entries(wpAState.pieceEngineering)) {
      const pieceCode = pieceCodeById.get(pieceId) ?? pieceId;
      for (const dart of eng.proposedDarts) {
        if (dart.origin === 'proposal-authored') {
          operationDeltas.push({
            deltaId: `delta-dart-${pieceId}-${dart.id}`,
            stageId: 'sub-assembly',
            kind: 'added-dart-operation',
            pieceId,
            pieceCode,
            title: `Proposed dart stitch: ${dart.label} (${pieceCode})`,
            summary: `Intake angle ${((dart.intakeAngleRad * 180) / Math.PI).toFixed(1)}°, backoff ${dart.backoffCm.toFixed(2)} cm, fold ${dart.foldDirection}.`,
            advisoryOnlyNote: 'Advisory proposal delta only — canonical M05 sewing sequence is untouched.',
            navigationTarget: {
              targetId: `nav-c4-dart-${dart.id}`,
              label: `Inspect ${pieceCode}`,
              environment: 'pattern-atelier',
              pieceId,
              pieceCode
            }
          });
        }
      }
    }

    // Internal construction lines → prep-stay deltas
    for (const entity of Object.values(wpAState.constructions)) {
      if (entity.kind === 'internal-line' && entity.pieceId) {
        const pieceCode = pieceCodeById.get(entity.pieceId) ?? entity.pieceId;
        operationDeltas.push({
          deltaId: `delta-internal-${entity.id}`,
          stageId: 'prep-stay',
          kind: 'added-internal-construction',
          pieceId: entity.pieceId,
          pieceCode,
          title: `Internal ${entity.role} marking on ${pieceCode}`,
          summary: `Mark "${entity.label}" during cutting/prep stage (non-cutting construction line).`,
          advisoryOnlyNote: 'Advisory construction marking only — canonical cutting sheet is untouched.',
          navigationTarget: {
            targetId: `nav-c4-int-${entity.id}`,
            label: `Inspect ${pieceCode}`,
            environment: 'pattern-atelier',
            pieceId: entity.pieceId,
            pieceCode
          }
        });
      }
    }
  }

  // Allowance & notch deltas from WP-B3 preflight (distinct baseline vs overrides vs conflicts)
  for (const diff of preflight.pieceDiffs) {
    const artifactPiece = artifactPieceById.get(diff.pieceId) ?? null;
    const eng = wpAState?.pieceEngineering[diff.pieceId];
    const activeSegOps = activeSegmentOpsByPiece.get(diff.pieceId);
    const addedNotches = Math.max(0, diff.proposedNotchCount - diff.baselineNotchCount);
    const details: string[] = [];
    if (addedNotches > 0) details.push(`+${addedNotches} proposal-authored notch(es)`);
    if (diff.proposedDrillCount > 0) details.push(`${diff.proposedDrillCount} drill hole(s)`);
    if (diff.internalLineCount > 0) details.push(`${diff.internalLineCount} internal guide line(s)`);

    notchDeltas.push({
      pieceId: diff.pieceId,
      pieceCode: diff.pieceCode,
      baselineNotchCount: diff.baselineNotchCount,
      proposedAddedNotchCount: addedNotches,
      proposedDrillCount: diff.proposedDrillCount,
      details
    });

    // 1. Baseline Per-Edge SA Schedule count (inherited source-artifact rules — NOT proposal deltas)
    const baselineSegmentRuleCount =
      artifactPiece?.seamAllowances.length ?? diff.baselineSeamAllowanceRoles.length;

    // 2. Genuine WP-A4 Proposed SA Overrides (Unverified) — decoupled from conflict detection
    const comparisonBySegmentId = new Map(
      diff.proposedAllowanceComparisons.map(item => [item.segmentId, item])
    );
    const genuineOverrides = diff.proposedAllowanceComparisons.filter(item => {
      const hasActiveOp = Boolean(activeSegOps?.has(item.segmentId));
      const rawRule = eng?.allowanceRules?.segmentRuleOverrides[item.segmentId];
      if (artifactPiece && rawRule) {
        const cmp = classifyPieceAllowanceRuleBaseline(artifactPiece, rawRule);
        // Only classify as override if user-authored op OR genuinely modified property
        return hasActiveOp || cmp.isModifiedFromBaseline;
      }
      return hasActiveOp || (item.deltaCm !== null && Math.abs(item.deltaCm) > 1e-4);
    });

    // 3. Genuine SA Rule Conflicts — tracked separately, detectable even when deltaCm === 0
    const pieceConflicts: ManufacturingAllowanceConflictDetail[] = [];
    const evalConflicts = eng?.allowanceEvaluation?.conflicts ?? [];
    for (const c of evalConflicts) {
      const segId = c.targetRef.startsWith('seg:')
        ? c.targetRef.slice(4)
        : !c.targetRef.startsWith('piece:') && !c.targetRef.startsWith('vtx:')
          ? c.targetRef
          : null;
      const cmpItem = segId ? comparisonBySegmentId.get(segId) : undefined;
      pieceConflicts.push({
        id: c.id,
        pieceId: diff.pieceId,
        pieceCode: diff.pieceCode,
        targetRef: c.targetRef,
        segmentId: segId,
        code: c.code,
        severity: c.severity,
        message: c.message,
        deltaCm: cmpItem?.deltaCm ?? 0,
        navigationTarget: {
          targetId: `nav-c4-sa-conflict-${c.id}`,
          label: `Inspect ${diff.pieceCode}`,
          environment: 'pattern-atelier',
          pieceId: diff.pieceId,
          pieceCode: diff.pieceCode
        }
      });
    }

    // Fallback: preserve preflight segment conflict counts if a precomputed report had conflicts without wpAState
    if (pieceConflicts.length === 0) {
      for (const item of diff.proposedAllowanceComparisons) {
        if (item.conflictCount > 0) {
          pieceConflicts.push({
            id: `conflict::${diff.pieceId}::${item.segmentId}`,
            pieceId: diff.pieceId,
            pieceCode: diff.pieceCode,
            targetRef: `seg:${item.segmentId}`,
            segmentId: item.segmentId,
            code: 'DECLARATIVE_SA_CONFLICT',
            severity: 'error',
            message: `${item.conflictCount} advisory seam-allowance rule conflict(s) on segment "${item.segmentId}" (${item.edgeRole}).`,
            deltaCm: item.deltaCm,
            navigationTarget: {
              targetId: `nav-c4-sa-conflict-${diff.pieceId}-${item.segmentId}`,
              label: `Inspect ${diff.pieceCode}`,
              environment: 'pattern-atelier',
              pieceId: diff.pieceId,
              pieceCode: diff.pieceCode
            }
          });
        }
      }
    }

    allAllowanceConflicts.push(...pieceConflicts);

    allowanceDeltas.push({
      pieceId: diff.pieceId,
      pieceCode: diff.pieceCode,
      baselineDefaultCm: diff.baselineDefaultAllowanceCm,
      proposedDefaultCm: diff.proposedDefaultAllowanceCm,
      baselineSegmentRuleCount,
      segmentOverrideCount: genuineOverrides.length,
      cornerOverrideCount: diff.cornerOverrideCount,
      conflictCount: pieceConflicts.length,
      conflicts: pieceConflicts,
      cutContourPotentiallyStale: diff.cutContourPotentiallyStale
    });

    if (addedNotches > 0) {
      operationDeltas.push({
        deltaId: `delta-notch-${diff.pieceId}`,
        stageId: 'main-assembly',
        kind: 'updated-notch-alignment',
        pieceId: diff.pieceId,
        pieceCode: diff.pieceCode,
        title: `Notch alignment update on ${diff.pieceCode}`,
        summary: `${addedNotches} additional proposal-authored balance notch(es) to verify during seam assembly.`,
        advisoryOnlyNote: 'Advisory notch delta only — canonical M05 notch table is untouched.',
        navigationTarget: {
          targetId: `nav-c4-notch-${diff.pieceId}`,
          label: `Inspect ${diff.pieceCode}`,
          environment: 'pattern-atelier',
          pieceId: diff.pieceId,
          pieceCode: diff.pieceCode
        }
      });
    }

    const hasGenuineDefaultOverride =
      diff.proposedDefaultAllowanceCm !== null &&
      (diff.baselineDefaultAllowanceCm === null ||
        Math.abs(diff.proposedDefaultAllowanceCm - diff.baselineDefaultAllowanceCm) > 1e-4);

    if (
      genuineOverrides.length > 0 ||
      diff.cornerOverrideCount > 0 ||
      hasGenuineDefaultOverride
    ) {
      const overrideParts: string[] = [];
      if (genuineOverrides.length > 0) {
        overrideParts.push(`${genuineOverrides.length} WP-A4 segment override(s)`);
      }
      if (diff.cornerOverrideCount > 0) {
        overrideParts.push(`${diff.cornerOverrideCount} corner override(s)`);
      }
      if (hasGenuineDefaultOverride && diff.proposedDefaultAllowanceCm !== null) {
        overrideParts.push(`piece default SA → ${diff.proposedDefaultAllowanceCm.toFixed(2)} cm`);
      }
      operationDeltas.push({
        deltaId: `delta-sa-${diff.pieceId}`,
        stageId: 'main-assembly',
        kind: 'updated-seam-allowance',
        pieceId: diff.pieceId,
        pieceCode: diff.pieceCode,
        title: `WP-A4 Proposed SA Overrides (Unverified) on ${diff.pieceCode}`,
        summary:
          `${overrideParts.join(', ')}. ` +
          'Cutting contour offsets NOT regenerated in TypeScript (cutOffsetSynthesizedInTs: false).',
        advisoryOnlyNote: 'Unverified declarative WP-A4 proposal metadata only — requires Python M02e for cutting contours.',
        navigationTarget: {
          targetId: `nav-c4-sa-${diff.pieceId}`,
          label: `Inspect ${diff.pieceCode}`,
          environment: 'pattern-atelier',
          pieceId: diff.pieceId,
          pieceCode: diff.pieceCode
        }
      });
    }
  }

  // 2. Sew-Contour Perimeter & Advisory Thread Delta (using exact verified bom-engine.ts constants)
  const activeSheets = m05
    ? (m05.sheetSet?.sheetsBySize[m05.activeSize] ??
      m05.sheetSet?.sheetsBySize[m05.baseSize] ??
      Object.values(m05.sheetSet?.sheetsBySize ?? {})[0] ??
      [])
    : [];
  const sheetByPieceId = new Map(activeSheets.map(s => [s.pieceId, s]));
  const pieceById = new Map(workspaceBundle.pieces.map(p => [p.id, p]));

  const pieceEstimates: PieceSewPerimeterThreadEstimate[] = [];
  let baselineTotalSewPerimeterCm = 0;
  let proposedTotalSewPerimeterCm = 0;
  let baselineAdvisoryThreadMeters = 0;
  let proposedAdvisoryThreadMeters = 0;

  for (const artifactPiece of sourceArtifact?.pieces ?? []) {
    const basePiece = pieceById.get(artifactPiece.pieceId);
    const sheet = sheetByPieceId.get(artifactPiece.pieceId);
    const unfoldedMultiplier = basePiece?.onFold
      ? 2
      : (sheet?.cutSemantics.physicalPanelCountPerGarment ?? Math.max(1, basePiece?.cutCount ?? 1));

    const basePerm = computeSewContourPerimeterCm(
      artifactPiece.sewSegments,
      sourceArtifact!.coordinateFrame,
      artifactPiece.pieceId
    );
    const propSegs =
      proposalState?.pieceProposals[artifactPiece.pieceId]?.sewSegments ??
      artifactPiece.sewSegments;
    const propPerm = computeSewContourPerimeterCm(
      propSegs,
      sourceArtifact!.coordinateFrame,
      artifactPiece.pieceId
    );

    if (basePerm.perimeterCm !== null && propPerm.perimeterCm !== null) {
      const deltaCm = roundVal(propPerm.perimeterCm - basePerm.perimeterCm, 3);
      const baseThreadM = computeAdvisoryThreadMeters(basePerm.perimeterCm, unfoldedMultiplier);
      const propThreadM = computeAdvisoryThreadMeters(propPerm.perimeterCm, unfoldedMultiplier);
      const deltaThreadM = roundVal(propThreadM - baseThreadM, 3);

      baselineTotalSewPerimeterCm += basePerm.perimeterCm * unfoldedMultiplier;
      proposedTotalSewPerimeterCm += propPerm.perimeterCm * unfoldedMultiplier;
      baselineAdvisoryThreadMeters += baseThreadM;
      proposedAdvisoryThreadMeters += propThreadM;

      pieceEstimates.push({
        pieceId: artifactPiece.pieceId,
        pieceCode: artifactPiece.pieceCode,
        pieceName: artifactPiece.name,
        unfoldedMultiplier,
        baselineSewPerimeterCm: basePerm.perimeterCm,
        proposedSewPerimeterCm: propPerm.perimeterCm,
        sewPerimeterDeltaCm: deltaCm,
        baselineThreadMetersPerGarment: baseThreadM,
        proposedThreadMetersPerGarment: propThreadM,
        threadDeltaMetersPerGarment: deltaThreadM,
        estimateLabel: WP_C_UNVERIFIED_SEW_CONTOUR_LABEL,
        status: 'computed'
      });

      if (Math.abs(deltaCm) >= 0.05) {
        operationDeltas.push({
          deltaId: `delta-perim-${artifactPiece.pieceId}`,
          stageId: 'finishing',
          kind: 'sew-contour-perimeter-shift',
          pieceId: artifactPiece.pieceId,
          pieceCode: artifactPiece.pieceCode,
          title: `Sew-contour perimeter shift on ${artifactPiece.pieceCode} (${deltaCm >= 0 ? '+' : ''}${deltaCm.toFixed(2)} cm)`,
          summary: `Advisory thread estimate Δ ${deltaThreadM >= 0 ? '+' : ''}${deltaThreadM.toFixed(3)} m/garment (${WP_C_UNVERIFIED_SEW_CONTOUR_LABEL}).`,
          advisoryOnlyNote: 'Computed strictly on sew contour without regenerating cutting offsets.',
          navigationTarget: {
            targetId: `nav-c4-perim-${artifactPiece.pieceId}`,
            label: `Inspect ${artifactPiece.pieceCode}`,
            environment: 'pattern-atelier',
            pieceId: artifactPiece.pieceId,
            pieceCode: artifactPiece.pieceCode
          }
        });
      }
    } else {
      pieceEstimates.push({
        pieceId: artifactPiece.pieceId,
        pieceCode: artifactPiece.pieceCode,
        pieceName: artifactPiece.name,
        unfoldedMultiplier,
        baselineSewPerimeterCm: basePerm.perimeterCm,
        proposedSewPerimeterCm: propPerm.perimeterCm,
        sewPerimeterDeltaCm: null,
        baselineThreadMetersPerGarment: null,
        proposedThreadMetersPerGarment: null,
        threadDeltaMetersPerGarment: null,
        estimateLabel: WP_C_UNVERIFIED_SEW_CONTOUR_LABEL,
        status: 'indeterminate',
        note: basePerm.note ?? propPerm.note ?? 'Sew perimeter could not be evaluated.'
      });
    }
  }

  baselineTotalSewPerimeterCm = roundVal(baselineTotalSewPerimeterCm, 3);
  proposedTotalSewPerimeterCm = roundVal(proposedTotalSewPerimeterCm, 3);
  baselineAdvisoryThreadMeters = roundVal(baselineAdvisoryThreadMeters, 3);
  proposedAdvisoryThreadMeters = roundVal(proposedAdvisoryThreadMeters, 3);

  const bomAdvisoryDelta: ManufacturingBomAdvisoryDelta = {
    basis: 'advisory-proposal-projection',
    estimateLabel: WP_C_UNVERIFIED_SEW_CONTOUR_LABEL,
    cutOffsetSynthesizedInTs: false,
    cuttingContourAreaRecalculated: false,
    lockstitchMultiplierUsed: VERIFIED_BOM_LOCKSTITCH_MULTIPLIER,
    threadWastageFactorUsed: VERIFIED_BOM_THREAD_WASTAGE_FACTOR,
    baselineTotalSewPerimeterCm,
    proposedTotalSewPerimeterCm,
    sewPerimeterDeltaCm: roundVal(proposedTotalSewPerimeterCm - baselineTotalSewPerimeterCm, 3),
    baselineAdvisoryThreadMeters,
    proposedAdvisoryThreadMeters,
    advisoryThreadDeltaMeters: roundVal(
      proposedAdvisoryThreadMeters - baselineAdvisoryThreadMeters,
      3
    ),
    pieceEstimates,
    yieldDisclosure:
      'Fabric yield/yardage is NOT recalculated from proposed sew contours because cutting-offset contours and 2D marker nesting (M02e/M02h) are NOT synthesized in TypeScript. Canonical M05 BOM yardage remains strictly bound to C0-Legacy baseline.'
  };

  // 3. Organize Baseline M05 Sewing Operations, Proposal Deltas, and SA Rule Conflicts into the 4 Stages
  const baselineSeq = m05?.manufacturingDocs?.sewingSequence ?? [];
  const stages: ManufacturingProcessStageSummary[] = STAGE_METADATA.map(meta => ({
    stageId: meta.stageId,
    label: meta.label,
    description: meta.description,
    baselineOperations: baselineSeq
      .filter(op => classifyOperationStage(op) === meta.stageId)
      .map(op => ({
        operationCode: op.operationCode,
        sequenceOrder: op.sequenceOrder,
        title: op.title,
        stitchClassIso4915: op.stitchClassIso4915,
        seamAllowanceCm: op.seamAllowanceCm,
        traceablePieceIds: [...op.traceablePieceIds]
      })),
    proposalDeltas: operationDeltas.filter(d => d.stageId === meta.stageId),
    allowanceConflicts: meta.stageId === 'main-assembly' ? allAllowanceConflicts : []
  }));

  // 4. DEC-11 QC Checkpoints (read-only projection from M05)
  const editedPieceIds = new Set(
    Object.values(proposalState?.pieceProposals ?? {})
      .filter(p => p.modifiedFromOriginal)
      .map(p => p.pieceId)
  );
  const qcCheckpoints: ManufacturingQcReference[] = (
    m05?.manufacturingDocs?.qualityCheckpoints ?? []
  ).map(cp => {
    const affectedByProposal =
      editedPieceIds.size > 0 &&
      (cp.traceableSourceIds.some(id => editedPieceIds.has(id)) || preflight.hasAnyProposalChanges);
    return {
      checkpointId: cp.checkpointId,
      checkpointName: cp.checkpointName,
      criterion: cp.criterion,
      toleranceSpec: cp.toleranceSpec,
      affectedByProposal,
      proposalAdvisoryNote: affectedByProposal
        ? 'Active local Pattern Atelier proposal touches upstream geometry; re-verify checkpoint after Python M02e regeneration.'
        : null
    };
  });

  const fabricWorkmanship = buildFabricWorkmanshipAdvisory(currentSpec);
  const hasActiveProposalDeltas = preflight.hasAnyProposalChanges || operationDeltas.length > 0;

  return {
    ...createWpCAuthorityPosture(
      hasActiveProposalDeltas || allAllowanceConflicts.length > 0
        ? 'UNVERIFIED_VISUAL_PROPOSAL'
        : 'C0_LEGACY_PROTOTYPE_ADVISORY',
      'Manufacturing Process Advisory is strictly read-only and non-authoritative. Canonical DXF, BOM, and M05 production sheets are untouched, and cutting offsets are never synthesized in TypeScript.'
    ),
    schemaVersion: WP_C_CONTRACTS_SCHEMA_VERSION,
    basis: 'advisory-proposal-projection',
    canonicalProductionRecordsUntouched: true,
    canonicalDxfUntouched: true,
    canonicalBomUntouched: true,
    hasActiveProposalDeltas,
    garmentCategory: currentSpec.garmentCategory,
    supported,
    stages,
    operationDeltas,
    notchDeltas,
    allowanceDeltas,
    allowanceConflicts: allAllowanceConflicts,
    totalAllowanceConflictCount: allAllowanceConflicts.length,
    bomAdvisoryDelta,
    fabricWorkmanship,
    qcCheckpoints,
    limitations: [
      WP_C_UNVERIFIED_SEW_CONTOUR_LABEL,
      'Cutting-offset contours and cutting-contour area/fabric yardage deltas are NOT synthesized in TypeScript (cutOffsetSynthesizedInTs: false, cuttingContourAreaRecalculated: false).',
      'Fabric workmanship parameters come from illustrative preset priors (isLaboratoryCertified: false); verify with physical swatch tests.'
    ]
  };
}
