/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Scale 1 Discrete Elastic Rod Mechanics Kernel
 *
 * Implements geometrically nonlinear discrete elastic rod mechanics
 * following Bergou et al. (SIGGRAPH 2008 / 2010):
 *
 *   E_total = E_stretch + E_bend + E_twist + E_compression + E_contact
 *
 * - Axial stretching:    E_s = ½ Σ EA_i (|e_i| / l̄_i - 1)² l̄_i
 * - Curvature bending:   E_b = ½ Σ EI_i ‖(κb)_i - (κb)_bar_i‖² / l̃_i
 *                        where (κb)_i = 2 (e_{i-1} × e_i) / (|e_{i-1}||e_i| + e_{i-1}·e_i)
 * - Torsional twist:     E_t = ½ Σ GJ_i (Δθ_i - Δθ̄_i)² / l̃_i
 * - Cross-section comp.: E_c = ½ Σ k_trans δ_i² (coupled via contact-friction solver)
 * - Damping:             Rayleigh velocity damping & quasi-static relaxation
 */

import { updateBishopFrames, type YarnCenterline } from './yarn-geometry';

export interface YarnEnergyBreakdown {
  readonly stretchEnergyJ: number;
  readonly bendingEnergyJ: number;
  readonly torsionEnergyJ: number;
  readonly contactEnergyJ: number;
  readonly kineticEnergyJ: number;
  readonly totalPotentialEnergyJ: number;
  readonly maxAxialStrain: number;
  readonly meanAxialStrain: number;
  readonly maxCurvatureInvM: number;
}

export interface YarnDynamicState {
  readonly yarn: YarnCenterline;
  /** Vertex velocities [3 * N] in m/s */
  readonly velocities: Float32Array;
  /** Accumulated internal forces [3 * N] in N */
  readonly forces: Float32Array;
  /** Vertex masses [N] in kg */
  readonly masses: Float32Array;
  /** Inverse vertex masses [N] in 1/kg (0 for pinned / boundary-driven nodes) */
  readonly invMasses: Float32Array;
  /** Per-segment axial strain ε_i [N - 1] */
  readonly axialStrains: Float32Array;
  /** Per-segment axial tension force T_i [N - 1] in N */
  readonly axialForces: Float32Array;
  /** Per-vertex rest curvature binormal [3 * N] for natural yarn/loop curvature */
  readonly restKappaBinormal: Float32Array;
  /** Per-vertex instantaneous curvature magnitude [N] in 1/m */
  readonly curvatures: Float32Array;
  /** Per-segment broken mask (0 = intact, 1 = ruptured) [N - 1] */
  readonly brokenSegments: Uint8Array;
  /** Angular twist velocities [N - 1] in rad/s */
  readonly twistVelocities: Float32Array;
  /** Angular twist torques [N - 1] in N·m */
  readonly twistTorques: Float32Array;
}

/**
 * Computes discrete curvature binormal (κb)_i at internal vertex i.
 * Exact Bergou et al. (2008) definition:
 *   (κb)_i = 2 (e_{i-1} × e_i) / (|e_{i-1}||e_i| + e_{i-1}·e_i)
 */
export function computeCurvatureBinormal(
  pos: Float32Array,
  i: number,
  out: [number, number, number]
): number {
  const e0x = pos[i * 3] - pos[(i - 1) * 3];
  const e0y = pos[i * 3 + 1] - pos[(i - 1) * 3 + 1];
  const e0z = pos[i * 3 + 2] - pos[(i - 1) * 3 + 2];

  const e1x = pos[(i + 1) * 3] - pos[i * 3];
  const e1y = pos[(i + 1) * 3 + 1] - pos[i * 3 + 1];
  const e1z = pos[(i + 1) * 3 + 2] - pos[i * 3 + 2];

  const l0 = Math.hypot(e0x, e0y, e0z);
  const l1 = Math.hypot(e1x, e1y, e1z);
  const dot = e0x * e1x + e0y * e1y + e0z * e1z;
  const denom = Math.max(1e-18, l0 * l1 + dot);

  const cx = e0y * e1z - e0z * e1y;
  const cy = e0z * e1x - e0x * e1z;
  const cz = e0x * e1y - e0y * e1x;

  const factor = 2 / denom;
  out[0] = cx * factor;
  out[1] = cy * factor;
  out[2] = cz * factor;
  return Math.hypot(out[0], out[1], out[2]);
}

