/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure-TypeScript Multi-Part Articulated Garment Topology, Hybrid Skinning,
 * and Per-Region Collision Masking Engine.
 *
 * Constructs true multi-tube & multi-layer garments (Tailored Pants, Athletic Joggers,
 * Crewneck T-Shirt, Relaxed Sweatshirt, and 2-Layer Tailored Suit) directly onto the
 * scanned `AvatarBodyProfile` + rest-pose limb bone segments so garments wrap limbs
 * coaxially with zero initial interpenetration and track fast skeletal motion cleanly.
 *
 * Zero Three.js / DOM dependencies so this module runs identically in Web Workers and Node tests.
 */

import type {
  AvatarBodyProfile,
  AvatarBoneAnchorTransform,
  AvatarLimbSegmentRest,
  AvatarLimbSegments,
  GarmentArchetypeId,
  GarmentConstructionOverride,
  GarmentPanelDescriptor,
  ParticleDistanceMm,
  SimulationConfig,
  SkeletonColliderFrame
} from '../ports/simulation-ports';
import {
  sampleAvatarBodyProfile,
  transformPointByBoneAnchor
} from '../runtime/avatar-body-profile';

/** Anatomical garment region bit/index used for side-masked capsule collision */
export const GARMENT_REGION = {
  TORSO: 0,
  PELVIS: 1,
  LEFT_LEG: 2,
  RIGHT_LEG: 3,
  LEFT_ARM: 4,
  RIGHT_ARM: 5,
  JACKET_TORSO: 6
} as const;

export type GarmentRegionCode = (typeof GARMENT_REGION)[keyof typeof GARMENT_REGION];

/** Canonical bone anchor slot IDs matching SkeletonColliderFrame */
export const GARMENT_BONE = {
  WAIST: 0,
  BUST: 1,
  COLLAR: 2,
  LEFT_THIGH: 3,
  LEFT_SHIN: 4,
  RIGHT_THIGH: 5,
  RIGHT_SHIN: 6,
  LEFT_ARM: 7,
  LEFT_FOREARM: 8,
  RIGHT_ARM: 9,
  RIGHT_FOREARM: 10
} as const;

export type GarmentBoneCode = (typeof GARMENT_BONE)[keyof typeof GARMENT_BONE];

export type ArticulatedGarmentArchetypeId =
  | 'tailored-pants'
  | 'joggers'
  | 'crew-tshirt'
  | 'sweatshirt'
  | 'tailored-suit';

export function isArticulatedArchetype(
  archetype: Exclude<GarmentArchetypeId, 'auto'>
): archetype is ArticulatedGarmentArchetypeId {
  return (
    archetype === 'tailored-pants' ||
    archetype === 'joggers' ||
    archetype === 'crew-tshirt' ||
    archetype === 'sweatshirt' ||
    archetype === 'tailored-suit'
  );
}

/**
 * Pure per-region collision masking rule (Chaos Cloth / CLO3D body-region exclusion).
 *
 * @param region      Anatomical garment vertex region (GARMENT_REGION.*)
 * @param capKindCode Capsule kind: 0 = torso, 1 = leg, 2 = arm
 * @param capSideCode Capsule side: 0 = center, 1 = left, 2 = right
 */
export function canRegionCollideWithCapsule(
  region: number,
  capKindCode: number,
  capSideCode: number
): boolean {
  switch (region) {
    case GARMENT_REGION.TORSO:
    case GARMENT_REGION.JACKET_TORSO:
      // Upper-body shirts/sweatshirts/jackets collide ONLY with torso spine/pelvis capsules (arms NEVER snag torso sides)
      return capKindCode === 0;
    case GARMENT_REGION.PELVIS:
      // Pelvis/waist rise collides with torso & both upper-leg capsules, NEVER arms/hands
      return capKindCode !== 2;
    case GARMENT_REGION.LEFT_LEG:
      // Left trouser leg collides with torso/pelvis and left-side leg capsules ONLY (no cross-leg crotch snagging!)
      return capKindCode === 0 || (capKindCode === 1 && capSideCode !== 2);
    case GARMENT_REGION.RIGHT_LEG:
      // Right trouser leg collides with torso/pelvis and right-side leg capsules ONLY
      return capKindCode === 0 || (capKindCode === 1 && capSideCode !== 1);
    case GARMENT_REGION.LEFT_ARM:
      // Left sleeve collides ONLY with left arm/forearm capsules
      return capKindCode === 2 && capSideCode !== 2;
    case GARMENT_REGION.RIGHT_ARM:
      // Right sleeve collides ONLY with right arm/forearm capsules
      return capKindCode === 2 && capSideCode !== 1;
    default:
      return capKindCode !== 2;
  }
}

/**
 * Resolves a bone slot code to its live `AvatarBoneAnchorTransform` inside `SkeletonColliderFrame`,
 * gracefully falling back to parent torso/waist anchors if a skeleton omits an optional limb bone.
 */
export function resolveBoneAnchorForSlot(
  skel: SkeletonColliderFrame,
  boneSlot: number
): AvatarBoneAnchorTransform | null {
  switch (boneSlot) {
    case GARMENT_BONE.WAIST:
      return skel.waistAnchor ?? skel.bustAnchor ?? null;
    case GARMENT_BONE.BUST:
      return skel.bustAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.COLLAR:
      return skel.collarAnchor ?? skel.bustAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.LEFT_THIGH:
      return skel.leftThighAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.LEFT_SHIN:
      return skel.leftShinAnchor ?? skel.leftThighAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.RIGHT_THIGH:
      return skel.rightThighAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.RIGHT_SHIN:
      return skel.rightShinAnchor ?? skel.rightThighAnchor ?? skel.waistAnchor ?? null;
    case GARMENT_BONE.LEFT_ARM:
      return skel.leftArmAnchor ?? skel.bustAnchor ?? null;
    case GARMENT_BONE.LEFT_FOREARM:
      return skel.leftForeArmAnchor ?? skel.leftArmAnchor ?? skel.bustAnchor ?? null;
    case GARMENT_BONE.RIGHT_ARM:
      return skel.rightArmAnchor ?? skel.bustAnchor ?? null;
    case GARMENT_BONE.RIGHT_FOREARM:
      return skel.rightForeArmAnchor ?? skel.rightArmAnchor ?? skel.bustAnchor ?? null;
    default:
      return skel.waistAnchor ?? skel.bustAnchor ?? null;
  }
}

const _tmpSkinA: [number, number, number] = [0, 0, 0];
const _tmpSkinB: [number, number, number] = [0, 0, 0];

/**
 * Zero-allocation 2-bone Linear Blend Skinning (LBS) evaluator mapping a vertex's rest-pose
 * coordinates to its exact animated skeleton target position.
 */
export function evaluateArticulatedSkinTarget(
  rx: number,
  ry: number,
  rz: number,
  boneA: number,
  boneB: number,
  weightA: number,
  skel: SkeletonColliderFrame,
  out: [number, number, number]
): boolean {
  const anchorA = resolveBoneAnchorForSlot(skel, boneA);
  if (!anchorA) return false;
  transformPointByBoneAnchor(rx, ry, rz, anchorA, _tmpSkinA);

  if (weightA >= 0.995 || boneA === boneB) {
    out[0] = _tmpSkinA[0];
    out[1] = _tmpSkinA[1];
    out[2] = _tmpSkinA[2];
    return true;
  }

  const anchorB = resolveBoneAnchorForSlot(skel, boneB);
  if (!anchorB) {
    out[0] = _tmpSkinA[0];
    out[1] = _tmpSkinA[1];
    out[2] = _tmpSkinA[2];
    return true;
  }

  transformPointByBoneAnchor(rx, ry, rz, anchorB, _tmpSkinB);
  const wB = 1 - weightA;
  out[0] = _tmpSkinA[0] * weightA + _tmpSkinB[0] * wB;
  out[1] = _tmpSkinA[1] * weightA + _tmpSkinB[1] * wB;
  out[2] = _tmpSkinA[2] * weightA + _tmpSkinB[2] * wB;
  return true;
}

