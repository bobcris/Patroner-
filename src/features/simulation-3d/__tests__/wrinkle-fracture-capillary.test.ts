/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateLoopSubdivBuffers,
  buildLoopSubdivStencil,
  evaluateLoopSubdivSurface
} from '../runtime/loop-subdiv-surface';
import {
  applyCreviceAoToSubdivColors,
  buildWrinkleFieldStencil,
  evaluateWrinkleAndCreviceField
} from '../runtime/wrinkle-field-engine';
import {
  evaluateOverTensionAutoTear,
  stepFrayedYarnStrands,
  trySpawnFrayedYarn,
  type FrayedYarnStrand
} from '../worker/cloth-fracture-engine';
import {
  applyWetCapillarySkinCling,
  stepCapillaryWickingAndDrip
} from '../worker/capillary-moisture-engine';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import { composeMultiGarmentPatternDocument } from '../runtime/pattern-2d-cad-engine';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';

const STUDIO_MEASUREMENTS: BodyMeasurements = {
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

function makeFlatGrid(cols: number, rows: number, spacingM = 0.025) {
  const nVerts = cols * rows;
  const pos = new Float32Array(nVerts * 3);
  const norm = new Float32Array(nVerts * 3);
  const uvs = new Float32Array(nVerts * 2);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      pos[i * 3] = c * spacingM;
      pos[i * 3 + 1] = r * spacingM;
      pos[i * 3 + 2] = 0;
      norm[i * 3] = 0;
      norm[i * 3 + 1] = 0;
      norm[i * 3 + 2] = 1;
      uvs[i * 2] = c / Math.max(1, cols - 1);
      uvs[i * 2 + 1] = r / Math.max(1, rows - 1);
    }
  }
  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, e, a, e, d);
    }
  }
  return { pos, norm, uvs, indices: Uint32Array.from(indices) };
}

test('Pipkin-Steigmann micro-wrinkle & crevice AO: flat rest sheet stays flat (AO=1), compressed sheet lifts strictly outward, concave valley darkens AO', () => {
  const { pos, norm, uvs, indices } = makeFlatGrid(7, 7, 0.025);
  const nBase = pos.length / 3;
  const subStencil = buildLoopSubdivStencil(nBase, indices, uvs);
  const subBufs = allocateLoopSubdivBuffers(subStencil);
  const wrinkleStencil = buildWrinkleFieldStencil(pos, indices, uvs, subStencil);

  // 1. Flat rest sheet -> zero micro-wrinkle displacement and uniform AO = 1.0
  evaluateLoopSubdivSurface(pos, norm, subStencil, subBufs);
  evaluateWrinkleAndCreviceField(pos, wrinkleStencil, subStencil, subBufs, {
    wrinkleIntensity: 1.0,
    wavelengthM: 0.02,
    creviceAoStrength: 1.0
  });
  for (let i = 0; i < subStencil.subVertCount; i++) {
    assert.ok(Math.abs(subBufs.positions[i * 3 + 2]) < 1e-6, `flat sheet z=${subBufs.positions[i * 3 + 2]}`);
    assert.ok(Math.abs(wrinkleStencil.subCreviceAo[i] - 1.0) < 1e-5, `flat AO=${wrinkleStencil.subCreviceAo[i]}`);
  }

  // 2. Uniaxial horizontal compression (12% compression along X) -> strictly outward (+Z) micro-wrinkles!
  const compPos = new Float32Array(pos);
  for (let i = 0; i < nBase; i++) {
    compPos[i * 3] *= 0.88;
  }
  evaluateLoopSubdivSurface(compPos, norm, subStencil, subBufs);
  evaluateWrinkleAndCreviceField(compPos, wrinkleStencil, subStencil, subBufs, {
    wrinkleIntensity: 1.0,
    wavelengthM: 0.022,
    creviceAoStrength: 1.0
  });
  let maxOutwardLift = 0;
  let minLift = 0;
  for (let i = nBase; i < subStencil.subVertCount; i++) {
    const z = subBufs.positions[i * 3 + 2];
    if (z > maxOutwardLift) maxOutwardLift = z;
    if (z < minLift) minLift = z;
  }
  assert.ok(maxOutwardLift > 0.0004, `expected outward micro-wrinkle lift > 0.4mm, got ${maxOutwardLift}`);
  assert.ok(minLift >= -1e-6, `micro-wrinkles must NEVER push inward into skin, got minLift=${minLift}`);

  // 3. Explicit concave V-valley fold along center column -> recessed center darkens AO < 0.94
  const valleyPos = new Float32Array(pos);
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const i = r * 7 + c;
      valleyPos[i * 3 + 2] = Math.abs(c - 3) * 0.012; // V-trough recessed at c=3
    }
  }
  evaluateLoopSubdivSurface(valleyPos, norm, subStencil, subBufs);
  evaluateWrinkleAndCreviceField(valleyPos, wrinkleStencil, subStencil, subBufs, {
    wrinkleIntensity: 0.0,
    creviceAoStrength: 1.0
  });
  const centerValleyIdx = 3 * 7 + 3;
  const valleyAo = wrinkleStencil.subCreviceAo[centerValleyIdx];
  assert.ok(valleyAo < 0.94 && valleyAo >= 0.74, `expected concave valley AO in [0.74, 0.94), got ${valleyAo}`);

  const baseWhite = new Float32Array(subStencil.subVertCount * 3).fill(1.0);
  applyCreviceAoToSubdivColors(baseWhite, wrinkleStencil.subCreviceAo, subBufs.colors);
  assert.ok(subBufs.colors[centerValleyIdx * 3] < 0.94);
});

