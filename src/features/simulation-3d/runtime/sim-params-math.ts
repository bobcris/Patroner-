/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClothSolverParams,
  ClothSolverQualityPreset,
  GravityEnvironmentId,
  ParticleDistanceMm
} from '../ports/simulation-ports';

export const DEFAULT_CLOTH_SOLVER_PARAMS: ClothSolverParams = {
  substeps: 8,
  constraintIterations: 3,
  timeScale: 1.0,
  gravityY: -9.81,
  airDrag: 1.0,
  stretchStiffness: 1.0,
  selfCollisionOffsetMm: 11.0
};

export interface ClothSolverPresetDefinition {
  readonly id: ClothSolverQualityPreset;
  readonly label: string;
  readonly description: string;
  readonly particleDistanceMm: ParticleDistanceMm;
  readonly selfCollision: boolean;
  readonly collisionThicknessMm: number;
  readonly params: ClothSolverParams;
}

export const CLOTH_SOLVER_PRESETS: Readonly<Record<ClothSolverQualityPreset, ClothSolverPresetDefinition>> = {
  fast: {
    id: 'fast',
    label: 'Fast',
    description: 'High-FPS interactive drafting & quick silhouette previews',
    particleDistanceMm: 20,
    selfCollision: false,
    collisionThicknessMm: 10.0,
    params: {
      substeps: 4,
      constraintIterations: 2,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 11.0
    }
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Atelier real-time drape with swept limb collision',
    particleDistanceMm: 12,
    selfCollision: true,
    collisionThicknessMm: 10.5,
    params: {
      substeps: 8,
      constraintIterations: 3,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 11.0
    }
  },
  couture: {
    id: 'couture',
    label: 'Couture',
    description: 'Fine 8mm mesh with deep XPBD iterations for luxury folds',
    particleDistanceMm: 8,
    selfCollision: true,
    collisionThicknessMm: 9.5,
    params: {
      substeps: 10,
      constraintIterations: 5,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.15,
      selfCollisionOffsetMm: 10.0
    }
  }
};

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Safely merges and clamps any partial cloth solver parameter patch.
 */
export function clampClothSolverParams(
  patch: Partial<ClothSolverParams> | undefined,
  base: ClothSolverParams = DEFAULT_CLOTH_SOLVER_PARAMS
): ClothSolverParams {
  if (!patch) {
    return {
      substeps: Math.round(clamp(finiteOr(base.substeps, 8), 2, 12)),
      constraintIterations: Math.round(clamp(finiteOr(base.constraintIterations, 3), 1, 8)),
      timeScale: Number(clamp(finiteOr(base.timeScale, 1.0), 0.25, 1.5).toFixed(2)),
      gravityY: Number(clamp(finiteOr(base.gravityY, -9.81), -20.0, 5.0).toFixed(2)),
      airDrag: Number(clamp(finiteOr(base.airDrag, 1.0), 0.0, 3.0).toFixed(2)),
      stretchStiffness: Number(clamp(finiteOr(base.stretchStiffness, 1.0), 0.5, 2.0).toFixed(2)),
      selfCollisionOffsetMm: Number(
        clamp(finiteOr(base.selfCollisionOffsetMm, 11.0), 4.0, 24.0).toFixed(1)
      )
    };
  }

  return {
    substeps: Math.round(clamp(finiteOr(patch.substeps, base.substeps), 2, 12)),
    constraintIterations: Math.round(
      clamp(finiteOr(patch.constraintIterations, base.constraintIterations), 1, 8)
    ),
    timeScale: Number(clamp(finiteOr(patch.timeScale, base.timeScale), 0.25, 1.5).toFixed(2)),
    gravityY: Number(clamp(finiteOr(patch.gravityY, base.gravityY), -20.0, 5.0).toFixed(2)),
    airDrag: Number(clamp(finiteOr(patch.airDrag, base.airDrag), 0.0, 3.0).toFixed(2)),
    stretchStiffness: Number(
      clamp(finiteOr(patch.stretchStiffness, base.stretchStiffness), 0.5, 2.0).toFixed(2)
    ),
    selfCollisionOffsetMm: Number(
      clamp(finiteOr(patch.selfCollisionOffsetMm, base.selfCollisionOffsetMm), 4.0, 24.0).toFixed(1)
    )
  };
}

