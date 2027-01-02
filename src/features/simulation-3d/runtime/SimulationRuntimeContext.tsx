/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  EXTENDED_SIMULATION_FABRICS,
  getSimulationFabricById,
  registerDynamicSimulationFabric,
  type SimulationFabricPreset
} from '../../../engine/fabric/simulation-fabric-library';
import {
  ensureFsseGarmentFabricsRegistered,
  FSSE_BRALETTE_BODY_FABRIC_ID
} from '../../../engine/textile/garment-textile-assignments';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { BodyMeasurements } from '../../../types';
import { useProjectWorkspace } from '../../../state/ProjectWorkspaceContext';
import { useOptionalPatternProposalSummary } from '../../pattern-workspace/PatternProposalSummaryContext';
import { RIGGED_AVATAR_PRESETS } from './avatar-rig-math';
import {
  DEFAULT_AVATAR_MORPH_OVERRIDE,
  DEFAULT_AVATAR_RIG_JOINTS,
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_GARMENT_MODULAR_DESIGN,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_STAGE_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type AvatarDisplayStyle,
  type AvatarMorphOverride,
  type AvatarMotionClipId,
  type AvatarRigJointOverrides,
  type AvatarStudioFinishId,
  type BlowerForcePulse,
  type Chalk3DStroke,
  type CinchBeltConstraint,
  type ClothCutStroke,
  type ClothPin,
  type ClothPinchFoldStroke,
  type ClothPushBrushStroke,
  type ClothSmoothUnfoldStroke,
  type ClothSolverParams,
  type ClothSolverQualityPreset,
  type ClothTack,
  type ClothTrimAttachment,
  type CutoutPunchStroke,
  type CutoutShapeId,
  type DartPinchStroke,
  type ElasticGatherStroke,
  type ExtendedAvatarPoseId,
  type FabricPhysicsOverride,
  type FoldCreaseStroke,
  type GarmentAppearanceOptions,
  type GarmentConstructionOverride,
  type GarmentLayerPhysicsSpec,
  type GarmentLayerRenderStyle,
  type GarmentModularDesign,
  type GarmentPanelDescriptor,
  type HemSculptStroke,
  type MotifUvStamp,
  type PaintBrushMode,
  type PaintUvStroke,
  type ParticleDistanceMm,
  clampParticleDistanceMm,
  type PhysicsEnvironmentConfig,
  type ProposalMeshProvenance,
  type PuffInflateStroke,
  type RendererCapabilityReport,
  type RendererPort,
  type RiggedAvatarPresetId,
  type RiggedAvatarRuntimeStatus,
  type RuffleGrowStroke,
  type SavedDesignLook,
  type SceneVisibilityFlags,
  type SeamDrawStyle,
  type SeamUvStroke,
  type SimulationCameraPreset,
  type SimulationConfig,
  type SimulationFrameOutput,
  type SimulationGrabHandle,
  type SimulationLightingPreset,
  type SimulationMetrics,
  type SimulationSettingsConfig,
  type SimulationStudioTool,
  type SimulationVisualizationMode,
  type SmockSculptStroke,
  type StageEnvironmentConfig,
  type StampMotifId,
  type SteamBrushStroke,
  type SurfaceTapeMeasure,
  type TrimHardwareKind,
  type WetBrushStroke,
  type WindVectorConfig
} from '../ports/simulation-ports';
import { computeSurfaceArcDistanceCm } from '../worker/cloth-sim-kernel';
import { buildFabricNativeOverride } from '../worker/physical-constitutive-bridge';
import {
  CLOTH_SOLVER_PRESETS,
  DEFAULT_CLOTH_SOLVER_PARAMS,
  DEFAULT_SIMULATION_SETTINGS,
  clampClothSolverParams,
  clampSimulationSettings,
  computeAdaptiveSolverAdjustment,
  computeRollingFps,
  gravityPresetToGravityY,
  resolveBvhStepPolicy,
  resolveLockstepSyncState
} from './sim-params-math';
import { WorkerClothSolverAdapter } from './WorkerClothSolverAdapter';
import {
  ClothBakeCache,
  DEFAULT_BAKE_SETTINGS,
  buildMaxQualityBakeSolverParams,
  clampBakeSettings,
  encodeBakeCacheToMdd,
  type BakeCacheSummary,
  type BakeModeStatus,
  type BakePlaybackMode,
  type BakePlaybackSpeed,
  type BakeSettings
} from './cloth-bake-cache';
import {
  addGarmentCraftPart,
  addPattern2DGarmentFeature,
  addPattern2DSewingLine,
  applyFabricSeamProfile,
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument,
  deletePattern2DGarmentFeature,
  GARMENT_ARCHETYPE_CATALOG,
  MULTI_GARMENT_OUTFIT_PRESETS,
  resolveFabricSeamRecommendation,
  setPattern2DPieceMaterial,
  splitPieceForOpening,
  splitPieceIntoPatchworkGrid,
  updatePattern2DGarmentFeature,
  updatePattern2DSewingLine,
  type Pattern2DArrangementZone,
  type Pattern2DDocument,
  type Pattern2DEdgeFinishPreset,
  type Pattern2DGarmentFeature,
  type Pattern2DHardwareFinish,
  type Pattern2DInternalLine,
  type Pattern2DInternalLineKind,
  type Pattern2DSelection,
  type Pattern2DStitchStyle,
  type Pattern2DToolId,
  type Pattern2DTransform3D
} from './pattern-2d-cad-engine';
import type {
  ButtonThreadStyleId,
  CordonStyleId,
  GarmentCraftPartKind,
  ZipperStyleId
} from './couture-craft-specs';
import { deriveAvatarFittedMeasurements } from './avatar-autofit';
import {
  addPattern2DFormPiece,
  addPattern2DInternalLine,
  applyBooleanOperationToPatternDoc,
  canRedoHistory,
  canUndoHistory,
  createHistoryState,
  deletePattern2DInternalLine,
  pushHistoryState,
  redoHistoryState,
  replacePresentHistoryState,
  rotatePattern2DPiece,
  scalePattern2DPiece,
  translatePattern2DPiece,
  undoHistoryState,
  updatePattern2DInternalLine,
  updatePattern2DPieceTransform3D,
  type BooleanOperationKind,
  type BooleanOperationResult,
  type Pattern2DFormPresetId,
  type PatternHistoryState
} from './pattern-2d-booleans';
import type { EquippedGarmentLayer, GarmentArchetypeId } from '../ports/simulation-ports';

const UNDERWEAR_ARCHETYPES = new Set<Exclude<GarmentArchetypeId, 'auto'>>([
  'bralette-briefs',
  'sports-bra-shorts',
  'boxer-briefs',
  'bodysuit-base',
  'lace-lingerie'
]);

const HOSIERY_ARCHETYPES = new Set<Exclude<GarmentArchetypeId, 'auto'>>([
  'thigh-stockings'
]);

const OUTERWEAR_ARCHETYPES = new Set<Exclude<GarmentArchetypeId, 'auto'>>([
  'tailored-suit',
  'couture-cape',
  'sweatshirt',
  'algerian-karakou'
]);

function inferDefaultLayerIndex(archetypeId: Exclude<GarmentArchetypeId, 'auto'>): number {
  if (UNDERWEAR_ARCHETYPES.has(archetypeId) || HOSIERY_ARCHETYPES.has(archetypeId)) return 0;
  if (OUTERWEAR_ARCHETYPES.has(archetypeId)) return 2;
  return 1;
}

function getArchetypeShortLabel(archetypeId: Exclude<GarmentArchetypeId, 'auto'>): string {
  const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === archetypeId);
  return meta?.label ?? archetypeId;
}

function resolveEffectivePatternArchetype(
  constructionArchetype: GarmentArchetypeId,
  garmentCategory: string,
  silhouette: string
): Exclude<GarmentArchetypeId, 'auto'> {
  if (constructionArchetype && constructionArchetype !== 'auto') return constructionArchetype;
  const cat = garmentCategory.toLowerCase();
  const sil = silhouette.toLowerCase();
  if (cat.includes('pant') || cat.includes('trouser')) return 'tailored-pants';
  if (cat.includes('dress') || sil.includes('dress')) return 'atelier-dress';
  if (cat.includes('jacket') || cat.includes('suit')) return 'tailored-suit';
  if (cat.includes('shirt') || cat.includes('top') || cat.includes('blouse')) return 'crew-tshirt';
  if (sil.includes('pencil')) return 'pencil-skirt';
  if (sil.includes('pleat')) return 'knife-pleat';
  return 'midi-skirt';
}

export type SimulationSettingsTab = 'performance' | 'solver' | 'collision' | 'viewport';

const SIM_SETTINGS_STORAGE_KEY = 'patroner:sim3d-settings:v1';

function isFitHeatmapMode(mode: SimulationVisualizationMode): boolean {
  return mode === 'stress' || mode === 'strain' || mode === 'pressure' || mode === 'ease';
}

function loadStoredSimulationSettings(): SimulationSettingsConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SIMULATION_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SIM_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SIMULATION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SimulationSettingsConfig>;
    return clampSimulationSettings(parsed, DEFAULT_SIMULATION_SETTINGS);
  } catch {
    return { ...DEFAULT_SIMULATION_SETTINGS };
  }
}

export interface SculptSnapshotItem {
  readonly id: string;
  readonly label: string;
  readonly dataUrl: string;
}

export interface SimulationRuntimeContextValue {
  readonly isRunning: boolean;
  readonly studioTool: SimulationStudioTool;
  readonly visualizationMode: SimulationVisualizationMode;
  readonly lightingPreset: SimulationLightingPreset;
  readonly stageEnvironment: StageEnvironmentConfig;
  readonly avatarStyle: AvatarDisplayStyle;
  readonly turntableEnabled: boolean;
  readonly walkCycleActive: boolean;
  readonly arrangedExploded: boolean;
  readonly showPatternMiniMap: boolean;
  readonly selectedFabricId: string;
  readonly selectedFabric: EnhancedFabricProperty;
  readonly fabricCatalog: readonly EnhancedFabricProperty[];
  readonly physicsOverride: FabricPhysicsOverride;
  readonly construction: GarmentConstructionOverride;
  readonly physicsEnv: PhysicsEnvironmentConfig;
  readonly solverParams: ClothSolverParams;
  readonly solverQualityPreset: ClothSolverQualityPreset | 'custom';
  readonly wind: WindVectorConfig;
  readonly strengthenActive: boolean;
  readonly frozenActive: boolean;
  readonly particleDistanceMm: ParticleDistanceMm;
  readonly steamShrinkPct: number;
  readonly elasticRatio: number;
  readonly foldStrength: number;
  readonly activeTrimKind: TrimHardwareKind;
  readonly brushRadiusM: number;
  readonly grabIntensity: number;
  readonly pushDirection: 'out' | 'in';
  readonly effectiveMeasurements: BodyMeasurements;
  readonly sculptStrength: number;
  readonly symmetryMirror: boolean;
  readonly paintMode: PaintBrushMode;
  readonly paintColorHex: string;
  readonly chalkColorHex: string;
  readonly ruffleGrowth: number;
  readonly puffDelta: number;
  readonly blowerVortex: boolean;
  readonly cinchTightness: number;
  readonly dartDepth: number;
  readonly hemSculptDelta: number;
  readonly smockPattern: 'honeycomb' | 'accordion' | 'box-pleat';
  readonly cutoutShape: CutoutShapeId;
  readonly cutMode: 'slash' | 'tear' | 'snag';
  readonly seamDrawStyle: SeamDrawStyle;
  readonly seamDrawColorHex: string;
  readonly stampMotif: StampMotifId;
  readonly stampColorHex: string;
  readonly stampRotationDeg: number;
  readonly customStampDataUrl: string | null;
  readonly savedLooks: readonly SavedDesignLook[];
  readonly avatarMorph: AvatarMorphOverride;
  readonly poseId: ExtendedAvatarPoseId;
  readonly riggedAvatarPreset: RiggedAvatarPresetId;
  readonly riggedAvatarStatus: RiggedAvatarRuntimeStatus;
  readonly avatarStudioFinish: AvatarStudioFinishId;
  readonly avatarMotionClip: AvatarMotionClipId;
  readonly avatarMotionPlaying: boolean;
  readonly avatarMotionSpeed: number;
  readonly avatarMotionNormTime: number;
  readonly showSkeleton: boolean;
  readonly avatarJoints: AvatarRigJointOverrides;
  readonly pins: readonly ClothPin[];
  readonly tacks: readonly ClothTack[];
  readonly trims: readonly ClothTrimAttachment[];
  readonly tapeMeasures: readonly SurfaceTapeMeasure[];
  readonly chalkStrokes: readonly Chalk3DStroke[];
  readonly cinchBelts: readonly CinchBeltConstraint[];
  readonly snapshots: readonly SculptSnapshotItem[];
  readonly pendingTackVertex: number | null;
  readonly pendingMeasureVertex: number | null;
  readonly panels: readonly GarmentPanelDescriptor[];
  readonly sceneVisibility: SceneVisibilityFlags;
  readonly meshSource: 'baseline' | 'proposal-preview';
  readonly hasActiveProposalInAtelier: boolean;
  readonly proposalProvenance: ProposalMeshProvenance;
  readonly benchmarksDrawerOpen: boolean;
  readonly textileLabOpen: boolean;
  readonly simulationSettings: SimulationSettingsConfig;
  readonly settingsMenuOpen: boolean;
  readonly settingsActiveTab: SimulationSettingsTab;
  readonly adaptiveBoostActive: boolean;
  readonly capabilities: RendererCapabilityReport;
  readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  readonly metrics: SimulationMetrics;
  readonly fps: number;
  readonly renderFps: number;
  readonly renderFrameMs: number;
  readonly simFps: number;
  readonly latestFrame: SimulationFrameOutput | null;

  // Cloth Simulation Bake Cache & 60 FPS Scrubbable Playback
  readonly bakeBarOpen: boolean;
  readonly bakeSettings: BakeSettings;
  readonly bakeSummary: BakeCacheSummary;
  readonly bakeCurrentFrame: number;
  readonly bakePlaybackPlaying: boolean;
  readonly bakePlaybackSpeed: BakePlaybackSpeed;
  readonly bakePlaybackLoop: boolean;
  readonly bakePlaybackMode: BakePlaybackMode;

  // CLO3D Interactive 2D Pattern CAD & Sewing Studio + Unified 2D/3D Undo/Redo & CAD Authoring
  readonly pattern2DDocument: Pattern2DDocument;
  readonly pattern2DTool: Pattern2DToolId;
  readonly pattern2DSelection: Pattern2DSelection;
  readonly pattern2DAutoSync: boolean;
  readonly pattern2DCustomEdited: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  readonly activeFormPreset: Pattern2DFormPresetId;
  readonly activeBooleanOp: BooleanOperationKind;
  readonly activeInternalFoldAngle: number;
  readonly activeInternalFoldStrength: number;
  readonly activeStitchStyle: Pattern2DStitchStyle;
  readonly activeStitchColorHex: string;
  readonly activeStitchLengthMm: number;
  readonly activeStitchWidthMm: number;
  readonly selectedPieceId3D: string | null;
  readonly studioNotice: string | null;
  readonly pending3DSewPieceId: string | null;
  readonly pending3DLineStart: {
    readonly pieceId: string;
    readonly localX: number;
    readonly localY: number;
    readonly worldPoint: readonly [number, number, number];
  } | null;

  readonly togglePlayPause: () => void;
  readonly setIsRunning: (running: boolean) => void;
  readonly resetSimulation: () => void;
  readonly setStudioTool: (tool: SimulationStudioTool) => void;
  readonly setVisualizationMode: (mode: SimulationVisualizationMode) => void;
  readonly setLightingPreset: (preset: SimulationLightingPreset) => void;
  readonly updateStageEnvironment: (patch: Partial<StageEnvironmentConfig>) => void;
  readonly resetStageEnvironment: () => void;
  readonly setAvatarStyle: (style: AvatarDisplayStyle) => void;
  readonly toggleTurntable: () => void;
  readonly toggleWalkCycle: () => void;
  readonly togglePatternMiniMap: () => void;
  readonly explodePanelsToArrangement: () => void;
  readonly triggerLiveSewPanels: () => void;
  readonly setSelectedFabricId: (fabricId: string) => void;
  readonly updatePhysicsOverride: (patch: Partial<FabricPhysicsOverride>) => void;
  readonly resetPhysicsOverride: () => void;
  readonly updateConstruction: (patch: Partial<GarmentConstructionOverride>) => void;
  readonly equippedGarments: readonly EquippedGarmentLayer[];
  readonly selectedGarmentInstanceId: string | null;
  readonly selectedGarmentLayer: EquippedGarmentLayer | null;
  readonly selectGarmentLayer: (instanceId: string) => void;
  readonly updateGarmentLayer: (
    instanceId: string,
    patch: Partial<EquippedGarmentLayer>
  ) => void;
  readonly moveGarmentLayerOrder: (instanceId: string, delta: -1 | 1) => void;
  readonly toggleGarmentLayerVisibility: (instanceId: string) => void;
  readonly toggleGarmentLayerFrozen: (instanceId: string) => void;
  readonly stackModeActive: boolean;
  readonly setStackModeActive: (active: boolean) => void;
  readonly equipOutfitPreset: (presetId: string) => void;
  readonly addGarmentLayer: (archetypeId: Exclude<GarmentArchetypeId, 'auto'>) => void;
  readonly removeGarmentLayer: (instanceId: string) => void;
  readonly clearAllGarments: () => void;
  readonly wearGarmentArchetype: (archetypeId: Exclude<GarmentArchetypeId, 'auto'>) => void;
  readonly updateModularDesign: (patch: Partial<GarmentModularDesign>) => void;
  readonly resetModularDesign: () => void;
  readonly resetConstruction: () => void;
  readonly updatePhysicsEnv: (patch: Partial<PhysicsEnvironmentConfig>) => void;
  readonly updateSolverParams: (patch: Partial<ClothSolverParams>) => void;
  readonly applySolverQualityPreset: (preset: ClothSolverQualityPreset) => void;
  readonly resetSolverParams: () => void;
  readonly triggerTwirl: (angularVelocityRadSec?: number) => void;
  readonly updateWind: (patch: Partial<WindVectorConfig>) => void;
  readonly toggleStrengthen: () => void;
  readonly toggleFrozen: () => void;
  readonly setParticleDistanceMm: (pd: ParticleDistanceMm) => void;
  readonly setSteamShrinkPct: (pct: number) => void;
  readonly setElasticRatio: (ratio: number) => void;
  readonly setFoldStrength: (strength: number) => void;
  readonly setActiveTrimKind: (kind: TrimHardwareKind) => void;
  readonly setBrushRadiusM: (radiusM: number) => void;
  readonly setGrabIntensity: (intensity: number) => void;
  readonly setPushDirection: (dir: 'out' | 'in') => void;
  readonly setSculptStrength: (strength: number) => void;
  readonly toggleSymmetryMirror: () => void;
  readonly setPaintMode: (mode: PaintBrushMode) => void;
  readonly setPaintColorHex: (hex: string) => void;
  readonly setChalkColorHex: (hex: string) => void;
  readonly setRuffleGrowth: (ratio: number) => void;
  readonly setPuffDelta: (delta: number) => void;
  readonly toggleBlowerVortex: () => void;
  readonly setCinchTightness: (scale: number) => void;
  readonly setDartDepth: (depth: number) => void;
  readonly setHemSculptDelta: (deltaM: number) => void;
  readonly setSmockPattern: (pattern: 'honeycomb' | 'accordion' | 'box-pleat') => void;
  readonly setCutoutShape: (shape: CutoutShapeId) => void;
  readonly setCutMode: (mode: 'slash' | 'tear' | 'snag') => void;
  readonly setSeamDrawStyle: (style: SeamDrawStyle) => void;
  readonly setSeamDrawColorHex: (hex: string) => void;
  readonly setStampMotif: (motif: StampMotifId) => void;
  readonly setStampColorHex: (hex: string) => void;
  readonly setStampRotationDeg: (deg: number) => void;
  readonly uploadCustomStampFile: (file: File) => void;
  readonly updateAvatarMorph: (patch: Partial<AvatarMorphOverride>) => void;
  readonly resetAvatarMorph: () => void;
  readonly redraftPatternToAvatarMeasurements: () => void;
  readonly triggerAvatarBounceTest: () => void;
  readonly setPoseId: (poseId: ExtendedAvatarPoseId) => void;
  readonly setRiggedAvatarPreset: (presetId: RiggedAvatarPresetId) => void;
  readonly setAvatarStudioFinish: (finish: AvatarStudioFinishId) => void;
  readonly uploadCustomAvatarFile: (file: File) => void;
  readonly setAvatarMotionClip: (clipId: AvatarMotionClipId) => void;
  readonly toggleAvatarMotionPlaying: () => void;
  readonly setAvatarMotionSpeed: (speed: number) => void;
  readonly scrubAvatarMotion: (normalizedTime: number) => void;
  readonly toggleShowSkeleton: () => void;
  readonly updateAvatarJoints: (patch: Partial<AvatarRigJointOverrides>) => void;
  readonly resetAvatarJoints: () => void;
  readonly addPin: (pin: Omit<ClothPin, 'id'>) => void;
  readonly removePin: (pinId: string) => void;
  readonly clearPins: () => void;
  readonly handleTackVertexClick: (vertexIndex: number, pieceCode?: string) => void;
  readonly removeTack: (tackId: string) => void;
  readonly clearTacks: () => void;
  readonly addTrimAtVertex: (vertexIndex: number, pieceId?: string) => void;
  readonly placeAutoTrimRow: (kind: 'button-placket' | 'waist-studs') => void;
  readonly clearTrims: () => void;
  readonly handleMeasureVertexClick: (vertexIndex: number) => void;
  readonly clearTapeMeasures: () => void;
  readonly addChalkStroke: (vertexIndices: readonly number[]) => void;
  readonly cutAlongChalk: () => void;
  readonly gatherAlongChalk: () => void;
  readonly clearChalkStrokes: () => void;
  readonly addCinchBeltAtY: (yLevel: number) => void;
  readonly clearCinchBelts: () => void;
  readonly setGrabHandle: (handle: SimulationGrabHandle | null) => void;
  readonly applySteamStroke: (stroke: SteamBrushStroke) => void;
  readonly applyElasticStroke: (stroke: ElasticGatherStroke) => void;
  readonly applyFoldStroke: (stroke: FoldCreaseStroke) => void;
  readonly applyCutStroke: (stroke: ClothCutStroke) => void;
  readonly applyCutoutStroke: (stroke: CutoutPunchStroke) => void;
  readonly healCuts: () => void;
  readonly applyRuffleStroke: (stroke: RuffleGrowStroke) => void;
  readonly applyPuffStroke: (stroke: PuffInflateStroke) => void;
  readonly applyWetStroke: (stroke: WetBrushStroke) => void;
  readonly applyBlowerPulse: (pulse: BlowerForcePulse) => void;
  readonly applyDartStroke: (stroke: DartPinchStroke) => void;
  readonly applyHemSculptStroke: (stroke: HemSculptStroke) => void;
  readonly applySmockStroke: (stroke: SmockSculptStroke) => void;
  readonly applyPushBrushStroke: (stroke: ClothPushBrushStroke) => void;
  readonly applySmoothUnfoldStroke: (stroke: ClothSmoothUnfoldStroke) => void;
  readonly applyPinchFoldStroke: (stroke: ClothPinchFoldStroke) => void;
  readonly autoFitGarment: () => void;
  readonly applyPaintUvStroke: (stroke: PaintUvStroke) => void;
  readonly applySeamUvStroke: (stroke: SeamUvStroke) => void;
  readonly applyMotifUvStamp: (stamp: MotifUvStamp) => void;
  readonly clearPaintLayer: () => void;
  readonly saveCurrentLook: (name?: string) => void;
  readonly applySavedLook: (lookId: string) => void;
  readonly deleteSavedLook: (lookId: string) => void;
  readonly saveVisualSnapshot: () => void;
  readonly clearVisualSnapshots: () => void;
  readonly toggleSceneFlag: (
    key:
      | 'showAvatar'
      | 'showGarment'
      | 'showPins'
      | 'showStudioGrid'
      | 'showSeamLines'
      | 'showArrangementPoints'
      | 'showCollisionMesh'
  ) => void;
  readonly togglePieceVisibility: (pieceId: string) => void;
  readonly enterProposalPreview: () => void;
  readonly returnToBaseline: () => void;
  readonly setBenchmarksDrawerOpen: (open: boolean) => void;
  readonly toggleBenchmarksDrawer: () => void;
  readonly toggleTextileLab: () => void;
  readonly applyTextileLabFabric: (preset: SimulationFabricPreset, pieceId?: string) => void;
  readonly updateSimulationSettings: (patch: Partial<SimulationSettingsConfig>) => void;
  readonly resetSimulationSettings: () => void;
  readonly setSettingsMenuOpen: (open: boolean) => void;
  readonly openSettingsMenu: (tab?: SimulationSettingsTab) => void;
  readonly setSettingsActiveTab: (tab: SimulationSettingsTab) => void;
  readonly setCameraPreset: (preset: SimulationCameraPreset) => void;
  readonly captureSnapshot: () => string | null;
  readonly exportOBJ: () => string | null;
  readonly exportGLB: () => Promise<Blob | null>;
  readonly exportTexturePng: () => string | null;
  readonly downloadGarmentObj: () => void;
  readonly downloadGarmentGlb: () => void;
  readonly downloadTexturePng: () => void;
  readonly setBakeBarOpen: (open: boolean) => void;
  readonly toggleBakeBar: () => void;
  readonly updateBakeSettings: (patch: Partial<BakeSettings>) => void;
  readonly startBakeSimulation: (override?: Partial<BakeSettings>) => void;
  readonly cancelBakeSimulation: () => void;
  readonly clearBakeCache: () => void;
  readonly toggleBakePlayback: () => void;
  readonly setBakePlaybackPlaying: (playing: boolean) => void;
  readonly scrubBakeFrame: (frameIndex: number) => void;
  readonly stepBakeFrame: (delta: number) => void;
  readonly jumpBakeFrame: (edge: 'start' | 'end') => void;
  readonly setBakePlaybackSpeed: (speed: BakePlaybackSpeed) => void;
  readonly toggleBakePlaybackLoop: () => void;
  readonly setBakePlaybackMode: (mode: BakePlaybackMode) => void;
  readonly cycleBakePlaybackMode: () => void;
  readonly downloadBakedMdd: () => void;
  readonly setPattern2DTool: (tool: Pattern2DToolId) => void;
  readonly setPattern2DSelection: (sel: Pattern2DSelection) => void;
  readonly setPattern2DAutoSync: (enabled: boolean) => void;
  readonly updatePattern2DDocument: (
    updater: (prev: Pattern2DDocument) => Pattern2DDocument,
    options?: {
      readonly immediateSync?: boolean;
      readonly skipHistory?: boolean;
      readonly historyLabel?: string;
    }
  ) => void;
  readonly beginPatternHistoryBatch: (label?: string) => void;
  readonly undoPatternEdit: () => void;
  readonly redoPatternEdit: () => void;
  readonly setActiveFormPreset: (preset: Pattern2DFormPresetId) => void;
  readonly setActiveBooleanOp: (op: BooleanOperationKind) => void;
  readonly setActiveInternalFoldAngle: (deg: number) => void;
  readonly setActiveInternalFoldStrength: (strength: number) => void;
  readonly setActiveStitchStyle: (style: Pattern2DStitchStyle) => void;
  readonly setActiveStitchColorHex: (hex: string) => void;
  readonly setActiveStitchLengthMm: (mm: number) => void;
  readonly setActiveStitchWidthMm: (mm: number) => void;
  readonly activeButtonThreadStyle: ButtonThreadStyleId;
  readonly setActiveButtonThreadStyle: (style: ButtonThreadStyleId) => void;
  readonly activeZipperStyle: ZipperStyleId;
  readonly setActiveZipperStyle: (style: ZipperStyleId) => void;
  readonly activeCordonStyle: CordonStyleId;
  readonly setActiveCordonStyle: (style: CordonStyleId) => void;
  readonly activeEdgeFinishPreset: Pattern2DEdgeFinishPreset;
  readonly setActiveEdgeFinishPreset: (preset: Pattern2DEdgeFinishPreset) => void;
  readonly activePartFabricId: string;
  readonly setActivePartFabricId: (fabricId: string) => void;
  readonly activePartColorHex: string;
  readonly setActivePartColorHex: (hex: string) => void;
  readonly activePartPrintFinish: import('../ports/simulation-ports').TextilePrintFinishId;
  readonly setActivePartPrintFinish: (print: import('../ports/simulation-ports').TextilePrintFinishId) => void;
  readonly setPieceMaterialOverride: (
    pieceId: string,
    patch: {
      readonly fabricId?: string | null;
      readonly colorHex?: string | null;
      readonly printFinish?: import('../ports/simulation-ports').TextilePrintFinishId | null;
      readonly topstitchHex?: string | null;
    }
  ) => void;
  readonly splitPieceToPatchwork: (pieceId: string, cols: number, rows: number) => void;
  readonly addCraftPart: (
    partKind: GarmentCraftPartKind,
    overrides?: {
      readonly hostPieceId?: string;
      readonly fabricId?: string;
      readonly colorHex?: string;
      readonly printFinish?: import('../ports/simulation-ports').TextilePrintFinishId;
      readonly customAzimuthDeg?: number;
      readonly customHeightM?: number;
    }
  ) => string;
  readonly addOpeningHardware: (
    kind: 'zipper' | 'button-row',
    pieceId: string,
    options?: {
      readonly splitFractionX?: number;
      readonly label?: string;
      readonly openRatio?: number;
      readonly finish?: Pattern2DHardwareFinish;
      readonly colorHex?: string;
      readonly sizeMm?: number;
      readonly count?: number;
      readonly zipperStyle?: ZipperStyleId;
      readonly tapeColorHex?: string;
      readonly buttonThreadStyle?: ButtonThreadStyleId;
      readonly buttonHoles?: 2 | 4;
      readonly shankMm?: number;
      readonly threadColorHex?: string;
    }
  ) => string;
  readonly applyStitchToAllSeams: (options?: {
    readonly stitchStyle?: Pattern2DStitchStyle;
    readonly colorHex?: string;
    readonly stitchLengthMm?: number;
    readonly stitchWidthMm?: number;
  }) => void;
  readonly applyStitchToPiecePerimeter: (
    pieceId: string,
    options?: {
      readonly stitchStyle?: Pattern2DStitchStyle;
      readonly colorHex?: string;
      readonly stitchLengthMm?: number;
      readonly stitchWidthMm?: number;
    }
  ) => void;
  readonly addGarmentFeature: (
    feature: Omit<Pattern2DGarmentFeature, 'id'>
  ) => string;
  readonly updateGarmentFeature: (
    featureId: string,
    patch: Partial<Omit<Pattern2DGarmentFeature, 'id' | 'kind' | 'pieceId'>>
  ) => void;
  readonly deleteGarmentFeature: (featureId: string) => void;
  readonly setSelectedPieceId3D: (pieceId: string | null) => void;
  readonly flashStudioNotice: (msg: string) => void;
  readonly setPending3DSewPieceId: (pieceId: string | null) => void;
  readonly setPending3DLineStart: (
    pt: {
      readonly pieceId: string;
      readonly localX: number;
      readonly localY: number;
      readonly worldPoint: readonly [number, number, number];
    } | null
  ) => void;
  readonly createFormPiece: (
    preset?: Pattern2DFormPresetId,
    options?: {
      readonly boardX?: number;
      readonly boardY?: number;
      readonly widthCm?: number;
      readonly heightCm?: number;
      readonly arrangementZone?: Pattern2DArrangementZone;
      readonly customAzimuthDeg?: number;
      readonly customHeightM?: number;
    }
  ) => string;
  readonly transformPiece2D: (
    pieceId: string,
    op: {
      readonly dxCm?: number;
      readonly dyCm?: number;
      readonly scaleX?: number;
      readonly scaleY?: number;
      readonly rotateDeg?: number;
    },
    options?: { readonly skipHistory?: boolean; readonly immediateSync?: boolean }
  ) => void;
  readonly transformPiece3D: (
    pieceId: string,
    patch: Partial<Pattern2DTransform3D>,
    options?: { readonly skipHistory?: boolean; readonly immediateSync?: boolean }
  ) => void;
  readonly runBooleanOperation: (
    pieceAId: string,
    pieceBId: string,
    op?: BooleanOperationKind
  ) => BooleanOperationResult;
  readonly addInternalLine: (params: {
    readonly pieceId: string;
    readonly kind: Pattern2DInternalLineKind;
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly foldAngleDeg?: number;
    readonly foldStrength?: number;
    readonly stitchStyle?: Pattern2DStitchStyle;
    readonly stitchLengthMm?: number;
    readonly stitchWidthMm?: number;
    readonly colorHex?: string;
  }) => string;
  readonly updateInternalLine: (
    lineId: string,
    patch: Partial<Omit<Pattern2DInternalLine, 'id' | 'pieceId'>>
  ) => void;
  readonly deleteInternalLine: (lineId: string) => void;
  readonly addSewingBetweenPieces: (
    pieceAId: string,
    edgeAIndex: number,
    pieceBId: string,
    edgeBIndex: number
  ) => void;
  readonly syncPattern2DTo3D: (explode?: boolean) => Promise<void>;
  readonly resetPattern2DFromArchetype: () => void;
  readonly attachRenderer: (renderer: RendererPort | null) => void;
  readonly setRendererCapabilities: (report: RendererCapabilityReport) => void;
}

