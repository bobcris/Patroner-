/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BodyMeasurements, DesignSpecification, PatternPiece } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { AvatarPoseId } from '../../../engine/simulation';
import type { Pattern2DDocument } from '../runtime/pattern-2d-cad-engine';

export type SimulationVisualizationMode =
  | 'pbr-fabric'
  | 'thick-surface'
  | 'monochrome'
  | 'translucent'
  | 'stress'
  | 'strain'
  | 'pressure'
  | 'ease'
  | 'wireframe';

export type SimulationCameraPreset =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'three-quarter'
  | 'top'
  | 'hem';

export type SimulationStudioTool =
  | 'select'
  | 'move-3d'
  | 'scale-3d'
  | 'rotate-3d'
  | 'create-form-3d'
  | 'boolean-3d'
  | 'sew-3d'
  | 'fold-line-3d'
  | 'stitch-line-3d'
  | 'grab'
  | 'push-cloth'
  | 'smooth-unfold'
  | 'pinch-fold'
  | 'pin'
  | 'tack'
  | 'cut'
  | 'paint'
  | 'chalk'
  | 'ruffle'
  | 'puff'
  | 'elastic'
  | 'fold'
  | 'steam'
  | 'wet'
  | 'cinch'
  | 'blower'
  | 'dart'
  | 'hem'
  | 'smock'
  | 'cutout'
  | 'seam-draw'
  | 'stamp'
  | 'trim'
  | 'fabric-part-3d'
  | 'zipper-3d'
  | 'button-3d'
  | 'cordon-3d'
  | 'edge-finish-3d'
  | 'measure';

export type PaintBrushMode = 'ink' | 'gold-foil' | 'splatter' | 'eraser';

export type CutoutShapeId = 'oval' | 'diamond' | 'keyhole' | 'slash';

export type SeamDrawStyle = 'topstitch' | 'gold-piping' | 'double-seam' | 'embroidery';

export type StampMotifId =
  | 'atelier-crest'
  | 'botanical-rose'
  | 'art-deco-fan'
  | 'starburst'
  | 'baroque-scroll'
  | 'custom-image';

export type NecklineCutId =
  | 'default'
  | 'strapless'
  | 'sweetheart'
  | 'v-neck'
  | 'boat'
  | 'square'
  | 'halter'
  | 'one-shoulder';

export type BackCutId = 'full' | 'scoop' | 'deep-v' | 'open-keyhole';

export type WaistlineStyleId = 'natural' | 'empire' | 'drop-basque' | 'corset-cinch';

export type SkirtCutId =
  | 'default'
  | 'pencil'
  | 'a-line'
  | 'sunburst'
  | 'mermaid'
  | 'pleated'
  | 'tiered'
  | 'crinoline';

export type HemlineCutId = 'level' | 'high-low' | 'asym-slash' | 'handkerchief' | 'scalloped';

export interface GarmentModularDesign {
  readonly enabled: boolean;
  readonly neckline: NecklineCutId;
  readonly backCut: BackCutId;
  readonly waistline: WaistlineStyleId;
  readonly skirtCut: SkirtCutId;
  readonly hemline: HemlineCutId;
  /** Thigh side-slit height (0..0.75 of skirt length) */
  readonly sideSlitRatio: number;
}

export const DEFAULT_GARMENT_MODULAR_DESIGN: GarmentModularDesign = {
  enabled: false,
  neckline: 'default',
  backCut: 'full',
  waistline: 'natural',
  skirtCut: 'default',
  hemline: 'level',
  sideSlitRatio: 0
};

export type GravityEnvironmentId = 'earth' | 'moon' | 'zero-g' | 'heavy' | 'underwater';

export type GarmentArchetypeId =
  | 'auto'
  | 'midi-skirt'
  | 'pencil-skirt'
  | 'knife-pleat'
  | 'atelier-dress'
  | 'cropped-top'
  | 'corset-peplum'
  | 'draped-tunic'
  | 'couture-cape'
  | 'wrap-gown'
  | 'ballgown'
  | 'tailored-pants'
  | 'joggers'
  | 'crew-tshirt'
  | 'sweatshirt'
  | 'tailored-suit'
  | 'bralette-briefs'
  | 'sports-bra-shorts'
  | 'boxer-briefs'
  | 'bodysuit-base'
  | 'lace-lingerie'
  | 'thigh-stockings'
  | 'algerian-caftan'
  | 'algerian-karakou'
  | 'seroual-chelka'
  | 'fitted-tank'
  | 'fitted-turtleneck'
  | 'tight-tunic'
  | 'selvedge-jeans';

export interface EquippedGarmentLayer {
  readonly instanceId: string;
  readonly archetypeId: Exclude<GarmentArchetypeId, 'auto'>;
  readonly label: string;
  readonly layerIndex: number;
  /** Independent fabric preset ID for this specific garment layer */
  readonly fabricId?: string;
  readonly colorHex?: string;
  /** Independent weave/print surface finish for this garment layer */
  readonly printFinish?: TextilePrintFinishId;
  /** Independent topstitch thread color */
  readonly topstitchHex?: string;
  /** Independent per-garment fabric physics overrides (weight, stretch, bend, friction, thickness, etc.) */
  readonly physicsOverride?: Partial<FabricPhysicsOverride>;
  /** Independent per-garment tailoring & pneumatic details (fit ease, hem, flare, pleats, air pressure) */
  readonly construction?: Partial<
    Pick<
      GarmentConstructionOverride,
      'fitEaseCm' | 'hemDeltaCm' | 'flareScale' | 'pleatDepth' | 'internalPressureKpa'
    >
  >;
  /** Toggle visibility of this specific garment layer without unwearing it */
  readonly visible?: boolean;
  /** Freeze/lock this garment layer independently while other layers keep simulating */
  readonly frozen?: boolean;
  /** Optional opacity multiplier (0.15..1.0) for custom sheer/translucent styling per garment */
  readonly opacityScale?: number;
}

export interface GarmentLayerPhysicsSpec {
  readonly instanceId: string;
  readonly layerIndex: number;
  readonly fabric: EnhancedFabricProperty;
  readonly physicsOverride?: FabricPhysicsOverride;
  readonly frozen?: boolean;
  readonly visible?: boolean;
  readonly internalPressureKpa?: number;
}

export interface GarmentLayerRenderStyle {
  readonly instanceId: string;
  readonly layerIndex: number;
  readonly fabric: EnhancedFabricProperty;
  readonly colorwayHex: string | null;
  readonly printFinish: TextilePrintFinishId;
  readonly topstitchHex: string;
  readonly thicknessMm: number;
  readonly visible: boolean;
  readonly frozen: boolean;
  readonly opacityScale: number;
}

export type TextilePrintFinishId =
  | 'solid'
  | 'houndstooth'
  | 'pinstripe'
  | 'tartan'
  | 'velvet'
  | 'metallic-lame'
  | 'silk-organza'
  | 'quilted-puffer'
  | 'algerian-fetla'
  | 'royal-brocade';

export type TrimHardwareKind =
  | 'brass-button'
  | 'pearl-stud'
  | 'zipper-pull'
  | 'tailor-clasp';

export type SimulationLightingPreset =
  | 'atelier-daylight'
  | 'runway-spot'
  | 'dramatic-rim'
  | 'dark-cyclorama'
  | 'fortnite-lobby'
  | 'golden-hour'
  | 'cyber-neon'
  | 'concrete-loft';

