/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C5 (D-C3) — Extracted Advisory Non-Certified Geometry Integrity Evaluator.
 *
 * Behavior-preserving extraction of R3 proposal integrity checks from
 * `geometry-edit-proposal.ts`. Uses type-only imports of proposal state shapes
 * and pure math helpers from `./bezier-approximation-math` so there is zero
 * runtime circular dependency.
 */

import type {
  PatternArtifactBundle,
  PatternPieceRenderModel,
  RenderCurveSegment,
  RenderPoint2D
} from '../contracts/pattern-render-artifact';
import type {
  PatternGeometryProposalState,
  ProposalIntegrityCheckId,
  ProposalIntegrityCheckItem,
  ProposalIntegrityCheckStatus,
  ProposalIntegrityReport
} from '../geometry-edit-proposal';
import {
  analyzeContourOrientation,
  CONTOUR_CLOSURE_EPSILON_CM,
  STATIONARY_DERIVATIVE_FLOOR,
  STATIONARY_RELATIVE_FACTOR,
  ZERO_LENGTH_EPSILON_CM
} from '../precision-measurement';
import {
  computeSegmentLengthCm,
  evaluateCubicDerivative,
  evaluateSegmentAtT,
  isSegmentFinite,
  pointDistanceCm
} from './bezier-approximation-math';

const INTEGRITY_PROPOSAL_AUTHORITY_TIER: 'UNVERIFIED_VISUAL_PROPOSAL' =
  'UNVERIFIED_VISUAL_PROPOSAL';
const INTEGRITY_MIN_ADVISORY_SEGMENT_LENGTH_CM = 0.1;
const INTEGRITY_MIN_VALID_SEGMENT_LENGTH_CM = 1e-6;
const INTEGRITY_ADVISORY_PAIRED_SEAM_DELTA_WARNING_CM = 0.3;
const INTEGRITY_ADVISORY_FOLDBACK_ANGLE_THRESHOLD_DEG = 2.0;
const INTEGRITY_UNVERIFIED_PROPOSAL_DISCLOSURE =
  'Unverified client-side visual geometry proposal (isCertified: false, isProductionReady: false). Advisory checks only; authoritative geometry, cutting offsets, and certification require the Python geometry engine.';

function getEffectiveSegmentsForIntegrity(
  proposalState: PatternGeometryProposalState,
  piece: PatternPieceRenderModel
): readonly RenderCurveSegment[] {
  const pieceProp = proposalState.pieceProposals[piece.pieceId];
  return pieceProp ? pieceProp.sewSegments : piece.sewSegments;
}

export function segmentsProperlyIntersect2D(
  a1: RenderPoint2D,
  a2: RenderPoint2D,
  b1: RenderPoint2D,
  b2: RenderPoint2D
): boolean {
  const cross = (o: RenderPoint2D, p: RenderPoint2D, q: RenderPoint2D) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  if (
    ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
    ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))
  ) {
    return true;
  }
  return false;
}

export function detectContourSelfIntersection(segments: readonly RenderCurveSegment[]): boolean {
  const edges: Array<{ segIdx: number; subIdx: number; a: RenderPoint2D; b: RenderPoint2D }> = [];
  const subPerCubic = 12;

  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const seg = segments[sIdx];
    if (!isSegmentFinite(seg)) continue;
    const steps = seg.kind === 'cubic-bezier' ? subPerCubic : 1;
    let prev = seg.p0;
    for (let k = 1; k <= steps; k += 1) {
      const next = k === steps ? seg.p3 : evaluateSegmentAtT(seg, k / steps);
      edges.push({ segIdx: sIdx, subIdx: k - 1, a: prev, b: next });
      prev = next;
    }
  }

  const n = edges.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      // Skip wrap-around adjacent edge pair (first and last)
      if (i === 0 && j === n - 1) continue;
      if (segmentsProperlyIntersect2D(edges[i].a, edges[i].b, edges[j].a, edges[j].b)) {
        return true;
      }
    }
  }
  return false;
}

