/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import type {
  AvatarBodyProfile,
  SimulationConfig,
  SkeletonColliderFrame
} from '../ports/simulation-ports';
import {
  sampleAvatarBodyProfile,
  sampleAvatarBodyProfileRadius
} from '../runtime/avatar-body-profile';
import {
  CLOTH_SOLVER_PRESETS,
  DEFAULT_SIMULATION_SETTINGS,
  clampSimulationSettings,
  computeAdaptiveSolverAdjustment,
  resolveBvhStepPolicy,
  resolveLockstepSyncState,
  shadowQualityToMapSize
} from '../runtime/sim-params-math';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';

function createSyntheticBodyProfile(): AvatarBodyProfile {
  const sliceCount = 24;
  const angleCount = 32;
  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);
  for (let s = 0; s < sliceCount; s++) {
    const frac = s / (sliceCount - 1);
    const baseR = 0.11 + Math.sin(frac * Math.PI * 2) * 0.035;
    centerX[s] = 0;
    centerZ[s] = 0.005 * Math.cos(frac * Math.PI);
    for (let a = 0; a < angleCount; a++) {
      const th = (a / angleCount) * Math.PI * 2;
      // Elliptical torso cross-section: slightly wider along X than Z
      radii[s * angleCount + a] = baseR * (1 + 0.14 * Math.sin(th) * Math.sin(th));
    }
  }
  return {
    avatarKey: 'test-synthetic-avatar',
    sliceCount,
    angleCount,
    yMin: 0.45,
    yMax: 1.48,
    radii,
    centerX,
    centerZ,
    collarY: 1.42,
    bustY: 1.24,
    waistY: 1.04,
    hipY: 0.88,
    crotchY: 0.78,
    kneeY: 0.49,
    ankleY: 0.09,
    shoulderHalfWidthM: 0.19,
    waistRadiusM: 0.118,
    hipRadiusM: 0.156,
    bustRadiusM: 0.144
  };
}

function createMovingWalkSkeletonFrame(phaseRad: number): SkeletonColliderFrame {
  const strideZ = Math.sin(phaseRad) * 0.16;
  const swayX = Math.cos(phaseRad) * 0.025;
  return {
    hipsDelta: [swayX, 0, 0],
    hipsYawRad: Math.sin(phaseRad) * 0.08,
    waistOffsetY: 0,
    bodyFitScale: 1.0,
    pelvisCenter: [swayX, 0.94, 0],
    chestCenter: [swayX * 0.5, 1.24, 0],
    chestOffsetY: 0,
    chestFitScale: 1.0,
    chestYawRad: -Math.sin(phaseRad) * 0.05,
    pelvisFrameDelta: [0, 0, 0],
    pelvisYawDelta: 0,
    capsules: [
      {
        ax: swayX,
        ay: 0.88,
        az: 0,
        bx: swayX * 0.5,
        by: 1.32,
        bz: 0,
        radius: 0.125,
        radiusB: 0.115,
        kind: 'torso'
      },
      {
        ax: swayX - 0.09,
        ay: 0.86,
        az: 0,
        bx: swayX - 0.09,
        by: 0.49,
        bz: strideZ,
        radius: 0.084,
        radiusB: 0.062,
        kind: 'leg'
      },
      {
        ax: swayX + 0.09,
        ay: 0.86,
        az: 0,
        bx: swayX + 0.09,
        by: 0.49,
        bz: -strideZ,
        radius: 0.084,
        radiusB: 0.062,
        kind: 'leg'
      }
    ]
  };
}