export type StageFloorFinishId = 'matte' | 'satin' | 'mirror';
export type CameraLensMm = 24 | 35 | 50 | 85;

export interface StageEnvironmentConfig {
  /** Global renderer exposure multiplier (0.5..2.0, default 1.0) */
  readonly exposureScale: number;
  /** Key light intensity multiplier (0..2.5, default 1.0) */
  readonly keyIntensityScale: number;
  /** Key light horizontal orbit angle around avatar in degrees (0..360, default 38) */
  readonly keyAzimuthDeg: number;
  /** Key light color temperature in Kelvin (2800 Warm .. 5600 Daylight .. 8500 Cool) */
  readonly keyTempKelvin: number;
  /** Hemisphere + fill light intensity multiplier (0..2.0, default 1.0) */
  readonly ambientFillScale: number;
  /** Atmospheric horizon haze / fog density (0..1.0, default 0.18) */
  readonly fogDensity: number;
  /** Pedestal & studio floor finish (matte / satin / mirror) */
  readonly floorFinish: StageFloorFinishId;
  /** Turntable auto-rotate speed (-4..+4, default 1.2) */
  readonly turntableSpeed: number;
  /** Virtual camera focal length in mm (24 Wide / 35 Editorial / 50 Portrait / 85 Telephoto) */
  readonly cameraLensMm: CameraLensMm;
}

export const DEFAULT_STAGE_ENVIRONMENT: StageEnvironmentConfig = {
  exposureScale: 1.0,
  keyIntensityScale: 1.0,
  keyAzimuthDeg: 38,
  keyTempKelvin: 5400,
  ambientFillScale: 1.0,
  fogDensity: 0,
  floorFinish: 'satin',
  turntableSpeed: 1.2,
  cameraLensMm: 50
};

export type AvatarDisplayStyle =
  | 'linen-form'
  | 'studio-mannequin'
  | 'xray-glass'
  | 'wireframe';

export type RiggedAvatarPresetId =
  | 'rpm-female'
  | 'rpm-male'
  | 'curvy-female'
  | 'petite-female'
  | 'tall-male'
  | 'ybot'
  | 'xbot'
  | 'dress-form'
  | 'custom-glb';

export type AvatarStudioFinishId =
  | 'natural-fair'
  | 'natural-olive'
  | 'warm-skin'
  | 'deep-espresso'
  | 'alabaster'
  | 'clay'
  | 'obsidian';

export type AvatarMotionClipId =
  | 'idle'
  | 'walk'
  | 'strut'
  | 'runway-turn'
  | 'runway-stop-pose'
  | 'atelier-turn'
  | 'editorial-pose'
  | 'hip-shift'
  | 'showcase-stance'
  | 'hand-on-hip'
  | 'over-shoulder'
  | 'coat-drape-stance'
  | 'hem-sway-check'
  | 'arm-stretch'
  | 'seated'
  | 't-pose';

export interface AvatarRigJointOverrides {
  /** Head left/right look yaw (-45..+45 deg) */
  readonly headYawDeg: number;
  /** Spine arch / posture pitch (-22..+22 deg) */
  readonly spineArchDeg: number;
  /** Arms outward spread angle (-18..+48 deg) */
  readonly armSpreadDeg: number;
  /** Runway hip sway roll (-20..+20 deg) */
  readonly hipSwayDeg: number;
  /** Shoulder shrug / lift (-12..+18 deg) */
  readonly shoulderLiftDeg?: number;
  /** Leg stance width spread (-8..+24 deg) */
  readonly legStanceDeg?: number;
  /** Forward / backward torso lean (-15..+15 deg) */
  readonly torsoLeanDeg?: number;
}

export const DEFAULT_AVATAR_RIG_JOINTS: AvatarRigJointOverrides = {
  headYawDeg: 0,
  spineArchDeg: 0,
  armSpreadDeg: 0,
  hipSwayDeg: 0,
  shoulderLiftDeg: 0,
  legStanceDeg: 0,
  torsoLeanDeg: 0
};

export interface SkeletonColliderCapsule {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  readonly radius: number;
  /** Optional tapered end radius at point B (meters) for anatomically accurate thigh/calf/torso volumes */
  readonly radiusB?: number;
  readonly kind?: 'torso' | 'leg' | 'arm';
  /** Anatomical body side for per-region collision masking (prevents left/right limb cross-grabbing) */
  readonly side?: 'center' | 'left' | 'right';
}

export interface AvatarBoneAnchorTransform {
  /** World-space bone position at rest scan pose */
  readonly restPos: readonly [number, number, number];
  /** World-space bone quaternion [x,y,z,w] at rest scan pose */
  readonly restQuat: readonly [number, number, number, number];
  /** Live animated world-space bone position */
  readonly livePos: readonly [number, number, number];
  /** Live animated world-space bone quaternion [x,y,z,w] */
  readonly liveQuat: readonly [number, number, number, number];
}

/**
 * High-resolution 360-degree anatomical body contour scanned directly from the active avatar's
 * 3D mesh via open-source `three-mesh-bvh` (`MeshBVH.raycastFirst`).
 * Used by the cloth solver to draft and tailor every garment directly onto the avatar's exact body.
 */
export interface AvatarLimbSegmentRest {
  readonly a: readonly [number, number, number];
  readonly b: readonly [number, number, number];
  readonly radiusA: number;
  readonly radiusB: number;
}

export interface AvatarLimbSegments {
  readonly leftThigh: AvatarLimbSegmentRest;
  readonly leftShin: AvatarLimbSegmentRest;
  readonly rightThigh: AvatarLimbSegmentRest;
  readonly rightShin: AvatarLimbSegmentRest;
  readonly leftArm: AvatarLimbSegmentRest;
  readonly leftForeArm: AvatarLimbSegmentRest;
  readonly rightArm: AvatarLimbSegmentRest;
  readonly rightForeArm: AvatarLimbSegmentRest;
}

export interface AvatarBodyProfile {
  readonly avatarKey: string;
  readonly sliceCount: number;
  readonly angleCount: number;
  readonly yMin: number;
  readonly yMax: number;
  /** Row-major [slice * angleCount + angle] radial distance (meters) from slice center */
  readonly radii: Float32Array;
  /** Per-slice anatomical torso centerline X (meters) */
  readonly centerX: Float32Array;
  /** Per-slice anatomical torso centerline Z (meters) */
  readonly centerZ: Float32Array;
  readonly collarY: number;
  readonly bustY: number;
  readonly waistY: number;
  readonly hipY: number;
  readonly crotchY: number;
  readonly kneeY: number;
  readonly ankleY: number;
  readonly shoulderHalfWidthM: number;
  readonly waistRadiusM: number;
  readonly hipRadiusM: number;
  readonly bustRadiusM: number;
  /** Exact rest-pose world limb bone axes & radii for articulated pants, sleeves, and suits */
  readonly limbSegments?: AvatarLimbSegments;
}

