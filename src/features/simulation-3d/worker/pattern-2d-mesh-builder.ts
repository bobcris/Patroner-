/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure-TypeScript CLO3D-Grade 2D Pattern -> 3D Constrained Delaunay Triangulator,
 * Body-Conforming 3D Arrangement Wrapper & Segment/Free Sewing Spring Compiler.
 *
 * Converts any `Pattern2DDocument` (pieces with straight/Bezier edges + Segment & Free Sewing lines)
 * into a clean, watertight, equilateral-quality 3D triangle mesh with:
 * - Exact 2D flat rest lengths & 2D planar FEM rest geometry (100 cm = 1 m)
 * - Automatic shared-edge dihedral bending constraints across every interior edge
 * - Exact boundary vertex pairing for both full Segment Sewing and partial Free Sewing
 * - Smooth anatomical wrapping onto the scanned `AvatarBodyProfile` (zero boxy waist ears!)
 * - Optional CLO3D Exploded 3D Arrangement view with visible 3D sewing thread bridges
 *
 * Zero Three.js / DOM dependencies so this module runs identically in Web Workers and `node:test`.
 */

import type { BodyMeasurements } from '../../../types';
import type {
  AvatarBodyProfile,
  CompiledFeature3DAnchor,
  GarmentPanelDescriptor,
  ParticleDistanceMm
} from '../ports/simulation-ports';
import { sampleAvatarBodyProfile } from '../runtime/avatar-body-profile';
import { GARMENT_BONE, GARMENT_REGION } from './garment-topology-builder';
import { orderLoopVerticesByPCA } from './frontier-boundary-topology';
import {
  EDGE_FINISH_PRESETS,
  SEAM_TYPE_SPECS,
  computeEdgeArcLengthCm,
  evaluateEdgePointLocal,
  getPieceLocalBoundsCm,
  isPointInPolygon2D,
  samplePieceContourLocal,
  type Pattern2DDocument,
  type Pattern2DEdgeFinish,
  type Pattern2DPiece,
  type Pattern2DPoint,
  type Pattern2DSeamPress,
  type Pattern2DSeamType,
  type Pattern2DSewingLine
} from '../runtime/pattern-2d-cad-engine';
import {
  COUTURE_STITCH_STYLE_CATALOG,
  ZIPPER_STYLE_CATALOG
} from '../runtime/couture-craft-specs';

export interface Compiled2DTo3DSpring {
  readonly a: number;
  readonly b: number;
  restLength: number;
  readonly kind: 'warp' | 'weft' | 'shear' | 'bend-warp' | 'bend-weft' | 'seam';
  /** Optional local stiffness multiplier (e.g. >1 for elasticated cuff/waistband or reinforced hem) */
  stiffnessScale?: number;
  /** True for stay-taped seams and interfaced waistbands/cuffs requiring high-inextensibility hoop projection */
  isStayTape?: boolean;
}

export interface Compiled2DTo3DDihedral {
  readonly p1: number;
  readonly p2: number;
  readonly p3: number;
  readonly p4: number;
  readonly orientation: 'weft' | 'warp';
  /** Optional custom rest dihedral fold angle in radians (0 = flat 180°, >0 = creased/turned fold) */
  restAngleRad?: number;
  /** Optional local fold stiffness multiplier (e.g. >1 for folded hems or turned/piped seams) */
  stiffnessScale?: number;
}

export interface Compiled2DTo3DSewingPair {
  readonly a: number;
  readonly b: number;
  readonly initialGap: number;
  readonly sewingId: string;
  readonly gatherRatio: number;
  readonly seamType: Pattern2DSeamType;
  /** Seam tensile strength (0..100) */
  readonly strength: number;
  /** Seam type stiffness multiplier */
  readonly stiffnessMult: number;
  /** Target cross-seam fold angle in degrees */
  readonly foldAngleDeg: number;
  /** Cross-seam fold hold strength (0..100) */
  readonly foldStrength: number;
  /** Elastic gather ratio % (60..130) */
  readonly gatherRatioPct: number;
  /** True when CLO3D Stay Tape is enabled along this seam */
  readonly stayTape: boolean;
  /** Pressed seam allowance lighting/fold mode */
  readonly seamPress: Pattern2DSeamPress;
  /** Physical seam puckering intensity (0..100) */
  readonly puckering: number;
  /** Normalized position [0..1] along seam (used by zippers to unzip cleanly from top to openRatio) */
  readonly tAlongSeam?: number;
  /** Linked zipper open ratio 0 (zipped) .. 1 (fully unzipped) */
  readonly zipperOpenRatio?: number;
}

export interface CompiledBandHoop {
  readonly zone: 'waist' | 'neck' | 'hands' | 'feet';
  readonly vertexIndices: Int32Array<ArrayBuffer>;
  readonly targetPerimeterM: number;
  readonly stiffness: number;
  readonly contactGrip: number;
}

export interface Compiled2DTo3DMesh {
  readonly vertexCount: number;
  readonly positions: Float32Array<ArrayBuffer>;
  /** Exact 2D flat pattern rest coords (x, y, 0 in meters) used for true planar FEM & rest lengths */
  readonly planarRestPositions: Float32Array<ArrayBuffer>;
  /** Wrapped 3D rest positions on the avatar */
  readonly restPositions: Float32Array<ArrayBuffer>;
  /** Outward surface radial direction [ox, oz] per vertex */
  readonly restOutDirs: Float32Array<ArrayBuffer>;
  readonly uvs: Float32Array<ArrayBuffer>;
  readonly baseInvMass: Float32Array<ArrayBuffer>;
  readonly tetherTopVertex: Int32Array<ArrayBuffer>;
  /** Per-vertex Coulomb skin-contact friction multiplier (1.0 normal cloth, up to 2.35 on ribbed/elastic cuffs/waist/neck) */
  readonly vertexContactGrip: Float32Array<ArrayBuffer>;
  /** Per-vertex multi-layer garment clearance offset in meters (layerIndex * 0.012m) for clean L0/L1 stacking */
  readonly vertexLayerOffset: Float32Array<ArrayBuffer>;
  /** True topological garment layer index per vertex (0, 1, 2, ...) independent of local skin-clearance taper */
  readonly vertexLayerIndex: Uint8Array<ArrayBuffer>;
  /** Per-vertex grainline rotation angle in radians (0 = vertical warp, pi/4 = bias, pi/2 = crossgrain) */
  readonly vertexGrainRad: Float32Array<ArrayBuffer>;
  /** Anatomical garment region code (GARMENT_REGION.*) for side-masked capsule collision & limb tracking */
  readonly vertexRegion: Uint8Array<ArrayBuffer>;
  /** Primary & secondary skeleton bone anchor slot IDs (GARMENT_BONE.*) for 2-bone LBS alignment & walking follow-through */
  readonly vertexBoneA: Uint8Array<ArrayBuffer>;
  readonly vertexBoneB: Uint8Array<ArrayBuffer>;
  readonly vertexBoneWeightA: Float32Array<ArrayBuffer>;
  /** Per-vertex non-touching articulated safety leash radius in meters (0 = completely free gravity/wind drape!) */
  readonly vertexMaxDrift: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
  readonly seamEdges: Uint32Array<ArrayBuffer>;
  readonly sewingThreadEdges: Uint32Array<ArrayBuffer>;
  readonly springs: readonly Compiled2DTo3DSpring[];
  readonly dihedrals: readonly Compiled2DTo3DDihedral[];
  readonly sewingPairs: readonly Compiled2DTo3DSewingPair[];
  /** Closed-loop anatomical band hoops (waist, neck, wrist, ankle) verified strictly from live sewn topology */
  readonly bandHoops: readonly CompiledBandHoop[];
  /** Compiled 3D hardware anchors (zippers, buttons, snaps, belt loops) riding on cloth vertices */
  readonly featureAnchors: readonly CompiledFeature3DAnchor[];
  readonly panels: readonly GarmentPanelDescriptor[];
}

interface PieceBoundaryRecord {
  readonly globalVertexIndex: number;
  readonly edgeIndex: number;
  readonly t: number;
  readonly localX: number;
  readonly localY: number;
}

interface BowyerTriangle {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly ccx: number;
  readonly ccy: number;
  readonly ccrSq: number;
}

function makeBowyerTriangle(
  pts: readonly Pattern2DPoint[],
  a: number,
  b: number,
  c: number
): BowyerTriangle | null {
  const ax = pts[a].x;
  const ay = pts[a].y;
  const bx = pts[b].x;
  const by = pts[b].y;
  const cx = pts[c].x;
  const cy = pts[c].y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;

  const aSq = ax * ax + ay * ay;
  const bSq = bx * bx + by * by;
  const cSq = cx * cx + cy * cy;

  const ux = (aSq * (by - cy) + bSq * (cy - ay) + cSq * (ay - by)) / d;
  const uy = (aSq * (cx - bx) + bSq * (ax - cx) + cSq * (bx - ax)) / d;
  const dx = ax - ux;
  const dy = ay - uy;
  return { a, b, c, ccx: ux, ccy: uy, ccrSq: dx * dx + dy * dy };
}

/**
 * Pure Bowyer-Watson 2D Delaunay triangulation returning triangle index triples `[a, b, c, ...]`.
 * Filtered strictly to triangles whose centroids lie inside `contourPoly` with non-degenerate area.
 */
export function triangulatePolygonDelaunay2D(
  points: readonly Pattern2DPoint[],
  contourPoly: readonly Pattern2DPoint[]
): number[] {
  const n = points.length;
  if (n < 3) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const dx = Math.max(1, maxX - minX);
  const dy = Math.max(1, maxY - minY);
  const deltaMax = Math.max(dx, dy) * 20;
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  const allPts: Pattern2DPoint[] = [
    ...points,
    { x: midX - deltaMax, y: midY - deltaMax },
    { x: midX + deltaMax, y: midY - deltaMax },
    { x: midX, y: midY + deltaMax * 1.5 }
  ];
  const st0 = n;
  const st1 = n + 1;
  const st2 = n + 2;

  // Sweep-line Bowyer-Watson: sort vertices by X so triangles whose circumcircle right-edge
  // (ccx + ccr) lies strictly left of px are retired immediately to `completed`, cutting complexity
  // from O(N^2) to O(N^1.5) (~25x faster at 2mm–5mm high-density meshes) with identical Delaunay result.
  const sortedOrder = new Int32Array(n);
  for (let i = 0; i < n; i++) sortedOrder[i] = i;
  sortedOrder.sort((ia, ib) => {
    const dxSort = points[ia].x - points[ib].x;
    return dxSort !== 0 ? dxSort : points[ia].y - points[ib].y;
  });

  const superTri = makeBowyerTriangle(allPts, st0, st1, st2);
  if (!superTri) return [];
  let active: BowyerTriangle[] = [superTri];
  const completed: BowyerTriangle[] = [];
  const edgeMap = new Map<number, { readonly u: number; readonly v: number; count: number }>();

  for (let oi = 0; oi < n; oi++) {
    const pi = sortedOrder[oi];
    const px = allPts[pi].x;
    const py = allPts[pi].y;
    const bad: BowyerTriangle[] = [];
    const nextActive: BowyerTriangle[] = [];

    for (let t = 0; t < active.length; t++) {
      const tri = active[t];
      const ddx = px - tri.ccx;
      // Circumcircle entirely to the left of current sweep X: can never contain future points
      if (ddx > 0 && ddx * ddx > tri.ccrSq + 1e-7) {
        completed.push(tri);
        continue;
      }
      const ddy = py - tri.ccy;
      if (ddx * ddx + ddy * ddy <= tri.ccrSq + 1e-7) {
        bad.push(tri);
      } else {
        nextActive.push(tri);
      }
    }

    // Collect boundary edges of the polygonal hole (edges belonging to exactly 1 bad triangle)
    edgeMap.clear();
    const stride = n + 4;
    const addEdge = (u: number, v: number) => {
      const key = u < v ? u * stride + v : v * stride + u;
      const existing = edgeMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        edgeMap.set(key, { u, v, count: 1 });
      }
    };
    for (let i = 0; i < bad.length; i++) {
      const tri = bad[i];
      addEdge(tri.a, tri.b);
      addEdge(tri.b, tri.c);
      addEdge(tri.c, tri.a);
    }

    for (const edge of edgeMap.values()) {
      if (edge.count === 1) {
        const created = makeBowyerTriangle(allPts, edge.u, edge.v, pi);
        if (created) nextActive.push(created);
      }
    }
    active = nextActive;
  }

  for (let t = 0; t < active.length; t++) completed.push(active[t]);
  const triangles = completed;

  // Filter out super-triangle vertices & exterior/degenerate triangles
  const out: number[] = [];
  for (let t = 0; t < triangles.length; t++) {
    const tri = triangles[t];
    if (tri.a >= n || tri.b >= n || tri.c >= n) continue;
    const pA = points[tri.a];
    const pB = points[tri.b];
    const pC = points[tri.c];

    // Check triangle area (skip slivers/collinear)
    const cross = (pB.x - pA.x) * (pC.y - pA.y) - (pB.y - pA.y) * (pC.x - pA.x);
    if (Math.abs(cross) < 1e-4) continue;

    // Check centroid & edge midpoints inside contour polygon (prevents bridging concave necklines/armholes!)
    const cx = (pA.x + pB.x + pC.x) / 3;
    const cy = (pA.y + pB.y + pC.y) / 3;
    if (!isPointInPolygon2D(cx, cy, contourPoly)) continue;

    // Also reject triangles whose interior sample points near any long chord cut outside concave cutouts
    const mABx = (pA.x + pB.x) * 0.5;
    const mABy = (pA.y + pB.y) * 0.5;
    const mBCx = (pB.x + pC.x) * 0.5;
    const mBCy = (pB.y + pC.y) * 0.5;
    const mCAx = (pC.x + pA.x) * 0.5;
    const mCAy = (pC.y + pA.y) * 0.5;
    // Slight inward pull (5%) toward centroid so boundary edges always test cleanly inside
    const testIn = (mx: number, my: number) =>
      isPointInPolygon2D(mx * 0.92 + cx * 0.08, my * 0.92 + cy * 0.08, contourPoly);
    if (!testIn(mABx, mABy) || !testIn(mBCx, mBCy) || !testIn(mCAx, mCAy)) continue;

    // Consistent winding (positive cross in +Y down -> outward facing when mapped to 3D)
    if (cross > 0) {
      out.push(tri.a, tri.b, tri.c);
    } else {
      out.push(tri.a, tri.c, tri.b);
    }
  }
  return out;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const qx = ax + dx * t;
  const qy = ay + dy * t;
  return (px - qx) * (px - qx) + (py - qy) * (py - qy);
}

function resolveTargetSpacingCm(
  particleDistanceMm: ParticleDistanceMm,
  pieceCount: number,
  totalAreaCm2?: number
): number {
  // Smooth, monotonic isotropic resolution from 20mm down to ultra-fine 2mm couture meshes!
  // Exact anchor points preserve existing 20mm/12mm/8mm topologies while extending cleanly to 5mm, 3mm, and 2mm.
  const pd = Math.max(2, Math.min(20, Number.isFinite(particleDistanceMm) ? particleDistanceMm : 12));
  const panelScale = pieceCount >= 5 ? 1.12 : pieceCount >= 4 ? 1.08 : 1.0;

  const stops: ReadonlyArray<readonly [number, number]> = [
    [2, 0.56],
    [3, 0.76],
    [5, 1.08],
    [8, 1.62],
    [12, 2.15],
    [20, 3.05]
  ];
  let baseCm = 3.05;
  if (pd <= stops[0][0]) {
    baseCm = stops[0][1];
  } else if (pd >= stops[stops.length - 1][0]) {
    baseCm = stops[stops.length - 1][1];
  } else {
    for (let i = 0; i < stops.length - 1; i++) {
      const [pd0, h0] = stops[i];
      const [pd1, h1] = stops[i + 1];
      if (pd >= pd0 && pd <= pd1) {
        const t = (pd - pd0) / Math.max(1e-6, pd1 - pd0);
        baseCm = h0 + (h1 - h0) * t;
        break;
      }
    }
  }

  let spacingCm = baseCm * panelScale;
  // On compact garments or individual small pieces, let 2mm–4mm refine even closer to physical mm!
  if (pd <= 4 && typeof totalAreaCm2 === 'number' && totalAreaCm2 > 0 && totalAreaCm2 < 1800) {
    const compactTarget = Math.max(0.28, (pd / 10) * 1.45);
    spacingCm = Math.min(spacingCm, compactTarget);
  }
  // Global safety budget keeps full multi-piece garments responsive in real-time JS (<= ~15,500 verts / ~30k tris)
  if (typeof totalAreaCm2 === 'number' && totalAreaCm2 > 100) {
    const maxSafeVerts = pd <= 2.5 ? 15500 : pd <= 4 ? 12000 : 9500;
    const minSafeSpacingCm = Math.sqrt(totalAreaCm2 / (0.866 * maxSafeVerts));
    if (spacingCm < minSafeSpacingCm) {
      spacingCm = minSafeSpacingCm;
    }
  }
  return spacingCm;
}

/**
 * Constrained Laplacian / Centroidal interior smoothing pass for 2D Delaunay meshes.
 * Keeps all boundary vertices (`idx < boundaryCount`) strictly fixed on the CAD contour
 * while relaxing interior vertices (`idx >= boundaryCount`) toward uniform equilateral triangles.
 */
function relaxInteriorVertices2D(
  localPts: Pattern2DPoint[],
  boundaryCount: number,
  discreteContour: readonly Pattern2DPoint[],
  initialTris: readonly number[],
  passes = 3
): number[] {
  const n = localPts.length;
  if (n <= boundaryCount || initialTris.length < 3) return [...initialTris];

  let tris = [...initialTris];
  const sumX = new Float64Array(n);
  const sumY = new Float64Array(n);
  const deg = new Uint16Array(n);

  for (let pass = 0; pass < passes; pass++) {
    sumX.fill(0);
    sumY.fill(0);
    deg.fill(0);

    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t];
      const b = tris[t + 1];
      const c = tris[t + 2];
      const pa = localPts[a];
      const pb = localPts[b];
      const pc = localPts[c];
      sumX[a] += pb.x + pc.x;
      sumY[a] += pb.y + pc.y;
      deg[a] += 2;
      sumX[b] += pa.x + pc.x;
      sumY[b] += pa.y + pc.y;
      deg[b] += 2;
      sumX[c] += pa.x + pb.x;
      sumY[c] += pa.y + pb.y;
      deg[c] += 2;
    }

    const omega = 0.52;
    let moved = false;
    for (let i = boundaryCount; i < n; i++) {
      if (deg[i] < 3) continue;
      const avgX = sumX[i] / deg[i];
      const avgY = sumY[i] / deg[i];
      const nx = localPts[i].x + (avgX - localPts[i].x) * omega;
      const ny = localPts[i].y + (avgY - localPts[i].y) * omega;
      if (isPointInPolygon2D(nx, ny, discreteContour)) {
        localPts[i] = { x: nx, y: ny };
        moved = true;
      }
    }
    if (!moved) break;
    tris = triangulatePolygonDelaunay2D(localPts, discreteContour);
  }
  return tris;
}

/**
 * Fallback dress-form radii (meters) when no scanned `AvatarBodyProfile` is active.
 */
function fallbackDressFormRadiusAtY(
  y: number,
  measurements: BodyMeasurements
): { readonly rx: number; readonly rz: number } {
  const bustCircM = Math.max(0.72, (measurements.bust || 90) / 100);
  const waistCircM = Math.max(0.56, (measurements.waist || 70) / 100);
  const hipCircM = Math.max(0.78, (measurements.lowHip || 96) / 100);

  const stops = [
    { y: 0.16, rx: (hipCircM / (2 * Math.PI)) * 0.62, rz: (hipCircM / (2 * Math.PI)) * 0.44 },
    { y: 0.50, rx: (hipCircM / (2 * Math.PI)) * 0.86, rz: (hipCircM / (2 * Math.PI)) * 0.68 },
    { y: 0.85, rx: (hipCircM / (2 * Math.PI)) * 1.16, rz: (hipCircM / (2 * Math.PI)) * 0.84 },
    { y: 1.04, rx: (waistCircM / (2 * Math.PI)) * 1.14, rz: (waistCircM / (2 * Math.PI)) * 0.84 },
    { y: 1.24, rx: (bustCircM / (2 * Math.PI)) * 1.14, rz: (bustCircM / (2 * Math.PI)) * 0.86 },
    { y: 1.38, rx: (bustCircM / (2 * Math.PI)) * 1.16, rz: (bustCircM / (2 * Math.PI)) * 0.64 },
    { y: 1.43, rx: 0.064, rz: 0.060 },
    { y: 1.48, rx: 0.056, rz: 0.054 }
  ];
  if (y <= stops[0].y) return stops[0];
  if (y >= stops[stops.length - 1].y) return stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (y >= s0.y && y <= s1.y) {
      const t = (y - s0.y) / Math.max(1e-5, s1.y - s0.y);
      const st = t * t * (3 - 2 * t);
      return { rx: s0.rx + (s1.rx - s0.rx) * st, rz: s0.rz + (s1.rz - s0.rz) * st };
    }
  }
  return stops[3];
}

interface BodySurfacePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly outX: number;
  readonly outZ: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly normalZ: number;
}

function sampleTorsoSurface(
  profile: AvatarBodyProfile | null,
  measurements: BodyMeasurements,
  y: number,
  theta: number,
  radialEaseM: number
): BodySurfacePoint {
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const safeEase = Math.max(0.003, radialEaseM);
  if (profile) {
    const sample = sampleAvatarBodyProfile(profile, y, theta);
    const r = Math.max(0.042, sample.radius + safeEase);
    return {
      x: sample.cx + sinT * r,
      y,
      z: sample.cz + cosT * r,
      outX: sinT,
      outZ: cosT,
      normalX: sinT,
      normalY: 0,
      normalZ: cosT
    };
  }
  const df = fallbackDressFormRadiusAtY(y, measurements);
  return {
    x: sinT * (df.rx + safeEase),
    y,
    z: cosT * (df.rz + safeEase),
    outX: sinT,
    outZ: cosT,
    normalX: sinT,
    normalY: 0,
    normalZ: cosT
  };
}

/**
 * Computes the exact horizontal side-to-side span `[minX, maxX]` of a 2D pattern piece at height `localY`
 * using only its vertical/side boundary segments (clamped to nearest side endpoints across curved top/bottom caps).
 * Guarantees side seams land flush at exact canonical angles (`±π/2`, `+π`) at every height with ZERO cap distortion,
 * ZERO waistband tabs, and ZERO upper side-waist triangular gaps.
 */
