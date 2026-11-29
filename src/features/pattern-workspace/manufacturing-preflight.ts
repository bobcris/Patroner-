/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B3 — Advisory Manufacturing Pre-Flight Engine.
 *
 * Strictly read-only comparison connecting WP-A engineering metadata
 * (declarative seam-allowance rules, corner join styles, production annotations,
 * WP-A2 internal lines, anchored notches, drill holes, sew-contour proposals)
 * with existing C0-Legacy M05 baseline production documentation.
 *
 * ABSOLUTE STRUCTURAL RESTRICTIONS (ADR-001, D2, WP-B3):
 * - ZERO cutting-offset generation or approximation code paths.
 * - ZERO mutation of canonical DXF, BOM, or production sheets.
 * - Hard invariants:
 *     cutOffsetSynthesizedInTs: false
 *     canonicalDxfUntouched: true
 *     canonicalBomUntouched: true
 *     canonicalProductionSheetsUntouched: true
 *     isProductionReady: false
 *     externalCadInteroperabilityVerified: false
 */

import type { AuthoritativeProductionWorkspaceBundle } from '../../engine/production';
import type { PatternArtifactBundle } from './contracts/pattern-render-artifact';
import type {
  ParametricProposalOp,
  WpAEngineeringState
} from './contracts/wp-a-shared-contracts';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  type AllowanceRuleComparisonItem,
  type ManufacturingPreflightReport,
  type PieceManufacturingPreflightDiff
} from './contracts/wp-b-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import { normalizeCanonicalZero } from './proposal/proposal-serialization';
import {
  classifyPieceAllowanceRuleBaseline,
  getBaselineCutQuantityNote,
  mapSegmentRoleToAllowanceRole
} from './seam-allowance-rules';

function roundCm(val: number, digits = 3): number {
  if (!Number.isFinite(val)) return 0;
  const f = Math.pow(10, digits);
  return normalizeCanonicalZero(Math.round(val * f) / f);
}