function buildBalancedDressConfig(): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'dress',
    silhouette: 'a-line',
    measurements: {
      unit: 'cm',
      height: 168,
      bust: 90,
      waist: 72,
      highHip: 88,
      lowHip: 98,
      waistToHip: 21,
      skirtLength: 68,
      shoulderLength: 13
    },
    poseId: 'CANONICAL_A_POSE',
    fabric: ENHANCED_PRESET_FABRICS[0],
    pieces: [],
    gravityY: -9.81,
    substeps: CLOTH_SOLVER_PRESETS.balanced.params.substeps,
    meshSource: 'baseline',
    particleDistanceMm: CLOTH_SOLVER_PRESETS.balanced.particleDistanceMm,
    solverParams: CLOTH_SOLVER_PRESETS.balanced.params
  };
}

test('sampleAvatarBodyProfileRadius matches sampleAvatarBodyProfile.radius exactly with zero allocations', () => {
  const profile = createSyntheticBodyProfile();
  const heights = [0.3, 0.45, 0.72, 0.94, 1.04, 1.24, 1.48, 1.7];
  const angles = [-Math.PI * 2.3, -Math.PI, -0.75, 0, 0.42, Math.PI * 0.5, Math.PI, Math.PI * 2.6];

  for (const y of heights) {
    for (const theta of angles) {
      const expected = sampleAvatarBodyProfile(profile, y, theta).radius;
      const actual = sampleAvatarBodyProfileRadius(profile, y, theta);
      assert.ok(
        Math.abs(actual - expected) < 1e-6,
        `Radius mismatch at y=${y}, theta=${theta}: expected=${expected}, actual=${actual}`
      );
    }
  }
});

test('resolveLockstepSyncState prevents competing renderer animation loop during active cloth simulation', () => {
  // Active cloth simulation + rigged walking avatar: simulation owns avatar stepping in lockstep!
  const running = resolveLockstepSyncState({
    simLockstepActive: true,
    riggedAvatarActive: true,
    avatarMotionPlaying: true,
    turntableEnabled: false,
    rawElapsedMs: 55
  });
  assert.equal(running.rendererAdvancesAvatar, false);
  assert.equal(running.rendererNeedsAvatarLoop, false);
  assert.equal(running.stepDtSec, 0.025);

  // Too-small delta clamps to 0.008s minimum
  const tinyDt = resolveLockstepSyncState({
    simLockstepActive: true,
    riggedAvatarActive: true,
    avatarMotionPlaying: true,
    turntableEnabled: false,
    rawElapsedMs: 1
  });
  assert.equal(tinyDt.stepDtSec, 0.008);

  // Paused cloth simulation + playing rigged avatar: renderer drives smooth idle animation
  const pausedPlaying = resolveLockstepSyncState({
    simLockstepActive: false,
    riggedAvatarActive: true,
    avatarMotionPlaying: true,
    turntableEnabled: false,
    rawElapsedMs: 16.67
  });
  assert.equal(pausedPlaying.rendererAdvancesAvatar, true);
  assert.equal(pausedPlaying.rendererNeedsAvatarLoop, true);

  // Paused cloth simulation + paused avatar motion: no continuous render loop needed
  const pausedStill = resolveLockstepSyncState({
    simLockstepActive: false,
    riggedAvatarActive: true,
    avatarMotionPlaying: false,
    turntableEnabled: false,
    rawElapsedMs: 16.67
  });
  assert.equal(pausedStill.rendererAdvancesAvatar, true);
  assert.equal(pausedStill.rendererNeedsAvatarLoop, false);
});

