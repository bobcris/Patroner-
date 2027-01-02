/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Physical Constitutive Bridge & Single-Ownership Parameter Resolver (SI Units)
 *
 * Bridges Patroner's calibrated orthotropic material model (`calibrateConstitutiveMaterial`)
 * and measured KES-F / fabric DNA metadata directly into the live 3D XPBD + FEM cloth solver.
 *
 * Enforces:
 * 1. Exact SI units everywhere (m, kg, s, N, Pa, N/m, N·m, kg/m², kg⁻¹).
 * 2. Single-application ownership for absolute surface parameters (`friction`, `damping`,
 *    `bucklingRatio`, `bucklingStiffness`, `thicknessMm`) — eliminating quadratic squaring.
 * 3. Orthotropic plane-stress constitutive tensor C(E1, E2, G12, nu12, nu21) obeying
 *    exact Maxwell-Betti reciprocity (nu12 * E2 === nu21 * E1) and positive definiteness.
 * 4. Directional bending rigidity B_warp, B_weft [N·m] grounded in KES-F measurements
 *    (when present) or woven-calibrated Kirchhoff plate scaling B = η * E_mem * t² / (12*(1-ν²)).
 * 5. Clear distinction between measured (TIER_1_LAB / KES-F) and estimated (TIER_3_PRIOR) data.
 */

import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import {
  FABRIC_CHARACTERISTICS_DNA,
  getSimulationFabricById,
  type CloFabricPhysicsSpec
} from '../../../engine/fabric/simulation-fabric-library';
import { calibrateConstitutiveMaterial } from '../../../engine/simulation/material-constitutive';
import type { MaterialConstitutiveEvidenceTier } from '../../../engine/simulation/simulation-types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  type FabricPhysicsOverride,
  type PhysicsEnvironmentConfig
} from '../ports/simulation-ports';

export const STANDARD_GRAVITY_MPS2 = 9.80665;
export const AIR_DENSITY_KG_M3 = 1.225;

/** Unit conversion: 1 gf/cm = 0.00980665 N / 0.01 m = 0.980665 N/m */
const GF_PER_CM_TO_N_PER_M = 0.980665;
/** Unit conversion: 1 gf·cm²/cm = 0.00980665 N * 1e-4 m² / 0.01 m = 9.80665e-5 N·m */
const GF_CM2_PER_CM_TO_N_M = 9.80665e-5;
/** Unit conversion: 1 gf/(cm·deg) = 0.980665 * (180/pi) N/(m·rad) */
const GF_PER_CM_DEG_TO_N_PER_M = GF_PER_CM_TO_N_PER_M * (180 / Math.PI);

export interface ResolvedSurfacePhysicalParams {
  /** Absolute Coulomb skin friction coefficient μ (0..3.5, applied ONCE — never squared) */
  readonly effectiveFriction: number;
  /** Velocity retention ratio on skin contact (0.01..1.0) */
  readonly frictionRetain: number;
  /** Static-to-kinetic friction multiplier (>= 1.05) */
  readonly staticFrictionRatio: number;
  /** Absolute internal damping factor (applied ONCE — never squared) */
  readonly effectiveInternalDamp: number;
  /** Per-substep velocity retention factor */
  readonly velocityDamping: number;
  /** Absolute buckling ratio (0.02..0.98, applied ONCE — never squared) */
  readonly bucklingRatio: number;
  /** Absolute post-buckling stiffness retention (0.02..0.98, applied ONCE — never squared) */
  readonly bucklingStiffness: number;
  /** Dihedral angle threshold (rad) at which cloth transitions into post-buckling fold regime */
  readonly buckleThresholdRad: number;
}

