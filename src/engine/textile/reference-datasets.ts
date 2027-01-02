/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Reference Textile Calibration Datasets (6 Canonical Samples)
 *
 * Strictly labeled as `literature-derived` structural calibration priors grounded in
 * published textile engineering handbooks (Peirce 1937, Kawabata KES-F, Hearle & Morton,
 * Spencer Knitting Technology, ISO 13934-1, ASTM D5035, ASTM D1388).
 *
 * SCIENTIFIC INTEGRITY DISCLOSURE:
 * These datasets are literature-derived reference specifications and synthetic benchmark
 * envelopes — they are NOT claimed as newly measured proprietary physical laboratory data.
 */

import {
  deriveYarnMechanicsFromFiber,
  TEXTILE_SCHEMA_VERSION,
  type FiberMaterialSpec,
  type TextileDefinition
} from './textile-schema';

export interface ReferenceMechanicalEnvelope {
  readonly testStandard: string;
  /** Literature reference range for initial tangent modulus Axis 1 [N/m] */
  readonly expectedE1RangeNM: readonly [number, number];
  /** Literature reference range for initial tangent modulus Axis 2 [N/m] */
  readonly expectedE2RangeNM: readonly [number, number];
  /** Literature reference range for areal mass [g/m²] */
  readonly expectedGsmRange: readonly [number, number];
  /** Literature reference range for bending rigidity [μN·m] */
  readonly expectedBendingMicroNmRange: readonly [number, number];
  readonly notes: string;
}

export interface ReferenceTextileSample {
  readonly definition: TextileDefinition;
  readonly referenceEnvelope: ReferenceMechanicalEnvelope;
}

// ============================================================================
// Scale 0 Reference Fiber Specifications (Literature-Derived SI Constants)
// ============================================================================

export const FIBER_COTTON_STAPLE: FiberMaterialSpec = {
  fiberClass: 'cotton',
  spinningType: 'staple-spun',
  fiberModulusPa: 5.8e9,
  fiberDensityKgM3: 1520,
  packingFraction: 0.62,
  interFiberFriction: 0.28,
  surfaceStaticFriction: 0.34,
  surfaceKineticFriction: 0.26,
  breakingStrain: 0.085,
  viscoelasticDamping: 0.16,
  provenance: 'literature-derived'
};

export const FIBER_POLYESTER_FILAMENT: FiberMaterialSpec = {
  fiberClass: 'polyester',
  spinningType: 'multifilament',
  fiberModulusPa: 9.2e9,
  fiberDensityKgM3: 1380,
  packingFraction: 0.76,
  interFiberFriction: 0.16,
  surfaceStaticFriction: 0.20,
  surfaceKineticFriction: 0.15,
  breakingStrain: 0.22,
  viscoelasticDamping: 0.11,
  provenance: 'literature-derived'
};

export const FIBER_COTTON_COMBED_KNIT: FiberMaterialSpec = {
  fiberClass: 'cotton',
  spinningType: 'staple-spun',
  fiberModulusPa: 5.4e9,
  fiberDensityKgM3: 1520,
  packingFraction: 0.56,
  interFiberFriction: 0.26,
  surfaceStaticFriction: 0.31,
  surfaceKineticFriction: 0.23,
  breakingStrain: 0.095,
  viscoelasticDamping: 0.18,
  provenance: 'literature-derived'
};

export const FIBER_COTTON_ELASTANE_RIB: FiberMaterialSpec = {
  fiberClass: 'elastane-blend',
  spinningType: 'core-spun',
  fiberModulusPa: 3.4e9,
  fiberDensityKgM3: 1460,
  packingFraction: 0.58,
  interFiberFriction: 0.24,
  surfaceStaticFriction: 0.29,
  surfaceKineticFriction: 0.22,
  breakingStrain: 0.42,
  viscoelasticDamping: 0.14,
  provenance: 'literature-derived'
};

// ============================================================================
// 3 Woven + 3 Knitted Canonical Reference Samples
// ============================================================================

