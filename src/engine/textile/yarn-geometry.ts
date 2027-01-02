/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Scale 1 Continuous 3D Yarn Geometry & Bishop Material Frames
 *
 * Represents every yarn as a continuous 3D centerline curve r(s) parameterized by
 * arc length s ∈ [0, L], equipped with:
 * - Parallel-transported Bishop reference frames (t(s), u(s), v(s))
 * - Physical twisted material frames (t(s), m1(s), m2(s)) rotated by θ(s)
 * - Circular, elliptical, or contact-flattened variable cross-sections
 * - Swept triangle mesh generator with configurable LOD for interactive 3D rendering
 */

import type { CrossSectionShape, YarnDefinition } from './textile-schema';

export type Vec3 = readonly [number, number, number];

export type YarnRole = 'warp' | 'weft' | 'knit-course' | 'knit-interlock-back';

/**
 * Discrete sampled state along a single continuous 3D yarn centerline.
 * Stored in flat TypedArrays for deterministic performance and zero GC churn.
 */
export interface YarnCenterline {
  readonly id: string;
  readonly role: YarnRole;
  readonly yarnIndex: number;
  readonly definition: YarnDefinition;
  /** Number of centerline vertices N */
  readonly vertexCount: number;
  /** Flat XYZ vertex positions [3 * N] in metres */
  readonly positions: Float32Array;
  /** Reference undeformed XYZ positions [3 * N] in metres */
  readonly restPositions: Float32Array;
  /** Cumulative arc length s_i [N] in metres */
  readonly arcLengths: Float32Array;
  /** Rest segment lengths l_bar_i [N - 1] in metres */
  readonly restEdgeLengths: Float32Array;
  /** Unit tangent vectors per edge [3 * (N - 1)] */
  readonly tangents: Float32Array;
  /** Bishop reference frame director u per edge [3 * (N - 1)] */
  readonly bishopU: Float32Array;
  /** Bishop reference frame director v = t x u per edge [3 * (N - 1)] */
  readonly bishopV: Float32Array;
  /** Material frame twist angle θ_i [N - 1] relative to Bishop frame [rad] */
  readonly twistAngles: Float32Array;
  /** Rest twist angle differences Δθ_bar_i [N - 2] [rad] */
  readonly restTwistDiffs: Float32Array;
  /** Per-vertex local major radius a(s) [N] in metres (modulated by flattening) */
  readonly radiusMajor: Float32Array;
  /** Per-vertex local minor radius b(s) [N] in metres */
  readonly radiusMinor: Float32Array;
  /** Periodic boundary pair: whether last vertex wraps to first in RUC */
  readonly periodicAxis: 'x' | 'y' | 'none';
  /** Total arc length L [m] */
  readonly totalLengthM: number;
}

export interface SweptYarnMeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  /** Per-vertex scalar field mapping back to centerline vertex index for strain/damage coloring */
  readonly centerlineVertexMap: Uint32Array;
  readonly yarnIndexMap: Uint16Array;
  readonly triangleCount: number;
  readonly vertexCount: number;
}

export interface YarnGeometryValidation {
  readonly valid: boolean;
  readonly maxFrameOrthogonalityError: number;
  readonly minSegmentLengthM: number;
  readonly maxSegmentLengthM: number;
  readonly totalLengthM: number;
  readonly issues: readonly string[];
}

/**
 * Evaluates a Catmull-Rom cubic spline through control points with optional periodic tangents.
 */