export interface LiveConstitutiveMaterialSI {
  readonly fabricId: string;
  readonly evidenceTier: MaterialConstitutiveEvidenceTier;
  readonly isMeasuredKes: boolean;
  /** Areal mass density ρ [kg/m²] = effectiveGsm / 1000 */
  readonly arealDensityKgM2: number;
  /** Effective fabric thickness t [m] */
  readonly thicknessM: number;
  /** 2D membrane Young's modulus along warp E_1 [N/m] */
  readonly eWarpNM: number;
  /** 2D membrane Young's modulus along weft E_2 [N/m] */
  readonly eWeftNM: number;
  /** 2D in-plane shear modulus G_12 [N/m] */
  readonly gShearNM: number;
  /** Orthotropic Poisson ratios obeying nu12 * E_2 === nu21 * E_1 */
  readonly nu12: number;
  readonly nu21: number;
  /** Plane-stress orthotropic stiffness matrix entries [N/m] */
  readonly c11NM: number;
  readonly c22NM: number;
  readonly c12NM: number;
  readonly c66NM: number;
  /** Flexural bending rigidity per unit width along warp B_1 [N·m] */
  readonly bWarpNm: number;
  /** Flexural bending rigidity per unit width along weft B_2 [N·m] */
  readonly bWeftNm: number;
  /** Flexural bending rigidity on 45° bias B_bias [N·m] */
  readonly bBiasNm: number;
  /** Viscoplastic crease memory coefficient (0 = elastic, 1 = crisp permanent crease retention) */
  readonly creaseMemory: number;
  /** Maximum water absorption mass per unit area [kg/m²] at wetness = 1.0 */
  readonly maxWaterCapacityKgM2: number;
  /** Air permeability / porosity (0.01 sealed .. 0.95 sheer open weave) */
  readonly airPorosity: number;
  /** Aerodynamic drag coefficient scale */
  readonly airDragCoeff: number;
  /** Maximum physical tensile elongation ratio before yarn lock */
  readonly maxStretchLimit: number;
  /** Shrinkage rest-length multiplier (1 - shrinkagePct/100) */
  readonly shrinkFactor: number;
  /** Seam rest-length tension ratio */
  readonly seamTension: number;
  /** Frozen lock flag */
  readonly frozen: boolean;
  /** Extra per-layer internal pneumatic pressure [Pa] (1 kPa = 1000 Pa) */
  readonly extraPressurePa: number;
}

/**
 * Resolves the native CLO/textile profile for any fabric preset with safe physical fallback.
 */
export function resolveNativeCloProfile(fabric: EnhancedFabricProperty): CloFabricPhysicsSpec {
  const attachedClo = (fabric as { readonly cloPhysics?: CloFabricPhysicsSpec }).cloPhysics;
  if (attachedClo) {
    return attachedClo;
  }
  const libPreset = getSimulationFabricById(fabric.id);
  if (libPreset) {
    return libPreset.cloPhysics;
  }
  const drape = fabric.directional.bias.drapeCoefficient ?? 0.45;
  const isKnit = fabric.stretch !== 'none' && fabric.stretch !== 'mechanical';
  return {
    bucklingRatio: Math.max(0.15, Math.min(0.88, drape)),
    bucklingStiffness: Math.max(0.15, Math.min(0.85, drape * 0.92)),
    bendWarp: Math.max(0.3, Math.min(2.4, (drape / 0.45) * (fabric.gsm / 300))),
    bendWeft: Math.max(0.25, Math.min(2.2, (drape / 0.45) * (fabric.gsm / 320))),
    shearStiffness: Math.max(0.25, Math.min(2.2, drape * 1.8)),
    stretchWarp: isKnit
      ? 0.55
      : Math.max(0.6, Math.min(2.2, (fabric.directional.warp.tensileModulusN ?? 480) / 480)),
    stretchWeft: isKnit
      ? 0.38
      : Math.max(0.5, Math.min(2.0, (fabric.directional.weft.tensileModulusN ?? 420) / 480)),
    skinFriction: Math.max(0.16, Math.min(0.68, 0.22 + drape * 0.45)),
    internalDamping: Math.max(0.7, Math.min(1.35, 0.82 + drape * 0.48)),
    airDragMult: Math.max(0.5, Math.min(1.9, 320 / Math.max(80, fabric.gsm))),
    maxStretchLimit: isKnit ? 1.26 : 1.12,
    elasticRecovery: isKnit ? 0.92 : 0.78,
    grabFlexibility: isKnit ? 1.4 : Math.max(0.55, Math.min(1.35, 1.35 - drape * 0.75)),
    airPermeability: Math.max(0.05, Math.min(0.85, 1 - Math.min(0.85, fabric.gsm / 420))),
    staticFrictionBonus: 1.42
  };
}

