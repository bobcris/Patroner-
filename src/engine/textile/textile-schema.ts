/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER Multiscale Fabric Structure Simulation Engine (FSSE)
 * Core Versioned Data Contracts, SI Unit Validation & Deterministic Serialization
 *
 * All quantities strictly use SI base or explicitly named SI-derived units:
 * - Length: metres (m) [note: mm/cm only at explicit UI display boundary]
 * - Mass: kilograms (kg)
 * - Time: seconds (s)
 * - Force: Newtons (N)
 * - Stress / Modulus: Pascals (Pa = N/m²) or membrane N/m
 * - Bending Rigidity: N·m² (yarn) or N·m (fabric per unit width)
 * - Torsion Rigidity: N·m²
 * - Linear Density: kg/m (1 tex = 1e-6 kg/m)
 * - Areal Density: kg/m² (1 g/m² = 1e-3 kg/m²)
 */

export const TEXTILE_SCHEMA_VERSION = '1.0.0' as const;

export type TextileFamily = 'woven' | 'knitted';

export type WovenSubtype = 'plain' | 'twill' | 'satin';

export type KnittedSubtype = 'single-jersey' | 'rib' | 'interlock';

export type TextileSubtype = WovenSubtype | KnittedSubtype;

export type FiberClass =
  | 'cotton'
  | 'polyester'
  | 'wool'
  | 'silk'
  | 'nylon'
  | 'linen'
  | 'elastane-blend';

export type YarnSpinningType = 'staple-spun' | 'multifilament' | 'monofilament' | 'core-spun';

export type CrossSectionShape = 'circular' | 'elliptical' | 'lenticular';

/**
 * Strict scientific provenance classification.
 * Fabricated physical experimental data is prohibited.
 */
export type DataProvenanceClassification =
  | 'literature-derived'
  | 'synthetic'
  | 'estimated'
  | 'user-measured';

/**
 * Explicit engineering maturity taxonomy mandated across engine & docs.
 */
export type CapabilityMaturityLabel =
  | 'Implemented'
  | 'Tested'
  | 'Numerically verified'
  | 'Experimentally calibrated'
  | 'Physically validated'
  | 'Production-ready';

/**
 * Scale 0 — Effective Fiber Material Specification.
 * Explicitly models effective fiber assembly behavior mapped to yarn mechanics
 * without claiming individual micron-scale fiber simulation.
 */
export interface FiberMaterialSpec {
  readonly fiberClass: FiberClass;
  readonly spinningType: YarnSpinningType;
  /** Effective fiber tensile Young's modulus E_f [Pa] (e.g. cotton ~5.5e9 Pa, polyester ~9.0e9 Pa) */
  readonly fiberModulusPa: number;
  /** Bulk fiber material density ρ_f [kg/m³] (e.g. cotton 1520, polyester 1380) */
  readonly fiberDensityKgM3: number;
  /** Fiber packing fraction φ ∈ (0.25, 0.92] inside the yarn cross-section */
  readonly packingFraction: number;
  /** Effective fiber-to-fiber friction coefficient μ_ff ∈ [0.05, 0.85] */
  readonly interFiberFriction: number;
  /** Yarn-to-yarn surface Coulomb static friction μ_s ∈ [0.05, 1.2] */
  readonly surfaceStaticFriction: number;
  /** Yarn-to-yarn surface Coulomb kinetic friction μ_k ∈ [0.04, 1.0], μ_k <= μ_s */
  readonly surfaceKineticFriction: number;
  /** Effective axial breaking strain ε_break ∈ (0.02, 0.80] */
  readonly breakingStrain: number;
  /** Effective axial viscoelastic damping ratio ζ_f ∈ [0.01, 0.65] */
  readonly viscoelasticDamping: number;
  /** Provenance of fiber constants */
  readonly provenance: DataProvenanceClassification;
}

/**
 * Scale 1 — Yarn Geometric & Effective Mechanical Specification.
 */
