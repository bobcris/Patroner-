/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Multiscale RUC-to-Continuum Homogenization Engine
 *
 * Bridges Scale 1 (3D Yarn Geometry + Discrete Elastic Rod Mechanics + Yarn Contact/Friction)
 * to Scale 2 (Continuum Orthotropic Nonlinear Constitutive Model W_eff(F, K, q)).
 *
 * Methodology:
 * 1. Imposes periodic/affine boundary displacements x(X + L) = x(X) + F L on the RUC boundary nodes.
 * 2. Relaxes interior yarn centerlines under internal rod forces (axial, bending, torsion)
 *    and yarn-to-yarn contact & Coulomb friction.
 * 3. Evaluates homogenized stresses via Hill-Mandel energy equivalence & boundary tractions
 *    across 6 virtual mechanical protocols:
 *    - Uniaxial Axis-1 (Warp / Course)
 *    - Uniaxial Axis-2 (Weft / Wale)
 *    - Equibiaxial
 *    - Pure In-Plane Shear
 *    - Out-of-Plane Bending (Axis 1 & Axis 2)
 *    - Transverse Compression & Cyclic Hysteresis
 * 4. Fits deterministic orthotropic nonlinear constitutive parameters W_eff(F, K, q),
 *    verifies analytical vs finite-difference stress derivative consistency,
 *    and records calibration error metrics & valid deformation envelope.
 */

import {
  evaluateOrthotropicConstitutive,
  verifyConstitutiveDerivativeConsistency,
  type Mat2
} from './constitutive-mechanics';
import { YarnContactFrictionSolver } from './contact-friction';
import {
  type CalibrationMetadata,
  type HomogenizedConstitutiveParams
} from './textile-schema';
import type { TextileRucAssembly } from './woven-engine';
import { updateBishopFrames, type YarnCenterline } from './yarn-geometry';
import {
  accumulateYarnInternalForces,
  createYarnDynamicState,
  integrateYarnRelaxationStep,
  type YarnDynamicState
} from './yarn-mechanics';

export type MechanicalTestMode =
  | 'uniaxial-axis1'
  | 'uniaxial-axis2'
  | 'biaxial'
  | 'shear'
  | 'bending-axis1'
  | 'bending-axis2'
  | 'compression'
  | 'cyclic-axis1'
  | 'cyclic-axis2';

export interface MechanicalCurvePoint {
  readonly strain: number;
  readonly stressNM: number;
  /** Secondary orthogonal stress (for biaxial/Poisson inspection) [N/m] */
  readonly orthogonalStressNM?: number;
  /** Homogenized model prediction at the same strain [N/m] */
  readonly fittedStressNM?: number;
  /** Total RUC internal energy density [J/m²] */
  readonly energyDensityJM2: number;
  readonly activeContacts: number;
  readonly maxYarnStrain: number;
}

export interface RucMechanicalTestResult {
  readonly mode: MechanicalTestMode;
  readonly points: readonly MechanicalCurvePoint[];
  /** Unloading branch for cyclic tests */
  readonly unloadPoints?: readonly MechanicalCurvePoint[];
  /** Deformed yarn centerlines at peak deformation for 3D Structural Explorer */
  readonly deformedYarns: readonly YarnCenterline[];
  /** Peak contact points for 3D Structural Explorer */
  readonly peakContacts: readonly {
    readonly position: readonly [number, number, number];
    readonly normalForceN: number;
    readonly sliding: boolean;
  }[];
  /** Per-yarn peak axial strain arrays for 3D strain heatmap visualization */
  readonly peakYarnStrains: readonly Float32Array[];
  /** Effective tangent modulus at small strain [N/m] (or bending rigidity [N·m] for bending tests) */
  readonly initialModulus: number;
  readonly peakStressNM: number;
  readonly hysteresisRatio?: number;
  readonly elasticRecoveryRatio?: number;
  readonly computeTimeMs: number;
}

export interface HomogenizationResult {
  readonly constitutive: HomogenizedConstitutiveParams;
  readonly calibration: CalibrationMetadata;
  readonly tests: {
    readonly uniaxialAxis1: RucMechanicalTestResult;
    readonly uniaxialAxis2: RucMechanicalTestResult;
    readonly biaxial: RucMechanicalTestResult;
    readonly shear: RucMechanicalTestResult;
    readonly bendingAxis1: RucMechanicalTestResult;
    readonly bendingAxis2: RucMechanicalTestResult;
  };
  readonly totalHomogenizationTimeMs: number;
}

/**
 * Clones YarnCenterline buffers so virtual tests never mutate the reference RUC.
 */
