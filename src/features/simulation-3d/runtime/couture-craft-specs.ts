/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure Couture Craft, Haberdashery, Stitch Geometry, Edge-Finishing & Patchwork CAD Library.
 * Zero React, zero DOM, zero Three.js dependencies — 100% deterministic & unit-testable under node:test.
 */

import type { TextilePrintFinishId } from '../ports/simulation-ports';

/* ── 1. STITCHING STYLES (14 Technical & Decorative Stitches) ─────────────── */

export type CoutureStitchStyleId =
  | 'single'
  | 'double-needle'
  | 'zigzag'
  | 'blanket'
  | 'feather'
  | 'cross-stitch'
  | 'herringbone'
  | 'overlock'
  | 'flatlock'
  | 'scallop'
  | 'fagoting'
  | 'chain'
  | 'piping'
  | 'baste';

export interface StitchMotifSeg2D {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Normalized per-repeat segment in local polyline frame: u along [0..1], v across [-0.5..0.5], lift in mm */
export interface StitchMotifSegLocal3D {
  readonly u0: number;
  readonly v0: number;
  readonly lift0Mm: number;
  readonly u1: number;
  readonly v1: number;
  readonly lift1Mm: number;
}

export interface CoutureStitchStyleSpec {
  readonly id: CoutureStitchStyleId;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: 'structural' | 'stretch' | 'decorative' | 'edge';
  readonly defaultPitchMm: number;
  readonly defaultWidthMm: number;
  readonly defaultColorHex: string;
  /** Multiplier applied to cloth springs along the stitched path */
  readonly tensileStiffnessMult: number;
  /** Dihedral crease stabilization factor [0..1] */
  readonly foldCreaseStrength: number;
  /** Stretch headroom ratio (1.0 = rigid woven lockstitch, 1.35 = high-stretch zigzag/overlock) */
  readonly stretchAllowRatio: number;
  readonly description: string;
}

export const COUTURE_STITCH_STYLE_CATALOG: Readonly<Record<CoutureStitchStyleId, CoutureStitchStyleSpec>> = {
  single: {
    id: 'single',
    label: 'Single Lockstitch',
    shortLabel: 'Single',
    category: 'structural',
    defaultPitchMm: 3.5,
    defaultWidthMm: 1.0,
    defaultColorHex: '#C2593F',
    tensileStiffnessMult: 1.55,
    foldCreaseStrength: 0.25,
    stretchAllowRatio: 1.02,
    description: 'Classic straight running lockstitch for tailored seams and clean topstitching.'
  },
  'double-needle': {
    id: 'double-needle',
    label: 'Double-Needle Twin',
    shortLabel: 'Twin',
    category: 'structural',
    defaultPitchMm: 3.5,
    defaultWidthMm: 4.5,
    defaultColorHex: '#D4A039',
    tensileStiffnessMult: 2.25,
    foldCreaseStrength: 0.48,
    stretchAllowRatio: 1.03,
    description: 'Parallel twin-needle denim & flat-felled topstitch reinforcing seam tension.'
  },
  zigzag: {
    id: 'zigzag',
    label: 'Zigzag Stretch',
    shortLabel: 'Zigzag',
    category: 'stretch',
    defaultPitchMm: 4.0,
    defaultWidthMm: 4.5,
    defaultColorHex: '#E07A5F',
    tensileStiffnessMult: 1.12,
    foldCreaseStrength: 0.14,
    stretchAllowRatio: 1.32,
    description: 'Flexible stretch zigzag stitch for knit seams, elastic bands, and overcast raw edges.'
  },
  blanket: {
    id: 'blanket',
    label: 'Blanket / Buttonhole',
    shortLabel: 'Blanket',
    category: 'edge',
    defaultPitchMm: 5.5,
    defaultWidthMm: 6.0,
    defaultColorHex: '#1E4E8C',
    tensileStiffnessMult: 1.48,
    foldCreaseStrength: 0.36,
    stretchAllowRatio: 1.06,
    description: 'Hand-sewn perpendicular loop border reinforcing wool hems, lapels, and cuffs.'
  },
  feather: {
    id: 'feather',
    label: 'Feather / Arrowhead',
    shortLabel: 'Feather',
    category: 'decorative',
    defaultPitchMm: 6.5,
    defaultWidthMm: 7.0,
    defaultColorHex: '#EA7357',
    tensileStiffnessMult: 1.28,
    foldCreaseStrength: 0.22,
    stretchAllowRatio: 1.16,
    description: 'Alternating V-chevron feather stitch for artisanal hems and couture embroidery borders.'
  },
  'cross-stitch': {
    id: 'cross-stitch',
    label: 'Cross-Stitch X',
    shortLabel: 'Cross X',
    category: 'decorative',
    defaultPitchMm: 6.0,
    defaultWidthMm: 6.5,
    defaultColorHex: '#B91C1C',
    tensileStiffnessMult: 1.65,
    foldCreaseStrength: 0.34,
    stretchAllowRatio: 1.05,
    description: 'Interlocking diagonal X-lattice stitch adding decorative rigidity along panels and borders.'
  },
  herringbone: {
    id: 'herringbone',
    label: 'Herringbone / Catch',
    shortLabel: 'Herring',
    category: 'decorative',
    defaultPitchMm: 6.5,
    defaultWidthMm: 7.0,
    defaultColorHex: '#9A3412',
    tensileStiffnessMult: 1.42,
    foldCreaseStrength: 0.3,
    stretchAllowRatio: 1.12,
    description: 'Criss-crossed catch stitch used for invisible couture hems and embroidered borders.'
  },
  overlock: {
    id: 'overlock',
    label: 'Overlock / 4-Thread Serger',
    shortLabel: 'Overlock',
    category: 'edge',
    defaultPitchMm: 3.5,
    defaultWidthMm: 5.5,
    defaultColorHex: '#F4F1EA',
    tensileStiffnessMult: 1.24,
    foldCreaseStrength: 0.2,
    stretchAllowRatio: 1.38,
    description: '3/4-thread serged looper edge preventing fray while preserving knit stretch.'
  },
  flatlock: {
    id: 'flatlock',
    label: 'Flatlock / Coverstitch',
    shortLabel: 'Flatlock',
    category: 'stretch',
    defaultPitchMm: 3.8,
    defaultWidthMm: 5.5,
    defaultColorHex: '#334155',
    tensileStiffnessMult: 1.45,
    foldCreaseStrength: 0.18,
    stretchAllowRatio: 1.42,
    description: 'Zero-bulk athletic ladder coverstitch for activewear, boxer briefs, and jersey hems.'
  },
  scallop: {
    id: 'scallop',
    label: 'Scallop Wave',
    shortLabel: 'Scallop',
    category: 'decorative',
    defaultPitchMm: 8.0,
    defaultWidthMm: 6.0,
    defaultColorHex: '#BE185D',
    tensileStiffnessMult: 1.22,
    foldCreaseStrength: 0.18,
    stretchAllowRatio: 1.18,
    description: 'Flowing decorative wave border for lingerie trims, bridal edges, and blouses.'
  },
  fagoting: {
    id: 'fagoting',
    label: 'Fagoting Diamond',
    shortLabel: 'Diamond',
    category: 'decorative',
    defaultPitchMm: 7.0,
    defaultWidthMm: 6.5,
    defaultColorHex: '#0F766E',
    tensileStiffnessMult: 1.52,
    foldCreaseStrength: 0.26,
    stretchAllowRatio: 1.1,
    description: 'Openwork diamond lattice joining couture panels with breathable decorative tension.'
  },
  chain: {
    id: 'chain',
    label: 'Chain / Saddle Stitch',
    shortLabel: 'Chain',
    category: 'structural',
    defaultPitchMm: 4.5,
    defaultWidthMm: 2.2,
    defaultColorHex: '#D97706',
    tensileStiffnessMult: 1.72,
    foldCreaseStrength: 0.32,
    stretchAllowRatio: 1.14,
    description: 'Raised decorative loop chainstitch ideal for denim hems and traditional embroidery.'
  },
  piping: {
    id: 'piping',
    label: 'Corded Piping / Welt',
    shortLabel: 'Piping',
    category: 'structural',
    defaultPitchMm: 4.0,
    defaultWidthMm: 4.0,
    defaultColorHex: '#C59A45',
    tensileStiffnessMult: 2.65,
    foldCreaseStrength: 0.68,
    stretchAllowRatio: 1.01,
    description: 'Cord-filled bias piping creating a structured 3D raised ridge along seams and collars.'
  },
  baste: {
    id: 'baste',
    label: 'Basting Tack',
    shortLabel: 'Baste',
    category: 'structural',
    defaultPitchMm: 10.0,
    defaultWidthMm: 1.0,
    defaultColorHex: '#94A3B8',
    tensileStiffnessMult: 0.55,
    foldCreaseStrength: 0.06,
    stretchAllowRatio: 1.25,
    description: 'Long temporary hand-basting stitch for fitting checks and soft gathering.'
  }
};

export const COUTURE_STITCH_STYLE_LIST: readonly CoutureStitchStyleSpec[] = Object.values(
  COUTURE_STITCH_STYLE_CATALOG
);

/**
 * Generates normalized local motif segments for a single pitch repeat [u in 0..1, v in -0.5..0.5].
 * Used identically by both the 2D SVG CAD board and the 3D Three.js procedural stitch mesh!
 */
export function getStitchMotifLocalSegments(style: CoutureStitchStyleId): readonly StitchMotifSegLocal3D[] {
  switch (style) {
    case 'single':
      return [{ u0: 0.12, v0: 0, lift0Mm: 1.6, u1: 0.82, v1: 0, lift1Mm: 1.6 }];
    case 'baste':
      return [{ u0: 0.08, v0: 0, lift0Mm: 1.6, u1: 0.58, v1: 0, lift1Mm: 1.6 }];
    case 'double-needle':
      return [
        { u0: 0.1, v0: -0.42, lift0Mm: 1.7, u1: 0.84, v1: -0.42, lift1Mm: 1.7 },
        { u0: 0.1, v0: 0.42, lift0Mm: 1.7, u1: 0.84, v1: 0.42, lift1Mm: 1.7 }
      ];
    case 'zigzag':
      return [
        { u0: 0.0, v0: -0.48, lift0Mm: 1.7, u1: 0.5, v1: 0.48, lift1Mm: 1.7 },
        { u0: 0.5, v0: 0.48, lift0Mm: 1.7, u1: 1.0, v1: -0.48, lift1Mm: 1.7 }
      ];
    case 'blanket':
      return [
        { u0: 0.0, v0: -0.45, lift0Mm: 1.9, u1: 1.0, v1: -0.45, lift1Mm: 1.9 },
        { u0: 0.0, v0: -0.45, lift0Mm: 1.9, u1: 0.0, v1: 0.48, lift1Mm: 2.1 }
      ];
    case 'feather':
      return [
        { u0: 0.05, v0: -0.46, lift0Mm: 1.9, u1: 0.5, v1: 0.48, lift1Mm: 2.0 },
        { u0: 0.95, v0: -0.46, lift0Mm: 1.9, u1: 0.5, v1: 0.48, lift1Mm: 2.0 },
        { u0: 0.5, v0: -0.46, lift0Mm: 1.8, u1: 0.5, v1: 0.42, lift1Mm: 2.0 }
      ];
    case 'cross-stitch':
      return [
        { u0: 0.04, v0: -0.48, lift0Mm: 2.0, u1: 0.96, v1: 0.48, lift1Mm: 2.0 },
        { u0: 0.04, v0: 0.48, lift0Mm: 2.1, u1: 0.96, v1: -0.48, lift1Mm: 2.1 }
      ];
    case 'herringbone':
      return [
        { u0: 0.0, v0: -0.46, lift0Mm: 1.9, u1: 0.65, v1: 0.46, lift1Mm: 1.9 },
        { u0: 0.65, v0: 0.46, lift0Mm: 1.9, u1: 0.35, v1: 0.46, lift1Mm: 1.9 },
        { u0: 0.35, v0: 0.46, lift0Mm: 2.0, u1: 1.0, v1: -0.46, lift1Mm: 2.0 },
        { u0: 0.0, v0: -0.46, lift0Mm: 1.8, u1: 0.3, v1: -0.46, lift1Mm: 1.8 }
      ];
    case 'overlock':
      return [
        { u0: 0.0, v0: -0.48, lift0Mm: 1.9, u1: 1.0, v1: -0.48, lift1Mm: 1.9 },
        { u0: 0.0, v0: -0.48, lift0Mm: 1.9, u1: 0.5, v1: 0.48, lift1Mm: 2.2 },
        { u0: 0.5, v0: 0.48, lift0Mm: 2.2, u1: 1.0, v1: -0.48, lift1Mm: 1.9 },
        { u0: 0.0, v0: 0.48, lift0Mm: 2.1, u1: 1.0, v1: 0.48, lift1Mm: 2.1 }
      ];
    case 'flatlock':
      return [
        { u0: 0.0, v0: -0.46, lift0Mm: 1.7, u1: 1.0, v1: -0.46, lift1Mm: 1.7 },
        { u0: 0.0, v0: 0.46, lift0Mm: 1.7, u1: 1.0, v1: 0.46, lift1Mm: 1.7 },
        { u0: 0.25, v0: -0.46, lift0Mm: 1.8, u1: 0.25, v1: 0.46, lift1Mm: 1.8 },
        { u0: 0.75, v0: -0.46, lift0Mm: 1.8, u1: 0.75, v1: 0.46, lift1Mm: 1.8 }
      ];
    case 'scallop':
      return [
        { u0: 0.0, v0: -0.42, lift0Mm: 1.8, u1: 0.25, v1: 0.32, lift1Mm: 1.9 },
        { u0: 0.25, v0: 0.32, lift0Mm: 1.9, u1: 0.5, v1: 0.48, lift1Mm: 1.9 },
        { u0: 0.5, v0: 0.48, lift0Mm: 1.9, u1: 0.75, v1: 0.32, lift1Mm: 1.9 },
        { u0: 0.75, v0: 0.32, lift0Mm: 1.9, u1: 1.0, v1: -0.42, lift1Mm: 1.8 }
      ];
    case 'fagoting':
      return [
        { u0: 0.0, v0: 0.0, lift0Mm: 1.9, u1: 0.5, v1: -0.48, lift1Mm: 1.9 },
        { u0: 0.5, v0: -0.48, lift0Mm: 1.9, u1: 1.0, v1: 0.0, lift1Mm: 1.9 },
        { u0: 0.0, v0: 0.0, lift0Mm: 1.9, u1: 0.5, v1: 0.48, lift1Mm: 1.9 },
        { u0: 0.5, v0: 0.48, lift0Mm: 1.9, u1: 1.0, v1: 0.0, lift1Mm: 1.9 }
      ];
    case 'chain':
      return [
        { u0: 0.05, v0: 0.0, lift0Mm: 1.8, u1: 0.45, v1: -0.34, lift1Mm: 2.1 },
        { u0: 0.45, v0: -0.34, lift0Mm: 2.1, u1: 0.92, v1: 0.0, lift1Mm: 2.0 },
        { u0: 0.05, v0: 0.0, lift0Mm: 1.8, u1: 0.45, v1: 0.34, lift1Mm: 2.1 },
        { u0: 0.45, v0: 0.34, lift0Mm: 2.1, u1: 0.92, v1: 0.0, lift1Mm: 2.0 }
      ];
    case 'piping':
      return [
        { u0: 0.0, v0: -0.4, lift0Mm: 2.4, u1: 1.0, v1: -0.4, lift1Mm: 2.4 },
        { u0: 0.0, v0: 0.0, lift0Mm: 3.4, u1: 1.0, v1: 0.0, lift1Mm: 3.4 },
        { u0: 0.0, v0: 0.4, lift0Mm: 2.4, u1: 1.0, v1: 0.4, lift1Mm: 2.4 }
      ];
  }
}

/**
 * Generates exact 2D SVG vector line segments for any stitch style along (x1,y1)->(x2,y2) in board cm.
 */
export function generate2DStitchMotifSegments(
  style: CoutureStitchStyleId,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  pitchCm: number,
  widthCm: number,
  maxRepeats = 48
): StitchMotifSeg2D[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return [];
  const tx = dx / len;
  const ty = dy / len;
  const nx = -ty;
  const ny = tx;
  const safePitch = Math.max(0.25, pitchCm);
  const repeats = Math.max(1, Math.min(maxRepeats, Math.round(len / safePitch)));
  const step = len / repeats;
  const motif = getStitchMotifLocalSegments(style);
  const out: StitchMotifSeg2D[] = [];
  for (let r = 0; r < repeats; r++) {
    const baseDist = r * step;
    for (let m = 0; m < motif.length; m++) {
      const seg = motif[m];
      const d0 = baseDist + seg.u0 * step;
      const d1 = baseDist + seg.u1 * step;
      const o0 = seg.v0 * widthCm;
      const o1 = seg.v1 * widthCm;
      out.push({
        x1: x1 + tx * d0 + nx * o0,
        y1: y1 + ty * d0 + ny * o0,
        x2: x1 + tx * d1 + nx * o1,
        y2: y1 + ty * d1 + ny * o1
      });
    }
  }
  return out;
}

/* ── 2. BUTTON THREAD STYLES (4 Classic Couture Styles) ───────────────────── */

export type ButtonThreadStyleId = 'x-cross' | 'parallel' | 'square-box' | 'crowfoot';

export interface ButtonThreadStyleSpec {
  readonly id: ButtonThreadStyleId;
  readonly label: string;
  readonly shortLabel: string;
  /** Normalized hole-to-hole thread bars in button radius units [-1..1] */
  readonly threadBars: ReadonlyArray<readonly [number, number, number, number]>;
  readonly description: string;
}

const H = 0.28;
export const BUTTON_THREAD_STYLE_CATALOG: Readonly<Record<ButtonThreadStyleId, ButtonThreadStyleSpec>> = {
  'x-cross': {
    id: 'x-cross',
    label: 'X-Cross Stitch',
    shortLabel: 'X-Cross',
    threadBars: [
      [-H, -H, H, H],
      [-H, H, H, -H]
    ],
    description: 'Diagonal X-crossing couture shank threads — classic tailored jacket finish.'
  },
  parallel: {
    id: 'parallel',
    label: 'Parallel Bars',
    shortLabel: 'Parallel',
    threadBars: [
      [-H, -H, -H, H],
      [H, -H, H, H]
    ],
    description: 'Clean twin parallel vertical thread bars — crisp shirt & blouse placket standard.'
  },
  'square-box': {
    id: 'square-box',
    label: 'Square Box',
    shortLabel: 'Box',
    threadBars: [
      [-H, -H, H, -H],
      [H, -H, H, H],
      [H, H, -H, H],
      [-H, H, -H, -H]
    ],
    description: 'Four-sided boxed perimeter thread lock — heavy-duty overcoat & workwear hold.'
  },
  crowfoot: {
    id: 'crowfoot',
    label: 'Crowfoot / Arrow',
    shortLabel: 'Crowfoot',
    threadBars: [
      [-H, -H, H, -H],
      [-H, -H, -H, H],
      [-H, -H, H, H]
    ],
    description: 'Italian sartorial three-spoke Zampa di Gallina (crowfoot) arrow stitch.'
  }
};

export const BUTTON_THREAD_STYLE_LIST: readonly ButtonThreadStyleSpec[] = Object.values(
  BUTTON_THREAD_STYLE_CATALOG
);

/* ── 3. ZIPPER STYLES (4 Authentic Closure Systems) ───────────────────────── */

export type ZipperStyleId = 'metal-exposed' | 'invisible' | 'chunky-vislon' | 'two-way';

export interface ZipperStyleSpec {
  readonly id: ZipperStyleId;
  readonly label: string;
  readonly shortLabel: string;
  readonly tapeWidthMm: number;
  readonly toothScale: number;
  readonly tapeStiffnessMult: number;
  readonly showExposedTeeth: boolean;
  readonly dualSliders: boolean;
  readonly description: string;
}

export const ZIPPER_STYLE_CATALOG: Readonly<Record<ZipperStyleId, ZipperStyleSpec>> = {
  'metal-exposed': {
    id: 'metal-exposed',
    label: 'Exposed Metal',
    shortLabel: 'Metal',
    tapeWidthMm: 14,
    toothScale: 1.0,
    tapeStiffnessMult: 2.35,
    showExposedTeeth: true,
    dualSliders: false,
    description: 'Classic brass/silver metallic interlocking teeth with stitched twill zipper tape.'
  },
  invisible: {
    id: 'invisible',
    label: 'Concealed / Invisible',
    shortLabel: 'Invisible',
    tapeWidthMm: 10,
    toothScale: 0.45,
    tapeStiffnessMult: 1.65,
    showExposedTeeth: false,
    dualSliders: false,
    description: 'Hidden-coil dressmaker zipper recessed inside the seam with slim teardrop pull.'
  },
  'chunky-vislon': {
    id: 'chunky-vislon',
    label: 'Chunky Vislon',
    shortLabel: 'Vislon',
    tapeWidthMm: 18,
    toothScale: 1.45,
    tapeStiffnessMult: 2.8,
    showExposedTeeth: true,
    dualSliders: false,
    description: 'Bold molded sport/outerwear teeth with heavy topstitched placket tape.'
  },
  'two-way': {
    id: 'two-way',
    label: 'Two-Way Separating',
    shortLabel: 'Two-Way',
    tapeWidthMm: 16,
    toothScale: 1.15,
    tapeStiffnessMult: 2.5,
    showExposedTeeth: true,
    dualSliders: true,
    description: 'Dual opposing sliders allowing simultaneous top and bottom opening for jackets & coats.'
  }
};

export const ZIPPER_STYLE_LIST: readonly ZipperStyleSpec[] = Object.values(ZIPPER_STYLE_CATALOG);

/* ── 4. CORDON / DRAWSTRING STYLES (4 Dynamic Cord Physics Profiles) ──────── */

export type CordonStyleId = 'round-braided' | 'flat-tape' | 'waxed-cord' | 'metallic-braid';

export interface CordonStyleSpec {
  readonly id: CordonStyleId;
  readonly label: string;
  readonly shortLabel: string;
  readonly radiusMm: number;
  /** Cross-section X/Z aspect (1.0 = round cord, 2.2 = flat twill tape) */
  readonly flatAspect: number;
  readonly linearMassMult: number;
  readonly roughness: number;
  readonly metalness: number;
  readonly defaultColorHex: string;
  readonly description: string;
}

export const CORDON_STYLE_CATALOG: Readonly<Record<CordonStyleId, CordonStyleSpec>> = {
  'round-braided': {
    id: 'round-braided',
    label: 'Round Braided Cotton',
    shortLabel: 'Braided',
    radiusMm: 3.3,
    flatAspect: 1.0,
    linearMassMult: 1.0,
    roughness: 0.88,
    metalness: 0.02,
    defaultColorHex: '#EDE6D8',
    description: 'Classic tubular braided hoodie & jogger drawstring with weighted metallic aglets.'
  },
  'flat-tape': {
    id: 'flat-tape',
    label: 'Flat Herringbone Tape',
    shortLabel: 'Flat Tape',
    radiusMm: 3.0,
    flatAspect: 2.15,
    linearMassMult: 0.86,
    roughness: 0.9,
    metalness: 0.0,
    defaultColorHex: '#D8CFC0',
    description: 'Woven flat cotton twill drawstring tape that drapes softly over waistbands.'
  },
  'waxed-cord': {
    id: 'waxed-cord',
    label: 'Waxed Couture Cord',
    shortLabel: 'Waxed',
    radiusMm: 2.5,
    flatAspect: 1.0,
    linearMassMult: 1.18,
    roughness: 0.42,
    metalness: 0.08,
    defaultColorHex: '#2A2522',
    description: 'Sleek waxed cord with crisp bounce and structured silhouette for tailored parkas.'
  },
  'metallic-braid': {
    id: 'metallic-braid',
    label: 'Gold / Silver Soutache',
    shortLabel: 'Metallic',
    radiusMm: 2.9,
    flatAspect: 1.15,
    linearMassMult: 1.35,
    roughness: 0.34,
    metalness: 0.72,
    defaultColorHex: '#D4AF37',
    description: 'Metallic couture soutache braided cord for ceremonial kaftans, corsets, and eveningwear.'
  }
};

export const CORDON_STYLE_LIST: readonly CordonStyleSpec[] = Object.values(CORDON_STYLE_CATALOG);

/* ── 5. PATCHWORK MULTI-FABRIC SWATCH PRESETS ─────────────────────────────── */

export interface PatchworkSwatchSpec {
  readonly fabricId: string;
  readonly colorHex: string;
  readonly printFinish: TextilePrintFinishId;
  readonly label: string;
}

export const PATCHWORK_SWATCH_PRESETS: readonly PatchworkSwatchSpec[] = [
  { fabricId: 'cotton-twill', colorHex: '#B84B39', printFinish: 'houndstooth', label: 'Terracotta Houndstooth' },
  { fabricId: 'linen-heavy', colorHex: '#5F7A61', printFinish: 'royal-brocade', label: 'Sage Brocade Linen' },
  { fabricId: 'selvedge-denim', colorHex: '#4A6FA5', printFinish: 'tartan', label: 'Indigo Tartan' },
  { fabricId: 'cotton-twill', colorHex: '#D9A74A', printFinish: 'algerian-fetla', label: 'Ochre Fetla Gold' },
  { fabricId: 'silk-charmeuse', colorHex: '#8E5A88', printFinish: 'velvet', label: 'Plum Velvet Silk' },
  { fabricId: 'linen-heavy', colorHex: '#DDD2BE', printFinish: 'solid', label: 'Natural Flax' },
  { fabricId: 'cotton-twill', colorHex: '#D47B86', printFinish: 'pinstripe', label: 'Rose Pinstripe' },
  { fabricId: 'wool-crepe', colorHex: '#6E8594', printFinish: 'quilted-puffer', label: 'Slate Quilted' }
];

/* ── 6. PURE SUTHERLAND-HODGMAN POLYGON CLIPPER FOR PATCHWORK SPLITTING ───── */

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

function clipPolygonHalfPlane(
  poly: readonly Point2D[],
  isInside: (p: Point2D) => boolean,
  intersect: (a: Point2D, b: Point2D) => Point2D
): Point2D[] {
  if (poly.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currIn = isInside(curr);
    const prevIn = isInside(prev);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
  }
  return out;
}

/**
 * Clips a 2D polygon against an axis-aligned rectangle [minX, maxX] x [minY, maxY].
 * Returns deduplicated vertices in original winding order (empty if degenerate area).
 */
export function clipPolygonToRect(
  poly: readonly Point2D[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): Point2D[] {
  let pts: Point2D[] = [...poly];
  pts = clipPolygonHalfPlane(
    pts,
    p => p.x >= minX - 1e-6,
    (a, b) => {
      const t = (minX - a.x) / (Math.abs(b.x - a.x) < 1e-9 ? 1e-9 : b.x - a.x);
      return { x: minX, y: a.y + (b.y - a.y) * t };
    }
  );
  pts = clipPolygonHalfPlane(
    pts,
    p => p.x <= maxX + 1e-6,
    (a, b) => {
      const t = (maxX - a.x) / (Math.abs(b.x - a.x) < 1e-9 ? 1e-9 : b.x - a.x);
      return { x: maxX, y: a.y + (b.y - a.y) * t };
    }
  );
  pts = clipPolygonHalfPlane(
    pts,
    p => p.y >= minY - 1e-6,
    (a, b) => {
      const t = (minY - a.y) / (Math.abs(b.y - a.y) < 1e-9 ? 1e-9 : b.y - a.y);
      return { x: a.x + (b.x - a.x) * t, y: minY };
    }
  );
  pts = clipPolygonHalfPlane(
    pts,
    p => p.y <= maxY + 1e-6,
    (a, b) => {
      const t = (maxY - a.y) / (Math.abs(b.y - a.y) < 1e-9 ? 1e-9 : b.y - a.y);
      return { x: a.x + (b.x - a.x) * t, y: maxY };
    }
  );

  // Deduplicate near-identical consecutive points
  const cleaned: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.08) {
      cleaned.push({ x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)) });
    }
  }
  if (
    cleaned.length >= 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].y - cleaned[cleaned.length - 1].y
    ) <= 0.08
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) return [];

  // Verify non-degenerate area (>= 1 cm^2)
  let area2 = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const a = cleaned[i];
    const b = cleaned[(i + 1) % cleaned.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area2) * 0.5 < 1.0) return [];
  return cleaned;
}