export interface SkeletonColliderFrame {
  /** Live delta of avatar pelvis/hips relative to rest pose (meters) */
  readonly hipsDelta: readonly [number, number, number];
  /** Live yaw rotation of torso/hips around vertical Y axis (radians) */
  readonly hipsYawRad: number;
  /** World-space bone capsules (torso, thighs, shins, upper arms, forearms) for real-time cloth collision */
  readonly capsules: readonly SkeletonColliderCapsule[];
  /** Vertical alignment offset from nominal garment waist (1.04m) to avatar's live anatomical waist */
  readonly waistOffsetY?: number;
  /** Gentle radial fit scale so garment waistband hugs slender or broad avatars without clipping */
  readonly bodyFitScale?: number;
  /** Live world-space pelvis center for smooth core body envelope collision */
  readonly pelvisCenter?: readonly [number, number, number];
  /** Live world-space upper chest / shoulder anchor center for dresses, corsets, shirts, and jackets */
  readonly chestCenter?: readonly [number, number, number];
  /** Vertical offset from nominal dress/cape neckline (1.38m) to avatar's real collarbone height */
  readonly chestOffsetY?: number;
  /** Radial fit scale for upper torso / shoulder garments */
  readonly chestFitScale?: number;
  /** Live yaw rotation of upper chest / shoulders around vertical Y axis (radians) */
  readonly chestYawRad?: number;
  /** Exact 3D rigid bone anchor transform for waist-anchored garments (Hips/Spine) */
  readonly waistAnchor?: AvatarBoneAnchorTransform;
  /** Exact 3D rigid bone anchor transform for bust/bodice garments (Spine2) */
  readonly bustAnchor?: AvatarBoneAnchorTransform;
  /** Exact 3D rigid bone anchor transform for collar/cape garments (Neck/Spine2) */
  readonly collarAnchor?: AvatarBoneAnchorTransform;
  /** Exact 3D rigid limb bone anchors for articulated trousers, sleeves, sweatshirts, and suits */
  readonly leftThighAnchor?: AvatarBoneAnchorTransform;
  readonly leftShinAnchor?: AvatarBoneAnchorTransform;
  readonly rightThighAnchor?: AvatarBoneAnchorTransform;
  readonly rightShinAnchor?: AvatarBoneAnchorTransform;
  readonly leftArmAnchor?: AvatarBoneAnchorTransform;
  readonly leftForeArmAnchor?: AvatarBoneAnchorTransform;
  readonly rightArmAnchor?: AvatarBoneAnchorTransform;
  readonly rightForeArmAnchor?: AvatarBoneAnchorTransform;
  /**
   * Live per-vertex exact `three-mesh-bvh` triangle surface contact field (stride 8 floats/vertex):
   * [hitX, hitY, hitZ, normalX, normalY, normalZ, skinVelX, skinVelZ].
   * When normal length is 0, no avatar triangle is within proximity search radius.
   */
  readonly surfaceContacts?: Float32Array;
  /** Frame-to-frame pelvis translation delta (meters) for inertial skinning follow-through */
  readonly pelvisFrameDelta?: readonly [number, number, number];
  /** Frame-to-frame pelvis yaw rotation delta (radians) for inertial turn follow-through */
  readonly pelvisYawDelta?: number;
  /**
   * Closed-loop BVH + triangle-midpoint corrected cloth vertex positions synced back from the
   * main thread so the XPBD worker never drifts inside fast-moving limbs.
   */
  readonly syncedPositions?: Float32Array;
  /**
   * When true, the worker reuses its previously transferred `surfaceContacts` buffer
   * (used on stride-skipped frames so main-thread BVH queries run at 1/2 or 1/3 frequency).
   */
  readonly reuseSurfaceContacts?: boolean;
  /**
   * Intrinsic barycentric skin-bound conformal targets for hyperelastic second-skin garments
   * (stockings, tight stretch lingerie, power lycra), stride 6 floats/vertex:
   * [targetX, targetY, targetZ, smoothSkinNx, smoothSkinNy, smoothSkinNz].
   * Vertices with zero normal length remain standard free cloth.
   */
  readonly conformalTargets?: Float32Array;
}

export interface RiggedAvatarRuntimeStatus {
  readonly presetId: RiggedAvatarPresetId;
  readonly loading: boolean;
  readonly loadedModelName: string;
  readonly boneCount: number;
  readonly availableClips: readonly AvatarMotionClipId[];
  readonly activeClip: AvatarMotionClipId;
  readonly motionPlaying: boolean;
  readonly motionSpeed: number;
  readonly normalizedTime: number;
  readonly error: string | null;
}

export type ParticleDistanceMm = number;

export const PARTICLE_DISTANCE_MIN_MM = 2;
export const PARTICLE_DISTANCE_MAX_MM = 20;
export const PARTICLE_DISTANCE_PRESETS: readonly ParticleDistanceMm[] = [20, 12, 8, 5, 3, 2];

export function clampParticleDistanceMm(value: number | undefined, fallback = 12): ParticleDistanceMm {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.max(PARTICLE_DISTANCE_MIN_MM, Math.min(PARTICLE_DISTANCE_MAX_MM, value));
  return Math.round(clamped * 2) / 2;
}

export type ExtendedAvatarPoseId =
  | AvatarPoseId
  | 'RUNWAY_STRIDE'
  | 'TAILORED_STAND'
  | 'CATWALK_WALK';

export type RendererBackendType = 'webgpu' | 'webgl2' | 'fallback-unavailable';

export interface RendererCapabilityReport {
  readonly backend: RendererBackendType;
  readonly webGpuAttempted: boolean;
  readonly webGpuAvailable: boolean;
  readonly isSoftwareGl: boolean;
  readonly rendererString: string;
  readonly fallbackReason?: string;
}

export interface ClothPin {
  readonly id: string;
  readonly vertexIndex: number;
  readonly pieceId: string;
  readonly position: readonly [number, number, number];
  readonly label: string;
}

export interface ClothTack {
  readonly id: string;
  readonly vertexA: number;
  readonly vertexB: number;
  readonly restLength: number;
  readonly label: string;
}

export interface ClothTrimAttachment {
  readonly id: string;
  readonly kind: TrimHardwareKind;
  readonly vertexIndex: number;
  readonly pieceId: string;
  readonly scale: number;
  readonly label: string;
}

export interface SurfaceTapeMeasure {
  readonly id: string;
  readonly vertexA: number;
  readonly vertexB: number;
  readonly lengthCm: number;
  readonly label: string;
}

export interface Chalk3DStroke {
  readonly id: string;
  readonly colorHex: string;
  readonly vertexIndices: readonly number[];
}

export interface CinchBeltConstraint {
  readonly id: string;
  readonly yLevel: number;
  readonly radiusScale: number;
  readonly colorHex: string;
}

export interface PaintUvStroke {
  readonly uv: readonly [number, number];
  readonly prevUv?: readonly [number, number];
  readonly radiusPx: number;
  readonly colorHex: string;
  readonly mode: PaintBrushMode;
  readonly opacity: number;
}

export interface SimulationGrabHandle {
  readonly vertexIndex: number;
  readonly targetPos: readonly [number, number, number];
  readonly radiusM: number;
  /** User-controlled pull intensity multiplier (0.15..1.5, default 1.0), still bounded by real fabric tensile limits */
  readonly intensity?: number;
}

export interface SteamBrushStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Negative shrinks cloth locally (-0.04..0), positive steams/relaxes wrinkles (0..+0.04) */
  readonly shrinkageDelta: number;
  /** 0..1 wrinkle smoothing strength */
  readonly smoothStrength: number;
  readonly mirrorX?: boolean;
}