export interface ArticulatedSpringSpec {
  readonly a: number;
  readonly b: number;
  readonly restLength: number;
  readonly kind: 'warp' | 'weft' | 'shear' | 'bend-warp' | 'bend-weft' | 'seam';
}

export interface ArticulatedGarmentMeshData {
  readonly vertexCount: number;
  readonly positions: Float32Array<ArrayBuffer>;
  readonly restPositions: Float32Array<ArrayBuffer>;
  /** [ox, oz] per vertex; (0, 0) sentinel marks sleeve vertices so torso BVH skips them */
  readonly restOutDirs: Float32Array<ArrayBuffer>;
  readonly uvs: Float32Array<ArrayBuffer>;
  readonly baseInvMass: Float32Array<ArrayBuffer>;
  readonly tetherTopVertex: Int32Array<ArrayBuffer>;
  readonly vertexRegion: Uint8Array<ArrayBuffer>;
  readonly vertexBoneA: Uint8Array<ArrayBuffer>;
  readonly vertexBoneB: Uint8Array<ArrayBuffer>;
  readonly vertexBoneWeightA: Float32Array<ArrayBuffer>;
  /** Per-vertex max allowable drift from animated skinned surface (meters) */
  readonly vertexMaxDrift: Float32Array<ArrayBuffer>;
  /** Per-vertex extra layer collision clearance (meters; > 0 for Layer 1 suit blazer over trousers) */
  readonly vertexLayerOffset: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
  readonly seamEdges: Uint32Array<ArrayBuffer>;
  readonly springs: readonly ArticulatedSpringSpec[];
  readonly panels: readonly GarmentPanelDescriptor[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Fallback dress-form limb geometry when no rigged avatar `AvatarBodyProfile.limbSegments` is loaded.
 */
function buildDefaultLimbSegments(
  profile: AvatarBodyProfile | null,
  measurements: SimulationConfig['measurements']
): AvatarLimbSegments {
  if (profile?.limbSegments) return profile.limbSegments;
  const hipY = profile ? profile.hipY : 0.87;
  const kneeY = profile ? profile.kneeY : 0.50;
  const ankleY = profile ? profile.ankleY : 0.09;
  const collarY = profile ? profile.collarY : 1.42;
  const waistY = profile ? profile.waistY : 1.04;
  const shW = profile ? profile.shoulderHalfWidthM : Math.max(0.155, (measurements.bust || 90) / 560);
  const hipHalfX = Math.max(0.085, (profile ? profile.hipRadiusM * 0.56 : 0.092));

  return {
    leftThigh: { a: [hipHalfX, hipY, 0], b: [hipHalfX * 0.96, kneeY, 0.006], radiusA: 0.080, radiusB: 0.064 },
    leftShin: { a: [hipHalfX * 0.96, kneeY, 0.006], b: [hipHalfX * 0.90, ankleY, -0.006], radiusA: 0.062, radiusB: 0.044 },
    rightThigh: { a: [-hipHalfX, hipY, 0], b: [-hipHalfX * 0.96, kneeY, 0.006], radiusA: 0.080, radiusB: 0.064 },
    rightShin: { a: [-hipHalfX * 0.96, kneeY, 0.006], b: [-hipHalfX * 0.90, ankleY, -0.006], radiusA: 0.062, radiusB: 0.044 },
    leftArm: { a: [shW, collarY - 0.04, 0], b: [shW + 0.075, waistY + 0.08, -0.01], radiusA: 0.047, radiusB: 0.040 },
    leftForeArm: { a: [shW + 0.075, waistY + 0.08, -0.01], b: [shW + 0.115, hipY - 0.04, 0.03], radiusA: 0.039, radiusB: 0.029 },
    rightArm: { a: [-shW, collarY - 0.04, 0], b: [-(shW + 0.075), waistY + 0.08, -0.01], radiusA: 0.047, radiusB: 0.040 },
    rightForeArm: { a: [-(shW + 0.075), waistY + 0.08, -0.01], b: [-(shW + 0.115), hipY - 0.04, 0.03], radiusA: 0.039, radiusB: 0.029 }
  };
}

/**
 * Evaluates a point on the torso/pelvis surface from `AvatarBodyProfile` or parametric dress-form ellipse.
 */
function sampleTorsoSurface(
  profile: AvatarBodyProfile | null,
  measurements: SimulationConfig['measurements'],
  y: number,
  theta: number,
  easeM: number
): { readonly x: number; readonly y: number; readonly z: number } {
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  if (profile) {
    const sample = sampleAvatarBodyProfile(profile, y, theta);
    const r = Math.max(0.045, sample.radius + Math.max(0.0025, easeM));
    return {
      x: sample.cx + sinT * r,
      y,
      z: sample.cz + cosT * r
    };
  }
  // Parametric dress-form fallback ellipse
  const bustR = (measurements.bust || 90) / (100 * 2 * Math.PI);
  const waistR = (measurements.waist || 72) / (100 * 2 * Math.PI);
  const hipR = (measurements.lowHip || 98) / (100 * 2 * Math.PI);
  let baseR = waistR;
  if (y >= 1.04) {
    const t = clamp((y - 1.04) / 0.24, 0, 1);
    baseR = waistR + (bustR - waistR) * smoothstep(0, 1, t);
  } else {
    const t = clamp((1.04 - y) / 0.20, 0, 1);
    baseR = waistR + (hipR - waistR) * smoothstep(0, 1, t);
  }
  const rx = baseR * 1.12 + Math.max(0.0025, easeM);
  const rz = baseR * 0.88 + Math.max(0.0025, easeM);
  return { x: sinT * rx, y, z: cosT * rz };
}

/**
 * Mutable builder that accumulates multiple articulated garment parts (torso, pelvis,
 * left/right leg tubes, left/right sleeve tubes) into one unified flat SoA mesh with
 * seam stitching springs across panel boundaries.
 */
class ArticulatedMeshAccumulator {
  public readonly pos: number[] = [];
  public readonly outDir: number[] = [];
  public readonly uv: number[] = [];
  public readonly invMass: number[] = [];
  public readonly tetherTop: number[] = [];
  public readonly region: number[] = [];
  public readonly boneA: number[] = [];
  public readonly boneB: number[] = [];
  public readonly boneW: number[] = [];
  public readonly maxDrift: number[] = [];
  public readonly layerOffset: number[] = [];
  public readonly indices: number[] = [];
  public readonly seamEdges: number[] = [];
  public readonly springs: ArticulatedSpringSpec[] = [];

  public addVertex(v: {
    x: number;
    y: number;
    z: number;
    ox: number;
    oz: number;
    u: number;
    vUv: number;
    invMass: number;
    tetherTop: number;
    region: number;
    boneA: number;
    boneB: number;
    boneW: number;
    maxDrift: number;
    layerOffset: number;
  }): number {
    const idx = this.pos.length / 3;
    this.pos.push(v.x, v.y, v.z);
    this.outDir.push(v.ox, v.oz);
    this.uv.push(v.u, v.vUv);
    this.invMass.push(v.invMass);
    this.tetherTop.push(v.tetherTop);
    this.region.push(v.region);
    this.boneA.push(v.boneA);
    this.boneB.push(v.boneB);
    this.boneW.push(v.boneW);
    this.maxDrift.push(v.maxDrift);
    this.layerOffset.push(v.layerOffset);
    return idx;
  }

  public addSpring(
    a: number,
    b: number,
    kind: ArticulatedSpringSpec['kind'],
    restLengthOverride?: number
  ): void {
    const a3 = a * 3;
    const b3 = b * 3;
    const dx = this.pos[b3] - this.pos[a3];
    const dy = this.pos[b3 + 1] - this.pos[a3 + 1];
    const dz = this.pos[b3 + 2] - this.pos[a3 + 2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 1e-5 && restLengthOverride === undefined) return;
    const restLength =
      restLengthOverride !== undefined ? Math.max(0.002, Math.min(dist, restLengthOverride)) : dist;
    this.springs.push({ a, b, restLength, kind });
  }

  /**
   * Connects a regular grid of vertices (`(rings + 1) * cols`) with watertight triangles,
   * structural warp/weft/shear/bend springs, and seam lines.
   */
  public wireGrid(
    startVert: number,
    rings: number,
    cols: number,
    wrapU: boolean,
    seamColSet: ReadonlySet<number>,
    markTopBottomSeam = true
  ): void {
    const colEnd = wrapU ? cols : cols - 1;
    for (let r = 0; r < rings; r++) {
      for (let c = 0; c < colEnd; c++) {
        const cNext = wrapU ? (c + 1) % cols : c + 1;
        const a = startVert + r * cols + c;
        const b = startVert + r * cols + cNext;
        const d = startVert + (r + 1) * cols + c;
        const e = startVert + (r + 1) * cols + cNext;
        this.indices.push(a, d, b);
        this.indices.push(b, d, e);
      }
    }

    for (let r = 0; r <= rings; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = startVert + r * cols + c;
        const hasRight = wrapU || c + 1 < cols;
        if (hasRight) {
          const right = startVert + r * cols + (wrapU ? (c + 1) % cols : c + 1);
          const isEdgeSeam = markTopBottomSeam && (r === 0 || r === rings);
          this.addSpring(idx, right, isEdgeSeam ? 'seam' : 'weft');
          if (isEdgeSeam) this.seamEdges.push(idx, right);
        }

        if (r < rings) {
          const down = startVert + (r + 1) * cols + c;
          const isVSeam = seamColSet.has(c) || (!wrapU && (c === 0 || c === cols - 1));
          this.addSpring(idx, down, isVSeam ? 'seam' : 'warp');
          if (isVSeam) this.seamEdges.push(idx, down);

          if (hasRight) {
            const downRight = startVert + (r + 1) * cols + (wrapU ? (c + 1) % cols : c + 1);
            this.addSpring(idx, downRight, 'shear');
          }
          if (wrapU || c > 0) {
            const downLeft = startVert + (r + 1) * cols + (wrapU ? (c - 1 + cols) % cols : c - 1);
            this.addSpring(idx, downLeft, 'shear');
          }
        }

        if (r + 2 <= rings) {
          this.addSpring(idx, startVert + (r + 2) * cols + c, 'bend-warp');
        }
        if (c % 2 === 0 && (wrapU || c + 2 < cols)) {
          const right2 = startVert + r * cols + (wrapU ? (c + 2) % cols : c + 2);
          this.addSpring(idx, right2, 'bend-weft');
        }
      }
    }
  }

  /**
   * Stitches a boundary ring of vertices (e.g. top of a sleeve or trouser leg) to its
   * nearest neighbors on an anchor part (e.g. torso armhole or pelvis hip rise) so
   * multi-part seams move cohesively without splitting apart.
   */
  public stitchRingToPart(
    ringVerts: readonly number[],
    targetStart: number,
    targetEnd: number,
    maxStitchDistM: number,
    snapBlend = 0,
    seamRestLengthM?: number
  ): void {
    const maxDistSq = maxStitchDistM * maxStitchDistM;
    for (let k = 0; k < ringVerts.length; k++) {
      const v = ringVerts[k];
      const v3 = v * 3;
      const vx = this.pos[v3];
      const vy = this.pos[v3 + 1];
      const vz = this.pos[v3 + 2];
      const sideSign = vx >= 0 ? 1 : -1;
      let bestIdx = -1;
      let bestDistSq = maxDistSq;
      for (let t = targetStart; t < targetEnd; t++) {
        const t3 = t * 3;
        const tx = this.pos[t3];
        if (Math.abs(vx) > 0.03 && tx * sideSign < 0.01) continue;
        const dx = tx - vx;
        const dy = this.pos[t3 + 1] - vy;
        const dz = this.pos[t3 + 2] - vz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = t;
        }
      }
      if (bestIdx >= 0) {
        if (snapBlend > 0) {
          const t3 = bestIdx * 3;
          this.pos[v3] = vx + (this.pos[t3] - vx) * snapBlend;
          this.pos[v3 + 1] = vy + (this.pos[t3 + 1] - vy) * snapBlend;
          this.pos[v3 + 2] = vz + (this.pos[t3 + 2] - vz) * snapBlend;
        }
        this.addSpring(v, bestIdx, 'seam', seamRestLengthM);
      }
    }
  }