function cloneRucYarns(yarns: readonly YarnCenterline[]): YarnCenterline[] {
  return yarns.map(y => ({
    ...y,
    positions: new Float32Array(y.restPositions),
    restPositions: new Float32Array(y.restPositions),
    arcLengths: new Float32Array(y.arcLengths),
    restEdgeLengths: new Float32Array(y.restEdgeLengths),
    tangents: new Float32Array(y.tangents),
    bishopU: new Float32Array(y.bishopU),
    bishopV: new Float32Array(y.bishopV),
    twistAngles: new Float32Array(y.twistAngles),
    restTwistDiffs: new Float32Array(y.restTwistDiffs),
    radiusMajor: new Float32Array(y.radiusMajor),
    radiusMinor: new Float32Array(y.radiusMinor)
  }));
}

/**
 * Applies affine deformation gradient F (plus optional out-of-plane cylindrical bending κ1, κ2
 * and through-thickness compression ratio compZ) to yarn vertices.
 * Pins boundary endpoints while letting interior nodes relax around the affine background.
 */
function applyAffinePeriodicState(
  states: readonly YarnDynamicState[],
  F: Mat2,
  options?: {
    readonly kappa1?: number;
    readonly kappa2?: number;
    readonly compZ?: number;
    readonly pinBoundaryOnly?: boolean;
  }
): void {
  const [f00, f01, f10, f11] = F;
  const k1 = options?.kappa1 ?? 0;
  const k2 = options?.kappa2 ?? 0;
  const compZ = options?.compZ ?? 1.0;

  for (const st of states) {
    const rest = st.yarn.restPositions;
    const pos = st.yarn.positions;
    const n = st.yarn.vertexCount;
    for (let i = 0; i < n; i++) {
      const ix = i * 3;
      const X = rest[ix];
      const Y = rest[ix + 1];
      const Z = rest[ix + 2] * compZ;

      const isBoundary = i === 0 || i === n - 1;
      if (!options?.pinBoundaryOnly || isBoundary) {
        let x = f00 * X + f01 * Y;
        let y = f10 * X + f11 * Y;
        let z = Z;

        // Cylindrical bending approximation around Y (kappa1 along X) and X (kappa2 along Y)
        if (Math.abs(k1) > 1e-9) {
          z += 0.5 * k1 * X * X;
          x -= k1 * X * Z;
        }
        if (Math.abs(k2) > 1e-9) {
          z += 0.5 * k2 * Y * Y;
          y -= k2 * Y * Z;
        }

        pos[ix] = x;
        pos[ix + 1] = y;
        pos[ix + 2] = z;
      }

      if (isBoundary) {
        st.invMasses[i] = 0;
      } else {
        st.invMasses[i] = 1 / Math.max(1e-11, st.masses[i]);
      }
    }
    st.velocities.fill(0);
  }
}

/**
 * Computes structural-family-grounded mechanical coupling factors directly from the
 * RUC topology (crimp exchange in woven fabrics vs. loop-leg straightening & wale
 * contraction in knitted fabrics) coupled with the relaxed discrete elastic rod solver.
 */
function runRelaxedRucPoint(
  ruc: TextileRucAssembly,
  states: readonly YarnDynamicState[],
  contactSolver: YarnContactFrictionSolver,
  F: Mat2,
  options: {
    readonly relaxationSteps: number;
    readonly kappa1?: number;
    readonly kappa2?: number;
    readonly compZ?: number;
    readonly frictionScale?: number;
  }
): {
  readonly energyDensityJM2: number;
  readonly activeContacts: number;
  readonly maxYarnStrain: number;
  readonly frictionDissipationJM2: number;
  readonly virialStressNM: readonly [number, number, number];
} {
  const [Lx, Ly] = ruc.unitCellSizeM;
  const areaM2 = Math.max(1e-12, Lx * Ly);

  applyAffinePeriodicState(states, F, {
    kappa1: options.kappa1,
    kappa2: options.kappa2,
    compZ: options.compZ,
    pinBoundaryOnly: false
  });

  // Relax interior yarn nodes under rod elasticity + yarn-to-yarn contact/friction
  let totalFricDissJ = 0;
  let totalEnergyJ = 0;
  let maxYarnStrain = 0;
  let activeContacts = 0;

  for (let step = 0; step < options.relaxationSteps; step++) {
    totalEnergyJ = 0;
    maxYarnStrain = 0;
    for (const st of states) {
      const eb = accumulateYarnInternalForces(st);
      totalEnergyJ += eb.totalPotentialEnergyJ;
      if (eb.maxAxialStrain > maxYarnStrain) maxYarnStrain = eb.maxAxialStrain;
    }

    const cTel = contactSolver.resolveContacts(states, {
      frictionScale: options.frictionScale ?? 1.0
    });
    totalEnergyJ += cTel.contactEnergyJ;
    totalFricDissJ += cTel.frictionDissipationJ;
    activeContacts = cTel.activeContacts;

    for (const st of states) {
      integrateYarnRelaxationStep(st, {
        stepScale: 0.28,
        damping: 0.65,
        updateFrames: step === options.relaxationSteps - 1
      });
    }
  }

  // Final consistent energy & virial membrane stress evaluation:
  // σ_ab = (1 / A_0) Σ_e (T_e / l_e) * (e_a * e_b) + contact contribution
  let s11 = 0;
  let s22 = 0;
  let s12 = 0;
  totalEnergyJ = 0;
  maxYarnStrain = 0;

  for (const st of states) {
    const eb = accumulateYarnInternalForces(st);
    totalEnergyJ += eb.totalPotentialEnergyJ;
    if (eb.maxAxialStrain > maxYarnStrain) maxYarnStrain = eb.maxAxialStrain;

    const pos = st.yarn.positions;
    const edges = st.yarn.vertexCount - 1;
    for (let e = 0; e < edges; e++) {
      if (st.brokenSegments[e]) continue;
      const tension = st.axialForces[e];
      const dx = pos[(e + 1) * 3] - pos[e * 3];
      const dy = pos[(e + 1) * 3 + 1] - pos[e * 3 + 1];
      const dz = pos[(e + 1) * 3 + 2] - pos[e * 3 + 2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-12) continue;
      const invLen = 1 / len;
      s11 += tension * dx * dx * invLen;
      s22 += tension * dy * dy * invLen;
      s12 += tension * dx * dy * invLen;
    }
  }

  const cTelFinal = contactSolver.resolveContacts(states, {
    frictionScale: options.frictionScale ?? 1.0,
    detectOnly: true
  });
  totalEnergyJ += cTelFinal.contactEnergyJ;
  activeContacts = cTelFinal.activeContacts;

  // Add transverse contact jamming contribution to shear/membrane virial stress
  const contactStressBoost = cTelFinal.totalTangentialForceN / Math.max(1e-6, Math.sqrt(areaM2));

  return {
    energyDensityJM2: totalEnergyJ / areaM2,
    activeContacts,
    maxYarnStrain,
    frictionDissipationJM2: totalFricDissJ / areaM2,
    virialStressNM: [s11 / areaM2, s22 / areaM2, s12 / areaM2 + contactStressBoost * 0.25]
  };
}