export type GarmentCraftPartKind =
  | 'patch-pocket'
  | 'contrast-collar'
  | 'contrast-cuff'
  | 'contrast-yoke'
  | 'decorative-patch';

export interface GarmentCraftPartPreset {
  readonly id: GarmentCraftPartKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly widthCm: number;
  readonly heightCm: number;
  readonly defaultFabricId: string;
  readonly defaultColorHex: string;
  readonly defaultPrintFinish: TextilePrintFinishId;
  readonly defaultZone: 'front-torso' | 'back-torso' | 'sleeve-left' | 'skirt-front';
  readonly description: string;
}

export const GARMENT_CRAFT_PART_PRESETS: Readonly<Record<GarmentCraftPartKind, GarmentCraftPartPreset>> = {
  'patch-pocket': {
    id: 'patch-pocket',
    label: 'Patch Pocket',
    shortLabel: 'Pocket',
    widthCm: 13.5,
    heightCm: 15.0,
    defaultFabricId: 'selvedge-denim',
    defaultColorHex: '#314968',
    defaultPrintFinish: 'solid',
    defaultZone: 'front-torso',
    description: 'Shield-shaped couture patch pocket with twin-needle topstitching & contrast fabric.'
  },
  'contrast-collar': {
    id: 'contrast-collar',
    label: 'Contrast Collar',
    shortLabel: 'Collar',
    widthCm: 36.0,
    heightCm: 7.5,
    defaultFabricId: 'cotton-twill',
    defaultColorHex: '#F3EFE6',
    defaultPrintFinish: 'solid',
    defaultZone: 'front-torso',
    description: 'Structured interfaced shirt/jacket collar with serged folded facing.'
  },
  'contrast-cuff': {
    id: 'contrast-cuff',
    label: 'Contrast Cuff',
    shortLabel: 'Cuff',
    widthCm: 22.0,
    heightCm: 7.0,
    defaultFabricId: 'rib-knit-2x2',
    defaultColorHex: '#1F2937',
    defaultPrintFinish: 'pinstripe',
    defaultZone: 'sleeve-left',
    description: 'Elasticated sleeve or ankle contrast cuff with snug anatomical grip.'
  },
  'contrast-yoke': {
    id: 'contrast-yoke',
    label: 'Contrast Yoke',
    shortLabel: 'Yoke',
    widthCm: 38.0,
    heightCm: 13.0,
    defaultFabricId: 'lambskin-leather',
    defaultColorHex: '#2B2320',
    defaultPrintFinish: 'solid',
    defaultZone: 'back-torso',
    description: 'Upper shoulder/chest contrast yoke panel with independent leather/denim physics.'
  },
  'decorative-patch': {
    id: 'decorative-patch',
    label: 'Quilted Patch',
    shortLabel: 'Patch',
    widthCm: 14.0,
    heightCm: 14.0,
    defaultFabricId: 'linen-heavy',
    defaultColorHex: '#C2593F',
    defaultPrintFinish: 'royal-brocade',
    defaultZone: 'front-torso',
    description: 'Contrasting brocade/checked couture patch sewn with decorative blanket border.'
  }
};

export const GARMENT_CRAFT_PART_LIST: readonly GarmentCraftPartPreset[] = Object.values(
  GARMENT_CRAFT_PART_PRESETS
);
