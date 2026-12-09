/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { ClothSimKernel, computeSurfaceArcDistanceCm } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  type GarmentArchetypeId,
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

function measureMeanRadius(positions: Float32Array): number {
  const n = positions.length / 3;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Math.hypot(positions[i * 3], positions[i * 3 + 2]);
  }
  return sum / Math.max(1, n);
}

function measureHeightSpan(positions: Float32Array): number {
  const n = positions.length / 3;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = positions[i * 3 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return maxY - minY;
}

test('All 6 sculpted couture garment archetypes generate distinct finite meshes with valid seam topology', () => {
  const archetypes: GarmentArchetypeId[] = [
    'midi-skirt',
    'knife-pleat',
    'atelier-dress',
    'corset-peplum',
    'couture-cape',
    'wrap-gown'
  ];

  const signatures = new Map<GarmentArchetypeId, { height: number; meanR: number }>();

  for (const archetype of archetypes) {
    const kernel = new ClothSimKernel();
    const frame = kernel.initialize(
      makeConfig({
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype }
      }),
      []
    );

    assert.ok(frame.metrics.vertexCount > 400, `${archetype} must have dense cloth vertices`);
    assert.ok(frame.metrics.triangleCount > 700, `${archetype} must have triangles`);
    assert.ok(frame.seamEdges && frame.seamEdges.length > 40, `${archetype} must emit seam edges`);

    for (let i = 0; i < frame.positions.length; i++) {
      assert.ok(Number.isFinite(frame.positions[i]), `${archetype} positions must be finite`);
    }

    const stepped = kernel.step(1, 1 / 60)!;
    assert.ok(stepped && Number.isFinite(stepped.metrics.maxStressKpa));

    signatures.set(archetype, {
      height: measureHeightSpan(frame.positions),
      meanR: measureMeanRadius(frame.positions)
    });
  }

  // Atelier dress & wrap gown should be taller than midi skirt; couture cape should start higher & flare
  assert.ok(
    signatures.get('wrap-gown')!.height > signatures.get('midi-skirt')!.height + 0.15,
    'Wrap gown must have significantly greater vertical drape span than midi skirt'
  );
  assert.ok(
    signatures.get('atelier-dress')!.height > signatures.get('midi-skirt')!.height + 0.15,
    'Atelier dress must include full bodice height above waist'
  );
});

test('CLO3D Exploded 4-panel 3D arrangement emits virtual sewing threads and live Sew stitches panels closed', () => {
  const kernel = new ClothSimKernel();
  kernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    }),
    []
  );

  const explodedFrame = kernel.setArrangedExploded(true)!;
  assert.ok(explodedFrame, 'Exploded arrangement must emit a frame');
  assert.equal(explodedFrame.metrics.sewingClosurePct, 0, 'Exploded panels start at 0% sewing closure');
  assert.ok(
    explodedFrame.sewingThreadEdges && explodedFrame.sewingThreadEdges.length >= 24,
    'Exploded 4-panel garment must emit virtual sewing thread bridge segments'
  );

  const meanSeamGap = (pos: Float32Array, threads: Uint32Array): number => {
    let sum = 0;
    const count = threads.length / 2;
    for (let i = 0; i < count; i++) {
      const a = threads[i * 2];
      const b = threads[i * 2 + 1];
      sum += Math.hypot(
        pos[b * 3] - pos[a * 3],
        pos[b * 3 + 1] - pos[a * 3 + 1],
        pos[b * 3 + 2] - pos[a * 3 + 2]
      );
    }
    return sum / Math.max(1, count);
  };

  const threads = explodedFrame.sewingThreadEdges!;
  const initialGap = meanSeamGap(explodedFrame.positions, threads);
  assert.ok(initialGap > 0.08, `Exploded panels should be visibly separated (${initialGap.toFixed(3)}m)`);

  // Trigger live virtual sewing springs and simulate
  kernel.triggerLiveSew();
  let sewnFrame = explodedFrame;
  for (let i = 0; i < 45; i++) {
    sewnFrame = kernel.step(1, 1 / 60)!;
  }

  const finalGap = meanSeamGap(sewnFrame.positions, threads);
  assert.ok(
    finalGap < initialGap * 0.4,
    `Live sewing springs must draw panel seams together (${initialGap.toFixed(3)}m -> ${finalGap.toFixed(3)}m)`
  );
  assert.ok(
    sewnFrame.metrics.sewingClosurePct > 50,
    `sewingClosurePct should exceed 50% after live sewing (got ${sewnFrame.metrics.sewingClosurePct}%)`
  );
});