export interface YarnDefinition {
  readonly id: string;
  readonly label: string;
  readonly fiber: FiberMaterialSpec;
  /** Linear mass density [tex = g/km = 1e-6 kg/m] */
  readonly linearDensityTex: number;
  /** Nominal major radius a [m] (half-width in fabric plane) */
  readonly radiusMajorM: number;
  /** Nominal minor radius b [m] (half-thickness normal to fabric plane; b = a for circular) */
  readonly radiusMinorM: number;
  readonly crossSectionShape: CrossSectionShape;
  /** Physical yarn twist [turns/m] (positive = Z-twist, negative = S-twist) */
  readonly twistTurnsPerM: number;
  /** Effective axial stiffness EA [N] (derived or overridden from fiber modulus * area * packing) */
  readonly axialStiffnessN: number;
  /** Effective bending stiffness EI [N·m²] (accounts for staple fiber slippage factor) */
  readonly bendingStiffnessNm2: number;
  /** Effective torsional stiffness GJ [N·m²] */
  readonly torsionStiffnessNm2: number;
  /** Transverse cross-section compression modulus E_trans [Pa] */
  readonly transverseModulusPa: number;
  /** Ultimate tensile force before yarn breakage [N] */
  readonly breakingForceN: number;
  /** Display color hex for Structural Explorer */
  readonly colorHex: string;
}

/**
 * Woven construction parameters (Warp x Weft interlacing).
 */
export interface WovenConstructionSpec {
  readonly family: 'woven';
  readonly subtype: WovenSubtype;
  /** Ends per metre (warp density) [yarns/m] (e.g. 2400 = 24 ends/cm) */
  readonly warpDensityPerM: number;
  /** Picks per metre (weft density) [yarns/m] (e.g. 2200 = 22 picks/cm) */
  readonly weftDensityPerM: number;
  /** Number of warp yarns in one Representative Unit Cell repeat */
  readonly repeatWarp: number;
  /** Number of weft yarns in one Representative Unit Cell repeat */
  readonly repeatWeft: number;
  /** For twill: warp float count (e.g. 2 for 2/2 twill, 3 for 3/1 twill) */
  readonly twillWarpFloat?: number;
  /** For twill: weft float count (e.g. 2 for 2/2 twill, 1 for 3/1 twill) */
  readonly twillWeftFloat?: number;
  /** For twill: diagonal step per pick (+1 right-hand Z-twill, -1 left-hand S-twill) */
  readonly twillShift?: number;
  /** For satin: harness count H >= 5 (e.g. 5 or 8) */
  readonly satinHarness?: number;
  /** For satin: move number / counter M coprime to H (e.g. 2 for 5H, 3 for 8H) */
  readonly satinMove?: number;
  /** Warp crimp ratio c_warp = (L_yarn - L_cell) / L_cell ∈ [0.005, 0.25] */
  readonly warpCrimpRatio: number;
  /** Weft crimp ratio c_weft = (L_yarn - L_cell) / L_cell ∈ [0.005, 0.25] */
  readonly weftCrimpRatio: number;
  /** Nominal interlacing contact flattening factor ∈ [0.65, 1.0] */
  readonly contactFlattening: number;
  readonly warpYarn: YarnDefinition;
  readonly weftYarn: YarnDefinition;
}

/**
 * Knitted construction parameters (Continuous Course/Wale Loop Topology).
 */
export interface KnittedConstructionSpec {
  readonly family: 'knitted';
  readonly subtype: KnittedSubtype;
  /** Wales per metre (horizontal loop column density) [wales/m] (e.g. 1400 = 14 wales/cm) */
  readonly waleDensityPerM: number;
  /** Courses per metre (vertical loop row density) [courses/m] (e.g. 1800 = 18 courses/cm) */
  readonly courseDensityPerM: number;
  /** Number of wales in the RUC repeat */
  readonly repeatWales: number;
  /** Number of courses in the RUC repeat */
  readonly repeatCourses: number;
  /** Nominal stitch loop length l [m] (e.g. 0.0028 m = 2.8 mm) */
  readonly loopLengthM: number;
  /** Loop head width factor relative to wale spacing ∈ [0.42, 0.88] */
  readonly loopHeadWidthFactor: number;
  /** Out-of-plane 3D loop arc depth factor relative to yarn diameter ∈ [0.85, 2.6] */
  readonly loopDepthFactor: number;
  /** For rib knits: front knit wales per repeat (e.g. 1 for 1x1 rib, 2 for 2x2 rib) */
  readonly ribFrontWales?: number;
  /** For rib knits: back purl wales per repeat (e.g. 1 for 1x1 rib, 2 for 2x2 rib) */
  readonly ribBackWales?: number;
  /** Main knitting yarn */
  readonly yarn: YarnDefinition;
  /** Optional secondary yarn for interlock second needle bed */
  readonly secondaryYarn?: YarnDefinition;
}

