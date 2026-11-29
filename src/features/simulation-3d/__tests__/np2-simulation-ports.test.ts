/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { ClothSimKernel, evaluateAvatarRadiusAtY } from '../worker/cloth-sim-kernel';
import { WorkerClothSolverAdapter } from '../runtime/WorkerClothSolverAdapter';
import type { SimulationConfig } from '../ports/simulation-ports';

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
    ...overrides
  };
}

test('NP2-W3: evaluateAvatarRadiusAtY produces smooth positive elliptical tailoring radii', () => {
  const waist = evaluateAvatarRadiusAtY(1.04, BASE_MEASUREMENTS);
  const hip = evaluateAvatarRadiusAtY(0.84, BASE_MEASUREMENTS);
  const bust = evaluateAvatarRadiusAtY(1.24, BASE_MEASUREMENTS);

  assert.ok(hip.rx > waist.rx, 'Hip semi-major axis must exceed waist');
  assert.ok(bust.rx > waist.rx, 'Bust semi-major axis must exceed waist');
  assert.ok(waist.rx > waist.rz, 'Human torso cross-section is wider laterally than front-to-back');
});

test('NP2-W3: ClothSimKernel is deterministic and stable across steps', () => {
  const k1 = new ClothSimKernel();
  const k2 = new ClothSimKernel();
  const cfg = makeConfig();

  const init1 = k1.initialize(cfg, []);
  const init2 = k2.initialize(cfg, []);
  assert.deepEqual(Array.from(init1.positions), Array.from(init2.positions));
  assert.ok(init1.metrics.vertexCount > 500);
  assert.ok(init1.metrics.triangleCount > 1000);

  let f1 = init1;
  let f2 = init2;
  for (let i = 0; i < 6; i++) {
    f1 = k1.step(1, 1 / 60)!;
    f2 = k2.step(1, 1 / 60)!;
  }
  assert.deepEqual(Array.from(f1.positions), Array.from(f2.positions));
  assert.equal(f1.metrics.iterationCount, 6);
  for (let i = 0; i < f1.positions.length; i++) {
    assert.ok(Number.isFinite(f1.positions[i]), 'Every cloth vertex coordinate must remain finite');
  }
});

test('NP2-W3: Unified six-fabric catalog differentiates drape behavior (silk vs selvedge denim + ponte-roma)', () => {
  const fabricIds = ENHANCED_PRESET_FABRICS.map(f => f.id);
  assert.equal(fabricIds.length, 6, 'Unified catalog must preserve all 6 fabrics including ponte-roma');
  assert.ok(fabricIds.includes('ponte-roma'));

  const silk = ENHANCED_PRESET_FABRICS.find(f => f.id === 'silk-charmeuse')!;
  const denim = ENHANCED_PRESET_FABRICS.find(f => f.id === 'selvedge-denim')!;
  const ponte = ENHANCED_PRESET_FABRICS.find(f => f.id === 'ponte-roma')!;

  const kSilk = new ClothSimKernel();
  const kDenim = new ClothSimKernel();
  const kPonte = new ClothSimKernel();

  kSilk.initialize(makeConfig({ fabric: silk }), []);
  kDenim.initialize(makeConfig({ fabric: denim }), []);
  kPonte.initialize(makeConfig({ fabric: ponte }), []);

  let fSilk = kSilk.step(1, 1 / 60)!;
  let fDenim = kDenim.step(1, 1 / 60)!;
  let fPonte = kPonte.step(1, 1 / 60)!;
  for (let i = 0; i < 8; i++) {
    fSilk = kSilk.step(1, 1 / 60)!;
    fDenim = kDenim.step(1, 1 / 60)!;
    fPonte = kPonte.step(1, 1 / 60)!;
  }

  let maxDiffSilkDenim = 0;
  for (let i = 0; i < fSilk.positions.length; i++) {
    maxDiffSilkDenim = Math.max(maxDiffSilkDenim, Math.abs(fSilk.positions[i] - fDenim.positions[i]));
  }
  assert.ok(maxDiffSilkDenim > 1e-4, 'Silk and selvedge denim must produce distinct cloth drape trajectories');
  assert.ok(Number.isFinite(fPonte.metrics.maxStrainPct), 'Ponte Roma must simulate cleanly');
});

test('NP2-W3: ClothPin strictly immobilizes pinned vertex across simulation steps', () => {
  const kernel = new ClothSimKernel();
  const init = kernel.initialize(makeConfig(), []);
  const targetVertex = Math.floor(init.metrics.vertexCount / 2);
  const pinnedPos: readonly [number, number, number] = [0.22, 0.88, 0.16];

  kernel.setPins([
    {
      id: 'pin-test-1',
      vertexIndex: targetVertex,
      pieceId: 'panel-1',
      position: pinnedPos,
      label: 'Hem Pin'
    }
  ]);

  let frame = kernel.step(1, 1 / 60)!;
  for (let i = 0; i < 10; i++) {
    frame = kernel.step(1, 1 / 60)!;
  }
  assert.ok(Math.abs(frame.positions[targetVertex * 3] - pinnedPos[0]) < 1e-5);
  assert.ok(Math.abs(frame.positions[targetVertex * 3 + 1] - pinnedPos[1]) < 1e-5);
  assert.ok(Math.abs(frame.positions[targetVertex * 3 + 2] - pinnedPos[2]) < 1e-5);
  assert.equal(frame.metrics.activePinCount, 1);
});

test('NP2-W3: WorkerClothSolverAdapter rejects stale revision steps and supports deterministic baseline vs proposal-preview isolation', async () => {
  const adapter = new WorkerClothSolverAdapter({ forceFallback: true });
  assert.equal(adapter.solverBackend, 'async-fallback-xpbd');

  const baseFrame = await adapter.initialize(makeConfig({ revisionId: 10, meshSource: 'baseline' }), []);
  assert.equal(baseFrame.revisionId, 10);

  // Stale revision step must return null
  const stale = await adapter.step(9, 1 / 60);
  assert.equal(stale, null);

  // Matching revision advances cleanly
  const valid = await adapter.step(10, 1 / 60);
  assert.ok(valid !== null);
  assert.equal(valid!.metrics.iterationCount, 1);

  // Explicit opt-in proposal-preview produces distinct geometry; returning to baseline restores exact rest mesh
  const previewFrame = await adapter.initialize(
    makeConfig({ revisionId: 11, meshSource: 'proposal-preview', proposalScaleDelta: 0.05 }),
    []
  );
  const restoredBaseline = await adapter.initialize(
    makeConfig({ revisionId: 12, meshSource: 'baseline' }),
    []
  );
  assert.deepEqual(Array.from(restoredBaseline.positions), Array.from(baseFrame.positions));
  assert.notDeepEqual(Array.from(previewFrame.positions), Array.from(baseFrame.positions));

  adapter.dispose();
});