export interface ElasticGatherStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Target contraction ratio (0.45..0.95) for elastic shirring/gathering */
  readonly ratio: number;
  readonly mirrorX?: boolean;
}

export interface FoldCreaseStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Target fold sharpness (-1..+1: positive knife crease, negative flatten) */
  readonly strength: number;
  readonly mirrorX?: boolean;
}

export interface ClothCutStroke {
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly radiusM: number;
  readonly mirrorX?: boolean;
  /** Fracture style: clean scissor slash, organic ragged fabric tear with frayed yarns, or knitwear snag/run */
  readonly mode?: 'slash' | 'tear' | 'snag';
}

export interface RuffleGrowStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Expansion multiplier (1.1..1.85) growing weft area to create couture ruffles */
  readonly growthRatio: number;
  readonly mirrorX?: boolean;
}

export interface PuffInflateStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Local pneumatic pressure delta (-1.0..+2.0 kPa) */
  readonly pressureDelta: number;
  readonly mirrorX?: boolean;
}

export interface WetBrushStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Local wetness delta (-0.6..+0.6) */
  readonly wetnessDelta: number;
  readonly mirrorX?: boolean;
}

export interface BlowerForcePulse {
  readonly center: readonly [number, number, number];
  readonly direction: readonly [number, number, number];
  readonly radiusM: number;
  readonly strength: number;
  readonly vortex: boolean;
}

export interface PhysicsEnvironmentConfig {
  readonly gravityPreset: GravityEnvironmentId;
  /** Continuous or decaying turntable spin rate in rad/s for centrifugal twirl */
  readonly angularVelocityRadSec: number;
  /** Global ambient rain wetness (0..1) */
  readonly rainWetness: number;
  /** Avatar skin surface friction multiplier (0.25..2.2, default 1.0) */
  readonly avatarSkinFrictionScale?: number;
  /** Avatar soft-tissue / skin collision cushion offset in mm (0..14, default 0) */
  readonly avatarSoftTissueMm?: number;
  /** Avatar body contact damping multiplier (0.5..2.0, default 1.0) */
  readonly avatarBodyDampingScale?: number;
  /** Live soft-tissue jello bounce intensity for bust, hips, lower hips, legs & arms (0..3.0, default 1.15) */
  readonly avatarSoftTissueBounce?: number;
  /** Bare unconstrained Max-Relax soft-tissue volume scale (0..2.0, default 1.0) */
  readonly avatarMaxRelaxScale?: number;
  /** Tight garment circumferential compression & overhang bulge intensity (0..2.0, default 1.15) */
  readonly avatarGarmentSqueezeScale?: number;
  /** Enable real-time tensile fracture tearing when cloth is pulled past rupture strain (Andrey Martynov pull-to-rip) */
  readonly autoTearEnabled?: boolean;
  /** Engineering strain threshold at which tensile auto-tear fractures springs (0.28..1.2, default 0.48) */
  readonly tearStrainThreshold?: number;
}

export type ClothSolverQualityPreset = 'turbo' | 'fast' | 'balanced' | 'couture' | 'engineering';

export type SimulationExecutionProfile = 'interactive' | 'engineering';

export type SurfaceCollisionQuality = 'exact' | 'balanced-fast' | 'capsules-only';

export type ViewportRenderQuality = 'pbr' | 'fast-matte';

export type ShadowQualityId = 'off' | 'low' | 'medium' | 'high';

export interface SimulationSettingsConfig {
  /** Maximum device pixel ratio cap for the 3D WebGL canvas (0.5..2.0) */
  readonly pixelRatioCap: number;
  /** Real-time directional shadow map quality */
  readonly shadowQuality: ShadowQualityId;
  /** Viewport shader tier: full couture PBR or lightweight matte for maximum FPS */
  readonly renderQuality: ViewportRenderQuality;
  /** Avatar surface collision fidelity */
  readonly surfaceCollisionMode: SurfaceCollisionQuality;
  /** Query exact BVH surface contacts every Nth frame (1 = every frame, 2 = half rate, 3 = third rate) */
  readonly bvhContactStride: 1 | 2 | 3;
  /** Run post-step surface anti-poke projection guard before GPU upload */
  readonly postStepSurfaceProjection: boolean;
  /** Lock avatar skeleton advancement to each cloth simulation step (eliminates avatar-cloth lag) */
  readonly lockstepAvatarSync: boolean;
  /** Automatically trim effective solver substeps & BVH frequency when rolling FPS drops below 30 */
  readonly adaptiveFpsBoost: boolean;
  /** Show the live viewport FPS & solver telemetry badge */
  readonly showFpsHud: boolean;
  /** Recompute diagnostic fit-field maps every N frames when not viewing a heatmap (1..16) */
  readonly fitMapUpdateInterval: number;
}

export interface ClothSolverParams {
  /** XPBD substeps per frame (1..16) */
  readonly substeps: number;
  /** XPBD constraint projection iterations per substep (1..12) */
  readonly constraintIterations: number;
  /** Simulation time-scale multiplier (0.25..1.5) */
  readonly timeScale: number;
  /** Vertical gravity acceleration in m/s² (-20..+5, Earth = -9.81) */
  readonly gravityY: number;
  /** Aerodynamic air drag multiplier (0.0..3.0) */
  readonly airDrag: number;
  /** Global structural stretch stiffness multiplier (0.5..2.0) */
  readonly stretchStiffness: number;
  /** Self-collision clearance distance in mm (4.0..24.0) */
  readonly selfCollisionOffsetMm: number;
  /** NeDO Adaptive Velocity-Change Warm-Start Initialization (zero skin-resting bounce/sag) */
  readonly adaptiveInit?: boolean;
  /** Orthotropic Continuum Triangle FEM Membrane (directional warp/weft/shear & area preservation) */
  readonly femMembrane?: boolean;
  /** NeDO Divide and Truncate (DAT) Separating-Plane Penetration-Free Self-Collision */
  readonly datCollision?: boolean;
  /** Enable live Edge-Edge (EE) separating-plane self-collision alongside Vertex-Triangle DAT */
  readonly edgeEdgeCollision?: boolean;
  /** Execution profile ('interactive' real-time vs 'engineering' high-accuracy SI convergence) */
  readonly executionProfile?: SimulationExecutionProfile;
}

export type WindModeId = 'steady' | 'gusting' | 'vortex' | 'updraft' | 'crosswind';

export interface WindVectorConfig {
  readonly enabled: boolean;
  /** Wind speed in m/s (0..35 m/s) */
  readonly speedMps: number;
  /** Horizontal wind direction in degrees (0..360) */
  readonly azimuthDeg: number;
  /** Vertical wind pitch in degrees (-45 downdraft .. +45 updraft, default 0) */
  readonly elevationDeg?: number;
  /** Spatial curl turbulence (0..1) */
  readonly turbulence: number;
  /** Rhythmic gust oscillation frequency in Hz (0.1..4.0, default 0.85) */
  readonly gustFrequencyHz?: number;
  /** Gust surge amplitude (0..1.0, default 0.45) */
  readonly gustStrength?: number;
  /** Aerodynamic flow field mode (default 'gusting') */
  readonly mode?: WindModeId;
  /** Toggle 3D viewport wind streamlines/gizmo (default true when wind enabled) */
  readonly showGizmo?: boolean;
}

