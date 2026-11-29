/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BodyMeasurements, DesignSpecification, PatternPiece } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { AvatarPoseId } from '../../../engine/simulation';

export type SimulationVisualizationMode =
  | 'pbr-fabric'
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
  | 'top';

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
  readonly poseId: AvatarPoseId;
  readonly fabric: EnhancedFabricProperty;
  readonly pieces: readonly PatternPiece[];
  readonly gravityY: number;
  readonly substeps: number;
  readonly meshSource: 'baseline' | 'proposal-preview';
  readonly proposalScaleDelta?: number;
}

export interface SimulationMetrics {
  readonly maxStrainPct: number;
  readonly avgPressureKpa: number;
  readonly minEaseCm: number;
  readonly avgEaseCm: number;
  readonly stepTimeMs: number;
  readonly iterationCount: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly activePinCount: number;
}

export interface SimulationFrameOutput {
  readonly revisionId: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices?: Uint32Array;
  readonly uvs?: Float32Array;
  readonly strainMap: Float32Array;
  readonly pressureMap: Float32Array;
  readonly easeMap: Float32Array;
  readonly panels?: readonly GarmentPanelDescriptor[];
  readonly metrics: SimulationMetrics;
}

/**
 * Strict ClothSolverPort decoupling UI/Rendering from Solver implementation.
 * Phase 1: Web Worker TypeScript/JS XPBD-Verlet solver using transferable ArrayBuffers.
 * Future phases can plug in Rust/WASM or WebGPU compute without touching UI or RendererPort.
 */
export interface ClothSolverPort {
  readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  initialize(config: SimulationConfig, pins: readonly ClothPin[]): Promise<SimulationFrameOutput>;
  step(revisionId: number, dtSec: number): Promise<SimulationFrameOutput | null>;
  updateFabric(fabric: EnhancedFabricProperty): void;
  setPins(pins: readonly ClothPin[]): void;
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
  readonly hiddenPieceIds: ReadonlySet<string>;
}

/**
 * Strict RendererPort decoupling UI and ClothSolverPort from Three.js WebGPU/WebGL2 internals.
 */
export interface RendererPort {
  readonly capabilities: RendererCapabilityReport;
  mount(container: HTMLElement): Promise<RendererCapabilityReport>;
  updateGarmentMesh(frame: SimulationFrameOutput, fabric: EnhancedFabricProperty): void;
  updateAvatarMeasurements(measurements: BodyMeasurements, poseId: AvatarPoseId): void;
  setVisualizationMode(mode: SimulationVisualizationMode): void;
  setPins(pins: readonly ClothPin[]): void;
  setSelectedPieceId(pieceId: string | null): void;
  setSceneVisibility(flags: SceneVisibilityFlags): void;
  setCameraPreset(preset: SimulationCameraPreset): void;
  pickAtClientPoint(clientX: number, clientY: number): RendererPickHit | null;
  requestRender(): void;
  afterDraw(callback: () => void): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
