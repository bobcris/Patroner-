/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  DEFAULT_AVATAR_MORPH_OVERRIDE,
  DEFAULT_AVATAR_RIG_JOINTS,
  type AvatarBodyProfile,
  type AvatarBoneAnchorTransform,
  type AvatarMorphOverride,
  type AvatarMotionClipId,
  type AvatarRigJointOverrides,
  type AvatarStudioFinishId,
  type RiggedAvatarPresetId,
  type RiggedAvatarRuntimeStatus,
  type SkeletonColliderCapsule,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';
import {
  AVATAR_MOTION_CATALOG,
  AVATAR_STUDIO_FINISHES,
  HUMANOID_COLLIDER_BONE_PAIRS,
  RIGGED_AVATAR_PRESETS,
  buildProceduralArmStretchClip,
  buildProceduralAtelierTurnClip,
  buildProceduralCoatDrapeStanceClip,
  buildProceduralEditorialPoseClip,
  buildProceduralHandOnHipClip,
  buildProceduralHemSwayCheckClip,
  buildProceduralHipShiftClip,
  buildProceduralNaturalStanceClip,
  buildProceduralOverShoulderClip,
  buildProceduralRunwayStopPoseClip,
  buildProceduralRunwayTurnClip,
  buildProceduralSeatedClip,
  buildProceduralShowcaseStanceClip,
  buildRestPoseClip,
  canonicalizeBoneName,
  computeAvatarNormalizationTransform,
  retargetAnimationClipForSkeleton,
  type BoneRestFrame,
  type RiggedAvatarPresetMeta
} from './avatar-rig-math';
import {
  AvatarSurfaceBVH,
  isNonBodyAccessoryMeshName,
  type CalibratedCapsuleSpec
} from './AvatarSurfaceBVH';
import {
  SoftTissueJiggleEngine,
  applySoftTissueBounceToMesh,
  installProceduralSoftTissueMorphTargets,
  type SoftTissueBounceOutput,
  type SoftTissueMorphLandmarks
} from './soft-tissue-jiggle';
import { subdivideSkinnedBufferGeometry } from './skinned-mesh-subdivide';
import {
  ReactiveBiophysicsEngine,
  type GarmentPanelHint
} from './reactive-biophysics-engine';
import {
  createReactiveSkinDepthMaterial,
  createReactiveSkinUniforms,
  installReactiveSkinShader,
  syncReactiveSkinUniformsFromPack
} from './reactive-skin-and-cloth-shaders';

// Module-scope reusable scratch math objects (ZERO GC allocations in update loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _hipsWorld = new THREE.Vector3();
const _spineWorld = new THREE.Vector3();
const _chestWorld = new THREE.Vector3();
const _neckWorld = new THREE.Vector3();
const _hipsQuat = new THREE.Quaternion();
const _chestQuat = new THREE.Quaternion();
const _anchorLivePos = new THREE.Vector3();
const _anchorLiveQuat = new THREE.Quaternion();
const _hipsEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _chestEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _jointQuat = new THREE.Quaternion();
const _jointEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _parentWorldQuat = new THREE.Quaternion();
const _invParentWorldQuat = new THREE.Quaternion();
const _worldDeltaQuat = new THREE.Quaternion();
const _box3 = new THREE.Box3();
const _boxCenter = new THREE.Vector3();
const _localOffVec = new THREE.Vector3();
const _boneWorldQuat = new THREE.Quaternion();
const _invMeshWorld = new THREE.Matrix4();
const _localLandmark = new THREE.Vector3();
const _leftFootWorld = new THREE.Vector3();
const _rightFootWorld = new THREE.Vector3();

interface RestBoneAnchor {
  readonly bone: THREE.Bone;
  readonly restPos: THREE.Vector3;
  readonly restQuat: THREE.Quaternion;
}

interface DonorClipBank {
  readonly clips: Map<AvatarMotionClipId, THREE.AnimationClip>;
  readonly restFrames: Map<string, BoneRestFrame>;
}

function captureSkeletonRestFrames(
  root: THREE.Object3D,
  knownNodes?: ReadonlyMap<string, THREE.Object3D>
): Map<string, BoneRestFrame> {
  root.updateMatrixWorld(true);
  const frames = new Map<string, BoneRestFrame>();
  if (knownNodes && knownNodes.size > 0) {
    for (const [canonical, node] of knownNodes.entries()) {
      const parentWorldRestQuat = new THREE.Quaternion();
      if (node.parent) {
        node.parent.getWorldQuaternion(parentWorldRestQuat);
      }
      frames.set(canonical, {
        boneName: node.name,
        localRestQuat: node.quaternion.clone(),
        parentWorldRestQuat
      });
    }
    return frames;
  }
  root.traverse(obj => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      const canonical = canonicalizeBoneName(bone.name);
      if (frames.has(canonical)) return;
      const parentWorldRestQuat = new THREE.Quaternion();
      if (bone.parent) {
        bone.parent.getWorldQuaternion(parentWorldRestQuat);
      }
      frames.set(canonical, {
        boneName: bone.name,
        localRestQuat: bone.quaternion.clone(),
        parentWorldRestQuat
      });
    }
  });
  return frames;
}

/**
 * Temporarily aligns an A-pose or posed skeleton's arms & legs into canonical T-pose
 * (`LeftArm/LeftForeArm -> +X`, `RightArm/RightForeArm -> -X`, `UpLeg/Leg -> -Y`) to capture
 * exact T-pose rest frames, then restores original bind quaternions. Works for both `THREE.Bone`
 * skeletons and plain `THREE.Object3D` nodes inside animation-only GLB files (`skins: []`).
 */
function captureCanonicalTPoseFrames(
  root: THREE.Object3D,
  boneByCanonical: ReadonlyMap<string, THREE.Object3D>
): Map<string, BoneRestFrame> {
  root.updateMatrixWorld(true);
  const limbTargets: ReadonlyArray<readonly [string, string, THREE.Vector3]> = [
    ['LeftArm', 'LeftForeArm', new THREE.Vector3(1, 0, 0)],
    ['LeftForeArm', 'LeftHand', new THREE.Vector3(1, 0, 0)],
    ['RightArm', 'RightForeArm', new THREE.Vector3(-1, 0, 0)],
    ['RightForeArm', 'RightHand', new THREE.Vector3(-1, 0, 0)],
    ['LeftUpLeg', 'LeftLeg', new THREE.Vector3(0, -1, 0)],
    ['LeftLeg', 'LeftFoot', new THREE.Vector3(0, -1, 0)],
    ['RightUpLeg', 'RightLeg', new THREE.Vector3(0, -1, 0)],
    ['RightLeg', 'RightFoot', new THREE.Vector3(0, -1, 0)]
  ];

  const saved: Array<{ readonly bone: THREE.Object3D; readonly quat: THREE.Quaternion }> = [];
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const curDir = new THREE.Vector3();
  const alignWorld = new THREE.Quaternion();
  const pWorld = new THREE.Quaternion();
  const invPWorld = new THREE.Quaternion();

  for (const [boneKey, childKey, targetDir] of limbTargets) {
    const bone = boneByCanonical.get(boneKey);
    const child = boneByCanonical.get(childKey);
    if (!bone || !child || !bone.parent) continue;
    root.updateMatrixWorld(true);
    bone.getWorldPosition(pA);
    child.getWorldPosition(pB);
    curDir.subVectors(pB, pA);
    if (curDir.lengthSq() < 1e-6) continue;
    curDir.normalize();

    // Only align when skeleton deviates meaningfully from T-pose (> 4 degrees)
    if (curDir.dot(targetDir) > 0.997) continue;

    saved.push({ bone, quat: bone.quaternion.clone() });
    alignWorld.setFromUnitVectors(curDir, targetDir);
    bone.parent.getWorldQuaternion(pWorld);
    invPWorld.copy(pWorld).invert();
    bone.quaternion
      .premultiply(pWorld)
      .premultiply(alignWorld)
      .premultiply(invPWorld)
      .normalize();
  }

  root.updateMatrixWorld(true);
  const tPoseFrames = captureSkeletonRestFrames(root, boneByCanonical);

  // Restore original bind pose
  for (const entry of saved) {
    entry.bone.quaternion.copy(entry.quat);
  }
  root.updateMatrixWorld(true);

  return tPoseFrames;
}

/**
 * High-Craft Sculpted Studio Rigged Human Avatar Engine:
 * - 100% unclothed CLO3D-style sculpted anatomical mannequins (Aria Female, Julian Male, Sora Athletic, Atlas Pro Rig + custom .GLB)
 * - Exact canonical T-pose alignment + world-frame quaternion retargeting (works on MakeHuman A-pose, Mixamo T-pose, and custom GLBs!)
 * - X-Ray SkeletonHelper, live bone joint posing, and dual-zone waist + chest collider extraction
 */
interface StudioSkinMeshEntry {
  readonly mesh: THREE.Mesh;
  readonly isJoint: boolean;
  readonly origMap: THREE.Texture | null;
  readonly origNormalMap: THREE.Texture | null;
  readonly origRoughnessMap: THREE.Texture | null;
}

export class RiggedAvatarEngine {
  private readonly loader = new GLTFLoader();
  private readonly container = new THREE.Group();

  private mixamoBank: DonorClipBank | null = null;
  private bankPromise: Promise<void> | null = null;
  private cachedAnimDonors = new Map<
    string,
    { readonly clip: THREE.AnimationClip; readonly restFrames: Map<string, BoneRestFrame> }
  >();

  private currentRoot: THREE.Object3D | null = null;
  private currentModel: THREE.Object3D | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<AvatarMotionClipId, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private boneByCanonical = new Map<string, THREE.Bone>();
  private canonicalToBoneName = new Map<string, string>();
  private targetTPoseFrames = new Map<string, BoneRestFrame>();
  private studioBodyMeshes: StudioSkinMeshEntry[] = [];

  private restHipsWorld = new THREE.Vector3(0, 0.94, 0);
  private restHipsYaw = 0;
  private restChestYaw = 0;
  private hasRestHips = false;

  private surfaceBvh: AvatarSurfaceBVH | null = null;
  private collisionProxyMeshes: THREE.Mesh[] = [];
  private collisionProxyPairs: Array<{ readonly visual: THREE.SkinnedMesh; readonly proxy: THREE.SkinnedMesh }> = [];
  private bodyProfile: AvatarBodyProfile | null = null;
  private calibratedCapsules: readonly CalibratedCapsuleSpec[] = [];
  private lastSkeletonCapsules: readonly SkeletonColliderCapsule[] = [];
  private surfaceDirty = true;
  private restWaistAnchor: RestBoneAnchor | null = null;
  private restBustAnchor: RestBoneAnchor | null = null;
  private restCollarAnchor: RestBoneAnchor | null = null;
  private restLeftThighAnchor: RestBoneAnchor | null = null;
  private restLeftShinAnchor: RestBoneAnchor | null = null;
  private restRightThighAnchor: RestBoneAnchor | null = null;
  private restRightShinAnchor: RestBoneAnchor | null = null;
  private restLeftArmAnchor: RestBoneAnchor | null = null;
  private restLeftForeArmAnchor: RestBoneAnchor | null = null;
  private restRightArmAnchor: RestBoneAnchor | null = null;
  private restRightForeArmAnchor: RestBoneAnchor | null = null;
  private prevPelvisPos = new THREE.Vector3(0, 0.94, 0);
  private prevHipsYaw = 0;
  private hasPrevPelvis = false;

  private presetId: RiggedAvatarPresetId = 'rpm-female';
  private studioFinish: AvatarStudioFinishId = 'natural-fair';
  private loadedModelName = 'Aria';
  private activeClipId: AvatarMotionClipId = 'idle';
  private motionPlaying = false;
  private motionSpeed = 1.0;
  private showSkeleton = false;
  private joints: AvatarRigJointOverrides = { ...DEFAULT_AVATAR_RIG_JOINTS };
  private bodyMorph: AvatarMorphOverride = { ...DEFAULT_AVATAR_MORPH_OVERRIDE };
  private basePresetMorphWeights: Readonly<Record<string, number>> | undefined = undefined;
  private baseWrapperScale = new THREE.Vector3(1, 1, 1);
  private baseBoneScales = new Map<string, THREE.Vector3>();
  private canonicalRestPose = new Map<
    string,
    { readonly pos: THREE.Vector3; readonly quat: THREE.Quaternion }
  >();
  private softTissueEngine = new SoftTissueJiggleEngine();
  private reactiveBiophysics = new ReactiveBiophysicsEngine();
  private reactiveSkinUniforms = createReactiveSkinUniforms();
  private reactiveUniformsSyncedClear = true;
  private lastFleshFieldBvhVersion = -1;
  private readonly emptyStrainFallback = new Float32Array(0);
  private softTissueMeshes: THREE.SkinnedMesh[] = [];
  private softTissueBounceIntensity = 0.85;
  private softTissueActiveTimerSec = 0;
  private prevFootSpreadY = 0;
  private hasPrevFootSpread = false;
  private loadSeq = 0;
  private lastError: string | null = null;

  public constructor() {
    this.container.name = 'rigged-human-avatar-container';
  }

  public getGroup(): THREE.Group {
    return this.container;
  }

  public isActiveRiggedAvatar(): boolean {
    return this.presetId !== 'dress-form' && this.currentRoot !== null;
  }

  public getCollisionSurfaceGeometry(): THREE.BufferGeometry | null {
    if (!this.surfaceBvh || !this.currentRoot || this.presetId === 'dress-form') return null;
    if (this.surfaceDirty) {
      this.currentRoot.updateMatrixWorld(true);
      const hipsBone = this.boneByCanonical.get('Hips');
      let pelvisCenter: readonly [number, number, number] | undefined;
      if (hipsBone) {
        hipsBone.getWorldPosition(_hipsWorld);
        pelvisCenter = [_hipsWorld.x, _hipsWorld.y, _hipsWorld.z];
      }
      this.surfaceBvh.updateAnimatedSurface(pelvisCenter);
      this.surfaceDirty = false;
    }
    return this.surfaceBvh.getFullCollisionGeometry();
  }

  public getLastSkeletonCapsules(): readonly SkeletonColliderCapsule[] {
    if (this.presetId === 'dress-form' || !this.currentRoot) return [];
    if (this.lastSkeletonCapsules.length === 0) {
      const frame = this.extractSkeletonColliders(undefined, undefined, true);
      if (frame) {
        this.lastSkeletonCapsules = frame.capsules;
      }
    }
    return this.lastSkeletonCapsules;
  }

  public getBodyProfile(): AvatarBodyProfile | null {
    return this.bodyProfile;
  }

  public projectClothOutsideSurface(
    positions: Float32Array,
    clearanceM = 0.0006,
    indices?: Uint32Array | null,
    outwardDirs?: Float32Array | null,
    fastMode = false,
    lockedSeamPairs?: Uint32Array | null,
    vertexLayers?: Float32Array | null,
    skipConformalMask?: Float32Array | null
  ): number {
    if (!this.surfaceBvh || !this.currentRoot || this.presetId === 'dress-form') return 0;
    if (this.surfaceDirty) {
      this.currentRoot.updateMatrixWorld(true);
      this.surfaceBvh.updateAnimatedSurface();
      this.surfaceDirty = false;
    }
    return this.surfaceBvh.projectClothOutsideSurface(
      positions,
      clearanceM,
      indices,
      outwardDirs,
      this.prevHipsYaw,
      fastMode,
      lockedSeamPairs,
      vertexLayers,
      skipConformalMask
    );
  }

  public getStatus(): RiggedAvatarRuntimeStatus {
    let normalizedTime = 0;
    if (this.activeAction) {
      const dur = this.activeAction.getClip().duration;
      if (dur > 0.001) {
        normalizedTime = (((this.activeAction.time % dur) + dur) % dur) / dur;
      }
    }
    return {
      presetId: this.presetId,
      loading: false,
      loadedModelName: this.loadedModelName,
      boneCount: this.boneByCanonical.size,
      availableClips: Array.from(this.actions.keys()),
      activeClip: this.activeClipId,
      motionPlaying: this.motionPlaying,
      motionSpeed: this.motionSpeed,
      normalizedTime,
      error: this.lastError
    };
  }

  private async loadGltfWithFallback(primaryUrl: string, fallbackUrl?: string | null): Promise<GLTF> {
    try {
      return await this.loader.loadAsync(primaryUrl);
    } catch (primaryErr) {
      if (fallbackUrl) {
        return await this.loader.loadAsync(fallbackUrl);
      }
      throw primaryErr;
    }
  }