  public finalize(panels: readonly GarmentPanelDescriptor[]): ArticulatedGarmentMeshData {
    const vCount = this.pos.length / 3;
    const positions = new Float32Array(this.pos);
    return {
      vertexCount: vCount,
      positions,
      restPositions: new Float32Array(positions),
      restOutDirs: new Float32Array(this.outDir),
      uvs: new Float32Array(this.uv),
      baseInvMass: new Float32Array(this.invMass),
      tetherTopVertex: new Int32Array(this.tetherTop),
      vertexRegion: new Uint8Array(this.region),
      vertexBoneA: new Uint8Array(this.boneA),
      vertexBoneB: new Uint8Array(this.boneB),
      vertexBoneWeightA: new Float32Array(this.boneW),
      vertexMaxDrift: new Float32Array(this.maxDrift),
      vertexLayerOffset: new Float32Array(this.layerOffset),
      indices: new Uint32Array(this.indices),
      seamEdges: new Uint32Array(this.seamEdges),
      springs: this.springs,
      panels
    };
  }
}

/**
 * Helper: builds an anatomically coaxial tubular limb sleeve or pant leg along a 2-segment
 * skeletal chain (`upperSeg`: A->B, `lowerSeg`: B->C) with smooth elbow/knee filleting,
 * zero-twist orthonormal framing, natural deltoid/crotch shaping, and 2-bone smooth skinning weights.
 */
