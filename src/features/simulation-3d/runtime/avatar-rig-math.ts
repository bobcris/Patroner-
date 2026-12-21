/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type {
  AvatarMotionClipId,
  AvatarStudioFinishId,
  RiggedAvatarPresetId
} from '../ports/simulation-ports';

export interface RiggedAvatarPresetMeta {
  readonly id: Exclude<RiggedAvatarPresetId, 'custom-glb'>;
  readonly label: string;
  readonly tag: string;
  readonly glbUrl: string | null;
  readonly fallbackCdnUrl: string | null;
  /** Optional CC0 MakeHuman/MPFB hair GLB sharing the exact base skeleton & morph targets */
  readonly hairGlbUrl?: string | null;
  readonly hairColorHex?: string;
  /** Built-in GLB morph target weights (e.g. gender_female, gender_male, muscle_max, height_tall) */
  readonly morphWeights?: Readonly<Record<string, number>>;
  readonly targetHeightM: number;
  /** Radians around Y to orient avatar facing +Z toward the studio camera */
  readonly facingYawRad: number;
  /** Optional subtle anatomical silhouette scaling [scaleX, scaleZ] for slender vs broad figures */
  readonly bodyScaleXZ?: readonly [number, number];
  /** Skeleton family used to pick 1:1 native mocap clips before cross-retargeting */
  readonly skeletonFamily: 'human' | 'mixamo' | 'mannequin' | 'form';
  /** Default realistic skin / sculpted studio finish when avatar loads */
  readonly defaultFinish: AvatarStudioFinishId;
  /** Subtle accent swatch for visual avatar selector card */
  readonly accentHex: string;
  /** Silhouette glyph category */
  readonly archetype: 'female' | 'male' | 'mannequin' | 'form';
}

export const RIGGED_AVATAR_PRESETS: readonly RiggedAvatarPresetMeta[] = [
  {
    id: 'rpm-female',
    label: 'Aria',
    tag: 'Human F',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/xbot.glb',
    hairGlbUrl: '/avatars/hair_female.glb',
    hairColorHex: '#3B261C',
    morphWeights: {
      gender_female: 0.92,
      proportions_ideal: 0.36,
      weight_min: 0.16,
      corr_gender_female__weight_min: 0.15
    },
    targetHeightM: 1.71,
    facingYawRad: 0,
    bodyScaleXZ: [0.98, 0.98],
    skeletonFamily: 'human',
    defaultFinish: 'natural-fair',
    accentHex: '#C2593F',
    archetype: 'female'
  },
  {
    id: 'rpm-male',
    label: 'Julian',
    tag: 'Human M',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/ybot.glb',
    hairGlbUrl: '/avatars/hair_male.glb',
    hairColorHex: '#251A15',
    morphWeights: {
      gender_male: 0.92,
      muscle_max: 0.24,
      corr_gender_male__muscle_max: 0.22
    },
    targetHeightM: 1.81,
    facingYawRad: 0,
    bodyScaleXZ: [1.01, 1.0],
    skeletonFamily: 'human',
    defaultFinish: 'natural-olive',
    accentHex: '#0F766E',
    archetype: 'male'
  },
  {
    id: 'ybot',
    label: 'Sora',
    tag: 'Runway',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/xbot.glb',
    hairGlbUrl: '/avatars/hair_female.glb',
    hairColorHex: '#181517',
    morphWeights: {
      gender_female: 0.92,
      weight_min: 0.24,
      proportions_ideal: 0.36,
      corr_gender_female__weight_min: 0.22
    },
    targetHeightM: 1.77,
    facingYawRad: 0,
    bodyScaleXZ: [0.96, 0.96],
    skeletonFamily: 'human',
    defaultFinish: 'warm-skin',
    accentHex: '#B45309',
    archetype: 'female'
  },
  {
    id: 'xbot',
    label: 'Atlas',
    tag: 'Athletic',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/ybot.glb',
    hairGlbUrl: '/avatars/hair_male.glb',
    hairColorHex: '#1C1816',
    morphWeights: {
      gender_male: 0.94,
      muscle_max: 0.38,
      corr_gender_male__muscle_max: 0.34
    },
    targetHeightM: 1.83,
    facingYawRad: 0,
    bodyScaleXZ: [1.03, 1.01],
    skeletonFamily: 'human',
    defaultFinish: 'deep-espresso',
    accentHex: '#2563EB',
    archetype: 'male'
  },
  {
    id: 'curvy-female',
    label: 'Elena',
    tag: 'Curvy F',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/xbot.glb',
    hairGlbUrl: '/avatars/hair_female.glb',
    hairColorHex: '#4A2B1D',
    morphWeights: {
      gender_female: 0.96,
      weight_max: 0.28,
      proportions_ideal: 0.22,
      corr_gender_female__weight_max: 0.24
    },
    targetHeightM: 1.66,
    facingYawRad: 0,
    bodyScaleXZ: [1.03, 1.02],
    skeletonFamily: 'human',
    defaultFinish: 'natural-olive',
    accentHex: '#9D174D',
    archetype: 'female'
  },
  {
    id: 'petite-female',
    label: 'Maya',
    tag: 'Petite F',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/xbot.glb',
    hairGlbUrl: '/avatars/hair_female.glb',
    hairColorHex: '#1F1612',
    morphWeights: {
      gender_female: 0.94,
      weight_min: 0.22,
      proportions_ideal: 0.28,
      corr_gender_female__weight_min: 0.2
    },
    targetHeightM: 1.60,
    facingYawRad: 0,
    bodyScaleXZ: [0.95, 0.95],
    skeletonFamily: 'human',
    defaultFinish: 'warm-skin',
    accentHex: '#D97706',
    archetype: 'female'
  },
  {
    id: 'tall-male',
    label: 'Marcus',
    tag: 'Tall M',
    glbUrl: '/avatars/human_base.glb',
    fallbackCdnUrl: '/avatars/ybot.glb',
    hairGlbUrl: '/avatars/hair_male.glb',
    hairColorHex: '#1A1412',
    morphWeights: {
      gender_male: 0.92,
      muscle_max: 0.28,
      corr_gender_male__muscle_max: 0.24
    },
    targetHeightM: 1.87,
    facingYawRad: 0,
    bodyScaleXZ: [1.01, 1.0],
    skeletonFamily: 'human',
    defaultFinish: 'warm-skin',
    accentHex: '#0284C7',
    archetype: 'male'
  },
  {
    id: 'dress-form',
    label: 'Form',
    tag: 'Tailor',
    glbUrl: null,
    fallbackCdnUrl: null,
    targetHeightM: 1.70,
    facingYawRad: 0,
    skeletonFamily: 'form',
    defaultFinish: 'alabaster',
    accentHex: '#78716C',
    archetype: 'form'
  }
];