  private async loadAnimationDonorGlb(
    url: string
  ): Promise<{ readonly clip: THREE.AnimationClip; readonly restFrames: Map<string, BoneRestFrame> } | null> {
    const cached = this.cachedAnimDonors.get(url);
    if (cached) return cached;
    try {
      const animGltf = await this.loader.loadAsync(url);
      const clip = animGltf.animations?.[0];
      if (!clip) return null;

      // Animation-only GLBs (`skins: []`) load joints as plain THREE.Object3D nodes (not THREE.Bone).
      // Collect every node targeted by the clip tracks (plus any THREE.Bone) keyed by canonical name!
      const trackedLeafNames = new Set<string>();
      for (const track of clip.tracks) {
        const dotIdx = track.name.lastIndexOf('.');
        if (dotIdx <= 0) continue;
        const raw = track.name.slice(0, dotIdx);
        const leaf = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
        trackedLeafNames.add(leaf);
      }

      const animNodes = new Map<string, THREE.Object3D>();
      animGltf.scene.traverse(obj => {
        if (!obj.name) return;
        const isTrackedOrBone = (obj as THREE.Bone).isBone || trackedLeafNames.has(obj.name);
        if (!isTrackedOrBone) return;
        const can = canonicalizeBoneName(obj.name);
        if (!animNodes.has(can)) {
          animNodes.set(can, obj);
        }
      });

      const restFrames = captureCanonicalTPoseFrames(animGltf.scene, animNodes);
      const entry = { clip: clip.clone(), restFrames };
      this.cachedAnimDonors.set(url, entry);
      return entry;
    } catch {
      return null;
    }
  }

  private ensureMotionBankLoaded(): Promise<void> {
    if (this.mixamoBank) return Promise.resolve();
    if (this.bankPromise) return this.bankPromise;

    this.bankPromise = (async () => {
      const clips = new Map<AvatarMotionClipId, THREE.AnimationClip>();
      let restFrames = new Map<string, BoneRestFrame>();
      try {
        const [xbotGltf] = await Promise.all([
          this.loader.loadAsync('/avatars/xbot.glb').catch(() => null),
          this.loadAnimationDonorGlb('/animations/catwalk.glb'),
          this.loadAnimationDonorGlb('/animations/strut.glb')
        ]);
        if (xbotGltf) {
          restFrames = captureSkeletonRestFrames(xbotGltf.scene);
          for (const motion of AVATAR_MOTION_CATALOG) {
            const matched = xbotGltf.animations.find(c =>
              motion.candidateNames.some(cand => c.name.toLowerCase() === cand.toLowerCase())
            );
            if (matched) {
              clips.set(motion.id, matched.clone());
            }
          }
        }
      } catch {
        // Non-fatal
      }
      this.mixamoBank = { clips, restFrames };
    })();

    return this.bankPromise;
  }

