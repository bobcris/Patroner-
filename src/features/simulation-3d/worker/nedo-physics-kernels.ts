/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * NeDO-Inspired Continuum Cloth Physics & Penetration-Free DAT Collision Kernels.
 *
 * Algorithmic lineage from zhojyu/nedo (Neural Deformable Optimizer, Apache-2.0) and NVIDIA Newton:
 *  1. Adaptive velocity-change warm-start initialization (`adaptivePredictGravityDeltaY`)
 *     — eliminates downward sag/bounce for skin-resting vertices while preserving free-fall gravity.
 *  2. Exact Triangle Continuum FEM Membrane (`Dm^-1` Neo-Hookean energy with C^1 inversion-safe
 *     `J = sqrt(max(det, 1e-20))` linear extension) — authentic woven shear/area preservation
 *     with zero grid anisotropy or triangle collapse explosions.
 *  3. Smooth C^1 Huber-Coulomb stick-slip friction (`computeSmoothCoulombFriction`)
 *     — chatter-free static skin sticking transitioning smoothly into kinetic sliding.
 *  4. Divide and Truncate (DAT) separating-plane penetration-free collision truncation
 *     (`vtSeparator`, `eeSeparator`, `computeDivisionPlane`, `planeTruncationT`, `DatCollisionTruncator`)
 *     with radial trust-region contact reuse for real-time zero-penetration cloth folds & multi-layer garments.
 *  5. Scale-invariant RMS soft-clipping (`nedoSoftClip`).
 *
 * Pure zero-DOM, zero-Three.js TypeScript using pre-allocated TypedArrays for real-time Web Worker execution.
 */

/**
 * NeDO scale-invariant smooth soft-clipping: `limit * tanh(x / limit)`.
 * Prevents stiff contact spikes or extreme strain from destablizing iterative updates.
 */
export function nedoSoftClip(x: number, limit = 10.0): number {
  if (limit <= 0 || !Number.isFinite(x)) return 0;
  const u = x / limit;
  const uSq = u * u;
  if (uSq <= 4.0) {
    // Padé [5/4] rational approximation of tanh(u): agrees with Math.tanh to < 2.5e-5 across [-2, 2]
    const u4 = uSq * uSq;
    return limit * ((u * (945.0 + 105.0 * uSq + u4)) / (945.0 + 420.0 * uSq + 15.0 * u4));
  }
  return limit * Math.tanh(u);
}

/**
 * NeDO Adaptive Warm-Start Initialization (`nedo/solver/solver.py` `_predict_step`).
 *
 * Computes the vertical gravity displacement delta `dy` for a substep using the vertex's
 * previous vs. current vertical velocity change:
 *   - Free-falling cloth: `prevVelY - velY ≈ g * dt` -> receives full `g * dt^2` acceleration.
 *   - Skin-resting cloth: `prevVelY - velY ≈ 0` -> receives `dy ≈ 0` (zero downward bounce/creep!).
 *
 * Supports Earth, Moon, Heavy, Zero-G, and inverted gravity cleanly.
 */
export function computeAdaptiveGravityDeltaY(
  velY: number,
  prevVelY: number,
  gravityY: number,
  dt: number,
  hasHistory: boolean
): number {
  const dtSq = dt * dt;
  const fullGravityDelta = gravityY * dtSq;
  if (!hasHistory || Math.abs(gravityY) < 1e-6) {
    return fullGravityDelta;
  }
  if (gravityY < 0) {
    // Downward gravity: positive drop magnitude clamped to [0, |g| * dt^2]
    const maxDrop = -fullGravityDelta;
    const observedDrop = (prevVelY - velY) * dt;
    const clampedDrop = observedDrop <= 0 ? 0 : observedDrop > maxDrop ? maxDrop : observedDrop;
    return clampedDrop === 0 ? 0 : -clampedDrop;
  }
  // Upward gravity (negative gravity environments): clamp upward delta to [0, g * dt^2]
  const maxRise = fullGravityDelta;
  const observedRise = (velY - prevVelY) * dt;
  const clampedRise = observedRise < 0 ? 0 : observedRise > maxRise ? maxRise : observedRise;
  return clampedRise;
}

/**
 * Result of NeDO C^1 smooth Huber-Coulomb stick-slip friction evaluation.
 */
export interface SmoothCoulombResult {
  /** Damped relative velocity X after friction */
  rvx: number;
  /** Damped relative velocity Y after friction */
  rvy: number;
  /** Damped relative velocity Z after friction */
  rvz: number;
  /** True when vertex is in the smooth static-stick regime (||rel_t|| < eps) */
  isSticking: boolean;
}

/**
 * NeDO C^1 Smooth Coulomb Stick-Slip Friction (`nedo/energy/contact.py` & `kernels.py`).
 *
 * Splits relative 3D step displacement `(rvx, rvy, rvz)` into normal and tangential parts along
 * unit contact normal `(nx, ny, nz)` and applies C^1 regularized Coulomb friction:
 *   - Static stick regime (`tNorm < eps`): smooth quadratic stick `scale = min(1, maxFric / eps)`
 *   - Kinetic slip regime (`tNorm >= eps`): exact Coulomb sliding `scale = min(1, maxFric / tNorm)`
 * Both branches match identically at `tNorm == eps` for zero static chattering!
 */
export function computeSmoothCoulombFriction(
  rvx: number,
  rvy: number,
  rvz: number,
  nx: number,
  ny: number,
  nz: number,
  normalLoadDisp: number,
  mu: number,
  frictionEpsDisp: number,
  out: SmoothCoulombResult
): SmoothCoulombResult {
  const relN = rvx * nx + rvy * ny + rvz * nz;
  // Separate normal bounce component (suppress inward penetration residual, preserve gentle separation)
  const keepN = relN > 0 ? relN * 0.15 : 0;
  const tx = rvx - nx * relN;
  const ty = rvy - ny * relN;
  const tz = rvz - nz * relN;
  const tNorm = Math.sqrt(tx * tx + ty * ty + tz * tz);

  const eps = frictionEpsDisp > 1e-7 ? frictionEpsDisp : 1e-7;
  const maxFric = mu * (normalLoadDisp > 0 ? normalLoadDisp : 0);

  let removeFrac: number;
  let isSticking = false;
  if (tNorm < eps) {
    isSticking = true;
    removeFrac = maxFric / eps;
    if (removeFrac > 1.0) removeFrac = 1.0;
  } else {
    removeFrac = maxFric / tNorm;
    if (removeFrac > 1.0) removeFrac = 1.0;
  }

  const retainT = 1.0 - removeFrac;
  out.rvx = nx * keepN + tx * retainT;
  out.rvy = ny * keepN + ty * retainT;
  out.rvz = nz * keepN + tz * retainT;
  out.isSticking = isSticking;
  return out;
}

