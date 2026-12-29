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

import {
  evalIpcBarrierStep,
  isQuotientGeodesicNeighbor,
  type QuotientExclusionGraph
} from './frontier-boundary-topology';
import {
  computeOgcOrthogonalNormal,
  planarDatTruncateDisplacement,
  type OgcAlignedNormalOut
} from './vbd-ogc-solver';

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
 * Precomputed SoA rest-shape matrices (`Dm^-1`) and areas for Continuum Triangle FEM,
 * aligned with each panel's physical grainline (warp = column 0, weft = column 1)
 * and tagged with per-triangle material slot indices for multi-fabric garments.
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
  /** Per-triangle garment/panel material slot index (0 = primary fabric, 1+ = per-layer/piece fabric) */
  readonly triSlot: Int16Array;
  /** True when Dm was built in grainline-aligned 2D warp/weft material coordinates */
  readonly hasGrainBasis: boolean;
}

/**
 * Per-slot SI orthotropic plane-stress stiffness parameters [N/m] for multi-fabric FEM.
 */
export interface OrthotropicFemSlotParams {
  readonly c11NM: number;
  readonly c22NM: number;
  readonly c12NM: number;
  readonly c66NM: number;
  /** Compression buckling retention factor (0.05..1.0; lower allows realistic in-plane compressive wrinkling) */
  readonly compBuckleFactor: number;
}

/**
 * Builds local 2D rest-space `Dm^-1` matrices and areas for every garment triangle.
 *
 * When 2D pattern coordinates (`uvs` or planar `restPositions`) and optional `vertexGrainRad`
 * are supplied, `Dm` is aligned directly to the fabric's warp (col 0) and weft (col 1)
 * material axes rotated by each panel's `grainAngleDeg`, eliminating mesh-dependent anisotropy.
 */
export function buildTriangleFemRestData(
  restPositions: Float32Array,
  indices: Uint32Array,
  cutTriangleMask?: Uint8Array | null,
  vertexGrainRad?: Float32Array | null,
  vertexPanelSlot?: Int16Array | null,
  uvs?: Float32Array | null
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
  const triSlot = new Int16Array(totalTris);

  const hasGrain = vertexGrainRad !== undefined && vertexGrainRad !== null && vertexGrainRad.length > 0;
  const hasSlot = vertexPanelSlot !== undefined && vertexPanelSlot !== null && vertexPanelSlot.length > 0;
  const hasUv = uvs !== undefined && uvs !== null && uvs.length >= 6;
  let usedGrainBasis = false;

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

    // Local 2D orthonormal tangent frame in the triangle's rest plane
    let ux = e1x / l1;
    let uy = e1y / l1;
    let uz = e1z / l1;
    const e2DotU = e2x * ux + e2y * uy + e2z * uz;
    let vx = e2x - ux * e2DotU;
    let vy = e2y - uy * e2DotU;
    let vz = e2z - uz * e2DotU;
    const vLen = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (vLen < 1e-6) continue;

    const area = 0.5 * l1 * vLen;
    if (area < 1e-10) continue;

    vx /= vLen;
    vy /= vLen;
    vz /= vLen;

    // Project triangle into grainline-aligned (warp, weft) tangent coordinates:
    // Priority 1: Flat planar 2D coordinates (e1z ≈ 0 && e2z ≈ 0) rotated by grainAngleRad
    // Priority 2: UV tangent direction mapped onto the triangle's 3D rest plane + grainAngleRad
    // Priority 3: World vertical Y projected into triangle plane as warp axis + grainAngleRad
    const grainRad = hasGrain && i0 < vertexGrainRad.length ? vertexGrainRad[i0] : 0;
    const cosG = Math.cos(grainRad);
    const sinG = Math.sin(grainRad);

    let wX = 0;
    let wY = 0;
    let wZ = 0;
    let gotMaterialWarp = false;

    const isPlanarXY = Math.abs(e1z) < 1e-5 && Math.abs(e2z) < 1e-5;
    if (isPlanarXY) {
      // Flat 2D pattern space: warp = vertical Y rotated by grainRad, weft = horizontal X rotated by grainRad
      wX = -sinG;
      wY = cosG;
      wZ = 0;
      gotMaterialWarp = true;
    } else if (hasUv && i2 * 2 + 1 < uvs.length) {
      const du1 = uvs[i1 * 2] - uvs[i0 * 2];
      const dv1 = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
      const du2 = uvs[i2 * 2] - uvs[i0 * 2];
      const dv2 = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];
      const uvDet = du1 * dv2 - du2 * dv1;
      if (Math.abs(uvDet) > 1e-10) {
        const invUv = 1 / uvDet;
        // dP/dU (weft when grain=0) and dP/dV (warp when grain=0)
        const dPduX = (e1x * dv2 - e2x * dv1) * invUv;
        const dPduY = (e1y * dv2 - e2y * dv1) * invUv;
        const dPduZ = (e1z * dv2 - e2z * dv1) * invUv;
        const dPdvX = (-e1x * du2 + e2x * du1) * invUv;
        const dPdvY = (-e1y * du2 + e2y * du1) * invUv;
        const dPdvZ = (-e1z * du2 + e2z * du1) * invUv;
        const uLen = Math.hypot(dPduX, dPduY, dPduZ);
        const vUvLen = Math.hypot(dPdvX, dPdvY, dPdvZ);
        if (uLen > 1e-6 && vUvLen > 1e-6) {
          const weftDirX = dPduX / uLen;
          const weftDirY = dPduY / uLen;
          const weftDirZ = dPduZ / uLen;
          const warpDirX = dPdvX / vUvLen;
          const warpDirY = dPdvY / vUvLen;
          const warpDirZ = dPdvZ / vUvLen;
          wX = warpDirX * cosG - weftDirX * sinG;
          wY = warpDirY * cosG - weftDirY * sinG;
          wZ = warpDirZ * cosG - weftDirZ * sinG;
          gotMaterialWarp = true;
        }
      }
    }

    if (!gotMaterialWarp) {
      // Fallback: project global +Y onto the triangle rest plane as warp axis
      const yDotU = uy;
      const yDotV = vy;
      const projLen = Math.hypot(yDotU, yDotV);
      if (projLen > 1e-4) {
        const invP = 1 / projLen;
        const wyU = yDotU * invP;
        const wyV = yDotV * invP;
        // Rotate by grainRad inside triangle's (u, v) tangent plane
        const rU = wyU * cosG - wyV * sinG;
        const rV = wyU * sinG + wyV * cosG;
        wX = ux * rU + vx * rV;
        wY = uy * rU + vy * rV;
        wZ = uz * rU + vz * rV;
        gotMaterialWarp = true;
      }
    }

    // Orthonormalize material warp (t0) and weft (t1) axes inside the triangle's rest plane
    let m00: number;
    let m01: number;
    let m10: number;
    let m11: number;
    if (gotMaterialWarp) {
      const wDotU = wX * ux + wY * uy + wZ * uz;
      const wDotV = wX * vx + wY * vy + wZ * vz;
      const wPlaneLen = Math.hypot(wDotU, wDotV);
      if (wPlaneLen > 1e-5) {
        const cu = wDotU / wPlaneLen;
        const cv = wDotV / wPlaneLen;
        // Material warp axis t0 = cu*u + cv*v; material weft axis t1 = -cv*u + cu*v (right-handed in plane)
        const t0x = cu * ux + cv * vx;
        const t0y = cu * uy + cv * vy;
        const t0z = cu * uz + cv * vz;
        const t1x = -cv * ux + cu * vx;
        const t1y = -cv * uy + cu * vy;
        const t1z = -cv * uz + cu * vz;
        // Dm = [[e1·t0, e2·t0], [e1·t1, e2·t1]]
        m00 = e1x * t0x + e1y * t0y + e1z * t0z;
        m01 = e2x * t0x + e2y * t0y + e2z * t0z;
        m10 = e1x * t1x + e1y * t1y + e1z * t1z;
        m11 = e2x * t1x + e2y * t1y + e2z * t1z;
        usedGrainBasis = true;
      } else {
        m00 = l1;
        m01 = e2DotU;
        m10 = 0;
        m11 = vLen;
      }
    } else {
      m00 = l1;
      m01 = e2DotU;
      m10 = 0;
      m11 = vLen;
    }

    const det = m00 * m11 - m01 * m10;
    if (Math.abs(det) < 1e-10) continue;
    const invDet = 1.0 / det;

    // Dm^-1 = (1/det) * [[m11, -m01], [-m10, m00]]
    triA[count] = i0;
    triB[count] = i1;
    triC[count] = i2;
    dm00[count] = m11 * invDet;
    dm01[count] = -m01 * invDet;
    dm10[count] = -m10 * invDet;
    dm11[count] = m00 * invDet;
    restArea[count] = Math.abs(0.5 * det);
    triSlot[count] = hasSlot && i0 < vertexPanelSlot.length ? vertexPanelSlot[i0] : 0;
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
    restArea: count === totalTris ? restArea : restArea.subarray(0, count),
    triSlot: count === totalTris ? triSlot : triSlot.subarray(0, count),
    hasGrainBasis: usedGrainBasis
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