/**
 * Maps a named gravity environment preset to its vertical gravity acceleration (m/s^2).
 */
export function gravityPresetToGravityY(preset: GravityEnvironmentId): number {
  switch (preset) {
    case 'moon':
      return -1.62;
    case 'zero-g':
      return 0.0;
    case 'heavy':
      return -15.5;
    case 'underwater':
      return -1.15;
    case 'earth':
    default:
      return -9.81;
  }
}

export interface RollingFpsStats {
  readonly fps: number;
  readonly avgFrameMs: number;
  readonly band: 'good' | 'warn' | 'low' | 'idle';
}

/**
 * Pure rolling-window FPS calculator over frame timestamps (in ms).
 * Trims timestamps outside `[nowMs - windowMs, nowMs]` and returns smoothed FPS + avg frame time.
 */
export function computeRollingFps(
  timestamps: readonly number[],
  nowMs: number,
  windowMs = 1000
): RollingFpsStats {
  if (timestamps.length === 0 || !Number.isFinite(nowMs)) {
    return { fps: 0, avgFrameMs: 0, band: 'idle' };
  }
  const cutoff = nowMs - Math.max(200, windowMs);
  const recent: number[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    if (Number.isFinite(t) && t >= cutoff && t <= nowMs + 5) {
      recent.push(t);
    }
  }
  if (recent.length === 0) {
    return { fps: 0, avgFrameMs: 0, band: 'idle' };
  }
  if (recent.length === 1) {
    return { fps: 1, avgFrameMs: 0, band: 'low' };
  }
  const spanMs = Math.max(16, recent[recent.length - 1] - recent[0]);
  const intervals = recent.length - 1;
  const rawFps = (intervals * 1000) / spanMs;
  const fps = Math.max(1, Math.min(240, Math.round(rawFps)));
  const avgFrameMs = Number((spanMs / intervals).toFixed(1));
  const band: RollingFpsStats['band'] = fps >= 30 ? 'good' : fps >= 15 ? 'warn' : 'low';
  return { fps, avgFrameMs, band };
}

export interface LockstepTickDecision {
  /** Whether requestRender() should advance the avatar animation independently */
  readonly rendererAdvancesAvatar: boolean;
  /** Whether requestRender() should keep a competing continuous rAF loop alive for avatar motion */
  readonly rendererNeedsAvatarLoop: boolean;
  /** Clamped simulation & lockstep avatar delta time in seconds */
  readonly stepDtSec: number;
}

/**
 * Pure lockstep synchronization coordinator between the 3D avatar skeleton animation
 * and the XPBD cloth solver.
 *
 * When cloth simulation is actively running (`simLockstepActive = true`), the cloth
 * simulation step owns avatar pose advancement so the skeleton and cloth mesh are ALWAYS
 * evaluated at the exact same timestamp `t + dt` with zero animation-to-cloth collision lag.
 */
export function resolveLockstepSyncState(params: {
  readonly simLockstepActive: boolean;
  readonly riggedAvatarActive: boolean;
  readonly avatarMotionPlaying: boolean;
  readonly turntableEnabled: boolean;
  readonly rawElapsedMs: number;
}): LockstepTickDecision {
  const rendererAdvancesAvatar = params.riggedAvatarActive && !params.simLockstepActive;
  const rendererNeedsAvatarLoop =
    params.turntableEnabled ||
    (params.riggedAvatarActive && params.avatarMotionPlaying && !params.simLockstepActive);
  const rawSec = Number.isFinite(params.rawElapsedMs) && params.rawElapsedMs > 0
    ? params.rawElapsedMs / 1000
    : 1 / 60;
  // Cap single-step dt at 25ms (40Hz minimum physics step) so sudden tab switches never tunnel cloth
  const stepDtSec = Math.min(0.025, Math.max(0.008, rawSec));
  return {
    rendererAdvancesAvatar,
    rendererNeedsAvatarLoop,
    stepDtSec
  };
}
