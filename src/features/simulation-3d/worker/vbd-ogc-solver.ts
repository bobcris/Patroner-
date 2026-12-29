/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Frontier Cloth Physics Solvers (SIGGRAPH 2024–2025):
 *
 * 1. Vertex Block Descent (VBD) & Augmented VBD (AVBD) with Contact-Aware Chebyshev Acceleration
 *    (Chen et al., SIGGRAPH 2024 / 2025):
 *    - Greedy chromatic graph coloring (independent sets for Gauss-Seidel / parallel descent).
 *    - Exact per-vertex analytical 3x3 gradient and PSD-projected Hessian assembly from:
 *        (a) Implicit Euler inertial potential (m_i / h^2) * ||x_i - y_i||^2
 *        (b) Incident structural, shear, and stay-tape springs with exact analytical PSD Hessian:
 *            H_e = k_e * [d_hat d_hat^T + max(0, 1 - L_0 / ||d||) * (I - d_hat d_hat^T)]
 *        (c) Incident sewn seam couplings with Augmented VBD penalty stiffness escalation.
 *    - Exact analytical 3x3 symmetric positive-definite linear solve (`solveSpd3x3`) via Cholesky
 *      with Tikhonov regularization and soft-step trust clamping.
 *    - Contact-aware Chebyshev semi-iterative acceleration (omega_k recurrence suppressed to
 *      omega = 1.0 on vertices in active skin/cloth contact so contact never overshoots).
 *
 * 2. Offset Geometric Contact (OGC) & Planar-DAT (Chen et al., SIGGRAPH 2025):
 *    - Polyhedral Gauss Map smooth vertex normals welded across quotient sewing seams so
 *      multi-panel garments exhibit continuous manifold normals along stitched boundaries.
 *    - Strictly orthogonal normal-aligned offset contact forces eliminating edge-binding and
 *      lateral sticking on creased folds.
 *    - Direction-aware Planar Divide-and-Truncate (`planarDatTruncateDisplacement`) that clamps
 *      ONLY the inward motion component directed across the separating plane, preserving free
 *      tangential sliding with zero artificial air-drag damping.
 *
 * Zero DOM, zero React, zero Three.js dependencies. Pure pre-allocated TypedArray SoA kernels.
 */

import type { QuotientExclusionGraph } from './frontier-boundary-topology';

// ============================================================================
// 1. Exact Analytical 3x3 Symmetric Positive-Definite Solver (Cholesky)
// ============================================================================

/**
 * Solves the 3x3 symmetric positive-definite system `H * dx = -g` where:
 *   H = [[h00, h01, h02],
 *        [h01, h11, h12],
 *        [h02, h12, h22]]
 *
 * Uses exact LDL^T / Cholesky factorization with automatic Tikhonov fallback if near-singular,
 * writing the resulting 3D Newton step into `out[0..2]`. Zero allocations.
 */
export function solveSpd3x3NegGrad(
  h00: number,
  h01: number,
  h02: number,
  h11: number,
  h12: number,
  h22: number,
  gx: number,
  gy: number,
  gz: number,
  out: Float64Array
): boolean {
  // Small Tikhonov floor proportional to matrix trace guarantees strict SPD without perturbing anisotropic pivots
  const trace = h00 + h11 + h22;
  const reg = trace > 1e-12 ? trace * 1e-10 : 1e-12;
  const a00 = h00 + reg;
  const a11 = h11 + reg;
  const a22 = h22 + reg;

  if (a00 <= 1e-14) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return false;
  }

  // LDL^T factorization (avoids sqrt and handles large condition numbers cleanly)
  const d0 = a00;
  const l10 = h01 / d0;
  const l20 = h02 / d0;

  const d1 = a11 - l10 * l10 * d0;
  if (d1 <= 1e-14) {
    // Diagonal fallback
    out[0] = -gx / a00;
    out[1] = a11 > 1e-14 ? -gy / a11 : 0;
    out[2] = a22 > 1e-14 ? -gz / a22 : 0;
    return false;
  }

  const l21 = (h12 - l20 * l10 * d0) / d1;
  const d2 = a22 - l20 * l20 * d0 - l21 * l21 * d1;
  if (d2 <= 1e-14) {
    out[0] = -gx / a00;
    out[1] = -gy / a11;
    out[2] = a22 > 1e-14 ? -gz / a22 : 0;
    return false;
  }

  // Forward substitution: L * y = -g
  const y0 = -gx;
  const y1 = -gy - l10 * y0;
  const y2 = -gz - l20 * y0 - l21 * y1;

  // Diagonal scaling: z = D^-1 * y
  const z0 = y0 / d0;
  const z1 = y1 / d1;
  const z2 = y2 / d2;

  // Back substitution: L^T * dx = z
  const x2 = z2;
  const x1 = z1 - l21 * x2;
  const x0 = z0 - l10 * x1 - l20 * x2;

  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(x2)) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return false;
  }

  out[0] = x0;
  out[1] = x1;
  out[2] = x2;
  return true;
}