export type TextileConstructionSpec = WovenConstructionSpec | KnittedConstructionSpec;

/**
 * Complete versioned textile structural definition.
 */
export interface TextileDefinition {
  readonly schemaVersion: typeof TEXTILE_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly family: TextileFamily;
  readonly subtype: TextileSubtype;
  readonly construction: TextileConstructionSpec;
  /** Deterministic seed for any stochastic/micro-perturbation (0 = strictly deterministic nominal) */
  readonly deterministicSeed: number;
  /** Structural provenance classification */
  readonly provenance: DataProvenanceClassification;
  /** Literature / standard reference citation */
  readonly referenceCitation?: string;
}

/**
 * Scale 2 — Homogenized Orthotropic Nonlinear Constitutive Model Parameters.
 * Energy density W(F, K, q) [J/m² = N/m] per unit reference fabric area.
 */
export interface HomogenizedConstitutiveParams {
  /** Linear membrane Young's modulus along axis 1 (warp / course) [N/m] */
  readonly e1NM: number;
  /** Linear membrane Young's modulus along axis 2 (weft / wale) [N/m] */
  readonly e2NM: number;
  /** Nonlinear cubic stiffening coefficient along axis 1 [N/m] (crimp lock / loop jamming) */
  readonly alpha1NM: number;
  /** Nonlinear cubic stiffening coefficient along axis 2 [N/m] */
  readonly alpha2NM: number;
  /** Crimp/loop transition strain along axis 1 (onset of rapid stiffening) */
  readonly lockStrain1: number;
  /** Crimp/loop transition strain along axis 2 */
  readonly lockStrain2: number;
  /** In-plane linear shear modulus G12 [N/m] */
  readonly g12NM: number;
  /** Nonlinear shear locking coefficient [N/m] (trellis locking in wovens) */
  readonly shearLockNM: number;
  /** Orthotropic Poisson ratio nu12 (transverse contraction in 2 due to tension in 1) */
  readonly nu12: number;
  /** Reciprocal Poisson ratio nu21 = nu12 * e2NM / e1NM (Maxwell-Betti symmetry) */
  readonly nu21: number;
  /** Bending rigidity along axis 1 [N·m] (per unit width) */
  readonly b1Nm: number;
  /** Bending rigidity along axis 2 [N·m] (per unit width) */
  readonly b2Nm: number;
  /** Torsional/twist bending rigidity B12 [N·m] */
  readonly b12Nm: number;
  /** Transverse through-thickness compressive modulus [Pa] */
  readonly compressionModulusPa: number;
  /** Generalized Maxwell viscoelastic relaxation weight β_1 ∈ [0, 0.7] */
  readonly viscoelasticWeight: number;
  /** Viscoelastic relaxation time constant τ_1 [s] */
  readonly relaxationTimeS: number;
  /** Hysteresis energy loss ratio per load-unload cycle ∈ [0, 0.65] */
  readonly hysteresisLossRatio: number;
  /** Elastic recovery ratio after 10% cyclic strain ∈ [0.35, 1.0] */
  readonly elasticRecoveryRatio: number;
  /** Effective areal mass density [kg/m²] */
  readonly arealDensityKgM2: number;
  /** Effective caliper thickness [m] */
  readonly thicknessM: number;
  /** Effective yarn-to-skin / self friction coefficient */
  readonly frictionCoeff: number;
  /** Calibration validity domain — out-of-domain queries trigger explicit OOD flags */
  readonly validDomain: {
    readonly maxStrain1: number;
    readonly minStrain1: number;
    readonly maxStrain2: number;
    readonly minStrain2: number;
    readonly maxShearAngleRad: number;
    readonly maxCurvatureInvM: number;
  };
}

