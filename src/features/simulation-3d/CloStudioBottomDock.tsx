/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Scissors,
  Layers,
  Gem,
  Activity,
  User,
  Sun,
  Download,
  Camera,
  RotateCw,
  Trash2,
  RefreshCw,
  Expand,
  Orbit,
  Droplets,
  Play,
  Pause,
  Upload,
  Bone,
  Sparkles,
  BookmarkPlus,
  X,
  ImageDown,
  Eye,
  EyeOff,
  Snowflake,
  Wind,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import {
  DEFAULT_AVATAR_MORPH_OVERRIDE,
  DEFAULT_GARMENT_MODULAR_DESIGN,
  type AvatarDisplayStyle,
  type BackCutId,
  type CameraLensMm,
  type ExtendedAvatarPoseId,
  type GarmentArchetypeId,
  type GravityEnvironmentId,
  type HemlineCutId,
  type NecklineCutId,
  type SimulationCameraPreset,
  type SimulationLightingPreset,
  type SimulationVisualizationMode,
  type SkirtCutId,
  type StageFloorFinishId,
  type TextilePrintFinishId,
  type TrimHardwareKind,
  type WaistlineStyleId,
  type WindModeId
} from './ports/simulation-ports';
import {
  AVATAR_MOTION_CATALOG,
  AVATAR_STUDIO_FINISHES,
  RIGGED_AVATAR_PRESETS,
  type AvatarMotionCategory,
  type RiggedAvatarPresetMeta
} from './runtime/avatar-rig-math';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import { CoutureCraftPanel } from './CoutureCraftPanel';
import {
  FABRIC_LIBRARY_CATEGORIES,
  getSimulationFabricById,
  type FabricLibraryCategoryId
} from '../../engine/fabric/simulation-fabric-library';
import { CreativeBrushBar } from './CreativeBrushBar';
import { SimulationBakeTimelineBar } from './SimulationBakeTimelineBar';
import {
  ANATOMICAL_BAND_SPECS,
  autoApplyContactEdgeFinishes,
  autoApplyStayTapeToStructuralSeams,
  buildSimpleClothPatternDocument,
  ensurePhysicalBandPieces,
  inspectAnatomicalContactBands,
  MULTI_GARMENT_OUTFIT_PRESETS,
  toggleGarmentMultiLayer,
  updateAnatomicalContactBand,
  type AnatomicalBandZone
} from './runtime/pattern-2d-cad-engine';

const AVATAR_ARCHETYPE_SVG: Readonly<Record<RiggedAvatarPresetMeta['archetype'], string>> = {
  female: 'M16 4.5a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 0 1 0-5.2M12 11.5h8l2.5 6.5m-13 0l2.5-6.5m1 0l-1.5 6.5l3 1.5l-1.5 8m4-8l1.5 8m-2.5-16l1.5 6.5l-3 1.5',
  male: 'M16 4.5a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 0 1 0-5.2M10.5 11.5h11l2 7.5m-15 0l2-7.5m1.5 0l.8 7.5l-1.3 8.5m8.5-16l-.8 7.5l1.3 8.5',
  mannequin: 'M16 4.5a2.4 2.4 0 1 1 0 4.8a2.4 2.4 0 0 1 0-4.8M11 11h10l3 6m-16 0l3-6m2 0l1 8l-2 8.5m6-16.5l-1 8l2 8.5M12.5 15h7',
  form: 'M14 5h4v2h-4zM11 9h10l-1.5 6l2.5 5H10l2.5-5zM16 20v7.5M12 27.5h8'
};

type BottomDockTab = 'create' | 'garment' | 'fabric' | 'physics' | 'trims' | 'fit' | 'avatar' | 'stage';

const MODULAR_NECKLINES: ReadonlyArray<{ readonly id: NecklineCutId; readonly label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'strapless', label: 'Strapless' },
  { id: 'sweetheart', label: 'Sweetheart' },
  { id: 'v-neck', label: 'V-Neck' },
  { id: 'boat', label: 'Boat' },
  { id: 'square', label: 'Square' },
  { id: 'halter', label: 'Halter' },
  { id: 'one-shoulder', label: '1-Shldr' }
];

const MODULAR_BACKS: ReadonlyArray<{ readonly id: BackCutId; readonly label: string }> = [
  { id: 'full', label: 'Full' },
  { id: 'scoop', label: 'Scoop' },
  { id: 'deep-v', label: 'Deep V' },
  { id: 'open-keyhole', label: 'Keyhole' }
];

const MODULAR_WAISTS: ReadonlyArray<{ readonly id: WaistlineStyleId; readonly label: string }> = [
  { id: 'natural', label: 'Natural' },
  { id: 'empire', label: 'Empire' },
  { id: 'drop-basque', label: 'Basque' },
  { id: 'corset-cinch', label: 'Corset' }
];

const MODULAR_SKIRTS: ReadonlyArray<{ readonly id: SkirtCutId; readonly label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'pencil', label: 'Pencil' },
  { id: 'a-line', label: 'A-Line' },
  { id: 'sunburst', label: 'Sunburst' },
  { id: 'mermaid', label: 'Mermaid' },
  { id: 'pleated', label: 'Pleated' },
  { id: 'tiered', label: 'Tiered' },
  { id: 'crinoline', label: 'Crinoline' }
];

const MODULAR_HEMS: ReadonlyArray<{ readonly id: HemlineCutId; readonly label: string }> = [
  { id: 'level', label: 'Level' },
  { id: 'high-low', label: 'High-Low' },
  { id: 'asym-slash', label: 'Asym' },
  { id: 'handkerchief', label: 'Hanky' },
  { id: 'scalloped', label: 'Scallop' }
];

const GRAVITY_WORLDS: ReadonlyArray<{
  readonly id: GravityEnvironmentId;
  readonly label: string;
  readonly badge: string;
  readonly svgPath: string;
}> = [
  { id: 'earth', label: 'Earth', badge: '1.0g', svgPath: 'M16 5a11 11 0 1 0 0 22a11 11 0 1 0 0-22M5 16h22M16 5c4 3 4 19 0 22M16 5c-4 3-4 19 0 22' },
  { id: 'moon', label: 'Moon', badge: '0.16g', svgPath: 'M21 17.5A8.5 8.5 0 0 1 11.5 8a8.5 8.5 0 1 0 9.5 9.5z' },
  { id: 'zero-g', label: 'Zero-G', badge: '0.0g', svgPath: 'M16 12a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 16c3-7 21-7 24 0c-3 7-21 7-24 0z' },
  { id: 'heavy', label: 'Heavy', badge: '1.6g', svgPath: 'M16 6v14M10 15l6 6l6-6M7 25h18' },
  { id: 'underwater', label: 'Aqua', badge: 'H₂O', svgPath: 'M4 13c3-3 6-3 9 0s6 3 9 0s4-2 6 0M4 20c3-3 6-3 9 0s6 3 9 0s4-2 6 0' }
];

const GARMENT_ARCHETYPES: ReadonlyArray<{
  readonly id: Exclude<GarmentArchetypeId, 'auto'>;
  readonly label: string;
  readonly svgPath: string;
  readonly isUnderwear?: boolean;
}> = [
  { id: 'bralette-briefs', label: 'Bralette', isUnderwear: true, svgPath: 'M10 7v4l6 4 6-4V7M8 14h16v3H8zM10 20h12l-2 6h-8z' },
  { id: 'sports-bra-shorts', label: 'Sports', isUnderwear: true, svgPath: 'M11 6h10l1 9H10zM10 18h12l1 8h-5l-2-4-2 4H9z' },
  { id: 'boxer-briefs', label: 'Boxers', isUnderwear: true, svgPath: 'M9 11h14v3H9zM9 14h14l1 10h-6l-2-4-2 4H8z' },
  { id: 'bodysuit-base', label: 'Bodysuit', isUnderwear: true, svgPath: 'M11 6v4c2 2 8 2 10 0V6M10 10h12l-1 10-5 6-5-6z' },
  { id: 'lace-lingerie', label: 'Lingerie', isUnderwear: true, svgPath: 'M10 7l3 4l3-2l3 2l3-4v6c-3 2-9 2-12 0zM9 18h14l-1.5 5l-5.5 3.5l-5.5-3.5z' },
  { id: 'thigh-stockings', label: 'Stockings', isUnderwear: true, svgPath: 'M9 6h5l-.6 10l-.8 11H10l-.8-11zM18 6h5l-.2 10l-.8 11h-2.6l-.8-11zM9 8h5M18 8h5' },
  { id: 'tailored-pants', label: 'Pants', svgPath: 'M10 6h12l2 21h-6l-2-13-2 13H8z' },
  { id: 'joggers', label: 'Sweats', svgPath: 'M10 6h12l2.5 14-1.5 7h-5l-2-13-2 13H9l-1.5-7zM10 24h4M18 24h4' },
  { id: 'crew-tshirt', label: 'T-Shirt', svgPath: 'M12 6c2 2.5 6 2.5 8 0l6 4-2.5 5-3.5-2v13H12V13l-3.5 2L6 10z' },
  { id: 'sweatshirt', label: 'Sweat', svgPath: 'M12 6c2 2 6 2 8 0l7 5-2 15h-4l-.5-11v11h-9V15L11 26H7L5 11z' },
  { id: 'tailored-suit', label: 'Suit', svgPath: 'M12 5l4 6 4-6 6 4-2 10h-3l-.5-7v5l1.5 10h-5l-1-9-1 9h-5l1.5-10v-5L11 19H8L6 9z' },
  { id: 'midi-skirt', label: 'Midi', svgPath: 'M11 8h10l4 18H7z' },
  { id: 'pencil-skirt', label: 'Pencil', svgPath: 'M11 8h10l1 9-1.5 9h-9L10 17z' },
  { id: 'knife-pleat', label: 'Pleated', svgPath: 'M11 8h10l5 18H6zM13 8l-2 18M16 8v18M19 8l2 18' },
  { id: 'atelier-dress', label: 'Dress', svgPath: 'M12 5h8l2 6-2 4 5 11H7l5-11-2-4z' },
  { id: 'cropped-top', label: 'Crop', svgPath: 'M11 7c2 3 8 3 10 0l2 6-2 7H11l-2-7z' },
  { id: 'corset-peplum', label: 'Corset', svgPath: 'M11 7c2 2 8 2 10 0l-1 8 5 6H7l5-6z' },
  { id: 'draped-tunic', label: 'Tunic', svgPath: 'M10 6l11 4-1 7 4 8H8l3-9z' },
  { id: 'couture-cape', label: 'Cape', svgPath: 'M13 5h6l9 18c-5 2-19 2-24 0z' },
  { id: 'wrap-gown', label: 'Gown', svgPath: 'M12 4h8l1 8 6 15H5l6-15zM13 12l8 11' },
  { id: 'ballgown', label: 'Ball', svgPath: 'M12 6c2 2 6 2 8 0l-1 6c7 4 9 10 9 15H4c0-5 2-11 9-15z' },
  { id: 'algerian-caftan', label: 'Caftan', svgPath: 'M13 4h6l1 3 6 4-2 9-3-1-1-6v3l5 12H7l5-12v-3l-1 6-3 1-2-9 6-4zM16 7v14M11 14h10' },
  { id: 'algerian-karakou', label: 'Karakou', svgPath: 'M13 5h6l1 2 6 4-1.5 11h-3.5l-.5-8v7H11.5v-7L11 22H7.5L6 11l6-4zM16 7v14' },
  { id: 'seroual-chelka', label: 'Chelka', svgPath: 'M10 6h12v3H10zM10 9h12l4 18h-7l-3-11-3 11H6zM8 19l-2 8M24 19l2 8' },
  { id: 'fitted-tank', label: 'Rib Tank', svgPath: 'M11 6h2.5v4c1 1.5 4 1.5 5 0V6H21l1 8-1.5 12h-9L10 14z' },
  { id: 'fitted-turtleneck', label: 'Fitted Knit', svgPath: 'M13 4h6v3l5 3.5-1.5 15.5h-3l-.5-11v11h-6V15l-.5 11h-3L8 10.5L13 7z' },
  { id: 'tight-tunic', label: 'Tight Tunic', svgPath: 'M11 6h3c1 2 3 2 4 0h3l1 7-2 5 1 9H11l1-9-2-5z' },
  { id: 'selvedge-jeans', label: 'Denim Jeans', svgPath: 'M10 6h12v3H10zM10 9h12l1 18h-5l-2-12-2 12H9zM11 11h3M18 11h3' }
];

const FABRIC_SWATCH_META: Readonly<
  Record<string, { readonly bg: string; readonly stripe: string; readonly short: string }>
> = {
  'wool-crepe': { bg: '#3A3835', stripe: '#56524C', short: 'Wool' },
  'cotton-twill': { bg: '#C7B89E', stripe: '#AE9C7F', short: 'Twill' },
  'silk-charmeuse': { bg: '#7D3C4A', stripe: '#A85769', short: 'Silk' },
  'linen-heavy': { bg: '#D8CEBC', stripe: '#B9AA90', short: 'Linen' },
  'selvedge-denim': { bg: '#2C3D55', stripe: '#4C6485', short: 'Denim' },
  'ponte-roma': { bg: '#25282E', stripe: '#3E434E', short: 'Ponte' }
};

const PRINT_FINISH_TILES: ReadonlyArray<{
  readonly id: TextilePrintFinishId;
  readonly label: string;
  readonly style: React.CSSProperties;
}> = [
  { id: 'solid', label: 'Weave', style: { background: '#78716C' } },
  {
    id: 'houndstooth',
    label: 'Hound',
    style: {
      backgroundColor: '#F2ECE1',
      backgroundImage:
        'conic-gradient(#1D1B1A 90deg, transparent 90deg 180deg, #1D1B1A 180deg 270deg, transparent 270deg)',
      backgroundSize: '8px 8px'
    }
  },
  {
    id: 'pinstripe',
    label: 'Stripe',
    style: {
      backgroundColor: '#1C222D',
      backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 4px, #E5E0D5 4px 5px)'
    }
  },
  {
    id: 'tartan',
    label: 'Tartan',
    style: {
      backgroundColor: '#1F3A32',
      backgroundImage:
        'linear-gradient(90deg, rgba(155,36,42,0.75) 2px, transparent 2px), linear-gradient(rgba(218,178,86,0.75) 2px, transparent 2px)',
      backgroundSize: '8px 8px'
    }
  },
  {
    id: 'velvet',
    label: 'Velvet',
    style: { background: 'radial-gradient(circle at 30% 30%, #8C314E, #4A1828 70%, #240A12)' }
  },
  {
    id: 'metallic-lame',
    label: 'Lamé',
    style: { background: 'linear-gradient(135deg, #F6E2B3 0%, #C89F52 48%, #7C5C24 100%)' }
  },
  {
    id: 'silk-organza',
    label: 'Sheer',
    style: {
      background:
        'linear-gradient(135deg, rgba(244,240,232,0.95) 0%, rgba(208,225,240,0.65) 55%, rgba(244,226,235,0.85) 100%)'
    }
  },
  {
    id: 'quilted-puffer',
    label: 'Quilt',
    style: {
      backgroundColor: '#2B313B',
      backgroundImage:
        'repeating-linear-gradient(45deg, transparent 0 6px, rgba(255,255,255,0.22) 6px 7px), repeating-linear-gradient(-45deg, transparent 0 6px, rgba(255,255,255,0.22) 6px 7px)'
    }
  },
  {
    id: 'algerian-fetla',
    label: 'Fetla',
    style: {
      backgroundColor: '#0E3B2C',
      backgroundImage:
        'radial-gradient(circle at 50% 50%, #F5D57A 0 2px, transparent 2.5px), linear-gradient(90deg, #E3BC5A 0 2px, transparent 2px, transparent 12px, #E3BC5A 12px)'
    }
  },
  {
    id: 'royal-brocade',
    label: 'Brocade',
    style: {
      backgroundColor: '#1A344B',
      backgroundImage:
        'repeating-linear-gradient(45deg, transparent 0 4px, rgba(235,198,110,0.68) 4px 5px), repeating-linear-gradient(-45deg, transparent 0 4px, rgba(235,198,110,0.68) 4px 5px)'
    }
  }
];

