/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClothSolverParams,
  ClothSolverQualityPreset,
  GravityEnvironmentId,
  ParticleDistanceMm,
  ShadowQualityId,
  SimulationSettingsConfig,
  SurfaceCollisionQuality,
  ViewportRenderQuality
} from '../ports/simulation-ports';

export const DEFAULT_CLOTH_SOLVER_PARAMS: ClothSolverParams = {
  substeps: 6,
  constraintIterations: 3,
  timeScale: 1.0,
  gravityY: -9.81,
  airDrag: 1.0,
  stretchStiffness: 1.0,
  selfCollisionOffsetMm: 11.0,
  adaptiveInit: true,
  femMembrane: true,
  datCollision: true,
  edgeEdgeCollision: false,
  executionProfile: 'interactive'
};

export const DEFAULT_SIMULATION_SETTINGS: SimulationSettingsConfig = {
  pixelRatioCap: 1.25,
  shadowQuality: 'medium',
  renderQuality: 'pbr',
  surfaceCollisionMode: 'exact',
  bvhContactStride: 1,
  postStepSurfaceProjection: true,
  lockstepAvatarSync: true,
  adaptiveFpsBoost: false,
  showFpsHud: false,
  fitMapUpdateInterval: 8
};

export interface ClothSolverPresetDefinition {
  readonly id: ClothSolverQualityPreset;
  readonly label: string;
  readonly description: string;
  readonly particleDistanceMm: ParticleDistanceMm;
  readonly selfCollision: boolean;
  readonly collisionThicknessMm: number;
  readonly params: ClothSolverParams;
  readonly recommendedSettings: Partial<SimulationSettingsConfig>;
}