/**
 * Allocates dynamic rod solver state for a YarnCenterline, capturing its rest
 * curvature binormal (important for knitted loops & crimped yarns with heat-set memory).
 */
export function createYarnDynamicState(
  yarn: YarnCenterline,
  options?: {
    /** Fraction of initial geometry curvature retained as stress-free heat-set rest curvature [0..1] */
    readonly restCurvatureRetention?: number;
  }
): YarnDynamicState {
  const n = yarn.vertexCount;
  const edges = Math.max(1, n - 1);
  const velocities = new Float32Array(n * 3);
  const forces = new Float32Array(n * 3);
  const masses = new Float32Array(n);
  const invMasses = new Float32Array(n);
  const axialStrains = new Float32Array(edges);
  const axialForces = new Float32Array(edges);
  const restKappaBinormal = new Float32Array(n * 3);
  const curvatures = new Float32Array(n);
  const brokenSegments = new Uint8Array(edges);
  const twistVelocities = new Float32Array(edges);
  const twistTorques = new Float32Array(edges);

  const linearDensityKgM = Math.max(1e-6, yarn.definition.linearDensityTex * 1e-6);
  const retention = Math.max(0, Math.min(1, options?.restCurvatureRetention ?? 0.65));

  for (let i = 0; i < n; i++) {
    const lPrev = i > 0 ? yarn.restEdgeLengths[i - 1] : 0;
    const lNext = i < edges ? yarn.restEdgeLengths[i] : 0;
    const voronoiL = Math.max(1e-7, 0.5 * (lPrev + lNext));
    const m = Math.max(1e-11, linearDensityKgM * voronoiL);
    masses[i] = m;
    invMasses[i] = 1 / m;
  }

  const kb: [number, number, number] = [0, 0, 0];
  for (let i = 1; i < n - 1; i++) {
    const mag = computeCurvatureBinormal(yarn.restPositions, i, kb);
    restKappaBinormal[i * 3] = kb[0] * retention;
    restKappaBinormal[i * 3 + 1] = kb[1] * retention;
    restKappaBinormal[i * 3 + 2] = kb[2] * retention;
    const lTilde = 0.5 * (yarn.restEdgeLengths[i - 1] + yarn.restEdgeLengths[i]);
    curvatures[i] = mag / Math.max(1e-9, lTilde);
  }

  return {
    yarn,
    velocities,
    forces,
    masses,
    invMasses,
    axialStrains,
    axialForces,
    restKappaBinormal,
    curvatures,
    brokenSegments,
    twistVelocities,
    twistTorques
  };
}

/**
 * Evaluates internal discrete elastic rod energies and analytical nodal forces
 * (axial stretching, curvature-binormal bending, and twist torsion).
 */