function appendTwoSegmentLimbTube(
  acc: ArticulatedMeshAccumulator,
  opts: {
    readonly upperSeg: AvatarLimbSegmentRest;
    readonly lowerSeg: AvatarLimbSegmentRest;
    readonly rings: number;
    readonly cols: number;
    /** Normalized chain parameter for ring 0 (0.0 = hip/shoulder joint, 0.5 = knee/elbow) */
    readonly startT: number;
    /** End normalized chain parameter: 0.5 = knee/elbow, 1.0 = ankle/wrist */
    readonly endT: number;
    readonly region: number;
    readonly parentBone: number;
    readonly upperBone: number;
    readonly lowerBone: number;
    readonly isSleeve: boolean;
    readonly isLeftSide: boolean;
    readonly layerOffset: number;
    readonly uvOffsetU: number;
    readonly evalRadius: (uAlong: number, theta: number, baseLimbR: number) => number;
    readonly evalMaxDrift: (uAlong: number) => number;
    readonly pinTopRing: boolean;
    /** Optional sleeve shoulder ceiling Y so sleeve caps curve smoothly over the deltoid without sticking up */
    readonly shoulderCapMaxY?: number;
    /** Optional sleeve armscye torso-tuck target X so sleeve top ring meets torso armhole cleanly */
    readonly armscyeTargetX?: number;
    /** Optional top-ring contour blending for seamless trouser hip-to-thigh transition */
    readonly shapeVertex?: (
      uAlong: number,
      theta: number,
      x: number,
      y: number,
      z: number
    ) => { readonly x: number; readonly y: number; readonly z: number };
  }
): { readonly startVert: number; readonly endVert: number; readonly topRingVerts: number[] } {
  const { upperSeg, lowerSeg, rings, cols } = opts;
  const startVert = acc.pos.length / 3;
  const topRingVerts: number[] = [];

  const a = upperSeg.a;
  const b = upperSeg.b;
  const c = lowerSeg.b;

  // Compute segment lengths & unit axes
  const uDx = b[0] - a[0];
  const uDy = b[1] - a[1];
  const uDz = b[2] - a[2];
  const uLen = Math.max(0.05, Math.hypot(uDx, uDy, uDz));
  const uAxis: [number, number, number] = [uDx / uLen, uDy / uLen, uDz / uLen];

  const lDx = c[0] - b[0];
  const lDy = c[1] - b[1];
  const lDz = c[2] - b[2];
  const lLen = Math.max(0.05, Math.hypot(lDx, lDy, lDz));
  const lAxis: [number, number, number] = [lDx / lLen, lDy / lLen, lDz / lLen];

  // Build stable front-oriented orthonormal basis for any axis vector
  const buildFrame = (
    ax: number,
    ay: number,
    az: number
  ): {
    readonly fwdX: number;
    readonly fwdY: number;
    readonly fwdZ: number;
    readonly sideX: number;
    readonly sideY: number;
    readonly sideZ: number;
  } => {
    let refX = 0;
    let refY = 0;
    let refZ = 1;
    let dot = refX * ax + refY * ay + refZ * az;
    if (Math.abs(dot) > 0.92) {
      refX = 0;
      refY = 1;
      refZ = 0;
      dot = refX * ax + refY * ay + refZ * az;
    }
    let fx = refX - ax * dot;
    let fy = refY - ay * dot;
    let fz = refZ - az * dot;
    const fLen = Math.max(1e-5, Math.hypot(fx, fy, fz));
    fx /= fLen;
    fy /= fLen;
    fz /= fLen;

    let sx = ay * fz - az * fy;
    let sy = az * fx - ax * fz;
    let sz = ax * fy - ay * fx;
    const sLen = Math.max(1e-5, Math.hypot(sx, sy, sz));
    sx /= sLen;
    sy /= sLen;
    sz /= sLen;

    if (!opts.isSleeve && sx < 0) {
      sx = -sx;
      sy = -sy;
      sz = -sz;
    }
    return { fwdX: fx, fwdY: fy, fwdZ: fz, sideX: sx, sideY: sy, sideZ: sz };
  };

  for (let r = 0; r <= rings; r++) {
    const uAlong = r / rings;
    const sChain = opts.startT + (opts.endT - opts.startT) * uAlong;

    let cx: number, cy: number, cz: number;
    let ax: number, ay: number, az: number;
    let baseLimbR: number;

    if (sChain <= 0.5) {
      const tLocal = sChain * 2;
      cx = a[0] + uDx * tLocal;
      cy = a[1] + uDy * tLocal;
      cz = a[2] + uDz * tLocal;
      const jointBlend = smoothstep(0.36, 0.5, sChain) * 0.5;
      ax = uAxis[0] * (1 - jointBlend) + lAxis[0] * jointBlend;
      ay = uAxis[1] * (1 - jointBlend) + lAxis[1] * jointBlend;
      az = uAxis[2] * (1 - jointBlend) + lAxis[2] * jointBlend;
      const tClamped = clamp(tLocal, 0, 1);
      baseLimbR = upperSeg.radiusA + (upperSeg.radiusB - upperSeg.radiusA) * tClamped;
    } else {
      const tLocal = (sChain - 0.5) * 2;
      cx = b[0] + lDx * tLocal;
      cy = b[1] + lDy * tLocal;
      cz = b[2] + lDz * tLocal;
      const jointBlend = (1 - smoothstep(0.5, 0.64, sChain)) * 0.5;
      ax = lAxis[0] * (1 - jointBlend) + uAxis[0] * jointBlend;
      ay = lAxis[1] * (1 - jointBlend) + uAxis[1] * jointBlend;
      az = lAxis[2] * (1 - jointBlend) + uAxis[2] * jointBlend;
      const tClamped = clamp(tLocal, 0, 1);
      baseLimbR = lowerSeg.radiusA + (lowerSeg.radiusB - lowerSeg.radiusA) * tClamped;
    }
    const aLen = Math.max(1e-5, Math.hypot(ax, ay, az));
    ax /= aLen;
    ay /= aLen;
    az /= aLen;

    const frame = buildFrame(ax, ay, az);

    // Smooth 2-bone skinning weights across shoulder/hip and elbow/knee
    let boneA = opts.upperBone;
    let boneB = opts.upperBone;
    let boneW = 1.0;
    const topBlendEnd = opts.startT + 0.14;
    if (sChain < topBlendEnd) {
      boneA = opts.parentBone;
      boneB = opts.upperBone;
      boneW = (1.0 - smoothstep(opts.startT, topBlendEnd, sChain)) * 0.68;
    } else if (sChain > 0.36 && sChain < 0.64) {
      boneA = opts.upperBone;
      boneB = opts.lowerBone;
      boneW = 1.0 - smoothstep(0.36, 0.64, sChain);
    } else if (sChain >= 0.64) {
      boneA = opts.lowerBone;
      boneB = opts.lowerBone;
      boneW = 1.0;
    }

    const driftM = opts.evalMaxDrift(uAlong);

    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const uFrac = cIdx / cols;
      const theta = uFrac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rad = opts.evalRadius(uAlong, theta, baseLimbR);

      // For trouser legs: strictly prevent left/right inner-thigh overlap across x = 0!
      if (!opts.isSleeve) {
        const rxCand = cx + (frame.sideX * sinT + frame.fwdX * cosT) * rad;
        if (opts.isLeftSide && rxCand < 0.005) {
          const maxAllow = Math.max(baseLimbR + 0.003, cx - 0.005);
          if (Math.abs(sinT) > 0.15) rad = Math.min(rad, maxAllow);
        } else if (!opts.isLeftSide && rxCand > -0.005) {
          const maxAllow = Math.max(baseLimbR + 0.003, -cx - 0.005);
          if (Math.abs(sinT) > 0.15) rad = Math.min(rad, maxAllow);
        }
      }

      const dirX = frame.sideX * sinT + frame.fwdX * cosT;
      const dirY = frame.sideY * sinT + frame.fwdY * cosT;
      const dirZ = frame.sideZ * sinT + frame.fwdZ * cosT;

      let x = cx + dirX * rad;
      let y = Math.max(0.04, cy + dirY * rad);
      let z = cz + dirZ * rad;

      // Anatomical sleeve cap rounding: curve the top deltoid dome smoothly into the armhole
      // so sleeves NEVER protrude above the shoulder like spiky square pads!
      if (opts.isSleeve && uAlong < 0.34) {
        const capW = 1 - smoothstep(0, 0.34, uAlong);
        if (opts.shoulderCapMaxY !== undefined && y > opts.shoulderCapMaxY) {
          y = opts.shoulderCapMaxY + (y - opts.shoulderCapMaxY) * (1 - capW * 0.92);
        }
        // Tuck the very top sleeve ring smoothly inward toward the torso shoulder line (armscye)
        if (opts.armscyeTargetX !== undefined && r <= 1) {
          const tuckW = r === 0 ? 0.52 : 0.22;
          const isOuter = opts.isLeftSide ? x > opts.armscyeTargetX : x < opts.armscyeTargetX;
          if (isOuter && dirY > -0.15) {
            x = x + (opts.armscyeTargetX - x) * tuckW * smoothstep(-0.15, 0.6, dirY);
          }
        }
      }

      if (opts.shapeVertex) {
        const shaped = opts.shapeVertex(uAlong, theta, x, y, z);
        x = shaped.x;
        y = Math.max(0.04, shaped.y);
        z = shaped.z;
      }

      // Keep sleeve top ring dynamic (invMass = 1.0) so tight 4mm armhole seam springs pull it
      // flush onto the torso shoulder line with ZERO dark shoulder notch!
      const isPinned = Boolean(opts.pinTopRing && r === 0);

      // Sleeves use (0, 0) sentinel (skip body BVH); bifurcated trouser legs use length-0.5 local radial outward
      // so AvatarSurfaceBVH enforces same-side collision and never runs skirt cross-leg raycasts!
      let ox = 0;
      let oz = 0;
      if (!opts.isSleeve) {
        const horizLen = Math.hypot(dirX, dirZ);
        if (horizLen > 1e-4) {
          ox = (dirX / horizLen) * 0.5;
          oz = (dirZ / horizLen) * 0.5;
        } else {
          ox = sinT * 0.5;
          oz = cosT * 0.5;
        }
      }

      const uSeamless = uFrac <= 0.5 ? uFrac * 2.0 : (1.0 - uFrac) * 2.0;
      const idx = acc.addVertex({
        x,
        y,
        z,
        ox,
        oz,
        u: (opts.uvOffsetU + uSeamless * 0.5) % 1.0,
        vUv: 1 - uAlong,
        invMass: isPinned ? 0 : 1.0,
        tetherTop: isPinned ? -1 : startVert + cIdx,
        region: opts.region,
        boneA,
        boneB,
        boneW,
        maxDrift: driftM,
        layerOffset: opts.layerOffset
      });
      if (r === 0) topRingVerts.push(idx);
    }
  }

  const endVert = acc.pos.length / 3;
  const seamCols = new Set<number>([0, Math.floor(cols * 0.5)]);
  acc.wireGrid(startVert, rings, cols, true, seamCols, true);
  return { startVert, endVert, topRingVerts };
}

