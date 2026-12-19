/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { nedoSoftClip } from '../worker/nedo-physics-kernels';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { buildTailored2DPatternDocument } from '../runtime/pattern-2d-cad-engine';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import { DEFAULT_GARMENT_CONSTRUCTION } from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const BASE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 168,
  neckCircumference: 36,
  acrossBack: 37,
  bust: 90,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  backWaistLength: 41,
  waistToHip: 20,
  sleeveLength: 59,
  bicepsCircumference: 28,
  skirtLength: 64
};

test('nedoSoftClip Padé fast path matches Math.tanh within 5e-4 across [-1, 1] and preserves exact bounds', () => {
  const limit = 2.5;
  for (let u = -1.0; u <= 1.0; u += 0.05) {
    const x = u * limit;
    const approx = nedoSoftClip(x, limit);
    const exact = limit * Math.tanh(u);
    const err = Math.abs(approx - exact);
    assert.ok(
      err < 5e-4,
      `Expected nedoSoftClip(${x.toFixed(3)}, ${limit}) error < 5e-4, got ${err}`
    );
    assert.ok(Math.abs(approx) <= limit, 'Output must never exceed limit');
  }
  assert.equal(nedoSoftClip(0, limit), 0);
  assert.equal(nedoSoftClip(10, 0), 0);
  assert.ok(Math.abs(nedoSoftClip(100, limit) - limit) < 1e-6);
  assert.ok(Math.abs(nedoSoftClip(-100, limit) + limit) < 1e-6);
});

test('ClothSimKernel TurboFan SoA step runs without NaNs and maintains fast frame timing', () => {
  const doc = buildTailored2DPatternDocument(
    'atelier-dress',
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const fabric = getSimulationFabricById('silk-charmeuse')!;
  const kernel = new ClothSimKernel();
  kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'dress',
      silhouette: 'atelier-dress',
      measurements: BASE_MEASUREMENTS,
      fabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 12,
      pattern2DDocument: doc
    },
    []
  );
  kernel.setWind({ enabled: false, speedMps: 0, azimuthDeg: 0, turbulence: 0 });

  // Warm up V8 TurboFan
  for (let i = 0; i < 6; i++) {
    kernel.step(1, 1 / 60);
  }

  const t0 = performance.now();
  const steps = 15;
  let lastFrame = kernel.step(1, 1 / 60);
  for (let i = 1; i < steps; i++) {
    lastFrame = kernel.step(1, 1 / 60);
  }
  const avgMs = (performance.now() - t0) / steps;

  assert.ok(lastFrame && lastFrame.positions.length > 0, 'Garment mesh must contain vertices');
  for (let i = 0; i < lastFrame.positions.length; i++) {
    assert.ok(
      Number.isFinite(lastFrame.positions[i]),
      `Position coordinate ${i} became non-finite: ${lastFrame.positions[i]}`
    );
  }
  assert.ok(
    avgMs < 80,
    `Expected average 12mm dress step < 80ms after TurboFan SoA extraction, got ${avgMs.toFixed(2)}ms`
  );
});