export interface DartPinchStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Contraction depth (0.15..0.55) pinching a tailored diamond couture dart */
  readonly depth: number;
  readonly mirrorX?: boolean;
}

export interface HemSculptStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Vertical hem lift (+) or drop (-) in meters (-0.14..+0.14) */
  readonly deltaY: number;
  readonly mirrorX?: boolean;
}

export interface SmockSculptStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Smocking / honeycomb origami pleat intensity (0.2..1.0) */
  readonly intensity: number;
  readonly pattern: 'honeycomb' | 'accordion' | 'box-pleat';
  readonly mirrorX?: boolean;
}

export interface CutoutPunchStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  readonly shape: CutoutShapeId;
  readonly mirrorX?: boolean;
}

export interface SeamUvStroke {
  readonly uv: readonly [number, number];
  readonly prevUv?: readonly [number, number];
  readonly style: SeamDrawStyle;
  readonly colorHex: string;
  readonly widthPx: number;
}

export interface MotifUvStamp {
  readonly uv: readonly [number, number];
  readonly motif: StampMotifId;
  readonly colorHex: string;
  readonly sizePx: number;
  readonly rotationDeg: number;
}

export interface SavedDesignLook {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly fabricId: string;
  readonly physicsOverride: FabricPhysicsOverride;
  readonly construction: GarmentConstructionOverride;
  readonly thumbnailDataUrl?: string | null;
}

export interface GarmentConstructionOverride {
  readonly archetype: GarmentArchetypeId;
  /** Hem length offset in cm (-18..+24) */
  readonly hemDeltaCm: number;
  /** Silhouette flare multiplier (0.5..2.0) */
  readonly flareScale: number;
  /** Pleat amplitude multiplier (0..2.0) */
  readonly pleatDepth: number;
  /** Internal pneumatic pressure (kPa) for CLO3D puffer / down inflation (0..2.5) */
  readonly internalPressureKpa: number;
  /** Enable spatial-hash cloth self-collision repulsion */
  readonly selfCollision: boolean;
  /** Live tailoring ease adjustment in cm (-2.5 tight bodycon .. +8.0 relaxed drape) */
  readonly fitEaseCm?: number;
  /** Modular Couture Garment Builder overrides (neckline, back cut, waist, skirt, hem, slit) */
  readonly modularDesign?: GarmentModularDesign;
}

export interface FabricPhysicsOverride {
  readonly weightScale: number;
  readonly warpStretch: number;
  readonly weftStretch: number;
  readonly shearStiffness: number;
  readonly bendingStiffness: number;
  /** Independent Warp flexural bending multiplier (0.25..2.5, default 1.0) */
  readonly bendWarpScale?: number;
  /** Independent Weft flexural bending multiplier (0.25..2.5, default 1.0) */
  readonly bendWeftScale?: number;
  /** Elastic springback / recovery multiplier (0.35..1.5, default 1.0) */
  readonly elasticRecoveryScale?: number;
  /** Global fabric thermal/wash shrinkage % (-8..+12, default 0) */
  readonly shrinkagePct?: number;
  /** Global virtual sewing seam pull strength multiplier (0.15..2.0, default 1.0) */
  readonly globalSeamStrength?: number;
  /** CLO3D Buckling Ratio (0.05..0.95): threshold where compressed cloth transitions into sharp folds */
  readonly bucklingRatio?: number;
  /** CLO3D Buckling Stiffness (0.05..0.95): fraction of bending stiffness retained after buckling */
  readonly bucklingStiffness?: number;
  /** CLO3D Add'l Thickness - Collision (mm, 2.5..18.0): exact skin & self-collision clearance buffer */
  readonly collisionThicknessMm?: number;
  readonly damping: number;
  readonly friction: number;
  readonly seamTension: number;
  readonly thicknessMm: number;
  readonly colorwayHex: string | null;
  readonly printFinish: TextilePrintFinishId;
  readonly topstitchHex: string;
}

export interface AvatarMorphOverride {
  readonly bustDeltaCm: number;
  readonly waistDeltaCm: number;
  readonly hipDeltaCm: number;
  /** Stature / height offset in cm (-16..+18) */
  readonly heightDeltaCm?: number;
  /** Overall body weight / volume morph (-1..+1) */
  readonly weightDelta?: number;
  /** Athletic muscle definition morph (-1..+1) */
  readonly muscleDelta?: number;
  /** Neck circumference delta in cm (-5..+8) */
  readonly neckDeltaCm?: number;
  /** Shoulder breadth delta in cm (-6..+10) */
  readonly shoulderDeltaCm?: number;
  /** Bust cup fullness morph (-1..+1) */
  readonly cupDelta?: number;
  /** Underbust / ribcage delta in cm (-8..+12) */
  readonly underbustDeltaCm?: number;
  /** High hip / abdomen delta in cm (-10..+14) */
  readonly highHipDeltaCm?: number;
  /** Torso length delta in cm (-6..+8) */
  readonly torsoLengthDeltaCm?: number;
  /** Arm length delta in cm (-6..+8) */
  readonly armLengthDeltaCm?: number;
  /** Upper arm / bicep circumference delta in cm (-6..+10) */
  readonly bicepDeltaCm?: number;
  /** Wrist circumference delta in cm (-3..+4) */
  readonly wristDeltaCm?: number;
  /** Inseam / leg length delta in cm (-10..+12) */
  readonly inseamDeltaCm?: number;
  /** Thigh circumference delta in cm (-10..+14) */
  readonly thighDeltaCm?: number;
  /** Calf circumference delta in cm (-6..+10) */
  readonly calfDeltaCm?: number;
  /** Ankle circumference delta in cm (-3..+5) */
  readonly ankleDeltaCm?: number;
}

export const DEFAULT_PHYSICS_ENVIRONMENT: PhysicsEnvironmentConfig = {
  gravityPreset: 'earth',
  angularVelocityRadSec: 0,
  rainWetness: 0,
  avatarSkinFrictionScale: 1.0,
  avatarSoftTissueMm: 0,
  avatarBodyDampingScale: 1.0,
  avatarSoftTissueBounce: 1.15,
  avatarMaxRelaxScale: 1.0,
  avatarGarmentSqueezeScale: 1.15
};

export const DEFAULT_WIND_CONFIG: WindVectorConfig = {
  enabled: false,
  speedMps: 0,
  azimuthDeg: 0,
  elevationDeg: 0,
  turbulence: 0,
  gustFrequencyHz: 0.85,
  gustStrength: 0,
  mode: 'steady',
  showGizmo: false
};

export const DEFAULT_GARMENT_CONSTRUCTION: GarmentConstructionOverride = {
  archetype: 'auto',
  hemDeltaCm: 0,
  flareScale: 1.0,
  pleatDepth: 1.0,
  internalPressureKpa: 0,
  selfCollision: true
};

export const DEFAULT_FABRIC_PHYSICS_OVERRIDE: FabricPhysicsOverride = {
  weightScale: 1.0,
  warpStretch: 1.0,
  weftStretch: 1.0,
  shearStiffness: 1.0,
  bendingStiffness: 1.0,
  bendWarpScale: 1.0,
  bendWeftScale: 1.0,
  elasticRecoveryScale: 1.0,
  shrinkagePct: 0,
  globalSeamStrength: 1.0,
  bucklingRatio: 0.48,
  bucklingStiffness: 0.48,
  collisionThicknessMm: 0.4,
  damping: 1.0,
  friction: 0.65,
  seamTension: 1.0,
  thicknessMm: 0.6,
  colorwayHex: null,
  printFinish: 'solid',
  topstitchHex: '#C8A054'
};