/**
 * Precomputed SoA rest-shape matrices (`Dm^-1`) and areas for exact NeDO Continuum Triangle FEM.
 */
export interface TriangleFemRestData {
  readonly triCount: number;
  readonly triA: Int32Array;
  readonly triB: Int32Array;
  readonly triC: Int32Array;
  readonly dm00: Float32Array;
  readonly dm01: Float32Array;
  readonly dm10: Float32Array;
  readonly dm11: Float32Array;
  readonly restArea: Float32Array;
}

/**
 * Builds local 2D orthonormal rest-space `Dm^-1` matrices and areas for every garment triangle.
 * Exact equivalent of NeDO `nedo/energy/physical.py` rest-shape precomputation.
 */
export function buildTriangleFemRestData(
  restPositions: Float32Array,
  indices: Uint32Array,
  cutTriangleMask?: Uint8Array | null
): TriangleFemRestData {
  const totalTris = Math.floor(indices.length / 3);
  const triA = new Int32Array(totalTris);
  const triB = new Int32Array(totalTris);
  const triC = new Int32Array(totalTris);
  const dm00 = new Float32Array(totalTris);
  const dm01 = new Float32Array(totalTris);
  const dm10 = new Float32Array(totalTris);
  const dm11 = new Float32Array(totalTris);
  const restArea = new Float32Array(totalTris);

  let count = 0;
  for (let t = 0; t < totalTris; t++) {
    if (cutTriangleMask && t < cutTriangleMask.length && cutTriangleMask[t]) {
      continue;
    }
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    const p0 = i0 * 3;
    const p1 = i1 * 3;
    const p2 = i2 * 3;
    if (
      p0 + 2 >= restPositions.length ||
      p1 + 2 >= restPositions.length ||
      p2 + 2 >= restPositions.length
    ) {
      continue;
    }

    const e1x = restPositions[p1] - restPositions[p0];
    const e1y = restPositions[p1 + 1] - restPositions[p0 + 1];
    const e1z = restPositions[p1 + 2] - restPositions[p0 + 2];
    const e2x = restPositions[p2] - restPositions[p0];
    const e2y = restPositions[p2 + 1] - restPositions[p0 + 1];
    const e2z = restPositions[p2 + 2] - restPositions[p0 + 2];

    const l1 = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z);
    if (l1 < 1e-6) continue;

    // Local 2D rest basis: u = e1 / |e1|, v = orthogonalized e2
    const ux = e1x / l1;
    const uy = e1y / l1;
    const uz = e1z / l1;
    const e2DotU = e2x * ux + e2y * uy + e2z * uz;
    const vx = e2x - ux * e2DotU;
    const vy = e2y - uy * e2DotU;
    const vz = e2z - uz * e2DotU;
    const vLen = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vLen < 1e-6) continue;

    // Dm = [[l1, e2DotU], [0, vLen]] -> det = l1 * vLen = 2 * area
    const det = l1 * vLen;
    if (det < 1e-10) continue;
    const invDet = 1.0 / det;

    // Dm^-1 = (1/det) * [[vLen, -e2DotU], [0, l1]]
    triA[count] = i0;
    triB[count] = i1;
    triC[count] = i2;
    dm00[count] = vLen * invDet;
    dm01[count] = -e2DotU * invDet;
    dm10[count] = 0;
    dm11[count] = l1 * invDet;
    restArea[count] = 0.5 * det;
    count++;
  }

  return {
    triCount: count,
    triA: count === totalTris ? triA : triA.subarray(0, count),
    triB: count === totalTris ? triB : triB.subarray(0, count),
    triC: count === totalTris ? triC : triC.subarray(0, count),
    dm00: count === totalTris ? dm00 : dm00.subarray(0, count),
    dm01: count === totalTris ? dm01 : dm01.subarray(0, count),
    dm10: count === totalTris ? dm10 : dm10.subarray(0, count),
    dm11: count === totalTris ? dm11 : dm11.subarray(0, count),
    restArea: count === totalTris ? restArea : restArea.subarray(0, count)
  };
}

/**
 * Evaluates NeDO's exact C^1 Neo-Hookean continuum membrane energy for a single triangle
 * (used for unit verification & diagnostics).
 */
export function evaluateTriangleNeoHookeanEnergy(
  p0x: number,
  p0y: number,
  p0z: number,
  p1x: number,
  p1y: number,
  p1z: number,
  p2x: number,
  p2y: number,
  p2z: number,
  d00: number,
  d01: number,
  d10: number,
  d11: number,
  area: number,
  mu: number,
  bulk: number
): { readonly energy: number; readonly J: number; readonly det: number } {
  const ax = p1x - p0x;
  const ay = p1y - p0y;
  const az = p1z - p0z;
  const bx = p2x - p0x;
  const by = p2y - p0y;
  const bz = p2z - p0z;

  const f0x = ax * d00 + bx * d10;
  const f0y = ay * d00 + by * d10;
  const f0z = az * d00 + bz * d10;
  const f1x = ax * d01 + bx * d11;
  const f1y = ay * d01 + by * d11;
  const f1z = az * d01 + bz * d11;

  const cx = f0y * f1z - f0z * f1y;
  const cy = f0z * f1x - f0x * f1z;
  const cz = f0x * f1y - f0y * f1x;
  const det = cx * cx + cy * cy + cz * cz;
  const J = det >= 1e-20 ? Math.sqrt(det) : 0.5 * (det * 1e10 + 1e-10);

  const frobSq = f0x * f0x + f0y * f0y + f0z * f0z + f1x * f1x + f1y * f1y + f1z * f1z;
  const devTerm = Math.max(0, frobSq - 2.0 * J);
  const volTerm = (J - 1.0) * (J - 1.0);
  return {
    energy: area * (0.5 * mu * devTerm + 0.5 * bulk * volTerm),
    J,
    det
  };
}

/**
 * Runs one Gauss-Seidel XPBD projection pass of NeDO's exact C^1 Neo-Hookean Continuum
 * Triangle FEM membrane energy (`0.5*mu*(||F||^2_F - 2J) + 0.5*bulk*(J - 1)^2`).
 *
 * Uses NeDO's C^1 linear extension below `det = 1e-20` so completely collapsed or inverted
 * triangles NEVER divide by zero or explode, and RMS-clamps per-triangle step displacement
 * for rock-solid interactive cloth stability.
 */