/**
 * Runs one SI-unit Gauss-Seidel XPBD-FEM projection pass of an orthotropic plane-stress
 * Green-Lagrange / St. Venant-Kirchhoff textile membrane per panel material slot:
 *   E = 0.5 * (F^T F - I) in grain-aligned (warp, weft) coordinates
 *   S = C(E_warp, E_weft, G_12, nu_12, nu_21) : E   [N/m]
 *   U = 0.5 * A_0 * (S_00 E_00 + S_11 E_11 + 2 S_01 E_01)  [J]
 *
 * Uses exact Macklin-Bender XPBD energy constraint projection (units verified in SI meters):
 *   dx_k = -w_k * (2*U / (sum_j w_j ||g_j||^2 + 2*U / dt^2)) * g_k
 *
 * Also detects inverted/folded triangles against the mesh vertex normals (signed area orientation)
 * and returns the number of degenerate or orientation-inverted triangles for diagnostics.
 */
export function solveOrthotropicFemMembranePass(
  positions: Float32Array,
  invMass: Float32Array,
  fem: TriangleFemRestData,
  invSubDtSq: number,
  slotMaterials: readonly OrthotropicFemSlotParams[],
  relaxation = 0.72,
  vertexNormals?: Float32Array | null,
  triLambda?: Float32Array | null
): { readonly invertedCount: number; readonly totalEnergyJ: number } {
  const nTri = fem.triCount;
  if (nTri === 0 || slotMaterials.length === 0) {
    return { invertedCount: 0, totalEnergyJ: 0 };
  }

  const triA = fem.triA;
  const triB = fem.triB;
  const triC = fem.triC;
  const dm00 = fem.dm00;
  const dm01 = fem.dm01;
  const dm10 = fem.dm10;
  const dm11 = fem.dm11;
  const areas = fem.restArea;
  const slots = fem.triSlot;
  const defaultMat = slotMaterials[0];
  const hasNorms = vertexNormals !== undefined && vertexNormals !== null && vertexNormals.length >= 9;
  const hasLambda = triLambda !== undefined && triLambda !== null && triLambda.length >= nTri;
  const maxVertexStep = 0.014;

  let invertedCount = 0;
  let totalEnergyJ = 0;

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

    // Deformation gradient F = [f0 (warp), f1 (weft)] (3x2)
    const f0x = ax * d00 + bx * d10;
    const f0y = ay * d00 + by * d10;
    const f0z = az * d00 + bz * d10;
    const f1x = ax * d01 + bx * d11;
    const f1y = ay * d01 + by * d11;
    const f1z = az * d01 + bz * d11;

    // Signed orientation & foldover check against continuous vertex normal field
    const cx = f0y * f1z - f0z * f1y;
    const cy = f0z * f1x - f0x * f1z;
    const cz = f0x * f1y - f0y * f1x;
    const crossSq = cx * cx + cy * cy + cz * cz;
    if (crossSq < 1e-6) {
      invertedCount++;
    } else if (hasNorms && p2 + 2 < vertexNormals.length) {
      const avgNx = vertexNormals[p0] + vertexNormals[p1] + vertexNormals[p2];
      const avgNy = vertexNormals[p0 + 1] + vertexNormals[p1 + 1] + vertexNormals[p2 + 1];
      const avgNz = vertexNormals[p0 + 2] + vertexNormals[p1 + 2] + vertexNormals[p2 + 2];
      // Check triangle winding vs smooth surface normal
      const triNx = ay * bz - az * by;
      const triNy = az * bx - ax * bz;
      const triNz = ax * by - ay * bx;
      if (triNx * avgNx + triNy * avgNy + triNz * avgNz < -1e-7) {
        invertedCount++;
      }
    }

    // Green-Lagrange strain E = 0.5 * (F^T F - I)
    const e00 = 0.5 * (f0x * f0x + f0y * f0y + f0z * f0z - 1.0);
    const e11 = 0.5 * (f1x * f1x + f1y * f1y + f1z * f1z - 1.0);
    const e01 = 0.5 * (f0x * f1x + f0y * f1y + f0z * f1z);

    if (Math.abs(e00) < 1e-6 && Math.abs(e11) < 1e-6 && Math.abs(e01) < 1e-6) {
      continue;
    }

    const slotIdx = slots[t];
    const mat =
      slotIdx > 0 && slotIdx < slotMaterials.length ? slotMaterials[slotIdx] : defaultMat;

    // Tension-field compressive softening beyond -2% allows realistic cloth buckling while
    // preserving exact linear Poisson transverse contraction under small tensile loads!
    const effE00 = e00 < -0.02 ? -0.02 + (e00 + 0.02) * mat.compBuckleFactor : e00;
    const effE11 = e11 < -0.02 ? -0.02 + (e11 + 0.02) * mat.compBuckleFactor : e11;

    // 2nd Piola-Kirchhoff orthotropic membrane stress S [N/m]
    const s00 = mat.c11NM * effE00 + mat.c12NM * effE11;
    const s11 = mat.c12NM * effE00 + mat.c22NM * effE11;
    const s01 = 2.0 * mat.c66NM * e01;

    // Strain energy U [J] = 0.5 * A_0 * (S : E)
    const twoU = area * (s00 * effE00 + s11 * effE11 + 2.0 * s01 * e01);
    if (twoU <= 1e-12) continue;
    totalEnergyJ += 0.5 * twoU;

    // First Piola-Kirchhoff stress P = F * S [N/m]
    const pk0x = f0x * s00 + f1x * s01;
    const pk0y = f0y * s00 + f1y * s01;
    const pk0z = f0z * s00 + f1z * s01;
    const pk1x = f0x * s01 + f1x * s11;
    const pk1y = f0y * s01 + f1y * s11;
    const pk1z = f0z * s01 + f1z * s11;

    // Nodal energy gradients g_k = dU/dx_k [N]
    const g1x = area * (pk0x * d00 + pk1x * d01);
    const g1y = area * (pk0y * d00 + pk1y * d01);
    const g1z = area * (pk0z * d00 + pk1z * d01);
    const g2x = area * (pk0x * d10 + pk1x * d11);
    const g2y = area * (pk0y * d10 + pk1y * d11);
    const g2z = area * (pk0z * d10 + pk1z * d11);
    const g0x = -(g1x + g2x);
    const g0y = -(g1y + g2y);
    const g0z = -(g1z + g2z);

    // Exact SI XPBD energy-constraint projection (C = sqrt(2U), alpha = 1):
    // denom = sum(w_k * ||g_k||^2) + 2U / dt^2   [kg·m²/s⁴]
    const weightedGradSq =
      w0 * (g0x * g0x + g0y * g0y + g0z * g0z) +
      w1 * (g1x * g1x + g1y * g1y + g1z * g1z) +
      w2 * (g2x * g2x + g2y * g2y + g2z * g2z);
    const denom = weightedGradSq + twoU * invSubDtSq;
    if (denom <= 1e-14) continue;

    // Optional accumulated Lagrange multiplier correction for multi-iteration XPBD
    let dLambdaScale = -(twoU * relaxation) / denom;
    if (hasLambda) {
      const sqrtTwoU = Math.sqrt(twoU);
      const prevL = triLambda[t];
      const dL = (-sqrtTwoU - invSubDtSq * prevL) / (weightedGradSq / twoU + invSubDtSq);
      triLambda[t] = prevL + dL * relaxation;
      dLambdaScale = (dL * relaxation) / sqrtTwoU;
    }

    if (w0 > 0) {
      const s0 = w0 * dLambdaScale;
      positions[p0] += nedoSoftClip(g0x * s0, maxVertexStep);
      positions[p0 + 1] += nedoSoftClip(g0y * s0, maxVertexStep);
      positions[p0 + 2] += nedoSoftClip(g0z * s0, maxVertexStep);
    }
    if (w1 > 0) {
      const s1 = w1 * dLambdaScale;
      positions[p1] += nedoSoftClip(g1x * s1, maxVertexStep);
      positions[p1 + 1] += nedoSoftClip(g1y * s1, maxVertexStep);
      positions[p1 + 2] += nedoSoftClip(g1z * s1, maxVertexStep);
    }
    if (w2 > 0) {
      const s2 = w2 * dLambdaScale;
      positions[p2] += nedoSoftClip(g2x * s2, maxVertexStep);
      positions[p2 + 1] += nedoSoftClip(g2y * s2, maxVertexStep);
      positions[p2 + 2] += nedoSoftClip(g2z * s2, maxVertexStep);
    }
  }

  return { invertedCount, totalEnergyJ };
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
const _ogcNormal: OgcAlignedNormalOut = { nx: 0, ny: 1, nz: 0 };
const _planarDatOut = new Float64Array(3);