export interface AvatarStudioFinishSpec {
  readonly id: AvatarStudioFinishId;
  readonly label: string;
  readonly bodyHex: string;
  readonly jointHex: string;
  /** Tint applied over realistic human PBR skin texture when `useSkinTexture` is true */
  readonly skinTintHex: string;
  readonly useSkinTexture: boolean;
  readonly roughness: number;
  readonly metalness: number;
  readonly clearcoat: number;
  readonly sheen: number;
}

/**
 * Natural human skin complexions (preserving embedded PBR skin detail) plus optional
 * CLO3D sculptural clay/obsidian inspection finishes.
 */
export const AVATAR_STUDIO_FINISHES: readonly AvatarStudioFinishSpec[] = [
  {
    id: 'natural-fair',
    label: 'Fair Natural Skin',
    bodyHex: '#D89B7B',
    jointHex: '#BE8466',
    skinTintHex: '#D69573',
    useSkinTexture: true,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.05,
    sheen: 0.16
  },
  {
    id: 'natural-olive',
    label: 'Warm Olive Skin',
    bodyHex: '#BE8360',
    jointHex: '#A26D4E',
    skinTintHex: '#BD815D',
    useSkinTexture: true,
    roughness: 0.54,
    metalness: 0.0,
    clearcoat: 0.06,
    sheen: 0.16
  },
  {
    id: 'warm-skin',
    label: 'Golden Bronze Skin',
    bodyHex: '#9C6142',
    jointHex: '#7F4C32',
    skinTintHex: '#9C6141',
    useSkinTexture: true,
    roughness: 0.52,
    metalness: 0.0,
    clearcoat: 0.07,
    sheen: 0.18
  },
  {
    id: 'deep-espresso',
    label: 'Deep Espresso Skin',
    bodyHex: '#623A27',
    jointHex: '#48291A',
    skinTintHex: '#633B27',
    useSkinTexture: true,
    roughness: 0.49,
    metalness: 0.0,
    clearcoat: 0.06,
    sheen: 0.14
  },
  {
    id: 'alabaster',
    label: 'Studio Bisque',
    bodyHex: '#CBBAA5',
    jointHex: '#8E8070',
    skinTintHex: '#CBBAA5',
    useSkinTexture: false,
    roughness: 0.44,
    metalness: 0.05,
    clearcoat: 0.14,
    sheen: 0.22
  },
  {
    id: 'clay',
    label: 'Atelier Slate',
    bodyHex: '#636975',
    jointHex: '#3F444E',
    skinTintHex: '#636975',
    useSkinTexture: false,
    roughness: 0.40,
    metalness: 0.16,
    clearcoat: 0.22,
    sheen: 0.18
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    bodyHex: '#252830',
    jointHex: '#545B69',
    skinTintHex: '#252830',
    useSkinTexture: false,
    roughness: 0.32,
    metalness: 0.22,
    clearcoat: 0.28,
    sheen: 0.2
  }
];

export type AvatarMotionCategory = 'runway' | 'editorial' | 'fit';

export interface AvatarMotionMeta {
  readonly id: AvatarMotionClipId;
  readonly label: string;
  readonly category: AvatarMotionCategory;
  /** Local mocap GLB clip URL under /public/animations/ (lazy-loaded & cached) */
  readonly animationGlbUrl?: string;
  /** Candidate clip names inside bundled GLB files */
  readonly candidateNames: readonly string[];
}

export const AVATAR_MOTION_CATALOG: readonly AvatarMotionMeta[] = [
  // --- RUNWAY: Live Catwalk & Showroom Presentation ---
  {
    id: 'walk',
    label: 'Catwalk Stride',
    category: 'runway',
    animationGlbUrl: '/animations/catwalk.glb',
    candidateNames: ['F_Walk_002', 'walk', 'Walking', 'Walk']
  },
  {
    id: 'strut',
    label: 'Couture Strut',
    category: 'runway',
    animationGlbUrl: '/animations/strut.glb',
    candidateNames: ['F_Walk_003', 'strut']
  },
  {
    id: 'runway-stop-pose',
    label: 'Runway Pause',
    category: 'runway',
    candidateNames: ['runway-stop-pose']
  },
  {
    id: 'runway-turn',
    label: 'Runway Pivot 360°',
    category: 'runway',
    candidateNames: ['runway-turn']
  },
  {
    id: 'atelier-turn',
    label: 'Showroom 360°',
    category: 'runway',
    candidateNames: ['atelier-turn']
  },

  // --- EDITORIAL: Haute Couture Lookbook & Vogue Posing ---
  {
    id: 'idle',
    label: 'Natural Stance',
    category: 'editorial',
    animationGlbUrl: '/animations/idle.glb',
    candidateNames: ['F_Standing_Idle_001', 'idle', 'Idle']
  },
  {
    id: 'editorial-pose',
    label: 'Contrapposto',
    category: 'editorial',
    animationGlbUrl: '/animations/editorial_pose.glb',
    candidateNames: ['F_Standing_Idle_Variations_002', 'editorial_pose']
  },
  {
    id: 'hand-on-hip',
    label: 'Hand-on-Hip',
    category: 'editorial',
    candidateNames: ['hand-on-hip']
  },
  {
    id: 'over-shoulder',
    label: 'Over-Shoulder',
    category: 'editorial',
    candidateNames: ['over-shoulder']
  },
  {
    id: 'hip-shift',
    label: 'Hip Weight Shift',
    category: 'editorial',
    animationGlbUrl: '/animations/hip_shift.glb',
    candidateNames: ['F_Standing_Idle_Variations_005', 'hip_shift']
  },
  {
    id: 'showcase-stance',
    label: 'Lookbook Frame',
    category: 'editorial',
    animationGlbUrl: '/animations/showcase_stance.glb',
    candidateNames: ['M_Standing_Expressions_001', 'showcase_stance']
  },
  {
    id: 'coat-drape-stance',
    label: 'Tailored Stance',
    category: 'editorial',
    candidateNames: ['coat-drape-stance']
  },

  // --- FITTING: Atelier Garment Drape & Fit Inspection ---
  {
    id: 'hem-sway-check',
    label: 'Drape Sway Test',
    category: 'fit',
    candidateNames: ['hem-sway-check']
  },
  {
    id: 'arm-stretch',
    label: 'Sleeve & Armhole',
    category: 'fit',
    candidateNames: ['arm-stretch']
  },
  {
    id: 'seated',
    label: 'Seated Fit 90°',
    category: 'fit',
    candidateNames: ['seated']
  },
  {
    id: 't-pose',
    label: 'Fitting A-Pose',
    category: 'fit',
    candidateNames: ['TPose', 'tpose']
  }
];

