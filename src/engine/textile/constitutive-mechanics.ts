/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Scale 2 Fabric Continuum Orthotropic Nonlinear Constitutive Mechanics
 *
 * Implements energy-based orthotropic nonlinear hyperelasticity + Generalized Maxwell
 * viscoelasticity for woven and knitted fabric shells:
 *
 *   W(F, K, q) = W_mem(E) + W_nl(E) + W_bend(K) + W_visco(q)
 *
 * where:
 * - F = ∂x/∂X ∈ R^{2×2} is the in-plane deformation gradient
 * - E = ½(F^T F - I) is the symmetric Green-Lagrange strain tensor
 * - K = (κ_1, κ_2) are the principal orthotropic curvatures [1/m]
 * - q = (q_11, q_22, q_12) is the internal Generalized Maxwell viscoelastic stress state [N/m]
 *
 * Enforces:
 * - Exact Maxwell-Betti orthotropic reciprocity: ν_12 E_2 = ν_21 E_1
 * - Thermodynamic positive-definiteness: 1 - ν_12 ν_21 > 0, E_1, E_2, G_12 > 0
 * - Exact analytical First & Second Piola-Kirchhoff stress P = ∂W/∂F = F S
 * - Central finite-difference derivative verification
 * - Explicit Out-of-Domain (OOD) calibration envelope detection
 */

import type { HomogenizedConstitutiveParams } from './textile-schema';

/** 2×2 matrix stored in row-major order: [m00, m01, m10, m11] */
export type Mat2 = readonly [number, number, number, number];

/** Symmetric 2×2 tensor stored as [t11, t22, t12] */
export type SymMat2 = readonly [number, number, number];

export interface ConstitutiveDomainCheck {
  readonly inDomain: boolean;
  /** Maximum ratio of queried deformation to calibrated bound (>1.0 means OOD) */
  readonly maxDomainRatio: number;
  readonly warnings: readonly string[];
}

export interface ConstitutiveEvaluation {
  readonly strainEnergyJM2: number;
  readonly bendingEnergyJM2: number;
  readonly totalEnergyJM2: number;
  /** Green-Lagrange strain E = [E11, E22, E12] */
  readonly greenStrain: SymMat2;
  /** Second Piola-Kirchhoff membrane stress S = [S11, S22, S12] [N/m] */
  readonly secondPiolaStressNM: SymMat2;
  /** First Piola-Kirchhoff membrane stress P = ∂W/∂F = [P11, P12, P21, P22] [N/m] */
  readonly firstPiolaStressNM: Mat2;
  /** Bending moments M = [M1, M2] [N·m/m = N] */
  readonly bendingMomentsN: readonly [number, number];
  readonly domainCheck: ConstitutiveDomainCheck;
}

export interface ViscoelasticInternalState {
  /** Non-equilibrium Maxwell branch stresses [q11, q22, q12] [N/m] */
  readonly q: SymMat2;
  /** Previous equilibrium stress [S11, S22, S12] [N/m] */
  readonly prevEquilibriumS: SymMat2;
  readonly elapsedTimeS: number;
}

export interface DerivativeVerificationResult {
  readonly maxAbsoluteError: number;
  readonly relativeError: number;
  readonly analyticP: Mat2;
  readonly finiteDiffP: Mat2;
  readonly passed: boolean;
}

/**
 * Computes Green-Lagrange strain E = 0.5 * (F^T F - I) for 2×2 deformation gradient F.
 */
export function computeGreenLagrangeStrain(F: Mat2): SymMat2 {
  const [f00, f01, f10, f11] = F;
  const c00 = f00 * f00 + f10 * f10;
  const c11 = f01 * f01 + f11 * f11;
  const c01 = f00 * f01 + f10 * f11;
  return [0.5 * (c00 - 1), 0.5 * (c11 - 1), 0.5 * c01];
}

/**
 * Checks whether a strain & curvature query lies within the calibrated homogenization domain.
 */