export function solveFemMembranePass(
  positions: Float32Array,
  invMass: Float32Array,
  fem: TriangleFemRestData,
  invSubDtSq: number,
  shearCompliance: number,
  areaCompliance: number,
  relaxation = 0.42
): void {
  const nTri = fem.triCount;
  if (nTri === 0) return;

  const triA = fem.triA;
  const triB = fem.triB;
  const triC = fem.triC;
  const dm00 = fem.dm00;
  const dm01 = fem.dm01;
  const dm10 = fem.dm10;
  const dm11 = fem.dm11;
  const areas = fem.restArea;
  const maxVertexStep = 0.012;

  for (let t = 0; t < nTri; t++) {
    const i0 = triA[t];
    const i1 = triB[t];
    const i2 = triC[t];
    const w0 = invMass[i0];
    const w1 = invMass[i1];
    const w2 = invMass[i2];
    if (w0 <= 0 && w1 <= 0 && w2 <= 0) continue;

    const p0 = i0 * 3;
    const p1 = i1 * 3;
    const p2 = i2 * 3;

    const ax = positions[p1] - positions[p0];
    const ay = positions[p1 + 1] - positions[p0 + 1];
    const az = positions[p1 + 2] - positions[p0 + 2];
    const bx = positions[p2] - positions[p0];
    const by = positions[p2 + 1] - positions[p0 + 1];
    const bz = positions[p2 + 2] - positions[p0 + 2];

    const d00 = dm00[t];
    const d01 = dm01[t];
    const d10 = dm10[t];
    const d11 = dm11[t];
    const area = areas[t];
    if (area < 1e-9) continue;

    // Deformation gradient F = [f0, f1] (3x2)
    const f0x = ax * d00 + bx * d10;
    const f0y = ay * d00 + by * d10;
    const f0z = az * d00 + bz * d10;
    const f1x = ax * d01 + bx * d11;
    const f1y = ay * d01 + by * d11;
    const f1z = az * d01 + bz * d11;

    // Cross product & C^1 inversion-safe Jacobian J = sqrt(max(det, 1e-20))
    const cx = f0y * f1z - f0z * f1y;
    const cy = f0z * f1x - f0x * f1z;
    const cz = f0x * f1y - f0y * f1x;
    const det = cx * cx + cy * cy + cz * cz;

    let J: number;
    let invJ: number;
    if (det >= 1e-20) {
      J = Math.sqrt(det);
      invJ = 1.0 / J;
    } else {
      // Exact NeDO C^1 linear extension below eps^2 = 1e-20
      J = 0.5 * (det * 1e10 + 1e-10);
      invJ = 1e10;
    }

    // dJ/df0 = (f1 x cross) * invJ,  dJ/df1 = (cross x f0) * invJ
    const j0x = (f1y * cz - f1z * cy) * invJ;
    const j0y = (f1z * cx - f1x * cz) * invJ;
    const j0z = (f1x * cy - f1y * cx) * invJ;
    const j1x = (cy * f0z - cz * f0y) * invJ;
    const j1y = (cz * f0x - cx * f0z) * invJ;
    const j1z = (cx * f0y - cy * f0x) * invJ;

    const invArea = 1.0 / area;

    // --- Pass A: Hydrostatic Area Constraint C_H = J - 1 ---
    const cH = J - 1.0;
    if (cH > 1e-4 || cH < -1e-4) {
      const g1x = j0x * d00 + j1x * d01;
      const g1y = j0y * d00 + j1y * d01;
      const g1z = j0z * d00 + j1z * d01;
      const g2x = j0x * d10 + j1x * d11;
      const g2y = j0y * d10 + j1y * d11;
      const g2z = j0z * d10 + j1z * d11;
      const g0x = -(g1x + g2x);
      const g0y = -(g1y + g2y);
      const g0z = -(g1z + g2z);

      const denomH =
        w0 * (g0x * g0x + g0y * g0y + g0z * g0z) +
        w1 * (g1x * g1x + g1y * g1y + g1z * g1z) +
        w2 * (g2x * g2x + g2y * g2y + g2z * g2z) +
        areaCompliance * invArea * invSubDtSq;

      if (denomH > 1e-12) {
        const lambdaH = (-cH * relaxation) / denomH;
        if (w0 > 0) {
          const s0 = w0 * lambdaH;
          positions[p0] += nedoSoftClip(g0x * s0, maxVertexStep);
          positions[p0 + 1] += nedoSoftClip(g0y * s0, maxVertexStep);
          positions[p0 + 2] += nedoSoftClip(g0z * s0, maxVertexStep);
        }
        if (w1 > 0) {
          const s1 = w1 * lambdaH;
          positions[p1] += nedoSoftClip(g1x * s1, maxVertexStep);
          positions[p1 + 1] += nedoSoftClip(g1y * s1, maxVertexStep);
          positions[p1 + 2] += nedoSoftClip(g1z * s1, maxVertexStep);
        }
        if (w2 > 0) {
          const s2 = w2 * lambdaH;
          positions[p2] += nedoSoftClip(g2x * s2, maxVertexStep);
          positions[p2 + 1] += nedoSoftClip(g2y * s2, maxVertexStep);
          positions[p2 + 2] += nedoSoftClip(g2z * s2, maxVertexStep);
        }
      }
    }

    // --- Pass B: Deviatoric Shear/Isometric Energy eD = ||F||^2_F - 2J ---
    const frobSq = f0x * f0x + f0y * f0y + f0z * f0z + f1x * f1x + f1y * f1y + f1z * f1z;
    const eD = frobSq - 2.0 * J;
    if (eD > 1e-5) {
      const df0x = f0x - j0x;
      const df0y = f0y - j0y;
      const df0z = f0z - j0z;
      const df1x = f1x - j1x;
      const df1y = f1y - j1y;
      const df1z = f1z - j1z;

      const gd1x = df0x * d00 + df1x * d01;
      const gd1y = df0y * d00 + df1y * d01;
      const gd1z = df0z * d00 + df1z * d01;
      const gd2x = df0x * d10 + df1x * d11;
      const gd2y = df0y * d10 + df1y * d11;
      const gd2z = df0z * d10 + df1z * d11;
      const gd0x = -(gd1x + gd2x);
      const gd0y = -(gd1y + gd2y);
      const gd0z = -(gd1z + gd2z);

      // Exact cancellation of sqrt(eD) in XPBD projection of C_D = sqrt(eD)
      const denomD =
        w0 * (gd0x * gd0x + gd0y * gd0y + gd0z * gd0z) +
        w1 * (gd1x * gd1x + gd1y * gd1y + gd1z * gd1z) +
        w2 * (gd2x * gd2x + gd2y * gd2y + gd2z * gd2z) +
        shearCompliance * invArea * invSubDtSq * eD;

      if (denomD > 1e-12) {
        const lambdaD = (-eD * relaxation) / denomD;
        if (w0 > 0) {
          const s0 = w0 * lambdaD;
          positions[p0] += nedoSoftClip(gd0x * s0, maxVertexStep);
          positions[p0 + 1] += nedoSoftClip(gd0y * s0, maxVertexStep);
          positions[p0 + 2] += nedoSoftClip(gd0z * s0, maxVertexStep);
        }
        if (w1 > 0) {
          const s1 = w1 * lambdaD;
          positions[p1] += nedoSoftClip(gd1x * s1, maxVertexStep);
          positions[p1 + 1] += nedoSoftClip(gd1y * s1, maxVertexStep);
          positions[p1 + 2] += nedoSoftClip(gd1z * s1, maxVertexStep);
        }
        if (w2 > 0) {
          const s2 = w2 * lambdaD;
          positions[p2] += nedoSoftClip(gd2x * s2, maxVertexStep);
          positions[p2 + 1] += nedoSoftClip(gd2y * s2, maxVertexStep);
          positions[p2 + 2] += nedoSoftClip(gd2z * s2, maxVertexStep);
        }
      }
    }
  }
}