const ALIAS_TO_CANONICAL: Readonly<Record<string, string>> = {
  // VRM standard bones
  J_Bip_C_Hips: 'Hips',
  J_Bip_C_Spine: 'Spine',
  J_Bip_C_Chest: 'Spine1',
  J_Bip_C_UpperChest: 'Spine2',
  J_Bip_C_Neck: 'Neck',
  J_Bip_C_Head: 'Head',
  J_Bip_L_Shoulder: 'LeftShoulder',
  J_Bip_L_UpperArm: 'LeftArm',
  J_Bip_L_LowerArm: 'LeftForeArm',
  J_Bip_L_Hand: 'LeftHand',
  J_Bip_R_Shoulder: 'RightShoulder',
  J_Bip_R_UpperArm: 'RightArm',
  J_Bip_R_LowerArm: 'RightForeArm',
  J_Bip_R_Hand: 'RightHand',
  J_Bip_L_UpperLeg: 'LeftUpLeg',
  J_Bip_L_LowerLeg: 'LeftLeg',
  J_Bip_L_Foot: 'LeftFoot',
  J_Bip_R_UpperLeg: 'RightUpLeg',
  J_Bip_R_LowerLeg: 'RightLeg',
  J_Bip_R_Foot: 'RightFoot',

  // Unreal / MakeHuman / Blender Rigify / Mannequiny bones (underscore & dot variants)
  pelvis: 'Hips',
  spine_01: 'Spine',
  spine_02: 'Spine1',
  spine_03: 'Spine2',
  neck_01: 'Neck',
  head: 'Head',
  clavicle_l: 'LeftShoulder',
  'clavicle.l': 'LeftShoulder',
  upperarm_l: 'LeftArm',
  'upperarm.l': 'LeftArm',
  lowerarm_l: 'LeftForeArm',
  'lowerarm.l': 'LeftForeArm',
  hand_l: 'LeftHand',
  'hand.l': 'LeftHand',
  clavicle_r: 'RightShoulder',
  'clavicle.r': 'RightShoulder',
  upperarm_r: 'RightArm',
  'upperarm.r': 'RightArm',
  lowerarm_r: 'RightForeArm',
  'lowerarm.r': 'RightForeArm',
  hand_r: 'RightHand',
  'hand.r': 'RightHand',
  thigh_l: 'LeftUpLeg',
  'thigh.l': 'LeftUpLeg',
  calf_l: 'LeftLeg',
  'calf.l': 'LeftLeg',
  foot_l: 'LeftFoot',
  'foot.l': 'LeftFoot',
  ball_l: 'LeftToeBase',
  'ball.l': 'LeftToeBase',
  thigh_r: 'RightUpLeg',
  'thigh.r': 'RightUpLeg',
  calf_r: 'RightLeg',
  'calf.r': 'RightLeg',
  foot_r: 'RightFoot',
  'foot.r': 'RightFoot',
  ball_r: 'RightToeBase',
  'ball.r': 'RightToeBase'
};

/**
 * Normalizes Mixamo (`mixamorig:Hips`, `mixamorigHips`, `mixamorig9:Hips`), Blender/Unreal/Mannequin
 * (`pelvis`, `upperarm_l`, `thigh.l`), ReadyPlayerMe (`Hips`), and VRM (`J_Bip_C_Hips`) bone names
 * into a single canonical humanoid key.
 */
export function canonicalizeBoneName(rawName: string): string {
  const trimmed = rawName.trim();
  if (ALIAS_TO_CANONICAL[trimmed]) {
    return ALIAS_TO_CANONICAL[trimmed];
  }
  const lower = trimmed.toLowerCase();
  if (ALIAS_TO_CANONICAL[lower]) {
    return ALIAS_TO_CANONICAL[lower];
  }
  const stripped = trimmed
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^Armature\|/i, '')
    .replace(/^Character\|/i, '');
  if (ALIAS_TO_CANONICAL[stripped]) {
    return ALIAS_TO_CANONICAL[stripped];
  }
  return stripped || trimmed;
}

/**
 * Computes uniform scale and vertical offset so any loaded GLB avatar has its feet flush on y = 0
 * and its standing height normalized to `targetHeightM`.
 */
export function computeAvatarNormalizationTransform(
  bboxMinY: number,
  bboxMaxY: number,
  targetHeightM = 1.71
): { readonly scale: number; readonly offsetY: number } {
  const rawHeight = bboxMaxY - bboxMinY;
  if (!Number.isFinite(rawHeight) || rawHeight < 0.001) {
    return { scale: 1, offsetY: 0 };
  }
  const scale = Math.max(0.002, Math.min(200, targetHeightM / rawHeight));
  const offsetY = -bboxMinY * scale;
  return { scale, offsetY };
}

export interface BoneRestFrame {
  readonly boneName: string;
  /** Local rest quaternion of the bone in canonical T-pose / bind pose */
  readonly localRestQuat: THREE.Quaternion;
  /** Parent node's world rest quaternion in canonical T-pose / bind pose */
  readonly parentWorldRestQuat: THREE.Quaternion;
}

export interface RetargetOptions {
  /** If true, drops root .position tracks (safest when source/target root scales differ) */
  readonly rotationOnly?: boolean;
  /** Optional multiplier applied to Hips .position tracks when source & target root scales differ */
  readonly positionScale?: number;
  /** Optional rest-pose bone frames of the source clip skeleton for exact world-frame quaternion conjugation */
  readonly sourceRestFrames?: ReadonlyMap<string, BoneRestFrame>;
  /** Optional rest-pose bone frames of the target skeleton for exact world-frame quaternion conjugation */
  readonly targetRestFrames?: ReadonlyMap<string, BoneRestFrame>;
}

/**
 * Retargets a Three.js AnimationClip from one humanoid skeleton to another by matching
 * canonicalized bone names (`mixamorig:LeftUpLeg` <-> `thigh.l` <-> `LeftUpLeg`).
 *
 * When `sourceRestFrames` and `targetRestFrames` are provided, performs exact world-frame
 * rest-pose delta conjugation:
 *   q_T(t) = (W_T_parent^-1 * W_S_parent) * q_S(t) * (q_S_rest^-1 * W_S_parent^-1 * W_T_parent * q_T_rest)
 */
