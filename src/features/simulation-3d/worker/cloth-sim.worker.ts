/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Patroner 3D Couture Studio — Dedicated Asynchronous Web Worker Cloth Solver
 *
 * Uses transferable typed-array ArrayBuffers ONLY (zero SharedArrayBuffer / COOP-COEP dependency).
 * Every frame output is versioned by `revisionId` so the main thread deterministically discards stale results.
 */

import { ClothSimKernel } from './cloth-sim-kernel';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type {
  ClothPin,
  ClothTack,
  FabricPhysicsOverride,
  SimulationConfig,
  SimulationFrameOutput,
  SimulationGrabHandle,
  SteamBrushStroke,
  WindVectorConfig
} from '../ports/simulation-ports';

export type ClothWorkerRequest =
  | { type: 'INIT'; requestId: number; config: SimulationConfig; pins: readonly ClothPin[] }
  | { type: 'STEP'; requestId: number; revisionId: number; dtSec: number }
  | { type: 'UPDATE_FABRIC'; fabric: EnhancedFabricProperty; override?: FabricPhysicsOverride }
  | { type: 'SET_PINS'; pins: readonly ClothPin[] }
  | { type: 'SET_TACKS'; tacks: readonly ClothTack[] }
  | { type: 'SET_GRAB'; handle: SimulationGrabHandle | null }
  | { type: 'STEAM_STROKE'; stroke: SteamBrushStroke }
  | { type: 'SET_STRENGTHEN'; active: boolean }
  | { type: 'SET_FROZEN'; active: boolean }
  | { type: 'SET_WIND'; wind: WindVectorConfig }
  | { type: 'RESET'; requestId: number };

export type ClothWorkerResponse = {
  readonly type: 'FRAME';
  readonly requestId: number;
  readonly frame: SimulationFrameOutput | null;
};

const kernel = new ClothSimKernel();

function postFrame(requestId: number, frame: SimulationFrameOutput | null): void {
  if (!frame) {
    (self as unknown as Worker).postMessage({
      type: 'FRAME',
      requestId,
      frame: null
    } satisfies ClothWorkerResponse);
    return;
  }

  const transferables: ArrayBuffer[] = [
    frame.positions.buffer as ArrayBuffer,
    frame.normals.buffer as ArrayBuffer,
    frame.stressMap.buffer as ArrayBuffer,
    frame.strainMap.buffer as ArrayBuffer,
    frame.pressureMap.buffer as ArrayBuffer,
    frame.easeMap.buffer as ArrayBuffer
  ];
  if (frame.indices) transferables.push(frame.indices.buffer as ArrayBuffer);
  if (frame.uvs) transferables.push(frame.uvs.buffer as ArrayBuffer);
  if (frame.seamEdges) transferables.push(frame.seamEdges.buffer as ArrayBuffer);

  (self as unknown as Worker).postMessage(
    {
      type: 'FRAME',
      requestId,
      frame
    } satisfies ClothWorkerResponse,
    transferables
  );
}

self.onmessage = (event: MessageEvent<ClothWorkerRequest>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'INIT': {
      const frame = kernel.initialize(msg.config, msg.pins);
      postFrame(msg.requestId, frame);
      break;
    }
    case 'STEP': {
      const frame = kernel.step(msg.revisionId, msg.dtSec);
      postFrame(msg.requestId, frame);
      break;
    }
    case 'UPDATE_FABRIC': {
      kernel.updateFabric(msg.fabric, msg.override);
      break;
    }
    case 'SET_PINS': {
      kernel.setPins(msg.pins);
      break;
    }
    case 'SET_TACKS': {
      kernel.setTacks(msg.tacks);
      break;
    }
    case 'SET_GRAB': {
      kernel.setGrabHandle(msg.handle);
      break;
    }
    case 'STEAM_STROKE': {
      kernel.applySteamStroke(msg.stroke);
      break;
    }
    case 'SET_STRENGTHEN': {
      kernel.setStrengthen(msg.active);
      break;
    }
    case 'SET_FROZEN': {
      kernel.setFrozen(msg.active);
      break;
    }
    case 'SET_WIND': {
      kernel.setWind(msg.wind);
      break;
    }
    case 'RESET': {
      const frame = kernel.reset();
      postFrame(msg.requestId, frame);
      break;
    }
  }
};