test('Elastic Gather (Shirring) and Knife Fold Crease strokes deterministically sculpt cloth geometry', () => {
  const kBase = new ClothSimKernel();
  const kElastic = new ClothSimKernel();
  const kFold = new ClothSimKernel();

  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
  });

  const initBase = kBase.initialize(cfg, []);
  const initElastic = kElastic.initialize(cfg, []);
  const initFold = kFold.initialize(cfg, []);

  const targetIdx = Math.floor(initBase.metrics.vertexCount * 0.55);
  const center: readonly [number, number, number] = [
    initBase.positions[targetIdx * 3],
    initBase.positions[targetIdx * 3 + 1],
    initBase.positions[targetIdx * 3 + 2]
  ];

  kElastic.applyElasticStroke({ center, radiusM: 0.18, ratio: 0.65 });
  kFold.applyFoldStroke({ center, radiusM: 0.16, strength: 0.85 });

  let fBase = initBase;
  let fElastic = initElastic;
  let fFold = initFold;
  for (let i = 0; i < 14; i++) {
    fBase = kBase.step(1, 1 / 60)!;
    fElastic = kElastic.step(1, 1 / 60)!;
    fFold = kFold.step(1, 1 / 60)!;
  }

  let maxElasticDiff = 0;
  let maxFoldDiff = 0;
  for (let i = 0; i < fBase.positions.length; i++) {
    maxElasticDiff = Math.max(maxElasticDiff, Math.abs(fBase.positions[i] - fElastic.positions[i]));
    maxFoldDiff = Math.max(maxFoldDiff, Math.abs(fBase.positions[i] - fFold.positions[i]));
  }

  assert.ok(maxElasticDiff > 0.002, 'Elastic shirring stroke must contract and alter cloth drape');
  assert.ok(maxFoldDiff > 0.002, 'Knife fold crease stroke must sculpt local cloth geometry');
});

test('Pneumatic Puffer Inflation expands silhouette radially and spatial-hash self-collision stays finite', () => {
  const kFlat = new ClothSimKernel();
  const kPuffer = new ClothSimKernel();

  kFlat.initialize(
    makeConfig({
      construction: {
        ...DEFAULT_GARMENT_CONSTRUCTION,
        archetype: 'atelier-dress',
        internalPressureKpa: 0,
        selfCollision: true
      }
    }),
    []
  );
  kPuffer.initialize(
    makeConfig({
      construction: {
        ...DEFAULT_GARMENT_CONSTRUCTION,
        archetype: 'atelier-dress',
        internalPressureKpa: 1.8,
        selfCollision: true
      }
    }),
    []
  );

  let fFlat = kFlat.step(1, 1 / 60)!;
  let fPuffer = kPuffer.step(1, 1 / 60)!;
  for (let i = 0; i < 18; i++) {
    fFlat = kFlat.step(1, 1 / 60)!;
    fPuffer = kPuffer.step(1, 1 / 60)!;
  }

  const rFlat = measureMeanRadius(fFlat.positions);
  const rPuffer = measureMeanRadius(fPuffer.positions);
  assert.ok(
    rPuffer > rFlat + 0.006,
    `Positive pneumatic pressure must puff garment outward (${rFlat.toFixed(4)}m -> ${rPuffer.toFixed(4)}m)`
  );
  for (let i = 0; i < fPuffer.positions.length; i++) {
    assert.ok(Number.isFinite(fPuffer.positions[i]), 'Self-collision + pressure positions must remain finite');
  }
});

test('Catwalk Walk kinematics advance walkPhaseRad and computeSurfaceArcDistanceCm measures realistic arc length', () => {
  const kernel = new ClothSimKernel();
  const init = kernel.initialize(
    makeConfig({
      poseId: 'CATWALK_WALK',
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'knife-pleat' }
    }),
    []
  );

  kernel.setWalkCycle(true);
  let frame = init;
  for (let i = 0; i < 12; i++) {
    frame = kernel.step(1, 1 / 60)!;
  }

  assert.ok(frame.metrics.walkPhaseRad > 0.3, 'Active catwalk walk must smoothly advance walkPhaseRad');

  // Measure distance between top waist vertex and hem vertex on same column
  const topV = 0;
  const hemV = frame.metrics.vertexCount - 1;
  const cm = computeSurfaceArcDistanceCm(frame.positions, topV, hemV);
  assert.ok(Number.isFinite(cm) && cm > 25 && cm < 140, `Expected realistic garment tape arc in cm, got ${cm.toFixed(1)}`);
});
