/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type {
  ClothPin,
  ClothSolverPort,
  ClothTack,
  FabricPhysicsOverride,
  SimulationConfig,
  SimulationFrameOutput,
  SimulationGrabHandle,
  SteamBrushStroke,
  WindVectorConfig
} from '../ports/simulation-ports';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import type { ClothWorkerRequest, ClothWorkerResponse } from '../worker/cloth-sim.worker';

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

  public async initialize(
    config: SimulationConfig,
    pins: readonly ClothPin[]
  ): Promise<SimulationFrameOutput> {
    this.activeRevisionId = config.revisionId;

    if (this.worker && !this.disposed) {
      const requestId = this.nextRequestId++;
      const promise = new Promise<SimulationFrameOutput | null>(resolve => {
        this.pending.set(requestId, resolve);
      });
      const msg: ClothWorkerRequest = {
        type: 'INIT',
        requestId,
        config,
        pins
      };
      this.worker.postMessage(msg);
      const result = await promise;
      if (result) return result;
    }

    if (!this.fallbackKernel) this.fallbackKernel = new ClothSimKernel();
    await Promise.resolve();
    return this.fallbackKernel.initialize(config, pins);
  }

  public async step(revisionId: number, dtSec: number): Promise<SimulationFrameOutput | null> {
    if (this.disposed || revisionId !== this.activeRevisionId) return null;

    if (this.worker) {
      const requestId = this.nextRequestId++;
      const promise = new Promise<SimulationFrameOutput | null>(resolve => {
        this.pending.set(requestId, resolve);
      });
      const msg: ClothWorkerRequest = {
        type: 'STEP',
        requestId,
        revisionId,
        dtSec
      };
      this.worker.postMessage(msg);
      return promise;
    }

    if (!this.fallbackKernel) return null;
    await Promise.resolve();
    if (this.disposed || revisionId !== this.activeRevisionId) return null;
    return this.fallbackKernel.step(revisionId, dtSec);
  }

  public updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({
        type: 'UPDATE_FABRIC',
        fabric,
        override
      } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.updateFabric(fabric, override);
    }
  }

  public setPins(pins: readonly ClothPin[]): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_PINS', pins } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setPins(pins);
    }
  }

  public setTacks(tacks: readonly ClothTack[]): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_TACKS', tacks } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setTacks(tacks);
    }
  }

  public setGrabHandle(handle: SimulationGrabHandle | null): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_GRAB', handle } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setGrabHandle(handle);
    }
  }

  public applySteamStroke(stroke: SteamBrushStroke): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'STEAM_STROKE', stroke } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.applySteamStroke(stroke);
    }
  }

  public setStrengthen(active: boolean): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_STRENGTHEN', active } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setStrengthen(active);
    }
  }

  public setFrozen(active: boolean): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_FROZEN', active } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setFrozen(active);
    }
  }

  public setWind(wind: WindVectorConfig): void {
    if (this.disposed) return;
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_WIND', wind } satisfies ClothWorkerRequest);
    } else {
      this.fallbackKernel?.setWind(wind);
    }
  }

  public async reset(): Promise<SimulationFrameOutput | null> {
    if (this.disposed) return null;
    if (this.worker) {
      const requestId = this.nextRequestId++;
      const promise = new Promise<SimulationFrameOutput | null>(resolve => {
        this.pending.set(requestId, resolve);
      });
      this.worker.postMessage({ type: 'RESET', requestId } satisfies ClothWorkerRequest);
      return promise;
    }
    if (!this.fallbackKernel) return null;
    await Promise.resolve();
    return this.fallbackKernel.reset();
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
