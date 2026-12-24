/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure, monomorphic, zero-allocation TypedArray hot-loop kernels extracted from `ClothSimKernel.step()`.
 *
 * Keeping each physics pass in a compact, closure-free function (< 120 lines) guarantees that
 * V8's TurboFan / Maglev JIT compiles every inner loop to unboxed float32/64 SIMD-friendly machine code
 * (avoiding the >60KB bytecode JIT bailout and heap-context closure dereference penalty of a monolithic `step()`).
 */

import type { BodyMeasurements } from '../../../types';
import {
  GARMENT_REGION,
  canRegionCollideWithCapsule
} from './garment-topology-builder';
import {
  computeSmoothCoulombFriction,
  type SmoothCoulombResult
} from './nedo-physics-kernels';

// Pre-allocated scratch buffers for zero-allocation parametric dress-form profile queries
const _stopY = new Float64Array([0.16, 0.42, 0.68, 0.84, 1.04, 1.24, 1.38, 1.425, 1.46]);
const _stopRx = new Float64Array(9);
const _stopRz = new Float64Array(9);

export interface AvatarRadiusScratch {
  rx: number;
  rz: number;
}

/**
 * Zero-allocation parametric dress-form radius evaluator at height `y` (meters).
 * Writes `{ rx, rz }` directly into caller-provided `out` scratch object.
 */
export function evaluateAvatarRadiusInto(
  y: number,
  measurements: BodyMeasurements,
  out: AvatarRadiusScratch
): AvatarRadiusScratch {
  const bustCircM = Math.max(0.72, (measurements.bust || 90) / 100);
  const waistCircM = Math.max(0.56, (measurements.waist || 72) / 100);
  const hipCircM = Math.max(0.78, (measurements.lowHip || 98) / 100);

  const invTwoPi = 1 / (2 * Math.PI);
  const bustRx = bustCircM * invTwoPi * 1.14;
  const bustRz = bustCircM * invTwoPi * 0.86;
  const waistRx = waistCircM * invTwoPi * 1.16;
  const waistRz = waistCircM * invTwoPi * 0.84;
  const hipRx = hipCircM * invTwoPi * 1.18;
  const hipRz = hipCircM * invTwoPi * 0.82;
  const shoulderRx = Math.max(bustRx * 1.12, ((measurements.acrossBack || 37) / 100) * 0.52);
  const shoulderRz = bustRz * 0.68;

  _stopRx[0] = hipRx * 0.52;
  _stopRz[0] = hipRz * 0.52;
  _stopRx[1] = hipRx * 0.68;
  _stopRz[1] = hipRz * 0.66;
  _stopRx[2] = hipRx * 0.88;
  _stopRz[2] = hipRz * 0.86;
  _stopRx[3] = hipRx;
  _stopRz[3] = hipRz;
  _stopRx[4] = waistRx;
  _stopRz[4] = waistRz;
  _stopRx[5] = bustRx;
  _stopRz[5] = bustRz;
  _stopRx[6] = shoulderRx;
  _stopRz[6] = shoulderRz;
  _stopRx[7] = 0.064;
  _stopRz[7] = 0.06;
  _stopRx[8] = 0.056;
  _stopRz[8] = 0.054;

  if (y <= _stopY[0]) {
    out.rx = _stopRx[0];
    out.rz = _stopRz[0];
    return out;
  }
  if (y >= _stopY[8]) {
    out.rx = _stopRx[8];
    out.rz = _stopRz[8];
    return out;
  }

  for (let i = 0; i < 8; i++) {
    const y0 = _stopY[i];
    const y1 = _stopY[i + 1];
    if (y >= y0 && y <= y1) {
      const denom = y1 - y0;
      const t = (y - y0) / (denom > 1e-5 ? denom : 1e-5);
      const st = t * t * (3 - 2 * t);
      out.rx = _stopRx[i] + (_stopRx[i + 1] - _stopRx[i]) * st;
      out.rz = _stopRz[i] + (_stopRz[i + 1] - _stopRz[i]) * st;
      return out;
    }
  }
  out.rx = waistRx;
  out.rz = waistRz;
  return out;
}

/**
 * Multi-iteration Anisotropic XPBD Gauss-Seidel spring projection (cache-coherent SoA).
 * Springs are pre-partitioned in `syncSoABuffers()` with active structural/shear/seam springs
 * in `[0 .. nStretchSprings)` and active bending springs in `[nStretchSprings .. nTotalSprings)`
 * (severed springs omitted).
 * - `iter === 0`: solves all structural/shear/seam springs (with Rayleigh damping) + 1 bending pass.
 * - `iter > 0`: solves ONLY `[0 .. nStretchSprings)` in a branchless TurboFan inner loop
 *   (bending is soft and already reinforced by exact dihedral hinge constraints).
 */
export function solveXpbdSpringIterationPass(
  pos: Float32Array,
  prev: Float32Array,
  invM: Float32Array,
  spA: Int32Array,
  spB: Int32Array,
  spRest: Float32Array,
  spComp: Float32Array,
  spFlags: Uint8Array,
  nStretchSprings: number,
  nTotalSprings: number,
  invSubDtSq: number,
  isFirstIter: boolean,
  hasTouchMask: boolean,
  touchMask: Uint8Array
): void {
  if (!isFirstIter) {
    // Ultra-tight branchless TurboFan inner loop for stretch/shear/seam iterations 1..N-1
    for (let c = 0; c < nStretchSprings; c++) {
      const idxA = spA[c];
      const idxB = spB[c];
      const wa = invM[idxA];
      const wb = invM[idxB];
      const wSum = wa + wb;
      if (wSum <= 0) continue;

      const a3 = idxA * 3;
      const b3 = idxB * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 1e-12) continue;

      const dist = Math.sqrt(distSq);
      const lambda = (dist - spRest[c]) / ((wSum + spComp[c] * invSubDtSq) * dist);
      const cx = dx * lambda;
      const cy = dy * lambda;
      const cz = dz * lambda;

      if (wa > 0) {
        pos[a3] += cx * wa;
        pos[a3 + 1] += cy * wa;
        pos[a3 + 2] += cz * wa;
      }
      if (wb > 0) {
        pos[b3] -= cx * wb;
        pos[b3 + 1] -= cy * wb;
        pos[b3 + 2] -= cz * wb;
      }
    }
    return;
  }

  // First iteration: Pass 1 = stretch/shear/seam springs with Rayleigh damping on structural edges
  for (let c = 0; c < nStretchSprings; c++) {
    const idxA = spA[c];
    const idxB = spB[c];
    const wa = invM[idxA];
    const wb = invM[idxB];
    const wSum = wa + wb;
    if (wSum <= 0) continue;

    const a3 = idxA * 3;
    const b3 = idxB * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 1e-12) continue;

    const dist = Math.sqrt(distSq);
    const invDist = 1 / dist;
    const nx = dx * invDist;
    const ny = dy * invDist;
    const nz = dz * invDist;

    let rayleigh = 0;
    if ((spFlags[c] & 1) !== 0) {
      const relVx = pos[b3] - prev[b3] - (pos[a3] - prev[a3]);
      const relVy = pos[b3 + 1] - prev[b3 + 1] - (pos[a3 + 1] - prev[a3 + 1]);
      const relVz = pos[b3 + 2] - prev[b3 + 2] - (pos[a3 + 2] - prev[a3 + 2]);
      rayleigh = (relVx * nx + relVy * ny + relVz * nz) * 0.065;
    }

    const lambda = (dist - spRest[c] + rayleigh) / (wSum + spComp[c] * invSubDtSq);
    const cx = nx * lambda;
    const cy = ny * lambda;
    const cz = nz * lambda;

    if (wa > 0) {
      pos[a3] += cx * wa;
      pos[a3 + 1] += cy * wa;
      pos[a3 + 2] += cz * wa;
    }
    if (wb > 0) {
      pos[b3] -= cx * wb;
      pos[b3 + 1] -= cy * wb;
      pos[b3 + 2] -= cz * wb;
    }
  }

  // First iteration: Pass 2 = distance-2 bending springs (solved once per substep)
  for (let c = nStretchSprings; c < nTotalSprings; c++) {
    const idxA = spA[c];
    const idxB = spB[c];
    const wa = invM[idxA];
    const wb = invM[idxB];
    const wSum = wa + wb;
    if (wSum <= 0) continue;

    const bendSkinDamp =
      hasTouchMask && (touchMask[idxA] === 1 || touchMask[idxB] === 1) ? 0.35 : 1.0;

    const a3 = idxA * 3;
    const b3 = idxB * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 1e-12) continue;

    const dist = Math.sqrt(distSq);
    const lambda =
      ((dist - spRest[c]) / ((wSum + spComp[c] * invSubDtSq) * dist)) * bendSkinDamp;
    const cx = dx * lambda;
    const cy = dy * lambda;
    const cz = dz * lambda;

    if (wa > 0) {
      pos[a3] += cx * wa;
      pos[a3 + 1] += cy * wa;
      pos[a3 + 2] += cz * wa;
    }
    if (wb > 0) {
      pos[b3] -= cx * wb;
      pos[b3 + 1] -= cy * wb;
      pos[b3 + 2] -= cz * wb;
    }
  }
}

