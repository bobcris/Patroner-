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
  type SimulationCollisionDiagnostics,
  type SimulationConfig,
  type SimulationFrameOutput,
  type SimulationGrabHandle,
  type SimulationMetrics,
  type SkeletonColliderCapsule,
  type SkeletonColliderFrame,
  type SmockSculptStroke,
  type SoftTissueContactFeedback,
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
import { FABRIC_CHARACTERISTICS_DNA } from '../../../engine/fabric/simulation-fabric-library';
import {
  DatCollisionTruncator,
  buildTriangleFemRestData,
  computeSmoothCoulombFriction,
  type SmoothCoulombResult,
  type TriangleFemRestData
} from './nedo-physics-kernels';
import {
  buildBilateralLegTopology,
  buildOpenBoundaryRimTopology,
  buildQuotientExclusionGraph,
  buildTriangleOrientationTopology,
  createFrontierScratchBuffers,
  evalIpcBarrierStep,
  isQuotientGeodesicNeighbor,
  solveBilateralLegSeparationPass,
  solveDiscreteElasticRimPass,
  solveTriangleInversionBarrierPass,
  type BilateralLegTopology,
  type FrontierScratchBuffers,
  type OpenBoundaryRimTopology,
  type QuotientExclusionGraph,
  type TriangleOrientationTopology
} from './frontier-boundary-topology';
import {
  buildVbdGraphTopology,
  computeOgcGaussMapNormals,
  createVbdScratchBuffers,
  ensureVbdScratchCapacity,
  solveVbdChebyshevPass,
  type VbdGraphTopology,
  type VbdScratchBuffers
} from './vbd-ogc-solver';
import {
  createMembraneViscoelasticState,
  deriveTextileMicrostructureParams,
  solveMicrostructureYarnFemPass,
  type MembraneViscoelasticState,
  type TextileMicrostructureParams
} from './frontier-textile-constitutive';
import {
  applyWetCapillarySkinCling,
  stepCapillaryWickingAndDrip
} from './capillary-moisture-engine';
import {
  evaluateOverTensionAutoTear,
  propagateKnitLadderRunField,
  stepFrayedYarnStrands,
  trySpawnFrayedYarn,
  type FrayedYarnStrand
} from './cloth-fracture-engine';
import {
  AIR_DENSITY_KG_M3,
  buildFabricNativeOverride,
  evaluateDirectionalBendingRigidityNm,
  resolveEffectiveSurfaceParams,
  resolveLiveConstitutiveMaterialSI,
  resolveNativeCloProfile,
  type LiveConstitutiveMaterialSI
} from './physical-constitutive-bridge';
import type {
  Pattern2DDocument,
  Pattern2DSeamPress,
  Pattern2DSeamType
} from '../runtime/pattern-2d-cad-engine';
import {
  compilePattern2DDocumentTo3DMesh,
  type CompiledBandHoop
} from './pattern-2d-mesh-builder';
import {
  accumulateTriangleAeroAndPressureForces,
  applyCalmSleepDampingPass,
  evaluateAvatarRadiusInto,
  integrateVerletSubstepPass,
  solveDihedralBendingPass,
  solveEdgeMidpointCapsulesPass,
  solvePostCollisionStrainAndSeamsPass,
  solveSewingPairsPass,
  solveSkeletonCapsulesBatchPass,
  solveStayTapeHoopsPass,
  solveWarpTethersPass,
  solveXpbdSpringIterationPass,
  type AvatarRadiusScratch
} from './cloth-sim-step-kernels';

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

const _evalRadScratch: AvatarRadiusScratch = { rx: 0.14, rz: 0.11 };
const _evalRadUpScratch: AvatarRadiusScratch = { rx: 0.14, rz: 0.11 };
const _evalRadDnScratch: AvatarRadiusScratch = { rx: 0.14, rz: 0.11 };

interface PoseOffsetScratch {
  cx: number;
  cz: number;
  zScale: number;
}
const _poseOffScratch: PoseOffsetScratch = { cx: 0, cz: 0, zScale: 1 };

function evaluatePoseCenterOffsetInto(
  y: number,
  poseId: ExtendedAvatarPoseId,
  walkPhaseRad: number,
  out: PoseOffsetScratch
): PoseOffsetScratch {
  if (poseId === 'CATWALK_WALK') {
    const sway = Math.sin(walkPhaseRad);
    const stride = Math.cos(walkPhaseRad);
    if (y < 0.96) {
      const legFactor = Math.min(1, (0.96 - y) / 0.62);
      out.cx = sway * 0.032 * (1 - legFactor * 0.35);
      out.cz = stride * 0.085 * legFactor;
      out.zScale = 1 + Math.abs(stride) * 0.24 * legFactor;
      return out;
    }
    const upperFactor = Math.min(1, (y - 0.96) / 0.45);
    out.cx = -sway * 0.014 * upperFactor;
    out.cz = -stride * 0.012 * upperFactor;
    out.zScale = 1;
    return out;
  }
  if (poseId === 'SEATED_90') {
    if (y < 0.86) {
      const t = Math.min(1, (0.86 - y) / 0.44);
      out.cx = 0;
      out.cz = t * 0.14;
      out.zScale = 1 + t * 0.24;
      return out;
    }
    out.cx = 0;
    out.cz = 0;
    out.zScale = 1;
    return out;
  }
  if (poseId === 'RUNWAY_STRIDE') {
    if (y < 0.92) {
      const t = Math.min(1, (0.92 - y) / 0.5);
      out.cx = Math.sin(t * 1.4) * 0.025;
      out.cz = t * 0.045;
      out.zScale = 1 + t * 0.14;
      return out;
    }
    out.cx = 0.008 * Math.max(0, 1.3 - y);
    out.cz = 0;
    out.zScale = 1;
    return out;
  }
  out.cx = 0;
  out.cz = 0;
  out.zScale = 1;
  return out;
}

/**
 * Computes parametric dress-form cross-section radii (meters) at height y (meters, 0 = floor).
 */