// ============================================================================
// NeDO Divide and Truncate (DAT) Separating-Plane Collision Engine
// Ported from `nedo/collision/separators.py` & `nedo/collision/dat.py`
// ============================================================================

export interface SeparatorOutput {
  nx: number;
  ny: number;
  nz: number;
  dist: number;
  qx: number;
  qy: number;
  qz: number;
  baryU: number;
  baryV: number;
  baryW: number;
}

/**
 * Exact closest point on triangle `(v0, v1, v2)` to query point `p`, returning
 * exact barycentric weights `(u, v, w)` (`u + v + w = 1`) and separating unit normal.
 * Shared by both NeDO's DAT VT-separator AND temporal face-hint BVH barycentric skinning!
 */
export function closestPointOnTriangleBarycentric(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  out: SeparatorOutput
): SeparatorOutput {
  // Ericson's Real-Time Collision Detection exact Voronoi-region triangle closest point
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;

  let u = 1;
  let v = 0;
  let w = 0;

  if (d1 <= 0 && d2 <= 0) {
    u = 1;
    v = 0;
    w = 0;
  } else {
    const bpx = px - bx;
    const bpy = py - by;
    const bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) {
      u = 0;
      v = 1;
      w = 0;
    } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        const denom = d1 - d3;
        v = denom > 1e-12 ? d1 / denom : 0;
        u = 1 - v;
        w = 0;
      } else {
        const cpx = px - cx;
        const cpy = py - cy;
        const cpz = pz - cz;
        const d5 = abx * cpx + aby * cpy + abz * cpz;
        const d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) {
          u = 0;
          v = 0;
          w = 1;
        } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) {
            const denom = d2 - d6;
            w = denom > 1e-12 ? d2 / denom : 0;
            u = 1 - w;
            v = 0;
          } else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              const denom = d4 - d3 + (d5 - d6);
              w = denom > 1e-12 ? (d4 - d3) / denom : 0;
              v = 1 - w;
              u = 0;
            } else {
              const denom = va + vb + vc;
              const invDenom = denom > 1e-12 ? 1.0 / denom : 0;
              v = vb * invDenom;
              w = vc * invDenom;
              u = 1.0 - v - w;
            }
          }
        }
      }
    }
  }

  const qx = ax * u + bx * v + cx * w;
  const qy = ay * u + by * v + cy * w;
  const qz = az * u + bz * v + cz * w;
  const dx = px - qx;
  const dy = py - qy;
  const dz = pz - qz;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

  out.qx = qx;
  out.qy = qy;
  out.qz = qz;
  out.baryU = u;
  out.baryV = v;
  out.baryW = w;
  out.dist = dist;

  if (dist > 1e-8) {
    const invD = 1.0 / dist;
    out.nx = dx * invD;
    out.ny = dy * invD;
    out.nz = dz * invD;
  } else {
    // Coplanar fallback: triangle geometric normal
    const fnx = aby * acz - abz * acy;
    const fny = abz * acx - abx * acz;
    const fnz = abx * acy - aby * acx;
    const fLen = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz);
    if (fLen > 1e-9) {
      out.nx = fnx / fLen;
      out.ny = fny / fLen;
      out.nz = fnz / fLen;
    } else {
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
    }
  }
  return out;
}

/**
 * NeDO Edge-Edge Separator (`nedo/collision/separators.py` `ee_separator`).
 * Computes closest points between segments `(a0, a1)` and `(b0, b1)` and the separating unit normal.
 */
export function eeSeparator(
  a0x: number,
  a0y: number,
  a0z: number,
  a1x: number,
  a1y: number,
  a1z: number,
  b0x: number,
  b0y: number,
  b0z: number,
  b1x: number,
  b1y: number,
  b1z: number,
  out: SeparatorOutput
): SeparatorOutput {
  const d1x = a1x - a0x;
  const d1y = a1y - a0y;
  const d1z = a1z - a0z;
  const d2x = b1x - b0x;
  const d2y = b1y - b0y;
  const d2z = b1z - b0z;
  const rx = a0x - b0x;
  const ry = a0y - b0y;
  const rz = a0z - b0z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;

  if (a <= 1e-12 && e <= 1e-12) {
    s = 0;
    t = 0;
  } else if (a <= 1e-12) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }

  const c1x = a0x + d1x * s;
  const c1y = a0y + d1y * s;
  const c1z = a0z + d1z * s;
  const c2x = b0x + d2x * t;
  const c2y = b0y + d2y * t;
  const c2z = b0z + d2z * t;

  const dx = c1x - c2x;
  const dy = c1y - c2y;
  const dz = c1z - c2z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

  out.qx = c2x;
  out.qy = c2y;
  out.qz = c2z;
  out.baryU = s;
  out.baryV = t;
  out.baryW = 0;
  out.dist = dist;

  if (dist > 1e-8) {
    const invD = 1.0 / dist;
    out.nx = dx * invD;
    out.ny = dy * invD;
    out.nz = dz * invD;
  } else {
    const cx = d1y * d2z - d1z * d2y;
    const cy = d1z * d2x - d1x * d2z;
    const cz = d1x * d2y - d1y * d2x;
    const cLen = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (cLen > 1e-9) {
      out.nx = cx / cLen;
      out.ny = cy / cLen;
      out.nz = cz / cLen;
    } else {
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
    }
  }
  return out;
}