/**
 * Live virtual sewing & lockstitch seam closure pass (flat SoA TypedArrays).
 */
export function solveSewingPairsPass(
  pos: Float32Array,
  invM: Float32Array,
  sewA: Int32Array,
  sewB: Int32Array,
  sewInitGap: Float32Array,
  sewStrength: Float32Array,
  sewStiffMult: Float32Array,
  sewZipOpen: Float32Array,
  sewTAlong: Float32Array,
  nSew: number,
  solveExplodedSewing: boolean,
  openRatio: number,
  globalSeamStr: number,
  invSubDtSq: number
): void {
  const baseSewComp = (solveExplodedSewing ? 0.000014 : 0.00000004) * invSubDtSq;
  for (let k = 0; k < nSew; k++) {
    const rawStr = sewStrength[k];
    if (rawStr <= 0) continue;
    const zipOpen = sewZipOpen[k];
    const a = sewA[k];
    const b = sewB[k];
    const wa = invM[a];
    const wb = invM[b];
    const wSum = wa + wb;
    if (wSum <= 0) continue;
    if (zipOpen > 0.02 && sewTAlong[k] <= zipOpen) {
      // Gently part unzipped / unbuttoned split edges into a clean V-opening without jitter!
      if (!solveExplodedSewing) {
        const openFrac = 1 - sewTAlong[k] / Math.max(0.05, zipOpen);
        const targetOpenGap = openFrac * Math.min(0.052, 0.016 + zipOpen * 0.042);
        const a3 = a * 3;
        const b3 = b * 3;
        let dx = pos[b3] - pos[a3];
        let dy = pos[b3 + 1] - pos[a3 + 1];
        let dz = pos[b3 + 2] - pos[a3 + 2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < targetOpenGap) {
          let dirX: number;
          let dirY: number;
          let dirZ: number;
          if (dist > 1e-4) {
            const invD = 1 / dist;
            dirX = dx * invD;
            dirY = dy * invD * 0.25;
            dirZ = dz * invD;
            const dLen = Math.hypot(dirX, dirY, dirZ) || 1;
            dirX /= dLen;
            dirY /= dLen;
            dirZ /= dLen;
          } else {
            // Coincident cut edges: peel horizontally tangent to the body surface!
            const mx = (pos[a3] + pos[b3]) * 0.5;
            const mz = (pos[a3 + 2] + pos[b3 + 2]) * 0.5;
            const r = Math.hypot(mx, mz);
            if (r > 1e-4) {
              dirX = mz / r;
              dirY = 0;
              dirZ = -mx / r;
            } else {
              dirX = 1;
              dirY = 0;
              dirZ = 0;
            }
          }
          const push = Math.min(0.0014, (targetOpenGap - dist) * 0.1);
          const invWSum = 1 / wSum;
          if (wa > 0) {
            const sa = push * wa * invWSum;
            pos[a3] -= dirX * sa;
            pos[a3 + 1] -= dirY * sa;
            pos[a3 + 2] -= dirZ * sa;
          }
          if (wb > 0) {
            const sb = push * wb * invWSum;
            pos[b3] += dirX * sb;
            pos[b3 + 1] += dirY * sb;
            pos[b3 + 2] += dirZ * sb;
          }
        }
      }
      continue;
    }

    let effStr = (rawStr * 0.01) * globalSeamStr * sewStiffMult[k];
    if (effStr < 0.04) effStr = 0.04;
    else if (effStr > 2.2) effStr = 2.2;

    const sewCompliance =
      effStr >= 0.72
        ? baseSewComp / effStr
        : (0.0018 / (effStr * effStr * effStr)) * invSubDtSq;

    const a3 = a * 3;
    const b3 = b * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const gapeAllowance = !solveExplodedSewing && effStr < 0.55 ? (0.55 - effStr) * 0.036 : 0;
    const targetGap = solveExplodedSewing
      ? sewInitGap[k] * openRatio + 0.0004
      : 0.00015 + gapeAllowance;
    if (dist <= targetGap || dist < 1e-6) continue;

    const lambda = (dist - targetGap) / (wSum + sewCompliance);
    const invDist = 1 / dist;
    const cx = dx * invDist * lambda;
    const cy = dy * invDist * lambda;
    const cz = dz * invDist * lambda;
    if (wa > 0) {
      pos[a3] += cx * wa;
      pos[a3 + 1] += cy * wa;
      pos[a3 + 2] += cz * wa;
    }
    if (wb > 0) {
      pos[b3] -= cx * wb;
      pos[b3 + 1] -= cy * wb;
      pos[b3 + 2] -= cz * wb;
    }
  }
}

/**
 * Stay-tape, interfaced waistband, neckband & cuff hoop inextensibility pass coupled with seams.
 */
export function solveStayTapeHoopsPass(
  pos: Float32Array,
  invM: Float32Array,
  spA: Int32Array,
  spB: Int32Array,
  spRest: Float32Array,
  stIdx: Int32Array,
  stCount: number,
  sewA: Int32Array,
  sewB: Int32Array,
  sewStrength: Float32Array,
  sewStiffMult: Float32Array,
  sewZipOpen: Float32Array,
  sewTAlong: Float32Array,
  nSew: number,
  globalSeamStr: number,
  hoopPasses = 4
): void {
  for (let hp = 0; hp < hoopPasses; hp++) {
    for (let j = 0; j < stCount; j++) {
      const c = stIdx[j];
      const idxA = spA[c];
      const idxB = spB[c];
      const wa = invM[idxA];
      const wb = invM[idxB];
      const wSum = wa + wb;
      if (wSum <= 0) continue;
      const a3 = idxA * 3;
      const b3 = idxB * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const rest = spRest[c];
      if (dist <= rest * 1.002 || dist < 1e-6) continue;
      const lambda = ((dist - rest) / wSum) * 0.92;
      const invDist = 1 / dist;
      const cx = dx * invDist * lambda;
      const cy = dy * invDist * lambda;
      const cz = dz * invDist * lambda;
      if (wa > 0) {
        pos[a3] += cx * wa;
        pos[a3 + 1] += cy * wa;
        pos[a3 + 2] += cz * wa;
      }
      if (wb > 0) {
        pos[b3] -= cx * wb;
        pos[b3 + 1] -= cy * wb;
        pos[b3 + 2] -= cz * wb;
      }
    }

    for (let k = 0; k < nSew; k++) {
      const effStr = (sewStrength[k] * 0.01) * globalSeamStr * sewStiffMult[k];
      const zipOpen = sewZipOpen[k];
      if (zipOpen > 0.02 && sewTAlong[k] <= zipOpen) continue;
      if (effStr < 0.72) continue;
      const a = sewA[k];
      const b = sewB[k];
      const wa = invM[a];
      const wb = invM[b];
      const wSum = wa + wb;
      if (wSum <= 0) continue;
      const a3 = a * 3;
      const b3 = b * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist <= 0.00025 || dist < 1e-6) continue;
      const gain = Math.min(0.98, 0.86 + (effStr - 0.72) * 0.25);
      const lambda = ((dist - 0.00015) / wSum) * gain;
      const invDist = 1 / dist;
      const cx = dx * invDist * lambda;
      const cy = dy * invDist * lambda;
      const cz = dz * invDist * lambda;
      if (wa > 0) {
        pos[a3] += cx * wa;
        pos[a3 + 1] += cy * wa;
        pos[a3 + 2] += cz * wa;
      }
      if (wb > 0) {
        pos[b3] -= cx * wb;
        pos[b3 + 1] -= cy * wb;
        pos[b3 + 2] -= cz * wb;
      }
    }
  }
}

