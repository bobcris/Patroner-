/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureFsseGarmentFabricsRegistered,
  FSSE_BRALETTE_BAND_FABRIC_ID,
  FSSE_BRALETTE_BODY_FABRIC_ID,
  getBraletteFsseAssignment,
  getFsseAssignmentForArchetype,
  getGarmentAssignedFsseProfiles
} from '../garment-textile-assignments';
import { generateKnittedRuc } from '../knitted-engine';
import { getSimulationFabricById } from '../../fabric/simulation-fabric-library';
import {
  buildFabricNativeOverride,
  resolveLiveConstitutiveMaterialSI,
  resolveNativeCloProfile
} from '../../../features/simulation-3d/worker/physical-constitutive-bridge';
import {
  buildTailored2DPatternDocument,
  GARMENT_ARCHETYPE_CATALOG,
  MULTI_GARMENT_OUTFIT_PRESETS
} from '../../../features/simulation-3d/runtime/pattern-2d-cad-engine';
import { ClothSimKernel } from '../../../features/simulation-3d/worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  type GarmentLayerPhysicsSpec
} from '../../../features/simulation-3d/ports/simulation-ports';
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

test('Bralette FSSE assignment generates physically valid 2x2 Rib body & 1x1 Compression Band microstructures', () => {
  const assignments = ensureFsseGarmentFabricsRegistered();
  assert.ok(assignments.length >= 1);

  const assignment = getBraletteFsseAssignment();
  assert.equal(assignment.archetypeId, 'bralette-briefs');
  assert.equal(assignment.primaryFabricId, FSSE_BRALETTE_BODY_FABRIC_ID);
  assert.equal(assignment.zones.length, 2);
  assert.equal(getFsseAssignmentForArchetype('bralette-briefs')?.archetypeId, 'bralette-briefs');
  assert.equal(getGarmentAssignedFsseProfiles().length, 2);

  const bodyZone = assignment.zones.find(z => z.fabricId === FSSE_BRALETTE_BODY_FABRIC_ID);
  const bandZone = assignment.zones.find(z => z.fabricId === FSSE_BRALETTE_BAND_FABRIC_ID);
  assert.ok(bodyZone, 'Missing Bralette 2x2 Rib body zone');
  assert.ok(bandZone, 'Missing Bralette 1x1 Compression Band zone');

  // Verify Scale 1 balanced 2x2 rib & dense 1x1 rib topologies + valid 3D RUC geometry
  assert.equal(bodyZone.profile.definition.construction.family, 'knitted');
  if (bodyZone.profile.definition.construction.family === 'knitted') {
    assert.equal(bodyZone.profile.definition.construction.subtype, 'rib');
    assert.equal(bodyZone.profile.definition.construction.ribFrontWales, 2);
    assert.equal(bodyZone.profile.definition.construction.ribBackWales, 2);
  }
  assert.equal(bandZone.profile.definition.construction.family, 'knitted');
  if (bandZone.profile.definition.construction.family === 'knitted') {
    assert.equal(bandZone.profile.definition.construction.subtype, 'rib');
    assert.equal(bandZone.profile.definition.construction.ribFrontWales, 1);
    assert.equal(bandZone.profile.definition.construction.ribBackWales, 1);
  }

  const bodyRuc = generateKnittedRuc(bodyZone.profile.definition);
  const bandRuc = generateKnittedRuc(bandZone.profile.definition);
  assert.ok(bodyRuc.yarns.length >= 3, '2x2 rib RUC must contain multiple interlocking knitted courses');
  assert.ok(bandRuc.yarns.length >= 3, '1x1 rib band RUC must contain multiple interlocking knitted courses');
  assert.ok(bodyRuc.arealDensityKgM2 > 0.12 && bodyRuc.arealDensityKgM2 < 0.32);
  assert.ok(
    bandRuc.arealDensityKgM2 > bodyRuc.arealDensityKgM2,
    `Compression band (${(bandRuc.arealDensityKgM2 * 1000).toFixed(0)} gsm) must be denser than body 2x2 rib (${(bodyRuc.arealDensityKgM2 * 1000).toFixed(0)} gsm)`
  );

  // Verify dynamic registry lookup and worker-serializable payloads
  const registeredBody = getSimulationFabricById(FSSE_BRALETTE_BODY_FABRIC_ID);
  const registeredBand = getSimulationFabricById(FSSE_BRALETTE_BAND_FABRIC_ID);
  assert.ok(registeredBody, 'Body FSSE fabric must be registered');
  assert.ok(registeredBand, 'Band FSSE fabric must be registered');
  assert.ok(registeredBody.fsseConstitutive, 'Body FSSE fabric must carry worker-safe fsseConstitutive tensor');
  assert.ok(registeredBand.fsseConstitutive, 'Band FSSE fabric must carry worker-safe fsseConstitutive tensor');

  // Compression waistband must exhibit higher skin grip and higher membrane stiffness than body 2x2 rib
  const bodyClo = resolveNativeCloProfile(registeredBody);
  const bandClo = resolveNativeCloProfile(registeredBand);
  assert.ok(
    bandClo.skinFriction > bodyClo.skinFriction,
    `1x1 band skinFriction (${bandClo.skinFriction}) should exceed 2x2 body (${bodyClo.skinFriction})`
  );
  assert.ok(
    registeredBand.fsseConstitutive.eWeftNM > registeredBody.fsseConstitutive.eWeftNM,
    `1x1 band circumferential E_weft (${registeredBand.fsseConstitutive.eWeftNM.toFixed(1)} N/m) should exceed 2x2 body (${registeredBody.fsseConstitutive.eWeftNM.toFixed(1)} N/m)`
  );
});

