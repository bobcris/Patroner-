/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  type SimulationConfig,
  type SimulationFrameOutput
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

function stepRequired(kernel: ClothSimKernel, steps = 1): SimulationFrameOutput {
  let out: SimulationFrameOutput | null = null;
  for (let i = 0; i < steps; i++) {
    out = kernel.step(1, 1 / 60);
  }
  assert.ok(out, 'Expected non-null SimulationFrameOutput from kernel.step');
  return out;
}

function assertAllFinite(arr: Float32Array): void {
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), `Expected finite float at index ${i}, got ${arr[i]}`);
  }
}

function meanRadiusInYBand(positions: Float32Array, yMin: number, yMax: number): number {
  const n = positions.length / 3;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const y = positions[i * 3 + 1];
    if (y >= yMin && y <= yMax) {
      sum += Math.hypot(positions[i * 3], positions[i * 3 + 2]);
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

function meanY(positions: Float32Array): number {
  const n = positions.length / 3;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += positions[i * 3 + 1];
  }
  return sum / Math.max(1, n);
}

test('3D Scissor Cut severs mesh triangles and healCuts restores full topology', () => {
  const kernel = new ClothSimKernel();
  const initial = kernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    }),
    []
  );
  const fullTriCount = initial.metrics.triangleCount;
  assert.ok(fullTriCount > 400, 'Expected substantial mesh triangle count');

  // Slash vertically down front center skirt
  const afterCut = kernel.applyCutStroke({
    start: [0, 0.92, 0.16],
    end: [0, 0.54, 0.22],
    radiusM: 0.055,
    mirrorX: false
  });
  assert.ok(afterCut, 'Expected non-null frame after cut');
  assert.ok(afterCut.metrics.cutTriangleCount > 0, 'Expected scissor stroke to remove crossed triangles');
  assert.ok(
    afterCut.metrics.triangleCount < fullTriCount,
    `Expected active triangleCount (${afterCut.metrics.triangleCount}) < original (${fullTriCount})`
  );
  assert.ok(afterCut.indices, 'Expected updated indices buffer after cut');
  assert.equal(afterCut.indices.length, afterCut.metrics.triangleCount * 3);

  // Step physics after cut — must remain completely finite
  const frame = stepRequired(kernel, 12);
  assertAllFinite(frame.positions);

  // Heal cuts restores full triangle count
  const healed = kernel.healCuts();
  assert.ok(healed, 'Expected non-null frame after healCuts');
  assert.equal(healed.metrics.cutTriangleCount, 0);
  assert.equal(healed.metrics.triangleCount, fullTriCount);
});

test('3D Ruffle growth and per-vertex Puff sculpting deform cloth locally and stay finite', () => {
  const baseKernel = new ClothSimKernel();
  const ruffleKernel = new ClothSimKernel();
  const puffKernel = new ClothSimKernel();
  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
  });

  baseKernel.initialize(cfg, []);
  ruffleKernel.initialize(cfg, []);
  puffKernel.initialize(cfg, []);

  // Apply ruffle growth along hem band
  ruffleKernel.applyRuffleStroke({
    center: [0, 0.56, 0.2],
    radiusM: 0.16,
    growthRatio: 1.75,
    mirrorX: true
  });

  // Apply localized pneumatic puff on front hip
  puffKernel.applyPuffStroke({
    center: [0, 0.78, 0.17],
    radiusM: 0.16,
    pressureDelta: 2.4,
    mirrorX: true
  });

  const baseFrame = stepRequired(baseKernel, 24);
  const ruffleFrame = stepRequired(ruffleKernel, 24);
  const puffFrame = stepRequired(puffKernel, 24);

  assertAllFinite(ruffleFrame.positions);
  assertAllFinite(puffFrame.positions);

  let ruffleDiffSq = 0;
  let puffDiffSq = 0;
  for (let i = 0; i < baseFrame.positions.length; i++) {
    const dr = ruffleFrame.positions[i] - baseFrame.positions[i];
    const dp = puffFrame.positions[i] - baseFrame.positions[i];
    ruffleDiffSq += dr * dr;
    puffDiffSq += dp * dp;
  }
  const ruffleRms = Math.sqrt(ruffleDiffSq / baseFrame.positions.length);
  const puffRms = Math.sqrt(puffDiffSq / baseFrame.positions.length);

  assert.ok(ruffleRms > 0.002, `Expected ruffle stroke to visibly sculpt cloth (rms=${ruffleRms})`);
  assert.ok(puffRms > 0.002, `Expected puff stroke to visibly inflate cloth (rms=${puffRms})`);
});