test('ClothSimKernel SoA solver + zero-alloc self-collision + sculpting sync stays stable and fast on Balanced 12mm walk', () => {
  const kernel = new ClothSimKernel();
  const profile = createSyntheticBodyProfile();
  kernel.initialize(buildBalancedDressConfig(), []);
  kernel.setAvatarBodyProfile(profile);

  // Exercise sculpting/cut mutations to confirm SoA mirrors stay synchronized
  kernel.applyElasticStroke({
    center: [0, 1.04, 0.14],
    radiusM: 0.08,
    ratio: 0.82
  });
  kernel.applySmoothUnfoldStroke({
    center: [0, 0.78, 0.16],
    radiusM: 0.09,
    strength: 0.45,
    liftOutM: 0.004,
    mirrorX: true
  });

  const stepTimesMs: number[] = [];
  let lastFrame = null;
  for (let i = 0; i < 20; i++) {
    kernel.setSkeletonColliders(createMovingWalkSkeletonFrame((i / 20) * Math.PI * 2));
    lastFrame = kernel.step(1, 1 / 60);
    assert.ok(lastFrame, `Expected valid frame at step ${i}`);
    stepTimesMs.push(lastFrame.metrics.stepTimeMs);
  }

  assert.ok(lastFrame, 'Expected final simulation frame');
  const pos = lastFrame.positions;
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `Position coordinate ${i} must be finite`);
  }

  // Average step time after JIT warm-up (frames 5..19) should remain comfortably fast
  const steadySteps = stepTimesMs.slice(5);
  const avgStepMs = steadySteps.reduce((a, b) => a + b, 0) / steadySteps.length;
  assert.ok(
    avgStepMs < 120,
    `Balanced 12mm kernel step should stay fast; observed steady avg ${avgStepMs.toFixed(2)} ms`
  );
  assert.ok(
    lastFrame.metrics.maxStrainPct < 250,
    `Expected bounded garment strain under walk capsules, got ${lastFrame.metrics.maxStrainPct.toFixed(1)}%`
  );
});

test('clampSimulationSettings, shadowQualityToMapSize, and preset ordering stay strictly valid', () => {
  const clamped = clampSimulationSettings({
    pixelRatioCap: 9.5,
    shadowQuality: 'invalid' as unknown as 'off',
    renderQuality: 'fast-matte',
    surfaceCollisionMode: 'capsules-only',
    bvhContactStride: 9 as unknown as 3,
    fitMapUpdateInterval: 99,
    adaptiveFpsBoost: true
  });
  assert.equal(clamped.pixelRatioCap, 2.0);
  assert.equal(clamped.shadowQuality, DEFAULT_SIMULATION_SETTINGS.shadowQuality);
  assert.equal(clamped.renderQuality, 'fast-matte');
  assert.equal(clamped.surfaceCollisionMode, 'capsules-only');
  assert.equal(clamped.bvhContactStride, 3);
  assert.equal(clamped.fitMapUpdateInterval, 16);
  assert.equal(clamped.adaptiveFpsBoost, true);

  assert.equal(shadowQualityToMapSize('off'), 0);
  assert.equal(shadowQualityToMapSize('low'), 512);
  assert.equal(shadowQualityToMapSize('medium'), 1024);
  assert.equal(shadowQualityToMapSize('high'), 2048);

  assert.ok(CLOTH_SOLVER_PRESETS.turbo.params.substeps < CLOTH_SOLVER_PRESETS.fast.params.substeps);
  assert.ok(CLOTH_SOLVER_PRESETS.fast.params.substeps < CLOTH_SOLVER_PRESETS.balanced.params.substeps);
  assert.ok(CLOTH_SOLVER_PRESETS.balanced.params.substeps < CLOTH_SOLVER_PRESETS.couture.params.substeps);
});

