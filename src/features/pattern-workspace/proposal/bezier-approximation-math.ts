/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C5 (D-C3) — Extracted Pure Bézier Approximation & Float64 Contour Math Module.
 *
 * Behavior-preserving extraction from `geometry-edit-proposal.ts`.
 * Contains unrounded float64 vector, cubic Bézier evaluation/quadrature,
 * exact analytical + golden-section cubic-to-chord deviation (R1),
 * bidirectional Hausdorff deviation, and closed-form least-squares merged cubic fitting (R2).
 */

import type { RenderCurveSegment, RenderPoint2D } from '../contracts/pattern-render-artifact';
import {
  evaluateCubicBezierUnrounded,
  isFiniteRenderPoint
} from '../entity-hit-test';
import { ZERO_LENGTH_EPSILON_CM } from '../precision-measurement';

export interface CubicToLineDeviationResult {
  readonly maxDeviationCm: number;
  readonly worstParameterT: number;
  readonly worstCurvePointCm: RenderPoint2D;
  readonly closestLinePointCm: RenderPoint2D;
  readonly method: 'analytical-extrema-with-segment-overshoot-refinement';
}

export function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

export function pointDistanceCm(a: RenderPoint2D, b: RenderPoint2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerpPoint(a: RenderPoint2D, b: RenderPoint2D, t: number): RenderPoint2D {
  return {
    x: normalizeZero(a.x + (b.x - a.x) * t),
    y: normalizeZero(a.y + (b.y - a.y) * t)
  };
}

export function clonePoint(pt: RenderPoint2D): RenderPoint2D {
  return { x: normalizeZero(pt.x), y: normalizeZero(pt.y) };
}

export function cloneSegment(seg: RenderCurveSegment): RenderCurveSegment {
  if (seg.kind === 'cubic-bezier') {
    const p1 = seg.p1 ? clonePoint(seg.p1) : lerpPoint(seg.p0, seg.p3, 1 / 3);
    const p2 = seg.p2 ? clonePoint(seg.p2) : lerpPoint(seg.p0, seg.p3, 2 / 3);
    return {
      ...seg,
      p0: clonePoint(seg.p0),
      p1,
      p2,
      p3: clonePoint(seg.p3)
    };
  }
  return {
    id: seg.id,
    kind: 'line',
    ...(seg.seamId !== undefined ? { seamId: seg.seamId } : {}),
    role: seg.role,
    p0: clonePoint(seg.p0),
    p3: clonePoint(seg.p3),
    ...(seg.isFold !== undefined ? { isFold: seg.isFold } : {})
  };
}

export function isSegmentFinite(seg: RenderCurveSegment): boolean {
  if (!isFiniteRenderPoint(seg.p0) || !isFiniteRenderPoint(seg.p3)) {
    return false;
  }
  if (seg.kind === 'cubic-bezier') {
    if (!seg.p1 || !seg.p2) return false;
    return isFiniteRenderPoint(seg.p1) && isFiniteRenderPoint(seg.p2);
  }
  return true;
}

export function getCubicControlPoints(seg: RenderCurveSegment): {
  p0: RenderPoint2D;
  p1: RenderPoint2D;
  p2: RenderPoint2D;
  p3: RenderPoint2D;
} {
  if (seg.kind === 'cubic-bezier' && seg.p1 && seg.p2) {
    return { p0: seg.p0, p1: seg.p1, p2: seg.p2, p3: seg.p3 };
  }
  return {
    p0: seg.p0,
    p1: lerpPoint(seg.p0, seg.p3, 1 / 3),
    p2: lerpPoint(seg.p0, seg.p3, 2 / 3),
    p3: seg.p3
  };
}

export function evaluateSegmentAtT(seg: RenderCurveSegment, t: number): RenderPoint2D {
  if (seg.kind === 'cubic-bezier' && seg.p1 && seg.p2) {
    return evaluateCubicBezierUnrounded(seg.p0, seg.p1, seg.p2, seg.p3, t);
  }
  return lerpPoint(seg.p0, seg.p3, t);
}

export function evaluateCubicDerivative(
  p0: RenderPoint2D,
  p1: RenderPoint2D,
  p2: RenderPoint2D,
  p3: RenderPoint2D,
  t: number
): RenderPoint2D {
  const mt = 1 - t;
  return {
    x: 3 * mt * mt * (p1.x - p0.x) + 6 * mt * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * mt * mt * (p1.y - p0.y) + 6 * mt * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y)
  };
}