export const CLOTH_SOLVER_PRESETS: Readonly<Record<ClothSolverQualityPreset, ClothSolverPresetDefinition>> = {
  turbo: {
    id: 'turbo',
    label: 'Turbo',
    description: 'Maximum 60+ FPS with fast capsule collision and matte shading',
    particleDistanceMm: 20,
    selfCollision: false,
    collisionThicknessMm: 1.4,
    params: {
      substeps: 3,
      constraintIterations: 1,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 11.0,
      adaptiveInit: true,
      femMembrane: false,
      datCollision: false
    },
    recommendedSettings: {
      pixelRatioCap: 1.0,
      shadowQuality: 'off',
      renderQuality: 'fast-matte',
      surfaceCollisionMode: 'capsules-only',
      bvhContactStride: 3,
      postStepSurfaceProjection: false,
      fitMapUpdateInterval: 12
    }
  },
  fast: {
    id: 'fast',
    label: 'Fast',
    description: 'High-FPS interactive drafting & smooth real-time walk cycles',
    particleDistanceMm: 20,
    selfCollision: false,
    collisionThicknessMm: 0.9,
    params: {
      substeps: 4,
      constraintIterations: 2,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 11.0,
      adaptiveInit: true,
      femMembrane: true,
      datCollision: false
    },
    recommendedSettings: {
      pixelRatioCap: 1.0,
      shadowQuality: 'low',
      renderQuality: 'pbr',
      surfaceCollisionMode: 'balanced-fast',
      bvhContactStride: 2,
      postStepSurfaceProjection: true,
      fitMapUpdateInterval: 10
    }
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Atelier real-time drape with NeDO FEM, adaptive warm-start & DAT collision',
    particleDistanceMm: 12,
    selfCollision: true,
    collisionThicknessMm: 0.4,
    params: {
      substeps: 6,
      constraintIterations: 3,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 11.0,
      adaptiveInit: true,
      femMembrane: true,
      datCollision: true,
      edgeEdgeCollision: false
    },
    recommendedSettings: {
      pixelRatioCap: 1.25,
      shadowQuality: 'medium',
      renderQuality: 'pbr',
      surfaceCollisionMode: 'exact',
      bvhContactStride: 1,
      postStepSurfaceProjection: true,
      fitMapUpdateInterval: 8
    }
  },
  couture: {
    id: 'couture',
    label: 'Couture',
    description: 'Fine 8mm mesh with full NeDO FEM, DAT separating-plane collision & exact BVH',
    particleDistanceMm: 8,
    selfCollision: true,
    collisionThicknessMm: 0.3,
    params: {
      substeps: 10,
      constraintIterations: 5,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.15,
      selfCollisionOffsetMm: 10.0,
      adaptiveInit: true,
      femMembrane: true,
      datCollision: true,
      edgeEdgeCollision: true,
      executionProfile: 'interactive'
    },
    recommendedSettings: {
      pixelRatioCap: 1.5,
      shadowQuality: 'high',
      renderQuality: 'pbr',
      surfaceCollisionMode: 'exact',
      bvhContactStride: 1,
      postStepSurfaceProjection: true,
      fitMapUpdateInterval: 4
    }
  },
  engineering: {
    id: 'engineering',
    label: 'Engineering SI',
    description: 'High-accuracy SI XPBD + orthotropic FEM + full VT/EE DAT collision & every-frame metrology',
    particleDistanceMm: 6,
    selfCollision: true,
    collisionThicknessMm: 0.25,
    params: {
      substeps: 14,
      constraintIterations: 8,
      timeScale: 1.0,
      gravityY: -9.81,
      airDrag: 1.0,
      stretchStiffness: 1.0,
      selfCollisionOffsetMm: 8.0,
      adaptiveInit: true,
      femMembrane: true,
      datCollision: true,
      edgeEdgeCollision: true,
      executionProfile: 'engineering'
    },
    recommendedSettings: {
      pixelRatioCap: 1.5,
      shadowQuality: 'high',
      renderQuality: 'pbr',
      surfaceCollisionMode: 'exact',
      bvhContactStride: 1,
      postStepSurfaceProjection: true,
      adaptiveFpsBoost: false,
      fitMapUpdateInterval: 1
    }
  }
};

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const VALID_SHADOW_QUALITIES: ReadonlySet<ShadowQualityId> = new Set(['off', 'low', 'medium', 'high']);
const VALID_RENDER_QUALITIES: ReadonlySet<ViewportRenderQuality> = new Set(['pbr', 'fast-matte']);
const VALID_COLLISION_MODES: ReadonlySet<SurfaceCollisionQuality> = new Set([
  'exact',
  'balanced-fast',
  'capsules-only'
]);

/**
 * Safely merges and clamps any partial 3D Simulation Settings configuration patch.
 */
export function clampSimulationSettings(
  patch: Partial<SimulationSettingsConfig> | undefined,
  base: SimulationSettingsConfig = DEFAULT_SIMULATION_SETTINGS
): SimulationSettingsConfig {
  const src = patch ? { ...base, ...patch } : base;
  const rawStride = Math.round(finiteOr(src.bvhContactStride, base.bvhContactStride));
  const bvhContactStride: 1 | 2 | 3 = rawStride <= 1 ? 1 : rawStride >= 3 ? 3 : 2;
  return {
    pixelRatioCap: Number(clamp(finiteOr(src.pixelRatioCap, base.pixelRatioCap), 0.5, 2.0).toFixed(2)),
    shadowQuality: VALID_SHADOW_QUALITIES.has(src.shadowQuality) ? src.shadowQuality : base.shadowQuality,
    renderQuality: VALID_RENDER_QUALITIES.has(src.renderQuality) ? src.renderQuality : base.renderQuality,
    surfaceCollisionMode: VALID_COLLISION_MODES.has(src.surfaceCollisionMode)
      ? src.surfaceCollisionMode
      : base.surfaceCollisionMode,
    bvhContactStride,
    postStepSurfaceProjection:
      typeof src.postStepSurfaceProjection === 'boolean'
        ? src.postStepSurfaceProjection
        : base.postStepSurfaceProjection,
    lockstepAvatarSync:
      typeof src.lockstepAvatarSync === 'boolean' ? src.lockstepAvatarSync : base.lockstepAvatarSync,
    adaptiveFpsBoost:
      typeof src.adaptiveFpsBoost === 'boolean' ? src.adaptiveFpsBoost : base.adaptiveFpsBoost,
    showFpsHud: typeof src.showFpsHud === 'boolean' ? src.showFpsHud : base.showFpsHud,
    fitMapUpdateInterval: Math.round(
      clamp(finiteOr(src.fitMapUpdateInterval, base.fitMapUpdateInterval), 1, 16)
    )
  };
}