const COLORWAY_DOTS: ReadonlyArray<{ readonly hex: string | null; readonly label: string; readonly preview: string }> = [
  { hex: null, label: 'Native', preview: 'conic-gradient(#D8CEBC, #7D3C4A, #2C3D55, #D8CEBC)' },
  { hex: '#F3EFE6', label: 'Ivory', preview: '#F3EFE6' },
  { hex: '#1F1E1C', label: 'Noir', preview: '#1F1E1C' },
  { hex: '#8F2D36', label: 'Bordeaux', preview: '#8F2D36' },
  { hex: '#28405C', label: 'Marine', preview: '#28405C' },
  { hex: '#4B5A45', label: 'Olive', preview: '#4B5A45' },
  { hex: '#B97A4B', label: 'Camel', preview: '#B97A4B' },
  { hex: '#C7A9B3', label: 'Blush', preview: '#C7A9B3' }
];

const TOPSTITCH_DOTS: ReadonlyArray<{ readonly hex: string; readonly label: string }> = [
  { hex: '#C8A054', label: 'Gold Thread' },
  { hex: '#F5F1E8', label: 'Ivory Thread' },
  { hex: '#DC2626', label: 'Couture Red Thread' },
  { hex: '#18181B', label: 'Noir Thread' }
];

const TRIM_CARDS: ReadonlyArray<{ readonly id: TrimHardwareKind; readonly label: string; readonly glyph: string }> = [
  { id: 'brass-button', label: 'Button', glyph: '◉' },
  { id: 'pearl-stud', label: 'Pearl', glyph: '◎' },
  { id: 'zipper-pull', label: 'Zipper', glyph: '⇕' },
  { id: 'tailor-clasp', label: 'Clasp', glyph: '⋈' }
];

const CAMERA_PRESETS: ReadonlyArray<{ readonly id: SimulationCameraPreset; readonly label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'three-quarter', label: '3/4' },
  { id: 'right', label: 'Side' },
  { id: 'back', label: 'Back' },
  { id: 'top', label: 'Top' },
  { id: 'hem', label: 'Hem' }
];

const POSE_CARDS: ReadonlyArray<{ readonly id: ExtendedAvatarPoseId; readonly label: string; readonly svgPath: string }> = [
  {
    id: 'CANONICAL_A_POSE',
    label: 'A-Pose',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M11 11h10l3 8m-13-8l-3 8m4-8l1 9l-2 9m6-9l2 9'
  },
  {
    id: 'TAILORED_STAND',
    label: 'Stand',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l1 8m-9-8l-1 8m2-8l1 9l-1 9m4-9l1 9'
  },
  {
    id: 'ARM_FORWARD_45',
    label: 'Arm 45°',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l5-2m-13 2l-4 4m5-4l1 9l-1 9m4-9l1 9'
  },
  {
    id: 'RUNWAY_STRIDE',
    label: 'Stride',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l3 7m-11-7l-2 7m3-7l1 9l-3 9m5-9l4 9'
  },
  {
    id: 'CATWALK_WALK',
    label: 'Catwalk',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M11 11h10l4 5m-14-5l-4 7m6-7l2 8l-4 9m5-9l5 9'
  },
  {
    id: 'SEATED_90',
    label: 'Seated',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M13 11h6l3 6m-9-6l-2 6m3-6v8h6v7'
  }
];

const LIGHTING_SPHERES: ReadonlyArray<{
  readonly id: SimulationLightingPreset;
  readonly label: string;
  readonly sphereGrad: string;
}> = [
  {
    id: 'fortnite-lobby',
    label: 'Paris Runway',
    sphereGrad: 'radial-gradient(circle at 38% 24%, #F7DFBE 0%, #7C664C 42%, #171516 100%)'
  },
  {
    id: 'atelier-daylight',
    label: 'Daylight',
    sphereGrad: 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #E7DFD3 58%, #B5AA98 100%)'
  },
  {
    id: 'runway-spot',
    label: 'Runway',
    sphereGrad: 'radial-gradient(circle at 50% 20%, #FFF3D4 0%, #595247 55%, #161513 100%)'
  },
  {
    id: 'dramatic-rim',
    label: 'Rim Noir',
    sphereGrad: 'radial-gradient(circle at 78% 30%, #FFB870 0%, #2B3B5C 52%, #0D0F14 100%)'
  },
  {
    id: 'dark-cyclorama',
    label: 'Slate',
    sphereGrad: 'radial-gradient(circle at 35% 30%, #E8EEF8 0%, #586070 55%, #1E2026 100%)'
  },
  {
    id: 'golden-hour',
    label: 'Golden',
    sphereGrad: 'radial-gradient(circle at 28% 28%, #FFD89B 0%, #D96B43 52%, #2E1F27 100%)'
  },
  {
    id: 'cyber-neon',
    label: 'Neon',
    sphereGrad: 'radial-gradient(circle at 30% 25%, #22D3EE 0%, #EC4899 54%, #0B0C1A 100%)'
  },
  {
    id: 'concrete-loft',
    label: 'Loft',
    sphereGrad: 'radial-gradient(circle at 35% 25%, #F8FAFC 0%, #CBD5E1 56%, #64748B 100%)'
  }
];

const WIND_PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly patch: {
    readonly enabled: boolean;
    readonly speedMps: number;
    readonly azimuthDeg: number;
    readonly elevationDeg: number;
    readonly turbulence: number;
    readonly gustFrequencyHz: number;
    readonly gustStrength: number;
    readonly mode: WindModeId;
  };
}> = [
  {
    id: 'calm',
    label: 'Calm',
    patch: { enabled: false, speedMps: 0, azimuthDeg: 90, elevationDeg: 0, turbulence: 0.1, gustFrequencyHz: 0.5, gustStrength: 0, mode: 'steady' }
  },
  {
    id: 'studio-fan',
    label: 'Studio Fan',
    patch: { enabled: true, speedMps: 4.5, azimuthDeg: 65, elevationDeg: 6, turbulence: 0.18, gustFrequencyHz: 0.6, gustStrength: 0.12, mode: 'steady' }
  },
  {
    id: 'runway-breeze',
    label: 'Breeze',
    patch: { enabled: true, speedMps: 7.5, azimuthDeg: 0, elevationDeg: 8, turbulence: 0.35, gustFrequencyHz: 0.9, gustStrength: 0.35, mode: 'gusting' }
  },
  {
    id: 'crosswind',
    label: 'Crosswind',
    patch: { enabled: true, speedMps: 11.0, azimuthDeg: 90, elevationDeg: 4, turbulence: 0.45, gustFrequencyHz: 1.2, gustStrength: 0.45, mode: 'crosswind' }
  },
  {
    id: 'updraft',
    label: 'Updraft',
    patch: { enabled: true, speedMps: 13.5, azimuthDeg: 0, elevationDeg: 45, turbulence: 0.38, gustFrequencyHz: 1.0, gustStrength: 0.3, mode: 'updraft' }
  },
  {
    id: 'vortex',
    label: 'Vortex',
    patch: { enabled: true, speedMps: 15.0, azimuthDeg: 45, elevationDeg: 18, turbulence: 0.55, gustFrequencyHz: 1.5, gustStrength: 0.4, mode: 'vortex' }
  },
  {
    id: 'storm-gale',
    label: 'Storm Gale',
    patch: { enabled: true, speedMps: 26.0, azimuthDeg: 115, elevationDeg: 10, turbulence: 0.82, gustFrequencyHz: 2.2, gustStrength: 0.78, mode: 'gusting' }
  }
];

const WIND_MODES: ReadonlyArray<{ readonly id: WindModeId; readonly label: string }> = [
  { id: 'steady', label: 'Steady' },
  { id: 'gusting', label: 'Gusting' },
  { id: 'crosswind', label: 'Cross' },
  { id: 'updraft', label: 'Updraft' },
  { id: 'vortex', label: 'Vortex' }
];

const FLOOR_FINISHES: ReadonlyArray<{ readonly id: StageFloorFinishId; readonly label: string }> = [
  { id: 'matte', label: 'Matte' },
  { id: 'satin', label: 'Satin' },
  { id: 'mirror', label: 'Mirror' }
];

const CAMERA_LENSES: ReadonlyArray<CameraLensMm> = [24, 35, 50, 85];

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * CLO3D 8-Color Diagnostic Fit Map Vertical Scale Legend.
 */