/**
 * Zero-allocation NeDO Divide and Truncate (DAT) Cloth-Cloth & Multi-Layer Collision Truncator.
 *
 * Maintains a spatial-hash broad-phase VT contact snapshot with NeDO's radial refresh trigger
 * (`||pos - refPos|| >= 0.5 * gamma * queryRadius`), certifying velocity-weighted separating
 * planes before committing displacements so overlapping folds and multi-layer garments
 * (e.g., suit blazer over trousers) NEVER penetrate each other!
 */
export class DatCollisionTruncator {
  private readonly tableSize = 8192;
  private readonly maxPairCeiling = 131072;
  private pairCapacity = 16384;
  private cellCount = new Int32Array(8192);
  private cellStart = new Int32Array(8192);
  private cellFill = new Int32Array(8192);
  private cellTriEntries = new Int32Array(0);
  private triCellKeys = new Int32Array(0);

  // Growable broad-phase VT pairs (v, t0, t1, t2) — dynamically expands up to 131,072 pairs!
  private pairCount = 0;
  private pairV = new Int32Array(16384);
  private pairT0 = new Int32Array(16384);
  private pairT1 = new Int32Array(16384);
  private pairT2 = new Int32Array(16384);
  private pairIsCrossLayer = new Uint8Array(16384);
  private pairNeedsPush = new Uint8Array(16384);

  // Live Edge-Edge (EE) broad-phase structures wiring `eeSeparator()` into production!
  private meshEdgeCount = 0;
  private meshEdgeA = new Int32Array(0);
  private meshEdgeB = new Int32Array(0);
  private meshEdgeIndicesLen = -1;
  private eeCellCount = new Int32Array(8192);
  private eeCellStart = new Int32Array(8192);
  private eeCellFill = new Int32Array(8192);
  private eeCellEntries = new Int32Array(0);
  private eeEdgeKeys = new Int32Array(0);
  private eePairCapacity = 8192;
  private eePairCount = 0;
  private eePairA0 = new Int32Array(8192);
  private eePairA1 = new Int32Array(8192);
  private eePairB0 = new Int32Array(8192);
  private eePairB1 = new Int32Array(8192);

  // Radial trust-region reference positions for NeDO contact reuse
  private refPositions = new Float32Array(0);
  private hasSnapshot = false;
  private snapshotTriCount = -1;
  private snapshotVertCount = -1;
  private planarDisp = new Float32Array(0);
  private planarTruncatedFlag = new Uint8Array(0);
  private pushAccum = new Float32Array(0);
  private pushTouched = new Uint8Array(0);

  // Statistics for unit tests & live collision diagnostics
  public lastRefreshCount = 0;
  public lastActivePairCount = 0;
  public lastActiveEePairCount = 0;
  public lastTruncatedPairCount = 0;
  public lastTruncatedVertexCount = 0;

  private quotientExGraph: QuotientExclusionGraph | null = null;

  public setQuotientExclusionGraph(graph: QuotientExclusionGraph | null): void {
    this.quotientExGraph = graph;
    this.invalidate();
  }

  public invalidate(): void {
    this.hasSnapshot = false;
    this.pairCount = 0;
    this.eePairCount = 0;
    this.meshEdgeIndicesLen = -1;
  }

  private growPairBuffers(): boolean {
    if (this.pairCapacity >= this.maxPairCeiling) return false;
    const nextCap = Math.min(this.maxPairCeiling, this.pairCapacity * 2);
    const growInt = (src: Int32Array) => {
      const dst = new Int32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growU8 = (src: Uint8Array) => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };
    this.pairV = growInt(this.pairV);
    this.pairT0 = growInt(this.pairT0);
    this.pairT1 = growInt(this.pairT1);
    this.pairT2 = growInt(this.pairT2);
    this.pairIsCrossLayer = growU8(this.pairIsCrossLayer);
    this.pairNeedsPush = growU8(this.pairNeedsPush);
    this.pairCapacity = nextCap;
    return true;
  }

  private growEePairBuffers(): boolean {
    if (this.eePairCapacity >= 65536) return false;
    const nextCap = Math.min(65536, this.eePairCapacity * 2);
    const growInt = (src: Int32Array) => {
      const dst = new Int32Array(nextCap);
      dst.set(src);
      return dst;
    };
    this.eePairA0 = growInt(this.eePairA0);
    this.eePairA1 = growInt(this.eePairA1);
    this.eePairB0 = growInt(this.eePairB0);
    this.eePairB1 = growInt(this.eePairB1);
    this.eePairCapacity = nextCap;
    return true;
  }