export function retargetAnimationClipForSkeleton(
  sourceClip: THREE.AnimationClip,
  targetBoneMap: ReadonlyMap<string, string>,
  clipName: string,
  options: RetargetOptions = {}
): THREE.AnimationClip | null {
  const rotationOnly = options.rotationOnly ?? true;
  const posScale = options.positionScale ?? 1;
  const srcFrames = options.sourceRestFrames;
  const tgtFrames = options.targetRestFrames;
  const retargetedTracks: THREE.KeyframeTrack[] = [];

  const qA = new THREE.Quaternion();
  const qB = new THREE.Quaternion();
  const qKey = new THREE.Quaternion();
  const qOut = new THREE.Quaternion();
  const invTargetParent = new THREE.Quaternion();
  const invSrcParent = new THREE.Quaternion();
  const invSrcLocal = new THREE.Quaternion();

  for (const track of sourceClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx <= 0) continue;
    const rawNodeName = track.name.slice(0, dotIdx);
    const property = track.name.slice(dotIdx + 1);

    const leafName = rawNodeName.includes('/')
      ? rawNodeName.slice(rawNodeName.lastIndexOf('/') + 1)
      : rawNodeName;
    const canonical = canonicalizeBoneName(leafName);
    const targetBoneName = targetBoneMap.get(canonical);
    if (!targetBoneName) continue;

    if (property === 'quaternion') {
      const cloned = track.clone();
      cloned.name = `${targetBoneName}.quaternion`;

      const sFrame = srcFrames?.get(canonical);
      const tFrame = tgtFrames?.get(canonical);
      if (sFrame && tFrame) {
        invTargetParent.copy(tFrame.parentWorldRestQuat).invert();
        qA.copy(invTargetParent).multiply(sFrame.parentWorldRestQuat);

        invSrcLocal.copy(sFrame.localRestQuat).invert();
        invSrcParent.copy(sFrame.parentWorldRestQuat).invert();
        qB.copy(invSrcLocal)
          .multiply(invSrcParent)
          .multiply(tFrame.parentWorldRestQuat)
          .multiply(tFrame.localRestQuat);

        const vals = cloned.values as Float32Array;
        for (let i = 0; i < vals.length; i += 4) {
          qKey.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]);
          qOut.copy(qA).multiply(qKey).multiply(qB).normalize();
          vals[i] = qOut.x;
          vals[i + 1] = qOut.y;
          vals[i + 2] = qOut.z;
          vals[i + 3] = qOut.w;
        }
      }

      retargetedTracks.push(cloned);
    } else if (property === 'position' && !rotationOnly && canonical === 'Hips') {
      const cloned = track.clone();
      cloned.name = `${targetBoneName}.position`;
      if (posScale !== 1) {
        const vals = cloned.values as Float32Array;
        for (let i = 0; i < vals.length; i++) {
          vals[i] *= posScale;
        }
      }
      retargetedTracks.push(cloned);
    }
  }

  if (retargetedTracks.length === 0) {
    return null;
  }

  return new THREE.AnimationClip(clipName, sourceClip.duration, retargetedTracks);
}

/**
 * Builds a continuous Atelier Fitting A-Pose Inspection Sway clip (6.0s):
 * keeps arms cleanly parted (~36° clear of body) so side seams, armholes, and bodice fit
 * can be inspected while smoothly presenting left 3/4, front, and right 3/4 silhouettes.
 */
export function buildRestPoseClip(
  targetRestFrames: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  const boneMap = new Map<string, string>();
  for (const [canonical, frame] of targetRestFrames.entries()) {
    boneMap.set(canonical, frame.boneName);
  }
  return buildWorldDeltaProceduralClip('t-pose', 6.0, 31, boneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.012, Math.sin(a) * 0.56, Math.sin(a) * 0.032];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.012 + Math.sin(a * 2) * 0.015, Math.sin(a) * 0.08, -Math.sin(a) * 0.018];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.016 + Math.sin(a * 2) * 0.02, Math.sin(a) * 0.06, -Math.sin(a) * 0.012];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.01 + Math.sin(a * 2) * 0.018, -Math.sin(a) * 0.16, Math.sin(a) * 0.025];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.04 + Math.sin(a) * 0.05, 0.04, -0.82 + Math.sin(a * 2) * 0.06];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.04 - Math.sin(a) * 0.05, -0.04, 0.82 - Math.sin(a * 2) * 0.06];
      }
    },
    { bone: 'LeftForeArm', fn: t => [0, 0.05, -0.10 + Math.sin(t * Math.PI * 2) * 0.04] },
    { bone: 'RightForeArm', fn: t => [0, -0.05, 0.10 - Math.sin(t * Math.PI * 2) * 0.04] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 2) * 0.05, 0.03, 0.045] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 2) * 0.05, -0.03, -0.045] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.09, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 2)) * 0.09, 0, 0] }
  ]);
}

function buildWorldDeltaProceduralClip(
  clipName: string,
  duration: number,
  steps: number,
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames: ReadonlyMap<string, BoneRestFrame> | undefined,
  curves: ReadonlyArray<{
    readonly bone: string;
    readonly fn: (tNorm: number) => readonly [number, number, number];
  }>
): THREE.AnimationClip | null {
  const tracks: THREE.KeyframeTrack[] = [];
  const times: number[] = [];
  for (let i = 0; i < steps; i++) {
    times.push((i / (steps - 1)) * duration);
  }

  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const qWorldDelta = new THREE.Quaternion();
  const invParent = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();

  for (const { bone, fn } of curves) {
    const boneName = targetBoneMap.get(bone);
    if (!boneName) continue;
    const frame = targetRestFrames?.get(bone);
    const values: number[] = [];

    for (let i = 0; i < steps; i++) {
      const tNorm = i / (steps - 1);
      const [rx, ry, rz] = fn(tNorm);
      e.set(rx, ry, rz, 'YXZ');
      qWorldDelta.setFromEuler(e);

      if (frame) {
        invParent.copy(frame.parentWorldRestQuat).invert();
        qLocal
          .copy(invParent)
          .multiply(qWorldDelta)
          .multiply(frame.parentWorldRestQuat)
          .multiply(frame.localRestQuat)
          .normalize();
      } else {
        qLocal.copy(qWorldDelta);
      }
      values.push(qLocal.x, qLocal.y, qLocal.z, qLocal.w);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values));
  }

  if (tracks.length === 0) return null;
  return new THREE.AnimationClip(clipName, duration, tracks);
}

/**
 * Smoothstep easing helper for composed fashion-model pose transitions.
 */
function smoothBell(t: number, start: number, peakStart: number, peakEnd: number, end: number): number {
  if (t <= start || t >= end) return 0;
  if (t < peakStart) {
    const u = (t - start) / Math.max(1e-4, peakStart - start);
    return u * u * (3 - 2 * u);
  }
  if (t <= peakEnd) return 1;
  const u = 1 - (t - peakEnd) / Math.max(1e-4, end - peakEnd);
  return u * u * (3 - 2 * u);
}

/**
 * Generates a continuous poised Natural Runway Stance (6.0s):
 * fluid editorial weight transfer, gentle ±22° spotlight-catching torso turn,
 * calm breathing, and soft alternating knee release so fabrics stay alive continuously.
 */
export function buildProceduralNaturalStanceClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('idle', 6.0, 31, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.015 + Math.sin(a * 2) * 0.012, Math.sin(a) * 0.34, Math.sin(a) * 0.068];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.018 + Math.sin(a * 2) * 0.018, Math.sin(a) * 0.11, -Math.sin(a) * 0.042];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.022 + Math.sin(a * 2) * 0.022, Math.sin(a) * 0.09, -Math.sin(a) * 0.026];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.018 + Math.sin(a * 2) * 0.022, -Math.sin(a) * 0.18, Math.sin(a) * 0.04];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 + Math.sin(a) * 0.08, 0.05, -1.10 + Math.sin(a) * 0.07];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 - Math.sin(a) * 0.08, -0.05, 1.10 + Math.sin(a) * 0.07];
      }
    },
    { bone: 'LeftForeArm', fn: t => [-0.06 + Math.sin(t * Math.PI * 2) * 0.06, 0.10, -0.16] },
    { bone: 'RightForeArm', fn: t => [-0.06 - Math.sin(t * Math.PI * 2) * 0.06, -0.10, 0.16] },
    { bone: 'LeftUpLeg', fn: t => [-0.06 + Math.sin(t * Math.PI * 2) * 0.11, 0.04, 0.04] },
    { bone: 'RightUpLeg', fn: t => [-0.06 - Math.sin(t * Math.PI * 2) * 0.11, -0.04, -0.04] },
    { bone: 'LeftLeg', fn: t => [0.06 + Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.18, 0, 0] },
    { bone: 'RightLeg', fn: t => [0.06 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.18, 0, 0] }
  ]);
}

/**
 * Generates a continuous Vogue Contrapposto Editorial Flow (6.4s):
 * glides smoothly between left-forward and right-forward sculptural contrapposto poses,
 * angling pelvis & ribcage ±32° to showcase seams, waistbands, and garment drape dynamically.
 */
export function buildProceduralEditorialPoseClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('editorial-pose', 6.4, 33, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.02 + Math.cos(a * 2) * 0.015, Math.sin(a) * 0.56, Math.sin(a) * 0.105];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.022 + Math.sin(a * 2) * 0.02, -Math.sin(a) * 0.14, -Math.sin(a) * 0.068];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.026 + Math.sin(a * 2) * 0.024, -Math.sin(a) * 0.12, -Math.sin(a) * 0.036];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.025 + Math.sin(a * 2) * 0.02, -Math.sin(a) * 0.24, Math.sin(a) * 0.06];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const poseL = Math.max(0, -Math.sin(a));
        return [0.08 + poseL * 0.14, 0.08 * poseL, -1.14 + poseL * 0.34];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const poseR = Math.max(0, Math.sin(a));
        return [0.08 + poseR * 0.14, -0.08 * poseR, 1.14 - poseR * 0.34];
      }
    },
    {
      bone: 'LeftForeArm',
      fn: t => {
        const poseL = Math.max(0, -Math.sin(t * Math.PI * 2));
        return [-0.08 - poseL * 0.18, 0.12 + poseL * 0.22, -0.14 - poseL * 0.48];
      }
    },
    {
      bone: 'RightForeArm',
      fn: t => {
        const poseR = Math.max(0, Math.sin(t * Math.PI * 2));
        return [-0.08 - poseR * 0.18, -0.12 - poseR * 0.22, 0.14 + poseR * 0.48];
      }
    },
    {
      bone: 'LeftUpLeg',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.05 - Math.sin(a) * 0.16, 0.05, 0.045 + Math.max(0, Math.sin(a)) * 0.04];
      }
    },
    {
      bone: 'RightUpLeg',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.05 + Math.sin(a) * 0.16, -0.05, -0.045 - Math.max(0, -Math.sin(a)) * 0.04];
      }
    },
    { bone: 'LeftLeg', fn: t => [0.06 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.26, 0, 0] },
    { bone: 'RightLeg', fn: t => [0.06 + Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.26, 0, 0] }
  ]);
}

/**
 * Generates a continuous Runway Hip Weight Shift Showcase (5.2s):
 * rhythmic alternating runway hip transfer, counter-angled shoulders, waist twist,
 * and soft alternating step release so trousers, boxers, and hanging cordons visibly move.
 */
export function buildProceduralHipShiftClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('hip-shift', 5.2, 29, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.02 + Math.sin(a * 2) * 0.02, Math.sin(a) * 0.42, Math.sin(a) * 0.135];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.14, -Math.sin(a) * 0.088];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.cos(a * 2) * 0.02, -Math.sin(a) * 0.12, -Math.sin(a) * 0.055];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.16, Math.sin(a) * 0.075];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 + Math.sin(a) * 0.14, 0.06, -1.08 - Math.sin(a) * 0.09];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 - Math.sin(a) * 0.14, -0.06, 1.08 - Math.sin(a) * 0.09];
      }
    },
    { bone: 'LeftForeArm', fn: t => [-0.06 - Math.sin(t * Math.PI * 2) * 0.08, 0.12, -0.18] },
    { bone: 'RightForeArm', fn: t => [-0.06 + Math.sin(t * Math.PI * 2) * 0.08, -0.12, 0.18] },
    { bone: 'LeftUpLeg', fn: t => [-0.06 - Math.sin(t * Math.PI * 2) * 0.18, 0.05, 0.05] },
    { bone: 'RightUpLeg', fn: t => [-0.06 + Math.sin(t * Math.PI * 2) * 0.18, -0.05, -0.05] },
    { bone: 'LeftLeg', fn: t => [0.06 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.28, 0, 0] },
    { bone: 'RightLeg', fn: t => [0.06 + Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.28, 0, 0] }
  ]);
}

/**
 * Generates a continuous 3/4 Lookbook Frame Showcase (6.4s):
 * sweeps smoothly between +46° left 3/4 and -46° right 3/4 editorial profiles with poised
 * forearm elevation to display neckline, chest details, zipper lines, and sleeve cuffs.
 */
export function buildProceduralShowcaseStanceClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('showcase-stance', 6.4, 33, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.015, Math.sin(a) * 0.78, Math.sin(a) * 0.075];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.sin(a * 2) * 0.018, -Math.sin(a) * 0.16, -Math.sin(a) * 0.045];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.025 + Math.sin(a * 2) * 0.022, -Math.sin(a) * 0.14, -Math.sin(a) * 0.025];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.42, Math.sin(a) * 0.05];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const lift = 0.5 + 0.5 * Math.sin(a);
        return [0.08 + lift * 0.16, 0.08, -1.12 + lift * 0.28];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const lift = 0.5 - 0.5 * Math.sin(a);
        return [0.08 + lift * 0.16, -0.08, 1.12 - lift * 0.28];
      }
    },
    {
      bone: 'LeftForeArm',
      fn: t => {
        const lift = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
        return [-0.12 - lift * 0.22, 0.18 * lift, -0.16 - lift * 0.38];
      }
    },
    {
      bone: 'RightForeArm',
      fn: t => {
        const lift = 0.5 - 0.5 * Math.sin(t * Math.PI * 2);
        return [-0.12 - lift * 0.22, -0.18 * lift, 0.16 + lift * 0.38];
      }
    },
    { bone: 'LeftUpLeg', fn: t => [-0.05 + Math.sin(t * Math.PI * 2) * 0.14, 0.05, 0.045] },
    { bone: 'RightUpLeg', fn: t => [-0.05 - Math.sin(t * Math.PI * 2) * 0.14, -0.05, -0.045] },
    { bone: 'LeftLeg', fn: t => [0.05 + Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] },
    { bone: 'RightLeg', fn: t => [0.05 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] }
  ]);
}