export const DEFAULT_AVATAR_MORPH_OVERRIDE: AvatarMorphOverride = {
  bustDeltaCm: 0,
  waistDeltaCm: 0,
  hipDeltaCm: 0,
  heightDeltaCm: 0,
  weightDelta: 0,
  muscleDelta: 0,
  neckDeltaCm: 0,
  shoulderDeltaCm: 0,
  cupDelta: 0,
  underbustDeltaCm: 0,
  highHipDeltaCm: 0,
  torsoLengthDeltaCm: 0,
  armLengthDeltaCm: 0,
  bicepDeltaCm: 0,
  wristDeltaCm: 0,
  inseamDeltaCm: 0,
  thighDeltaCm: 0,
  calfDeltaCm: 0,
  ankleDeltaCm: 0
};

export interface ProposalMeshProvenance {
  readonly meshSource: 'baseline' | 'proposal-preview';
  readonly originSpecRevision: string;
  readonly originMeasurementRevision: string;
  readonly proposalSummaryKey?: string;
  readonly editedPieceCount: number;
  readonly isStale: boolean;
  readonly staleReasons: readonly string[];
  readonly isCertified: false;
  readonly isProductionReady: false;
  readonly ac09Status: 'PENDING';
}

export interface GarmentPanelDescriptor {
  readonly pieceId: string;
  readonly pieceCode: string;
  readonly name: string;
  readonly vertexStart: number;
  readonly vertexCount: number;
  readonly triangleStart: number;
  readonly triangleCount: number;
  readonly colorHex: string;
  readonly garmentInstanceId?: string;
  /** Optional per-piece material/physics key (`piece:${pieceId}`) when a pattern piece overrides fabric/color/print */
  readonly materialKey?: string;
  readonly layerIndex?: number;
}

export interface SimulationConfig {
  readonly revisionId: number;
  readonly garmentCategory: DesignSpecification['garmentCategory'];
  readonly silhouette: string;
  readonly measurements: BodyMeasurements;
  readonly poseId: ExtendedAvatarPoseId;
  readonly fabric: EnhancedFabricProperty;
  readonly pieces: readonly PatternPiece[];
  readonly gravityY: number;
  readonly substeps: number;
  readonly meshSource: 'baseline' | 'proposal-preview';
  readonly proposalScaleDelta?: number;
  readonly particleDistanceMm?: ParticleDistanceMm;
  readonly physicsOverride?: FabricPhysicsOverride;
  readonly construction?: GarmentConstructionOverride;
  readonly physicsEnv?: PhysicsEnvironmentConfig;
  readonly solverParams?: ClothSolverParams;
  readonly wind?: WindVectorConfig;
  readonly strengthenActive?: boolean;
  readonly frozenActive?: boolean;
  readonly arrangedExploded?: boolean;
  /** Optional CLO3D-grade 2D Pattern & Sewing document compiled directly via Constrained Delaunay 2D->3D */
  readonly pattern2DDocument?: Pattern2DDocument | null;
  /** Optional per-garment-layer fabric physics & freeze specifications for multi-garment simulation */
  readonly garmentLayerPhysics?: readonly GarmentLayerPhysicsSpec[];
}

export interface SimulationCollisionDiagnostics {
  readonly activeVtPairs: number;
  readonly activeEePairs: number;
  readonly truncatedPairs: number;
  readonly datRefreshCount: number;
  readonly invertedTriangleCount: number;
}

export interface SoftTissueContactFeedback {
  /** Aggregate inward garment compression force [N] per anatomical soft-tissue zone */
  readonly bustCompressionN: number;
  readonly waistCompressionN: number;
  readonly hipCompressionN: number;
  readonly lowerHipCompressionN: number;
  readonly thighCompressionN: number;
  readonly armCompressionN: number;
  readonly totalContactN?: number;
  readonly meanIndentationMm?: number;
}

export interface SimulationMetrics {
  readonly maxStressKpa: number;
  readonly maxStrainPct: number;
  readonly avgPressureKpa: number;
  readonly minEaseCm: number;
  readonly avgEaseCm: number;
  readonly stepTimeMs: number;
  readonly iterationCount: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly activePinCount: number;
  readonly activeTackCount: number;
  readonly particleDistanceMm: ParticleDistanceMm;
  /** 0 = exploded on arrangement rings, 100 = fully sewn shut */
  readonly sewingClosurePct: number;
  /** Current runway animation cycle phase (0..2pi) */
  readonly walkPhaseRad: number;
  /** Number of triangles removed by live 3D Scissor cutting */
  readonly cutTriangleCount: number;
  /** Current centrifugal twirl spin speed in RPM */
  readonly twirlRpm: number;
  /** Total garment physical mass in kilograms (planar 2D Voronoi areal integration + absorbed water) */
  readonly totalMassKg?: number;
  /** Live collision pipeline diagnostics (VT pairs, EE pairs, overflow/truncation telemetry) */
  readonly collisionDiagnostics?: SimulationCollisionDiagnostics;
  /** Active constitutive evidence tier ('TIER_1_LAB' | 'TIER_2_BENCHTOP' | 'TIER_3_PRIOR') */
  readonly materialEvidenceTier?: 'TIER_1_LAB' | 'TIER_2_BENCHTOP' | 'TIER_3_PRIOR';
  /** Active execution profile ('interactive' | 'engineering') */
  readonly executionProfile?: 'interactive' | 'engineering';
}

export interface SimulationFrameOutput {
  readonly revisionId: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices?: Uint32Array;
  readonly uvs?: Float32Array;
  /** Pairs of vertex indices representing 3D panel sewing & topstitch seams */
  readonly seamEdges?: Uint32Array;
  /** Pairs of vertex indices representing live 3D sewing threads bridging separated panels */
  readonly sewingThreadEdges?: Uint32Array;
  /** Pairs of vertex indices welded by active stitched seams so post-step surface projection never splits them */
  readonly lockedSeamPairs?: Uint32Array;
  readonly stressMap: Float32Array;
  readonly strainMap: Float32Array;
  readonly pressureMap: Float32Array;
  readonly easeMap: Float32Array;
  /** Per-vertex moisture/rain soak field (0..1) driving mass, cling, and glossy darkening */
  readonly wetnessMap?: Float32Array;
  /** Live viscoelastic frayed yarn bridge & broken fray tail segments [ax,ay,az, bx,by,bz, ...] across tears */
  readonly frayedThreadSegments?: Float32Array;
  /** Per-vertex tension-tinted RGB colors matching frayedThreadSegments */
  readonly frayedThreadColors?: Float32Array;
  /** Per-vertex dropped-stitch vertical knit ladder-run damage field (0..1) extending from tear tips */
  readonly ladderDamageMap?: Float32Array;
  /** Per-vertex unit XZ outward direction from rest garment topology (stride 2: [ox, oz]) for side-aware knee/limb collision */
  readonly outwardDirs?: Float32Array;
  readonly panels?: readonly GarmentPanelDescriptor[];
  /** Live 3D hardware anchors compiled from 2D Pattern2DGarmentFeature items (zippers, buttons, snaps, belt loops) */
  readonly featureAnchors?: readonly CompiledFeature3DAnchor[];
  /** Two-way garment-to-avatar anatomical soft-tissue compression feedback [N] */
  readonly softTissueFeedback?: SoftTissueContactFeedback;
  readonly metrics: SimulationMetrics;
}

