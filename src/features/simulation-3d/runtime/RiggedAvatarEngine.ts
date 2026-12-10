/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  DEFAULT_AVATAR_RIG_JOINTS,
  type AvatarBodyProfile,
  type AvatarBoneAnchorTransform,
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
  buildProceduralDanceClip,
  buildProceduralRunwayTurnClip,
  buildRestPoseClip,
  canonicalizeBoneName,
  computeAvatarNormalizationTransform,
  retargetAnimationClipForSkeleton,
  type BoneRestFrame
} from './avatar-rig-math';
import { AvatarSurfaceBVH, type CalibratedCapsuleSpec } from './AvatarSurfaceBVH';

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

interface RestBoneAnchor {
  readonly bone: THREE.Bone;
  readonly restPos: THREE.Vector3;
  readonly restQuat: THREE.Quaternion;
}

interface DonorClipBank {
  readonly clips: Map<AvatarMotionClipId, THREE.AnimationClip>;
  readonly restFrames: Map<string, BoneRestFrame>;
}

function captureSkeletonRestFrames(root: THREE.Object3D): Map<string, BoneRestFrame> {
  root.updateMatrixWorld(true);
  const frames = new Map<string, BoneRestFrame>();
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
 * Temporarily aligns an A-pose skeleton's upper arms & thighs into canonical T-pose
 * (`LeftArm -> +X`, `RightArm -> -X`, `UpLeg -> -Y`) to capture exact T-pose rest frames,
 * then restores the original bind quaternions. This guarantees Mixamo T-pose mocap clips
 * retarget onto MakeHuman/Unreal A-pose avatars with exact anatomical arm & leg angles!
 */
function captureCanonicalTPoseFrames(
  root: THREE.Object3D,
  boneByCanonical: ReadonlyMap<string, THREE.Bone>
): Map<string, BoneRestFrame> {
  root.updateMatrixWorld(true);
  const limbTargets: ReadonlyArray<readonly [string, string, THREE.Vector3]> = [
    ['LeftArm', 'LeftForeArm', new THREE.Vector3(1, 0, 0)],
    ['RightArm', 'RightForeArm', new THREE.Vector3(-1, 0, 0)],
    ['LeftUpLeg', 'LeftLeg', new THREE.Vector3(0, -1, 0)],
    ['RightUpLeg', 'RightLeg', new THREE.Vector3(0, -1, 0)]
  ];

  const saved: Array<{ readonly bone: THREE.Bone; readonly quat: THREE.Quaternion }> = [];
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
  const tPoseFrames = captureSkeletonRestFrames(root);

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
export class RiggedAvatarEngine {
  private readonly loader = new GLTFLoader();
  private readonly container = new THREE.Group();

  private mixamoBank: DonorClipBank | null = null;
  private bankPromise: Promise<void> | null = null;

  private currentRoot: THREE.Object3D | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<AvatarMotionClipId, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private boneByCanonical = new Map<string, THREE.Bone>();
  private targetTPoseFrames = new Map<string, BoneRestFrame>();
  private studioBodyMeshes: Array<{ readonly mesh: THREE.Mesh; readonly isJoint: boolean }> = [];

  private restHipsWorld = new THREE.Vector3(0, 0.94, 0);
  private restHipsYaw = 0;
  private restChestYaw = 0;
  private hasRestHips = false;

  private surfaceBvh: AvatarSurfaceBVH | null = null;
  private bodyProfile: AvatarBodyProfile | null = null;
  private calibratedCapsules: readonly CalibratedCapsuleSpec[] = [];
  private surfaceDirty = true;
  private restWaistAnchor: RestBoneAnchor | null = null;
  private restBustAnchor: RestBoneAnchor | null = null;
  private restCollarAnchor: RestBoneAnchor | null = null;
  private prevPelvisPos = new THREE.Vector3(0, 0.94, 0);
  private prevHipsYaw = 0;
  private hasPrevPelvis = false;

  private presetId: RiggedAvatarPresetId = 'rpm-female';
  private studioFinish: AvatarStudioFinishId = 'alabaster';
  private loadedModelName = 'Aria';
  private activeClipId: AvatarMotionClipId = 'idle';
  private motionPlaying = true;
  private motionSpeed = 1.0;
  private showSkeleton = false;
  private joints: AvatarRigJointOverrides = { ...DEFAULT_AVATAR_RIG_JOINTS };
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

  public getBodyProfile(): AvatarBodyProfile | null {
    return this.bodyProfile;
  }

  public projectClothOutsideSurface(
    positions: Float32Array,
    clearanceM = 0.0095,
    indices?: Uint32Array | null,
    outwardDirs?: Float32Array | null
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
      this.prevHipsYaw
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

  private ensureMotionBankLoaded(): Promise<void> {
    if (this.mixamoBank) return Promise.resolve();
    if (this.bankPromise) return this.bankPromise;

    this.bankPromise = (async () => {
      const clips = new Map<AvatarMotionClipId, THREE.AnimationClip>();
      let restFrames = new Map<string, BoneRestFrame>();
      try {
        const xbotGltf = await this.loader.loadAsync('/avatars/xbot.glb');
        restFrames = captureSkeletonRestFrames(xbotGltf.scene);
        for (const motion of AVATAR_MOTION_CATALOG) {
          const matched = xbotGltf.animations.find(c =>
            motion.candidateNames.some(cand => c.name.toLowerCase() === cand.toLowerCase())
          );
          if (matched) {
            clips.set(motion.id, matched.clone());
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
      if (this.currentRoot) {
        this.mixer.uncacheRoot(this.currentRoot);
      }
      this.mixer = null;
    }
    this.actions.clear();
    this.activeAction = null;
    this.boneByCanonical.clear();
    this.targetTPoseFrames.clear();
    this.studioBodyMeshes = [];
    this.hasRestHips = false;

    if (this.surfaceBvh) {
      this.surfaceBvh.dispose();
      this.surfaceBvh = null;
    }
    this.bodyProfile = null;
    this.surfaceDirty = true;
    this.restWaistAnchor = null;
    this.restBustAnchor = null;
    this.restCollarAnchor = null;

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
      meta.fallbackCdnUrl
    );
  }

  public async loadCustomUrl(blobUrl: string, label: string): Promise<RiggedAvatarRuntimeStatus> {
    this.presetId = 'custom-glb';
    this.lastError = null;
    return this.loadFromUrl(blobUrl, label || 'Custom Rig', 1.71, 0, [1, 1], false, null);
  }

  private buildStudioMaterial(finishId: AvatarStudioFinishId, isJoint: boolean): THREE.MeshPhysicalMaterial {
    const spec = AVATAR_STUDIO_FINISHES.find(f => f.id === finishId) ?? AVATAR_STUDIO_FINISHES[0];
    return new THREE.MeshPhysicalMaterial({
      color: isJoint ? spec.jointHex : spec.bodyHex,
      roughness: isJoint ? Math.max(0.28, spec.roughness - 0.08) : spec.roughness,
      metalness: isJoint ? Math.min(0.6, spec.metalness + 0.25) : spec.metalness,
      clearcoat: spec.clearcoat,
      clearcoatRoughness: 0.38,
      sheen: spec.sheen,
      sheenRoughness: 0.58,
      envMapIntensity: 0.92
    });
  }

  public setStudioFinish(finishId: AvatarStudioFinishId): void {
    this.studioFinish = finishId;
    if (this.studioBodyMeshes.length === 0) return;
    const bodyMat = this.buildStudioMaterial(finishId, false);
    const jointMat = this.buildStudioMaterial(finishId, true);
    for (const entry of this.studioBodyMeshes) {
      const oldMats = Array.isArray(entry.mesh.material)
        ? entry.mesh.material
        : [entry.mesh.material];
      for (const m of oldMats) {
        if (m && m !== bodyMat && m !== jointMat) m.dispose();
      }
      entry.mesh.material = entry.isJoint ? jointMat : bodyMat;
    }
  }

  private async loadFromUrl(
    primaryUrl: string,
    label: string,
    targetHeightM: number,
    facingYawRad: number,
    bodyScaleXZ: readonly [number, number],
    applyUnclothedStudioFinish: boolean,
    fallbackUrl: string | null
  ): Promise<RiggedAvatarRuntimeStatus> {
    const seq = ++this.loadSeq;
    try {
      const [gltf] = await Promise.all([
        this.loadGltfWithFallback(primaryUrl, fallbackUrl),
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

      // 1. Collect skeleton bones and apply sculpted unclothed CLO3D studio material
      const canonicalToBoneName = new Map<string, string>();
      const bodyStudioMat = applyUnclothedStudioFinish
        ? this.buildStudioMaterial(this.studioFinish, false)
        : null;
      const jointStudioMat = applyUnclothedStudioFinish
        ? this.buildStudioMaterial(this.studioFinish, true)
        : null;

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
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.userData = {
            ...mesh.userData,
            avatarZoneId: 'torso',
            avatarZoneLabel: `${label} Studio Avatar`
          };

          if (applyUnclothedStudioFinish && bodyStudioMat && jointStudioMat) {
            const origMatName = Array.isArray(mesh.material)
              ? (mesh.material[0]?.name ?? '')
              : (mesh.material?.name ?? '');
            const isJoint = /joint/i.test(origMatName) || /joint/i.test(mesh.name);
            const oldMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of oldMats) {
              if (m) m.dispose();
            }
            mesh.material = isJoint ? jointStudioMat : bodyStudioMat;
            this.studioBodyMeshes.push({ mesh, isJoint });
          } else {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              if (mat && 'envMapIntensity' in mat) {
                (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.88;
              }
            }
          }
        }
      });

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
      wrapper.updateMatrixWorld(true);
      _box3.setFromObject(wrapper);
      _box3.getCenter(_boxCenter);
      wrapper.position.set(-_boxCenter.x, -_box3.min.y, -_boxCenter.z);
      if (!Number.isFinite(wrapper.position.y)) {
        wrapper.position.set(0, offsetY, 0);
      }

      this.currentRoot = wrapper;
      this.container.add(wrapper);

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

      for (const motion of AVATAR_MOTION_CATALOG) {
        if (motion.id === 'runway-turn') {
          const turnClip = buildProceduralRunwayTurnClip(
            canonicalToBoneName,
            this.targetTPoseFrames
          );
          if (turnClip) {
            const action = this.mixer.clipAction(turnClip);
            action.loop = THREE.LoopRepeat;
            this.actions.set('runway-turn', action);
          }
          continue;
        }

        if (motion.id === 'samba') {
          const danceClip = buildProceduralDanceClip(
            canonicalToBoneName,
            this.targetTPoseFrames
          );
          if (danceClip) {
            const action = this.mixer.clipAction(danceClip);
            action.loop = THREE.LoopRepeat;
            this.actions.set('samba', action);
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

        // Priority 1: Bundled clip directly inside this GLB file (e.g. Xbot)
        const bundled = nativeClips.find(c =>
          motion.candidateNames.some(cand => c.name.toLowerCase() === cand.toLowerCase())
        );
        if (bundled) {
          const action = this.mixer.clipAction(bundled);
          action.loop = THREE.LoopRepeat;
          this.actions.set(motion.id, action);
          continue;
        }

        // Priority 2: Pure T-pose Mixamo donor bank conjugated into target's exact canonical T-pose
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

        this.surfaceBvh = new AvatarSurfaceBVH(wrapper);
        this.bodyProfile = this.surfaceBvh.scanBodyProfile(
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

  public setMotionClip(clipId: AvatarMotionClipId): void {
    this.activeClipId = clipId;
    const nextAction = this.actions.get(clipId);
    if (!nextAction || !this.mixer) return;

    if (this.activeAction && this.activeAction !== nextAction) {
      nextAction.reset();
      nextAction.enabled = true;
      nextAction.setEffectiveWeight(1);
      nextAction.setEffectiveTimeScale(this.motionSpeed);
      nextAction.play();
      this.activeAction.crossFadeTo(nextAction, 0.35, true);
    } else {
      nextAction.reset();
      nextAction.setEffectiveTimeScale(this.motionSpeed);
      nextAction.play();
    }
    this.activeAction = nextAction;
    if (!this.motionPlaying) {
      this.mixer.update(0.016);
    }
    this.surfaceDirty = true;
    this.surfaceBvh?.resetVelocityHistory();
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
    outwardDirs?: Float32Array | null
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
          kind: spec.kind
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
          capsules.push({
            ax: _vecA.x,
            ay: _vecA.y,
            az: _vecA.z,
            bx: _vecB.x,
            by: _vecB.y,
            bz: _vecB.z,
            radius: pair.radius,
            kind: pair.kind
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

    // Refit animated three-mesh-bvh surface when skeleton moved & extract per-vertex contact planes
    let surfaceContacts: Float32Array | undefined;
    if (this.surfaceBvh) {
      if (this.surfaceDirty) {
        this.surfaceBvh.updateAnimatedSurface(pelvisCenter);
        this.surfaceDirty = false;
      }
      if (clothPositions && clothPositions.length > 0) {
        surfaceContacts = this.surfaceBvh.extractClothSurfaceContacts(
          clothPositions,
          0.14,
          outwardDirs,
          hipsYaw
        );
      }
    }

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
      surfaceContacts,
      pelvisFrameDelta,
      pelvisYawDelta
    };
  }

  public dispose(): void {
    this.clearCurrentAvatar();
    this.mixamoBank = null;
  }
}
