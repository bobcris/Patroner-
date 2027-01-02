/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Garment-Specific Multiscale Textile Construction Assignments
 *
 * Maps Patroner 3D garments to their exact physically authentic yarn-level textile
 * microstructures (Scale 0 fiber -> Scale 1 3D RUC -> Scale 2 homogenized orthotropic
 * & viscoelastic constitutive tensor -> Scale 3 live garment simulation).
 *
 * Garment 01: Bralette & Briefs Set (`bralette-briefs`)
 * -----------------------------------------------------
 * Authentic atelier intimate-wear construction uses TWO distinct engineered knitted zones:
 *   1. Main Cups, Scooped Back Band & Contoured Brief Panels (`fsse-bralette-rib-2x2`):
 *      - Fine-Gauge 2×2 Rib Knit (92% Combed Cotton / 8% Elastane Core-Spun Plated Yarn)
 *      - Balanced 2-face / 2-back wale alternation -> zero edge curl along V-neck & armholes
 *      - High circumferential (course-wise) extensibility + ~95% elastane recovery for
 *        negative-ease anatomical contouring without tissue pinching or bagging
 *      - Strong vertical (wale-wise) support stiffness along shoulder straps & cups
 *   2. Elastic Waistband & Underbust Anchor Band (`fsse-bralette-band-rib-1x1`):
 *      - High-Recovery Dense 1×1 Plated Compression Rib Band (78% Modal-Cotton / 22% Elastane)
 *      - Elevated circumferential return force, higher static skin friction grip (μ_s = 0.34),
 *        and compact non-rolling double-face thickness to anchor securely through catwalk motion
 */

import {
  registerDynamicSimulationFabric,
  type SimulationFabricPreset
} from '../fabric/simulation-fabric-library';
import { mapMaterialProfileToSimulationFabric } from './garment-bridge';
import { buildCalibratedMaterialProfile } from './material-profile-store';
import {
  deriveYarnMechanicsFromFiber,
  TEXTILE_SCHEMA_VERSION,
  type FiberMaterialSpec,
  type MaterialProfileRecord,
  type TextileDefinition
} from './textile-schema';

/** Canonical FSSE fabric ID for the Bralette main 2×2 cotton-elastane rib knit */
export const FSSE_BRALETTE_BODY_FABRIC_ID = 'fsse-bralette-rib-2x2';
/** Canonical FSSE fabric ID for the Bralette 1×1 high-recovery compression elastic waistband */
export const FSSE_BRALETTE_BAND_FABRIC_ID = 'fsse-bralette-band-rib-1x1';

/**
 * Scale 0 Fiber Spec — 92% Combed Cotton / 8% Elastane Core-Spun Intimate-Wear Yarn
 * Literature-derived from Morton & Hearle (2008), Spencer (2001), and Derler & Gerhardt (2012)
 * human skin-to-cotton rib tribology (μ_s ≈ 0.58 under intimate negative-ease contact).
 */
export const FIBER_BRALETTE_COTTON_ELASTANE_2X2: FiberMaterialSpec = {
  fiberClass: 'elastane-blend',
  spinningType: 'core-spun',
  fiberModulusPa: 3.15e9,
  fiberDensityKgM3: 1470,
  packingFraction: 0.62,
  interFiberFriction: 0.21,
  surfaceStaticFriction: 0.58,
  surfaceKineticFriction: 0.42,
  breakingStrain: 0.54,
  viscoelasticDamping: 0.21,
  provenance: 'literature-derived'
};

/**
 * Scale 0 Fiber Spec — 78% Combed Modal-Cotton / 22% High-Modulus Elastane Band Yarn
 * Higher elastomeric modulus & skin-contact grip (μ_s ≈ 0.72) for non-rolling elastic waistbands.
 */
export const FIBER_BRALETTE_ELASTANE_BAND_1X1: FiberMaterialSpec = {
  fiberClass: 'elastane-blend',
  spinningType: 'core-spun',
  fiberModulusPa: 3.85e9,
  fiberDensityKgM3: 1410,
  packingFraction: 0.68,
  interFiberFriction: 0.24,
  surfaceStaticFriction: 0.72,
  surfaceKineticFriction: 0.52,
  breakingStrain: 0.66,
  viscoelasticDamping: 0.23,
  provenance: 'literature-derived'
};

