/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type {
  AvatarBodyProfile,
  BlowerForcePulse,
  CinchBeltConstraint,
  ClothCutStroke,
  ClothPin,
  ClothPinchFoldStroke,
  ClothPushBrushStroke,
  ClothSmoothUnfoldStroke,
  ClothSolverParams,
  ClothSolverPort,
  ClothTack,
  CutoutPunchStroke,
  DartPinchStroke,
  ElasticGatherStroke,
  FabricPhysicsOverride,
  FoldCreaseStroke,
  GarmentConstructionOverride,
  GarmentLayerPhysicsSpec,
  HemSculptStroke,
  PhysicsEnvironmentConfig,
  PuffInflateStroke,
  RuffleGrowStroke,
  SimulationConfig,
  SimulationFrameOutput,
  SimulationGrabHandle,
  SkeletonColliderFrame,
  SmockSculptStroke,
  SteamBrushStroke,
  WetBrushStroke,
  WindVectorConfig
} from '../ports/simulation-ports';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import type { ClothWorkerRequest, ClothWorkerResponse } from '../worker/cloth-sim.worker';
import type { Pattern2DDocument } from './pattern-2d-cad-engine';

/**
 * Asynchronous ClothSolverPort Adapter.
 *
 * Uses a dedicated Web Worker with transferable ArrayBuffers in browsers,
 * and falls back cleanly to async microtask scheduling of `ClothSimKernel` in
 * non-Worker environments (such as Node unit tests) while preserving revision-based
 * stale-result rejection.
 */
export class WorkerClothSolverAdapter implements ClothSolverPort {
  public readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  private worker: Worker | null = null;
  private fallbackKernel: ClothSimKernel | null = null;
  private nextRequestId = 1;
  private activeRevisionId = 0;
  private pending = new Map<number, (frame: SimulationFrameOutput | null) => void>();
  private disposed = false;

  constructor(options?: { readonly forceFallback?: boolean }) {
    const canSpawnWorker =
      !options?.forceFallback &&
      typeof window !== 'undefined' &&
      typeof Worker !== 'undefined';

    if (canSpawnWorker) {
      try {
        this.worker = new Worker(
          new URL('../worker/cloth-sim.worker.ts', import.meta.url),
          { type: 'module' }
        );
        this.worker.onmessage = (event: MessageEvent<ClothWorkerResponse>) => {
          const { requestId, frame } = event.data;
          const resolver = this.pending.get(requestId);
          if (!resolver) return;
          this.pending.delete(requestId);
          if (frame && frame.revisionId !== this.activeRevisionId) {
            resolver(null);
            return;
          }
          resolver(frame);
        };
        this.worker.onerror = () => {
          this.failoverToAsyncKernel();
        };
        this.solverBackend = 'web-worker-xpbd';
        return;
      } catch {
        this.worker = null;
      }
    }

    this.fallbackKernel = new ClothSimKernel();
    this.solverBackend = 'async-fallback-xpbd';
  }

  private failoverToAsyncKernel(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (!this.fallbackKernel) {
      this.fallbackKernel = new ClothSimKernel();
    }
    for (const [, resolve] of this.pending) {
      resolve(null);
    }
    this.pending.clear();
  }

  private requestFrame(
    buildMsg: (requestId: number) => ClothWorkerRequest,
    fallback: (kernel: ClothSimKernel) => SimulationFrameOutput | null,
    transfers?: Transferable[]
  ): Promise<SimulationFrameOutput | null> {
    if (this.disposed) return Promise.resolve(null);
    if (this.worker) {
      const requestId = this.nextRequestId++;
      const promise = new Promise<SimulationFrameOutput | null>(resolve => {
        this.pending.set(requestId, resolve);
      });
      if (transfers && transfers.length > 0) {
        this.worker.postMessage(buildMsg(requestId), transfers);
      } else {
        this.worker.postMessage(buildMsg(requestId));
      }
      return promise;
    }
    if (!this.fallbackKernel) return Promise.resolve(null);
    return Promise.resolve().then(() => (this.disposed || !this.fallbackKernel ? null : fallback(this.fallbackKernel)));
  }

