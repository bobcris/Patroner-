/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument,
  GARMENT_ARCHETYPE_CATALOG,
  MULTI_GARMENT_OUTFIT_PRESETS
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel, evaluateAvatarRadiusAtY } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type GarmentArchetypeId,
  type SimulationConfig
} from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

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

function createSimConfig(
  archetype: Exclude<GarmentArchetypeId, 'auto'>,
  fabricId: string,
  doc: ReturnType<typeof buildTailored2DPatternDocument>,
  garmentLayerPhysics?: SimulationConfig['garmentLayerPhysics']
): SimulationConfig {
  const fabric = getSimulationFabricById(fabricId)!;
  return {
    revisionId: 1,
    garmentCategory: 'bodice',
    silhouette: archetype,
    measurements: STUDIO_MEASUREMENTS,
    poseId: 'CATWALK_WALK',
    fabric,
    pieces: [],
    gravityY: -9.81,
    substeps: 8,
    meshSource: 'baseline',
    particleDistanceMm: 22,
    physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, thicknessMm: fabric.thicknessMm },
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype },
    physicsEnv: { ...DEFAULT_PHYSICS_ENVIRONMENT },
    wind: { ...DEFAULT_WIND_CONFIG, enabled: false, speedMps: 0 },
    pattern2DDocument: doc,
    garmentLayerPhysics
  };
}

function measureUpperTorsoMeanClearanceMm(
  positions: Float32Array,
  yMin = 1.06,
  yMax = 1.32
): number {
  let sumMm = 0;
  let count = 0;
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (y < yMin || y > yMax) continue;
    // Exclude sleeve vertices far out on arms
    if (Math.abs(x) > 0.21) continue;
    const { rx, rz } = evaluateAvatarRadiusAtY(y, STUDIO_MEASUREMENTS);
    const theta = Math.atan2(x, z);
    const skinR = Math.hypot(Math.sin(theta) * rx, Math.cos(theta) * rz);
    const clothR = Math.hypot(x, z);
    sumMm += (clothR - skinR) * 1000;
    count += 1;
  }
  return count > 0 ? sumMm / count : 0;
}

test('New tight tops and raw selvedge jeans are registered in catalog and outfit presets', () => {
  const newIds = ['fitted-tank', 'fitted-turtleneck', 'tight-tunic', 'selvedge-jeans'] as const;
  for (const id of newIds) {
    const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === id);
    assert.ok(meta, `Missing catalog entry for ${id}`);
    assert.ok(meta.defaultFabricId, `Missing tuned defaultFabricId for ${id}`);
  }
  assert.ok(MULTI_GARMENT_OUTFIT_PRESETS.some(p => p.id === 'fitted-denim-look'));
  assert.ok(MULTI_GARMENT_OUTFIT_PRESETS.some(p => p.id === 'sculpted-tunic-look'));
});

