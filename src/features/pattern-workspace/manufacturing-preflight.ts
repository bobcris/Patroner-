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
import type { WpAEngineeringState } from './contracts/wp-a-shared-contracts';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  type AllowanceRuleComparisonItem,
  type ManufacturingPreflightReport,
  type PieceManufacturingPreflightDiff
} from './contracts/wp-b-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import { normalizeCanonicalZero } from './proposal/proposal-serialization';

function roundCm(val: number, digits = 3): number {
  if (!Number.isFinite(val)) return 0;
  const f = Math.pow(10, digits);
  return normalizeCanonicalZero(Math.round(val * f) / f);
}

function normalizeRoleKey(role: string): string {
  return role.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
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
    const pieceProp = proposalState?.pieceProposals[piece.pieceId];
    const eng = wpAState?.pieceEngineering[piece.pieceId];
    const sewContourEdited = Boolean(pieceProp?.modifiedFromOriginal);
    const cutContourPotentiallyStale = Boolean(pieceProp?.cutContourPotentiallyStale);
    if (cutContourPotentiallyStale) staleCutPieceCount += 1;

    const baselineRoles =
      baselineRolesByPiece.get(piece.pieceId) ??
      baselineRolesByPiece.get(piece.pieceCode) ??
      [];
    const baselineDefault =
      piece.defaultAllowanceCm ??
      baselineDefaultByPiece.get(piece.pieceId) ??
      baselineDefaultByPiece.get(piece.pieceCode) ??
      null;

    const baselineByNormRole = new Map<string, number>();
    for (const r of baselineRoles) {
      const k = normalizeRoleKey(r.role);
      if (!baselineByNormRole.has(k)) {
        baselineByNormRole.set(k, r.allowanceCm);
      }
    }

    const allowanceRulesProp = eng?.allowanceRules ?? null;
    const proposedDefaultAllowanceCm =
      allowanceRulesProp && Number.isFinite(allowanceRulesProp.defaultAllowanceCm)
        ? roundCm(allowanceRulesProp.defaultAllowanceCm, 3)
        : null;

    const conflictsBySegment = new Map<string, number>();
    for (const c of eng?.allowanceEvaluation?.conflicts ?? []) {
      const segKey = c.targetRef ?? '__piece__';
      conflictsBySegment.set(segKey, (conflictsBySegment.get(segKey) ?? 0) + 1);
    }

    const proposedAllowanceComparisons: AllowanceRuleComparisonItem[] = [];
    const sortedRules = allowanceRulesProp?.segmentRuleOverrides
      ? Object.values(allowanceRulesProp.segmentRuleOverrides).sort((a, b) =>
          a.segmentId.localeCompare(b.segmentId)
        )
      : [];

    for (const rule of sortedRules) {
      const matchedBaseline =
        baselineByNormRole.get(normalizeRoleKey(rule.edgeRole)) ?? baselineDefault;
      const proposedCm = roundCm(rule.distanceCm, 3);
      const deltaCm =
        matchedBaseline !== null ? roundCm(proposedCm - matchedBaseline, 3) : null;

      proposedAllowanceComparisons.push({
        ruleId: `sa::${piece.pieceId}::${rule.segmentId}`,
        segmentId: rule.segmentId,
        edgeRole: rule.edgeRole,
        baselineAllowanceCm: matchedBaseline,
        proposedAllowanceCm: proposedCm,
        deltaCm,
        cornerJoinStyle: rule.joinStyle,
        conflictCount: conflictsBySegment.get(rule.segmentId) ?? 0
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

    const proposedAnnotationSummary = {
      cutQuantityNote: allowanceRulesProp?.cutQuantityNote ?? null,
      onFoldDeclared:
        typeof allowanceRulesProp?.onFoldDeclared === 'boolean'
          ? allowanceRulesProp.onFoldDeclared
          : null,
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
    if (proposedAllowanceComparisons.some(r => r.conflictCount > 0)) {
      unresolvedNotes.push('One or more declarative seam-allowance rules have advisory conflicts.');
    }

    const pieceHasAnyProposal =
      sewContourEdited ||
      proposedDefaultAllowanceCm !== null ||
      proposedAllowanceComparisons.length > 0 ||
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
