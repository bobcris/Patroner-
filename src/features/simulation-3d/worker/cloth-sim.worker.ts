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
import type { Pattern2DDocument } from '../runtime/pattern-2d-cad-engine';

export type ClothWorkerRequest =
  | { type: 'INIT'; requestId: number; config: SimulationConfig; pins: readonly ClothPin[] }
  | {
      type: 'STEP';
      requestId: number;
      revisionId: number;
      dtSec: number;
      skelFrame?: SkeletonColliderFrame | null;
    }
  | { type: 'SET_FIT_MAP_MODE'; heatmapActive: boolean; intervalFrames?: number }
  | { type: 'UPDATE_FABRIC'; fabric: EnhancedFabricProperty; override?: FabricPhysicsOverride }
  | { type: 'SET_GARMENT_LAYER_PHYSICS'; layers: readonly GarmentLayerPhysicsSpec[] }
  | { type: 'UPDATE_CONSTRUCTION'; construction: GarmentConstructionOverride }
  | { type: 'SET_PHYSICS_ENV'; env: PhysicsEnvironmentConfig }
  | { type: 'SET_SOLVER_PARAMS'; params: ClothSolverParams }
  | { type: 'TWIRL_IMPULSE'; angularVelocityRadSec: number }
  | { type: 'SET_ARRANGED_EXPLODED'; requestId: number; exploded: boolean }
  | { type: 'TRIGGER_LIVE_SEW' }
  | { type: 'SET_WALK_CYCLE'; enabled: boolean }
  | { type: 'SET_PINS'; pins: readonly ClothPin[] }
  | { type: 'SET_TACKS'; tacks: readonly ClothTack[] }
  | { type: 'SET_CINCH_BELTS'; belts: readonly CinchBeltConstraint[] }
  | { type: 'SET_GRAB'; handle: SimulationGrabHandle | null }
  | { type: 'STEAM_STROKE'; stroke: SteamBrushStroke }
  | { type: 'ELASTIC_STROKE'; stroke: ElasticGatherStroke }
  | { type: 'FOLD_STROKE'; stroke: FoldCreaseStroke }
  | { type: 'CUT_STROKE'; requestId: number; stroke: ClothCutStroke }
  | { type: 'CUTOUT_STROKE'; requestId: number; stroke: CutoutPunchStroke }
  | { type: 'HEAL_CUTS'; requestId: number }
  | { type: 'CUT_ALONG_VERTICES'; requestId: number; vertexIndices: readonly number[]; radiusM?: number }
  | { type: 'GATHER_ALONG_VERTICES'; vertexIndices: readonly number[]; ratio?: number }
  | { type: 'RUFFLE_STROKE'; stroke: RuffleGrowStroke }
  | { type: 'PUFF_STROKE'; stroke: PuffInflateStroke }
  | { type: 'WET_STROKE'; stroke: WetBrushStroke }
  | { type: 'BLOWER_PULSE'; pulse: BlowerForcePulse }
  | { type: 'DART_STROKE'; stroke: DartPinchStroke }
  | { type: 'HEM_SCULPT_STROKE'; stroke: HemSculptStroke }
  | { type: 'SMOCK_STROKE'; stroke: SmockSculptStroke }
  | { type: 'PUSH_BRUSH_STROKE'; stroke: ClothPushBrushStroke }
  | { type: 'SMOOTH_UNFOLD_STROKE'; stroke: ClothSmoothUnfoldStroke }
  | { type: 'PINCH_FOLD_STROKE'; stroke: ClothPinchFoldStroke }
  | { type: 'SET_STRENGTHEN'; active: boolean }
  | { type: 'SET_FROZEN'; active: boolean }
  | { type: 'SET_WIND'; wind: WindVectorConfig }
  | { type: 'SET_SKELETON_COLLIDERS'; frame: SkeletonColliderFrame | null }
  | { type: 'SET_AVATAR_BODY_PROFILE'; requestId: number; profile: AvatarBodyProfile | null }
  | {
      type: 'UPDATE_AVATAR_COLLIDER_PROFILE';
      profile: AvatarBodyProfile | null;
      measurements?: BodyMeasurements;
    }
  | {
      type: 'SET_PATTERN_2D_DOCUMENT';
      requestId: number;
      doc: Pattern2DDocument | null;
      arrangedExploded?: boolean;
      revisionId?: number;
    }
  | { type: 'AUTO_FIT_SETTLE'; requestId: number; iterations?: number }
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
    frame.normals.buffer as ArrayBuffer
  ];
  if (frame.stressMap.byteLength > 0) transferables.push(frame.stressMap.buffer as ArrayBuffer);
  if (frame.strainMap.byteLength > 0) transferables.push(frame.strainMap.buffer as ArrayBuffer);
  if (frame.pressureMap.byteLength > 0) transferables.push(frame.pressureMap.buffer as ArrayBuffer);
  if (frame.easeMap.byteLength > 0) transferables.push(frame.easeMap.buffer as ArrayBuffer);
  if (frame.wetnessMap && frame.wetnessMap.byteLength > 0) {
    transferables.push(frame.wetnessMap.buffer as ArrayBuffer);
  }
  if (frame.frayedThreadSegments && frame.frayedThreadSegments.byteLength > 0) {
    transferables.push(frame.frayedThreadSegments.buffer as ArrayBuffer);
  }
  if (frame.frayedThreadColors && frame.frayedThreadColors.byteLength > 0) {
    transferables.push(frame.frayedThreadColors.buffer as ArrayBuffer);
  }
  if (frame.ladderDamageMap && frame.ladderDamageMap.byteLength > 0) {
    transferables.push(frame.ladderDamageMap.buffer as ArrayBuffer);
  }
  if (frame.outwardDirs) transferables.push(frame.outwardDirs.buffer as ArrayBuffer);
  if (frame.indices) transferables.push(frame.indices.buffer as ArrayBuffer);
  if (frame.uvs) transferables.push(frame.uvs.buffer as ArrayBuffer);
  if (frame.seamEdges) transferables.push(frame.seamEdges.buffer as ArrayBuffer);
  if (frame.sewingThreadEdges) transferables.push(frame.sewingThreadEdges.buffer as ArrayBuffer);
  if (frame.lockedSeamPairs) transferables.push(frame.lockedSeamPairs.buffer as ArrayBuffer);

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
      postFrame(msg.requestId, kernel.initialize(msg.config, msg.pins));
      break;
    }
    case 'STEP': {
      if (msg.skelFrame !== undefined) {
        kernel.setSkeletonColliders(msg.skelFrame);
      }
      postFrame(msg.requestId, kernel.step(msg.revisionId, msg.dtSec));
      break;
    }
    case 'SET_FIT_MAP_MODE': {
      kernel.setFitMapMode(msg.heatmapActive, msg.intervalFrames);
      break;
    }
    case 'UPDATE_FABRIC': {
      kernel.updateFabric(msg.fabric, msg.override);
      break;
    }
    case 'SET_GARMENT_LAYER_PHYSICS': {
      kernel.setGarmentLayerPhysics(msg.layers);
      break;
    }
    case 'UPDATE_CONSTRUCTION': {
      kernel.updateConstruction(msg.construction);
      break;
    }
    case 'SET_PHYSICS_ENV': {
      kernel.setPhysicsEnvironment(msg.env);
      break;
    }
    case 'SET_SOLVER_PARAMS': {
      kernel.setSolverParams(msg.params);
      break;
    }
    case 'TWIRL_IMPULSE': {
      kernel.triggerTwirlImpulse(msg.angularVelocityRadSec);
      break;
    }
    case 'SET_ARRANGED_EXPLODED': {
      postFrame(msg.requestId, kernel.setArrangedExploded(msg.exploded));
      break;
    }
    case 'TRIGGER_LIVE_SEW': {
      kernel.triggerLiveSew();
      break;
    }
    case 'SET_WALK_CYCLE': {
      kernel.setWalkCycle(msg.enabled);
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
    case 'SET_CINCH_BELTS': {
      kernel.setCinchBelts(msg.belts);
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
    case 'ELASTIC_STROKE': {
      kernel.applyElasticStroke(msg.stroke);
      break;
    }
    case 'FOLD_STROKE': {
      kernel.applyFoldStroke(msg.stroke);
      break;
    }
    case 'CUT_STROKE': {
      postFrame(msg.requestId, kernel.applyCutStroke(msg.stroke));
      break;
    }
    case 'CUTOUT_STROKE': {
      postFrame(msg.requestId, kernel.applyCutoutStroke(msg.stroke));
      break;
    }
    case 'HEAL_CUTS': {
      postFrame(msg.requestId, kernel.healCuts());
      break;
    }
    case 'CUT_ALONG_VERTICES': {
      postFrame(msg.requestId, kernel.cutAlongVertices(msg.vertexIndices, msg.radiusM));
      break;
    }
    case 'GATHER_ALONG_VERTICES': {
      kernel.gatherAlongVertices(msg.vertexIndices, msg.ratio);
      break;
    }
    case 'RUFFLE_STROKE': {
      kernel.applyRuffleStroke(msg.stroke);
      break;
    }
    case 'PUFF_STROKE': {
      kernel.applyPuffStroke(msg.stroke);
      break;
    }
    case 'WET_STROKE': {
      kernel.applyWetStroke(msg.stroke);
      break;
    }
    case 'BLOWER_PULSE': {
      kernel.applyBlowerPulse(msg.pulse);
      break;
    }
    case 'DART_STROKE': {
      kernel.applyDartStroke(msg.stroke);
      break;
    }
    case 'HEM_SCULPT_STROKE': {
      kernel.applyHemSculptStroke(msg.stroke);
      break;
    }
    case 'SMOCK_STROKE': {
      kernel.applySmockStroke(msg.stroke);
      break;
    }
    case 'PUSH_BRUSH_STROKE': {
      kernel.applyPushBrushStroke(msg.stroke);
      break;
    }
    case 'SMOOTH_UNFOLD_STROKE': {
      kernel.applySmoothUnfoldStroke(msg.stroke);
      break;
    }
    case 'PINCH_FOLD_STROKE': {
      kernel.applyPinchFoldStroke(msg.stroke);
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
    case 'SET_SKELETON_COLLIDERS': {
      kernel.setSkeletonColliders(msg.frame);
      break;
    }
    case 'SET_AVATAR_BODY_PROFILE': {
      postFrame(msg.requestId, kernel.setAvatarBodyProfile(msg.profile));
      break;
    }
    case 'UPDATE_AVATAR_COLLIDER_PROFILE': {
      kernel.updateAvatarColliderProfile(msg.profile, msg.measurements);
      break;
    }
    case 'SET_PATTERN_2D_DOCUMENT': {
      postFrame(
        msg.requestId,
        kernel.setPattern2DDocument(msg.doc, msg.arrangedExploded, msg.revisionId)
      );
      break;
    }
    case 'AUTO_FIT_SETTLE': {
      postFrame(msg.requestId, kernel.runAutoFitSettle(msg.iterations));
      break;
    }
    case 'RESET': {
      postFrame(msg.requestId, kernel.reset());
      break;
    }
  }
};
