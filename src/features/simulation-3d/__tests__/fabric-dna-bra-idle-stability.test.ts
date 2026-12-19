/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTENDED_SIMULATION_FABRICS,
  getSimulationFabricById
} from '../../../engine/fabric/simulation-fabric-library';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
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

test('All 32 fabrics have deeply researched KES-F DNA, porosity, and static stiction with wide mechanical spread', () => {
  assert.equal(EXTENDED_SIMULATION_FABRICS.length, 32);
  const drapeClasses = new Set<string>();

  for (const fab of EXTENDED_SIMULATION_FABRICS) {
    const dna = fab.characteristics;
    assert.ok(dna, `${fab.id} missing characteristics DNA`);
    assert.ok(dna.weaveStructure.length >= 6, `${fab.id} weaveStructure too short`);
    assert.ok(dna.handFeel.length >= 6, `${fab.id} handFeel too short`);
    assert.ok(dna.airPermeability >= 0.01 && dna.airPermeability <= 0.95, `${fab.id} invalid porosity`);
    assert.ok(
      dna.staticFrictionBonus >= 1.1 && dna.staticFrictionBonus <= 2.0,
      `${fab.id} invalid staticFrictionBonus`
    );
    assert.ok(dna.kesBendingGfCm > 0 && Number.isFinite(dna.kesBendingGfCm), `${fab.id} invalid KES B`);
    assert.ok(dna.kesShearGfCmDeg > 0 && Number.isFinite(dna.kesShearGfCmDeg), `${fab.id} invalid KES G`);
    assert.equal(fab.cloPhysics.airPermeability, dna.airPermeability);
    assert.equal(fab.cloPhysics.staticFrictionBonus, dna.staticFrictionBonus);
    drapeClasses.add(dna.drapeClass);
  }

  assert.ok(drapeClasses.size >= 5, 'Expected at least 5 distinct drape classes across the library');
  const chiffon = getSimulationFabricById('silk-chiffon')!;
  const leather = getSimulationFabricById('lambskin-leather')!;
  const charmeuse = getSimulationFabricById('silk-charmeuse')!;
  assert.ok(
    chiffon.characteristics.airPermeability > leather.characteristics.airPermeability * 20,
    'Chiffon must be far more air-permeable than Lambskin Leather'
  );
  assert.ok(
    leather.characteristics.staticFrictionBonus > charmeuse.characteristics.staticFrictionBonus + 0.5,
    'Leather must have far stronger static stiction than Silk Charmeuse'
  );
  assert.ok(
    leather.characteristics.kesBendingGfCm > chiffon.characteristics.kesBendingGfCm * 100,
    'Leather KES-F bending rigidity must dwarf Silk Chiffon'
  );
});

test('Bralette has real sewn shoulder straps + closed-loop underbust elastic hoop and stays anchored on bust', () => {
  const doc = buildTailored2DPatternDocument(
    'bralette-briefs',
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const shLeft = doc.sewingLines.find(s => s.id === 'sew-bra-sh-l');
  const shRight = doc.sewingLines.find(s => s.id === 'sew-bra-sh-r');
  assert.ok(shLeft && shRight, 'Bralette must have real sewn left & right shoulder straps');

  const braFront = doc.pieces.find(p => p.id === 'pat-bra-f');
  assert.ok(braFront, 'Bralette Front piece missing');
  assert.equal(braFront.arrangementZone, 'bodice-front');

  const compiled = compilePattern2DDocumentTo3DMesh(
    doc,
    null,
    BASE_MEASUREMENTS,
    20,
    false
  );
  assert.ok(
    compiled.bandHoops.length >= 2,
    `Expected closed-loop underbust + brief waist hoops, got ${compiled.bandHoops.length}`
  );

  const fabric = getSimulationFabricById('rib-knit-2x2')!;
  const kernel = new ClothSimKernel();
  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'bralette-briefs',
      measurements: BASE_MEASUREMENTS,
      fabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 20,
      pattern2DDocument: doc
    },
    []
  );

  const braPanel = initFrame.panels?.find(p => p.pieceId === 'pat-bra-f');
  assert.ok(braPanel, 'Bralette Front panel descriptor missing');

  const computeMeanY = (pos: Float32Array) => {
    let sum = 0;
    let cnt = 0;
    for (let i = braPanel.vertexStart; i < braPanel.vertexStart + braPanel.vertexCount; i++) {
      sum += pos[i * 3 + 1];
      cnt++;
    }
    return cnt > 0 ? sum / cnt : 0;
  };

  const initialMeanY = computeMeanY(initFrame.positions);
  let settledMeanY = initialMeanY;
  let lastPos = initFrame.positions;
  for (let f = 0; f < 110; f++) {
    const stepped = kernel.step(1, 1 / 60);
    assert.ok(stepped);
    lastPos = stepped.positions;
    if (f === 75) {
      settledMeanY = computeMeanY(lastPos);
    }
  }
  const finalMeanY = computeMeanY(lastPos);
  let minZ = Infinity;
  for (let i = braPanel.vertexStart; i < braPanel.vertexStart + braPanel.vertexCount; i++) {
    if (lastPos[i * 3 + 2] < minZ) minZ = lastPos[i * 3 + 2];
  }
  const dropFromSpawnMm = (initialMeanY - finalMeanY) * 1000;
  const postSettleSlipMm = Math.abs(settledMeanY - finalMeanY) * 1000;
  assert.ok(
    dropFromSpawnMm < 35 && dropFromSpawnMm > -35,
    `Bralette shifted out of bust zone! vertical shift=${dropFromSpawnMm.toFixed(1)}mm`
  );
  assert.ok(
    postSettleSlipMm < 4.0,
    `Bralette kept slipping after settling on bust! post-settle drift=${postSettleSlipMm.toFixed(2)}mm`
  );
  assert.ok(
    minZ > -0.045,
    `Bralette front panel wrapped behind the back! minZ=${minZ.toFixed(3)}m`
  );
});