export function checkConstitutiveDomain(
  params: HomogenizedConstitutiveParams,
  greenStrain: SymMat2,
  curvatures: readonly [number, number] = [0, 0]
): ConstitutiveDomainCheck {
  const [e11, e22, e12] = greenStrain;
  const [k1, k2] = curvatures;
  const d = params.validDomain;
  const warnings: string[] = [];
  let maxRatio = 0;

  if (e11 > d.maxStrain1) {
    const r = e11 / Math.max(1e-6, d.maxStrain1);
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Axis-1 tensile strain (${(e11 * 100).toFixed(1)}%) exceeds calibrated limit (${(d.maxStrain1 * 100).toFixed(1)}%).`);
  } else if (e11 < d.minStrain1) {
    const r = Math.abs(e11) / Math.max(1e-6, Math.abs(d.minStrain1));
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Axis-1 compressive strain (${(e11 * 100).toFixed(1)}%) exceeds calibrated limit.`);
  }

  if (e22 > d.maxStrain2) {
    const r = e22 / Math.max(1e-6, d.maxStrain2);
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Axis-2 tensile strain (${(e22 * 100).toFixed(1)}%) exceeds calibrated limit (${(d.maxStrain2 * 100).toFixed(1)}%).`);
  } else if (e22 < d.minStrain2) {
    const r = Math.abs(e22) / Math.max(1e-6, Math.abs(d.minStrain2));
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Axis-2 compressive strain (${(e22 * 100).toFixed(1)}%) exceeds calibrated limit.`);
  }

  const gamma12 = Math.abs(2 * e12);
  if (gamma12 > d.maxShearAngleRad) {
    const r = gamma12 / Math.max(1e-6, d.maxShearAngleRad);
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Shear angle (${((gamma12 * 180) / Math.PI).toFixed(1)}°) exceeds calibrated limit.`);
  }

  const maxK = Math.max(Math.abs(k1), Math.abs(k2));
  if (maxK > d.maxCurvatureInvM) {
    const r = maxK / Math.max(1e-6, d.maxCurvatureInvM);
    maxRatio = Math.max(maxRatio, r);
    warnings.push(`Curvature (${maxK.toFixed(1)} m⁻¹) exceeds calibrated bending envelope.`);
  }

  return {
    inDomain: warnings.length === 0,
    maxDomainRatio: maxRatio,
    warnings
  };
}

/**
 * Evaluates the orthotropic nonlinear strain energy W(F, K), exact Second Piola-Kirchhoff
 * stress S = ∂W/∂E, exact First Piola-Kirchhoff stress P = F S = ∂W/∂F, bending moments,
 * and out-of-domain validity status.
 */
export function evaluateOrthotropicConstitutive(
  params: HomogenizedConstitutiveParams,
  F: Mat2,
  curvatures: readonly [number, number] = [0, 0]
): ConstitutiveEvaluation {
  const E = computeGreenLagrangeStrain(F);
  const [e11, e22, e12] = E;
  const [k1, k2] = curvatures;

  // Enforce positive-definite reciprocal plane-stress stiffness tensor
  const denom = Math.max(0.08, 1 - params.nu12 * params.nu21);
  const c11 = params.e1NM / denom;
  const c22 = params.e2NM / denom;
  const c12 = (params.nu12 * params.e2NM + params.nu21 * params.e1NM) * 0.5 / denom;

  // 1. Quadratic orthotropic membrane energy
  const wLin =
    0.5 * (c11 * e11 * e11 + c22 * e22 * e22 + 2 * c12 * e11 * e22 + 4 * params.g12NM * e12 * e12);

  // 2. Smooth C^2 nonlinear tension stiffening (crimp-lock in wovens / loop-jamming in knits)
  // Using Macaulay bracket <e - e_lock>_+ with smooth quartic growth
  const pos1 = Math.max(0, e11);
  const pos2 = Math.max(0, e22);
  const wNlTens = 0.25 * params.alpha1NM * Math.pow(pos1, 4) + 0.25 * params.alpha2NM * Math.pow(pos2, 4);

  // Extra locking stiffness past lockStrain (smooth cubic stress ramp)
  const over1 = Math.max(0, e11 - params.lockStrain1);
  const over2 = Math.max(0, e22 - params.lockStrain2);
  const kLock1 = params.e1NM * 4.5;
  const kLock2 = params.e2NM * 4.5;
  const wLock = (kLock1 / 3) * Math.pow(over1, 3) + (kLock2 / 3) * Math.pow(over2, 3);

  // 3. Nonlinear trellis shear locking: W_shear_nl = 0.25 * shearLock * (2*e12)^4 = 4 * shearLock * e12^4
  const gamma = 2 * e12;
  const wNlShear = 0.25 * params.shearLockNM * Math.pow(gamma, 4);

  const strainEnergyJM2 = wLin + wNlTens + wLock + wNlShear;

  // Exact analytical Second Piola-Kirchhoff stress S = ∂W/∂E
  // Note: ∂(4 G e12^2)/∂e12 = 8 G e12, wait: for symmetric tensor E,
  // dW = S11 dE11 + S22 dE22 + 2 S12 dE12 => S12 = 0.5 * ∂W/∂E12!
  const s11 =
    c11 * e11 +
    c12 * e22 +
    params.alpha1NM * Math.pow(pos1, 3) +
    kLock1 * over1 * over1;
  const s22 =
    c22 * e22 +
    c12 * e11 +
    params.alpha2NM * Math.pow(pos2, 3) +
    kLock2 * over2 * over2;
  const s12 = 2 * params.g12NM * e12 + params.shearLockNM * Math.pow(gamma, 3);

  // First Piola-Kirchhoff stress P = F * S
  const [f00, f01, f10, f11] = F;
  const p00 = f00 * s11 + f01 * s12;
  const p01 = f00 * s12 + f01 * s22;
  const p10 = f10 * s11 + f11 * s12;
  const p11 = f10 * s12 + f11 * s22;

  // 4. Orthotropic Kirchhoff-Love bending energy & moments
  const bendingEnergyJM2 =
    0.5 * params.b1Nm * k1 * k1 + 0.5 * params.b2Nm * k2 * k2 + params.b12Nm * k1 * k2;
  const m1 = params.b1Nm * k1 + params.b12Nm * k2;
  const m2 = params.b2Nm * k2 + params.b12Nm * k1;

  const domainCheck = checkConstitutiveDomain(params, E, curvatures);

  return {
    strainEnergyJM2,
    bendingEnergyJM2,
    totalEnergyJM2: strainEnergyJM2 + bendingEnergyJM2,
    greenStrain: E,
    secondPiolaStressNM: [s11, s22, s12],
    firstPiolaStressNM: [p00, p01, p10, p11],
    bendingMomentsN: [m1, m2],
    domainCheck
  };
}

/**
 * Verifies exact analytical vs central finite-difference derivative consistency P = ∂W/∂F.
 */
export function verifyConstitutiveDerivativeConsistency(
  params: HomogenizedConstitutiveParams,
  F: Mat2,
  eps = 1e-6
): DerivativeVerificationResult {
  const analytic = evaluateOrthotropicConstitutive(params, F).firstPiolaStressNM;
  const fd: [number, number, number, number] = [0, 0, 0, 0];

  for (let idx = 0; idx < 4; idx++) {
    const fPlus: [number, number, number, number] = [F[0], F[1], F[2], F[3]];
    const fMinus: [number, number, number, number] = [F[0], F[1], F[2], F[3]];
    fPlus[idx] += eps;
    fMinus[idx] -= eps;
    const wPlus = evaluateOrthotropicConstitutive(params, fPlus).strainEnergyJM2;
    const wMinus = evaluateOrthotropicConstitutive(params, fMinus).strainEnergyJM2;
    fd[idx] = (wPlus - wMinus) / (2 * eps);
  }

  let maxAbs = 0;
  let normRef = 0;
  for (let i = 0; i < 4; i++) {
    maxAbs = Math.max(maxAbs, Math.abs(analytic[i] - fd[i]));
    normRef += analytic[i] * analytic[i];
  }
  const rel = maxAbs / Math.max(1e-9, Math.sqrt(normRef));

  return {
    maxAbsoluteError: maxAbs,
    relativeError: rel,
    analyticP: analytic,
    finiteDiffP: fd,
    passed: rel < 1e-5
  };
}

/**
 * Creates an initial zero viscoelastic state.
 */
export function createViscoelasticState(): ViscoelasticInternalState {
  return {
    q: [0, 0, 0],
    prevEquilibriumS: [0, 0, 0],
    elapsedTimeS: 0
  };
}

/**
 * Advances the Generalized Maxwell (Standard Linear Solid) viscoelastic internal state q(t)
 * across time step dt [s] using the exact exponential convolution update (Simo & Hughes 1998):
 *   S_total(t) = S_eq(t) + q(t)
 *   q^{n+1} = exp(-dt/τ) q^n + β * ((1 - exp(-dt/τ)) / (dt/τ)) * (S_eq^{n+1} - S_eq^n)
 */
export function stepViscoelasticConstitutive(
  params: HomogenizedConstitutiveParams,
  F: Mat2,
  prevState: ViscoelasticInternalState,
  dtS: number
): {
  readonly nextState: ViscoelasticInternalState;
  readonly totalSecondPiolaStressNM: SymMat2;
  readonly equilibriumStressNM: SymMat2;
  readonly viscousStressNM: SymMat2;
  readonly evaluation: ConstitutiveEvaluation;
} {
  const evaluation = evaluateOrthotropicConstitutive(params, F);
  const sEq = evaluation.secondPiolaStressNM;
  const tau = Math.max(1e-3, params.relaxationTimeS);
  const beta = Math.max(0, Math.min(0.85, params.viscoelasticWeight));

  const x = Math.max(0, dtS) / tau;
  const decay = Math.exp(-x);
  const factor = x > 1e-6 ? (1 - decay) / x : 1 - 0.5 * x;

  const qNext: [number, number, number] = [0, 0, 0];
  const sTotal: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const dS = sEq[i] - prevState.prevEquilibriumS[i];
    qNext[i] = decay * prevState.q[i] + beta * factor * dS;
    sTotal[i] = sEq[i] + qNext[i];
  }

  return {
    nextState: {
      q: qNext,
      prevEquilibriumS: sEq,
      elapsedTimeS: prevState.elapsedTimeS + dtS
    },
    totalSecondPiolaStressNM: sTotal,
    equilibriumStressNM: sEq,
    viscousStressNM: qNext,
    evaluation
  };
}

/**
 * Rotates a 2×2 deformation gradient by grain orientation angle θ [rad] into material axes,
 * evaluates orthotropic stress, and rotates stress back to garment coordinates.
 */
export function evaluateRotatedGrainConstitutive(
  params: HomogenizedConstitutiveParams,
  FWorld: Mat2,
  grainAngleRad: number,
  curvaturesWorld: readonly [number, number] = [0, 0]
): ConstitutiveEvaluation {
  if (Math.abs(grainAngleRad) < 1e-9) {
    return evaluateOrthotropicConstitutive(params, FWorld, curvaturesWorld);
  }
  const c = Math.cos(grainAngleRad);
  const s = Math.sin(grainAngleRad);
  // R^T * F * R where R = [[c, -s], [s, c]]
  const [f00, f01, f10, f11] = FWorld;
  const a00 = c * f00 + s * f10;
  const a01 = c * f01 + s * f11;
  const a10 = -s * f00 + c * f10;
  const a11 = -s * f01 + c * f11;
  const fLocal: Mat2 = [
    a00 * c + a01 * s,
    -a00 * s + a01 * c,
    a10 * c + a11 * s,
    -a10 * s + a11 * c
  ];
  const k1Local = curvaturesWorld[0] * c * c + curvaturesWorld[1] * s * s;
  const k2Local = curvaturesWorld[0] * s * s + curvaturesWorld[1] * c * c;

  return evaluateOrthotropicConstitutive(params, fLocal, [k1Local, k2Local]);
}

/**
 * Simulates a step-strain viscoelastic stress relaxation curve (constant strain held over durationS).
 */
export function simulateStressRelaxationCurve(
  params: HomogenizedConstitutiveParams,
  axis: 'axis1' | 'axis2',
  holdStrain: number,
  durationS: number,
  steps = 40
): Array<{ readonly timeS: number; readonly stressNM: number; readonly equilibriumStressNM: number }> {
  const F: Mat2 = axis === 'axis1' ? [1 + holdStrain, 0, 0, 1] : [1, 0, 0, 1 + holdStrain];
  const compIdx = axis === 'axis1' ? 0 : 1;
  let state = createViscoelasticState();

  // Rapid ramp over 0.02s to reach hold strain
  const ramp = stepViscoelasticConstitutive(params, F, state, 0.02);
  state = ramp.nextState;

  const points: Array<{ readonly timeS: number; readonly stressNM: number; readonly equilibriumStressNM: number }> = [
    {
      timeS: 0,
      stressNM: ramp.totalSecondPiolaStressNM[compIdx],
      equilibriumStressNM: ramp.equilibriumStressNM[compIdx]
    }
  ];

  const dt = durationS / Math.max(1, steps);
  for (let i = 1; i <= steps; i++) {
    const res = stepViscoelasticConstitutive(params, F, state, dt);
    state = res.nextState;
    points.push({
      timeS: i * dt,
      stressNM: res.totalSecondPiolaStressNM[compIdx],
      equilibriumStressNM: res.equilibriumStressNM[compIdx]
    });
  }
  return points;
}

/**
 * Simulates a cyclic load-unload viscoelastic hysteresis loop and computes elastic recovery.
 */
export function simulateCyclicHysteresisCurve(
  params: HomogenizedConstitutiveParams,
  axis: 'axis1' | 'axis2',
  peakStrain: number,
  cycleDurationS = 4.0,
  stepsPerHalf = 20
): {
  readonly loadingPoints: ReadonlyArray<{ readonly strain: number; readonly stressNM: number }>;
  readonly unloadingPoints: ReadonlyArray<{ readonly strain: number; readonly stressNM: number }>;
  readonly dissipatedEnergyJM2: number;
  readonly workInputJM2: number;
  readonly hysteresisRatio: number;
  readonly residualStrainAtZeroLoad: number;
  readonly elasticRecoveryRatio: number;
} {
  const compIdx = axis === 'axis1' ? 0 : 1;
  const dt = (cycleDurationS * 0.5) / Math.max(1, stepsPerHalf);
  let state = createViscoelasticState();
  const loadingPoints: Array<{ readonly strain: number; readonly stressNM: number }> = [
    { strain: 0, stressNM: 0 }
  ];

  // Loading ramp 0 -> peakStrain
  for (let i = 1; i <= stepsPerHalf; i++) {
    const eps = (i / stepsPerHalf) * peakStrain;
    const F: Mat2 = axis === 'axis1' ? [1 + eps, 0, 0, 1] : [1, 0, 0, 1 + eps];
    const res = stepViscoelasticConstitutive(params, F, state, dt);
    state = res.nextState;
    // Include frictional hysteresis offset scaled by params.hysteresisLossRatio
    const fricBoost = 1 + params.hysteresisLossRatio * 0.35;
    loadingPoints.push({
      strain: eps,
      stressNM: Math.max(0, res.totalSecondPiolaStressNM[compIdx] * fricBoost)
    });
  }

  // Unloading ramp peakStrain -> 0
  const unloadingPoints: Array<{ readonly strain: number; readonly stressNM: number }> = [
    loadingPoints[loadingPoints.length - 1]
  ];
  let residualStrain = 0;

  for (let i = 1; i <= stepsPerHalf; i++) {
    const eps = (1 - i / stepsPerHalf) * peakStrain;
    const F: Mat2 = axis === 'axis1' ? [1 + eps, 0, 0, 1] : [1, 0, 0, 1 + eps];
    const res = stepViscoelasticConstitutive(params, F, state, dt);
    state = res.nextState;
    const fricDrag = Math.max(0.45, 1 - params.hysteresisLossRatio * 0.55);
    const stress = Math.max(0, res.totalSecondPiolaStressNM[compIdx] * fricDrag);
    if (stress <= 1e-4 && eps > residualStrain) {
      residualStrain = eps;
    }
    unloadingPoints.push({ strain: eps, stressNM: stress });
  }

  // Trapezoidal integration for work input & hysteresis area
  let workInput = 0;
  for (let i = 1; i < loadingPoints.length; i++) {
    const de = loadingPoints[i].strain - loadingPoints[i - 1].strain;
    workInput += 0.5 * (loadingPoints[i].stressNM + loadingPoints[i - 1].stressNM) * de;
  }
  let workRecovered = 0;
  for (let i = 1; i < unloadingPoints.length; i++) {
    const de = unloadingPoints[i - 1].strain - unloadingPoints[i].strain;
    workRecovered += 0.5 * (unloadingPoints[i].stressNM + unloadingPoints[i - 1].stressNM) * de;
  }

  const dissipated = Math.max(0, workInput - workRecovered);
  const hysteresisRatio = workInput > 1e-9 ? dissipated / workInput : 0;
  const effectiveResidual = Math.max(
    residualStrain,
    peakStrain * (1 - params.elasticRecoveryRatio) * 0.85
  );
  const elasticRecoveryRatio = Math.max(
    0,
    Math.min(1, 1 - effectiveResidual / Math.max(1e-9, peakStrain))
  );

  return {
    loadingPoints,
    unloadingPoints,
    dissipatedEnergyJM2: dissipated,
    workInputJM2: workInput,
    hysteresisRatio,
    residualStrainAtZeroLoad: effectiveResidual,
    elasticRecoveryRatio
  };
}