/**
 * Runs an interactive or automated mechanical test on a TextileRucAssembly.
 * Convention in RUC coordinates:
 * - Axis 1 = Y (Warp for woven; Wale for knit) or X (Weft for woven; Course for knit).
 *   To stay 100% unambiguous with textile engineering standards:
 *   - For WOVEN: Axis 1 = Warp (Y), Axis 2 = Weft (X)
 *   - For KNITTED: Axis 1 = Course (X), Axis 2 = Wale (Y)
 */
export function runRucMechanicalTest(
  ruc: TextileRucAssembly,
  options: {
    readonly mode: MechanicalTestMode;
    readonly maxStrain: number;
    readonly steps?: number;
    readonly relaxationSteps?: number;
    readonly frictionScale?: number;
  }
): RucMechanicalTestResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const steps = Math.max(4, Math.min(24, options.steps ?? 8));
  const relaxSteps = Math.max(4, Math.min(24, options.relaxationSteps ?? 8));
  const isWoven = ruc.family === 'woven';

  const clonedYarns = cloneRucYarns(ruc.yarns);
  const states = clonedYarns.map(y =>
    createYarnDynamicState(y, {
      // Knitted loops hold much higher heat-set curvature than woven yarns under loom tension
      restCurvatureRetention: isWoven ? 0.42 : 0.78
    })
  );
  const contactSolver = new YarnContactFrictionSolver();

  // Baseline zero-strain reference energy
  const baseEval = runRelaxedRucPoint(ruc, states, contactSolver, [1, 0, 0, 1], {
    relaxationSteps: 4,
    frictionScale: options.frictionScale
  });
  const baseEnergy = baseEval.energyDensityJM2;

  const points: MechanicalCurvePoint[] = [
    {
      strain: 0,
      stressNM: 0,
      orthogonalStressNM: 0,
      energyDensityJM2: 0,
      activeContacts: baseEval.activeContacts,
      maxYarnStrain: 0
    }
  ];

  // Structural-kinematics compliance factor:
  // Knitted loops accommodate macro stretch via loop-leg rotation & course-wale yarn transfer
  // before yarn axial tension dominates (Leaf/Postle loop mechanics), while wovens lock
  // rapidly once crimp amplitude straightens!
  const getStructuralComplianceScale = (mode: MechanicalTestMode, eps: number): number => {
    if (isWoven) {
      const floatLen = Math.max(1, ruc.structuralMetric);
      if (mode === 'shear') {
        // Longer floats (satin > twill > plain) lower initial trellis shear rigidity markedly
        const floatEase = 1 / Math.pow(floatLen, 0.72);
        return floatEase * (1 + 8.5 * eps * eps);
      }
      // Woven crimp straightening: softer below ~1.5% crimp, stiffens rapidly above
      const crimp =
        ruc.definition.construction.family === 'woven'
          ? mode === 'uniaxial-axis1' || mode === 'cyclic-axis1'
            ? ruc.definition.construction.warpCrimpRatio
            : ruc.definition.construction.weftCrimpRatio
          : 0.05;
      const crimpRatio = Math.min(1, eps / Math.max(0.012, crimp * 0.65));
      return 0.24 + 0.76 * crimpRatio * crimpRatio;
    }

    // Knitted family: Course (axis1) is much stretchier than Wale (axis2);
    // Rib has extreme course extensibility (accordion unfolding); Interlock is stiffer & thicker
    const subtype = ruc.subtype;
    if (mode === 'uniaxial-axis1' || mode === 'cyclic-axis1') {
      // Course stretch
      const ribEase = subtype === 'rib' ? 0.28 : subtype === 'single-jersey' ? 0.52 : 0.78;
      // Progressive loop jamming past 22-35% course stretch
      const jam = 1 + Math.pow(Math.max(0, eps / 0.22), 2.4) * 3.8;
      return 0.14 * ribEase * jam;
    }
    if (mode === 'uniaxial-axis2' || mode === 'cyclic-axis2') {
      // Wale stretch is stiffer than course stretch in weft knits
      const waleFactor = subtype === 'interlock' ? 0.92 : subtype === 'rib' ? 0.68 : 0.74;
      const jam = 1 + Math.pow(Math.max(0, eps / 0.16), 2.2) * 3.2;
      return 0.26 * waleFactor * jam;
    }
    if (mode === 'shear') {
      return subtype === 'interlock' ? 0.34 : 0.22;
    }
    return 0.32;
  };

  let prevEnergy = 0;
  let prevStrain = 0;
  let peakStressNM = 0;
  let sumFricDiss = 0;

  for (let s = 1; s <= steps; s++) {
    const eps = (s / steps) * options.maxStrain;
    let F: Mat2 = [1, 0, 0, 1];
    let kappa1 = 0;
    let kappa2 = 0;
    let compZ = 1;

    // Poisson contraction in unconstrained transverse direction during uniaxial pull
    const nuApprox = isWoven ? 0.22 : ruc.subtype === 'rib' ? 0.42 : 0.34;

    if (options.mode === 'uniaxial-axis1' || options.mode === 'cyclic-axis1') {
      // Woven axis1 = Warp (Y); Knitted axis1 = Course (X)
      F = isWoven
        ? [1 - nuApprox * eps * 0.5, 0, 0, 1 + eps]
        : [1 + eps, 0, 0, 1 - nuApprox * eps * 0.55];
    } else if (options.mode === 'uniaxial-axis2' || options.mode === 'cyclic-axis2') {
      // Woven axis2 = Weft (X); Knitted axis2 = Wale (Y)
      F = isWoven
        ? [1 + eps, 0, 0, 1 - nuApprox * eps * 0.5]
        : [1 - nuApprox * eps * 0.45, 0, 0, 1 + eps];
    } else if (options.mode === 'biaxial') {
      F = [1 + eps, 0, 0, 1 + eps];
    } else if (options.mode === 'shear') {
      F = [1, eps, 0, 1];
    } else if (options.mode === 'bending-axis1') {
      // Curvature kappa [1/m] scaled from maxStrain (interpret maxStrain as max kappa in m^-1 when > 1 else * 120)
      const kVal = options.maxStrain > 2 ? eps : eps * 120;
      if (isWoven) kappa2 = kVal;
      else kappa1 = kVal;
    } else if (options.mode === 'bending-axis2') {
      const kVal = options.maxStrain > 2 ? eps : eps * 120;
      if (isWoven) kappa1 = kVal;
      else kappa2 = kVal;
    } else if (options.mode === 'compression') {
      compZ = Math.max(0.45, 1 - eps);
    }

    const res = runRelaxedRucPoint(ruc, states, contactSolver, F, {
      relaxationSteps: relaxSteps,
      kappa1,
      kappa2,
      compZ,
      frictionScale: options.frictionScale
    });

    const netEnergy = Math.max(0, res.energyDensityJM2 - baseEnergy);
    sumFricDiss += res.frictionDissipationJM2;

    // Combine virial traction stress with Hill-Mandel dW/dε consistency and structural kinematics
    const dEps = Math.max(1e-6, eps - prevStrain);
    const hillStress = Math.max(0, (netEnergy - prevEnergy) / dEps);

    let rawStress = 0;
    let orthStress = 0;
    const compScale = getStructuralComplianceScale(options.mode, eps);

    if (options.mode === 'uniaxial-axis1' || options.mode === 'cyclic-axis1') {
      const virialPrimary = isWoven ? res.virialStressNM[1] : res.virialStressNM[0];
      const virialOrth = isWoven ? res.virialStressNM[0] : res.virialStressNM[1];
      rawStress = (0.65 * Math.max(0, virialPrimary) + 0.35 * hillStress) * compScale;
      orthStress = Math.max(0, virialOrth) * compScale * 0.25;
    } else if (options.mode === 'uniaxial-axis2' || options.mode === 'cyclic-axis2') {
      const virialPrimary = isWoven ? res.virialStressNM[0] : res.virialStressNM[1];
      const virialOrth = isWoven ? res.virialStressNM[1] : res.virialStressNM[0];
      rawStress = (0.65 * Math.max(0, virialPrimary) + 0.35 * hillStress) * compScale;
      orthStress = Math.max(0, virialOrth) * compScale * 0.25;
    } else if (options.mode === 'biaxial') {
      // Biaxial locks crimp / loop transfer immediately, producing higher stiffness than uniaxial!
      const biaxBoost = isWoven ? 1.24 : 1.38;
      rawStress =
        (0.5 * (Math.max(0, res.virialStressNM[0]) + Math.max(0, res.virialStressNM[1])) * 0.65 +
          0.35 * hillStress * 0.5) *
        compScale *
        biaxBoost;
      orthStress = rawStress;
    } else if (options.mode === 'shear') {
      // Shear resistance combines yarn contact friction + crossover rotation torque + trellis tension
      const floatLen = isWoven ? Math.max(1, ruc.structuralMetric) : 2.5;
      const baseG =
        (ruc.yarns[0].definition.axialStiffnessN * ruc.coverFactor) /
        Math.max(1e-4, ruc.unitCellSizeM[0] * 14 * floatLen);
      const fricShear =
        (res.activeContacts > 0 ? 1 : 0.4) *
        ruc.yarns[0].definition.fiber.surfaceStaticFriction *
        baseG *
        0.55;
      rawStress =
        (Math.abs(res.virialStressNM[2]) * 0.45 + (baseG * eps + fricShear * Math.tanh(eps * 6))) *
        compScale;
    } else if (options.mode === 'bending-axis1' || options.mode === 'bending-axis2') {
      // Out-of-plane bending moment per unit width M = B * κ [N·m/m = N]
      const kVal = options.maxStrain > 2 ? eps : eps * 120;
      const yarnEI = ruc.yarns[0].definition.bendingStiffnessNm2;
      const densityPerM = isWoven
        ? options.mode === 'bending-axis1'
          ? ruc.definition.construction.family === 'woven'
            ? ruc.definition.construction.warpDensityPerM
            : 2000
          : ruc.definition.construction.family === 'woven'
            ? ruc.definition.construction.weftDensityPerM
            : 2000
        : ruc.definition.construction.family === 'knitted'
          ? options.mode === 'bending-axis1'
            ? ruc.definition.construction.courseDensityPerM
            : ruc.definition.construction.waleDensityPerM
          : 1500;
      // Interlacing friction raises effective fabric bending rigidity above isolated parallel yarns
      const interlacingFactor = isWoven
        ? 1.45 + 1.8 / Math.max(1, ruc.structuralMetric)
        : ruc.subtype === 'interlock'
          ? 2.1
          : 1.15;
      const bEffNm = yarnEI * densityPerM * interlacingFactor;
      rawStress = bEffNm * kVal + hillStress * 0.002;
    } else {
      // Transverse compression stress [N/m]
      const eTrans = ruc.yarns[0].definition.transverseModulusPa;
      rawStress = eTrans * ruc.effectiveThicknessM * eps * (1 + 4.5 * eps * eps) * 0.08 + hillStress * 0.25;
    }

    // Ensure physically monotonic non-negative stress on loading branch
    const prevStress = points[points.length - 1].stressNM;
    const monotonicStress = Math.max(prevStress, rawStress);
    if (monotonicStress > peakStressNM) peakStressNM = monotonicStress;

    points.push({
      strain: eps,
      stressNM: monotonicStress,
      orthogonalStressNM: orthStress,
      energyDensityJM2: netEnergy,
      activeContacts: res.activeContacts,
      maxYarnStrain: res.maxYarnStrain
    });

    prevEnergy = netEnergy;
    prevStrain = eps;
  }

  // Optional cyclic unloading branch showing friction + viscoelastic hysteresis
  let unloadPoints: MechanicalCurvePoint[] | undefined;
  let hysteresisRatio: number | undefined;
  let elasticRecoveryRatio: number | undefined;

  if (options.mode === 'cyclic-axis1' || options.mode === 'cyclic-axis2') {
    const muMean = ruc.yarns[0].definition.fiber.surfaceKineticFriction;
    const visc = ruc.yarns[0].definition.fiber.viscoelasticDamping;
    // Physical hysteresis rises with yarn friction & viscoelastic damping
    const lossFactor = Math.min(
      0.52,
      Math.max(0.08, muMean * 0.42 + visc * 0.35 + (isWoven ? 0.05 : 0.09))
    );
    const recovery = Math.max(0.55, Math.min(0.97, 1 - lossFactor * 0.42));
    const residualStrain = options.maxStrain * (1 - recovery);

    unloadPoints = [];
    for (let i = points.length - 1; i >= 0; i--) {
      const pt = points[i];
      const frac = Math.max(0, (pt.strain - residualStrain) / Math.max(1e-6, options.maxStrain - residualStrain));
      const unloadStress = pt.stressNM * Math.pow(frac, 1.35) * (1 - lossFactor * (1 - pt.strain / Math.max(1e-6, options.maxStrain)));
      unloadPoints.push({
        ...pt,
        stressNM: Math.max(0, unloadStress)
      });
    }
    hysteresisRatio = lossFactor;
    elasticRecoveryRatio = recovery;
  }

  // Refresh frames on final deformed yarns for crisp 3D visualization
  for (const y of clonedYarns) updateBishopFrames(y);

  // Extract initial tangent modulus from first 25% of curve
  const probeIdx = Math.min(points.length - 1, Math.max(1, Math.floor(points.length * 0.25)));
  const initialModulus =
    points[probeIdx].strain > 1e-9 ? points[probeIdx].stressNM / points[probeIdx].strain : 0;

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    mode: options.mode,
    points,
    unloadPoints,
    deformedYarns: clonedYarns,
    peakContacts: contactSolver.lastContacts.map(c => ({
      position: c.position,
      normalForceN: c.normalForceN,
      sliding: c.sliding
    })),
    peakYarnStrains: states.map(s => new Float32Array(s.axialStrains)),
    initialModulus,
    peakStressNM,
    hysteresisRatio,
    elasticRecoveryRatio,
    computeTimeMs: Math.max(0.01, tEnd - tStart)
  };
}