test('Cloth fracture engine: over-tension auto-tear ruptures stretched spring, spawns bridging yarns, and snaps them past rupture ratio', () => {
  const pos = new Float32Array([
    0, 0, 0,
    0.045, 0, 0, // 80% engineering strain over restLen=0.025!
    0, 0.025, 0
  ]);
  const invMass = new Float32Array([1, 1, 1]);
  const springs = [
    { a: 0, b: 1, restLength: 0.025, kind: 'weft', severed: false },
    { a: 0, b: 2, restLength: 0.025, kind: 'warp', severed: false },
    { a: 1, b: 2, restLength: 0.050, kind: 'shear', severed: false }
  ];
  const baseIndices = new Uint32Array([0, 1, 2]);
  const cutMask = new Uint8Array(1);
  const tethers = new Int32Array([-1, -1, -1]);
  const strands: FrayedYarnStrand[] = [];

  const res = evaluateOverTensionAutoTear(
    pos,
    invMass,
    springs,
    baseIndices,
    cutMask,
    tethers,
    strands,
    0.45,
    null,
    0.25,
    2
  );

  assert.equal(res.fracturedSprings, 1);
  assert.equal(springs[0].severed, true);
  assert.equal(res.fracturedTriangles, 1);
  assert.equal(cutMask[0], 1);
  assert.equal(res.spawnedStrands, 1);
  assert.ok(strands.length >= 1, `Expected >= 1 bridging cross-yarn rung, got ${strands.length}`);

  // Step while intact -> emits 2 micro-segments (12 floats) per bridging cross-yarn rung
  const intactStep = stepFrayedYarnStrands(strands, pos, invMass, 0.1, 0, 0);
  assert.equal(intactStep.intactCount, strands.length);
  assert.equal(intactStep.snappedCount, 0);
  assert.equal(intactStep.segmentPositions.length, strands.length * 12);

  // Pull lips far apart past ruptureRatio -> snaps into loose swaying fray tails!
  pos[3] = 0.22;
  const snappedStep = stepFrayedYarnStrands(strands, pos, invMass, 0.2, 0.5, 0);
  assert.equal(snappedStep.intactCount, 0);
  assert.equal(snappedStep.snappedCount, strands.length);
  assert.equal(strands[0].snapped, true);
  assert.equal(snappedStep.segmentPositions.length, strands.length * 12);

  // Duplicate strand guard works
  assert.equal(trySpawnFrayedYarn(strands, 0, 1, pos), false);
});

