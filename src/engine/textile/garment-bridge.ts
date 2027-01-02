/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Scale 3 Garment Simulation Integration Bridge
 *
 * Translates any calibrated multiscale `MaterialProfileRecord` (Woven or Knitted) into
 * Patroner's native `SimulationFabricPreset` (`EnhancedFabricProperty` + `CloFabricPhysicsSpec`
 * + `SimulationFabricVisualSpec` + `FabricCharacteristicsDna`), including grain orientation
 * rotation θ_grain so the existing 3D cloth solver & shader pipeline immediately simulate
 * the multiscale-derived mechanical behavior without duplicating garment workflows.
 */

import type {
  CloFabricPhysicsSpec,
  FabricCharacteristicsDna,
  FabricDrapeClass,
  SimulationFabricPreset,
  SimulationFabricVisualSpec
} from '../fabric/simulation-fabric-library';
import type { FabricStretch, FabricWeight } from '../../types';
import type { MaterialProfileRecord } from './textile-schema';

/**
 * Rotates orthotropic moduli (E1, E2, G12) and bending rigidities (B1, B2) by
 * garment cutting grain angle θ [deg] (e.g. 0° straight grain, 45° true bias, 90° crossgrain).
 */
export function resolveGrainRotatedModuli(
  e1: number,
  e2: number,
  g12: number,
  b1: number,
  b2: number,
  grainAngleDeg: number
): {
  readonly effectiveWarpE: number;
  readonly effectiveWeftE: number;
  readonly effectiveShearG: number;
  readonly effectiveBendWarp: number;
  readonly effectiveBendWeft: number;
} {
  const rad = (grainAngleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const c2 = c * c;
  const s2 = s * s;
  const c4 = c2 * c2;
  const s4 = s2 * s2;
  const c2s2 = c2 * s2;

  // Classic orthotropic 4th-order tensor transformation along rotated warp/weft axes
  const effectiveWarpE = e1 * c4 + e2 * s4 + 2 * (g12 * 1.4) * c2s2;
  const effectiveWeftE = e1 * s4 + e2 * c4 + 2 * (g12 * 1.4) * c2s2;
  const effectiveShearG = g12 * Math.pow(c2 - s2, 2) + 0.25 * (e1 + e2) * c2s2;

  const effectiveBendWarp = b1 * c2 + b2 * s2;
  const effectiveBendWeft = b1 * s2 + b2 * c2;

  return {
    effectiveWarpE: Math.max(20, effectiveWarpE),
    effectiveWeftE: Math.max(20, effectiveWeftE),
    effectiveShearG: Math.max(5, effectiveShearG),
    effectiveBendWarp: Math.max(1e-7, effectiveBendWarp),
    effectiveBendWeft: Math.max(1e-7, effectiveBendWeft)
  };
}

/**
 * Converts a calibrated FSSE `MaterialProfileRecord` into a Patroner `SimulationFabricPreset`
 * ready for live 3D Garment Simulation & Pattern Piece material assignment.
 */
export function mapMaterialProfileToSimulationFabric(
  profile: MaterialProfileRecord,
  options?: {
    readonly grainAngleDeg?: number;
    readonly customIdSuffix?: string;
    readonly overrideId?: string;
    readonly overrideName?: string;
    readonly overrideShortName?: string;
    readonly overrideBaseHex?: string;
    readonly overrideWeaveHex?: string;
  }
): SimulationFabricPreset {
  const { definition, constitutive, calibration } = profile;
  const isWoven = definition.family === 'woven';
  const grainDeg = options?.grainAngleDeg ?? profile.defaultGrainAngleDeg ?? 0;

  // Map axis1/axis2 to Patroner's garment Warp (vertical Y) & Weft (horizontal X):
  // Woven: axis1 = Warp, axis2 = Weft
  // Knitted: axis1 = Course (horizontal X), axis2 = Wale (vertical Y) -> swap so vertical = Wale, horizontal = Course!
  const rawWarpE = isWoven ? constitutive.e1NM : constitutive.e2NM;
  const rawWeftE = isWoven ? constitutive.e2NM : constitutive.e1NM;
  const rawBendWarp = isWoven ? constitutive.b1Nm : constitutive.b2Nm;
  const rawBendWeft = isWoven ? constitutive.b2Nm : constitutive.b1Nm;
  const rawNonlinearWarp = isWoven ? constitutive.alpha1NM : constitutive.alpha2NM;
  const rawNonlinearWeft = isWoven ? constitutive.alpha2NM : constitutive.alpha1NM;

  const rotated = resolveGrainRotatedModuli(
    rawWarpE,
    rawWeftE,
    constitutive.g12NM,
    rawBendWarp,
    rawBendWeft,
    grainDeg
  );

  const gsm = Math.max(45, Math.min(680, Math.round(constitutive.arealDensityKgM2 * 1000)));
  const thicknessMm = Number(Math.max(0.12, Math.min(4.5, constitutive.thicknessM * 1000)).toFixed(3));

  const weight: FabricWeight = gsm < 135 ? 'lightweight' : gsm > 245 ? 'heavy' : 'medium';

  // Derive directional stretch percentages at standard 150 N/m benchtop tension
  const benchTensionNM = 150;
  const warpStretchPct = Number(
    Math.max(0.8, Math.min(45, (benchTensionNM / rotated.effectiveWarpE) * 100)).toFixed(1)
  );
  const weftStretchPct = Number(
    Math.max(1.0, Math.min(85, (benchTensionNM / rotated.effectiveWeftE) * 100)).toFixed(1)
  );
  const biasStretchPct = Number(
    Math.max(4.0, Math.min(100, (benchTensionNM / (rotated.effectiveShearG * 1.8)) * 100)).toFixed(1)
  );

  const maxLinearStretch = Math.max(warpStretchPct, weftStretchPct);
  const stretch: FabricStretch =
    isWoven && maxLinearStretch < 5
      ? 'none'
      : isWoven
        ? 'mechanical'
        : maxLinearStretch > 22
          ? 'high-stretch'
          : 'low-stretch';

  // Convert SI bending rigidity B [N·m] to Kawabata KES-F units [gf·cm²/cm]: 1 gf·cm²/cm = 9.80665e-5 N·m
  const meanBendingNm = 0.5 * (rotated.effectiveBendWarp + rotated.effectiveBendWeft);
  const kesBendingGfCm = Number(
    Math.max(0.015, Math.min(2.5, meanBendingNm / 9.80665e-5)).toFixed(4)
  );
  // Convert SI shear modulus G12 [N/m] to KES-F [gf/(cm·deg)]: 1 gf/(cm·deg) = 56.188 N/m
  const kesShearGfCmDeg = Number(
    Math.max(0.08, Math.min(8.5, rotated.effectiveShearG / 56.188)).toFixed(3)
  );

  // Normalize into Patroner's CLO3D solver scalar ranges
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const stretchWarp = Number(clamp(Math.sqrt(rotated.effectiveWarpE / 22000), 0.18, 2.75).toFixed(3));
  const stretchWeft = Number(clamp(Math.sqrt(rotated.effectiveWeftE / 22000), 0.14, 2.55).toFixed(3));
  const shearStiffness = Number(clamp(Math.sqrt(rotated.effectiveShearG / 1400), 0.15, 2.45).toFixed(3));
  const bendWarp = Number(clamp(Math.pow(rotated.effectiveBendWarp / 1.8e-5, 0.45), 0.14, 2.65).toFixed(3));
  const bendWeft = Number(clamp(Math.pow(rotated.effectiveBendWeft / 1.8e-5, 0.45), 0.12, 2.55).toFixed(3));

  const drapeCoeff = Number(clamp(0.18 + 0.42 * Math.tanh(kesBendingGfCm * 2.2), 0.15, 0.92).toFixed(2));
  const drapeClass: FabricDrapeClass =
    drapeCoeff < 0.28
      ? 'liquid'
      : drapeCoeff < 0.40
        ? 'fluid'
        : drapeCoeff < 0.56
          ? 'balanced'
          : drapeCoeff < 0.72
            ? 'crisp'
            : 'structured';

  const maxStretchLimit = Number(
    clamp(
      1 + (isWoven ? constitutive.validDomain.maxStrain1 * 1.3 : constitutive.validDomain.maxStrain1 * 1.5),
      1.04,
      1.62
    ).toFixed(3)
  );

  const cloPhysics: CloFabricPhysicsSpec = {
    stretchWarp,
    stretchWeft,
    shearStiffness,
    bendWarp,
    bendWeft,
    bucklingRatio: Number(clamp(0.16 + drapeCoeff * 0.65, 0.12, 0.90).toFixed(3)),
    bucklingStiffness: Number(clamp(0.14 + drapeCoeff * 0.58, 0.12, 0.88).toFixed(3)),
    internalDamping: Number(clamp(0.68 + constitutive.hysteresisLossRatio * 1.35, 0.58, 1.50).toFixed(3)),
    skinFriction: Number(clamp(constitutive.frictionCoeff * 1.25, 0.14, 0.88).toFixed(3)),
    airDragMult: Number(clamp(220 / Math.max(70, gsm), 0.55, 2.2).toFixed(2)),
    maxStretchLimit,
    elasticRecovery: Number(clamp(constitutive.elasticRecoveryRatio, 0.4, 0.99).toFixed(3)),
    grabFlexibility: Number(clamp(isWoven ? 1.25 - drapeCoeff * 0.65 : 1.48 - drapeCoeff * 0.4, 0.48, 1.72).toFixed(2)),
    airPermeability: Number(clamp(1 - Math.min(0.88, gsm / 400), 0.08, 0.86).toFixed(2)),
    staticFrictionBonus: Number(clamp(1.15 + constitutive.frictionCoeff * 1.1, 1.12, 1.85).toFixed(2))
  };

  // Visual shader parameters derived from actual construction & yarn colors
  const primaryYarn =
    definition.construction.family === 'woven'
      ? definition.construction.warpYarn
      : definition.construction.yarn;
  const secondaryYarn =
    definition.construction.family === 'woven'
      ? definition.construction.weftYarn
      : definition.construction.secondaryYarn ?? definition.construction.yarn;

  const isFilament =
    primaryYarn.fiber.spinningType === 'multifilament' ||
    primaryYarn.fiber.spinningType === 'monofilament';

  const visualPattern: SimulationFabricVisualSpec['pattern'] =
    definition.family === 'knitted'
      ? 'knit'
      : definition.subtype === 'satin'
        ? 'satin'
        : definition.subtype === 'twill'
          ? 'twill'
          : 'plain';

  const visual: SimulationFabricVisualSpec = {
    baseHex: options?.overrideBaseHex ?? primaryYarn.colorHex,
    weaveHex: options?.overrideWeaveHex ?? secondaryYarn.colorHex,
    roughness: isFilament ? 0.30 : definition.family === 'knitted' ? 0.84 : 0.72,
    metalness: isFilament ? 0.06 : 0.0,
    sheen: isFilament ? 0.85 : definition.family === 'knitted' ? 0.55 : 0.38,
    sheenRoughness: isFilament ? 0.24 : 0.62,
    bumpScale: Number(clamp(thicknessMm * 0.0085, 0.0018, 0.011).toFixed(4)),
    pattern: visualPattern
  };

  const characteristics: FabricCharacteristicsDna = {
    weaveStructure: `FSSE ${definition.family.toUpperCase()} · ${definition.subtype} (Grain ${grainDeg}°)`,
    handFeel: `${drapeClass.charAt(0).toUpperCase() + drapeClass.slice(1)} · ${gsm} g/m² · FSSE Homogenized`,
    drapeClass,
    airPermeability: cloPhysics.airPermeability ?? 0.42,
    staticFrictionBonus: cloPhysics.staticFrictionBonus ?? 1.35,
    kesBendingGfCm,
    kesShearGfCmDeg,
    creaseMemory: Number(clamp(1 - constitutive.elasticRecoveryRatio * 0.75, 0.1, 0.92).toFixed(2)),
    idealGarments: isWoven
      ? 'Structured tailoring, shirts, skirts, dresses & woven silhouettes'
      : 'Fitted knitwear, bralettes, base layers, ribbed bands & contoured silhouettes'
  };

  const fabricId =
    options?.overrideId ??
    (options?.customIdSuffix
      ? `fsse-${profile.id}-${options.customIdSuffix}`
      : `fsse-${profile.id}-g${Math.round(grainDeg)}`);

  // Map Poisson ratio consistently with warp/weft axis convention
  const rawNu12 = isWoven
    ? constitutive.nu12
    : Math.min(0.42, (constitutive.nu12 * Math.max(1, constitutive.e2NM)) / Math.max(1, constitutive.e1NM));

  return {
    id: fabricId,
    shortName:
      options?.overrideShortName ??
      `${definition.name.slice(0, 14)}${grainDeg !== 0 ? ` ${grainDeg}°` : ''}`,
    name:
      options?.overrideName ??
      `${definition.name} (FSSE v${profile.version}${grainDeg !== 0 ? `, Grain ${grainDeg}°` : ''})`,
    category: isWoven ? 'cotton-linen' : 'knit-jersey',
    composition: `${primaryYarn.fiber.fiberClass} · ${definition.family}/${definition.subtype} · ${gsm} g/m² (FSSE Homogenized)`,
    weight,
    stretch,
    gsm,
    thicknessMm,
    recommendedEaseCm: isWoven
      ? { waist: 2.5, hip: 4.5, bust: 4.0 }
      : { waist: 0.5, hip: 1.5, bust: 1.5 },
    drapeDescription: `${definition.description} Homogenized from RUC [${(calibration.rucDimensionsM[0] * 1000).toFixed(1)}×${(calibration.rucDimensionsM[1] * 1000).toFixed(1)} mm] (fit error ${calibration.meanRelativeErrorPct}%).`,
    directional: {
      warp: {
        shrinkagePercent: 1.5,
        stretchPercent: warpStretchPct,
        tensileModulusN: Number((rotated.effectiveWarpE * 0.05).toFixed(1)),
        elasticRecoveryPercent: Math.round(constitutive.elasticRecoveryRatio * 100)
      },
      weft: {
        shrinkagePercent: 1.5,
        stretchPercent: weftStretchPct,
        tensileModulusN: Number((rotated.effectiveWeftE * 0.05).toFixed(1)),
        elasticRecoveryPercent: Math.round(constitutive.elasticRecoveryRatio * 100)
      },
      bias: {
        stretchPercent: biasStretchPct,
        drapeCoefficient: drapeCoeff
      }
    },
    moldingFactor: isWoven ? 1.0 : 1.2,
    provenance: 'user-entered',
    isVerified: false,
    isIllustrativeReference: definition.provenance !== 'user-measured',
    revision: `FSSE-${profile.version}-${calibration.structuralHash.slice(0, 8)}`,
    auditWarnings: [
      `Multiscale homogenization (${calibration.maturityLabel}, provenance: ${calibration.provenance}).`
    ],
    handlingNotes: [
      `Derived from Scale 1 3D yarn RUC (${calibration.yarnCount} yarns, ${calibration.segmentCount} rod segments).`,
      `Applied cutting grain orientation: ${grainDeg}°.`
    ],
    fsseConstitutive: {
      profileId: profile.id,
      family: definition.family,
      subtype: definition.subtype,
      grainAngleDeg: grainDeg,
      structuralHash: calibration.structuralHash,
      arealDensityKgM2: constitutive.arealDensityKgM2,
      thicknessM: constitutive.thicknessM,
      eWarpNM: rotated.effectiveWarpE,
      eWeftNM: rotated.effectiveWeftE,
      gShearNM: rotated.effectiveShearG,
      nu12: rawNu12,
      bWarpNm: rotated.effectiveBendWarp,
      bWeftNm: rotated.effectiveBendWeft,
      hysteresisLossRatio: constitutive.hysteresisLossRatio,
      elasticRecoveryRatio: constitutive.elasticRecoveryRatio,
      frictionCoeff: constitutive.frictionCoeff,
      maxStretchLimit,
      nonlinearWarpNM: rawNonlinearWarp,
      nonlinearWeftNM: rawNonlinearWeft,
      meanRelativeErrorPct: calibration.meanRelativeErrorPct
    },
    cloPhysics,
    visual,
    characteristics
  };
}