/**
 * Generates a continuous 7.2-second Paris Runway 360-degree Pivot & Showcase AnimationClip:
 * fluid contrapposto weight shift -> smooth 360° catwalk pivot with step-through footwork
 * and counter-shoulder poise -> seamless flow into the next showcase turn (zero frozen holds!).
 */
export function buildProceduralRunwayTurnClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  const continuousTurn = (t: number): number => {
    // Smooth non-linear 360° runway pivot with graceful tempo modulation (never freezes!)
    return t * Math.PI * 2 - Math.sin(t * Math.PI * 2) * 0.38;
  };
  return buildWorldDeltaProceduralClip('runway-turn', 7.2, 37, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.015 + Math.sin(a * 2) * 0.015, continuousTurn(t), Math.sin(a * 2) * 0.065];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.018, Math.sin(a) * 0.10, -Math.sin(a * 2) * 0.04];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.sin(a * 2) * 0.018, Math.sin(a) * 0.12, -Math.sin(a * 2) * 0.02];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.sin(a * 2) * 0.02, Math.sin(a) * 0.22, Math.sin(a * 2) * 0.03];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 + Math.sin(a * 2) * 0.12, 0.05, -1.10 + Math.sin(a) * 0.09];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 - Math.sin(a * 2) * 0.12, -0.05, 1.10 - Math.sin(a) * 0.09];
      }
    },
    { bone: 'LeftForeArm', fn: t => [-0.06 + Math.sin(t * Math.PI * 4) * 0.08, 0.08, -0.16] },
    { bone: 'RightForeArm', fn: t => [-0.06 - Math.sin(t * Math.PI * 4) * 0.08, -0.08, 0.16] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 4) * 0.18, 0.03, 0.035] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 4) * 0.18, -0.03, -0.035] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 4)) * 0.28, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 4)) * 0.28, 0, 0] }
  ]);
}

/**
 * Generates a continuous End-of-Runway Pause & Photographer Pose (6.4s):
 * glides fluidly from right-hip photographer contrapposto through center transition
 * into left-hip contrapposto with expressive torso angle, arm poise, and living motion throughout.
 */
export function buildProceduralRunwayStopPoseClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('runway-stop-pose', 6.4, 33, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightPose - leftPose;
        const micro = Math.sin(t * Math.PI * 4) * 0.04;
        return [0.02 * (rightPose + leftPose), -0.44 * side + micro, 0.11 * side];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightPose - leftPose;
        return [-0.025 + Math.sin(t * Math.PI * 4) * 0.015, 0.16 * side, -0.065 * side];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightPose - leftPose;
        return [-0.02 + Math.sin(t * Math.PI * 4) * 0.022, 0.14 * side, -0.035 * side];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightPose - leftPose;
        return [-0.025 + Math.sin(t * Math.PI * 4) * 0.02, 0.18 * side, 0.045 * side];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [0.06 + 0.12 * leftPose, 0.08, -1.14 + 0.34 * leftPose];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        return [0.06 + 0.12 * rightPose, -0.08, 1.14 - 0.34 * rightPose];
      }
    },
    {
      bone: 'LeftForeArm',
      fn: t => {
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.08 * leftPose, 0.18 * leftPose, -0.14 - 0.52 * leftPose];
      }
    },
    {
      bone: 'RightForeArm',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        return [-0.08 * rightPose, -0.18 * rightPose, 0.14 + 0.52 * rightPose];
      }
    },
    {
      bone: 'LeftUpLeg',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.20 * rightPose + 0.06 * leftPose, 0.06 * rightPose, 0.05 * rightPose];
      }
    },
    {
      bone: 'RightUpLeg',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.20 * leftPose + 0.06 * rightPose, -0.06 * leftPose, -0.05 * leftPose];
      }
    },
    {
      bone: 'LeftLeg',
      fn: t => {
        const rightPose = smoothBell(t, 0.02, 0.16, 0.42, 0.54);
        return [0.24 * rightPose, 0, 0];
      }
    },
    {
      bone: 'RightLeg',
      fn: t => {
        const leftPose = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [0.24 * leftPose, 0, 0];
      }
    }
  ]);
}

/**
 * Generates a continuous 7.6-second Showroom 360° Atelier Inspection Turn:
 * natural live-model stepping pivot with gently parted arms (~22°), soft breathing,
 * and subtle hip weight transfer so side seams, zippers, pockets, and hems inspect cleanly.
 */
export function buildProceduralAtelierTurnClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('atelier-turn', 7.6, 37, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.012 + Math.sin(a * 4) * 0.01, t * Math.PI * 2, Math.sin(a * 4) * 0.045];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.015 + Math.sin(a * 2) * 0.016, Math.sin(a * 2) * 0.05, -Math.sin(a * 4) * 0.025];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.sin(a * 2) * 0.018, Math.sin(a * 2) * 0.06, -Math.sin(a * 4) * 0.015];
      }
    },
    {
      bone: 'Head',
      fn: t => [-0.015, Math.sin(t * Math.PI * 4) * 0.10, Math.sin(t * Math.PI * 2) * 0.025]
    },
    {
      bone: 'LeftArm',
      fn: t => [0.04 + Math.sin(t * Math.PI * 8) * 0.07, 0.04, -0.96 + Math.sin(t * Math.PI * 4) * 0.06]
    },
    {
      bone: 'RightArm',
      fn: t => [0.04 - Math.sin(t * Math.PI * 8) * 0.07, -0.04, 0.96 - Math.sin(t * Math.PI * 4) * 0.06]
    },
    { bone: 'LeftForeArm', fn: t => [-0.04 + Math.sin(t * Math.PI * 8) * 0.05, 0.06, -0.12] },
    { bone: 'RightForeArm', fn: t => [-0.04 - Math.sin(t * Math.PI * 8) * 0.05, -0.06, 0.12] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 8) * 0.12, 0.03, 0.04] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 8) * 0.12, -0.03, -0.04] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 8)) * 0.18, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 8)) * 0.18, 0, 0] }
  ]);
}

/**
 * Generates a continuous Vogue Hand-on-Hip Editorial Lookbook Showcase (6.8s):
 * sweeps right hand onto waist while angling 30° left with front-leg extension,
 * smoothly releases and transitions through center poise into left hand-on-hip angled 30° right!
 */
export function buildProceduralHandOnHipClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('hand-on-hip', 6.8, 35, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightHip - leftHip;
        return [
          0.022 * (rightHip + leftHip),
          -0.46 * side + Math.sin(t * Math.PI * 4) * 0.05,
          0.115 * side
        ];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightHip - leftHip;
        return [-0.022, 0.16 * side, -0.068 * side];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightHip - leftHip;
        return [-0.025 + Math.sin(t * Math.PI * 4) * 0.02, 0.15 * side, -0.038 * side];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        const side = rightHip - leftHip;
        return [-0.028 + Math.sin(t * Math.PI * 4) * 0.02, 0.22 * side, 0.055 * side];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [0.06 + 0.04 * leftHip, 0.04 + 0.12 * leftHip, -1.16 + 0.44 * leftHip];
      }
    },
    {
      bone: 'LeftForeArm',
      fn: t => {
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.04 - 0.12 * leftHip, 0.08 + 0.28 * leftHip, -0.14 - 1.02 * leftHip];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        return [0.06 + 0.04 * rightHip, -0.04 - 0.12 * rightHip, 1.16 - 0.44 * rightHip];
      }
    },
    {
      bone: 'RightForeArm',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        return [-0.04 - 0.12 * rightHip, -0.08 - 0.28 * rightHip, 0.14 + 1.02 * rightHip];
      }
    },
    {
      bone: 'LeftUpLeg',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.20 * rightHip + 0.05 * leftHip, 0.06 * rightHip, 0.05];
      }
    },
    {
      bone: 'LeftLeg',
      fn: t => [smoothBell(t, 0.02, 0.18, 0.42, 0.54) * 0.24, 0, 0]
    },
    {
      bone: 'RightUpLeg',
      fn: t => {
        const rightHip = smoothBell(t, 0.02, 0.18, 0.42, 0.54);
        const leftHip = smoothBell(t, 0.48, 0.64, 0.88, 0.99);
        return [-0.20 * leftHip + 0.05 * rightHip, -0.06 * leftHip, -0.05];
      }
    },
    {
      bone: 'RightLeg',
      fn: t => [smoothBell(t, 0.48, 0.64, 0.88, 0.99) * 0.24, 0, 0]
    }
  ]);
}

/**
 * Generates a continuous Front-to-Back Over-the-Shoulder Editorial Showcase (7.2s):
 * glides smoothly from front 3/4 into a poised 3/4 rear over-right-shoulder look,
 * sweeps gracefully back through center front into the opposite 3/4 rear over-left-shoulder look!
 */
export function buildProceduralOverShoulderClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('over-shoulder', 7.2, 37, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.018, Math.sin(a) * 2.25, Math.sin(a) * 0.075];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.30, -Math.sin(a) * 0.045];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.025 + Math.cos(a * 2) * 0.018, -Math.sin(a) * 0.40, -Math.sin(a) * 0.032];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.78, Math.sin(a) * 0.055];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const backL = Math.max(0, Math.sin(a));
        return [0.06 + backL * 0.06, 0.06, -1.12 + backL * 0.24];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const backR = Math.max(0, -Math.sin(a));
        return [0.06 + backR * 0.06, -0.06, 1.12 - backR * 0.24];
      }
    },
    {
      bone: 'LeftForeArm',
      fn: t => {
        const backL = Math.max(0, Math.sin(t * Math.PI * 2));
        return [-0.08 * backL, 0.18 * backL, -0.14 - 0.68 * backL];
      }
    },
    {
      bone: 'RightForeArm',
      fn: t => {
        const backR = Math.max(0, -Math.sin(t * Math.PI * 2));
        return [-0.08 * backR, -0.18 * backR, 0.14 + 0.68 * backR];
      }
    },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 4) * 0.14, 0.04, 0.04] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 4) * 0.14, -0.04, -0.04] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 4)) * 0.22, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 4)) * 0.22, 0, 0] }
  ]);
}

/**
 * Generates a continuous Haute Couture Tailored Stance Showcase (6.2s):
 * structured editorial posture turning fluidly ±38° with gentle arm opening sweeps
 * to reveal lapels, chest cordons, waistbands, and trouser silhouette dynamically.
 */
export function buildProceduralCoatDrapeStanceClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('coat-drape-stance', 6.2, 33, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.016, Math.sin(a) * 0.66, -Math.sin(a) * 0.068];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02 + Math.sin(a * 2) * 0.018, -Math.sin(a) * 0.14, Math.sin(a) * 0.042];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.024 + Math.sin(a * 2) * 0.022, -Math.sin(a) * 0.12, Math.sin(a) * 0.024];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.02, -Math.sin(a) * 0.34, -Math.sin(a) * 0.035];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const open = 0.5 - 0.5 * Math.cos(a * 2);
        return [0.06 + Math.sin(a) * 0.10, 0.06, -1.14 + open * 0.28];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const a = t * Math.PI * 2;
        const open = 0.5 - 0.5 * Math.cos(a * 2);
        return [0.06 - Math.sin(a) * 0.10, -0.06, 1.14 - open * 0.28];
      }
    },
    { bone: 'LeftForeArm', fn: t => [-0.10 - Math.sin(t * Math.PI * 2) * 0.08, 0.16, -0.22] },
    { bone: 'RightForeArm', fn: t => [-0.10 + Math.sin(t * Math.PI * 2) * 0.08, -0.16, 0.22] },
    { bone: 'LeftUpLeg', fn: t => [-0.06 + Math.sin(t * Math.PI * 2) * 0.15, 0.05, 0.045] },
    { bone: 'RightUpLeg', fn: t => [-0.06 - Math.sin(t * Math.PI * 2) * 0.15, -0.05, -0.045] },
    { bone: 'LeftLeg', fn: t => [0.06 + Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] },
    { bone: 'RightLeg', fn: t => [0.06 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] }
  ]);
}

/**
 * Generates a Dynamic Drape Sway Fit Test (4.8s):
 * rhythmic pendulum hip & shoulder rotation (±28°) with alternating step transfer
 * and trailing relaxed arms so hems, pleats, and swinging cordons visibly sway and recover.
 */
export function buildProceduralHemSwayCheckClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('hem-sway-check', 4.8, 29, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.014, Math.sin(a) * 0.48, Math.sin(a) * 0.115];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.015, Math.sin(a) * 0.16, -Math.sin(a) * 0.065];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.018, Math.sin(a) * 0.14, -Math.sin(a) * 0.04];
      }
    },
    {
      bone: 'Head',
      fn: t => [0, -Math.sin(t * Math.PI * 2) * 0.22, Math.sin(t * Math.PI * 2) * 0.04]
    },
    {
      bone: 'LeftArm',
      fn: t => [0.05 + Math.sin(t * Math.PI * 2) * 0.16, 0.05, -1.02 + Math.cos(t * Math.PI * 2) * 0.08]
    },
    {
      bone: 'RightArm',
      fn: t => [0.05 - Math.sin(t * Math.PI * 2) * 0.16, -0.05, 1.02 - Math.cos(t * Math.PI * 2) * 0.08]
    },
    { bone: 'LeftForeArm', fn: t => [-0.05 + Math.sin(t * Math.PI * 2) * 0.10, 0.08, -0.16] },
    { bone: 'RightForeArm', fn: t => [-0.05 - Math.sin(t * Math.PI * 2) * 0.10, -0.08, 0.16] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 2) * 0.15, 0.04, 0.045] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 2) * 0.15, -0.04, -0.045] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 2)) * 0.22, 0, 0] }
  ]);
}