function computeRowSpanAtY(
  contour: readonly Pattern2DPoint[],
  localY: number,
  bounds: ReturnType<typeof getPieceLocalBoundsCm>
): { readonly minX: number; readonly maxX: number } {
  const n = contour.length;
  if (n < 3) return { minX: bounds.minX, maxX: bounds.maxX };

  const midX = (bounds.minX + bounds.maxX) * 0.5;
  let leftHitX = Infinity;
  let rightHitX = -Infinity;
  let nearestLeftX = bounds.minX;
  let nearestLeftDy = Infinity;
  let nearestRightX = bounds.maxX;
  let nearestRightDy = Infinity;
  const eps = 0.05;

  for (let i = 0; i < n; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % n];
    const dyAbs = Math.abs(b.y - a.y);
    const dxAbs = Math.abs(b.x - a.x);
    // Ignore top/bottom horizontal or gently curved cap edges — use true side/seam edges!
    if (dyAbs < 0.05 || dyAbs < dxAbs * 0.45) continue;

    const segMidX = (a.x + b.x) * 0.5;
    const isLeftSide = segMidX <= midX;
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);

    if (localY >= minY - eps && localY <= maxY + eps) {
      const t = Math.max(0, Math.min(1, (localY - a.y) / (b.y - a.y)));
      const ix = a.x + (b.x - a.x) * t;
      if (isLeftSide) {
        if (ix < leftHitX) leftHitX = ix;
      } else {
        if (ix > rightHitX) rightHitX = ix;
      }
    } else {
      // Track closest side endpoint for curved top/bottom caps extending slightly beyond side corners
      const dA = Math.abs(localY - a.y);
      const dB = Math.abs(localY - b.y);
      const bestX = dA <= dB ? a.x : b.x;
      const bestDy = Math.min(dA, dB);
      if (isLeftSide) {
        if (bestDy < nearestLeftDy) {
          nearestLeftDy = bestDy;
          nearestLeftX = bestX;
        }
      } else {
        if (bestDy < nearestRightDy) {
          nearestRightDy = bestDy;
          nearestRightX = bestX;
        }
      }
    }
  }

  const finalMinX = Number.isFinite(leftHitX) ? leftHitX : nearestLeftX;
  const finalMaxX = Number.isFinite(rightHitX) ? rightHitX : nearestRightX;

  if (finalMaxX - finalMinX < Math.max(0.5, bounds.width * 0.25)) {
    return { minX: bounds.minX, maxX: bounds.maxX };
  }
  return { minX: finalMinX, maxX: finalMaxX };
}

/**
 * Computes the topmost contour Y coordinate (in local cm) directly above `localX`.
 * Used along bodice shoulder straps so sloped Front & Back shoulder seams meet flush
 * along the entire trapezius edge from neck corner to outer armhole tip!
 */
function computeColumnTopYAtX(
  contour: readonly Pattern2DPoint[],
  localX: number,
  bounds: ReturnType<typeof getPieceLocalBoundsCm>
): number {
  const n = contour.length;
  let topY = Infinity;
  const eps = 1e-4;
  for (let i = 0; i < n; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % n];
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    if (localX >= minX - eps && localX <= maxX + eps) {
      const dx = b.x - a.x;
      const t = Math.abs(dx) > 1e-5 ? Math.max(0, Math.min(1, (localX - a.x) / dx)) : 0.5;
      const iy = a.y + (b.y - a.y) * t;
      if (iy < topY) topY = iy;
    }
  }
  if (!Number.isFinite(topY)) return bounds.minY;
  return Math.max(bounds.minY, Math.min(bounds.minY + bounds.height * 0.45, topY));
}

/**
 * Wraps a 2D piece vertex `(localX, localY)` in cm cleanly onto its assigned 3D avatar arrangement zone.
 *
 * Unified CLO3D 2D -> 3D convention (avatar faces +Z, avatar Left = +X, avatar Right = -X):
 * - Front pieces (viewed from +Z): 2D Left -> -X (`theta = -π/2`), 2D Right -> +X (`theta = +π/2`).
 * - Back pieces  (viewed from -Z): 2D Left -> +X (`theta = +π/2`), 2D Right -> -X (`theta = +1.5π`).
 * Guarantees EVERY front-to-back shoulder, side, armhole, waist, and trouser seam aligns uncrossed!
 */
