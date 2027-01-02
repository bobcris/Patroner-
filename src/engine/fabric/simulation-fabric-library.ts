/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { FabricStretch, FabricWeight } from '../../types';
import { ENHANCED_PRESET_FABRICS } from './fabric-presets';
import type { EnhancedFabricProperty, FabricPropertyProvenanceRecord } from './fabric-types';

export type FabricLibraryCategoryId =
  | 'silk-sheer'
  | 'heritage-couture'
  | 'cotton-linen'
  | 'wool-tailoring'
  | 'denim-canvas'
  | 'knit-jersey'
  | 'rib-elastic'
  | 'technical-leather';

export interface FabricLibraryCategoryMeta {
  readonly id: FabricLibraryCategoryId;
  readonly label: string;
  readonly shortLabel: string;
}

export const FABRIC_LIBRARY_CATEGORIES: ReadonlyArray<FabricLibraryCategoryMeta> = [
  { id: 'silk-sheer', label: 'Silk & Sheer', shortLabel: 'Silk' },
  { id: 'heritage-couture', label: 'Algerian & Haute Couture', shortLabel: 'Couture' },
  { id: 'cotton-linen', label: 'Cotton & Linen', shortLabel: 'Cotton' },
  { id: 'wool-tailoring', label: 'Wool & Tailoring', shortLabel: 'Wool' },
  { id: 'denim-canvas', label: 'Denim & Canvas', shortLabel: 'Denim' },
  { id: 'knit-jersey', label: 'Knits & Jersey', shortLabel: 'Knits' },
  { id: 'rib-elastic', label: 'Ribbing & Elastic', shortLabel: 'Elastic' },
  { id: 'technical-leather', label: 'Technical & Leather', shortLabel: 'Tech' }
];

export type FabricDrapeClass =
  | 'liquid'
  | 'fluid'
  | 'balanced'
  | 'crisp'
  | 'structured'
  | 'rigid';

export interface FabricCharacteristicsDna {
  /** Loom or knitting machine construction (e.g. "3/1 Right-Hand Selvedge Twill") */
  readonly weaveStructure: string;
  /** Tactile hand feel summary (e.g. "Gossamer · Floating · Translucent") */
  readonly handFeel: string;
  /** Macro drape silhouette family */
  readonly drapeClass: FabricDrapeClass;
  /** ASTM D737 normalized air porosity (0.01 sealed leather .. 0.94 sheer chiffon) */
  readonly airPermeability: number;
  /** Static-to-kinetic Coulomb stiction multiplier μ_s / μ_k (1.12 satin .. 1.92 leather) */
  readonly staticFrictionBonus: number;
  /** Kawabata KES-F flexural rigidity B (gf·cm²/cm) */
  readonly kesBendingGfCm: number;
  /** Kawabata KES-F shear stiffness G (gf/cm·deg) */
  readonly kesShearGfCmDeg: number;
  /** Fold & pressed crease retention (0.05 springy knit .. 0.95 crisp linen/canvas) */
  readonly creaseMemory: number;
  /** Recommended silhouettes for this textile */
  readonly idealGarments: string;
}

export interface CloFabricPhysicsSpec {
  /** Normalized warp tensile stiffness scalar (0.18..2.8; lower = stretchier along grain) */
  readonly stretchWarp: number;
  /** Normalized weft tensile stiffness scalar (0.14..2.6; lower = stretchier across grain) */
  readonly stretchWeft: number;
  /** Bias / diagonal shear resistance (0.15..2.5) */
  readonly shearStiffness: number;
  /** Warp flexural rigidity (0.12..2.8) */
  readonly bendWarp: number;
  /** Weft flexural rigidity (0.10..2.6) */
  readonly bendWeft: number;
  /** CLO3D Buckling Ratio (0.08..0.95): compression threshold before sharp crease buckling */
  readonly bucklingRatio: number;
  /** CLO3D Buckling Stiffness (0.08..0.95): fraction of bend stiffness retained post-buckle */
  readonly bucklingStiffness: number;
  /** Internal viscoelastic damping (0.55..1.55) */
  readonly internalDamping: number;
  /** Fabric-to-skin kinetic Coulomb friction coefficient (0.12..0.92) */
  readonly skinFriction: number;
  /** Aerodynamic drag multiplier (0.45..2.6) */
  readonly airDragMult: number;
  /** Maximum permissible elastic elongation multiplier before yarn lock (1.03..1.65) */
  readonly maxStretchLimit: number;
  /** Elastic springback recovery scalar (0.35..1.0; 1.0 = Lycra-like full snap-back) */
  readonly elasticRecovery: number;
  /** Interactive 3D grab pliability multiplier (0.42..1.75) */
  readonly grabFlexibility: number;
  /** ASTM D737 normalized air permeability (0.01..0.95): lets wind bleed through sheer weaves with delicate flutter */
  readonly airPermeability?: number;
  /** Static Coulomb stiction ratio μ_s / μ_k (1.10..1.95): keeps stationary garments anchored on shoulders/bust/waist */
  readonly staticFrictionBonus?: number;
}

export interface SimulationFabricVisualSpec {
  readonly baseHex: string;
  readonly weaveHex: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly bumpScale: number;
  readonly pattern: 'plain' | 'twill' | 'satin' | 'denim' | 'knit';
}

export interface SimulationFabricPreset extends EnhancedFabricProperty {
  readonly category: FabricLibraryCategoryId;
  readonly shortName: string;
  readonly cloPhysics: CloFabricPhysicsSpec;
  readonly visual: SimulationFabricVisualSpec;
  readonly characteristics: FabricCharacteristicsDna;
}

function buildLibraryProvenance(
  gsm: number,
  thicknessMm: number,
  warpShrink: number,
  warpStretch: number,
  weftShrink: number,
  weftStretch: number,
  biasStretch: number,
  molding: number
): FabricPropertyProvenanceRecord {
  const mk = (value: number, unit: string) => ({
    value,
    unit,
    sourceType: 'project-default' as const,
    sourceReference: 'Patroner CLO3D-grade illustrative textile library',
    verificationStatus: 'unverified' as const
  });
  return {
    gsm: mk(gsm, 'g/m²'),
    thicknessMm: mk(thicknessMm, 'mm'),
    warpShrinkage: mk(warpShrink, '%'),
    warpStretch: mk(warpStretch, '%'),
    weftShrinkage: mk(weftShrink, '%'),
    weftStretch: mk(weftStretch, '%'),
    biasStretch: mk(biasStretch, '%'),
    moldingFactor: {
      value: molding,
      unit: 'scalar',
      sourceType: 'estimated',
      sourceReference: 'Patroner empirical provisional model',
      verificationStatus: 'provisional'
    }
  };
}

interface FabricDraftInput {
  readonly id: string;
  readonly shortName: string;
  readonly name: string;
  readonly category: FabricLibraryCategoryId;
  readonly composition: string;
  readonly weight: FabricWeight;
  readonly stretch: FabricStretch;
  readonly gsm: number;
  readonly thicknessMm: number;
  readonly recommendedEaseCm: { waist: number; hip: number; bust: number };
  readonly drapeDescription: string;
  readonly warp: { shrink: number; stretch: number; modulusN: number; recovery: number };
  readonly weft: { shrink: number; stretch: number; modulusN: number; recovery: number };
  readonly bias: { stretch: number; drapeCoeff: number };
  readonly moldingFactor: number;
  readonly handlingNotes: string[];
  readonly cloPhysics: CloFabricPhysicsSpec;
  readonly visual: SimulationFabricVisualSpec;
}

function makeFabricPreset(input: FabricDraftInput): SimulationFabricPreset {
  return {
    id: input.id,
    shortName: input.shortName,
    name: `${input.name} (Illustrative Reference)`,
    category: input.category,
    composition: input.composition,
    weight: input.weight,
    stretch: input.stretch,
    recommendedEaseCm: input.recommendedEaseCm,
    drapeDescription: input.drapeDescription,
    gsm: input.gsm,
    thicknessMm: input.thicknessMm,
    directional: {
      warp: {
        shrinkagePercent: input.warp.shrink,
        stretchPercent: input.warp.stretch,
        tensileModulusN: input.warp.modulusN,
        elasticRecoveryPercent: input.warp.recovery
      },
      weft: {
        shrinkagePercent: input.weft.shrink,
        stretchPercent: input.weft.stretch,
        tensileModulusN: input.weft.modulusN,
        elasticRecoveryPercent: input.weft.recovery
      },
      bias: {
        stretchPercent: input.bias.stretch,
        drapeCoefficient: input.bias.drapeCoeff
      }
    },
    moldingFactor: input.moldingFactor,
    provenance: 'project-default',
    isVerified: false,
    isIllustrativeReference: true,
    propertyProvenance: buildLibraryProvenance(
      input.gsm,
      input.thicknessMm,
      input.warp.shrink,
      input.warp.stretch,
      input.weft.shrink,
      input.weft.stretch,
      input.bias.stretch,
      input.moldingFactor
    ),
    auditWarnings: [
      'Illustrative reference preset: values are representative project defaults, not certified laboratory measurements.'
    ],
    handlingNotes: input.handlingNotes,
    cloPhysics: enrichCloPhysics(input.id, input.cloPhysics),
    visual: input.visual,
    characteristics: getFabricCharacteristicsDna(input.id)
  };
}

/**
 * Deeply researched Kawabata Evaluation System (KES-F), ASTM D737 air porosity,
 * and Coulomb static-vs-kinetic stiction DNA for every single one of the 28 couture textiles.
 */