test('Region-aware layer offsets eliminate phantom upper-torso air gap on standalone tops and boxers+tee outfits', () => {
  // 1. Standalone T-shirt at layerIndex=1 (no bra underneath) must have 0mm vertexLayerOffset!
  const soloTeeDoc = composeMultiGarmentPatternDocument(
    [{ instanceId: 'g-tee', archetypeId: 'crew-tshirt', label: 'T-Shirt', layerIndex: 1 }],
    STUDIO_MEASUREMENTS,
    { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'crew-tshirt' }
  );
  const soloCompiled = compilePattern2DDocumentTo3DMesh(soloTeeDoc, null, STUDIO_MEASUREMENTS, 24, false);
  const maxSoloOffset = Math.max(...Array.from(soloCompiled.vertexLayerOffset));
  assert.equal(maxSoloOffset, 0, `Standalone L1 T-shirt must have 0m layer offset, got ${maxSoloOffset}`);

  // 2. Boxers (L0 lower-only) + Pants (L1 lower) + T-Shirt (L2 upper-only):
  // T-shirt bodice/sleeves must get 0mm offset (nothing is underneath on chest!), while Pants get 4.2mm over Boxers!
  const btpPreset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'boxers-tee-pants')!;
  const btpDoc = composeMultiGarmentPatternDocument(
    btpPreset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const btpCompiled = compilePattern2DDocumentTo3DMesh(btpDoc, null, STUDIO_MEASUREMENTS, 24, false);
  const teePanels = btpCompiled.panels.filter(p => p.garmentInstanceId === 'g-top');
  const pantPanels = btpCompiled.panels.filter(p => p.garmentInstanceId === 'g-bot');
  assert.ok(teePanels.length > 0 && pantPanels.length > 0);
  for (const tp of teePanels) {
    for (let v = tp.vertexStart; v < tp.vertexStart + tp.vertexCount; v++) {
      const vy = btpCompiled.positions[v * 3 + 1];
      if (vy > 1.12) {
        assert.equal(
          btpCompiled.vertexLayerOffset[v],
          0,
          `T-shirt chest in boxers-tee-pants should sit on bare chest (0mm layer offset), got ${btpCompiled.vertexLayerOffset[v]}`
        );
      } else if (vy < 1.04) {
        assert.ok(
          btpCompiled.vertexLayerOffset[v] >= 0.005,
          `T-shirt waist hem over pants waistband should clear by >=5mm to prevent Z-fighting, got ${(btpCompiled.vertexLayerOffset[v] * 1000).toFixed(2)}mm`
        );
      }
    }
  }
  const pantOffset = btpCompiled.vertexLayerOffset[pantPanels[0].vertexStart];
  assert.ok(
    pantOffset > 0.003 && pantOffset < 0.006,
    `Pants over Boxers should have tight ~4.2mm layer offset, got ${(pantOffset * 1000).toFixed(2)}mm`
  );
});

test('Tight tops (fitted-tank, fitted-turtleneck, tight-tunic, crew-tshirt, draped-tunic) hug upper torso closely during walking', () => {
  const cases: ReadonlyArray<{
    readonly arch: Exclude<GarmentArchetypeId, 'auto'>;
    readonly fabricId: string;
    readonly maxMeanClearanceMm: number;
  }> = [
    { arch: 'fitted-tank', fabricId: 'rib-knit-2x2', maxMeanClearanceMm: 14 },
    { arch: 'fitted-turtleneck', fabricId: 'ponte-roma', maxMeanClearanceMm: 15 },
    { arch: 'tight-tunic', fabricId: 'ponte-roma', maxMeanClearanceMm: 15 },
    { arch: 'crew-tshirt', fabricId: 'cotton-jersey', maxMeanClearanceMm: 18 },
    { arch: 'draped-tunic', fabricId: 'silk-duchess-satin', maxMeanClearanceMm: 19 }
  ];

  for (const c of cases) {
    const doc = buildTailored2DPatternDocument(c.arch, STUDIO_MEASUREMENTS, {
      ...DEFAULT_GARMENT_CONSTRUCTION,
      archetype: c.arch
    });
    const kernel = new ClothSimKernel();
    const cfg = createSimConfig(c.arch, c.fabricId, doc);
    kernel.initialize(cfg, []);
    kernel.setWalkCycle(true);

    let frame = kernel.step(1, 1 / 60)!;
    for (let f = 0; f < 22; f++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }

    // Zero NaNs across all vertices
    for (let i = 0; i < frame.positions.length; i++) {
      assert.ok(Number.isFinite(frame.positions[i]), `${c.arch}: NaN vertex at index ${i}`);
    }

    const meanGapMm = measureUpperTorsoMeanClearanceMm(frame.positions);
    assert.ok(
      meanGapMm < c.maxMeanClearanceMm,
      `${c.arch} upper-torso mean radial clearance too large: ${meanGapMm.toFixed(1)}mm (expected < ${c.maxMeanClearanceMm}mm)`
    );
  }
});