/**
 * Helper: appends complete tailored trousers or athletic joggers using true **seamless bifurcated
 * topology**: the pelvis/rise terminates right at the crotch split height (`crotchSplitY`), and
 * both leg tubes begin cleanly at `crotchSplitY` and stitch directly along the pelvis bottom ring
 * so there is ZERO hanging pelvis flap or overlapping double-layer thigh shelf!
 */
function appendTrousersAssembly(
  acc: ArticulatedMeshAccumulator,
  config: SimulationConfig,
  profile: AvatarBodyProfile | null,
  limbs: AvatarLimbSegments,
  construction: GarmentConstructionOverride,
  particleDistanceMm: ParticleDistanceMm,
  style: 'tailored' | 'joggers'
): { readonly pelvisTris: number; readonly legTris: number } {
  const fitEaseM = (construction.fitEaseCm ?? 0) / (100 * 2 * Math.PI);
  const hemDeltaM = (construction.hemDeltaCm ?? 0) / 100;
  const flareScale = construction.flareScale ?? 1.0;

  const waistY = profile ? profile.waistY : 1.04;
  const hipY = profile ? profile.hipY : 0.87;
  const crotchY = profile && Number.isFinite(profile.crotchY) ? profile.crotchY : hipY - 0.09;
  const ankleY = profile ? profile.ankleY : 0.09;

  const lerpPd = (v20: number, v12: number, v8: number, v2: number): number => {
    const pd = Math.max(2, Math.min(20, particleDistanceMm));
    if (pd >= 12) return Math.round(v12 + ((v20 - v12) * (pd - 12)) / 8);
    if (pd >= 8) return Math.round(v8 + ((v12 - v8) * (pd - 8)) / 4);
    return Math.round(v2 + ((v8 - v2) * (pd - 2)) / 6);
  };
  const pelvisRings = lerpPd(7, 9, 12, 20);
  const pelvisCols = lerpPd(24, 32, 40, 64);
  const legRings = lerpPd(13, 17, 22, 36);
  const legCols = lerpPd(14, 18, 22, 34);

  const pelvisTopY = waistY + (style === 'joggers' ? 0.004 : 0.012);
  // Compute exact crotch bifurcation height right at anatomical crotch so pelvis covers the entire rise
  const thighTopY = Math.min(limbs.leftThigh.a[1], limbs.rightThigh.a[1]);
  const thighBotY = Math.max(limbs.leftThigh.b[1], limbs.rightThigh.b[1]);
  const crotchSplitY = clamp(crotchY, thighBotY + 0.14, Math.min(hipY - 0.075, thighTopY - 0.04));
  const pelvisBotY = crotchSplitY - 0.012;

  const pelvisStart = acc.pos.length / 3;
  const trisBefore = acc.indices.length / 3;
  const pelvisBottomRing: number[] = [];

  for (let r = 0; r <= pelvisRings; r++) {
    const vFrac = r / pelvisRings;
    const y = pelvisTopY + (pelvisBotY - pelvisTopY) * vFrac;
    const isWaist = r === 0;
    const baseEase =
      style === 'joggers'
        ? 0.004 + 0.008 * smoothstep(0.15, 0.9, vFrac) + fitEaseM
        : 0.003 + 0.004 * smoothstep(0.2, 0.85, vFrac) + fitEaseM;

    for (let c = 0; c < pelvisCols; c++) {
      const uFrac = c / pelvisCols;
      const theta = uFrac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const centerMask = Math.pow(Math.abs(cosT), 2.8);
      // Natural tailored rise saddle tuck at front/back center right at crotch bifurcation
      const crotchTuck = vFrac > 0.6 ? -0.004 * centerMask * smoothstep(0.6, 1, vFrac) : 0;
      const pt = sampleTorsoSurface(profile, config.measurements, y, theta, Math.max(0.0025, baseEase + crotchTuck));
      const uSeamless = uFrac <= 0.5 ? uFrac * 2.0 : (1.0 - uFrac) * 2.0;

      const idx = acc.addVertex({
        x: pt.x,
        y: pt.y,
        z: pt.z,
        ox: sinT,
        oz: cosT,
        u: uSeamless,
        vUv: 1 - vFrac * 0.25,
        invMass: isWaist ? 0 : 1.0,
        tetherTop: isWaist ? -1 : pelvisStart + c,
        region: GARMENT_REGION.PELVIS,
        boneA: GARMENT_BONE.WAIST,
        boneB: GARMENT_BONE.WAIST,
        boneW: 1.0,
        maxDrift: isWaist ? 0.008 : 0.015 + 0.012 * vFrac,
        layerOffset: 0
      });
      if (r === pelvisRings) pelvisBottomRing.push(idx);
    }
  }
  const pelvisSeams = new Set<number>([
    0,
    Math.floor(pelvisCols * 0.25),
    Math.floor(pelvisCols * 0.5),
    Math.floor(pelvisCols * 0.75)
  ]);
  acc.wireGrid(pelvisStart, pelvisRings, pelvisCols, true, pelvisSeams, false);
  // Mark top waistband as seam line (NOT the internal crotch bifurcation ring!)
  for (let c = 0; c < pelvisCols; c++) {
    acc.seamEdges.push(pelvisStart + c, pelvisStart + ((c + 1) % pelvisCols));
  }
  const pelvisTris = acc.indices.length / 3 - trisBefore;

  // Start trouser legs 2.4cm ABOVE pelvisBotY so pelvis and leg tubes overlap cleanly with ZERO hip gap during Walk!
  const legAnchorTopY = crotchSplitY + 0.016;
  const solveLegStartT = (thigh: AvatarLimbSegmentRest): number => {
    const dy = thigh.b[1] - thigh.a[1];
    if (Math.abs(dy) < 0.05) return 0.06;
    const tLocal = (legAnchorTopY - thigh.a[1]) / dy;
    return clamp(tLocal * 0.5, 0.0, 0.22);
  };

  const legLenM = Math.max(0.45, hipY - ankleY);
  const endT = clamp(0.95 + hemDeltaM / legLenM, 0.42, 0.99);

  const evalLegRadius = (uAlong: number, theta: number, baseLimbR: number): number => {
    if (style === 'joggers') {
      const cuffTaper = smoothstep(0.84, 1.0, uAlong);
      const baggyEase = 0.013 - 0.004 * uAlong + fitEaseM;
      const cuffEase = 0.0035;
      const ease = baggyEase * (1 - cuffTaper) + cuffEase * cuffTaper;
      return baseLimbR + Math.max(0.003, ease * flareScale);
    }
    const crease = Math.pow(Math.abs(Math.cos(theta)), 6) * 0.0025 * (1 - uAlong * 0.3);
    const straightFlare = 0.0045 + 0.009 * Math.pow(uAlong, 1.15) * flareScale + fitEaseM;
    return baseLimbR + Math.max(0.003, straightFlare) + crease;
  };

  const evalLegDrift = (uAlong: number): number => {
    if (style === 'joggers') {
      const cuffLock = smoothstep(0.86, 1.0, uAlong);
      return (0.022 + 0.026 * Math.sin(uAlong * Math.PI)) * (1 - cuffLock * 0.55);
    }
    return 0.018 + 0.024 * uAlong;
  };

  // Helper: smoothly pull the upper leg collar flush onto the lower pelvis contour so pelvis & legs merge seamlessly!
  const makeLegTopShaper = (isLeftSide: boolean) => {
    return (uAlong: number, _theta: number, x: number, y: number, z: number) => {
      if (uAlong > 0.14) return { x, y, z };
      const blend = 1 - smoothstep(0, 0.14, uAlong);
      const targetY = y + (legAnchorTopY - y) * blend * 0.85;
      const isOuter = isLeftSide ? x > 0.015 : x < -0.015;
      if (!isOuter) return { x, y: targetY, z };
      const bodyTheta = Math.atan2(x, z);
      const easePelvis = style === 'joggers' ? 0.009 + fitEaseM : 0.005 + fitEaseM;
      const surf = sampleTorsoSurface(profile, config.measurements, targetY, bodyTheta, Math.max(0.0025, easePelvis));
      return {
        x: x + (surf.x - x) * blend * 0.78,
        y: targetY,
        z: z + (surf.z - z) * blend * 0.78
      };
    };
  };

  const legTrisBefore = acc.indices.length / 3;
  const leftLeg = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.leftThigh,
    lowerSeg: limbs.leftShin,
    rings: legRings,
    cols: legCols,
    startT: solveLegStartT(limbs.leftThigh),
    endT,
    region: GARMENT_REGION.LEFT_LEG,
    parentBone: GARMENT_BONE.WAIST,
    upperBone: GARMENT_BONE.LEFT_THIGH,
    lowerBone: GARMENT_BONE.LEFT_SHIN,
    isSleeve: false,
    isLeftSide: true,
    layerOffset: 0,
    uvOffsetU: 0,
    evalRadius: evalLegRadius,
    evalMaxDrift: evalLegDrift,
    pinTopRing: false,
    shapeVertex: makeLegTopShaper(true)
  });

  const rightLeg = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.rightThigh,
    lowerSeg: limbs.rightShin,
    rings: legRings,
    cols: legCols,
    startT: solveLegStartT(limbs.rightThigh),
    endT,
    region: GARMENT_REGION.RIGHT_LEG,
    parentBone: GARMENT_BONE.WAIST,
    upperBone: GARMENT_BONE.RIGHT_THIGH,
    lowerBone: GARMENT_BONE.RIGHT_SHIN,
    isSleeve: false,
    isLeftSide: false,
    layerOffset: 0,
    uvOffsetU: 0.5,
    evalRadius: evalLegRadius,
    evalMaxDrift: evalLegDrift,
    pinTopRing: false,
    shapeVertex: makeLegTopShaper(false)
  });

  // Bidirectional seamless bifurcation sewing strictly same-side at matching height (zero gap & low strain!)
  const stitchVertToRing = (v: number, ring: readonly number[], maxDistM: number) => {
    const v3 = v * 3;
    const vx = acc.pos[v3], vy = acc.pos[v3 + 1], vz = acc.pos[v3 + 2];
    let best = -1;
    let bestSq = maxDistM * maxDistM;
    for (let k = 0; k < ring.length; k++) {
      const t = ring[k];
      const t3 = t * 3;
      const dx = acc.pos[t3] - vx, dy = acc.pos[t3 + 1] - vy, dz = acc.pos[t3 + 2] - vz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = t;
      }
    }
    if (best >= 0) {
      acc.addSpring(v, best, 'seam');
    }
  };

  const leftUpperBand: number[] = [];
  const rightUpperBand: number[] = [];
  const bandVertCount = Math.min(legCols * 3, leftLeg.endVert - leftLeg.startVert);
  for (let k = 0; k < bandVertCount; k++) {
    leftUpperBand.push(leftLeg.startVert + k);
    rightUpperBand.push(rightLeg.startVert + k);
  }
  const pelvisLeftRing = pelvisBottomRing.filter(pv => acc.pos[pv * 3] >= -0.008);
  const pelvisRightRing = pelvisBottomRing.filter(pv => acc.pos[pv * 3] <= 0.008);

  for (let c = 0; c < pelvisBottomRing.length; c++) {
    const pv = pelvisBottomRing[c];
    const px = acc.pos[pv * 3];
    if (px >= 0) stitchVertToRing(pv, leftUpperBand, 0.11);
    if (px <= 0) stitchVertToRing(pv, rightUpperBand, 0.11);
  }
  for (let k = 0; k < leftLeg.topRingVerts.length; k++) {
    stitchVertToRing(leftLeg.topRingVerts[k], pelvisLeftRing, 0.11);
  }
  for (let k = 0; k < rightLeg.topRingVerts.length; k++) {
    stitchVertToRing(rightLeg.topRingVerts[k], pelvisRightRing, 0.11);
  }

  const legTris = acc.indices.length / 3 - legTrisBefore;
  return { pelvisTris, legTris };
}

