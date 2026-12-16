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
    bodyHex: '#DFA483',
    jointHex: '#C68C6D',
    skinTintHex: '#DF9F7D',
    useSkinTexture: true,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.03,
    sheen: 0.12
  },
  {
    id: 'natural-olive',
    label: 'Warm Olive Skin',
    bodyHex: '#C48A67',
    jointHex: '#AA7454',
    skinTintHex: '#C48864',
    useSkinTexture: true,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.04,
    sheen: 0.12
  },
  {
    id: 'warm-skin',
    label: 'Golden Bronze Skin',
    bodyHex: '#A26747',
    jointHex: '#845136',
    skinTintHex: '#A26746',
    useSkinTexture: true,
    roughness: 0.53,
    metalness: 0.0,
    clearcoat: 0.05,
    sheen: 0.14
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

export type AvatarMotionCategory = 'runway' | 'pose' | 'dance' | 'motion' | 'fit';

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
  {
    id: 'idle',
    label: 'Idle',
    category: 'pose',
    animationGlbUrl: '/animations/idle.glb',
    candidateNames: ['F_Standing_Idle_001', 'idle', 'Idle']
  },
  {
    id: 'walk',
    label: 'Catwalk',
    category: 'runway',
    animationGlbUrl: '/animations/catwalk.glb',
    candidateNames: ['F_Walk_002', 'walk', 'Walking', 'Walk']
  },
  {
    id: 'strut',
    label: 'Runway Strut',
    category: 'runway',
    animationGlbUrl: '/animations/strut.glb',
    candidateNames: ['F_Walk_003', 'strut']
  },
  {
    id: 'runway-turn',
    label: 'Runway 360°',
    category: 'runway',
    candidateNames: ['runway-turn']
  },
  {
    id: 'walk-back',
    label: 'Walk Back',
    category: 'runway',
    animationGlbUrl: '/animations/walk_back.glb',
    candidateNames: ['F_Walk_Backwards_001', 'WalkingBack', 'walk_back', 'sneak_pose']
  },
  {
    id: 'editorial-pose',
    label: 'Editorial',
    category: 'pose',
    animationGlbUrl: '/animations/editorial_pose.glb',
    candidateNames: ['F_Standing_Idle_Variations_002', 'editorial_pose']
  },
  {
    id: 'hip-shift',
    label: 'Hip Shift',
    category: 'pose',
    animationGlbUrl: '/animations/hip_shift.glb',
    candidateNames: ['F_Standing_Idle_Variations_005', 'hip_shift']
  },
  {
    id: 'agree',
    label: 'Poise Talk',
    category: 'pose',
    animationGlbUrl: '/animations/gesture_poise.glb',
    candidateNames: ['F_Talking_Variations_001', 'agree', 'Agree']
  },
  {
    id: 'showcase-stance',
    label: 'Showcase',
    category: 'pose',
    animationGlbUrl: '/animations/showcase_stance.glb',
    candidateNames: ['M_Standing_Expressions_001', 'showcase_stance']
  },
  {
    id: 'samba',
    label: 'Runway Dance',
    category: 'dance',
    animationGlbUrl: '/animations/dance_runway.glb',
    candidateNames: ['F_Dances_001', 'samba', 'Samba', 'dance']
  },
  {
    id: 'dance-groove',
    label: 'Groove',
    category: 'dance',
    animationGlbUrl: '/animations/dance_groove.glb',
    candidateNames: ['F_Dances_005', 'dance_groove']
  },
  {
    id: 'twirl-spin',
    label: 'Twirl Spin',
    category: 'dance',
    candidateNames: ['twirl-spin']
  },
  {
    id: 'jog',
    label: 'Jog',
    category: 'motion',
    animationGlbUrl: '/animations/jog.glb',
    candidateNames: ['F_Jog_001', 'jog']
  },
  {
    id: 'run',
    label: 'Sprint',
    category: 'motion',
    animationGlbUrl: '/animations/run.glb',
    candidateNames: ['F_Run_001', 'run', 'Run']
  },
  {
    id: 'strafe',
    label: 'Side Step',
    category: 'motion',
    animationGlbUrl: '/animations/strafe.glb',
    candidateNames: ['F_Walk_Strafe_Left_001', 'strafe']
  },
  {
    id: 'seated',
    label: 'Seated 90°',
    category: 'fit',
    candidateNames: ['seated']
  },
  {
    id: 'arm-stretch',
    label: 'Arm Lift',
    category: 'fit',
    candidateNames: ['arm-stretch']
  },
  {
    id: 't-pose',
    label: 'A-Pose',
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
 * Builds a clean anatomical A-Pose rest clip conjugated from canonical T-pose rest frames
 * so every avatar stands in a balanced fashion fitting stance (arms 48° downward).
 */
export function buildRestPoseClip(
  targetRestFrames: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  const tracks: THREE.KeyframeTrack[] = [];
  const times = [0, 1];
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const qWorldDelta = new THREE.Quaternion();
  const invParent = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();

  for (const [canonical, frame] of targetRestFrames.entries()) {
    let rz = 0;
    if (canonical === 'LeftArm') rz = -0.82;
    else if (canonical === 'RightArm') rz = 0.82;
    else if (canonical === 'LeftForeArm') rz = -0.10;
    else if (canonical === 'RightForeArm') rz = 0.10;

    if (Math.abs(rz) > 1e-4) {
      e.set(0, 0, rz, 'YXZ');
      qWorldDelta.setFromEuler(e);
      invParent.copy(frame.parentWorldRestQuat).invert();
      qLocal
        .copy(invParent)
        .multiply(qWorldDelta)
        .multiply(frame.parentWorldRestQuat)
        .multiply(frame.localRestQuat)
        .normalize();
    } else {
      qLocal.copy(frame.localRestQuat);
    }

    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${frame.boneName}.quaternion`,
        times,
        [qLocal.x, qLocal.y, qLocal.z, qLocal.w, qLocal.x, qLocal.y, qLocal.z, qLocal.w]
      )
    );
  }
  if (tracks.length === 0) return null;
  return new THREE.AnimationClip('t-pose', 1.0, tracks);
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
 * Generates a real skeletal 6-second Runway 360-degree Catwalk Pivot & Hip-Pop Pose AnimationClip
 * conjugated cleanly through each bone's world rest frame.
 */
export function buildProceduralRunwayTurnClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('runway-turn', 6.0, 25, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => [0.01, t * Math.PI * 2 + Math.sin(t * Math.PI * 4) * 0.06, Math.sin(t * Math.PI * 4) * 0.05]
    },
    {
      bone: 'Spine1',
      fn: t => [
        -0.02 + Math.sin(t * Math.PI * 2) * 0.02,
        Math.sin(t * Math.PI * 4) * 0.06,
        -Math.sin(t * Math.PI * 4) * 0.04
      ]
    },
    {
      bone: 'Head',
      fn: t => [Math.sin(t * Math.PI * 2) * 0.04, Math.sin(t * Math.PI * 4) * 0.14, 0]
    },
    {
      bone: 'LeftArm',
      fn: t => [0.05 + Math.sin(t * Math.PI * 4) * 0.08, 0, -1.16 + Math.sin(t * Math.PI * 4) * 0.05]
    },
    {
      bone: 'RightArm',
      fn: t => [0.05 - Math.sin(t * Math.PI * 4) * 0.08, 0, 1.16 - Math.sin(t * Math.PI * 4) * 0.05]
    },
    { bone: 'LeftForeArm', fn: () => [0, 0, -0.16] },
    { bone: 'RightForeArm', fn: () => [0, 0, 0.16] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 4) * 0.14, 0, 0.03] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 4) * 0.14, 0, -0.03] },
    { bone: 'LeftLeg', fn: t => [Math.max(0, -Math.sin(t * Math.PI * 4)) * 0.22, 0, 0] },
    { bone: 'RightLeg', fn: t => [Math.max(0, Math.sin(t * Math.PI * 4)) * 0.22, 0, 0] }
  ]);
}

/**
 * Generates an expressive, fluid couture runway dance & sway loop conjugated cleanly through
 * canonical T-pose rest frames so arms, torso, and legs stay anatomically natural on any rig.
 */
export function buildProceduralDanceClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('samba', 3.2, 25, targetBoneMap, targetRestFrames, [
    {
      bone: 'Hips',
      fn: t => [
        Math.sin(t * Math.PI * 4) * 0.04,
        Math.sin(t * Math.PI * 2) * 0.28,
        Math.sin(t * Math.PI * 2) * 0.12
      ]
    },
    {
      bone: 'Spine',
      fn: t => [
        Math.cos(t * Math.PI * 4) * 0.05,
        -Math.sin(t * Math.PI * 2) * 0.16,
        -Math.sin(t * Math.PI * 2) * 0.09
      ]
    },
    {
      bone: 'Spine2',
      fn: t => [
        Math.sin(t * Math.PI * 4) * 0.04,
        Math.sin(t * Math.PI * 2) * 0.14,
        Math.cos(t * Math.PI * 2) * 0.06
      ]
    },
    {
      bone: 'Head',
      fn: t => [
        Math.sin(t * Math.PI * 4) * 0.06,
        -Math.sin(t * Math.PI * 2) * 0.15,
        Math.sin(t * Math.PI * 2) * 0.05
      ]
    },
    {
      bone: 'LeftArm',
      fn: t => [
        0.16 + Math.sin(t * Math.PI * 2) * 0.22,
        0.14,
        -0.96 + Math.cos(t * Math.PI * 4) * 0.16
      ]
    },
    {
      bone: 'RightArm',
      fn: t => [
        0.16 - Math.sin(t * Math.PI * 2) * 0.22,
        -0.14,
        0.96 - Math.cos(t * Math.PI * 4) * 0.16
      ]
    },
    {
      bone: 'LeftForeArm',
      fn: t => [0.14, 0.28 + Math.sin(t * Math.PI * 2) * 0.2, -0.22]
    },
    {
      bone: 'RightForeArm',
      fn: t => [0.14, -0.28 + Math.sin(t * Math.PI * 2) * 0.2, 0.22]
    },
    {
      bone: 'LeftUpLeg',
      fn: t => [Math.sin(t * Math.PI * 4) * 0.14, 0.04, 0.04]
    },
    {
      bone: 'RightUpLeg',
      fn: t => [-Math.sin(t * Math.PI * 4) * 0.14, -0.04, -0.04]
    },
    {
      bone: 'LeftLeg',
      fn: t => [Math.max(0, -Math.sin(t * Math.PI * 4)) * 0.18, 0, 0]
    },
    {
      bone: 'RightLeg',
      fn: t => [Math.max(0, Math.sin(t * Math.PI * 4)) * 0.18, 0, 0]
    }
  ]);
}

/**
 * Generates a realistic 90-degree seated fitting pose with subtle breathing to test hip/lap ease.
 */
export function buildProceduralSeatedClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('seated', 3.6, 19, targetBoneMap, targetRestFrames, [
    { bone: 'Hips', fn: t => [0.06 + Math.sin(t * Math.PI * 2) * 0.015, 0, 0] },
    { bone: 'Spine', fn: t => [-0.04 + Math.sin(t * Math.PI * 2) * 0.02, 0, 0] },
    { bone: 'Spine2', fn: t => [0.02 + Math.sin(t * Math.PI * 2) * 0.018, 0, 0] },
    { bone: 'Head', fn: t => [0, Math.sin(t * Math.PI * 2) * 0.1, 0] },
    { bone: 'LeftArm', fn: () => [0.18, 0.1, -1.12] },
    { bone: 'RightArm', fn: () => [0.18, -0.1, 1.12] },
    { bone: 'LeftForeArm', fn: () => [-0.38, 0.24, -0.12] },
    { bone: 'RightForeArm', fn: () => [-0.38, -0.24, 0.12] },
    { bone: 'LeftUpLeg', fn: t => [-1.34 + Math.sin(t * Math.PI * 2) * 0.02, 0.06, 0.06] },
    { bone: 'RightUpLeg', fn: t => [-1.34 - Math.sin(t * Math.PI * 2) * 0.02, -0.06, -0.06] },
    { bone: 'LeftLeg', fn: () => [1.36, 0, 0] },
    { bone: 'RightLeg', fn: () => [1.36, 0, 0] }
  ]);
}

/**
 * Generates a graceful couture 360-degree runway twirl spin with raised editorial arms.
 */
export function buildProceduralTwirlSpinClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('twirl-spin', 2.4, 29, targetBoneMap, targetRestFrames, [
    { bone: 'Hips', fn: t => [0.02 * Math.sin(t * Math.PI * 2), t * Math.PI * 2, 0.05 * Math.sin(t * Math.PI * 2)] },
    { bone: 'Spine', fn: t => [0.03, Math.sin(t * Math.PI * 2) * 0.14, 0] },
    { bone: 'Spine2', fn: t => [0.04, Math.sin(t * Math.PI * 2) * 0.16, 0] },
    { bone: 'LeftArm', fn: t => [0.12, 0.22, -0.58 + Math.sin(t * Math.PI * 2) * 0.14] },
    { bone: 'RightArm', fn: t => [0.12, -0.22, 0.58 - Math.sin(t * Math.PI * 2) * 0.14] },
    { bone: 'LeftForeArm', fn: () => [0.08, 0.28, -0.18] },
    { bone: 'RightForeArm', fn: () => [0.08, -0.28, 0.18] },
    { bone: 'LeftUpLeg', fn: t => [Math.sin(t * Math.PI * 4) * 0.1, 0, 0.04] },
    { bone: 'RightUpLeg', fn: t => [-Math.sin(t * Math.PI * 4) * 0.1, 0, -0.04] }
  ]);
}

/**
 * Generates an athletic Arm-Lift & Reach fitting cycle to inspect bodice, armhole, and neckline drape.
 */
export function buildProceduralArmStretchClip(
  targetBoneMap: ReadonlyMap<string, string>,
  targetRestFrames?: ReadonlyMap<string, BoneRestFrame>
): THREE.AnimationClip | null {
  return buildWorldDeltaProceduralClip('arm-stretch', 3.4, 25, targetBoneMap, targetRestFrames, [
    { bone: 'Spine', fn: t => [Math.sin(t * Math.PI * 2) * -0.06, 0, Math.sin(t * Math.PI * 2) * 0.04] },
    { bone: 'Spine2', fn: t => [Math.sin(t * Math.PI * 2) * -0.08, 0, 0] },
    {
      bone: 'LeftArm',
      fn: t => {
        const lift = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
        return [0.08, 0.12 * lift, -1.08 + lift * 1.48];
      }
    },
    {
      bone: 'RightArm',
      fn: t => {
        const lift = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
        return [0.08, -0.12 * lift, 1.08 - lift * 1.48];
      }
    },
    { bone: 'LeftForeArm', fn: t => [0, 0.14, -0.18 + Math.sin(t * Math.PI * 2) * 0.12] },
    { bone: 'RightForeArm', fn: t => [0, -0.14, 0.18 - Math.sin(t * Math.PI * 2) * 0.12] }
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
