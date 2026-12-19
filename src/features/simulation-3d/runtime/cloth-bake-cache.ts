/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript Cloth Simulation Bake Cache, Sub-Frame Interpolator & Industry-Standard `.mdd` Exporter.
 *
 * Records deterministic lockstep cloth simulation frames (`positions`, `normals`, `avatarNormTime`,
 * `walkPhaseRad`) into compact Float32Array buffers so heavy high-resolution drapes & runway walks
 * play back at a locked 60 FPS with instant frame scrubbing, zero physics overhead, and optional
 * standard NewTek `.mdd` point-cache export (compatible with CLO3D, Marvelous Designer & Blender).
 *
 * Zero Three.js / DOM dependencies so this module runs identically in browsers and `node:test`.
 */

import type { ClothSolverParams } from '../ports/simulation-ports';

export type BakeFpsOption = 24 | 30 | 60;
export type BakePlaybackSpeed = 0.25 | 0.5 | 1 | 1.5 | 2;
export type BakePlaybackMode = 'loop' | 'once' | 'pingpong';
export type BakeModeStatus = 'idle' | 'baking' | 'ready';

export const BAKE_MIN_FRAMES = 24;
/** Up to 3,600 frames = 60s @ 60fps, 120s @ 30fps, or 150s @ 24fps */
export const BAKE_MAX_FRAMES = 3600;
export const BAKE_DURATION_PRESETS_SEC: ReadonlyArray<number> = [3, 6, 10, 15, 30, 60];

export function framesForBakeDuration(durationSec: number, fps: BakeFpsOption): number {
  if (!Number.isFinite(durationSec)) return DEFAULT_BAKE_SETTINGS.frameCount;
  return Math.max(BAKE_MIN_FRAMES, Math.min(BAKE_MAX_FRAMES, Math.round(durationSec * fps)));
}

export interface BakeSettings {
  readonly frameCount: number;
  readonly fps: BakeFpsOption;
  /** When true, runs offline bake on Max Couture settings (10x5 substeps, Full BVH, FEM + DAT + Self-Collision) and restores live settings afterward. */
  readonly maxQualitySolver: boolean;
  /** When true, uses exact every-frame BVH & anti-poke during offline bake for highest fidelity. */
  readonly highFidelityBvh: boolean;
}

export const DEFAULT_BAKE_SETTINGS: BakeSettings = {
  frameCount: 120,
  fps: 30,
  maxQualitySolver: true,
  highFidelityBvh: true
};

export interface BakedClothFrame {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly avatarNormTime: number;
  readonly walkPhaseRad: number;
  readonly stepTimeMs: number;
}

export interface BakeCacheSummary {
  readonly status: BakeModeStatus;
  readonly frameCount: number;
  readonly targetFrameCount: number;
  readonly fps: BakeFpsOption;
  readonly durationSec: number;
  readonly vertexCount: number;
  readonly memoryBytes: number;
  readonly avgBakeStepMs: number;
  readonly avatarPresetId: string;
  readonly avatarMotionClip: string;
  readonly poseId: string;
}

export interface BakedFrameSample {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly avatarNormTime: number;
  readonly walkPhaseRad: number;
  readonly frameFloat: number;
  readonly frameIndex: number;
}

export function clampBakeSettings(
  patch: Partial<BakeSettings>,
  fallback: BakeSettings = DEFAULT_BAKE_SETTINGS
): BakeSettings {
  const rawFrames =
    typeof patch.frameCount === 'number' && Number.isFinite(patch.frameCount)
      ? Math.round(patch.frameCount)
      : fallback.frameCount;
  const frameCount = Math.max(BAKE_MIN_FRAMES, Math.min(BAKE_MAX_FRAMES, rawFrames));

  const candidateFps = patch.fps ?? fallback.fps;
  const fps: BakeFpsOption =
    candidateFps === 24 || candidateFps === 30 || candidateFps === 60
      ? candidateFps
      : fallback.fps;

  const maxQualitySolver =
    typeof patch.maxQualitySolver === 'boolean'
      ? patch.maxQualitySolver
      : fallback.maxQualitySolver;

  const highFidelityBvh =
    typeof patch.highFidelityBvh === 'boolean'
      ? patch.highFidelityBvh
      : fallback.highFidelityBvh;

  return { frameCount, fps, maxQualitySolver, highFidelityBvh };
}