function map2DPointToAvatar3D(
  piece: Pattern2DPiece,
  localX: number,
  localY: number,
  bounds: ReturnType<typeof getPieceLocalBoundsCm>,
  contourPoly: readonly Pattern2DPoint[],
  profile: AvatarBodyProfile | null,
  measurements: BodyMeasurements,
  arrangedExploded: boolean,
  effectiveLayerRank = piece.layerIndex
): BodySurfacePoint {
  const waistY = profile ? profile.waistY : 1.04;
  const bustY = profile ? profile.bustY : 1.24;
  const collarY = profile ? profile.collarY : 1.41;
  const hipY = profile ? profile.hipY : 0.86;
  const ankleY = profile ? profile.ankleY : 0.12;

  const uNorm = (localX - bounds.minX) / Math.max(1e-3, bounds.width); // 0 = 2D left, 1 = 2D right
  const vNorm = (localY - bounds.minY) / Math.max(1e-3, bounds.height); // 0 = 2D top, 1 = 2D bottom
  const yDropM = (localY - bounds.minY) / 100;
  const xOffsetFromCenterM = (localX - (bounds.minX + bounds.width * 0.5)) / 100;

  const rowSpan = computeRowSpanAtY(contourPoly, localY, bounds);
  const rowWidthCm = Math.max(1e-3, rowSpan.maxX - rowSpan.minX);
  const uRow = Math.max(0, Math.min(1, (localX - rowSpan.minX) / rowWidthCm));
  const rowWidthM = rowWidthCm / 100;

  const explodeRadialM = arrangedExploded ? 0.088 : 0.0;
  // Tighter anatomically true layer spacing (4.8mm per actually overlapping lower layer instead of 14mm!)
  const layerEaseM = Math.max(0, effectiveLayerRank) * 0.0048;
  const baseSkinEaseM = (profile ? 0.003 : 0.0052) + layerEaseM + explodeRadialM;

  const zone = piece.arrangementZone;

  // Exact row-normalized angular sector wrap: guarantees seam boundaries land flush at [thetaStart, thetaEnd]
  // at every height while converting excess physical row width into smooth, seam-continuous radial fullness.
  const wrapSectorRowAroundTorso = (
    yTopM: number,
    thetaStart: number,
    thetaEnd: number,
    allowFlareLift: boolean,
    extraRadialM = 0,
    uOverride?: number,
    rowWidthOverrideM?: number,
    applySectorSpan = true
  ): BodySurfacePoint => {
    const span = applySectorSpan ? piece.sectorSpan : undefined;
    const effThetaStart = span ? thetaStart + span.uStart * (thetaEnd - thetaStart) : thetaStart;
    const effThetaEnd = span ? thetaStart + span.uEnd * (thetaEnd - thetaStart) : thetaEnd;
    const effYTopM =
      span && span.vStart && span.vStart > 0
        ? yTopM - span.vStart * ((span.fullHeightCm ?? bounds.height) / 100)
        : yTopM;
    const y = Math.max(0.04, effYTopM - yDropM);
    const uUse = uOverride !== undefined ? uOverride : uRow;
    const wUseM = rowWidthOverrideM !== undefined ? rowWidthOverrideM : rowWidthM;
    const theta = effThetaStart + uUse * (effThetaEnd - effThetaStart);
    const spanRad = Math.max(0.18, Math.abs(effThetaEnd - effThetaStart));
    let flareLiftM = 0;
    if (allowFlareLift) {
      const refSample = sampleAvatarBodyProfileOrDefault(profile, measurements, y, theta);
      const bodyArcM = refSample.radius * spanRad;
      // Only lift radially when the pattern genuinely has excess fullness (>1.2cm), keeping fitted bodices skin-hugging
      const excessArcM = Math.max(0, wUseM - bodyArcM - 0.012);
      flareLiftM = Math.min(0.26, (excessArcM / spanRad) * (0.32 + 0.68 * vNorm));
    }
    return sampleTorsoSurface(profile, measurements, y, theta, baseSkinEaseM + flareLiftM + extraRadialM);
  };

  // --- SKIRT & WAISTBAND ZONES (Exact 360-degree flush skin-hugging alignment; honors customHeightM for sweatshirt rib hem bands!) ---
  // Waistband straddles the exact natural waist pinch (`waistY + 0.024` down to `waistY - 0.024`), while skirt/trouser
  // top seams start at `waistY - 0.025` — exact 1mm flush alignment across curved waistlines with ZERO overlap or roll!
  if (zone === 'waistband-front') {
    const wbTopY = piece.customHeightM ?? waistY + 0.024;
    return wrapSectorRowAroundTorso(
      wbTopY,
      -Math.PI * 0.5,
      Math.PI * 0.5,
      false,
      profile ? 0.006 : 0.003
    );
  }
  if (zone === 'waistband-back') {
    const wbTopY = piece.customHeightM ?? waistY + 0.024;
    return wrapSectorRowAroundTorso(
      wbTopY,
      Math.PI * 0.5,
      Math.PI * 1.5,
      false,
      profile ? 0.006 : 0.003
    );
  }
  if (zone === 'skirt-front') {
    return wrapSectorRowAroundTorso(waistY - 0.025, -Math.PI * 0.5, Math.PI * 0.5, true);
  }
  if (zone === 'skirt-back') {
    return wrapSectorRowAroundTorso(waistY - 0.025, Math.PI * 0.5, Math.PI * 1.5, true);
  }
  if (zone === 'skirt-back-left') {
    return wrapSectorRowAroundTorso(waistY - 0.025, Math.PI * 0.5, Math.PI, true);
  }
  if (zone === 'skirt-back-right') {
    return wrapSectorRowAroundTorso(waistY - 0.025, Math.PI, Math.PI * 1.5, true);
  }

  // --- NECK RIB BAND ZONE (Snug 360-degree collar ring flush atop front & back necklines) ---
  if (zone === 'neck-band') {
    const isBackNeck = (piece.customAzimuthDeg ?? 0) >= 90;
    const leftArm = profile?.limbSegments?.leftArm;
    const rightArm = profile?.limbSegments?.rightArm;
    const armJointY =
      leftArm && rightArm ? (leftArm.a[1] + rightArm.a[1]) * 0.5 : Math.min(collarY - 0.03, bustY + 0.14);
    const shoulderTopY = Math.max(collarY - 0.006, armJointY + (leftArm ? leftArm.radiusA : 0.052) * 0.92);
    const neckCx = leftArm && rightArm ? (leftArm.a[0] + rightArm.a[0]) * 0.5 : 0;
    const neckCz = leftArm && rightArm ? (leftArm.a[2] + rightArm.a[2]) * 0.5 : 0;
    const theta = isBackNeck
      ? Math.PI * 0.5 + uRow * Math.PI
      : -Math.PI * 0.5 + uRow * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const neckBaseR = Math.max(0.056, Math.min(0.068, (rowWidthM / Math.PI) * 0.92));
    const r = neckBaseR + layerEaseM + explodeRadialM;
    const collarHeightM = Math.max(0.022, bounds.height / 100);
    // Gently dip front center neck to match front crew/Mandarin scoop, with bottom edge landing flush on bodice neckline!
    const frontScoopDip = !isBackNeck ? Math.max(0, cosT) * 0.020 : Math.max(0, -cosT) * 0.004;
    const y = shoulderTopY + 0.008 + collarHeightM - yDropM - frontScoopDip;
    return {
      x: neckCx + sinT * r,
      y,
      z: neckCz + cosT * r,
      outX: sinT,
      outZ: cosT,
      normalX: sinT,
      normalY: 0.15,
      normalZ: cosT
    };
  }

  // --- SIMPLE CLOTH DRAPE SHEET (Pure flat rectangular woven fabric swatch draped isometrically over right shoulder!) ---
  if (zone === 'simple-cloth') {
    const leftArm = profile?.limbSegments?.leftArm;
    const rightArm = profile?.limbSegments?.rightArm;
    const armJointY =
      leftArm && rightArm ? (leftArm.a[1] + rightArm.a[1]) * 0.5 : Math.min(collarY - 0.03, bustY + 0.14);
    const shoulderTopY = Math.max(collarY + 0.008, armJointY + (rightArm ? rightArm.radiusA : 0.052) * 0.96);
    const cx0 = leftArm && rightArm ? (leftArm.a[0] + rightArm.a[0]) * 0.5 : 0;
    const cz0 = leftArm && rightArm ? (leftArm.a[2] + rightArm.a[2]) * 0.5 : 0;
    const widthM = bounds.width / 100;
    const heightM = bounds.height / 100;
    // Place inner edge at x = cx0 - 0.078 (strictly outside the neck column!) so ZERO vertices ever hit the neck!
    const innerEdgeX = cx0 - 0.078;
    const x = innerEdgeX - (1 - uNorm) * widthM;
    // Pure isometric cylindrical arch over the shoulder crown (exact 1:1 arc length, balanced front & back!)
    const sArch = (vNorm - 0.5) * heightM; // -height/2 (Front +Z) .. 0 (Shoulder top) .. +height/2 (Back -Z)
    const archRad = 0.132;
    const absS = Math.abs(sArch);
    const sSign = sArch >= 0 ? -1 : 1; // v=0 -> Front (+Z), v=1 -> Back (-Z)
    let y: number;
    let zOff: number;
    let ny: number;
    let nz: number;
    const arcCap = Math.PI * 0.5 * archRad;
    if (absS <= arcCap) {
      const ang = absS / archRad;
      y = shoulderTopY + 0.022 - archRad * (1 - Math.cos(ang));
      zOff = sSign * archRad * Math.sin(ang);
      ny = Math.cos(ang);
      nz = sSign * Math.sin(ang);
    } else {
      const hangDist = absS - arcCap;
      y = Math.max(ankleY + 0.12, shoulderTopY + 0.022 - archRad - hangDist);
      zOff = sSign * (archRad + 0.010);
      ny = 0.06;
      nz = sSign;
    }
    const z = cz0 + zOff + (zOff >= 0 ? explodeRadialM : -explodeRadialM);
    const nLen = Math.max(1e-5, Math.hypot(ny, nz));
    return {
      x,
      y,
      z,
      outX: 0,
      outZ: sSign,
      normalX: 0,
      normalY: ny / nLen,
      normalZ: nz / nLen
    };
  }

  // --- STRAPLESS SCULPTED CORSET ZONES (Bust-to-Low-Waist Contour — ZERO Neck Straps, ZERO Armpit Wings!) ---
  if (zone === 'corset-front' || zone === 'corset-back') {
    const isBackCorset = zone === 'corset-back';
    const corsetTopY = Math.min(collarY - 0.145, bustY + 0.036) + (isBackCorset ? -0.008 : 0);
    const estY = Math.max(hipY - 0.08, corsetTopY - yDropM);
    let bustLiftM = 0;
    if (!isBackCorset && estY > bustY - 0.08 && estY < bustY + 0.08) {
      const bustDist = (estY - bustY) / 0.065;
      bustLiftM = Math.exp(-bustDist * bustDist) * 0.006;
    }
    // Wrap smoothly onto torso contours at spawn (exact 2D planarRest & springs enforce true 2D pattern measurements!)
    return wrapSectorRowAroundTorso(
      corsetTopY,
      isBackCorset ? Math.PI * 0.5 : -Math.PI * 0.5,
      isBackCorset ? Math.PI * 1.5 : Math.PI * 0.5,
      false,
      bustLiftM
    );
  }

  // --- BODICE / TOP / JACKET / CAPE ZONES (Isometric Armhole Cutouts + Exact Half-Bodice Shoulder Bridge!) ---
  if (
    zone === 'bodice-front' ||
    zone === 'jacket-front-left' ||
    zone === 'jacket-front-right' ||
    zone === 'bodice-back' ||
    zone === 'jacket-back' ||
    zone === 'bodice-back-left' ||
    zone === 'bodice-back-right' ||
    zone === 'cape-back' ||
    zone === 'cape-front-left' ||
    zone === 'cape-front-right'
  ) {
    const isBack =
      zone === 'bodice-back' ||
      zone === 'jacket-back' ||
      zone === 'bodice-back-left' ||
      zone === 'bodice-back-right' ||
      zone === 'cape-back';
    const isCapeZone =
      zone === 'cape-back' || zone === 'cape-front-left' || zone === 'cape-front-right';
    const pSpan = piece.sectorSpan;
    const isSplitFrontRight = zone === 'bodice-front' && Boolean(pSpan && pSpan.uStart < 0.05 && pSpan.uEnd <= 0.6);
    const isSplitFrontLeft = zone === 'bodice-front' && Boolean(pSpan && pSpan.uStart >= 0.4 && pSpan.uEnd > 0.95);
    const isHalfFrontLeft = zone === 'jacket-front-left' || zone === 'cape-front-left' || isSplitFrontLeft;
    const isHalfFrontRight = zone === 'jacket-front-right' || zone === 'cape-front-right' || isSplitFrontRight;
    const isHalfBackLeft = zone === 'bodice-back-left';
    const isHalfBackRight = zone === 'bodice-back-right';
    const isHalfPanel = isHalfFrontLeft || isHalfFrontRight || isHalfBackLeft || isHalfBackRight;

    const leftArm = profile?.limbSegments?.leftArm;
    const rightArm = profile?.limbSegments?.rightArm;
    const armJointY =
      leftArm && rightArm ? (leftArm.a[1] + rightArm.a[1]) * 0.5 : Math.min(collarY - 0.03, bustY + 0.14);
    const armRadTop = leftArm ? leftArm.radiusA : 0.052;
    const shoulderTopY = Math.max(collarY - 0.006, armJointY + armRadTop * 0.90);
    // For short dress bodices (36..44cm), align bottom waist edge smoothly with DS-F/DS-B top while clearing shoulders
    const refHeightCm = pSpan?.fullHeightCm ?? bounds.height;
    const isDressBodice = !isCapeZone && refHeightCm >= 36.5 && refHeightCm <= 44.5;
    const yTopBase = isDressBodice
      ? Math.max(shoulderTopY + 0.006, waistY - 0.010 + refHeightCm / 100)
      : shoulderTopY + (isCapeZone ? 0.014 : 0.008);
    const yTop = pSpan && pSpan.vStart && pSpan.vStart > 0 ? yTopBase - pSpan.vStart * (refHeightCm / 100) : yTopBase;

    let thetaStart = -Math.PI * 0.5;
    let thetaEnd = Math.PI * 0.5;
    if (zone === 'jacket-front-left' || zone === 'cape-front-left') {
      thetaStart = 0;
      thetaEnd = Math.PI * 0.5;
    } else if (zone === 'jacket-front-right' || zone === 'cape-front-right') {
      thetaStart = -Math.PI * 0.5;
      thetaEnd = 0;
    } else if (zone === 'bodice-back' || zone === 'jacket-back' || zone === 'cape-back') {
      thetaStart = Math.PI * 0.5;
      thetaEnd = Math.PI * 1.5;
    } else if (isHalfBackLeft) {
      thetaStart = Math.PI * 0.5;
      thetaEnd = Math.PI;
    } else if (isHalfBackRight) {
      thetaStart = Math.PI;
      thetaEnd = Math.PI * 1.5;
    }
    if (pSpan) {
      const spanRange = thetaEnd - thetaStart;
      thetaEnd = thetaStart + pSpan.uEnd * spanRange;
      thetaStart = thetaStart + pSpan.uStart * spanRange;
    }

    // Isometric upper-chest preservation: NEVER stretch narrow armhole/lapel cutout rows across the full [-π/2..+π/2] arc!
    // Reference the true full-chest span at armpit depth so cutouts stay authentically carved with minimal initial strain.
    const armholeDropM = isCapeZone ? 0.18 : 0.20;
    let uTorso = uRow;
    let torsoWidthForEaseM = rowWidthM;
    if (yDropM < armholeDropM && (!pSpan || (pSpan.vStart ?? 0) < 0.05)) {
      const armholeRefYCm = Math.min(bounds.maxY - 1, bounds.minY + armholeDropM * 100);
      const armSpan = computeRowSpanAtY(contourPoly, armholeRefYCm, bounds);
      const armRefW = Math.max(10, armSpan.maxX - armSpan.minX);
      const uFullChest = isHalfFrontLeft
        ? Math.max(0, Math.min(1, (localX - bounds.minX) / Math.max(10, armSpan.maxX - bounds.minX)))
        : isHalfFrontRight
          ? Math.max(0, Math.min(1, (localX - armSpan.minX) / Math.max(10, bounds.maxX - armSpan.minX)))
          : Math.max(0, Math.min(1, (localX - armSpan.minX) / armRefW));
      const cutBlend = Math.max(0, Math.min(1, 1 - yDropM / armholeDropM));
      const sCut = cutBlend * cutBlend * (3 - 2 * cutBlend);
      uTorso = uRow + (uFullChest - uRow) * sCut;
      torsoWidthForEaseM = (armRefW / 100) * sCut + rowWidthM * (1 - sCut);
    }

    // Isometric geodesic foreshortening for short over-bust bralette panels (<36cm):
    // As the shoulder strap arches forward/backward from z=0 at the clavicle out to +/-bust depth,
    // mapping 2D arc-length s to world vertical drop y = s - integral(1 - sqrt(1-(dz/ds)^2)) ds
    // eliminates +25% artificial spawn pre-stretch while keeping shoulder & side seams 100% flush!
    const isShortBralette = !isCapeZone && !pSpan && refHeightCm < 36.0;
    const geoT = isShortBralette ? Math.max(0, Math.min(1, yDropM / 0.18)) : 0;
    const geoForeshortenM = isShortBralette ? 0.032 * geoT * geoT * (3 - 2 * geoT) : 0;
    const yTopEff = yTop + geoForeshortenM;

    const estY = Math.max(0.04, yTopEff - yDropM);
    let bustLiftM = isCapeZone ? 0.022 : 0;
    if (!isBack && estY > bustY - 0.11 && estY < bustY + 0.11) {
      const bustDist = (estY - bustY) / 0.075;
      bustLiftM += Math.exp(-bustDist * bustDist) * 0.0026;
    }
    const pTorso = wrapSectorRowAroundTorso(
      yTopEff,
      thetaStart,
      thetaEnd,
      true,
      bustLiftM,
      uTorso,
      torsoWidthForEaseM
    );

    // Above armpit (~20cm from top): smoothly seat onto the real anatomical shoulder bridge
    // so Front & Back shoulder seams meet flush right above the clavicle and armholes clear the deltoids!
    if (yDropM < armholeDropM) {
      const yokeT = Math.max(0, Math.min(1, 1 - yDropM / armholeDropM));
      const sYoke = yokeT * yokeT * (3 - 2 * yokeT);

      const torsoCenter = profile
        ? sampleAvatarBodyProfile(profile, Math.min(collarY - 0.02, Math.max(bustY, pTorso.y)), isBack ? Math.PI : 0)
        : null;
      const shoulderCz =
        leftArm && rightArm
          ? (leftArm.a[2] + rightArm.a[2]) * 0.5
          : torsoCenter
            ? torsoCenter.cz
            : 0;
      const shoulderCx =
        leftArm && rightArm
          ? (leftArm.a[0] + rightArm.a[0]) * 0.5
          : torsoCenter
            ? torsoCenter.cx
            : 0;

      // Exact anatomical lateral offset from torso center-front/center-back centerline:
      // Handles BOTH full-width front/back panels AND half-width blazer/cape fronts with ZERO center overlap!
      const avatarShoulderHalfX =
        leftArm && rightArm
          ? Math.max(0.155, Math.abs(leftArm.a[0] - rightArm.a[0]) * 0.5 + 0.012)
          : Math.max(0.165, (measurements.bust || 90) / 560);

      let signedCenterOffsetM: number;
      let refHalfSpanM: number;
      if (isHalfFrontLeft) {
        // CF is at bounds.minX -> maps strictly to avatar Left (+X: [0 .. +shoulderHalfX])
        signedCenterOffsetM = Math.max(0, (localX - bounds.minX) / 100);
        refHalfSpanM = Math.max(0.15, bounds.width / 100);
      } else if (isHalfFrontRight) {
        // CF is at bounds.maxX -> maps strictly to avatar Right (-X: [-shoulderHalfX .. 0])
        signedCenterOffsetM = -Math.max(0, (bounds.maxX - localX) / 100);
        refHalfSpanM = Math.max(0.15, bounds.width / 100);
      } else if (isHalfBackLeft) {
        // CB is at bounds.maxX -> maps strictly to avatar Left (+X: [0 .. +shoulderHalfX])
        signedCenterOffsetM = Math.max(0, (bounds.maxX - localX) / 100);
        refHalfSpanM = Math.max(0.15, bounds.width / 100);
      } else if (isHalfBackRight) {
        // CB is at bounds.minX -> maps strictly to avatar Right (-X: [-shoulderHalfX .. 0])
        signedCenterOffsetM = -Math.max(0, (localX - bounds.minX) / 100);
        refHalfSpanM = Math.max(0.15, bounds.width / 100);
      } else {
        const xSign = isBack ? -1 : 1;
        signedCenterOffsetM = xSign * xOffsetFromCenterM;
        refHalfSpanM = Math.max(0.15, bounds.width / 200);
      }

      const xScale = isCapeZone
        ? Math.min(1.15, Math.max(0.88, (avatarShoulderHalfX + 0.02) / Math.max(0.18, refHalfSpanM)))
        : Math.min(1.06, Math.max(0.86, avatarShoulderHalfX / Math.max(0.16, refHalfSpanM)));
      // For half-front lapel panels with a small CF opening gap (e.g. blazer 2.4cm lapel), keep neck corners aligned with JK-B!
      const halfLapelShiftM = isHalfPanel && !isBack ? (isHalfFrontLeft ? 0.012 : -0.012) : 0;
      const bridgeX = shoulderCx + signedCenterOffsetM * xScale + halfLapelShiftM;

      // Front/back depth tapers smoothly to meet across the ENTIRE sloped shoulder seam (neck -> outer armhole tip!)
      const zSign = isBack ? -1 : 1;
      const chestSurfaceSample = sampleTorsoSurface(
        profile,
        measurements,
        Math.min(collarY - 0.02, pTorso.y),
        isBack ? Math.PI : 0,
        baseSkinEaseM + 0.0032 + (isCapeZone ? 0.014 : 0)
      );
      const chestHalfDepth = Math.max(0.068, Math.abs(chestSurfaceSample.z - shoulderCz));
      const absOffX = Math.abs(signedCenterOffsetM);
      const strapRaw = Math.max(0, Math.min(1, (absOffX - 0.048) / 0.024));
      const strapBlend = strapRaw * strapRaw * (3 - 2 * strapRaw);
      const colTopYCm = computeColumnTopYAtX(contourPoly, localX, bounds);
      const colTopDropM = Math.max(0, Math.min(0.085, (colTopYCm - bounds.minY) / 100));
      const dropBelowShoulderM = Math.max(0, yDropM - colTopDropM * strapBlend);
      const shoulderZT = Math.max(0, Math.min(1, 1 - dropBelowShoulderM / 0.165));
      const sShoulderZ = shoulderZT * shoulderZT * (3 - 2 * shoulderZT);

      const convexArchZ = Math.pow(Math.max(0, 1 - sShoulderZ), 0.72);
      const bridgeZOffset = 0.0018 + convexArchZ * (chestHalfDepth - 0.0018) + explodeRadialM;
      const bridgeZ = shoulderCz + zSign * bridgeZOffset;

      // Taper clavicle dome lift smoothly toward the outer shoulder joint and curve organically down over
      // the live avatar deltoid (~2.2cm drop at acromion) so sweatshirt/top shoulders never form boxy pads.
      const outerShoulderFrac = Math.min(1, absOffX / Math.max(0.115, avatarShoulderHalfX));
      const outerShoulderSq = outerShoulderFrac * outerShoulderFrac;
      const neckLiftFade = 1 - outerShoulderSq * 0.90;
      const clavicleDomeLift = Math.sin(yokeT * Math.PI * 0.5) * 0.0028 * neckLiftFade;
      const liveDeltoidDrop = profile ? sYoke * (0.022 * outerShoulderSq + 0.008 * outerShoulderFrac) : 0;
      const bridgeY = pTorso.y + sYoke * (0.0012 + 0.0022 * neckLiftFade) + clavicleDomeLift - liveDeltoidDrop;

      let x = pTorso.x + (bridgeX - pTorso.x) * sYoke;
      let y = pTorso.y + (bridgeY - pTorso.y) * sYoke;
      let z = pTorso.z + (bridgeZ - pTorso.z) * sShoulderZ;

      if (profile && sShoulderZ < 0.88) {
        const thetaHere = Math.atan2(x - shoulderCx, z - shoulderCz);
        const skinAtY = sampleAvatarBodyProfile(profile, Math.min(collarY - 0.01, y), thetaHere);
        const dxS = x - skinAtY.cx;
        const dzS = z - skinAtY.cz;
        const rCur = Math.hypot(dxS, dzS);
        const minR = skinAtY.radius + baseSkinEaseM + 0.0018;
        if (rCur < minR && rCur > 1e-4) {
          const push = minR / rCur;
          x = skinAtY.cx + dxS * push;
          z = skinAtY.cz + dzS * push;
        }
      }

      const nx = pTorso.normalX * (1 - sYoke * 0.65);
      const ny = sYoke * 0.55;
      const nz = pTorso.normalZ * (1 - sYoke * 0.65) + zSign * sYoke * 0.85;
      const nLen = Math.max(1e-5, Math.hypot(nx, ny, nz));
      return {
        x,
        y,
        z,
        outX: pTorso.outX,
        outZ: pTorso.outZ,
        normalX: nx / nLen,
        normalY: ny / nLen,
        normalZ: nz / nLen
      };
    }

    return pTorso;
  }

  // --- SLEEVE & WRIST CUFF ZONES (2-Segment Upper-Arm + Forearm Polyline, Armhole-Blended Cap, Zero Wrist Pile-Up!) ---
  if (
    zone === 'sleeve-left' ||
    zone === 'sleeve-right' ||
    zone === 'cuff-left' ||
    zone === 'cuff-right'
  ) {
    const isLeft = zone === 'sleeve-left' || zone === 'cuff-left';
    const isCuff = zone === 'cuff-left' || zone === 'cuff-right';
    const limb = isLeft ? profile?.limbSegments?.leftArm : profile?.limbSegments?.rightArm;
    const fore = isLeft ? profile?.limbSegments?.leftForeArm : profile?.limbSegments?.rightForeArm;

    const p0x = limb ? limb.a[0] : isLeft ? 0.175 : -0.175;
    const p0y = limb ? limb.a[1] : bustY + 0.13;
    const p0z = limb ? limb.a[2] : 0;

    const p1x = limb ? limb.b[0] : isLeft ? 0.215 : -0.215;
    const p1y = limb ? limb.b[1] : bustY - 0.11;
    const p1z = limb ? limb.b[2] : 0.005;

    const p2x = fore ? fore.b[0] : isLeft ? 0.255 : -0.255;
    const p2y = fore ? fore.b[1] : waistY - 0.14;
    const p2z = fore ? fore.b[2] : 0.025;

    const seg1Len = Math.max(0.14, Math.hypot(p1x - p0x, p1y - p0y, p1z - p0z));
    const seg2Len = Math.max(0.14, Math.hypot(p2x - p1x, p2y - p1y, p2z - p1z));
    const totalArmLen = seg1Len + seg2Len;

    const radShoulder = limb ? limb.radiusA : 0.052;
    const radElbow = limb ? limb.radiusB : 0.044;
    const radWrist = fore ? fore.radiusB : 0.035;

    // Evaluate smooth centerline, tangent & limb radius at arc distance `s` along 2-segment upper-arm + forearm polyline
    const evalArmPolyline = (s: number) => {
      const clampedS = Math.max(-0.02, Math.min(totalArmLen * 1.01, s));
      if (clampedS <= seg1Len) {
        const t = clampedS / seg1Len;
        const dx = p1x - p0x;
        const dy = p1y - p0y;
        const dz = p1z - p0z;
        return {
          cx: p0x + dx * t,
          cy: p0y + dy * t,
          cz: p0z + dz * t,
          ux: dx / seg1Len,
          uy: dy / seg1Len,
          uz: dz / seg1Len,
          limbR: radShoulder + (radElbow - radShoulder) * Math.max(0, t)
        };
      }
      const t2 = (clampedS - seg1Len) / seg2Len;
      const dx = p2x - p1x;
      const dy = p2y - p1y;
      const dz = p2z - p1z;
      return {
        cx: p1x + dx * t2,
        cy: p1y + dy * t2,
        cz: p1z + dz * t2,
        ux: dx / seg2Len,
        uy: dy / seg2Len,
        uz: dz / seg2Len,
        limbR: radElbow + (radWrist - radElbow) * Math.min(1, t2)
      };
    };

    const outwardSign = isLeft ? 1 : -1;
    const buildArmBasis = (ux: number, uy: number, uz: number) => {
      // 1. `bFront`: projection of world +Z (Front) orthogonal to arm tangent `u`
      let bfx = -ux * uz;
      let bfy = -uy * uz;
      let bfz = 1 - uz * uz;
      const bfLen = Math.hypot(bfx, bfy, bfz);
      if (bfLen > 1e-4) {
        bfx /= bfLen;
        bfy /= bfLen;
        bfz /= bfLen;
      } else {
        bfx = 0;
        bfy = 1;
        bfz = 0;
      }
      // 2. `bTop`: cross(bFront, u), oriented strictly outward-upward toward the shoulder cap apex!
      let btx = bfy * uz - bfz * uy;
      let bty = bfz * ux - bfx * uz;
      let btz = bfx * uy - bfy * ux;
      const btLen = Math.max(1e-5, Math.hypot(btx, bty, btz));
      btx /= btLen;
      bty /= btLen;
      btz /= btLen;
      if (bty < -0.05 || (Math.abs(bty) <= 0.05 && btx * outwardSign < 0)) {
        btx = -btx;
        bty = -bty;
        btz = -btz;
      }
      return { bfx, bfy, bfz, btx, bty, btz };
    };

    if (isCuff) {
      // Dedicated tubular ribbed wrist cuff wrapping coaxially from 80.5% to 90.5% down the forearm
      // so the cuff ends cleanly at the wrist bone and NEVER overlaps the palm/thumb!
      const cuffStartS = totalArmLen * 0.805;
      const cuffSpanM = Math.min(totalArmLen * 0.10, Math.max(0.04, bounds.height / 100));
      const sHere = cuffStartS + vNorm * cuffSpanM;
      const arm = evalArmPolyline(sHere);
      const { bfx, bfy, bfz, btx, bty, btz } = buildArmBasis(arm.ux, arm.uy, arm.uz);
      const phi = (uRow - 0.5) * Math.PI * 1.96;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const frontSign = isLeft ? -1 : 1;
      const ox = btx * cosP + bfx * (frontSign * sinP);
      const oy = bty * cosP + bfy * (frontSign * sinP);
      const oz = btz * cosP + bfz * (frontSign * sinP);
      // Base layers do not cover the wrist: keep full skin clearance while attenuating outer-layer radial bloat
      const r = Math.max(arm.limbR + 0.0085, (rowWidthM / (2 * Math.PI)) * 0.96) + layerEaseM * 0.25 + explodeRadialM;
      return {
        x: arm.cx + ox * r,
        y: arm.cy + oy * r,
        z: arm.cz + oz * r,
        outX: 0,
        outZ: 0,
        normalX: ox,
        normalY: oy,
        normalZ: oz
      };
    }

    // Proportional along-arm mapping (ZERO wrist clamping pile-up!) + smooth cap-to-armhole shoulder blend
    const pieceHeightM = Math.max(0.16, bounds.height / 100);
    const capZoneM = Math.min(0.125, pieceHeightM * 0.42);
    const isLongSleeve = pieceHeightM >= 0.44;
    const maxSleeveAlong = isLongSleeve
      ? totalArmLen * (pieceHeightM >= 0.58 ? 0.93 : 0.81)
      : Math.min(seg1Len * 0.88, Math.max(0.14, pieceHeightM * 0.78));

    let sAlong: number;
    if (yDropM <= capZoneM) {
      const capFrac = yDropM / Math.max(0.04, capZoneM);
      sAlong = -0.010 + capFrac * 0.068;
    } else {
      const tubeFrac = (yDropM - capZoneM) / Math.max(0.05, pieceHeightM - capZoneM);
      sAlong = 0.058 + tubeFrac * Math.max(0.06, maxSleeveAlong - 0.058);
    }

    const arm = evalArmPolyline(sAlong);
    const { bfx, bfy, bfz, btx, bty, btz } = buildArmBasis(arm.ux, arm.uy, arm.uz);

    const capBlend = Math.max(0, Math.min(1, yDropM / Math.max(0.04, capZoneM)));
    const uSleeve = uNorm + (uRow - uNorm) * capBlend;
    const phi = (uSleeve - 0.5) * Math.PI * 1.96;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    const frontSign = isLeft ? -1 : 1;
    const ox = btx * cosP + bfx * (frontSign * sinP);
    const oy = bty * cosP + bfy * (frontSign * sinP);
    const oz = btz * cosP + bfz * (frontSign * sinP);

    const rFromPattern = Math.max(arm.limbR + 0.0105, (rowWidthM / (2 * Math.PI)) * 0.96);
    const smoothCapCurve = Math.sin(capBlend * Math.PI * 0.5);
    const capTaper = capBlend < 1 && cosP > 0 ? 1 - (1 - smoothCapCurve) * cosP * 0.34 : 1;
    // Never collapse sleeve cap inside the deltoid muscle radius! Keep >= 11mm radial clearance around shoulder cap.
    const r = Math.max(arm.limbR + 0.0105, rFromPattern * capTaper) + layerEaseM * (0.68 + 0.32 * capBlend) + explodeRadialM;

    let x = arm.cx + ox * r;
    let y = arm.cy + oy * r;
    let z = arm.cz + oz * r;

    // Smoothly seat the sleeve cap right onto the bodice armhole ring (crown AND underarm!) without puffy ridges!
    const armholeBlendZoneM = capZoneM * 1.35;
    if (yDropM < armholeBlendZoneM) {
      const capFracExt = Math.max(0, Math.min(1, yDropM / Math.max(0.04, armholeBlendZoneM)));
      const capWeight = Math.pow(1 - capFracExt, 1.32);
      // Seat sleeve cap crown flush onto the curved anatomical deltoid slope (zero puffed ridge!)
      const bodiceShoulderTopY = p0y + radShoulder * (profile ? 0.56 : 0.92) + layerEaseM * 0.20;
      const bodiceUnderarmY = bodiceShoulderTopY - 0.185;
      const deltoidRound = 0.5 + 0.5 * Math.sign(cosP) * Math.pow(Math.abs(cosP), 0.95);
      const targetCapY = bodiceUnderarmY + (bodiceShoulderTopY - bodiceUnderarmY) * deltoidRound;
      const underarmBoost = cosP < 0 ? 0.55 + 0.45 * Math.min(1, -cosP) : 0.82;
      const blendedY = y + (targetCapY - y) * Math.min(0.94, capWeight * 0.92 + (cosP < -0.25 ? (1 - capFracExt * 0.65) * 0.52 * underarmBoost : 0));
      y = profile ? blendedY : (cosP > 0.2 ? Math.max(y, blendedY) : blendedY);
      const sideChestX = outwardSign * (Math.abs(p0x) + (cosP < 0 ? -0.008 : -0.006) + layerEaseM * 0.22);
      x += (sideChestX - x) * capWeight * 0.60;
    }

    return {
      x,
      y,
      z,
      outX: 0, // Sentinel (0,0) tells torso BVH to skip sleeve vertices while arm capsules collide cleanly
      outZ: 0,
      normalX: ox,
      normalY: oy,
      normalZ: oz
    };
  }

  // --- ANKLE / FOOT CUFF ZONES (Ribbed tubular cuff hugging bottom of shin/ankle, flush with jogger leg hems!) ---
  if (zone === 'ankle-left' || zone === 'ankle-right') {
    const isLeft = zone === 'ankle-left';
    const shin = isLeft ? profile?.limbSegments?.leftShin : profile?.limbSegments?.rightShin;
    const thigh = isLeft ? profile?.limbSegments?.leftThigh : profile?.limbSegments?.rightThigh;
    const ax0 = shin ? shin.b[0] : thigh ? thigh.b[0] : isLeft ? 0.075 : -0.075;
    const az0 = shin ? shin.b[2] : thigh ? thigh.b[2] : 0;
    const ankleBaseR = shin ? shin.radiusB : 0.045;
    const cuffH = Math.max(0.04, bounds.height / 100);
    // Align ankle cuff top directly with the full-length jogger leg hem (`waistY - 0.025 - legLenM`) so cuff joins flush at ankle!
    const expectedJoggerHemY = waistY - 0.025 - Math.max(0.66, (measurements.height || 168) * 0.00578 - 0.046 - cuffH);
    const topAnkleY = Math.max(0.045 + cuffH, Math.min(ankleY + 0.16 + cuffH, expectedJoggerHemY));
    const y = Math.max(0.03, topAnkleY - yDropM);
    const r = Math.max(ankleBaseR + 0.008, (rowWidthM / (2 * Math.PI)) * 0.94) + layerEaseM + explodeRadialM;
    // Matches Front/Back jogger leg hem winding (-π/2 .. +1.5π) cleanly with zero twist!
    const anklePhi = -Math.PI * 0.5 + uRow * Math.PI * 2;
    const sinP = Math.sin(anklePhi);
    const cosP = Math.cos(anklePhi);
    return {
      x: ax0 + sinP * r,
      y,
      z: az0 + cosP * r,
      // Length 0.5 sentinel marks bifurcated leg/ankle tube in AvatarSurfaceBVH (same-side collision, NO skirt cross-leg raycast!)
      outX: sinP * 0.5,
      outZ: cosP * 0.5,
      normalX: sinP,
      normalY: 0,
      normalZ: cosP
    };
  }

  // --- TROUSER & STOCKING LEG ZONES (Unified Non-Crossed Quadrant Wrapping + Smooth Pelvis-to-Leg Blend!) ---
  if (
    zone === 'leg-front-left' ||
    zone === 'leg-front-right' ||
    zone === 'leg-back-left' ||
    zone === 'leg-back-right'
  ) {
    const isLeft = zone === 'leg-front-left' || zone === 'leg-back-left';
    const isFront = zone === 'leg-front-left' || zone === 'leg-front-right';
    const isStockingTube = piece.customHeightM !== undefined;
    const thigh = isLeft ? profile?.limbSegments?.leftThigh : profile?.limbSegments?.rightThigh;
    const shin = isLeft ? profile?.limbSegments?.leftShin : profile?.limbSegments?.rightShin;
    const topX = thigh ? thigh.a[0] : isLeft ? 0.088 : -0.088;
    const botX = shin ? shin.b[0] : thigh ? thigh.b[0] : isLeft ? 0.075 : -0.075;
    const legTopY = isStockingTube ? piece.customHeightM! : waistY - 0.025;
    // Preserve full 2D trouser/stocking leg length down to ankle/floor without flat-clamping rows into zero-length edges!
    const y = Math.max(0.03, legTopY - yDropM);

    let legCx: number;
    let legCz: number;
    let legR: number;

    if (isStockingTube) {
      // Anatomically segmented Thigh -> Knee -> Calf -> Ankle exterior shell strictly outside
      // the measured leg skin cross-sections (+2.5mm initial clearance) so negative-ease hosiery
      // contracts smoothly inward onto skin contours with zero inside-out folding or seam flaps!
      const thighTopY = thigh ? thigh.a[1] : hipY - 0.04;
      const kneeY = shin ? shin.a[1] : thigh ? thigh.b[1] : ankleY + (hipY - ankleY) * 0.48;
      const shinBotY = shin ? shin.b[1] : ankleY;
      let baseRad: number;
      if (y >= kneeY) {
        const segT = Math.max(0, Math.min(1, (thighTopY - y) / Math.max(0.15, thighTopY - kneeY)));
        const ax = thigh ? thigh.a[0] : isLeft ? 0.092 : -0.092;
        const bx = thigh ? thigh.b[0] : isLeft ? 0.080 : -0.080;
        const az = thigh ? thigh.a[2] : 0;
        const bz = thigh ? thigh.b[2] : 0;
        legCx = ax + (bx - ax) * segT;
        legCz = az + (bz - az) * segT;
        const rA = Math.max(0.064, thigh ? thigh.radiusA : 0.086);
        const rB = Math.max(0.048, thigh ? thigh.radiusB : 0.058);
        baseRad = rA + (rB - rA) * segT;
      } else {
        const segT = Math.max(0, Math.min(1, (kneeY - y) / Math.max(0.15, kneeY - shinBotY)));
        const ax = shin ? shin.a[0] : isLeft ? 0.080 : -0.080;
        const bx = shin ? shin.b[0] : isLeft ? 0.074 : -0.074;
        const az = shin ? shin.a[2] : 0;
        const bz = shin ? shin.b[2] : 0;
        legCx = ax + (bx - ax) * segT;
        legCz = az + (bz - az) * segT;
        const rA = Math.max(0.048, shin ? shin.radiusA : 0.058);
        const rB = Math.max(0.034, shin ? shin.radiusB : 0.040);
        baseRad = rA + (rB - rA) * segT;
      }
      legR = baseRad + 0.0025 + layerEaseM + explodeRadialM;
    } else {
      const legT = Math.max(0, Math.min(1, (hipY - y) / Math.max(0.25, hipY - ankleY)));
      legCx = topX + (botX - topX) * legT;
      const topZ = thigh ? thigh.a[2] : 0;
      const botZ = shin ? shin.b[2] : thigh ? thigh.b[2] : 0;
      legCz = topZ + (botZ - topZ) * legT;
      const radTop = thigh ? thigh.radiusA : 0.084;
      const radBot = shin ? shin.radiusB : thigh ? thigh.radiusB : 0.052;
      legR = Math.max(radTop + (radBot - radTop) * legT + 0.014, rowWidthM / Math.PI) + layerEaseM + explodeRadialM;
    }

    // Exact non-crossed leg angles matching TR-FR / TR-FL / TR-BL / TR-BR & STK-* sewing lines:
    // Front legs: uRow 0..1 -> -π/2 .. +π/2 (FR: Outseam -X -> Inseam +X; FL: Inseam -X -> Outseam +X)
    // Back legs:  uRow 0..1 -> +π/2 .. +1.5π (BL: Outseam +X -> Inseam -X; BR: Inseam +X -> Outseam -X)
    const legPhi = isFront
      ? -Math.PI * 0.5 + uRow * Math.PI
      : Math.PI * 0.5 + uRow * Math.PI;
    const sinP = Math.sin(legPhi);
    const cosP = Math.cos(legPhi);
    // Keep each leg's medial inseam strictly inside its own half-space (never overlapping the opposite thigh's BVH!)
    const isMedialDir = isLeft ? sinP < 0 : sinP > 0;
    const maxMedialRx = Math.max(0.032, Math.abs(legCx) - (isStockingTube ? 0.002 : 0.008));
    const rxEff = isMedialDir ? Math.min(legR, maxMedialRx) : legR;
    const legPt: BodySurfacePoint = {
      x: legCx + sinP * rxEff,
      y,
      z: legCz + cosP * legR,
      outX: sinP,
      outZ: cosP,
      normalX: sinP,
      normalY: 0,
      normalZ: cosP
    };

    if (isStockingTube) {
      let sx = legPt.x;
      const minMedialX = 0.002;
      if (isLeft && sx < minMedialX) sx = minMedialX;
      else if (!isLeft && sx > -minMedialX) sx = -minMedialX;
      return {
        x: sx,
        y,
        z: legPt.z,
        // Length 0.5 sentinel marks bifurcated leg tube in AvatarSurfaceBVH (same-side collision, ZERO cross-leg mixing!)
        outX: sinP * 0.5,
        outZ: cosP * 0.5,
        normalX: sinP,
        normalY: 0,
        normalZ: cosP
      };
    }

    // Upper pelvis quadrants (exact 360° flush waist & fly/seat seams):
    // FR: [-π/2 .. 0], FL: [0 .. +π/2], BL: [+π/2 .. +π], BR: [+π .. +1.5π]
    const pelvisStart =
      zone === 'leg-front-right'
        ? -Math.PI * 0.5
        : zone === 'leg-front-left'
          ? 0
          : zone === 'leg-back-left'
            ? Math.PI * 0.5
            : Math.PI;
    const pelvisTheta = pelvisStart + uRow * (Math.PI * 0.5);
    const pelvisPt = sampleTorsoSurface(profile, measurements, y, pelvisTheta, baseSkinEaseM + 0.010);

    const crotchBlendLow = hipY - 0.13;
    const crotchBlendHigh = hipY - 0.01;
    let outX = legPt.x;
    let outZ = legPt.z;
    let outNx = legPt.normalX;
    let outNz = legPt.normalZ;
    if (y >= crotchBlendHigh) {
      outX = pelvisPt.x;
      outZ = pelvisPt.z;
      outNx = pelvisPt.normalX;
      outNz = pelvisPt.normalZ;
    } else if (y > crotchBlendLow) {
      const rawT = (y - crotchBlendLow) / Math.max(1e-4, crotchBlendHigh - crotchBlendLow);
      const sT = rawT * rawT * (3 - 2 * rawT);
      outX = legPt.x + (pelvisPt.x - legPt.x) * sT;
      outZ = legPt.z + (pelvisPt.z - legPt.z) * sT;
      outNx = legPt.normalX + (pelvisPt.normalX - legPt.normalX) * sT;
      outNz = legPt.normalZ + (pelvisPt.normalZ - legPt.normalZ) * sT;

      // Smoothly bring the front & back crotch apex points together at the perineal inseam (z -> legCz)
      // while strictly keeping Left (+X) and Right (-X) leg panels on their own side of the medial plane
      // so crotch seams start cleanly aligned without overlapping or bunching into a compressed knot!
      const isInseamEdge =
        zone === 'leg-front-right' || zone === 'leg-back-left' ? uRow : 1 - uRow;
      const crotchProximityY = Math.max(0, 1 - Math.abs(y - (hipY - 0.075)) / 0.068);
      const crotchPull = Math.pow(Math.max(0, isInseamEdge), 2.2) * crotchProximityY * 0.62;
      if (crotchPull > 1e-4) {
        const targetMedialX = isLeft ? Math.max(0.004, legCx * 0.14) : Math.min(-0.004, legCx * 0.14);
        outX += (targetMedialX - outX) * crotchPull;
        outZ += (legCz - outZ) * crotchPull;
      }
    }
    // Enforce strict medial half-space clearance below the crotch saddle so Left/Right leg tubes
    // NEVER start interpenetrating each other at rest!
    if (y < crotchBlendLow + 0.025) {
      const minMedialX = 0.0045;
      if (isLeft && outX < minMedialX) outX = minMedialX;
      else if (!isLeft && outX > -minMedialX) outX = -minMedialX;
    }
    const nLen = Math.max(1e-5, Math.hypot(outNx, outNz));
    return {
      x: outX,
      y,
      z: outZ,
      // Length 0.5 sentinel marks bifurcated trouser leg tube in AvatarSurfaceBVH (same-side collision, NO skirt cross-leg raycast!)
      outX: (outNx / nLen) * 0.5,
      outZ: (outNz / nLen) * 0.5,
      normalX: outNx / nLen,
      normalY: 0,
      normalZ: outNz / nLen
    };
  }

  // --- CUSTOM USER-DRAWN PANELS ---
  const customAzRad =
    piece.customAzimuthDeg !== undefined
      ? (piece.customAzimuthDeg * Math.PI) / 180
      : zone === 'custom-back'
        ? Math.PI
        : 0;
  const customTopY = piece.customHeightM ?? waistY + 0.08;
  return wrapSectorRowAroundTorso(
    customTopY,
    customAzRad - Math.PI * 0.42,
    customAzRad + Math.PI * 0.42,
    true
  );
}

