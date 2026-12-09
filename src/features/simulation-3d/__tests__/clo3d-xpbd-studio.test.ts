/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  type SimulationConfig
} from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const BASE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  bust: 90,
  waist: 72,
  highHip: 90,
  lowHip: 98,
  waistToHip: 20,
  skirtLength: 60,
  acrossBack: 37
};

function makeConfig(overrides: Partial<SimulationConfig> = {}): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'skirt',
    silhouette: 'a-line',
    measurements: BASE_MEASUREMENTS,
    poseId: 'CANONICAL_A_POSE',
    fabric: ENHANCED_PRESET_FABRICS[0],
    pieces: [],
    gravityY: -9.81,
    substeps: 4,
    meshSource: 'baseline',
    particleDistanceMm: 20,
    ...overrides
  };
}

test('CLO3D Particle Distance (20mm -> 12mm -> 8mm) monotonically increases mesh resolution and emits 3D seam edges', () => {
  const k20 = new ClothSimKernel();
  const k12 = new ClothSimKernel();
  const k8 = new ClothSimKernel();

  const f20 = k20.initialize(makeConfig({ particleDistanceMm: 20 }), []);
  const f12 = k12.initialize(makeConfig({ particleDistanceMm: 12 }), []);
  const f8 = k8.initialize(makeConfig({ particleDistanceMm: 8 }), []);

  assert.ok(f12.metrics.triangleCount > f20.metrics.triangleCount);
  assert.ok(f8.metrics.triangleCount > f12.metrics.triangleCount);
  assert.equal(f8.metrics.particleDistanceMm, 8);
  assert.ok(f12.seamEdges && f12.seamEdges.length > 100, '3D sewing seam edge indices must be generated');
  assert.equal(f12.stressMap.length, f12.metrics.vertexCount);
});

test('CLO3D Tack / Basting stitch pulls two cloth vertices significantly closer during simulation', () => {
  const kernel = new ClothSimKernel();
  const init = kernel.initialize(makeConfig(), []);

  // Pick two hem vertices separated circumferentially
  const vA = init.metrics.vertexCount - 36 + 2;
  const vB = init.metrics.vertexCount - 36 + 7;

  const distBetween = (pos: Float32Array, a: number, b: number) =>
    Math.hypot(
      pos[b * 3] - pos[a * 3],
      pos[b * 3 + 1] - pos[a * 3 + 1],
      pos[b * 3 + 2] - pos[a * 3 + 2]
    );

  const initialDist = distBetween(init.positions, vA, vB);
  assert.ok(initialDist > 0.1, 'Initial vertices should be clearly separated');

  kernel.setTacks([
    {
      id: 'tack-1',
      vertexA: vA,
      vertexB: vB,
      restLength: 0.01,
      label: 'Pleat Baste'
    }
  ]);

  let frame = init;
  for (let i = 0; i < 20; i++) {
    frame = kernel.step(1, 1 / 60)!;
  }

  const finalDist = distBetween(frame.positions, vA, vB);
  assert.ok(finalDist < initialDist * 0.55, `Tack stitch must draw vertices closer (${initialDist.toFixed(3)}m -> ${finalDist.toFixed(3)}m)`);
  assert.equal(frame.metrics.activeTackCount, 1);
});