test('Physical constitutive bridge consumes worker-serialized FSSE Scale-2 tensors directly with exact Maxwell-Betti reciprocity', () => {
  ensureFsseGarmentFabricsRegistered();
  const bodyFabric = getSimulationFabricById(FSSE_BRALETTE_BODY_FABRIC_ID)!;
  const bandFabric = getSimulationFabricById(FSSE_BRALETTE_BAND_FABRIC_ID)!;

  // Simulate postMessage JSON round-trip (as happens crossing into cloth-sim.worker.ts)
  const workerBodyFabric = JSON.parse(JSON.stringify(bodyFabric));
  const workerBandFabric = JSON.parse(JSON.stringify(bandFabric));

  const bodyMat = resolveLiveConstitutiveMaterialSI(
    workerBodyFabric,
    buildFabricNativeOverride(workerBodyFabric)
  );
  const bandMat = resolveLiveConstitutiveMaterialSI(
    workerBandFabric,
    buildFabricNativeOverride(workerBandFabric)
  );

  for (const [label, mat, src] of [
    ['body-2x2', bodyMat, bodyFabric.fsseConstitutive!],
    ['band-1x1', bandMat, bandFabric.fsseConstitutive!]
  ] as const) {
    assert.ok(Number.isFinite(mat.eWarpNM) && mat.eWarpNM > 0, `${label} invalid eWarpNM`);
    assert.ok(Number.isFinite(mat.eWeftNM) && mat.eWeftNM > 0, `${label} invalid eWeftNM`);
    assert.ok(Number.isFinite(mat.gShearNM) && mat.gShearNM > 0, `${label} invalid gShearNM`);
    assert.ok(
      Math.abs(mat.eWarpNM - src.eWarpNM) < 1e-3,
      `${label} bridge altered FSSE eWarpNM (${mat.eWarpNM} vs ${src.eWarpNM})`
    );
    assert.ok(
      Math.abs(mat.eWeftNM - src.eWeftNM) < 1e-3,
      `${label} bridge altered FSSE eWeftNM (${mat.eWeftNM} vs ${src.eWeftNM})`
    );

    // Exact Maxwell-Betti reciprocity: nu12 * E2 === nu21 * E1
    const mbResidual = Math.abs(mat.nu12 * mat.eWeftNM - mat.nu21 * mat.eWarpNM);
    assert.ok(
      mbResidual < 1e-5 * Math.max(mat.eWarpNM, mat.eWeftNM),
      `${label} violated Maxwell-Betti reciprocity: residual=${mbResidual}`
    );

    // Positive-definite orthotropic membrane stiffness matrix
    const det = mat.c11NM * mat.c22NM - mat.c12NM * mat.c12NM;
    assert.ok(det > 0 && mat.c66NM > 0, `${label} stiffness matrix is not positive definite`);

    // Rib knits have stronger vertical wale support stiffness than circumferential course stretch
    assert.ok(
      mat.eWarpNM > mat.eWeftNM,
      `${label} expected vertical wale E_warp (${mat.eWarpNM.toFixed(1)}) > course E_weft (${mat.eWeftNM.toFixed(1)})`
    );
  }
});