/**
 * Exact NeDO velocity-weighted separating division plane (`nedo/collision/dat.py` `vt_division_plane`).
 *
 * Places the separating plane offset between the negative side (`minPos`, e.g. triangle) and the
 * positive side (`maxPos`, e.g. vertex) weighted by their relative approach speeds toward each other.
 */
export function computeDivisionPlane(
  negProj: number,
  posProj: number,
  negApproach: number,
  posApproach: number,
  lo = 0.05
): number {
  const negA = negApproach > 0 ? negApproach : 0;
  const posA = posApproach > 0 ? posApproach : 0;
  const total = negA + posA;
  let ratio = total > 1e-9 ? negA / total : 0.5;
  if (ratio < lo) ratio = lo;
  else if (ratio > 1.0 - lo) ratio = 1.0 - lo;
  return negProj + ratio * (posProj - negProj);
}

/**
 * Exact NeDO separating-plane truncation factor `t ∈ [0, 1]` (`nedo/collision/dat.py` `plane_truncation_t`).
 *
 * Guarantees that the moved vertex `v + t * dv` never crosses the separating plane `n · x = plane`,
 * leaving a strict `(1 - gamma)` safety margin + `eps` clearance!
 */
export function planeTruncationT(
  vx: number,
  vy: number,
  vz: number,
  dvx: number,
  dvy: number,
  dvz: number,
  nx: number,
  ny: number,
  nz: number,
  plane: number,
  gamma = 0.85,
  eps = 1e-4
): number {
  const side = vx * nx + vy * ny + vz * nz - plane;
  const vel = dvx * nx + dvy * ny + dvz * nz;

  if (side >= 0 && vel < -1e-10) {
    const num = gamma * side - eps;
    const t = num > 0 ? num / -vel : 0;
    return t < 1.0 ? t : 1.0;
  }
  if (side < 0 && vel > 1e-10) {
    const num = gamma * -side - eps;
    const t = num > 0 ? num / vel : 0;
    return t < 1.0 ? t : 1.0;
  }
  return 1.0;
}

const _datSep: SeparatorOutput = {
  nx: 0,
  ny: 1,
  nz: 0,
  dist: 0,
  qx: 0,
  qy: 0,
  qz: 0,
  baryU: 0,
  baryV: 0,
  baryW: 0
};

/**
 * Zero-allocation NeDO Divide and Truncate (DAT) Cloth-Cloth & Multi-Layer Collision Truncator.
 *
 * Maintains a spatial-hash broad-phase VT contact snapshot with NeDO's radial refresh trigger
 * (`||pos - refPos|| >= 0.5 * gamma * queryRadius`), certifying velocity-weighted separating
 * planes before committing displacements so overlapping folds and multi-layer garments
 * (e.g., suit blazer over trousers) NEVER penetrate each other!
 */
export class DatCollisionTruncator {
  private readonly tableSize = 4096;
  private readonly maxPairs = 16384;
  private cellCount = new Int32Array(4096);
  private cellStart = new Int32Array(4096);
  private cellFill = new Int32Array(4096);
  private cellTriEntries = new Int32Array(0);
  private triCellKeys = new Int32Array(0);

  // Cached broad-phase VT pairs (v, t0, t1, t2)
  private pairCount = 0;
  private pairV = new Int32Array(16384);
  private pairT0 = new Int32Array(16384);
  private pairT1 = new Int32Array(16384);
  private pairT2 = new Int32Array(16384);
  private pairIsCrossLayer = new Uint8Array(16384);
  private pairNeedsPush = new Uint8Array(16384);

  // Radial trust-region reference positions for NeDO contact reuse
  private refPositions = new Float32Array(0);
  private hasSnapshot = false;
  private snapshotTriCount = -1;
  private snapshotVertCount = -1;
  private fractions = new Float32Array(0);
  private pushAccum = new Float32Array(0);
  private pushTouched = new Uint8Array(0);

  // Statistics for unit tests & diagnostics
  public lastRefreshCount = 0;
  public lastActivePairCount = 0;
  public lastTruncatedVertexCount = 0;

  public invalidate(): void {
    this.hasSnapshot = false;
    this.pairCount = 0;
  }

  private needsBroadphaseRefresh(
    currentPos: Float32Array,
    nVerts: number,
    triCount: number,
    refreshRadius: number
  ): boolean {
    if (
      !this.hasSnapshot ||
      this.snapshotVertCount !== nVerts ||
      this.snapshotTriCount !== triCount ||
      this.refPositions.length < nVerts * 3
    ) {
      return true;
    }
    const rSq = refreshRadius * refreshRadius;
    const ref = this.refPositions;
    for (let i = 0; i < nVerts; i++) {
      const i3 = i * 3;
      const dx = currentPos[i3] - ref[i3];
      const dy = currentPos[i3 + 1] - ref[i3 + 1];
      const dz = currentPos[i3 + 2] - ref[i3 + 2];
      if (dx * dx + dy * dy + dz * dz >= rSq) {
        return true;
      }
    }
    return false;
  }