test('CLO3D Steam / Iron brush modifies local drape geometry and computes non-negative stressMap', () => {
  const kBase = new ClothSimKernel();
  const kSteam = new ClothSimKernel();
  const cfg = makeConfig();

  const initBase = kBase.initialize(cfg, []);
  const initSteam = kSteam.initialize(cfg, []);

  // Focus steam brush near mid-front skirt panel
  const midIdx = Math.floor(initSteam.metrics.vertexCount * 0.6);
  const center: readonly [number, number, number] = [
    initSteam.positions[midIdx * 3],
    initSteam.positions[midIdx * 3 + 1],
    initSteam.positions[midIdx * 3 + 2]
  ];

  kSteam.applySteamStroke({
    center,
    radiusM: 0.16,
    shrinkageDelta: -0.05,
    smoothStrength: 0.4
  });

  let fBase = initBase;
  let fSteam = initSteam;
  for (let i = 0; i < 12; i++) {
    fBase = kBase.step(1, 1 / 60)!;
    fSteam = kSteam.step(1, 1 / 60)!;
  }

  let maxDelta = 0;
  for (let i = 0; i < fBase.positions.length; i++) {
    maxDelta = Math.max(maxDelta, Math.abs(fBase.positions[i] - fSteam.positions[i]));
  }
  assert.ok(maxDelta > 0.002, 'Steam/iron brush must alter cloth drape trajectory');
  assert.ok(fSteam.metrics.maxStressKpa >= 0 && Number.isFinite(fSteam.metrics.maxStressKpa));
});

test('CLO3D Freeze locks all vertices completely and Grab handle pulls target cloth region', () => {
  const kernel = new ClothSimKernel();
  const init = kernel.initialize(makeConfig(), []);

  // Freeze test
  kernel.setFrozen(true);
  const frozenStep = kernel.step(1, 1 / 60)!;
  assert.deepEqual(Array.from(frozenStep.positions), Array.from(init.positions));

  // Unfreeze and pull a hem vertex outward with Grab handle
  kernel.setFrozen(false);
  const targetV = init.metrics.vertexCount - 10;
  const origX = init.positions[targetV * 3];
  const origY = init.positions[targetV * 3 + 1];
  const origZ = init.positions[targetV * 3 + 2];

  kernel.setGrabHandle({
    vertexIndex: targetV,
    targetPos: [origX + 0.18, origY + 0.05, origZ + 0.18],
    radiusM: 0.15
  });

  let frame = init;
  for (let i = 0; i < 10; i++) {
    frame = kernel.step(1, 1 / 60)!;
  }
  assert.ok(
    frame.positions[targetV * 3] > origX + 0.04,
    'Grab handle must pull cloth smoothly toward target X'
  );
  kernel.setGrabHandle(null);
});

test('CLO3D Aerodynamic Wind and Strengthen starch modifier visibly change cloth trajectory', () => {
  const kStill = new ClothSimKernel();
  const kWind = new ClothSimKernel();
  const kStarch = new ClothSimKernel();

  const cfg = makeConfig();
  kStill.initialize(cfg, []);
  kWind.initialize(cfg, []);
  kStarch.initialize(cfg, []);

  kWind.setWind({ enabled: true, speedMps: 8.5, azimuthDeg: 90, turbulence: 0.2 });
  kStarch.setStrengthen(true);
  kStarch.updateFabric(cfg.fabric, {
    ...DEFAULT_FABRIC_PHYSICS_OVERRIDE,
    seamTension: 0.88
  });

  let fStill = kStill.step(1, 1 / 60)!;
  let fWind = kWind.step(1, 1 / 60)!;
  let fStarch = kStarch.step(1, 1 / 60)!;
  for (let i = 0; i < 15; i++) {
    fStill = kStill.step(1, 1 / 60)!;
    fWind = kWind.step(1, 1 / 60)!;
    fStarch = kStarch.step(1, 1 / 60)!;
  }

  // Average X shift under +X wind (azimuth 90°) must exceed still air
  let avgXStill = 0;
  let avgXWind = 0;
  const n = fStill.metrics.vertexCount;
  for (let i = 0; i < n; i++) {
    avgXStill += fStill.positions[i * 3];
    avgXWind += fWind.positions[i * 3];
  }
  assert.ok(avgXWind / n > avgXStill / n + 0.005, 'Positive X wind must billow cloth in +X direction');

  let maxStarchDiff = 0;
  for (let i = 0; i < fStill.positions.length; i++) {
    maxStarchDiff = Math.max(maxStarchDiff, Math.abs(fStill.positions[i] - fStarch.positions[i]));
  }
  assert.ok(maxStarchDiff > 0.002, 'Strengthen + seam gathering must alter cloth silhouette');
});