// ============================================================================
// 2. VBD Graph Coloring & Vertex-Incident CSR Topology
// ============================================================================

export interface VbdGraphTopology {
  readonly nVerts: number;
  /** Number of chromatic independent sets (typically 5–10 for triangle cloth meshes) */
  readonly colorCount: number;
  /** Chromatic bucket CSR offsets into `colorVerts` (length = colorCount + 1) */
  readonly colorOffsets: Int32Array;
  /** Vertex indices sorted by chromatic color (length = nVerts) */
  readonly colorVerts: Int32Array;
  /** Per-vertex assigned color ID (length = nVerts) */
  readonly vertexColor: Int32Array;

  /** Vertex-incident spring CSR offsets (length = nVerts + 1) */
  readonly adjOffsets: Int32Array;
  /** Neighbor vertex index for each incident spring entry */
  readonly adjNeighbor: Int32Array;
  /** Source spring index in SoA spring arrays for each incident entry */
  readonly adjSpringIdx: Int32Array;

  /** Vertex-incident sewn seam CSR offsets (length = nVerts + 1) */
  readonly sewOffsets: Int32Array;
  /** Sewn partner vertex index for each incident seam entry */
  readonly sewPartner: Int32Array;
  /** Source seam pair index in SoA sew arrays */
  readonly sewPairIdx: Int32Array;
}

export interface VbdScratchBuffers {
  /** Inertial target positions y = x_pred (length >= nVerts * 3) */
  inertiaPos: Float32Array;
  /** Previous VBD iteration positions x^(k-1) for Chebyshev acceleration (length >= nVerts * 3) */
  prevIterPos: Float32Array;
  /** Snapshot of x^(k) before current iteration update (length >= nVerts * 3) */
  currIterPos: Float32Array;
  /** Reusable 3-element output for 3x3 SPD solve */
  stepOut: Float64Array;
}

export function createVbdScratchBuffers(nVerts: number): VbdScratchBuffers {
  const len3 = Math.max(3, nVerts * 3);
  return {
    inertiaPos: new Float32Array(len3),
    prevIterPos: new Float32Array(len3),
    currIterPos: new Float32Array(len3),
    stepOut: new Float64Array(3)
  };
}

export function ensureVbdScratchCapacity(scratch: VbdScratchBuffers, nVerts: number): void {
  const len3 = nVerts * 3;
  if (scratch.inertiaPos.length < len3) {
    scratch.inertiaPos = new Float32Array(len3);
    scratch.prevIterPos = new Float32Array(len3);
    scratch.currIterPos = new Float32Array(len3);
  }
}

/**
 * Builds the Vertex Block Descent vertex-incident CSR adjacency (for stretch/shear/stay-tape
 * springs and sewn seam pairs) plus a deterministic greedy chromatic graph coloring
 * so every color bucket forms a strict independent set (no two connected vertices share a color).
 */