function sampleAvatarBodyProfileOrDefault(
  profile: AvatarBodyProfile | null,
  measurements: BodyMeasurements,
  y: number,
  theta: number
): { readonly radius: number } {
  if (profile) {
    return sampleAvatarBodyProfile(profile, y, theta);
  }
  const df = fallbackDressFormRadiusAtY(y, measurements);
  return { radius: (df.rx + df.rz) * 0.5 };
}

/**
 * Compiles an entire `Pattern2DDocument` into a clean, multi-panel, triangulated 3D cloth mesh
 * ready for `ClothSimKernel` XPBD + NeDO FEM simulation and live 3D sewing!
 */
export function compilePattern2DDocumentTo3DMesh(
  doc: Pattern2DDocument,
  profile: AvatarBodyProfile | null,
  measurements: BodyMeasurements,
  particleDistanceMm: ParticleDistanceMm,
  arrangedExploded: boolean
): Compiled2DTo3DMesh {
  let totalGarmentAreaCm2 = 0;
  let allPiecesAreStockings = doc.pieces.length > 0;
  let allPiecesAreSecondSkin = doc.pieces.length > 0;
  for (const p of doc.pieces) {
    const b = getPieceLocalBoundsCm(p);
    totalGarmentAreaCm2 += Math.max(1, b.width * b.height * 0.78);
    const z = p.arrangementZone;
    const isStockingPiece =
      p.customHeightM !== undefined &&
      (z === 'leg-front-left' ||
        z === 'leg-front-right' ||
        z === 'leg-back-left' ||
        z === 'leg-back-right');
    if (!isStockingPiece) allPiecesAreStockings = false;
    const code = p.code ?? '';
    const isIntimateCode =
      isStockingPiece ||
      /^STK-|^LNG-|^UW-|^LG-|^BR-|^BRA-/i.test(code) ||
      /stocking|lingerie|bralette|panty|underwear/i.test(p.name ?? '');
    if (!isIntimateCode) allPiecesAreSecondSkin = false;
  }
  const archId = doc.archetypeId;
  const isStockingDoc = archId === 'thigh-stockings' || allPiecesAreStockings;
  const isSecondSkinDoc =
    archId !== 'boxer-briefs' &&
    archId !== 'bralette-briefs' &&
    (isStockingDoc || allPiecesAreSecondSkin || archId === 'lace-lingerie');
  const effectivePdMm =
    isSecondSkinDoc && totalGarmentAreaCm2 < 8500
      ? Math.min(particleDistanceMm, isStockingDoc ? 6.0 : 5.8)
      : particleDistanceMm;
  const hCm = resolveTargetSpacingCm(effectivePdMm, doc.pieces.length, totalGarmentAreaCm2);

  // Collect per-(pieceId, edgeIndex) mandatory sewing split t values + sewn-edge lookup + 1:1 matched step counts!
  const pieceById = new Map<string, Pattern2DPiece>();
  for (const p of doc.pieces) pieceById.set(p.id, p);

  const mandatoryEdgeSplits = new Map<string, number[]>();
  const sewnEdgeKeys = new Set<string>();
  const registerSplit = (pieceId: string, edgeIndex: number, t: number) => {
    const key = `${pieceId}:${edgeIndex}`;
    sewnEdgeKeys.add(key);
    let list = mandatoryEdgeSplits.get(key);
    if (!list) {
      list = [0, 1];
      mandatoryEdgeSplits.set(key, list);
    }
    const clamped = Math.max(0, Math.min(1, t));
    if (!list.some(v => Math.abs(v - clamped) < 0.015)) {
      list.push(clamped);
    }
  };
  for (const seam of doc.sewingLines) {
    registerSplit(seam.a.pieceId, seam.a.edgeIndex, seam.a.tStart);
    registerSplit(seam.a.pieceId, seam.a.edgeIndex, seam.a.tEnd);
    registerSplit(seam.b.pieceId, seam.b.edgeIndex, seam.b.tStart);
    registerSplit(seam.b.pieceId, seam.b.edgeIndex, seam.b.tEnd);
  }

  // Precompute EXACT 1:1 matched subdivision counts across every sewing line pair (A <-> B)
  // so sewn vertices align 1-to-1 with zero stepped corners or 2-to-1 V-gaps!
  const matchedSubSegSteps = new Map<string, number>();
  const subSegKey = (pieceId: string, edgeIndex: number, t0: number, t1: number) =>
    `${pieceId}:${edgeIndex}:${Math.round(Math.min(t0, t1) * 1000)}:${Math.round(Math.max(t0, t1) * 1000)}`;
  const seamSpacingCm = hCm * 0.86;

  for (const seam of doc.sewingLines) {
    const pA = pieceById.get(seam.a.pieceId);
    const pB = pieceById.get(seam.b.pieceId);
    if (!pA || !pB) continue;
    const lenA = computeEdgeArcLengthCm(pA, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd, 14);
    const lenB = computeEdgeArcLengthCm(pB, seam.b.edgeIndex, seam.b.tStart, seam.b.tEnd, 14);
    const maxLen = Math.max(lenA, lenB);
    const isCurved = Boolean(pA.edgeCurves[seam.a.edgeIndex] || pB.edgeCurves[seam.b.edgeIndex]);
    const spacing = isCurved ? hCm * 0.78 : seamSpacingCm;
    const minSteps = maxLen >= 8 ? 4 : maxLen >= 3.5 ? 3 : 2;
    const targetSteps = Math.max(minSteps, Math.min(120, Math.ceil(maxLen / Math.max(0.28, spacing))));
    const keyA = subSegKey(seam.a.pieceId, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd);
    const keyB = subSegKey(seam.b.pieceId, seam.b.edgeIndex, seam.b.tStart, seam.b.tEnd);
    const shared = Math.max(
      targetSteps,
      matchedSubSegSteps.get(keyA) ?? 0,
      matchedSubSegSteps.get(keyB) ?? 0
    );
    matchedSubSegSteps.set(keyA, shared);
    matchedSubSegSteps.set(keyB, shared);
  }

  // Measurement-faithful anthropometric waistband calibration:
  // ONLY adapt an auto-drafted default waistband to a slimmer scanned GLB avatar waist when the drafted
  // 2D waistband matches the nominal default `measurements.waist` (within ±4cm). If the user explicitly
  // changed Fit Ease (tight/loose) or edited the 2D pattern width, liveWaistTailorScale stays strictly 1.0
  // so 3D physics genuinely obeys the 2D fashion pattern's exact centimeter measurements!
  let liveWaistTailorScale = 1.0;
  if (profile && profile.waistRadiusM > 0.04 && profile.hipRadiusM > profile.waistRadiusM) {
    const avatarWaistCircCm = 2 * Math.PI * profile.waistRadiusM * 100;
    const avatarHipCircCm = 2 * Math.PI * profile.hipRadiusM * 100;
    let draftedWaistCircCm = 0;
    const wbPieces = doc.pieces.filter(
      p => p.arrangementZone === 'waistband-front' || p.arrangementZone === 'waistband-back'
    );
    if (wbPieces.length >= 2) {
      for (const wb of wbPieces) {
        draftedWaistCircCm += computeEdgeArcLengthCm(wb, 0, 0, 1, 10);
      }
    } else {
      const legPieces = doc.pieces.filter(
        p =>
          p.arrangementZone === 'leg-front-left' ||
          p.arrangementZone === 'leg-front-right' ||
          p.arrangementZone === 'leg-back-left' ||
          p.arrangementZone === 'leg-back-right'
      );
      if (legPieces.length >= 4) {
        for (const lp of legPieces) {
          draftedWaistCircCm += computeEdgeArcLengthCm(lp, 0, 0, 1, 10);
        }
      }
    }
    const nominalDefaultWaistCm = (measurements.waist || 72) * 0.96;
    const isNominalAutoDraftedWaist = Math.abs(draftedWaistCircCm - nominalDefaultWaistCm) <= 4.0;
    if (draftedWaistCircCm > 25 && isNominalAutoDraftedWaist) {
      const maxAllowedWaistCm = Math.min(avatarWaistCircCm * 0.92, avatarHipCircCm * 0.80);
      if (draftedWaistCircCm > maxAllowedWaistCm) {
        liveWaistTailorScale = Math.max(0.72, Math.min(1.0, maxAllowedWaistCm / draftedWaistCircCm));
      }
    }
  }

  const allPos3D: number[] = [];
  const allPlanarRest: number[] = [];
  const allOutDirs: number[] = [];
  const allUvs: number[] = [];
  const allBaseInvMass: number[] = [];
  const allTetherTop: number[] = [];
  const allContactGrip: number[] = [];
  const allLayerOffset: number[] = [];
  const allLayerIndex: number[] = [];
  const allVertexGrainRad: number[] = [];
  const allVertexRegion: number[] = [];
  const allVertexBoneA: number[] = [];
  const allVertexBoneB: number[] = [];
  const allVertexBoneWeightA: number[] = [];
  const allVertexMaxDrift: number[] = [];
  const allIndices: number[] = [];
  const allSprings: Compiled2DTo3DSpring[] = [];
  const allDihedrals: Compiled2DTo3DDihedral[] = [];
  const seamEdgeList: number[] = [];
  const panels: GarmentPanelDescriptor[] = [];

  interface CandidateHoopSeg {
    readonly zone: 'waist' | 'neck' | 'hands' | 'feet';
    readonly ringKey: string;
    readonly u: number;
    readonly v: number;
    readonly restLen: number;
    readonly stiffness: number;
    readonly contactGrip: number;
  }
  const candidateHoopSegs: CandidateHoopSeg[] = [];

  // Map `pieceId:edgeIndex` -> ordered boundary vertices along that edge
  const edgeBoundaryMap = new Map<string, PieceBoundaryRecord[]>();
  // Map global boundary edge `minV:maxV` -> opposite interior global vertex (for cross-seam fold dihedrals)
  const globalBoundaryOppositeVert = new Map<string, number>();
  // Map global boundary edge `minV:maxV` -> index in allSprings (for elastic-gather / stay-tape scaling)
  const globalBoundarySpringIndex = new Map<string, number>();

  // Region-aware stacking rank: a standalone T-shirt or Tunic (layerIndex=1) with NO bra underneath sits directly on skin (rank 0),
  // and a T-shirt over Boxers (lower-only) ALSO gets rank 0 on the chest instead of floating 24mm off bare skin!
  const classifyBroadRegion = (p: Pattern2DPiece): 'upper' | 'lower' | 'full' => {
    const z = p.arrangementZone;
    if (
      z === 'skirt-front' ||
      z === 'skirt-back' ||
      z === 'skirt-back-left' ||
      z === 'skirt-back-right' ||
      z === 'waistband-front' ||
      z === 'waistband-back' ||
      z === 'leg-front-left' ||
      z === 'leg-front-right' ||
      z === 'leg-back-left' ||
      z === 'leg-back-right' ||
      z === 'ankle-left' ||
      z === 'ankle-right'
    ) {
      return 'lower';
    }
    if (
      z === 'bodice-front' ||
      z === 'bodice-back' ||
      z === 'bodice-back-left' ||
      z === 'bodice-back-right' ||
      z === 'jacket-front-left' ||
      z === 'jacket-front-right' ||
      z === 'jacket-back'
    ) {
      const b = getPieceLocalBoundsCm(p);
      return b.height >= 58 ? 'full' : 'upper';
    }
    return 'upper';
  };
  const pieceBroadRegion = new Map<string, 'upper' | 'lower' | 'full'>();
  const upperLayersPresent = new Set<number>();
  const lowerLayersPresent = new Set<number>();
  for (let pIdx = 0; pIdx < doc.pieces.length; pIdx++) {
    const p = doc.pieces[pIdx];
    const reg = classifyBroadRegion(p);
    pieceBroadRegion.set(p.id, reg);
    if (reg === 'upper' || reg === 'full') upperLayersPresent.add(p.layerIndex);
    if (reg === 'lower' || reg === 'full') lowerLayersPresent.add(p.layerIndex);
  }
  const effectiveLayerRankByPieceId = new Map<string, number>();
  const lowerOverlapRankByPieceId = new Map<string, number>();
  for (let pIdx = 0; pIdx < doc.pieces.length; pIdx++) {
    const p = doc.pieces[pIdx];
    const reg = pieceBroadRegion.get(p.id) ?? 'upper';
    const relevantSet =
      reg === 'upper'
        ? upperLayersPresent
        : reg === 'lower'
          ? lowerLayersPresent
          : new Set<number>([...upperLayersPresent, ...lowerLayersPresent]);
    let rank = 0;
    for (const lIdx of relevantSet) {
      if (lIdx < p.layerIndex) rank += 1;
    }
    effectiveLayerRankByPieceId.set(p.id, rank);
    // Track lower-only garments sitting underneath an upper top's hem (waistband overlap zone ONLY!)
    let lowerUnder = 0;
    if (reg === 'upper') {
      for (const lIdx of lowerLayersPresent) {
        if (lIdx < p.layerIndex && !upperLayersPresent.has(lIdx)) lowerUnder += 1;
      }
    }
    lowerOverlapRankByPieceId.set(p.id, lowerUnder);
  }

  let globalVertOffset = 0;

  for (let pIdx = 0; pIdx < doc.pieces.length; pIdx++) {
    const piece = doc.pieces[pIdx];
    const effectiveLayerRank = effectiveLayerRankByPieceId.get(piece.id) ?? 0;
    const nEdges = piece.vertices.length;
    if (nEdges < 3) continue;

    const bounds = getPieceLocalBoundsCm(piece);
    const contourPoly = samplePieceContourLocal(piece, 12);
    const localPts: Pattern2DPoint[] = [];

    // 1. Sample boundary edges preserving corner vertices, Free Sewing endpoints, and 1:1 matched seam steps!
    for (let e = 0; e < nEdges; e++) {
      const key = `${piece.id}:${e}`;
      const isSewnEdge = sewnEdgeKeys.has(key);
      const splits = [...(mandatoryEdgeSplits.get(key) ?? [0, 1])].sort((a, b) => a - b);
      const edgeRecords: PieceBoundaryRecord[] = [];

      for (let s = 0; s < splits.length - 1; s++) {
        const t0 = splits[s];
        const t1 = splits[s + 1];
        const segLen = computeEdgeArcLengthCm(piece, e, t0, t1, 12);
        const matched = matchedSubSegSteps.get(subSegKey(piece.id, e, t0, t1));
        const edgeH = piece.edgeCurves[e]
          ? hCm * 0.78
          : isSewnEdge
            ? seamSpacingCm
            : hCm * 0.90;
        const fallbackSteps = Math.max(
          piece.edgeCurves[e] ? 4 : isSewnEdge && segLen >= 4 ? 3 : 1,
          Math.min(120, Math.ceil(segLen / Math.max(0.28, edgeH)))
        );
        const steps = matched !== undefined ? matched : fallbackSteps;

        for (let k = 0; k < steps; k++) {
          const t = t0 + ((t1 - t0) * k) / steps;
          const pt = evaluateEdgePointLocal(piece, e, t);
          const localIdx = localPts.length;
          localPts.push(pt);
          edgeRecords.push({
            globalVertexIndex: globalVertOffset + localIdx,
            edgeIndex: e,
            t,
            localX: pt.x,
            localY: pt.y
          });
        }
      }
      edgeBoundaryMap.set(key, edgeRecords);
    }

    // Complete each edge's endpoint record (`t = 1` wraps to next edge's `t = 0`)
    for (let e = 0; e < nEdges; e++) {
      const key = `${piece.id}:${e}`;
      const nextKey = `${piece.id}:${(e + 1) % nEdges}`;
      const recs = edgeBoundaryMap.get(key);
      const nextRecs = edgeBoundaryMap.get(nextKey);
      if (recs && nextRecs && nextRecs.length > 0) {
        const endVert = nextRecs[0];
        recs.push({
          globalVertexIndex: endVert.globalVertexIndex,
          edgeIndex: e,
          t: 1,
          localX: endVert.localX,
          localY: endVert.localY
        });
      }
    }

    const boundaryCount = localPts.length;
    const discreteContour = localPts.slice(0, boundaryCount);

    // 2a. Seed a uniform inward seam-allowance offset ring matched to interior triangle spacing
    //     so shoulders, armholes, necklines, and seams have clean isotropic triangles with ZERO slivers!
    const seamBandOffsetCm = Math.min(hCm * 0.78, Math.max(0.42, Math.min(bounds.width, bounds.height) * 0.30));
    const seamMinBoundarySq = (seamBandOffsetCm * 0.62) * (seamBandOffsetCm * 0.62);
    const seamMinInteriorSq = (seamBandOffsetCm * 0.82) * (seamBandOffsetCm * 0.82);

    // Fast uniform 2D spatial hash for O(1) interior point proximity checks (critical at 2mm–5mm!)
    const hashCellSize = Math.max(0.35, hCm * 0.9);
    const invHashCell = 1 / hashCellSize;
    const interiorGrid = new Map<string, number[]>();
    const addToGrid = (ptIdx: number, px: number, py: number) => {
      const gx = Math.floor(px * invHashCell);
      const gy = Math.floor(py * invHashCell);
      const gKey = `${gx}:${gy}`;
      let bucket = interiorGrid.get(gKey);
      if (!bucket) {
        bucket = [];
        interiorGrid.set(gKey, bucket);
      }
      bucket.push(ptIdx);
    };
    const hasCloseInterior = (px: number, py: number, minSq: number): boolean => {
      const gx = Math.floor(px * invHashCell);
      const gy = Math.floor(py * invHashCell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = interiorGrid.get(`${gx + ox}:${gy + oy}`);
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi++) {
            const existing = localPts[bucket[bi]];
            const dxI = px - existing.x;
            const dyI = py - existing.y;
            if (dxI * dxI + dyI * dyI < minSq) return true;
          }
        }
      }
      return false;
    };

    // Compute contour signed orientation (+1 CW in +Y down -> inward normal is (-dy, +dx))
    let signedArea2 = 0;
    for (let b = 0; b < boundaryCount; b++) {
      const p0 = discreteContour[b];
      const p1 = discreteContour[(b + 1) % boundaryCount];
      signedArea2 += p0.x * p1.y - p1.x * p0.y;
    }
    const inwardSign = signedArea2 >= 0 ? 1 : -1;

    for (let b = 0; b < boundaryCount; b++) {
      const pPrev = discreteContour[(b - 1 + boundaryCount) % boundaryCount];
      const pCurr = discreteContour[b];
      const pNext = discreteContour[(b + 1) % boundaryCount];
      const tx = pNext.x - pPrev.x;
      const ty = pNext.y - pPrev.y;
      const tLen = Math.hypot(tx, ty);
      if (tLen < 1e-4) continue;
      const inX = (-ty / tLen) * inwardSign;
      const inY = (tx / tLen) * inwardSign;
      const candX = pCurr.x + inX * seamBandOffsetCm;
      const candY = pCurr.y + inY * seamBandOffsetCm;
      if (!isPointInPolygon2D(candX, candY, discreteContour)) continue;

      let ok = true;
      for (let j = 0; j < boundaryCount; j++) {
        const q0 = discreteContour[j];
        const q1 = discreteContour[(j + 1) % boundaryCount];
        if (pointToSegmentDistSq(candX, candY, q0.x, q0.y, q1.x, q1.y) < seamMinBoundarySq) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (hasCloseInterior(candX, candY, seamMinInteriorSq)) continue;
      const idx = localPts.length;
      localPts.push({ x: candX, y: candY });
      addToGrid(idx, candX, candY);
    }

    // 2b. Seed staggered equilateral interior lattice strictly inside contour with safe spacing
    const isNarrowBand = bounds.height < hCm * 3.0;
    const latticeH = isNarrowBand ? Math.min(hCm, Math.max(0.45, bounds.height * 0.44)) : hCm;
    const minDistSq = (latticeH * 0.50) * (latticeH * 0.50);
    const minExistingSq = (latticeH * 0.62) * (latticeH * 0.62);
    const rowStep = latticeH * 0.8660254;
    let rowIdx = 0;
    for (let y = bounds.minY + rowStep * 0.55; y <= bounds.maxY - rowStep * 0.4; y += rowStep) {
      const xOffset = rowIdx % 2 === 1 ? latticeH * 0.5 : 0;
      rowIdx++;
      for (let x = bounds.minX + latticeH * 0.48 + xOffset; x <= bounds.maxX - latticeH * 0.4; x += latticeH) {
        if (!isPointInPolygon2D(x, y, discreteContour)) continue;
        let tooClose = false;
        for (let b = 0; b < boundaryCount; b++) {
          const p0 = discreteContour[b];
          const p1 = discreteContour[(b + 1) % boundaryCount];
          if (pointToSegmentDistSq(x, y, p0.x, p0.y, p1.x, p1.y) < minDistSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        if (hasCloseInterior(x, y, minExistingSq)) continue;
        const idx = localPts.length;
        localPts.push({ x, y });
        addToGrid(idx, x, y);
      }
    }

    // 3. Constrained-quality Sweep-Line Bowyer-Watson Delaunay Triangulation + Laplacian relaxation!
    //    Adaptive relaxation passes keep ultra-fine 2mm–5mm garments fast while preserving equilateral quality.
    const rawTris = triangulatePolygonDelaunay2D(localPts, discreteContour);
    const relaxPasses = localPts.length > 1400 ? 1 : localPts.length > 700 ? 2 : 4;
    const localTris = relaxInteriorVertices2D(localPts, boundaryCount, discreteContour, rawTris, relaxPasses);
    const localVCount = localPts.length;

    // 4. Wrap 2D piece onto Avatar 3D surface + emit exact 2D planar rest positions & UVs
    //    ZERO hidden anchors (`baseInvMass = 1.0`) and ZERO invisible tethers (`tetherTopVertex = -1`)!
    //    Garments stay on the avatar strictly through sewn seam tension & real body collision;
    //    unsewn pieces freely fall to the floor under gravity.
    const localMappedNormals: number[] = [];

    const isWaistbandPanel =
      piece.arrangementZone === 'waistband-front' || piece.arrangementZone === 'waistband-back';
    const isDedicatedBandPanel =
      isWaistbandPanel ||
      piece.arrangementZone === 'neck-band' ||
      piece.arrangementZone === 'cuff-left' ||
      piece.arrangementZone === 'cuff-right' ||
      piece.arrangementZone === 'ankle-left' ||
      piece.arrangementZone === 'ankle-right';
    // Derive elastic band FEM rest scaling strictly from the piece's own configured edgeFinishes
    // so disabling elastic or altering elasticRatioPct faithfully respects the 2D pattern's exact width!
    let activeBandElasticRatio = 1.0;
    if (isDedicatedBandPanel && piece.edgeFinishes) {
      for (const fin of Object.values(piece.edgeFinishes)) {
        if (fin && fin.elasticEnabled && fin.elasticStrength > 0) {
          const r = Math.max(0.55, Math.min(1.0, fin.elasticRatioPct / 100));
          if (r < activeBandElasticRatio) activeBandElasticRatio = r;
        }
      }
    }
    const bandPlanarScaleX = isWaistbandPanel
      ? liveWaistTailorScale * activeBandElasticRatio
      : isDedicatedBandPanel
        ? activeBandElasticRatio
        : 1.0;
    const pieceMidXCm = bounds.minX + bounds.width * 0.5;

    const t3d = piece.transform3D;
    const hasT3d =
      t3d &&
      (Math.abs(t3d.offsetX) > 1e-5 ||
        Math.abs(t3d.offsetY) > 1e-5 ||
        Math.abs(t3d.offsetZ) > 1e-5 ||
        Math.abs(t3d.rotXDeg) > 1e-4 ||
        Math.abs(t3d.rotYDeg) > 1e-4 ||
        Math.abs(t3d.rotZDeg) > 1e-4 ||
        Math.abs(t3d.scaleX - 1) > 1e-4 ||
        Math.abs(t3d.scaleY - 1) > 1e-4);
    const scaleX3d = t3d ? Math.max(0.25, Math.min(3.0, t3d.scaleX)) : 1.0;
    const scaleY3d = t3d ? Math.max(0.25, Math.min(3.0, t3d.scaleY)) : 1.0;
    const pieceMidYCm = bounds.minY + bounds.height * 0.5;
    const piece3DStart = allPos3D.length;

    const lowerOverlapRank = lowerOverlapRankByPieceId.get(piece.id) ?? 0;
    const overlapWaistY = profile?.waistY ?? 1.04;
    for (let i = 0; i < localVCount; i++) {
      const pt = localPts[i];
      const mapped = map2DPointToAvatar3D(
        piece,
        pt.x,
        pt.y,
        bounds,
        contourPoly,
        profile,
        measurements,
        arrangedExploded,
        effectiveLayerRank
      );
      // Localized waist-overlap lift ONLY where a higher-layer top drapes over a lower-layer waistband (chest stays 0mm!)
      const waistOverlapT =
        lowerOverlapRank > 0
          ? Math.max(0, Math.min(1, (overlapWaistY + 0.068 - mapped.y) / 0.048))
          : 0;
      const waistOverClearM = waistOverlapT * Math.min(2, lowerOverlapRank) * 0.0065;
      const outMag = Math.hypot(mapped.outX, mapped.outZ);
      const liftX = waistOverClearM > 0 && outMag > 1e-4 ? (mapped.outX / outMag) * waistOverClearM : 0;
      const liftZ = waistOverClearM > 0 && outMag > 1e-4 ? (mapped.outZ / outMag) * waistOverClearM : 0;
      allPos3D.push(mapped.x + liftX, mapped.y, mapped.z + liftZ);
      // True flat 2D rest coords in meters (shifted by panel index so panels never collide in flat space)
      const restLocalXCm =
        pieceMidXCm + (pt.x - pieceMidXCm) * bandPlanarScaleX * scaleX3d;
      const restLocalYCm =
        pieceMidYCm + (pt.y - pieceMidYCm) * scaleY3d;
      allPlanarRest.push(restLocalXCm / 100 + pIdx * 2.0, -restLocalYCm / 100, 0);
      allOutDirs.push(mapped.outX, mapped.outZ);
      localMappedNormals.push(mapped.normalX, mapped.normalY, mapped.normalZ);

      const u = (pt.x - bounds.minX) / Math.max(1e-3, bounds.width);
      const v = 1 - (pt.y - bounds.minY) / Math.max(1e-3, bounds.height);
      allUvs.push(u, v);

      allBaseInvMass.push(1.0);
      allTetherTop.push(-1);
      allLayerOffset.push(effectiveLayerRank * 0.0042 + waistOverClearM);
      allLayerIndex.push(Math.max(0, Math.min(255, Math.round(piece.layerIndex ?? 0))));

      // Assign exact anatomical region & 2-bone LBS weights for coaxial limb alignment & walking follow-through!
      const zName = piece.arrangementZone;
      const my = mapped.y;
      const profWaistY = profile?.waistY ?? 1.04;
      const profBustY = profile?.bustY ?? 1.24;
      const profCollarY = profile?.collarY ?? 1.41;
      const profHipY = profile?.hipY ?? 0.86;
      const profKneeY = profile?.kneeY ?? 0.50;
      let vReg: number = GARMENT_REGION.PELVIS;
      let vBoneA: number = GARMENT_BONE.WAIST;
      let vBoneB: number = GARMENT_BONE.BUST;
      let vWeightA = 1.0;

      if (zName === 'sleeve-left' || zName === 'cuff-left') {
        vReg = GARMENT_REGION.LEFT_ARM;
        const shY = profile?.limbSegments?.leftArm?.a[1] ?? (profBustY + 0.13);
        const elY = profile?.limbSegments?.leftArm?.b[1] ?? (profBustY - 0.11);
        if (zName === 'cuff-left' || my <= elY - 0.04) {
          vBoneA = GARMENT_BONE.LEFT_FOREARM;
          vBoneB = GARMENT_BONE.LEFT_ARM;
          vWeightA = 1.0;
        } else if (my < elY + 0.04) {
          const tEl = (my - (elY - 0.04)) / 0.08;
          vBoneA = GARMENT_BONE.LEFT_ARM;
          vBoneB = GARMENT_BONE.LEFT_FOREARM;
          vWeightA = Math.max(0, Math.min(1, tEl));
        } else if (my > shY - 0.03) {
          const tSh = Math.max(0, Math.min(1, (my - (shY - 0.03)) / 0.07));
          vBoneA = GARMENT_BONE.LEFT_ARM;
          vBoneB = GARMENT_BONE.BUST;
          vWeightA = 1.0 - tSh * 0.45;
        } else {
          vBoneA = GARMENT_BONE.LEFT_ARM;
          vBoneB = GARMENT_BONE.LEFT_FOREARM;
          vWeightA = 1.0;
        }
      } else if (zName === 'sleeve-right' || zName === 'cuff-right') {
        vReg = GARMENT_REGION.RIGHT_ARM;
        const shY = profile?.limbSegments?.rightArm?.a[1] ?? (profBustY + 0.13);
        const elY = profile?.limbSegments?.rightArm?.b[1] ?? (profBustY - 0.11);
        if (zName === 'cuff-right' || my <= elY - 0.04) {
          vBoneA = GARMENT_BONE.RIGHT_FOREARM;
          vBoneB = GARMENT_BONE.RIGHT_ARM;
          vWeightA = 1.0;
        } else if (my < elY + 0.04) {
          const tEl = (my - (elY - 0.04)) / 0.08;
          vBoneA = GARMENT_BONE.RIGHT_ARM;
          vBoneB = GARMENT_BONE.RIGHT_FOREARM;
          vWeightA = Math.max(0, Math.min(1, tEl));
        } else if (my > shY - 0.03) {
          const tSh = Math.max(0, Math.min(1, (my - (shY - 0.03)) / 0.07));
          vBoneA = GARMENT_BONE.RIGHT_ARM;
          vBoneB = GARMENT_BONE.BUST;
          vWeightA = 1.0 - tSh * 0.45;
        } else {
          vBoneA = GARMENT_BONE.RIGHT_ARM;
          vBoneB = GARMENT_BONE.RIGHT_FOREARM;
          vWeightA = 1.0;
        }
      } else if (zName === 'leg-front-left' || zName === 'leg-back-left' || zName === 'ankle-left') {
        const hipJointY = profile?.limbSegments?.leftThigh?.a[1] ?? profHipY;
        const kneeJointY = profile?.limbSegments?.leftThigh?.b[1] ?? profKneeY;
        if (zName === 'ankle-left' || my <= kneeJointY - 0.05) {
          vReg = GARMENT_REGION.LEFT_LEG;
          vBoneA = GARMENT_BONE.LEFT_SHIN;
          vBoneB = GARMENT_BONE.LEFT_THIGH;
          vWeightA = 1.0;
        } else if (my < kneeJointY + 0.05) {
          const tKn = (my - (kneeJointY - 0.05)) / 0.10;
          vReg = GARMENT_REGION.LEFT_LEG;
          vBoneA = GARMENT_BONE.LEFT_THIGH;
          vBoneB = GARMENT_BONE.LEFT_SHIN;
          vWeightA = Math.max(0, Math.min(1, tKn));
        } else if (my < hipJointY - 0.01) {
          vReg = GARMENT_REGION.LEFT_LEG;
          const tHip = Math.max(0, Math.min(1, (hipJointY - 0.01 - my) / 0.10));
          vBoneA = GARMENT_BONE.LEFT_THIGH;
          vBoneB = GARMENT_BONE.WAIST;
          vWeightA = 0.55 + tHip * 0.45;
        } else {
          vReg = GARMENT_REGION.PELVIS;
          const tPel = Math.max(0, Math.min(1, (my - (hipJointY - 0.01)) / Math.max(0.06, profWaistY - hipJointY + 0.01)));
          vBoneA = GARMENT_BONE.WAIST;
          vBoneB = GARMENT_BONE.LEFT_THIGH;
          vWeightA = 0.45 + tPel * 0.55;
        }
      } else if (zName === 'leg-front-right' || zName === 'leg-back-right' || zName === 'ankle-right') {
        const hipJointY = profile?.limbSegments?.rightThigh?.a[1] ?? profHipY;
        const kneeJointY = profile?.limbSegments?.rightThigh?.b[1] ?? profKneeY;
        if (zName === 'ankle-right' || my <= kneeJointY - 0.05) {
          vReg = GARMENT_REGION.RIGHT_LEG;
          vBoneA = GARMENT_BONE.RIGHT_SHIN;
          vBoneB = GARMENT_BONE.RIGHT_THIGH;
          vWeightA = 1.0;
        } else if (my < kneeJointY + 0.05) {
          const tKn = (my - (kneeJointY - 0.05)) / 0.10;
          vReg = GARMENT_REGION.RIGHT_LEG;
          vBoneA = GARMENT_BONE.RIGHT_THIGH;
          vBoneB = GARMENT_BONE.RIGHT_SHIN;
          vWeightA = Math.max(0, Math.min(1, tKn));
        } else if (my < hipJointY - 0.01) {
          vReg = GARMENT_REGION.RIGHT_LEG;
          const tHip = Math.max(0, Math.min(1, (hipJointY - 0.01 - my) / 0.10));
          vBoneA = GARMENT_BONE.RIGHT_THIGH;
          vBoneB = GARMENT_BONE.WAIST;
          vWeightA = 0.55 + tHip * 0.45;
        } else {
          vReg = GARMENT_REGION.PELVIS;
          const tPel = Math.max(0, Math.min(1, (my - (hipJointY - 0.01)) / Math.max(0.06, profWaistY - hipJointY + 0.01)));
          vBoneA = GARMENT_BONE.WAIST;
          vBoneB = GARMENT_BONE.RIGHT_THIGH;
          vWeightA = 0.45 + tPel * 0.55;
        }
      } else if (
        zName === 'bodice-front' ||
        zName === 'bodice-back' ||
        zName === 'jacket-front-left' ||
        zName === 'jacket-front-right' ||
        zName === 'jacket-back' ||
        zName === 'neck-band'
      ) {
        if (my < profWaistY - 0.025) {
          // Lower part of long dresses / Caftan robes: PELVIS region so it collides with BOTH legs while walking!
          vReg = GARMENT_REGION.PELVIS;
          vBoneA = GARMENT_BONE.WAIST;
          vBoneB = GARMENT_BONE.BUST;
          vWeightA = 1.0;
        } else {
          vReg = piece.layerIndex >= 2 ? GARMENT_REGION.JACKET_TORSO : GARMENT_REGION.TORSO;
          if (zName === 'neck-band' || my >= profCollarY - 0.03) {
            vBoneA = GARMENT_BONE.COLLAR;
            vBoneB = GARMENT_BONE.BUST;
            vWeightA = 0.72;
          } else if (my >= profBustY - 0.03) {
            vBoneA = GARMENT_BONE.BUST;
            vBoneB = GARMENT_BONE.COLLAR;
            vWeightA = 0.85;
          } else {
            const tTorso = Math.max(0, Math.min(1, (my - (profWaistY - 0.025)) / Math.max(0.08, profBustY - profWaistY)));
            vBoneA = GARMENT_BONE.BUST;
            vBoneB = GARMENT_BONE.WAIST;
            vWeightA = tTorso;
          }
        }
      } else {
        // Waistbands, skirts, custom panels
        vReg = GARMENT_REGION.PELVIS;
        vBoneA = GARMENT_BONE.WAIST;
        vBoneB = GARMENT_BONE.BUST;
        vWeightA = 1.0;
      }

      // Non-touching limb safety leash: keeps fast-swinging sleeves & fitted trouser legs coaxial with limbs
      // during catwalk strides while leaving skirts, caftans, dresses, bodices & wide palazzo trousers 100% free (0)!
      let vMaxDrift = 0;
      if (vReg === GARMENT_REGION.LEFT_ARM || vReg === GARMENT_REGION.RIGHT_ARM) {
        vMaxDrift = bounds.width > 40 ? 0.072 : 0.048;
      } else if (vReg === GARMENT_REGION.LEFT_LEG || vReg === GARMENT_REGION.RIGHT_LEG) {
        const isFittedStockingTube = piece.customHeightM !== undefined;
        vMaxDrift = isFittedStockingTube ? 0.024 : bounds.width > 34 ? 0 : 0.078;
      }

      allVertexRegion.push(vReg);
      allVertexBoneA.push(vBoneA);
      allVertexBoneB.push(vBoneB);
      allVertexBoneWeightA.push(vWeightA);
      allVertexMaxDrift.push(vMaxDrift);
    }

    if (hasT3d && t3d && localVCount > 0) {
      let cx3 = 0;
      let cy3 = 0;
      let cz3 = 0;
      for (let i = 0; i < localVCount; i++) {
        const base = piece3DStart + i * 3;
        cx3 += allPos3D[base];
        cy3 += allPos3D[base + 1];
        cz3 += allPos3D[base + 2];
      }
      cx3 /= localVCount;
      cy3 /= localVCount;
      cz3 /= localVCount;

      const rx = (t3d.rotXDeg * Math.PI) / 180;
      const ry = (t3d.rotYDeg * Math.PI) / 180;
      const rz = (t3d.rotZDeg * Math.PI) / 180;
      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const cosZ = Math.cos(rz);
      const sinZ = Math.sin(rz);

      for (let i = 0; i < localVCount; i++) {
        const base = piece3DStart + i * 3;
        let dx = (allPos3D[base] - cx3) * scaleX3d;
        let dy = (allPos3D[base + 1] - cy3) * scaleY3d;
        let dz = (allPos3D[base + 2] - cz3) * scaleX3d;

        // Rotate X -> Y -> Z
        const y1 = dy * cosX - dz * sinX;
        const z1 = dy * sinX + dz * cosX;
        dy = y1;
        dz = z1;

        const x2 = dx * cosY + dz * sinY;
        const z2 = -dx * sinY + dz * cosY;
        dx = x2;
        dz = z2;

        const x3 = dx * cosZ - dy * sinZ;
        const y3 = dx * sinZ + dy * cosZ;
        dx = x3;
        dy = y3;

        allPos3D[base] = cx3 + dx + t3d.offsetX;
        allPos3D[base + 1] = cy3 + dy + t3d.offsetY;
        allPos3D[base + 2] = cz3 + dz + t3d.offsetZ;
      }
    }

    // Build quick lookup from local boundary segment (a -> b) to piece edgeIndex for Edge Finishes
    const localBoundaryEdgeIndex = new Map<string, number>();
    const localBoundaryVertFinishes = new Map<number, Pattern2DEdgeFinish>();
    if (piece.edgeFinishes) {
      for (const [eStr, fin] of Object.entries(piece.edgeFinishes)) {
        const eIdx = Number(eStr);
        const recs = edgeBoundaryMap.get(`${piece.id}:${eIdx}`);
        if (!recs || recs.length < 2) continue;
        for (let r = 0; r < recs.length; r++) {
          const lv = recs[r].globalVertexIndex - globalVertOffset;
          const prevFin = localBoundaryVertFinishes.get(lv);
          if (!prevFin || fin.contactGrip > prevFin.contactGrip || fin.elasticStrength > prevFin.elasticStrength) {
            localBoundaryVertFinishes.set(lv, fin);
          }
          if (r + 1 < recs.length) {
            const lvNext = recs[r + 1].globalVertexIndex - globalVertOffset;
            const lo = lv < lvNext ? lv : lvNext;
            const hi = lv < lvNext ? lvNext : lv;
            localBoundaryEdgeIndex.set(`${lo}:${hi}`, eIdx);
          }
        }
      }
    }

    // 5. Auto-orient triangle winding strictly OUTWARD in 3D, then honor user's `piece.flippedNormal`!
    let outwardWindingScore = 0;
    for (let t = 0; t < localTris.length; t += 3) {
      const a = localTris[t];
      const b = localTris[t + 1];
      const c = localTris[t + 2];
      const ga = (globalVertOffset + a) * 3;
      const gb = (globalVertOffset + b) * 3;
      const gc = (globalVertOffset + c) * 3;
      const abx = allPos3D[gb] - allPos3D[ga];
      const aby = allPos3D[gb + 1] - allPos3D[ga + 1];
      const abz = allPos3D[gb + 2] - allPos3D[ga + 2];
      const acx = allPos3D[gc] - allPos3D[ga];
      const acy = allPos3D[gc + 1] - allPos3D[ga + 1];
      const acz = allPos3D[gc + 2] - allPos3D[ga + 2];
      const cnx = aby * acz - abz * acy;
      const cny = abz * acx - abx * acz;
      const cnz = abx * acy - aby * acx;
      const refNx = localMappedNormals[a * 3] + localMappedNormals[b * 3] + localMappedNormals[c * 3];
      const refNy = localMappedNormals[a * 3 + 1] + localMappedNormals[b * 3 + 1] + localMappedNormals[c * 3 + 1];
      const refNz = localMappedNormals[a * 3 + 2] + localMappedNormals[b * 3 + 2] + localMappedNormals[c * 3 + 2];
      outwardWindingScore += cnx * refNx + cny * refNy + cnz * refNz;
    }
    const invertWinding = (outwardWindingScore < 0) !== Boolean(piece.flippedNormal);

    // 6. Build unique structural edges & shared-edge dihedral bending constraints from triangles!
    interface SharedEdgeInfo {
      readonly a: number;
      readonly b: number;
      opp1: number;
      opp2: number;
      readonly isBoundary: boolean;
    }
    const edgeTable = new Map<string, SharedEdgeInfo>();
    const registerTriEdge = (u: number, v: number, opp: number) => {
      const a = u < v ? u : v;
      const b = u < v ? v : u;
      const key = `${a}:${b}`;
      const existing = edgeTable.get(key);
      if (existing) {
        existing.opp2 = opp;
      } else {
        const isBoundary =
          a < boundaryCount &&
          b < boundaryCount &&
          (Math.abs(a - b) === 1 || (a === 0 && b === boundaryCount - 1));
        edgeTable.set(key, { a, b, opp1: opp, opp2: -1, isBoundary });
      }
    };

    for (let t = 0; t < localTris.length; t += 3) {
      const a = localTris[t];
      const b = invertWinding ? localTris[t + 2] : localTris[t + 1];
      const c = invertWinding ? localTris[t + 1] : localTris[t + 2];
      allIndices.push(globalVertOffset + a, globalVertOffset + b, globalVertOffset + c);
      registerTriEdge(a, b, c);
      registerTriEdge(b, c, a);
      registerTriEdge(c, a, b);
    }

    // Track per-piece global contact grip (1.0 normal cloth, up to 2.35 on finished contact edges)
    const pieceContactGrip = new Float32Array(localVCount);
    pieceContactGrip.fill(1.0);
    for (const [lv, fin] of localBoundaryVertFinishes.entries()) {
      const grip = 1.0 + Math.max(0, Math.min(100, fin.contactGrip)) * 0.0135;
      if (grip > pieceContactGrip[lv]) {
        pieceContactGrip[lv] = grip;
      }
    }

    const pieceGrainRad = (((piece.grainAngleDeg ?? 0) * Math.PI) / 180);
    const cosGrain = Math.cos(pieceGrainRad);
    const sinGrain = Math.sin(pieceGrainRad);

    // Map global boundary edge key -> opposite interior global vertex (for cross-seam fold dihedrals!)
    for (const edge of edgeTable.values()) {
      if (edge.isBoundary && edge.opp1 >= 0) {
        const ga = globalVertOffset + edge.a;
        const gb = globalVertOffset + edge.b;
        const gKey = ga < gb ? `${ga}:${gb}` : `${gb}:${ga}`;
        globalBoundaryOppositeVert.set(gKey, globalVertOffset + edge.opp1);
      }

      const pa = localPts[edge.a];
      const pb = localPts[edge.b];
      const dx2 = (pb.x - pa.x) / 100;
      const dy2 = (pb.y - pa.y) / 100;
      let restLen = Math.max(1e-4, Math.hypot(dx2, dy2));
      const absDx = Math.abs(dx2);
      const absDy = Math.abs(dy2);
      // Classify warp/weft/shear in the piece's grainline-aligned material frame
      const gDx = dx2 * cosGrain + dy2 * sinGrain;
      const gDy = -dx2 * sinGrain + dy2 * cosGrain;
      const absGx = Math.abs(gDx);
      const absGy = Math.abs(gDy);
      const kind: Compiled2DTo3DSpring['kind'] = edge.isBoundary
        ? 'seam'
        : absGy > absGx * 1.4
          ? 'warp'
          : absGx > absGy * 1.4
            ? 'weft'
            : 'shear';

      let stiffnessScale = 1.0;
      let isStayTape = false;
      const isWaistbandPiece =
        piece.arrangementZone === 'waistband-front' || piece.arrangementZone === 'waistband-back';
      const isDedicatedBandPiece =
        isWaistbandPiece ||
        piece.arrangementZone === 'neck-band' ||
        piece.arrangementZone === 'cuff-left' ||
        piece.arrangementZone === 'cuff-right' ||
        piece.arrangementZone === 'ankle-left' ||
        piece.arrangementZone === 'ankle-right';

      // Apply Edge Finish elastic contraction, live-avatar waistband sizing, & structural fold reinforcement!
      if (edge.isBoundary) {
        const bKey = edge.a < edge.b ? `${edge.a}:${edge.b}` : `${edge.b}:${edge.a}`;
        const pieceEdgeIdx = localBoundaryEdgeIndex.get(bKey);
        const fin = pieceEdgeIdx !== undefined ? piece.edgeFinishes?.[pieceEdgeIdx] : undefined;
        if (fin) {
          if (fin.elasticEnabled && fin.elasticStrength > 0) {
            const ratio = Math.max(0.55, Math.min(1.0, fin.elasticRatioPct / 100));
            const tailorFit = fin.preset === 'waist-hip-elastic' ? liveWaistTailorScale : 1.0;
            restLen = Math.max(1e-4, restLen * ratio * tailorFit);
            stiffnessScale = Math.max(stiffnessScale, 1.4 + (fin.elasticStrength / 100) * 3.8);
            if (fin.elasticStrength >= 75) {
              isStayTape = true;
            }
          }
          if (fin.foldEnabled && fin.foldStrength > 0) {
            // Double-folded hem/cuff adds tensile reinforcement along the hem line
            stiffnessScale = Math.max(stiffnessScale, 1.2 + (fin.foldStrength / 100) * 1.4);
          }
        }
        if (isDedicatedBandPiece && absDx > absDy * 0.85) {
          // Interfaced / ribbed band resists circumferential stretch so closed bands hold naturally!
          stiffnessScale = Math.max(stiffnessScale, isWaistbandPiece ? 5.6 : 4.4);
          isStayTape = true;
        }

        // Register candidate boundary segments for Closed-Loop Topological Band Hoop compilation!
        let hoopZone: 'waist' | 'neck' | 'hands' | 'feet' | null = null;
        if (fin && fin.elasticEnabled && fin.elasticStrength >= 35) {
          if (fin.preset === 'waist-hip-elastic') hoopZone = 'waist';
          else if (fin.preset === 'neck-band') hoopZone = 'neck';
          else if (fin.preset === 'wrist-cuff') hoopZone = 'hands';
          else if (fin.preset === 'ankle-foot-cuff') hoopZone = 'feet';
        }
        if (!hoopZone && isDedicatedBandPiece && absDx > absDy * 0.85) {
          if (isWaistbandPiece) hoopZone = 'waist';
          else if (piece.arrangementZone === 'neck-band') hoopZone = 'neck';
          else if (piece.arrangementZone === 'cuff-left' || piece.arrangementZone === 'cuff-right') hoopZone = 'hands';
          else hoopZone = 'feet';
        }
        if (hoopZone && absDx > absDy * 0.45) {
          const avgLocalY = (pa.y + pb.y) * 0.5;
          const isStockingLegTube =
            piece.customHeightM !== undefined &&
            (piece.arrangementZone === 'leg-front-left' ||
              piece.arrangementZone === 'leg-front-right' ||
              piece.arrangementZone === 'leg-back-left' ||
              piece.arrangementZone === 'leg-back-right');
          const rimTag =
            isDedicatedBandPiece || isStockingLegTube
              ? avgLocalY <= bounds.minY + bounds.height * 0.5
                ? 'top'
                : 'bot'
              : 'edge';
          const sideTag =
            piece.arrangementZone === 'cuff-left' || piece.arrangementZone === 'sleeve-left' || piece.arrangementZone === 'ankle-left' || piece.arrangementZone === 'leg-front-left' || piece.arrangementZone === 'leg-back-left'
              ? 'L'
              : piece.arrangementZone === 'cuff-right' || piece.arrangementZone === 'sleeve-right' || piece.arrangementZone === 'ankle-right' || piece.arrangementZone === 'leg-front-right' || piece.arrangementZone === 'leg-back-right'
                ? 'R'
                : 'C';
          const hoopStiff = fin
            ? Math.max(0.45, Math.min(0.95, 0.42 + (fin.elasticStrength / 100) * 0.52))
            : isWaistbandPiece
              ? 0.92
              : 0.78;
          const hoopGrip = fin
            ? 1.0 + Math.max(0, Math.min(100, fin.contactGrip)) * 0.014
            : isWaistbandPiece
              ? 2.35
              : 2.05;
          candidateHoopSegs.push({
            zone: hoopZone,
            ringKey: `${hoopZone}:${sideTag}:${rimTag}:${piece.layerIndex}`,
            u: globalVertOffset + edge.a,
            v: globalVertOffset + edge.b,
            restLen,
            stiffness: hoopStiff,
            contactGrip: hoopGrip
          });
        }
      } else {
        // Interfaced horizontal weft & upright warp inside band panels reinforces hoop & upright stability (zero fake pins!)
        if (isDedicatedBandPanel && absDx > absDy * 0.7) {
          restLen = Math.max(1e-4, restLen * bandPlanarScaleX);
          stiffnessScale = Math.max(stiffnessScale, isWaistbandPiece ? 4.4 : 3.4);
          isStayTape = true;
        } else if (isWaistbandPiece && absDy >= absDx * 0.65) {
          // Interfaced waistband stays crisp and upright (4.8cm tall) instead of rolling or buckling downward
          stiffnessScale = Math.max(stiffnessScale, 3.2);
          isStayTape = true;
        }
        // Gentle 1-ring transition easing & contact-grip spread into cuff/hem band interior!
        const finA = localBoundaryVertFinishes.get(edge.a);
        const finB = localBoundaryVertFinishes.get(edge.b);
        const adjFin = finA ?? finB;
        if (adjFin) {
          const bandM = Math.max(0.008, adjFin.foldWidthMm / 1000);
          if (restLen <= bandM * 2.5) {
            if (finA && !finB) {
              pieceContactGrip[edge.b] = Math.max(
                pieceContactGrip[edge.b],
                1.0 + Math.max(0, Math.min(100, adjFin.contactGrip)) * 0.011
              );
            } else if (finB && !finA) {
              pieceContactGrip[edge.a] = Math.max(
                pieceContactGrip[edge.a],
                1.0 + Math.max(0, Math.min(100, adjFin.contactGrip)) * 0.011
              );
            }
            if (adjFin.elasticEnabled && adjFin.elasticRatioPct < 98 && adjFin.elasticStrength > 0) {
              const easeRatio = 1.0 - (1.0 - adjFin.elasticRatioPct / 100) * 0.38;
              restLen = Math.max(1e-4, restLen * easeRatio);
              if (adjFin.preset === 'waist-hip-elastic') {
                stiffnessScale = Math.max(stiffnessScale, 2.4);
              }
            }
          }
        }
      }

      // Propagate full contact grip across dedicated physical band panels (waistband, neck rib, wrist/ankle cuffs)
      if (isDedicatedBandPiece) {
        const minBandGrip = isWaistbandPiece ? 2.35 : 2.1;
        pieceContactGrip[edge.a] = Math.max(pieceContactGrip[edge.a], minBandGrip);
        pieceContactGrip[edge.b] = Math.max(pieceContactGrip[edge.b], minBandGrip);
      }

      const spIdx = allSprings.length;
      allSprings.push({
        a: globalVertOffset + edge.a,
        b: globalVertOffset + edge.b,
        restLength: restLen,
        kind,
        stiffnessScale: stiffnessScale !== 1.0 ? stiffnessScale : undefined,
        isStayTape: isStayTape || undefined
      });
      if (edge.isBoundary) {
        const ga = globalVertOffset + edge.a;
        const gb = globalVertOffset + edge.b;
        globalBoundarySpringIndex.set(ga < gb ? `${ga}:${gb}` : `${gb}:${ga}`, spIdx);
        seamEdgeList.push(ga, gb);
      }

      // Interior edge shared by 2 triangles -> exact Dihedral Bend + Bend Distance Spring!
      if (edge.opp1 >= 0 && edge.opp2 >= 0) {
        const p3 = localPts[edge.opp1];
        const p4 = localPts[edge.opp2];
        const bendRest = Math.max(1e-4, Math.hypot(p4.x - p3.x, p4.y - p3.y) / 100);
        // Hinge axis parallel to warp (absGy >= absGx) bends the fabric across the weft direction
        const isWeftBend = absGy >= absGx;

        // If this interior hinge runs adjacent to a folded hem / cuff finish OR an authored Internal Fold Line,
        // reinforce its fold angle & stiffness so creases genuinely fold in 3D XPBD physics!
        const foldFin =
          localBoundaryVertFinishes.get(edge.a) ??
          localBoundaryVertFinishes.get(edge.b) ??
          localBoundaryVertFinishes.get(edge.opp1) ??
          localBoundaryVertFinishes.get(edge.opp2);
        let dihStiffScale: number | undefined;
        let dihRestAngleRad: number | undefined;
        if (foldFin && foldFin.foldEnabled && foldFin.foldStrength > 0) {
          const fStr = Math.max(0, Math.min(1, foldFin.foldStrength / 100));
          dihStiffScale = 1.0 + fStr * 2.4;
          const devDeg = 180 - Math.max(0, Math.min(360, foldFin.foldAngleDeg));
          dihRestAngleRad = ((devDeg * Math.PI) / 180) * 0.35 * fStr;
        }

        const pieceInternalFolds = (doc.internalLines ?? []).filter(
          l => l.pieceId === piece.id && l.kind === 'fold' && l.foldStrength > 0
        );
        if (pieceInternalFolds.length > 0) {
          const midX = (pa.x + pb.x) * 0.5;
          const midY = (pa.y + pb.y) * 0.5;
          const proxThresholdSq = Math.max(2.2, hCm * 0.72) ** 2;
          for (const fLine of pieceInternalFolds) {
            if (pointToSegmentDistSq(midX, midY, fLine.x1, fLine.y1, fLine.x2, fLine.y2) <= proxThresholdSq) {
              const fStr = Math.max(0.1, Math.min(1, fLine.foldStrength / 100));
              const devDeg = 180 - Math.max(0, Math.min(180, fLine.foldAngleDeg));
              const lineRestRad = ((devDeg * Math.PI) / 180) * 0.65 * fStr;
              const lineStiff = 1.6 + fStr * 3.2;
              dihRestAngleRad =
                dihRestAngleRad !== undefined ? (dihRestAngleRad + lineRestRad) * 0.5 : lineRestRad;
              dihStiffScale = Math.max(dihStiffScale ?? 1.0, lineStiff);
            }
          }
        }

        allSprings.push({
          a: globalVertOffset + edge.opp1,
          b: globalVertOffset + edge.opp2,
          restLength: bendRest,
          kind: isWeftBend ? 'bend-weft' : 'bend-warp',
          stiffnessScale: dihStiffScale
        });
        allDihedrals.push({
          p1: globalVertOffset + edge.a,
          p2: globalVertOffset + edge.b,
          p3: globalVertOffset + edge.opp1,
          p4: globalVertOffset + edge.opp2,
          orientation: isWeftBend ? 'weft' : 'warp',
          restAngleRad: dihRestAngleRad,
          stiffnessScale: dihStiffScale
        });
      }
    }

    for (let i = 0; i < localVCount; i++) {
      allContactGrip.push(pieceContactGrip[i]);
      allVertexGrainRad.push(pieceGrainRad);
    }

    const hasPieceMaterialOverride = Boolean(
      piece.fabricId || piece.colorHex || piece.printFinish || piece.topstitchHex
    );
    panels.push({
      pieceId: piece.id,
      pieceCode: piece.code,
      name: piece.name,
      vertexStart: globalVertOffset,
      vertexCount: localVCount,
      triangleStart: (allIndices.length - localTris.length) / 3,
      triangleCount: localTris.length / 3,
      colorHex: piece.colorHex ?? piece.fillHex,
      layerIndex: piece.layerIndex,
      garmentInstanceId: piece.garmentInstanceId,
      materialKey: hasPieceMaterialOverride ? `piece:${piece.id}` : piece.garmentInstanceId
    });

    globalVertOffset += localVCount;
  }

  // 5b. Real Surface-Sewn 3D Pockets & Patches (placed flush on host panel surface + 3-sided XPBD sewing + open top mouth!)
  const sewingPairs: Compiled2DTo3DSewingPair[] = [];
  const sewingThreadEdgeList: number[] = [];
  const surfacePocketStitchAnchors: CompiledFeature3DAnchor[] = [];
  const panelByPieceIdEarly = new Map(panels.map(p => [p.pieceId, p]));
  const pieceIdxByIdEarly = new Map(doc.pieces.map((p, idx) => [p.id, idx]));

  for (let pIdx = 0; pIdx < doc.pieces.length; pIdx++) {
    const piece = doc.pieces[pIdx];
    const hostSpec = piece.surfaceSewnHost;
    if (!hostSpec) continue;
    const hostPanel = panelByPieceIdEarly.get(hostSpec.hostPieceId);
    const pocketPanel = panelByPieceIdEarly.get(piece.id);
    const hostIdx = pieceIdxByIdEarly.get(hostSpec.hostPieceId);
    if (!hostPanel || !pocketPanel || hostIdx === undefined || hostPanel.vertexCount < 3) continue;

    // Compute smooth outward normals on hostPanel from its compiled triangles
    const hStart = hostPanel.vertexStart;
    const hCount = hostPanel.vertexCount;
    const hostNormals = new Float32Array(hCount * 3);
    const hTriStart = hostPanel.triangleStart * 3;
    const hTriEnd = hTriStart + hostPanel.triangleCount * 3;
    for (let t = hTriStart; t < hTriEnd; t += 3) {
      const a = allIndices[t];
      const b = allIndices[t + 1];
      const c = allIndices[t + 2];
      const a3 = a * 3;
      const b3 = b * 3;
      const c3 = c * 3;
      const abx = allPos3D[b3] - allPos3D[a3];
      const aby = allPos3D[b3 + 1] - allPos3D[a3 + 1];
      const abz = allPos3D[b3 + 2] - allPos3D[a3 + 2];
      const acx = allPos3D[c3] - allPos3D[a3];
      const acy = allPos3D[c3 + 1] - allPos3D[a3 + 1];
      const acz = allPos3D[c3 + 2] - allPos3D[a3 + 2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      for (const gv of [a, b, c]) {
        const lv = gv - hStart;
        if (lv >= 0 && lv < hCount) {
          hostNormals[lv * 3] += nx;
          hostNormals[lv * 3 + 1] += ny;
          hostNormals[lv * 3 + 2] += nz;
        }
      }
    }
    for (let i = 0; i < hCount; i++) {
      const i3 = i * 3;
      const nLen = Math.hypot(hostNormals[i3], hostNormals[i3 + 1], hostNormals[i3 + 2]);
      if (nLen > 1e-6) {
        hostNormals[i3] /= nLen;
        hostNormals[i3 + 1] /= nLen;
        hostNormals[i3 + 2] /= nLen;
      } else {
        const gv = hStart + i;
        hostNormals[i3] = allOutDirs[gv * 2] ?? 0;
        hostNormals[i3 + 1] = 0;
        hostNormals[i3 + 2] = allOutDirs[gv * 2 + 1] ?? 1;
      }
    }

    const sampleHostSurfaceAt2D = (
      hxCm: number,
      hyCm: number
    ): { x: number; y: number; z: number; nx: number; ny: number; nz: number; nearestHostV: number } => {
      const tx = hxCm / 100 + hostIdx * 2.0;
      const ty = -hyCm / 100;
      // 1. Exact barycentric lookup inside host 2D triangles
      for (let t = hTriStart; t < hTriEnd; t += 3) {
        const ia = allIndices[t];
        const ib = allIndices[t + 1];
        const ic = allIndices[t + 2];
        const ax = allPlanarRest[ia * 3];
        const ay = allPlanarRest[ia * 3 + 1];
        const bx = allPlanarRest[ib * 3];
        const by = allPlanarRest[ib * 3 + 1];
        const cx = allPlanarRest[ic * 3];
        const cy = allPlanarRest[ic * 3 + 1];
        const v0x = bx - ax;
        const v0y = by - ay;
        const v1x = cx - ax;
        const v1y = cy - ay;
        const v2x = tx - ax;
        const v2y = ty - ay;
        const denom = v0x * v1y - v1x * v0y;
        if (Math.abs(denom) < 1e-10) continue;
        const v = (v2x * v1y - v1x * v2y) / denom;
        const w = (v0x * v2y - v2x * v0y) / denom;
        const u = 1 - v - w;
        if (u >= -0.02 && v >= -0.02 && w >= -0.02) {
          const la = ia - hStart;
          const lb = ib - hStart;
          const lc = ic - hStart;
          const px = allPos3D[ia * 3] * u + allPos3D[ib * 3] * v + allPos3D[ic * 3] * w;
          const py = allPos3D[ia * 3 + 1] * u + allPos3D[ib * 3 + 1] * v + allPos3D[ic * 3 + 1] * w;
          const pz = allPos3D[ia * 3 + 2] * u + allPos3D[ib * 3 + 2] * v + allPos3D[ic * 3 + 2] * w;
          let nx = hostNormals[la * 3] * u + hostNormals[lb * 3] * v + hostNormals[lc * 3] * w;
          let ny = hostNormals[la * 3 + 1] * u + hostNormals[lb * 3 + 1] * v + hostNormals[lc * 3 + 1] * w;
          let nz = hostNormals[la * 3 + 2] * u + hostNormals[lb * 3 + 2] * v + hostNormals[lc * 3 + 2] * w;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
          const nearestHostV = u >= v && u >= w ? ia : v >= w ? ib : ic;
          return { x: px, y: py, z: pz, nx, ny, nz, nearestHostV };
        }
      }
      // 2. Fallback: nearest vertex on host panel
      let bestV = hStart;
      let bestD2 = Infinity;
      for (let v = hStart; v < hStart + hCount; v++) {
        const dx = allPlanarRest[v * 3] - tx;
        const dy = allPlanarRest[v * 3 + 1] - ty;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestV = v;
        }
      }
      const lv = bestV - hStart;
      return {
        x: allPos3D[bestV * 3],
        y: allPos3D[bestV * 3 + 1],
        z: allPos3D[bestV * 3 + 2],
        nx: hostNormals[lv * 3],
        ny: hostNormals[lv * 3 + 1],
        nz: hostNormals[lv * 3 + 2],
        nearestHostV: bestV
      };
    };

    const pocketBounds = getPieceLocalBoundsCm(piece);
    const openEdgeSet = new Set(hostSpec.openEdgeIndices);
    const hasOpenMouth = openEdgeSet.size > 0;
    const baseOffsetM = Math.max(0.0072, (hostSpec.offsetMm ?? 7.5) / 1000);
    const pkStart = pocketPanel.vertexStart;
    const pkCount = pocketPanel.vertexCount;
    let avgNx = 0;
    let avgNy = 0;
    let avgNz = 0;

    for (let lv = 0; lv < pkCount; lv++) {
      const gv = pkStart + lv;
      const pxCm = (allPlanarRest[gv * 3] - pIdx * 2.0) * 100;
      const pyCm = -allPlanarRest[gv * 3 + 1] * 100;
      const hxCm = hostSpec.localXCm + pxCm;
      const hyCm = hostSpec.localYCm + pyCm;
      const sample = sampleHostSurfaceAt2D(hxCm, hyCm);
      const yFrac = Math.max(0, Math.min(1, (pyCm - pocketBounds.minY) / Math.max(1e-3, pocketBounds.height)));
      // Open top mouth gently puffs +5.5mm outward so the real 3D pocket opening cavity is immediately visible!
      const mouthPuffM = hasOpenMouth && yFrac < 0.42 ? (1 - yFrac / 0.42) * 0.0055 : 0;
      const totalLiftM = baseOffsetM + mouthPuffM;

      allPos3D[gv * 3] = sample.x + sample.nx * totalLiftM;
      allPos3D[gv * 3 + 1] = sample.y + sample.ny * totalLiftM;
      allPos3D[gv * 3 + 2] = sample.z + sample.nz * totalLiftM;
      allOutDirs[gv * 2] = sample.nx;
      allOutDirs[gv * 2 + 1] = sample.nz;
      avgNx += sample.nx;
      avgNy += sample.ny;
      avgNz += sample.nz;

      // Strictly higher layer offset (+9.5mm) + exact host anatomical limb/torso tracking so host never pokes through!
      const nh = sample.nearestHostV;
      allLayerOffset[gv] = (allLayerOffset[nh] ?? 0) + 0.0095;
      allVertexRegion[gv] = allVertexRegion[nh];
      allVertexBoneA[gv] = allVertexBoneA[nh];
      allVertexBoneB[gv] = allVertexBoneB[nh];
      allVertexBoneWeightA[gv] = allVertexBoneWeightA[nh];
      allVertexMaxDrift[gv] = allVertexMaxDrift[nh];
    }

    // Re-verify pocket triangle winding so its FrontSide faces strictly outward along host normal
    const pkTriStart = pocketPanel.triangleStart * 3;
    const pkTriEnd = pkTriStart + pocketPanel.triangleCount * 3;
    let windingDot = 0;
    for (let t = pkTriStart; t < pkTriEnd; t += 3) {
      const a3 = allIndices[t] * 3;
      const b3 = allIndices[t + 1] * 3;
      const c3 = allIndices[t + 2] * 3;
      const abx = allPos3D[b3] - allPos3D[a3];
      const aby = allPos3D[b3 + 1] - allPos3D[a3 + 1];
      const abz = allPos3D[b3 + 2] - allPos3D[a3 + 2];
      const acx = allPos3D[c3] - allPos3D[a3];
      const acy = allPos3D[c3 + 1] - allPos3D[a3 + 1];
      const acz = allPos3D[c3 + 2] - allPos3D[a3 + 2];
      windingDot +=
        (aby * acz - abz * acy) * avgNx +
        (abz * acx - abx * acz) * avgNy +
        (abx * acy - aby * acx) * avgNz;
    }
    if (windingDot < 0) {
      for (let t = pkTriStart; t < pkTriEnd; t += 3) {
        const tmp = allIndices[t + 1];
        allIndices[t + 1] = allIndices[t + 2];
        allIndices[t + 2] = tmp;
      }
    }

    // Sew EVERY non-open pocket perimeter edge directly to its matching interior host panel vertices via real XPBD sewingPairs!
    const sewnPerimeterVerts: number[] = [];
    const seenSewPair = new Set<string>();
    for (let eIdx = 0; eIdx < piece.vertices.length; eIdx++) {
      if (openEdgeSet.has(eIdx)) continue; // Leave Top Mouth OPEN!
      const recs = edgeBoundaryMap.get(`${piece.id}:${eIdx}`);
      if (!recs || recs.length === 0) continue;
      for (let r = 0; r < recs.length; r++) {
        const gv = recs[r].globalVertexIndex;
        sewnPerimeterVerts.push(gv);
        const pxCm = (allPlanarRest[gv * 3] - pIdx * 2.0) * 100;
        const pyCm = -allPlanarRest[gv * 3 + 1] * 100;
        const sample = sampleHostSurfaceAt2D(hostSpec.localXCm + pxCm, hostSpec.localYCm + pyCm);
        const hv = sample.nearestHostV;
        if (hv === gv) continue;
        const pKey = `${gv}:${hv}`;
        if (seenSewPair.has(pKey)) continue;
        seenSewPair.add(pKey);
        const dx = allPos3D[hv * 3] - allPos3D[gv * 3];
        const dy = allPos3D[hv * 3 + 1] - allPos3D[gv * 3 + 1];
        const dz = allPos3D[hv * 3 + 2] - allPos3D[gv * 3 + 2];
        sewingPairs.push({
          a: gv,
          b: hv,
          initialGap: Math.max(0.0025, Math.hypot(dx, dy, dz)),
          sewingId: `sew-pocket-${piece.id}`,
          gatherRatio: 1.0,
          seamType: 'flat-felled',
          strength: 86,
          stiffnessMult: 1.45,
          foldAngleDeg: 180,
          foldStrength: 12,
          gatherRatioPct: 100,
          stayTape: true,
          seamPress: 'flat',
          puckering: 0,
          tAlongSeam: 0.5,
          zipperOpenRatio: 0
        });
      }
    }
    if (sewnPerimeterVerts.length >= 2) {
      surfacePocketStitchAnchors.push({
        id: `pkt-perim-${piece.id}`,
        kind: 'stitch-line',
        vertexIndices: sewnPerimeterVerts,
        sizeMm: 3.5,
        stitchLengthMm: 3.5,
        openRatio: 0,
        finish: 'double-needle',
        subStyle: 'double-needle',
        colorHex: piece.topstitchHex ?? '#D4A039',
        widthMm: 4.0
      });
    }
  }

  // 6. Compile EVERY 2D Segment Sewing & Free Sewing Line into Exact Paired 3D Sewing Springs + Cross-Seam Fold Hinges!
  const seamCompiledEdges = new Map<
    string,
    { readonly vertsA: readonly number[]; readonly vertsB: readonly number[] }
  >();

  const sliceBoundaryVerts = (
    pieceId: string,
    edgeIndex: number,
    tStart: number,
    tEnd: number
  ): PieceBoundaryRecord[] => {
    const recs = edgeBoundaryMap.get(`${pieceId}:${edgeIndex}`);
    if (!recs || recs.length === 0) return [];
    const lo = Math.min(tStart, tEnd) - 1e-3;
    const hi = Math.max(tStart, tEnd) + 1e-3;
    const filtered = recs.filter(r => r.t >= lo && r.t <= hi);
    if (tStart > tEnd) {
      filtered.reverse();
    }
    return filtered;
  };

  for (const seam of doc.sewingLines) {
    const vertsA = sliceBoundaryVerts(seam.a.pieceId, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd);
    const vertsB = sliceBoundaryVerts(seam.b.pieceId, seam.b.edgeIndex, seam.b.tStart, seam.b.tEnd);
    if (vertsA.length === 0 || vertsB.length === 0) continue;

    const orderedB = seam.reversed ? [...vertsB].reverse() : vertsB;
    const pairCount = Math.max(vertsA.length, orderedB.length);

    const typeSpec = SEAM_TYPE_SPECS[seam.seamType] ?? SEAM_TYPE_SPECS.standard;
    const strength = Math.max(0, Math.min(100, seam.strength ?? typeSpec.defaultStrength));
    const foldAngleDeg = Math.max(0, Math.min(360, seam.foldAngleDeg ?? typeSpec.defaultFoldAngleDeg));
    const foldStrength = Math.max(0, Math.min(100, seam.foldStrength ?? typeSpec.defaultFoldStrength));
    const gatherRatioPct = Math.max(60, Math.min(130, seam.gatherRatioPct ?? typeSpec.defaultGatherRatioPct));
    const stayTape = Boolean(seam.stayTape);
    const seamPress: Pattern2DSeamPress =
      seam.seamPress ??
      (seam.seamType === 'turned' || seam.seamType === 'piped-welted' || seam.seamType === 'french'
        ? 'ridge'
        : seam.seamType === 'flat-felled'
          ? 'open'
          : 'flat');
    const puckering = Math.max(0, Math.min(100, seam.puckering ?? 0));

    // Apply elastic-gather, CLO3D Stay Tape stabilization, and physical seam puckering along both sewn edges!
    const needChainUpdate = Math.abs(gatherRatioPct - 100) >= 1 || stayTape || puckering >= 2;
    if (needChainUpdate) {
      const gScale = gatherRatioPct / 100;
      const puckerFactor = puckering >= 2 ? 1 - (puckering / 100) * 0.065 : 1.0;
      const scaleChain = (chain: readonly PieceBoundaryRecord[]) => {
        for (let r = 0; r + 1 < chain.length; r++) {
          const u = chain[r].globalVertexIndex;
          const v = chain[r + 1].globalVertexIndex;
          const sIdx = globalBoundarySpringIndex.get(u < v ? `${u}:${v}` : `${v}:${u}`);
          if (sIdx !== undefined) {
            const altPucker = puckering >= 2 ? (r % 2 === 0 ? puckerFactor : 1 - (puckering / 100) * 0.025) : 1.0;
            allSprings[sIdx].restLength = Math.max(1e-4, allSprings[sIdx].restLength * gScale * altPucker);
            if (Math.abs(gatherRatioPct - 100) >= 1) {
              allSprings[sIdx].stiffnessScale = Math.max(allSprings[sIdx].stiffnessScale ?? 1.0, 1.45);
            }
            if (stayTape) {
              allSprings[sIdx].stiffnessScale = Math.max(allSprings[sIdx].stiffnessScale ?? 1.0, 5.2);
              allSprings[sIdx].isStayTape = true;
            }
          }
        }
      };
      scaleChain(vertsA);
      scaleChain(orderedB);
    }

    // Compute arc-length gather ratio (e.g. 1.5x when gathering a wider ruffle onto a waistband)
    const pieceA = pieceById.get(seam.a.pieceId);
    const pieceB = pieceById.get(seam.b.pieceId);
    const lenA = pieceA
      ? computeEdgeArcLengthCm(pieceA, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd)
      : 1;
    const lenB = pieceB
      ? computeEdgeArcLengthCm(pieceB, seam.b.edgeIndex, seam.b.tStart, seam.b.tEnd)
      : 1;
    const gatherRatio = Math.max(0.5, Math.min(2.5, lenA / Math.max(0.5, lenB)));

    // Check if an authored Zipper OR Button Placket feature is mounted on this seam so its openRatio
    // physically unzips / unbuttons the 3D seam AND its tape/placket stiffens the closed edge!
    let seamZipperOpen = 0;
    let seamZipperTapeStiff = 1.0;
    let hasOpeningHardware = false;
    const docFeatures = doc.features ?? [];
    for (let fIdx = 0; fIdx < docFeatures.length; fIdx++) {
      const feat = docFeatures[fIdx];
      if (feat.kind !== 'zipper' && feat.kind !== 'button-row') continue;
      const matchById = feat.sewingId === seam.id;
      const matchByEdge =
        !feat.sewingId &&
        feat.edgeIndex !== undefined &&
        ((feat.pieceId === seam.a.pieceId && feat.edgeIndex === seam.a.edgeIndex) ||
          (feat.pieceId === seam.b.pieceId && feat.edgeIndex === seam.b.edgeIndex));
      if (matchById || matchByEdge) {
        hasOpeningHardware = true;
        seamZipperOpen = Math.max(seamZipperOpen, Math.max(0, Math.min(1, feat.openRatio ?? 0)));
        if (feat.kind === 'zipper') {
          const zSpec = ZIPPER_STYLE_CATALOG[feat.zipperStyle ?? 'metal-exposed'];
          seamZipperTapeStiff = Math.max(seamZipperTapeStiff, zSpec.tapeStiffnessMult);
        } else {
          seamZipperTapeStiff = Math.max(seamZipperTapeStiff, 1.35);
        }
      }
    }
    if (seamZipperTapeStiff > 1.01) {
      const stiffenZipChain = (chain: readonly PieceBoundaryRecord[]) => {
        for (let r = 0; r + 1 < chain.length; r++) {
          const u = chain[r].globalVertexIndex;
          const v = chain[r + 1].globalVertexIndex;
          const sIdx = globalBoundarySpringIndex.get(u < v ? `${u}:${v}` : `${v}:${u}`);
          if (sIdx !== undefined) {
            allSprings[sIdx].stiffnessScale = Math.max(
              allSprings[sIdx].stiffnessScale ?? 1.0,
              seamZipperTapeStiff
            );
          }
        }
      };
      stiffenZipChain(vertsA);
      stiffenZipChain(orderedB);
    }

    // Orient opening seams strictly TOP-TO-BOTTOM in 3D Y so openRatio ALWAYS unzips/unbuttons from top down!
    const vAFirst = vertsA[0].globalVertexIndex;
    const vALast = vertsA[vertsA.length - 1].globalVertexIndex;
    const vBFirst = orderedB[0].globalVertexIndex;
    const vBLast = orderedB[orderedB.length - 1].globalVertexIndex;
    const yStartAvg = (allPos3D[vAFirst * 3 + 1] + allPos3D[vBFirst * 3 + 1]) * 0.5;
    const yEndAvg = (allPos3D[vALast * 3 + 1] + allPos3D[vBLast * 3 + 1]) * 0.5;
    const flipTopToBottom = hasOpeningHardware && yStartAvg < yEndAvg - 0.002;
    const topDownA = flipTopToBottom ? [...vertsA].reverse() : vertsA;
    const topDownB = flipTopToBottom ? [...orderedB].reverse() : orderedB;
    seamCompiledEdges.set(seam.id, {
      vertsA: topDownA.map(v => v.globalVertexIndex),
      vertsB: topDownB.map(v => v.globalVertexIndex)
    });

    const seenPair = new Set<string>();
    const pairedSeq: Array<{ readonly vA: number; readonly vB: number }> = [];
    for (let k = 0; k < pairCount; k++) {
      const frac = pairCount === 1 ? 0.5 : k / (pairCount - 1);
      const idxA = Math.min(topDownA.length - 1, Math.round(frac * (topDownA.length - 1)));
      const idxB = Math.min(topDownB.length - 1, Math.round(frac * (topDownB.length - 1)));
      const vA = topDownA[idxA].globalVertexIndex;
      const vB = topDownB[idxB].globalVertexIndex;
      if (vA === vB) continue;
      const pKey = vA < vB ? `${vA}:${vB}` : `${vB}:${vA}`;
      if (seenPair.has(pKey)) continue;
      seenPair.add(pKey);
      pairedSeq.push({ vA, vB });

      const dx = allPos3D[vB * 3] - allPos3D[vA * 3];
      const dy = allPos3D[vB * 3 + 1] - allPos3D[vA * 3 + 1];
      const dz = allPos3D[vB * 3 + 2] - allPos3D[vA * 3 + 2];
      const initialGap = Math.hypot(dx, dy, dz);

      sewingPairs.push({
        a: vA,
        b: vB,
        initialGap,
        sewingId: seam.id,
        gatherRatio,
        seamType: seam.seamType,
        strength,
        stiffnessMult: typeSpec.stiffnessMult,
        foldAngleDeg,
        foldStrength,
        gatherRatioPct,
        stayTape,
        seamPress,
        puckering,
        tAlongSeam: frac,
        zipperOpenRatio: seamZipperOpen
      });
      sewingThreadEdgeList.push(vA, vB);
    }

    // Cross-seam dihedral fold hinge for Turned / Flat-Felled / French / Piped seams & Seam Puckering!
    const effectiveFoldStrength =
      seamPress === 'ridge'
        ? Math.max(foldStrength, 52)
        : seamPress === 'open'
          ? Math.max(foldStrength, 28)
          : foldStrength;
    if ((effectiveFoldStrength > 5 || puckering >= 10) && strength > 15 && pairedSeq.length >= 2) {
      const pressAngleDeg =
        seamPress === 'ridge' && foldAngleDeg > 165 ? 148 : foldAngleDeg;
      const devDeg = 180 - pressAngleDeg;
      const baseAngleRad = ((devDeg * Math.PI) / 180) * 0.5;
      const puckerAmpRad = (puckering / 100) * 0.24;
      const seamFoldStiff = 0.65 + (Math.max(effectiveFoldStrength, puckering * 0.6) / 100) * 2.2 * typeSpec.stiffnessMult;
      for (let k = 0; k + 1 < pairedSeq.length; k++) {
        const a0 = pairedSeq[k].vA;
        const a1 = pairedSeq[k + 1].vA;
        const b0 = pairedSeq[k].vB;
        const b1 = pairedSeq[k + 1].vB;
        if (a0 === a1 || b0 === b1) continue;
        const oppA = globalBoundaryOppositeVert.get(a0 < a1 ? `${a0}:${a1}` : `${a1}:${a0}`);
        const oppB = globalBoundaryOppositeVert.get(b0 < b1 ? `${b0}:${b1}` : `${b1}:${b0}`);
        if (oppA !== undefined && oppB !== undefined && oppA !== oppB) {
          const puckerRipple = puckerAmpRad > 0 ? (k % 2 === 0 ? puckerAmpRad : -puckerAmpRad) : 0;
          allDihedrals.push({
            p1: a0,
            p2: a1,
            p3: oppA,
            p4: oppB,
            orientation: 'weft',
            restAngleRad: baseAngleRad + puckerRipple,
            stiffnessScale: seamFoldStiff
          });
        }
      }
    }
  }

  // 7. Compile Topological Closed-Loop Anatomical Band Hoops (ZERO fake pins! Deleting ANY seam breaks the loop!)
  const bandHoops: CompiledBandHoop[] = [];
  if (candidateHoopSegs.length >= 4 && sewingPairs.length > 0 && globalVertOffset > 0) {
    // Union-Find stitching ONLY live strong sewing pairs (strength > 10)
    const ufParent = new Int32Array(globalVertOffset);
    for (let i = 0; i < globalVertOffset; i++) ufParent[i] = i;
    const ufFind = (x: number): number => {
      let r = x;
      while (ufParent[r] !== r) r = ufParent[r];
      let c = x;
      while (c !== r) {
        const nxt = ufParent[c];
        ufParent[c] = r;
        c = nxt;
      }
      return r;
    };
    const ufUnion = (a: number, b: number) => {
      const ra = ufFind(a);
      const rb = ufFind(b);
      if (ra !== rb) ufParent[rb] = ra;
    };
    for (let i = 0; i < sewingPairs.length; i++) {
      const sp = sewingPairs[i];
      if (sp.strength > 10) {
        ufUnion(sp.a, sp.b);
      }
    }

    // Group candidate boundary segments by ringKey (zone + side + top/bot rim + layer)
    const grouped = new Map<string, CandidateHoopSeg[]>();
    for (const seg of candidateHoopSegs) {
      let arr = grouped.get(seg.ringKey);
      if (!arr) {
        arr = [];
        grouped.set(seg.ringKey, arr);
      }
      arr.push(seg);
    }

    const waistYRef = profile ? profile.waistY : 1.04;
    const hipCircM =
      profile && profile.hipRadiusM > 0.05
        ? 2 * Math.PI * profile.hipRadiusM
        : (() => {
            const df = fallbackDressFormRadiusAtY(0.85, measurements);
            return Math.PI * (df.rx + df.rz);
          })();
    const waistCircM =
      profile && profile.waistRadiusM > 0.04
        ? 2 * Math.PI * profile.waistRadiusM
        : (() => {
            const df = fallbackDressFormRadiusAtY(1.04, measurements);
            return Math.PI * (df.rx + df.rz);
          })();

    for (const segs of grouped.values()) {
      if (segs.length < 4) continue;
      // Build contracted graph over Union-Find representatives
      const adj = new Map<number, Array<{ readonly to: number; readonly segIdx: number }>>();
      const repToOrigVerts = new Map<number, Set<number>>();
      const addRepVert = (rep: number, origV: number) => {
        let s = repToOrigVerts.get(rep);
        if (!s) {
          s = new Set<number>();
          repToOrigVerts.set(rep, s);
        }
        s.add(origV);
      };

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        const ru = ufFind(seg.u);
        const rv = ufFind(seg.v);
        if (ru === rv) continue;
        addRepVert(ru, seg.u);
        addRepVert(rv, seg.v);
        let au = adj.get(ru);
        if (!au) {
          au = [];
          adj.set(ru, au);
        }
        let av = adj.get(rv);
        if (!av) {
          av = [];
          adj.set(rv, av);
        }
        au.push({ to: rv, segIdx: i });
        av.push({ to: ru, segIdx: i });
      }

      // Iterative 2-core pruning: ANY broken/deleted seam leaves degree-1 endpoints -> prunes ENTIRE open chain!
      const alive = new Set<number>(adj.keys());
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of alive) {
          const nbrs = adj.get(node)!;
          let deg = 0;
          for (let k = 0; k < nbrs.length; k++) {
            if (alive.has(nbrs[k].to)) deg++;
          }
          if (deg < 2) {
            alive.delete(node);
            changed = true;
          }
        }
      }
      if (alive.size < 4) continue;

      // Extract connected closed-cycle components from the surviving 2-core
      const visited = new Set<number>();
      for (const startNode of alive) {
        if (visited.has(startNode)) continue;
        const compNodes: number[] = [];
        const queue: number[] = [startNode];
        visited.add(startNode);
        while (queue.length > 0) {
          const cur = queue.shift()!;
          compNodes.push(cur);
          for (const e of adj.get(cur)!) {
            if (alive.has(e.to) && !visited.has(e.to)) {
              visited.add(e.to);
              queue.push(e.to);
            }
          }
        }
        if (compNodes.length < 4) continue;
        const compSet = new Set(compNodes);

        // Sum rest perimeter across surviving cycle edges & collect unique original vertices
        let perimM = 0;
        let maxStiff = 0.5;
        let maxGrip = 1.4;
        const usedSegs = new Set<number>();
        const origVertSet = new Set<number>();
        for (const node of compNodes) {
          const origs = repToOrigVerts.get(node);
          if (origs) {
            for (const ov of origs) origVertSet.add(ov);
          }
          for (const e of adj.get(node)!) {
            if (compSet.has(e.to) && !usedSegs.has(e.segIdx)) {
              usedSegs.add(e.segIdx);
              const seg = segs[e.segIdx];
              perimM += seg.restLen;
              if (seg.stiffness > maxStiff) maxStiff = seg.stiffness;
              if (seg.contactGrip > maxGrip) maxGrip = seg.contactGrip;
            }
          }
        }
        if (origVertSet.size < 6 || perimM < 0.08) continue;

        const origArr = Array.from(origVertSet);
        // Order vertices circularly around their initial 3D centroid for clean consecutive-edge perimeter evaluation!
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let i = 0; i < origArr.length; i++) {
          const vi = origArr[i] * 3;
          cx += allPos3D[vi];
          cy += allPos3D[vi + 1];
          cz += allPos3D[vi + 2];
        }
        cx /= origArr.length;
        cy /= origArr.length;
        cz /= origArr.length;

        const zone = segs[0].zone;
        const ringParts = segs[0].ringKey.split(':');
        const hoopLayerIdx = Math.max(0, Number(ringParts[3] ?? 0) || 0);
        const bustYRef = profile ? profile.bustY : ((measurements.height || 170) / 100) * 0.725;
        const bustCircM = Math.max(waistCircM * 1.06, (measurements.bust || 88) / 100);
        let targetPerimeterM = perimM;
        if (zone === 'waist' && cy <= waistYRef + 0.048 && Math.abs(cy - waistYRef) < 0.095) {
          // Real elastic natural-waist hoop: ~92% of waist skin circumference (<= 80% of hip) so it hugs skin tightly during walking!
          const maxHoldPerim = Math.min(waistCircM * 0.92, hipCircM * 0.80) + hoopLayerIdx * 0.032;
          targetPerimeterM = Math.min(perimM, maxHoldPerim);
        } else if (zone === 'waist' && cy > waistYRef + 0.048 && cy < bustYRef) {
          // Underbust / ribcage elastic bra band: snug ~93% of anatomical ribcage circumference so bra stays anchored without riding up!
          const ribcageCircM = waistCircM * 0.56 + bustCircM * 0.44;
          targetPerimeterM = Math.min(perimM, ribcageCircM * 0.93 + hoopLayerIdx * 0.028);
        } else if (zone === 'waist' && hoopLayerIdx > 0 && cy < waistYRef - 0.05) {
          // Outer-layer hip-level sweatshirt rib band: include physical outer-layer shell circumference so it glides OVER L0 underwear without slicing through!
          const outerShellAllowanceM = 2 * Math.PI * (hoopLayerIdx * 0.0072);
          targetPerimeterM = Math.max(perimM + outerShellAllowanceM, hipCircM * 0.96 + outerShellAllowanceM * 0.5);
        } else if (zone === 'feet' && cy > (profile ? profile.kneeY + 0.08 : 0.58)) {
          // Boxer-brief / sports-short / brief thigh opening elastic band: hugs individual thigh cleanly while walking!
          targetPerimeterM = Math.min(perimM, perimM * 0.96);
        }

        // Order loop vertices circularly in their true 3D PCA principal cross-sectional plane
        // so tilted wrist cuffs, angled leg openings, and waistbands NEVER scramble chord order!
        orderLoopVerticesByPCA(origArr, allPos3D);

        bandHoops.push({
          zone,
          vertexIndices: new Int32Array(origArr) as Int32Array<ArrayBuffer>,
          targetPerimeterM: Math.max(0.08, targetPerimeterM),
          stiffness: maxStiff,
          contactGrip: maxGrip
        });
      }
    }
  }

  // 8. Compile 3D Garment Feature Anchors (Zippers, Buttons, Snaps, Belt Loops, Cordons, Stitch Lines & Edge Finishes)!
  const featureAnchors: CompiledFeature3DAnchor[] = [];
  const docFeaturesList = doc.features ?? [];
  const docInternalLinesList = doc.internalLines ?? [];

  // Apply drawstring cinchRatioPct to waist/neck elastic bandHoops if authored on a piece
  for (const feat of docFeaturesList) {
    if (feat.kind === 'drawstring' && typeof feat.cinchRatioPct === 'number') {
      const cinchFactor = Math.max(0.65, Math.min(1.0, feat.cinchRatioPct / 100));
      for (let h = 0; h < bandHoops.length; h++) {
        if (bandHoops[h].zone === 'waist' || bandHoops[h].zone === 'neck') {
          bandHoops[h] = {
            ...bandHoops[h],
            targetPerimeterM: Math.max(0.08, bandHoops[h].targetPerimeterM * cinchFactor),
            stiffness: Math.max(bandHoops[h].stiffness, 0.92)
          };
        }
      }
    }
  }

  // Emit 3D Edge-Finish Stitch / Binding Lines for finished pattern edges (serged, folded facing, Hong Kong, French, zigzag, blanket, piping)
  for (const piece of doc.pieces) {
    if (!piece.edgeFinishes) continue;
    for (const [edgeIdxStr, finish] of Object.entries(piece.edgeFinishes)) {
      if (!finish || finish.preset === 'none') continue;
      const eIdx = Number(edgeIdxStr);
      const hasVisibleFinish =
        Boolean(finish.stitchStyle) ||
        (finish.preset === 'bias-binding' && Boolean(finish.threadColorHex)) ||
        finish.preset === 'serged-overlock' ||
        finish.preset === 'serged-folded-facing' ||
        finish.preset === 'hong-kong-bound' ||
        finish.preset === 'french-enclosed' ||
        finish.preset === 'zigzag-overcast' ||
        finish.preset === 'blanket-edge' ||
        finish.preset === 'piping';
      if (!hasVisibleFinish) continue;
      const recs = edgeBoundaryMap.get(`${piece.id}:${eIdx}`);
      if (!recs || recs.length < 2) continue;
      const presetSpec = EDGE_FINISH_PRESETS[finish.preset];
      const stitchStyle =
        finish.stitchStyle ??
        presetSpec?.finish.stitchStyle ??
        (finish.preset === 'bias-binding' ? 'double-needle' : 'overlock');
      const threadHex = finish.threadColorHex ?? presetSpec?.finish.threadColorHex ?? '#D8D2C5';
      featureAnchors.push({
        id: `ef-${piece.id}-${eIdx}`,
        kind: 'edge-finish-line',
        vertexIndices: recs.map(r => r.globalVertexIndex),
        sizeMm: Math.max(3, finish.foldWidthMm || 8),
        openRatio: 0,
        finish: stitchStyle,
        subStyle: finish.preset,
        colorHex: threadHex,
        secondaryColorHex: finish.threadColorHex ?? '#2B2F36',
        widthMm: finish.foldWidthMm || 10
      });
    }
  }

  for (const pktAnchor of surfacePocketStitchAnchors) {
    featureAnchors.push(pktAnchor);
  }

  // Emit 3D Stitch Lines along seams that carry decorative/structural stitch styles (flat-felled, Hong Kong, serged-facing, piped, or custom stitchStyle)
  for (const seam of doc.sewingLines) {
    const seamStitch =
      seam.stitchStyle ??
      (seam.seamType === 'flat-felled'
        ? 'double-needle'
        : seam.seamType === 'hong-kong-bound'
          ? 'double-needle'
          : seam.seamType === 'serged-facing'
            ? 'overlock'
            : seam.seamType === 'piped-welted'
              ? 'piping'
              : undefined);
    if (!seamStitch) continue;
    const vertsA = sliceBoundaryVerts(seam.a.pieceId, seam.a.edgeIndex, seam.a.tStart, seam.a.tEnd);
    if (vertsA.length < 2) continue;
    const stSpec = COUTURE_STITCH_STYLE_CATALOG[seamStitch] ?? COUTURE_STITCH_STYLE_CATALOG.single;
    const pitchMm = seam.stitchLengthMm ?? stSpec.defaultPitchMm;
    featureAnchors.push({
      id: `seam-st-${seam.id}`,
      kind: 'stitch-line',
      vertexIndices: vertsA.map(v => v.globalVertexIndex),
      sizeMm: pitchMm,
      stitchLengthMm: pitchMm,
      openRatio: 0,
      finish: seamStitch,
      subStyle: seamStitch,
      colorHex: seam.threadColorHex ?? stSpec.defaultColorHex,
      widthMm: seam.stitchWidthMm ?? stSpec.defaultWidthMm
    });
  }

  if ((docFeaturesList.length > 0 || docInternalLinesList.length > 0) && panels.length > 0) {
    const panelByPieceId = new Map(panels.map(p => [p.pieceId, p]));
    const pieceIndexById = new Map(doc.pieces.map((p, idx) => [p.id, idx]));
    const findNearestVertexOnPiece = (pieceId: string, localXCm: number, localYCm: number): number => {
      const panel = panelByPieceId.get(pieceId);
      if (!panel) return -1;
      const pIdxVal = pieceIndexById.get(pieceId) ?? 0;
      const tx = localXCm / 100 + pIdxVal * 2.0;
      const ty = -localYCm / 100;
      let bestIdx = -1;
      let bestDistSq = Infinity;
      const start = panel.vertexStart;
      const end = start + panel.vertexCount;
      for (let v = start; v < end; v++) {
        const px = allPlanarRest[v * 3];
        const py = allPlanarRest[v * 3 + 1];
        const dx = px - tx;
        const dy = py - ty;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = v;
        }
      }
      return bestIdx;
    };

    const sampleChainEvenly = (chain: readonly number[], count: number): number[] => {
      if (chain.length === 0) return [];
      if (count <= 1) return [chain[Math.floor(chain.length * 0.5)]];
      const out: number[] = [];
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const idx = Math.min(chain.length - 1, Math.round(t * (chain.length - 1)));
        out.push(chain[idx]);
      }
      return out;
    };

    for (const feat of docFeaturesList) {
      const piece = pieceById.get(feat.pieceId);
      if (!piece) continue;
      let indices: number[] = [];
      let partnerIndices: number[] | undefined;
      const linkedSeamEdges = feat.sewingId ? seamCompiledEdges.get(feat.sewingId) : undefined;

      if (feat.kind === 'zipper') {
        if (linkedSeamEdges && linkedSeamEdges.vertsA.length >= 2 && linkedSeamEdges.vertsB.length >= 2) {
          const steps = Math.max(8, Math.min(18, Math.max(linkedSeamEdges.vertsA.length, linkedSeamEdges.vertsB.length)));
          indices = sampleChainEvenly(linkedSeamEdges.vertsA, steps);
          partnerIndices = sampleChainEvenly(linkedSeamEdges.vertsB, steps);
        } else {
          const x1 = feat.localX;
          const y1 = feat.localY;
          const x2 = feat.localX2 ?? feat.localX;
          const y2 = feat.localY2 ?? feat.localY + 18;
          const steps = 12;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const vIdx = findNearestVertexOnPiece(feat.pieceId, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
            if (vIdx >= 0) indices.push(vIdx);
          }
        }
      } else if (feat.kind === 'button-row' || feat.kind === 'belt-loop') {
        const cnt = Math.max(1, Math.min(12, Math.round(feat.count ?? (feat.kind === 'button-row' ? 5 : 2))));
        if (
          feat.kind === 'button-row' &&
          linkedSeamEdges &&
          linkedSeamEdges.vertsA.length >= 1 &&
          linkedSeamEdges.vertsB.length >= 1
        ) {
          // Place buttons evenly inside the top-to-bottom placket edge, and buttonholes on the partner edge!
          const aChain = linkedSeamEdges.vertsA;
          const bChain = linkedSeamEdges.vertsB;
          const partnerOut: number[] = [];
          for (let i = 0; i < cnt; i++) {
            const t = cnt === 1 ? 0.5 : 0.08 + (i / (cnt - 1)) * 0.84;
            const idxA = Math.min(aChain.length - 1, Math.round(t * (aChain.length - 1)));
            const idxB = Math.min(bChain.length - 1, Math.round(t * (bChain.length - 1)));
            indices.push(aChain[idxA]);
            partnerOut.push(bChain[idxB]);
          }
          partnerIndices = partnerOut;
        } else {
          const x1 = feat.localX;
          const y1 = feat.localY;
          const x2 = feat.localX2 ?? feat.localX;
          const y2 = feat.localY2 ?? (feat.kind === 'button-row' ? feat.localY + 28 : feat.localY);
          for (let i = 0; i < cnt; i++) {
            const t = cnt === 1 ? 0 : i / (cnt - 1);
            const vIdx = findNearestVertexOnPiece(feat.pieceId, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
            if (vIdx >= 0) indices.push(vIdx);
          }
        }
        // Button placket physical stabilization: reinforce springs connecting adjacent button vertices
        if (feat.kind === 'button-row' && indices.length >= 2) {
          for (let i = 0; i + 1 < indices.length; i++) {
            const a = indices[i];
            const b = indices[i + 1];
            if (a === b) continue;
            const dx = allPos3D[b * 3] - allPos3D[a * 3];
            const dy = allPos3D[b * 3 + 1] - allPos3D[a * 3 + 1];
            const dz = allPos3D[b * 3 + 2] - allPos3D[a * 3 + 2];
            const dist = Math.hypot(dx, dy, dz);
            if (dist > 1e-4) {
              allSprings.push({
                a,
                b,
                restLength: dist,
                kind: 'seam',
                stiffnessScale: 2.2
              });
            }
          }
        }
      } else if (feat.kind === 'drawstring') {
        // Two eyelet grommet anchors (left & right front center) from which twin physics-driven cordons hang
        const x1 = feat.localX;
        const y1 = feat.localY;
        const x2 = feat.localX2 ?? feat.localX + 3.2;
        const y2 = feat.localY2 ?? feat.localY;
        const vL = findNearestVertexOnPiece(feat.pieceId, x1, y1);
        const vR = findNearestVertexOnPiece(feat.pieceId, x2, y2);
        if (vL >= 0) indices.push(vL);
        if (vR >= 0 && vR !== vL) indices.push(vR);
      } else if (feat.kind === 'topstitch') {
        const x1 = feat.localX;
        const y1 = feat.localY;
        const x2 = feat.localX2 ?? feat.localX;
        const y2 = feat.localY2 ?? feat.localY + 18;
        const steps = 10;
        let prevIdx = -1;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const vIdx = findNearestVertexOnPiece(feat.pieceId, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
          if (vIdx >= 0 && vIdx !== prevIdx) {
            indices.push(vIdx);
            prevIdx = vIdx;
          }
        }
      } else if (feat.kind === 'dart') {
        // Real 2D -> 3D tailoring dart compilation: pair left & right dart legs from base intake toward apex
        const bx = feat.localX;
        const by = feat.localY;
        const ax = feat.localX2 ?? feat.localX;
        const ay = feat.localY2 ?? feat.localY + 12;
        const adx = ax - bx;
        const ady = ay - by;
        const dartLenCm = Math.max(2.0, Math.hypot(adx, ady));
        const nx = -ady / dartLenCm;
        const ny = adx / dartLenCm;
        const halfIntakeCm = Math.max(0.4, Math.min(4.5, (feat.sizeMm ?? 24) * 0.05));
        const steps = Math.max(3, Math.min(10, Math.round(dartLenCm / 2.2)));
        const leftChain: number[] = [];
        const rightChain: number[] = [];
        const pairedSet = new Set<string>();

        for (let s = 0; s < steps; s++) {
          const t = s / steps; // 0 at base mouth -> <1 approaching apex
          const cx = bx + adx * t;
          const cy = by + ady * t;
          const halfW = halfIntakeCm * (1 - t);
          const vL = findNearestVertexOnPiece(feat.pieceId, cx - nx * halfW, cy - ny * halfW);
          const vR = findNearestVertexOnPiece(feat.pieceId, cx + nx * halfW, cy + ny * halfW);
          if (vL >= 0) leftChain.push(vL);
          if (vR >= 0) rightChain.push(vR);
          if (vL >= 0 && vR >= 0 && vL !== vR) {
            const pKey = vL < vR ? `${vL}:${vR}` : `${vR}:${vL}`;
            if (!pairedSet.has(pKey)) {
              pairedSet.add(pKey);
              const dx3 = allPos3D[vR * 3] - allPos3D[vL * 3];
              const dy3 = allPos3D[vR * 3 + 1] - allPos3D[vL * 3 + 1];
              const dz3 = allPos3D[vR * 3 + 2] - allPos3D[vL * 3 + 2];
              sewingPairs.push({
                a: vL,
                b: vR,
                initialGap: Math.hypot(dx3, dy3, dz3),
                sewingId: feat.id,
                gatherRatio: 1.0,
                seamType: 'standard',
                strength: 95,
                stiffnessMult: 1.8,
                foldAngleDeg: 170,
                foldStrength: 35,
                gatherRatioPct: 100,
                stayTape: true,
                seamPress: 'flat',
                puckering: 0
              });
              seamEdgeList.push(vL, vR);
            }
          }
        }
        const vApex = findNearestVertexOnPiece(feat.pieceId, ax, ay);
        indices = [...leftChain];
        if (vApex >= 0 && indices[indices.length - 1] !== vApex) {
          indices.push(vApex);
        }
        if (rightChain.length > 0) {
          partnerIndices = rightChain;
        }
      } else {
        const vIdx = findNearestVertexOnPiece(feat.pieceId, feat.localX, feat.localY);
        if (vIdx >= 0) indices.push(vIdx);
      }
      if (indices.length > 0) {
        const zStyle = feat.zipperStyle ?? 'metal-exposed';
        const stStyle = feat.stitchStyle ?? 'double-needle';
        featureAnchors.push({
          id: feat.id,
          kind: feat.kind === 'topstitch' ? 'stitch-line' : feat.kind,
          vertexIndices: indices,
          ...(partnerIndices && partnerIndices.length === indices.length
            ? { partnerVertexIndices: partnerIndices }
            : {}),
          sizeMm: feat.sizeMm ?? (feat.kind === 'drawstring' ? 160 : 14),
          openRatio: Math.max(0, Math.min(1, feat.openRatio ?? 0)),
          finish: feat.kind === 'topstitch' ? stStyle : (feat.finish ?? 'brass'),
          colorHex: feat.colorHex ?? '#C59A45',
          subStyle:
            feat.kind === 'button-row'
              ? (feat.buttonThreadStyle ?? 'x-cross')
              : feat.kind === 'zipper'
                ? zStyle
                : feat.kind === 'drawstring'
                  ? (feat.cordonStyle ?? 'round-braided')
                  : feat.kind === 'topstitch'
                    ? stStyle
                    : undefined,
          secondaryColorHex:
            feat.kind === 'button-row'
              ? (feat.threadColorHex ?? '#2B2522')
              : feat.kind === 'zipper'
                ? (feat.tapeColorHex ?? '#2E2B28')
                : undefined,
          thicknessMm: feat.kind === 'drawstring' ? (feat.cordonThicknessMm ?? 3.3) : undefined,
          widthMm:
            feat.kind === 'topstitch'
              ? COUTURE_STITCH_STYLE_CATALOG[stStyle]?.defaultWidthMm ?? 4.5
              : feat.kind === 'zipper'
                ? ZIPPER_STYLE_CATALOG[zStyle]?.tapeWidthMm ?? 14
                : undefined,
          shankMm: feat.kind === 'button-row' ? (feat.shankMm ?? 1.5) : undefined,
          buttonHoles: feat.kind === 'button-row' ? (feat.buttonHoles ?? 4) : undefined,
          cinchRatioPct: feat.kind === 'drawstring' ? (feat.cinchRatioPct ?? 88) : undefined,
          dualSliders: feat.kind === 'zipper' ? zStyle === 'two-way' : undefined
        });
      }
    }

    // Compile Internal Fold Lines & Stitch Lines into 3D vertex polylines + real stitch-style physics!
    for (const line of docInternalLinesList) {
      const piece = pieceById.get(line.pieceId);
      if (!piece) continue;
      const distCm = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
      const steps = Math.max(4, Math.min(24, Math.ceil(distCm / 2.2)));
      const indices: number[] = [];
      let prevIdx = -1;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lx = line.x1 + (line.x2 - line.x1) * t;
        const ly = line.y1 + (line.y2 - line.y1) * t;
        const vIdx = findNearestVertexOnPiece(line.pieceId, lx, ly);
        if (vIdx >= 0 && vIdx !== prevIdx) {
          indices.push(vIdx);
          prevIdx = vIdx;
        }
      }
      if (indices.length >= 2) {
        const stSpec = COUTURE_STITCH_STYLE_CATALOG[line.stitchStyle] ?? COUTURE_STITCH_STYLE_CATALOG.single;
        // Real physical reinforcement springs along internal stitch lines (piping/double-needle stiffen, baste stays soft, zigzag/overlock allow knit stretch)
        if (line.kind === 'stitch') {
          for (let k = 0; k + 1 < indices.length; k++) {
            const a = indices[k];
            const b = indices[k + 1];
            if (a === b) continue;
            const dx = allPos3D[b * 3] - allPos3D[a * 3];
            const dy = allPos3D[b * 3 + 1] - allPos3D[a * 3 + 1];
            const dz = allPos3D[b * 3 + 2] - allPos3D[a * 3 + 2];
            const segLen = Math.hypot(dx, dy, dz);
            if (segLen > 1e-4) {
              allSprings.push({
                a,
                b,
                restLength: segLen,
                kind: 'seam',
                stiffnessScale: stSpec.tensileStiffnessMult
              });
            }
          }
        }
        const pitchMm = line.stitchLengthMm ?? stSpec.defaultPitchMm;
        featureAnchors.push({
          id: line.id,
          kind: line.kind === 'fold' ? 'fold-line' : 'stitch-line',
          vertexIndices: indices,
          sizeMm: pitchMm,
          stitchLengthMm: pitchMm,
          openRatio: line.foldAngleDeg / 180,
          finish: line.stitchStyle,
          subStyle: line.stitchStyle,
          colorHex: line.colorHex,
          widthMm: line.stitchWidthMm ?? stSpec.defaultWidthMm
        });
      }
    }
  }

  return {
    vertexCount: globalVertOffset,
    positions: new Float32Array(allPos3D) as Float32Array<ArrayBuffer>,
    planarRestPositions: new Float32Array(allPlanarRest) as Float32Array<ArrayBuffer>,
    restPositions: new Float32Array(allPos3D) as Float32Array<ArrayBuffer>,
    restOutDirs: new Float32Array(allOutDirs) as Float32Array<ArrayBuffer>,
    uvs: new Float32Array(allUvs) as Float32Array<ArrayBuffer>,
    baseInvMass: new Float32Array(allBaseInvMass) as Float32Array<ArrayBuffer>,
    tetherTopVertex: new Int32Array(allTetherTop) as Int32Array<ArrayBuffer>,
    vertexContactGrip: new Float32Array(allContactGrip) as Float32Array<ArrayBuffer>,
    vertexLayerOffset: new Float32Array(allLayerOffset) as Float32Array<ArrayBuffer>,
    vertexLayerIndex: new Uint8Array(allLayerIndex) as Uint8Array<ArrayBuffer>,
    vertexGrainRad: new Float32Array(allVertexGrainRad) as Float32Array<ArrayBuffer>,
    vertexRegion: new Uint8Array(allVertexRegion) as Uint8Array<ArrayBuffer>,
    vertexBoneA: new Uint8Array(allVertexBoneA) as Uint8Array<ArrayBuffer>,
    vertexBoneB: new Uint8Array(allVertexBoneB) as Uint8Array<ArrayBuffer>,
    vertexBoneWeightA: new Float32Array(allVertexBoneWeightA) as Float32Array<ArrayBuffer>,
    vertexMaxDrift: new Float32Array(allVertexMaxDrift) as Float32Array<ArrayBuffer>,
    indices: new Uint32Array(allIndices) as Uint32Array<ArrayBuffer>,
    seamEdges: new Uint32Array(seamEdgeList) as Uint32Array<ArrayBuffer>,
    sewingThreadEdges: new Uint32Array(sewingThreadEdgeList) as Uint32Array<ArrayBuffer>,
    springs: allSprings,
    dihedrals: allDihedrals,
    sewingPairs,
    bandHoops,
    featureAnchors,
    panels
  };
}