test('Raw Selvedge Denim physics & jeans walking stability diverge sharply from fluid silk charmeuse', () => {
  const denim = getSimulationFabricById('selvedge-denim')!;
  const silk = getSimulationFabricById('silk-charmeuse')!;
  assert.ok(denim.cloPhysics.bendWarp >= 2.9, 'selvedge-denim bendWarp must be >= 2.9');
  assert.ok(denim.cloPhysics.maxStretchLimit <= 1.04, 'selvedge-denim must be near-zero stretch');
  assert.ok(denim.visual.roughness >= 0.90, 'raw denim must be matte cotton roughness >= 0.90');

  const jeansDoc = buildTailored2DPatternDocument('selvedge-jeans', STUDIO_MEASUREMENTS, {
    ...DEFAULT_GARMENT_CONSTRUCTION,
    archetype: 'selvedge-jeans'
  });
  assert.ok((jeansDoc.features?.length ?? 0) >= 4, 'selvedge-jeans should include shank button, fly zip, and belt loops');
  assert.ok((jeansDoc.internalLines?.length ?? 0) >= 6, 'selvedge-jeans should include copper topstitch detail lines');

  const runWalkingJeans = (fabricId: string) => {
    const kernel = new ClothSimKernel();
    const cfg = createSimConfig('selvedge-jeans', fabricId, jeansDoc);
    kernel.initialize(cfg, []);
    kernel.setWalkCycle(true);
    let frame = kernel.step(1, 1 / 60)!;
    for (let f = 0; f < 28; f++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    return frame;
  };

  const denimFrame = runWalkingJeans(denim.id);
  const silkFrame = runWalkingJeans(silk.id);

  let rmsDiffMm = 0;
  let denimMinY = Infinity;
  let denimMaxY = -Infinity;
  const nVerts = denimFrame.positions.length / 3;
  for (let i = 0; i < nVerts; i++) {
    const dx = denimFrame.positions[i * 3] - silkFrame.positions[i * 3];
    const dy = denimFrame.positions[i * 3 + 1] - silkFrame.positions[i * 3 + 1];
    const dz = denimFrame.positions[i * 3 + 2] - silkFrame.positions[i * 3 + 2];
    rmsDiffMm += dx * dx + dy * dy + dz * dz;
    const py = denimFrame.positions[i * 3 + 1];
    assert.ok(Number.isFinite(py), 'NaN in walking selvedge jeans');
    if (py < denimMinY) denimMinY = py;
    if (py > denimMaxY) denimMaxY = py;
  }
  rmsDiffMm = Math.sqrt(rmsDiffMm / Math.max(1, nVerts)) * 1000;

  assert.ok(
    rmsDiffMm > 1.5,
    `Raw denim jeans must diverge measurably from silk charmeuse during walking (RMS diff = ${rmsDiffMm.toFixed(2)}mm)`
  );
  assert.ok(denimMaxY > 0.96, `Selvedge jeans waistband must stay anchored at waist (got maxY=${denimMaxY.toFixed(3)})`);
  assert.ok(denimMinY < 0.28, `Selvedge jeans legs must extend cleanly to ankle (got minY=${denimMinY.toFixed(3)})`);
});

test('Multi-garment fitted-denim-look (Rib Tank + Selvedge Jeans) walks cleanly with independent per-garment fabric mechanics', () => {
  const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'fitted-denim-look')!;
  const doc = composeMultiGarmentPatternDocument(
    preset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const ribFab = getSimulationFabricById('rib-knit-2x2')!;
  const denimFab = getSimulationFabricById('selvedge-denim')!;

  const kernel = new ClothSimKernel();
  const cfg = createSimConfig('selvedge-jeans', 'rib-knit-2x2', doc, [
    {
      instanceId: 'g-tank',
      layerIndex: 1,
      fabric: ribFab,
      physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, thicknessMm: ribFab.thicknessMm }
    },
    {
      instanceId: 'g-jeans',
      layerIndex: 1,
      fabric: denimFab,
      physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, thicknessMm: denimFab.thicknessMm }
    }
  ]);
  kernel.initialize(cfg, []);
  kernel.setWalkCycle(true);

  let frame = kernel.step(1, 1 / 60)!;
  for (let f = 0; f < 25; f++) {
    frame = kernel.step(1, 1 / 60) ?? frame;
  }
  for (let i = 0; i < frame.positions.length; i++) {
    assert.ok(Number.isFinite(frame.positions[i]), `NaN vertex in fitted-denim-look at ${i}`);
  }
  const tankClearanceMm = measureUpperTorsoMeanClearanceMm(frame.positions);
  assert.ok(
    tankClearanceMm < 14,
    `Rib Tank in fitted-denim-look should fit closely on upper torso, got ${tankClearanceMm.toFixed(1)}mm`
  );
});