test('3D Wet brush and Rain soak populate wetnessMap cleanly', () => {
  const kernel = new ClothSimKernel();
  kernel.initialize(makeConfig(), []);

  kernel.applyWetStroke({
    center: [0, 0.78, 0.16],
    radiusM: 0.16,
    wetnessDelta: 0.9,
    mirrorX: true
  });
  let frame = stepRequired(kernel, 1);
  assert.ok(frame.wetnessMap && frame.wetnessMap.length > 0, 'Expected wetnessMap in frame output');

  let maxWet = 0;
  for (let i = 0; i < frame.wetnessMap.length; i++) {
    if (frame.wetnessMap[i] > maxWet) maxWet = frame.wetnessMap[i];
  }
  assert.ok(maxWet > 0.35, `Expected painted wetness > 0.35, got ${maxWet}`);

  // Rain soak raises ambient wetness floor
  kernel.setPhysicsEnvironment({
    gravityPreset: 'earth',
    angularVelocityRadSec: 0,
    rainWetness: 0.8
  });
  frame = stepRequired(kernel, 6);
  assertAllFinite(frame.positions);
  assert.ok(frame.wetnessMap, 'Expected wetnessMap after rain soak');
  let minWet = 1;
  for (let i = 0; i < frame.wetnessMap.length; i++) {
    if (frame.wetnessMap[i] < minWet) minWet = frame.wetnessMap[i];
  }
  assert.ok(minWet >= 0.79, `Expected global rain soak >= 0.79 across cloth, got ${minWet}`);
});

test('5 Gravity worlds (Zero-G vs Heavy) and Centrifugal Twirl Spin alter cloth dynamics', () => {
  const zeroGKernel = new ClothSimKernel();
  const heavyKernel = new ClothSimKernel();
  const twirlKernel = new ClothSimKernel();
  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
  });

  zeroGKernel.initialize(cfg, []);
  heavyKernel.initialize(cfg, []);
  twirlKernel.initialize(cfg, []);

  zeroGKernel.setPhysicsEnvironment({
    gravityPreset: 'zero-g',
    angularVelocityRadSec: 0,
    rainWetness: 0
  });
  heavyKernel.setPhysicsEnvironment({
    gravityPreset: 'heavy',
    angularVelocityRadSec: 0,
    rainWetness: 0
  });
  twirlKernel.triggerTwirlImpulse(11.0);

  const zeroGFrame = stepRequired(zeroGKernel, 28);
  const heavyFrame = stepRequired(heavyKernel, 28);
  const twirlFrame = stepRequired(twirlKernel, 28);

  assertAllFinite(zeroGFrame.positions);
  assertAllFinite(heavyFrame.positions);
  assertAllFinite(twirlFrame.positions);

  const zeroGMeanY = meanY(zeroGFrame.positions);
  const heavyMeanY = meanY(heavyFrame.positions);
  assert.ok(
    zeroGMeanY > heavyMeanY + 0.004,
    `Expected Zero-G cloth (${zeroGMeanY.toFixed(4)}) to float higher than Heavy gravity (${heavyMeanY.toFixed(4)})`
  );

  const heavyHemRadius = meanRadiusInYBand(heavyFrame.positions, 0.4, 0.75);
  const twirlHemRadius = meanRadiusInYBand(twirlFrame.positions, 0.4, 0.75);
  assert.ok(twirlFrame.metrics.twirlRpm > 5, `Expected active twirlRpm > 5, got ${twirlFrame.metrics.twirlRpm}`);
  assert.ok(
    twirlHemRadius > heavyHemRadius + 0.01,
    `Expected centrifugal twirl (${twirlHemRadius.toFixed(4)}) to flare skirt wider than resting (${heavyHemRadius.toFixed(4)})`
  );
});

test('3D Cinch Belt tightens waist band and Interactive Blower Wand whips cloth', () => {
  const baseKernel = new ClothSimKernel();
  const cinchKernel = new ClothSimKernel();
  const blowerKernel = new ClothSimKernel();
  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
  });

  baseKernel.initialize(cfg, []);
  cinchKernel.initialize(cfg, []);
  blowerKernel.initialize(cfg, []);

  cinchKernel.setCinchBelts([
    { id: 'belt-waist', yLevel: 0.92, radiusScale: 0.84, colorHex: '#C8A054' }
  ]);

  blowerKernel.applyBlowerPulse({
    center: [0, 0.65, 0.25],
    direction: [0.6, 0.4, -0.7],
    radiusM: 0.35,
    strength: 22,
    vortex: true
  });

  const baseFrame = stepRequired(baseKernel, 20);
  const cinchFrame = stepRequired(cinchKernel, 20);
  const blowerFrame = stepRequired(blowerKernel, 20);

  assertAllFinite(cinchFrame.positions);
  assertAllFinite(blowerFrame.positions);

  const baseWaistR = meanRadiusInYBand(baseFrame.positions, 0.88, 0.96);
  const cinchWaistR = meanRadiusInYBand(cinchFrame.positions, 0.88, 0.96);
  assert.ok(
    cinchWaistR < baseWaistR - 0.002,
    `Expected cinch belt to pull waist inward (${cinchWaistR.toFixed(4)} < ${baseWaistR.toFixed(4)})`
  );

  let blowerDiffSq = 0;
  for (let i = 0; i < baseFrame.positions.length; i++) {
    const d = blowerFrame.positions[i] - baseFrame.positions[i];
    blowerDiffSq += d * d;
  }
  const blowerRms = Math.sqrt(blowerDiffSq / baseFrame.positions.length);
  assert.ok(blowerRms > 0.005, `Expected blower wand to visibly billow cloth (rms=${blowerRms})`);
});
