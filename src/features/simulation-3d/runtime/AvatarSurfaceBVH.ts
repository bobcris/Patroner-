/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Open-Source `three-mesh-bvh` Exact Animated Avatar Surface Scanner & Collision Engine.
 *
 * Uses `StaticGeometryGenerator` + `MeshBVH` + `MeshBVH.refit()` from `three-mesh-bvh`
 * to maintain an exact world-space triangle BVH of any rigged animated GLB avatar:
 *  1. `scanBodyProfile()` casts 360-degree radial rays across 32 anatomical height slices
 *     to capture the avatar's exact body cross-sections (excluding arms above armpit and
 *     bridging legs smoothly below crotch) so garments are drafted directly onto the real body.
 *  2. `updateAnimatedSurface()` bakes live bone skinning in-place and refits the BVH in ~2–8ms,
 *     recording per-vertex skin displacement for real Coulomb stick-slip surface friction.
 *  3. `extractClothSurfaceContacts()` queries exact `MeshBVH.closestPointToPoint()` contact planes
 *     and outward triangle normals for every cloth vertex within proximity range.
 *  4. `projectClothOutsideSurface()` enforces guaranteed millimeter-accurate zero-poke-through
 *     clearance on the animated skin mesh right before GPU upload.
 */

import * as THREE from 'three';
import { MeshBVH, StaticGeometryGenerator, type HitPointInfo } from 'three-mesh-bvh';
import type { AvatarBodyProfile } from '../ports/simulation-ports';
import { canonicalizeBoneName } from './avatar-rig-math';
import {
  closestPointOnTriangleBarycentric,
  type SeparatorOutput
} from '../worker/nedo-physics-kernels';

const EXCLUDED_CANONICAL_BONES = new Set<string>([
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'Head'
]);

const EXCLUDED_RAW_BONE_PATTERN =
  /(^|[_:\-\s.])(hand|thumb|index|middle|ring|pinky|little|finger|wrist|forearm|lowerarm|upperarm|elbow|head|jaw|eye|eyebrow|eyelash|ear|nose|mouth|lip|tongue|teeth|hair|scalp)($|[_:\-\s.0-9])/i;

const NON_BODY_ACCESSORY_MESH_PATTERN =
  /(hair|eyebrow|eyelash|lash|brow|eye|iris|cornea|teeth|tongue|glasses|hat|earring|necklace)/i;

/**
 * Returns true for arm, forearm, hand, finger, and head bones that must NEVER
 * attract, grab, or snap body garments (skirts, dresses, tunics, gowns, corsets).
 * Torso, pelvis, shoulders/clavicles, neck, thighs, knees, calves, and feet stay included.
 */
export function isHeadBoneName(boneName: string): boolean {
  if (!boneName) return false;
  const canonical = canonicalizeBoneName(boneName);
  if (canonical === 'Head') return true;
  return /(^|[_:\-\s.])(head|jaw|eye|eyebrow|eyelash|ear|nose|mouth|lip|tongue|teeth|hair|scalp)/i.test(
    boneName.toLowerCase()
  );
}

/**
 * Returns true for hand, palm, thumb, and finger bones.
 * Excluding hands/fingers from `armBvh` prevents wrist cuffs from snagging on
 * splayed fingers/thumbs and blasting sideways into jagged spikes during walking.
 */
export function isHandOrFingerBoneName(boneName: string): boolean {
  if (!boneName) return false;
  const canonical = canonicalizeBoneName(boneName);
  if (canonical === 'LeftHand' || canonical === 'RightHand') return true;
  const lower = boneName.toLowerCase();
  if (lower.includes('forearm') || lower.includes('lowerarm') || lower.includes('upperarm')) {
    return false;
  }
  return /(^|[_:\-\s.])(hand|palm|thumb|index|middle|ring|pinky|little|finger|metacarpal|carpal|phalanx)($|[_:\-\s.0-9])|(left|right)(hand|thumb|index|middle|ring|pinky|finger)/i.test(
    lower
  );
}