/**
 * Elevates active cloth solver parameters to Maximum Couture precision during offline baking
 * (10 substeps × 5 constraint iterations, NeDO FEM + Adaptive Init + DAT + Self-Collision ON)
 * while preserving user-authored gravity, stiffness, friction, and fabric material overrides.
 */
export function buildMaxQualityBakeSolverParams(base: ClothSolverParams): ClothSolverParams {
  return {
    ...base,
    substeps: Math.max(10, base.substeps),
    constraintIterations: Math.max(5, base.constraintIterations),
    selfCollisionOffsetMm: Math.max(8, base.selfCollisionOffsetMm),
    femMembrane: true,
    adaptiveInit: true,
    datCollision: true
  };
}

/**
 * Estimates RAM usage (bytes) for storing positions + normals Float32Arrays across `frameCount` frames.
 */
export function estimateBakeMemoryBytes(vertexCount: number, frameCount: number): number {
  const safeVerts = Math.max(0, Math.floor(vertexCount));
  const safeFrames = Math.max(0, Math.floor(frameCount));
  // 3 floats * 4 bytes * 2 buffers (positions + normals) = 24 bytes per vertex per frame
  return safeVerts * 24 * safeFrames;
}

export function formatBakeMemorySize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Interpolates a looping normalized animation timestamp in `[0, 1)` smoothly across the `1 -> 0` seam.
 */
export function interpolateLoopNormTime(a: number, b: number, alpha: number): number {
  const t = Math.max(0, Math.min(1, alpha));
  let diff = b - a;
  if (diff < -0.5) {
    diff += 1.0;
  } else if (diff > 0.5) {
    diff -= 1.0;
  }
  const v = a + diff * t;
  return ((v % 1) + 1) % 1;
}

/**
 * Zero-allocation cloth bake cache with sub-frame linear interpolation for buttery 60 FPS playback.
 */
export class ClothBakeCache {
  private frames: BakedClothFrame[] = [];
  private fps: BakeFpsOption = 30;
  private vertexCount = 0;
  private totalBakeStepMs = 0;
  private avatarPresetId = 'dress-form';
  private avatarMotionClip = 'idle';
  private poseId = 'CANONICAL_A_POSE';

  // Reusable zero-allocation output buffers for 60 FPS interpolated playback
  private scratchPositions = new Float32Array(0);
  private scratchNormals = new Float32Array(0);

  public beginRecording(meta: {
    readonly fps: BakeFpsOption;
    readonly avatarPresetId: string;
    readonly avatarMotionClip: string;
    readonly poseId: string;
  }): void {
    this.frames = [];
    this.fps = meta.fps;
    this.vertexCount = 0;
    this.totalBakeStepMs = 0;
    this.avatarPresetId = meta.avatarPresetId;
    this.avatarMotionClip = meta.avatarMotionClip;
    this.poseId = meta.poseId;
  }