/**
 * Constructs an unambiguous `FabricPhysicsOverride` seeded with the fabric's exact
 * native absolute surface parameters (`friction`, `damping`, `bucklingRatio`,
 * `bucklingStiffness`, `thicknessMm`) and unity (1.0) relative mechanical multipliers.
 *
 * Used identically across UI context, per-layer specs, and headless solver initialization
 * so surface parameters have a single owner and are NEVER squared.
 */
export function buildFabricNativeOverride(
  fabric: EnhancedFabricProperty,
  extras?: Partial<FabricPhysicsOverride>
): FabricPhysicsOverride {
  const fProf = resolveNativeCloProfile(fabric);
  return {
    ...DEFAULT_FABRIC_PHYSICS_OVERRIDE,
    thicknessMm: fabric.thicknessMm,
    bucklingRatio: Number(fProf.bucklingRatio.toFixed(3)),
    bucklingStiffness: Number(fProf.bucklingStiffness.toFixed(3)),
    friction: Number(Math.min(2.0, Math.max(0.0, fProf.skinFriction)).toFixed(3)),
    damping: Number(Math.min(3.0, Math.max(0.0, fProf.internalDamping)).toFixed(3)),
    ...(extras ?? {})
  };
}

/**
 * Resolves effective absolute surface & damping parameters WITHOUT quadratic double-scaling.
 *
 * `ov.friction`, `ov.damping`, `ov.bucklingRatio`, and `ov.bucklingStiffness` are owned
 * directly as absolute physical parameters (populated from `fabric.cloPhysics` on fabric
 * selection, or explicitly overridden by the user). They are applied ONCE.
 */
export function resolveEffectiveSurfaceParams(
  fProf: CloFabricPhysicsSpec,
  ov: FabricPhysicsOverride,
  env: PhysicsEnvironmentConfig,
  strengthenActive: boolean,
  envDragBoost: number
): ResolvedSurfacePhysicalParams {
  const avatarBodyDamp = Math.max(0.1, Math.min(3.0, env.avatarBodyDampingScale ?? 1.0));
  const avatarSkinFric = Math.max(0.0, Math.min(3.5, env.avatarSkinFrictionScale ?? 1.0));

  // Single-application absolute ownership (eliminates quadratic x^2 / c bug!)
  const rawDamping =
    Number.isFinite(ov.damping) ? Math.max(0.0, ov.damping) : fProf.internalDamping;
  const effectiveInternalDamp = rawDamping * (0.7 + 0.3 * avatarBodyDamp);
  const baseDamp = 0.996 - effectiveInternalDamp * 0.022;
  const velocityDamping = Math.min(
    0.999,
    Math.max(0.72, baseDamp - (strengthenActive ? 0.012 : 0) - envDragBoost)
  );

  const rawFriction =
    Number.isFinite(ov.friction) ? Math.max(0.0, ov.friction) : fProf.skinFriction;
  const effectiveFriction =
    rawFriction <= 0.005 || avatarSkinFric <= 0.005
      ? 0.0
      : Math.min(4.0, rawFriction * avatarSkinFric);
  const frictionRetain =
    effectiveFriction <= 1e-4
      ? 1.0
      : Math.max(0.01, Math.min(0.995, 1 - effectiveFriction * 0.65));

  const bucklingRatio = Math.max(
    0.02,
    Math.min(0.98, ov.bucklingRatio ?? fProf.bucklingRatio)
  );
  const bucklingStiffness = Math.max(
    0.02,
    Math.min(0.98, ov.bucklingStiffness ?? fProf.bucklingStiffness)
  );
  const buckleThresholdRad = 0.04 + bucklingRatio * 0.56;
  const staticFrictionRatio = Math.max(1.05, Math.min(2.1, fProf.staticFrictionBonus ?? 1.45));

  return {
    effectiveFriction,
    frictionRetain,
    staticFrictionRatio,
    effectiveInternalDamp,
    velocityDamping,
    bucklingRatio,
    bucklingStiffness,
    buckleThresholdRad
  };
}

/**
 * Resolves a complete SI-unit orthotropic shell constitutive material for the live 3D solver,
 * directly consuming `calibrateConstitutiveMaterial(fabric)` + KES-F DNA measurements + user overrides.
 */