export const FABRIC_CHARACTERISTICS_DNA: Readonly<Record<string, FabricCharacteristicsDna>> = {
  // --- SILK & SHEER ---
  'silk-chiffon': {
    weaveStructure: 'High-Twist S/Z Plain Gauze',
    handFeel: 'Gossamer · Floating · Sheer',
    drapeClass: 'liquid',
    airPermeability: 0.94,
    staticFrictionBonus: 1.24,
    kesBendingGfCm: 0.012,
    kesShearGfCmDeg: 0.22,
    creaseMemory: 0.14,
    idealGarments: 'Bias gowns, sheer overlays, flutter sleeves'
  },
  'silk-organza': {
    weaveStructure: 'Crisp Filament Plain Sheer',
    handFeel: 'Translucent · Architectural · Glassy',
    drapeClass: 'crisp',
    airPermeability: 0.78,
    staticFrictionBonus: 1.28,
    kesBendingGfCm: 0.185,
    kesShearGfCmDeg: 1.45,
    creaseMemory: 0.76,
    idealGarments: 'Sculpted volumes, sheer capes, couture ruffles'
  },
  'silk-charmeuse': {
    weaveStructure: '8-Harness Liquid Warp Satin',
    handFeel: 'Liquid · Cool · Slippery',
    drapeClass: 'liquid',
    airPermeability: 0.36,
    staticFrictionBonus: 1.12,
    kesBendingGfCm: 0.024,
    kesShearGfCmDeg: 0.31,
    creaseMemory: 0.22,
    idealGarments: 'Bias slip dresses, lingerie, fluid blouses'
  },
  'silk-duchess-satin': {
    weaveStructure: 'High-Density 8-End Bridal Satin',
    handFeel: 'Luminous · Dense · Sculptural',
    drapeClass: 'structured',
    airPermeability: 0.16,
    staticFrictionBonus: 1.16,
    kesBendingGfCm: 0.42,
    kesShearGfCmDeg: 1.85,
    creaseMemory: 0.68,
    idealGarments: 'Corset bodices, evening gowns, tailored sashes'
  },
  'silk-velvet': {
    weaveStructure: 'Cut Viscose-Silk Pile on Chiffon Ground',
    handFeel: 'Plush · Heavy Liquid · High-Grip',
    drapeClass: 'fluid',
    airPermeability: 0.32,
    staticFrictionBonus: 1.82,
    kesBendingGfCm: 0.075,
    kesShearGfCmDeg: 0.62,
    creaseMemory: 0.34,
    idealGarments: 'Draped evening dresses, operas, plush blazers'
  },
  'sheer-hosiery': {
    weaveStructure: '20-Denier Circular-Knit Polyamide Nylon-Elastane Micro-Sheer',
    handFeel: 'Glossy · Silky Nylon · Second-Skin High-Recovery Sheer',
    drapeClass: 'liquid',
    airPermeability: 0.82,
    staticFrictionBonus: 1.38,
    kesBendingGfCm: 0.014,
    kesShearGfCmDeg: 0.24,
    creaseMemory: 0.10,
    idealGarments: 'Thigh-high nylon stockings, sheer tights, couture hosiery'
  },
  'stretch-lace': {
    weaveStructure: 'Scalloped Stretch Chantilly Polyamide-Elastane Lace',
    handFeel: 'Delicate · Openwork · Elastic Couture',
    drapeClass: 'fluid',
    airPermeability: 0.86,
    staticFrictionBonus: 1.44,
    kesBendingGfCm: 0.032,
    kesShearGfCmDeg: 0.42,
    creaseMemory: 0.20,
    idealGarments: 'Lingerie bralettes, cheeky briefs, sheer corsetry'
  },

  // --- ALGERIAN & HAUTE COUTURE ---
  'velvet-qatifa': {
    weaveStructure: 'Royal Algerian Dense Silk-Pile Qatifa Velvet',
    handFeel: 'Regal · Deep Pile · Sculpted Couture',
    drapeClass: 'structured',
    airPermeability: 0.22,
    staticFrictionBonus: 1.86,
    kesBendingGfCm: 0.265,
    kesShearGfCmDeg: 1.18,
    creaseMemory: 0.44,
    idealGarments: 'Algerian Karakou, Caftan El Kadi, royal ceremonial outerwear'
  },
  'fetla-medjboud-velvet': {
    weaveStructure: '24k Gold Fetla & Medjboud Couched Qatifa Velvet',
    handFeel: 'Opulent · Heavy Embossed Gold · Architectural',
    drapeClass: 'structured',
    airPermeability: 0.14,
    staticFrictionBonus: 1.88,
    kesBendingGfCm: 0.58,
    kesShearGfCmDeg: 2.05,
    creaseMemory: 0.62,
    idealGarments: 'Karakou Algérois, Caftan El Kadi, ceremonial embroidered jackets'
  },
  'brocade-silk-damask': {
    weaveStructure: 'Woven Gold-Weft Silk Jacquard Damask',
    handFeel: 'Luminous · Crisp Relief · Ceremonial',
    drapeClass: 'crisp',
    airPermeability: 0.24,
    staticFrictionBonus: 1.28,
    kesBendingGfCm: 0.34,
    kesShearGfCmDeg: 1.56,
    creaseMemory: 0.66,
    idealGarments: 'Caftans, Karakou vests, formal skirts, ceremonial sashes'
  },
  'kheyt-silk-satin': {
    weaveStructure: 'Pure Mulberry 8-End Liquid Chelka Silk Satin',
    handFeel: 'Molten · Luminous Champagne · Flowing',
    drapeClass: 'liquid',
    airPermeability: 0.34,
    staticFrictionBonus: 1.14,
    kesBendingGfCm: 0.028,
    kesShearGfCmDeg: 0.36,
    creaseMemory: 0.24,
    idealGarments: 'Seroual Chelka, Caftan under-dresses, draped sashes'
  },

  // --- COTTON & LINEN ---
  'cotton-voile': {
    weaveStructure: 'Combed High-Twist Open Plain',
    handFeel: 'Airy · Featherlight · Semi-Sheer',
    drapeClass: 'fluid',
    airPermeability: 0.86,
    staticFrictionBonus: 1.32,
    kesBendingGfCm: 0.028,
    kesShearGfCmDeg: 0.44,
    creaseMemory: 0.46,
    idealGarments: 'Summer shirts, layered tunics, airy linings'
  },
  'cotton-poplin': {
    weaveStructure: 'Tight Fine-Warp / Coarse-Weft Plain',
    handFeel: 'Crisp · Paper-Fresh · Snappy',
    drapeClass: 'crisp',
    airPermeability: 0.48,
    staticFrictionBonus: 1.35,
    kesBendingGfCm: 0.145,
    kesShearGfCmDeg: 1.62,
    creaseMemory: 0.82,
    idealGarments: 'Tailored dress shirts, pleated poplin skirts'
  },
  'stretch-poplin': {
    weaveStructure: 'Elastane-Weft Crisp Shirting Plain',
    handFeel: 'Snappy · Contoured · Smooth',
    drapeClass: 'crisp',
    airPermeability: 0.42,
    staticFrictionBonus: 1.38,
    kesBendingGfCm: 0.132,
    kesShearGfCmDeg: 1.34,
    creaseMemory: 0.64,
    idealGarments: 'Fitted shirts, sculpted bodices, cinched waists'
  },
  'cotton-twill': {
    weaveStructure: '2/1 Diagonal Chino Twill',
    handFeel: 'Substantial · Smooth · Dependable',
    drapeClass: 'structured',
    airPermeability: 0.28,
    staticFrictionBonus: 1.46,
    kesBendingGfCm: 0.38,
    kesShearGfCmDeg: 2.35,
    creaseMemory: 0.72,
    idealGarments: 'Chinos, trench coats, structured skirts'
  },
  'linen-heavy': {
    weaveStructure: 'Slubbed Flax Basket Plain',
    handFeel: 'Dry · Cool · Architectural Crease',
    drapeClass: 'crisp',
    airPermeability: 0.62,
    staticFrictionBonus: 1.54,
    kesBendingGfCm: 0.48,
    kesShearGfCmDeg: 2.15,
    creaseMemory: 0.94,
    idealGarments: 'Wide-leg trousers, resort blazers, box dresses'
  },

  // --- WOOL & TAILORING ---
  'wool-crepe': {
    weaveStructure: 'High-Twist Pebble Crepe Weave',
    handFeel: 'Springy · Dry Pebble · Fluid Tailoring',
    drapeClass: 'balanced',
    airPermeability: 0.44,
    staticFrictionBonus: 1.52,
    kesBendingGfCm: 0.115,
    kesShearGfCmDeg: 0.92,
    creaseMemory: 0.42,
    idealGarments: 'Atelier dresses, soft suiting, fluid trousers'
  },
  'wool-gabardine': {
    weaveStructure: 'Steep 63° Worsted Twill',
    handFeel: 'Sleek · Resilient · Razor-Crease',
    drapeClass: 'balanced',
    airPermeability: 0.28,
    staticFrictionBonus: 1.44,
    kesBendingGfCm: 0.24,
    kesShearGfCmDeg: 1.48,
    creaseMemory: 0.74,
    idealGarments: 'Savile Row trousers, blazers, pleated kilts'
  },
  'cashmere-double-face': {
    weaveStructure: 'Split-Layer Double-Cloth Brushed Twill',
    handFeel: 'Cloud-Soft · Lofty · Warm',
    drapeClass: 'structured',
    airPermeability: 0.34,
    staticFrictionBonus: 1.66,
    kesBendingGfCm: 0.56,
    kesShearGfCmDeg: 1.72,
    creaseMemory: 0.28,
    idealGarments: 'Unlined wrap coats, couture capes, boxy jackets'
  },
  'herringbone-tweed': {
    weaveStructure: 'Broken Chevron 2/2 Woollen Twill',
    handFeel: 'Lofty · Textural · High-Friction',
    drapeClass: 'structured',
    airPermeability: 0.38,
    staticFrictionBonus: 1.72,
    kesBendingGfCm: 0.68,
    kesShearGfCmDeg: 2.45,
    creaseMemory: 0.52,
    idealGarments: 'Structured blazers, overcoats, heritage skirts'
  },

  // --- DENIM & CANVAS ---
  'stretch-denim': {
    weaveStructure: '3/1 Indigo Twill w/ Elastane Core',
    handFeel: 'Supportive · Contoured · Recovery-Rich',
    drapeClass: 'structured',
    airPermeability: 0.18,
    staticFrictionBonus: 1.58,
    kesBendingGfCm: 0.52,
    kesShearGfCmDeg: 2.60,
    creaseMemory: 0.58,
    idealGarments: 'Slim jeans, contoured denim jackets, minis'
  },
  'selvedge-denim': {
    weaveStructure: 'Raw 14oz Shuttle-Loom 3/1 Twill',
    handFeel: 'Boardy · Crisp · Heavy Architectural',
    drapeClass: 'rigid',
    airPermeability: 0.11,
    staticFrictionBonus: 1.68,
    kesBendingGfCm: 1.48,
    kesShearGfCmDeg: 5.40,
    creaseMemory: 0.88,
    idealGarments: 'Raw jeans, trucker jackets, sculptural corsets'
  },
  'heavy-canvas': {
    weaveStructure: '2-Ply Basket-Weave No. 10 Duck',
    handFeel: 'Armor-Stiff · Matte · Self-Supporting',
    drapeClass: 'rigid',
    airPermeability: 0.06,
    staticFrictionBonus: 1.76,
    kesBendingGfCm: 2.15,
    kesShearGfCmDeg: 7.20,
    creaseMemory: 0.92,
    idealGarments: 'Workwear coats, corsetry, sculptural outerwear'
  },

  // --- KNITS & JERSEY ---
  'cotton-jersey': {
    weaveStructure: 'Single-Jersey Circular Weft Knit',
    handFeel: 'Soft · Breathable · Natural Recovery',
    drapeClass: 'fluid',
    airPermeability: 0.60,
    staticFrictionBonus: 1.48,
    kesBendingGfCm: 0.042,
    kesShearGfCmDeg: 0.36,
    creaseMemory: 0.12,
    idealGarments: 'T-shirts, draped knit dresses, base layers'
  },
  'french-terry': {
    weaveStructure: 'Looped-Back Circular Fleece Knit',
    handFeel: 'Cushy · Medium Loft · Slouchy',
    drapeClass: 'balanced',
    airPermeability: 0.46,
    staticFrictionBonus: 1.58,
    kesBendingGfCm: 0.165,
    kesShearGfCmDeg: 0.78,
    creaseMemory: 0.18,
    idealGarments: 'Sweatshirts, hoodies, relaxed lounge pants'
  },
  'heavy-fleece': {
    weaveStructure: '3-End Brushed Heavy Loopback Knit',
    handFeel: 'Thick · Plush · Boxy Streetwear',
    drapeClass: 'structured',
    airPermeability: 0.34,
    staticFrictionBonus: 1.65,
    kesBendingGfCm: 0.34,
    kesShearGfCmDeg: 1.18,
    creaseMemory: 0.22,
    idealGarments: 'Oversized hoodies, heavy joggers, pullovers'
  },
  'merino-fine-knit': {
    weaveStructure: '28-Gauge Fine Merino Single Knit',
    handFeel: 'Silky-Wool · Fluid · Zero-Bulk',
    drapeClass: 'fluid',
    airPermeability: 0.56,
    staticFrictionBonus: 1.50,
    kesBendingGfCm: 0.052,
    kesShearGfCmDeg: 0.42,
    creaseMemory: 0.10,
    idealGarments: 'Fine sweaters, turtleneck base layers, cardigans'
  },
  'ponte-roma': {
    weaveStructure: 'Stable Double-Knit Interlock',
    handFeel: 'Firm · Smooth · Sculpting Double-Knit',
    drapeClass: 'balanced',
    airPermeability: 0.32,
    staticFrictionBonus: 1.50,
    kesBendingGfCm: 0.26,
    kesShearGfCmDeg: 1.12,
    creaseMemory: 0.24,
    idealGarments: 'Tailored knit blazers, bodycon dresses, leggings'
  },

  // --- RIBBING & ELASTIC ---
  'rib-knit-2x2': {
    weaveStructure: '2×2 Tubular Interlock Rib Knit',
    handFeel: 'Bouncy · High-Grip · Elastic Recovery',
    drapeClass: 'balanced',
    airPermeability: 0.52,
    staticFrictionBonus: 1.84,
    kesBendingGfCm: 0.18,
    kesShearGfCmDeg: 0.54,
    creaseMemory: 0.08,
    idealGarments: 'Bralettes, waistbands, cuffs, fitted tanks'
  },
  'power-lycra': {
    weaveStructure: '4-Way Matte Tricot Warp Knit',
    handFeel: 'Second-Skin · Compressive · Zero-Sag',
    drapeClass: 'fluid',
    airPermeability: 0.24,
    staticFrictionBonus: 1.74,
    kesBendingGfCm: 0.064,
    kesShearGfCmDeg: 0.48,
    creaseMemory: 0.05,
    idealGarments: 'Swimwear, sports bras, bodysuits, activewear'
  },
  'power-mesh-elastic': {
    weaveStructure: 'Raschel Elastane Power-Net Mesh',
    handFeel: 'Breathable · High-Snap · Sculpting',
    drapeClass: 'fluid',
    airPermeability: 0.90,
    staticFrictionBonus: 1.62,
    kesBendingGfCm: 0.036,
    kesShearGfCmDeg: 0.34,
    creaseMemory: 0.06,
    idealGarments: 'Lingerie wings, contour panels, athletic linings'
  },

  // --- TECHNICAL & LEATHER ---
  'scuba-neoprene': {
    weaveStructure: 'Closed-Cell Foam Bonded Double Knit',
    handFeel: 'Spongy · Self-Standing · Bell-Curve',
    drapeClass: 'rigid',
    airPermeability: 0.02,
    staticFrictionBonus: 1.78,
    kesBendingGfCm: 1.72,
    kesShearGfCmDeg: 3.90,
    creaseMemory: 0.16,
    idealGarments: 'Architectural A-line skirts, avant-garde coats'
  },
  'lambskin-leather': {
    weaveStructure: 'Full-Grain Aniline Drum-Dyed Hide',
    handFeel: 'Supple · Heavy · Sticky-Grip',
    drapeClass: 'structured',
    airPermeability: 0.01,
    staticFrictionBonus: 1.92,
    kesBendingGfCm: 2.38,
    kesShearGfCmDeg: 8.40,
    creaseMemory: 0.78,
    idealGarments: 'Biker jackets, leather trousers, structured corsets'
  },
  'ripstop-nylon': {
    weaveStructure: 'Grid-Reinforced Calendered Micro-Plain',
    handFeel: 'Featherlight · Papery · Windproof Sail',
    drapeClass: 'crisp',
    airPermeability: 0.03,
    staticFrictionBonus: 1.18,
    kesBendingGfCm: 0.095,
    kesShearGfCmDeg: 1.55,
    creaseMemory: 0.66,
    idealGarments: 'Windbreakers, puffer shells, parachute pants'
  }
};