test('Bralette catalog, outfit presets, and 2D pattern waistband zones wire both FSSE fabrics cleanly', () => {
  ensureFsseGarmentFabricsRegistered();

  const braArchetype = GARMENT_ARCHETYPE_CATALOG.find(a => a.id === 'bralette-briefs');
  assert.ok(braArchetype, 'bralette-briefs archetype missing from catalog');
  assert.equal(braArchetype.defaultFabricId, FSSE_BRALETTE_BODY_FABRIC_ID);

  const braPresetLayers = MULTI_GARMENT_OUTFIT_PRESETS.flatMap(p => p.layers).filter(
    l => l.archetypeId === 'bralette-briefs'
  );
  assert.ok(braPresetLayers.length >= 1, 'Expected bralette-briefs in at least one multi-garment outfit preset');
  for (const layer of braPresetLayers) {
    assert.equal(layer.fabricId, FSSE_BRALETTE_BODY_FABRIC_ID);
  }

  const doc = buildTailored2DPatternDocument(
    'bralette-briefs',
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const wbFront = doc.pieces.find(p => p.id === 'pat-uw-wb-f');
  const wbBack = doc.pieces.find(p => p.id === 'pat-uw-wb-b');
  const braFront = doc.pieces.find(p => p.id === 'pat-bra-f');
  assert.ok(wbFront && wbBack && braFront, 'Expected bralette front and brief waistband pieces');
  assert.equal(wbFront.fabricId, FSSE_BRALETTE_BAND_FABRIC_ID);
  assert.equal(wbBack.fabricId, FSSE_BRALETTE_BAND_FABRIC_ID);
  // Cups inherit the host garment layer fabric (so user fabric swaps work)
  assert.equal(braFront.fabricId, undefined);
});

test('Live 3D ClothSimKernel simulates Bralette cleanly on dual-zone FSSE 2x2 Rib + 1x1 Band mechanics', () => {
  ensureFsseGarmentFabricsRegistered();
  const bodyFabric = getSimulationFabricById(FSSE_BRALETTE_BODY_FABRIC_ID)!;
  const bandFabric = getSimulationFabricById(FSSE_BRALETTE_BAND_FABRIC_ID)!;

  const doc = buildTailored2DPatternDocument(
    'bralette-briefs',
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  // Mirror SimulationRuntimeContext's per-piece layer physics array
  const layerPhysics: GarmentLayerPhysicsSpec[] = [
    {
      instanceId: 'piece:pat-uw-wb-f',
      layerIndex: 0,
      fabric: bandFabric,
      physicsOverride: buildFabricNativeOverride(bandFabric)
    },
    {
      instanceId: 'piece:pat-uw-wb-b',
      layerIndex: 0,
      fabric: bandFabric,
      physicsOverride: buildFabricNativeOverride(bandFabric)
    }
  ];

  const kernel = new ClothSimKernel();
  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'bralette-briefs',
      measurements: BASE_MEASUREMENTS,
      fabric: bodyFabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 20,
      pattern2DDocument: doc,
      garmentLayerPhysics: layerPhysics
    },
    []
  );

  const braPanel = initFrame.panels?.find(p => p.pieceId === 'pat-bra-f');
  const wbPanel = initFrame.panels?.find(p => p.pieceId === 'pat-uw-wb-f');
  assert.ok(braPanel && wbPanel, 'Expected compiled bralette front & waistband panels');

  const meanY = (pos: Float32Array, start: number, count: number) => {
    let s = 0;
    for (let i = start; i < start + count; i++) s += pos[i * 3 + 1];
    return count > 0 ? s / count : 0;
  };

  const initBraY = meanY(initFrame.positions, braPanel.vertexStart, braPanel.vertexCount);
  let settledBraY = initBraY;
  let lastPos = initFrame.positions;

  for (let f = 0; f < 130; f++) {
    const stepped = kernel.step(1, 1 / 60);
    assert.ok(stepped, `Simulation returned null frame at step ${f}`);
    lastPos = stepped.positions;
    if (f === 95) {
      settledBraY = meanY(lastPos, braPanel.vertexStart, braPanel.vertexCount);
    }
  }

  // Every vertex must remain strictly finite and within physiological bounding box
  for (let i = 0; i < lastPos.length; i++) {
    assert.ok(Number.isFinite(lastPos[i]), `Non-finite coordinate at index ${i}`);
    assert.ok(Math.abs(lastPos[i]) < 5.0, `Exploding cloth coordinate ${lastPos[i]} at index ${i}`);
  }

  const finalBraY = meanY(lastPos, braPanel.vertexStart, braPanel.vertexCount);
  const finalWbY = meanY(lastPos, wbPanel.vertexStart, wbPanel.vertexCount);
  let minZ = Infinity;
  for (let i = braPanel.vertexStart; i < braPanel.vertexStart + braPanel.vertexCount; i++) {
    if (lastPos[i * 3 + 2] < minZ) minZ = lastPos[i * 3 + 2];
  }
  const perFrameDriftMm = (Math.abs(settledBraY - finalBraY) * 1000) / 35;

  assert.ok(
    finalBraY >= 1.18 && finalBraY <= 1.38,
    `FSSE Bralette cups left anatomical bust zone! finalBraY=${finalBraY.toFixed(3)}m`
  );
  assert.ok(
    finalWbY >= 0.82 && finalWbY <= 1.08,
    `FSSE 1x1 Compression Waistband left anatomical waist zone! finalWbY=${finalWbY.toFixed(3)}m`
  );
  assert.ok(
    minZ > -0.045,
    `FSSE Bralette front panel wrapped behind the back! minZ=${minZ.toFixed(3)}m`
  );
  assert.ok(
    perFrameDriftMm < 0.25,
    `FSSE Bralette settling rate too high! perFrameDrift=${perFrameDriftMm.toFixed(3)}mm/frame`
  );
});