export function resolveLiveConstitutiveMaterialSI(
  fabric: EnhancedFabricProperty,
  ov: FabricPhysicsOverride,
  stretchGlobalMult = 1.0,
  frozen = false,
  extraPressureKpa = 0
): LiveConstitutiveMaterialSI {
  const fProf = resolveNativeCloProfile(fabric);

  // DIRECT SCALE-2 FSSE MULTISCALE PATH:
  // When a garment or pattern piece is driven by an FSSE homogenized textile,
  // bypass heuristic priors and feed the exact yarn-level homogenized orthotropic tensor
  // directly into Patroner's XPBD/FEM cloth solver (respecting user overrides & reciprocity).
  const fsse = fabric.fsseConstitutive;
  if (fsse) {
    const arealDensityKgM2 = Math.max(0.015, fsse.arealDensityKgM2 * Math.max(0.1, ov.weightScale));
    const baseThicknessMm = Math.max(0.08, fabric.thicknessMm || fsse.thicknessM * 1000);
    const effThicknessMm = Math.max(0.08, ov.thicknessMm || baseThicknessMm);
    const thicknessM = effThicknessMm / 1000;
    const thicknessScaleRatio = effThicknessMm / baseThicknessMm;

    const recoveryMult = Math.min(3.0, Math.max(0.1, ov.elasticRecoveryScale ?? 1.0));
    const recoveryMod = 0.7 + 0.3 * recoveryMult;

    const warpStretchVal = Math.max(0.05, ov.warpStretch);
    const weftStretchVal = Math.max(0.05, ov.weftStretch);
    const userWarpScale = Math.pow(warpStretchVal, warpStretchVal < 1.0 ? 3.05 : 1.85);
    const userWeftScale = Math.pow(weftStretchVal, weftStretchVal < 1.0 ? 3.05 : 1.85);

    const eWarpNM = Math.max(
      18,
      fsse.eWarpNM *
        userWarpScale *
        Math.max(0.2, stretchGlobalMult) *
        recoveryMod *
        Math.pow(thicknessScaleRatio, 0.5)
    );
    const eWeftNM = Math.max(
      16,
      fsse.eWeftNM *
        userWeftScale *
        Math.max(0.2, stretchGlobalMult) *
        recoveryMod *
        Math.pow(thicknessScaleRatio, 0.5)
    );

    const isKnit = fsse.family === 'knitted';
    const rawGShearNM = Math.max(
      18,
      fsse.gShearNM * Math.max(0.05, ov.shearStiffness) * Math.max(0.2, stretchGlobalMult)
    );
    const maxStableShearNM = Math.sqrt(eWarpNM * eWeftNM) * (isKnit ? 0.48 : 0.65);
    const gShearNM = Math.max(12, Math.min(rawGShearNM, maxStableShearNM));

    // Exact orthotropic Maxwell-Betti reciprocity: nu12 * E_2 = nu21 * E_1, 1 - nu12*nu21 > 0.15
    const maxSafeNu12 = Math.min(0.42, 0.85 * Math.sqrt(eWarpNM / eWeftNM));
    const nu12 = Math.max(0.02, Math.min(fsse.nu12, maxSafeNu12));
    const nu21 = (nu12 * eWeftNM) / eWarpNM;
    const denom = Math.max(0.15, 1.0 - nu12 * nu21);

    const c11NM = eWarpNM / denom;
    const c22NM = eWeftNM / denom;
    const c12NM = (nu12 * eWeftNM) / denom;
    const c66NM = gShearNM;

    const thickBendScale = thicknessScaleRatio * thicknessScaleRatio * thicknessScaleRatio;
    const bendGlobal = Math.max(0.05, ov.bendingStiffness);
    const bWarpNm = Math.max(
      2.5e-7,
      fsse.bWarpNm * bendGlobal * Math.max(0.1, ov.bendWarpScale ?? 1.0) * thickBendScale
    );
    const bWeftNm = Math.max(
      2.0e-7,
      fsse.bWeftNm * bendGlobal * Math.max(0.1, ov.bendWeftScale ?? 1.0) * thickBendScale
    );
    const bBiasNm = 0.5 * (bWarpNm + bWeftNm) * 0.85;

    const creaseMemory = Math.max(0, Math.min(1, 1 - fsse.elasticRecoveryRatio * 0.78));
    const compLower = (fabric.composition || '').toLowerCase();
    const absorptionRatio =
      compLower.includes('polyester') || compLower.includes('nylon') || compLower.includes('elastane')
        ? 0.95
        : compLower.includes('silk')
          ? 1.1
          : 1.55;
    const maxWaterCapacityKgM2 = arealDensityKgM2 * absorptionRatio;
    const shrinkFactor = Math.max(0.65, Math.min(1.35, 1 - (ov.shrinkagePct ?? 0) / 100));
    const seamTension = Math.max(0.6, Math.min(1.4, ov.seamTension));
    const airPorosity = Math.max(0.01, Math.min(0.95, fProf.airPermeability ?? 0.42));
    const airDragCoeff = Math.max(0.3, Math.min(2.2, 1.15 * (1 - airPorosity * 0.55)));

    return {
      fabricId: fabric.id,
      evidenceTier: 'TIER_2_BENCHTOP',
      isMeasuredKes: false,
      arealDensityKgM2,
      thicknessM,
      eWarpNM,
      eWeftNM,
      gShearNM,
      nu12,
      nu21,
      c11NM,
      c22NM,
      c12NM,
      c66NM,
      bWarpNm,
      bWeftNm,
      bBiasNm,
      creaseMemory,
      maxWaterCapacityKgM2,
      airPorosity,
      airDragCoeff,
      maxStretchLimit: fsse.maxStretchLimit,
      shrinkFactor,
      seamTension,
      frozen,
      extraPressurePa: Math.max(-5, Math.min(25, extraPressureKpa)) * 1000
    };
  }

  const calibrated = calibrateConstitutiveMaterial(fabric);
  const dna = FABRIC_CHARACTERISTICS_DNA[fabric.id];

  const effectiveGsm = Math.max(12, fabric.gsm * Math.max(0.1, ov.weightScale));
  const arealDensityKgM2 = effectiveGsm / 1000;

  const baseThicknessMm = Math.max(0.08, fabric.thicknessMm || 0.5);
  const effThicknessMm = Math.max(0.08, ov.thicknessMm || baseThicknessMm);
  const thicknessM = effThicknessMm / 1000;
  const thicknessScaleRatio = effThicknessMm / baseThicknessMm;

  const recoveryMult = Math.min(3.0, Math.max(0.1, ov.elasticRecoveryScale ?? 1.0));
  const recoveryMod = 0.7 + 0.3 * recoveryMult;

  // Convert calibrated 2D membrane moduli from N/cm to SI N/m (1 N/cm = 100 N/m).
  // Calibrate to real KES-F / ASTM D4964 apparel tensile regimes:
  // - Rigid wovens (denim, canvas, heavy embroidered velvet: clo stretch >= 1.6): 20,000–80,000 N/m
  // - Dress wovens (wool crepe, silk satin, challis: clo stretch ~0.6–1.3): 2,000–6,000 N/m low-strain tangent modulus
  // - Compression elastanes (Power Lycra): 2,200–3,200 N/m recovery modulus
  // - Open stretch knits (2x2 rib knit, jersey): 250–950 N/m supple stretch modulus
  const gsmScale = Math.pow(Math.max(0.25, effectiveGsm / 220), 0.4);
  const warpPct = Math.max(0.5, fabric.directional?.warp?.stretchPercent ?? 3);
  const weftPct = Math.max(0.5, fabric.directional?.weft?.stretchPercent ?? 3);
  const isStretchFabric = fabric.stretch !== 'none' || fProf.maxStretchLimit > 1.2;
  const isCompressionElastane =
    fabric.id.includes('lycra') ||
    fabric.id.includes('spandex') ||
    (fabric.composition || '').toLowerCase().includes('elastane') ||
    (fabric.composition || '').toLowerCase().includes('spandex');

  let baseEWarpNM = calibrated.eWarpNCm * 100;
  let baseEWeftNM = calibrated.eWeftNCm * 100;
  if (isStretchFabric) {
    const stretchRefLoadNM = isCompressionElastane ? 3300 : 210;
    if (warpPct > 8) {
      const stretchWarpNM = (stretchRefLoadNM * gsmScale) / (warpPct * 0.01);
      baseEWarpNM = Math.min(baseEWarpNM, stretchWarpNM);
    }
    if (weftPct > 8) {
      const stretchWeftNM = (stretchRefLoadNM * gsmScale) / (weftPct * 0.01);
      baseEWeftNM = Math.min(baseEWeftNM, stretchWeftNM);
    }
  } else {
    // Dress-weight wovens exhibit crimp interchange softening in low-strain apparel drape (Kawabata KES-F)
    const warpCrimpScale = Math.min(1.0, Math.max(0.26, fProf.stretchWarp * 0.30));
    const weftCrimpScale = Math.min(1.0, Math.max(0.26, fProf.stretchWeft * 0.30));
    baseEWarpNM *= warpCrimpScale;
    baseEWeftNM *= weftCrimpScale;
  }

  // Scale with user stretch override & thickness ratio (1.0x default unchanged; extreme 0.25x high-stretch softens nonlinearly)
  const warpStretchVal = Math.max(0.05, ov.warpStretch);
  const weftStretchVal = Math.max(0.05, ov.weftStretch);
  const userWarpScale = Math.pow(warpStretchVal, warpStretchVal < 1.0 ? 3.05 : 1.85);
  const userWeftScale = Math.pow(weftStretchVal, weftStretchVal < 1.0 ? 3.05 : 1.85);
  const eWarpNM = Math.max(
    18,
    baseEWarpNM *
      userWarpScale *
      Math.max(0.2, stretchGlobalMult) *
      recoveryMod *
      Math.pow(thicknessScaleRatio, 0.5)
  );
  const eWeftNM = Math.max(
    16,
    baseEWeftNM *
      userWeftScale *
      Math.max(0.2, stretchGlobalMult) *
      recoveryMod *
      Math.pow(thicknessScaleRatio, 0.5)
  );

  // Shear modulus G_12 [N/m]: prefer measured KES-F shear stiffness when present
  let baseShearNM = calibrated.gShearNCm * 100;
  const isMeasuredKes = Boolean(dna && dna.kesBendingGfCm > 0 && dna.kesShearGfCmDeg > 0);
  if (dna && dna.kesShearGfCmDeg > 0) {
    // Blend calibrated orthotropic shear with KES-F G [gf/(cm·deg)] converted to N/m
    const kesShearNM = dna.kesShearGfCmDeg * GF_PER_CM_DEG_TO_N_PER_M;
    baseShearNM = Math.max(30, 0.65 * kesShearNM + 0.35 * baseShearNM);
  }
  if (isStretchFabric) {
    baseShearNM = Math.min(baseShearNM, 0.45 * Math.min(baseEWarpNM, baseEWeftNM));
  }
  const rawGShearNM = Math.max(
    25,
    baseShearNM * Math.max(0.05, ov.shearStiffness) * Math.max(0.2, stretchGlobalMult)
  );
  // Orthotropic positive-definite stability bound: shear modulus cannot exceed geometric-mean tensile stiffness
  const maxStableShearNM = Math.sqrt(eWarpNM * eWeftNM) * (isStretchFabric ? 0.45 : 0.65);
  const gShearNM = Math.max(12, Math.min(rawGShearNM, maxStableShearNM));

  // Exact orthotropic Poisson symmetry: nu12 * E_2 = nu21 * E_1, 1 - nu12*nu21 > 0.15
  const maxSafeNu12 = Math.min(0.42, 0.85 * Math.sqrt(eWarpNM / eWeftNM));
  const nu12 = Math.min(calibrated.nu12, maxSafeNu12);
  const nu21 = (nu12 * eWeftNM) / eWarpNM;
  const denom = Math.max(0.15, 1.0 - nu12 * nu21);

  const c11NM = eWarpNM / denom;
  const c22NM = eWeftNM / denom;
  const c12NM = (nu12 * eWeftNM) / denom;
  const c66NM = gShearNM;

  // Directional flexural bending rigidity B [N·m]:
  // Prefer KES-F measured bending rigidity B [gf·cm²/cm -> N·m] when available,
  // otherwise use woven-calibrated Kirchhoff plate scaling B = η * E_mem * t² / (12*(1 - nu12*nu21))
  // where η_woven ∈ [0.02, 0.12] captures yarn slip softness vs homogeneous plates.
  const warpWeftBendRatio = Math.max(
    0.55,
    Math.min(1.65, fProf.bendWeft / Math.max(0.05, fProf.bendWarp))
  );
  let baseBWarpNm: number;
  if (dna && dna.kesBendingGfCm > 0) {
    baseBWarpNm = dna.kesBendingGfCm * GF_CM2_PER_CM_TO_N_M;
  } else {
    const drape = fabric.directional.bias.drapeCoefficient ?? 0.48;
    const yarnMobilityEta = Math.max(0.015, Math.min(0.14, 0.02 + drape * 0.10));
    baseBWarpNm = (eWarpNM * thicknessM * thicknessM * yarnMobilityEta) / (12 * denom);
  }

  // Exact Kirchhoff plate t³ scaling for user thickness override relative to base fabric thickness
  const thickBendScale = thicknessScaleRatio * thicknessScaleRatio * thicknessScaleRatio;
  const bendGlobal = Math.max(0.05, ov.bendingStiffness);
  const bWarpNm = Math.max(
    2.5e-7,
    baseBWarpNm * bendGlobal * Math.max(0.1, ov.bendWarpScale ?? 1.0) * thickBendScale
  );
  const bWeftNm = Math.max(
    2.0e-7,
    baseBWarpNm *
      warpWeftBendRatio *
      bendGlobal *
      Math.max(0.1, ov.bendWeftScale ?? 1.0) *
      thickBendScale
  );
  const bBiasNm = 0.5 * (bWarpNm + bWeftNm) * 0.85;

  // Viscoplastic crease memory [0..1] from fabric DNA (linen/taffeta high, silk/jersey low)
  const creaseMemory = Math.max(
    0,
    Math.min(1, dna ? dna.creaseMemory : fabric.stretch !== 'none' ? 0.12 : 0.35)
  );

  // Fiber-based water absorption capacity (kg water / m² fabric at saturation)
  // Natural hydrophilic fibers (cotton/linen/wool) absorb ~1.2x-2.0x dry mass; synthetics/leather ~0.25x-0.6x
  const compLower = (fabric.composition || '').toLowerCase();
  const absorptionRatio =
    compLower.includes('leather') || compLower.includes('vinyl') || compLower.includes('neoprene')
      ? 0.25
      : compLower.includes('polyester') || compLower.includes('nylon') || compLower.includes('spandex')
        ? 0.65
        : compLower.includes('silk')
          ? 1.1
          : 1.55;
  const maxWaterCapacityKgM2 = arealDensityKgM2 * absorptionRatio;

  const shrinkFactor = Math.max(0.65, Math.min(1.35, 1 - (ov.shrinkagePct ?? 0) / 100));
  const seamTension = Math.max(0.6, Math.min(1.4, ov.seamTension));
  const airPorosity = Math.max(0.01, Math.min(0.95, fProf.airPermeability ?? 0.35));
  const airDragCoeff = Math.max(0.3, Math.min(2.2, 1.15 * (1 - airPorosity * 0.55)));

  return {
    fabricId: fabric.id,
    evidenceTier: calibrated.evidenceTier,
    isMeasuredKes,
    arealDensityKgM2,
    thicknessM,
    eWarpNM,
    eWeftNM,
    gShearNM,
    nu12,
    nu21,
    c11NM,
    c22NM,
    c12NM,
    c66NM,
    bWarpNm,
    bWeftNm,
    bBiasNm,
    creaseMemory,
    maxWaterCapacityKgM2,
    airPorosity,
    airDragCoeff,
    maxStretchLimit: fProf.maxStretchLimit,
    shrinkFactor,
    seamTension,
    frozen,
    extraPressurePa: Math.max(-5, Math.min(25, extraPressureKpa)) * 1000
  };
}

/**
 * Evaluates directional bending rigidity B(θ) [N·m] for a hinge whose crease normal
 * is rotated by angle θ relative to the fabric warp axis (orthotropic plate law).
 */
export function evaluateDirectionalBendingRigidityNm(
  mat: LiveConstitutiveMaterialSI,
  cosTheta: number,
  sinTheta: number
): number {
  const c2 = cosTheta * cosTheta;
  const s2 = sinTheta * sinTheta;
  return mat.bWarpNm * c2 * c2 + 2.0 * mat.bBiasNm * c2 * s2 + mat.bWeftNm * s2 * s2;
}
