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
  readonly positions: Float32Array;
  readonly restPositions: Float32Array;
  /** [ox, oz] per vertex; (0, 0) sentinel marks sleeve vertices so torso BVH skips them */
  readonly restOutDirs: Float32Array;
  readonly uvs: Float32Array;
  readonly baseInvMass: Float32Array;
  readonly tetherTopVertex: Int32Array;
  readonly vertexRegion: Uint8Array;
  readonly vertexBoneA: Uint8Array;
  readonly vertexBoneB: Uint8Array;
  readonly vertexBoneWeightA: Float32Array;
  /** Per-vertex max allowable drift from animated skinned surface (meters) */
  readonly vertexMaxDrift: Float32Array;
  /** Per-vertex extra layer collision clearance (meters; > 0 for Layer 1 suit blazer over trousers) */
  readonly vertexLayerOffset: Float32Array;
  readonly indices: Uint32Array;
  readonly seamEdges: Uint32Array;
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

  public addSpring(a: number, b: number, kind: ArticulatedSpringSpec['kind']): void {
    const a3 = a * 3;
    const b3 = b * 3;
    const dx = this.pos[b3] - this.pos[a3];
    const dy = this.pos[b3 + 1] - this.pos[a3 + 1];
    const dz = this.pos[b3 + 2] - this.pos[a3 + 2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 1e-5) return;
    this.springs.push({ a, b, restLength: dist, kind });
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
    maxStitchDistM: number
  ): void {
    const maxDistSq = maxStitchDistM * maxStitchDistM;
    for (let k = 0; k < ringVerts.length; k++) {
      const v = ringVerts[k];
      const v3 = v * 3;
      const vx = this.pos[v3];
      const vy = this.pos[v3 + 1];
      const vz = this.pos[v3 + 2];
      let bestIdx = -1;
      let bestDistSq = maxDistSq;
      for (let t = targetStart; t < targetEnd; t++) {
        const t3 = t * 3;
        const dx = this.pos[t3] - vx;
        const dy = this.pos[t3 + 1] - vy;
        const dz = this.pos[t3 + 2] - vz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = t;
        }
      }
      if (bestIdx >= 0) {
        this.addSpring(v, bestIdx, 'seam');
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
 * zero-twist orthonormal framing, and 2-bone smooth skinning weights.
 */
function appendTwoSegmentLimbTube(
  acc: ArticulatedMeshAccumulator,
  opts: {
    readonly upperSeg: AvatarLimbSegmentRest;
    readonly lowerSeg: AvatarLimbSegmentRest;
    readonly rings: number;
    readonly cols: number;
    /** Start offset along upper segment (-0.12 pulls sleeve cap neatly into shoulder) */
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
    // Reference vector: +Z (front of avatar) projected orthogonal to bone axis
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

    // side = axis x fwd (right-handed so theta=0 is +Z front, theta=pi/2 is +X left)
    let sx = ay * fz - az * fy;
    let sy = az * fx - ax * fz;
    let sz = ax * fy - ay * fx;
    const sLen = Math.max(1e-5, Math.hypot(sx, sy, sz));
    sx /= sLen;
    sy /= sLen;
    sz /= sLen;

    // Orient sideX consistently toward +X for vertical legs so outward winding matches Three.js front faces
    if (!opts.isSleeve && sx < 0) {
      sx = -sx;
      sy = -sy;
      sz = -sz;
    }
    return { fwdX: fx, fwdY: fy, fwdZ: fz, sideX: sx, sideY: sy, sideZ: sz };
  };

  for (let r = 0; r <= rings; r++) {
    const uAlong = r / rings;
    // Map uAlong in [0, 1] to chain parameter sChain in [startT, endT] where 0..0.5 is upperSeg, 0.5..1.0 is lowerSeg
    const sChain = opts.startT + (opts.endT - opts.startT) * uAlong;

    let cx: number, cy: number, cz: number;
    let ax: number, ay: number, az: number;
    let baseLimbR: number;

    if (sChain <= 0.5) {
      const tLocal = sChain * 2; // may be slightly negative at shoulder cap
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
    if (sChain < 0.12) {
      boneA = opts.parentBone;
      boneB = opts.upperBone;
      boneW = 1.0 - smoothstep(opts.startT, 0.12, sChain);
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
    const isPinned = opts.pinTopRing && r === 0;

    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const uFrac = cIdx / cols;
      const theta = uFrac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rad = opts.evalRadius(uAlong, theta, baseLimbR);

      // For trouser legs: prevent left/right inner-thigh overlap across x = 0 at crotch/upper thigh!
      if (!opts.isSleeve) {
        const rxCand = cx + (frame.sideX * sinT + frame.fwdX * cosT) * rad;
        if (opts.isLeftSide && rxCand < 0.004) {
          const maxAllow = Math.max(baseLimbR + 0.006, cx - 0.004);
          if (Math.abs(sinT) > 0.2) rad = Math.min(rad, maxAllow);
        } else if (!opts.isLeftSide && rxCand > -0.004) {
          const maxAllow = Math.max(baseLimbR + 0.006, -cx - 0.004);
          if (Math.abs(sinT) > 0.2) rad = Math.min(rad, maxAllow);
        }
      }

      const dirX = frame.sideX * sinT + frame.fwdX * cosT;
      const dirY = frame.sideY * sinT + frame.fwdY * cosT;
      const dirZ = frame.sideZ * sinT + frame.fwdZ * cosT;

      const x = cx + dirX * rad;
      const y = Math.max(0.04, cy + dirY * rad);
      const z = cz + dirZ * rad;

      // Sleeves use (0, 0) outward sentinel so torso BVH skips them cleanly; legs use local radial outward!
      let ox = 0;
      let oz = 0;
      if (!opts.isSleeve) {
        const horizLen = Math.hypot(dirX, dirZ);
        if (horizLen > 1e-4) {
          ox = dirX / horizLen;
          oz = dirZ / horizLen;
        } else {
          ox = sinT;
          oz = cosT;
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
 * Helper: appends complete tailored trousers or athletic joggers (pelvis rise + left & right leg tubes).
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
  const crotchY = profile ? profile.crotchY : 0.78;
  const ankleY = profile ? profile.ankleY : 0.09;

  const pelvisRings = particleDistanceMm === 8 ? 10 : particleDistanceMm === 12 ? 8 : 6;
  const pelvisCols = particleDistanceMm === 8 ? 36 : particleDistanceMm === 12 ? 28 : 22;
  const legRings = particleDistanceMm === 8 ? 22 : particleDistanceMm === 12 ? 17 : 13;
  const legCols = particleDistanceMm === 8 ? 22 : particleDistanceMm === 12 ? 18 : 14;

  const pelvisTopY = waistY + (style === 'joggers' ? 0.005 : 0.015);
  const pelvisBotY = Math.max(crotchY - 0.012, hipY - 0.11);

  const pelvisStart = acc.pos.length / 3;
  const trisBefore = acc.indices.length / 3;

  for (let r = 0; r <= pelvisRings; r++) {
    const vFrac = r / pelvisRings;
    const y = pelvisTopY + (pelvisBotY - pelvisTopY) * vFrac;
    const isWaist = r === 0;
    const baseEase =
      style === 'joggers'
        ? 0.014 + 0.020 * smoothstep(0.1, 0.9, vFrac) + fitEaseM
        : 0.011 + 0.011 * smoothstep(0.15, 0.85, vFrac) + fitEaseM;

    for (let c = 0; c < pelvisCols; c++) {
      const uFrac = c / pelvisCols;
      const theta = uFrac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      // Slight inward saddle shaping near front/back center at the bottom crotch line
      const centerMask = Math.pow(Math.abs(cosT), 2.5);
      const crotchTuck = vFrac > 0.65 ? -0.006 * centerMask * smoothstep(0.65, 1, vFrac) : 0;
      const pt = sampleTorsoSurface(profile, config.measurements, y, theta, Math.max(0.008, baseEase + crotchTuck));
      const uSeamless = uFrac <= 0.5 ? uFrac * 2.0 : (1.0 - uFrac) * 2.0;

      acc.addVertex({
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
        maxDrift: isWaist ? 0.008 : 0.018 + 0.016 * vFrac,
        layerOffset: 0
      });
    }
  }
  const pelvisEnd = acc.pos.length / 3;
  const pelvisSeams = new Set<number>([
    0,
    Math.floor(pelvisCols * 0.25),
    Math.floor(pelvisCols * 0.5),
    Math.floor(pelvisCols * 0.75)
  ]);
  acc.wireGrid(pelvisStart, pelvisRings, pelvisCols, true, pelvisSeams, true);
  const pelvisTris = acc.indices.length / 3 - trisBefore;

  // Compute target endT along leg chain (1.0 = ankle, hemDeltaCm shortens/lengthens cleanly)
  const legLenM = Math.max(0.45, hipY - ankleY);
  const endT = clamp(0.95 + hemDeltaM / legLenM, 0.42, 0.99);

  const evalLegRadius = (uAlong: number, theta: number, baseLimbR: number): number => {
    if (style === 'joggers') {
      // Generous thigh & knee ease with snug ribbed ankle cuff
      const cuffTaper = smoothstep(0.84, 1.0, uAlong);
      const baggyEase = 0.034 - 0.008 * uAlong + fitEaseM;
      const cuffEase = 0.012;
      const ease = baggyEase * (1 - cuffTaper) + cuffEase * cuffTaper;
      return baseLimbR + Math.max(0.010, ease * flareScale);
    }
    // Tailored straight-leg trouser with subtle front/back crease
    const crease = Math.pow(Math.abs(Math.cos(theta)), 6) * 0.005 * (1 - uAlong * 0.3);
    const straightFlare = 0.018 + 0.012 * Math.pow(uAlong, 1.15) * flareScale + fitEaseM;
    return baseLimbR + Math.max(0.011, straightFlare) + crease;
  };

  const evalLegDrift = (uAlong: number): number => {
    if (style === 'joggers') {
      const cuffLock = smoothstep(0.86, 1.0, uAlong);
      return (0.024 + 0.028 * Math.sin(uAlong * Math.PI)) * (1 - cuffLock * 0.55);
    }
    return 0.020 + 0.026 * uAlong;
  };

  const legTrisBefore = acc.indices.length / 3;
  const leftLeg = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.leftThigh,
    lowerSeg: limbs.leftShin,
    rings: legRings,
    cols: legCols,
    startT: -0.04,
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
    pinTopRing: false
  });
  acc.stitchRingToPart(leftLeg.topRingVerts, pelvisStart, pelvisEnd, 0.14);

  const rightLeg = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.rightThigh,
    lowerSeg: limbs.rightShin,
    rings: legRings,
    cols: legCols,
    startT: -0.04,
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
    pinTopRing: false
  });
  acc.stitchRingToPart(rightLeg.topRingVerts, pelvisStart, pelvisEnd, 0.14);

  const legTris = acc.indices.length / 3 - legTrisBefore;
  return { pelvisTris, legTris };
}

/**
 * Helper: appends upper-body torso + left/right sleeves for T-Shirt, Sweatshirt, or Suit Blazer Jacket.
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
  const bustY = profile ? profile.bustY : 1.24;
  const waistY = profile ? profile.waistY : 1.04;
  const hipY = profile ? profile.hipY : 0.87;
  const shW = profile ? profile.shoulderHalfWidthM : 0.165;

  const torsoRings = particleDistanceMm === 8 ? 22 : particleDistanceMm === 12 ? 16 : 12;
  const torsoCols = particleDistanceMm === 8 ? 38 : particleDistanceMm === 12 ? 30 : 24;
  const isLongSleeve = style !== 'tshirt';
  const sleeveRings = isLongSleeve
    ? particleDistanceMm === 8 ? 16 : particleDistanceMm === 12 ? 12 : 9
    : particleDistanceMm === 8 ? 9 : particleDistanceMm === 12 ? 7 : 5;
  const sleeveCols = particleDistanceMm === 8 ? 18 : particleDistanceMm === 12 ? 14 : 12;

  const isBlazer = style === 'suit-blazer';
  const layerOffset = isBlazer ? 0.012 : 0;
  const torsoRegion = isBlazer ? GARMENT_REGION.JACKET_TORSO : GARMENT_REGION.TORSO;

  const topY = collarY - (style === 'tshirt' ? 0.012 : style === 'sweatshirt' ? 0.005 : 0.002);
  const baseBotY =
    style === 'tshirt'
      ? hipY - 0.025
      : style === 'sweatshirt'
        ? hipY - 0.055
        : hipY - 0.075;
  const botY = clamp(baseBotY - (isBlazer ? hemDeltaM * 0.45 : hemDeltaM), 0.55, waistY - 0.04);

  const torsoStart = acc.pos.length / 3;
  const trisBefore = acc.indices.length / 3;

  // For suit blazer: open V-front wrap panel (`wrapU = false`) so notched lapel & open front read crisply!
  const wrapU = !isBlazer;

  for (let r = 0; r <= torsoRings; r++) {
    const vFrac = r / torsoRings;
    const isCollar = r === 0;
    const isUpperYoke = r <= 1;

    // Smooth torso skinning blend from BUST/COLLAR -> WAIST near the hem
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
      let theta: number;
      if (wrapU) {
        theta = (c / torsoCols) * Math.PI * 2;
      } else {
        // Blazer open front V-notch: wide lapel V above button stance (vFrac < 0.62), narrow cutaway below
        const vNotchHalfRad =
          vFrac < 0.62
            ? 0.24 * (1 - smoothstep(0, 0.62, vFrac)) + 0.06
            : 0.06 + 0.14 * smoothstep(0.62, 1.0, vFrac);
        const span = Math.PI * 2 - vNotchHalfRad * 2;
        theta = vNotchHalfRad + (c / (torsoCols - 1)) * span;
      }

      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const frontMask = Math.max(0, cosT);
      const sideMask = Math.abs(sinT);

      // Anatomical crewneck / collar scoop at front center, tapering cleanly onto shoulders
      let y = topY + (botY - topY) * vFrac;
      if (vFrac < 0.22) {
        const nt = 1 - vFrac / 0.22;
        const neckDrop =
          style === 'tshirt'
            ? 0.044 * Math.pow(frontMask, 2.0)
            : style === 'sweatshirt'
              ? 0.032 * Math.pow(frontMask, 2.0)
              : 0.018 * Math.pow(frontMask, 1.6);
        const shoulderSlope = 0.028 * Math.pow(sideMask, 1.8);
        y -= (neckDrop + shoulderSlope) * nt;
      }

      // Garment-specific tailored radial ease
      let ease: number;
      if (style === 'tshirt') {
        ease = 0.016 + 0.008 * smoothstep(0.2, 0.9, vFrac) + fitEaseM;
      } else if (style === 'sweatshirt') {
        const ribHemCinch = smoothstep(0.84, 1.0, vFrac);
        const boxyEase = 0.030 + 0.014 * Math.sin(vFrac * Math.PI) + fitEaseM;
        ease = boxyEase * (1 - ribHemCinch * 0.42);
      } else {
        // Structured suit blazer: padded shoulder line + tailored waist suppression + Layer 1 clearance over pants!
        const waistProximity = Math.exp(-Math.pow((y - waistY) / 0.11, 2));
        const lowerLayerClearance = smoothstep(0.45, 0.85, vFrac) * 0.015;
        ease = 0.024 - 0.007 * waistProximity + lowerLayerClearance + fitEaseM;
      }

      const pt = sampleTorsoSurface(profile, config.measurements, y, theta, Math.max(0.010, ease));
      let x = pt.x;
      const z = pt.z;

      // Expand upper shoulder cap smoothly to meet sleeve armscye without gaps
      if (vFrac < 0.26 && sideMask > 0.55) {
        const shoulderBlend = (1 - smoothstep(0.02, 0.26, vFrac)) * smoothstep(0.55, 0.96, sideMask);
        const targetCapX = Math.sign(sinT) * (shW + (isBlazer ? 0.026 : style === 'sweatshirt' ? 0.022 : 0.014));
        x = x + (targetCapX - x) * shoulderBlend * 0.72;
      }

      // Structured blazer notched lapel roll at front opening edges
      let zOut = z;
      if (isBlazer && (c <= 1 || c >= torsoCols - 2) && vFrac > 0.08 && vFrac < 0.62) {
        const lapelRoll = Math.sin(((vFrac - 0.08) / 0.54) * Math.PI) * 0.012;
        zOut += lapelRoll;
      }

      const uFrac = wrapU ? c / torsoCols : c / (torsoCols - 1);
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
        maxDrift: isUpperYoke ? 0.012 : style === 'sweatshirt' ? 0.032 + 0.028 * vFrac : 0.022 + 0.028 * vFrac,
        layerOffset
      });
    }
  }
  const torsoEnd = acc.pos.length / 3;
  const torsoSeams = new Set<number>(
    wrapU
      ? [0, Math.floor(torsoCols * 0.25), Math.floor(torsoCols * 0.5), Math.floor(torsoCols * 0.75)]
      : [0, Math.floor(torsoCols * 0.25), Math.floor(torsoCols * 0.5), Math.floor(torsoCols * 0.75), torsoCols - 1]
  );
  acc.wireGrid(torsoStart, torsoRings, torsoCols, wrapU, torsoSeams, true);
  const torsoTris = acc.indices.length / 3 - trisBefore;

  // Build Left & Right Sleeves coaxially around exact avatar arm segments
  const sleeveEndT = style === 'tshirt' ? 0.25 : style === 'sweatshirt' ? 0.94 : 0.91;
  const evalSleeveRadius = (uAlong: number, _theta: number, baseLimbR: number): number => {
    if (style === 'tshirt') {
      return baseLimbR + Math.max(0.013, 0.017 + 0.004 * uAlong + fitEaseM * 0.5);
    }
    if (style === 'sweatshirt') {
      const cuffTaper = smoothstep(0.84, 1.0, uAlong);
      const roomy = 0.026 + 0.005 * Math.sin(uAlong * Math.PI) + fitEaseM * 0.6;
      return baseLimbR + roomy * (1 - cuffTaper) + 0.011 * cuffTaper;
    }
    // Tailored suit jacket sleeve: crisp shoulder cap ease tapering smoothly to tailored wrist
    const shoulderCap = (1 - smoothstep(0, 0.22, uAlong)) * 0.009;
    return baseLimbR + Math.max(0.013, 0.019 + shoulderCap + fitEaseM * 0.4);
  };

  const evalSleeveDrift = (uAlong: number): number => {
    if (style === 'sweatshirt') {
      const cuffLock = smoothstep(0.85, 1.0, uAlong);
      return (0.014 + 0.022 * Math.sin(uAlong * Math.PI)) * (1 - cuffLock * 0.5);
    }
    return 0.012 + 0.016 * uAlong;
  };

  const sleeveTrisBefore = acc.indices.length / 3;
  const leftSleeve = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.leftArm,
    lowerSeg: limbs.leftForeArm,
    rings: sleeveRings,
    cols: sleeveCols,
    startT: -0.07,
    endT: sleeveEndT,
    region: GARMENT_REGION.LEFT_ARM,
    parentBone: GARMENT_BONE.BUST,
    upperBone: GARMENT_BONE.LEFT_ARM,
    lowerBone: GARMENT_BONE.LEFT_FOREARM,
    isSleeve: true,
    isLeftSide: true,
    layerOffset: isBlazer ? 0.004 : 0,
    uvOffsetU: 0.25,
    evalRadius: evalSleeveRadius,
    evalMaxDrift: evalSleeveDrift,
    pinTopRing: false
  });
  acc.stitchRingToPart(leftSleeve.topRingVerts, torsoStart, torsoEnd, 0.14);

  const rightSleeve = appendTwoSegmentLimbTube(acc, {
    upperSeg: limbs.rightArm,
    lowerSeg: limbs.rightForeArm,
    rings: sleeveRings,
    cols: sleeveCols,
    startT: -0.07,
    endT: sleeveEndT,
    region: GARMENT_REGION.RIGHT_ARM,
    parentBone: GARMENT_BONE.BUST,
    upperBone: GARMENT_BONE.RIGHT_ARM,
    lowerBone: GARMENT_BONE.RIGHT_FOREARM,
    isSleeve: true,
    isLeftSide: false,
    layerOffset: isBlazer ? 0.004 : 0,
    uvOffsetU: 0.75,
    evalRadius: evalSleeveRadius,
    evalMaxDrift: evalSleeveDrift,
    pinTopRing: false
  });
  acc.stitchRingToPart(rightSleeve.topRingVerts, torsoStart, torsoEnd, 0.14);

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
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleCount: pelvisTris,
        visible: true
      },
      {
        pieceId: 'trouser-left-leg',
        pieceCode: 'PT-02-L',
        name: `${labelPrefix} Left Leg`,
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleCount: halfLeg,
        visible: true
      },
      {
        pieceId: 'trouser-right-leg',
        pieceCode: 'PT-03-R',
        name: `${labelPrefix} Right Leg`,
        vertexCount: Math.floor(acc.pos.length / 9),
        triangleCount: legTris - halfLeg,
        visible: true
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
        vertexCount: Math.floor(acc.pos.length / 6),
        triangleCount: torsoTris,
        visible: true
      },
      {
        pieceId: 'top-left-sleeve',
        pieceCode: 'TP-02-L',
        name: `${labelPrefix} Left Sleeve`,
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleCount: halfSleeve,
        visible: true
      },
      {
        pieceId: 'top-right-sleeve',
        pieceCode: 'TP-03-R',
        name: `${labelPrefix} Right Sleeve`,
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleCount: sleeveTris - halfSleeve,
        visible: true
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
    panels.push(
      {
        pieceId: 'suit-blazer-body',
        pieceCode: 'SU-01-J',
        name: 'Tailored Blazer Body',
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleCount: blazer.torsoTris,
        visible: true
      },
      {
        pieceId: 'suit-blazer-sleeves',
        pieceCode: 'SU-02-S',
        name: 'Tailored Blazer Sleeves',
        vertexCount: Math.floor(acc.pos.length / 12),
        triangleCount: blazer.sleeveTris,
        visible: true
      },
      {
        pieceId: 'suit-trousers',
        pieceCode: 'SU-03-P',
        name: 'Tailored Suit Trousers',
        vertexCount: Math.floor(acc.pos.length / 6),
        triangleCount: trousers.pelvisTris + trousers.legTris,
        visible: true
      }
    );
  }

  return acc.finalize(panels);
}