export function resampleCatmullRomCurve(
  controlPoints: readonly Vec3[],
  sampleCount: number,
  periodicOffset?: Vec3
): Vec3[] {
  const n = controlPoints.length;
  if (n < 2) return [...controlPoints];
  const segs = n - 1;
  const out: Vec3[] = [];
  const totalOut = Math.max(2, sampleCount);

  const getPt = (idx: number): Vec3 => {
    if (idx >= 0 && idx < n) return controlPoints[idx];
    if (periodicOffset) {
      if (idx < 0) {
        const ref = controlPoints[n - 1 + idx] ?? controlPoints[0];
        return [ref[0] - periodicOffset[0], ref[1] - periodicOffset[1], ref[2] - periodicOffset[2]];
      }
      const ref = controlPoints[idx - n + 1] ?? controlPoints[n - 1];
      return [ref[0] + periodicOffset[0], ref[1] + periodicOffset[1], ref[2] + periodicOffset[2]];
    }
    const clamped = Math.max(0, Math.min(n - 1, idx));
    return controlPoints[clamped];
  };

  for (let i = 0; i < totalOut; i++) {
    const u = (i / (totalOut - 1)) * segs;
    const seg = Math.min(segs - 1, Math.floor(u));
    const t = u - seg;
    const t2 = t * t;
    const t3 = t2 * t;

    const p0 = getPt(seg - 1);
    const p1 = getPt(seg);
    const p2 = getPt(seg + 1);
    const p3 = getPt(seg + 2);

    const x =
      0.5 *
      (2 * p1[0] +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
    const y =
      0.5 *
      (2 * p1[1] +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
    const z =
      0.5 *
      (2 * p1[2] +
        (-p0[2] + p2[2]) * t +
        (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 +
        (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3);
    out.push([x, y, z]);
  }

  return out;
}

/**
 * Reparameterizes a polyline by uniform arc length so discrete elastic rod elements
 * have balanced rest lengths and well-conditioned stiffness matrices.
 */
export function reparameterizeByArcLength(points: readonly Vec3[], targetCount: number): Vec3[] {
  const n = points.length;
  if (n < 2) return [...points];
  const cum = new Float64Array(n);
  cum[0] = 0;
  for (let i = 1; i < n; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const dz = points[i][2] - points[i - 1][2];
    cum[i] = cum[i - 1] + Math.hypot(dx, dy, dz);
  }
  const totalLen = cum[n - 1];
  if (totalLen <= 1e-12) return [...points];

  const count = Math.max(2, targetCount);
  const result: Vec3[] = new Array(count);
  result[0] = points[0];
  result[count - 1] = points[n - 1];

  let seg = 0;
  for (let k = 1; k < count - 1; k++) {
    const targetS = (k / (count - 1)) * totalLen;
    while (seg < n - 2 && cum[seg + 1] < targetS) {
      seg++;
    }
    const s0 = cum[seg];
    const s1 = cum[seg + 1];
    const alpha = s1 > s0 + 1e-14 ? (targetS - s0) / (s1 - s0) : 0;
    const a = points[seg];
    const b = points[seg + 1];
    result[k] = [
      a[0] + (b[0] - a[0]) * alpha,
      a[1] + (b[1] - a[1]) * alpha,
      a[2] + (b[2] - a[2]) * alpha
    ];
  }
  return result;
}

/**
 * Parallel-transports vector u from unit tangent t0 to unit tangent t1 via minimum-rotation Rodrigues formula.
 */
export function parallelTransportVector(
  u: readonly [number, number, number],
  t0: readonly [number, number, number],
  t1: readonly [number, number, number]
): [number, number, number] {
  const bx = t0[1] * t1[2] - t0[2] * t1[1];
  const by = t0[2] * t1[0] - t0[0] * t1[2];
  const bz = t0[0] * t1[1] - t0[1] * t1[0];
  const bLen = Math.hypot(bx, by, bz);

  if (bLen < 1e-10) {
    // Nearly collinear tangents — re-orthogonalize u against t1
    const dot = u[0] * t1[0] + u[1] * t1[1] + u[2] * t1[2];
    const rx = u[0] - dot * t1[0];
    const ry = u[1] - dot * t1[1];
    const rz = u[2] - dot * t1[2];
    const rLen = Math.hypot(rx, ry, rz) || 1;
    return [rx / rLen, ry / rLen, rz / rLen];
  }

  const ax = bx / bLen;
  const ay = by / bLen;
  const az = bz / bLen;
  const dotT = Math.max(-1, Math.min(1, t0[0] * t1[0] + t0[1] * t1[1] + t0[2] * t1[2]));
  const cosA = dotT;
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Rodrigues rotation of u around unit axis a by angle A
  const kDotU = ax * u[0] + ay * u[1] + az * u[2];
  const kCrossUx = ay * u[2] - az * u[1];
  const kCrossUy = az * u[0] - ax * u[2];
  const kCrossUz = ax * u[1] - ay * u[0];

  const rx = u[0] * cosA + kCrossUx * sinA + ax * kDotU * (1 - cosA);
  const ry = u[1] * cosA + kCrossUy * sinA + ay * kDotU * (1 - cosA);
  const rz = u[2] * cosA + kCrossUz * sinA + az * kDotU * (1 - cosA);
  const rLen = Math.hypot(rx, ry, rz) || 1;
  return [rx / rLen, ry / rLen, rz / rLen];
}

/**
 * Recomputes tangents and Bishop parallel-transport frames for a YarnCenterline in-place.
 * Uses fabric normal (0, 0, 1) as the initial reference normal whenever non-collinear with t_0.
 */
export function updateBishopFrames(yarn: YarnCenterline): void {
  const n = yarn.vertexCount;
  const edges = n - 1;
  const pos = yarn.positions;

  for (let i = 0; i < edges; i++) {
    const dx = pos[(i + 1) * 3] - pos[i * 3];
    const dy = pos[(i + 1) * 3 + 1] - pos[i * 3 + 1];
    const dz = pos[(i + 1) * 3 + 2] - pos[i * 3 + 2];
    const len = Math.hypot(dx, dy, dz) || 1e-12;
    yarn.tangents[i * 3] = dx / len;
    yarn.tangents[i * 3 + 1] = dy / len;
    yarn.tangents[i * 3 + 2] = dz / len;
  }

  // Initial Bishop normal u_0 aligned close to fabric normal Z = (0,0,1)
  const t0x = yarn.tangents[0];
  const t0y = yarn.tangents[1];
  const t0z = yarn.tangents[2];
  let refX = 0;
  let refY = 0;
  let refZ = 1;
  if (Math.abs(t0z) > 0.92) {
    refX = 1;
    refY = 0;
    refZ = 0;
  }
  const dot0 = refX * t0x + refY * t0y + refZ * t0z;
  let ux = refX - dot0 * t0x;
  let uy = refY - dot0 * t0y;
  let uz = refZ - dot0 * t0z;
  const u0Len = Math.hypot(ux, uy, uz) || 1;
  ux /= u0Len;
  uy /= u0Len;
  uz /= u0Len;

  yarn.bishopU[0] = ux;
  yarn.bishopU[1] = uy;
  yarn.bishopU[2] = uz;
  yarn.bishopV[0] = t0y * uz - t0z * uy;
  yarn.bishopV[1] = t0z * ux - t0x * uz;
  yarn.bishopV[2] = t0x * uy - t0y * ux;

  for (let i = 1; i < edges; i++) {
    const prevT: [number, number, number] = [
      yarn.tangents[(i - 1) * 3],
      yarn.tangents[(i - 1) * 3 + 1],
      yarn.tangents[(i - 1) * 3 + 2]
    ];
    const curT: [number, number, number] = [
      yarn.tangents[i * 3],
      yarn.tangents[i * 3 + 1],
      yarn.tangents[i * 3 + 2]
    ];
    const prevU: [number, number, number] = [
      yarn.bishopU[(i - 1) * 3],
      yarn.bishopU[(i - 1) * 3 + 1],
      yarn.bishopU[(i - 1) * 3 + 2]
    ];
    const transported = parallelTransportVector(prevU, prevT, curT);
    const dotUT = transported[0] * curT[0] + transported[1] * curT[1] + transported[2] * curT[2];
    let nuX = transported[0] - dotUT * curT[0];
    let nuY = transported[1] - dotUT * curT[1];
    let nuZ = transported[2] - dotUT * curT[2];
    const nuLen = Math.hypot(nuX, nuY, nuZ) || 1;
    nuX /= nuLen;
    nuY /= nuLen;
    nuZ /= nuLen;
    yarn.bishopU[i * 3] = nuX;
    yarn.bishopU[i * 3 + 1] = nuY;
    yarn.bishopU[i * 3 + 2] = nuZ;
    // v = t x u
    yarn.bishopV[i * 3] = curT[1] * nuZ - curT[2] * nuY;
    yarn.bishopV[i * 3 + 1] = curT[2] * nuX - curT[0] * nuZ;
    yarn.bishopV[i * 3 + 2] = curT[0] * nuY - curT[1] * nuX;
  }
}

/**
 * Constructs a complete YarnCenterline from sampled 3D points, populating arc lengths,
 * rest edge lengths, Bishop frames, physical twist angles, and optional per-vertex flattening.
 */
export function buildYarnCenterline(params: {
  readonly id: string;
  readonly role: YarnRole;
  readonly yarnIndex: number;
  readonly definition: YarnDefinition;
  readonly points: readonly Vec3[];
  readonly periodicAxis: 'x' | 'y' | 'none';
  /** Optional per-vertex cross-section flattening scalar ∈ [0.6, 1.0] (reduces minor radius, widens major radius to preserve area) */
  readonly flatteningProfile?: Float32Array;
}): YarnCenterline {
  const n = params.points.length;
  const edges = Math.max(1, n - 1);
  const positions = new Float32Array(n * 3);
  const restPositions = new Float32Array(n * 3);
  const arcLengths = new Float32Array(n);
  const restEdgeLengths = new Float32Array(edges);
  const tangents = new Float32Array(edges * 3);
  const bishopU = new Float32Array(edges * 3);
  const bishopV = new Float32Array(edges * 3);
  const twistAngles = new Float32Array(edges);
  const restTwistDiffs = new Float32Array(Math.max(1, n - 2));
  const radiusMajor = new Float32Array(n);
  const radiusMinor = new Float32Array(n);

  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = params.points[i];
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = p[1];
    positions[i * 3 + 2] = p[2];
    restPositions[i * 3] = p[0];
    restPositions[i * 3 + 1] = p[1];
    restPositions[i * 3 + 2] = p[2];

    if (i > 0) {
      const prev = params.points[i - 1];
      const len = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      restEdgeLengths[i - 1] = Math.max(1e-9, len);
      s += len;
    }
    arcLengths[i] = s;

    // Area-preserving contact flattening: b' = b * flat, a' = a / sqrt(flat)
    const flat = params.flatteningProfile
      ? Math.max(0.62, Math.min(1.0, params.flatteningProfile[i]))
      : 1.0;
    radiusMinor[i] = params.definition.radiusMinorM * flat;
    radiusMajor[i] = params.definition.radiusMajorM / Math.sqrt(flat);
  }

  // Twist angle θ(s) = 2π * twistTurnsPerM * s_mid
  const twistRadPerM = 2 * Math.PI * params.definition.twistTurnsPerM;
  for (let e = 0; e < edges; e++) {
    const sMid = 0.5 * (arcLengths[e] + arcLengths[e + 1]);
    twistAngles[e] = twistRadPerM * sMid;
  }
  for (let i = 0; i < n - 2; i++) {
    restTwistDiffs[i] = twistAngles[i + 1] - twistAngles[i];
  }

  const yarn: YarnCenterline = {
    id: params.id,
    role: params.role,
    yarnIndex: params.yarnIndex,
    definition: params.definition,
    vertexCount: n,
    positions,
    restPositions,
    arcLengths,
    restEdgeLengths,
    tangents,
    bishopU,
    bishopV,
    twistAngles,
    restTwistDiffs,
    radiusMajor,
    radiusMinor,
    periodicAxis: params.periodicAxis,
    totalLengthM: s
  };

  updateBishopFrames(yarn);
  return yarn;
}

/**
 * Evaluates a cross-section contour point (localU, localV) at azimuthal angle φ ∈ [0, 2π].
 */
function evalCrossSectionPoint(
  shape: CrossSectionShape,
  a: number,
  b: number,
  phi: number
): [number, number] {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  if (shape === 'circular') {
    const r = 0.5 * (a + b);
    return [r * c, r * s];
  }
  if (shape === 'lenticular') {
    // Superellipse lens cross-section typical of flattened woven filaments
    const signC = c >= 0 ? 1 : -1;
    const signS = s >= 0 ? 1 : -1;
    return [a * signC * Math.pow(Math.abs(c), 0.85), b * signS * Math.pow(Math.abs(s), 1.15)];
  }
  return [a * c, b * s];
}

/**
 * Generates a swept 3D triangle mesh for an array of YarnCenterlines with configurable
 * radial segments (LOD) and optional broken-segment masking for structural damage.
 */
export function buildSweptYarnsMesh(
  yarns: readonly YarnCenterline[],
  options?: {
    readonly radialSegments?: number;
    readonly axialStride?: number;
    readonly brokenSegmentsByYarn?: ReadonlyArray<Uint8Array | undefined>;
    readonly showTwistHelixUv?: boolean;
  }
): SweptYarnMeshData {
  const radial = Math.max(6, Math.min(20, options?.radialSegments ?? 10));
  const stride = Math.max(1, options?.axialStride ?? 1);
  const ringVerts = radial + 1; // +1 seam column for clean UV wrapping

  // Pre-calculate exact vertex and index counts
  let totalVerts = 0;
  let totalIndices = 0;
  const sampledCounts: number[] = [];

  for (let yi = 0; yi < yarns.length; yi++) {
    const y = yarns[yi];
    let count = 0;
    for (let i = 0; i < y.vertexCount; i += stride) count++;
    if ((y.vertexCount - 1) % stride !== 0) count++;
    sampledCounts.push(count);
    totalVerts += count * ringVerts;
    totalIndices += Math.max(0, count - 1) * radial * 6;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);
  const centerlineVertexMap = new Uint32Array(totalVerts);
  const yarnIndexMap = new Uint16Array(totalVerts);

  let vOffset = 0;
  let iOffset = 0;

  for (let yi = 0; yi < yarns.length; yi++) {
    const yarn = yarns[yi];
    const brokenMask = options?.brokenSegmentsByYarn?.[yi];
    const n = yarn.vertexCount;
    const edges = n - 1;
    const shape = yarn.definition.crossSectionShape;
    const twistScale = options?.showTwistHelixUv === false ? 0 : yarn.definition.twistTurnsPerM;

    const sampleIndices: number[] = [];
    for (let i = 0; i < n; i += stride) sampleIndices.push(i);
    if (sampleIndices[sampleIndices.length - 1] !== n - 1) sampleIndices.push(n - 1);

    const baseVertexOfYarn = vOffset;

    for (let si = 0; si < sampleIndices.length; si++) {
      const vi = sampleIndices[si];
      const px = yarn.positions[vi * 3];
      const py = yarn.positions[vi * 3 + 1];
      const pz = yarn.positions[vi * 3 + 2];

      // Vertex-averaged Bishop frame (u aligned near fabric normal Z, v in-plane)
      const e0 = Math.max(0, vi - 1);
      const e1 = Math.min(edges - 1, vi);

      let ux = 0.5 * (yarn.bishopU[e0 * 3] + yarn.bishopU[e1 * 3]);
      let uy = 0.5 * (yarn.bishopU[e0 * 3 + 1] + yarn.bishopU[e1 * 3 + 1]);
      let uz = 0.5 * (yarn.bishopU[e0 * 3 + 2] + yarn.bishopU[e1 * 3 + 2]);
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;

      let vx = 0.5 * (yarn.bishopV[e0 * 3] + yarn.bishopV[e1 * 3]);
      let vy = 0.5 * (yarn.bishopV[e0 * 3 + 1] + yarn.bishopV[e1 * 3 + 1]);
      let vz = 0.5 * (yarn.bishopV[e0 * 3 + 2] + yarn.bishopV[e1 * 3 + 2]);
      const vLen = Math.hypot(vx, vy, vz) || 1;
      vx /= vLen;
      vy /= vLen;
      vz /= vLen;

      const a = yarn.radiusMajor[vi];
      const b = yarn.radiusMinor[vi];
      const arcS = yarn.arcLengths[vi];
      const uvAlong = arcS * 250; // ~4 mm per UV tile
      const twistShiftU = arcS * twistScale;

      for (let r = 0; r <= radial; r++) {
        const frac = r / radial;
        const phi = frac * Math.PI * 2;
        // Note: major radius a lies in-plane along bishopV, minor thickness b lies normal along bishopU
        const [localV, localU] = evalCrossSectionPoint(shape, a, b, phi);

        const ox = ux * localU + vx * localV;
        const oy = uy * localU + vy * localV;
        const oz = uz * localU + vz * localV;

        positions[vOffset * 3] = px + ox;
        positions[vOffset * 3 + 1] = py + oy;
        positions[vOffset * 3 + 2] = pz + oz;

        // Outward elliptical normal
        const nxLocal = localU / Math.max(1e-12, b * b);
        const nyLocal = localV / Math.max(1e-12, a * a);
        let nx = ux * nxLocal + vx * nyLocal;
        let ny = uy * nxLocal + vy * nyLocal;
        let nz = uz * nxLocal + vz * nyLocal;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        normals[vOffset * 3] = nx;
        normals[vOffset * 3 + 1] = ny;
        normals[vOffset * 3 + 2] = nz;

        uvs[vOffset * 2] = frac + twistShiftU;
        uvs[vOffset * 2 + 1] = uvAlong;

        centerlineVertexMap[vOffset] = vi;
        yarnIndexMap[vOffset] = yi;
        vOffset++;
      }
    }

    // Stitch quad strips between consecutive rings (skipping broken segments when damaged)
    for (let si = 0; si < sampleIndices.length - 1; si++) {
      const segStart = sampleIndices[si];
      const segEnd = sampleIndices[si + 1];
      let isBroken = false;
      if (brokenMask) {
        for (let e = segStart; e < segEnd; e++) {
          if (brokenMask[e]) {
            isBroken = true;
            break;
          }
        }
      }
      if (isBroken) continue;

      const rowA = baseVertexOfYarn + si * ringVerts;
      const rowB = baseVertexOfYarn + (si + 1) * ringVerts;
      for (let r = 0; r < radial; r++) {
        const a0 = rowA + r;
        const a1 = rowA + r + 1;
        const b0 = rowB + r;
        const b1 = rowB + r + 1;
        indices[iOffset++] = a0;
        indices[iOffset++] = b0;
        indices[iOffset++] = a1;
        indices[iOffset++] = a1;
        indices[iOffset++] = b0;
        indices[iOffset++] = b1;
      }
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices: iOffset === indices.length ? indices : indices.subarray(0, iOffset),
    centerlineVertexMap,
    yarnIndexMap,
    triangleCount: Math.floor(iOffset / 3),
    vertexCount: vOffset
  };
}

/**
 * Validates mathematical continuity, non-degenerate edge lengths, and orthonormal Bishop frames.
 */
export function validateYarnGeometry(yarn: YarnCenterline): YarnGeometryValidation {
  const issues: string[] = [];
  let maxOrthoErr = 0;
  let minSeg = Infinity;
  let maxSeg = 0;

  for (let i = 0; i < yarn.positions.length; i++) {
    if (!Number.isFinite(yarn.positions[i])) {
      issues.push(`Non-finite coordinate at index ${i}`);
      break;
    }
  }

  const edges = yarn.vertexCount - 1;
  for (let e = 0; e < edges; e++) {
    const l = yarn.restEdgeLengths[e];
    if (l < minSeg) minSeg = l;
    if (l > maxSeg) maxSeg = l;
    if (l <= 1e-8) {
      issues.push(`Degenerate edge ${e} with length ${l}`);
    }

    const tx = yarn.tangents[e * 3];
    const ty = yarn.tangents[e * 3 + 1];
    const tz = yarn.tangents[e * 3 + 2];
    const ux = yarn.bishopU[e * 3];
    const uy = yarn.bishopU[e * 3 + 1];
    const uz = yarn.bishopU[e * 3 + 2];
    const vx = yarn.bishopV[e * 3];
    const vy = yarn.bishopV[e * 3 + 1];
    const vz = yarn.bishopV[e * 3 + 2];

    const errTU = Math.abs(tx * ux + ty * uy + tz * uz);
    const errTV = Math.abs(tx * vx + ty * vy + tz * vz);
    const errUV = Math.abs(ux * vx + uy * vy + uz * vz);
    const errNorm =
      Math.abs(Math.hypot(tx, ty, tz) - 1) +
      Math.abs(Math.hypot(ux, uy, uz) - 1) +
      Math.abs(Math.hypot(vx, vy, vz) - 1);
    maxOrthoErr = Math.max(maxOrthoErr, errTU, errTV, errUV, errNorm);
  }

  if (maxOrthoErr > 1e-4) {
    issues.push(`Bishop frame orthogonality drift exceeded tolerance: ${maxOrthoErr.toExponential(2)}`);
  }

  return {
    valid: issues.length === 0,
    maxFrameOrthogonalityError: maxOrthoErr,
    minSegmentLengthM: Number.isFinite(minSeg) ? minSeg : 0,
    maxSegmentLengthM: maxSeg,
    totalLengthM: yarn.totalLengthM,
    issues
  };
}