  private ensureMeshEdges(indices: Uint32Array, triCount: number): void {
    if (this.meshEdgeIndicesLen === indices.length && this.meshEdgeCount > 0) return;
    this.meshEdgeIndicesLen = indices.length;
    const seen = new Set<number>();
    const tmpA: number[] = [];
    const tmpB: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const t3 = t * 3;
      const i0 = indices[t3];
      const i1 = indices[t3 + 1];
      const i2 = indices[t3 + 2];
      const pairs: [number, number][] = [
        [i0, i1],
        [i1, i2],
        [i2, i0]
      ];
      for (let e = 0; e < 3; e++) {
        const a = pairs[e][0] < pairs[e][1] ? pairs[e][0] : pairs[e][1];
        const b = pairs[e][0] < pairs[e][1] ? pairs[e][1] : pairs[e][0];
        const key = a * 1048576 + b;
        if (!seen.has(key)) {
          seen.add(key);
          tmpA.push(a);
          tmpB.push(b);
        }
      }
    }
    this.meshEdgeCount = tmpA.length;
    this.meshEdgeA = Int32Array.from(tmpA);
    this.meshEdgeB = Int32Array.from(tmpB);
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
    vertexLayerOffset?: Float32Array | Uint8Array,
    enableEdgeEdge = true
  ): void {
    if (this.refPositions.length < nVerts * 3) {
      this.refPositions = new Float32Array(nVerts * 3);
    }
    this.refPositions.set(currentPos.subarray(0, nVerts * 3));
    this.snapshotVertCount = nVerts;
    this.snapshotTriCount = triCount;
    this.hasSnapshot = true;
    this.lastRefreshCount++;
    this.lastTruncatedPairCount = 0;

    if (triCount === 0 || nVerts < 4) {
      this.pairCount = 0;
      this.eePairCount = 0;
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

    const qRadSq = queryRadius * queryRadius;
    const hasRest = restPositions !== undefined && restPositions.length >= nVerts * 3;
    const hasLayers = vertexLayerOffset !== undefined && vertexLayerOffset.length >= nVerts;
    const restExclusion = Math.max(queryRadius * 1.45, 0.032);
    const restExclusionSq = restExclusion * restExclusion;

    let pCount = 0;
    let truncated = 0;

    for (let t = 0; t < triCount; t++) {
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

      for (let gz = gz0; gz <= gz1; gz++) {
        const hz = gz * 83492791;
        for (let gy = gy0; gy <= gy1; gy++) {
          const hyz = (gy * 19349663) ^ hz;
          for (let gx = gx0; gx <= gx1; gx++) {
            const key = ((gx * 73856093) ^ hyz) & tableMask;
            const cnt = cellCount[key];
            if (cnt === 0) continue;
            const start = cellStart[key];
            // Raise per-cell limit from 12 -> 64 and explicitly track any cell overflow!
            const lim = cnt > 64 ? 64 : cnt;
            if (cnt > 64) truncated += cnt - 64;
            for (let k = 0; k < lim; k++) {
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
              const isCrossLayer = hasLayers && Math.abs(vLayer - triLayer) > 1e-4;
              if (isCrossLayer && vLayer <= triLayer + 1e-4) {
                continue;
              }

              const qEx = this.quotientExGraph;
              if (!isCrossLayer && qEx !== null) {
                // Exact seam-welded 2-ring geodesic exclusion on M/~_seam:
                // prevents self-collision from ever fighting sewn cuffs, waist-ribs, armholes, or 4-way crotch seams!
                if (
                  isQuotientGeodesicNeighbor(qEx, v, t0) ||
                  isQuotientGeodesicNeighbor(qEx, v, t1) ||
                  isQuotientGeodesicNeighbor(qEx, v, t2)
                ) {
                  continue;
                }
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
                const d0 = v > t0 ? v - t0 : t0 - v;
                const d1 = v > t1 ? v - t1 : t1 - v;
                const d2 = v > t2 ? v - t2 : t2 - v;
                if (d0 <= 2 || d1 <= 2 || d2 <= 2) continue;
              }

              closestPointOnTriangleBarycentric(vx, vy, vz, ax, ay, az, bx, by, bz, cx, cy, cz, _datSep);
              const activeQRadSq = isCrossLayer ? Math.min(qRadSq, 0.022 * 0.022) : qRadSq;
              if (_datSep.dist * _datSep.dist <= activeQRadSq) {
                if (pCount >= this.pairCapacity && !this.growPairBuffers()) {
                  truncated++;
                  continue;
                }
                this.pairV[pCount] = v;
                this.pairT0[pCount] = t0;
                this.pairT1[pCount] = t1;
                this.pairT2[pCount] = t2;
                this.pairIsCrossLayer[pCount] = isCrossLayer ? 1 : 0;
                pCount++;
              }
            }
          }
        }
      }
    }

    this.pairCount = pCount;

    // Live Edge-Edge (EE) broad-phase using 27-neighbor spatial hash so crossing edges cannot tunnel!
    let eeCount = 0;
    if (enableEdgeEdge && triCount <= 24000) {
      this.ensureMeshEdges(indices, triCount);
      const nEdges = this.meshEdgeCount;
      if (this.eeCellEntries.length < nEdges) {
        this.eeCellEntries = new Int32Array(nEdges);
        this.eeEdgeKeys = new Int32Array(nEdges);
      }
      const eeCellCount = this.eeCellCount;
      const eeCellStart = this.eeCellStart;
      const eeCellFill = this.eeCellFill;
      const eeEntries = this.eeCellEntries;
      const eeKeys = this.eeEdgeKeys;
      const eA = this.meshEdgeA;
      const eB = this.meshEdgeB;
      eeCellCount.fill(0);

      for (let e = 0; e < nEdges; e++) {
        const a = eA[e];
        const b = eB[e];
        if (invMass[a] <= 0 && invMass[b] <= 0) {
          eeKeys[e] = -1;
          continue;
        }
        const a3 = a * 3;
        const b3 = b * 3;
        const mx = 0.5 * (currentPos[a3] + currentPos[b3]);
        const my = 0.5 * (currentPos[a3 + 1] + currentPos[b3 + 1]);
        const mz = 0.5 * (currentPos[a3 + 2] + currentPos[b3 + 2]);
        const gx = Math.floor(mx * invCell);
        const gy = Math.floor(my * invCell);
        const gz = Math.floor(mz * invCell);
        const key = ((gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791)) & tableMask;
        eeKeys[e] = key;
        eeCellCount[key] += 1;
      }

      let eeOff = 0;
      for (let h = 0; h < this.tableSize; h++) {
        eeCellStart[h] = eeOff;
        eeCellFill[h] = eeOff;
        eeOff += eeCellCount[h];
      }
      for (let e = 0; e < nEdges; e++) {
        const key = eeKeys[e];
        if (key >= 0) eeEntries[eeCellFill[key]++] = e;
      }

      // Tighter EE capture radius focuses narrow-phase on genuinely close edges instead of thousands of distant pairs
      const eeCapRadius = Math.min(queryRadius * 0.6, Math.max(0.012, queryRadius * 0.52));
      const eeDistSqLimit = eeCapRadius * eeCapRadius;
      const eeMidLimitSq = (cellSize * 1.15 + eeCapRadius) * (cellSize * 1.15 + eeCapRadius);
      for (let e1 = 0; e1 < nEdges; e1++) {
        if (eeKeys[e1] < 0) continue;
        const a0 = eA[e1];
        const a1 = eB[e1];
        const a03 = a0 * 3;
        const a13 = a1 * 3;
        const ax0 = currentPos[a03];
        const ay0 = currentPos[a03 + 1];
        const az0 = currentPos[a03 + 2];
        const ax1 = currentPos[a13];
        const ay1 = currentPos[a13 + 1];
        const az1 = currentPos[a13 + 2];
        const e1MinX = (ax0 < ax1 ? ax0 : ax1) - eeCapRadius;
        const e1MaxX = (ax0 > ax1 ? ax0 : ax1) + eeCapRadius;
        const e1MinY = (ay0 < ay1 ? ay0 : ay1) - eeCapRadius;
        const e1MaxY = (ay0 > ay1 ? ay0 : ay1) + eeCapRadius;
        const e1MinZ = (az0 < az1 ? az0 : az1) - eeCapRadius;
        const e1MaxZ = (az0 > az1 ? az0 : az1) + eeCapRadius;
        const mx1 = 0.5 * (ax0 + ax1);
        const my1 = 0.5 * (ay0 + ay1);
        const mz1 = 0.5 * (az0 + az1);
        const gx = Math.floor(mx1 * invCell);
        const gy = Math.floor(my1 * invCell);
        const gz = Math.floor(mz1 * invCell);
        const e1Layer = hasLayers ? vertexLayerOffset[a0] : 0;

        let rmx1 = 0;
        let rmy1 = 0;
        let rmz1 = 0;
        if (hasRest) {
          rmx1 = 0.5 * (restPositions[a03] + restPositions[a13]);
          rmy1 = 0.5 * (restPositions[a03 + 1] + restPositions[a13 + 1]);
          rmz1 = 0.5 * (restPositions[a03 + 2] + restPositions[a13 + 2]);
        }

        for (let dz = -1; dz <= 1; dz++) {
          const hz = (gz + dz) * 83492791;
          for (let dy = -1; dy <= 1; dy++) {
            const hyz = ((gy + dy) * 19349663) ^ hz;
            for (let dx = -1; dx <= 1; dx++) {
              const key = (((gx + dx) * 73856093) ^ hyz) & tableMask;
              const cnt = eeCellCount[key];
              if (cnt === 0) continue;
              const start = eeCellStart[key];
              const lim = cnt > 32 ? 32 : cnt;
              for (let k = 0; k < lim; k++) {
                const e2 = eeEntries[start + k];
                if (e2 <= e1) continue;
                const b0 = eA[e2];
                const b1 = eB[e2];
                if (a0 === b0 || a0 === b1 || a1 === b0 || a1 === b1) continue;

                // Cross-layer garment separation (L1 over L0) is handled directionally by VT pairs
                // so outer hems glide smoothly over inner waistbands without two-way EE snagging.
                if (hasLayers && Math.abs(vertexLayerOffset[b0] - e1Layer) > 1e-4) continue;

                const qExEe = this.quotientExGraph;
                if (
                  qExEe !== null &&
                  (isQuotientGeodesicNeighbor(qExEe, a0, b0) ||
                    isQuotientGeodesicNeighbor(qExEe, a0, b1) ||
                    isQuotientGeodesicNeighbor(qExEe, a1, b0) ||
                    isQuotientGeodesicNeighbor(qExEe, a1, b1))
                ) {
                  continue;
                }

                const b03 = b0 * 3;
                const b13 = b1 * 3;
                const bx0 = currentPos[b03];
                const bx1 = currentPos[b13];
                if ((bx0 < bx1 ? bx1 : bx0) < e1MinX || (bx0 < bx1 ? bx0 : bx1) > e1MaxX) continue;
                const by0 = currentPos[b03 + 1];
                const by1 = currentPos[b13 + 1];
                if ((by0 < by1 ? by1 : by0) < e1MinY || (by0 < by1 ? by0 : by1) > e1MaxY) continue;
                const bz0 = currentPos[b03 + 2];
                const bz1 = currentPos[b13 + 2];
                if ((bz0 < bz1 ? bz1 : bz0) < e1MinZ || (bz0 < bz1 ? bz0 : bz1) > e1MaxZ) continue;

                if (hasRest) {
                  const rmx2 = 0.5 * (restPositions[b03] + restPositions[b13]);
                  const rmy2 = 0.5 * (restPositions[b03 + 1] + restPositions[b13 + 1]);
                  const rmz2 = 0.5 * (restPositions[b03 + 2] + restPositions[b13 + 2]);
                  const rdx = rmx2 - rmx1;
                  const rdy = rmy2 - rmy1;
                  const rdz = rmz2 - rmz1;
                  if (rdx * rdx + rdy * rdy + rdz * rdz < restExclusionSq) continue;
                }

                // Quick midpoint proximity prefilter before exact eeSeparator
                const mx2 = 0.5 * (bx0 + bx1);
                const my2 = 0.5 * (by0 + by1);
                const mz2 = 0.5 * (bz0 + bz1);
                const mdx = mx2 - mx1;
                const mdy = my2 - my1;
                const mdz = mz2 - mz1;
                if (mdx * mdx + mdy * mdy + mdz * mdz > eeMidLimitSq) continue;

                eeSeparator(ax0, ay0, az0, ax1, ay1, az1, bx0, by0, bz0, bx1, by1, bz1, _datSep);
                if (_datSep.dist * _datSep.dist <= eeDistSqLimit) {
                  if (eeCount >= this.eePairCapacity && !this.growEePairBuffers()) {
                    truncated++;
                    continue;
                  }
                  this.eePairA0[eeCount] = a0;
                  this.eePairA1[eeCount] = a1;
                  this.eePairB0[eeCount] = b0;
                  this.eePairB1[eeCount] = b1;
                  eeCount++;
                }
              }
            }
          }
        }
      }
    }
    this.eePairCount = eeCount;
    this.lastTruncatedPairCount = truncated;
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
    vertexLayerOffset?: Float32Array | Uint8Array,
    enableEdgeEdge = true,
    gaussNormals?: Float32Array | null,
    clothFrictionMu = 0.14
  ): number {
    const triCount = Math.floor(indices.length / 3);
    if (triCount === 0 || nVerts < 4) {
      this.lastActivePairCount = 0;
      this.lastActiveEePairCount = 0;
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
        vertexLayerOffset,
        enableEdgeEdge
      );
    }

    const pCount = this.pairCount;
    const eeCount = enableEdgeEdge ? this.eePairCount : 0;
    this.lastActivePairCount = pCount;
    this.lastActiveEePairCount = eeCount;
    if (pCount === 0 && eeCount === 0) {
      this.lastTruncatedVertexCount = 0;
      return 0;
    }

    const len3 = nVerts * 3;
    if (this.planarDisp.length < len3) {
      this.planarDisp = new Float32Array(len3);
    }
    if (this.planarTruncatedFlag.length < nVerts) {
      this.planarTruncatedFlag = new Uint8Array(nVerts);
    }
    const planarDisp = this.planarDisp;
    const planarFlag = this.planarTruncatedFlag;
    planarFlag.fill(0, 0, nVerts);
    for (let i = 0; i < len3; i++) {
      planarDisp[i] = proposedPos[i] - currentPos[i];
    }
    const hasGaussNormals = Boolean(gaussNormals && gaussNormals.length >= len3);

    const pairV = this.pairV;
    const pairT0 = this.pairT0;
    const pairT1 = this.pairT1;
    const pairT2 = this.pairT2;
    const pairCross = this.pairIsCrossLayer;
    const pairNeedsPush = this.pairNeedsPush;
    const eps = contactRadius * 0.12;
    const sameLayerPushDist = Math.max(0.0016, Math.min(0.0042, contactRadius * 0.45));
    const crossLayerPushDist = Math.max(0.0068, Math.min(0.010, contactRadius * 0.95));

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
      const ax = currentPos[a3];
      const bx = currentPos[b3];
      const cx = currentPos[c3];
      if (
        vx < (ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx) - queryRadius ||
        vx > (ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx) + queryRadius
      ) {
        continue;
      }
      const vy = currentPos[v3 + 1];
      const ay = currentPos[a3 + 1];
      const by = currentPos[b3 + 1];
      const cy = currentPos[c3 + 1];
      if (
        vy < (ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy) - queryRadius ||
        vy > (ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy) + queryRadius
      ) {
        continue;
      }
      const vz = currentPos[v3 + 2];
      const az = currentPos[a3 + 2];
      const bz = currentPos[b3 + 2];
      const cz = currentPos[c3 + 2];
      if (
        vz < (az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz) - queryRadius ||
        vz > (az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz) + queryRadius
      ) {
        continue;
      }

      closestPointOnTriangleBarycentric(vx, vy, vz, ax, ay, az, bx, by, bz, cx, cy, cz, _datSep);
      if (_datSep.dist > queryRadius) continue;

      const isCrossPair = pairCross[k] === 1;
      const activePushDist = isCrossPair ? crossLayerPushDist : sameLayerPushDist;
      if (_datSep.dist < activePushDist * (isCrossPair ? 2.1 : 1.45)) {
        pairNeedsPush[k] = 1;
        pushCandidates++;
      }

      // Skip harsh velocity truncation on cross-layer garment pairs (L1 over L0):
      // cross-layer clearance is resolved smoothly by one-way outward push below so outer garments
      // glide freely over underwear without snagging or spiking!
      if (pairCross[k] === 1) {
        continue;
      }

      // OGC Normal-Aligned Contact Normal (SIGGRAPH 2025): align contact normal with
      // the triangle's Polyhedral Gauss Map normal to guarantee strictly orthogonal forces!
      let nx = _datSep.nx;
      let ny = _datSep.ny;
      let nz = _datSep.nz;
      if (hasGaussNormals && gaussNormals) {
        computeOgcOrthogonalNormal(
          nx,
          ny,
          nz,
          gaussNormals,
          t0,
          t1,
          t2,
          _datSep.baryU,
          _datSep.baryV,
          _datSep.baryW,
          _ogcNormal
        );
        nx = _ogcNormal.nx;
        ny = _ogcNormal.ny;
        nz = _ogcNormal.nz;
      }

      const dvx = planarDisp[v3];
      const dvy = planarDisp[v3 + 1];
      const dvz = planarDisp[v3 + 2];
      const da0x = planarDisp[a3];
      const da0y = planarDisp[a3 + 1];
      const da0z = planarDisp[a3 + 2];
      const db0x = planarDisp[b3];
      const db0y = planarDisp[b3 + 1];
      const db0z = planarDisp[b3 + 2];
      const dc0x = planarDisp[c3];
      const dc0y = planarDisp[c3 + 1];
      const dc0z = planarDisp[c3 + 2];

      const vProj = vx * nx + vy * ny + vz * nz;
      const qProj = _datSep.qx * nx + _datSep.qy * ny + _datSep.qz * nz;
      const triVelN =
        (da0x * _datSep.baryU + db0x * _datSep.baryV + dc0x * _datSep.baryW) * nx +
        (da0y * _datSep.baryU + db0y * _datSep.baryV + dc0y * _datSep.baryW) * ny +
        (da0z * _datSep.baryU + db0z * _datSep.baryV + dc0z * _datSep.baryW) * nz;
      const vVelN = dvx * nx + dvy * ny + dvz * nz;

      // Positive side is vertex (vProj >= qProj), negative side is triangle
      const plane = computeDivisionPlane(qProj, vProj, triVelN, -vVelN, 0.05);

      // OGC Planar-DAT: truncate ONLY the inward normal component while preserving tangential glide!
      if (planarDatTruncateDisplacement(vx, vy, vz, dvx, dvy, dvz, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
        planarDisp[v3] = _planarDatOut[0];
        planarDisp[v3 + 1] = _planarDatOut[1];
        planarDisp[v3 + 2] = _planarDatOut[2];
        planarFlag[v] = 1;
      }
      if (planarDatTruncateDisplacement(ax, ay, az, da0x, da0y, da0z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
        planarDisp[a3] = _planarDatOut[0];
        planarDisp[a3 + 1] = _planarDatOut[1];
        planarDisp[a3 + 2] = _planarDatOut[2];
        planarFlag[t0] = 1;
      }
      if (planarDatTruncateDisplacement(bx, by, bz, db0x, db0y, db0z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
        planarDisp[b3] = _planarDatOut[0];
        planarDisp[b3 + 1] = _planarDatOut[1];
        planarDisp[b3 + 2] = _planarDatOut[2];
        planarFlag[t1] = 1;
      }
      if (planarDatTruncateDisplacement(cx, cy, cz, dc0x, dc0y, dc0z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
        planarDisp[c3] = _planarDatOut[0];
        planarDisp[c3 + 1] = _planarDatOut[1];
        planarDisp[c3 + 2] = _planarDatOut[2];
        planarFlag[t2] = 1;
      }
    }

    // Live Edge-Edge (EE) Planar-DAT separating-plane truncation via `eeSeparator()`!
    if (eeCount > 0) {
      const eeA0 = this.eePairA0;
      const eeA1 = this.eePairA1;
      const eeB0 = this.eePairB0;
      const eeB1 = this.eePairB1;
      for (let k = 0; k < eeCount; k++) {
        const a0 = eeA0[k];
        const a1 = eeA1[k];
        const b0 = eeB0[k];
        const b1 = eeB1[k];
        const a03 = a0 * 3;
        const a13 = a1 * 3;
        const b03 = b0 * 3;
        const b13 = b1 * 3;
        const pA0x = currentPos[a03];
        const pA1x = currentPos[a13];
        const pB0x = currentPos[b03];
        const pB1x = currentPos[b13];
        if (
          (pA0x > pA1x ? pA0x : pA1x) + queryRadius < (pB0x < pB1x ? pB0x : pB1x) ||
          (pB0x > pB1x ? pB0x : pB1x) + queryRadius < (pA0x < pA1x ? pA0x : pA1x)
        ) {
          continue;
        }
        const pA0y = currentPos[a03 + 1];
        const pA1y = currentPos[a13 + 1];
        const pB0y = currentPos[b03 + 1];
        const pB1y = currentPos[b13 + 1];
        if (
          (pA0y > pA1y ? pA0y : pA1y) + queryRadius < (pB0y < pB1y ? pB0y : pB1y) ||
          (pB0y > pB1y ? pB0y : pB1y) + queryRadius < (pA0y < pA1y ? pA0y : pA1y)
        ) {
          continue;
        }
        const pA0z = currentPos[a03 + 2];
        const pA1z = currentPos[a13 + 2];
        const pB0z = currentPos[b03 + 2];
        const pB1z = currentPos[b13 + 2];
        if (
          (pA0z > pA1z ? pA0z : pA1z) + queryRadius < (pB0z < pB1z ? pB0z : pB1z) ||
          (pB0z > pB1z ? pB0z : pB1z) + queryRadius < (pA0z < pA1z ? pA0z : pA1z)
        ) {
          continue;
        }

        eeSeparator(pA0x, pA0y, pA0z, pA1x, pA1y, pA1z, pB0x, pB0y, pB0z, pB1x, pB1y, pB1z, _datSep);
        if (_datSep.dist > queryRadius) continue;

        const nx = _datSep.nx;
        const ny = _datSep.ny;
        const nz = _datSep.nz;
        const s = _datSep.baryU;
        const tParam = _datSep.baryV;

        const dA0x = planarDisp[a03];
        const dA0y = planarDisp[a03 + 1];
        const dA0z = planarDisp[a03 + 2];
        const dA1x = planarDisp[a13];
        const dA1y = planarDisp[a13 + 1];
        const dA1z = planarDisp[a13 + 2];
        const dB0x = planarDisp[b03];
        const dB0y = planarDisp[b03 + 1];
        const dB0z = planarDisp[b03 + 2];
        const dB1x = planarDisp[b13];
        const dB1y = planarDisp[b13 + 1];
        const dB1z = planarDisp[b13 + 2];

        const cAx = pA0x + (pA1x - pA0x) * s;
        const cAy = pA0y + (pA1y - pA0y) * s;
        const cAz = pA0z + (pA1z - pA0z) * s;
        const cBx = pB0x + (pB1x - pB0x) * tParam;
        const cBy = pB0y + (pB1y - pB0y) * tParam;
        const cBz = pB0z + (pB1z - pB0z) * tParam;

        const aProj = cAx * nx + cAy * ny + cAz * nz;
        const bProj = cBx * nx + cBy * ny + cBz * nz;
        const vAN = ((dA0x * (1 - s) + dA1x * s) * nx) + ((dA0y * (1 - s) + dA1y * s) * ny) + ((dA0z * (1 - s) + dA1z * s) * nz);
        const vBN = ((dB0x * (1 - tParam) + dB1x * tParam) * nx) + ((dB0y * (1 - tParam) + dB1y * tParam) * ny) + ((dB0z * (1 - tParam) + dB1z * tParam) * nz);

        const plane = computeDivisionPlane(bProj, aProj, vBN, -vAN, 0.05);
        if (planarDatTruncateDisplacement(pA0x, pA0y, pA0z, dA0x, dA0y, dA0z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
          planarDisp[a03] = _planarDatOut[0];
          planarDisp[a03 + 1] = _planarDatOut[1];
          planarDisp[a03 + 2] = _planarDatOut[2];
          planarFlag[a0] = 1;
        }
        if (planarDatTruncateDisplacement(pA1x, pA1y, pA1z, dA1x, dA1y, dA1z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
          planarDisp[a13] = _planarDatOut[0];
          planarDisp[a13 + 1] = _planarDatOut[1];
          planarDisp[a13 + 2] = _planarDatOut[2];
          planarFlag[a1] = 1;
        }
        if (planarDatTruncateDisplacement(pB0x, pB0y, pB0z, dB0x, dB0y, dB0z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
          planarDisp[b03] = _planarDatOut[0];
          planarDisp[b03 + 1] = _planarDatOut[1];
          planarDisp[b03 + 2] = _planarDatOut[2];
          planarFlag[b0] = 1;
        }
        if (planarDatTruncateDisplacement(pB1x, pB1y, pB1z, dB1x, dB1y, dB1z, nx, ny, nz, plane, gamma, eps, clothFrictionMu, _planarDatOut)) {
          planarDisp[b13] = _planarDatOut[0];
          planarDisp[b13 + 1] = _planarDatOut[1];
          planarDisp[b13 + 2] = _planarDatOut[2];
          planarFlag[b1] = 1;
        }
      }
    }

    // Apply Planar-DAT truncated displacements in-place (tangential glide preserved, zero crossing!)
    let truncatedCount = 0;
    for (let i = 0; i < nVerts; i++) {
      if (planarFlag[i] === 1 && invMass[i] > 0) {
        const i3 = i * 3;
        proposedPos[i3] = currentPos[i3] + planarDisp[i3];
        proposedPos[i3 + 1] = currentPos[i3 + 1] + planarDisp[i3 + 1];
        proposedPos[i3 + 2] = currentPos[i3 + 2] + planarDisp[i3 + 2];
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

        const isCross = pairCross[k] === 1;
        if (isCross) {
          // One-way signed outward-normal push ONLY on the outer-layer vertex `v`.
          // Signed distance ensures that even if `v` momentarily slips behind an inner waistband
          // in the lumbar hollow (signedDist < 0), it is pushed cleanly back OUTSIDE!
          const wv = invMass[v];
          if (wv > 0 && _datSep.dist < crossLayerPushDist * 2.1) {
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
              // Orient inner-triangle normal consistently outward using welded OGC Gauss normals when available,
              // falling back to body-centerline radial test only when Gauss normals are absent or degenerate.
              let flipNormal = false;
              if (hasGaussNormals && gaussNormals) {
                const gnx = gaussNormals[a3] + gaussNormals[b3] + gaussNormals[c3];
                const gny = gaussNormals[a3 + 1] + gaussNormals[b3 + 1] + gaussNormals[c3 + 1];
                const gnz = gaussNormals[a3 + 2] + gaussNormals[b3 + 2] + gaussNormals[c3 + 2];
                const gDot = fnx * gnx + fny * gny + fnz * gnz;
                if (Math.abs(gDot) > 1e-4) {
                  flipNormal = gDot < 0;
                } else {
                  const cxT = (proposedPos[a3] + proposedPos[b3] + proposedPos[c3]) * (1 / 3);
                  const czT = (proposedPos[a3 + 2] + proposedPos[b3 + 2] + proposedPos[c3 + 2]) * (1 / 3);
                  flipNormal = fnx * cxT + fnz * czT < 0;
                }
              } else {
                const cxT = (proposedPos[a3] + proposedPos[b3] + proposedPos[c3]) * (1 / 3);
                const czT = (proposedPos[a3 + 2] + proposedPos[b3 + 2] + proposedPos[c3 + 2]) * (1 / 3);
                flipNormal = fnx * cxT + fnz * czT < 0;
              }
              if (flipNormal) {
                fnx = -fnx;
                fny = -fny;
                fnz = -fnz;
              }
              const signedDist =
                (proposedPos[v3] - _datSep.qx) * fnx +
                (proposedPos[v3 + 1] - _datSep.qy) * fny +
                (proposedPos[v3 + 2] - _datSep.qz) * fnz;
              if (signedDist < crossLayerPushDist) {
                const gap = crossLayerPushDist - signedDist;
                const push = nedoSoftClip(gap * 0.65, 0.0065);
                addPush(v, fnx * push, fny * push * 0.25, fnz * push);
              }
            }
          }
          continue;
        }
        const activePushDist = sameLayerPushDist;
        if (_datSep.dist < activePushDist) {
          // Smooth C^2 IPC barrier step: zero-slope turn-on at d = d_hat eliminates threshold chatter!
          const push = evalIpcBarrierStep(_datSep.dist, activePushDist, 0.42, 0.004);
          if (push <= 1e-7) continue;
          const wv = invMass[v];
          const w0 = invMass[t0] * _datSep.baryU;
          const w1 = invMass[t1] * _datSep.baryV;
          const w2 = invMass[t2] * _datSep.baryW;
          const wTotal = wv + w0 + w1 + w2;
          if (wTotal > 1e-9) {
            const invW = push / wTotal;
            let nx = _datSep.nx;
            let ny = _datSep.ny;
            let nz = _datSep.nz;
            if (hasGaussNormals && gaussNormals) {
              computeOgcOrthogonalNormal(
                nx,
                ny,
                nz,
                gaussNormals,
                t0,
                t1,
                t2,
                _datSep.baryU,
                _datSep.baryV,
                _datSep.baryW,
                _ogcNormal
              );
              nx = _ogcNormal.nx;
              ny = _ogcNormal.ny;
              nz = _ogcNormal.nz;
            }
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
        // Strongly velocity-consistent Verlet damping kills self-collision rebound jitter
        currentPos[i3] += dx * 0.84;
        currentPos[i3 + 1] = Math.max(0.02, currentPos[i3 + 1] + dy * 0.84);
        currentPos[i3 + 2] += dz * 0.84;
      }
    }

    // Also apply smooth mass-weighted separation on close live Edge-Edge pairs
    if (eeCount > 0) {
      const eeA0 = this.eePairA0;
      const eeA1 = this.eePairA1;
      const eeB0 = this.eePairB0;
      const eeB1 = this.eePairB1;
      for (let k = 0; k < eeCount; k++) {
        const a0 = eeA0[k];
        const a1 = eeA1[k];
        const b0 = eeB0[k];
        const b1 = eeB1[k];
        const a03 = a0 * 3;
        const a13 = a1 * 3;
        const b03 = b0 * 3;
        const b13 = b1 * 3;
        const qA0x = proposedPos[a03];
        const qA1x = proposedPos[a13];
        const qB0x = proposedPos[b03];
        const qB1x = proposedPos[b13];
        if (
          (qA0x > qA1x ? qA0x : qA1x) + sameLayerPushDist < (qB0x < qB1x ? qB0x : qB1x) ||
          (qB0x > qB1x ? qB0x : qB1x) + sameLayerPushDist < (qA0x < qA1x ? qA0x : qA1x)
        ) {
          continue;
        }
        const qA0y = proposedPos[a03 + 1];
        const qA1y = proposedPos[a13 + 1];
        const qB0y = proposedPos[b03 + 1];
        const qB1y = proposedPos[b13 + 1];
        if (
          (qA0y > qA1y ? qA0y : qA1y) + sameLayerPushDist < (qB0y < qB1y ? qB0y : qB1y) ||
          (qB0y > qB1y ? qB0y : qB1y) + sameLayerPushDist < (qA0y < qA1y ? qA0y : qA1y)
        ) {
          continue;
        }
        const qA0z = proposedPos[a03 + 2];
        const qA1z = proposedPos[a13 + 2];
        const qB0z = proposedPos[b03 + 2];
        const qB1z = proposedPos[b13 + 2];
        if (
          (qA0z > qA1z ? qA0z : qA1z) + sameLayerPushDist < (qB0z < qB1z ? qB0z : qB1z) ||
          (qB0z > qB1z ? qB0z : qB1z) + sameLayerPushDist < (qA0z < qA1z ? qA0z : qA1z)
        ) {
          continue;
        }
        eeSeparator(qA0x, qA0y, qA0z, qA1x, qA1y, qA1z, qB0x, qB0y, qB0z, qB1x, qB1y, qB1z, _datSep);
        if (_datSep.dist < sameLayerPushDist) {
          const push = evalIpcBarrierStep(_datSep.dist, sameLayerPushDist, 0.36, 0.0035);
          if (push <= 1e-7) continue;
          const s = _datSep.baryU;
          const tParam = _datSep.baryV;
          const wa0 = invMass[a0] * (1 - s);
          const wa1 = invMass[a1] * s;
          const wb0 = invMass[b0] * (1 - tParam);
          const wb1 = invMass[b1] * tParam;
          const wTot = wa0 + wa1 + wb0 + wb1;
          if (wTot > 1e-9) {
            const invW = push / wTot;
            const nx = _datSep.nx;
            const ny = _datSep.ny;
            const nz = _datSep.nz;
            if (wa0 > 0) {
              const d = wa0 * invW;
              proposedPos[a03] += nx * d;
              proposedPos[a03 + 1] += ny * d;
              proposedPos[a03 + 2] += nz * d;
              currentPos[a03] += nx * d * 0.84;
              currentPos[a03 + 1] += ny * d * 0.84;
              currentPos[a03 + 2] += nz * d * 0.84;
            }
            if (wa1 > 0) {
              const d = wa1 * invW;
              proposedPos[a13] += nx * d;
              proposedPos[a13 + 1] += ny * d;
              proposedPos[a13 + 2] += nz * d;
              currentPos[a13] += nx * d * 0.84;
              currentPos[a13 + 1] += ny * d * 0.84;
              currentPos[a13 + 2] += nz * d * 0.84;
            }
            if (wb0 > 0) {
              const d = wb0 * invW;
              proposedPos[b03] -= nx * d;
              proposedPos[b03 + 1] -= ny * d;
              proposedPos[b03 + 2] -= nz * d;
              currentPos[b03] -= nx * d * 0.84;
              currentPos[b03 + 1] -= ny * d * 0.84;
              currentPos[b03 + 2] -= nz * d * 0.84;
            }
            if (wb1 > 0) {
              const d = wb1 * invW;
              proposedPos[b13] -= nx * d;
              proposedPos[b13 + 1] -= ny * d;
              proposedPos[b13 + 2] -= nz * d;
              currentPos[b13] -= nx * d * 0.84;
              currentPos[b13 + 1] -= ny * d * 0.84;
              currentPos[b13 + 2] -= nz * d * 0.84;
            }
          }
        }
      }
    }

    this.lastTruncatedVertexCount = truncatedCount;
    return truncatedCount;
  }

  /**
   * Ultra-fast post-substep cross-layer clearance enforcement over already-cached cross-layer VT pairs.
   * Pushes ONLY outer-layer vertices strictly outward along inner-layer geometric normals using per-vertex
   * maximum penetration depth (preventing multi-triangle stacking bumps while eliminating lumbar waistband poke-through).
   */
  public enforceCrossLayerClearance(
    pos: Float32Array,
    prevPos: Float32Array,
    invMass: Float32Array,
    nVerts: number,
    contactRadius: number,
    pelvisX = 0,
    pelvisZ = 0
  ): void {
    const pCount = this.pairCount;
    if (pCount === 0 || nVerts <= 0) return;

    const pairV = this.pairV;
    const pairT0 = this.pairT0;
    const pairT1 = this.pairT1;
    const pairT2 = this.pairT2;
    const pairCross = this.pairIsCrossLayer;

    const minClearM = Math.max(0.0072, Math.min(0.0105, contactRadius * 1.05));
    const maxCaptureM = minClearM * 2.6;

    if (this.pushAccum.length < nVerts * 3) {
      this.pushAccum = new Float32Array(nVerts * 3);
    }
    if (this.pushTouched.length < nVerts) {
      this.pushTouched = new Uint8Array(nVerts);
    }
    const pushAccum = this.pushAccum;
    const pushTouched = this.pushTouched;
    let anyTouched = false;

    for (let k = 0; k < pCount; k++) {
      if (pairCross[k] !== 1) continue;
      const v = pairV[k];
      if (v < 0 || v >= nVerts || invMass[v] <= 0) continue;
      const t0 = pairT0[k];
      const t1 = pairT1[k];
      const t2 = pairT2[k];
      const v3 = v * 3;
      const a3 = t0 * 3;
      const b3 = t1 * 3;
      const c3 = t2 * 3;

      const vx = pos[v3];
      const vy = pos[v3 + 1];
      const vz = pos[v3 + 2];
      const ax = pos[a3];
      const ay = pos[a3 + 1];
      const az = pos[a3 + 2];
      const bx = pos[b3];
      const by = pos[b3 + 1];
      const bz = pos[b3 + 2];
      const cx = pos[c3];
      const cy = pos[c3 + 1];
      const cz = pos[c3 + 2];

      if (
        vx < (ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx) - maxCaptureM ||
        vx > (ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx) + maxCaptureM ||
        vy < (ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy) - maxCaptureM ||
        vy > (ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy) + maxCaptureM ||
        vz < (az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz) - maxCaptureM ||
        vz > (az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz) + maxCaptureM
      ) {
        continue;
      }

      closestPointOnTriangleBarycentric(vx, vy, vz, ax, ay, az, bx, by, bz, cx, cy, cz, _datSep);
      if (_datSep.dist > maxCaptureM) continue;

      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      let fnx = e1y * e2z - e1z * e2y;
      let fny = e1z * e2x - e1x * e2z;
      let fnz = e1x * e2y - e1y * e2x;
      const fnLen = Math.hypot(fnx, fny, fnz);
      if (fnLen <= 1e-8) continue;
      fnx /= fnLen;
      fny /= fnLen;
      fnz /= fnLen;

      const rxT = (ax + bx + cx) * (1 / 3) - pelvisX;
      const rzT = (az + bz + cz) * (1 / 3) - pelvisZ;
      if (fnx * rxT + fnz * rzT < 0) {
        fnx = -fnx;
        fny = -fny;
        fnz = -fnz;
      }

      const signedDist = (vx - _datSep.qx) * fnx + (vy - _datSep.qy) * fny + (vz - _datSep.qz) * fnz;
      if (signedDist >= minClearM) continue;

      const gap = Math.min(0.014, minClearM - signedDist);
      const px = fnx * gap;
      const py = fny * gap * 0.2;
      const pz = fnz * gap;
      const pSq = px * px + py * py + pz * pz;

      if (!anyTouched) {
        pushTouched.fill(0, 0, nVerts);
        anyTouched = true;
      }
      if (pushTouched[v] === 0) {
        pushTouched[v] = 1;
        pushAccum[v3] = px;
        pushAccum[v3 + 1] = py;
        pushAccum[v3 + 2] = pz;
      } else {
        const curSq =
          pushAccum[v3] * pushAccum[v3] +
          pushAccum[v3 + 1] * pushAccum[v3 + 1] +
          pushAccum[v3 + 2] * pushAccum[v3 + 2];
        if (pSq > curSq) {
          pushAccum[v3] = px;
          pushAccum[v3 + 1] = py;
          pushAccum[v3 + 2] = pz;
        }
      }
    }

    if (!anyTouched) return;
    for (let i = 0; i < nVerts; i++) {
      if (pushTouched[i] === 0) continue;
      const i3 = i * 3;
      const dx = pushAccum[i3];
      const dy = pushAccum[i3 + 1];
      const dz = pushAccum[i3 + 2];
      pos[i3] += dx;
      pos[i3 + 1] += dy;
      pos[i3 + 2] += dz;
      prevPos[i3] += dx * 0.85;
      prevPos[i3 + 1] += dy * 0.85;
      prevPos[i3 + 2] += dz * 0.85;
    }
  }
}