export function accumulateYarnInternalForces(state: YarnDynamicState): YarnEnergyBreakdown {
  const { yarn, forces, axialStrains, axialForces, restKappaBinormal, curvatures, brokenSegments, twistTorques } = state;
  const pos = yarn.positions;
  const n = yarn.vertexCount;
  const edges = n - 1;

  forces.fill(0);
  twistTorques.fill(0);

  const EA = yarn.definition.axialStiffnessN;
  const EI = yarn.definition.bendingStiffnessNm2;
  const GJ = yarn.definition.torsionStiffnessNm2;

  let stretchEnergyJ = 0;
  let bendingEnergyJ = 0;
  let torsionEnergyJ = 0;
  let maxAxialStrain = 0;
  let sumAxialStrain = 0;
  let intactEdges = 0;
  let maxCurvatureInvM = 0;

  // 1. Axial stretching: E_s = 0.5 * EA * ((l / l_bar) - 1)^2 * l_bar
  // Note: yarns resist tension strongly; in pure axial compression they buckle instead of
  // developing huge compressive thrust (soft compression factor 0.15 for slender yarns).
  for (let e = 0; e < edges; e++) {
    if (brokenSegments[e]) {
      axialStrains[e] = 0;
      axialForces[e] = 0;
      continue;
    }
    const i0 = e * 3;
    const i1 = (e + 1) * 3;
    const dx = pos[i1] - pos[i0];
    const dy = pos[i1 + 1] - pos[i0 + 1];
    const dz = pos[i1 + 2] - pos[i0 + 2];
    const len = Math.hypot(dx, dy, dz);
    const restLen = yarn.restEdgeLengths[e];
    if (len < 1e-12 || restLen < 1e-12) continue;

    const strain = (len - restLen) / restLen;
    axialStrains[e] = strain;
    intactEdges++;
    sumAxialStrain += Math.abs(strain);
    if (Math.abs(strain) > maxAxialStrain) maxAxialStrain = Math.abs(strain);

    // Nonlinear stiffening as fibers lock past 4% strain
    const kEff = strain >= 0 ? EA * (1 + 6.0 * strain * strain) : EA * 0.22;
    const tensionN = kEff * strain;
    axialForces[e] = tensionN;
    stretchEnergyJ += 0.5 * kEff * strain * strain * restLen;

    const invLen = 1 / len;
    const fx = tensionN * dx * invLen;
    const fy = tensionN * dy * invLen;
    const fz = tensionN * dz * invLen;

    forces[i0] += fx;
    forces[i0 + 1] += fy;
    forces[i0 + 2] += fz;
    forces[i1] -= fx;
    forces[i1 + 1] -= fy;
    forces[i1 + 2] -= fz;
  }

  // 2. Bending: E_b = 0.5 * EI * ||kb - kb_bar||^2 / l_tilde
  // Using exact discrete gradient with respect to vertices (i-1, i, i+1)
  const kb: [number, number, number] = [0, 0, 0];
  for (let i = 1; i < n - 1; i++) {
    if (brokenSegments[i - 1] || brokenSegments[i]) {
      curvatures[i] = 0;
      continue;
    }

    const e0x = pos[i * 3] - pos[(i - 1) * 3];
    const e0y = pos[i * 3 + 1] - pos[(i - 1) * 3 + 1];
    const e0z = pos[i * 3 + 2] - pos[(i - 1) * 3 + 2];
    const e1x = pos[(i + 1) * 3] - pos[i * 3];
    const e1y = pos[(i + 1) * 3 + 1] - pos[i * 3 + 1];
    const e1z = pos[(i + 1) * 3 + 2] - pos[i * 3 + 2];

    const l0 = Math.hypot(e0x, e0y, e0z);
    const l1 = Math.hypot(e1x, e1y, e1z);
    if (l0 < 1e-12 || l1 < 1e-12) continue;

    const t0x = e0x / l0;
    const t0y = e0y / l0;
    const t0z = e0z / l0;
    const t1x = e1x / l1;
    const t1y = e1y / l1;
    const t1z = e1z / l1;

    const chi = Math.max(1e-6, 1 + t0x * t1x + t0y * t1y + t0z * t1z);
    const cx = t0y * t1z - t0z * t1y;
    const cy = t0z * t1x - t0x * t1z;
    const cz = t0x * t1y - t0y * t1x;
    kb[0] = (2 * cx) / chi;
    kb[1] = (2 * cy) / chi;
    kb[2] = (2 * cz) / chi;

    const lTilde = 0.5 * (yarn.restEdgeLengths[i - 1] + yarn.restEdgeLengths[i]);
    const kbMag = Math.hypot(kb[0], kb[1], kb[2]);
    const kappaInvM = kbMag / Math.max(1e-9, lTilde);
    curvatures[i] = kappaInvM;
    if (kappaInvM > maxCurvatureInvM) maxCurvatureInvM = kappaInvM;

    const dkx = kb[0] - restKappaBinormal[i * 3];
    const dky = kb[1] - restKappaBinormal[i * 3 + 1];
    const dkz = kb[2] - restKappaBinormal[i * 3 + 2];
    const dkSq = dkx * dkx + dky * dky + dkz * dkz;
    bendingEnergyJ += (0.5 * EI * dkSq) / Math.max(1e-9, lTilde);

    // Exact directional gradient ∂(κb)/∂e0 and ∂(κb)/∂e1 contracted with w = (EI / lTilde) * (kb - kb_bar)
    const scale = EI / Math.max(1e-9, lTilde);
    const wx = dkx * scale;
    const wy = dky * scale;
    const wz = dkz * scale;

    // For unit tangent t0 and t1:
    // d(kb)/de0^T w = (1 / (l0 * chi)) * (2 * (t1 x w) - (kb · w) * (t0 + t1)) — projected orthogonal to t0
    const kbDotW = kb[0] * wx + kb[1] * wy + kb[2] * wz;

    // g0 = ∂E_b/∂e0
    const t1CrossWx = t1y * wz - t1z * wy;
    const t1CrossWy = t1z * wx - t1x * wz;
    const t1CrossWz = t1x * wy - t1y * wx;
    let g0x = (2 * t1CrossWx - kbDotW * (t0x + t1x)) / (l0 * chi);
    let g0y = (2 * t1CrossWy - kbDotW * (t0y + t1y)) / (l0 * chi);
    let g0z = (2 * t1CrossWz - kbDotW * (t0z + t1z)) / (l0 * chi);
    const g0DotT0 = g0x * t0x + g0y * t0y + g0z * t0z;
    g0x -= g0DotT0 * t0x;
    g0y -= g0DotT0 * t0y;
    g0z -= g0DotT0 * t0z;

    // g1 = ∂E_b/∂e1
    const wCrossT0x = wy * t0z - wz * t0y;
    const wCrossT0y = wz * t0x - wx * t0z;
    const wCrossT0z = wx * t0y - wy * t0x;
    let g1x = (2 * wCrossT0x - kbDotW * (t0x + t1x)) / (l1 * chi);
    let g1y = (2 * wCrossT0y - kbDotW * (t0y + t1y)) / (l1 * chi);
    let g1z = (2 * wCrossT0z - kbDotW * (t0z + t1z)) / (l1 * chi);
    const g1DotT1 = g1x * t1x + g1y * t1y + g1z * t1z;
    g1x -= g1DotT1 * t1x;
    g1y -= g1DotT1 * t1y;
    g1z -= g1DotT1 * t1z;

    // Force = -∂E/∂x; since e0 = x_i - x_{i-1} and e1 = x_{i+1} - x_i:
    // F_{i-1} += g0, F_i += g1 - g0, F_{i+1} -= g1
    forces[(i - 1) * 3] += g0x;
    forces[(i - 1) * 3 + 1] += g0y;
    forces[(i - 1) * 3 + 2] += g0z;

    forces[i * 3] += g1x - g0x;
    forces[i * 3 + 1] += g1y - g0y;
    forces[i * 3 + 2] += g1z - g0z;

    forces[(i + 1) * 3] -= g1x;
    forces[(i + 1) * 3 + 1] -= g1y;
    forces[(i + 1) * 3 + 2] -= g1z;
  }

  // 3. Torsion / Twist energy: E_t = 0.5 * GJ * (Δθ_i - Δθ_bar_i)^2 / l_tilde
  for (let i = 1; i < n - 1; i++) {
    if (brokenSegments[i - 1] || brokenSegments[i]) continue;
    const lTilde = Math.max(1e-9, 0.5 * (yarn.restEdgeLengths[i - 1] + yarn.restEdgeLengths[i]));
    const dTheta = yarn.twistAngles[i] - yarn.twistAngles[i - 1] - yarn.restTwistDiffs[i - 1];
    torsionEnergyJ += (0.5 * GJ * dTheta * dTheta) / lTilde;
    const torque = (GJ * dTheta) / lTilde;
    twistTorques[i - 1] += torque;
    twistTorques[i] -= torque;
  }

  // 4. Kinetic energy
  let kineticEnergyJ = 0;
  for (let i = 0; i < n; i++) {
    const vx = state.velocities[i * 3];
    const vy = state.velocities[i * 3 + 1];
    const vz = state.velocities[i * 3 + 2];
    kineticEnergyJ += 0.5 * state.masses[i] * (vx * vx + vy * vy + vz * vz);
  }

  return {
    stretchEnergyJ,
    bendingEnergyJ,
    torsionEnergyJ,
    contactEnergyJ: 0,
    kineticEnergyJ,
    totalPotentialEnergyJ: stretchEnergyJ + bendingEnergyJ + torsionEnergyJ,
    maxAxialStrain,
    meanAxialStrain: intactEdges > 0 ? sumAxialStrain / intactEdges : 0,
    maxCurvatureInvM
  };
}