export function buildVbdGraphTopology(
  nVerts: number,
  springA: Int32Array,
  springB: Int32Array,
  stretchSpringCount: number,
  sewA: Int32Array,
  sewB: Int32Array,
  sewCount: number
): VbdGraphTopology {
  const springDegree = new Int32Array(nVerts);
  const sewDegree = new Int32Array(nVerts);

  const nSp = Math.min(stretchSpringCount, springA.length, springB.length);
  for (let s = 0; s < nSp; s++) {
    const a = springA[s];
    const b = springB[s];
    if (a >= 0 && a < nVerts && b >= 0 && b < nVerts && a !== b) {
      springDegree[a]++;
      springDegree[b]++;
    }
  }

  const nSw = Math.min(sewCount, sewA.length, sewB.length);
  for (let k = 0; k < nSw; k++) {
    const a = sewA[k];
    const b = sewB[k];
    if (a >= 0 && a < nVerts && b >= 0 && b < nVerts && a !== b) {
      sewDegree[a]++;
      sewDegree[b]++;
    }
  }

  // Build spring CSR
  const adjOffsets = new Int32Array(nVerts + 1);
  for (let i = 0; i < nVerts; i++) {
    adjOffsets[i + 1] = adjOffsets[i] + springDegree[i];
  }
  const totalSpringAdj = adjOffsets[nVerts];
  const adjNeighbor = new Int32Array(totalSpringAdj);
  const adjSpringIdx = new Int32Array(totalSpringAdj);
  const cursor = new Int32Array(adjOffsets.subarray(0, nVerts));

  for (let s = 0; s < nSp; s++) {
    const a = springA[s];
    const b = springB[s];
    if (a >= 0 && a < nVerts && b >= 0 && b < nVerts && a !== b) {
      const ca = cursor[a]++;
      adjNeighbor[ca] = b;
      adjSpringIdx[ca] = s;
      const cb = cursor[b]++;
      adjNeighbor[cb] = a;
      adjSpringIdx[cb] = s;
    }
  }

  // Build sewing CSR
  const sewOffsets = new Int32Array(nVerts + 1);
  for (let i = 0; i < nVerts; i++) {
    sewOffsets[i + 1] = sewOffsets[i] + sewDegree[i];
  }
  const totalSewAdj = sewOffsets[nVerts];
  const sewPartner = new Int32Array(totalSewAdj);
  const sewPairIdx = new Int32Array(totalSewAdj);
  const sewCursor = new Int32Array(sewOffsets.subarray(0, nVerts));

  for (let k = 0; k < nSw; k++) {
    const a = sewA[k];
    const b = sewB[k];
    if (a >= 0 && a < nVerts && b >= 0 && b < nVerts && a !== b) {
      const ca = sewCursor[a]++;
      sewPartner[ca] = b;
      sewPairIdx[ca] = k;
      const cb = sewCursor[b]++;
      sewPartner[cb] = a;
      sewPairIdx[cb] = k;
    }
  }

  // Greedy chromatic coloring over union of spring + sewing adjacency
  const vertexColor = new Int32Array(nVerts);
  vertexColor.fill(-1);
  const maxColors = 64;
  const usedStamp = new Int32Array(maxColors);
  let colorCount = 0;

  for (let i = 0; i < nVerts; i++) {
    const stamp = i + 1;
    const sStart = adjOffsets[i];
    const sEnd = adjOffsets[i + 1];
    for (let e = sStart; e < sEnd; e++) {
      const nc = vertexColor[adjNeighbor[e]];
      if (nc >= 0 && nc < maxColors) {
        usedStamp[nc] = stamp;
      }
    }
    const wStart = sewOffsets[i];
    const wEnd = sewOffsets[i + 1];
    for (let e = wStart; e < wEnd; e++) {
      const nc = vertexColor[sewPartner[e]];
      if (nc >= 0 && nc < maxColors) {
        usedStamp[nc] = stamp;
      }
    }
    let chosen = 0;
    while (chosen < maxColors - 1 && usedStamp[chosen] === stamp) {
      chosen++;
    }
    vertexColor[i] = chosen;
    if (chosen + 1 > colorCount) {
      colorCount = chosen + 1;
    }
  }

  const colorCounts = new Int32Array(colorCount);
  for (let i = 0; i < nVerts; i++) {
    colorCounts[vertexColor[i]]++;
  }
  const colorOffsets = new Int32Array(colorCount + 1);
  for (let c = 0; c < colorCount; c++) {
    colorOffsets[c + 1] = colorOffsets[c] + colorCounts[c];
  }
  const colorVerts = new Int32Array(nVerts);
  const colorCursor = new Int32Array(colorOffsets.subarray(0, colorCount));
  for (let i = 0; i < nVerts; i++) {
    const c = vertexColor[i];
    colorVerts[colorCursor[c]++] = i;
  }

  return {
    nVerts,
    colorCount,
    colorOffsets,
    colorVerts,
    vertexColor,
    adjOffsets,
    adjNeighbor,
    adjSpringIdx,
    sewOffsets,
    sewPartner,
    sewPairIdx
  };
}

// ============================================================================
// 3. Vertex Block Descent (VBD) + Contact-Aware Chebyshev Substep Solver
// ============================================================================

export interface VbdSolveOptions {
  /** Number of VBD Gauss-Seidel iterations (typically 2–4) */
  readonly iterations: number;
  /** Estimated spectral radius rho in [0.5, 0.94] for Chebyshev acceleration (0 disables) */
  readonly chebyshevRho: number;
  /** Maximum per-vertex Newton step displacement per iteration [m] (trust-region cap) */
  readonly maxStepM: number;
  /** True when sewn 2D seams are active (closed) and should contribute AVBD Hessian terms */
  readonly includeClosedSeams: boolean;
  /** Global seam strength [0..100] */
  readonly globalSeamStrength: number;
  /** Reverse color traversal order on alternating substeps for symmetric Gauss-Seidel */
  readonly reverseColors: boolean;
  /** Soft-damping blend factor in (0, 1] (default 0.82 for rock-solid convergence) */
  readonly dampingAlpha?: number;
  /** Dimensionless Rayleigh internal spring damping ratio beta_d = k_d / h (Chen et al. SIGGRAPH 2024 Eq. 12-13, default 0.10) */
  readonly rayleighBeta?: number;
}

/**
 * Executes `iterations` passes of Vertex Block Descent (VBD) with exact analytical 3x3
 * PSD-projected Hessians, SIGGRAPH 2024 Rayleigh internal damping, and contact/calm-aware
 * anti-oscillation Chebyshev semi-iterative acceleration.
 *
 * Precondition: `scratch.inertiaPos` holds the inertial prediction `y` for the current substep.
 * `positions` is updated in-place to minimize the implicit Euler variational energy.
 */