  private clearCurrentAvatar(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.currentModel) {
        this.mixer.uncacheRoot(this.currentModel);
      } else if (this.currentRoot) {
        this.mixer.uncacheRoot(this.currentRoot);
      }
      this.mixer = null;
    }
    this.actions.clear();
    this.activeAction = null;
    this.boneByCanonical.clear();
    this.canonicalToBoneName.clear();
    this.targetTPoseFrames.clear();
    this.baseBoneScales.clear();
    this.basePresetMorphWeights = undefined;
    this.studioBodyMeshes = [];
    this.softTissueMeshes = [];
    this.softTissueEngine.reset();
    this.hasPrevFootSpread = false;
    this.currentModel = null;
    this.hasRestHips = false;

    if (this.surfaceBvh) {
      this.surfaceBvh.dispose();
      this.surfaceBvh = null;
    }
    this.collisionProxyMeshes = [];
    this.collisionProxyPairs = [];
    this.bodyProfile = null;
    this.surfaceDirty = true;
    this.restWaistAnchor = null;
    this.restBustAnchor = null;
    this.restCollarAnchor = null;
    this.restLeftThighAnchor = null;
    this.restLeftShinAnchor = null;
    this.restRightThighAnchor = null;
    this.restRightShinAnchor = null;
    this.restLeftArmAnchor = null;
    this.restLeftForeArmAnchor = null;
    this.restRightArmAnchor = null;
    this.restRightForeArmAnchor = null;

    if (this.skeletonHelper) {
      this.container.remove(this.skeletonHelper);
      this.skeletonHelper.geometry.dispose();
      if (Array.isArray(this.skeletonHelper.material)) {
        this.skeletonHelper.material.forEach(m => m.dispose());
      } else {
        this.skeletonHelper.material.dispose();
      }
      this.skeletonHelper = null;
    }

    if (this.currentRoot) {
      this.container.remove(this.currentRoot);
      this.currentRoot.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (m) m.dispose();
          }
        }
      });
      this.currentRoot = null;
    }
  }

  public async loadPreset(presetId: RiggedAvatarPresetId): Promise<RiggedAvatarRuntimeStatus> {
    this.presetId = presetId;
    this.lastError = null;

    if (presetId === 'dress-form') {
      this.loadSeq++;
      this.clearCurrentAvatar();
      this.loadedModelName = 'Tailor Dress Form';
      this.container.visible = false;
      return this.getStatus();
    }

    const meta = RIGGED_AVATAR_PRESETS.find(p => p.id === presetId);
    if (!meta || !meta.glbUrl) {
      this.lastError = `Unknown avatar preset: ${presetId}`;
      return this.getStatus();
    }

    return this.loadFromUrl(
      meta.glbUrl,
      meta.label,
      meta.targetHeightM,
      meta.facingYawRad,
      meta.bodyScaleXZ ?? [1, 1],
      true,
      meta.fallbackCdnUrl,
      meta
    );
  }

  public async loadCustomUrl(blobUrl: string, label: string): Promise<RiggedAvatarRuntimeStatus> {
    this.presetId = 'custom-glb';
    this.lastError = null;
    return this.loadFromUrl(blobUrl, label || 'Custom Rig', 1.71, 0, [1, 1], false, null, null);
  }

  private dermalNormalMap: THREE.CanvasTexture | null = null;
  private dermalRoughnessMap: THREE.CanvasTexture | null = null;
  private lastBodyTriangleCount = 0;

  private ensureDermalMicroMaps(): {
    readonly normalMap: THREE.CanvasTexture | null;
    readonly roughnessMap: THREE.CanvasTexture | null;
  } {
    if (this.dermalNormalMap && this.dermalRoughnessMap) {
      return { normalMap: this.dermalNormalMap, roughnessMap: this.dermalRoughnessMap };
    }
    if (typeof document === 'undefined') {
      return { normalMap: null, roughnessMap: null };
    }
    const size = 256;
    const normCanvas = document.createElement('canvas');
    normCanvas.width = size;
    normCanvas.height = size;
    const nCtx = normCanvas.getContext('2d');

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rCtx = roughCanvas.getContext('2d');

    if (nCtx && rCtx) {
      const nImg = nCtx.createImageData(size, size);
      const rImg = rCtx.createImageData(size, size);
      const heightField = new Float32Array(size * size);

      // Deterministic seamless dermal micro-pore + fine collagen grain height field
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x / size) * Math.PI * 2;
          const v = (y / size) * Math.PI * 2;
          const h1 = Math.sin(u * 11 + Math.cos(v * 9) * 1.4) * Math.cos(v * 13 + Math.sin(u * 7));
          const h2 = Math.sin(u * 27 - v * 23) * 0.45 + Math.cos(u * 37 + v * 31) * 0.35;
          const seed = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
          const grain = (seed - Math.floor(seed)) - 0.5;
          // Fine natural skin pores (subtle dimples)
          const pore = grain < -0.34 ? -0.65 : 0;
          heightField[y * size + x] = h1 * 0.22 + h2 * 0.18 + grain * 0.28 + pore * 0.35;
        }
      }

      for (let y = 0; y < size; y++) {
        const yUp = (y - 1 + size) % size;
        const yDn = (y + 1) % size;
        for (let x = 0; x < size; x++) {
          const xLt = (x - 1 + size) % size;
          const xRt = (x + 1) % size;
          const dX = (heightField[y * size + xRt] - heightField[y * size + xLt]) * 1.65;
          const dY = (heightField[yDn * size + x] - heightField[yUp * size + x]) * 1.65;
          const nx = -dX;
          const ny = -dY;
          const nz = 1.0;
          const len = Math.hypot(nx, ny, nz) || 1;
          const idx = (y * size + x) * 4;

          nImg.data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
          nImg.data[idx + 3] = 255;

          const rVal = Math.max(
            200,
            Math.min(242, Math.round(222 + heightField[y * size + x] * 22))
          );
          rImg.data[idx] = rVal;
          rImg.data[idx + 1] = rVal;
          rImg.data[idx + 2] = rVal;
          rImg.data[idx + 3] = 255;
        }
      }
      nCtx.putImageData(nImg, 0, 0);
      rCtx.putImageData(rImg, 0, 0);
    }

    const nTex = new THREE.CanvasTexture(normCanvas);
    nTex.wrapS = THREE.RepeatWrapping;
    nTex.wrapT = THREE.RepeatWrapping;
    nTex.repeat.set(14, 14);
    nTex.needsUpdate = true;

    const rTex = new THREE.CanvasTexture(roughCanvas);
    rTex.wrapS = THREE.RepeatWrapping;
    rTex.wrapT = THREE.RepeatWrapping;
    rTex.repeat.set(14, 14);
    rTex.needsUpdate = true;

    this.dermalNormalMap = nTex;
    this.dermalRoughnessMap = rTex;
    return { normalMap: nTex, roughnessMap: rTex };
  }

  public getTotalBodyTriangleCount(): number {
    return this.lastBodyTriangleCount;
  }

  private buildStudioMaterial(
    finishId: AvatarStudioFinishId,
    isJoint: boolean,
    origMaps?: {
      readonly map: THREE.Texture | null;
      readonly normalMap: THREE.Texture | null;
      readonly roughnessMap: THREE.Texture | null;
    }
  ): THREE.MeshPhysicalMaterial {
    const spec = AVATAR_STUDIO_FINISHES.find(f => f.id === finishId) ?? AVATAR_STUDIO_FINISHES[0];
    const useTex = Boolean(spec.useSkinTexture && origMaps?.map && !isJoint);
    const dermal = useTex ? this.ensureDermalMicroMaps() : { normalMap: null, roughnessMap: null };
    const mat = new THREE.MeshPhysicalMaterial({
      color: useTex ? spec.skinTintHex : isJoint ? spec.jointHex : spec.bodyHex,
      map: useTex ? origMaps?.map ?? null : null,
      normalMap: origMaps?.normalMap ?? (useTex ? dermal.normalMap : null),
      normalScale: new THREE.Vector2(
        origMaps?.normalMap ? 0.34 : 0.14,
        origMaps?.normalMap ? 0.34 : 0.14
      ),
      roughnessMap: useTex ? origMaps?.roughnessMap ?? dermal.roughnessMap : null,
      roughness: useTex
        ? Math.max(0.48, Math.min(0.60, spec.roughness - 0.04))
        : isJoint
          ? Math.max(0.28, spec.roughness - 0.08)
          : spec.roughness,
      metalness: useTex ? 0.0 : isJoint ? Math.min(0.6, spec.metalness + 0.25) : spec.metalness,
      clearcoat: useTex ? 0.11 : spec.clearcoat,
      clearcoatRoughness: useTex ? 0.46 : 0.42,
      sheen: useTex ? 0.24 : spec.sheen,
      sheenColor: new THREE.Color(useTex ? '#E09278' : '#FFFFFF'),
      sheenRoughness: useTex ? 0.62 : 0.72,
      envMapIntensity: useTex ? 0.36 : 0.82
    });
    if (!isJoint) {
      installReactiveSkinShader(mat, this.reactiveSkinUniforms);
    }
    return mat;
  }

  public setStudioFinish(finishId: AvatarStudioFinishId): void {
    this.studioFinish = finishId;
    if (this.studioBodyMeshes.length === 0) return;
    for (const entry of this.studioBodyMeshes) {
      const nextMat = this.buildStudioMaterial(finishId, entry.isJoint, {
        map: entry.origMap,
        normalMap: entry.origNormalMap,
        roughnessMap: entry.origRoughnessMap
      });
      const oldMats = Array.isArray(entry.mesh.material)
        ? entry.mesh.material
        : [entry.mesh.material];
      for (const m of oldMats) {
        if (m && m !== nextMat) m.dispose();
      }
      entry.mesh.material = nextMat;
      if (!entry.isJoint && !entry.mesh.customDepthMaterial) {
        entry.mesh.customDepthMaterial = createReactiveSkinDepthMaterial(this.reactiveSkinUniforms);
      }
    }
  }

  private applyMorphWeightsToObject(
    root: THREE.Object3D,
    weights?: Readonly<Record<string, number>>
  ): void {
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.morphTargetInfluences) return;
      // MakeHuman/MPFB GLBs ship with default mesh.weights = [1, 1, ..., 1] across all 92 morph targets.
      // Always reset every morph target influence to 0 before applying the active preset's clean weights!
      mesh.morphTargetInfluences.fill(0);
      if (!weights || !mesh.morphTargetDictionary) return;
      for (const [key, val] of Object.entries(weights)) {
        const idx = mesh.morphTargetDictionary[key];
        if (idx !== undefined && idx >= 0 && idx < mesh.morphTargetInfluences.length) {
          mesh.morphTargetInfluences[idx] = val;
        }
      }
    });
  }

  private attachHairToBaseSkeleton(
    baseModel: THREE.Object3D,
    hairScene: THREE.Object3D,
    presetMeta: RiggedAvatarPresetMeta | null
  ): void {
    let baseSkinned: THREE.SkinnedMesh | null = null;
    baseModel.traverse(obj => {
      if (!baseSkinned && (obj as THREE.SkinnedMesh).isSkinnedMesh) {
        baseSkinned = obj as THREE.SkinnedMesh;
      }
    });
    if (!baseSkinned) return;
    const targetSkinned: THREE.SkinnedMesh = baseSkinned;
    const baseBonesByName = new Map<string, THREE.Bone>();
    const baseBonesByCanonical = new Map<string, THREE.Bone>();
    for (const b of targetSkinned.skeleton.bones) {
      baseBonesByName.set(b.name, b);
      const can = canonicalizeBoneName(b.name);
      if (!baseBonesByCanonical.has(can)) baseBonesByCanonical.set(can, b);
    }

    const hairMeshes: THREE.SkinnedMesh[] = [];
    hairScene.traverse(obj => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        hairMeshes.push(obj as THREE.SkinnedMesh);
      }
    });

    const hairParent = targetSkinned.parent ?? baseModel;
    const tintColor = presetMeta?.hairColorHex ? new THREE.Color(presetMeta.hairColorHex) : null;

    for (const hairMesh of hairMeshes) {
      this.applyMorphWeightsToObject(hairMesh, presetMeta?.morphWeights);
      const origBones = hairMesh.skeleton?.bones ?? [];
      const remappedBones: THREE.Bone[] = origBones.map(hb => {
        return (
          baseBonesByName.get(hb.name) ??
          baseBonesByCanonical.get(canonicalizeBoneName(hb.name)) ??
          targetSkinned.skeleton.bones[0]
        );
      });
      const remappedInverses = hairMesh.skeleton.boneInverses.map(inv => inv.clone());
      const newSkel = new THREE.Skeleton(remappedBones, remappedInverses);

      hairMesh.position.copy(targetSkinned.position);
      hairMesh.quaternion.copy(targetSkinned.quaternion);
      hairMesh.scale.copy(targetSkinned.scale);
      hairMesh.castShadow = true;
      hairMesh.receiveShadow = true;
      hairMesh.frustumCulled = false;

      const mats = Array.isArray(hairMesh.material) ? hairMesh.material : [hairMesh.material];
      const upgradedMats: THREE.Material[] = [];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (std && 'color' in std) {
          const hairPhys = new THREE.MeshPhysicalMaterial({
            color: tintColor ? tintColor.clone() : std.color.clone(),
            map: std.map ?? null,
            normalMap: std.normalMap ?? null,
            alphaMap: std.alphaMap ?? null,
            transparent: std.transparent,
            opacity: std.opacity,
            alphaTest: Math.max(std.alphaTest ?? 0, 0.25),
            roughness: 0.48,
            metalness: 0.04,
            sheen: 0.42,
            sheenColor: tintColor ? tintColor.clone().lerp(new THREE.Color('#FFE8D4'), 0.45) : new THREE.Color('#D6C0AE'),
            sheenRoughness: 0.42,
            clearcoat: 0.14,
            clearcoatRoughness: 0.36,
            side: THREE.DoubleSide,
            envMapIntensity: 0.85
          });
          std.dispose();
          upgradedMats.push(hairPhys);
        } else {
          upgradedMats.push(m);
        }
      }
      hairMesh.material = Array.isArray(hairMesh.material) ? upgradedMats : upgradedMats[0];

      hairParent.add(hairMesh);
      hairMesh.bind(newSkel, targetSkinned.bindMatrix);
    }
  }

  private async loadFromUrl(
    primaryUrl: string,
    label: string,
    targetHeightM: number,
    facingYawRad: number,
    bodyScaleXZ: readonly [number, number],
    applyUnclothedStudioFinish: boolean,
    fallbackUrl: string | null,
    presetMeta: RiggedAvatarPresetMeta | null
  ): Promise<RiggedAvatarRuntimeStatus> {
    const seq = ++this.loadSeq;
    try {
      const [gltf, hairGltf] = await Promise.all([
        this.loadGltfWithFallback(primaryUrl, fallbackUrl),
        presetMeta?.hairGlbUrl
          ? this.loader.loadAsync(presetMeta.hairGlbUrl).catch(() => null)
          : Promise.resolve(null),
        this.ensureMotionBankLoaded()
      ]);

      if (seq !== this.loadSeq) {
        return this.getStatus();
      }

      this.clearCurrentAvatar();
      this.loadedModelName = label;
      this.container.visible = true;

      const model = gltf.scene;
      model.name = `rigged-avatar-${this.presetId}`;
      this.currentModel = model;

      // Apply anatomical morph targets (female/male/runway/athletic) before scanning & binding
      this.basePresetMorphWeights = presetMeta?.morphWeights;
      this.applyMorphWeightsToObject(model, presetMeta?.morphWeights);

      // Attach matching CC0 hair directly onto the base skeleton
      if (hairGltf?.scene) {
        this.attachHairToBaseSkeleton(model, hairGltf.scene, presetMeta);
      }

      // 1. Collect skeleton bones, upgrade body meshes to 4x high-poly smooth geometry,
      //    and configure realistic human PBR skin / glossy wet eyes / realistic hair
      const canonicalToBoneName = new Map<string, string>();
      this.canonicalToBoneName = canonicalToBoneName;
      let bodyTrisTotal = 0;
      const pendingProxies: Array<{
        readonly parent: THREE.Object3D;
        readonly visual: THREE.SkinnedMesh;
        readonly proxy: THREE.SkinnedMesh;
      }> = [];

      model.traverse(obj => {
        if ((obj as THREE.Bone).isBone) {
          const bone = obj as THREE.Bone;
          const canonical = canonicalizeBoneName(bone.name);
          if (!this.boneByCanonical.has(canonical)) {
            this.boneByCanonical.set(canonical, bone);
            canonicalToBoneName.set(canonical, bone.name);
          }
        }
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const isAccessory = isNonBodyAccessoryMeshName(mesh.name);

          // High-poly 1-level PN-curvature-smoothed subdivision on human body meshes (4x triangles!)
          // Preserves UVs, skin weights, and all 92 MakeHuman morph targets 1:1.
          // Simultaneously retains the 1x base-poly geometry on a hidden SkinnedMesh proxy sharing the
          // EXACT same live skeleton & morphTargetInfluences array so AvatarSurfaceBVH runs 4x faster!
          if (!isAccessory && mesh.geometry) {
            const origGeo = mesh.geometry;
            const sub = subdivideSkinnedBufferGeometry(origGeo, {
              smoothStrength: 0.56,
              maxSourceTriangles: 26000
            });
            if (sub.subdivided) {
              mesh.geometry = sub.geometry;
              const skinned = mesh as THREE.SkinnedMesh;
              if (skinned.isSkinnedMesh && skinned.skeleton && skinned.parent) {
                const proxy = new THREE.SkinnedMesh(origGeo, mesh.material);
                proxy.name = `${mesh.name}_bvh_proxy`;
                proxy.position.copy(skinned.position);
                proxy.quaternion.copy(skinned.quaternion);
                proxy.scale.copy(skinned.scale);
                proxy.bind(skinned.skeleton, skinned.bindMatrix.clone());
                proxy.morphTargetDictionary = skinned.morphTargetDictionary;
                proxy.morphTargetInfluences = skinned.morphTargetInfluences;
                proxy.visible = false;
                proxy.castShadow = false;
                proxy.receiveShadow = false;
                proxy.frustumCulled = false;
                pendingProxies.push({ parent: skinned.parent, visual: skinned, proxy });
              } else {
                origGeo.dispose();
              }
            }
            bodyTrisTotal += sub.outputTriangles;
          }

          mesh.castShadow = !/eyelash|cornea|iris|eye/i.test(mesh.name);
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.userData = {
            ...mesh.userData,
            avatarZoneId: 'torso',
            avatarZoneLabel: `${label} Studio Avatar`
          };

          if (applyUnclothedStudioFinish && !isAccessory) {
            const firstMat = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            const origMatName = firstMat?.name ?? '';
            const isJoint = /joint/i.test(origMatName) || /joint/i.test(mesh.name);
            const origMap = firstMat?.map ?? null;
            const origNormalMap = firstMat?.normalMap ?? null;
            const origRoughnessMap = firstMat?.roughnessMap ?? null;

            const nextMat = this.buildStudioMaterial(this.studioFinish, isJoint, {
              map: origMap,
              normalMap: origNormalMap,
              roughnessMap: origRoughnessMap
            });
            const oldMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of oldMats) {
              if (m && m !== nextMat) m.dispose();
            }
            mesh.material = nextMat;
            if (!isJoint) {
              mesh.customDepthMaterial = createReactiveSkinDepthMaterial(this.reactiveSkinUniforms);
            }
            this.studioBodyMeshes.push({
              mesh,
              isJoint,
              origMap,
              origNormalMap,
              origRoughnessMap
            });
          } else {
            const isEyeMesh = /cornea|iris|eye/i.test(mesh.name) && !/eyebrow|eyelash/i.test(mesh.name);
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              if (mat && 'envMapIntensity' in mat) {
                const stdMat = mat as THREE.MeshStandardMaterial;
                stdMat.envMapIntensity = isEyeMesh ? 1.25 : 0.85;
                if (isEyeMesh) {
                  stdMat.roughness = 0.08;
                  stdMat.metalness = 0.04;
                }
              }
            }
          }
        }
      });
      for (const entry of pendingProxies) {
        entry.parent.add(entry.proxy);
        this.collisionProxyMeshes.push(entry.proxy);
        this.collisionProxyPairs.push({ visual: entry.visual, proxy: entry.proxy });
      }
      this.lastBodyTriangleCount = bodyTrisTotal;

      // 2. Apply facing yaw & auto-normalize height + anatomical silhouette proportions so feet rest flush at y = 0
      const wrapper = new THREE.Group();
      wrapper.name = 'rigged-avatar-normalized-wrapper';
      model.rotation.y = facingYawRad;
      wrapper.add(model);
      wrapper.updateMatrixWorld(true);

      this.targetTPoseFrames = captureCanonicalTPoseFrames(model, this.boneByCanonical);

      _box3.setFromObject(wrapper);
      const { scale, offsetY } = computeAvatarNormalizationTransform(
        _box3.min.y,
        _box3.max.y,
        targetHeightM
      );
      wrapper.scale.set(scale * bodyScaleXZ[0], scale, scale * bodyScaleXZ[1]);
      this.baseWrapperScale.copy(wrapper.scale);
      for (const [can, bone] of this.boneByCanonical.entries()) {
        this.baseBoneScales.set(can, bone.scale.clone());
      }
      wrapper.updateMatrixWorld(true);
      _box3.setFromObject(wrapper);
      _box3.getCenter(_boxCenter);
      wrapper.position.set(-_boxCenter.x, -_box3.min.y, -_boxCenter.z);
      if (!Number.isFinite(wrapper.position.y)) {
        wrapper.position.set(0, offsetY, 0);
      }

      this.currentRoot = wrapper;
      this.container.add(wrapper);
      this.applyBodyMorphOverride(false);

      // 3. Build glowing X-Ray SkeletonHelper
      const skelHelper = new THREE.SkeletonHelper(model);
      const helperMat = skelHelper.material as THREE.LineBasicMaterial;
      helperMat.color.set('#0EA5E9');
      helperMat.depthTest = false;
      helperMat.transparent = true;
      helperMat.opacity = 0.85;
      skelHelper.renderOrder = 15;
      skelHelper.visible = this.showSkeleton;
      this.skeletonHelper = skelHelper;
      this.container.add(skelHelper);

      // 4. Build AnimationMixer and map native / conjugated T-pose clips cleanly
      this.mixer = new THREE.AnimationMixer(model);
      const nativeClips = gltf.animations ?? [];

      const proceduralClipBuilders: Readonly<
        Partial<
          Record<
            AvatarMotionClipId,
            (
              boneMap: ReadonlyMap<string, string>,
              restFrames?: ReadonlyMap<string, BoneRestFrame>
            ) => THREE.AnimationClip | null
          >
        >
      > = {
        idle: buildProceduralNaturalStanceClip,
        'editorial-pose': buildProceduralEditorialPoseClip,
        'hip-shift': buildProceduralHipShiftClip,
        'showcase-stance': buildProceduralShowcaseStanceClip,
        'runway-turn': buildProceduralRunwayTurnClip,
        'runway-stop-pose': buildProceduralRunwayStopPoseClip,
        'atelier-turn': buildProceduralAtelierTurnClip,
        'hand-on-hip': buildProceduralHandOnHipClip,
        'over-shoulder': buildProceduralOverShoulderClip,
        'coat-drape-stance': buildProceduralCoatDrapeStanceClip,
        'hem-sway-check': buildProceduralHemSwayCheckClip,
        seated: buildProceduralSeatedClip,
        'arm-stretch': buildProceduralArmStretchClip
      };

      for (const motion of AVATAR_MOTION_CATALOG) {
        const procBuilder = proceduralClipBuilders[motion.id];
        if (procBuilder) {
          const procClip = procBuilder(canonicalToBoneName, this.targetTPoseFrames);
          if (procClip) {
            const action = this.mixer.clipAction(procClip);
            action.loop = THREE.LoopRepeat;
            this.actions.set(motion.id, action);
          }
          continue;
        }

        if (motion.id === 't-pose') {
          const restPoseClip = buildRestPoseClip(this.targetTPoseFrames);
          if (restPoseClip) {
            const action = this.mixer.clipAction(restPoseClip);
            action.loop = THREE.LoopRepeat;
            this.actions.set('t-pose', action);
          }
          continue;
        }

        // Priority 1: Preloaded realistic human mocap GLB donor (e.g. idle.glb, catwalk.glb)
        const preloadedDonor = motion.animationGlbUrl
          ? this.cachedAnimDonors.get(motion.animationGlbUrl)
          : undefined;
        if (preloadedDonor) {
          const retargeted = retargetAnimationClipForSkeleton(
            preloadedDonor.clip,
            canonicalToBoneName,
            `retargeted-${motion.id}`,
            {
              rotationOnly: true,
              sourceRestFrames: preloadedDonor.restFrames,
              targetRestFrames: this.targetTPoseFrames
            }
          );
          if (retargeted) {
            const action = this.mixer.clipAction(retargeted);
            action.loop = THREE.LoopRepeat;
            this.actions.set(motion.id, action);
            continue;
          }
        }

        // Priority 2: Bundled clip directly inside this GLB file
        const bundled = nativeClips.find(c =>
          motion.candidateNames.some(cand => c.name.toLowerCase() === cand.toLowerCase())
        );
        if (bundled) {
          const action = this.mixer.clipAction(bundled);
          action.loop = THREE.LoopRepeat;
          this.actions.set(motion.id, action);
          continue;
        }

        // Priority 3: Xbot Mixamo donor fallback
        const donor = this.mixamoBank?.clips.get(motion.id);
        if (donor) {
          const retargeted = retargetAnimationClipForSkeleton(
            donor,
            canonicalToBoneName,
            `retargeted-${motion.id}`,
            {
              rotationOnly: true,
              sourceRestFrames: this.mixamoBank?.restFrames,
              targetRestFrames: this.targetTPoseFrames
            }
          );
          if (retargeted) {
            const action = this.mixer.clipAction(retargeted);
            action.loop = THREE.LoopRepeat;
            this.actions.set(motion.id, action);
            continue;
          }
        }
      }

      // 5. Start active clip smoothly (or fallback to Idle)
      const startClip: AvatarMotionClipId = this.actions.has(this.activeClipId)
        ? this.activeClipId
        : this.actions.has('idle')
          ? 'idle'
          : (Array.from(this.actions.keys())[0] ?? 'idle');
      this.activeClipId = startClip;
      const startAction = this.actions.get(startClip);
      if (startAction) {
        startAction.reset().play();
        this.activeAction = startAction;
        this.mixer.update(0.016);
      }

      // Snapshot clean standing rest pose so later body-measurement morphs while walking
      // always ground feet, scan body profile, and capture rest anchors in true standing stance!
      this.canonicalRestPose.clear();
      this.boneByCanonical.forEach((bone, canonical) => {
        this.canonicalRestPose.set(canonical, {
          pos: bone.position.clone(),
          quat: bone.quaternion.clone()
        });
      });

      // 6. Re-ground feet after initial pose frame is applied & capture rest Hips/Chest world orientation
      wrapper.updateMatrixWorld(true);
      _box3.setFromObject(wrapper);
      if (Number.isFinite(_box3.min.y)) {
        wrapper.position.y -= _box3.min.y;
      }
      wrapper.updateMatrixWorld(true);
      const hipsBone = this.boneByCanonical.get('Hips');
      if (hipsBone) {
        hipsBone.getWorldPosition(this.restHipsWorld);
        hipsBone.getWorldQuaternion(_hipsQuat);
        _hipsEuler.setFromQuaternion(_hipsQuat, 'YXZ');
        this.restHipsYaw = _hipsEuler.y;
        this.hasRestHips = true;
      }
      const chestBone = this.boneByCanonical.get('Spine2') ?? this.boneByCanonical.get('Spine1');
      if (chestBone) {
        chestBone.getWorldQuaternion(_chestQuat);
        _chestEuler.setFromQuaternion(_chestQuat, 'YXZ');
        this.restChestYaw = _chestEuler.y;
      } else {
        this.restChestYaw = this.restHipsYaw;
      }

      // 7. Capture exact 3D rest bone anchors + build three-mesh-bvh surface scanner & body profile
      const captureAnchor = (bone: THREE.Bone | undefined): RestBoneAnchor | null => {
        if (!bone) return null;
        const restPos = new THREE.Vector3();
        const restQuat = new THREE.Quaternion();
        bone.getWorldPosition(restPos);
        bone.getWorldQuaternion(restQuat);
        return { bone, restPos, restQuat: restQuat.normalize() };
      };
      this.restWaistAnchor = captureAnchor(hipsBone ?? this.boneByCanonical.get('Spine'));
      this.restBustAnchor = captureAnchor(chestBone ?? hipsBone);
      this.restCollarAnchor = captureAnchor(this.boneByCanonical.get('Neck') ?? chestBone ?? hipsBone);
      this.restLeftThighAnchor = captureAnchor(this.boneByCanonical.get('LeftUpLeg'));
      this.restLeftShinAnchor = captureAnchor(this.boneByCanonical.get('LeftLeg'));
      this.restRightThighAnchor = captureAnchor(this.boneByCanonical.get('RightUpLeg'));
      this.restRightShinAnchor = captureAnchor(this.boneByCanonical.get('RightLeg'));
      this.restLeftArmAnchor = captureAnchor(this.boneByCanonical.get('LeftArm'));
      this.restLeftForeArmAnchor = captureAnchor(this.boneByCanonical.get('LeftForeArm'));
      this.restRightArmAnchor = captureAnchor(this.boneByCanonical.get('RightArm'));
      this.restRightForeArmAnchor = captureAnchor(this.boneByCanonical.get('RightForeArm'));

      // 7b. Install procedural soft-tissue morph targets (hips + lower hips/glutes + fallback bust)
      //     BEFORE creating AvatarSurfaceBVH so GPU visual mesh & CPU BVH collider share them 1:1!
      this.installSoftTissueMorphsOnBodyMeshes(wrapper);

      try {
        // Temporarily lift arms outward (+54 deg) during the 4ms anatomical body scan so hanging
        // hands/forearms beside the waist and hips NEVER contaminate the garment contour profile.
        const armBones = ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm']
          .map(name => this.boneByCanonical.get(name))
          .filter((b): b is THREE.Bone => Boolean(b));
        const savedArmQuats = armBones.map(b => b.quaternion.clone());
        const deg = Math.PI / 180;
        const leftArm = this.boneByCanonical.get('LeftArm');
        const rightArm = this.boneByCanonical.get('RightArm');
        if (leftArm) this.applyWorldSpaceJointOffset(leftArm, 0, 0, 54 * deg);
        if (rightArm) this.applyWorldSpaceJointOffset(rightArm, 0, 0, -54 * deg);
        wrapper.updateMatrixWorld(true);

        this.surfaceBvh = new AvatarSurfaceBVH(
          wrapper,
          this.collisionProxyMeshes.length > 0 ? this.collisionProxyMeshes : undefined
        );
        this.surfaceBvh.setSkinDisplacementEvaluator((x, y, z) =>
          this.reactiveBiophysics.evaluateTotalSkinDisplacementM(x, y, z)
        );
        const scannedProfile = this.surfaceBvh.scanBodyProfile(
          `${this.presetId}:${label}`,
          this.boneByCanonical
        );
        this.calibratedCapsules = this.surfaceBvh.calibrateAnatomicalCapsules(this.boneByCanonical);
        this.hasPrevPelvis = false;

        // Immediately restore exact animated Idle pose and refit the live BVH surface
        for (let i = 0; i < armBones.length; i++) {
          armBones[i].quaternion.copy(savedArmQuats[i]);
        }
        wrapper.updateMatrixWorld(true);

        // Measure exact morphed visual arm centerlines & perpendicular radii from SkinnedMesh.getVertexPosition
        // so female/runway/athletic morph targets never leave sleeves or arm colliders offset from visible arms!
        const measuredArms = this.measureMorphedArmSegments(wrapper);
        if (measuredArms.size > 0) {
          this.calibratedCapsules = this.calibratedCapsules.map(spec => {
            const m = measuredArms.get(`${spec.boneA}->${spec.boneB}`);
            if (!m) return spec;
            return {
              ...spec,
              radiusA: m.radiusA,
              radiusB: m.radiusB,
              localOffsetA: m.localOffsetA,
              localOffsetB: m.localOffsetB
            };
          });
        }

        // Update BVH surface in restored standing rest pose BEFORE measuring exterior leg skin cross-sections
        this.surfaceBvh.updateAnimatedSurface(
          this.hasRestHips
            ? [this.restHipsWorld.x, this.restHipsWorld.y, this.restHipsWorld.z]
            : undefined
        );
        const measuredLegs = this.surfaceBvh.measureExteriorLegSegments(this.boneByCanonical);

        // Capture exact rest-pose limb segment axes in the restored Idle pose (matches rest*Anchor quaternions 1:1)
        const findCapRadii = (
          bA: string,
          bB: string,
          fbA: number,
          fbB: number
        ): readonly [number, number] => {
          const hit = this.calibratedCapsules.find(c => c.boneA === bA && c.boneB === bB);
          return hit ? [hit.radiusA, hit.radiusB] : [fbA, fbB];
        };
        const buildRestSeg = (
          bA: string,
          bB: string,
          fbPtA: readonly [number, number, number],
          fbPtB: readonly [number, number, number],
          fbRadA: number,
          fbRadB: number
        ) => {
          const measured = measuredArms.get(`${bA}->${bB}`);
          if (measured) {
            return {
              a: measured.visualA,
              b: measured.visualB,
              radiusA: measured.radiusA,
              radiusB: measured.radiusB
            };
          }
          const measuredLeg = measuredLegs.get(`${bA}->${bB}`);
          if (measuredLeg) {
            return measuredLeg;
          }
          const boneA = this.boneByCanonical.get(bA);
          const boneB = this.boneByCanonical.get(bB);
          const [radiusA, radiusB] = findCapRadii(bA, bB, fbRadA, fbRadB);
          if (boneA && boneB) {
            boneA.getWorldPosition(_vecA);
            boneB.getWorldPosition(_vecB);
            if (Number.isFinite(_vecA.x) && Number.isFinite(_vecB.x) && _vecA.distanceToSquared(_vecB) > 0.002) {
              return {
                a: [_vecA.x, _vecA.y, _vecA.z] as const,
                b: [_vecB.x, _vecB.y, _vecB.z] as const,
                radiusA,
                radiusB
              };
            }
          }
          return { a: fbPtA, b: fbPtB, radiusA, radiusB };
        };

        const shW = scannedProfile.shoulderHalfWidthM;
        const limbSegments = {
          leftThigh: buildRestSeg('LeftUpLeg', 'LeftLeg', [0.09, scannedProfile.hipY, 0], [0.09, scannedProfile.kneeY, 0], 0.082, 0.068),
          leftShin: buildRestSeg('LeftLeg', 'LeftFoot', [0.09, scannedProfile.kneeY, 0], [0.09, scannedProfile.ankleY, 0], 0.066, 0.046),
          rightThigh: buildRestSeg('RightUpLeg', 'RightLeg', [-0.09, scannedProfile.hipY, 0], [-0.09, scannedProfile.kneeY, 0], 0.082, 0.068),
          rightShin: buildRestSeg('RightLeg', 'RightFoot', [-0.09, scannedProfile.kneeY, 0], [-0.09, scannedProfile.ankleY, 0], 0.066, 0.046),
          leftArm: buildRestSeg('LeftArm', 'LeftForeArm', [shW, scannedProfile.collarY - 0.03, 0], [shW + 0.08, scannedProfile.waistY + 0.08, 0], 0.048, 0.042),
          leftForeArm: buildRestSeg('LeftForeArm', 'LeftHand', [shW + 0.08, scannedProfile.waistY + 0.08, 0], [shW + 0.12, scannedProfile.hipY - 0.03, 0.03], 0.041, 0.030),
          rightArm: buildRestSeg('RightArm', 'RightForeArm', [-shW, scannedProfile.collarY - 0.03, 0], [-(shW + 0.08), scannedProfile.waistY + 0.08, 0], 0.048, 0.042),
          rightForeArm: buildRestSeg('RightForeArm', 'RightHand', [-(shW + 0.08), scannedProfile.waistY + 0.08, 0], [-(shW + 0.12), scannedProfile.hipY - 0.03, 0.03], 0.041, 0.030)
        };
        this.bodyProfile = { ...scannedProfile, limbSegments };

        this.surfaceBvh.updateAnimatedSurface(
          this.hasRestHips
            ? [this.restHipsWorld.x, this.restHipsWorld.y, this.restHipsWorld.z]
            : undefined
        );
        this.surfaceBvh.resetVelocityHistory();
        this.surfaceDirty = false;
      } catch {
        this.surfaceBvh = null;
        this.bodyProfile = null;
        this.calibratedCapsules = [];
      }

      return this.getStatus();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to load rigged GLB avatar';
      return this.getStatus();
    }
  }

  /**
   * Samples the actual morphed + skinned body SkinnedMeshes (`getVertexPosition`) in the restored
   * Idle pose to compute the TRUE visual arm centerline & perpendicular skin radius for upper/lower arms.
   * Eliminates morph-target bone offset (e.g., MakeHuman/MPFB female/runway morphs narrowing shoulders/arms
   * relative to neutral skeleton bones) so sleeves & arm colliders wrap 100% coaxially around visible skin!
   */
  private measureMorphedArmSegments(
    root: THREE.Object3D
  ): Map<
    string,
    {
      readonly visualA: readonly [number, number, number];
      readonly visualB: readonly [number, number, number];
      readonly radiusA: number;
      readonly radiusB: number;
      readonly localOffsetA: readonly [number, number, number];
      readonly localOffsetB: readonly [number, number, number];
    }
  > {
    const results = new Map<
      string,
      {
        readonly visualA: readonly [number, number, number];
        readonly visualB: readonly [number, number, number];
        readonly radiusA: number;
        readonly radiusB: number;
        readonly localOffsetA: readonly [number, number, number];
        readonly localOffsetB: readonly [number, number, number];
      }
    >();

    const skinnedMeshes: THREE.SkinnedMesh[] = [];
    root.traverseVisible(obj => {
      const sm = obj as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh && sm.skeleton && !isNonBodyAccessoryMeshName(sm.name)) {
        sm.skeleton.update();
        skinnedMeshes.push(sm);
      }
    });
    if (skinnedMeshes.length === 0) return results;

    interface ArmSpec {
      readonly boneA: string;
      readonly boneB: string;
      readonly minR: number;
      readonly maxR: number;
    }
    const pairs: readonly ArmSpec[] = [
      { boneA: 'LeftArm', boneB: 'LeftForeArm', minR: 0.030, maxR: 0.068 },
      { boneA: 'LeftForeArm', boneB: 'LeftHand', minR: 0.024, maxR: 0.056 },
      { boneA: 'RightArm', boneB: 'RightForeArm', minR: 0.030, maxR: 0.068 },
      { boneA: 'RightForeArm', boneB: 'RightHand', minR: 0.024, maxR: 0.056 }
    ];

    interface RawMeasure {
      readonly bonePosA: THREE.Vector3;
      readonly bonePosB: THREE.Vector3;
      readonly quatA: THREE.Quaternion;
      readonly quatB: THREE.Quaternion;
      visualA: THREE.Vector3;
      visualB: THREE.Vector3;
      readonly proxPts: THREE.Vector3[];
      readonly distPts: THREE.Vector3[];
      readonly minR: number;
      readonly maxR: number;
    }
    const rawMap = new Map<string, RawMeasure>();

    const tmpV = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const rel = new THREE.Vector3();

    for (const pair of pairs) {
      const bA = this.boneByCanonical.get(pair.boneA);
      const bB = this.boneByCanonical.get(pair.boneB);
      if (!bA || !bB) continue;

      const bonePosA = new THREE.Vector3();
      const bonePosB = new THREE.Vector3();
      const quatA = new THREE.Quaternion();
      const quatB = new THREE.Quaternion();
      bA.getWorldPosition(bonePosA);
      bB.getWorldPosition(bonePosB);
      bA.getWorldQuaternion(quatA).normalize();
      bB.getWorldQuaternion(quatB).normalize();

      ab.subVectors(bonePosB, bonePosA);
      const abLenSq = ab.lengthSq();
      if (abLenSq < 0.008) continue;

      let pSumX = 0, pSumY = 0, pSumZ = 0, pCnt = 0;
      let dSumX = 0, dSumY = 0, dSumZ = 0, dCnt = 0;
      const proxPts: THREE.Vector3[] = [];
      const distPts: THREE.Vector3[] = [];

      for (const sm of skinnedMeshes) {
        const posAttr = sm.geometry?.attributes?.position;
        const skinIdx = sm.geometry?.attributes?.skinIndex;
        const skinW = sm.geometry?.attributes?.skinWeight;
        if (!posAttr || !skinIdx || !skinW) continue;

        const matchFlags = new Uint8Array(sm.skeleton.bones.length);
        let anyMatch = false;
        for (let bi = 0; bi < sm.skeleton.bones.length; bi++) {
          const can = canonicalizeBoneName(sm.skeleton.bones[bi]?.name ?? '');
          if (can === pair.boneA || can === pair.boneB) {
            matchFlags[bi] = 1;
            anyMatch = true;
          }
        }
        if (!anyMatch) continue;

        const count = posAttr.count;
        for (let vi = 0; vi < count; vi++) {
          let w = 0;
          const i0 = Math.round(skinIdx.getX(vi));
          const i1 = Math.round(skinIdx.getY(vi));
          const i2 = Math.round(skinIdx.getZ(vi));
          const i3 = Math.round(skinIdx.getW(vi));
          if (i0 >= 0 && i0 < matchFlags.length && matchFlags[i0]) w += skinW.getX(vi);
          if (i1 >= 0 && i1 < matchFlags.length && matchFlags[i1]) w += skinW.getY(vi);
          if (i2 >= 0 && i2 < matchFlags.length && matchFlags[i2]) w += skinW.getZ(vi);
          if (i3 >= 0 && i3 < matchFlags.length && matchFlags[i3]) w += skinW.getW(vi);
          if (w < 0.4) continue;

          sm.getVertexPosition(vi, tmpV);
          tmpV.applyMatrix4(sm.matrixWorld);

          rel.subVectors(tmpV, bonePosA);
          const t = rel.dot(ab) / abLenSq;
          if (t >= 0.14 && t <= 0.44) {
            const px = tmpV.x - (bonePosA.x + ab.x * t);
            const py = tmpV.y - (bonePosA.y + ab.y * t);
            const pz = tmpV.z - (bonePosA.z + ab.z * t);
            if (px * px + py * py + pz * pz < 0.018) {
              pSumX += px;
              pSumY += py;
              pSumZ += pz;
              pCnt++;
              proxPts.push(tmpV.clone());
            }
          } else if (t >= 0.56 && t <= 0.86) {
            const dx = tmpV.x - (bonePosA.x + ab.x * t);
            const dy = tmpV.y - (bonePosA.y + ab.y * t);
            const dz = tmpV.z - (bonePosA.z + ab.z * t);
            if (dx * dx + dy * dy + dz * dz < 0.018) {
              dSumX += dx;
              dSumY += dy;
              dSumZ += dz;
              dCnt++;
              distPts.push(tmpV.clone());
            }
          }
        }
      }

      if (pCnt >= 8 && dCnt >= 8) {
        const offA = new THREE.Vector3(pSumX / pCnt, pSumY / pCnt, pSumZ / pCnt);
        const offB = new THREE.Vector3(dSumX / dCnt, dSumY / dCnt, dSumZ / dCnt);
        if (offA.length() > 0.075) offA.setLength(0.075);
        if (offB.length() > 0.075) offB.setLength(0.075);

        rawMap.set(`${pair.boneA}->${pair.boneB}`, {
          bonePosA,
          bonePosB,
          quatA,
          quatB,
          visualA: bonePosA.clone().add(offA),
          visualB: bonePosB.clone().add(offB),
          proxPts,
          distPts,
          minR: pair.minR,
          maxR: pair.maxR
        });
      }
    }

    // Enforce exact C0 continuity at left & right elbows so upper-arm and forearm join seamlessly!
    for (const [upperKey, lowerKey] of [
      ['LeftArm->LeftForeArm', 'LeftForeArm->LeftHand'],
      ['RightArm->RightForeArm', 'RightForeArm->RightHand']
    ] as const) {
      const up = rawMap.get(upperKey);
      const lo = rawMap.get(lowerKey);
      if (up && lo) {
        const elbowMid = up.visualB.clone().add(lo.visualA).multiplyScalar(0.5);
        up.visualB.copy(elbowMid);
        lo.visualA.copy(elbowMid);
      }
    }

    const computeP90Radius = (
      pts: readonly THREE.Vector3[],
      segA: THREE.Vector3,
      segB: THREE.Vector3,
      minR: number,
      maxR: number
    ): number => {
      const axis = segB.clone().sub(segA);
      const lenSq = Math.max(1e-6, axis.lengthSq());
      const dists: number[] = [];
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const t = Math.max(
          0,
          Math.min(
            1,
            ((p.x - segA.x) * axis.x + (p.y - segA.y) * axis.y + (p.z - segA.z) * axis.z) / lenSq
          )
        );
        const qx = segA.x + axis.x * t;
        const qy = segA.y + axis.y * t;
        const qz = segA.z + axis.z * t;
        dists.push(Math.hypot(p.x - qx, p.y - qy, p.z - qz));
      }
      dists.sort((x, y) => x - y);
      const p78 = dists[Math.min(dists.length - 1, Math.floor(dists.length * 0.78))] ?? minR;
      return Math.max(minR, Math.min(maxR, p78));
    };

    for (const [key, m] of rawMap.entries()) {
      const radA = computeP90Radius(m.proxPts, m.visualA, m.visualB, m.minR, m.maxR);
      const radB = computeP90Radius(m.distPts, m.visualA, m.visualB, m.minR, m.maxR);
      const invQA = m.quatA.clone().invert();
      const invQB = m.quatB.clone().invert();
      const locOffA = m.visualA.clone().sub(m.bonePosA).applyQuaternion(invQA);
      const locOffB = m.visualB.clone().sub(m.bonePosB).applyQuaternion(invQB);

      results.set(key, {
        visualA: [m.visualA.x, m.visualA.y, m.visualA.z],
        visualB: [m.visualB.x, m.visualB.y, m.visualB.z],
        radiusA: radA,
        radiusB: radB,
        localOffsetA: [locOffA.x, locOffA.y, locOffA.z],
        localOffsetB: [locOffB.x, locOffB.y, locOffB.z]
      });
    }

    return results;
  }

  private activateBoundAction(nextAction: THREE.AnimationAction): void {
    if (!this.mixer) return;
    const prevAction = this.activeAction;
    for (const act of this.actions.values()) {
      if (act !== nextAction && act !== prevAction) {
        act.stop();
      }
    }
    const clipDur = nextAction.getClip()?.duration ?? 0;
    const entryOffset =
      this.activeClipId !== 'idle' && clipDur >= 3.5 ? clipDur * 0.16 : 0;
    if (prevAction && prevAction !== nextAction) {
      nextAction.reset();
      if (entryOffset > 0) nextAction.time = entryOffset;
      nextAction.enabled = true;
      nextAction.setEffectiveWeight(1);
      nextAction.setEffectiveTimeScale(this.motionSpeed);
      nextAction.play();
      // Disable time-warping (warp=false) so clips with different durations always play at full natural speed!
      prevAction.crossFadeTo(nextAction, 0.28, false);
    } else {
      nextAction.reset();
      if (entryOffset > 0) nextAction.time = entryOffset;
      nextAction.enabled = true;
      nextAction.setEffectiveWeight(1);
      nextAction.setEffectiveTimeScale(this.motionSpeed);
      nextAction.play();
    }
    this.activeAction = nextAction;
    if (!this.motionPlaying) {
      this.mixer.update(0.016);
    }
    this.surfaceDirty = true;
    this.surfaceBvh?.resetVelocityHistory();
    this.softTissueEngine.resetVelocityHistoryOnly();
    this.hasPrevFootSpread = false;
  }

  private installSoftTissueMorphsOnBodyMeshes(wrapper: THREE.Object3D): void {
    this.softTissueMeshes = [];
    wrapper.updateMatrixWorld(true);
    _box3.setFromObject(wrapper);
    if (Number.isFinite(_box3.min.y) && Number.isFinite(_box3.max.y) && _box3.max.y > _box3.min.y) {
      this.reactiveBiophysics.setAvatarBounds(_box3.min.y, _box3.max.y - _box3.min.y);
      const initPack = this.reactiveBiophysics.step(0.016);
      syncReactiveSkinUniformsFromPack(this.reactiveSkinUniforms, initPack, this.reactiveBiophysics.enabled);
      this.surfaceBvh?.markSkinDisplacementDirty();
    }

    const readBoneWorld = (key: string, fallbackY: number): THREE.Vector3 => {
      const b = this.boneByCanonical.get(key);
      const out = new THREE.Vector3(0, fallbackY, 0);
      if (b) b.getWorldPosition(out);
      return out;
    };

    const hipsW = readBoneWorld('Hips', 0.94);
    const spine1W = readBoneWorld('Spine1', 1.12);
    const spine2W = readBoneWorld('Spine2', 1.28);
    const neckW = readBoneWorld('Neck', 1.44);
    const lHipW = readBoneWorld('LeftUpLeg', 0.89);
    const rHipW = readBoneWorld('RightUpLeg', 0.89);
    const lKneeW = readBoneWorld('LeftLeg', 0.48);
    const rKneeW = readBoneWorld('RightLeg', 0.48);
    const lFootW = readBoneWorld('LeftFoot', 0.08);
    const rFootW = readBoneWorld('RightFoot', 0.08);
    const lArmW = readBoneWorld('LeftArm', 1.38);
    const rArmW = readBoneWorld('RightArm', 1.38);
    const lForeArmW = readBoneWorld('LeftForeArm', 1.12);
    const rForeArmW = readBoneWorld('RightForeArm', 1.12);
    const hipJointW = lHipW.clone().add(rHipW).multiplyScalar(0.5);
    const kneeW = lKneeW.clone().add(rKneeW).multiplyScalar(0.5);
    const ankleW = lFootW.clone().add(rFootW).multiplyScalar(0.5);
    const shoulderW = lArmW.clone().add(rArmW).multiplyScalar(0.5);
    const elbowW = lForeArmW.clone().add(rForeArmW).multiplyScalar(0.5);

    wrapper.traverseVisible(obj => {
      const sm = obj as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh || !sm.geometry?.attributes?.position) return;
      if (isNonBodyAccessoryMeshName(sm.name)) return;
      if (/hair/i.test(sm.name)) return;

      sm.geometry.computeBoundingBox();
      const bb = sm.geometry.boundingBox;
      if (!bb) return;

      _invMeshWorld.copy(sm.matrixWorld).invert();
      const toLocalY = (w: THREE.Vector3) => _localLandmark.copy(w).applyMatrix4(_invMeshWorld).y;
      const localHips = _localLandmark.copy(hipsW).applyMatrix4(_invMeshWorld).clone();
      const localSpine1Y = toLocalY(spine1W);
      const localSpine2Y = toLocalY(spine2W);
      const localNeckY = toLocalY(neckW);
      const localHipJointY = toLocalY(hipJointW);
      const localKneeY = toLocalY(kneeW);
      const localAnkleY = toLocalY(ankleW);
      const localShoulderY = toLocalY(shoulderW);
      const localElbowY = toLocalY(elbowW);
      const localLArmX = _localLandmark.copy(lArmW).applyMatrix4(_invMeshWorld).x;
      const localRArmX = _localLandmark.copy(rArmW).applyMatrix4(_invMeshWorld).x;
      const shoulderHalfSpanX = Math.max(0.12, Math.abs(localLArmX - localRArmX) * 0.5);

      const torsoSpan = Math.max(0.32, localNeckY - localHips.y);
      const waistY = Math.max(localHips.y * 0.45 + localSpine1Y * 0.55, localHips.y + torsoSpan * 0.31);
      const bustY = Math.min(localNeckY - 0.12, Math.max(localSpine2Y, localHips.y + torsoSpan * 0.68));
      // Anterior direction is whichever Z side extends further from pelvis center (feet/toes & chest project forward)
      const frontSign: 1 | -1 =
        Math.abs(bb.max.z - localHips.z) >= Math.abs(bb.min.z - localHips.z) ? 1 : -1;

      const landmarks: SoftTissueMorphLandmarks = {
        minY: bb.min.y,
        maxY: bb.max.y,
        minZ: bb.min.z,
        maxZ: bb.max.z,
        hipsY: localHips.y,
        waistY,
        hipJointY: localHipJointY,
        kneeY: localKneeY,
        bustY,
        collarY: localNeckY,
        centerX: (bb.min.x + bb.max.x) * 0.5,
        centerZ: localHips.z,
        frontSign,
        shoulderY: localShoulderY,
        elbowY: localElbowY,
        ankleY: localAnkleY,
        shoulderHalfSpanX
      };

      installProceduralSoftTissueMorphTargets(sm, landmarks);
      this.softTissueMeshes.push(sm);

      // Mirror identical soft-tissue bounce morph targets onto any paired base-poly BVH collision proxy
      // and keep them pointing to the exact same morphTargetInfluences array for zero-cost 1:1 sync!
      const paired = this.collisionProxyPairs.find(p => p.visual === sm);
      if (paired) {
        installProceduralSoftTissueMorphTargets(paired.proxy, landmarks);
        paired.proxy.morphTargetInfluences = sm.morphTargetInfluences;
      }
    });
  }

  public setSoftTissueBounceIntensity(intensity: number): void {
    this.softTissueBounceIntensity = Math.max(0, Math.min(3.0, intensity));
  }

  public applyGarmentCompressionFeedback(
    feedback: import('../ports/simulation-ports').SoftTissueContactFeedback | null | undefined
  ): void {
    const changed = this.softTissueEngine.applyGarmentCompressionFeedback(feedback);
    if (changed) {
      this.surfaceDirty = true;
    }
  }

  /**
   * Synchronizes the avatar's live left-leg, right-leg, and pelvis/torso world axes into the
   * 3-domain 2D Viscoelastic Flesh-Wave PDE Field so cylindrical skin coordinates track stance & sway.
   */
  private syncAnatomicalAxesToBiophysics(): void {
    const lUp = this.boneByCanonical.get('LeftUpLeg');
    const lLo = this.boneByCanonical.get('LeftLeg');
    const rUp = this.boneByCanonical.get('RightUpLeg');
    const rLo = this.boneByCanonical.get('RightLeg');
    const hips = this.boneByCanonical.get('Hips');
    if (!lUp && !rUp && !hips) return;

    let lx = 0.092;
    let lz = 0.0;
    let rx = -0.092;
    let rz = 0.0;
    let tx = 0.0;
    let tz = 0.0;

    if (hips) {
      hips.getWorldPosition(_hipsWorld);
      tx = _hipsWorld.x;
      tz = _hipsWorld.z;
    }
    if (lUp) {
      lUp.getWorldPosition(_vecA);
      if (lLo) {
        lLo.getWorldPosition(_vecB);
        lx = _vecA.x * 0.62 + _vecB.x * 0.38;
        lz = _vecA.z * 0.62 + _vecB.z * 0.38;
      } else {
        lx = _vecA.x;
        lz = _vecA.z;
      }
    }
    if (rUp) {
      rUp.getWorldPosition(_vecA);
      if (rLo) {
        rLo.getWorldPosition(_vecB);
        rx = _vecA.x * 0.62 + _vecB.x * 0.38;
        rz = _vecA.z * 0.62 + _vecB.z * 0.38;
      } else {
        rx = _vecA.x;
        rz = _vecA.z;
      }
    }
    // Ensure Left leg axis corresponds to +X side relative to torso center
    if (lx < rx) {
      const tmpX = lx;
      const tmpZ = lz;
      lx = rx;
      lz = rz;
      rx = tmpX;
      rz = tmpZ;
    }
    this.reactiveBiophysics.setAnatomicalAxes([lx, lz], [rx, rz], [tx, tz]);
  }

  /**
   * Synchronizes localized, tight-only garment contact pressure & tensile strain into the continuous
   * 3-domain 2D Viscoelastic Flesh-Wave PDE Field (and clears discrete legacy bands/wells so loose
   * garments never create unwanted indentations or polka-dot dimples).
   */
  public syncGarmentSkinPressure(
    positions: Float32Array,
    pressureMap: Float32Array,
    panels?: readonly GarmentPanelHint[] | null,
    strainMap?: Float32Array,
    wetnessMap?: Float32Array | null,
    defaultFabricElasticity = 0.22
  ): void {
    if (!this.reactiveBiophysics.enabled) {
      return;
    }
    this.syncAnatomicalAxesToBiophysics();
    if (positions.length === 0) {
      this.reactiveBiophysics.syncTightGarmentFleshField(
        this.emptyStrainFallback,
        this.emptyStrainFallback,
        this.emptyStrainFallback,
        [],
        null,
        0.22
      );
      this.reactiveBiophysics.clearTearWindows();
      this.reactiveUniformsSyncedClear = false;
      this.surfaceBvh?.markSkinDisplacementDirty();
      return;
    }
    this.reactiveBiophysics.syncTightGarmentFleshField(
      positions,
      pressureMap,
      strainMap ?? this.emptyStrainFallback,
      panels,
      wetnessMap,
      defaultFabricElasticity
    );
    const pack = this.reactiveBiophysics.step(0.016);
    syncReactiveSkinUniformsFromPack(
      this.reactiveSkinUniforms,
      pack,
      this.reactiveBiophysics.enabled
    );
    this.reactiveUniformsSyncedClear = false;
    if (pack.fleshFieldTexVersion !== this.lastFleshFieldBvhVersion) {
      this.lastFleshFieldBvhVersion = pack.fleshFieldTexVersion;
      this.surfaceBvh?.markSkinDisplacementDirty();
    }
  }

  /**
   * Opens a torn-fabric hernia release window on a tight garment (e.g., slashed stocking),
   * dropping local compression and popping bare flesh outward with underdamped jello bounce!
   */
  public applyTearReleaseWindow(
    worldPoint: readonly [number, number, number],
    radiusM = 0.044
  ): void {
    if (!this.reactiveBiophysics.enabled) return;
    this.reactiveBiophysics.applyTearReleaseWindow(worldPoint, radiusM);
    const pack = this.reactiveBiophysics.step(0.032);
    syncReactiveSkinUniformsFromPack(this.reactiveSkinUniforms, pack, this.reactiveBiophysics.enabled);
    this.reactiveUniformsSyncedClear = false;
    this.surfaceBvh?.markSkinDisplacementDirty();
    // Couple tear-snap into regional soft-tissue jiggle!
    const y = worldPoint[1];
    const signX = worldPoint[0] >= 0 ? 1 : -1;
    const imp = 1.15 * Math.max(0.5, this.softTissueBounceIntensity);
    if (y > 0.30 && y < 0.85) {
      this.softTissueEngine.injectImpulse('legs', signX * 2.2 * imp, 1.8 * imp, 2.8 * imp);
    } else if (y >= 0.85 && y < 1.12) {
      this.softTissueEngine.injectImpulse('lowerHips', signX * 2.0 * imp, 1.6 * imp, 2.4 * imp);
    } else if (y >= 1.12) {
      this.softTissueEngine.injectImpulse('bust', signX * 1.6 * imp, 1.8 * imp, 2.6 * imp);
    }
    this.softTissueActiveTimerSec = Math.max(this.softTissueActiveTimerSec, 1.45);
    this.surfaceDirty = true;
  }

  public clearTearWindows(): void {
    this.reactiveBiophysics.clearTearWindows();
    const pack = this.reactiveBiophysics.step(0.016);
    syncReactiveSkinUniformsFromPack(this.reactiveSkinUniforms, pack, this.reactiveBiophysics.enabled);
    this.reactiveUniformsSyncedClear = false;
    this.surfaceBvh?.markSkinDisplacementDirty();
  }

  public getReactiveSkinUniforms() {
    return this.reactiveSkinUniforms;
  }

  /**
   * Direct interactive tactile poke / press / drag on bare avatar skin:
   * triggers localized viscoelastic Boussinesq–Rayleigh jello indentation + volume-conserving
   * cushion bulge, hemodynamic blanching-to-erythema flush, AND anatomical zone soft-tissue recoil!
   */
  public applySkinPoke(
    worldPoint: readonly [number, number, number],
    options?: {
      readonly pressureNorm?: number;
      readonly radiusM?: number;
      readonly isDragTrail?: boolean;
      readonly flushStrength?: number;
    }
  ): void {
    this.reactiveBiophysics.applySkinPoke(worldPoint, options);
    const pack = this.reactiveBiophysics.step(options?.isDragTrail ? 0.032 : 0.05);
    syncReactiveSkinUniformsFromPack(
      this.reactiveSkinUniforms,
      pack,
      this.reactiveBiophysics.enabled
    );
    this.reactiveUniformsSyncedClear = false;
    this.surfaceBvh?.markSkinDisplacementDirty();

    // Couple localized poke into the nearest anatomical zone oscillator for lush jello recoil
    const y = worldPoint[1];
    const absX = Math.abs(worldPoint[0]);
    const p = Math.max(0.25, Math.min(1.5, options?.pressureNorm ?? 0.95));
    const signX = worldPoint[0] >= 0 ? 1 : -1;
    const impulseScale = (options?.isDragTrail ? 0.42 : 1.18) * p * Math.max(0.45, this.softTissueBounceIntensity);
    if (absX > 0.20 && y > 0.95 && y < 1.48) {
      this.softTissueEngine.injectImpulse('arms', -signX * 1.6 * impulseScale, -1.8 * impulseScale, -1.4 * impulseScale);
    } else if (y > 1.16) {
      this.softTissueEngine.injectImpulse('bust', -signX * 1.5 * impulseScale, -2.8 * impulseScale, -3.6 * impulseScale);
    } else if (y > 0.92) {
      this.softTissueEngine.injectImpulse('hips', -signX * 2.1 * impulseScale, -2.4 * impulseScale, -2.8 * impulseScale);
    } else if (y > 0.74) {
      this.softTissueEngine.injectImpulse('lowerHips', -signX * 2.4 * impulseScale, -3.0 * impulseScale, -3.2 * impulseScale);
    } else if (y > 0.30) {
      this.softTissueEngine.injectImpulse('legs', -signX * 2.2 * impulseScale, -2.4 * impulseScale, -3.2 * impulseScale);
    }
    this.softTissueActiveTimerSec = Math.max(this.softTissueActiveTimerSec, 1.55);
    this.surfaceDirty = true;
  }

  public setReactiveSkinConfig(cfg: {
    readonly enabled?: boolean;
    readonly tissueSoftnessScale?: number;
    readonly maxRelaxScale?: number;
    readonly garmentSqueezeScale?: number;
    readonly skinFlushScale?: number;
  }): void {
    if (cfg.enabled !== undefined) {
      this.reactiveBiophysics.enabled = cfg.enabled;
    }
    if (cfg.tissueSoftnessScale !== undefined && Number.isFinite(cfg.tissueSoftnessScale)) {
      this.reactiveBiophysics.tissueSoftnessScale = Math.max(0, Math.min(2.0, cfg.tissueSoftnessScale));
    }
    if (cfg.maxRelaxScale !== undefined && Number.isFinite(cfg.maxRelaxScale)) {
      this.reactiveBiophysics.maxRelaxScale = Math.max(0, Math.min(2.0, cfg.maxRelaxScale));
    }
    if (cfg.garmentSqueezeScale !== undefined && Number.isFinite(cfg.garmentSqueezeScale)) {
      this.reactiveBiophysics.garmentSqueezeScale = Math.max(0, Math.min(2.0, cfg.garmentSqueezeScale));
    }
    if (cfg.skinFlushScale !== undefined && Number.isFinite(cfg.skinFlushScale)) {
      this.reactiveBiophysics.skinFlushScale = Math.max(0, Math.min(2.0, cfg.skinFlushScale));
    }
    const pack = this.reactiveBiophysics.step(0.016);
    syncReactiveSkinUniformsFromPack(this.reactiveSkinUniforms, pack, this.reactiveBiophysics.enabled);
    this.reactiveUniformsSyncedClear = false;
    this.surfaceBvh?.markSkinDisplacementDirty();
  }

  public clearReactiveSkinMarks(): void {
    this.reactiveBiophysics.reset();
    const pack = this.reactiveBiophysics.step(0.016);
    syncReactiveSkinUniformsFromPack(
      this.reactiveSkinUniforms,
      pack,
      this.reactiveBiophysics.enabled
    );
    this.reactiveUniformsSyncedClear = true;
    this.surfaceBvh?.markSkinDisplacementDirty();
  }

  public getSoftTissueMetrics(): SoftTissueBounceOutput {
    return this.softTissueEngine.getLastOutput();
  }

  public hasActiveSoftTissueBounce(): boolean {
    if (this.reactiveBiophysics.hasActiveDynamics()) return true;
    if (this.softTissueActiveTimerSec > 0.001) return true;
    const m = this.softTissueEngine.getLastOutput();
    return (
      m.bustMagnitudeMm +
        m.hipsMagnitudeMm +
        m.lowerHipsMagnitudeMm +
        m.legsMagnitudeMm +
        m.armsMagnitudeMm >
      0.12
    );
  }

  public triggerSoftTissueBounceImpulse(strength = 1.0): void {
    const s = Math.max(0.2, Math.min(3.0, strength)) * Math.max(0.35, this.softTissueBounceIntensity);
    this.softTissueEngine.injectImpulse('bust', 0.4 * s, -5.8 * s, 2.2 * s);
    this.softTissueEngine.injectImpulse('hips', 2.4 * s, -4.2 * s, 0.8 * s);
    this.softTissueEngine.injectImpulse('lowerHips', 2.8 * s, -5.4 * s, -2.6 * s);
    this.softTissueEngine.injectImpulse('legs', 1.4 * s, -3.2 * s, -1.1 * s);
    this.softTissueEngine.injectImpulse('arms', 1.1 * s, -2.6 * s, -0.8 * s);
    this.softTissueActiveTimerSec = 1.55;
    this.surfaceDirty = true;
  }

  public setMotionClip(clipId: AvatarMotionClipId): void {
    this.activeClipId = clipId;
    if (!this.mixer) return;

    const existing = this.actions.get(clipId);
    if (existing) {
      this.activateBoundAction(existing);
      return;
    }

    // Lazy-load any of the 13 local mocap GLBs on demand and crossfade smoothly
    const meta = AVATAR_MOTION_CATALOG.find(m => m.id === clipId);
    if (!meta?.animationGlbUrl) return;
    const seqAtRequest = this.loadSeq;
    const mixerAtRequest = this.mixer;

    void this.loadAnimationDonorGlb(meta.animationGlbUrl).then(donor => {
      if (!donor || seqAtRequest !== this.loadSeq || this.mixer !== mixerAtRequest) return;
      const retargeted = retargetAnimationClipForSkeleton(
        donor.clip,
        this.canonicalToBoneName,
        `retargeted-${clipId}`,
        {
          rotationOnly: true,
          sourceRestFrames: donor.restFrames,
          targetRestFrames: this.targetTPoseFrames
        }
      );
      if (!retargeted) return;
      const action = mixerAtRequest.clipAction(retargeted);
      action.loop = THREE.LoopRepeat;
      this.actions.set(clipId, action);
      if (this.activeClipId === clipId) {
        this.activateBoundAction(action);
      }
    });
  }

  public setMotionPlaying(playing: boolean): void {
    this.motionPlaying = playing;
  }

  public setMotionSpeed(speed: number): void {
    this.motionSpeed = Math.max(0.1, Math.min(2.5, speed));
    if (this.activeAction) {
      this.activeAction.setEffectiveTimeScale(this.motionSpeed);
    }
  }

  public scrubNormalizedTime(normTime: number): void {
    if (!this.activeAction || !this.mixer) return;
    const clamped = Math.max(0, Math.min(0.999, normTime));
    const dur = this.activeAction.getClip().duration;
    if (dur <= 0.001) return;
    this.activeAction.time = clamped * dur;
    this.mixer.update(0);
    this.applyJointOverrides();
    this.surfaceDirty = true;
    this.surfaceBvh?.resetVelocityHistory();
  }

  public setShowSkeleton(show: boolean): void {
    this.showSkeleton = show;
    if (this.skeletonHelper) {
      this.skeletonHelper.visible = show;
    }
  }

  public setBodyMorphOverride(morph: AvatarMorphOverride): void {
    const prev = this.bodyMorph;
    this.bodyMorph = { ...DEFAULT_AVATAR_MORPH_OVERRIDE, ...morph };
    if (!this.currentRoot || !this.currentModel || this.presetId === 'dress-form') return;

    // Tactile soft-tissue recoil when dragging bust / hip / lower-hip measurement sliders
    // (only while live animation/simulation is running so paused avatars remain strictly still!)
    if (this.motionPlaying && this.softTissueBounceIntensity > 0.05) {
      const dBust =
        (this.bodyMorph.bustDeltaCm - prev.bustDeltaCm) +
        ((this.bodyMorph.cupDelta ?? 0) - (prev.cupDelta ?? 0)) * 5;
      const dHighHip = (this.bodyMorph.highHipDeltaCm ?? 0) - (prev.highHipDeltaCm ?? 0);
      const dLowHip =
        (this.bodyMorph.hipDeltaCm - prev.hipDeltaCm) +
        ((this.bodyMorph.thighDeltaCm ?? 0) - (prev.thighDeltaCm ?? 0)) * 0.4;
      const dLegs =
        ((this.bodyMorph.thighDeltaCm ?? 0) - (prev.thighDeltaCm ?? 0)) +
        ((this.bodyMorph.calfDeltaCm ?? 0) - (prev.calfDeltaCm ?? 0)) * 0.7;
      const dArms = (this.bodyMorph.bicepDeltaCm ?? 0) - (prev.bicepDeltaCm ?? 0);
      let recoiled = false;
      if (Math.abs(dBust) > 0.25) {
        this.softTissueEngine.injectImpulse(
          'bust',
          0,
          -Math.sign(dBust) * Math.min(3.5, Math.abs(dBust) * 0.45),
          Math.sign(dBust) * 1.4
        );
        recoiled = true;
      }
      if (Math.abs(dHighHip) > 0.25) {
        this.softTissueEngine.injectImpulse(
          'hips',
          Math.sign(dHighHip) * 1.4,
          -Math.sign(dHighHip) * 1.8,
          0
        );
        recoiled = true;
      }
      if (Math.abs(dLowHip) > 0.25) {
        this.softTissueEngine.injectImpulse(
          'lowerHips',
          Math.sign(dLowHip) * 1.6,
          -Math.sign(dLowHip) * 2.4,
          -Math.sign(dLowHip) * 1.5
        );
        recoiled = true;
      }
      if (Math.abs(dLegs) > 0.25) {
        this.softTissueEngine.injectImpulse(
          'legs',
          Math.sign(dLegs) * 1.1,
          -Math.sign(dLegs) * 1.7,
          -Math.sign(dLegs) * 0.8
        );
        recoiled = true;
      }
      if (Math.abs(dArms) > 0.25) {
        this.softTissueEngine.injectImpulse(
          'arms',
          Math.sign(dArms) * 0.9,
          -Math.sign(dArms) * 1.4,
          0
        );
        recoiled = true;
      }
      if (recoiled) {
        this.softTissueActiveTimerSec = Math.max(this.softTissueActiveTimerSec, 1.1);
      }
    }

    this.applyBodyMorphOverride(true);
  }

  private applyBodyMorphOverride(rescanSurface: boolean): void {
    if (!this.currentRoot || !this.currentModel) return;
    const m = this.bodyMorph;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

    // 1. Blend MakeHuman/MPFB anatomical morph targets on top of preset base weights
    const merged: Record<string, number> = { ...(this.basePresetMorphWeights ?? {}) };
    const addTarget = (posKey: string, negKey: string, delta: number) => {
      if (Math.abs(delta) < 1e-4) return;
      const net = (merged[posKey] ?? 0) - (merged[negKey] ?? 0) + delta;
      if (net >= 0) {
        merged[posKey] = clamp(net, 0, 1.35);
        merged[negKey] = 0;
      } else {
        merged[posKey] = 0;
        merged[negKey] = clamp(-net, 0, 1.35);
      }
    };

    // Never apply vertex-only `height_tall`/`height_short` blendshapes: in MakeHuman/MPFB GLBs they
    // displace visual mesh vertices by ±35cm WITHOUT moving skeleton bones, breaking BVH landmark
    // calibration, skinning anchors, and Re-draft Pattern alignment. Control height strictly via
    // skeleton-synchronized wrapper/bone scaling below so visual skin and bones stay locked 1:1!
    merged['height_tall'] = 0;
    merged['height_short'] = 0;
    const wMorph = clamp(
      (m.weightDelta ?? 0) + ((m.waistDeltaCm ?? 0) + (m.hipDeltaCm ?? 0) + (m.bustDeltaCm ?? 0)) * 0.010,
      -0.85,
      0.95
    );
    const musMorph = clamp(m.muscleDelta ?? 0, -0.9, 1.1);
    const cupMorph = clamp((m.cupDelta ?? 0) + (m.bustDeltaCm ?? 0) * 0.022, -0.9, 1.2);

    addTarget('weight_max', 'weight_min', wMorph);
    addTarget('muscle_max', 'muscle_min', musMorph);
    addTarget('breast_cup_max', 'breast_cup_min', cupMorph);
    if (cupMorph > 0.1) {
      merged['breast_firm_max'] = clamp((merged['breast_firm_max'] ?? 0) + cupMorph * 0.35, 0, 1);
    }

    // Apply merged static weights to base model + attached hair meshes, then restore live dynamic bounce weights
    this.applyMorphWeightsToObject(this.currentModel, merged);
    const liveBounce = this.softTissueEngine.getLastOutput();
    for (let i = 0; i < this.softTissueMeshes.length; i++) {
      applySoftTissueBounceToMesh(this.softTissueMeshes[i], liveBounce);
    }

    // 2. Apply overall height scaling smoothly on wrapper Y (keeping skeleton + visual mesh 1:1)
    const heightDeltaCm = m.heightDeltaCm ?? 0;
    const heightScale = clamp(1 + heightDeltaCm / 170, 0.86, 1.14);
    const globalWidthScale = clamp(1 + (m.weightDelta ?? 0) * 0.055, 0.9, 1.12);
    this.currentRoot.scale.set(
      this.baseWrapperScale.x * globalWidthScale,
      this.baseWrapperScale.y * heightScale,
      this.baseWrapperScale.z * globalWidthScale
    );

    // 3. Apply granular per-body-part bone scaling (Neck, Shoulders, Bust, Underbust, Waist,
    //    High Hip, Low Hip, Torso Length, Arm Length, Bicep, Wrist, Inseam, Thigh, Calf, Ankle)
    const setBoneScale = (canonical: string, sx: number, sy: number, sz: number) => {
      const bone = this.boneByCanonical.get(canonical);
      const base = this.baseBoneScales.get(canonical);
      if (!bone || !base) return;
      bone.scale.set(
        base.x * clamp(sx, 0.72, 1.38),
        base.y * clamp(sy, 0.78, 1.24),
        base.z * clamp(sz, 0.72, 1.38)
      );
    };

    const neckGirth = 1 + (m.neckDeltaCm ?? 0) / 36;
    const shoulderW = 1 + (m.shoulderDeltaCm ?? 0) / 38;
    const bustGirth = 1 + (m.bustDeltaCm ?? 0) / 92;
    const underbustGirth = 1 + (m.underbustDeltaCm ?? 0) / 80;
    const waistGirth = 1 + (m.waistDeltaCm ?? 0) / 74;
    const highHipGirth = 1 + (m.highHipDeltaCm ?? 0) / 88;
    const lowHipGirth = 1 + (m.hipDeltaCm ?? 0) / 98;
    // Avoid double-scaling torso/inseam on top of heightScale when both heightDeltaCm and torso/inseam change
    const effTorsoCm = (m.torsoLengthDeltaCm ?? 0) - heightDeltaCm * 0.25;
    const effInseamCm = (m.inseamDeltaCm ?? 0) - heightDeltaCm * 0.45;
    const torsoLen = clamp(1 + effTorsoCm / 44, 0.88, 1.14);
    const armLen = clamp(1 + ((m.armLengthDeltaCm ?? 0) - heightDeltaCm * 0.30) / 58, 0.88, 1.14);
    const bicepGirth = 1 + (m.bicepDeltaCm ?? 0) / 29;
    const wristGirth = 1 + (m.wristDeltaCm ?? 0) / 16.5;
    const inseamLen = clamp(1 + effInseamCm / 82, 0.88, 1.14);
    const thighGirth = 1 + (m.thighDeltaCm ?? 0) / 56;
    const calfGirth = 1 + (m.calfDeltaCm ?? 0) / 36;
    const ankleGirth = 1 + (m.ankleDeltaCm ?? 0) / 22;

    // Compensate child bones when scaling parent bones so proportions stay localized and crisp!
    const pelvisX = (lowHipGirth * 0.65 + highHipGirth * 0.35);
    const pelvisZ = (lowHipGirth * 0.72 + highHipGirth * 0.28);
    setBoneScale('Hips', pelvisX, 1, pelvisZ);

    const waistX = waistGirth / Math.max(0.75, pelvisX);
    const waistZ = waistGirth / Math.max(0.75, pelvisZ);
    setBoneScale('Spine', waistX, Math.sqrt(torsoLen), waistZ);

    const midRibX = underbustGirth / Math.max(0.75, waistGirth);
    const midRibZ = underbustGirth / Math.max(0.75, waistGirth);
    setBoneScale('Spine1', midRibX, Math.sqrt(torsoLen), midRibZ);

    const chestX = (bustGirth * 0.55 + shoulderW * 0.45) / Math.max(0.75, underbustGirth);
    const chestZ = bustGirth / Math.max(0.75, underbustGirth);
    setBoneScale('Spine2', chestX, 1, chestZ);

    const chestAbsX = bustGirth * 0.55 + shoulderW * 0.45;
    const chestAbsZ = bustGirth;
    setBoneScale('Neck', neckGirth / Math.max(0.75, chestAbsX), 1, neckGirth / Math.max(0.75, chestAbsZ));
    setBoneScale('Head', 1 / Math.max(0.75, neckGirth), 1, 1 / Math.max(0.75, neckGirth));

    const shScaleX = shoulderW / Math.max(0.75, chestAbsX);
    setBoneScale('LeftShoulder', shScaleX, 1, 1);
    setBoneScale('RightShoulder', shScaleX, 1, 1);

    const armComp = 1 / Math.max(0.75, shoulderW);
    setBoneScale('LeftArm', bicepGirth * armComp, armLen, bicepGirth);
    setBoneScale('RightArm', bicepGirth * armComp, armLen, bicepGirth);
    const foreRatio = wristGirth / Math.max(0.75, bicepGirth);
    setBoneScale('LeftForeArm', foreRatio, 1, foreRatio);
    setBoneScale('RightForeArm', foreRatio, 1, foreRatio);
    setBoneScale('LeftHand', 1 / Math.max(0.75, wristGirth), 1 / Math.max(0.8, armLen), 1 / Math.max(0.75, wristGirth));
    setBoneScale('RightHand', 1 / Math.max(0.75, wristGirth), 1 / Math.max(0.8, armLen), 1 / Math.max(0.75, wristGirth));

    const thighX = thighGirth / Math.max(0.75, pelvisX);
    const thighZ = thighGirth / Math.max(0.75, pelvisZ);
    setBoneScale('LeftUpLeg', thighX, Math.sqrt(inseamLen), thighZ);
    setBoneScale('RightUpLeg', thighX, Math.sqrt(inseamLen), thighZ);

    const calfRatio = calfGirth / Math.max(0.75, thighGirth);
    setBoneScale('LeftLeg', calfRatio, Math.sqrt(inseamLen), calfRatio);
    setBoneScale('RightLeg', calfRatio, Math.sqrt(inseamLen), calfRatio);

    const ankleRatio = ankleGirth / Math.max(0.75, calfGirth);
    setBoneScale('LeftFoot', ankleRatio, 1, ankleRatio);
    setBoneScale('RightFoot', ankleRatio, 1, ankleRatio);

    // 4. Preserve current live animated pose, temporarily switch to canonical standing rest pose
    //    for accurate skinned foot grounding, rest-anchor capture, and arm-free body profile scan,
    //    then restore the exact live animated pose!
    const savedLivePose = new Map<string, { readonly pos: THREE.Vector3; readonly quat: THREE.Quaternion }>();
    const hasRestPose = rescanSurface && this.canonicalRestPose.size > 0;
    if (hasRestPose) {
      this.boneByCanonical.forEach((bone, canonical) => {
        savedLivePose.set(canonical, {
          pos: bone.position.clone(),
          quat: bone.quaternion.clone()
        });
        const rest = this.canonicalRestPose.get(canonical);
        if (rest) {
          bone.position.copy(rest.pos);
          bone.quaternion.copy(rest.quat);
        }
      });
    }

    this.currentRoot.updateMatrixWorld(true);
    if (rescanSurface && this.surfaceBvh) {
      // Force live BVH morph re-bake so visual SkinnedMesh & BVH collision mesh match 1:1!
      this.surfaceBvh.invalidateMorphCache();
      this.surfaceBvh.updateAnimatedSurface();
      const bvhGeo = this.surfaceBvh.getFullCollisionGeometry();
      const posAttr = bvhGeo?.attributes?.position as THREE.BufferAttribute | undefined;
      let skinnedMinY = Infinity;
      if (posAttr && posAttr.count > 0) {
        const arr = posAttr.array as Float32Array;
        for (let k = 1; k < arr.length; k += 3) {
          if (arr[k] < skinnedMinY) skinnedMinY = arr[k];
        }
      }
      if (Number.isFinite(skinnedMinY) && Math.abs(skinnedMinY) < 2.0) {
        this.currentRoot.position.y -= skinnedMinY;
      } else {
        _box3.setFromObject(this.currentRoot);
        if (Number.isFinite(_box3.min.y)) {
          this.currentRoot.position.y -= _box3.min.y;
        }
      }
      this.currentRoot.updateMatrixWorld(true);

      // Re-capture rest bone anchors in clean standing rest pose so height/inseam morphs
      // never introduce spurious vertical or mid-stride offsets in `hipsDelta` or limb deltas!
      const hipsBone = this.boneByCanonical.get('Hips');
      const chestBone = this.boneByCanonical.get('Spine2') ?? this.boneByCanonical.get('Spine1');
      if (hipsBone) {
        hipsBone.getWorldPosition(this.restHipsWorld);
        this.hasRestHips = true;
      }
      const captureAnchor = (bone: THREE.Bone | undefined): RestBoneAnchor | null => {
        if (!bone) return null;
        const restPos = new THREE.Vector3();
        const restQuat = new THREE.Quaternion();
        bone.getWorldPosition(restPos);
        bone.getWorldQuaternion(restQuat);
        return { bone, restPos, restQuat: restQuat.normalize() };
      };
      this.restWaistAnchor = captureAnchor(hipsBone ?? this.boneByCanonical.get('Spine'));
      this.restBustAnchor = captureAnchor(chestBone ?? hipsBone);
      this.restCollarAnchor = captureAnchor(this.boneByCanonical.get('Neck') ?? chestBone ?? hipsBone);
      this.restLeftThighAnchor = captureAnchor(this.boneByCanonical.get('LeftUpLeg'));
      this.restLeftShinAnchor = captureAnchor(this.boneByCanonical.get('LeftLeg'));
      this.restRightThighAnchor = captureAnchor(this.boneByCanonical.get('RightUpLeg'));
      this.restRightShinAnchor = captureAnchor(this.boneByCanonical.get('RightLeg'));
      this.restLeftArmAnchor = captureAnchor(this.boneByCanonical.get('LeftArm'));
      this.restLeftForeArmAnchor = captureAnchor(this.boneByCanonical.get('LeftForeArm'));
      this.restRightArmAnchor = captureAnchor(this.boneByCanonical.get('RightArm'));
      this.restRightForeArmAnchor = captureAnchor(this.boneByCanonical.get('RightForeArm'));

      // Temporarily lift arms (+54 deg) during anatomical profile & capsule calibration so hanging arms
      // never contaminate the rescanned waist/hip contour profile!
      const deg = Math.PI / 180;
      const leftArm = this.boneByCanonical.get('LeftArm');
      const rightArm = this.boneByCanonical.get('RightArm');
      const savedRestLeftArmQ = leftArm ? leftArm.quaternion.clone() : null;
      const savedRestRightArmQ = rightArm ? rightArm.quaternion.clone() : null;
      if (leftArm) this.applyWorldSpaceJointOffset(leftArm, 0, 0, 54 * deg);
      if (rightArm) this.applyWorldSpaceJointOffset(rightArm, 0, 0, -54 * deg);
      this.currentRoot.updateMatrixWorld(true);
      this.surfaceBvh.updateAnimatedSurface(
        this.hasRestHips
          ? [this.restHipsWorld.x, this.restHipsWorld.y, this.restHipsWorld.z]
          : undefined
      );

      let scannedProfile: AvatarBodyProfile | null = null;
      try {
        scannedProfile = this.surfaceBvh.scanBodyProfile(
          `${this.presetId}:${this.loadedModelName}:morphed`,
          this.boneByCanonical
        );
        this.calibratedCapsules = this.surfaceBvh.calibrateAnatomicalCapsules(this.boneByCanonical);
      } catch {
        // Keep previous profile if scan fails on edge geometry
      }

      // Return arms to canonical standing rest pose BEFORE measuring limbSegments so
      // `this.bodyProfile.limbSegments` ALWAYS reflects the true standing rest pose (matching
      // `restLeftThighAnchor`/`restLeftArmAnchor`) and never gets polluted by mid-walk stride!
      if (leftArm && savedRestLeftArmQ) leftArm.quaternion.copy(savedRestLeftArmQ);
      if (rightArm && savedRestRightArmQ) rightArm.quaternion.copy(savedRestRightArmQ);
      this.currentRoot.updateMatrixWorld(true);

      if (scannedProfile) {
        try {
          const measuredArms = this.measureMorphedArmSegments(this.currentRoot);
          if (measuredArms.size > 0) {
            this.calibratedCapsules = this.calibratedCapsules.map(spec => {
              const ma = measuredArms.get(`${spec.boneA}->${spec.boneB}`);
              if (!ma) return spec;
              return {
                ...spec,
                radiusA: ma.radiusA,
                radiusB: ma.radiusB,
                localOffsetA: ma.localOffsetA,
                localOffsetB: ma.localOffsetB
              };
            });
          }
          const findCapRadii = (bA: string, bB: string, fbA: number, fbB: number): readonly [number, number] => {
            const hit = this.calibratedCapsules.find(c => c.boneA === bA && c.boneB === bB);
            return hit ? [hit.radiusA, hit.radiusB] : [fbA, fbB];
          };
          this.surfaceBvh.updateAnimatedSurface(
            this.hasRestHips
              ? [this.restHipsWorld.x, this.restHipsWorld.y, this.restHipsWorld.z]
              : undefined
          );
          const measuredLegs = this.surfaceBvh.measureExteriorLegSegments(this.boneByCanonical);
          const buildSeg = (
            bA: string,
            bB: string,
            fbPtA: readonly [number, number, number],
            fbPtB: readonly [number, number, number],
            fbRadA: number,
            fbRadB: number
          ) => {
            const measured = measuredArms.get(`${bA}->${bB}`);
            if (measured) {
              return {
                a: measured.visualA,
                b: measured.visualB,
                radiusA: measured.radiusA,
                radiusB: measured.radiusB
              };
            }
            const measuredLeg = measuredLegs.get(`${bA}->${bB}`);
            if (measuredLeg) {
              return measuredLeg;
            }
            const boneA = this.boneByCanonical.get(bA);
            const boneB = this.boneByCanonical.get(bB);
            const [radiusA, radiusB] = findCapRadii(bA, bB, fbRadA, fbRadB);
            if (boneA && boneB) {
              boneA.getWorldPosition(_vecA);
              boneB.getWorldPosition(_vecB);
              if (Number.isFinite(_vecA.x) && Number.isFinite(_vecB.x) && _vecA.distanceToSquared(_vecB) > 0.002) {
                return {
                  a: [_vecA.x, _vecA.y, _vecA.z] as const,
                  b: [_vecB.x, _vecB.y, _vecB.z] as const,
                  radiusA,
                  radiusB
                };
              }
            }
            return { a: fbPtA, b: fbPtB, radiusA, radiusB };
          };
          const shW = scannedProfile.shoulderHalfWidthM;
          this.bodyProfile = {
            ...scannedProfile,
            limbSegments: {
              leftThigh: buildSeg('LeftUpLeg', 'LeftLeg', [0.09, scannedProfile.hipY, 0], [0.09, scannedProfile.kneeY, 0], 0.082, 0.068),
              leftShin: buildSeg('LeftLeg', 'LeftFoot', [0.09, scannedProfile.kneeY, 0], [0.09, scannedProfile.ankleY, 0], 0.066, 0.046),
              rightThigh: buildSeg('RightUpLeg', 'RightLeg', [-0.09, scannedProfile.hipY, 0], [-0.09, scannedProfile.kneeY, 0], 0.082, 0.068),
              rightShin: buildSeg('RightLeg', 'RightFoot', [-0.09, scannedProfile.kneeY, 0], [-0.09, scannedProfile.ankleY, 0], 0.066, 0.046),
              leftArm: buildSeg('LeftArm', 'LeftForeArm', [shW, scannedProfile.collarY - 0.03, 0], [shW + 0.08, scannedProfile.waistY + 0.08, 0], 0.048, 0.042),
              leftForeArm: buildSeg('LeftForeArm', 'LeftHand', [shW + 0.08, scannedProfile.waistY + 0.08, 0], [shW + 0.12, scannedProfile.hipY - 0.03, 0.03], 0.041, 0.030),
              rightArm: buildSeg('RightArm', 'RightForeArm', [-shW, scannedProfile.collarY - 0.03, 0], [-(shW + 0.08), scannedProfile.waistY + 0.08, 0], 0.048, 0.042),
              rightForeArm: buildSeg('RightForeArm', 'RightHand', [-(shW + 0.08), scannedProfile.waistY + 0.08, 0], [-(shW + 0.12), scannedProfile.hipY - 0.03, 0.03], 0.041, 0.030)
            }
          };
        } catch {
          this.bodyProfile = {
            ...scannedProfile,
            limbSegments: this.bodyProfile?.limbSegments
          };
        }
      }

      // Now restore the exact live animated pose and refresh the live BVH surface for walking/posing
      if (hasRestPose) {
        this.boneByCanonical.forEach((bone, canonical) => {
          const live = savedLivePose.get(canonical);
          if (live) {
            bone.position.copy(live.pos);
            bone.quaternion.copy(live.quat);
          }
        });
      }
      this.currentRoot.updateMatrixWorld(true);
      this.surfaceBvh.updateAnimatedSurface(
        this.hasRestHips
          ? [this.restHipsWorld.x, this.restHipsWorld.y, this.restHipsWorld.z]
          : undefined
      );
      this.surfaceBvh.resetVelocityHistory();
      this.softTissueEngine.resetVelocityHistoryOnly();
      this.surfaceDirty = false;
      this.hasPrevPelvis = false;
    }
  }

  public setJointOverrides(joints: AvatarRigJointOverrides): void {
    this.joints = { ...joints };
    if (!this.motionPlaying && this.mixer) {
      this.mixer.update(0);
      this.applyJointOverrides();
    }
    this.surfaceDirty = true;
  }

  public setVisible(visible: boolean): void {
    this.container.visible = visible && this.presetId !== 'dress-form';
  }

  public update(dtSec: number): number {
    if (!this.currentRoot || !this.mixer || this.presetId === 'dress-form') {
      return 0;
    }
    const clampedDt = Math.min(0.05, Math.max(0.001, dtSec));
    if (this.motionPlaying && dtSec > 0) {
      this.mixer.update(clampedDt * this.motionSpeed);
      this.surfaceDirty = true;
    } else {
      this.mixer.update(0);
    }

    this.applyJointOverrides();

    // Step 3-zone soft-tissue bounce physics (Bust, Hips, Lower Hips) & sync GPU + BVH morph targets 1:1
    const shouldStepSoftTissue =
      dtSec > 0 &&
      this.softTissueMeshes.length > 0 &&
      (this.motionPlaying || this.surfaceDirty || this.softTissueActiveTimerSec > 0);
    if (shouldStepSoftTissue) {
      if (this.softTissueActiveTimerSec > 0) {
        this.softTissueActiveTimerSec = Math.max(0, this.softTissueActiveTimerSec - clampedDt);
      }
      this.currentRoot.updateMatrixWorld(true);
      const hipsBone = this.boneByCanonical.get('Hips');
      const chestBone = this.boneByCanonical.get('Spine2') ?? this.boneByCanonical.get('Spine1') ?? hipsBone;
      const lFoot = this.boneByCanonical.get('LeftFoot') ?? this.boneByCanonical.get('LeftLeg');
      const rFoot = this.boneByCanonical.get('RightFoot') ?? this.boneByCanonical.get('RightLeg');

      if (hipsBone && chestBone) {
        hipsBone.getWorldPosition(_hipsWorld);
        hipsBone.getWorldQuaternion(_hipsQuat).normalize();
        chestBone.getWorldPosition(_chestWorld);
        chestBone.getWorldQuaternion(_chestQuat).normalize();

        // Capture gait heel-strike / stride impulse from alternating foot lift & drop
        let strideImpulse = 0;
        if (lFoot && rFoot) {
          lFoot.getWorldPosition(_leftFootWorld);
          rFoot.getWorldPosition(_rightFootWorld);
          const spreadY = Math.abs(_leftFootWorld.y - _rightFootWorld.y);
          if (this.hasPrevFootSpread) {
            const dSpread = (spreadY - this.prevFootSpreadY) / clampedDt;
            // Heel strike occurs when raised foot drops rapidly back to floor (dSpread < 0)
            strideImpulse = Math.max(-14, Math.min(14, dSpread * 4.8));
          }
          this.prevFootSpreadY = spreadY;
          this.hasPrevFootSpread = true;
        }

        const m = this.bodyMorph;
        const bustFullness = Math.max(
          0.55,
          Math.min(1.55, 1 + (m.cupDelta ?? 0) * 0.35 + (m.bustDeltaCm ?? 0) * 0.016 + (m.weightDelta ?? 0) * 0.22)
        );
        const hipsFullness = Math.max(
          0.55,
          Math.min(1.55, 1 + (m.highHipDeltaCm ?? 0) * 0.018 + (m.hipDeltaCm ?? 0) * 0.014 + (m.weightDelta ?? 0) * 0.25)
        );
        const lowerHipsFullness = Math.max(
          0.55,
          Math.min(1.65, 1 + (m.hipDeltaCm ?? 0) * 0.022 + (m.thighDeltaCm ?? 0) * 0.018 + (m.weightDelta ?? 0) * 0.28)
        );
        const legsFullness = Math.max(
          0.55,
          Math.min(1.65, 1 + (m.thighDeltaCm ?? 0) * 0.026 + (m.calfDeltaCm ?? 0) * 0.02 + (m.weightDelta ?? 0) * 0.25)
        );
        const armsFullness = Math.max(
          0.55,
          Math.min(1.6, 1 + (m.bicepDeltaCm ?? 0) * 0.032 + (m.weightDelta ?? 0) * 0.22)
        );

        const bounceOut = this.softTissueEngine.step({
          dtSec: clampedDt,
          chestPos: [_chestWorld.x, _chestWorld.y, _chestWorld.z],
          chestQuat: [_chestQuat.x, _chestQuat.y, _chestQuat.z, _chestQuat.w],
          hipsPos: [_hipsWorld.x, _hipsWorld.y, _hipsWorld.z],
          hipsQuat: [_hipsQuat.x, _hipsQuat.y, _hipsQuat.z, _hipsQuat.w],
          stridePhaseImpulse: strideImpulse,
          bounceIntensity: this.softTissueBounceIntensity,
          bustFullness,
          hipsFullness,
          lowerHipsFullness,
          legsFullness,
          armsFullness
        });

        let anyMorphChanged = false;
        for (let i = 0; i < this.softTissueMeshes.length; i++) {
          if (applySoftTissueBounceToMesh(this.softTissueMeshes[i], bounceOut)) {
            anyMorphChanged = true;
          }
        }
        if (anyMorphChanged) {
          this.surfaceDirty = true;
          if (this.softTissueActiveTimerSec < 0.2) {
            this.softTissueActiveTimerSec = 0.2;
          }
        }
        if (Math.abs(strideImpulse) > 0.35 && this.reactiveBiophysics.hasActiveCompressionBands()) {
          this.reactiveBiophysics.injectBandJelloImpulse(strideImpulse * 0.065);
        }
      }
    }

    // Step spatial viscoelastic 2D Flesh-Wave PDE, interactive pokes, tear-hole hernia & flush ODE -> GPU uniforms
    if (dtSec > 0 && (this.reactiveBiophysics.hasActiveDynamics() || !this.reactiveUniformsSyncedClear)) {
      this.syncAnatomicalAxesToBiophysics();
      const pack = this.reactiveBiophysics.step(clampedDt);
      syncReactiveSkinUniformsFromPack(
        this.reactiveSkinUniforms,
        pack,
        this.reactiveBiophysics.enabled
      );
      if (
        pack.activeBandCount > 0 ||
        pack.activeTearWindowCount > 0 ||
        pack.fleshFieldTexVersion !== this.lastFleshFieldBvhVersion
      ) {
        this.lastFleshFieldBvhVersion = pack.fleshFieldTexVersion;
        this.surfaceBvh?.markSkinDisplacementDirty();
      }
      if (!this.reactiveBiophysics.hasActiveDynamics()) {
        this.reactiveUniformsSyncedClear = true;
      }
    }

    if (this.activeAction) {
      const dur = this.activeAction.getClip().duration;
      if (dur > 0.001) {
        return (((this.activeAction.time % dur) + dur) % dur) / dur;
      }
    }
    return 0;
  }

  private applyWorldSpaceJointOffset(
    bone: THREE.Bone | undefined,
    rx: number,
    ry: number,
    rz: number
  ): void {
    if (!bone || !bone.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_parentWorldQuat);
    _invParentWorldQuat.copy(_parentWorldQuat).invert();
    _jointEuler.set(rx, ry, rz, 'YXZ');
    _worldDeltaQuat.setFromEuler(_jointEuler);
    _jointQuat
      .copy(_invParentWorldQuat)
      .multiply(_worldDeltaQuat)
      .multiply(_parentWorldQuat)
      .multiply(bone.quaternion)
      .normalize();
    bone.quaternion.copy(_jointQuat);
  }

  private applyJointOverrides(): void {
    const deg = Math.PI / 180;

    if (Math.abs(this.joints.headYawDeg) > 0.1) {
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('Head'),
        0,
        this.joints.headYawDeg * deg,
        0
      );
    }

    if (Math.abs(this.joints.spineArchDeg) > 0.1) {
      const spine1 = this.boneByCanonical.get('Spine1') ?? this.boneByCanonical.get('Spine');
      this.applyWorldSpaceJointOffset(spine1, this.joints.spineArchDeg * deg, 0, 0);
    }

    const torsoLeanDeg = this.joints.torsoLeanDeg ?? 0;
    if (Math.abs(torsoLeanDeg) > 0.1) {
      const spine = this.boneByCanonical.get('Spine') ?? this.boneByCanonical.get('Spine1');
      this.applyWorldSpaceJointOffset(spine, 0, 0, torsoLeanDeg * deg);
    }

    const shoulderLiftDeg = this.joints.shoulderLiftDeg ?? 0;
    if (Math.abs(shoulderLiftDeg) > 0.1) {
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('LeftShoulder'),
        0,
        0,
        shoulderLiftDeg * deg
      );
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('RightShoulder'),
        0,
        0,
        -shoulderLiftDeg * deg
      );
    }

    if (Math.abs(this.joints.armSpreadDeg) > 0.1) {
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('LeftArm'),
        0,
        0,
        this.joints.armSpreadDeg * deg
      );
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('RightArm'),
        0,
        0,
        -this.joints.armSpreadDeg * deg
      );
    }

    if (Math.abs(this.joints.hipSwayDeg) > 0.1) {
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('Hips'),
        0,
        0,
        this.joints.hipSwayDeg * deg
      );
    }

    const legStanceDeg = this.joints.legStanceDeg ?? 0;
    if (Math.abs(legStanceDeg) > 0.1) {
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('LeftUpLeg'),
        0,
        0,
        legStanceDeg * deg
      );
      this.applyWorldSpaceJointOffset(
        this.boneByCanonical.get('RightUpLeg'),
        0,
        0,
        -legStanceDeg * deg
      );
    }
  }

  private buildLiveBoneAnchor(rest: RestBoneAnchor | null): AvatarBoneAnchorTransform | undefined {
    if (!rest) return undefined;
    rest.bone.getWorldPosition(_anchorLivePos);
    rest.bone.getWorldQuaternion(_anchorLiveQuat);
    _anchorLiveQuat.normalize();
    return {
      restPos: [rest.restPos.x, rest.restPos.y, rest.restPos.z],
      restQuat: [rest.restQuat.x, rest.restQuat.y, rest.restQuat.z, rest.restQuat.w],
      livePos: [_anchorLivePos.x, _anchorLivePos.y, _anchorLivePos.z],
      liveQuat: [_anchorLiveQuat.x, _anchorLiveQuat.y, _anchorLiveQuat.z, _anchorLiveQuat.w]
    };
  }

  /**
   * Extracts live world-space bone collision capsules, exact 3D quaternion bone-delta anchors,
   * and per-vertex `three-mesh-bvh` animated skin contact planes + velocities.
   */
  public extractSkeletonColliders(
    clothPositions?: Float32Array | null,
    outwardDirs?: Float32Array | null,
    skipSurfaceContacts = false,
    vertexLayers?: Float32Array | null,
    conformalConfig?: {
      readonly weights: Float32Array;
      readonly bindingKey: string;
      readonly indices?: Uint32Array | null;
      readonly lockedSeamPairs?: Uint32Array | null;
    } | null
  ): SkeletonColliderFrame | null {
    if (!this.currentRoot || this.presetId === 'dress-form' || !this.container.visible) {
      return null;
    }

    this.currentRoot.updateMatrixWorld(true);

    let hipsDx = 0;
    let hipsDy = 0;
    let hipsDz = 0;
    let hipsYaw = 0;
    let waistOffsetY = 0;
    let bodyFitScale = 1.06;
    let pelvisCenter: readonly [number, number, number] = [0, 0.94, 0];

    let chestCenter: readonly [number, number, number] = [0, 1.32, 0];
    let chestOffsetY = 0;
    let chestFitScale = 1.12;
    let chestYaw = 0;

    const hipsBone = this.boneByCanonical.get('Hips');
    const spineBone = this.boneByCanonical.get('Spine1') ?? this.boneByCanonical.get('Spine');
    const chestBone = this.boneByCanonical.get('Spine2') ?? spineBone;
    const neckBone = this.boneByCanonical.get('Neck');

    if (hipsBone && this.hasRestHips) {
      hipsBone.getWorldPosition(_hipsWorld);
      pelvisCenter = [_hipsWorld.x, _hipsWorld.y, _hipsWorld.z];
      hipsDx = Math.max(-0.18, Math.min(0.18, _hipsWorld.x - this.restHipsWorld.x));
      hipsDy = Math.max(-0.14, Math.min(0.14, _hipsWorld.y - this.restHipsWorld.y));
      hipsDz = Math.max(-0.18, Math.min(0.18, _hipsWorld.z - this.restHipsWorld.z));

      let anatomicalWaistY = _hipsWorld.y + 0.08;
      if (spineBone) {
        spineBone.getWorldPosition(_spineWorld);
        anatomicalWaistY = _hipsWorld.y * 0.45 + _spineWorld.y * 0.55;
      }
      waistOffsetY = Math.max(-0.12, Math.min(0.10, anatomicalWaistY - 1.04));

      const lHip = this.boneByCanonical.get('LeftUpLeg');
      const rHip = this.boneByCanonical.get('RightUpLeg');
      if (lHip && rHip) {
        lHip.getWorldPosition(_vecA);
        rHip.getWorldPosition(_vecB);
        const hipSpan = _vecA.distanceTo(_vecB);
        if (Number.isFinite(hipSpan) && hipSpan > 0.08) {
          bodyFitScale = Math.max(1.02, Math.min(1.22, (hipSpan / 0.175) * 1.04));
        }
      }

      hipsBone.getWorldQuaternion(_hipsQuat);
      _hipsEuler.setFromQuaternion(_hipsQuat, 'YXZ');
      let dyaw = _hipsEuler.y - this.restHipsYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      hipsYaw = dyaw;
    }

    if (chestBone) {
      chestBone.getWorldPosition(_chestWorld);
      let collarboneY = _chestWorld.y + 0.11;
      if (neckBone) {
        neckBone.getWorldPosition(_neckWorld);
        collarboneY = _chestWorld.y * 0.35 + _neckWorld.y * 0.65;
      }

      chestBone.getWorldQuaternion(_chestQuat);
      _chestEuler.setFromQuaternion(_chestQuat, 'YXZ');
      let dcyaw = _chestEuler.y - this.restChestYaw;
      while (dcyaw > Math.PI) dcyaw -= Math.PI * 2;
      while (dcyaw < -Math.PI) dcyaw += Math.PI * 2;
      chestYaw = dcyaw;

      const forwardOffsetM = 0.046;
      const fwdX = Math.sin(chestYaw) * forwardOffsetM;
      const fwdZ = Math.cos(chestYaw) * forwardOffsetM;
      chestCenter = [_chestWorld.x + fwdX, collarboneY, _chestWorld.z + fwdZ];
      chestOffsetY = Math.max(-0.10, Math.min(0.12, collarboneY - 1.38));

      const lArm = this.boneByCanonical.get('LeftArm');
      const rArm = this.boneByCanonical.get('RightArm');
      if (lArm && rArm) {
        lArm.getWorldPosition(_vecA);
        rArm.getWorldPosition(_vecB);
        const shoulderSpan = _vecA.distanceTo(_vecB);
        if (Number.isFinite(shoulderSpan) && shoulderSpan > 0.16) {
          chestFitScale = Math.max(1.26, Math.min(1.44, (shoulderSpan / 0.28) * 1.12));
        }
      }
    }

    const capsules: SkeletonColliderCapsule[] = [];
    if (this.calibratedCapsules.length > 0) {
      for (const spec of this.calibratedCapsules) {
        const bA = this.boneByCanonical.get(spec.boneA);
        const bB = this.boneByCanonical.get(spec.boneB);
        if (!bA || !bB) continue;
        bA.getWorldPosition(_vecA);
        bB.getWorldPosition(_vecB);
        if (!Number.isFinite(_vecA.x) || !Number.isFinite(_vecB.x)) continue;
        const isJointSphere = spec.boneA === spec.boneB;
        if (!isJointSphere && _vecA.distanceToSquared(_vecB) <= 0.0004) continue;

        // Inset horizontal pelvis cross-bar 35% laterally so its hemispherical caps match anatomical hip width
        if (spec.boneA === 'LeftUpLeg' && spec.boneB === 'RightUpLeg') {
          const midX = (_vecA.x + _vecB.x) * 0.5;
          const midY = (_vecA.y + _vecB.y) * 0.5;
          const midZ = (_vecA.z + _vecB.z) * 0.5;
          _vecA.set(midX + (_vecA.x - midX) * 0.65, midY + (_vecA.y - midY) * 0.65, midZ + (_vecA.z - midZ) * 0.65);
          _vecB.set(midX + (_vecB.x - midX) * 0.65, midY + (_vecB.y - midY) * 0.65, midZ + (_vecB.z - midZ) * 0.65);
        }

        // Apply exact morphed-mesh bone-local perpendicular offsets (keeps arm colliders 100% coaxial on morphed avatars!)
        if (spec.localOffsetA) {
          bA.getWorldQuaternion(_boneWorldQuat).normalize();
          _localOffVec
            .set(spec.localOffsetA[0], spec.localOffsetA[1], spec.localOffsetA[2])
            .applyQuaternion(_boneWorldQuat);
          _vecA.add(_localOffVec);
        }
        if (spec.localOffsetB) {
          bB.getWorldQuaternion(_boneWorldQuat).normalize();
          _localOffVec
            .set(spec.localOffsetB[0], spec.localOffsetB[1], spec.localOffsetB[2])
            .applyQuaternion(_boneWorldQuat);
          _vecB.add(_localOffVec);
        }

        // Apply live yaw-rotated front/back/vertical offset for pelvis/glute, upper-back & knee patella spheres
        if (spec.backOffsetM || spec.yOffsetM) {
          const refYaw = spec.anchorBone === 'Spine2' ? chestYaw : hipsYaw;
          const offX = Math.sin(refYaw) * (spec.backOffsetM ?? 0);
          const offZ = Math.cos(refYaw) * (spec.backOffsetM ?? 0);
          const offY = spec.yOffsetM ?? 0;
          _vecA.x += offX;
          _vecA.y += offY;
          _vecA.z += offZ;
          _vecB.x += offX;
          _vecB.y += offY;
          _vecB.z += offZ;
        }

        capsules.push({
          ax: _vecA.x,
          ay: _vecA.y,
          az: _vecA.z,
          bx: _vecB.x,
          by: _vecB.y,
          bz: _vecB.z,
          radius: spec.radiusA,
          radiusB: spec.radiusB,
          kind: spec.kind,
          side: spec.side ?? 'center'
        });
      }
    } else {
      for (const pair of HUMANOID_COLLIDER_BONE_PAIRS) {
        const bA = this.boneByCanonical.get(pair.boneA);
        const bB = this.boneByCanonical.get(pair.boneB);
        if (!bA || !bB) continue;
        bA.getWorldPosition(_vecA);
        bB.getWorldPosition(_vecB);
        if (
          Number.isFinite(_vecA.x) &&
          Number.isFinite(_vecB.x) &&
          _vecA.distanceToSquared(_vecB) > 0.0004
        ) {
          const pairSide: 'center' | 'left' | 'right' = pair.boneA.startsWith('Left')
            ? 'left'
            : pair.boneA.startsWith('Right')
              ? 'right'
              : 'center';
          capsules.push({
            ax: _vecA.x,
            ay: _vecA.y,
            az: _vecA.z,
            bx: _vecB.x,
            by: _vecB.y,
            bz: _vecB.z,
            radius: pair.radius,
            kind: pair.kind,
            side: pairSide
          });
        }
      }
    }

    // Track frame-to-frame pelvis motion deltas for smooth inertial skinning follow-through
    let pelvisFrameDelta: readonly [number, number, number] = [0, 0, 0];
    let pelvisYawDelta = 0;
    if (this.hasPrevPelvis) {
      const fdx = pelvisCenter[0] - this.prevPelvisPos.x;
      const fdy = pelvisCenter[1] - this.prevPelvisPos.y;
      const fdz = pelvisCenter[2] - this.prevPelvisPos.z;
      let dyaw = hipsYaw - this.prevHipsYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      // Guard against animation loop wrap discontinuities
      if (Math.hypot(fdx, fdy, fdz) < 0.08 && Math.abs(dyaw) < 0.35) {
        pelvisFrameDelta = [fdx, fdy, fdz];
        pelvisYawDelta = dyaw;
      }
    }
    this.prevPelvisPos.set(pelvisCenter[0], pelvisCenter[1], pelvisCenter[2]);
    this.prevHipsYaw = hipsYaw;
    this.hasPrevPelvis = true;

    // Always keep the animated three-mesh-bvh surface 1:1 with the live skeleton, morphs, and bounce
    // (<0.6ms fast direct LBS + refit) even on stride-skipped contact frames or while cloth sim is paused!
    let surfaceContacts: Float32Array | undefined;
    let conformalTargets: Float32Array | undefined;
    if (this.surfaceBvh) {
      if (this.surfaceDirty) {
        this.surfaceBvh.updateAnimatedSurface(pelvisCenter);
        this.surfaceDirty = false;
      }
      // CRITICAL COLLISION ACCURACY: Never skip/reuse stale previous-frame BVH contacts while the avatar is walking or moving!
      const mustQueryFresh = !skipSurfaceContacts || this.surfaceBvh.isSurfaceMoving;
      if (mustQueryFresh && clothPositions && clothPositions.length > 0) {
        surfaceContacts = this.surfaceBvh.extractClothSurfaceContacts(
          clothPositions,
          0.095,
          outwardDirs,
          hipsYaw,
          vertexLayers
        );
      }
      if (conformalConfig && clothPositions && clothPositions.length > 0) {
        conformalTargets = this.surfaceBvh.evaluateConformalElastomericTargets(
          clothPositions,
          conformalConfig.weights,
          conformalConfig.bindingKey,
          outwardDirs,
          hipsYaw,
          conformalConfig.indices,
          conformalConfig.lockedSeamPairs,
          vertexLayers
        );
      } else if (!conformalConfig && clothPositions && clothPositions.length > 0) {
        this.surfaceBvh.clearConformalBindings();
      }
    }

    this.lastSkeletonCapsules = capsules;

    return {
      hipsDelta: [hipsDx, hipsDy, hipsDz],
      hipsYawRad: hipsYaw,
      capsules,
      waistOffsetY,
      bodyFitScale,
      pelvisCenter,
      chestCenter,
      chestOffsetY,
      chestFitScale,
      chestYawRad: chestYaw,
      waistAnchor: this.buildLiveBoneAnchor(this.restWaistAnchor),
      bustAnchor: this.buildLiveBoneAnchor(this.restBustAnchor),
      collarAnchor: this.buildLiveBoneAnchor(this.restCollarAnchor),
      leftThighAnchor: this.buildLiveBoneAnchor(this.restLeftThighAnchor),
      leftShinAnchor: this.buildLiveBoneAnchor(this.restLeftShinAnchor),
      rightThighAnchor: this.buildLiveBoneAnchor(this.restRightThighAnchor),
      rightShinAnchor: this.buildLiveBoneAnchor(this.restRightShinAnchor),
      leftArmAnchor: this.buildLiveBoneAnchor(this.restLeftArmAnchor),
      leftForeArmAnchor: this.buildLiveBoneAnchor(this.restLeftForeArmAnchor),
      rightArmAnchor: this.buildLiveBoneAnchor(this.restRightArmAnchor),
      rightForeArmAnchor: this.buildLiveBoneAnchor(this.restRightForeArmAnchor),
      surfaceContacts,
      conformalTargets,
      pelvisFrameDelta,
      pelvisYawDelta
    };
  }

  public dispose(): void {
    this.clearCurrentAvatar();
    this.dermalNormalMap?.dispose();
    this.dermalNormalMap = null;
    this.dermalRoughnessMap?.dispose();
    this.dermalRoughnessMap = null;
    this.mixamoBank = null;
  }
}