/**
 * Calibration error metrics & provenance metadata.
 */
export interface CalibrationMetadata {
  readonly calibratedAtIso: string;
  readonly engineVersion: string;
  readonly structuralHash: string;
  readonly provenance: DataProvenanceClassification;
  readonly maturityLabel: CapabilityMaturityLabel;
  readonly rucDimensionsM: readonly [number, number, number];
  readonly yarnCount: number;
  readonly segmentCount: number;
  readonly contactCountAtRest: number;
  /** Mean relative error between RUC homogenization tests and fitted W_eff [%] */
  readonly meanRelativeErrorPct: number;
  /** Maximum relative error across uniaxial/biaxial/shear/bending fits [%] */
  readonly maxRelativeErrorPct: number;
  /** Root-mean-square stress fitting error [N/m] */
  readonly rmseStressNM: number;
  /** Mean absolute error [N/m] */
  readonly maeStressNM: number;
  /** Analytical vs central finite-difference stress derivative consistency residual */
  readonly derivativeConsistencyResidual: number;
  /** Orthotropic Maxwell-Betti reciprocity residual |nu12*E2 - nu21*E1| */
  readonly reciprocityResidual: number;
  readonly notes: readonly string[];
}

/**
 * Persistent versioned material profile saved in Patroner's Textile Laboratory.
 */
export interface MaterialProfileRecord {
  readonly schemaVersion: typeof TEXTILE_SCHEMA_VERSION;
  readonly id: string;
  readonly version: number;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly definition: TextileDefinition;
  readonly constitutive: HomogenizedConstitutiveParams;
  readonly calibration: CalibrationMetadata;
  /** Optional garment-level default grain rotation angle [degrees] */
  readonly defaultGrainAngleDeg: number;
  readonly tags: readonly string[];
}

export interface ValidationIssue {
  readonly field: string;
  readonly severity: 'error' | 'warning';
  readonly message: string;
}

export interface TextileValidationReport {
  readonly valid: boolean;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
}

/**
 * Derives realistic SI yarn mechanical stiffnesses from Scale 0 fiber properties
 * and yarn linear density / cross-section / twist.
 *
 * Uses classical textile mechanics scaling:
 * - Solid fiber area A_f = tex * 1e-6 / ρ_f
 * - Yarn envelope area A_y = π a b; packing φ = A_f / A_y
 * - Twist obliquity factor cos²(α) reduces axial modulus slightly for high twist
 * - Staple yarns experience inter-fiber bending slip (factor ~0.04–0.18 vs solid rod EI)
 */