  private postOneWay(msg: ClothWorkerRequest, fallback: (kernel: ClothSimKernel) => void): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage(msg);
    } else if (this.fallbackKernel) {
      fallback(this.fallbackKernel);
    }
  }

  public async initialize(
    config: SimulationConfig,
    pins: readonly ClothPin[]
  ): Promise<SimulationFrameOutput> {
    this.activeRevisionId = config.revisionId;

    if (this.worker && !this.disposed) {
      const result = await this.requestFrame(
        requestId => ({ type: 'INIT', requestId, config, pins }),
        k => k.initialize(config, pins)
      );
      if (result) return result;
    }

    if (!this.fallbackKernel) this.fallbackKernel = new ClothSimKernel();
    await Promise.resolve();
    return this.fallbackKernel.initialize(config, pins);
  }

  public async step(
    revisionId: number,
    dtSec: number,
    skelFrame?: SkeletonColliderFrame | null
  ): Promise<SimulationFrameOutput | null> {
    if (this.disposed || revisionId !== this.activeRevisionId) return null;
    const transfers: Transferable[] = [];
    if (skelFrame?.surfaceContacts) {
      transfers.push(skelFrame.surfaceContacts.buffer as ArrayBuffer);
    }
    if (skelFrame?.syncedPositions) {
      transfers.push(skelFrame.syncedPositions.buffer as ArrayBuffer);
    }
    if (skelFrame?.conformalTargets) {
      transfers.push(skelFrame.conformalTargets.buffer as ArrayBuffer);
    }
    return this.requestFrame(
      requestId => ({ type: 'STEP', requestId, revisionId, dtSec, skelFrame }),
      k => {
        if (revisionId !== this.activeRevisionId) return null;
        if (skelFrame !== undefined) {
          k.setSkeletonColliders(skelFrame);
        }
        return k.step(revisionId, dtSec);
      },
      transfers
    );
  }

  public setFitMapMode(heatmapActive: boolean, intervalFrames = 8): void {
    this.postOneWay(
      { type: 'SET_FIT_MAP_MODE', heatmapActive, intervalFrames },
      k => k.setFitMapMode(heatmapActive, intervalFrames)
    );
  }

  public updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void {
    this.postOneWay({ type: 'UPDATE_FABRIC', fabric, override }, k => k.updateFabric(fabric, override));
  }

  public setGarmentLayerPhysics(layers: readonly GarmentLayerPhysicsSpec[]): void {
    this.postOneWay(
      { type: 'SET_GARMENT_LAYER_PHYSICS', layers },
      k => k.setGarmentLayerPhysics(layers)
    );
  }

  public updateConstruction(construction: GarmentConstructionOverride): void {
    this.postOneWay({ type: 'UPDATE_CONSTRUCTION', construction }, k => k.updateConstruction(construction));
  }

  public setPhysicsEnvironment(env: PhysicsEnvironmentConfig): void {
    this.postOneWay({ type: 'SET_PHYSICS_ENV', env }, k => k.setPhysicsEnvironment(env));
  }

  public setSolverParams(params: ClothSolverParams): void {
    this.postOneWay({ type: 'SET_SOLVER_PARAMS', params }, k => k.setSolverParams(params));
  }

  public triggerTwirlImpulse(angularVelocityRadSec: number): void {
    this.postOneWay(
      { type: 'TWIRL_IMPULSE', angularVelocityRadSec },
      k => k.triggerTwirlImpulse(angularVelocityRadSec)
    );
  }

  public setArrangedExploded(exploded: boolean): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'SET_ARRANGED_EXPLODED', requestId, exploded }),
      k => k.setArrangedExploded(exploded)
    );
  }

  public triggerLiveSew(): void {
    this.postOneWay({ type: 'TRIGGER_LIVE_SEW' }, k => k.triggerLiveSew());
  }

  public setWalkCycle(enabled: boolean): void {
    this.postOneWay({ type: 'SET_WALK_CYCLE', enabled }, k => k.setWalkCycle(enabled));
  }

  public setPins(pins: readonly ClothPin[]): void {
    this.postOneWay({ type: 'SET_PINS', pins }, k => k.setPins(pins));
  }

  public setTacks(tacks: readonly ClothTack[]): void {
    this.postOneWay({ type: 'SET_TACKS', tacks }, k => k.setTacks(tacks));
  }

  public setCinchBelts(belts: readonly CinchBeltConstraint[]): void {
    this.postOneWay({ type: 'SET_CINCH_BELTS', belts }, k => k.setCinchBelts(belts));
  }

  public setGrabHandle(handle: SimulationGrabHandle | null): void {
    this.postOneWay({ type: 'SET_GRAB', handle }, k => k.setGrabHandle(handle));
  }

  public applySteamStroke(stroke: SteamBrushStroke): void {
    this.postOneWay({ type: 'STEAM_STROKE', stroke }, k => k.applySteamStroke(stroke));
  }

  public applyElasticStroke(stroke: ElasticGatherStroke): void {
    this.postOneWay({ type: 'ELASTIC_STROKE', stroke }, k => k.applyElasticStroke(stroke));
  }

  public applyFoldStroke(stroke: FoldCreaseStroke): void {
    this.postOneWay({ type: 'FOLD_STROKE', stroke }, k => k.applyFoldStroke(stroke));
  }

  public applyCutStroke(stroke: ClothCutStroke): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'CUT_STROKE', requestId, stroke }),
      k => k.applyCutStroke(stroke)
    );
  }

  public applyCutoutStroke(stroke: CutoutPunchStroke): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'CUTOUT_STROKE', requestId, stroke }),
      k => k.applyCutoutStroke(stroke)
    );
  }

  public healCuts(): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'HEAL_CUTS', requestId }),
      k => k.healCuts()
    );
  }

  public cutAlongVertices(
    vertexIndices: readonly number[],
    radiusM?: number
  ): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'CUT_ALONG_VERTICES', requestId, vertexIndices, radiusM }),
      k => k.cutAlongVertices(vertexIndices, radiusM)
    );
  }

  public gatherAlongVertices(vertexIndices: readonly number[], ratio?: number): void {
    this.postOneWay(
      { type: 'GATHER_ALONG_VERTICES', vertexIndices, ratio },
      k => k.gatherAlongVertices(vertexIndices, ratio)
    );
  }

  public applyRuffleStroke(stroke: RuffleGrowStroke): void {
    this.postOneWay({ type: 'RUFFLE_STROKE', stroke }, k => k.applyRuffleStroke(stroke));
  }

  public applyPuffStroke(stroke: PuffInflateStroke): void {
    this.postOneWay({ type: 'PUFF_STROKE', stroke }, k => k.applyPuffStroke(stroke));
  }

  public applyWetStroke(stroke: WetBrushStroke): void {
    this.postOneWay({ type: 'WET_STROKE', stroke }, k => k.applyWetStroke(stroke));
  }

  public applyBlowerPulse(pulse: BlowerForcePulse): void {
    this.postOneWay({ type: 'BLOWER_PULSE', pulse }, k => k.applyBlowerPulse(pulse));
  }

  public applyDartStroke(stroke: DartPinchStroke): void {
    this.postOneWay({ type: 'DART_STROKE', stroke }, k => k.applyDartStroke(stroke));
  }

  public applyHemSculptStroke(stroke: HemSculptStroke): void {
    this.postOneWay({ type: 'HEM_SCULPT_STROKE', stroke }, k => k.applyHemSculptStroke(stroke));
  }

  public applySmockStroke(stroke: SmockSculptStroke): void {
    this.postOneWay({ type: 'SMOCK_STROKE', stroke }, k => k.applySmockStroke(stroke));
  }

  public applyPushBrushStroke(stroke: ClothPushBrushStroke): void {
    this.postOneWay({ type: 'PUSH_BRUSH_STROKE', stroke }, k => k.applyPushBrushStroke(stroke));
  }

  public applySmoothUnfoldStroke(stroke: ClothSmoothUnfoldStroke): void {
    this.postOneWay({ type: 'SMOOTH_UNFOLD_STROKE', stroke }, k => k.applySmoothUnfoldStroke(stroke));
  }

  public applyPinchFoldStroke(stroke: ClothPinchFoldStroke): void {
    this.postOneWay({ type: 'PINCH_FOLD_STROKE', stroke }, k => k.applyPinchFoldStroke(stroke));
  }

  public setStrengthen(active: boolean): void {
    this.postOneWay({ type: 'SET_STRENGTHEN', active }, k => k.setStrengthen(active));
  }

  public setFrozen(active: boolean): void {
    this.postOneWay({ type: 'SET_FROZEN', active }, k => k.setFrozen(active));
  }

  public setWind(wind: WindVectorConfig): void {
    this.postOneWay({ type: 'SET_WIND', wind }, k => k.setWind(wind));
  }

  public setSkeletonColliders(frame: SkeletonColliderFrame | null): void {
    if (this.disposed) return;
    if (this.worker) {
      const transfers: ArrayBuffer[] = [];
      if (frame?.surfaceContacts) transfers.push(frame.surfaceContacts.buffer as ArrayBuffer);
      if (frame?.syncedPositions) transfers.push(frame.syncedPositions.buffer as ArrayBuffer);
      if (frame?.conformalTargets) transfers.push(frame.conformalTargets.buffer as ArrayBuffer);
      if (transfers.length > 0) {
        this.worker.postMessage({ type: 'SET_SKELETON_COLLIDERS', frame }, transfers);
      } else {
        this.worker.postMessage({ type: 'SET_SKELETON_COLLIDERS', frame });
      }
    } else if (this.fallbackKernel) {
      this.fallbackKernel.setSkeletonColliders(frame);
    }
  }

  public setAvatarBodyProfile(profile: AvatarBodyProfile | null): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'SET_AVATAR_BODY_PROFILE', requestId, profile }),
      k => k.setAvatarBodyProfile(profile)
    );
  }

  public updateAvatarColliderProfile(
    profile: AvatarBodyProfile | null,
    measurements?: BodyMeasurements
  ): void {
    this.postOneWay(
      { type: 'UPDATE_AVATAR_COLLIDER_PROFILE', profile, measurements },
      k => k.updateAvatarColliderProfile(profile, measurements)
    );
  }

  public setPattern2DDocument(
    doc: Pattern2DDocument | null,
    arrangedExploded?: boolean,
    revisionId?: number
  ): Promise<SimulationFrameOutput | null> {
    if (revisionId !== undefined) {
      this.activeRevisionId = revisionId;
    }
    return this.requestFrame(
      requestId => ({ type: 'SET_PATTERN_2D_DOCUMENT', requestId, doc, arrangedExploded, revisionId }),
      k => k.setPattern2DDocument(doc, arrangedExploded, revisionId)
    );
  }

  public runAutoFitSettle(iterations = 14): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'AUTO_FIT_SETTLE', requestId, iterations }),
      k => k.runAutoFitSettle(iterations)
    );
  }

  public reset(): Promise<SimulationFrameOutput | null> {
    return this.requestFrame(
      requestId => ({ type: 'RESET', requestId }),
      k => k.reset()
    );
  }

  public dispose(): void {
    this.disposed = true;
    for (const [, resolve] of this.pending) {
      resolve(null);
    }
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.fallbackKernel = null;
  }
}