export function checkStationaryCuspAndFoldback(segments: readonly RenderCurveSegment[]): {
  status: ProposalIntegrityCheckStatus;
  message: string;
  segmentId?: string;
} {
  // 1. Check cubic segments for zero-speed stationary cusps or near-stationary handle collapse
  let nearStationarySegId: string | undefined;

  for (const seg of segments) {
    if (seg.kind !== 'cubic-bezier' || !seg.p1 || !seg.p2) continue;
    const chord = pointDistanceCm(seg.p0, seg.p3);
    const scale = Math.max(
      chord,
      pointDistanceCm(seg.p0, seg.p1),
      pointDistanceCm(seg.p2, seg.p3),
      1e-6
    );
    const samples = 48;
    for (let k = 0; k <= samples; k += 1) {
      const t = k / samples;
      const d = evaluateCubicDerivative(seg.p0, seg.p1, seg.p2, seg.p3, t);
      const speed = Math.hypot(d.x, d.y);
      if (speed <= STATIONARY_DERIVATIVE_FLOOR || speed <= scale * STATIONARY_RELATIVE_FACTOR) {
        return {
          status: 'invalid-proposal',
          message: `Stationary zero-speed cusp detected on cubic segment "${seg.id}" near t=${t.toFixed(2)}.`,
          segmentId: seg.id
        };
      }
      if (speed < scale * 0.02 && !nearStationarySegId) {
        nearStationarySegId = seg.id;
      }
    }
  }

  // 2. Check shared junctions for sharp ~180° foldback reversal
  const n = segments.length;
  for (let i = 0; i < n; i += 1) {
    const incoming = segments[i];
    const outgoing = segments[(i + 1) % n];
    if (pointDistanceCm(incoming.p3, outgoing.p0) > CONTOUR_CLOSURE_EPSILON_CM) continue;

    // Incoming tangent pointing backward from junction, outgoing tangent pointing forward
    const inVec =
      incoming.kind === 'cubic-bezier' &&
      incoming.p2 &&
      pointDistanceCm(incoming.p3, incoming.p2) > ZERO_LENGTH_EPSILON_CM
        ? { x: incoming.p2.x - incoming.p3.x, y: incoming.p2.y - incoming.p3.y }
        : { x: incoming.p0.x - incoming.p3.x, y: incoming.p0.y - incoming.p3.y };
    const outVec =
      outgoing.kind === 'cubic-bezier' &&
      outgoing.p1 &&
      pointDistanceCm(outgoing.p0, outgoing.p1) > ZERO_LENGTH_EPSILON_CM
        ? { x: outgoing.p1.x - outgoing.p0.x, y: outgoing.p1.y - outgoing.p0.y }
        : { x: outgoing.p3.x - outgoing.p0.x, y: outgoing.p3.y - outgoing.p0.y };

    const lenIn = Math.hypot(inVec.x, inVec.y);
    const lenOut = Math.hypot(outVec.x, outVec.y);
    if (lenIn > ZERO_LENGTH_EPSILON_CM && lenOut > ZERO_LENGTH_EPSILON_CM) {
      const cosTheta = Math.max(
        -1,
        Math.min(1, (inVec.x * outVec.x + inVec.y * outVec.y) / (lenIn * lenOut))
      );
      const interiorAngleDeg = (Math.acos(cosTheta) * 180) / Math.PI;
      if (interiorAngleDeg < INTEGRITY_ADVISORY_FOLDBACK_ANGLE_THRESHOLD_DEG) {
        return {
          status: 'invalid-proposal',
          message: `Sharp foldback corner (${interiorAngleDeg.toFixed(2)}°) detected between "${incoming.id}" and "${outgoing.id}".`,
          segmentId: outgoing.id
        };
      }
    }
  }

  if (nearStationarySegId) {
    return {
      status: 'advisory-warning',
      message: `Near-stationary derivative speed detected on cubic segment "${nearStationarySegId}" (tight handle curvature).`,
      segmentId: nearStationarySegId
    };
  }

  return {
    status: 'pass',
    message: 'No stationary zero-speed cusps or sharp foldbacks detected.'
  };
}