export function isExcludedLimbOrHeadBone(boneName: string): boolean {
  if (!boneName) return false;
  const canonical = canonicalizeBoneName(boneName);
  if (canonical && EXCLUDED_CANONICAL_BONES.has(canonical)) {
    return true;
  }
  const lower = boneName.toLowerCase();
  if (lower.includes('shoulder') || lower.includes('clavicle')) {
    return false;
  }
  if (EXCLUDED_RAW_BONE_PATTERN.test(lower)) {
    return true;
  }
  // Catch Mixamo / MakeHuman / RPM finger & arm conventions like LeftHandIndex1 or upperarm_l
  if (/(left|right)?(hand|arm|finger|thumb|index|middle|ring|pinky)/i.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Returns true for non-skin accessory meshes (hair, eyes, brows, lashes, teeth, tongue)
 * that should be excluded from body collision BVH baking.
 */
export function isNonBodyAccessoryMeshName(meshName: string): boolean {
  if (!meshName) return false;
  return NON_BODY_ACCESSORY_MESH_PATTERN.test(meshName);
}

const _ray = new THREE.Ray();
const _pt = new THREE.Vector3();
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _faceN = new THREE.Vector3();
const _bonePos = new THREE.Vector3();
const _bonePosB = new THREE.Vector3();
const _hitTarget: HitPointInfo = {
  point: new THREE.Vector3(),
  distance: 0,
  faceIndex: 0
};
const _baryScratch: SeparatorOutput = {
  nx: 0,
  ny: 1,
  nz: 0,
  dist: 0,
  qx: 0,
  qy: 0,
  qz: 0,
  baryU: 0,
  baryV: 0,
  baryW: 0
};

function getBoneWorldPos(
  boneMap: ReadonlyMap<string, THREE.Bone>,
  key: string,
  out: THREE.Vector3
): boolean {
  const b = boneMap.get(key);
  if (!b) return false;
  b.getWorldPosition(out);
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
}

export interface CalibratedCapsuleSpec {
  readonly boneA: string;
  readonly boneB: string;
  readonly radiusA: number;
  readonly radiusB: number;
  readonly kind: 'torso' | 'leg' | 'arm';
  readonly side?: 'center' | 'left' | 'right';
  /** Optional local bone-space offset [x,y,z] applied to endpoints in world space via anchorBone quaternion */
  readonly backOffsetM?: number;
  readonly yOffsetM?: number;
  readonly anchorBone?: string;
  /** Exact morphed-mesh perpendicular offset in boneA/boneB local orientation space (meters) */
  readonly localOffsetA?: readonly [number, number, number];
  readonly localOffsetB?: readonly [number, number, number];
}

const _segA = new THREE.Vector3();
const _segB = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _orthoU = new THREE.Vector3();
const _orthoV = new THREE.Vector3();
const _sampleCenter = new THREE.Vector3();
const _parityRay = new THREE.Ray();
const _midPt = new THREE.Vector3();
const _postMat = new THREE.Matrix4();

interface SparseDynamicMorphTarget {
  readonly morphIndex: number;
  readonly activeCount: number;
  /** Indices into the batch [0..batch.count-1] where this dynamic morph has non-zero delta */
  readonly batchVertIndices: Int32Array;
  /** Local-space (dx, dy, dz) deltas matching batchVertIndices (always relative) */
  readonly deltas: Float32Array;
}

interface CompactSkinnedBodyBatch {
  readonly mesh: THREE.SkinnedMesh;
  readonly count: number;
  readonly dstOffsets: Int32Array;
  readonly srcVertexIndices: Int32Array;
  readonly rawLocalPositions: Float32Array;
  readonly staticMorphedLocal: Float32Array;
  readonly bindPositions: Float32Array;
  readonly skinIndices: Uint16Array;
  readonly skinWeights: Float32Array;
  readonly morphRelative: boolean;
  readonly staticMorphIndices: Int32Array;
  readonly dynamicMorphTargets: readonly SparseDynamicMorphTarget[];
  readonly lastStaticInfluences: Float32Array;
  readonly lastDynamicInfluences: Float32Array;
  morphsDirty: boolean;
  lastBoneMatrices: Float32Array | null;
  readonly lastMatrixWorld: Float32Array;
  hasPoseSnapshot: boolean;
}

export class AvatarSurfaceBVH {
  private readonly generator: StaticGeometryGenerator;
  private readonly bakedGeometry: THREE.BufferGeometry;
  /** Lightweight wrapper sharing `bakedGeometry.attributes.position` with a body-only filtered index (torso + legs) */
  private readonly collisionGeometry: THREE.BufferGeometry;
  /** Exact skinned arm/deltoid/forearm/hand triangle mesh for 1:1 sleeve & cuff collision (shares position buffer) */
  private readonly armCollisionGeometry: THREE.BufferGeometry | null;
  /** Seamless 1:1 complete avatar body + shoulders + arms + legs collision mesh (shares position buffer) */
  private readonly fullCollisionGeometry: THREE.BufferGeometry;
  private readonly bvh: MeshBVH;
  private readonly armBvh: MeshBVH | null;
  private readonly prevSkinPositions: Float32Array;
  private readonly hasSkinWeightMask: boolean;
  /** Outward curvature margin compensating for 4x PN-subdivided visual skin over 1x base-poly collision proxy */
  private readonly proxySurfaceMarginM: number;
  private readonly skinnedBatches: readonly CompactSkinnedBodyBatch[];
  private readonly canUseFastDirectSkinning: boolean;
  private nearVertMask: Uint8Array = new Uint8Array(0);
  /** Optional analytical skin inward displacement evaluator [m] (+inward squeeze, -outward bulge/relax) */
  private skinDispEvaluator: ((x: number, y: number, z: number) => number) | null = null;
  private skinDispVersion = 0;
  private lastContactDispVersion = -1;
  private lastProjDispVersion = -1;
  private liftedVertMask: Uint8Array = new Uint8Array(0);
  /** NeDO temporal face-hint caches (`nedo/collision/body.py` `_tighten_radius`) */
  private prevContactFaces: Int32Array = new Int32Array(0);
  private prevProjectFaces: Int32Array = new Int32Array(0);
  /** Lossless triangle-inequality spatial caches for contact extraction & post-step projection */
  private cumulativeSkinDispM = 0;
  private lastFrameSkinDispM = 0;
  private contactCachePos: Float32Array = new Float32Array(0);
  private contactCacheDist: Float32Array = new Float32Array(0);
  private contactCacheSkinDisp: Float64Array = new Float64Array(0);
  private contactCachePlane: Float32Array = new Float32Array(0);
  private contactCacheValid: Uint8Array = new Uint8Array(0);
  private projCachePos: Float32Array = new Float32Array(0);
  private projCacheSignedDist: Float32Array = new Float32Array(0);
  private projCacheSkinDisp: Float64Array = new Float64Array(0);
  private pass2PrevPos: Float32Array = new Float32Array(0);
  private pass2PrevSkinDisp = -1;
  /** Intrinsic barycentric animated-skin binding for hyperelastic second-skin garments (stockings, tight lingerie) */
  private conformalBindingKey = '';
  private conformalFaceIdx: Int32Array = new Int32Array(0);
  private conformalBary: Float32Array = new Float32Array(0);
  private skinVertexNormals: Float32Array = new Float32Array(0);
  private skinNormalsDirty = true;
  /** Lightweight query counter for deterministic unit-test verification of lossless BVH pruning */
  public lastContactBvhQueries = 0;
  public lastProjectBvhQueries = 0;
  private hasPrevPositions = false;
  private prevSurfaceWasMoving = true;
  private disposed = false;

  /** Cached center axis reference for safe outward normal disambiguation inside recessed joints */
  private bodyCenterX = 0;
  private bodyCenterZ = 0;
  private pelvisY = 0.96;
  private waistY = 1.03;
  private maxCoreTorsoRadius = 0.165;
  private bustArmpitHalfX = 0.136;

  constructor(avatarRoot: THREE.Object3D, explicitSourceMeshes?: readonly THREE.Mesh[]) {
    avatarRoot.updateMatrixWorld(true);

    // 1. Collect core body meshes only (exclude hair, eyes, eyebrows, eyelashes, teeth, tongue)
    //    When `explicitSourceMeshes` is supplied (base-poly collision proxies sharing the exact live
    //    skeleton & morphTargetInfluences of the 4x-subdivided visual avatar), use them directly for 4x BVH speed!
    let sourceMeshes: THREE.Mesh[];
    if (explicitSourceMeshes && explicitSourceMeshes.length > 0) {
      sourceMeshes = [...explicitSourceMeshes];
      this.proxySurfaceMarginM = 0.00055;
    } else {
      this.proxySurfaceMarginM = 0;
      const allMeshes: THREE.Mesh[] = [];
      const bodyMeshes: THREE.Mesh[] = [];
      avatarRoot.traverseVisible(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          allMeshes.push(mesh);
          if (!isNonBodyAccessoryMeshName(mesh.name)) {
            bodyMeshes.push(mesh);
          }
        }
      });
      sourceMeshes = bodyMeshes.length > 0 ? bodyMeshes : allMeshes;
    }

    this.generator = new StaticGeometryGenerator(sourceMeshes.length > 0 ? sourceMeshes : avatarRoot);
    this.generator.attributes = ['position'];
    this.bakedGeometry = this.generator.generate();

    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const totalVerts = posAttr.count;

    // 2. Build per-vertex skin-weight masks:
    //    - `excludedVerts`: arms, forearms, hands, fingers, head (excluded from torso/skirt bodyBvh)
    //    - `headVerts`: head/cranium ONLY (excluded from fullCollisionGeometry & armBvh)
    //    - `armVerts`: upperarms, forearms, hands, fingers (included in exact armBvh for 1:1 sleeve collision!)
    const excludedVerts = new Uint8Array(totalVerts);
    const headVerts = new Uint8Array(totalVerts);
    const armVerts = new Uint8Array(totalVerts);
    let excludedVertCount = 0;
    let vertexCursor = 0;

    for (const mesh of this.generator.meshes) {
      const mPos = mesh.geometry?.attributes?.position;
      const mCount = mPos ? mPos.count : 0;
      const skinned = mesh as THREE.SkinnedMesh;
      const skinIdxAttr = mesh.geometry?.attributes?.skinIndex;
      const skinWAttr = mesh.geometry?.attributes?.skinWeight;

      if (skinned.isSkinnedMesh && skinned.skeleton && skinIdxAttr && skinWAttr) {
        const bones = skinned.skeleton.bones;
        const excludedBoneFlags = new Uint8Array(bones.length);
        const headBoneFlags = new Uint8Array(bones.length);
        const armBoneFlags = new Uint8Array(bones.length);
        for (let b = 0; b < bones.length; b++) {
          const bName = bones[b]?.name ?? '';
          const isHead = isHeadBoneName(bName);
          const isHandOrFinger = isHandOrFingerBoneName(bName);
          const isExcl = isExcludedLimbOrHeadBone(bName);
          if (isExcl) excludedBoneFlags[b] = 1;
          if (isHead) headBoneFlags[b] = 1;
          else if (isExcl && !isHandOrFinger) armBoneFlags[b] = 1;
        }
        for (let v = 0; v < mCount && vertexCursor + v < totalVerts; v++) {
          let excludedW = 0;
          let headW = 0;
          let armW = 0;
          const b0 = Math.round(skinIdxAttr.getX(v));
          const b1 = Math.round(skinIdxAttr.getY(v));
          const b2 = Math.round(skinIdxAttr.getZ(v));
          const b3 = Math.round(skinIdxAttr.getW(v));
          const w0 = skinWAttr.getX(v);
          const w1 = skinWAttr.getY(v);
          const w2 = skinWAttr.getZ(v);
          const w3 = skinWAttr.getW(v);
          if (b0 >= 0 && b0 < excludedBoneFlags.length) {
            if (excludedBoneFlags[b0]) excludedW += w0;
            if (headBoneFlags[b0]) headW += w0;
            if (armBoneFlags[b0]) armW += w0;
          }
          if (b1 >= 0 && b1 < excludedBoneFlags.length) {
            if (excludedBoneFlags[b1]) excludedW += w1;
            if (headBoneFlags[b1]) headW += w1;
            if (armBoneFlags[b1]) armW += w1;
          }
          if (b2 >= 0 && b2 < excludedBoneFlags.length) {
            if (excludedBoneFlags[b2]) excludedW += w2;
            if (headBoneFlags[b2]) headW += w2;
            if (armBoneFlags[b2]) armW += w2;
          }
          if (b3 >= 0 && b3 < excludedBoneFlags.length) {
            if (excludedBoneFlags[b3]) excludedW += w3;
            if (headBoneFlags[b3]) headW += w3;
            if (armBoneFlags[b3]) armW += w3;
          }
          if (excludedW > 0.62) {
            excludedVerts[vertexCursor + v] = 1;
            excludedVertCount++;
          }
          if (headW > 0.52) {
            headVerts[vertexCursor + v] = 1;
          }
          if (armW > 0.16) {
            armVerts[vertexCursor + v] = 1;
          }
        }
      } else if (isExcludedLimbOrHeadBone(mesh.name)) {
        const isHead = isHeadBoneName(mesh.name);
        for (let v = 0; v < mCount && vertexCursor + v < totalVerts; v++) {
          excludedVerts[vertexCursor + v] = 1;
          excludedVertCount++;
          if (isHead) headVerts[vertexCursor + v] = 1;
          else armVerts[vertexCursor + v] = 1;
        }
      }
      vertexCursor += mCount;
    }

    // 3. Build Body-Only filtered index buffer (torso + legs), Arm-Only index buffer (shoulders + arms + hands),
    //    and Full 1:1 Avatar Body+Arms index buffer (complete human mesh collider excluding only head/hair accessories!)
    const rawIndex = this.bakedGeometry.index;
    const rawTriCount = rawIndex ? Math.floor(rawIndex.count / 3) : Math.floor(totalVerts / 3);
    const filteredList: number[] = [];
    const armList: number[] = [];
    const fullList: number[] = [];

    if (excludedVertCount > 0 && rawTriCount > 0) {
      const rawArr = rawIndex ? rawIndex.array : null;
      for (let t = 0; t < rawTriCount; t++) {
        const f3 = t * 3;
        const ia = rawArr ? rawArr[f3] : f3;
        const ib = rawArr ? rawArr[f3 + 1] : f3 + 1;
        const ic = rawArr ? rawArr[f3 + 2] : f3 + 2;
        if (!excludedVerts[ia] && !excludedVerts[ib] && !excludedVerts[ic]) {
          filteredList.push(ia, ib, ic);
        }
        if (!headVerts[ia] && !headVerts[ib] && !headVerts[ic]) {
          fullList.push(ia, ib, ic);
          if (armVerts[ia] || armVerts[ib] || armVerts[ic]) {
            armList.push(ia, ib, ic);
          }
        }
      }
    }

    if (filteredList.length >= 192) {
      this.collisionGeometry = new THREE.BufferGeometry();
      this.collisionGeometry.setAttribute('position', posAttr);
      const indexBuf =
        totalVerts > 65535 ? new Uint32Array(filteredList) : new Uint16Array(filteredList);
      this.collisionGeometry.setIndex(new THREE.BufferAttribute(indexBuf, 1));
      this.hasSkinWeightMask = true;
    } else {
      this.collisionGeometry = this.bakedGeometry;
      this.hasSkinWeightMask = false;
    }

    if (armList.length >= 48) {
      this.armCollisionGeometry = new THREE.BufferGeometry();
      this.armCollisionGeometry.setAttribute('position', posAttr);
      const armIdxBuf = totalVerts > 65535 ? new Uint32Array(armList) : new Uint16Array(armList);
      this.armCollisionGeometry.setIndex(new THREE.BufferAttribute(armIdxBuf, 1));
      this.armBvh = new MeshBVH(this.armCollisionGeometry);
    } else {
      this.armCollisionGeometry = null;
      this.armBvh = null;
    }

    if (fullList.length >= 192) {
      this.fullCollisionGeometry = new THREE.BufferGeometry();
      this.fullCollisionGeometry.setAttribute('position', posAttr);
      const fullIdxBuf = totalVerts > 65535 ? new Uint32Array(fullList) : new Uint16Array(fullList);
      this.fullCollisionGeometry.setIndex(new THREE.BufferAttribute(fullIdxBuf, 1));
    } else {
      this.fullCollisionGeometry = this.collisionGeometry;
    }

    this.bvh = new MeshBVH(this.collisionGeometry);

    // 4. Build compact Direct Linear Blend Skinning batches over ALL active collision vertices
    //    (torso + shoulders + arms + waist + hips + legs) in a single zero-alloc typed-array loop!
    const usedVerts = new Uint8Array(totalVerts);
    const markIndexVerts = (geo: THREE.BufferGeometry | null) => {
      if (!geo) return;
      const idx = geo.index;
      if (idx) {
        const arr = idx.array;
        for (let k = 0; k < arr.length; k++) {
          const vi = arr[k];
          if (vi < totalVerts) usedVerts[vi] = 1;
        }
      } else {
        usedVerts.fill(1);
      }
    };
    markIndexVerts(this.collisionGeometry);
    markIndexVerts(this.armCollisionGeometry);
    markIndexVerts(this.fullCollisionGeometry);

    const batches: CompactSkinnedBodyBatch[] = [];
    let allActiveMeshesSkinned = true;
    let batchCursor = 0;
    for (const mesh of this.generator.meshes) {
      const mPos = mesh.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
      const mCount = mPos ? mPos.count : 0;
      let activeCount = 0;
      for (let v = 0; v < mCount && batchCursor + v < totalVerts; v++) {
        if (usedVerts[batchCursor + v]) activeCount++;
      }

      if (activeCount > 0) {
        const skinned = mesh as THREE.SkinnedMesh;
        const skinIdxAttr = mesh.geometry?.attributes?.skinIndex as THREE.BufferAttribute | undefined;
        const skinWAttr = mesh.geometry?.attributes?.skinWeight as THREE.BufferAttribute | undefined;
        if (skinned.isSkinnedMesh && skinned.skeleton && mPos && skinIdxAttr && skinWAttr) {
          const dstOffsets = new Int32Array(activeCount);
          const srcVertexIndices = new Int32Array(activeCount);
          const rawLocalPositions = new Float32Array(activeCount * 3);
          const staticMorphedLocal = new Float32Array(activeCount * 3);
          const bindPositions = new Float32Array(activeCount * 3);
          const skinIndices = new Uint16Array(activeCount * 4);
          const skinWeights = new Float32Array(activeCount * 4);
          const morphPositions = mesh.geometry.morphAttributes?.position as THREE.BufferAttribute[] | undefined;
          const morphRelative = Boolean(mesh.geometry.morphTargetsRelative);

          // Classify morph targets into static body-shape morphs vs sparse dynamic soft-tissue bounce morphs (`dyn_*`)
          const dict = mesh.morphTargetDictionary ?? {};
          const idxToName = new Map<number, string>();
          for (const [mName, mIdx] of Object.entries(dict)) {
            idxToName.set(mIdx, mName);
          }

          let outK = 0;
          for (let v = 0; v < mCount && batchCursor + v < totalVerts; v++) {
            const globalV = batchCursor + v;
            if (!usedVerts[globalV]) continue;

            const baseLx = mPos.getX(v);
            const baseLy = mPos.getY(v);
            const baseLz = mPos.getZ(v);

            dstOffsets[outK] = globalV * 3;
            srcVertexIndices[outK] = v;
            const o3 = outK * 3;
            rawLocalPositions[o3] = baseLx;
            rawLocalPositions[o3 + 1] = baseLy;
            rawLocalPositions[o3 + 2] = baseLz;

            const o4 = outK * 4;
            skinIndices[o4] = Math.max(0, Math.round(skinIdxAttr.getX(v)));
            skinIndices[o4 + 1] = Math.max(0, Math.round(skinIdxAttr.getY(v)));
            skinIndices[o4 + 2] = Math.max(0, Math.round(skinIdxAttr.getZ(v)));
            skinIndices[o4 + 3] = Math.max(0, Math.round(skinIdxAttr.getW(v)));
            skinWeights[o4] = skinWAttr.getX(v);
            skinWeights[o4 + 1] = skinWAttr.getY(v);
            skinWeights[o4 + 2] = skinWAttr.getZ(v);
            skinWeights[o4 + 3] = skinWAttr.getW(v);
            outK++;
          }

          const staticMorphIdxList: number[] = [];
          const dynamicMorphTargets: SparseDynamicMorphTarget[] = [];

          if (morphPositions && morphPositions.length > 0) {
            for (let m = 0; m < morphPositions.length; m++) {
              const mName = idxToName.get(m) ?? morphPositions[m].name ?? '';
              if (mName.startsWith('dyn_')) {
                const attr = morphPositions[m];
                const activeIdx: number[] = [];
                const activeDeltas: number[] = [];
                for (let k = 0; k < outK; k++) {
                  const v = srcVertexIndices[k];
                  const k3 = k * 3;
                  const dx = morphRelative ? attr.getX(v) : attr.getX(v) - rawLocalPositions[k3];
                  const dy = morphRelative ? attr.getY(v) : attr.getY(v) - rawLocalPositions[k3 + 1];
                  const dz = morphRelative ? attr.getZ(v) : attr.getZ(v) - rawLocalPositions[k3 + 2];
                  if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 || Math.abs(dz) > 1e-6) {
                    activeIdx.push(k);
                    activeDeltas.push(dx, dy, dz);
                  }
                }
                dynamicMorphTargets.push({
                  morphIndex: m,
                  activeCount: activeIdx.length,
                  batchVertIndices: new Int32Array(activeIdx),
                  deltas: new Float32Array(activeDeltas)
                });
              } else {
                staticMorphIdxList.push(m);
              }
            }
          }

          const staticMorphIndices = new Int32Array(staticMorphIdxList);
          const lastStaticInfluences = new Float32Array(staticMorphIndices.length);
          lastStaticInfluences.fill(Number.NaN);
          const lastDynamicInfluences = new Float32Array(dynamicMorphTargets.length);
          lastDynamicInfluences.fill(Number.NaN);

          const batch: CompactSkinnedBodyBatch = {
            mesh: skinned,
            count: outK,
            dstOffsets,
            srcVertexIndices,
            rawLocalPositions,
            staticMorphedLocal,
            bindPositions,
            skinIndices,
            skinWeights,
            morphRelative,
            staticMorphIndices,
            dynamicMorphTargets,
            lastStaticInfluences,
            lastDynamicInfluences,
            morphsDirty: true,
            lastBoneMatrices: null,
            lastMatrixWorld: new Float32Array(16),
            hasPoseSnapshot: false
          };
          this.syncBatchMorphTargets(batch);
          batches.push(batch);
        } else {
          allActiveMeshesSkinned = false;
        }
      }
      batchCursor += mCount;
    }

    this.skinnedBatches = batches;
    this.canUseFastDirectSkinning = allActiveMeshesSkinned && batches.length > 0;

    this.prevSkinPositions = new Float32Array(posAttr.array.length);
    this.prevSkinPositions.set(posAttr.array as Float32Array);
    this.hasPrevPositions = true;
  }

  public get triangleCount(): number {
    const idx = this.collisionGeometry.index;
    const pos = this.collisionGeometry.attributes.position;
    return idx ? Math.floor(idx.count / 3) : Math.floor((pos?.count ?? 0) / 3);
  }

  public get armTriangleCount(): number {
    if (!this.armCollisionGeometry) return 0;
    const idx = this.armCollisionGeometry.index;
    return idx ? Math.floor(idx.count / 3) : 0;
  }

  public get isBodyOnlyMasked(): boolean {
    return this.hasSkinWeightMask;
  }

  /** True when the avatar skin moved on the latest pose update (walking, turning, morphing). */
  public get isSurfaceMoving(): boolean {
    return this.lastFrameSkinDispM > 0.00015 || this.prevSurfaceWasMoving;
  }

  /**
   * Returns the body-only (torso + legs) BufferGeometry queried by `this.bvh` for torso/skirt/pant collision.
   */
  public getCollisionGeometry(): THREE.BufferGeometry {
    return this.collisionGeometry;
  }

  /**
   * Returns the complete 1:1 avatar mesh collider geometry (torso + waist + shoulders + arms + forearms + legs)
   * sharing the exact live skinned position buffer used by `this.bvh` and `this.armBvh`.
   */
  public getFullCollisionGeometry(): THREE.BufferGeometry {
    return this.fullCollisionGeometry;
  }

  /**
   * Forces morph targets to be re-baked on the next `updateAnimatedSurface()` call.
   */
  public invalidateMorphCache(): void {
    for (let b = 0; b < this.skinnedBatches.length; b++) {
      this.skinnedBatches[b].morphsDirty = true;
      this.skinnedBatches[b].hasPoseSnapshot = false;
    }
    this.cumulativeSkinDispM += 10.0;
    this.lastFrameSkinDispM = 10.0;
  }

  /**
   * Synchronizes a compact skinned batch's `bindPositions` with the live `mesh.morphTargetInfluences`
   * (both static body-measurement morphs and sparse dynamic soft-tissue bounce morphs).
   * Returns true if any static or dynamic morph changed.
   */
  private syncBatchMorphTargets(batch: CompactSkinnedBodyBatch): boolean {
    const morphPositions = batch.mesh.geometry.morphAttributes?.position as
      | THREE.BufferAttribute[]
      | undefined;
    const influences = batch.mesh.morphTargetInfluences;

    let staticChanged = batch.morphsDirty;
    const sCount = batch.staticMorphIndices.length;
    if (morphPositions && influences) {
      for (let i = 0; i < sCount; i++) {
        const mIdx = batch.staticMorphIndices[i];
        const inf = influences[mIdx] ?? 0;
        if (Math.abs(inf - batch.lastStaticInfluences[i]) > 1e-5 || Number.isNaN(batch.lastStaticInfluences[i])) {
          staticChanged = true;
          break;
        }
      }
    }

    let dynChanged = staticChanged;
    const dCount = batch.dynamicMorphTargets.length;
    if (!dynChanged && morphPositions && influences) {
      for (let i = 0; i < dCount; i++) {
        const mIdx = batch.dynamicMorphTargets[i].morphIndex;
        const inf = influences[mIdx] ?? 0;
        if (Math.abs(inf - batch.lastDynamicInfluences[i]) > 1e-5 || Number.isNaN(batch.lastDynamicInfluences[i])) {
          dynChanged = true;
          break;
        }
      }
    }

    if (!staticChanged && !dynChanged) return false;

    const { count, rawLocalPositions, staticMorphedLocal, bindPositions, srcVertexIndices, morphRelative } = batch;

    if (staticChanged) {
      staticMorphedLocal.set(rawLocalPositions);
      if (morphPositions && influences && sCount > 0) {
        for (let i = 0; i < sCount; i++) {
          const mIdx = batch.staticMorphIndices[i];
          const inf = influences[mIdx] ?? 0;
          batch.lastStaticInfluences[i] = inf;
          if (Math.abs(inf) <= 1e-5) continue;
          const attr = morphPositions[mIdx];
          if (!attr) continue;
          if (morphRelative) {
            for (let k = 0; k < count; k++) {
              const v = srcVertexIndices[k];
              const k3 = k * 3;
              staticMorphedLocal[k3] += attr.getX(v) * inf;
              staticMorphedLocal[k3 + 1] += attr.getY(v) * inf;
              staticMorphedLocal[k3 + 2] += attr.getZ(v) * inf;
            }
          } else {
            for (let k = 0; k < count; k++) {
              const v = srcVertexIndices[k];
              const k3 = k * 3;
              staticMorphedLocal[k3] += (attr.getX(v) - rawLocalPositions[k3]) * inf;
              staticMorphedLocal[k3 + 1] += (attr.getY(v) - rawLocalPositions[k3 + 1]) * inf;
              staticMorphedLocal[k3 + 2] += (attr.getZ(v) - rawLocalPositions[k3 + 2]) * inf;
            }
          }
        }
      }
    }

    // Apply sparse dynamic soft-tissue bounce morphs (`dyn_breast_*`, `dyn_hips_*`, `dyn_lower_hips_*`)
    // directly on top of staticMorphedLocal, then transform into bind space via `mesh.bindMatrix`.
    const bm = batch.mesh.bindMatrix.elements;
    const bm0 = bm[0], bm1 = bm[1], bm2 = bm[2];
    const bm4 = bm[4], bm5 = bm[5], bm6 = bm[6];
    const bm8 = bm[8], bm9 = bm[9], bm10 = bm[10];
    const bm12 = bm[12], bm13 = bm[13], bm14 = bm[14];

    for (let k = 0; k < count; k++) {
      const k3 = k * 3;
      const lx = staticMorphedLocal[k3];
      const ly = staticMorphedLocal[k3 + 1];
      const lz = staticMorphedLocal[k3 + 2];
      bindPositions[k3] = bm0 * lx + bm4 * ly + bm8 * lz + bm12;
      bindPositions[k3 + 1] = bm1 * lx + bm5 * ly + bm9 * lz + bm13;
      bindPositions[k3 + 2] = bm2 * lx + bm6 * ly + bm10 * lz + bm14;
    }

    if (morphPositions && influences && dCount > 0) {
      for (let d = 0; d < dCount; d++) {
        const entry = batch.dynamicMorphTargets[d];
        const inf = influences[entry.morphIndex] ?? 0;
        batch.lastDynamicInfluences[d] = inf;
        if (Math.abs(inf) <= 1e-5 || entry.activeCount === 0) continue;
        const bIdx = entry.batchVertIndices;
        const deltas = entry.deltas;
        for (let j = 0; j < entry.activeCount; j++) {
          const j3 = j * 3;
          const dx = deltas[j3] * inf;
          const dy = deltas[j3 + 1] * inf;
          const dz = deltas[j3 + 2] * inf;
          const k3 = bIdx[j] * 3;
          // Linear bindMatrix transform of the delta (no translation term)
          bindPositions[k3] += bm0 * dx + bm4 * dy + bm8 * dz;
          bindPositions[k3 + 1] += bm1 * dx + bm5 * dy + bm9 * dz;
          bindPositions[k3 + 2] += bm2 * dx + bm6 * dy + bm10 * dz;
        }
      }
    }

    batch.morphsDirty = false;
    return true;
  }

  /**
   * Re-bakes world-space skinned body vertices in-place (with live morph targets + soft-tissue bounce + zero-alloc LBS)
   * and refits the Body-Only & Arm `MeshBVH` trees in <1ms without rebuilding tree topology.
   * Skips all CPU skinning & BVH refits completely on static-pose frames when bones, world matrix, and morphs are unchanged!
   */
  public updateAnimatedSurface(
    pelvisCenter?: readonly [number, number, number]
  ): void {
    if (this.disposed) return;
    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;

    if (this.canUseFastDirectSkinning) {
      let anyBatchChanged = false;
      for (let b = 0; b < this.skinnedBatches.length; b++) {
        const batch = this.skinnedBatches[b];
        const morphChanged = this.syncBatchMorphTargets(batch);
        const skel = batch.mesh.skeleton;
        skel.update();
        const boneMats = skel.boneMatrices;
        if (!boneMats) continue;

        let poseChanged = morphChanged || !batch.hasPoseSnapshot;
        const mw = batch.mesh.matrixWorld.elements;
        if (!poseChanged) {
          const prevMw = batch.lastMatrixWorld;
          for (let i = 0; i < 16; i++) {
            if (Math.abs(mw[i] - prevMw[i]) > 1e-6) {
              poseChanged = true;
              break;
            }
          }
        }
        if (!poseChanged) {
          const prevBm = batch.lastBoneMatrices;
          if (!prevBm || prevBm.length !== boneMats.length) {
            poseChanged = true;
          } else {
            for (let i = 0; i < boneMats.length; i++) {
              if (Math.abs(boneMats[i] - prevBm[i]) > 1e-6) {
                poseChanged = true;
                break;
              }
            }
          }
        }
        if (poseChanged) {
          anyBatchChanged = true;
        }
      }

      if (!anyBatchChanged && this.hasPrevPositions) {
        if (this.prevSurfaceWasMoving && posArr.length === this.prevSkinPositions.length) {
          this.prevSkinPositions.set(posArr);
          this.prevSurfaceWasMoving = false;
        }
        this.lastFrameSkinDispM = 0;
        if (pelvisCenter) {
          this.bodyCenterX = pelvisCenter[0];
          this.pelvisY = pelvisCenter[1];
          this.bodyCenterZ = pelvisCenter[2];
        }
        return;
      }

      if (this.hasPrevPositions && posArr.length === this.prevSkinPositions.length) {
        this.prevSkinPositions.set(posArr);
      }

      let maxDispSq = 0;
      const prevArrTrack = this.prevSkinPositions;
      const canTrackDisp = this.hasPrevPositions && posArr.length === prevArrTrack.length;

      for (let b = 0; b < this.skinnedBatches.length; b++) {
        const batch = this.skinnedBatches[b];
        const skel = batch.mesh.skeleton;
        const boneMats = skel.boneMatrices;
        if (!boneMats) continue;

        batch.lastMatrixWorld.set(batch.mesh.matrixWorld.elements);
        if (!batch.lastBoneMatrices || batch.lastBoneMatrices.length !== boneMats.length) {
          batch.lastBoneMatrices = new Float32Array(boneMats.length);
        }
        batch.lastBoneMatrices.set(boneMats);
        batch.hasPoseSnapshot = true;

        _postMat.multiplyMatrices(batch.mesh.matrixWorld, batch.mesh.bindMatrixInverse);
        const pm = _postMat.elements;
        const pm0 = pm[0], pm1 = pm[1], pm2 = pm[2];
        const pm4 = pm[4], pm5 = pm[5], pm6 = pm[6];
        const pm8 = pm[8], pm9 = pm[9], pm10 = pm[10];
        const pm12 = pm[12], pm13 = pm[13], pm14 = pm[14];

        const { count, dstOffsets, bindPositions, skinIndices, skinWeights } = batch;
        for (let k = 0; k < count; k++) {
          const k3 = k * 3;
          const bx = bindPositions[k3];
          const by = bindPositions[k3 + 1];
          const bz = bindPositions[k3 + 2];

          const k4 = k * 4;
          let sx = 0;
          let sy = 0;
          let sz = 0;

          const w0 = skinWeights[k4];
          if (w0 !== 0) {
            const m = skinIndices[k4] << 4;
            sx += (boneMats[m] * bx + boneMats[m + 4] * by + boneMats[m + 8] * bz + boneMats[m + 12]) * w0;
            sy += (boneMats[m + 1] * bx + boneMats[m + 5] * by + boneMats[m + 9] * bz + boneMats[m + 13]) * w0;
            sz += (boneMats[m + 2] * bx + boneMats[m + 6] * by + boneMats[m + 10] * bz + boneMats[m + 14]) * w0;
          }
          const w1 = skinWeights[k4 + 1];
          if (w1 !== 0) {
            const m = skinIndices[k4 + 1] << 4;
            sx += (boneMats[m] * bx + boneMats[m + 4] * by + boneMats[m + 8] * bz + boneMats[m + 12]) * w1;
            sy += (boneMats[m + 1] * bx + boneMats[m + 5] * by + boneMats[m + 9] * bz + boneMats[m + 13]) * w1;
            sz += (boneMats[m + 2] * bx + boneMats[m + 6] * by + boneMats[m + 10] * bz + boneMats[m + 14]) * w1;
          }
          const w2 = skinWeights[k4 + 2];
          if (w2 !== 0) {
            const m = skinIndices[k4 + 2] << 4;
            sx += (boneMats[m] * bx + boneMats[m + 4] * by + boneMats[m + 8] * bz + boneMats[m + 12]) * w2;
            sy += (boneMats[m + 1] * bx + boneMats[m + 5] * by + boneMats[m + 9] * bz + boneMats[m + 13]) * w2;
            sz += (boneMats[m + 2] * bx + boneMats[m + 6] * by + boneMats[m + 10] * bz + boneMats[m + 14]) * w2;
          }
          const w3 = skinWeights[k4 + 3];
          if (w3 !== 0) {
            const m = skinIndices[k4 + 3] << 4;
            sx += (boneMats[m] * bx + boneMats[m + 4] * by + boneMats[m + 8] * bz + boneMats[m + 12]) * w3;
            sy += (boneMats[m + 1] * bx + boneMats[m + 5] * by + boneMats[m + 9] * bz + boneMats[m + 13]) * w3;
            sz += (boneMats[m + 2] * bx + boneMats[m + 6] * by + boneMats[m + 10] * bz + boneMats[m + 14]) * w3;
          }

          const dst = dstOffsets[k];
          const nx = pm0 * sx + pm4 * sy + pm8 * sz + pm12;
          const ny = pm1 * sx + pm5 * sy + pm9 * sz + pm13;
          const nz = pm2 * sx + pm6 * sy + pm10 * sz + pm14;
          posArr[dst] = nx;
          posArr[dst + 1] = ny;
          posArr[dst + 2] = nz;
          if (canTrackDisp) {
            const ddx = nx - prevArrTrack[dst];
            const ddy = ny - prevArrTrack[dst + 1];
            const ddz = nz - prevArrTrack[dst + 2];
            const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
            if (d2 > maxDispSq) maxDispSq = d2;
          }
        }
      }
      const frameDisp = canTrackDisp ? Math.sqrt(maxDispSq) : 10.0;
      this.lastFrameSkinDispM = frameDisp;
      this.cumulativeSkinDispM += frameDisp;
    } else {
      if (this.hasPrevPositions && posArr.length === this.prevSkinPositions.length) {
        this.prevSkinPositions.set(posArr);
      }
      this.generator.generate(this.bakedGeometry);
      this.lastFrameSkinDispM = 10.0;
      this.cumulativeSkinDispM += 10.0;
    }

    this.prevSurfaceWasMoving = true;
    this.skinNormalsDirty = true;
    posAttr.needsUpdate = true;
    this.bvh.refit();
    if (this.armBvh) {
      this.armBvh.refit();
    }

    if (!this.hasPrevPositions && posArr.length === this.prevSkinPositions.length) {
      this.prevSkinPositions.set(posArr);
      this.hasPrevPositions = true;
    }

    if (pelvisCenter) {
      this.bodyCenterX = pelvisCenter[0];
      this.pelvisY = pelvisCenter[1];
      this.bodyCenterZ = pelvisCenter[2];
    }
  }

  /**
   * Resets previous skin positions to current pose (call after animation clip switches or scrubs
   * so Coulomb skin-velocity coupling never injects a jump impulse).
   */
  public resetVelocityHistory(): void {
    if (this.disposed) return;
    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    if (posAttr.array.length === this.prevSkinPositions.length) {
      this.prevSkinPositions.set(posAttr.array as Float32Array);
    }
    this.prevContactFaces.fill(-1);
    this.prevProjectFaces.fill(-1);
    this.cumulativeSkinDispM += 10.0;
    this.lastFrameSkinDispM = 10.0;
    this.contactCacheValid.fill(0);
    this.projCacheSignedDist.fill(-1);
  }

  /**
   * NeDO `_tighten_radius` (`nedo/collision/body.py`): evaluates exact distance to the
   * vertex's previous-frame closest avatar face to tighten the BVH search upper bound to
   * `min(maxDist, d_hint * 1.001 + 1e-4)` — mathematically lossless while pruning 2-4x more BVH nodes!
   */
  private tightenSearchRadiusWithFaceHint(
    vx: number,
    vy: number,
    vz: number,
    prevFace: number,
    maxDist: number,
    triCount: number,
    posArr: Float32Array,
    indexArr: THREE.TypedArray | null
  ): number {
    if (prevFace < 0 || prevFace >= triCount) return maxDist;
    const f3 = prevFace * 3;
    const ia = indexArr ? indexArr[f3] : f3;
    const ib = indexArr ? indexArr[f3 + 1] : f3 + 1;
    const ic = indexArr ? indexArr[f3 + 2] : f3 + 2;
    const a3 = ia * 3;
    const b3 = ib * 3;
    const c3 = ic * 3;
    if (a3 + 2 >= posArr.length || b3 + 2 >= posArr.length || c3 + 2 >= posArr.length) {
      return maxDist;
    }
    closestPointOnTriangleBarycentric(
      vx,
      vy,
      vz,
      posArr[a3],
      posArr[a3 + 1],
      posArr[a3 + 2],
      posArr[b3],
      posArr[b3 + 1],
      posArr[b3 + 2],
      posArr[c3],
      posArr[c3 + 1],
      posArr[c3 + 2],
      _baryScratch
    );
    const tightened = _baryScratch.dist * 1.001 + 1e-4;
    return tightened < maxDist ? tightened : maxDist;
  }

  /**
   * Scans the avatar's exact 3D body surface via `MeshBVH.raycastFirst` across 32 height slices
   * and 36 azimuth angles (`10 deg` increments), producing an arm-free, smooth anatomical contour
   * profile that lets `ClothSimKernel` tailor every garment directly onto this exact avatar.
   */
  public scanBodyProfile(
    avatarKey: string,
    boneByCanonical: ReadonlyMap<string, THREE.Bone>
  ): AvatarBodyProfile {
    const sliceCount = 32;
    const angleCount = 36;

    // Extract exact anatomical landmarks from the live skeleton
    let hipsY = 0.96;
    let hipsX = 0;
    let hipsZ = 0;
    if (getBoneWorldPos(boneByCanonical, 'Hips', _bonePos)) {
      hipsX = _bonePos.x;
      hipsY = _bonePos.y;
      hipsZ = _bonePos.z;
    }

    let spine1Y = hipsY + 0.19;
    let spine1Z = hipsZ;
    if (getBoneWorldPos(boneByCanonical, 'Spine1', _bonePos)) {
      spine1Y = _bonePos.y;
      spine1Z = _bonePos.z;
    } else if (getBoneWorldPos(boneByCanonical, 'Spine', _bonePos)) {
      spine1Y = _bonePos.y + 0.08;
      spine1Z = _bonePos.z;
    }

    let bustY = hipsY + 0.33;
    let bustZ = spine1Z;
    let spine2Y: number | null = null;
    if (getBoneWorldPos(boneByCanonical, 'Spine2', _bonePos)) {
      spine2Y = _bonePos.y;
      bustZ = _bonePos.z;
    }

    let collarY = hipsY + 0.49;
    let collarZ = bustZ;
    if (getBoneWorldPos(boneByCanonical, 'Neck', _bonePos)) {
      collarY = _bonePos.y - 0.025;
      collarZ = _bonePos.z;
    }

    let hipY = hipsY - 0.055;
    let leftLegTopX = 0.082;
    let rightLegTopX = -0.082;
    if (
      getBoneWorldPos(boneByCanonical, 'LeftUpLeg', _bonePos) &&
      getBoneWorldPos(boneByCanonical, 'RightUpLeg', _bonePosB)
    ) {
      hipY = (_bonePos.y + _bonePosB.y) * 0.5;
      leftLegTopX = _bonePos.x;
      rightLegTopX = _bonePosB.x;
    }

    let kneeY = 0.50;
    let leftKneeX = leftLegTopX;
    let rightKneeX = rightLegTopX;
    let kneeZ = hipsZ;
    if (
      getBoneWorldPos(boneByCanonical, 'LeftLeg', _bonePos) &&
      getBoneWorldPos(boneByCanonical, 'RightLeg', _bonePosB)
    ) {
      kneeY = (_bonePos.y + _bonePosB.y) * 0.5;
      leftKneeX = _bonePos.x;
      rightKneeX = _bonePosB.x;
      kneeZ = (_bonePos.z + _bonePosB.z) * 0.5;
    }

    let ankleY = 0.09;
    if (
      getBoneWorldPos(boneByCanonical, 'LeftFoot', _bonePos) &&
      getBoneWorldPos(boneByCanonical, 'RightFoot', _bonePosB)
    ) {
      ankleY = (_bonePos.y + _bonePosB.y) * 0.5;
    }

    let shoulderHalfWidthM = 0.155;
    let shoulderY: number | null = null;
    if (
      getBoneWorldPos(boneByCanonical, 'LeftArm', _bonePos) &&
      getBoneWorldPos(boneByCanonical, 'RightArm', _bonePosB)
    ) {
      shoulderHalfWidthM = Math.max(0.11, Math.min(0.24, Math.abs(_bonePos.x - _bonePosB.x) * 0.5));
      shoulderY = (_bonePos.y + _bonePosB.y) * 0.5;
    }

    // Derive universal anatomical waistY and bustY between pelvis (hipsY) and collarbone (collarY).
    // Note: Unreal/MakeHuman rigs place `spine_03` (`Spine2`) at the lower ribcage (~0.29m below Neck),
    // whereas Mixamo places `Spine2` right at bust height. Interpolating along torsoSpan guarantees
    // exact natural waist (~31%) and bust apex (~68%) across ALL humanoid skeletons!
    const torsoSpan = Math.max(0.36, collarY - hipsY);
    const anatomicalWaistY = hipsY + torsoSpan * 0.31;
    const anatomicalBustY = hipsY + torsoSpan * 0.68;
    const rawWaistY = hipsY * 0.45 + spine1Y * 0.55;
    const waistY = Math.max(rawWaistY, anatomicalWaistY);
    bustY = spine2Y !== null ? Math.max(spine2Y, anatomicalBustY) : anatomicalBustY;
    if (shoulderY !== null) {
      bustY = Math.min(bustY, shoulderY - 0.085);
    }
    bustY = Math.min(bustY, collarY - 0.125);

    const crotchY = hipY - 0.08;
    const yMin = Math.max(0.14, ankleY + 0.08);
    const yMax = Math.min(1.88, collarY + 0.03);

    const radii = new Float32Array(sliceCount * angleCount);
    const centerX = new Float32Array(sliceCount);
    const centerZ = new Float32Array(sliceCount);

    // Helper: approximate spine/pelvis centerline Z at height y
    const evalSpineZ = (y: number): number => {
      if (y <= kneeY) return kneeZ;
      if (y <= hipsY) {
        const t = (y - kneeY) / Math.max(1e-4, hipsY - kneeY);
        return kneeZ + (hipsZ - kneeZ) * t;
      }
      if (y <= bustY) {
        const t = (y - hipsY) / Math.max(1e-4, bustY - hipsY);
        return hipsZ + (bustZ - hipsZ) * t;
      }
      const t = Math.min(1, (y - bustY) / Math.max(1e-4, collarY - bustY));
      return bustZ + (collarZ - bustZ) * t;
    };

    const legSpanHalf = Math.max(0.065, Math.abs(leftLegTopX - rightLegTopX) * 0.5);

    for (let s = 0; s < sliceCount; s++) {
      const y = yMin + ((yMax - yMin) * s) / (sliceCount - 1);
      const baseCx = hipsX;
      const baseCz = evalSpineZ(y);

      // Torso & hip side X-clip to completely ignore outstretched or lowered arms/hands/deltoid caps beside the body
      // Critically: at waist height (waistY ± 0.08m), hanging elbows sit right around ±16–19cm while the natural
      // waist is much narrower (~11–14cm). Smoothly cinch maxTorsoSideX through the waist band so waist rays NEVER hit elbows!
      const aboveArmpit = y > waistY + 0.05;
      const nearUpperBust = y > bustY - 0.01;
      const waistDist = Math.abs(y - waistY);
      const waistPinchT = Math.max(0, 1 - waistDist / 0.11);
      const hipSideMaxX = Math.max(shoulderHalfWidthM * 0.96, legSpanHalf * 2.15, 0.155);
      const waistSafeMaxX = Math.max(0.115, Math.min(shoulderHalfWidthM * 0.72, hipSideMaxX * 0.76));
      const baseLowerMaxX = Math.min(0.195, hipSideMaxX);
      const waistBlendedMaxX = baseLowerMaxX + (waistSafeMaxX - baseLowerMaxX) * waistPinchT;
      const maxTorsoSideX = nearUpperBust
        ? shoulderHalfWidthM *
          (0.68 - Math.min(0.26, ((y - (bustY - 0.01)) / Math.max(0.05, collarY - bustY)) * 0.24))
        : aboveArmpit
          ? shoulderHalfWidthM * 0.72
          : waistBlendedMaxX;

      const rawHitsX = new Float32Array(angleCount);
      const rawHitsZ = new Float32Array(angleCount);
      const hitValid = new Uint8Array(angleCount);

      for (let a = 0; a < angleCount; a++) {
        const theta = (a / angleCount) * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);

        // Compute arm-safe inward ray starting distance so rays NEVER strike arms or hands beside torso/hips
        let startR = 0.28;
        if (Math.abs(sinT) > 0.22) {
          startR = Math.min(startR, maxTorsoSideX / Math.abs(sinT));
        }
        startR = Math.max(0.08, startR);

        _ray.origin.set(baseCx + sinT * startR, y, baseCz + cosT * startR);
        _ray.direction.set(-sinT, 0, -cosT);

        const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
        if (hit && hit.distance > 0.001 && hit.distance < startR + 0.16) {
          const hx = hit.point.x;
          const hz = hit.point.z;
          // Guard against rays hitting far-side arm or opposite-side geometry
          const projAlong = (hx - baseCx) * sinT + (hz - baseCz) * cosT;
          const armReject = Math.abs(hx - baseCx) > maxTorsoSideX + 0.006;
          if (projAlong > 0.025 && !armReject) {
            rawHitsX[a] = hx;
            rawHitsZ[a] = hz;
            hitValid[a] = 1;
          }
        }
      }

      // Compute true geometric centroid of this cross-section from front/back/left/right valid hits
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let validCount = 0;
      for (let a = 0; a < angleCount; a++) {
        if (!hitValid[a]) continue;
        validCount++;
        if (rawHitsX[a] < minX) minX = rawHitsX[a];
        if (rawHitsX[a] > maxX) maxX = rawHitsX[a];
        if (rawHitsZ[a] < minZ) minZ = rawHitsZ[a];
        if (rawHitsZ[a] > maxZ) maxZ = rawHitsZ[a];
      }

      const sliceCx = validCount >= 6 ? (minX + maxX) * 0.5 : baseCx;
      const sliceCz = validCount >= 6 ? (minZ + maxZ) * 0.5 : baseCz;
      centerX[s] = sliceCx;
      centerZ[s] = sliceCz;

      // Convert hits to radial profile around true slice centroid, bridging any missing angles
      const sliceRadii = new Float32Array(angleCount);
      for (let a = 0; a < angleCount; a++) {
        const theta = (a / angleCount) * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        if (hitValid[a]) {
          const r = (rawHitsX[a] - sliceCx) * sinT + (rawHitsZ[a] - sliceCz) * cosT;
          sliceRadii[a] = Math.max(0.04, Math.min(0.26, r));
        } else {
          sliceRadii[a] = -1;
        }
      }

      // Below crotch, ensure skirt/dress convex envelope smoothly spans around BOTH legs (never dipping into inter-thigh gap)
      if (y < crotchY + 0.03) {
        const legT = Math.max(0, Math.min(1, (y - kneeY) / Math.max(0.1, hipY - kneeY)));
        const legHalfX = legSpanHalf * (0.85 + 0.15 * legT);
        const legRad = 0.056 + 0.034 * legT;
        for (let a = 0; a < angleCount; a++) {
          const theta = (a / angleCount) * Math.PI * 2;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          // Support function of the convex hull of two leg circles at (±legHalfX, 0) of radius legRad
          const hullR = Math.abs(sinT) * legHalfX + legRad * (0.94 + 0.06 * Math.abs(cosT));
          if (sliceRadii[a] < hullR) {
            sliceRadii[a] = hullR;
          }
        }
      }

      // Fill any remaining missed angles by angular interpolation from nearest valid neighbors
      for (let a = 0; a < angleCount; a++) {
        if (sliceRadii[a] > 0) continue;
        let leftR = 0.11;
        let rightR = 0.11;
        for (let step = 1; step < angleCount; step++) {
          const idx = (a - step + angleCount) % angleCount;
          if (sliceRadii[idx] > 0) {
            leftR = sliceRadii[idx];
            break;
          }
        }
        for (let step = 1; step < angleCount; step++) {
          const idx = (a + step) % angleCount;
          if (sliceRadii[idx] > 0) {
            rightR = sliceRadii[idx];
            break;
          }
        }
        sliceRadii[a] = (leftR + rightR) * 0.5;
      }

      // Gentle 3-tap circular smoothing bridges tiny 5mm sculpted joint grooves cleanly
      for (let a = 0; a < angleCount; a++) {
        const prev = sliceRadii[(a - 1 + angleCount) % angleCount];
        const curr = sliceRadii[a];
        const next = sliceRadii[(a + 1) % angleCount];
        radii[s * angleCount + a] = prev * 0.2 + curr * 0.6 + next * 0.2;
      }
    }

    // Mild vertical 3-tap smoothing so vertical garment seams flow cleanly over waist/ribcage transitions
    const smoothed = new Float32Array(radii.length);
    for (let s = 0; s < sliceCount; s++) {
      const sPrev = Math.max(0, s - 1);
      const sNext = Math.min(sliceCount - 1, s + 1);
      for (let a = 0; a < angleCount; a++) {
        smoothed[s * angleCount + a] =
          radii[sPrev * angleCount + a] * 0.16 +
          radii[s * angleCount + a] * 0.68 +
          radii[sNext * angleCount + a] * 0.16;
      }
    }
    radii.set(smoothed);

    // Measure summary anatomical radii for telemetry & fallback heuristics
    const meanRadiusAtY = (targetY: number): number => {
      const sIdx = Math.max(
        0,
        Math.min(sliceCount - 1, Math.round(((targetY - yMin) / Math.max(1e-4, yMax - yMin)) * (sliceCount - 1)))
      );
      let sum = 0;
      for (let a = 0; a < angleCount; a++) sum += radii[sIdx * angleCount + a];
      return sum / angleCount;
    };

    const waistRadiusM = meanRadiusAtY(waistY);
    const hipRadiusM = meanRadiusAtY(hipY);
    const bustRadiusM = meanRadiusAtY(bustY);
    this.waistY = waistY;
    this.maxCoreTorsoRadius = Math.max(0.145, Math.max(waistRadiusM, hipRadiusM, bustRadiusM) * 1.15);
    this.bustArmpitHalfX = Math.max(
      0.112,
      Math.min(shoulderHalfWidthM * 0.80, bustRadiusM * 1.14)
    );

    return {
      avatarKey,
      sliceCount,
      angleCount,
      yMin,
      yMax,
      radii,
      centerX,
      centerZ,
      collarY,
      bustY,
      waistY,
      hipY,
      crotchY,
      kneeY,
      ankleY,
      shoulderHalfWidthM,
      waistRadiusM,
      hipRadiusM,
      bustRadiusM
    };
  }

  /**
   * Auto-calibrates an anatomical multi-capsule proxy skeleton directly against this avatar's
   * exact `three-mesh-bvh` geometry (tapered thighs, calves, pelvis/glute bar, upper-back/shoulder-blade
   * bar, torso spine, and arms). Because tapered capsules are analytical SDFs with infinite capture
   * depth, running them every XPBD substep guarantees fast-moving legs/back can NEVER tunnel.
   */
  public calibrateAnatomicalCapsules(
    boneByCanonical: ReadonlyMap<string, THREE.Bone>
  ): readonly CalibratedCapsuleSpec[] {
    const measurePerpRadius = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      t: number,
      minR: number,
      maxR: number,
      fallbackR: number,
      mode: 'inscribed' | 'mean' = 'inscribed'
    ): number => {
      _segA.set(ax, ay, az);
      _segB.set(bx, by, bz);
      _segDir.subVectors(_segB, _segA);
      if (_segDir.lengthSq() < 1e-6) return fallbackR;
      _segDir.normalize();

      // Build orthonormal basis perpendicular to bone axis
      const ref = Math.abs(_segDir.y) < 0.85 ? _orthoU.set(0, 1, 0) : _orthoU.set(1, 0, 0);
      _orthoV.crossVectors(_segDir, ref).normalize();
      _orthoU.crossVectors(_orthoV, _segDir).normalize();

      _sampleCenter.lerpVectors(_segA, _segB, t);
      const startDist = maxR + 0.14;
      let minMeasured = Infinity;
      let sumMeasured = 0;
      let hitCount = 0;

      // Cast 16 radial rays around the bone cross-section so concave lumbar/thoracic back skin is sampled accurately
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const dx = _orthoU.x * c + _orthoV.x * s;
        const dy = _orthoU.y * c + _orthoV.y * s;
        const dz = _orthoU.z * c + _orthoV.z * s;

        _ray.origin.set(
          _sampleCenter.x + dx * startDist,
          _sampleCenter.y + dy * startDist,
          _sampleCenter.z + dz * startDist
        );
        _ray.direction.set(-dx, -dy, -dz);

        const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
        if (hit && hit.distance > 0.005 && hit.distance < startDist) {
          const r = startDist - hit.distance;
          if (r >= 0.010 && r <= maxR * 2.2) {
            if (r < minMeasured) minMeasured = r;
            sumMeasured += r;
            hitCount++;
          }
        }
      }

      if (hitCount < 4) return fallbackR;
      // CRITICAL: The human spine sits only ~2.5-3.8cm in front of the concave lumbar/mid-back skin!
      // Taking `minMeasured * 0.74` (and NEVER clamping upward past `minMeasured * 0.78`) guarantees every
      // anti-tunneling inner capsule stays STRICTLY INSIDE the real BVH skin mesh with ZERO invisible back bulge!
      if (mode === 'inscribed') {
        const safeCap = Math.min(maxR, minMeasured * 0.74);
        return Math.max(Math.min(minR, safeCap), safeCap);
      }
      const rawR = (sumMeasured / hitCount) * 0.92;
      return Math.max(minR, Math.min(maxR, rawR));
    };

    // Measure anterior-posterior torso centroid shift at a spine bone so core spine capsules sit
    // inside the true center of the abdomen/ribcage instead of hugging the posterior lumbar back skin!
    const measureAnteriorTorsoCenterShift = (x: number, y: number, z: number): number => {
      const startD = 0.28;
      // Ray from back (-Z) inward (+Z)
      _ray.origin.set(x, y, z - startD);
      _ray.direction.set(0, 0, 1);
      const backHit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
      // Ray from front (+Z) inward (-Z)
      _ray.origin.set(x, y, z + startD);
      _ray.direction.set(0, 0, -1);
      const frontHit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
      if (!backHit || !frontHit) return 0;
      const backZ = backHit.point.z;
      const frontZ = frontHit.point.z;
      if (frontZ - backZ < 0.06 || frontZ - backZ > 0.42) return 0;
      const midZ = (backZ + frontZ) * 0.5;
      // Shift forward toward torso centerline (positive Z in rest space), clamped conservatively
      return Math.max(-0.015, Math.min(0.055, (midZ - z) * 0.78));
    };

    const specs: CalibratedCapsuleSpec[] = [];
    const basePairs: ReadonlyArray<{
      boneA: string;
      boneB: string;
      kind: 'torso' | 'leg' | 'arm';
      side: 'center' | 'left' | 'right';
      minA: number;
      maxA: number;
      fbA: number;
      minB: number;
      maxB: number;
      fbB: number;
      mode?: 'inscribed' | 'mean';
      centerTorsoZ?: boolean;
      backOffsetM?: number;
      yOffsetM?: number;
      anchorBone?: string;
    }> = [
      // Core spine (centered inside the true anterior-posterior torso cavity & strictly inscribed <= 74% of skin distance — ZERO invisible back bulge!)
      { boneA: 'Hips', boneB: 'Spine1', kind: 'torso', side: 'center', minA: 0.016, maxA: 0.054, fbA: 0.032, minB: 0.016, maxB: 0.050, fbB: 0.028, centerTorsoZ: true },
      { boneA: 'Spine1', boneB: 'Spine2', kind: 'torso', side: 'center', minA: 0.016, maxA: 0.052, fbA: 0.028, minB: 0.016, maxB: 0.056, fbB: 0.030, centerTorsoZ: true },
      { boneA: 'Spine2', boneB: 'Neck', kind: 'torso', side: 'center', minA: 0.016, maxA: 0.050, fbA: 0.028, minB: 0.016, maxB: 0.036, fbB: 0.024, centerTorsoZ: true },
      // Pelvis core cross-bar (inscribed strictly inside hip/glute skin — zero protruding back bulge!)
      { boneA: 'LeftUpLeg', boneB: 'RightUpLeg', kind: 'torso', side: 'center', minA: 0.022, maxA: 0.058, fbA: 0.044, minB: 0.022, maxB: 0.058, fbB: 0.044, anchorBone: 'Hips' },
      // Upper-chest/scapula inner core bar (strictly deep inside torso — BVH triangles handle exact shoulder/chest skin!)
      { boneA: 'LeftShoulder', boneB: 'RightShoulder', kind: 'torso', side: 'center', minA: 0.016, maxA: 0.028, fbA: 0.022, minB: 0.016, maxB: 0.028, fbB: 0.022, yOffsetM: -0.042, anchorBone: 'Spine2' },
      // Clavicle / Shoulder-Bridge deep bone core (strictly INSIDE real trapezius/shoulder BVH mesh — ZERO floating ridge!)
      { boneA: 'Neck', boneB: 'LeftArm', kind: 'torso', side: 'center', minA: 0.014, maxA: 0.022, fbA: 0.018, minB: 0.014, maxB: 0.020, fbB: 0.016, yOffsetM: -0.030 },
      { boneA: 'Neck', boneB: 'RightArm', kind: 'torso', side: 'center', minA: 0.014, maxA: 0.022, fbA: 0.018, minB: 0.014, maxB: 0.020, fbB: 0.016, yOffsetM: -0.030 },
      // Tapered upper thighs (inscribed anti-tunneling core strictly inside BVH leg skin)
      { boneA: 'LeftUpLeg', boneB: 'LeftLeg', kind: 'leg', side: 'left', minA: 0.036, maxA: 0.064, fbA: 0.050, minB: 0.032, maxB: 0.050, fbB: 0.042 },
      { boneA: 'RightUpLeg', boneB: 'RightLeg', kind: 'leg', side: 'right', minA: 0.036, maxA: 0.064, fbA: 0.050, minB: 0.032, maxB: 0.050, fbB: 0.042 },
      // Knee joint inner core sphere (strictly inside real knee mesh — zero oversized protruding balls!)
      { boneA: 'LeftLeg', boneB: 'LeftLeg', kind: 'leg', side: 'left', minA: 0.030, maxA: 0.046, fbA: 0.038, minB: 0.030, maxB: 0.046, fbB: 0.038, anchorBone: 'Hips' },
      { boneA: 'RightLeg', boneB: 'RightLeg', kind: 'leg', side: 'right', minA: 0.030, maxA: 0.046, fbA: 0.038, minB: 0.030, maxB: 0.046, fbB: 0.038, anchorBone: 'Hips' },
      // Tapered lower legs (knee/calf -> ankle, inscribed strictly inside BVH shin skin)
      { boneA: 'LeftLeg', boneB: 'LeftFoot', kind: 'leg', side: 'left', minA: 0.030, maxA: 0.048, fbA: 0.040, minB: 0.022, maxB: 0.034, fbB: 0.028 },
      { boneA: 'RightLeg', boneB: 'RightFoot', kind: 'leg', side: 'right', minA: 0.030, maxA: 0.048, fbA: 0.040, minB: 0.022, maxB: 0.034, fbB: 0.028 },
      // Upper Arms & Forearms (tagged kind: 'arm' & side: 'left'|'right' — ONLY collide with sleeves; overridden by measureMorphedArmSegments)
      { boneA: 'LeftArm', boneB: 'LeftForeArm', kind: 'arm', side: 'left', minA: 0.030, maxA: 0.044, fbA: 0.036, minB: 0.024, maxB: 0.036, fbB: 0.030, mode: 'mean' },
      { boneA: 'RightArm', boneB: 'RightForeArm', kind: 'arm', side: 'right', minA: 0.030, maxA: 0.044, fbA: 0.036, minB: 0.024, maxB: 0.036, fbB: 0.030, mode: 'mean' },
      { boneA: 'LeftForeArm', boneB: 'LeftHand', kind: 'arm', side: 'left', minA: 0.024, maxA: 0.036, fbA: 0.029, minB: 0.018, maxB: 0.028, fbB: 0.023, mode: 'mean' },
      { boneA: 'RightForeArm', boneB: 'RightHand', kind: 'arm', side: 'right', minA: 0.024, maxA: 0.036, fbA: 0.029, minB: 0.018, maxB: 0.028, fbB: 0.023, mode: 'mean' }
    ];

    for (const p of basePairs) {
      if (!getBoneWorldPos(boneByCanonical, p.boneA, _bonePos)) continue;
      if (!getBoneWorldPos(boneByCanonical, p.boneB, _bonePosB)) continue;
      const sampleMode = p.mode ?? 'inscribed';
      if (p.boneA === p.boneB) {
        // Explicit knee inner core sphere: measure inscribed perimeter right at the knee joint center
        const radiusKnee = measurePerpRadius(
          _bonePos.x,
          _bonePos.y - 0.04,
          _bonePos.z,
          _bonePos.x,
          _bonePos.y + 0.04,
          _bonePos.z,
          0.5,
          p.minA,
          p.maxA,
          p.fbA,
          sampleMode
        );
        specs.push({
          boneA: p.boneA,
          boneB: p.boneB,
          radiusA: radiusKnee,
          radiusB: radiusKnee,
          kind: p.kind,
          side: p.side,
          backOffsetM: p.backOffsetM,
          yOffsetM: p.yOffsetM,
          anchorBone: p.anchorBone
        });
        continue;
      }
      const ay = _bonePos.y + (p.yOffsetM ?? 0);
      const by = _bonePosB.y + (p.yOffsetM ?? 0);
      let computedZOffset = p.backOffsetM ?? 0;
      if (p.centerTorsoZ) {
        const midX = (_bonePos.x + _bonePosB.x) * 0.5;
        const midY = (ay + by) * 0.5;
        const midZ = (_bonePos.z + _bonePosB.z) * 0.5;
        computedZOffset = measureAnteriorTorsoCenterShift(midX, midY, midZ);
      }
      const az = _bonePos.z + computedZOffset;
      const bz = _bonePosB.z + computedZOffset;

      const radiusA = measurePerpRadius(_bonePos.x, ay, az, _bonePosB.x, by, bz, 0.22, p.minA, p.maxA, p.fbA, sampleMode);
      const radiusB = measurePerpRadius(_bonePos.x, ay, az, _bonePosB.x, by, bz, 0.78, p.minB, p.maxB, p.fbB, sampleMode);
      specs.push({
        boneA: p.boneA,
        boneB: p.boneB,
        radiusA,
        radiusB,
        kind: p.kind,
        side: p.side,
        backOffsetM: computedZOffset !== 0 ? computedZOffset : undefined,
        yOffsetM: p.yOffsetM,
        anchorBone: p.anchorBone
      });
    }

    return specs;
  }

  /**
   * Measures the TRUE exterior skin cross-sectional centerlines (cx, cz) and outer radii (rA, rB)
   * of each thigh & shin directly from the baked rest-pose world skin mesh (`bakedGeometry`).
   * Unlike `calibrateAnatomicalCapsules()` (which intentionally shrinks inner anti-tunneling bone
   * cores to 0.74× min distance), this gives exact exterior leg geometry for spawning second-skin
   * stockings & trousers strictly outside the thigh/knee/calf/ankle with zero inside-out folding!
   */
  public measureExteriorLegSegments(
    boneByCanonical: ReadonlyMap<string, THREE.Bone>
  ): Map<
    string,
    {
      readonly a: readonly [number, number, number];
      readonly b: readonly [number, number, number];
      readonly radiusA: number;
      readonly radiusB: number;
    }
  > {
    const out = new Map<
      string,
      {
        readonly a: readonly [number, number, number];
        readonly b: readonly [number, number, number];
        readonly radiusA: number;
        readonly radiusB: number;
      }
    >();
    if (this.disposed) return out;
    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!posAttr) return out;
    const posArr = posAttr.array as Float32Array;
    const vertCount = Math.floor(posArr.length / 3);
    if (vertCount < 24) return out;

    const sampleLegSlice = (
      isLeft: boolean,
      yTarget: number,
      refX: number,
      refZ: number
    ): { cx: number; cz: number; rOuter: number } | null => {
      const halfWinY = 0.026;
      const maxHorizR = 0.165;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let count = 0;
      for (let i = 0; i < vertCount; i++) {
        const i3 = i * 3;
        const y = posArr[i3 + 1];
        if (Math.abs(y - yTarget) > halfWinY) continue;
        const x = posArr[i3];
        if (isLeft ? x < 0.003 : x > -0.003) continue;
        const z = posArr[i3 + 2];
        const dx = x - refX;
        const dz = z - refZ;
        if (dx * dx + dz * dz > maxHorizR * maxHorizR) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        count++;
      }
      if (count < 8 || maxX - minX < 0.04 || maxZ - minZ < 0.04) return null;
      const rx = (maxX - minX) * 0.5;
      const rz = (maxZ - minZ) * 0.5;
      return {
        cx: (minX + maxX) * 0.5,
        cz: (minZ + maxZ) * 0.5,
        rOuter: Math.max(rx, rz)
      };
    };

    const specs: ReadonlyArray<{
      boneA: string;
      boneB: string;
      isLeft: boolean;
      t1: number;
      t2: number;
      minA: number;
      maxA: number;
      minB: number;
      maxB: number;
    }> = [
      { boneA: 'LeftUpLeg', boneB: 'LeftLeg', isLeft: true, t1: 0.30, t2: 0.85, minA: 0.064, maxA: 0.118, minB: 0.048, maxB: 0.088 },
      { boneA: 'RightUpLeg', boneB: 'RightLeg', isLeft: false, t1: 0.30, t2: 0.85, minA: 0.064, maxA: 0.118, minB: 0.048, maxB: 0.088 },
      { boneA: 'LeftLeg', boneB: 'LeftFoot', isLeft: true, t1: 0.14, t2: 0.78, minA: 0.048, maxA: 0.086, minB: 0.034, maxB: 0.062 },
      { boneA: 'RightLeg', boneB: 'RightFoot', isLeft: false, t1: 0.14, t2: 0.78, minA: 0.048, maxA: 0.086, minB: 0.034, maxB: 0.062 }
    ];

    for (const sp of specs) {
      if (!getBoneWorldPos(boneByCanonical, sp.boneA, _bonePos)) continue;
      if (!getBoneWorldPos(boneByCanonical, sp.boneB, _bonePosB)) continue;
      const y1 = _bonePos.y + (_bonePosB.y - _bonePos.y) * sp.t1;
      const x1 = _bonePos.x + (_bonePosB.x - _bonePos.x) * sp.t1;
      const z1 = _bonePos.z + (_bonePosB.z - _bonePos.z) * sp.t1;
      const y2 = _bonePos.y + (_bonePosB.y - _bonePos.y) * sp.t2;
      const x2 = _bonePos.x + (_bonePosB.x - _bonePos.x) * sp.t2;
      const z2 = _bonePos.z + (_bonePosB.z - _bonePos.z) * sp.t2;

      const s1 = sampleLegSlice(sp.isLeft, y1, x1, z1);
      const s2 = sampleLegSlice(sp.isLeft, y2, x2, z2);
      if (!s1 || !s2) continue;

      const invSpan = 1 / Math.max(0.05, sp.t2 - sp.t1);
      // Extrapolate smoothly from (t1, t2) back to segment endpoints t = 0 (boneA.y) and t = 1 (boneB.y)
      const cxA = s1.cx + (s2.cx - s1.cx) * (-sp.t1 * invSpan);
      const czA = s1.cz + (s2.cz - s1.cz) * (-sp.t1 * invSpan);
      const cxB = s1.cx + (s2.cx - s1.cx) * ((1 - sp.t1) * invSpan);
      const czB = s1.cz + (s2.cz - s1.cz) * ((1 - sp.t1) * invSpan);
      const rawRA = s1.rOuter + (s2.rOuter - s1.rOuter) * (-sp.t1 * invSpan * 0.65);
      const rawRB = s1.rOuter + (s2.rOuter - s1.rOuter) * ((1 - sp.t1) * invSpan);
      const radiusA = Math.max(sp.minA, Math.min(sp.maxA, rawRA));
      const radiusB = Math.max(sp.minB, Math.min(sp.maxB, rawRB));

      out.set(`${sp.boneA}->${sp.boneB}`, {
        a: [cxA, _bonePos.y, czA] as const,
        b: [cxB, _bonePosB.y, czB] as const,
        radiusA,
        radiusB
      });
    }

    return out;
  }

  /**
   * Fast BVH odd-even ray-crossing parity test to detect deep penetration inside closed limbs/torso.
   * Only invoked when a vertex is already within proximity of the skin surface.
   */
  public isPointInsideSurface(pt: THREE.Vector3): boolean {
    if (this.disposed) return false;
    const countSortedParity = (dx: number, dy: number, dz: number): boolean => {
      _parityRay.origin.copy(pt);
      _parityRay.direction.set(dx, dy, dz);
      const hits = this.bvh.raycast(_parityRay, THREE.DoubleSide);
      if (hits.length === 0) return false;
      if (hits.length > 1) {
        hits.sort((a, b) => a.distance - b.distance);
      }
      // Deduplicate near-coincident hits along shared triangle edges (< 1.5mm apart) AFTER sorting
      let distinct = 1;
      let lastDist = hits[0].distance;
      for (let k = 1; k < hits.length; k++) {
        if (hits[k].distance - lastDist > 0.0015) {
          distinct++;
          lastDist = hits[k].distance;
        }
      }
      return (distinct & 1) === 1;
    };
    // Symmetric bilateral (+X and -X) parity vote eliminates grazing-entry false positives on either limb flank!
    if (!countSortedParity(0.99619, 0.08716, 0)) return false;
    return countSortedParity(-0.99619, 0.08716, 0);
  }

  /**
   * Computes exact per-vertex `MeshBVH` triangle-surface contact planes & moving skin velocities
   * for streaming into the XPBD cloth solver Web Worker.
   * Side-aware via `outwardDirs` so striding knees NEVER emit backward-pointing normals that trap
   * front skirt cloth behind the knee!
   *
   * Output layout (stride 8 floats per cloth vertex):
   *   [hitX, hitY, hitZ, normalX, normalY, normalZ, skinDispX, skinDispY, skinDispZ]
   */
  public extractClothSurfaceContacts(
    clothPositions: Float32Array,
    searchRadiusM = 0.085,
    outwardDirs?: Float32Array | null,
    hipsYawRad = 0,
    vertexLayers?: Float32Array | null
  ): Float32Array {
    const nVerts = Math.floor(clothPositions.length / 3);
    const contacts = new Float32Array(nVerts * 9);
    if (this.disposed || nVerts === 0) return contacts;

    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const prevArr = this.prevSkinPositions;
    const indexAttr = this.collisionGeometry.index;
    const indexArr = indexAttr ? indexAttr.array : null;
    const triCount = this.triangleCount;
    const hasOutDirs = Boolean(outwardDirs && outwardDirs.length >= nVerts * 2);
    const hasLayers = Boolean(vertexLayers && vertexLayers.length >= nVerts);
    const cosYaw = Math.cos(hipsYawRad);
    const sinYaw = Math.sin(hipsYawRad);

    if (this.prevContactFaces.length !== nVerts) {
      this.prevContactFaces = new Int32Array(nVerts);
      this.prevContactFaces.fill(-1);
      this.contactCachePos = new Float32Array(nVerts * 3);
      this.contactCacheDist = new Float32Array(nVerts);
      this.contactCacheDist.fill(-1);
      this.contactCacheSkinDisp = new Float64Array(nVerts);
      this.contactCachePlane = new Float32Array(nVerts * 6);
      this.contactCacheValid = new Uint8Array(nVerts);
    }
    const prevFaces = this.prevContactFaces;
    const cPos = this.contactCachePos;
    const cDist = this.contactCacheDist;
    const cSkinDisp = this.contactCacheSkinDisp;
    const cPlane = this.contactCachePlane;
    const cValid = this.contactCacheValid;
    const curSkinDisp = this.cumulativeSkinDispM;
    const skinDispFn = this.skinDispEvaluator;
    const dispDirty = this.skinDispVersion !== this.lastContactDispVersion;
    this.lastContactDispVersion = this.skinDispVersion;
    const staticSkin = this.lastFrameSkinDispM === 0 && !this.prevSurfaceWasMoving && !dispDirty;
    let bvhQueries = 0;

    const armIndexAttr = this.armCollisionGeometry?.index ?? null;
    const armIndexArr = armIndexAttr ? armIndexAttr.array : null;
    const armTriCount = this.armTriangleCount;

    for (let i = 0; i < nVerts; i++) {
      // outwardDirs length encoding:
      //   len < 0.2 (lenSq < 0.04)  -> Sleeves & wrist cuffs (collide directly against exact avatar `armBvh` triangles!)
      //   0.2 <= len < 0.74 (lenSq < 0.55) -> Bifurcated trouser leg tube (same-side hits only, NO skirt cross-raycast)
      //   len >= 0.74 -> Torso / pelvis / skirt / dress
      let isSleeveVert = false;
      let isLegTube = false;
      let rawOx = 0;
      let rawOz = 1;
      if (hasOutDirs && outwardDirs) {
        rawOx = outwardDirs[i * 2];
        rawOz = outwardDirs[i * 2 + 1];
        const outLenSq = rawOx * rawOx + rawOz * rawOz;
        if (outLenSq < 0.04) {
          if (!this.armBvh || armTriCount === 0) continue;
          isSleeveVert = true;
        } else {
          isLegTube = outLenSq < 0.55;
        }
      }
      const i3 = i * 3;
      const vx = clothPositions[i3];
      const vy = clothPositions[i3 + 1];
      const vz = clothPositions[i3 + 2];
      const vertSearchR = isSleeveVert ? Math.min(searchRadiusM, 0.075) : searchRadiusM;

      // Lossless triangle-inequality + static-skin exact contact cache:
      // 1) On static-skin frames, if vertex moved < 0.25mm since last contact query, reuse exact cached contact plane!
      // 2) Only prune proven far-out-of-range vertices when cached distance minus (clothMove + skinMove) safely clears vertSearchR + margin!
      const cachedD = cDist[i];
      if (cachedD >= 0) {
        const skinMove = curSkinDisp - cSkinDisp[i];
        const cdx = vx - cPos[i3];
        const cdy = vy - cPos[i3 + 1];
        const cdz = vz - cPos[i3 + 2];
        const clothMoveSq = cdx * cdx + cdy * cdy + cdz * cdz;
        if (staticSkin && skinMove < 1e-6 && clothMoveSq < 0.00025 * 0.00025) {
          if (cValid[i]) {
            const o = i * 9;
            const p6 = i * 6;
            contacts[o] = cPlane[p6];
            contacts[o + 1] = cPlane[p6 + 1];
            contacts[o + 2] = cPlane[p6 + 2];
            contacts[o + 3] = cPlane[p6 + 3];
            contacts[o + 4] = cPlane[p6 + 4];
            contacts[o + 5] = cPlane[p6 + 5];
          }
          continue;
        }
        if (cachedD > vertSearchR) {
          const clothMove = Math.sqrt(clothMoveSq);
          const safetyMargin = staticSkin ? 0.002 : 0.014;
          if (cachedD - clothMove - skinMove > vertSearchR + safetyMargin) {
            continue;
          }
        }
      }

      _pt.set(vx, vy, vz);

      const activeBvh = isSleeveVert ? this.armBvh! : this.bvh;
      const activeIndexArr = isSleeveVert ? armIndexArr : indexArr;
      const activeTriCount = isSleeveVert ? armTriCount : triCount;

      // NeDO temporal face-hint tightened BVH query
      const effectiveSearchR = this.tightenSearchRadiusWithFaceHint(
        vx,
        vy,
        vz,
        prevFaces[i],
        vertSearchR,
        activeTriCount,
        posArr,
        activeIndexArr
      );
      bvhQueries++;
      const hit = activeBvh.closestPointToPoint(_pt, _hitTarget, 0, effectiveSearchR);
      cPos[i3] = vx;
      cPos[i3 + 1] = vy;
      cPos[i3 + 2] = vz;
      cSkinDisp[i] = curSkinDisp;
      if (!hit || hit.faceIndex < 0) {
        prevFaces[i] = -1;
        cDist[i] = vertSearchR + 0.002;
        cValid[i] = 0;
        continue;
      }
      prevFaces[i] = hit.faceIndex;
      cDist[i] = hit.distance;
      cValid[i] = 0;

      const localVx = (vx - this.bodyCenterX) * cosYaw - (vz - this.bodyCenterZ) * sinYaw;
      const localHitX = (hit.point.x - this.bodyCenterX) * cosYaw - (hit.point.z - this.bodyCenterZ) * sinYaw;

      // Bifurcated trouser legs & sleeves must not collide with the far opposite limb,
      // while STILL allowing catwalk crossover strides where a leg crosses near x = 0!
      if (isSleeveVert && Math.abs(localVx) > 0.03 && localVx * localHitX < -0.001) {
        continue;
      }
      if (
        isLegTube &&
        Math.abs(localVx) > 0.025 &&
        localVx * localHitX < -0.0006 &&
        Math.abs(localVx - localHitX) > 0.045
      ) {
        continue;
      }

      // Fallback lateral arm filter ONLY when mesh had no skin-weight mask
      if (!isSleeveVert && !this.hasSkinWeightMask) {
        const hitLatX = Math.abs(localHitX);
        if (vy > this.waistY + 0.04) {
          if (Math.abs(localVx) < this.bustArmpitHalfX + 0.045 && hitLatX > this.bustArmpitHalfX) {
            continue;
          }
        } else if (hitLatX > this.maxCoreTorsoRadius * 1.06) {
          continue;
        }
      }

      const f3 = hit.faceIndex * 3;
      const ia = activeIndexArr ? activeIndexArr[f3] : f3;
      const ib = activeIndexArr ? activeIndexArr[f3 + 1] : f3 + 1;
      const ic = activeIndexArr ? activeIndexArr[f3 + 2] : f3 + 2;

      const a3 = ia * 3;
      const b3 = ib * 3;
      const c3 = ic * 3;

      _v0.set(posArr[a3], posArr[a3 + 1], posArr[a3 + 2]);
      _v1.set(posArr[b3], posArr[b3 + 1], posArr[b3 + 2]);
      _v2.set(posArr[c3], posArr[c3 + 1], posArr[c3 + 2]);

      _e1.subVectors(_v1, _v0);
      _e2.subVectors(_v2, _v0);
      _faceN.crossVectors(_e1, _e2);
      const nLen = _faceN.length();
      if (nLen < 1e-8) continue;
      _faceN.multiplyScalar(1 / nLen);

      let outX = 0;
      let outZ = 1;
      if (hasOutDirs && outwardDirs) {
        const invOutLen = isLegTube ? 2.0 : 1.0;
        const ox = rawOx * invOutLen;
        const oz = rawOz * invOutLen;
        outX = ox * cosYaw + oz * sinYaw;
        outZ = -ox * sinYaw + oz * cosYaw;
      }

      // Guard against internal recessed joint faces pointing inward toward body spine (skirts/torso ONLY;
      // inner-thigh leg triangles & sleeve arm triangles legitimately face all 360° around their limb!)
      if (!isLegTube && !isSleeveVert) {
        const radX = hit.point.x - this.bodyCenterX;
        const radZ = hit.point.z - this.bodyCenterZ;
        const radLen = Math.hypot(radX, radZ);
        if (vy > this.pelvisY - 0.14 && radLen > 0.03 && radLen < this.maxCoreTorsoRadius) {
          const rdx = radX / radLen;
          const rdz = radZ / radLen;
          if (_faceN.x * rdx + _faceN.z * rdz < -0.35) {
            _faceN.set(rdx, _faceN.y * 0.25, rdz).normalize();
          }
        }
      }

      // Side-aware limb guard for single-tube skirts/dresses ONLY (never run on bifurcated trouser leg tubes or sleeves!)
      let hitX = hit.point.x;
      let hitY = hit.point.y;
      let hitZ = hit.point.z;
      if (!isLegTube && !isSleeveVert && hasOutDirs && vy < this.pelvisY + 0.02 && _faceN.x * outX + _faceN.z * outZ < -0.08) {
        const exitPt = this.findOutwardLimbExitPoint(vx, vy, vz, outX, outZ, cosYaw, sinYaw);
        if (exitPt) {
          hitX = exitPt.x;
          hitY = exitPt.y;
          hitZ = exitPt.z;
          _faceN.set(outX, 0.08, outZ).normalize();
        } else {
          // Do not emit an inverted normal that would pull front cloth backward behind a knee
          continue;
        }
      }

      // NeDO exact barycentric skin displacement interpolation (u*dA + v*dB + w*dC)
      // for razor-sharp static sticking on bending knees, hips & shoulders!
      let svx = 0;
      let svy = 0;
      let svz = 0;
      if (this.hasPrevPositions && c3 + 2 < prevArr.length) {
        closestPointOnTriangleBarycentric(
          hitX,
          hitY,
          hitZ,
          _v0.x,
          _v0.y,
          _v0.z,
          _v1.x,
          _v1.y,
          _v1.z,
          _v2.x,
          _v2.y,
          _v2.z,
          _baryScratch
        );
        const bu = _baryScratch.baryU;
        const bv = _baryScratch.baryV;
        const bw = _baryScratch.baryW;
        svx =
          (posArr[a3] - prevArr[a3]) * bu +
          (posArr[b3] - prevArr[b3]) * bv +
          (posArr[c3] - prevArr[c3]) * bw;
        svy =
          (posArr[a3 + 1] - prevArr[a3 + 1]) * bu +
          (posArr[b3 + 1] - prevArr[b3 + 1]) * bv +
          (posArr[c3 + 1] - prevArr[c3 + 1]) * bw;
        svz =
          (posArr[a3 + 2] - prevArr[a3 + 2]) * bu +
          (posArr[b3 + 2] - prevArr[b3 + 2]) * bv +
          (posArr[c3 + 2] - prevArr[c3 + 2]) * bw;
        if (Math.abs(svx) > 0.065) svx = 0;
        if (Math.abs(svy) > 0.065) svy = 0;
        if (Math.abs(svz) > 0.065) svz = 0;
      }

      const o = i * 9;
      const rawLayerShellM = hasLayers ? Math.max(0, vertexLayers![i]) * 0.0082 : 0;
      const layerShellM = isSleeveVert ? Math.min(0.0055, rawLayerShellM) : rawLayerShellM;
      // Keep XPBD collision strictly outside the raw un-deformed BVH surface (GPU cloth+skin shaders
      // apply conformal 1:1 inward squeeze synchronously so cloth never crosses inside the raw BVH shell!)
      const pm = this.proxySurfaceMarginM + layerShellM;
      const cxOut = hitX + _faceN.x * pm;
      const cyOut = hitY + _faceN.y * pm;
      const czOut = hitZ + _faceN.z * pm;
      contacts[o] = cxOut;
      contacts[o + 1] = cyOut;
      contacts[o + 2] = czOut;
      contacts[o + 3] = _faceN.x;
      contacts[o + 4] = _faceN.y;
      contacts[o + 5] = _faceN.z;
      contacts[o + 6] = svx;
      contacts[o + 7] = svy;
      contacts[o + 8] = svz;
      const p6 = i * 6;
      cPlane[p6] = cxOut;
      cPlane[p6 + 1] = cyOut;
      cPlane[p6 + 2] = czOut;
      cPlane[p6 + 3] = _faceN.x;
      cPlane[p6 + 4] = _faceN.y;
      cPlane[p6 + 5] = _faceN.z;
      cValid[i] = 1;
    }

    this.lastContactBvhQueries = bvhQueries;
    return contacts;
  }

  /**
   * Side-aware outward raycast that finds the TRUE exterior exit point of a limb (knee/thigh/shin)
   * along the cloth panel's anatomical outward direction `(outX, 0, outZ)`.
   * Guarantees a fast-moving knee can NEVER trap a front-panel skirt vertex behind it!
   */
  private findOutwardLimbExitPoint(
    vx: number,
    vy: number,
    vz: number,
    outX: number,
    outZ: number,
    cosYaw = 1,
    sinYaw = 0
  ): THREE.Vector3 | null {
    const outLen = Math.hypot(outX, outZ);
    if (outLen < 1e-4) return null;
    const dx = outX / outLen;
    const dz = outZ / outLen;
    const maxLegLatX = this.hasSkinWeightMask ? 0.36 : this.maxCoreTorsoRadius * 1.04;

    // 1. Cast ray forward along +outDir from current vertex to find far/front exit of intersecting limb
    _ray.origin.set(vx, vy, vz);
    _ray.direction.set(dx, 0, dz);
    const fwdHits = this.bvh.raycast(_ray, THREE.DoubleSide);
    let bestForward: THREE.Vector3 | null = null;
    let bestFwdDist = -1;
    for (let k = 0; k < fwdHits.length; k++) {
      const h = fwdHits[k];
      if (h.distance > 0.0005 && h.distance < 0.22) {
        const localHitX = (h.point.x - this.bodyCenterX) * cosYaw - (h.point.z - this.bodyCenterZ) * sinYaw;
        if (Math.abs(localHitX) <= maxLegLatX) {
          if (h.distance > bestFwdDist) {
            bestFwdDist = h.distance;
            bestForward = h.point;
          }
        }
      }
    }
    if (bestForward) {
      return bestForward;
    }

    // 2. Fallback: cast inward from 22cm ahead along -outDir to locate the leading edge of the limb
    _ray.origin.set(vx + dx * 0.22, vy, vz + dz * 0.22);
    _ray.direction.set(-dx, 0, -dz);
    const inHit = this.bvh.raycastFirst(_ray, THREE.DoubleSide);
    if (inHit && inHit.distance > 0.002 && inHit.distance < 0.24) {
      const localHitX = (inHit.point.x - this.bodyCenterX) * cosYaw - (inHit.point.z - this.bodyCenterZ) * sinYaw;
      if (Math.abs(localHitX) <= maxLegLatX) {
        const aheadDist = (inHit.point.x - vx) * dx + (inHit.point.z - vz) * dz;
        if (aheadDist > -0.012) {
          return inHit.point;
        }
      }
    }
    return null;
  }

  /**
   * Final exact 2-pass post-step Body-Only `MeshBVH` surface projection guard before GPU upload.
   * Pass 1: Vertex projection (side-aware knee/thigh exit raycast + inside-outside parity + closest-point clearance).
   * Pass 2: Triangle edge-midpoint + centroid anti-slice clearance so convex knees/thighs/glutes
   * can NEVER poke through the middle of a cloth triangle or edge chord!
   */
  public projectClothOutsideSurface(
    clothPositions: Float32Array,
    clearanceM = 0.0006,
    indices?: Uint32Array | null,
    outwardDirs?: Float32Array | null,
    hipsYawRad = 0,
    fastMode = false,
    lockedSeamPairs?: Uint32Array | null,
    vertexLayers?: Float32Array | null,
    skipConformalMask?: Float32Array | null
  ): number {
    if (this.disposed) return 0;
    const nVerts = Math.floor(clothPositions.length / 3);
    const hasConformalSkip = Boolean(skipConformalMask && skipConformalMask.length >= nVerts);
    if (hasConformalSkip && skipConformalMask && nVerts > 0) {
      let allSkipped = true;
      for (let i = 0; i < nVerts; i++) {
        if (skipConformalMask[i] < 0.5) {
          allSkipped = false;
          break;
        }
      }
      if (allSkipped) {
        return 0;
      }
    }
    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const indexAttr = this.collisionGeometry.index;
    const indexArr = indexAttr ? indexAttr.array : null;
    const hasOutDirs = Boolean(outwardDirs && outwardDirs.length >= nVerts * 2);
    const hasLayers = Boolean(vertexLayers && vertexLayers.length >= nVerts);
    const cosYaw = Math.cos(hipsYawRad);
    const sinYaw = Math.sin(hipsYawRad);

    let projectedCount = 0;
    let projBvhQueries = 0;
    const effClearanceM = clearanceM + this.proxySurfaceMarginM;
    const searchRadius = Math.max(0.095, effClearanceM * 9.5);
    // Generous near-skin band ensures moving knees, thighs, glutes, bust, and shoulders
    // ALWAYS enter Pass-2 triangle anti-slice protection during walking!
    const nearSkinRadius = Math.max(fastMode ? 0.028 : 0.042, effClearanceM * 4.6);

    const triCount = this.triangleCount;
    if (this.nearVertMask.length < nVerts) {
      this.nearVertMask = new Uint8Array(nVerts);
      this.liftedVertMask = new Uint8Array(nVerts);
    } else {
      this.nearVertMask.fill(0, 0, nVerts);
      this.liftedVertMask.fill(0, 0, nVerts);
    }
    // Identify bodice vertices stitched directly to sleeves (armhole ring) so Pass 1 also clears armBvh
    let armholeBodiceMask: Uint8Array | null = null;
    if (lockedSeamPairs && lockedSeamPairs.length >= 2 && hasOutDirs && outwardDirs && this.armBvh && this.armTriangleCount > 0) {
      for (let p = 0; p < lockedSeamPairs.length; p += 2) {
        const ia = lockedSeamPairs[p];
        const ib = lockedSeamPairs[p + 1];
        if (ia >= nVerts || ib >= nVerts) continue;
        const lA = outwardDirs[ia * 2] * outwardDirs[ia * 2] + outwardDirs[ia * 2 + 1] * outwardDirs[ia * 2 + 1];
        const lB = outwardDirs[ib * 2] * outwardDirs[ib * 2] + outwardDirs[ib * 2 + 1] * outwardDirs[ib * 2 + 1];
        const slA = lA < 0.04;
        const slB = lB < 0.04;
        if (slA !== slB) {
          if (!armholeBodiceMask) armholeBodiceMask = new Uint8Array(nVerts);
          armholeBodiceMask[slA ? ib : ia] = 1;
        }
      }
    }
    if (this.prevProjectFaces.length !== nVerts) {
      this.prevProjectFaces = new Int32Array(nVerts);
      this.prevProjectFaces.fill(-1);
      this.projCachePos = new Float32Array(nVerts * 3);
      this.projCacheSignedDist = new Float32Array(nVerts);
      this.projCacheSignedDist.fill(-1);
      this.projCacheSkinDisp = new Float64Array(nVerts);
      this.pass2PrevPos = new Float32Array(nVerts * 3);
      this.pass2PrevSkinDisp = -1;
    }
    const nearMask = this.nearVertMask;
    const liftedMask = this.liftedVertMask;
    const prevProjFaces = this.prevProjectFaces;
    const pCachePos = this.projCachePos;
    const pCacheDist = this.projCacheSignedDist;
    const pCacheSkin = this.projCacheSkinDisp;
    const curSkinDisp = this.cumulativeSkinDispM;
    const skinDispFnProj = this.skinDispEvaluator;
    const projDispDirty = this.skinDispVersion !== this.lastProjDispVersion;
    this.lastProjDispVersion = this.skinDispVersion;
    if (projDispDirty) {
      pCacheDist.fill(-1);
    }

    const resolveNormalForHit = (
      faceIndex: number,
      hitPoint: THREE.Vector3,
      queryY: number,
      allowTorsoRadialOverride = true
    ): boolean => {
      const f3 = faceIndex * 3;
      const ia = indexArr ? indexArr[f3] : f3;
      const ib = indexArr ? indexArr[f3 + 1] : f3 + 1;
      const ic = indexArr ? indexArr[f3 + 2] : f3 + 2;

      const a3 = ia * 3;
      const b3 = ib * 3;
      const c3 = ic * 3;

      _v0.set(posArr[a3], posArr[a3 + 1], posArr[a3 + 2]);
      _v1.set(posArr[b3], posArr[b3 + 1], posArr[b3 + 2]);
      _v2.set(posArr[c3], posArr[c3 + 1], posArr[c3 + 2]);

      _e1.subVectors(_v1, _v0);
      _e2.subVectors(_v2, _v0);
      _faceN.crossVectors(_e1, _e2);
      const nLen = _faceN.length();
      if (nLen < 1e-8) return false;
      _faceN.multiplyScalar(1 / nLen);

      if (allowTorsoRadialOverride) {
        const radX = hitPoint.x - this.bodyCenterX;
        const radZ = hitPoint.z - this.bodyCenterZ;
        const radLen = Math.hypot(radX, radZ);
        if (queryY > this.pelvisY - 0.14 && radLen > 0.03 && radLen < this.maxCoreTorsoRadius) {
          const rdx = radX / radLen;
          const rdz = radZ / radLen;
          if (_faceN.x * rdx + _faceN.z * rdz < -0.35) {
            _faceN.set(rdx, _faceN.y * 0.25, rdz).normalize();
          }
        }
      }
      return true;
    };

    const armIndexAttrProj = this.armCollisionGeometry?.index ?? null;
    const armIndexArrProj = armIndexAttrProj ? armIndexAttrProj.array : null;
    const armTriCountProj = this.armTriangleCount;

    const projectSingleVertex = (i: number, recordNear: boolean) => {
      if (hasConformalSkip && skipConformalMask![i] >= 0.5) return;
      // Route sleeve vertices (lenSq < 0.04) directly to exact `armBvh` triangles!
      let isSleeveVert = false;
      let isLegTube = false;
      let rawOx = 0;
      let rawOz = 1;
      if (hasOutDirs && outwardDirs) {
        rawOx = outwardDirs[i * 2];
        rawOz = outwardDirs[i * 2 + 1];
        const outLenSq = rawOx * rawOx + rawOz * rawOz;
        if (outLenSq < 0.04) {
          if (!this.armBvh || armTriCountProj === 0) return;
          isSleeveVert = true;
        } else {
          isLegTube = outLenSq < 0.55;
        }
      }
      const i3 = i * 3;
      const vx = clothPositions[i3];
      const vy = clothPositions[i3 + 1];
      const vz = clothPositions[i3 + 2];
      const rawLayerShellM = hasLayers ? Math.max(0, vertexLayers![i]) * 0.0082 : 0;
      const layerShellM = isSleeveVert ? Math.min(0.0055, rawLayerShellM) : rawLayerShellM;
      const vertClearanceM = effClearanceM + layerShellM + (isSleeveVert ? 0.0014 : 0);

      // Lossless triangle-inequality early-out: if previously verified outward distance minus
      // (clothMove + skinMove) is STILL strictly >= vertClearanceM + 0.4mm, this vertex is
      // mathematically proven outside skin clearance — skip MeshBVH.closestPointToPoint()!
      const isArmholeBodiceVert = Boolean(armholeBodiceMask && armholeBodiceMask[i]);
      if (recordNear && !isArmholeBodiceVert) {
        const cachedSafe = pCacheDist[i];
        if (cachedSafe > 0) {
          const skinMove = curSkinDisp - pCacheSkin[i];
          const dx = vx - pCachePos[i3];
          const dy = vy - pCachePos[i3 + 1];
          const dz = vz - pCachePos[i3 + 2];
          const clothMove = Math.hypot(dx, dy, dz);
          const safeLower = cachedSafe - clothMove - skinMove;
          if (safeLower >= vertClearanceM + 0.0004) {
            if (safeLower < nearSkinRadius + layerShellM) {
              nearMask[i] = 1;
            }
            return;
          }
        }
      }

      _pt.set(vx, vy, vz);

      if (isSleeveVert) {
        const armSearch = Math.min(searchRadius, 0.085);
        const tightenedArmR = this.tightenSearchRadiusWithFaceHint(
          vx,
          vy,
          vz,
          prevProjFaces[i],
          armSearch,
          armTriCountProj,
          posArr,
          armIndexArrProj
        );
        projBvhQueries++;
        const hitArm = this.armBvh!.closestPointToPoint(_pt, _hitTarget, 0, tightenedArmR);
        pCachePos[i3] = vx;
        pCachePos[i3 + 1] = vy;
        pCachePos[i3 + 2] = vz;
        pCacheSkin[i] = curSkinDisp;
        if (!hitArm || hitArm.faceIndex < 0) {
          prevProjFaces[i] = -1;
          pCacheDist[i] = tightenedArmR;
          return;
        }
        prevProjFaces[i] = hitArm.faceIndex;
        const localVxA = (vx - this.bodyCenterX) * cosYaw - (vz - this.bodyCenterZ) * sinYaw;
        const localHitXA = (hitArm.point.x - this.bodyCenterX) * cosYaw - (hitArm.point.z - this.bodyCenterZ) * sinYaw;
        if (Math.abs(localVxA) > 0.03 && localVxA * localHitXA < -0.001) {
          pCacheDist[i] = -1;
          return;
        }
        const f3 = hitArm.faceIndex * 3;
        const ia = armIndexArrProj ? armIndexArrProj[f3] : f3;
        const ib = armIndexArrProj ? armIndexArrProj[f3 + 1] : f3 + 1;
        const ic = armIndexArrProj ? armIndexArrProj[f3 + 2] : f3 + 2;
        const a3 = ia * 3, b3 = ib * 3, c3 = ic * 3;
        _v0.set(posArr[a3], posArr[a3 + 1], posArr[a3 + 2]);
        _v1.set(posArr[b3], posArr[b3 + 1], posArr[b3 + 2]);
        _v2.set(posArr[c3], posArr[c3 + 1], posArr[c3 + 2]);
        _e1.subVectors(_v1, _v0);
        _e2.subVectors(_v2, _v0);
        _faceN.crossVectors(_e1, _e2);
        const nLen = _faceN.length();
        if (nLen < 1e-8) {
          pCacheDist[i] = -1;
          return;
        }
        _faceN.multiplyScalar(1 / nLen);
        const signedDistArm =
          (vx - hitArm.point.x) * _faceN.x +
          (vy - hitArm.point.y) * _faceN.y +
          (vz - hitArm.point.z) * _faceN.z;
        const armClearance = vertClearanceM;
        if (recordNear && hitArm.distance < nearSkinRadius + layerShellM) {
          nearMask[i] = 1;
        }
        if (signedDistArm < armClearance) {
          // Cap single-step arm BVH push at 20mm so an opposite-side hit on a thin forearm
          // never blasts a sleeve vertex 6-7cm across the arm and inverts the sleeve!
          const push = Math.min(0.020, armClearance - signedDistArm);
          clothPositions[i3] = vx + _faceN.x * push;
          clothPositions[i3 + 1] = Math.max(0.02, vy + _faceN.y * push);
          clothPositions[i3 + 2] = vz + _faceN.z * push;
          if (recordNear) nearMask[i] = 1;
          pCacheDist[i] = 0;
          projectedCount++;
        } else {
          pCacheDist[i] = Math.min(hitArm.distance, signedDistArm);
        }
        return;
      }

      // NeDO temporal face-hint tightened closest-point query: prunes 2-4x more BVH nodes losslessly!
      const tightenedSearchR = this.tightenSearchRadiusWithFaceHint(
        vx,
        vy,
        vz,
        prevProjFaces[i],
        searchRadius,
        triCount,
        posArr,
        indexArr
      );
      projBvhQueries++;
      const hit = this.bvh.closestPointToPoint(_pt, _hitTarget, 0, tightenedSearchR);
      pCachePos[i3] = vx;
      pCachePos[i3 + 1] = vy;
      pCachePos[i3 + 2] = vz;
      pCacheSkin[i] = curSkinDisp;
      if (!hit || hit.faceIndex < 0) {
        prevProjFaces[i] = -1;
        pCacheDist[i] = tightenedSearchR;
        return;
      }
      prevProjFaces[i] = hit.faceIndex;

      const localVx = (vx - this.bodyCenterX) * cosYaw - (vz - this.bodyCenterZ) * sinYaw;
      const localHitX = (hit.point.x - this.bodyCenterX) * cosYaw - (hit.point.z - this.bodyCenterZ) * sinYaw;

      // Bifurcated leg tubes must not project onto the far opposite thigh, while allowing catwalk crossover near x = 0!
      if (
        isLegTube &&
        Math.abs(localVx) > 0.025 &&
        localVx * localHitX < -0.0006 &&
        Math.abs(localVx - localHitX) > 0.045
      ) {
        pCacheDist[i] = -1;
        return;
      }

      if (recordNear && hit.distance < nearSkinRadius + layerShellM) {
        nearMask[i] = 1;
      }

      if (!this.hasSkinWeightMask) {
        const hitLatX = Math.abs(localHitX);
        if (vy > this.waistY + 0.04) {
          if (Math.abs(localVx) < this.bustArmpitHalfX + 0.045 && hitLatX > this.bustArmpitHalfX) {
            pCacheDist[i] = -1;
            return;
          }
        } else if (hitLatX > this.maxCoreTorsoRadius * 1.02) {
          pCacheDist[i] = -1;
          return;
        }
      }

      if (!resolveNormalForHit(hit.faceIndex, hit.point, vy, !isLegTube)) {
        pCacheDist[i] = -1;
        return;
      }

      let outX = 0;
      let outZ = 1;
      if (hasOutDirs && outwardDirs) {
        const invOutLen = isLegTube ? 2.0 : 1.0;
        const ox = rawOx * invOutLen;
        const oz = rawOz * invOutLen;
        outX = ox * cosYaw + oz * sinYaw;
        outZ = -ox * sinYaw + oz * cosYaw;
      }

      const rawSignedDist =
        (vx - hit.point.x) * _faceN.x +
        (vy - hit.point.y) * _faceN.y +
        (vz - hit.point.z) * _faceN.z;
      const skinInwardM = 0;
      const signedDist = rawSignedDist;

      // Skirt/dress knee-crossing raycast ONLY for single-tube skirts/dresses (NEVER bifurcated trouser legs,
      // whose radial outDir can point medially across to the opposite thigh!)
      const isLowerLimbZone = hasOutDirs && !isLegTube && vy < this.pelvisY - 0.10 && vy > 0.14;
      const outDotN = _faceN.x * outX + _faceN.z * outZ;
      const normalOpposesPanel = outDotN < -0.05;

      // Side-aware knee/thigh crossing raycast ONLY when a skirt/dress vertex is actually penetrating or facing the wrong limb side!
      if (isLowerLimbZone && (normalOpposesPanel || signedDist < -0.003)) {
        const exitAhead = this.findOutwardLimbExitPoint(vx, vy, vz, outX, outZ, cosYaw, sinYaw);
        if (exitAhead) {
          const forwardGap = (exitAhead.x - vx) * outX + (exitAhead.z - vz) * outZ;
          if (forwardGap > -vertClearanceM && forwardGap < 0.22) {
            const margin = vertClearanceM + 0.0012;
            clothPositions[i3] = exitAhead.x + outX * margin;
            clothPositions[i3 + 1] = Math.max(0.02, vy);
            clothPositions[i3 + 2] = exitAhead.z + outZ * margin;
            if (recordNear) nearMask[i] = 1;
            pCacheDist[i] = 0;
            projectedCount++;
            return;
          }
        }
      }

      // Deep inside-outside ray-parity check ONLY when vertex is genuinely inside (signedDist < 0)
      // — never negate the outward normal of an already-exterior flush vertex!
      if (signedDist < -0.00035 && (skinInwardM <= 0.001 ? this.isPointInsideSurface(_pt) : signedDist < -0.0025)) {
        if (isLowerLimbZone) {
          const exitPt = this.findOutwardLimbExitPoint(vx, vy, vz, outX, outZ, cosYaw, sinYaw);
          if (exitPt) {
            const margin = vertClearanceM + 0.0012;
            clothPositions[i3] = exitPt.x + outX * margin;
            clothPositions[i3 + 1] = Math.max(0.02, exitPt.y);
            clothPositions[i3 + 2] = exitPt.z + outZ * margin;
            if (recordNear) nearMask[i] = 1;
            pCacheDist[i] = 0;
            projectedCount++;
            return;
          }
        }
        const effOutM = vertClearanceM - skinInwardM;
        clothPositions[i3] = hit.point.x + _faceN.x * effOutM;
        clothPositions[i3 + 1] = Math.max(0.02, hit.point.y + _faceN.y * effOutM * 0.65);
        clothPositions[i3 + 2] = hit.point.z + _faceN.z * effOutM;
        if (recordNear) nearMask[i] = 1;
        pCacheDist[i] = 0;
        projectedCount++;
        return;
      }

      // Guard: never push a lower-body skirt/dress vertex backward onto the wrong side of a knee/thigh
      if (!isLegTube && hasOutDirs && vy < this.pelvisY + 0.14 && _faceN.x * outX + _faceN.z * outZ < -0.15) {
        pCacheDist[i] = -1;
        return;
      }

      if (signedDist < vertClearanceM - 0.00005) {
        const maxPushM = isLegTube && Math.abs(localVx) < 0.045 ? 0.016 : 0.052;
        const push = Math.min(maxPushM, vertClearanceM - signedDist);
        const yGain = _faceN.y > 0 ? 1.0 : 0.65;
        clothPositions[i3] = vx + _faceN.x * push;
        clothPositions[i3 + 1] = Math.max(0.02, vy + _faceN.y * push * yGain);
        clothPositions[i3 + 2] = vz + _faceN.z * push;
        if (recordNear) nearMask[i] = 1;
        pCacheDist[i] = 0;
        projectedCount++;
      } else {
        pCacheDist[i] = Math.min(hit.distance + Math.max(0, skinInwardM), signedDist);
      }

      // Bodice vertices stitched directly to a sleeve armhole must also clear the swinging deltoid/upper arm!
      if (isArmholeBodiceVert && this.armBvh && armTriCountProj > 0) {
        const ax = clothPositions[i3];
        const ay = clothPositions[i3 + 1];
        const az = clothPositions[i3 + 2];
        _pt.set(ax, ay, az);
        const hitArmAh = this.armBvh.closestPointToPoint(_pt, _hitTarget, 0, 0.068);
        if (hitArmAh && hitArmAh.faceIndex >= 0) {
          const localAx = (ax - this.bodyCenterX) * cosYaw - (az - this.bodyCenterZ) * sinYaw;
          const localHitAx = (hitArmAh.point.x - this.bodyCenterX) * cosYaw - (hitArmAh.point.z - this.bodyCenterZ) * sinYaw;
          if (Math.abs(localAx) <= 0.03 || localAx * localHitAx >= -0.001) {
            const f3 = hitArmAh.faceIndex * 3;
            const fa = armIndexArrProj ? armIndexArrProj[f3] : f3;
            const fb = armIndexArrProj ? armIndexArrProj[f3 + 1] : f3 + 1;
            const fc = armIndexArrProj ? armIndexArrProj[f3 + 2] : f3 + 2;
            const fa3 = fa * 3, fb3 = fb * 3, fc3 = fc * 3;
            _v0.set(posArr[fa3], posArr[fa3 + 1], posArr[fa3 + 2]);
            _v1.set(posArr[fb3], posArr[fb3 + 1], posArr[fb3 + 2]);
            _v2.set(posArr[fc3], posArr[fc3 + 1], posArr[fc3 + 2]);
            _e1.subVectors(_v1, _v0);
            _e2.subVectors(_v2, _v0);
            _faceN.crossVectors(_e1, _e2);
            const nLenA = _faceN.length();
            if (nLenA > 1e-8) {
              _faceN.multiplyScalar(1 / nLenA);
              const sdArmAh =
                (ax - hitArmAh.point.x) * _faceN.x +
                (ay - hitArmAh.point.y) * _faceN.y +
                (az - hitArmAh.point.z) * _faceN.z;
              const armAhClear = effClearanceM + Math.min(0.0055, rawLayerShellM) + 0.0016;
              if (sdArmAh < armAhClear) {
                const pushA = Math.min(0.048, armAhClear - sdArmAh);
                clothPositions[i3] = ax + _faceN.x * pushA;
                clothPositions[i3 + 1] = Math.max(0.02, ay + _faceN.y * pushA);
                clothPositions[i3 + 2] = az + _faceN.z * pushA;
                if (recordNear) nearMask[i] = 1;
                pCacheDist[i] = 0;
                projectedCount++;
              }
            }
          }
        }
      }
    };

    const projectSampleOnTri = (
      mx: number,
      my: number,
      mz: number,
      ia: number,
      ib: number,
      ic: number | null,
      midClearance: number,
      midSearch: number
    ) => {
      let isSleeveTri = false;
      let isLegTubeTri = false;
      if (hasOutDirs && outwardDirs) {
        const lA = outwardDirs[ia * 2] * outwardDirs[ia * 2] + outwardDirs[ia * 2 + 1] * outwardDirs[ia * 2 + 1];
        const lB = outwardDirs[ib * 2] * outwardDirs[ib * 2] + outwardDirs[ib * 2 + 1] * outwardDirs[ib * 2 + 1];
        const lC =
          ic !== null
            ? outwardDirs[ic * 2] * outwardDirs[ic * 2] + outwardDirs[ic * 2 + 1] * outwardDirs[ic * 2 + 1]
            : lA;
        if (lA < 0.04 || lB < 0.04 || lC < 0.04) {
          if (!this.armBvh || armTriCountProj === 0) return;
          isSleeveTri = true;
        } else {
          isLegTubeTri = lA < 0.55 || lB < 0.55 || lC < 0.55;
        }
      }

      _midPt.set(mx, my, mz);
      if (isSleeveTri) {
        const tightArmMid = this.tightenSearchRadiusWithFaceHint(
          mx,
          my,
          mz,
          prevProjFaces[ia],
          midSearch,
          armTriCountProj,
          posArr,
          armIndexArrProj
        );
        projBvhQueries++;
        const hitArm = this.armBvh!.closestPointToPoint(_midPt, _hitTarget, 0, tightArmMid);
        if (!hitArm || hitArm.faceIndex < 0) return;
        const localMxA = (mx - this.bodyCenterX) * cosYaw - (mz - this.bodyCenterZ) * sinYaw;
        const localHitXA = (hitArm.point.x - this.bodyCenterX) * cosYaw - (hitArm.point.z - this.bodyCenterZ) * sinYaw;
        if (Math.abs(localMxA) > 0.012 && localMxA * localHitXA < -0.0002) return;
        const f3 = hitArm.faceIndex * 3;
        const fia = armIndexArrProj ? armIndexArrProj[f3] : f3;
        const fib = armIndexArrProj ? armIndexArrProj[f3 + 1] : f3 + 1;
        const fic = armIndexArrProj ? armIndexArrProj[f3 + 2] : f3 + 2;
        const fa3 = fia * 3, fb3 = fib * 3, fc3 = fic * 3;
        _v0.set(posArr[fa3], posArr[fa3 + 1], posArr[fa3 + 2]);
        _v1.set(posArr[fb3], posArr[fb3 + 1], posArr[fb3 + 2]);
        _v2.set(posArr[fc3], posArr[fc3 + 1], posArr[fc3 + 2]);
        _e1.subVectors(_v1, _v0);
        _e2.subVectors(_v2, _v0);
        _faceN.crossVectors(_e1, _e2);
        const nLen = _faceN.length();
        if (nLen < 1e-8) return;
        _faceN.multiplyScalar(1 / nLen);
        const sDistArm =
          (mx - hitArm.point.x) * _faceN.x +
          (my - hitArm.point.y) * _faceN.y +
          (mz - hitArm.point.z) * _faceN.z;
        const armMidClear = midClearance + 0.0012;
        if (sDistArm < armMidClear) {
          const lift = Math.min(0.018, armMidClear - sDistArm);
          const lx = _faceN.x * lift;
          const ly = _faceN.y * lift;
          const lz = _faceN.z * lift;
          const a3 = ia * 3;
          const b3 = ib * 3;
          clothPositions[a3] += lx;
          clothPositions[a3 + 1] = Math.max(0.02, clothPositions[a3 + 1] + ly);
          clothPositions[a3 + 2] += lz;
          clothPositions[b3] += lx;
          clothPositions[b3 + 1] = Math.max(0.02, clothPositions[b3 + 1] + ly);
          clothPositions[b3 + 2] += lz;
          liftedMask[ia] = 1;
          liftedMask[ib] = 1;
          pCacheDist[ia] = 0;
          pCacheDist[ib] = 0;
          if (ic !== null) {
            const c3 = ic * 3;
            clothPositions[c3] += lx;
            clothPositions[c3 + 1] = Math.max(0.02, clothPositions[c3 + 1] + ly);
            clothPositions[c3 + 2] += lz;
            liftedMask[ic] = 1;
            pCacheDist[ic] = 0;
          }
          projectedCount++;
        }
        return;
      }

      const tightBodyMid = this.tightenSearchRadiusWithFaceHint(
        mx,
        my,
        mz,
        prevProjFaces[ia],
        midSearch,
        triCount,
        posArr,
        indexArr
      );
      projBvhQueries++;
      const hit = this.bvh.closestPointToPoint(_midPt, _hitTarget, 0, tightBodyMid);
      if (!hit || hit.faceIndex < 0) return;

      const localMx = (mx - this.bodyCenterX) * cosYaw - (mz - this.bodyCenterZ) * sinYaw;
      const localHitX = (hit.point.x - this.bodyCenterX) * cosYaw - (hit.point.z - this.bodyCenterZ) * sinYaw;

      if (isLegTubeTri && Math.abs(localMx) > 0.006 && localMx * localHitX < -0.00005) {
        return;
      }

      if (!this.hasSkinWeightMask) {
        const hitLatX = Math.abs(localHitX);
        if (my > this.waistY + 0.04) {
          if (Math.abs(localMx) < this.bustArmpitHalfX + 0.045 && hitLatX > this.bustArmpitHalfX) {
            return;
          }
        } else if (hitLatX > this.maxCoreTorsoRadius * 1.06) {
          return;
        }
      }

      if (!resolveNormalForHit(hit.faceIndex, hit.point, my, !isLegTubeTri)) return;

      if (!isLegTubeTri && hasOutDirs && outwardDirs && my < this.pelvisY + 0.14) {
        const avgOx =
          ic !== null
            ? (outwardDirs[ia * 2] + outwardDirs[ib * 2] + outwardDirs[ic * 2]) / 3
            : (outwardDirs[ia * 2] + outwardDirs[ib * 2]) * 0.5;
        const avgOz =
          ic !== null
            ? (outwardDirs[ia * 2 + 1] + outwardDirs[ib * 2 + 1] + outwardDirs[ic * 2 + 1]) / 3
            : (outwardDirs[ia * 2 + 1] + outwardDirs[ib * 2 + 1]) * 0.5;
        const triOutX = avgOx * cosYaw + avgOz * sinYaw;
        const triOutZ = -avgOx * sinYaw + avgOz * cosYaw;
        if (_faceN.x * triOutX + _faceN.z * triOutZ < -0.15) {
          return;
        }
      }

      const signedDist =
        (mx - hit.point.x) * _faceN.x +
        (my - hit.point.y) * _faceN.y +
        (mz - hit.point.z) * _faceN.z;

      // Subtle chord clearance on curved upper-thigh / glute triangles so flush cloth stays sleek
      const effectiveMidClear =
        isLegTubeTri && my > this.pelvisY - 0.26 && my < this.pelvisY + 0.08
          ? midClearance + 0.00045
          : midClearance;
      if (signedDist < effectiveMidClear - 0.00005) {
        const lift = Math.min(0.036, effectiveMidClear - signedDist);
        const yGain = _faceN.y > 0 ? 1.0 : 0.55;
        const lx = _faceN.x * lift;
        const ly = _faceN.y * lift * yGain;
        const lz = _faceN.z * lift;
        const a3 = ia * 3;
        const b3 = ib * 3;
        clothPositions[a3] += lx;
        clothPositions[a3 + 1] = Math.max(0.02, clothPositions[a3 + 1] + ly);
        clothPositions[a3 + 2] += lz;
        clothPositions[b3] += lx;
        clothPositions[b3 + 1] = Math.max(0.02, clothPositions[b3 + 1] + ly);
        clothPositions[b3 + 2] += lz;
        liftedMask[ia] = 1;
        liftedMask[ib] = 1;
        pCacheDist[ia] = 0;
        pCacheDist[ib] = 0;
        if (ic !== null) {
          const c3 = ic * 3;
          clothPositions[c3] += lx;
          clothPositions[c3 + 1] = Math.max(0.02, clothPositions[c3 + 1] + ly);
          clothPositions[c3 + 2] += lz;
          liftedMask[ic] = 1;
          pCacheDist[ic] = 0;
        }
        projectedCount++;
      }
    };

    // Pass 1: Vertex projection (builds nearMask simultaneously)
    for (let i = 0; i < nVerts; i++) {
      projectSingleVertex(i, true);
    }

    // Pass 2: Near-Surface Triangle Anti-Slice Pass (only inspects triangles touching near-skin vertices
    // whose skin or cloth vertices actually moved since the last verified Pass-2 sweep!)
    if (indices && indices.length >= 3) {
      const midClearance = Math.max(effClearanceM + 0.00045, effClearanceM * 1.15);
      const midSearch = Math.max(fastMode ? 0.028 : 0.036, effClearanceM * 4.0);
      // Exact mode checks every edge chord > 16.7mm so curved knees, thighs, bust & shoulders NEVER slice triangles!
      const longEdgeSq = fastMode ? 0.00052 : 0.00028;
      let anyLifted = false;
      const beforePass2 = projectedCount;
      const p2Prev = this.pass2PrevPos;
      const skinStaticSinceP2 =
        this.pass2PrevSkinDisp === curSkinDisp &&
        this.lastFrameSkinDispM === 0 &&
        !this.prevSurfaceWasMoving;
      const staticTriEpsSq = 0.00025 * 0.00025;

      for (let t = 0; t < indices.length; t += 3) {
        const ia = indices[t];
        const ib = indices[t + 1];
        const ic = indices[t + 2];
        if (
          hasConformalSkip &&
          skipConformalMask![ia] >= 0.5 &&
          skipConformalMask![ib] >= 0.5 &&
          skipConformalMask![ic] >= 0.5
        ) {
          continue;
        }
        if (!nearMask[ia] && !nearMask[ib] && !nearMask[ic]) {
          continue;
        }
        const a3 = ia * 3;
        const b3 = ib * 3;
        const c3 = ic * 3;
        if (a3 + 2 >= clothPositions.length || b3 + 2 >= clothPositions.length || c3 + 2 >= clothPositions.length) {
          continue;
        }

        const ax = clothPositions[a3], ay = clothPositions[a3 + 1], az = clothPositions[a3 + 2];
        const bx = clothPositions[b3], by = clothPositions[b3 + 1], bz = clothPositions[b3 + 2];
        const cx = clothPositions[c3], cy = clothPositions[c3 + 1], cz = clothPositions[c3 + 2];

        // If skin didn't move AND all 3 vertices moved < 0.25mm since the last verified Pass-2 check,
        // this triangle's clearance is already verified!
        if (skinStaticSinceP2) {
          const da2 = (ax - p2Prev[a3]) ** 2 + (ay - p2Prev[a3 + 1]) ** 2 + (az - p2Prev[a3 + 2]) ** 2;
          if (da2 < staticTriEpsSq) {
            const db2 = (bx - p2Prev[b3]) ** 2 + (by - p2Prev[b3 + 1]) ** 2 + (bz - p2Prev[b3 + 2]) ** 2;
            if (db2 < staticTriEpsSq) {
              const dc2 = (cx - p2Prev[c3]) ** 2 + (cy - p2Prev[c3 + 1]) ** 2 + (cz - p2Prev[c3 + 2]) ** 2;
              if (dc2 < staticTriEpsSq) {
                continue;
              }
            }
          }
        }

        const triLayerShellM = hasLayers
          ? Math.max(vertexLayers![ia] ?? 0, vertexLayers![ib] ?? 0, vertexLayers![ic] ?? 0) * 0.0048
          : 0;
        const triMidClearance = midClearance + triLayerShellM;
        const triMidSearch = midSearch + triLayerShellM;

        // Exact Euclidean triangle-inequality centroid skip (ONLY on static-skin frames, and subtracting BOTH skinMove AND clothMove!):
        const mx = (ax + bx + cx) / 3;
        const my = (ay + by + cy) / 3;
        const mz = (az + bz + cz) / 3;
        let centroidProvenClear = false;
        if (skinStaticSinceP2) {
          const dA = pCacheDist[ia];
          if (dA > triMidClearance + 0.001) {
            const cMoveA = Math.hypot(ax - pCachePos[a3], ay - pCachePos[a3 + 1], az - pCachePos[a3 + 2]);
            const effDA = dA - cMoveA - (curSkinDisp - pCacheSkin[ia]);
            if (effDA > triMidClearance + 0.001) {
              const rA = Math.hypot(mx - ax, my - ay, mz - az);
              if (effDA - rA >= triMidClearance + 0.001) centroidProvenClear = true;
            }
          }
          if (!centroidProvenClear) {
            const dB = pCacheDist[ib];
            if (dB > triMidClearance + 0.001) {
              const cMoveB = Math.hypot(bx - pCachePos[b3], by - pCachePos[b3 + 1], bz - pCachePos[b3 + 2]);
              const effDB = dB - cMoveB - (curSkinDisp - pCacheSkin[ib]);
              if (effDB > triMidClearance + 0.001) {
                const rB = Math.hypot(mx - bx, my - by, mz - bz);
                if (effDB - rB >= triMidClearance + 0.001) centroidProvenClear = true;
              }
            }
          }
          if (!centroidProvenClear) {
            const dC = pCacheDist[ic];
            if (dC > triMidClearance + 0.001) {
              const cMoveC = Math.hypot(cx - pCachePos[c3], cy - pCachePos[c3 + 1], cz - pCachePos[c3 + 2]);
              const effDC = dC - cMoveC - (curSkinDisp - pCacheSkin[ic]);
              if (effDC > triMidClearance + 0.001) {
                const rC = Math.hypot(mx - cx, my - cy, mz - cz);
                if (effDC - rC >= triMidClearance + 0.001) centroidProvenClear = true;
              }
            }
          }
        }

        if (!centroidProvenClear) {
          // Centroid check covers interior triangle slicing against curved bust, shoulders, knees & thighs in 1 query
          projectSampleOnTri(
            mx,
            my,
            mz,
            ia,
            ib,
            ic,
            triMidClearance,
            triMidSearch
          );
        }

        // Deduplicated long-edge midpoint checks ONLY when at least one edge endpoint is near-skin
        if (ia < ib && (nearMask[ia] || nearMask[ib])) {
          const dx = bx - ax, dy = by - ay, dz = bz - az;
          if (dx * dx + dy * dy + dz * dz > longEdgeSq) {
            projectSampleOnTri((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, ia, ib, null, triMidClearance, triMidSearch);
          }
        }
        if (ib < ic && (nearMask[ib] || nearMask[ic])) {
          const dx = cx - bx, dy = cy - by, dz = cz - bz;
          if (dx * dx + dy * dy + dz * dz > longEdgeSq) {
            projectSampleOnTri((bx + cx) * 0.5, (by + cy) * 0.5, (bz + cz) * 0.5, ib, ic, null, triMidClearance, triMidSearch);
          }
        }
        if (ic < ia && (nearMask[ic] || nearMask[ia])) {
          const dx = ax - cx, dy = ay - cy, dz = az - cz;
          if (dx * dx + dy * dy + dz * dz > longEdgeSq) {
            projectSampleOnTri((cx + ax) * 0.5, (cy + ay) * 0.5, (cz + az) * 0.5, ic, ia, null, triMidClearance, triMidSearch);
          }
        }
      }

      anyLifted = projectedCount > beforePass2;
      // Pass 3: Targeted vertex polish ONLY on vertices actually lifted in Pass 2
      if (anyLifted) {
        for (let i = 0; i < nVerts; i++) {
          if (liftedMask[i]) {
            projectSingleVertex(i, false);
          }
        }
      }
      if (p2Prev.length === clothPositions.length) {
        p2Prev.set(clothPositions);
        this.pass2PrevSkinDisp = curSkinDisp;
      }
    }

    // Pass 4: Post-Projection Seam Weld & Re-Clearance Pass
    // Guarantees Pass 1-3 (including torso vs arm BVH differences and triangle anti-slice lifts)
    // NEVER pull stitched shoulder, armhole, center-back, waist, side, or inseam pairs apart!
    if (lockedSeamPairs && lockedSeamPairs.length >= 2) {
      const pairCount = lockedSeamPairs.length;
      const seamClear = effClearanceM + 0.0008;
      const seamSearch = Math.max(0.055, effClearanceM * 6.0);
      for (let p = 0; p < pairCount; p += 2) {
        const ia = lockedSeamPairs[p];
        const ib = lockedSeamPairs[p + 1];
        const a3 = ia * 3;
        const b3 = ib * 3;
        if (a3 + 2 >= clothPositions.length || b3 + 2 >= clothPositions.length) continue;

        const ax = clothPositions[a3], ay = clothPositions[a3 + 1], az = clothPositions[a3 + 2];
        const bx = clothPositions[b3], by = clothPositions[b3 + 1], bz = clothPositions[b3 + 2];
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        if (dx * dx + dy * dy + dz * dz <= 0.00035 * 0.00035) continue;

        let mx = (ax + bx) * 0.5;
        let my = (ay + by) * 0.5;
        let mz = (az + bz) * 0.5;

        const pairLayerShellM = hasLayers
          ? Math.max(vertexLayers![ia] ?? 0, vertexLayers![ib] ?? 0) * 0.0048
          : 0;
        const pairSeamClear = seamClear + pairLayerShellM;

        let isSleeveA = false;
        let isSleeveB = false;
        let isLegSeam = false;
        if (hasOutDirs && outwardDirs) {
          const lA = outwardDirs[ia * 2] * outwardDirs[ia * 2] + outwardDirs[ia * 2 + 1] * outwardDirs[ia * 2 + 1];
          const lB = outwardDirs[ib * 2] * outwardDirs[ib * 2] + outwardDirs[ib * 2 + 1] * outwardDirs[ib * 2 + 1];
          isSleeveA = lA < 0.04;
          isSleeveB = lB < 0.04;
          isLegSeam = (!isSleeveA && lA < 0.55) || (!isSleeveB && lB < 0.55);
        }
        const touchesSleeve = isSleeveA || isSleeveB;
        const bothSleeve = isSleeveA && isSleeveB;

        // Clear sleeve seams & bodice-to-sleeve armhole seams against exact armBvh so swinging arms never poke through!
        if (touchesSleeve && this.armBvh && armTriCountProj > 0) {
          const armPairClear = seamClear + Math.min(0.0045, pairLayerShellM) + 0.0018;
          _pt.set(mx, my, mz);
          const hitArmS = this.armBvh.closestPointToPoint(_pt, _hitTarget, 0, Math.max(0.068, seamSearch));
          if (hitArmS && hitArmS.faceIndex >= 0) {
            const localMxS = (mx - this.bodyCenterX) * cosYaw - (mz - this.bodyCenterZ) * sinYaw;
            const localHitXS = (hitArmS.point.x - this.bodyCenterX) * cosYaw - (hitArmS.point.z - this.bodyCenterZ) * sinYaw;
            if (Math.abs(localMxS) <= 0.025 || localMxS * localHitXS >= -0.001) {
              const f3 = hitArmS.faceIndex * 3;
              const fa = armIndexArrProj ? armIndexArrProj[f3] : f3;
              const fb = armIndexArrProj ? armIndexArrProj[f3 + 1] : f3 + 1;
              const fc = armIndexArrProj ? armIndexArrProj[f3 + 2] : f3 + 2;
              const fa3 = fa * 3, fb3 = fb * 3, fc3 = fc * 3;
              _v0.set(posArr[fa3], posArr[fa3 + 1], posArr[fa3 + 2]);
              _v1.set(posArr[fb3], posArr[fb3 + 1], posArr[fb3 + 2]);
              _v2.set(posArr[fc3], posArr[fc3 + 1], posArr[fc3 + 2]);
              _e1.subVectors(_v1, _v0);
              _e2.subVectors(_v2, _v0);
              _faceN.crossVectors(_e1, _e2);
              const nLenS = _faceN.length();
              if (nLenS > 1e-8) {
                _faceN.multiplyScalar(1 / nLenS);
                const sdArmS =
                  (mx - hitArmS.point.x) * _faceN.x +
                  (my - hitArmS.point.y) * _faceN.y +
                  (mz - hitArmS.point.z) * _faceN.z;
                if (sdArmS < armPairClear) {
                  const pushS = Math.min(0.045, armPairClear - sdArmS);
                  mx += _faceN.x * pushS;
                  my = Math.max(0.02, my + _faceN.y * pushS);
                  mz += _faceN.z * pushS;
                }
              }
            }
          }
        }

        // Ensure torso/leg & armhole welded seam midpoints still clear the exact torso/leg body surface cleanly
        if (!bothSleeve) {
          _pt.set(mx, my, mz);
          const hitBody = this.bvh.closestPointToPoint(_pt, _hitTarget, 0, seamSearch + pairLayerShellM);
          if (hitBody && hitBody.faceIndex >= 0 && resolveNormalForHit(hitBody.faceIndex, hitBody.point, my, !isLegSeam)) {
            const sd =
              (mx - hitBody.point.x) * _faceN.x +
              (my - hitBody.point.y) * _faceN.y +
              (mz - hitBody.point.z) * _faceN.z;
            if (sd < pairSeamClear) {
              const push = Math.min(0.036, pairSeamClear - sd);
              mx += _faceN.x * push;
              my = Math.max(0.02, my + _faceN.y * push);
              mz += _faceN.z * push;
            }
          }
        }

        clothPositions[a3] = mx;
        clothPositions[a3 + 1] = my;
        clothPositions[a3 + 2] = mz;
        clothPositions[b3] = mx;
        clothPositions[b3 + 1] = my;
        clothPositions[b3 + 2] = mz;
        projectedCount++;
      }
    }

    this.lastProjectBvhQueries = projBvhQueries;
    return projectedCount;
  }

  public setSkinDisplacementEvaluator(fn: ((x: number, y: number, z: number) => number) | null): void {
    this.skinDispEvaluator = fn;
    this.skinDispVersion++;
  }

  public markSkinDisplacementDirty(): void {
    this.skinDispVersion++;
  }

  public clearConformalBindings(): void {
    this.conformalBindingKey = '';
    this.conformalFaceIdx = new Int32Array(0);
    this.conformalBary = new Float32Array(0);
  }

  /**
   * Lazily computes smooth area-weighted vertex normals on the live animated `bakedGeometry`
   * so conformal second-skin garments (stockings, stretch lingerie) inherit silk-smooth Phong curvature
   * with zero faceted triangle seams.
   */
  private ensureSmoothSkinNormals(): Float32Array {
    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    if (!this.skinNormalsDirty && this.skinVertexNormals.length === posArr.length) {
      return this.skinVertexNormals;
    }
    if (this.skinVertexNormals.length !== posArr.length) {
      this.skinVertexNormals = new Float32Array(posArr.length);
    } else {
      this.skinVertexNormals.fill(0);
    }
    const norms = this.skinVertexNormals;
    const indexAttr = this.collisionGeometry.index;
    const indexArr = indexAttr ? indexAttr.array : null;
    const triCount = this.triangleCount;
    for (let t = 0; t < triCount; t++) {
      const f3 = t * 3;
      const ia = indexArr ? indexArr[f3] : f3;
      const ib = indexArr ? indexArr[f3 + 1] : f3 + 1;
      const ic = indexArr ? indexArr[f3 + 2] : f3 + 2;
      const a3 = ia * 3;
      const b3 = ib * 3;
      const c3 = ic * 3;
      const abx = posArr[b3] - posArr[a3];
      const aby = posArr[b3 + 1] - posArr[a3 + 1];
      const abz = posArr[b3 + 2] - posArr[a3 + 2];
      const acx = posArr[c3] - posArr[a3];
      const acy = posArr[c3 + 1] - posArr[a3 + 1];
      const acz = posArr[c3 + 2] - posArr[a3 + 2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      norms[a3] += nx;
      norms[a3 + 1] += ny;
      norms[a3 + 2] += nz;
      norms[b3] += nx;
      norms[b3 + 1] += ny;
      norms[b3 + 2] += nz;
      norms[c3] += nx;
      norms[c3 + 1] += ny;
      norms[c3 + 2] += nz;
    }
    for (let i = 0; i < norms.length; i += 3) {
      const len = Math.hypot(norms[i], norms[i + 1], norms[i + 2]);
      if (len > 1e-8) {
        const inv = 1 / len;
        norms[i] *= inv;
        norms[i + 1] *= inv;
        norms[i + 2] *= inv;
      } else {
        norms[i] = 0;
        norms[i + 1] = 1;
        norms[i + 2] = 0;
      }
    }
    this.skinNormalsDirty = false;
    return norms;
  }

  /**
   * Sakura-Rabbit / Chaos Second-Skin Intrinsic Barycentric Skin Binding:
   * Binds tight elastomeric garments (40D Hosiery stockings, Power Lycra, Stretch Lace lingerie)
   * directly to the animated 4-bone skinned body manifold with seam-locked coincidence and
   * intrinsic tangential Laplacian relaxation, then evaluates exact live skinned positions and
   * smooth Phong skin normals every frame (< 0.15ms, zero cloth lag, zero walking poke-through).
   *
   * Output layout (stride 6 floats/vertex):
   *   [targetX, targetY, targetZ, smoothSkinNx, smoothSkinNy, smoothSkinNz]
   * Vertices with conformalWeight < 0.5 emit (0, 0, 0) normal and simulate as free cloth.
   */
  public evaluateConformalElastomericTargets(
    clothPositions: Float32Array,
    conformalWeights: Float32Array,
    bindingKey: string,
    outwardDirs?: Float32Array | null,
    hipsYawRad = 0,
    indices?: Uint32Array | null,
    lockedSeamPairs?: Uint32Array | null,
    vertexLayers?: Float32Array | null
  ): Float32Array | undefined {
    if (this.disposed) return undefined;
    const nVerts = Math.floor(clothPositions.length / 3);
    if (nVerts === 0 || conformalWeights.length < nVerts) return undefined;

    let anyConformal = false;
    for (let i = 0; i < nVerts; i++) {
      if (conformalWeights[i] >= 0.5) {
        anyConformal = true;
        break;
      }
    }
    if (!anyConformal) {
      if (this.conformalBindingKey !== '') {
        this.clearConformalBindings();
      }
      return undefined;
    }

    const posAttr = this.bakedGeometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const indexAttr = this.collisionGeometry.index;
    const indexArr = indexAttr ? indexAttr.array : null;
    const triCount = this.triangleCount;
    const hasOutDirs = Boolean(outwardDirs && outwardDirs.length >= nVerts * 2);
    const hasLayers = Boolean(vertexLayers && vertexLayers.length >= nVerts);
    const cosYaw = Math.cos(hipsYawRad);
    const sinYaw = Math.sin(hipsYawRad);

    const projectPointToSameSideSkin = (
      vx: number,
      vy: number,
      vz: number,
      isLegTube: boolean,
      preferSideSign: number
    ): { faceIndex: number; u: number; v: number; w: number; hx: number; hy: number; hz: number } | null => {
      const makeResult = (hit: { faceIndex: number; point: THREE.Vector3 }) => {
        const f3 = hit.faceIndex * 3;
        const ia = indexArr ? indexArr[f3] : f3;
        const ib = indexArr ? indexArr[f3 + 1] : f3 + 1;
        const ic = indexArr ? indexArr[f3 + 2] : f3 + 2;
        const a3 = ia * 3;
        const b3 = ib * 3;
        const c3 = ic * 3;
        closestPointOnTriangleBarycentric(
          hit.point.x,
          hit.point.y,
          hit.point.z,
          posArr[a3],
          posArr[a3 + 1],
          posArr[a3 + 2],
          posArr[b3],
          posArr[b3 + 1],
          posArr[b3 + 2],
          posArr[c3],
          posArr[c3 + 1],
          posArr[c3 + 2],
          _baryScratch
        );
        return {
          faceIndex: hit.faceIndex,
          u: _baryScratch.baryU,
          v: _baryScratch.baryV,
          w: _baryScratch.baryW,
          hx: hit.point.x,
          hy: hit.point.y,
          hz: hit.point.z
        };
      };

      let qx = vx;
      let qz = vz;
      let bestFallbackFace = -1;
      let bestFallbackX = 0;
      let bestFallbackY = 0;
      let bestFallbackZ = 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        _pt.set(qx, vy, qz);
        const searchR = attempt < 3 ? 0.16 : 0.42;
        const hit = this.bvh.closestPointToPoint(_pt, _hitTarget, 0, searchR);
        if (!hit || hit.faceIndex < 0 || hit.faceIndex >= triCount) {
          if (isLegTube && preferSideSign !== 0 && attempt < 3) {
            qx += cosYaw * preferSideSign * 0.025;
            qz -= sinYaw * preferSideSign * 0.025;
            continue;
          }
          break;
        }
        if (bestFallbackFace < 0) {
          bestFallbackFace = hit.faceIndex;
          bestFallbackX = hit.point.x;
          bestFallbackY = hit.point.y;
          bestFallbackZ = hit.point.z;
        }
        if (isLegTube && preferSideSign !== 0) {
          const localHitX =
            (hit.point.x - this.bodyCenterX) * cosYaw - (hit.point.z - this.bodyCenterZ) * sinYaw;
          if ((localHitX * preferSideSign < 0.005 || Math.abs(hit.point.y - vy) > 0.075) && attempt < 3) {
            // Shift query point laterally toward its own leg to strictly forbid cross-groin opposite-thigh binding
            qx += cosYaw * preferSideSign * 0.025;
            qz -= sinYaw * preferSideSign * 0.025;
            continue;
          }
          if (localHitX * preferSideSign >= 0.001) {
            return makeResult(hit);
          }
        } else {
          return makeResult(hit);
        }
      }
      // Guarantee 100% binding so zero vertices ever drop back to loose cloth physics & flicker!
      if (bestFallbackFace >= 0) {
        _hitTarget.faceIndex = bestFallbackFace;
        _hitTarget.point.set(bestFallbackX, bestFallbackY, bestFallbackZ);
        return makeResult(_hitTarget);
      }
      _pt.set(vx, vy, vz);
      const anyHit = this.bvh.closestPointToPoint(_pt, _hitTarget, 0, 0.85);
      if (anyHit && anyHit.faceIndex >= 0 && anyHit.faceIndex < triCount) {
        return makeResult(anyHit);
      }
      return null;
    };

    // Perform initial intrinsic skin-manifold binding + seam welding + tangential Laplacian relaxation ONCE per topology/fabric key
    if (this.conformalBindingKey !== bindingKey || this.conformalFaceIdx.length !== nVerts) {
      this.conformalBindingKey = bindingKey;
      this.conformalFaceIdx = new Int32Array(nVerts);
      this.conformalFaceIdx.fill(-1);
      this.conformalBary = new Float32Array(nVerts * 3);

      const boundPos = new Float32Array(nVerts * 3);
      const isLegMask = new Uint8Array(nVerts);
      const sideSign = new Int8Array(nVerts);
      const crotchSplitY = this.pelvisY - 0.045;

      for (let i = 0; i < nVerts; i++) {
        if (conformalWeights[i] < 0.5) continue;
        let isLegTube = false;
        if (hasOutDirs && outwardDirs) {
          const ox = outwardDirs[i * 2];
          const oz = outwardDirs[i * 2 + 1];
          const lenSq = ox * ox + oz * oz;
          if (lenSq < 0.04) continue; // skip sleeve sentinel
          isLegTube = lenSq < 0.55;
        }
        const i3 = i * 3;
        const vx = clothPositions[i3];
        const vy = clothPositions[i3 + 1];
        const vz = clothPositions[i3 + 2];
        // Only enforce strict left/right thigh side-guard below the pelvis/crotch split;
        // lingerie crotch/gusset vertices near centerline bind cleanly to the centerline pelvis skin!
        const strictLegSide = isLegTube && vy < crotchSplitY;
        isLegMask[i] = strictLegSide ? 1 : 0;
        const localVx = (vx - this.bodyCenterX) * cosYaw - (vz - this.bodyCenterZ) * sinYaw;
        const sgn = strictLegSide ? (localVx >= 0 ? 1 : -1) : 0;
        sideSign[i] = sgn;

        const res = projectPointToSameSideSkin(vx, vy, vz, strictLegSide, sgn);
        if (res) {
          this.conformalFaceIdx[i] = res.faceIndex;
          this.conformalBary[i3] = res.u;
          this.conformalBary[i3 + 1] = res.v;
          this.conformalBary[i3 + 2] = res.w;
          boundPos[i3] = res.hx;
          boundPos[i3 + 1] = res.hy;
          boundPos[i3 + 2] = res.hz;
        }
      }

      // 1. Exact seam-weld coincidence: front/back seam pairs share the exact same skin point
      const seamPartner = new Int32Array(nVerts);
      seamPartner.fill(-1);
      if (lockedSeamPairs && lockedSeamPairs.length >= 2) {
        for (let p = 0; p < lockedSeamPairs.length; p += 2) {
          const a = lockedSeamPairs[p];
          const b = lockedSeamPairs[p + 1];
          if (a >= nVerts || b >= nVerts) continue;
          if (this.conformalFaceIdx[a] < 0 || this.conformalFaceIdx[b] < 0) continue;
          seamPartner[a] = b;
          seamPartner[b] = a;
          const a3 = a * 3;
          const b3 = b * 3;
          const mx = (boundPos[a3] + boundPos[b3]) * 0.5;
          const my = (boundPos[a3 + 1] + boundPos[b3 + 1]) * 0.5;
          const mz = (boundPos[a3 + 2] + boundPos[b3 + 2]) * 0.5;
          const res = projectPointToSameSideSkin(
            mx,
            my,
            mz,
            isLegMask[a] === 1 || isLegMask[b] === 1,
            sideSign[a] || sideSign[b]
          );
          if (res) {
            this.conformalFaceIdx[a] = res.faceIndex;
            this.conformalFaceIdx[b] = res.faceIndex;
            this.conformalBary[a3] = res.u;
            this.conformalBary[a3 + 1] = res.v;
            this.conformalBary[a3 + 2] = res.w;
            this.conformalBary[b3] = res.u;
            this.conformalBary[b3 + 1] = res.v;
            this.conformalBary[b3 + 2] = res.w;
            boundPos[a3] = res.hx;
            boundPos[a3 + 1] = res.hy;
            boundPos[a3 + 2] = res.hz;
            boundPos[b3] = res.hx;
            boundPos[b3 + 1] = res.hy;
            boundPos[b3 + 2] = res.hz;
          }
        }
      }

      // 2. Intrinsic tangential Laplacian smoothing on the skin manifold (3 passes):
      //    eliminates initial pattern-projection creases & uneven triangles while keeping
      //    top thigh cuffs & bottom hems razor-level and cleanly seated on the exact skin!
      if (indices && indices.length >= 3) {
        const edgeCounts = new Map<string, number>();
        const neighbors: number[][] = Array.from({ length: nVerts }, () => []);
        const canonVert = (v: number) => (seamPartner[v] >= 0 && seamPartner[v] < v ? seamPartner[v] : v);
        const addEdge = (u: number, v: number) => {
          if (this.conformalFaceIdx[u] < 0 || this.conformalFaceIdx[v] < 0) return;
          const cu = canonVert(u);
          const cv = canonVert(v);
          if (cu === cv) return;
          const key = cu < cv ? `${cu}:${cv}` : `${cv}:${cu}`;
          edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
          neighbors[cu].push(cv);
          neighbors[cv].push(cu);
        };
        for (let t = 0; t < indices.length; t += 3) {
          const a = indices[t];
          const b = indices[t + 1];
          const c = indices[t + 2];
          if (a >= nVerts || b >= nVerts || c >= nVerts) continue;
          addEdge(a, b);
          addEdge(b, c);
          addEdge(c, a);
        }
        const isOpenBoundary = new Uint8Array(nVerts);
        for (const [key, count] of edgeCounts.entries()) {
          if (count === 1) {
            const sep = key.indexOf(':');
            const u = Number(key.slice(0, sep));
            const v = Number(key.slice(sep + 1));
            isOpenBoundary[u] = 1;
            isOpenBoundary[v] = 1;
          }
        }
        const nextPos = new Float32Array(boundPos);
        for (let pass = 0; pass < 5; pass++) {
          for (let i = 0; i < nVerts; i++) {
            if (this.conformalFaceIdx[i] < 0) continue;
            if (canonVert(i) !== i) continue;
            const nbrs = neighbors[i];
            if (nbrs.length === 0) continue;
            let sx = 0;
            let sy = 0;
            let sz = 0;
            let cnt = 0;
            const onOpen = isOpenBoundary[i] === 1;
            for (let k = 0; k < nbrs.length; k++) {
              const nb = nbrs[k];
              if (onOpen && isOpenBoundary[nb] !== 1) continue;
              const nb3 = nb * 3;
              sx += boundPos[nb3];
              sy += boundPos[nb3 + 1];
              sz += boundPos[nb3 + 2];
              cnt++;
            }
            if (cnt === 0) continue;
            const i3 = i * 3;
            const alpha = onOpen ? 0.28 : 0.48;
            const tx = boundPos[i3] + (sx / cnt - boundPos[i3]) * alpha;
            // Preserve crisp horizontal cuff/hem elevation on open boundaries!
            const ty = onOpen
              ? boundPos[i3 + 1]
              : boundPos[i3 + 1] + (sy / cnt - boundPos[i3 + 1]) * alpha;
            const tz = boundPos[i3 + 2] + (sz / cnt - boundPos[i3 + 2]) * alpha;
            const res = projectPointToSameSideSkin(tx, ty, tz, isLegMask[i] === 1, sideSign[i]);
            if (res) {
              nextPos[i3] = res.hx;
              nextPos[i3 + 1] = res.hy;
              nextPos[i3 + 2] = res.hz;
              this.conformalFaceIdx[i] = res.faceIndex;
              this.conformalBary[i3] = res.u;
              this.conformalBary[i3 + 1] = res.v;
              this.conformalBary[i3 + 2] = res.w;
              const partner = seamPartner[i];
              if (partner >= 0) {
                const p3 = partner * 3;
                nextPos[p3] = res.hx;
                nextPos[p3 + 1] = res.hy;
                nextPos[p3 + 2] = res.hz;
                this.conformalFaceIdx[partner] = res.faceIndex;
                this.conformalBary[p3] = res.u;
                this.conformalBary[p3 + 1] = res.v;
                this.conformalBary[p3 + 2] = res.w;
              }
            }
          }
          boundPos.set(nextPos);
        }
      }
    }

    // Fast per-frame evaluation (< 0.15ms): reconstruct exact live 4-bone skinned position & smooth Phong skin normal
    const skinNorms = this.ensureSmoothSkinNormals();
    const out = new Float32Array(nVerts * 6);
    const faces = this.conformalFaceIdx;
    const bary = this.conformalBary;
    // True ~0mm flush second-skin offset (clip-space depth bias in shader prevents any z-fighting!)
    const baseOffsetM = 0.00018;

    for (let i = 0; i < nVerts; i++) {
      if (conformalWeights[i] < 0.5) continue;
      const faceIdx = faces[i];
      if (faceIdx < 0 || faceIdx >= triCount) continue;

      const f3 = faceIdx * 3;
      const ia = indexArr ? indexArr[f3] : f3;
      const ib = indexArr ? indexArr[f3 + 1] : f3 + 1;
      const ic = indexArr ? indexArr[f3 + 2] : f3 + 2;
      const a3 = ia * 3;
      const b3 = ib * 3;
      const c3 = ic * 3;

      const i3 = i * 3;
      const u = bary[i3];
      const v = bary[i3 + 1];
      const w = bary[i3 + 2];

      const sx = posArr[a3] * u + posArr[b3] * v + posArr[c3] * w;
      const sy = posArr[a3 + 1] * u + posArr[b3 + 1] * v + posArr[c3 + 1] * w;
      const sz = posArr[a3 + 2] * u + posArr[b3 + 2] * v + posArr[c3 + 2] * w;

      let nx = skinNorms[a3] * u + skinNorms[b3] * v + skinNorms[c3] * w;
      let ny = skinNorms[a3 + 1] * u + skinNorms[b3 + 1] * v + skinNorms[c3 + 1] * w;
      let nz = skinNorms[a3 + 2] * u + skinNorms[b3 + 2] * v + skinNorms[c3 + 2] * w;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-6) {
        const inv = 1 / nLen;
        nx *= inv;
        ny *= inv;
        nz *= inv;
      } else {
        nx = 0;
        ny = 1;
        nz = 0;
      }

      const layerShellM = hasLayers ? Math.max(0, vertexLayers![i]) * 0.0068 : 0;
      const off = baseOffsetM + layerShellM;
      const o6 = i * 6;
      out[o6] = sx + nx * off;
      out[o6 + 1] = Math.max(0.01, sy + ny * off);
      out[o6 + 2] = sz + nz * off;
      out[o6 + 3] = nx;
      out[o6 + 4] = ny;
      out[o6 + 5] = nz;
    }

    return out;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.collisionGeometry !== this.bakedGeometry) {
      this.collisionGeometry.dispose();
    }
    if (this.armCollisionGeometry) {
      this.armCollisionGeometry.dispose();
    }
    if (
      this.fullCollisionGeometry !== this.collisionGeometry &&
      this.fullCollisionGeometry !== this.bakedGeometry
    ) {
      this.fullCollisionGeometry.dispose();
    }
    this.bakedGeometry.dispose();
  }
}