export function solveVbdChebyshevPass(
  positions: Float32Array,
  prevPositions: Float32Array | null,
  invMass: Float32Array,
  springRest: Float32Array,
  springComp: Float32Array,
  springFlags: Uint8Array,
  sewStrength: Float32Array,
  sewStiffMult: Float32Array,
  sewZipOpen: Float32Array,
  sewTAlong: Float32Array,
  topo: VbdGraphTopology,
  scratch: VbdScratchBuffers,
  invSubDtSq: number,
  contactMask: Uint8Array | null,
  options: VbdSolveOptions
): void {
  const nVerts = topo.nVerts;
  const iters = options.iterations;
  if (nVerts <= 0 || iters <= 0) return;

  ensureVbdScratchCapacity(scratch, nVerts);

  const inertiaPos = scratch.inertiaPos;
  const prevIterPos = scratch.prevIterPos;
  const currIterPos = scratch.currIterPos;
  const stepOut = scratch.stepOut;

  const colorCount = topo.colorCount;
  const colorOffsets = topo.colorOffsets;
  const colorVerts = topo.colorVerts;
  const adjOffsets = topo.adjOffsets;
  const adjNeighbor = topo.adjNeighbor;
  const adjSpringIdx = topo.adjSpringIdx;
  const sewOffsets = topo.sewOffsets;
  const sewPartner = topo.sewPartner;
  const sewPairIdx = topo.sewPairIdx;

  const hasContact = contactMask !== null && contactMask.length >= nVerts;
  const hasPrev = prevPositions !== null && prevPositions.length >= nVerts * 3;
  const maxStepM = options.maxStepM > 1e-4 ? options.maxStepM : 0.012;
  const maxStepSq = maxStepM * maxStepM;
  const dampAlpha = options.dampingAlpha ?? 0.82;
  const stiffDampAlpha = Math.min(dampAlpha, 0.56);
  const rayleighBeta = options.rayleighBeta ?? 0.1;
  const rho = Math.max(0, Math.min(0.88, options.chebyshevRho));
  const rhoSq = rho * rho;
  const useChebyshev = rho > 0.05 && iters >= 2;
  const includeSeams = options.includeClosedSeams && sewPartner.length > 0;
  const seamGlobalMult = Math.max(0.15, options.globalSeamStrength / 85);
  // Suppress Chebyshev extrapolation on calm/settling vertices (< 0.4mm/substep) so idle cloth settles dead still
  const calmSq = 0.0004 * 0.0004;

  // Chebyshev recurrence state: omega_0 = 1, omega_1 = 2 / (2 - rho^2), omega_{k+1} = 4 / (4 - rho^2 * omega_k)
  let omega = 1.0;

  for (let iter = 0; iter < iters; iter++) {
    if (useChebyshev) {
      if (iter === 0) {
        prevIterPos.set(positions.subarray(0, nVerts * 3));
        omega = 1.0;
      } else {
        currIterPos.set(positions.subarray(0, nVerts * 3));
        if (iter === 1) {
          omega = 2.0 / (2.0 - rhoSq);
        } else {
          omega = 4.0 / (4.0 - rhoSq * omega);
        }
        // Conservative cap so nonlinear anisotropic cloth stiffness never overshoots
        if (omega > 1.32) omega = 1.32;
      }
    }

    const rev = options.reverseColors ? (iter & 1) === 0 : (iter & 1) === 1;

    for (let ci = 0; ci < colorCount; ci++) {
      const c = rev ? colorCount - 1 - ci : ci;
      const cStart = colorOffsets[c];
      const cEnd = colorOffsets[c + 1];

      for (let idx = cStart; idx < cEnd; idx++) {
        const i = colorVerts[idx];
        const w = invMass[i];
        if (w <= 0) continue;

        const i3 = i * 3;
        const xi = positions[i3];
        const yi = positions[i3 + 1];
        const zi = positions[i3 + 2];

        // Inertial implicit Euler term: (m_i / h^2) * (x_i - y_i), Hessian += (m_i / h^2) * I
        const mInvH2 = invSubDtSq / w;
        let gx = mInvH2 * (xi - inertiaPos[i3]);
        let gy = mInvH2 * (yi - inertiaPos[i3 + 1]);
        let gz = mInvH2 * (zi - inertiaPos[i3 + 2]);
        let h00 = mInvH2;
        let h01 = 0;
        let h02 = 0;
        let h11 = mInvH2;
        let h12 = 0;
        let h22 = mInvH2;

        const vix = hasPrev ? xi - prevPositions[i3] : 0;
        const viy = hasPrev ? yi - prevPositions[i3 + 1] : 0;
        const viz = hasPrev ? zi - prevPositions[i3 + 2] : 0;
        const velSq = vix * vix + viy * viy + viz * viz;

        // Incident elastic springs (warp, weft, shear, stay-tape) with exact Galilean-invariant
        // relative Rayleigh damping: f_d = -beta_d * k * ((v_i - v_j) · n) * n (zero on rigid free-fall!)
        let springTrace = 0;
        let maxLocalStrain = 0;
        const eStart = adjOffsets[i];
        const eEnd = adjOffsets[i + 1];
        for (let e = eStart; e < eEnd; e++) {
          const j = adjNeighbor[e];
          const sIdx = adjSpringIdx[e];
          const comp = springComp[sIdx];
          if (comp <= 0) continue;

          // Physical SI stiffness k = 1 / compliance [N/m], bounded for well-conditioned 3x3 Cholesky
          let k = 1.0 / comp;
          if ((springFlags[sIdx] & 16) !== 0) {
            k *= 1.25;
          }
          if (k > 8.0e4) k = 8.0e4;

          const j3 = j * 3;
          const xj = positions[j3];
          const yj = positions[j3 + 1];
          const zj = positions[j3 + 2];
          const dx = xi - xj;
          const dy = yi - yj;
          const dz = zi - zj;
          const lenSq = dx * dx + dy * dy + dz * dz;
          if (lenSq < 1e-12) continue;

          const len = Math.sqrt(lenSq);
          const invLen = 1.0 / len;
          const restL = springRest[sIdx];
          const stretch = len - restL;
          if (stretch > 0 && restL > 1e-5) {
            const st = stretch / restL;
            if (st > maxLocalStrain) maxLocalStrain = st;
          }

          const nx = dx * invLen;
          const ny = dy * invLen;
          const nz = dz * invLen;

          let relRateN = 0;
          if (hasPrev && rayleighBeta > 0) {
            const relVx = vix - (xj - prevPositions[j3]);
            const relVy = viy - (yj - prevPositions[j3 + 1]);
            const relVz = viz - (zj - prevPositions[j3 + 2]);
            relRateN = relVx * nx + relVy * ny + relVz * nz;
          }

          // Gradient: g_i += k * (stretch + beta_d * relRateN) * n
          const forceMag = k * (stretch + rayleighBeta * relRateN);
          gx += forceMag * nx;
          gy += forceMag * ny;
          gz += forceMag * nz;

          // Exact Analytical PSD-Projected 3x3 Shell Hessian with Codimensional Majorization-Minimization (MM) Floor:
          // On 2D cloth sheets in 3D, sum(k * n n^T) is rank-2 in-plane, leaving a 500:1 nullspace along the
          // sheet normal that causes curved compressed cloth to pop out-of-plane. Lower-bounding isoRatio >= 0.38
          // yields a strict Loewner majorizer H_reg >= H_exact (kappa <= 2.6) with ZERO bias to the fixed point g = 0!
          const exactIso = stretch > 0 ? stretch * invLen : 0;
          const isoRatio = exactIso > 0.38 ? exactIso : 0.38;
          const kIso = k * isoRatio;
          const kAniso = k * (1.0 - isoRatio + (hasPrev ? rayleighBeta : 0));

          const d00 = kAniso * nx * nx + kIso;
          const d11 = kAniso * ny * ny + kIso;
          const d22 = kAniso * nz * nz + kIso;
          h00 += d00;
          h01 += kAniso * nx * ny;
          h02 += kAniso * nx * nz;
          h11 += d11;
          h12 += kAniso * ny * nz;
          h22 += d22;
          springTrace += d00 + d11 + d22;
        }

        // SIGGRAPH 2024 VBD Smooth IPC Contact Static-Friction Potential (Chen et al. Eq. 19):
        // Active in the static/normal-strain contact regime; releases smoothly above Coulomb yield
        // (extreme XL/XS morph stretch >= 35% or fast dynamic motion) so fabric glides without tearing.
        const isTouchingSkin = hasContact && contactMask[i] !== 0;
        const inStaticSkinRegime = isTouchingSkin && maxLocalStrain < 0.25 && velSq < 0.00035 * 0.00035;
        if (inStaticSkinRegime && hasPrev && springTrace > 0) {
          const vMag = Math.sqrt(velSq);
          const vThresh = 0.0002;
          const slipScale = vMag <= vThresh ? 1.0 : (vThresh / vMag) * (vThresh / vMag);
          const kStickRaw = springTrace * 0.14 + mInvH2 * 2.0;
          const kStickCap = mInvH2 * 16.0;
          const kStick = (kStickRaw < kStickCap ? kStickRaw : kStickCap) * slipScale;
          gx += kStick * vix;
          gy += kStick * viy;
          gz += kStick * viz;
          h00 += kStick;
          h11 += kStick;
          h22 += kStick;
        }

        // Incident sewn seam couplings (Augmented VBD penalty springs with Galilean relative damping)
        if (includeSeams) {
          const wStart = sewOffsets[i];
          const wEnd = sewOffsets[i + 1];
          for (let e = wStart; e < wEnd; e++) {
            const pIdx = sewPairIdx[e];
            if (sewStrength[pIdx] < 55) continue;
            if (sewZipOpen[pIdx] > 0.001 && sewTAlong[pIdx] < sewZipOpen[pIdx]) {
              continue;
            }
            const j = sewPartner[e];
            const j3 = j * 3;
            const sStr = Math.max(0.2, (sewStrength[pIdx] / 85) * seamGlobalMult * sewStiffMult[pIdx]);
            // Scale seam stiffness proportionally to local inertial stiffness so curved seams stay smooth
            const kSeam = Math.min(2.0e4, Math.max(120, mInvH2 * 2.5 * sStr));
            const xj = positions[j3];
            const yj = positions[j3 + 1];
            const zj = positions[j3 + 2];
            if (hasPrev && rayleighBeta > 0) {
              const relVx = vix - (xj - prevPositions[j3]);
              const relVy = viy - (yj - prevPositions[j3 + 1]);
              const relVz = viz - (zj - prevPositions[j3 + 2]);
              gx += kSeam * (xi - xj + rayleighBeta * relVx);
              gy += kSeam * (yi - yj + rayleighBeta * relVy);
              gz += kSeam * (zi - zj + rayleighBeta * relVz);
              const kSeamH = kSeam * (1.0 + rayleighBeta);
              h00 += kSeamH;
              h11 += kSeamH;
              h22 += kSeamH;
            } else {
              gx += kSeam * (xi - xj);
              gy += kSeam * (yi - yj);
              gz += kSeam * (zi - zj);
              h00 += kSeam;
              h11 += kSeam;
              h22 += kSeam;
            }
          }
        }

        // Solve exact 3x3 SPD Newton system: H_i * dx = -g_i
        solveSpd3x3NegGrad(h00, h01, h02, h11, h12, h22, gx, gy, gz, stepOut);

        // Courant-regime under-relaxation + static-contact manifold damping:
        // Free-draping & high-strain morph vertices get full VBD convergence; calm skin-resting vertices
        // step gently so stretched curved bands never penetrate inward and ratchet uphill off conical skin!
        const stiffBlend = springTrace / (springTrace + mInvH2 * 24);
        let localAlpha = dampAlpha + (stiffDampAlpha - dampAlpha) * stiffBlend;
        if (inStaticSkinRegime) {
          localAlpha *= 0.28;
        }
        let stepX = stepOut[0] * localAlpha;
        let stepY = stepOut[1] * localAlpha;
        let stepZ = stepOut[2] * localAlpha;

        const sSq = stepX * stepX + stepY * stepY + stepZ * stepZ;
        if (sSq > maxStepSq) {
          const scale = maxStepM / Math.sqrt(sSq);
          stepX *= scale;
          stepY *= scale;
          stepZ *= scale;
        }

        let nextX = xi + stepX;
        let nextY = yi + stepY;
        let nextZ = zi + stepZ;

        // Contact-aware, calm-aware, anti-oscillation Chebyshev semi-iterative acceleration:
        // Only accelerates actively draping free vertices whose successive iterations move consistently!
        if (
          useChebyshev &&
          iter >= 1 &&
          (!hasContact || contactMask[i] === 0) &&
          (!hasPrev || velSq >= calmSq)
        ) {
          const px = prevIterPos[i3];
          const py = prevIterPos[i3 + 1];
          const pz = prevIterPos[i3 + 2];
          const progX = nextX - px;
          const progY = nextY - py;
          const progZ = nextZ - pz;
          // Anti-oscillation guard: suppress extrapolation if step reversed direction from previous iterate
          if (progX * stepX + progY * stepY + progZ * stepZ > 0) {
            let cx = px + omega * progX;
            let cy = py + omega * progY;
            let cz = pz + omega * progZ;
            // Guard Chebyshev extrapolation against large local jump
            const cdx = cx - nextX;
            const cdy = cy - nextY;
            const cdz = cz - nextZ;
            const cSq = cdx * cdx + cdy * cdy + cdz * cdz;
            const maxExtra = maxStepM * 0.45;
            if (cSq > maxExtra * maxExtra) {
              const sc = maxExtra / Math.sqrt(cSq);
              cx = nextX + cdx * sc;
              cy = nextY + cdy * sc;
              cz = nextZ + cdz * sc;
            }
            nextX = cx;
            nextY = cy;
            nextZ = cz;
          }
        }

        positions[i3] = nextX;
        positions[i3 + 1] = nextY > 0.02 ? nextY : 0.02;
        positions[i3 + 2] = nextZ;
      }
    }

    if (useChebyshev && iter >= 1) {
      prevIterPos.set(currIterPos.subarray(0, nVerts * 3));
    }
  }
}