  public appendFrame(
    positions: Float32Array,
    normals: Float32Array,
    avatarNormTime: number,
    walkPhaseRad: number,
    stepTimeMs: number
  ): number {
    const vCount = Math.floor(positions.length / 3);
    if (this.frames.length === 0) {
      this.vertexCount = vCount;
    } else if (vCount !== this.vertexCount) {
      throw new Error(
        `Bake vertex count mismatch: expected ${this.vertexCount}, received ${vCount}`
      );
    }

    const posCopy = new Float32Array(positions.length);
    posCopy.set(positions);
    const normCopy = new Float32Array(normals.length);
    normCopy.set(normals);

    this.frames.push({
      positions: posCopy,
      normals: normCopy,
      avatarNormTime: Number.isFinite(avatarNormTime) ? ((avatarNormTime % 1) + 1) % 1 : 0,
      walkPhaseRad: Number.isFinite(walkPhaseRad) ? walkPhaseRad : 0,
      stepTimeMs: Number.isFinite(stepTimeMs) ? Math.max(0, stepTimeMs) : 0
    });
    this.totalBakeStepMs += Number.isFinite(stepTimeMs) ? Math.max(0, stepTimeMs) : 0;
    return this.frames.length;
  }

  public clear(): void {
    this.frames = [];
    this.vertexCount = 0;
    this.totalBakeStepMs = 0;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public getVertexCount(): number {
    return this.vertexCount;
  }

  public getFps(): BakeFpsOption {
    return this.fps;
  }

  public getDurationSec(): number {
    if (this.frames.length <= 1) return 0;
    return (this.frames.length - 1) / this.fps;
  }

  public getFrame(index: number): BakedClothFrame | null {
    if (this.frames.length === 0) return null;
    const clamped = Math.max(0, Math.min(this.frames.length - 1, Math.floor(index)));
    return this.frames[clamped] ?? null;
  }

  public isCompatibleWithVertexCount(vertexCount: number): boolean {
    return this.frames.length > 0 && this.vertexCount === vertexCount;
  }

  public getSummary(status: BakeModeStatus, targetFrameCount: number): BakeCacheSummary {
    const n = this.frames.length;
    return {
      status,
      frameCount: n,
      targetFrameCount,
      fps: this.fps,
      durationSec: n > 1 ? (n - 1) / this.fps : 0,
      vertexCount: this.vertexCount,
      memoryBytes: estimateBakeMemoryBytes(this.vertexCount, n),
      avgBakeStepMs: n > 0 ? this.totalBakeStepMs / n : 0,
      avatarPresetId: this.avatarPresetId,
      avatarMotionClip: this.avatarMotionClip,
      poseId: this.poseId
    };
  }

  /**
   * Samples the baked cache at an arbitrary continuous frame index `frameFloat`, using exact
   * zero-copy lookup on integer frames and linear vertex/normal interpolation between frames.
   */
  public sampleAtFrameFloat(
    frameFloat: number,
    loopOrMode: boolean | BakePlaybackMode = true
  ): BakedFrameSample | null {
    const count = this.frames.length;
    if (count === 0) return null;

    if (count === 1) {
      const f0 = this.frames[0];
      return {
        positions: f0.positions,
        normals: f0.normals,
        avatarNormTime: f0.avatarNormTime,
        walkPhaseRad: f0.walkPhaseRad,
        frameFloat: 0,
        frameIndex: 0
      };
    }

    const mode: BakePlaybackMode =
      typeof loopOrMode === 'boolean' ? (loopOrMode ? 'loop' : 'once') : loopOrMode;
    const maxIdx = count - 1;
    let clamped: number;
    if (mode === 'pingpong') {
      const cycle = maxIdx * 2;
      const posInCycle = ((frameFloat % cycle) + cycle) % cycle;
      clamped = posInCycle <= maxIdx ? posInCycle : cycle - posInCycle;
    } else if (mode === 'loop') {
      clamped = ((frameFloat % maxIdx) + maxIdx) % maxIdx;
    } else {
      clamped = Math.max(0, Math.min(maxIdx, frameFloat));
    }

    const idx0 = Math.floor(clamped);
    const idx1 = Math.min(maxIdx, idx0 + 1);
    const alpha = clamped - idx0;

    const f0 = this.frames[idx0];
    if (alpha <= 1e-4 || idx0 === idx1) {
      return {
        positions: f0.positions,
        normals: f0.normals,
        avatarNormTime: f0.avatarNormTime,
        walkPhaseRad: f0.walkPhaseRad,
        frameFloat: clamped,
        frameIndex: idx0
      };
    }

    const f1 = this.frames[idx1];
    const len = f0.positions.length;
    if (this.scratchPositions.length !== len) {
      this.scratchPositions = new Float32Array(len);
      this.scratchNormals = new Float32Array(len);
    }

    const outPos = this.scratchPositions;
    const outNorm = this.scratchNormals;
    const p0 = f0.positions;
    const p1 = f1.positions;
    const n0 = f0.normals;
    const n1 = f1.normals;
    const oneMinusA = 1.0 - alpha;

    for (let i = 0; i < len; i += 3) {
      outPos[i] = p0[i] * oneMinusA + p1[i] * alpha;
      outPos[i + 1] = p0[i + 1] * oneMinusA + p1[i + 1] * alpha;
      outPos[i + 2] = p0[i + 2] * oneMinusA + p1[i + 2] * alpha;

      const nx = n0[i] * oneMinusA + n1[i] * alpha;
      const ny = n0[i + 1] * oneMinusA + n1[i + 1] * alpha;
      const nz = n0[i + 2] * oneMinusA + n1[i + 2] * alpha;
      const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nLen > 1e-6) {
        const inv = 1.0 / nLen;
        outNorm[i] = nx * inv;
        outNorm[i + 1] = ny * inv;
        outNorm[i + 2] = nz * inv;
      } else {
        outNorm[i] = n0[i];
        outNorm[i + 1] = n0[i + 1];
        outNorm[i + 2] = n0[i + 2];
      }
    }

    return {
      positions: outPos,
      normals: outNorm,
      avatarNormTime: interpolateLoopNormTime(f0.avatarNormTime, f1.avatarNormTime, alpha),
      walkPhaseRad: f0.walkPhaseRad * oneMinusA + f1.walkPhaseRad * alpha,
      frameFloat: clamped,
      frameIndex: Math.round(clamped)
    };
  }

