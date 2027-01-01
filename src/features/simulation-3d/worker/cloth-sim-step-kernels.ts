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
  touchMask: Uint8Array,
  spLambda?: Float32Array,
  reverseSweep = false,
  skipStretch = false
): void {
  const useAccumulatedXpbd = spLambda !== undefined && spLambda.length >= nTotalSprings;

  if (!isFirstIter) {
    if (skipStretch) return;
    // True Macklin (2016) Symmetric Gauss-Seidel XPBD inner loop with accumulated Lagrange multipliers
    // Alternating forward/backward sweeps + under-relaxation prevent closed-loop seam strain pile-up!
    const cStart = reverseSweep ? nStretchSprings - 1 : 0;
    const cEnd = reverseSweep ? -1 : nStretchSprings;
    const cStep = reverseSweep ? -1 : 1;
    for (let c = cStart; c !== cEnd; c += cStep) {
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
      const C = dist - spRest[c];
      const alphaTilde = spComp[c] * invSubDtSq;
      const denom = wSum + alphaTilde;
      if (denom <= 1e-14) continue;

      // Stiffness-invariant SOR relaxation: guarantees exact physical stretch ordering and zero knit overshoot
      const relax = 0.70;
      let dLambda: number;
      if (useAccumulatedXpbd) {
        const prevL = spLambda[c];
        dLambda = ((-C - alphaTilde * prevL) / denom) * relax;
        spLambda[c] = prevL + dLambda;
      } else {
        dLambda = (-C / denom) * relax;
      }
      const scale = -dLambda / dist;
      const cx = dx * scale;
      const cy = dy * scale;
      const cz = dz * scale;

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

  // First iteration: Pass 1 = stretch/shear/seam springs with true XPBD + Rayleigh damping on structural edges
  // Alternate sweep direction across substeps to prevent unidirectional rotational drift around closed waistbands
  const fStart = reverseSweep ? nStretchSprings - 1 : 0;
  const fEnd = reverseSweep ? -1 : nStretchSprings;
  const fStep = reverseSweep ? -1 : 1;
  for (let c = fStart; !skipStretch && c !== fEnd; c += fStep) {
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
      rayleigh = (relVx * nx + relVy * ny + relVz * nz) * 0.05;
    }

    const C = dist - spRest[c];
    const alphaTilde = spComp[c] * invSubDtSq;
    const denom = wSum + alphaTilde;
    if (denom <= 1e-14) continue;

    const relax = 0.70;
    let dLambda: number;
    if (useAccumulatedXpbd) {
      const prevL = spLambda[c];
      dLambda = ((-C - rayleigh - alphaTilde * prevL) / denom) * relax;
      spLambda[c] = prevL + dLambda;
    } else {
      dLambda = ((-C - rayleigh) / denom) * relax;
    }

    const push = -dLambda;
    const cx = nx * push;
    const cy = ny * push;
    const cz = nz * push;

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

  // First iteration: Pass 2 = distance-2 bending guard springs (true XPBD compliance)
  for (let c = nStretchSprings; c < nTotalSprings; c++) {
    const idxA = spA[c];
    const idxB = spB[c];
    const wa = invM[idxA];
    const wb = invM[idxB];
    const wSum = wa + wb;
    if (wSum <= 0) continue;

    const bendSkinDamp =
      hasTouchMask && (touchMask[idxA] === 1 || touchMask[idxB] === 1) ? 0.55 : 1.0;

    const a3 = idxA * 3;
    const b3 = idxB * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 1e-12) continue;

    const dist = Math.sqrt(distSq);
    const C = dist - spRest[c];
    const alphaTilde = spComp[c] * invSubDtSq;
    const denom = wSum + alphaTilde;
    if (denom <= 1e-14) continue;

    let dLambda: number;
    if (useAccumulatedXpbd) {
      const prevL = spLambda[c];
      dLambda = ((-C - alphaTilde * prevL) / denom) * bendSkinDamp;
      spLambda[c] = prevL + dLambda;
    } else {
      dLambda = (-C / denom) * bendSkinDamp;
    }
    const scale = -dLambda / dist;
    const cx = dx * scale;
    const cy = dy * scale;
    const cz = dz * scale;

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
  invSubDtSq: number,
  reverseSweep = false
): void {
  const baseSewComp = (solveExplodedSewing ? 0.000014 : 0.00000004) * invSubDtSq;
  const kStart = reverseSweep ? nSew - 1 : 0;
  const kEnd = reverseSweep ? -1 : nSew;
  const kStep = reverseSweep ? -1 : 1;
  for (let k = kStart; k !== kEnd; k += kStep) {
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
    const rev = (hp & 1) === 1;
    const jStart = rev ? stCount - 1 : 0;
    const jEnd = rev ? -1 : stCount;
    const jStep = rev ? -1 : 1;
    for (let j = jStart; j !== jEnd; j += jStep) {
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
 * Exact Momentum-Conserving SI Discrete-Shell Dihedral Bending XPBD Pass (Bridson/Grinspun).
 *
 * Uses exact dihedral hinge gradients ∇_{x_k} φ (∑ ∇φ = 0 and ∑ x_k × ∇φ = 0 identically),
 * physical SI compliance α = h_e / (B(θ) * l_e) [rad²/(N·m)], true inverse masses w_k = 1/m_k [kg⁻¹],
 * accumulated Lagrange multipliers `dLambda`, post-buckling stiffness softening beyond `buckleThresholdRad`,
 * and viscoplastic rest-angle crease memory when `dCreaseMemory` is provided.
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
  dGain?: Float32Array,
  dLambda?: Float32Array,
  dCreaseMemory?: Float32Array,
  subDt = 1 / 360,
  reverseSweep = false,
  dHysteresis?: Float32Array,
  dHystShift?: Float32Array,
  dWetPlasticization?: Float32Array,
  vertexWetness?: Float32Array,
  ambientWetness = 0
): void {
  const useAccumulated = dLambda !== undefined && dLambda.length >= nDih;
  const hasCrease = dCreaseMemory !== undefined && dCreaseMemory.length >= nDih;
  const hasHysteresis =
    dHysteresis !== undefined &&
    dHystShift !== undefined &&
    dHysteresis.length >= nDih &&
    dHystShift.length >= nDih;
  const hasWetPlas =
    dWetPlasticization !== undefined &&
    dWetPlasticization.length >= nDih &&
    (ambientWetness > 1e-4 || (vertexWetness !== undefined && vertexWetness.length > 0));
  const safeBuckleStiff = Math.max(0.05, Math.min(1.0, effBucklingStiffness));
  const buckleInvSpan = 1.0 / safeBuckleStiff - 1.0;
  // C^2 quintic elastica transition half-width around buckleThresholdRad
  const buckleHalfBand = Math.max(0.02, 0.25 * Math.max(0.08, buckleThresholdRad));
  const buckleLow = Math.max(0, buckleThresholdRad - buckleHalfBand);
  const invBuckleBand = 1.0 / (2.0 * buckleHalfBand);
  const maxVertDisp = 0.012;
  const negMaxVertDisp = -maxVertDisp;

  const kStart = reverseSweep ? nDih - 1 : 0;
  const kEnd = reverseSweep ? -1 : nDih;
  const kStep = reverseSweep ? -1 : 1;
  for (let k = kStart; k !== kEnd; k += kStep) {
    const p1 = dP1[k];
    const p2 = dP2[k];
    const p3 = dP3[k];
    const p4 = dP4[k];
    const w1 = invM[p1];
    const w2 = invM[p2];
    const w3 = invM[p3];
    const w4 = invM[p4];
    if (w1 <= 0 && w2 <= 0 && w3 <= 0 && w4 <= 0) continue;

    const i1 = p1 * 3;
    const i2 = p2 * 3;
    const i3 = p3 * 3;
    const i4 = p4 * 3;

    const ex = pos[i2] - pos[i1];
    const ey = pos[i2 + 1] - pos[i1 + 1];
    const ez = pos[i2 + 2] - pos[i1 + 2];
    const eLenSq = ex * ex + ey * ey + ez * ez;
    if (eLenSq < 1e-10) continue;

    // Triangle 1: (p1, p2, p3), raw normal n1 = (p3 - p1) x e
    const a1x = pos[i3] - pos[i1];
    const a1y = pos[i3 + 1] - pos[i1 + 1];
    const a1z = pos[i3 + 2] - pos[i1 + 2];
    let n1x = a1y * ez - a1z * ey;
    let n1y = a1z * ex - a1x * ez;
    let n1z = a1x * ey - a1y * ex;
    const n1LenSq = n1x * n1x + n1y * n1y + n1z * n1z;
    if (n1LenSq < 1e-14) continue;

    // Triangle 2: (p1, p2, p4), raw normal n2 = e x (p4 - p1)
    const a2x = pos[i4] - pos[i1];
    const a2y = pos[i4 + 1] - pos[i1 + 1];
    const a2z = pos[i4 + 2] - pos[i1 + 2];
    let n2x = ey * a2z - ez * a2y;
    let n2y = ez * a2x - ex * a2z;
    let n2z = ex * a2y - ey * a2x;
    const n2LenSq = n2x * n2x + n2y * n2y + n2z * n2z;
    if (n2LenSq < 1e-14) continue;

    const n1Len = Math.sqrt(n1LenSq);
    const n2Len = Math.sqrt(n2LenSq);
    const invN1 = 1 / n1Len;
    const invN2 = 1 / n2Len;
    n1x *= invN1;
    n1y *= invN1;
    n1z *= invN1;
    n2x *= invN2;
    n2y *= invN2;
    n2z *= invN2;

    let dot = n1x * n2x + n1y * n2y + n1z * n2z;
    if (dot < -1) dot = -1;
    else if (dot > 1) dot = 1;
    const restAngle = dRest[k];
    if (dot > 0.999998 && restAngle > -1e-4 && restAngle < 1e-4) continue;

    const eLen = Math.sqrt(eLenSq);
    const cx = n1y * n2z - n1z * n2y;
    const cy = n1z * n2x - n1x * n2z;
    const cz = n1x * n2y - n1y * n2x;
    const sinTerm = (cx * ex + cy * ey + cz * ez) / eLen;
    const phi = Math.atan2(sinTerm, dot);
    const err = phi - restAngle;
    const absErr = err < 0 ? -err : err;
    if (absErr < 1e-4) continue;

    // Coupled hinge moisture state w_h in [0, 1] for fiber plasticization & damp crease relaxation
    let hingeWet = ambientWetness;
    if (hasWetPlas && vertexWetness !== undefined) {
      const vw1 = p1 < vertexWetness.length ? vertexWetness[p1] : 0;
      const vw2 = p2 < vertexWetness.length ? vertexWetness[p2] : 0;
      const localWet = 0.5 * (vw1 + vw2);
      if (localWet > hingeWet) hingeWet = localWet;
    }

    // Viscoplastic crease memory: high-memory weaves (linen, taffeta) retain partial fold beyond buckling threshold
    if (hasCrease && absErr > buckleThresholdRad) {
      const mem = dCreaseMemory[k];
      if (mem > 0.04) {
        const wetSetBoost = hingeWet > 0.05 ? 1 + 0.35 * hingeWet : 1;
        const plasticRate = Math.min(0.08, mem * 0.45 * wetSetBoost * subDt);
        const deltaRest = (err - Math.sign(err) * buckleThresholdRad) * plasticRate;
        const clampedRest = Math.max(-2.6, Math.min(2.6, restAngle + deltaRest));
        dRest[k] = clampedRest;
      }
    } else if (hasCrease && hingeWet > 0.15 && (restAngle > 1e-3 || restAngle < -1e-3)) {
      // Hygro-plastic crease relaxation when damp fabric hangs freely (gentle steam/moisture uncreasing)
      const relaxRate = Math.min(0.02, 0.08 * hingeWet * subDt);
      dRest[k] = restAngle * (1 - relaxRate);
    }

    // Kawabata KES-FB2 Prandtl-Ishlinskii inter-yarn frictional bending hysteresis:
    // Rate-independent kinematic slip operator generating exact 2HB hysteresis loops while
    // strictly conserving linear & angular momentum (acts purely along ∇_{x_k} φ).
    let effectiveErr = err;
    if (hasHysteresis) {
      const hystRatio = dHysteresis[k];
      if (hystRatio > 1e-3) {
        const yieldRad = 0.14 * hystRatio;
        let slipShift = dHystShift[k];
        let diff = err - slipShift;
        if (diff > yieldRad) {
          slipShift = err - yieldRad;
          dHystShift[k] = slipShift;
          diff = yieldRad;
        } else if (diff < -yieldRad) {
          slipShift = err + yieldRad;
          dHystShift[k] = slipShift;
          diff = -yieldRad;
        }
        // Friction resists curvature reversal: adds bounded frictional moment proportional to diff
        effectiveErr = err + 0.65 * hystRatio * diff;
      }
    }

    // Exact Bridson/Grinspun discrete-shell hinge gradients ∇_{x_k} φ [rad/m]
    // h1 = ||n1_raw|| / |e|, h2 = ||n2_raw|| / |e|
    const invH1 = eLen / Math.max(1e-7, n1Len);
    const invH2 = eLen / Math.max(1e-7, n2Len);
    const g3x = n1x * invH1;
    const g3y = n1y * invH1;
    const g3z = n1z * invH1;
    const g4x = n2x * invH2;
    const g4y = n2y * invH2;
    const g4z = n2z * invH2;

    const invELenSq = 1 / eLenSq;
    const c13 = (a1x * ex + a1y * ey + a1z * ez) * invELenSq;
    const c23 = 1.0 - c13;
    const c14 = (a2x * ex + a2y * ey + a2z * ez) * invELenSq;
    const c24 = 1.0 - c14;

    const g1x = -(c23 * g3x + c24 * g4x);
    const g1y = -(c23 * g3y + c24 * g4y);
    const g1z = -(c23 * g3z + c24 * g4z);
    const g2x = -(c13 * g3x + c14 * g4x);
    const g2y = -(c13 * g3y + c14 * g4y);
    const g2z = -(c13 * g3z + c14 * g4z);

    // Weighted inverse-mass gradient sum ∑ w_k ||∇_{x_k} φ||² [rad²/(kg·m²)]
    const gradMassSum =
      w1 * (g1x * g1x + g1y * g1y + g1z * g1z) +
      w2 * (g2x * g2x + g2y * g2y + g2z * g2z) +
      w3 * (g3x * g3x + g3y * g3y + g3z * g3z) +
      w4 * (g4x * g4x + g4y * g4y + g4z * g4z);

    // Physical post-buckling compliance softening via C^2 quintic elastica transition
    const skinSoften =
      hasTouchMask && (touchMask[p3] === 1 || touchMask[p4] === 1) ? 1.45 : 1.0;
    let buckleSoften = 1.0;
    if (absErr > buckleLow && buckleInvSpan > 1e-5) {
      let u = (absErr - buckleLow) * invBuckleBand;
      if (u >= 1.0) {
        buckleSoften = 1.0 + buckleInvSpan;
      } else {
        const s = u * u * u * (10 + u * (-15 + 6 * u));
        buckleSoften = 1.0 + buckleInvSpan * s;
      }
    }

    // Hygro-mechanical fiber bending plasticization: B_eff(w) = B * (1 - alpha_B * w)
    let wetSoften = 1.0;
    if (hasWetPlas && hingeWet > 1e-4) {
      const alphaB = dWetPlasticization[k];
      if (alphaB > 1e-4) {
        const rigidityFactor = Math.max(0.25, 1.0 - alphaB * hingeWet);
        wetSoften = 1.0 / rigidityFactor;
      }
    }

    const alphaTilde = dComp[k] * buckleSoften * wetSoften * skinSoften * invSubDtSq;
    const denom = gradMassSum + alphaTilde;
    if (denom <= 1e-14) continue;

    // Preserve unused params compatibility while computing exact SI XPBD Δλ
    void baseWarpBendGain;
    void baseWeftBendGain;
    void dWarp;
    void dGain;

    let dL: number;
    if (useAccumulated) {
      const prevL = dLambda[k];
      dL = (-effectiveErr - alphaTilde * prevL) / denom;
      dLambda[k] = prevL + dL;
    } else {
      dL = -effectiveErr / denom;
    }

    // Clamp only extreme single-step hinge displacements (inline, zero closure allocation)
    if (w1 > 0) {
      const s1 = w1 * dL;
      const dx1 = g1x * s1;
      const dy1 = g1y * s1;
      const dz1 = g1z * s1;
      pos[i1] += dx1 > maxVertDisp ? maxVertDisp : dx1 < negMaxVertDisp ? negMaxVertDisp : dx1;
      pos[i1 + 1] += dy1 > maxVertDisp ? maxVertDisp : dy1 < negMaxVertDisp ? negMaxVertDisp : dy1;
      pos[i1 + 2] += dz1 > maxVertDisp ? maxVertDisp : dz1 < negMaxVertDisp ? negMaxVertDisp : dz1;
    }
    if (w2 > 0) {
      const s2 = w2 * dL;
      const dx2 = g2x * s2;
      const dy2 = g2y * s2;
      const dz2 = g2z * s2;
      pos[i2] += dx2 > maxVertDisp ? maxVertDisp : dx2 < negMaxVertDisp ? negMaxVertDisp : dx2;
      pos[i2 + 1] += dy2 > maxVertDisp ? maxVertDisp : dy2 < negMaxVertDisp ? negMaxVertDisp : dy2;
      pos[i2 + 2] += dz2 > maxVertDisp ? maxVertDisp : dz2 < negMaxVertDisp ? negMaxVertDisp : dz2;
    }
    if (w3 > 0) {
      const s3 = w3 * dL;
      const dx3 = g3x * s3;
      const dy3 = g3y * s3;
      const dz3 = g3z * s3;
      pos[i3] += dx3 > maxVertDisp ? maxVertDisp : dx3 < negMaxVertDisp ? negMaxVertDisp : dx3;
      pos[i3 + 1] += dy3 > maxVertDisp ? maxVertDisp : dy3 < negMaxVertDisp ? negMaxVertDisp : dy3;
      pos[i3 + 2] += dz3 > maxVertDisp ? maxVertDisp : dz3 < negMaxVertDisp ? negMaxVertDisp : dz3;
    }
    if (w4 > 0) {
      const s4 = w4 * dL;
      const dx4 = g4x * s4;
      const dy4 = g4y * s4;
      const dz4 = g4z * s4;
      pos[i4] += dx4 > maxVertDisp ? maxVertDisp : dx4 < negMaxVertDisp ? negMaxVertDisp : dx4;
      pos[i4 + 1] += dy4 > maxVertDisp ? maxVertDisp : dy4 < negMaxVertDisp ? negMaxVertDisp : dy4;
      pos[i4 + 2] += dz4 > maxVertDisp ? maxVertDisp : dz4 < negMaxVertDisp ? negMaxVertDisp : dz4;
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
  capSideCode: Uint8Array,
  bilateralLegSide?: Int8Array | null,
  hasBvh = false
): void {
  const vRegLen = vertexRegion.length;
  const hasBilateralLegSide =
    bilateralLegSide !== undefined && bilateralLegSide !== null && bilateralLegSide.length > 0;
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
    const edgeLegSide =
      hasBilateralLegSide && idxA < bilateralLegSide.length && idxB < bilateralLegSide.length
        ? bilateralLegSide[idxA] !== 0 && bilateralLegSide[idxA] === bilateralLegSide[idxB]
          ? bilateralLegSide[idxA]
          : 0
        : 0;

    for (let c = 0; c < activeCapCount; c++) {
      const capKind = capKindCode[c];
      if (isSleeveEdge ? capKind !== 2 : capKind !== 1) continue;
      if (edgeRegion >= 0 && !canRegionCollideWithCapsule(edgeRegion, capKind, capSideCode[c])) {
        continue;
      }
      if (capKind === 1) {
        const sideC = capSideCode[c];
        if (
          edgeLegSide !== 0 &&
          ((edgeLegSide === 1 && sideC === 2) || (edgeLegSide === -1 && sideC === 1))
        ) {
          continue;
        }
        if (
          is2DLegEdge &&
          ((edgeRestMx > 0.006 && sideC === 2) || (edgeRestMx < -0.006 && sideC === 1))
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
      const rawCapR = capRadA[c] + capRadDelta[c] * t;
      // When exact GLB BVH is active on 2D leg tubes (stockings/leggings/trousers), circular leg capsules
      // act strictly as an inner anti-tunneling bone core (0.82x) so they NEVER push medial/lateral side seams
      // off an elliptical thigh/calf/ankle skin contour!
      const effectiveCapR =
        hasBvh && isPattern2DTopology && is2DLegEdge && capKind === 1 ? rawCapR * 0.82 : rawCapR;
      const minR = effectiveCapR + edgeClearance;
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
  nVerts: number,
  touchMask?: Uint8Array
): void {
  const skinStopSq = 0.00022 * 0.00022;
  const skinRampHi = 0.00095;
  const skinRampHiSq = skinRampHi * skinRampHi;
  const skinRampLo = 0.00022;
  const invSkinSpan = 1 / (skinRampHi - skinRampLo);
  // Unsupported mid-air cloth must NEVER have gravity's per-substep acceleration (g*dt² ≈ 7.6e-5 m) zeroed!
  const airStopSq = 0.00003 * 0.00003;
  const hasMask = touchMask !== undefined && touchMask.length >= nVerts;
  for (let i = 0; i < nVerts; i++) {
    if (invM[i] <= 0) continue;
    const i3 = i * 3;
    const dvx = pos[i3] - prev[i3];
    const dvy = pos[i3 + 1] - prev[i3 + 1];
    const dvz = pos[i3 + 2] - prev[i3 + 2];
    const speedSq = dvx * dvx + dvy * dvy + dvz * dvz;
    const onSkin = !hasMask || touchMask[i] === 1;
    if (onSkin) {
      if (speedSq <= skinStopSq) {
        prev[i3] = pos[i3];
        prev[i3 + 1] = pos[i3 + 1];
        prev[i3 + 2] = pos[i3 + 2];
      } else if (speedSq < skinRampHiSq) {
        const spd = Math.sqrt(speedSq);
        const t = (spd - skinRampLo) * invSkinSpan;
        const retain = t * t;
        prev[i3] = pos[i3] - dvx * retain;
        prev[i3 + 1] = pos[i3 + 1] - dvy * retain;
        prev[i3 + 2] = pos[i3 + 2] - dvz * retain;
      }
    } else if (speedSq <= airStopSq && dvy >= -0.00002) {
      prev[i3] = pos[i3];
      prev[i3 + 1] = pos[i3 + 1];
      prev[i3 + 2] = pos[i3 + 2];
    }
  }
}

/**
 * SI-Unit Per-Triangle Aerodynamics & Internal Pneumatic Pressure Force Integrator.
 *
 * Computes exact physical nodal forces [N] summed onto `outForcesXYZ`:
 * 1. Aerodynamics (relative airflow, air density ρ = 1.225 kg/m³, triangle area A_t):
 *      v_rel = v_wind(x_c, t) - v_tri
 *      F_aero = 0.5 * ρ * A_t * ||v_rel|| * [ C_D * (v_rel · n̂) n̂ + C_L * (v_rel - (v_rel · n̂) n̂) ]
 *    Guarantees F_aero === 0 when cloth moves at ambient wind velocity (v_rel === 0).
 * 2. Internal Pneumatic Pressure (pressure differential p [Pa] integrated over triangle area A_t):
 *      F_p = p_tri * A_t * n̂   [N]  (distributed 1/3 per vertex, NO arbitrary Y-attenuation).
 */
export function accumulateTriangleAeroAndPressureForces(
  pos: Float32Array,
  prev: Float32Array,
  indices: Uint32Array,
  nVerts: number,
  subDt: number,
  outForcesXYZ: Float32Array,
  windActive: boolean,
  windModeCode: number,
  windX: number,
  windY: number,
  windZ: number,
  windMag: number,
  windTurb: number,
  simTimeSec: number,
  spAirDrag: number,
  airPorosity: number,
  vertexAirPorosity: Float32Array,
  globalPressurePa: number,
  vertexLayerPressurePa: Float32Array,
  vertexLocalPressureKpa: Float32Array,
  rhoAirKgM3 = 1.225
): void {
  outForcesXYZ.fill(0, 0, nVerts * 3);
  const triCount = Math.floor(indices.length / 3);
  if (triCount === 0) return;

  const invSubDt = 1 / (subDt > 1e-6 ? subDt : 1e-6);
  const hasVertPorosity = vertexAirPorosity.length >= nVerts;
  const hasLayerPa = vertexLayerPressurePa.length >= nVerts;
  const hasLocalPuff = vertexLocalPressureKpa.length >= nVerts;
  const hasAero = windActive || spAirDrag > 1e-4;
  const hasGlobalP = Math.abs(globalPressurePa) > 1e-3;

  const halfRho = 0.5 * rhoAirKgM3;
  const dragScale = Math.max(0, spAirDrag);

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const i0 = indices[t3];
    const i1 = indices[t3 + 1];
    const i2 = indices[t3 + 2];
    const a3 = i0 * 3;
    const b3 = i1 * 3;
    const c3 = i2 * 3;

    const x0 = pos[a3];
    const y0 = pos[a3 + 1];
    const z0 = pos[a3 + 2];
    const e1x = pos[b3] - x0;
    const e1y = pos[b3 + 1] - y0;
    const e1z = pos[b3 + 2] - z0;
    const e2x = pos[c3] - x0;
    const e2y = pos[c3 + 1] - y0;
    const e2z = pos[c3 + 2] - z0;

    // Unnormalized face normal (magnitude = 2 * area)
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    const normLen = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (normLen < 1e-10) continue;

    const area = 0.5 * normLen;
    const invN = 1 / normLen;
    const nx = cx * invN;
    const ny = cy * invN;
    const nz = cz * invN;

    let fx = 0;
    let fy = 0;
    let fz = 0;

    if (hasAero && dragScale > 1e-5) {
      // Triangle centroid velocity v_tri = (x_c - prev_c) / subDt
      const vtx = ((x0 - prev[a3]) + (pos[b3] - prev[b3]) + (pos[c3] - prev[c3])) * (invSubDt / 3);
      const vty = ((y0 - prev[a3 + 1]) + (pos[b3 + 1] - prev[b3 + 1]) + (pos[c3 + 1] - prev[c3 + 1])) * (invSubDt / 3);
      const vtz = ((z0 - prev[a3 + 2]) + (pos[b3 + 2] - prev[b3 + 2]) + (pos[c3 + 2] - prev[c3 + 2])) * (invSubDt / 3);

      let lx = 0;
      let ly = 0;
      let lz = 0;
      if (windActive) {
        lx = windX;
        ly = windY;
        lz = windZ;
        const mcx = (x0 + pos[b3] + pos[c3]) * (1 / 3);
        const mcy = (y0 + pos[b3 + 1] + pos[c3 + 1]) * (1 / 3);
        const mcz = (z0 + pos[b3 + 2] + pos[c3 + 2]) * (1 / 3);
        if (windModeCode === 1) {
          const rXZ = Math.max(0.06, Math.sqrt(mcx * mcx + mcz * mcz));
          const invR = 1 / rXZ;
          lx = -mcz * invR * windMag * 1.1 + mcx * invR * windMag * 0.2;
          lz = mcx * invR * windMag * 1.1 + mcz * invR * windMag * 0.2;
          ly = windMag * (0.35 + Math.sin(simTimeSec * 2.6 + mcy * 4.5) * 0.15);
        } else if (windModeCode === 2) {
          const rXZ = Math.max(0.04, Math.sqrt(mcx * mcx + mcz * mcz));
          const invR = 1 / rXZ;
          lx = windX * 0.35 + mcx * invR * windMag * 0.28;
          lz = windZ * 0.35 + mcz * invR * windMag * 0.28;
          ly = windMag * 0.88 > windY ? windMag * 0.88 : windY;
        }
        if (windTurb > 0.02) {
          // Divergence-free spatial-temporal curl turbulence perturbation
          const curlAmp = windTurb * windMag * 0.32;
          lx += Math.sin(simTimeSec * 3.7 + mcy * 5.2 + mcz * 4.1) * curlAmp;
          ly += Math.cos(simTimeSec * 3.1 + mcx * 4.8 + mcz * 3.6) * curlAmp * 0.45;
          lz += Math.cos(simTimeSec * 4.1 + mcy * 4.9 + mcx * 4.3) * curlAmp;
        }
      }

      // True relative airflow v_rel = v_wind - v_cloth [m/s]
      const rvx = lx - vtx;
      const rvy = ly - vty;
      const rvz = lz - vtz;
      const rvSq = rvx * rvx + rvy * rvy + rvz * rvz;
      if (rvSq > 1e-8) {
        const rvMag = Math.sqrt(rvSq);
        const rvDotN = rvx * nx + rvy * ny + rvz * nz;
        const por = hasVertPorosity
          ? (vertexAirPorosity[i0] + vertexAirPorosity[i1] + vertexAirPorosity[i2]) * (1 / 3)
          : airPorosity;
        // Normal pressure drag C_D reduced by ASTM D737 air permeability & 3D draped wake shielding; tangential skin friction C_L
        const cD = 0.072 * (1.0 - por * 0.62) * dragScale;
        const cL = 0.012 * dragScale;
        const qArea = halfRho * area;
        const absRvDotN = rvDotN < 0 ? -rvDotN : rvDotN;
        const normalF = qArea * cD * absRvDotN * rvDotN;
        const tangF = qArea * cL * rvMag;
        fx += tangF * (rvx - rvDotN * nx) + normalF * nx;
        fy += tangF * (rvy - rvDotN * ny) + normalF * ny;
        fz += tangF * (rvz - rvDotN * nz) + normalF * nz;
      }
    }

    // True SI triangle-integrated internal pressure force F_p = p * A_t * n̂ [N]
    const layerP = hasLayerPa ? vertexLayerPressurePa[i0] : 0;
    const localP = hasLocalPuff
      ? ((vertexLocalPressureKpa[i0] + vertexLocalPressureKpa[i1] + vertexLocalPressureKpa[i2]) *
          (1000 / 3))
      : 0;
    const triPressurePa = (layerP !== 0 ? layerP : hasGlobalP ? globalPressurePa : 0) + localP;
    if (triPressurePa > 1e-3 || triPressurePa < -1e-3) {
      const pForce = triPressurePa * area;
      fx += nx * pForce;
      fy += ny * pForce;
      fz += nz * pForce;
    }

    if (fx !== 0 || fy !== 0 || fz !== 0) {
      const thirdX = fx * (1 / 3);
      const thirdY = fy * (1 / 3);
      const thirdZ = fz * (1 / 3);
      outForcesXYZ[a3] += thirdX;
      outForcesXYZ[a3 + 1] += thirdY;
      outForcesXYZ[a3 + 2] += thirdZ;
      outForcesXYZ[b3] += thirdX;
      outForcesXYZ[b3 + 1] += thirdY;
      outForcesXYZ[b3 + 2] += thirdZ;
      outForcesXYZ[c3] += thirdX;
      outForcesXYZ[c3 + 1] += thirdY;
      outForcesXYZ[c3 + 2] += thirdZ;
    }
  }
}

/**
 * Pure TurboFan-compiled SI Verlet integration + NeDO adaptive warm-start + universal gravity +
 * SI nodal aerodynamic/pressure force acceleration (a_i = F_i / m_i) + twirl / zero-G / underwater.
 *
 * Enforces:
 * - Universal gravity g_y (NEVER scaled by GSM or wetness!).
 * - Wetness water mass already integrated into `invM[i] = 1 / (m_dry + m_water)`.
 * - Triangle-integrated SI forces `extForcesXYZ` [N] converted to acceleration via `invM[i]`.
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
  omegaSq: number,
  extForcesXYZ?: Float32Array | null
): void {
  const invSubDt = 1 / (subDt > 1e-6 ? subDt : 1e-6);
  const hasExtForces = extForcesXYZ !== undefined && extForcesXYZ !== null && extForcesXYZ.length >= nVerts * 3;
  // Silence unused legacy signature params when SI triangle forces are supplied
  void norm;
  void vertexPressure;
  void vertexLayerPressureAccel;
  void vertexAirPorosity;
  void vertexAeroDragMult;
  void vertexGsmFactor;
  void airNormalDrag;
  void globalPressureAccel;
  void windActive;
  void windModeCode;
  void windX;
  void windY;
  void windZ;
  void windMag;
  void windSpeedMps;
  void windTurb;
  void airPorosity;
  void defaultAirDragMult;
  void spAirDrag;
  void gsmFactor;

  const isSimpleEnv = !isZeroG && !isUnderwater && omegaSq <= 1e-4;
  // Max realistic cloth acceleration cap for transient aerodynamic/pressure impulses (prevents NaN on slivers)
  const maxExtAccel = 180.0;

  for (let i = 0; i < nVerts; i++) {
    const wi = invM[i];
    if (wi <= 0) continue;
    const i3 = i * 3;
    const x = pos[i3];
    const y = pos[i3 + 1];
    const z = pos[i3 + 2];

    let wet = vertexWetness[i];
    if (rainWet > wet) wet = rainWet;
    if (wet > 1) wet = 1;

    const isTouching = hasTouchMask && touchMask[i] === 1;
    const baseDamp =
      wet > 0.05
        ? Math.max(0.86, 1 - (1 - damping) * (1 + wet * 0.35))
        : damping;
    const localDamp = isTouching ? baseDamp * 0.62 : baseDamp;

    const rawStepY = y - prev[i3 + 1];
    const curVelY = rawStepY * invSubDt;
    let vx = (x - prev[i3]) * localDamp;
    let vy = rawStepY * localDamp;
    let vz = (z - prev[i3 + 2]) * localDamp;

    // Velocity safety clamp (<= 18 m/s equivalent at 60Hz/6 substeps -> 0.05 m/substep)
    const vSq = vx * vx + vy * vy + vz * vz;
    if (vSq > 0.0025) {
      const s = 0.05 / Math.sqrt(vSq);
      vx *= s;
      vy *= s;
      vz *= s;
    }

    prev[i3] = x;
    prev[i3 + 1] = y;
    prev[i3 + 2] = z;

    // Universal gravitational acceleration (strictly independent of fabric GSM and wetness!)
    let gravDispY: number;
    if (useAdaptiveInit && isTouching) {
      const prevVy = prevVelYArr[i];
      if (!hasPrevVelY || Math.abs(gravityY) < 1e-4) {
        gravDispY = gravityY * subDtSq;
      } else {
        const aExt = (curVelY - prevVy) * invSubDt;
        const ratio = aExt / gravityY;
        const clamped = ratio > 1 ? 1 : ratio < 0 ? 0 : ratio;
        gravDispY = clamped * gravityY * subDtSq;
      }
    } else {
      gravDispY = gravityY * (isTouching ? 0.16 : 1.0) * subDtSq;
    }
    prevVelYArr[i] = curVelY;

    let ax = 0;
    let ay = 0;
    let az = 0;

    // Convert SI nodal aerodynamic & pressure forces [N] to acceleration [m/s²] via a_i = F_i * w_i
    if (hasExtForces) {
      let fxA = extForcesXYZ[i3] * wi;
      let fyA = extForcesXYZ[i3 + 1] * wi;
      let fzA = extForcesXYZ[i3 + 2] * wi;
      const aMagSq = fxA * fxA + fyA * fyA + fzA * fzA;
      if (aMagSq > maxExtAccel * maxExtAccel) {
        const sc = maxExtAccel / Math.sqrt(aMagSq);
        fxA *= sc;
        fyA *= sc;
        fzA *= sc;
      }
      ax += fxA;
      ay += fyA;
      az += fzA;
    }

    if (!isSimpleEnv) {
      if (isZeroG) {
        // Gentle microgravity ambient drift (explicitly separated from gravity)
        ax += Math.sin(simTimeSec * 1.4 + y * 4.5 + z * 3.0) * 0.35;
        ay += Math.cos(simTimeSec * 1.1 + x * 4.0) * 0.25;
        az += Math.cos(simTimeSec * 1.3 + y * 4.2 + x * 3.0) * 0.35;
      } else if (isUnderwater) {
        // Underwater ambient current + buoyancy drag
        ax += Math.sin(simTimeSec * 1.8 + y * 5.0) * 1.1;
        ay += Math.sin(simTimeSec * 1.2 + x * 5.0 + z * 5.0) * 0.45;
        az += Math.cos(simTimeSec * 1.6 + y * 4.2) * 1.0;
      }

      if (omegaSq > 1e-4) {
        // Centrifugal + Coriolis acceleration in rotating turntable frame: a_cent = ω² r_⊥
        ax += x * omegaSq - z * omega * 0.5;
        az += z * omegaSq + x * omega * 0.5;
      }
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
  coulombScratch: SmoothCoulombResult,
  skinTargetPos?: Float32Array,
  hasSkinTargets?: boolean,
  bilateralLegSide?: Int8Array | null
): void {
  if (activeCapCount === 0) return;
  const regLen = vertexRegion.length;
  const layerLen = vertexLayerOffset.length;
  const gripLen = vertexContactGrip.length;
  const useSurf = hasBvh && surfContacts !== undefined && contactStride > 0;
  const hasBilateralLegSide =
    bilateralLegSide !== undefined && bilateralLegSide !== null && bilateralLegSide.length >= nVerts;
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
      if (hasBilateralLegSide && kindCode === 1 && py < pelvisY + 0.12) {
        const vSide = bilateralLegSide[i];
        const sideC = capSideCode[c];
        if (
          vSide !== 0 &&
          ((vSide === 1 && sideC === 2 && x > -0.035) ||
            (vSide === -1 && sideC === 1 && x < 0.035))
        ) {
          continue;
        }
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
      // When exact GLB BVH already provides true elliptical surface contact on a 2D leg tube, circular leg
      // capsules act strictly as an inner anti-tunneling bone core (0.80x) so circular capsules NEVER inflate
      // medial/lateral side seams into 1–1.5cm vertical wings off the elliptical thigh/calf/ankle!
      const effTaperedR =
        isPattern2D && is2DLegVert && kindCode === 1 && vLayerOff <= 0.001 && bvhHasValidHit
          ? taperedRadius * 0.80
          : taperedRadius;
      const capLayerOff = kindCode === 0 ? vLayerOff * 0.72 : vLayerOff;
      const minR = Math.max(0.022, effTaperedR) + skelClearance + armMuscleBoost + capLayerOff;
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

        // Coaxial LBS anti-flip restoration for 2D pattern sleeves on swinging arms/forearms:
        // Restricted to the free arm tube below the shoulder socket (t > 0.22) so armhole/armpit seam
        // vertices stitched to the bodice are never pulled apart. If a mid-arm/elbow/forearm vertex
        // crosses past the limb centerline (dot < -0.10) or tunnels deep inside the forearm (< 65% radius),
        // restore it smoothly onto the true outward radial side defined by its 2-bone LBS `skinTargetPos`.
        if (
          isPattern2D &&
          is2DSleeveVert &&
          kindCode === 2 &&
          t > 0.22 &&
          hasSkinTargets &&
          skinTargetPos !== undefined &&
          i3 + 2 < skinTargetPos.length
        ) {
          const stx = skinTargetPos[i3];
          const sty = skinTargetPos[i3 + 1];
          const stz = skinTargetPos[i3 + 2];
          let tTarget = 0;
          if (invAbLenSq > 0) {
            tTarget = ((stx - ax) * abx + (sty - ay) * aby + (stz - az) * abz) * invAbLenSq;
            if (tTarget < 0) tTarget = 0;
            else if (tTarget > 1) tTarget = 1;
          }
          const qtx = ax + abx * tTarget;
          const qty = ay + aby * tTarget;
          const qtz = az + abz * tTarget;
          const trx = stx - qtx;
          const try_ = sty - qty;
          const trz = stz - qtz;
          const trLenSq = trx * trx + try_ * try_ + trz * trz;
          if (trLenSq > 1e-6) {
            const invTr = 1 / Math.sqrt(trLenSq);
            const trNx = trx * invTr;
            const trNy = try_ * invTr;
            const trNz = trz * invTr;
            const sleeveSideDot = nx * trNx + ny * trNy + nz * trNz;
            if (sleeveSideDot < -0.10 || (t > 0.30 && dist < taperedRadius * 0.65)) {
              const pushR = minR + 0.0022;
              x = qx + trNx * pushR + cDx;
              py = Math.max(0.02, qy + trNy * pushR + cDy);
              z = qz + trNz * pushR + cDz;
              pos[i3] = x;
              pos[i3 + 1] = py;
              pos[i3 + 2] = z;
              prev[i3] = x - cDx;
              prev[i3 + 1] = py - cDy;
              prev[i3 + 2] = z - cDz;
              continue;
            } else if (sleeveSideDot < 0.25) {
              nx = nx * 0.45 + trNx * 0.55;
              ny = ny * 0.45 + trNy * 0.55;
              nz = nz * 0.45 + trNz * 0.55;
              const snLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
              if (snLen > 1e-5) {
                nx /= snLen;
                ny /= snLen;
                nz /= snLen;
              }
            }
          }
        }

        const isLegRegion =
          vRegion === GARMENT_REGION.LEFT_LEG || vRegion === GARMENT_REGION.RIGHT_LEG;
        if (
          isPattern2D &&
          is2DLegVert &&
          kindCode === 1 &&
          py < pelvisY - 0.04
        ) {
          const sideC = capSideCode[c];
          const sameSideCap =
            sideC === 1
              ? vertRestX >= -0.01
              : sideC === 2
                ? vertRestX <= 0.01
                : (vertRestX >= -0.01 && qx > -0.075) || (vertRestX <= 0.01 && qx < 0.075);

          // Primary: true 3D 2-bone LBS radial outward vector around bent thighs/shins (strictly interior to
          // cylindrical bone segments — NEVER on knee joint spheres where invAbLenSq === 0 or clamped capsule
          // hemisphere endpoints where st - qt points axially along the bone and would teleport knee vertices!)
          let handled3DLegRecovery = false;
          if (
            sameSideCap &&
            invAbLenSq > 1e-4 &&
            t > 0.04 &&
            t < 0.96 &&
            hasSkinTargets &&
            skinTargetPos !== undefined &&
            i3 + 2 < skinTargetPos.length
          ) {
            const stx = skinTargetPos[i3];
            const sty = skinTargetPos[i3 + 1];
            const stz = skinTargetPos[i3 + 2];
            const tTarget = ((stx - ax) * abx + (sty - ay) * aby + (stz - az) * abz) * invAbLenSq;
            if (tTarget > 0.04 && tTarget < 0.96) {
              const qtx = ax + abx * tTarget;
              const qty = ay + aby * tTarget;
              const qtz = az + abz * tTarget;
              const trx = stx - qtx;
              const try_ = sty - qty;
              const trz = stz - qtz;
              const trLenSq = trx * trx + try_ * try_ + trz * trz;
              if (trLenSq > 1e-6) {
                handled3DLegRecovery = true;
                const invTr = 1 / Math.sqrt(trLenSq);
                const trNx = trx * invTr;
                const trNy = try_ * invTr;
                const trNz = trz * invTr;
                const legSideDot3D = nx * trNx + ny * trNy + nz * trNz;
                const deepTunnel = dist < taperedRadius * 0.48;
                if (
                  (py < pelvisY - 0.16 && (legSideDot3D < -0.10 || deepTunnel)) ||
                  (py >= pelvisY - 0.16 && (legSideDot3D < -0.32 || deepTunnel))
                ) {
                  const pushR = minR + 0.0014;
                  x = qx + trNx * pushR + cDx;
                  py = Math.max(0.02, qy + trNy * pushR + cDy);
                  z = qz + trNz * pushR + cDz;
                  pos[i3] = x;
                  pos[i3 + 1] = py;
                  pos[i3 + 2] = z;
                  prev[i3] = x - cDx;
                  prev[i3 + 1] = py - cDy;
                  prev[i3 + 2] = z - cDz;
                  continue;
                } else if (legSideDot3D < 0.20) {
                  nx = nx * 0.35 + trNx * 0.65;
                  ny = ny * 0.35 + trNy * 0.65;
                  nz = nz * 0.35 + trNz * 0.65;
                  const snLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
                  if (snLen > 1e-5) {
                    nx /= snLen;
                    ny /= snLen;
                    nz /= snLen;
                  }
                }
              }
            }
          }

          if (!handled3DLegRecovery && !hasSkinTargets && hasRestOutDirs) {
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
              if (sameSideCap && py < pelvisY - 0.24 && legSideDot < -0.05) {
                const pushR = minR + 0.0012;
                x = qx + legOutX * pushR + cDx;
                py = Math.max(0.02, py + cDy);
                z = qz + legOutZ * pushR + cDz;
                pos[i3] = x;
                pos[i3 + 1] = py;
                pos[i3 + 2] = z;
                prev[i3] = x - cDx;
                prev[i3 + 1] = py - cDy;
                prev[i3 + 2] = z - cDz;
                continue;
              } else if (sameSideCap && py >= pelvisY - 0.24 && legSideDot < -0.1) {
                if (legSideDot < -0.35) {
                  const pushR = minR + 0.0012;
                  x = qx + legOutX * pushR + cDx;
                  py = Math.max(0.02, py + cDy);
                  z = qz + legOutZ * pushR + cDz;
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