export interface CompiledFeature3DAnchor {
  readonly id: string;
  readonly kind:
    | 'zipper'
    | 'button-row'
    | 'snap-rivet'
    | 'belt-loop'
    | 'drawstring'
    | 'dart'
    | 'notch'
    | 'topstitch'
    | 'fold-line'
    | 'stitch-line'
    | 'edge-finish-line';
  readonly vertexIndices: readonly number[];
  /** Partner seam edge vertices for split-opening hardware (Right zipper teeth / Buttonhole placket) */
  readonly partnerVertexIndices?: readonly number[];
  readonly sizeMm: number;
  /** Physical stitch length in mm (controls real-world 3D stitch spacing along seams & internal lines) */
  readonly stitchLengthMm?: number;
  readonly openRatio: number;
  readonly finish: string;
  readonly colorHex: string;
  /** Sub-style discriminator: buttonThreadStyle | zipperStyle | cordonStyle | stitchStyle | edgeFinishPreset */
  readonly subStyle?: string;
  /** Secondary color (e.g. button thread color, zipper tape color, Hong Kong binding color) */
  readonly secondaryColorHex?: string;
  /** Thickness / cord radius or stitch width in mm */
  readonly thicknessMm?: number;
  /** Width of stitch motif or edge finish band in mm */
  readonly widthMm?: number;
  /** Button shank height in mm (0 = flat sewn, 2..6 = shanked couture button) */
  readonly shankMm?: number;
  /** Button hole count (2 or 4) */
  readonly buttonHoles?: 2 | 4;
  /** Drawstring cinch ratio % (55..100) */
  readonly cinchRatioPct?: number;
  /** Two-way zipper dual slider flag */
  readonly dualSliders?: boolean;
}

/**
 * Strict ClothSolverPort decoupling UI/Rendering from Solver implementation.
 * Phase 4: Creative 3D Fashion Authoring Physics Engine — Live Topology Cutting/Tearing,
 * Area-Growing Ruffles, Per-Vertex Pneumatic Puff Sculpting, Wetness Cling Physics,
 * Interactive Blower/Vortex Jets, Elastic Cinch Belts, Gravity Worlds, & Centrifugal Twirl.
 */
export interface ClothSolverPort {
  readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  initialize(config: SimulationConfig, pins: readonly ClothPin[]): Promise<SimulationFrameOutput>;
  step(
    revisionId: number,
    dtSec: number,
    skelFrame?: SkeletonColliderFrame | null
  ): Promise<SimulationFrameOutput | null>;
  setFitMapMode(heatmapActive: boolean, intervalFrames?: number): void;
  updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void;
  setGarmentLayerPhysics?(layers: readonly GarmentLayerPhysicsSpec[]): void;
  updateConstruction(construction: GarmentConstructionOverride): void;
  setPhysicsEnvironment(env: PhysicsEnvironmentConfig): void;
  setSolverParams(params: ClothSolverParams): void;
  triggerTwirlImpulse(angularVelocityRadSec: number): void;
  setArrangedExploded(exploded: boolean): Promise<SimulationFrameOutput | null>;
  triggerLiveSew(): void;
  setWalkCycle(enabled: boolean): void;
  setPins(pins: readonly ClothPin[]): void;
  setTacks(tacks: readonly ClothTack[]): void;
  setCinchBelts(belts: readonly CinchBeltConstraint[]): void;
  setGrabHandle(handle: SimulationGrabHandle | null): void;
  applySteamStroke(stroke: SteamBrushStroke): void;
  applyElasticStroke(stroke: ElasticGatherStroke): void;
  applyFoldStroke(stroke: FoldCreaseStroke): void;
  applyCutStroke(stroke: ClothCutStroke): Promise<SimulationFrameOutput | null>;
  healCuts(): Promise<SimulationFrameOutput | null>;
  applyRuffleStroke(stroke: RuffleGrowStroke): void;
  applyPuffStroke(stroke: PuffInflateStroke): void;
  applyWetStroke(stroke: WetBrushStroke): void;
  applyBlowerPulse(pulse: BlowerForcePulse): void;
  applyDartStroke(stroke: DartPinchStroke): void;
  applyHemSculptStroke(stroke: HemSculptStroke): void;
  applySmockStroke(stroke: SmockSculptStroke): void;
  applyPushBrushStroke(stroke: ClothPushBrushStroke): void;
  applySmoothUnfoldStroke(stroke: ClothSmoothUnfoldStroke): void;
  applyPinchFoldStroke(stroke: ClothPinchFoldStroke): void;
  applyCutoutStroke(stroke: CutoutPunchStroke): Promise<SimulationFrameOutput | null>;
  cutAlongVertices(vertexIndices: readonly number[], radiusM?: number): Promise<SimulationFrameOutput | null>;
  gatherAlongVertices(vertexIndices: readonly number[], ratio?: number): void;
  setStrengthen(active: boolean): void;
  setFrozen(active: boolean): void;
  setWind(wind: WindVectorConfig): void;
  setSkeletonColliders(frame: SkeletonColliderFrame | null): void;
  setAvatarBodyProfile(profile: AvatarBodyProfile | null): Promise<SimulationFrameOutput | null>;
  updateAvatarColliderProfile(
    profile: AvatarBodyProfile | null,
    measurements?: BodyMeasurements
  ): void;
  setPattern2DDocument(
    doc: Pattern2DDocument | null,
    arrangedExploded?: boolean,
    revisionId?: number
  ): Promise<SimulationFrameOutput | null>;
  runAutoFitSettle(iterations?: number): Promise<SimulationFrameOutput | null>;
  reset(): Promise<SimulationFrameOutput | null>;
  dispose(): void;
}

export interface ClothPushBrushStroke {
  readonly center: readonly [number, number, number];
  /** Outward surface normal at pick point; direction=+1 lifts cloth away from skin, -1 pushes cloth inward */
  readonly normal: readonly [number, number, number];
  readonly radiusM: number;
  /** Signed displacement strength in meters per stroke tick (e.g. +0.022 = lift out, -0.022 = push in) */
  readonly strengthM: number;
  readonly mirrorX?: boolean;
}

export interface ClothSmoothUnfoldStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Laplacian crease-unfolding factor (0..1, e.g. 0.55) */
  readonly strength: number;
  /** Optional gentle outward skin-clearance lift in meters (e.g. 0.006) to pop out tucked folds */
  readonly liftOutM?: number;
  readonly mirrorX?: boolean;
}

export interface ClothPinchFoldStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Tangential pull strength toward center (+pinch/tuck, -spread/open) */
  readonly strength: number;
  readonly mirrorX?: boolean;
}

export interface RendererPickHit {
  readonly hitType: 'garment-panel' | 'avatar-zone';
  readonly pieceId?: string;
  readonly pieceCode?: string;
  readonly panelName?: string;
  readonly zoneId?: string;
  readonly zoneLabel?: string;
  readonly vertexIndex?: number;
  readonly uv?: readonly [number, number];
  readonly worldPoint: readonly [number, number, number];
  readonly normal?: readonly [number, number, number];
}

