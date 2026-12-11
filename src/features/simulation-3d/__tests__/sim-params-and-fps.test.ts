/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import {
  CLOTH_SOLVER_PRESETS,
  DEFAULT_CLOTH_SOLVER_PARAMS,
  clampClothSolverParams,
  computeRollingFps,
  gravityPresetToGravityY
} from '../runtime/sim-params-math';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import type { SimulationConfig } from '../ports/simulation-ports';

function buildTestConfig(): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'skirt',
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
    substeps: 8,
    meshSource: 'baseline',
    particleDistanceMm: 20
  };
}

test('computeRollingFps computes accurate rolling FPS, avgFrameMs, and severity band', () => {
  assert.deepEqual(computeRollingFps([], 1000), { fps: 0, avgFrameMs: 0, band: 'idle' });

  // 60 FPS steady stream over 1 second (16.667ms intervals)
  const samples60: number[] = [];
  for (let i = 0; i <= 60; i++) {
    samples60.push(1000 + i * (1000 / 60));
  }
  const s60 = computeRollingFps(samples60, 2000, 1000);
  assert.ok(s60.fps >= 59 && s60.fps <= 61, `Expected ~60 fps, got ${s60.fps}`);
  assert.ok(s60.avgFrameMs > 15 && s60.avgFrameMs < 18, `Expected ~16.7ms, got ${s60.avgFrameMs}`);
  assert.equal(s60.band, 'good');

  // 20 FPS warn band with stale timestamps outside the 1000ms window ignored
  const samples20 = [100, 150, 1000, 1050, 1100, 1150, 1200, 1250];
  const s20 = computeRollingFps(samples20, 1250, 1000);
  assert.equal(s20.fps, 20);
  assert.equal(s20.avgFrameMs, 50);
  assert.equal(s20.band, 'warn');

  // 10 FPS low band
  const samples10 = [2000, 2100, 2200, 2300];
  const s10 = computeRollingFps(samples10, 2300, 1000);
  assert.equal(s10.fps, 10);
  assert.equal(s10.band, 'low');
});

test('clampClothSolverParams sanitizes bounds and non-finite inputs', () => {
  const clamped = clampClothSolverParams({
    substeps: 99,
    constraintIterations: -3,
    timeScale: Number.NaN,
    gravityY: -999,
    airDrag: 10,
    stretchStiffness: 0.1,
    selfCollisionOffsetMm: Number.POSITIVE_INFINITY
  });

  assert.equal(clamped.substeps, 12);
  assert.equal(clamped.constraintIterations, 1);
  assert.equal(clamped.timeScale, DEFAULT_CLOTH_SOLVER_PARAMS.timeScale);
  assert.equal(clamped.gravityY, -20);
  assert.equal(clamped.airDrag, 3);
  assert.equal(clamped.stretchStiffness, 0.5);
  assert.equal(clamped.selfCollisionOffsetMm, DEFAULT_CLOTH_SOLVER_PARAMS.selfCollisionOffsetMm);
});

test('CLOTH_SOLVER_PRESETS scale from Fast to Balanced to Couture cleanly', () => {
  assert.ok(CLOTH_SOLVER_PRESETS.fast.params.substeps < CLOTH_SOLVER_PRESETS.balanced.params.substeps);
  assert.ok(CLOTH_SOLVER_PRESETS.balanced.params.substeps < CLOTH_SOLVER_PRESETS.couture.params.substeps);
  assert.equal(CLOTH_SOLVER_PRESETS.fast.particleDistanceMm, 20);
  assert.equal(CLOTH_SOLVER_PRESETS.balanced.particleDistanceMm, 12);
  assert.equal(CLOTH_SOLVER_PRESETS.couture.particleDistanceMm, 8);
  assert.equal(gravityPresetToGravityY('earth'), -9.81);
  assert.equal(gravityPresetToGravityY('moon'), -1.62);
  assert.equal(gravityPresetToGravityY('zero-g'), 0);
  assert.equal(gravityPresetToGravityY('heavy'), -15.5);
});

test('ClothSimKernel responds live to setSolverParams (gravity, substeps, iterations, timeScale, airDrag)', () => {
  const kernelHeavy = new ClothSimKernel();
  kernelHeavy.initialize(buildTestConfig(), []);
  kernelHeavy.setSolverParams({
    ...DEFAULT_CLOTH_SOLVER_PARAMS,
    substeps: 6,
    constraintIterations: 4,
    timeScale: 1.2,
    gravityY: -18.0,
    airDrag: 0.5,
    stretchStiffness: 0.85,
    selfCollisionOffsetMm: 14.0
  });

  const kernelUp = new ClothSimKernel();
  kernelUp.initialize(buildTestConfig(), []);
  kernelUp.setSolverParams({
    ...DEFAULT_CLOTH_SOLVER_PARAMS,
    substeps: 6,
    constraintIterations: 4,
    timeScale: 1.2,
    gravityY: 4.5,
    airDrag: 1.5,
    stretchStiffness: 1.35,
    selfCollisionOffsetMm: 9.0
  });

  let heavyFrame = null;
  let upFrame = null;
  for (let i = 0; i < 12; i++) {
    heavyFrame = kernelHeavy.step(1, 1 / 60);
    upFrame = kernelUp.step(1, 1 / 60);
  }
  assert.ok(heavyFrame && upFrame, 'Expected valid simulation frames');

  let avgYHeavy = 0;
  let avgYUp = 0;
  const nVerts = heavyFrame.positions.length / 3;
  for (let i = 0; i < nVerts; i++) {
    const yh = heavyFrame.positions[i * 3 + 1];
    const yu = upFrame.positions[i * 3 + 1];
    assert.ok(Number.isFinite(yh) && Number.isFinite(yu), 'Positions must remain finite');
    avgYHeavy += yh;
    avgYUp += yu;
  }
  avgYHeavy /= nVerts;
  avgYUp /= nVerts;

  assert.ok(
    avgYUp > avgYHeavy + 0.01,
    `Positive gravity (+4.5) should lift garment above heavy gravity (-18.0): up=${avgYUp.toFixed(4)}, heavy=${avgYHeavy.toFixed(4)}`
  );
});