function getFabricCharacteristicsDna(fabricId: string): FabricCharacteristicsDna {
  return FABRIC_CHARACTERISTICS_DNA[fabricId] ?? FABRIC_CHARACTERISTICS_DNA['wool-crepe'];
}

function enrichCloPhysics(fabricId: string, base: CloFabricPhysicsSpec): CloFabricPhysicsSpec {
  const dna = getFabricCharacteristicsDna(fabricId);
  return {
    ...base,
    airPermeability: base.airPermeability ?? dna.airPermeability,
    staticFrictionBonus: base.staticFrictionBonus ?? dna.staticFrictionBonus
  };
}

const CANONICAL_META: Readonly<
  Record<
    string,
    {
      readonly category: FabricLibraryCategoryId;
      readonly shortName: string;
      readonly cloPhysics: CloFabricPhysicsSpec;
      readonly visual: SimulationFabricVisualSpec;
    }
  >
> = {
  'wool-crepe': {
    category: 'wool-tailoring',
    shortName: 'Wool Crepe',
    cloPhysics: {
      stretchWarp: 1.05,
      stretchWeft: 0.96,
      shearStiffness: 0.85,
      bendWarp: 0.95,
      bendWeft: 0.92,
      bucklingRatio: 0.50,
      bucklingStiffness: 0.48,
      internalDamping: 1.05,
      skinFriction: 0.46,
      airDragMult: 0.95,
      maxStretchLimit: 1.12,
      elasticRecovery: 0.85,
      grabFlexibility: 1.0
    },
    visual: {
      baseHex: '#3A3835',
      weaveHex: '#524F49',
      roughness: 0.85,
      metalness: 0.0,
      sheen: 0.42,
      sheenRoughness: 0.68,
      bumpScale: 0.0052,
      pattern: 'plain'
    }
  },
  'cotton-twill': {
    category: 'cotton-linen',
    shortName: 'Cotton Twill',
    cloPhysics: {
      stretchWarp: 1.35,
      stretchWeft: 1.24,
      shearStiffness: 1.18,
      bendWarp: 1.28,
      bendWeft: 1.16,
      bucklingRatio: 0.62,
      bucklingStiffness: 0.58,
      internalDamping: 1.12,
      skinFriction: 0.52,
      airDragMult: 0.88,
      maxStretchLimit: 1.08,
      elasticRecovery: 0.62,
      grabFlexibility: 0.82
    },
    visual: {
      baseHex: '#C7B89E',
      weaveHex: '#AD9A7C',
      roughness: 0.76,
      metalness: 0.0,
      sheen: 0.22,
      sheenRoughness: 0.76,
      bumpScale: 0.0046,
      pattern: 'twill'
    }
  },
  'silk-charmeuse': {
    category: 'silk-sheer',
    shortName: 'Silk Charmeuse',
    cloPhysics: {
      stretchWarp: 0.85,
      stretchWeft: 0.72,
      shearStiffness: 0.25,
      bendWarp: 0.28,
      bendWeft: 0.24,
      bucklingRatio: 0.18,
      bucklingStiffness: 0.14,
      internalDamping: 0.72,
      skinFriction: 0.18,
      airDragMult: 1.85,
      maxStretchLimit: 1.14,
      elasticRecovery: 0.54,
      grabFlexibility: 1.35
    },
    visual: {
      baseHex: '#7D3C4A',
      weaveHex: '#B66A7A',
      roughness: 0.24,
      metalness: 0.10,
      sheen: 0.96,
      sheenRoughness: 0.20,
      bumpScale: 0.0014,
      pattern: 'satin'
    }
  },
  'linen-heavy': {
    category: 'cotton-linen',
    shortName: 'Belgian Linen',
    cloPhysics: {
      stretchWarp: 1.55,
      stretchWeft: 1.45,
      shearStiffness: 1.28,
      bendWarp: 1.48,
      bendWeft: 1.38,
      bucklingRatio: 0.72,
      bucklingStiffness: 0.30,
      internalDamping: 1.16,
      skinFriction: 0.56,
      airDragMult: 0.85,
      maxStretchLimit: 1.06,
      elasticRecovery: 0.42,
      grabFlexibility: 0.75
    },
    visual: {
      baseHex: '#D8CEBC',
      weaveHex: '#B8A88E',
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.14,
      sheenRoughness: 0.88,
      bumpScale: 0.0074,
      pattern: 'plain'
    }
  },
  'selvedge-denim': {
    category: 'denim-canvas',
    shortName: 'Selvedge Denim',
    cloPhysics: {
      stretchWarp: 2.55,
      stretchWeft: 2.35,
      shearStiffness: 2.45,
      bendWarp: 2.95,
      bendWeft: 2.65,
      bucklingRatio: 0.78,
      bucklingStiffness: 0.86,
      internalDamping: 1.42,
      skinFriction: 0.72,
      airDragMult: 0.48,
      maxStretchLimit: 1.04,
      elasticRecovery: 0.48,
      grabFlexibility: 0.48
    },
    visual: {
      baseHex: '#355686',
      weaveHex: '#8FB0DA',
      roughness: 0.91,
      metalness: 0.0,
      sheen: 0.16,
      sheenRoughness: 0.85,
      bumpScale: 0.0115,
      pattern: 'denim'
    }
  },
  'ponte-roma': {
    category: 'knit-jersey',
    shortName: 'Ponte Roma',
    cloPhysics: {
      stretchWarp: 0.52,
      stretchWeft: 0.34,
      shearStiffness: 0.52,
      bendWarp: 0.72,
      bendWeft: 0.62,
      bucklingRatio: 0.36,
      bucklingStiffness: 0.38,
      internalDamping: 0.96,
      skinFriction: 0.44,
      airDragMult: 0.82,
      maxStretchLimit: 1.28,
      elasticRecovery: 0.89,
      grabFlexibility: 1.48
    },
    visual: {
      baseHex: '#25282E',
      weaveHex: '#3F4550',
      roughness: 0.72,
      metalness: 0.0,
      sheen: 0.36,
      sheenRoughness: 0.64,
      bumpScale: 0.0046,
      pattern: 'knit'
    }
  }
};