const DEFAULT_METRICS: SimulationMetrics = {
  maxStressKpa: 0,
  maxStrainPct: 0,
  avgPressureKpa: 0,
  minEaseCm: 0,
  avgEaseCm: 0,
  stepTimeMs: 0,
  iterationCount: 0,
  vertexCount: 0,
  triangleCount: 0,
  activePinCount: 0,
  activeTackCount: 0,
  particleDistanceMm: 20,
  sewingClosurePct: 100,
  walkPhaseRad: 0,
  cutTriangleCount: 0,
  twirlRpm: 0
};

const DEFAULT_CAPABILITIES: RendererCapabilityReport = {
  backend: 'webgl2',
  webGpuAttempted: false,
  webGpuAvailable: false,
  isSoftwareGl: false,
  rendererString: 'Initializing 3D Viewport'
};

const SimulationRuntimeContext = createContext<SimulationRuntimeContextValue | null>(null);

export const SimulationRuntimeProvider: React.FC<{ readonly children: React.ReactNode }> = ({
  children
}) => {
  const { currentSpec, measurements, workspaceBundle } = useProjectWorkspace();
  const proposalSummary = useOptionalPatternProposalSummary();

  const solverRef = useRef<WorkerClothSolverAdapter | null>(null);
  if (!solverRef.current) {
    solverRef.current = new WorkerClothSolverAdapter();
  }

  const rendererRef = useRef<RendererPort | null>(null);
  const attachedRendererInstanceRef = useRef<RendererPort | null>(null);
  const customAvatarBlobUrlRef = useRef<string | null>(null);
  const revisionCounterRef = useRef(1);
  const activeRevisionRef = useRef(1);
  const stepInFlightRef = useRef(false);
  const meshRebuildInFlightRef = useRef(false);
  const skipNextArchetypeReinitRef = useRef<GarmentArchetypeId | null>(null);
  const isRunningRef = useRef(false);
  const scheduleNextStepRef = useRef<() => void>(() => {});
  const lastStepTimestampRef = useRef<number>(0);
  const frameSamplesRef = useRef<number[]>([]);
  const latestPositionsRef = useRef<Float32Array | null>(null);
  const lastCorrectedPositionsRef = useRef<Float32Array | null>(null);
  const activeIndicesRef = useRef<Uint32Array | null>(null);
  const activeOutwardDirsRef = useRef<Float32Array | null>(null);
  const activeLockedSeamPairsRef = useRef<Uint32Array | null>(null);
  const collisionClearanceMRef = useRef<number>(
    ((DEFAULT_FABRIC_PHYSICS_OVERRIDE.collisionThicknessMm ?? 0.4) * 0.001)
  );
  const riggedAvatarPresetRef = useRef<RiggedAvatarPresetId>('rpm-female');

  const [isRunning, setIsRunningState] = useState(false);
  const [studioTool, setStudioToolState] = useState<SimulationStudioTool>('select');
  const [visualizationMode, setVisualizationModeState] =
    useState<SimulationVisualizationMode>('pbr-fabric');
  const [lightingPreset, setLightingPresetState] =
    useState<SimulationLightingPreset>('fortnite-lobby');
  const [stageEnvironment, setStageEnvironmentState] = useState<StageEnvironmentConfig>({
    ...DEFAULT_STAGE_ENVIRONMENT
  });
  const stageEnvironmentRef = useRef<StageEnvironmentConfig>(stageEnvironment);
  stageEnvironmentRef.current = stageEnvironment;
  const [avatarStyle, setAvatarStyleState] = useState<AvatarDisplayStyle>('linen-form');
  const [turntableEnabled, setTurntableEnabled] = useState(false);
  const [walkCycleActive, setWalkCycleActive] = useState(false);
  const [arrangedExploded, setArrangedExploded] = useState(false);
  const [showPatternMiniMap, setShowPatternMiniMap] = useState(false);

  const [selectedFabricId, setSelectedFabricIdState] = useState<string>(() => {
    const matched = EXTENDED_SIMULATION_FABRICS.find(f => f.id === currentSpec.fabric.id);
    return matched ? matched.id : EXTENDED_SIMULATION_FABRICS[0].id;
  });
  const [physicsOverride, setPhysicsOverride] = useState<FabricPhysicsOverride>({
    ...DEFAULT_FABRIC_PHYSICS_OVERRIDE
  });
  collisionClearanceMRef.current = Math.max(
    0.0002,
    Math.min(
      0.022,
      (physicsOverride.collisionThicknessMm ?? 0.4) * 0.001 +
        Math.max(0, ((physicsOverride.thicknessMm ?? 0.6) - 0.6) * 0.00045)
    )
  );
  const [construction, setConstruction] = useState<GarmentConstructionOverride>({
    ...DEFAULT_GARMENT_CONSTRUCTION
  });
  const [physicsEnv, setPhysicsEnv] = useState<PhysicsEnvironmentConfig>({
    ...DEFAULT_PHYSICS_ENVIRONMENT
  });
  const [solverParams, setSolverParams] = useState<ClothSolverParams>({
    ...DEFAULT_CLOTH_SOLVER_PARAMS
  });
  const solverParamsRef = useRef<ClothSolverParams>(solverParams);
  solverParamsRef.current = solverParams;
  const [solverQualityPreset, setSolverQualityPreset] = useState<
    ClothSolverQualityPreset | 'custom'
  >('balanced');
  const [simulationSettings, setSimulationSettings] = useState<SimulationSettingsConfig>(() =>
    loadStoredSimulationSettings()
  );
  const simulationSettingsRef = useRef<SimulationSettingsConfig>(simulationSettings);
  simulationSettingsRef.current = simulationSettings;
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [settingsActiveTab, setSettingsActiveTab] = useState<SimulationSettingsTab>('performance');
  const [adaptiveBoostActive, setAdaptiveBoostActive] = useState(false);
  const adaptivePressureRef = useRef(false);
  const adaptiveEffectiveSubstepsRef = useRef<number | null>(null);
  const bvhStepCounterRef = useRef(0);
  const visualizationModeRef = useRef<SimulationVisualizationMode>('pbr-fabric');
  const [wind, setWind] = useState<WindVectorConfig>({ ...DEFAULT_WIND_CONFIG });
  const [strengthenActive, setStrengthenActive] = useState(false);
  const [frozenActive, setFrozenActive] = useState(false);
  const [particleDistanceMm, setParticleDistanceMmState] = useState<ParticleDistanceMm>(12);
  const setParticleDistanceMm = useCallback((pd: ParticleDistanceMm) => {
    setParticleDistanceMmState(clampParticleDistanceMm(pd, 12));
  }, []);
  const [steamShrinkPct, setSteamShrinkPct] = useState<number>(2);
  const [elasticRatio, setElasticRatio] = useState<number>(0.68);
  const [foldStrength, setFoldStrength] = useState<number>(0.8);
  const [activeTrimKind, setActiveTrimKind] = useState<TrimHardwareKind>('brass-button');
  const [brushRadiusM, setBrushRadiusM] = useState<number>(0.11);
  const [grabIntensity, setGrabIntensity] = useState<number>(0.75);
  const [pushDirection, setPushDirection] = useState<'out' | 'in'>('out');
  const [sculptStrength, setSculptStrength] = useState<number>(0.65);
  const [symmetryMirror, setSymmetryMirror] = useState<boolean>(true);
  const [paintMode, setPaintMode] = useState<PaintBrushMode>('ink');
  const [paintColorHex, setPaintColorHex] = useState<string>('#C2593F');
  const [chalkColorHex, setChalkColorHex] = useState<string>('#38BDF8');
  const [ruffleGrowth, setRuffleGrowth] = useState<number>(1.55);
  const [puffDelta, setPuffDelta] = useState<number>(1.2);
  const [blowerVortex, setBlowerVortex] = useState<boolean>(true);
  const [cinchTightness, setCinchTightness] = useState<number>(0.92);
  const [dartDepth, setDartDepth] = useState<number>(0.24);
  const [hemSculptDelta, setHemSculptDelta] = useState<number>(0.08);
  const [smockPattern, setSmockPattern] = useState<'honeycomb' | 'accordion' | 'box-pleat'>('honeycomb');
  const [cutoutShape, setCutoutShape] = useState<CutoutShapeId>('oval');
  const [cutMode, setCutMode] = useState<'slash' | 'tear' | 'snag'>('tear');
  const [seamDrawStyle, setSeamDrawStyle] = useState<SeamDrawStyle>('gold-piping');
  const [seamDrawColorHex, setSeamDrawColorHex] = useState<string>('#D4AF37');
  const [stampMotif, setStampMotif] = useState<StampMotifId>('atelier-crest');
  const [stampColorHex, setStampColorHex] = useState<string>('#D4AF37');
  const [stampRotationDeg, setStampRotationDeg] = useState<number>(0);
  const [customStampDataUrl, setCustomStampDataUrl] = useState<string | null>(null);
  const [savedLooks, setSavedLooks] = useState<readonly SavedDesignLook[]>([]);
  const [avatarMorph, setAvatarMorph] = useState<AvatarMorphOverride>({
    ...DEFAULT_AVATAR_MORPH_OVERRIDE
  });

  const [poseId, setPoseIdState] = useState<ExtendedAvatarPoseId>('CANONICAL_A_POSE');
  const [riggedAvatarPreset, setRiggedAvatarPresetState] = useState<RiggedAvatarPresetId>('rpm-female');
  riggedAvatarPresetRef.current = riggedAvatarPreset;
  const [avatarStudioFinish, setAvatarStudioFinishState] = useState<AvatarStudioFinishId>('natural-fair');
  const [riggedAvatarStatus, setRiggedAvatarStatus] = useState<RiggedAvatarRuntimeStatus>({
    presetId: 'rpm-female',
    loading: true,
    loadedModelName: 'Aria',
    boneCount: 0,
    availableClips: [],
    activeClip: 'idle',
    motionPlaying: false,
    motionSpeed: 1.0,
    normalizedTime: 0,
    error: null
  });
  const [avatarMotionClip, setAvatarMotionClipState] = useState<AvatarMotionClipId>('idle');
  const [avatarMotionPlaying, setAvatarMotionPlaying] = useState<boolean>(false);
  const avatarMotionPlayingRef = useRef<boolean>(false);
  avatarMotionPlayingRef.current = avatarMotionPlaying;
  const [avatarMotionSpeed, setAvatarMotionSpeedState] = useState<number>(1.0);
  const [avatarMotionNormTime, setAvatarMotionNormTime] = useState<number>(0);
  const [showSkeleton, setShowSkeletonState] = useState<boolean>(false);
  const [avatarJoints, setAvatarJoints] = useState<AvatarRigJointOverrides>({
    ...DEFAULT_AVATAR_RIG_JOINTS
  });
  const [pins, setPins] = useState<readonly ClothPin[]>([]);
  const [tacks, setTacks] = useState<readonly ClothTack[]>([]);
  const [trims, setTrims] = useState<readonly ClothTrimAttachment[]>([]);
  const [tapeMeasures, setTapeMeasures] = useState<readonly SurfaceTapeMeasure[]>([]);
  const [chalkStrokes, setChalkStrokes] = useState<readonly Chalk3DStroke[]>([]);
  const [cinchBelts, setCinchBelts] = useState<readonly CinchBeltConstraint[]>([]);
  const [snapshots, setSnapshots] = useState<readonly SculptSnapshotItem[]>([]);
  const [pendingTackVertex, setPendingTackVertex] = useState<number | null>(null);
  const [pendingMeasureVertex, setPendingMeasureVertex] = useState<number | null>(null);
  const [panels, setPanels] = useState<readonly GarmentPanelDescriptor[]>([]);
  const [sceneVisibility, setSceneVisibility] = useState<SceneVisibilityFlags>({
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    showSeamLines: true,
    showArrangementPoints: false,
    showCollisionMesh: false,
    hiddenPieceIds: new Set()
  });

  const [meshSource, setMeshSource] = useState<'baseline' | 'proposal-preview'>('baseline');
  const [previewSnapshotOrigin, setPreviewSnapshotOrigin] = useState<{
    specRev: string;
    measSig: string;
    proposalKey: string;
  } | null>(null);

  const [benchmarksDrawerOpen, setBenchmarksDrawerOpen] = useState(false);
  const [textileLabOpen, setTextileLabOpen] = useState(false);
  const [fsseFabricRevision, setFsseFabricRevision] = useState(0);
  const [capabilities, setCapabilities] = useState<RendererCapabilityReport>(DEFAULT_CAPABILITIES);
  const [metrics, setMetrics] = useState<SimulationMetrics>(DEFAULT_METRICS);
  const [simFps, setSimFps] = useState(0);
  const [renderFps, setRenderFps] = useState(0);
  const [renderFrameMs, setRenderFrameMs] = useState(0);
  const [latestFrame, setLatestFrameState] = useState<SimulationFrameOutput | null>(null);
  const latestFrameRef = useRef<SimulationFrameOutput | null>(null);
  const lastHudMetricsSyncMsRef = useRef<number>(0);
  const setLatestFrame = useCallback((frame: SimulationFrameOutput | null) => {
    latestFrameRef.current = frame;
    setLatestFrameState(frame);
  }, []);
  const fps = renderFps > 0 ? renderFps : simFps;

  // Cloth Simulation Bake Cache state & zero-allocation playback refs
  const bakeCacheRef = useRef<ClothBakeCache>(new ClothBakeCache());
  const bakeRunIdRef = useRef<number>(0);
  const bakeStatusRef = useRef<BakeModeStatus>('idle');
  const bakePlaybackRafRef = useRef<number | null>(null);
  const bakeLastPlayMsRef = useRef<number>(0);
  const bakePlayheadFloatRef = useRef<number>(0);
  const bakeLastUiFrameRef = useRef<number>(-1);
  const [bakeBarOpen, setBakeBarOpen] = useState<boolean>(false);
  const [bakeSettings, setBakeSettingsState] = useState<BakeSettings>(() => ({
    ...DEFAULT_BAKE_SETTINGS
  }));
  const bakeSettingsRef = useRef<BakeSettings>(bakeSettings);
  bakeSettingsRef.current = bakeSettings;
  const [bakeSummary, setBakeSummary] = useState<BakeCacheSummary>(() =>
    bakeCacheRef.current.getSummary('idle', DEFAULT_BAKE_SETTINGS.frameCount)
  );
  const [bakeCurrentFrame, setBakeCurrentFrame] = useState<number>(0);
  const [bakePlaybackPlaying, setBakePlaybackPlayingState] = useState<boolean>(false);
  const bakePlaybackPlayingRef = useRef<boolean>(false);
  const [bakePlaybackSpeed, setBakePlaybackSpeedState] = useState<BakePlaybackSpeed>(1);
  const bakePlaybackSpeedRef = useRef<BakePlaybackSpeed>(1);
  const [bakePlaybackMode, setBakePlaybackModeState] = useState<BakePlaybackMode>('loop');
  const bakePlaybackModeRef = useRef<BakePlaybackMode>('loop');
  const bakePlaybackLoop = bakePlaybackMode !== 'once';
  const bakePlaybackLoopRef = useRef<boolean>(true);
  bakePlaybackLoopRef.current = bakePlaybackLoop;
  const poseIdRef = useRef<ExtendedAvatarPoseId>(poseId);
  poseIdRef.current = poseId;
  const avatarMotionClipRef = useRef<AvatarMotionClipId>(avatarMotionClip);
  avatarMotionClipRef.current = avatarMotionClip;

  const stopBakePlaybackLoop = useCallback(() => {
    if (bakePlaybackRafRef.current !== null) {
      window.cancelAnimationFrame(bakePlaybackRafRef.current);
      bakePlaybackRafRef.current = null;
    }
    bakePlaybackPlayingRef.current = false;
    setBakePlaybackPlayingState(false);
  }, []);

  const clearBakeCacheInternal = useCallback(
    (restoreAvatarTimer = true) => {
      bakeRunIdRef.current += 1;
      stopBakePlaybackLoop();
      bakeCacheRef.current.clear();
      bakeStatusRef.current = 'idle';
      bakePlayheadFloatRef.current = 0;
      bakeLastUiFrameRef.current = -1;
      setBakeCurrentFrame(0);
      setBakeSummary(
        bakeCacheRef.current.getSummary('idle', bakeSettingsRef.current.frameCount)
      );
      if (restoreAvatarTimer && !isRunningRef.current) {
        rendererRef.current?.setSimLockstepActive(false);
      }
    },
    [stopBakePlaybackLoop]
  );

  useEffect(() => {
    return () => {
      bakeRunIdRef.current += 1;
      if (bakePlaybackRafRef.current !== null) {
        window.cancelAnimationFrame(bakePlaybackRafRef.current);
        bakePlaybackRafRef.current = null;
      }
    };
  }, []);

  const selectedFabric = useMemo(() => {
    return (
      getSimulationFabricById(selectedFabricId) ??
      EXTENDED_SIMULATION_FABRICS.find(f => f.id === selectedFabricId) ??
      EXTENDED_SIMULATION_FABRICS[0]
    );
  }, [selectedFabricId, fsseFabricRevision]);
  const selectedFabricRef = useRef(selectedFabric);
  selectedFabricRef.current = selectedFabric;

  const computeEffectiveMeasurements = useCallback(
    (base: BodyMeasurements, morph: AvatarMorphOverride): BodyMeasurements => ({
      ...base,
      height: Math.max(145, Math.min(205, (base.height || 168) + (morph.heightDeltaCm ?? 0))),
      neckCircumference: Math.max(
        30,
        (base.neckCircumference || 36) + (morph.neckDeltaCm ?? 0)
      ),
      acrossBack: Math.max(30, (base.acrossBack || 37) + (morph.shoulderDeltaCm ?? 0)),
      shoulderLength: Math.max(
        9.5,
        (base.shoulderLength || 12.5) + (morph.shoulderDeltaCm ?? 0) * 0.35
      ),
      bust: Math.max(76, (base.bust || 90) + morph.bustDeltaCm + (morph.cupDelta ?? 0) * 5.5),
      waist: Math.max(56, (base.waist || 72) + morph.waistDeltaCm),
      highHip: Math.max(
        76,
        (base.highHip || 86) + (morph.highHipDeltaCm ?? 0) + morph.hipDeltaCm * 0.35
      ),
      lowHip: Math.max(82, (base.lowHip || 98) + morph.hipDeltaCm),
      backWaistLength: Math.max(
        34,
        (base.backWaistLength || 41) + (morph.torsoLengthDeltaCm ?? 0)
      ),
      frontWaistLength: Math.max(
        35,
        (base.frontWaistLength || 42.5) + (morph.torsoLengthDeltaCm ?? 0)
      ),
      sleeveLength: Math.max(
        48,
        (base.sleeveLength || 59) + (morph.armLengthDeltaCm ?? 0)
      ),
      bicepsCircumference: Math.max(
        22,
        (base.bicepsCircumference || 29) + (morph.bicepDeltaCm ?? 0)
      ),
      wristCircumference: Math.max(
        13,
        (base.wristCircumference || 16.5) + (morph.wristDeltaCm ?? 0)
      ),
      skirtLength: Math.max(
        38,
        (base.skirtLength || 64) + (morph.inseamDeltaCm ?? 0) * 0.45
      )
    }),
    []
  );

  const effectiveMeasurements = useMemo(
    () => computeEffectiveMeasurements(measurements, avatarMorph),
    [computeEffectiveMeasurements, measurements, avatarMorph]
  );
  const effectiveMeasurementsRef = useRef<BodyMeasurements>(effectiveMeasurements);
  effectiveMeasurementsRef.current = effectiveMeasurements;
  const avatarStyleRef = useRef<AvatarDisplayStyle>(avatarStyle);
  avatarStyleRef.current = avatarStyle;
  const arrangedExplodedRef = useRef<boolean>(arrangedExploded);
  arrangedExplodedRef.current = arrangedExploded;
  const morphSettleSeqRef = useRef<number>(0);

  const appearance = useMemo<GarmentAppearanceOptions>(
    () => ({
      colorwayHex: physicsOverride.colorwayHex,
      printFinish: physicsOverride.printFinish,
      topstitchHex: physicsOverride.topstitchHex,
      strengthenActive,
      frozenActive,
      thicknessMm: physicsOverride.thicknessMm,
      arrangedExploded
    }),
    [
      physicsOverride.colorwayHex,
      physicsOverride.printFinish,
      physicsOverride.topstitchHex,
      physicsOverride.thicknessMm,
      strengthenActive,
      frozenActive,
      arrangedExploded
    ]
  );
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;

  const currentSpecRev = currentSpec.specificationRevisionId ?? `v${currentSpec.version}`;
  // Base measurements signature (from Pattern Atelier spec): triggers 2D pattern auto-redrafting.
  // Avatar body morph sliders intentionally DO NOT change baseMeasSig so the 2D fashion pattern
  // preserves its exact cm dimensions and genuinely fits tighter or looser over the morphed body!
  const baseMeasSig = `${measurements.height}-${measurements.neckCircumference}-${measurements.acrossBack}-${measurements.bust}-${measurements.waist}-${measurements.highHip}-${measurements.lowHip}-${measurements.backWaistLength}-${measurements.sleeveLength}-${measurements.bicepsCircumference}-${measurements.skirtLength}`;
  const currentMeasSig = `${effectiveMeasurements.height}-${effectiveMeasurements.neckCircumference}-${effectiveMeasurements.acrossBack}-${effectiveMeasurements.bust}-${effectiveMeasurements.waist}-${effectiveMeasurements.highHip}-${effectiveMeasurements.lowHip}-${effectiveMeasurements.backWaistLength}-${effectiveMeasurements.sleeveLength}-${effectiveMeasurements.bicepsCircumference}-${effectiveMeasurements.skirtLength}`;
  const modSig = construction.modularDesign?.enabled
    ? `mod:${construction.modularDesign.neckline}:${construction.modularDesign.backCut}:${construction.modularDesign.waistline}:${construction.modularDesign.skirtCut}:${construction.modularDesign.hemline}:${construction.modularDesign.sideSlitRatio}`
    : 'mod:off';
  const constructionGeoSig = `${construction.archetype}:${construction.hemDeltaCm}:${construction.flareScale}:${construction.pleatDepth}:${construction.fitEaseCm ?? 0}:${modSig}`;
  const currentProposalKey = proposalSummary?.summary
    ? `${proposalSummary.summary.totalActiveOps}:${proposalSummary.summary.editedPieceCodes.join(',')}`
    : 'none';
  const hasActiveProposalInAtelier = Boolean(proposalSummary?.summary.hasActiveProposal);

  // CLO3D Interactive 2D Pattern & Sewing Document state
  const resolvedPatternArchetype = useMemo<Exclude<GarmentArchetypeId, 'auto'>>(
    () =>
      resolveEffectivePatternArchetype(
        construction.archetype,
        currentSpec.garmentCategory,
        currentSpec.silhouette
      ),
    [construction.archetype, currentSpec.garmentCategory, currentSpec.silhouette]
  );

  const [equippedGarments, setEquippedGarmentsState] = useState<readonly EquippedGarmentLayer[]>(() => {
    const initialArch = resolveEffectivePatternArchetype(
      construction.archetype,
      currentSpec.garmentCategory,
      currentSpec.silhouette
    );
    ensureFsseGarmentFabricsRegistered();
    const initialMainFabricId =
      getSimulationFabricById(currentSpec.fabric.id)?.id ??
      EXTENDED_SIMULATION_FABRICS[0].id;
    if (UNDERWEAR_ARCHETYPES.has(initialArch)) {
      const uwMeta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === initialArch);
      return [
        {
          instanceId: 'g-uw',
          archetypeId: initialArch,
          label: getArchetypeShortLabel(initialArch),
          layerIndex: 0,
          fabricId: uwMeta?.defaultFabricId ?? FSSE_BRALETTE_BODY_FABRIC_ID,
          colorHex: '#2C2A32',
          visible: true,
          frozen: false,
          opacityScale: 1
        }
      ];
    }
    return [
      {
        instanceId: 'g-uw',
        archetypeId: 'bralette-briefs',
        label: 'Bralette & Briefs',
        layerIndex: 0,
        fabricId: FSSE_BRALETTE_BODY_FABRIC_ID,
        colorHex: '#2C2A32',
        visible: true,
        frozen: false,
        opacityScale: 1
      },
      {
        instanceId: 'g-main',
        archetypeId: initialArch,
        label: getArchetypeShortLabel(initialArch),
        layerIndex: 1,
        fabricId: initialMainFabricId,
        visible: true,
        frozen: false,
        opacityScale: 1
      }
    ];
  });
  const equippedGarmentsRef = useRef<readonly EquippedGarmentLayer[]>(equippedGarments);
  equippedGarmentsRef.current = equippedGarments;
  const [selectedGarmentInstanceId, setSelectedGarmentInstanceIdState] = useState<string | null>(
    () => equippedGarments[equippedGarments.length - 1]?.instanceId ?? null
  );
  const selectedGarmentInstanceIdRef = useRef<string | null>(selectedGarmentInstanceId);
  selectedGarmentInstanceIdRef.current = selectedGarmentInstanceId;

  const selectedGarmentLayer = useMemo<EquippedGarmentLayer | null>(() => {
    if (equippedGarments.length === 0) return null;
    if (selectedGarmentInstanceId) {
      const found = equippedGarments.find(g => g.instanceId === selectedGarmentInstanceId);
      if (found) return found;
    }
    return equippedGarments[equippedGarments.length - 1] ?? null;
  }, [equippedGarments, selectedGarmentInstanceId]);

  const buildLayerPhysicsAndRenderStyles = useCallback(
    (
      layers: readonly EquippedGarmentLayer[],
      fallbackFabric: (typeof EXTENDED_SIMULATION_FABRICS)[number],
      fallbackOverride: FabricPhysicsOverride
    ): {
      readonly physicsSpecs: readonly GarmentLayerPhysicsSpec[];
      readonly renderStyles: Readonly<Record<string, GarmentLayerRenderStyle>>;
    } => {
      const physicsSpecs: GarmentLayerPhysicsSpec[] = [];
      const renderStyles: Record<string, GarmentLayerRenderStyle> = {};
      for (const layer of layers) {
        const layerMeta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === layer.archetypeId);
        const layerFabric =
          (layer.fabricId ? getSimulationFabricById(layer.fabricId) : undefined) ??
          (layerMeta?.defaultFabricId
            ? getSimulationFabricById(layerMeta.defaultFabricId)
            : undefined) ??
          (UNDERWEAR_ARCHETYPES.has(layer.archetypeId)
            ? getSimulationFabricById(FSSE_BRALETTE_BODY_FABRIC_ID) ??
              getSimulationFabricById('rib-knit-2x2') ??
              fallbackFabric
            : fallbackFabric);
        const layerSeamRec = resolveFabricSeamRecommendation(layerFabric);
        const layerOv: FabricPhysicsOverride = layer.physicsOverride
          ? {
              ...buildFabricNativeOverride(layerFabric),
              ...layer.physicsOverride,
              thicknessMm: layer.physicsOverride.thicknessMm ?? layerFabric.thicknessMm
            }
          : buildFabricNativeOverride(layerFabric, {
              collisionThicknessMm: fallbackOverride.collisionThicknessMm,
              globalSeamStrength: layerSeamRec.globalSeamStrength,
              topstitchHex: layer.topstitchHex ?? layerSeamRec.topstitchHex,
              colorwayHex: layer.colorHex ?? null,
              printFinish: layer.printFinish ?? 'solid'
            });
        physicsSpecs.push({
          instanceId: layer.instanceId,
          layerIndex: layer.layerIndex,
          fabric: layerFabric,
          physicsOverride: layerOv,
          frozen: Boolean(layer.frozen),
          visible: layer.visible !== false,
          internalPressureKpa: layer.construction?.internalPressureKpa
        });
        renderStyles[layer.instanceId] = {
          instanceId: layer.instanceId,
          layerIndex: layer.layerIndex,
          fabric: layerFabric,
          colorwayHex: layer.colorHex ?? layerOv.colorwayHex ?? null,
          printFinish: layer.printFinish ?? layerOv.printFinish ?? 'solid',
          topstitchHex: layer.topstitchHex ?? layerOv.topstitchHex ?? '#C8A054',
          thicknessMm: layerOv.thicknessMm ?? layerFabric.thicknessMm,
          visible: layer.visible !== false,
          frozen: Boolean(layer.frozen),
          opacityScale: layer.opacityScale ?? 1
        };
      }

      // Emit per-pattern-piece multi-fabric physics & PBR render styles (`piece:${piece.id}`)
      // so patchwork panels, contrast collars, leather yokes, and denim pockets get their OWN physics & texture!
      const docPieces = pattern2DDocumentRef.current?.pieces ?? [];
      for (const piece of docPieces) {
        if (!piece.fabricId && !piece.colorHex && !piece.printFinish && !piece.topstitchHex) {
          continue;
        }
        const hostLayer = piece.garmentInstanceId
          ? layers.find(l => l.instanceId === piece.garmentInstanceId)
          : layers[0];
        const pieceFabric =
          (piece.fabricId ? getSimulationFabricById(piece.fabricId) : undefined) ??
          (hostLayer?.fabricId ? getSimulationFabricById(hostLayer.fabricId) : undefined) ??
          fallbackFabric;
        const pieceSeamRec = resolveFabricSeamRecommendation(pieceFabric);
        const pieceKey = `piece:${piece.id}`;
        const pieceOv: FabricPhysicsOverride = buildFabricNativeOverride(pieceFabric, {
          collisionThicknessMm: fallbackOverride.collisionThicknessMm,
          globalSeamStrength: pieceSeamRec.globalSeamStrength,
          topstitchHex: piece.topstitchHex ?? pieceSeamRec.topstitchHex,
          colorwayHex: piece.colorHex ?? null,
          printFinish: piece.printFinish ?? 'solid'
        });
        physicsSpecs.push({
          instanceId: pieceKey,
          layerIndex: piece.layerIndex,
          fabric: pieceFabric,
          physicsOverride: pieceOv,
          frozen: Boolean(hostLayer?.frozen),
          visible: hostLayer?.visible !== false
        });
        renderStyles[pieceKey] = {
          instanceId: pieceKey,
          layerIndex: piece.layerIndex,
          fabric: pieceFabric,
          colorwayHex: piece.colorHex ?? null,
          printFinish: piece.printFinish ?? 'solid',
          topstitchHex: piece.topstitchHex ?? pieceSeamRec.topstitchHex,
          thicknessMm: pieceFabric.thicknessMm,
          visible: hostLayer?.visible !== false,
          frozen: Boolean(hostLayer?.frozen),
          opacityScale: hostLayer?.opacityScale ?? 1
        };
      }

      return { physicsSpecs, renderStyles };
    },
    []
  );

  const syncGarmentLayersToRuntime = useCallback(
    (layers: readonly EquippedGarmentLayer[]) => {
      const { physicsSpecs, renderStyles } = buildLayerPhysicsAndRenderStyles(
        layers,
        selectedFabricRef.current,
        physicsOverride
      );
      solverRef.current?.setGarmentLayerPhysics?.(physicsSpecs);
      rendererRef.current?.setGarmentLayerStyles?.(renderStyles);
    },
    [buildLayerPhysicsAndRenderStyles, physicsOverride]
  );

  const [stackModeActive, setStackModeActive] = useState<boolean>(false);
  const stackModeActiveRef = useRef<boolean>(false);
  stackModeActiveRef.current = stackModeActive;
  const latestFittedMeasurementsRef = useRef<BodyMeasurements>(effectiveMeasurements);

  const buildDocumentForLayers = useCallback(
    (
      layers: readonly EquippedGarmentLayer[],
      meas: BodyMeasurements,
      cons: GarmentConstructionOverride
    ): Pattern2DDocument => {
      if (layers.length === 0) {
        return {
          version: 1,
          archetypeId: resolvedPatternArchetype,
          pieces: [],
          sewingLines: [],
          features: [],
          internalLines: []
        };
      }
      return composeMultiGarmentPatternDocument(layers, meas, cons);
    },
    [resolvedPatternArchetype]
  );

  const [patternHistory, setPatternHistory] = useState<PatternHistoryState<Pattern2DDocument>>(() =>
    createHistoryState(
      composeMultiGarmentPatternDocument(equippedGarments, effectiveMeasurements, construction),
      'Initial Outfit',
      50
    )
  );
  const patternHistoryRef = useRef<PatternHistoryState<Pattern2DDocument>>(patternHistory);
  patternHistoryRef.current = patternHistory;
  const pattern2DDocument = patternHistory.present.state;
  const setPattern2DDocumentState = useCallback(
    (doc: Pattern2DDocument, opts?: { readonly push?: boolean; readonly label?: string }) => {
      if (opts?.push) {
        setPatternHistory(prev => {
          const next = pushHistoryState(prev, doc, opts.label ?? 'Edit');
          patternHistoryRef.current = next;
          return next;
        });
      } else {
        setPatternHistory(prev => {
          const next = replacePresentHistoryState(prev, doc, opts?.label);
          patternHistoryRef.current = next;
          return next;
        });
      }
    },
    []
  );
  const pattern2DDocumentRef = useRef<Pattern2DDocument>(pattern2DDocument);
  pattern2DDocumentRef.current = pattern2DDocument;
  const [pattern2DTool, setPattern2DTool] = useState<Pattern2DToolId>('select-face');
  const [pattern2DSelection, setPattern2DSelection] = useState<Pattern2DSelection>({ kind: 'none' });
  const [pattern2DAutoSync, setPattern2DAutoSync] = useState<boolean>(true);
  const pattern2DAutoSyncRef = useRef<boolean>(pattern2DAutoSync);
  pattern2DAutoSyncRef.current = pattern2DAutoSync;
  const [pattern2DCustomEdited, setPattern2DCustomEdited] = useState<boolean>(false);
  const pattern2DCustomEditedRef = useRef<boolean>(pattern2DCustomEdited);
  pattern2DCustomEditedRef.current = pattern2DCustomEdited;
  const pattern2DSyncTimerRef = useRef<number | null>(null);

  // Unified 2D/3D Creation, Transform, Boolean, Fold & Stitch State
  const [activeFormPreset, setActiveFormPreset] = useState<Pattern2DFormPresetId>('rectangle');
  const [activeBooleanOp, setActiveBooleanOp] = useState<BooleanOperationKind>('union');
  const [activeInternalFoldAngle, setActiveInternalFoldAngle] = useState<number>(45);
  const [activeInternalFoldStrength, setActiveInternalFoldStrength] = useState<number>(80);
  const [activeStitchStyle, setActiveStitchStyle] = useState<Pattern2DStitchStyle>('double-needle');
  const [activeStitchColorHex, setActiveStitchColorHex] = useState<string>('#D4A039');
  const [activeStitchLengthMm, setActiveStitchLengthMm] = useState<number>(3.5);
  const [activeStitchWidthMm, setActiveStitchWidthMm] = useState<number>(5.0);
  const [activeButtonThreadStyle, setActiveButtonThreadStyle] = useState<ButtonThreadStyleId>('x-cross');
  const [activeZipperStyle, setActiveZipperStyle] = useState<ZipperStyleId>('metal-exposed');
  const [activeCordonStyle, setActiveCordonStyle] = useState<CordonStyleId>('round-braided');
  const [activeEdgeFinishPreset, setActiveEdgeFinishPreset] =
    useState<Pattern2DEdgeFinishPreset>('serged-overlock');
  const [activePartFabricId, setActivePartFabricId] = useState<string>('selvedge-denim');
  const [activePartColorHex, setActivePartColorHex] = useState<string>('#314968');
  const [activePartPrintFinish, setActivePartPrintFinish] =
    useState<import('../ports/simulation-ports').TextilePrintFinishId>('tartan');
  const [selectedPieceId3D, setSelectedPieceId3DState] = useState<string | null>(null);
  const [pending3DSewPieceId, setPending3DSewPieceId] = useState<string | null>(null);
  const [pending3DLineStart, setPending3DLineStart] = useState<{
    readonly pieceId: string;
    readonly localX: number;
    readonly localY: number;
    readonly worldPoint: readonly [number, number, number];
  } | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);
  const studioNoticeTimerRef = useRef<number | null>(null);
  const flashStudioNotice = useCallback((msg: string) => {
    setStudioNotice(msg);
    if (studioNoticeTimerRef.current !== null) {
      window.clearTimeout(studioNoticeTimerRef.current);
    }
    studioNoticeTimerRef.current = window.setTimeout(() => {
      studioNoticeTimerRef.current = null;
      setStudioNotice(null);
    }, 3400);
  }, []);

  const setSelectedPieceId3D = useCallback((pieceId: string | null) => {
    setSelectedPieceId3DState(pieceId);
    rendererRef.current?.setSelectedPieceId(pieceId);
    if (pieceId) {
      setPattern2DSelection({ kind: 'face', pieceId });
      const matchedPiece = pattern2DDocumentRef.current.pieces.find(p => p.id === pieceId);
      if (matchedPiece?.garmentInstanceId && matchedPiece.garmentInstanceId !== selectedGarmentInstanceIdRef.current) {
        selectedGarmentInstanceIdRef.current = matchedPiece.garmentInstanceId;
        setSelectedGarmentInstanceIdState(matchedPiece.garmentInstanceId);
        const layer = equippedGarmentsRef.current.find(
          g => g.instanceId === matchedPiece.garmentInstanceId
        );
        if (layer?.fabricId) {
          const matchedFab = getSimulationFabricById(layer.fabricId);
          if (matchedFab) setSelectedFabricIdState(matchedFab.id);
        }
        if (layer?.physicsOverride) {
          setPhysicsOverride(prev => ({ ...prev, ...layer.physicsOverride }));
        }
      }
    }
  }, []);

  const lastPatternAutoSeedKeyRef = useRef<string>(
    `${resolvedPatternArchetype}|${baseMeasSig}|${constructionGeoSig}`
  );

  useEffect(() => {
    const seedKey = `${resolvedPatternArchetype}|${baseMeasSig}|${constructionGeoSig}`;
    if (seedKey === lastPatternAutoSeedKeyRef.current) return;
    lastPatternAutoSeedKeyRef.current = seedKey;
    if (
      skipNextArchetypeReinitRef.current !== null &&
      skipNextArchetypeReinitRef.current === construction.archetype
    ) {
      return;
    }
    const activeLayers = equippedGarmentsRef.current;
    if (activeLayers.length === 0) return;
    const measForDraft = latestFittedMeasurementsRef.current ?? effectiveMeasurementsRef.current;
    const freshDoc = composeMultiGarmentPatternDocument(activeLayers, measForDraft, construction);
    pattern2DDocumentRef.current = freshDoc;
    pattern2DCustomEditedRef.current = false;
    setPatternHistory(() => {
      const next = createHistoryState(freshDoc, 'Garment Block', 50);
      patternHistoryRef.current = next;
      return next;
    });
    setPattern2DCustomEdited(false);
    setPattern2DSelection({ kind: 'none' });
  }, [
    resolvedPatternArchetype,
    baseMeasSig,
    constructionGeoSig,
    construction
  ]);

  useEffect(() => {
    return () => {
      if (pattern2DSyncTimerRef.current !== null) {
        window.clearTimeout(pattern2DSyncTimerRef.current);
        pattern2DSyncTimerRef.current = null;
      }
    };
  }, []);

  const proposalProvenance = useMemo<ProposalMeshProvenance>(() => {
    const staleReasons: string[] = [];
    if (meshSource === 'proposal-preview' && previewSnapshotOrigin) {
      if (previewSnapshotOrigin.specRev !== currentSpecRev) {
        staleReasons.push(`Design spec updated (${previewSnapshotOrigin.specRev} -> ${currentSpecRev})`);
      }
      if (previewSnapshotOrigin.measSig !== currentMeasSig) {
        staleReasons.push('Body measurements changed since preview capture');
      }
      if (previewSnapshotOrigin.proposalKey !== currentProposalKey) {
        staleReasons.push('Pattern Atelier proposal operations changed');
      }
    }
    return {
      meshSource,
      originSpecRevision: previewSnapshotOrigin?.specRev ?? currentSpecRev,
      originMeasurementRevision: previewSnapshotOrigin?.measSig ?? currentMeasSig,
      proposalSummaryKey: meshSource === 'proposal-preview' ? currentProposalKey : undefined,
      editedPieceCount: proposalSummary?.summary.editedPieceCodes.length ?? 0,
      isStale: staleReasons.length > 0,
      staleReasons,
      isCertified: false,
      isProductionReady: false,
      ac09Status: 'PENDING'
    };
  }, [
    meshSource,
    previewSnapshotOrigin,
    currentSpecRev,
    currentMeasSig,
    currentProposalKey,
    proposalSummary?.summary.editedPieceCodes.length
  ]);

  useEffect(() => {
    const matched = EXTENDED_SIMULATION_FABRICS.find(f => f.id === currentSpec.fabric.id);
    if (matched) {
      setSelectedFabricIdState(matched.id);
    }
  }, [currentSpec.fabric.id]);

  useEffect(() => {
    return () => {
      solverRef.current?.dispose();
      if (customAvatarBlobUrlRef.current) {
        URL.revokeObjectURL(customAvatarBlobUrlRef.current);
        customAvatarBlobUrlRef.current = null;
      }
    };
  }, []);

  const initializeSolverForCurrentState = useCallback(async () => {
    const solver = solverRef.current;
    if (!solver) return;
    if (bakeStatusRef.current !== 'idle') {
      clearBakeCacheInternal(false);
    }
    const revId = ++revisionCounterRef.current;
    activeRevisionRef.current = revId;
    stepInFlightRef.current = false;

    const usePattern2DForMesh =
      pattern2DCustomEditedRef.current || !construction.modularDesign?.enabled;

    const { physicsSpecs: initLayerSpecs, renderStyles: initLayerStyles } =
      buildLayerPhysicsAndRenderStyles(
        equippedGarmentsRef.current,
        selectedFabric,
        physicsOverride
      );

    const config: SimulationConfig = {
      revisionId: revId,
      garmentCategory: currentSpec.garmentCategory,
      silhouette: currentSpec.silhouette,
      measurements: effectiveMeasurementsRef.current,
      poseId,
      fabric: selectedFabric,
      pieces: workspaceBundle.pieces,
      gravityY: solverParams.gravityY,
      substeps: solverParams.substeps,
      meshSource,
      proposalScaleDelta:
        meshSource === 'proposal-preview'
          ? 0.032 + Math.min(0.03, (proposalSummary?.summary.totalActiveOps ?? 1) * 0.006)
          : 0,
      particleDistanceMm,
      physicsOverride,
      construction,
      physicsEnv,
      solverParams,
      wind,
      strengthenActive,
      frozenActive,
      arrangedExploded,
      pattern2DDocument: usePattern2DForMesh ? pattern2DDocumentRef.current : null,
      garmentLayerPhysics: initLayerSpecs
    };

    const initialFrame = await solver.initialize(config, pins);
    if (activeRevisionRef.current !== revId) return;

    solver.setTacks(tacks);
    solver.setCinchBelts(cinchBelts);
    solver.setWalkCycle(walkCycleActive || poseId === 'CATWALK_WALK');
    solver.setFitMapMode(
      isFitHeatmapMode(visualizationModeRef.current),
      simulationSettingsRef.current.fitMapUpdateInterval
    );

    let readyFrame = initialFrame;
    if (readyFrame.indices) {
      activeIndicesRef.current = readyFrame.indices;
    }
    if (readyFrame.outwardDirs) {
      activeOutwardDirsRef.current = readyFrame.outwardDirs;
    }
    if (readyFrame.lockedSeamPairs) {
      activeLockedSeamPairsRef.current = readyFrame.lockedSeamPairs;
    } else if (readyFrame.indices) {
      activeLockedSeamPairsRef.current = null;
    }
    lastCorrectedPositionsRef.current = null;
    bvhStepCounterRef.current = 0;
    const renderer = rendererRef.current;
    if (
      renderer &&
      readyFrame.positions.length > 0 &&
      riggedAvatarPresetRef.current !== 'dress-form' &&
      !arrangedExploded
    ) {
      // Stage 1: LBS-align freshly compiled cloth to the live pose before BVH surface contact query
      const poseOnlySkel = renderer.getSkeletonColliderFrame(null, null, true);
      if (poseOnlySkel && activeRevisionRef.current === revId) {
        solver.setSkeletonColliders(poseOnlySkel);
        const aligned = await solver.runAutoFitSettle(1);
        if (activeRevisionRef.current !== revId) return;
        if (aligned) {
          readyFrame = { ...readyFrame, ...aligned, indices: readyFrame.indices, uvs: readyFrame.uvs, seamEdges: readyFrame.seamEdges, sewingThreadEdges: readyFrame.sewingThreadEdges, lockedSeamPairs: readyFrame.lockedSeamPairs, panels: readyFrame.panels, outwardDirs: readyFrame.outwardDirs, featureAnchors: readyFrame.featureAnchors };
        }
      }
      // Stage 2: Extract exact BVH contacts on the aligned cloth & settle
      renderer.primeConformalContext(
        readyFrame.panels,
        selectedFabricRef.current,
        activeIndicesRef.current,
        activeLockedSeamPairsRef.current,
        initLayerStyles
      );
      const skelFrame = renderer.getSkeletonColliderFrame(
        readyFrame.positions,
        activeOutwardDirsRef.current,
        false
      );
      if (skelFrame && activeRevisionRef.current === revId) {
        solver.setSkeletonColliders(skelFrame);
        const settled = await solver.runAutoFitSettle(4);
        if (activeRevisionRef.current !== revId) return;
        if (settled) {
          readyFrame = { ...readyFrame, ...settled, indices: readyFrame.indices, uvs: readyFrame.uvs, seamEdges: readyFrame.seamEdges, sewingThreadEdges: readyFrame.sewingThreadEdges, lockedSeamPairs: readyFrame.lockedSeamPairs, panels: readyFrame.panels, outwardDirs: readyFrame.outwardDirs, featureAnchors: readyFrame.featureAnchors };
        }
      }
      const nProj = renderer.projectClothOutsideAvatarSurface(
        readyFrame.positions,
        collisionClearanceMRef.current,
        activeIndicesRef.current,
        activeOutwardDirsRef.current,
        false,
        activeLockedSeamPairsRef.current,
        readyFrame.panels
      );
      if (nProj > 0) {
        lastCorrectedPositionsRef.current = new Float32Array(readyFrame.positions);
      }
    }

    if (activeRevisionRef.current !== revId) return;
    latestPositionsRef.current = readyFrame.positions;
    setLatestFrame(readyFrame);
    setMetrics(readyFrame.metrics);
    if (readyFrame.panels) {
      setPanels(readyFrame.panels);
    }

    if (renderer) {
      renderer.updateAvatarMeasurements(effectiveMeasurementsRef.current, poseId, avatarStyle);
      renderer.setGarmentLayerStyles?.(initLayerStyles);
      renderer.updateGarmentMesh(readyFrame, selectedFabric, appearanceRef.current);
      renderer.setPins(pins);
      renderer.setTacks(tacks, readyFrame.positions);
      renderer.setTrims(trims, readyFrame.positions, readyFrame.normals);
      renderer.setTapeMeasures(tapeMeasures, readyFrame.positions);
      renderer.setChalkStrokes(chalkStrokes, readyFrame.positions);
      renderer.setCinchBelts(cinchBelts, effectiveMeasurementsRef.current);
      renderer.setWindVisual(wind);
    }

    // If Play / Walk is currently active, immediately resume stepping the newly initialized garment
    if (isRunningRef.current && !stepInFlightRef.current) {
      lastStepTimestampRef.current = performance.now();
      window.requestAnimationFrame(() => scheduleNextStepRef.current());
    }
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    poseId,
    selectedFabric,
    workspaceBundle.pieces,
    meshSource,
    proposalSummary?.summary.totalActiveOps,
    particleDistanceMm,
    physicsOverride,
    construction,
    wind,
    strengthenActive,
    frozenActive,
    arrangedExploded,
    walkCycleActive,
    pins,
    tacks,
    trims,
    tapeMeasures,
    avatarStyle
  ]);

  useEffect(() => {
    if (
      skipNextArchetypeReinitRef.current !== null &&
      skipNextArchetypeReinitRef.current === construction.archetype
    ) {
      skipNextArchetypeReinitRef.current = null;
      return;
    }
    void initializeSolverForCurrentState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    baseMeasSig,
    constructionGeoSig,
    poseId,
    meshSource,
    particleDistanceMm,
    workspaceBundle.pieces.length
  ]);

  const setSelectedFabricId = useCallback(
    (fabricId: string) => {
      const next =
        getSimulationFabricById(fabricId) ??
        EXTENDED_SIMULATION_FABRICS.find(f => f.id === fabricId);
      if (!next) return;
      setSelectedFabricIdState(next.id);
      const seamRec = resolveFabricSeamRecommendation(next);
      const nextOv: FabricPhysicsOverride = buildFabricNativeOverride(next, {
        collisionThicknessMm: physicsOverride.collisionThicknessMm,
        globalSeamStrength: seamRec.globalSeamStrength,
        topstitchHex: seamRec.topstitchHex,
        colorwayHex: null,
        printFinish: 'solid'
      });
      setPhysicsOverride(nextOv);

      const curLayers = equippedGarmentsRef.current;
      const targetId =
        selectedGarmentInstanceIdRef.current ??
        curLayers[curLayers.length - 1]?.instanceId ??
        null;

      if (targetId && curLayers.length > 0) {
        const nextLayers = curLayers.map(layer =>
          layer.instanceId === targetId
            ? {
                ...layer,
                fabricId: next.id,
                colorHex: undefined,
                printFinish: 'solid' as const,
                topstitchHex: seamRec.topstitchHex,
                physicsOverride: nextOv
              }
            : layer
        );
        equippedGarmentsRef.current = nextLayers;
        setEquippedGarmentsState(nextLayers);
        const { physicsSpecs, renderStyles } = buildLayerPhysicsAndRenderStyles(
          nextLayers,
          next,
          nextOv
        );
        solverRef.current?.setGarmentLayerPhysics?.(physicsSpecs);
        if (nextLayers.length === 1) {
          solverRef.current?.updateFabric(next, nextOv);
        }
        rendererRef.current?.setGarmentLayerStyles?.(renderStyles);
        const curFrame = latestFrameRef.current;
        if (rendererRef.current && curFrame) {
          rendererRef.current.updateGarmentMesh(curFrame, next, {
            ...appearanceRef.current,
            colorwayHex: null,
            printFinish: 'solid',
            topstitchHex: seamRec.topstitchHex,
            thicknessMm: next.thicknessMm
          });
        }
        // Adapt 2D seam recommendations when editing a solo garment
        if (nextLayers.length === 1) {
          const { doc: adaptedDoc } = applyFabricSeamProfile(pattern2DDocumentRef.current, next);
          if (adaptedDoc !== pattern2DDocumentRef.current) {
            pattern2DDocumentRef.current = adaptedDoc;
            setPattern2DDocumentState(adaptedDoc);
            if (solverRef.current && (!construction.modularDesign?.enabled || pattern2DCustomEditedRef.current)) {
              const myRev = ++revisionCounterRef.current;
              activeRevisionRef.current = myRev;
              void solverRef.current.setPattern2DDocument(adaptedDoc, arrangedExploded, myRev).then(frame => {
                if (!frame || activeRevisionRef.current !== myRev) return;
                latestPositionsRef.current = frame.positions;
                setLatestFrame(frame);
                setMetrics(frame.metrics);
                if (rendererRef.current) {
                  rendererRef.current.setGarmentLayerStyles?.(renderStyles);
                  rendererRef.current.updateGarmentMesh(frame, next, {
                    ...appearanceRef.current,
                    colorwayHex: null,
                    printFinish: 'solid',
                    topstitchHex: seamRec.topstitchHex,
                    thicknessMm: next.thicknessMm
                  });
                }
              });
            }
          }
        }
        return;
      }

      solverRef.current?.updateFabric(next, nextOv);
      const curFrame = latestFrameRef.current;
      if (rendererRef.current && curFrame) {
        rendererRef.current.updateGarmentMesh(curFrame, next, {
          ...appearanceRef.current,
          colorwayHex: null,
          printFinish: 'solid',
          topstitchHex: seamRec.topstitchHex,
          thicknessMm: next.thicknessMm
        });
      }
    },
    [
      arrangedExploded,
      buildLayerPhysicsAndRenderStyles,
      construction.modularDesign?.enabled,
      physicsOverride.collisionThicknessMm,
      setLatestFrame,
      setPattern2DDocumentState
    ]
  );

  const updatePhysicsOverride = useCallback(
    (patch: Partial<FabricPhysicsOverride>) => {
      setPhysicsOverride(prev => {
        const next = { ...prev, ...patch };
        const curLayers = equippedGarmentsRef.current;
        const targetId =
          selectedGarmentInstanceIdRef.current ??
          curLayers[curLayers.length - 1]?.instanceId ??
          null;

        if (targetId && curLayers.length > 0) {
          const nextLayers = curLayers.map(layer =>
            layer.instanceId === targetId
              ? {
                  ...layer,
                  colorHex:
                    patch.colorwayHex !== undefined
                      ? (patch.colorwayHex ?? undefined)
                      : layer.colorHex,
                  printFinish: patch.printFinish ?? layer.printFinish,
                  topstitchHex: patch.topstitchHex ?? layer.topstitchHex,
                  physicsOverride: {
                    ...(layer.physicsOverride ?? prev),
                    ...patch
                  }
                }
              : layer
          );
          equippedGarmentsRef.current = nextLayers;
          setEquippedGarmentsState(nextLayers);
          const { physicsSpecs, renderStyles } = buildLayerPhysicsAndRenderStyles(
            nextLayers,
            selectedFabric,
            next
          );
          solverRef.current?.setGarmentLayerPhysics?.(physicsSpecs);
          if (nextLayers.length === 1 || patch.collisionThicknessMm !== undefined) {
            solverRef.current?.updateFabric(selectedFabric, next);
          }
          rendererRef.current?.setGarmentLayerStyles?.(renderStyles);
        } else {
          solverRef.current?.updateFabric(selectedFabric, next);
        }

        const curFrame = latestFrameRef.current;
        if (rendererRef.current && curFrame) {
          rendererRef.current.updateGarmentMesh(curFrame, selectedFabric, {
            ...appearanceRef.current,
            colorwayHex: next.colorwayHex,
            printFinish: next.printFinish,
            topstitchHex: next.topstitchHex,
            thicknessMm: next.thicknessMm
          });
        }
        return next;
      });
    },
    [buildLayerPhysicsAndRenderStyles, selectedFabric]
  );

  const resetPhysicsOverride = useCallback(() => {
    const seamRec = resolveFabricSeamRecommendation(selectedFabric);
    const fresh: FabricPhysicsOverride = buildFabricNativeOverride(selectedFabric, {
      globalSeamStrength: seamRec.globalSeamStrength,
      topstitchHex: seamRec.topstitchHex,
      colorwayHex: null,
      printFinish: 'solid'
    });
    setPhysicsOverride(fresh);
    const curLayers = equippedGarmentsRef.current;
    const targetId =
      selectedGarmentInstanceIdRef.current ?? curLayers[curLayers.length - 1]?.instanceId ?? null;
    if (targetId && curLayers.length > 0) {
      const nextLayers = curLayers.map(layer =>
        layer.instanceId === targetId
          ? {
              ...layer,
              colorHex: undefined,
              printFinish: 'solid' as const,
              topstitchHex: fresh.topstitchHex,
              physicsOverride: fresh
            }
          : layer
      );
      equippedGarmentsRef.current = nextLayers;
      setEquippedGarmentsState(nextLayers);
      const { physicsSpecs, renderStyles } = buildLayerPhysicsAndRenderStyles(
        nextLayers,
        selectedFabric,
        fresh
      );
      solverRef.current?.setGarmentLayerPhysics?.(physicsSpecs);
      rendererRef.current?.setGarmentLayerStyles?.(renderStyles);
    } else {
      solverRef.current?.updateFabric(selectedFabric, fresh);
    }
    const curFrame = latestFrameRef.current;
    if (rendererRef.current && curFrame) {
      rendererRef.current.updateGarmentMesh(curFrame, selectedFabric, {
        ...appearanceRef.current,
        colorwayHex: null,
        printFinish: 'solid',
        topstitchHex: fresh.topstitchHex,
        thicknessMm: fresh.thicknessMm
      });
    }
  }, [buildLayerPhysicsAndRenderStyles, selectedFabric]);

  const updateConstruction = useCallback((patch: Partial<GarmentConstructionOverride>) => {
    setConstruction(prev => {
      const next = { ...prev, ...patch };
      if (patch.archetype !== undefined && patch.archetype !== prev.archetype) {
        setArrangedExploded(false);
      }
      solverRef.current?.updateConstruction(next);
      return next;
    });
  }, []);

  const updateModularDesign = useCallback((patch: Partial<GarmentModularDesign>) => {
    setConstruction(prev => {
      const curMod = prev.modularDesign ?? DEFAULT_GARMENT_MODULAR_DESIGN;
      const nextMod: GarmentModularDesign = {
        ...curMod,
        ...patch,
        enabled: patch.enabled ?? true
      };
      const next: GarmentConstructionOverride = {
        ...prev,
        modularDesign: nextMod
      };
      setArrangedExploded(false);
      solverRef.current?.updateConstruction(next);
      return next;
    });
  }, []);

  const resetModularDesign = useCallback(() => {
    setConstruction(prev => {
      const next: GarmentConstructionOverride = {
        ...prev,
        modularDesign: { ...DEFAULT_GARMENT_MODULAR_DESIGN }
      };
      solverRef.current?.updateConstruction(next);
      return next;
    });
  }, []);

  const resetConstruction = useCallback(() => {
    const fresh = { ...DEFAULT_GARMENT_CONSTRUCTION };
    setConstruction(fresh);
    solverRef.current?.updateConstruction(fresh);
  }, []);

  const scheduleNextStep = useCallback(() => {
    if (!isRunningRef.current || stepInFlightRef.current || meshRebuildInFlightRef.current) return;
    const solver = solverRef.current;
    if (!solver) return;

    const revId = activeRevisionRef.current;
    const settings = simulationSettingsRef.current;
    stepInFlightRef.current = true;
    const now = performance.now();
    const rawElapsedMs =
      lastStepTimestampRef.current > 0 ? now - lastStepTimestampRef.current : 16.67;
    const dtSec = resolveLockstepSyncState({
      simLockstepActive: settings.lockstepAvatarSync,
      riggedAvatarActive: riggedAvatarPresetRef.current !== 'dress-form',
      avatarMotionPlaying: true,
      turntableEnabled: false,
      rawElapsedMs
    }).stepDtSec;
    lastStepTimestampRef.current = now;

    // ZERO-LAG LOCKSTEP SYNC: advance rigged avatar by exact dtSec BEFORE extracting
    // BVH skin contacts & capsules so avatar(t+dt) and cloth(t+dt) match on the exact same frame!
    const activeRenderer = rendererRef.current;
    const isRigged = riggedAvatarPresetRef.current !== 'dress-form';
    if (activeRenderer && isRigged && settings.lockstepAvatarSync) {
      activeRenderer.advanceAvatarForSimStep(dtSec);
    }

    const bvhPolicy = resolveBvhStepPolicy(
      settings,
      bvhStepCounterRef.current++,
      adaptivePressureRef.current
    );

    // Stream calibrated tapered capsules, optional three-mesh-bvh surface contacts (stride-aware),
    // inertial pelvis frame delta, AND closed-loop BVH-corrected positions in ONE atomic STEP IPC!
    const rawSkel =
      activeRenderer?.getSkeletonColliderFrame(
        latestPositionsRef.current,
        activeOutwardDirsRef.current,
        bvhPolicy.skipSurfaceContacts
      ) ?? null;
    let skelFrame = rawSkel;
    if (rawSkel) {
      const synced = lastCorrectedPositionsRef.current;
      lastCorrectedPositionsRef.current = null;
      const shouldReuse = bvhPolicy.reuseSurfaceContacts && !rawSkel.surfaceContacts;
      if (synced || shouldReuse) {
        skelFrame = {
          ...rawSkel,
          ...(synced ? { syncedPositions: synced } : {}),
          ...(shouldReuse ? { reuseSurfaceContacts: true } : {})
        };
      }
    }

    const stepDispatchMs = performance.now();
    void solver.step(revId, dtSec, skelFrame).then(frame => {
      stepInFlightRef.current = false;
      if (!frame || activeRevisionRef.current !== revId) {
        if (isRunningRef.current && !stepInFlightRef.current && !meshRebuildInFlightRef.current) {
          window.requestAnimationFrame(() => scheduleNextStepRef.current());
        }
        return;
      }

      if (frame.indices) {
        activeIndicesRef.current = frame.indices;
      }
      if (frame.outwardDirs) {
        activeOutwardDirsRef.current = frame.outwardDirs;
      }
      if (frame.lockedSeamPairs) {
        activeLockedSeamPairsRef.current = frame.lockedSeamPairs;
      }
      const renderer = rendererRef.current;
      if (renderer && isRigged && bvhPolicy.runPostStepProjection) {
        const nProj = renderer.projectClothOutsideAvatarSurface(
          frame.positions,
          collisionClearanceMRef.current,
          activeIndicesRef.current,
          activeOutwardDirsRef.current,
          bvhPolicy.fastProjectionMode,
          activeLockedSeamPairsRef.current,
          frame.panels ?? latestFrameRef.current?.panels
        );
        if (nProj > 0) {
          lastCorrectedPositionsRef.current = new Float32Array(frame.positions);
        }
      }
      latestPositionsRef.current = frame.positions;
      latestFrameRef.current = frame;

      const tDone = performance.now();
      frameSamplesRef.current.push(tDone);
      while (frameSamplesRef.current.length > 0 && tDone - frameSamplesRef.current[0] > 1000) {
        frameSamplesRef.current.shift();
      }
      // Throttle React HUD state updates to ~6Hz instead of 60Hz to eliminate root-context re-render stalls!
      if (tDone - lastHudMetricsSyncMsRef.current >= 160) {
        lastHudMetricsSyncMsRef.current = tDone;
        const rolling = computeRollingFps(frameSamplesRef.current, tDone, 1000).fps;
        setSimFps(rolling);
        setMetrics(frame.metrics);

        // Adaptive FPS Guard: gently trims effective worker substeps if enabled and rolling FPS drops < 28
        const curSettings = simulationSettingsRef.current;
        const baseParams = solverParamsRef.current;
        const adapt = computeAdaptiveSolverAdjustment({
          adaptiveEnabled: curSettings.adaptiveFpsBoost,
          rollingFps: rolling,
          baseSubsteps: baseParams.substeps
        });
        if (adapt.pressureActive !== adaptivePressureRef.current) {
          adaptivePressureRef.current = adapt.pressureActive;
          setAdaptiveBoostActive(adapt.pressureActive);
        }
        const desiredEff = adapt.pressureActive ? adapt.effectiveSubsteps : null;
        if (desiredEff !== adaptiveEffectiveSubstepsRef.current) {
          adaptiveEffectiveSubstepsRef.current = desiredEff;
          solverRef.current?.setSolverParams(
            desiredEff !== null ? { ...baseParams, substeps: desiredEff } : baseParams
          );
        }
      }

      if (renderer) {
        renderer.updateGarmentMesh(frame, selectedFabricRef.current, appearanceRef.current);
        if (isRunningRef.current) {
          if (renderer.capabilities.isSoftwareGl) {
            renderer.afterDraw(() => {
              scheduleNextStepRef.current();
            });
          } else {
            // Strict vsync lockstep: keeps avatar stride & XPBD cloth substeps synchronized with smooth dtSec!
            window.requestAnimationFrame(() => {
              scheduleNextStepRef.current();
            });
          }
        }
      } else if (isRunningRef.current) {
        window.requestAnimationFrame(() => scheduleNextStepRef.current());
      }
    });
  }, []);

  const setIsRunning = useCallback(
    (running: boolean) => {
      if (running) {
        if (bakeStatusRef.current === 'baking') {
          bakeRunIdRef.current += 1;
          bakeStatusRef.current =
            bakeCacheRef.current.getFrameCount() >= 2 ? 'ready' : 'idle';
          setBakeSummary(
            bakeCacheRef.current.getSummary(
              bakeStatusRef.current,
              bakeSettingsRef.current.frameCount
            )
          );
        }
        if (bakePlaybackPlayingRef.current) {
          stopBakePlaybackLoop();
        }
      }
      isRunningRef.current = running;
      setIsRunningState(running);
      // Keep the avatar strictly motionless when paused or until the user explicitly activates Idle/Walk/another clip.
      rendererRef.current?.setAvatarMotionPlaying(running && avatarMotionPlayingRef.current);
      rendererRef.current?.setSimLockstepActive(
        running && avatarMotionPlayingRef.current && simulationSettingsRef.current.lockstepAvatarSync
      );
      if (running) {
        lastStepTimestampRef.current = performance.now();
        scheduleNextStep();
      } else {
        frameSamplesRef.current.length = 0;
        setSimFps(0);
        if (latestFrameRef.current) {
          setLatestFrameState(latestFrameRef.current);
          setMetrics(latestFrameRef.current.metrics);
        }
      }
    },
    [scheduleNextStep, stopBakePlaybackLoop]
  );

  const applyBakedSampleAtFloat = useCallback(
    (frameFloat: number, mode: BakePlaybackMode | boolean): number => {
      const sample = bakeCacheRef.current.sampleAtFrameFloat(frameFloat, mode);
      if (!sample) return 0;
      bakePlayheadFloatRef.current = mode === 'pingpong' ? frameFloat : sample.frameFloat;
      rendererRef.current?.applyBakedClothFrame(
        sample.positions,
        sample.normals,
        sample.avatarNormTime,
        sample.walkPhaseRad
      );
      if (sample.frameIndex !== bakeLastUiFrameRef.current) {
        bakeLastUiFrameRef.current = sample.frameIndex;
        setBakeCurrentFrame(sample.frameIndex);
      }
      return sample.frameFloat;
    },
    []
  );

  const setBakePlaybackPlaying = useCallback(
    (playing: boolean) => {
      if (bakeStatusRef.current !== 'ready' || bakeCacheRef.current.getFrameCount() < 2) {
        stopBakePlaybackLoop();
        return;
      }
      if (!playing) {
        stopBakePlaybackLoop();
        return;
      }
      // Pause live cloth solver so baked playback owns the viewport at locked 60 FPS
      if (isRunningRef.current) {
        isRunningRef.current = false;
        setIsRunningState(false);
      }
      rendererRef.current?.setSimLockstepActive(true);

      const maxIdx = bakeCacheRef.current.getFrameCount() - 1;
      if (bakePlaybackModeRef.current === 'once' && bakePlayheadFloatRef.current >= maxIdx - 0.01) {
        bakePlayheadFloatRef.current = 0;
      }

      if (bakePlaybackRafRef.current !== null) {
        window.cancelAnimationFrame(bakePlaybackRafRef.current);
      }
      bakePlaybackPlayingRef.current = true;
      setBakePlaybackPlayingState(true);
      bakeLastPlayMsRef.current = performance.now();

      const tick = (nowMs: number) => {
        if (!bakePlaybackPlayingRef.current || bakeStatusRef.current !== 'ready') {
          bakePlaybackRafRef.current = null;
          return;
        }
        const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - bakeLastPlayMsRef.current) / 1000));
        bakeLastPlayMsRef.current = nowMs;

        const cache = bakeCacheRef.current;
        const count = cache.getFrameCount();
        if (count < 2) {
          stopBakePlaybackLoop();
          return;
        }
        const mode = bakePlaybackModeRef.current;
        let nextFloat =
          bakePlayheadFloatRef.current + dtSec * cache.getFps() * bakePlaybackSpeedRef.current;
        if (mode === 'once' && nextFloat >= count - 1) {
          applyBakedSampleAtFloat(count - 1, 'once');
          stopBakePlaybackLoop();
          return;
        }
        if (mode === 'pingpong') {
          const period = Math.max(2, (count - 1) * 2);
          nextFloat = ((nextFloat % period) + period) % period;
        }
        applyBakedSampleAtFloat(nextFloat, mode);
        bakePlaybackRafRef.current = window.requestAnimationFrame(tick);
      };
      bakePlaybackRafRef.current = window.requestAnimationFrame(tick);
    },
    [applyBakedSampleAtFloat, stopBakePlaybackLoop]
  );

  const toggleBakePlayback = useCallback(() => {
    setBakePlaybackPlaying(!bakePlaybackPlayingRef.current);
  }, [setBakePlaybackPlaying]);

  const scrubBakeFrame = useCallback(
    (frameIndex: number) => {
      if (bakeStatusRef.current !== 'ready') return;
      stopBakePlaybackLoop();
      if (isRunningRef.current) {
        isRunningRef.current = false;
        setIsRunningState(false);
      }
      rendererRef.current?.setSimLockstepActive(true);
      applyBakedSampleAtFloat(frameIndex, 'once');
    },
    [applyBakedSampleAtFloat, stopBakePlaybackLoop]
  );

  const stepBakeFrame = useCallback(
    (delta: number) => {
      const count = bakeCacheRef.current.getFrameCount();
      if (bakeStatusRef.current !== 'ready' || count === 0) return;
      const cur = Math.round(bakePlayheadFloatRef.current);
      const next =
        bakePlaybackModeRef.current !== 'once'
          ? ((cur + delta) % count + count) % count
          : Math.max(0, Math.min(count - 1, cur + delta));
      scrubBakeFrame(next);
    },
    [scrubBakeFrame]
  );

  const jumpBakeFrame = useCallback(
    (edge: 'start' | 'end') => {
      const count = bakeCacheRef.current.getFrameCount();
      if (bakeStatusRef.current !== 'ready' || count === 0) return;
      scrubBakeFrame(edge === 'start' ? 0 : count - 1);
    },
    [scrubBakeFrame]
  );

  const setBakePlaybackSpeed = useCallback((speed: BakePlaybackSpeed) => {
    bakePlaybackSpeedRef.current = speed;
    setBakePlaybackSpeedState(speed);
  }, []);

  const setBakePlaybackMode = useCallback((mode: BakePlaybackMode) => {
    bakePlaybackModeRef.current = mode;
    bakePlaybackLoopRef.current = mode !== 'once';
    setBakePlaybackModeState(mode);
  }, []);

  const cycleBakePlaybackMode = useCallback(() => {
    const order: readonly BakePlaybackMode[] = ['loop', 'pingpong', 'once'];
    const curIdx = order.indexOf(bakePlaybackModeRef.current);
    const next = order[(curIdx + 1) % order.length];
    setBakePlaybackMode(next);
  }, [setBakePlaybackMode]);

  const toggleBakePlaybackLoop = useCallback(() => {
    setBakePlaybackMode(bakePlaybackModeRef.current === 'once' ? 'loop' : 'once');
  }, [setBakePlaybackMode]);

  const updateBakeSettings = useCallback((patch: Partial<BakeSettings>) => {
    setBakeSettingsState(prev => {
      const next = clampBakeSettings(patch, prev);
      bakeSettingsRef.current = next;
      if (bakeStatusRef.current === 'idle') {
        setBakeSummary(bakeCacheRef.current.getSummary('idle', next.frameCount));
      }
      return next;
    });
  }, []);

  const toggleBakeBar = useCallback(() => {
    setBakeBarOpen(prev => !prev);
  }, []);

  const cancelBakeSimulation = useCallback(() => {
    if (bakeStatusRef.current !== 'baking') return;
    bakeRunIdRef.current += 1;
    const recorded = bakeCacheRef.current.getFrameCount();
    if (recorded >= 10) {
      // Preserve partial bake cleanly so user can inspect or scrub what already baked
      bakeStatusRef.current = 'ready';
      setBakeSummary(
        bakeCacheRef.current.getSummary('ready', bakeSettingsRef.current.frameCount)
      );
      applyBakedSampleAtFloat(recorded - 1, false);
    } else {
      clearBakeCacheInternal(true);
    }
  }, [applyBakedSampleAtFloat, clearBakeCacheInternal]);

  const clearBakeCache = useCallback(() => {
    clearBakeCacheInternal(true);
  }, [clearBakeCacheInternal]);

  const startBakeSimulation = useCallback(
    (override?: Partial<BakeSettings>) => {
      const solver = solverRef.current;
      if (!solver) return;

      const effective = override
        ? clampBakeSettings(override, bakeSettingsRef.current)
        : bakeSettingsRef.current;
      if (override) {
        bakeSettingsRef.current = effective;
        setBakeSettingsState(effective);
      }

      // Stop live simulation & any active baked playback before offline bake begins
      if (isRunningRef.current) {
        isRunningRef.current = false;
        setIsRunningState(false);
      }
      stopBakePlaybackLoop();
      setBakeBarOpen(true);

      const myRunId = ++bakeRunIdRef.current;
      const revId = activeRevisionRef.current;
      const isRigged = riggedAvatarPresetRef.current !== 'dress-form';
      const dtSec = 1 / effective.fps;

      bakeStatusRef.current = 'baking';
      bakePlayheadFloatRef.current = 0;
      bakeLastUiFrameRef.current = -1;
      setBakeCurrentFrame(0);

      const cache = bakeCacheRef.current;
      cache.beginRecording({
        fps: effective.fps,
        avatarPresetId: riggedAvatarPresetRef.current,
        avatarMotionClip: avatarMotionClipRef.current,
        poseId: poseIdRef.current
      });
      setBakeSummary(cache.getSummary('baking', effective.frameCount));

      // Lock avatar to exact deterministic per-frame stepping during offline bake
      rendererRef.current?.setSimLockstepActive(true);

      // Temporarily elevate cloth solver to Maximum Couture precision during offline bake
      // (and restore user's live interactive solver params cleanly once baking finishes/cancels!)
      const useMaxQuality = effective.maxQualitySolver;
      const liveSolverParamsSnapshot = { ...solverParamsRef.current };
      if (useMaxQuality) {
        solver.setSolverParams(buildMaxQualityBakeSolverParams(liveSolverParamsSnapshot));
      }

      void (async () => {
        const yieldFrame = () =>
          new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));

        try {
          // Wait briefly if a live step was already in flight so worker frames stay ordered
          let waitGuard = 0;
          while (stepInFlightRef.current && waitGuard < 40) {
            if (bakeRunIdRef.current !== myRunId) return;
            await yieldFrame();
            waitGuard++;
          }

          const totalFrames = effective.frameCount;
          const startFrame = latestFrameRef.current;
          let recorded = 0;
          if (startFrame && startFrame.positions.length > 0) {
            const initNormT = rendererRef.current?.getAvatarMotionNormTime() ?? 0;
            recorded = cache.appendFrame(
              startFrame.positions,
              startFrame.normals,
              initNormT,
              startFrame.metrics.walkPhaseRad,
              0
            );
            setBakeCurrentFrame(0);
            setBakeSummary(cache.getSummary('baking', totalFrames));
          }

          let lastUiYieldMs = performance.now();
          const useFullBvh = effective.highFidelityBvh || useMaxQuality;

          for (let f = recorded; f < totalFrames; f++) {
            if (bakeRunIdRef.current !== myRunId || activeRevisionRef.current !== revId) {
              return;
            }
            const activeRenderer = rendererRef.current;
            const activeSolver = solverRef.current;
            if (!activeSolver) return;

            const normT =
              activeRenderer && isRigged ? activeRenderer.advanceAvatarForSimStep(dtSec) : 0;

            const skipSurfaceContacts = !useFullBvh && f % 2 === 1;
            const rawSkel =
              activeRenderer?.getSkeletonColliderFrame(
                latestPositionsRef.current,
                activeOutwardDirsRef.current,
                skipSurfaceContacts
              ) ?? null;

            let skelFrame = rawSkel;
            if (rawSkel) {
              const synced = lastCorrectedPositionsRef.current;
              lastCorrectedPositionsRef.current = null;
              if (synced || skipSurfaceContacts) {
                skelFrame = {
                  ...rawSkel,
                  ...(synced ? { syncedPositions: synced } : {}),
                  ...(skipSurfaceContacts ? { reuseSurfaceContacts: true } : {})
                };
              }
            }

            stepInFlightRef.current = true;
            const frame = await activeSolver.step(revId, dtSec, skelFrame);
            stepInFlightRef.current = false;

            if (bakeRunIdRef.current !== myRunId || activeRevisionRef.current !== revId || !frame) {
              return;
            }

            if (frame.indices) activeIndicesRef.current = frame.indices;
            if (frame.outwardDirs) activeOutwardDirsRef.current = frame.outwardDirs;
            if (frame.lockedSeamPairs) activeLockedSeamPairsRef.current = frame.lockedSeamPairs;

            if (activeRenderer && isRigged) {
              const nProj = activeRenderer.projectClothOutsideAvatarSurface(
                frame.positions,
                collisionClearanceMRef.current,
                activeIndicesRef.current,
                activeOutwardDirsRef.current,
                !useFullBvh,
                activeLockedSeamPairsRef.current,
                frame.panels ?? latestFrameRef.current?.panels
              );
              if (nProj > 0) {
                lastCorrectedPositionsRef.current = new Float32Array(frame.positions);
              }
            }

            latestPositionsRef.current = frame.positions;
            latestFrameRef.current = frame;

            try {
              cache.appendFrame(
                frame.positions,
                frame.normals,
                normT,
                frame.metrics.walkPhaseRad,
                frame.metrics.stepTimeMs
              );
            } catch {
              clearBakeCacheInternal(true);
              return;
            }

            const nowMs = performance.now();
            const shouldRefreshView = f === totalFrames - 1 || nowMs - lastUiYieldMs >= 45;
            if (shouldRefreshView) {
              lastUiYieldMs = nowMs;
              activeRenderer?.updateGarmentMesh(
                frame,
                selectedFabricRef.current,
                appearanceRef.current
              );
              setMetrics(frame.metrics);
              setBakeCurrentFrame(f);
              setBakeSummary(cache.getSummary('baking', totalFrames));
              await yieldFrame();
            }
          }

          if (bakeRunIdRef.current !== myRunId || activeRevisionRef.current !== revId) {
            return;
          }

          bakeStatusRef.current = 'ready';
          setBakeSummary(cache.getSummary('ready', totalFrames));
          applyBakedSampleAtFloat(0, true);
          setBakePlaybackPlaying(true);
        } finally {
          stepInFlightRef.current = false;
          if (useMaxQuality) {
            solverRef.current?.setSolverParams(solverParamsRef.current);
          }
        }
      })();
    },
    [
      applyBakedSampleAtFloat,
      clearBakeCacheInternal,
      setBakePlaybackPlaying,
      stopBakePlaybackLoop
    ]
  );

  const togglePlayPause = useCallback(() => {
    if (bakeStatusRef.current === 'ready') {
      toggleBakePlayback();
      return;
    }
    if (bakeStatusRef.current === 'baking') {
      return;
    }
    setIsRunning(!isRunningRef.current);
  }, [setIsRunning, toggleBakePlayback]);

  const explodePanelsToArrangement = useCallback(() => {
    const next = !arrangedExploded;
    setIsRunning(false);
    setArrangedExploded(next);
    if (next) {
      setSceneVisibility(prev => {
        const updated = { ...prev, showArrangementPoints: true };
        rendererRef.current?.setSceneVisibility(updated);
        return updated;
      });
    }
    void solverRef.current?.setArrangedExploded(next).then(frame => {
      if (!frame) return;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      if (frame.panels) setPanels(frame.panels);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric, {
        ...appearanceRef.current,
        arrangedExploded: next
      });
    });
  }, [arrangedExploded, selectedFabric, setIsRunning]);

  const triggerLiveSewPanels = useCallback(() => {
    if (!arrangedExploded) {
      // First explode into 4 panels, then immediately trigger live sewing!
      setArrangedExploded(true);
      void solverRef.current?.setArrangedExploded(true).then(frame => {
        if (frame) {
          setLatestFrame(frame);
          setMetrics(frame.metrics);
          rendererRef.current?.updateGarmentMesh(frame, selectedFabric, {
            ...appearanceRef.current,
            arrangedExploded: true
          });
        }
        solverRef.current?.triggerLiveSew();
        setIsRunning(true);
      });
      return;
    }
    solverRef.current?.triggerLiveSew();
    if (!isRunningRef.current) {
      setIsRunning(true);
    }
  }, [arrangedExploded, selectedFabric, setIsRunning]);

  const applyPattern2DDocumentToSolver = useCallback(
    async (doc: Pattern2DDocument, explode?: boolean) => {
      const solver = solverRef.current;
      if (!solver) return;
      if (bakeStatusRef.current !== 'idle') {
        clearBakeCacheInternal(false);
      }
      const nextExploded = explode !== undefined ? explode : arrangedExploded;
      if (explode !== undefined && explode !== arrangedExploded) {
        setArrangedExploded(explode);
      }
      if (explode) {
        setIsRunning(false);
        setSceneVisibility(prev => {
          const updated = { ...prev, showArrangementPoints: true };
          rendererRef.current?.setSceneVisibility(updated);
          return updated;
        });
      }

      // Increment unified monotonic revision BEFORE awaiting worker so any in-flight solver.step()
      // or superseded garment rebuild is discarded and can NEVER collide or resurrect stale cloth!
      const myRev = ++revisionCounterRef.current;
      activeRevisionRef.current = myRev;
      meshRebuildInFlightRef.current = true;

      try {
        if (doc.pieces.length === 0) {
          // Immediately wipe 3D cloth & hardware on the main thread so bare avatar appears in 1 frame
          latestPositionsRef.current = new Float32Array(0);
          lastCorrectedPositionsRef.current = null;
          activeIndicesRef.current = null;
          activeOutwardDirsRef.current = null;
          activeLockedSeamPairsRef.current = null;
          setPanels([]);
          setPins([]);
          setTrims([]);
          setTacks([]);
          setCinchBelts([]);
          rendererRef.current?.setPins([]);
          rendererRef.current?.setTrims([]);
          rendererRef.current?.setTacks([]);
          rendererRef.current?.setCinchBelts([]);
          const emptyFrame: SimulationFrameOutput = {
            revisionId: myRev,
            positions: new Float32Array(0),
            normals: new Float32Array(0),
            stressMap: new Float32Array(0),
            strainMap: new Float32Array(0),
            pressureMap: new Float32Array(0),
            easeMap: new Float32Array(0),
            panels: [],
            seamEdges: new Uint32Array(0),
            sewingThreadEdges: new Uint32Array(0),
            metrics: {
              ...DEFAULT_METRICS,
              vertexCount: 0,
              triangleCount: 0,
              activePinCount: 0
            }
          };
          setLatestFrame(emptyFrame);
          setMetrics(emptyFrame.metrics);
          rendererRef.current?.updateGarmentMesh(emptyFrame, selectedFabricRef.current, {
            ...appearanceRef.current,
            arrangedExploded: false
          });
        }

        const frame = await solver.setPattern2DDocument(doc, nextExploded, myRev);
        if (!frame || activeRevisionRef.current !== myRev) return;

        const { physicsSpecs, renderStyles } = buildLayerPhysicsAndRenderStyles(
          equippedGarmentsRef.current,
          selectedFabricRef.current,
          physicsOverride
        );
        solver.setGarmentLayerPhysics?.(physicsSpecs);

        let readyFrame = frame;
        if (readyFrame.indices) {
          activeIndicesRef.current = readyFrame.indices;
        }
        if (readyFrame.outwardDirs) {
          activeOutwardDirsRef.current = readyFrame.outwardDirs;
        }
        if (readyFrame.lockedSeamPairs) {
          activeLockedSeamPairsRef.current = readyFrame.lockedSeamPairs;
        }
        lastCorrectedPositionsRef.current = null;
        bvhStepCounterRef.current = 0;

        const renderer = rendererRef.current;
        if (
          renderer &&
          readyFrame.positions.length > 0 &&
          riggedAvatarPresetRef.current !== 'dress-form' &&
          !nextExploded
        ) {
          // Stage 1: LBS-align the freshly compiled garment to the EXACT current live avatar pose
          // (without pre-alignment surfaceContacts, which could query stale rest/opposite-stride limbs!).
          const poseOnlySkel = renderer.getSkeletonColliderFrame(null, null, true);
          if (poseOnlySkel && activeRevisionRef.current === myRev) {
            solver.setSkeletonColliders(poseOnlySkel);
            const aligned = await solver.runAutoFitSettle(1);
            if (activeRevisionRef.current !== myRev) return;
            if (aligned) {
              readyFrame = {
                ...readyFrame,
                ...aligned,
                indices: readyFrame.indices,
                uvs: readyFrame.uvs,
                seamEdges: readyFrame.seamEdges,
                sewingThreadEdges: readyFrame.sewingThreadEdges,
                panels: readyFrame.panels,
                outwardDirs: readyFrame.outwardDirs,
                featureAnchors: readyFrame.featureAnchors
              };
            }
          }
          // Stage 2: Now that vertices live on the exact moving limbs, extract accurate BVH contacts & settle!
          renderer.primeConformalContext(
            readyFrame.panels,
            selectedFabricRef.current,
            activeIndicesRef.current,
            activeLockedSeamPairsRef.current,
            renderStyles
          );
          const bvhSkelFrame = renderer.getSkeletonColliderFrame(
            readyFrame.positions,
            activeOutwardDirsRef.current,
            false
          );
          if (bvhSkelFrame && activeRevisionRef.current === myRev) {
            solver.setSkeletonColliders(bvhSkelFrame);
            const settled = await solver.runAutoFitSettle(2);
            if (activeRevisionRef.current !== myRev) return;
            if (settled) {
              readyFrame = {
                ...readyFrame,
                ...settled,
                indices: readyFrame.indices,
                uvs: readyFrame.uvs,
                seamEdges: readyFrame.seamEdges,
                sewingThreadEdges: readyFrame.sewingThreadEdges,
                panels: readyFrame.panels,
                outwardDirs: readyFrame.outwardDirs,
                featureAnchors: readyFrame.featureAnchors
              };
            }
          }
          const nProj = renderer.projectClothOutsideAvatarSurface(
            readyFrame.positions,
            collisionClearanceMRef.current,
            activeIndicesRef.current,
            activeOutwardDirsRef.current,
            false,
            readyFrame.lockedSeamPairs ?? activeLockedSeamPairsRef.current,
            readyFrame.panels
          );
          if (nProj > 0) {
            lastCorrectedPositionsRef.current = new Float32Array(readyFrame.positions);
          }
        }

        if (activeRevisionRef.current !== myRev) return;
        latestPositionsRef.current = readyFrame.positions;
        setLatestFrame(readyFrame);
        setMetrics(readyFrame.metrics);
        if (readyFrame.panels) {
          setPanels(readyFrame.panels);
        }
        if (renderer) {
          renderer.setGarmentLayerStyles?.(renderStyles);
          renderer.updateGarmentMesh(readyFrame, selectedFabricRef.current, {
            ...appearanceRef.current,
            arrangedExploded: nextExploded
          });
        }
      } finally {
        if (activeRevisionRef.current === myRev) {
          meshRebuildInFlightRef.current = false;
          if (isRunningRef.current && !stepInFlightRef.current) {
            window.requestAnimationFrame(() => scheduleNextStepRef.current());
          }
        }
      }
    },
    [
      arrangedExploded,
      buildLayerPhysicsAndRenderStyles,
      clearBakeCacheInternal,
      physicsOverride,
      setIsRunning,
      setLatestFrame
    ]
  );

  const syncPattern2DTo3D = useCallback(
    async (explode?: boolean) => {
      if (pattern2DSyncTimerRef.current !== null) {
        window.clearTimeout(pattern2DSyncTimerRef.current);
        pattern2DSyncTimerRef.current = null;
      }
      pattern2DCustomEditedRef.current = true;
      setPattern2DCustomEdited(true);
      await applyPattern2DDocumentToSolver(pattern2DDocumentRef.current, explode);
    },
    [applyPattern2DDocumentToSolver]
  );

  const selectGarmentLayer = useCallback((instanceId: string) => {
    const layer = equippedGarmentsRef.current.find(g => g.instanceId === instanceId);
    if (!layer) return;
    selectedGarmentInstanceIdRef.current = instanceId;
    setSelectedGarmentInstanceIdState(instanceId);
    const layerMeta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === layer.archetypeId);
    const layerFabric =
      (layer.fabricId ? getSimulationFabricById(layer.fabricId) : undefined) ??
      (layerMeta?.defaultFabricId
        ? getSimulationFabricById(layerMeta.defaultFabricId)
        : undefined) ??
      (UNDERWEAR_ARCHETYPES.has(layer.archetypeId)
        ? getSimulationFabricById(FSSE_BRALETTE_BODY_FABRIC_ID) ??
          getSimulationFabricById('rib-knit-2x2') ??
          selectedFabricRef.current
        : selectedFabricRef.current);
    setSelectedFabricIdState(layerFabric.id);
    const seamRec = resolveFabricSeamRecommendation(layerFabric);
    const syncedOv: FabricPhysicsOverride = layer.physicsOverride
      ? {
          ...buildFabricNativeOverride(layerFabric),
          ...layer.physicsOverride,
          colorwayHex: layer.colorHex ?? layer.physicsOverride.colorwayHex ?? null,
          printFinish: layer.printFinish ?? layer.physicsOverride.printFinish ?? 'solid',
          topstitchHex: layer.topstitchHex ?? layer.physicsOverride.topstitchHex ?? seamRec.topstitchHex
        }
      : buildFabricNativeOverride(layerFabric, {
          globalSeamStrength: seamRec.globalSeamStrength,
          topstitchHex: layer.topstitchHex ?? seamRec.topstitchHex,
          colorwayHex: layer.colorHex ?? null,
          printFinish: layer.printFinish ?? 'solid'
        });
    setPhysicsOverride(syncedOv);
  }, []);

  const commitEquippedLayers = useCallback(
    (
      nextLayers: readonly EquippedGarmentLayer[],
      historyLabel: string,
      focusInstanceId?: string | null
    ) => {
      const normalized = nextLayers.map((layer, idx) => {
        const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === layer.archetypeId);
        const defaultFabId =
          meta?.defaultFabricId ??
          (UNDERWEAR_ARCHETYPES.has(layer.archetypeId)
            ? 'rib-knit-2x2'
            : selectedFabricRef.current.id);
        const resolvedFabId = layer.fabricId ?? defaultFabId;
        return {
          ...layer,
          layerIndex: Number.isFinite(layer.layerIndex) ? layer.layerIndex : idx,
          fabricId: resolvedFabId,
          topstitchHex:
            layer.topstitchHex ?? (resolvedFabId.includes('denim') ? '#C87D32' : undefined),
          printFinish: layer.printFinish ?? meta?.defaultPrintFinish,
          visible: layer.visible ?? true,
          frozen: layer.frozen ?? false,
          opacityScale:
            layer.opacityScale ?? (HOSIERY_ARCHETYPES.has(layer.archetypeId) ? 0.72 : 1)
        };
      });
      equippedGarmentsRef.current = normalized;
      setEquippedGarmentsState(normalized);

      const curSel = focusInstanceId ?? selectedGarmentInstanceIdRef.current;
      const validSel =
        curSel && normalized.some(l => l.instanceId === curSel)
          ? curSel
          : (normalized[normalized.length - 1]?.instanceId ?? null);
      selectedGarmentInstanceIdRef.current = validSel;
      setSelectedGarmentInstanceIdState(validSel);

      const primary = normalized.find(l => l.instanceId === validSel) ?? normalized[normalized.length - 1];
      if (primary) {
        if (primary.archetypeId !== construction.archetype) {
          // Suppress redundant constructionGeoSig -> initializeSolverForCurrentState re-init
          // because commitEquippedLayers directly compiles & applies `doc` below!
          skipNextArchetypeReinitRef.current = primary.archetypeId;
          setConstruction(prev => ({ ...prev, archetype: primary.archetypeId }));
        }
        if (primary.fabricId) {
          const matchedFab = getSimulationFabricById(primary.fabricId);
          if (matchedFab) {
            selectedFabricRef.current = matchedFab;
            setSelectedFabricIdState(matchedFab.id);
          }
        }
      }
      const measForDraft = latestFittedMeasurementsRef.current ?? effectiveMeasurementsRef.current;
      const doc = buildDocumentForLayers(normalized, measForDraft, construction);
      pattern2DDocumentRef.current = doc;
      pattern2DCustomEditedRef.current = true;
      setPattern2DDocumentState(doc, { push: true, label: historyLabel });
      setPattern2DCustomEdited(true);
      setPattern2DSelection({ kind: 'none' });
      void applyPattern2DDocumentToSolver(doc);
    },
    [applyPattern2DDocumentToSolver, buildDocumentForLayers, construction, setPattern2DDocumentState]
  );

  const updateGarmentLayer = useCallback(
    (instanceId: string, patch: Partial<EquippedGarmentLayer>) => {
      const cur = equippedGarmentsRef.current;
      const existing = cur.find(g => g.instanceId === instanceId);
      if (!existing) return;
      const nextLayers = cur.map(g =>
        g.instanceId === instanceId
          ? {
              ...g,
              ...patch,
              construction:
                patch.construction !== undefined
                  ? { ...(g.construction ?? {}), ...patch.construction }
                  : g.construction,
              physicsOverride:
                patch.physicsOverride !== undefined
                  ? { ...(g.physicsOverride ?? {}), ...patch.physicsOverride }
                  : g.physicsOverride
            }
          : g
      );
      const geoChanged =
        patch.layerIndex !== undefined ||
        (patch.construction !== undefined &&
          (patch.construction.fitEaseCm !== undefined ||
            patch.construction.hemDeltaCm !== undefined ||
            patch.construction.flareScale !== undefined ||
            patch.construction.pleatDepth !== undefined));
      if (geoChanged) {
        const sorted = [...nextLayers].sort((a, b) => a.layerIndex - b.layerIndex);
        commitEquippedLayers(sorted, `Update ${existing.label}`, instanceId);
        return;
      }
      equippedGarmentsRef.current = nextLayers;
      setEquippedGarmentsState(nextLayers);
      syncGarmentLayersToRuntime(nextLayers);
    },
    [commitEquippedLayers, syncGarmentLayersToRuntime]
  );

  const moveGarmentLayerOrder = useCallback(
    (instanceId: string, delta: -1 | 1) => {
      const sorted = [...equippedGarmentsRef.current].sort((a, b) => a.layerIndex - b.layerIndex);
      const idx = sorted.findIndex(g => g.instanceId === instanceId);
      const swapIdx = idx + delta;
      if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;
      const copy = [...sorted];
      const tmp = copy[idx];
      copy[idx] = copy[swapIdx];
      copy[swapIdx] = tmp;
      const reindexed = copy.map((g, i) => ({ ...g, layerIndex: i }));
      commitEquippedLayers(reindexed, `Reorder ${tmp.label}`, instanceId);
      flashStudioNotice(`Moved ${tmp.label} to Layer L${swapIdx}`);
    },
    [commitEquippedLayers, flashStudioNotice]
  );

  const toggleGarmentLayerVisibility = useCallback(
    (instanceId: string) => {
      const layer = equippedGarmentsRef.current.find(g => g.instanceId === instanceId);
      if (!layer) return;
      const nextVis = layer.visible === false;
      updateGarmentLayer(instanceId, { visible: nextVis });
      flashStudioNotice(`${nextVis ? 'Shown' : 'Hidden'}: ${layer.label}`);
    },
    [flashStudioNotice, updateGarmentLayer]
  );

  const toggleGarmentLayerFrozen = useCallback(
    (instanceId: string) => {
      const layer = equippedGarmentsRef.current.find(g => g.instanceId === instanceId);
      if (!layer) return;
      const nextFrozen = !layer.frozen;
      updateGarmentLayer(instanceId, { frozen: nextFrozen });
      flashStudioNotice(`${nextFrozen ? 'Frozen' : 'Unfrozen'}: ${layer.label}`);
    },
    [flashStudioNotice, updateGarmentLayer]
  );

  const equipOutfitPreset = useCallback(
    (presetId: string) => {
      const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === presetId);
      if (!preset) return;
      commitEquippedLayers(preset.layers, preset.label);
      flashStudioNotice(`Equipped ${preset.label} (${preset.layers.length} layers)`);
    },
    [commitEquippedLayers, flashStudioNotice]
  );

  const addGarmentLayer = useCallback(
    (archetypeId: Exclude<GarmentArchetypeId, 'auto'>) => {
      const cur = equippedGarmentsRef.current;
      const desiredLayer = inferDefaultLayerIndex(archetypeId);
      const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === archetypeId);
      const isHosiery = HOSIERY_ARCHETYPES.has(archetypeId);
      // If adding underwear, replace existing L0 underwear cleanly; if adding hosiery, replace existing hosiery while keeping lingerie/underwear!
      const filtered = UNDERWEAR_ARCHETYPES.has(archetypeId)
        ? cur.filter(g => !UNDERWEAR_ARCHETYPES.has(g.archetypeId))
        : isHosiery
          ? cur.filter(g => !HOSIERY_ARCHETYPES.has(g.archetypeId))
          : cur;
      const usedLayers = new Set(filtered.map(g => g.layerIndex));
      let nextLayer = desiredLayer;
      if (!isHosiery) {
        while (usedLayers.has(nextLayer) && nextLayer < 4) {
          nextLayer++;
        }
      }
      const newLayer: EquippedGarmentLayer = {
        instanceId: `g-${archetypeId}-${Date.now().toString(36).slice(-4)}`,
        archetypeId,
        label: getArchetypeShortLabel(archetypeId),
        layerIndex: nextLayer,
        fabricId: meta?.defaultFabricId,
        colorHex:
          meta?.defaultColorHex ??
          (isHosiery ? '#0D0C14' : UNDERWEAR_ARCHETYPES.has(archetypeId) ? '#181420' : undefined),
        opacityScale: isHosiery ? 0.90 : undefined
      };
      const combined = [...filtered, newLayer].sort((a, b) => a.layerIndex - b.layerIndex);
      commitEquippedLayers(combined, `Add ${newLayer.label}`);
      flashStudioNotice(`Added L${newLayer.layerIndex} ${newLayer.label} (${combined.length} layers worn)`);
    },
    [commitEquippedLayers, flashStudioNotice]
  );

  const removeGarmentLayer = useCallback(
    (instanceId: string) => {
      const cur = equippedGarmentsRef.current;
      const remaining = cur.filter(g => g.instanceId !== instanceId);
      if (remaining.length === cur.length) return;
      commitEquippedLayers(
        remaining,
        remaining.length === 0 ? 'Remove All Garments (Bare Avatar)' : 'Remove Garment Layer'
      );
      flashStudioNotice(
        remaining.length === 0
          ? 'Bare avatar — all garments removed'
          : `Updated wardrobe (${remaining.length} ${remaining.length === 1 ? 'layer' : 'layers'})`
      );
    },
    [commitEquippedLayers, flashStudioNotice]
  );

  const clearAllGarments = useCallback(() => {
    // Always clear unconditionally (handles equipped layers, Simple Cloth, and custom 2D pieces alike!)
    setPins([]);
    setTrims([]);
    setTacks([]);
    setCinchBelts([]);
    solverRef.current?.setPins([]);
    solverRef.current?.setTacks([]);
    solverRef.current?.setCinchBelts([]);
    rendererRef.current?.setPins([]);
    rendererRef.current?.setTrims([]);
    rendererRef.current?.setTacks([]);
    rendererRef.current?.setCinchBelts([]);
    commitEquippedLayers([], 'Unwear All Garments (Bare Avatar)');
    flashStudioNotice('Bare avatar — all garments removed');
  }, [commitEquippedLayers, flashStudioNotice]);

  const wearGarmentArchetype = useCallback(
    (archetypeId: Exclude<GarmentArchetypeId, 'auto'>) => {
      const cur = equippedGarmentsRef.current;
      const alreadyWorn = cur.find(g => g.archetypeId === archetypeId);
      if (stackModeActiveRef.current) {
        if (alreadyWorn) {
          removeGarmentLayer(alreadyWorn.instanceId);
          return;
        }
        addGarmentLayer(archetypeId);
        return;
      }
      // Clicking an already-worn garment card toggles/unwears it cleanly so every garment is removable in 1 click!
      if (alreadyWorn) {
        removeGarmentLayer(alreadyWorn.instanceId);
        return;
      }
      const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === archetypeId);
      if (HOSIERY_ARCHETYPES.has(archetypeId)) {
        // Pair thigh-high stockings alongside existing lingerie/underwear/outer layers directly on Layer 0!
        const nonHosiery = cur.filter(g => !HOSIERY_ARCHETYPES.has(g.archetypeId));
        const stockLayer: EquippedGarmentLayer = {
          instanceId: 'g-stockings',
          archetypeId,
          label: getArchetypeShortLabel(archetypeId),
          layerIndex: 0,
          fabricId: meta?.defaultFabricId ?? 'sheer-hosiery',
          colorHex: meta?.defaultColorHex ?? '#0D0C14',
          opacityScale: 0.90
        };
        const nextLayers = [...nonHosiery, stockLayer].sort((a, b) => a.layerIndex - b.layerIndex);
        commitEquippedLayers(nextLayers, `Wear ${stockLayer.label}`);
        return;
      }
      if (UNDERWEAR_ARCHETYPES.has(archetypeId)) {
        // Replace or set underwear while preserving outer layers & stockings if any exist
        const otherLayers = cur.filter(g => !UNDERWEAR_ARCHETYPES.has(g.archetypeId));
        const uwLayer: EquippedGarmentLayer = {
          instanceId: 'g-uw',
          archetypeId,
          label: getArchetypeShortLabel(archetypeId),
          layerIndex: 0,
          fabricId: meta?.defaultFabricId,
          colorHex: meta?.defaultColorHex ?? '#2C2A32'
        };
        const nextLayers = otherLayers.length > 0 ? [uwLayer, ...otherLayers] : [uwLayer];
        commitEquippedLayers(nextLayers, `Wear ${uwLayer.label}`);
        return;
      }
      // Preserve Layer 0 underwear & stockings if currently worn so avatar stays tastefully layered
      const existingBase = cur.filter(
        g => UNDERWEAR_ARCHETYPES.has(g.archetypeId) || HOSIERY_ARCHETYPES.has(g.archetypeId)
      );
      const mainLayer: EquippedGarmentLayer = {
        instanceId: 'g-main',
        archetypeId,
        label: getArchetypeShortLabel(archetypeId),
        layerIndex: existingBase.length > 0 ? 1 : 0,
        fabricId: meta?.defaultFabricId
      };
      const nextLayers = existingBase.length > 0 ? [...existingBase, mainLayer] : [mainLayer];
      commitEquippedLayers(nextLayers, `Wear ${mainLayer.label}`);
    },
    [addGarmentLayer, commitEquippedLayers, removeGarmentLayer]
  );

  const beginPatternHistoryBatch = useCallback((label = 'Transform') => {
    setPatternHistory(prev => {
      const next = pushHistoryState(prev, prev.present.state, label);
      patternHistoryRef.current = next;
      return next;
    });
  }, []);

  const updatePattern2DDocument = useCallback(
    (
      updater: (prev: Pattern2DDocument) => Pattern2DDocument,
      options?: {
        readonly immediateSync?: boolean;
        readonly skipHistory?: boolean;
        readonly historyLabel?: string;
      }
    ) => {
      const next = updater(pattern2DDocumentRef.current);
      if (next === pattern2DDocumentRef.current) return;
      pattern2DDocumentRef.current = next;
      pattern2DCustomEditedRef.current = true;
      setPattern2DDocumentState(next, {
        push: !options?.skipHistory,
        label: options?.historyLabel ?? 'Pattern Edit'
      });
      setPattern2DCustomEdited(true);

      if (pattern2DAutoSyncRef.current || options?.immediateSync) {
        if (pattern2DSyncTimerRef.current !== null) {
          window.clearTimeout(pattern2DSyncTimerRef.current);
          pattern2DSyncTimerRef.current = null;
        }
        if (options?.immediateSync) {
          void applyPattern2DDocumentToSolver(next);
        } else {
          pattern2DSyncTimerRef.current = window.setTimeout(() => {
            pattern2DSyncTimerRef.current = null;
            void applyPattern2DDocumentToSolver(pattern2DDocumentRef.current);
          }, 95);
        }
      }
    },
    [applyPattern2DDocumentToSolver, setPattern2DDocumentState]
  );

  const undoPatternEdit = useCallback(() => {
    if (!canUndoHistory(patternHistoryRef.current)) return;
    const undone = undoHistoryState(patternHistoryRef.current);
    patternHistoryRef.current = undone;
    pattern2DDocumentRef.current = undone.present.state;
    setPatternHistory(undone);
    setPattern2DSelection({ kind: 'none' });
    flashStudioNotice(`Undo: ${undone.present.label}`);
    void applyPattern2DDocumentToSolver(undone.present.state);
  }, [applyPattern2DDocumentToSolver, flashStudioNotice]);

  const redoPatternEdit = useCallback(() => {
    if (!canRedoHistory(patternHistoryRef.current)) return;
    const redone = redoHistoryState(patternHistoryRef.current);
    patternHistoryRef.current = redone;
    pattern2DDocumentRef.current = redone.present.state;
    setPatternHistory(redone);
    setPattern2DSelection({ kind: 'none' });
    flashStudioNotice(`Redo: ${redone.present.label}`);
    void applyPattern2DDocumentToSolver(redone.present.state);
  }, [applyPattern2DDocumentToSolver, flashStudioNotice]);

  // Global Ctrl+Z / Cmd+Z & Ctrl+Shift+Z / Ctrl+Y Undo/Redo Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redoPatternEdit();
        } else {
          undoPatternEdit();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoPatternEdit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoPatternEdit, redoPatternEdit]);

  // Keep 3D Transform Gizmo synced to selected piece centroid when Move/Scale/Rotate 3D is active
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer?.setTransformGizmo3D) return;
    const gizmoMode =
      studioTool === 'move-3d'
        ? 'move'
        : studioTool === 'scale-3d'
          ? 'scale'
          : studioTool === 'rotate-3d'
            ? 'rotate'
            : 'off';
    if (gizmoMode === 'off') {
      renderer.setTransformGizmo3D('off', null);
      return;
    }
    const targetPieceId =
      selectedPieceId3D ??
      (pattern2DSelection.kind === 'face' ||
      pattern2DSelection.kind === 'edge' ||
      pattern2DSelection.kind === 'vertex'
        ? pattern2DSelection.pieceId
        : panels[0]?.pieceId ?? null);
    const frame = latestFrameRef.current;
    const panel = panels.find(p => p.pieceId === targetPieceId) ?? panels[0];
    if (!frame || !panel || panel.vertexCount <= 0) {
      renderer.setTransformGizmo3D(gizmoMode, [0, 1.1, 0.25]);
      return;
    }
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const end = Math.min(frame.positions.length / 3, panel.vertexStart + panel.vertexCount);
    const count = Math.max(1, end - panel.vertexStart);
    for (let v = panel.vertexStart; v < end; v++) {
      cx += frame.positions[v * 3];
      cy += frame.positions[v * 3 + 1];
      cz += frame.positions[v * 3 + 2];
    }
    renderer.setTransformGizmo3D(gizmoMode, [cx / count, cy / count, cz / count]);
  }, [studioTool, selectedPieceId3D, pattern2DSelection, panels, latestFrame]);

  const createFormPiece = useCallback(
    (
      preset?: Pattern2DFormPresetId,
      options?: {
        readonly boardX?: number;
        readonly boardY?: number;
        readonly widthCm?: number;
        readonly heightCm?: number;
        readonly arrangementZone?: Pattern2DArrangementZone;
        readonly customAzimuthDeg?: number;
        readonly customHeightM?: number;
      }
    ): string => {
      const formId = preset ?? activeFormPreset;
      let createdId = '';
      updatePattern2DDocument(
        prev => {
          const res = addPattern2DFormPiece(prev, formId, options);
          createdId = res.pieceId;
          return res.doc;
        },
        { immediateSync: true, historyLabel: `Create ${formId}` }
      );
      if (createdId) {
        setPattern2DSelection({ kind: 'face', pieceId: createdId });
        setSelectedPieceId3D(createdId);
        flashStudioNotice(`Created ${formId} form panel — synced to 2D & 3D.`);
      }
      return createdId;
    },
    [activeFormPreset, updatePattern2DDocument, setSelectedPieceId3D, flashStudioNotice]
  );

  const transformPiece2D = useCallback(
    (
      pieceId: string,
      op: {
        readonly dxCm?: number;
        readonly dyCm?: number;
        readonly scaleX?: number;
        readonly scaleY?: number;
        readonly rotateDeg?: number;
      },
      options?: { readonly skipHistory?: boolean; readonly immediateSync?: boolean }
    ) => {
      updatePattern2DDocument(
        prev => {
          let next = prev;
          if (op.dxCm || op.dyCm) {
            next = translatePattern2DPiece(next, pieceId, op.dxCm ?? 0, op.dyCm ?? 0);
          }
          if (op.scaleX !== undefined || op.scaleY !== undefined) {
            next = scalePattern2DPiece(next, pieceId, op.scaleX ?? 1, op.scaleY ?? 1);
          }
          if (op.rotateDeg) {
            next = rotatePattern2DPiece(next, pieceId, op.rotateDeg);
          }
          return next;
        },
        {
          immediateSync: options?.immediateSync ?? true,
          skipHistory: options?.skipHistory,
          historyLabel: op.rotateDeg
            ? 'Rotate Piece'
            : op.scaleX !== undefined || op.scaleY !== undefined
              ? 'Scale Piece'
              : 'Move Piece'
        }
      );
    },
    [updatePattern2DDocument]
  );

  const transformPiece3D = useCallback(
    (
      pieceId: string,
      patch: Partial<Pattern2DTransform3D>,
      options?: { readonly skipHistory?: boolean; readonly immediateSync?: boolean }
    ) => {
      updatePattern2DDocument(
        prev => updatePattern2DPieceTransform3D(prev, pieceId, patch),
        {
          immediateSync: options?.immediateSync ?? true,
          skipHistory: options?.skipHistory,
          historyLabel: '3D Transform Panel'
        }
      );
    },
    [updatePattern2DDocument]
  );

  const runBooleanOperation = useCallback(
    (pieceAId: string, pieceBId: string, op?: BooleanOperationKind): BooleanOperationResult => {
      const opKind = op ?? activeBooleanOp;
      const result = applyBooleanOperationToPatternDoc(
        pattern2DDocumentRef.current,
        pieceAId,
        pieceBId,
        opKind
      );
      if (!result.ok) {
        flashStudioNotice(result.reason ?? 'Boolean operation failed.');
        return result;
      }
      updatePattern2DDocument(() => result.doc, {
        immediateSync: true,
        historyLabel: `Boolean ${opKind}`
      });
      if (result.resultPieceId) {
        setPattern2DSelection({ kind: 'face', pieceId: result.resultPieceId });
        setSelectedPieceId3D(result.resultPieceId);
      }
      flashStudioNotice(`Boolean ${opKind.toUpperCase()} completed and synced to 3D.`);
      return result;
    },
    [activeBooleanOp, updatePattern2DDocument, setSelectedPieceId3D, flashStudioNotice]
  );

  const addInternalLine = useCallback(
    (params: {
      readonly pieceId: string;
      readonly kind: Pattern2DInternalLineKind;
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly foldAngleDeg?: number;
      readonly foldStrength?: number;
      readonly stitchStyle?: Pattern2DStitchStyle;
      readonly stitchLengthMm?: number;
      readonly stitchWidthMm?: number;
      readonly colorHex?: string;
    }): string => {
      let lineId = '';
      updatePattern2DDocument(
        prev => {
          const res = addPattern2DInternalLine(prev, {
            ...params,
            foldAngleDeg: params.foldAngleDeg ?? activeInternalFoldAngle,
            foldStrength: params.foldStrength ?? activeInternalFoldStrength,
            stitchStyle: params.stitchStyle ?? activeStitchStyle,
            stitchLengthMm: params.stitchLengthMm ?? activeStitchLengthMm,
            stitchWidthMm: params.stitchWidthMm ?? activeStitchWidthMm,
            colorHex:
              params.colorHex ?? (params.kind === 'fold' ? '#D97706' : activeStitchColorHex)
          });
          lineId = res.lineId;
          return res.doc;
        },
        {
          immediateSync: true,
          historyLabel: params.kind === 'fold' ? 'Add Fold Line' : 'Add Stitch Line'
        }
      );
      if (lineId) {
        setPattern2DSelection({ kind: 'internal-line', lineId });
        flashStudioNotice(
          params.kind === 'fold'
            ? `Added ${params.foldAngleDeg ?? activeInternalFoldAngle}° Fold Crease Line (synced to 2D & 3D).`
            : `Added ${params.stitchStyle ?? activeStitchStyle} Stitch Line (synced to 2D & 3D).`
        );
      }
      return lineId;
    },
    [
      activeInternalFoldAngle,
      activeInternalFoldStrength,
      activeStitchStyle,
      activeStitchLengthMm,
      activeStitchWidthMm,
      activeStitchColorHex,
      updatePattern2DDocument,
      flashStudioNotice
    ]
  );

  const updateInternalLine = useCallback(
    (lineId: string, patch: Partial<Omit<Pattern2DInternalLine, 'id' | 'pieceId'>>) => {
      updatePattern2DDocument(prev => updatePattern2DInternalLine(prev, lineId, patch), {
        immediateSync: true,
        historyLabel: 'Edit Internal Line'
      });
    },
    [updatePattern2DDocument]
  );

  const deleteInternalLine = useCallback(
    (lineId: string) => {
      updatePattern2DDocument(prev => deletePattern2DInternalLine(prev, lineId), {
        immediateSync: true,
        historyLabel: 'Delete Internal Line'
      });
      setPattern2DSelection({ kind: 'none' });
    },
    [updatePattern2DDocument]
  );

  const addSewingBetweenPieces = useCallback(
    (pieceAId: string, edgeAIndex: number, pieceBId: string, edgeBIndex: number) => {
      updatePattern2DDocument(
        prev => {
          const res = addPattern2DSewingLine(prev, {
            kind: 'segment',
            a: { pieceId: pieceAId, edgeIndex: edgeAIndex, tStart: 0, tEnd: 1 },
            b: { pieceId: pieceBId, edgeIndex: edgeBIndex, tStart: 0, tEnd: 1 }
          });
          return res.doc;
        },
        { immediateSync: true, historyLabel: '3D Sew Panels' }
      );
      flashStudioNotice('Stitched sewing seam between panels — synced to 2D & 3D.');
    },
    [updatePattern2DDocument, flashStudioNotice]
  );

  const setPieceMaterialOverride = useCallback(
    (
      pieceId: string,
      patch: {
        readonly fabricId?: string | null;
        readonly colorHex?: string | null;
        readonly printFinish?: import('../ports/simulation-ports').TextilePrintFinishId | null;
        readonly topstitchHex?: string | null;
      }
    ) => {
      updatePattern2DDocument(prev => setPattern2DPieceMaterial(prev, pieceId, patch), {
        immediateSync: true,
        historyLabel: 'Assign Part Fabric'
      });
      flashStudioNotice('Updated part fabric & physics — synced to 2D & 3D.');
    },
    [updatePattern2DDocument, flashStudioNotice]
  );

  const splitPieceToPatchwork = useCallback(
    (pieceId: string, cols: number, rows: number) => {
      let createdCount = 0;
      let firstCreated: string | null = null;
      updatePattern2DDocument(
        prev => {
          const res = splitPieceIntoPatchworkGrid(prev, pieceId, cols, rows);
          createdCount = res.createdPieceIds.length;
          firstCreated = res.createdPieceIds[0] ?? null;
          return res.doc;
        },
        { immediateSync: true, historyLabel: `Patchwork Split ${cols}×${rows}` }
      );
      if (firstCreated) {
        setSelectedPieceId3D(firstCreated);
        setPattern2DSelection({ kind: 'face', pieceId: firstCreated });
      }
      flashStudioNotice(`Split panel into ${createdCount} sewn multi-fabric patchwork pieces.`);
    },
    [updatePattern2DDocument, setSelectedPieceId3D, flashStudioNotice]
  );

  const addCraftPart = useCallback(
    (
      partKind: GarmentCraftPartKind,
      overrides?: {
        readonly hostPieceId?: string;
        readonly fabricId?: string;
        readonly colorHex?: string;
        readonly printFinish?: import('../ports/simulation-ports').TextilePrintFinishId;
        readonly customAzimuthDeg?: number;
        readonly customHeightM?: number;
      }
    ): string => {
      let createdId = '';
      updatePattern2DDocument(
        prev => {
          const resolvedOverrides =
            overrides?.hostPieceId ||
            (partKind !== 'patch-pocket' && partKind !== 'decorative-patch')
              ? overrides
              : {
                  ...overrides,
                  hostPieceId: selectedPieceId3D ?? undefined
                };
          const res = addGarmentCraftPart(prev, partKind, resolvedOverrides);
          createdId = res.pieceId;
          return res.doc;
        },
        { immediateSync: true, historyLabel: `Add ${partKind}` }
      );
      if (createdId) {
        setSelectedPieceId3D(createdId);
        setPattern2DSelection({ kind: 'face', pieceId: createdId });
        flashStudioNotice(
          partKind === 'patch-pocket'
            ? 'Sewed 3D patch pocket (left, bottom & right sewn, open top mouth).'
            : `Added ${partKind.replace('-', ' ')} with independent fabric & stitching.`
        );
      }
      return createdId;
    },
    [selectedPieceId3D, updatePattern2DDocument, setSelectedPieceId3D, flashStudioNotice]
  );

  const addOpeningHardware = useCallback(
    (
      kind: 'zipper' | 'button-row',
      pieceId: string,
      options?: {
        readonly splitFractionX?: number;
        readonly label?: string;
        readonly openRatio?: number;
        readonly finish?: Pattern2DHardwareFinish;
        readonly colorHex?: string;
        readonly sizeMm?: number;
        readonly count?: number;
        readonly zipperStyle?: ZipperStyleId;
        readonly tapeColorHex?: string;
        readonly buttonThreadStyle?: ButtonThreadStyleId;
        readonly buttonHoles?: 2 | 4;
        readonly shankMm?: number;
        readonly threadColorHex?: string;
      }
    ): string => {
      let createdFeatureId = '';
      let primaryPieceId = pieceId;
      let didSplit = false;
      updatePattern2DDocument(
        prev => {
          const res = splitPieceForOpening(prev, pieceId, kind, {
            zipperStyle: kind === 'zipper' ? (options?.zipperStyle ?? activeZipperStyle) : undefined,
            buttonThreadStyle:
              kind === 'button-row'
                ? (options?.buttonThreadStyle ?? activeButtonThreadStyle)
                : undefined,
            ...options
          });
          createdFeatureId = res.featureId;
          primaryPieceId = res.primaryPieceId;
          didSplit = res.didSplit;
          return res.doc;
        },
        {
          immediateSync: true,
          historyLabel: kind === 'zipper' ? 'Add Opening Zipper' : 'Add Opening Button Placket'
        }
      );
      if (createdFeatureId) {
        setSelectedPieceId3D(primaryPieceId);
        setPattern2DSelection({ kind: 'feature', featureId: createdFeatureId });
        flashStudioNotice(
          didSplit
            ? `Split panel into Left/Right halves & installed opening ${kind === 'zipper' ? 'zipper' : 'button placket'}.`
            : `Installed opening ${kind === 'zipper' ? 'zipper' : 'button placket'} along center seam.`
        );
      }
      return createdFeatureId;
    },
    [
      activeZipperStyle,
      activeButtonThreadStyle,
      updatePattern2DDocument,
      setSelectedPieceId3D,
      flashStudioNotice
    ]
  );

  const applyStitchToAllSeams = useCallback(
    (options?: {
      readonly stitchStyle?: Pattern2DStitchStyle;
      readonly colorHex?: string;
      readonly stitchLengthMm?: number;
      readonly stitchWidthMm?: number;
    }) => {
      const style = options?.stitchStyle ?? activeStitchStyle;
      const color = options?.colorHex ?? activeStitchColorHex;
      const lengthMm = options?.stitchLengthMm ?? activeStitchLengthMm;
      const widthMm = options?.stitchWidthMm ?? activeStitchWidthMm;
      updatePattern2DDocument(
        prev =>
          prev.sewingLines.reduce(
            (acc, s) =>
              updatePattern2DSewingLine(acc, s.id, {
                stitchStyle: style,
                threadColorHex: color,
                stitchLengthMm: lengthMm,
                stitchWidthMm: widthMm
              }),
            prev
          ),
        { immediateSync: true, historyLabel: 'Style All Seam Stitches' }
      );
      flashStudioNotice(`Applied ${style} stitch (${lengthMm}mm) to all seams.`);
    },
    [
      activeStitchStyle,
      activeStitchColorHex,
      activeStitchLengthMm,
      activeStitchWidthMm,
      updatePattern2DDocument,
      flashStudioNotice
    ]
  );

  const applyStitchToPiecePerimeter = useCallback(
    (
      pieceId: string,
      options?: {
        readonly stitchStyle?: Pattern2DStitchStyle;
        readonly colorHex?: string;
        readonly stitchLengthMm?: number;
        readonly stitchWidthMm?: number;
      }
    ) => {
      const style = options?.stitchStyle ?? activeStitchStyle;
      const color = options?.colorHex ?? activeStitchColorHex;
      const lengthMm = options?.stitchLengthMm ?? activeStitchLengthMm;
      const widthMm = options?.stitchWidthMm ?? activeStitchWidthMm;
      updatePattern2DDocument(
        prev => {
          const piece = prev.pieces.find(p => p.id === pieceId);
          if (!piece || piece.vertices.length < 3) return prev;
          const n = piece.vertices.length;
          let cx = 0;
          let cy = 0;
          for (const v of piece.vertices) {
            cx += v.x;
            cy += v.y;
          }
          cx /= n;
          cy /= n;
          let nextDoc = prev;
          for (let i = 0; i < n; i++) {
            const a = piece.vertices[i];
            const b = piece.vertices[(i + 1) % n];
            const inset = 0.08;
            const ax = a.x + (cx - a.x) * inset;
            const ay = a.y + (cy - a.y) * inset;
            const bx = b.x + (cx - b.x) * inset;
            const by = b.y + (cy - b.y) * inset;
            nextDoc = addPattern2DInternalLine(nextDoc, {
              pieceId: piece.id,
              kind: 'stitch',
              x1: ax,
              y1: ay,
              x2: bx,
              y2: by,
              stitchStyle: style,
              stitchLengthMm: lengthMm,
              stitchWidthMm: widthMm,
              colorHex: color
            }).doc;
          }
          return nextDoc;
        },
        { immediateSync: true, historyLabel: 'Stitch Panel Perimeter' }
      );
      flashStudioNotice(`Added ${style} topstitching around panel perimeter.`);
    },
    [
      activeStitchStyle,
      activeStitchColorHex,
      activeStitchLengthMm,
      activeStitchWidthMm,
      updatePattern2DDocument,
      flashStudioNotice
    ]
  );

  const addGarmentFeature = useCallback(
    (feature: Omit<Pattern2DGarmentFeature, 'id'>): string => {
      let featureId = '';
      updatePattern2DDocument(
        prev => {
          const res = addPattern2DGarmentFeature(prev, feature);
          featureId = res.featureId;
          return res.doc;
        },
        { immediateSync: true, historyLabel: `Add ${feature.kind}` }
      );
      if (featureId) {
        setPattern2DSelection({ kind: 'feature', featureId });
        flashStudioNotice(`Added ${feature.label} — synced to 2D & 3D.`);
      }
      return featureId;
    },
    [updatePattern2DDocument, flashStudioNotice]
  );

  const updateGarmentFeature = useCallback(
    (
      featureId: string,
      patch: Partial<Omit<Pattern2DGarmentFeature, 'id' | 'kind' | 'pieceId'>>
    ) => {
      updatePattern2DDocument(prev => updatePattern2DGarmentFeature(prev, featureId, patch), {
        immediateSync: true,
        historyLabel: 'Edit Hardware Feature'
      });
    },
    [updatePattern2DDocument]
  );

  const deleteGarmentFeature = useCallback(
    (featureId: string) => {
      updatePattern2DDocument(prev => deletePattern2DGarmentFeature(prev, featureId), {
        immediateSync: true,
        historyLabel: 'Delete Hardware Feature'
      });
      setPattern2DSelection({ kind: 'none' });
    },
    [updatePattern2DDocument]
  );

  const resetPattern2DFromArchetype = useCallback(() => {
    const freshDoc = buildTailored2DPatternDocument(
      resolvedPatternArchetype,
      effectiveMeasurements,
      construction
    );
    pattern2DDocumentRef.current = freshDoc;
    pattern2DCustomEditedRef.current = false;
    setPattern2DDocumentState(freshDoc, { push: true, label: 'Reset Pattern Block' });
    setPattern2DCustomEdited(false);
    setPattern2DSelection({ kind: 'none' });
    void applyPattern2DDocumentToSolver(freshDoc, false);
  }, [
    resolvedPatternArchetype,
    effectiveMeasurements,
    construction,
    applyPattern2DDocumentToSolver,
    setPattern2DDocumentState
  ]);

  const toggleWalkCycle = useCallback(() => {
    setWalkCycleActive(prev => {
      const next = !prev;
      if (riggedAvatarPreset !== 'dress-form') {
        const nextClip: AvatarMotionClipId = next ? 'walk' : 'idle';
        setAvatarMotionClipState(nextClip);
        avatarMotionPlayingRef.current = next;
        setAvatarMotionPlaying(next);
        rendererRef.current?.setAvatarMotionPlaying(next);
        rendererRef.current?.setAvatarMotionClip(nextClip);
        setRiggedAvatarStatus(s => ({ ...s, activeClip: nextClip, motionPlaying: next }));
        rendererRef.current?.setSimLockstepActive(
          (next || isRunningRef.current) && next && simulationSettingsRef.current.lockstepAvatarSync
        );
        solverRef.current?.setWalkCycle(false);
        if (next && !isRunningRef.current) {
          setIsRunning(true);
        }
        return next;
      }
      solverRef.current?.setWalkCycle(next);
      if (next) {
        setPoseIdState('CATWALK_WALK');
        if (!isRunningRef.current) {
          setIsRunning(true);
        }
      } else if (poseId === 'CATWALK_WALK') {
        setPoseIdState('CANONICAL_A_POSE');
      }
      return next;
    });
  }, [poseId, riggedAvatarPreset, setIsRunning]);

  const togglePatternMiniMap = useCallback(() => {
    setShowPatternMiniMap(prev => !prev);
  }, []);

  const resetSimulation = useCallback(() => {
    clearBakeCacheInternal(true);
    setIsRunning(false);
    setPendingTackVertex(null);
    setPendingMeasureVertex(null);
    setArrangedExploded(false);
    void solverRef.current?.setArrangedExploded(false).then(frame => {
      if (!frame) return;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric, {
        ...appearanceRef.current,
        arrangedExploded: false
      });
    });
  }, [selectedFabric, setIsRunning]);

  const setStudioTool = useCallback((tool: SimulationStudioTool) => {
    setStudioToolState(tool);
    if (tool !== 'tack') setPendingTackVertex(null);
    if (tool !== 'measure') setPendingMeasureVertex(null);
    if (tool !== 'grab') {
      solverRef.current?.setGrabHandle(null);
      rendererRef.current?.setOrbitEnabled(true);
    }
    if (
      tool !== 'steam' &&
      tool !== 'elastic' &&
      tool !== 'fold' &&
      tool !== 'dart' &&
      tool !== 'hem' &&
      tool !== 'smock' &&
      tool !== 'ruffle' &&
      tool !== 'puff' &&
      tool !== 'wet' &&
      tool !== 'blower' &&
      tool !== 'cutout' &&
      tool !== 'seam-draw' &&
      tool !== 'stamp'
    ) {
      rendererRef.current?.setBrushPreview(null);
    }
  }, []);

  const setVisualizationMode = useCallback((mode: SimulationVisualizationMode) => {
    visualizationModeRef.current = mode;
    setVisualizationModeState(mode);
    solverRef.current?.setFitMapMode(
      isFitHeatmapMode(mode),
      simulationSettingsRef.current.fitMapUpdateInterval
    );
    rendererRef.current?.setVisualizationMode(mode);
  }, []);

  const setLightingPreset = useCallback((preset: SimulationLightingPreset) => {
    setLightingPresetState(preset);
    rendererRef.current?.setLightingPreset(preset);
  }, []);

  const updateStageEnvironment = useCallback((patch: Partial<StageEnvironmentConfig>) => {
    setStageEnvironmentState(prev => {
      const next: StageEnvironmentConfig = { ...prev, ...patch };
      stageEnvironmentRef.current = next;
      rendererRef.current?.setStageEnvironment?.(next);
      return next;
    });
  }, []);

  const resetStageEnvironment = useCallback(() => {
    const fresh: StageEnvironmentConfig = { ...DEFAULT_STAGE_ENVIRONMENT };
    stageEnvironmentRef.current = fresh;
    setStageEnvironmentState(fresh);
    rendererRef.current?.setStageEnvironment?.(fresh);
  }, []);

  const setAvatarStyle = useCallback(
    (style: AvatarDisplayStyle) => {
      setAvatarStyleState(style);
      rendererRef.current?.updateAvatarMeasurements(effectiveMeasurements, poseId, style);
    },
    [effectiveMeasurements, poseId]
  );

  const toggleTurntable = useCallback(() => {
    setTurntableEnabled(prev => {
      const next = !prev;
      rendererRef.current?.setTurntableEnabled(next);
      return next;
    });
  }, []);

  const updateWind = useCallback((patch: Partial<WindVectorConfig>) => {
    setWind(prev => {
      const next = { ...prev, ...patch };
      solverRef.current?.setWind(next);
      rendererRef.current?.setWindVisual(next);
      return next;
    });
  }, []);

  const toggleStrengthen = useCallback(() => {
    setStrengthenActive(prev => {
      const next = !prev;
      solverRef.current?.setStrengthen(next);
      const curFrame = latestFrameRef.current;
      if (rendererRef.current && curFrame) {
        rendererRef.current.updateGarmentMesh(curFrame, selectedFabric, {
          ...appearanceRef.current,
          strengthenActive: next
        });
      }
      return next;
    });
  }, [selectedFabric]);

  const toggleFrozen = useCallback(() => {
    setFrozenActive(prev => {
      const next = !prev;
      solverRef.current?.setFrozen(next);
      const curFrame = latestFrameRef.current;
      if (rendererRef.current && curFrame) {
        rendererRef.current.updateGarmentMesh(curFrame, selectedFabric, {
          ...appearanceRef.current,
          frozenActive: next
        });
      }
      return next;
    });
  }, [selectedFabric]);

  const syncMorphedAvatarColliderLive = useCallback(
    (nextMorph: AvatarMorphOverride) => {
      const nextEff = computeEffectiveMeasurements(measurements, nextMorph);
      effectiveMeasurementsRef.current = nextEff;
      const renderer = rendererRef.current;
      const solver = solverRef.current;
      if (renderer) {
        renderer.setAvatarMorphOverride(nextMorph);
        renderer.updateAvatarMeasurements(nextEff, poseIdRef.current, avatarStyleRef.current, 0);
        renderer.setCinchBelts(cinchBelts, nextEff);
      }
      if (!solver) return;

      const freshProfile = renderer ? renderer.getAvatarBodyProfile() : null;
      if (freshProfile) {
        latestFittedMeasurementsRef.current = deriveAvatarFittedMeasurements(
          measurements,
          freshProfile,
          nextMorph
        );
      } else {
        latestFittedMeasurementsRef.current = nextEff;
      }
      // Non-destructively update collider shell & body dimensions in-place while preserving
      // the user's exact 2D fashion pattern cm dimensions so tight/loose fit obeys real physics!
      solver.updateAvatarColliderProfile(freshProfile, nextEff);

      const isRigged = riggedAvatarPresetRef.current !== 'dress-form';
      if (renderer && isRigged && !arrangedExplodedRef.current) {
        const curPos = latestPositionsRef.current;
        const skelFrame = renderer.getSkeletonColliderFrame(
          curPos,
          activeOutwardDirsRef.current,
          curPos === null
        );
        if (skelFrame) {
          solver.setSkeletonColliders(skelFrame);
        }
      }

      if (!arrangedExplodedRef.current) {
        const mySeq = ++morphSettleSeqRef.current;
        void solver.runAutoFitSettle(8).then(async settled0 => {
          if (!settled0 || mySeq !== morphSettleSeqRef.current) return;
          let settled = settled0;
          const activeRenderer = rendererRef.current;
          const activeSolver = solverRef.current;
          if (activeRenderer && activeSolver && isRigged) {
            // Second pass with fresh BVH contacts at the shifted garment positions so expanded
            // bust/waist/hips/thighs resolve 1:1 against the morphed avatar surface!
            const freshSkel = activeRenderer.getSkeletonColliderFrame(
              settled.positions,
              activeOutwardDirsRef.current,
              false
            );
            if (freshSkel) {
              activeSolver.setSkeletonColliders(freshSkel);
              const settled2 = await activeSolver.runAutoFitSettle(4);
              if (settled2 && mySeq === morphSettleSeqRef.current) {
                settled = settled2;
              }
            }
          }
          if (mySeq !== morphSettleSeqRef.current) return;
          const prevFrame = latestFrameRef.current;
          const activePanels = settled.panels ?? prevFrame?.panels;
          if (activeRenderer && isRigged) {
            const nProj = activeRenderer.projectClothOutsideAvatarSurface(
              settled.positions,
              collisionClearanceMRef.current,
              activeIndicesRef.current,
              activeOutwardDirsRef.current,
              false,
              activeLockedSeamPairsRef.current,
              activePanels
            );
            lastCorrectedPositionsRef.current =
              nProj > 0 ? new Float32Array(settled.positions) : null;
          }
          latestPositionsRef.current = settled.positions;
          const mergedFrame: SimulationFrameOutput = prevFrame
            ? {
                ...prevFrame,
                ...settled,
                indices: prevFrame.indices,
                uvs: prevFrame.uvs,
                seamEdges: prevFrame.seamEdges,
                sewingThreadEdges: prevFrame.sewingThreadEdges,
                lockedSeamPairs: prevFrame.lockedSeamPairs,
                panels: prevFrame.panels,
                outwardDirs: prevFrame.outwardDirs,
                featureAnchors: prevFrame.featureAnchors
              }
            : settled;
          latestFrameRef.current = mergedFrame;
          setLatestFrame(mergedFrame);
          setMetrics(mergedFrame.metrics);
          activeRenderer?.updateGarmentMesh(
            mergedFrame,
            selectedFabricRef.current,
            appearanceRef.current
          );
        });
      }
    },
    [cinchBelts, computeEffectiveMeasurements, measurements, setLatestFrame]
  );

  const updateAvatarMorph = useCallback(
    (patch: Partial<AvatarMorphOverride>) => {
      setAvatarMorph(prev => {
        const next = { ...prev, ...patch };
        syncMorphedAvatarColliderLive(next);
        return next;
      });
    },
    [syncMorphedAvatarColliderLive]
  );

  const resetAvatarMorph = useCallback(() => {
    const fresh = { ...DEFAULT_AVATAR_MORPH_OVERRIDE };
    setAvatarMorph(fresh);
    syncMorphedAvatarColliderLive(fresh);
  }, [syncMorphedAvatarColliderLive]);

  const redraftPatternToAvatarMeasurements = useCallback(() => {
    const profile = rendererRef.current?.getAvatarBodyProfile() ?? null;
    const fittedMeas = profile
      ? deriveAvatarFittedMeasurements(measurements, profile, avatarMorph)
      : effectiveMeasurementsRef.current;
    latestFittedMeasurementsRef.current = fittedMeas;
    const freshDoc =
      equippedGarmentsRef.current.length > 0
        ? buildDocumentForLayers(equippedGarmentsRef.current, fittedMeas, construction)
        : buildTailored2DPatternDocument(
            resolvedPatternArchetype,
            fittedMeas,
            construction
          );
    pattern2DDocumentRef.current = freshDoc;
    pattern2DCustomEditedRef.current = false;
    setPattern2DDocumentState(freshDoc);
    setPattern2DCustomEdited(false);
    setPattern2DSelection({ kind: 'none' });
    solverRef.current?.updateAvatarColliderProfile(profile, fittedMeas);
    void applyPattern2DDocumentToSolver(freshDoc, false);
  }, [
    avatarMorph,
    buildDocumentForLayers,
    construction,
    measurements,
    resolvedPatternArchetype,
    applyPattern2DDocumentToSolver
  ]);

  const triggerAvatarBounceTest = useCallback(() => {
    rendererRef.current?.triggerAvatarBounceTest();
  }, []);

  const setPoseId = useCallback(
    (nextPose: ExtendedAvatarPoseId) => {
      setPoseIdState(nextPose);
      const isWalk = nextPose === 'CATWALK_WALK';
      setWalkCycleActive(isWalk);
      solverRef.current?.setWalkCycle(isWalk);
      if (isWalk && !isRunningRef.current) {
        setIsRunning(true);
      }
    },
    [setIsRunning]
  );

  const setAvatarStudioFinish = useCallback((finish: AvatarStudioFinishId) => {
    setAvatarStudioFinishState(finish);
    rendererRef.current?.setAvatarStudioFinish(finish);
  }, []);

  const syncRiggedBodyProfileAndFit = useCallback(
    async (renderer: RendererPort) => {
      const solver = solverRef.current;
      if (!solver) return;
      const profile = renderer.getAvatarBodyProfile();
      // Auto-adapt 2D fashion pattern measurements to the active avatar's true scanned height, chest, waist, hip & shoulders!
      let fittedDoc: Pattern2DDocument | null = null;
      if (profile) {
        const fittedMeas = deriveAvatarFittedMeasurements(
          measurements,
          profile,
          avatarMorph
        );
        latestFittedMeasurementsRef.current = fittedMeas;
        if (!pattern2DCustomEditedRef.current || equippedGarmentsRef.current.length >= 0) {
          fittedDoc = buildDocumentForLayers(
            equippedGarmentsRef.current,
            fittedMeas,
            construction
          );
          pattern2DDocumentRef.current = fittedDoc;
          setPattern2DDocumentState(fittedDoc, { push: false, label: 'Avatar Auto-Fit' });
        }
      }
      const myRev = ++revisionCounterRef.current;
      activeRevisionRef.current = myRev;
      let draftedFrame = await solver.setAvatarBodyProfile(profile);
      if (fittedDoc) {
        const redrafted = await solver.setPattern2DDocument(fittedDoc, arrangedExplodedRef.current, myRev);
        if (redrafted) draftedFrame = redrafted;
      }
      if (!draftedFrame || activeRevisionRef.current !== myRev) return;
      if (draftedFrame.indices) {
        activeIndicesRef.current = draftedFrame.indices;
      }
      if (draftedFrame.outwardDirs) {
        activeOutwardDirsRef.current = draftedFrame.outwardDirs;
      }
      if (draftedFrame.lockedSeamPairs) {
        activeLockedSeamPairsRef.current = draftedFrame.lockedSeamPairs;
      }
      const { physicsSpecs: readyPhysSpecs, renderStyles: readyRenderStyles } =
        buildLayerPhysicsAndRenderStyles(
          equippedGarmentsRef.current,
          selectedFabric,
          physicsOverride
        );
      solver.setGarmentLayerPhysics?.(readyPhysSpecs);
      let finalFrame: SimulationFrameOutput = draftedFrame;
      if (draftedFrame.positions.length > 0) {
        const poseOnlySkel = renderer.getSkeletonColliderFrame(null, null, true);
        if (poseOnlySkel) {
          solver.setSkeletonColliders(poseOnlySkel);
          const aligned = await solver.runAutoFitSettle(1);
          if (aligned && activeRevisionRef.current === myRev) {
            finalFrame = {
              ...draftedFrame,
              ...aligned,
              indices: draftedFrame.indices,
              uvs: draftedFrame.uvs,
              seamEdges: draftedFrame.seamEdges,
              sewingThreadEdges: draftedFrame.sewingThreadEdges,
              lockedSeamPairs: draftedFrame.lockedSeamPairs,
              panels: draftedFrame.panels,
              outwardDirs: draftedFrame.outwardDirs,
              featureAnchors: draftedFrame.featureAnchors
            };
          }
        }
        renderer.primeConformalContext(
          finalFrame.panels,
          selectedFabric,
          activeIndicesRef.current,
          activeLockedSeamPairsRef.current,
          readyRenderStyles
        );
        const skelFrame = renderer.getSkeletonColliderFrame(
          finalFrame.positions,
          activeOutwardDirsRef.current,
          false
        );
        solver.setSkeletonColliders(skelFrame);
        const settled = await solver.runAutoFitSettle(4);
        if (settled && activeRevisionRef.current === myRev) {
          finalFrame = {
            ...draftedFrame,
            ...settled,
            indices: draftedFrame.indices,
            uvs: draftedFrame.uvs,
            seamEdges: draftedFrame.seamEdges,
            sewingThreadEdges: draftedFrame.sewingThreadEdges,
            lockedSeamPairs: draftedFrame.lockedSeamPairs,
            panels: draftedFrame.panels,
            outwardDirs: draftedFrame.outwardDirs,
            featureAnchors: draftedFrame.featureAnchors
          };
        }
      }
      if (finalFrame.indices) {
        activeIndicesRef.current = finalFrame.indices;
      }
      if (finalFrame.outwardDirs) {
        activeOutwardDirsRef.current = finalFrame.outwardDirs;
      }
      if (finalFrame.lockedSeamPairs) {
        activeLockedSeamPairsRef.current = finalFrame.lockedSeamPairs;
      } else if (draftedFrame.lockedSeamPairs) {
        activeLockedSeamPairsRef.current = draftedFrame.lockedSeamPairs;
      }
      const nProj = renderer.projectClothOutsideAvatarSurface(
        finalFrame.positions,
        collisionClearanceMRef.current,
        activeIndicesRef.current,
        activeOutwardDirsRef.current,
        false,
        activeLockedSeamPairsRef.current,
        finalFrame.panels
      );
      lastCorrectedPositionsRef.current = nProj > 0 ? new Float32Array(finalFrame.positions) : null;
      latestPositionsRef.current = finalFrame.positions;
      setLatestFrame(finalFrame);
      setMetrics(finalFrame.metrics);
      if (finalFrame.panels) setPanels(finalFrame.panels);
      renderer.setGarmentLayerStyles?.(readyRenderStyles);
      renderer.updateGarmentMesh(finalFrame, selectedFabric, appearanceRef.current);
    },
    [
      avatarMorph,
      buildDocumentForLayers,
      buildLayerPhysicsAndRenderStyles,
      construction,
      measurements,
      physicsOverride,
      selectedFabric,
      setPattern2DDocumentState
    ]
  );

  scheduleNextStepRef.current = scheduleNextStep;

  const setRiggedAvatarPreset = useCallback(
    (presetId: RiggedAvatarPresetId) => {
      riggedAvatarPresetRef.current = presetId;
      setRiggedAvatarPresetState(presetId);
      const presetMeta = RIGGED_AVATAR_PRESETS.find(p => p.id === presetId);
      if (presetMeta?.defaultFinish) {
        setAvatarStudioFinishState(presetMeta.defaultFinish);
      }
      setRiggedAvatarStatus(prev => ({
        ...prev,
        presetId,
        loading: presetId !== 'dress-form',
        error: null
      }));
      if (presetId === 'dress-form') {
        solverRef.current?.setSkeletonColliders(null);
        void solverRef.current?.setAvatarBodyProfile(null).then(frame => {
          if (!frame) return;
          latestPositionsRef.current = frame.positions;
          setLatestFrame(frame);
          setMetrics(frame.metrics);
          if (frame.panels) setPanels(frame.panels);
          rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
        });
      }
      const renderer = rendererRef.current;
      if (renderer) {
        if (presetMeta?.defaultFinish) {
          renderer.setAvatarStudioFinish(presetMeta.defaultFinish);
        }
        void renderer.setRiggedAvatarPreset(presetId).then(status => {
          setRiggedAvatarStatus(status);
          if (presetId !== 'dress-form') {
            renderer.setAvatarMotionClip(avatarMotionClip);
            void syncRiggedBodyProfileAndFit(renderer);
          }
        });
      }
    },
    [avatarMotionClip, selectedFabric, syncRiggedBodyProfileAndFit]
  );

  const uploadCustomAvatarFile = useCallback(
    (file: File) => {
      if (customAvatarBlobUrlRef.current) {
        URL.revokeObjectURL(customAvatarBlobUrlRef.current);
      }
      const blobUrl = URL.createObjectURL(file);
      customAvatarBlobUrlRef.current = blobUrl;
      const cleanLabel = file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 22) || 'Custom Rig';
      riggedAvatarPresetRef.current = 'custom-glb';
      setRiggedAvatarPresetState('custom-glb');
      setRiggedAvatarStatus(prev => ({
        ...prev,
        presetId: 'custom-glb',
        loading: true,
        loadedModelName: cleanLabel,
        error: null
      }));
      const renderer = rendererRef.current;
      if (renderer) {
        void renderer.loadCustomRiggedAvatar(blobUrl, cleanLabel).then(status => {
          setRiggedAvatarStatus(status);
          void syncRiggedBodyProfileAndFit(renderer);
        });
      }
    },
    [syncRiggedBodyProfileAndFit]
  );

  const setAvatarMotionClip = useCallback(
    (clipId: AvatarMotionClipId) => {
      setAvatarMotionClipState(clipId);
      const isRunwayMotion =
        clipId === 'walk' ||
        clipId === 'strut' ||
        clipId === 'runway-turn' ||
        clipId === 'runway-stop-pose' ||
        clipId === 'atelier-turn';
      setWalkCycleActive(isRunwayMotion);
      avatarMotionPlayingRef.current = true;
      setAvatarMotionPlaying(true);
      rendererRef.current?.setAvatarMotionPlaying(true);
      rendererRef.current?.setAvatarMotionClip(clipId);
      setRiggedAvatarStatus(prev => ({ ...prev, activeClip: clipId, motionPlaying: true }));
      rendererRef.current?.setSimLockstepActive(
        simulationSettingsRef.current.lockstepAvatarSync
      );
      // Auto-start live cloth drape physics on EVERY showcase animation in the library so fabric,
      // cordons, buttons, and zippers respond dynamically to every continuous movement!
      if (!isRunningRef.current) {
        setIsRunning(true);
      }
    },
    [setIsRunning]
  );

  const toggleAvatarMotionPlaying = useCallback(() => {
    setAvatarMotionPlaying(prev => {
      const next = !prev;
      avatarMotionPlayingRef.current = next;
      rendererRef.current?.setAvatarMotionPlaying(next);
      rendererRef.current?.setSimLockstepActive(
        isRunningRef.current && next && simulationSettingsRef.current.lockstepAvatarSync
      );
      setRiggedAvatarStatus(s => ({ ...s, motionPlaying: next }));
      return next;
    });
  }, []);

  const setAvatarMotionSpeed = useCallback((speed: number) => {
    const clamped = Math.max(0.25, Math.min(2.0, speed));
    setAvatarMotionSpeedState(clamped);
    rendererRef.current?.setAvatarMotionSpeed(clamped);
    setRiggedAvatarStatus(s => ({ ...s, motionSpeed: clamped }));
  }, []);

  const scrubAvatarMotion = useCallback((normalizedTime: number) => {
    const clamped = Math.max(0, Math.min(0.999, normalizedTime));
    setAvatarMotionPlaying(false);
    setAvatarMotionNormTime(clamped);
    rendererRef.current?.setAvatarMotionPlaying(false);
    rendererRef.current?.scrubAvatarMotion(clamped);
    setRiggedAvatarStatus(s => ({ ...s, motionPlaying: false, normalizedTime: clamped }));
  }, []);

  const toggleShowSkeleton = useCallback(() => {
    setShowSkeletonState(prev => {
      const next = !prev;
      rendererRef.current?.setShowSkeleton(next);
      return next;
    });
  }, []);

  const updateAvatarJoints = useCallback((patch: Partial<AvatarRigJointOverrides>) => {
    setAvatarJoints(prev => {
      const next = { ...prev, ...patch };
      rendererRef.current?.setAvatarJointOverrides(next);
      return next;
    });
  }, []);

  const resetAvatarJoints = useCallback(() => {
    const fresh = { ...DEFAULT_AVATAR_RIG_JOINTS };
    setAvatarJoints(fresh);
    rendererRef.current?.setAvatarJointOverrides(fresh);
  }, []);

  const addPin = useCallback((pinInput: Omit<ClothPin, 'id'>) => {
    setPins(prev => {
      const nextPin: ClothPin = {
        ...pinInput,
        id: `pin-${Date.now().toString(36)}-${prev.length + 1}`
      };
      const next = [...prev, nextPin];
      solverRef.current?.setPins(next);
      rendererRef.current?.setPins(next);
      setMetrics(m => ({ ...m, activePinCount: next.length }));
      return next;
    });
  }, []);

  const removePin = useCallback((pinId: string) => {
    setPins(prev => {
      const next = prev.filter(p => p.id !== pinId);
      solverRef.current?.setPins(next);
      rendererRef.current?.setPins(next);
      setMetrics(m => ({ ...m, activePinCount: next.length }));
      return next;
    });
  }, []);

  const clearPins = useCallback(() => {
    setPins([]);
    solverRef.current?.setPins([]);
    rendererRef.current?.setPins([]);
    setMetrics(m => ({ ...m, activePinCount: 0 }));
  }, []);

  const handleTackVertexClick = useCallback(
    (vertexIndex: number, pieceCode?: string) => {
      if (pendingTackVertex === null) {
        setPendingTackVertex(vertexIndex);
        return;
      }
      if (pendingTackVertex === vertexIndex) {
        setPendingTackVertex(null);
        return;
      }
      const vertexA = pendingTackVertex;
      setPendingTackVertex(null);
      setTacks(prev => {
        const nextTack: ClothTack = {
          id: `tack-${Date.now().toString(36)}-${prev.length + 1}`,
          vertexA,
          vertexB: vertexIndex,
          restLength: 0.008,
          label: `Tack #${prev.length + 1} (${pieceCode ?? 'G'})`
        };
        const next = [...prev, nextTack];
        solverRef.current?.setTacks(next);
        rendererRef.current?.setTacks(next, latestFrameRef.current?.positions);
        setMetrics(m => ({ ...m, activeTackCount: next.length }));
        return next;
      });
      if (!isRunningRef.current) {
        setIsRunning(true);
      }
    },
    [pendingTackVertex, setIsRunning]
  );

  const removeTack = useCallback(
    (tackId: string) => {
      setTacks(prev => {
        const next = prev.filter(t => t.id !== tackId);
        solverRef.current?.setTacks(next);
        rendererRef.current?.setTacks(next, latestFrameRef.current?.positions);
        setMetrics(m => ({ ...m, activeTackCount: next.length }));
        return next;
      });
    },
    []
  );

  const clearTacks = useCallback(() => {
    setPendingTackVertex(null);
    setTacks([]);
    solverRef.current?.setTacks([]);
    rendererRef.current?.setTacks([]);
    setMetrics(m => ({ ...m, activeTackCount: 0 }));
  }, []);

  const addTrimAtVertex = useCallback(
    (vertexIndex: number, pieceId = 'panel-1') => {
      setTrims(prev => {
        const nextTrim: ClothTrimAttachment = {
          id: `trim-${Date.now().toString(36)}-${prev.length + 1}`,
          kind: activeTrimKind,
          vertexIndex,
          pieceId,
          scale: 1.05,
          label: `${activeTrimKind} #${prev.length + 1}`
        };
        const next = [...prev, nextTrim];
        rendererRef.current?.setTrims(
          next,
          latestFrameRef.current?.positions,
          latestFrameRef.current?.normals
        );
        return next;
      });
    },
    [activeTrimKind]
  );

  const placeAutoTrimRow = useCallback(
    (kind: 'button-placket' | 'waist-studs') => {
      const pos = latestFrameRef.current?.positions;
      if (!pos || pos.length < 30) return;
      const nVerts = pos.length / 3;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < nVerts; i++) {
        const y = pos[i * 3 + 1];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const spanY = Math.max(0.2, maxY - minY);
      const chosenVerts: number[] = [];

      if (kind === 'button-placket') {
        // 6 evenly spaced front-center (+Z, X≈0) buttons down bodice/skirt placket
        const count = 6;
        for (let k = 0; k < count; k++) {
          const targetY = maxY - spanY * (0.1 + (k / (count - 1)) * 0.62);
          let bestIdx = -1;
          let bestScore = Infinity;
          for (let i = 0; i < nVerts; i++) {
            const x = pos[i * 3];
            const y = pos[i * 3 + 1];
            const z = pos[i * 3 + 2];
            if (z <= 0) continue; // front only
            const score = Math.abs(x) * 2.4 + Math.abs(y - targetY) * 1.8;
            if (score < bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
          if (bestIdx >= 0 && !chosenVerts.includes(bestIdx)) {
            chosenVerts.push(bestIdx);
          }
        }
      } else {
        // 12 evenly spaced circumferential waist studs around waist height
        const targetY = maxY - spanY * 0.28;
        const count = 12;
        for (let k = 0; k < count; k++) {
          const targetTheta = (k / count) * Math.PI * 2;
          let bestIdx = -1;
          let bestScore = Infinity;
          for (let i = 0; i < nVerts; i++) {
            const x = pos[i * 3];
            const y = pos[i * 3 + 1];
            const z = pos[i * 3 + 2];
            let dTheta = Math.atan2(x, z) - targetTheta;
            while (dTheta > Math.PI) dTheta -= Math.PI * 2;
            while (dTheta < -Math.PI) dTheta += Math.PI * 2;
            const score = Math.abs(dTheta) * 0.25 + Math.abs(y - targetY) * 2.2;
            if (score < bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
          if (bestIdx >= 0 && !chosenVerts.includes(bestIdx)) {
            chosenVerts.push(bestIdx);
          }
        }
      }

      const hwKind: TrimHardwareKind =
        kind === 'button-placket' ? activeTrimKind : 'pearl-stud';
      setTrims(prev => {
        const added: ClothTrimAttachment[] = chosenVerts.map((vIdx, idx) => ({
          id: `trim-row-${Date.now().toString(36)}-${idx}`,
          kind: hwKind,
          vertexIndex: vIdx,
          pieceId: 'panel-1',
          scale: kind === 'waist-studs' ? 0.92 : 1.05,
          label: `${kind === 'button-placket' ? 'Placket' : 'Waist Stud'} #${idx + 1}`
        }));
        const next = [...prev, ...added];
        rendererRef.current?.setTrims(
          next,
          latestFrameRef.current?.positions,
          latestFrameRef.current?.normals
        );
        return next;
      });
    },
    [activeTrimKind]
  );

  const clearTrims = useCallback(() => {
    setTrims([]);
    rendererRef.current?.setTrims([]);
  }, []);

  const handleMeasureVertexClick = useCallback(
    (vertexIndex: number) => {
      if (pendingMeasureVertex === null) {
        setPendingMeasureVertex(vertexIndex);
        return;
      }
      if (pendingMeasureVertex === vertexIndex) {
        setPendingMeasureVertex(null);
        return;
      }
      const vA = pendingMeasureVertex;
      setPendingMeasureVertex(null);
      const curFrame = latestFrameRef.current;
      const lengthCm = curFrame
        ? computeSurfaceArcDistanceCm(curFrame.positions, vA, vertexIndex)
        : 0;
      setTapeMeasures(prev => {
        const nextMeasure: SurfaceTapeMeasure = {
          id: `tape-${Date.now().toString(36)}-${prev.length + 1}`,
          vertexA: vA,
          vertexB: vertexIndex,
          lengthCm,
          label: `${lengthCm.toFixed(1)} cm`
        };
        const next = [...prev, nextMeasure];
        rendererRef.current?.setTapeMeasures(next, latestFrameRef.current?.positions);
        return next;
      });
    },
    [pendingMeasureVertex]
  );

  const clearTapeMeasures = useCallback(() => {
    setPendingMeasureVertex(null);
    setTapeMeasures([]);
    rendererRef.current?.setTapeMeasures([]);
  }, []);

  const setGrabHandle = useCallback(
    (handle: SimulationGrabHandle | null) => {
      solverRef.current?.setGrabHandle(handle);
      if (handle && !isRunningRef.current) {
        setIsRunning(true);
      }
    },
    [setIsRunning]
  );

  const triggerPausedStepFeedback = useCallback(() => {
    if (!isRunningRef.current) {
      void solverRef.current?.step(activeRevisionRef.current, 1 / 60).then(frame => {
        if (!frame) return;
        const renderer = rendererRef.current;
        if (renderer && riggedAvatarPresetRef.current !== 'dress-form') {
          renderer.projectClothOutsideAvatarSurface(
            frame.positions,
            collisionClearanceMRef.current,
            frame.indices ?? activeIndicesRef.current,
            frame.outwardDirs ?? activeOutwardDirsRef.current,
            false,
            frame.lockedSeamPairs ?? activeLockedSeamPairsRef.current
          );
        }
        latestPositionsRef.current = frame.positions;
        setLatestFrame(frame);
        setMetrics(frame.metrics);
        renderer?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
      });
    }
  }, [selectedFabric]);

  const applySteamStroke = useCallback(
    (stroke: SteamBrushStroke) => {
      solverRef.current?.applySteamStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applyElasticStroke = useCallback(
    (stroke: ElasticGatherStroke) => {
      solverRef.current?.applyElasticStroke(stroke);
      if (!isRunningRef.current) setIsRunning(true);
    },
    [setIsRunning]
  );

  const applyFoldStroke = useCallback(
    (stroke: FoldCreaseStroke) => {
      solverRef.current?.applyFoldStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const updatePhysicsEnv = useCallback(
    (patch: Partial<PhysicsEnvironmentConfig>) => {
      setPhysicsEnv(prev => {
        const next = { ...prev, ...patch };
        solverRef.current?.setPhysicsEnvironment(next);
        if (patch.avatarSoftTissueBounce !== undefined) {
          rendererRef.current?.setAvatarSoftTissueBounce(patch.avatarSoftTissueBounce);
        }
        if (
          patch.avatarMaxRelaxScale !== undefined ||
          patch.avatarGarmentSqueezeScale !== undefined ||
          patch.avatarSoftTissueBounce !== undefined
        ) {
          rendererRef.current?.setReactiveSkinConfig({
            maxRelaxScale: next.avatarMaxRelaxScale ?? 1.0,
            garmentSqueezeScale: next.avatarGarmentSqueezeScale ?? 1.15,
            tissueSoftnessScale: Math.max(0.35, Math.min(2.0, next.avatarSoftTissueBounce ?? 1.15))
          });
        }
        return next;
      });
      if (patch.gravityPreset !== undefined) {
        const mappedGravity = gravityPresetToGravityY(patch.gravityPreset);
        setSolverParams(prev => {
          const next = clampClothSolverParams({ gravityY: mappedGravity }, prev);
          solverRef.current?.setSolverParams(next);
          return next;
        });
      }
      if (
        patch.avatarSoftTissueBounce === undefined &&
        patch.avatarMaxRelaxScale === undefined &&
        patch.avatarGarmentSqueezeScale === undefined &&
        !isRunningRef.current
      ) {
        setIsRunning(true);
      }
    },
    [setIsRunning]
  );

  const updateSimulationSettings = useCallback((patch: Partial<SimulationSettingsConfig>) => {
    setSimulationSettings(prev => {
      const next = clampSimulationSettings(patch, prev);
      simulationSettingsRef.current = next;
      try {
        window.localStorage.setItem(SIM_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      rendererRef.current?.applyRenderSettings(next);
      rendererRef.current?.setSimLockstepActive(isRunningRef.current && next.lockstepAvatarSync);
      solverRef.current?.setFitMapMode(
        isFitHeatmapMode(visualizationModeRef.current),
        next.fitMapUpdateInterval
      );
      if (!next.adaptiveFpsBoost && adaptivePressureRef.current) {
        adaptivePressureRef.current = false;
        adaptiveEffectiveSubstepsRef.current = null;
        setAdaptiveBoostActive(false);
        solverRef.current?.setSolverParams(solverParamsRef.current);
      }
      return next;
    });
  }, []);

  const resetSimulationSettings = useCallback(() => {
    const fresh = { ...DEFAULT_SIMULATION_SETTINGS };
    simulationSettingsRef.current = fresh;
    setSimulationSettings(fresh);
    try {
      window.localStorage.removeItem(SIM_SETTINGS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    adaptivePressureRef.current = false;
    adaptiveEffectiveSubstepsRef.current = null;
    setAdaptiveBoostActive(false);
    rendererRef.current?.applyRenderSettings(fresh);
    rendererRef.current?.setSimLockstepActive(isRunningRef.current && fresh.lockstepAvatarSync);
    solverRef.current?.setFitMapMode(
      isFitHeatmapMode(visualizationModeRef.current),
      fresh.fitMapUpdateInterval
    );
    solverRef.current?.setSolverParams(solverParamsRef.current);
  }, []);

  const openSettingsMenu = useCallback((tab?: SimulationSettingsTab) => {
    if (tab) {
      setSettingsActiveTab(tab);
    }
    setSettingsMenuOpen(true);
  }, []);

  const updateSolverParams = useCallback((patch: Partial<ClothSolverParams>) => {
    setSolverQualityPreset('custom');
    adaptiveEffectiveSubstepsRef.current = null;
    setSolverParams(prev => {
      const next = clampClothSolverParams(patch, prev);
      solverParamsRef.current = next;
      solverRef.current?.setSolverParams(next);
      return next;
    });
  }, []);

  const applySolverQualityPreset = useCallback(
    (preset: ClothSolverQualityPreset) => {
      const def = CLOTH_SOLVER_PRESETS[preset];
      setSolverQualityPreset(preset);
      adaptiveEffectiveSubstepsRef.current = null;
      setSolverParams(def.params);
      solverParamsRef.current = def.params;
      solverRef.current?.setSolverParams(def.params);
      setParticleDistanceMm(def.particleDistanceMm);
      updateConstruction({ selfCollision: def.selfCollision });
      updatePhysicsOverride({ collisionThicknessMm: def.collisionThicknessMm });
      if (def.recommendedSettings) {
        updateSimulationSettings(def.recommendedSettings);
      }
    },
    [updateConstruction, updatePhysicsOverride, updateSimulationSettings]
  );

  const resetSolverParams = useCallback(() => {
    const def = CLOTH_SOLVER_PRESETS.balanced;
    setSolverQualityPreset('balanced');
    adaptiveEffectiveSubstepsRef.current = null;
    setSolverParams(def.params);
    solverParamsRef.current = def.params;
    solverRef.current?.setSolverParams(def.params);
    setPhysicsEnv({ ...DEFAULT_PHYSICS_ENVIRONMENT });
    solverRef.current?.setPhysicsEnvironment({ ...DEFAULT_PHYSICS_ENVIRONMENT });
    rendererRef.current?.setAvatarSoftTissueBounce(
      DEFAULT_PHYSICS_ENVIRONMENT.avatarSoftTissueBounce ?? 0.85
    );
    setParticleDistanceMm(def.particleDistanceMm);
    updateConstruction({ selfCollision: def.selfCollision, internalPressureKpa: 0 });
    resetPhysicsOverride();
    resetSimulationSettings();
  }, [resetPhysicsOverride, resetSimulationSettings, updateConstruction]);

  const triggerTwirl = useCallback(
    (angularVelocityRadSec = 9.2) => {
      solverRef.current?.triggerTwirlImpulse(angularVelocityRadSec);
      if (!isRunningRef.current) setIsRunning(true);
    },
    [setIsRunning]
  );

  const toggleSymmetryMirror = useCallback(() => {
    setSymmetryMirror(prev => !prev);
  }, []);

  const toggleBlowerVortex = useCallback(() => {
    setBlowerVortex(prev => !prev);
  }, []);

  const applyCutStroke = useCallback(
    (stroke: ClothCutStroke) => {
      // Trigger live Tear-Hole Hernia Release on compressed underlying flesh so ripping a tight
      // stocking lets squeezed thigh skin immediately pop outward with underdamped jello recoil!
      const midX = (stroke.start[0] + stroke.end[0]) * 0.5;
      const midY = (stroke.start[1] + stroke.end[1]) * 0.5;
      const midZ = (stroke.start[2] + stroke.end[2]) * 0.5;
      const strokeLen = Math.hypot(
        stroke.end[0] - stroke.start[0],
        stroke.end[1] - stroke.start[1],
        stroke.end[2] - stroke.start[2]
      );
      rendererRef.current?.applyTearReleaseWindow(
        [midX, midY, midZ],
        Math.max(0.036, Math.min(0.088, Math.max(stroke.radiusM * 1.45, strokeLen * 0.58)))
      );
      void solverRef.current?.applyCutStroke(stroke).then(frame => {
        if (!frame) return;
        if (frame.indices) activeIndicesRef.current = frame.indices;
        setLatestFrame(frame);
        setMetrics(frame.metrics);
        rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
      });
      if (!isRunningRef.current) setIsRunning(true);
    },
    [selectedFabric, setIsRunning]
  );

  const applyCutoutStroke = useCallback(
    (stroke: CutoutPunchStroke) => {
      rendererRef.current?.applyTearReleaseWindow(
        stroke.center,
        Math.max(0.034, Math.min(0.09, stroke.radiusM * 1.25))
      );
      void solverRef.current?.applyCutoutStroke(stroke).then(frame => {
        if (!frame) return;
        if (frame.indices) activeIndicesRef.current = frame.indices;
        setLatestFrame(frame);
        setMetrics(frame.metrics);
        rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
      });
      if (!isRunningRef.current) setIsRunning(true);
    },
    [selectedFabric, setIsRunning]
  );

  const healCuts = useCallback(() => {
    rendererRef.current?.clearTearWindows();
    void solverRef.current?.healCuts().then(frame => {
      if (!frame) return;
      if (frame.indices) activeIndicesRef.current = frame.indices;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
    });
  }, [selectedFabric]);

  const applyRuffleStroke = useCallback(
    (stroke: RuffleGrowStroke) => {
      solverRef.current?.applyRuffleStroke(stroke);
      if (!isRunningRef.current) setIsRunning(true);
    },
    [setIsRunning]
  );

  const applyPuffStroke = useCallback(
    (stroke: PuffInflateStroke) => {
      solverRef.current?.applyPuffStroke(stroke);
      if (!isRunningRef.current) setIsRunning(true);
    },
    [setIsRunning]
  );

  const applyWetStroke = useCallback(
    (stroke: WetBrushStroke) => {
      solverRef.current?.applyWetStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applyBlowerPulse = useCallback(
    (pulse: BlowerForcePulse) => {
      solverRef.current?.applyBlowerPulse(pulse);
      if (!isRunningRef.current) setIsRunning(true);
    },
    [setIsRunning]
  );

  const applyDartStroke = useCallback(
    (stroke: DartPinchStroke) => {
      solverRef.current?.applyDartStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applyHemSculptStroke = useCallback(
    (stroke: HemSculptStroke) => {
      solverRef.current?.applyHemSculptStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applySmockStroke = useCallback(
    (stroke: SmockSculptStroke) => {
      solverRef.current?.applySmockStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applyPushBrushStroke = useCallback(
    (stroke: ClothPushBrushStroke) => {
      solverRef.current?.applyPushBrushStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applySmoothUnfoldStroke = useCallback(
    (stroke: ClothSmoothUnfoldStroke) => {
      solverRef.current?.applySmoothUnfoldStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const applyPinchFoldStroke = useCallback(
    (stroke: ClothPinchFoldStroke) => {
      solverRef.current?.applyPinchFoldStroke(stroke);
      triggerPausedStepFeedback();
    },
    [triggerPausedStepFeedback]
  );

  const autoFitGarment = useCallback(() => {
    const renderer = rendererRef.current;
    const solver = solverRef.current;
    if (!solver) return;
    if (renderer && riggedAvatarPresetRef.current !== 'dress-form') {
      void syncRiggedBodyProfileAndFit(renderer);
      return;
    }
    void solver.runAutoFitSettle(12).then(frame => {
      if (!frame) return;
      latestPositionsRef.current = frame.positions;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      renderer?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
    });
  }, [selectedFabric, syncRiggedBodyProfileAndFit]);

  const applyPaintUvStroke = useCallback((stroke: PaintUvStroke) => {
    rendererRef.current?.applyPaintUvStroke(stroke);
  }, []);

  const applySeamUvStroke = useCallback((stroke: SeamUvStroke) => {
    rendererRef.current?.applySeamUvStroke(stroke);
  }, []);

  const applyMotifUvStamp = useCallback((stamp: MotifUvStamp) => {
    rendererRef.current?.applyMotifUvStamp(stamp);
  }, []);

  const uploadCustomStampFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      setCustomStampDataUrl(dataUrl);
      setStampMotif('custom-image');
      rendererRef.current?.setCustomStampDataUrl(dataUrl);
    };
    reader.readAsDataURL(file);
  }, []);

  const clearPaintLayer = useCallback(() => {
    rendererRef.current?.clearPaintLayer();
  }, []);

  const addChalkStroke = useCallback(
    (vertexIndices: readonly number[]) => {
      if (vertexIndices.length < 2) return;
      const stroke: Chalk3DStroke = {
        id: `chalk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        colorHex: chalkColorHex,
        vertexIndices
      };
      setChalkStrokes(prev => {
        const next = [...prev, stroke];
        rendererRef.current?.setChalkStrokes(next, latestFrameRef.current?.positions);
        return next;
      });
    },
    [chalkColorHex]
  );

  const cutAlongChalk = useCallback(() => {
    if (chalkStrokes.length === 0) return;
    const allVerts = chalkStrokes.flatMap(s => [...s.vertexIndices]);
    void solverRef.current?.cutAlongVertices(allVerts, 0.032).then(frame => {
      if (!frame) return;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
    });
    setChalkStrokes([]);
    rendererRef.current?.setChalkStrokes([]);
    if (!isRunningRef.current) setIsRunning(true);
  }, [chalkStrokes, selectedFabric, setIsRunning]);

  const gatherAlongChalk = useCallback(() => {
    if (chalkStrokes.length === 0) return;
    for (const s of chalkStrokes) {
      solverRef.current?.gatherAlongVertices(s.vertexIndices, elasticRatio);
    }
    if (!isRunningRef.current) setIsRunning(true);
  }, [chalkStrokes, elasticRatio, setIsRunning]);

  const clearChalkStrokes = useCallback(() => {
    setChalkStrokes([]);
    rendererRef.current?.setChalkStrokes([]);
  }, []);

  const addCinchBeltAtY = useCallback(
    (yLevel: number) => {
      const clampedY = Math.max(0.32, Math.min(1.36, yLevel));
      const belt: CinchBeltConstraint = {
        id: `cinch-${Date.now()}`,
        yLevel: clampedY,
        radiusScale: cinchTightness,
        colorHex: '#C8A054'
      };
      setCinchBelts(prev => {
        // Replace any nearby belt within 5cm vertically or append up to 3 belts
        const filtered = prev.filter(b => Math.abs(b.yLevel - clampedY) > 0.05).slice(-2);
        const next = [...filtered, belt];
        solverRef.current?.setCinchBelts(next);
        rendererRef.current?.setCinchBelts(next, effectiveMeasurements);
        return next;
      });
      if (!isRunningRef.current) setIsRunning(true);
    },
    [cinchTightness, effectiveMeasurements, setIsRunning]
  );

  const clearCinchBelts = useCallback(() => {
    setCinchBelts([]);
    solverRef.current?.setCinchBelts([]);
    rendererRef.current?.setCinchBelts([]);
  }, []);

  const saveCurrentLook = useCallback(
    (customName?: string) => {
      const thumb = rendererRef.current?.captureSnapshotDataUrl() ?? null;
      setSavedLooks(prev => {
        const nextIndex = prev.length + 1;
        const label =
          customName?.trim() ||
          `${construction.modularDesign?.enabled ? construction.modularDesign.skirtCut : construction.archetype} #${nextIndex}`;
        const look: SavedDesignLook = {
          id: `look-${Date.now().toString(36)}-${nextIndex}`,
          name: label,
          createdAt: Date.now(),
          fabricId: selectedFabricId,
          physicsOverride: { ...physicsOverride },
          construction: {
            ...construction,
            modularDesign: construction.modularDesign ? { ...construction.modularDesign } : undefined
          },
          thumbnailDataUrl: thumb
        };
        return [look, ...prev].slice(0, 8);
      });
    },
    [construction, physicsOverride, selectedFabricId]
  );

  const applySavedLook = useCallback(
    (lookId: string) => {
      const found = savedLooks.find(l => l.id === lookId);
      if (!found) return;
      setSelectedFabricIdState(found.fabricId);
      const fabricObj =
        getSimulationFabricById(found.fabricId) ?? EXTENDED_SIMULATION_FABRICS[0];
      setPhysicsOverride({ ...found.physicsOverride });
      solverRef.current?.updateFabric(fabricObj, found.physicsOverride);
      const nextCons: GarmentConstructionOverride = {
        ...found.construction,
        modularDesign: found.construction.modularDesign
          ? { ...found.construction.modularDesign }
          : undefined
      };
      setConstruction(nextCons);
      solverRef.current?.updateConstruction(nextCons);
    },
    [savedLooks]
  );

  const deleteSavedLook = useCallback((lookId: string) => {
    setSavedLooks(prev => prev.filter(l => l.id !== lookId));
  }, []);

  const saveVisualSnapshot = useCallback(() => {
    const dataUrl = rendererRef.current?.captureSnapshotDataUrl();
    if (!dataUrl) return;
    setSnapshots(prev => [
      { id: `snap-${Date.now()}`, label: `Look ${prev.length + 1}`, dataUrl },
      ...prev.slice(0, 3)
    ]);
  }, []);

  const clearVisualSnapshots = useCallback(() => {
    setSnapshots([]);
  }, []);

  const toggleSceneFlag = useCallback(
    (
      key:
        | 'showAvatar'
        | 'showGarment'
        | 'showPins'
        | 'showStudioGrid'
        | 'showSeamLines'
        | 'showArrangementPoints'
        | 'showCollisionMesh'
    ) => {
      setSceneVisibility(prev => {
        const next: SceneVisibilityFlags = {
          ...prev,
          [key]: !prev[key]
        };
        rendererRef.current?.setSceneVisibility(next);
        return next;
      });
    },
    []
  );

  const togglePieceVisibility = useCallback((pieceId: string) => {
    setSceneVisibility(prev => {
      const nextHidden = new Set(prev.hiddenPieceIds);
      if (nextHidden.has(pieceId)) {
        nextHidden.delete(pieceId);
      } else {
        nextHidden.add(pieceId);
      }
      const next: SceneVisibilityFlags = {
        ...prev,
        hiddenPieceIds: nextHidden
      };
      rendererRef.current?.setSceneVisibility(next);
      return next;
    });
  }, []);

  const enterProposalPreview = useCallback(() => {
    setPreviewSnapshotOrigin({
      specRev: currentSpecRev,
      measSig: currentMeasSig,
      proposalKey: currentProposalKey
    });
    setMeshSource('proposal-preview');
  }, [currentSpecRev, currentMeasSig, currentProposalKey]);

  const returnToBaseline = useCallback(() => {
    setPreviewSnapshotOrigin(null);
    setMeshSource('baseline');
  }, []);

  const toggleBenchmarksDrawer = useCallback(() => {
    setBenchmarksDrawerOpen(prev => !prev);
  }, []);

  const toggleTextileLab = useCallback(() => {
    setTextileLabOpen(prev => !prev);
  }, []);

  const applyTextileLabFabric = useCallback(
    (preset: SimulationFabricPreset, pieceId?: string) => {
      registerDynamicSimulationFabric(preset);
      setFsseFabricRevision(r => r + 1);
      if (pieceId) {
        const nextDoc = setPattern2DPieceMaterial(pattern2DDocumentRef.current, pieceId, {
          fabricId: preset.id,
          colorHex: preset.visual.baseHex
        });
        pattern2DDocumentRef.current = nextDoc;
        setPattern2DDocumentState(nextDoc);
        flashStudioNotice(`Assigned FSSE textile "${preset.shortName}" to pattern piece`);
      } else {
        setSelectedFabricId(preset.id);
        flashStudioNotice(`Applied FSSE textile "${preset.shortName}" to active 3D garment`);
      }
    },
    [setSelectedFabricId, flashStudioNotice]
  );

  const setCameraPreset = useCallback((preset: SimulationCameraPreset) => {
    rendererRef.current?.setCameraPreset(preset);
  }, []);

  const captureSnapshot = useCallback(() => {
    return rendererRef.current?.captureSnapshotDataUrl() ?? null;
  }, []);

  const exportOBJ = useCallback(() => {
    return rendererRef.current?.exportGarmentOBJ() ?? null;
  }, []);

  const exportGLB = useCallback(() => {
    return rendererRef.current?.exportGarmentGLB() ?? Promise.resolve(null);
  }, []);

  const exportTexturePng = useCallback(() => {
    return rendererRef.current?.exportPaintTextureDataUrl() ?? null;
  }, []);

  const triggerDownloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadGarmentObj = useCallback(() => {
    const obj = rendererRef.current?.exportGarmentOBJ();
    if (!obj) return;
    triggerDownloadBlob(new Blob([obj], { type: 'text/plain;charset=utf-8' }), 'patroner-garment.obj');
  }, []);

  const downloadGarmentGlb = useCallback(() => {
    void rendererRef.current?.exportGarmentGLB().then(blob => {
      if (!blob) return;
      triggerDownloadBlob(blob, 'patroner-garment.glb');
    });
  }, []);

  const downloadTexturePng = useCallback(() => {
    const dataUrl = rendererRef.current?.exportPaintTextureDataUrl();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'patroner-garment-uv.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const downloadBakedMdd = useCallback(() => {
    const cache = bakeCacheRef.current;
    if (cache.getFrameCount() === 0 || cache.getVertexCount() === 0) return;
    const buffer = encodeBakeCacheToMdd(cache);
    triggerDownloadBlob(
      new Blob([buffer], { type: 'application/octet-stream' }),
      `patroner-cloth-bake-${cache.getFrameCount()}f-${cache.getFps()}fps.mdd`
    );
  }, []);

  const attachRenderer = useCallback(
    (renderer: RendererPort | null) => {
      rendererRef.current = renderer;
      if (!renderer) {
        attachedRendererInstanceRef.current = null;
        return;
      }

      const isFreshRenderer = attachedRendererInstanceRef.current !== renderer;
      if (isFreshRenderer) {
        attachedRendererInstanceRef.current = renderer;
        renderer.setAvatarMotionTimeCallback(normT => {
          setAvatarMotionNormTime(normT);
        });
        renderer.setRenderFpsCallback((nextFps, nextFrameMs) => {
          setRenderFps(nextFps);
          setRenderFrameMs(nextFrameMs);
        });
        renderer.setShowSkeleton(showSkeleton);
        renderer.setAvatarStudioFinish(avatarStudioFinish);
        renderer.setAvatarMotionSpeed(avatarMotionSpeed);
        renderer.setAvatarMotionPlaying(avatarMotionPlaying);
        renderer.setAvatarJointOverrides(avatarJoints);
        renderer.setAvatarSoftTissueBounce(physicsEnv.avatarSoftTissueBounce ?? 1.15);
        renderer.setReactiveSkinConfig({
          maxRelaxScale: physicsEnv.avatarMaxRelaxScale ?? 1.0,
          garmentSqueezeScale: physicsEnv.avatarGarmentSqueezeScale ?? 1.15,
          tissueSoftnessScale: Math.max(0.35, Math.min(2.0, physicsEnv.avatarSoftTissueBounce ?? 1.15))
        });
        if (riggedAvatarPreset !== 'custom-glb') {
          void renderer.setRiggedAvatarPreset(riggedAvatarPreset).then(status => {
            setRiggedAvatarStatus(status);
            if (riggedAvatarPreset !== 'dress-form') {
              renderer.setAvatarMorphOverride(avatarMorph);
              renderer.setAvatarMotionClip(avatarMotionClip);
              void syncRiggedBodyProfileAndFit(renderer);
            }
          });
        }
      }

      renderer.applyRenderSettings(simulationSettingsRef.current);
      renderer.setSimLockstepActive(
        isRunningRef.current && simulationSettingsRef.current.lockstepAvatarSync
      );
      renderer.updateAvatarMeasurements(effectiveMeasurementsRef.current, poseId, avatarStyle);
      renderer.setSceneVisibility(sceneVisibility);
      renderer.setVisualizationMode(visualizationMode);
      renderer.setLightingPreset(lightingPreset);
      renderer.setStageEnvironment?.(stageEnvironmentRef.current);
      renderer.setTurntableEnabled(turntableEnabled);
      renderer.setWindVisual(wind);
      renderer.setPins(pins);
      const curFrame = latestFrameRef.current;
      renderer.setTacks(tacks, curFrame?.positions);
      renderer.setTrims(trims, curFrame?.positions, curFrame?.normals);
      renderer.setTapeMeasures(tapeMeasures, curFrame?.positions);
      renderer.setChalkStrokes(chalkStrokes, curFrame?.positions);
      renderer.setCinchBelts(cinchBelts, effectiveMeasurementsRef.current);
      const { renderStyles } = buildLayerPhysicsAndRenderStyles(
        equippedGarmentsRef.current,
        selectedFabric,
        physicsOverride
      );
      renderer.setGarmentLayerStyles?.(renderStyles);
      if (curFrame) {
        renderer.updateGarmentMesh(curFrame, selectedFabric, appearanceRef.current);
      } else {
        void initializeSolverForCurrentState();
      }
    },
    [
      poseId,
      avatarStyle,
      sceneVisibility,
      visualizationMode,
      lightingPreset,
      turntableEnabled,
      wind,
      pins,
      tacks,
      trims,
      tapeMeasures,
      chalkStrokes,
      cinchBelts,
      selectedFabric,
      initializeSolverForCurrentState,
      riggedAvatarPreset,
      avatarStudioFinish,
      avatarMotionClip,
      avatarMotionPlaying,
      avatarMotionSpeed,
      showSkeleton,
      avatarJoints,
      physicsEnv.avatarSoftTissueBounce,
      physicsEnv.avatarMaxRelaxScale,
      physicsEnv.avatarGarmentSqueezeScale
    ]
  );

  const value = useMemo<SimulationRuntimeContextValue>(
    () => ({
      isRunning,
      studioTool,
      visualizationMode,
      lightingPreset,
      avatarStyle,
      turntableEnabled,
      walkCycleActive,
      arrangedExploded,
      showPatternMiniMap,
      pattern2DDocument,
      pattern2DTool,
      pattern2DSelection,
      pattern2DAutoSync,
      pattern2DCustomEdited,
      canUndo: canUndoHistory(patternHistory),
      canRedo: canRedoHistory(patternHistory),
      undoLabel: patternHistory.past.length > 0 ? patternHistory.past[patternHistory.past.length - 1].label : null,
      redoLabel: patternHistory.future.length > 0 ? patternHistory.future[0].label : null,
      activeFormPreset,
      activeBooleanOp,
      activeInternalFoldAngle,
      activeInternalFoldStrength,
      activeStitchStyle,
      activeStitchColorHex,
      activeStitchLengthMm,
      activeStitchWidthMm,
      selectedPieceId3D,
      studioNotice,
      pending3DSewPieceId,
      pending3DLineStart,
      selectedFabricId,
      selectedFabric,
      fabricCatalog: EXTENDED_SIMULATION_FABRICS,
      physicsOverride,
      construction,
      physicsEnv,
      solverParams,
      solverQualityPreset,
      wind,
      strengthenActive,
      frozenActive,
      particleDistanceMm,
      steamShrinkPct,
      elasticRatio,
      foldStrength,
      activeTrimKind,
      brushRadiusM,
      grabIntensity,
      pushDirection,
      effectiveMeasurements,
      sculptStrength,
      symmetryMirror,
      paintMode,
      paintColorHex,
      chalkColorHex,
      ruffleGrowth,
      puffDelta,
      blowerVortex,
      cinchTightness,
      dartDepth,
      hemSculptDelta,
      smockPattern,
      cutoutShape,
      cutMode,
      seamDrawStyle,
      seamDrawColorHex,
      stampMotif,
      stampColorHex,
      stampRotationDeg,
      customStampDataUrl,
      savedLooks,
      avatarMorph,
      poseId,
      riggedAvatarPreset,
      riggedAvatarStatus,
      avatarStudioFinish,
      avatarMotionClip,
      avatarMotionPlaying,
      avatarMotionSpeed,
      avatarMotionNormTime,
      showSkeleton,
      avatarJoints,
      pins,
      tacks,
      trims,
      tapeMeasures,
      chalkStrokes,
      cinchBelts,
      snapshots,
      pendingTackVertex,
      pendingMeasureVertex,
      panels,
      sceneVisibility,
      meshSource,
      hasActiveProposalInAtelier,
      proposalProvenance,
      benchmarksDrawerOpen,
      textileLabOpen,
      simulationSettings,
      settingsMenuOpen,
      settingsActiveTab,
      adaptiveBoostActive,
      capabilities,
      solverBackend: solverRef.current?.solverBackend ?? 'async-fallback-xpbd',
      metrics,
      fps,
      renderFps,
      renderFrameMs,
      simFps,
      latestFrame,
      bakeBarOpen,
      bakeSettings,
      bakeSummary,
      bakeCurrentFrame,
      bakePlaybackPlaying,
      bakePlaybackSpeed,
      bakePlaybackLoop,
      bakePlaybackMode,
      togglePlayPause,
      setIsRunning,
      resetSimulation,
      setStudioTool,
      setVisualizationMode,
      setLightingPreset,
      stageEnvironment,
      updateStageEnvironment,
      resetStageEnvironment,
      setAvatarStyle,
      toggleTurntable,
      toggleWalkCycle,
      togglePatternMiniMap,
      explodePanelsToArrangement,
      triggerLiveSewPanels,
      setSelectedFabricId,
      updatePhysicsOverride,
      resetPhysicsOverride,
      updateConstruction,
      equippedGarments,
      selectedGarmentInstanceId,
      selectedGarmentLayer,
      selectGarmentLayer,
      updateGarmentLayer,
      moveGarmentLayerOrder,
      toggleGarmentLayerVisibility,
      toggleGarmentLayerFrozen,
      stackModeActive,
      setStackModeActive,
      equipOutfitPreset,
      addGarmentLayer,
      removeGarmentLayer,
      clearAllGarments,
      wearGarmentArchetype,
      updateModularDesign,
      resetModularDesign,
      resetConstruction,
      updatePhysicsEnv,
      updateSolverParams,
      applySolverQualityPreset,
      resetSolverParams,
      triggerTwirl,
      updateWind,
      toggleStrengthen,
      toggleFrozen,
      setParticleDistanceMm,
      setSteamShrinkPct,
      setElasticRatio,
      setFoldStrength,
      setActiveTrimKind,
      setBrushRadiusM,
      setGrabIntensity,
      setPushDirection,
      setSculptStrength,
      toggleSymmetryMirror,
      setPaintMode,
      setPaintColorHex,
      setChalkColorHex,
      setRuffleGrowth,
      setPuffDelta,
      toggleBlowerVortex,
      setCinchTightness,
      setDartDepth,
      setHemSculptDelta,
      setSmockPattern,
      setCutoutShape,
      setCutMode,
      setSeamDrawStyle,
      setSeamDrawColorHex,
      setStampMotif,
      setStampColorHex,
      setStampRotationDeg,
      uploadCustomStampFile,
      updateAvatarMorph,
      resetAvatarMorph,
      redraftPatternToAvatarMeasurements,
      triggerAvatarBounceTest,
      setPoseId,
      setRiggedAvatarPreset,
      setAvatarStudioFinish,
      uploadCustomAvatarFile,
      setAvatarMotionClip,
      toggleAvatarMotionPlaying,
      setAvatarMotionSpeed,
      scrubAvatarMotion,
      toggleShowSkeleton,
      updateAvatarJoints,
      resetAvatarJoints,
      addPin,
      removePin,
      clearPins,
      handleTackVertexClick,
      removeTack,
      clearTacks,
      addTrimAtVertex,
      placeAutoTrimRow,
      clearTrims,
      handleMeasureVertexClick,
      clearTapeMeasures,
      addChalkStroke,
      cutAlongChalk,
      gatherAlongChalk,
      clearChalkStrokes,
      addCinchBeltAtY,
      clearCinchBelts,
      setGrabHandle,
      applySteamStroke,
      applyElasticStroke,
      applyFoldStroke,
      applyCutStroke,
      applyCutoutStroke,
      healCuts,
      applyRuffleStroke,
      applyPuffStroke,
      applyWetStroke,
      applyBlowerPulse,
      applyDartStroke,
      applyHemSculptStroke,
      applySmockStroke,
      applyPushBrushStroke,
      applySmoothUnfoldStroke,
      applyPinchFoldStroke,
      autoFitGarment,
      applyPaintUvStroke,
      applySeamUvStroke,
      applyMotifUvStamp,
      clearPaintLayer,
      saveCurrentLook,
      applySavedLook,
      deleteSavedLook,
      saveVisualSnapshot,
      clearVisualSnapshots,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      setBenchmarksDrawerOpen,
      toggleBenchmarksDrawer,
      toggleTextileLab,
      applyTextileLabFabric,
      updateSimulationSettings,
      resetSimulationSettings,
      setSettingsMenuOpen,
      openSettingsMenu,
      setSettingsActiveTab,
      setCameraPreset,
      captureSnapshot,
      exportOBJ,
      exportGLB,
      exportTexturePng,
      downloadGarmentObj,
      downloadGarmentGlb,
      downloadTexturePng,
      setBakeBarOpen,
      toggleBakeBar,
      updateBakeSettings,
      startBakeSimulation,
      cancelBakeSimulation,
      clearBakeCache,
      toggleBakePlayback,
      setBakePlaybackPlaying,
      scrubBakeFrame,
      stepBakeFrame,
      jumpBakeFrame,
      setBakePlaybackSpeed,
      toggleBakePlaybackLoop,
      setBakePlaybackMode,
      cycleBakePlaybackMode,
      downloadBakedMdd,
      setPattern2DTool,
      setPattern2DSelection,
      setPattern2DAutoSync,
      updatePattern2DDocument,
      beginPatternHistoryBatch,
      undoPatternEdit,
      redoPatternEdit,
      setActiveFormPreset,
      setActiveBooleanOp,
      setActiveInternalFoldAngle,
      setActiveInternalFoldStrength,
      setActiveStitchStyle,
      setActiveStitchColorHex,
      setActiveStitchLengthMm,
      setActiveStitchWidthMm,
      activeButtonThreadStyle,
      setActiveButtonThreadStyle,
      activeZipperStyle,
      setActiveZipperStyle,
      activeCordonStyle,
      setActiveCordonStyle,
      activeEdgeFinishPreset,
      setActiveEdgeFinishPreset,
      activePartFabricId,
      setActivePartFabricId,
      activePartColorHex,
      setActivePartColorHex,
      activePartPrintFinish,
      setActivePartPrintFinish,
      setPieceMaterialOverride,
      splitPieceToPatchwork,
      addCraftPart,
      addOpeningHardware,
      applyStitchToAllSeams,
      applyStitchToPiecePerimeter,
      addGarmentFeature,
      updateGarmentFeature,
      deleteGarmentFeature,
      setSelectedPieceId3D,
      flashStudioNotice,
      setPending3DSewPieceId,
      setPending3DLineStart,
      createFormPiece,
      transformPiece2D,
      transformPiece3D,
      runBooleanOperation,
      addInternalLine,
      updateInternalLine,
      deleteInternalLine,
      addSewingBetweenPieces,
      syncPattern2DTo3D,
      resetPattern2DFromArchetype,
      attachRenderer,
      setRendererCapabilities: setCapabilities
    }),
    [
      isRunning,
      studioTool,
      visualizationMode,
      lightingPreset,
      avatarStyle,
      turntableEnabled,
      walkCycleActive,
      arrangedExploded,
      showPatternMiniMap,
      pattern2DDocument,
      pattern2DTool,
      pattern2DSelection,
      pattern2DAutoSync,
      pattern2DCustomEdited,
      selectedFabricId,
      selectedFabric,
      physicsOverride,
      construction,
      physicsEnv,
      solverParams,
      solverQualityPreset,
      wind,
      strengthenActive,
      frozenActive,
      particleDistanceMm,
      steamShrinkPct,
      elasticRatio,
      foldStrength,
      activeTrimKind,
      brushRadiusM,
      grabIntensity,
      pushDirection,
      effectiveMeasurements,
      sculptStrength,
      symmetryMirror,
      paintMode,
      paintColorHex,
      chalkColorHex,
      ruffleGrowth,
      puffDelta,
      blowerVortex,
      cinchTightness,
      dartDepth,
      hemSculptDelta,
      smockPattern,
      cutoutShape,
      cutMode,
      seamDrawStyle,
      seamDrawColorHex,
      stampMotif,
      stampColorHex,
      stampRotationDeg,
      customStampDataUrl,
      savedLooks,
      avatarMorph,
      poseId,
      riggedAvatarPreset,
      riggedAvatarStatus,
      avatarStudioFinish,
      avatarMotionClip,
      avatarMotionPlaying,
      avatarMotionSpeed,
      avatarMotionNormTime,
      showSkeleton,
      avatarJoints,
      pins,
      tacks,
      trims,
      tapeMeasures,
      chalkStrokes,
      cinchBelts,
      snapshots,
      pendingTackVertex,
      pendingMeasureVertex,
      panels,
      sceneVisibility,
      meshSource,
      hasActiveProposalInAtelier,
      proposalProvenance,
      benchmarksDrawerOpen,
      textileLabOpen,
      simulationSettings,
      settingsMenuOpen,
      settingsActiveTab,
      adaptiveBoostActive,
      capabilities,
      metrics,
      fps,
      renderFps,
      renderFrameMs,
      simFps,
      latestFrame,
      bakeBarOpen,
      bakeSettings,
      bakeSummary,
      bakeCurrentFrame,
      bakePlaybackPlaying,
      bakePlaybackSpeed,
      bakePlaybackLoop,
      bakePlaybackMode,
      togglePlayPause,
      setIsRunning,
      resetSimulation,
      setStudioTool,
      setVisualizationMode,
      setLightingPreset,
      stageEnvironment,
      updateStageEnvironment,
      resetStageEnvironment,
      setAvatarStyle,
      toggleTurntable,
      toggleWalkCycle,
      togglePatternMiniMap,
      explodePanelsToArrangement,
      triggerLiveSewPanels,
      setSelectedFabricId,
      updatePhysicsOverride,
      resetPhysicsOverride,
      updateConstruction,
      equippedGarments,
      selectedGarmentInstanceId,
      selectedGarmentLayer,
      selectGarmentLayer,
      updateGarmentLayer,
      moveGarmentLayerOrder,
      toggleGarmentLayerVisibility,
      toggleGarmentLayerFrozen,
      stackModeActive,
      setStackModeActive,
      equipOutfitPreset,
      addGarmentLayer,
      removeGarmentLayer,
      clearAllGarments,
      wearGarmentArchetype,
      updateModularDesign,
      resetModularDesign,
      resetConstruction,
      updatePhysicsEnv,
      updateSolverParams,
      applySolverQualityPreset,
      resetSolverParams,
      triggerTwirl,
      updateWind,
      toggleStrengthen,
      toggleFrozen,
      toggleSymmetryMirror,
      toggleBlowerVortex,
      uploadCustomStampFile,
      updateAvatarMorph,
      resetAvatarMorph,
      redraftPatternToAvatarMeasurements,
      triggerAvatarBounceTest,
      setPoseId,
      setRiggedAvatarPreset,
      setAvatarStudioFinish,
      uploadCustomAvatarFile,
      setAvatarMotionClip,
      toggleAvatarMotionPlaying,
      setAvatarMotionSpeed,
      scrubAvatarMotion,
      toggleShowSkeleton,
      updateAvatarJoints,
      resetAvatarJoints,
      addPin,
      removePin,
      clearPins,
      handleTackVertexClick,
      removeTack,
      clearTacks,
      addTrimAtVertex,
      placeAutoTrimRow,
      clearTrims,
      handleMeasureVertexClick,
      clearTapeMeasures,
      addChalkStroke,
      cutAlongChalk,
      gatherAlongChalk,
      clearChalkStrokes,
      addCinchBeltAtY,
      clearCinchBelts,
      setGrabHandle,
      applySteamStroke,
      applyElasticStroke,
      applyFoldStroke,
      applyCutStroke,
      applyCutoutStroke,
      healCuts,
      applyRuffleStroke,
      applyPuffStroke,
      applyWetStroke,
      applyBlowerPulse,
      applyDartStroke,
      applyHemSculptStroke,
      applySmockStroke,
      applyPushBrushStroke,
      applySmoothUnfoldStroke,
      applyPinchFoldStroke,
      autoFitGarment,
      applyPaintUvStroke,
      applySeamUvStroke,
      applyMotifUvStamp,
      clearPaintLayer,
      saveCurrentLook,
      applySavedLook,
      deleteSavedLook,
      saveVisualSnapshot,
      clearVisualSnapshots,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      toggleBenchmarksDrawer,
      toggleTextileLab,
      applyTextileLabFabric,
      updateSimulationSettings,
      resetSimulationSettings,
      openSettingsMenu,
      setCameraPreset,
      captureSnapshot,
      exportOBJ,
      exportGLB,
      exportTexturePng,
      downloadGarmentObj,
      downloadGarmentGlb,
      downloadTexturePng,
      toggleBakeBar,
      updateBakeSettings,
      startBakeSimulation,
      cancelBakeSimulation,
      clearBakeCache,
      toggleBakePlayback,
      setBakePlaybackPlaying,
      scrubBakeFrame,
      stepBakeFrame,
      jumpBakeFrame,
      setBakePlaybackSpeed,
      toggleBakePlaybackLoop,
      setBakePlaybackMode,
      cycleBakePlaybackMode,
      downloadBakedMdd,
      patternHistory,
      activeFormPreset,
      activeBooleanOp,
      activeInternalFoldAngle,
      activeInternalFoldStrength,
      activeStitchStyle,
      activeStitchColorHex,
      activeStitchLengthMm,
      activeStitchWidthMm,
      activeButtonThreadStyle,
      activeZipperStyle,
      activeCordonStyle,
      activeEdgeFinishPreset,
      activePartFabricId,
      activePartColorHex,
      activePartPrintFinish,
      selectedPieceId3D,
      studioNotice,
      pending3DSewPieceId,
      pending3DLineStart,
      updatePattern2DDocument,
      beginPatternHistoryBatch,
      undoPatternEdit,
      redoPatternEdit,
      setSelectedPieceId3D,
      flashStudioNotice,
      createFormPiece,
      transformPiece2D,
      transformPiece3D,
      runBooleanOperation,
      addInternalLine,
      updateInternalLine,
      deleteInternalLine,
      addSewingBetweenPieces,
      setPieceMaterialOverride,
      splitPieceToPatchwork,
      addCraftPart,
      addOpeningHardware,
      applyStitchToAllSeams,
      applyStitchToPiecePerimeter,
      addGarmentFeature,
      updateGarmentFeature,
      deleteGarmentFeature,
      syncPattern2DTo3D,
      resetPattern2DFromArchetype,
      attachRenderer
    ]
  );

  return (
    <SimulationRuntimeContext.Provider value={value}>
      {children}
    </SimulationRuntimeContext.Provider>
  );
};

export function useSimulationRuntime(): SimulationRuntimeContextValue {
  const ctx = useContext(SimulationRuntimeContext);
  if (!ctx) {
    throw new Error('useSimulationRuntime must be used inside SimulationRuntimeProvider');
  }
  return ctx;
}

export function useOptionalSimulationRuntime(): SimulationRuntimeContextValue | null {
  return useContext(SimulationRuntimeContext);
}