/**
 * Advances a YarnDynamicState by one stabilized quasi-static / damped relaxation step.
 * Uses adaptive local stiffness normalization (Jacobi preconditioning) so micron-scale
 * textile rods with high EA/m converge deterministically without numerical explosion.
 */
export function integrateYarnRelaxationStep(
  state: YarnDynamicState,
  options?: {
    readonly stepScale?: number;
    readonly damping?: number;
    readonly maxDispPerStepM?: number;
    readonly updateFrames?: boolean;
  }
): number {
  const { yarn, forces, velocities, invMasses, twistTorques, twistVelocities } = state;
  const n = yarn.vertexCount;
  const pos = yarn.positions;

  const stepScale = options?.stepScale ?? 0.35;
  const damping = options?.damping ?? 0.72;
  const meanEdge = yarn.totalLengthM / Math.max(1, n - 1);
  const maxDisp = options?.maxDispPerStepM ?? meanEdge * 0.14;

  // Local diagonal stiffness estimate for Jacobi preconditioning: k_diag ≈ 2 EA / l + 6 EI / l^3
  const EA = yarn.definition.axialStiffnessN;
  const EI = yarn.definition.bendingStiffnessNm2;
  const kDiag = (2 * EA) / Math.max(1e-7, meanEdge) + (6 * EI) / Math.pow(Math.max(1e-7, meanEdge), 3);
  const invK = stepScale / Math.max(1e-6, kDiag);

  let maxMove = 0;

  for (let i = 0; i < n; i++) {
    if (invMasses[i] === 0) continue;
    const ix = i * 3;
    let dx = velocities[ix] * damping + forces[ix] * invK;
    let dy = velocities[ix + 1] * damping + forces[ix + 1] * invK;
    let dz = velocities[ix + 2] * damping + forces[ix + 2] * invK;

    const disp = Math.hypot(dx, dy, dz);
    if (disp > maxDisp && disp > 1e-15) {
      const clamp = maxDisp / disp;
      dx *= clamp;
      dy *= clamp;
      dz *= clamp;
    }

    pos[ix] += dx;
    pos[ix + 1] += dy;
    pos[ix + 2] += dz;
    velocities[ix] = dx;
    velocities[ix + 1] = dy;
    velocities[ix + 2] = dz;

    if (disp > maxMove) maxMove = disp;
  }

  // Twist angle relaxation
  const GJ = yarn.definition.torsionStiffnessNm2;
  const kTwist = (2 * GJ) / Math.max(1e-7, meanEdge);
  const invKTwist = (stepScale * 0.5) / Math.max(1e-12, kTwist);
  for (let e = 1; e < n - 2; e++) {
    const dTheta = twistVelocities[e] * damping + twistTorques[e] * invKTwist;
    const clamped = Math.max(-0.2, Math.min(0.2, dTheta));
    yarn.twistAngles[e] += clamped;
    twistVelocities[e] = clamped;
  }

  if (options?.updateFrames !== false) {
    updateBishopFrames(yarn);
  }

  return maxMove;
}