export function deriveYarnMechanicsFromFiber(params: {
  readonly id: string;
  readonly label: string;
  readonly fiber: FiberMaterialSpec;
  readonly linearDensityTex: number;
  readonly aspectRatio?: number; // b / a (1.0 circular, 0.65 elliptical)
  readonly crossSectionShape?: CrossSectionShape;
  readonly twistTurnsPerM: number;
  readonly colorHex: string;
}): YarnDefinition {
  const { fiber, linearDensityTex, twistTurnsPerM } = params;
  const shape = params.crossSectionShape ?? 'elliptical';
  const aspect = Math.max(0.45, Math.min(1.0, params.aspectRatio ?? (shape === 'circular' ? 1.0 : 0.72)));

  // Linear density in kg/m
  const muKgPerM = Math.max(1e-6, linearDensityTex * 1e-6);
  const solidFiberAreaM2 = muKgPerM / Math.max(500, fiber.fiberDensityKgM3);
  const envelopeAreaM2 = solidFiberAreaM2 / Math.max(0.25, Math.min(0.95, fiber.packingFraction));

  // Area = π * a * b = π * aspect * a²
  const radiusMajorM = Math.sqrt(envelopeAreaM2 / (Math.PI * aspect));
  const radiusMinorM = radiusMajorM * aspect;

  // Surface helix angle α = atan(2π r T)
  const rMean = 0.5 * (radiusMajorM + radiusMinorM);
  const tanAlpha = 2 * Math.PI * rMean * Math.abs(twistTurnsPerM);
  const cos2Alpha = 1 / (1 + tanAlpha * tanAlpha);

  // Staple-spun cohesion factor depends on twist & inter-fiber friction
  const isFilament = fiber.spinningType === 'multifilament' || fiber.spinningType === 'monofilament';
  const stapleCohesion = isFilament
    ? 0.94
    : Math.min(0.82, 0.38 + 0.55 * Math.tanh(tanAlpha * 2.2) * (0.6 + fiber.interFiberFriction));

  const axialStiffnessN = fiber.fiberModulusPa * solidFiberAreaM2 * cos2Alpha * stapleCohesion;

  // Second moment of area of elliptical section about minor axis: I = (π/4) a b³
  const solidI = (Math.PI / 4) * radiusMajorM * Math.pow(radiusMinorM, 3) * fiber.packingFraction;
  // Individual fibers bend somewhat independently (Hearle / Platt factor ~0.04..0.22 for multifilament/staple)
  const fiberSlipBendFactor =
    fiber.spinningType === 'monofilament'
      ? 0.85
      : fiber.spinningType === 'multifilament'
        ? 0.08 + 0.12 * Math.tanh(tanAlpha * 1.5)
        : 0.05 + 0.14 * Math.tanh(tanAlpha * 1.8) * (0.5 + fiber.interFiberFriction);
  const bendingStiffnessNm2 = Math.max(1e-11, fiber.fiberModulusPa * solidI * fiberSlipBendFactor);

  // Torsional rigidity GJ ~ 0.35..0.65 * EI for fibrous yarns
  const torsionStiffnessNm2 = Math.max(1e-11, bendingStiffnessNm2 * 0.48);

  // Transverse compression modulus is much lower than axial due to void compaction (1e6..5e7 Pa)
  const transverseModulusPa = Math.max(
    1.5e6,
    fiber.fiberModulusPa * 0.0025 * Math.pow(fiber.packingFraction, 2.2)
  );

  // Breaking force ~ EA * ε_break * 0.72 (accounting for sub-linear yield before rupture)
  const breakingForceN = Math.max(0.5, axialStiffnessN * fiber.breakingStrain * 0.72);

  return {
    id: params.id,
    label: params.label,
    fiber,
    linearDensityTex,
    radiusMajorM,
    radiusMinorM,
    crossSectionShape: shape,
    twistTurnsPerM,
    axialStiffnessN,
    bendingStiffnessNm2,
    torsionStiffnessNm2,
    transverseModulusPa,
    breakingForceN,
    colorHex: params.colorHex
  };
}

/**
 * Computes a deterministic 64-bit-equivalent hex structural hash (two FNV-1a lanes)
 * over canonical JSON so identical textile definitions always map to identical hashes.
 */