  public sampleAtTimeSec(timeSec: number, loop = true): BakedFrameSample | null {
    return this.sampleAtFrameFloat(timeSec * this.fps, loop);
  }
}

/**
 * Encodes a `ClothBakeCache` into the standard Big-Endian NewTek `.mdd` (Motion Designer Data)
 * binary vertex cache format imported directly by CLO3D, Marvelous Designer, Blender, and Maya.
 *
 * Binary layout (all fields Big-Endian):
 *  - int32  totalFrames
 *  - int32  totalPoints (vertices)
 *  - float32[totalFrames]                frameTimesSec
 *  - float32[totalFrames * totalPoints * 3]  vertexPositions (x, y, z per point per frame)
 */
export function encodeBakeCacheToMdd(cache: ClothBakeCache): ArrayBuffer {
  const totalFrames = cache.getFrameCount();
  const totalPoints = cache.getVertexCount();
  if (totalFrames === 0 || totalPoints === 0) {
    throw new Error('Cannot export empty cloth bake cache to .mdd');
  }

  const fps = cache.getFps();
  const headerBytes = 8 + totalFrames * 4;
  const payloadBytes = totalFrames * totalPoints * 3 * 4;
  const buffer = new ArrayBuffer(headerBytes + payloadBytes);
  const view = new DataView(buffer);

  let offset = 0;
  view.setInt32(offset, totalFrames, false); // Big-Endian
  offset += 4;
  view.setInt32(offset, totalPoints, false); // Big-Endian
  offset += 4;

  for (let f = 0; f < totalFrames; f++) {
    view.setFloat32(offset, f / fps, false);
    offset += 4;
  }

  for (let f = 0; f < totalFrames; f++) {
    const frame = cache.getFrame(f)!;
    const pos = frame.positions;
    const coordCount = totalPoints * 3;
    for (let c = 0; c < coordCount; c++) {
      view.setFloat32(offset, pos[c], false);
      offset += 4;
    }
  }

  return buffer;
}