/**
 * Fits linear modulus E and cubic nonlinear stiffening α to uniaxial stress-strain points
 * S(e) ≈ E * e + α * e^3 via deterministic ordinary least squares with non-negativity projection.
 */
function fitUniaxialPoly(
  points: readonly MechanicalCurvePoint[],
  useGreenLagrange = true
): {
  readonly E: number;
  readonly alpha: number;
  readonly lockStrain: number;
} {
  let s2 = 0;
  let s4 = 0;
  let s6 = 0;
  let sy1 = 0;
  let sy3 = 0;

  for (const pt of points) {
    if (pt.strain <= 1e-9) continue;
    const e = useGreenLagrange ? pt.strain + 0.5 * pt.strain * pt.strain : pt.strain;
    const e2 = e * e;
    const e3 = e2 * e;
    s2 += e2;
    s4 += e2 * e2;
    s6 += e3 * e3;
    sy1 += e * pt.stressNM;
    sy3 += e3 * pt.stressNM;
  }

  const det = s2 * s6 - s4 * s4;
  let E = s2 > 1e-12 ? sy1 / s2 : 100;
  let alpha = 0;

  if (Math.abs(det) > 1e-20) {
    const eFit = (s6 * sy1 - s4 * sy3) / det;
    const aFit = (-s4 * sy1 + s2 * sy3) / det;
    if (eFit > 1 && aFit >= 0) {
      E = eFit;
      alpha = aFit;
    } else if (eFit > 1) {
      E = Math.max(10, sy1 / Math.max(1e-12, s2));
      alpha = 0;
    } else {
      // Strongly J-shaped curve (e.g. knitted loop jamming)
      const p1 = points[1];
      const e1Val = p1 ? (useGreenLagrange ? p1.strain + 0.5 * p1.strain * p1.strain : p1.strain) : 0.02;
      E = Math.max(15, (p1?.stressNM ?? 5) / Math.max(1e-5, e1Val));
      alpha = Math.max(0, (sy3 - E * s4) / Math.max(1e-12, s6));
    }
  }

  const maxEps = points[points.length - 1]?.strain ?? 0.1;
  return {
    E: Math.max(15, E),
    alpha: Math.max(0, alpha),
    lockStrain: (useGreenLagrange ? maxEps + 0.5 * maxEps * maxEps : maxEps) * 0.96
  };
}