/**
 * Helper: appends upper-body torso + natural set-in left/right sleeves for T-Shirt, Sweatshirt,
 * or Single-Breasted Tailored Suit Blazer.
 */
function appendUpperGarmentAssembly(
  acc: ArticulatedMeshAccumulator,
  config: SimulationConfig,
  profile: AvatarBodyProfile | null,
  limbs: AvatarLimbSegments,
  construction: GarmentConstructionOverride,
  particleDistanceMm: ParticleDistanceMm,
  style: 'tshirt' | 'sweatshirt' | 'suit-blazer'
): { readonly torsoTris: number; readonly sleeveTris: number } {
  const fitEaseM = (construction.fitEaseCm ?? 0) / (100 * 2 * Math.PI);
  const hemDeltaM = (construction.hemDeltaCm ?? 0) / 100;

  const collarY = profile ? profile.collarY : 1.42;
  const waistY = profile ? profile.waistY : 1.04;
  const hipY = profile ? profile.hipY : 0.87;
  const shW = profile ? profile.shoulderHalfWidthM : 0.165;

  // Higher torso circumferential & vertical resolution eliminates bust/ribcage triangle-chord poke-through!
  const lerpPd = (v20: number, v12: number, v8: number, v2: number): number => {
    const pd = Math.max(2, Math.min(20, particleDistanceMm));
    if (pd >= 12) return Math.round(v12 + ((v20 - v12) * (pd - 12)) / 8);
    if (pd >= 8) return Math.round(v8 + ((v12 - v8) * (pd - 8)) / 4);
    return Math.round(v2 + ((v8 - v2) * (pd - 2)) / 6);
  };
  const torsoRings = lerpPd(16, 22, 28, 46);
  const torsoCols = lerpPd(28, 38, 48, 76);
  const isLongSleeve = style !== 'tshirt';
  const sleeveRings = isLongSleeve ? lerpPd(10, 13, 16, 26) : lerpPd(5, 7, 9, 15);
  const sleeveCols = lerpPd(12, 14, 18, 28);

  const isBlazer = style === 'suit-blazer';
  const layerOffset = isBlazer ? 0.005 : 0;
  const torsoRegion = isBlazer ? GARMENT_REGION.JACKET_TORSO : GARMENT_REGION.TORSO;

  const topY = collarY - (style === 'tshirt' ? 0.014 : style === 'sweatshirt' ? 0.006 : 0.004);
  const baseBotY =
    style === 'tshirt'
      ? hipY - 0.020
      : style === 'sweatshirt'
        ? hipY - 0.048
        : hipY - 0.068;
  const botY = clamp(baseBotY - (isBlazer ? hemDeltaM * 0.45 : hemDeltaM), 0.55, waistY - 0.04);

  const torsoStart = acc.pos.length / 3;
  const trisBefore = acc.indices.length / 3;

  // Closed tailored torso wrap (for suit-blazer: crisp buttoned single-breasted front with V-lapel neckline!)
  const wrapU = true;

  for (let r = 0; r <= torsoRings; r++) {
    const vFrac = r / torsoRings;
    const isCollar = r === 0;
    const isUpperYoke = r <= 1;

    let boneA: number = GARMENT_BONE.BUST;
    let boneB: number = GARMENT_BONE.BUST;
    let boneW = 1.0;
    if (vFrac < 0.18) {
      boneA = GARMENT_BONE.COLLAR;
      boneB = GARMENT_BONE.BUST;
      boneW = (1 - smoothstep(0, 0.18, vFrac)) * 0.55;
    } else if (vFrac > 0.55) {
      boneA = GARMENT_BONE.BUST;
      boneB = GARMENT_BONE.WAIST;
      boneW = 1 - smoothstep(0.55, 1.0, vFrac) * 0.85;
    }

    for (let c = 0; c < torsoCols; c++) {
      const theta = (c / torsoCols) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const frontMask = Math.max(0, cosT);
      const sideMask = Math.abs(sinT);

      // Anatomical crewneck / blazer V-lapel neckline scoop tapering smoothly onto shoulders
      let y = topY + (botY - topY) * vFrac;
      if (vFrac < 0.28) {
        const nt = 1 - vFrac / 0.28;
        const neckDrop =
          style === 'tshirt'
            ? 0.048 * Math.pow(frontMask, 2.2)
            : style === 'sweatshirt'
              ? 0.032 * Math.pow(frontMask, 2.2)
              : 0.095 * Math.pow(frontMask, 2.8); // Crisp Savile Row single-breasted V-lapel scoop
        const shoulderSlope = 0.032 * Math.pow(sideMask, 1.8);
        y -= (neckDrop + shoulderSlope) * nt;
      }

      // Thin skin-conforming ease on touching zones (zero inflated predefined shell!)
      let ease: number;
      if (style === 'tshirt') {
        ease = 0.004 + 0.0045 * smoothstep(0.30, 0.9, vFrac) + fitEaseM;
      } else if (style === 'sweatshirt') {
        const ribHemCinch = smoothstep(0.84, 1.0, vFrac);
        const boxyEase = 0.010 + 0.007 * Math.sin(vFrac * Math.PI) + fitEaseM;
        ease = boxyEase * (1 - ribHemCinch * 0.55);
      } else {
        // Tailored suit blazer: crisp single-breasted wool silhouette + Layer 1 clearance over trousers
        const waistProximity = Math.exp(-Math.pow((y - waistY) / 0.11, 2));
        const lowerLayerClearance = smoothstep(0.45, 0.85, vFrac) * 0.0065;
        ease = 0.0085 - 0.0025 * waistProximity + lowerLayerClearance + fitEaseM;
      }

      const pt = sampleTorsoSurface(profile, config.measurements, y, theta, Math.max(0.003, ease));
      let x = pt.x;
      let zOut = pt.z;

      // Subtle tailored shoulder extension to meet armscye smoothly (NO bloated pads!)
      if (vFrac < 0.24 && sideMask > 0.58) {
        const shoulderBlend = (1 - smoothstep(0.02, 0.24, vFrac)) * smoothstep(0.58, 0.96, sideMask);
        const targetCapX = Math.sign(sinT) * (shW + (isBlazer ? 0.008 : style === 'sweatshirt' ? 0.006 : 0.002));
        x = x + (targetCapX - x) * shoulderBlend * 0.55;
      }

      // Subtle sculpted lapel ridge along upper V-front of suit blazer
      if (isBlazer && frontMask > 0.72 && vFrac > 0.04 && vFrac < 0.42) {
        const lapelEdge = Math.sin(Math.min(1, (1 - frontMask) / 0.28) * Math.PI);
        zOut += lapelEdge * 0.004 * (1 - smoothstep(0.28, 0.42, vFrac));
      }

      const uFrac = c / torsoCols;
      const uSeamless = uFrac <= 0.5 ? uFrac * 2.0 : (1.0 - uFrac) * 2.0;

      acc.addVertex({
        x,
        y,
        z: zOut,
        ox: sinT,
        oz: cosT,
        u: uSeamless,
        vUv: 1 - vFrac,
        invMass: isCollar ? 0 : 1.0,
        tetherTop: isCollar ? -1 : torsoStart + c,
        region: torsoRegion,
        boneA,
        boneB,
        boneW,
        maxDrift: isUpperYoke ? 0.012 : style === 'sweatshirt' ? 0.030 + 0.026 * vFrac : 0.022 + 0.025 * vFrac,
        layerOffset
      });
    }
  }
  const torsoEnd = acc.pos.length / 3;
  const torsoSeams = new Set<number>(
    isBlazer
      ? [
          0,
          Math.floor(torsoCols * 0.14),
          Math.floor(torsoCols * 0.25),
          Math.floor(torsoCols * 0.5),
          Math.floor(torsoCols * 0.75),
          Math.floor(torsoCols * 0.86)
        ]
      : [0, Math.floor(torsoCols * 0.25), Math.floor(torsoCols * 0.5), Math.floor(torsoCols * 0.75)]
  );
  acc.wireGrid(torsoStart, torsoRings, torsoCols, wrapU, torsoSeams, true);
  const torsoTris = acc.indices.length / 3 - trisBefore;

  // Build Left & Right Set-In Sleeves coaxially around exact avatar arm segments
  const sleeveEndT = style === 'tshirt' ? 0.23 : style === 'sweatshirt' ? 0.93 : 0.90;
  const evalSleeveRadius = (uAlong: number, _theta: number, baseLimbR: number): number => {
    if (style === 'tshirt') {
      return baseLimbR + Math.max(0.0035, 0.0045 + 0.002 * uAlong + fitEaseM * 0.4);
    }
    if (style === 'sweatshirt') {
      const cuffTaper = smoothstep(0.84, 1.0, uAlong);
      const roomy = 0.010 + 0.003 * Math.sin(uAlong * Math.PI) + fitEaseM * 0.5;
      return baseLimbR + roomy * (1 - cuffTaper) + 0.0035 * cuffTaper;
    }
    // Tailored suit jacket sleeve: crisp thin tailored fit down to wrist
    return baseLimbR + Math.max(0.004, 0.0065 + fitEaseM * 0.35);
  };

  const evalSleeveDrift = (uAlong: number): number => {
    if (style === 'sweatshirt') {
      const cuffLock = smoothstep(0.85, 1.0, uAlong);
      return (0.012 + 0.016 * Math.sin(uAlong * Math.PI)) * (1 - cuffLock * 0.5);
    }
    return 0.010 + 0.013 * uAlong;
  };

  // Natural curved deltoid ceiling so sleeve caps sit flush with the shoulder slope (zero spiky horns!)
  const leftShoulderCapY = limbs.leftArm.a[1] + limbs.leftArm.radiusA * 0.56;
  const rightShoulderCapY = limbs.rightArm.a[1] + limbs.rightArm.radiusA * 0.56;
  const armscyeX = shW - 0.004;

  const sleeveTrisBefore = acc.indices.length / 3;
  const leftSleeve = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.leftArm,
    lowerSeg: limbs.leftForeArm,
    rings: sleeveRings,
    cols: sleeveCols,
    startT: -0.015,
    endT: sleeveEndT,
    region: GARMENT_REGION.LEFT_ARM,
    parentBone: GARMENT_BONE.BUST,
    upperBone: GARMENT_BONE.LEFT_ARM,
    lowerBone: GARMENT_BONE.LEFT_FOREARM,
    isSleeve: true,
    isLeftSide: true,
    layerOffset: isBlazer ? 0.003 : 0,
    uvOffsetU: 0.25,
    evalRadius: evalSleeveRadius,
    evalMaxDrift: evalSleeveDrift,
    pinTopRing: false,
    shoulderCapMaxY: leftShoulderCapY,
    armscyeTargetX: armscyeX
  });
  acc.stitchRingToPart(leftSleeve.topRingVerts, torsoStart, torsoEnd, 0.11, 0.85);

  const rightSleeve = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.rightArm,
    lowerSeg: limbs.rightForeArm,
    rings: sleeveRings,
    cols: sleeveCols,
    startT: -0.015,
    endT: sleeveEndT,
    region: GARMENT_REGION.RIGHT_ARM,
    parentBone: GARMENT_BONE.BUST,
    upperBone: GARMENT_BONE.RIGHT_ARM,
    lowerBone: GARMENT_BONE.RIGHT_FOREARM,
    isSleeve: true,
    isLeftSide: false,
    layerOffset: isBlazer ? 0.003 : 0,
    uvOffsetU: 0.75,
    evalRadius: evalSleeveRadius,
    evalMaxDrift: evalSleeveDrift,
    pinTopRing: false,
    shoulderCapMaxY: rightShoulderCapY,
    armscyeTargetX: -armscyeX
  });
  acc.stitchRingToPart(rightSleeve.topRingVerts, torsoStart, torsoEnd, 0.11, 0.85);

  const sleeveTris = acc.indices.length / 3 - sleeveTrisBefore;
  return { torsoTris, sleeveTris };
}