/**
 * Maps ShadowQualityId to WebGL directional shadow map dimensions (0 = shadows disabled).
 */
export function shadowQualityToMapSize(quality: ShadowQualityId): number {
  switch (quality) {
    case 'off':
      return 0;
    case 'low':
      return 512;
    case 'high':
      return 2048;
    case 'medium':
    default:
      return 1024;
  }
}

export interface BvhStepPolicy {
  /** Skip per-vertex BVH contact extraction on this step */
  readonly skipSurfaceContacts: boolean;
  /** Tell the worker to retain its cached surfaceContacts from the prior step */
  readonly reuseSurfaceContacts: boolean;
  /** Run post-step surface anti-poke projection after worker step completes */
  readonly runPostStepProjection: boolean;
  /** Use fast lower-limb-only Pass 2 triangle checks inside post-step projection */
  readonly fastProjectionMode: boolean;
}

/**
 * Pure per-frame BVH collision scheduling policy based on user settings, frame counter,
 * and optional adaptive FPS pressure.
 */
export function resolveBvhStepPolicy(
  settings: SimulationSettingsConfig,
  frameIndex: number,
  adaptivePressure = false
): BvhStepPolicy {
  if (settings.surfaceCollisionMode === 'capsules-only') {
    return {
      skipSurfaceContacts: true,
      reuseSurfaceContacts: false,
      runPostStepProjection: false,
      fastProjectionMode: true
    };
  }

  const effectiveStride =
    adaptivePressure && settings.bvhContactStride < 3
      ? ((settings.bvhContactStride + 1) as 2 | 3)
      : settings.bvhContactStride;
  const normalizedIdx = Math.max(0, Math.floor(frameIndex));
  const queryContactsNow = effectiveStride <= 1 || normalizedIdx % effectiveStride === 0;
  const isFastMode = settings.surfaceCollisionMode === 'balanced-fast' || adaptivePressure;

  return {
    skipSurfaceContacts: !queryContactsNow,
    reuseSurfaceContacts: !queryContactsNow,
    runPostStepProjection: settings.postStepSurfaceProjection,
    fastProjectionMode: isFastMode
  };
}

export interface AdaptiveBoostDecision {
  readonly pressureActive: boolean;
  readonly effectiveSubsteps: number;
}

/**
 * Pure adaptive FPS stabilizer: when `adaptiveFpsBoost` is enabled and rolling FPS drops below
 * 28 FPS, gently scales effective substeps down (minimum 3) without altering the user's saved slider value.
 */
export function computeAdaptiveSolverAdjustment(params: {
  readonly adaptiveEnabled: boolean;
  readonly rollingFps: number;
  readonly baseSubsteps: number;
}): AdaptiveBoostDecision {
  const base = Math.round(clamp(finiteOr(params.baseSubsteps, 6), 1, 16));
  if (!params.adaptiveEnabled || params.rollingFps <= 0 || params.rollingFps >= 32) {
    return { pressureActive: false, effectiveSubsteps: base };
  }
  if (params.rollingFps < 20) {
    return { pressureActive: true, effectiveSubsteps: Math.max(3, Math.min(base, 4)) };
  }
  if (params.rollingFps < 28) {
    return { pressureActive: true, effectiveSubsteps: Math.max(3, base - 2) };
  }
  return { pressureActive: false, effectiveSubsteps: base };
}

