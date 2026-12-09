/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BodyMeasurements, DesignSpecification, PatternPiece } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { AvatarPoseId } from '../../../engine/simulation';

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
  | 'grab'
  | 'pin'
  | 'tack'
  | 'steam';

export type SimulationLightingPreset =
  | 'atelier-daylight'
  | 'runway-spot'
  | 'dramatic-rim'
  | 'dark-cyclorama';

export type AvatarDisplayStyle =
  | 'linen-form'
  | 'studio-mannequin'
  | 'xray-glass'
  | 'wireframe';

export type ParticleDistanceMm = 20 | 12 | 8;

export type ExtendedAvatarPoseId =
  | AvatarPoseId
  | 'RUNWAY_STRIDE'
  | 'TAILORED_STAND';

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

export interface SimulationGrabHandle {
  readonly vertexIndex: number;
  readonly targetPos: readonly [number, number, number];
  readonly radiusM: number;
}

export interface SteamBrushStroke {
  readonly center: readonly [number, number, number];
  readonly radiusM: number;
  /** Negative shrinks cloth locally (-0.04..0), positive steams/relaxes wrinkles (0..+0.04) */
  readonly shrinkageDelta: number;
  /** 0..1 wrinkle smoothing strength */
  readonly smoothStrength: number;
}

export interface WindVectorConfig {
  readonly enabled: boolean;
  readonly speedMps: number;
  readonly azimuthDeg: number;
  readonly turbulence: number;
}

export interface FabricPhysicsOverride {
  readonly weightScale: number;
  readonly warpStretch: number;
  readonly weftStretch: number;
  readonly shearStiffness: number;
  readonly bendingStiffness: number;
  readonly damping: number;
  readonly friction: number;
  readonly seamTension: number;
  readonly thicknessMm: number;
  readonly colorwayHex: string | null;
}

export interface AvatarMorphOverride {
  readonly bustDeltaCm: number;
  readonly waistDeltaCm: number;
  readonly hipDeltaCm: number;
}

export const DEFAULT_WIND_CONFIG: WindVectorConfig = {
  enabled: false,
  speedMps: 3.2,
  azimuthDeg: 35,
  turbulence: 0.35
};

export const DEFAULT_FABRIC_PHYSICS_OVERRIDE: FabricPhysicsOverride = {
  weightScale: 1.0,
  warpStretch: 1.0,
  weftStretch: 1.0,
  shearStiffness: 1.0,
  bendingStiffness: 1.0,
  damping: 1.0,
  friction: 0.45,
  seamTension: 1.0,
  thicknessMm: 1.4,
  colorwayHex: null
};

export const DEFAULT_AVATAR_MORPH_OVERRIDE: AvatarMorphOverride = {
  bustDeltaCm: 0,
  waistDeltaCm: 0,
  hipDeltaCm: 0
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
  readonly wind?: WindVectorConfig;
  readonly strengthenActive?: boolean;
  readonly frozenActive?: boolean;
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
}

export interface SimulationFrameOutput {
  readonly revisionId: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices?: Uint32Array;
  readonly uvs?: Float32Array;
  /** Pairs of vertex indices representing 3D panel sewing & topstitch seams */
  readonly seamEdges?: Uint32Array;
  readonly stressMap: Float32Array;
  readonly strainMap: Float32Array;
  readonly pressureMap: Float32Array;
  readonly easeMap: Float32Array;
  readonly panels?: readonly GarmentPanelDescriptor[];
  readonly metrics: SimulationMetrics;
}

/**
 * Strict ClothSolverPort decoupling UI/Rendering from Solver implementation.
 * Phase 2: Anisotropic XPBD-Verlet Web Worker solver (warp/weft/shear/bending/seams/tacks/wind/steam)
 * with transferable ArrayBuffers and deterministic revision rejection.
 */
export interface ClothSolverPort {
  readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  initialize(config: SimulationConfig, pins: readonly ClothPin[]): Promise<SimulationFrameOutput>;
  step(revisionId: number, dtSec: number): Promise<SimulationFrameOutput | null>;
  updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void;
  setPins(pins: readonly ClothPin[]): void;
  setTacks(tacks: readonly ClothTack[]): void;
  setGrabHandle(handle: SimulationGrabHandle | null): void;
  applySteamStroke(stroke: SteamBrushStroke): void;
  setStrengthen(active: boolean): void;
  setFrozen(active: boolean): void;
  setWind(wind: WindVectorConfig): void;
  reset(): Promise<SimulationFrameOutput | null>;
  dispose(): void;
}

export interface RendererPickHit {
  readonly hitType: 'garment-panel' | 'avatar-zone';
  readonly pieceId?: string;
  readonly pieceCode?: string;
  readonly panelName?: string;
  readonly zoneId?: string;
  readonly zoneLabel?: string;
  readonly vertexIndex?: number;
  readonly worldPoint: readonly [number, number, number];
}

export interface SceneVisibilityFlags {
  readonly showAvatar: boolean;
  readonly showGarment: boolean;
  readonly showPins: boolean;
  readonly showStudioGrid: boolean;
  readonly showSeamLines: boolean;
  readonly showArrangementPoints: boolean;
  readonly hiddenPieceIds: ReadonlySet<string>;
}

export interface GarmentAppearanceOptions {
  readonly colorwayHex: string | null;
  readonly strengthenActive: boolean;
  readonly frozenActive: boolean;
  readonly thicknessMm: number;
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
    avatarStyle?: AvatarDisplayStyle
  ): void;
  setVisualizationMode(mode: SimulationVisualizationMode): void;
  setLightingPreset(preset: SimulationLightingPreset): void;
  setTurntableEnabled(enabled: boolean): void;
  setOrbitEnabled(enabled: boolean): void;
  setPins(pins: readonly ClothPin[]): void;
  setTacks(tacks: readonly ClothTack[], positions?: Float32Array): void;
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
  requestRender(): void;
  afterDraw(callback: () => void): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