/**
 * Master entry point: constructs any of the 5 articulated multi-part garment topologies.
 */
export function buildArticulatedGarmentMesh(
  config: SimulationConfig,
  archetype: ArticulatedGarmentArchetypeId,
  profile: AvatarBodyProfile | null,
  construction: GarmentConstructionOverride,
  particleDistanceMm: ParticleDistanceMm
): ArticulatedGarmentMeshData {
  const acc = new ArticulatedMeshAccumulator();
  const limbs = buildDefaultLimbSegments(profile, config.measurements);
  const panels: GarmentPanelDescriptor[] = [];

  if (archetype === 'tailored-pants' || archetype === 'joggers') {
    const style = archetype === 'joggers' ? 'joggers' : 'tailored';
    const { pelvisTris, legTris } = appendTrousersAssembly(
      acc,
      config,
      profile,
      limbs,
      construction,
      particleDistanceMm,
      style
    );
    const labelPrefix = style === 'joggers' ? 'Sweatpants' : 'Trouser';
    const halfLeg = Math.floor(legTris / 2);
    panels.push(
      {
        pieceId: 'trouser-pelvis',
        pieceCode: 'PT-01-W',
        name: `${labelPrefix} Waist & Rise`,
        vertexStart: 0,
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleStart: 0,
        triangleCount: pelvisTris,
        colorHex: '#6B7280'
      },
      {
        pieceId: 'trouser-left-leg',
        pieceCode: 'PT-02-L',
        name: `${labelPrefix} Left Leg`,
        vertexStart: Math.floor(acc.pos.length / 9),
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleStart: pelvisTris,
        triangleCount: halfLeg,
        colorHex: '#4B5563'
      },
      {
        pieceId: 'trouser-right-leg',
        pieceCode: 'PT-03-R',
        name: `${labelPrefix} Right Leg`,
        vertexStart: Math.floor((acc.pos.length * 2) / 9),
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleStart: pelvisTris + halfLeg,
        triangleCount: legTris - halfLeg,
        colorHex: '#374151'
      }
    );
  } else if (archetype === 'crew-tshirt' || archetype === 'sweatshirt') {
    const style = archetype === 'sweatshirt' ? 'sweatshirt' : 'tshirt';
    const { torsoTris, sleeveTris } = appendUpperGarmentAssembly(
      acc,
      config,
      profile,
      limbs,
      construction,
      particleDistanceMm,
      style
    );
    const labelPrefix = style === 'sweatshirt' ? 'Sweatshirt' : 'T-Shirt';
    const halfSleeve = Math.floor(sleeveTris / 2);
    panels.push(
      {
        pieceId: 'top-torso',
        pieceCode: 'TP-01-B',
        name: `${labelPrefix} Body`,
        vertexStart: 0,
        vertexCount: Math.floor(acc.pos.length / 6),
        triangleStart: 0,
        triangleCount: torsoTris,
        colorHex: '#6B7280'
      },
      {
        pieceId: 'top-left-sleeve',
        pieceCode: 'TP-02-L',
        name: `${labelPrefix} Left Sleeve`,
        vertexStart: Math.floor(acc.pos.length / 6),
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleStart: torsoTris,
        triangleCount: halfSleeve,
        colorHex: '#4B5563'
      },
      {
        pieceId: 'top-right-sleeve',
        pieceCode: 'TP-03-R',
        name: `${labelPrefix} Right Sleeve`,
        vertexStart: Math.floor((acc.pos.length * 3) / 12),
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleStart: torsoTris + halfSleeve,
        triangleCount: sleeveTris - halfSleeve,
        colorHex: '#374151'
      }
    );
  } else {
    // 'tailored-suit': Full 2-Layer Ensemble (Layer 0 Suit Trousers + Layer 1 Structured Blazer & Sleeves)
    const trousers = appendTrousersAssembly(
      acc,
      config,
      profile,
      limbs,
      construction,
      particleDistanceMm,
      'tailored'
    );
    const blazer = appendUpperGarmentAssembly(
      acc,
      config,
      profile,
      limbs,
      construction,
      particleDistanceMm,
      'suit-blazer'
    );
    const trouserTris = trousers.pelvisTris + trousers.legTris;
    panels.push(
      {
        pieceId: 'suit-blazer-body',
        pieceCode: 'SU-01-J',
        name: 'Tailored Blazer Body',
        vertexStart: Math.floor(acc.pos.length / 6),
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleStart: trouserTris,
        triangleCount: blazer.torsoTris,
        colorHex: '#374151'
      },
      {
        pieceId: 'suit-blazer-sleeves',
        pieceCode: 'SU-02-S',
        name: 'Tailored Blazer Sleeves',
        vertexStart: Math.floor((acc.pos.length * 3) / 12),
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleStart: trouserTris + blazer.torsoTris,
        triangleCount: blazer.sleeveTris,
        colorHex: '#4B5563'
      },
      {
        pieceId: 'suit-trousers',
        pieceCode: 'SU-03-P',
        name: 'Tailored Suit Trousers',
        vertexStart: 0,
        vertexCount: Math.floor(acc.pos.length / 6),
        triangleStart: 0,
        triangleCount: trouserTris,
        colorHex: '#1F2937'
      }
    );
  }

  return acc.finalize(panels);
}