test('Cloth settles rock-steady (<0.15 mm/frame) when wind=0 and avatar is idling, and wakes cleanly on wind', () => {
  const doc = buildTailored2DPatternDocument(
    'atelier-dress',
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const fabric = getSimulationFabricById('wool-crepe')!;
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
      particleDistanceMm: 22,
      pattern2DDocument: doc
    },
    []
  );
  kernel.setWind({ enabled: false, speedMps: 0, azimuthDeg: 0, turbulence: 0 });

  // Settle for 120 frames under pure gravity
  let prevPos = new Float32Array(0);
  for (let f = 0; f < 120; f++) {
    const fr = kernel.step(1, 1 / 60);
    assert.ok(fr);
    prevPos = new Float32Array(fr.positions);
  }

  // Measure average per-frame vertex movement over 25 subsequent idle frames
  let totalMeanDispMm = 0;
  const nVerts = prevPos.length / 3;
  for (let f = 0; f < 25; f++) {
    const fr = kernel.step(1, 1 / 60);
    assert.ok(fr);
    let sumDisp = 0;
    for (let i = 0; i < nVerts; i++) {
      const i3 = i * 3;
      sumDisp += Math.hypot(
        fr.positions[i3] - prevPos[i3],
        fr.positions[i3 + 1] - prevPos[i3 + 1],
        fr.positions[i3 + 2] - prevPos[i3 + 2]
      );
    }
    totalMeanDispMm += (sumDisp / Math.max(1, nVerts)) * 1000;
    prevPos.set(fr.positions);
  }
  const avgIdleDispMm = totalMeanDispMm / 25;
  assert.ok(
    avgIdleDispMm < 0.15,
    `Cloth kept jittering while idling with wind=0! avgDisp=${avgIdleDispMm.toFixed(3)} mm/frame`
  );

  // Now turn wind ON -> cloth must wake up instantaneously and billow!
  const beforeWind = new Float32Array(prevPos);
  kernel.setWind({ enabled: true, speedMps: 9.0, azimuthDeg: 45, turbulence: 0.35 });
  let afterWind: Float32Array = beforeWind;
  for (let f = 0; f < 30; f++) {
    const fr = kernel.step(1, 1 / 60);
    assert.ok(fr);
    afterWind = fr.positions;
  }
  let maxWakeMm = 0;
  for (let i = 0; i < nVerts; i++) {
    const i3 = i * 3;
    const d =
      Math.hypot(
        afterWind[i3] - beforeWind[i3],
        afterWind[i3 + 1] - beforeWind[i3 + 1],
        afterWind[i3 + 2] - beforeWind[i3 + 2]
      ) * 1000;
    if (d > maxWakeMm) maxWakeMm = d;
  }
  assert.ok(maxWakeMm > 5.0, `Cloth failed to wake up under wind! maxWake=${maxWakeMm.toFixed(2)}mm`);
});

test('Unwearing all garments produces a clean 0-vertex bare avatar document and kernel frame', () => {
  const emptyDoc = composeMultiGarmentPatternDocument(
    [],
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.equal(emptyDoc.pieces.length, 0);
  assert.equal(emptyDoc.sewingLines.length, 0);

  const fabric = getSimulationFabricById('wool-crepe')!;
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
      substeps: 6,
      gravityY: -9.81,
      particleDistanceMm: 22,
      pattern2DDocument: buildTailored2DPatternDocument(
        'atelier-dress',
        BASE_MEASUREMENTS,
        DEFAULT_GARMENT_CONSTRUCTION
      )
    },
    []
  );

  const bareFrame = kernel.setPattern2DDocument(emptyDoc, false);
  assert.ok(bareFrame);
  assert.equal(bareFrame.positions.length, 0);
  assert.equal(bareFrame.metrics.vertexCount, 0);
  assert.equal(bareFrame.metrics.triangleCount, 0);
  assert.equal(bareFrame.panels?.length ?? 0, 0);
});