export function computeSeamLengthForPiece(
  piece: PatternPieceRenderModel,
  seamSegmentIds: readonly string[],
  proposalState: PatternGeometryProposalState
): number | null {
  const pieceProp = proposalState.pieceProposals[piece.pieceId];
  const segments = pieceProp?.sewSegments ?? piece.sewSegments;
  const baseSet = new Set(seamSegmentIds);

  let matchedSegments: RenderCurveSegment[];
  if (pieceProp) {
    matchedSegments = segments.filter((seg) => {
      if (baseSet.has(seg.id)) return true;
      const lin = pieceProp.segmentLineage[seg.id];
      return lin ? lin.baseSegmentIds.some((id) => baseSet.has(id)) : false;
    });
  } else {
    matchedSegments = segments.filter((seg) => baseSet.has(seg.id));
  }

  if (matchedSegments.length === 0) return null;
  let total = 0;
  for (const seg of matchedSegments) {
    const len = computeSegmentLengthCm(seg);
    if (!Number.isFinite(len)) return null;
    total += len;
  }
  return total;
}

export function evaluateProposalIntegrity(
  proposalState: PatternGeometryProposalState,
  sourceArtifact: PatternArtifactBundle,
  focusPieceId?: string
): ProposalIntegrityReport {
  const checks: ProposalIntegrityCheckItem[] = [];

  // 10. Source reference reconciliation (checked first for clarity)
  if (proposalState.reconciliationStatus !== 'aligned') {
    checks.push({
      id: 'source-reference-reconciliation',
      label: 'Source Reference Reconciliation',
      status: 'invalid-proposal',
      message:
        proposalState.reconciliationReasons[0] ??
        `Proposal is stale (${proposalState.reconciliationStatus}). Discard or reset against the current artifact.`
    });
  } else {
    checks.push({
      id: 'source-reference-reconciliation',
      label: 'Source Reference Reconciliation',
      status: 'pass',
      message: proposalState.sourceIdentity.hasVerifiedSourceDigest
        ? 'Aligned with current source artifact revision and verified digest.'
        : 'Aligned with current source artifact revision and structural geometry fingerprint (source SHA-256 digest not present on artifact).'
    });
  }

  const targetPieces = sourceArtifact.pieces.filter((p) => {
    if (focusPieceId) return p.pieceId === focusPieceId;
    const prop = proposalState.pieceProposals[p.pieceId];
    return Boolean(prop?.modifiedFromOriginal);
  });

  const piecesToCheck = targetPieces.length > 0 ? targetPieces : sourceArtifact.pieces.slice(0, 1);

  if (piecesToCheck.length === 0) {
    const unassessedIds: Array<[ProposalIntegrityCheckId, string]> = [
      ['finite-coordinates', 'Finite Coordinates'],
      ['contour-closure', 'Contour Closure'],
      ['minimum-segment-length', 'Minimum Segment Length'],
      ['degenerate-collapsed-geometry', 'Degenerate / Collapsed Contour'],
      ['contour-orientation-signed-area', 'Contour Orientation & Signed Area'],
      ['self-intersection', 'Self-Intersection Check'],
      ['stationary-cusp-foldback', 'Stationary Cusp / Foldback'],
      ['paired-seam-length-delta', 'Paired Seam Length Delta'],
      ['approximation-deviation', 'Approximation Deviation']
    ];
    for (const [id, label] of unassessedIds) {
      checks.push({
        id,
        label,
        status: 'unassessed',
        message: 'No pattern piece geometry available to assess.'
      });
    }
  } else {
    // 1. Finite coordinates
    let nonFinitePiece: string | undefined;
    let nonFiniteSeg: string | undefined;
    for (const piece of piecesToCheck) {
      const segs = getEffectiveSegmentsForIntegrity(proposalState, piece);
      for (const seg of segs) {
        if (!isSegmentFinite(seg)) {
          nonFinitePiece = piece.pieceId;
          nonFiniteSeg = seg.id;
          break;
        }
      }
      if (nonFinitePiece) break;
    }
    checks.push({
      id: 'finite-coordinates',
      label: 'Finite Coordinates',
      status: nonFinitePiece ? 'invalid-proposal' : 'pass',
      message: nonFinitePiece
        ? `Non-finite coordinate detected in segment "${nonFiniteSeg}" on piece "${nonFinitePiece}".`
        : 'All evaluated sew-contour coordinates are finite float64 numbers.',
      pieceId: nonFinitePiece,
      segmentId: nonFiniteSeg
    });

    // 2. Contour closure
    let maxGap = 0;
    let gapPiece: string | undefined;
    for (const piece of piecesToCheck) {
      const segs = getEffectiveSegmentsForIntegrity(proposalState, piece);
      for (let i = 0; i < segs.length; i += 1) {
        const curr = segs[i];
        const next = segs[(i + 1) % segs.length];
        if (!isSegmentFinite(curr) || !isSegmentFinite(next)) continue;
        const gap = pointDistanceCm(curr.p3, next.p0);
        if (gap > maxGap) {
          maxGap = gap;
          gapPiece = piece.pieceId;
        }
      }
    }
    checks.push({
      id: 'contour-closure',
      label: 'Contour Closure',
      status: maxGap > CONTOUR_CLOSURE_EPSILON_CM ? 'invalid-proposal' : 'pass',
      message:
        maxGap > CONTOUR_CLOSURE_EPSILON_CM
          ? `Open sew contour gap of ${maxGap.toFixed(4)} cm exceeds closure tolerance (${CONTOUR_CLOSURE_EPSILON_CM} cm).`
          : `Sew contour is sequentially closed (max gap ${maxGap.toExponential(2)} cm).`,
      pieceId: gapPiece,
      metricValueCm: maxGap
    });

    // 3. Minimum segment length
    let minLen = Number.POSITIVE_INFINITY;
    let minLenPiece: string | undefined;
    let minLenSeg: string | undefined;
    for (const piece of piecesToCheck) {
      const segs = getEffectiveSegmentsForIntegrity(proposalState, piece);
      for (const seg of segs) {
        const len = computeSegmentLengthCm(seg);
        if (Number.isFinite(len) && len < minLen) {
          minLen = len;
          minLenPiece = piece.pieceId;
          minLenSeg = seg.id;
        }
      }
    }
    const minLenStatus: ProposalIntegrityCheckStatus = !Number.isFinite(minLen)
      ? 'unassessed'
      : minLen <= INTEGRITY_MIN_VALID_SEGMENT_LENGTH_CM
        ? 'invalid-proposal'
        : minLen < INTEGRITY_MIN_ADVISORY_SEGMENT_LENGTH_CM
          ? 'advisory-warning'
          : 'pass';
    checks.push({
      id: 'minimum-segment-length',
      label: 'Minimum Segment Length',
      status: minLenStatus,
      message:
        minLenStatus === 'unassessed'
          ? 'Segment lengths could not be evaluated.'
          : minLenStatus === 'invalid-proposal'
            ? `Zero/collapsed segment "${minLenSeg}" (${minLen.toExponential(2)} cm).`
            : minLenStatus === 'advisory-warning'
              ? `Very short sew segment "${minLenSeg}" (${minLen.toFixed(4)} cm < ${INTEGRITY_MIN_ADVISORY_SEGMENT_LENGTH_CM} cm).`
              : `Shortest sew segment is ${minLen.toFixed(3)} cm.`,
      pieceId: minLenPiece,
      segmentId: minLenSeg,
      metricValueCm: Number.isFinite(minLen) ? minLen : undefined
    });

    // 4, 5, 6. Orientation, collapsed area, self-intersection
    let collapsedCheck: ProposalIntegrityCheckItem = {
      id: 'degenerate-collapsed-geometry',
      label: 'Degenerate / Collapsed Contour',
      status: 'pass',
      message: 'Evaluated sew contour encloses non-collapsed area.'
    };
    let orientationCheck: ProposalIntegrityCheckItem = {
      id: 'contour-orientation-signed-area',
      label: 'Contour Orientation & Signed Area',
      status: 'pass',
      message: `Winding matches ${sourceArtifact.coordinateFrame.exteriorWinding} exterior contract.`
    };
    let selfIntCheck: ProposalIntegrityCheckItem = {
      id: 'self-intersection',
      label: 'Self-Intersection Check',
      status: 'pass',
      message: 'No sew-contour self-intersections detected by advisory polyline screen.'
    };

    for (const piece of piecesToCheck) {
      const segs = getEffectiveSegmentsForIntegrity(proposalState, piece);
      const orientation = analyzeContourOrientation(segs, sourceArtifact.coordinateFrame);

      if (
        orientation.status === 'collapsed-area' ||
        orientation.status === 'insufficient-geometry' ||
        orientation.status === 'non-finite-geometry'
      ) {
        collapsedCheck = {
          id: 'degenerate-collapsed-geometry',
          label: 'Degenerate / Collapsed Contour',
          status: 'invalid-proposal',
          message: orientation.reason ?? 'Collapsed or insufficient contour geometry.',
          pieceId: piece.pieceId
        };
      }

      if (
        orientation.status === 'self-intersecting-or-uncertain' ||
        detectContourSelfIntersection(segs)
      ) {
        selfIntCheck = {
          id: 'self-intersection',
          label: 'Self-Intersection Check',
          status: 'invalid-proposal',
          message: `Advisory self-intersection detected on sew contour of "${piece.pieceCode}".`,
          pieceId: piece.pieceId
        };
      }

      if (orientation.status === 'determined') {
        if (orientation.matchesMetadataExteriorWinding === false) {
          orientationCheck = {
            id: 'contour-orientation-signed-area',
            label: 'Contour Orientation & Signed Area',
            status: 'invalid-proposal',
            message: `Inverted contour winding on "${piece.pieceCode}": got ${orientation.algebraicWinding} (visual ${orientation.visualWinding}), expected ${sourceArtifact.coordinateFrame.exteriorWinding}.`,
            pieceId: piece.pieceId
          };
        }
      } else if (orientationCheck.status === 'pass') {
        orientationCheck = {
          id: 'contour-orientation-signed-area',
          label: 'Contour Orientation & Signed Area',
          status: 'unassessed',
          message: `Orientation indeterminate (${orientation.status}): ${orientation.reason ?? 'contour not simple/closed'}`,
          pieceId: piece.pieceId
        };
      }
    }

    checks.push(collapsedCheck, orientationCheck, selfIntCheck);

    // 7. Stationary cusp / foldback
    let cuspCheck: ProposalIntegrityCheckItem = {
      id: 'stationary-cusp-foldback',
      label: 'Stationary Cusp / Foldback',
      status: 'pass',
      message: 'No stationary zero-speed cusps or sharp foldbacks detected.'
    };
    for (const piece of piecesToCheck) {
      const segs = getEffectiveSegmentsForIntegrity(proposalState, piece);
      const res = checkStationaryCuspAndFoldback(segs);
      if (res.status === 'invalid-proposal') {
        cuspCheck = {
          id: 'stationary-cusp-foldback',
          label: 'Stationary Cusp / Foldback',
          status: 'invalid-proposal',
          message: res.message,
          pieceId: piece.pieceId,
          segmentId: res.segmentId
        };
        break;
      }
      if (res.status === 'advisory-warning' && cuspCheck.status === 'pass') {
        cuspCheck = {
          id: 'stationary-cusp-foldback',
          label: 'Stationary Cusp / Foldback',
          status: 'advisory-warning',
          message: res.message,
          pieceId: piece.pieceId,
          segmentId: res.segmentId
        };
      }
    }
    checks.push(cuspCheck);

    // 8. Paired seam-length delta
    let assessedPairs = 0;
    let maxSeamDeltaCm = 0;
    let worstSeamDesc = '';
    let worstSeamPieceId: string | undefined;

    const pieceById = new Map(sourceArtifact.pieces.map((p) => [p.pieceId, p]));
    for (const piece of piecesToCheck) {
      for (const seam of piece.seams) {
        if (!seam.pairedPieceId || !seam.pairedSeamName) continue;
        const pairedPiece = pieceById.get(seam.pairedPieceId);
        if (!pairedPiece) continue;
        const pairedSeam = pairedPiece.seams.find((s) => s.name === seam.pairedSeamName);
        if (!pairedSeam) continue;

        const lenA = computeSeamLengthForPiece(piece, seam.segmentIds, proposalState);
        const lenB = computeSeamLengthForPiece(pairedPiece, pairedSeam.segmentIds, proposalState);
        if (lenA === null || lenB === null) continue;

        assessedPairs += 1;
        const delta = Math.abs(lenA - lenB);
        if (delta >= maxSeamDeltaCm) {
          maxSeamDeltaCm = delta;
          worstSeamPieceId = piece.pieceId;
          worstSeamDesc = `${piece.pieceCode} "${seam.name}" (${lenA.toFixed(2)} cm) vs ${pairedPiece.pieceCode} "${pairedSeam.name}" (${lenB.toFixed(2)} cm): Δ ${delta.toFixed(2)} cm`;
        }
      }
    }

    if (assessedPairs === 0) {
      checks.push({
        id: 'paired-seam-length-delta',
        label: 'Paired Seam Length Delta',
        status: 'unassessed',
        message: 'No paired seam correspondence metadata available on evaluated piece(s).'
      });
    } else if (maxSeamDeltaCm > INTEGRITY_ADVISORY_PAIRED_SEAM_DELTA_WARNING_CM) {
      checks.push({
        id: 'paired-seam-length-delta',
        label: 'Paired Seam Length Delta',
        status: 'advisory-warning',
        message: `Advisory seam mismatch: ${worstSeamDesc} (> ${INTEGRITY_ADVISORY_PAIRED_SEAM_DELTA_WARNING_CM} cm).`,
        pieceId: worstSeamPieceId,
        metricValueCm: maxSeamDeltaCm
      });
    } else {
      checks.push({
        id: 'paired-seam-length-delta',
        label: 'Paired Seam Length Delta',
        status: 'pass',
        message: `Evaluated ${assessedPairs} paired seam(s); max delta ${maxSeamDeltaCm.toFixed(3)} cm.`,
        pieceId: worstSeamPieceId,
        metricValueCm: maxSeamDeltaCm
      });
    }

    // 9. Approximation deviation summary
    const allApproxRecords = piecesToCheck.flatMap(
      (p) => proposalState.pieceProposals[p.pieceId]?.approximationRecords ?? []
    );
    if (allApproxRecords.length === 0) {
      checks.push({
        id: 'approximation-deviation',
        label: 'Approximation Deviation',
        status: 'pass',
        message: 'No lossy approximations applied; all operations are exact.'
      });
    } else {
      let maxRecordedDev = 0;
      let anyExceeded = false;
      let worstApproxPiece: string | undefined;
      for (const rec of allApproxRecords) {
        if (rec.maxDeviationCm > maxRecordedDev) {
          maxRecordedDev = rec.maxDeviationCm;
          worstApproxPiece = rec.pieceId;
        }
        if (rec.maxDeviationCm > rec.toleranceCm) {
          anyExceeded = true;
        }
      }
      checks.push({
        id: 'approximation-deviation',
        label: 'Approximation Deviation',
        status: anyExceeded ? 'invalid-proposal' : 'advisory-warning',
        message: anyExceeded
          ? `Recorded approximate operation exceeds tolerance (${maxRecordedDev.toFixed(4)} cm).`
          : `${allApproxRecords.length} controlled approximation(s) applied (max recorded deviation ${maxRecordedDev.toFixed(4)} cm, within tolerance).`,
        pieceId: worstApproxPiece,
        metricValueCm: maxRecordedDev
      });
    }
  }

  let passCount = 0;
  let warningCount = 0;
  let invalidCount = 0;
  let unassessedCount = 0;

  for (const c of checks) {
    if (c.status === 'pass') passCount += 1;
    else if (c.status === 'advisory-warning') warningCount += 1;
    else if (c.status === 'invalid-proposal') invalidCount += 1;
    else unassessedCount += 1;
  }

  const overallStatus: ProposalIntegrityCheckStatus =
    invalidCount > 0
      ? 'invalid-proposal'
      : warningCount > 0
        ? 'advisory-warning'
        : passCount > 0
          ? 'pass'
          : 'unassessed';

  return {
    authorityTier: INTEGRITY_PROPOSAL_AUTHORITY_TIER,
    isCertified: false,
    isProductionReady: false,
    externalCadInteroperabilityVerified: false,
    advisoryNotice: INTEGRITY_UNVERIFIED_PROPOSAL_DISCLOSURE,
    overallStatus,
    passCount,
    warningCount,
    invalidCount,
    unassessedCount,
    checks
  };
}