// ============================================================================
// 4. Offset Geometric Contact (OGC) & Planar-DAT (SIGGRAPH 2025)
// ============================================================================

/**
 * Computes area-weighted Polyhedral Gauss Map smooth vertex normals across the quotient
 * manifold (welding normals across sewn seam pairs when `quotientGraph` is supplied).
 *
 * Guarantees smooth, strictly outward-consistent contact directions along folds and stitched
 * panel boundaries, eliminating edge-normal discontinuities that cause cloth binding.
 */
export function computeOgcGaussMapNormals(
  positions: Float32Array,
  indices: Uint32Array,
  nVerts: number,
  outNormals: Float32Array,
  sewA?: Int32Array | null,
  sewB?: Int32Array | null,
  sewCount = 0
): void {
  const len3 = nVerts * 3;
  if (outNormals.length < len3) return;
  outNormals.fill(0, 0, len3);

  const triLen = indices.length - (indices.length % 3);
  for (let t = 0; t < triLen; t += 3) {
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];
    const a3 = i0 * 3;
    const b3 = i1 * 3;
    const c3 = i2 * 3;
    if (a3 + 2 >= len3 || b3 + 2 >= len3 || c3 + 2 >= len3) continue;

    const e1x = positions[b3] - positions[a3];
    const e1y = positions[b3 + 1] - positions[a3 + 1];
    const e1z = positions[b3 + 2] - positions[a3 + 2];
    const e2x = positions[c3] - positions[a3];
    const e2y = positions[c3 + 1] - positions[a3 + 1];
    const e2z = positions[c3 + 2] - positions[a3 + 2];

    // Area-weighted face normal (2 * A * n_face)
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    outNormals[a3] += nx;
    outNormals[a3 + 1] += ny;
    outNormals[a3 + 2] += nz;
    outNormals[b3] += nx;
    outNormals[b3 + 1] += ny;
    outNormals[b3 + 2] += nz;
    outNormals[c3] += nx;
    outNormals[c3 + 1] += ny;
    outNormals[c3 + 2] += nz;
  }

  // Quotient-weld smooth normals across sewn seam pairs so stitched seams share a continuous Gauss map
  if (sewA && sewB && sewCount > 0) {
    const lim = Math.min(sewCount, sewA.length, sewB.length);
    for (let k = 0; k < lim; k++) {
      const a = sewA[k];
      const b = sewB[k];
      if (a < 0 || a >= nVerts || b < 0 || b >= nVerts || a === b) continue;
      const a3 = a * 3;
      const b3 = b * 3;
      const nax = outNormals[a3];
      const nay = outNormals[a3 + 1];
      const naz = outNormals[a3 + 2];
      const nbx = outNormals[b3];
      const nby = outNormals[b3 + 1];
      const nbz = outNormals[b3 + 2];
      // Only weld when seam sides share consistent orientation (positive dot product)
      if (nax * nbx + nay * nby + naz * nbz > 0) {
        const sx = nax + nbx;
        const sy = nay + nby;
        const sz = naz + nbz;
        outNormals[a3] = sx;
        outNormals[a3 + 1] = sy;
        outNormals[a3 + 2] = sz;
        outNormals[b3] = sx;
        outNormals[b3 + 1] = sy;
        outNormals[b3 + 2] = sz;
      }
    }
  }

  // Normalize to unit length
  for (let i = 0; i < nVerts; i++) {
    const i3 = i * 3;
    const nx = outNormals[i3];
    const ny = outNormals[i3 + 1];
    const nz = outNormals[i3 + 2];
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (lenSq > 1e-16) {
      const invLen = 1.0 / Math.sqrt(lenSq);
      outNormals[i3] = nx * invLen;
      outNormals[i3 + 1] = ny * invLen;
      outNormals[i3 + 2] = nz * invLen;
    } else {
      outNormals[i3] = 0;
      outNormals[i3 + 1] = 1;
      outNormals[i3 + 2] = 0;
    }
  }
}