/**
 * Scale 1 Construction Definition — Bralette Fine-Gauge 2×2 Cotton-Elastane Rib Knit
 * Fine 16.5 wales/cm × 22 courses/cm double-bed intimate-wear gauge with 26 tex core-spun yarn (~200 g/m²).
 */
export const BRALETTE_BODY_RIB_2X2_DEFINITION: TextileDefinition = {
  schemaVersion: TEXTILE_SCHEMA_VERSION,
  id: 'garment-bralette-rib-2x2',
  name: 'Bralette Fine 2×2 Cotton-Elastane Rib',
  family: 'knitted',
  subtype: 'rib',
  deterministicSeed: 0,
  provenance: 'literature-derived',
  referenceCitation: 'Spencer (2001) Ch. 6 Rib Structures; Intimate Apparel 2×2 Fine-Gauge Rib',
  description:
    'Fine-gauge 2×2 cotton-elastane rib knit (26 tex core-spun, 16.5 wales/cm × 22 courses/cm, ~200 g/m²) engineered for sculpted bralette cups, back bands, and contoured briefs: balanced zero-curl edges, high circumferential negative-ease recovery, and strong vertical wale bust support.',
  construction: {
    family: 'knitted',
    subtype: 'rib',
    waleDensityPerM: 1650,
    courseDensityPerM: 2200,
    repeatWales: 4,
    repeatCourses: 3,
    loopLengthM: 0.00325,
    loopHeadWidthFactor: 0.64,
    loopDepthFactor: 1.56,
    ribFrontWales: 2,
    ribBackWales: 2,
    yarn: deriveYarnMechanicsFromFiber({
      id: 'bralette-2x2-yarn',
      label: '26 tex Combed Cotton / 8% Elastane Core-Spun',
      fiber: FIBER_BRALETTE_COTTON_ELASTANE_2X2,
      linearDensityTex: 26,
      crossSectionShape: 'elliptical',
      aspectRatio: 0.86,
      twistTurnsPerM: 620,
      colorHex: '#2C2A32'
    })
  }
};

/**
 * Scale 1 Construction Definition — Bralette High-Recovery 1×1 Compression Waistband Rib
 * Compact 15 wales/cm × 23 courses/cm dense plated 1×1 rib with 38 tex elastane-rich yarn (~305 g/m²).
 */
export const BRALETTE_BAND_RIB_1X1_DEFINITION: TextileDefinition = {
  schemaVersion: TEXTILE_SCHEMA_VERSION,
  id: 'garment-bralette-band-rib-1x1',
  name: 'Bralette 1×1 Compression Waistband Rib',
  family: 'knitted',
  subtype: 'rib',
  deterministicSeed: 0,
  provenance: 'literature-derived',
  referenceCitation: 'Spencer (2001); Plated Elastane Intimate Waistband Rib Architecture',
  description:
    'High-recovery dense 1×1 plated elastane compression rib (38 tex, 15 wales/cm × 23 courses/cm, ~305 g/m²) engineered for bralette underbust anchors and brief waistbands: elevated circumferential return tension, superior skin grip, and anti-roll bending stability.',
  construction: {
    family: 'knitted',
    subtype: 'rib',
    waleDensityPerM: 1500,
    courseDensityPerM: 2300,
    repeatWales: 4,
    repeatCourses: 3,
    loopLengthM: 0.00345,
    loopHeadWidthFactor: 0.66,
    loopDepthFactor: 1.66,
    ribFrontWales: 1,
    ribBackWales: 1,
    yarn: deriveYarnMechanicsFromFiber({
      id: 'bralette-band-1x1-yarn',
      label: '38 tex Modal-Cotton / 22% Elastane Band Yarn',
      fiber: FIBER_BRALETTE_ELASTANE_BAND_1X1,
      linearDensityTex: 38,
      crossSectionShape: 'elliptical',
      aspectRatio: 0.84,
      twistTurnsPerM: 660,
      colorHex: '#222028'
    })
  }
};

export interface GarmentFsseTextileZoneSpec {
  readonly zoneName: string;
  readonly fabricId: string;
  readonly profile: MaterialProfileRecord;
  readonly simulationFabric: SimulationFabricPreset;
  readonly grainAngleDeg: number;
}

export interface GarmentFsseAssignment {
  readonly archetypeId: string;
  readonly garmentLabel: string;
  readonly primaryFabricId: string;
  readonly zones: readonly GarmentFsseTextileZoneSpec[];
  readonly engineeringRationale: string;
}