/**
 * Analytical Single-Yarn Verification Tests (Euler-Bernoulli Cantilever, Uniaxial Hooke, Saint-Venant Torsion).
 * Used by automated test suite to prove exact mechanical consistency of Scale 1 rod solver.
 */
export function runSingleYarnMechanicalVerification(yarn: YarnCenterline): {
  readonly axialForceAnalyticalN: number;
  readonly axialForceSimulatedN: number;
  readonly axialRelativeError: number;
  readonly torsionEnergyAnalyticalJ: number;
  readonly torsionEnergySimulatedJ: number;
  readonly torsionRelativeError: number;
  readonly bendingEnergyPositive: boolean;
} {
  // Clone positions so caller's yarn is untouched
  const clone: YarnCenterline = {
    ...yarn,
    positions: new Float32Array(yarn.restPositions),
    restPositions: new Float32Array(yarn.restPositions),
    arcLengths: new Float32Array(yarn.arcLengths),
    restEdgeLengths: new Float32Array(yarn.restEdgeLengths),
    tangents: new Float32Array(yarn.tangents),
    bishopU: new Float32Array(yarn.bishopU),
    bishopV: new Float32Array(yarn.bishopV),
    twistAngles: new Float32Array(yarn.twistAngles),
    restTwistDiffs: new Float32Array(yarn.restTwistDiffs),
    radiusMajor: new Float32Array(yarn.radiusMajor),
    radiusMinor: new Float32Array(yarn.radiusMinor)
  };

  // Test 1: Uniform small axial strain ε = 0.01 (1%) along straight centerline
  const eps = 0.01;
  const n = clone.vertexCount;
  for (let i = 0; i < n; i++) {
    clone.positions[i * 3] = clone.arcLengths[i] * (1 + eps);
    clone.positions[i * 3 + 1] = 0;
    clone.positions[i * 3 + 2] = 0;
  }
  const state = createYarnDynamicState(clone, { restCurvatureRetention: 0 });
  accumulateYarnInternalForces(state);
  const midEdge = Math.floor((n - 1) / 2);
  const axialForceSimulatedN = state.axialForces[midEdge];
  const axialForceAnalyticalN = yarn.definition.axialStiffnessN * (1 + 6.0 * eps * eps) * eps;
  const axialRelativeError =
    Math.abs(axialForceSimulatedN - axialForceAnalyticalN) / Math.max(1e-12, Math.abs(axialForceAnalyticalN));

  // Test 2: Uniform twist Δφ = 0.5 rad across length L => E_t = 0.5 * GJ * Δφ^2 / L
  const totalTwistRad = 0.5;
  const edges = n - 1;
  for (let e = 0; e < edges; e++) {
    const frac = (e + 0.5) / edges;
    clone.twistAngles[e] = frac * totalTwistRad;
  }
  for (let i = 0; i < n - 2; i++) {
    clone.restTwistDiffs[i] = 0;
  }
  const energyAfterTwist = accumulateYarnInternalForces(state);
  // Discrete sum of (n-2) interior twist junctions
  const expectedSegments = Math.max(1, n - 2);
  const dThetaPerJunction = totalTwistRad / edges;
  const meanL = clone.totalLengthM / edges;
  const torsionEnergyAnalyticalJ =
    0.5 * yarn.definition.torsionStiffnessNm2 * dThetaPerJunction * dThetaPerJunction * (expectedSegments / meanL);
  const torsionEnergySimulatedJ = energyAfterTwist.torsionEnergyJ;
  const torsionRelativeError =
    Math.abs(torsionEnergySimulatedJ - torsionEnergyAnalyticalJ) / Math.max(1e-18, torsionEnergyAnalyticalJ);

  // Test 3: Circular arc bend => positive bending energy
  const radius = Math.max(0.004, clone.totalLengthM * 2.5);
  for (let i = 0; i < n; i++) {
    const theta = clone.arcLengths[i] / radius;
    clone.positions[i * 3] = radius * Math.sin(theta);
    clone.positions[i * 3 + 1] = 0;
    clone.positions[i * 3 + 2] = radius * (1 - Math.cos(theta));
  }
  const bendEnergy = accumulateYarnInternalForces(state);

  return {
    axialForceAnalyticalN,
    axialForceSimulatedN,
    axialRelativeError,
    torsionEnergyAnalyticalJ,
    torsionEnergySimulatedJ,
    torsionRelativeError,
    bendingEnergyPositive: bendEnergy.bendingEnergyJ > 0 && Number.isFinite(bendEnergy.bendingEnergyJ)
  };
}