export function closestPointOnFiniteLine(
  pt: RenderPoint2D,
  a: RenderPoint2D,
  b: RenderPoint2D
): { point: RenderPoint2D; u: number; distanceCm: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= ZERO_LENGTH_EPSILON_CM * ZERO_LENGTH_EPSILON_CM) {
    return { point: clonePoint(a), u: 0, distanceCm: pointDistanceCm(pt, a) };
  }
  const rawU = ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq;
  const u = Math.max(0, Math.min(1, rawU));
  const closest = { x: normalizeZero(a.x + vx * u), y: normalizeZero(a.y + vy * u) };
  return { point: closest, u, distanceCm: pointDistanceCm(pt, closest) };
}

export function solveQuadraticRealRootsInUnitInterval(a: number, b: number, c: number): number[] {
  const roots: number[] = [];
  if (Math.abs(a) <= 1e-14) {
    if (Math.abs(b) > 1e-14) {
      const r = -c / b;
      if (r > 0 && r < 1) roots.push(r);
    }
    return roots;
  }
  const disc = b * b - 4 * a * c;
  if (disc < -1e-14) return roots;
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const r1 = (-b - sqrtD) / (2 * a);
  const r2 = (-b + sqrtD) / (2 * a);
  if (r1 > 0 && r1 < 1) roots.push(r1);
  if (r2 > 0 && r2 < 1 && Math.abs(r2 - r1) > 1e-12) roots.push(r2);
  return roots;
}

// Deterministic 5-point Gauss-Legendre quadrature nodes/weights on [-1, 1]
const GL5_NODES = [
  -0.906179845938664,
  -0.5384693101056831,
  0,
  0.5384693101056831,
  0.906179845938664
] as const;
const GL5_WEIGHTS = [
  0.2369268850561891,
  0.4786286704993665,
  0.5688888888888889,
  0.4786286704993665,
  0.2369268850561891
] as const;

export function computeSegmentLengthCm(seg: RenderCurveSegment): number {
  if (!isSegmentFinite(seg)) return Number.NaN;
  if (seg.kind === 'cubic-bezier' && seg.p1 && seg.p2) {
    // 4-subinterval x 5-point Gauss-Legendre composite quadrature on [0, 1]
    const subintervals = 4;
    let total = 0;
    for (let s = 0; s < subintervals; s += 1) {
      const a = s / subintervals;
      const b = (s + 1) / subintervals;
      const half = 0.5 * (b - a);
      const mid = 0.5 * (a + b);
      let subSum = 0;
      for (let k = 0; k < GL5_NODES.length; k += 1) {
        const t = mid + half * GL5_NODES[k];
        const deriv = evaluateCubicDerivative(seg.p0, seg.p1, seg.p2, seg.p3, t);
        subSum += GL5_WEIGHTS[k] * Math.hypot(deriv.x, deriv.y);
      }
      total += half * subSum;
    }
    return Number.isFinite(total) ? total : pointDistanceCm(seg.p0, seg.p3);
  }
  return pointDistanceCm(seg.p0, seg.p3);
}

/**
 * Deterministic maximum Euclidean deviation between a cubic Bézier segment and its chord.
 *
 * Combines:
 * 1. Exact analytical interior extrema of perpendicular distance d_perp(t) = (B(t)-p0)·N
 *    via quadratic roots of d_perp'(t) = 0.
 * 2. Exact analytical interior extrema of tangential projection (B(t)-p0)·T
 *    via quadratic roots of B'(t)·T = 0 (captures chord-endpoint overshoot extrema).
 * 3. Deterministic 256-sample dense sweep + 32-step golden-section refinement around
 *    the maximum distance bracket.
 */
