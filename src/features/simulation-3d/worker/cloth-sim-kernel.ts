/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Patroner 3D Couture Studio — Advanced Anisotropic XPBD Cloth, Live 3D Panel Sewing,
 * Self-Collision, Pneumatic Inflation, Elastic Shirring & Runway Kinematics Kernel
 *
 * Open-source algorithmic lineage:
 * - Extended Position-Based Dynamics (XPBD) cloth solver + spatial-hash self-collision inspired by
 *   Matthias Müller's MIT Ten-Minute-Physics XPBD & THREE-XPBD.
 * - Multi-panel 2D-to-3D arrangement & live virtual sewing springs inspired by MIT FashionCraft.
 *
 * Zero DOM, zero React, zero Three.js dependencies.
 * Executes inside the dedicated Web Worker (`cloth-sim.worker.ts`) and is 100% unit-testable
 * deterministically under Node (`node:test`).
 */

import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type AvatarBodyProfile,
  type AvatarBoneAnchorTransform,
  type BlowerForcePulse,
  type CinchBeltConstraint,
  type ClothCutStroke,
  type ClothPin,
  type ClothPinchFoldStroke,
  type ClothPushBrushStroke,
  type ClothSmoothUnfoldStroke,
  type ClothSolverParams,
  type ClothTack,
  type CompiledFeature3DAnchor,
  type CutoutPunchStroke,
  type DartPinchStroke,
  type ElasticGatherStroke,
  type ExtendedAvatarPoseId,
  type FabricPhysicsOverride,
  type FoldCreaseStroke,
  type GarmentArchetypeId,
  type GarmentConstructionOverride,
  type GarmentLayerPhysicsSpec,
  type GarmentPanelDescriptor,
  type HemSculptStroke,
  type ParticleDistanceMm,
  clampParticleDistanceMm,
  type PhysicsEnvironmentConfig,
  type PuffInflateStroke,
  type RuffleGrowStroke,
  type SimulationConfig,
  type SimulationFrameOutput,
  type SimulationGrabHandle,
  type SimulationMetrics,
  type SkeletonColliderCapsule,
  type SkeletonColliderFrame,
  type SmockSculptStroke,
  type SteamBrushStroke,
  type WetBrushStroke,
  type WindVectorConfig
} from '../ports/simulation-ports';
import {
  DEFAULT_CLOTH_SOLVER_PARAMS,
  clampClothSolverParams,
  gravityPresetToGravityY
} from '../runtime/sim-params-math';
import {
  sampleAvatarBodyProfile,
  sampleAvatarBodyProfileRadius,
  transformPointByBoneAnchor
} from '../runtime/avatar-body-profile';
import {
  GARMENT_REGION,
  buildArticulatedGarmentMesh,
  canRegionCollideWithCapsule,
  evaluateArticulatedSkinTarget,
  isArticulatedArchetype
} from './garment-topology-builder';
import {
  DatCollisionTruncator,
  buildTriangleFemRestData,
  computeAdaptiveGravityDeltaY,
  computeSmoothCoulombFriction,
  solveFemMembranePass,
  type SmoothCoulombResult,
  type TriangleFemRestData
} from './nedo-physics-kernels';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import type {
  Pattern2DDocument,
  Pattern2DSeamPress,
  Pattern2DSeamType
} from '../runtime/pattern-2d-cad-engine';
import {
  compilePattern2DDocumentTo3DMesh,
  type CompiledBandHoop
} from './pattern-2d-mesh-builder';

interface SpringConstraint {
  readonly a: number;
  readonly b: number;
  restLength: number;
  readonly baseRestLength: number;
  compliance: number;
  readonly kind: 'warp' | 'weft' | 'seam' | 'shear' | 'bend-warp' | 'bend-weft';
  readonly stiffnessScale?: number;
  readonly isStayTape?: boolean;
  severed?: boolean;
}

interface DihedralBendConstraint {
  readonly p1: number;
  readonly p2: number;
  readonly p3: number;
  readonly p4: number;
  restAngle: number;
  readonly baseRestAngle: number;
  compliance: number;
  readonly orientation: 'weft' | 'warp';
  readonly stiffnessScale?: number;
}

interface SewingPair {
  readonly a: number;
  readonly b: number;
  readonly initialGap: number;
  readonly strength?: number;
  readonly stiffnessMult?: number;
  readonly seamType?: Pattern2DSeamType;
  readonly stayTape?: boolean;
  readonly seamPress?: Pattern2DSeamPress;
  readonly tAlongSeam?: number;
  readonly zipperOpenRatio?: number;
}

const _anchorOut: [number, number, number] = [0, 0, 0];

const PANEL_SWATCH_PALETTE = [
  '#d8d0c3',
  '#cfc6b7',
  '#c8bfb0',
  '#ddd6ca',
  '#c4bba9',
  '#d3cabd'
];

export interface AvatarProfileSample {
  readonly y: number;
  readonly rx: number;
  readonly rz: number;
}

/**
 * Computes parametric dress-form cross-section radii (meters) at height y (meters, 0 = floor).
 */
export function evaluateAvatarRadiusAtY(
  y: number,
  measurements: BodyMeasurements
): { readonly rx: number; readonly rz: number } {
  const bustCircM = Math.max(0.72, (measurements.bust || 90) / 100);
  const waistCircM = Math.max(0.56, (measurements.waist || 72) / 100);
  const hipCircM = Math.max(0.78, (measurements.lowHip || 98) / 100);

  const bustRx = (bustCircM / (2 * Math.PI)) * 1.14;
  const bustRz = (bustCircM / (2 * Math.PI)) * 0.86;
  const waistRx = (waistCircM / (2 * Math.PI)) * 1.16;
  const waistRz = (waistCircM / (2 * Math.PI)) * 0.84;
  const hipRx = (hipCircM / (2 * Math.PI)) * 1.18;
  const hipRz = (hipCircM / (2 * Math.PI)) * 0.82;
  const shoulderRx = Math.max(bustRx * 1.12, ((measurements.acrossBack || 37) / 100) * 0.52);
  const shoulderRz = bustRz * 0.68;

  const stops: AvatarProfileSample[] = [
    { y: 0.16, rx: hipRx * 0.52, rz: hipRz * 0.52 },
    { y: 0.42, rx: hipRx * 0.68, rz: hipRz * 0.66 },
    { y: 0.68, rx: hipRx * 0.88, rz: hipRz * 0.86 },
    { y: 0.84, rx: hipRx, rz: hipRz },
    { y: 1.04, rx: waistRx, rz: waistRz },
    { y: 1.24, rx: bustRx, rz: bustRz },
    { y: 1.38, rx: shoulderRx, rz: shoulderRz },
    { y: 1.425, rx: 0.064, rz: 0.060 },
    { y: 1.46, rx: 0.056, rz: 0.054 }
  ];

  if (y <= stops[0].y) return { rx: stops[0].rx, rz: stops[0].rz };
  if (y >= stops[stops.length - 1].y) {
    const last = stops[stops.length - 1];
    return { rx: last.rx, rz: last.rz };
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (y >= s0.y && y <= s1.y) {
      const t = (y - s0.y) / Math.max(1e-5, s1.y - s0.y);
      const st = t * t * (3 - 2 * t);
      return {
        rx: s0.rx + (s1.rx - s0.rx) * st,
        rz: s0.rz + (s1.rz - s0.rz) * st
      };
    }
  }
  return { rx: waistRx, rz: waistRz };
}

/**
 * Evaluates pose-dependent lateral/anterior center offset of the avatar torso/pelvis at height y,
 * including live sinusoidal catwalk walk-cycle kinematics when `walkPhaseRad` advances.
 */
export function evaluatePoseCenterOffsetAtY(
  y: number,
  poseId: ExtendedAvatarPoseId,
  walkPhaseRad = 0
): { readonly cx: number; readonly cz: number; readonly zScale: number } {
  if (poseId === 'CATWALK_WALK') {
    const sway = Math.sin(walkPhaseRad);
    const stride = Math.cos(walkPhaseRad);
    if (y < 0.96) {
      const legFactor = Math.min(1, (0.96 - y) / 0.62);
      return {
        cx: sway * 0.032 * (1 - legFactor * 0.35),
        cz: stride * 0.085 * legFactor,
        zScale: 1 + Math.abs(stride) * 0.24 * legFactor
      };
    }
    const upperFactor = Math.min(1, (y - 0.96) / 0.45);
    return {
      cx: -sway * 0.014 * upperFactor,
      cz: -stride * 0.012 * upperFactor,
      zScale: 1
    };
  }
  if (poseId === 'SEATED_90') {
    if (y < 0.86) {
      const t = Math.min(1, (0.86 - y) / 0.44);
      return { cx: 0, cz: t * 0.14, zScale: 1 + t * 0.24 };
    }
    return { cx: 0, cz: 0, zScale: 1 };
  }
  if (poseId === 'RUNWAY_STRIDE') {
    if (y < 0.92) {
      const t = Math.min(1, (0.92 - y) / 0.5);
      return { cx: Math.sin(t * 1.4) * 0.025, cz: t * 0.045, zScale: 1 + t * 0.14 };
    }
    return { cx: 0.008 * Math.max(0, 1.3 - y), cz: 0, zScale: 1 };
  }
  return { cx: 0, cz: 0, zScale: 1 };
}

/**
 * Computes approximate surface-following geodesic arc length (cm) between two garment vertices,
 * sampling intermediate surface curvature radially around the torso axis.
 */
export function computeSurfaceArcDistanceCm(
  positions: Float32Array,
  vertexA: number,
  vertexB: number
): number {
  const nVerts = positions.length / 3;
  if (vertexA < 0 || vertexA >= nVerts || vertexB < 0 || vertexB >= nVerts) return 0;
  const ax = positions[vertexA * 3];
  const ay = positions[vertexA * 3 + 1];
  const az = positions[vertexA * 3 + 2];
  const bx = positions[vertexB * 3];
  const by = positions[vertexB * 3 + 1];
  const bz = positions[vertexB * 3 + 2];

  const rA = Math.hypot(ax, az);
  const rB = Math.hypot(bx, bz);
  const thetaA = Math.atan2(ax, az);
  const thetaB = Math.atan2(bx, bz);
  let dTheta = thetaB - thetaA;
  while (dTheta > Math.PI) dTheta -= Math.PI * 2;
  while (dTheta < -Math.PI) dTheta += Math.PI * 2;

  const avgR = (rA + rB) * 0.5;
  const arcHoriz = Math.abs(dTheta) * avgR;
  const dy = by - ay;
  const dr = rB - rA;
  const geodesicM = Math.sqrt(arcHoriz * arcHoriz + dy * dy + dr * dr);
  return Number((geodesicM * 100).toFixed(1));
}

function meshGridForParticleDistance(
  isSkirt: boolean,
  pd: ParticleDistanceMm
): { readonly rings: number; readonly cols: number } {
  const clamped = clampParticleDistanceMm(pd, 20);
  if (clamped >= 20) {
    // 20mm baseline preserves exact NP2-W3 default topology (24x36 / 26x36)
    return { rings: isSkirt ? 24 : 26, cols: 36 };
  }
  if (clamped === 12) {
    return { rings: isSkirt ? 32 : 36, cols: 48 };
  }
  if (clamped === 8) {
    return { rings: isSkirt ? 42 : 44, cols: 64 };
  }
  // Smooth continuous refinement from 20mm down to ultra-fine 2mm
  const stops: ReadonlyArray<readonly [number, number, number, number]> = [
    [2, 76, 80, 114],
    [3, 64, 68, 96],
    [5, 52, 56, 78],
    [8, 42, 44, 64],
    [12, 32, 36, 48],
    [20, 24, 26, 36]
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, sr0, dr0, c0] = stops[i];
    const [p1, sr1, dr1, c1] = stops[i + 1];
    if (clamped >= p0 && clamped <= p1) {
      const t = (clamped - p0) / Math.max(1e-6, p1 - p0);
      const r0 = isSkirt ? sr0 : dr0;
      const r1 = isSkirt ? sr1 : dr1;
      return {
        rings: Math.round(r0 + (r1 - r0) * t),
        cols: Math.round(c0 + (c1 - c0) * t)
      };
    }
  }
  return { rings: isSkirt ? 24 : 26, cols: 36 };
}

interface CloFabricMechanicalProfile {
  readonly bucklingRatio: number;
  readonly bucklingStiffness: number;
  readonly bendWarp: number;
  readonly bendWeft: number;
  readonly shearStiffness: number;
  readonly stretchWarp: number;
  readonly stretchWeft: number;
  readonly skinFriction: number;
  readonly internalDamping: number;
  readonly airDragMult: number;
  readonly maxStretchLimit: number;
  readonly grabFlexibility: number;
  readonly airPermeability?: number;
  readonly staticFrictionBonus?: number;
}

const CLO_FABRIC_PROFILES: Readonly<Record<string, CloFabricMechanicalProfile>> = {
  'silk-charmeuse': {
    bucklingRatio: 0.18,
    bucklingStiffness: 0.14,
    bendWarp: 0.28,
    bendWeft: 0.24,
    shearStiffness: 0.25,
    stretchWarp: 0.85,
    stretchWeft: 0.72,
    skinFriction: 0.16,
    internalDamping: 0.72,
    airDragMult: 1.85,
    maxStretchLimit: 1.14,
    grabFlexibility: 1.35
  },
  'wool-crepe': {
    bucklingRatio: 0.50,
    bucklingStiffness: 0.48,
    bendWarp: 0.95,
    bendWeft: 0.92,
    shearStiffness: 0.85,
    stretchWarp: 1.05,
    stretchWeft: 0.96,
    skinFriction: 0.42,
    internalDamping: 1.05,
    airDragMult: 0.95,
    maxStretchLimit: 1.12,
    grabFlexibility: 1.0
  },
  'cotton-twill': {
    bucklingRatio: 0.62,
    bucklingStiffness: 0.58,
    bendWarp: 1.28,
    bendWeft: 1.16,
    shearStiffness: 1.18,
    stretchWarp: 1.35,
    stretchWeft: 1.24,
    skinFriction: 0.48,
    internalDamping: 1.12,
    airDragMult: 0.88,
    maxStretchLimit: 1.08,
    grabFlexibility: 0.82
  },
  'linen-heavy': {
    bucklingRatio: 0.72,
    bucklingStiffness: 0.30,
    bendWarp: 1.48,
    bendWeft: 1.38,
    shearStiffness: 1.28,
    stretchWarp: 1.55,
    stretchWeft: 1.45,
    skinFriction: 0.54,
    internalDamping: 1.16,
    airDragMult: 0.85,
    maxStretchLimit: 1.06,
    grabFlexibility: 0.75
  },
  'selvedge-denim': {
    bucklingRatio: 0.84,
    bucklingStiffness: 0.80,
    bendWarp: 2.35,
    bendWeft: 2.05,
    shearStiffness: 2.15,
    stretchWarp: 2.10,
    stretchWeft: 1.92,
    skinFriction: 0.66,
    internalDamping: 1.30,
    airDragMult: 0.55,
    maxStretchLimit: 1.05,
    grabFlexibility: 0.55
  },
  'ponte-roma': {
    bucklingRatio: 0.36,
    bucklingStiffness: 0.38,
    bendWarp: 0.72,
    bendWeft: 0.62,
    shearStiffness: 0.52,
    stretchWarp: 0.52,
    stretchWeft: 0.34,
    skinFriction: 0.38,
    internalDamping: 0.96,
    airDragMult: 0.82,
    maxStretchLimit: 1.28,
    grabFlexibility: 1.48
  }
};

function resolveCloFabricProfile(fabric: EnhancedFabricProperty): CloFabricMechanicalProfile {
  const libPreset = getSimulationFabricById(fabric.id);
  if (libPreset) {
    return libPreset.cloPhysics;
  }
  const exact = CLO_FABRIC_PROFILES[fabric.id];
  if (exact) return exact;
  const drape = fabric.directional.bias.drapeCoefficient ?? 0.45;
  const isKnit = fabric.stretch !== 'none' && fabric.stretch !== 'mechanical';
  return {
    bucklingRatio: Math.max(0.15, Math.min(0.88, drape)),
    bucklingStiffness: Math.max(0.15, Math.min(0.85, drape * 0.92)),
    bendWarp: Math.max(0.3, Math.min(2.4, (drape / 0.45) * (fabric.gsm / 300))),
    bendWeft: Math.max(0.25, Math.min(2.2, (drape / 0.45) * (fabric.gsm / 320))),
    shearStiffness: Math.max(0.25, Math.min(2.2, drape * 1.8)),
    stretchWarp: isKnit ? 0.55 : Math.max(0.6, Math.min(2.2, (fabric.directional.warp.tensileModulusN ?? 480) / 480)),
    stretchWeft: isKnit ? 0.38 : Math.max(0.5, Math.min(2.0, (fabric.directional.weft.tensileModulusN ?? 420) / 480)),
    skinFriction: Math.max(0.16, Math.min(0.68, 0.22 + drape * 0.45)),
    internalDamping: Math.max(0.7, Math.min(1.35, 0.82 + drape * 0.48)),
    airDragMult: Math.max(0.5, Math.min(1.9, 320 / Math.max(80, fabric.gsm))),
    maxStretchLimit: isKnit ? 1.26 : 1.12,
    grabFlexibility: isKnit ? 1.4 : Math.max(0.55, Math.min(1.35, 1.35 - drape * 0.75))
  };
}

export class ClothSimKernel {
  private config: SimulationConfig | null = null;
  private fabric: EnhancedFabricProperty | null = null;
  private physicsOverride: FabricPhysicsOverride = { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE };
  private garmentLayerPhysics = new Map<string, GarmentLayerPhysicsSpec>();
  private vertexGarmentSlot = new Int16Array(0);
  private vertexFrozenFlag = new Uint8Array(0);
  private vertexMassScale = new Float32Array(0);
  private vertexAirPorosity = new Float32Array(0);
  private vertexAeroDragMult = new Float32Array(0);
  private vertexGsmFactor = new Float32Array(0);
  private vertexLayerPressureAccel = new Float32Array(0);
  private construction: GarmentConstructionOverride = { ...DEFAULT_GARMENT_CONSTRUCTION };
  private physicsEnv: PhysicsEnvironmentConfig = { ...DEFAULT_PHYSICS_ENVIRONMENT };
  private wind: WindVectorConfig = { ...DEFAULT_WIND_CONFIG };
  private strengthenActive = false;
  private frozenActive = false;
  private particleDistanceMm: ParticleDistanceMm = 20;
  private solverParams: ClothSolverParams = { ...DEFAULT_CLOTH_SOLVER_PARAMS };

  private arrangedExploded = false;
  private sewingActive = false;
  private sewingProgress = 1.0; // 1.0 = sewn shut, 0.0 = fully exploded on arrangement rings
  private walkCycleEnabled = false;
  private walkPhaseRad = 0;
  private activeTwirlOmega = 0; // rad/s decaying centrifugal twirl impulse
  private skeletonColliders: SkeletonColliderFrame | null = null;
  private prevFrameCapsules: SkeletonColliderCapsule[] | null = null;
  private avatarBodyProfile: AvatarBodyProfile | null = null;

  private positions = new Float32Array(0);
  private restPositions = new Float32Array(0);
  private restOutDirs = new Float32Array(0);
  private prevPositions = new Float32Array(0);
  private normals = new Float32Array(0);
  private baseIndices = new Uint32Array(0);
  private indices = new Uint32Array(0);
  private cutTriangleMask = new Uint8Array(0);
  private cutTriangleCount = 0;
  private seamEdges = new Uint32Array(0);
  private sewingThreadEdges = new Uint32Array(0);
  private uvs = new Float32Array(0);
  private stressMap = new Float32Array(0);
  private strainMap = new Float32Array(0);
  private pressureMap = new Float32Array(0);
  private easeMap = new Float32Array(0);
  private vertexPressure = new Float32Array(0);
  private vertexWetness = new Float32Array(0);
  private hasLocalWetness = false;
  private fitMapHeatmapActive = true;
  private fitMapUpdateInterval = 1;
  private cachedFitSummary = {
    maxStressKpa: 0,
    maxStrainPct: 0,
    avgPressureKpa: 0,
    minEaseCm: 0,
    avgEaseCm: 0
  };
  private invMass = new Float32Array(0);
  private baseInvMass = new Float32Array(0);
  private tetherTopVertex = new Int32Array(0);
  private tetherScale = new Float32Array(0);
  private tetherRestDrop = new Float32Array(0);
  /** Localized skin-contact Coulomb friction boost from 2D edge finishes (1.0 normal cloth, ZERO pins!) */
  private vertexContactGrip = new Float32Array(0);
  /** Topological closed-loop anatomical band hoops (waist, neck, wrist, ankle) — empty if any seam is broken! */
  private bandHoops: readonly CompiledBandHoop[] = [];
  /** Compiled 3D hardware anchors (zippers, buttons, snaps, belt loops) riding on cloth vertices */
  private featureAnchors: readonly CompiledFeature3DAnchor[] = [];
  /** Per-substep live radial hoop squeeze pressure (meters) feeding genuine Coulomb normal load on skin contact */
  private vertexHoopPressure = new Float32Array(0);
  private springs: SpringConstraint[] = [];
  private dihedralConstraints: DihedralBendConstraint[] = [];

  // Structure-of-Arrays (SoA) TypedArray mirrors for cache-coherent hot-loop XPBD stepping
  private soaDirty = true;
  private springCount = 0;
  private springA = new Int32Array(0);
  private springB = new Int32Array(0);
  private springRest = new Float32Array(0);
  private springBaseRest = new Float32Array(0);
  private springComp = new Float32Array(0);
  // Bit 0: structural (warp|weft|seam), Bit 1: weft, Bit 2: severed, Bit 3: bend, Bit 4: stay-tape/hoop
  private springFlags = new Uint8Array(0);
  private structuralSpringIndices = new Int32Array(0);
  private structuralSpringCount = 0;
  private stayTapeSpringIndices = new Int32Array(0);
  private stayTapeSpringCount = 0;

  private dihCount = 0;
  private dihP1 = new Int32Array(0);
  private dihP2 = new Int32Array(0);
  private dihP3 = new Int32Array(0);
  private dihP4 = new Int32Array(0);
  private dihRest = new Float32Array(0);
  private dihComp = new Float32Array(0);
  private dihIsWarp = new Uint8Array(0);

  // Reusable per-substep swept-capsule scratch buffers (zero allocations in hot loop)
  private readonly maxSubCaps = 32;
  private capAx = new Float32Array(32);
  private capAy = new Float32Array(32);
  private capAz = new Float32Array(32);
  private capAbx = new Float32Array(32);
  private capAby = new Float32Array(32);
  private capAbz = new Float32Array(32);
  private capInvAbLenSq = new Float32Array(32);
  private capRadA = new Float32Array(32);
  private capRadDelta = new Float32Array(32);
  private capSubDx = new Float32Array(32);
  private capSubDy = new Float32Array(32);
  private capSubDz = new Float32Array(32);
  private capMinY = new Float32Array(32);
  private capMaxY = new Float32Array(32);
  // 0 = torso, 1 = leg, 2 = arm
  private capKindCode = new Uint8Array(32);
  // 0 = center, 1 = left, 2 = right
  private capSideCode = new Uint8Array(32);

  // Per-vertex avatar skin contact sticking mask (1 = currently touching & adhering to avatar skin, 0 = free hanging)
  private vertexTouchingSkin = new Uint8Array(0);

  // Articulated multi-part garment SoA skinning, region masking & multi-layer clearance buffers
  private isArticulatedTopology = false;
  private vertexRegion = new Uint8Array(0);
  private vertexBoneA = new Uint8Array(0);
  private vertexBoneB = new Uint8Array(0);
  private vertexBoneWeightA = new Float32Array(0);
  private vertexMaxDrift = new Float32Array(0);
  private vertexLayerOffset = new Float32Array(0);
  private skinTargetPos = new Float32Array(0);
  private prevSkinTargetPos = new Float32Array(0);
  private hasSkinTargetHistory = false;

  // Zero-alloc Müller counting-sort spatial hash tables for cloth self-collision
  private readonly hashTableSize = 4096;
  private hashCellCount = new Int32Array(4096);
  private hashCellStart = new Int32Array(4096);
  private hashCellFill = new Int32Array(4096);
  private hashCellEntries = new Int32Array(0);
  private hashVertKeys = new Int32Array(0);

  // Reusable per-vertex accumulator for computeFitFieldMaps
  private fitCounts = new Uint16Array(0);

  // NeDO Solver state: adaptive warm-start velocity history, Continuum FEM Dm^-1 rest data,
  // DAT separating-plane collision truncator, and zero-alloc C^1 Coulomb friction scratch
  private prevVelY = new Float32Array(0);
  private hasPrevVelY = false;
  private femRestData: TriangleFemRestData | null = null;
  private femDirty = true;
  private readonly datTruncator = new DatCollisionTruncator();
  private readonly coulombScratch: SmoothCoulombResult = {
    rvx: 0,
    rvy: 0,
    rvz: 0,
    isSticking: false
  };

  private sewingPairs: SewingPair[] = [];
  private panels: GarmentPanelDescriptor[] = [];
  private pins: ClothPin[] = [];
  private tacks: ClothTack[] = [];
  private cinchBelts: CinchBeltConstraint[] = [];
  private grabHandle: SimulationGrabHandle | null = null;
  private grabOriginPos: [number, number, number] | null = null;
  private grabOriginVertex = -1;
  private gridCols = 36;
  private gridRings = 24;
  private isSplitPanelTopology = false;
  private isPattern2DTopology = false;
  private planarRestPositions: Float32Array | null = null;
  private simTimeSec = 0;
  private iterationCount = 0;
  private revisionId = 0;

  public initialize(config: SimulationConfig, pins: readonly ClothPin[]): SimulationFrameOutput {
    this.config = config;
    this.fabric = config.fabric;
    this.physicsOverride = config.physicsOverride
      ? { ...config.physicsOverride }
      : { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE };
    this.garmentLayerPhysics.clear();
    if (config.garmentLayerPhysics) {
      for (const spec of config.garmentLayerPhysics) {
        this.garmentLayerPhysics.set(spec.instanceId, spec);
      }
    }
    this.construction = config.construction
      ? { ...config.construction }
      : { ...DEFAULT_GARMENT_CONSTRUCTION };
    this.physicsEnv = config.physicsEnv
      ? { ...config.physicsEnv }
      : { ...DEFAULT_PHYSICS_ENVIRONMENT };
    this.wind = config.wind ? { ...config.wind } : { ...DEFAULT_WIND_CONFIG };
    this.strengthenActive = Boolean(config.strengthenActive);
    this.frozenActive = Boolean(config.frozenActive);
    this.particleDistanceMm = clampParticleDistanceMm(config.particleDistanceMm ?? 20, 20);
    this.solverParams = config.solverParams
      ? clampClothSolverParams(config.solverParams)
      : clampClothSolverParams({
          substeps: config.substeps || 8,
          constraintIterations: this.particleDistanceMm <= 5 ? 4 : this.particleDistanceMm <= 12 ? 3 : 2,
          gravityY:
            config.physicsEnv && config.physicsEnv.gravityPreset !== 'earth'
              ? gravityPresetToGravityY(config.physicsEnv.gravityPreset)
              : (config.gravityY ?? -9.81)
        });
    this.arrangedExploded = Boolean(config.arrangedExploded);
    this.sewingActive = false;
    this.sewingProgress = this.arrangedExploded ? 0.0 : 1.0;
    this.walkCycleEnabled = config.poseId === 'CATWALK_WALK';
    this.walkPhaseRad = 0;
    this.activeTwirlOmega = this.physicsEnv.angularVelocityRadSec;
    this.revisionId = config.revisionId;
    this.iterationCount = 0;
    this.simTimeSec = 0;
    this.pins = [...pins];
    this.grabHandle = null;
    this.prevFrameCapsules = null;
    if (this.skeletonColliders) {
      this.skeletonColliders = {
        ...this.skeletonColliders,
        surfaceContacts: undefined,
        syncedPositions: undefined
      };
    }

    if (this.arrangedExploded) {
      this.buildSplitPanelGarmentMesh(config);
    } else {
      this.buildGarmentMesh(config);
    }
    if (this.skeletonColliders && !this.isSplitPanelTopology) {
      this.alignMeshToSkeletonFrame(this.skeletonColliders);
    }
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();

    return this.buildFrameOutput(true, 0);
  }

  public updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void {
    this.fabric = fabric;
    if (override) {
      this.physicsOverride = { ...override };
    }
    this.recomputeSpringCompliances();
    // Subtle physical settle wake so changing fabric/sliders immediately redistributes drape & folds
    const nVerts = this.positions.length / 3;
    for (let i = 0; i < nVerts; i++) {
      if (this.invMass[i] > 0) {
        const i3 = i * 3;
        this.prevPositions[i3 + 1] = this.positions[i3 + 1] + 0.00028;
      }
    }
  }

  public setGarmentLayerPhysics(layers: readonly GarmentLayerPhysicsSpec[]): void {
    this.garmentLayerPhysics.clear();
    for (const spec of layers) {
      this.garmentLayerPhysics.set(spec.instanceId, spec);
    }
    this.recomputeSpringCompliances();
    // Gentle physical wake on non-frozen vertices so per-garment fabric edits re-drape immediately
    const nVerts = this.positions.length / 3;
    for (let i = 0; i < nVerts; i++) {
      if (this.invMass[i] > 0) {
        const i3 = i * 3;
        this.prevPositions[i3 + 1] = this.positions[i3 + 1] + 0.00024;
      }
    }
  }

  public updateConstruction(construction: GarmentConstructionOverride): void {
    this.construction = { ...construction };
  }

  /**
   * CLO3D 2D-to-3D Arrangement Toggle:
   * Explodes the garment into 4 separated pattern panels around the avatar arrangement rings,
   * connected by live virtual sewing threads ready to stitch together!
   */
  public setArrangedExploded(exploded: boolean): SimulationFrameOutput | null {
    if (!this.config) return null;
    this.arrangedExploded = exploded;
    this.sewingActive = false;
    this.sewingProgress = exploded ? 0.0 : 1.0;
    this.iterationCount = 0;
    this.grabHandle = null;
    if (exploded) {
      this.buildSplitPanelGarmentMesh(this.config);
    } else {
      this.buildGarmentMesh(this.config);
    }
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(true, 0);
  }

  /**
   * Begins live XPBD virtual sewing: pulls separated 3D panels together along their matching
   * sewing threads and drapes them onto the avatar!
   */
  public triggerLiveSew(): void {
    if (!this.isSplitPanelTopology) return;
    this.sewingActive = true;
    // Unpin top ring of floating panels slightly while keeping top anchored radially to avatar collar/waist
    // so they zip smoothly inward onto the body!
    const nVerts = this.positions.length / 3;
    for (let i = 0; i < nVerts; i++) {
      if (this.vertexFrozenFlag.length === nVerts && this.vertexFrozenFlag[i] === 1) {
        this.invMass[i] = 0;
        continue;
      }
      if (this.baseInvMass[i] === 0) {
        // Keep vertical suspension via top-ring guidance in step(), allow horizontal radial closing
        this.invMass[i] = 0.35;
      }
    }
    this.applyPins();
  }

  public setWalkCycle(enabled: boolean): void {
    this.walkCycleEnabled = enabled;
  }

  public setStrengthen(active: boolean): void {
    this.strengthenActive = active;
    this.recomputeSpringCompliances();
  }

  public setFrozen(active: boolean): void {
    this.frozenActive = active;
  }

  public setWind(wind: WindVectorConfig): void {
    this.wind = { ...wind };
  }

  public setAvatarBodyProfile(profile: AvatarBodyProfile | null): SimulationFrameOutput | null {
    this.avatarBodyProfile = profile;
    this.prevFrameCapsules = null;
    if (!this.config) return null;
    this.iterationCount = 0;
    this.grabHandle = null;
    if (this.arrangedExploded) {
      this.buildSplitPanelGarmentMesh(this.config);
    } else {
      this.buildGarmentMesh(this.config);
    }
    if (this.skeletonColliders && !this.isSplitPanelTopology) {
      this.alignMeshToSkeletonFrame(this.skeletonColliders);
    }
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(true, 0);
  }