export const REFERENCE_TEXTILE_SAMPLES: readonly ReferenceTextileSample[] = [
  // 1. WOVEN — Plain-Weave Cotton Poplin/Muslin
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-woven-plain-cotton',
      name: 'Plain-Weave Cotton (1/1)',
      description:
        'Balanced 1/1 plain-weave combed cotton reference construction with high interlacing frequency, crisp shear locking, and low directional stretch.',
      family: 'woven',
      subtype: 'plain',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Peirce (1937) J. Text. Inst.; Kawabata KES-FB Cotton Poplin Reference; ISO 13934-1',
      construction: {
        family: 'woven',
        subtype: 'plain',
        warpDensityPerM: 2800, // 28 ends/cm
        weftDensityPerM: 2500, // 25 picks/cm
        repeatWarp: 4,
        repeatWeft: 4,
        warpCrimpRatio: 0.065,
        weftCrimpRatio: 0.085,
        contactFlattening: 0.80,
        warpYarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-24tex-warp',
          label: 'Combed Cotton 24 tex Warp',
          fiber: FIBER_COTTON_STAPLE,
          linearDensityTex: 24,
          aspectRatio: 0.78,
          crossSectionShape: 'elliptical',
          twistTurnsPerM: 760,
          colorHex: '#C2593F'
        }),
        weftYarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-26tex-weft',
          label: 'Combed Cotton 26 tex Weft',
          fiber: FIBER_COTTON_STAPLE,
          linearDensityTex: 26,
          aspectRatio: 0.74,
          crossSectionShape: 'elliptical',
          twistTurnsPerM: 680,
          colorHex: '#D8CFC0'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ISO 13934-1 / KES-FB1 & FB2 (Literature Reference)',
      expectedE1RangeNM: [8000, 65000],
      expectedE2RangeNM: [6000, 55000],
      expectedGsmRange: [110, 175],
      expectedBendingMicroNmRange: [4, 65],
      notes: 'Maximum interlacing frequency (mean float = 1.0) yields high shear stiffness and crisp bending.'
    }
  },

  // 2. WOVEN — 2/2 Twill Cotton Drill/Chino
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-woven-twill-cotton',
      name: '2/2 Twill Cotton Drill',
      description:
        'Right-hand 2/2 balanced cotton twill with diagonal rib geometry, heavier yarns, greater drapeability than plain weave, and distinct warp/weft anisotropy.',
      family: 'woven',
      subtype: 'twill',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Hearle, Grosberg & Backer (1969) Structural Mechanics of Fibers, Yarns, and Fabrics; ASTM D5035',
      construction: {
        family: 'woven',
        subtype: 'twill',
        warpDensityPerM: 1900,
        weftDensityPerM: 1650,
        repeatWarp: 4,
        repeatWeft: 4,
        twillWarpFloat: 2,
        twillWeftFloat: 2,
        twillShift: 1,
        warpCrimpRatio: 0.055,
        weftCrimpRatio: 0.072,
        contactFlattening: 0.82,
        warpYarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-44tex-twill-warp',
          label: 'Ring-Spun Cotton 44 tex Warp',
          fiber: FIBER_COTTON_STAPLE,
          linearDensityTex: 44,
          aspectRatio: 0.80,
          crossSectionShape: 'elliptical',
          twistTurnsPerM: 640,
          colorHex: '#2E5678'
        }),
        weftYarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-48tex-twill-weft',
          label: 'Ring-Spun Cotton 48 tex Weft',
          fiber: FIBER_COTTON_STAPLE,
          linearDensityTex: 48,
          aspectRatio: 0.76,
          crossSectionShape: 'elliptical',
          twistTurnsPerM: 580,
          colorHex: '#CFC5B4'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ASTM D5035 / KES-FB (Literature Reference)',
      expectedE1RangeNM: [12000, 95000],
      expectedE2RangeNM: [9000, 78000],
      expectedGsmRange: [185, 290],
      expectedBendingMicroNmRange: [12, 140],
      notes: 'Mean float = 2.0 lowers shear locking relative to 1/1 plain weave while thicker yarns increase bending stiffness.'
    }
  },

  // 3. WOVEN — 5-Harness Satin Polyester
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-woven-satin-polyester',
      name: '5-Harness Satin Polyester',
      description:
        'Warp-faced 5-harness multifilament polyester satin (move 2) featuring long floats, low inter-yarn friction, fluid shear pliability, and smooth lenticular filaments.',
      family: 'woven',
      subtype: 'satin',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Kawabata & Niwa (1989) Filament Weave Mechanics; ISO 13934-1',
      construction: {
        family: 'woven',
        subtype: 'satin',
        warpDensityPerM: 2600,
        weftDensityPerM: 2100,
        repeatWarp: 5,
        repeatWeft: 5,
        satinHarness: 5,
        satinMove: 2,
        warpCrimpRatio: 0.042,
        weftCrimpRatio: 0.068,
        contactFlattening: 0.84,
        warpYarn: deriveYarnMechanicsFromFiber({
          id: 'poly-18tex-satin-warp',
          label: 'Polyester 18 tex Multifilament Warp',
          fiber: FIBER_POLYESTER_FILAMENT,
          linearDensityTex: 18,
          aspectRatio: 0.65,
          crossSectionShape: 'lenticular',
          twistTurnsPerM: 220,
          colorHex: '#C9A25B'
        }),
        weftYarn: deriveYarnMechanicsFromFiber({
          id: 'poly-22tex-satin-weft',
          label: 'Polyester 22 tex Multifilament Weft',
          fiber: FIBER_POLYESTER_FILAMENT,
          linearDensityTex: 22,
          aspectRatio: 0.68,
          crossSectionShape: 'lenticular',
          twistTurnsPerM: 180,
          colorHex: '#E5DCCB'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ISO 13934-1 / KES-FB (Literature Reference)',
      expectedE1RangeNM: [14000, 110000],
      expectedE2RangeNM: [8000, 75000],
      expectedGsmRange: [95, 165],
      expectedBendingMicroNmRange: [2, 45],
      notes: 'Long 4-pick warp floats and low filament friction yield dramatically lower shear modulus and fluid bias drape.'
    }
  },

  // 4. KNITTED — Single Jersey Cotton
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-knitted-single-jersey-cotton',
      name: 'Single Jersey Cotton Knit',
      description:
        'Standard single-bed weft-knitted combed cotton jersey exhibiting high course-wise extensibility via loop rearrangement and lower wale-wise stretch.',
      family: 'knitted',
      subtype: 'single-jersey',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Leaf & Glaskin (1955); Postle (1971); Vassiliadis et al. (2007) Knitted Loop Geometry; ASTM D3887',
      construction: {
        family: 'knitted',
        subtype: 'single-jersey',
        waleDensityPerM: 1450, // 14.5 wales/cm
        courseDensityPerM: 1850, // 18.5 courses/cm
        repeatWales: 3,
        repeatCourses: 3,
        loopLengthM: 0.0029,
        loopHeadWidthFactor: 0.66,
        loopDepthFactor: 1.35,
        yarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-22tex-jersey',
          label: 'Combed Cotton 22 tex Knitting Yarn',
          fiber: FIBER_COTTON_COMBED_KNIT,
          linearDensityTex: 22,
          aspectRatio: 0.88,
          crossSectionShape: 'circular',
          twistTurnsPerM: 520,
          colorHex: '#4F7A65'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ASTM D3887 / KES-FB (Literature Reference)',
      expectedE1RangeNM: [150, 5500],
      expectedE2RangeNM: [400, 12000],
      expectedGsmRange: [120, 220],
      expectedBendingMicroNmRange: [1, 35],
      notes: 'Loop-leg rotation makes course stiffness (axis 1) markedly lower than wale stiffness (axis 2) and orders of magnitude softer than woven cotton.'
    }
  },

  // 5. KNITTED — 1×1 Rib Knit
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-knitted-rib-1x1',
      name: '1×1 Rib Knit (Cotton/Elastane)',
      description:
        'Alternating front-knit and back-purl double-bed 1×1 rib knit exhibiting accordion lateral contraction, extreme course extensibility, and high elastic recovery.',
      family: 'knitted',
      subtype: 'rib',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Spencer (2001) Knitting Technology; Postle & Munden Rib Mechanics; ASTM D3887',
      construction: {
        family: 'knitted',
        subtype: 'rib',
        waleDensityPerM: 1200,
        courseDensityPerM: 1650,
        repeatWales: 4,
        repeatCourses: 3,
        loopLengthM: 0.0033,
        loopHeadWidthFactor: 0.62,
        loopDepthFactor: 1.55,
        ribFrontWales: 1,
        ribBackWales: 1,
        yarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-elastane-28tex-rib',
          label: 'Cotton/5% Elastane 28 tex Core-Spun',
          fiber: FIBER_COTTON_ELASTANE_RIB,
          linearDensityTex: 28,
          aspectRatio: 0.90,
          crossSectionShape: 'circular',
          twistTurnsPerM: 480,
          colorHex: '#9A4E6E'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ASTM D3887 / ISO 20932-1 (Literature Reference)',
      expectedE1RangeNM: [80, 3800],
      expectedE2RangeNM: [350, 11000],
      expectedGsmRange: [170, 320],
      expectedBendingMicroNmRange: [3, 60],
      notes: 'Alternating front/back needle beds create corrugated z-depth and extreme course-wise stretch with strong elastic recovery.'
    }
  },

  // 6. KNITTED — Interlock Knit
  {
    definition: {
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: 'ref-knitted-interlock',
      name: 'Interlock Double-Knit Cotton',
      description:
        'Symmetric twin-bed phase-shifted interlock knit with smooth dual faces, higher caliper thickness, improved dimensional stability, and greater run resistance than single jersey.',
      family: 'knitted',
      subtype: 'interlock',
      deterministicSeed: 0,
      provenance: 'literature-derived',
      referenceCitation: 'Spencer (2001) Knitting Technology Ch. 8; Vassiliadis Interlock Models; ASTM D3887',
      construction: {
        family: 'knitted',
        subtype: 'interlock',
        waleDensityPerM: 1350,
        courseDensityPerM: 1700,
        repeatWales: 3,
        repeatCourses: 3,
        loopLengthM: 0.0028,
        loopHeadWidthFactor: 0.64,
        loopDepthFactor: 1.32,
        yarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-20tex-interlock-front',
          label: 'Combed Cotton 20 tex Front Bed',
          fiber: FIBER_COTTON_COMBED_KNIT,
          linearDensityTex: 20,
          aspectRatio: 0.88,
          crossSectionShape: 'circular',
          twistTurnsPerM: 540,
          colorHex: '#3A6A8A'
        }),
        secondaryYarn: deriveYarnMechanicsFromFiber({
          id: 'cotton-20tex-interlock-back',
          label: 'Combed Cotton 20 tex Back Bed',
          fiber: FIBER_COTTON_COMBED_KNIT,
          linearDensityTex: 20,
          aspectRatio: 0.88,
          crossSectionShape: 'circular',
          twistTurnsPerM: 540,
          colorHex: '#7FA5BF'
        })
      }
    },
    referenceEnvelope: {
      testStandard: 'ASTM D3887 / ISO 9073 (Literature Reference)',
      expectedE1RangeNM: [350, 9500],
      expectedE2RangeNM: [700, 18000],
      expectedGsmRange: [190, 360],
      expectedBendingMicroNmRange: [5, 85],
      notes: 'Double interlocked needle beds nearly double areal density and thickness while stabilizing course-wise stretch relative to single jersey.'
    }
  }
];

export function getReferenceSampleById(id: string): ReferenceTextileSample | undefined {
  return REFERENCE_TEXTILE_SAMPLES.find(s => s.definition.id === id);
}