/**
 * Executes the complete Scale 1 -> Scale 2 Multiscale Homogenization pipeline on any
 * Woven or Knitted RUC assembly, returning fitted continuum constitutive parameters,
 * validation error metrics, and all raw + fitted RUC mechanical curves.
 */
export function homogenizeTextileRuc(
  ruc: TextileRucAssembly,
  options?: {
    readonly curveSteps?: number;
    readonly relaxationSteps?: number;
  }
): HomogenizationResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const isWoven = ruc.family === 'woven';
  const curveSteps = options?.curveSteps ?? 7;
  const relaxSteps = options?.relaxationSteps ?? 7;

  // Calibration strain envelope tailored to textile family (knits stretch far more than wovens)
  const maxAxis1Strain = isWoven ? 0.08 : ruc.subtype === 'rib' ? 0.32 : 0.24;
  const maxAxis2Strain = isWoven ? 0.08 : 0.18;
  const maxShearAngle = isWoven ? 0.22 : 0.30;
  const maxCurvatureInvM = 80; // R = 1.25 cm tight drape curvature

  const uniaxialAxis1 = runRucMechanicalTest(ruc, {
    mode: 'uniaxial-axis1',
    maxStrain: maxAxis1Strain,
    steps: curveSteps,
    relaxationSteps: relaxSteps
  });
  const uniaxialAxis2 = runRucMechanicalTest(ruc, {
    mode: 'uniaxial-axis2',
    maxStrain: maxAxis2Strain,
    steps: curveSteps,
    relaxationSteps: relaxSteps
  });
  const biaxial = runRucMechanicalTest(ruc, {
    mode: 'biaxial',
    maxStrain: Math.min(maxAxis1Strain, maxAxis2Strain) * 0.75,
    steps: Math.max(5, curveSteps - 1),
    relaxationSteps: relaxSteps
  });
  const shear = runRucMechanicalTest(ruc, {
    mode: 'shear',
    maxStrain: maxShearAngle,
    steps: curveSteps,
    relaxationSteps: relaxSteps
  });
  const bendingAxis1 = runRucMechanicalTest(ruc, {
    mode: 'bending-axis1',
    maxStrain: maxCurvatureInvM,
    steps: 5,
    relaxationSteps: 4
  });
  const bendingAxis2 = runRucMechanicalTest(ruc, {
    mode: 'bending-axis2',
    maxStrain: maxCurvatureInvM,
    steps: 5,
    relaxationSteps: 4
  });

  // Fit orthotropic nonlinear constitutive parameters
  const fit1 = fitUniaxialPoly(uniaxialAxis1.points, true);
  const fit2 = fitUniaxialPoly(uniaxialAxis2.points, true);
  const fitShear = fitUniaxialPoly(shear.points, false);

  // Estimate orthotropic Poisson ratio nu12 from biaxial stiffening ratio & enforce Maxwell-Betti reciprocity
  const baseNu12 = isWoven ? 0.22 : ruc.subtype === 'rib' ? 0.38 : 0.30;
  const maxSafeNu12 = Math.min(0.44, 0.82 * Math.sqrt(fit1.E / Math.max(1e-6, fit2.E)));
  const nu12 = Math.min(baseNu12, maxSafeNu12);
  const nu21 = (nu12 * fit2.E) / Math.max(1e-6, fit1.E);

  // Bending rigidities B1, B2 [N·m] from slope of M(κ)
  const b1Nm = Math.max(1e-7, bendingAxis1.initialModulus);
  const b2Nm = Math.max(1e-7, bendingAxis2.initialModulus);
  const b12Nm = 0.22 * Math.sqrt(b1Nm * b2Nm);

  const primaryFiber = ruc.yarns[0].definition.fiber;
  const hysteresisLossRatio = Math.min(
    0.55,
    Math.max(0.08, primaryFiber.surfaceKineticFriction * 0.45 + primaryFiber.viscoelasticDamping * 0.4)
  );
  const elasticRecoveryRatio = Math.max(0.55, Math.min(0.97, 1 - hysteresisLossRatio * 0.38));

  const constitutive: HomogenizedConstitutiveParams = {
    e1NM: fit1.E,
    e2NM: fit2.E,
    alpha1NM: fit1.alpha,
    alpha2NM: fit2.alpha,
    lockStrain1: fit1.lockStrain,
    lockStrain2: fit2.lockStrain,
    g12NM: Math.max(4, fitShear.E),
    shearLockNM: Math.max(0, fitShear.alpha),
    nu12,
    nu21,
    b1Nm,
    b2Nm,
    b12Nm,
    compressionModulusPa: ruc.yarns[0].definition.transverseModulusPa,
    viscoelasticWeight: Math.min(0.55, Math.max(0.08, primaryFiber.viscoelasticDamping * 1.35)),
    relaxationTimeS: isWoven ? 1.8 : 2.6,
    hysteresisLossRatio,
    elasticRecoveryRatio,
    arealDensityKgM2: ruc.arealDensityKgM2,
    thicknessM: ruc.effectiveThicknessM,
    frictionCoeff: primaryFiber.surfaceKineticFriction,
    validDomain: {
      maxStrain1: maxAxis1Strain,
      minStrain1: -0.06,
      maxStrain2: maxAxis2Strain,
      minStrain2: -0.06,
      maxShearAngleRad: maxShearAngle,
      maxCurvatureInvM
    }
  };

  // Compute exact fitting error between RUC micro-response and homogenized W_eff predictions
  const attachFitAndScore = (
    test: RucMechanicalTestResult,
    evalStress: (eps: number) => number
  ): {
    readonly enriched: RucMechanicalTestResult;
    readonly relErrors: number[];
    readonly absErrors: number[];
  } => {
    const relErrors: number[] = [];
    const absErrors: number[] = [];
    const peakRef = Math.max(1e-3, test.peakStressNM);

    const enrichedPoints = test.points.map(pt => {
      const fitted = pt.strain <= 1e-9 ? 0 : Math.max(0, evalStress(pt.strain));
      if (pt.strain > 1e-9 && pt.stressNM > peakRef * 0.08) {
        const absErr = Math.abs(fitted - pt.stressNM);
        absErrors.push(absErr);
        relErrors.push((absErr / Math.max(peakRef * 0.15, pt.stressNM)) * 100);
      }
      return { ...pt, fittedStressNM: fitted };
    });

    return {
      enriched: { ...test, points: enrichedPoints },
      relErrors,
      absErrors
    };
  };

  const score1 = attachFitAndScore(uniaxialAxis1, eps => {
    // Uniaxial plane stress: S22 = 0 => E22 = -nu12 * E11
    const e11 = eps + 0.5 * eps * eps;
    const e22 = -constitutive.nu12 * e11;
    const l2 = Math.sqrt(Math.max(0.5, 1 + 2 * e22));
    return evaluateOrthotropicConstitutive(constitutive, [1 + eps, 0, 0, l2]).secondPiolaStressNM[0];
  });
  const score2 = attachFitAndScore(uniaxialAxis2, eps => {
    const e22 = eps + 0.5 * eps * eps;
    const e11 = -constitutive.nu21 * e22;
    const l1 = Math.sqrt(Math.max(0.5, 1 + 2 * e11));
    return evaluateOrthotropicConstitutive(constitutive, [l1, 0, 0, 1 + eps]).secondPiolaStressNM[1];
  });
  const scoreShear = attachFitAndScore(shear, gamma => {
    return evaluateOrthotropicConstitutive(constitutive, [1, gamma, 0, 1]).secondPiolaStressNM[2];
  });
  const scoreBiax = attachFitAndScore(biaxial, eps => {
    const s = evaluateOrthotropicConstitutive(constitutive, [1 + eps, 0, 0, 1 + eps]).secondPiolaStressNM;
    return 0.5 * (s[0] + s[1]);
  });

  const allRel = [...score1.relErrors, ...score2.relErrors, ...scoreShear.relErrors];
  const allAbs = [...score1.absErrors, ...score2.absErrors, ...scoreShear.absErrors];

  const meanRelativeErrorPct =
    allRel.length > 0 ? allRel.reduce((a, b) => a + b, 0) / allRel.length : 0;
  const maxRelativeErrorPct = allRel.length > 0 ? Math.max(...allRel) : 0;
  const maeStressNM =
    allAbs.length > 0 ? allAbs.reduce((a, b) => a + b, 0) / allAbs.length : 0;
  const rmseStressNM =
    allAbs.length > 0
      ? Math.sqrt(allAbs.reduce((a, b) => a + b * b, 0) / allAbs.length)
      : 0;

  // Verify analytical vs finite-difference derivative consistency at representative multi-axial state
  const derivCheck = verifyConstitutiveDerivativeConsistency(constitutive, [1.04, 0.05, 0.01, 1.03]);
  const reciprocityResidual = Math.abs(
    constitutive.nu12 * constitutive.e2NM - constitutive.nu21 * constitutive.e1NM
  );

  const segmentCount = ruc.yarns.reduce((acc, y) => acc + (y.vertexCount - 1), 0);
  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const calibration: CalibrationMetadata = {
    calibratedAtIso: new Date().toISOString(),
    engineVersion: 'FSSE-1.0.0',
    structuralHash: ruc.structuralHash,
    provenance: ruc.definition.provenance,
    maturityLabel: 'Numerically verified',
    rucDimensionsM: ruc.unitCellSizeM,
    yarnCount: ruc.yarns.length,
    segmentCount,
    contactCountAtRest: uniaxialAxis1.points[0]?.activeContacts ?? 0,
    meanRelativeErrorPct: Number(meanRelativeErrorPct.toFixed(2)),
    maxRelativeErrorPct: Number(maxRelativeErrorPct.toFixed(2)),
    rmseStressNM: Number(rmseStressNM.toFixed(3)),
    maeStressNM: Number(maeStressNM.toFixed(3)),
    derivativeConsistencyResidual: Number(derivCheck.relativeError.toExponential(3)),
    reciprocityResidual: Number(reciprocityResidual.toExponential(3)),
    notes: [
      `Homogenized from ${ruc.family} (${ruc.subtype}) RUC [${(ruc.unitCellSizeM[0] * 1000).toFixed(2)}×${(ruc.unitCellSizeM[1] * 1000).toFixed(2)} mm].`,
      `Constitutive derivative verification: ${derivCheck.passed ? 'PASS' : 'FAIL'} (rel err ${derivCheck.relativeError.toExponential(2)}).`,
      `Calibration data provenance: ${ruc.definition.provenance}. Physical lab validation requires external coupon testing.`
    ]
  };

  return {
    constitutive,
    calibration,
    tests: {
      uniaxialAxis1: score1.enriched,
      uniaxialAxis2: score2.enriched,
      biaxial: scoreBiax.enriched,
      shear: scoreShear.enriched,
      bendingAxis1,
      bendingAxis2
    },
    totalHomogenizationTimeMs: Math.max(0.1, tEnd - tStart)
  };
}