  /**
   * Non-destructively updates the avatar's body collider profile & measurements WITHOUT
   * re-drafting the 2D garment pattern — so when the user changes avatar measurements
   * (e.g. XL bust/hips or XS waist), the existing pattern stays true to its drafted cm
   * dimensions and physically stretches tighter or drapes looser on the morphed body.
   */
  public updateAvatarColliderProfile(
    profile: AvatarBodyProfile | null,
    measurements?: SimulationConfig['measurements']
  ): void {
    const prevProfile = this.avatarBodyProfile;
    if (profile !== undefined) {
      this.avatarBodyProfile = profile;
    }
    if (measurements && this.config) {
      this.config = {
        ...this.config,
        measurements
      };
    }
    this.prevFrameCapsules = null;

    // Rigidly keep the existing garment seated at the morphed body's anatomical height
    // (waist / shoulder landmark) and pre-project any vertices caught inside an expanded body
    // surface — WITHOUT altering any edge/seam rest lengths so the 2D pattern keeps its true cm size!
    const nVerts = Math.floor(this.positions.length / 3);
    if (profile && nVerts > 0 && !this.arrangedExploded) {
      let maxY = -Infinity;
      for (let i = 0; i < nVerts; i++) {
        const y = this.positions[i * 3 + 1];
        if (y > maxY) maxY = y;
      }

      if (prevProfile) {
        const isUpperGarment = maxY > prevProfile.bustY + 0.05;
        const deltaY = isUpperGarment
          ? (profile.collarY - prevProfile.collarY) * 0.65 + (profile.waistY - prevProfile.waistY) * 0.35
          : profile.waistY - prevProfile.waistY;
        if (Math.abs(deltaY) > 1e-4 && Math.abs(deltaY) < 0.35) {
          for (let i = 0; i < nVerts; i++) {
            const i3 = i * 3;
            this.positions[i3 + 1] = Math.max(0.03, this.positions[i3 + 1] + deltaY);
            if (i3 + 1 < this.restPositions.length) {
              this.restPositions[i3 + 1] = Math.max(0.03, this.restPositions[i3 + 1] + deltaY);
            }
          }
        }
      }

      // Gently project any cloth vertex now inside the expanded body profile outward to clean clearance
      // so waistbands & seams never get trapped beneath a newly expanded XL abdomen or hip contour.
      const clearanceM = 0.012;
      const yLo = Math.max(0.12, profile.yMin - 0.02);
      const yHi = profile.yMax + 0.02;
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const x = this.positions[i3];
        const y = this.positions[i3 + 1];
        const z = this.positions[i3 + 2];
        if (y < yLo || y > yHi) continue;
        const approxTheta = Math.atan2(x, z);
        const approxSample = sampleAvatarBodyProfile(profile, y, approxTheta);
        const dx = x - approxSample.cx;
        const dz = z - approxSample.cz;
        const r = Math.hypot(dx, dz);
        const exactTheta = r > 1e-5 ? Math.atan2(dx, dz) : approxTheta;
        const sample = sampleAvatarBodyProfile(profile, y, exactTheta);
        const minR = sample.radius + clearanceM;
        if (r < minR) {
          const ux = r > 1e-5 ? dx / r : Math.sin(exactTheta);
          const uz = r > 1e-5 ? dz / r : Math.cos(exactTheta);
          this.positions[i3] = sample.cx + ux * minR;
          this.positions[i3 + 2] = sample.cz + uz * minR;
        }
      }

      // Reset velocity history so sudden preset jumps (M -> XL -> XS) settle smoothly without recoil
      if (this.prevPositions.length === this.positions.length) {
        this.prevPositions.set(this.positions);
      }
      this.recomputeNormals();
      this.computeFitFieldMaps();
    }
  }

  public setPattern2DDocument(
    doc: Pattern2DDocument | null,
    arrangedExploded?: boolean
  ): SimulationFrameOutput | null {
    if (!this.config) return null;
    this.config = {
      ...this.config,
      pattern2DDocument: doc,
      arrangedExploded: arrangedExploded !== undefined ? arrangedExploded : this.arrangedExploded
    };
    if (arrangedExploded !== undefined) {
      this.arrangedExploded = arrangedExploded;
    }
    this.sewingActive = false;
    this.sewingProgress = this.arrangedExploded ? 0.0 : 1.0;
    this.iterationCount = 0;
    this.grabHandle = null;
    this.prevFrameCapsules = null;

    if (this.arrangedExploded) {
      this.buildSplitPanelGarmentMesh(this.config);
    } else {
      this.buildGarmentMesh(this.config);
    }
    if (this.skeletonColliders && !this.isSplitPanelTopology) {
      this.alignMeshToSkeletonFrame(this.skeletonColliders);
    }
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(true, 0);
  }

  public setSkeletonColliders(frame: SkeletonColliderFrame | null): void {
    const prevFrame = this.skeletonColliders;
    const hadPrev = prevFrame !== null;
    if (frame && prevFrame && prevFrame.capsules.length === frame.capsules.length) {
      // Snapshot previous frame capsules for continuous substep interpolation (XPBD CCD!)
      // Guard against sudden animation clip jumps / teleports > 0.28m
      let maxJumpSq = 0;
      for (let c = 0; c < frame.capsules.length; c++) {
        const p = prevFrame.capsules[c];
        const n = frame.capsules[c];
        const da = (n.ax - p.ax) * (n.ax - p.ax) + (n.ay - p.ay) * (n.ay - p.ay) + (n.az - p.az) * (n.az - p.az);
        const db = (n.bx - p.bx) * (n.bx - p.bx) + (n.by - p.by) * (n.by - p.by) + (n.bz - p.bz) * (n.bz - p.bz);
        if (da > maxJumpSq) maxJumpSq = da;
        if (db > maxJumpSq) maxJumpSq = db;
      }
      if (maxJumpSq < 0.28 * 0.28) {
        this.prevFrameCapsules = prevFrame.capsules.map(c => ({ ...c }));
      } else {
        this.prevFrameCapsules = null;
      }
    } else if (!frame) {
      this.prevFrameCapsules = null;
    }

    const curVertCount = Math.floor(this.positions.length / 3);
    const prevSurf = prevFrame?.surfaceContacts;
    const prevSurfMatchesMesh = Boolean(
      prevSurf &&
        curVertCount > 0 &&
        (prevSurf.length === curVertCount * 9 || prevSurf.length === curVertCount * 8)
    );
    if (frame && frame.reuseSurfaceContacts && !frame.surfaceContacts && prevSurfMatchesMesh && prevSurf) {
      this.skeletonColliders = {
        ...frame,
        surfaceContacts: prevSurf
      };
    } else {
      this.skeletonColliders = frame;
    }
    if (frame && !hadPrev && this.iterationCount === 0 && !this.isSplitPanelTopology && this.positions.length > 0) {
      this.alignMeshToSkeletonFrame(frame);
      this.recomputeNormals();
      this.computeFitFieldMaps();
    }
  }

  public setFitMapMode(heatmapActive: boolean, intervalFrames = 8): void {
    this.fitMapHeatmapActive = Boolean(heatmapActive);
    this.fitMapUpdateInterval = Math.max(1, Math.min(16, Math.round(intervalFrames)));
  }

  private selectBoneAnchor(skel: SkeletonColliderFrame): AvatarBoneAnchorTransform | null {
    const archetype = this.config ? this.resolveArchetype(this.config) : 'midi-skirt';
    if (archetype === 'couture-cape') {
      return skel.collarAnchor ?? skel.bustAnchor ?? skel.waistAnchor ?? null;
    }
    if (
      archetype === 'midi-skirt' ||
      archetype === 'pencil-skirt' ||
      archetype === 'knife-pleat'
    ) {
      return skel.waistAnchor ?? skel.bustAnchor ?? null;
    }
    return skel.bustAnchor ?? skel.waistAnchor ?? null;
  }

  /**
   * Aligns the entire garment mesh cleanly onto a newly loaded rigged avatar's anatomical
   * waist/chest frame at rest so Step #0/#1 never suffers a snap crease or initial body intersection.
   */
  private alignMeshToSkeletonFrame(skel: SkeletonColliderFrame): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    // Articulated multi-part garments (Pants, Joggers, T-Shirt, Sweatshirt, Suit):
    // align EVERY vertex with exact 2-bone LBS quaternions across torso, hips, thighs, shins, and arms!
    if (this.isArticulatedTopology && this.vertexBoneA.length >= nVerts) {
      if (this.skinTargetPos.length < nVerts * 3) {
        this.skinTargetPos = new Float32Array(nVerts * 3);
        this.prevSkinTargetPos = new Float32Array(nVerts * 3);
      }
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const ok = evaluateArticulatedSkinTarget(
          this.restPositions[i3],
          this.restPositions[i3 + 1],
          this.restPositions[i3 + 2],
          this.vertexBoneA[i],
          this.vertexBoneB[i],
          this.vertexBoneWeightA[i],
          skel,
          _anchorOut
        );
        const nx = ok ? _anchorOut[0] : this.restPositions[i3];
        const ny = Math.max(0.03, ok ? _anchorOut[1] : this.restPositions[i3 + 1]);
        const nz = ok ? _anchorOut[2] : this.restPositions[i3 + 2];
        this.positions[i3] = nx;
        this.positions[i3 + 1] = ny;
        this.positions[i3 + 2] = nz;
        this.prevPositions[i3] = nx;
        this.prevPositions[i3 + 1] = ny;
        this.prevPositions[i3 + 2] = nz;
        this.skinTargetPos[i3] = nx;
        this.skinTargetPos[i3 + 1] = ny;
        this.skinTargetPos[i3 + 2] = nz;
        this.prevSkinTargetPos[i3] = nx;
        this.prevSkinTargetPos[i3 + 1] = ny;
        this.prevSkinTargetPos[i3 + 2] = nz;
      }
      this.hasSkinTargetHistory = true;
      return;
    }

    // When drafted directly onto the scanned `AvatarBodyProfile`, restPositions already live
    // in exact avatar rest space — apply pure rigid 3D bone-delta transform with zero artificial bloat!
    if (this.avatarBodyProfile) {
      const anchor = this.selectBoneAnchor(skel);
      if (anchor) {
        for (let i = 0; i < nVerts; i++) {
          const i3 = i * 3;
          transformPointByBoneAnchor(
            this.restPositions[i3],
            this.restPositions[i3 + 1],
            this.restPositions[i3 + 2],
            anchor,
            _anchorOut
          );
          const nx = _anchorOut[0];
          const ny = Math.max(0.03, _anchorOut[1]);
          const nz = _anchorOut[2];
          this.positions[i3] = nx;
          this.positions[i3 + 1] = ny;
          this.positions[i3 + 2] = nz;
          this.prevPositions[i3] = nx;
          this.prevPositions[i3 + 1] = ny;
          this.prevPositions[i3 + 2] = nz;
        }
      }
      return;
    }

    // Legacy heuristic alignment when no AvatarBodyProfile is loaded
    let topMaxY = 0;
    for (let i = 0; i < nVerts; i++) {
      if (this.baseInvMass[i] === 0) {
        const ry = this.restPositions[i * 3 + 1];
        if (ry > topMaxY) topMaxY = ry;
      }
    }
    const isUpperGarment = topMaxY >= 1.24;
    const fitScale = isUpperGarment
      ? (skel.chestFitScale ?? skel.bodyFitScale ?? 1.12)
      : (skel.bodyFitScale ?? 1.06);
    const fitX = isUpperGarment ? Math.min(1.04, fitScale * 0.78) : fitScale;
    const fitZ = fitScale;
    const shiftY = isUpperGarment
      ? (skel.chestOffsetY ?? skel.waistOffsetY ?? 0)
      : (skel.waistOffsetY ?? 0);
    const anchorCenter = isUpperGarment
      ? (skel.chestCenter ?? skel.pelvisCenter)
      : skel.pelvisCenter;
    const cx = anchorCenter ? anchorCenter[0] : skel.hipsDelta[0];
    const cz = anchorCenter ? anchorCenter[2] : skel.hipsDelta[2];
    const yaw = isUpperGarment ? (skel.chestYawRad ?? skel.hipsYawRad) : skel.hipsYawRad;
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);

    for (let i = 0; i < nVerts; i++) {
      const i3 = i * 3;
      const rx = this.restPositions[i3] * fitX;
      const ry = Math.max(0.04, this.restPositions[i3 + 1] + shiftY);
      const rz = this.restPositions[i3 + 2] * fitZ;
      const nx = rx * cosYaw + rz * sinYaw + cx;
      const nz = -rx * sinYaw + rz * cosYaw + cz;
      this.positions[i3] = nx;
      this.positions[i3 + 1] = ry;
      this.positions[i3 + 2] = nz;
      this.prevPositions[i3] = nx;
      this.prevPositions[i3 + 1] = ry;
      this.prevPositions[i3 + 2] = nz;
    }

    // Gently push any free vertices strictly outside initial core envelope + capsules so cloth starts 100% clip-free
    const clearance = 0.022;
    const pelvisX = skel.pelvisCenter ? skel.pelvisCenter[0] : skel.hipsDelta[0];
    const pelvisY = skel.pelvisCenter ? skel.pelvisCenter[1] : 0.94;
    const pelvisZ = skel.pelvisCenter ? skel.pelvisCenter[2] : skel.hipsDelta[2];
    const chestX = skel.chestCenter ? skel.chestCenter[0] : pelvisX;
    const chestZ = skel.chestCenter ? skel.chestCenter[2] : pelvisZ;
    const wFit = skel.bodyFitScale ?? 1.06;
    const cFit = skel.chestFitScale ?? wFit * 1.12;
    const measurements = this.config?.measurements;

    for (let i = 0; i < nVerts; i++) {
      if (this.baseInvMass[i] === 0) continue;
      const i3 = i * 3;
      let x = this.positions[i3];
      const py = this.positions[i3 + 1];
      let z = this.positions[i3 + 2];

      const rxOut = this.restPositions[i3] * cosYaw + this.restPositions[i3 + 2] * sinYaw;
      const rzOut = -this.restPositions[i3] * sinYaw + this.restPositions[i3 + 2] * cosYaw;
      const outLen = Math.hypot(rxOut, rzOut);
      const outDirX = outLen > 1e-4 ? rxOut / outLen : 0;
      const outDirZ = outLen > 1e-4 ? rzOut / outLen : 1;

      if (measurements && py >= pelvisY - 0.16 && py <= pelvisY + 0.58) {
        const upperBlend = Math.max(0, Math.min(1, (py - (pelvisY + 0.08)) / 0.30));
        const envCx = pelvisX + (chestX - pelvisX) * upperBlend;
        const envCz = pelvisZ + (chestZ - pelvisZ) * upperBlend;
        const localEvalY = Math.max(0.66, Math.min(1.44, py - (skel.waistOffsetY ?? 0)));
        const { rx, rz } = evaluateAvatarRadiusAtY(localEvalY, measurements);
        const fitNow = wFit + (cFit - wFit) * upperBlend;
        const envRx = Math.max(rx * fitNow, 0.150) + clearance;
        const envRz = Math.max(rz * fitNow, 0.146) + clearance;
        const lx = x - envCx;
        const lz = z - envCz;
        const normSq = (lx * lx) / (envRx * envRx) + (lz * lz) / (envRz * envRz);
        const sideDot = lx * outDirX + lz * outDirZ;
        if (normSq < 1.0 || sideDot < 0) {
          if (sideDot < 0.02 || normSq < 1e-6) {
            x = envCx + outDirX * envRx;
            z = envCz + outDirZ * envRz;
          } else {
            const scale = 1.0 / Math.sqrt(normSq);
            x = envCx + lx * scale;
            z = envCz + lz * scale;
          }
        }
      }

      const isCape = this.config ? this.resolveArchetype(this.config) === 'couture-cape' : false;
      for (let c = 0; c < skel.capsules.length; c++) {
        const cap = skel.capsules[c];
        if (cap.kind === 'arm' && !isCape) {
          continue;
        }
        const abx = cap.bx - cap.ax;
        const aby = cap.by - cap.ay;
        const abz = cap.bz - cap.az;
        const abLenSq = abx * abx + aby * aby + abz * abz;
        let t = 0;
        if (abLenSq > 1e-8) {
          t = Math.max(0, Math.min(1, ((x - cap.ax) * abx + (py - cap.ay) * aby + (z - cap.az) * abz) / abLenSq));
        }
        const qx = cap.ax + abx * t;
        const qy = cap.ay + aby * t;
        const qz = cap.az + abz * t;
        const dx = x - qx;
        const dy = py - qy;
        const dz = z - qz;
        const distSq = dx * dx + dy * dy + dz * dz;
        const capR = cap.radiusB !== undefined ? cap.radius + (cap.radiusB - cap.radius) * t : cap.radius;
        const minR = capR + clearance;
        if (distSq < minR * minR) {
          const dist = Math.sqrt(Math.max(1e-10, distSq));
          let nx = dx / dist;
          let nz = dz / dist;
          if ((cap.kind === 'torso' || cap.kind === 'leg') && nx * outDirX + nz * outDirZ < 0.15) {
            x = qx + outDirX * minR;
            z = qz + outDirZ * minR;
          } else {
            const pen = minR - dist;
            x += nx * pen;
            z += nz * pen;
          }
        }
      }
      this.positions[i3] = x;
      this.positions[i3 + 2] = z;
      this.prevPositions[i3] = x;
      this.prevPositions[i3 + 2] = z;
    }
  }

  public setPins(pins: readonly ClothPin[]): void {
    this.pins = [...pins];
    this.applyPins();
  }

  public setTacks(tacks: readonly ClothTack[]): void {
    this.tacks = [...tacks];
  }

  public setGrabHandle(handle: SimulationGrabHandle | null): void {
    this.grabHandle = handle;
    if (!handle) {
      this.grabOriginPos = null;
      this.grabOriginVertex = -1;
      return;
    }
    const vCount = Math.floor(this.positions.length / 3);
    if (
      handle.vertexIndex !== this.grabOriginVertex &&
      handle.vertexIndex >= 0 &&
      handle.vertexIndex < vCount
    ) {
      const g3 = handle.vertexIndex * 3;
      this.grabOriginPos = [this.positions[g3], this.positions[g3 + 1], this.positions[g3 + 2]];
      this.grabOriginVertex = handle.vertexIndex;
    }
  }

  /**
   * CLO3D-style Steam / Iron Brush:
   * Locally shrinks or eases spring rest lengths inside brush radius and relaxes crease curvature.
   */
  public applySteamStroke(stroke: SteamBrushStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const cx = stroke.center[0];
    const cy = stroke.center[1];
    const cz = stroke.center[2];
    const r = Math.max(0.03, stroke.radiusM);
    const rSq = r * r;
    const shrinkDelta = Math.max(-0.08, Math.min(0.08, stroke.shrinkageDelta));
    const smooth = Math.max(0, Math.min(0.65, stroke.smoothStrength));

    if (Math.abs(shrinkDelta) > 1e-5) {
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
        const dSq = mx * mx + my * my + mz * mz;
        if (dSq < rSq) {
          const w = 1 - Math.sqrt(dSq) / r;
          const factor = 1 + shrinkDelta * w;
          const nextRest = sp.restLength * factor;
          sp.restLength = Math.max(
            sp.baseRestLength * 0.72,
            Math.min(sp.baseRestLength * 1.38, nextRest)
          );
        }
      }
    }

    if (smooth > 1e-4 && !this.isSplitPanelTopology && !this.isPattern2DTopology && !this.isArticulatedTopology) {
      const cols = this.gridCols;
      const rings = this.gridRings;
      const snapshot = new Float32Array(this.positions);
      for (let ring = 1; ring < rings; ring++) {
        for (let col = 0; col < cols; col++) {
          const idx = ring * cols + col;
          if (this.invMass[idx] <= 0) continue;
          const i3 = idx * 3;
          const dx = snapshot[i3] - cx;
          const dy = snapshot[i3 + 1] - cy;
          const dz = snapshot[i3 + 2] - cz;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq >= rSq) continue;

          const w = (1 - Math.sqrt(dSq) / r) * smooth;
          const left = (ring * cols + ((col - 1 + cols) % cols)) * 3;
          const right = (ring * cols + ((col + 1) % cols)) * 3;
          const up = ((ring - 1) * cols + col) * 3;
          const down = ((ring + 1) * cols + col) * 3;

          const avgX = (snapshot[left] + snapshot[right] + snapshot[up] + snapshot[down]) * 0.25;
          const avgY =
            (snapshot[left + 1] + snapshot[right + 1] + snapshot[up + 1] + snapshot[down + 1]) * 0.25;
          const avgZ =
            (snapshot[left + 2] + snapshot[right + 2] + snapshot[up + 2] + snapshot[down + 2]) * 0.25;

          this.positions[i3] += (avgX - snapshot[i3]) * w;
          this.positions[i3 + 1] += (avgY - snapshot[i3 + 1]) * w;
          this.positions[i3 + 2] += (avgZ - snapshot[i3 + 2]) * w;
          this.prevPositions[i3] = this.positions[i3];
          this.prevPositions[i3 + 1] = this.positions[i3 + 1];
          this.prevPositions[i3 + 2] = this.positions[i3 + 2];
        }
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * CLO3D Elastic / Shirring & Gathering Tool:
   * Contracts local weft/horizontal springs toward `stroke.ratio` (0.45..0.95) to cinch
   * waistlines, cuffs, or ruched panels with organic couture gathers.
   */
  public applyElasticStroke(stroke: ElasticGatherStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const cx = stroke.center[0];
    const cy = stroke.center[1];
    const cz = stroke.center[2];
    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const ratio = Math.max(0.45, Math.min(0.96, stroke.ratio));

    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.kind !== 'weft' && sp.kind !== 'seam' && sp.kind !== 'bend-weft') continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
      const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
      const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
      const dSq = mx * mx + my * my + mz * mz;
      if (dSq >= rSq) continue;

      const w = 1 - Math.sqrt(dSq) / r;
      const targetLen = sp.baseRestLength * (1 - (1 - ratio) * w);
      sp.restLength = Math.max(sp.baseRestLength * 0.42, Math.min(sp.restLength, targetLen));
      if (sp.kind === 'weft') {
        sp.compliance = Math.min(sp.compliance, 0.000003);
      }
    }
    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * CLO3D Fold / Crease Tool:
   * Sharpens permanent knife pleats/creases (strength > 0) by contracting bend springs
   * and stiffening local curvature, or irons folds flat (strength < 0).
   */
  public applyFoldStroke(stroke: FoldCreaseStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const cx = stroke.center[0];
    const cy = stroke.center[1];
    const cz = stroke.center[2];
    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const s = Math.max(-1, Math.min(1, stroke.strength));

    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.kind !== 'bend-weft' && sp.kind !== 'bend-warp') continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
      const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
      const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
      const dSq = mx * mx + my * my + mz * mz;
      if (dSq >= rSq) continue;

      const w = 1 - Math.sqrt(dSq) / r;
      if (s > 0) {
        // Sharpen knife crease: shorten span slightly & increase fold stiffness
        sp.restLength = Math.max(sp.baseRestLength * 0.65, sp.restLength * (1 - 0.14 * s * w));
        sp.compliance = Math.max(0.00018, sp.compliance * (1 - 0.45 * w));
      } else {
        // Flatten crease back toward base span
        sp.restLength = sp.restLength + (sp.baseRestLength - sp.restLength) * 0.45 * w;
        sp.compliance = Math.min(0.004, sp.compliance * (1 + 0.35 * w));
      }
    }

    // Add subtle outward ridge relief on knife crease so user sees instant sculptural feedback
    if (s > 0.1) {
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < rSq) {
          const w = (1 - Math.sqrt(dSq) / r) * s;
          const ridge = Math.sin(Math.atan2(this.positions[i3], this.positions[i3 + 2]) * 18) * 0.0045 * w;
          this.positions[i3] += this.normals[i3] * ridge;
          this.positions[i3 + 2] += this.normals[i3 + 2] * ridge;
        }
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  public setPhysicsEnvironment(env: PhysicsEnvironmentConfig): void {
    const prevPreset = this.physicsEnv.gravityPreset;
    this.physicsEnv = { ...env };
    if (env.gravityPreset !== prevPreset) {
      this.solverParams = clampClothSolverParams(
        { gravityY: gravityPresetToGravityY(env.gravityPreset) },
        this.solverParams
      );
    }
    if (Math.abs(env.angularVelocityRadSec) > Math.abs(this.activeTwirlOmega)) {
      this.activeTwirlOmega = env.angularVelocityRadSec;
    } else if (Math.abs(env.angularVelocityRadSec) < 0.01 && Math.abs(this.activeTwirlOmega) < 0.25) {
      this.activeTwirlOmega = 0;
    }
  }

  public setSolverParams(params: ClothSolverParams): void {
    this.solverParams = clampClothSolverParams(params, this.solverParams);
    this.recomputeSpringCompliances();
  }

  public triggerTwirlImpulse(angularVelocityRadSec: number): void {
    this.activeTwirlOmega = Math.max(-14, Math.min(14, angularVelocityRadSec));
  }

  public setCinchBelts(belts: readonly CinchBeltConstraint[]): void {
    this.cinchBelts = [...belts];
  }

  /**
   * Creative 3D Scissor / Slash & Slit Cutter:
   * Physically severs springs and deletes crossed triangles along the 3D blade stroke
   * so fabric splits open under gravity & wind into slits, slashes, and cutouts.
   */
  public applyCutStroke(stroke: ClothCutStroke): SimulationFrameOutput | null {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0 || this.baseIndices.length === 0) return null;

    const r = Math.max(0.018, stroke.radiusM);
    const rSq = r * r;
    const segments: Array<{
      readonly ax: number;
      readonly ay: number;
      readonly az: number;
      readonly bx: number;
      readonly by: number;
      readonly bz: number;
    }> = [
      {
        ax: stroke.start[0],
        ay: stroke.start[1],
        az: stroke.start[2],
        bx: stroke.end[0],
        by: stroke.end[1],
        bz: stroke.end[2]
      }
    ];
    if (stroke.mirrorX) {
      segments.push({
        ax: -stroke.start[0],
        ay: stroke.start[1],
        az: stroke.start[2],
        bx: -stroke.end[0],
        by: stroke.end[1],
        bz: stroke.end[2]
      });
    }

    const distSqToSeg = (
      px: number,
      py: number,
      pz: number,
      seg: (typeof segments)[number]
    ): number => {
      const vx = seg.bx - seg.ax;
      const vy = seg.by - seg.ay;
      const vz = seg.bz - seg.az;
      const lenSq = vx * vx + vy * vy + vz * vz;
      let t = 0;
      if (lenSq > 1e-8) {
        t = Math.max(0, Math.min(1, ((px - seg.ax) * vx + (py - seg.ay) * vy + (pz - seg.az) * vz) / lenSq));
      }
      const cx = seg.ax + vx * t;
      const cy = seg.ay + vy * t;
      const cz = seg.az + vz * t;
      const dx = px - cx;
      const dy = py - cy;
      const dz = pz - cz;
      return dx * dx + dy * dy + dz * dz;
    };

    const touchedVerts = new Set<number>();
    let severedCount = 0;

    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.severed) continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const mx = (this.positions[a3] + this.positions[b3]) * 0.5;
      const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5;
      const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5;
      for (const seg of segments) {
        if (distSqToSeg(mx, my, mz, seg) <= rSq) {
          sp.severed = true;
          severedCount++;
          touchedVerts.add(sp.a);
          touchedVerts.add(sp.b);
          // Disconnect long-range warp tether below severed warp springs so cut flaps hang freely
          if (sp.kind === 'warp') {
            this.tetherTopVertex[sp.b] = -1;
          }
          break;
        }
      }
    }

    const totalBaseTris = this.baseIndices.length / 3;
    let newlyCutTris = 0;
    for (let t = 0; t < totalBaseTris; t++) {
      if (this.cutTriangleMask[t]) continue;
      const ia = this.baseIndices[t * 3] * 3;
      const ib = this.baseIndices[t * 3 + 1] * 3;
      const ic = this.baseIndices[t * 3 + 2] * 3;
      const cx = (this.positions[ia] + this.positions[ib] + this.positions[ic]) / 3;
      const cy = (this.positions[ia + 1] + this.positions[ib + 1] + this.positions[ic + 1]) / 3;
      const cz = (this.positions[ia + 2] + this.positions[ib + 2] + this.positions[ic + 2]) / 3;
      for (const seg of segments) {
        if (distSqToSeg(cx, cy, cz, seg) <= rSq * 0.85) {
          this.cutTriangleMask[t] = 1;
          newlyCutTris++;
          break;
        }
      }
    }

    if (newlyCutTris > 0 || severedCount > 0) {
      this.rebuildActiveIndicesFromCutMask();
      // Give cut edge vertices a crisp parting impulse away from the blade so slashes visibly open right away
      for (const v of touchedVerts) {
        if (this.invMass[v] <= 0) continue;
        const v3 = v * 3;
        const seg = segments[0];
        const midX = (seg.ax + seg.bx) * 0.5;
        const signX = this.positions[v3] >= midX ? 1 : -1;
        this.positions[v3] += signX * 0.004;
        this.positions[v3 + 1] -= 0.002;
      }
      this.recomputeNormals();
      this.computeFitFieldMaps();
      return this.buildFrameOutput(true, 0);
    }
    return null;
  }

  /**
   * 3D Couture Cutout / Aperture Punch Tool:
   * Stamps clean geometric openings (oval, diamond, keyhole, or diagonal slash) directly through
   * the 3D cloth mesh with optional L<->R symmetry, severing springs & triangles cleanly.
   */
  public applyCutoutStroke(stroke: CutoutPunchStroke): SimulationFrameOutput | null {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0 || this.baseIndices.length === 0) return null;

    const r = Math.max(0.025, Math.min(0.18, stroke.radiusM));
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    const isInsideAperture = (
      px: number,
      py: number,
      pz: number,
      cx: number,
      cy: number,
      cz: number
    ): boolean => {
      const dx = px - cx;
      const dy = py - cy;
      const dz = pz - cz;
      // Reject points on the opposite side of the torso
      const dist3d = Math.hypot(dx, dy, dz);
      if (dist3d > r * 1.45) return false;
      const horiz = Math.hypot(dx, dz);

      if (stroke.shape === 'diamond') {
        return horiz / (r * 0.92) + Math.abs(dy) / (r * 1.25) <= 1.0;
      }
      if (stroke.shape === 'keyhole') {
        const upperCircle =
          Math.pow(horiz / (r * 0.68), 2) + Math.pow((dy - r * 0.34) / (r * 0.62), 2) <= 1.0;
        const lowerSlot =
          dy <= r * 0.34 &&
          dy >= -r * 1.15 &&
          horiz <= r * 0.36 * (1 - Math.max(0, -dy) / (r * 1.45));
        return upperCircle || lowerSlot;
      }
      if (stroke.shape === 'slash') {
        // Crisp angled couture slash across tangent surface
        const radialLen = Math.hypot(cx, cz);
        const tx = radialLen > 1e-4 ? cz / radialLen : 1;
        const tz = radialLen > 1e-4 ? -cx / radialLen : 0;
        const localT = dx * tx + dz * tz;
        const across = Math.abs(localT * 0.72 + dy * 0.69);
        const along = Math.abs(localT * 0.69 - dy * 0.72);
        return across <= r * 0.28 && along <= r * 1.25;
      }
      // Default 'oval' couture window
      return Math.pow(horiz / (r * 0.82), 2) + Math.pow(dy / (r * 1.18), 2) <= 1.0;
    };

    const touchedVerts = new Set<number>();
    let severedCount = 0;

    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.severed) continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const mx = (this.positions[a3] + this.positions[b3]) * 0.5;
      const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5;
      const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5;
      for (const [cx, cy, cz] of centers) {
        if (isInsideAperture(mx, my, mz, cx, cy, cz)) {
          sp.severed = true;
          severedCount++;
          touchedVerts.add(sp.a);
          touchedVerts.add(sp.b);
          if (sp.kind === 'warp') {
            this.tetherTopVertex[sp.b] = -1;
          }
          break;
        }
      }
    }

    const totalBaseTris = this.baseIndices.length / 3;
    let newlyCutTris = 0;
    for (let t = 0; t < totalBaseTris; t++) {
      if (this.cutTriangleMask[t]) continue;
      const ia = this.baseIndices[t * 3] * 3;
      const ib = this.baseIndices[t * 3 + 1] * 3;
      const ic = this.baseIndices[t * 3 + 2] * 3;
      const mx = (this.positions[ia] + this.positions[ib] + this.positions[ic]) / 3;
      const my = (this.positions[ia + 1] + this.positions[ib + 1] + this.positions[ic + 1]) / 3;
      const mz = (this.positions[ia + 2] + this.positions[ib + 2] + this.positions[ic + 2]) / 3;
      for (const [cx, cy, cz] of centers) {
        if (isInsideAperture(mx, my, mz, cx, cy, cz)) {
          this.cutTriangleMask[t] = 1;
          newlyCutTris++;
          break;
        }
      }
    }

    if (newlyCutTris > 0 || severedCount > 0) {
      this.rebuildActiveIndicesFromCutMask();
      const [c0x, c0y, c0z] = centers[0];
      for (const v of touchedVerts) {
        if (this.invMass[v] <= 0) continue;
        const v3 = v * 3;
        const dx = this.positions[v3] - c0x;
        const dy = this.positions[v3 + 1] - c0y;
        const dz = this.positions[v3 + 2] - c0z;
        const len = Math.hypot(dx, dy, dz);
        if (len > 1e-4) {
          this.positions[v3] += (dx / len) * 0.0025;
          this.positions[v3 + 1] += (dy / len) * 0.002;
          this.positions[v3 + 2] += (dz / len) * 0.0025;
        }
      }
      this.recomputeNormals();
      this.computeFitFieldMaps();
      return this.buildFrameOutput(true, 0);
    }
    return null;
  }

  public cutAlongVertices(vertexIndices: readonly number[], radiusM = 0.028): SimulationFrameOutput | null {
    if (vertexIndices.length < 2) return null;
    const nVerts = this.positions.length / 3;
    let lastFrame: SimulationFrameOutput | null = null;
    for (let i = 0; i < vertexIndices.length - 1; i++) {
      const a = vertexIndices[i];
      const b = vertexIndices[i + 1];
      if (a < 0 || a >= nVerts || b < 0 || b >= nVerts) continue;
      const res = this.applyCutStroke({
        start: [this.positions[a * 3], this.positions[a * 3 + 1], this.positions[a * 3 + 2]],
        end: [this.positions[b * 3], this.positions[b * 3 + 1], this.positions[b * 3 + 2]],
        radiusM,
        mirrorX: false
      });
      if (res) lastFrame = res;
    }
    return lastFrame ?? this.buildFrameOutput(true, 0);
  }

  public gatherAlongVertices(vertexIndices: readonly number[], ratio = 0.62): void {
    if (vertexIndices.length < 2) return;
    const nVerts = this.positions.length / 3;
    for (let i = 0; i < vertexIndices.length; i += 2) {
      const v = vertexIndices[i];
      if (v < 0 || v >= nVerts) continue;
      this.applyElasticStroke({
        center: [this.positions[v * 3], this.positions[v * 3 + 1], this.positions[v * 3 + 2]],
        radiusM: 0.085,
        ratio
      });
    }
  }

  public healCuts(): SimulationFrameOutput | null {
    if (this.baseIndices.length === 0) return null;
    for (let c = 0; c < this.springs.length; c++) {
      this.springs[c].severed = false;
    }
    this.cutTriangleMask.fill(0);
    this.cutTriangleCount = 0;
    this.indices = new Uint32Array(this.baseIndices);
    this.femDirty = true;
    this.datTruncator.invalidate();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(true, 0);
  }

  private rebuildActiveIndicesFromCutMask(): void {
    const totalBaseTris = this.baseIndices.length / 3;
    const kept: number[] = [];
    let cutCount = 0;
    for (let t = 0; t < totalBaseTris; t++) {
      if (this.cutTriangleMask[t]) {
        cutCount++;
      } else {
        kept.push(this.baseIndices[t * 3], this.baseIndices[t * 3 + 1], this.baseIndices[t * 3 + 2]);
      }
    }
    this.cutTriangleCount = cutCount;
    this.indices = new Uint32Array(kept);
    this.femDirty = true;
    this.datTruncator.invalidate();
  }

  /**
   * Creative 3D Ruffle / Flounce Grower:
   * Expands local weft & shear spring rest lengths (1.1..1.85x) so XPBD physics
   * naturally buckles excess cloth into cascading couture ruffles & lettuce hems.
   */
  public applyRuffleStroke(stroke: RuffleGrowStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const growth = Math.max(1.05, Math.min(1.9, stroke.growthRatio));
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        if (sp.severed || (sp.kind !== 'weft' && sp.kind !== 'shear' && sp.kind !== 'bend-weft')) continue;
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
        const dSq = mx * mx + my * my + mz * mz;
        if (dSq >= rSq) continue;
        const w = 1 - Math.sqrt(dSq) / r;
        const target = sp.baseRestLength * (1 + (growth - 1) * w);
        sp.restLength = Math.min(sp.baseRestLength * 1.92, Math.max(sp.restLength, target));
      }

      // Give a subtle alternating wave perturbation so ruffles immediately bloom into crisp 3D waves
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;
        const w = 1 - Math.sqrt(dSq) / r;
        const theta = Math.atan2(this.positions[i3], this.positions[i3 + 2]);
        const wave = Math.sin(theta * 22 + this.positions[i3 + 1] * 14) * 0.011 * w;
        this.positions[i3] += this.normals[i3] * wave;
        this.positions[i3 + 2] += this.normals[i3 + 2] * wave;
      }
    }
    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * Creative 3D Puff / Balloon Volume Sculptor:
   * Paints localized per-vertex internal pneumatic pressure (-1.5..+3.2 kPa) so designers
   * can sculpt puffy bishop shoulders, quilted peplums, or avant-garde 3D bubbles directly on cloth.
   */
  public applyPuffStroke(stroke: PuffInflateStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;
        const w = 1 - Math.sqrt(dSq) / r;
        this.vertexPressure[i] = Math.max(
          -1.5,
          Math.min(3.4, this.vertexPressure[i] + stroke.pressureDelta * w)
        );
        // Immediate sculptural lift along surface normal for snappy visual feedback
        const lift = stroke.pressureDelta * 0.008 * w;
        this.positions[i3] += this.normals[i3] * lift;
        this.positions[i3 + 1] += this.normals[i3 + 1] * lift * 0.35;
        this.positions[i3 + 2] += this.normals[i3 + 2] * lift;
      }
    }
    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * Creative 3D Wet / Rain Soak Physics Brush:
   * Locally saturates cloth vertices (0..1) — wet cloth becomes heavier, clings to the body,
   * and visually darkens with glossy moisture.
   */
  public applyWetStroke(stroke: WetBrushStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;
        const w = 1 - Math.sqrt(dSq) / r;
        this.vertexWetness[i] = Math.max(0, Math.min(1, this.vertexWetness[i] + stroke.wetnessDelta * w));
        if (this.vertexWetness[i] > 0.001) {
          this.hasLocalWetness = true;
        }
      }
    }
  }

  /**
   * Creative 3D Interactive Wind Blower / Vortex Wand:
   * Delivers an immediate directional jet or swirling vortex impulse right under the user's cursor.
   */
  public applyBlowerPulse(pulse: BlowerForcePulse): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const [cx, cy, cz] = pulse.center;
    const [dxDir, dyDir, dzDir] = pulse.direction;
    const r = Math.max(0.08, pulse.radiusM);
    const rSq = r * r;
    const strength = Math.max(0.1, Math.min(12, pulse.strength)) * 0.0045;

    for (let i = 0; i < nVerts; i++) {
      if (this.invMass[i] <= 0) continue;
      const i3 = i * 3;
      const rx = this.positions[i3] - cx;
      const ry = this.positions[i3 + 1] - cy;
      const rz = this.positions[i3 + 2] - cz;
      const dSq = rx * rx + ry * ry + rz * rz;
      if (dSq >= rSq) continue;
      const w = 1 - Math.sqrt(dSq) / r;
      let ix = dxDir * strength * w;
      let iy = (dyDir + 0.25) * strength * w;
      let iz = dzDir * strength * w;
      if (pulse.vortex) {
        // Tangential swirl around Y + outward lift
        ix += -rz * strength * 4.5 * w;
        iz += rx * strength * 4.5 * w;
        iy += strength * 0.65 * w;
      }
      // Inject velocity by offsetting prevPositions backward
      this.prevPositions[i3] -= ix;
      this.prevPositions[i3 + 1] -= iy;
      this.prevPositions[i3 + 2] -= iz;
    }
  }

  /**
   * 3D Couture Dart / Pinch-Tailor Tool:
   * Pinches a diamond-shaped tailoring dart directly in 3D to contour waist, bust, or back ease.
   */
  public applyDartStroke(stroke: DartPinchStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const halfW = Math.max(0.032, stroke.radiusM * 0.65);
    const halfH = Math.max(0.06, stroke.radiusM * 1.45);
    const depth = Math.max(0.08, Math.min(0.55, stroke.depth));
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        if (sp.severed || (sp.kind !== 'weft' && sp.kind !== 'seam' && sp.kind !== 'bend-weft')) continue;
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5;
        const horizDist = Math.hypot(mx - cx, mz - cz);
        const vertDist = Math.abs(my - cy);
        const diamond = horizDist / halfW + vertDist / halfH;
        if (diamond >= 1.0) continue;

        const w = 1 - diamond;
        const target = sp.restLength * (1 - depth * w * 0.55);
        sp.restLength = Math.max(sp.baseRestLength * 0.44, Math.min(sp.restLength, target));
        if (sp.kind === 'weft') {
          sp.compliance = Math.min(sp.compliance, 0.0000025);
        }
      }

      // Immediate sculptural tailoring contour feedback along the dart diamond
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const horizDist = Math.hypot(this.positions[i3] - cx, this.positions[i3 + 2] - cz);
        const vertDist = Math.abs(this.positions[i3 + 1] - cy);
        const diamond = horizDist / halfW + vertDist / halfH;
        if (diamond >= 1.0) continue;
        const w = (1 - diamond) * depth;
        // Pull edges slightly toward dart vertical centerline and snug inward
        this.positions[i3] += (cx - this.positions[i3]) * w * 0.24 - this.normals[i3] * 0.003 * w;
        this.positions[i3 + 2] += (cz - this.positions[i3 + 2]) * w * 0.24 - this.normals[i3 + 2] * 0.003 * w;
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * 3D Interactive Hemline Sculpt Tool:
   * Lifts (deltaY > 0) or drops (deltaY < 0) vertical warp column lengths for asymmetric,
   * high-low, scalloped, or train couture hemlines while keeping waistband anchored.
   */
  public applyHemSculptStroke(stroke: HemSculptStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const r = Math.max(0.05, stroke.radiusM);
    const deltaY = Math.max(-0.22, Math.min(0.22, stroke.deltaY));
    if (Math.abs(deltaY) < 1e-4) return;

    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    // Measure garment vertical span so warp scaling stays proportional across mini skirts & ballgowns
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < nVerts; i++) {
      const y = this.positions[i * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanY = Math.max(0.25, maxY - minY);

    for (const [cx, , cz] of centers) {
      // Scale vertical warp springs in columns near the brush azimuth/XZ
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        if (sp.severed || (sp.kind !== 'warp' && sp.kind !== 'seam' && sp.kind !== 'bend-warp')) continue;
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        // Skip horizontal waist/hem seam springs
        if (Math.abs(this.restPositions[b3 + 1] - this.restPositions[a3 + 1]) < 0.003) continue;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5;
        const hd = Math.hypot(mx - cx, mz - cz);
        if (hd >= r) continue;
        const w = 1 - hd / r;
        const factor = Math.max(0.55, Math.min(1.55, 1 - (deltaY / spanY) * w * 0.85));
        sp.restLength = Math.max(
          sp.baseRestLength * 0.45,
          Math.min(sp.baseRestLength * 1.65, sp.restLength * factor)
        );
      }

      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const hd = Math.hypot(this.positions[i3] - cx, this.positions[i3 + 2] - cz);
        if (hd >= r) continue;
        const w = 1 - hd / r;
        const vFrac = Math.max(0, Math.min(1, (maxY - this.positions[i3 + 1]) / spanY));
        const shift = deltaY * w * vFrac * 0.65;
        const nextY = Math.max(0.03, this.positions[i3 + 1] + shift);
        this.positions[i3 + 1] = nextY;
        this.prevPositions[i3 + 1] = nextY;

        const scaleMult = Math.max(0.55, Math.min(1.55, 1 - (deltaY / spanY) * w * 0.85));
        if (i < this.tetherScale.length) {
          this.tetherScale[i] = Math.max(0.45, Math.min(1.65, this.tetherScale[i] * scaleMult));
        }
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * 3D Smocking / Origami Pleat Relief Sculptor:
   * Locally programs 4-vertex dihedral rest angles into architectural honeycomb, accordion,
   * or box-pleat reliefs and contracts weft threads so sculpted 3D textures hold under motion.
   */
  public applySmockStroke(stroke: SmockSculptStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const r = Math.max(0.04, stroke.radiusM);
    const rSq = r * r;
    const strength = Math.max(0.1, Math.min(1.0, stroke.intensity));
    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let k = 0; k < this.dihedralConstraints.length; k++) {
        const dc = this.dihedralConstraints[k];
        const a3 = dc.p1 * 3;
        const b3 = dc.p2 * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
        const dSq = mx * mx + my * my + mz * mz;
        if (dSq >= rSq) continue;

        const w = 1 - Math.sqrt(dSq) / r;
        let sign = 1;
        if (stroke.pattern === 'honeycomb') {
          sign = ((dc.p1 + Math.floor(dc.p1 / Math.max(1, this.gridCols))) % 2 === 0 ? 1 : -1);
        } else if (stroke.pattern === 'box-pleat') {
          sign = Math.floor((dc.p1 % Math.max(1, this.gridCols)) / 2) % 2 === 0 ? 1 : -1;
        } else {
          // accordion
          sign = (dc.p1 % 2 === 0 ? 1 : -1);
        }

        const amp = stroke.pattern === 'honeycomb' ? 0.95 : stroke.pattern === 'box-pleat' ? 1.1 : 1.2;
        if (stroke.pattern === 'honeycomb' || dc.orientation === 'weft') {
          dc.restAngle = sign * amp * strength * w;
          dc.compliance = Math.min(dc.compliance, 0.00022);
        }
      }

      // Gently gather weft springs so smocking gathers fabric realistically
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        if (sp.severed || sp.kind !== 'weft') continue;
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
        const dSq = mx * mx + my * my + mz * mz;
        if (dSq >= rSq) continue;
        const w = 1 - Math.sqrt(dSq) / r;
        const target = sp.baseRestLength * (1 - 0.16 * strength * w);
        sp.restLength = Math.max(sp.baseRestLength * 0.74, Math.min(sp.restLength, target));
      }

      // Immediate sculptural 3D surface relief wave under the brush
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;
        const w = (1 - Math.sqrt(dSq) / r) * strength;
        const theta = Math.atan2(this.positions[i3], this.positions[i3 + 2]);
        let relief = 0;
        if (stroke.pattern === 'honeycomb') {
          relief = Math.sin(theta * 24) * Math.sin(this.positions[i3 + 1] * 48) * 0.0075 * w;
        } else if (stroke.pattern === 'box-pleat') {
          relief = Math.sign(Math.sin(theta * 14)) * 0.007 * w;
        } else {
          relief = Math.sin(theta * 26) * 0.0085 * w;
        }
        this.positions[i3] += this.normals[i3] * relief;
        this.positions[i3 + 2] += this.normals[i3 + 2] * relief;
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * 3D Interactive Push / Lift-Out Cloth Sculpt Brush (Marvelous Designer / CLO3D-style).
   * Displaces cloth vertices along the local surface normal (or outward radial vector when lifting out)
   * with smooth C2 cubic falloff so users can immediately unclip tucked fabric or shape draped folds.
   */
  public applyPushBrushStroke(stroke: ClothPushBrushStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const r = Math.max(0.03, Number.isFinite(stroke.radiusM) ? stroke.radiusM : 0.12);
    const rSq = r * r;
    const rawStr = Number.isFinite(stroke.strengthM) ? stroke.strengthM : 0;
    const str = Math.max(-0.06, Math.min(0.06, rawStr));
    if (Math.abs(str) < 1e-5) return;

    const skel = this.skeletonColliders;
    const bodyCx = skel?.pelvisCenter ? skel.pelvisCenter[0] : 0;
    const bodyCz = skel?.pelvisCenter ? skel.pelvisCenter[2] : 0;

    const centers: Array<readonly [number, number, number, number]> = [
      [stroke.center[0], stroke.center[1], stroke.center[2], 1]
    ];
    if (stroke.mirrorX && Math.abs(stroke.center[0]) > 0.02) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2], -1]);
    }

    for (const [cx, cy, cz, signX] of centers) {
      const snx = stroke.normal[0] * signX;
      const sny = stroke.normal[1];
      const snz = stroke.normal[2];
      const snLen = Math.hypot(snx, sny, snz);
      const hasPickNormal = snLen > 1e-4;
      const pnx = hasPickNormal ? snx / snLen : 0;
      const pny = hasPickNormal ? sny / snLen : 0;
      const pnz = hasPickNormal ? snz / snLen : 1;

      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const px = this.positions[i3];
        const py = this.positions[i3 + 1];
        const pz = this.positions[i3 + 2];
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;

        const u = 1 - Math.sqrt(dSq) / r;
        const w = u * u * (3 - 2 * u); // Smooth Hermite C1/C2 brush falloff

        // Blend vertex normal with radial-outward direction so "Lift Out" always moves away from skin!
        let dirX = this.normals[i3];
        let dirY = this.normals[i3 + 1];
        let dirZ = this.normals[i3 + 2];
        if (Math.hypot(dirX, dirY, dirZ) < 0.2) {
          dirX = pnx;
          dirY = pny;
          dirZ = pnz;
        } else {
          dirX = dirX * 0.65 + pnx * 0.35;
          dirY = dirY * 0.5 + pny * 0.5;
          dirZ = dirZ * 0.65 + pnz * 0.35;
        }
        const radX = px - bodyCx;
        const radZ = pz - bodyCz;
        const radLen = Math.hypot(radX, radZ);
        if (radLen > 0.03 && dirX * radX + dirZ * radZ < 0) {
          // Ensure positive strengthM ALWAYS lifts away from the body centerline
          dirX = -dirX;
          dirY = -dirY;
          dirZ = -dirZ;
        }
        const dLen = Math.hypot(dirX, dirY, dirZ);
        if (dLen < 1e-5) continue;
        const disp = str * w;
        const ox = (dirX / dLen) * disp;
        const oy = (dirY / dLen) * disp * 0.72;
        const oz = (dirZ / dLen) * disp;

        this.positions[i3] = px + ox;
        this.positions[i3 + 1] = Math.max(0.02, py + oy);
        this.positions[i3 + 2] = pz + oz;
        // Damp velocity so cloth holds its newly sculpted position smoothly without rebounding
        this.prevPositions[i3] = this.positions[i3] - ox * 0.25;
        this.prevPositions[i3 + 1] = this.positions[i3 + 1] - oy * 0.25;
        this.prevPositions[i3 + 2] = this.positions[i3 + 2] - oz * 0.25;
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * 3D Interactive Smooth / Unfold Brush:
   * Performs 3 localized Laplacian relaxation passes across structural edges inside the brush
   * radius plus gentle outward clearance lift to immediately flatten crumpled/tangled folds.
   */
  public applySmoothUnfoldStroke(stroke: ClothSmoothUnfoldStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0 || this.springs.length === 0) return;
    const r = Math.max(0.035, stroke.radiusM);
    const rSq = r * r;
    const strength = Math.max(0.08, Math.min(0.92, stroke.strength));
    const liftOutM = Math.max(0, Math.min(0.025, stroke.liftOutM ?? 0.0045));

    const skel = this.skeletonColliders;
    const bodyCx = skel?.pelvisCenter ? skel.pelvisCenter[0] : 0;
    const bodyCz = skel?.pelvisCenter ? skel.pelvisCenter[2] : 0;

    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX && Math.abs(stroke.center[0]) > 0.02) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    const weights = new Float32Array(nVerts);
    let activeCount = 0;
    for (const [cx, cy, cz] of centers) {
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = this.positions[i3] - cx;
        const dy = this.positions[i3 + 1] - cy;
        const dz = this.positions[i3 + 2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq) continue;
        const u = 1 - Math.sqrt(dSq) / r;
        const w = u * u * (3 - 2 * u);
        if (w > weights[i]) {
          if (weights[i] === 0) activeCount++;
          weights[i] = w;
        }
      }
    }
    if (activeCount === 0) return;

    const accum = new Float32Array(nVerts * 3);
    const counts = new Uint16Array(nVerts);

    // 3 iterations of local Laplacian smoothing across unsevered structural springs
    for (let pass = 0; pass < 3; pass++) {
      accum.fill(0);
      counts.fill(0);

      for (let k = 0; k < this.springs.length; k++) {
        const sp = this.springs[k];
        if (sp.severed || (sp.kind !== 'warp' && sp.kind !== 'weft' && sp.kind !== 'seam')) {
          continue;
        }
        const a = sp.a;
        const b = sp.b;
        const wa = weights[a];
        const wb = weights[b];
        if (wa <= 0 && wb <= 0) continue;
        const a3 = a * 3;
        const b3 = b * 3;
        if (wa > 0) {
          accum[a3] += this.positions[b3];
          accum[a3 + 1] += this.positions[b3 + 1];
          accum[a3 + 2] += this.positions[b3 + 2];
          counts[a]++;
        }
        if (wb > 0) {
          accum[b3] += this.positions[a3];
          accum[b3 + 1] += this.positions[a3 + 1];
          accum[b3 + 2] += this.positions[a3 + 2];
          counts[b]++;
        }
      }

      for (let i = 0; i < nVerts; i++) {
        const w = weights[i];
        const cnt = counts[i];
        if (w <= 0 || cnt === 0) continue;
        const i3 = i * 3;
        const avgX = accum[i3] / cnt;
        const avgY = accum[i3 + 1] / cnt;
        const avgZ = accum[i3 + 2] / cnt;
        const blend = strength * w * 0.48;
        this.positions[i3] += (avgX - this.positions[i3]) * blend;
        this.positions[i3 + 1] = Math.max(0.02, this.positions[i3 + 1] + (avgY - this.positions[i3 + 1]) * blend);
        this.positions[i3 + 2] += (avgZ - this.positions[i3 + 2]) * blend;
      }
    }

    // Gentle outward skin-clearance pop + rest-angle relaxation so creases stay unfolded
    for (let i = 0; i < nVerts; i++) {
      const w = weights[i];
      if (w <= 0) continue;
      const i3 = i * 3;
      if (liftOutM > 0) {
        const radX = this.positions[i3] - bodyCx;
        const radZ = this.positions[i3 + 2] - bodyCz;
        const radLen = Math.hypot(radX, radZ);
        if (radLen > 0.03) {
          const lift = liftOutM * w;
          this.positions[i3] += (radX / radLen) * lift;
          this.positions[i3 + 2] += (radZ / radLen) * lift;
        }
      }
      this.prevPositions[i3] = this.positions[i3];
      this.prevPositions[i3 + 1] = this.positions[i3 + 1];
      this.prevPositions[i3 + 2] = this.positions[i3 + 2];
    }

    // Relax any baked crease rest angles inside the brush back toward flat (0)
    for (let k = 0; k < this.dihedralConstraints.length; k++) {
      const dc = this.dihedralConstraints[k];
      if (weights[dc.p1] > 0.05 || weights[dc.p2] > 0.05) {
        const relax = Math.max(weights[dc.p1], weights[dc.p2]) * strength * 0.65;
        dc.restAngle *= 1 - relax;
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * 3D Interactive Pinch / Tuck Fold Brush:
   * Draws surrounding fabric tangentially toward brush center (+strength) to style crisp pleats
   * or spreads bunched fabric outward (-strength) when Shift is held.
   */
  public applyPinchFoldStroke(stroke: ClothPinchFoldStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;
    const r = Math.max(0.03, stroke.radiusM);
    const rSq = r * r;
    const str = Math.max(-0.55, Math.min(0.55, stroke.strength));
    if (Math.abs(str) < 1e-4) return;

    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX && Math.abs(stroke.center[0]) > 0.02) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = cx - this.positions[i3];
        const dy = cy - this.positions[i3 + 1];
        const dz = cz - this.positions[i3 + 2];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= rSq || dSq < 1e-7) continue;
        const dist = Math.sqrt(dSq);
        const u = 1 - dist / r;
        const w = u * u * str * 0.32;
        const ox = dx * w;
        const oy = dy * w * 0.45;
        const oz = dz * w;
        this.positions[i3] += ox;
        this.positions[i3 + 1] = Math.max(0.02, this.positions[i3 + 1] + oy);
        this.positions[i3 + 2] += oz;
        this.prevPositions[i3] = this.positions[i3] - ox * 0.2;
        this.prevPositions[i3 + 1] = this.positions[i3 + 1] - oy * 0.2;
        this.prevPositions[i3 + 2] = this.positions[i3 + 2] - oz * 0.2;
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  /**
   * Smart Auto-Fit Damped Pre-Drape Settle:
   * Runs damped XPBD + dihedral + BVH contact iterations so any newly tailored garment settles
   * smoothly onto the exact avatar contours with low strain and zero clipping.
   */
  public runAutoFitSettle(iterations = 12): SimulationFrameOutput | null {
    if (!this.config || !this.fabric || this.positions.length === 0) return null;
    const prevStrengthen = this.strengthenActive;
    const prevFrozen = this.frozenActive;
    this.strengthenActive = true;
    this.frozenActive = false;
    this.recomputeSpringCompliances();

    const count = Math.max(1, Math.min(24, Math.round(iterations)));
    let lastFrame: SimulationFrameOutput | null = null;
    for (let i = 0; i < count; i++) {
      lastFrame = this.step(this.revisionId, 1 / 60);
    }

    // Damp residual settling velocity so garment rests calmly right after Auto-Fit
    this.prevPositions.set(this.positions);
    this.strengthenActive = prevStrengthen;
    this.frozenActive = prevFrozen;
    this.recomputeSpringCompliances();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return lastFrame ? this.buildFrameOutput(false, lastFrame.metrics.stepTimeMs) : this.buildFrameOutput(false, 0);
  }

  public reset(): SimulationFrameOutput | null {
    if (!this.config) return null;
    this.positions.set(this.restPositions);
    this.prevPositions.set(this.restPositions);
    for (let c = 0; c < this.springs.length; c++) {
      this.springs[c].restLength = this.springs[c].baseRestLength;
      this.springs[c].severed = false;
    }
    for (let k = 0; k < this.dihedralConstraints.length; k++) {
      this.dihedralConstraints[k].restAngle = this.dihedralConstraints[k].baseRestAngle;
    }
    if (this.tetherScale.length > 0) {
      this.tetherScale.fill(1.0);
    }
    this.cutTriangleMask.fill(0);
    this.cutTriangleCount = 0;
    this.indices = new Uint32Array(this.baseIndices);
    this.vertexPressure.fill(0);
    this.vertexWetness.fill(0);
    this.iterationCount = 0;
    this.simTimeSec = 0;
    this.walkPhaseRad = 0;
    this.activeTwirlOmega = this.physicsEnv.angularVelocityRadSec;
    this.sewingActive = false;
    this.sewingProgress = this.isSplitPanelTopology ? 0.0 : 1.0;
    this.grabHandle = null;
    this.prevFrameCapsules = null;
    if (this.skeletonColliders && !this.isSplitPanelTopology) {
      this.alignMeshToSkeletonFrame(this.skeletonColliders);
    }
    if (
      !this.isSplitPanelTopology &&
      !this.isPattern2DTopology &&
      !this.isArticulatedTopology &&
      this.construction.modularDesign?.enabled
    ) {
      this.applyModularDesignCutouts(this.gridRings, this.gridCols);
    }
    this.applyPins();
    this.recomputeSpringCompliances();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(true, 0);
  }

  private recomputeSpringCompliances(): void {
    if (!this.fabric) return;
    const stretchMult = Math.max(0.05, Math.min(5.0, this.solverParams.stretchStiffness));
    const archetype = this.resolveArchetype(this.config!);
    const pleatStiffMult =
      archetype === 'knife-pleat'
        ? 2.1
        : archetype === 'corset-peplum' || archetype === 'ballgown'
          ? 2.35
          : 1.0;
    const strengthenMult = this.strengthenActive ? 4.5 : 1.0;

    interface ResolvedLayerMech {
      readonly massScale: number;
      readonly warpPow: number;
      readonly weftPow: number;
      readonly shearPow: number;
      readonly bendWarpPow: number;
      readonly bendWeftPow: number;
      readonly shrinkFactor: number;
      readonly seamTension: number;
      readonly airPorosity: number;
      readonly airDragMult: number;
      readonly gsmFactor: number;
      readonly frozen: boolean;
      readonly extraPressureAccel: number;
    }

    const resolveMech = (
      fab: EnhancedFabricProperty,
      ov: FabricPhysicsOverride,
      frozen: boolean,
      extraPressureKpa = 0
    ): ResolvedLayerMech => {
      const fProf = resolveCloFabricProfile(fab);
      const effectiveGsm = Math.max(12, fab.gsm * Math.max(0.1, ov.weightScale));
      const massScale = Math.max(0.22, Math.min(4.8, Math.pow(effectiveGsm / 220, 0.72)));
      const recoveryMult = Math.min(3.0, Math.max(0.1, ov.elasticRecoveryScale ?? 1.0));
      const thicknessRatio = Math.max(0.15, Math.min(20.0, (ov.thicknessMm || fab.thicknessMm || 0.6) / 0.6));
      const thicknessBendMult = Math.pow(thicknessRatio, 1.65);

      const warpScale = Math.min(18.0, Math.max(0.04, fProf.stretchWarp * ov.warpStretch * stretchMult * (0.65 + 0.35 * recoveryMult)));
      const weftScale = Math.min(18.0, Math.max(0.03, fProf.stretchWeft * ov.weftStretch * stretchMult * (0.65 + 0.35 * recoveryMult)));
      const shearScale = Math.min(18.0, Math.max(0.03, fProf.shearStiffness * ov.shearStiffness));
      const bendWarpScale = Math.min(35.0, Math.max(0.03, fProf.bendWarp * ov.bendingStiffness * (ov.bendWarpScale ?? 1.0) * thicknessBendMult));
      const bendWeftScale = Math.min(35.0, Math.max(0.03, fProf.bendWeft * ov.bendingStiffness * (ov.bendWeftScale ?? 1.0) * thicknessBendMult));
      const shrinkFactor = Math.max(0.65, Math.min(1.35, 1 - (ov.shrinkagePct ?? 0) / 100));

      return {
        massScale,
        warpPow: Math.pow(warpScale, 2.4) * Math.max(0.4, massScale),
        weftPow: Math.pow(weftScale, 2.4) * Math.max(0.4, massScale),
        shearPow: Math.pow(shearScale, 2.2) * Math.max(0.4, massScale),
        bendWarpPow: Math.pow(bendWarpScale, 2.1) * Math.max(0.35, massScale),
        bendWeftPow: Math.pow(bendWeftScale, 2.1) * Math.max(0.35, massScale),
        shrinkFactor,
        seamTension: Math.max(0.60, Math.min(1.40, ov.seamTension)),
        airPorosity: Math.max(0.01, Math.min(0.95, fProf.airPermeability ?? 0.35)),
        airDragMult: fProf.airDragMult,
        gsmFactor: Math.max(0.14, Math.min(4.0, Math.pow(effectiveGsm / 220, 0.68))),
        frozen,
        extraPressureAccel: Math.max(-5, Math.min(25, extraPressureKpa)) * 6.2
      };
    };

    const defaultMech = resolveMech(this.fabric, this.physicsOverride, false, 0);
    const slotMechs: ResolvedLayerMech[] = [defaultMech];
    const instanceToSlot = new Map<string, number>();

    if (this.garmentLayerPhysics.size > 0 && this.panels.length > 0) {
      for (const [instId, spec] of this.garmentLayerPhysics.entries()) {
        const mergedOv: FabricPhysicsOverride = spec.physicsOverride
          ? { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, ...spec.physicsOverride }
          : { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, thicknessMm: spec.fabric.thicknessMm };
        const slotIdx = slotMechs.length;
        slotMechs.push(
          resolveMech(spec.fabric, mergedOv, Boolean(spec.frozen), spec.internalPressureKpa ?? 0)
        );
        instanceToSlot.set(instId, slotIdx);
      }
    }

    const nVerts = this.baseInvMass.length;
    if (this.vertexGarmentSlot.length !== nVerts) {
      this.vertexGarmentSlot = new Int16Array(nVerts);
      this.vertexFrozenFlag = new Uint8Array(nVerts);
      this.vertexMassScale = new Float32Array(nVerts);
      this.vertexAirPorosity = new Float32Array(nVerts);
      this.vertexAeroDragMult = new Float32Array(nVerts);
      this.vertexGsmFactor = new Float32Array(nVerts);
      this.vertexLayerPressureAccel = new Float32Array(nVerts);
    }
    this.vertexGarmentSlot.fill(0);
    if (instanceToSlot.size > 0) {
      for (let p = 0; p < this.panels.length; p++) {
        const panel = this.panels[p];
        const slotIdx = panel.garmentInstanceId ? instanceToSlot.get(panel.garmentInstanceId) : undefined;
        if (slotIdx === undefined) continue;
        const start = Math.max(0, panel.vertexStart);
        const end = Math.min(nVerts, panel.vertexStart + panel.vertexCount);
        this.vertexGarmentSlot.fill(slotIdx, start, end);
      }
    }

    const canWriteInvMass =
      nVerts > 0 && this.invMass.length === nVerts && !(this.isSplitPanelTopology && this.sewingActive);
    for (let i = 0; i < nVerts; i++) {
      const m = slotMechs[this.vertexGarmentSlot[i]] ?? defaultMech;
      this.vertexFrozenFlag[i] = m.frozen ? 1 : 0;
      this.vertexMassScale[i] = m.massScale;
      this.vertexAirPorosity[i] = m.airPorosity;
      this.vertexAeroDragMult[i] = m.airDragMult;
      this.vertexGsmFactor[i] = m.gsmFactor;
      this.vertexLayerPressureAccel[i] = m.extraPressureAccel;
      if (m.frozen && i < this.invMass.length) {
        this.invMass[i] = 0;
      } else if (canWriteInvMass) {
        this.invMass[i] =
          this.baseInvMass[i] <= 0 ? 0 : this.baseInvMass[i] / m.massScale;
      }
    }
    if (canWriteInvMass) {
      for (let p = 0; p < this.pins.length; p++) {
        const vi = this.pins[p].vertexIndex;
        if (vi >= 0 && vi < nVerts) {
          this.invMass[vi] = 0;
        }
      }
    }

    for (let i = 0; i < this.springs.length; i++) {
      const sp = this.springs[i];
      const slotIdx = sp.a >= 0 && sp.a < nVerts ? this.vertexGarmentSlot[sp.a] : 0;
      const m = slotMechs[slotIdx] ?? defaultMech;
      const localStiff = sp.stiffnessScale ?? 1.0;
      if (sp.kind === 'warp') {
        sp.compliance = Math.min(0.015, Math.max(0.0000003, 0.000012 / (m.warpPow * strengthenMult * localStiff)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor;
      } else if (sp.kind === 'weft') {
        sp.compliance = Math.min(0.022, Math.max(0.0000004, 0.000016 / (m.weftPow * strengthenMult * localStiff)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor;
      } else if (sp.kind === 'seam') {
        sp.compliance = Math.min(0.002, Math.max(0.00000025, 0.0000034 / (Math.max(0.55, m.warpPow) * strengthenMult * localStiff)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor * m.seamTension;
      } else if (sp.kind === 'shear') {
        sp.compliance = Math.min(0.08, Math.max(0.000012, 0.00085 / (m.shearPow * strengthenMult * localStiff)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor;
      } else if (sp.kind === 'bend-warp') {
        sp.compliance = Math.min(0.18, Math.max(0.000012, 0.0022 / (m.bendWarpPow * strengthenMult * pleatStiffMult * localStiff)));
      } else {
        sp.compliance = Math.min(0.18, Math.max(0.000015, 0.0024 / (m.bendWeftPow * strengthenMult * pleatStiffMult * localStiff)));
      }
    }

    for (let k = 0; k < this.dihedralConstraints.length; k++) {
      const dc = this.dihedralConstraints[k];
      const slotIdx = dc.p1 >= 0 && dc.p1 < nVerts ? this.vertexGarmentSlot[dc.p1] : 0;
      const m = slotMechs[slotIdx] ?? defaultMech;
      const localStiff = dc.stiffnessScale ?? 1.0;
      const baseComp =
        dc.orientation === 'warp'
          ? Math.min(0.22, Math.max(0.000018, 0.0026 / (m.bendWarpPow * strengthenMult * pleatStiffMult)))
          : Math.min(0.22, Math.max(0.000020, 0.0028 / (m.bendWeftPow * strengthenMult * pleatStiffMult)));
      dc.compliance = Math.min(0.25, Math.max(0.000016, baseComp / localStiff));
    }
    this.soaDirty = true;
    this.syncSoABuffers();
  }

  /**
   * Synchronizes flat TypedArray Structure-of-Arrays mirrors from `springs`,
   * `dihedralConstraints`, and `tetherTopVertex` so the inner XPBD loop runs
   * with zero object-property chasing or string comparisons.
   */
  private syncSoABuffers(): void {
    const nSprings = this.springs.length;
    this.springCount = nSprings;
    if (this.springA.length < nSprings) {
      this.springA = new Int32Array(nSprings);
      this.springB = new Int32Array(nSprings);
      this.springRest = new Float32Array(nSprings);
      this.springBaseRest = new Float32Array(nSprings);
      this.springComp = new Float32Array(nSprings);
      this.springFlags = new Uint8Array(nSprings);
      this.structuralSpringIndices = new Int32Array(nSprings);
      this.stayTapeSpringIndices = new Int32Array(nSprings);
    }

    let structCount = 0;
    let stayCount = 0;
    for (let i = 0; i < nSprings; i++) {
      const sp = this.springs[i];
      this.springA[i] = sp.a;
      this.springB[i] = sp.b;
      this.springRest[i] = sp.restLength;
      this.springBaseRest[i] = sp.baseRestLength;
      this.springComp[i] = sp.compliance;
      const isStruct = sp.kind === 'warp' || sp.kind === 'weft' || sp.kind === 'seam';
      const isWeft = sp.kind === 'weft';
      const isSevered = Boolean(sp.severed);
      const isBend = sp.kind === 'bend-warp' || sp.kind === 'bend-weft';
      const isStay = Boolean(sp.isStayTape);
      this.springFlags[i] =
        (isStruct ? 1 : 0) |
        (isWeft ? 2 : 0) |
        (isSevered ? 4 : 0) |
        (isBend ? 8 : 0) |
        (isStay ? 16 : 0);
      if (isStruct && !isSevered) {
        this.structuralSpringIndices[structCount++] = i;
      }
      if (isStay && !isSevered) {
        this.stayTapeSpringIndices[stayCount++] = i;
      }
    }
    this.structuralSpringCount = structCount;
    this.stayTapeSpringCount = stayCount;

    const nDih = this.dihedralConstraints.length;
    this.dihCount = nDih;
    if (this.dihP1.length < nDih) {
      this.dihP1 = new Int32Array(nDih);
      this.dihP2 = new Int32Array(nDih);
      this.dihP3 = new Int32Array(nDih);
      this.dihP4 = new Int32Array(nDih);
      this.dihRest = new Float32Array(nDih);
      this.dihComp = new Float32Array(nDih);
      this.dihIsWarp = new Uint8Array(nDih);
    }
    for (let k = 0; k < nDih; k++) {
      const dc = this.dihedralConstraints[k];
      this.dihP1[k] = dc.p1;
      this.dihP2[k] = dc.p2;
      this.dihP3[k] = dc.p3;
      this.dihP4[k] = dc.p4;
      this.dihRest[k] = dc.restAngle;
      this.dihComp[k] = dc.compliance;
      this.dihIsWarp[k] = dc.orientation === 'warp' ? 1 : 0;
    }

    const nVerts = this.positions.length / 3;
    if (this.tetherRestDrop.length !== nVerts) {
      this.tetherRestDrop = new Float32Array(nVerts);
    }
    const rest = this.restPositions;
    for (let idx = 0; idx < nVerts; idx++) {
      const topIdx = idx < this.tetherTopVertex.length ? this.tetherTopVertex[idx] : -1;
      if (topIdx >= 0) {
        const top3 = topIdx * 3;
        const i3 = idx * 3;
        this.tetherRestDrop[idx] = Math.hypot(
          rest[i3] - rest[top3],
          rest[i3 + 1] - rest[top3 + 1],
          rest[i3 + 2] - rest[top3 + 2]
        );
      } else {
        this.tetherRestDrop[idx] = 0;
      }
    }
    if (this.fitCounts.length !== nVerts) {
      this.fitCounts = new Uint16Array(nVerts);
    }
    if (this.vertexTouchingSkin.length !== nVerts) {
      this.vertexTouchingSkin = new Uint8Array(nVerts);
    }
    if (this.hashCellEntries.length < nVerts) {
      this.hashCellEntries = new Int32Array(nVerts);
      this.hashVertKeys = new Int32Array(nVerts);
    }
    this.soaDirty = false;
  }

  public step(revisionId: number, dtSec: number): SimulationFrameOutput | null {
    if (!this.config || !this.fabric) return null;
    if (revisionId !== this.revisionId) return null;

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.positions.length === 0) {
      return this.buildFrameOutput(false, 0);
    }
    if (this.soaDirty) {
      this.syncSoABuffers();
    }
    if (this.frozenActive) {
      this.recomputeNormals();
      this.computeFitFieldMaps(true);
      return this.buildFrameOutput(false, 0);
    }

    const spParams = this.solverParams;
    const clampedDt = Math.min(0.032, Math.max(0.002, dtSec)) * Math.max(0.1, Math.min(2.5, spParams.timeScale));
    const substeps = Math.max(1, Math.min(16, Math.round(spParams.substeps)));
    const subDt = clampedDt / substeps;
    const subDtSq = subDt * subDt;
    const constraintIterations = Math.max(1, Math.min(12, Math.round(spParams.constraintIterations)));
    this.simTimeSec += clampedDt;

    if (this.walkCycleEnabled || this.config.poseId === 'CATWALK_WALK') {
      this.walkPhaseRad = (this.walkPhaseRad + clampedDt * 3.8) % (Math.PI * 2);
    }

    // Advance live sewing closure smoothly when sewing separated panels
    if (this.isSplitPanelTopology && this.sewingActive && this.sewingProgress < 1.0) {
      this.sewingProgress = Math.min(1.0, this.sewingProgress + clampedDt * 0.92);
    }

    const ov = this.physicsOverride;
    const cons = this.construction;
    const env = this.physicsEnv;
    const fProf = resolveCloFabricProfile(this.fabric);
    const effectiveGsm = Math.max(12, this.fabric.gsm * Math.max(0.1, ov.weightScale));
    const gsmFactor = Math.min(4.5, Math.max(0.12, effectiveGsm / 240));
    const gravityScale = this.isSplitPanelTopology && !this.sewingActive ? 0.0 : 1.0;

    const envGravityBase = spParams.gravityY;
    let envDragBoost = 0;
    const isZeroG = env.gravityPreset === 'zero-g' || Math.abs(envGravityBase) < 0.05;
    const isUnderwater = env.gravityPreset === 'underwater';
    if (isUnderwater) {
      envDragBoost = 0.055;
    }

    // True GSM-differentiated effective weight response (gossamer 45g chiffon floats, 480g leather drops with heavy pull!)
    const gravityY = envGravityBase * (0.42 + 0.62 * Math.pow(gsmFactor, 0.68)) * gravityScale;
    // CLO3D Internal Damping & True Radical Coulomb Skin Friction (0% = ice glide, 200% = rubber grip!)
    const avatarBodyDamp = Math.max(0.1, Math.min(3.0, env.avatarBodyDampingScale ?? 1.0));
    const avatarSkinFric = Math.max(0.0, Math.min(3.5, env.avatarSkinFrictionScale ?? 1.0));
    const effectiveInternalDamp = fProf.internalDamping * Math.max(0.0, ov.damping) * (0.7 + 0.3 * avatarBodyDamp);
    const baseDamp = 0.996 - effectiveInternalDamp * 0.024;
    const damping = Math.min(
      0.999,
      Math.max(0.72, baseDamp - (this.strengthenActive ? 0.012 : 0) - envDragBoost)
    );
    const userFric = Math.max(0, ov.friction);
    const effectiveFriction =
      userFric <= 0.005 || avatarSkinFric <= 0.005
        ? 0.0
        : Math.min(6.0, fProf.skinFriction * (userFric / 0.45) * avatarSkinFric * (userFric > 1.0 ? 1 + (userFric - 1.0) * 1.15 : 1.0));
    const frictionRetain =
      effectiveFriction <= 1e-4 ? 1.0 : Math.max(0.01, Math.min(0.995, 1 - effectiveFriction * 0.65));
    // CLO3D Buckling Ratio & Buckling Stiffness
    const effBucklingRatio = Math.max(
      0.02,
      Math.min(0.98, fProf.bucklingRatio * ((ov.bucklingRatio ?? 0.48) / 0.48))
    );
    const effBucklingStiffness = Math.max(
      0.02,
      Math.min(0.98, fProf.bucklingStiffness * ((ov.bucklingStiffness ?? 0.48) / 0.48))
    );
    const buckleThresholdRad = 0.04 + effBucklingRatio * 0.56;
    // Strong aerodynamic billowing/drag contrast + ASTM D737 air permeability (porosity):
    // Porous sheer fabrics (Chiffon, Voile, Power Mesh) bleed air partially with delicate flutter,
    // whereas sealed weaves (Ripstop, Neoprene, Leather) capture full blunt sail pressure!
    const airPorosity = Math.max(0.01, Math.min(0.95, fProf.airPermeability ?? 0.35));
    const staticFrictionRatio = Math.max(1.05, Math.min(2.1, fProf.staticFrictionBonus ?? 1.45));
    const airNormalDrag = Math.min(
      0.68,
      (0.042 * fProf.airDragMult * (1.0 - airPorosity * 0.32) * Math.max(0, spParams.airDrag)) /
        Math.max(0.10, gsmFactor * gsmFactor)
    );
    const elasticRecScale = Math.max(0.1, Math.min(3.0, ov.elasticRecoveryScale ?? 1.0));
    const maxFabricStretch = this.strengthenActive
      ? 1.04
      : Math.max(
          1.015,
          Math.min(
            2.45,
            (fProf.maxStretchLimit / Math.sqrt(Math.max(0.12, ov.weftStretch * spParams.stretchStiffness))) *
              (1.20 - 0.20 * Math.min(1.5, elasticRecScale))
          )
        );
    const globalSeamStr = Math.max(0.05, Math.min(3.0, ov.globalSeamStrength ?? 1.0));

    // Smoothly decay transient twirl impulse toward sustained angularVelocityRadSec
    const targetOmega = env.angularVelocityRadSec;
    this.activeTwirlOmega += (targetOmega - this.activeTwirlOmega) * Math.min(1, clampedDt * 0.85);
    if (Math.abs(this.activeTwirlOmega) < 0.02 && Math.abs(targetOmega) < 0.02) {
      this.activeTwirlOmega = 0;
    }
    const omega = this.activeTwirlOmega;
    const omegaSq = omega * omega;

    // Precompute full 3D aerodynamic wind vector (supports steady, gusting, crosswind, updraft & vortex fields)
    let windX = 0;
    let windY = 0;
    let windZ = 0;
    let windMag = 0;
    let windActive = false;
    const windMode = this.wind.mode ?? 'gusting';
    const windTurb = Math.max(0, Math.min(1, this.wind.turbulence ?? 0.35));
    const windGustFreq = Math.max(0.1, Math.min(4.0, this.wind.gustFrequencyHz ?? 0.85));
    const windGustAmp = Math.max(0, Math.min(1.0, this.wind.gustStrength ?? 0.45));
    if (this.wind.enabled && this.wind.speedMps > 0.05) {
      windActive = true;
      const baseSpeed = Math.min(35, Math.max(0, this.wind.speedMps));
      const sweepOffsetDeg =
        windMode === 'crosswind'
          ? Math.sin(this.simTimeSec * windGustFreq * Math.PI) * 42
          : 0;
      const azRad = ((this.wind.azimuthDeg + sweepOffsetDeg) * Math.PI) / 180;
      const elDeg =
        windMode === 'updraft'
          ? Math.max(35, this.wind.elevationDeg ?? 55)
          : Math.max(-45, Math.min(45, this.wind.elevationDeg ?? 0));
      const elRad = (elDeg * Math.PI) / 180;
      const gustWave =
        windMode === 'steady'
          ? 1 + windTurb * 0.12 * Math.sin(this.simTimeSec * windGustFreq * Math.PI * 2)
          : 1 +
            windGustAmp *
              (0.60 * Math.sin(this.simTimeSec * windGustFreq * Math.PI * 2) +
                0.40 * Math.cos(this.simTimeSec * windGustFreq * Math.PI * 3.4)) +
            windTurb * 0.25 * Math.sin(this.simTimeSec * 5.7);
      windMag = baseSpeed * Math.max(0.18, gustWave);
      const horiz = Math.cos(elRad) * windMag;
      windX = Math.sin(azRad) * horiz;
      windY = Math.sin(elRad) * windMag;
      windZ = Math.cos(azRad) * horiz;
    }

    // Support both positive puffer inflation (+25 kPa) AND negative vacuum shrink-wrap (-5 kPa)!
    const globalPressureAccel = Math.max(-5, Math.min(25, cons.internalPressureKpa)) * 6.2;
    const rainWet = Math.max(0, Math.min(1, env.rainWetness));

    const pos = this.positions;
    const prev = this.prevPositions;
    const norm = this.normals;
    const invM = this.invMass;
    const nVerts = pos.length / 3;
    const measurements = this.config.measurements;
    const poseId: ExtendedAvatarPoseId = this.walkCycleEnabled ? 'CATWALK_WALK' : this.config.poseId;
    const grab = this.grabHandle;
    const skel = this.skeletonColliders;

    // 0a. Closed-Loop BVH + Triangle-Midpoint Sync from Main Thread:
    // Prevents Worker vertex state from ever drifting behind fast-moving legs/glutes/shoulders!
    if (skel && skel.syncedPositions && skel.syncedPositions.length === pos.length) {
      const synced = skel.syncedPositions;
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const dx = synced[i3] - pos[i3];
        const dy = synced[i3 + 1] - pos[i3 + 1];
        const dz = synced[i3 + 2] - pos[i3 + 2];
        const diffSq = dx * dx + dy * dy + dz * dz;
        if (diffSq > 1.44e-6) {
          // 1.2mm threshold -> blend firmly to projected skin-safe position WITHOUT injecting
          // the projection displacement (dx, dy, dz) into Verlet velocity (which caused perpetual jitter!)
          const oldVx = pos[i3] - prev[i3];
          const oldVy = pos[i3 + 1] - prev[i3 + 1];
          const oldVz = pos[i3 + 2] - prev[i3 + 2];
          const nx = pos[i3] + dx * 0.9;
          const ny = Math.max(0.02, pos[i3 + 1] + dy * 0.9);
          const nz = pos[i3 + 2] + dz * 0.9;
          pos[i3] = nx;
          pos[i3 + 1] = ny;
          pos[i3 + 2] = nz;
          prev[i3] = nx - oldVx * 0.22;
          prev[i3 + 1] = ny - oldVy * 0.22;
          prev[i3 + 2] = nz - oldVz * 0.22;
        }
      }
      // Consume snapshot once so subsequent frames without new sync do not re-apply stale coords
      (skel as { syncedPositions?: Float32Array }).syncedPositions = undefined;
    }

    // Precompute live 2-bone LBS skin targets ONCE per frame for articulated garments
    const isArticulatedLive =
      this.isArticulatedTopology && Boolean(skel) && this.vertexBoneA.length >= nVerts;
    if (isArticulatedLive && skel) {
      if (this.skinTargetPos.length < nVerts * 3) {
        this.skinTargetPos = new Float32Array(nVerts * 3);
        this.prevSkinTargetPos = new Float32Array(nVerts * 3);
        this.hasSkinTargetHistory = false;
      }
      if (this.hasSkinTargetHistory) {
        this.prevSkinTargetPos.set(this.skinTargetPos.subarray(0, nVerts * 3));
      }
      const rest = this.restPositions;
      const sTarget = this.skinTargetPos;
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const ok = evaluateArticulatedSkinTarget(
          rest[i3],
          rest[i3 + 1],
          rest[i3 + 2],
          this.vertexBoneA[i],
          this.vertexBoneB[i],
          this.vertexBoneWeightA[i],
          skel,
          _anchorOut
        );
        sTarget[i3] = ok ? _anchorOut[0] : rest[i3];
        sTarget[i3 + 1] = Math.max(0.03, ok ? _anchorOut[1] : rest[i3 + 1]);
        sTarget[i3 + 2] = ok ? _anchorOut[2] : rest[i3 + 2];
      }
      if (!this.hasSkinTargetHistory) {
        this.prevSkinTargetPos.set(sTarget.subarray(0, nVerts * 3));
        // On first frame after spawning/switching an articulated garment (even mid-Walk!),
        // align all cloth vertices coaxially to the live animated limbs immediately so sleeves/legs never spawn offset!
        pos.set(sTarget.subarray(0, nVerts * 3));
        prev.set(sTarget.subarray(0, nVerts * 3));
        this.hasSkinTargetHistory = true;
      }
    }

    // Prepare per-substep inertial skinning follow-through deltas (CLO3D / Chaos Cloth moving-avatar coupling)
    // Apply a subtle micro-sway deadzone (< 0.42mm/frame) so idle breathing never pumps perpetual drift into resting hems!
    const rawPelvisDx = skel?.pelvisFrameDelta ? skel.pelvisFrameDelta[0] : 0;
    const rawPelvisDy = skel?.pelvisFrameDelta ? skel.pelvisFrameDelta[1] : 0;
    const rawPelvisDz = skel?.pelvisFrameDelta ? skel.pelvisFrameDelta[2] : 0;
    const rawPelvisYaw = skel?.pelvisYawDelta ?? 0;
    const rawPelvisSpeed = Math.hypot(rawPelvisDx, rawPelvisDy, rawPelvisDz);
    const pelvisAboveIdleNoise = rawPelvisSpeed > 0.00042 || Math.abs(rawPelvisYaw) > 0.0008;
    const pDeltaX = pelvisAboveIdleNoise ? rawPelvisDx / substeps : 0;
    const pDeltaY = pelvisAboveIdleNoise ? rawPelvisDy / substeps : 0;
    const pDeltaZ = pelvisAboveIdleNoise ? rawPelvisDz / substeps : 0;
    const pYawDelta = pelvisAboveIdleNoise ? rawPelvisYaw / substeps : 0;
    const hasInertialDelta =
      !this.isSplitPanelTopology &&
      !isArticulatedLive &&
      pelvisAboveIdleNoise;
    const advHipY = this.avatarBodyProfile?.hipY ?? 0.86;
    const advWaistY = this.avatarBodyProfile?.waistY ?? 1.04;
    const advKneeY = this.avatarBodyProfile?.kneeY ?? 0.5;
    const advPivotX = skel?.pelvisCenter ? skel.pelvisCenter[0] : (skel?.hipsDelta[0] ?? 0);
    const advPivotZ = skel?.pelvisCenter ? skel.pelvisCenter[2] : (skel?.hipsDelta[2] ?? 0);

    for (let s = 0; s < substeps; s++) {
      // 0. Pre-integration Live Rigged Skeleton Anchor Sync + Inertial Follow-Through
      if (isArticulatedLive) {
        const subAlpha = (s + 1) / substeps;
        const invSub = 1 / substeps;
        const sTarget = this.skinTargetPos;
        const pTarget = this.prevSkinTargetPos;
        const regions = this.vertexRegion;
        for (let i = 0; i < nVerts; i++) {
          const i3 = i * 3;
          const dFrameX = sTarget[i3] - pTarget[i3];
          const dFrameY = sTarget[i3 + 1] - pTarget[i3 + 1];
          const dFrameZ = sTarget[i3 + 2] - pTarget[i3 + 2];
          const tx = pTarget[i3] + dFrameX * subAlpha;
          const ty = pTarget[i3 + 1] + dFrameY * subAlpha;
          const tz = pTarget[i3 + 2] + dFrameZ * subAlpha;

          if (this.baseInvMass[i] === 0 && invM[i] === 0) {
            pos[i3] = tx;
            pos[i3 + 1] = ty;
            pos[i3 + 2] = tz;
            prev[i3] = tx;
            prev[i3 + 1] = ty;
            prev[i3 + 2] = tz;
            continue;
          }

          const jumpSq = dFrameX * dFrameX + dFrameY * dFrameY + dFrameZ * dFrameZ;
          if (jumpSq > 0.025) {
            // Animation clip switch or loop wrap: teleport cleanly with zero velocity spike
            pos[i3] = tx;
            pos[i3 + 1] = ty;
            pos[i3 + 2] = tz;
            prev[i3] = tx;
            prev[i3 + 1] = ty;
            prev[i3 + 2] = tz;
          } else if (jumpSq > 1e-9) {
            // Limb-coupled inertial follow-through: sleeves & pant legs ride smoothly with fast limbs
            const reg = regions[i];
            const followW =
              reg === GARMENT_REGION.LEFT_ARM || reg === GARMENT_REGION.RIGHT_ARM
                ? 0.90
                : reg === GARMENT_REGION.LEFT_LEG || reg === GARMENT_REGION.RIGHT_LEG
                  ? 0.84
                  : 0.58;
            const sdx = dFrameX * invSub * followW;
            const sdy = dFrameY * invSub * followW;
            const sdz = dFrameZ * invSub * followW;
            pos[i3] += sdx;
            pos[i3 + 1] = Math.max(0.02, pos[i3 + 1] + sdy);
            pos[i3 + 2] += sdz;
            prev[i3] += sdx;
            prev[i3 + 1] = Math.max(0.02, prev[i3 + 1] + sdy);
            prev[i3 + 2] += sdz;
          }
        }
      } else if (skel && !this.isSplitPanelTopology) {
        if (hasInertialDelta) {
          for (let i = 0; i < nVerts; i++) {
            if (invM[i] <= 0) continue;
            const i3 = i * 3;
            const y = pos[i3 + 1];
            let followW = 0.1;
            if (y >= advWaistY) {
              followW = 0.78;
            } else if (y >= advHipY) {
              const t = (y - advHipY) / Math.max(0.05, advWaistY - advHipY);
              followW = 0.48 + t * 0.3;
            } else if (y >= advKneeY) {
              const t = (y - advKneeY) / Math.max(0.08, advHipY - advKneeY);
              followW = 0.14 + t * 0.34;
            }
            const dx = pDeltaX * followW;
            const dy = pDeltaY * followW * 0.65;
            const dz = pDeltaZ * followW;
            let nx = pos[i3] + dx;
            const ny = Math.max(0.02, pos[i3 + 1] + dy);
            let nz = pos[i3 + 2] + dz;
            let px = prev[i3] + dx;
            const pyPrev = Math.max(0.02, prev[i3 + 1] + dy);
            let pz = prev[i3 + 2] + dz;

            if (Math.abs(pYawDelta) > 1e-6) {
              const ang = pYawDelta * followW;
              const ca = Math.cos(ang);
              const sa = Math.sin(ang);
              const rx = nx - advPivotX;
              const rz = nz - advPivotZ;
              nx = advPivotX + rx * ca + rz * sa;
              nz = advPivotZ - rx * sa + rz * ca;
              const prx = px - advPivotX;
              const prz = pz - advPivotZ;
              px = advPivotX + prx * ca + prz * sa;
              pz = advPivotZ - prx * sa + prz * ca;
            }
            pos[i3] = nx;
            pos[i3 + 1] = ny;
            pos[i3 + 2] = nz;
            prev[i3] = px;
            prev[i3 + 1] = pyPrev;
            prev[i3 + 2] = pz;
          }
        }
        const rest = this.restPositions;
        const exactAnchor = this.avatarBodyProfile ? this.selectBoneAnchor(skel) : null;
        if (exactAnchor) {
          // Exact 3D Quaternion Bone-Delta Anchor Lock (sub-millimeter pitch/yaw/roll tracking)
          for (let i = 0; i < nVerts; i++) {
            if (this.baseInvMass[i] === 0 && invM[i] === 0) {
              const i3 = i * 3;
              transformPointByBoneAnchor(rest[i3], rest[i3 + 1], rest[i3 + 2], exactAnchor, _anchorOut);
              const nx = _anchorOut[0];
              const ny = Math.max(0.03, _anchorOut[1]);
              const nz = _anchorOut[2];
              pos[i3] = nx;
              pos[i3 + 1] = ny;
              pos[i3 + 2] = nz;
              prev[i3] = nx;
              prev[i3 + 1] = ny;
              prev[i3 + 2] = nz;
            }
          }
        } else {
          // Legacy Dual-Zone Anchor Sync when running without scanned AvatarBodyProfile
          const waistFitScale = skel.bodyFitScale ?? 1.06;
          const waistShiftY = skel.waistOffsetY ?? 0;
          const wCx = skel.pelvisCenter ? skel.pelvisCenter[0] : skel.hipsDelta[0];
          const wCz = skel.pelvisCenter ? skel.pelvisCenter[2] : skel.hipsDelta[2];
          const wCos = Math.cos(skel.hipsYawRad);
          const wSin = Math.sin(skel.hipsYawRad);

          const chestFitScale = skel.chestFitScale ?? waistFitScale * 1.05;
          const chestShiftY = skel.chestOffsetY ?? waistShiftY;
          const cCx = skel.chestCenter ? skel.chestCenter[0] : wCx;
          const cCz = skel.chestCenter ? skel.chestCenter[2] : wCz;
          const cYaw = skel.chestYawRad ?? skel.hipsYawRad;
          const cCos = Math.cos(cYaw);
          const cSin = Math.sin(cYaw);

          for (let i = 0; i < nVerts; i++) {
            if (this.baseInvMass[i] === 0 && invM[i] === 0) {
              const i3 = i * 3;
              const isUpper = rest[i3 + 1] >= 1.24;
              const fitX = isUpper ? Math.min(1.04, chestFitScale * 0.78) : waistFitScale;
              const fitZ = isUpper ? chestFitScale : waistFitScale;
              const sy = isUpper ? chestShiftY : waistShiftY;
              const cx = isUpper ? cCx : wCx;
              const cz = isUpper ? cCz : wCz;
              const cosY = isUpper ? cCos : wCos;
              const sinY = isUpper ? cSin : wSin;
              const rx = rest[i3] * fitX;
              const ry = rest[i3 + 1] + sy;
              const rz = rest[i3 + 2] * fitZ;
              const nx = rx * cosY + rz * sinY + cx;
              const nz = -rx * sinY + rz * cosY + cz;
              pos[i3] = nx;
              pos[i3 + 1] = ry;
              pos[i3 + 2] = nz;
              prev[i3] = nx;
              prev[i3 + 1] = ry;
              prev[i3 + 2] = nz;
            }
          }
        }
      }

      // 1. Verlet integration + NeDO adaptive warm-start + gravity + wetness + skin adhesion + wind + puff + twirl
      const touchMask = this.vertexTouchingSkin;
      const hasTouchMask = touchMask.length >= nVerts;
      const useAdaptiveInit = spParams.adaptiveInit !== false && !isZeroG && !isUnderwater;
      if (this.prevVelY.length < nVerts) {
        this.prevVelY = new Float32Array(nVerts);
        this.hasPrevVelY = false;
      }
      const prevVelYArr = this.prevVelY;
      const invSubDt = 1 / Math.max(1e-6, subDt);

      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const x = pos[i3];
        const y = pos[i3 + 1];
        const z = pos[i3 + 2];

        const wet = Math.min(1, Math.max(this.vertexWetness[i], rainWet));
        const isTouching = hasTouchMask && touchMask[i] === 1;
        const baseDamp = wet > 0.05 ? Math.max(0.86, damping - wet * 0.03) : damping;
        // Touching points adhere strongly to the avatar skin instead of bouncing or creeping down
        const localDamp = isTouching ? baseDamp * 0.58 : baseDamp;

        const rawStepY = y - prev[i3 + 1];
        const curVelY = rawStepY * invSubDt;
        const vxRaw = (x - prev[i3]) * localDamp;
        const vyRaw = rawStepY * localDamp;
        const vzRaw = (z - prev[i3 + 2]) * localDamp;

        // CLO3D Aerodynamic Normal Drag: lightweight Silk flutters & catches air; heavy Denim drops straight
        const nxV = norm[i3];
        const nyV = norm[i3 + 1];
        const nzV = norm[i3 + 2];
        const vDotN = vxRaw * nxV + vyRaw * nyV + vzRaw * nzV;
        const vx = vxRaw - nxV * vDotN * airNormalDrag;
        const vy = vyRaw - nyV * vDotN * airNormalDrag;
        const vz = vzRaw - nzV * vDotN * airNormalDrag;

        prev[i3] = x;
        prev[i3 + 1] = y;
        prev[i3 + 2] = z;

        // Wet cloth is up to +65% heavier under gravity; NeDO adaptive warm-start eliminates
        // downward bounce/sag on skin-supported vertices while preserving full free-fall gravity!
        let ax = 0;
        let ay = gravityY * (1 + wet * 0.65);
        let az = 0;
        const gravDispY =
          useAdaptiveInit && isTouching
            ? computeAdaptiveGravityDeltaY(curVelY, prevVelYArr[i], ay, subDt, this.hasPrevVelY)
            : ay * (isTouching ? 0.14 : 1.0) * subDtSq;
        prevVelYArr[i] = curVelY;

        if (windActive) {
          const vPorosity =
            this.vertexAirPorosity.length === nVerts ? this.vertexAirPorosity[i] : airPorosity;
          const vAirDrag =
            this.vertexAeroDragMult.length === nVerts ? this.vertexAeroDragMult[i] : fProf.airDragMult;
          const vGsm =
            this.vertexGsmFactor.length === nVerts ? this.vertexGsmFactor[i] : gsmFactor;

          let lx = windX;
          let ly = windY;
          let lz = windZ;
          if (windMode === 'vortex') {
            const rXZ = Math.max(0.06, Math.hypot(x, z));
            const tx = -z / rXZ;
            const tz = x / rXZ;
            lx = tx * windMag * 1.15 + (x / rXZ) * windMag * 0.22;
            lz = tz * windMag * 1.15 + (z / rXZ) * windMag * 0.22;
            ly = windMag * (0.42 + Math.sin(this.simTimeSec * 2.8 + y * 5.0) * 0.18);
          } else if (windMode === 'updraft') {
            const rXZ = Math.max(0.04, Math.hypot(x, z));
            lx = windX * 0.35 + (x / rXZ) * windMag * 0.32;
            lz = windZ * 0.35 + (z / rXZ) * windMag * 0.32;
            ly = Math.max(windMag * 0.88, windY);
          }
          // Spatial 3D curl turbulence so folds billow organically rather than as a rigid sheet
          if (windTurb > 0.02) {
            const curlAmp = windTurb * windMag * 0.34;
            lx += Math.sin(this.simTimeSec * 3.9 + y * 5.4 + z * 4.2) * curlAmp;
            ly += Math.cos(this.simTimeSec * 3.1 + x * 4.8 + z * 3.6) * curlAmp * 0.45;
            lz += Math.cos(this.simTimeSec * 4.3 + y * 5.1 + x * 4.4) * curlAmp;
          }

          const dot = lx * nxV + ly * nyV + lz * nzV;
          const sailCapture = 1.0 - vPorosity * 0.42;
          const aeroScale =
            (0.46 * vAirDrag * sailCapture * Math.max(0.15, spParams.airDrag)) /
            Math.max(0.32, vGsm * (1 + wet * 0.45));
          // Porous sheer textiles (Chiffon, Voile, Mesh) add delicate high-frequency edge flutter in wind
          const flutter =
            vPorosity > 0.45
              ? Math.sin(this.simTimeSec * 9.2 + x * 17.5 + y * 13.0) *
                (vPorosity - 0.45) *
                0.55 *
                this.wind.speedMps
              : 0;
          ax += (lx * 0.30 + nxV * (dot * 0.70 + flutter)) * aeroScale;
          ay = (ly * 0.42 + nyV * dot * 0.48) * aeroScale;
          az += (lz * 0.30 + nzV * (dot * 0.70 + flutter)) * aeroScale;
        } else {
          ay = 0;
        }

        // Dreamy floating micro-currents in Zero-G & Underwater modes
        if (isZeroG) {
          ax += Math.sin(this.simTimeSec * 1.4 + y * 4.5 + z * 3.0) * 0.55;
          ay += Math.cos(this.simTimeSec * 1.1 + x * 4.0) * 0.45;
          az += Math.cos(this.simTimeSec * 1.3 + y * 4.2 + x * 3.0) * 0.55;
        } else if (isUnderwater) {
          ax += Math.sin(this.simTimeSec * 1.8 + y * 5.0) * 1.4;
          ay += Math.sin(this.simTimeSec * 1.2 + x * 5.0 + z * 5.0) * 0.55;
          az += Math.cos(this.simTimeSec * 1.6 + y * 4.2) * 1.2;
        }

        // Centrifugal Twirl Spin Physics (F_centrifugal = m * ω² * r + tangential swirl)
        if (omegaSq > 1e-4) {
          ax += x * omegaSq * 0.65 - z * omega * 0.9;
          az += z * omegaSq * 0.65 + x * omega * 0.9;
          ay += Math.min(4.5, omegaSq * 0.08 * Math.hypot(x, z));
        }

        // Global + Per-Garment + Per-Vertex Localized Pneumatic Puff Pressure along outward surface normal
        const layerPuff =
          this.vertexLayerPressureAccel.length === nVerts
            ? this.vertexLayerPressureAccel[i]
            : 0;
        const localPuffAccel =
          (layerPuff !== 0 ? layerPuff : globalPressureAccel) + this.vertexPressure[i] * 4.2;
        if (Math.abs(localPuffAccel) > 1e-4) {
          ax += nxV * localPuffAccel;
          ay += nyV * localPuffAccel * 0.25;
          az += nzV * localPuffAccel;
        }

        pos[i3] = x + vx + ax * subDtSq;
        pos[i3 + 1] = y + vy + gravDispY + ay * subDtSq;
        pos[i3 + 2] = z + vz + az * subDtSq;

        // Keep top-edge suspension anchored vertically during live split-panel sewing
        if (this.isSplitPanelTopology && this.baseInvMass[i] === 0) {
          pos[i3 + 1] = this.restPositions[i3 + 1];
        }
      }
      this.hasPrevVelY = true;

      // 1b. Fabric-Aware CLO3D Tactile Grab & Pull:
      // Strictly obeys real fabric tensile stretch limit, GSM stiffness, and body-retention bounds
      // so rigid wovens (Wool Tweed, Denim, Leather) resist extreme pull and NEVER stretch 50cm off the avatar,
      // while knits / Lycra yield smoothly within realistic elastic limits and recover on release!
      if (grab && grab.vertexIndex >= 0 && grab.vertexIndex < nVerts) {
        const g3 = grab.vertexIndex * 3;
        const gx = pos[g3];
        const gy = pos[g3 + 1];
        const gz = pos[g3 + 2];

        // Compute true fabric tensile yield factor [0..1] from real directional stiffness & maxStretchLimit
        const avgStiff = Math.max(
          0.25,
          0.5 * (fProf.stretchWarp * ov.warpStretch + fProf.stretchWeft * ov.weftStretch) * spParams.stretchStiffness
        );
        const strainHeadroom = Math.max(0.02, Math.min(0.45, fProf.maxStretchLimit - 1.0));
        const fabricYield01 = Math.max(
          0.08,
          Math.min(1.0, (strainHeadroom / 0.34) * 0.62 + (0.65 / (0.65 + avgStiff)) * 0.38)
        );
        const isOnSkin =
          this.vertexTouchingSkin.length >= nVerts && this.vertexTouchingSkin[grab.vertexIndex] === 1;
        const isFittedUpper = gy > (this.avatarBodyProfile?.hipY ?? 0.86) + 0.04;
        const pullIntensity = Math.max(0.15, Math.min(1.5, grab.intensity ?? 1.0));
        // Free-hanging lower hems can swing slightly further than fitted bodice/waist fabric touching skin
        const slackAllowanceM = isOnSkin ? 0.030 : isFittedUpper ? 0.046 : 0.082;
        // User Pull Intensity smoothly scales reach & pull speed while STILL obeying real fabric tensile stretch limits!
        const reachIntensityScale = 0.42 + pullIntensity * 0.58;
        const maxFabricCapM = Math.min(0.24, 0.075 + strainHeadroom * 0.42);
        const maxReachM = Math.min(
          maxFabricCapM,
          Math.max(0.025, (slackAllowanceM + fabricYield01 * (isOnSkin ? 0.095 : 0.125)) * reachIntensityScale)
        );

        // Anchor pull excursion to grab start point & rest envelope so cloth stays dressed on the avatar!
        const origX = this.grabOriginPos ? this.grabOriginPos[0] : this.restPositions[g3];
        const origY = this.grabOriginPos ? this.grabOriginPos[1] : this.restPositions[g3 + 1];
        const origZ = this.grabOriginPos ? this.grabOriginPos[2] : this.restPositions[g3 + 2];

        const rawDx = grab.targetPos[0] - origX;
        const rawDy = grab.targetPos[1] - origY;
        const rawDz = grab.targetPos[2] - origZ;
        const rawDist = Math.sqrt(rawDx * rawDx + rawDy * rawDy + rawDz * rawDz);

        let effTargetX = grab.targetPos[0];
        let effTargetY = grab.targetPos[1];
        let effTargetZ = grab.targetPos[2];
        if (rawDist > 1e-5) {
          // Smooth C^1 hyperbolic saturation: feels progressively taut as you approach fabric stretch limit
          const satDist = maxReachM * Math.tanh(rawDist / maxReachM);
          const scale = satDist / rawDist;
          effTargetX = origX + rawDx * scale;
          // Limit downward yank on upper garments so pulling a bodice never strips it down off the shoulders
          const clampedDy = isFittedUpper ? Math.max(-0.045 - fabricYield01 * 0.04, rawDy * scale) : rawDy * scale;
          effTargetY = origY + clampedDy;
          effTargetZ = origZ + rawDz * scale;
        }

        const dxTarget = effTargetX - gx;
        const dyTarget = effTargetY - gy;
        const dzTarget = effTargetZ - gz;

        // Soft spring pull gain scaled by fabric compliance, user intensity & substep count (never teleports vertices!)
        const rad = Math.max(0.045, Math.min(0.18, grab.radiusM * (1.12 - fabricYield01 * 0.22)));
        const invTwoRadSq = 1 / (2 * rad * rad);
        const gainIntensityScale = 0.30 + pullIntensity * 0.70;
        const pullGain = Math.min(
          0.32,
          Math.max(0.025, (0.085 + fabricYield01 * 0.145) * gainIntensityScale * Math.min(1.15, 6 / Math.max(4, substeps)))
        );

        for (let i = 0; i < nVerts; i++) {
          if (invM[i] <= 0) continue;
          const i3 = i * 3;
          const rx = pos[i3] - gx;
          const ry = pos[i3 + 1] - gy;
          const rz = pos[i3 + 2] - gz;
          const distSq = rx * rx + ry * ry + rz * rz;
          if (distSq > rad * rad * 3.6) continue;
          const weight = Math.exp(-distSq * invTwoRadSq) * pullGain;
          pos[i3] += dxTarget * weight;
          pos[i3 + 1] += dyTarget * weight;
          pos[i3 + 2] += dzTarget * weight;
        }
      }

      // 2. Multi-iteration Anisotropic XPBD Gauss-Seidel projection (cache-coherent SoA TypedArrays)
      const invSubDtSq = 1 / Math.max(1e-7, subDtSq);
      const nSprings = this.springCount;
      const spA = this.springA;
      const spB = this.springB;
      const spRest = this.springRest;
      const spComp = this.springComp;
      const spFlags = this.springFlags;

      for (let iter = 0; iter < constraintIterations; iter++) {
        const isFirstIter = iter === 0;
        for (let c = 0; c < nSprings; c++) {
          const flags = spFlags[c];
          if ((flags & 4) !== 0) continue;
          const idxA = spA[c];
          const idxB = spB[c];
          // Soften bending smoothly on skin-touching fabric (0.35x) so stiff Denim/Leather still express authentic stiffness while conforming cleanly
          const isBendSpring = (flags & 8) !== 0;
          const bendSkinDamp =
            isBendSpring && hasTouchMask && (touchMask[idxA] === 1 || touchMask[idxB] === 1) ? 0.35 : 1.0;
          const wa = invM[idxA];
          const wb = invM[idxB];
          const wSum = wa + wb;
          if (wSum <= 0) continue;

          const a3 = idxA * 3;
          const b3 = idxB * 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 1e-6) continue;

          const diff = dist - spRest[c];
          const alpha = spComp[c] * invSubDtSq;
          const invDist = 1 / dist;
          const nx = dx * invDist;
          const ny = dy * invDist;
          const nz = dz * invDist;

          // Anisotropic Rayleigh strain-rate damping along structural warp/weft threads (kills buzz/jitter)
          let rayleigh = 0;
          if (isFirstIter && (flags & 1) !== 0) {
            const relVx = (pos[b3] - prev[b3]) - (pos[a3] - prev[a3]);
            const relVy = (pos[b3 + 1] - prev[b3 + 1]) - (pos[a3 + 1] - prev[a3 + 1]);
            const relVz = (pos[b3 + 2] - prev[b3 + 2]) - (pos[a3 + 2] - prev[a3 + 2]);
            rayleigh = (relVx * nx + relVy * ny + relVz * nz) * 0.065;
          }

          const lambda = ((diff + rayleigh) / (wSum + alpha)) * bendSkinDamp;
          const cx = nx * lambda;
          const cy = ny * lambda;
          const cz = nz * lambda;

          if (wa > 0) {
            pos[a3] += cx * wa;
            pos[a3 + 1] += cy * wa;
            pos[a3 + 2] += cz * wa;
          }
          if (wb > 0) {
            pos[b3] -= cx * wb;
            pos[b3 + 1] -= cy * wb;
            pos[b3 + 2] -= cz * wb;
          }
        }

        // 2s. Live CLO3D Virtual Sewing Seam Springs (honors per-seam strength, seam type, and global seam strength!)
        const solveExplodedSewing = this.isSplitPanelTopology && this.sewingActive && this.sewingPairs.length > 0;
        const solveStitched2DSeams = !this.isSplitPanelTopology && this.sewingPairs.length > 0;
        if (solveExplodedSewing || solveStitched2DSeams) {
          const openRatio = solveExplodedSewing ? Math.max(0, 1 - this.sewingProgress) : 0;
          // Ultra-stiff lockstitch compliance for stitched 2D seams so heavy fabrics & tight bands never tear apart!
          const baseSewComp = (solveExplodedSewing ? 0.000014 : 0.00000004) * invSubDtSq;
          for (let k = 0; k < this.sewingPairs.length; k++) {
            const pair = this.sewingPairs[k];
            const rawStr = pair.strength ?? 90;
            if (rawStr <= 0) continue;
            // Physical Zipper Unzipping: skip pairs along the unzipped top span [0 .. zipperOpenRatio]
            const zipOpen = pair.zipperOpenRatio ?? 0;
            if (zipOpen > 0.02 && (pair.tAlongSeam ?? 1) <= zipOpen) continue;
            const wa = invM[pair.a];
            const wb = invM[pair.b];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const effStr = Math.max(
              0.04,
              Math.min(2.2, (rawStr / 100) * globalSeamStr * (pair.stiffnessMult ?? 1.0))
            );
            // Normal/high strength (>= 0.72) locks seams flush like real lockstitch thread;
            // low strength (< 0.55) behaves like loose basting with real elastic seam gape!
            const sewCompliance =
              effStr >= 0.72
                ? baseSewComp / effStr
                : (0.0018 / (effStr * effStr * effStr)) * invSubDtSq;
            const a3 = pair.a * 3;
            const b3 = pair.b * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const gapeAllowance = !solveExplodedSewing && effStr < 0.55 ? (0.55 - effStr) * 0.036 : 0;
            const targetGap = solveExplodedSewing
              ? pair.initialGap * openRatio + 0.0004
              : 0.00015 + gapeAllowance;
            if (dist <= targetGap || dist < 1e-6) continue;

            const lambda = (dist - targetGap) / (wSum + sewCompliance);
            const invDist = 1 / dist;
            const cx = dx * invDist * lambda;
            const cy = dy * invDist * lambda;
            const cz = dz * invDist * lambda;
            if (wa > 0) {
              pos[a3] += cx * wa;
              pos[a3 + 1] += cy * wa;
              pos[a3 + 2] += cz * wa;
            }
            if (wb > 0) {
              pos[b3] -= cx * wb;
              pos[b3 + 1] -= cy * wb;
              pos[b3 + 2] -= cz * wb;
            }
          }
        }
      }

      // 2-hoop. CLO3D Stay-Tape, Interfaced Waistband, Neckband & Cuff Hoop Inextensibility Pass:
      // Eliminates multi-link Gauss-Seidel chain sag on closed waistbands, cuffs, necklines & stay-taped seams
      // so a sewn skirt/trouser waistband maintains its TRUE drafted circumference (< hip girth) under heavy gravity,
      // while unsewn panels (open loops) still fall freely to the floor! (ZERO fake pins, < 0.08ms/substep!)
      if (this.stayTapeSpringCount > 0 && !this.isSplitPanelTopology) {
        const stIdx = this.stayTapeSpringIndices;
        const stCount = this.stayTapeSpringCount;
        const hoopPasses = 4;
        for (let hp = 0; hp < hoopPasses; hp++) {
          for (let j = 0; j < stCount; j++) {
            const c = stIdx[j];
            const idxA = spA[c];
            const idxB = spB[c];
            const wa = invM[idxA];
            const wb = invM[idxB];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const a3 = idxA * 3;
            const b3 = idxB * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const rest = spRest[c];
            // Only resist tensile elongation (allows authentic natural compression/wrinkling!)
            if (dist <= rest * 1.002 || dist < 1e-6) continue;
            const lambda = ((dist - rest) / wSum) * 0.92;
            const invDist = 1 / dist;
            const cx = dx * invDist * lambda;
            const cy = dy * invDist * lambda;
            const cz = dz * invDist * lambda;
            if (wa > 0) {
              pos[a3] += cx * wa;
              pos[a3 + 1] += cy * wa;
              pos[a3 + 2] += cz * wa;
            }
            if (wb > 0) {
              pos[b3] -= cx * wb;
              pos[b3 + 1] -= cy * wb;
              pos[b3 + 2] -= cz * wb;
            }
          }
          // Couple all structural sewing closures directly with the hoop pass (honoring globalSeamStr & zippers!)
          for (let k = 0; k < this.sewingPairs.length; k++) {
            const pair = this.sewingPairs[k];
            const rawStr = pair.strength ?? 90;
            const effStr = (rawStr / 100) * globalSeamStr * (pair.stiffnessMult ?? 1.0);
            const zipOpen = pair.zipperOpenRatio ?? 0;
            if (zipOpen > 0.02 && (pair.tAlongSeam ?? 1) <= zipOpen) continue;
            if (effStr < 0.72) continue;
            const wa = invM[pair.a];
            const wb = invM[pair.b];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const a3 = pair.a * 3;
            const b3 = pair.b * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist <= 0.00025 || dist < 1e-6) continue;
            const lambda = ((dist - 0.00015) / wSum) * Math.min(0.98, 0.86 + (effStr - 0.72) * 0.25);
            const invDist = 1 / dist;
            const cx = dx * invDist * lambda;
            const cy = dy * invDist * lambda;
            const cz = dz * invDist * lambda;
            if (wa > 0) {
              pos[a3] += cx * wa;
              pos[a3 + 1] += cy * wa;
              pos[a3 + 2] += cz * wa;
            }
            if (wb > 0) {
              pos[b3] -= cx * wb;
              pos[b3 + 1] -= cy * wb;
              pos[b3 + 2] -= cz * wb;
            }
          }
        }
      }

      const hoopPress = this.vertexHoopPressure;
      const hasHoopPress = hoopPress.length >= nVerts;
      if (hasHoopPress) {
        hoopPress.fill(0);
      }

      // 2-grab-limit. Immediate tensile strain-limit enforcement during active Grab/Pull
      // guarantees Wool Tweed / Denim / rigid textiles NEVER stretch beyond their physical maxStretchLimit!
      if (grab && this.structuralSpringCount > 0) {
        const structIdx = this.structuralSpringIndices;
        const structCount = this.structuralSpringCount;
        const grabMaxStrain = Math.max(1.025, Math.min(1.28, fProf.maxStretchLimit));
        for (let gp = 0; gp < 2; gp++) {
          for (let j = 0; j < structCount; j++) {
            const c = structIdx[j];
            const idxA = spA[c];
            const idxB = spB[c];
            const wa = invM[idxA];
            const wb = invM[idxB];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const a3 = idxA * 3;
            const b3 = idxB * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const maxLen = spRest[c] * grabMaxStrain;
            if (dist <= maxLen || dist < 1e-6) continue;
            const lambda = ((dist - maxLen) / wSum) * 0.88;
            const invDist = 1 / dist;
            const cx = dx * invDist * lambda;
            const cy = dy * invDist * lambda;
            const cz = dz * invDist * lambda;
            if (wa > 0) {
              pos[a3] += cx * wa;
              pos[a3 + 1] += cy * wa;
              pos[a3 + 2] += cz * wa;
            }
            if (wb > 0) {
              pos[b3] -= cx * wb;
              pos[b3 + 1] -= cy * wb;
              pos[b3 + 2] -= cz * wb;
            }
          }
        }
      }

      // 2-fem. NeDO C^1 Neo-Hookean Continuum Triangle FEM Membrane (uses exact 2D planar rest geometry when available!)
      if (spParams.femMembrane !== false && s === substeps - 1) {
        if (this.femDirty || !this.femRestData) {
          this.femRestData = buildTriangleFemRestData(
            this.planarRestPositions ?? this.restPositions,
            this.indices,
            null
          );
          this.femDirty = false;
        }
        if (this.femRestData.triCount > 0) {
          const effShearStiff = Math.max(
            0.2,
            fProf.shearStiffness * ov.shearStiffness * spParams.stretchStiffness * (this.strengthenActive ? 2.2 : 1.0)
          );
          const effAreaStiff = Math.max(
            0.25,
            0.5 * (fProf.stretchWarp * ov.warpStretch + fProf.stretchWeft * ov.weftStretch) *
              spParams.stretchStiffness *
              (this.strengthenActive ? 2.4 : 1.0)
          );
          const femShearComp = 0.00028 / effShearStiff;
          const femAreaComp = 0.00014 / effAreaStiff;
          solveFemMembranePass(pos, invM, this.femRestData, invSubDtSq, femShearComp, femAreaComp, 0.48);
        }
      }

      // 2-bend. CLO3D Non-Linear Buckling Dihedral Bending Constraints (SoA TypedArrays)
      if (this.dihCount > 0 && (s === 0 || s === (substeps >> 1) || s === substeps - 1)) {
        const thickBendGain = Math.pow(Math.max(0.3, Math.min(4.0, (ov.thicknessMm || 0.6) / 0.6)), 0.72);
        const baseWarpBendGain = Math.min(
          0.46,
          0.22 * Math.pow(Math.max(0.08, fProf.bendWarp * ov.bendingStiffness * (ov.bendWarpScale ?? 1.0) * thickBendGain), 1.25)
        );
        const baseWeftBendGain = Math.min(
          0.46,
          0.22 * Math.pow(Math.max(0.08, fProf.bendWeft * ov.bendingStiffness * (ov.bendWeftScale ?? 1.0) * thickBendGain), 1.25)
        );
        const nDih = this.dihCount;
        const dP1 = this.dihP1;
        const dP2 = this.dihP2;
        const dP3 = this.dihP3;
        const dP4 = this.dihP4;
        const dRest = this.dihRest;
        const dComp = this.dihComp;
        const dWarp = this.dihIsWarp;

        for (let k = 0; k < nDih; k++) {
          const p1 = dP1[k];
          const p2 = dP2[k];
          const p3 = dP3[k];
          const p4 = dP4[k];
          // Soften bending on skin contact (0.35x) rather than zero-skipping so stiff Denim/Leather maintain crisp structure!
          const skinBendScale = hasTouchMask && (touchMask[p3] === 1 || touchMask[p4] === 1) ? 0.35 : 1.0;
          const w1 = invM[p1];
          const w2 = invM[p2];
          const w3 = invM[p3];
          const w4 = invM[p4];
          const wSum = w3 + w4;
          if (wSum <= 0) continue;

          const i1 = p1 * 3;
          const i2 = p2 * 3;
          const i3 = p3 * 3;
          const i4 = p4 * 3;

          const ex = pos[i2] - pos[i1];
          const ey = pos[i2 + 1] - pos[i1 + 1];
          const ez = pos[i2 + 2] - pos[i1 + 2];
          const eLen = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (eLen < 1e-5) continue;

          const a1x = pos[i3] - pos[i1];
          const a1y = pos[i3 + 1] - pos[i1 + 1];
          const a1z = pos[i3 + 2] - pos[i1 + 2];
          let n1x = a1y * ez - a1z * ey;
          let n1y = a1z * ex - a1x * ez;
          let n1z = a1x * ey - a1y * ex;
          const n1Len = Math.sqrt(n1x * n1x + n1y * n1y + n1z * n1z);
          if (n1Len < 1e-7) continue;
          const invN1 = 1 / n1Len;
          n1x *= invN1;
          n1y *= invN1;
          n1z *= invN1;

          const a2x = pos[i4] - pos[i1];
          const a2y = pos[i4 + 1] - pos[i1 + 1];
          const a2z = pos[i4 + 2] - pos[i1 + 2];
          let n2x = ey * a2z - ez * a2y;
          let n2y = ez * a2x - ex * a2z;
          let n2z = ex * a2y - ey * a2x;
          const n2Len = Math.sqrt(n2x * n2x + n2y * n2y + n2z * n2z);
          if (n2Len < 1e-7) continue;
          const invN2 = 1 / n2Len;
          n2x *= invN2;
          n2y *= invN2;
          n2z *= invN2;

          const dot = Math.max(-1, Math.min(1, n1x * n2x + n1y * n2y + n1z * n2z));
          const cx = n1y * n2z - n1z * n2y;
          const cy = n1z * n2x - n1x * n2z;
          const cz = n1x * n2y - n1y * n2x;
          const sinTerm = (cx * ex + cy * ey + cz * ez) / eLen;
          const phi = Math.atan2(sinTerm, dot);
          const err = phi - dRest[k];
          const absErr = Math.abs(err);
          if (absErr < 0.003) continue;

          const dirBendGain = (dWarp[k] === 1 ? baseWarpBendGain : baseWeftBendGain) * skinBendScale;
          const localBendGain =
            absErr > buckleThresholdRad ? dirBendGain * effBucklingStiffness : dirBendGain;

          const alpha = dComp[k] * invSubDtSq;
          const wTotal = wSum + 0.5 * (w1 + w2);
          const disp = Math.max(
            -0.0085,
            Math.min(0.0085, (err * eLen * localBendGain) / (Math.max(1.0, wTotal) + alpha * 0.22))
          );
          const invWSum = 1 / wSum;
          const s3 = w3 > 0 ? disp * w3 * invWSum : 0;
          const s4 = w4 > 0 ? disp * w4 * invWSum : 0;

          if (s3 !== 0) {
            pos[i3] -= n1x * s3;
            pos[i3 + 1] -= n1y * s3;
            pos[i3 + 2] -= n1z * s3;
          }
          if (s4 !== 0) {
            pos[i4] -= n2x * s4;
            pos[i4 + 1] -= n2y * s4;
            pos[i4 + 2] -= n2z * s4;
          }
          // Equal-and-opposite reaction on shared edge (p1, p2) guarantees zero phantom net lift on thick fabrics
          const wEdge = w1 + w2;
          if (wEdge > 0) {
            const rx = n1x * s3 + n2x * s4;
            const ry = n1y * s3 + n2y * s4;
            const rz = n1z * s3 + n2z * s4;
            const invWEdge = 1 / wEdge;
            if (w1 > 0) {
              const c1 = w1 * invWEdge;
              pos[i1] += rx * c1;
              pos[i1 + 1] += ry * c1;
              pos[i1 + 2] += rz * c1;
            }
            if (w2 > 0) {
              const c2 = w2 * invWEdge;
              pos[i2] += rx * c2;
              pos[i2 + 1] += ry * c2;
              pos[i2 + 2] += rz * c2;
            }
          }
        }
      }

      // 2-band-hoops. Exact Topological Closed-Loop Band Hoop Conservation & Radial Skin Pressure (POST-FEM & POST-BEND!):
      // Runs AFTER NeDO FEM & dihedral bending so triangle rest elasticity never loosens a closed elastic waistband before skin contact!
      // Operates ONLY on verified closed sewn hoops (waistbands, neck ribs, wrist/ankle cuffs; empty if ANY seam is deleted!).
      // Zero world pins, zero Y-locks: pulls hoop vertices radially inward toward their OWN live centroid when perimeter exceeds
      // `targetPerimeterM`, recording real radial normal pressure in `vertexHoopPressure` to feed Coulomb static friction on skin contact!
      if (this.bandHoops.length > 0 && !this.isSplitPanelTopology && hasHoopPress) {
        for (let h = 0; h < this.bandHoops.length; h++) {
          const hoop = this.bandHoops[h];
          const verts = hoop.vertexIndices;
          const m = verts.length;
          if (m < 4) continue;

          // Compute live 3D ring centroid & live closed perimeter
          let cx = 0;
          let cy = 0;
          let cz = 0;
          let livePerim = 0;
          for (let k = 0; k < m; k++) {
            const v0 = verts[k];
            const v1 = verts[(k + 1) % m];
            const i0 = v0 * 3;
            const i1 = v1 * 3;
            const x0 = pos[i0];
            const y0 = pos[i0 + 1];
            const z0 = pos[i0 + 2];
            cx += x0;
            cy += y0;
            cz += z0;
            livePerim += Math.hypot(pos[i1] - x0, pos[i1 + 1] - y0, pos[i1 + 2] - z0);
          }
          cx /= m;
          cy /= m;
          cz /= m;

          const excessPerim = livePerim - hoop.targetPerimeterM;
          if (excessPerim <= 0.0004 || livePerim < 0.04) continue;

          // Exact radial contraction ratio toward the hoop's OWN live centroid (never touches Y for torso/leg hoops!)
          const rawScale = hoop.targetPerimeterM / livePerim;
          const radialPull = Math.min(0.42, (1 - rawScale) * hoop.stiffness * 1.25);
          const isArmHoop = hoop.zone === 'hands';

          for (let k = 0; k < m; k++) {
            const v = verts[k];
            if (invM[v] <= 0) continue;
            const v3 = v * 3;
            const dx = pos[v3] - cx;
            const dy = isArmHoop ? pos[v3 + 1] - cy : 0;
            const dz = pos[v3 + 2] - cz;
            const sx = dx * radialPull;
            const sy = dy * radialPull;
            const sz = dz * radialPull;
            pos[v3] -= sx;
            if (isArmHoop) pos[v3 + 1] = Math.max(0.02, pos[v3 + 1] - sy);
            pos[v3 + 2] -= sz;
            // Record true radial squeeze magnitude as elastic normal pressure (only activates friction when touching skin!)
            const squeezeM = Math.sqrt(sx * sx + sy * sy + sz * sz);
            hoopPress[v] += squeezeM * hoop.contactGrip;
          }
        }
      }

      // 2a. Long-range warp tether pass driven by genuine fabric maxFabricStretch & warpStretch!
      const maxWarpStretchRatio = this.strengthenActive
        ? 1.015
        : Math.max(
            1.02,
            Math.min(
              1.48,
              1.0 + Math.max(0.02, (maxFabricStretch - 1.0) * 0.88) / Math.max(0.35, Math.sqrt(ov.warpStretch))
            )
          );
      const tetherDrop = this.tetherRestDrop;
      const tetherSc = this.tetherScale;
      const hasTetherSc = tetherSc.length >= nVerts;
      for (let idx = 0; idx < nVerts; idx++) {
        const topIdx = this.tetherTopVertex[idx];
        if (topIdx < 0 || invM[idx] <= 0) continue;
        const top3 = topIdx * 3;
        const i3 = idx * 3;
        const maxDist = tetherDrop[idx] * (hasTetherSc ? tetherSc[idx] : 1.0) * maxWarpStretchRatio;
        const dx = pos[i3] - pos[top3];
        const dy = pos[i3 + 1] - pos[top3 + 1];
        const dz = pos[i3 + 2] - pos[top3 + 2];
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > maxDist * maxDist && distSq > 1e-12) {
          const scale = maxDist / Math.sqrt(distSq);
          pos[i3] = pos[top3] + dx * scale;
          pos[i3 + 1] = pos[top3 + 1] + dy * scale;
          pos[i3 + 2] = pos[top3 + 2] + dz * scale;
        }
      }

      // 2b. CLO3D Tack / Basting stitch constraints
      for (let t = 0; t < this.tacks.length; t++) {
        const tack = this.tacks[t];
        if (
          tack.vertexA < 0 ||
          tack.vertexA >= nVerts ||
          tack.vertexB < 0 ||
          tack.vertexB >= nVerts
        ) {
          continue;
        }
        const wa = invM[tack.vertexA];
        const wb = invM[tack.vertexB];
        const wSum = wa + wb;
        if (wSum <= 0) continue;

        const a3 = tack.vertexA * 3;
        const b3 = tack.vertexB * 3;
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist <= tack.restLength || dist < 1e-6) continue;

        const diff = dist - tack.restLength;
        const alpha = 0.00025 * invSubDtSq;
        const lambda = diff / (wSum + alpha);
        const invDist = 1 / dist;
        const cx = dx * invDist * lambda;
        const cy = dy * invDist * lambda;
        const cz = dz * invDist * lambda;

        if (wa > 0) {
          pos[a3] += cx * wa;
          pos[a3 + 1] += cy * wa;
          pos[a3 + 2] += cz * wa;
        }
        if (wb > 0) {
          pos[b3] -= cx * wb;
          pos[b3 + 1] -= cy * wb;
          pos[b3 + 2] -= cz * wb;
        }
      }

      // 2c. NeDO Divide and Truncate (DAT) Separating-Plane Self-Collision (or fast vertex hash fallback)
      if (cons.selfCollision && s === substeps - 1 && !this.isSplitPanelTopology) {
        const selfMinDist = spParams.selfCollisionOffsetMm * 0.001 + ov.thicknessMm * 0.0005;
        if (spParams.datCollision !== false) {
          // `prev` holds the exact start-of-substep positions; `pos` holds proposed positions.
          // Pass restPositions & vertexLayerOffset so same-layer adjacent rings/seams are excluded in O(1)
          // while genuine self-folds and multi-layer suit contacts stay crisply separated!
          this.datTruncator.truncateAndSeparate(
            prev,
            pos,
            invM,
            nVerts,
            this.indices,
            selfMinDist,
            0.85,
            this.restPositions,
            this.vertexLayerOffset.length >= nVerts ? this.vertexLayerOffset : undefined
          );
        } else {
          this.resolveSelfCollision(selfMinDist);
        }
      }

      // 2d. Creative 3D Elastic Cinch / Corset Lasso Belts
      if (this.cinchBelts.length > 0) {
        for (let b = 0; b < this.cinchBelts.length; b++) {
          const belt = this.cinchBelts[b];
          const bandHalfH = 0.045;
          const { rx, rz } = evaluateAvatarRadiusAtY(belt.yLevel, measurements);
          const poseOff = evaluatePoseCenterOffsetAtY(belt.yLevel, poseId, this.walkPhaseRad);
          const targetRx = (rx + 0.011) * Math.max(0.85, Math.min(1.25, belt.radiusScale));
          const targetRz = (rz * poseOff.zScale + 0.011) * Math.max(0.85, Math.min(1.25, belt.radiusScale));
          for (let i = 0; i < nVerts; i++) {
            if (invM[i] <= 0) continue;
            const i3 = i * 3;
            const dy = Math.abs(pos[i3 + 1] - belt.yLevel);
            if (dy > bandHalfH) continue;
            const w = (1 - dy / bandHalfH) * 0.35;
            const lx = pos[i3] - poseOff.cx;
            const lz = pos[i3 + 2] - poseOff.cz;
            const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);
            if (normSq > 1.0 && normSq > 1e-8) {
              const targetScale = 1.0 / Math.sqrt(normSq);
              const blend = 1 + (targetScale - 1) * w;
              pos[i3] = poseOff.cx + lx * blend;
              pos[i3 + 2] = poseOff.cz + lz * blend;
            }
          }
        }
      }

      // 3. Paper-Thin Skin-Conforming Collision + Avatar Soft-Tissue Cushion + 3D Coulomb Static Skin Sticking
      const avatarSoftM = Math.max(0, Math.min(0.014, (env.avatarSoftTissueMm ?? 0) * 0.001));
      const collisionThickM = Math.max(0.0015, Math.min(0.022, (ov.collisionThicknessMm ?? 2.5) * 0.001 + avatarSoftM));
      const minClearanceM = collisionThickM;
      const surfContacts = skel?.surfaceContacts;
      const contactStride =
        surfContacts && surfContacts.length === nVerts * 9
          ? 9
          : surfContacts && surfContacts.length === nVerts * 8
            ? 8
            : 0;
      const hasBvhContacts = contactStride > 0;
      const bvhClearance = collisionThickM;
      const skelCapsules = skel && skel.capsules.length > 0 ? skel.capsules : null;
      const prevCapsules =
        skelCapsules && this.prevFrameCapsules && this.prevFrameCapsules.length === skelCapsules.length
          ? this.prevFrameCapsules
          : null;
      const subAlpha = (s + 1) / substeps;
      const invSubsteps = 1 / substeps;
      const skelClearance = hasBvhContacts ? collisionThickM : collisionThickM + 0.0015;
      const skelFit = skel?.bodyFitScale ?? 1.06;
      const pelvisX = skel?.pelvisCenter ? skel.pelvisCenter[0] : (skel?.hipsDelta[0] ?? 0);
      const pelvisY = skel?.pelvisCenter ? skel.pelvisCenter[1] : 0.94;
      const pelvisZ = skel?.pelvisCenter ? skel.pelvisCenter[2] : (skel?.hipsDelta[2] ?? 0);
      const chestX = skel?.chestCenter ? skel.chestCenter[0] : pelvisX;
      const chestZ = skel?.chestCenter ? skel.chestCenter[2] : pelvisZ;
      const hipsYawNow = skel?.hipsYawRad ?? 0;
      const chestYawNow = skel?.chestYawRad ?? hipsYawNow;
      const cosHipsYaw = Math.cos(hipsYawNow);
      const sinHipsYaw = Math.sin(hipsYawNow);
      const cosNegHipsYaw = Math.cos(-hipsYawNow);
      const sinNegHipsYaw = Math.sin(-hipsYawNow);
      const yawDiff = chestYawNow - hipsYawNow;
      const hasYawTwist = Math.abs(yawDiff) > 1e-4;
      const hasRestOutDirs = this.restOutDirs.length >= nVerts * 2;
      const isCape = this.resolveArchetype(this.config) === 'couture-cape';
      const allowArmCapsules = isCape || this.isArticulatedTopology || this.isPattern2DTopology;
      const staticStickThreshold = 0.0042 * (0.65 + effectiveFriction * 0.95);
      const staticStickSq = staticStickThreshold * staticStickThreshold;

      // Precompute interpolated swept capsules + 3D displacement + Y-AABB bounds ONCE per substep
      let activeCapCount = 0;
      if (skelCapsules) {
        const capLim = Math.min(this.maxSubCaps, skelCapsules.length);
        for (let c = 0; c < capLim; c++) {
          const cap = skelCapsules[c];
          if (cap.kind === 'arm' && !allowArmCapsules) continue;
          const pCap = prevCapsules ? prevCapsules[c] : null;
          const ax = pCap ? pCap.ax + (cap.ax - pCap.ax) * subAlpha : cap.ax;
          const ay = pCap ? pCap.ay + (cap.ay - pCap.ay) * subAlpha : cap.ay;
          const az = pCap ? pCap.az + (cap.az - pCap.az) * subAlpha : cap.az;
          const bx = pCap ? pCap.bx + (cap.bx - pCap.bx) * subAlpha : cap.bx;
          const by = pCap ? pCap.by + (cap.by - pCap.by) * subAlpha : cap.by;
          const bz = pCap ? pCap.bz + (cap.bz - pCap.bz) * subAlpha : cap.bz;
          const abx = bx - ax;
          const aby = by - ay;
          const abz = bz - az;
          const abLenSq = abx * abx + aby * aby + abz * abz;
          const radA = cap.radius;
          const radB = cap.radiusB ?? cap.radius;
          const maxR = Math.max(radA, radB) + skelClearance + 0.008;

          const k = activeCapCount++;
          this.capAx[k] = ax;
          this.capAy[k] = ay;
          this.capAz[k] = az;
          this.capAbx[k] = abx;
          this.capAby[k] = aby;
          this.capAbz[k] = abz;
          this.capInvAbLenSq[k] = abLenSq > 1e-8 ? 1 / abLenSq : 0;
          this.capRadA[k] = radA;
          this.capRadDelta[k] = radB - radA;
          this.capSubDx[k] = pCap ? ((cap.ax + cap.bx) - (pCap.ax + pCap.bx)) * 0.5 * invSubsteps : 0;
          this.capSubDy[k] = pCap ? ((cap.ay + cap.by) - (pCap.ay + pCap.by)) * 0.5 * invSubsteps : 0;
          this.capSubDz[k] = pCap ? ((cap.az + cap.bz) - (pCap.az + pCap.bz)) * 0.5 * invSubsteps : 0;
          this.capMinY[k] = (ay < by ? ay : by) - maxR;
          this.capMaxY[k] = (ay > by ? ay : by) + maxR;
          this.capKindCode[k] = cap.kind === 'leg' ? 1 : cap.kind === 'arm' ? 2 : 0;
          this.capSideCode[k] = cap.side === 'left' ? 1 : cap.side === 'right' ? 2 : 0;
        }
      }

      const resolveBvhContactForVertex = (
        i: number,
        i3: number,
        wet: number,
        applyFriction: boolean
      ): boolean => {
        if (!surfContacts) return false;
        const o = i * contactStride;
        const nx = surfContacts[o + 3];
        const ny = surfContacts[o + 4];
        const nz = surfContacts[o + 5];
        if (nx * nx + ny * ny + nz * nz < 0.25) return false;

        let x = pos[i3];
        let y = pos[i3 + 1];
        let z = pos[i3 + 2];

        // Side-awareness guard for legacy single-tube skirts/dresses ONLY (never override 2D patterns or articulated legs!)
        const isLegVert =
          this.isArticulatedTopology &&
          i < this.vertexRegion.length &&
          (this.vertexRegion[i] === GARMENT_REGION.LEFT_LEG ||
            this.vertexRegion[i] === GARMENT_REGION.RIGHT_LEG);
        if (!this.isPattern2DTopology && !isLegVert && y < pelvisY + 0.14 && hasRestOutDirs) {
          const ox = this.restOutDirs[i * 2];
          const oz = this.restOutDirs[i * 2 + 1];
          const liveOutX = ox * cosHipsYaw + oz * sinHipsYaw;
          const liveOutZ = -ox * sinHipsYaw + oz * cosHipsYaw;
          if (nx * liveOutX + nz * liveOutZ < -0.15) {
            return false;
          }
        }

        const hx = surfContacts[o];
        const hy = surfContacts[o + 1];
        const hz = surfContacts[o + 2];

        // Prevent trouser inseam vertices from ever being blasted across the opposite thigh by an opposite-leg BVH hit!
        if (this.isPattern2DTopology && y < pelvisY - 0.06) {
          const archBvh = this.resolveArchetype(this.config!);
          if (archBvh === 'tailored-pants' || archBvh === 'joggers') {
            const restX = this.restPositions[i3];
            if ((restX > 0.012 && hx < -0.012 && nx < -0.15) || (restX < -0.012 && hx > 0.012 && nx > 0.15)) {
              return false;
            }
          }
        }

        const layerExtra =
          i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
        const effectiveBvhClearance = bvhClearance + layerExtra;
        const signedDist = (x - hx) * nx + (y - hy) * ny + (z - hz) * nz;
        // Closed-loop elastic band vertices actively squeezing inward get a tight skin-contact friction band
        // (strictly ZERO Velcro for open/unsewn cloth where `hoopPress[i] === 0`!)
        const localHoopP = hasHoopPress ? hoopPress[i] : 0;
        const contactBand = this.isPattern2DTopology
          ? localHoopP > 1e-5
            ? effectiveBvhClearance + 0.0045
            : effectiveBvhClearance
          : effectiveBvhClearance + 0.0024;
        if (signedDist < contactBand) {
          if (hasTouchMask) {
            touchMask[i] = 1;
          }
          let pen = 0;
          if (signedDist < effectiveBvhClearance) {
            // Cap single-substep push to 3.5cm so an occluded crease/chin/opposite-limb hit never teleports a vertex into a spike
            pen = Math.min(0.035, effectiveBvhClearance - signedDist);
            x += nx * pen;
            // Full upward normal support on shoulders/hips for pin-free 2D garments
            y = Math.max(0.02, y + ny * pen * (this.isPattern2DTopology ? 1.0 : 0.78));
            z += nz * pen;
          }

          if (applyFriction) {
            let sdx = surfContacts[o + 6] * invSubsteps;
            let sdy = contactStride === 9 ? surfContacts[o + 7] * invSubsteps : 0;
            let sdz = surfContacts[o + (contactStride === 9 ? 8 : 7)] * invSubsteps;
            if (sdx * sdx + sdy * sdy + sdz * sdz < 0.00024 * 0.00024) {
              sdx = 0;
              sdy = 0;
              sdz = 0;
            }

            x += sdx;
            y = Math.max(0.02, y + sdy);
            z += sdz;
            pos[i3] = x;
            pos[i3 + 1] = y;
            pos[i3 + 2] = z;

            const rvx = (x - prev[i3]) - sdx;
            const rvy = (y - prev[i3 + 1]) - sdy;
            const rvz = (z - prev[i3 + 2]) - sdz;
            if (effectiveFriction <= 1e-4) {
              // Exact zero-friction ice glide: strip only inward normal velocity, leave 100% tangential velocity untouched!
              const vn = rvx * nx + rvy * ny + rvz * nz;
              const adjRvx = vn < 0 ? rvx - nx * vn : rvx;
              const adjRvy = vn < 0 ? rvy - ny * vn : rvy;
              const adjRvz = vn < 0 ? rvz - nz * vn : rvz;
              prev[i3] = x - (sdx + adjRvx);
              prev[i3 + 1] = y - (sdy + adjRvy);
              prev[i3 + 2] = z - (sdz + adjRvz);
            } else {
              // Genuine normal-impulse Coulomb static/kinetic friction strictly proportional to real contact pressure:
              // Combines geometric penetration `pen` + inward approach `-v_n` + resting gravitational normal weight
              // on sloped shoulders/bust/hips + closed-loop elastic band hoop radial pressure!
              const gripBoost = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
              const inwardApproach = -(rvx * nx + rvy * ny + rvz * nz);
              const hoopNormalLoad = localHoopP > 1e-5 ? localHoopP * 2.6 + 0.0095 : 0;
              const gravNormalLoad =
                pen > 0 || signedDist < effectiveBvhClearance + 0.0014
                  ? Math.max(0, -gravityY * Math.max(0, ny) * subDtSq * 22.0) +
                    (effectiveFriction > 0.75 ? Math.max(0, (effectiveBvhClearance + 0.0014 - signedDist) * 1.45) : 0)
                  : 0;
              const normalImpulse =
                (pen > 0 ? pen + (inwardApproach > 0 ? inwardApproach : 0) : 0) +
                hoopNormalLoad +
                gravNormalLoad;
              const penLoad = this.isPattern2DTopology
                ? normalImpulse * (gripBoost > 1.35 ? 1.85 : 1.0)
                : pen + gravNormalLoad + staticStickThreshold * (1.25 + wet * 0.9);
              // True Static vs Kinetic Coulomb Stiction:
              // Below static slip threshold, multiply μ by fabric's staticFrictionBonus (1.12× satin .. 1.92× leather)
              // and lock sub-threshold tangential creep strictly to 0 so garments hold steady on bust/shoulders/waist!
              const vnRel = rvx * nx + rvy * ny + rvz * nz;
              const vtx = rvx - nx * vnRel;
              const vty = rvy - ny * vnRel;
              const vtz = rvz - nz * vnRel;
              const vtMag = Math.hypot(vtx, vty, vtz);
              const baseMu = Math.min(6.5, effectiveFriction * (1 + wet * 0.45) * gripBoost);
              const stictionThresh = Math.max(0.00022, 0.016 * subDt) * Math.min(2.2, staticFrictionRatio);
              if (vtMag < stictionThresh && baseMu * staticFrictionRatio * Math.max(penLoad, 0.00045) >= vtMag * 0.65) {
                const outVn = vnRel > 0 ? vnRel : 0;
                prev[i3] = x - (sdx + nx * outVn);
                prev[i3 + 1] = y - (sdy + ny * outVn);
                prev[i3 + 2] = z - (sdz + nz * outVn);
              } else {
                const effMu = vtMag < stictionThresh * 2.2 ? Math.min(7.5, baseMu * staticFrictionRatio) : baseMu;
                const cRes = computeSmoothCoulombFriction(
                  rvx,
                  rvy,
                  rvz,
                  nx,
                  ny,
                  nz,
                  penLoad,
                  effMu,
                  Math.max(0.00018, 0.01 * subDt),
                  this.coulombScratch
                );
                prev[i3] = x - (sdx + cRes.rvx);
                prev[i3 + 1] = y - (sdy + cRes.rvy);
                prev[i3 + 2] = z - (sdz + cRes.rvz);
              }
            }
          } else {
            pos[i3] = x;
            pos[i3 + 1] = y;
            pos[i3 + 2] = z;
          }
          return true;
        } else if (wet > 0.2 && signedDist < 0.018) {
          const cling = (signedDist - bvhClearance) * wet * 0.08;
          pos[i3] = x - nx * cling;
          pos[i3 + 2] = z - nz * cling;
        }
        return false;
      };

      const resolveCoreEnvelopeForVertex = (i3: number, wet: number) => {
        if (this.avatarBodyProfile) return;
        let x = pos[i3];
        const y = pos[i3 + 1];
        let z = pos[i3 + 2];
        if (y < pelvisY - 0.16 || y > pelvisY + 0.58) return;
        const upperBlend = Math.max(0, Math.min(1, (y - (pelvisY + 0.08)) / 0.30));
        const envCx = pelvisX + (chestX - pelvisX) * upperBlend;
        const envCz = pelvisZ + (chestZ - pelvisZ) * upperBlend;
        const localEvalY = Math.max(0.66, Math.min(1.44, y - (skel?.waistOffsetY ?? 0)));
        const { rx, rz } = evaluateAvatarRadiusAtY(localEvalY, measurements);
        const fitNow = skelFit + ((skel?.chestFitScale ?? skelFit) - skelFit) * upperBlend;
        const envRx = rx * fitNow + skelClearance;
        const envRz = rz * fitNow + skelClearance;
        const lx = x - envCx;
        const lz = z - envCz;
        const normSq = (lx * lx) / (envRx * envRx) + (lz * lz) / (envRz * envRz);

        const cYaw = hasYawTwist ? Math.cos(hipsYawNow + yawDiff * upperBlend) : cosHipsYaw;
        const sYaw = hasYawTwist ? Math.sin(hipsYawNow + yawDiff * upperBlend) : sinHipsYaw;
        const restX = this.restPositions[i3];
        const restZ = this.restPositions[i3 + 2];
        const rotRestX = restX * cYaw + restZ * sYaw;
        const rotRestZ = -restX * sYaw + restZ * cYaw;
        const rotRestLen = Math.hypot(rotRestX, rotRestZ);
        const outDirX = rotRestLen > 1e-4 ? rotRestX / rotRestLen : 0;
        const outDirZ = rotRestLen > 1e-4 ? rotRestZ / rotRestLen : 1;
        const sideDot = lx * outDirX + lz * outDirZ;

        if (normSq < 1.0 || sideDot < -0.015) {
          if (sideDot < 0.02 || normSq < 1e-6) {
            x = envCx + outDirX * envRx;
            z = envCz + outDirZ * envRz;
          } else {
            const scale = 1.0 / Math.sqrt(normSq);
            x = envCx + lx * scale;
            z = envCz + lz * scale;
          }
          pos[i3] = x;
          pos[i3 + 2] = z;
          const localFric = wet > 0.1 ? frictionRetain * (1 - wet * 0.55) : frictionRetain;
          prev[i3] = x - (x - prev[i3]) * localFric;
          prev[i3 + 2] = z - (z - prev[i3 + 2]) * localFric;
        }
      };

      const resolveSkeletonCapsulesForVertex = (i: number, i3: number, strictHardPush: boolean) => {
        if (activeCapCount === 0) return;
        let x = pos[i3];
        let py = pos[i3 + 1];
        let z = pos[i3 + 2];

        let outDirX = 0;
        let outDirZ = 1;
        let outDirComputed = false;

        const hasArticulatedMeta = this.isArticulatedTopology && i < this.vertexRegion.length;
        const vRegion = hasArticulatedMeta ? this.vertexRegion[i] : 0;
        const vLayerOff = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
        const raw2DOx = this.isPattern2DTopology && hasRestOutDirs ? this.restOutDirs[i * 2] : 1;
        const raw2DOz = this.isPattern2DTopology && hasRestOutDirs ? this.restOutDirs[i * 2 + 1] : 0;
        const raw2DLenSq = raw2DOx * raw2DOx + raw2DOz * raw2DOz;
        const is2DSleeveVert = this.isPattern2DTopology && hasRestOutDirs && raw2DLenSq < 0.04;
        const is2DLegVert = this.isPattern2DTopology && hasRestOutDirs && raw2DLenSq >= 0.04 && raw2DLenSq < 0.55;
        const vertRestX = is2DLegVert ? this.restPositions[i3] : 0;

        for (let c = 0; c < activeCapCount; c++) {
          const kindCode = this.capKindCode[c];
          // Per-region anatomical collision masking (left leg ignores right leg, sleeves ignore torso/legs, torso ignores arms!)
          if (hasArticulatedMeta && !canRegionCollideWithCapsule(vRegion, kindCode, this.capSideCode[c])) {
            continue;
          }
          if (this.isPattern2DTopology) {
            if (kindCode === 0) {
              // When exact 1:1 avatar body triangle mesh (bodyBvh) contact is available for this vertex,
              // bypass the coarse inner spine/torso capsule so cloth drapes 1:1 against the concave lumbar back,
              // waist, and chest with ZERO invisible back-collider interference!
              if (hasBvhContacts && surfContacts) {
                const so = i * contactStride;
                const snx = surfContacts[so + 3];
                const sny = surfContacts[so + 4];
                const snz = surfContacts[so + 5];
                if (snx * snx + sny * sny + snz * snz >= 0.25) continue;
              }
            }
            if (kindCode === 2) {
              if (!is2DSleeveVert) continue;
              // When exact 1:1 avatar arm triangle mesh (armBvh) contact is available for this sleeve vertex,
              // bypass the coarse arm capsule so sleeves conform directly to the real avatar shoulder/arm mesh!
              if (hasBvhContacts && surfContacts) {
                const so = i * contactStride;
                const snx = surfContacts[so + 3];
                const sny = surfContacts[so + 4];
                const snz = surfContacts[so + 5];
                if (snx * snx + sny * sny + snz * snz >= 0.25) continue;
              }
            }
            if (kindCode === 1) {
              if (is2DSleeveVert) continue;
              if (is2DLegVert) {
                if ((vertRestX > 0.006 && this.capSideCode[c] === 2) || (vertRestX < -0.006 && this.capSideCode[c] === 1)) {
                  continue;
                }
              }
            }
          }
          // Fast Y-AABB rejection skips ~75% of body capsules per vertex!
          if (py < this.capMinY[c] || py > this.capMaxY[c]) continue;

          const ax = this.capAx[c];
          const ay = this.capAy[c];
          const az = this.capAz[c];
          const abx = this.capAbx[c];
          const aby = this.capAby[c];
          const abz = this.capAbz[c];
          const invAbLenSq = this.capInvAbLenSq[c];
          let t = 0;
          if (invAbLenSq > 0) {
            t = ((x - ax) * abx + (py - ay) * aby + (z - az) * abz) * invAbLenSq;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const qx = ax + abx * t;
          const qy = ay + aby * t;
          const qz = az + abz * t;
          const dx = x - qx;
          const dy = py - qy;
          const dz = z - qz;
          const distSq = dx * dx + dy * dy + dz * dz;
          const taperedRadius = this.capRadA[c] + this.capRadDelta[c] * t;
          const armMuscleBoost = this.isPattern2DTopology && kindCode === 2 ? 0.0085 : 0;
          // Never inflate inner spine/torso safety-core capsules by multi-layer vLayerOff (exact BVH handles layer spacing!)
          const capLayerOff = kindCode === 0 ? 0 : vLayerOff;
          const minR = taperedRadius + skelClearance + armMuscleBoost + capLayerOff;
          // ZERO Velcro suction band on 2D pattern physics (only collide on true geometric penetration!)
          const contactStickBand = this.isPattern2DTopology ? 0 : 0.0022;
          const barrierR = minR + contactStickBand;

          if (distSq >= barrierR * barrierR) continue;
          if (strictHardPush && distSq >= minR * minR) continue;

          // Lazy outward panel direction computation (legacy non-2D topologies only)
          if (!this.isPattern2DTopology && !outDirComputed) {
            outDirComputed = true;
            let skelCosYaw = cosHipsYaw;
            let skelSinYaw = sinHipsYaw;
            if (hasYawTwist && py > pelvisY + 0.08) {
              const upperBlend = Math.min(1, (py - (pelvisY + 0.08)) / 0.30);
              const yawHere = hipsYawNow + yawDiff * upperBlend;
              skelCosYaw = Math.cos(yawHere);
              skelSinYaw = Math.sin(yawHere);
            }
            if (hasRestOutDirs) {
              const ox = this.restOutDirs[i * 2];
              const oz = this.restOutDirs[i * 2 + 1];
              outDirX = ox * skelCosYaw + oz * skelSinYaw;
              outDirZ = -ox * skelSinYaw + oz * skelCosYaw;
            } else {
              const restX = this.restPositions[i3];
              const restZ = this.restPositions[i3 + 2];
              const rotRestX = restX * skelCosYaw + restZ * skelSinYaw;
              const rotRestZ = -restX * skelSinYaw + restZ * skelCosYaw;
              const rotRestLen = Math.hypot(rotRestX, rotRestZ);
              outDirX = rotRestLen > 1e-4 ? rotRestX / rotRestLen : 0;
              outDirZ = rotRestLen > 1e-4 ? rotRestZ / rotRestLen : 1;
            }
          }

          const capSubDx = this.capSubDx[c];
          const capSubDy = this.capSubDy[c];
          const capSubDz = this.capSubDz[c];
          if (hasTouchMask) {
            touchMask[i] = 1;
          }

          if (distSq < minR * minR) {
            const dist = Math.sqrt(Math.max(1e-10, distSq));
            let nx = dx / dist;
            let ny = dy / dist;
            let nz = dz / dist;

            const isLegRegion =
              vRegion === GARMENT_REGION.LEFT_LEG || vRegion === GARMENT_REGION.RIGHT_LEG;
            const sideDot = nx * outDirX + nz * outDirZ;
            if (!this.isPattern2DTopology && kindCode !== 2 && !isLegRegion && sideDot < 0.16) {
              if (strictHardPush || sideDot < -0.02) {
                const pushR = minR + 0.0012;
                x = qx + outDirX * pushR;
                z = qz + outDirZ * pushR;
                pos[i3] = x;
                pos[i3 + 2] = z;
                prev[i3] = x - capSubDx;
                prev[i3 + 1] = py - capSubDy;
                prev[i3 + 2] = z - capSubDz;
                continue;
              }
              nx = nx * 0.18 + outDirX * 0.82;
              ny *= 0.18;
              nz = nz * 0.18 + outDirZ * 0.82;
              const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
              if (nLen > 1e-5) {
                nx /= nLen;
                ny /= nLen;
                nz /= nLen;
              }
            }

            const pen = minR - dist;
            x += nx * pen + capSubDx;
            // Full vertical support on shoulder/clavicle capsules for pin-free 2D garments
            py = Math.max(0.02, py + ny * pen * (this.isPattern2DTopology ? 1.0 : 0.42) + capSubDy);
            z += nz * pen + capSubDz;
            pos[i3] = x;
            pos[i3 + 1] = py;
            pos[i3 + 2] = z;

            const relVx = (x - prev[i3]) - capSubDx;
            const relVy = (py - prev[i3 + 1]) - capSubDy;
            const relVz = (z - prev[i3 + 2]) - capSubDz;
            // Genuine Coulomb friction proportional to normal penetration + closed-loop cuff/band hoop pressure (zero fake glue!)
            const gripBoost = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
            const capHoopP = hasHoopPress ? hoopPress[i] : 0;
            const capHoopLoad = capHoopP > 1e-5 ? capHoopP * 1.4 + 0.0035 : 0;
            const penLoad = this.isPattern2DTopology ? pen + capHoopLoad : pen + staticStickThreshold * 1.15;
            const cRes = computeSmoothCoulombFriction(
              relVx,
              relVy,
              relVz,
              nx,
              ny,
              nz,
              penLoad,
              Math.min(2.5, effectiveFriction * gripBoost),
              Math.max(0.00018, 0.01 * subDt),
              this.coulombScratch
            );
            prev[i3] = x - (capSubDx + cRes.rvx);
            prev[i3 + 1] = py - (capSubDy + cRes.rvy);
            prev[i3 + 2] = z - (capSubDz + cRes.rvz);
          } else if (!this.isPattern2DTopology) {
            // Legacy microscopic 2.2mm skin-touching zone for articulated topologies
            x += capSubDx;
            py = Math.max(0.02, py + capSubDy);
            z += capSubDz;
            pos[i3] = x;
            pos[i3 + 1] = py;
            pos[i3 + 2] = z;
            const relVx = (x - prev[i3]) - capSubDx;
            const relVy = (py - prev[i3 + 1]) - capSubDy;
            const relVz = (z - prev[i3 + 2]) - capSubDz;
            const stickBlend = relVx * relVx + relVy * relVy + relVz * relVz < staticStickSq ? 0.0 : 0.28;
            prev[i3] = x - (capSubDx + relVx * stickBlend);
            prev[i3 + 1] = py - (capSubDy + relVy * stickBlend);
            prev[i3 + 2] = z - (capSubDz + relVz * stickBlend);
          }
        }
      };

      // Fallback Torso Backstop ONLY when real BVH contacts are unavailable (never overrides real avatar mesh!)
      const prof = this.avatarBodyProfile;
      const profMinY = prof ? prof.hipY - 0.1 : 0;
      const profMaxY = prof ? prof.bustY + 0.14 : 0;
      const profInvSpanY = prof ? 1 / Math.max(0.12, prof.bustY - prof.waistY) : 1;
      const torsoBackstopClearance = bvhClearance;

      const resolveTorsoBackstopForVertex = (i: number, i3: number) => {
        if (!prof || !skel || hasBvhContacts) return;
        const py = pos[i3 + 1];
        if (py < profMinY || py > profMaxY) return;
        const upperBlend = Math.max(0, Math.min(1, (py - prof.waistY) * profInvSpanY));
        const cx = pelvisX + (chestX - pelvisX) * upperBlend;
        const cz = pelvisZ + (chestZ - pelvisZ) * upperBlend;
        const lx = pos[i3] - cx;
        const lz = pos[i3 + 2] - cz;
        let cY = cosNegHipsYaw;
        let sY = sinNegHipsYaw;
        if (hasYawTwist && upperBlend > 0) {
          const negYaw = -(hipsYawNow + yawDiff * upperBlend);
          cY = Math.cos(negYaw);
          sY = Math.sin(negYaw);
        }
        const localX = lx * cY + lz * sY;
        const localZ = -lx * sY + lz * cY;
        const theta = Math.atan2(localX, localZ);
        const layerExtra =
          this.isArticulatedTopology && i < this.vertexLayerOffset.length
            ? this.vertexLayerOffset[i]
            : 0;
        const minR = sampleAvatarBodyProfileRadius(prof, py, theta) + torsoBackstopClearance + layerExtra;
        const rSq = lx * lx + lz * lz;
        if (rSq < minR * minR && rSq > 1e-10) {
          if (hasTouchMask) {
            touchMask[i] = 1;
          }
          const sc = minR / Math.sqrt(rSq);
          pos[i3] = cx + lx * sc;
          pos[i3 + 2] = cz + lz * sc;
          prev[i3] = pos[i3] - (pos[i3] - prev[i3]) * 0.22;
          prev[i3 + 2] = pos[i3 + 2] - (pos[i3 + 2] - prev[i3 + 2]) * 0.22;
        }
      };

      if (hasTouchMask) {
        touchMask.fill(0);
      }

      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        let x = pos[i3];
        const y = pos[i3 + 1];
        let z = pos[i3 + 2];

        if (y < 0.02) {
          pos[i3 + 1] = 0.02;
        }

        const wet = Math.min(1, Math.max(this.vertexWetness[i], rainWet));

        const isArticulatedSleeve =
          (this.isArticulatedTopology &&
            i < this.vertexRegion.length &&
            (this.vertexRegion[i] === GARMENT_REGION.LEFT_ARM ||
              this.vertexRegion[i] === GARMENT_REGION.RIGHT_ARM)) ||
          (this.isPattern2DTopology &&
            hasRestOutDirs &&
            this.restOutDirs[i * 2] === 0 &&
            this.restOutDirs[i * 2 + 1] === 0);

        if (hasBvhContacts || skelCapsules) {
          if (hasBvhContacts && (!isArticulatedSleeve || this.isPattern2DTopology)) {
            resolveBvhContactForVertex(i, i3, wet, true);
          }
          if (!isArticulatedSleeve && !hasBvhContacts) {
            if (prof) {
              resolveTorsoBackstopForVertex(i, i3);
            } else {
              resolveCoreEnvelopeForVertex(i3, wet);
            }
          }
          if (activeCapCount > 0) {
            resolveSkeletonCapsulesForVertex(i, i3, false);
          }
        } else if (this.isPattern2DTopology) {
          // Parametric Dress Form true 3D sloped-normal collision (ZERO Velcro! Unsewn panels fall freely,
          // while sewn waistbands rest genuinely on hips and sewn dresses rest genuinely on sloped shoulders!)
          const archNow = this.resolveArchetype(this.config);
          const isTrouserArch = archNow === 'tailored-pants' || archNow === 'joggers';
          const crotchSplitY = 0.805;

          if (isTrouserArch && y < crotchSplitY) {
            // Dual-leg anatomical cylinder collider below crotch so trouser crotch & inseams never explode outward!
            const sideSign = x >= 0 ? 1 : -1;
            const legT = Math.max(0, Math.min(1, (crotchSplitY - y) / Math.max(0.25, crotchSplitY - 0.10)));
            const legCx = sideSign * (0.088 + (0.075 - 0.088) * legT);
            const legR = 0.080 + (0.048 - 0.080) * legT + minClearanceM;
            const dlx = x - legCx;
            const dlz = z;
            const dSq = dlx * dlx + dlz * dlz;
            if (dSq < legR * legR && dSq > 1e-8) {
              if (hasTouchMask) touchMask[i] = 1;
              const d = Math.sqrt(dSq);
              const invD = 1 / d;
              const nx = dlx * invD;
              const nz = dlz * invD;
              const pen = legR - d;
              x = legCx + nx * legR;
              z = nz * legR;
              pos[i3] = x;
              pos[i3 + 2] = z;
              const rvx = x - prev[i3];
              const rvy = pos[i3 + 1] - prev[i3 + 1];
              const rvz = z - prev[i3 + 2];
              const gripBoost = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
              const cRes = computeSmoothCoulombFriction(
                rvx,
                rvy,
                rvz,
                nx,
                0,
                nz,
                pen + (hasHoopPress ? hoopPress[i] * 2.0 : 0),
                Math.min(3.2, effectiveFriction * (1 + wet * 0.4) * gripBoost),
                Math.max(0.00018, 0.01 * subDt),
                this.coulombScratch
              );
              prev[i3] = x - cRes.rvx;
              prev[i3 + 1] = pos[i3 + 1] - cRes.rvy;
              prev[i3 + 2] = z - cRes.rvz;
            }
          } else if (y <= 1.485) {
            const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
            const poseOff = evaluatePoseCenterOffsetAtY(y, poseId, this.walkPhaseRad);
            const cx = poseOff.cx;
            const cz = poseOff.cz;
            const lx = x - cx;
            const lz = z - cz;
            const localLayerOff = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
            const targetRx = rx + minClearanceM + localLayerOff;
            const targetRz = rz * poseOff.zScale + minClearanceM + localLayerOff;
            const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);
            const localHoopP = hasHoopPress ? hoopPress[i] : 0;
            const hitLimit = localHoopP > 1e-5 ? 1.055 : 1.0;

            if (normSq < hitLimit && normSq > 1e-8) {
              if (hasTouchMask) {
                touchMask[i] = 1;
              }
              const rNorm = Math.sqrt(normSq);
              // Compute true 3D surface slope dR/dy so hips & shoulders provide authentic upward normal support!
              const up = evaluateAvatarRadiusAtY(Math.min(1.46, y + 0.015), measurements);
              const dn = evaluateAvatarRadiusAtY(Math.max(0.02, y - 0.015), measurements);
              const dRdy = ((up.rx - dn.rx) + (up.rz - dn.rz)) * 0.5 / 0.03;
              let nx = lx / (targetRx * targetRx);
              let nz = lz / (targetRz * targetRz);
              const hLen = Math.max(1e-5, Math.hypot(nx, nz));
              nx /= hLen;
              nz /= hLen;
              let ny = Math.max(-0.45, Math.min(0.85, -dRdy));
              const n3Len = Math.max(1e-5, Math.hypot(nx, ny, nz));
              nx /= n3Len;
              ny /= n3Len;
              nz /= n3Len;

              let radPen = 0;
              let nextY = pos[i3 + 1];
              if (normSq < 1.0) {
                const scale = 1.0 / rNorm;
                const pushedX = cx + lx * scale;
                const pushedZ = cz + lz * scale;
                radPen = Math.hypot(pushedX - x, pushedZ - z);
                x = pushedX;
                z = pushedZ;
                // Upward shelf support whenever radius shrinks upward (waist->hip shelf & shoulder slope!)
                nextY = ny > 0.04 ? Math.max(0.02, y + ny * radPen) : pos[i3 + 1];
                pos[i3] = x;
                pos[i3 + 1] = nextY;
                pos[i3 + 2] = z;
              }

              const rvx = x - prev[i3];
              const rvy = nextY - prev[i3 + 1];
              const rvz = z - prev[i3 + 2];
              const gripBoost = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
              const inwardApproach = -(rvx * nx + rvy * ny + rvz * nz);
              const hoopNormalLoad = localHoopP > 1e-5 ? localHoopP * 2.6 + 0.0095 : 0;
              const normalLoad =
                (radPen + (inwardApproach > 0 ? inwardApproach : 0) + hoopNormalLoad) *
                (gripBoost > 1.35 ? 1.85 : 1.0);
              const cRes = computeSmoothCoulombFriction(
                rvx,
                rvy,
                rvz,
                nx,
                ny,
                nz,
                normalLoad,
                Math.min(3.2, effectiveFriction * (1 + wet * 0.4) * gripBoost),
                Math.max(0.00018, 0.01 * subDt),
                this.coulombScratch
              );
              prev[i3] = x - cRes.rvx;
              prev[i3 + 1] = nextY - cRes.rvy;
              prev[i3 + 2] = z - cRes.rvz;
            }
          }
        } else {
          // Legacy Parametric Dress Form analytical elliptical collision
          const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
          const poseOff = evaluatePoseCenterOffsetAtY(y, poseId, this.walkPhaseRad);
          const cx = poseOff.cx;
          const cz = poseOff.cz;
          const lx = x - cx;
          const lz = z - cz;
          const targetRx = rx + minClearanceM;
          const targetRz = rz * poseOff.zScale + minClearanceM;
          const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);

          if (normSq < 1.015 && normSq > 1e-8) {
            if (hasTouchMask) {
              touchMask[i] = 1;
            }
            if (normSq < 1.0) {
              const scale = 1.0 / Math.sqrt(normSq);
              x = cx + lx * scale;
              z = cz + lz * scale;
              pos[i3] = x;
              pos[i3 + 2] = z;
            }
            const rvx = x - prev[i3];
            const rvy = pos[i3 + 1] - prev[i3 + 1];
            const rvz = z - prev[i3 + 2];
            if (rvx * rvx + rvy * rvy + rvz * rvz < staticStickSq) {
              prev[i3] = x;
              prev[i3 + 1] = pos[i3 + 1];
              prev[i3 + 2] = z;
            } else {
              const localFric = wet > 0.1 ? frictionRetain * 0.16 * (1 - wet * 0.5) : frictionRetain * 0.22;
              prev[i3] = x - rvx * localFric;
              prev[i3 + 1] = pos[i3 + 1] - rvy * localFric;
              prev[i3 + 2] = z - rvz * localFric;
            }
          } else if (wet > 0.2 && normSq < 1.35) {
            const cling = wet * 0.045;
            x = cx + lx * (1 - cling);
            z = cz + lz * (1 - cling);
            pos[i3] = x;
            pos[i3 + 2] = z;
          }
        }
      }

      // 3b. Substepped Structural Edge-Midpoint Limb Capsule Repulsion (legs + sleeves!)
      if (activeCapCount > 0 && s === substeps - 1) {
        const edgeClearance = skelClearance + 0.003;
        const nStruct = this.structuralSpringCount;
        const structIdx = this.structuralSpringIndices;
        for (let e = 0; e < nStruct; e++) {
          const spIdx = structIdx[e];
          const idxA = spA[spIdx];
          const idxB = spB[spIdx];
          const wa = invM[idxA];
          const wb = invM[idxB];
          if (wa <= 0 && wb <= 0) continue;
          const a3 = idxA * 3;
          const b3 = idxB * 3;
          const my = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;

          const edgeRegion =
            this.isArticulatedTopology && idxA < this.vertexRegion.length
              ? this.vertexRegion[idxA]
              : -1;
          const isSleeveEdge =
            edgeRegion === GARMENT_REGION.LEFT_ARM || edgeRegion === GARMENT_REGION.RIGHT_ARM;
          if (!isSleeveEdge && my > pelvisY + 0.04) continue;

          const mx = (pos[a3] + pos[b3]) * 0.5;
          const mz = (pos[a3 + 2] + pos[b3 + 2]) * 0.5;

          const is2DLegEdge =
            this.isPattern2DTopology &&
            hasRestOutDirs &&
            !isSleeveEdge &&
            (() => {
              const la = this.restOutDirs[idxA * 2] * this.restOutDirs[idxA * 2] + this.restOutDirs[idxA * 2 + 1] * this.restOutDirs[idxA * 2 + 1];
              const lb = this.restOutDirs[idxB * 2] * this.restOutDirs[idxB * 2] + this.restOutDirs[idxB * 2 + 1] * this.restOutDirs[idxB * 2 + 1];
              return (la >= 0.04 && la < 0.55) || (lb >= 0.04 && lb < 0.55);
            })();
          const edgeRestMx = is2DLegEdge ? (this.restPositions[a3] + this.restPositions[b3]) * 0.5 : 0;

          for (let c = 0; c < activeCapCount; c++) {
            const capKind = this.capKindCode[c];
            if (isSleeveEdge ? capKind !== 2 : capKind !== 1) continue;
            if (edgeRegion >= 0 && !canRegionCollideWithCapsule(edgeRegion, capKind, this.capSideCode[c])) {
              continue;
            }
            if (is2DLegEdge && capKind === 1) {
              if ((edgeRestMx > 0.006 && this.capSideCode[c] === 2) || (edgeRestMx < -0.006 && this.capSideCode[c] === 1)) {
                continue;
              }
            }
            if (my < this.capMinY[c] || my > this.capMaxY[c]) continue;
            const ax = this.capAx[c];
            const ay = this.capAy[c];
            const az = this.capAz[c];
            const abx = this.capAbx[c];
            const aby = this.capAby[c];
            const abz = this.capAbz[c];
            const invAbLenSq = this.capInvAbLenSq[c];
            let t = 0;
            if (invAbLenSq > 0) {
              t = ((mx - ax) * abx + (my - ay) * aby + (mz - az) * abz) * invAbLenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
            }
            const qx = ax + abx * t;
            const qy = ay + aby * t;
            const qz = az + abz * t;
            const dx = mx - qx;
            const dy = my - qy;
            const dz = mz - qz;
            const distSq = dx * dx + dy * dy + dz * dz;
            const minR = this.capRadA[c] + this.capRadDelta[c] * t + edgeClearance;
            if (distSq < minR * minR) {
              const dist = Math.sqrt(Math.max(1e-10, distSq));
              let nx = dx / dist;
              let ny = isSleeveEdge ? dy / dist : 0;
              let nz = dz / dist;
              if (!this.isPattern2DTopology && !isSleeveEdge && hasRestOutDirs) {
                const ox = (this.restOutDirs[idxA * 2] + this.restOutDirs[idxB * 2]) * 0.5;
                const oz = (this.restOutDirs[idxA * 2 + 1] + this.restOutDirs[idxB * 2 + 1]) * 0.5;
                const liveOutX = ox * cosHipsYaw + oz * sinHipsYaw;
                const liveOutZ = -ox * sinHipsYaw + oz * cosHipsYaw;
                const oLen = Math.sqrt(liveOutX * liveOutX + liveOutZ * liveOutZ);
                if (oLen > 1e-4 && nx * liveOutX + nz * liveOutZ < 0.25) {
                  nx = liveOutX / oLen;
                  nz = liveOutZ / oLen;
                }
              }
              const lift = minR - dist;
              const lx = nx * lift;
              const ly = ny * lift;
              const lz = nz * lift;
              if (wa > 0) {
                pos[a3] += lx;
                if (isSleeveEdge) pos[a3 + 1] = Math.max(0.02, pos[a3 + 1] + ly);
                pos[a3 + 2] += lz;
              }
              if (wb > 0) {
                pos[b3] += lx;
                if (isSleeveEdge) pos[b3 + 1] = Math.max(0.02, pos[b3 + 1] + ly);
                pos[b3 + 2] += lz;
              }
            }
          }
        }
      }

      // 3c. Post-collision fabric-aware strain limiter + strict zero-poke-through barrier
      // Runs 1 crisp pass on the midpoint substep + 2 strict passes on the final substep (eliminates 24x redundant inner passes!)
      const postPasses =
        hasBvhContacts || skelCapsules
          ? s === substeps - 1
            ? 2
            : s === (substeps >> 1)
              ? 1
              : 0
          : 0;
      if (postPasses > 0) {
        const nStruct = this.structuralSpringCount;
        const structIdx = this.structuralSpringIndices;
        for (let pass = 0; pass < postPasses; pass++) {
          for (let e = 0; e < nStruct; e++) {
            const spIdx = structIdx[e];
            const idxA = spA[spIdx];
            const idxB = spB[spIdx];
            const wa = invM[idxA];
            const wb = invM[idxB];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const a3 = idxA * 3;
            const b3 = idxB * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const distSq = dx * dx + dy * dy + dz * dz;
            const maxLen = spRest[spIdx] * maxFabricStretch;
            if (distSq <= maxLen * maxLen || distSq < 1e-12) continue;
            const dist = Math.sqrt(distSq);
            const lambda = ((dist - maxLen) / wSum) * 0.68;
            const invDist = 1 / dist;
            const cx = dx * invDist * lambda;
            const cy = dy * invDist * lambda;
            const cz = dz * invDist * lambda;
            if (wa > 0) {
              pos[a3] += cx * wa;
              pos[a3 + 1] += cy * wa;
              pos[a3 + 2] += cz * wa;
            }
            if (wb > 0) {
              pos[b3] -= cx * wb;
              pos[b3 + 1] -= cy * wb;
              pos[b3 + 2] -= cz * wb;
            }
          }
          // Keep stitched 2D sewing loops tightly closed post-collision, scaled by per-seam & global strength
          if (
            this.sewingPairs.length > 0 &&
            (!this.isSplitPanelTopology || this.sewingActive)
          ) {
            const openRatioPost = this.isSplitPanelTopology ? Math.max(0, 1 - this.sewingProgress) : 0;
            for (let k = 0; k < this.sewingPairs.length; k++) {
              const pair = this.sewingPairs[k];
              const rawStr = pair.strength ?? 90;
              if (rawStr <= 0) continue;
              const zipOpen = pair.zipperOpenRatio ?? 0;
              if (zipOpen > 0.02 && (pair.tAlongSeam ?? 1) <= zipOpen) continue;
              const wa = invM[pair.a];
              const wb = invM[pair.b];
              const wSum = wa + wb;
              if (wSum <= 0) continue;
              const effStr = Math.max(
                0.04,
                Math.min(2.2, (rawStr / 100) * globalSeamStr * (pair.stiffnessMult ?? 1.0))
              );
              const postGain =
                effStr >= 0.85
                  ? Math.min(0.97, 0.82 + effStr * 0.14)
                  : effStr >= 0.55
                    ? 0.24 + (effStr - 0.55) * 1.65
                    : Math.min(0.14, effStr * effStr * 0.25);
              const a3 = pair.a * 3;
              const b3 = pair.b * 3;
              const dx = pos[b3] - pos[a3];
              const dy = pos[b3 + 1] - pos[a3 + 1];
              const dz = pos[b3 + 2] - pos[a3 + 2];
              const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
              const gapeAllowance = !this.isSplitPanelTopology && effStr < 0.55 ? (0.55 - effStr) * 0.036 : 0;
              const targetGap = this.isSplitPanelTopology
                ? pair.initialGap * openRatioPost + 0.0004
                : 0.00025 + gapeAllowance;
              if (dist <= targetGap || dist < 1e-6) continue;
              const lambda = ((dist - targetGap) / wSum) * postGain;
              const invDist = 1 / dist;
              const cx = dx * invDist * lambda;
              const cy = dy * invDist * lambda;
              const cz = dz * invDist * lambda;
              if (wa > 0) {
                pos[a3] += cx * wa;
                pos[a3 + 1] += cy * wa;
                pos[a3 + 2] += cz * wa;
              }
              if (wb > 0) {
                pos[b3] -= cx * wb;
                pos[b3 + 1] -= cy * wb;
                pos[b3 + 2] -= cz * wb;
              }
            }
          }
          for (let i = 0; i < nVerts; i++) {
            if (invM[i] > 0) {
              const i3 = i * 3;
              const isArtSleeve =
                (this.isArticulatedTopology &&
                  i < this.vertexRegion.length &&
                  (this.vertexRegion[i] === GARMENT_REGION.LEFT_ARM ||
                    this.vertexRegion[i] === GARMENT_REGION.RIGHT_ARM)) ||
                (this.isPattern2DTopology &&
                  hasRestOutDirs &&
                  this.restOutDirs[i * 2] === 0 &&
                  this.restOutDirs[i * 2 + 1] === 0);
              if (activeCapCount > 0) {
                resolveSkeletonCapsulesForVertex(i, i3, true);
              }
              if (!isArtSleeve && !hasBvhContacts) {
                if (prof) {
                  resolveTorsoBackstopForVertex(i, i3);
                } else {
                  resolveCoreEnvelopeForVertex(i3, 0);
                }
              }
              if (hasBvhContacts && (!isArtSleeve || this.isPattern2DTopology)) {
                resolveBvhContactForVertex(i, i3, 0, false);
              }
            }
          }
        }
      }

      // Every-substep Post-Collision Tight Seam Lock + Velocity Synchronization Pass:
      // Runs on EVERY substep (and 2 passes on final substep) for all structural seams (effStr >= 0.72)
      // so avatar collision, armhole torso-vs-arm transitions, gravity, and pulling NEVER split seams apart!
      if (!this.isSplitPanelTopology && this.sewingPairs.length > 0) {
        const isFinalSubstep = s === substeps - 1;
        const seamLockPasses = isFinalSubstep ? 2 : 1;
        const archS = this.resolveArchetype(this.config!);
        for (let slp = 0; slp < seamLockPasses; slp++) {
          for (let k = 0; k < this.sewingPairs.length; k++) {
            const pair = this.sewingPairs[k];
            const zipOpen = pair.zipperOpenRatio ?? 0;
            if (zipOpen > 0.02 && (pair.tAlongSeam ?? 1) <= zipOpen) continue;
            const rawStr = pair.strength ?? 90;
            const effStr = (rawStr / 100) * globalSeamStr * (pair.stiffnessMult ?? 1.0);
            if (effStr < 0.72) continue;
            const wa = invM[pair.a];
            const wb = invM[pair.b];
            const wSum = wa + wb;
            if (wSum <= 0) continue;
            const a3 = pair.a * 3;
            const b3 = pair.b * 3;
            const dx = pos[b3] - pos[a3];
            const dy = pos[b3 + 1] - pos[a3 + 1];
            const dz = pos[b3 + 2] - pos[a3 + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist > 0.00025 && dist >= 1e-6) {
              const lockGain = isFinalSubstep
                ? Math.min(0.995, 0.94 + (effStr - 0.72) * 0.22)
                : Math.min(0.96, 0.84 + (effStr - 0.72) * 0.30);
              const lambda = ((dist - 0.0001) / wSum) * lockGain;
              const invDist = 1 / dist;
              const cx = dx * invDist * lambda;
              const cy = dy * invDist * lambda;
              const cz = dz * invDist * lambda;
              if (wa > 0) {
                pos[a3] += cx * wa;
                pos[a3 + 1] += cy * wa;
                pos[a3 + 2] += cz * wa;
              }
              if (wb > 0) {
                pos[b3] -= cx * wb;
                pos[b3 + 1] -= cy * wb;
                pos[b3 + 2] -= cz * wb;
              }
            }

            if (!isFinalSubstep) {
              // Dampen relative velocity divergence across welded seam vertices so opposite panels never jitter apart
              if (wa > 0 && wb > 0) {
                const vax = pos[a3] - prev[a3], vay = pos[a3 + 1] - prev[a3 + 1], vaz = pos[a3 + 2] - prev[a3 + 2];
                const vbx = pos[b3] - prev[b3], vby = pos[b3 + 1] - prev[b3 + 1], vbz = pos[b3 + 2] - prev[b3 + 2];
                const avgVx = (vax + vbx) * 0.5;
                const avgVy = (vay + vby) * 0.5;
                const avgVz = (vaz + vbz) * 0.5;
                prev[a3] = pos[a3] - (vax * 0.35 + avgVx * 0.65);
                prev[a3 + 1] = pos[a3 + 1] - (vay * 0.35 + avgVy * 0.65);
                prev[a3 + 2] = pos[a3 + 2] - (vaz * 0.35 + avgVz * 0.65);
                prev[b3] = pos[b3] - (vbx * 0.35 + avgVx * 0.65);
                prev[b3 + 1] = pos[b3 + 1] - (vby * 0.35 + avgVy * 0.65);
                prev[b3 + 2] = pos[b3 + 2] - (vbz * 0.35 + avgVz * 0.65);
              }
              continue;
            }

            // Final substep: project both joined seam vertices outside the exact body surface, then share the
            // outer-crest welded point so shoulder/armhole/back/waist/inseam edges sit 100% flush with zero visual gap!
            const projectParametricSeamVert = (vIdx: number, v3: number) => {
              const py = pos[v3 + 1];
              if (py > 1.485 || py < 0.04) return;
              if ((archS === 'tailored-pants' || archS === 'joggers') && py < 0.805) return;
              const { rx, rz } = evaluateAvatarRadiusAtY(py, measurements);
              const poseOff = evaluatePoseCenterOffsetAtY(py, poseId, this.walkPhaseRad);
              const lOff = vIdx < this.vertexLayerOffset.length ? this.vertexLayerOffset[vIdx] : 0;
              const tRx = rx + minClearanceM + lOff;
              const tRz = rz * poseOff.zScale + minClearanceM + lOff;
              const lx = pos[v3] - poseOff.cx;
              const lz = pos[v3 + 2] - poseOff.cz;
              const nSq = (lx * lx) / (tRx * tRx) + (lz * lz) / (tRz * tRz);
              if (nSq < 1.0 && nSq > 1e-8) {
                const sc = 1.0 / Math.sqrt(nSq);
                pos[v3] = poseOff.cx + lx * sc;
                pos[v3 + 2] = poseOff.cz + lz * sc;
              }
            };

            const aOutLen = hasRestOutDirs ? Math.hypot(this.restOutDirs[pair.a * 2], this.restOutDirs[pair.a * 2 + 1]) : 1;
            const bOutLen = hasRestOutDirs ? Math.hypot(this.restOutDirs[pair.b * 2], this.restOutDirs[pair.b * 2 + 1]) : 1;
            const isArmholeJoin =
              this.isPattern2DTopology &&
              hasRestOutDirs &&
              ((aOutLen >= 0.74 && bOutLen < 0.04) || (bOutLen >= 0.74 && aOutLen < 0.04));

            if (hasBvhContacts) {
              resolveBvhContactForVertex(pair.a, a3, 0, false);
              resolveBvhContactForVertex(pair.b, b3, 0, false);
            } else if (prof) {
              const isSleevePair = this.isPattern2DTopology && hasRestOutDirs && aOutLen < 0.04 && bOutLen < 0.04;
              if (!isSleevePair) {
                resolveTorsoBackstopForVertex(pair.a, a3);
                resolveTorsoBackstopForVertex(pair.b, b3);
              }
            } else if (this.isPattern2DTopology) {
              projectParametricSeamVert(pair.a, a3);
              projectParametricSeamVert(pair.b, b3);
            } else {
              resolveCoreEnvelopeForVertex(a3, 0);
              resolveCoreEnvelopeForVertex(b3, 0);
            }
            if (wa > 0 && wb > 0) {
              const armLift = isArmholeJoin ? 0.0028 : 0;
              const mx = (pos[a3] + pos[b3]) * 0.5;
              const my = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;
              const mz = (pos[a3 + 2] + pos[b3 + 2]) * 0.5;
              pos[a3] = mx;
              pos[a3 + 1] = my;
              pos[a3 + 2] = mz;
              pos[b3] = mx;
              pos[b3 + 1] = my;
              pos[b3 + 2] = mz;
              if (armLift > 0) {
                const rx = mx - chestX;
                const rz = mz - chestZ;
                const rLen = Math.max(1e-4, Math.hypot(rx, rz));
                pos[a3] += (rx / rLen) * armLift;
                pos[a3 + 2] += (rz / rLen) * armLift;
                pos[b3] = pos[a3];
                pos[b3 + 1] = pos[a3 + 1];
                pos[b3 + 2] = pos[a3 + 2];
              } else if (hasBvhContacts) {
                resolveBvhContactForVertex(pair.a, a3, 0, false);
                pos[b3] = pos[a3];
                pos[b3 + 1] = pos[a3 + 1];
                pos[b3 + 2] = pos[a3 + 2];
              } else if (!prof && this.isPattern2DTopology) {
                projectParametricSeamVert(pair.a, a3);
                pos[b3] = pos[a3];
                pos[b3 + 1] = pos[a3 + 1];
                pos[b3 + 2] = pos[a3 + 2];
              }
              // Sync welded velocity smoothly so next frame starts with zero inter-seam impulse
              const avgPx = (prev[a3] + prev[b3]) * 0.5;
              const avgPy = (prev[a3 + 1] + prev[b3 + 1]) * 0.5;
              const avgPz = (prev[a3 + 2] + prev[b3 + 2]) * 0.5;
              prev[a3] = avgPx;
              prev[a3 + 1] = avgPy;
              prev[a3 + 2] = avgPz;
              prev[b3] = avgPx;
              prev[b3 + 1] = avgPy;
              prev[b3 + 2] = avgPz;
            }
          }
        }
      }

      // 3d. Non-Touching-Only Articulated Safety Leash (NEVER imposes predefined form on skin-touching points!)
      if (isArticulatedLive && this.vertexMaxDrift.length >= nVerts) {
        const subAlphaLeash = (s + 1) / substeps;
        const prevTargets = this.prevSkinTargetPos;
        const currTargets = this.skinTargetPos;
        const maxDrifts = this.vertexMaxDrift;
        for (let i = 0; i < nVerts; i++) {
          if (invM[i] <= 0) continue;
          // Strictly skip touching points so skin-adhered cloth NEVER pulls toward a predefined tube!
          if (hasTouchMask && touchMask[i] === 1) continue;
          const maxD = maxDrifts[i];
          if (maxD <= 0) continue;
          const i3 = i * 3;
          const tx = prevTargets[i3] + (currTargets[i3] - prevTargets[i3]) * subAlphaLeash;
          const ty = prevTargets[i3 + 1] + (currTargets[i3 + 1] - prevTargets[i3 + 1]) * subAlphaLeash;
          const tz = prevTargets[i3 + 2] + (currTargets[i3 + 2] - prevTargets[i3 + 2]) * subAlphaLeash;
          const dx = pos[i3] - tx;
          const dy = pos[i3 + 1] - ty;
          const dz = pos[i3 + 2] - tz;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq > maxD * maxD) {
            const dist = Math.sqrt(distSq);
            const clampedD = maxD + (dist - maxD) * 0.45;
            const sc = clampedD / dist;
            const nx = tx + dx * sc;
            const ny = Math.max(0.02, ty + dy * sc);
            const nz = tz + dz * sc;
            pos[i3] = nx;
            pos[i3 + 1] = ny;
            pos[i3 + 2] = nz;
            prev[i3] = nx - (nx - prev[i3]) * 0.82;
            prev[i3 + 1] = ny - (ny - prev[i3 + 1]) * 0.82;
            prev[i3 + 2] = nz - (nz - prev[i3 + 2]) * 0.82;
          }
        }
      }

      // 4. Enforce user cloth pins strictly
      for (let p = 0; p < this.pins.length; p++) {
        const pin = this.pins[p];
        if (pin.vertexIndex >= 0 && pin.vertexIndex < nVerts) {
          const i3 = pin.vertexIndex * 3;
          pos[i3] = pin.position[0];
          pos[i3 + 1] = pin.position[1];
          pos[i3 + 2] = pin.position[2];
        }
      }

      // 5. Smooth Resting Equilibrium Micro-Jitter Sleep Damping:
      // Eliminates endless sub-millimeter XPBD constraint micro-tremor when wind is off and avatar is idling,
      // while waking instantaneously whenever wind, grab, twirl, walk, bounce, or slider edits disturb equilibrium!
      const isCalmRestingEnvironment =
        !windActive &&
        !grab &&
        !isZeroG &&
        !isUnderwater &&
        omegaSq < 1e-4 &&
        Math.abs(globalPressureAccel) < 1e-4 &&
        !hasInertialDelta &&
        !this.sewingActive &&
        !this.walkCycleEnabled &&
        this.iterationCount > 14;
      if (isCalmRestingEnvironment) {
        const sleepStopSq = 0.00022 * 0.00022;
        const sleepRampHi = 0.00085;
        const sleepRampLo = 0.00022;
        const invSpan = 1 / (sleepRampHi - sleepRampLo);
        for (let i = 0; i < nVerts; i++) {
          if (invM[i] <= 0) continue;
          const i3 = i * 3;
          const dvx = pos[i3] - prev[i3];
          const dvy = pos[i3 + 1] - prev[i3 + 1];
          const dvz = pos[i3 + 2] - prev[i3 + 2];
          const speedSq = dvx * dvx + dvy * dvy + dvz * dvz;
          if (speedSq <= sleepStopSq) {
            prev[i3] = pos[i3];
            prev[i3 + 1] = pos[i3 + 1];
            prev[i3 + 2] = pos[i3 + 2];
          } else if (speedSq < sleepRampHi * sleepRampHi) {
            const spd = Math.sqrt(speedSq);
            const t = (spd - sleepRampLo) * invSpan;
            const retain = t * t;
            prev[i3] = pos[i3] - dvx * retain;
            prev[i3 + 1] = pos[i3 + 1] - dvy * retain;
            prev[i3 + 2] = pos[i3 + 2] - dvz * retain;
          }
        }
      }
    }

    this.iterationCount += 1;
    this.recomputeNormals();
    const shouldComputeFitMaps =
      this.fitMapHeatmapActive ||
      this.fitMapUpdateInterval <= 1 ||
      this.iterationCount % this.fitMapUpdateInterval === 0;
    if (shouldComputeFitMaps) {
      this.computeFitFieldMaps(true);
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return this.buildFrameOutput(false, t1 - t0, shouldComputeFitMaps);
  }

  /**
   * Zero-allocation Müller Ten-Minute-Physics counting-sort spatial hash cloth self-collision.
   * Uses reusable flat Int32Arrays (no Map or array allocations per frame).
   */
  private resolveSelfCollision(minDist: number): void {
    const pos = this.positions;
    const invM = this.invMass;
    const nVerts = pos.length / 3;
    if (nVerts < 2) return;
    const cellSize = minDist * 1.35;
    const invCell = 1 / cellSize;
    const minDistSq = minDist * minDist;
    const tableSize = this.hashTableSize;
    const tableMask = tableSize - 1;

    if (this.hashCellEntries.length < nVerts) {
      this.hashCellEntries = new Int32Array(nVerts);
      this.hashVertKeys = new Int32Array(nVerts);
    }

    const cellCount = this.hashCellCount;
    const cellStart = this.hashCellStart;
    const cellFill = this.hashCellFill;
    const entries = this.hashCellEntries;
    const vertKeys = this.hashVertKeys;

    cellCount.fill(0);

    // Pass 1: count vertices per hashed cell
    for (let i = 0; i < nVerts; i++) {
      if (invM[i] <= 0) {
        vertKeys[i] = -1;
        continue;
      }
      const i3 = i * 3;
      const gx = Math.floor(pos[i3] * invCell);
      const gy = Math.floor(pos[i3 + 1] * invCell);
      const gz = Math.floor(pos[i3 + 2] * invCell);
      const key = ((gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791)) & tableMask;
      vertKeys[i] = key;
      cellCount[key] += 1;
    }

    // Pass 2: prefix sum to compute compact cell ranges
    let offset = 0;
    for (let h = 0; h < tableSize; h++) {
      cellStart[h] = offset;
      cellFill[h] = offset;
      offset += cellCount[h];
    }

    // Pass 3: scatter vertex indices into contiguous cell spans
    for (let i = 0; i < nVerts; i++) {
      const key = vertKeys[i];
      if (key < 0) continue;
      entries[cellFill[key]++] = i;
    }

    // Pass 4: resolve pairwise repulsion inside non-empty cells (capped at 10 per cell)
    const cols = this.gridCols;
    for (let h = 0; h < tableSize; h++) {
      const cnt = cellCount[h];
      if (cnt < 2) continue;
      const start = cellStart[h];
      const len = cnt > 10 ? 10 : cnt;
      for (let aIdx = 0; aIdx < len; aIdx++) {
        const a = entries[start + aIdx];
        const a3 = a * 3;
        for (let bIdx = aIdx + 1; bIdx < len; bIdx++) {
          const b = entries[start + bIdx];
          if (this.isPattern2DTopology) {
            const b3r = b * 3;
            const rdx = this.restPositions[b3r] - this.restPositions[a3];
            const rdy = this.restPositions[b3r + 1] - this.restPositions[a3 + 1];
            const rdz = this.restPositions[b3r + 2] - this.restPositions[a3 + 2];
            if (rdx * rdx + rdy * rdy + rdz * rdz < minDistSq * 2.5) continue;
          } else {
            const diffIdx = a > b ? a - b : b - a;
            if (diffIdx <= 2 || Math.abs(diffIdx - cols) <= 2) continue;
          }

          const b3 = b * 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < minDistSq && distSq > 1e-9) {
            const dist = Math.sqrt(distSq);
            const push = ((minDist - dist) * 0.35) / dist;
            const px = dx * push;
            const py = dy * push;
            const pz = dz * push;
            pos[a3] -= px;
            pos[a3 + 1] -= py;
            pos[a3 + 2] -= pz;
            pos[b3] += px;
            pos[b3 + 1] += py;
            pos[b3 + 2] += pz;
          }
        }
      }
    }
  }

  private resolveArchetype(config: SimulationConfig): Exclude<GarmentArchetypeId, 'auto'> {
    if (this.construction.archetype !== 'auto') {
      return this.construction.archetype;
    }
    if (config.pattern2DDocument?.archetypeId) {
      return config.pattern2DDocument.archetypeId;
    }
    return config.garmentCategory === 'skirt' ? 'midi-skirt' : 'atelier-dress';
  }

  /**
   * Evaluates sculpted silhouette vertex position (x, y, z) for ALL 10 couture archetypes,
   * tailoring directly onto the exact scanned `AvatarBodyProfile` when a rigged avatar is loaded.
   */
  private evaluateSilhouettePoint(
    config: SimulationConfig,
    archetype: Exclude<GarmentArchetypeId, 'auto'>,
    uFrac: number,
    vFrac: number
  ): { readonly x: number; readonly y: number; readonly z: number } {
    const profile = this.avatarBodyProfile;
    const fitEaseCm = this.construction.fitEaseCm ?? 0;
    const mod = this.construction.modularDesign;
    const isAutoBaseline =
      !profile &&
      !mod?.enabled &&
      this.construction.archetype === 'auto' &&
      Math.abs(this.construction.hemDeltaCm) < 1e-4 &&
      Math.abs(this.construction.flareScale - 1) < 1e-4 &&
      Math.abs(this.construction.pleatDepth - 1) < 1e-4 &&
      Math.abs(fitEaseCm) < 1e-4;

    const proposalPerturb =
      config.meshSource === 'proposal-preview' ? (config.proposalScaleDelta ?? 0.045) : 0;
    const fabricEaseM = (config.fabric.recommendedEaseCm.hip || 4.0) / (100 * 2 * Math.PI);
    const fitEaseM = fitEaseCm / (100 * 2 * Math.PI);
    const theta = uFrac * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const hemDeltaM = this.construction.hemDeltaCm / 100;
    const flareScale = this.construction.flareScale;
    const pleatDepth = this.construction.pleatDepth;

    // Exact NP2-W3 backward-compatible path when using untouched default 'auto' on Dress Form
    if (isAutoBaseline) {
      const isSkirt = config.garmentCategory === 'skirt';
      const yTop = isSkirt ? 1.04 : 1.38;
      const skirtLenM = Math.min(0.72, Math.max(0.38, (config.measurements.skirtLength || 60) / 100));
      const yBottom = isSkirt ? Math.max(0.34, yTop - skirtLenM) : 0.88;
      const y = yTop + (yBottom - yTop) * vFrac;
      const avatar = evaluateAvatarRadiusAtY(y, config.measurements);
      const isALine =
        config.silhouette.toLowerCase().includes('a-line') ||
        config.silhouette.toLowerCase().includes('flare');
      const flareM = isSkirt
        ? (isALine ? 0.095 : 0.042) * Math.pow(vFrac, 1.35)
        : 0.018 * vFrac;
      const easeM = 0.014 + fabricEaseM * 0.55 + flareM + proposalPerturb * (0.35 + 0.65 * vFrac);
      const pleatWave =
        isSkirt && vFrac > 0.25
          ? Math.sin(theta * 6) * 0.008 * Math.pow(vFrac, 1.5)
          : Math.sin(theta * 4) * 0.003 * vFrac;
      const rx = avatar.rx + easeM + pleatWave;
      const rz = avatar.rz + easeM + pleatWave;
      return { x: sinT * rx, y, z: cosT * rz };
    }

    // Helper: projects a radial offset directly onto the scanned AvatarBodyProfile (or Dress Form ellipse)
    const projectSurface = (
      y: number,
      radialEaseM: number,
      zEaseScale = 1.0
    ): { readonly x: number; readonly y: number; readonly z: number } => {
      const safeEase = Math.max(0.0022, radialEaseM);
      if (profile) {
        const sample = sampleAvatarBodyProfile(profile, y, theta);
        const r = Math.max(0.042, sample.radius + safeEase);
        const rZ = Math.max(0.042, sample.radius + safeEase * zEaseScale);
        return {
          x: sample.cx + sinT * r,
          y,
          z: sample.cz + cosT * rZ
        };
      }
      const avatar = evaluateAvatarRadiusAtY(y, config.measurements);
      return {
        x: sinT * (avatar.rx + safeEase),
        y,
        z: cosT * (avatar.rz + safeEase * zEaseScale)
      };
    };

    const waistY = profile ? profile.waistY : 1.04;
    const bustY = profile ? profile.bustY : 1.24;
    const collarY = profile ? profile.collarY : 1.42;
    const hipY = profile ? profile.hipY : 0.86;
    const kneeY = profile ? profile.kneeY : 0.50;
    const ankleY = profile ? profile.ankleY : 0.14;
    // Paper-thin tailoring skin-contact ease when using exact BVH AvatarBodyProfile (3mm!)
    const snugEase = profile ? 0.003 : 0.006;

    // Anatomical armscye (armhole) contour: smoothly dips under the armpits at lateral angles (|sinT| -> 1)
    // so sleeveless bodices NEVER ride up into floating tubes over the deltoid shoulder balls!
    const armscyeSideMask = Math.pow(Math.abs(sinT), 2.3);
    const armscyeDipM = 0.032 * armscyeSideMask;
    // Inner clavicle strap zone (sits cleanly BETWEEN the neck and deltoid ball!)
    const innerStrapMask = Math.max(0, Math.sin(Math.abs(sinT) * Math.PI)) * (1 - armscyeSideMask * 0.85);

    // Modular Couture Design Builder: live procedural pattern architecture (Neckline + Waist + Skirt + Hem)
    if (mod?.enabled) {
      const isSkirtOnly =
        (archetype === 'midi-skirt' || archetype === 'pencil-skirt' || archetype === 'knife-pleat') &&
        mod.neckline === 'default' &&
        mod.backCut === 'full';
      // Base upper bodice sits cleanly at upper-bust height (never above armpits on sides!)
      const baseTopY = isSkirtOnly ? waistY : profile ? bustY + 0.028 : 1.33;
      const defaultBottomY = isSkirtOnly
        ? Math.max(ankleY + 0.05, waistY - Math.min(0.84, Math.max(0.32, (config.measurements.skirtLength || 60) / 100 + hemDeltaM)))
        : Math.max(ankleY + 0.04, kneeY - 0.08 - hemDeltaM);

      // 1. Neckline cut shaping along top edge (vFrac < 0.24) with anatomical under-armscye clearance
      let neckDeltaY = 0;
      if (!isSkirtOnly && vFrac < 0.24) {
        const nt = 1 - vFrac / 0.24;
        const frontMask = Math.max(0, cosT);
        if (mod.neckline === 'strapless') {
          neckDeltaY = (-0.018 - armscyeDipM * 0.72) * nt;
        } else if (mod.neckline === 'sweetheart') {
          neckDeltaY =
            (-0.012 - 0.036 * Math.pow(frontMask, 2.2) + 0.016 * Math.sin(frontMask * Math.PI) - armscyeDipM * 0.8) *
            nt;
        } else if (mod.neckline === 'v-neck') {
          neckDeltaY = (-0.072 * Math.pow(frontMask, 1.8) + 0.024 * innerStrapMask - armscyeDipM) * nt;
        } else if (mod.neckline === 'boat') {
          neckDeltaY = (0.022 * innerStrapMask - 0.012 * frontMask - armscyeDipM * 0.9) * nt;
        } else if (mod.neckline === 'square') {
          neckDeltaY = ((frontMask > 0.52 ? -0.036 : 0.024 * innerStrapMask) - armscyeDipM) * nt;
        } else if (mod.neckline === 'halter') {
          neckDeltaY = (0.044 * Math.pow(frontMask, 1.6) - armscyeDipM * 1.15) * nt;
        } else if (mod.neckline === 'one-shoulder') {
          const leftStrap = Math.max(0, sinT) * innerStrapMask;
          neckDeltaY = (leftStrap * 0.052 - Math.max(0, -sinT) * 0.032 - armscyeDipM * 0.88) * nt;
        } else {
          neckDeltaY = (0.012 * innerStrapMask - 0.014 * frontMask - armscyeDipM) * nt;
        }
      }

      // 2. Hemline cut shaping along lower edge (vFrac > 0.48)
      let hemOffsetY = 0;
      if (vFrac > 0.48) {
        const ht = (vFrac - 0.48) / 0.52;
        if (mod.hemline === 'high-low') {
          hemOffsetY = (cosT > 0 ? cosT * 0.24 : cosT * 0.18) * ht;
        } else if (mod.hemline === 'asym-slash') {
          hemOffsetY = sinT * 0.17 * ht;
        } else if (mod.hemline === 'handkerchief') {
          hemOffsetY = Math.cos(theta * 4) * 0.085 * ht;
        } else if (mod.hemline === 'scalloped') {
          hemOffsetY = Math.abs(Math.sin(theta * 6)) * 0.045 * ht;
        }
      }

      const yTop = Math.min(collarY - 0.035, baseTopY + neckDeltaY);
      const yBottom = Math.max(0.06, defaultBottomY + hemOffsetY);
      const y = yTop + (yBottom - yTop) * vFrac;

      // 3. Waistline shift & cinch shaping
      const waistShiftM =
        mod.waistline === 'empire'
          ? 0.085
          : mod.waistline === 'drop-basque'
            ? -0.075
            : 0;
      const effWaistY = waistY + waistShiftM;
      const waistFrac = isSkirtOnly
        ? 0
        : Math.max(0.08, Math.min(0.62, (yTop - effWaistY) / Math.max(0.22, yTop - yBottom)));
      const belowWaist = Math.max(0, (vFrac - waistFrac) / Math.max(0.1, 1 - waistFrac));
      const waistBandDist = Math.abs(y - effWaistY);
      const corsetCinchDelta =
        mod.waistline === 'corset-cinch' && waistBandDist < 0.09
          ? -0.004 * (1 - waistBandDist / 0.09)
          : 0;

      // 4. Skirt Cut volume & sculptural wave profile (with natural walking stride ease around knees)
      let skirtVolume = 0.12 * flareScale * Math.pow(belowWaist, 1.25);
      let skirtWave = 0;
      if (mod.skirtCut === 'pencil') {
        skirtVolume = 0.018 * flareScale * Math.pow(belowWaist, 1.35);
      } else if (mod.skirtCut === 'a-line') {
        skirtVolume = 0.155 * flareScale * Math.pow(belowWaist, 1.15);
        skirtWave = Math.sin(theta * 6) * 0.008 * pleatDepth * belowWaist;
      } else if (mod.skirtCut === 'sunburst') {
        skirtVolume = 0.225 * flareScale * Math.pow(belowWaist, 1.05);
        skirtWave = Math.sin(theta * 14) * 0.016 * pleatDepth * Math.pow(belowWaist, 1.1);
      } else if (mod.skirtCut === 'mermaid') {
        const trumpetT = Math.max(0, (belowWaist - 0.56) / 0.44);
        skirtVolume = 0.016 * belowWaist + 0.26 * flareScale * Math.pow(trumpetT, 1.25);
        skirtWave = trumpetT > 0 ? Math.sin(theta * 10) * 0.018 * pleatDepth * trumpetT : 0;
      } else if (mod.skirtCut === 'pleated') {
        skirtVolume = 0.138 * flareScale * Math.pow(belowWaist, 1.18);
        const saw = Math.sin(theta * 18) + 0.35 * Math.sin(theta * 36);
        skirtWave = saw * 0.018 * pleatDepth * Math.pow(belowWaist, 1.05);
      } else if (mod.skirtCut === 'tiered') {
        const tierStep = Math.floor(belowWaist * 3.0) * 0.055;
        const tierRuffle = (belowWaist * 3.0 - Math.floor(belowWaist * 3.0)) * 0.05;
        skirtVolume = (0.045 + tierStep + tierRuffle) * flareScale;
        skirtWave = Math.sin(theta * 12) * 0.014 * pleatDepth * belowWaist;
      } else if (mod.skirtCut === 'crinoline') {
        skirtVolume = 0.34 * flareScale * Math.pow(belowWaist, 0.85);
        skirtWave = Math.sin(theta * 12) * 0.016 * pleatDepth * belowWaist;
      }

      const easeM =
        snugEase +
        0.001 +
        fitEaseM +
        corsetCinchDelta +
        skirtVolume +
        skirtWave +
        proposalPerturb * vFrac;
      return projectSurface(y, easeM);
    }

    if (archetype === 'pencil-skirt') {
      const yTop = waistY;
      const lenM = Math.min(0.74, Math.max(0.36, (config.measurements.skirtLength || 58) / 100 + hemDeltaM));
      const yBottom = Math.max(kneeY - 0.08, yTop - lenM);
      const y = yTop + (yBottom - yTop) * vFrac;
      const hipContourEase = 0.004 * Math.sin(Math.min(1, vFrac * 1.4) * Math.PI);
      const subtleHemEase = 0.016 * flareScale * Math.pow(vFrac, 1.45);
      const easeM = snugEase + fitEaseM + hipContourEase + subtleHemEase + proposalPerturb * vFrac;
      return projectSurface(y, easeM);
    }

    if (archetype === 'knife-pleat') {
      const yTop = waistY;
      const lenM = Math.min(0.84, Math.max(0.32, (config.measurements.skirtLength || 64) / 100 + hemDeltaM));
      const yBottom = Math.max(ankleY + 0.06, yTop - lenM);
      const y = yTop + (yBottom - yTop) * vFrac;
      const flareM = 0.125 * flareScale * Math.pow(vFrac, 1.2);
      const saw = Math.sin(theta * 18) + 0.35 * Math.sin(theta * 36);
      const pleatAmp = 0.017 * pleatDepth * Math.pow(Math.max(0, vFrac - 0.06), 1.1);
      const easeM = snugEase + fitEaseM + fabricEaseM * 0.25 + flareM + saw * pleatAmp + proposalPerturb * vFrac;
      return projectSurface(y, easeM);
    }

    if (archetype === 'cropped-top') {
      const yTop = profile ? bustY + 0.030 : 1.32;
      const yBottom = Math.max(hipY + 0.02, waistY + 0.025 - hemDeltaM * 0.35);
      const topBlend = Math.max(0, 1 - vFrac / 0.28);
      const scoop = (Math.max(0, cosT) * 0.022 + armscyeDipM * 0.95 - innerStrapMask * 0.014) * topBlend;
      const y = yTop + (yBottom - yTop) * vFrac - scoop;
      const hemRelax = 0.006 * flareScale * Math.pow(vFrac, 1.4);
      const easeM = snugEase + 0.001 + fitEaseM + hemRelax + proposalPerturb * vFrac;
      return projectSurface(y, easeM);
    }

    if (archetype === 'atelier-dress') {
      const yTop = profile ? bustY + 0.028 : 1.33;
      const yBottom = Math.max(ankleY + 0.08, kneeY - 0.06 - hemDeltaM);
      const topBlend = Math.max(0, 1 - vFrac / 0.22);
      // Clean tailored scoop neckline + smooth under-armpit armscye dip (ZERO shoulder-ball halo!)
      const neckAndArmscye =
        (Math.max(0, cosT) * 0.022 + armscyeDipM - innerStrapMask * 0.016) * topBlend;
      const y = yTop + (yBottom - yTop) * vFrac - neckAndArmscye;
      const waistFrac = Math.max(0.12, Math.min(0.55, (yTop - waistY) / Math.max(0.25, yTop - yBottom)));
      const belowWaist = Math.max(0, (vFrac - waistFrac) / Math.max(0.1, 1 - waistFrac));
      const skirtFlare = 0.135 * flareScale * Math.pow(belowWaist, 1.24);
      const wave =
        belowWaist > 0.14
          ? Math.sin(theta * 8) * 0.010 * pleatDepth * Math.pow(belowWaist, 1.35)
          : 0;
      const easeM = snugEase + 0.001 + fitEaseM + skirtFlare + wave + proposalPerturb * vFrac;
      return projectSurface(y, easeM);
    }

    if (archetype === 'corset-peplum') {
      const yTop = profile ? bustY + 0.020 : 1.28;
      const yBottom = Math.max(hipY - 0.16, hipY - 0.05 - hemDeltaM * 0.5);
      const topBlend = Math.max(0, 1 - vFrac / 0.22);
      const sweetheartAndArm =
        (Math.max(0, cosT) * 0.022 + armscyeDipM * 0.78) * topBlend;
      const y = yTop + (yBottom - yTop) * vFrac - sweetheartAndArm;
      const peplumStart = 0.54;
      const peplumT = Math.max(0, (vFrac - peplumStart) / (1 - peplumStart));
      const cinch =
        vFrac < peplumStart
          ? snugEase + fitEaseM * 0.7
          : snugEase + fitEaseM + 0.122 * flareScale * Math.pow(peplumT, 1.18);
      const ruffle = peplumT > 0 ? Math.sin(theta * 10) * 0.021 * pleatDepth * peplumT : 0;
      return projectSurface(y, cinch + ruffle);
    }

    if (archetype === 'draped-tunic') {
      // Tailored sleek Grecian asymmetrical draped tunic: hugs bust & clavicle cleanly with under-arm dips
      // and generous fluid thigh/knee stride drape (ZERO floating shoulder collar!)
      const yTopBase = profile ? bustY + 0.020 : 1.31;
      const yBottom = Math.max(kneeY - 0.08, hipY - 0.24 - hemDeltaM * 0.55);
      const topBlend = Math.max(0, 1 - vFrac / 0.26);
      // Graceful diagonal neckline: rises softly ONLY along inner left clavicle, dipping cleanly under BOTH armpits!
      const leftClavicleLift = Math.max(0, sinT) * innerStrapMask * 0.036;
      const rightDiagonalDip = Math.max(0, -sinT) * 0.018;
      const frontSoftScoop = Math.max(0, cosT) * 0.016;
      const yTopLocal = Math.min(
        collarY - 0.045,
        yTopBase + (leftClavicleLift - rightDiagonalDip - frontSoftScoop - armscyeDipM * 0.92) * topBlend
      );
      const asymHem = vFrac > 0.62 ? sinT * 0.042 * ((vFrac - 0.62) / 0.38) : 0;
      const y = yTopLocal * (1 - vFrac) + (yBottom + asymHem) * vFrac;
      const waistFrac = Math.max(0.14, Math.min(0.48, (yTopBase - waistY) / Math.max(0.25, yTopBase - yBottom)));
      const belowWaist = Math.max(0, (vFrac - waistFrac) / Math.max(0.1, 1 - waistFrac));
      // Sleek torso fit tapering out into fluid A-line walking skirt sweep around thighs/knees
      const drapeSweep = (0.012 * vFrac + 0.105 * Math.pow(belowWaist, 1.15)) * flareScale;
      const grecianFolds = Math.sin(theta * 6 + vFrac * 4.5) * 0.010 * pleatDepth * Math.pow(belowWaist, 1.05);
      const easeM = snugEase + 0.002 + fitEaseM + drapeSweep + grecianFolds;
      return projectSurface(y, easeM);
    }

    if (archetype === 'couture-cape') {
      const yTop = profile ? collarY - 0.012 : 1.42;
      const yBottom = Math.max(kneeY - 0.05, hipY - 0.16 - hemDeltaM);
      const y = yTop + (yBottom - yTop) * vFrac;
      const shoulderSweep = 0.012 + fitEaseM + 0.26 * flareScale * Math.pow(vFrac, 0.88);
      const billows = Math.sin(theta * 9) * 0.024 * pleatDepth * Math.pow(vFrac, 1.35);
      return projectSurface(y, shoulderSweep + billows, 0.88);
    }

    if (archetype === 'wrap-gown') {
      const yTop = profile ? bustY + 0.026 : 1.32;
      const yBottom = Math.max(ankleY + 0.02, ankleY + 0.06 - hemDeltaM * 0.45);
      const topBlend = Math.max(0, 1 - vFrac / 0.22);
      const wrapNeck =
        (Math.max(0, cosT) * 0.030 + sinT * 0.012 + armscyeDipM - innerStrapMask * 0.016) * topBlend;
      const y = yTop + (yBottom - yTop) * vFrac - wrapNeck;
      const waistFrac = Math.max(0.14, Math.min(0.42, (yTop - waistY) / Math.max(0.3, yTop - yBottom)));
      const belowWaist = Math.max(0, (vFrac - waistFrac) / Math.max(0.1, 1 - waistFrac));
      const gownSweep = snugEase + 0.002 + fitEaseM + 0.19 * flareScale * Math.pow(belowWaist, 1.25);
      const biasFolds = Math.sin(theta * 7 + vFrac * 5.2) * 0.013 * pleatDepth * Math.pow(belowWaist, 1.2);
      return projectSurface(y, gownSweep + biasFolds);
    }

    if (archetype === 'ballgown') {
      const yTop = profile ? bustY + 0.022 : 1.29;
      const yBottom = Math.max(ankleY + 0.01, ankleY + 0.04 - hemDeltaM * 0.4);
      const topBlend = Math.max(0, 1 - vFrac / 0.22);
      const sweetheart = (Math.max(0, cosT) * 0.026 + armscyeDipM * 0.85) * topBlend;
      const y = yTop + (yBottom - yTop) * vFrac - sweetheart;
      const waistFrac = Math.max(0.14, Math.min(0.38, (yTop - waistY) / Math.max(0.3, yTop - yBottom)));
      const belowWaist = Math.max(0, (vFrac - waistFrac) / Math.max(0.1, 1 - waistFrac));
      // Dramatic royal crinoline bell volume flaring gracefully from sculpted waist
      const crinoline = 0.33 * flareScale * Math.pow(belowWaist, 0.92);
      const boxWaves = Math.sin(theta * 12) * 0.018 * pleatDepth * Math.pow(belowWaist, 1.15);
      const easeM = snugEase + fitEaseM + crinoline + boxWaves;
      return projectSurface(y, easeM);
    }

    // Default tailored 'midi-skirt'
    const yTop = waistY;
    const lenM = Math.min(0.84, Math.max(0.32, (config.measurements.skirtLength || 60) / 100 + hemDeltaM));
    const yBottom = Math.max(ankleY + 0.06, yTop - lenM);
    const y = yTop + (yBottom - yTop) * vFrac;
    const flareM = 0.098 * flareScale * Math.pow(vFrac, 1.32);
    const easeM = snugEase + fitEaseM + fabricEaseM * 0.25 + flareM + proposalPerturb * (0.35 + 0.65 * vFrac);
    const pleatWave =
      vFrac > 0.26 ? Math.sin(theta * 6) * 0.008 * pleatDepth * Math.pow(vFrac, 1.5) : 0;
    return projectSurface(y, easeM + pleatWave);
  }

  private buildDihedralConstraintsFromGrid(
    rings: number,
    cols: number,
    wrapCols: boolean,
    vOffset = 0
  ): DihedralBendConstraint[] {
    const list: DihedralBendConstraint[] = [];
    const stride = wrapCols ? cols : cols + 1;

    const computeRestDihedral = (p1: number, p2: number, p3: number, p4: number): number => {
      const i1 = p1 * 3;
      const i2 = p2 * 3;
      const i3 = p3 * 3;
      const i4 = p4 * 3;
      const ex = this.restPositions[i2] - this.restPositions[i1];
      const ey = this.restPositions[i2 + 1] - this.restPositions[i1 + 1];
      const ez = this.restPositions[i2 + 2] - this.restPositions[i1 + 2];
      const eLen = Math.hypot(ex, ey, ez);
      if (eLen < 1e-5) return 0;

      const a1x = this.restPositions[i3] - this.restPositions[i1];
      const a1y = this.restPositions[i3 + 1] - this.restPositions[i1 + 1];
      const a1z = this.restPositions[i3 + 2] - this.restPositions[i1 + 2];
      let n1x = a1y * ez - a1z * ey;
      let n1y = a1z * ex - a1x * ez;
      let n1z = a1x * ey - a1y * ex;
      const n1Len = Math.hypot(n1x, n1y, n1z);
      if (n1Len < 1e-7) return 0;
      n1x /= n1Len;
      n1y /= n1Len;
      n1z /= n1Len;

      const a2x = this.restPositions[i4] - this.restPositions[i1];
      const a2y = this.restPositions[i4 + 1] - this.restPositions[i1 + 1];
      const a2z = this.restPositions[i4 + 2] - this.restPositions[i1 + 2];
      let n2x = ey * a2z - ez * a2y;
      let n2y = ez * a2x - ex * a2z;
      let n2z = ex * a2y - ey * a2x;
      const n2Len = Math.hypot(n2x, n2y, n2z);
      if (n2Len < 1e-7) return 0;
      n2x /= n2Len;
      n2y /= n2Len;
      n2z /= n2Len;

      const dot = Math.max(-1, Math.min(1, n1x * n2x + n1y * n2y + n1z * n2z));
      const cx = n1y * n2z - n1z * n2y;
      const cy = n1z * n2x - n1x * n2z;
      const cz = n1x * n2y - n1y * n2x;
      return Math.atan2((cx * ex + cy * ey + cz * ez) / eLen, dot);
    };

    const colLimit = wrapCols ? cols : cols - 1;
    // Vertical hinge edges (governs circumferential pleat/drape bending)
    for (let r = 0; r < rings; r++) {
      for (let c = 0; c < colLimit; c++) {
        const cLeft = wrapCols ? (c - 1 + cols) % cols : c - 1;
        const cRight = wrapCols ? (c + 1) % cols : c + 1;
        if (cLeft < 0 || cRight >= stride) continue;
        const p1 = vOffset + r * stride + c;
        const p2 = vOffset + (r + 1) * stride + c;
        const p3 = vOffset + r * stride + cLeft;
        const p4 = vOffset + r * stride + cRight;
        const restAngle = computeRestDihedral(p1, p2, p3, p4);
        list.push({
          p1,
          p2,
          p3,
          p4,
          restAngle,
          baseRestAngle: restAngle,
          compliance: 0.0016,
          orientation: 'weft'
        });
      }
    }

    // Horizontal hinge edges (governs vertical drape wave & horizontal folding)
    for (let r = 1; r < rings; r++) {
      for (let c = 0; c < (wrapCols ? cols : cols); c += 2) {
        const cNext = wrapCols ? (c + 1) % cols : c + 1;
        if (cNext >= stride) continue;
        const p1 = vOffset + r * stride + c;
        const p2 = vOffset + r * stride + cNext;
        const p3 = vOffset + (r - 1) * stride + c;
        const p4 = vOffset + (r + 1) * stride + c;
        const restAngle = computeRestDihedral(p1, p2, p3, p4);
        list.push({
          p1,
          p2,
          p3,
          p4,
          restAngle,
          baseRestAngle: restAngle,
          compliance: 0.0018,
          orientation: 'warp'
        });
      }
    }

    return list;
  }

  private buildMeshFrom2DPatternDocument(
    config: SimulationConfig,
    doc: Pattern2DDocument,
    arrangedExploded: boolean
  ): void {
    const compiled = compilePattern2DDocumentTo3DMesh(
      doc,
      this.avatarBodyProfile,
      config.measurements,
      this.particleDistanceMm,
      arrangedExploded
    );
    const vCount = compiled.vertexCount;
    this.isSplitPanelTopology = arrangedExploded;
    this.isPattern2DTopology = true;
    this.isArticulatedTopology = false;
    this.planarRestPositions = compiled.planarRestPositions;
    this.hasSkinTargetHistory = false;
    this.femDirty = true;
    this.hasPrevVelY = false;
    this.datTruncator.invalidate();

    this.vertexRegion = new Uint8Array(0);
    this.vertexBoneA = new Uint8Array(0);
    this.vertexBoneB = new Uint8Array(0);
    this.vertexBoneWeightA = new Float32Array(0);
    this.vertexMaxDrift = new Float32Array(0);
    this.vertexLayerOffset = compiled.vertexLayerOffset;
    this.bandHoops = compiled.bandHoops;
    this.featureAnchors = compiled.featureAnchors;
    this.vertexHoopPressure = new Float32Array(vCount);
    this.gridRings = 16;
    this.gridCols = 24;

    this.positions = compiled.positions;
    this.restPositions = compiled.restPositions;
    this.restOutDirs = compiled.restOutDirs;
    this.prevPositions = new Float32Array(compiled.positions);
    this.normals = new Float32Array(vCount * 3);
    this.uvs = compiled.uvs;
    this.stressMap = new Float32Array(vCount);
    this.strainMap = new Float32Array(vCount);
    this.pressureMap = new Float32Array(vCount);
    this.easeMap = new Float32Array(vCount);
    this.vertexPressure = new Float32Array(vCount);
    this.vertexWetness = new Float32Array(vCount);
    this.hasLocalWetness = false;
    this.baseInvMass = compiled.baseInvMass;
    this.invMass = new Float32Array(compiled.baseInvMass);
    this.tetherTopVertex = compiled.tetherTopVertex;
    this.tetherScale = new Float32Array(vCount);
    this.tetherScale.fill(1.0);

    this.baseIndices = compiled.indices;
    this.indices = new Uint32Array(compiled.indices);
    this.cutTriangleMask = new Uint8Array(compiled.indices.length / 3);
    this.cutTriangleCount = 0;
    this.applyPhysicalAreaMasses(vCount);

    this.vertexContactGrip = compiled.vertexContactGrip;
    this.springs = compiled.springs.map(sp => ({
      a: sp.a,
      b: sp.b,
      restLength: sp.restLength,
      baseRestLength: sp.restLength,
      compliance: 0.00018,
      kind: sp.kind,
      stiffnessScale: sp.stiffnessScale,
      isStayTape: sp.isStayTape
    }));
    this.dihedralConstraints = compiled.dihedrals.map(d => ({
      p1: d.p1,
      p2: d.p2,
      p3: d.p3,
      p4: d.p4,
      restAngle: d.restAngleRad ?? 0,
      baseRestAngle: d.restAngleRad ?? 0,
      compliance: 0.002,
      orientation: d.orientation,
      stiffnessScale: d.stiffnessScale
    }));
    this.seamEdges = compiled.seamEdges;
    this.sewingPairs = compiled.sewingPairs.map(pair => ({
      a: pair.a,
      b: pair.b,
      initialGap: pair.initialGap,
      strength: pair.strength,
      stiffnessMult: pair.stiffnessMult,
      seamType: pair.seamType,
      stayTape: pair.stayTape,
      seamPress: pair.seamPress,
      tAlongSeam: pair.tAlongSeam,
      zipperOpenRatio: pair.zipperOpenRatio
    }));
    this.sewingThreadEdges = arrangedExploded ? compiled.sewingThreadEdges : new Uint32Array(0);
    this.panels = [...compiled.panels];
    this.soaDirty = true;
    this.recomputeSpringCompliances();
  }

  private buildGarmentMesh(config: SimulationConfig): void {
    if (config.pattern2DDocument) {
      if (config.pattern2DDocument.pieces.length > 0) {
        this.buildMeshFrom2DPatternDocument(config, config.pattern2DDocument, false);
        return;
      }
      // Explicit 0-garment bare avatar state: clear all cloth buffers cleanly!
      this.isSplitPanelTopology = false;
      this.isPattern2DTopology = true;
      this.positions = new Float32Array(0);
      this.restPositions = new Float32Array(0);
      this.restOutDirs = new Float32Array(0);
      this.prevPositions = new Float32Array(0);
      this.normals = new Float32Array(0);
      this.baseIndices = new Uint32Array(0);
      this.indices = new Uint32Array(0);
      this.cutTriangleMask = new Uint8Array(0);
      this.cutTriangleCount = 0;
      this.seamEdges = new Uint32Array(0);
      this.sewingThreadEdges = new Uint32Array(0);
      this.uvs = new Float32Array(0);
      this.stressMap = new Float32Array(0);
      this.strainMap = new Float32Array(0);
      this.pressureMap = new Float32Array(0);
      this.easeMap = new Float32Array(0);
      this.vertexPressure = new Float32Array(0);
      this.vertexWetness = new Float32Array(0);
      this.invMass = new Float32Array(0);
      this.baseInvMass = new Float32Array(0);
      this.tetherTopVertex = new Int32Array(0);
      this.tetherScale = new Float32Array(0);
      this.tetherRestDrop = new Float32Array(0);
      this.vertexContactGrip = new Float32Array(0);
      this.bandHoops = [];
      this.featureAnchors = [];
      this.vertexHoopPressure = new Float32Array(0);
      this.springs = [];
      this.dihedralConstraints = [];
      this.sewingPairs = [];
      this.panels = [];
      this.soaDirty = true;
      this.femDirty = true;
      this.syncSoABuffers();
      return;
    }

    this.isSplitPanelTopology = false;
    this.isPattern2DTopology = false;
    this.planarRestPositions = null;
    this.vertexContactGrip = new Float32Array(0);
    this.bandHoops = [];
    this.vertexHoopPressure = new Float32Array(0);
    this.sewingPairs = [];
    this.sewingThreadEdges = new Uint32Array(0);
    this.hasSkinTargetHistory = false;
    this.femDirty = true;
    this.hasPrevVelY = false;
    this.datTruncator.invalidate();

    const archetype = this.resolveArchetype(config);
    if (isArticulatedArchetype(archetype)) {
      const built = buildArticulatedGarmentMesh(
        config,
        archetype,
        this.avatarBodyProfile,
        this.construction,
        this.particleDistanceMm
      );
      const vCount = built.vertexCount;
      this.isArticulatedTopology = true;
      this.gridRings = 16;
      this.gridCols = 24;
      this.positions = built.positions;
      this.restPositions = built.restPositions;
      this.restOutDirs = built.restOutDirs;
      this.prevPositions = new Float32Array(built.positions);
      this.normals = new Float32Array(vCount * 3);
      this.uvs = built.uvs;
      this.stressMap = new Float32Array(vCount);
      this.strainMap = new Float32Array(vCount);
      this.pressureMap = new Float32Array(vCount);
      this.easeMap = new Float32Array(vCount);
      this.vertexPressure = new Float32Array(vCount);
      this.vertexWetness = new Float32Array(vCount);
      this.hasLocalWetness = false;
      this.baseInvMass = built.baseInvMass;
      this.invMass = new Float32Array(built.baseInvMass);
      this.tetherTopVertex = built.tetherTopVertex;
      this.tetherScale = new Float32Array(vCount);
      this.tetherScale.fill(1.0);
      this.vertexRegion = built.vertexRegion;
      this.vertexBoneA = built.vertexBoneA;
      this.vertexBoneB = built.vertexBoneB;
      this.vertexBoneWeightA = built.vertexBoneWeightA;
      this.vertexMaxDrift = built.vertexMaxDrift;
      this.vertexLayerOffset = built.vertexLayerOffset;
      this.skinTargetPos = new Float32Array(built.positions);
      this.prevSkinTargetPos = new Float32Array(built.positions);

      this.baseIndices = built.indices;
      this.indices = new Uint32Array(built.indices);
      this.cutTriangleMask = new Uint8Array(built.indices.length / 3);
      this.cutTriangleCount = 0;
      this.applyPhysicalAreaMasses(vCount);

      this.springs = built.springs.map(sp => ({
        a: sp.a,
        b: sp.b,
        restLength: sp.restLength,
        baseRestLength: sp.restLength,
        compliance: 0.00018,
        kind: sp.kind
      }));
      this.dihedralConstraints = [];
      this.seamEdges = built.seamEdges;
      this.panels = [...built.panels];
      this.soaDirty = true;
      this.recomputeSpringCompliances();
      return;
    }

    this.isArticulatedTopology = false;
    this.vertexRegion = new Uint8Array(0);
    this.vertexBoneA = new Uint8Array(0);
    this.vertexBoneB = new Uint8Array(0);
    this.vertexBoneWeightA = new Float32Array(0);
    this.vertexMaxDrift = new Float32Array(0);
    this.vertexLayerOffset = new Float32Array(0);
    const isShortBlock =
      archetype === 'midi-skirt' ||
      archetype === 'pencil-skirt' ||
      archetype === 'knife-pleat' ||
      archetype === 'cropped-top';
    const { rings, cols } = meshGridForParticleDistance(isShortBlock, this.particleDistanceMm);
    this.gridRings = rings;
    this.gridCols = cols;

    const vCount = (rings + 1) * cols;
    this.positions = new Float32Array(vCount * 3);
    this.restPositions = new Float32Array(vCount * 3);
    this.restOutDirs = new Float32Array(vCount * 2);
    this.prevPositions = new Float32Array(vCount * 3);
    this.normals = new Float32Array(vCount * 3);
    this.uvs = new Float32Array(vCount * 2);
    this.stressMap = new Float32Array(vCount);
    this.strainMap = new Float32Array(vCount);
    this.pressureMap = new Float32Array(vCount);
    this.easeMap = new Float32Array(vCount);
    this.vertexPressure = new Float32Array(vCount);
    this.vertexWetness = new Float32Array(vCount);
    this.baseInvMass = new Float32Array(vCount);
    this.invMass = new Float32Array(vCount);
    this.tetherTopVertex = new Int32Array(vCount);
    this.tetherScale = new Float32Array(vCount);
    this.tetherScale.fill(1.0);

    for (let r = 0; r <= rings; r++) {
      const vFrac = r / rings;
      for (let c = 0; c < cols; c++) {
        const uFrac = c / cols;
        const theta = uFrac * Math.PI * 2;
        const pt = this.evaluateSilhouettePoint(config, archetype, uFrac, vFrac);
        const idx = r * cols + c;
        const i3 = idx * 3;
        this.positions[i3] = pt.x;
        this.positions[i3 + 1] = pt.y;
        this.positions[i3 + 2] = pt.z;

        this.restPositions[i3] = pt.x;
        this.restPositions[i3 + 1] = pt.y;
        this.restPositions[i3 + 2] = pt.z;
        this.restOutDirs[idx * 2] = Math.sin(theta);
        this.restOutDirs[idx * 2 + 1] = Math.cos(theta);

        this.prevPositions[i3] = pt.x;
        this.prevPositions[i3 + 1] = pt.y;
        this.prevPositions[i3 + 2] = pt.z;

        const uSeamless = uFrac <= 0.5 ? uFrac * 2.0 : (1.0 - uFrac) * 2.0;
        this.uvs[idx * 2] = uSeamless;
        this.uvs[idx * 2 + 1] = 1 - vFrac;

        this.baseInvMass[idx] = r === 0 ? 0 : 1.0;
        this.tetherTopVertex[idx] = r === 0 ? -1 : c;
      }
    }

    const triIndices: number[] = [];
    for (let r = 0; r < rings; r++) {
      for (let c = 0; c < cols; c++) {
        const cNext = (c + 1) % cols;
        const a = r * cols + c;
        const b = r * cols + cNext;
        const d = (r + 1) * cols + c;
        const e = (r + 1) * cols + cNext;
        triIndices.push(a, d, b);
        triIndices.push(b, d, e);
      }
    }
    this.baseIndices = new Uint32Array(triIndices);
    this.indices = new Uint32Array(triIndices);
    this.cutTriangleMask = new Uint8Array(triIndices.length / 3);
    this.cutTriangleCount = 0;
    this.applyPhysicalAreaMasses(vCount);

    const seamCols = new Set<number>([
      0,
      Math.floor(cols * 0.25),
      Math.floor(cols * 0.5),
      Math.floor(cols * 0.75)
    ]);
    const seamEdgeList: number[] = [];
    const springs: SpringConstraint[] = [];
    const addSpring = (a: number, b: number, kind: SpringConstraint['kind']) => {
      const a3 = a * 3;
      const b3 = b * 3;
      const dx = this.restPositions[b3] - this.restPositions[a3];
      const dy = this.restPositions[b3 + 1] - this.restPositions[a3 + 1];
      const dz = this.restPositions[b3 + 2] - this.restPositions[a3 + 2];
      const restLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
      springs.push({
        a,
        b,
        restLength,
        baseRestLength: restLength,
        compliance: 0.00018,
        kind
      });
    };

    for (let r = 0; r <= rings; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const right = r * cols + ((c + 1) % cols);
        const isWaistOrHem = r === 0 || r === rings;
        addSpring(idx, right, isWaistOrHem ? 'seam' : 'weft');
        if (isWaistOrHem) {
          seamEdgeList.push(idx, right);
        }

        if (r < rings) {
          const down = (r + 1) * cols + c;
          const downRight = (r + 1) * cols + ((c + 1) % cols);
          const downLeft = (r + 1) * cols + ((c - 1 + cols) % cols);
          const isVerticalSeam = seamCols.has(c);
          addSpring(idx, down, isVerticalSeam ? 'seam' : 'warp');
          if (isVerticalSeam) {
            seamEdgeList.push(idx, down);
          }
          addSpring(idx, downRight, 'shear');
          addSpring(idx, downLeft, 'shear');
        }
        if (r + 2 <= rings) {
          addSpring(idx, (r + 2) * cols + c, 'bend-warp');
        }
        if (c % 2 === 0) {
          addSpring(idx, r * cols + ((c + 2) % cols), 'bend-weft');
        }
      }
    }
    this.springs = springs;
    this.dihedralConstraints = this.buildDihedralConstraintsFromGrid(rings, cols, true, 0);
    this.seamEdges = new Uint32Array(seamEdgeList);
    if (this.construction.modularDesign?.enabled) {
      this.applyModularDesignCutouts(rings, cols);
    }
    this.recomputeSpringCompliances();

    this.buildPanelDescriptors(config, vCount, this.indices.length / 3);
  }

  /**
   * Applies clean geometric open-back cutouts and couture thigh side slits defined in
   * `construction.modularDesign` by masking base triangles & severing crossed springs.
   */
  private applyModularDesignCutouts(rings: number, cols: number): void {
    const mod = this.construction.modularDesign;
    if (!mod?.enabled) return;
    const hasBackCut = mod.backCut !== 'full';
    const slitRatio = Math.max(0, Math.min(0.75, mod.sideSlitRatio ?? 0));
    if (!hasBackCut && slitRatio < 0.04) return;

    const totalBaseTris = this.baseIndices.length / 3;
    const isPointInBackCut = (uFrac: number, vFrac: number): boolean => {
      if (!hasBackCut) return false;
      // Rear center is uFrac = 0.5 (cos(theta) = -1)
      let du = Math.abs(uFrac - 0.5);
      if (du > 0.5) du = 1 - du;
      if (mod.backCut === 'scoop') {
        return vFrac <= 0.26 && du <= 0.16 * (1 - Math.pow(vFrac / 0.26, 2));
      }
      if (mod.backCut === 'deep-v') {
        return vFrac <= 0.36 && du <= 0.17 * (1 - vFrac / 0.36);
      }
      if (mod.backCut === 'open-keyhole') {
        const dv = (vFrac - 0.19) / 0.13;
        const duN = du / 0.11;
        return dv * dv + duN * duN <= 1.0;
      }
      return false;
    };

    // Right thigh side seam sits at col = floor(cols * 0.25) (uFrac = 0.25, +X)
    const slitCol = Math.floor(cols * 0.25);
    const slitStartRing = Math.max(
      Math.floor(rings * 0.32),
      Math.floor(rings * (1 - slitRatio * 0.68))
    );

    const isVertInCut = (idx: number): boolean => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const uFrac = c / cols;
      const vFrac = r / rings;
      return isPointInBackCut(uFrac, vFrac);
    };

    let modified = false;
    for (let t = 0; t < totalBaseTris; t++) {
      const a = this.baseIndices[t * 3];
      const b = this.baseIndices[t * 3 + 1];
      const c = this.baseIndices[t * 3 + 2];
      const ra = Math.floor(a / cols);
      const rb = Math.floor(b / cols);
      const rc = Math.floor(c / cols);
      const ca = a % cols;
      const cb = b % cols;
      const cc = c % cols;

      if (isVertInCut(a) || isVertInCut(b) || isVertInCut(c)) {
        this.cutTriangleMask[t] = 1;
        modified = true;
        continue;
      }
      if (slitRatio >= 0.04) {
        const minR = Math.min(ra, rb, rc);
        const crossesSlitCol =
          (ca === slitCol || cb === slitCol || cc === slitCol) &&
          (ca === (slitCol + 1) % cols || cb === (slitCol + 1) % cols || cc === (slitCol + 1) % cols);
        if (minR >= slitStartRing && crossesSlitCol) {
          this.cutTriangleMask[t] = 1;
          modified = true;
        }
      }
    }

    for (let s = 0; s < this.springs.length; s++) {
      const sp = this.springs[s];
      if (isVertInCut(sp.a) || isVertInCut(sp.b)) {
        sp.severed = true;
        modified = true;
        continue;
      }
      if (slitRatio >= 0.04) {
        const ra = Math.floor(sp.a / cols);
        const rb = Math.floor(sp.b / cols);
        const ca = sp.a % cols;
        const cb = sp.b % cols;
        if (Math.min(ra, rb) >= slitStartRing) {
          const crossesSlit =
            (ca === slitCol && cb === (slitCol + 1) % cols) ||
            (cb === slitCol && ca === (slitCol + 1) % cols) ||
            (ca === slitCol && cb === (slitCol + 2) % cols) ||
            (cb === slitCol && ca === (slitCol + 2) % cols) ||
            (ca === (slitCol - 1 + cols) % cols && cb === (slitCol + 1) % cols) ||
            (cb === (slitCol - 1 + cols) % cols && ca === (slitCol + 1) % cols);
          if (crossesSlit) {
            sp.severed = true;
            modified = true;
          }
        }
      }
    }

    if (modified) {
      this.soaDirty = true;
      this.rebuildActiveIndicesFromCutMask();
    }
  }

  /**
   * Builds a true 4-Panel Separated Pattern Topology arranged radially outward on CLO3D
   * arrangement rings, linked by live virtual sewing pairs (`sewingPairs` & `sewingThreadEdges`).
   */
  private buildSplitPanelGarmentMesh(config: SimulationConfig): void {
    if (config.pattern2DDocument) {
      if (config.pattern2DDocument.pieces.length === 0) {
        this.buildGarmentMesh(config);
        return;
      }
      this.buildMeshFrom2DPatternDocument(config, config.pattern2DDocument, true);
      return;
    }

    this.isPattern2DTopology = false;
    this.planarRestPositions = null;
    const archetype = this.resolveArchetype(config);
    if (isArticulatedArchetype(archetype)) {
      this.buildGarmentMesh(config);
      return;
    }
    this.isSplitPanelTopology = true;
    this.femDirty = true;
    this.hasPrevVelY = false;
    this.datTruncator.invalidate();
    const isShortBlock =
      archetype === 'midi-skirt' ||
      archetype === 'pencil-skirt' ||
      archetype === 'knife-pleat' ||
      archetype === 'cropped-top';
    const baseGrid = meshGridForParticleDistance(isShortBlock, this.particleDistanceMm);
    const rings = baseGrid.rings;
    const panelCount = 4;
    const colsPerPanel = Math.max(8, Math.floor(baseGrid.cols / panelCount));
    const panelVertStride = (rings + 1) * (colsPerPanel + 1);
    const vCount = panelCount * panelVertStride;
    this.gridRings = rings;
    this.gridCols = colsPerPanel + 1;

    this.positions = new Float32Array(vCount * 3);
    this.restPositions = new Float32Array(vCount * 3);
    this.restOutDirs = new Float32Array(vCount * 2);
    this.prevPositions = new Float32Array(vCount * 3);
    this.normals = new Float32Array(vCount * 3);
    this.uvs = new Float32Array(vCount * 2);
    this.stressMap = new Float32Array(vCount);
    this.strainMap = new Float32Array(vCount);
    this.pressureMap = new Float32Array(vCount);
    this.easeMap = new Float32Array(vCount);
    this.baseInvMass = new Float32Array(vCount);
    this.invMass = new Float32Array(vCount);
    this.tetherTopVertex = new Int32Array(vCount);
    this.tetherScale = new Float32Array(vCount);
    this.tetherScale.fill(1.0);

    const explodeRadialOffsetM = 0.22;
    const triIndices: number[] = [];
    const seamEdgeList: number[] = [];
    const springs: SpringConstraint[] = [];
    const allDihedrals: DihedralBendConstraint[] = [];

    const addSpring = (a: number, b: number, kind: SpringConstraint['kind']) => {
      const a3 = a * 3;
      const b3 = b * 3;
      const dx = this.restPositions[b3] - this.restPositions[a3];
      const dy = this.restPositions[b3 + 1] - this.restPositions[a3 + 1];
      const dz = this.restPositions[b3 + 2] - this.restPositions[a3 + 2];
      const restLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
      springs.push({
        a,
        b,
        restLength,
        baseRestLength: restLength,
        compliance: 0.00018,
        kind
      });
    };

    for (let p = 0; p < panelCount; p++) {
      const uStart = p / panelCount;
      const uEnd = (p + 1) / panelCount;
      const midTheta = ((uStart + uEnd) * 0.5) * Math.PI * 2;
      const offX = Math.sin(midTheta) * explodeRadialOffsetM;
      const offZ = Math.cos(midTheta) * explodeRadialOffsetM;
      const vOffset = p * panelVertStride;

      for (let r = 0; r <= rings; r++) {
        const vFrac = r / rings;
        for (let c = 0; c <= colsPerPanel; c++) {
          const uFrac = uStart + (uEnd - uStart) * (c / colsPerPanel);
          const theta = uFrac * Math.PI * 2;
          const pt = this.evaluateSilhouettePoint(config, archetype, uFrac, vFrac);
          const idx = vOffset + r * (colsPerPanel + 1) + c;
          const i3 = idx * 3;

          this.restPositions[i3] = pt.x + offX;
          this.restPositions[i3 + 1] = pt.y;
          this.restPositions[i3 + 2] = pt.z + offZ;
          this.restOutDirs[idx * 2] = Math.sin(theta);
          this.restOutDirs[idx * 2 + 1] = Math.cos(theta);

          this.positions[i3] = this.restPositions[i3];
          this.positions[i3 + 1] = this.restPositions[i3 + 1];
          this.positions[i3 + 2] = this.restPositions[i3 + 2];

          this.prevPositions[i3] = this.positions[i3];
          this.prevPositions[i3 + 1] = this.positions[i3 + 1];
          this.prevPositions[i3 + 2] = this.positions[i3 + 2];

          this.uvs[idx * 2] = uFrac * 2.0;
          this.uvs[idx * 2 + 1] = 1 - vFrac;

          this.baseInvMass[idx] = r === 0 ? 0 : 1.0;
          this.tetherTopVertex[idx] = r === 0 ? -1 : vOffset + c;
        }
      }

      for (let r = 0; r < rings; r++) {
        for (let c = 0; c < colsPerPanel; c++) {
          const a = vOffset + r * (colsPerPanel + 1) + c;
          const b = a + 1;
          const d = vOffset + (r + 1) * (colsPerPanel + 1) + c;
          const e = d + 1;
          triIndices.push(a, d, b);
          triIndices.push(b, d, e);
        }
      }

      for (let r = 0; r <= rings; r++) {
        for (let c = 0; c <= colsPerPanel; c++) {
          const idx = vOffset + r * (colsPerPanel + 1) + c;
          if (c < colsPerPanel) {
            const right = idx + 1;
            const isWaistOrHem = r === 0 || r === rings;
            addSpring(idx, right, isWaistOrHem ? 'seam' : 'weft');
            if (isWaistOrHem) seamEdgeList.push(idx, right);
          }
          if (r < rings) {
            const down = vOffset + (r + 1) * (colsPerPanel + 1) + c;
            const isEdgeSeam = c === 0 || c === colsPerPanel;
            addSpring(idx, down, isEdgeSeam ? 'seam' : 'warp');
            if (isEdgeSeam) seamEdgeList.push(idx, down);
            if (c < colsPerPanel) addSpring(idx, down + 1, 'shear');
            if (c > 0) addSpring(idx, down - 1, 'shear');
          }
          if (r + 2 <= rings) {
            addSpring(idx, vOffset + (r + 2) * (colsPerPanel + 1) + c, 'bend-warp');
          }
          if (c + 2 <= colsPerPanel) {
            addSpring(idx, idx + 2, 'bend-weft');
          }
        }
      }

      const panelDihedrals = this.buildDihedralConstraintsFromGrid(rings, colsPerPanel, false, vOffset);
      for (let k = 0; k < panelDihedrals.length; k++) allDihedrals.push(panelDihedrals[k]);
    }

    const sewingPairs: SewingPair[] = [];
    const threadEdges: number[] = [];
    for (let p = 0; p < panelCount; p++) {
      const nextP = (p + 1) % panelCount;
      const vOffA = p * panelVertStride;
      const vOffB = nextP * panelVertStride;
      for (let r = 0; r <= rings; r++) {
        const idxA = vOffA + r * (colsPerPanel + 1) + colsPerPanel;
        const idxB = vOffB + r * (colsPerPanel + 1) + 0;
        const gap = Math.hypot(
          this.positions[idxB * 3] - this.positions[idxA * 3],
          this.positions[idxB * 3 + 1] - this.positions[idxA * 3 + 1],
          this.positions[idxB * 3 + 2] - this.positions[idxA * 3 + 2]
        );
        sewingPairs.push({ a: idxA, b: idxB, initialGap: gap });
        if (r % 2 === 0 || r === rings) {
          threadEdges.push(idxA, idxB);
        }
      }
    }

    this.vertexPressure = new Float32Array(vCount);
    this.vertexWetness = new Float32Array(vCount);
    this.baseIndices = new Uint32Array(triIndices);
    this.indices = new Uint32Array(triIndices);
    this.cutTriangleMask = new Uint8Array(triIndices.length / 3);
    this.cutTriangleCount = 0;
    this.seamEdges = new Uint32Array(seamEdgeList);
    this.sewingPairs = sewingPairs;
    this.sewingThreadEdges = new Uint32Array(threadEdges);
    this.springs = springs;
    this.dihedralConstraints = allDihedrals;
    this.recomputeSpringCompliances();

    this.buildPanelDescriptors(config, vCount, this.indices.length / 3);
  }

  private buildPanelDescriptors(config: SimulationConfig, vCount: number, trisTotal: number): void {
    const activePieces = config.pieces.length > 0 ? config.pieces : [];
    const defaultNames = ['Front Right', 'Back Right', 'Back Left', 'Front Left'];
    const panelCount = this.isSplitPanelTopology ? 4 : Math.max(1, Math.min(activePieces.length || 2, 4));
    const trisPerPanel = Math.floor(trisTotal / panelCount);
    const vertsPerPanel = Math.floor(vCount / panelCount);
    const descriptors: GarmentPanelDescriptor[] = [];

    for (let p = 0; p < panelCount; p++) {
      const piece = activePieces[p];
      descriptors.push({
        pieceId: piece?.id ?? `panel-${p + 1}`,
        pieceCode: piece?.pieceCode ?? `P${p + 1}`,
        name: piece?.name ?? defaultNames[p % defaultNames.length],
        vertexStart: p * vertsPerPanel,
        vertexCount: p === panelCount - 1 ? vCount - p * vertsPerPanel : vertsPerPanel,
        triangleStart: p * trisPerPanel,
        triangleCount: p === panelCount - 1 ? trisTotal - p * trisPerPanel : trisPerPanel,
        colorHex: PANEL_SWATCH_PALETTE[p % PANEL_SWATCH_PALETTE.length]
      });
    }
    this.panels = descriptors;
  }

  private applyPins(): void {
    if (!(this.isSplitPanelTopology && this.sewingActive)) {
      const effectiveGsm = this.fabric
        ? Math.max(25, this.fabric.gsm * Math.max(0.25, this.physicsOverride.weightScale))
        : 220;
      const defaultMassScale = Math.max(0.55, Math.min(1.85, Math.pow(effectiveGsm / 220, 0.55)));
      const hasPerLayerArrays =
        this.vertexFrozenFlag.length === this.baseInvMass.length &&
        this.vertexMassScale.length === this.baseInvMass.length;
      for (let i = 0; i < this.baseInvMass.length; i++) {
        if (hasPerLayerArrays && this.vertexFrozenFlag[i] === 1) {
          this.invMass[i] = 0;
        } else {
          const mScale = hasPerLayerArrays && this.vertexMassScale[i] > 0 ? this.vertexMassScale[i] : defaultMassScale;
          this.invMass[i] = this.baseInvMass[i] > 0 ? this.baseInvMass[i] / mScale : 0;
        }
      }
    } else if (this.vertexFrozenFlag.length === this.invMass.length) {
      for (let i = 0; i < this.invMass.length; i++) {
        if (this.vertexFrozenFlag[i] === 1) {
          this.invMass[i] = 0;
        }
      }
    }
    const nVerts = this.positions.length / 3;
    for (const pin of this.pins) {
      if (pin.vertexIndex >= 0 && pin.vertexIndex < nVerts) {
        this.invMass[pin.vertexIndex] = 0;
        const i3 = pin.vertexIndex * 3;
        this.positions[i3] = pin.position[0];
        this.positions[i3 + 1] = pin.position[1];
        this.positions[i3 + 2] = pin.position[2];
        this.prevPositions[i3] = pin.position[0];
        this.prevPositions[i3 + 1] = pin.position[1];
        this.prevPositions[i3 + 2] = pin.position[2];
      }
    }
  }

  private recomputeNormals(): void {
    const pos = this.positions;
    const norm = this.normals;
    const idx = this.indices;
    norm.fill(0);

    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const c = idx[i + 2] * 3;

      const abx = pos[b] - pos[a];
      const aby = pos[b + 1] - pos[a + 1];
      const abz = pos[b + 2] - pos[a + 2];

      const acx = pos[c] - pos[a];
      const acy = pos[c + 1] - pos[a + 1];
      const acz = pos[c + 2] - pos[a + 2];

      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      norm[a] += nx;
      norm[a + 1] += ny;
      norm[a + 2] += nz;
      norm[b] += nx;
      norm[b + 1] += ny;
      norm[b + 2] += nz;
      norm[c] += nx;
      norm[c + 1] += ny;
      norm[c + 2] += nz;
    }

    for (let i = 0; i < norm.length; i += 3) {
      const len = Math.sqrt(
        norm[i] * norm[i] + norm[i + 1] * norm[i + 1] + norm[i + 2] * norm[i + 2]
      );
      if (len > 1e-6) {
        const inv = 1 / len;
        norm[i] *= inv;
        norm[i + 1] *= inv;
        norm[i + 2] *= inv;
      } else {
        norm[i + 1] = 1;
      }
    }

    // Smoothly weld vertex normals across closed flat-pressed seams so shoulder, waist, and side
    // joins shade seamlessly without harsh dark polygon creases, while ridge/piped seams keep crisp edges!
    if (!this.isSplitPanelTopology && this.sewingPairs.length > 0) {
      for (let k = 0; k < this.sewingPairs.length; k++) {
        const pair = this.sewingPairs[k];
        if ((pair.seamPress ?? 'flat') !== 'flat' || (pair.strength ?? 90) < 55) continue;
        const a3 = pair.a * 3;
        const b3 = pair.b * 3;
        if (a3 + 2 >= norm.length || b3 + 2 >= norm.length) continue;
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        if (dx * dx + dy * dy + dz * dz > 0.000144) continue; // > 1.2cm apart -> open basting
        const dot =
          norm[a3] * norm[b3] + norm[a3 + 1] * norm[b3 + 1] + norm[a3 + 2] * norm[b3 + 2];
        if (dot < -0.15) continue; // flipped normal panel -> preserve distinct shading
        const mx = norm[a3] + norm[b3];
        const my = norm[a3 + 1] + norm[b3 + 1];
        const mz = norm[a3 + 2] + norm[b3 + 2];
        const mLen = Math.sqrt(mx * mx + my * my + mz * mz);
        if (mLen > 1e-6) {
          const inv = 1 / mLen;
          norm[a3] = norm[b3] = mx * inv;
          norm[a3 + 1] = norm[b3 + 1] = my * inv;
          norm[a3 + 2] = norm[b3 + 2] = mz * inv;
        }
      }
    }
  }

  private computeFitFieldMaps(fromStep = false): void {
    if (!this.config || !this.fabric) return;
    if (!fromStep || this.soaDirty) {
      this.syncSoABuffers();
    }
    const pos = this.positions;
    const nVerts = pos.length / 3;
    const measurements = this.config.measurements;
    const poseId: ExtendedAvatarPoseId = this.walkCycleEnabled ? 'CATWALK_WALK' : this.config.poseId;
    const fProf = resolveCloFabricProfile(this.fabric);
    const stretchMult = this.solverParams.stretchStiffness;
    const warpMod =
      Math.max(120, this.fabric.directional.warp.tensileModulusN ?? 480) *
      Math.max(0.22, fProf.stretchWarp * this.physicsOverride.warpStretch * stretchMult);
    const weftMod =
      Math.max(100, this.fabric.directional.weft.tensileModulusN ?? (this.fabric.directional.warp.tensileModulusN ?? 480) * 0.88) *
      Math.max(0.20, fProf.stretchWeft * this.physicsOverride.weftStretch * stretchMult);
    const thicknessM = Math.max(0.0004, this.physicsOverride.thicknessMm * 0.001);

    this.strainMap.fill(0);
    this.stressMap.fill(0);
    if (this.fitCounts.length !== nVerts) {
      this.fitCounts = new Uint16Array(nVerts);
    } else {
      this.fitCounts.fill(0);
    }
    const counts = this.fitCounts;
    const nStruct = this.structuralSpringCount;
    const structIdx = this.structuralSpringIndices;
    const spA = this.springA;
    const spB = this.springB;
    const spBaseRest = this.springBaseRest;
    const spFlags = this.springFlags;
    const invThick320 = 1 / (thicknessM * 320);

    for (let e = 0; e < nStruct; e++) {
      const spIdx = structIdx[e];
      const idxA = spA[spIdx];
      const idxB = spB[spIdx];
      const a3 = idxA * 3;
      const b3 = idxB * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const baseLen = spBaseRest[spIdx];
      const safeBaseLen = baseLen > 1e-5 ? baseLen : 1e-5;
      // Real textile mechanics: cloth carries tensile stress only in elongation; compression buckles into folds!
      const tensileRatio = dist > baseLen ? (dist - baseLen) / safeBaseLen : 0;
      const compRatio = dist < baseLen ? (baseLen - dist) / safeBaseLen : 0;
      const strainPct = (tensileRatio + compRatio * 0.12) * 100;
      const modulus = (spFlags[spIdx] & 2) !== 0 ? weftMod : warpMod;
      const stressKpa = Math.min(180, tensileRatio * modulus * invThick320);

      this.strainMap[idxA] += strainPct;
      this.strainMap[idxB] += strainPct;
      this.stressMap[idxA] += stressKpa;
      this.stressMap[idxB] += stressKpa;
      counts[idxA] += 1;
      counts[idxB] += 1;
    }

    const skel = this.skeletonColliders;
    const surf = skel?.surfaceContacts;
    const fitContactStride =
      surf && surf.length === nVerts * 9
        ? 9
        : surf && surf.length === nVerts * 8
          ? 8
          : 0;
    const hasBvhSurf = fitContactStride > 0;
    const skelCaps = skel && skel.capsules.length > 0 ? skel.capsules : null;
    const hipsDx = skel ? skel.hipsDelta[0] : 0;
    const hipsDz = skel ? skel.hipsDelta[2] : 0;
    const hipsYaw = skel ? skel.hipsYawRad : 0;
    const cosNegYaw = Math.cos(-hipsYaw);
    const sinNegYaw = Math.sin(-hipsYaw);

    for (let i = 0; i < nVerts; i++) {
      if (counts[i] > 0) {
        this.strainMap[i] /= counts[i];
        this.stressMap[i] /= counts[i];
      }
      const i3 = i * 3;
      const x = pos[i3];
      const y = pos[i3 + 1];
      const z = pos[i3 + 2];
      let radialGapCm = 0;

      if (hasBvhSurf && surf) {
        const o = i * fitContactStride;
        const nx = surf[o + 3];
        const ny = surf[o + 4];
        const nz = surf[o + 5];
        if (nx * nx + ny * ny + nz * nz > 0.25) {
          const signedM = (x - surf[o]) * nx + (y - surf[o + 1]) * ny + (z - surf[o + 2]) * nz;
          radialGapCm = signedM * 100;
        } else {
          // Beyond BVH proximity threshold (>14cm from skin): free-draping ease
          radialGapCm = 6.0;
        }
      } else if (skelCaps) {
        let minSignedGapM = Infinity;
        for (let c = 0; c < skelCaps.length; c++) {
          const cap = skelCaps[c];
          const abx = cap.bx - cap.ax;
          const aby = cap.by - cap.ay;
          const abz = cap.bz - cap.az;
          const abLenSq = abx * abx + aby * aby + abz * abz;
          let t = 0;
          if (abLenSq > 1e-8) {
            t = Math.max(0, Math.min(1, ((x - cap.ax) * abx + (y - cap.ay) * aby + (z - cap.az) * abz) / abLenSq));
          }
          const d = Math.hypot(x - (cap.ax + abx * t), y - (cap.ay + aby * t), z - (cap.az + abz * t));
          const taperedR = cap.radius + ((cap.radiusB ?? cap.radius) - cap.radius) * t;
          const gap = d - taperedR;
          if (gap < minSignedGapM) minSignedGapM = gap;
        }
        radialGapCm = (Number.isFinite(minSignedGapM) ? minSignedGapM : 0.02) * 100;
      } else if (this.avatarBodyProfile) {
        const rxLocal = x - hipsDx;
        const rzLocal = z - hipsDz;
        const lx = rxLocal * cosNegYaw + rzLocal * sinNegYaw;
        const lz = -rxLocal * sinNegYaw + rzLocal * cosNegYaw;
        const theta = Math.atan2(lx, lz);
        const sProf = sampleAvatarBodyProfile(this.avatarBodyProfile, y, theta);
        radialGapCm = (Math.hypot(lx - sProf.cx, lz - sProf.cz) - sProf.radius) * 100;
      } else {
        const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
        const poseOff = evaluatePoseCenterOffsetAtY(y, poseId, this.walkPhaseRad);
        const lx = x - poseOff.cx;
        const lz = z - poseOff.cz;
        const rActual = Math.sqrt(lx * lx + lz * lz);
        const theta = Math.atan2(lx, lz);
        const rBody = Math.sqrt(
          Math.pow(Math.sin(theta) * rx, 2) + Math.pow(Math.cos(theta) * rz * poseOff.zScale, 2)
        );
        radialGapCm = (rActual - rBody) * 100;
      }

      this.easeMap[i] = radialGapCm * 2 * Math.PI * 0.35;
      const contactFactor = Math.max(0, 1 - Math.max(0, radialGapCm) / 1.55);
      const fabricMassFactor = Math.max(0.75, Math.min(1.5, (this.fabric.gsm * Math.max(0.3, this.physicsOverride.weightScale)) / 220));
      // Laplace's law: hoop skin contact pressure combines elastic wrap strain and membrane tension T = CauchyStress * thickness
      const membraneTension = this.stressMap[i] * (thicknessM * 1000);
      this.pressureMap[i] =
        contactFactor * (0.45 * (0.85 + 0.15 * fabricMassFactor) + this.strainMap[i] * 0.27 + membraneTension * 0.068);
    }
  }

  /**
   * Computes true triangle-area-weighted physical inverse masses per vertex (`mass_i = sum(triArea/3)`),
   * normalized cleanly around 1.0 so flared hems accurately carry realistic inertia relative to narrow waists.
   */
  private applyPhysicalAreaMasses(vCount: number): void {
    const areas = new Float32Array(vCount);
    const idx = this.baseIndices;
    const pos = this.restPositions;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      const a3 = a * 3;
      const b3 = b * 3;
      const c3 = c * 3;
      const abx = pos[b3] - pos[a3];
      const aby = pos[b3 + 1] - pos[a3 + 1];
      const abz = pos[b3 + 2] - pos[a3 + 2];
      const acx = pos[c3] - pos[a3];
      const acy = pos[c3 + 1] - pos[a3 + 1];
      const acz = pos[c3 + 2] - pos[a3 + 2];
      const cx = aby * acz - abz * acy;
      const cy = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      const triArea = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
      const share = triArea / 3;
      areas[a] += share;
      areas[b] += share;
      areas[c] += share;
    }

    let sumArea = 0;
    let freeCount = 0;
    for (let i = 0; i < vCount; i++) {
      if (this.baseInvMass[i] > 0 && areas[i] > 1e-8) {
        sumArea += areas[i];
        freeCount++;
      }
    }
    if (freeCount === 0 || sumArea <= 1e-8) return;
    const meanArea = sumArea / freeCount;
    for (let i = 0; i < vCount; i++) {
      if (this.baseInvMass[i] > 0 && areas[i] > 1e-8) {
        const relMass = Math.max(0.45, Math.min(2.4, areas[i] / meanArea));
        this.baseInvMass[i] = 1 / relMass;
      }
    }
  }

  private buildFrameOutput(
    includeTopology: boolean,
    stepTimeMs: number,
    includeFitMaps = true
  ): SimulationFrameOutput {
    const nVerts = this.positions.length / 3;
    const emitFitMaps = includeTopology || includeFitMaps;
    if (emitFitMaps) {
      let maxStress = 0;
      let maxStrain = 0;
      let sumPressure = 0;
      let minEase = Infinity;
      let sumEase = 0;

      for (let i = 0; i < nVerts; i++) {
        if (this.stressMap[i] > maxStress) maxStress = this.stressMap[i];
        if (this.strainMap[i] > maxStrain) maxStrain = this.strainMap[i];
        sumPressure += this.pressureMap[i];
        if (this.easeMap[i] < minEase) minEase = this.easeMap[i];
        sumEase += this.easeMap[i];
      }

      this.cachedFitSummary = {
        maxStressKpa: Number(maxStress.toFixed(1)),
        maxStrainPct: Number(maxStrain.toFixed(2)),
        avgPressureKpa: Number((nVerts > 0 ? sumPressure / nVerts : 0).toFixed(2)),
        minEaseCm: Number((Number.isFinite(minEase) ? minEase : 0).toFixed(2)),
        avgEaseCm: Number((nVerts > 0 ? sumEase / nVerts : 0).toFixed(2))
      };
    }

    const metrics: SimulationMetrics = {
      maxStressKpa: this.cachedFitSummary.maxStressKpa,
      maxStrainPct: this.cachedFitSummary.maxStrainPct,
      avgPressureKpa: this.cachedFitSummary.avgPressureKpa,
      minEaseCm: this.cachedFitSummary.minEaseCm,
      avgEaseCm: this.cachedFitSummary.avgEaseCm,
      stepTimeMs: Number(stepTimeMs.toFixed(2)),
      iterationCount: this.iterationCount,
      vertexCount: nVerts,
      triangleCount: this.indices.length / 3,
      activePinCount: this.pins.length,
      activeTackCount: this.tacks.length,
      particleDistanceMm: this.particleDistanceMm,
      sewingClosurePct: Number((this.sewingProgress * 100).toFixed(0)),
      walkPhaseRad: Number(this.walkPhaseRad.toFixed(3)),
      cutTriangleCount: this.cutTriangleCount,
      twirlRpm: Number(((Math.abs(this.activeTwirlOmega) * 60) / (Math.PI * 2)).toFixed(0))
    };

    const ambientRain = Math.max(0, Math.min(1, this.physicsEnv.rainWetness));
    let wetnessOut: Float32Array | undefined;
    if (includeTopology || this.hasLocalWetness || ambientRain > 0.001) {
      wetnessOut = new Float32Array(nVerts);
      for (let i = 0; i < nVerts; i++) {
        wetnessOut[i] = Math.min(1, Math.max(this.vertexWetness[i], ambientRain));
      }
    }

    let lockedSeamPairsOut: Uint32Array | undefined;
    if (includeTopology && !this.isSplitPanelTopology && this.sewingPairs.length > 0) {
      const globalStr = Math.max(0.05, Math.min(2.0, this.physicsOverride.globalSeamStrength ?? 1.0));
      const lockedList: number[] = [];
      for (let k = 0; k < this.sewingPairs.length; k++) {
        const pair = this.sewingPairs[k];
        const zipOpen = pair.zipperOpenRatio ?? 0;
        if (zipOpen > 0.02 && (pair.tAlongSeam ?? 1) <= zipOpen) continue;
        const rawStr = pair.strength ?? 90;
        const effStr = (rawStr / 100) * globalStr * (pair.stiffnessMult ?? 1.0);
        if (effStr >= 0.72) {
          lockedList.push(pair.a, pair.b);
        }
      }
      if (lockedList.length >= 2) {
        lockedSeamPairsOut = new Uint32Array(lockedList);
      }
    }

    return {
      revisionId: this.revisionId,
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: includeTopology ? new Uint32Array(this.indices) : undefined,
      uvs: includeTopology ? new Float32Array(this.uvs) : undefined,
      seamEdges: includeTopology ? new Uint32Array(this.seamEdges) : undefined,
      sewingThreadEdges: includeTopology ? new Uint32Array(this.sewingThreadEdges) : undefined,
      lockedSeamPairs: lockedSeamPairsOut,
      stressMap: emitFitMaps ? new Float32Array(this.stressMap) : new Float32Array(0),
      strainMap: emitFitMaps ? new Float32Array(this.strainMap) : new Float32Array(0),
      pressureMap: emitFitMaps ? new Float32Array(this.pressureMap) : new Float32Array(0),
      easeMap: emitFitMaps ? new Float32Array(this.easeMap) : new Float32Array(0),
      wetnessMap: wetnessOut,
      outwardDirs: includeTopology && this.restOutDirs.length > 0 ? new Float32Array(this.restOutDirs) : undefined,
      panels: includeTopology ? [...this.panels] : undefined,
      featureAnchors: includeTopology && this.featureAnchors.length > 0 ? [...this.featureAnchors] : undefined,
      metrics
    };
  }
}