export function evaluateAvatarRadiusAtY(
  y: number,
  measurements: BodyMeasurements
): { readonly rx: number; readonly rz: number } {
  evaluateAvatarRadiusInto(y, measurements, _evalRadScratch);
  return { rx: _evalRadScratch.rx, rz: _evalRadScratch.rz };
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
  evaluatePoseCenterOffsetInto(y, poseId, walkPhaseRad, _poseOffScratch);
  return { cx: _poseOffScratch.cx, cz: _poseOffScratch.cz, zScale: _poseOffScratch.zScale };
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
  private skipNextCapsuleVelocity = false;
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
  private capillaryFluxScratch = new Float32Array(0);
  private hasLocalWetness = false;
  private frayedYarns: FrayedYarnStrand[] = [];
  private lastFrayedSegments: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private lastFrayedColors: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private vertexLadderDamage = new Float32Array(0);
  private hasLadderDamage = false;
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
  /** Seated skin-contact elevation (m) for viscoelastic silicone-grip stay-up welt bands (re-seats when grabbed!) */
  private siliconeBandSeatY = new Float32Array(0);
  private springs: SpringConstraint[] = [];
  private dihedralConstraints: DihedralBendConstraint[] = [];

  // Structure-of-Arrays (SoA) TypedArray mirrors for cache-coherent hot-loop XPBD stepping
  private soaDirty = true;
  private springCount = 0;
  private stretchSpringCount = 0;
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
  private dihGain = new Float32Array(0);
  private slotBendWarpGain: number[] = [0.22];
  private slotBendWeftGain: number[] = [0.22];

  // Flat SoA TypedArray mirrors for sewingPairs (zero JS object chasing in inner substep loops)
  private sewCount = 0;
  private sewA = new Int32Array(0);
  private sewB = new Int32Array(0);
  private sewInitGap = new Float32Array(0);
  private sewStrength = new Float32Array(0);
  private sewStiffMult = new Float32Array(0);
  private sewZipOpen = new Float32Array(0);
  private sewTAlong = new Float32Array(0);

  // Zero-allocation substep collision parameter scratch (replaces 6 nested closures inside step())
  private subColHasBvh = false;
  private subColContactStride = 0;
  private subColBvhClearance = 0.0025;
  private subColSkelClearance = 0.004;
  private subColMinClearance = 0.0025;
  private subColSkelFit = 1.06;
  private subColPelvisX = 0;
  private subColPelvisY = 0.94;
  private subColPelvisZ = 0;
  private subColChestX = 0;
  private subColChestZ = 0;
  private subColHipsYaw = 0;
  private subColYawDiff = 0;
  private subColHasYawTwist = false;
  private subColCosHipsYaw = 1;
  private subColSinHipsYaw = 0;
  private subColCosNegHipsYaw = 1;
  private subColSinNegHipsYaw = 0;
  private subColHasRestOutDirs = false;
  private subColActiveCapCount = 0;
  private subColLegCapCount = 0;
  private subColMaxLegCapY = -1e9;
  private subColInvSubsteps = 1;
  private subColSubDt = 1 / 480;
  private subColSubDtSq = (1 / 480) * (1 / 480);
  private subColGravityY = -9.81;
  private subColEffectiveFriction = 0.45;
  private subColFrictionRetain = 0.7;
  private subColStaticFrictionRatio = 1.45;
  private subColStaticStickThreshold = 0.0042;
  private subColStaticStickSq = 0.0042 * 0.0042;
  private subColHasTouchMask = false;
  private subColHasHoopPress = false;
  private subColArchId: GarmentArchetypeId = 'midi-skirt';
  private subColPoseId: ExtendedAvatarPoseId = 'TAILORED_STAND';
  private subColProfMinY = 0;
  private subColProfMaxY = 0;
  private subColProfInvSpanY = 1;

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
  private vertexLayerIndex = new Uint8Array(0);
  private skinTargetPos = new Float32Array(0);
  private prevSkinTargetPos = new Float32Array(0);
  private hasSkinTargetHistory = false;
  private hasLiveSkinTargetsThisFrame = false;
  private needsSkeletonAlign = true;

  // Zero-alloc Müller counting-sort spatial hash tables for cloth self-collision
  private readonly hashTableSize = 4096;
  private hashCellCount = new Int32Array(4096);
  private hashCellStart = new Int32Array(4096);
  private hashCellFill = new Int32Array(4096);
  private hashCellEntries = new Int32Array(0);
  private hashVertKeys = new Int32Array(0);
  // Per-vertex panel ID & CSR cross-panel 1-ring seam exclusion graph so self-collision never explodes sewn seams
  private vertexPanelIndex = new Int16Array(0);
  private seamExcludeStart = new Int32Array(0);
  private seamExcludeList = new Int32Array(0);

  // Reusable per-vertex accumulator for computeFitFieldMaps
  private fitCounts = new Uint16Array(0);

  // NeDO Solver state: adaptive warm-start velocity history, Continuum FEM Dm^-1 rest data,
  // DAT separating-plane collision truncator, and zero-alloc C^1 Coulomb friction scratch
  private prevVelY = new Float32Array(0);
  private hasPrevVelY = false;
  private femRestData: TriangleFemRestData | null = null;
  private femDirty = true;
  private readonly datTruncator = new DatCollisionTruncator();
  private quotientExGraph: QuotientExclusionGraph | null = null;
  private openBoundaryRimTopo: OpenBoundaryRimTopology | null = null;
  private triOrientTopo: TriangleOrientationTopology | null = null;
  private bilateralLegTopo: BilateralLegTopology | null = null;
  private readonly frontierScratch: FrontierScratchBuffers = createFrontierScratchBuffers();
  private vbdTopo: VbdGraphTopology | null = null;
  private readonly vbdScratch: VbdScratchBuffers = createVbdScratchBuffers(0);
  private ogcGaussNormals = new Float32Array(0);
  private readonly coulombScratch: SmoothCoulombResult = {
    rvx: 0,
    rvy: 0,
    rvz: 0,
    isSticking: false
  };

  // True SI physical state, accumulated XPBD Lagrange multipliers, multi-fabric FEM slots & soft-tissue coupling
  private springLambda = new Float32Array(0);
  private dihLambda = new Float32Array(0);
  private dihCreaseMemory = new Float32Array(0);
  private dihHysteresis = new Float32Array(0);
  private dihHystShift = new Float32Array(0);
  private dihWetPlasticization = new Float32Array(0);
  private femLambda = new Float32Array(0);
  private femViscoState: MembraneViscoelasticState | null = null;
  private extForcesXYZ = new Float32Array(0);
  private vertexPlanarAreaM2 = new Float32Array(0);
  private vertexArealDensityKgM2 = new Float32Array(0);
  private vertexMaxWaterKgM2 = new Float32Array(0);
  private vertexGrainRad = new Float32Array(0);
  private vertexContactForceN = new Float32Array(0);
  private totalMassKg = 0;
  private prevRainWetness = 0;
  private slotMaterialsSI: LiveConstitutiveMaterialSI[] = [];
  private slotMicroParams: TextileMicrostructureParams[] = [];
  private slotElastomeric: number[] = [];
  private vertexElastomeric = new Float32Array(0);
  private subColWetFrictionBoost = 0.45;
  private lastFemInvertedTriCount = 0;
  private subColSoftTissueMaxIndentM = 0;
  private lastSoftTissueFeedback: SoftTissueContactFeedback = {
    bustCompressionN: 0,
    waistCompressionN: 0,
    hipCompressionN: 0,
    lowerHipCompressionN: 0,
    thighCompressionN: 0,
    armCompressionN: 0,
    totalContactN: 0,
    meanIndentationMm: 0
  };
  private frameSoftTissueAccum = {
    bustN: 0,
    waistN: 0,
    hipN: 0,
    lowerHipN: 0,
    thighN: 0,
    armN: 0,
    totalContactN: 0,
    indentSumM: 0,
    indentCount: 0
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
    // Seed exact fabric native absolute surface parameters once (eliminates quadratic double-scaling)
    const nativeOv = buildFabricNativeOverride(config.fabric);
    this.physicsOverride = config.physicsOverride
      ? { ...nativeOv, ...config.physicsOverride }
      : nativeOv;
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
    this.frayedYarns = [];
    this.lastFrayedSegments = new Float32Array(0);
    this.lastFrayedColors = new Float32Array(0);
    if (this.vertexLadderDamage.length > 0) this.vertexLadderDamage.fill(0);
    this.hasLadderDamage = false;
    this.lastFrayedColors = new Float32Array(0);
    this.vertexLadderDamage = new Float32Array(0);
    this.hasLadderDamage = false;
    this.prevFrameCapsules = null;
    this.skipNextCapsuleVelocity = true;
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
    const prevFabricId = this.fabric?.id;
    this.fabric = fabric;
    if (override) {
      this.physicsOverride = { ...override };
    } else if (prevFabricId !== fabric.id) {
      this.physicsOverride = buildFabricNativeOverride(fabric);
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
    // so they zip smoothly inward onto the body with true SI inverse masses!
    const nVerts = this.positions.length / 3;
    const defaultRho = this.slotMaterialsSI[0]?.arealDensityKgM2 ?? Math.max(0.02, (this.fabric?.gsm ?? 180) / 1000);
    for (let i = 0; i < nVerts; i++) {
      if (this.vertexFrozenFlag.length === nVerts && this.vertexFrozenFlag[i] === 1) {
        this.invMass[i] = 0;
        continue;
      }
      if (this.baseInvMass[i] === 0) {
        const area = i < this.vertexPlanarAreaM2.length && this.vertexPlanarAreaM2[i] > 1e-7
          ? this.vertexPlanarAreaM2[i]
          : 0.0004;
        const rho = i < this.vertexArealDensityKgM2.length && this.vertexArealDensityKgM2[i] > 0
          ? this.vertexArealDensityKgM2[i]
          : defaultRho;
        const massKg = Math.max(5e-5, area * rho);
        // Keep vertical suspension via top-ring guidance in step(), allow smooth radial closing
        this.invMass[i] = 0.35 / massKg;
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

    // Rigidly keep the existing garment seated at the morphed body's anatomical landmarks
    // (ankle -> knee -> hip -> waist -> bust -> collar) and pre-project any vertices caught
    // inside an expanded body surface — WITHOUT altering any edge/seam rest lengths so the
    // 2D pattern keeps its true cm size!
    const nVerts = Math.floor(this.positions.length / 3);
    if (profile && nVerts > 0 && !this.arrangedExploded) {
      if (prevProfile) {
        // Piecewise-linear anatomical landmark Y-mapping so upper garments, lower garments,
        // and multi-layer outfits all track height / inseam / torso-length morphs accurately!
        const srcStops = [
          0,
          prevProfile.ankleY,
          prevProfile.kneeY,
          prevProfile.hipY,
          prevProfile.waistY,
          prevProfile.bustY,
          prevProfile.collarY,
          prevProfile.yMax
        ];
        const dstStops = [
          0,
          profile.ankleY,
          profile.kneeY,
          profile.hipY,
          profile.waistY,
          profile.bustY,
          profile.collarY,
          profile.yMax
        ];
        const mapLandmarkY = (yVal: number): number => {
          if (yVal <= srcStops[0]) return yVal;
          const last = srcStops.length - 1;
          if (yVal >= srcStops[last]) {
            return yVal + (dstStops[last] - srcStops[last]);
          }
          for (let s = 0; s < last; s++) {
            const s0 = srcStops[s];
            const s1 = srcStops[s + 1];
            if (yVal >= s0 && yVal <= s1) {
              const span = s1 - s0;
              const t = span > 1e-4 ? (yVal - s0) / span : 0;
              return dstStops[s] + (dstStops[s + 1] - dstStops[s]) * t;
            }
          }
          return yVal;
        };
        let anyShift = false;
        for (let s = 1; s < srcStops.length; s++) {
          if (Math.abs(dstStops[s] - srcStops[s]) > 1e-4) {
            anyShift = true;
            break;
          }
        }
        const prevShoulderW = Math.max(0.10, prevProfile.shoulderHalfWidthM || 0.19);
        const nextShoulderW = Math.max(0.10, profile.shoulderHalfWidthM || 0.19);
        const prevHipW = Math.max(0.10, prevProfile.hipRadiusM || 0.175);
        const nextHipW = Math.max(0.10, profile.hipRadiusM || 0.175);
        const upperScaleXZ = Math.max(0.84, Math.min(1.18, nextShoulderW / prevShoulderW));
        const lowerScaleXZ = Math.max(0.84, Math.min(1.18, nextHipW / prevHipW));
        const anyGirthShift = Math.abs(upperScaleXZ - 1) > 0.005 || Math.abs(lowerScaleXZ - 1) > 0.005;

        if (anyShift || anyGirthShift) {
          const prevCollarY = prevProfile.collarY;
          const nextCollarY = profile.collarY;
          const prevWaistY = prevProfile.waistY;
          for (let i = 0; i < nVerts; i++) {
            const i3 = i * 3;
            const curY = this.positions[i3 + 1];
            const mappedY = anyShift ? mapLandmarkY(curY) : curY;
            const dy = Math.max(-0.35, Math.min(0.35, mappedY - curY));
            let nextY = Math.max(0.03, curY + dy);
            let nextRestY = i3 + 1 < this.restPositions.length ? this.restPositions[i3 + 1] : nextY;
            if (anyShift && i3 + 1 < this.restPositions.length) {
              const rY = this.restPositions[i3 + 1];
              const mappedRY = mapLandmarkY(rY);
              const rDy = Math.max(-0.35, Math.min(0.35, mappedRY - rY));
              nextRestY = Math.max(0.03, rY + rDy);
              this.restPositions[i3 + 1] = nextRestY;
            }
            // Keep shoulder/neckline vertices seated cleanly ABOVE the morphed shoulder ridge
            // so rapid XL -> XS height reductions never drop shoulder seams into the upper torso capsule!
            if (anyShift && nextRestY >= nextCollarY - 0.055 && nextY < nextRestY - 0.015) {
              nextY = nextRestY - 0.010;
            }
            this.positions[i3 + 1] = nextY;

            // Smooth horizontal pose tracking when girth expands OR shrinks (pattern spring rest
            // lengths remain 100% unchanged). NEVER scale world Z on bifurcated leg-tube or sleeve
            // vertices during a live walk stride — their world Z is the ±35cm stride/swing offset,
            // NOT torso thickness, so multiplying Z would yank pant legs straight through the shin bone!
            if (anyGirthShift) {
              const upperBlend = Math.max(0, Math.min(1, (curY - prevWaistY) / Math.max(0.18, prevCollarY - prevWaistY)));
              const sXZ = lowerScaleXZ + (upperScaleXZ - lowerScaleXZ) * upperBlend;
              let isLimbVert = false;
              if (this.isPattern2DTopology && i * 2 + 1 < this.restOutDirs.length) {
                const rox = this.restOutDirs[i * 2];
                const roz = this.restOutDirs[i * 2 + 1];
                const rLenSq = rox * rox + roz * roz;
                isLimbVert = rLenSq < 0.55;
              }
              if (!isLimbVert) {
                this.positions[i3] *= sXZ;
                this.positions[i3 + 2] *= sXZ;
              } else if (sXZ > 1.0) {
                // Only widen limb X gently on expansion; never yank striding limb Z!
                this.positions[i3] *= sXZ;
              }
              if (i3 + 2 < this.restPositions.length) {
                this.restPositions[i3] *= sXZ;
                this.restPositions[i3 + 2] *= sXZ;
              }
            }
          }
        }
      }

      // Gently project any cloth vertex now inside the expanded body profile outward to clean clearance.
      // CRITICAL: Respect restOutDirs zone sentinels so bifurcated pant/boxer/brief legs push from
      // their OWN left/right thigh-shin axis (NEVER from the single torso centerline x=0!) and
      // sleeves are left for arm capsules / arm BVH!
      const baseClearanceM = 0.009;
      const yLo = Math.max(0.08, profile.yMin - 0.02);
      const yHi = profile.yMax + 0.02;
      const hasOutDirs = this.restOutDirs.length >= nVerts * 2;
      const hipSplitY = profile.hipY + 0.015;
      const lThigh = profile.limbSegments?.leftThigh;
      const lShin = profile.limbSegments?.leftShin;
      const rThigh = profile.limbSegments?.rightThigh;
      const rShin = profile.limbSegments?.rightShin;

      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const x = this.positions[i3];
        const y = this.positions[i3 + 1];
        const z = this.positions[i3 + 2];
        if (y < yLo || y > yHi) continue;

        let isSleeveVert = false;
        let isLegTubeVert = false;
        if (this.isPattern2DTopology && hasOutDirs) {
          const rox = this.restOutDirs[i * 2];
          const roz = this.restOutDirs[i * 2 + 1];
          const rLenSq = rox * rox + roz * roz;
          if (rLenSq < 0.04) {
            isSleeveVert = true;
          } else if (rLenSq < 0.55) {
            isLegTubeVert = true;
          }
        }
        if (isSleeveVert) continue;

        const layerOff = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;

        if (isLegTubeVert && y < hipSplitY) {
          // If a live posed skeleton is active (e.g. mid-walk), do NOT push leg/underwear vertices
          // against T-pose limbSegments (z=0); the morphed live skeleton capsules + BVH resolve them cleanly!
          if (!this.skeletonColliders) {
            const restX = i3 < this.restPositions.length ? this.restPositions[i3] : x;
            const isLeft = restX >= 0;
            const thighSeg = isLeft ? lThigh : rThigh;
            const shinSeg = isLeft ? lShin : rShin;
            const legT = Math.max(0, Math.min(1, (profile.hipY - y) / Math.max(0.25, profile.hipY - profile.ankleY)));
            const topX = thighSeg ? thighSeg.a[0] : isLeft ? 0.088 : -0.088;
            const botX = shinSeg ? shinSeg.b[0] : thighSeg ? thighSeg.b[0] : isLeft ? 0.075 : -0.075;
            const topZ = thighSeg ? thighSeg.a[2] : 0;
            const botZ = shinSeg ? shinSeg.b[2] : thighSeg ? thighSeg.b[2] : 0;
            const radA = thighSeg ? thighSeg.radiusA : 0.082;
            const radB = shinSeg ? shinSeg.radiusB : thighSeg ? thighSeg.radiusB : 0.048;
            const legCx = topX + (botX - topX) * legT;
            const legCz = topZ + (botZ - topZ) * legT;
            const legMinR = radA + (radB - radA) * legT + baseClearanceM * 0.75 + layerOff;
            const dlx = x - legCx;
            const dlz = z - legCz;
            const d = Math.hypot(dlx, dlz);
            if (d < legMinR && d > 1e-5) {
              let ux = dlx / d;
              let uz = dlz / d;
              if (hasOutDirs) {
                const rox = this.restOutDirs[i * 2];
                const roz = this.restOutDirs[i * 2 + 1];
                const rLen = Math.hypot(rox, roz);
                if (rLen > 0.1 && ux * (rox / rLen) + uz * (roz / rLen) < 0) {
                  ux = rox / rLen;
                  uz = roz / rLen;
                }
              }
              let nextX = legCx + ux * legMinR;
              // Never push medial inner-thigh vertex across x = 0 onto the opposite thigh
              if (isLeft && restX > 0.004 && nextX < 0.002) nextX = 0.002;
              if (!isLeft && restX < -0.004 && nextX > -0.002) nextX = -0.002;
              this.positions[i3] = nextX;
              this.positions[i3 + 2] = legCz + uz * legMinR;
            }
          }
          continue;
        }

        const approxTheta = Math.atan2(x, z);
        const approxSample = sampleAvatarBodyProfile(profile, y, approxTheta);
        const dx = x - approxSample.cx;
        const dz = z - approxSample.cz;
        const r = Math.hypot(dx, dz);
        const exactTheta = r > 1e-5 ? Math.atan2(dx, dz) : approxTheta;
        const sample = sampleAvatarBodyProfile(profile, y, exactTheta);
        const minR = sample.radius + baseClearanceM + layerOff;
        if (r < minR) {
          const ux = r > 1e-5 ? dx / r : Math.sin(exactTheta);
          const uz = r > 1e-5 ? dz / r : Math.cos(exactTheta);
          this.positions[i3] = sample.cx + ux * minR;
          this.positions[i3 + 2] = sample.cz + uz * minR;
          // Follow upward anatomical ramp (e.g. hip sloping up to waist notch) so expanding girth seats waistbands cleanly
          const sampleUp = sampleAvatarBodyProfile(profile, Math.min(profile.yMax, y + 0.014), exactTheta);
          const sampleDn = sampleAvatarBodyProfile(profile, Math.max(profile.yMin, y - 0.014), exactTheta);
          const drDy = (sampleUp.radius - sampleDn.radius) / 0.028;
          if (drDy < -0.04) {
            const radPush = minR - r;
            this.positions[i3 + 1] = Math.min(profile.yMax, y + Math.min(0.024, -drDy * radPush * 0.85));
          }
        }
      }

      // Reset velocity history, capsule CCD history, and DAT broadphase so sudden preset jumps (M -> XL -> XS)
      // never mix pre-morph capsule heights with post-morph expanded radii or inject morph recoil!
      if (this.prevPositions.length === this.positions.length) {
        this.prevPositions.set(this.positions);
      }
      this.prevFrameCapsules = null;
      this.skipNextCapsuleVelocity = true;
      this.datTruncator.invalidate();
      this.recomputeNormals();
      this.computeFitFieldMaps();
    }
  }

  public setPattern2DDocument(
    doc: Pattern2DDocument | null,
    arrangedExploded?: boolean,
    revisionId?: number
  ): SimulationFrameOutput | null {
    if (!this.config) return null;
    if (revisionId !== undefined) {
      this.revisionId = revisionId;
    }
    this.config = {
      ...this.config,
      revisionId: this.revisionId,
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
    this.needsSkeletonAlign = true;

    if (!doc || doc.pieces.length === 0) {
      this.skeletonColliders = null;
    }

    if (this.arrangedExploded) {
      this.buildSplitPanelGarmentMesh(this.config);
    } else {
      this.buildGarmentMesh(this.config);
    }
    if (this.skeletonColliders && !this.isSplitPanelTopology && this.positions.length > 0) {
      // Preliminary align to last known skeleton for immediate render frame;
      // keep needsSkeletonAlign=true so the next fresh live skeleton frame performs authoritative LBS alignment.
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
    if (this.skipNextCapsuleVelocity) {
      this.prevFrameCapsules = null;
      this.skipNextCapsuleVelocity = false;
    } else if (frame && prevFrame && prevFrame.capsules.length === frame.capsules.length) {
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
    const prevConf = prevFrame?.conformalTargets;
    const prevConfMatchesMesh = Boolean(
      prevConf && curVertCount > 0 && prevConf.length === curVertCount * 6
    );
    if (frame && frame.reuseSurfaceContacts && !frame.surfaceContacts && prevSurfMatchesMesh && prevSurf) {
      this.skeletonColliders = {
        ...frame,
        surfaceContacts: prevSurf,
        ...(frame.conformalTargets ? {} : prevConfMatchesMesh && prevConf ? { conformalTargets: prevConf } : {})
      };
    } else {
      this.skeletonColliders = frame;
    }
    if (
      frame &&
      (this.needsSkeletonAlign || !hadPrev) &&
      this.iterationCount === 0 &&
      !this.isSplitPanelTopology &&
      this.positions.length > 0
    ) {
      this.alignMeshToSkeletonFrame(frame);
      this.prevFrameCapsules = null;
      this.needsSkeletonAlign = false;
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

    const cutMode = stroke.mode ?? 'tear';
    const isSnag = cutMode === 'snag';
    const isTearOrSnag = cutMode === 'tear' || isSnag;

    const touchedVerts = new Set<number>();
    let severedCount = 0;

    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.severed) continue;
      if (isSnag && sp.kind !== 'weft' && sp.kind !== 'shear' && sp.kind !== 'bend-weft') {
        continue;
      }
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const mx = (this.positions[a3] + this.positions[b3]) * 0.5;
      const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5;
      const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5;
      for (const seg of segments) {
        const hitDistSq = isSnag
          ? distSqToSeg(mx, seg.ay + (my - seg.ay) * 0.55, mz, seg)
          : distSqToSeg(mx, my, mz, seg);
        if (hitDistSq <= rSq) {
          sp.severed = true;
          severedCount++;
          touchedVerts.add(sp.a);
          touchedVerts.add(sp.b);
          // Disconnect long-range warp tether below severed warp springs so cut flaps hang freely
          if (sp.kind === 'warp') {
            this.tetherTopVertex[sp.b] = -1;
          }
          if (isTearOrSnag && (sp.kind === 'warp' || sp.kind === 'weft' || sp.kind === 'shear')) {
            trySpawnFrayedYarn(this.frayedYarns, sp.a, sp.b, this.positions, 360, isSnag);
          }
          break;
        }
      }
    }

    const totalBaseTris = this.baseIndices.length / 3;
    let newlyCutTris = 0;
    const triRadiusSq = isSnag ? rSq * 0.58 : rSq * 0.85;
    for (let t = 0; t < totalBaseTris; t++) {
      if (this.cutTriangleMask[t]) continue;
      const ia = this.baseIndices[t * 3] * 3;
      const ib = this.baseIndices[t * 3 + 1] * 3;
      const ic = this.baseIndices[t * 3 + 2] * 3;
      const cx = (this.positions[ia] + this.positions[ib] + this.positions[ic]) / 3;
      const cy = (this.positions[ia + 1] + this.positions[ib + 1] + this.positions[ic + 1]) / 3;
      const cz = (this.positions[ia + 2] + this.positions[ib + 2] + this.positions[ic + 2]) / 3;
      for (const seg of segments) {
        const triDistSq = isSnag
          ? distSqToSeg(cx, seg.ay + (cy - seg.ay) * 0.55, cz, seg)
          : distSqToSeg(cx, cy, cz, seg);
        if (triDistSq <= triRadiusSq) {
          this.cutTriangleMask[t] = 1;
          newlyCutTris++;
          break;
        }
      }
    }

    if (newlyCutTris > 0 || severedCount > 0) {
      this.soaDirty = true;
      this.rebuildActiveIndicesFromCutMask();
      // Give cut/torn edge vertices a crisp parting impulse so slashes & frayed tears visibly open immediately
      const partMag = isSnag ? 0.0055 : cutMode === 'tear' ? 0.0062 : 0.004;
      for (const v of touchedVerts) {
        if (this.invMass[v] <= 0) continue;
        const v3 = v * 3;
        const seg = segments[0];
        const midX = (seg.ax + seg.bx) * 0.5;
        const signX = this.positions[v3] >= midX ? 1 : -1;
        this.positions[v3] += signX * partMag;
        this.positions[v3 + 1] -= 0.0022;
      }
      if (isTearOrSnag && touchedVerts.size > 0) {
        const nVerts = Math.floor(this.positions.length / 3);
        if (this.vertexLadderDamage.length !== nVerts) {
          this.vertexLadderDamage = new Float32Array(nVerts);
        }
        if (
          propagateKnitLadderRunField(
            this.vertexLadderDamage,
            Array.from(touchedVerts),
            this.springs,
            isSnag ? 9 : 6,
            isSnag ? 0.82 : 0.72
          )
        ) {
          this.hasLadderDamage = true;
        }
      }
      if (this.frayedYarns.length > 0) {
        const frayRes = stepFrayedYarnStrands(
          this.frayedYarns,
          this.positions,
          this.invMass,
          this.simTimeSec,
          0,
          0
        );
        this.lastFrayedSegments = frayRes.segmentPositions;
        this.lastFrayedColors = frayRes.segmentColors;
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
    this.soaDirty = true;
    this.frayedYarns = [];
    this.lastFrayedSegments = new Float32Array(0);
    this.lastFrayedColors = new Float32Array(0);
    this.vertexLadderDamage.fill(0);
    this.hasLadderDamage = false;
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
    const r = Math.max(0.0005, stroke.radiusM);
    // For sub-centimeter pinpoint pinch (down to 0.5mm), guarantee capture of nearest vertex + tight 1-ring!
    const effCaptureR = Math.max(r, 0.016);
    const rSq = effCaptureR * effCaptureR;
    const str = Math.max(-0.55, Math.min(0.55, stroke.strength));
    if (Math.abs(str) < 1e-4) return;

    const centers: Array<readonly [number, number, number]> = [stroke.center];
    if (stroke.mirrorX && Math.abs(stroke.center[0]) > 0.02) {
      centers.push([-stroke.center[0], stroke.center[1], stroke.center[2]]);
    }

    for (const [cx, cy, cz] of centers) {
      let anyMoved = false;
      let nearestIdx = -1;
      let nearestDistSq = Infinity;
      for (let i = 0; i < nVerts; i++) {
        if (this.invMass[i] <= 0) continue;
        const i3 = i * 3;
        const dx = cx - this.positions[i3];
        const dy = cy - this.positions[i3 + 1];
        const dz = cz - this.positions[i3 + 2];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestIdx = i;
        }
        if (dSq >= rSq || dSq < 1e-9) continue;
        const dist = Math.sqrt(dSq);
        const u = 1 - dist / effCaptureR;
        // Tighter pinpoint falloff when user dials brush down toward 0.5mm..1cm
        const sharpExp = r < 0.012 ? u * u * u : u * u;
        const w = sharpExp * str * 0.34;
        const ox = dx * w;
        const oy = dy * w * 0.45;
        const oz = dz * w;
        this.positions[i3] += ox;
        this.positions[i3 + 1] = Math.max(0.02, this.positions[i3 + 1] + oy);
        this.positions[i3 + 2] += oz;
        this.prevPositions[i3] = this.positions[i3] - ox * 0.2;
        this.prevPositions[i3 + 1] = this.positions[i3 + 1] - oy * 0.2;
        this.prevPositions[i3 + 2] = this.positions[i3 + 2] - oz * 0.2;
        anyMoved = true;
      }
      if (!anyMoved && nearestIdx >= 0 && nearestDistSq < 0.04 * 0.04) {
        const i3 = nearestIdx * 3;
        const ox = (cx - this.positions[i3]) * str * 0.36;
        const oy = (cy - this.positions[i3 + 1]) * str * 0.18;
        const oz = (cz - this.positions[i3 + 2]) * str * 0.36;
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
    this.needsSkeletonAlign = true;
    if (this.skeletonColliders && !this.isSplitPanelTopology) {
      this.alignMeshToSkeletonFrame(this.skeletonColliders);
      this.needsSkeletonAlign = false;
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

    const defaultMat = resolveLiveConstitutiveMaterialSI(
      this.fabric,
      this.physicsOverride,
      stretchMult,
      false,
      0
    );
    const slotMats: LiveConstitutiveMaterialSI[] = [defaultMat];
    const slotFabrics: EnhancedFabricProperty[] = [this.fabric];
    const instanceToSlot = new Map<string, number>();

    if (this.garmentLayerPhysics.size > 0 && this.panels.length > 0) {
      for (const [instId, spec] of this.garmentLayerPhysics.entries()) {
        const nativeSpecOv = buildFabricNativeOverride(spec.fabric);
        const mergedOv: FabricPhysicsOverride = spec.physicsOverride
          ? { ...nativeSpecOv, ...spec.physicsOverride }
          : nativeSpecOv;
        const slotIdx = slotMats.length;
        slotMats.push(
          resolveLiveConstitutiveMaterialSI(
            spec.fabric,
            mergedOv,
            stretchMult,
            Boolean(spec.frozen),
            spec.internalPressureKpa ?? 0
          )
        );
        slotFabrics.push(spec.fabric);
        instanceToSlot.set(instId, slotIdx);
      }
    }

    const computeFabElastomeric = (fab: EnhancedFabricProperty | undefined): number => {
      if (!fab) return 0;
      if (fab.id === 'sheer-hosiery' || fab.id === 'power-lycra') return 1.0;
      if (fab.id === 'power-mesh-elastic') return 0.96;
      if (fab.id === 'stretch-lace') return 0.94;
      const maxStr = Math.max(
        fab.directional?.warp?.stretchPercent ?? 0,
        fab.directional?.weft?.stretchPercent ?? 0,
        fab.directional?.bias?.stretchPercent ?? 0
      );
      const rec = Math.max(
        fab.directional?.warp?.elasticRecoveryPercent ?? 0,
        fab.directional?.weft?.elasticRecoveryPercent ?? 0
      );
      if (fab.stretch === 'high-stretch' && rec >= 85) {
        return Math.max(0.65, Math.min(0.95, (maxStr - 25) / 55));
      }
      if (maxStr >= 32 && rec >= 82) {
        return Math.max(0.35, Math.min(0.75, (maxStr - 22) / 55));
      }
      return 0;
    };
    const slotElast = slotFabrics.map(f => computeFabElastomeric(f));
    this.slotElastomeric = slotElast;

    this.slotMaterialsSI = slotMats;
    this.slotMicroParams = slotMats.map((m, idx) => {
      const fab = slotFabrics[idx] ?? this.fabric;
      const weaveHint = FABRIC_CHARACTERISTICS_DNA[fab.id]?.weaveStructure ?? '';
      const baseMicro = deriveTextileMicrostructureParams(fab, m, weaveHint);
      const elast = slotElast[idx] ?? 0;
      // High-stretch elastomers (40D Hosiery, Power Lycra, Stretch Lace, Power Mesh) act as fluid
      // isotropic hyperelastic membranes rather than rigid woven-crimp cloth sheets!
      const wovenScale = elast >= 0.45 ? Math.max(0.10, 1.0 - elast * 0.88) : 1.0;
      const effMult = strengthenMult * wovenScale;
      if (Math.abs(effMult - 1.0) <= 1e-3) return baseMicro;
      return {
        ...baseMicro,
        eWarpNM: baseMicro.eWarpNM * effMult,
        eWeftNM: baseMicro.eWeftNM * effMult,
        c12NM: baseMicro.c12NM * effMult,
        gShearNM: baseMicro.gShearNM * effMult
      };
    });
    this.subColWetFrictionBoost = this.slotMicroParams[0]?.moistureFrictionBoost ?? 0.45;

    const nVerts = this.baseInvMass.length;
    if (this.vertexGarmentSlot.length !== nVerts) {
      this.vertexGarmentSlot = new Int16Array(nVerts);
      this.vertexElastomeric = new Float32Array(nVerts);
      this.vertexFrozenFlag = new Uint8Array(nVerts);
      this.vertexMassScale = new Float32Array(nVerts);
      this.vertexAirPorosity = new Float32Array(nVerts);
      this.vertexAeroDragMult = new Float32Array(nVerts);
      this.vertexGsmFactor = new Float32Array(nVerts);
      this.vertexLayerPressureAccel = new Float32Array(nVerts);
      this.vertexArealDensityKgM2 = new Float32Array(nVerts);
      this.vertexMaxWaterKgM2 = new Float32Array(nVerts);
    } else if (this.vertexElastomeric.length !== nVerts) {
      this.vertexElastomeric = new Float32Array(nVerts);
    }
    if (this.vertexPlanarAreaM2.length !== nVerts && nVerts > 0) {
      this.applyPhysicalAreaMasses(nVerts);
    }
    this.vertexGarmentSlot.fill(0);
    if (instanceToSlot.size > 0) {
      for (let p = 0; p < this.panels.length; p++) {
        const panel = this.panels[p];
        const slotKey = panel.materialKey ?? panel.garmentInstanceId;
        const slotIdx = slotKey ? instanceToSlot.get(slotKey) : undefined;
        if (slotIdx === undefined) continue;
        const start = Math.max(0, panel.vertexStart);
        const end = Math.min(nVerts, panel.vertexStart + panel.vertexCount);
        this.vertexGarmentSlot.fill(slotIdx, start, end);
      }
    }
    // Rebuild FEM triangle slot assignments whenever material slots update
    this.femDirty = true;

    for (let i = 0; i < nVerts; i++) {
      const slotI = this.vertexGarmentSlot[i];
      const m = slotMats[slotI] ?? defaultMat;
      this.vertexElastomeric[i] = slotElast[slotI] ?? slotElast[0] ?? 0;
      this.vertexFrozenFlag[i] = m.frozen ? 1 : 0;
      this.vertexArealDensityKgM2[i] = m.arealDensityKgM2;
      this.vertexMaxWaterKgM2[i] = m.maxWaterCapacityKgM2;
      this.vertexMassScale[i] = Math.max(0.05, m.arealDensityKgM2 / 0.22);
      this.vertexAirPorosity[i] = m.airPorosity;
      this.vertexAeroDragMult[i] = m.airDragCoeff;
      this.vertexGsmFactor[i] = Math.max(0.08, m.arealDensityKgM2 / 0.22);
      // Store exact SI per-layer pneumatic overpressure [Pa]
      this.vertexLayerPressureAccel[i] = m.extraPressurePa;
    }

    const rainWetNow = Math.max(0, Math.min(1, this.physicsEnv.rainWetness));
    this.recomputeSiInvMasses(rainWetNow);

    // True SI XPBD spring compliances α = 1 / k_SI [m/N = s²/kg]
    const vAreas = this.vertexPlanarAreaM2;
    const hasAreas = vAreas.length === nVerts;
    const regions = this.vertexRegion;
    const regLen = regions.length;
    const maxDrifts = this.vertexMaxDrift;
    const driftLen = maxDrifts.length;
    for (let i = 0; i < this.springs.length; i++) {
      const sp = this.springs[i];
      const slotIdx = sp.a >= 0 && sp.a < nVerts ? this.vertexGarmentSlot[sp.a] : 0;
      const m = slotMats[slotIdx] ?? defaultMat;
      const elast = slotElast[slotIdx] ?? slotElast[0] ?? 0;
      const isLegA = sp.a >= 0 && sp.a < regLen &&
        (regions[sp.a] === GARMENT_REGION.LEFT_LEG || regions[sp.a] === GARMENT_REGION.RIGHT_LEG);
      const isStockingSpring =
        isLegA && sp.a < driftLen && maxDrifts[sp.a] > 0 && maxDrifts[sp.a] <= 0.032;
      // Elastomeric second-skin negative-ease pre-tension guarantees strictly positive 360° hoop tension
      // everywhere (eliminating side-seam fins & loose folds); stockings already carry exact pattern negative ease,
      // while non-stretch wovens on stocking patterns adapt to snug tailored circumference without over-stretch!
      const elastWeftScale =
        elast >= 0.45
          ? (isStockingSpring ? 1.0 - elast * 0.03 : 1.0 - elast * 0.08)
          : isStockingSpring && elast < 0.25
            ? 1.15
            : 1.0;
      const elastWarpScale = elast >= 0.45 ? (isStockingSpring ? 1.0 - elast * 0.015 : 1.0 - elast * 0.03) : 1.0;
      const elastWeftCompBoost = elast >= 0.45 ? 1.0 + elast * 0.45 : 1.0;
      const localStiff = sp.stiffnessScale ?? 1.0;
      const L0 = Math.max(0.002, sp.baseRestLength);
      const areaAvg = hasAreas
        ? 0.5 * ((vAreas[sp.a] || 0.0004) + (vAreas[sp.b] || 0.0004))
        : L0 * L0;
      const wTribRatio = Math.max(0.25, Math.min(3.5, Math.sqrt(Math.max(1e-6, areaAvg)) / L0));

      if (sp.kind === 'warp') {
        const kSi = m.eWarpNM * wTribRatio * strengthenMult * localStiff;
        sp.compliance = Math.min(0.08, Math.max(1e-7, 1 / Math.max(20, kSi)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor * elastWarpScale;
      } else if (sp.kind === 'weft') {
        const kSi = m.eWeftNM * wTribRatio * strengthenMult * localStiff;
        sp.compliance = Math.min(0.12, Math.max(1e-7, (1 / Math.max(15, kSi)) * elastWeftCompBoost));
        sp.restLength = sp.baseRestLength * m.shrinkFactor * elastWeftScale;
      } else if (sp.kind === 'seam') {
        const kSi = Math.max(m.eWarpNM, m.eWeftNM) * 2.2 * wTribRatio * strengthenMult * localStiff;
        sp.compliance = Math.min(0.02, Math.max(5e-8, (1 / Math.max(100, kSi)) * (1.0 + elast * 0.35)));
        sp.restLength = sp.baseRestLength * m.shrinkFactor * m.seamTension * elastWeftScale;
      } else if (sp.kind === 'shear') {
        const kSi = m.gShearNM * wTribRatio * strengthenMult * localStiff;
        sp.compliance = Math.min(0.32, Math.max(2e-6, (1 / Math.max(10, kSi)) * elastWeftCompBoost));
        sp.restLength = sp.baseRestLength * m.shrinkFactor * elastWeftScale;
      } else if (sp.kind === 'bend-warp') {
        const kBend = ((4 * m.bWarpNm) / (L0 * L0)) * strengthenMult * pleatStiffMult * localStiff;
        sp.compliance = Math.min(1e6, Math.max(1e-4, (1 / Math.max(1e-5, kBend)) * (1.0 + elast * 16.0)));
      } else {
        const kBend = ((4 * m.bWeftNm) / (L0 * L0)) * strengthenMult * pleatStiffMult * localStiff;
        sp.compliance = Math.min(1e6, Math.max(1e-4, (1 / Math.max(1e-5, kBend)) * (1.0 + elast * 16.0)));
      }
    }

    // True SI Discrete-Shell Dihedral Bending Compliances α_bend = h_e / (B(θ) * l_e) [rad²/(N·m)]
    const refPos =
      this.planarRestPositions && this.planarRestPositions.length === this.restPositions.length
        ? this.planarRestPositions
        : this.restPositions;
    const hasGrain = this.vertexGrainRad.length === nVerts;
    for (let k = 0; k < this.dihedralConstraints.length; k++) {
      const dc = this.dihedralConstraints[k];
      const slotIdx = dc.p1 >= 0 && dc.p1 < nVerts ? this.vertexGarmentSlot[dc.p1] : 0;
      const m = slotMats[slotIdx] ?? defaultMat;
      const elast = slotElast[slotIdx] ?? slotElast[0] ?? 0;
      const localStiff = dc.stiffnessScale ?? 1.0;

      // Compute exact hinge rest length l_e and mean altitude h_e = 2*(A1+A2)/(3*l_e)
      const i1 = dc.p1 * 3;
      const i2 = dc.p2 * 3;
      const i3 = dc.p3 * 3;
      const i4 = dc.p4 * 3;
      const ex = refPos[i2] - refPos[i1];
      const ey = refPos[i2 + 1] - refPos[i1 + 1];
      const ez = refPos[i2 + 2] - refPos[i1 + 2];
      const lEdge = Math.max(0.002, Math.hypot(ex, ey, ez));

      const a1x = refPos[i3] - refPos[i1];
      const a1y = refPos[i3 + 1] - refPos[i1 + 1];
      const a1z = refPos[i3 + 2] - refPos[i1 + 2];
      const c1x = a1y * ez - a1z * ey;
      const c1y = a1z * ex - a1x * ez;
      const c1z = a1x * ey - a1y * ex;
      const area1 = 0.5 * Math.hypot(c1x, c1y, c1z);

      const a2x = refPos[i4] - refPos[i1];
      const a2y = refPos[i4 + 1] - refPos[i1 + 1];
      const a2z = refPos[i4 + 2] - refPos[i1 + 2];
      const c2x = ey * a2z - ez * a2y;
      const c2y = ez * a2x - ex * a2z;
      const c2z = ex * a2y - ey * a2x;
      const area2 = 0.5 * Math.hypot(c2x, c2y, c2z);

      const hMean = Math.max(0.0015, (2 * (area1 + area2)) / (3 * lEdge));
      // Directional bending rigidity B(θ) honoring grainline rotation + hinge orientation
      const baseTheta = dc.orientation === 'warp' ? 0 : Math.PI * 0.5;
      const grainRad = hasGrain ? this.vertexGrainRad[dc.p1] : 0;
      const theta = baseTheta + grainRad;
      const bThetaNm = evaluateDirectionalBendingRigidityNm(m, Math.cos(theta), Math.sin(theta));
      const kPhiNm = Math.max(1e-7, (bThetaNm * lEdge * strengthenMult * pleatStiffMult * localStiff) / hMean);
      // Pure elastomeric membranes have virtually zero cloth bending rigidity so they melt seamlessly onto skin!
      dc.compliance = Math.min(1e7, Math.max(1e-2, (1 / kPhiNm) * (1.0 + elast * 24.0)));
    }

    this.slotBendWarpGain = slotMats.map((m, idx) => {
      const elast = slotElast[idx] ?? 0;
      return Math.min(0.95, Math.max(0.03, Math.pow(m.bWarpNm / 1e-4, 0.25) * (1.0 - elast * 0.90)));
    });
    this.slotBendWeftGain = slotMats.map((m, idx) => {
      const elast = slotElast[idx] ?? 0;
      return Math.min(0.95, Math.max(0.03, Math.pow(m.bWeftNm / 1e-4, 0.25) * (1.0 - elast * 0.90)));
    });
    this.soaDirty = true;
    this.syncSoABuffers();
  }

  /**
   * Computes exact SI inverse vertex masses w_i = 1 / m_i [kg⁻¹] from planar 2D Voronoi area A_i,
   * fabric areal density ρ [kg/m²], and local/rain water absorption mass Δm_i = A_i * W_max * wet_i.
   * Updates `this.totalMassKg`.
   */
  private recomputeSiInvMasses(rainWet = 0): void {
    const nVerts = this.baseInvMass.length;
    if (nVerts === 0) {
      this.totalMassKg = 0;
      return;
    }
    if (this.invMass.length !== nVerts) {
      this.invMass = new Float32Array(nVerts);
    }
    const defaultRho =
      this.slotMaterialsSI[0]?.arealDensityKgM2 ?? Math.max(0.015, ((this.fabric?.gsm ?? 180) * Math.max(0.1, this.physicsOverride.weightScale)) / 1000);
    const defaultWater = this.slotMaterialsSI[0]?.maxWaterCapacityKgM2 ?? defaultRho * 1.2;
    const hasAreas = this.vertexPlanarAreaM2.length === nVerts;
    const hasRho = this.vertexArealDensityKgM2.length === nVerts;
    const hasWater = this.vertexMaxWaterKgM2.length === nVerts;
    const hasWet = this.vertexWetness.length === nVerts;
    const hasFrozen = this.vertexFrozenFlag.length === nVerts;
    const canWriteInvMass = !(this.isSplitPanelTopology && this.sewingActive);

    let sumMassKg = 0;
    for (let i = 0; i < nVerts; i++) {
      const area = hasAreas && this.vertexPlanarAreaM2[i] > 1e-8 ? this.vertexPlanarAreaM2[i] : 0.0004;
      const rho = hasRho && this.vertexArealDensityKgM2[i] > 0 ? this.vertexArealDensityKgM2[i] : defaultRho;
      const maxW = hasWater ? this.vertexMaxWaterKgM2[i] : defaultWater;
      const localWet = hasWet ? this.vertexWetness[i] : 0;
      const effWet = rainWet > localWet ? rainWet : localWet;
      const vertexMassKg = Math.max(1e-7, area * (rho + maxW * effWet));
      sumMassKg += vertexMassKg;

      if (hasFrozen && this.vertexFrozenFlag[i] === 1) {
        this.invMass[i] = 0;
      } else if (canWriteInvMass) {
        this.invMass[i] = this.baseInvMass[i] <= 0 ? 0 : 1 / vertexMassKg;
      }
    }
    this.totalMassKg = sumMassKg;

    if (canWriteInvMass) {
      for (let p = 0; p < this.pins.length; p++) {
        const vi = this.pins[p].vertexIndex;
        if (vi >= 0 && vi < nVerts) {
          this.invMass[vi] = 0;
        }
      }
    }
  }

  /**
   * Synchronizes flat TypedArray Structure-of-Arrays mirrors from `springs`,
   * `dihedralConstraints`, and `tetherTopVertex` so the inner XPBD loop runs
   * with zero object-property chasing or string comparisons.
   */
  private syncSoABuffers(): void {
    const rawCount = this.springs.length;
    if (this.springA.length < rawCount) {
      this.springA = new Int32Array(rawCount);
      this.springB = new Int32Array(rawCount);
      this.springRest = new Float32Array(rawCount);
      this.springBaseRest = new Float32Array(rawCount);
      this.springComp = new Float32Array(rawCount);
      this.springFlags = new Uint8Array(rawCount);
      this.structuralSpringIndices = new Int32Array(rawCount);
      this.stayTapeSpringIndices = new Int32Array(rawCount);
    }
    if (this.springLambda.length < rawCount) {
      this.springLambda = new Float32Array(rawCount);
    }

    // Partition active (non-severed) springs into TWO contiguous cache-coherent blocks:
    //   [0 .. stretchSpringCount)     -> structural / shear / seam springs (solved every XPBD iteration)
    //   [stretchSpringCount .. count) -> bending springs (solved once per substep)
    let writeIdx = 0;
    let structCount = 0;
    let stayCount = 0;
    for (let i = 0; i < rawCount; i++) {
      const sp = this.springs[i];
      if (sp.severed) continue;
      if (sp.kind === 'bend-warp' || sp.kind === 'bend-weft') continue;
      const dst = writeIdx++;
      this.springA[dst] = sp.a;
      this.springB[dst] = sp.b;
      this.springRest[dst] = sp.restLength;
      this.springBaseRest[dst] = sp.baseRestLength;
      this.springComp[dst] = sp.compliance;
      const isStruct = sp.kind === 'warp' || sp.kind === 'weft' || sp.kind === 'seam';
      const isWeft = sp.kind === 'weft';
      const isStay = Boolean(sp.isStayTape);
      this.springFlags[dst] = (isStruct ? 1 : 0) | (isWeft ? 2 : 0) | (isStay ? 16 : 0);
      if (isStruct) {
        this.structuralSpringIndices[structCount++] = dst;
      }
      if (isStay) {
        this.stayTapeSpringIndices[stayCount++] = dst;
      }
    }
    this.stretchSpringCount = writeIdx;

    for (let i = 0; i < rawCount; i++) {
      const sp = this.springs[i];
      if (sp.severed) continue;
      if (sp.kind !== 'bend-warp' && sp.kind !== 'bend-weft') continue;
      const dst = writeIdx++;
      this.springA[dst] = sp.a;
      this.springB[dst] = sp.b;
      this.springRest[dst] = sp.restLength;
      this.springBaseRest[dst] = sp.baseRestLength;
      this.springComp[dst] = sp.compliance;
      this.springFlags[dst] = 8;
    }
    this.springCount = writeIdx;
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
      this.dihGain = new Float32Array(nDih);
    }
    if (this.dihLambda.length < nDih) {
      this.dihLambda = new Float32Array(nDih);
    }
    if (this.dihCreaseMemory.length < nDih) {
      this.dihCreaseMemory = new Float32Array(nDih);
    }
    if (this.dihHysteresis.length < nDih) {
      this.dihHysteresis = new Float32Array(nDih);
      this.dihHystShift = new Float32Array(nDih);
      this.dihWetPlasticization = new Float32Array(nDih);
    }
    const nSlotVerts = this.vertexGarmentSlot.length;
    const defWarpGain = this.slotBendWarpGain[0] ?? 0.22;
    const defWeftGain = this.slotBendWeftGain[0] ?? 0.22;
    const defCrease = this.slotMaterialsSI[0]?.creaseMemory ?? 0.2;
    const defHyst = this.slotMicroParams[0]?.bendHysteresisRatio ?? 0.22;
    const defWetPlas = this.slotMicroParams[0]?.moistureBendPlasticization ?? 0.32;
    for (let k = 0; k < nDih; k++) {
      const dc = this.dihedralConstraints[k];
      this.dihP1[k] = dc.p1;
      this.dihP2[k] = dc.p2;
      this.dihP3[k] = dc.p3;
      this.dihP4[k] = dc.p4;
      this.dihRest[k] = dc.restAngle;
      this.dihComp[k] = dc.compliance;
      const isWarp = dc.orientation === 'warp';
      this.dihIsWarp[k] = isWarp ? 1 : 0;
      const slotIdx = dc.p1 >= 0 && dc.p1 < nSlotVerts ? this.vertexGarmentSlot[dc.p1] : 0;
      this.dihGain[k] = isWarp
        ? (this.slotBendWarpGain[slotIdx] ?? defWarpGain)
        : (this.slotBendWeftGain[slotIdx] ?? defWeftGain);
      this.dihCreaseMemory[k] = this.slotMaterialsSI[slotIdx]?.creaseMemory ?? defCrease;
      const micro = this.slotMicroParams[slotIdx];
      this.dihHysteresis[k] = micro ? micro.bendHysteresisRatio : defHyst;
      this.dihWetPlasticization[k] = micro ? micro.moistureBendPlasticization : defWetPlas;
    }

    const nVerts = this.positions.length / 3;
    if (this.extForcesXYZ.length < nVerts * 3) {
      this.extForcesXYZ = new Float32Array(nVerts * 3);
    }
    if (this.vertexContactForceN.length < nVerts) {
      this.vertexContactForceN = new Float32Array(nVerts);
    }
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
    const nSew = this.sewingPairs.length;
    this.sewCount = nSew;
    if (this.sewA.length < nSew) {
      this.sewA = new Int32Array(nSew);
      this.sewB = new Int32Array(nSew);
      this.sewInitGap = new Float32Array(nSew);
      this.sewStrength = new Float32Array(nSew);
      this.sewStiffMult = new Float32Array(nSew);
      this.sewZipOpen = new Float32Array(nSew);
      this.sewTAlong = new Float32Array(nSew);
    }
    for (let k = 0; k < nSew; k++) {
      const pair = this.sewingPairs[k];
      this.sewA[k] = pair.a;
      this.sewB[k] = pair.b;
      this.sewInitGap[k] = pair.initialGap;
      this.sewStrength[k] = pair.strength ?? 90;
      this.sewStiffMult[k] = pair.stiffnessMult ?? 1.0;
      this.sewZipOpen[k] = pair.zipperOpenRatio ?? 0;
      this.sewTAlong[k] = pair.tAlongSeam ?? 1;
    }

    if (this.hashCellEntries.length < nVerts) {
      this.hashCellEntries = new Int32Array(nVerts);
      this.hashVertKeys = new Int32Array(nVerts);
    }

    // Rebuild frontier differential-geometry & quotient-manifold topologies once per topology change
    if (nVerts >= 3 && this.indices.length >= 3) {
      this.quotientExGraph = buildQuotientExclusionGraph(nVerts, this.indices, this.sewingPairs);
      this.datTruncator.setQuotientExclusionGraph(this.quotientExGraph);
      this.openBoundaryRimTopo = buildOpenBoundaryRimTopology(
        nVerts,
        this.indices,
        this.sewingPairs,
        this.restPositions
      );
      this.triOrientTopo = buildTriangleOrientationTopology(
        nVerts,
        this.indices,
        this.restPositions,
        this.planarRestPositions
      );
      this.bilateralLegTopo = buildBilateralLegTopology(
        nVerts,
        this.vertexRegion,
        GARMENT_REGION.LEFT_LEG,
        GARMENT_REGION.RIGHT_LEG,
        this.panels,
        this.sewingPairs,
        this.restPositions
      );
      this.vbdTopo = buildVbdGraphTopology(
        nVerts,
        this.springA,
        this.springB,
        this.stretchSpringCount,
        this.sewA,
        this.sewB,
        this.sewCount
      );
      ensureVbdScratchCapacity(this.vbdScratch, nVerts);
      if (this.ogcGaussNormals.length < nVerts * 3) {
        this.ogcGaussNormals = new Float32Array(nVerts * 3);
      }
    } else {
      this.quotientExGraph = null;
      this.datTruncator.setQuotientExclusionGraph(null);
      this.openBoundaryRimTopo = null;
      this.triOrientTopo = null;
      this.bilateralLegTopo = null;
      this.vbdTopo = null;
    }
    this.frontierScratch.hasPrevRimVel = false;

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
    const fProf = resolveNativeCloProfile(this.fabric);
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

    // Universal gravitational acceleration (SI m/s² — NEVER scaled by fabric GSM or wetness!)
    const gravityY = envGravityBase * gravityScale;

    // Single-application absolute surface parameters (eliminates quadratic friction/damping/buckling distortion)
    const surfParams = resolveEffectiveSurfaceParams(
      fProf,
      ov,
      env,
      this.strengthenActive,
      envDragBoost
    );
    const damping = surfParams.velocityDamping;
    const effectiveFriction = surfParams.effectiveFriction;
    const frictionRetain = surfParams.frictionRetain;
    const effBucklingStiffness = surfParams.bucklingStiffness;
    const buckleThresholdRad = surfParams.buckleThresholdRad;
    const staticFrictionRatio = surfParams.staticFrictionRatio;
    const airPorosity = Math.max(0.01, Math.min(0.95, fProf.airPermeability ?? 0.35));
    const airNormalDrag = 0;
    const elasticRecScale = Math.max(0.1, Math.min(3.0, ov.elasticRecoveryScale ?? 1.0));
    const primaryElastomeric = this.slotElastomeric[0] ?? 0;
    const allPureElastomer =
      this.slotElastomeric.length > 0 && this.slotElastomeric.every(e => e >= 0.78);
    const maxFabricStretch = this.strengthenActive
      ? 1.04
      : Math.max(
          primaryElastomeric >= 0.45 ? 1.44 : 1.015,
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

    // True SI pneumatic internal pressure [Pa] (1 kPa = 1000 Pa, supports +25 kPa puffer & -5 kPa vacuum)
    const globalPressurePa = Math.max(-5, Math.min(25, cons.internalPressureKpa)) * 1000;
    const globalPressureAccel = globalPressurePa;
    const rainWet = Math.max(0, Math.min(1, env.rainWetness));

    const pos = this.positions;
    const prev = this.prevPositions;
    const norm = this.normals;
    const invM = this.invMass;
    const nVerts = pos.length / 3;

    // Coupled Porous-Media Washburn Capillary Wicking, Gravity Percolation Drip & Evaporation PDE:
    // Strictly zero-cost early-out when garment is completely dry; updates SI vertex masses when wet.
    if (this.hasLocalWetness || rainWet > 0.001) {
      if (this.vertexWetness.length < nVerts) {
        this.vertexWetness = new Float32Array(nVerts);
      }
      if (this.capillaryFluxScratch.length < nVerts) {
        this.capillaryFluxScratch = new Float32Array(nVerts);
      }
      const capDiff = this.slotMicroParams[0]?.capillaryDiffusivityM2S ?? 3.5e-5;
      const wetStats = stepCapillaryWickingAndDrip(
        this.vertexWetness,
        pos,
        nVerts,
        this.springA,
        this.springB,
        this.springRest,
        this.stretchSpringCount,
        clampedDt,
        capDiff,
        rainWet,
        windMag,
        this.capillaryFluxScratch
      );
      this.hasLocalWetness = wetStats.hasActiveWetness;
      this.recomputeSiInvMasses(rainWet);
    } else if (Math.abs(rainWet - this.prevRainWetness) > 1e-4) {
      this.recomputeSiInvMasses(rainWet);
    }
    this.prevRainWetness = rainWet;

    if (this.vertexContactForceN.length < nVerts) {
      this.vertexContactForceN = new Float32Array(nVerts);
    }
    this.vertexContactForceN.fill(0, 0, nVerts);
    this.frameSoftTissueAccum.bustN = 0;
    this.frameSoftTissueAccum.waistN = 0;
    this.frameSoftTissueAccum.hipN = 0;
    this.frameSoftTissueAccum.lowerHipN = 0;
    this.frameSoftTissueAccum.thighN = 0;
    this.frameSoftTissueAccum.armN = 0;
    this.frameSoftTissueAccum.totalContactN = 0;
    this.frameSoftTissueAccum.indentSumM = 0;
    this.frameSoftTissueAccum.indentCount = 0;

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
        const sx = synced[i3];
        const sy = synced[i3 + 1];
        const sz = synced[i3 + 2];
        if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz)) continue;
        const dx = sx - pos[i3];
        const dy = sy - pos[i3 + 1];
        const dz = sz - pos[i3 + 2];
        const diffSq = dx * dx + dy * dy + dz * dz;
        if (diffSq > 6.25e-8) {
          // Smooth C^1 ramp from 0.25mm -> 1.8mm eliminates the hard 1.2mm step-function
          // boundary chatter while preserving tangential glide and killing inward rebound velocity!
          const diff = Math.sqrt(diffSq);
          const u = Math.min(1, (diff - 0.00025) / 0.00155);
          const blend = (u * u * (3 - 2 * u)) * 0.90;
          if (blend <= 1e-4) continue;
          // Cap single-frame sync pull at 65mm so spawning a new layer mid-walk never teleports a vertex
          const stepScale = diff * blend > 0.065 ? 0.065 / diff : blend;
          const oldVx = pos[i3] - prev[i3];
          const oldVy = pos[i3 + 1] - prev[i3 + 1];
          const oldVz = pos[i3 + 2] - prev[i3 + 2];
          const nx = pos[i3] + dx * stepScale;
          const ny = Math.max(0.02, pos[i3 + 1] + dy * stepScale);
          const nz = pos[i3 + 2] + dz * stepScale;
          pos[i3] = nx;
          pos[i3 + 1] = ny;
          pos[i3 + 2] = nz;
          // Project out only the inward-normal component of old velocity; gently damp tangential slip
          const invD = 1 / diff;
          const nux = dx * invD;
          const nuy = dy * invD;
          const nuz = dz * invD;
          const vDotN = oldVx * nux + oldVy * nuy + oldVz * nuz;
          const dampTan = 1 - 0.55 * blend;
          let keepVx = oldVx * dampTan;
          let keepVy = oldVy * dampTan;
          let keepVz = oldVz * dampTan;
          if (vDotN < 0) {
            // Vertex was moving INTO skin -> cancel inward normal momentum completely!
            const cancel = -vDotN * dampTan;
            keepVx += nux * cancel;
            keepVy += nuy * cancel;
            keepVz += nuz * cancel;
          }
          prev[i3] = nx - keepVx;
          prev[i3 + 1] = Math.max(0.02, ny - keepVy);
          prev[i3 + 2] = nz - keepVz;
        }
      }
      // Consume snapshot once so subsequent frames without new sync do not re-apply stale coords
      (skel as { syncedPositions?: Float32Array }).syncedPositions = undefined;
    }

    // Precompute live 2-bone LBS skin targets ONCE per frame for articulated garments
    const isArticulatedLive =
      !this.isSplitPanelTopology &&
      this.isArticulatedTopology &&
      Boolean(skel && (skel.waistAnchor || skel.bustAnchor)) &&
      this.vertexBoneA.length >= nVerts;
    if (isArticulatedLive && skel) {
      if (this.skinTargetPos.length < nVerts * 3) {
        this.skinTargetPos = new Float32Array(nVerts * 3);
        this.prevSkinTargetPos = new Float32Array(nVerts * 3);
        this.hasSkinTargetHistory = false;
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
      } else {
        // Detect mesh-wide pose discontinuities (Stand->Walk clip switch, animation loop wrap, or large frame step)
        // and shift ALL vertices atomically BEFORE the substep loop so a per-vertex threshold can NEVER split
        // adjacent vertices across a limb boundary and shred the garment!
        const pTarget = this.prevSkinTargetPos;
        let maxJumpSq = 0;
        for (let i = 0; i < nVerts; i++) {
          const i3 = i * 3;
          const jx = sTarget[i3] - pTarget[i3];
          const jy = sTarget[i3 + 1] - pTarget[i3 + 1];
          const jz = sTarget[i3 + 2] - pTarget[i3 + 2];
          const jSq = jx * jx + jy * jy + jz * jz;
          if (jSq > maxJumpSq) maxJumpSq = jSq;
        }
        if (maxJumpSq > 0.0064) {
          const snapFull = maxJumpSq > 0.16;
          for (let i = 0; i < nVerts; i++) {
            const i3 = i * 3;
            if (snapFull || (this.baseInvMass[i] === 0 && invM[i] === 0)) {
              pos[i3] = sTarget[i3];
              pos[i3 + 1] = sTarget[i3 + 1];
              pos[i3 + 2] = sTarget[i3 + 2];
              prev[i3] = sTarget[i3];
              prev[i3 + 1] = sTarget[i3 + 1];
              prev[i3 + 2] = sTarget[i3 + 2];
            } else {
              const jx = sTarget[i3] - pTarget[i3];
              const jy = sTarget[i3 + 1] - pTarget[i3 + 1];
              const jz = sTarget[i3 + 2] - pTarget[i3 + 2];
              const nx = pos[i3] + jx;
              const ny = Math.max(0.02, pos[i3 + 1] + jy);
              const nz = pos[i3 + 2] + jz;
              pos[i3] = nx;
              pos[i3 + 1] = ny;
              pos[i3 + 2] = nz;
              // Zero velocity impulse on atomic pose switch while preserving local draped offset
              prev[i3] = nx;
              prev[i3 + 1] = ny;
              prev[i3 + 2] = nz;
            }
          }
          pTarget.set(sTarget.subarray(0, nVerts * 3));
        }
      }
    }
    this.hasLiveSkinTargetsThisFrame =
      isArticulatedLive && this.hasSkinTargetHistory && this.skinTargetPos.length >= nVerts * 3;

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

    // Check whether intrinsic skin-bound conformal second-skin targets cover this mesh
    // (tight elastomeric stockings & lingerie: zero cloth lag, zero walking poke-through, full grab peel-off!)
    const conformalTargets =
      !this.isSplitPanelTopology &&
      (this.config.construction?.fitEaseCm ?? 0) <= 1.2 &&
      skel?.conformalTargets &&
      skel.conformalTargets.length === nVerts * 6
        ? skel.conformalTargets
        : null;
    let allVertsFullyConformal = false;
    if (
      conformalTargets &&
      !grab &&
      !this.hasLadderDamage &&
      this.cutTriangleCount === 0 &&
      this.pins.length === 0 &&
      !this.sewingActive
    ) {
      allVertsFullyConformal = true;
      for (let i = 0; i < nVerts; i++) {
        const o6 = i * 6;
        const cnx = conformalTargets[o6 + 3];
        const cny = conformalTargets[o6 + 4];
        const cnz = conformalTargets[o6 + 5];
        if (cnx * cnx + cny * cny + cnz * cnz < 0.25) {
          allVertsFullyConformal = false;
          break;
        }
      }
    }

    const effectiveSubsteps = allVertsFullyConformal ? 0 : substeps;
    for (let s = 0; s < effectiveSubsteps; s++) {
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

          const reg = regions[i];
          const isLegReg = reg === GARMENT_REGION.LEFT_LEG || reg === GARMENT_REGION.RIGHT_LEG;
          const isStockingLeg =
            isLegReg &&
            (this.fabric?.id === 'sheer-hosiery' ||
              (i < this.vertexMaxDrift.length &&
                this.vertexMaxDrift[i] > 0 &&
                this.vertexMaxDrift[i] <= 0.032));
          const jumpSq = dFrameX * dFrameX + dFrameY * dFrameY + dFrameZ * dFrameZ;
          if (jumpSq > (isStockingLeg ? 1e-10 : 0.00018 * 0.00018)) {
            // Zero-leak limb-coupled inertial follow-through: sub-0.18mm micro-motion accumulates cleanly
            // in prevSkinTargetPos instead of leaking, while tight hosiery rides 100% coaxially with moving legs!
            const isBaseLayer = i < this.vertexLayerIndex.length && this.vertexLayerIndex[i] === 0;
            let followW = isBaseLayer ? 0.96 : 0.78;
            if (isStockingLeg) {
              followW = 1.0;
            } else if (reg === GARMENT_REGION.LEFT_ARM || reg === GARMENT_REGION.RIGHT_ARM) {
              followW = 0.96;
            } else if (isLegReg) {
              followW = isBaseLayer ? 0.98 : 0.95;
            } else if (reg === GARMENT_REGION.TORSO || reg === GARMENT_REGION.JACKET_TORSO) {
              followW = isBaseLayer ? 0.96 : 0.88;
            } else if (!isBaseLayer) {
              const pyHere = pos[i3 + 1];
              if (pyHere < advHipY - 0.05) {
                const tHem = Math.max(
                  0,
                  Math.min(1, (advHipY - 0.05 - pyHere) / Math.max(0.15, advHipY - advKneeY))
                );
                followW = 0.74 - tHem * 0.58; // 0.74 at hips -> 0.16 at/below knees for fluid skirt/caftan drape!
              }
            }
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

      // 1. SI Per-Triangle Relative-Velocity Aerodynamics + Pneumatic Pressure + Verlet Integration
      const touchMask = this.vertexTouchingSkin;
      const hasTouchMask = touchMask.length >= nVerts;
      const useAdaptiveInit = spParams.adaptiveInit !== false && !isZeroG && !isUnderwater;
      if (this.prevVelY.length < nVerts) {
        this.prevVelY = new Float32Array(nVerts);
        this.hasPrevVelY = false;
      }
      if (this.extForcesXYZ.length < nVerts * 3) {
        this.extForcesXYZ = new Float32Array(nVerts * 3);
      }
      const windModeCode = windMode === 'vortex' ? 1 : windMode === 'updraft' ? 2 : 0;
      const fluidDensityKgM3 = isUnderwater ? 998.0 : AIR_DENSITY_KG_M3;
      accumulateTriangleAeroAndPressureForces(
        pos,
        prev,
        this.indices,
        nVerts,
        subDt,
        this.extForcesXYZ,
        windActive,
        windModeCode,
        windX,
        windY,
        windZ,
        windMag,
        windTurb,
        this.simTimeSec,
        spParams.airDrag,
        airPorosity,
        this.vertexAirPorosity,
        globalPressurePa,
        this.vertexLayerPressureAccel,
        this.vertexPressure,
        fluidDensityKgM3
      );
      integrateVerletSubstepPass(
        pos,
        prev,
        norm,
        invM,
        this.baseInvMass,
        this.restPositions,
        this.vertexWetness,
        this.vertexPressure,
        this.vertexLayerPressureAccel,
        this.vertexAirPorosity,
        this.vertexAeroDragMult,
        this.vertexGsmFactor,
        touchMask,
        this.prevVelY,
        nVerts,
        hasTouchMask,
        useAdaptiveInit,
        this.hasPrevVelY,
        this.isSplitPanelTopology,
        damping,
        rainWet,
        gravityY,
        airNormalDrag,
        subDt,
        subDtSq,
        this.simTimeSec,
        globalPressureAccel,
        windActive,
        windModeCode,
        windX,
        windY,
        windZ,
        windMag,
        this.wind.speedMps,
        windTurb,
        airPorosity,
        fProf.airDragMult,
        spParams.airDrag,
        gsmFactor,
        isZeroG,
        isUnderwater,
        omega,
        omegaSq,
        this.extForcesXYZ
      );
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
        // Supports pinpoint precision all the way down to 0.5mm (0.0005m) grab/pinch radius!
        const rad = Math.max(0.0005, Math.min(0.18, grab.radiusM * (1.08 - fabricYield01 * 0.18)));
        const gainIntensityScale = 0.30 + pullIntensity * 0.70;
        const pullGain = Math.min(
          0.34,
          Math.max(0.025, (0.085 + fabricYield01 * 0.145) * gainIntensityScale * Math.min(1.15, 6 / Math.max(4, substeps)))
        );

        // On high-poly meshes (6-7mm spacing), a 0.5mm tweezer pinch needs crisp vertex response plus
        // gentle 1-ring tent coupling (~8mm) so dense neighbor springs don't clamp the pinched tip flat!
        const tentRad = rad < 0.008 ? Math.max(rad, 0.0075) : rad;
        const invTwoTentSq = 1 / Math.max(1e-7, 2 * tentRad * tentRad);
        const cutoffSq = Math.max(tentRad * tentRad * 3.6, 1e-6);
        for (let i = 0; i < nVerts; i++) {
          if (invM[i] <= 0) continue;
          const i3 = i * 3;
          let weight = 0;
          if (i === grab.vertexIndex) {
            // Exact pinched vertex ALWAYS responds crisply even at 0.5mm brush size against surrounding stretch springs!
            weight = rad < 0.015 ? Math.min(0.84, pullGain * 3.0) : pullGain;
          } else {
            const rx = pos[i3] - gx;
            const ry = pos[i3 + 1] - gy;
            const rz = pos[i3 + 2] - gz;
            const distSq = rx * rx + ry * ry + rz * rz;
            if (distSq > cutoffSq) continue;
            const haloScale = rad < 0.008 ? 0.55 : 1.0;
            weight = Math.exp(-distSq * invTwoTentSq) * pullGain * haloScale;
          }
          pos[i3] += dxTarget * weight;
          pos[i3 + 1] += dyTarget * weight;
          pos[i3 + 2] += dzTarget * weight;
        }
      }

      // 2. Second-Order Vertex Block Descent (VBD) + Contact-Aware Chebyshev Acceleration (SIGGRAPH 2024/2025)
      // followed by Macklin XPBD refinement & bending pass
      const invSubDtSq = 1 / Math.max(1e-7, subDtSq);
      const nSprings = this.springCount;
      const nStretchSprings = this.stretchSpringCount;
      const spA = this.springA;
      const spB = this.springB;
      const spRest = this.springRest;
      const spComp = this.springComp;
      const spFlags = this.springFlags;
      const nSew = this.sewCount;
      const solveExplodedSewing = this.isSplitPanelTopology && this.sewingActive && nSew > 0;
      const solveStitched2DSeams = !this.isSplitPanelTopology && nSew > 0;
      const openRatioSew = solveExplodedSewing ? Math.max(0, 1 - this.sewingProgress) : 0;

      const useVbd =
        !this.isSplitPanelTopology &&
        this.vbdTopo !== null &&
        this.vbdTopo.nVerts === nVerts &&
        nStretchSprings > 0;
      if (useVbd && this.vbdTopo) {
        ensureVbdScratchCapacity(this.vbdScratch, nVerts);
        this.vbdScratch.inertiaPos.set(pos.subarray(0, nVerts * 3));
        const vbdIters = spParams.executionProfile === 'engineering' ? 3 : 2;
        solveVbdChebyshevPass(
          pos,
          prev,
          invM,
          spRest,
          spComp,
          spFlags,
          this.sewStrength,
          this.sewStiffMult,
          this.sewZipOpen,
          this.sewTAlong,
          this.vbdTopo,
          this.vbdScratch,
          invSubDtSq,
          hasTouchMask ? touchMask : null,
          {
            iterations: vbdIters,
            chebyshevRho: spParams.executionProfile === 'engineering' ? 0.62 : 0.46,
            maxStepM: 0.01,
            includeClosedSeams: solveStitched2DSeams,
            globalSeamStrength: globalSeamStr,
            reverseColors: (s & 1) === 1,
            dampingAlpha: 0.80,
            rayleighBeta: 0.16
          }
        );
      }

      // Reset Macklin (2016) XPBD accumulated Lagrange multipliers at the start of every substep
      if (this.springLambda.length >= nSprings) {
        this.springLambda.fill(0, 0, nSprings);
      }
      if (this.dihLambda.length >= this.dihCount) {
        this.dihLambda.fill(0, 0, this.dihCount);
      }

      // Primal-Dual Hybrid: VBD solves fast 2nd-order convergence + skin stiction, then Macklin XPBD
      // refinement passes resolve bending guards, exact momentum-conserving seams & sudden XL/XS morphs!
      const xpbdIters = useVbd ? Math.max(2, constraintIterations - 1) : constraintIterations;
      for (let iter = 0; iter < xpbdIters; iter++) {
        solveXpbdSpringIterationPass(
          pos,
          prev,
          invM,
          spA,
          spB,
          spRest,
          spComp,
          spFlags,
          nStretchSprings,
          nSprings,
          invSubDtSq,
          iter === 0,
          hasTouchMask,
          touchMask,
          this.springLambda,
          ((s + iter) & 1) === 1,
          false
        );

        // 2s. Live CLO3D Virtual Sewing Seam Springs (honors per-seam strength, seam type, and global seam strength!)
        if (solveExplodedSewing || solveStitched2DSeams) {
          solveSewingPairsPass(
            pos,
            invM,
            this.sewA,
            this.sewB,
            this.sewInitGap,
            this.sewStrength,
            this.sewStiffMult,
            this.sewZipOpen,
            this.sewTAlong,
            nSew,
            solveExplodedSewing,
            openRatioSew,
            globalSeamStr,
            invSubDtSq,
            ((s + iter) & 1) === 1
          );
        }
      }

      // 2-hoop. CLO3D Stay-Tape, Interfaced Waistband, Neckband & Cuff Hoop Inextensibility Pass
      if (this.stayTapeSpringCount > 0 && !this.isSplitPanelTopology) {
        solveStayTapeHoopsPass(
          pos,
          invM,
          spA,
          spB,
          spRest,
          this.stayTapeSpringIndices,
          this.stayTapeSpringCount,
          this.sewA,
          this.sewB,
          this.sewStrength,
          this.sewStiffMult,
          this.sewZipOpen,
          this.sewTAlong,
          nSew,
          globalSeamStr,
          4
        );
      }

      const hoopPress = this.vertexHoopPressure;
      const hasHoopPress = hoopPress.length >= nVerts;
      if (hasHoopPress) {
        hoopPress.fill(0);
      }

      // 2-grab-limit. Immediate tensile strain-limit enforcement during active Grab/Pull
      if (grab && this.structuralSpringCount > 0) {
        const grabMaxStrain = Math.max(1.025, Math.min(1.28, fProf.maxStretchLimit));
        for (let gp = 0; gp < 2; gp++) {
          solvePostCollisionStrainAndSeamsPass(
            pos,
            invM,
            spA,
            spB,
            spRest,
            this.structuralSpringIndices,
            this.structuralSpringCount,
            grabMaxStrain,
            this.sewA,
            this.sewB,
            this.sewInitGap,
            this.sewStrength,
            this.sewStiffMult,
            this.sewZipOpen,
            this.sewTAlong,
            0,
            this.isSplitPanelTopology,
            false,
            this.sewingProgress,
            globalSeamStr,
            0.88
          );
        }
      }

      // 2-fem. Microstructure Yarn-Frame Hyperelastic + Prony-Maxwell Viscoelastic Continuum FEM
      // (Crimp interchange J-curve + Gent trellis shear locking + tension-field + hygral swelling)
      // Skip woven-crimp FEM on pure isotropic elastomeric membranes (40D Hosiery, Power Lycra, Stretch Lace)
      // so they behave like true hyperelastic second-skin membranes rather than stiff woven sheets!
      const isEngineeringProfile = spParams.executionProfile === 'engineering';
      const runFemThisSubstep = spParams.femMembrane !== false && !allPureElastomer;
      if (runFemThisSubstep) {
        if (this.femDirty || !this.femRestData) {
          this.femRestData = buildTriangleFemRestData(
            this.planarRestPositions ?? this.restPositions,
            this.indices,
            this.cutTriangleMask.length > 0 ? this.cutTriangleMask : null,
            this.vertexGrainRad.length === nVerts ? this.vertexGrainRad : null,
            this.vertexGarmentSlot.length === nVerts ? this.vertexGarmentSlot : null,
            this.uvs.length >= nVerts * 2 ? this.uvs : null
          );
          this.femViscoState = createMembraneViscoelasticState(this.femRestData.triCount);
          this.femDirty = false;
        }
        if (this.femRestData.triCount > 0 && this.slotMicroParams.length > 0) {
          const nFemTri = this.femRestData.triCount;
          if (this.femLambda.length < nFemTri) {
            this.femLambda = new Float32Array(nFemTri);
          }
          if (!this.femViscoState || this.femViscoState.triCount !== nFemTri) {
            this.femViscoState = createMembraneViscoelasticState(nFemTri);
          }
          this.femLambda.fill(0, 0, nFemTri);
          const femShrink = Math.max(0.70, Math.min(1.30, 1 - (ov.shrinkagePct ?? 0) / 100));
          const femRelax =
            (isEngineeringProfile ? 0.36 : 0.14) * Math.min(1.0, 6 / Math.max(4, substeps));
          const femStats = solveMicrostructureYarnFemPass(
            pos,
            invM,
            this.femRestData,
            invSubDtSq,
            subDt,
            this.slotMicroParams,
            femRelax,
            norm,
            this.femLambda,
            this.femViscoState,
            this.hasLocalWetness ? this.vertexWetness : null,
            rainWet,
            (s & 1) === 1,
            femShrink
          );
          this.lastFemInvertedTriCount = femStats.invertedCount;
        }
      }

      // 2-bend. Exact Momentum-Conserving SI Discrete-Shell Dihedral Bending
      // (C^2 smooth elastica post-buckling + KES-F 2HB hysteresis + moisture plasticization + crease memory)
      if (this.dihCount > 0) {
        const defWarpGain = this.slotBendWarpGain[0] ?? 0.25;
        const defWeftGain = this.slotBendWeftGain[0] ?? 0.25;
        const primaryBendNm = this.slotMaterialsSI[0]?.bWarpNm ?? 1e-5;
        const dihPasses = isEngineeringProfile || primaryBendNm > 2.5e-4 ? 2 : 1;
        for (let dp = 0; dp < dihPasses; dp++) {
          solveDihedralBendingPass(
            pos,
            invM,
            this.dihP1,
            this.dihP2,
            this.dihP3,
            this.dihP4,
            this.dihRest,
            this.dihComp,
            this.dihIsWarp,
            this.dihCount,
            defWarpGain,
            defWeftGain,
            buckleThresholdRad,
            effBucklingStiffness,
            invSubDtSq,
            hasTouchMask,
            touchMask,
            this.dihGain,
            this.dihLambda,
            this.dihCreaseMemory,
            subDt,
            ((s + dp) & 1) === 1,
            this.dihHysteresis,
            this.dihHystShift,
            this.dihWetPlasticization,
            this.hasLocalWetness ? this.vertexWetness : undefined,
            rainWet
          );
        }
      }

      // 2-band-hoops. Exact Topological Closed-Loop Band Hoop Conservation & Radial Skin Pressure
      if (this.bandHoops.length > 0 && !this.isSplitPanelTopology && hasHoopPress) {
        const hoopShrink = Math.max(0.70, Math.min(1.30, 1 - (ov.shrinkagePct ?? 0) / 100));
        this.solveBandHoopsSubstep(pos, invM, hoopPress, elasticRecScale, hoopShrink, (s & 1) === 1);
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
      solveWarpTethersPass(
        pos,
        invM,
        this.tetherTopVertex,
        this.tetherRestDrop,
        this.tetherScale,
        nVerts,
        maxWarpStretchRatio
      );

      // 2b. CLO3D Tack / Basting stitch constraints
      if (this.tacks.length > 0) {
        this.solveTacksSubstep(pos, invM, nVerts, invSubDtSq);
      }

      // 2c. SIGGRAPH 2025 OGC Polyhedral Gauss-Map + Planar-DAT Vertex-Triangle & Edge-Edge Self-Collision
      if (cons.selfCollision && s === substeps - 1 && !this.isSplitPanelTopology) {
        const rawSelfMinDist = spParams.selfCollisionOffsetMm * 0.001 + (ov.thicknessMm || 0.6) * 0.0012;
        const meshScaleCap = Math.max(0.0028, (this.particleDistanceMm || 10) * 0.00075);
        const isSecondSkinFabric = primaryElastomeric >= 0.45;
        const selfMinDist = Math.min(rawSelfMinDist, meshScaleCap, isSecondSkinFabric ? 0.0016 : meshScaleCap);
        if (spParams.datCollision !== false) {
          if (this.ogcGaussNormals.length < nVerts * 3) {
            this.ogcGaussNormals = new Float32Array(nVerts * 3);
          }
          computeOgcGaussMapNormals(
            pos,
            this.indices,
            nVerts,
            this.ogcGaussNormals,
            this.sewA,
            this.sewB,
            this.sewCount
          );
          const clothMu = Math.min(0.28, Math.max(0.06, effectiveFriction * 0.42));
          this.datTruncator.truncateAndSeparate(
            prev,
            pos,
            invM,
            nVerts,
            this.indices,
            selfMinDist,
            0.85,
            this.restPositions,
            this.vertexLayerIndex.length >= nVerts
              ? this.vertexLayerIndex
              : this.vertexLayerOffset.length >= nVerts
                ? this.vertexLayerOffset
                : undefined,
            spParams.edgeEdgeCollision !== false,
            this.ogcGaussNormals,
            clothMu
          );
        } else {
          this.resolveSelfCollision(selfMinDist);
        }
      }

      // 2d. Creative 3D Elastic Cinch / Corset Lasso Belts
      if (this.cinchBelts.length > 0) {
        this.solveCinchBeltsSubstep(pos, invM, nVerts, measurements, poseId);
      }

      // 2e. Stefan-Reynolds Wet Capillary Meniscus Skin-Cling Suction (runs right BEFORE skin collision!)
      if ((this.hasLocalWetness || rainWet > 0.08) && !this.isSplitPanelTopology) {
        applyWetCapillarySkinCling(
          pos,
          prev,
          norm,
          invM,
          this.vertexWetness,
          null,
          nVerts,
          rainWet,
          subDt,
          hasTouchMask ? touchMask : null
        );
      }

      // 3. Skin-Conforming Collision + Real Fabric Thickness + Inward Winkler Soft-Tissue Compliance
      const avatarSoftM = Math.max(0, Math.min(0.014, (env.avatarSoftTissueMm ?? 0) * 0.001));
      this.subColSoftTissueMaxIndentM = avatarSoftM;
      const fabricThicknessExtraM = Math.max(0, ((ov.thicknessMm || 0.6) - 0.6) * 0.00045);
      const collisionThickM = Math.max(
        0.0002,
        Math.min(0.018, (ov.collisionThicknessMm ?? 0.4) * 0.001 + fabricThicknessExtraM)
      );
      this.prepareSubstepCollisionContext(
        skel,
        nVerts,
        s,
        substeps,
        subDt,
        subDtSq,
        gravityY,
        collisionThickM,
        effectiveFriction,
        frictionRetain,
        staticFrictionRatio,
        hasTouchMask,
        hasHoopPress,
        poseId
      );
      this.solveVertexCollisionsSubstep(
        pos,
        prev,
        invM,
        nVerts,
        rainWet,
        skel,
        measurements,
        poseId
      );

      // 3b. Substepped Structural Edge-Midpoint Limb Capsule Repulsion (mid + final substeps stop knee/thigh slicing during walking!)
      const activeBilateralLegSide =
        this.bilateralLegTopo && this.bilateralLegTopo.hasBifurcatedLegs
          ? this.bilateralLegTopo.legSide
          : null;
      if (this.subColActiveCapCount > 0 && (s === (substeps >> 1) || s === substeps - 1)) {
        solveEdgeMidpointCapsulesPass(
          pos,
          invM,
          spA,
          spB,
          this.structuralSpringIndices,
          this.structuralSpringCount,
          this.restPositions,
          this.restOutDirs,
          this.subColHasRestOutDirs,
          this.isPattern2DTopology,
          this.isArticulatedTopology,
          this.vertexRegion,
          this.subColPelvisY,
          this.subColCosHipsYaw,
          this.subColSinHipsYaw,
          this.subColSkelClearance + (primaryElastomeric >= 0.45 ? 0 : 0.003),
          this.subColActiveCapCount,
          this.capAx,
          this.capAy,
          this.capAz,
          this.capAbx,
          this.capAby,
          this.capAbz,
          this.capInvAbLenSq,
          this.capRadA,
          this.capRadDelta,
          this.capMinY,
          this.capMaxY,
          this.capKindCode,
          this.capSideCode,
          activeBilateralLegSide,
          this.subColHasBvh
        );
      }

      // 3d. Non-Touching-Only Articulated Safety Leash (runs BEFORE final barrier & seam lock so welded seams never reopen!)
      if (isArticulatedLive && this.vertexMaxDrift.length >= nVerts) {
        this.solveArticulatedLeashSubstep(pos, prev, invM, nVerts, (s + 1) / substeps);
      }

      // 3e. Frontier Dynamic Bilateral Medial-Plane Voronoi Separation (between swinging legs)
      if (!this.isSplitPanelTopology && this.bilateralLegTopo && this.bilateralLegTopo.hasBifurcatedLegs) {
        solveBilateralLegSeparationPass(
          pos,
          prev,
          invM,
          this.bilateralLegTopo,
          skel?.pelvisCenter?.[0] ?? 0,
          this.subColPelvisY,
          skel?.pelvisCenter?.[2] ?? 0,
          this.subColCosHipsYaw,
          this.subColSinHipsYaw,
          this.subColActiveCapCount,
          this.capAx,
          this.capAy,
          this.capAz,
          this.capAbx,
          this.capAby,
          this.capAbz,
          this.capKindCode,
          this.capSideCode,
          primaryElastomeric >= 0.45 ? 0.0014 : 0.0045
        );
      }

      // 3f. Frontier Signed-Area Triangle Inversion Barrier (unfolds reflected/collapsed crotch & hem tris)
      if (
        !this.isSplitPanelTopology &&
        this.triOrientTopo &&
        this.triOrientTopo.triCount > 0 &&
        (s === (substeps >> 1) || s === substeps - 1)
      ) {
        solveTriangleInversionBarrierPass(
          pos,
          prev,
          invM,
          this.triOrientTopo,
          this.frontierScratch,
          0.20,
          0.42
        );
      }

      // 3g. Frontier 4th-Order Discrete Biharmonic Rim Stabilizer & Anti-Fold-Back Guard (skip on pure elastomers so cuffs hug flush!)
      if (!this.isSplitPanelTopology && this.openBoundaryRimTopo && !allPureElastomer) {
        solveDiscreteElasticRimPass(
          pos,
          prev,
          invM,
          this.openBoundaryRimTopo,
          this.frontierScratch,
          0.14,
          0.34,
          s === substeps - 1 ? 0.55 : 0.0
        );
      }

      // 3c. Post-collision fabric-aware strain limiter + strict zero-poke-through barrier
      // Runs AFTER bilateral separation, inversion unfolding, and rim stabilization so extremities never penetrate skin!
      const skelCapsules = skel && skel.capsules.length > 0 ? skel.capsules : null;
      const postPasses =
        this.subColHasBvh || skelCapsules
          ? s === substeps - 1
            ? 2
            : s === (substeps >> 1)
              ? 1
              : 0
          : 0;
      if (postPasses > 0) {
        this.solvePostCollisionBarrierSubstep(
          pos,
          invM,
          nVerts,
          postPasses,
          maxFabricStretch,
          globalSeamStr,
          skel,
          measurements
        );
      }

      // Outward-only cross-layer garment clearance (e.g. T-shirt over boxer waistband in lumbar hollow)
      if (cons.selfCollision && s === substeps - 1 && !this.isSplitPanelTopology && spParams.datCollision !== false) {
        const rawSelfMinDist = spParams.selfCollisionOffsetMm * 0.001 + (ov.thicknessMm || 0.6) * 0.0012;
        const meshScaleCap = Math.max(0.0028, (this.particleDistanceMm || 10) * 0.00075);
        const selfMinDist = Math.min(rawSelfMinDist, meshScaleCap);
        this.datTruncator.enforceCrossLayerClearance(
          pos,
          prev,
          invM,
          nVerts,
          selfMinDist,
          skel?.pelvisCenter?.[0] ?? 0,
          skel?.pelvisCenter?.[2] ?? 0
        );
      }

      // Parametric mode parity: apply fabric-aware nonlinear yarn-locking strain limiter BEFORE final seam lock
      // so multi-layer parametric seams finish strictly welded (< 3mm) instead of reopening!
      if (postPasses === 0 && s === substeps - 1 && !this.isSplitPanelTopology) {
        for (let pass = 0; pass < 3; pass++) {
          solvePostCollisionStrainAndSeamsPass(
            pos,
            invM,
            this.springA,
            this.springB,
            this.springRest,
            this.structuralSpringIndices,
            this.structuralSpringCount,
            Math.max(maxFabricStretch, 1.32),
            this.sewA,
            this.sewB,
            this.sewInitGap,
            this.sewStrength,
            this.sewStiffMult,
            this.sewZipOpen,
            this.sewTAlong,
            this.sewCount,
            this.isSplitPanelTopology,
            this.sewingActive,
            this.sewingProgress,
            globalSeamStr,
            0.68
          );
        }
      }

      // Every-substep Final Post-Collision Tight Seam Lock + Velocity Synchronization Pass
      if (!this.isSplitPanelTopology && nSew > 0) {
        this.solvePostCollisionSeamLockSubstep(
          pos,
          prev,
          invM,
          s === substeps - 1,
          globalSeamStr,
          skel,
          measurements,
          (s & 1) === 1
        );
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

      // 5. Smooth Resting Equilibrium Micro-Jitter Sleep Damping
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
        applyCalmSleepDampingPass(pos, prev, invM, nVerts, hasTouchMask ? touchMask : undefined);
      }
    }

    // Apply Sakura-Rabbit intrinsic barycentric conformal second-skin binding:
    // Tight elastomeric stockings & lingerie ride 100% flush on the 4-bone skinned body manifold
    // with zero cloth crumpling, zero walking poke-through, and smooth Neo-Hookean peel-off under Grab/Pinch!
    if (conformalTargets) {
      let pinnedSet: Set<number> | null = null;
      if (this.pins.length > 0) {
        pinnedSet = new Set<number>();
        for (let p = 0; p < this.pins.length; p++) {
          pinnedSet.add(this.pins[p].vertexIndex);
        }
      }
      const grabR = grab ? Math.max(0.004, grab.radiusM) : 0;
      const grabOuterR = grab ? grabR + 0.075 : 0;
      const grabOuterRSq = grabOuterR * grabOuterR;
      const hasTouchArr = this.vertexTouchingSkin.length >= nVerts;
      const hasHoopArr = this.vertexHoopPressure.length >= nVerts;
      const hasLadderArr = this.hasLadderDamage && this.vertexLadderDamage.length >= nVerts;
      const subScale = Math.max(1, substeps);
      this.subColSubDtSq = (subDt * subDt) > 1e-10 ? subDt * subDt : 1 / (360 * 360);
      for (let i = 0; i < nVerts; i++) {
        const o6 = i * 6;
        const cnx = conformalTargets[o6 + 3];
        const cny = conformalTargets[o6 + 4];
        const cnz = conformalTargets[o6 + 5];
        if (cnx * cnx + cny * cny + cnz * cnz < 0.25) continue;
        if (pinnedSet && pinnedSet.has(i)) continue;
        if (hasLadderArr && this.vertexLadderDamage[i] >= 0.18) continue;

        const tx = conformalTargets[o6];
        const ty = conformalTargets[o6 + 1];
        const tz = conformalTargets[o6 + 2];
        let confW = 1.0;
        if (grab) {
          const gdx = tx - grab.targetPos[0];
          const gdy = ty - grab.targetPos[1];
          const gdz = tz - grab.targetPos[2];
          const dSq = gdx * gdx + gdy * gdy + gdz * gdz;
          if (dSq < grabOuterRSq) {
            const d = Math.sqrt(dSq);
            if (d <= grabR) {
              confW = 0.0;
            } else {
              const u = (d - grabR) / Math.max(1e-4, grabOuterR - grabR);
              confW = u * u * (3 - 2 * u);
            }
          }
        }
        const i3 = i * 3;
        if (confW >= 0.99) {
          pos[i3] = tx;
          pos[i3 + 1] = ty;
          pos[i3 + 2] = tz;
          prev[i3] = tx;
          prev[i3 + 1] = ty;
          prev[i3 + 2] = tz;
          if (hasTouchArr) this.vertexTouchingSkin[i] = 1;
          if (hasHoopArr) this.vertexHoopPressure[i] = Math.max(this.vertexHoopPressure[i], 0.0044);
          if (allVertsFullyConformal) {
            // Emit steady SI contact load so two-way soft-tissue feedback & Flesh-Wave PDE stay active
            this.recordContactForceAndSoftTissue(i, ty, 0.0038 * subScale, 0.0018 * subScale);
          }
        } else if (confW > 0.01) {
          const blend = confW * 0.45;
          pos[i3] += (tx - pos[i3]) * blend;
          pos[i3 + 1] = Math.max(0.02, pos[i3 + 1] + (ty - pos[i3 + 1]) * blend);
          pos[i3 + 2] += (tz - pos[i3 + 2]) * blend;
        }
      }
    }

    // Commit last-applied articulated skin targets ONLY for vertices that crossed the micro-deadzone,
    // so sub-0.18mm slow idle sway accumulates faithfully with zero cumulative cloth drift!
    if (isArticulatedLive && this.hasSkinTargetHistory) {
      const sTarget = this.skinTargetPos;
      const pTarget = this.prevSkinTargetPos;
      const regions = this.vertexRegion;
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const dx = sTarget[i3] - pTarget[i3];
        const dy = sTarget[i3 + 1] - pTarget[i3 + 1];
        const dz = sTarget[i3 + 2] - pTarget[i3 + 2];
        const reg = regions[i];
        const isLegReg = reg === GARMENT_REGION.LEFT_LEG || reg === GARMENT_REGION.RIGHT_LEG;
        const isStockingLeg =
          isLegReg &&
          (this.fabric?.id === 'sheer-hosiery' ||
            (i < this.vertexMaxDrift.length &&
              this.vertexMaxDrift[i] > 0 &&
              this.vertexMaxDrift[i] <= 0.032));
        const commitThreshSq = isStockingLeg ? 1e-10 : 0.00018 * 0.00018;
        if (
          (this.baseInvMass[i] === 0 && invM[i] === 0) ||
          dx * dx + dy * dy + dz * dz > commitThreshSq
        ) {
          pTarget[i3] = sTarget[i3];
          pTarget[i3 + 1] = sTarget[i3 + 1];
          pTarget[i3 + 2] = sTarget[i3 + 2];
        }
      }
    }

    // Finalize per-frame averaged SI contact forces & two-way soft-tissue feedback
    const invSubs = 1 / Math.max(1, substeps);
    for (let i = 0; i < nVerts; i++) {
      this.vertexContactForceN[i] *= invSubs;
    }
    const acc = this.frameSoftTissueAccum;
    this.lastSoftTissueFeedback = {
      bustCompressionN: Number((acc.bustN * invSubs).toFixed(3)),
      waistCompressionN: Number((acc.waistN * invSubs).toFixed(3)),
      hipCompressionN: Number((acc.hipN * invSubs).toFixed(3)),
      lowerHipCompressionN: Number((acc.lowerHipN * invSubs).toFixed(3)),
      thighCompressionN: Number((acc.thighN * invSubs).toFixed(3)),
      armCompressionN: Number((acc.armN * invSubs).toFixed(3)),
      totalContactN: Number((acc.totalContactN * invSubs).toFixed(3)),
      meanIndentationMm: Number(
        (acc.indentCount > 0 ? (acc.indentSumM / acc.indentCount) * 1000 : 0).toFixed(2)
      )
    };

    // Live Pull-to-Tear Auto-Fracture & Viscoelastic Frayed Yarn Bridge Dynamics
    let autoTearTopologyChanged = false;
    if (env.autoTearEnabled && !this.isSplitPanelTopology && this.springs.length > 0) {
      if (this.vertexLadderDamage.length !== nVerts) {
        this.vertexLadderDamage = new Float32Array(nVerts);
      }
      const tearRes = evaluateOverTensionAutoTear(
        pos,
        invM,
        this.springs,
        this.baseIndices,
        this.cutTriangleMask,
        this.tetherTopVertex,
        this.frayedYarns,
        env.tearStrainThreshold ?? 0.42,
        grab ? grab.targetPos : null,
        0.24,
        3,
        this.vertexLadderDamage
      );
      if (tearRes.fracturedSprings > 0 || tearRes.fracturedTriangles > 0) {
        this.soaDirty = true;
        this.hasLadderDamage = true;
        this.rebuildActiveIndicesFromCutMask();
        autoTearTopologyChanged = true;
      }
    }
    if (this.frayedYarns.length > 0) {
      const frayRes = stepFrayedYarnStrands(
        this.frayedYarns,
        pos,
        invM,
        this.simTimeSec,
        windX,
        windZ
      );
      this.lastFrayedSegments = frayRes.segmentPositions;
      this.lastFrayedColors = frayRes.segmentColors;
    } else if (this.lastFrayedSegments.length > 0) {
      this.lastFrayedSegments = new Float32Array(0);
      this.lastFrayedColors = new Float32Array(0);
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
    return this.buildFrameOutput(autoTearTopologyChanged, t1 - t0, shouldComputeFitMaps);
  }

  private solveBandHoopsSubstep(
    pos: Float32Array,
    invM: Float32Array,
    hoopPress: Float32Array,
    elasticRecScale = 1.0,
    shrinkFactor = 1.0,
    reverseSweep = false,
    substepScale = 1.0
  ): void {
    const stiffMult = Math.max(0.25, Math.min(1.65, 0.65 + 0.35 * elasticRecScale));
    for (let h = 0; h < this.bandHoops.length; h++) {
      const hoop = this.bandHoops[h];
      const verts = hoop.vertexIndices;
      const m = verts.length;
      if (m < 4) continue;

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
        const dx = pos[i1] - x0;
        const dy = pos[i1 + 1] - y0;
        const dz = pos[i1 + 2] - z0;
        livePerim += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      cx /= m;
      cy /= m;
      cz /= m;

      const targetPerim = Math.max(0.06, hoop.targetPerimeterM * shrinkFactor);
      const excessPerim = livePerim - targetPerim;
      if (excessPerim <= 0.0003 || livePerim < 0.04) continue;

      const rawScale = targetPerim / livePerim;
      const effStiff = Math.min(0.97, hoop.stiffness * stiffMult);
      // Keep per-substep inward radial pull gentle & substep-count-invariant so elastic bands
      // stay skin-tight with high Coulomb grip without ratcheting upward on conical torsos!
      const rawRadialPull = Math.min(0.055, (1 - rawScale) * effStiff * 0.42);
      const radialPull = rawRadialPull * substepScale;
      const isArmHoop = hoop.zone === 'hands';

      // 1. Direct circumferential elastic-band tension along consecutive loop segments
      // Alternate sweep direction every substep so closed waistbands have zero unidirectional rotational torque!
      const clampedScale = Math.max(0.82, rawScale);
      const edgeTightGain = Math.min(0.24, effStiff * 0.22) * substepScale;
      const kStart = reverseSweep ? m - 1 : 0;
      const kEnd = reverseSweep ? -1 : m;
      const kStep = reverseSweep ? -1 : 1;
      for (let k = kStart; k !== kEnd; k += kStep) {
        const v0 = verts[k];
        const v1 = verts[(k + 1) % m];
        const w0 = invM[v0];
        const w1 = invM[v1];
        const wSum = w0 + w1;
        if (wSum <= 0) continue;
        const i0 = v0 * 3;
        const i1 = v1 * 3;
        const dx = pos[i1] - pos[i0];
        const dy = pos[i1 + 1] - pos[i0 + 1];
        const dz = pos[i1 + 2] - pos[i0 + 2];
        const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const desiredSegLen = segLen * clampedScale;
        if (segLen > 1e-5 && segLen > desiredSegLen) {
          const corr = ((segLen - desiredSegLen) / segLen) * edgeTightGain;
          const f0 = (w0 / wSum) * corr;
          const f1 = (w1 / wSum) * corr;
          pos[i0] += dx * f0;
          pos[i0 + 1] = Math.max(0.02, pos[i0 + 1] + dy * f0);
          pos[i0 + 2] += dz * f0;
          pos[i1] -= dx * f1;
          pos[i1 + 1] = Math.max(0.02, pos[i1 + 1] - dy * f1);
          pos[i1 + 2] -= dz * f1;
        }
      }

      // 2. Smooth radial skin-hugging inward pressure + Coulomb stiction load
      const perVertExcess = excessPerim / m;
      const maxStepPullM = 0.007;
      const prev = this.prevPositions;
      const touchMask = this.vertexTouchingSkin;
      const hasTouch = touchMask.length > 0;
      for (let k = 0; k < m; k++) {
        const v = verts[k];
        if (invM[v] <= 0) continue;
        const v3 = v * 3;
        const dx = pos[v3] - cx;
        const dy = isArmHoop ? pos[v3 + 1] - cy : 0;
        const dz = pos[v3 + 2] - cz;
        const rawPullMag = Math.sqrt(dx * dx + dy * dy + dz * dz) * rawRadialPull;
        const skinAtten = hasTouch && v < touchMask.length && touchMask[v] === 1 ? 0.82 : 1.0;
        let sx = dx * radialPull * skinAtten;
        let sy = dy * radialPull * skinAtten;
        let sz = dz * radialPull * skinAtten;
        const pullMag = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (pullMag > maxStepPullM) {
          const clampRatio = maxStepPullM / pullMag;
          sx *= clampRatio;
          sy *= clampRatio;
          sz *= clampRatio;
        }
        pos[v3] -= sx;
        if (isArmHoop) pos[v3 + 1] = Math.max(0.02, pos[v3 + 1] - sy);
        pos[v3 + 2] -= sz;
        // Absorb quasi-static radial pull into prev so tight waistbands/underbust bands don't ratchet or oscillate radially
        prev[v3] -= sx * 0.45;
        if (isArmHoop) prev[v3 + 1] -= sy * 0.45;
        prev[v3 + 2] -= sz * 0.45;
        // Preserve full physical Laplace normal load N = T/R on skin for real Coulomb static friction
        const squeezeM = Math.min(rawPullMag, maxStepPullM) + perVertExcess * 0.45;
        hoopPress[v] += squeezeM * hoop.contactGrip * 1.12;

        // Medical-grade silicone stay-up strip on thigh-high hosiery (feet zone, contactGrip === 100 -> 2.40):
        // Smooth Kelvin-Voigt viscoelastic shear bond resists passive gravity slip on conical thighs with zero chatter,
        // and peels/re-seats smoothly whenever the user grabs & drags the cuff to a new height!
        if (
          hoop.zone === 'feet' &&
          hoop.contactGrip >= 2.395 &&
          v < this.siliconeBandSeatY.length &&
          this.siliconeBandSeatY[v] > 0.05
        ) {
          let isGrabPeeling = false;
          const grab = this.grabHandle;
          if (grab) {
            const gdx = pos[v3] - grab.targetPos[0];
            const gdy = pos[v3 + 1] - grab.targetPos[1];
            const gdz = pos[v3 + 2] - grab.targetPos[2];
            const peelR = grab.radiusM + 0.09;
            if (gdx * gdx + gdy * gdy + gdz * gdz <= peelR * peelR) {
              isGrabPeeling = true;
              this.siliconeBandSeatY[v] = pos[v3 + 1];
            }
          }
          if (!isGrabPeeling) {
            let targetSeatY = this.siliconeBandSeatY[v];
            if (
              this.hasLiveSkinTargetsThisFrame &&
              v3 + 1 < this.skinTargetPos.length &&
              v3 + 1 < this.restPositions.length
            ) {
              targetSeatY += this.skinTargetPos[v3 + 1] - this.restPositions[v3 + 1];
            }
            const dySeat = targetSeatY - pos[v3 + 1];
            const corrY = Math.max(-0.004, Math.min(0.004, dySeat * Math.min(0.45, 0.36 * substepScale)));
            pos[v3 + 1] = Math.max(0.02, pos[v3 + 1] + corrY);
            prev[v3 + 1] += corrY * 0.55;
          }
        }
      }
    }
  }

  private solveTacksSubstep(
    pos: Float32Array,
    invM: Float32Array,
    nVerts: number,
    invSubDtSq: number
  ): void {
    const alpha = 0.00025 * invSubDtSq;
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

      const lambda = (dist - tack.restLength) / (wSum + alpha);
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

  private solveCinchBeltsSubstep(
    pos: Float32Array,
    invM: Float32Array,
    nVerts: number,
    measurements: BodyMeasurements,
    poseId: ExtendedAvatarPoseId
  ): void {
    for (let b = 0; b < this.cinchBelts.length; b++) {
      const belt = this.cinchBelts[b];
      const bandHalfH = 0.045;
      evaluateAvatarRadiusInto(belt.yLevel, measurements, _evalRadScratch);
      evaluatePoseCenterOffsetInto(belt.yLevel, poseId, this.walkPhaseRad, _poseOffScratch);
      const radScale = Math.max(0.85, Math.min(1.25, belt.radiusScale));
      const targetRx = (_evalRadScratch.rx + 0.011) * radScale;
      const targetRz = (_evalRadScratch.rz * _poseOffScratch.zScale + 0.011) * radScale;
      const invRxSq = 1 / (targetRx * targetRx);
      const invRzSq = 1 / (targetRz * targetRz);
      const cx = _poseOffScratch.cx;
      const cz = _poseOffScratch.cz;
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const dy = Math.abs(pos[i3 + 1] - belt.yLevel);
        if (dy > bandHalfH) continue;
        const w = (1 - dy / bandHalfH) * 0.35;
        const lx = pos[i3] - cx;
        const lz = pos[i3 + 2] - cz;
        const normSq = lx * lx * invRxSq + lz * lz * invRzSq;
        if (normSq > 1.0 && normSq > 1e-8) {
          const targetScale = 1.0 / Math.sqrt(normSq);
          const blend = 1 + (targetScale - 1) * w;
          pos[i3] = cx + lx * blend;
          pos[i3 + 2] = cz + lz * blend;
        }
      }
    }
  }

  private prepareSubstepCollisionContext(
    skel: SkeletonColliderFrame | null,
    nVerts: number,
    s: number,
    substeps: number,
    subDt: number,
    subDtSq: number,
    gravityY: number,
    collisionThickM: number,
    effectiveFriction: number,
    frictionRetain: number,
    staticFrictionRatio: number,
    hasTouchMask: boolean,
    hasHoopPress: boolean,
    poseId: ExtendedAvatarPoseId
  ): void {
    const surfContacts = skel?.surfaceContacts;
    const contactStride =
      surfContacts && surfContacts.length === nVerts * 9
        ? 9
        : surfContacts && surfContacts.length === nVerts * 8
          ? 8
          : 0;
    const hasBvh = contactStride > 0;
    const skelCapsules = skel && skel.capsules.length > 0 ? skel.capsules : null;
    const prevCapsules =
      skelCapsules && this.prevFrameCapsules && this.prevFrameCapsules.length === skelCapsules.length
        ? this.prevFrameCapsules
        : null;
    const subAlpha = (s + 1) / substeps;
    const invSubsteps = 1 / substeps;
    const skelClearance = hasBvh
      ? collisionThickM
      : Math.max(0.004, collisionThickM + 0.0015);
    const pelvisX = skel?.pelvisCenter ? skel.pelvisCenter[0] : (skel?.hipsDelta[0] ?? 0);
    const pelvisY = skel?.pelvisCenter ? skel.pelvisCenter[1] : 0.94;
    const pelvisZ = skel?.pelvisCenter ? skel.pelvisCenter[2] : (skel?.hipsDelta[2] ?? 0);
    const chestX = skel?.chestCenter ? skel.chestCenter[0] : pelvisX;
    const chestZ = skel?.chestCenter ? skel.chestCenter[2] : pelvisZ;
    const hipsYawNow = skel?.hipsYawRad ?? 0;
    const chestYawNow = skel?.chestYawRad ?? hipsYawNow;
    const yawDiff = chestYawNow - hipsYawNow;
    const archId = this.resolveArchetype(this.config!);
    const allowArmCapsules =
      archId === 'couture-cape' || this.isArticulatedTopology || this.isPattern2DTopology;
    const staticStickThreshold = 0.0042 * (0.65 + effectiveFriction * 0.95);

    this.subColHasBvh = hasBvh;
    this.subColContactStride = contactStride;
    this.subColBvhClearance = collisionThickM;
    this.subColSkelClearance = skelClearance;
    this.subColMinClearance = hasBvh ? collisionThickM : Math.max(0.0025, collisionThickM);
    this.subColSkelFit = skel?.bodyFitScale ?? 1.06;
    this.subColPelvisX = pelvisX;
    this.subColPelvisY = pelvisY;
    this.subColPelvisZ = pelvisZ;
    this.subColChestX = chestX;
    this.subColChestZ = chestZ;
    this.subColHipsYaw = hipsYawNow;
    this.subColYawDiff = yawDiff;
    this.subColHasYawTwist = Math.abs(yawDiff) > 1e-4;
    this.subColCosHipsYaw = Math.cos(hipsYawNow);
    this.subColSinHipsYaw = Math.sin(hipsYawNow);
    this.subColCosNegHipsYaw = Math.cos(-hipsYawNow);
    this.subColSinNegHipsYaw = Math.sin(-hipsYawNow);
    this.subColHasRestOutDirs = this.restOutDirs.length >= nVerts * 2;
    this.subColInvSubsteps = invSubsteps;
    this.subColSubDt = subDt;
    this.subColSubDtSq = subDtSq;
    this.subColGravityY = gravityY;
    this.subColEffectiveFriction = effectiveFriction;
    this.subColFrictionRetain = frictionRetain;
    this.subColStaticFrictionRatio = staticFrictionRatio;
    this.subColStaticStickThreshold = staticStickThreshold;
    this.subColStaticStickSq = staticStickThreshold * staticStickThreshold;
    this.subColHasTouchMask = hasTouchMask;
    this.subColHasHoopPress = hasHoopPress;
    this.subColArchId = archId;
    this.subColPoseId = poseId;

    const prof = this.avatarBodyProfile;
    this.subColProfMinY = prof ? prof.hipY - 0.1 : 0;
    this.subColProfMaxY = prof ? prof.bustY + 0.14 : 0;
    this.subColProfInvSpanY = prof ? 1 / Math.max(0.12, prof.bustY - prof.waistY) : 1;

    let activeCapCount = 0;
    let legCapCount = 0;
    let maxLegCapY = -1e9;
    if (skelCapsules) {
      const capLim = Math.min(this.maxSubCaps, skelCapsules.length);
      // Pack leg capsules FIRST `[0 .. legCapCount)` so 2D-pattern vertices with valid BVH hits
      // iterate ONLY leg capsules and skip all torso/arm capsules in O(1)!
      for (let pass = 0; pass < 2; pass++) {
        for (let c = 0; c < capLim; c++) {
          const cap = skelCapsules[c];
          const isLeg = cap.kind === 'leg';
          if ((pass === 0 && !isLeg) || (pass === 1 && isLeg)) continue;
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
          const maxR = Math.max(radA, radB) + skelClearance + 0.028;

          const k = activeCapCount++;
          const maxY = (ay > by ? ay : by) + maxR;
          const kindCode = isLeg ? 1 : cap.kind === 'arm' ? 2 : 0;
          if (isLeg) {
            legCapCount++;
            if (maxY > maxLegCapY) maxLegCapY = maxY;
          }
          this.capAx[k] = ax;
          this.capAy[k] = ay;
          this.capAz[k] = az;
          this.capAbx[k] = abx;
          this.capAby[k] = aby;
          this.capAbz[k] = abz;
          this.capInvAbLenSq[k] = abLenSq > 1e-8 ? 1 / abLenSq : 0;
          this.capRadA[k] = radA;
          this.capRadDelta[k] = radB - radA;
          this.capSubDx[k] = pCap ? (cap.ax + cap.bx - (pCap.ax + pCap.bx)) * 0.5 * invSubsteps : 0;
          this.capSubDy[k] = pCap ? (cap.ay + cap.by - (pCap.ay + pCap.by)) * 0.5 * invSubsteps : 0;
          this.capSubDz[k] = pCap ? (cap.az + cap.bz - (pCap.az + pCap.bz)) * 0.5 * invSubsteps : 0;
          this.capMinY[k] = (ay < by ? ay : by) - maxR;
          this.capMaxY[k] = maxY;
          this.capKindCode[k] = kindCode;
          this.capSideCode[k] = cap.side === 'left' ? 1 : cap.side === 'right' ? 2 : 0;
        }
      }
    }
    this.subColActiveCapCount = activeCapCount;
    this.subColLegCapCount = legCapCount;
    this.subColMaxLegCapY = maxLegCapY;
  }

  private resolveBvhContactForVertex(
    surfContacts: Float32Array,
    i: number,
    i3: number,
    wet: number,
    applyFriction: boolean
  ): boolean {
    const pos = this.positions;
    const prev = this.prevPositions;
    const contactStride = this.subColContactStride;
    const o = i * contactStride;
    const nx = surfContacts[o + 3];
    const ny = surfContacts[o + 4];
    const nz = surfContacts[o + 5];
    if (nx * nx + ny * ny + nz * nz < 0.25) return false;

    let x = pos[i3];
    let y = pos[i3 + 1];
    let z = pos[i3 + 2];

    const isLegVert =
      this.isArticulatedTopology &&
      i < this.vertexRegion.length &&
      (this.vertexRegion[i] === GARMENT_REGION.LEFT_LEG ||
        this.vertexRegion[i] === GARMENT_REGION.RIGHT_LEG);
    if (!this.isPattern2DTopology && !isLegVert && y < this.subColPelvisY + 0.14 && this.subColHasRestOutDirs) {
      const ox = this.restOutDirs[i * 2];
      const oz = this.restOutDirs[i * 2 + 1];
      const liveOutX = ox * this.subColCosHipsYaw + oz * this.subColSinHipsYaw;
      const liveOutZ = -ox * this.subColSinHipsYaw + oz * this.subColCosHipsYaw;
      if (nx * liveOutX + nz * liveOutZ < -0.15) {
        return false;
      }
    }

    const hx = surfContacts[o];
    const hy = surfContacts[o + 1];
    const hz = surfContacts[o + 2];

    if (this.isPattern2DTopology && y < this.subColPelvisY - 0.05 && this.subColHasRestOutDirs) {
      // Universal per-vertex bifurcated leg-tube check (works for tailored-pants, joggers, boxer-briefs, seroual-chelka, AND multi-garment outfits!)
      const rawOx = this.restOutDirs[i * 2];
      const rawOz = this.restOutDirs[i * 2 + 1];
      const outLenSq = rawOx * rawOx + rawOz * rawOz;
      if (outLenSq >= 0.04 && outLenSq < 0.55) {
        const restX = this.restPositions[i3];
        const localHitX = (hx - this.subColPelvisX) * this.subColCosHipsYaw - (hz - this.subColPelvisZ) * this.subColSinHipsYaw;
        const localNx = nx * this.subColCosHipsYaw - nz * this.subColSinHipsYaw;
        // Allow catwalk crossover legs up to 6.5cm past centerline while blocking far opposite-leg hits
        if ((restX > 0.025 && localHitX < -0.065 && localNx < -0.15) || (restX < -0.025 && localHitX > 0.065 && localNx > 0.15)) {
          return false;
        }
      }
    }

    const layerExtra = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
    const fabId = this.fabric?.id ?? '';
    const elastHere = i < this.vertexElastomeric.length ? this.vertexElastomeric[i] : 0;
    const isStockingTubeHere =
      isLegVert &&
      i < this.vertexMaxDrift.length &&
      this.vertexMaxDrift[i] > 0 &&
      this.vertexMaxDrift[i] <= 0.032;
    const isElastomericSecondSkin =
      this.isPattern2DTopology &&
      layerExtra <= 0.001 &&
      (elastHere >= 0.45 || fabId === 'sheer-hosiery' || fabId === 'stretch-lace' || isStockingTubeHere);

    // Pre-read live skin surface velocity so moving limbs enforce 100% hard anti-tunneling pushback!
    const invSubsteps = this.subColInvSubsteps;
    let sdx = surfContacts[o + 6] * invSubsteps;
    let sdy = contactStride === 9 ? surfContacts[o + 7] * invSubsteps : 0;
    let sdz = surfContacts[o + (contactStride === 9 ? 8 : 7)] * invSubsteps;
    const avatarStaticHere = sdx * sdx + sdy * sdy + sdz * sdz < 0.00024 * 0.00024;
    if (avatarStaticHere) {
      sdx = 0;
      sdy = 0;
      sdz = 0;
    }

    // True near-zero-gap (0.08mm) conformal contact when static, switching cleanly to 1.4mm on moving limbs
    // so swinging walking shins/knees NEVER slice through tight stockings!
    const wetClearScale = wet > 0.12 ? Math.max(0.32, 1.0 - wet * 0.68) : 1.0;
    const baseClear = isElastomericSecondSkin
      ? elastHere >= 0.45
        ? avatarStaticHere
          ? 0.00008
          : 0.0014
        : avatarStaticHere
          ? Math.min(this.subColBvhClearance, 0.00022)
          : Math.max(this.subColBvhClearance, 0.0014)
      : this.subColBvhClearance;
    const effectiveBvhClearance = Math.max(0.00008, baseClear * wetClearScale) + layerExtra;
    let signedDist = (x - hx) * nx + (y - hy) * ny + (z - hz) * nz;
    const localHoopP = this.subColHasHoopPress ? this.vertexHoopPressure[i] : 0;

    // Sakura-Rabbit Elastomeric Second-Skin Laplace Membrane Projection (P = T * kappa):
    // Pulls BOTH interior AND stitched side-seam vertices flush onto skin contours
    // across thigh/knee/calf/ankle/waist/hip, eliminating floating side-seam fins — disabled near user Grab!
    const suctionRange = elastHere >= 0.45 ? 0.048 : 0.032;
    if (
      isElastomericSecondSkin &&
      signedDist > effectiveBvhClearance &&
      signedDist < suctionRange
    ) {
      let grabPeeling = false;
      const grab = this.grabHandle;
      if (grab) {
        const gdx = x - grab.targetPos[0];
        const gdy = y - grab.targetPos[1];
        const gdz = z - grab.targetPos[2];
        const peelR = Math.max(0.06, grab.radiusM + 0.055);
        if (gdx * gdx + gdy * gdy + gdz * gdz <= peelR * peelR) {
          grabPeeling = true;
        }
      }
      if (!grabPeeling) {
        const gap = signedDist - effectiveBvhClearance;
        const movingScale = avatarStaticHere ? 1.0 : 0.58;
        const wrapRate =
          (elastHere >= 0.45
            ? applyFriction
              ? 0.50
              : 0.65
            : applyFriction
              ? 0.26
              : 0.36) * movingScale;
        const maxPull = (elastHere >= 0.45 ? 0.0052 : 0.0026) * movingScale;
        const pullIn = Math.min(maxPull, gap * wrapRate);
        x -= nx * pullIn;
        y = Math.max(0.02, y - ny * pullIn);
        z -= nz * pullIn;
        pos[i3] = x;
        pos[i3 + 1] = y;
        pos[i3 + 2] = z;
        // Absorb quasi-static elastomeric cling into prev so second-skin never bounces radially!
        prev[i3] -= nx * pullIn * 0.84;
        prev[i3 + 1] = Math.max(0.02, prev[i3 + 1] - ny * pullIn * 0.84);
        prev[i3 + 2] -= nz * pullIn * 0.84;
        signedDist -= pullIn;
        if (applyFriction && this.subColHasHoopPress && signedDist < effectiveBvhClearance + 0.0045) {
          const elasticLoad = elastHere >= 0.45 ? 0.0044 * elastHere : 0.0026;
          this.vertexHoopPressure[i] += elasticLoad;
        }
      }
    }

    const contactBand = this.isPattern2DTopology
      ? localHoopP > 1e-5 || isElastomericSecondSkin
        ? effectiveBvhClearance + 0.0042
        : effectiveBvhClearance + (wet > 0.15 ? 0.0022 : 0)
      : effectiveBvhClearance + 0.0020;

    if (signedDist < contactBand) {
      if (this.subColHasTouchMask) {
        this.vertexTouchingSkin[i] = 1;
      }
      let pen = 0;
      let indentM = 0;
      if (signedDist < effectiveBvhClearance) {
        const rawPen = Math.min(0.035, effectiveBvhClearance - signedDist);
        // Report full physical soft-tissue compression to the GPU Flesh-Wave PDE field (which renders
        // the exact 1:1 conformal skindentation in sync with the skin shader), while keeping CPU
        // penetration yield at 0mm on moving limbs (<= 2.2mm when static) so swinging knees/shins
        // can NEVER slice through tight stockings!
        const softCap = isElastomericSecondSkin
          ? Math.max(this.subColSoftTissueMaxIndentM, 0.0115)
          : this.subColSoftTissueMaxIndentM;
        const reportedIndentM =
          softCap > 1e-5 && applyFriction
            ? Math.min(softCap, rawPen * (isElastomericSecondSkin ? 0.52 : 0.45))
            : 0;
        if (avatarStaticHere && softCap > 1e-5 && applyFriction) {
          indentM = Math.min(0.0022, reportedIndentM);
        }
        pen = Math.max(0, rawPen - indentM);
        x += nx * pen;
        y = Math.max(0.02, y + ny * pen * (this.isPattern2DTopology ? 1.0 : 0.78));
        z += nz * pen;
        if (applyFriction && rawPen > 1e-6) {
          this.recordContactForceAndSoftTissue(i, y, rawPen, reportedIndentM);
        }
      } else if (isElastomericSecondSkin && applyFriction && signedDist < effectiveBvhClearance + 0.0032) {
        // Flush second-skin elastomeric hoop tension still transmits continuous contact load to soft tissue!
        const isHosieryHere = fabId === 'sheer-hosiery' || isStockingTubeHere;
        this.recordContactForceAndSoftTissue(i, y, isHosieryHere ? 0.0038 : 0.0026, 0.0018);
      }

      if (applyFriction) {
        // Anti-flicker high-tension normal rebound damper on static avatar:
        // absorbs outward normal bounce from tight springs pushing into convex body curves!
        if (avatarStaticHere && pen > 0.00018) {
          const outV = (x - prev[i3]) * nx + (y - prev[i3 + 1]) * ny + (z - prev[i3 + 2]) * nz;
          if (outV > 0) {
            const dampN = outV * 0.78;
            prev[i3] += nx * dampN;
            prev[i3 + 1] += ny * dampN;
            prev[i3 + 2] += nz * dampN;
          }
        }

        x += sdx;
        y = Math.max(0.02, y + sdy);
        z += sdz;
        pos[i3] = x;
        pos[i3 + 1] = y;
        pos[i3 + 2] = z;

        const rvx = x - prev[i3] - sdx;
        const rvy = y - prev[i3 + 1] - sdy;
        const rvz = z - prev[i3 + 2] - sdz;
        const effectiveFriction = this.subColEffectiveFriction;
        if (effectiveFriction <= 1e-4) {
          const vn = rvx * nx + rvy * ny + rvz * nz;
          const adjRvx = vn < 0 ? rvx - nx * vn : rvx;
          const adjRvy = vn < 0 ? rvy - ny * vn : rvy;
          const adjRvz = vn < 0 ? rvz - nz * vn : rvz;
          prev[i3] = x - (sdx + adjRvx);
          prev[i3 + 1] = y - (sdy + adjRvy);
          prev[i3 + 2] = z - (sdz + adjRvz);
        } else {
          const gripBoost = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
          const inwardApproach = -(rvx * nx + rvy * ny + rvz * nz);
          const hoopNormalLoad = localHoopP > 1e-5 ? localHoopP * 2.6 + 0.0095 : 0;
          const gravNormalLoad =
            pen > 0 || signedDist < effectiveBvhClearance + 0.0014
              ? Math.max(0, -this.subColGravityY * Math.max(0, ny) * this.subColSubDtSq * 22.0) +
                (effectiveFriction > 0.75 ? Math.max(0, (effectiveBvhClearance + 0.0014 - signedDist) * 1.45) : 0)
              : 0;
          const normalImpulse =
            (pen > 0 ? pen + (inwardApproach > 0 ? inwardApproach : 0) : 0) +
            hoopNormalLoad +
            gravNormalLoad;
          const penLoad = this.isPattern2DTopology
            ? normalImpulse * (gripBoost > 1.35 ? 1.85 : 1.0)
            : pen + gravNormalLoad + this.subColStaticStickThreshold * (1.25 + wet * 0.9);
          const vnRel = rvx * nx + rvy * ny + rvz * nz;
          const vtx = rvx - nx * vnRel;
          const vty = rvy - ny * vnRel;
          const vtz = rvz - nz * vnRel;
          const vtMag = Math.sqrt(vtx * vtx + vty * vty + vtz * vtz);
          const baseMu = Math.min(6.5, effectiveFriction * (1 + wet * 0.45) * gripBoost);
          const staticFrictionRatio = this.subColStaticFrictionRatio;
          const stictionThresh = Math.max(0.00022, 0.016 * this.subColSubDt) * Math.min(2.2, staticFrictionRatio);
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
              Math.max(0.00018, 0.01 * this.subColSubDt),
              this.coulombScratch
            );
            prev[i3] = x - (sdx + cRes.rvx);
            prev[i3 + 1] = y - (sdy + cRes.rvy);
            prev[i3 + 2] = z - (sdz + cRes.rvz);
          }
          // Resting contact sleep on a stationary skin surface eliminates sub-millimeter solver shimmer
          if (sdx === 0 && sdy === 0 && sdz === 0) {
            const postVx = x - prev[i3];
            const postVy = y - prev[i3 + 1];
            const postVz = z - prev[i3 + 2];
            if (postVx * postVx + postVy * postVy + postVz * postVz < 0.00038 * 0.00038) {
              prev[i3] = x - postVx * 0.18;
              prev[i3 + 1] = y - postVy * 0.18;
              prev[i3 + 2] = z - postVz * 0.18;
            }
          }
        }
      } else {
        pos[i3] = x;
        pos[i3 + 1] = y;
        pos[i3 + 2] = z;
      }
      return true;
    } else if (wet > 0.15 && signedDist < 0.022) {
      const cling = (signedDist - effectiveBvhClearance) * wet * 0.18;
      pos[i3] = x - nx * cling;
      pos[i3 + 1] = Math.max(0.02, y - ny * cling * 0.35);
      pos[i3 + 2] = z - nz * cling;
    }
    return false;
  }

  private resolveCoreEnvelopeForVertex(
    i: number,
    i3: number,
    wet: number,
    skel: SkeletonColliderFrame | null,
    measurements: BodyMeasurements
  ): void {
    if (this.avatarBodyProfile) return;
    const pos = this.positions;
    const prev = this.prevPositions;
    let x = pos[i3];
    const y = pos[i3 + 1];
    let z = pos[i3 + 2];
    const pelvisY = this.subColPelvisY;
    // Stop horizontal torso-cylinder backstop below shoulder ridge when 3D shoulder capsules exist,
    // and use C^1 smoothstep ramps at both lower hip and upper chest boundaries to eliminate radial step cliffs!
    const hasCaps = Boolean(skel && skel.capsules.length > 0);
    const minTorsoEnvY = pelvisY - 0.18;
    const maxTorsoEnvY = hasCaps ? pelvisY + 0.40 : pelvisY + 0.58;
    if (y <= minTorsoEnvY || y >= maxTorsoEnvY) return;
    // Never push bifurcated pant/boxer/brief leg-tube crotch vertices radially out of the single torso ellipsoid!
    if (this.isPattern2DTopology && this.subColHasRestOutDirs && y < pelvisY + 0.02) {
      const rox = this.restOutDirs[i * 2];
      const roz = this.restOutDirs[i * 2 + 1];
      const rLenSq = rox * rox + roz * roz;
      if (rLenSq >= 0.04 && rLenSq < 0.55) return;
    }
    let envBlend = 1.0;
    if (y < minTorsoEnvY + 0.08) {
      const u = (y - minTorsoEnvY) / 0.08;
      envBlend *= u * u * (3 - 2 * u);
    }
    if (hasCaps && y > maxTorsoEnvY - 0.05) {
      const u = (maxTorsoEnvY - y) / 0.05;
      envBlend *= u * u * (3 - 2 * u);
    }
    const upperBlend = Math.max(0, Math.min(1, (y - (pelvisY + 0.08)) / 0.3));
    const envCx = this.subColPelvisX + (this.subColChestX - this.subColPelvisX) * upperBlend;
    const envCz = this.subColPelvisZ + (this.subColChestZ - this.subColPelvisZ) * upperBlend;
    const localEvalY = Math.max(0.66, Math.min(1.44, y - (skel?.waistOffsetY ?? 0)));
    evaluateAvatarRadiusInto(localEvalY, measurements, _evalRadScratch);
    const fitNow = this.subColSkelFit + ((skel?.chestFitScale ?? this.subColSkelFit) - this.subColSkelFit) * upperBlend;
    const envRx = _evalRadScratch.rx * fitNow + this.subColSkelClearance;
    const envRz = _evalRadScratch.rz * fitNow + this.subColSkelClearance;
    const lx = x - envCx;
    const lz = z - envCz;
    const normSq = (lx * lx) / (envRx * envRx) + (lz * lz) / (envRz * envRz);

    // Only project vertices strictly inside the torso ellipse; never teleport already-outside seam vertices!
    if (normSq < 1.0) {
      if (this.subColHasTouchMask) {
        this.vertexTouchingSkin[i] = 1;
      }
      let targetX = x;
      let targetZ = z;
      if (normSq < 0.25) {
        const cYaw = this.subColHasYawTwist ? Math.cos(this.subColHipsYaw + this.subColYawDiff * upperBlend) : this.subColCosHipsYaw;
        const sYaw = this.subColHasYawTwist ? Math.sin(this.subColHipsYaw + this.subColYawDiff * upperBlend) : this.subColSinHipsYaw;
        const restX = this.restPositions[i3];
        const restZ = this.restPositions[i3 + 2];
        const rotRestX = restX * cYaw + restZ * sYaw;
        const rotRestZ = -restX * sYaw + restZ * cYaw;
        const rotRestLen = Math.sqrt(rotRestX * rotRestX + rotRestZ * rotRestZ);
        const outDirX = rotRestLen > 1e-4 ? rotRestX / rotRestLen : 0;
        const outDirZ = rotRestLen > 1e-4 ? rotRestZ / rotRestLen : 1;
        targetX = envCx + outDirX * envRx;
        targetZ = envCz + outDirZ * envRz;
      } else {
        const scale = 1.0 / Math.sqrt(normSq);
        targetX = envCx + lx * scale;
        targetZ = envCz + lz * scale;
      }
      x += (targetX - x) * envBlend;
      z += (targetZ - z) * envBlend;
      pos[i3] = x;
      pos[i3 + 2] = z;
      const localFric = wet > 0.1 ? this.subColFrictionRetain * (1 - wet * 0.55) : this.subColFrictionRetain;
      prev[i3] = x - (x - prev[i3]) * localFric;
      prev[i3 + 2] = z - (z - prev[i3 + 2]) * localFric;
    }
  }


  private resolveTorsoBackstopForVertex(i: number, i3: number): void {
    const prof = this.avatarBodyProfile;
    if (!prof || !this.skeletonColliders || this.subColHasBvh) return;
    const pos = this.positions;
    const prev = this.prevPositions;
    const py = pos[i3 + 1];
    if (py < this.subColProfMinY || py > this.subColProfMaxY) return;
    // Smooth C^1 transition strictly above the crotch fork for bifurcated pant/boxer/brief leg-tube vertices
    // so inner-thigh vertices are never blasted outward while hip/waist vertices smoothly join the torso profile!
    let legTubeBlend = 1.0;
    let isPureTorsoRestDir = false;
    let rox = 0;
    let roz = 0;
    if (this.subColHasRestOutDirs) {
      rox = this.restOutDirs[i * 2];
      roz = this.restOutDirs[i * 2 + 1];
      const rLenSq = rox * rox + roz * roz;
      isPureTorsoRestDir = rLenSq >= 0.74 * 0.74;
      if (this.isPattern2DTopology && rLenSq >= 0.04 && rLenSq < 0.55) {
        const rampLo = prof.hipY + 0.005;
        const rampHi = prof.hipY + 0.065;
        if (py <= rampLo) return;
        if (py < rampHi) {
          const u = (py - rampLo) / (rampHi - rampLo);
          legTubeBlend = u * u * (3 - 2 * u);
        }
      }
    }
    const upperBlend = Math.max(0, Math.min(1, (py - prof.waistY) * this.subColProfInvSpanY));
    const cx = this.subColPelvisX + (this.subColChestX - this.subColPelvisX) * upperBlend;
    const cz = this.subColPelvisZ + (this.subColChestZ - this.subColPelvisZ) * upperBlend;
    let lx = pos[i3] - cx;
    let lz = pos[i3 + 2] - cz;
    let cY = this.subColCosNegHipsYaw;
    let sY = this.subColSinNegHipsYaw;
    if (this.subColHasYawTwist && upperBlend > 0) {
      const negYaw = -(this.subColHipsYaw + this.subColYawDiff * upperBlend);
      cY = Math.cos(negYaw);
      sY = Math.sin(negYaw);
    }
    let rSq = lx * lx + lz * lz;
    const localX0 = lx * cY + lz * sY;
    const localZ0 = -lx * sY + lz * cY;
    const theta0 = Math.atan2(localX0, localZ0);
    const layerExtra =
      this.isArticulatedTopology && i < this.vertexLayerOffset.length
        ? this.vertexLayerOffset[i]
        : 0;
    let minR = sampleAvatarBodyProfileRadius(prof, py, theta0) + this.subColMinClearance + layerExtra;
    // Deep-penetration directional safety for pure torso vertices (e.g., sudden XL body morph):
    // use yaw-rotated rest outward normal so vertices never teleport to the wrong side of the waist!
    if (isPureTorsoRestDir && rSq < minR * minR * 0.2025) {
      const posYawCos = cY;
      const posYawSin = -sY;
      const wox = rox * posYawCos + roz * posYawSin;
      const woz = -rox * posYawSin + roz * posYawCos;
      const wLen = Math.hypot(wox, woz);
      if (wLen > 0.1) {
        lx = wox / wLen;
        lz = woz / wLen;
        rSq = 1.0;
        const thetaRest = Math.atan2(rox, roz);
        minR = sampleAvatarBodyProfileRadius(prof, py, thetaRest) + this.subColMinClearance + layerExtra;
      }
    }
    const r = Math.sqrt(rSq);
    if (r < minR && r > 1e-5) {
      if (this.subColHasTouchMask) {
        this.vertexTouchingSkin[i] = 1;
      }
      const targetR = r + (minR - r) * legTubeBlend;
      const sc = targetR / r;
      pos[i3] = cx + lx * sc;
      pos[i3 + 2] = cz + lz * sc;
      prev[i3] = pos[i3] - (pos[i3] - prev[i3]) * 0.22;
      prev[i3 + 2] = pos[i3 + 2] - (pos[i3 + 2] - prev[i3 + 2]) * 0.22;
    }
  }

  private solveVertexCollisionsSubstep(
    pos: Float32Array,
    prev: Float32Array,
    invM: Float32Array,
    nVerts: number,
    rainWet: number,
    skel: SkeletonColliderFrame | null,
    measurements: BodyMeasurements,
    poseId: ExtendedAvatarPoseId
  ): void {
    if (this.subColHasTouchMask) {
      this.vertexTouchingSkin.fill(0);
    }
    const hasBvh = this.subColHasBvh;
    const surfContacts = skel?.surfaceContacts;
    const hasSkelCaps = Boolean(skel && skel.capsules.length > 0);
    const hasRestOutDirs = this.subColHasRestOutDirs;
    const activeCapCount = this.subColActiveCapCount;
    const minClearanceM = this.subColMinClearance;
    const crotchSplitY = (this.avatarBodyProfile?.hipY ?? 0.86) - 0.015;

    if (hasBvh || hasSkelCaps) {
      const contactStride = this.subColContactStride;
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        if (pos[i3 + 1] < 0.02) {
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

        if (hasBvh && surfContacts && (!isArticulatedSleeve || this.isPattern2DTopology)) {
          const so = i * contactStride;
          const snx = surfContacts[so + 3];
          const sny = surfContacts[so + 4];
          const snz = surfContacts[so + 5];
          if (snx * snx + sny * sny + snz * snz >= 0.25) {
            this.resolveBvhContactForVertex(surfContacts, i, i3, wet, true);
          }
        }
        if (!isArticulatedSleeve && !hasBvh) {
          if (this.avatarBodyProfile) {
            this.resolveTorsoBackstopForVertex(i, i3);
          } else {
            this.resolveCoreEnvelopeForVertex(i, i3, wet, skel, measurements);
          }
        }
      }
      if (activeCapCount > 0) {
        solveSkeletonCapsulesBatchPass(
          pos,
          prev,
          invM,
          nVerts,
          surfContacts,
          hasBvh,
          contactStride,
          this.isPattern2DTopology,
          this.isArticulatedTopology,
          this.vertexRegion,
          this.vertexLayerOffset,
          this.restOutDirs,
          hasRestOutDirs,
          this.restPositions,
          this.vertexTouchingSkin,
          this.subColHasTouchMask,
          this.vertexContactGrip,
          this.vertexHoopPressure,
          this.subColHasHoopPress,
          activeCapCount,
          this.subColLegCapCount,
          this.subColMaxLegCapY,
          this.subColSkelClearance,
          this.subColPelvisY,
          this.subColHipsYaw,
          this.subColYawDiff,
          this.subColHasYawTwist,
          this.subColCosHipsYaw,
          this.subColSinHipsYaw,
          this.subColEffectiveFriction,
          this.subColStaticStickThreshold,
          this.subColStaticStickSq,
          this.subColSubDt,
          false,
          this.capAx,
          this.capAy,
          this.capAz,
          this.capAbx,
          this.capAby,
          this.capAbz,
          this.capInvAbLenSq,
          this.capRadA,
          this.capRadDelta,
          this.capSubDx,
          this.capSubDy,
          this.capSubDz,
          this.capMinY,
          this.capMaxY,
          this.capKindCode,
          this.capSideCode,
          this.coulombScratch,
          this.skinTargetPos,
          this.hasLiveSkinTargetsThisFrame,
          this.bilateralLegTopo && this.bilateralLegTopo.hasBifurcatedLegs
            ? this.bilateralLegTopo.legSide
            : null
        );
      }
      return;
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

      if (this.isPattern2DTopology) {
        let isSleeveVert = false;
        let isLegTubeVert = false;
        if (hasRestOutDirs) {
          const rox = this.restOutDirs[i * 2];
          const roz = this.restOutDirs[i * 2 + 1];
          const rLenSq = rox * rox + roz * roz;
          isSleeveVert = rLenSq < 0.04;
          isLegTubeVert = rLenSq >= 0.04 && rLenSq < 0.55;
        }
        if (isSleeveVert) continue;
        if (isLegTubeVert && y < crotchSplitY) {
          const restX = i3 < this.restPositions.length ? this.restPositions[i3] : x;
          const sideSign = restX >= 0 ? 1 : -1;
          const legT = Math.max(0, Math.min(1, (crotchSplitY - y) / Math.max(0.25, crotchSplitY - 0.1)));
          const hipScale = Math.max(0.84, Math.min(1.24, (measurements.lowHip || 96) / 96));
          const legCx = sideSign * (0.088 + (0.075 - 0.088) * legT) * (0.6 + 0.4 * hipScale);
          const localLayerOff = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
          const legR = (0.072 + (0.046 - 0.072) * legT) * hipScale + minClearanceM + localLayerOff;
          const dlx = x - legCx;
          const dlz = z;
          const dSq = dlx * dlx + dlz * dlz;
          if (dSq < legR * legR && dSq > 1e-8) {
            if (this.subColHasTouchMask) this.vertexTouchingSkin[i] = 1;
            const d = Math.sqrt(dSq);
            const invD = 1 / d;
            const nx = dlx * invD;
            const nz = dlz * invD;
            const pen = legR - d;
            let nextX = legCx + nx * legR;
            // Prevent medial thigh push from crossing x = 0 onto the opposite leg
            if (sideSign > 0 && restX > 0.004 && nextX < 0.002) nextX = 0.002;
            if (sideSign < 0 && restX < -0.004 && nextX > -0.002) nextX = -0.002;
            x = nextX;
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
              pen + (this.subColHasHoopPress ? this.vertexHoopPressure[i] * 2.0 : 0),
              Math.min(3.2, this.subColEffectiveFriction * (1 + wet * this.subColWetFrictionBoost) * gripBoost),
              Math.max(0.00018, 0.01 * this.subColSubDt),
              this.coulombScratch
            );
            prev[i3] = x - cRes.rvx;
            prev[i3 + 1] = pos[i3 + 1] - cRes.rvy;
            prev[i3 + 2] = z - cRes.rvz;
          }
        } else if (y <= 1.485) {
          evaluateAvatarRadiusInto(y, measurements, _evalRadScratch);
          evaluatePoseCenterOffsetInto(y, poseId, this.walkPhaseRad, _poseOffScratch);
          const cx = _poseOffScratch.cx;
          const cz = _poseOffScratch.cz;
          const lx = x - cx;
          const lz = z - cz;
          const localLayerOff = i < this.vertexLayerOffset.length ? this.vertexLayerOffset[i] : 0;
          const targetRx = _evalRadScratch.rx + minClearanceM + localLayerOff;
          const targetRz = _evalRadScratch.rz * _poseOffScratch.zScale + minClearanceM + localLayerOff;
          const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);
          const localHoopP = this.subColHasHoopPress ? this.vertexHoopPressure[i] : 0;
          const hitLimit = localHoopP > 1e-5 ? 1.055 : 1.0;

          if (normSq < hitLimit && normSq > 1e-8) {
            if (this.subColHasTouchMask) {
              this.vertexTouchingSkin[i] = 1;
            }
            const rNorm = Math.sqrt(normSq);
            evaluateAvatarRadiusInto(Math.min(1.46, y + 0.015), measurements, _evalRadUpScratch);
            evaluateAvatarRadiusInto(Math.max(0.02, y - 0.015), measurements, _evalRadDnScratch);
            const dRdy =
              (_evalRadUpScratch.rx - _evalRadDnScratch.rx + (_evalRadUpScratch.rz - _evalRadDnScratch.rz)) *
              0.5 /
              0.03;
            let nx = lx / (targetRx * targetRx);
            let nz = lz / (targetRz * targetRz);
            const hLen = Math.max(1e-5, Math.sqrt(nx * nx + nz * nz));
            nx /= hLen;
            nz /= hLen;
            let ny = Math.max(-0.45, Math.min(0.85, -dRdy));
            const n3Len = Math.max(1e-5, Math.sqrt(nx * nx + ny * ny + nz * nz));
            nx /= n3Len;
            ny /= n3Len;
            nz /= n3Len;

            let radPen = 0;
            let nextY = pos[i3 + 1];
            if (normSq < 1.0) {
              const scale = 1.0 / rNorm;
              const pushedX = cx + lx * scale;
              const pushedZ = cz + lz * scale;
              const pdx = pushedX - x;
              const pdz = pushedZ - z;
              const rawRadPen = Math.sqrt(pdx * pdx + pdz * pdz);
              let indentM = 0;
              if (this.subColSoftTissueMaxIndentM > 1e-5 && rawRadPen > 1e-6) {
                indentM = Math.min(this.subColSoftTissueMaxIndentM, rawRadPen * 0.45);
              }
              radPen = Math.max(0, rawRadPen - indentM);
              const pushRatio = rawRadPen > 1e-7 ? radPen / rawRadPen : 0;
              x += pdx * pushRatio;
              z += pdz * pushRatio;
              // Coulomb-consistent sloped torso support:
              // Radial hoop compression only slides uphill if slope exceeds the Coulomb friction cone
              // (ny > mu * nh) OR when catching downward gravitational penetration on a shoulder shelf (y < prevY).
              // Also absorb 85% of vertical contact projection into prevY so contact never pumps upward velocity!
              if (ny > 0.04 && radPen > 0) {
                const nh = Math.sqrt(nx * nx + nz * nz);
                const gripBoostLoc = i < this.vertexContactGrip.length ? this.vertexContactGrip[i] : 1.0;
                const localMu = Math.min(
                  2.4,
                  this.subColEffectiveFriction * (1 + wet * this.subColWetFrictionBoost) * gripBoostLoc
                );
                const rawUpLift = ny * radPen;
                const downwardDrop = Math.max(0, prev[i3 + 1] - y);
                let upLift = 0;
                if (ny > localMu * nh * 0.85) {
                  // Steep shoulder shelf exceeding static friction cone -> full normal support
                  upLift = rawUpLift;
                } else if (downwardDrop > 0) {
                  // Catch downward gravity penetration cleanly without ratcheting stationary tight bands upward
                  upLift = Math.min(rawUpLift, downwardDrop);
                }
                if (upLift > 0) {
                  nextY = Math.max(0.02, y + upLift);
                  prev[i3 + 1] += upLift * 0.85;
                }
              }
              pos[i3] = x;
              pos[i3 + 1] = nextY;
              pos[i3 + 2] = z;
              if (rawRadPen > 1e-6) {
                this.recordContactForceAndSoftTissue(i, nextY, rawRadPen, indentM);
              }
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
            const vnRel = rvx * nx + rvy * ny + rvz * nz;
            const vtx = rvx - nx * vnRel;
            const vty = rvy - ny * vnRel;
            const vtz = rvz - nz * vnRel;
            const vtMag = Math.sqrt(vtx * vtx + vty * vty + vtz * vtz);
            const baseMu = Math.min(
              6.5,
              this.subColEffectiveFriction * (1 + wet * this.subColWetFrictionBoost) * gripBoost
            );
            const staticFrictionRatio = this.subColStaticFrictionRatio;
            const stictionThresh =
              Math.max(0.00022, 0.016 * this.subColSubDt) * Math.min(2.2, staticFrictionRatio);
            if (
              vtMag < stictionThresh &&
              baseMu * staticFrictionRatio * Math.max(normalLoad, 0.00045) >= vtMag * 0.65
            ) {
              const outVn = vnRel > 0 ? vnRel : 0;
              prev[i3] = x - nx * outVn;
              prev[i3 + 1] = nextY - ny * outVn;
              prev[i3 + 2] = z - nz * outVn;
            } else {
              const effMu =
                vtMag < stictionThresh * 2.2
                  ? Math.min(7.5, baseMu * staticFrictionRatio)
                  : Math.min(4.8, baseMu);
              const cRes = computeSmoothCoulombFriction(
                rvx,
                rvy,
                rvz,
                nx,
                ny,
                nz,
                normalLoad,
                effMu,
                Math.max(0.00018, 0.01 * this.subColSubDt),
                this.coulombScratch
              );
              prev[i3] = x - cRes.rvx;
              prev[i3 + 1] = nextY - cRes.rvy;
              prev[i3 + 2] = z - cRes.rvz;
            }
          }
        }
      } else {
        evaluateAvatarRadiusInto(y, measurements, _evalRadScratch);
        evaluatePoseCenterOffsetInto(y, poseId, this.walkPhaseRad, _poseOffScratch);
        const cx = _poseOffScratch.cx;
        const cz = _poseOffScratch.cz;
        const lx = x - cx;
        const lz = z - cz;
        const targetRx = _evalRadScratch.rx + minClearanceM;
        const targetRz = _evalRadScratch.rz * _poseOffScratch.zScale + minClearanceM;
        const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);

        if (normSq < 1.015 && normSq > 1e-8) {
          if (this.subColHasTouchMask) {
            this.vertexTouchingSkin[i] = 1;
          }
          if (normSq < 1.0) {
            const rNorm = Math.sqrt(normSq);
            const scale = 1.0 / rNorm;
            const pushedX = cx + lx * scale;
            const pushedZ = cz + lz * scale;
            const pdx = pushedX - x;
            const pdz = pushedZ - z;
            const rawPen = Math.sqrt(pdx * pdx + pdz * pdz);
            let indentM = 0;
            if (this.subColSoftTissueMaxIndentM > 1e-5 && rawPen > 1e-6) {
              indentM = Math.min(this.subColSoftTissueMaxIndentM, rawPen * 0.45);
            }
            const effPen = Math.max(0, rawPen - indentM);
            const ratio = rawPen > 1e-7 ? effPen / rawPen : 0;
            x += pdx * ratio;
            z += pdz * ratio;
            pos[i3] = x;
            pos[i3 + 2] = z;
            if (rawPen > 1e-6) {
              this.recordContactForceAndSoftTissue(i, y, rawPen, indentM);
            }
          }
          const rvx = x - prev[i3];
          const rvy = pos[i3 + 1] - prev[i3 + 1];
          const rvz = z - prev[i3 + 2];
          if (rvx * rvx + rvy * rvy + rvz * rvz < this.subColStaticStickSq) {
            prev[i3] = x;
            prev[i3 + 1] = pos[i3 + 1];
            prev[i3 + 2] = z;
          } else {
            const localFric =
              wet > 0.1
                ? this.subColFrictionRetain * 0.16 * (1 - wet * 0.5)
                : this.subColFrictionRetain * 0.22;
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
  }

  private solvePostCollisionBarrierSubstep(
    pos: Float32Array,
    invM: Float32Array,
    nVerts: number,
    postPasses: number,
    maxFabricStretch: number,
    globalSeamStr: number,
    skel: SkeletonColliderFrame | null,
    measurements: BodyMeasurements
  ): void {
    const surfContacts = skel?.surfaceContacts;
    const hasBvh = this.subColHasBvh;
    const activeCapCount = this.subColActiveCapCount;
    const hasRestOutDirs = this.subColHasRestOutDirs;
    for (let pass = 0; pass < postPasses; pass++) {
      solvePostCollisionStrainAndSeamsPass(
        pos,
        invM,
        this.springA,
        this.springB,
        this.springRest,
        this.structuralSpringIndices,
        this.structuralSpringCount,
        maxFabricStretch,
        this.sewA,
        this.sewB,
        this.sewInitGap,
        this.sewStrength,
        this.sewStiffMult,
        this.sewZipOpen,
        this.sewTAlong,
        this.sewCount,
        this.isSplitPanelTopology,
        this.sewingActive,
        this.sewingProgress,
        globalSeamStr,
        0.68
      );
      if (activeCapCount > 0) {
        solveSkeletonCapsulesBatchPass(
          pos,
          this.prevPositions,
          invM,
          nVerts,
          surfContacts,
          hasBvh,
          this.subColContactStride,
          this.isPattern2DTopology,
          this.isArticulatedTopology,
          this.vertexRegion,
          this.vertexLayerOffset,
          this.restOutDirs,
          hasRestOutDirs,
          this.restPositions,
          this.vertexTouchingSkin,
          this.subColHasTouchMask,
          this.vertexContactGrip,
          this.vertexHoopPressure,
          this.subColHasHoopPress,
          activeCapCount,
          this.subColLegCapCount,
          this.subColMaxLegCapY,
          this.subColSkelClearance,
          this.subColPelvisY,
          this.subColHipsYaw,
          this.subColYawDiff,
          this.subColHasYawTwist,
          this.subColCosHipsYaw,
          this.subColSinHipsYaw,
          this.subColEffectiveFriction,
          this.subColStaticStickThreshold,
          this.subColStaticStickSq,
          this.subColSubDt,
          true,
          this.capAx,
          this.capAy,
          this.capAz,
          this.capAbx,
          this.capAby,
          this.capAbz,
          this.capInvAbLenSq,
          this.capRadA,
          this.capRadDelta,
          this.capSubDx,
          this.capSubDy,
          this.capSubDz,
          this.capMinY,
          this.capMaxY,
          this.capKindCode,
          this.capSideCode,
          this.coulombScratch,
          this.skinTargetPos,
          this.hasLiveSkinTargetsThisFrame,
          this.bilateralLegTopo && this.bilateralLegTopo.hasBifurcatedLegs
            ? this.bilateralLegTopo.legSide
            : null
        );
      }
      const contactStride = this.subColContactStride;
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
          if (!isArtSleeve && !hasBvh) {
            if (this.avatarBodyProfile) {
              this.resolveTorsoBackstopForVertex(i, i3);
            } else {
              this.resolveCoreEnvelopeForVertex(i, i3, 0, skel, measurements);
            }
          }
          if (hasBvh && surfContacts && (!isArtSleeve || this.isPattern2DTopology)) {
            const so = i * contactStride;
            const snx = surfContacts[so + 3];
            const sny = surfContacts[so + 4];
            const snz = surfContacts[so + 5];
            if (snx * snx + sny * sny + snz * snz >= 0.25) {
              this.resolveBvhContactForVertex(surfContacts, i, i3, 0, false);
            }
          }
        }
      }
    }
  }

  private projectParametricSeamVert(
    vIdx: number,
    v3: number,
    measurements: BodyMeasurements
  ): void {
    const pos = this.positions;
    const py = pos[v3 + 1];
    const maxParamSeamY =
      this.skeletonColliders && this.skeletonColliders.capsules.length > 0
        ? this.subColPelvisY + 0.40
        : 1.485;
    if (py > maxParamSeamY || py < 0.04) return;
    if (this.isPattern2DTopology && this.subColHasRestOutDirs) {
      const rox = this.restOutDirs[vIdx * 2];
      const roz = this.restOutDirs[vIdx * 2 + 1];
      const rLenSq = rox * rox + roz * roz;
      if (rLenSq < 0.04) return;
      if (rLenSq < 0.55 && py < (this.avatarBodyProfile?.hipY ?? 0.86) - 0.015) return;
    }
    evaluateAvatarRadiusInto(py, measurements, _evalRadScratch);
    evaluatePoseCenterOffsetInto(py, this.subColPoseId, this.walkPhaseRad, _poseOffScratch);
    const lOff = vIdx < this.vertexLayerOffset.length ? this.vertexLayerOffset[vIdx] : 0;
    const tRx = _evalRadScratch.rx + this.subColMinClearance + lOff;
    const tRz = _evalRadScratch.rz * _poseOffScratch.zScale + this.subColMinClearance + lOff;
    const lx = pos[v3] - _poseOffScratch.cx;
    const lz = pos[v3 + 2] - _poseOffScratch.cz;
    const nSq = (lx * lx) / (tRx * tRx) + (lz * lz) / (tRz * tRz);
    if (nSq < 1.0 && nSq > 1e-8) {
      const sc = 1.0 / Math.sqrt(nSq);
      pos[v3] = _poseOffScratch.cx + lx * sc;
      pos[v3 + 2] = _poseOffScratch.cz + lz * sc;
    }
  }

  private solvePostCollisionSeamLockSubstep(
    pos: Float32Array,
    prev: Float32Array,
    invM: Float32Array,
    isFinalSubstep: boolean,
    globalSeamStr: number,
    skel: SkeletonColliderFrame | null,
    measurements: BodyMeasurements,
    reverseSweep = false
  ): void {
    const nSew = this.sewCount;
    const seamLockPasses = isFinalSubstep ? 2 : 1;
    const hasBvh = this.subColHasBvh;
    const surfContacts = skel?.surfaceContacts;
    const hasRestOutDirs = this.subColHasRestOutDirs;
    const prof = this.avatarBodyProfile;
    const chestX = this.subColChestX;
    const chestZ = this.subColChestZ;

    for (let slp = 0; slp < seamLockPasses; slp++) {
      const rev = ((slp & 1) === 1) !== reverseSweep;
      const kStart = rev ? nSew - 1 : 0;
      const kEnd = rev ? -1 : nSew;
      const kStep = rev ? -1 : 1;
      for (let k = kStart; k !== kEnd; k += kStep) {
        const zipOpen = this.sewZipOpen[k];
        if (zipOpen > 0.02 && this.sewTAlong[k] <= zipOpen) continue;
        const effStr = (this.sewStrength[k] * 0.01) * globalSeamStr * this.sewStiffMult[k];
        if (effStr < 0.72) continue;
        const a = this.sewA[k];
        const b = this.sewB[k];
        const wa = invM[a];
        const wb = invM[b];
        const wSum = wa + wb;
        if (wSum <= 0) continue;
        const a3 = a * 3;
        const b3 = b * 3;
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist > 0.00025 && dist >= 1e-6) {
          const lockGain = isFinalSubstep
            ? Math.min(0.995, 0.94 + (effStr - 0.72) * 0.22)
            : Math.min(0.96, 0.84 + (effStr - 0.72) * 0.3);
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
          if (wa > 0 && wb > 0) {
            const vax = pos[a3] - prev[a3];
            const vay = pos[a3 + 1] - prev[a3 + 1];
            const vaz = pos[a3 + 2] - prev[a3 + 2];
            const vbx = pos[b3] - prev[b3];
            const vby = pos[b3 + 1] - prev[b3 + 1];
            const vbz = pos[b3 + 2] - prev[b3 + 2];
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

        const aOutLen = hasRestOutDirs
          ? Math.sqrt(
              this.restOutDirs[a * 2] * this.restOutDirs[a * 2] +
                this.restOutDirs[a * 2 + 1] * this.restOutDirs[a * 2 + 1]
            )
          : 1;
        const bOutLen = hasRestOutDirs
          ? Math.sqrt(
              this.restOutDirs[b * 2] * this.restOutDirs[b * 2] +
                this.restOutDirs[b * 2 + 1] * this.restOutDirs[b * 2 + 1]
            )
          : 1;
        const isArmholeJoin =
          this.isPattern2DTopology &&
          hasRestOutDirs &&
          ((aOutLen >= 0.74 && bOutLen < 0.04) || (bOutLen >= 0.74 && aOutLen < 0.04));

        if (hasBvh && surfContacts) {
          this.resolveBvhContactForVertex(surfContacts, a, a3, 0, false);
          this.resolveBvhContactForVertex(surfContacts, b, b3, 0, false);
        } else if (prof) {
          const isSleevePair = this.isPattern2DTopology && hasRestOutDirs && aOutLen < 0.04 && bOutLen < 0.04;
          if (!isSleevePair) {
            this.resolveTorsoBackstopForVertex(a, a3);
            this.resolveTorsoBackstopForVertex(b, b3);
          }
        } else if (this.isPattern2DTopology) {
          this.projectParametricSeamVert(a, a3, measurements);
          this.projectParametricSeamVert(b, b3, measurements);
        } else {
          this.resolveCoreEnvelopeForVertex(a, a3, 0, skel, measurements);
          this.resolveCoreEnvelopeForVertex(b, b3, 0, skel, measurements);
        }

        if (wa > 0 && wb > 0) {
          // Only apply armhole socket lift during initial drape settle or active arm swing (never as an eternal static kick!)
          const armLift =
            isArmholeJoin && (this.iterationCount < 16 || this.walkCycleEnabled) ? 0.0014 : 0;
          const mx = (pos[a3] + pos[b3]) * 0.5;
          const my = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;
          const mz = (pos[a3 + 2] + pos[b3 + 2]) * 0.5;
          pos[a3] = mx;
          pos[a3 + 1] = my;
          pos[a3 + 2] = mz;
          pos[b3] = mx;
          pos[b3 + 1] = my;
          pos[b3 + 2] = mz;
          let liftDx = 0;
          let liftDz = 0;
          if (armLift > 0) {
            const rx = mx - chestX;
            const rz = mz - chestZ;
            const rLen = Math.max(1e-4, Math.sqrt(rx * rx + rz * rz));
            liftDx = (rx / rLen) * armLift;
            liftDz = (rz / rLen) * armLift;
            pos[a3] += liftDx;
            pos[a3 + 2] += liftDz;
            pos[b3] = pos[a3];
            pos[b3 + 1] = pos[a3 + 1];
            pos[b3 + 2] = pos[a3 + 2];
          } else if (hasBvh && surfContacts) {
            this.resolveBvhContactForVertex(surfContacts, a, a3, 0, false);
            pos[b3] = pos[a3];
            pos[b3 + 1] = pos[a3 + 1];
            pos[b3 + 2] = pos[a3 + 2];
          } else if (!prof && this.isPattern2DTopology) {
            this.projectParametricSeamVert(a, a3, measurements);
            pos[b3] = pos[a3];
            pos[b3 + 1] = pos[a3 + 1];
            pos[b3 + 2] = pos[a3 + 2];
          }
          const avgPx = (prev[a3] + prev[b3]) * 0.5 + liftDx;
          const avgPy = (prev[a3 + 1] + prev[b3 + 1]) * 0.5;
          const avgPz = (prev[a3 + 2] + prev[b3 + 2]) * 0.5 + liftDz;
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

  private solveArticulatedLeashSubstep(
    pos: Float32Array,
    prev: Float32Array,
    invM: Float32Array,
    nVerts: number,
    subAlphaLeash: number
  ): void {
    const prevTargets = this.prevSkinTargetPos;
    const currTargets = this.skinTargetPos;
    const maxDrifts = this.vertexMaxDrift;
    const hasTouchMask = this.subColHasTouchMask;
    const touchMask = this.vertexTouchingSkin;
    const regions = this.vertexRegion;
    const regLen = regions.length;
    const grab = this.grabHandle;
    const grabR = grab ? grab.radiusM + 0.08 : 0;
    const grabRSq = grabR * grabR;
    for (let i = 0; i < nVerts; i++) {
      if (invM[i] <= 0) continue;
      let maxD = maxDrifts[i];
      if (maxD <= 0) continue;
      const i3 = i * 3;
      if (grab) {
        const gdx = pos[i3] - grab.targetPos[0];
        const gdy = pos[i3 + 1] - grab.targetPos[1];
        const gdz = pos[i3 + 2] - grab.targetPos[2];
        if (gdx * gdx + gdy * gdy + gdz * gdz <= grabRSq) continue;
      }
      const isRegValid = i < regLen;
      const regHere = isRegValid ? regions[i] : 0;
      const isSleeve =
        isRegValid && (regHere === GARMENT_REGION.LEFT_ARM || regHere === GARMENT_REGION.RIGHT_ARM);
      const isLeg =
        isRegValid && (regHere === GARMENT_REGION.LEFT_LEG || regHere === GARMENT_REGION.RIGHT_LEG);
      const elastHere = i < this.vertexElastomeric.length ? this.vertexElastomeric[i] : 0;
      const isStockingLeg =
        isLeg && (elastHere >= 0.45 || maxD <= 0.032);
      if (hasTouchMask && touchMask[i] === 1) {
        if (isStockingLeg) {
          // Elastomeric hosiery stays tightly coaxial to swinging thighs & bent shins without fighting seam welds!
          maxD = Math.min(maxD, 0.022);
        } else if (isSleeve) {
          // Even while sliding along arm skin, never let a sleeve drift > 2.0x its max coaxial leash
          maxD *= 2.0;
        } else if (isLeg) {
          // Fitted trouser legs also keep a coaxial safety envelope during vigorous walking strides
          maxD *= 1.8;
        } else {
          continue;
        }
      } else if (isStockingLeg) {
        maxD = Math.min(maxD, 0.022);
      }
      const tx = prevTargets[i3] + (currTargets[i3] - prevTargets[i3]) * subAlphaLeash;
      const ty = prevTargets[i3 + 1] + (currTargets[i3 + 1] - prevTargets[i3 + 1]) * subAlphaLeash;
      const tz = prevTargets[i3 + 2] + (currTargets[i3 + 2] - prevTargets[i3 + 2]) * subAlphaLeash;
      const dx = pos[i3] - tx;
      const dy = pos[i3 + 1] - ty;
      const dz = pos[i3 + 2] - tz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxD * maxD) {
        const dist = Math.sqrt(distSq);
        const relaxRatio = isStockingLeg ? 0.16 : 0.45;
        const clampedD = maxD + (dist - maxD) * relaxRatio;
        const sc = clampedD / dist;
        const nx = tx + dx * sc;
        const ny = Math.max(0.02, ty + dy * sc);
        const nz = tz + dz * sc;
        pos[i3] = nx;
        pos[i3 + 1] = ny;
        pos[i3 + 2] = nz;
        const velDamp = isStockingLeg ? 0.58 : 0.82;
        prev[i3] = nx - (nx - prev[i3]) * velDamp;
        prev[i3 + 1] = ny - (ny - prev[i3 + 1]) * velDamp;
        prev[i3 + 2] = nz - (nz - prev[i3 + 2]) * velDamp;
      }
    }
  }

  /**
   * Accumulates physical SI normal contact force F_N = (m_i * pen) / Δt² [N] per vertex
   * and bins into anatomical soft-tissue feedback zones for two-way avatar coupling.
   */
  private recordContactForceAndSoftTissue(
    i: number,
    y: number,
    penM: number,
    indentM: number
  ): void {
    const wi = i < this.invMass.length ? this.invMass[i] : 0;
    if (wi <= 0 || penM <= 0) return;
    const massKg = 1 / wi;
    const dtSq = this.subColSubDtSq > 1e-9 ? this.subColSubDtSq : 1 / (480 * 480);
    // Clamp per-vertex instantaneous spike to realistic tissue load (< 6 N/vertex)
    const fN = Math.min(6.0, (massKg * penM) / dtSq);
    if (i < this.vertexContactForceN.length) {
      this.vertexContactForceN[i] += fN;
    }
    const acc = this.frameSoftTissueAccum;
    acc.totalContactN += fN;
    if (indentM > 1e-6) {
      acc.indentSumM += indentM;
      acc.indentCount += 1;
    }

    // Bin contact force into anatomical soft-tissue regions
    const prof = this.avatarBodyProfile;
    const bustY = prof?.bustY ?? 1.24;
    const waistY = prof?.waistY ?? 1.04;
    const hipY = prof?.hipY ?? 0.86;
    const kneeY = prof?.kneeY ?? 0.48;
    const isArm =
      (this.isArticulatedTopology &&
        i < this.vertexRegion.length &&
        (this.vertexRegion[i] === GARMENT_REGION.LEFT_ARM ||
          this.vertexRegion[i] === GARMENT_REGION.RIGHT_ARM)) ||
      (this.isPattern2DTopology &&
        this.subColHasRestOutDirs &&
        this.restOutDirs[i * 2] === 0 &&
        this.restOutDirs[i * 2 + 1] === 0);

    if (isArm) {
      acc.armN += fN;
    } else if (y >= (bustY + waistY) * 0.5) {
      acc.bustN += fN;
    } else if (y >= (waistY + hipY) * 0.5) {
      acc.waistN += fN;
    } else if (y >= hipY - 0.06) {
      acc.hipN += fN;
    } else if (y >= (hipY + kneeY) * 0.5) {
      acc.lowerHipN += fN;
    } else {
      acc.thighN += fN;
    }
  }

  /**
   * Zero-allocation 27-neighbor spatial-hash cloth self-collision fallback.
   * Traverses all 27 neighboring cells (dx, dy, dz ∈ {-1, 0, 1}) with cell cap 48 so
   * cell-boundary misses are completely eliminated when DAT is disabled.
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

    // Pass 4: full 27-neighbor traversal per vertex (deduplicated strictly by b > a, cap 48/cell)
    const cols = this.gridCols;
    const layerOffsets = this.vertexLayerOffset;
    const hasLayerOffsets = layerOffsets.length >= nVerts;
    const norms = this.normals;
    const hasNorms = norms.length >= nVerts * 3;
    const panelIds = this.vertexPanelIndex;
    const hasPanelIds = panelIds.length >= nVerts;
    const seamExStart = this.seamExcludeStart;
    const seamExList = this.seamExcludeList;
    const hasSeamEx = seamExStart.length > nVerts && seamExList.length > 0;
    const samePanelSkipDistSq = Math.max(minDistSq * 4.2, 0.024 * 0.024);
    const maxPerCell = 48;

    for (let a = 0; a < nVerts; a++) {
      if (invM[a] <= 0) continue;
      const a3 = a * 3;
      const ax = pos[a3];
      const ay = pos[a3 + 1];
      const az = pos[a3 + 2];
      const gx0 = Math.floor(ax * invCell);
      const gy0 = Math.floor(ay * invCell);
      const gz0 = Math.floor(az * invCell);
      const layA = hasLayerOffsets ? layerOffsets[a] : 0;
      const panA = hasPanelIds ? panelIds[a] : -1;
      const exStartA = hasSeamEx ? seamExStart[a] : 0;
      const exEndA = hasSeamEx ? seamExStart[a + 1] : 0;

      for (let ox = -1; ox <= 1; ox++) {
        const hx = (gx0 + ox) * 73856093;
        for (let oy = -1; oy <= 1; oy++) {
          const hxy = hx ^ ((gy0 + oy) * 19349663);
          for (let oz = -1; oz <= 1; oz++) {
            const h = (hxy ^ ((gz0 + oz) * 83492791)) & tableMask;
            const cnt = cellCount[h];
            if (cnt === 0) continue;
            const start = cellStart[h];
            const len = cnt > maxPerCell ? maxPerCell : cnt;
            for (let bIdx = 0; bIdx < len; bIdx++) {
              const b = entries[start + bIdx];
              if (b <= a) continue;
              const layB = hasLayerOffsets ? layerOffsets[b] : 0;
              const layerDiff = Math.abs(layA - layB);
              const isInterLayer = layerDiff > 0.001;

              if (!isInterLayer) {
                if (this.quotientExGraph && isQuotientGeodesicNeighbor(this.quotientExGraph, a, b)) {
                  continue;
                }
                if (this.isPattern2DTopology) {
                  const b3r = b * 3;
                  const rdx = this.restPositions[b3r] - this.restPositions[a3];
                  const rdy = this.restPositions[b3r + 1] - this.restPositions[a3 + 1];
                  const rdz = this.restPositions[b3r + 2] - this.restPositions[a3 + 2];
                  const restDistSq = rdx * rdx + rdy * rdy + rdz * rdz;
                  const panB = hasPanelIds ? panelIds[b] : -1;
                  if (panA >= 0 && panA === panB) {
                    if (restDistSq < samePanelSkipDistSq) continue;
                  } else {
                    if (restDistSq < minDistSq * 2.5) continue;
                    if (exStartA < exEndA) {
                      let isSeamExcluded = false;
                      for (let ex = exStartA; ex < exEndA; ex++) {
                        if (seamExList[ex] === b) {
                          isSeamExcluded = true;
                          break;
                        }
                      }
                      if (isSeamExcluded) continue;
                    }
                  }
                } else {
                  const diffIdx = b - a;
                  if (diffIdx <= 2 || Math.abs(diffIdx - cols) <= 2) continue;
                }
              }

              const b3 = b * 3;
              const dx = pos[b3] - pos[a3];
              const dy = pos[b3 + 1] - pos[a3 + 1];
              const dz = pos[b3 + 2] - pos[a3 + 2];
              const distSq = dx * dx + dy * dy + dz * dz;

              if (isInterLayer) {
                const pairMinDist = Math.min(minDist, Math.max(0.0045, layerDiff * 1.15));
                if (distSq < pairMinDist * pairMinDist && distSq > 1e-10) {
                  const outerIdx = layA > layB ? a : b;
                  const innerIdx = layA > layB ? b : a;
                  const o3 = outerIdx * 3;
                  const in3 = innerIdx * 3;
                  let nx = pos[o3] - pos[in3];
                  let ny = pos[o3 + 1] - pos[in3 + 1];
                  let nz = pos[o3 + 2] - pos[in3 + 2];
                  const dist = Math.sqrt(distSq);
                  if (hasNorms) {
                    const onx = norms[o3];
                    const ony = norms[o3 + 1];
                    const onz = norms[o3 + 2];
                    const onLenSq = onx * onx + ony * ony + onz * onz;
                    if (onLenSq > 0.25) {
                      const dot = nx * onx + ny * ony + nz * onz;
                      if (dot < 0) {
                        nx = onx;
                        ny = ony * 0.25;
                        nz = onz;
                      } else {
                        const invD = 1 / dist;
                        nx = nx * invD * 0.45 + onx * 0.55;
                        ny = (ny * invD * 0.45 + ony * 0.55) * 0.25;
                        nz = nz * invD * 0.45 + onz * 0.55;
                      }
                    }
                  }
                  const nLen = Math.hypot(nx, ny, nz);
                  if (nLen > 1e-6) {
                    const mag = Math.min(0.0042, (pairMinDist - dist) * 0.45);
                    const invN = mag / nLen;
                    pos[o3] += nx * invN * 0.88;
                    pos[o3 + 1] = Math.max(0.02, pos[o3 + 1] + ny * invN * 0.88);
                    pos[o3 + 2] += nz * invN * 0.88;
                    pos[in3] -= nx * invN * 0.12;
                    pos[in3 + 1] = Math.max(0.02, pos[in3 + 1] - ny * invN * 0.12);
                    pos[in3 + 2] -= nz * invN * 0.12;
                  }
                }
              } else if (distSq < minDistSq && distSq > 1e-9) {
                const dist = Math.sqrt(distSq);
                const pushMag = evalIpcBarrierStep(dist, minDist, 0.35, 0.0032);
                if (pushMag > 1e-7) {
                  const push = pushMag / dist;
                  const px = dx * push;
                  const py = dy * push;
                  const pz = dz * push;
                  pos[a3] -= px;
                  pos[a3 + 1] -= py;
                  pos[a3 + 2] -= pz;
                  pos[b3] += px;
                  pos[b3 + 1] += py;
                  pos[b3 + 2] += pz;
                  this.prevPositions[a3] -= px * 0.82;
                  this.prevPositions[a3 + 1] -= py * 0.82;
                  this.prevPositions[a3 + 2] -= pz * 0.82;
                  this.prevPositions[b3] += px * 0.82;
                  this.prevPositions[b3 + 1] += py * 0.82;
                  this.prevPositions[b3 + 2] += pz * 0.82;
                }
              }
            }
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
    this.isArticulatedTopology = !arrangedExploded && compiled.vertexBoneA.length === vCount;
    this.planarRestPositions = compiled.planarRestPositions;
    this.hasSkinTargetHistory = false;
    this.femDirty = true;
    this.hasPrevVelY = false;
    this.datTruncator.invalidate();

    this.vertexRegion = compiled.vertexRegion;
    this.vertexBoneA = compiled.vertexBoneA;
    this.vertexBoneB = compiled.vertexBoneB;
    this.vertexBoneWeightA = compiled.vertexBoneWeightA;
    this.vertexMaxDrift = compiled.vertexMaxDrift;
    this.vertexLayerOffset = compiled.vertexLayerOffset;
    this.vertexLayerIndex = compiled.vertexLayerIndex ?? new Uint8Array(0);
    this.bandHoops = compiled.bandHoops;
    this.featureAnchors = compiled.featureAnchors;
    this.vertexHoopPressure = new Float32Array(vCount);
    this.siliconeBandSeatY = new Float32Array(vCount);
    for (let h = 0; h < compiled.bandHoops.length; h++) {
      const hoop = compiled.bandHoops[h];
      if (hoop.zone === 'feet' && hoop.contactGrip >= 2.395) {
        for (let k = 0; k < hoop.vertexIndices.length; k++) {
          const vi = hoop.vertexIndices[k];
          if (vi >= 0 && vi < vCount) {
            this.siliconeBandSeatY[vi] = compiled.positions[vi * 3 + 1];
          }
        }
      }
    }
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
    this.vertexGrainRad = compiled.vertexGrainRad;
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
    this.rebuildSelfCollisionExclusionGraph();
    this.soaDirty = true;
    this.recomputeSpringCompliances();
  }

  private rebuildSelfCollisionExclusionGraph(): void {
    const nVerts = this.positions.length / 3;
    const panelIds = new Int16Array(nVerts);
    panelIds.fill(-1);
    for (let p = 0; p < this.panels.length; p++) {
      const panel = this.panels[p];
      const start = Math.max(0, panel.vertexStart);
      const end = Math.min(nVerts, panel.vertexStart + panel.vertexCount);
      for (let v = start; v < end; v++) {
        panelIds[v] = p;
      }
    }
    this.vertexPanelIndex = panelIds;

    const starts = new Int32Array(nVerts + 1);
    if (nVerts === 0 || this.sewingPairs.length === 0) {
      this.seamExcludeStart = starts;
      this.seamExcludeList = new Int32Array(0);
      return;
    }

    const isSeamVert = new Uint8Array(nVerts);
    for (let k = 0; k < this.sewingPairs.length; k++) {
      const pair = this.sewingPairs[k];
      if (pair.a < nVerts) isSeamVert[pair.a] = 1;
      if (pair.b < nVerts) isSeamVert[pair.b] = 1;
    }

    // Collect 1-ring mesh neighbors for seam vertices only (fast O(T))
    const ring1 = new Map<number, number[]>();
    const addRing = (u: number, v: number) => {
      let arr = ring1.get(u);
      if (!arr) {
        arr = [u];
        ring1.set(u, arr);
      }
      if (arr.length < 12 && !arr.includes(v)) {
        arr.push(v);
      }
    };
    const idx = this.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      if (isSeamVert[a]) {
        addRing(a, b);
        addRing(a, c);
      }
      if (isSeamVert[b]) {
        addRing(b, a);
        addRing(b, c);
      }
      if (isSeamVert[c]) {
        addRing(c, a);
        addRing(c, b);
      }
    }

    const exSets = new Map<number, Set<number>>();
    const addEx = (u: number, v: number) => {
      if (u === v) return;
      let s = exSets.get(u);
      if (!s) {
        s = new Set<number>();
        exSets.set(u, s);
      }
      s.add(v);
    };
    for (let k = 0; k < this.sewingPairs.length; k++) {
      const pair = this.sewingPairs[k];
      const grpA = ring1.get(pair.a) ?? [pair.a];
      const grpB = ring1.get(pair.b) ?? [pair.b];
      for (let i = 0; i < grpA.length; i++) {
        const u = grpA[i];
        for (let j = 0; j < grpB.length; j++) {
          const v = grpB[j];
          addEx(u, v);
          addEx(v, u);
        }
      }
    }

    let total = 0;
    for (let v = 0; v < nVerts; v++) {
      starts[v] = total;
      const s = exSets.get(v);
      if (s) total += s.size;
    }
    starts[nVerts] = total;
    const list = new Int32Array(total);
    let cursor = 0;
    for (let v = 0; v < nVerts; v++) {
      const s = exSets.get(v);
      if (!s) continue;
      for (const other of s) {
        list[cursor++] = other;
      }
    }
    this.seamExcludeStart = starts;
    this.seamExcludeList = list;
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
      this.vertexPanelIndex = new Int16Array(0);
      this.seamExcludeStart = new Int32Array(0);
      this.seamExcludeList = new Int32Array(0);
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
      this.vertexLayerIndex = new Uint8Array(0);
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
    this.vertexLayerIndex = new Uint8Array(0);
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
    this.vertexGrainRad = new Float32Array(vCount);
    this.applyPhysicalAreaMasses(vCount);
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
    const rainWet = Math.max(0, Math.min(1, this.physicsEnv.rainWetness));
    this.recomputeSiInvMasses(rainWet);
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

    // Align fully skin-bound elastomeric second-skin vertices to the exact smooth Phong skin normal
    // so high-poly stockings & stretch lingerie render with seamless Sakura-Rabbit Fresnel sheen & zero facets!
    const skel = this.skeletonColliders;
    const nVerts = Math.floor(pos.length / 3);
    const conformal =
      !this.isSplitPanelTopology &&
      (this.config?.construction?.fitEaseCm ?? 0) <= 1.2 &&
      skel?.conformalTargets &&
      skel.conformalTargets.length === nVerts * 6
        ? skel.conformalTargets
        : null;
    if (conformal) {
      const grab = this.grabHandle;
      const grabOuterR = grab ? Math.max(0.004, grab.radiusM) + 0.075 : 0;
      const grabOuterRSq = grabOuterR * grabOuterR;
      const hasLadderArr = this.hasLadderDamage && this.vertexLadderDamage.length >= nVerts;
      for (let i = 0; i < nVerts; i++) {
        const o6 = i * 6;
        const cnx = conformal[o6 + 3];
        const cny = conformal[o6 + 4];
        const cnz = conformal[o6 + 5];
        if (cnx * cnx + cny * cny + cnz * cnz < 0.25) continue;
        if (hasLadderArr && this.vertexLadderDamage[i] >= 0.18) continue;
        const i3 = i * 3;
        if (grab) {
          const gdx = pos[i3] - grab.targetPos[0];
          const gdy = pos[i3 + 1] - grab.targetPos[1];
          const gdz = pos[i3 + 2] - grab.targetPos[2];
          if (gdx * gdx + gdy * gdy + gdz * gdz < grabOuterRSq) continue;
        }
        norm[i3] = cnx;
        norm[i3 + 1] = cny;
        norm[i3 + 2] = cnz;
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
    const defaultMat =
      this.slotMaterialsSI[0] ??
      resolveLiveConstitutiveMaterialSI(this.fabric, this.physicsOverride, this.solverParams.stretchStiffness);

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
    const hasSlots = this.vertexGarmentSlot.length >= nVerts && this.slotMaterialsSI.length > 0;

    // Track circumferential hoop tension T_hoop [N/m] separately from axial gravity hanging tension
    // so Young-Laplace contact pressure p = T_hoop / R never conflates loose vertical gravity drape with hoop squeeze!
    const hoopTensionNM = new Float32Array(nVerts);
    const hoopCounts = new Uint16Array(nVerts);

    // Exact SI Cauchy stress: σ [kPa] = (E_mem [N/m] * ε) / (thickness [m] * 1000)
    for (let e = 0; e < nStruct; e++) {
      const spIdx = structIdx[e];
      const idxA = spA[spIdx];
      const idxB = spB[spIdx];
      const a3 = idxA * 3;
      const b3 = idxB * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const distSq = dx * dx + dy * dy + dz * dz;
      const dist = Math.sqrt(distSq);
      const baseLen = spBaseRest[spIdx];
      const safeBaseLen = baseLen > 1e-5 ? baseLen : 1e-5;
      // Tension-field textile mechanics: cloth carries tensile stress in elongation; compression buckles
      const tensileRatio = dist > baseLen ? (dist - baseLen) / safeBaseLen : 0;
      const compRatio = dist < baseLen ? (baseLen - dist) / safeBaseLen : 0;
      const strainPct = (tensileRatio + compRatio * 0.12) * 100;
      const mat = hasSlots ? (this.slotMaterialsSI[this.vertexGarmentSlot[idxA]] ?? defaultMat) : defaultMat;
      const eMemNM = (spFlags[spIdx] & 2) !== 0 ? mat.eWeftNM : mat.eWarpNM;
      const tensionNM = tensileRatio * eMemNM;
      const stressKpa = Math.min(25000, tensionNM / (Math.max(1e-4, mat.thicknessM) * 1000));

      // Horizontal/circumferential projection factor cos²(α) = (dx² + dz²) / (dx² + dy² + dz²)
      const horizFactor = distSq > 1e-10 ? (dx * dx + dz * dz) / distSq : 0;
      if (horizFactor > 0.25) {
        const hoopContrib = tensionNM * horizFactor;
        hoopTensionNM[idxA] += hoopContrib;
        hoopTensionNM[idxB] += hoopContrib;
        hoopCounts[idxA] += 1;
        hoopCounts[idxB] += 1;
      }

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
    const hasAreas = this.vertexPlanarAreaM2.length >= nVerts;
    const hasForces = this.vertexContactForceN.length >= nVerts;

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
      let localCurvRadiusM = 0.14;

      const confTargets =
        skel?.conformalTargets && skel.conformalTargets.length === nVerts * 6
          ? skel.conformalTargets
          : null;
      let usedConformalGap = false;
      if (confTargets) {
        const o6 = i * 6;
        const cnx = confTargets[o6 + 3];
        const cny = confTargets[o6 + 4];
        const cnz = confTargets[o6 + 5];
        if (cnx * cnx + cny * cny + cnz * cnz > 0.25) {
          const signedM =
            (x - confTargets[o6]) * cnx +
            (y - confTargets[o6 + 1]) * cny +
            (z - confTargets[o6 + 2]) * cnz;
          radialGapCm = Math.max(0, signedM + 0.00018) * 100;
          const isLegVert =
            i < this.vertexRegion.length &&
            (this.vertexRegion[i] === GARMENT_REGION.LEFT_LEG ||
              this.vertexRegion[i] === GARMENT_REGION.RIGHT_LEG);
          localCurvRadiusM = isLegVert ? 0.062 : 0.135;
          usedConformalGap = true;
        }
      }

      if (usedConformalGap) {
        // Flush conformal skin-manifold distance already computed above
      } else if (hasBvhSurf && surf) {
        const o = i * fitContactStride;
        const nx = surf[o + 3];
        const ny = surf[o + 4];
        const nz = surf[o + 5];
        if (nx * nx + ny * ny + nz * nz > 0.25) {
          const signedM = (x - surf[o]) * nx + (y - surf[o + 1]) * ny + (z - surf[o + 2]) * nz;
          radialGapCm = signedM * 100;
          localCurvRadiusM = Math.max(0.055, Math.hypot(surf[o] - hipsDx, surf[o + 2] - hipsDz));
        } else {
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
          if (gap < minSignedGapM) {
            minSignedGapM = gap;
            localCurvRadiusM = Math.max(0.045, taperedR);
          }
        }
        radialGapCm = (Number.isFinite(minSignedGapM) ? minSignedGapM : 0.02) * 100;
      } else if (this.avatarBodyProfile) {
        const rxLocal = x - hipsDx;
        const rzLocal = z - hipsDz;
        const lx = rxLocal * cosNegYaw + rzLocal * sinNegYaw;
        const lz = -rxLocal * sinNegYaw + rzLocal * cosNegYaw;
        const theta = Math.atan2(lx, lz);
        const sProf = sampleAvatarBodyProfile(this.avatarBodyProfile, y, theta);
        localCurvRadiusM = Math.max(0.055, sProf.radius);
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
        localCurvRadiusM = Math.max(0.055, rBody);
        radialGapCm = (rActual - rBody) * 100;
      }

      // Circumferential ease ΔC = 2π * Δr [cm] (exact cylindrical relation for body cross-section)
      this.easeMap[i] = radialGapCm * 2 * Math.PI;
      // Physical contact pressure only acts when cloth is within real skin contact band (<= 4.5mm);
      // loose cloth floating > 5mm off the body exerts zero skin pressure.
      const contactFactor = Math.max(0, 1 - Math.max(0, radialGapCm) / 0.45);
      // Physical contact pressure: direct SI normal contact force / Voronoi area [kPa] + exact Young-Laplace hoop pressure T_hoop / R
      const areaM2 = hasAreas && this.vertexPlanarAreaM2[i] > 1e-6 ? this.vertexPlanarAreaM2[i] : 0.0004;
      const directContactKpa = hasForces ? (this.vertexContactForceN[i] / areaM2) * 0.001 : 0;
      // Exact Young-Laplace law on curved body: p_Laplace [kPa] = (T_hoop [N/m] / R [m]) / 1000
      const meanHoopNM = hoopCounts[i] > 0 ? hoopTensionNM[i] / hoopCounts[i] : 0;
      const laplaceKpa = (meanHoopNM / localCurvRadiusM) * 0.001;
      this.pressureMap[i] = Math.min(40, contactFactor * Math.max(directContactKpa, laplaceKpa));
    }
  }

  /**
   * Computes exact planar 2D Voronoi tributary areas A_i = ∑(A_tri,2D / 3) [m²] per vertex
   * from the 2D pattern coordinates (`planarRestPositions`, falling back to `restPositions` for
   * parametric meshes). Applies exact-area-conserving sliver floor regularization (`>= 0.22 * meanA`)
   * so degenerate CAD boundary corner slivers cannot create extreme mass-ratio XPBD overshoot while
   * guaranteeing ∑ A_i === A_total,2D identically.
   */
  private applyPhysicalAreaMasses(vCount: number): void {
    const areas = new Float32Array(vCount);
    const idx = this.baseIndices;
    const pos =
      this.planarRestPositions && this.planarRestPositions.length === vCount * 3
        ? this.planarRestPositions
        : this.restPositions;
    let totalArea = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      if (a >= vCount || b >= vCount || c >= vCount) continue;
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
      totalArea += triArea;
      const share = triArea / 3;
      areas[a] += share;
      areas[b] += share;
      areas[c] += share;
    }

    // Exact-area-conserving sliver floor: prevents 40:1 boundary-corner mass ratios without altering total area/mass
    if (vCount > 4 && totalArea > 1e-8) {
      const meanArea = totalArea / vCount;
      const minArea = meanArea * 0.22;
      let deficit = 0;
      let surplusPool = 0;
      for (let i = 0; i < vCount; i++) {
        const a = areas[i];
        if (a > 1e-10 && a < minArea) {
          deficit += minArea - a;
        } else if (a > minArea) {
          surplusPool += a - minArea;
        }
      }
      if (deficit > 1e-12 && surplusPool > deficit) {
        const keepScale = 1 - deficit / surplusPool;
        for (let i = 0; i < vCount; i++) {
          const a = areas[i];
          if (a > 1e-10 && a < minArea) {
            areas[i] = minArea;
          } else if (a > minArea) {
            areas[i] = minArea + (a - minArea) * keepScale;
          }
        }
      }
    }
    this.vertexPlanarAreaM2 = areas;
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

    const collisionDiagnostics: SimulationCollisionDiagnostics = {
      activeVtPairs: this.datTruncator.lastActivePairCount,
      activeEePairs: this.datTruncator.lastActiveEePairCount,
      truncatedPairs: this.datTruncator.lastTruncatedPairCount,
      datRefreshCount: this.iterationCount,
      invertedTriangleCount: this.lastFemInvertedTriCount
    };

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
      twirlRpm: Number(((Math.abs(this.activeTwirlOmega) * 60) / (Math.PI * 2)).toFixed(0)),
      totalMassKg: Number(this.totalMassKg.toFixed(4)),
      collisionDiagnostics,
      materialEvidenceTier: this.slotMaterialsSI[0]?.evidenceTier ?? 'TIER_3_PRIOR',
      executionProfile: this.solverParams.executionProfile ?? 'interactive'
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
      frayedThreadSegments:
        this.lastFrayedSegments.length >= 6 ? new Float32Array(this.lastFrayedSegments) : undefined,
      frayedThreadColors:
        this.lastFrayedColors.length >= 6 ? new Float32Array(this.lastFrayedColors) : undefined,
      ladderDamageMap:
        this.hasLadderDamage && this.vertexLadderDamage.length > 0
          ? new Float32Array(this.vertexLadderDamage)
          : undefined,
      outwardDirs: includeTopology && this.restOutDirs.length > 0 ? new Float32Array(this.restOutDirs) : undefined,
      panels: includeTopology ? [...this.panels] : undefined,
      featureAnchors: includeTopology && this.featureAnchors.length > 0 ? [...this.featureAnchors] : undefined,
      softTissueFeedback: { ...this.lastSoftTissueFeedback },
      metrics
    };
  }
}
