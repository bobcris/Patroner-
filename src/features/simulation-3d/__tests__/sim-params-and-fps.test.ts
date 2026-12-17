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
import {
  clampParticleDistanceMm,
  DEFAULT_GARMENT_CONSTRUCTION,
  PARTICLE_DISTANCE_MIN_MM,
  PARTICLE_DISTANCE_MAX_MM,
  type SimulationConfig
} from '../ports/simulation-ports';
import { buildTailored2DPatternDocument } from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';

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
    stretchStiffness: 0.01,
    selfCollisionOffsetMm: Number.POSITIVE_INFINITY
  });

  assert.equal(clamped.substeps, 16);
  assert.equal(clamped.constraintIterations, 1);
  assert.equal(clamped.timeScale, DEFAULT_CLOTH_SOLVER_PARAMS.timeScale);
  assert.equal(clamped.gravityY, -30);
  assert.equal(clamped.airDrag, 4);
  assert.equal(clamped.stretchStiffness, 0.05);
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

test('Particle distance supports continuous 2mm–20mm range with monotonic 2D->3D mesh refinement', () => {
  assert.equal(PARTICLE_DISTANCE_MIN_MM, 2);
  assert.equal(PARTICLE_DISTANCE_MAX_MM, 20);
  assert.equal(clampParticleDistanceMm(0.5), 2);
  assert.equal(clampParticleDistanceMm(2), 2);
  assert.equal(clampParticleDistanceMm(4.5), 4.5);
  assert.equal(clampParticleDistanceMm(35), 20);
  assert.equal(clampParticleDistanceMm(Number.NaN, 12), 12);

  const cfg = buildTestConfig();
  const doc = buildTailored2DPatternDocument('midi-skirt', cfg.measurements, DEFAULT_GARMENT_CONSTRUCTION);
  const pds = [20, 12, 8, 5, 3, 2] as const;
  let prevVerts = 0;
  let prevTris = 0;

  for (const pd of pds) {
    const t0 = performance.now();
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, cfg.measurements, pd, false);
    const elapsedMs = performance.now() - t0;
    const vCount = compiled.positions.length / 3;
    const tCount = compiled.indices.length / 3;

    assert.ok(vCount > prevVerts, `Expected ${pd}mm verts (${vCount}) > previous (${prevVerts})`);
    assert.ok(tCount > prevTris, `Expected ${pd}mm tris (${tCount}) > previous (${prevTris})`);
    assert.ok(elapsedMs < 3500, `Expected ${pd}mm compile under 3.5s, got ${elapsedMs.toFixed(1)}ms`);

    // Verify finite coordinates and valid triangle indices
    for (let i = 0; i < compiled.positions.length; i += 29) {
      assert.ok(Number.isFinite(compiled.positions[i]), `Non-finite vertex coord at ${pd}mm`);
    }
    for (let i = 0; i < compiled.indices.length; i += 31) {
      assert.ok(compiled.indices[i] < vCount, `Out-of-bounds index at ${pd}mm`);
    }

    prevVerts = vCount;
    prevTris = tCount;
  }

  // 2mm ultra-fine must have dramatically higher density than 8mm couture
  const mesh8 = compilePattern2DDocumentTo3DMesh(doc, null, cfg.measurements, 8, false);
  const mesh2 = compilePattern2DDocumentTo3DMesh(doc, null, cfg.measurements, 2, false);
  assert.ok(
    mesh2.indices.length > mesh8.indices.length * 2.5,
    `Expected 2mm triangles (${mesh2.indices.length / 3}) > 2.5x 8mm (${mesh8.indices.length / 3})`
  );
});

