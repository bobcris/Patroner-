/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B1 — Advisory Grading Nest & Vector Inspector Pure Engine.
 *
 * Strictly read-only visualization & geometric displacement analysis over the
 * existing authorized Bodice `GradedPatternSet`.
 *
 * HARD RESTRICTIONS (D-B3, ADR-001):
 * - Runtime source of truth is `GRADING_SUPPORTED_GARMENT_CATEGORIES` (Bodice only).
 * - Skirt, Trouser, and Dress fail closed (`supported: false`, `p13Authorized: false`).
 * - Zero affine scaling, zero mutation of source `GradedPatternSet`, and zero
 *   silent propagation of base-size WP-A edits onto other graded sizes.
 */

import type { GarmentCategory, PatternPiece, StandardSize } from '../../types';
import { DEFAULT_SIZE_RANGE, type GradedPatternSet } from '../../engine/grading';
import { GRADING_SUPPORTED_GARMENT_CATEGORIES } from '../../engine/grading/pattern-grader';
import type {
  PatternArtifactBundle,
  RenderPoint2D
} from './contracts/pattern-render-artifact';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  WP_B_LEGACY_ADVISORY_TIER,
  type BaseProposalGradingDivergence,
  type GradeNestStackAnchor,
  type GradedNestAnalysisReport,
  type GradedNestCardinalVector,
  type GradedNestSizeMetrics,
  type GradedPieceSlot
} from './contracts/wp-b-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import { evaluateSegmentArcLengthCm } from './seam-correspondence';
import { normalizeCanonicalZero } from './proposal/proposal-serialization';

export const GRADE_NEST_ANCHOR_OPTIONS: readonly {
  readonly id: GradeNestStackAnchor;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    id: 'center-axis-waist',
    label: 'Center Axis / Waist',
    description: 'Aligns center-front/back axis and waist baseline across sizes'
  },
  {
    id: 'shoulder-neck-point',
    label: 'Shoulder / Neck Point',
    description: 'Pins upper center-neck / crown top anchor across sizes'
  },
  {
    id: 'armhole-pitch',
    label: 'Armhole / Cap Pitch',
    description: 'Aligns upper-outer armhole / sleeve-cap pitch landmark'
  },
  {
    id: 'centroid',
    label: 'Piece Centroid',
    description: 'Aligns bounding-box geometric center of each piece'
  },
  {
    id: 'bounding-box-origin',
    label: 'BBox Origin (0,0)',
    description: 'Aligns raw piece bounding-box minX / minY origin'
  }
];

export const DEFAULT_SLOT_BASE_OFFSETS_CM: Readonly<Record<GradedPieceSlot, RenderPoint2D>> = {
  'bodice-front': { x: 0, y: 0 },
  'bodice-back': { x: 46, y: 0 },
  sleeve: { x: 96, y: 0 }
};