export const CloFitMapLegend: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const mode = sim.visualizationMode;
  if (mode !== 'stress' && mode !== 'strain' && mode !== 'pressure' && mode !== 'ease') {
    return null;
  }

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const labels =
    mode === 'stress'
      ? { title: 'STRESS', top: '100 kPa', mid: '50', bot: '0 kPa' }
      : mode === 'strain'
        ? { title: 'STRAIN', top: '120%', mid: '110%', bot: '100%' }
        : mode === 'pressure'
          ? { title: 'PRESSURE', top: '2.5 kPa', mid: '1.2', bot: '0 kPa' }
          : { title: 'FIT', top: 'Tight', mid: 'Wear', bot: 'Ease' };

  return (
    <div
      data-testid="sim3d-fit-legend"
      className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-sm border shadow-sm ${
        isDarkStage
          ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
          : 'bg-white border-neutral-300 text-neutral-800'
      }`}
    >
      <span className="text-[9px] font-mono font-semibold tracking-wider">{labels.title}</span>
      <div className="flex items-stretch gap-1.5 h-36">
        <div
          className="w-3 rounded-xs border border-black/15"
          style={{
            background:
              'linear-gradient(to bottom, #DC2626 0%, #F97316 18%, #FACC15 36%, #84CC16 54%, #10B981 72%, #06B6D4 86%, #1D4ED8 100%)'
          }}
        />
        <div className="flex flex-col justify-between text-[9px] font-mono tabular-nums opacity-80">
          <span>{labels.top}</span>
          <span>{labels.mid}</span>
          <span>{labels.bot}</span>
        </div>
      </div>
    </div>
  );
});

CloFitMapLegend.displayName = 'CloFitMapLegend';

/**
 * Unified Collapsible Bottom Studio Dock — Visual-First CLO3D Atelier Control Strip.
 */
export const CloStudioBottomDock: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<BottomDockTab>('garment');
  const [fabricCategory, setFabricCategory] = useState<'all' | FabricLibraryCategoryId>('all');
  const [motionCategory, setMotionCategory] = useState<'all' | AvatarMotionCategory>('all');
  const [avatarSubTab, setAvatarSubTab] = useState<'avatars' | 'measurements' | 'physics'>('avatars');
  const [stageSubTab, setStageSubTab] = useState<'env' | 'wind'>('env');
  const [activeBandZone, setActiveBandZone] = useState<AnatomicalBandZone>('waist');
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  const bandSummaries = useMemo(
    () => inspectAnatomicalContactBands(sim.pattern2DDocument),
    [sim.pattern2DDocument]
  );

  const isDarkStage =
    sim.lightingPreset !== 'atelier-daylight' && sim.lightingPreset !== 'concrete-loft';
  const shellCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-900';
  const mutedCls = isDarkStage ? 'text-neutral-400' : 'text-neutral-500';
  const tileIdleCls = isDarkStage
    ? 'bg-[#22242A] border-neutral-700 hover:border-neutral-500 text-neutral-200'
    : 'bg-neutral-50 border-neutral-200 hover:border-neutral-400 text-neutral-800';

  const openTab = (tab: BottomDockTab) => {
    if (expanded && activeTab === tab) {
      setExpanded(false);
    } else {
      setActiveTab(tab);
      setExpanded(true);
    }
  };

  const handleWindCompassPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.buttons !== 1 && e.type === 'pointermove') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const angleRad = Math.atan2(dx, -dy);
    const azimuthDeg = Math.round(((angleRad * 180) / Math.PI + 360) % 360);
    const radiusFrac = Math.min(1, Math.hypot(dx, dy) / (rect.width * 0.44));
    const speedMps = Number((1.0 + radiusFrac * 24.0).toFixed(1));
    sim.updateWind({ enabled: true, azimuthDeg, speedMps });
    if (!sim.isRunning) {
      sim.setIsRunning(true);
    }
  };

  const handleExportPNG = () => {
    const dataUrl = sim.captureSnapshot();
    if (dataUrl) {
      triggerDownload(dataUrl, `patroner-3d-drape-${Date.now()}.png`);
    }
  };

  const handleExportOBJ = () => {
    const obj = sim.exportOBJ();
    if (!obj) return;
    const blob = new Blob([obj], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `patroner-garment-${sim.selectedFabricId}.obj`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportGLB = async () => {
    const blob = await sim.exportGLB();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `patroner-garment-${sim.selectedFabricId}.glb`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const tabs: ReadonlyArray<{
    readonly id: BottomDockTab;
    readonly label: string;
    readonly Icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'create', label: 'Create', Icon: Sparkles },
    { id: 'garment', label: 'Garment', Icon: Scissors },
    { id: 'fabric', label: 'Fabric', Icon: Layers },
    { id: 'physics', label: 'Physics', Icon: Orbit },
    { id: 'trims', label: 'Craft', Icon: Gem },
    { id: 'fit', label: 'Fit', Icon: Activity },
    { id: 'avatar', label: 'Avatar', Icon: User },
    { id: 'stage', label: 'Stage', Icon: Sun }
  ];

  const modular = sim.construction.modularDesign ?? DEFAULT_GARMENT_MODULAR_DESIGN;

  const windRad = (sim.wind.azimuthDeg * Math.PI) / 180;
  const windNorm = Math.min(1, sim.wind.speedMps / 25);
  const windDotX = 36 + Math.sin(windRad) * windNorm * 26;
  const windDotY = 36 - Math.cos(windRad) * windNorm * 26;

  return (
    <div
      data-testid="sim3d-bottom-dock"
      className="pointer-events-none absolute bottom-2.5 left-[54px] right-3 z-10 flex flex-col items-center gap-1.5"
    >
      {/* Floating Max-Quality Bake & 60 FPS Timeline Bar (stacks cleanly with zero overlap) */}
      <SimulationBakeTimelineBar />

      {/* Floating Visual Contextual Brush Palette (auto-stacks cleanly above dock with zero overlap) */}
      <CreativeBrushBar />

      {/* Expandable Visual Studio Strip */}
      {expanded && (
        <div
          data-testid={`sim3d-dock-panel-${activeTab}`}
          className={`pointer-events-auto w-full max-w-5xl rounded-sm border shadow-md px-3.5 py-2.5 ${shellCls}`}
        >
          {/* 0. MODULAR COUTURE GARMENT DESIGN BUILDER + SAVED LOOKS + 3D/UV EXPORT */}
          {activeTab === 'create' && (
            <div className="flex flex-col gap-2">
              {/* Row 0: Direct 3D CAD Authoring Shortcuts (Forms, Move/Scale/Rotate, Boolean, Sew/Fold/Stitch) */}
              <div className="flex flex-wrap items-center gap-1 pb-1.5 border-b border-neutral-200/20">
                <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                  3D CAD
                </span>
                {(
                  [
                    ['create-form-3d', '+ Form'],
                    ['move-3d', 'Move'],
                    ['scale-3d', 'Scale'],
                    ['rotate-3d', 'Rotate'],
                    ['boolean-3d', 'Boolean'],
                    ['sew-3d', 'Sew'],
                    ['fold-line-3d', 'Fold Line'],
                    ['stitch-line-3d', 'Stitch Line']
                  ] as const
                ).map(([toolId, label]) => {
                  const active = sim.studioTool === toolId;
                  return (
                    <button
                      key={toolId}
                      type="button"
                      data-testid={`sim3d-create-shortcut-${toolId}`}
                      onClick={() => sim.setStudioTool(toolId)}
                      className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Row 1: Neckline Cut + Back Cut + Waistline Style */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                    Neck
                  </span>
                  {MODULAR_NECKLINES.map(opt => {
                    const active = modular.neckline === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-mod-neck-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateModularDesign({ neckline: opt.id })}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                    Back
                  </span>
                  {MODULAR_BACKS.map(opt => {
                    const active = modular.backCut === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-mod-back-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateModularDesign({ backCut: opt.id })}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                    Waist
                  </span>
                  {MODULAR_WAISTS.map(opt => {
                    const active = modular.waistline === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-mod-waist-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateModularDesign({ waistline: opt.id })}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 2: Skirt Cut + Hemline Cut + Thigh Side Slit */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                    Skirt
                  </span>
                  {MODULAR_SKIRTS.map(opt => {
                    const active = modular.skirtCut === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-mod-skirt-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateModularDesign({ skirtCut: opt.id })}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-1 ${mutedCls}`}>
                    Hem
                  </span>
                  {MODULAR_HEMS.map(opt => {
                    const active = modular.hemline === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-mod-hem-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateModularDesign({ hemline: opt.id })}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center gap-1.5">
                  <span className={`text-[9.5px] font-mono uppercase tracking-wide ${mutedCls}`}>
                    Slit
                  </span>
                  <input
                    type="range"
                    data-testid="sim3d-mod-slit-slider"
                    min={0}
                    max={0.75}
                    step={0.05}
                    value={modular.sideSlitRatio}
                    onChange={e => sim.updateModularDesign({ sideSlitRatio: Number(e.target.value) })}
                    className="w-20 h-1 accent-[#C2593F] cursor-pointer"
                  />
                  <span className="text-[9.5px] font-mono tabular-nums w-8">
                    {Math.round(modular.sideSlitRatio * 100)}%
                  </span>
                </label>
              </div>

              {/* Row 3: Saved Design Look Variants + 1-Click 3D/UV Export */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-neutral-200/20">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="sim3d-save-look-btn"
                    onClick={() => sim.saveCurrentLook()}
                    className="h-6 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>Save Look</span>
                  </button>

                  {sim.savedLooks.length === 0 ? (
                    <span className={`text-[10px] font-mono ${mutedCls}`}>
                      Mix neckline, back, waist & skirt cuts, then save variants
                    </span>
                  ) : (
                    sim.savedLooks.map(look => (
                      <div
                        key={look.id}
                        className={`h-6 rounded-xs border inline-flex items-center overflow-hidden ${tileIdleCls}`}
                      >
                        <button
                          type="button"
                          data-testid={`sim3d-saved-look-${look.id}`}
                          onClick={() => sim.applySavedLook(look.id)}
                          className="h-full px-2 text-[10px] font-mono hover:text-[#C2593F] cursor-pointer"
                        >
                          {look.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${look.name}`}
                          onClick={() => sim.deleteSavedLook(look.id)}
                          className="h-full px-1 opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="sim3d-reset-modular-btn"
                    title="Reset Modular Garment Builder"
                    onClick={sim.resetModularDesign}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-create-export-obj"
                    onClick={sim.downloadGarmentObj}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <Download className="w-3 h-3" />
                    <span>.OBJ</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-create-export-glb"
                    onClick={sim.downloadGarmentGlb}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <Download className="w-3 h-3" />
                    <span>.GLB</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-create-export-uv"
                    onClick={sim.downloadTexturePng}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <ImageDown className="w-3 h-3" />
                    <span>UV .PNG</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 1. GARMENT SILHOUETTES, MULTI-GARMENT WARDROBE, UNDERWEAR & LIVE 3D SEWING */}
          {activeTab === 'garment' && (
            <div className="flex flex-col gap-2">
              {/* Row 0: Multi-Garment Outfit Presets + Currently Wearing Layer Chips + Stack Mode */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-neutral-200/20">
                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase mr-0.5 ${mutedCls}`}>
                    Outfits:
                  </span>
                  {MULTI_GARMENT_OUTFIT_PRESETS.map(preset => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`sim3d-outfit-${preset.id}`}
                      onClick={() => sim.equipOutfitPreset(preset.id)}
                      className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${tileIdleCls}`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className={`text-[9.5px] font-mono uppercase ${mutedCls}`}>
                    Wearing:
                  </span>
                  {sim.equippedGarments.length === 0 ? (
                    <span
                      data-testid="sim3d-bare-avatar-badge"
                      className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center ${tileIdleCls}`}
                    >
                      Bare Avatar (0 layers)
                    </span>
                  ) : (
                    sim.equippedGarments.map(layer => {
                      const isSel = sim.selectedGarmentLayer?.instanceId === layer.instanceId;
                      const fabMeta = getSimulationFabricById(layer.fabricId ?? sim.selectedFabricId);
                      const swatchHex = layer.colorHex ?? fabMeta?.visual.baseHex ?? '#78716C';
                      return (
                        <span
                          key={layer.instanceId}
                          data-testid={`sim3d-worn-layer-${layer.archetypeId}`}
                          className={`h-6 pl-1 pr-1 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 transition-all ${
                            isSel
                              ? 'bg-[#C2593F] border-[#C2593F] text-white ring-1 ring-[#C2593F]/60'
                              : layer.layerIndex === 0
                                ? 'bg-sky-600/20 border-sky-400/40 text-sky-300'
                                : 'bg-[#C2593F]/20 border-[#C2593F]/50 text-[#F2A995]'
                          }`}
                        >
                          <button
                            type="button"
                            data-testid={`sim3d-select-layer-${layer.archetypeId}`}
                            onClick={() => sim.selectGarmentLayer(layer.instanceId)}
                            title={`Click to select ${layer.label} and edit its fabric, physics & tailoring`}
                            className="inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs border border-black/30 shrink-0"
                              style={{ backgroundColor: swatchHex }}
                            />
                            <span className={layer.visible === false ? 'line-through opacity-60' : ''}>
                              L{layer.layerIndex} {layer.label}
                            </span>
                            <span className="opacity-75 hidden sm:inline">
                              · {fabMeta?.shortName ?? 'Fab'}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${layer.label}`}
                            data-testid={`sim3d-remove-layer-${layer.archetypeId}`}
                            onClick={() => sim.removeGarmentLayer(layer.instanceId)}
                            className="w-4 h-4 rounded-xs hover:bg-black/25 inline-flex items-center justify-center cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })
                  )}
                  {(sim.equippedGarments.length > 0 || sim.panels.length > 0) && (
                    <button
                      type="button"
                      data-testid="sim3d-clear-all-garments-btn"
                      title="Unwear all garments down to the bare avatar"
                      onClick={sim.clearAllGarments}
                      className="h-6 px-2 rounded-xs border border-rose-500/50 bg-rose-500/15 hover:bg-rose-600 hover:text-white text-rose-400 text-[10px] font-mono font-semibold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      Unwear All
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="sim3d-stack-mode-btn"
                    aria-pressed={sim.stackModeActive}
                    title="When active, clicking any garment stacks it as an extra simultaneous layer instead of replacing"
                    onClick={() => sim.setStackModeActive(!sim.stackModeActive)}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      sim.stackModeActive
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : tileIdleCls
                    }`}
                  >
                    {sim.stackModeActive ? '✓ Stack Mode ON' : '+ Stack Layer'}
                  </button>
                </div>
              </div>

              {/* Row 0.5: Selected Garment Inspector Bar (Per-Garment Fabric jump, Hide, Freeze, Layer Order & Opacity) */}
              {sim.selectedGarmentLayer && (() => {
                const sel = sim.selectedGarmentLayer;
                const selFab = getSimulationFabricById(sel.fabricId ?? sim.selectedFabricId);
                const sortedIdx = [...sim.equippedGarments]
                  .sort((a, b) => a.layerIndex - b.layerIndex)
                  .findIndex(g => g.instanceId === sel.instanceId);
                return (
                  <div
                    data-testid="sim3d-selected-garment-bar"
                    className={`flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded-xs border text-[10px] ${
                      isDarkStage
                        ? 'bg-neutral-900/70 border-neutral-700/80'
                        : 'bg-neutral-50 border-neutral-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded-xs bg-[#C2593F] text-white font-mono text-[8.5px] uppercase tracking-wider shrink-0">
                        SELECTED · L{sel.layerIndex}
                      </span>
                      <span className="font-semibold truncate">{sel.label}</span>
                      <span className={`font-mono truncate ${mutedCls}`}>
                        {selFab?.name ?? sim.selectedFabric.name}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="flex items-center gap-1.5">
                        <span className={`font-mono text-[9.5px] ${mutedCls}`}>Opacity</span>
                        <input
                          type="range"
                          data-testid="sim3d-selected-garment-opacity"
                          min={0.2}
                          max={1.0}
                          step={0.05}
                          value={sel.opacityScale ?? 1}
                          onChange={e =>
                            sim.updateGarmentLayer(sel.instanceId, {
                              opacityScale: Number(e.target.value)
                            })
                          }
                          className="w-16 h-1 accent-[#C2593F] cursor-pointer"
                        />
                        <span className="font-mono text-[9.5px] tabular-nums w-8">
                          {Math.round((sel.opacityScale ?? 1) * 100)}%
                        </span>
                      </label>

                      <button
                        type="button"
                        data-testid="sim3d-selected-garment-visibility"
                        onClick={() => sim.toggleGarmentLayerVisibility(sel.instanceId)}
                        className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                          sel.visible === false
                            ? 'bg-amber-600 text-white border-amber-500'
                            : tileIdleCls
                        }`}
                      >
                        {sel.visible === false ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                        <span>{sel.visible === false ? 'Hidden' : 'Visible'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="sim3d-selected-garment-freeze"
                        onClick={() => sim.toggleGarmentLayerFrozen(sel.instanceId)}
                        className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                          sel.frozen ? 'bg-sky-600 text-white border-sky-500' : tileIdleCls
                        }`}
                      >
                        <Snowflake className="w-3 h-3" />
                        <span>{sel.frozen ? 'Frozen' : 'Freeze'}</span>
                      </button>

                      {sim.equippedGarments.length >= 2 && (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            data-testid="sim3d-selected-garment-layer-down"
                            disabled={sortedIdx <= 0}
                            title="Move garment closer to body (lower layer)"
                            onClick={() => sim.moveGarmentLayerOrder(sel.instanceId, -1)}
                            className={`h-5.5 px-1 rounded-xs border inline-flex items-center cursor-pointer disabled:opacity-35 ${tileIdleCls}`}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            data-testid="sim3d-selected-garment-layer-up"
                            disabled={sortedIdx >= sim.equippedGarments.length - 1}
                            title="Move garment outward (higher layer)"
                            onClick={() => sim.moveGarmentLayerOrder(sel.instanceId, 1)}
                            className={`h-5.5 px-1 rounded-xs border inline-flex items-center cursor-pointer disabled:opacity-35 ${tileIdleCls}`}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        data-testid="sim3d-selected-garment-edit-fabric"
                        onClick={() => setActiveTab('fabric')}
                        className="h-5.5 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[9.5px] font-medium cursor-pointer whitespace-nowrap"
                      >
                        Edit Fabric →
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Row 1: 4 Underwear (L0) + 15 Ready-to-Wear & Couture Garment Block Cards */}
              <div className="flex flex-wrap items-center gap-1">
                {GARMENT_ARCHETYPES.map(arch => {
                  const isWorn = sim.equippedGarments.some(g => g.archetypeId === arch.id);
                  return (
                    <button
                      key={arch.id}
                      type="button"
                      data-testid={`sim3d-archetype-${arch.id}`}
                      title={isWorn ? `Wearing ${arch.label} — click to unwear` : `Wear ${arch.label}`}
                      onClick={() => sim.wearGarmentArchetype(arch.id)}
                      className={`relative w-[48px] py-1 rounded-xs border flex flex-col items-center gap-0.5 cursor-pointer transition-colors ${
                        isWorn
                          ? arch.isUnderwear
                            ? 'bg-sky-600 text-white border-sky-500'
                            : 'bg-[#C2593F] text-white border-[#C2593F]'
                          : tileIdleCls
                      }`}
                    >
                      {arch.isUnderwear && (
                        <span className="absolute top-0.5 right-0.5 text-[7px] font-mono opacity-80 leading-none">
                          L0
                        </span>
                      )}
                      <svg
                        viewBox="0 0 32 32"
                        className="w-4.5 h-4.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d={arch.svgPath} />
                      </svg>
                      <span className="text-[8px] font-medium leading-none truncate max-w-full px-0.5">
                        {arch.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Row 2: Live Per-Garment Tailoring Fit Ease + Cut Sliders + Arrange/Sew */}
              {(() => {
                const sel = sim.selectedGarmentLayer;
                const activeEase = sel?.construction?.fitEaseCm ?? sim.construction.fitEaseCm ?? 0;
                const activeHem = sel?.construction?.hemDeltaCm ?? sim.construction.hemDeltaCm;
                const activeFlare = sel?.construction?.flareScale ?? sim.construction.flareScale;
                const activePleat = sel?.construction?.pleatDepth ?? sim.construction.pleatDepth;
                const patchCut = (patch: Partial<typeof sim.construction>) => {
                  if (sel) {
                    sim.updateGarmentLayer(sel.instanceId, { construction: patch });
                  } else {
                    sim.updateConstruction(patch);
                  }
                };
                return (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 min-w-[260px]">
                  <label className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Fit Ease</span>
                      <span className="tabular-nums">
                        {activeEase > 0 ? `+${activeEase.toFixed(1)}` : activeEase.toFixed(1)}cm
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-fit-ease-slider"
                      min={-8.0}
                      max={20.0}
                      step={0.5}
                      value={activeEase}
                      onChange={e => patchCut({ fitEaseCm: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Hem</span>
                      <span className="tabular-nums">
                        {activeHem > 0 ? `+${activeHem}` : activeHem}cm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={45}
                      step={2}
                      value={activeHem}
                      onChange={e => patchCut({ hemDeltaCm: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Flare</span>
                      <span className="tabular-nums">{Math.round(activeFlare * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.5}
                      step={0.1}
                      value={activeFlare}
                      onChange={e => patchCut({ flareScale: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Pleats</span>
                      <span className="tabular-nums">{Math.round(activePleat * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={4.0}
                      step={0.1}
                      value={activePleat}
                      onChange={e => patchCut({ pleatDepth: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>
                </div>

              {/* Simple Cloth / Multi-Layer / Explode / Live Sew Controls */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {(() => {
                  const hasSimpleCloth = sim.pattern2DDocument.pieces.some(
                    p => p.arrangementZone === 'simple-cloth'
                  );
                  const hasMultiLayer = sim.pattern2DDocument.pieces.some(p => p.layerIndex > 0);
                  return (
                    <>
                      <button
                        type="button"
                        data-testid="sim3d-simple-cloth-btn"
                        aria-pressed={hasSimpleCloth}
                        title="Drape a pure single square woven cloth sheet over shoulders to test authentic fabric physics"
                        onClick={() => {
                          sim.updatePattern2DDocument(
                            () => buildSimpleClothPatternDocument(sim.effectiveMeasurements, 'shawl'),
                            { immediateSync: true }
                          );
                          if (!sim.isRunning) sim.setIsRunning(true);
                        }}
                        className={`h-8 px-2.5 rounded-xs border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          hasSimpleCloth ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        <span>Simple Cloth</span>
                      </button>
                      <button
                        type="button"
                        data-testid="sim3d-multilayer-toggle-btn"
                        aria-pressed={hasMultiLayer}
                        title="Toggle a real sewn second outer cloth layer (L1) with multi-layer self-collision"
                        onClick={() =>
                          sim.updatePattern2DDocument(prev => toggleGarmentMultiLayer(prev), {
                            immediateSync: true
                          })
                        }
                        className={`h-8 px-2.5 rounded-xs border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          hasMultiLayer ? 'bg-indigo-600 text-white border-indigo-600' : tileIdleCls
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>{hasMultiLayer ? '2 Layers' : '+ Multi-Layer'}</span>
                      </button>
                    </>
                  );
                })()}
                <button
                  type="button"
                  data-testid="sim3d-dock-explode-btn"
                  onClick={sim.explodePanelsToArrangement}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    sim.arrangedExploded ? 'bg-sky-600 text-white border-sky-600' : tileIdleCls
                  }`}
                >
                  <Expand className="w-3.5 h-3.5" />
                  <span>Arrange</span>
                </button>
                <button
                  type="button"
                  data-testid="sim3d-dock-sew-btn"
                  onClick={sim.triggerLiveSewPanels}
                  className="h-8 px-2.5 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Sew</span>
                </button>
                <button
                  type="button"
                  title="Reset garment cut"
                  onClick={sim.resetConstruction}
                  className={`p-1.5 rounded-xs border cursor-pointer ${tileIdleCls}`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              </div>
                );
              })()}
            </div>
          )}

          {/* 2. 28-FABRIC TEXTILE LIBRARY, PER-GARMENT TARGET SELECTOR, COUTURE FINISHES & PHYSICS */}
          {activeTab === 'fabric' && (() => {
            const activeFabricPreset = getSimulationFabricById(sim.selectedFabricId);
            const filteredFabrics = sim.fabricCatalog.filter(fab => {
              if (fabricCategory === 'all') return true;
              return getSimulationFabricById(fab.id)?.category === fabricCategory;
            });

            return (
              <div className="flex flex-col gap-2">
                {/* Row 0: Target Worn Garment Selector Strip (choose which worn garment receives fabric/color/physics) */}
                {sim.equippedGarments.length > 0 && (
                  <div
                    data-testid="sim3d-fabric-target-strip"
                    className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-neutral-200/20"
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`text-[9.5px] font-mono uppercase tracking-wide mr-0.5 ${mutedCls}`}>
                        Target Garment:
                      </span>
                      {sim.equippedGarments.map(layer => {
                        const isSel = sim.selectedGarmentLayer?.instanceId === layer.instanceId;
                        const fabMeta = getSimulationFabricById(layer.fabricId ?? sim.selectedFabricId);
                        const swatchHex = layer.colorHex ?? fabMeta?.visual.baseHex ?? '#78716C';
                        return (
                          <button
                            key={layer.instanceId}
                            type="button"
                            data-testid={`sim3d-fabric-target-${layer.archetypeId}`}
                            aria-pressed={isSel}
                            onClick={() => sim.selectGarmentLayer(layer.instanceId)}
                            className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-[#C2593F] text-white border-[#C2593F]'
                                : tileIdleCls
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs border border-black/25 shrink-0"
                              style={{ backgroundColor: swatchHex }}
                            />
                            <span>
                              L{layer.layerIndex} {layer.label}
                            </span>
                            <span className="opacity-75">· {fabMeta?.shortName ?? 'Fabric'}</span>
                          </button>
                        );
                      })}
                    </div>

                    {sim.selectedGarmentLayer && (
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[9.5px] font-mono">
                          <span className={mutedCls}>Opacity</span>
                          <input
                            type="range"
                            data-testid="sim3d-fabric-opacity-slider"
                            min={0.2}
                            max={1.0}
                            step={0.05}
                            value={sim.selectedGarmentLayer.opacityScale ?? 1}
                            onChange={e =>
                              sim.updateGarmentLayer(sim.selectedGarmentLayer!.instanceId, {
                                opacityScale: Number(e.target.value)
                              })
                            }
                            className="w-16 h-1 accent-[#C2593F] cursor-pointer"
                          />
                          <span className="tabular-nums w-8">
                            {Math.round((sim.selectedGarmentLayer.opacityScale ?? 1) * 100)}%
                          </span>
                        </label>
                        <button
                          type="button"
                          title={sim.selectedGarmentLayer.frozen ? 'Unfreeze selected garment' : 'Freeze selected garment'}
                          onClick={() =>
                            sim.toggleGarmentLayerFrozen(sim.selectedGarmentLayer!.instanceId)
                          }
                          className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                            sim.selectedGarmentLayer.frozen
                              ? 'bg-sky-600 text-white border-sky-500'
                              : tileIdleCls
                          }`}
                        >
                          <Snowflake className="w-3 h-3" />
                          <span>{sim.selectedGarmentLayer.frozen ? 'Frozen' : 'Freeze'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Row 1: Category Filter Pills + Active Textile Physics Telemetry Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Fabric library categories">
                    <button
                      type="button"
                      data-testid="sim3d-fabric-cat-all"
                      aria-pressed={fabricCategory === 'all'}
                      onClick={() => setFabricCategory('all')}
                      className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-medium cursor-pointer transition-colors ${
                        fabricCategory === 'all' ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                      }`}
                    >
                      All ({sim.fabricCatalog.length})
                    </button>
                    {FABRIC_LIBRARY_CATEGORIES.map(cat => {
                      const active = fabricCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          data-testid={`sim3d-fabric-cat-${cat.id}`}
                          aria-pressed={active}
                          onClick={() => setFabricCategory(cat.id)}
                          className={`h-5.5 px-1.5 rounded-xs border text-[9.5px] font-medium cursor-pointer transition-colors ${
                            active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                          }`}
                        >
                          {cat.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 text-[9.5px] font-mono tabular-nums">
                    <span className="font-semibold truncate max-w-[170px]" data-testid="sim3d-active-fabric-name">
                      {sim.selectedFabric.name}
                    </span>
                    <span className={mutedCls}>
                      {Math.round(sim.selectedFabric.gsm * sim.physicsOverride.weightScale)}g ·{' '}
                      {(sim.physicsOverride.thicknessMm ?? sim.selectedFabric.thicknessMm).toFixed(2)}mm ·{' '}
                      Elast {Math.round((activeFabricPreset?.cloPhysics.elasticRecovery ?? 0.8) * 100)}%
                    </span>
                    <button
                      type="button"
                      data-testid="sim3d-fabric-reset-btn"
                      title="Reset fabric physics overrides"
                      onClick={sim.resetPhysicsOverride}
                      className={`p-1 rounded-xs border cursor-pointer ${tileIdleCls}`}
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Row 2: Categorized 24-Fabric Library Swatch Grid */}
                <div
                  data-testid="sim3d-fabric-library-grid"
                  className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-1 max-h-[104px] overflow-y-auto pr-0.5"
                >
                  {filteredFabrics.map(fab => {
                    const preset = getSimulationFabricById(fab.id);
                    const legacyMeta = FABRIC_SWATCH_META[fab.id];
                    const bg = preset?.visual.baseHex ?? legacyMeta?.bg ?? '#666666';
                    const stripe = preset?.visual.weaveHex ?? legacyMeta?.stripe ?? '#888888';
                    const shortLabel = preset?.shortName ?? legacyMeta?.short ?? fab.name.slice(0, 9);
                    const active =
                      sim.selectedFabricId === fab.id && sim.physicsOverride.printFinish === 'solid';
                    return (
                      <button
                        key={fab.id}
                        type="button"
                        data-testid={`sim3d-swatch-${fab.id}`}
                        aria-pressed={active}
                        title={`${fab.name} · ${fab.gsm} gsm · ${fab.thicknessMm}mm · ${fab.stretch}`}
                        onClick={() => sim.setSelectedFabricId(fab.id)}
                        className={`flex items-center gap-1.5 px-1.5 py-1 rounded-xs border cursor-pointer text-left transition-all ${
                          active
                            ? 'border-[#C2593F] ring-1 ring-[#C2593F] bg-[#C2593F]/10'
                            : isDarkStage
                              ? 'border-neutral-700 hover:border-neutral-500 bg-[#22242A]'
                              : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50'
                        }`}
                      >
                        <span
                          className="w-6 h-6 rounded-xs shrink-0 border border-black/15"
                          style={{
                            backgroundColor: bg,
                            backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 2px, ${stripe}66 2px, ${stripe}66 4px)`
                          }}
                        />
                        <span className="min-w-0 flex flex-col leading-tight">
                          <span className="text-[9.5px] font-semibold truncate">{shortLabel}</span>
                          <span className={`text-[8.5px] font-mono tabular-nums ${mutedCls}`}>
                            {fab.gsm}g · {fab.thicknessMm.toFixed(1)}m
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Row 3: Couture Print/Finish Shaders + Dye Colorway Dots + Topstitch Thread */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-neutral-200/20">
                  <div className="flex items-center gap-1 flex-wrap">
                    {PRINT_FINISH_TILES.map(tile => {
                      const active = sim.physicsOverride.printFinish === tile.id;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          data-testid={`sim3d-print-${tile.id}`}
                          title={tile.label}
                          onClick={() =>
                            sim.updatePhysicsOverride({ printFinish: tile.id, colorwayHex: null })
                          }
                          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-xs border cursor-pointer transition-all ${
                            active
                              ? 'border-[#C2593F] ring-1 ring-[#C2593F]'
                              : isDarkStage
                                ? 'border-neutral-700 hover:border-neutral-500'
                                : 'border-neutral-200 hover:border-neutral-400'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-xs block border border-black/20"
                            style={tile.style}
                          />
                          <span className="text-[9px] font-medium leading-none">{tile.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1">
                      {COLORWAY_DOTS.map(dot => {
                        const active = sim.physicsOverride.colorwayHex === dot.hex;
                        return (
                          <button
                            key={dot.label}
                            type="button"
                            title={`Dye: ${dot.label}`}
                            onClick={() => sim.updatePhysicsOverride({ colorwayHex: dot.hex })}
                            className={`w-4 h-4 rounded-full border cursor-pointer ${
                              active ? 'ring-2 ring-[#C2593F] ring-offset-1' : 'border-black/25'
                            }`}
                            style={{ background: dot.preview }}
                          />
                        );
                      })}
                    </div>
                    <div className={`h-3.5 w-px ${isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200'}`} />
                    <div className="flex items-center gap-1" title="Topstitch Thread Color">
                      {TOPSTITCH_DOTS.map(st => {
                        const active = sim.physicsOverride.topstitchHex === st.hex;
                        return (
                          <button
                            key={st.hex}
                            type="button"
                            title={st.label}
                            onClick={() => sim.updatePhysicsOverride({ topstitchHex: st.hex })}
                            className={`w-3.5 h-3.5 rounded-xs border cursor-pointer ${
                              active ? 'ring-2 ring-[#C2593F] ring-offset-1' : 'border-black/25'
                            }`}
                            style={{ backgroundColor: st.hex }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 3.5: Researched Material Characteristics & KES-F Physics DNA Strip */}
                {activeFabricPreset && (() => {
                  const dna = activeFabricPreset.characteristics;
                  const drapePct = Math.round(
                    Math.max(6, Math.min(100, (1 - (activeFabricPreset.directional.bias.drapeCoefficient ?? 0.5)) * 115))
                  );
                  const stretchPct = Math.round(
                    Math.max(4, Math.min(100, (activeFabricPreset.directional.weft.stretchPercent / 85) * 100))
                  );
                  const gripPct = Math.round(
                    Math.max(8, Math.min(100, activeFabricPreset.cloPhysics.skinFriction * dna.staticFrictionBonus * 85))
                  );
                  const weightPct = Math.round(
                    Math.max(8, Math.min(100, (activeFabricPreset.gsm / 520) * 100))
                  );
                  return (
                    <div
                      data-testid="sim3d-fabric-dna-strip"
                      className={`px-2 py-1.5 rounded-xs border flex flex-wrap items-center justify-between gap-2 text-[9.5px] ${
                        isDarkStage
                          ? 'bg-neutral-900/70 border-neutral-700/70'
                          : 'bg-neutral-50 border-neutral-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded-xs bg-[#C2593F] text-white font-mono text-[8px] uppercase tracking-wider shrink-0">
                          SPECIFIC · MATERIAL
                        </span>
                        <span className="font-semibold truncate">{dna.weaveStructure}</span>
                        <span className={mutedCls}>{dna.handFeel}</span>
                        <span className="font-mono uppercase text-[8.5px] px-1 py-0.5 rounded-xs border border-current/20">
                          {dna.drapeClass}
                        </span>
                        <span className={`font-mono tabular-nums ${mutedCls}`}>
                          KES B {dna.kesBendingGfCm.toFixed(2)} · G {dna.kesShearGfCmDeg.toFixed(2)} · Porosity {Math.round(dna.airPermeability * 100)}% · Stiction {dna.staticFrictionBonus.toFixed(2)}×
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 font-mono text-[8.5px]">
                        {(
                          [
                            ['Drape', drapePct, 'bg-sky-500'],
                            ['Stretch', stretchPct, 'bg-emerald-500'],
                            ['Grip', gripPct, 'bg-amber-500'],
                            ['Weight', weightPct, 'bg-[#C2593F]']
                          ] as const
                        ).map(([lbl, pct, barCls]) => (
                          <div key={lbl} className="flex items-center gap-1">
                            <span className={mutedCls}>{lbl}</span>
                            <span className="w-10 h-1.5 rounded-xs bg-neutral-400/25 overflow-hidden block">
                              <span className={`block h-full ${barCls}`} style={{ width: `${pct}%` }} />
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Row 4: Material-Specific Physical Properties Matrix (14 Exclusive Textile & Seam Controls) */}
                <div
                  data-testid="sim3d-fabric-physics-matrix"
                  className="grid grid-cols-3 sm:grid-cols-7 gap-x-3 gap-y-1.5 pt-1.5 border-t border-neutral-200/20"
                >
                  {(
                    [
                      ['Weight', 'weightScale', 0.1, 6.0, 0.05, sim.physicsOverride.weightScale, `${Math.round(sim.selectedFabric.gsm * sim.physicsOverride.weightScale)}g`],
                      ['Warp Str', 'warpStretch', 0.05, 5.0, 0.05, sim.physicsOverride.warpStretch, `${Math.round(sim.physicsOverride.warpStretch * 100)}%`],
                      ['Weft Str', 'weftStretch', 0.05, 5.0, 0.05, sim.physicsOverride.weftStretch, `${Math.round(sim.physicsOverride.weftStretch * 100)}%`],
                      ['Shear', 'shearStiffness', 0.05, 5.0, 0.05, sim.physicsOverride.shearStiffness, `${Math.round(sim.physicsOverride.shearStiffness * 100)}%`],
                      ['Elasticity', 'elasticRecoveryScale', 0.1, 3.0, 0.05, sim.physicsOverride.elasticRecoveryScale ?? 1.0, `${Math.round((sim.physicsOverride.elasticRecoveryScale ?? 1.0) * 100)}%`],
                      ['Bend Warp', 'bendWarpScale', 0.05, 5.0, 0.05, sim.physicsOverride.bendWarpScale ?? 1.0, `${Math.round((sim.physicsOverride.bendWarpScale ?? 1.0) * 100)}%`],
                      ['Bend Weft', 'bendWeftScale', 0.05, 5.0, 0.05, sim.physicsOverride.bendWeftScale ?? 1.0, `${Math.round((sim.physicsOverride.bendWeftScale ?? 1.0) * 100)}%`],
                      ['Buckling', 'bucklingRatio', 0.02, 0.98, 0.02, sim.physicsOverride.bucklingRatio ?? 0.48, `${Math.round((sim.physicsOverride.bucklingRatio ?? 0.48) * 100)}%`],
                      ['Crease Hold', 'bucklingStiffness', 0.02, 0.98, 0.02, sim.physicsOverride.bucklingStiffness ?? 0.48, `${Math.round((sim.physicsOverride.bucklingStiffness ?? 0.48) * 100)}%`],
                      ['Shrinkage', 'shrinkagePct', -30, 30, 1, sim.physicsOverride.shrinkagePct ?? 0, `${(sim.physicsOverride.shrinkagePct ?? 0) > 0 ? '+' : ''}${sim.physicsOverride.shrinkagePct ?? 0}%`],
                      ['Damping', 'damping', 0.0, 3.0, 0.05, sim.physicsOverride.damping, `${Math.round(sim.physicsOverride.damping * 100)}%`],
                      ['Friction', 'friction', 0.0, 2.0, 0.02, sim.physicsOverride.friction, `${Math.round(sim.physicsOverride.friction * 100)}%`],
                      ['Thickness', 'thicknessMm', 0.1, 12.0, 0.1, sim.physicsOverride.thicknessMm ?? sim.selectedFabric.thicknessMm, `${(sim.physicsOverride.thicknessMm ?? sim.selectedFabric.thicknessMm).toFixed(2)}mm`],
                      ['Seam Str', 'globalSeamStrength', 0.05, 3.0, 0.05, sim.physicsOverride.globalSeamStrength ?? 1.0, `${Math.round((sim.physicsOverride.globalSeamStrength ?? 1.0) * 100)}%`]
                    ] as const
                  ).map(([label, key, min, max, step, val, readout]) => (
                    <label key={key} className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>{label}</span>
                        <span className="tabular-nums">{readout}</span>
                      </div>
                      <input
                        type="range"
                        data-testid={`sim3d-fabric-${key}`}
                        min={min}
                        max={max}
                        step={step}
                        value={val}
                        onChange={e => sim.updatePhysicsOverride({ [key]: Number(e.target.value) })}
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* 2.5. DEEP PHYSICS LAB: 5 GRAVITY WORLDS, SOLVER PARAMETERS, TWIRL, RAIN SOAK & SNAPSHOTS */}
          {activeTab === 'physics' && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {/* 5 Visual Gravity World Cards */}
                <div className="flex items-center gap-1.5">
                  {GRAVITY_WORLDS.map(world => {
                    const active = sim.physicsEnv.gravityPreset === world.id;
                    return (
                      <button
                        key={world.id}
                        type="button"
                        data-testid={`sim3d-gravity-${world.id}`}
                        onClick={() => sim.updatePhysicsEnv({ gravityPreset: world.id })}
                        className={`w-14 py-1.5 rounded-xs border flex flex-col items-center gap-0.5 cursor-pointer transition-colors ${
                          active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                        }`}
                      >
                        <svg
                          viewBox="0 0 32 32"
                          className="w-5 h-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d={world.svgPath} />
                        </svg>
                        <span className="text-[9px] font-medium leading-none">{world.label}</span>
                        <span className="text-[8px] font-mono opacity-75 leading-none">{world.badge}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Centrifugal Twirl + Rain Soak + Pressure Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Twirl Spin</span>
                      <span className="tabular-nums">{sim.metrics.twirlRpm} RPM</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="sim3d-physics-twirl-burst"
                        onClick={() => sim.triggerTwirl(10.0)}
                        className="h-5 px-2 rounded-xs bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-[9.5px] font-mono cursor-pointer shrink-0"
                      >
                        Burst
                      </button>
                      <input
                        type="range"
                        data-testid="sim3d-twirl-speed-slider"
                        min={0}
                        max={20}
                        step={0.5}
                        value={sim.physicsEnv.angularVelocityRadSec}
                        onChange={e =>
                          sim.updatePhysicsEnv({ angularVelocityRadSec: Number(e.target.value) })
                        }
                        className="w-full h-1 accent-fuchsia-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  <label className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={`inline-flex items-center gap-1 ${mutedCls}`}>
                        <Droplets className="w-3 h-3 text-sky-500" />
                        Rain Soak
                      </span>
                      <span className="tabular-nums">
                        {Math.round(sim.physicsEnv.rainWetness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="sim3d-rain-wetness-slider"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sim.physicsEnv.rainWetness}
                      onChange={e =>
                        sim.updatePhysicsEnv({ rainWetness: Number(e.target.value) })
                      }
                      className="w-full h-1 accent-sky-500 cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={mutedCls}>Air Pressure</span>
                      <span className="tabular-nums">
                        {sim.construction.internalPressureKpa.toFixed(1)} kPa
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={25}
                      step={0.2}
                      value={sim.construction.internalPressureKpa}
                      onChange={e => {
                        const val = Number(e.target.value);
                        sim.updateConstruction({ internalPressureKpa: val });
                        if (val !== 0 && !sim.isRunning) sim.setIsRunning(true);
                      }}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>
                </div>

                {/* Visual Lookbook Snapshots Strip */}
                <div className="flex items-center gap-1.5">
                  {sim.snapshots.map(snap => (
                    <button
                      key={snap.id}
                      type="button"
                      title={`Download ${snap.label}`}
                      onClick={() => triggerDownload(snap.dataUrl, `${snap.label.toLowerCase().replace(/\s+/g, '-')}.png`)}
                      className="w-10 h-10 rounded-xs overflow-hidden border border-neutral-400/50 cursor-pointer hover:ring-2 hover:ring-[#C2593F]"
                    >
                      <img src={snap.dataUrl} alt={snap.label} className="w-full h-full object-cover" />
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="sim3d-physics-snap-btn"
                    onClick={sim.saveVisualSnapshot}
                    title="Save Visual Look Snapshot"
                    className={`h-10 px-2 rounded-xs border text-[10px] font-mono inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer ${tileIdleCls}`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span className="text-[8.5px] leading-none">Snap</span>
                  </button>
                  <button
                    type="button"
                    title="Reset Dynamic Forces (Gravity World, Twirl, Rain Soak & Air Pressure)"
                    onClick={() => {
                      sim.updatePhysicsEnv({
                        gravityPreset: 'earth',
                        angularVelocityRadSec: 0,
                        rainWetness: 0
                      });
                      sim.updateConstruction({ internalPressureKpa: 0 });
                    }}
                    className={`h-10 px-2 rounded-xs border cursor-pointer ${tileIdleCls}`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className={`flex items-center justify-between text-[9.5px] font-mono ${mutedCls}`}>
                <span className="inline-flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-xs bg-[#C2593F] text-white text-[8px] uppercase tracking-wider">
                    SPECIFIC · FORCES
                  </span>
                  <span>Scene forces, pressure &amp; lookbook capture</span>
                </span>
                <span>Global solver (Substeps, Iterations, Particle Distance, Collisions) → Right Inspector</span>
              </div>
            </div>
          )}

          {/* 3. ANATOMICAL CONTACT BANDS (WAIST, NECK, HANDS, FEET) + 3D HARDWARE TRIMS */}
          {activeTab === 'trims' && (() => {
            const activeBand = bandSummaries[activeBandZone];
            const activeBandSpec = ANATOMICAL_BAND_SPECS[activeBandZone];
            const hasZoneEdges = activeBand.edgeCount > 0;
            const patchBand = (
              patch: Parameters<typeof updateAnatomicalContactBand>[2]
            ) => {
              sim.updatePattern2DDocument(
                prev => updateAnatomicalContactBand(prev, activeBandZone, patch),
                { immediateSync: true }
              );
            };
            return (
            <CoutureCraftPanel
              isDarkStage={isDarkStage}
              tileIdleCls={tileIdleCls}
              mutedCls={mutedCls}
              bandsAndTrimsSlot={
                <div className="space-y-2">
                  {/* Anatomical Contact Bands & Physics (Waistband / Neck / Hands / Feet) */}
                  <div
                    data-testid="sim3d-contact-bands-panel"
                    className={`rounded-xs border px-2 py-1.5 space-y-1.5 ${
                      isDarkStage ? 'bg-[#181A20] border-neutral-700' : 'bg-white border-neutral-200'
                    }`}
                  >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className={`text-[9.5px] font-mono uppercase tracking-wider mr-1 ${mutedCls}`}>
                      Contact Bands
                    </span>
                    {(['waist', 'neck', 'hands', 'feet'] as const).map(zoneId => {
                      const summary = bandSummaries[zoneId];
                      const spec = ANATOMICAL_BAND_SPECS[zoneId];
                      const selected = activeBandZone === zoneId;
                      return (
                        <button
                          key={zoneId}
                          type="button"
                          data-testid={`sim3d-band-zone-${zoneId}`}
                          aria-pressed={selected}
                          title={spec.description}
                          onClick={() => setActiveBandZone(zoneId)}
                          className={`h-6.5 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            selected
                              ? 'bg-[#C2593F] text-white border-[#C2593F]'
                              : tileIdleCls
                          }`}
                        >
                          <span>{spec.shortLabel}</span>
                          <span
                            className={`text-[8.5px] font-mono px-1 rounded-xs ${
                              selected
                                ? 'bg-white/20 text-white'
                                : summary.edgeCount === 0
                                  ? 'bg-neutral-200/60 text-neutral-400'
                                  : summary.enabled
                                    ? 'bg-emerald-500/15 text-emerald-700'
                                    : 'bg-neutral-200 text-neutral-600'
                            }`}
                          >
                            {summary.edgeCount === 0 ? '—' : summary.enabled ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      data-testid="sim3d-band-toggle"
                      disabled={!hasZoneEdges}
                      aria-pressed={activeBand.enabled}
                      onClick={() => patchBand({ enabled: !activeBand.enabled })}
                      className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono cursor-pointer disabled:opacity-40 ${
                        activeBand.enabled
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : tileIdleCls
                      }`}
                    >
                      {activeBandSpec.shortLabel} {activeBand.enabled ? 'ON' : 'OFF'}
                    </button>

                    {(activeBandZone === 'waist' || activeBandZone === 'neck') && (
                      <button
                        type="button"
                        data-testid="sim3d-band-stay-tape"
                        disabled={!hasZoneEdges}
                        aria-pressed={activeBand.stayTapeEnabled}
                        title="Reinforce structural seam hoop with non-stretch CLO3D Stay Tape"
                        onClick={() => patchBand({ stayTape: !activeBand.stayTapeEnabled })}
                        className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono cursor-pointer disabled:opacity-40 ${
                          activeBand.stayTapeEnabled
                            ? 'bg-amber-600 text-white border-amber-600'
                            : tileIdleCls
                        }`}
                      >
                        Stay Tape {activeBand.stayTapeEnabled ? 'ON' : 'OFF'}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="sim3d-band-add-3d-btn"
                      disabled={!hasZoneEdges && !activeBand.hasDedicatedBand}
                      title="Draft and sew real physical 3D ribbed/interfaced band panels for this contact zone"
                      onClick={() =>
                        sim.updatePattern2DDocument(
                          prev => ensurePhysicalBandPieces(prev, activeBandZone),
                          { immediateSync: true }
                        )
                      }
                      className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono cursor-pointer disabled:opacity-40 ${
                        activeBand.hasDedicatedBand
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-[#C2593F] text-white border-[#C2593F]'
                      }`}
                    >
                      {activeBand.hasDedicatedBand
                        ? `3D ${activeBandSpec.shortLabel} Band ✓`
                        : `+ Add 3D ${activeBandSpec.shortLabel} Band`}
                    </button>

                    <button
                      type="button"
                      data-testid="sim3d-band-auto-all"
                      title="Auto-bind all open Waist, Neck, Hand & Foot edges on this garment"
                      onClick={() =>
                        sim.updatePattern2DDocument(prev => autoApplyContactEdgeFinishes(prev), {
                          immediateSync: true
                        })
                      }
                      className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
                    >
                      Auto-Bind All
                    </button>

                    <button
                      type="button"
                      data-testid="sim3d-band-stay-all"
                      title="Apply CLO3D Stay Tape to all structural seams (shoulders, waist, zipper)"
                      onClick={() =>
                        sim.updatePattern2DDocument(prev => autoApplyStayTapeToStructuralSeams(prev), {
                          immediateSync: true
                        })
                      }
                      className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${tileIdleCls}`}
                    >
                      Stay-Tape Seams
                    </button>
                  </div>
                </div>

                {hasZoneEdges ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>Cinch Ratio</span>
                        <span className="tabular-nums font-semibold">
                          {activeBand.finish.elasticRatioPct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-band-elastic-ratio"
                        min={55}
                        max={100}
                        step={1}
                        value={activeBand.finish.elasticRatioPct}
                        onChange={e =>
                          patchBand({
                            elasticEnabled: true,
                            elasticRatioPct: Number(e.target.value)
                          })
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>Band Stiff</span>
                        <span className="tabular-nums font-semibold">
                          {activeBand.finish.elasticStrength}%
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-band-elastic-strength"
                        min={0}
                        max={100}
                        step={2}
                        value={activeBand.finish.elasticStrength}
                        onChange={e =>
                          patchBand({
                            elasticEnabled: true,
                            elasticStrength: Number(e.target.value)
                          })
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>Fold Crease</span>
                        <span className="tabular-nums font-semibold">
                          {activeBand.finish.foldStrength}%
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-band-fold-strength"
                        min={0}
                        max={100}
                        step={2}
                        value={activeBand.finish.foldStrength}
                        onChange={e =>
                          patchBand({
                            foldEnabled: true,
                            foldStrength: Number(e.target.value)
                          })
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>Band Width</span>
                        <span className="tabular-nums font-semibold">
                          {activeBand.finish.foldWidthMm} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-band-fold-width"
                        min={5}
                        max={40}
                        step={1}
                        value={activeBand.finish.foldWidthMm}
                        onChange={e =>
                          patchBand({
                            foldEnabled: true,
                            foldWidthMm: Number(e.target.value)
                          })
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>

                    <label className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className={mutedCls}>Skin Grip</span>
                        <span className="tabular-nums font-semibold">
                          {activeBand.finish.contactGrip}%
                        </span>
                      </div>
                      <input
                        type="range"
                        data-testid="sim3d-band-contact-grip"
                        min={0}
                        max={100}
                        step={2}
                        value={activeBand.finish.contactGrip}
                        onChange={e =>
                          patchBand({
                            contactGrip: Number(e.target.value)
                          })
                        }
                        className="w-full h-1 accent-[#C2593F] cursor-pointer"
                      />
                    </label>
                  </div>
                ) : (
                  <div className={`text-[10px] font-mono ${mutedCls}`}>
                    No {activeBandSpec.label.toLowerCase()} edges on this garment block — switch to a garment with{' '}
                    {activeBandZone === 'hands'
                      ? 'sleeves (T-Shirt, Sweatshirt, Suit)'
                      : activeBandZone === 'feet'
                        ? 'legs (Pants, Sweats)'
                        : activeBandZone === 'neck'
                          ? 'a bodice neckline (Dress, T-Shirt, Tunic)'
                          : 'a waistband (Skirt, Pants, Dress)'}{' '}
                    or select any custom edge in 2D Edge Fold (K).
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
              {/* 4 Visual 3D Hardware Trims */}
              <div className="flex items-center gap-1.5">
                {TRIM_CARDS.map(trim => {
                  const active = sim.activeTrimKind === trim.id && sim.studioTool === 'trim';
                  return (
                    <button
                      key={trim.id}
                      type="button"
                      data-testid={`sim3d-trim-${trim.id}`}
                      onClick={() => {
                        sim.setActiveTrimKind(trim.id);
                        sim.setStudioTool('trim');
                      }}
                      className={`w-16 py-1.5 rounded-xs border flex flex-col items-center gap-0.5 cursor-pointer ${
                        active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                      }`}
                    >
                      <span className="text-base leading-none">{trim.glyph}</span>
                      <span className="text-[9.5px] font-medium leading-none">{trim.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Sculpt Tool Dials (Elastic Gather Ratio + Steam Shrink) */}
              <div className="grid grid-cols-2 gap-4 flex-1 min-w-[220px]">
                <label className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className={mutedCls}>Elastic Ratio</span>
                    <span className="tabular-nums">{Math.round(sim.elasticRatio * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.48}
                    max={0.92}
                    step={0.04}
                    value={sim.elasticRatio}
                    onChange={e => {
                      sim.setElasticRatio(Number(e.target.value));
                      sim.setStudioTool('elastic');
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className={mutedCls}>Steam Shrink/Ease</span>
                    <span className="tabular-nums">
                      {sim.steamShrinkPct > 0 ? `+${sim.steamShrinkPct}%` : `${sim.steamShrinkPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={5}
                    step={0.5}
                    value={sim.steamShrinkPct}
                    onChange={e => {
                      sim.setSteamShrinkPct(Number(e.target.value));
                      sim.setStudioTool('steam');
                    }}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>
              </div>

              {/* Active Counters, Auto-Place Rows & Clear Actions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="sim3d-trim-row-placket"
                  onClick={() => sim.placeAutoTrimRow('button-placket')}
                  className="h-7 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>+ Placket (6)</span>
                </button>
                <button
                  type="button"
                  data-testid="sim3d-trim-row-waist"
                  onClick={() => sim.placeAutoTrimRow('waist-studs')}
                  className="h-7 px-2 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>+ Waist Studs (12)</span>
                </button>
                <button
                  type="button"
                  disabled={sim.trims.length === 0}
                  onClick={sim.clearTrims}
                  className={`h-7 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Trims ({sim.trims.length})</span>
                </button>
                <button
                  type="button"
                  disabled={sim.tapeMeasures.length === 0}
                  onClick={sim.clearTapeMeasures}
                  className={`h-7 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Tapes ({sim.tapeMeasures.length})</span>
                </button>
                <button
                  type="button"
                  disabled={sim.pins.length === 0}
                  onClick={sim.clearPins}
                  className={`h-7 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Pins ({sim.pins.length})</span>
                </button>
                <button
                  type="button"
                  disabled={sim.tacks.length === 0}
                  onClick={sim.clearTacks}
                  className={`h-7 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Tacks ({sim.tacks.length})</span>
                </button>
              </div>
            </div>
                </div>
              }
            />
            );
          })()}

          {/* 4. CLO3D 4 DIAGNOSTIC FIT MAPS + SELF-COLLISION */}
          {activeTab === 'fit' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                {(
                  [
                    ['stress', 'Stress', `${sim.metrics.maxStressKpa.toFixed(0)} kPa`],
                    ['strain', 'Strain', `${(100 + sim.metrics.maxStrainPct).toFixed(1)}%`],
                    ['pressure', 'Pressure', `${sim.metrics.avgPressureKpa.toFixed(2)} kPa`],
                    ['ease', 'Fit Ease', `${sim.metrics.minEaseCm.toFixed(1)} cm`]
                  ] as ReadonlyArray<readonly [SimulationVisualizationMode, string, string]>
                ).map(([modeId, label, metric]) => {
                  const active = sim.visualizationMode === modeId;
                  return (
                    <button
                      key={modeId}
                      type="button"
                      data-testid={`sim3d-fitcard-${modeId}`}
                      onClick={() => sim.setVisualizationMode(modeId)}
                      className={`w-36 px-2.5 py-2 rounded-xs border text-left cursor-pointer transition-all ${
                        active ? 'border-[#C2593F] ring-1 ring-[#C2593F]' : tileIdleCls
                      }`}
                    >
                      <div
                        className="h-2.5 w-full rounded-xs mb-1.5"
                        style={{
                          background:
                            modeId === 'ease'
                              ? 'linear-gradient(to right, #DC2626, #FACC15, #10B981, #06B6D4)'
                              : 'linear-gradient(to right, #1D4ED8, #06B6D4, #10B981, #FACC15, #DC2626)'
                        }}
                      />
                      <div className="flex items-baseline justify-between gap-1.5 whitespace-nowrap">
                        <span className="text-[11px] font-semibold">{label}</span>
                        <span className="text-[10px] font-mono tabular-nums opacity-85">{metric}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="sim3d-self-collision-toggle"
                aria-pressed={sim.construction.selfCollision}
                onClick={() => sim.updateConstruction({ selfCollision: !sim.construction.selfCollision })}
                className={`h-8 px-3 rounded-xs border text-[11px] font-mono cursor-pointer whitespace-nowrap ${
                  sim.construction.selfCollision
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : tileIdleCls
                }`}
              >
                Self-Collision: {sim.construction.selfCollision ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          {/* 5. REAL RIGGED HUMAN AVATARS, DETAILED BODY-PART MEASUREMENTS & AVATAR PHYSICS */}
          {activeTab === 'avatar' && (
            <div className="flex flex-col gap-2">
              {/* Sub-Tab Selector Bar: Avatars & Motion | Body Measurements | Avatar Physics & Pose */}
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-neutral-200/30">
                <div className="flex items-center gap-1" role="tablist" aria-label="Avatar configuration tabs">
                  {(
                    [
                      ['avatars', 'Avatars & Motion'],
                      ['measurements', 'Body Measurements (19 Parts)'],
                      ['physics', 'Avatar Physics & Pose']
                    ] as const
                  ).map(([subId, label]) => {
                    const active = avatarSubTab === subId;
                    return (
                      <button
                        key={subId}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-testid={`sim3d-avatar-subtab-${subId}`}
                        onClick={() => setAvatarSubTab(subId)}
                        className={`h-6.5 px-2.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#C2593F] text-white border-[#C2593F]'
                            : tileIdleCls
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 text-[9.5px] font-mono tabular-nums">
                  <span className={mutedCls}>
                    H {Math.round(sim.effectiveMeasurements.height ?? 168)} · B{' '}
                    {Math.round(sim.effectiveMeasurements.bust ?? 90)} · W{' '}
                    {Math.round(sim.effectiveMeasurements.waist)} · Hip{' '}
                    {Math.round(sim.effectiveMeasurements.lowHip)} cm
                  </span>
                </div>
              </div>

              {avatarSubTab === 'avatars' && (
                <div className="flex flex-col gap-2.5">
                  {/* Row 1: 6 Visual Avatar Cards + Custom .GLB Upload + X-Ray Rig + Playback & Timeline */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1.5">
                      {RIGGED_AVATAR_PRESETS.map(preset => {
                        const active = sim.riggedAvatarPreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            data-testid={`sim3d-avatar-${preset.id}`}
                            onClick={() => sim.setRiggedAvatarPreset(preset.id)}
                            title={`${preset.label} · ${preset.tag}`}
                            className={`relative w-15 py-1.5 px-1 rounded-xs border flex flex-col items-center gap-0.5 cursor-pointer transition-colors ${
                              active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                            }`}
                          >
                            <span
                              className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: active ? '#FFFFFF' : preset.accentHex }}
                            />
                            <svg
                              viewBox="0 0 32 32"
                              className="w-5 h-5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d={AVATAR_ARCHETYPE_SVG[preset.archetype]} />
                            </svg>
                            <span className="text-[9.5px] font-semibold leading-none">{preset.label}</span>
                            <span className="text-[8px] font-mono opacity-75 leading-none">{preset.tag}</span>
                          </button>
                        );
                      })}

                      {/* Custom Rigged .GLB Avatar Upload */}
                      <input
                        ref={avatarFileInputRef}
                        type="file"
                        accept=".glb,.gltf"
                        className="hidden"
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) {
                            sim.uploadCustomAvatarFile(file);
                            e.target.value = '';
                          }
                        }}
                      />
                      <button
                        type="button"
                        data-testid="sim3d-avatar-upload-glb"
                        onClick={() => avatarFileInputRef.current?.click()}
                        title="Upload custom rigged .GLB avatar (Mixamo / ReadyPlayerMe / VRM)"
                        className={`w-14 py-1.5 px-1 rounded-xs border border-dashed flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                          sim.riggedAvatarPreset === 'custom-glb'
                            ? 'bg-[#C2593F] text-white border-[#C2593F]'
                            : tileIdleCls
                        }`}
                      >
                        <Upload className="w-4 h-4" />
                        <span className="text-[9px] font-mono leading-none">+.GLB</span>
                      </button>
                    </div>

                    {/* Right Studio Body Finish Dots, X-Ray Skeleton, Playback, Speed & Timeline Scrubber */}
                    {sim.riggedAvatarPreset !== 'dress-form' && (
                      <div className="flex items-center gap-2 flex-1 min-w-[300px] justify-end">
                        <div
                          className="flex items-center gap-1 pr-1.5 border-r border-neutral-300/30"
                          title="Sculpted Studio Avatar Finish"
                        >
                          {AVATAR_STUDIO_FINISHES.map(fin => {
                            const active = sim.avatarStudioFinish === fin.id;
                            return (
                              <button
                                key={fin.id}
                                type="button"
                                data-testid={`sim3d-avatar-finish-${fin.id}`}
                                title={fin.label}
                                onClick={() => sim.setAvatarStudioFinish(fin.id)}
                                className={`w-4.5 h-4.5 rounded-full border cursor-pointer transition-transform ${
                                  active ? 'ring-2 ring-[#C2593F] ring-offset-1 scale-105' : 'border-black/25'
                                }`}
                                style={{ backgroundColor: fin.bodyHex }}
                              />
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          data-testid="sim3d-toggle-skeleton"
                          aria-pressed={sim.showSkeleton}
                          onClick={sim.toggleShowSkeleton}
                          title="Toggle X-Ray Skeleton Rig Overlay"
                          className={`h-8 px-2.5 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                            sim.showSkeleton
                              ? 'bg-sky-600 text-white border-sky-600'
                              : tileIdleCls
                          }`}
                        >
                          <Bone className="w-3.5 h-3.5" />
                          <span>Rig</span>
                          {sim.riggedAvatarStatus.boneCount > 0 && (
                            <span className="opacity-80">{sim.riggedAvatarStatus.boneCount}</span>
                          )}
                        </button>

                        <button
                          type="button"
                          data-testid="sim3d-avatar-play-toggle"
                          aria-pressed={sim.avatarMotionPlaying}
                          onClick={sim.toggleAvatarMotionPlaying}
                          title={sim.avatarMotionPlaying ? 'Pause avatar motion' : 'Play avatar motion'}
                          className={`h-8 w-8 rounded-xs border flex items-center justify-center cursor-pointer shrink-0 ${
                            sim.avatarMotionPlaying
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : tileIdleCls
                          }`}
                        >
                          {sim.avatarMotionPlaying ? (
                            <Pause className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <div className="flex items-center gap-0.5">
                          {([0.5, 1.0, 1.5] as const).map(spd => (
                            <button
                              key={spd}
                              type="button"
                              data-testid={`sim3d-avatar-speed-${spd}`}
                              onClick={() => sim.setAvatarMotionSpeed(spd)}
                              className={`h-8 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                                Math.abs(sim.avatarMotionSpeed - spd) < 0.05
                                  ? 'bg-neutral-900 text-white border-neutral-900'
                                  : tileIdleCls
                              }`}
                            >
                              {spd}×
                            </button>
                          ))}
                        </div>

                        <label className="flex flex-col gap-0.5 flex-1 max-w-[140px]">
                          <div className="flex justify-between text-[9px] font-mono">
                            <span className={mutedCls}>
                              {sim.riggedAvatarStatus.loading ? 'Loading…' : 'Timeline'}
                            </span>
                            <span className="tabular-nums">
                              {Math.round(sim.avatarMotionNormTime * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            data-testid="sim3d-avatar-timeline"
                            min={0}
                            max={0.99}
                            step={0.01}
                            value={sim.avatarMotionNormTime}
                            onChange={e => sim.scrubAvatarMotion(Number(e.target.value))}
                            className="w-full h-1 accent-sky-500 cursor-pointer"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Row 2A: Curated Haute Couture Fashion Modeling & Fitting Motion Library */}
                  {sim.riggedAvatarPreset !== 'dress-form' ? (
                    <div className="flex flex-col gap-2 pt-1.5 border-t border-neutral-200/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1" role="tablist" aria-label="Fashion modeling motion categories">
                          {(
                            [
                              ['all', `All (${AVATAR_MOTION_CATALOG.length})`],
                              ['runway', 'Runway'],
                              ['editorial', 'Editorial'],
                              ['fit', 'Fitting']
                            ] as const
                          ).map(([catId, label]) => {
                            const active = motionCategory === catId;
                            return (
                              <button
                                key={catId}
                                type="button"
                                data-testid={`sim3d-motion-cat-${catId}`}
                                aria-pressed={active}
                                onClick={() => setMotionCategory(catId)}
                                className={`h-6 px-2 rounded-xs border text-[9.5px] font-mono cursor-pointer transition-colors ${
                                  active ? 'bg-neutral-900 text-white border-neutral-900' : tileIdleCls
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 max-h-[62px] overflow-y-auto pr-1">
                        {AVATAR_MOTION_CATALOG.filter(
                          m => motionCategory === 'all' || m.category === motionCategory
                        ).map(motion => {
                          const active = sim.avatarMotionPlaying && sim.avatarMotionClip === motion.id;
                          return (
                            <button
                              key={motion.id}
                              type="button"
                              data-testid={`sim3d-motion-${motion.id}`}
                              aria-pressed={active}
                              onClick={() => sim.setAvatarMotionClip(motion.id)}
                              className={`h-6.5 px-2 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                              }`}
                            >
                              {motion.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    /* Row 2B: Classic Parametric Tailor Dress Form Poses & Finishes */
                    <div className="flex flex-wrap items-center justify-between gap-4 pt-1.5 border-t border-neutral-200/20">
                      <div className="flex items-center gap-1.5">
                        {POSE_CARDS.map(pose => {
                          const active = sim.poseId === pose.id;
                          return (
                            <button
                              key={pose.id}
                              type="button"
                              data-testid={`sim3d-pose-${pose.id}`}
                              onClick={() => sim.setPoseId(pose.id)}
                              className={`w-13 py-1.5 rounded-xs border flex flex-col items-center gap-1 cursor-pointer ${
                                active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                              }`}
                            >
                              <svg
                                viewBox="0 0 32 32"
                                className="w-5 h-5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d={pose.svgPath} />
                              </svg>
                              <span className="text-[9px] font-medium leading-none">{pose.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['linen-form', 'Linen'],
                            ['studio-mannequin', 'Studio'],
                            ['xray-glass', 'X-Ray'],
                            ['wireframe', 'Cage']
                          ] as ReadonlyArray<readonly [AvatarDisplayStyle, string]>
                        ).map(([styleId, label]) => (
                          <button
                            key={styleId}
                            type="button"
                            onClick={() => sim.setAvatarStyle(styleId)}
                            className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                              sim.avatarStyle === styleId
                                ? 'bg-neutral-900 text-white border-neutral-900'
                                : tileIdleCls
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-Tab 2: Detailed 19-Part Body Measurements + Instant Size Presets */}
              {avatarSubTab === 'measurements' && (
                <div className="flex flex-col gap-2">
                  {/* Size Presets & Reset Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`text-[9.5px] font-mono uppercase mr-1 ${mutedCls}`}>
                        Size Preset:
                      </span>
                      {(
                        [
                          {
                            id: 'xs',
                            label: 'XS',
                            patch: { heightDeltaCm: -4, weightDelta: -0.45, bustDeltaCm: -8, waistDeltaCm: -8, hipDeltaCm: -8, shoulderDeltaCm: -3, bicepDeltaCm: -2, thighDeltaCm: -4 }
                          },
                          {
                            id: 's',
                            label: 'S',
                            patch: { heightDeltaCm: -2, weightDelta: -0.2, bustDeltaCm: -4, waistDeltaCm: -4, hipDeltaCm: -4, shoulderDeltaCm: -1.5, bicepDeltaCm: -1, thighDeltaCm: -2 }
                          },
                          {
                            id: 'm',
                            label: 'M (Std)',
                            patch: { heightDeltaCm: 0, weightDelta: 0, muscleDelta: 0, neckDeltaCm: 0, shoulderDeltaCm: 0, bustDeltaCm: 0, cupDelta: 0, underbustDeltaCm: 0, waistDeltaCm: 0, highHipDeltaCm: 0, hipDeltaCm: 0, torsoLengthDeltaCm: 0, armLengthDeltaCm: 0, bicepDeltaCm: 0, wristDeltaCm: 0, inseamDeltaCm: 0, thighDeltaCm: 0, calfDeltaCm: 0, ankleDeltaCm: 0 }
                          },
                          {
                            id: 'l',
                            label: 'L',
                            patch: { heightDeltaCm: 2, weightDelta: 0.35, bustDeltaCm: 6, waistDeltaCm: 6, hipDeltaCm: 6, shoulderDeltaCm: 2, bicepDeltaCm: 2, thighDeltaCm: 4 }
                          },
                          {
                            id: 'xl',
                            label: 'XL',
                            patch: { heightDeltaCm: 4, weightDelta: 0.7, bustDeltaCm: 12, waistDeltaCm: 12, hipDeltaCm: 12, shoulderDeltaCm: 4, bicepDeltaCm: 4, thighDeltaCm: 7 }
                          },
                          {
                            id: 'petite',
                            label: 'Petite',
                            patch: { heightDeltaCm: -12, torsoLengthDeltaCm: -3, armLengthDeltaCm: -4, inseamDeltaCm: -6, shoulderDeltaCm: -2 }
                          },
                          {
                            id: 'tall',
                            label: 'Runway Tall',
                            patch: { heightDeltaCm: 12, torsoLengthDeltaCm: 2, armLengthDeltaCm: 4, inseamDeltaCm: 8, weightDelta: -0.25 }
                          },
                          {
                            id: 'athletic',
                            label: 'Athletic',
                            patch: { muscleDelta: 0.85, shoulderDeltaCm: 4, bicepDeltaCm: 3.5, thighDeltaCm: 4, calfDeltaCm: 2.5, waistDeltaCm: -2 }
                          }
                        ] as const
                      ).map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`sim3d-size-preset-${preset.id}`}
                          onClick={() => sim.updateAvatarMorph({ ...DEFAULT_AVATAR_MORPH_OVERRIDE, ...preset.patch })}
                          className={`h-6 px-2 rounded-xs border text-[9.5px] font-mono cursor-pointer transition-colors ${tileIdleCls}`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="sim3d-redraft-pattern-to-body"
                        title="Re-grade 2D fashion pattern pieces to match the current avatar body measurements"
                        onClick={sim.redraftPatternToAvatarMeasurements}
                        className="h-6 px-2 rounded-xs border border-[#C2593F]/60 bg-[#C2593F]/10 text-[#C2593F] hover:bg-[#C2593F] hover:text-white text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <span>Re-draft Pattern</span>
                      </button>

                      <button
                        type="button"
                        data-testid="sim3d-reset-all-measurements"
                        onClick={sim.resetAvatarMorph}
                        className={`h-6 px-2 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Reset All</span>
                      </button>
                    </div>
                  </div>

                  {/* 5-Zone Granular Per-Body-Part Measurement Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 max-h-[168px] overflow-y-auto pr-1">
                    {/* Group 1: Frame & Build */}
                    <div className="space-y-1.5 p-1.5 rounded-xs border border-neutral-300/25">
                      <div className={`text-[9px] font-mono uppercase tracking-wider font-semibold ${mutedCls}`}>
                        Frame &amp; Build
                      </div>
                      {(
                        [
                          ['Height', 'heightDeltaCm', -18, 22, 1, 'cm', sim.avatarMorph.heightDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.height ?? 168)}cm`],
                          ['Weight', 'weightDelta', -1, 1, 0.05, '', sim.avatarMorph.weightDelta ?? 0, `${Math.round((sim.avatarMorph.weightDelta ?? 0) * 100)}%`],
                          ['Muscle', 'muscleDelta', -1, 1, 0.05, '', sim.avatarMorph.muscleDelta ?? 0, `${Math.round((sim.avatarMorph.muscleDelta ?? 0) * 100)}%`],
                          ['Torso Len', 'torsoLengthDeltaCm', -6, 8, 0.5, 'cm', sim.avatarMorph.torsoLengthDeltaCm ?? 0, `${(sim.avatarMorph.torsoLengthDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.torsoLengthDeltaCm ?? 0}`]
                        ] as const
                      ).map(([label, key, min, max, step, _unit, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-morph-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>

                    {/* Group 2: Neck, Shoulders & Bust */}
                    <div className="space-y-1.5 p-1.5 rounded-xs border border-neutral-300/25">
                      <div className={`text-[9px] font-mono uppercase tracking-wider font-semibold ${mutedCls}`}>
                        Upper Body
                      </div>
                      {(
                        [
                          ['Neck', 'neckDeltaCm', -5, 7, 0.5, sim.avatarMorph.neckDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.neckCircumference ?? 36)}cm`],
                          ['Shoulders', 'shoulderDeltaCm', -6, 9, 0.5, sim.avatarMorph.shoulderDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.acrossBack ?? 37)}cm`],
                          ['Bust', 'bustDeltaCm', -12, 18, 1, sim.avatarMorph.bustDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.bust ?? 90)}cm`],
                          ['Cup Size', 'cupDelta', -1, 1, 0.1, sim.avatarMorph.cupDelta ?? 0, `${(sim.avatarMorph.cupDelta ?? 0) >= 0 ? '+' : ''}${(sim.avatarMorph.cupDelta ?? 0).toFixed(1)}`]
                        ] as const
                      ).map(([label, key, min, max, step, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-morph-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>

                    {/* Group 3: Mid & Lower Torso */}
                    <div className="space-y-1.5 p-1.5 rounded-xs border border-neutral-300/25">
                      <div className={`text-[9px] font-mono uppercase tracking-wider font-semibold ${mutedCls}`}>
                        Waist &amp; Hips
                      </div>
                      {(
                        [
                          ['Underbust', 'underbustDeltaCm', -10, 14, 1, sim.avatarMorph.underbustDeltaCm ?? 0, `${(sim.avatarMorph.underbustDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.underbustDeltaCm ?? 0}cm`],
                          ['Waist', 'waistDeltaCm', -12, 20, 1, sim.avatarMorph.waistDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.waist)}cm`],
                          ['High Hip', 'highHipDeltaCm', -10, 16, 1, sim.avatarMorph.highHipDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.highHip)}cm`],
                          ['Low Hip', 'hipDeltaCm', -12, 20, 1, sim.avatarMorph.hipDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.lowHip)}cm`]
                        ] as const
                      ).map(([label, key, min, max, step, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-morph-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>

                    {/* Group 4: Arms */}
                    <div className="space-y-1.5 p-1.5 rounded-xs border border-neutral-300/25">
                      <div className={`text-[9px] font-mono uppercase tracking-wider font-semibold ${mutedCls}`}>
                        Arms &amp; Hands
                      </div>
                      {(
                        [
                          ['Arm Len', 'armLengthDeltaCm', -8, 10, 0.5, sim.avatarMorph.armLengthDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.sleeveLength ?? 59)}cm`],
                          ['Bicep', 'bicepDeltaCm', -5, 9, 0.5, sim.avatarMorph.bicepDeltaCm ?? 0, `${Math.round(sim.effectiveMeasurements.bicepsCircumference ?? 29)}cm`],
                          ['Wrist', 'wristDeltaCm', -3, 4, 0.5, sim.avatarMorph.wristDeltaCm ?? 0, `${(sim.effectiveMeasurements.wristCircumference ?? 16.5).toFixed(1)}cm`]
                        ] as const
                      ).map(([label, key, min, max, step, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-morph-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>

                    {/* Group 5: Legs */}
                    <div className="space-y-1.5 p-1.5 rounded-xs border border-neutral-300/25">
                      <div className={`text-[9px] font-mono uppercase tracking-wider font-semibold ${mutedCls}`}>
                        Legs &amp; Feet
                      </div>
                      {(
                        [
                          ['Inseam', 'inseamDeltaCm', -10, 12, 1, sim.avatarMorph.inseamDeltaCm ?? 0, `${(sim.avatarMorph.inseamDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.inseamDeltaCm ?? 0}cm`],
                          ['Thigh', 'thighDeltaCm', -8, 14, 1, sim.avatarMorph.thighDeltaCm ?? 0, `${(sim.avatarMorph.thighDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.thighDeltaCm ?? 0}cm`],
                          ['Calf', 'calfDeltaCm', -6, 9, 0.5, sim.avatarMorph.calfDeltaCm ?? 0, `${(sim.avatarMorph.calfDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.calfDeltaCm ?? 0}cm`],
                          ['Ankle', 'ankleDeltaCm', -4, 5, 0.5, sim.avatarMorph.ankleDeltaCm ?? 0, `${(sim.avatarMorph.ankleDeltaCm ?? 0) >= 0 ? '+' : ''}${sim.avatarMorph.ankleDeltaCm ?? 0}cm`]
                        ] as const
                      ).map(([label, key, min, max, step, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-morph-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Sub-Tab 3: Avatar Surface Physics, Soft-Tissue Cushion & Full 7-Joint Pose Rig */}
              {avatarSubTab === 'physics' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Left: Avatar Surface & Tissue Physics */}
                  <div className="p-2 rounded-xs border border-neutral-300/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`text-[9.5px] font-mono uppercase tracking-wide font-semibold ${mutedCls}`}>
                        Avatar Surface &amp; Skin Physics
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="sim3d-avatar-test-bounce"
                          title="Pulse bust, hips, lower hips, legs, and arms soft-tissue bounce physics"
                          onClick={sim.triggerAvatarBounceTest}
                          className="h-5 px-2 rounded-xs border border-[#C2593F]/60 bg-[#C2593F]/10 text-[#C2593F] hover:bg-[#C2593F] hover:text-white text-[9px] font-mono cursor-pointer transition-colors"
                        >
                          Test Bounce
                        </button>
                        <button
                          type="button"
                          data-testid="sim3d-reset-avatar-physics"
                          onClick={() => {
                            sim.updatePhysicsEnv({
                              avatarSkinFrictionScale: 1.0,
                              avatarSoftTissueMm: 0,
                              avatarBodyDampingScale: 1.0,
                              avatarSoftTissueBounce: 0.85
                            });
                          }}
                          className={`h-5 px-1.5 rounded-xs border text-[9px] font-mono cursor-pointer ${tileIdleCls}`}
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Skin Friction Mult</span>
                          <span className="tabular-nums font-semibold">
                            {(sim.physicsEnv.avatarSkinFrictionScale ?? 1.0).toFixed(2)}×
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-skin-friction"
                          min={0.0}
                          max={3.5}
                          step={0.05}
                          value={sim.physicsEnv.avatarSkinFrictionScale ?? 1.0}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarSkinFrictionScale: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Soft-Tissue Cushion</span>
                          <span className="tabular-nums font-semibold">
                            {(sim.physicsEnv.avatarSoftTissueMm ?? 0).toFixed(1)} mm
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-soft-tissue"
                          min={0}
                          max={30}
                          step={0.5}
                          value={sim.physicsEnv.avatarSoftTissueMm ?? 0}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarSoftTissueMm: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Body Contact Damping</span>
                          <span className="tabular-nums font-semibold">
                            {(sim.physicsEnv.avatarBodyDampingScale ?? 1.0).toFixed(2)}×
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-body-damping"
                          min={0.1}
                          max={3.0}
                          step={0.05}
                          value={sim.physicsEnv.avatarBodyDampingScale ?? 1.0}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarBodyDampingScale: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5 col-span-2">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Soft-Body Jello Bounce</span>
                          <span className="tabular-nums font-semibold">
                            {Math.round((sim.physicsEnv.avatarSoftTissueBounce ?? 1.15) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-soft-tissue-bounce"
                          min={0}
                          max={3.0}
                          step={0.05}
                          value={sim.physicsEnv.avatarSoftTissueBounce ?? 1.15}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarSoftTissueBounce: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Max-Relax Volume</span>
                          <span className="tabular-nums font-semibold">
                            {Math.round((sim.physicsEnv.avatarMaxRelaxScale ?? 1.0) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-max-relax"
                          min={0}
                          max={2.0}
                          step={0.05}
                          value={sim.physicsEnv.avatarMaxRelaxScale ?? 1.0}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarMaxRelaxScale: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>

                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span>Garment Squeeze</span>
                          <span className="tabular-nums font-semibold">
                            {Math.round((sim.physicsEnv.avatarGarmentSqueezeScale ?? 1.15) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          data-testid="sim3d-avatar-garment-squeeze"
                          min={0}
                          max={2.0}
                          step={0.05}
                          value={sim.physicsEnv.avatarGarmentSqueezeScale ?? 1.15}
                          onChange={e =>
                            sim.updatePhysicsEnv({ avatarGarmentSqueezeScale: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Right: Full 7-Joint Articulated Skeleton Pose Rig */}
                  <div className="p-2 rounded-xs border border-neutral-300/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`text-[9.5px] font-mono uppercase tracking-wide font-semibold ${mutedCls}`}>
                        Articulated Skeleton Joint Rig
                      </span>
                      <button
                        type="button"
                        data-testid="sim3d-reset-joints"
                        title="Reset live bone joint rig"
                        onClick={sim.resetAvatarJoints}
                        className={`h-5 px-1.5 rounded-xs border text-[9px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        <span>Reset Pose</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          ['Head Yaw', 'headYawDeg', -45, 45, sim.avatarJoints.headYawDeg],
                          ['Spine Arch', 'spineArchDeg', -25, 25, sim.avatarJoints.spineArchDeg],
                          ['Torso Lean', 'torsoLeanDeg', -20, 20, sim.avatarJoints.torsoLeanDeg ?? 0],
                          ['Arm Spread', 'armSpreadDeg', -35, 45, sim.avatarJoints.armSpreadDeg],
                          ['Shoulders', 'shoulderLiftDeg', -18, 22, sim.avatarJoints.shoulderLiftDeg ?? 0],
                          ['Hip Sway', 'hipSwayDeg', -25, 25, sim.avatarJoints.hipSwayDeg],
                          ['Leg Stance', 'legStanceDeg', -12, 24, sim.avatarJoints.legStanceDeg ?? 0]
                        ] as const
                      ).map(([label, key, min, max, val]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9px] font-mono">
                            <span className="truncate">{label}</span>
                            <span className="tabular-nums font-semibold">
                              {val > 0 ? `+${val}°` : `${val}°`}
                            </span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-joint-${key}`}
                            min={min}
                            max={max}
                            step={1}
                            value={val}
                            onChange={e => sim.updateAvatarJoints({ [key]: Number(e.target.value) })}
                            className="w-full h-1 accent-[#C2593F] cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. STUDIO ENVIRONMENTS, LIGHTING RIG, CAMERA LENS, WIND AERODYNAMICS & EXPORTERS */}
          {activeTab === 'stage' && (
            <div className="flex flex-col gap-2">
              {/* Subtab Header: Environments & Lighting | Wind & Atmosphere + Turntable & Exporters */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-neutral-200/20">
                <div className="flex items-center gap-1" role="tablist" aria-label="Stage sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageSubTab === 'env'}
                    data-testid="sim3d-stage-subtab-env"
                    onClick={() => setStageSubTab('env')}
                    className={`h-6 px-2.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      stageSubTab === 'env'
                        ? 'bg-[#C2593F] text-white border-[#C2593F]'
                        : tileIdleCls
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Environments &amp; Lighting (8)</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageSubTab === 'wind'}
                    data-testid="sim3d-stage-subtab-wind"
                    onClick={() => setStageSubTab('wind')}
                    className={`h-6 px-2.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      stageSubTab === 'wind'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : tileIdleCls
                    }`}
                  >
                    <Wind className="w-3 h-3" />
                    <span>
                      Wind &amp; Aerodynamics
                      {sim.wind.enabled ? ` (${sim.wind.speedMps.toFixed(1)} m/s)` : ''}
                    </span>
                  </button>
                </div>

                {/* Turntable & Real Exporters */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="sim3d-turntable-btn"
                    aria-pressed={sim.turntableEnabled}
                    onClick={sim.toggleTurntable}
                    className={`h-6.5 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                      sim.turntableEnabled ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                    }`}
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>360°</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-export-png"
                    onClick={handleExportPNG}
                    className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <Camera className="w-3 h-3" />
                    <span>.PNG</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-export-glb"
                    onClick={() => void handleExportGLB()}
                    className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <Download className="w-3 h-3" />
                    <span>.GLB</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-export-obj"
                    onClick={handleExportOBJ}
                    className={`h-6.5 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                  >
                    <Download className="w-3 h-3" />
                    <span>.OBJ</span>
                  </button>
                </div>
              </div>

              {/* SUBTAB A: 8 3D ENVIRONMENTS + LIGHTING RIG + FLOOR FINISH + VIRTUAL LENS */}
              {stageSubTab === 'env' && (
                <div className="flex flex-col gap-2">
                  {/* Row 1: All 8 3D Stage Environments + Floor Finish & Camera Lens */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {LIGHTING_SPHERES.map(light => {
                        const active = sim.lightingPreset === light.id;
                        return (
                          <button
                            key={light.id}
                            type="button"
                            data-testid={`sim3d-light-${light.id}`}
                            aria-pressed={active}
                            onClick={() => sim.setLightingPreset(light.id)}
                            className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-xs border cursor-pointer transition-colors ${
                              active ? 'border-[#C2593F] ring-1 ring-[#C2593F]' : tileIdleCls
                            }`}
                          >
                            <span
                              className="w-5.5 h-5.5 rounded-full block shadow-inner border border-black/20"
                              style={{ background: light.sphereGrad }}
                            />
                            <span className="text-[9px] font-medium leading-none">{light.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Floor Finish */}
                      <div className="flex items-center gap-0.5">
                        <span className={`text-[9px] font-mono uppercase mr-0.5 ${mutedCls}`}>
                          Floor
                        </span>
                        {FLOOR_FINISHES.map(fl => {
                          const active = sim.stageEnvironment.floorFinish === fl.id;
                          return (
                            <button
                              key={fl.id}
                              type="button"
                              data-testid={`sim3d-floor-${fl.id}`}
                              aria-pressed={active}
                              onClick={() => sim.updateStageEnvironment({ floorFinish: fl.id })}
                              className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                                active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                              }`}
                            >
                              {fl.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Cinema Camera Lens Focal Length */}
                      <div className="flex items-center gap-0.5">
                        <span className={`text-[9px] font-mono uppercase mr-0.5 ${mutedCls}`}>
                          Lens
                        </span>
                        {CAMERA_LENSES.map(mm => {
                          const active = sim.stageEnvironment.cameraLensMm === mm;
                          return (
                            <button
                              key={mm}
                              type="button"
                              data-testid={`sim3d-lens-${mm}`}
                              aria-pressed={active}
                              onClick={() => sim.updateStageEnvironment({ cameraLensMm: mm })}
                              className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                                active ? 'bg-[#C2593F] text-white border-[#C2593F]' : tileIdleCls
                              }`}
                            >
                              {mm}mm
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        data-testid="sim3d-stage-env-reset"
                        title="Reset stage lighting & camera lens"
                        onClick={sim.resetStageEnvironment}
                        className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono inline-flex items-center gap-1 cursor-pointer ${tileIdleCls}`}
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Fine Studio Lighting & Atmosphere Sliders */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-1 border-t border-neutral-200/20">
                    {(
                      [
                        ['Exposure', 'exposureScale', 0.5, 1.8, 0.05, sim.stageEnvironment.exposureScale, `${Math.round(sim.stageEnvironment.exposureScale * 100)}%`],
                        ['Key Power', 'keyIntensityScale', 0.2, 2.2, 0.05, sim.stageEnvironment.keyIntensityScale, `${Math.round(sim.stageEnvironment.keyIntensityScale * 100)}%`],
                        ['Key Angle', 'keyAzimuthDeg', 0, 360, 5, sim.stageEnvironment.keyAzimuthDeg, `${Math.round(sim.stageEnvironment.keyAzimuthDeg)}°`],
                        ['Color Temp', 'keyTempKelvin', 2800, 8500, 100, sim.stageEnvironment.keyTempKelvin, `${sim.stageEnvironment.keyTempKelvin}K`],
                        ['Fill Light', 'ambientFillScale', 0.2, 2.0, 0.05, sim.stageEnvironment.ambientFillScale, `${Math.round(sim.stageEnvironment.ambientFillScale * 100)}%`],
                        ['Fog Haze', 'fogDensity', 0, 1.0, 0.05, sim.stageEnvironment.fogDensity, `${Math.round(sim.stageEnvironment.fogDensity * 100)}%`],
                        ['360° Speed', 'turntableSpeed', -4, 4, 0.2, sim.stageEnvironment.turntableSpeed, `${sim.stageEnvironment.turntableSpeed.toFixed(1)}×`]
                      ] as const
                    ).map(([label, key, min, max, step, val, display]) => (
                      <label key={key} className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[9.5px] font-mono">
                          <span className={mutedCls}>{label}</span>
                          <span className="tabular-nums font-semibold">{display}</span>
                        </div>
                        <input
                          type="range"
                          data-testid={`sim3d-env-${key}`}
                          min={min}
                          max={max}
                          step={step}
                          value={val}
                          onChange={e =>
                            sim.updateStageEnvironment({ [key]: Number(e.target.value) })
                          }
                          className="w-full h-1 accent-[#C2593F] cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* SUBTAB B: FULL AERODYNAMIC WIND STUDIO (Compass, 7 Presets, 5 Flow Modes, 6 Controls) */}
              {stageSubTab === 'wind' && (
                <div className="flex flex-col gap-2">
                  {/* Row 1: 7 1-Click Wind Presets + 5 Flow Modes + Master ON/OFF & 3D Gizmo */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`text-[9px] font-mono uppercase mr-0.5 ${mutedCls}`}>
                        Presets:
                      </span>
                      {WIND_PRESETS.map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`sim3d-wind-preset-${preset.id}`}
                          onClick={() => {
                            sim.updateWind(preset.patch);
                            if (preset.patch.enabled && !sim.isRunning) sim.setIsRunning(true);
                          }}
                          className={`h-6 px-2 rounded-xs border text-[9.5px] font-medium cursor-pointer transition-colors ${tileIdleCls}`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`text-[9px] font-mono uppercase mr-0.5 ${mutedCls}`}>
                        Flow:
                      </span>
                      {WIND_MODES.map(m => {
                        const active = (sim.wind.mode ?? 'steady') === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            data-testid={`sim3d-wind-mode-${m.id}`}
                            aria-pressed={active}
                            onClick={() => {
                              sim.updateWind({ mode: m.id, enabled: true, speedMps: Math.max(4, sim.wind.speedMps) });
                              if (!sim.isRunning) sim.setIsRunning(true);
                            }}
                            className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                              active ? 'bg-emerald-600 text-white border-emerald-500' : tileIdleCls
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        data-testid="sim3d-wind-gizmo-toggle"
                        aria-pressed={sim.wind.showGizmo !== false}
                        onClick={() =>
                          sim.updateWind({ showGizmo: sim.wind.showGizmo === false })
                        }
                        className={`h-6 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                          sim.wind.showGizmo !== false
                            ? 'bg-sky-600 text-white border-sky-500'
                            : tileIdleCls
                        }`}
                      >
                        3D Arrows
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Interactive 2D Wind Compass + 6 Aerodynamic Physics Sliders */}
                  <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-neutral-200/20">
                    <div className="flex items-center gap-2 shrink-0">
                      <svg
                        viewBox="0 0 72 72"
                        data-testid="sim3d-wind-compass"
                        onPointerDown={handleWindCompassPointer}
                        onPointerMove={handleWindCompassPointer}
                        className="w-13 h-13 cursor-crosshair shrink-0 select-none"
                      >
                        <circle
                          cx="36"
                          cy="36"
                          r="31"
                          fill={isDarkStage ? '#111216' : '#F5F4F0'}
                          stroke={sim.wind.enabled ? '#10B981' : '#9CA3AF'}
                          strokeWidth="1.5"
                        />
                        <circle
                          cx="36"
                          cy="36"
                          r="16"
                          fill="none"
                          stroke="#9CA3AF"
                          strokeOpacity="0.35"
                          strokeDasharray="2 2"
                        />
                        <line
                          x1="36"
                          y1="36"
                          x2={windDotX}
                          y2={windDotY}
                          stroke={sim.wind.enabled ? '#10B981' : '#C2593F'}
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                        <circle
                          cx={windDotX}
                          cy={windDotY}
                          r="4.5"
                          fill={sim.wind.enabled ? '#10B981' : '#C2593F'}
                        />
                      </svg>
                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          data-testid="sim3d-wind-toggle-btn"
                          onClick={() => {
                            const nextOn = !sim.wind.enabled;
                            sim.updateWind({
                              enabled: nextOn,
                              speedMps: nextOn && sim.wind.speedMps < 1 ? 6 : sim.wind.speedMps,
                              azimuthDeg:
                                nextOn && sim.wind.speedMps < 1 && sim.wind.azimuthDeg === 0
                                  ? 35
                                  : sim.wind.azimuthDeg,
                              turbulence:
                                nextOn && sim.wind.turbulence < 0.05 ? 0.25 : sim.wind.turbulence,
                              gustStrength:
                                nextOn && (sim.wind.gustStrength ?? 0) < 0.05
                                  ? 0.35
                                  : sim.wind.gustStrength,
                              showGizmo: nextOn
                            });
                            if (nextOn && !sim.isRunning) sim.setIsRunning(true);
                          }}
                          className={`h-6 px-2.5 rounded-xs text-[10px] font-mono font-semibold cursor-pointer ${
                            sim.wind.enabled
                              ? 'bg-emerald-600 text-white'
                              : 'bg-neutral-200 text-neutral-800'
                          }`}
                        >
                          Wind {sim.wind.enabled ? 'ON' : 'OFF'}
                        </button>
                        <span className={`text-[9.5px] font-mono tabular-nums ${mutedCls}`}>
                          {sim.wind.speedMps.toFixed(1)} m/s · {sim.wind.azimuthDeg}°
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 flex-1 min-w-[260px]">
                      {(
                        [
                          ['Speed', 'speedMps', 0, 35, 0.5, sim.wind.speedMps, `${sim.wind.speedMps.toFixed(1)}m/s`],
                          ['Azimuth', 'azimuthDeg', 0, 360, 5, sim.wind.azimuthDeg, `${Math.round(sim.wind.azimuthDeg)}°`],
                          ['Elevation', 'elevationDeg', -45, 45, 3, sim.wind.elevationDeg ?? 0, `${(sim.wind.elevationDeg ?? 0) > 0 ? '+' : ''}${Math.round(sim.wind.elevationDeg ?? 0)}°`],
                          ['Turbulence', 'turbulence', 0, 1, 0.05, sim.wind.turbulence, `${Math.round(sim.wind.turbulence * 100)}%`],
                          ['Gust Freq', 'gustFrequencyHz', 0.1, 4.0, 0.1, sim.wind.gustFrequencyHz ?? 0.8, `${(sim.wind.gustFrequencyHz ?? 0.8).toFixed(1)}Hz`],
                          ['Gust Power', 'gustStrength', 0, 1, 0.05, sim.wind.gustStrength ?? 0.35, `${Math.round((sim.wind.gustStrength ?? 0.35) * 100)}%`]
                        ] as const
                      ).map(([label, key, min, max, step, val, display]) => (
                        <label key={key} className="flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-[9.5px] font-mono">
                            <span className={mutedCls}>{label}</span>
                            <span className="tabular-nums font-semibold">{display}</span>
                          </div>
                          <input
                            type="range"
                            data-testid={`sim3d-wind-${key}`}
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={e => {
                              const num = Number(e.target.value);
                              sim.updateWind({
                                [key]: num,
                                ...(key === 'speedMps' ? { enabled: num > 0.1 } : {})
                              });
                              if (key === 'speedMps' && num > 0.1 && !sim.isRunning) {
                                sim.setIsRunning(true);
                              }
                            }}
                            className="w-full h-1 accent-emerald-500 cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Compact Always-Available Bottom Dock Bar */}
      <div
        className={`pointer-events-auto flex items-center gap-1 max-w-[calc(100%-16px)] overflow-x-auto rounded-sm border shadow-sm px-1.5 py-1 ${shellCls}`}
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = expanded && activeTab === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`sim3d-dock-tab-${id}`}
              aria-expanded={active}
              aria-label={label}
              title={label}
              onClick={() => openTab(id)}
              className={`h-7 ${sim.showPatternMiniMap ? 'px-2' : 'px-2.5'} rounded-xs text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#C2593F] text-white'
                  : isDarkStage
                    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {!sim.showPatternMiniMap && <span>{label}</span>}
            </button>
          );
        })}

        {!sim.showPatternMiniMap && (
          <>
            <div
              className={`h-4 w-px mx-1 shrink-0 ${isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200'}`}
              aria-hidden="true"
            />

            {/* Compact Camera Presets */}
            <div role="group" aria-label="Camera View Presets" className="hidden md:flex items-center gap-0.5 shrink-0">
              {CAMERA_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`sim3d-cam-${preset.id}`}
                  onClick={() => sim.setCameraPreset(preset.id)}
                  className={`h-6 px-1.5 rounded-xs text-[10px] font-mono cursor-pointer ${
                    isDarkStage
                      ? 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </>
        )}

        <button
          type="button"
          data-testid="sim3d-dock-collapse-btn"
          aria-label={expanded ? 'Collapse studio dock' : 'Expand studio dock'}
          onClick={() => setExpanded(prev => !prev)}
          className={`h-7 w-7 rounded-xs flex items-center justify-center cursor-pointer shrink-0 ${
            isDarkStage ? 'hover:bg-neutral-800' : 'hover:bg-neutral-100'
          }`}
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
});

CloStudioBottomDock.displayName = 'CloStudioBottomDock';