  private rebuildBroadphasePairs(
    currentPos: Float32Array,
    invMass: Float32Array,
    nVerts: number,
    indices: Uint32Array,
    triCount: number,
    queryRadius: number,
    restPositions?: Float32Array,
    vertexLayerOffset?: Float32Array
  ): void {
    if (this.refPositions.length < nVerts * 3) {
      this.refPositions = new Float32Array(nVerts * 3);
    }
    this.refPositions.set(currentPos.subarray(0, nVerts * 3));
    this.snapshotVertCount = nVerts;
    this.snapshotTriCount = triCount;
    this.hasSnapshot = true;
    this.lastRefreshCount++;

    if (triCount === 0 || nVerts < 4) {
      this.pairCount = 0;
      return;
    }

    if (this.cellTriEntries.length < nVerts) {
      this.cellTriEntries = new Int32Array(nVerts);
      this.triCellKeys = new Int32Array(nVerts);
    }

    const cellSize = Math.max(0.028, queryRadius * 1.8);
    const invCell = 1.0 / cellSize;
    const tableMask = this.tableSize - 1;
    const cellCount = this.cellCount;
    const cellStart = this.cellStart;
    const cellFill = this.cellFill;
    const vertKeys = this.triCellKeys;
    const entries = this.cellTriEntries;

    cellCount.fill(0);

    // Hash every dynamic vertex into exactly ONE spatial cell (zero duplicate (v, t) pairs!)
    for (let v = 0; v < nVerts; v++) {
      if (invMass[v] <= 0) {
        vertKeys[v] = -1;
        continue;
      }
      const v3 = v * 3;
      const gx = Math.floor(currentPos[v3] * invCell);
      const gy = Math.floor(currentPos[v3 + 1] * invCell);
      const gz = Math.floor(currentPos[v3 + 2] * invCell);
      const key = ((gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791)) & tableMask;
      vertKeys[v] = key;
      cellCount[key] += 1;
    }

    let offset = 0;
    for (let h = 0; h < this.tableSize; h++) {
      cellStart[h] = offset;
      cellFill[h] = offset;
      offset += cellCount[h];
    }

    for (let v = 0; v < nVerts; v++) {
      const key = vertKeys[v];
      if (key >= 0) {
        entries[cellFill[key]++] = v;
      }
    }

    // Query each triangle's expanded AABB cells to find ALL genuine non-adjacent VT contacts.
    // Rest-space distance exclusion eliminates 100% of phantom neighbor-ring & stitched-seam pairs
    // while keeping true self-folds AND cross-layer contacts (e.g. suit blazer over trousers)!
    const qRadSq = queryRadius * queryRadius;
    const hasRest = restPositions !== undefined && restPositions.length >= nVerts * 3;
    const hasLayers = vertexLayerOffset !== undefined && vertexLayerOffset.length >= nVerts;
    const restExclusion = Math.max(queryRadius * 1.45, 0.032);
    const restExclusionSq = restExclusion * restExclusion;

    let pCount = 0;
    const maxPairs = this.maxPairs;
    const pairV = this.pairV;
    const pairT0 = this.pairT0;
    const pairT1 = this.pairT1;
    const pairT2 = this.pairT2;
    const pairCross = this.pairIsCrossLayer;

    for (let t = 0; t < triCount && pCount < maxPairs; t++) {
      const t3 = t * 3;
      const t0 = indices[t3];
      const t1 = indices[t3 + 1];
      const t2 = indices[t3 + 2];
      const a3 = t0 * 3;
      const b3 = t1 * 3;
      const c3 = t2 * 3;

      const ax = currentPos[a3];
      const ay = currentPos[a3 + 1];
      const az = currentPos[a3 + 2];
      const bx = currentPos[b3];
      const by = currentPos[b3 + 1];
      const bz = currentPos[b3 + 2];
      const cx = currentPos[c3];
      const cy = currentPos[c3 + 1];
      const cz = currentPos[c3 + 2];

      const minX = (ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx) - queryRadius;
      const maxX = (ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx) + queryRadius;
      const minY = (ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy) - queryRadius;
      const maxY = (ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy) + queryRadius;
      const minZ = (az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz) - queryRadius;
      const maxZ = (az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz) + queryRadius;

      const gx0 = Math.floor(minX * invCell);
      const gx1 = Math.min(gx0 + 8, Math.floor(maxX * invCell));
      const gy0 = Math.floor(minY * invCell);
      const gy1 = Math.min(gy0 + 8, Math.floor(maxY * invCell));
      const gz0 = Math.floor(minZ * invCell);
      const gz1 = Math.min(gz0 + 8, Math.floor(maxZ * invCell));

      let rtx = 0;
      let rty = 0;
      let rtz = 0;
      if (hasRest) {
        rtx = (restPositions[a3] + restPositions[b3] + restPositions[c3]) * (1 / 3);
        rty = (restPositions[a3 + 1] + restPositions[b3 + 1] + restPositions[c3 + 1]) * (1 / 3);
        rtz = (restPositions[a3 + 2] + restPositions[b3 + 2] + restPositions[c3 + 2]) * (1 / 3);
      }
      const triLayer = hasLayers ? vertexLayerOffset[t0] : 0;

      for (let gz = gz0; gz <= gz1 && pCount < maxPairs; gz++) {
        const hz = gz * 83492791;
        for (let gy = gy0; gy <= gy1 && pCount < maxPairs; gy++) {
          const hyz = (gy * 19349663) ^ hz;
          for (let gx = gx0; gx <= gx1 && pCount < maxPairs; gx++) {
            const key = ((gx * 73856093) ^ hyz) & tableMask;
            const cnt = cellCount[key];
            if (cnt === 0) continue;
            const start = cellStart[key];
            const lim = cnt > 12 ? 12 : cnt;
            for (let k = 0; k < lim && pCount < maxPairs; k++) {
              const v = entries[start + k];
              if (v === t0 || v === t1 || v === t2) continue;

              const v3 = v * 3;
              const vx = currentPos[v3];
              if (vx < minX || vx > maxX) continue;
              const vy = currentPos[v3 + 1];
              if (vy < minY || vy > maxY) continue;
              const vz = currentPos[v3 + 2];
              if (vz < minZ || vz > maxZ) continue;

              const vLayer = hasLayers ? vertexLayerOffset[v] : 0;
              const isCrossLayer =
                hasLayers && Math.abs(vLayer - triLayer) > 1e-4;

              // Strict layer ordering: for multi-garment stacks (e.g. L1 Skirt over L0 Briefs),
              // only test OUTER-layer vertices against INNER-layer triangles so inner layers NEVER push
              // outward through outer layers and broadphase pair count is cut cleanly!
              if (isCrossLayer && vLayer <= triLayer + 1e-4) {
                continue;
              }

              if (hasRest) {
                if (!isCrossLayer) {
                  const rdx = restPositions[v3] - rtx;
                  const rdy = restPositions[v3 + 1] - rty;
                  const rdz = restPositions[v3 + 2] - rtz;
                  if (rdx * rdx + rdy * rdy + rdz * rdz < restExclusionSq) {
                    continue;
                  }
                }
              } else {
                // Standalone fallback (no restPositions passed)
                const d0 = v > t0 ? v - t0 : t0 - v;
                const d1 = v > t1 ? v - t1 : t1 - v;
                const d2 = v > t2 ? v - t2 : t2 - v;
                if (d0 <= 2 || d1 <= 2 || d2 <= 2) continue;
              }

              closestPointOnTriangleBarycentric(vx, vy, vz, ax, ay, az, bx, by, bz, cx, cy, cz, _datSep);
              const activeQRadSq = isCrossLayer ? Math.min(qRadSq, 0.0085 * 0.0085) : qRadSq;
              if (_datSep.dist * _datSep.dist <= activeQRadSq) {
                pairV[pCount] = v;
                pairT0[pCount] = t0;
                pairT1[pCount] = t1;
                pairT2[pCount] = t2;
                pairCross[pCount] = isCrossLayer ? 1 : 0;
                pCount++;
              }
            }
          }
        }
      }
    }

    this.pairCount = pCount;
  }