/**
 * CLO3D Non-Linear Buckling Dihedral Bending Constraints pass (SoA TypedArrays).
 */
export function solveDihedralBendingPass(
  pos: Float32Array,
  invM: Float32Array,
  dP1: Int32Array,
  dP2: Int32Array,
  dP3: Int32Array,
  dP4: Int32Array,
  dRest: Float32Array,
  dComp: Float32Array,
  dWarp: Uint8Array,
  nDih: number,
  baseWarpBendGain: number,
  baseWeftBendGain: number,
  buckleThresholdRad: number,
  effBucklingStiffness: number,
  invSubDtSq: number,
  hasTouchMask: boolean,
  touchMask: Uint8Array,
  dGain?: Float32Array
): void {
  const hasPerDihGain = dGain !== undefined && dGain.length >= nDih;
  for (let k = 0; k < nDih; k++) {
    const p1 = dP1[k];
    const p2 = dP2[k];
    const p3 = dP3[k];
    const p4 = dP4[k];
    const w3 = invM[p3];
    const w4 = invM[p4];
    const wSum = w3 + w4;
    if (wSum <= 0) continue;

    const w1 = invM[p1];
    const w2 = invM[p2];
    const rawDirGain = hasPerDihGain
      ? dGain[k]
      : dWarp[k] === 1
        ? baseWarpBendGain
        : baseWeftBendGain;
    // Heavy structural weaves (denim, canvas, velvet, wool suiting) retain crisp fold geometry even over skin contact!
    const skinBendScale =
      hasTouchMask && (touchMask[p3] === 1 || touchMask[p4] === 1)
        ? rawDirGain > 0.52
          ? 0.68
          : 0.35
        : 1.0;

    const i1 = p1 * 3;
    const i2 = p2 * 3;
    const i3 = p3 * 3;
    const i4 = p4 * 3;

    const ex = pos[i2] - pos[i1];
    const ey = pos[i2 + 1] - pos[i1 + 1];
    const ez = pos[i2 + 2] - pos[i1 + 2];
    const eLenSq = ex * ex + ey * ey + ez * ez;
    if (eLenSq < 1e-10) continue;

    const a1x = pos[i3] - pos[i1];
    const a1y = pos[i3 + 1] - pos[i1 + 1];
    const a1z = pos[i3 + 2] - pos[i1 + 2];
    let n1x = a1y * ez - a1z * ey;
    let n1y = a1z * ex - a1x * ez;
    let n1z = a1x * ey - a1y * ex;
    const n1LenSq = n1x * n1x + n1y * n1y + n1z * n1z;
    if (n1LenSq < 1e-14) continue;

    const a2x = pos[i4] - pos[i1];
    const a2y = pos[i4 + 1] - pos[i1 + 1];
    const a2z = pos[i4 + 2] - pos[i1 + 2];
    let n2x = ey * a2z - ez * a2y;
    let n2y = ez * a2x - ex * a2z;
    let n2z = ex * a2y - ey * a2x;
    const n2LenSq = n2x * n2x + n2y * n2y + n2z * n2z;
    if (n2LenSq < 1e-14) continue;

    const invN1 = 1 / Math.sqrt(n1LenSq);
    n1x *= invN1;
    n1y *= invN1;
    n1z *= invN1;
    const invN2 = 1 / Math.sqrt(n2LenSq);
    n2x *= invN2;
    n2y *= invN2;
    n2z *= invN2;

    let dot = n1x * n2x + n1y * n2y + n1z * n2z;
    if (dot < -1) dot = -1;
    else if (dot > 1) dot = 1;
    const restAngle = dRest[k];
    // Fast flat-hinge early-out: when panels are coplanar (dot > 0.999995 => |phi| < 0.0031 rad)
    // and restAngle is 0, skip Math.sqrt(eLenSq) and Math.atan2 completely!
    if (dot > 0.9999955 && restAngle > -1e-4 && restAngle < 1e-4) continue;

    const eLen = Math.sqrt(eLenSq);
    const cx = n1y * n2z - n1z * n2y;
    const cy = n1z * n2x - n1x * n2z;
    const cz = n1x * n2y - n1y * n2x;
    const sinTerm = (cx * ex + cy * ey + cz * ez) / eLen;
    const phi = Math.atan2(sinTerm, dot);
    const err = phi - restAngle;
    const absErr = err < 0 ? -err : err;
    if (absErr < 0.003) continue;

    const dirBendGain = rawDirGain * skinBendScale;
    const localBendGain =
      absErr > buckleThresholdRad ? dirBendGain * effBucklingStiffness : dirBendGain;

    const alpha = dComp[k] * invSubDtSq;
    const wTotal = wSum + 0.5 * (w1 + w2);
    let disp = (err * eLen * localBendGain) / ((wTotal > 1.0 ? wTotal : 1.0) + alpha * 0.22);
    const maxStep = rawDirGain > 0.52 ? 0.0115 : 0.0085;
    if (disp < -maxStep) disp = -maxStep;
    else if (disp > maxStep) disp = maxStep;

    const invWSum = 1 / wSum;
    const s3 = w3 > 0 ? disp * w3 * invWSum : 0;
    const s4 = w4 > 0 ? disp * w4 * invWSum : 0;

    if (s3 !== 0) {
      pos[i3] -= n1x * s3;
      pos[i3 + 1] -= n1y * s3;
      pos[i3 + 2] -= n1z * s3;
    }
    if (s4 !== 0) {
      pos[i4] -= n2x * s4;
      pos[i4 + 1] -= n2y * s4;
      pos[i4 + 2] -= n2z * s4;
    }

    const wEdge = w1 + w2;
    if (wEdge > 0) {
      const rx = n1x * s3 + n2x * s4;
      const ry = n1y * s3 + n2y * s4;
      const rz = n1z * s3 + n2z * s4;
      const invWEdge = 1 / wEdge;
      if (w1 > 0) {
        const c1 = w1 * invWEdge;
        pos[i1] += rx * c1;
        pos[i1 + 1] += ry * c1;
        pos[i1 + 2] += rz * c1;
      }
      if (w2 > 0) {
        const c2 = w2 * invWEdge;
        pos[i2] += rx * c2;
        pos[i2 + 1] += ry * c2;
        pos[i2 + 2] += rz * c2;
      }
    }
  }
}

/**
 * Long-range warp tether pass enforcing physical fabric max stretch limit.
 */
export function solveWarpTethersPass(
  pos: Float32Array,
  invM: Float32Array,
  tetherTopVertex: Int32Array,
  tetherRestDrop: Float32Array,
  tetherScale: Float32Array,
  nVerts: number,
  maxWarpStretchRatio: number
): void {
  const hasTetherSc = tetherScale.length >= nVerts;
  for (let idx = 0; idx < nVerts; idx++) {
    const topIdx = tetherTopVertex[idx];
    if (topIdx < 0 || invM[idx] <= 0) continue;
    const top3 = topIdx * 3;
    const i3 = idx * 3;
    const maxDist = tetherRestDrop[idx] * (hasTetherSc ? tetherScale[idx] : 1.0) * maxWarpStretchRatio;
    const dx = pos[i3] - pos[top3];
    const dy = pos[i3 + 1] - pos[top3 + 1];
    const dz = pos[i3 + 2] - pos[top3 + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxDist * maxDist && distSq > 1e-12) {
      const scale = maxDist / Math.sqrt(distSq);
      pos[i3] = pos[top3] + dx * scale;
      pos[i3 + 1] = pos[top3 + 1] + dy * scale;
      pos[i3 + 2] = pos[top3 + 2] + dz * scale;
    }
  }
}