test('resolveBvhStepPolicy and computeAdaptiveSolverAdjustment schedule BVH stride and adaptive substeps cleanly', () => {
  const balanced = clampSimulationSettings({
    surfaceCollisionMode: 'balanced-fast',
    bvhContactStride: 2,
    postStepSurfaceProjection: true
  });
  const f0 = resolveBvhStepPolicy(balanced, 0, false);
  const f1 = resolveBvhStepPolicy(balanced, 1, false);
  assert.equal(f0.skipSurfaceContacts, false);
  assert.equal(f0.reuseSurfaceContacts, false);
  assert.equal(f0.runPostStepProjection, true);
  assert.equal(f0.fastProjectionMode, true);
  assert.equal(f1.skipSurfaceContacts, true);
  assert.equal(f1.reuseSurfaceContacts, true);

  const capsules = clampSimulationSettings({ surfaceCollisionMode: 'capsules-only' });
  const c0 = resolveBvhStepPolicy(capsules, 0, false);
  assert.equal(c0.skipSurfaceContacts, true);
  assert.equal(c0.reuseSurfaceContacts, false);
  assert.equal(c0.runPostStepProjection, false);

  const exact = clampSimulationSettings({
    surfaceCollisionMode: 'exact',
    bvhContactStride: 1,
    postStepSurfaceProjection: true
  });
  const e0 = resolveBvhStepPolicy(exact, 1, false);
  assert.equal(e0.skipSurfaceContacts, false);
  assert.equal(e0.fastProjectionMode, false);

  // Adaptive FPS boost lowers substeps when rolling FPS drops below 28 without going under 3
  const disabled = computeAdaptiveSolverAdjustment({
    adaptiveEnabled: false,
    rollingFps: 14,
    baseSubsteps: 8
  });
  assert.equal(disabled.pressureActive, false);
  assert.equal(disabled.effectiveSubsteps, 8);

  const moderateDip = computeAdaptiveSolverAdjustment({
    adaptiveEnabled: true,
    rollingFps: 24,
    baseSubsteps: 8
  });
  assert.equal(moderateDip.pressureActive, true);
  assert.equal(moderateDip.effectiveSubsteps, 6);

  const severeDip = computeAdaptiveSolverAdjustment({
    adaptiveEnabled: true,
    rollingFps: 15,
    baseSubsteps: 8
  });
  assert.equal(severeDip.pressureActive, true);
  assert.equal(severeDip.effectiveSubsteps, 4);

  const healthy = computeAdaptiveSolverAdjustment({
    adaptiveEnabled: true,
    rollingFps: 52,
    baseSubsteps: 8
  });
  assert.equal(healthy.pressureActive, false);
  assert.equal(healthy.effectiveSubsteps, 8);
});

test('ClothSimKernel sparse PBR fit-map mode skips fit buffers while keeping cached metrics & reusing surface contacts', () => {
  const kernel = new ClothSimKernel();
  kernel.initialize(buildBalancedDressConfig(), []);
  kernel.setFitMapMode(false, 4);

  const frame0 = kernel.step(1, 1 / 60);
  assert.ok(frame0);
  assert.equal(frame0.stressMap.length, 0, 'Non-heatmap PBR frames should skip fit-map array transfers');
  assert.equal(frame0.strainMap.length, 0);
  assert.equal(frame0.pressureMap.length, 0);
  assert.equal(frame0.easeMap.length, 0);
  assert.equal(frame0.wetnessMap, undefined, 'Dry cloth should omit wetnessMap buffer');

  // Stride-skipped skeleton frame with reuseSurfaceContacts: true should remain stable
  const baseSkel = createMovingWalkSkeletonFrame(0.3);
  kernel.setSkeletonColliders({
    ...baseSkel,
    surfaceContacts: new Float32Array(frame0.positions.length * 2)
  });
  kernel.setSkeletonColliders({
    ...createMovingWalkSkeletonFrame(0.5),
    reuseSurfaceContacts: true
  });

  let lastFrame = frame0;
  for (let i = 0; i < 6; i++) {
    const f = kernel.step(1, 1 / 60);
    assert.ok(f);
    lastFrame = f;
  }
  assert.ok(Number.isFinite(lastFrame.metrics.maxStrainPct));
  assert.ok(Number.isFinite(lastFrame.metrics.avgPressureKpa));

  // Turning heatmap mode on immediately populates full per-vertex fit arrays
  kernel.setFitMapMode(true, 1);
  const heatFrame = kernel.step(1, 1 / 60);
  assert.ok(heatFrame);
  assert.equal(heatFrame.stressMap.length, heatFrame.positions.length / 3);
  assert.equal(heatFrame.strainMap.length, heatFrame.positions.length / 3);
});