export interface SceneVisibilityFlags {
  readonly showAvatar: boolean;
  readonly showGarment: boolean;
  readonly showPins: boolean;
  readonly showStudioGrid: boolean;
  readonly showSeamLines: boolean;
  readonly showArrangementPoints: boolean;
  readonly showCollisionMesh: boolean;
  readonly hiddenPieceIds: ReadonlySet<string>;
}

export interface GarmentAppearanceOptions {
  readonly colorwayHex: string | null;
  readonly printFinish: TextilePrintFinishId;
  readonly topstitchHex: string;
  readonly strengthenActive: boolean;
  readonly frozenActive: boolean;
  readonly thicknessMm: number;
  readonly arrangedExploded: boolean;
}

/**
 * Strict RendererPort decoupling UI and ClothSolverPort from Three.js WebGPU/WebGL2 internals.
 */
export interface RendererPort {
  readonly capabilities: RendererCapabilityReport;
  mount(container: HTMLElement): Promise<RendererCapabilityReport>;
  updateGarmentMesh(
    frame: SimulationFrameOutput,
    fabric: EnhancedFabricProperty,
    appearance?: GarmentAppearanceOptions
  ): void;
  updateAvatarMeasurements(
    measurements: BodyMeasurements,
    poseId: ExtendedAvatarPoseId,
    avatarStyle?: AvatarDisplayStyle,
    walkPhaseRad?: number
  ): void;
  setRiggedAvatarPreset(presetId: RiggedAvatarPresetId): Promise<RiggedAvatarRuntimeStatus>;
  loadCustomRiggedAvatar(blobUrl: string, label: string): Promise<RiggedAvatarRuntimeStatus>;
  setAvatarMotionClip(clipId: AvatarMotionClipId): void;
  setAvatarMotionPlaying(playing: boolean): void;
  setAvatarMotionSpeed(speed: number): void;
  scrubAvatarMotion(normalizedTime: number): void;
  setShowSkeleton(show: boolean): void;
  setAvatarStudioFinish(finish: AvatarStudioFinishId): void;
  setAvatarJointOverrides(joints: AvatarRigJointOverrides): void;
  setAvatarMorphOverride(morph: AvatarMorphOverride): void;
  setAvatarSoftTissueBounce(intensity: number): void;
  setReactiveSkinConfig(cfg: {
    readonly enabled?: boolean;
    readonly tissueSoftnessScale?: number;
    readonly maxRelaxScale?: number;
    readonly garmentSqueezeScale?: number;
    readonly skinFlushScale?: number;
  }): void;
  applyTearReleaseWindow(worldPoint: readonly [number, number, number], radiusM?: number): void;
  clearTearWindows(): void;
  triggerAvatarBounceTest(): void;
  getAvatarSoftTissueMetrics(): {
    readonly bustMagnitudeMm: number;
    readonly hipsMagnitudeMm: number;
    readonly lowerHipsMagnitudeMm: number;
  };
  setAvatarMotionTimeCallback(cb: ((normTime: number) => void) | null): void;
  /** Locks avatar animation advancement to the cloth simulation step to eliminate animation-vs-cloth lag. */
  setSimLockstepActive(active: boolean): void;
  /** Advances the rigged avatar skeleton by exact `dtSec` right before extracting colliders for a cloth step, returning normalized clip time [0..1). */
  advanceAvatarForSimStep(dtSec: number): number;
  /** Reads the active rigged avatar clip normalized time [0..1) without advancing it. */
  getAvatarMotionNormTime(): number;
  /** Zero-allocation baked cloth & synchronized avatar playback frame upload. */
  applyBakedClothFrame(
    positions: Float32Array,
    normals: Float32Array,
    avatarNormTime: number,
    walkPhaseRad: number
  ): void;
  getSkeletonColliderFrame(
    clothPositions?: Float32Array | null,
    outwardDirs?: Float32Array | null,
    skipSurfaceContacts?: boolean
  ): SkeletonColliderFrame | null;
  getAvatarBodyProfile(): AvatarBodyProfile | null;
  projectClothOutsideAvatarSurface(
    positions: Float32Array,
    clearanceM?: number,
    indices?: Uint32Array | null,
    outwardDirs?: Float32Array | null,
    fastMode?: boolean,
    lockedSeamPairs?: Uint32Array | null,
    panels?: readonly GarmentPanelDescriptor[] | null
  ): number;
  applyRenderSettings(settings: SimulationSettingsConfig): void;
  setVisualizationMode(mode: SimulationVisualizationMode): void;
  setLightingPreset(preset: SimulationLightingPreset): void;
  setStageEnvironment?(env: StageEnvironmentConfig): void;
  setGarmentLayerStyles?(styles: Readonly<Record<string, GarmentLayerRenderStyle>>): void;
  primeConformalContext(
    panels?: readonly GarmentPanelDescriptor[] | null,
    fabric?: EnhancedFabricProperty | null,
    indices?: Uint32Array | null,
    lockedSeamPairs?: Uint32Array | null,
    layerStyles?: Record<string, GarmentLayerRenderStyle> | null
  ): void;
  setTurntableEnabled(enabled: boolean): void;
  setOrbitEnabled(enabled: boolean): void;
  setWindVisual(wind: WindVectorConfig): void;
  setPins(pins: readonly ClothPin[]): void;
  setTacks(tacks: readonly ClothTack[], positions?: Float32Array): void;
  setTrims(trims: readonly ClothTrimAttachment[], positions?: Float32Array, normals?: Float32Array): void;
  setTapeMeasures(measures: readonly SurfaceTapeMeasure[], positions?: Float32Array): void;
  setChalkStrokes(strokes: readonly Chalk3DStroke[], positions?: Float32Array): void;
  setCinchBelts(belts: readonly CinchBeltConstraint[], measurements?: BodyMeasurements): void;
  setCutPreviewLine(start: readonly [number, number, number] | null, end?: readonly [number, number, number] | null): void;
  applyPaintUvStroke(stroke: PaintUvStroke): void;
  applySeamUvStroke(stroke: SeamUvStroke): void;
  applyMotifUvStamp(stamp: MotifUvStamp): void;
  setCustomStampDataUrl(dataUrl: string | null): void;
  exportPaintTextureDataUrl(): string | null;
  clearPaintLayer(): void;
  setBrushPreview(point: readonly [number, number, number] | null, radiusM?: number, colorHex?: string): void;
  setTransformGizmo3D?(
    mode: 'off' | 'move' | 'scale' | 'rotate',
    anchorWorld: readonly [number, number, number] | null
  ): void;
  setSelectedPieceId(pieceId: string | null): void;
  setSceneVisibility(flags: SceneVisibilityFlags): void;
  setCameraPreset(preset: SimulationCameraPreset): void;
  pickAtClientPoint(clientX: number, clientY: number): RendererPickHit | null;
  projectClientToDragPlane(
    clientX: number,
    clientY: number,
    anchorWorld: readonly [number, number, number]
  ): readonly [number, number, number] | null;
  captureSnapshotDataUrl(): string | null;
  exportGarmentOBJ(): string | null;
  exportGarmentGLB(): Promise<Blob | null>;
  setRenderFpsCallback(cb: ((fps: number, frameMs: number) => void) | null): void;
  requestRender(): void;
  afterDraw(callback: () => void): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