/**
 * Generates an active Seated Editorial Fit Check (5.4s):
 * seated at 90° with continuous ±24° torso showcases, subtle hip weight transfer,
 * alternating knee/ankle extension, and relaxed forearm gestures to test waist & thigh ease.
 */
export function buildProceduralSeatedClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('seated', 5.4, 29, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.06 + Math.sin(a * 2) * 0.025, Math.sin(a) * 0.34, Math.sin(a) * 0.055];
      }
    },
    {
      bone: 'Spine',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.04 + Math.sin(a * 2) * 0.035, Math.sin(a) * 0.16, -Math.sin(a) * 0.035];
      }
    },
    {
      bone: 'Spine2',
      fn: t => {
        const a = t * Math.PI * 2;
        return [0.02 + Math.sin(a * 2) * 0.03, Math.sin(a) * 0.14, -Math.sin(a) * 0.02];
      }
    },
    {
      bone: 'Head',
      fn: t => {
        const a = t * Math.PI * 2;
        return [-0.01 + Math.sin(a * 2) * 0.025, -Math.sin(a) * 0.26, Math.sin(a) * 0.04];
      }
    },
    {
      bone: 'LeftArm',
      fn: t => [0.20 + Math.sin(t * Math.PI * 2) * 0.14, 0.12, -1.08 + Math.sin(t * Math.PI * 2) * 0.12]
    },
    {
      bone: 'RightArm',
      fn: t => [0.20 - Math.sin(t * Math.PI * 2) * 0.14, -0.12, 1.08 + Math.sin(t * Math.PI * 2) * 0.12]
    },
    { bone: 'LeftForeArm', fn: t => [-0.42 - Math.sin(t * Math.PI * 2) * 0.14, 0.24, -0.14] },
    { bone: 'RightForeArm', fn: t => [-0.42 + Math.sin(t * Math.PI * 2) * 0.14, -0.24, 0.14] },
    { bone: 'LeftUpLeg', fn: t => [-1.34 + Math.sin(t * Math.PI * 2) * 0.09, 0.08, 0.07] },
    { bone: 'RightUpLeg', fn: t => [-1.34 - Math.sin(t * Math.PI * 2) * 0.09, -0.08, -0.07] },
    { bone: 'LeftLeg', fn: t => [1.34 - Math.max(0, Math.sin(t * Math.PI * 2)) * 0.26, 0, 0] },
    { bone: 'RightLeg', fn: t => [1.34 - Math.max(0, -Math.sin(t * Math.PI * 2)) * 0.26, 0, 0] }
  ]);
}

/**
 * Generates a continuous Armhole, Shoulder & Sleeve Ease Showcase (4.8s):
 * lifts and sweeps both arms gracefully while rotating torso ±22° so sleeves,
 * cuffs, shoulder seams, and neckline cordons flex dynamically.
 */
export function buildProceduralArmStretchClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('arm-stretch', 4.8, 29, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => [0.01, Math.sin(t * Math.PI * 2) * 0.36, Math.sin(t * Math.PI * 2) * 0.045]
    },
    {
      bone: 'Spine',
      fn: t => [Math.sin(t * Math.PI * 2) * -0.045, Math.sin(t * Math.PI * 2) * 0.10, -Math.sin(t * Math.PI * 2) * 0.025]
    },
    {
      bone: 'Spine2',
      fn: t => [Math.sin(t * Math.PI * 2) * -0.055, Math.sin(t * Math.PI * 2) * 0.08, 0]
    },
    {
      bone: 'Head',
      fn: t => [-0.01, -Math.sin(t * Math.PI * 2) * 0.18, 0]
    },
    {
      bone: 'LeftArm',
      fn: t => {
        const lift = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
        return [0.08 + lift * 0.18, 0.12 * lift, -1.12 + lift * 1.18];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const lift = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
        return [0.08 + lift * 0.18, -0.12 * lift, 1.12 - lift * 1.18];
      }
    },
    { bone: 'LeftForeArm', fn: t => [-0.08 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)), 0.14, -0.18 + Math.sin(t * Math.PI * 2) * 0.16] },
    { bone: 'RightForeArm', fn: t => [-0.08 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)), -0.14, 0.18 - Math.sin(t * Math.PI * 2) * 0.16] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 2) * 0.08, 0.03, 0.04] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 2) * 0.08, -0.03, -0.04] }
  ]);
}

export interface BoneCapsuleSpec {
  readonly boneA: string;
  readonly boneB: string;
  readonly radius: number;
  readonly kind: 'torso' | 'leg' | 'arm';
}

/**
 * Inner-core anatomical bone capsules used alongside exact `three-mesh-bvh` triangle-mesh
 * surface collision. Radii are calibrated to the true interior skeletal core so garments
 * fit tightly onto the real 3D skin surface without inflated balloon gaps.
 */
export const HUMANOID_COLLIDER_BONE_PAIRS: readonly BoneCapsuleSpec[] = [
  { boneA: 'Hips', boneB: 'Spine1', radius: 0.088, kind: 'torso' },
  { boneA: 'Spine1', boneB: 'Spine2', radius: 0.094, kind: 'torso' },
  { boneA: 'Spine2', boneB: 'Neck', radius: 0.068, kind: 'torso' },
  { boneA: 'Hips', boneB: 'LeftUpLeg', radius: 0.082, kind: 'torso' },
  { boneA: 'Hips', boneB: 'RightUpLeg', radius: 0.082, kind: 'torso' },
  { boneA: 'LeftUpLeg', boneB: 'LeftLeg', radius: 0.068, kind: 'leg' },
  { boneA: 'LeftLeg', boneB: 'LeftFoot', radius: 0.048, kind: 'leg' },
  { boneA: 'RightUpLeg', boneB: 'RightLeg', radius: 0.068, kind: 'leg' },
  { boneA: 'RightLeg', boneB: 'RightFoot', radius: 0.048, kind: 'leg' },
  { boneA: 'LeftArm', boneB: 'LeftForeArm', radius: 0.042, kind: 'arm' },
  { boneA: 'RightArm', boneB: 'RightForeArm', radius: 0.042, kind: 'arm' }
];