interface PieceBoundsCm {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

interface LandmarkPointSpec {
  readonly id: string;
  readonly label: string;
  readonly point: RenderPoint2D;
}

function roundCm(val: number, digits = 4): number {
  if (!Number.isFinite(val)) return 0;
  const f = Math.pow(10, digits);
  return normalizeCanonicalZero(Math.round(val * f) / f);
}

/**
 * Extracts deterministic bounding box in cm from a PatternPiece without mutating it.
 */
function extractPieceBoundsCm(piece: PatternPiece): PieceBoundsCm {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const visitPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const contours = [piece.stitchingContour, piece.cuttingContour];
  for (const contour of contours) {
    const segs = (contour as unknown as { segments?: readonly Record<string, unknown>[] })?.segments;
    if (!Array.isArray(segs)) continue;
    for (const seg of segs) {
      for (const key of ['start', 'end', 'cp1', 'cp2', 'p0', 'p1', 'p2', 'p3']) {
        const pt = seg[key] as { x?: number; y?: number } | undefined;
        if (pt && typeof pt.x === 'number' && typeof pt.y === 'number') {
          visitPoint(pt.x, pt.y);
        }
      }
    }
  }

  if (Number.isFinite(minX) && Number.isFinite(maxX)) {
    return {
      minX: roundCm(minX),
      minY: roundCm(minY),
      maxX: roundCm(maxX),
      maxY: roundCm(maxY)
    };
  }

  const w = Number.isFinite(piece.boundingBox?.widthCm) ? piece.boundingBox.widthCm : 25;
  const h = Number.isFinite(piece.boundingBox?.heightCm) ? piece.boundingBox.heightCm : 45;
  return { minX: 0, minY: 0, maxX: roundCm(w), maxY: roundCm(h) };
}

/**
 * Extracts deterministic anatomical/cardinal landmarks from a piece's geometry bounds.
 */
function extractCardinalLandmarks(
  piece: PatternPiece,
  slot: GradedPieceSlot
): readonly LandmarkPointSpec[] {
  const b = extractPieceBoundsCm(piece);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const midX = b.minX + w * 0.5;
  const midY = b.minY + h * 0.5;

  if (slot === 'sleeve') {
    return [
      { id: 'crown-top', label: 'Cap Crown', point: { x: roundCm(midX), y: roundCm(b.minY) } },
      { id: 'bicep-front', label: 'Front Bicep', point: { x: roundCm(b.minX), y: roundCm(b.minY + h * 0.28) } },
      { id: 'bicep-back', label: 'Back Bicep', point: { x: roundCm(b.maxX), y: roundCm(b.minY + h * 0.28) } },
      { id: 'wrist-front', label: 'Front Wrist', point: { x: roundCm(b.minX + w * 0.15), y: roundCm(b.maxY) } },
      { id: 'wrist-back', label: 'Back Wrist', point: { x: roundCm(b.maxX - w * 0.15), y: roundCm(b.maxY) } }
    ];
  }

  // Bodice Front / Back (SVG Y-down local drafting coordinates: y=minY is shoulder/neck, y=maxY is waist)
  return [
    { id: 'neck-shoulder', label: 'Neck / Shoulder', point: { x: roundCm(b.minX + w * 0.25), y: roundCm(b.minY) } },
    { id: 'shoulder-tip', label: 'Shoulder Tip', point: { x: roundCm(b.maxX - w * 0.08), y: roundCm(b.minY + h * 0.08) } },
    { id: 'armhole-pitch', label: 'Armhole Pitch', point: { x: roundCm(b.maxX), y: roundCm(b.minY + h * 0.42) } },
    { id: 'side-waist', label: 'Side Waist', point: { x: roundCm(b.maxX - w * 0.05), y: roundCm(b.maxY) } },
    { id: 'center-waist', label: 'Center Waist', point: { x: roundCm(b.minX), y: roundCm(b.maxY) } },
    { id: 'piece-centroid', label: 'Centroid', point: { x: roundCm(midX), y: roundCm(midY) } }
  ];
}

/**
 * Resolves the local-space anchor point used to align sizes on the grading stack.
 */
export function resolveStackAnchorLocalCm(
  piece: PatternPiece,
  slot: GradedPieceSlot,
  anchor: GradeNestStackAnchor
): RenderPoint2D {
  const b = extractPieceBoundsCm(piece);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;

  switch (anchor) {
    case 'centroid':
      return { x: roundCm(b.minX + w * 0.5), y: roundCm(b.minY + h * 0.5) };
    case 'center-axis-waist':
      return slot === 'sleeve'
        ? { x: roundCm(b.minX + w * 0.5), y: roundCm(b.maxY) }
        : { x: roundCm(b.minX), y: roundCm(b.maxY) };
    case 'shoulder-neck-point':
      return slot === 'sleeve'
        ? { x: roundCm(b.minX + w * 0.5), y: roundCm(b.minY) }
        : { x: roundCm(b.minX + w * 0.25), y: roundCm(b.minY) };
    case 'armhole-pitch':
      return slot === 'sleeve'
        ? { x: roundCm(b.maxX), y: roundCm(b.minY + h * 0.28) }
        : { x: roundCm(b.maxX), y: roundCm(b.minY + h * 0.42) };
    case 'bounding-box-origin':
      return { x: roundCm(b.minX), y: roundCm(b.minY) };
  }
}

function findBodicePieceForSlot(
  bodicePieces: readonly PatternPiece[],
  sleevePiece: PatternPiece | undefined,
  slot: GradedPieceSlot
): PatternPiece | null {
  if (slot === 'sleeve') return sleevePiece ?? null;
  if (slot === 'bodice-front') {
    return (
      bodicePieces.find(
        p => p.pieceCode.includes('BOD-F') || p.id.toLowerCase().includes('front')
      ) ?? null
    );
  }
  return (
    bodicePieces.find(
      p => p.pieceCode.includes('BOD-B') || p.id.toLowerCase().includes('back')
    ) ?? null
  );
}

function computeBaseProposalDivergence(
  baseSize: string,
  sourceArtifact?: PatternArtifactBundle | null,
  proposalState?: PatternGeometryProposalState | null
): BaseProposalGradingDivergence {
  if (!sourceArtifact || !proposalState || !proposalState.hasEdits) {
    return {
      hasDivergence: false,
      baseSize,
      editedPieceIds: [],
      editedPieceCodes: [],
      perimeterDeltaByPieceCode: {},
      disclosureMessage:
        'No active WP-A sew-contour edits on base pattern. Displayed graded nest matches the C0-Legacy regenerated baseline.'
    };
  }

  const editedPieceIds: string[] = [];
  const editedPieceCodes: string[] = [];
  const perimeterDeltaByPieceCode: Record<string, number> = {};

  for (const piece of sourceArtifact.pieces) {
    const pieceProp = proposalState.pieceProposals[piece.pieceId];
    if (!pieceProp?.modifiedFromOriginal) continue;
    editedPieceIds.push(piece.pieceId);
    editedPieceCodes.push(piece.pieceCode);

    const origPeri = piece.sewSegments.reduce(
      (acc, seg) => acc + evaluateSegmentArcLengthCm(seg, sourceArtifact.coordinateFrame, piece.pieceId).lengthCm,
      0
    );
    const propPeri = pieceProp.sewSegments.reduce(
      (acc, seg) => acc + evaluateSegmentArcLengthCm(seg, sourceArtifact.coordinateFrame, piece.pieceId).lengthCm,
      0
    );
    perimeterDeltaByPieceCode[piece.pieceCode] = roundCm(propPeri - origPeri, 3);
  }

  if (editedPieceIds.length === 0) {
    return {
      hasDivergence: false,
      baseSize,
      editedPieceIds: [],
      editedPieceCodes: [],
      perimeterDeltaByPieceCode: {},
      disclosureMessage:
        'Active WP-A metadata proposals exist, but sew-contour geometry matches base graded geometry.'
    };
  }

  return {
    hasDivergence: true,
    baseSize,
    editedPieceIds,
    editedPieceCodes,
    perimeterDeltaByPieceCode,
    disclosureMessage: `Base-size (${baseSize}) WP-A sew-contour edits exist on ${editedPieceCodes.join(', ')}. Graded nest sizes remain regenerated from the unedited C0-Legacy baseline — WP-A edits are NOT silently propagated across sizes.`
  };
}

export interface AnalyzeGradedNestInput {
  readonly garmentCategory: GarmentCategory;
  readonly gradedPatternSet?: GradedPatternSet | null;
  readonly enabledSizes?: Readonly<Record<string, boolean>>;
  readonly stackAnchor?: GradeNestStackAnchor;
  readonly sourceArtifact?: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly compareToSize?: string | null;
}

/**
 * Pure deterministic WP-B1 grading nest analysis engine.
 * Fails closed for any category outside `GRADING_SUPPORTED_GARMENT_CATEGORIES` (Bodice only).
 */
export function analyzeGradedNest(input: AnalyzeGradedNestInput): GradedNestAnalysisReport {
  const stackAnchor: GradeNestStackAnchor = input.stackAnchor ?? 'center-axis-waist';
  const baseSize = input.gradedPatternSet?.baseSize ?? 'M';
  const divergence = computeBaseProposalDivergence(
    baseSize,
    input.sourceArtifact,
    input.proposalState
  );

  const isCategorySupported = (
    GRADING_SUPPORTED_GARMENT_CATEGORIES as readonly string[]
  ).includes(input.garmentCategory);

  if (!isCategorySupported || input.garmentCategory !== 'bodice') {
    const reason =
      input.garmentCategory === 'skirt'
        ? 'Multi-size skirt grading (P1-3) is NOT AUTHORIZED under current governance posture. Advisory grading nest fails closed.'
        : `Garment category "${input.garmentCategory}" does not have an authorized grading engine (supported: ${GRADING_SUPPORTED_GARMENT_CATEGORIES.join(', ')}).`;

    return {
      ...createWpBAdvisoryDisclosure(
        WP_B_LEGACY_ADVISORY_TIER,
        `${reason} Python M02d remains blocked on Gate Auth-2.`
      ),
      schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
      supported: false,
      category: input.garmentCategory,
      unsupportedReason: reason,
      p13Authorized: false,
      availableSizes: [],
      visibleSizes: [],
      stackAnchor,
      sizeMetrics: [],
      cardinalVectors: [],
      baseProposalDivergence: divergence
    };
  }

  const gradedSet = input.gradedPatternSet;
  if (!gradedSet || Object.keys(gradedSet.sizeResults ?? {}).length === 0) {
    return {
      ...createWpBAdvisoryDisclosure(
        WP_B_LEGACY_ADVISORY_TIER,
        'Bodice graded pattern set is unavailable in the current workspace bundle.'
      ),
      schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
      supported: false,
      category: 'bodice',
      unsupportedReason: 'Graded pattern set data is unavailable or empty.',
      p13Authorized: false,
      availableSizes: [],
      visibleSizes: [],
      stackAnchor,
      sizeMetrics: [],
      cardinalVectors: [],
      baseProposalDivergence: divergence
    };
  }

  const availableSizes = DEFAULT_SIZE_RANGE.filter(sz => Boolean(gradedSet.sizeResults[sz]));
  const visibleSizes = availableSizes.filter(sz =>
    input.enabledSizes ? Boolean(input.enabledSizes[sz]) : true
  );

  const baseSizeResult = gradedSet.sizeResults[baseSize] ?? gradedSet.sizeResults[availableSizes[0]];
  const slots: readonly GradedPieceSlot[] = ['bodice-front', 'bodice-back', 'sleeve'];

  // Reference anchor local coordinates on base size per slot
  const baseAnchorLocalBySlot: Record<GradedPieceSlot, RenderPoint2D> = {
    'bodice-front': { x: 0, y: 0 },
    'bodice-back': { x: 0, y: 0 },
    sleeve: { x: 0, y: 0 }
  };

  for (const slot of slots) {
    const basePiece = baseSizeResult
      ? findBodicePieceForSlot(baseSizeResult.bodicePieces, baseSizeResult.sleevePiece, slot)
      : null;
    if (basePiece) {
      baseAnchorLocalBySlot[slot] = resolveStackAnchorLocalCm(basePiece, slot, stackAnchor);
    }
  }

  const unavailableDataNotes: string[] = [];
  const sizeMetrics: GradedNestSizeMetrics[] = [];
  const landmarksBySizeAndSlot = new Map<string, Record<GradedPieceSlot, readonly LandmarkPointSpec[]>>();

  for (const sz of availableSizes) {
    const szRes = gradedSet.sizeResults[sz];
    if (!szRes) continue;

    const anchorShiftBySlot: Record<GradedPieceSlot, RenderPoint2D> = {
      'bodice-front': { x: 0, y: 0 },
      'bodice-back': { x: 0, y: 0 },
      sleeve: { x: 0, y: 0 }
    };
    const piecePathsBySlot: Record<
      GradedPieceSlot,
      GradedNestSizeMetrics['piecePathsBySlot'][GradedPieceSlot]
    > = {
      'bodice-front': null,
      'bodice-back': null,
      sleeve: null
    };
    const slotLandmarks: Record<GradedPieceSlot, readonly LandmarkPointSpec[]> = {
      'bodice-front': [],
      'bodice-back': [],
      sleeve: []
    };

    for (const slot of slots) {
      const piece = findBodicePieceForSlot(szRes.bodicePieces, szRes.sleevePiece, slot);
      if (!piece) {
        unavailableDataNotes.push(`Size ${sz}: missing ${slot} piece in source graded set.`);
        continue;
      }
      const localAnchor = resolveStackAnchorLocalCm(piece, slot, stackAnchor);
      const baseAnchor = baseAnchorLocalBySlot[slot];
      const baseOffset = DEFAULT_SLOT_BASE_OFFSETS_CM[slot];
      const shiftX = roundCm(baseOffset.x + (baseAnchor.x - localAnchor.x));
      const shiftY = roundCm(baseOffset.y + (baseAnchor.y - localAnchor.y));
      anchorShiftBySlot[slot] = { x: shiftX, y: shiftY };

      const boundsCm = extractPieceBoundsCm(piece);
      piecePathsBySlot[slot] = {
        pieceId: piece.id,
        pieceCode: piece.pieceCode,
        cutPathData: piece.cutPathData ?? '',
        sewPathData: piece.sewPathData ?? null,
        boundsCm
      };
      slotLandmarks[slot] = extractCardinalLandmarks(piece, slot);
    }

    landmarksBySizeAndSlot.set(sz, slotLandmarks);

    const ease = szRes.assemblyResult?.ease;
    const armholeTotal =
      ease && Number.isFinite(ease.totalBodiceArmholeLengthCm)
        ? roundCm(ease.totalBodiceArmholeLengthCm, 3)
        : null;
    const capTotal =
      ease && Number.isFinite(ease.totalSleeveCapLengthCm)
        ? roundCm(ease.totalSleeveCapLengthCm, 3)
        : null;
    const capEaseCm =
      ease && Number.isFinite(ease.totalEaseCm) ? roundCm(ease.totalEaseCm, 3) : null;
    const capEasePct =
      armholeTotal !== null && armholeTotal > 0 && capEaseCm !== null
        ? roundCm((capEaseCm / armholeTotal) * 100, 2)
        : null;

    if (!ease) {
      unavailableDataNotes.push(`Size ${sz}: assembly ease metrics unavailable in source graded set.`);
    }

    const totalArea = szRes.pieceMetrics.reduce(
      (sum, m) => sum + (Number.isFinite(m.areaCm2) ? m.areaCm2 : 0),
      0
    );

    sizeMetrics.push({
      size: sz,
      isBaseSize: sz === baseSize,
      isValid: Boolean(szRes.isValid),
      bustCm: roundCm(szRes.measurements.bust ?? 0, 2),
      waistCm: roundCm(szRes.measurements.waist ?? 0, 2),
      hipCm: roundCm(szRes.measurements.lowHip ?? 0, 2),
      bodiceArmholeTotalCm: armholeTotal,
      sleeveCapTotalCm: capTotal,
      capEaseCm,
      capEasePct,
      totalPieceAreaCm2: roundCm(totalArea, 2),
      anchorShiftBySlot,
      piecePathsBySlot
    });
  }

  // Compute cardinal grade vectors from baseSize to target comparison size (default: largest visible non-base size, else smallest)
  const visibleNonBase = visibleSizes.filter(s => s !== baseSize);
  const targetSize =
    input.compareToSize &&
    availableSizes.includes(input.compareToSize as StandardSize) &&
    input.compareToSize !== baseSize
      ? (input.compareToSize as StandardSize)
      : visibleNonBase.length > 0
        ? visibleNonBase[visibleNonBase.length - 1]
        : availableSizes.find(s => s !== baseSize) ?? null;

  const cardinalVectors: GradedNestCardinalVector[] = [];
  if (targetSize) {
    const baseMetrics = sizeMetrics.find(m => m.size === baseSize);
    const targetMetrics = sizeMetrics.find(m => m.size === targetSize);
    const baseSlotLms = landmarksBySizeAndSlot.get(baseSize);
    const targetSlotLms = landmarksBySizeAndSlot.get(targetSize);

    if (baseMetrics && targetMetrics && baseSlotLms && targetSlotLms) {
      for (const slot of slots) {
        const bLms = baseSlotLms[slot];
        const tLms = targetSlotLms[slot];
        const bShift = baseMetrics.anchorShiftBySlot[slot];
        const tShift = targetMetrics.anchorShiftBySlot[slot];
        const pieceCode = baseMetrics.piecePathsBySlot[slot]?.pieceCode ?? slot.toUpperCase();

        for (let i = 0; i < Math.min(bLms.length, tLms.length); i += 1) {
          const bl = bLms[i];
          const tl = tLms[i];
          const originStackedCm: RenderPoint2D = {
            x: roundCm(bl.point.x + bShift.x),
            y: roundCm(bl.point.y + bShift.y)
          };
          const targetStackedCm: RenderPoint2D = {
            x: roundCm(tl.point.x + tShift.x),
            y: roundCm(tl.point.y + tShift.y)
          };
          const dxCm = roundCm(targetStackedCm.x - originStackedCm.x);
          const dyCm = roundCm(targetStackedCm.y - originStackedCm.y);
          const magnitudeCm = roundCm(Math.hypot(dxCm, dyCm));

          cardinalVectors.push({
            vectorId: `${slot}::${bl.id}::${baseSize}->${targetSize}`,
            pieceSlot: slot,
            pieceCode,
            landmarkId: bl.id,
            landmarkLabel: bl.label,
            fromSize: baseSize,
            toSize: targetSize,
            originStackedCm,
            targetStackedCm,
            dxCm,
            dyCm,
            magnitudeCm
          });
        }
      }
    }
  }

  return {
    ...createWpBAdvisoryDisclosure(
      WP_B_LEGACY_ADVISORY_TIER,
      'Advisory visualization over existing C0-Legacy Bodice regenerated graded pattern set (XS–XXL). Not authoritative Python M02d grading; P1-3 Skirt grading remains NOT AUTHORIZED.'
    ),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    supported: true,
    category: 'bodice',
    p13Authorized: false,
    baseSize,
    availableSizes,
    visibleSizes,
    stackAnchor,
    slotBaseOffsetsCm: DEFAULT_SLOT_BASE_OFFSETS_CM,
    sizeMetrics,
    cardinalVectors,
    baseProposalDivergence: divergence,
    unavailableDataNotes
  };
}