const CANONICAL_WRAPPED: SimulationFabricPreset[] = ENHANCED_PRESET_FABRICS.map(base => {
  const meta = CANONICAL_META[base.id] ?? CANONICAL_META['wool-crepe'];
  return {
    ...base,
    category: meta.category,
    shortName: meta.shortName,
    cloPhysics: enrichCloPhysics(base.id, meta.cloPhysics),
    visual: meta.visual,
    characteristics: getFabricCharacteristicsDna(base.id)
  };
});

const ADDITIONAL_SIMULATION_FABRICS: SimulationFabricPreset[] = [
  // --- SILK & SHEER ---
  makeFabricPreset({
    id: 'silk-chiffon',
    shortName: 'Silk Chiffon',
    name: 'Silk Georgette Chiffon 8mm',
    category: 'silk-sheer',
    composition: '100% High-Twist Mulberry Silk (38 g/m²)',
    weight: 'lightweight',
    stretch: 'mechanical',
    gsm: 38,
    thicknessMm: 0.12,
    recommendedEaseCm: { waist: 2.5, hip: 4.0, bust: 4.5 },
    drapeDescription: 'Gossamer floating drape with delicate ripples and high aerodynamic billow.',
    warp: { shrink: 1.5, stretch: 2.5, modulusN: 170, recovery: 48 },
    weft: { shrink: 1.5, stretch: 4.0, modulusN: 145, recovery: 50 },
    bias: { stretch: 38.0, drapeCoeff: 0.16 },
    moldingFactor: 0.62,
    handlingNotes: [
      'Use 60/8 microtex needle and rolled French seams or baby-hem finishes.',
      'Stabilize neckline and shoulder seams with sheer silk organza stay tape.'
    ],
    cloPhysics: {
      stretchWarp: 0.64,
      stretchWeft: 0.56,
      shearStiffness: 0.16,
      bendWarp: 0.14,
      bendWeft: 0.12,
      bucklingRatio: 0.10,
      bucklingStiffness: 0.09,
      internalDamping: 0.62,
      skinFriction: 0.22,
      airDragMult: 2.55,
      maxStretchLimit: 1.15,
      elasticRecovery: 0.49,
      grabFlexibility: 1.62
    },
    visual: {
      baseHex: '#EAE0D5',
      weaveHex: '#F7F1EA',
      roughness: 0.48,
      metalness: 0.04,
      sheen: 0.72,
      sheenRoughness: 0.42,
      bumpScale: 0.0012,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'silk-organza',
    shortName: 'Silk Organza',
    name: 'Crisp Couture Silk Organza',
    category: 'silk-sheer',
    composition: '100% Filament Silk Plain Weave (48 g/m²)',
    weight: 'lightweight',
    stretch: 'none',
    gsm: 48,
    thicknessMm: 0.15,
    recommendedEaseCm: { waist: 3.0, hip: 5.5, bust: 5.0 },
    drapeDescription: 'Featherweight yet sculptural architectural volume with crisp buckling folds.',
    warp: { shrink: 0.8, stretch: 1.0, modulusN: 420, recovery: 58 },
    weft: { shrink: 0.8, stretch: 1.5, modulusN: 390, recovery: 58 },
    bias: { stretch: 24.0, drapeCoeff: 0.76 },
    moldingFactor: 0.78,
    handlingNotes: [
      'Holds dramatic sculptural sleeves, ruffles, and couture silhouette peaks.',
      'Finish open seams with enclosed French seams or horsehair hem braid.'
    ],
    cloPhysics: {
      stretchWarp: 1.42,
      stretchWeft: 1.36,
      shearStiffness: 1.24,
      bendWarp: 1.35,
      bendWeft: 1.28,
      bucklingRatio: 0.82,
      bucklingStiffness: 0.74,
      internalDamping: 0.78,
      skinFriction: 0.24,
      airDragMult: 2.20,
      maxStretchLimit: 1.06,
      elasticRecovery: 0.58,
      grabFlexibility: 0.78
    },
    visual: {
      baseHex: '#D9DDE4',
      weaveHex: '#F2F5FA',
      roughness: 0.34,
      metalness: 0.08,
      sheen: 0.88,
      sheenRoughness: 0.26,
      bumpScale: 0.0016,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'silk-duchess-satin',
    shortName: 'Duchess Satin',
    name: 'Heavy Bridal Silk Duchess Satin',
    category: 'silk-sheer',
    composition: '100% Mulberry Silk 8-Harness Satin (195 g/m²)',
    weight: 'medium',
    stretch: 'none',
    gsm: 195,
    thicknessMm: 0.44,
    recommendedEaseCm: { waist: 2.5, hip: 4.0, bust: 4.0 },
    drapeDescription: 'Luminous high-body couture drape that forms deep architectural evening folds.',
    warp: { shrink: 1.0, stretch: 1.5, modulusN: 540, recovery: 68 },
    weft: { shrink: 1.0, stretch: 2.2, modulusN: 470, recovery: 65 },
    bias: { stretch: 20.0, drapeCoeff: 0.62 },
    moldingFactor: 0.92,
    handlingNotes: [
      'Ideal for structured corsets, ballgowns, and sculpted bias bodices.',
      'Press gently on reverse over silk organza; avoid pins in visible panels.'
    ],
    cloPhysics: {
      stretchWarp: 1.30,
      stretchWeft: 1.18,
      shearStiffness: 0.98,
      bendWarp: 1.15,
      bendWeft: 1.04,
      bucklingRatio: 0.56,
      bucklingStiffness: 0.52,
      internalDamping: 0.94,
      skinFriction: 0.22,
      airDragMult: 1.05,
      maxStretchLimit: 1.08,
      elasticRecovery: 0.67,
      grabFlexibility: 0.90
    },
    visual: {
      baseHex: '#EFE8DC',
      weaveHex: '#FFFDF8',
      roughness: 0.20,
      metalness: 0.12,
      sheen: 0.98,
      sheenRoughness: 0.18,
      bumpScale: 0.0015,
      pattern: 'satin'
    }
  }),
  makeFabricPreset({
    id: 'silk-velvet',
    shortName: 'Silk Velvet',
    name: 'Devore Silk-Rayon Couture Velvet',
    category: 'silk-sheer',
    composition: '82% Viscose Pile / 18% Silk Ground (245 g/m²)',
    weight: 'medium',
    stretch: 'mechanical',
    gsm: 245,
    thicknessMm: 1.25,
    recommendedEaseCm: { waist: 3.0, hip: 4.0, bust: 4.5 },
    drapeDescription: 'Plush fluid liquid weight with high pile friction that clings cleanly on contact.',
    warp: { shrink: 1.8, stretch: 2.5, modulusN: 360, recovery: 62 },
    weft: { shrink: 1.5, stretch: 5.5, modulusN: 290, recovery: 65 },
    bias: { stretch: 28.0, drapeCoeff: 0.34 },
    moldingFactor: 0.95,
    handlingNotes: [
      'Cut all pieces with consistent nap direction; baste seams before stitching.',
      'Steam lightly from reverse over velvet needle board.'
    ],
    cloPhysics: {
      stretchWarp: 0.88,
      stretchWeft: 0.74,
      shearStiffness: 0.42,
      bendWarp: 0.54,
      bendWeft: 0.46,
      bucklingRatio: 0.26,
      bucklingStiffness: 0.24,
      internalDamping: 1.18,
      skinFriction: 0.76,
      airDragMult: 0.92,
      maxStretchLimit: 1.14,
      elasticRecovery: 0.64,
      grabFlexibility: 1.18
    },
    visual: {
      baseHex: '#2B1E2A',
      weaveHex: '#593A57',
      roughness: 0.90,
      metalness: 0.02,
      sheen: 0.95,
      sheenRoughness: 0.34,
      bumpScale: 0.0068,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'sheer-hosiery',
    shortName: '40D Hosiery',
    name: '40-Denier Sheer Nylon Hosiery',
    category: 'silk-sheer',
    composition: '82% Polyamide Microfilament / 18% Elastane (42 g/m²)',
    weight: 'lightweight',
    stretch: 'high-stretch',
    gsm: 42,
    thicknessMm: 0.14,
    recommendedEaseCm: { waist: -6.0, hip: -5.5, bust: -4.5 },
    drapeDescription: 'Second-skin translucent micro-denier stretch hosiery with luminous sheen and responsive laddering.',
    warp: { shrink: 0.4, stretch: 48.0, modulusN: 72, recovery: 94 },
    weft: { shrink: 0.4, stretch: 62.0, modulusN: 58, recovery: 95 },
    bias: { stretch: 68.0, drapeCoeff: 0.24 },
    moldingFactor: 0.88,
    handlingNotes: [
      'Circular-knit micro-denier nylon widens inter-yarn pores under tension, increasing optical sheerness.',
      'Over-tension rupture propagates vertically along dropped knit wales with horizontal cross-yarn rungs.'
    ],
    cloPhysics: {
      stretchWarp: 0.52,
      stretchWeft: 0.32,
      shearStiffness: 0.28,
      bendWarp: 0.16,
      bendWeft: 0.14,
      bucklingRatio: 0.14,
      bucklingStiffness: 0.12,
      internalDamping: 0.78,
      skinFriction: 0.68,
      airDragMult: 0.76,
      maxStretchLimit: 1.55,
      elasticRecovery: 0.94,
      grabFlexibility: 1.65
    },
    visual: {
      baseHex: '#EFEAE4',
      weaveHex: '#FAF7F2',
      roughness: 0.70,
      metalness: 0.0,
      sheen: 0.48,
      sheenRoughness: 0.56,
      bumpScale: 0.0004,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'stretch-lace',
    shortName: 'Stretch Lace',
    name: 'Stretch Chantilly Lingerie Lace',
    category: 'silk-sheer',
    composition: '78% Polyamide / 22% Elastane Raschel Lace (92 g/m²)',
    weight: 'lightweight',
    stretch: 'high-stretch',
    gsm: 92,
    thicknessMm: 0.26,
    recommendedEaseCm: { waist: -4.0, hip: -4.0, bust: -3.5 },
    drapeDescription: 'Delicate openwork scalloped stretch lace with contoured elastic recovery for couture lingerie.',
    warp: { shrink: 0.5, stretch: 28.0, modulusN: 105, recovery: 91 },
    weft: { shrink: 0.5, stretch: 42.0, modulusN: 84, recovery: 92 },
    bias: { stretch: 48.0, drapeCoeff: 0.32 },
    moldingFactor: 0.78,
    handlingNotes: [
      'Stabilize cups and underbands with plush picot elastic and stretch zigzag overlock stitching.',
      'Openwork floral motif subtly reveals skin undertone across curved tension peaks.'
    ],
    cloPhysics: {
      stretchWarp: 0.44,
      stretchWeft: 0.36,
      shearStiffness: 0.32,
      bendWarp: 0.24,
      bendWeft: 0.22,
      bucklingRatio: 0.18,
      bucklingStiffness: 0.16,
      internalDamping: 0.84,
      skinFriction: 0.64,
      airDragMult: 0.98,
      maxStretchLimit: 1.38,
      elasticRecovery: 0.91,
      grabFlexibility: 1.54
    },
    visual: {
      baseHex: '#F2EBE6',
      weaveHex: '#FFFBF8',
      roughness: 0.48,
      metalness: 0.02,
      sheen: 0.68,
      sheenRoughness: 0.36,
      bumpScale: 0.0036,
      pattern: 'plain'
    }
  }),

  // --- COTTON & LINEN ---
  makeFabricPreset({
    id: 'cotton-voile',
    shortName: 'Cotton Voile',
    name: 'Swiss Mercerized Cotton Voile',
    category: 'cotton-linen',
    composition: '100% Long-Staple Cotton (72 g/m²)',
    weight: 'lightweight',
    stretch: 'none',
    gsm: 72,
    thicknessMm: 0.18,
    recommendedEaseCm: { waist: 3.5, hip: 5.0, bust: 5.5 },
    drapeDescription: 'Airy breathable drape with crisp fine gathers and delicate translucent movement.',
    warp: { shrink: 2.5, stretch: 1.5, modulusN: 340, recovery: 52 },
    weft: { shrink: 2.0, stretch: 2.5, modulusN: 300, recovery: 54 },
    bias: { stretch: 22.0, drapeCoeff: 0.36 },
    moldingFactor: 0.82,
    handlingNotes: [
      'Ideal for summer shirts, gathered tiers, and fine lining panels.',
      'Finish edges with narrow rolled hems or bias binding.'
    ],
    cloPhysics: {
      stretchWarp: 0.96,
      stretchWeft: 0.88,
      shearStiffness: 0.48,
      bendWarp: 0.38,
      bendWeft: 0.34,
      bucklingRatio: 0.30,
      bucklingStiffness: 0.26,
      internalDamping: 0.82,
      skinFriction: 0.38,
      airDragMult: 1.95,
      maxStretchLimit: 1.09,
      elasticRecovery: 0.53,
      grabFlexibility: 1.24
    },
    visual: {
      baseHex: '#F3EFE6',
      weaveHex: '#DDD6C7',
      roughness: 0.80,
      metalness: 0.0,
      sheen: 0.18,
      sheenRoughness: 0.78,
      bumpScale: 0.0024,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'cotton-poplin',
    shortName: 'Cotton Poplin',
    name: 'Crisp Italian Shirting Poplin',
    category: 'cotton-linen',
    composition: '100% 2-Ply Egyptian Cotton (128 g/m²)',
    weight: 'lightweight',
    stretch: 'none',
    gsm: 128,
    thicknessMm: 0.28,
    recommendedEaseCm: { waist: 3.5, hip: 4.5, bust: 5.5 },
    drapeDescription: 'Clean papery crispness that holds sharp collars, pleats, and structured cuffs.',
    warp: { shrink: 2.2, stretch: 1.2, modulusN: 580, recovery: 58 },
    weft: { shrink: 1.8, stretch: 2.0, modulusN: 520, recovery: 60 },
    bias: { stretch: 16.0, drapeCoeff: 0.68 },
    moldingFactor: 0.88,
    handlingNotes: [
      'Classic tailored shirting weight; press folded collar stands and cuffs crisp.',
      'Use 75/11 sharp needle with 2.2mm stitch length for flat-felled seams.'
    ],
    cloPhysics: {
      stretchWarp: 1.48,
      stretchWeft: 1.38,
      shearStiffness: 1.22,
      bendWarp: 1.18,
      bendWeft: 1.08,
      bucklingRatio: 0.70,
      bucklingStiffness: 0.56,
      internalDamping: 0.98,
      skinFriction: 0.42,
      airDragMult: 1.35,
      maxStretchLimit: 1.06,
      elasticRecovery: 0.59,
      grabFlexibility: 0.86
    },
    visual: {
      baseHex: '#DCE5EE',
      weaveHex: '#C2D1E0',
      roughness: 0.68,
      metalness: 0.0,
      sheen: 0.26,
      sheenRoughness: 0.66,
      bumpScale: 0.0026,
      pattern: 'plain'
    }
  }),

  // --- KNITS & JERSEY ---
  makeFabricPreset({
    id: 'cotton-jersey',
    shortName: 'Cotton Jersey',
    name: 'Combed Single Cotton Jersey',
    category: 'knit-jersey',
    composition: '95% Combed Cotton / 5% Elastane (185 g/m²)',
    weight: 'lightweight',
    stretch: 'high-stretch',
    gsm: 185,
    thicknessMm: 0.58,
    recommendedEaseCm: { waist: 0.5, hip: 1.0, bust: 1.5 },
    drapeDescription: 'Soft fluid everyday knit with lively crosswise stretch and gentle body-skimming recovery.',
    warp: { shrink: 3.5, stretch: 22.0, modulusN: 210, recovery: 88 },
    weft: { shrink: 2.5, stretch: 52.0, modulusN: 150, recovery: 90 },
    bias: { stretch: 60.0, drapeCoeff: 0.30 },
    moldingFactor: 1.12,
    handlingNotes: [
      'Finish neckline and cuffs with 82-88% ratio rib binding so openings sit flush.',
      'Stitch with 4-thread overlock stretch seams to prevent seam popping.'
    ],
    cloPhysics: {
      stretchWarp: 0.44,
      stretchWeft: 0.26,
      shearStiffness: 0.34,
      bendWarp: 0.34,
      bendWeft: 0.28,
      bucklingRatio: 0.22,
      bucklingStiffness: 0.24,
      internalDamping: 0.88,
      skinFriction: 0.54,
      airDragMult: 1.18,
      maxStretchLimit: 1.42,
      elasticRecovery: 0.89,
      grabFlexibility: 1.58
    },
    visual: {
      baseHex: '#46525C',
      weaveHex: '#5E6C78',
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.24,
      sheenRoughness: 0.74,
      bumpScale: 0.0044,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'french-terry',
    shortName: 'French Terry',
    name: 'Loopback Cotton French Terry',
    category: 'knit-jersey',
    composition: '96% Ring-Spun Cotton / 4% Spandex (305 g/m²)',
    weight: 'medium',
    stretch: 'low-stretch',
    gsm: 305,
    thicknessMm: 1.35,
    recommendedEaseCm: { waist: 2.5, hip: 3.5, bust: 5.0 },
    drapeDescription: 'Substantial athletic sweatshirt drape with soft rounded folds and cozy loft.',
    warp: { shrink: 3.5, stretch: 14.0, modulusN: 290, recovery: 84 },
    weft: { shrink: 2.5, stretch: 34.0, modulusN: 220, recovery: 86 },
    bias: { stretch: 42.0, drapeCoeff: 0.52 },
    moldingFactor: 1.05,
    handlingNotes: [
      'Pair with 2x2 rib cuffs at wrists, collar, and ankle hems for secure hold.',
      'Use overlock-stretch seams with moderate seam strength (85%).'
    ],
    cloPhysics: {
      stretchWarp: 0.62,
      stretchWeft: 0.42,
      shearStiffness: 0.58,
      bendWarp: 0.82,
      bendWeft: 0.72,
      bucklingRatio: 0.42,
      bucklingStiffness: 0.44,
      internalDamping: 1.12,
      skinFriction: 0.62,
      airDragMult: 0.76,
      maxStretchLimit: 1.30,
      elasticRecovery: 0.85,
      grabFlexibility: 1.22
    },
    visual: {
      baseHex: '#B9B5AE',
      weaveHex: '#9C978E',
      roughness: 0.90,
      metalness: 0.0,
      sheen: 0.16,
      sheenRoughness: 0.84,
      bumpScale: 0.0062,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'heavy-fleece',
    shortName: 'Heavy Fleece',
    name: 'Brushed Heavyweight Cotton Fleece',
    category: 'knit-jersey',
    composition: '85% Cotton / 15% Polyester Brushed Fleece (410 g/m²)',
    weight: 'heavy',
    stretch: 'low-stretch',
    gsm: 410,
    thicknessMm: 2.15,
    recommendedEaseCm: { waist: 4.0, hip: 5.5, bust: 7.5 },
    drapeDescription: 'Boxy heavyweight streetwear volume with cushioned sculptural creases.',
    warp: { shrink: 3.0, stretch: 10.0, modulusN: 360, recovery: 82 },
    weft: { shrink: 2.5, stretch: 26.0, modulusN: 280, recovery: 84 },
    bias: { stretch: 34.0, drapeCoeff: 0.68 },
    moldingFactor: 1.02,
    handlingNotes: [
      'Ideal for structured hoodies, oversized sweatshirts, and tapered joggers.',
      'Apply waist-hip and ankle elastic cuffs so heavy fleece anchors cleanly.'
    ],
    cloPhysics: {
      stretchWarp: 0.76,
      stretchWeft: 0.56,
      shearStiffness: 0.76,
      bendWarp: 1.24,
      bendWeft: 1.10,
      bucklingRatio: 0.56,
      bucklingStiffness: 0.58,
      internalDamping: 1.28,
      skinFriction: 0.72,
      airDragMult: 0.60,
      maxStretchLimit: 1.24,
      elasticRecovery: 0.83,
      grabFlexibility: 0.96
    },
    visual: {
      baseHex: '#2E343B',
      weaveHex: '#47505A',
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.14,
      sheenRoughness: 0.88,
      bumpScale: 0.0078,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'merino-fine-knit',
    shortName: 'Merino Knit',
    name: 'Extra-Fine Merino Jersey Knit',
    category: 'knit-jersey',
    composition: '100% 17.5-Micron Australian Merino Wool (215 g/m²)',
    weight: 'medium',
    stretch: 'high-stretch',
    gsm: 215,
    thicknessMm: 0.78,
    recommendedEaseCm: { waist: 1.0, hip: 2.0, bust: 2.5 },
    drapeDescription: 'Supple elastic drape with natural wool crimp memory and refined matte sheen.',
    warp: { shrink: 2.5, stretch: 24.0, modulusN: 230, recovery: 92 },
    weft: { shrink: 2.0, stretch: 48.0, modulusN: 175, recovery: 93 },
    bias: { stretch: 56.0, drapeCoeff: 0.34 },
    moldingFactor: 1.25,
    handlingNotes: [
      'Natural elasticity molds smoothly around shoulders, bust, and waist.',
      'Steam lightly without stretching seams; reinforce shoulder seams with stay tape.'
    ],
    cloPhysics: {
      stretchWarp: 0.48,
      stretchWeft: 0.30,
      shearStiffness: 0.38,
      bendWarp: 0.46,
      bendWeft: 0.38,
      bucklingRatio: 0.28,
      bucklingStiffness: 0.30,
      internalDamping: 0.96,
      skinFriction: 0.52,
      airDragMult: 1.04,
      maxStretchLimit: 1.38,
      elasticRecovery: 0.93,
      grabFlexibility: 1.46
    },
    visual: {
      baseHex: '#5A4A3E',
      weaveHex: '#756254',
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.34,
      sheenRoughness: 0.72,
      bumpScale: 0.0052,
      pattern: 'knit'
    }
  }),

  // --- RIBBING & ELASTIC ---
  makeFabricPreset({
    id: 'rib-knit-2x2',
    shortName: '2x2 Rib Knit',
    name: '2x2 Heavy Cotton-Spandex Ribbing',
    category: 'rib-elastic',
    composition: '94% Cotton / 6% Elastane 2x2 Rib (330 g/m²)',
    weight: 'medium',
    stretch: 'high-stretch',
    gsm: 330,
    thicknessMm: 1.55,
    recommendedEaseCm: { waist: -2.0, hip: -1.0, bust: -1.5 },
    drapeDescription: 'High-recovery sculpted ribbing designed to hug necklines, wrists, waistbands, and ankles.',
    warp: { shrink: 2.5, stretch: 20.0, modulusN: 280, recovery: 94 },
    weft: { shrink: 2.0, stretch: 85.0, modulusN: 165, recovery: 96 },
    bias: { stretch: 70.0, drapeCoeff: 0.46 },
    moldingFactor: 1.18,
    handlingNotes: [
      'Engineered for contact-point grip on collars, cuffs, waistbands, and ankle bands.',
      'Apply 78-86% contraction ratio for firm body-hugging hold without pinning.'
    ],
    cloPhysics: {
      stretchWarp: 0.68,
      stretchWeft: 0.22,
      shearStiffness: 0.54,
      bendWarp: 0.88,
      bendWeft: 0.52,
      bucklingRatio: 0.38,
      bucklingStiffness: 0.46,
      internalDamping: 1.08,
      skinFriction: 0.78,
      airDragMult: 0.74,
      maxStretchLimit: 1.56,
      elasticRecovery: 0.96,
      grabFlexibility: 1.52
    },
    visual: {
      baseHex: '#33363A',
      weaveHex: '#50555B',
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.22,
      sheenRoughness: 0.78,
      bumpScale: 0.0080,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'power-lycra',
    shortName: 'Power Lycra',
    name: '4-Way Compression Power Lycra / Spandex',
    category: 'rib-elastic',
    composition: '78% Polyamide / 22% Elastane Tricot (225 g/m²)',
    weight: 'medium',
    stretch: 'high-stretch',
    gsm: 225,
    thicknessMm: 0.62,
    recommendedEaseCm: { waist: -4.0, hip: -4.5, bust: -3.5 },
    drapeDescription: 'Second-skin 4-way athletic compression with immediate 98% snap-back elasticity.',
    warp: { shrink: 1.0, stretch: 48.0, modulusN: 185, recovery: 98 },
    weft: { shrink: 1.0, stretch: 92.0, modulusN: 160, recovery: 98 },
    bias: { stretch: 98.0, drapeCoeff: 0.24 },
    moldingFactor: 1.08,
    handlingNotes: [
      'Supports negative ease drafting and high-stretch athletic flatlock / overlock seams.',
      'High recovery grips curves organically without rigid shells.'
    ],
    cloPhysics: {
      stretchWarp: 0.24,
      stretchWeft: 0.20,
      shearStiffness: 0.26,
      bendWarp: 0.32,
      bendWeft: 0.30,
      bucklingRatio: 0.16,
      bucklingStiffness: 0.20,
      internalDamping: 0.86,
      skinFriction: 0.66,
      airDragMult: 0.88,
      maxStretchLimit: 1.65,
      elasticRecovery: 0.98,
      grabFlexibility: 1.72
    },
    visual: {
      baseHex: '#1D222B',
      weaveHex: '#333C4D',
      roughness: 0.38,
      metalness: 0.06,
      sheen: 0.64,
      sheenRoughness: 0.36,
      bumpScale: 0.0020,
      pattern: 'knit'
    }
  }),

  // --- WOOL & TAILORING ---
  makeFabricPreset({
    id: 'cashmere-double-face',
    shortName: 'Cashmere Melton',
    name: 'Double-Face Pure Cashmere Coating',
    category: 'wool-tailoring',
    composition: '100% Mongolian Cashmere Double-Face (420 g/m²)',
    weight: 'heavy',
    stretch: 'none',
    gsm: 420,
    thicknessMm: 2.10,
    recommendedEaseCm: { waist: 5.5, hip: 6.5, bust: 8.0 },
    drapeDescription: 'Sumptuous cushioned architectural drape with deep rounded sculptural folds.',
    warp: { shrink: 1.8, stretch: 2.5, modulusN: 540, recovery: 88 },
    weft: { shrink: 1.5, stretch: 3.5, modulusN: 490, recovery: 88 },
    bias: { stretch: 16.0, drapeCoeff: 0.72 },
    moldingFactor: 1.48,
    handlingNotes: [
      'Separable double-face layers allow hand-felled invisible couture seam finishes.',
      'Heavy drape holds coat lapels and cape silhouettes cleanly.'
    ],
    cloPhysics: {
      stretchWarp: 1.32,
      stretchWeft: 1.22,
      shearStiffness: 1.28,
      bendWarp: 1.72,
      bendWeft: 1.62,
      bucklingRatio: 0.66,
      bucklingStiffness: 0.68,
      internalDamping: 1.32,
      skinFriction: 0.64,
      airDragMult: 0.58,
      maxStretchLimit: 1.09,
      elasticRecovery: 0.88,
      grabFlexibility: 0.70
    },
    visual: {
      baseHex: '#A78B6F',
      weaveHex: '#8C7156',
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.40,
      sheenRoughness: 0.74,
      bumpScale: 0.0068,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'herringbone-tweed',
    shortName: 'Wool Tweed',
    name: 'Scottish Herringbone Worsted Tweed',
    category: 'wool-tailoring',
    composition: '100% Cheviot Wool Twill (445 g/m²)',
    weight: 'heavy',
    stretch: 'none',
    gsm: 445,
    thicknessMm: 1.85,
    recommendedEaseCm: { waist: 4.5, hip: 5.5, bust: 7.0 },
    drapeDescription: 'Crisp heritage tailoring structure with high grain friction and sharp pressed creases.',
    warp: { shrink: 2.2, stretch: 1.8, modulusN: 680, recovery: 82 },
    weft: { shrink: 1.8, stretch: 2.8, modulusN: 620, recovery: 82 },
    bias: { stretch: 14.0, drapeCoeff: 0.78 },
    moldingFactor: 1.42,
    handlingNotes: [
      'Shapes smoothly over shoulder heads and tailored trouser creases with steam.',
      'High surface friction keeps jackets seated firmly on the shoulders.'
    ],
    cloPhysics: {
      stretchWarp: 1.68,
      stretchWeft: 1.54,
      shearStiffness: 1.62,
      bendWarp: 1.98,
      bendWeft: 1.84,
      bucklingRatio: 0.74,
      bucklingStiffness: 0.72,
      internalDamping: 1.34,
      skinFriction: 0.74,
      airDragMult: 0.54,
      maxStretchLimit: 1.07,
      elasticRecovery: 0.82,
      grabFlexibility: 0.62
    },
    visual: {
      baseHex: '#59524A',
      weaveHex: '#837A6E',
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.24,
      sheenRoughness: 0.86,
      bumpScale: 0.0088,
      pattern: 'twill'
    }
  }),

  // --- DENIM & CANVAS ---
  makeFabricPreset({
    id: 'stretch-denim',
    shortName: 'Stretch Denim',
    name: 'Comfort-Stretch Indigo Denim 11oz',
    category: 'denim-canvas',
    composition: '98% Cotton / 2% Elastane 3x1 Twill (370 g/m²)',
    weight: 'heavy',
    stretch: 'low-stretch',
    gsm: 370,
    thicknessMm: 0.96,
    recommendedEaseCm: { waist: 1.0, hip: 1.5, bust: 2.5 },
    drapeDescription: 'Structured denim silhouette with crosswise give and clean knee/hip recovery.',
    warp: { shrink: 3.0, stretch: 2.0, modulusN: 760, recovery: 78 },
    weft: { shrink: 2.2, stretch: 18.0, modulusN: 420, recovery: 86 },
    bias: { stretch: 22.0, drapeCoeff: 0.76 },
    moldingFactor: 0.75,
    handlingNotes: [
      'Ideal for fitted denim trousers, structured corsets, and paneled jackets.',
      'Pair with flat-felled seam type (95% strength) for crisp jean ridges.'
    ],
    cloPhysics: {
      stretchWarp: 1.95,
      stretchWeft: 0.92,
      shearStiffness: 1.65,
      bendWarp: 1.95,
      bendWeft: 1.62,
      bucklingRatio: 0.74,
      bucklingStiffness: 0.72,
      internalDamping: 1.28,
      skinFriction: 0.66,
      airDragMult: 0.58,
      maxStretchLimit: 1.14,
      elasticRecovery: 0.86,
      grabFlexibility: 0.68
    },
    visual: {
      baseHex: '#3F6396',
      weaveHex: '#9BBCE3',
      roughness: 0.87,
      metalness: 0.0,
      sheen: 0.16,
      sheenRoughness: 0.82,
      bumpScale: 0.0095,
      pattern: 'denim'
    }
  }),
  makeFabricPreset({
    id: 'heavy-canvas',
    shortName: 'Duck Canvas',
    name: 'Waxed Workwear Duck Canvas 14.5oz',
    category: 'denim-canvas',
    composition: '100% 2-Ply Ring-Spun Cotton Duck (495 g/m²)',
    weight: 'heavy',
    stretch: 'none',
    gsm: 495,
    thicknessMm: 1.38,
    recommendedEaseCm: { waist: 4.0, hip: 5.0, bust: 6.5 },
    drapeDescription: 'Rigid architectural canvas that holds boxy utilitarian forms and sharp creases.',
    warp: { shrink: 4.0, stretch: 0.8, modulusN: 1050, recovery: 48 },
    weft: { shrink: 3.0, stretch: 1.2, modulusN: 960, recovery: 50 },
    bias: { stretch: 9.0, drapeCoeff: 0.92 },
    moldingFactor: 0.58,
    handlingNotes: [
      'Use flat-felled or piped seams with heavy thread and 100% seam strength.',
      'Crisp folded hems retain exact fold angles.'
    ],
    cloPhysics: {
      stretchWarp: 2.45,
      stretchWeft: 2.25,
      shearStiffness: 2.38,
      bendWarp: 2.65,
      bendWeft: 2.42,
      bucklingRatio: 0.88,
      bucklingStiffness: 0.84,
      internalDamping: 1.38,
      skinFriction: 0.76,
      airDragMult: 0.48,
      maxStretchLimit: 1.04,
      elasticRecovery: 0.49,
      grabFlexibility: 0.46
    },
    visual: {
      baseHex: '#8E7858',
      weaveHex: '#A99372',
      roughness: 0.90,
      metalness: 0.0,
      sheen: 0.16,
      sheenRoughness: 0.86,
      bumpScale: 0.0092,
      pattern: 'plain'
    }
  }),

  // --- TECHNICAL & LEATHER ---
  makeFabricPreset({
    id: 'scuba-neoprene',
    shortName: 'Scuba Neoprene',
    name: 'Couture Bonded Scuba Neoprene',
    category: 'technical-leather',
    composition: '92% Polyester / 8% Spandex Spacer Knit (345 g/m²)',
    weight: 'medium',
    stretch: 'low-stretch',
    gsm: 345,
    thicknessMm: 2.20,
    recommendedEaseCm: { waist: 1.5, hip: 2.5, bust: 3.0 },
    drapeDescription: 'Springy futuristic foam-like body that sculpts smooth wide bell waves without sharp creases.',
    warp: { shrink: 0.5, stretch: 18.0, modulusN: 340, recovery: 96 },
    weft: { shrink: 0.5, stretch: 30.0, modulusN: 290, recovery: 96 },
    bias: { stretch: 35.0, drapeCoeff: 0.78 },
    moldingFactor: 0.95,
    handlingNotes: [
      'Clean raw-edge laser cuts possible; bounces back smoothly with minimal creasing.',
      'High bending stiffness + high elasticity creates sculptural avant-garde flares.'
    ],
    cloPhysics: {
      stretchWarp: 0.78,
      stretchWeft: 0.58,
      shearStiffness: 0.92,
      bendWarp: 2.05,
      bendWeft: 1.92,
      bucklingRatio: 0.90,
      bucklingStiffness: 0.88,
      internalDamping: 1.15,
      skinFriction: 0.68,
      airDragMult: 0.70,
      maxStretchLimit: 1.28,
      elasticRecovery: 0.96,
      grabFlexibility: 0.76
    },
    visual: {
      baseHex: '#20242A',
      weaveHex: '#363C47',
      roughness: 0.56,
      metalness: 0.05,
      sheen: 0.42,
      sheenRoughness: 0.46,
      bumpScale: 0.0022,
      pattern: 'knit'
    }
  }),
  makeFabricPreset({
    id: 'lambskin-leather',
    shortName: 'Lambskin Leather',
    name: 'Supple Full-Grain Nappa Lambskin',
    category: 'technical-leather',
    composition: '100% Chrome-Tanned Lambskin Hide 0.8mm (520 g/m²)',
    weight: 'heavy',
    stretch: 'mechanical',
    gsm: 520,
    thicknessMm: 0.85,
    recommendedEaseCm: { waist: 2.0, hip: 3.0, bust: 4.0 },
    drapeDescription: 'Weighted supple leather hand with rich specular luster, high grip, and bold structured creases.',
    warp: { shrink: 0.5, stretch: 3.0, modulusN: 720, recovery: 74 },
    weft: { shrink: 0.5, stretch: 6.0, modulusN: 610, recovery: 72 },
    bias: { stretch: 11.0, drapeCoeff: 0.84 },
    moldingFactor: 0.72,
    handlingNotes: [
      'Use turned or topstitched flat seams with walking foot; never pin inside seamline.',
      'High natural skin friction holds tailored leather jackets and skirts securely.'
    ],
    cloPhysics: {
      stretchWarp: 1.85,
      stretchWeft: 1.55,
      shearStiffness: 1.95,
      bendWarp: 2.15,
      bendWeft: 1.95,
      bucklingRatio: 0.78,
      bucklingStiffness: 0.76,
      internalDamping: 1.44,
      skinFriction: 0.86,
      airDragMult: 0.46,
      maxStretchLimit: 1.08,
      elasticRecovery: 0.73,
      grabFlexibility: 0.54
    },
    visual: {
      baseHex: '#261E1B',
      weaveHex: '#433530',
      roughness: 0.34,
      metalness: 0.08,
      sheen: 0.52,
      sheenRoughness: 0.32,
      bumpScale: 0.0038,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'ripstop-nylon',
    shortName: 'Ripstop Nylon',
    name: 'Technical Matte Ripstop Nylon',
    category: 'technical-leather',
    composition: '100% High-Tenacity Polyamide 40D Ripstop (68 g/m²)',
    weight: 'lightweight',
    stretch: 'none',
    gsm: 68,
    thicknessMm: 0.14,
    recommendedEaseCm: { waist: 4.0, hip: 6.0, bust: 7.0 },
    drapeDescription: 'Ultralight papery technical shell with crisp micro-grid crinkles and high wind lift.',
    warp: { shrink: 0.5, stretch: 1.2, modulusN: 640, recovery: 76 },
    weft: { shrink: 0.5, stretch: 1.5, modulusN: 620, recovery: 76 },
    bias: { stretch: 10.0, drapeCoeff: 0.64 },
    moldingFactor: 0.65,
    handlingNotes: [
      'Ideal for puffer shells (with internal pressure), windbreakers, and technical outerwear.',
      'Pair with elasticated wrists and waist drawcord finishes to lock volume.'
    ],
    cloPhysics: {
      stretchWarp: 1.65,
      stretchWeft: 1.60,
      shearStiffness: 1.42,
      bendWarp: 0.92,
      bendWeft: 0.90,
      bucklingRatio: 0.68,
      bucklingStiffness: 0.40,
      internalDamping: 0.76,
      skinFriction: 0.26,
      airDragMult: 2.35,
      maxStretchLimit: 1.05,
      elasticRecovery: 0.76,
      grabFlexibility: 0.92
    },
    visual: {
      baseHex: '#3A4644',
      weaveHex: '#52625F',
      roughness: 0.44,
      metalness: 0.08,
      sheen: 0.50,
      sheenRoughness: 0.40,
      bumpScale: 0.0022,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'stretch-poplin',
    shortName: 'Stretch Poplin',
    name: 'Crisp Cotton-Elastane Stretch Poplin',
    category: 'cotton-linen',
    composition: '96% Combed Cotton / 4% Elastane (148 g/m²)',
    weight: 'lightweight',
    stretch: 'low-stretch',
    gsm: 148,
    thicknessMm: 0.32,
    recommendedEaseCm: { waist: 1.5, hip: 2.5, bust: 3.0 },
    drapeDescription: 'Tailored shirt crispness with comfortable crosswise elastic hold for fitted dresses & shirts.',
    warp: { shrink: 2.2, stretch: 2.0, modulusN: 520, recovery: 74 },
    weft: { shrink: 1.8, stretch: 16.0, modulusN: 310, recovery: 88 },
    bias: { stretch: 24.0, drapeCoeff: 0.58 },
    moldingFactor: 0.94,
    handlingNotes: [
      'Excellent for fitted shirt-dresses and tailored bodices requiring movement.',
      'Maintain crisp turned seams and folded hems.'
    ],
    cloPhysics: {
      stretchWarp: 1.32,
      stretchWeft: 0.74,
      shearStiffness: 0.96,
      bendWarp: 1.02,
      bendWeft: 0.88,
      bucklingRatio: 0.58,
      bucklingStiffness: 0.50,
      internalDamping: 0.96,
      skinFriction: 0.44,
      airDragMult: 1.24,
      maxStretchLimit: 1.18,
      elasticRecovery: 0.84,
      grabFlexibility: 1.02
    },
    visual: {
      baseHex: '#F0EDE7',
      weaveHex: '#D8D2C8',
      roughness: 0.64,
      metalness: 0.0,
      sheen: 0.28,
      sheenRoughness: 0.62,
      bumpScale: 0.0024,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'wool-gabardine',
    shortName: 'Wool Gabardine',
    name: 'Fine Worsted Wool Tailoring Gabardine',
    category: 'wool-tailoring',
    composition: '100% Super 120s Worsted Wool Steep Twill (265 g/m²)',
    weight: 'medium',
    stretch: 'mechanical',
    gsm: 265,
    thicknessMm: 0.56,
    recommendedEaseCm: { waist: 3.0, hip: 4.5, bust: 5.0 },
    drapeDescription: 'Fluid precision tailoring twill with crisp trouser crease retention and sleek matte sheen.',
    warp: { shrink: 1.8, stretch: 2.0, modulusN: 560, recovery: 90 },
    weft: { shrink: 1.5, stretch: 4.0, modulusN: 490, recovery: 90 },
    bias: { stretch: 18.0, drapeCoeff: 0.54 },
    moldingFactor: 1.38,
    handlingNotes: [
      'Signature Savile Row trouser & blazer cloth; holds pressed fold lines cleanly.',
      'Natural wool elasticity recovers immediately from seated wear.'
    ],
    cloPhysics: {
      stretchWarp: 1.24,
      stretchWeft: 1.08,
      shearStiffness: 1.04,
      bendWarp: 1.12,
      bendWeft: 1.02,
      bucklingRatio: 0.56,
      bucklingStiffness: 0.56,
      internalDamping: 1.06,
      skinFriction: 0.44,
      airDragMult: 0.94,
      maxStretchLimit: 1.10,
      elasticRecovery: 0.90,
      grabFlexibility: 0.92
    },
    visual: {
      baseHex: '#252B36',
      weaveHex: '#3B4454',
      roughness: 0.72,
      metalness: 0.0,
      sheen: 0.46,
      sheenRoughness: 0.58,
      bumpScale: 0.0036,
      pattern: 'twill'
    }
  }),
  makeFabricPreset({
    id: 'power-mesh-elastic',
    shortName: 'Power Mesh',
    name: 'Sculpting Elasticated Power Net Mesh',
    category: 'rib-elastic',
    composition: '84% Nylon / 16% Elastane Warp Knit Mesh (145 g/m²)',
    weight: 'lightweight',
    stretch: 'high-stretch',
    gsm: 145,
    thicknessMm: 0.36,
    recommendedEaseCm: { waist: -3.0, hip: -3.5, bust: -2.5 },
    drapeDescription: 'Breathable high-snap sculpting mesh that locks contours cleanly on waist, sleeves, and corsetry.',
    warp: { shrink: 0.8, stretch: 46.0, modulusN: 205, recovery: 97 },
    weft: { shrink: 0.8, stretch: 78.0, modulusN: 185, recovery: 97 },
    bias: { stretch: 85.0, drapeCoeff: 0.28 },
    moldingFactor: 1.04,
    handlingNotes: [
      'Used for contour linings, sleek fitted sleeves, and breathable stretch waistbands.',
      'Stitch with overlock-stretch or elastic-gather seams.'
    ],
    cloPhysics: {
      stretchWarp: 0.30,
      stretchWeft: 0.25,
      shearStiffness: 0.32,
      bendWarp: 0.36,
      bendWeft: 0.34,
      bucklingRatio: 0.20,
      bucklingStiffness: 0.22,
      internalDamping: 0.82,
      skinFriction: 0.58,
      airDragMult: 1.38,
      maxStretchLimit: 1.54,
      elasticRecovery: 0.97,
      grabFlexibility: 1.64
    },
    visual: {
      baseHex: '#2C282B',
      weaveHex: '#484046',
      roughness: 0.62,
      metalness: 0.02,
      sheen: 0.48,
      sheenRoughness: 0.52,
      bumpScale: 0.0032,
      pattern: 'knit'
    }
  }),

  // --- ALGERIAN & HAUTE COUTURE HERITAGE TEXTILES ---
  makeFabricPreset({
    id: 'fetla-medjboud-velvet',
    shortName: 'Fetla Velvet',
    name: 'Algerian Fetla / Medjboud Gold Velvet',
    category: 'heritage-couture',
    composition: '72% Silk-Pile Qatifa Velvet / 28% 24k Gold Fetla Metallic Thread (415 g/m²)',
    weight: 'heavy',
    stretch: 'none',
    gsm: 415,
    thicknessMm: 1.48,
    recommendedEaseCm: { waist: 3.0, hip: 4.5, bust: 5.0 },
    drapeDescription: 'Opulent royal velvet heavily couched with raised 24k gold Fetla & Medjboud arabesque scrollwork; holds majestic Karakou and Caftan silhouettes.',
    warp: { shrink: 0.8, stretch: 1.2, modulusN: 720, recovery: 86 },
    weft: { shrink: 0.8, stretch: 1.6, modulusN: 680, recovery: 86 },
    bias: { stretch: 12.0, drapeCoeff: 0.78 },
    moldingFactor: 1.12,
    handlingNotes: [
      'Traditional Algiers Fetla and Constantine Medjboud couched gold-thread embroidery over plush Qatifa velvet.',
      'Structured drape supports sculpted mandarin collars, Sfifa gold braiding, and tailored Karakou bodices.'
    ],
    cloPhysics: {
      stretchWarp: 1.78,
      stretchWeft: 1.66,
      shearStiffness: 1.74,
      bendWarp: 1.92,
      bendWeft: 1.80,
      bucklingRatio: 0.72,
      bucklingStiffness: 0.74,
      internalDamping: 1.36,
      skinFriction: 0.76,
      airDragMult: 0.56,
      maxStretchLimit: 1.06,
      elasticRecovery: 0.86,
      grabFlexibility: 0.62
    },
    visual: {
      baseHex: '#0F3D2E',
      weaveHex: '#D8B154',
      roughness: 0.74,
      metalness: 0.35,
      sheen: 1.0,
      sheenRoughness: 0.24,
      bumpScale: 0.0115,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'velvet-qatifa',
    shortName: 'Qatifa Velvet',
    name: 'Royal Algerian Qatifa Silk Velvet',
    category: 'heritage-couture',
    composition: '82% Mulberry Silk Pile / 18% Silk Satin Backing (340 g/m²)',
    weight: 'heavy',
    stretch: 'none',
    gsm: 340,
    thicknessMm: 1.18,
    recommendedEaseCm: { waist: 3.5, hip: 5.0, bust: 5.5 },
    drapeDescription: 'Deep jewel-toned cut-pile velvet with sumptuous directional light sheen and poised regal drape.',
    warp: { shrink: 1.0, stretch: 1.8, modulusN: 540, recovery: 88 },
    weft: { shrink: 1.0, stretch: 2.6, modulusN: 490, recovery: 88 },
    bias: { stretch: 18.0, drapeCoeff: 0.62 },
    moldingFactor: 1.24,
    handlingNotes: [
      'Cut all pattern pieces on uniform nap direction for rich depth of color under runway spotlights.',
      'Signature textile for Algerian Karakou jackets and ceremonial Caftan El Kadi robes.'
    ],
    cloPhysics: {
      stretchWarp: 1.42,
      stretchWeft: 1.28,
      shearStiffness: 1.24,
      bendWarp: 1.38,
      bendWeft: 1.28,
      bucklingRatio: 0.62,
      bucklingStiffness: 0.64,
      internalDamping: 1.28,
      skinFriction: 0.74,
      airDragMult: 0.68,
      maxStretchLimit: 1.09,
      elasticRecovery: 0.88,
      grabFlexibility: 0.78
    },
    visual: {
      baseHex: '#5A1328',
      weaveHex: '#8E2945',
      roughness: 0.76,
      metalness: 0.02,
      sheen: 1.0,
      sheenRoughness: 0.22,
      bumpScale: 0.0076,
      pattern: 'plain'
    }
  }),
  makeFabricPreset({
    id: 'brocade-silk-damask',
    shortName: 'Silk Brocade',
    name: 'Algerian Royal Gold Silk Brocade',
    category: 'heritage-couture',
    composition: '85% Mulberry Silk / 15% Metallic Gold Lurex Jacquard (225 g/m²)',
    weight: 'medium',
    stretch: 'none',
    gsm: 225,
    thicknessMm: 0.58,
    recommendedEaseCm: { waist: 3.0, hip: 5.0, bust: 4.5 },
    drapeDescription: 'Crisp ceremonial silk damask jacquard woven with luminous golden botanical medallions and structured volume.',
    warp: { shrink: 1.2, stretch: 1.6, modulusN: 610, recovery: 84 },
    weft: { shrink: 1.2, stretch: 2.0, modulusN: 580, recovery: 84 },
    bias: { stretch: 16.0, drapeCoeff: 0.68 },
    moldingFactor: 1.05,
    handlingNotes: [
      'Woven jacquard gold motif catches specular highlights across flared Caftan skirts and Karakou cuffs.',
      'Finish seams with French or bound couture seam allowance to prevent metallic weft fray.'
    ],
    cloPhysics: {
      stretchWarp: 1.56,
      stretchWeft: 1.48,
      shearStiffness: 1.46,
      bendWarp: 1.52,
      bendWeft: 1.42,
      bucklingRatio: 0.68,
      bucklingStiffness: 0.62,
      internalDamping: 1.14,
      skinFriction: 0.42,
      airDragMult: 0.86,
      maxStretchLimit: 1.07,
      elasticRecovery: 0.84,
      grabFlexibility: 0.76
    },
    visual: {
      baseHex: '#18354A',
      weaveHex: '#DFBE70',
      roughness: 0.42,
      metalness: 0.26,
      sheen: 0.82,
      sheenRoughness: 0.28,
      bumpScale: 0.0068,
      pattern: 'satin'
    }
  }),
  makeFabricPreset({
    id: 'kheyt-silk-satin',
    shortName: 'Chelka Satin',
    name: 'Algerian Chelka Liquid Silk Satin',
    category: 'heritage-couture',
    composition: '100% 30-Momme Pure Mulberry Silk Satin (138 g/m²)',
    weight: 'lightweight',
    stretch: 'mechanical',
    gsm: 138,
    thicknessMm: 0.26,
    recommendedEaseCm: { waist: 2.5, hip: 6.5, bust: 4.0 },
    drapeDescription: 'Fluid champagne-ivory mulberry silk satin that pours in luminous molten folds across wide-leg Seroual Chelka and Caftan hems.',
    warp: { shrink: 1.5, stretch: 2.4, modulusN: 340, recovery: 82 },
    weft: { shrink: 1.5, stretch: 4.5, modulusN: 295, recovery: 82 },
    bias: { stretch: 34.0, drapeCoeff: 0.28 },
    moldingFactor: 1.18,
    handlingNotes: [
      'Classic Algiers companion silk for Seroual Chelka draped trousers worn beneath embroidered velvet Karakou.',
      'Low friction lets wide split-leg panels glide fluidly with every runway stride.'
    ],
    cloPhysics: {
      stretchWarp: 0.96,
      stretchWeft: 0.82,
      shearStiffness: 0.46,
      bendWarp: 0.34,
      bendWeft: 0.28,
      bucklingRatio: 0.24,
      bucklingStiffness: 0.22,
      internalDamping: 0.76,
      skinFriction: 0.20,
      airDragMult: 1.48,
      maxStretchLimit: 1.14,
      elasticRecovery: 0.82,
      grabFlexibility: 1.32
    },
    visual: {
      baseHex: '#EFE4CE',
      weaveHex: '#FFF6E3',
      roughness: 0.22,
      metalness: 0.06,
      sheen: 0.94,
      sheenRoughness: 0.20,
      bumpScale: 0.0020,
      pattern: 'satin'
    }
  })
];

/**
 * Full 24-fabric CLO3D-grade simulation textile library (starts with the 6 canonical
 * ENHANCED_PRESET_FABRICS for 100% backward parity + 18 specialized fabrics across 7 families).
 */
export const EXTENDED_SIMULATION_FABRICS: readonly SimulationFabricPreset[] = [
  ...CANONICAL_WRAPPED,
  ...ADDITIONAL_SIMULATION_FABRICS
];

const SIMULATION_FABRIC_MAP: ReadonlyMap<string, SimulationFabricPreset> = new Map(
  EXTENDED_SIMULATION_FABRICS.map(f => [f.id, f])
);

const DYNAMIC_FSSE_FABRIC_MAP: Map<string, SimulationFabricPreset> = new Map();

/**
 * Registers a multiscale FSSE calibrated fabric preset at runtime so the 3D cloth solver,
 * physical constitutive bridge, and PBR shader resolve it identically to built-in library fabrics.
 */
export function registerDynamicSimulationFabric(preset: SimulationFabricPreset): void {
  DYNAMIC_FSSE_FABRIC_MAP.set(preset.id, preset);
}

export function getDynamicSimulationFabrics(): SimulationFabricPreset[] {
  return Array.from(DYNAMIC_FSSE_FABRIC_MAP.values());
}

export function getSimulationFabricById(fabricId?: string): SimulationFabricPreset | null {
  if (!fabricId) return null;
  return DYNAMIC_FSSE_FABRIC_MAP.get(fabricId) ?? SIMULATION_FABRIC_MAP.get(fabricId) ?? null;
}