test('Capillary moisture engine: wicks laterally, drips downward under gravity, and clings wet cloth smoothly inward', () => {
  // Vertical 3-node strip: v0 (top, saturated), v1 (mid, dry), v2 (bottom, dry)
  const pos = new Float32Array([
    0, 0.10, 0,
    0, 0.05, 0,
    0, 0.00, 0
  ]);
  const prev = new Float32Array([
    0, 0.10, 0.004,
    0, 0.05, 0.004,
    0, 0.00, 0.004
  ]);
  const norm = new Float32Array([
    0, 0, 1,
    0, 0, 1,
    0, 0, 1
  ]);
  const invMass = new Float32Array([1, 1, 1]);
  const wetness = new Float32Array([0.92, 0.0, 0.0]);
  const spA = new Int32Array([0, 1]);
  const spB = new Int32Array([1, 2]);
  const spRest = new Float32Array([0.05, 0.05]);
  const scratch = new Float32Array(3);

  let stats = { hasActiveWetness: false, meanWetness: 0, maxWetness: 0 };
  for (let k = 0; k < 20; k++) {
    stats = stepCapillaryWickingAndDrip(
      wetness,
      pos,
      3,
      spA,
      spB,
      spRest,
      2,
      1 / 60,
      3.5e-5,
      0,
      0,
      scratch
    );
  }
  assert.equal(stats.hasActiveWetness, true);
  assert.ok(wetness[1] > 0.05, `expected moisture to wick+drip downward to v1, got ${wetness[1]}`);
  assert.ok(wetness[0] < 0.92, `expected top vertex to lose water downward, got ${wetness[0]}`);

  const zBefore = pos[2];
  const clung = applyWetCapillarySkinCling(pos, prev, norm, invMass, wetness, null, 3, 0, 1 / 240);
  assert.ok(clung >= 1);
  assert.ok(pos[2] < zBefore, `expected wet capillary skin-cling inward along -n, before=${zBefore} after=${pos[2]}`);
  assert.ok(zBefore - pos[2] <= 0.0004, `cling step must be safely capped <= 0.4mm, delta=${zBefore - pos[2]}`);
});

test('End-to-end ClothSimKernel: tear mode spawns frayedThreadSegments, healCuts clears them, and soaked wet rain mode stays finite', () => {
  const kernel = new ClothSimKernel();
  const terryFabric = getSimulationFabricById('french-terry')!;
  const doc = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'inst-sweat',
        archetypeId: 'sweatshirt',
        label: 'Sweat',
        layerIndex: 0,
        fabricId: terryFabric.id
      }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'sweatshirt',
      poseId: 'TAILORED_STAND',
      fabric: terryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 12,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: { ...DEFAULT_PHYSICS_ENVIRONMENT, rainWetness: 0.85 },
      pattern2DDocument: doc
    },
    []
  );
  assert.ok(initFrame && initFrame.positions.length > 0);

  // Pick a front-center vertex on the sweatshirt torso to tear across
  const p = initFrame.positions;
  let cx = 0;
  let cy = 1.2;
  let cz = 0.14;
  let bestDist = Infinity;
  for (let i = 0; i < p.length / 3; i++) {
    const d = Math.hypot(p[i * 3], p[i * 3 + 1] - 1.22, p[i * 3 + 2] - 0.15);
    if (d < bestDist) {
      bestDist = d;
      cx = p[i * 3];
      cy = p[i * 3 + 1];
      cz = p[i * 3 + 2];
    }
  }

  const tearFrame = kernel.applyCutStroke({
    start: [cx - 0.06, cy, cz],
    end: [cx + 0.06, cy - 0.02, cz],
    radiusM: 0.032,
    mirrorX: false,
    mode: 'tear'
  });
  assert.ok(tearFrame, 'expected tear stroke to sever cloth');
  assert.ok(tearFrame.metrics.cutTriangleCount > 0, `expected cut triangles > 0, got ${tearFrame.metrics.cutTriangleCount}`);
  assert.ok(
    tearFrame.frayedThreadSegments && tearFrame.frayedThreadSegments.length >= 12,
    `expected frayedThreadSegments after tear stroke, got ${tearFrame.frayedThreadSegments?.length ?? 0}`
  );

  // Step 12 frames under heavy wet rain + active frayed yarn bridges -> verify stability & non-empty wet map
  let stepped = tearFrame;
  for (let f = 0; f < 12; f++) {
    const next = kernel.step(1, 1 / 60);
    assert.ok(next);
    stepped = next;
  }
  assert.ok(stepped.wetnessMap && stepped.wetnessMap.length === stepped.positions.length / 3);
  assert.ok(stepped.frayedThreadSegments && stepped.frayedThreadSegments.length >= 12);
  for (let i = 0; i < stepped.positions.length; i++) {
    assert.ok(Number.isFinite(stepped.positions[i]), `NaN/Inf pos at ${i}`);
    assert.ok(Math.abs(stepped.positions[i]) < 5.0, `exploded pos at ${i}`);
  }

  // Heal cuts cleanly clears frayedThreadSegments and restores triangle count
  const healed = kernel.healCuts();
  assert.ok(healed);
  assert.equal(healed.metrics.cutTriangleCount, 0);
  assert.equal(healed.frayedThreadSegments, undefined);
});