/**
 * Structural edge-midpoint limb capsule repulsion (eliminates leg/arm slicing through cloth triangles).
 */
export function solveEdgeMidpointCapsulesPass(
  pos: Float32Array,
  invM: Float32Array,
  spA: Int32Array,
  spB: Int32Array,
  structIdx: Int32Array,
  nStruct: number,
  restPositions: Float32Array,
  restOutDirs: Float32Array,
  hasRestOutDirs: boolean,
  isPattern2DTopology: boolean,
  isArticulatedTopology: boolean,
  vertexRegion: Uint8Array,
  pelvisY: number,
  cosHipsYaw: number,
  sinHipsYaw: number,
  edgeClearance: number,
  activeCapCount: number,
  capAx: Float32Array,
  capAy: Float32Array,
  capAz: Float32Array,
  capAbx: Float32Array,
  capAby: Float32Array,
  capAbz: Float32Array,
  capInvAbLenSq: Float32Array,
  capRadA: Float32Array,
  capRadDelta: Float32Array,
  capMinY: Float32Array,
  capMaxY: Float32Array,
  capKindCode: Uint8Array,
  capSideCode: Uint8Array
): void {
  const vRegLen = vertexRegion.length;
  for (let e = 0; e < nStruct; e++) {
    const spIdx = structIdx[e];
    const idxA = spA[spIdx];
    const idxB = spB[spIdx];
    const wa = invM[idxA];
    const wb = invM[idxB];
    if (wa <= 0 && wb <= 0) continue;
    const a3 = idxA * 3;
    const b3 = idxB * 3;
    const my = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;

    const edgeRegion = isArticulatedTopology && idxA < vRegLen ? vertexRegion[idxA] : -1;
    const isSleeveEdge =
      edgeRegion === GARMENT_REGION.LEFT_ARM || edgeRegion === GARMENT_REGION.RIGHT_ARM;
    if (!isSleeveEdge && my > pelvisY + 0.04) continue;

    const mx = (pos[a3] + pos[b3]) * 0.5;
    const mz = (pos[a3 + 2] + pos[b3 + 2]) * 0.5;

    let is2DLegEdge = false;
    if (isPattern2DTopology && hasRestOutDirs && !isSleeveEdge) {
      const oxA = restOutDirs[idxA * 2];
      const ozA = restOutDirs[idxA * 2 + 1];
      const oxB = restOutDirs[idxB * 2];
      const ozB = restOutDirs[idxB * 2 + 1];
      const la = oxA * oxA + ozA * ozA;
      const lb = oxB * oxB + ozB * ozB;
      is2DLegEdge = (la >= 0.04 && la < 0.55) || (lb >= 0.04 && lb < 0.55);
    }
    const edgeRestMx = is2DLegEdge ? (restPositions[a3] + restPositions[b3]) * 0.5 : 0;

    for (let c = 0; c < activeCapCount; c++) {
      const capKind = capKindCode[c];
      if (isSleeveEdge ? capKind !== 2 : capKind !== 1) continue;
      if (edgeRegion >= 0 && !canRegionCollideWithCapsule(edgeRegion, capKind, capSideCode[c])) {
        continue;
      }
      if (is2DLegEdge && capKind === 1) {
        if (
          (edgeRestMx > 0.006 && capSideCode[c] === 2) ||
          (edgeRestMx < -0.006 && capSideCode[c] === 1)
        ) {
          continue;
        }
      }
      if (my < capMinY[c] || my > capMaxY[c]) continue;

      const ax = capAx[c];
      const ay = capAy[c];
      const az = capAz[c];
      const abx = capAbx[c];
      const aby = capAby[c];
      const abz = capAbz[c];
      const invAbLenSq = capInvAbLenSq[c];
      let t = 0;
      if (invAbLenSq > 0) {
        t = ((mx - ax) * abx + (my - ay) * aby + (mz - az) * abz) * invAbLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const qx = ax + abx * t;
      const qy = ay + aby * t;
      const qz = az + abz * t;
      const dx = mx - qx;
      const dy = my - qy;
      const dz = mz - qz;
      const distSq = dx * dx + dy * dy + dz * dz;
      const minR = capRadA[c] + capRadDelta[c] * t + edgeClearance;
      if (distSq < minR * minR) {
        const dist = Math.sqrt(distSq > 1e-10 ? distSq : 1e-10);
        let nx = dx / dist;
        const ny = isSleeveEdge ? dy / dist : 0;
        let nz = dz / dist;
        if (!isPattern2DTopology && !isSleeveEdge && hasRestOutDirs) {
          const ox = (restOutDirs[idxA * 2] + restOutDirs[idxB * 2]) * 0.5;
          const oz = (restOutDirs[idxA * 2 + 1] + restOutDirs[idxB * 2 + 1]) * 0.5;
          const liveOutX = ox * cosHipsYaw + oz * sinHipsYaw;
          const liveOutZ = -ox * sinHipsYaw + oz * cosHipsYaw;
          const oLen = Math.sqrt(liveOutX * liveOutX + liveOutZ * liveOutZ);
          if (oLen > 1e-4 && nx * liveOutX + nz * liveOutZ < 0.25) {
            nx = liveOutX / oLen;
            nz = liveOutZ / oLen;
          }
        }
        const lift = minR - dist;
        const lx = nx * lift;
        const ly = ny * lift;
        const lz = nz * lift;
        if (wa > 0) {
          pos[a3] += lx;
          if (isSleeveEdge) {
            const nyA = pos[a3 + 1] + ly;
            pos[a3 + 1] = nyA > 0.02 ? nyA : 0.02;
          }
          pos[a3 + 2] += lz;
        }
        if (wb > 0) {
          pos[b3] += lx;
          if (isSleeveEdge) {
            const nyB = pos[b3 + 1] + ly;
            pos[b3 + 1] = nyB > 0.02 ? nyB : 0.02;
          }
          pos[b3 + 2] += lz;
        }
      }
    }
  }
}

/**
 * Post-collision structural tensile strain limiter + tight post-collision seam pass.
 */
export function solvePostCollisionStrainAndSeamsPass(
  pos: Float32Array,
  invM: Float32Array,
  spA: Int32Array,
  spB: Int32Array,
  spRest: Float32Array,
  structIdx: Int32Array,
  nStruct: number,
  maxFabricStretch: number,
  sewA: Int32Array,
  sewB: Int32Array,
  sewInitGap: Float32Array,
  sewStrength: Float32Array,
  sewStiffMult: Float32Array,
  sewZipOpen: Float32Array,
  sewTAlong: Float32Array,
  nSew: number,
  isSplitPanelTopology: boolean,
  sewingActive: boolean,
  sewingProgress: number,
  globalSeamStr: number,
  relaxFactor = 0.68
): void {
  for (let e = 0; e < nStruct; e++) {
    const spIdx = structIdx[e];
    const idxA = spA[spIdx];
    const idxB = spB[spIdx];
    const wa = invM[idxA];
    const wb = invM[idxB];
    const wSum = wa + wb;
    if (wSum <= 0) continue;
    const a3 = idxA * 3;
    const b3 = idxB * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    const maxLen = spRest[spIdx] * maxFabricStretch;
    if (distSq <= maxLen * maxLen || distSq < 1e-12) continue;
    const dist = Math.sqrt(distSq);
    const lambda = ((dist - maxLen) / wSum) * relaxFactor;
    const invDist = 1 / dist;
    const cx = dx * invDist * lambda;
    const cy = dy * invDist * lambda;
    const cz = dz * invDist * lambda;
    if (wa > 0) {
      pos[a3] += cx * wa;
      pos[a3 + 1] += cy * wa;
      pos[a3 + 2] += cz * wa;
    }
    if (wb > 0) {
      pos[b3] -= cx * wb;
      pos[b3 + 1] -= cy * wb;
      pos[b3 + 2] -= cz * wb;
    }
  }

  if (nSew > 0 && (!isSplitPanelTopology || sewingActive)) {
    const openRatioPost = isSplitPanelTopology ? Math.max(0, 1 - sewingProgress) : 0;
    for (let k = 0; k < nSew; k++) {
      const rawStr = sewStrength[k];
      if (rawStr <= 0) continue;
      const zipOpen = sewZipOpen[k];
      if (zipOpen > 0.02 && sewTAlong[k] <= zipOpen) continue;
      const a = sewA[k];
      const b = sewB[k];
      const wa = invM[a];
      const wb = invM[b];
      const wSum = wa + wb;
      if (wSum <= 0) continue;

      let effStr = (rawStr * 0.01) * globalSeamStr * sewStiffMult[k];
      if (effStr < 0.04) effStr = 0.04;
      else if (effStr > 2.2) effStr = 2.2;

      const postGain =
        effStr >= 0.85
          ? Math.min(0.97, 0.82 + effStr * 0.14)
          : effStr >= 0.55
            ? 0.24 + (effStr - 0.55) * 1.65
            : Math.min(0.14, effStr * effStr * 0.25);

      const a3 = a * 3;
      const b3 = b * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const gapeAllowance = !isSplitPanelTopology && effStr < 0.55 ? (0.55 - effStr) * 0.036 : 0;
      const targetGap = isSplitPanelTopology
        ? sewInitGap[k] * openRatioPost + 0.0004
        : 0.00025 + gapeAllowance;
      if (dist <= targetGap || dist < 1e-6) continue;
      const lambda = ((dist - targetGap) / wSum) * postGain;
      const invDist = 1 / dist;
      const cx = dx * invDist * lambda;
      const cy = dy * invDist * lambda;
      const cz = dz * invDist * lambda;
      if (wa > 0) {
        pos[a3] += cx * wa;
        pos[a3 + 1] += cy * wa;
        pos[a3 + 2] += cz * wa;
      }
      if (wb > 0) {
        pos[b3] -= cx * wb;
        pos[b3 + 1] -= cy * wb;
        pos[b3 + 2] -= cz * wb;
      }
    }
  }
}

/**
 * Smooth resting equilibrium micro-jitter sleep damping (zero sub-millimeter idle tremor).
 */
export function applyCalmSleepDampingPass(
  pos: Float32Array,
  prev: Float32Array,
  invM: Float32Array,
  nVerts: number
): void {
  const sleepStopSq = 0.00022 * 0.00022;
  const sleepRampHi = 0.00085;
  const sleepRampHiSq = sleepRampHi * sleepRampHi;
  const sleepRampLo = 0.00022;
  const invSpan = 1 / (sleepRampHi - sleepRampLo);
  for (let i = 0; i < nVerts; i++) {
    if (invM[i] <= 0) continue;
    const i3 = i * 3;
    const dvx = pos[i3] - prev[i3];
    const dvy = pos[i3 + 1] - prev[i3 + 1];
    const dvz = pos[i3 + 2] - prev[i3 + 2];
    const speedSq = dvx * dvx + dvy * dvy + dvz * dvz;
    if (speedSq <= sleepStopSq) {
      prev[i3] = pos[i3];
      prev[i3 + 1] = pos[i3 + 1];
      prev[i3 + 2] = pos[i3 + 2];
    } else if (speedSq < sleepRampHiSq) {
      const spd = Math.sqrt(speedSq);
      const t = (spd - sleepRampLo) * invSpan;
      const retain = t * t;
      prev[i3] = pos[i3] - dvx * retain;
      prev[i3 + 1] = pos[i3 + 1] - dvy * retain;
      prev[i3 + 2] = pos[i3 + 2] - dvz * retain;
    }
  }
}

/**
 * Pure TurboFan-compiled Verlet integration + NeDO adaptive warm-start + gravity + wetness +
 * aerodynamic wind / puff / twirl / zero-G / underwater forces pass.
 * Keeps `ClothSimKernel.step()` compact so V8 compiles once with zero OSR deoptimizations.
 */
export function integrateVerletSubstepPass(
  pos: Float32Array,
  prev: Float32Array,
  norm: Float32Array,
  invM: Float32Array,
  baseInvMass: Float32Array,
  restPositions: Float32Array,
  vertexWetness: Float32Array,
  vertexPressure: Float32Array,
  vertexLayerPressureAccel: Float32Array,
  vertexAirPorosity: Float32Array,
  vertexAeroDragMult: Float32Array,
  vertexGsmFactor: Float32Array,
  touchMask: Uint8Array,
  prevVelYArr: Float32Array,
  nVerts: number,
  hasTouchMask: boolean,
  useAdaptiveInit: boolean,
  hasPrevVelY: boolean,
  isSplitPanelTopology: boolean,
  damping: number,
  rainWet: number,
  gravityY: number,
  airNormalDrag: number,
  subDt: number,
  subDtSq: number,
  simTimeSec: number,
  globalPressureAccel: number,
  windActive: boolean,
  windModeCode: number,
  windX: number,
  windY: number,
  windZ: number,
  windMag: number,
  windSpeedMps: number,
  windTurb: number,
  airPorosity: number,
  defaultAirDragMult: number,
  spAirDrag: number,
  gsmFactor: number,
  isZeroG: boolean,
  isUnderwater: boolean,
  omega: number,
  omegaSq: number
): void {
  const invSubDt = 1 / (subDt > 1e-6 ? subDt : 1e-6);
  const hasLayerPuff = vertexLayerPressureAccel.length === nVerts;
  const hasPerVertPorosity = vertexAirPorosity.length === nVerts;
  const hasPerVertAirDrag = vertexAeroDragMult.length === nVerts;
  const hasPerVertGsm = vertexGsmFactor.length === nVerts;
  const hasGlobalPuff = Math.abs(globalPressureAccel) > 1e-4;
  const isCalmFastPath = !windActive && !isZeroG && !isUnderwater && omegaSq <= 1e-4;

  if (isCalmFastPath) {
    for (let i = 0; i < nVerts; i++) {
      if (invM[i] <= 0) continue;
      const i3 = i * 3;
      const x = pos[i3];
      const y = pos[i3 + 1];
      const z = pos[i3 + 2];

      let wet = vertexWetness[i];
      if (rainWet > wet) wet = rainWet;
      if (wet > 1) wet = 1;
      const isTouching = hasTouchMask && touchMask[i] === 1;
      const baseDamp = wet > 0.05 ? Math.max(0.86, damping - wet * 0.03) : damping;
      const localDamp = isTouching ? baseDamp * 0.58 : baseDamp;

      const rawStepY = y - prev[i3 + 1];
      const curVelY = rawStepY * invSubDt;
      const vxRaw = (x - prev[i3]) * localDamp;
      const vyRaw = rawStepY * localDamp;
      const vzRaw = (z - prev[i3 + 2]) * localDamp;

      const nxV = norm[i3];
      const nyV = norm[i3 + 1];
      const nzV = norm[i3 + 2];
      const vDotN = vxRaw * nxV + vyRaw * nyV + vzRaw * nzV;
      let vx = vxRaw - nxV * vDotN * airNormalDrag;
      let vy = vyRaw - nyV * vDotN * airNormalDrag;
      let vz = vzRaw - nzV * vDotN * airNormalDrag;
      const vSq = vx * vx + vy * vy + vz * vz;
      if (vSq > 0.0009) {
        const s = 0.03 / Math.sqrt(vSq);
        vx *= s;
        vy *= s;
        vz *= s;
      }

      prev[i3] = x;
      prev[i3 + 1] = y;
      prev[i3 + 2] = z;

      const ayGrav = gravityY * (1 + wet * 0.65);
      let gravDispY: number;
      if (useAdaptiveInit && isTouching) {
        const prevVy = prevVelYArr[i];
        if (!hasPrevVelY || Math.abs(ayGrav) < 1e-4) {
          gravDispY = ayGrav * subDtSq;
        } else {
          const aExt = (curVelY - prevVy) * invSubDt;
          const ratio = aExt / ayGrav;
          const clamped = ratio > 1 ? 1 : ratio < 0 ? 0 : ratio;
          gravDispY = clamped * ayGrav * subDtSq;
        }
      } else {
        gravDispY = ayGrav * (isTouching ? 0.14 : 1.0) * subDtSq;
      }
      prevVelYArr[i] = curVelY;

      let ax = 0;
      let ay = 0;
      let az = 0;
      const layerPuff = hasLayerPuff ? vertexLayerPressureAccel[i] : 0;
      const vertPuff = vertexPressure[i];
      if (layerPuff !== 0 || hasGlobalPuff || vertPuff !== 0) {
        const localPuffAccel = (layerPuff !== 0 ? layerPuff : globalPressureAccel) + vertPuff * 4.2;
        if (localPuffAccel > 1e-4 || localPuffAccel < -1e-4) {
          ax = nxV * localPuffAccel;
          ay = nyV * localPuffAccel * 0.25;
          az = nzV * localPuffAccel;
        }
      }

      pos[i3] = x + vx + ax * subDtSq;
      pos[i3 + 1] = y + vy + gravDispY + ay * subDtSq;
      pos[i3 + 2] = z + vz + az * subDtSq;

      if (isSplitPanelTopology && baseInvMass[i] === 0) {
        pos[i3 + 1] = restPositions[i3 + 1];
      }
    }
    return;
  }

  const spAirDragClamped = spAirDrag > 0.15 ? spAirDrag : 0.15;
  for (let i = 0; i < nVerts; i++) {
    if (invM[i] <= 0) continue;
    const i3 = i * 3;
    const x = pos[i3];
    const y = pos[i3 + 1];
    const z = pos[i3 + 2];

    let wet = vertexWetness[i];
    if (rainWet > wet) wet = rainWet;
    if (wet > 1) wet = 1;
    const isTouching = hasTouchMask && touchMask[i] === 1;
    const baseDamp = wet > 0.05 ? Math.max(0.86, damping - wet * 0.03) : damping;
    const localDamp = isTouching ? baseDamp * 0.58 : baseDamp;

    const rawStepY = y - prev[i3 + 1];
    const curVelY = rawStepY * invSubDt;
    const vxRaw = (x - prev[i3]) * localDamp;
    const vyRaw = rawStepY * localDamp;
    const vzRaw = (z - prev[i3 + 2]) * localDamp;

    const nxV = norm[i3];
    const nyV = norm[i3 + 1];
    const nzV = norm[i3 + 2];
    const vDotN = vxRaw * nxV + vyRaw * nyV + vzRaw * nzV;
    let vx = vxRaw - nxV * vDotN * airNormalDrag;
    let vy = vyRaw - nyV * vDotN * airNormalDrag;
    let vz = vzRaw - nzV * vDotN * airNormalDrag;
    const vSq = vx * vx + vy * vy + vz * vz;
    if (vSq > 0.0009) {
      const s = 0.03 / Math.sqrt(vSq);
      vx *= s;
      vy *= s;
      vz *= s;
    }

    prev[i3] = x;
    prev[i3 + 1] = y;
    prev[i3 + 2] = z;

    const ayGrav = gravityY * (1 + wet * 0.65);
    let gravDispY: number;
    if (useAdaptiveInit && isTouching) {
      const prevVy = prevVelYArr[i];
      if (!hasPrevVelY || Math.abs(ayGrav) < 1e-4) {
        gravDispY = ayGrav * subDtSq;
      } else {
        const aExt = (curVelY - prevVy) * invSubDt;
        const ratio = aExt / ayGrav;
        const clamped = ratio > 1 ? 1 : ratio < 0 ? 0 : ratio;
        gravDispY = clamped * ayGrav * subDtSq;
      }
    } else {
      gravDispY = ayGrav * (isTouching ? 0.14 : 1.0) * subDtSq;
    }
    prevVelYArr[i] = curVelY;

    let ax = 0;
    let ay = 0;
    let az = 0;

    if (windActive) {
      const vPorosity = hasPerVertPorosity ? vertexAirPorosity[i] : airPorosity;
      const vAirDrag = hasPerVertAirDrag ? vertexAeroDragMult[i] : defaultAirDragMult;
      const vGsm = hasPerVertGsm ? vertexGsmFactor[i] : gsmFactor;

      let lx = windX;
      let ly = windY;
      let lz = windZ;
      if (windModeCode === 1) {
        const rXZ = Math.max(0.06, Math.sqrt(x * x + z * z));
        const invR = 1 / rXZ;
        lx = -z * invR * windMag * 1.15 + x * invR * windMag * 0.22;
        lz = x * invR * windMag * 1.15 + z * invR * windMag * 0.22;
        ly = windMag * (0.42 + Math.sin(simTimeSec * 2.8 + y * 5.0) * 0.18);
      } else if (windModeCode === 2) {
        const rXZ = Math.max(0.04, Math.sqrt(x * x + z * z));
        const invR = 1 / rXZ;
        lx = windX * 0.35 + x * invR * windMag * 0.32;
        lz = windZ * 0.35 + z * invR * windMag * 0.32;
        ly = windMag * 0.88 > windY ? windMag * 0.88 : windY;
      }
      if (windTurb > 0.02) {
        const curlAmp = windTurb * windMag * 0.34;
        lx += Math.sin(simTimeSec * 3.9 + y * 5.4 + z * 4.2) * curlAmp;
        ly += Math.cos(simTimeSec * 3.1 + x * 4.8 + z * 3.6) * curlAmp * 0.45;
        lz += Math.cos(simTimeSec * 4.3 + y * 5.1 + x * 4.4) * curlAmp;
      }

      const dot = lx * nxV + ly * nyV + lz * nzV;
      const sailCapture = 1.0 - vPorosity * 0.42;
      const denomGsm = vGsm * (1 + wet * 0.45);
      const aeroScale = (0.46 * vAirDrag * sailCapture * spAirDragClamped) / (denomGsm > 0.32 ? denomGsm : 0.32);
      const flutter =
        vPorosity > 0.45
          ? Math.sin(simTimeSec * 9.2 + x * 17.5 + y * 13.0) * (vPorosity - 0.45) * 0.55 * windSpeedMps
          : 0;
      ax += (lx * 0.30 + nxV * (dot * 0.70 + flutter)) * aeroScale;
      ay = (ly * 0.42 + nyV * dot * 0.48) * aeroScale;
      az += (lz * 0.30 + nzV * (dot * 0.70 + flutter)) * aeroScale;
    }

    if (isZeroG) {
      ax += Math.sin(simTimeSec * 1.4 + y * 4.5 + z * 3.0) * 0.55;
      ay += Math.cos(simTimeSec * 1.1 + x * 4.0) * 0.45;
      az += Math.cos(simTimeSec * 1.3 + y * 4.2 + x * 3.0) * 0.55;
    } else if (isUnderwater) {
      ax += Math.sin(simTimeSec * 1.8 + y * 5.0) * 1.4;
      ay += Math.sin(simTimeSec * 1.2 + x * 5.0 + z * 5.0) * 0.55;
      az += Math.cos(simTimeSec * 1.6 + y * 4.2) * 1.2;
    }

    if (omegaSq > 1e-4) {
      ax += x * omegaSq * 0.65 - z * omega * 0.9;
      az += z * omegaSq * 0.65 + x * omega * 0.9;
      const lift = omegaSq * 0.08 * Math.sqrt(x * x + z * z);
      ay += lift < 4.5 ? lift : 4.5;
    }

    const layerPuff = hasLayerPuff ? vertexLayerPressureAccel[i] : 0;
    const localPuffAccel = (layerPuff !== 0 ? layerPuff : globalPressureAccel) + vertexPressure[i] * 4.2;
    if (localPuffAccel > 1e-4 || localPuffAccel < -1e-4) {
      ax += nxV * localPuffAccel;
      ay += nyV * localPuffAccel * 0.25;
      az += nzV * localPuffAccel;
    }

    pos[i3] = x + vx + ax * subDtSq;
    pos[i3 + 1] = y + vy + gravDispY + ay * subDtSq;
    pos[i3 + 2] = z + vz + az * subDtSq;

    if (isSplitPanelTopology && baseInvMass[i] === 0) {
      pos[i3 + 1] = restPositions[i3 + 1];
    }
  }
}

/**
 * Batch-loop TurboFan swept-skeleton-capsule collision pass across all cloth vertices.
 * Called ONCE per substep instead of 65,000 per-vertex method calls per frame.
 * Zero `this.` loads, zero closures, fast Y-bound culling + leg-only fast path when BVH covers upper body.
 */
export function solveSkeletonCapsulesBatchPass(
  pos: Float32Array,
  prev: Float32Array,
  invM: Float32Array,
  nVerts: number,
  surfContacts: Float32Array | undefined,
  hasBvh: boolean,
  contactStride: number,
  isPattern2D: boolean,
  isArticulatedTopology: boolean,
  vertexRegion: Uint8Array,
  vertexLayerOffset: Float32Array,
  restOutDirs: Float32Array,
  hasRestOutDirs: boolean,
  restPositions: Float32Array,
  vertexTouchingSkin: Uint8Array,
  hasTouchMask: boolean,
  vertexContactGrip: Float32Array,
  vertexHoopPressure: Float32Array,
  hasHoopPress: boolean,
  activeCapCount: number,
  legCapCount: number,
  maxLegCapY: number,
  skelClearance: number,
  pelvisY: number,
  hipsYaw: number,
  yawDiff: number,
  hasYawTwist: boolean,
  cosHipsYaw: number,
  sinHipsYaw: number,
  effectiveFriction: number,
  staticStickThreshold: number,
  staticStickSq: number,
  subDt: number,
  strictHardPush: boolean,
  capAx: Float32Array,
  capAy: Float32Array,
  capAz: Float32Array,
  capAbx: Float32Array,
  capAby: Float32Array,
  capAbz: Float32Array,
  capInvAbLenSq: Float32Array,
  capRadA: Float32Array,
  capRadDelta: Float32Array,
  capSubDx: Float32Array,
  capSubDy: Float32Array,
  capSubDz: Float32Array,
  capMinY: Float32Array,
  capMaxY: Float32Array,
  capKindCode: Uint8Array,
  capSideCode: Uint8Array,
  coulombScratch: SmoothCoulombResult
): void {
  if (activeCapCount === 0) return;
  const regLen = vertexRegion.length;
  const layerLen = vertexLayerOffset.length;
  const gripLen = vertexContactGrip.length;
  const useSurf = hasBvh && surfContacts !== undefined && contactStride > 0;
  const frictionEps = Math.max(0.00018, 0.01 * subDt);
  const contactStickBand = isPattern2D ? 0 : 0.0022;

  for (let i = 0; i < nVerts; i++) {
    if (invM[i] <= 0) continue;
    const i3 = i * 3;
    let x = pos[i3];
    let py = pos[i3 + 1];
    let z = pos[i3 + 2];

    let is2DSleeveVert = false;
    let is2DLegVert = false;
    let vertRestX = 0;
    if (isPattern2D && hasRestOutDirs) {
      const raw2DOx = restOutDirs[i * 2];
      const raw2DOz = restOutDirs[i * 2 + 1];
      const raw2DLenSq = raw2DOx * raw2DOx + raw2DOz * raw2DOz;
      if (raw2DLenSq < 0.04) {
        is2DSleeveVert = true;
        vertRestX = restPositions[i3];
      } else if (raw2DLenSq < 0.55) {
        is2DLegVert = true;
        vertRestX = restPositions[i3];
      }
    }

    let bvhHasValidHit = false;
    let cLoopEnd = activeCapCount;
    if (isPattern2D && useSurf) {
      const so = i * contactStride;
      const snx = surfContacts![so + 3];
      const sny = surfContacts![so + 4];
      const snz = surfContacts![so + 5];
      if (snx * snx + sny * sny + snz * snz >= 0.25) {
        bvhHasValidHit = true;
        // Keep arm capsules active as an anti-tunneling core backstop on fast-swinging sleeves,
        // and keep leg capsules active on lower-body vertices!
        if (!is2DSleeveVert) {
          if (py > maxLegCapY || legCapCount === 0) continue;
          cLoopEnd = legCapCount;
        }
      }
    }

    const hasArticulatedMeta = isArticulatedTopology && i < regLen;
    const vRegion = hasArticulatedMeta ? vertexRegion[i] : 0;
    const vLayerOff = i < layerLen ? vertexLayerOffset[i] : 0;

    let outDirX = 0;
    let outDirZ = 1;
    let outDirComputed = false;

    for (let c = 0; c < cLoopEnd; c++) {
      if (py < capMinY[c] || py > capMaxY[c]) continue;
      const kindCode = capKindCode[c];
      if (hasArticulatedMeta && !canRegionCollideWithCapsule(vRegion, kindCode, capSideCode[c])) {
        continue;
      }
      if (isPattern2D) {
        if (kindCode === 2) {
          if (!is2DSleeveVert) continue;
          const sideC = capSideCode[c];
          if ((vertRestX > 0.02 && sideC === 2) || (vertRestX < -0.02 && sideC === 1)) {
            continue;
          }
        } else if (kindCode === 1) {
          if (is2DSleeveVert) continue;
          if (is2DLegVert) {
            const sideC = capSideCode[c];
            if ((vertRestX > 0.004 && sideC === 2) || (vertRestX < -0.004 && sideC === 1)) {
              continue;
            }
          }
        } else if (bvhHasValidHit) {
          continue;
        }
      }

      const ax = capAx[c];
      const ay = capAy[c];
      const az = capAz[c];
      const abx = capAbx[c];
      const aby = capAby[c];
      const abz = capAbz[c];
      const invAbLenSq = capInvAbLenSq[c];
      let t = 0;
      if (invAbLenSq > 0) {
        t = ((x - ax) * abx + (py - ay) * aby + (z - az) * abz) * invAbLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const qx = ax + abx * t;
      const qy = ay + aby * t;
      const qz = az + abz * t;
      const dx = x - qx;
      const dy = py - qy;
      const dz = z - qz;
      const distSq = dx * dx + dy * dy + dz * dz;
      let taperedRadius = capRadA[c] + capRadDelta[c] * t;
      // Smooth anatomical perineum taper on the bottom hemisphere of the pelvis/torso capsule
      // for bifurcated pants/underwear so the wide pelvis never blasts crotch/inner-thigh vertices
      // radially outward while keeping full hip support above the hip fork with zero discontinuity!
      if (isPattern2D && is2DLegVert && kindCode === 0 && dy < 0 && qy <= pelvisY + 0.04) {
        const dropBelowPelvis = -dy;
        const perineumTaper = Math.max(0.24, 1.0 - dropBelowPelvis * 8.5);
        taperedRadius *= perineumTaper;
      }
      if (isPattern2D && is2DSleeveVert && kindCode === 0) {
        // Keep torso capsule from pinching underarm sleeve-cap vertices across the arm axis
        // where shoulder/torso capsules overlap.
        taperedRadius *= 0.86;
      }
      // When arm BVH already provides exact surface contact, arm capsule acts strictly as an inner anti-tunneling core (no extra ballooning!)
      const armSocketTaper = kindCode === 2 && t < 0.25 ? t / 0.25 : 1.0;
      const armMuscleBoost = isPattern2D && kindCode === 2 && !bvhHasValidHit ? 0.0065 * armSocketTaper : 0;
      const capLayerOff = kindCode === 0 ? vLayerOff * 0.72 : vLayerOff;
      const minR = taperedRadius + skelClearance + armMuscleBoost + capLayerOff;
      const barrierR = minR + contactStickBand;

      if (distSq >= barrierR * barrierR) continue;
      if (strictHardPush && distSq >= minR * minR) continue;

      if (!isPattern2D && !outDirComputed) {
        outDirComputed = true;
        let skelCosYaw = cosHipsYaw;
        let skelSinYaw = sinHipsYaw;
        if (hasYawTwist && py > pelvisY + 0.08) {
          const upperBlend = Math.min(1, (py - (pelvisY + 0.08)) / 0.3);
          const yawHere = hipsYaw + yawDiff * upperBlend;
          skelCosYaw = Math.cos(yawHere);
          skelSinYaw = Math.sin(yawHere);
        }
        if (hasRestOutDirs) {
          const ox = restOutDirs[i * 2];
          const oz = restOutDirs[i * 2 + 1];
          outDirX = ox * skelCosYaw + oz * skelSinYaw;
          outDirZ = -ox * skelSinYaw + oz * skelCosYaw;
        } else {
          const restX = restPositions[i3];
          const restZ = restPositions[i3 + 2];
          const rotRestX = restX * skelCosYaw + restZ * skelSinYaw;
          const rotRestZ = -restX * skelSinYaw + restZ * skelCosYaw;
          const rotRestLen = Math.sqrt(rotRestX * rotRestX + rotRestZ * rotRestZ);
          outDirX = rotRestLen > 1e-4 ? rotRestX / rotRestLen : 0;
          outDirZ = rotRestLen > 1e-4 ? rotRestZ / rotRestLen : 1;
        }
      }

      const cDx = capSubDx[c];
      const cDy = capSubDy[c];
      const cDz = capSubDz[c];
      if (hasTouchMask) {
        vertexTouchingSkin[i] = 1;
      }

      if (distSq < minR * minR) {
        const dist = Math.sqrt(distSq > 1e-10 ? distSq : 1e-10);
        let nx = dx / dist;
        let ny = dy / dist;
        let nz = dz / dist;
        // Exact analytical frustum surface normal for tapered capsules (e.g. pelvis/hip flare below waist!):
        // A capsule whose radius narrows from A->B (capRadDelta < 0) slopes UPWARD along AB, supporting waistbands!
        const radDelta = capRadDelta[c];
        if (t > 0.02 && t < 0.98 && invAbLenSq > 0 && Math.abs(radDelta) > 0.002) {
          const slopeScale = -radDelta * invAbLenSq;
          nx += abx * slopeScale;
          ny += aby * slopeScale;
          nz += abz * slopeScale;
          const fnLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
          if (fnLen > 1e-5) {
            nx /= fnLen;
            ny /= fnLen;
            nz /= fnLen;
          }
        }

        const isLegRegion =
          vRegion === GARMENT_REGION.LEFT_LEG || vRegion === GARMENT_REGION.RIGHT_LEG;
        if (
          isPattern2D &&
          is2DLegVert &&
          kindCode === 1 &&
          hasRestOutDirs &&
          py < pelvisY - 0.04
        ) {
          const rawLOx = restOutDirs[i * 2];
          const rawLOz = restOutDirs[i * 2 + 1];
          const rawLLen = Math.sqrt(rawLOx * rawLOx + rawLOz * rawLOz);
          if (rawLLen > 0.15) {
            const invL = 1 / rawLLen;
            const lOx = rawLOx * invL;
            const lOz = rawLOz * invL;
            const legOutX = lOx * cosHipsYaw + lOz * sinHipsYaw;
            const legOutZ = -lOx * sinHipsYaw + lOz * cosHipsYaw;
            const horizLen = Math.sqrt(dx * dx + dz * dz);
            const hnx = horizLen > 1e-5 ? dx / horizLen : nx;
            const hnz = horizLen > 1e-5 ? dz / horizLen : nz;
            const legSideDot = hnx * legOutX + hnz * legOutZ;
            const sideC = capSideCode[c];
            const sameSideCap =
              sideC === 1
                ? vertRestX >= -0.01
                : sideC === 2
                  ? vertRestX <= 0.01
                  : (vertRestX >= -0.01 && qx > -0.075) || (vertRestX <= 0.01 && qx < 0.075);
            if (sameSideCap && py < pelvisY - 0.24 && legSideDot < -0.05) {
              // Lower-thigh / shin fast stride: directly restore tunneled vertex onto true side of leg capsule
              const pushR = minR + 0.0012;
              let nextX = qx + legOutX * pushR + cDx;
              const nextZ = qz + legOutZ * pushR + cDz;
              if (sideC === 1 && vertRestX > 0.004 && nextX < 0.002) nextX = 0.002;
              if (sideC === 2 && vertRestX < -0.004 && nextX > -0.002) nextX = -0.002;
              x = nextX;
              py = Math.max(0.02, py + cDy);
              z = nextZ;
              pos[i3] = x;
              pos[i3 + 1] = py;
              pos[i3 + 2] = z;
              prev[i3] = x - cDx;
              prev[i3 + 1] = py - cDy;
              prev[i3 + 2] = z - cDz;
              continue;
            } else if (sameSideCap && py >= pelvisY - 0.24 && legSideDot < -0.1) {
              // Upper-thigh / underwear / bodysuit: prevent inner-thigh, front-thigh, or back-thigh
              // vertices from flipping across the thigh diameter during XL girth morphs & walks
              if (legSideDot < -0.35) {
                const pushR = minR + 0.0012;
                let nextX = qx + legOutX * pushR + cDx;
                const nextZ = qz + legOutZ * pushR + cDz;
                if (sideC === 1 && vertRestX > 0.004 && nextX < 0.002) nextX = 0.002;
                if (sideC === 2 && vertRestX < -0.004 && nextX > -0.002) nextX = -0.002;
                x = nextX;
                py = Math.max(0.02, py + cDy);
                z = nextZ;
                pos[i3] = x;
                pos[i3 + 1] = py;
                pos[i3 + 2] = z;
                prev[i3] = x - cDx;
                prev[i3 + 1] = py - cDy;
                prev[i3 + 2] = z - cDz;
                continue;
              }
              nx = nx * 0.25 + legOutX * 0.75;
              nz = nz * 0.25 + legOutZ * 0.75;
              ny *= 0.25;
              const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
              if (nLen > 1e-5) {
                nx /= nLen;
                ny /= nLen;
                nz /= nLen;
              }
            }
          }
        }
        const sideDot = nx * outDirX + nz * outDirZ;
        if (!isPattern2D && kindCode !== 2 && !isLegRegion && sideDot < 0.16) {
          if (strictHardPush || sideDot < -0.02) {
            const pushR = minR + 0.0012;
            x = qx + outDirX * pushR;
            z = qz + outDirZ * pushR;
            pos[i3] = x;
            pos[i3 + 2] = z;
            prev[i3] = x - cDx;
            prev[i3 + 1] = py - cDy;
            prev[i3 + 2] = z - cDz;
            continue;
          }
          nx = nx * 0.18 + outDirX * 0.82;
          ny *= 0.18;
          nz = nz * 0.18 + outDirZ * 0.82;
          const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
          if (nLen > 1e-5) {
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;
          }
        }

        const pen = minR - dist;
        x += nx * pen + cDx;
        py = Math.max(0.02, py + ny * pen * (isPattern2D ? 1.0 : 0.42) + cDy);
        z += nz * pen + cDz;
        pos[i3] = x;
        pos[i3 + 1] = py;
        pos[i3 + 2] = z;

        const relVx = x - prev[i3] - cDx;
        const relVy = py - prev[i3 + 1] - cDy;
        const relVz = z - prev[i3 + 2] - cDz;
        const gripBoost = i < gripLen ? vertexContactGrip[i] : 1.0;
        const capHoopP = hasHoopPress ? vertexHoopPressure[i] : 0;
        const capHoopLoad = capHoopP > 1e-5 ? capHoopP * 1.4 + 0.0035 : 0;
        const penLoad = isPattern2D
          ? pen + capHoopLoad
          : pen + staticStickThreshold * 1.15;
        const cRes = computeSmoothCoulombFriction(
          relVx,
          relVy,
          relVz,
          nx,
          ny,
          nz,
          penLoad,
          Math.min(2.5, effectiveFriction * gripBoost),
          frictionEps,
          coulombScratch
        );
        prev[i3] = x - (cDx + cRes.rvx);
        prev[i3 + 1] = py - (cDy + cRes.rvy);
        prev[i3 + 2] = z - (cDz + cRes.rvz);
      } else if (!isPattern2D) {
        x += cDx;
        py = Math.max(0.02, py + cDy);
        z += cDz;
        pos[i3] = x;
        pos[i3 + 1] = py;
        pos[i3 + 2] = z;
        const relVx = x - prev[i3] - cDx;
        const relVy = py - prev[i3 + 1] - cDy;
        const relVz = z - prev[i3 + 2] - cDz;
        const stickBlend = relVx * relVx + relVy * relVy + relVz * relVz < staticStickSq ? 0.0 : 0.28;
        prev[i3] = x - (cDx + relVx * stickBlend);
        prev[i3 + 1] = py - (cDy + relVy * stickBlend);
        prev[i3 + 2] = z - (cDz + relVz * stickBlend);
      }
    }
  }
}