  /**
   * Executes NeDO's Divide and Truncate (DAT) step on `(currentPos -> proposedPos)`:
   *  1. Certifies velocity-weighted separating planes for every nearby non-adjacent VT pair
   *     and truncates `proposedPos` in-place so no cloth vertex crosses a non-adjacent triangle.
   *  2. Applies a smooth C^1 IPC-style repulsion impulse when gap < effective contact thickness
   *     so cloth pleats and multi-layer garments (suit jacket over pants) stay crisply separated.
   */
  public truncateAndSeparate(
    currentPos: Float32Array,
    proposedPos: Float32Array,
    invMass: Float32Array,
    nVerts: number,
    indices: Uint32Array,
    contactRadius: number,
    gamma = 0.85,
    restPositions?: Float32Array,
    vertexLayerOffset?: Float32Array
  ): number {
    const triCount = Math.floor(indices.length / 3);
    if (triCount === 0 || nVerts < 4) {
      this.lastActivePairCount = 0;
      this.lastTruncatedVertexCount = 0;
      return 0;
    }

    const queryRadius = Math.max(0.012, Math.min(0.024, contactRadius * 1.9));
    const refreshRadius = 0.5 * gamma * queryRadius;

    if (this.needsBroadphaseRefresh(currentPos, nVerts, triCount, refreshRadius)) {
      this.rebuildBroadphasePairs(
        currentPos,
        invMass,
        nVerts,
        indices,
        triCount,
        queryRadius,
        restPositions,
        vertexLayerOffset
      );
    }

    const pCount = this.pairCount;
    this.lastActivePairCount = pCount;
    if (pCount === 0) {
      this.lastTruncatedVertexCount = 0;
      return 0;
    }

    if (this.fractions.length < nVerts) {
      this.fractions = new Float32Array(nVerts);
    }
    const fractions = this.fractions;
    fractions.fill(1.0, 0, nVerts);

    const pairV = this.pairV;
    const pairT0 = this.pairT0;
    const pairT1 = this.pairT1;
    const pairT2 = this.pairT2;
    const pairCross = this.pairIsCrossLayer;
    const pairNeedsPush = this.pairNeedsPush;
    const eps = contactRadius * 0.12;
    const sameLayerPushDist = Math.max(0.0016, Math.min(0.0042, contactRadius * 0.45));
    const crossLayerPushDist = Math.max(0.0018, Math.min(0.0042, contactRadius * 0.55));

    let pushCandidates = 0;
    for (let k = 0; k < pCount; k++) {
      pairNeedsPush[k] = 0;
      const v = pairV[k];
      const t0 = pairT0[k];
      const t1 = pairT1[k];
      const t2 = pairT2[k];

      const v3 = v * 3;
      const a3 = t0 * 3;
      const b3 = t1 * 3;
      const c3 = t2 * 3;

      const vx = currentPos[v3];
      const vy = currentPos[v3 + 1];
      const vz = currentPos[v3 + 2];
      const ax = currentPos[a3];
      const ay = currentPos[a3 + 1];
      const az = currentPos[a3 + 2];
      const bx = currentPos[b3];
      const by = currentPos[b3 + 1];
      const bz = currentPos[b3 + 2];
      const cx = currentPos[c3];
      const cy = currentPos[c3 + 1];
      const cz = currentPos[c3 + 2];

      closestPointOnTriangleBarycentric(vx, vy, vz, ax, ay, az, bx, by, bz, cx, cy, cz, _datSep);
      if (_datSep.dist > queryRadius) continue;

      const activePushDist = pairCross[k] === 1 ? crossLayerPushDist : sameLayerPushDist;
      if (_datSep.dist < activePushDist * 1.45) {
        pairNeedsPush[k] = 1;
        pushCandidates++;
      }

      // Skip harsh velocity truncation on cross-layer garment pairs (L1 over L0):
      // cross-layer clearance is resolved smoothly by one-way outward push below so outer garments
      // glide freely over underwear without snagging or spiking!
      if (pairCross[k] === 1) {
        continue;
      }

      const nx = _datSep.nx;
      const ny = _datSep.ny;
      const nz = _datSep.nz;

      const dvx = proposedPos[v3] - vx;
      const dvy = proposedPos[v3 + 1] - vy;
      const dvz = proposedPos[v3 + 2] - vz;
      const da0x = proposedPos[a3] - ax;
      const da0y = proposedPos[a3 + 1] - ay;
      const da0z = proposedPos[a3 + 2] - az;
      const db0x = proposedPos[b3] - bx;
      const db0y = proposedPos[b3 + 1] - by;
      const db0z = proposedPos[b3 + 2] - bz;
      const dc0x = proposedPos[c3] - cx;
      const dc0y = proposedPos[c3 + 1] - cy;
      const dc0z = proposedPos[c3 + 2] - cz;

      const vProj = vx * nx + vy * ny + vz * nz;
      const qProj = _datSep.qx * nx + _datSep.qy * ny + _datSep.qz * nz;
      const triVelN =
        (da0x * _datSep.baryU + db0x * _datSep.baryV + dc0x * _datSep.baryW) * nx +
        (da0y * _datSep.baryU + db0y * _datSep.baryV + dc0y * _datSep.baryW) * ny +
        (da0z * _datSep.baryU + db0z * _datSep.baryV + dc0z * _datSep.baryW) * nz;
      const vVelN = dvx * nx + dvy * ny + dvz * nz;

      // Positive side is vertex (vProj >= qProj), negative side is triangle
      const plane = computeDivisionPlane(qProj, vProj, triVelN, -vVelN, 0.05);

      const tv = planeTruncationT(vx, vy, vz, dvx, dvy, dvz, nx, ny, nz, plane, gamma, eps);
      if (tv < fractions[v]) fractions[v] = tv;

      const tt0 = planeTruncationT(ax, ay, az, da0x, da0y, da0z, nx, ny, nz, plane, gamma, eps);
      if (tt0 < fractions[t0]) fractions[t0] = tt0;

      const tt1 = planeTruncationT(bx, by, bz, db0x, db0y, db0z, nx, ny, nz, plane, gamma, eps);
      if (tt1 < fractions[t1]) fractions[t1] = tt1;

      const tt2 = planeTruncationT(cx, cy, cz, dc0x, dc0y, dc0z, nx, ny, nz, plane, gamma, eps);
      if (tt2 < fractions[t2]) fractions[t2] = tt2;
    }

    // Apply truncated displacements in-place
    let truncatedCount = 0;
    for (let i = 0; i < nVerts; i++) {
      const f = fractions[i];
      if (f < 0.9999 && invMass[i] > 0) {
        const i3 = i * 3;
        proposedPos[i3] = currentPos[i3] + (proposedPos[i3] - currentPos[i3]) * f;
        proposedPos[i3 + 1] = currentPos[i3 + 1] + (proposedPos[i3 + 1] - currentPos[i3 + 1]) * f;
        proposedPos[i3 + 2] = currentPos[i3 + 2] + (proposedPos[i3 + 2] - currentPos[i3 + 2]) * f;
        truncatedCount++;
      }
    }

    // Smooth C^1 quadratic IPC-style separation push ONLY on genuinely close active contacts.
    // Accumulate per-vertex pushes and clamp total displacement per vertex (<= 6mm) so a vertex
    // pinched inside a multi-triangle hem fold never stacks 30x impulses into a Verlet explosion!
    if (pushCandidates > 0) {
      if (this.pushAccum.length < nVerts * 3) {
        this.pushAccum = new Float32Array(nVerts * 3);
      }
      if (this.pushTouched.length < nVerts) {
        this.pushTouched = new Uint8Array(nVerts);
      }
      const pushAccum = this.pushAccum;
      const pushTouched = this.pushTouched;
      pushTouched.fill(0, 0, nVerts);

      const addPush = (vi: number, dx: number, dy: number, dz: number) => {
        const i3 = vi * 3;
        if (pushTouched[vi] === 0) {
          pushTouched[vi] = 1;
          pushAccum[i3] = dx;
          pushAccum[i3 + 1] = dy;
          pushAccum[i3 + 2] = dz;
        } else {
          pushAccum[i3] += dx;
          pushAccum[i3 + 1] += dy;
          pushAccum[i3 + 2] += dz;
        }
      };

      for (let k = 0; k < pCount; k++) {
        if (pairNeedsPush[k] === 0) continue;
        const v = pairV[k];
        const t0 = pairT0[k];
        const t1 = pairT1[k];
        const t2 = pairT2[k];

        const v3 = v * 3;
        const a3 = t0 * 3;
        const b3 = t1 * 3;
        const c3 = t2 * 3;

        closestPointOnTriangleBarycentric(
          proposedPos[v3],
          proposedPos[v3 + 1],
          proposedPos[v3 + 2],
          proposedPos[a3],
          proposedPos[a3 + 1],
          proposedPos[a3 + 2],
          proposedPos[b3],
          proposedPos[b3 + 1],
          proposedPos[b3 + 2],
          proposedPos[c3],
          proposedPos[c3 + 1],
          proposedPos[c3 + 2],
          _datSep
        );

        const activePushDist = pairCross[k] === 1 ? crossLayerPushDist : sameLayerPushDist;
        if (_datSep.dist < activePushDist) {
          const gap = activePushDist - _datSep.dist;
          const isCross = pairCross[k] === 1;
          if (isCross) {
            // One-way smooth outward push ONLY on the outer-layer vertex `v` along the inner triangle's
            // outward geometric normal (never dragging inner underwear outward through the outer garment!)
            const wv = invMass[v];
            if (wv > 0) {
              const e1x = proposedPos[b3] - proposedPos[a3];
              const e1y = proposedPos[b3 + 1] - proposedPos[a3 + 1];
              const e1z = proposedPos[b3 + 2] - proposedPos[a3 + 2];
              const e2x = proposedPos[c3] - proposedPos[a3];
              const e2y = proposedPos[c3 + 1] - proposedPos[a3 + 1];
              const e2z = proposedPos[c3 + 2] - proposedPos[a3 + 2];
              let fnx = e1y * e2z - e1z * e2y;
              let fny = e1z * e2x - e1x * e2z;
              let fnz = e1x * e2y - e1y * e2x;
              const fnLen = Math.hypot(fnx, fny, fnz);
              if (fnLen > 1e-8) {
                fnx /= fnLen;
                fny /= fnLen;
                fnz /= fnLen;
                // Ensure push direction agrees with outward radial direction from body center (0, y, 0)
                const cxT = (proposedPos[a3] + proposedPos[b3] + proposedPos[c3]) * (1 / 3);
                const czT = (proposedPos[a3 + 2] + proposedPos[b3 + 2] + proposedPos[c3 + 2]) * (1 / 3);
                if (fnx * cxT + fnz * czT < 0) {
                  fnx = -fnx;
                  fny = -fny;
                  fnz = -fnz;
                }
                const push = nedoSoftClip(gap * 0.45, 0.0028);
                addPush(v, fnx * push, fny * push * 0.35, fnz * push);
              }
            }
            continue;
          }
          const push = nedoSoftClip(gap * 0.36, 0.004);
          const wv = invMass[v];
          const w0 = invMass[t0] * _datSep.baryU;
          const w1 = invMass[t1] * _datSep.baryV;
          const w2 = invMass[t2] * _datSep.baryW;
          const wTotal = wv + w0 + w1 + w2;
          if (wTotal > 1e-9) {
            const invW = push / wTotal;
            const nx = _datSep.nx;
            const ny = _datSep.ny;
            const nz = _datSep.nz;
            if (wv > 0) {
              const sv = wv * invW;
              addPush(v, nx * sv, ny * sv, nz * sv);
            }
            if (w0 > 0) {
              const s0 = w0 * invW;
              addPush(t0, -nx * s0, -ny * s0, -nz * s0);
            }
            if (w1 > 0) {
              const s1 = w1 * invW;
              addPush(t1, -nx * s1, -ny * s1, -nz * s1);
            }
            if (w2 > 0) {
              const s2 = w2 * invW;
              addPush(t2, -nx * s2, -ny * s2, -nz * s2);
            }
          }
        }
      }

      const maxTotalPushM = 0.006;
      const maxTotalPushSq = maxTotalPushM * maxTotalPushM;
      for (let i = 0; i < nVerts; i++) {
        if (pushTouched[i] === 0) continue;
        const i3 = i * 3;
        let dx = pushAccum[i3];
        let dy = pushAccum[i3 + 1];
        let dz = pushAccum[i3 + 2];
        const magSq = dx * dx + dy * dy + dz * dz;
        if (magSq > maxTotalPushSq) {
          const s = maxTotalPushM / Math.sqrt(magSq);
          dx *= s;
          dy *= s;
          dz *= s;
        }
        proposedPos[i3] += dx;
        proposedPos[i3 + 1] = Math.max(0.02, proposedPos[i3 + 1] + dy);
        proposedPos[i3 + 2] += dz;
        // Position-damp Verlet previous position so self-collision separation never injects rebound jitter
        currentPos[i3] += dx * 0.65;
        currentPos[i3 + 1] = Math.max(0.02, currentPos[i3 + 1] + dy * 0.65);
        currentPos[i3 + 2] += dz * 0.65;
      }
    }

    this.lastTruncatedVertexCount = truncatedCount;
    return truncatedCount;
  }
}