function normalizeRoleKey(role: string): string {
  return role.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function normalizeConflictSegmentKey(targetRef: string | undefined): string | null {
  if (!targetRef) return null;
  if (targetRef.startsWith('seg:')) return targetRef.slice(4);
  if (targetRef.startsWith('piece:') || targetRef.startsWith('vtx:')) return null;
  return targetRef;
}

/**
 * Fail-closed check for whether a WP-A operation is genuinely enabled and actively applied.
 * Disabled, invalidated-upstream, failed, cycle-rejected, or stale operations return false.
 */
export function isWpAOperationActivelyApplied(
  op: ParametricProposalOp,
  wpAState: WpAEngineeringState
): boolean {
  if (!op.enabled) return false;
  const replay = wpAState.replayStatuses[op.opId];
  if (replay) {
    return replay.status === 'applied';
  }
  const diag = wpAState.graphDiagnostic;
  if (
    diag.invalidatedOpIds.includes(op.opId) ||
    diag.failedOpIds.includes(op.opId) ||
    diag.cycleOpIds.includes(op.opId)
  ) {
    return false;
  }
  return true;
}

export interface BuildManufacturingPreflightInput {
  readonly workspaceBundle: AuthoritativeProductionWorkspaceBundle;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly wpAState?: WpAEngineeringState | null;
}

/**
 * Computes a deterministic, strictly read-only WP-B3 manufacturing pre-flight report.
 * Never mutates `workspaceBundle`, DXF, BOM, or production sheets, and never generates cut contours.
 */
export function buildManufacturingPreflightReport(
  input: BuildManufacturingPreflightInput
): ManufacturingPreflightReport {
  const { workspaceBundle, sourceArtifact, proposalState, wpAState } = input;
  const m05 = workspaceBundle.m05Package;
  const exportVal = workspaceBundle.exportValidation;

  const exportGateBlockingReasons: string[] = [];
  if (!exportVal.isExportPermitted) {
    if (exportVal.rejectionReason) {
      exportGateBlockingReasons.push(exportVal.rejectionReason);
    }
    if (workspaceBundle.exportGate.summaryReason && workspaceBundle.exportGate.summaryReason !== exportVal.rejectionReason) {
      exportGateBlockingReasons.push(workspaceBundle.exportGate.summaryReason);
    }
  }

  const notCalculatedDisclosures: readonly string[] = [
    'Cutting-offset contours (cutSegments) are NOT synthesized or approximated in TypeScript (cutOffsetSynthesizedInTs: false); certified offsets require Python M02e (ADR-009).',
    'Canonical DXF-AAMA R12 output, BOM yardage, and M05 piece production sheets remain strictly bound to the C0-Legacy baseline and are NOT mutated by WP-A proposals.',
    '2D marker nesting / fabric utilization (M02h) and external third-party CAD interoperability verification (M05) are NOT calculated (externalCadInteroperabilityVerified: false, isProductionReady: false).'
  ];

  // Index baseline M05 seam allowance specifications by pieceId / pieceCode
  const baselineRolesByPiece = new Map<string, Array<{ role: string; allowanceCm: number }>>();
  const baselineDefaultByPiece = new Map<string, number>();

  if (m05?.manufacturingDocs?.seamSpecifications) {
    for (const spec of m05.manufacturingDocs.seamSpecifications) {
      const pieceKey = spec.pieceCode ?? '';
      if (!pieceKey) continue;
      const list = baselineRolesByPiece.get(pieceKey) ?? [];
      const role =
        spec.segmentRole && spec.segmentRole !== 'offset'
          ? spec.segmentRole
          : spec.seamName.replace(/\(.*\)/g, '').trim();
      list.push({ role, allowanceCm: roundCm(spec.allowanceCm, 3) });
      baselineRolesByPiece.set(pieceKey, list);
      if (!spec.isFold && !baselineDefaultByPiece.has(pieceKey)) {
        baselineDefaultByPiece.set(pieceKey, roundCm(spec.allowanceCm, 3));
      }
    }
  }

  const artifactPieceById = new Map(
    (sourceArtifact?.pieces ?? []).map(p => [p.pieceId, p])
  );

  // Use sourceArtifact pieces when available, otherwise fall back to workspaceBundle.pieces
  const orderedPieces: readonly {
    readonly pieceId: string;
    readonly pieceCode: string;
    readonly pieceName: string;
    readonly baselineNotchCount: number;
    readonly defaultAllowanceCm: number | null;
  }[] =
    sourceArtifact && sourceArtifact.pieces.length > 0
      ? sourceArtifact.pieces.map(p => ({
          pieceId: p.pieceId,
          pieceCode: p.pieceCode,
          pieceName: p.name,
          baselineNotchCount: p.notches.length,
          defaultAllowanceCm: Number.isFinite(p.seamAllowanceWidthCm)
            ? roundCm(p.seamAllowanceWidthCm, 3)
            : null
        }))
      : workspaceBundle.pieces.map(p => ({
          pieceId: p.id,
          pieceCode: p.pieceCode,
          pieceName: p.name,
          baselineNotchCount: p.notches?.length ?? 0,
          defaultAllowanceCm: Number.isFinite(p.seamAllowanceWidthCm)
            ? roundCm(p.seamAllowanceWidthCm, 3)
            : null
        }));

  // Index enabled & actively applied WP-A4 allowance / annotation operations (fail-closed)
  const activeDefaultSaPieces = new Set<string>();
  const activeSegmentSaTargetsByPiece = new Map<string, Set<string>>();
  const activeAnnotationPieces = new Set<string>();

  if (wpAState) {
    for (const op of wpAState.operations) {
      if (!isWpAOperationActivelyApplied(op, wpAState)) continue;
      if (op.kind === 'set-piece-default-allowance') {
        activeDefaultSaPieces.add(op.pieceId);
      } else if (op.kind === 'set-segment-allowance-rule') {
        const segId = op.params.rule?.segmentId;
        if (segId) {
          // Verify segment is not stale against active sew segments (fail-closed on stale targets)
          const srcPiece = artifactPieceById.get(op.pieceId);
          const propSegs = proposalState?.pieceProposals[op.pieceId]?.sewSegments;
          const activeSegs = propSegs ?? srcPiece?.sewSegments ?? [];
          const lineage = proposalState?.pieceProposals[op.pieceId]?.segmentLineage;
          const targetExists =
            activeSegs.length === 0 ||
            activeSegs.some(
              s => s.id === segId || Boolean(lineage?.[s.id]?.baseSegmentIds.includes(segId))
            );
          if (targetExists) {
            const set = activeSegmentSaTargetsByPiece.get(op.pieceId) ?? new Set<string>();
            set.add(segId);
            activeSegmentSaTargetsByPiece.set(op.pieceId, set);
          }
        }
      } else if (op.kind === 'set-production-annotation') {
        activeAnnotationPieces.add(op.pieceId);
      }
    }
  }

  // Count WP-A2 internal lines per piece
  const internalLinesByPiece = new Map<string, number>();
  if (wpAState) {
    for (const entity of Object.values(wpAState.constructions)) {
      if (entity.kind === 'internal-line' && entity.pieceId) {
        internalLinesByPiece.set(
          entity.pieceId,
          (internalLinesByPiece.get(entity.pieceId) ?? 0) + 1
        );
      }
    }
  }

  const pieceDiffs: PieceManufacturingPreflightDiff[] = [];
  let hasAnyProposalChanges = false;
  let staleCutPieceCount = 0;

  for (const piece of orderedPieces) {
    const artifactPiece = artifactPieceById.get(piece.pieceId) ?? null;
    const pieceProp = proposalState?.pieceProposals[piece.pieceId];
    const eng = wpAState?.pieceEngineering[piece.pieceId];
    const sewContourEdited = Boolean(pieceProp?.modifiedFromOriginal);
    const cutContourPotentiallyStale = Boolean(pieceProp?.cutContourPotentiallyStale);
    if (cutContourPotentiallyStale) staleCutPieceCount += 1;

    const m05BaselineRoles =
      baselineRolesByPiece.get(piece.pieceId) ??
      baselineRolesByPiece.get(piece.pieceCode) ??
      [];
    const baselineRoles =
      m05BaselineRoles.length > 0
        ? m05BaselineRoles
        : (artifactPiece?.seamAllowances ?? []).map(r => {
            const srcSeg = artifactPiece?.sewSegments.find(s => s.id === r.segmentId);
            const isFold =
              Boolean(srcSeg && (srcSeg.role === 'fold' || srcSeg.isFold)) ||
              r.joinStyle === 'fold' ||
              r.distanceCm === 0;
            const roleLabel = srcSeg
              ? `${r.segmentId} (${mapSegmentRoleToAllowanceRole(srcSeg)})`
              : r.segmentId;
            return {
              role: roleLabel,
              allowanceCm: isFold ? 0 : roundCm(r.distanceCm, 3)
            };
          });

    const baselineDefault =
      piece.defaultAllowanceCm ??
      baselineDefaultByPiece.get(piece.pieceId) ??
      baselineDefaultByPiece.get(piece.pieceCode) ??
      null;

    const baselineByNormRole = new Map<string, number>();
    for (const r of m05BaselineRoles) {
      const k = normalizeRoleKey(r.role);
      if (!baselineByNormRole.has(k)) {
        baselineByNormRole.set(k, r.allowanceCm);
      }
    }

    const allowanceRulesProp = eng?.allowanceRules ?? null;
    const rawProposedDefault =
      allowanceRulesProp && Number.isFinite(allowanceRulesProp.defaultAllowanceCm)
        ? roundCm(allowanceRulesProp.defaultAllowanceCm, 3)
        : null;
    const isDefaultAllowanceModified =
      rawProposedDefault !== null &&
      (activeDefaultSaPieces.has(piece.pieceId) ||
        baselineDefault === null ||
        Math.abs(rawProposedDefault - baselineDefault) > 1e-4);
    const proposedDefaultAllowanceCm = isDefaultAllowanceModified ? rawProposedDefault : null;

    // Collect genuine SA rule conflicts (normalizing `seg:` prefixes and tracking non-segment conflicts)
    const allEvaluationConflicts = eng?.allowanceEvaluation?.conflicts ?? [];
    const conflictsBySegment = new Map<string, number>();
    for (const c of allEvaluationConflicts) {
      const segKey = normalizeConflictSegmentKey(c.targetRef);
      if (segKey) {
        conflictsBySegment.set(segKey, (conflictsBySegment.get(segKey) ?? 0) + 1);
      }
    }

    const activeSegOps = activeSegmentSaTargetsByPiece.get(piece.pieceId);
    const proposedAllowanceComparisons: AllowanceRuleComparisonItem[] = [];
    const sortedRules = allowanceRulesProp?.segmentRuleOverrides
      ? Object.values(allowanceRulesProp.segmentRuleOverrides).sort((a, b) =>
          a.segmentId.localeCompare(b.segmentId)
        )
      : [];

    for (const rule of sortedRules) {
      const baselineCmp = artifactPiece
        ? classifyPieceAllowanceRuleBaseline(artifactPiece, rule)
        : null;

      // 1. Prefer exact source-artifact baseline matched by segmentId;
      // 2. Only fall back to role/default when no matching segment baseline exists.
      const matchedBaseline =
        baselineCmp?.hasSourceSegmentBaseline && baselineCmp.baselineDistanceCm !== null
          ? roundCm(baselineCmp.baselineDistanceCm, 3)
          : (baselineByNormRole.get(normalizeRoleKey(rule.edgeRole)) ?? baselineDefault);

      const proposedCm = roundCm(rule.distanceCm, 3);
      const deltaCm =
        matchedBaseline !== null ? roundCm(proposedCm - matchedBaseline, 3) : null;
      const segConflictCount = conflictsBySegment.get(rule.segmentId) ?? 0;
      const hasActiveSegmentOp = Boolean(activeSegOps?.has(rule.segmentId));
      const isModifiedFromBaseline = baselineCmp
        ? baselineCmp.isModifiedFromBaseline
        : deltaCm !== null && Math.abs(deltaCm) > 1e-4;

      // Classify as a proposed override / surfaced conflict ONLY when supported by actual evidence
      // (enabled applied WP-A4 op, genuine baseline divergence, or genuine SA rule conflict).
      // Automatically seeded baseline rules without modifications or conflicts are NOT proposal deltas.
      if (!hasActiveSegmentOp && !isModifiedFromBaseline && segConflictCount === 0) {
        continue;
      }

      proposedAllowanceComparisons.push({
        ruleId: `sa::${piece.pieceId}::${rule.segmentId}`,
        segmentId: rule.segmentId,
        edgeRole: rule.edgeRole,
        baselineAllowanceCm: matchedBaseline,
        proposedAllowanceCm: proposedCm,
        deltaCm,
        cornerJoinStyle: rule.joinStyle,
        conflictCount: segConflictCount
      });
    }

    const cornerOverrideCount = allowanceRulesProp?.vertexCornerOverrides
      ? Object.keys(allowanceRulesProp.vertexCornerOverrides).length
      : 0;
    const proposedNotchCount =
      eng?.proposedNotches.filter(n => n.origin === 'proposal-authored').length ?? 0;
    const proposedDrillCount =
      eng?.proposedDrillHoles.filter(d => d.origin === 'proposal-authored').length ?? 0;
    const internalLineCount = internalLinesByPiece.get(piece.pieceId) ?? 0;

    // Exclude automatically seeded baseline cutQuantityNote / onFoldDeclared unless modified or user-authored
    const hasActiveAnnotationOp = activeAnnotationPieces.has(piece.pieceId);
    const defaultCutQtyNote = artifactPiece ? getBaselineCutQuantityNote(artifactPiece) : null;
    const rawCutQtyNote = allowanceRulesProp?.cutQuantityNote ?? null;
    const isCutQtyModified =
      rawCutQtyNote !== null &&
      (hasActiveAnnotationOp || defaultCutQtyNote === null || rawCutQtyNote !== defaultCutQtyNote);

    const rawOnFold =
      typeof allowanceRulesProp?.onFoldDeclared === 'boolean'
        ? allowanceRulesProp.onFoldDeclared
        : null;
    const isOnFoldModified =
      rawOnFold !== null &&
      (hasActiveAnnotationOp || artifactPiece === null || rawOnFold !== artifactPiece.onFold);

    const proposedAnnotationSummary = {
      cutQuantityNote: isCutQtyModified ? rawCutQtyNote : null,
      onFoldDeclared: isOnFoldModified ? rawOnFold : null,
      fabricNote: allowanceRulesProp?.fabricNote ?? null,
      interfacingNote: allowanceRulesProp?.interfacingNote ?? null,
      productionNotes: allowanceRulesProp?.productionNotes ?? null,
      hasGrainlineOverride: Boolean(allowanceRulesProp?.grainlineOverride)
    };

    const hasAnnotationProposal = Boolean(
      proposedAnnotationSummary.cutQuantityNote ||
        proposedAnnotationSummary.onFoldDeclared !== null ||
        proposedAnnotationSummary.fabricNote ||
        proposedAnnotationSummary.interfacingNote ||
        proposedAnnotationSummary.productionNotes ||
        proposedAnnotationSummary.hasGrainlineOverride
    );

    const unresolvedNotes: string[] = [];
    if (!m05) {
      unresolvedNotes.push('Baseline M05 production package unavailable for this garment category.');
    }
    if (cutContourPotentiallyStale) {
      unresolvedNotes.push(
        'Original cut contour is potentially stale due to sew-contour proposal edits; replacement cut geometry must be generated by the Python M02e offset engine.'
      );
    }
    if (!artifactPieceById.has(piece.pieceId) && sourceArtifact) {
      unresolvedNotes.push('Piece absent from current Pattern Atelier render artifact.');
    }
    if (allEvaluationConflicts.length > 0 || proposedAllowanceComparisons.some(r => r.conflictCount > 0)) {
      const totalConflicts = Math.max(
        allEvaluationConflicts.length,
        proposedAllowanceComparisons.reduce((sum, r) => sum + r.conflictCount, 0)
      );
      unresolvedNotes.push(
        `${totalConflicts} advisory SA Rule Conflict${totalConflicts === 1 ? '' : 's'} detected (unverified; requires resolution before Python M02e offset generation).`
      );
    }

    const pieceHasAnyProposal =
      sewContourEdited ||
      proposedDefaultAllowanceCm !== null ||
      proposedAllowanceComparisons.some(r => {
        const srcRule = allowanceRulesProp?.segmentRuleOverrides[r.segmentId];
        const cmp = artifactPiece && srcRule ? classifyPieceAllowanceRuleBaseline(artifactPiece, srcRule) : null;
        return Boolean(activeSegOps?.has(r.segmentId)) || (cmp ? cmp.isModifiedFromBaseline : true);
      }) ||
      cornerOverrideCount > 0 ||
      proposedNotchCount > 0 ||
      proposedDrillCount > 0 ||
      internalLineCount > 0 ||
      hasAnnotationProposal;

    if (pieceHasAnyProposal) {
      hasAnyProposalChanges = true;
    }

    pieceDiffs.push({
      pieceId: piece.pieceId,
      pieceCode: piece.pieceCode,
      pieceName: piece.pieceName,
      sewContourEdited,
      cutContourPotentiallyStale,
      baselineDefaultAllowanceCm: baselineDefault,
      proposedDefaultAllowanceCm,
      baselineSeamAllowanceRoles: baselineRoles,
      proposedAllowanceComparisons,
      cornerOverrideCount,
      baselineNotchCount: piece.baselineNotchCount,
      proposedNotchCount,
      proposedDrillCount,
      internalLineCount,
      proposedAnnotationSummary,
      unresolvedNotes
    });
  }

  return {
    ...createWpBAdvisoryDisclosure(
      'UNVERIFIED_VISUAL_PROPOSAL',
      'Read-only WP-B3 manufacturing pre-flight comparison against C0-Legacy M05 baseline documentation. Zero cutting offsets synthesized in TypeScript; canonical DXF, BOM, and production sheets remain untouched (isProductionReady: false).'
    ),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    canonicalDxfUntouched: true,
    canonicalBomUntouched: true,
    canonicalProductionSheetsUntouched: true,
    baselineRevisionId: workspaceBundle.liveSnapshot?.revisionId ?? null,
    exportGatePermitted: Boolean(exportVal.isExportPermitted),
    exportGateRejectionCode: exportVal.isExportPermitted
      ? null
      : exportVal.rejectionCode ?? workspaceBundle.exportGate.rejectionCode ?? 'EXPORT_BLOCKED',
    exportGateBlockingReasons,
    hasAnyProposalChanges,
    staleCutPieceCount,
    pieceDiffs,
    notCalculatedDisclosures
  };
}