let cachedBraletteAssignment: GarmentFsseAssignment | null = null;

/**
 * Lazily calibrates (Scale 0 -> Scale 1 3D RUC -> Scale 2 Homogenization -> Scale 3 Preset),
 * caches, and registers the Bralette's two authentic knitted microstructures into Patroner's
 * live simulation fabric registry.
 */
export function getBraletteFsseAssignment(): GarmentFsseAssignment {
  if (!cachedBraletteAssignment) {
    const bodyProfile = buildCalibratedMaterialProfile(BRALETTE_BODY_RIB_2X2_DEFINITION, {
      existingVersion: 0,
      defaultGrainAngleDeg: 0,
      curveSteps: 4,
      relaxationSteps: 4,
      tags: ['garment-assigned', 'bralette', 'knitted', '2x2-rib', 'cotton-elastane']
    });

    const bandProfile = buildCalibratedMaterialProfile(BRALETTE_BAND_RIB_1X1_DEFINITION, {
      existingVersion: 0,
      defaultGrainAngleDeg: 0,
      curveSteps: 4,
      relaxationSteps: 4,
      tags: ['garment-assigned', 'bralette-waistband', 'knitted', '1x1-rib', 'compression-elastane']
    });

    const bodyPreset = mapMaterialProfileToSimulationFabric(bodyProfile, {
      grainAngleDeg: 0,
      overrideId: FSSE_BRALETTE_BODY_FABRIC_ID,
      overrideShortName: 'Bralette 2×2 Rib',
      overrideName: 'Bralette Fine 2×2 Cotton-Elastane Rib (FSSE)',
      overrideBaseHex: '#2C2A32',
      overrideWeaveHex: '#3A3742'
    });

    const bandPreset = mapMaterialProfileToSimulationFabric(bandProfile, {
      grainAngleDeg: 0,
      overrideId: FSSE_BRALETTE_BAND_FABRIC_ID,
      overrideShortName: 'Bralette 1×1 Band',
      overrideName: 'Bralette 1×1 Compression Waistband Rib (FSSE)',
      overrideBaseHex: '#222028',
      overrideWeaveHex: '#2F2C38'
    });

    registerDynamicSimulationFabric(bodyPreset);
    registerDynamicSimulationFabric(bandPreset);

    cachedBraletteAssignment = {
      archetypeId: 'bralette-briefs',
      garmentLabel: 'Bralette & Briefs Set',
      primaryFabricId: FSSE_BRALETTE_BODY_FABRIC_ID,
      zones: [
        {
          zoneName: 'Bralette Cups, Back Band & Brief Body',
          fabricId: FSSE_BRALETTE_BODY_FABRIC_ID,
          profile: bodyProfile,
          simulationFabric: bodyPreset,
          grainAngleDeg: 0
        },
        {
          zoneName: 'Elastic Waistband & Anchor Band',
          fabricId: FSSE_BRALETTE_BAND_FABRIC_ID,
          profile: bandProfile,
          simulationFabric: bandPreset,
          grainAngleDeg: 0
        }
      ],
      engineeringRationale:
        'Balanced 2×2 cotton-elastane rib eliminates V-neck/armhole edge curl while combining high circumferential negative-ease stretch & 95% recovery with strong vertical wale bust support; dense 1×1 plated elastane waistband anchors securely without rolling.'
    };
  }
  return cachedBraletteAssignment;
}

/**
 * Ensures all FSSE garment-specific calibrated fabrics are calibrated and registered
 * in Patroner's dynamic simulation fabric registry. Safe and idempotent to call repeatedly.
 */
export function ensureFsseGarmentFabricsRegistered(): readonly GarmentFsseAssignment[] {
  const bralette = getBraletteFsseAssignment();
  return [bralette];
}

/**
 * Returns the calibrated FSSE MaterialProfileRecords authored for Patroner's canonical garments
 * so users can inspect, test, and refine them directly inside the Textile Laboratory.
 */
export function getGarmentAssignedFsseProfiles(): readonly MaterialProfileRecord[] {
  const bralette = getBraletteFsseAssignment();
  return bralette.zones.map(z => z.profile);
}

/**
 * Looks up the FSSE Garment Assignment for a given Patroner garment archetype, if available.
 */
export function getFsseAssignmentForArchetype(archetypeId: string): GarmentFsseAssignment | null {
  if (archetypeId === 'bralette-briefs') {
    return getBraletteFsseAssignment();
  }
  return null;
}