export interface OgcAlignedNormalOut {
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Computes the OGC normal-aligned orthogonal contact normal for a Vertex-Triangle pair
 * from the triangle's barycentrically interpolated Polyhedral Gauss Map normal.
 *
 * Strictly signs the Gauss-map normal to point toward the vertex side (`n · (v - q) >= 0`)
 * and smoothly blends with the Voronoi direction only at near-90-degree edge grazing,
 * eliminating spherical edge-snagging impulses on sharp cloth folds!
 */
export function computeOgcOrthogonalNormal(
  voronoiNx: number,
  voronoiNy: number,
  voronoiNz: number,
  gaussNormals: Float32Array,
  t0: number,
  t1: number,
  t2: number,
  baryU: number,
  baryV: number,
  baryW: number,
  out: OgcAlignedNormalOut
): OgcAlignedNormalOut {
  const a3 = t0 * 3;
  const b3 = t1 * 3;
  const c3 = t2 * 3;
  if (a3 + 2 >= gaussNormals.length || b3 + 2 >= gaussNormals.length || c3 + 2 >= gaussNormals.length) {
    out.nx = voronoiNx;
    out.ny = voronoiNy;
    out.nz = voronoiNz;
    return out;
  }

  let gnx = gaussNormals[a3] * baryU + gaussNormals[b3] * baryV + gaussNormals[c3] * baryW;
  let gny = gaussNormals[a3 + 1] * baryU + gaussNormals[b3 + 1] * baryV + gaussNormals[c3 + 1] * baryW;
  let gnz = gaussNormals[a3 + 2] * baryU + gaussNormals[b3 + 2] * baryV + gaussNormals[c3 + 2] * baryW;
  const gLenSq = gnx * gnx + gny * gny + gnz * gnz;
  if (gLenSq < 1e-10) {
    out.nx = voronoiNx;
    out.ny = voronoiNy;
    out.nz = voronoiNz;
    return out;
  }

  const invG = 1.0 / Math.sqrt(gLenSq);
  gnx *= invG;
  gny *= invG;
  gnz *= invG;

  // Orient Gauss normal to agree with the vertex's side of the sheet
  const dot = gnx * voronoiNx + gny * voronoiNy + gnz * voronoiNz;
  if (dot < 0) {
    gnx = -gnx;
    gny = -gny;
    gnz = -gnz;
  }
  const absDot = dot < 0 ? -dot : dot;

  // When vertex faces the triangle broadside (absDot >= 0.35), use pure orthogonal Gauss-map normal;
  // near edge-grazing (absDot < 0.35), blend smoothly with Voronoi normal so edge-on sheets separate cleanly.
  if (absDot >= 0.35) {
    out.nx = gnx;
    out.ny = gny;
    out.nz = gnz;
  } else {
    const wGauss = absDot / 0.35;
    const wVor = 1.0 - wGauss;
    const bx = gnx * wGauss + voronoiNx * wVor;
    const by = gny * wGauss + voronoiNy * wVor;
    const bz = gnz * wGauss + voronoiNz * wVor;
    const bLenSq = bx * bx + by * by + bz * bz;
    if (bLenSq > 1e-12) {
      const invB = 1.0 / Math.sqrt(bLenSq);
      out.nx = bx * invB;
      out.ny = by * invB;
      out.nz = bz * invB;
    } else {
      out.nx = voronoiNx;
      out.ny = voronoiNy;
      out.nz = voronoiNz;
    }
  }
  return out;
}

/**
 * OGC Planar Divide-and-Truncate (Planar-DAT, SIGGRAPH 2025):
 *
 * Given a vertex at `v = (vx, vy, vz)` with proposed displacement `dv = (dvx, dvy, dvz)`
 * and an oriented separating plane `n · x = plane` (unit normal `n`), truncates **ONLY**
 * the normal component of `dv` moving across the plane while preserving 100% of tangential
 * sliding motion (with optional Coulomb tangential friction `muTangent`).
 *
 * Returns `true` if the normal displacement was truncated, writing the safe displacement
 * into `out[0..2]`.
 */
export function planarDatTruncateDisplacement(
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
  gamma: number,
  eps: number,
  muTangent: number,
  out: Float64Array
): boolean {
  const side = vx * nx + vy * ny + vz * nz - plane;
  const velN = dvx * nx + dvy * ny + dvz * nz;

  let clampedVelN = velN;
  let truncated = false;

  if (side >= 0 && velN < -1e-10) {
    const maxInward = gamma * side - eps;
    const allowedN = maxInward > 0 ? -maxInward : 0;
    if (velN < allowedN) {
      clampedVelN = allowedN;
      truncated = true;
    }
  } else if (side < 0 && velN > 1e-10) {
    const maxInward = gamma * -side - eps;
    const allowedN = maxInward > 0 ? maxInward : 0;
    if (velN > allowedN) {
      clampedVelN = allowedN;
      truncated = true;
    }
  }

  if (!truncated) {
    out[0] = dvx;
    out[1] = dvy;
    out[2] = dvz;
    return false;
  }

  // Tangential component stays free to glide (modulated only by physical Coulomb cloth friction!)
  const tx = dvx - nx * velN;
  const ty = dvy - ny * velN;
  const tz = dvz - nz * velN;
  let tRetain = 1.0;
  if (muTangent > 0) {
    const blockedN = Math.abs(velN - clampedVelN);
    const tMag = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tMag > 1e-8) {
      const maxFric = muTangent * blockedN;
      const drop = maxFric / tMag;
      tRetain = drop >= 1.0 ? 0.0 : 1.0 - drop;
    }
  }

  out[0] = tx * tRetain + nx * clampedVelN;
  out[1] = ty * tRetain + ny * clampedVelN;
  out[2] = tz * tRetain + nz * clampedVelN;
  return true;
}

/**
 * Re-export QuotientExclusionGraph type so callers can share manifold metadata cleanly.
 */
export type { QuotientExclusionGraph };
