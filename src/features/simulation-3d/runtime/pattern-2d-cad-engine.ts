/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript CLO3D-Grade 2D Pattern Authoring, Sub-Element Selection (Face / Edge / Vertex),
 * Segment Sewing, Free Sewing, and Tailored Multi-Panel Pattern Library.
 *
 * Units: centimeters (cm) on the 2D drafting board (+X right, +Y down — standard CAD / SVG board).
 * Zero React / DOM / Three.js dependencies so every CAD mutation, hit-test, curve evaluator,
 * and sewing calculation runs identically in browsers, Web Workers, and `node:test`.
 */

import type { BodyMeasurements } from '../../../types';
import {
  FSSE_BRALETTE_BAND_FABRIC_ID,
  FSSE_BRALETTE_BODY_FABRIC_ID
} from '../../../engine/textile/garment-textile-assignments';
import type {
  EquippedGarmentLayer,
  GarmentArchetypeId,
  GarmentConstructionOverride,
  TextilePrintFinishId
} from '../ports/simulation-ports';
import {
  clipPolygonToRect,
  GARMENT_CRAFT_PART_PRESETS,
  PATCHWORK_SWATCH_PRESETS,
  type ButtonThreadStyleId,
  type CordonStyleId,
  type CoutureStitchStyleId,
  type GarmentCraftPartKind,
  type PatchworkSwatchSpec,
  type ZipperStyleId
} from './couture-craft-specs';

export type Pattern2DToolId =
  | 'select-face'
  | 'select-edge'
  | 'select-vertex'
  | 'transform-move'
  | 'transform-scale'
  | 'transform-rotate'
  | 'create-polygon'
  | 'create-rect'
  | 'create-form'
  | 'boolean-ops'
  | 'add-point'
  | 'segment-sewing'
  | 'free-sewing'
  | 'edit-sewing'
  | 'internal-fold'
  | 'internal-stitch'
  | 'edge-finish'
  | 'measure'
  | 'garment-feature';

export type Pattern2DArrangementZone =
  | 'skirt-front'
  | 'skirt-back-left'
  | 'skirt-back-right'
  | 'skirt-back'
  | 'waistband-front'
  | 'waistband-back'
  | 'bodice-front'
  | 'bodice-back-left'
  | 'bodice-back-right'
  | 'bodice-back'
  | 'sleeve-left'
  | 'sleeve-right'
  | 'leg-front-left'
  | 'leg-front-right'
  | 'leg-back-left'
  | 'leg-back-right'
  | 'jacket-front-left'
  | 'jacket-front-right'
  | 'jacket-back'
  | 'neck-band'
  | 'cuff-left'
  | 'cuff-right'
  | 'ankle-left'
  | 'ankle-right'
  | 'corset-front'
  | 'corset-back'
  | 'cape-back'
  | 'cape-front-left'
  | 'cape-front-right'
  | 'simple-cloth'
  | 'custom-front'
  | 'custom-back';

export type Pattern2DSeamType =
  | 'standard'
  | 'turned'
  | 'flat-felled'
  | 'french'
  | 'elastic-gather'
  | 'overlock-stretch'
  | 'piped-welted'
  | 'hong-kong-bound'
  | 'serged-facing';

export interface SeamTypeSpec {
  readonly id: Pattern2DSeamType;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultStrength: number;
  readonly defaultFoldAngleDeg: number;
  readonly defaultFoldStrength: number;
  readonly defaultGatherRatioPct: number;
  readonly stiffnessMult: number;
  readonly description: string;
}

export const SEAM_TYPE_SPECS: Readonly<Record<Pattern2DSeamType, SeamTypeSpec>> = {
  standard: {
    id: 'standard',
    label: 'Standard Lockstitch',
    shortLabel: 'Standard',
    defaultStrength: 90,
    defaultFoldAngleDeg: 180,
    defaultFoldStrength: 28,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.0,
    description: 'Clean plain lockstitch seam pressed flat at 180°.'
  },
  turned: {
    id: 'turned',
    label: 'Turned & Topstitched',
    shortLabel: 'Turned',
    defaultStrength: 94,
    defaultFoldAngleDeg: 145,
    defaultFoldStrength: 68,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.25,
    description: 'Crisp turned seam ridge with structured angle memory.'
  },
  'flat-felled': {
    id: 'flat-felled',
    label: 'Flat-Felled (Denim)',
    shortLabel: 'Flat-Felled',
    defaultStrength: 98,
    defaultFoldAngleDeg: 175,
    defaultFoldStrength: 82,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.55,
    description: 'Double-folded structural denim/workwear seam with high tensile lock.'
  },
  french: {
    id: 'french',
    label: 'French Enclosed Seam',
    shortLabel: 'French',
    defaultStrength: 92,
    defaultFoldAngleDeg: 120,
    defaultFoldStrength: 58,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.15,
    description: 'Delicate enclosed silk/sheer seam with gentle raised rib.'
  },
  'elastic-gather': {
    id: 'elastic-gather',
    label: 'Elastic Gather / Shirr',
    shortLabel: 'Elastic Gather',
    defaultStrength: 86,
    defaultFoldAngleDeg: 180,
    defaultFoldStrength: 20,
    defaultGatherRatioPct: 82,
    stiffnessMult: 0.92,
    description: 'Elasticated seam tape that gathers & cinches length cleanly.'
  },
  'overlock-stretch': {
    id: 'overlock-stretch',
    label: '4-Thread Overlock Knit',
    shortLabel: 'Overlock',
    defaultStrength: 84,
    defaultFoldAngleDeg: 180,
    defaultFoldStrength: 22,
    defaultGatherRatioPct: 98,
    stiffnessMult: 0.78,
    description: 'Flexible knit serger seam that stretches smoothly with jersey & rib.'
  },
  'piped-welted': {
    id: 'piped-welted',
    label: 'Piped / Corded Welt',
    shortLabel: 'Piped',
    defaultStrength: 98,
    defaultFoldAngleDeg: 110,
    defaultFoldStrength: 90,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.65,
    description: 'Corded couture welt holding crisp architectural seam ridges.'
  },
  'hong-kong-bound': {
    id: 'hong-kong-bound',
    label: 'Hong Kong Bias-Bound',
    shortLabel: 'Hong Kong',
    defaultStrength: 96,
    defaultFoldAngleDeg: 165,
    defaultFoldStrength: 74,
    defaultGatherRatioPct: 100,
    stiffnessMult: 1.42,
    description: 'Haute-couture open seam encased in folded contrast bias silk/cotton tape.'
  },
  'serged-facing': {
    id: 'serged-facing',
    label: 'Serged & Folded Facing',
    shortLabel: 'Serged Facing',
    defaultStrength: 90,
    defaultFoldAngleDeg: 155,
    defaultFoldStrength: 56,
    defaultGatherRatioPct: 99,
    stiffnessMult: 1.12,
    description: '4-thread overlock serged seam turned cleanly with stabilized facing fold.'
  }
};

export type Pattern2DEdgeFinishPreset =
  | 'none'
  | 'neck-band'
  | 'wrist-cuff'
  | 'waist-hip-elastic'
  | 'ankle-foot-cuff'
  | 'folded-hem'
  | 'rolled-hem'
  | 'bias-binding'
  | 'piping'
  | 'serged-overlock'
  | 'serged-folded-facing'
  | 'hong-kong-bound'
  | 'french-enclosed'
  | 'zigzag-overcast'
  | 'blanket-edge';

export interface Pattern2DEdgeFinish {
  readonly preset: Pattern2DEdgeFinishPreset;
  /** Enable elastic contraction along this open edge (holds contact points cleanly) */
  readonly elasticEnabled: boolean;
  /** Rest-length percentage along edge (55..100%; e.g. 84% cinches waist/wrist/neck) */
  readonly elasticRatioPct: number;
  /** Elastic band stiffness / recovery strength (0..100) */
  readonly elasticStrength: number;
  /** Enable folded & sewn hem / cuff edge reinforcement */
  readonly foldEnabled: boolean;
  /** Target edge fold dihedral angle in degrees (0 = crisp flat fold-back, 90 = sharp turn, 180 = flat) */
  readonly foldAngleDeg: number;
  /** Folded hem crease hold strength (0..100) */
  readonly foldStrength: number;
  /** Folded hem / cuff allowance width in mm (5..40) */
  readonly foldWidthMm: number;
  /** Localized Coulomb contact grip on skin contact (0..100; strictly proportional to real normal pressure, ZERO pins) */
  readonly contactGrip: number;
  /** Optional visible edge stitch motif rendered in 2D & 3D */
  readonly stitchStyle?: Pattern2DStitchStyle;
  /** Optional contrast thread or bias-binding tape color hex */
  readonly threadColorHex?: string;
}

export interface EdgeFinishPresetSpec {
  readonly preset: Pattern2DEdgeFinishPreset;
  readonly label: string;
  readonly badge: string;
  readonly colorHex: string;
  readonly finish: Pattern2DEdgeFinish;
}

export const EDGE_FINISH_PRESETS: Readonly<Record<Pattern2DEdgeFinishPreset, EdgeFinishPresetSpec>> = {
  none: {
    preset: 'none',
    label: 'Raw Edge',
    badge: '',
    colorHex: '#94A3B8',
    finish: {
      preset: 'none',
      elasticEnabled: false,
      elasticRatioPct: 100,
      elasticStrength: 0,
      foldEnabled: false,
      foldAngleDeg: 180,
      foldStrength: 0,
      foldWidthMm: 12,
      contactGrip: 0
    }
  },
  'neck-band': {
    preset: 'neck-band',
    label: 'Neck Band / Collar',
    badge: 'NECK',
    colorHex: '#0D9488',
    finish: {
      preset: 'neck-band',
      elasticEnabled: true,
      elasticRatioPct: 88,
      elasticStrength: 82,
      foldEnabled: true,
      foldAngleDeg: 165,
      foldStrength: 58,
      foldWidthMm: 16,
      contactGrip: 78
    }
  },
  'wrist-cuff': {
    preset: 'wrist-cuff',
    label: 'Wrist / Hand Cuff',
    badge: 'WRIST',
    colorHex: '#0284C7',
    finish: {
      preset: 'wrist-cuff',
      elasticEnabled: true,
      elasticRatioPct: 78,
      elasticStrength: 88,
      foldEnabled: true,
      foldAngleDeg: 160,
      foldStrength: 64,
      foldWidthMm: 22,
      contactGrip: 86
    }
  },
  'waist-hip-elastic': {
    preset: 'waist-hip-elastic',
    label: 'Waist / Hip Elastic',
    badge: 'WAIST',
    colorHex: '#059669',
    finish: {
      preset: 'waist-hip-elastic',
      elasticEnabled: true,
      elasticRatioPct: 84,
      elasticStrength: 92,
      foldEnabled: true,
      foldAngleDeg: 170,
      foldStrength: 70,
      foldWidthMm: 28,
      contactGrip: 92
    }
  },
  'ankle-foot-cuff': {
    preset: 'ankle-foot-cuff',
    label: 'Ankle / Foot Cuff',
    badge: 'ANKLE',
    colorHex: '#7C3AED',
    finish: {
      preset: 'ankle-foot-cuff',
      elasticEnabled: true,
      elasticRatioPct: 76,
      elasticStrength: 90,
      foldEnabled: true,
      foldAngleDeg: 160,
      foldStrength: 66,
      foldWidthMm: 24,
      contactGrip: 88
    }
  },
  'folded-hem': {
    preset: 'folded-hem',
    label: 'Folded & Sewn Hem',
    badge: 'HEM',
    colorHex: '#D97706',
    finish: {
      preset: 'folded-hem',
      elasticEnabled: false,
      elasticRatioPct: 99,
      elasticStrength: 20,
      foldEnabled: true,
      foldAngleDeg: 25,
      foldStrength: 86,
      foldWidthMm: 25,
      contactGrip: 28
    }
  },
  'rolled-hem': {
    preset: 'rolled-hem',
    label: 'Baby Rolled Hem',
    badge: 'ROLL',
    colorHex: '#EA580C',
    finish: {
      preset: 'rolled-hem',
      elasticEnabled: false,
      elasticRatioPct: 100,
      elasticStrength: 10,
      foldEnabled: true,
      foldAngleDeg: 45,
      foldStrength: 62,
      foldWidthMm: 8,
      contactGrip: 15
    }
  },
  'bias-binding': {
    preset: 'bias-binding',
    label: 'Bias Tape Binding',
    badge: 'BIND',
    colorHex: '#DB2777',
    finish: {
      preset: 'bias-binding',
      elasticEnabled: true,
      elasticRatioPct: 94,
      elasticStrength: 72,
      foldEnabled: true,
      foldAngleDeg: 155,
      foldStrength: 55,
      foldWidthMm: 14,
      contactGrip: 62
    }
  },
  piping: {
    preset: 'piping',
    label: 'Corded Edge Piping',
    badge: 'PIPE',
    colorHex: '#4F46E5',
    finish: {
      preset: 'piping',
      elasticEnabled: true,
      elasticRatioPct: 96,
      elasticStrength: 85,
      foldEnabled: true,
      foldAngleDeg: 130,
      foldStrength: 88,
      foldWidthMm: 10,
      contactGrip: 55,
      stitchStyle: 'piping',
      threadColorHex: '#C59A45'
    }
  },
  'serged-overlock': {
    preset: 'serged-overlock',
    label: 'Overlock / Serged Edge',
    badge: 'SERGE',
    colorHex: '#64748B',
    finish: {
      preset: 'serged-overlock',
      elasticEnabled: false,
      elasticRatioPct: 100,
      elasticStrength: 24,
      foldEnabled: true,
      foldAngleDeg: 175,
      foldStrength: 28,
      foldWidthMm: 7,
      contactGrip: 18,
      stitchStyle: 'overlock',
      threadColorHex: '#F4F1EA'
    }
  },
  'serged-folded-facing': {
    preset: 'serged-folded-facing',
    label: 'Serged & Folded Facing',
    badge: 'FACE',
    colorHex: '#BE185D',
    finish: {
      preset: 'serged-folded-facing',
      elasticEnabled: false,
      elasticRatioPct: 99,
      elasticStrength: 34,
      foldEnabled: true,
      foldAngleDeg: 35,
      foldStrength: 78,
      foldWidthMm: 18,
      contactGrip: 36,
      stitchStyle: 'overlock',
      threadColorHex: '#F3E8EE'
    }
  },
  'hong-kong-bound': {
    preset: 'hong-kong-bound',
    label: 'Hong Kong Bias-Bound',
    badge: 'HK',
    colorHex: '#0F766E',
    finish: {
      preset: 'hong-kong-bound',
      elasticEnabled: false,
      elasticRatioPct: 99,
      elasticStrength: 42,
      foldEnabled: true,
      foldAngleDeg: 150,
      foldStrength: 82,
      foldWidthMm: 14,
      contactGrip: 32,
      stitchStyle: 'double-needle',
      threadColorHex: '#1E3A5F'
    }
  },
  'french-enclosed': {
    preset: 'french-enclosed',
    label: 'French Enclosed Edge',
    badge: 'FRENCH',
    colorHex: '#0369A1',
    finish: {
      preset: 'french-enclosed',
      elasticEnabled: false,
      elasticRatioPct: 100,
      elasticStrength: 28,
      foldEnabled: true,
      foldAngleDeg: 20,
      foldStrength: 84,
      foldWidthMm: 12,
      contactGrip: 24,
      stitchStyle: 'single',
      threadColorHex: '#E2E8F0'
    }
  },
  'zigzag-overcast': {
    preset: 'zigzag-overcast',
    label: 'Zigzag Overcast Edge',
    badge: 'ZIGZAG',
    colorHex: '#E07A5F',
    finish: {
      preset: 'zigzag-overcast',
      elasticEnabled: true,
      elasticRatioPct: 97,
      elasticStrength: 38,
      foldEnabled: true,
      foldAngleDeg: 175,
      foldStrength: 26,
      foldWidthMm: 6,
      contactGrip: 22,
      stitchStyle: 'zigzag',
      threadColorHex: '#E07A5F'
    }
  },
  'blanket-edge': {
    preset: 'blanket-edge',
    label: 'Blanket Hand-Stitched',
    badge: 'BLNK',
    colorHex: '#1E4E8C',
    finish: {
      preset: 'blanket-edge',
      elasticEnabled: false,
      elasticRatioPct: 100,
      elasticStrength: 32,
      foldEnabled: true,
      foldAngleDeg: 165,
      foldStrength: 58,
      foldWidthMm: 9,
      contactGrip: 26,
      stitchStyle: 'blanket',
      threadColorHex: '#1E4E8C'
    }
  }
};

export interface Pattern2DPoint {
  readonly x: number; // cm (local to piece)
  readonly y: number; // cm (local to piece, +Y down toward hem)
}

export interface Pattern2DVertex {
  readonly id: string;
  readonly x: number; // cm (local)
  readonly y: number; // cm (local)
  readonly smooth?: boolean;
}

/**
 * Edge `i` connects `vertices[i]` -> `vertices[(i + 1) % vertices.length]`.
 * Optional quadratic Bezier control point (`cpX, cpY` in local cm) creates smooth armholes,
 * necklines, waist curves, hip curves, and curved hemlines (CLO3D Edit Curvature [C]).
 */
export interface Pattern2DEdgeCurve {
  readonly cpX: number;
  readonly cpY: number;
}

export interface Pattern2DPiece {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly fillHex: string;
  /** Board placement offset in cm (+X right, +Y down) */
  readonly boardX: number;
  readonly boardY: number;
  /** Clockwise or counter-clockwise closed polygon contour in local cm */
  readonly vertices: readonly Pattern2DVertex[];
  /** Optional quadratic Bezier control point per edge index (`edgeIndex -> Pattern2DEdgeCurve`) */
  readonly edgeCurves: Readonly<Record<number, Pattern2DEdgeCurve>>;
  /** Optional per-edge elastic, folding, and contact-point grip finish (`edgeIndex -> Pattern2DEdgeFinish`) */
  readonly edgeFinishes?: Readonly<Record<number, Pattern2DEdgeFinish>>;
  /** 3D avatar arrangement zone used by the 2D -> 3D wrapper */
  readonly arrangementZone: Pattern2DArrangementZone;
  /** Layer index (0 = underwear/base, 1 = mid-layer top/bottom, 2+ = outerwear) */
  readonly layerIndex: number;
  /** Optional multi-garment outfit instance ID so layered garments keep independent colorways & controls */
  readonly garmentInstanceId?: string;
  /** Top edge indices pinned/anchored to body top landmarks (waist/shoulder) during initial settle */
  readonly anchorEdgeIndices: readonly number[];
  /** Optional custom radial wrap angle in degrees for user-created panels */
  readonly customAzimuthDeg?: number;
  /** Optional custom vertical center Y in meters (0 = floor) for user-created panels */
  readonly customHeightM?: number;
  /** Optional custom radial clearance offset in meters */
  readonly customRadiusEaseM?: number;
  /** When true, flips this piece's 3D triangle winding & outward surface normal (CLO3D Flip Normal [F]) */
  readonly flippedNormal?: boolean;
  /** Optional interactive 3D arrangement transform (Move / Scale / Rotate in 3D Viewport) */
  readonly transform3D?: Pattern2DTransform3D;
  /** Optional per-piece fabric ID override (multi-fabric / patchwork garments with true per-piece KES-F physics & PBR!) */
  readonly fabricId?: string;
  /** Optional per-piece colorway hex override */
  readonly colorHex?: string;
  /** Optional per-piece textile print finish override (solid, polka-dots, botanical-floral, gingham-check, tartan-plaid, etc.) */
  readonly printFinish?: TextilePrintFinishId;
  /** Optional per-piece topstitch color hex override */
  readonly topstitchHex?: string;
  /** Optional grainline orientation angle in degrees (0 = vertical warp, 45 = bias cut, 90 = crossgrain/weft) */
  readonly grainAngleDeg?: number;
  /** Optional normalized sub-sector of the parent arrangement zone (used by split openings & patchwork grids so halves never overlap!) */
  readonly sectorSpan?: {
    readonly uStart: number;
    readonly uEnd: number;
    readonly vStart?: number;
    readonly vEnd?: number;
    readonly fullHeightCm?: number;
  };
  /** Optional surface-sewn attachment onto a host garment panel (used by real 3-sided sewn Patch Pockets with open top mouths!) */
  readonly surfaceSewnHost?: {
    readonly hostPieceId: string;
    readonly localXCm: number;
    readonly localYCm: number;
    readonly openEdgeIndices: readonly number[];
    readonly offsetMm?: number;
  };
}

export interface Pattern2DTransform3D {
  /** World-space translation offset in meters */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
  /** Euler rotation around piece center in degrees */
  readonly rotXDeg: number;
  readonly rotYDeg: number;
  readonly rotZDeg: number;
  /** Local 3D scale multipliers */
  readonly scaleX: number;
  readonly scaleY: number;
}

export type Pattern2DInternalLineKind = 'fold' | 'stitch';

export type Pattern2DStitchStyle = CoutureStitchStyleId;

export interface Pattern2DInternalLine {
  readonly id: string;
  readonly pieceId: string;
  readonly kind: Pattern2DInternalLineKind;
  readonly label: string;
  /** Local piece coordinates in cm */
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** Fold dihedral target angle in degrees (0 = sharp knife fold, 90 = right turn, 180 = flat) */
  readonly foldAngleDeg: number;
  /** Fold crease hold stiffness (0..100) */
  readonly foldStrength: number;
  /** Stitch style when kind === 'stitch' */
  readonly stitchStyle: Pattern2DStitchStyle;
  /** Thread or fold indicator color hex */
  readonly colorHex: string;
  /** Stitch length in mm (1.5..10.0) */
  readonly stitchLengthMm?: number;
  /** Stitch motif width in mm (1.5..12.0) */
  readonly stitchWidthMm?: number;
}

export interface Pattern2DSewingRef {
  readonly pieceId: string;
  readonly edgeIndex: number;
  /** Normalized start parameter along the edge [0..1] (0 for full Segment Sewing) */
  readonly tStart: number;
  /** Normalized end parameter along the edge [0..1] (1 for full Segment Sewing) */
  readonly tEnd: number;
}

export type Pattern2DSeamPress = 'flat' | 'open' | 'ridge';

export interface Pattern2DSewingLine {
  readonly id: string;
  readonly label: string;
  readonly kind: 'segment' | 'free';
  readonly colorHex: string;
  readonly a: Pattern2DSewingRef;
  readonly b: Pattern2DSewingRef;
  /** When true, edge B is traversed in reverse relative to edge A to eliminate crossed/twisted seams */
  readonly reversed: boolean;
  readonly seamType: Pattern2DSeamType;
  /** Target dihedral fold angle in degrees (180 = flat seam, 90 = crisp corner, 0 = pressed crease) */
  readonly foldAngleDeg: number;
  /** Seam tensile pull strength (0..100, default 90; 100 = ultra-tight structural lock) */
  readonly strength?: number;
  /** Cross-seam fold dihedral stiffness (0..100, default 32) */
  readonly foldStrength?: number;
  /** Elastic gather/contraction ratio % along seam line (60..130, default 100) */
  readonly gatherRatioPct?: number;
  /** CLO3D Stay Tape / Twill Tape: stabilizes seam length against gravity stretch (shoulders, waistbands, zippers) */
  readonly stayTape?: boolean;
  /** Seam allowance pressing mode: 'flat' (smooth seamless normals), 'open' (tailored split), or 'ridge' (crisp raised edge) */
  readonly seamPress?: Pattern2DSeamPress;
  /** Physical seam puckering / stitch tension micro-gathering intensity (0..100, default 0) */
  readonly puckering?: number;
  /** Optional visible stitch style along this seam in 2D & 3D */
  readonly stitchStyle?: Pattern2DStitchStyle;
  /** Optional topstitch thread color hex along this seam */
  readonly threadColorHex?: string;
  /** Optional stitch length in mm (2.0..10.0) along this seam */
  readonly stitchLengthMm?: number;
  /** Optional stitch motif width in mm (1.5..12.0) along this seam */
  readonly stitchWidthMm?: number;
}

export type Pattern2DGarmentFeatureKind =
  | 'zipper'
  | 'button-row'
  | 'snap-rivet'
  | 'belt-loop'
  | 'drawstring'
  | 'dart'
  | 'notch'
  | 'topstitch';

export type Pattern2DHardwareFinish = 'brass' | 'silver' | 'gunmetal' | 'pearl' | 'matte-black' | 'horn';

export interface Pattern2DGarmentFeature {
  readonly id: string;
  readonly kind: Pattern2DGarmentFeatureKind;
  readonly label: string;
  readonly pieceId: string;
  /** Optional linked sewing line ID (e.g. a Zipper mounted along a center-back or fly seam) */
  readonly sewingId?: string;
  /** Optional edge index on `pieceId` when placed along a seam/edge */
  readonly edgeIndex?: number;
  /** Normalized start position along edge [0..1] */
  readonly tStart?: number;
  /** Normalized end position along edge [0..1] */
  readonly tEnd?: number;
  /** Local 2D piece coordinates in cm (used for interior buttons, snaps, darts, belt loops) */
  readonly localX: number;
  readonly localY: number;
  /** Optional secondary local point (cm) for linear features like zippers, button plackets, darts, topstitch */
  readonly localX2?: number;
  readonly localY2?: number;
  /** Number of discrete units (e.g. button count 1..12, belt loop count 1..8) */
  readonly count?: number;
  /** Diameter / width in mm (e.g. button 14mm, zipper teeth 6mm, dart intake 24mm) */
  readonly sizeMm?: number;
  /** Zipper open ratio 0 (fully zipped) .. 1 (fully unzipped — physically opens the 3D seam!) */
  readonly openRatio?: number;
  /** Hardware metal/trim finish */
  readonly finish?: Pattern2DHardwareFinish;
  /** Accent / thread / tape color hex */
  readonly colorHex?: string;
  /** Button sewing thread pattern (x-cross, parallel, square-box, crowfoot) */
  readonly buttonThreadStyle?: ButtonThreadStyleId;
  /** Button hole count (2 or 4) */
  readonly buttonHoles?: 2 | 4;
  /** Button thread shank standoff height in mm (0..6) */
  readonly shankMm?: number;
  /** Contrast thread color for button stitching or zipper topstitch */
  readonly threadColorHex?: string;
  /** Zipper style (metal-exposed, invisible, chunky-vislon, two-way) */
  readonly zipperStyle?: ZipperStyleId;
  /** Zipper cloth tape color hex */
  readonly tapeColorHex?: string;
  /** Cordon / drawstring material & shape style */
  readonly cordonStyle?: CordonStyleId;
  /** Cordon cross-section thickness in mm (1.8..6.0) */
  readonly cordonThicknessMm?: number;
  /** Cordon waistband/neckline cinch ratio % (65..100; physically tightens elastic channel!) */
  readonly cinchRatioPct?: number;
  /** Stitch style when kind === 'topstitch' */
  readonly stitchStyle?: Pattern2DStitchStyle;
}

export interface Pattern2DDocument {
  readonly version: number;
  readonly archetypeId: Exclude<GarmentArchetypeId, 'auto'>;
  readonly pieces: readonly Pattern2DPiece[];
  readonly sewingLines: readonly Pattern2DSewingLine[];
  /** Authored garment hardware & tailoring features (zippers, buttons, snaps, belt loops, darts, notches, topstitch) */
  readonly features?: readonly Pattern2DGarmentFeature[];
  /** Authored internal fold/crease lines and stitch/topstitch lines (synced across 2D & 3D) */
  readonly internalLines?: readonly Pattern2DInternalLine[];
}

export type Pattern2DSelection =
  | { readonly kind: 'none' }
  | { readonly kind: 'face'; readonly pieceId: string }
  | { readonly kind: 'edge'; readonly pieceId: string; readonly edgeIndex: number }
  | { readonly kind: 'vertex'; readonly pieceId: string; readonly vertexIndex: number }
  | { readonly kind: 'sewing'; readonly sewingId: string }
  | { readonly kind: 'feature'; readonly featureId: string }
  | { readonly kind: 'internal-line'; readonly lineId: string };

export const CLO_SEWING_PALETTE: readonly string[] = [
  '#0EA5E9', // Cyan
  '#F59E0B', // Amber
  '#10B981', // Emerald
  '#EC4899', // Rose
  '#8B5CF6', // Violet
  '#EF4444', // Coral Red
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#3B82F6', // Cobalt
  '#84CC16'  // Lime
];

let uidCounter = 1;
function nextUid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function getPieceEdgeCount(piece: Pattern2DPiece): number {
  return piece.vertices.length;
}

/**
 * Evaluates a point in piece-local cm along edge `edgeIndex` at normalized parameter `t in [0, 1]`.
 */
export function evaluateEdgePointLocal(
  piece: Pattern2DPiece,
  edgeIndex: number,
  t: number
): Pattern2DPoint {
  const n = piece.vertices.length;
  if (n === 0) return { x: 0, y: 0 };
  const idx = ((edgeIndex % n) + n) % n;
  const v0 = piece.vertices[idx];
  const v1 = piece.vertices[(idx + 1) % n];
  const u = clamp01(t);
  const curve = piece.edgeCurves[idx];
  if (!curve) {
    return {
      x: v0.x + (v1.x - v0.x) * u,
      y: v0.y + (v1.y - v0.y) * u
    };
  }
  const omt = 1 - u;
  return {
    x: omt * omt * v0.x + 2 * omt * u * curve.cpX + u * u * v1.x,
    y: omt * omt * v0.y + 2 * omt * u * curve.cpY + u * u * v1.y
  };
}

/**
 * Evaluates a point in 2D board space (cm) along edge `edgeIndex` at `t in [0, 1]`.
 */
export function evaluateEdgePointBoard(
  piece: Pattern2DPiece,
  edgeIndex: number,
  t: number
): Pattern2DPoint {
  const local = evaluateEdgePointLocal(piece, edgeIndex, t);
  return { x: piece.boardX + local.x, y: piece.boardY + local.y };
}

/**
 * Evaluates unit tangent vector along edge `edgeIndex` at `t in [0, 1]`.
 */
export function evaluateEdgeTangent(
  piece: Pattern2DPiece,
  edgeIndex: number,
  t: number
): Pattern2DPoint {
  const n = piece.vertices.length;
  if (n < 2) return { x: 1, y: 0 };
  const idx = ((edgeIndex % n) + n) % n;
  const v0 = piece.vertices[idx];
  const v1 = piece.vertices[(idx + 1) % n];
  const u = clamp01(t);
  const curve = piece.edgeCurves[idx];
  let tx: number;
  let ty: number;
  if (!curve) {
    tx = v1.x - v0.x;
    ty = v1.y - v0.y;
  } else {
    tx = 2 * (1 - u) * (curve.cpX - v0.x) + 2 * u * (v1.x - curve.cpX);
    ty = 2 * (1 - u) * (curve.cpY - v0.y) + 2 * u * (v1.y - curve.cpY);
  }
  const len = Math.hypot(tx, ty);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: tx / len, y: ty / len };
}

/**
 * Computes accurate arc length (cm) of edge `edgeIndex` over sub-interval `[tStart, tEnd]`.
 */
export function computeEdgeArcLengthCm(
  piece: Pattern2DPiece,
  edgeIndex: number,
  tStart = 0,
  tEnd = 1,
  samples = 16
): number {
  const n = piece.vertices.length;
  if (n < 2) return 0;
  const idx = ((edgeIndex % n) + n) % n;
  const a = clamp01(Math.min(tStart, tEnd));
  const b = clamp01(Math.max(tStart, tEnd));
  if (b - a < 1e-6) return 0;
  if (!piece.edgeCurves[idx]) {
    const p0 = evaluateEdgePointLocal(piece, idx, a);
    const p1 = evaluateEdgePointLocal(piece, idx, b);
    return Math.hypot(p1.x - p0.x, p1.y - p0.y);
  }
  let total = 0;
  let prev = evaluateEdgePointLocal(piece, idx, a);
  for (let i = 1; i <= samples; i++) {
    const t = a + ((b - a) * i) / samples;
    const cur = evaluateEdgePointLocal(piece, idx, t);
    total += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    prev = cur;
  }
  return total;
}

/**
 * Given a start parameter `tStart` and target arc length `targetLenCm` along an edge,
 * finds the parameter `tEnd` moving in `direction (+1 or -1)` matching `targetLenCm`
 * (powers CLO3D's Free Sewing blue auto-match length tick!).
 */
export function findEdgeParameterForArcLengthCm(
  piece: Pattern2DPiece,
  edgeIndex: number,
  tStart: number,
  targetLenCm: number,
  direction: 1 | -1
): number {
  const start = clamp01(tStart);
  const limitT = direction > 0 ? 1 : 0;
  const maxAvail = computeEdgeArcLengthCm(piece, edgeIndex, start, limitT, 24);
  if (targetLenCm <= 0) return start;
  if (targetLenCm >= maxAvail) return limitT;

  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 16; iter++) {
    const mid = (lo + hi) * 0.5;
    const candidateT = start + (limitT - start) * mid;
    const len = computeEdgeArcLengthCm(piece, edgeIndex, start, candidateT, 16);
    if (len < targetLenCm) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return clamp01(start + (limitT - start) * ((lo + hi) * 0.5));
}

/**
 * Evaluates a dense closed polyline (in local cm) representing the curved contour of a piece.
 */
export function samplePieceContourLocal(
  piece: Pattern2DPiece,
  samplesPerCurvedEdge = 8
): Pattern2DPoint[] {
  const pts: Pattern2DPoint[] = [];
  const n = piece.vertices.length;
  for (let i = 0; i < n; i++) {
    const steps = piece.edgeCurves[i] ? Math.max(2, samplesPerCurvedEdge) : 1;
    for (let s = 0; s < steps; s++) {
      pts.push(evaluateEdgePointLocal(piece, i, s / steps));
    }
  }
  return pts;
}

/**
 * Computes axis-aligned bounding box of a piece in local cm (including curved edges).
 */
export function getPieceLocalBoundsCm(piece: Pattern2DPiece): {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
} {
  const pts = samplePieceContourLocal(piece, 8);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1e-3, maxX - minX),
    height: Math.max(1e-3, maxY - minY)
  };
}

/**
 * Computes signed area of a 2D polygon in cm^2 (positive for CW in SVG +Y-down coords).
 */
export function computePolygonAreaCm2(pts: readonly Pattern2DPoint[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Exact ray-casting point-in-polygon test in 2D.
 */
export function isPointInPolygon2D(x: number, y: number, poly: readonly Pattern2DPoint[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Projects a board-space point `(bx, by)` onto edge `edgeIndex` of `piece`, returning
 * closest parameter `t in [0, 1]`, distance in cm, and closest board point.
 */
export function projectPointOntoEdgeBoard(
  piece: Pattern2DPiece,
  edgeIndex: number,
  bx: number,
  by: number
): { readonly t: number; readonly distCm: number; readonly point: Pattern2DPoint } {
  const n = piece.vertices.length;
  const idx = ((edgeIndex % n) + n) % n;
  const curve = piece.edgeCurves[idx];
  if (!curve) {
    const a = evaluateEdgePointBoard(piece, idx, 0);
    const b = evaluateEdgePointBoard(piece, idx, 1);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-8 ? clamp01(((bx - a.x) * dx + (by - a.y) * dy) / lenSq) : 0;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    return { t, distCm: Math.hypot(bx - px, by - py), point: { x: px, y: py } };
  }

  let bestT = 0;
  let bestDistSq = Infinity;
  const samples = 24;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = evaluateEdgePointBoard(piece, idx, t);
    const d2 = (bx - p.x) * (bx - p.x) + (by - p.y) * (by - p.y);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestT = t;
    }
  }
  // Local golden refinement
  let step = 1 / samples;
  for (let r = 0; r < 6; r++) {
    step *= 0.5;
    for (const cand of [clamp01(bestT - step), clamp01(bestT + step)]) {
      const p = evaluateEdgePointBoard(piece, idx, cand);
      const d2 = (bx - p.x) * (bx - p.x) + (by - p.y) * (by - p.y);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestT = cand;
      }
    }
  }
  const bestPt = evaluateEdgePointBoard(piece, idx, bestT);
  return { t: bestT, distCm: Math.sqrt(bestDistSq), point: bestPt };
}

export interface Pattern2DEdgeHit {
  readonly pieceId: string;
  readonly edgeIndex: number;
  readonly t: number;
  readonly distCm: number;
  readonly pointBoard: Pattern2DPoint;
}

export interface Pattern2DVertexHit {
  readonly pieceId: string;
  readonly vertexIndex: number;
  readonly distCm: number;
  readonly pointBoard: Pattern2DPoint;
}

/**
 * Hit-tests vertices across all pieces in board cm.
 */
export function hitTestPattern2DVertex(
  doc: Pattern2DDocument,
  bx: number,
  by: number,
  toleranceCm = 2.4
): Pattern2DVertexHit | null {
  let best: Pattern2DVertexHit | null = null;
  for (const piece of doc.pieces) {
    for (let i = 0; i < piece.vertices.length; i++) {
      const v = piece.vertices[i];
      const px = piece.boardX + v.x;
      const py = piece.boardY + v.y;
      const d = Math.hypot(bx - px, by - py);
      if (d <= toleranceCm && (!best || d < best.distCm)) {
        best = { pieceId: piece.id, vertexIndex: i, distCm: d, pointBoard: { x: px, y: py } };
      }
    }
  }
  return best;
}

/**
 * Hit-tests edges across all pieces in board cm.
 */
export function hitTestPattern2DEdge(
  doc: Pattern2DDocument,
  bx: number,
  by: number,
  toleranceCm = 2.2
): Pattern2DEdgeHit | null {
  let best: Pattern2DEdgeHit | null = null;
  for (const piece of doc.pieces) {
    for (let e = 0; e < piece.vertices.length; e++) {
      const proj = projectPointOntoEdgeBoard(piece, e, bx, by);
      if (proj.distCm <= toleranceCm && (!best || proj.distCm < best.distCm)) {
        best = {
          pieceId: piece.id,
          edgeIndex: e,
          t: proj.t,
          distCm: proj.distCm,
          pointBoard: proj.point
        };
      }
    }
  }
  return best;
}

/**
 * Hit-tests pattern faces (interiors) across all pieces (top-most piece first).
 */
export function hitTestPattern2DFace(
  doc: Pattern2DDocument,
  bx: number,
  by: number
): Pattern2DPiece | null {
  for (let i = doc.pieces.length - 1; i >= 0; i--) {
    const piece = doc.pieces[i];
    const poly = samplePieceContourLocal(piece, 8);
    if (isPointInPolygon2D(bx - piece.boardX, by - piece.boardY, poly)) {
      return piece;
    }
  }
  return null;
}

/**
 * Hit-tests existing 2D sewing lines (either on the sewn edge highlights or the dashed connecting bridge).
 */
export function hitTestPattern2DSewing(
  doc: Pattern2DDocument,
  bx: number,
  by: number,
  toleranceCm = 2.4
): Pattern2DSewingLine | null {
  const byId = new Map(doc.pieces.map(p => [p.id, p]));
  let best: Pattern2DSewingLine | null = null;
  let bestDist = toleranceCm;

  for (const seam of doc.sewingLines) {
    const pA = byId.get(seam.a.pieceId);
    const pB = byId.get(seam.b.pieceId);
    if (!pA || !pB) continue;

    // Check proximity to sub-segment A
    const projA = projectPointOntoEdgeBoard(pA, seam.a.edgeIndex, bx, by);
    const minTA = Math.min(seam.a.tStart, seam.a.tEnd) - 0.04;
    const maxTA = Math.max(seam.a.tStart, seam.a.tEnd) + 0.04;
    if (projA.t >= minTA && projA.t <= maxTA && projA.distCm < bestDist) {
      bestDist = projA.distCm;
      best = seam;
    }

    // Check proximity to sub-segment B
    const projB = projectPointOntoEdgeBoard(pB, seam.b.edgeIndex, bx, by);
    const minTB = Math.min(seam.b.tStart, seam.b.tEnd) - 0.04;
    const maxTB = Math.max(seam.b.tStart, seam.b.tEnd) + 0.04;
    if (projB.t >= minTB && projB.t <= maxTB && projB.distCm < bestDist) {
      bestDist = projB.distCm;
      best = seam;
    }

    // Check proximity to dashed sewing bridge midpoint line
    const midA = evaluateEdgePointBoard(pA, seam.a.edgeIndex, (seam.a.tStart + seam.a.tEnd) * 0.5);
    const midB = evaluateEdgePointBoard(pB, seam.b.edgeIndex, (seam.b.tStart + seam.b.tEnd) * 0.5);
    const dx = midB.x - midA.x;
    const dy = midB.y - midA.y;
    const lenSq = dx * dx + dy * dy;
    const u = lenSq > 1e-6 ? clamp01(((bx - midA.x) * dx + (by - midA.y) * dy) / lenSq) : 0;
    const dBridge = Math.hypot(bx - (midA.x + dx * u), by - (midA.y + dy * u));
    if (dBridge < bestDist) {
      bestDist = dBridge;
      best = seam;
    }
  }
  return best;
}

// ─── PURE DOCUMENT MUTATORS (FACE / EDGE / VERTEX / CREATION / SEWING) ────────────

export function movePattern2DPieceOnBoard(
  doc: Pattern2DDocument,
  pieceId: string,
  dxCm: number,
  dyCm: number
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p =>
      p.id === pieceId ? { ...p, boardX: p.boardX + dxCm, boardY: p.boardY + dyCm } : p
    )
  };
}

export function movePattern2DVertex(
  doc: Pattern2DDocument,
  pieceId: string,
  vertexIndex: number,
  nextLocalX: number,
  nextLocalY: number
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(piece => {
      if (piece.id !== pieceId) return piece;
      const n = piece.vertices.length;
      if (vertexIndex < 0 || vertexIndex >= n) return piece;
      const oldV = piece.vertices[vertexIndex];
      const dx = nextLocalX - oldV.x;
      const dy = nextLocalY - oldV.y;
      const nextVerts = piece.vertices.map((v, idx) =>
        idx === vertexIndex ? { ...v, x: nextLocalX, y: nextLocalY } : v
      );
      // Smoothly shift adjacent curve control points by half the vertex delta so curves follow naturally
      const nextCurves: Record<number, Pattern2DEdgeCurve> = { ...piece.edgeCurves };
      const prevEdge = (vertexIndex - 1 + n) % n;
      if (nextCurves[vertexIndex]) {
        nextCurves[vertexIndex] = {
          cpX: nextCurves[vertexIndex].cpX + dx * 0.5,
          cpY: nextCurves[vertexIndex].cpY + dy * 0.5
        };
      }
      if (nextCurves[prevEdge]) {
        nextCurves[prevEdge] = {
          cpX: nextCurves[prevEdge].cpX + dx * 0.5,
          cpY: nextCurves[prevEdge].cpY + dy * 0.5
        };
      }
      return { ...piece, vertices: nextVerts, edgeCurves: nextCurves };
    })
  };
}

export function movePattern2DEdge(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number,
  dxCm: number,
  dyCm: number
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(piece => {
      if (piece.id !== pieceId) return piece;
      const n = piece.vertices.length;
      if (n < 3) return piece;
      const i0 = ((edgeIndex % n) + n) % n;
      const i1 = (i0 + 1) % n;
      const nextVerts = piece.vertices.map((v, idx) =>
        idx === i0 || idx === i1 ? { ...v, x: v.x + dxCm, y: v.y + dyCm } : v
      );
      const nextCurves: Record<number, Pattern2DEdgeCurve> = { ...piece.edgeCurves };
      if (nextCurves[i0]) {
        nextCurves[i0] = {
          cpX: nextCurves[i0].cpX + dxCm,
          cpY: nextCurves[i0].cpY + dyCm
        };
      }
      const prevEdge = (i0 - 1 + n) % n;
      if (nextCurves[prevEdge]) {
        nextCurves[prevEdge] = {
          cpX: nextCurves[prevEdge].cpX + dxCm * 0.5,
          cpY: nextCurves[prevEdge].cpY + dyCm * 0.5
        };
      }
      const nextEdge = i1;
      if (nextCurves[nextEdge]) {
        nextCurves[nextEdge] = {
          cpX: nextCurves[nextEdge].cpX + dxCm * 0.5,
          cpY: nextCurves[nextEdge].cpY + dyCm * 0.5
        };
      }
      return { ...piece, vertices: nextVerts, edgeCurves: nextCurves };
    })
  };
}

export function setPattern2DEdgeCurveControl(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number,
  control: Pattern2DEdgeCurve | null
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(piece => {
      if (piece.id !== pieceId) return piece;
      const n = piece.vertices.length;
      const idx = ((edgeIndex % n) + n) % n;
      const nextCurves: Record<number, Pattern2DEdgeCurve> = { ...piece.edgeCurves };
      if (control === null) {
        delete nextCurves[idx];
      } else {
        nextCurves[idx] = control;
      }
      return { ...piece, edgeCurves: nextCurves };
    })
  };
}

/**
 * Splits an edge at parameter `t` by inserting a new vertex (de Casteljau subdivision for curves!),
 * and automatically remaps all existing sewing line indices & anchor edges cleanly.
 */
export function insertVertexOnPattern2DEdge(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number,
  t = 0.5
): Pattern2DDocument {
  const piece = doc.pieces.find(p => p.id === pieceId);
  if (!piece || piece.vertices.length < 3) return doc;
  const n = piece.vertices.length;
  const idx = ((edgeIndex % n) + n) % n;
  const u = Math.max(0.05, Math.min(0.95, t));

  const v0 = piece.vertices[idx];
  const v1 = piece.vertices[(idx + 1) % n];
  const midPt = evaluateEdgePointLocal(piece, idx, u);
  const newVertex: Pattern2DVertex = {
    id: nextUid('v'),
    x: Number(midPt.x.toFixed(2)),
    y: Number(midPt.y.toFixed(2)),
    smooth: Boolean(piece.edgeCurves[idx])
  };

  const nextVerts = [
    ...piece.vertices.slice(0, idx + 1),
    newVertex,
    ...piece.vertices.slice(idx + 1)
  ];

  // Remap edgeCurves with exact de Casteljau quadratic subdivision
  const nextCurves: Record<number, Pattern2DEdgeCurve> = {};
  for (const [kStr, curve] of Object.entries(piece.edgeCurves)) {
    const k = Number(kStr);
    if (k < idx) {
      nextCurves[k] = curve;
    } else if (k === idx) {
      nextCurves[idx] = {
        cpX: v0.x + (curve.cpX - v0.x) * u,
        cpY: v0.y + (curve.cpY - v0.y) * u
      };
      nextCurves[idx + 1] = {
        cpX: curve.cpX + (v1.x - curve.cpX) * u,
        cpY: curve.cpY + (v1.y - curve.cpY) * u
      };
    } else {
      nextCurves[k + 1] = curve;
    }
  }

  const nextFinishes: Record<number, Pattern2DEdgeFinish> = {};
  if (piece.edgeFinishes) {
    for (const [kStr, fin] of Object.entries(piece.edgeFinishes)) {
      const k = Number(kStr);
      if (k < idx) nextFinishes[k] = fin;
      else if (k === idx) {
        nextFinishes[idx] = { ...fin };
        nextFinishes[idx + 1] = { ...fin };
      } else {
        nextFinishes[k + 1] = fin;
      }
    }
  }

  const nextAnchorEdges: number[] = [];
  for (const ae of piece.anchorEdgeIndices) {
    if (ae < idx) nextAnchorEdges.push(ae);
    else if (ae === idx) nextAnchorEdges.push(idx, idx + 1);
    else nextAnchorEdges.push(ae + 1);
  }

  const remapRef = (ref: Pattern2DSewingRef): Pattern2DSewingRef => {
    if (ref.pieceId !== pieceId) return ref;
    if (ref.edgeIndex > idx) return { ...ref, edgeIndex: ref.edgeIndex + 1 };
    if (ref.edgeIndex === idx) {
      const mid = (ref.tStart + ref.tEnd) * 0.5;
      if (mid <= u) {
        return {
          ...ref,
          edgeIndex: idx,
          tStart: clamp01(ref.tStart / u),
          tEnd: clamp01(ref.tEnd / u)
        };
      }
      return {
        ...ref,
        edgeIndex: idx + 1,
        tStart: clamp01((ref.tStart - u) / (1 - u)),
        tEnd: clamp01((ref.tEnd - u) / (1 - u))
      };
    }
    return ref;
  };

  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p =>
      p.id === pieceId
        ? {
            ...p,
            vertices: nextVerts,
            edgeCurves: nextCurves,
            edgeFinishes: Object.keys(nextFinishes).length > 0 ? nextFinishes : undefined,
            anchorEdgeIndices: nextAnchorEdges
          }
        : p
    ),
    sewingLines: doc.sewingLines.map(s => ({
      ...s,
      a: remapRef(s.a),
      b: remapRef(s.b)
    }))
  };
}

export function deleteVertexFromPattern2DPiece(
  doc: Pattern2DDocument,
  pieceId: string,
  vertexIndex: number
): Pattern2DDocument {
  const piece = doc.pieces.find(p => p.id === pieceId);
  if (!piece || piece.vertices.length <= 3) return doc;
  const n = piece.vertices.length;
  const idx = ((vertexIndex % n) + n) % n;
  const nextVerts = piece.vertices.filter((_, i) => i !== idx);

  const nextCurves: Record<number, Pattern2DEdgeCurve> = {};
  for (const [kStr, curve] of Object.entries(piece.edgeCurves)) {
    const k = Number(kStr);
    if (k < idx - 1) nextCurves[k] = curve;
    else if (k > idx) nextCurves[k - 1] = curve;
  }

  const nextFinishes: Record<number, Pattern2DEdgeFinish> = {};
  if (piece.edgeFinishes) {
    for (const [kStr, fin] of Object.entries(piece.edgeFinishes)) {
      const k = Number(kStr);
      if (k < idx - 1) nextFinishes[k] = fin;
      else if (k > idx) nextFinishes[k - 1] = fin;
    }
  }

  const nextAnchors = piece.anchorEdgeIndices
    .filter(e => e !== idx)
    .map(e => (e > idx ? e - 1 : e));

  const nextSewing = doc.sewingLines
    .filter(
      s =>
        !(s.a.pieceId === pieceId && (s.a.edgeIndex === idx || s.a.edgeIndex === (idx - 1 + n) % n)) &&
        !(s.b.pieceId === pieceId && (s.b.edgeIndex === idx || s.b.edgeIndex === (idx - 1 + n) % n))
    )
    .map(s => ({
      ...s,
      a:
        s.a.pieceId === pieceId && s.a.edgeIndex > idx
          ? { ...s.a, edgeIndex: s.a.edgeIndex - 1 }
          : s.a,
      b:
        s.b.pieceId === pieceId && s.b.edgeIndex > idx
          ? { ...s.b, edgeIndex: s.b.edgeIndex - 1 }
          : s.b
    }));

  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p =>
      p.id === pieceId
        ? {
            ...p,
            vertices: nextVerts,
            edgeCurves: nextCurves,
            edgeFinishes: Object.keys(nextFinishes).length > 0 ? nextFinishes : undefined,
            anchorEdgeIndices: nextAnchors
          }
        : p
    ),
    sewingLines: nextSewing
  };
}

export function createPattern2DRectanglePiece(
  doc: Pattern2DDocument,
  xCm: number,
  yCm: number,
  widthCm: number,
  heightCm: number,
  name?: string,
  arrangementZone: Pattern2DArrangementZone = 'custom-front'
): { readonly doc: Pattern2DDocument; readonly pieceId: string } {
  const w = Math.max(6, Math.abs(widthCm));
  const h = Math.max(6, Math.abs(heightCm));
  const minX = widthCm >= 0 ? xCm : xCm + widthCm;
  const minY = heightCm >= 0 ? yCm : yCm + heightCm;
  const id = nextUid('piece');
  const idxNum = doc.pieces.length + 1;
  const piece: Pattern2DPiece = {
    id,
    name: name ?? `Panel ${idxNum}`,
    code: `P-${String(idxNum).padStart(2, '0')}`,
    fillHex: '#F3EFE6',
    boardX: Number(minX.toFixed(1)),
    boardY: Number(minY.toFixed(1)),
    vertices: [
      { id: nextUid('v'), x: 0, y: 0 },
      { id: nextUid('v'), x: Number(w.toFixed(1)), y: 0 },
      { id: nextUid('v'), x: Number(w.toFixed(1)), y: Number(h.toFixed(1)) },
      { id: nextUid('v'), x: 0, y: Number(h.toFixed(1)) }
    ],
    edgeCurves: {},
    arrangementZone,
    layerIndex: 0,
    anchorEdgeIndices: [0]
  };
  return {
    pieceId: id,
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: [...doc.pieces, piece]
    }
  };
}

export function createPattern2DPolygonPiece(
  doc: Pattern2DDocument,
  boardPoints: readonly Pattern2DPoint[],
  name?: string,
  arrangementZone: Pattern2DArrangementZone = 'custom-front'
): { readonly doc: Pattern2DDocument; readonly pieceId: string } | null {
  if (boardPoints.length < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  for (const pt of boardPoints) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
  }
  const localPts = boardPoints.map(pt => ({
    x: Number((pt.x - minX).toFixed(2)),
    y: Number((pt.y - minY).toFixed(2))
  }));
  // Normalize winding to clockwise in SVG +Y-down coordinates (positive signed area)
  const area = computePolygonAreaCm2(localPts);
  if (Math.abs(area) < 4) return null;
  const ordered = area < 0 ? [...localPts].reverse() : localPts;

  const id = nextUid('piece');
  const idxNum = doc.pieces.length + 1;
  const piece: Pattern2DPiece = {
    id,
    name: name ?? `Custom Panel ${idxNum}`,
    code: `C-${String(idxNum).padStart(2, '0')}`,
    fillHex: '#EFECE4',
    boardX: Number(minX.toFixed(1)),
    boardY: Number(minY.toFixed(1)),
    vertices: ordered.map(pt => ({ id: nextUid('v'), x: pt.x, y: pt.y })),
    edgeCurves: {},
    arrangementZone,
    layerIndex: 0,
    anchorEdgeIndices: [0]
  };
  return {
    pieceId: id,
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: [...doc.pieces, piece]
    }
  };
}

export function duplicatePattern2DPiece(
  doc: Pattern2DDocument,
  pieceId: string,
  mirrorX = false
): { readonly doc: Pattern2DDocument; readonly pieceId: string } | null {
  const src = doc.pieces.find(p => p.id === pieceId);
  if (!src) return null;
  const bounds = getPieceLocalBoundsCm(src);
  const newId = nextUid('piece');
  const nextVerts = mirrorX
    ? [...src.vertices]
        .reverse()
        .map(v => ({ ...v, id: nextUid('v'), x: Number((bounds.maxX - v.x).toFixed(2)) }))
    : src.vertices.map(v => ({ ...v, id: nextUid('v') }));

  const nextCurves: Record<number, Pattern2DEdgeCurve> = {};
  const n = src.vertices.length;
  for (const [kStr, c] of Object.entries(src.edgeCurves)) {
    const k = Number(kStr);
    if (!mirrorX) {
      nextCurves[k] = { ...c };
    } else {
      const mirroredIdx = (n - 2 - k + n) % n;
      nextCurves[mirroredIdx] = {
        cpX: Number((bounds.maxX - c.cpX).toFixed(2)),
        cpY: c.cpY
      };
    }
  }

  const MIRRORED_ARRANGEMENT_ZONE: Partial<Record<Pattern2DArrangementZone, Pattern2DArrangementZone>> = {
    'skirt-back-left': 'skirt-back-right',
    'skirt-back-right': 'skirt-back-left',
    'bodice-back-left': 'bodice-back-right',
    'bodice-back-right': 'bodice-back-left',
    'sleeve-left': 'sleeve-right',
    'sleeve-right': 'sleeve-left',
    'leg-front-left': 'leg-front-right',
    'leg-front-right': 'leg-front-left',
    'leg-back-left': 'leg-back-right',
    'leg-back-right': 'leg-back-left',
    'jacket-front-left': 'jacket-front-right',
    'jacket-front-right': 'jacket-front-left',
    'cuff-left': 'cuff-right',
    'cuff-right': 'cuff-left',
    'ankle-left': 'ankle-right',
    'ankle-right': 'ankle-left',
    'cape-front-left': 'cape-front-right',
    'cape-front-right': 'cape-front-left'
  };
  const mirroredZone: Pattern2DArrangementZone =
    mirrorX && MIRRORED_ARRANGEMENT_ZONE[src.arrangementZone]
      ? MIRRORED_ARRANGEMENT_ZONE[src.arrangementZone]!
      : src.arrangementZone;

  const nextFinishes: Record<number, Pattern2DEdgeFinish> = {};
  if (src.edgeFinishes) {
    for (const [kStr, fin] of Object.entries(src.edgeFinishes)) {
      const k = Number(kStr);
      if (!mirrorX) {
        nextFinishes[k] = { ...fin };
      } else {
        const mirroredIdx = (n - 2 - k + n) % n;
        nextFinishes[mirroredIdx] = { ...fin };
      }
    }
  }

  const copy: Pattern2DPiece = {
    ...src,
    id: newId,
    name: mirrorX ? `${src.name} (Mirror)` : `${src.name} Copy`,
    code: `${src.code}-2`,
    boardX: Number((src.boardX + bounds.width + 6).toFixed(1)),
    vertices: nextVerts,
    edgeCurves: nextCurves,
    edgeFinishes: Object.keys(nextFinishes).length > 0 ? nextFinishes : undefined,
    arrangementZone: mirroredZone,
    grainAngleDeg:
      src.grainAngleDeg !== undefined
        ? mirrorX
          ? -src.grainAngleDeg
          : src.grainAngleDeg
        : undefined
  };
  return {
    pieceId: newId,
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: [...doc.pieces, copy]
    }
  };
}

export function deletePattern2DPiece(doc: Pattern2DDocument, pieceId: string): Pattern2DDocument {
  if (doc.pieces.length <= 1) return doc;
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.filter(p => p.id !== pieceId),
    sewingLines: doc.sewingLines.filter(s => s.a.pieceId !== pieceId && s.b.pieceId !== pieceId)
  };
}

export function updatePattern2DPieceMeta(
  doc: Pattern2DDocument,
  pieceId: string,
  patch: Partial<
    Pick<
      Pattern2DPiece,
      'name' | 'arrangementZone' | 'layerIndex' | 'customAzimuthDeg' | 'customHeightM' | 'flippedNormal' | 'grainAngleDeg'
    >
  >
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p => (p.id === pieceId ? { ...p, ...patch } : p))
  };
}

/** Toggles a single 2D pattern piece's 3D triangle winding & surface normal orientation (CLO3D Flip Normal). */
export function flipPattern2DPieceNormal(doc: Pattern2DDocument, pieceId: string): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p => (p.id === pieceId ? { ...p, flippedNormal: !p.flippedNormal } : p))
  };
}

/** Toggles 3D triangle winding & surface normals on every pattern piece in the document. */
export function flipAllPattern2DNormals(doc: Pattern2DDocument): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(p => ({ ...p, flippedNormal: !p.flippedNormal }))
  };
}

/** Removes all sewing lines from the pattern document so panels simulate freely under gravity. */
export function clearAllPattern2DSewingLines(doc: Pattern2DDocument): Pattern2DDocument {
  if (doc.sewingLines.length === 0) return doc;
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: []
  };
}

export function addPattern2DSewingLine(
  doc: Pattern2DDocument,
  spec: {
    readonly kind: 'segment' | 'free';
    readonly a: Pattern2DSewingRef;
    readonly b: Pattern2DSewingRef;
    readonly reversed?: boolean;
    readonly label?: string;
    readonly seamType?: Pattern2DSeamType;
  }
): { readonly doc: Pattern2DDocument; readonly sewingId: string } {
  const id = nextUid('sew');
  const colorHex = CLO_SEWING_PALETTE[doc.sewingLines.length % CLO_SEWING_PALETTE.length];
  const pA = doc.pieces.find(p => p.id === spec.a.pieceId);
  const pB = doc.pieces.find(p => p.id === spec.b.pieceId);
  // Auto-detect opposite winding on adjacent panels: for two clockwise panels side-by-side,
  // a right-side edge runs top->bottom while a left-side edge runs bottom->top, so reversed=true aligns top-to-top!
  let autoReversed = spec.reversed;
  if (autoReversed === undefined && pA && pB && spec.kind === 'segment') {
    const tanA = evaluateEdgeTangent(pA, spec.a.edgeIndex, 0.5);
    const tanB = evaluateEdgeTangent(pB, spec.b.edgeIndex, 0.5);
    const dot = tanA.x * tanB.x + tanA.y * tanB.y;
    autoReversed = dot < 0;
  }

  const seamType = spec.seamType ?? 'standard';
  const typeSpec = SEAM_TYPE_SPECS[seamType];
  const sewing: Pattern2DSewingLine = {
    id,
    label:
      spec.label ??
      `${spec.kind === 'free' ? 'Free' : 'Seg'} ${pA?.code ?? 'A'}↔${pB?.code ?? 'B'}`,
    kind: spec.kind,
    colorHex,
    a: { ...spec.a, tStart: clamp01(spec.a.tStart), tEnd: clamp01(spec.a.tEnd) },
    b: { ...spec.b, tStart: clamp01(spec.b.tStart), tEnd: clamp01(spec.b.tEnd) },
    reversed: Boolean(autoReversed),
    seamType,
    foldAngleDeg: typeSpec.defaultFoldAngleDeg,
    strength: typeSpec.defaultStrength,
    foldStrength: typeSpec.defaultFoldStrength,
    gatherRatioPct: typeSpec.defaultGatherRatioPct
  };
  return {
    sewingId: id,
    doc: {
      ...doc,
      version: doc.version + 1,
      sewingLines: [...doc.sewingLines, sewing]
    }
  };
}

export function updatePattern2DSewingLine(
  doc: Pattern2DDocument,
  sewingId: string,
  patch: Partial<
    Pick<
      Pattern2DSewingLine,
      | 'reversed'
      | 'seamType'
      | 'foldAngleDeg'
      | 'strength'
      | 'foldStrength'
      | 'gatherRatioPct'
      | 'stayTape'
      | 'seamPress'
      | 'puckering'
      | 'label'
      | 'stitchStyle'
      | 'threadColorHex'
      | 'stitchLengthMm'
      | 'stitchWidthMm'
    >
  >
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: doc.sewingLines.map(s => {
      if (s.id !== sewingId) return s;
      // When switching seamType without explicit fold/strength/gather overrides, adopt that seam type's defaults
      if (patch.seamType && patch.seamType !== s.seamType) {
        const spec = SEAM_TYPE_SPECS[patch.seamType];
        const autoPress: Pattern2DSeamPress =
          patch.seamPress ??
          (patch.seamType === 'turned' || patch.seamType === 'piped-welted' || patch.seamType === 'french'
            ? 'ridge'
            : patch.seamType === 'flat-felled'
              ? 'open'
              : 'flat');
        return {
          ...s,
          seamType: patch.seamType,
          strength: patch.strength ?? spec.defaultStrength,
          foldAngleDeg: patch.foldAngleDeg ?? spec.defaultFoldAngleDeg,
          foldStrength: patch.foldStrength ?? spec.defaultFoldStrength,
          gatherRatioPct: patch.gatherRatioPct ?? spec.defaultGatherRatioPct,
          seamPress: autoPress,
          ...(patch.stayTape !== undefined ? { stayTape: patch.stayTape } : {}),
          ...(patch.puckering !== undefined ? { puckering: patch.puckering } : {}),
          ...(patch.reversed !== undefined ? { reversed: patch.reversed } : {}),
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.stitchStyle !== undefined ? { stitchStyle: patch.stitchStyle } : {}),
          ...(patch.threadColorHex !== undefined ? { threadColorHex: patch.threadColorHex } : {}),
          ...(patch.stitchLengthMm !== undefined ? { stitchLengthMm: patch.stitchLengthMm } : {}),
          ...(patch.stitchWidthMm !== undefined ? { stitchWidthMm: patch.stitchWidthMm } : {})
        };
      }
      return { ...s, ...patch };
    })
  };
}

/**
 * CLO3D 1-Click Stay Tape: reinforces structural load-bearing seams (shoulders, waistbands,
 * waist joins, zippers, and armholes) with non-stretch twill tape so seams never sag or distort.
 */
export function autoApplyStayTapeToStructuralSeams(doc: Pattern2DDocument): Pattern2DDocument {
  const structuralRe = /(shoulder|waist|zipper|armhole|fly|rise|collar|neck)/i;
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: doc.sewingLines.map(s => {
      const isStructural = structuralRe.test(s.label) || structuralRe.test(s.id);
      if (!isStructural) return s;
      return {
        ...s,
        stayTape: true,
        strength: Math.max(96, s.strength ?? 96),
        seamPress: s.seamPress ?? 'flat'
      };
    })
  };
}

/** Updates sewing strength (0..100) across every sewing line in the garment simultaneously. */
export function updateAllPattern2DSewingStrength(
  doc: Pattern2DDocument,
  strength: number
): Pattern2DDocument {
  const clamped = Math.max(0, Math.min(100, Math.round(strength)));
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: doc.sewingLines.map(s => ({ ...s, strength: clamped }))
  };
}

export function deletePattern2DSewingLine(
  doc: Pattern2DDocument,
  sewingId: string
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    sewingLines: doc.sewingLines.filter(s => s.id !== sewingId)
  };
}

/** Sets or updates elastic/fold/contact-grip finishing on a specific 2D piece edge. */
export function setPattern2DEdgeFinish(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number,
  finish: Pattern2DEdgeFinish | null
): Pattern2DDocument {
  return {
    ...doc,
    version: doc.version + 1,
    pieces: doc.pieces.map(piece => {
      if (piece.id !== pieceId) return piece;
      const n = piece.vertices.length;
      if (n < 3) return piece;
      const idx = ((edgeIndex % n) + n) % n;
      const nextFinishes: Record<number, Pattern2DEdgeFinish> = { ...(piece.edgeFinishes ?? {}) };
      if (!finish || (finish.preset === 'none' && !finish.elasticEnabled && !finish.foldEnabled && finish.contactGrip <= 0)) {
        delete nextFinishes[idx];
      } else {
        nextFinishes[idx] = {
          preset: finish.preset,
          elasticEnabled: Boolean(finish.elasticEnabled),
          elasticRatioPct: Math.max(55, Math.min(100, Math.round(finish.elasticRatioPct))),
          elasticStrength: Math.max(0, Math.min(100, Math.round(finish.elasticStrength))),
          foldEnabled: Boolean(finish.foldEnabled),
          foldAngleDeg: Math.max(0, Math.min(360, Math.round(finish.foldAngleDeg))),
          foldStrength: Math.max(0, Math.min(100, Math.round(finish.foldStrength))),
          foldWidthMm: Math.max(5, Math.min(40, Math.round(finish.foldWidthMm))),
          contactGrip: Math.max(0, Math.min(100, Math.round(finish.contactGrip)))
        };
      }
      return {
        ...piece,
        edgeFinishes: Object.keys(nextFinishes).length > 0 ? nextFinishes : undefined
      };
    })
  };
}

/** Applies a named CLO3D contact-point / hem edge finish preset to a piece edge. */
export function applyPattern2DEdgeFinishPreset(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number,
  preset: Pattern2DEdgeFinishPreset
): Pattern2DDocument {
  if (preset === 'none') {
    return setPattern2DEdgeFinish(doc, pieceId, edgeIndex, null);
  }
  const spec = EDGE_FINISH_PRESETS[preset];
  return setPattern2DEdgeFinish(doc, pieceId, edgeIndex, { ...spec.finish });
}

export function clearPattern2DEdgeFinish(
  doc: Pattern2DDocument,
  pieceId: string,
  edgeIndex: number
): Pattern2DDocument {
  return setPattern2DEdgeFinish(doc, pieceId, edgeIndex, null);
}

/**
 * Automatically detects open (unsewn) anatomical contact-point edges across all pieces —
 * Necklines, Wrist/Hand Cuffs, Waist/Hip Openings, Ankle/Foot Cuffs, and Skirt/Bodice Hems —
 * and applies authentic elastic/folding finishes so the garment holds naturally via physics.
 */
export function autoApplyContactEdgeFinishes(doc: Pattern2DDocument): Pattern2DDocument {
  const sewnKeys = new Set<string>();
  for (const s of doc.sewingLines) {
    sewnKeys.add(`${s.a.pieceId}:${s.a.edgeIndex}`);
    sewnKeys.add(`${s.b.pieceId}:${s.b.edgeIndex}`);
  }

  let nextDoc = doc;
  for (const piece of doc.pieces) {
    const n = piece.vertices.length;
    if (n < 3) continue;
    const bounds = getPieceLocalBoundsCm(piece);
    const h = Math.max(1, bounds.height);
    const w = Math.max(1, bounds.width);

    for (let eIdx = 0; eIdx < n; eIdx++) {
      if (sewnKeys.has(`${piece.id}:${eIdx}`)) continue;
      const a = piece.vertices[eIdx];
      const b = piece.vertices[(eIdx + 1) % n];
      const midY = (a.y + b.y) * 0.5;
      const yNorm = (midY - bounds.minY) / h;
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      const isHorizontalish = dx >= dy * 0.65 && dx >= w * 0.14;
      if (!isHorizontalish) continue;

      const z = piece.arrangementZone;
      // Top opening
      if (yNorm <= 0.18) {
        if (
          z === 'neck-band' ||
          z === 'bodice-front' ||
          z === 'bodice-back' ||
          z === 'bodice-back-left' ||
          z === 'bodice-back-right' ||
          z === 'jacket-back'
        ) {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'neck-band');
        } else if (
          z === 'waistband-front' ||
          z === 'waistband-back' ||
          z === 'skirt-front' ||
          z === 'skirt-back' ||
          z === 'skirt-back-left' ||
          z === 'skirt-back-right' ||
          z === 'leg-front-left' ||
          z === 'leg-front-right' ||
          z === 'leg-back-left' ||
          z === 'leg-back-right'
        ) {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'waist-hip-elastic');
        }
      } else if (yNorm >= 0.82) {
        // Bottom opening (Wrist cuff, Ankle cuff, Waist rib band, or Folded Hem)
        if (z === 'cuff-left' || z === 'cuff-right' || z === 'sleeve-left' || z === 'sleeve-right') {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'wrist-cuff');
        } else if (
          z === 'ankle-left' ||
          z === 'ankle-right' ||
          z === 'leg-front-left' ||
          z === 'leg-front-right' ||
          z === 'leg-back-left' ||
          z === 'leg-back-right'
        ) {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'ankle-foot-cuff');
        } else if (z === 'waistband-front' || z === 'waistband-back') {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'waist-hip-elastic');
        } else {
          nextDoc = applyPattern2DEdgeFinishPreset(nextDoc, piece.id, eIdx, 'folded-hem');
        }
      }
    }
  }
  return nextDoc;
}

// ─── ANATOMICAL CONTACT BAND TOOLS (WAISTBAND, NECK, HANDS/WRISTS, FEET/ANKLES) ────

export type AnatomicalBandZone = 'waist' | 'neck' | 'hands' | 'feet';

export interface AnatomicalBandZoneSpec {
  readonly id: AnatomicalBandZone;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultPreset: Exclude<Pattern2DEdgeFinishPreset, 'none'>;
  readonly description: string;
  readonly defaultWidthMm: number;
}

export const ANATOMICAL_BAND_SPECS: Readonly<Record<AnatomicalBandZone, AnatomicalBandZoneSpec>> = {
  waist: {
    id: 'waist',
    label: 'Waistband',
    shortLabel: 'Waist',
    defaultPreset: 'waist-hip-elastic',
    description: 'Contoured waistband elastic cinch, stay-tape hoop lock & skin friction hold',
    defaultWidthMm: 28
  },
  neck: {
    id: 'neck',
    label: 'Neckline Band',
    shortLabel: 'Neck',
    defaultPreset: 'neck-band',
    description: 'Ribbed neckband / bias facing retention & collarbone contact hold',
    defaultWidthMm: 16
  },
  hands: {
    id: 'hands',
    label: 'Hand / Wrist Cuffs',
    shortLabel: 'Hands',
    defaultPreset: 'wrist-cuff',
    description: 'Sleeve wrist cuff gather, folded facing & forearm contact grip',
    defaultWidthMm: 22
  },
  feet: {
    id: 'feet',
    label: 'Foot / Ankle Cuffs',
    shortLabel: 'Feet',
    defaultPreset: 'ankle-foot-cuff',
    description: 'Trouser / jogger ankle elastic cuff, turn-up hem fold & ankle grip',
    defaultWidthMm: 24
  }
};

export interface AnatomicalBandEdgeRef {
  readonly pieceId: string;
  readonly edgeIndex: number;
}

export interface AnatomicalBandSummary {
  readonly zone: AnatomicalBandZone;
  readonly edgeCount: number;
  readonly activeEdgeCount: number;
  readonly enabled: boolean;
  readonly stayTapeEnabled: boolean;
  readonly hasDedicatedBand: boolean;
  readonly finish: Pattern2DEdgeFinish;
  readonly edges: ReadonlyArray<AnatomicalBandEdgeRef>;
}

export interface AnatomicalBandPhysicsPatch {
  readonly enabled?: boolean;
  readonly elasticEnabled?: boolean;
  readonly elasticRatioPct?: number;
  readonly elasticStrength?: number;
  readonly foldEnabled?: boolean;
  readonly foldAngleDeg?: number;
  readonly foldStrength?: number;
  readonly foldWidthMm?: number;
  readonly contactGrip?: number;
  readonly stayTape?: boolean;
}

function findAnatomicalBandEdges(
  doc: Pattern2DDocument,
  zone: AnatomicalBandZone
): AnatomicalBandEdgeRef[] {
  const sewnKeys = new Set<string>();
  const waistSeamEdgeKeys = new Set<string>();
  for (const s of doc.sewingLines) {
    const keyA = `${s.a.pieceId}:${s.a.edgeIndex}`;
    const keyB = `${s.b.pieceId}:${s.b.edgeIndex}`;
    sewnKeys.add(keyA);
    sewnKeys.add(keyB);
    if (/(waist|wb)/i.test(s.label) || /(waist|wb)/i.test(s.id)) {
      waistSeamEdgeKeys.add(keyA);
      waistSeamEdgeKeys.add(keyB);
    }
  }

  const refs: AnatomicalBandEdgeRef[] = [];
  const seen = new Set<string>();
  const pushUnique = (pieceId: string, edgeIndex: number) => {
    const k = `${pieceId}:${edgeIndex}`;
    if (seen.has(k)) return;
    seen.add(k);
    refs.push({ pieceId, edgeIndex });
  };

  const hasDedicatedWaistband = doc.pieces.some(
    p => p.arrangementZone === 'waistband-front' || p.arrangementZone === 'waistband-back'
  );
  const hasDedicatedNeckBand = doc.pieces.some(p => p.arrangementZone === 'neck-band');
  const hasDedicatedWristCuffs = doc.pieces.some(
    p => p.arrangementZone === 'cuff-left' || p.arrangementZone === 'cuff-right'
  );
  const hasDedicatedAnkleCuffs = doc.pieces.some(
    p => p.arrangementZone === 'ankle-left' || p.arrangementZone === 'ankle-right'
  );

  for (const piece of doc.pieces) {
    const n = piece.vertices.length;
    if (n < 3) continue;
    const bounds = getPieceLocalBoundsCm(piece);
    const h = Math.max(1, bounds.height);
    const w = Math.max(1, bounds.width);
    const z = piece.arrangementZone;

    for (let eIdx = 0; eIdx < n; eIdx++) {
      const a = piece.vertices[eIdx];
      const b = piece.vertices[(eIdx + 1) % n];
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const xNorm = (midX - bounds.minX) / w;
      const yNorm = (midY - bounds.minY) / h;
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      const isHorizontalish = dx >= dy * 0.55 && dx >= w * 0.14;
      const isSewn = sewnKeys.has(`${piece.id}:${eIdx}`);

      if (zone === 'waist') {
        if (z === 'waistband-front' || z === 'waistband-back') {
          if (isHorizontalish && (yNorm <= 0.3 || yNorm >= 0.7)) {
            pushUnique(piece.id, eIdx);
          }
        } else if (
          !hasDedicatedWaistband &&
          (z === 'skirt-front' ||
            z === 'skirt-back' ||
            z === 'skirt-back-left' ||
            z === 'skirt-back-right' ||
            z === 'leg-front-left' ||
            z === 'leg-front-right' ||
            z === 'leg-back-left' ||
            z === 'leg-back-right')
        ) {
          if (isHorizontalish && yNorm <= 0.22) {
            pushUnique(piece.id, eIdx);
          }
        } else if (
          !hasDedicatedWaistband &&
          waistSeamEdgeKeys.has(`${piece.id}:${eIdx}`) &&
          isHorizontalish
        ) {
          pushUnique(piece.id, eIdx);
        } else if (
          !hasDedicatedWaistband &&
          (z === 'bodice-front' ||
            z === 'bodice-back' ||
            z === 'bodice-back-left' ||
            z === 'bodice-back-right' ||
            z === 'jacket-back' ||
            z === 'jacket-front-left' ||
            z === 'jacket-front-right') &&
          !isSewn &&
          isHorizontalish &&
          yNorm >= 0.84
        ) {
          pushUnique(piece.id, eIdx);
        }
      } else if (zone === 'neck') {
        if (z === 'neck-band') {
          if (isHorizontalish && (yNorm <= 0.3 || yNorm >= 0.7)) {
            pushUnique(piece.id, eIdx);
          }
        } else if (
          !hasDedicatedNeckBand &&
          (z === 'bodice-front' ||
            z === 'bodice-back' ||
            z === 'bodice-back-left' ||
            z === 'bodice-back-right' ||
            z === 'jacket-back' ||
            z === 'jacket-front-left' ||
            z === 'jacket-front-right')
        ) {
          if (!isSewn && yNorm <= 0.32 && xNorm >= 0.14 && xNorm <= 0.86 && dx >= dy * 0.25) {
            pushUnique(piece.id, eIdx);
          }
        }
      } else if (zone === 'hands') {
        if (z === 'cuff-left' || z === 'cuff-right') {
          if (isHorizontalish && (yNorm <= 0.3 || yNorm >= 0.7)) {
            pushUnique(piece.id, eIdx);
          }
        } else if (!hasDedicatedWristCuffs && (z === 'sleeve-left' || z === 'sleeve-right')) {
          if (isHorizontalish && yNorm >= 0.76) {
            pushUnique(piece.id, eIdx);
          }
        }
      } else if (zone === 'feet') {
        if (z === 'ankle-left' || z === 'ankle-right') {
          if (isHorizontalish && (yNorm <= 0.3 || yNorm >= 0.7)) {
            pushUnique(piece.id, eIdx);
          }
        } else if (
          !hasDedicatedAnkleCuffs &&
          (z === 'leg-front-left' ||
            z === 'leg-front-right' ||
            z === 'leg-back-left' ||
            z === 'leg-back-right')
        ) {
          if (isHorizontalish && yNorm >= 0.78) {
            pushUnique(piece.id, eIdx);
          }
        }
      }
    }
  }

  return refs;
}

/**
 * Inspects the 4 anatomical contact zones (Waistband, Neck, Hands/Wrists, Feet/Ankles) on a
 * 2D pattern document so both the 3D Studio dock and 2D Pattern Editor stay cleanly in sync.
 */
export function inspectAnatomicalContactBands(
  doc: Pattern2DDocument
): Readonly<Record<AnatomicalBandZone, AnatomicalBandSummary>> {
  const zones: readonly AnatomicalBandZone[] = ['waist', 'neck', 'hands', 'feet'];
  const pieceMap = new Map<string, Pattern2DPiece>();
  for (const p of doc.pieces) pieceMap.set(p.id, p);

  const out = {} as Record<AnatomicalBandZone, AnatomicalBandSummary>;

  for (const zone of zones) {
    const spec = ANATOMICAL_BAND_SPECS[zone];
    const edges = findAnatomicalBandEdges(doc, zone);
    const defaultFinish: Pattern2DEdgeFinish = {
      ...EDGE_FINISH_PRESETS[spec.defaultPreset].finish,
      foldWidthMm: spec.defaultWidthMm
    };

    let activeCount = 0;
    let sumElasticRatio = 0;
    let sumElasticStr = 0;
    let sumFoldAngle = 0;
    let sumFoldStr = 0;
    let sumFoldWidth = 0;
    let sumContactGrip = 0;
    let anyElastic = false;
    let anyFold = false;

    for (const ref of edges) {
      const f = pieceMap.get(ref.pieceId)?.edgeFinishes?.[ref.edgeIndex];
      if (!f || (f.preset === 'none' && !f.elasticEnabled && !f.foldEnabled && f.contactGrip <= 0)) {
        continue;
      }
      activeCount++;
      sumElasticRatio += f.elasticRatioPct;
      sumElasticStr += f.elasticStrength;
      sumFoldAngle += f.foldAngleDeg;
      sumFoldStr += f.foldStrength;
      sumFoldWidth += f.foldWidthMm;
      sumContactGrip += f.contactGrip;
      if (f.elasticEnabled) anyElastic = true;
      if (f.foldEnabled) anyFold = true;
    }

    const avgFinish: Pattern2DEdgeFinish =
      activeCount > 0
        ? {
            preset: spec.defaultPreset,
            elasticEnabled: anyElastic,
            elasticRatioPct: Math.round(sumElasticRatio / activeCount),
            elasticStrength: Math.round(sumElasticStr / activeCount),
            foldEnabled: anyFold,
            foldAngleDeg: Math.round(sumFoldAngle / activeCount),
            foldStrength: Math.round(sumFoldStr / activeCount),
            foldWidthMm: Math.round(sumFoldWidth / activeCount),
            contactGrip: Math.round(sumContactGrip / activeCount)
          }
        : defaultFinish;

    const stayTapeEnabled =
      zone === 'waist'
        ? doc.sewingLines.some(
            s => (/(waist|wb)/i.test(s.label) || /(waist|wb)/i.test(s.id)) && Boolean(s.stayTape)
          )
        : zone === 'neck'
          ? doc.sewingLines.some(
              s => (/(shoulder|neck|collar)/i.test(s.label) || /(shoulder|neck|collar)/i.test(s.id)) && Boolean(s.stayTape)
            )
          : false;

    const hasDedicatedBand =
      zone === 'waist'
        ? doc.pieces.some(p => p.arrangementZone === 'waistband-front' || p.arrangementZone === 'waistband-back')
        : zone === 'neck'
          ? doc.pieces.some(p => p.arrangementZone === 'neck-band')
          : zone === 'hands'
            ? doc.pieces.some(p => p.arrangementZone === 'cuff-left' || p.arrangementZone === 'cuff-right')
            : doc.pieces.some(p => p.arrangementZone === 'ankle-left' || p.arrangementZone === 'ankle-right');

    out[zone] = {
      zone,
      edgeCount: edges.length,
      activeEdgeCount: activeCount,
      enabled: activeCount > 0,
      stayTapeEnabled,
      hasDedicatedBand,
      finish: avgFinish,
      edges
    };
  }

  return out;
}

/**
 * Applies physical band settings (elastic cinch ratio, stiffness, fold crease, band width,
 * skin contact grip, and structural stay-tape) across all pattern edges in an anatomical zone.
 */
export function updateAnatomicalContactBand(
  doc: Pattern2DDocument,
  zone: AnatomicalBandZone,
  patch: AnatomicalBandPhysicsPatch
): Pattern2DDocument {
  const summary = inspectAnatomicalContactBands(doc)[zone];
  const spec = ANATOMICAL_BAND_SPECS[zone];
  if (summary.edges.length === 0) return doc;

  let nextDoc = doc;
  if (patch.enabled === false) {
    for (const ref of summary.edges) {
      nextDoc = setPattern2DEdgeFinish(nextDoc, ref.pieceId, ref.edgeIndex, null);
    }
    if (zone === 'waist' && patch.stayTape === false) {
      nextDoc = {
        ...nextDoc,
        version: nextDoc.version + 1,
        sewingLines: nextDoc.sewingLines.map(s =>
          /(waist|wb)/i.test(s.label) || /(waist|wb)/i.test(s.id) ? { ...s, stayTape: false } : s
        )
      };
    }
    return nextDoc;
  }

  const base = summary.finish;
  const nextFinish: Pattern2DEdgeFinish = {
    preset: spec.defaultPreset,
    elasticEnabled: patch.elasticEnabled ?? (patch.enabled ? true : base.elasticEnabled),
    elasticRatioPct: patch.elasticRatioPct ?? base.elasticRatioPct,
    elasticStrength: patch.elasticStrength ?? base.elasticStrength,
    foldEnabled: patch.foldEnabled ?? (patch.enabled ? true : base.foldEnabled),
    foldAngleDeg: patch.foldAngleDeg ?? base.foldAngleDeg,
    foldStrength: patch.foldStrength ?? base.foldStrength,
    foldWidthMm: patch.foldWidthMm ?? base.foldWidthMm,
    contactGrip: patch.contactGrip ?? base.contactGrip
  };

  for (const ref of summary.edges) {
    nextDoc = setPattern2DEdgeFinish(nextDoc, ref.pieceId, ref.edgeIndex, nextFinish);
  }

  // Sync structural stay tape on Waistband / Neck-Shoulder seams when requested
  if (zone === 'waist' && (patch.stayTape !== undefined || patch.enabled === true)) {
    const wantTape = patch.stayTape ?? true;
    nextDoc = {
      ...nextDoc,
      version: nextDoc.version + 1,
      sewingLines: nextDoc.sewingLines.map(s =>
        /(waist|wb)/i.test(s.label) || /(waist|wb)/i.test(s.id)
          ? { ...s, stayTape: wantTape, strength: wantTape ? Math.max(96, s.strength ?? 96) : s.strength }
          : s
      )
    };
  } else if (zone === 'neck' && patch.stayTape !== undefined) {
    const wantTape = patch.stayTape;
    nextDoc = {
      ...nextDoc,
      version: nextDoc.version + 1,
      sewingLines: nextDoc.sewingLines.map(s =>
        /(shoulder|neck|collar)/i.test(s.label) || /(shoulder|neck|collar)/i.test(s.id)
          ? { ...s, stayTape: wantTape, strength: wantTape ? Math.max(96, s.strength ?? 96) : s.strength }
          : s
      )
    };
  }

  return nextDoc;
}

// ─── DETAILED TAILORED 2D GARMENT PATTERN LIBRARY (CLO3D BLOCKS) ───────────────────

function makeVerts(coords: readonly (readonly [number, number])[]): Pattern2DVertex[] {
  return coords.map(([x, y], idx) => ({
    id: `v${idx}`,
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2))
  }));
}

/**
 * Generates an anatomically drafted, multi-panel 2D Pattern Document with true contoured waist/hip/armscye
 * Bezier curves and CLO3D color-coded sewing lines for every garment archetype.
 */
export function buildTailored2DPatternDocument(
  archetype: Exclude<GarmentArchetypeId, 'auto'>,
  measurements: BodyMeasurements,
  construction: GarmentConstructionOverride
): Pattern2DDocument {
  const waistCm = Math.max(54, Math.min(130, measurements.waist || 70));
  const hipCm = Math.max(74, Math.min(152, measurements.lowHip || 96));
  const bustCm = Math.max(72, Math.min(144, measurements.bust || 90));
  const heightCm = Math.max(148, Math.min(204, measurements.height || 170));
  const waistToHipCm = Math.max(15, Math.min(27, measurements.waistToHip || 20));
  const acrossBackCm = Math.max(32, Math.min(56, measurements.acrossBack || 37));
  const backWaistCm = Math.max(36, Math.min(48, measurements.backWaistLength || 41));
  const skirtLenCm = Math.max(
    34,
    Math.min(96, (measurements.skirtLength || 60) + (construction.hemDeltaCm || 0))
  );
  const flare = Math.max(0.55, Math.min(1.85, construction.flareScale || 1.0));
  const easeCm = Math.max(-2, Math.min(8, construction.fitEaseCm || 0));
  const bicepCm = Math.max(22, Math.min(46, measurements.bicepsCircumference || 28));
  const bicepDeltaHalf = (bicepCm - 28) * 0.5;
  const armLenScale = Math.max(0.84, Math.min(1.22, (measurements.sleeveLength || 59) / 59));

  // 0. UNDERWEAR & BASE LAYER GARMENTS (Layer 0 — Skin-Tight Stretch Foundations That Fit All Avatars!)
  if (
    archetype === 'bralette-briefs' ||
    archetype === 'sports-bra-shorts' ||
    archetype === 'boxer-briefs' ||
    archetype === 'bodysuit-base' ||
    archetype === 'lace-lingerie'
  ) {
    const isBraletteSet = archetype === 'bralette-briefs';
    const isLingerieSet = archetype === 'lace-lingerie';
    const isSportsSet = archetype === 'sports-bra-shorts';
    const isBoxers = archetype === 'boxer-briefs';
    const isBodysuit = archetype === 'bodysuit-base';

    const pieces: Pattern2DPiece[] = [];
    const sewingLines: Pattern2DSewingLine[] = [];

    // Shared snug contoured lower-body brief / boyshort / boxer-brief / cheeky lingerie builder (zero crossed seams!)
    // Uses genuine negative compression stretch ease so underwear hugs hips/waist/thighs tightly and indents soft tissue!
    const waistQuarter = Math.max(11.2, (waistCm * (isLingerieSet ? 0.80 : isBoxers ? 0.85 : 0.86) + easeCm * 0.12) * 0.25);
    const hipQuarter = Math.max(14.8, (hipCm * (isLingerieSet ? 0.84 : isBoxers ? 0.89 : 0.90) + easeCm * 0.15) * 0.25);
    const wbHeightCm = isBoxers ? 4.2 : isSportsSet ? 3.8 : isLingerieSet ? 2.4 : 2.8;
    const crotchDrop = Math.max(19.5, Math.min(25.5, waistToHipCm * 1.12));
    const legLen = isBoxers
      ? Math.max(33.5, crotchDrop + 13.0)
      : isSportsSet
        ? Math.max(26, crotchDrop + 6.5)
        : isLingerieSet
          ? Math.max(22.8, crotchDrop + 2.8)
          : Math.max(23.5, crotchDrop + 3.8);
    const hemHalf = isBoxers
      ? Math.max(9.8, hipQuarter * 0.46)
      : isSportsSet
        ? Math.max(10.2, hipQuarter * 0.50)
        : isLingerieSet
          ? Math.max(7.8, hipQuarter * 0.39)
          : Math.max(8.4, hipQuarter * 0.42);
    const frontExt = isBoxers ? 2.0 : 1.8;
    const backExt = isBoxers ? 3.2 : 2.8;
    const baseFill = isLingerieSet
      ? '#181420'
      : isBraletteSet
        ? '#2C2A32'
        : isSportsSet
          ? '#334155'
          : isBoxers
            ? '#27303F'
            : '#3B2F2F';
    const bandFill = isBoxers ? '#1E2430' : baseFill;

    const makeBriefFront = (
      id: string,
      name: string,
      code: string,
      boardX: number,
      isAvatarLeft: boolean
    ): Pattern2DPiece => {
      const ox = isAvatarLeft ? hipQuarter + frontExt + 3 : 3;
      const outerLegInset = isBoxers ? 2.0 : isSportsSet ? 1.6 : 1.3;
      const outerHipY = isBoxers ? crotchDrop * 0.78 : isSportsSet ? crotchDrop * 0.72 : crotchDrop * 0.76;
      const legWidth = isBoxers
        ? Math.max(hemHalf, hipQuarter - outerLegInset - 0.5)
        : Math.max(hemHalf, hipQuarter - outerLegInset + 0.8);
      const verts = !isAvatarLeft
        ? makeVerts([
            [ox, 0],
            [ox + waistQuarter, 0.7],
            [ox + hipQuarter * 0.94, crotchDrop * 0.72],
            [ox + hipQuarter * 0.94 + frontExt, crotchDrop],
            [ox + outerLegInset + legWidth, legLen],
            [ox + outerLegInset, legLen],
            [ox - 0.1, outerHipY]
          ])
        : makeVerts([
            [ox - waistQuarter, 0.7],
            [ox, 0],
            [ox + 0.1, outerHipY],
            [ox - outerLegInset, legLen],
            [ox - outerLegInset - legWidth, legLen],
            [ox - hipQuarter * 0.94 - frontExt, crotchDrop],
            [ox - hipQuarter * 0.94, crotchDrop * 0.72]
          ]);
      return {
        id,
        name,
        code,
        fillHex: baseFill,
        boardX,
        boardY: isBodysuit ? 54 : 18,
        vertices: verts,
        edgeCurves: !isAvatarLeft
          ? {
              2: { cpX: ox + hipQuarter * 0.94 + 0.5, cpY: crotchDrop * 0.94 },
              4: {
                cpX: ox + outerLegInset + legWidth * 0.5,
                cpY: legLen - (isLingerieSet || isBraletteSet || isBodysuit ? 0.45 : 0.3)
              },
              6: { cpX: ox - 0.3, cpY: outerHipY * 0.5 }
            }
          : {
              1: { cpX: ox + 0.3, cpY: outerHipY * 0.5 },
              3: {
                cpX: ox - outerLegInset - legWidth * 0.5,
                cpY: legLen - (isLingerieSet || isBraletteSet || isBodysuit ? 0.45 : 0.3)
              },
              5: { cpX: ox - hipQuarter * 0.94 - 0.5, cpY: crotchDrop * 0.94 }
            },
        arrangementZone: isAvatarLeft ? 'leg-front-left' : 'leg-front-right',
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          // Closed-loop thigh elastic band (uses ankle-foot-cuff hoop zone so each leg tube hugs & indents its thigh tightly!)
          [isAvatarLeft ? 3 : 4]: {
            ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish,
            elasticEnabled: true,
            elasticRatioPct: isLingerieSet ? 82 : isBoxers ? 83 : isSportsSet ? 86 : 91,
            elasticStrength: isLingerieSet ? 99 : 97,
            contactGrip: 100
          }
        }
      };
    };

    const makeBriefBack = (
      id: string,
      name: string,
      code: string,
      boardX: number,
      isAvatarLeft: boolean
    ): Pattern2DPiece => {
      const ox = isAvatarLeft ? 3 : hipQuarter + backExt + 3;
      const outerLegInset = isBoxers ? 2.0 : isSportsSet ? 1.6 : 1.3;
      const outerHipY = isBoxers ? crotchDrop * 0.78 : isSportsSet ? crotchDrop * 0.72 : crotchDrop * 0.76;
      const legWidth = isBoxers
        ? Math.max(hemHalf + 0.4, hipQuarter - outerLegInset)
        : Math.max(hemHalf + 0.5, hipQuarter - outerLegInset + 1.3);
      const verts = isAvatarLeft
        ? makeVerts([
            [ox, 0.4],
            [ox + waistQuarter + 0.8, -0.6],
            [ox + hipQuarter * 0.96 + 0.8, crotchDrop * 0.72],
            [ox + hipQuarter * 0.96 + backExt, crotchDrop + 0.6],
            [ox + outerLegInset + legWidth, legLen],
            [ox + outerLegInset, legLen],
            [ox - 0.1, outerHipY]
          ])
        : makeVerts([
            [ox - waistQuarter - 0.8, -0.6],
            [ox, 0.4],
            [ox + 0.1, outerHipY],
            [ox - outerLegInset, legLen],
            [ox - outerLegInset - legWidth, legLen],
            [ox - hipQuarter * 0.96 - backExt, crotchDrop + 0.6],
            [ox - hipQuarter * 0.96 - 0.8, crotchDrop * 0.72]
          ]);
      return {
        id,
        name,
        code,
        fillHex: baseFill,
        boardX,
        boardY: isBodysuit ? 54 : 18,
        vertices: verts,
        edgeCurves: isAvatarLeft
          ? {
              2: { cpX: ox + hipQuarter * 0.96 + 1.1, cpY: crotchDrop * 0.98 },
              4: {
                cpX: ox + outerLegInset + legWidth * 0.5,
                cpY: legLen - (isLingerieSet || isBraletteSet || isBodysuit ? 0.45 : 0.3)
              },
              6: { cpX: ox - 0.3, cpY: outerHipY * 0.5 }
            }
          : {
              1: { cpX: ox + 0.3, cpY: outerHipY * 0.5 },
              3: {
                cpX: ox - outerLegInset - legWidth * 0.5,
                cpY: legLen - (isLingerieSet || isBraletteSet || isBodysuit ? 0.45 : 0.3)
              },
              5: { cpX: ox - hipQuarter * 0.96 - 1.1, cpY: crotchDrop * 0.98 }
            },
        arrangementZone: isAvatarLeft ? 'leg-back-left' : 'leg-back-right',
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          [isAvatarLeft ? 4 : 3]: {
            ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish,
            elasticEnabled: true,
            elasticRatioPct: isLingerieSet ? 82 : isBoxers ? 83 : isSportsSet ? 86 : 91,
            elasticStrength: isLingerieSet ? 99 : 97,
            contactGrip: 100
          }
        }
      };
    };

    const uwFR = makeBriefFront('pat-uw-fr', 'Underwear Front Right', 'UW-FR', 6, false);
    const uwFL = makeBriefFront('pat-uw-fl', 'Underwear Front Left', 'UW-FL', 36, true);
    const uwBL = makeBriefBack('pat-uw-bl', 'Underwear Back Left', 'UW-BL', 68, true);
    const uwBR = makeBriefBack('pat-uw-br', 'Underwear Back Right', 'UW-BR', 100, false);

    const wbFrontW = Number((waistQuarter * 2).toFixed(1));
    const wbBackW = Number(((waistQuarter + 0.8) * 2).toFixed(1));
    const uwWbFront: Pattern2DPiece = {
      id: 'pat-uw-wb-f',
      name: 'Elastic Waistband Front',
      code: 'UW-WBF',
      fillHex: isBraletteSet ? '#222028' : bandFill,
      fabricId: isBraletteSet ? FSSE_BRALETTE_BAND_FABRIC_ID : undefined,
      boardX: 10,
      boardY: isBodysuit ? 48 : 8,
      vertices: makeVerts([
        [0, 0],
        [wbFrontW, 0],
        [wbFrontW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        0: { cpX: wbFrontW * 0.5, cpY: 0.9 },
        2: { cpX: wbFrontW * 0.5, cpY: wbHeightCm + 0.9 }
      },
      arrangementZone: 'waistband-front',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 78,
          elasticStrength: 99,
          contactGrip: 100
        },
        2: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 82,
          elasticStrength: 97,
          contactGrip: 98
        }
      }
    };
    const uwWbBack: Pattern2DPiece = {
      id: 'pat-uw-wb-b',
      name: 'Elastic Waistband Back',
      code: 'UW-WBB',
      fillHex: isBraletteSet ? '#222028' : bandFill,
      fabricId: isBraletteSet ? FSSE_BRALETTE_BAND_FABRIC_ID : undefined,
      boardX: 72,
      boardY: isBodysuit ? 48 : 8,
      vertices: makeVerts([
        [0, 0],
        [wbBackW, 0],
        [wbBackW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        0: { cpX: wbBackW * 0.5, cpY: -0.4 },
        2: { cpX: wbBackW * 0.5, cpY: wbHeightCm - 0.4 }
      },
      arrangementZone: 'waistband-back',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 78,
          elasticStrength: 99,
          contactGrip: 100
        },
        2: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 82,
          elasticStrength: 97,
          contactGrip: 98
        }
      }
    };

    pieces.push(uwFR, uwFL, uwBL, uwBR, uwWbFront, uwWbBack);
    sewingLines.push(
      {
        id: 'sew-uw-cf-rise',
        label: 'Front Rise Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: uwFR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: uwFL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-cf-crotch',
        label: 'Front Gusset Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: uwFR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: uwFL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-cb-rise',
        label: 'Back Center Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: uwBL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-cb-crotch',
        label: 'Back Seat Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: uwBL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-l-hip',
        label: 'Left Side Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: uwFL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-l-out',
        label: 'Left Outer Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: uwFL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-l-in',
        label: 'Left Gusset Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: uwFL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-r-hip',
        label: 'Right Side Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: uwFR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-r-out',
        label: 'Right Outer Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: uwFR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-r-in',
        label: 'Right Gusset Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: uwFR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: uwBR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-fl',
        label: 'Waistband Front Left',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: uwWbFront.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: uwFL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-fr',
        label: 'Waistband Front Right',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: uwWbFront.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: uwFR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-br',
        label: 'Waistband Back Right',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: uwWbBack.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: uwBR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-bl',
        label: 'Waistband Back Left',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: uwWbBack.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: uwBL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-sl',
        label: 'Waistband Side Left',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: uwWbFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: uwWbBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-uw-wb-sr',
        label: 'Waistband Side Right',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: uwWbFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: uwWbBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    );

    // Upper piece for Bralette Set, Lace Lingerie Set, Sports Bra Set, or Seamless Bodysuit
    if (isBraletteSet || isLingerieSet) {
      // Real 2D-drafted V-Neck Bralette with sewn over-the-shoulder straps + contoured bust support
      // + snug closed-loop elastic underbust band & gentle flat-lying bindings so it stays locked while walking!
      const chestHalf = Math.max(19.0, (bustCm * 0.506 + easeCm * 0.16) * 0.5);
      const underbustHalf = Math.max(16.6, (waistCm * 0.30 + bustCm * 0.195 + easeCm * 0.10) * 0.5);
      const shoulderHalf = Math.max(14.6, Math.min(21.2, acrossBackCm * 0.42));
      const neckHalf = Math.max(7.2, Math.min(9.4, shoulderHalf * 0.48));
      const strapEndX = Math.min(shoulderHalf * 0.84, neckHalf + (isLingerieSet ? 3.2 : 4.0));
      const armholeDrop = Math.max(18.2, Math.min(22.6, (heightCm / 170) * 19.8));
      const braLen = Math.max(29.0, Math.min(35.0, (measurements.backWaistLength || 40) * (isLingerieSet ? 0.74 : 0.78)));
      const cxB = Math.max(chestHalf, shoulderHalf, underbustHalf) + 2;

      const braFront: Pattern2DPiece = {
        id: 'pat-bra-f',
        name: isLingerieSet ? 'Lace Plunge Bralette Front' : 'Bralette Front',
        code: isLingerieSet ? 'LG-F' : 'BR-F',
        fillHex: baseFill,
        boardX: 136,
        boardY: 6,
        vertices: makeVerts([
          [cxB - neckHalf, 0],
          [cxB + neckHalf, 0],
          [cxB + strapEndX, 2.2],
          [cxB + chestHalf, armholeDrop],
          [cxB + underbustHalf, braLen],
          [cxB - underbustHalf, braLen],
          [cxB - chestHalf, armholeDrop],
          [cxB - strapEndX, 2.2]
        ]),
        edgeCurves: {
          // Flattering, structurally sound V-neck plunge between the two contoured cups
          0: { cpX: cxB, cpY: Math.min(braLen * (isLingerieSet ? 0.50 : 0.42), armholeDrop * (isLingerieSet ? 0.72 : 0.64)) },
          2: { cpX: cxB + shoulderHalf * 0.66, cpY: armholeDrop * 0.72 },
          4: { cpX: cxB, cpY: braLen + 0.4 },
          6: { cpX: cxB - shoulderHalf * 0.66, cpY: armholeDrop * 0.72 }
        },
        arrangementZone: 'bodice-front',
        layerIndex: 0,
        anchorEdgeIndices: [1, 7],
        edgeFinishes: {
          // Gentle flat-lying bindings prevent cup gaping without shortening vertical straps
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 62, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 },
          4: {
            ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
            elasticRatioPct: 89,
            elasticStrength: 96,
            contactGrip: 100
          },
          6: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 }
        }
      };

      const braBack: Pattern2DPiece = {
        id: 'pat-bra-b',
        name: 'Bralette Back Band',
        code: 'BR-B',
        fillHex: baseFill,
        boardX: Number((136 + cxB * 2 + 10).toFixed(1)),
        boardY: 6,
        vertices: makeVerts([
          [cxB - neckHalf, 0],
          [cxB + neckHalf, 0],
          [cxB + strapEndX, 2.2],
          [cxB + chestHalf * 0.92, armholeDrop],
          [cxB + underbustHalf, braLen],
          [cxB - underbustHalf, braLen],
          [cxB - chestHalf * 0.92, armholeDrop],
          [cxB - strapEndX, 2.2]
        ]),
        edgeCurves: {
          // Low scooped bralette back
          0: { cpX: cxB, cpY: Math.min(braLen * 0.38, armholeDrop * 0.56) },
          2: { cpX: cxB + shoulderHalf * 0.62, cpY: armholeDrop * 0.70 },
          4: { cpX: cxB, cpY: braLen + 0.4 },
          6: { cpX: cxB - shoulderHalf * 0.62, cpY: armholeDrop * 0.70 }
        },
        arrangementZone: 'bodice-back',
        layerIndex: 0,
        anchorEdgeIndices: [1, 7],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 62, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 },
          4: {
            ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
            elasticRatioPct: 89,
            elasticStrength: 96,
            contactGrip: 100
          },
          6: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 }
        }
      };

      pieces.push(braFront, braBack);
      sewingLines.push(
        {
          id: 'sew-bra-sh-l',
          label: 'Bralette Left Shoulder Strap',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: braFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: braBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-bra-sh-r',
          label: 'Bralette Right Shoulder Strap',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[3],
          a: { pieceId: braFront.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          b: { pieceId: braBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-bra-side-l',
          label: 'Bralette Left Band Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: braFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: braBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-bra-side-r',
          label: 'Bralette Right Band Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: braFront.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          b: { pieceId: braBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        }
      );
    } else if (isSportsSet || isBodysuit) {
      const chestHalf = Math.max(19.0, (bustCm * 0.504 + easeCm * 0.16) * 0.5);
      const waistHalf = isBodysuit
        ? Math.max(15.2, (waistCm * 0.46 + easeCm * 0.12) * 0.5)
        : Math.max(16.6, (waistCm * 0.30 + bustCm * 0.19 + easeCm * 0.10) * 0.5);
      const shoulderHalf = Math.max(14.8, Math.min(22.0, acrossBackCm * 0.43));
      const neckHalf = Math.max(7.2, Math.min(9.5, shoulderHalf * 0.46));
      const armholeDrop = Math.max(18.0, Math.min(22.5, (heightCm / 170) * 19.6));
      const torsoLen = isBodysuit
        ? Math.max(36, Math.min(46, (measurements.backWaistLength || 40) - 1.0))
        : Math.max(29.8, Math.min(35.0, (measurements.backWaistLength || 40) * 0.78));
      const cxTop = Math.max(chestHalf, shoulderHalf, waistHalf) + 2;

      const topFront: Pattern2DPiece = {
        id: isBodysuit ? 'pat-bs-front' : 'pat-sbra-front',
        name: isBodysuit ? 'Bodysuit Front' : 'Sports Bra Front',
        code: isBodysuit ? 'BS-F' : 'SB-F',
        fillHex: baseFill,
        boardX: isBodysuit ? 10 : 136,
        boardY: 6,
        vertices: makeVerts([
          [cxTop - neckHalf, 0],
          [cxTop + neckHalf, 0],
          [cxTop + shoulderHalf * 0.84, 2.4],
          [cxTop + chestHalf, armholeDrop],
          [cxTop + waistHalf, torsoLen],
          [cxTop - waistHalf, torsoLen],
          [cxTop - chestHalf, armholeDrop],
          [cxTop - shoulderHalf * 0.84, 2.4]
        ]),
        edgeCurves: {
          0: { cpX: cxTop, cpY: isBodysuit ? 10.5 : 8.5 },
          2: { cpX: cxTop + shoulderHalf * 0.68, cpY: armholeDrop * 0.74 },
          6: { cpX: cxTop - shoulderHalf * 0.68, cpY: armholeDrop * 0.74 }
        },
        arrangementZone: 'bodice-front',
        layerIndex: 0,
        anchorEdgeIndices: [1, 7],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 62, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 },
          4: isBodysuit
            ? { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 91, elasticStrength: 92, contactGrip: 92 }
            : { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 89, elasticStrength: 96, contactGrip: 100 },
          6: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 }
        }
      };

      const topBack: Pattern2DPiece = {
        id: isBodysuit ? 'pat-bs-back' : 'pat-sbra-back',
        name: isBodysuit ? 'Bodysuit Back' : 'Sports Bra Back',
        code: isBodysuit ? 'BS-B' : 'SB-B',
        fillHex: baseFill,
        boardX: Number(((isBodysuit ? 10 : 136) + cxTop * 2 + 10).toFixed(1)),
        boardY: 6,
        vertices: makeVerts([
          [cxTop - neckHalf, 0],
          [cxTop + neckHalf, 0],
          [cxTop + shoulderHalf * 0.84, 2.4],
          [cxTop + chestHalf * 0.94, armholeDrop],
          [cxTop + waistHalf, torsoLen],
          [cxTop - waistHalf, torsoLen],
          [cxTop - chestHalf * 0.94, armholeDrop],
          [cxTop - shoulderHalf * 0.84, 2.4]
        ]),
        edgeCurves: {
          0: { cpX: cxTop, cpY: isBodysuit ? 8.2 : 6.0 },
          2: { cpX: cxTop + shoulderHalf * 0.62, cpY: armholeDrop * 0.72 },
          6: { cpX: cxTop - shoulderHalf * 0.62, cpY: armholeDrop * 0.72 }
        },
        arrangementZone: 'bodice-back',
        layerIndex: 0,
        anchorEdgeIndices: [1, 7],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 62, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 },
          4: isBodysuit
            ? { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 91, elasticStrength: 92, contactGrip: 92 }
            : { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 89, elasticStrength: 96, contactGrip: 100 },
          6: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticEnabled: true, elasticRatioPct: 98, elasticStrength: 66, contactGrip: 88 }
        }
      };

      pieces.push(topFront, topBack);
      sewingLines.push(
        {
          id: 'sew-uw-top-sh-l',
          label: 'Left Shoulder Strap',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: topFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: topBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-uw-top-sh-r',
          label: 'Right Shoulder Strap',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[3],
          a: { pieceId: topFront.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          b: { pieceId: topBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-uw-top-side-l',
          label: 'Left Torso Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: topFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: topBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          seamPress: 'flat'
        },
        {
          id: 'sew-uw-top-side-r',
          label: 'Right Torso Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: topFront.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          b: { pieceId: topBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          seamPress: 'flat'
        }
      );

      // For Seamless Bodysuit: stitch upper torso directly into the waistband top edge for a 1-piece silhouette!
      if (isBodysuit) {
        sewingLines.push(
          {
            id: 'sew-bs-waist-f',
            label: 'Bodysuit Front Waist Join',
            kind: 'segment',
            colorHex: CLO_SEWING_PALETTE[4],
            a: { pieceId: topFront.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
            b: { pieceId: uwWbFront.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
            reversed: true,
            seamType: 'overlock-stretch',
            foldAngleDeg: 180,
            strength: 99,
            stayTape: true,
            seamPress: 'flat'
          },
          {
            id: 'sew-bs-waist-b',
            label: 'Bodysuit Back Waist Join',
            kind: 'segment',
            colorHex: CLO_SEWING_PALETTE[5],
            a: { pieceId: topBack.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
            b: { pieceId: uwWbBack.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
            reversed: true,
            seamType: 'overlock-stretch',
            foldAngleDeg: 180,
            strength: 99,
            stayTape: true,
            seamPress: 'flat'
          }
        );
      }
    }

    const boxerFeatures: Pattern2DGarmentFeature[] | undefined = isBoxers
      ? [
          {
            id: 'feat-boxer-fly-btns',
            kind: 'button-row',
            label: 'Front Fly Sculpted Buttons',
            pieceId: uwFR.id,
            sewingId: 'sew-uw-cf-rise',
            openRatio: 0,
            localX: Number((3 + waistQuarter).toFixed(1)),
            localY: 2.5,
            localX2: Number((3 + waistQuarter).toFixed(1)),
            localY2: 9.0,
            count: 2,
            sizeMm: 11,
            shankMm: 0.5,
            finish: 'pearl',
            colorHex: '#F2ECE0'
          }
        ]
      : undefined;

    const boxerInternalLines: Pattern2DInternalLine[] | undefined = isBoxers
      ? [
          {
            id: 'il-boxer-pouch-f',
            kind: 'stitch',
            label: 'Contoured Fly Topstitch',
            pieceId: uwFR.id,
            x1: Number((3 + waistQuarter - 2.6).toFixed(1)),
            y1: 1.0,
            x2: Number((3 + hipQuarter * 0.94 - 2.4).toFixed(1)),
            y2: Number((crotchDrop * 0.66).toFixed(1)),
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 2.8,
            colorHex: '#94A3B8'
          },
          {
            id: 'il-boxer-wb-f',
            kind: 'stitch',
            label: 'Elastic Waistband Channel Stitch',
            pieceId: uwWbFront.id,
            x1: 0.6,
            y1: Number((wbHeightCm * 0.5).toFixed(1)),
            x2: Number((wbFrontW - 0.6).toFixed(1)),
            y2: Number((wbHeightCm * 0.5).toFixed(1)),
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 2.8,
            colorHex: '#94A3B8'
          }
        ]
      : undefined;

    return {
      version: 1,
      archetypeId: archetype,
      pieces,
      sewingLines,
      features: boxerFeatures,
      internalLines: boxerInternalLines
    };
  }

  // 0B. THIGH-HIGH SHEER STOCKINGS (Layer 0 — 40-Denier Stretch Hosiery Leg Tubes with Silicone Grip Cuff!)
  //     Drafted as 4 anatomically contoured leg panels (Left/Right × Front/Back) with negative stretch ease,
  //     closed-loop silicone-grip upper-thigh elastic cuff (drives live Boussinesq skindentation + Coulomb stay-up),
  //     and zero inter-leg crossing!
  if (archetype === 'thigh-stockings') {
    const heightM = Math.max(1.45, Math.min(2.05, heightCm / 100));
    const stockingTopY = Number((heightM * 0.435).toFixed(3));
    const stockingLenCm = Math.max(44, Math.min(68, Math.round(heightCm * 0.342)));
    const thighScale = Math.max(0.82, Math.min(1.38, hipCm / 94));
    // True negative-ease circular-knit nylon hosiery taper: tight squeezing thigh welt + second-skin leg sleeve
    // drafted ~14–22% smaller than leg circumference so elastane stretches taut flush onto thigh/knee/calf/ankle
    // with zero loose side-seam fins and organic overhanging flesh pillow right above the cuff!
    const thighHalf = Number((17.6 * thighScale).toFixed(1));
    const kneeHalf = Number((13.8 * thighScale).toFixed(1));
    const calfHalf = Number((13.0 * thighScale).toFixed(1));
    const ankleHalf = Number((9.8 * thighScale).toFixed(1));
    const yKnee = Number((stockingLenCm * 0.41).toFixed(1));
    const yCalf = Number((stockingLenCm * 0.63).toFixed(1));
    const cx = Number((thighHalf * 0.5 + 2.5).toFixed(1));
    const fillHex = '#0D0C14';

    const makeStockingPanel = (
      id: string,
      name: string,
      code: string,
      arrangementZone: Pattern2DPiece['arrangementZone'],
      boardX: number
    ): Pattern2DPiece => ({
      id,
      name,
      code,
      fillHex,
      boardX,
      boardY: 16,
      vertices: makeVerts([
        [cx - thighHalf * 0.5, 0],
        [cx + thighHalf * 0.5, 0],
        [cx + kneeHalf * 0.5, yKnee],
        [cx + calfHalf * 0.5, yCalf],
        [cx + ankleHalf * 0.5, stockingLenCm],
        [cx - ankleHalf * 0.5, stockingLenCm],
        [cx - calfHalf * 0.5, yCalf],
        [cx - kneeHalf * 0.5, yKnee]
      ]),
      edgeCurves: {
        // Sleek anatomical second-skin calf taper (zero baggy side-seam bulge!)
        2: { cpX: cx + calfHalf * 0.505, cpY: (yKnee + yCalf) * 0.52 },
        6: { cpX: cx - calfHalf * 0.505, cpY: (yKnee + yCalf) * 0.52 }
      },
      arrangementZone,
      customHeightM: stockingTopY,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        // Edge 0: Tight Lycra-elastane silicone-grip welt band squeezing deeply into soft thigh tissue
        0: {
          ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish,
          elasticEnabled: true,
          elasticRatioPct: 86,
          elasticStrength: 96,
          contactGrip: 100,
          foldEnabled: false,
          foldWidthMm: 24,
          foldStrength: 0
        },
        // Edge 4: Sleek knitted second-skin ankle cuff
        4: {
          ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish,
          elasticEnabled: true,
          elasticRatioPct: 92,
          elasticStrength: 88,
          contactGrip: 98
        }
      }
    });

    const stkFR = makeStockingPanel('pat-stk-fr', 'Stocking Right Front', 'STK-FR', 'leg-front-right', 8);
    const stkBR = makeStockingPanel('pat-stk-br', 'Stocking Right Back', 'STK-BR', 'leg-back-right', 38);
    const stkFL = makeStockingPanel('pat-stk-fl', 'Stocking Left Front', 'STK-FL', 'leg-front-left', 70);
    const stkBL = makeStockingPanel('pat-stk-bl', 'Stocking Left Back', 'STK-BL', 'leg-back-left', 100);

    const pieces: Pattern2DPiece[] = [stkFR, stkBR, stkFL, stkBL];
    const sewingLines: Pattern2DSewingLine[] = [
      // Right Leg Stocking — Medial (+X) seam: FR edges 1,2,3 (down) <-> BR edges 7,6,5 (up)
      {
        id: 'sew-stk-r-in-1',
        label: 'Right Stocking Inner Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: stkFR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-r-in-2',
        label: 'Right Stocking Inner Knee-Calf',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: stkFR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-r-in-3',
        label: 'Right Stocking Inner Ankle',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: stkFR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      // Right Leg Stocking — Lateral (-X) seam: FR edges 7,6,5 (up) <-> BR edges 1,2,3 (down)
      {
        id: 'sew-stk-r-out-1',
        label: 'Right Stocking Outer Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: stkFR.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-r-out-2',
        label: 'Right Stocking Outer Knee-Calf',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: stkFR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-r-out-3',
        label: 'Right Stocking Outer Ankle',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: stkFR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      // Left Leg Stocking — Lateral (+X) seam: FL edges 1,2,3 (down) <-> BL edges 7,6,5 (up)
      {
        id: 'sew-stk-l-out-1',
        label: 'Left Stocking Outer Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: stkFL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-l-out-2',
        label: 'Left Stocking Outer Knee-Calf',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: stkFL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-l-out-3',
        label: 'Left Stocking Outer Ankle',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: stkFL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      // Left Leg Stocking — Medial (-X) seam: FL edges 7,6,5 (up) <-> BL edges 1,2,3 (down)
      {
        id: 'sew-stk-l-in-1',
        label: 'Left Stocking Inner Thigh',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: stkFL.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-l-in-2',
        label: 'Left Stocking Inner Knee-Calf',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: stkFL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      },
      {
        id: 'sew-stk-l-in-3',
        label: 'Left Stocking Inner Ankle',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: stkFL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: stkBL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'overlock-stretch',
        foldAngleDeg: 180,
        strength: 99,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces,
      sewingLines
    };
  }

  // 1. TAILORED MIDI / PENCIL / KNIFE-PLEAT SKIRT — 4 True Tailored Panels!
  //    (Front Skirt + Back Left Skirt + Back Right Skirt + Contoured Front/Back Waistband)
  if (
    archetype === 'midi-skirt' ||
    archetype === 'pencil-skirt' ||
    archetype === 'knife-pleat'
  ) {
    const isPencil = archetype === 'pencil-skirt';
    const isPleated = archetype === 'knife-pleat';

    const frontWaistW = waistCm * 0.475 + easeCm * 0.25;
    const frontHipW = hipCm * 0.51 + easeCm * 0.45;
    const hemMultiplier = isPencil ? 0.92 : isPleated ? 1.42 * flare : 1.16 * flare;
    const frontHemW = Math.max(frontHipW * 0.88, frontHipW * hemMultiplier);
    const hipDropCm = 19.5;
    const wbHeightCm = 4.8;
    const bodyLenCm = Math.max(28, skirtLenCm - wbHeightCm);

    const halfW = frontWaistW * 0.5;
    const halfH = frontHipW * 0.5;
    const halfHem = frontHemW * 0.5;
    const cxF = Math.max(halfW, halfH, halfHem) + 2;

    // Front Skirt Panel (CW in +Y down: Top-Left -> Top-Right -> Right-Hip -> Right-Hem -> Left-Hem -> Left-Hip)
    const frontSkirt: Pattern2DPiece = {
      id: 'pat-skirt-front',
      name: 'Front Skirt',
      code: 'SK-F',
      fillHex: '#F7F4EE',
      boardX: 8,
      boardY: 16,
      vertices: makeVerts([
        [cxF - halfW, 0],                   // 0: Waist Left
        [cxF + halfW, 0],                   // 1: Waist Right
        [cxF + halfH, hipDropCm],           // 2: Hip Right
        [cxF + halfHem, bodyLenCm],         // 3: Hem Right
        [cxF - halfHem, bodyLenCm],         // 4: Hem Left
        [cxF - halfH, hipDropCm]            // 5: Hip Left
      ]),
      edgeCurves: {
        // Gentle anatomical concave waist dip (+1.2cm down at center front)
        0: { cpX: cxF, cpY: 1.4 },
        // Sculpted convex hip curve right
        1: { cpX: cxF + halfH * 1.035, cpY: hipDropCm * 0.48 },
        // Gently curved hem sweep
        3: { cpX: cxF, cpY: bodyLenCm + (isPencil ? 0.4 : 1.8) },
        // Sculpted convex hip curve left
        5: { cpX: cxF - halfH * 1.035, cpY: hipDropCm * 0.48 }
      },
      arrangementZone: 'skirt-front',
      layerIndex: 0,
      anchorEdgeIndices: [0]
    };

    // Back Skirt Split into True Left & Right Panels with Center-Back Seam (Zipper) + Lumbar Shaping
    const backHalfWaist = (waistCm * 0.465 + easeCm * 0.25) * 0.5;
    const backHalfHip = (hipCm * 0.49 + easeCm * 0.45) * 0.5;
    const backHalfHem = Math.max(backHalfHip * 0.88, backHalfHip * hemMultiplier);
    const padB = Math.max(backHalfWaist, backHalfHip, backHalfHem) + 1;

    const backLeft: Pattern2DPiece = {
      id: 'pat-skirt-back-l',
      name: 'Back Skirt Left',
      code: 'SK-BL',
      fillHex: '#F2EEE6',
      boardX: Number((8 + cxF * 2 + 8).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [padB - backHalfWaist, 0],          // 0: Side Waist Left
        [padB, 0.8],                        // 1: Center Back Waist (slight lumbar dip)
        [padB, hipDropCm],                  // 2: Center Back Hip
        [padB, bodyLenCm],                  // 3: Center Back Hem
        [padB - backHalfHem, bodyLenCm],    // 4: Side Hem Left
        [padB - backHalfHip, hipDropCm]     // 5: Side Hip Left
      ]),
      edgeCurves: {
        0: { cpX: padB - backHalfWaist * 0.5, cpY: 1.1 },
        3: { cpX: padB - backHalfHem * 0.5, cpY: bodyLenCm + (isPencil ? 0.3 : 1.4) },
        5: { cpX: padB - backHalfHip * 1.04, cpY: hipDropCm * 0.48 }
      },
      arrangementZone: 'skirt-back-left',
      layerIndex: 0,
      anchorEdgeIndices: [0]
    };

    const backRight: Pattern2DPiece = {
      id: 'pat-skirt-back-r',
      name: 'Back Skirt Right',
      code: 'SK-BR',
      fillHex: '#F2EEE6',
      boardX: Number((8 + cxF * 2 + 8 + padB + 6).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [0, 0.8],                           // 0: Center Back Waist
        [backHalfWaist, 0],                 // 1: Side Waist Right
        [backHalfHip, hipDropCm],           // 2: Side Hip Right
        [backHalfHem, bodyLenCm],           // 3: Side Hem Right
        [0, bodyLenCm],                     // 4: Center Back Hem
        [0, hipDropCm]                      // 5: Center Back Hip
      ]),
      edgeCurves: {
        0: { cpX: backHalfWaist * 0.5, cpY: 1.1 },
        1: { cpX: backHalfHip * 1.04, cpY: hipDropCm * 0.48 },
        3: { cpX: backHalfHem * 0.5, cpY: bodyLenCm + (isPencil ? 0.3 : 1.4) }
      },
      arrangementZone: 'skirt-back-right',
      layerIndex: 0,
      anchorEdgeIndices: [0]
    };

    // Contoured Front Waistband Panel (sits snugly along the waist!)
    const wbFront: Pattern2DPiece = {
      id: 'pat-wb-front',
      name: 'Waistband Front',
      code: 'WB-F',
      fillHex: '#ECE6DA',
      boardX: Number((8 + cxF - halfW).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [frontWaistW, 0],
        [frontWaistW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        0: { cpX: frontWaistW * 0.5, cpY: 1.4 },
        2: { cpX: frontWaistW * 0.5, cpY: wbHeightCm + 1.4 }
      },
      arrangementZone: 'waistband-front',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 84,
          elasticStrength: 96,
          contactGrip: 96
        },
        2: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 88,
          elasticStrength: 92,
          foldStrength: 82,
          contactGrip: 92
        }
      }
    };

    // Contoured Back Waistband Panel (wraps smoothly from +PI/2 through Center Back to -PI/2)
    const backWaistW = backHalfWaist * 2;
    const wbBack: Pattern2DPiece = {
      id: 'pat-wb-back',
      name: 'Waistband Back',
      code: 'WB-B',
      fillHex: '#ECE6DA',
      boardX: Number((8 + cxF * 2 + 8 + (padB - backHalfWaist)).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [backWaistW, 0],
        [backWaistW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        // Gentle upward rise at Center Back (-0.5cm) hugs the lower-back lordosis smoothly instead of dipping down!
        0: { cpX: backWaistW * 0.5, cpY: -0.5 },
        2: { cpX: backWaistW * 0.5, cpY: wbHeightCm - 0.5 }
      },
      arrangementZone: 'waistband-back',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 84,
          elasticStrength: 96,
          contactGrip: 96
        },
        2: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: 88,
          elasticStrength: 92,
          foldStrength: 82,
          contactGrip: 92
        }
      }
    };

    const sewingLines: Pattern2DSewingLine[] = [
      // Right Side Seam (Upper Hip + Lower Skirt)
      {
        id: 'sew-side-r-hip',
        label: 'Right Side Hip Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontSkirt.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backLeft.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-side-r-hem',
        label: 'Right Side Skirt Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontSkirt.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: backLeft.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 94,
        seamPress: 'flat'
      },
      // Left Side Seam (Upper Hip + Lower Skirt)
      {
        id: 'sew-side-l-hip',
        label: 'Left Side Hip Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: frontSkirt.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: backRight.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-side-l-hem',
        label: 'Left Side Skirt Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: frontSkirt.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: backRight.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 94,
        seamPress: 'flat'
      },
      // Center Back Zipper Seam (Upper & Lower)
      {
        id: 'sew-cb-upper',
        label: 'Center Back Zipper',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: backLeft.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backRight.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-cb-lower',
        label: 'Center Back Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: backLeft.id, edgeIndex: 2, tStart: 0, tEnd: isPencil ? 0.72 : 1 },
        b: { pieceId: backRight.id, edgeIndex: 4, tStart: isPencil ? 0.28 : 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 94,
        seamPress: 'flat'
      },
      // Front Waistband to Front Skirt Waist (Interfaced Stay-Taped Waist Join)
      {
        id: 'sew-wb-front',
        label: 'Front Waistband Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: wbFront.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: frontSkirt.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 176,
        strength: 99,
        foldStrength: 72,
        stayTape: true,
        seamPress: 'flat'
      },
      // Back Waistband to Back Left & Back Right Skirt Waists (Free Sewing 2-to-1)
      {
        id: 'sew-wb-back-l',
        label: 'Back Left Waistband Seam',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: backLeft.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 176,
        strength: 99,
        foldStrength: 72,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-wb-back-r',
        label: 'Back Right Waistband Seam',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: backRight.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 176,
        strength: 99,
        foldStrength: 72,
        stayTape: true,
        seamPress: 'flat'
      },
      // Waistband Side Seams (360-degree continuous band closure — stay-taped hoop lock)
      {
        id: 'sew-wb-side-r',
        label: 'Waistband Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: wbFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-wb-side-l',
        label: 'Waistband Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: wbFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [frontSkirt, backLeft, backRight, wbFront, wbBack],
      sewingLines
    };
  }

  // 2. CREWNECK T-SHIRT / FITTED MOCK-NECK KNIT / SWEATSHIRT — Tailored Bodice + Anatomical Set-In Sleeves + Real Rib Bands!
  if (archetype === 'crew-tshirt' || archetype === 'sweatshirt' || archetype === 'fitted-turtleneck') {
    const isSweat = archetype === 'sweatshirt';
    const isFittedKnit = archetype === 'fitted-turtleneck';
    // Fitted knit uses sculpted negative-ease stretch; crew-tshirt uses modern athletic tailored fit (zero boxy chest tenting!)
    const chestHalf = isSweat
      ? (bustCm * 0.545 + easeCm * 0.5) * 0.5
      : isFittedKnit
        ? (bustCm * 0.456 + Math.min(easeCm, 1.5) * 0.2) * 0.5
        : (bustCm * 0.478 + easeCm * 0.35) * 0.5;
    const waistHalf = isSweat
      ? chestHalf * 0.94
      : isFittedKnit
        ? (waistCm * 0.452 + Math.min(easeCm, 1.5) * 0.2) * 0.5
        : (waistCm * 0.495 + easeCm * 0.35) * 0.5;
    const hemHalf = isSweat
      ? chestHalf * 0.92
      : isFittedKnit
        ? Math.max(waistHalf * 1.07, (hipCm * 0.465) * 0.5)
        : Math.max(waistHalf * 1.04, chestHalf * 0.93);
    const shoulderHalf = isSweat
      ? Math.max(chestHalf * 0.78, 16.6)
      : isFittedKnit
        ? Math.max(chestHalf * 0.84, 16.8)
        : Math.max(chestHalf * 0.85, 17.5);
    const shoulderDropCm = isSweat ? 4.2 : 2.8;
    const neckHalf = isFittedKnit ? 7.2 : 8.0;
    const ribWaistH = isSweat ? 6.2 : 0;
    const baseTorsoLen = isSweat
      ? Math.max(48, Math.min(62, heightCm * 0.335))
      : isFittedKnit
        ? Math.max(50, Math.min(62, heightCm * 0.335))
        : Math.max(51, Math.min(64, heightCm * 0.34));
    const bodyLen = Math.max(43, baseTorsoLen + (construction.hemDeltaCm || 0) * 0.6 - ribWaistH);
    const sweatWbTopM = Number((heightCm * 0.00840 - bodyLen / 100).toFixed(3));
    // True anatomical armscye depth (~18.0-19.5cm) aligns sleeve cap directly onto avatar deltoid/armpit!
    const armholeDrop = isSweat ? 19.5 : isFittedKnit ? 17.6 : 18.2;
    const waistSideY = armholeDrop + (bodyLen - armholeDrop) * 0.54;
    const cx = Math.max(chestHalf, hemHalf, shoulderHalf) + 2;

    const frontTorso: Pattern2DPiece = {
      id: 'pat-tee-front',
      name: isSweat ? 'Sweatshirt Front' : isFittedKnit ? 'Fitted Knit Front' : 'T-Shirt Front',
      code: 'TP-F',
      fillHex: '#F7F4EE',
      boardX: 6,
      boardY: 12,
      vertices: makeVerts([
        [cx - neckHalf, 0],                // 0: Neck Right (-X)
        [cx + neckHalf, 0],                // 1: Neck Left (+X)
        [cx + shoulderHalf, shoulderDropCm],          // 2: Shoulder Left (+X)
        [cx + chestHalf, armholeDrop],     // 3: Underarm Left (+X)
        [cx + hemHalf, bodyLen],           // 4: Hem Left (+X)
        [cx - hemHalf, bodyLen],           // 5: Hem Right (-X)
        [cx - chestHalf, armholeDrop],     // 6: Underarm Right (-X)
        [cx - shoulderHalf, shoulderDropCm]           // 7: Shoulder Right (-X)
      ]),
      edgeCurves: {
        0: { cpX: cx, cpY: isFittedKnit ? 4.6 : 7.2 }, // Front crew / mock neckline curve
        2: { cpX: cx + shoulderHalf * 0.80, cpY: armholeDrop * 0.72 }, // Left armscye
        3: { cpX: cx + waistHalf, cpY: waistSideY }, // Anatomical inward waist contour (Left side)
        5: { cpX: cx - waistHalf, cpY: waistSideY }, // Anatomical inward waist contour (Right side)
        6: { cpX: cx - shoulderHalf * 0.80, cpY: armholeDrop * 0.72 }  // Right armscye
      },
      arrangementZone: 'bodice-front',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: isSweat
        ? undefined
        : isFittedKnit
          ? {
              0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 86, contactGrip: 90 },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 92, contactGrip: 84 }
            }
          : {
              0: { ...EDGE_FINISH_PRESETS['neck-band'].finish },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 96, contactGrip: 72 }
            }
    };

    const backTorso: Pattern2DPiece = {
      id: 'pat-tee-back',
      name: isSweat ? 'Sweatshirt Back' : isFittedKnit ? 'Fitted Knit Back' : 'T-Shirt Back',
      code: 'TP-B',
      fillHex: '#F2EEE6',
      boardX: Number((6 + cx * 2 + 8).toFixed(1)),
      boardY: 12,
      vertices: makeVerts([
        [cx - neckHalf, 0],
        [cx + neckHalf, 0],
        [cx + shoulderHalf, shoulderDropCm],
        [cx + chestHalf * (isFittedKnit ? 0.96 : 0.98), armholeDrop],
        [cx + hemHalf * (isFittedKnit ? 0.96 : 0.98), bodyLen],
        [cx - hemHalf * (isFittedKnit ? 0.96 : 0.98), bodyLen],
        [cx - chestHalf * (isFittedKnit ? 0.96 : 0.98), armholeDrop],
        [cx - shoulderHalf, shoulderDropCm]
      ]),
      edgeCurves: {
        0: { cpX: cx, cpY: isFittedKnit ? 1.8 : 2.4 }, // Higher back neckline curve
        2: { cpX: cx + shoulderHalf * 0.83, cpY: armholeDrop * 0.70 },
        3: { cpX: cx + waistHalf * 0.96, cpY: waistSideY },
        5: { cpX: cx - waistHalf * 0.96, cpY: waistSideY },
        6: { cpX: cx - shoulderHalf * 0.83, cpY: armholeDrop * 0.70 }
      },
      arrangementZone: 'bodice-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: isSweat
        ? undefined
        : isFittedKnit
          ? {
              0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 86, contactGrip: 90 },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 92, contactGrip: 84 }
            }
          : {
              0: { ...EDGE_FINISH_PRESETS['neck-band'].finish },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 96, contactGrip: 72 }
            }
    };

    // Sleeve proportions matched to real human arm (~47.6cm = 41.8cm sleeve + 5.8cm ribbed wrist cuff)
    // so the cuff seats cleanly at the wrist joint without sliding onto the thumb/hand or buckling radially
    const wristCuffH = isSweat ? 5.8 : 0;
    const sleeveLen = (isSweat ? 41.8 : isFittedKnit ? 49.5 : 18.5) * armLenScale;
    const capH = isSweat ? 11.2 : isFittedKnit ? 10.6 : 10.8;
    const bicepHalf = Math.max(12.2, (isSweat ? 18.2 : isFittedKnit ? 13.8 : 15.8) + bicepDeltaHalf);
    const cuffHalf = Math.max(8.4, (isSweat ? 9.8 : isFittedKnit ? 9.2 : 14.2) + bicepDeltaHalf * 0.45);
    const sx = bicepHalf + 1;

    const makeSleeve = (id: string, name: string, code: string, boardX: number, zone: 'sleeve-left' | 'sleeve-right'): Pattern2DPiece => ({
      id,
      name,
      code,
      fillHex: '#EFECE4',
      boardX,
      boardY: Number((16 + bodyLen + ribWaistH + 8).toFixed(1)),
      vertices: makeVerts([
        [sx, 0],                           // 0: Cap Apex
        [sx + bicepHalf, capH],            // 1: Underarm 2D Right
        [sx + cuffHalf, capH + sleeveLen], // 2: Cuff 2D Right
        [sx - cuffHalf, capH + sleeveLen], // 3: Cuff 2D Left
        [sx - bicepHalf, capH]             // 4: Underarm 2D Left
      ]),
      edgeCurves: {
        0: { cpX: sx + bicepHalf * 0.56, cpY: capH * (isSweat ? 0.24 : 0.14) },
        4: { cpX: sx - bicepHalf * 0.56, cpY: capH * (isSweat ? 0.24 : 0.14) }
      },
      arrangementZone: zone,
      layerIndex: 0,
      anchorEdgeIndices: [0, 4],
      edgeFinishes: isSweat
        ? undefined
        : {
            2: {
              ...EDGE_FINISH_PRESETS['folded-hem'].finish,
              elasticRatioPct: isFittedKnit ? 88 : 96,
              contactGrip: isFittedKnit ? 86 : 68
            }
          }
    });

    const leftSleeve = makeSleeve('pat-sleeve-l', 'Left Sleeve', 'SL-L', 10, 'sleeve-left');
    const rightSleeve = makeSleeve('pat-sleeve-r', 'Right Sleeve', 'SL-R', Number((10 + sx * 2 + 12).toFixed(1)), 'sleeve-right');

    const pieces: Pattern2DPiece[] = [frontTorso, backTorso, leftSleeve, rightSleeve];
    const sewingLines: Pattern2DSewingLine[] = [
      // Avatar Left Shoulder (+X): Front 2D Right Shoulder (edge 1) <-> Back 2D Left Shoulder (edge 7) — Stay-Taped!
      {
        id: 'sew-sh-l',
        label: 'Left Shoulder Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: frontTorso.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backTorso.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: isSweat ? 'overlock-stretch' : 'standard',
        foldAngleDeg: 180,
        strength: 99,
        foldStrength: 34,
        gatherRatioPct: 100,
        stayTape: true,
        seamPress: 'flat'
      },
      // Avatar Right Shoulder (-X): Front 2D Left Shoulder (edge 7) <-> Back 2D Right Shoulder (edge 1) — Stay-Taped!
      {
        id: 'sew-sh-r',
        label: 'Right Shoulder Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: frontTorso.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        b: { pieceId: backTorso.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: isSweat ? 'overlock-stretch' : 'standard',
        foldAngleDeg: 180,
        strength: 99,
        foldStrength: 34,
        gatherRatioPct: 100,
        stayTape: true,
        seamPress: 'flat'
      },
      // Avatar Left Side Seam (+X): Front 2D Right Side (edge 3) <-> Back 2D Left Side (edge 5)
      {
        id: 'sew-side-l',
        label: 'Left Side Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontTorso.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: backTorso.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Avatar Right Side Seam (-X): Front 2D Left Side (edge 5) <-> Back 2D Right Side (edge 3)
      {
        id: 'sew-side-r',
        label: 'Right Side Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: frontTorso.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: backTorso.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Sleeve Underarms (self-seam closing each sleeve tube)
      {
        id: 'sew-sl-l-under',
        label: 'Left Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: leftSleeve.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: leftSleeve.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-sl-r-under',
        label: 'Right Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: rightSleeve.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: rightSleeve.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Avatar Left Armscye (+X) <-> Left Sleeve Cap — Stay-Taped flush armhole closure!
      {
        id: 'sew-arm-l-f',
        label: 'Left Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: frontTorso.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: leftSleeve.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-arm-l-b',
        label: 'Left Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: backTorso.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: leftSleeve.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Avatar Right Armscye (-X) <-> Right Sleeve Cap — Stay-Taped flush armhole closure!
      {
        id: 'sew-arm-r-f',
        label: 'Right Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: frontTorso.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: rightSleeve.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-arm-r-b',
        label: 'Right Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: backTorso.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: rightSleeve.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    // Real physical separate 3D Rib Bands on Sweatshirt: Neck Rib + Wrist Cuffs + Ribbed Waist Hem Band!
    if (isSweat) {
      const neckRibH = 3.2;
      const neckArcF = Number((neckHalf * 2.15).toFixed(1));
      const neckArcB = Number((neckHalf * 2.02).toFixed(1));
      const neckBandF: Pattern2DPiece = {
        id: 'pat-neck-rib-f',
        name: 'Neck Rib Front',
        code: 'NK-F',
        fillHex: '#E8E2D6',
        boardX: Number((6 + cx - neckArcF * 0.5).toFixed(1)),
        boardY: 4,
        vertices: makeVerts([
          [0, 0],
          [neckArcF, 0],
          [neckArcF, neckRibH],
          [0, neckRibH]
        ]),
        edgeCurves: {
          0: { cpX: neckArcF * 0.5, cpY: 1.2 },
          2: { cpX: neckArcF * 0.5, cpY: neckRibH + 1.2 }
        },
        arrangementZone: 'neck-band',
        customAzimuthDeg: 0,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 86, elasticStrength: 92, contactGrip: 88 },
          2: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 90, elasticStrength: 86, contactGrip: 82 }
        }
      };
      const neckBandB: Pattern2DPiece = {
        id: 'pat-neck-rib-b',
        name: 'Neck Rib Back',
        code: 'NK-B',
        fillHex: '#E5DFD2',
        boardX: Number((6 + cx * 2 + 8 + cx - neckArcB * 0.5).toFixed(1)),
        boardY: 4,
        vertices: makeVerts([
          [0, 0],
          [neckArcB, 0],
          [neckArcB, neckRibH],
          [0, neckRibH]
        ]),
        edgeCurves: {
          0: { cpX: neckArcB * 0.5, cpY: 0.6 },
          2: { cpX: neckArcB * 0.5, cpY: neckRibH + 0.6 }
        },
        arrangementZone: 'neck-band',
        customAzimuthDeg: 180,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 86, elasticStrength: 92, contactGrip: 88 },
          2: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 90, elasticStrength: 86, contactGrip: 82 }
        }
      };

      const cuffW = Number((cuffHalf * 2).toFixed(1));
      const makeWristCuff = (id: string, name: string, code: string, boardX: number, zone: 'cuff-left' | 'cuff-right'): Pattern2DPiece => ({
        id,
        name,
        code,
        fillHex: '#E6E0D4',
        boardX,
        boardY: Number((16 + bodyLen + ribWaistH + 8 + capH + sleeveLen + 3).toFixed(1)),
        vertices: makeVerts([
          [0, 0],
          [cuffW, 0],
          [cuffW, wristCuffH],
          [0, wristCuffH]
        ]),
        edgeCurves: {},
        arrangementZone: zone,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['wrist-cuff'].finish, elasticRatioPct: 92, elasticStrength: 86, contactGrip: 90 },
          2: { ...EDGE_FINISH_PRESETS['wrist-cuff'].finish, elasticRatioPct: 90, elasticStrength: 88, contactGrip: 92 }
        }
      });
      const cuffL = makeWristCuff('pat-cuff-l', 'Left Wrist Cuff', 'CF-L', Number((10 + sx - cuffHalf).toFixed(1)), 'cuff-left');
      const cuffR = makeWristCuff('pat-cuff-r', 'Right Wrist Cuff', 'CF-R', Number((10 + sx * 2 + 12 + sx - cuffHalf).toFixed(1)), 'cuff-right');

      const hemBandW = Number((hemHalf * 2).toFixed(1));
      const hemBandF: Pattern2DPiece = {
        id: 'pat-sweat-wb-f',
        name: 'Waist Rib Front',
        code: 'WB-F',
        fillHex: '#E8E2D6',
        boardX: Number((6 + cx - hemHalf).toFixed(1)),
        boardY: Number((12 + bodyLen + 3).toFixed(1)),
        vertices: makeVerts([
          [0, 0],
          [hemBandW, 0],
          [hemBandW, ribWaistH],
          [0, ribWaistH]
        ]),
        edgeCurves: {},
        arrangementZone: 'waistband-front',
        customHeightM: sweatWbTopM,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, elasticStrength: 90, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 88, elasticStrength: 94, contactGrip: 92 }
        }
      };
      const hemBandB: Pattern2DPiece = {
        id: 'pat-sweat-wb-b',
        name: 'Waist Rib Back',
        code: 'WB-B',
        fillHex: '#E5DFD2',
        boardX: Number((6 + cx * 2 + 8 + cx - hemHalf).toFixed(1)),
        boardY: Number((12 + bodyLen + 3).toFixed(1)),
        vertices: makeVerts([
          [0, 0],
          [hemBandW, 0],
          [hemBandW, ribWaistH],
          [0, ribWaistH]
        ]),
        edgeCurves: {},
        arrangementZone: 'waistband-back',
        customHeightM: sweatWbTopM,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, elasticStrength: 90, contactGrip: 86 },
          2: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 88, elasticStrength: 94, contactGrip: 92 }
        }
      };

      pieces.push(neckBandF, neckBandB, cuffL, cuffR, hemBandF, hemBandB);
      sewingLines.push(
        // Neck Rib Seams (Front + Back + Left/Right closure)
        {
          id: 'sew-neck-f',
          label: 'Front Neck Rib Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[3],
          a: { pieceId: neckBandF.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          b: { pieceId: frontTorso.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-neck-b',
          label: 'Back Neck Rib Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[3],
          a: { pieceId: neckBandB.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          b: { pieceId: backTorso.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-neck-side-l',
          label: 'Neck Rib Left Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: neckBandF.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: neckBandB.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-neck-side-r',
          label: 'Neck Rib Right Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: neckBandF.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: neckBandB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        // Wrist Cuff Seams (Attach to sleeve ends + close tubular cuff loop)
        {
          id: 'sew-cuff-l-join',
          label: 'Left Wrist Cuff Join',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[4],
          a: { pieceId: leftSleeve.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          b: { pieceId: cuffL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-cuff-l-close',
          label: 'Left Wrist Cuff Closure',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[4],
          a: { pieceId: cuffL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: cuffL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-cuff-r-join',
          label: 'Right Wrist Cuff Join',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[5],
          a: { pieceId: rightSleeve.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          b: { pieceId: cuffR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-cuff-r-close',
          label: 'Right Wrist Cuff Closure',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[5],
          a: { pieceId: cuffR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: cuffR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        // Waist Rib Hem Band Seams
        {
          id: 'sew-sw-wb-f',
          label: 'Front Waist Rib Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: frontTorso.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          b: { pieceId: hemBandF.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-sw-wb-b',
          label: 'Back Waist Rib Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: backTorso.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          b: { pieceId: hemBandB.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-sw-wb-l',
          label: 'Waist Rib Left Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: hemBandF.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: hemBandB.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-sw-wb-r',
          label: 'Waist Rib Right Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: hemBandF.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: hemBandB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        }
      );
    }

    const sweatFeatures: Pattern2DGarmentFeature[] | undefined = isSweat
      ? [
          {
            id: 'feat-sweat-cordon',
            kind: 'drawstring',
            label: 'Collar Cordon Drawstrings',
            pieceId: frontTorso.id,
            localX: Number((cx - 2.3).toFixed(1)),
            localY: 6.6,
            localX2: Number((cx + 2.3).toFixed(1)),
            localY2: 6.6,
            count: 2,
            sizeMm: 145,
            finish: 'silver',
            colorHex: '#6B7280'
          }
        ]
      : undefined;

    const sweatInternalLines: Pattern2DInternalLine[] | undefined = isSweat
      ? [
          {
            id: 'il-sweat-vgusset-l',
            kind: 'stitch',
            label: 'Heritage Collar V-Insert Left',
            pieceId: frontTorso.id,
            x1: Number((cx - 3.6).toFixed(1)),
            y1: 4.5,
            x2: Number(cx.toFixed(1)),
            y2: 10.6,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 2.8,
            colorHex: '#C8BFA8'
          },
          {
            id: 'il-sweat-vgusset-r',
            kind: 'stitch',
            label: 'Heritage Collar V-Insert Right',
            pieceId: frontTorso.id,
            x1: Number((cx + 3.6).toFixed(1)),
            y1: 4.5,
            x2: Number(cx.toFixed(1)),
            y2: 10.6,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 2.8,
            colorHex: '#C8BFA8'
          }
        ]
      : undefined;

    return {
      version: 1,
      archetypeId: archetype,
      pieces,
      sewingLines,
      features: sweatFeatures,
      internalLines: sweatInternalLines
    };
  }

  // 3. TAILORED PANTS / JOGGERS / RAW SELVEDGE JEANS — 4 Trouser Legs + Real Contoured Waistband (+ Denim Topstitch & Hardware!)
  if (archetype === 'tailored-pants' || archetype === 'joggers' || archetype === 'selvedge-jeans') {
    const isJoggers = archetype === 'joggers';
    const isDenimJeans = archetype === 'selvedge-jeans';
    const waistQuarter = (waistCm * (isDenimJeans ? 0.96 : 0.96) + easeCm * (isDenimJeans ? 0.4 : 0.5)) * 0.25;
    const hipQuarter = (hipCm + (isJoggers ? 10 : isDenimJeans ? 5.6 : 4.5) + easeCm * (isDenimJeans ? 0.6 : 1.0)) * 0.25;
    const wbHeightCm = isDenimJeans ? 4.4 : 4.6;
    const ankleCuffH = isJoggers ? 6.2 : 0;
    const crotchDrop = Math.max(21.0, Math.min(28.0, waistToHipCm * 1.18));
    // Authentic full ankle-length outseam: tailored pants & raw denim jeans break crisply at shoe-top, joggers pool softly right atop ankle cuff!
    const baseOutseamCm = Math.max(82, Math.min(116, heightCm * (isJoggers ? 0.578 : isDenimJeans ? 0.568 : 0.562)));
    const legLen = Math.max(66, baseOutseamCm - wbHeightCm - ankleCuffH + (construction.hemDeltaCm || 0));
    const hemHalf = isJoggers ? 13.0 : isDenimJeans ? 17.2 : 18.4;
    const kneeY = crotchDrop + (legLen - crotchDrop) * 0.45;
    const frontExt = isDenimJeans ? 4.4 : 4.2;
    const backExt = isDenimJeans ? 6.8 : 6.8;

    const makeFrontLeg = (id: string, name: string, code: string, boardX: number, isAvatarLeft: boolean): Pattern2DPiece => {
      const ox = isAvatarLeft ? hipQuarter + frontExt + 4 : 4;
      const verts = !isAvatarLeft
        ? makeVerts([
            [ox, 0],                                          // 0: Outseam Waist (2D Left)
            [ox + waistQuarter, 0.8],                         // 1: CF Waist (2D Right)
            [ox + hipQuarter, crotchDrop * 0.72],             // 2: CF Fly
            [ox + hipQuarter + frontExt, crotchDrop],         // 3: Crotch Point
            [ox + hipQuarter * 0.75 + hemHalf * 0.5, legLen], // 4: Inseam Hem
            [ox + hipQuarter * 0.75 - hemHalf * 0.5, legLen], // 5: Outseam Hem
            [ox - 1.2, crotchDrop]                            // 6: Outseam Hip
          ])
        : makeVerts([
            [ox - waistQuarter, 0.8],                         // 0: CF Waist (2D Left)
            [ox, 0],                                          // 1: Outseam Waist (2D Right)
            [ox + 1.2, crotchDrop],                           // 2: Outseam Hip
            [ox - hipQuarter * 0.75 + hemHalf * 0.5, legLen], // 3: Outseam Hem
            [ox - hipQuarter * 0.75 - hemHalf * 0.5, legLen], // 4: Inseam Hem
            [ox - hipQuarter - frontExt, crotchDrop],         // 5: Crotch Point
            [ox - hipQuarter, crotchDrop * 0.72]              // 6: CF Fly
          ]);
      return {
        id,
        name,
        code,
        fillHex: '#F7F4EE',
        boardX,
        boardY: 16,
        vertices: verts,
        edgeCurves: !isAvatarLeft
          ? {
              2: { cpX: ox + hipQuarter + 0.5, cpY: crotchDrop * 0.96 },
              3: { cpX: ox + hipQuarter * 0.96, cpY: kneeY },
              6: { cpX: ox - 1.8, cpY: crotchDrop * 0.52 }
            }
          : {
              1: { cpX: ox + 1.8, cpY: crotchDrop * 0.52 },
              4: { cpX: ox - hipQuarter * 0.96, cpY: kneeY },
              5: { cpX: ox - hipQuarter - 0.5, cpY: crotchDrop * 0.96 }
            },
        arrangementZone: isAvatarLeft ? 'leg-front-left' : 'leg-front-right',
        layerIndex: 0,
        anchorEdgeIndices: [0]
      };
    };

    const makeBackLeg = (id: string, name: string, code: string, boardX: number, isAvatarLeft: boolean): Pattern2DPiece => {
      const ox = isAvatarLeft ? 4 : hipQuarter + backExt + 4;
      const verts = isAvatarLeft
        ? makeVerts([
            [ox, 0.2],                                                // 0: Outseam Waist (2D Left)
            [ox + waistQuarter + 1.1, 0.0],                           // 1: CB Waist (2D Right — bounds.minY=0 matches front!)
            [ox + hipQuarter + 1.2, crotchDrop * 0.72],               // 2: CB Rise
            [ox + hipQuarter + backExt, crotchDrop + 0.4],            // 3: Back Crotch Point
            [ox + hipQuarter * 0.75 + (hemHalf + 1.2) * 0.5, legLen], // 4: Inseam Hem
            [ox + hipQuarter * 0.75 - (hemHalf + 1.2) * 0.5, legLen], // 5: Outseam Hem
            [ox - 1.5, crotchDrop]                                    // 6: Outseam Hip
          ])
        : makeVerts([
            [ox - waistQuarter - 1.1, 0.0],                           // 0: CB Waist (2D Left — bounds.minY=0 matches front!)
            [ox, 0.2],                                                // 1: Outseam Waist (2D Right)
            [ox + 1.5, crotchDrop],                                   // 2: Outseam Hip
            [ox - hipQuarter * 0.75 + (hemHalf + 1.2) * 0.5, legLen], // 3: Outseam Hem
            [ox - hipQuarter * 0.75 - (hemHalf + 1.2) * 0.5, legLen], // 4: Inseam Hem
            [ox - hipQuarter - backExt, crotchDrop + 0.4],            // 5: Back Crotch Point
            [ox - hipQuarter - 1.2, crotchDrop * 0.72]                // 6: CB Rise
          ]);
      return {
        id,
        name,
        code,
        fillHex: '#F2EEE6',
        boardX,
        boardY: 16,
        vertices: verts,
        edgeCurves: isAvatarLeft
          ? {
              2: { cpX: ox + hipQuarter + 1.5, cpY: crotchDrop * 1.02 },
              6: { cpX: ox - 2.2, cpY: crotchDrop * 0.5 }
            }
          : {
              1: { cpX: ox + 2.2, cpY: crotchDrop * 0.5 },
              5: { cpX: ox - hipQuarter - 1.5, cpY: crotchDrop * 1.02 }
            },
        arrangementZone: isAvatarLeft ? 'leg-back-left' : 'leg-back-right',
        layerIndex: 0,
        anchorEdgeIndices: [0]
      };
    };

    const frontR = makeFrontLeg('pat-leg-fr', 'Front Right Leg', 'TR-FR', 6, false);
    const frontL = makeFrontLeg('pat-leg-fl', 'Front Left Leg', 'TR-FL', 42, true);
    const backL = makeBackLeg('pat-leg-bl', 'Back Left Leg', 'TR-BL', 80, true);
    const backR = makeBackLeg('pat-leg-br', 'Back Right Leg', 'TR-BR', 120, false);

    // Real Contoured Front & Back Trouser Waistband Panels (Stay-Taped 360° Waist Hold!)
    // For Denim Jeans, split the front waistband into Right (`WB-FR`) & Left (`WB-FL`) halves so the
    // Copper Tack Button & Brass Fly Zipper truly unbutton & unzip the front of the jeans!
    const wbFrontW = Number((waistQuarter * 2).toFixed(1));
    const wbHalfW = Number(waistQuarter.toFixed(1));
    const wbBackW = Number(((waistQuarter + 1.2) * 2).toFixed(1));
    const wbElasticFinishes: Readonly<Record<number, Pattern2DEdgeFinish>> = {
      0: {
        ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
        elasticRatioPct: isJoggers ? 80 : 85,
        elasticStrength: 97,
        contactGrip: 97
      },
      2: {
        ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
        elasticRatioPct: isJoggers ? 84 : 88,
        elasticStrength: 94,
        contactGrip: 94
      }
    };
    const wbFront: Pattern2DPiece = {
      id: 'pat-tr-wb-f',
      name: isJoggers ? 'Elastic Waistband Front' : 'Tailored Waistband Front',
      code: 'WB-F',
      fillHex: '#EAE4D7',
      boardX: 10,
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [wbFrontW, 0],
        [wbFrontW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        0: { cpX: wbFrontW * 0.5, cpY: 1.0 },
        2: { cpX: wbFrontW * 0.5, cpY: wbHeightCm + 1.0 }
      },
      arrangementZone: 'waistband-front',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: wbElasticFinishes
    };
    const wbFrontR: Pattern2DPiece = {
      id: 'pat-tr-wb-fr',
      name: 'Denim Waistband Front Right',
      code: 'WB-FR',
      fillHex: '#EAE4D7',
      boardX: 10,
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [wbHalfW, 0],
        [wbHalfW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-front',
      sectorSpan: { uStart: 0, uEnd: 0.5 },
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: wbElasticFinishes
    };
    const wbFrontL: Pattern2DPiece = {
      id: 'pat-tr-wb-fl',
      name: 'Denim Waistband Front Left',
      code: 'WB-FL',
      fillHex: '#EAE4D7',
      boardX: Number((10 + wbHalfW + 1.4).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [wbHalfW, 0],
        [wbHalfW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-front',
      sectorSpan: { uStart: 0.5, uEnd: 1.0 },
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: wbElasticFinishes
    };
    const wbBack: Pattern2DPiece = {
      id: 'pat-tr-wb-b',
      name: isJoggers ? 'Elastic Waistband Back' : 'Tailored Waistband Back',
      code: 'WB-B',
      fillHex: '#E6E0D3',
      boardX: 84,
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [wbBackW, 0],
        [wbBackW, wbHeightCm],
        [0, wbHeightCm]
      ]),
      edgeCurves: {
        // Gentle upward rise at Center Back (-0.5cm) prevents center-back hollow dip over lower spine
        0: { cpX: wbBackW * 0.5, cpY: -0.5 },
        2: { cpX: wbBackW * 0.5, cpY: wbHeightCm - 0.5 }
      },
      arrangementZone: 'waistband-back',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: isJoggers ? 80 : 85,
          elasticStrength: 97,
          contactGrip: 97
        },
        2: {
          ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish,
          elasticRatioPct: isJoggers ? 84 : 88,
          elasticStrength: 94,
          contactGrip: 94
        }
      }
    };

    const pieces: Pattern2DPiece[] = isDenimJeans
      ? [frontR, frontL, backL, backR, wbFrontR, wbFrontL, wbBack]
      : [frontR, frontL, backL, backR, wbFront, wbBack];
    const sewingLines: Pattern2DSewingLine[] = [
      // Center Front Fly & Rise (Stay-Taped)
      {
        id: 'sew-cf-rise',
        label: 'Center Front Fly',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: frontR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: frontL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-cf-crotch',
        label: 'Front Crotch Curve',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: frontR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: frontL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      // Center Back Seat Curve (Stay-Taped)
      {
        id: 'sew-cb-rise',
        label: 'Center Back Rise',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: backL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-cb-crotch',
        label: 'Back Seat Curve',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: backL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      // Left Outseam & Inseam (+X)
      {
        id: 'sew-l-outseam-hip',
        label: 'Left Outseam Hip',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-l-outseam',
        label: 'Left Outseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 95,
        seamPress: 'flat'
      },
      {
        id: 'sew-l-inseam',
        label: 'Left Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: frontL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 95,
        seamPress: 'flat'
      },
      // Right Outseam & Inseam (-X)
      {
        id: 'sew-r-outseam-hip',
        label: 'Right Outseam Hip',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: frontR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-r-outseam',
        label: 'Right Outseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: frontR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 95,
        seamPress: 'flat'
      },
      {
        id: 'sew-r-inseam',
        label: 'Right Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: frontR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 95,
        seamPress: 'flat'
      },
      // Waistband to Trouser Waist Joins (Split Front Waistband on Denim Jeans so Tack Button + Fly Zipper truly open!)
      ...(isDenimJeans
        ? [
            {
              id: 'sew-tr-wb-cf',
              label: 'Waistband Front Button Closure',
              kind: 'segment' as const,
              colorHex: CLO_SEWING_PALETTE[1],
              a: { pieceId: wbFrontR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
              b: { pieceId: wbFrontL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
              reversed: true,
              seamType: 'standard' as const,
              foldAngleDeg: 180,
              strength: 99,
              stayTape: true,
              seamPress: 'flat' as const
            },
            {
              id: 'sew-tr-wb-fl',
              label: 'Waistband Front Left',
              kind: 'segment' as const,
              colorHex: CLO_SEWING_PALETTE[1],
              a: { pieceId: wbFrontL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
              b: { pieceId: frontL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
              reversed: true,
              seamType: 'turned' as const,
              foldAngleDeg: 176,
              strength: 99,
              stayTape: true,
              seamPress: 'flat' as const
            },
            {
              id: 'sew-tr-wb-fr',
              label: 'Waistband Front Right',
              kind: 'segment' as const,
              colorHex: CLO_SEWING_PALETTE[1],
              a: { pieceId: wbFrontR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
              b: { pieceId: frontR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
              reversed: true,
              seamType: 'turned' as const,
              foldAngleDeg: 176,
              strength: 99,
              stayTape: true,
              seamPress: 'flat' as const
            }
          ]
        : [
            {
              id: 'sew-tr-wb-fl',
              label: 'Waistband Front Left',
              kind: 'free' as const,
              colorHex: CLO_SEWING_PALETTE[1],
              a: { pieceId: wbFront.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
              b: { pieceId: frontL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
              reversed: true,
              seamType: 'turned' as const,
              foldAngleDeg: 176,
              strength: 99,
              stayTape: true,
              seamPress: 'flat' as const
            },
            {
              id: 'sew-tr-wb-fr',
              label: 'Waistband Front Right',
              kind: 'free' as const,
              colorHex: CLO_SEWING_PALETTE[1],
              a: { pieceId: wbFront.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
              b: { pieceId: frontR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
              reversed: true,
              seamType: 'turned' as const,
              foldAngleDeg: 176,
              strength: 99,
              stayTape: true,
              seamPress: 'flat' as const
            }
          ]),
      {
        id: 'sew-tr-wb-br',
        label: 'Waistband Back Right',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: backR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 176,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-tr-wb-bl',
        label: 'Waistband Back Left',
        kind: 'free',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 176,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-tr-wb-side-l',
        label: 'Waistband Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: isDenimJeans ? wbFrontL.id : wbFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-tr-wb-side-r',
        label: 'Waistband Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: isDenimJeans ? wbFrontR.id : wbFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    // Real Ribbed Ankle Cuff Bands on Joggers!
    if (isJoggers) {
      const ankleW = Number((hemHalf * 2 + 1.2).toFixed(1));
      const makeAnkleCuff = (id: string, name: string, code: string, boardX: number, zone: 'ankle-left' | 'ankle-right'): Pattern2DPiece => ({
        id,
        name,
        code,
        fillHex: '#E8E2D6',
        boardX,
        boardY: Number((16 + legLen + 3).toFixed(1)),
        vertices: makeVerts([
          [0, 0],
          [ankleW, 0],
          [ankleW, ankleCuffH],
          [0, ankleCuffH]
        ]),
        edgeCurves: {},
        arrangementZone: zone,
        layerIndex: 0,
        anchorEdgeIndices: [0],
        edgeFinishes: {
          0: { ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish, elasticRatioPct: 88, elasticStrength: 92, contactGrip: 92 },
          2: { ...EDGE_FINISH_PRESETS['ankle-foot-cuff'].finish, elasticRatioPct: 84, elasticStrength: 95, contactGrip: 94 }
        }
      });
      const ankleL = makeAnkleCuff('pat-ak-l', 'Left Ankle Cuff', 'AK-L', 46, 'ankle-left');
      const ankleR = makeAnkleCuff('pat-ak-r', 'Right Ankle Cuff', 'AK-R', 10, 'ankle-right');
      pieces.push(ankleL, ankleR);
      sewingLines.push(
        {
          id: 'sew-ak-l-f',
          label: 'Left Front Ankle Cuff',
          kind: 'free',
          colorHex: CLO_SEWING_PALETTE[6],
          a: { pieceId: ankleL.id, edgeIndex: 0, tStart: 0, tEnd: 0.5 },
          b: { pieceId: frontL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-ak-l-b',
          label: 'Left Back Ankle Cuff',
          kind: 'free',
          colorHex: CLO_SEWING_PALETTE[6],
          a: { pieceId: ankleL.id, edgeIndex: 0, tStart: 0.5, tEnd: 1 },
          b: { pieceId: backL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-ak-l-close',
          label: 'Left Ankle Cuff Closure',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[6],
          a: { pieceId: ankleL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: ankleL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-ak-r-f',
          label: 'Right Front Ankle Cuff',
          kind: 'free',
          colorHex: CLO_SEWING_PALETTE[7],
          a: { pieceId: ankleR.id, edgeIndex: 0, tStart: 0, tEnd: 0.5 },
          b: { pieceId: frontR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-ak-r-b',
          label: 'Right Back Ankle Cuff',
          kind: 'free',
          colorHex: CLO_SEWING_PALETTE[7],
          a: { pieceId: ankleR.id, edgeIndex: 0, tStart: 0.5, tEnd: 1 },
          b: { pieceId: backR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'overlock-stretch',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-ak-r-close',
          label: 'Right Ankle Cuff Closure',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[7],
          a: { pieceId: ankleR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: ankleR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        }
      );
    }

    // Authentic tailored trouser / jogger / raw selvedge denim hardware with live physics!
    const trouserFeatures: Pattern2DGarmentFeature[] | undefined = isDenimJeans
      ? [
        {
          id: 'feat-denim-shank-btn',
          kind: 'button-row',
          label: 'Copper Tack Button',
          pieceId: wbFrontR.id,
          sewingId: 'sew-tr-wb-cf',
          edgeIndex: 1,
          localX: Number((wbHalfW - 0.6).toFixed(1)),
          localY: Number((wbHeightCm * 0.5).toFixed(1)),
          count: 1,
          openRatio: 0,
          sizeMm: 16,
          finish: 'brass',
          colorHex: '#C5823A'
        },
        {
          id: 'feat-denim-fly-zip',
          kind: 'zipper',
          label: 'Brass Fly Zipper',
          pieceId: frontR.id,
          sewingId: 'sew-cf-rise',
          edgeIndex: 1,
          localX: Number((4 + waistQuarter - 0.6).toFixed(1)),
          localY: 1.5,
          localX2: Number((4 + hipQuarter - 0.6).toFixed(1)),
          localY2: Number((crotchDrop * 0.68).toFixed(1)),
          sizeMm: 6,
          openRatio: 0,
          finish: 'brass',
          colorHex: '#B97834'
        },
          {
            id: 'feat-denim-rivet-r',
            kind: 'snap-rivet',
            label: 'Right Pocket Copper Rivet',
            pieceId: frontR.id,
            localX: 5.2,
            localY: 9.0,
            count: 1,
            sizeMm: 9,
            finish: 'brass',
            colorHex: '#C5823A'
          },
          {
            id: 'feat-denim-rivet-l',
            kind: 'snap-rivet',
            label: 'Left Pocket Copper Rivet',
            pieceId: frontL.id,
            localX: Number((hipQuarter + frontExt + 2.8).toFixed(1)),
            localY: 9.0,
            count: 1,
            sizeMm: 9,
            finish: 'brass',
            colorHex: '#C5823A'
          },
          {
            id: 'feat-denim-belt-loops-f',
            kind: 'belt-loop',
            label: 'Front Belt Loops',
            pieceId: wbFront.id,
            localX: Number((wbFrontW * 0.16).toFixed(1)),
            localY: Number((wbHeightCm * 0.5).toFixed(1)),
            localX2: Number((wbFrontW * 0.84).toFixed(1)),
            localY2: Number((wbHeightCm * 0.5).toFixed(1)),
            count: 2,
            sizeMm: 11,
            finish: 'brass',
            colorHex: '#23354F'
          },
          {
            id: 'feat-denim-belt-loops-b',
            kind: 'belt-loop',
            label: 'Back Belt Loops',
            pieceId: wbBack.id,
            localX: Number((wbBackW * 0.15).toFixed(1)),
            localY: Number((wbHeightCm * 0.5).toFixed(1)),
            localX2: Number((wbBackW * 0.85).toFixed(1)),
            localY2: Number((wbHeightCm * 0.5).toFixed(1)),
            count: 3,
            sizeMm: 11,
            finish: 'brass',
            colorHex: '#23354F'
          }
        ]
      : isJoggers
        ? [
            {
              id: 'feat-jogger-cordon',
              kind: 'drawstring',
              label: 'Waistband Cordon Drawstrings',
              pieceId: wbFront.id,
              localX: Number((wbFrontW * 0.5 - 2.2).toFixed(1)),
              localY: Number((wbHeightCm * 0.55).toFixed(1)),
              localX2: Number((wbFrontW * 0.5 + 2.2).toFixed(1)),
              localY2: Number((wbHeightCm * 0.55).toFixed(1)),
              count: 2,
              sizeMm: 185,
              finish: 'silver',
              colorHex: '#F4EFE4'
            }
          ]
        : [
            {
              id: 'feat-pants-waist-btn',
              kind: 'button-row',
              label: 'Tailored Brass Waist Button',
              pieceId: wbFront.id,
              localX: Number((wbFrontW * 0.5).toFixed(1)),
              localY: Number((wbHeightCm * 0.5).toFixed(1)),
              count: 1,
              sizeMm: 16,
              finish: 'brass',
              colorHex: '#D6A94F'
            },
            {
              id: 'feat-pants-fly-zip',
              kind: 'zipper',
              label: 'Tailored Metal Fly Zipper',
              pieceId: frontR.id,
              localX: Number((4 + waistQuarter - 0.5).toFixed(1)),
              localY: 1.4,
              localX2: Number((4 + hipQuarter - 0.5).toFixed(1)),
              localY2: Number((crotchDrop * 0.68).toFixed(1)),
              sizeMm: 9,
              openRatio: 0.12,
              finish: 'silver',
              colorHex: '#DDE3EC'
            },
            {
              id: 'feat-pants-belt-loops-f',
              kind: 'belt-loop',
              label: 'Front Belt Loops',
              pieceId: wbFront.id,
              localX: Number((wbFrontW * 0.17).toFixed(1)),
              localY: Number((wbHeightCm * 0.5).toFixed(1)),
              localX2: Number((wbFrontW * 0.83).toFixed(1)),
              localY2: Number((wbHeightCm * 0.5).toFixed(1)),
              count: 2,
              sizeMm: 11,
              finish: 'matte-black',
              colorHex: '#2F3642'
            },
            {
              id: 'feat-pants-belt-loops-b',
              kind: 'belt-loop',
              label: 'Back Belt Loops',
              pieceId: wbBack.id,
              localX: Number((wbBackW * 0.16).toFixed(1)),
              localY: Number((wbHeightCm * 0.5).toFixed(1)),
              localX2: Number((wbBackW * 0.84).toFixed(1)),
              localY2: Number((wbHeightCm * 0.5).toFixed(1)),
              count: 3,
              sizeMm: 11,
              finish: 'matte-black',
              colorHex: '#2F3642'
            }
          ];

    const trouserInternalLines: Pattern2DInternalLine[] | undefined = isDenimJeans
      ? [
          // Copper twin-needle J-fly topstitch on Front Right
          {
            id: 'il-denim-jfly',
            kind: 'stitch',
            label: 'J-Fly Topstitch',
            pieceId: frontR.id,
            x1: Number((4 + waistQuarter - 3.0).toFixed(1)),
            y1: 1.0,
            x2: Number((4 + hipQuarter - 3.0).toFixed(1)),
            y2: Number((crotchDrop * 0.65).toFixed(1)),
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.2,
            colorHex: '#DE903B'
          },
          // Front Scoop Pocket curves (Right & Left)
          {
            id: 'il-denim-pkt-fr',
            kind: 'stitch',
            label: 'Front Right Pocket Stitch',
            pieceId: frontR.id,
            x1: 4.5,
            y1: 9.5,
            x2: Number((4 + waistQuarter * 0.62).toFixed(1)),
            y2: 1.2,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.0,
            colorHex: '#DE903B'
          },
          {
            id: 'il-denim-pkt-fl',
            kind: 'stitch',
            label: 'Front Left Pocket Stitch',
            pieceId: frontL.id,
            x1: Number((hipQuarter + frontExt + 3.5).toFixed(1)),
            y1: 9.5,
            x2: Number((hipQuarter + frontExt + 4 - waistQuarter * 0.62).toFixed(1)),
            y2: 1.2,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.0,
            colorHex: '#DE903B'
          },
          // Back Yoke angled V-seam topstitch (Back Left & Back Right)
          {
            id: 'il-denim-yoke-bl',
            kind: 'stitch',
            label: 'Back Left Yoke Topstitch',
            pieceId: backL.id,
            x1: 4.2,
            y1: 4.5,
            x2: Number((4 + waistQuarter + 0.8).toFixed(1)),
            y2: 8.2,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.2,
            colorHex: '#DE903B'
          },
          {
            id: 'il-denim-yoke-br',
            kind: 'stitch',
            label: 'Back Right Yoke Topstitch',
            pieceId: backR.id,
            x1: Number((hipQuarter + backExt + 3.8).toFixed(1)),
            y1: 4.5,
            x2: Number((hipQuarter + backExt + 4 - waistQuarter - 0.8).toFixed(1)),
            y2: 8.2,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.2,
            colorHex: '#DE903B'
          },
          // Waistband upper/lower copper chain-stitch
          {
            id: 'il-denim-wb-f',
            kind: 'stitch',
            label: 'Front Waistband Topstitch',
            pieceId: wbFront.id,
            x1: 0.6,
            y1: 0.8,
            x2: Number((wbFrontW - 0.6).toFixed(1)),
            y2: 0.8,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.0,
            colorHex: '#DE903B'
          },
          {
            id: 'il-denim-wb-b',
            kind: 'stitch',
            label: 'Back Waistband Topstitch',
            pieceId: wbBack.id,
            x1: 0.6,
            y1: 0.8,
            x2: Number((wbBackW - 0.6).toFixed(1)),
            y2: 0.8,
            foldAngleDeg: 180,
            foldStrength: 0,
            stitchStyle: 'double-needle',
            stitchLengthMm: 3.0,
            colorHex: '#DE903B'
          }
        ]
      : isJoggers
        ? [
            {
              id: 'il-jogger-wb-f',
              kind: 'stitch',
              label: 'Drawstring Channel Stitch',
              pieceId: wbFront.id,
              x1: 0.6,
              y1: Number((wbHeightCm * 0.5).toFixed(1)),
              x2: Number((wbFrontW - 0.6).toFixed(1)),
              y2: Number((wbHeightCm * 0.5).toFixed(1)),
              foldAngleDeg: 180,
              foldStrength: 0,
              stitchStyle: 'double-needle',
              stitchLengthMm: 3.0,
              colorHex: '#9CA3AF'
            },
            {
              id: 'il-jogger-mockfly',
              kind: 'stitch',
              label: 'Mock Fly Topstitch',
              pieceId: frontR.id,
              x1: Number((4 + waistQuarter - 2.6).toFixed(1)),
              y1: 1.0,
              x2: Number((4 + hipQuarter - 2.6).toFixed(1)),
              y2: Number((crotchDrop * 0.58).toFixed(1)),
              foldAngleDeg: 180,
              foldStrength: 0,
              stitchStyle: 'single',
              stitchLengthMm: 3.0,
              colorHex: '#9CA3AF'
            }
          ]
        : [
            {
              id: 'il-pants-jfly',
              kind: 'stitch',
              label: 'Tailored J-Fly Topstitch',
              pieceId: frontR.id,
              x1: Number((4 + waistQuarter - 2.8).toFixed(1)),
              y1: 1.0,
              x2: Number((4 + hipQuarter - 2.8).toFixed(1)),
              y2: Number((crotchDrop * 0.62).toFixed(1)),
              foldAngleDeg: 180,
              foldStrength: 0,
              stitchStyle: 'single',
              stitchLengthMm: 2.8,
              colorHex: '#64748B'
            }
          ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces,
      sewingLines: isDenimJeans
        ? sewingLines.map(sl => ({ ...sl, seamType: 'flat-felled' as const, strength: 99 }))
        : sewingLines,
      features: trouserFeatures,
      internalLines: trouserInternalLines
    };
  }

  // 3b. MULTI-LAYER TAILORED SUIT — Layer 0 Inner Fitted Shirt + Layer 1 Structured Open-Front Blazer & Sleeves!
  if (archetype === 'tailored-suit') {
    const innerChestHalf = (bustCm * 0.495 + easeCm * 0.3) * 0.5;
    const innerWaistHalf = (waistCm * 0.51 + easeCm * 0.3) * 0.5;
    const innerShoulder = Math.max(innerChestHalf * 0.80, 17.5);
    const innerLen = 54;
    const innerArmDrop = 18.5;
    const cxIn = Math.max(innerChestHalf, innerShoulder) + 2;

    const innerFront: Pattern2DPiece = {
      id: 'pat-suit-in-f',
      name: 'Inner Shirt Front (L0)',
      code: 'SH-F',
      fillHex: '#FAF7F1',
      boardX: 6,
      boardY: 8,
      vertices: makeVerts([
        [cxIn - 7.8, 0],
        [cxIn + 7.8, 0],
        [cxIn + innerShoulder, 3.0],
        [cxIn + innerChestHalf, innerArmDrop],
        [cxIn + innerWaistHalf, innerLen],
        [cxIn - innerWaistHalf, innerLen],
        [cxIn - innerChestHalf, innerArmDrop],
        [cxIn - innerShoulder, 3.0]
      ]),
      edgeCurves: {
        0: { cpX: cxIn, cpY: 8.0 },
        2: { cpX: cxIn + innerShoulder * 0.80, cpY: innerArmDrop * 0.72 },
        6: { cpX: cxIn - innerShoulder * 0.80, cpY: innerArmDrop * 0.72 }
      },
      arrangementZone: 'bodice-front',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish }
      }
    };

    const innerBack: Pattern2DPiece = {
      id: 'pat-suit-in-b',
      name: 'Inner Shirt Back (L0)',
      code: 'SH-B',
      fillHex: '#F3EFE7',
      boardX: Number((6 + cxIn * 2 + 8).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [cxIn - 7.6, 0],
        [cxIn + 7.6, 0],
        [cxIn + innerShoulder, 3.0],
        [cxIn + innerChestHalf, innerArmDrop],
        [cxIn + innerWaistHalf, innerLen],
        [cxIn - innerWaistHalf, innerLen],
        [cxIn - innerChestHalf, innerArmDrop],
        [cxIn - innerShoulder, 3.0]
      ]),
      edgeCurves: {
        0: { cpX: cxIn, cpY: 2.5 },
        2: { cpX: cxIn + innerShoulder * 0.82, cpY: innerArmDrop * 0.72 },
        6: { cpX: cxIn - innerShoulder * 0.82, cpY: innerArmDrop * 0.72 }
      },
      arrangementZone: 'bodice-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish }
      }
    };

    // Layer 1: Structured Tailored Open-Front Blazer (Jacket Front Left + Jacket Front Right + Jacket Back + Sleeves!)
    const jkHalf = (bustCm * 0.56 + easeCm * 0.5) * 0.5;
    const jkHemHalf = jkHalf * 1.04;
    const jkShoulder = Math.max(jkHalf * 0.88, 19.6);
    const jkLen = Math.max(58, 66 + (construction.hemDeltaCm || 0) * 0.5);
    const jkArmDrop = 20.0;
    const lapelGap = 2.4;

    // Jacket Front Left (+X side): 2D Left = CF Lapel, 2D Right = Shoulder/Armhole/Side
    const jkFrontL: Pattern2DPiece = {
      id: 'pat-suit-jk-fl',
      name: 'Blazer Front Left (L1)',
      code: 'JK-FL',
      fillHex: '#DFDAD0',
      boardX: Number((6 + cxIn * 4 + 20).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [0, 14.5],                  // 0: CF Lapel Break (2D Left)
        [7.6 - lapelGap, 0],        // 1: Neck Point
        [jkShoulder, 3.0],          // 2: Shoulder (+X)
        [jkHalf, jkArmDrop],        // 3: Underarm (+X)
        [jkHemHalf, jkLen],         // 4: Side Hem (+X)
        [0, jkLen]                  // 5: CF Hem
      ]),
      edgeCurves: {
        0: { cpX: 2.5, cpY: 6.5 },
        2: { cpX: jkShoulder * 0.84, cpY: jkArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-front-left',
      layerIndex: 1,
      anchorEdgeIndices: [1],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 86 },
        4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish }
      }
    };

    // Jacket Front Right (-X side): 2D Left = Shoulder/Armhole/Side, 2D Right = CF Lapel
    const jkOxR = jkHemHalf + 2;
    const jkFrontR: Pattern2DPiece = {
      id: 'pat-suit-jk-fr',
      name: 'Blazer Front Right (L1)',
      code: 'JK-FR',
      fillHex: '#DFDAD0',
      boardX: Number((6 + cxIn * 4 + 20 + jkHemHalf + 8).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [jkOxR - (7.6 - lapelGap), 0], // 0: Neck Point
        [jkOxR, 14.5],                 // 1: CF Lapel Break (2D Right)
        [jkOxR, jkLen],                // 2: CF Hem
        [jkOxR - jkHemHalf, jkLen],    // 3: Side Hem (-X)
        [jkOxR - jkHalf, jkArmDrop],   // 4: Underarm (-X)
        [jkOxR - jkShoulder, 3.0]      // 5: Shoulder (-X)
      ]),
      edgeCurves: {
        0: { cpX: jkOxR - 2.5, cpY: 6.5 },
        4: { cpX: jkOxR - jkShoulder * 0.84, cpY: jkArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-front-right',
      layerIndex: 1,
      anchorEdgeIndices: [5],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 86 },
        2: { ...EDGE_FINISH_PRESETS['folded-hem'].finish }
      }
    };

    const cxJk = Math.max(jkHalf, jkHemHalf, jkShoulder) + 2;
    const jkBack: Pattern2DPiece = {
      id: 'pat-suit-jk-b',
      name: 'Blazer Back (L1)',
      code: 'JK-B',
      fillHex: '#D8D2C7',
      boardX: Number((6 + cxIn * 4 + 20 + jkHemHalf * 2 + 18).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [cxJk - 7.8, 0],
        [cxJk + 7.8, 0],
        [cxJk + jkShoulder, 3.0],
        [cxJk + jkHalf, jkArmDrop],
        [cxJk + jkHemHalf, jkLen],
        [cxJk - jkHemHalf, jkLen],
        [cxJk - jkHalf, jkArmDrop],
        [cxJk - jkShoulder, 3.0]
      ]),
      edgeCurves: {
        0: { cpX: cxJk, cpY: 2.2 },
        2: { cpX: cxJk + jkShoulder * 0.84, cpY: jkArmDrop * 0.72 },
        6: { cpX: cxJk - jkShoulder * 0.84, cpY: jkArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-back',
      layerIndex: 1,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish },
        4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish }
      }
    };

    const slCapH = 11.8;
    const slLen = 49.5 * armLenScale;
    const slBicep = Math.max(15.2, 18.0 + bicepDeltaHalf);
    const slCuff = Math.max(10.5, 12.2 + bicepDeltaHalf * 0.4);
    const slCx = slBicep + 1;
    const makeSuitSleeve = (id: string, name: string, code: string, boardX: number, zone: 'sleeve-left' | 'sleeve-right'): Pattern2DPiece => ({
      id,
      name,
      code,
      fillHex: '#DCD6CB',
      boardX,
      boardY: Number((14 + jkLen + 8).toFixed(1)),
      vertices: makeVerts([
        [slCx, 0],
        [slCx + slBicep, slCapH],
        [slCx + slCuff, slCapH + slLen],
        [slCx - slCuff, slCapH + slLen],
        [slCx - slBicep, slCapH]
      ]),
      edgeCurves: {
        0: { cpX: slCx + slBicep * 0.56, cpY: slCapH * 0.14 },
        4: { cpX: slCx - slBicep * 0.56, cpY: slCapH * 0.14 }
      },
      arrangementZone: zone,
      layerIndex: 1,
      anchorEdgeIndices: [0, 4],
      edgeFinishes: {
        2: { ...EDGE_FINISH_PRESETS['wrist-cuff'].finish, elasticRatioPct: 90, foldStrength: 85 }
      }
    });
    const suitSlL = makeSuitSleeve('pat-suit-sl-l', 'Blazer Left Sleeve (L1)', 'SL-L', 10, 'sleeve-left');
    const suitSlR = makeSuitSleeve('pat-suit-sl-r', 'Blazer Right Sleeve (L1)', 'SL-R', Number((10 + slCx * 2 + 12).toFixed(1)), 'sleeve-right');

    const sewingLines: Pattern2DSewingLine[] = [
      // Layer 0 Inner Shirt seams
      {
        id: 'sew-in-sh-l',
        label: 'Inner Left Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: innerFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: innerBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-in-sh-r',
        label: 'Inner Right Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: innerFront.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        b: { pieceId: innerBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-in-side-l',
        label: 'Inner Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: innerFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: innerBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-in-side-r',
        label: 'Inner Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: innerFront.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: innerBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Layer 1 Blazer Shoulders & Sides
      {
        id: 'sew-jk-sh-l',
        label: 'Blazer Left Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: jkFrontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: jkBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-sh-r',
        label: 'Blazer Right Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: jkFrontR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: jkBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-side-l',
        label: 'Blazer Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: jkFrontL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: jkBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-side-r',
        label: 'Blazer Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: jkFrontR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: jkBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Layer 1 Blazer Sleeves & Armholes
      {
        id: 'sew-jk-sl-l-under',
        label: 'Blazer Left Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: suitSlL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-sl-r-under',
        label: 'Blazer Right Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: suitSlR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-arm-l-f',
        label: 'Blazer Left Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: jkFrontL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-arm-l-b',
        label: 'Blazer Left Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: jkBack.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-arm-r-f',
        label: 'Blazer Right Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: jkFrontR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-jk-arm-r-b',
        label: 'Blazer Right Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: jkBack.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: suitSlR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [innerFront, innerBack, jkFrontL, jkFrontR, jkBack, suitSlL, suitSlR],
      sewingLines
    };
  }

  // 3b-ii. ALGERIAN KARAKOU ALGÉROIS — Sculpted Embroidered Velvet Couture Jacket
  // Tailored waist-to-high-hip silhouette with Mandarin Stand Collar, edge-to-edge Sfifa/Aakad Center Front closure,
  // structured Back, and fitted Long Sleeves (designed to layer cleanly at L2 over Seroual Chelka, skirts, or pants!)
  if (archetype === 'algerian-karakou') {
    const karHalf = (bustCm * 0.51 + easeCm * 0.45) * 0.5;
    const karWaistHalf = Math.max(15.2, (waistCm * 0.50 + easeCm * 0.40) * 0.5);
    const karHemHalf = Math.max(karWaistHalf * 1.08, (hipCm * 0.49 + easeCm * 0.42) * 0.5);
    const karShoulder = Math.max(karHalf * 0.86, 18.8);
    const karLen = Math.max(44, Math.min(62, backWaistCm + 11.0 + (construction.hemDeltaCm || 0) * 0.45));
    const karArmDrop = 19.6;
    const neckHalfW = 7.4;
    const cfNeckDrop = 5.2;

    // Front Left (+X side): u=0 Center Front, u=1 Left Shoulder/Side
    const karFrontL: Pattern2DPiece = {
      id: 'pat-kar-fl',
      name: 'Karakou Front Left (Sfifa)',
      code: 'KR-FL',
      fillHex: '#0F3D2E',
      boardX: 8,
      boardY: 16,
      vertices: makeVerts([
        [0, cfNeckDrop],              // 0: CF Neck base
        [neckHalfW, 0],               // 1: Left Neck-Shoulder
        [karShoulder, 2.8],           // 2: Left Shoulder
        [karHalf, karArmDrop],        // 3: Left Underarm
        [karHemHalf, karLen],         // 4: Left Side Hem
        [0, karLen]                   // 5: CF Hem
      ]),
      edgeCurves: {
        0: { cpX: neckHalfW * 0.44, cpY: cfNeckDrop * 0.84 },
        2: { cpX: karShoulder * 0.85, cpY: karArmDrop * 0.72 },
        3: { cpX: karWaistHalf * 0.98, cpY: karLen * 0.74 }
      },
      arrangementZone: 'jacket-front-left',
      layerIndex: 0,
      anchorEdgeIndices: [1],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 },
        5: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 94 }
      }
    };

    // Front Right (-X side): u=0 Right Shoulder/Side, u=1 Center Front
    const karOxR = Math.max(karHalf, karHemHalf, karShoulder) + 2;
    const karFrontR: Pattern2DPiece = {
      id: 'pat-kar-fr',
      name: 'Karakou Front Right (Aakad)',
      code: 'KR-FR',
      fillHex: '#0F3D2E',
      boardX: Number((12 + karOxR + 6).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [karOxR - neckHalfW, 0],      // 0: Right Neck-Shoulder
        [karOxR, cfNeckDrop],         // 1: CF Neck base
        [karOxR, karLen],             // 2: CF Hem
        [karOxR - karHemHalf, karLen],// 3: Right Side Hem
        [karOxR - karHalf, karArmDrop], // 4: Right Underarm
        [karOxR - karShoulder, 2.8]   // 5: Right Shoulder
      ]),
      edgeCurves: {
        0: { cpX: karOxR - neckHalfW * 0.44, cpY: cfNeckDrop * 0.84 },
        3: { cpX: karOxR - karWaistHalf * 0.98, cpY: karLen * 0.74 },
        4: { cpX: karOxR - karShoulder * 0.85, cpY: karArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-front-right',
      layerIndex: 0,
      anchorEdgeIndices: [5],
      edgeFinishes: {
        1: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 94 },
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 }
      }
    };

    const cxKar = Math.max(karHalf, karHemHalf, karShoulder) + 2;
    const karBack: Pattern2DPiece = {
      id: 'pat-kar-b',
      name: 'Karakou Back',
      code: 'KR-B',
      fillHex: '#0C3326',
      boardX: Number((12 + karOxR * 2 + 14).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [cxKar - neckHalfW, 0],       // 0: Left Back Neck
        [cxKar + neckHalfW, 0],       // 1: Right Back Neck
        [cxKar + karShoulder, 2.8],   // 2: Right Shoulder
        [cxKar + karHalf, karArmDrop],// 3: Right Underarm
        [cxKar + karHemHalf, karLen], // 4: Right Hem
        [cxKar - karHemHalf, karLen], // 5: Left Hem
        [cxKar - karHalf, karArmDrop],// 6: Left Underarm
        [cxKar - karShoulder, 2.8]    // 7: Left Shoulder
      ]),
      edgeCurves: {
        0: { cpX: cxKar, cpY: 1.8 },
        2: { cpX: cxKar + karShoulder * 0.85, cpY: karArmDrop * 0.72 },
        3: { cpX: cxKar + karWaistHalf * 0.98, cpY: karLen * 0.74 },
        5: { cpX: cxKar - karWaistHalf * 0.98, cpY: karLen * 0.74 },
        6: { cpX: cxKar - karShoulder * 0.85, cpY: karArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 }
      }
    };

    // Sculpted Mandarin Stand Collar (Front + Back halves meeting cleanly at shoulder seams)
    const collarH = 3.8;
    const frontCollarW = 19.6;
    const backCollarW = 16.4;
    const karNeckF: Pattern2DPiece = {
      id: 'pat-kar-nk-f',
      name: 'Mandarin Collar Front',
      code: 'CL-F',
      fillHex: '#154B39',
      boardX: 12,
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [frontCollarW, 0],
        [frontCollarW, collarH],
        [0, collarH]
      ]),
      edgeCurves: {},
      arrangementZone: 'neck-band',
      customAzimuthDeg: 0,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 95 }
      }
    };
    const karNeckB: Pattern2DPiece = {
      id: 'pat-kar-nk-b',
      name: 'Mandarin Collar Back',
      code: 'CL-B',
      fillHex: '#154B39',
      boardX: Number((12 + frontCollarW + 8).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [backCollarW, 0],
        [backCollarW, collarH],
        [0, collarH]
      ]),
      edgeCurves: {},
      arrangementZone: 'neck-band',
      customAzimuthDeg: 180,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 95 }
      }
    };

    // Tailored Long Karakou Sleeves with gold Sfifa wrist trim
    const kSlCapH = 11.6;
    const kSlLen = 47.5 * armLenScale;
    const kSlBicep = Math.max(15.8, 18.8 + bicepDeltaHalf);
    const kSlCuff = Math.max(10.6, 12.4 + bicepDeltaHalf * 0.4);
    const kSlCx = kSlBicep + 1;
    const makeKarSleeve = (id: string, name: string, code: string, boardX: number, zone: 'sleeve-left' | 'sleeve-right'): Pattern2DPiece => ({
      id,
      name,
      code,
      fillHex: '#124635',
      boardX,
      boardY: Number((22 + karLen + 8).toFixed(1)),
      vertices: makeVerts([
        [kSlCx, 0],
        [kSlCx + kSlBicep, kSlCapH],
        [kSlCx + kSlCuff, kSlCapH + kSlLen],
        [kSlCx - kSlCuff, kSlCapH + kSlLen],
        [kSlCx - kSlBicep, kSlCapH]
      ]),
      edgeCurves: {
        0: { cpX: kSlCx + kSlBicep * 0.56, cpY: kSlCapH * 0.14 },
        4: { cpX: kSlCx - kSlBicep * 0.56, cpY: kSlCapH * 0.14 }
      },
      arrangementZone: zone,
      layerIndex: 0,
      anchorEdgeIndices: [0, 4],
      edgeFinishes: {
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 92 }
      }
    });
    const karSlL = makeKarSleeve('pat-kar-sl-l', 'Karakou Left Sleeve', 'SL-L', 10, 'sleeve-left');
    const karSlR = makeKarSleeve('pat-kar-sl-r', 'Karakou Right Sleeve', 'SL-R', Number((10 + kSlCx * 2 + 12).toFixed(1)), 'sleeve-right');

    const sewingLines: Pattern2DSewingLine[] = [
      // Traditional Aakad Center-Front Closure (closed top 86%, leaving delicate hem notch)
      {
        id: 'sew-kar-cf',
        label: 'Karakou Sfifa Center Front',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: karFrontL.id, edgeIndex: 5, tStart: 0.14, tEnd: 1.0 },
        b: { pieceId: karFrontR.id, edgeIndex: 1, tStart: 0.0, tEnd: 0.86 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Shoulders
      {
        id: 'sew-kar-sh-l',
        label: 'Karakou Left Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: karFrontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: karBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-sh-r',
        label: 'Karakou Right Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: karFrontR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: karBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Tailored Side Seams
      {
        id: 'sew-kar-side-l',
        label: 'Karakou Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: karFrontL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: karBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-side-r',
        label: 'Karakou Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: karFrontR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: karBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      // Mandarin Collar seams
      {
        id: 'sew-kar-nk-fl',
        label: 'Mandarin Collar Front Left',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: karNeckF.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: karFrontL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-nk-fr',
        label: 'Mandarin Collar Front Right',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: karNeckF.id, edgeIndex: 2, tStart: 0.5, tEnd: 1.0 },
        b: { pieceId: karFrontR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-nk-b',
        label: 'Mandarin Collar Back',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: karNeckB.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: karBack.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-nk-sh-l',
        label: 'Collar Left Join',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: karNeckF.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: karNeckB.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-nk-sh-r',
        label: 'Collar Right Join',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: karNeckF.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: karNeckB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      // Sleeves & Armholes
      {
        id: 'sew-kar-sl-l-under',
        label: 'Karakou Left Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: karSlL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-sl-r-under',
        label: 'Karakou Right Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: karSlR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-arm-l-f',
        label: 'Karakou Left Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: karFrontL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-arm-l-b',
        label: 'Karakou Left Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: karBack.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-arm-r-f',
        label: 'Karakou Right Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: karFrontR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-kar-arm-r-b',
        label: 'Karakou Right Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: karBack.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: karSlR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [karNeckF, karNeckB, karFrontL, karFrontR, karBack, karSlL, karSlR],
      sewingLines
    };
  }

  // 3b-iii. ALGERIAN CAFTAN EL KADI — Royal Full-Length Ceremonial Robe with Mandarin Collar,
  // Sfifa/Aakad Center Front Placket + Walking Slit, Side Hem Vents, Flared Trumpet Sleeves & Cinched Hzam Sash!
  if (archetype === 'algerian-caftan') {
    const cafBustHalf = (bustCm * 0.545 + easeCm * 0.65) * 0.5;
    const cafWaistHalf = Math.max(16.4, (waistCm * 0.54 + easeCm * 0.55) * 0.5);
    const cafHemHalf = Math.max(cafBustHalf * 1.48, (hipCm * 0.56 + 14) * 0.5) * flare;
    const cafShoulder = Math.max(cafBustHalf * 0.86, 19.0);
    const cafLen = Math.max(114, Math.min(144, heightCm * 0.77 + (construction.hemDeltaCm || 0) * 0.6));
    const cafArmDrop = 19.8;
    const neckHalfW = 7.5;
    const cfNeckDrop = 5.4;

    const cafFrontL: Pattern2DPiece = {
      id: 'pat-caf-fl',
      name: 'Caftan Front Left (Sfifa)',
      code: 'CF-FL',
      fillHex: '#0F3D2E',
      boardX: 8,
      boardY: 16,
      vertices: makeVerts([
        [0, cfNeckDrop],              // 0: CF Neck
        [neckHalfW, 0],               // 1: Left Neck-Shoulder
        [cafShoulder, 2.8],           // 2: Left Shoulder
        [cafBustHalf, cafArmDrop],    // 3: Left Underarm
        [cafHemHalf, cafLen],         // 4: Left Flared Hem
        [0, cafLen]                   // 5: CF Hem
      ]),
      edgeCurves: {
        0: { cpX: neckHalfW * 0.45, cpY: cfNeckDrop * 0.85 },
        2: { cpX: cafShoulder * 0.85, cpY: cafArmDrop * 0.72 },
        3: { cpX: cafWaistHalf * 0.96, cpY: backWaistCm * 1.02 }
      },
      arrangementZone: 'jacket-front-left',
      layerIndex: 0,
      anchorEdgeIndices: [1],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 },
        5: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 94 }
      }
    };

    const cafOxR = Math.max(cafBustHalf, cafHemHalf, cafShoulder) + 2;
    const cafFrontR: Pattern2DPiece = {
      id: 'pat-caf-fr',
      name: 'Caftan Front Right (Aakad)',
      code: 'CF-FR',
      fillHex: '#0F3D2E',
      boardX: Number((12 + cafOxR + 6).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [cafOxR - neckHalfW, 0],        // 0: Right Neck-Shoulder
        [cafOxR, cfNeckDrop],           // 1: CF Neck
        [cafOxR, cafLen],               // 2: CF Hem
        [cafOxR - cafHemHalf, cafLen],  // 3: Right Flared Hem
        [cafOxR - cafBustHalf, cafArmDrop], // 4: Right Underarm
        [cafOxR - cafShoulder, 2.8]     // 5: Right Shoulder
      ]),
      edgeCurves: {
        0: { cpX: cafOxR - neckHalfW * 0.45, cpY: cfNeckDrop * 0.85 },
        3: { cpX: cafOxR - cafWaistHalf * 0.96, cpY: backWaistCm * 1.02 },
        4: { cpX: cafOxR - cafShoulder * 0.85, cpY: cafArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-front-right',
      layerIndex: 0,
      anchorEdgeIndices: [5],
      edgeFinishes: {
        1: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 94 },
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 }
      }
    };

    const cxCaf = Math.max(cafBustHalf, cafHemHalf, cafShoulder) + 2;
    const cafBack: Pattern2DPiece = {
      id: 'pat-caf-b',
      name: 'Caftan Back Robe',
      code: 'CF-B',
      fillHex: '#0C3326',
      boardX: Number((12 + cafOxR * 2 + 14).toFixed(1)),
      boardY: 16,
      vertices: makeVerts([
        [cxCaf - neckHalfW, 0],
        [cxCaf + neckHalfW, 0],
        [cxCaf + cafShoulder, 2.8],
        [cxCaf + cafBustHalf, cafArmDrop],
        [cxCaf + cafHemHalf, cafLen],
        [cxCaf - cafHemHalf, cafLen],
        [cxCaf - cafBustHalf, cafArmDrop],
        [cxCaf - cafShoulder, 2.8]
      ]),
      edgeCurves: {
        0: { cpX: cxCaf, cpY: 1.8 },
        2: { cpX: cxCaf + cafShoulder * 0.85, cpY: cafArmDrop * 0.72 },
        3: { cpX: cxCaf + cafWaistHalf * 0.96, cpY: backWaistCm * 1.02 },
        5: { cpX: cxCaf - cafWaistHalf * 0.96, cpY: backWaistCm * 1.02 },
        6: { cpX: cxCaf - cafShoulder * 0.85, cpY: cafArmDrop * 0.72 }
      },
      arrangementZone: 'jacket-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 90 }
      }
    };

    // Sculpted Mandarin Collar (Front + Back)
    const collarH = 3.8;
    const frontCollarW = 19.6;
    const backCollarW = 16.4;
    const cafNeckF: Pattern2DPiece = {
      id: 'pat-caf-nk-f',
      name: 'Caftan Collar Front',
      code: 'CL-F',
      fillHex: '#154B39',
      boardX: 12,
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [frontCollarW, 0],
        [frontCollarW, collarH],
        [0, collarH]
      ]),
      edgeCurves: {},
      arrangementZone: 'neck-band',
      customAzimuthDeg: 0,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 95 }
      }
    };
    const cafNeckB: Pattern2DPiece = {
      id: 'pat-caf-nk-b',
      name: 'Caftan Collar Back',
      code: 'CL-B',
      fillHex: '#154B39',
      boardX: Number((12 + frontCollarW + 8).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [backCollarW, 0],
        [backCollarW, collarH],
        [0, collarH]
      ]),
      edgeCurves: {},
      arrangementZone: 'neck-band',
      customAzimuthDeg: 180,
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 95 }
      }
    };

    // Iconic Algerian Caftan Flared Bell/Trumpet Long Sleeves
    const cSlCapH = 11.6;
    const cSlLen = 46.5 * armLenScale;
    const cSlBicep = Math.max(15.6, 18.4 + bicepDeltaHalf);
    const cSlCuff = Math.max(17.0, 19.2 + bicepDeltaHalf * 0.35); // Flared ceremonial bell cuff!
    const cSlCx = Math.max(cSlBicep, cSlCuff) + 1;
    const makeCafSleeve = (id: string, name: string, code: string, boardX: number, zone: 'sleeve-left' | 'sleeve-right'): Pattern2DPiece => ({
      id,
      name,
      code,
      fillHex: '#124635',
      boardX,
      boardY: Number((22 + cafLen + 8).toFixed(1)),
      vertices: makeVerts([
        [cSlCx, 0],
        [cSlCx + cSlBicep, cSlCapH],
        [cSlCx + cSlCuff, cSlCapH + cSlLen],
        [cSlCx - cSlCuff, cSlCapH + cSlLen],
        [cSlCx - cSlBicep, cSlCapH]
      ]),
      edgeCurves: {
        0: { cpX: cSlCx + cSlBicep * 0.56, cpY: cSlCapH * 0.14 },
        4: { cpX: cSlCx - cSlBicep * 0.56, cpY: cSlCapH * 0.14 }
      },
      arrangementZone: zone,
      layerIndex: 0,
      anchorEdgeIndices: [0, 4],
      edgeFinishes: {
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 92 }
      }
    });
    const cafSlL = makeCafSleeve('pat-caf-sl-l', 'Caftan Left Bell Sleeve', 'SL-L', 10, 'sleeve-left');
    const cafSlR = makeCafSleeve('pat-caf-sl-r', 'Caftan Right Bell Sleeve', 'SL-R', Number((10 + cSlCx * 2 + 12).toFixed(1)), 'sleeve-right');

    // Traditional Gold-Embroidered Hzam Waist Sash (cinched cleanly at Layer 1 right around the Caftan waist!)
    const hzamHalfW = Math.max(16.8, (waistCm * 0.505) * 0.5);
    const hzamH = 6.8;
    const cafHzamF: Pattern2DPiece = {
      id: 'pat-caf-hzam-f',
      name: 'Hzam Waist Sash Front',
      code: 'HZ-F',
      fillHex: '#C9A246',
      boardX: Number((12 + frontCollarW + backCollarW + 18).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [hzamHalfW * 2, 0],
        [hzamHalfW * 2, hzamH],
        [0, hzamH]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-front',
      layerIndex: 1,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, foldStrength: 94 },
        2: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, foldStrength: 94 }
      }
    };
    const cafHzamB: Pattern2DPiece = {
      id: 'pat-caf-hzam-b',
      name: 'Hzam Waist Sash Back',
      code: 'HZ-B',
      fillHex: '#B8913A',
      boardX: Number((12 + frontCollarW + backCollarW + 18 + hzamHalfW * 2 + 6).toFixed(1)),
      boardY: 6,
      vertices: makeVerts([
        [0, 0],
        [hzamHalfW * 2, 0],
        [hzamHalfW * 2, hzamH],
        [0, hzamH]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-back',
      layerIndex: 1,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, foldStrength: 94 },
        2: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 92, foldStrength: 94 }
      }
    };

    const sewingLines: Pattern2DSewingLine[] = [
      // Traditional Sfifa/Aakad Center Front Placket (closed from collar to mid-thigh = top 62%, open lower front slit!)
      {
        id: 'sew-caf-cf',
        label: 'Caftan Sfifa Center Front Placket',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: cafFrontL.id, edgeIndex: 5, tStart: 0.38, tEnd: 1.0 },
        b: { pieceId: cafFrontR.id, edgeIndex: 1, tStart: 0.0, tEnd: 0.62 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Shoulders
      {
        id: 'sew-caf-sh-l',
        label: 'Caftan Left Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: cafFrontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: cafBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-sh-r',
        label: 'Caftan Right Shoulder',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: cafFrontR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: cafBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'turned',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Side seams with graceful lower Caftan side vents (top 82% sewn, bottom 18% open vent!)
      {
        id: 'sew-caf-side-l',
        label: 'Caftan Left Side (with Vent)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: cafFrontL.id, edgeIndex: 3, tStart: 0, tEnd: 0.82 },
        b: { pieceId: cafBack.id, edgeIndex: 5, tStart: 0.18, tEnd: 1.0 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-side-r',
        label: 'Caftan Right Side (with Vent)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: cafFrontR.id, edgeIndex: 3, tStart: 0.18, tEnd: 1.0 },
        b: { pieceId: cafBack.id, edgeIndex: 3, tStart: 0, tEnd: 0.82 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      // Mandarin Stand Collar seams
      {
        id: 'sew-caf-nk-fl',
        label: 'Caftan Collar Front Left',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: cafNeckF.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: cafFrontL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-nk-fr',
        label: 'Caftan Collar Front Right',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: cafNeckF.id, edgeIndex: 2, tStart: 0.5, tEnd: 1.0 },
        b: { pieceId: cafFrontR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-nk-b',
        label: 'Caftan Collar Back',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: cafNeckB.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: cafBack.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 175,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-nk-sh-l',
        label: 'Caftan Collar Left Join',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: cafNeckF.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: cafNeckB.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-nk-sh-r',
        label: 'Caftan Collar Right Join',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: cafNeckF.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: cafNeckB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      // Hzam Waist Sash side joins
      {
        id: 'sew-caf-hzam-l',
        label: 'Hzam Sash Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: cafHzamF.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: cafHzamB.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-hzam-r',
        label: 'Hzam Sash Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: cafHzamF.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: cafHzamB.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'piped-welted',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Bell Sleeves & Armholes
      {
        id: 'sew-caf-sl-l-under',
        label: 'Caftan Left Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: cafSlL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-sl-r-under',
        label: 'Caftan Right Sleeve Underarm',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: cafSlR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 97,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-arm-l-f',
        label: 'Caftan Left Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: cafFrontL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-arm-l-b',
        label: 'Caftan Left Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: cafBack.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-arm-r-f',
        label: 'Caftan Right Front Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: cafFrontR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-caf-arm-r-b',
        label: 'Caftan Right Back Armhole',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: cafBack.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: cafSlR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [cafNeckF, cafNeckB, cafFrontL, cafFrontR, cafBack, cafSlL, cafSlR, cafHzamF, cafHzamB],
      sewingLines
    };
  }

  // 3b-iv. ALGERIAN SEROUAL CHELKA — Fluid Draped Silk Split Palazzo Trousers (Companion to Karakou!)
  if (archetype === 'seroual-chelka') {
    const wbH = 5.4;
    const baseOutseamCm = Math.max(88, Math.min(108, heightCm * 0.562));
    const legLen = Math.max(76, Math.min(104, baseOutseamCm - wbH + (construction.hemDeltaCm || 0) * 0.65));
    const waistQuarter = Math.max(15.2, (waistCm * 0.99 + easeCm * 0.35) / 4);
    const hipQuarter = Math.max(waistQuarter + 3.2, (hipCm * 1.06 + easeCm * 0.65) / 4);
    const crotchDrop = Math.max(24.5, Math.min(31.5, waistToHipCm * 1.18 + 3.8));
    const frontExt = 4.2;
    const backExt = 6.2;
    // Wide draped palazzo Chelka legs!
    const hemHalf = Math.max(hipQuarter * 1.12, 26.5) * flare;

    const wbFront: Pattern2DPiece = {
      id: 'pat-ch-wb-f',
      name: 'Chelka Silk Waistband Front',
      code: 'WB-F',
      fillHex: '#EFE4CE',
      boardX: 10,
      boardY: 8,
      vertices: makeVerts([
        [0, 0],
        [waistQuarter * 2, 0],
        [waistQuarter * 2, wbH],
        [0, wbH]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-front',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 95, foldStrength: 92 }
      }
    };
    const wbBack: Pattern2DPiece = {
      id: 'pat-ch-wb-b',
      name: 'Chelka Silk Waistband Back',
      code: 'WB-B',
      fillHex: '#E7DAC0',
      boardX: Number((10 + waistQuarter * 2 + 8).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [0, 0],
        [waistQuarter * 2, 0],
        [waistQuarter * 2, wbH],
        [0, wbH]
      ]),
      edgeCurves: {},
      arrangementZone: 'waistband-back',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 95, foldStrength: 92 }
      }
    };

    const legY0 = Number((8 + wbH + 8).toFixed(1));
    const fColW = Math.max(hipQuarter + frontExt, hemHalf) + 4;
    const bColW = Math.max(hipQuarter + backExt, hemHalf) + 4;
    const outerHemShiftF = Math.max(0, hemHalf - hipQuarter) * 0.55;
    const innerHemShiftF = Math.max(0, hemHalf - (hipQuarter + frontExt)) * 0.45;
    const outerHemShiftB = Math.max(0, hemHalf - hipQuarter) * 0.55;
    const innerHemShiftB = Math.max(0, hemHalf - (hipQuarter + backExt)) * 0.45;

    // Front Right Leg: u=0 Outer Split Edge (-X), u=1 Center-Front Fly / Inseam
    const frontR: Pattern2DPiece = {
      id: 'pat-ch-fr',
      name: 'Chelka Front Right Leg',
      code: 'CH-FR',
      fillHex: '#EFE4CE',
      boardX: 10,
      boardY: legY0,
      vertices: makeVerts([
        [outerHemShiftF + (hipQuarter - waistQuarter) * 0.6, 0],
        [outerHemShiftF + hipQuarter, 0],
        [outerHemShiftF + hipQuarter, crotchDrop * 0.68],
        [outerHemShiftF + hipQuarter + frontExt, crotchDrop],
        [outerHemShiftF + hipQuarter + frontExt + innerHemShiftF, legLen],
        [0, legLen],
        [outerHemShiftF, crotchDrop]
      ]),
      edgeCurves: {
        2: { cpX: outerHemShiftF + hipQuarter + frontExt * 0.16, cpY: crotchDrop * 0.96 },
        6: { cpX: outerHemShiftF + (hipQuarter - waistQuarter) * 0.08, cpY: crotchDrop * 0.45 }
      },
      arrangementZone: 'leg-front-right',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish },
        5: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 88 }
      }
    };

    // Front Left Leg: u=0 Center-Front Fly / Inseam, u=1 Outer Split Edge (+X)
    const oxFL = outerHemShiftF + hipQuarter + frontExt + innerHemShiftF;
    const frontL: Pattern2DPiece = {
      id: 'pat-ch-fl',
      name: 'Chelka Front Left Leg',
      code: 'CH-FL',
      fillHex: '#EFE4CE',
      boardX: Number((10 + fColW + 6).toFixed(1)),
      boardY: legY0,
      vertices: makeVerts([
        [frontExt + innerHemShiftF, 0],
        [frontExt + innerHemShiftF + waistQuarter, 0],
        [oxFL - outerHemShiftF, crotchDrop],
        [oxFL, legLen],
        [0, legLen],
        [innerHemShiftF, crotchDrop],
        [frontExt + innerHemShiftF, crotchDrop * 0.68]
      ]),
      edgeCurves: {
        1: { cpX: oxFL - outerHemShiftF * 0.6, cpY: crotchDrop * 0.45 },
        5: { cpX: innerHemShiftF + frontExt * 0.84, cpY: crotchDrop * 0.96 }
      },
      arrangementZone: 'leg-front-left',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 88 },
        3: { ...EDGE_FINISH_PRESETS['folded-hem'].finish }
      }
    };

    // Back Left Leg: u=0 Outer Split Edge (+X), u=1 Center-Back Seat / Inseam
    const backL: Pattern2DPiece = {
      id: 'pat-ch-bl',
      name: 'Chelka Back Left Leg',
      code: 'CH-BL',
      fillHex: '#E7DAC0',
      boardX: Number((10 + fColW * 2 + 14).toFixed(1)),
      boardY: legY0,
      vertices: makeVerts([
        [outerHemShiftB + (hipQuarter - waistQuarter) * 0.6, 0],
        [outerHemShiftB + hipQuarter, 0],
        [outerHemShiftB + hipQuarter, crotchDrop * 0.64],
        [outerHemShiftB + hipQuarter + backExt, crotchDrop],
        [outerHemShiftB + hipQuarter + backExt + innerHemShiftB, legLen],
        [0, legLen],
        [outerHemShiftB, crotchDrop]
      ]),
      edgeCurves: {
        2: { cpX: outerHemShiftB + hipQuarter + backExt * 0.20, cpY: crotchDrop * 0.96 },
        6: { cpX: outerHemShiftB + (hipQuarter - waistQuarter) * 0.08, cpY: crotchDrop * 0.45 }
      },
      arrangementZone: 'leg-back-left',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish },
        5: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 88 }
      }
    };

    // Back Right Leg: u=0 Center-Back Seat / Inseam, u=1 Outer Split Edge (-X)
    const oxBR = outerHemShiftB + hipQuarter + backExt + innerHemShiftB;
    const backR: Pattern2DPiece = {
      id: 'pat-ch-br',
      name: 'Chelka Back Right Leg',
      code: 'CH-BR',
      fillHex: '#E7DAC0',
      boardX: Number((10 + fColW * 2 + bColW + 20).toFixed(1)),
      boardY: legY0,
      vertices: makeVerts([
        [backExt + innerHemShiftB, 0],
        [backExt + innerHemShiftB + waistQuarter, 0],
        [oxBR - outerHemShiftB, crotchDrop],
        [oxBR, legLen],
        [0, legLen],
        [innerHemShiftB, crotchDrop],
        [backExt + innerHemShiftB, crotchDrop * 0.64]
      ]),
      edgeCurves: {
        1: { cpX: oxBR - outerHemShiftB * 0.6, cpY: crotchDrop * 0.45 },
        5: { cpX: innerHemShiftB + backExt * 0.80, cpY: crotchDrop * 0.96 }
      },
      arrangementZone: 'leg-back-right',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        2: { ...EDGE_FINISH_PRESETS['piping'].finish, foldStrength: 88 },
        3: { ...EDGE_FINISH_PRESETS['folded-hem'].finish }
      }
    };

    const sewingLines: Pattern2DSewingLine[] = [
      // Waistband side seams
      {
        id: 'sew-ch-wb-l',
        label: 'Chelka WB Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: wbFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-wb-r',
        label: 'Chelka WB Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: wbFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: wbBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Waistband to 4 legs
      {
        id: 'sew-ch-wb-fr',
        label: 'WB to Front Right',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: wbFront.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: frontR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-wb-fl',
        label: 'WB to Front Left',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[2],
        a: { pieceId: wbFront.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: frontL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-wb-bl',
        label: 'WB to Back Left',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0.5, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-wb-br',
        label: 'WB to Back Right',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: wbBack.id, edgeIndex: 2, tStart: 0, tEnd: 0.5 },
        b: { pieceId: backR.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Center Front Fly & Center Back Seat
      {
        id: 'sew-ch-fly-hi',
        label: 'Center Front Upper',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: frontR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: frontL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-fly-lo',
        label: 'Center Front Crotch',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: frontR.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: frontL.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-seat-hi',
        label: 'Center Back Upper',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: backL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-seat-lo',
        label: 'Center Back Crotch',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: backL.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      // Outer Hip Seams (closed down to upper thigh — lower outer edges stay OPEN for iconic Seroual Chelka split drape!)
      {
        id: 'sew-ch-hip-r',
        label: 'Chelka Right Hip (Above Split)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: frontR.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-hip-l',
        label: 'Chelka Left Hip (Above Split)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: frontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      // Upper outer thigh stitched 26% below hip, then open Chelka split all the way to ankle!
      {
        id: 'sew-ch-split-r',
        label: 'Chelka Right Upper Thigh (Split Below)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: frontR.id, edgeIndex: 5, tStart: 0.74, tEnd: 1.0 },
        b: { pieceId: backR.id, edgeIndex: 2, tStart: 0.0, tEnd: 0.26 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-split-l',
        label: 'Chelka Left Upper Thigh (Split Below)',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: frontL.id, edgeIndex: 2, tStart: 0.0, tEnd: 0.26 },
        b: { pieceId: backL.id, edgeIndex: 5, tStart: 0.74, tEnd: 1.0 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 96,
        seamPress: 'flat'
      },
      // Full Inner Leg Inseams (crotch to ankle)
      {
        id: 'sew-ch-in-r',
        label: 'Chelka Right Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[0],
        a: { pieceId: frontR.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: backR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      },
      {
        id: 'sew-ch-in-l',
        label: 'Chelka Left Inseam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: frontL.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: backL.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        seamPress: 'flat'
      }
    ];

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [wbFront, wbBack, frontR, frontL, backL, backR],
      sewingLines
    };
  }

  // 3c. STRAPLESS CONTOURED CORSET — Sculpted Sweetheart Bustier (Bust-to-Low-Waist, ZERO neck straps!)
  if (archetype === 'corset-peplum') {
    const bustHalf = Math.max(17.5, (bustCm * 0.485 + easeCm * 0.5) * 0.5);
    const waistHalf = Math.max(14.5, (waistCm * 0.485 + easeCm * 0.5) * 0.5);
    const lowHipHalf = Math.max(waistHalf * 1.12, (hipCm * 0.495 + easeCm * 0.45) * 0.5);
    const corsetH = 34.0;
    const waistRowY = 22.5;
    const cxC = Math.max(bustHalf, lowHipHalf) + 2;

    const corsetFront: Pattern2DPiece = {
      id: 'pat-corset-f',
      name: 'Corset Front Bustier',
      code: 'CS-F',
      fillHex: '#F7F4EE',
      boardX: 10,
      boardY: 12,
      vertices: makeVerts([
        [cxC - bustHalf, 2.2],             // 0: Upper Right Underarm (-X)
        [cxC, 4.2],                        // 1: Sweetheart Center Dip
        [cxC + bustHalf, 2.2],             // 2: Upper Left Underarm (+X)
        [cxC + waistHalf, waistRowY],      // 3: Waist Left (+X)
        [cxC + lowHipHalf, corsetH],       // 4: Low Front Left (+X)
        [cxC, corsetH + 2.2],              // 5: Pointed Basque Front Hem
        [cxC - lowHipHalf, corsetH],       // 6: Low Front Right (-X)
        [cxC - waistHalf, waistRowY]       // 7: Waist Right (-X)
      ]),
      edgeCurves: {
        0: { cpX: cxC - bustHalf * 0.48, cpY: 0.4 }, // Right sweetheart bust arch
        1: { cpX: cxC + bustHalf * 0.48, cpY: 0.4 }, // Left sweetheart bust arch
        2: { cpX: cxC + (bustHalf + waistHalf) * 0.48, cpY: waistRowY * 0.56 }, // Left upper side waist contour
        7: { cpX: cxC - (bustHalf + waistHalf) * 0.48, cpY: waistRowY * 0.56 }  // Right upper side waist contour
      },
      arrangementZone: 'corset-front',
      layerIndex: 0,
      anchorEdgeIndices: [0, 1],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 96, elasticStrength: 78, contactGrip: 88 },
        1: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 96, elasticStrength: 78, contactGrip: 88 },
        4: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 97, elasticStrength: 58, contactGrip: 84 },
        5: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 97, elasticStrength: 58, contactGrip: 84 }
      }
    };

    const corsetBack: Pattern2DPiece = {
      id: 'pat-corset-b',
      name: 'Corset Back Panel',
      code: 'CS-B',
      fillHex: '#F2EEE6',
      boardX: Number((10 + cxC * 2 + 10).toFixed(1)),
      boardY: 12,
      vertices: makeVerts([
        [cxC - bustHalf * 0.96, 2.2],       // 0: Upper Left (+X on avatar back)
        [cxC + bustHalf * 0.96, 2.2],       // 1: Upper Right (-X on avatar back)
        [cxC + waistHalf * 0.96, waistRowY],// 2: Waist Right (-X)
        [cxC + lowHipHalf * 0.96, corsetH], // 3: Low Back Right (-X)
        [cxC - lowHipHalf * 0.96, corsetH], // 4: Low Back Left (+X)
        [cxC - waistHalf * 0.96, waistRowY] // 5: Waist Left (+X)
      ]),
      edgeCurves: {
        0: { cpX: cxC, cpY: 2.8 }, // Gentle back neckline curve
        1: { cpX: cxC + (bustHalf + waistHalf) * 0.47, cpY: waistRowY * 0.56 }, // Right upper side waist contour
        5: { cpX: cxC - (bustHalf + waistHalf) * 0.47, cpY: waistRowY * 0.56 }  // Left upper side waist contour
      },
      arrangementZone: 'corset-back',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 96, elasticStrength: 78, contactGrip: 88 },
        3: { ...EDGE_FINISH_PRESETS['piping'].finish, elasticEnabled: true, elasticRatioPct: 97, elasticStrength: 58, contactGrip: 84 }
      }
    };

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [corsetFront, corsetBack],
      sewingLines: [
        // Left Side Upper (Front +X edge 2 <-> Back +X edge 5)
        {
          id: 'sew-cs-l-hi',
          label: 'Corset Left Side Upper',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: corsetFront.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          b: { pieceId: corsetBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'flat-felled',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        // Left Side Lower (Front +X edge 3 <-> Back +X edge 4)
        {
          id: 'sew-cs-l-lo',
          label: 'Corset Left Side Lower',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: corsetFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: corsetBack.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'flat-felled',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        // Right Side Upper (Front -X edge 7 <-> Back -X edge 1)
        {
          id: 'sew-cs-r-hi',
          label: 'Corset Right Side Upper',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: corsetFront.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          b: { pieceId: corsetBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'flat-felled',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        // Right Side Lower (Front -X edge 6 <-> Back -X edge 2)
        {
          id: 'sew-cs-r-lo',
          label: 'Corset Right Side Lower',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: corsetFront.id, edgeIndex: 6, tStart: 0, tEnd: 1 },
          b: { pieceId: corsetBack.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'flat-felled',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        }
      ]
    };
  }

  // 3d. COUTURE SHOULDER CAPE — Sculpted Open-Front Flowing Shoulder Cape (Back + Front Left + Front Right)
  if (archetype === 'couture-cape') {
    const neckHalf = 8.2;
    const capeLen = Math.max(54, 72 + (construction.hemDeltaCm || 0) * 0.7);
    const backShoulderHalf = 22.0;
    const backHemHalf = Math.max(46, 54 * flare);
    const frontHemW = Math.max(24, 29 * flare);
    const cxCp = backHemHalf + 2;

    const capeBack: Pattern2DPiece = {
      id: 'pat-cape-b',
      name: 'Cape Back Cascade',
      code: 'CP-B',
      fillHex: '#F2EEE6',
      boardX: 8,
      boardY: 10,
      vertices: makeVerts([
        [cxCp - neckHalf, 0],            // 0: Neck Left (+X)
        [cxCp + neckHalf, 0],            // 1: Neck Right (-X)
        [cxCp + backShoulderHalf, 6.4],  // 2: Rounded Shoulder Slope Right (-X)
        [cxCp + backHemHalf, capeLen],   // 3: Hem Right (-X)
        [cxCp - backHemHalf, capeLen],   // 4: Hem Left (+X)
        [cxCp - backShoulderHalf, 6.4]   // 5: Rounded Shoulder Slope Left (+X)
      ]),
      edgeCurves: {
        0: { cpX: cxCp, cpY: 2.8 },
        1: { cpX: cxCp + (neckHalf + backShoulderHalf) * 0.52, cpY: 2.1 },
        3: { cpX: cxCp, cpY: capeLen + 6.5 },
        5: { cpX: cxCp - (neckHalf + backShoulderHalf) * 0.52, cpY: 2.1 }
      },
      arrangementZone: 'cape-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 5],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 92, elasticStrength: 86, contactGrip: 88 }
      }
    };

    const capeFrontL: Pattern2DPiece = {
      id: 'pat-cape-fl',
      name: 'Cape Front Left',
      code: 'CP-FL',
      fillHex: '#F7F4EE',
      boardX: Number((10 + cxCp * 2 + 8).toFixed(1)),
      boardY: 10,
      vertices: makeVerts([
        [0, 6.2],                        // 0: CF Neck Opening
        [neckHalf, 0],                   // 1: Neck Point
        [backShoulderHalf, 6.4],         // 2: Rounded Outer Shoulder (+X)
        [frontHemW, capeLen * 0.92],     // 3: Outer Hem (+X)
        [0, capeLen * 0.92]              // 4: CF Hem
      ]),
      edgeCurves: {
        0: { cpX: neckHalf * 0.42, cpY: 5.5 },
        1: { cpX: (neckHalf + backShoulderHalf) * 0.52, cpY: 2.1 },
        3: { cpX: frontHemW * 0.5, cpY: capeLen * 0.92 + 3.0 }
      },
      arrangementZone: 'cape-front-left',
      layerIndex: 0,
      anchorEdgeIndices: [1],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 92, elasticStrength: 86, contactGrip: 88 }
      }
    };

    const oxFr = frontHemW + 2;
    const capeFrontR: Pattern2DPiece = {
      id: 'pat-cape-fr',
      name: 'Cape Front Right',
      code: 'CP-FR',
      fillHex: '#F7F4EE',
      boardX: Number((10 + cxCp * 2 + 8 + frontHemW + 8).toFixed(1)),
      boardY: 10,
      vertices: makeVerts([
        [oxFr - neckHalf, 0],                // 0: Neck Point
        [oxFr, 6.2],                         // 1: CF Neck Opening
        [oxFr, capeLen * 0.92],              // 2: CF Hem
        [oxFr - frontHemW, capeLen * 0.92],  // 3: Outer Hem (-X)
        [oxFr - backShoulderHalf, 6.4]       // 4: Rounded Outer Shoulder (-X)
      ]),
      edgeCurves: {
        0: { cpX: oxFr - neckHalf * 0.42, cpY: 5.5 },
        2: { cpX: oxFr - frontHemW * 0.5, cpY: capeLen * 0.92 + 3.0 },
        4: { cpX: oxFr - (neckHalf + backShoulderHalf) * 0.52, cpY: 2.1 }
      },
      arrangementZone: 'cape-front-right',
      layerIndex: 0,
      anchorEdgeIndices: [4],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['neck-band'].finish, elasticRatioPct: 92, elasticStrength: 86, contactGrip: 88 }
      }
    };

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [capeBack, capeFrontL, capeFrontR],
      sewingLines: [
        // Left Shoulder (+X): Cape Front Left (edge 1) <-> Cape Back Left (edge 5)
        {
          id: 'sew-cp-sh-l',
          label: 'Cape Left Shoulder',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: capeFrontL.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: capeBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        // Right Shoulder (-X): Cape Front Right (edge 4) <-> Cape Back Right (edge 1)
        {
          id: 'sew-cp-sh-r',
          label: 'Cape Right Shoulder',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: capeFrontR.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
          b: { pieceId: capeBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        // Front Throat Collar Clasp (top 10% of CF opening) so the cape hangs naturally from the shoulders!
        {
          id: 'sew-cp-clasp',
          label: 'Cape Throat Collar Clasp',
          kind: 'free',
          colorHex: CLO_SEWING_PALETTE[3],
          a: { pieceId: capeFrontL.id, edgeIndex: 4, tStart: 0.90, tEnd: 1.0 },
          b: { pieceId: capeFrontR.id, edgeIndex: 1, tStart: 0.0, tEnd: 0.10 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        }
      ]
    };
  }

  // 3e. DRAPED TUNIC / BODYCON TIGHT TUNIC / SCULPTED RIB TANK — Contoured Upper Bodice (Zero Floating Chest Gap!)
  if (archetype === 'draped-tunic' || archetype === 'tight-tunic' || archetype === 'fitted-tank') {
    const isTightTunic = archetype === 'tight-tunic';
    const isTank = archetype === 'fitted-tank';
    // Sculpted upper torso fit: fitted-tank & tight-tunic use negative-ease knit contour; draped-tunic hugs bust/waist cleanly before draping softly over hips!
    const chestHalf = isTank
      ? (bustCm * 0.448 + Math.min(easeCm, 1.0) * 0.15) * 0.5
      : isTightTunic
        ? (bustCm * 0.456 + Math.min(easeCm, 1.2) * 0.18) * 0.5
        : (bustCm * 0.474 + easeCm * 0.25) * 0.5;
    const waistHalf = isTank
      ? (waistCm * 0.444 + Math.min(easeCm, 1.0) * 0.15) * 0.5
      : isTightTunic
        ? (waistCm * 0.454 + Math.min(easeCm, 1.2) * 0.18) * 0.5
        : (waistCm * 0.492 + easeCm * 0.28) * 0.5;
    const hemHalf = isTank
      ? Math.max(waistHalf * 1.04, (hipCm * 0.455) * 0.5)
      : isTightTunic
        ? Math.max(waistHalf * 1.08, (hipCm * 0.476) * 0.5)
        : Math.max(chestHalf * 1.10, (hipCm * 0.545 + easeCm * 0.4) * 0.5) * flare;
    const shoulderHalf = isTank
      ? Math.max(chestHalf * 0.72, 13.8)
      : isTightTunic
        ? Math.max(chestHalf * 0.80, 16.0)
        : Math.max(chestHalf * 0.80, 16.8);
    const neckHalf = isTank ? 8.6 : isTightTunic ? 7.8 : 8.0;
    const armholeDrop = isTank ? 18.8 : isTightTunic ? 18.4 : 19.0;
    const tunicLen = isTank
      ? Math.max(42, Math.min(50, heightCm * 0.278) + (construction.hemDeltaCm || 0) * 0.5)
      : Math.max(58, (isTightTunic ? 67 : 70) + (construction.hemDeltaCm || 0) * 0.7);
    // Natural waist sits ~39cm below collar apex (side seam curves cleanly inward through waist!)
    const waistSideY = isTank
      ? armholeDrop + (tunicLen - armholeDrop) * 0.58
      : Math.min(tunicLen * 0.62, 39.5);
    const cxT = Math.max(chestHalf, hemHalf, shoulderHalf) + 2;

    const tunicFront: Pattern2DPiece = {
      id: 'pat-tunic-f',
      name: isTank ? 'Rib Tank Front' : isTightTunic ? 'Tight Tunic Front' : 'Tunic Front',
      code: isTank ? 'TK-F' : 'TN-F',
      fillHex: '#F7F4EE',
      boardX: 10,
      boardY: 8,
      vertices: makeVerts([
        [cxT - neckHalf, 0],
        [cxT + neckHalf, 0],
        [cxT + shoulderHalf, isTank ? 2.2 : 2.8],
        [cxT + chestHalf, armholeDrop],
        [cxT + hemHalf, tunicLen],
        [cxT - hemHalf, tunicLen],
        [cxT - chestHalf, armholeDrop],
        [cxT - shoulderHalf, isTank ? 2.2 : 2.8]
      ]),
      edgeCurves: {
        0: { cpX: cxT, cpY: isTank ? 10.6 : isTightTunic ? 7.6 : 8.6 },
        2: { cpX: cxT + shoulderHalf * (isTank ? 0.68 : 0.78), cpY: armholeDrop * 0.76 },
        3: { cpX: cxT + waistHalf, cpY: waistSideY },
        4: { cpX: cxT, cpY: tunicLen + (isTank || isTightTunic ? 1.0 : 2.4) },
        5: { cpX: cxT - waistHalf, cpY: waistSideY },
        6: { cpX: cxT - shoulderHalf * (isTank ? 0.68 : 0.78), cpY: armholeDrop * 0.76 }
      },
      arrangementZone: 'bodice-front',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes:
        isTank || isTightTunic
          ? {
              0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticRatioPct: 92, contactGrip: 86 },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 90, contactGrip: 86 }
            }
          : {
              0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticRatioPct: 97, contactGrip: 70 }
            }
    };

    const tunicBack: Pattern2DPiece = {
      id: 'pat-tunic-b',
      name: isTank ? 'Rib Tank Back' : isTightTunic ? 'Tight Tunic Back' : 'Tunic Back',
      code: isTank ? 'TK-B' : 'TN-B',
      fillHex: '#F2EEE6',
      boardX: Number((10 + cxT * 2 + 10).toFixed(1)),
      boardY: 8,
      vertices: makeVerts([
        [cxT - (neckHalf - 0.3), 0],
        [cxT + (neckHalf - 0.3), 0],
        [cxT + shoulderHalf, isTank ? 2.2 : 2.8],
        [cxT + chestHalf * 0.96, armholeDrop],
        [cxT + hemHalf * 0.96, tunicLen],
        [cxT - hemHalf * 0.96, tunicLen],
        [cxT - chestHalf * 0.96, armholeDrop],
        [cxT - shoulderHalf, isTank ? 2.2 : 2.8]
      ]),
      edgeCurves: {
        0: { cpX: cxT, cpY: isTank ? 6.4 : 2.8 },
        2: { cpX: cxT + shoulderHalf * (isTank ? 0.66 : 0.80), cpY: armholeDrop * 0.76 },
        3: { cpX: cxT + waistHalf * 0.95, cpY: waistSideY },
        4: { cpX: cxT, cpY: tunicLen + (isTank || isTightTunic ? 1.0 : 2.4) },
        5: { cpX: cxT - waistHalf * 0.95, cpY: waistSideY },
        6: { cpX: cxT - shoulderHalf * (isTank ? 0.66 : 0.80), cpY: armholeDrop * 0.76 }
      },
      arrangementZone: 'bodice-back',
      layerIndex: 0,
      anchorEdgeIndices: [1, 7],
      edgeFinishes:
        isTank || isTightTunic
          ? {
              0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticRatioPct: 92, contactGrip: 86 },
              4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 90, contactGrip: 86 }
            }
          : {
              0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish, elasticRatioPct: 97, contactGrip: 70 }
            }
    };

    return {
      version: 1,
      archetypeId: archetype,
      pieces: [tunicFront, tunicBack],
      sewingLines: [
        {
          id: 'sew-tn-sh-l',
          label: 'Left Shoulder',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: tunicFront.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: tunicBack.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: isTank || isTightTunic ? 'overlock-stretch' : 'standard',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-tn-sh-r',
          label: 'Right Shoulder',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[1],
          a: { pieceId: tunicFront.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
          b: { pieceId: tunicBack.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: isTank || isTightTunic ? 'overlock-stretch' : 'standard',
          foldAngleDeg: 180,
          strength: 99,
          stayTape: true,
          seamPress: 'flat'
        },
        {
          id: 'sew-tn-side-l',
          label: 'Left Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: tunicFront.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          b: { pieceId: tunicBack.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: isTank || isTightTunic ? 'overlock-stretch' : 'standard',
          foldAngleDeg: 180,
          strength: 97,
          seamPress: 'flat'
        },
        {
          id: 'sew-tn-side-r',
          label: 'Right Side',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[2],
          a: { pieceId: tunicFront.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
          b: { pieceId: tunicBack.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: isTank || isTightTunic ? 'overlock-stretch' : 'standard',
          foldAngleDeg: 180,
          strength: 97,
          seamPress: 'flat'
        }
      ]
    };
  }

  // 4. DEFAULT COUTURE BODICE / DRESS / GOWN / CROP TOP — Sculpted Bodice + Skirt Panels!
  const isCrop = archetype === 'cropped-top';
  const isGown = archetype === 'wrap-gown' || archetype === 'ballgown';
  // True skin-skimming bust & waist fit for crop top and couture bodices (no loose chest air gap!)
  const chestHalf = isCrop
    ? (bustCm * 0.458 + Math.min(easeCm, 1.5) * 0.2) * 0.5
    : (bustCm * 0.482 + easeCm * 0.35) * 0.5;
  const waistHalf = isCrop
    ? (waistCm * 0.448 + Math.min(easeCm, 1.5) * 0.18) * 0.5
    : (waistCm * 0.476 + easeCm * 0.32) * 0.5;
  const hipHalf = (hipCm * 0.505 + easeCm * 0.45) * 0.5;
  const shoulderHalf = Math.max(chestHalf * 0.78, isCrop ? 16.2 : 17.0);
  const armholeDrop = isCrop ? 18.4 : 19.2;
  const bodiceH = isCrop ? 34.5 : 38.5;
  const skirtH = isCrop ? 0 : Math.max(40, (isGown ? 90 : 56) + (construction.hemDeltaCm || 0));
  const hemHalf = hipHalf * (isGown ? 1.48 * flare : 1.24 * flare);
  const cxB = Math.max(chestHalf, shoulderHalf) + 2;

  const frontBodice: Pattern2DPiece = {
    id: 'pat-bodice-f',
    name: 'Front Bodice',
    code: 'BD-F',
    fillHex: '#F7F4EE',
    boardX: 10,
    boardY: 8,
    vertices: makeVerts([
      [cxB - 7.8, 0],                    // 0: Neck Right (2D Left)
      [cxB + 7.8, 0],                    // 1: Neck Left (2D Right)
      [cxB + shoulderHalf, 3.0],         // 2: Shoulder Left (2D Right)
      [cxB + chestHalf, armholeDrop],    // 3: Armhole Bottom Left (2D Right)
      [cxB + waistHalf, bodiceH],        // 4: Waist Left (2D Right)
      [cxB - waistHalf, bodiceH],        // 5: Waist Right (2D Left)
      [cxB - chestHalf, armholeDrop],    // 6: Armhole Bottom Right (2D Left)
      [cxB - shoulderHalf, 3.0]          // 7: Shoulder Right (2D Left)
    ]),
    edgeCurves: {
      0: { cpX: cxB, cpY: 9.2 }, // Scoop front neckline
      2: { cpX: cxB + shoulderHalf * 0.76, cpY: armholeDrop * 0.78 },
      3: { cpX: cxB + (chestHalf + waistHalf) * 0.48, cpY: bodiceH * 0.74 },
      5: { cpX: cxB - (chestHalf + waistHalf) * 0.48, cpY: bodiceH * 0.74 },
      6: { cpX: cxB - shoulderHalf * 0.76, cpY: armholeDrop * 0.78 }
    },
    arrangementZone: 'bodice-front',
    layerIndex: 0,
    anchorEdgeIndices: [1, 7],
    edgeFinishes: isCrop
      ? {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish },
          4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 90, contactGrip: 88 }
        }
      : {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish }
        }
  };

  const backBodice: Pattern2DPiece = {
    id: 'pat-bodice-b',
    name: 'Back Bodice',
    code: 'BD-B',
    fillHex: '#F2EEE6',
    boardX: Number((10 + cxB * 2 + 10).toFixed(1)),
    boardY: 8,
    vertices: makeVerts([
      [cxB - 7.6, 0],
      [cxB + 7.6, 0],
      [cxB + shoulderHalf, 3.0],
      [cxB + chestHalf * 0.96, armholeDrop],
      [cxB + waistHalf * 0.95, bodiceH],
      [cxB - waistHalf * 0.95, bodiceH],
      [cxB - chestHalf * 0.96, armholeDrop],
      [cxB - shoulderHalf, 3.0]
    ]),
    edgeCurves: {
      0: { cpX: cxB, cpY: 3.2 },
      2: { cpX: cxB + shoulderHalf * 0.80, cpY: armholeDrop * 0.76 },
      6: { cpX: cxB - shoulderHalf * 0.80, cpY: armholeDrop * 0.76 }
    },
    arrangementZone: 'bodice-back',
    layerIndex: 0,
    anchorEdgeIndices: [1, 7],
    edgeFinishes: isCrop
      ? {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish },
          4: { ...EDGE_FINISH_PRESETS['folded-hem'].finish, elasticRatioPct: 90, contactGrip: 88 }
        }
      : {
          0: { ...EDGE_FINISH_PRESETS['bias-binding'].finish }
        }
  };

  const pieces: Pattern2DPiece[] = [frontBodice, backBodice];
  const sewingLines: Pattern2DSewingLine[] = [
    // Avatar Left Shoulder (+X): Front 2D Right (edge 1) <-> Back 2D Left (edge 7) — Stay-Taped!
    {
      id: 'sew-bd-sh-l',
      label: 'Left Shoulder Seam',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[1],
      a: { pieceId: frontBodice.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
      b: { pieceId: backBodice.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 99,
      foldStrength: 35,
      gatherRatioPct: 100,
      stayTape: true,
      seamPress: 'flat'
    },
    // Avatar Right Shoulder (-X): Front 2D Left (edge 7) <-> Back 2D Right (edge 1) — Stay-Taped!
    {
      id: 'sew-bd-sh-r',
      label: 'Right Shoulder Seam',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[1],
      a: { pieceId: frontBodice.id, edgeIndex: 7, tStart: 0, tEnd: 1 },
      b: { pieceId: backBodice.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 99,
      foldStrength: 35,
      gatherRatioPct: 100,
      stayTape: true,
      seamPress: 'flat'
    },
    // Avatar Left Side (+X): Front 2D Right (edge 3) <-> Back 2D Left (edge 5)
    {
      id: 'sew-bd-side-l',
      label: 'Bodice Left Side',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[0],
      a: { pieceId: frontBodice.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
      b: { pieceId: backBodice.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 94,
      foldStrength: 28,
      gatherRatioPct: 100,
      seamPress: 'flat'
    },
    // Avatar Right Side (-X): Front 2D Left (edge 5) <-> Back 2D Right (edge 3)
    {
      id: 'sew-bd-side-r',
      label: 'Bodice Right Side',
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[2],
      a: { pieceId: frontBodice.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
      b: { pieceId: backBodice.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'standard',
      foldAngleDeg: 180,
      strength: 94,
      foldStrength: 28,
      gatherRatioPct: 100,
      seamPress: 'flat'
    }
  ];

  if (!isCrop && skirtH > 0) {
    const cxS = Math.max(waistHalf, hipHalf, hemHalf) + 2;
    const frontDressSkirt: Pattern2DPiece = {
      id: 'pat-dress-sk-f',
      name: 'Front Skirt',
      code: 'DS-F',
      fillHex: '#F7F4EE',
      boardX: 6,
      boardY: Number((8 + bodiceH + 8).toFixed(1)),
      vertices: makeVerts([
        [cxS - waistHalf, 0],
        [cxS + waistHalf, 0],
        [cxS + hipHalf, 19],
        [cxS + hemHalf, skirtH],
        [cxS - hemHalf, skirtH],
        [cxS - hipHalf, 19]
      ]),
      edgeCurves: {
        0: { cpX: cxS, cpY: 1.0 },
        1: { cpX: cxS + hipHalf * 1.03, cpY: 9.5 },
        3: { cpX: cxS, cpY: skirtH + 2.0 },
        5: { cpX: cxS - hipHalf * 1.03, cpY: 9.5 }
      },
      arrangementZone: 'skirt-front',
      layerIndex: 0,
      anchorEdgeIndices: []
    };

    const backDressSkirt: Pattern2DPiece = {
      id: 'pat-dress-sk-b',
      name: 'Back Skirt',
      code: 'DS-B',
      fillHex: '#F2EEE6',
      boardX: Number((6 + cxS * 2 + 8).toFixed(1)),
      boardY: Number((8 + bodiceH + 8).toFixed(1)),
      vertices: makeVerts([
        [cxS - waistHalf * 0.96, 0],
        [cxS + waistHalf * 0.96, 0],
        [cxS + hipHalf * 0.96, 19],
        [cxS + hemHalf * 0.98, skirtH],
        [cxS - hemHalf * 0.98, skirtH],
        [cxS - hipHalf * 0.96, 19]
      ]),
      edgeCurves: {
        0: { cpX: cxS, cpY: 1.0 },
        1: { cpX: cxS + hipHalf * 1.0, cpY: 9.5 },
        3: { cpX: cxS, cpY: skirtH + 2.0 },
        5: { cpX: cxS - hipHalf * 1.0, cpY: 9.5 }
      },
      arrangementZone: 'skirt-back',
      layerIndex: 0,
      anchorEdgeIndices: []
    };

    pieces.push(frontDressSkirt, backDressSkirt);
    sewingLines.push(
      {
        id: 'sew-waist-f',
        label: 'Front Waist Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[4],
        a: { pieceId: frontBodice.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: frontDressSkirt.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-waist-b',
        label: 'Back Waist Seam',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[5],
        a: { pieceId: backBodice.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: backDressSkirt.id, edgeIndex: 0, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: 'sew-sk-side-r-hi',
        label: 'Skirt Right Hip',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: frontDressSkirt.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: backDressSkirt.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180
      },
      {
        id: 'sew-sk-side-r-lo',
        label: 'Skirt Right Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[6],
        a: { pieceId: frontDressSkirt.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        b: { pieceId: backDressSkirt.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180
      },
      {
        id: 'sew-sk-side-l-hi',
        label: 'Skirt Left Hip',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: frontDressSkirt.id, edgeIndex: 5, tStart: 0, tEnd: 1 },
        b: { pieceId: backDressSkirt.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180
      },
      {
        id: 'sew-sk-side-l-lo',
        label: 'Skirt Left Side',
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[7],
        a: { pieceId: frontDressSkirt.id, edgeIndex: 4, tStart: 0, tEnd: 1 },
        b: { pieceId: backDressSkirt.id, edgeIndex: 2, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180
      }
    );
  }

  return {
    version: 1,
    archetypeId: archetype,
    pieces,
    sewingLines
  };
}

/**
 * Builds a pure, minimal Simple Cloth drape sheet (square woven shawl draped organically over the shoulders)
 * ideal for inspecting authentic fabric physics (Silk Chiffon vs Wool vs Denim vs Leather vs Power Lycra).
 */
export function buildSimpleClothPatternDocument(
  measurements: BodyMeasurements,
  style: 'shawl' | 'skirt-wrap' = 'shawl'
): Pattern2DDocument {
  if (style === 'skirt-wrap') {
    const waistCm = Math.max(58, Math.min(120, measurements.waist || 70));
    const widthCm = Number((waistCm * 1.18).toFixed(1));
    const lenCm = 62;
    const panel: Pattern2DPiece = {
      id: 'pat-simple-wrap',
      name: 'Simple Cloth Wrap',
      code: 'CL-W',
      fillHex: '#F7F4EE',
      boardX: 12,
      boardY: 12,
      vertices: makeVerts([
        [0, 0],
        [widthCm, 0],
        [widthCm, lenCm],
        [0, lenCm]
      ]),
      edgeCurves: {},
      arrangementZone: 'skirt-front',
      layerIndex: 0,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS['waist-hip-elastic'].finish, elasticRatioPct: 84, elasticStrength: 96, contactGrip: 96 }
      }
    };
    return {
      version: 1,
      archetypeId: 'midi-skirt',
      pieces: [panel],
      sewingLines: [
        {
          id: 'sew-simple-wrap-side',
          label: 'Wrap Closure Seam',
          kind: 'segment',
          colorHex: CLO_SEWING_PALETTE[0],
          a: { pieceId: panel.id, edgeIndex: 1, tStart: 0, tEnd: 1 },
          b: { pieceId: panel.id, edgeIndex: 3, tStart: 0, tEnd: 1 },
          reversed: true,
          seamType: 'standard',
          foldAngleDeg: 180,
          strength: 98,
          stayTape: true,
          seamPress: 'flat'
        }
      ]
    };
  }

  // Pure Simple Cloth Shoulder Drape Swatch: single flat rectangular woven panel draped cleanly over the shoulder!
  const sheetW = 34;
  const sheetH = 76;
  const shawl: Pattern2DPiece = {
    id: 'pat-simple-cloth',
    name: 'Simple Cloth Sheet',
    code: 'CL-01',
    fillHex: '#F7F4EE',
    boardX: 12,
    boardY: 12,
    vertices: makeVerts([
      [0, 0],
      [sheetW, 0],
      [sheetW, sheetH],
      [0, sheetH]
    ]),
    edgeCurves: {},
    arrangementZone: 'simple-cloth',
    layerIndex: 0,
    anchorEdgeIndices: []
  };
  return {
    version: 1,
    archetypeId: 'couture-cape',
    pieces: [shawl],
    sewingLines: []
  };
}

/**
 * Toggles a genuine Multi-Layer (`layerIndex: 1`) outer draped overskirt / shell overlay on ANY garment.
 * Adds contrasting outer panels sewn cleanly along the garment's waist or shoulders with +14mm layer offset
 * for authentic multi-layer cloth stacking & self-collision!
 */
export function toggleGarmentMultiLayer(doc: Pattern2DDocument): Pattern2DDocument {
  const hasOverlay = doc.pieces.some(p => p.id.startsWith('pat-ml-overlay-'));
  if (hasOverlay) {
    const removedIds = new Set(
      doc.pieces.filter(p => p.id.startsWith('pat-ml-overlay-')).map(p => p.id)
    );
    return {
      ...doc,
      version: doc.version + 1,
      pieces: doc.pieces.filter(p => !removedIds.has(p.id)),
      sewingLines: doc.sewingLines.filter(
        s => !removedIds.has(s.a.pieceId) && !removedIds.has(s.b.pieceId)
      )
    };
  }

  // Clone primary skirt/bodice base pieces into a slightly wider, slightly shorter `layerIndex: 1` outer couture layer
  const skirtBases = doc.pieces.filter(
    p =>
      p.layerIndex === 0 &&
      (p.arrangementZone === 'skirt-front' ||
        p.arrangementZone === 'skirt-back' ||
        p.arrangementZone === 'skirt-back-left' ||
        p.arrangementZone === 'skirt-back-right')
  );
  const bodiceBases = doc.pieces.filter(
    p =>
      p.layerIndex === 0 &&
      (p.arrangementZone === 'bodice-front' || p.arrangementZone === 'bodice-back')
  );
  const targets = skirtBases.length >= 2 ? skirtBases : bodiceBases;
  if (targets.length === 0) return doc;

  const targetIdMap = new Map<string, string>();
  const newPieces: Pattern2DPiece[] = [];
  const maxBoardX = doc.pieces.reduce((m, p) => Math.max(m, p.boardX + getPieceLocalBoundsCm(p).width), 40);

  targets.forEach((base, idx) => {
    const newId = `pat-ml-overlay-${base.id}`;
    targetIdMap.set(base.id, newId);
    const b = getPieceLocalBoundsCm(base);
    const midX = (b.minX + b.maxX) * 0.5;
    // Slightly fuller (+7% width) & tiered (-10% length) outer layer so both layers read clearly in 3D!
    const scaledVerts = base.vertices.map(v => ({
      ...v,
      x: Number((midX + (v.x - midX) * 1.07).toFixed(2)),
      y: Number((b.minY + (v.y - b.minY) * 0.86).toFixed(2))
    }));
    const scaledCurves: Record<number, { readonly cpX: number; readonly cpY: number }> = {};
    for (const [kStr, cp] of Object.entries(base.edgeCurves)) {
      scaledCurves[Number(kStr)] = {
        cpX: Number((midX + (cp.cpX - midX) * 1.07).toFixed(2)),
        cpY: Number((b.minY + (cp.cpY - b.minY) * 0.86).toFixed(2))
      };
    }
    newPieces.push({
      ...base,
      id: newId,
      name: `${base.name} Outer (L1)`,
      code: `${base.code}-L1`,
      fillHex: '#E0D9CD',
      boardX: Number((maxBoardX + 14 + idx * (b.width + 8)).toFixed(1)),
      boardY: base.boardY,
      vertices: scaledVerts,
      edgeCurves: scaledCurves,
      layerIndex: 1
    });
  });

  // Duplicate internal seams between the cloned outer layer pieces + anchor top waist/shoulder seams to base garment!
  const newSeams: Pattern2DSewingLine[] = [];
  for (const s of doc.sewingLines) {
    const newA = targetIdMap.get(s.a.pieceId);
    const newB = targetIdMap.get(s.b.pieceId);
    if (newA && newB) {
      newSeams.push({
        ...s,
        id: `sew-ml-${s.id}`,
        label: `Outer ${s.label}`,
        a: { ...s.a, pieceId: newA },
        b: { ...s.b, pieceId: newB }
      });
    } else if (newA && !newB) {
      // Attach outer layer top edge onto the shared waistband/bodice seam!
      if (/(waist|wb|shoulder|sh)/i.test(s.label) || /(waist|wb|sh)/i.test(s.id)) {
        newSeams.push({
          ...s,
          id: `sew-ml-join-${s.id}`,
          label: `Outer Join ${s.label}`,
          a: { ...s.a, pieceId: newA }
        });
      }
    } else if (!newA && newB) {
      if (/(waist|wb|shoulder|sh)/i.test(s.label) || /(waist|wb|sh)/i.test(s.id)) {
        newSeams.push({
          ...s,
          id: `sew-ml-join-${s.id}`,
          label: `Outer Join ${s.label}`,
          b: { ...s.b, pieceId: newB }
        });
      }
    }
  }

  return {
    ...doc,
    version: doc.version + 1,
    pieces: [...doc.pieces, ...newPieces],
    sewingLines: [...doc.sewingLines, ...newSeams]
  };
}

/**
 * Ensures real physical sewn 3D band panels exist for the requested anatomical zone (`waist`, `neck`, `hands`, `feet`).
 * If dedicated band pieces already exist, strengthens and activates their contact physics; otherwise drafts & sews
 * matching physical band strips onto the active garment's open edges!
 */
export function ensurePhysicalBandPieces(
  doc: Pattern2DDocument,
  zone: AnatomicalBandZone
): Pattern2DDocument {
  const summary = inspectAnatomicalContactBands(doc)[zone];
  if (summary.hasDedicatedBand) {
    return updateAnatomicalContactBand(doc, zone, {
      enabled: true,
      elasticEnabled: true,
      foldEnabled: true,
      stayTape: true,
      elasticStrength: Math.max(94, summary.finish.elasticStrength),
      contactGrip: Math.max(92, summary.finish.contactGrip)
    });
  }

  if (summary.edges.length === 0) return doc;
  const spec = ANATOMICAL_BAND_SPECS[zone];
  const bandHeightCm = Math.max(3.2, Number((spec.defaultWidthMm / 10 + 1.6).toFixed(1)));
  const maxBoardY = doc.pieces.reduce(
    (m, p) => Math.max(m, p.boardY + getPieceLocalBoundsCm(p).height),
    40
  );

  const pieceById = new Map<string, Pattern2DPiece>();
  for (const p of doc.pieces) pieceById.set(p.id, p);

  const addedPieces: Pattern2DPiece[] = [];
  const addedSeams: Pattern2DSewingLine[] = [];

  summary.edges.forEach((edgeRef, idx) => {
    const parent = pieceById.get(edgeRef.pieceId);
    if (!parent) return;
    const edgeLenCm = Math.max(10, Number(computeEdgeArcLengthCm(parent, edgeRef.edgeIndex, 0, 1, 12).toFixed(1)));
    const pz = parent.arrangementZone;
    const bandZone: Pattern2DArrangementZone =
      zone === 'waist'
        ? pz.includes('back')
          ? 'waistband-back'
          : 'waistband-front'
        : zone === 'neck'
          ? 'neck-band'
          : zone === 'hands'
            ? pz === 'sleeve-right'
              ? 'cuff-right'
              : 'cuff-left'
            : pz === 'leg-front-right' || pz === 'leg-back-right'
              ? 'ankle-right'
              : 'ankle-left';

    const bandId = `pat-band-${zone}-${idx + 1}`;
    const bandPiece: Pattern2DPiece = {
      id: bandId,
      name: `${spec.shortLabel} Band ${idx + 1}`,
      code: `${spec.shortLabel.slice(0, 2).toUpperCase()}-${idx + 1}`,
      fillHex: '#E8E2D6',
      boardX: Number((8 + idx * (edgeLenCm + 6)).toFixed(1)),
      boardY: Number((maxBoardY + 8).toFixed(1)),
      vertices: makeVerts([
        [0, 0],
        [edgeLenCm, 0],
        [edgeLenCm, bandHeightCm],
        [0, bandHeightCm]
      ]),
      edgeCurves: {},
      arrangementZone: bandZone,
      customAzimuthDeg: zone === 'neck' ? (pz.includes('back') ? 180 : 0) : undefined,
      layerIndex: parent.layerIndex,
      anchorEdgeIndices: [0],
      edgeFinishes: {
        0: { ...EDGE_FINISH_PRESETS[spec.defaultPreset].finish, elasticStrength: 95, contactGrip: 94 },
        2: { ...EDGE_FINISH_PRESETS[spec.defaultPreset].finish, elasticStrength: 95, contactGrip: 94 }
      }
    };
    addedPieces.push(bandPiece);

    const joinEdge = zone === 'hands' || zone === 'feet' ? 0 : 2;
    addedSeams.push({
      id: `sew-band-join-${zone}-${idx + 1}`,
      label: `${spec.shortLabel} Band Join ${idx + 1}`,
      kind: 'segment',
      colorHex: CLO_SEWING_PALETTE[idx % CLO_SEWING_PALETTE.length],
      a: { pieceId: bandId, edgeIndex: joinEdge, tStart: 0, tEnd: 1 },
      b: { pieceId: parent.id, edgeIndex: edgeRef.edgeIndex, tStart: 0, tEnd: 1 },
      reversed: true,
      seamType: 'overlock-stretch',
      foldAngleDeg: 180,
      strength: 98,
      stayTape: true,
      seamPress: 'flat'
    });

    // Self-close tubular wrist/ankle cuffs on sleeve/leg panels
    if (zone === 'hands' || zone === 'feet') {
      addedSeams.push({
        id: `sew-band-close-${zone}-${idx + 1}`,
        label: `${spec.shortLabel} Band Closure ${idx + 1}`,
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[(idx + 2) % CLO_SEWING_PALETTE.length],
        a: { pieceId: bandId, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: bandId, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 98,
        stayTape: true,
        seamPress: 'flat'
      });
    }
  });

  // Close Front <-> Back band loop for waist or neck bands when 2 band panels were added
  if ((zone === 'waist' || zone === 'neck') && addedPieces.length === 2) {
    addedSeams.push(
      {
        id: `sew-band-loop-${zone}-l`,
        label: `${spec.shortLabel} Band Left Closure`,
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[1],
        a: { pieceId: addedPieces[0].id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        b: { pieceId: addedPieces[1].id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      },
      {
        id: `sew-band-loop-${zone}-r`,
        label: `${spec.shortLabel} Band Right Closure`,
        kind: 'segment',
        colorHex: CLO_SEWING_PALETTE[3],
        a: { pieceId: addedPieces[0].id, edgeIndex: 3, tStart: 0, tEnd: 1 },
        b: { pieceId: addedPieces[1].id, edgeIndex: 1, tStart: 0, tEnd: 1 },
        reversed: true,
        seamType: 'standard',
        foldAngleDeg: 180,
        strength: 99,
        stayTape: true,
        seamPress: 'flat'
      }
    );
  }

  return {
    ...doc,
    version: doc.version + 1,
    pieces: [...doc.pieces, ...addedPieces],
    sewingLines: [...doc.sewingLines, ...addedSeams]
  };
}

export interface GarmentFeatureSpec {
  readonly kind: Pattern2DGarmentFeatureKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultSizeMm: number;
  readonly defaultCount: number;
  readonly defaultFinish: Pattern2DHardwareFinish;
  readonly defaultColorHex: string;
  readonly description: string;
}

export const GARMENT_FEATURE_SPECS: Readonly<Record<Pattern2DGarmentFeatureKind, GarmentFeatureSpec>> = {
  zipper: {
    kind: 'zipper',
    label: 'Zipper Closure',
    shortLabel: 'Zipper',
    defaultSizeMm: 6,
    defaultCount: 1,
    defaultFinish: 'brass',
    defaultColorHex: '#C59A45',
    description: 'Functional metal/invisible zipper track with live 3D open/close slider.'
  },
  'button-row': {
    kind: 'button-row',
    label: 'Buttons & Buttonholes',
    shortLabel: 'Buttons',
    defaultSizeMm: 14,
    defaultCount: 5,
    defaultFinish: 'horn',
    defaultColorHex: '#3A2E26',
    description: 'Spaced 4-hole buttons with stitched buttonholes along placket or cuff.'
  },
  'snap-rivet': {
    kind: 'snap-rivet',
    label: 'Snap / Metal Rivet',
    shortLabel: 'Snap',
    defaultSizeMm: 11,
    defaultCount: 1,
    defaultFinish: 'gunmetal',
    defaultColorHex: '#64748B',
    description: 'Metallic press-snap or denim pocket reinforcement rivet.'
  },
  'belt-loop': {
    kind: 'belt-loop',
    label: 'Waist Belt Loops',
    shortLabel: 'Belt Loop',
    defaultSizeMm: 12,
    defaultCount: 2,
    defaultFinish: 'matte-black',
    defaultColorHex: '#475569',
    description: 'Reinforced waistband belt carriers synced onto the 3D waist.'
  },
  drawstring: {
    kind: 'drawstring',
    label: 'Cordon / Drawstring',
    shortLabel: 'Cordon',
    defaultSizeMm: 165,
    defaultCount: 2,
    defaultFinish: 'silver',
    defaultColorHex: '#EFE9DC',
    description: 'Twin physics-driven braided drawstrings with metal eyelets & weighted swinging aglets.'
  },
  dart: {
    kind: 'dart',
    label: 'Tailoring Dart',
    shortLabel: 'Dart',
    defaultSizeMm: 22,
    defaultCount: 1,
    defaultFinish: 'matte-black',
    defaultColorHex: '#DC2626',
    description: 'Sculptural intake dart that shapes bust, waist, or shoulder contour.'
  },
  notch: {
    kind: 'notch',
    label: 'Alignment Notch',
    shortLabel: 'Notch',
    defaultSizeMm: 6,
    defaultCount: 1,
    defaultFinish: 'matte-black',
    defaultColorHex: '#0284C7',
    description: 'Standard fashion CAD T-notch / V-notch marking seam alignment.'
  },
  topstitch: {
    kind: 'topstitch',
    label: 'Topstitch Line',
    shortLabel: 'Topstitch',
    defaultSizeMm: 4,
    defaultCount: 1,
    defaultFinish: 'brass',
    defaultColorHex: '#D9A441',
    description: 'Decorative & structural topstitching line along seams or hems.'
  }
};

export function addPattern2DGarmentFeature(
  doc: Pattern2DDocument,
  feature: Omit<Pattern2DGarmentFeature, 'id'>
): { readonly doc: Pattern2DDocument; readonly featureId: string } {
  const id = nextUid('feat');
  const nextFeature: Pattern2DGarmentFeature = {
    ...feature,
    id
  };
  return {
    doc: {
      ...doc,
      version: doc.version + 1,
      features: [...(doc.features ?? []), nextFeature]
    },
    featureId: id
  };
}

export function updatePattern2DGarmentFeature(
  doc: Pattern2DDocument,
  featureId: string,
  patch: Partial<Omit<Pattern2DGarmentFeature, 'id'>>
): Pattern2DDocument {
  const existing = doc.features ?? [];
  let changed = false;
  const next = existing.map(f => {
    if (f.id !== featureId) return f;
    changed = true;
    return { ...f, ...patch };
  });
  if (!changed) return doc;
  return {
    ...doc,
    version: doc.version + 1,
    features: next
  };
}

export function deletePattern2DGarmentFeature(
  doc: Pattern2DDocument,
  featureId: string
): Pattern2DDocument {
  const existing = doc.features ?? [];
  const next = existing.filter(f => f.id !== featureId);
  if (next.length === existing.length) return doc;
  return {
    ...doc,
    version: doc.version + 1,
    features: next
  };
}

export interface FabricSeamRecommendation {
  readonly seamType: Pattern2DSeamType;
  readonly strength: number;
  readonly topstitchHex: string;
  readonly stayTape: boolean;
  readonly seamPress: Pattern2DSeamPress;
  readonly foldStrength: number;
  readonly globalSeamStrength: number;
}

/**
 * Recommends authentic couture seam construction, strength, stay-tape, and topstitch color
 * for any fabric ID / category / weight so switching fabrics transforms seam behavior too.
 */
export function resolveFabricSeamRecommendation(fabric: {
  readonly id: string;
  readonly category?: string;
  readonly gsm?: number;
  readonly isKnit?: boolean;
}): FabricSeamRecommendation {
  const id = fabric.id.toLowerCase();
  const cat = (fabric.category ?? '').toLowerCase();
  const gsm = fabric.gsm ?? 200;

  if (id.includes('denim') || id.includes('canvas') || id.includes('duck')) {
    return {
      seamType: 'flat-felled',
      strength: 98,
      topstitchHex: '#D9A441',
      stayTape: true,
      seamPress: 'ridge',
      foldStrength: 84,
      globalSeamStrength: 1.25
    };
  }
  if (id.includes('leather') || id.includes('suede') || id.includes('neoprene') || id.includes('scuba')) {
    return {
      seamType: 'piped-welted',
      strength: 99,
      topstitchHex: '#C2B29A',
      stayTape: true,
      seamPress: 'ridge',
      foldStrength: 90,
      globalSeamStrength: 1.35
    };
  }
  if (id.includes('chiffon') || id.includes('organza') || id.includes('silk') || id.includes('tulle') || id.includes('satin') || id.includes('charmeuse') || id.includes('georgette')) {
    return {
      seamType: 'french',
      strength: 86,
      topstitchHex: '#E8DFD1',
      stayTape: false,
      seamPress: 'flat',
      foldStrength: 46,
      globalSeamStrength: 0.92
    };
  }
  if (fabric.isKnit || id.includes('jersey') || id.includes('lycra') || id.includes('knit') || id.includes('fleece') || id.includes('rib') || id.includes('mesh') || cat.includes('knit') || cat.includes('stretch')) {
    return {
      seamType: 'overlock-stretch',
      strength: 84,
      topstitchHex: '#94A3B8',
      stayTape: false,
      seamPress: 'flat',
      foldStrength: 24,
      globalSeamStrength: 0.88
    };
  }
  if (id.includes('tweed') || id.includes('wool') || id.includes('melton') || id.includes('cashmere') || id.includes('velvet') || gsm >= 280) {
    return {
      seamType: 'turned',
      strength: 95,
      topstitchHex: '#B89B6A',
      stayTape: true,
      seamPress: 'open',
      foldStrength: 72,
      globalSeamStrength: 1.15
    };
  }
  return {
    seamType: 'standard',
    strength: 90,
    topstitchHex: '#C8A054',
    stayTape: false,
    seamPress: 'flat',
    foldStrength: 34,
    globalSeamStrength: 1.0
  };
}

/**
 * Applies a fabric's recommended seam construction across a 2D pattern document's seams
 * (preserving structural waistband/cuff stay-tapes and user zipper links).
 */
export function applyFabricSeamProfile(
  doc: Pattern2DDocument,
  fabric: { readonly id: string; readonly category?: string; readonly gsm?: number; readonly isKnit?: boolean }
): { readonly doc: Pattern2DDocument; readonly recommendation: FabricSeamRecommendation } {
  const rec = resolveFabricSeamRecommendation(fabric);
  const spec = SEAM_TYPE_SPECS[rec.seamType];
  const nextSeams = doc.sewingLines.map(seam => {
    const isStructuralBand = /waist|band|cuff|shoulder|neck|armhole/i.test(seam.label);
    return {
      ...seam,
      seamType: rec.seamType,
      strength: isStructuralBand ? Math.max(rec.strength, 94) : rec.strength,
      foldAngleDeg: spec.defaultFoldAngleDeg,
      foldStrength: rec.foldStrength,
      stayTape: isStructuralBand ? seam.stayTape ?? true : rec.stayTape,
      seamPress: rec.seamPress
    };
  });
  return {
    doc: {
      ...doc,
      version: doc.version + 1,
      sewingLines: nextSeams
    },
    recommendation: rec
  };
}

export type GarmentCategoryId = 'all' | 'underwear' | 'tops' | 'bottoms' | 'dresses' | 'outerwear';

export interface GarmentArchetypeCatalogMeta {
  readonly id: Exclude<GarmentArchetypeId, 'auto'>;
  readonly label: string;
  readonly category: Exclude<GarmentCategoryId, 'all'>;
  /** Physical outfit layer order: 0 = underwear, 1 = tops/bottoms/dresses, 2 = outerwear */
  readonly defaultLayerIndex: number;
  /** Realistic default colorway hex used when wearing multiple layered garments together */
  readonly defaultColorHex: string;
  /** Optional authentic signature fabric ID auto-paired when equipping this garment */
  readonly defaultFabricId?: string;
  /** Optional signature procedural finish (e.g. algerian-fetla embroidery) */
  readonly defaultPrintFinish?: TextilePrintFinishId;
  readonly svgPath: string;
}

export const GARMENT_ARCHETYPE_CATALOG: readonly GarmentArchetypeCatalogMeta[] = [
  // Layer 0 — Underwear & Base Layers
  {
    id: 'bralette-briefs',
    label: 'Bralette',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#2F2C36',
    defaultFabricId: FSSE_BRALETTE_BODY_FABRIC_ID,
    svgPath: 'M9 8l3 4l4-2l4 2l3-4v7c-3 1.5-11 1.5-14 0zM10 19h12l-1 4l-5 4l-5-4z'
  },
  {
    id: 'sports-bra-shorts',
    label: 'Sport Set',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#334155',
    svgPath: 'M11 6h3l2 3l2-3h3l1 9H10zM10 18h12l1 9h-5l-2-4l-2 4H9z'
  },
  {
    id: 'boxer-briefs',
    label: 'Boxers',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#273449',
    svgPath: 'M9 10h14v3H9zM9 13h14l1 12h-6l-2-5l-2 5H8z'
  },
  {
    id: 'bodysuit-base',
    label: 'Bodysuit',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#3E3235',
    svgPath: 'M11 6h3l2 4l2-4h3l1 12l-4 7h-4l-4-7z'
  },
  {
    id: 'lace-lingerie',
    label: 'Lingerie',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#181420',
    defaultFabricId: 'stretch-lace',
    svgPath: 'M10 7l3 4l3-2l3 2l3-4v6c-3 2-9 2-12 0zM9 18h14l-1.5 5l-5.5 3.5l-5.5-3.5z'
  },
  {
    id: 'thigh-stockings',
    label: 'Stockings',
    category: 'underwear',
    defaultLayerIndex: 0,
    defaultColorHex: '#0D0C14',
    defaultFabricId: 'sheer-hosiery',
    svgPath: 'M9 6h5l-.6 10l-.8 11H10l-.8-11zM18 6h5l-.2 10l-.8 11h-2.6l-.8-11zM9 8h5M18 8h5'
  },
  // Layer 1 — Tops
  {
    id: 'crew-tshirt',
    label: 'T-Shirt',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#EFECE6',
    defaultFabricId: 'cotton-jersey',
    svgPath: 'M12 6c2 2.5 6 2.5 8 0l6 4-2.5 5-3.5-2v13H12V13l-3.5 2L6 10z'
  },
  {
    id: 'cropped-top',
    label: 'Crop',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#E8DDD2',
    svgPath: 'M11 7c2 3 8 3 10 0l2 6-2 7H11l-2-7z'
  },
  {
    id: 'corset-peplum',
    label: 'Corset',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#7A2E3A',
    svgPath: 'M11 7c2 2 8 2 10 0l-1 8 5 6H7l5-6z'
  },
  {
    id: 'draped-tunic',
    label: 'Tunic',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#C7B8A1',
    svgPath: 'M10 6l11 4-1 7 4 8H8l3-9z'
  },
  {
    id: 'fitted-tank',
    label: 'Rib Tank',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#EAE5DC',
    defaultFabricId: 'rib-knit-2x2',
    svgPath: 'M11 6h2.5v4c1 1.5 4 1.5 5 0V6H21l1 8-1.5 12h-9L10 14z'
  },
  {
    id: 'fitted-turtleneck',
    label: 'Fitted Knit',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#25262B',
    defaultFabricId: 'ponte-roma',
    svgPath: 'M13 4h6v3l5 3.5-1.5 15.5h-3l-.5-11v11h-6V15l-.5 11h-3L8 10.5L13 7z'
  },
  {
    id: 'tight-tunic',
    label: 'Tight Tunic',
    category: 'tops',
    defaultLayerIndex: 1,
    defaultColorHex: '#2C262B',
    defaultFabricId: 'ponte-roma',
    svgPath: 'M11 6h3c1 2 3 2 4 0h3l1 7-2 5 1 9H11l1-9-2-5z'
  },
  // Layer 1 — Bottoms
  {
    id: 'selvedge-jeans',
    label: 'Denim Jeans',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#536B8F',
    defaultFabricId: 'selvedge-denim',
    svgPath: 'M10 6h12v3H10zM10 9h12l1 18h-5l-2-12-2 12H9zM11 11h3M18 11h3'
  },
  {
    id: 'tailored-pants',
    label: 'Pants',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#343C4A',
    defaultFabricId: 'wool-gabardine',
    svgPath: 'M10 6h12l2 21h-6l-2-13-2 13H8z'
  },
  {
    id: 'joggers',
    label: 'Sweats',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#4B5563',
    defaultFabricId: 'french-terry',
    svgPath: 'M10 6h12l2.5 14-1.5 7h-5l-2-13-2 13H9l-1.5-7zM10 24h4M18 24h4'
  },
  {
    id: 'seroual-chelka',
    label: 'Chelka',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#EFE4CE',
    defaultFabricId: 'kheyt-silk-satin',
    svgPath: 'M10 6h12v3H10zM10 9h12l4 18h-7l-3-11-3 11H6zM8 19l-2 8M24 19l2 8'
  },
  {
    id: 'midi-skirt',
    label: 'Midi',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#2B425E',
    svgPath: 'M11 8h10l4 18H7z'
  },
  {
    id: 'pencil-skirt',
    label: 'Pencil',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#3B363A',
    svgPath: 'M11 8h10l1 9-1.5 9h-9L10 17z'
  },
  {
    id: 'knife-pleat',
    label: 'Pleated',
    category: 'bottoms',
    defaultLayerIndex: 1,
    defaultColorHex: '#4A5D4E',
    svgPath: 'M11 8h10l5 18H6zM13 8l-2 18M16 8v18M19 8l2 18'
  },
  // Layer 1 — Dresses
  {
    id: 'atelier-dress',
    label: 'Dress',
    category: 'dresses',
    defaultLayerIndex: 1,
    defaultColorHex: '#8C3B4A',
    svgPath: 'M12 5h8l2 6-2 4 5 11H7l5-11-2-4z'
  },
  {
    id: 'algerian-caftan',
    label: 'Caftan',
    category: 'dresses',
    defaultLayerIndex: 1,
    defaultColorHex: '#0F3D2E',
    defaultFabricId: 'fetla-medjboud-velvet',
    defaultPrintFinish: 'algerian-fetla',
    svgPath: 'M13 4h6l1 3 6 4-2 9-3-1-1-6v3l5 12H7l5-12v-3l-1 6-3 1-2-9 6-4zM16 7v14M11 14h10'
  },
  {
    id: 'wrap-gown',
    label: 'Gown',
    category: 'dresses',
    defaultLayerIndex: 1,
    defaultColorHex: '#3B4D6B',
    svgPath: 'M12 4h8l1 8 6 15H5l6-15zM13 12l8 11'
  },
  {
    id: 'ballgown',
    label: 'Ball',
    category: 'dresses',
    defaultLayerIndex: 1,
    defaultColorHex: '#9A6C4C',
    svgPath: 'M12 6c2 2 6 2 8 0l-1 6c7 4 9 10 9 15H4c0-5 2-11 9-15z'
  },
  // Layer 2 — Outerwear
  {
    id: 'sweatshirt',
    label: 'Sweat',
    category: 'outerwear',
    defaultLayerIndex: 2,
    defaultColorHex: '#3E5649',
    defaultFabricId: 'french-terry',
    svgPath: 'M12 6c2 2 6 2 8 0l7 5-2 15h-4l-.5-11v11h-9V15L11 26H7L5 11z'
  },
  {
    id: 'algerian-karakou',
    label: 'Karakou',
    category: 'outerwear',
    defaultLayerIndex: 2,
    defaultColorHex: '#0F3D2E',
    defaultFabricId: 'fetla-medjboud-velvet',
    defaultPrintFinish: 'algerian-fetla',
    svgPath: 'M13 5h6l1 2 6 4-1.5 11h-3.5l-.5-8v7H11.5v-7L11 22H7.5L6 11l6-4zM16 7v14'
  },
  {
    id: 'tailored-suit',
    label: 'Suit',
    category: 'outerwear',
    defaultLayerIndex: 2,
    defaultColorHex: '#593A34',
    defaultFabricId: 'wool-gabardine',
    svgPath: 'M12 5l4 6 4-6 6 4-2 10h-3l-.5-7v5l1.5 10h-5l-1-9-1 9h-5l1.5-10v-5L11 19H8L6 9z'
  },
  {
    id: 'couture-cape',
    label: 'Cape',
    category: 'outerwear',
    defaultLayerIndex: 2,
    defaultColorHex: '#6B2D38',
    svgPath: 'M13 5h6l9 18c-5 2-19 2-24 0z'
  }
];

export function getGarmentArchetypeMeta(
  id: Exclude<GarmentArchetypeId, 'auto'>
): GarmentArchetypeCatalogMeta {
  return GARMENT_ARCHETYPE_CATALOG.find(item => item.id === id) ?? GARMENT_ARCHETYPE_CATALOG[4];
}

export interface MultiGarmentOutfitPreset {
  readonly id: string;
  readonly label: string;
  readonly layers: readonly EquippedGarmentLayer[];
}

export const MULTI_GARMENT_OUTFIT_PRESETS: readonly MultiGarmentOutfitPreset[] = [
  {
    id: 'underwear-tshirt-skirt',
    label: 'Bralette + Tee + Skirt',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'bralette-briefs', label: 'Bralette', layerIndex: 0, colorHex: '#2C2A32', fabricId: FSSE_BRALETTE_BODY_FABRIC_ID },
      { instanceId: 'g-top', archetypeId: 'crew-tshirt', label: 'T-Shirt', layerIndex: 1, colorHex: '#F2EFE8' },
      { instanceId: 'g-bot', archetypeId: 'midi-skirt', label: 'Midi', layerIndex: 2, colorHex: '#2A3F5A' }
    ]
  },
  {
    id: 'boxers-tee-pants',
    label: 'Boxers + Tee + Pants',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'boxer-briefs', label: 'Boxers', layerIndex: 0, colorHex: '#263245' },
      { instanceId: 'g-bot', archetypeId: 'tailored-pants', label: 'Pants', layerIndex: 1, colorHex: '#333A46' },
      { instanceId: 'g-top', archetypeId: 'crew-tshirt', label: 'T-Shirt', layerIndex: 2, colorHex: '#F3F0E9' }
    ]
  },
  {
    id: 'bodysuit-pleat-cape',
    label: 'Bodysuit + Skirt + Cape',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'bodysuit-base', label: 'Bodysuit', layerIndex: 0, colorHex: '#3A2E33' },
      { instanceId: 'g-bot', archetypeId: 'knife-pleat', label: 'Pleated', layerIndex: 1, colorHex: '#465A4C' },
      { instanceId: 'g-out', archetypeId: 'couture-cape', label: 'Cape', layerIndex: 2, colorHex: '#7B303D' }
    ]
  },
  {
    id: 'sport-set-sweatshirt',
    label: 'Sport Set + Sweat',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'sports-bra-shorts', label: 'Sport Set', layerIndex: 0, colorHex: '#334155' },
      { instanceId: 'g-out', archetypeId: 'sweatshirt', label: 'Sweat', layerIndex: 1, colorHex: '#D8CFC2', fabricId: 'french-terry' }
    ]
  },
  {
    id: 'algerian-karakou-ensemble',
    label: 'Karakou + Chelka',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'bralette-briefs', label: 'Bralette', layerIndex: 0, colorHex: '#2C2A32', fabricId: FSSE_BRALETTE_BODY_FABRIC_ID },
      { instanceId: 'g-chelka', archetypeId: 'seroual-chelka', label: 'Chelka', layerIndex: 1, fabricId: 'kheyt-silk-satin', printFinish: 'solid' },
      { instanceId: 'g-karakou', archetypeId: 'algerian-karakou', label: 'Karakou', layerIndex: 2, fabricId: 'fetla-medjboud-velvet', printFinish: 'algerian-fetla' }
    ]
  },
  {
    id: 'algerian-caftan-royal',
    label: 'Royal Caftan El Kadi',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'bralette-briefs', label: 'Bralette', layerIndex: 0, colorHex: '#2C2A32', fabricId: FSSE_BRALETTE_BODY_FABRIC_ID },
      { instanceId: 'g-caftan', archetypeId: 'algerian-caftan', label: 'Caftan', layerIndex: 1, fabricId: 'fetla-medjboud-velvet', printFinish: 'algerian-fetla' }
    ]
  },
  {
    id: 'fitted-denim-look',
    label: 'Rib Tank + Selvedge Jeans',
    layers: [
      { instanceId: 'g-jeans', archetypeId: 'selvedge-jeans', label: 'Denim Jeans', layerIndex: 1, colorHex: '#536B8F', fabricId: 'selvedge-denim', topstitchHex: '#DE903B' },
      { instanceId: 'g-tank', archetypeId: 'fitted-tank', label: 'Rib Tank', layerIndex: 2, colorHex: '#ECE7DF', fabricId: 'rib-knit-2x2' }
    ]
  },
  {
    id: 'sculpted-tunic-look',
    label: 'Bralette + Tight Tunic',
    layers: [
      { instanceId: 'g-uw', archetypeId: 'bralette-briefs', label: 'Bralette', layerIndex: 0, colorHex: '#26242C', fabricId: FSSE_BRALETTE_BODY_FABRIC_ID },
      { instanceId: 'g-tunic', archetypeId: 'tight-tunic', label: 'Tight Tunic', layerIndex: 1, colorHex: '#2C262B', fabricId: 'ponte-roma' }
    ]
  },
  {
    id: 'lingerie-stockings',
    label: 'Lingerie + Stockings',
    layers: [
      { instanceId: 'g-lingerie', archetypeId: 'lace-lingerie', label: 'Lingerie', layerIndex: 0, colorHex: '#18151D', fabricId: 'stretch-lace' },
      { instanceId: 'g-stockings', archetypeId: 'thigh-stockings', label: 'Stockings', layerIndex: 0, colorHex: '#0D0C14', fabricId: 'sheer-hosiery', opacityScale: 0.88 }
    ]
  }
];

/**
 * Pure multi-garment pattern composer: drafts every equipped garment layer onto the avatar's
 * live measurements, namespaces all piece/sewing/feature/internal IDs cleanly, offsets 2D
 * drafting board positions side-by-side so all layers are inspectable & editable simultaneously,
 * and stamps each piece's physical `layerIndex` (`0 = underwear`, `1 = mid-layer`, `2+ = outerwear`)
 * and colorway `fillHex` so multiple garments stack and drape cleanly in 3D without clipping!
 */
export function composeMultiGarmentPatternDocument(
  layers: readonly EquippedGarmentLayer[],
  measurements: BodyMeasurements,
  construction: GarmentConstructionOverride
): Pattern2DDocument {
  if (layers.length === 0) {
    return {
      version: 1,
      archetypeId: 'midi-skirt',
      pieces: [],
      sewingLines: []
    };
  }

  const ordered = [...layers].sort((a, b) => a.layerIndex - b.layerIndex);

  const resolveLayerConstruction = (layer: EquippedGarmentLayer): GarmentConstructionOverride =>
    layer.construction
      ? {
          ...construction,
          ...layer.construction,
          archetype: layer.archetypeId
        }
      : {
          ...construction,
          archetype: layer.archetypeId
        };

  if (ordered.length === 1) {
    const only = ordered[0];
    const singleDoc = buildTailored2DPatternDocument(
      only.archetypeId,
      measurements,
      resolveLayerConstruction(only)
    );
    const meta = getGarmentArchetypeMeta(only.archetypeId);
    return {
      ...singleDoc,
      pieces: singleDoc.pieces.map(p => ({
        ...p,
        layerIndex: only.layerIndex,
        garmentInstanceId: only.instanceId,
        fillHex: only.colorHex ?? p.fillHex ?? meta.defaultColorHex
      }))
    };
  }

  const mergedPieces: Pattern2DPiece[] = [];
  const mergedSewing: Pattern2DSewingLine[] = [];
  const mergedFeatures: Pattern2DGarmentFeature[] = [];
  const mergedInternal: Pattern2DInternalLine[] = [];

  let cursorX = 8;
  for (let i = 0; i < ordered.length; i++) {
    const layer = ordered[i];
    const meta = getGarmentArchetypeMeta(layer.archetypeId);
    const subDoc = buildTailored2DPatternDocument(
      layer.archetypeId,
      measurements,
      resolveLayerConstruction(layer)
    );
    const prefix = `${layer.instanceId}__`;
    const colorHex = layer.colorHex ?? meta.defaultColorHex;

    // Measure this garment's 2D board X span so each garment sits neatly beside the previous one
    let minBoardX = Infinity;
    let maxBoardX = -Infinity;
    for (const p of subDoc.pieces) {
      const b = getPieceLocalBoundsCm(p);
      const pxMin = p.boardX + b.minX;
      const pxMax = p.boardX + b.maxX;
      if (pxMin < minBoardX) minBoardX = pxMin;
      if (pxMax > maxBoardX) maxBoardX = pxMax;
    }
    const shiftX = Number.isFinite(minBoardX) ? cursorX - minBoardX : cursorX;
    const spanW = Number.isFinite(maxBoardX - minBoardX) ? maxBoardX - minBoardX : 90;

    for (const p of subDoc.pieces) {
      mergedPieces.push({
        ...p,
        id: `${prefix}${p.id}`,
        name: `${layer.label} · ${p.name}`,
        boardX: Number((p.boardX + shiftX).toFixed(1)),
        layerIndex: layer.layerIndex,
        garmentInstanceId: layer.instanceId,
        fillHex: colorHex
      });
    }
    for (const s of subDoc.sewingLines) {
      mergedSewing.push({
        ...s,
        id: `${prefix}${s.id}`,
        a: { ...s.a, pieceId: `${prefix}${s.a.pieceId}` },
        b: { ...s.b, pieceId: `${prefix}${s.b.pieceId}` }
      });
    }
    for (const f of subDoc.features ?? []) {
      mergedFeatures.push({
        ...f,
        id: `${prefix}${f.id}`,
        pieceId: `${prefix}${f.pieceId}`,
        sewingId: f.sewingId ? `${prefix}${f.sewingId}` : undefined
      });
    }
    for (const il of subDoc.internalLines ?? []) {
      mergedInternal.push({
        ...il,
        id: `${prefix}${il.id}`,
        pieceId: `${prefix}${il.pieceId}`
      });
    }

    cursorX = Number((cursorX + spanW + 16).toFixed(1));
  }

  return {
    version: 1,
    archetypeId: ordered[ordered.length - 1].archetypeId,
    pieces: mergedPieces,
    sewingLines: mergedSewing,
    features: mergedFeatures.length > 0 ? mergedFeatures : undefined,
    internalLines: mergedInternal.length > 0 ? mergedInternal : undefined
  };
}

/**
 * Updates per-piece multi-fabric / colorway / print finish overrides on a single Pattern2DPiece.
 * Passing `undefined` inside a field leaves it unchanged; passing `null` clears the override back to garment default.
 */
export function setPattern2DPieceMaterial(
  doc: Pattern2DDocument,
  pieceId: string,
  patch: {
    readonly fabricId?: string | null;
    readonly colorHex?: string | null;
    readonly printFinish?: TextilePrintFinishId | null;
    readonly topstitchHex?: string | null;
  }
): Pattern2DDocument {
  return {
    ...doc,
    pieces: doc.pieces.map(p => {
      if (p.id !== pieceId) return p;
      const nextFabric = patch.fabricId === null ? undefined : (patch.fabricId ?? p.fabricId);
      const nextColor = patch.colorHex === null ? undefined : (patch.colorHex ?? p.colorHex);
      const nextPrint = patch.printFinish === null ? undefined : (patch.printFinish ?? p.printFinish);
      const nextTop = patch.topstitchHex === null ? undefined : (patch.topstitchHex ?? p.topstitchHex);
      return {
        ...p,
        fabricId: nextFabric,
        colorHex: nextColor,
        printFinish: nextPrint,
        topstitchHex: nextTop,
        fillHex: nextColor ?? p.fillHex
      };
    })
  };
}

/**
 * Splits a pattern piece into a `cols × rows` patchwork grid of sewn multi-fabric sub-panels.
 * Preserves external sewing lines by re-binding them to the split outer boundary segments,
 * and automatically creates structural internal sewing lines between every adjacent patch pair.
 */
export function splitPieceIntoPatchworkGrid(
  doc: Pattern2DDocument,
  pieceId: string,
  cols: number,
  rows: number,
  swatches: readonly PatchworkSwatchSpec[] = PATCHWORK_SWATCH_PRESETS
): { readonly doc: Pattern2DDocument; readonly createdPieceIds: readonly string[] } {
  const safeCols = Math.max(1, Math.min(4, Math.round(cols)));
  const safeRows = Math.max(1, Math.min(4, Math.round(rows)));
  if (safeCols === 1 && safeRows === 1) {
    return { doc, createdPieceIds: [pieceId] };
  }
  const source = doc.pieces.find(p => p.id === pieceId);
  if (!source) {
    return { doc, createdPieceIds: [] };
  }

  // Sample closed contour (with curves flattened cleanly) in piece-local cm
  const contour = samplePieceContourLocal(source, 4);
  if (contour.length < 3) {
    return { doc, createdPieceIds: [] };
  }
  const bounds = getPieceLocalBoundsCm(source);
  const cellW = bounds.width / safeCols;
  const cellH = bounds.height / safeRows;

  // Build grid of clipped sub-pieces
  const cellPieces: Array<Array<Pattern2DPiece | null>> = Array.from({ length: safeRows }, () =>
    Array.from({ length: safeCols }, () => null)
  );
  const createdPieces: Pattern2DPiece[] = [];
  const swatchList = swatches.length > 0 ? swatches : PATCHWORK_SWATCH_PRESETS;
  const gapCm = 1.4;

  for (let r = 0; r < safeRows; r++) {
    const y0 = bounds.minY + r * cellH;
    const y1 = r === safeRows - 1 ? bounds.maxY : bounds.minY + (r + 1) * cellH;
    for (let c = 0; c < safeCols; c++) {
      const x0 = bounds.minX + c * cellW;
      const x1 = c === safeCols - 1 ? bounds.maxX : bounds.minX + (c + 1) * cellW;
      const clipped = clipPolygonToRect(contour, x0, x1, y0, y1);
      if (clipped.length < 3) continue;

      const swatch = swatchList[(r * safeCols + c) % swatchList.length];
      const subId = nextUid(`${source.id}-pw`);
      const verts: Pattern2DVertex[] = clipped.map((pt, vi) => ({
        id: `${subId}-v${vi}`,
        x: pt.x,
        y: pt.y
      }));

      // Preserve top anchor edges on the top row
      const anchorEdges: number[] = [];
      if (r === 0) {
        for (let ei = 0; ei < verts.length; ei++) {
          const va = verts[ei];
          const vb = verts[(ei + 1) % verts.length];
          if (Math.abs(va.y - y0) <= 0.6 && Math.abs(vb.y - y0) <= 0.6) {
            anchorEdges.push(ei);
          }
        }
      }

      const parentSpan = source.sectorSpan;
      const pU0 = parentSpan?.uStart ?? 0;
      const pU1 = parentSpan?.uEnd ?? 1;
      const pV0 = parentSpan?.vStart ?? 0;
      const pV1 = parentSpan?.vEnd ?? 1;
      const pFullH = parentSpan?.fullHeightCm ?? bounds.height;
      const subPiece: Pattern2DPiece = {
        ...source,
        id: subId,
        code: `${source.code}${r + 1}${c + 1}`,
        name: `${source.name} Patch ${r + 1}×${c + 1}`,
        boardX: Number((source.boardX + c * gapCm).toFixed(2)),
        boardY: Number((source.boardY + r * gapCm).toFixed(2)),
        vertices: verts,
        edgeCurves: {},
        edgeFinishes: undefined,
        anchorEdgeIndices: anchorEdges,
        sectorSpan: {
          uStart: pU0 + (c / safeCols) * (pU1 - pU0),
          uEnd: pU0 + ((c + 1) / safeCols) * (pU1 - pU0),
          vStart: pV0 + (r / safeRows) * (pV1 - pV0),
          vEnd: pV0 + ((r + 1) / safeRows) * (pV1 - pV0),
          fullHeightCm: pFullH
        },
        fillHex: swatch.colorHex,
        fabricId: swatch.fabricId,
        colorHex: swatch.colorHex,
        printFinish: swatch.printFinish
      };
      cellPieces[r][c] = subPiece;
      createdPieces.push(subPiece);
    }
  }

  if (createdPieces.length < 2) {
    return { doc, createdPieceIds: [pieceId] };
  }

  const findEdgeOnAxis = (
    p: Pattern2DPiece,
    axis: 'x' | 'y',
    coord: number,
    tol = 0.25
  ): number => {
    let bestIdx = -1;
    let bestLen = 0;
    for (let i = 0; i < p.vertices.length; i++) {
      const a = p.vertices[i];
      const b = p.vertices[(i + 1) % p.vertices.length];
      const dA = Math.abs((axis === 'x' ? a.x : a.y) - coord);
      const dB = Math.abs((axis === 'x' ? b.x : b.y) - coord);
      if (dA <= tol && dB <= tol) {
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen > bestLen) {
          bestLen = segLen;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  };

  // Internal patchwork sewing lines between adjacent cells
  const internalSeams: Pattern2DSewingLine[] = [];
  for (let r = 0; r < safeRows; r++) {
    for (let c = 0; c < safeCols; c++) {
      const curr = cellPieces[r][c];
      if (!curr) continue;
      // Right neighbor (vertical cut line x = bounds.minX + (c+1)*cellW)
      if (c + 1 < safeCols && cellPieces[r][c + 1]) {
        const right = cellPieces[r][c + 1]!;
        const cutX = bounds.minX + (c + 1) * cellW;
        const eA = findEdgeOnAxis(curr, 'x', cutX);
        const eB = findEdgeOnAxis(right, 'x', cutX);
        if (eA >= 0 && eB >= 0) {
          const a0 = curr.vertices[eA];
          const a1 = curr.vertices[(eA + 1) % curr.vertices.length];
          const b0 = right.vertices[eB];
          const b1 = right.vertices[(eB + 1) % right.vertices.length];
          const dirA = a1.y - a0.y;
          const dirB = b1.y - b0.y;
          internalSeams.push({
            id: nextUid('pw-sew'),
            label: `Patchwork ${curr.code} ↔ ${right.code}`,
            kind: 'segment',
            colorHex: CLO_SEWING_PALETTE[internalSeams.length % CLO_SEWING_PALETTE.length],
            a: { pieceId: curr.id, edgeIndex: eA, tStart: 0, tEnd: 1 },
            b: { pieceId: right.id, edgeIndex: eB, tStart: 0, tEnd: 1 },
            reversed: dirA * dirB < 0,
            seamType: 'standard',
            foldAngleDeg: 180,
            strength: 95,
            foldStrength: 34,
            seamPress: 'flat',
            stitchStyle: 'single'
          });
        }
      }
      // Bottom neighbor (horizontal cut line y = bounds.minY + (r+1)*cellH)
      if (r + 1 < safeRows && cellPieces[r + 1][c]) {
        const below = cellPieces[r + 1][c]!;
        const cutY = bounds.minY + (r + 1) * cellH;
        const eA = findEdgeOnAxis(curr, 'y', cutY);
        const eB = findEdgeOnAxis(below, 'y', cutY);
        if (eA >= 0 && eB >= 0) {
          const a0 = curr.vertices[eA];
          const a1 = curr.vertices[(eA + 1) % curr.vertices.length];
          const b0 = below.vertices[eB];
          const b1 = below.vertices[(eB + 1) % below.vertices.length];
          const dirA = a1.x - a0.x;
          const dirB = b1.x - b0.x;
          internalSeams.push({
            id: nextUid('pw-sew'),
            label: `Patchwork ${curr.code} ↔ ${below.code}`,
            kind: 'segment',
            colorHex: CLO_SEWING_PALETTE[internalSeams.length % CLO_SEWING_PALETTE.length],
            a: { pieceId: curr.id, edgeIndex: eA, tStart: 0, tEnd: 1 },
            b: { pieceId: below.id, edgeIndex: eB, tStart: 0, tEnd: 1 },
            reversed: dirA * dirB < 0,
            seamType: 'standard',
            foldAngleDeg: 180,
            strength: 95,
            foldStrength: 34,
            seamPress: 'flat',
            stitchStyle: 'single'
          });
        }
      }
    }
  }

  // Re-bind existing external sewing lines that referenced `pieceId` to matching boundary edges of split sub-pieces
  const rebindExternalRef = (
    seam: Pattern2DSewingLine,
    side: 'a' | 'b'
  ): Pattern2DSewingLine[] => {
    const ref = side === 'a' ? seam.a : seam.b;
    const otherRef = side === 'a' ? seam.b : seam.a;
    if (ref.pieceId !== pieceId) return [seam];
    // Sample true evaluated edge curve (handles Bezier armholes, necklines, and curved side seams!)
    const SAMPLE_N = 24;
    const curvePts: Array<{ readonly x: number; readonly y: number; readonly t: number }> = [];
    for (let s = 0; s <= SAMPLE_N; s++) {
      const frac = s / SAMPLE_N;
      const t = ref.tStart + (ref.tEnd - ref.tStart) * frac;
      const pt = evaluateEdgePointLocal(source, ref.edgeIndex, t);
      curvePts.push({ x: pt.x, y: pt.y, t: frac });
    }
    const projectCurve = (pt: { x: number; y: number }): { dist: number; frac: number } => {
      let bestDist = Infinity;
      let bestFrac = 0;
      for (let i = 0; i + 1 < curvePts.length; i++) {
        const c0 = curvePts[i];
        const c1 = curvePts[i + 1];
        const dx = c1.x - c0.x;
        const dy = c1.y - c0.y;
        const lenSq = Math.max(1e-6, dx * dx + dy * dy);
        const u = clamp01(((pt.x - c0.x) * dx + (pt.y - c0.y) * dy) / lenSq);
        const px = c0.x + dx * u;
        const py = c0.y + dy * u;
        const d = Math.hypot(pt.x - px, pt.y - py);
        if (d < bestDist) {
          bestDist = d;
          bestFrac = c0.t + (c1.t - c0.t) * u;
        }
      }
      return { dist: bestDist, frac: bestFrac };
    };

    const rebound: Pattern2DSewingLine[] = [];
    for (const sub of createdPieces) {
      for (let ei = 0; ei < sub.vertices.length; ei++) {
        const va = sub.vertices[ei];
        const vb = sub.vertices[(ei + 1) % sub.vertices.length];
        const segLen = Math.hypot(vb.x - va.x, vb.y - va.y);
        if (segLen < 0.6) continue;
        const pa = projectCurve(va);
        const pb = projectCurve(vb);
        const pm = projectCurve({ x: (va.x + vb.x) * 0.5, y: (va.y + vb.y) * 0.5 });
        if (pa.dist <= 1.25 && pb.dist <= 1.25 && pm.dist <= 1.25) {
          const tA = pa.frac;
          const tB = pb.frac;
          if (Math.abs(tB - tA) < 0.025) continue;
          const lo = Math.min(tA, tB);
          const hi = Math.max(tA, tB);
          const oSpan = otherRef.tEnd - otherRef.tStart;
          const oStart = seam.reversed
            ? otherRef.tEnd - oSpan * hi
            : otherRef.tStart + oSpan * lo;
          const oEnd = seam.reversed
            ? otherRef.tEnd - oSpan * lo
            : otherRef.tStart + oSpan * hi;
          const segReversed = tB < tA ? !seam.reversed : seam.reversed;
          const newSubRef: Pattern2DSewingRef = {
            pieceId: sub.id,
            edgeIndex: ei,
            tStart: 0,
            tEnd: 1
          };
          const newOtherRef: Pattern2DSewingRef = {
            ...otherRef,
            tStart: clamp01(Math.min(oStart, oEnd)),
            tEnd: clamp01(Math.max(oStart, oEnd))
          };
          rebound.push({
            ...seam,
            id: nextUid(seam.id),
            a: side === 'a' ? newSubRef : newOtherRef,
            b: side === 'b' ? newSubRef : newOtherRef,
            reversed: segReversed
          });
        }
      }
    }
    return rebound;
  };

  const nextSewingLines: Pattern2DSewingLine[] = [];
  for (const seam of doc.sewingLines) {
    if (seam.a.pieceId === pieceId && seam.b.pieceId === pieceId) {
      continue;
    } else if (seam.a.pieceId === pieceId) {
      nextSewingLines.push(...rebindExternalRef(seam, 'a'));
    } else if (seam.b.pieceId === pieceId) {
      nextSewingLines.push(...rebindExternalRef(seam, 'b'));
    } else {
      nextSewingLines.push(seam);
    }
  }
  nextSewingLines.push(...internalSeams);

  // Remap features & internal lines to the sub-piece containing their anchor
  const findContainingSub = (lx: number, ly: number): Pattern2DPiece => {
    let best = createdPieces[0];
    let bestD = Infinity;
    for (const sub of createdPieces) {
      const sb = getPieceLocalBoundsCm(sub);
      const cx = (sb.minX + sb.maxX) * 0.5;
      const cy = (sb.minY + sb.maxY) * 0.5;
      const d = Math.hypot(lx - cx, ly - cy);
      if (d < bestD) {
        bestD = d;
        best = sub;
      }
    }
    return best;
  };

  const nextFeatures = (doc.features ?? []).map(f =>
    f.pieceId === pieceId ? { ...f, pieceId: findContainingSub(f.localX, f.localY).id } : f
  );
  const nextInternalLines = (doc.internalLines ?? []).map(il =>
    il.pieceId === pieceId
      ? { ...il, pieceId: findContainingSub((il.x1 + il.x2) * 0.5, (il.y1 + il.y2) * 0.5).id }
      : il
  );

  const nextPieces = doc.pieces.flatMap(p => (p.id === pieceId ? createdPieces : [p]));

  return {
    doc: {
      ...doc,
      pieces: nextPieces,
      sewingLines: nextSewingLines,
      features: nextFeatures.length > 0 ? nextFeatures : undefined,
      internalLines: nextInternalLines.length > 0 ? nextInternalLines : undefined
    },
    createdPieceIds: createdPieces.map(p => p.id)
  };
}

/**
 * Physically splits an unbroken pattern piece vertically down its center (or binds to an existing
 * center opening/fly seam) and mounts a real opening Zipper or Button Placket directly onto the
 * split seam so unzipping / unbuttoning visibly parts the 3D garment open!
 */
export function splitPieceForOpening(
  doc: Pattern2DDocument,
  pieceId: string,
  kind: 'zipper' | 'button-row',
  options?: {
    readonly splitFractionX?: number;
    readonly label?: string;
    readonly openRatio?: number;
    readonly finish?: Pattern2DHardwareFinish;
    readonly colorHex?: string;
    readonly sizeMm?: number;
    readonly count?: number;
    readonly zipperStyle?: ZipperStyleId;
    readonly tapeColorHex?: string;
    readonly buttonThreadStyle?: ButtonThreadStyleId;
    readonly buttonHoles?: 2 | 4;
    readonly shankMm?: number;
    readonly threadColorHex?: string;
  }
): {
  readonly doc: Pattern2DDocument;
  readonly featureId: string;
  readonly sewingId: string;
  readonly primaryPieceId: string;
  readonly didSplit: boolean;
} {
  const source = doc.pieces.find(p => p.id === pieceId);
  if (!source) {
    return { doc, featureId: '', sewingId: '', primaryPieceId: pieceId, didSplit: false };
  }

  // 1. Check if `pieceId` ALREADY borders a genuine vertical center-opening seam (e.g. TR-FR <-> TR-FL fly, or previously split *-R <-> *-L)
  const bounds = getPieceLocalBoundsCm(source);
  const existingCenterSeam = doc.sewingLines.find(s => {
    const touches = s.a.pieceId === pieceId || s.b.pieceId === pieceId;
    if (!touches) return false;
    const isCenterLabel = /(center|fly|rise|opening|placket|zipper|button)/i.test(s.label);
    if (!isCenterLabel) return false;
    // Ensure edge is predominantly vertical
    const ref = s.a.pieceId === pieceId ? s.a : s.b;
    const p0 = evaluateEdgePointLocal(source, ref.edgeIndex, ref.tStart);
    const p1 = evaluateEdgePointLocal(source, ref.edgeIndex, ref.tEnd);
    const dx = Math.abs(p1.x - p0.x);
    const dy = Math.abs(p1.y - p0.y);
    return dy >= Math.max(3.0, dx * 1.15);
  });

  if (existingCenterSeam) {
    const refA = existingCenterSeam.a.pieceId === pieceId ? existingCenterSeam.a : existingCenterSeam.b;
    const p0 = evaluateEdgePointLocal(source, refA.edgeIndex, refA.tStart);
    const p1 = evaluateEdgePointLocal(source, refA.edgeIndex, refA.tEnd);
    const topPt = p0.y <= p1.y ? p0 : p1;
    const botPt = p0.y <= p1.y ? p1 : p0;
    const featId = nextUid(kind === 'zipper' ? 'feat-zip' : 'feat-btn');
    const newFeature: Pattern2DGarmentFeature = {
      id: featId,
      kind,
      label: options?.label ?? (kind === 'zipper' ? `${source.code} Opening Zipper` : `${source.code} Button Placket`),
      pieceId: source.id,
      sewingId: existingCenterSeam.id,
      edgeIndex: refA.edgeIndex,
      localX: Number(topPt.x.toFixed(2)),
      localY: Number(topPt.y.toFixed(2)),
      localX2: Number(botPt.x.toFixed(2)),
      localY2: Number(botPt.y.toFixed(2)),
      openRatio: options?.openRatio ?? (kind === 'zipper' ? 0.35 : 0.25),
      count: kind === 'button-row' ? (options?.count ?? 5) : undefined,
      finish: options?.finish ?? (kind === 'zipper' ? 'brass' : 'horn'),
      colorHex: options?.colorHex ?? (kind === 'zipper' ? '#D6A94F' : '#4A3628'),
      sizeMm: options?.sizeMm ?? (kind === 'zipper' ? 14 : 15),
      ...(kind === 'zipper'
        ? {
            zipperStyle: options?.zipperStyle ?? 'metal-exposed',
            tapeColorHex: options?.tapeColorHex ?? '#1E2025'
          }
        : {
            buttonThreadStyle: options?.buttonThreadStyle ?? 'x-cross',
            buttonHoles: options?.buttonHoles ?? 4,
            shankMm: options?.shankMm ?? 2.2,
            threadColorHex: options?.threadColorHex ?? '#EFE8DC'
          })
    };
    return {
      doc: {
        ...doc,
        version: doc.version + 1,
        features: [...(doc.features ?? []), newFeature]
      },
      featureId: featId,
      sewingId: existingCenterSeam.id,
      primaryPieceId: source.id,
      didSplit: false
    };
  }

  // 2. Physically split the unbroken panel vertically at `cutX` into Right (uStart..uMid) and Left (uMid..uEnd) halves!
  const contour = samplePieceContourLocal(source, 4);
  if (contour.length < 3 || bounds.width < 3.0) {
    return { doc, featureId: '', sewingId: '', primaryPieceId: pieceId, didSplit: false };
  }
  const fracX = Math.max(0.25, Math.min(0.75, options?.splitFractionX ?? 0.5));
  const cutX = bounds.minX + bounds.width * fracX;
  const polyRight = clipPolygonToRect(contour, bounds.minX, cutX, bounds.minY, bounds.maxY);
  const polyLeft = clipPolygonToRect(contour, cutX, bounds.maxX, bounds.minY, bounds.maxY);
  if (polyRight.length < 3 || polyLeft.length < 3) {
    return { doc, featureId: '', sewingId: '', primaryPieceId: pieceId, didSplit: false };
  }

  const parentSpan = source.sectorSpan;
  const pU0 = parentSpan?.uStart ?? 0;
  const pU1 = parentSpan?.uEnd ?? 1;
  const pUMid = pU0 + fracX * (pU1 - pU0);
  const pV0 = parentSpan?.vStart ?? 0;
  const pV1 = parentSpan?.vEnd ?? 1;
  const pFullH = parentSpan?.fullHeightCm ?? bounds.height;

  const makeHalf = (
    poly: readonly Pattern2DPoint[],
    suffix: 'R' | 'L',
    uStart: number,
    uEnd: number,
    boardOffsetX: number
  ): Pattern2DPiece => {
    const subId = nextUid(`${source.id}-${suffix.toLowerCase()}`);
    const verts: Pattern2DVertex[] = poly.map((pt, vi) => ({
      id: `${subId}-v${vi}`,
      x: pt.x,
      y: pt.y
    }));
    const anchorEdges: number[] = [];
    for (let ei = 0; ei < verts.length; ei++) {
      const va = verts[ei];
      const vb = verts[(ei + 1) % verts.length];
      if (Math.abs(va.y - bounds.minY) <= 0.8 && Math.abs(vb.y - bounds.minY) <= 0.8) {
        anchorEdges.push(ei);
      }
    }
    return {
      ...source,
      id: subId,
      code: `${source.code}-${suffix}`,
      name: `${source.name} (${suffix === 'R' ? 'Right' : 'Left'})`,
      boardX: Number((source.boardX + boardOffsetX).toFixed(2)),
      vertices: verts,
      edgeCurves: {},
      edgeFinishes: undefined,
      anchorEdgeIndices: anchorEdges,
      sectorSpan: { uStart, uEnd, vStart: pV0, vEnd: pV1, fullHeightCm: pFullH }
    };
  };

  const pieceR = makeHalf(polyRight, 'R', pU0, pUMid, 0);
  const pieceL = makeHalf(polyLeft, 'L', pUMid, pU1, 1.4);
  const createdPieces = [pieceR, pieceL];

  const findCutEdge = (p: Pattern2DPiece): number => {
    let bestIdx = -1;
    let bestLen = 0;
    for (let i = 0; i < p.vertices.length; i++) {
      const a = p.vertices[i];
      const b = p.vertices[(i + 1) % p.vertices.length];
      if (Math.abs(a.x - cutX) <= 0.3 && Math.abs(b.x - cutX) <= 0.3) {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len > bestLen) {
          bestLen = len;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  };

  const eR = findCutEdge(pieceR);
  const eL = findCutEdge(pieceL);
  if (eR < 0 || eL < 0) {
    return { doc, featureId: '', sewingId: '', primaryPieceId: pieceId, didSplit: false };
  }

  const rA0 = pieceR.vertices[eR];
  const rA1 = pieceR.vertices[(eR + 1) % pieceR.vertices.length];
  const lB0 = pieceL.vertices[eL];
  const lB1 = pieceL.vertices[(eL + 1) % pieceL.vertices.length];
  const dirR = rA1.y - rA0.y;
  const dirL = lB1.y - lB0.y;

  const openingSeamId = nextUid(kind === 'zipper' ? 'sew-zip' : 'sew-btn');
  const openingSeam: Pattern2DSewingLine = {
    id: openingSeamId,
    label: kind === 'zipper' ? `${source.code} Zipper Opening` : `${source.code} Button Placket Opening`,
    kind: 'segment',
    colorHex: CLO_SEWING_PALETTE[1],
    a: { pieceId: pieceR.id, edgeIndex: eR, tStart: 0, tEnd: 1 },
    b: { pieceId: pieceL.id, edgeIndex: eL, tStart: 0, tEnd: 1 },
    reversed: dirR * dirL < 0,
    seamType: 'standard',
    foldAngleDeg: 180,
    strength: 96,
    foldStrength: 32,
    stayTape: true,
    seamPress: 'flat'
  };

  // Re-bind all external sewing lines that referenced `pieceId` to the two new halves
  const rebindExternalRef = (
    seam: Pattern2DSewingLine,
    side: 'a' | 'b'
  ): Pattern2DSewingLine[] => {
    const ref = side === 'a' ? seam.a : seam.b;
    const otherRef = side === 'a' ? seam.b : seam.a;
    if (ref.pieceId !== pieceId) return [seam];
    const SAMPLE_N = 24;
    const curvePts: Array<{ readonly x: number; readonly y: number; readonly t: number }> = [];
    for (let s = 0; s <= SAMPLE_N; s++) {
      const frac = s / SAMPLE_N;
      const t = ref.tStart + (ref.tEnd - ref.tStart) * frac;
      const pt = evaluateEdgePointLocal(source, ref.edgeIndex, t);
      curvePts.push({ x: pt.x, y: pt.y, t: frac });
    }
    const projectCurve = (pt: { x: number; y: number }): { dist: number; frac: number } => {
      let bestDist = Infinity;
      let bestFrac = 0;
      for (let i = 0; i + 1 < curvePts.length; i++) {
        const c0 = curvePts[i];
        const c1 = curvePts[i + 1];
        const dx = c1.x - c0.x;
        const dy = c1.y - c0.y;
        const lenSq = Math.max(1e-6, dx * dx + dy * dy);
        const u = clamp01(((pt.x - c0.x) * dx + (pt.y - c0.y) * dy) / lenSq);
        const px = c0.x + dx * u;
        const py = c0.y + dy * u;
        const d = Math.hypot(pt.x - px, pt.y - py);
        if (d < bestDist) {
          bestDist = d;
          bestFrac = c0.t + (c1.t - c0.t) * u;
        }
      }
      return { dist: bestDist, frac: bestFrac };
    };
    const rebound: Pattern2DSewingLine[] = [];
    for (const sub of createdPieces) {
      for (let ei = 0; ei < sub.vertices.length; ei++) {
        const va = sub.vertices[ei];
        const vb = sub.vertices[(ei + 1) % sub.vertices.length];
        if (Math.hypot(vb.x - va.x, vb.y - va.y) < 0.6) continue;
        // Skip the new internal cut edge itself
        if (Math.abs(va.x - cutX) <= 0.3 && Math.abs(vb.x - cutX) <= 0.3) continue;
        const pa = projectCurve(va);
        const pb = projectCurve(vb);
        const pm = projectCurve({ x: (va.x + vb.x) * 0.5, y: (va.y + vb.y) * 0.5 });
        if (pa.dist <= 1.25 && pb.dist <= 1.25 && pm.dist <= 1.25) {
          const tA = pa.frac;
          const tB = pb.frac;
          if (Math.abs(tB - tA) < 0.025) continue;
          const lo = Math.min(tA, tB);
          const hi = Math.max(tA, tB);
          const oSpan = otherRef.tEnd - otherRef.tStart;
          const oStart = seam.reversed
            ? otherRef.tEnd - oSpan * hi
            : otherRef.tStart + oSpan * lo;
          const oEnd = seam.reversed
            ? otherRef.tEnd - oSpan * lo
            : otherRef.tStart + oSpan * hi;
          const segReversed = tB < tA ? !seam.reversed : seam.reversed;
          const newSubRef: Pattern2DSewingRef = { pieceId: sub.id, edgeIndex: ei, tStart: 0, tEnd: 1 };
          const newOtherRef: Pattern2DSewingRef = {
            ...otherRef,
            tStart: clamp01(Math.min(oStart, oEnd)),
            tEnd: clamp01(Math.max(oStart, oEnd))
          };
          rebound.push({
            ...seam,
            id: nextUid(seam.id),
            a: side === 'a' ? newSubRef : newOtherRef,
            b: side === 'b' ? newSubRef : newOtherRef,
            reversed: segReversed
          });
        }
      }
    }
    return rebound;
  };

  const nextSewingLines: Pattern2DSewingLine[] = [];
  for (const seam of doc.sewingLines) {
    if (seam.a.pieceId === pieceId && seam.b.pieceId === pieceId) continue;
    else if (seam.a.pieceId === pieceId) nextSewingLines.push(...rebindExternalRef(seam, 'a'));
    else if (seam.b.pieceId === pieceId) nextSewingLines.push(...rebindExternalRef(seam, 'b'));
    else nextSewingLines.push(seam);
  }
  nextSewingLines.push(openingSeam);

  const findHalf = (lx: number): Pattern2DPiece => (lx <= cutX ? pieceR : pieceL);
  const remappedFeatures = (doc.features ?? []).map(f =>
    f.pieceId === pieceId ? { ...f, pieceId: findHalf(f.localX).id } : f
  );
  const remappedInternalLines = (doc.internalLines ?? []).map(il =>
    il.pieceId === pieceId ? { ...il, pieceId: findHalf((il.x1 + il.x2) * 0.5).id } : il
  );

  const topY = Math.min(rA0.y, rA1.y);
  const botY = Math.max(rA0.y, rA1.y);
  const featId = nextUid(kind === 'zipper' ? 'feat-zip' : 'feat-btn');
  const newFeature: Pattern2DGarmentFeature = {
    id: featId,
    kind,
    label: options?.label ?? (kind === 'zipper' ? `${source.code} Opening Zipper` : `${source.code} Button Placket`),
    pieceId: pieceR.id,
    sewingId: openingSeamId,
    edgeIndex: eR,
    localX: Number(cutX.toFixed(2)),
    localY: Number(topY.toFixed(2)),
    localX2: Number(cutX.toFixed(2)),
    localY2: Number(botY.toFixed(2)),
    openRatio: options?.openRatio ?? (kind === 'zipper' ? 0.35 : 0.25),
    count: kind === 'button-row' ? (options?.count ?? 5) : undefined,
    finish: options?.finish ?? (kind === 'zipper' ? 'brass' : 'horn'),
    colorHex: options?.colorHex ?? (kind === 'zipper' ? '#D6A94F' : '#4A3628'),
    sizeMm: options?.sizeMm ?? (kind === 'zipper' ? 14 : 15),
    ...(kind === 'zipper'
      ? {
          zipperStyle: options?.zipperStyle ?? 'metal-exposed',
          tapeColorHex: options?.tapeColorHex ?? '#1E2025'
        }
      : {
          buttonThreadStyle: options?.buttonThreadStyle ?? 'x-cross',
          buttonHoles: options?.buttonHoles ?? 4,
          shankMm: options?.shankMm ?? 2.2,
          threadColorHex: options?.threadColorHex ?? '#EFE8DC'
        })
  };

  // Remap any surface-sewn pockets hosted on `pieceId` to the matching split half
  const nextPieces = doc.pieces.flatMap(p => {
    if (p.id === pieceId) return createdPieces;
    if (p.surfaceSewnHost && p.surfaceSewnHost.hostPieceId === pieceId) {
      const nextHost = findHalf(p.surfaceSewnHost.localXCm);
      return [{ ...p, surfaceSewnHost: { ...p.surfaceSewnHost, hostPieceId: nextHost.id } }];
    }
    return [p];
  });

  let resultDoc: Pattern2DDocument = {
    ...doc,
    version: doc.version + 1,
    pieces: nextPieces,
    sewingLines: nextSewingLines,
    features: [...remappedFeatures, newFeature],
    internalLines: remappedInternalLines.length > 0 ? remappedInternalLines : undefined
  };

  // If an unbroken front waistband (`waistband-front`) is sewn directly to the top of this split piece
  // (e.g. Midi Skirt / Pencil Skirt), also split that waistband so unzipping/unbuttoning opens cleanly
  // right through the top waistband into a true V-opening instead of pinching shut at the waist!
  if (
    (source.arrangementZone === 'skirt-front' || source.arrangementZone === 'bodice-front') &&
    !options?.label?.includes('Waistband')
  ) {
    const attachedWb = resultDoc.pieces.find(
      p =>
        p.id !== pieceR.id &&
        p.id !== pieceL.id &&
        p.arrangementZone === 'waistband-front' &&
        !p.sectorSpan &&
        p.garmentInstanceId === source.garmentInstanceId &&
        resultDoc.sewingLines.some(
          s =>
            (s.a.pieceId === p.id && (s.b.pieceId === pieceR.id || s.b.pieceId === pieceL.id)) ||
            (s.b.pieceId === p.id && (s.a.pieceId === pieceR.id || s.a.pieceId === pieceL.id))
        )
    );
    if (attachedWb) {
      const wbSplit = splitPieceForOpening(resultDoc, attachedWb.id, 'button-row', {
        splitFractionX: fracX,
        label: `${attachedWb.code} Waistband Closure`,
        openRatio: Math.min(1, (options?.openRatio ?? 0.35) > 0.05 ? 1 : 0),
        count: 1,
        finish: options?.finish ?? 'brass',
        colorHex: options?.colorHex ?? '#D6A94F',
        sizeMm: 16
      });
      resultDoc = wbSplit.doc;
    }
  }

  return {
    doc: resultDoc,
    featureId: featId,
    sewingId: openingSeamId,
    primaryPieceId: pieceR.id,
    didSplit: true
  };
}

/**
 * Creates a ready-to-simulate garment craft part (Patch Pocket, Contrast Collar, Contrast Cuff,
 * Contrast Yoke, or Quilted Patch) with its own independent fabric, print finish, edge finishes,
 * and decorative topstitching in both 2D and 3D!
 * For `patch-pocket` & `decorative-patch`, physically mounts & sews the part directly onto a host
 * garment panel (Left/Bottom/Right edges sewn via XPBD, Top mouth edge 0 left OPEN for a real 3D pocket!).
 */
export function addGarmentCraftPart(
  doc: Pattern2DDocument,
  partKind: GarmentCraftPartKind,
  overrides?: {
    readonly fabricId?: string;
    readonly colorHex?: string;
    readonly printFinish?: TextilePrintFinishId;
    readonly customAzimuthDeg?: number;
    readonly customHeightM?: number;
    readonly hostPieceId?: string;
  }
): { readonly doc: Pattern2DDocument; readonly pieceId: string } {
  const preset = GARMENT_CRAFT_PART_PRESETS[partKind];
  const pieceId = nextUid(`part-${partKind}`);

  // Pick host panel for surface-sewn pockets / patches (preferring explicitly selected outer piece)
  const isSurfacePart = partKind === 'patch-pocket' || partKind === 'decorative-patch';
  const eligibleHosts = doc.pieces.filter(p => !p.surfaceSewnHost);
  const hostPiece = isSurfacePart
    ? eligibleHosts.find(p => p.id === overrides?.hostPieceId) ??
      eligibleHosts.find(
        p =>
          (p.layerIndex ?? 0) > 0 &&
          (p.arrangementZone === 'bodice-front' ||
            p.arrangementZone === 'jacket-front-left' ||
            p.arrangementZone === 'jacket-front-right' ||
            p.arrangementZone === 'skirt-front' ||
            p.arrangementZone === 'leg-front-right' ||
            p.arrangementZone === 'leg-front-left')
      ) ??
      eligibleHosts.find(
        p =>
          p.arrangementZone === 'bodice-front' ||
          p.arrangementZone === 'skirt-front' ||
          p.arrangementZone === 'leg-front-right' ||
          p.arrangementZone === 'leg-front-left'
      ) ??
      eligibleHosts[0]
    : undefined;

  const hostBounds = hostPiece ? getPieceLocalBoundsCm(hostPiece) : null;
  // Scale pocket nicely to fit cleanly inside the host panel if host is narrow (e.g. trouser leg or split half)
  const rawW = preset.widthCm;
  const rawH = preset.heightCm;
  const w = hostBounds ? Math.min(rawW, Math.max(8, hostBounds.width * 0.56)) : rawW;
  const h = hostBounds ? Math.min(rawH, Math.max(9, hostBounds.height * 0.32)) : rawH;
  const hw = Number((w * 0.5).toFixed(2));
  const hh = Number((h * 0.5).toFixed(2));

  // Position to the right of existing pieces on 2D drafting board
  let maxX = 12;
  let minY = 12;
  for (const p of doc.pieces) {
    const b = getPieceLocalBoundsCm(p);
    maxX = Math.max(maxX, p.boardX + b.maxX);
    minY = Math.min(minY, p.boardY + b.minY);
  }
  const boardX = Number((maxX + hw + 10).toFixed(1));
  const boardY = Number((minY + hh + 6).toFixed(1));

  const vertices: Pattern2DVertex[] =
    partKind === 'patch-pocket'
      ? [
          { id: `${pieceId}-v0`, x: -hw, y: -hh },
          { id: `${pieceId}-v1`, x: hw, y: -hh },
          { id: `${pieceId}-v2`, x: hw, y: Number((hh * 0.58).toFixed(2)) },
          { id: `${pieceId}-v3`, x: 0, y: hh },
          { id: `${pieceId}-v4`, x: -hw, y: Number((hh * 0.58).toFixed(2)) }
        ]
      : [
          { id: `${pieceId}-v0`, x: -hw, y: -hh },
          { id: `${pieceId}-v1`, x: hw, y: -hh },
          { id: `${pieceId}-v2`, x: hw, y: hh },
          { id: `${pieceId}-v3`, x: -hw, y: hh }
        ];

  const fabricId = overrides?.fabricId ?? preset.defaultFabricId;
  const colorHex = overrides?.colorHex ?? preset.defaultColorHex;
  const printFinish = overrides?.printFinish ?? preset.defaultPrintFinish;

  const baseLayer = hostPiece?.layerIndex ?? doc.pieces[0]?.layerIndex ?? 1;
  const zoneMap: Record<GarmentCraftPartKind, Pattern2DArrangementZone> = {
    'patch-pocket': 'custom-front',
    'contrast-collar': 'neck-band',
    'contrast-cuff': 'cuff-left',
    'contrast-yoke': 'custom-back',
    'decorative-patch': 'custom-front'
  };
  const heightMap: Record<GarmentCraftPartKind, number> = {
    'patch-pocket': 1.24,
    'contrast-collar': 1.44,
    'contrast-cuff': 1.02,
    'contrast-yoke': 1.38,
    'decorative-patch': 1.18
  };
  const azMap: Record<GarmentCraftPartKind, number> = {
    'patch-pocket': 18,
    'contrast-collar': 0,
    'contrast-cuff': -78,
    'contrast-yoke': 180,
    'decorative-patch': -18
  };

  // Compute clean non-overlapping placement inside host panel bounds
  let surfaceSewnHost: Pattern2DPiece['surfaceSewnHost'];
  if (isSurfacePart && hostPiece && hostBounds) {
    const existingOnHost = doc.pieces.filter(p => p.surfaceSewnHost?.hostPieceId === hostPiece.id).length;
    const isFullFront =
      hostBounds.width > 24 &&
      (hostPiece.arrangementZone === 'bodice-front' || hostPiece.arrangementZone === 'skirt-front');
    const xFrac = isFullFront
      ? existingOnHost % 2 === 0
        ? 0.28
        : 0.72
      : 0.5;
    const isLeg = hostPiece.arrangementZone.startsWith('leg-');
    const yFrac = isLeg ? 0.24 : hostPiece.arrangementZone === 'bodice-front' ? 0.42 : 0.34;
    const localXCm = Number((hostBounds.minX + hostBounds.width * xFrac).toFixed(2));
    const localYCm = Number((hostBounds.minY + hostBounds.height * yFrac).toFixed(2));
    surfaceSewnHost = {
      hostPieceId: hostPiece.id,
      localXCm,
      localYCm,
      openEdgeIndices: partKind === 'patch-pocket' ? [0] : [],
      offsetMm: 7.5
    };
  }

  const edgeFinishes: Record<number, Pattern2DEdgeFinish> = {};
  if (partKind === 'patch-pocket') {
    edgeFinishes[0] = { ...EDGE_FINISH_PRESETS['folded-hem'].finish, stitchStyle: 'double-needle', threadColorHex: '#D4A039' };
  } else if (partKind === 'contrast-collar') {
    edgeFinishes[0] = { ...EDGE_FINISH_PRESETS['serged-folded-facing'].finish };
    edgeFinishes[2] = { ...EDGE_FINISH_PRESETS['neck-band'].finish };
  } else if (partKind === 'contrast-cuff') {
    edgeFinishes[2] = { ...EDGE_FINISH_PRESETS['wrist-cuff'].finish };
  } else if (partKind === 'decorative-patch') {
    edgeFinishes[0] = { ...EDGE_FINISH_PRESETS['blanket-edge'].finish };
    edgeFinishes[1] = { ...EDGE_FINISH_PRESETS['blanket-edge'].finish };
    edgeFinishes[2] = { ...EDGE_FINISH_PRESETS['blanket-edge'].finish };
    edgeFinishes[3] = { ...EDGE_FINISH_PRESETS['blanket-edge'].finish };
  }

  const piece: Pattern2DPiece = {
    id: pieceId,
    code:
      partKind === 'patch-pocket'
        ? 'PKT'
        : partKind === 'contrast-collar'
          ? 'CLR'
          : partKind === 'contrast-cuff'
            ? 'CUF'
            : partKind === 'contrast-yoke'
              ? 'YOK'
              : 'PAT',
    name: hostPiece && isSurfacePart ? `${preset.label} (${hostPiece.code})` : preset.label,
    fillHex: colorHex,
    boardX,
    boardY,
    vertices,
    edgeCurves: {},
    edgeFinishes: Object.keys(edgeFinishes).length > 0 ? edgeFinishes : undefined,
    arrangementZone: zoneMap[partKind],
    layerIndex: baseLayer + (isSurfacePart ? 1 : 0),
    garmentInstanceId: hostPiece?.garmentInstanceId ?? doc.pieces[0]?.garmentInstanceId,
    anchorEdgeIndices: [0],
    customAzimuthDeg: overrides?.customAzimuthDeg ?? azMap[partKind],
    customHeightM: overrides?.customHeightM ?? heightMap[partKind],
    customRadiusEaseM: isSurfacePart ? 0.012 : 0.012,
    fabricId,
    colorHex,
    printFinish,
    ...(surfaceSewnHost ? { surfaceSewnHost } : {})
  };

  // Add decorative topstitch line along pocket mouth
  const extraLines: Pattern2DInternalLine[] = [];
  if (partKind === 'patch-pocket') {
    extraLines.push({
      id: nextUid('il-pkt'),
      pieceId,
      kind: 'stitch',
      label: 'Pocket Mouth Twin Topstitch',
      x1: Number((-hw + 0.8).toFixed(2)),
      y1: Number((-hh + 1.2).toFixed(2)),
      x2: Number((hw - 0.8).toFixed(2)),
      y2: Number((-hh + 1.2).toFixed(2)),
      foldAngleDeg: 180,
      foldStrength: 0,
      stitchStyle: 'double-needle',
      colorHex: '#D4A039',
      stitchLengthMm: 3.5,
      stitchWidthMm: 4.5
    });
  }

  return {
    doc: {
      ...doc,
      version: doc.version + 1,
      pieces: [...doc.pieces, piece],
      internalLines:
        extraLines.length > 0 ? [...(doc.internalLines ?? []), ...extraLines] : doc.internalLines
    },
    pieceId
  };
}