export function computeCubicToChordMaxDeviation(
  seg: RenderCurveSegment
): CubicToLineDeviationResult {
  const { p0, p1, p2, p3 } = getCubicControlPoints(seg);
  const vx = p3.x - p0.x;
  const vy = p3.y - p0.y;
  const chordLen = Math.hypot(vx, vy);

  const candidates = new Set<number>([0, 1]);

  if (chordLen > ZERO_LENGTH_EPSILON_CM) {
    const tx = vx / chordLen;
    const ty = vy / chordLen;
    const nx = -ty;
    const ny = tx;

    // d'(t) = 3*(1-t)^2*(p1-p0) + 6*(1-t)*t*(p2-p1) + 3*t^2*(p3-p2)
    // Expand B'(t) = A*t^2 + B*t + C
    const ax = 3 * (-p0.x + 3 * p1.x - 3 * p2.x + p3.x);
    const ay = 3 * (-p0.y + 3 * p1.y - 3 * p2.y + p3.y);
    const bx = 6 * (p0.x - 2 * p1.x + p2.x);
    const by = 6 * (p0.y - 2 * p1.y + p2.y);
    const cx = 3 * (p1.x - p0.x);
    const cy = 3 * (p1.y - p0.y);

    // Analytical perpendicular extrema: B'(t) · N = 0
    for (const r of solveQuadraticRealRootsInUnitInterval(
      ax * nx + ay * ny,
      bx * nx + by * ny,
      cx * nx + cy * ny
    )) {
      candidates.add(r);
    }

    // Analytical tangential overshoot extrema: B'(t) · T = 0
    for (const r of solveQuadraticRealRootsInUnitInterval(
      ax * tx + ay * ty,
      bx * tx + by * ty,
      cx * tx + cy * ty
    )) {
      candidates.add(r);
    }
  }

  // Dense deterministic grid (256 intervals)
  const samples = 256;
  for (let i = 1; i < samples; i += 1) {
    candidates.add(i / samples);
  }

  let bestT = 0;
  let bestDist = -1;
  let bestCurvePt = clonePoint(p0);
  let bestLinePt = clonePoint(p0);

  const evalAt = (t: number) => {
    const pt = evaluateCubicBezierUnrounded(p0, p1, p2, p3, t);
    const closest = closestPointOnFiniteLine(pt, p0, p3);
    if (closest.distanceCm > bestDist) {
      bestDist = closest.distanceCm;
      bestT = t;
      bestCurvePt = pt;
      bestLinePt = closest.point;
    }
    return closest.distanceCm;
  };

  for (const t of candidates) {
    evalAt(t);
  }

  // Golden-section maximization refinement around bestT
  const halfStep = 1 / samples;
  let lo = Math.max(0, bestT - halfStep);
  let hi = Math.min(1, bestT + halfStep);
  const invPhi = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - invPhi * (hi - lo);
  let x2 = lo + invPhi * (hi - lo);
  let f1 = evalAt(x1);
  let f2 = evalAt(x2);

  for (let iter = 0; iter < 32; iter += 1) {
    if (f1 < f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + invPhi * (hi - lo);
      f2 = evalAt(x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - invPhi * (hi - lo);
      f1 = evalAt(x1);
    }
  }

  return {
    maxDeviationCm: normalizeZero(Math.max(0, bestDist)),
    worstParameterT: bestT,
    worstCurvePointCm: bestCurvePt,
    closestLinePointCm: bestLinePt,
    method: 'analytical-extrema-with-segment-overshoot-refinement'
  };
}

/**
 * Deterministic bidirectional Hausdorff deviation between two source segments (A, B)
 * and a proposed merged segment M.
 */
export function measureMergedSegmentDeviation(
  segA: RenderCurveSegment,
  segB: RenderCurveSegment,
  merged: RenderCurveSegment
): {
  maxDeviationCm: number;
  worstSourcePointCm: RenderPoint2D;
  closestMergedPointCm: RenderPoint2D;
} {
  const sampleCount = 64;
  const mergedPoints: RenderPoint2D[] = [];
  for (let i = 0; i <= sampleCount * 2; i += 1) {
    mergedPoints.push(evaluateSegmentAtT(merged, i / (sampleCount * 2)));
  }

  const sourcePoints: RenderPoint2D[] = [];
  for (let i = 0; i <= sampleCount; i += 1) {
    sourcePoints.push(evaluateSegmentAtT(segA, i / sampleCount));
  }
  for (let i = 1; i <= sampleCount; i += 1) {
    sourcePoints.push(evaluateSegmentAtT(segB, i / sampleCount));
  }

  const minDistanceToPolyline = (
    pt: RenderPoint2D,
    poly: readonly RenderPoint2D[]
  ): { dist: number; closest: RenderPoint2D } => {
    let bestD = Number.POSITIVE_INFINITY;
    let bestC = poly[0];
    for (let i = 0; i < poly.length - 1; i += 1) {
      const res = closestPointOnFiniteLine(pt, poly[i], poly[i + 1]);
      if (res.distanceCm < bestD) {
        bestD = res.distanceCm;
        bestC = res.point;
      }
    }
    return { dist: bestD, closest: bestC };
  };

  let maxDev = 0;
  let worstSrc = segA.p3;
  let closestM = merged.p0;

  // Forward: max_{p in A U B} dist(p, M)
  for (const sp of sourcePoints) {
    const res = minDistanceToPolyline(sp, mergedPoints);
    if (res.dist > maxDev) {
      maxDev = res.dist;
      worstSrc = sp;
      closestM = res.closest;
    }
  }

  // Backward: max_{q in M} dist(q, A U B)
  for (const mp of mergedPoints) {
    const res = minDistanceToPolyline(mp, sourcePoints);
    if (res.dist > maxDev) {
      maxDev = res.dist;
      worstSrc = res.closest;
      closestM = mp;
    }
  }

  return {
    maxDeviationCm: normalizeZero(maxDev),
    worstSourcePointCm: worstSrc,
    closestMergedPointCm: closestM
  };
}

/**
 * Closed-form least-squares cubic Bézier fit through sampled points of (segA, segB)
 * with fixed endpoints (segA.p0, segB.p3).
 */
export function fitLeastSquaresMergedCubic(
  segA: RenderCurveSegment,
  segB: RenderCurveSegment,
  mergedId: string,
  splitWeight: number
): RenderCurveSegment {
  const p0 = clonePoint(segA.p0);
  const p3 = clonePoint(segB.p3);

  const samplesPerHalf = 24;
  const pts: RenderPoint2D[] = [];
  const ts: number[] = [];

  for (let i = 0; i <= samplesPerHalf; i += 1) {
    const u = i / samplesPerHalf;
    pts.push(evaluateSegmentAtT(segA, u));
    ts.push(u * splitWeight);
  }
  for (let i = 1; i <= samplesPerHalf; i += 1) {
    const u = i / samplesPerHalf;
    pts.push(evaluateSegmentAtT(segB, u));
    ts.push(splitWeight + u * (1 - splitWeight));
  }

  // Minimize sum || B1(t)*P1 + B2(t)*P2 - (Q_i - B0(t)*P0 - B3(t)*P3) ||^2
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let rhs1x = 0;
  let rhs1y = 0;
  let rhs2x = 0;
  let rhs2y = 0;

  for (let i = 0; i < pts.length; i += 1) {
    const t = ts[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;

    const rx = pts[i].x - b0 * p0.x - b3 * p3.x;
    const ry = pts[i].y - b0 * p0.y - b3 * p3.y;

    a11 += b1 * b1;
    a12 += b1 * b2;
    a22 += b2 * b2;
    rhs1x += b1 * rx;
    rhs1y += b1 * ry;
    rhs2x += b2 * rx;
    rhs2y += b2 * ry;
  }

  const det = a11 * a22 - a12 * a12;
  let p1 = lerpPoint(p0, p3, 1 / 3);
  let p2 = lerpPoint(p0, p3, 2 / 3);

  if (Math.abs(det) > 1e-14) {
    p1 = {
      x: normalizeZero((a22 * rhs1x - a12 * rhs2x) / det),
      y: normalizeZero((a22 * rhs1y - a12 * rhs2y) / det)
    };
    p2 = {
      x: normalizeZero((-a12 * rhs1x + a11 * rhs2x) / det),
      y: normalizeZero((-a12 * rhs1y + a11 * rhs2y) / det)
    };
  }

  return {
    id: mergedId,
    kind: 'cubic-bezier',
    ...(segA.seamId !== undefined && segA.seamId === segB.seamId ? { seamId: segA.seamId } : {}),
    role: segA.role,
    p0,
    p1,
    p2,
    p3,
    ...(segA.isFold && segB.isFold ? { isFold: true } : {})
  };
}