export function computeDeterministicHash(value: unknown): string {
  const canonical = stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

/**
 * Deterministic key-sorted JSON serializer.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries: string[] = [];
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined) {
      entries.push(`${JSON.stringify(key)}:${stableStringify(val)}`);
    }
  }
  return `{${entries.join(',')}}`;
}

/**
 * Validates a YarnDefinition for positive physical SI ranges and mechanical consistency.
 */
export function validateYarnDefinition(
  yarn: YarnDefinition,
  prefix: string,
  errors: ValidationIssue[],
  warnings: ValidationIssue[]
): void {
  const posFinite = (v: number) => typeof v === 'number' && Number.isFinite(v) && v > 0;

  if (!posFinite(yarn.linearDensityTex) || yarn.linearDensityTex > 2500) {
    errors.push({
      field: `${prefix}.linearDensityTex`,
      severity: 'error',
      message: 'Yarn linear density must be finite in (0, 2500] tex.'
    });
  }
  if (!posFinite(yarn.radiusMajorM) || yarn.radiusMajorM > 0.005) {
    errors.push({
      field: `${prefix}.radiusMajorM`,
      severity: 'error',
      message: 'Yarn major radius must be in (0, 0.005] m (0–5 mm).'
    });
  }
  if (!posFinite(yarn.radiusMinorM) || yarn.radiusMinorM > yarn.radiusMajorM * 1.001) {
    errors.push({
      field: `${prefix}.radiusMinorM`,
      severity: 'error',
      message: 'Yarn minor radius must be positive and <= major radius.'
    });
  }
  if (!posFinite(yarn.axialStiffnessN)) {
    errors.push({
      field: `${prefix}.axialStiffnessN`,
      severity: 'error',
      message: 'Yarn axial stiffness EA [N] must be positive.'
    });
  }
  if (!posFinite(yarn.bendingStiffnessNm2)) {
    errors.push({
      field: `${prefix}.bendingStiffnessNm2`,
      severity: 'error',
      message: 'Yarn bending stiffness EI [N·m²] must be positive.'
    });
  }
  if (!posFinite(yarn.torsionStiffnessNm2)) {
    errors.push({
      field: `${prefix}.torsionStiffnessNm2`,
      severity: 'error',
      message: 'Yarn torsional stiffness GJ [N·m²] must be positive.'
    });
  }
  if (yarn.fiber.surfaceKineticFriction > yarn.fiber.surfaceStaticFriction + 1e-6) {
    errors.push({
      field: `${prefix}.fiber.surfaceKineticFriction`,
      severity: 'error',
      message: 'Kinetic Coulomb friction μ_k cannot exceed static friction μ_s.'
    });
  }
  if (yarn.fiber.packingFraction < 0.2 || yarn.fiber.packingFraction > 0.96) {
    errors.push({
      field: `${prefix}.fiber.packingFraction`,
      severity: 'error',
      message: 'Fiber packing fraction must be within [0.20, 0.96].'
    });
  }
  if (yarn.fiber.breakingStrain <= 0.01 || yarn.fiber.breakingStrain > 1.2) {
    warnings.push({
      field: `${prefix}.fiber.breakingStrain`,
      severity: 'warning',
      message: 'Unusual breaking strain outside typical textile range [0.01, 1.2].'
    });
  }
}

/**
 * Comprehensive parameter, SI-unit, and topological validation for TextileDefinition.
 */
export function validateTextileDefinition(def: TextileDefinition): TextileValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!def.id || def.id.trim().length === 0) {
    errors.push({ field: 'id', severity: 'error', message: 'Textile definition id is required.' });
  }
  if (def.family !== def.construction.family) {
    errors.push({
      field: 'family',
      severity: 'error',
      message: `Mismatched textile family (${def.family}) vs construction.family (${def.construction.family}).`
    });
  }
  if (def.subtype !== def.construction.subtype) {
    errors.push({
      field: 'subtype',
      severity: 'error',
      message: `Mismatched subtype (${def.subtype}) vs construction.subtype (${def.construction.subtype}).`
    });
  }

  if (def.construction.family === 'woven') {
    const c = def.construction;
    validateYarnDefinition(c.warpYarn, 'construction.warpYarn', errors, warnings);
    validateYarnDefinition(c.weftYarn, 'construction.weftYarn', errors, warnings);

    if (c.warpDensityPerM < 200 || c.warpDensityPerM > 12000) {
      errors.push({
        field: 'construction.warpDensityPerM',
        severity: 'error',
        message: 'Warp density must be in [200, 12000] yarns/m.'
      });
    }
    if (c.weftDensityPerM < 200 || c.weftDensityPerM > 12000) {
      errors.push({
        field: 'construction.weftDensityPerM',
        severity: 'error',
        message: 'Weft density must be in [200, 12000] yarns/m.'
      });
    }
    if (c.repeatWarp < 2 || c.repeatWeft < 2) {
      errors.push({
        field: 'construction.repeatWarp',
        severity: 'error',
        message: 'Woven RUC repeat must be at least 2×2.'
      });
    }

    const warpPitch = 1 / Math.max(1, c.warpDensityPerM);
    const weftPitch = 1 / Math.max(1, c.weftDensityPerM);
    if (2 * c.warpYarn.radiusMajorM > warpPitch * 1.18) {
      warnings.push({
        field: 'construction.warpDensityPerM',
        severity: 'warning',
        message: 'Warp yarn diameter exceeds spacing (jammed weave); cross-sectional flattening will engage.'
      });
    }
    if (2 * c.weftYarn.radiusMajorM > weftPitch * 1.18) {
      warnings.push({
        field: 'construction.weftDensityPerM',
        severity: 'warning',
        message: 'Weft yarn diameter exceeds spacing (jammed weave); cross-sectional flattening will engage.'
      });
    }

    if (c.subtype === 'satin') {
      const H = c.satinHarness ?? 5;
      const M = c.satinMove ?? 2;
      if (H < 5) {
        errors.push({
          field: 'construction.satinHarness',
          severity: 'error',
          message: 'Satin harness count H must be >= 5.'
        });
      }
      if (M <= 1 || M >= H - 1 || gcd(H, M) !== 1) {
        errors.push({
          field: 'construction.satinMove',
          severity: 'error',
          message: `Satin move number M=${M} must satisfy 1 < M < H-1 and gcd(H, M) = 1 for H=${H}.`
        });
      }
    }
  } else {
    const c = def.construction;
    validateYarnDefinition(c.yarn, 'construction.yarn', errors, warnings);
    if (c.secondaryYarn) {
      validateYarnDefinition(c.secondaryYarn, 'construction.secondaryYarn', errors, warnings);
    }
    if (c.waleDensityPerM < 200 || c.waleDensityPerM > 6000) {
      errors.push({
        field: 'construction.waleDensityPerM',
        severity: 'error',
        message: 'Wale density must be in [200, 6000] wales/m.'
      });
    }
    if (c.courseDensityPerM < 200 || c.courseDensityPerM > 8000) {
      errors.push({
        field: 'construction.courseDensityPerM',
        severity: 'error',
        message: 'Course density must be in [200, 8000] courses/m.'
      });
    }
    if (c.repeatWales < 2 || c.repeatCourses < 2) {
      errors.push({
        field: 'construction.repeatWales',
        severity: 'error',
        message: 'Knitted RUC repeat must be at least 2 wales × 2 courses.'
      });
    }
    const walePitch = 1 / Math.max(1, c.waleDensityPerM);
    if (c.yarn.radiusMajorM * 4 > walePitch * 1.35) {
      warnings.push({
        field: 'construction.waleDensityPerM',
        severity: 'warning',
        message: 'Tight knit gauge: yarn diameter approaches loop leg clearance.'
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

/**
 * Serializes a MaterialProfileRecord deterministically to formatted JSON.
 */
export function serializeMaterialProfile(profile: MaterialProfileRecord): string {
  return JSON.stringify(profile, null, 2);
}

/**
 * Parses and validates a serialized MaterialProfileRecord JSON string.
 */
export function deserializeMaterialProfile(json: string): {
  readonly ok: boolean;
  readonly profile?: MaterialProfileRecord;
  readonly error?: string;
} {
  try {
    const parsed = JSON.parse(json) as Partial<MaterialProfileRecord>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Invalid JSON root object.' };
    }
    if (parsed.schemaVersion !== TEXTILE_SCHEMA_VERSION) {
      return {
        ok: false,
        error: `Unsupported schema version "${String(parsed.schemaVersion)}". Expected "${TEXTILE_SCHEMA_VERSION}".`
      };
    }
    if (!parsed.definition || !parsed.constitutive || !parsed.calibration) {
      return { ok: false, error: 'Missing required definition, constitutive, or calibration blocks.' };
    }
    const validation = validateTextileDefinition(parsed.definition);
    if (!validation.valid) {
      return {
        ok: false,
        error: `Textile definition validation failed: ${validation.errors.map(e => e.message).join('; ')}`
      };
    }
    return { ok: true, profile: parsed as MaterialProfileRecord };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to parse JSON.' };
  }
}