/**
 * Safely merges and clamps any partial cloth solver parameter patch with radical professional ranges.
 */
export function clampClothSolverParams(
  patch: Partial<ClothSolverParams> | undefined,
  base: ClothSolverParams = DEFAULT_CLOTH_SOLVER_PARAMS
): ClothSolverParams {
  const resolveBool = (v: boolean | undefined, fallback: boolean | undefined, def: boolean): boolean =>
    typeof v === 'boolean' ? v : typeof fallback === 'boolean' ? fallback : def;

  if (!patch) {
    return {
      substeps: Math.round(clamp(finiteOr(base.substeps, 6), 1, 16)),
      constraintIterations: Math.round(clamp(finiteOr(base.constraintIterations, 3), 1, 12)),
      timeScale: Number(clamp(finiteOr(base.timeScale, 1.0), 0.1, 2.5).toFixed(2)),
      gravityY: Number(clamp(finiteOr(base.gravityY, -9.81), -30.0, 15.0).toFixed(2)),
      airDrag: Number(clamp(finiteOr(base.airDrag, 1.0), 0.0, 4.0).toFixed(2)),
      stretchStiffness: Number(clamp(finiteOr(base.stretchStiffness, 1.0), 0.05, 5.0).toFixed(2)),
      selfCollisionOffsetMm: Number(
        clamp(finiteOr(base.selfCollisionOffsetMm, 11.0), 2.0, 35.0).toFixed(1)
      ),
      adaptiveInit: resolveBool(base.adaptiveInit, true, true),
      femMembrane: resolveBool(base.femMembrane, true, true),
      datCollision: resolveBool(base.datCollision, true, true),
      edgeEdgeCollision: resolveBool(base.edgeEdgeCollision, false, false),
      executionProfile: base.executionProfile === 'engineering' ? 'engineering' : 'interactive'
    };
  }

  return {
    substeps: Math.round(clamp(finiteOr(patch.substeps, base.substeps), 1, 16)),
    constraintIterations: Math.round(
      clamp(finiteOr(patch.constraintIterations, base.constraintIterations), 1, 12)
    ),
    timeScale: Number(clamp(finiteOr(patch.timeScale, base.timeScale), 0.1, 2.5).toFixed(2)),
    gravityY: Number(clamp(finiteOr(patch.gravityY, base.gravityY), -30.0, 15.0).toFixed(2)),
    airDrag: Number(clamp(finiteOr(patch.airDrag, base.airDrag), 0.0, 4.0).toFixed(2)),
    stretchStiffness: Number(
      clamp(finiteOr(patch.stretchStiffness, base.stretchStiffness), 0.05, 5.0).toFixed(2)
    ),
    selfCollisionOffsetMm: Number(
      clamp(finiteOr(patch.selfCollisionOffsetMm, base.selfCollisionOffsetMm), 2.0, 35.0).toFixed(1)
    ),
    adaptiveInit: resolveBool(patch.adaptiveInit, base.adaptiveInit, true),
    femMembrane: resolveBool(patch.femMembrane, base.femMembrane, true),
    datCollision: resolveBool(patch.datCollision, base.datCollision, true),
    edgeEdgeCollision: resolveBool(patch.edgeEdgeCollision, base.edgeEdgeCollision, false),
    executionProfile:
      (patch.executionProfile ?? base.executionProfile) === 'engineering'
        ? 'engineering'
        : 'interactive'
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
  // Cap single-step dt at 45ms so animations stay smooth and real-time without tunneling cloth
  const stepDtSec = Math.min(0.045, Math.max(0.008, rawSec));
  return {
    rendererAdvancesAvatar,
    rendererNeedsAvatarLoop,
    stepDtSec
  };
}
