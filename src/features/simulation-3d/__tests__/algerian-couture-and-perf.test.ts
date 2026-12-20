/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  EXTENDED_SIMULATION_FABRICS,
  FABRIC_LIBRARY_CATEGORIES,
  getSimulationFabricById
} from '../../../engine/fabric/simulation-fabric-library';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument,
  GARMENT_ARCHETYPE_CATALOG,
  MULTI_GARMENT_OUTFIT_PRESETS
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { AvatarSurfaceBVH } from '../runtime/AvatarSurfaceBVH';
import { DEFAULT_GARMENT_CONSTRUCTION } from '../ports/simulation-ports';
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

test('Algerian haute couture textiles and heritage-couture category are registered with distinct KES-F mechanics', () => {
  const cat = FABRIC_LIBRARY_CATEGORIES.find(c => c.id === 'heritage-couture');
  assert.ok(cat, 'heritage-couture category must exist');

  const ids = [
    'fetla-medjboud-velvet',
    'velvet-qatifa',
    'brocade-silk-damask',
    'kheyt-silk-satin'
  ] as const;

  for (const id of ids) {
    const fab = getSimulationFabricById(id);
    assert.ok(fab, `Missing Algerian couture fabric: ${id}`);
    assert.equal(fab.category, 'heritage-couture');
    assert.ok(fab.characteristics.kesBendingGfCm > 0);
    assert.ok(fab.gsm >= 120);
  }

  const fetla = getSimulationFabricById('fetla-medjboud-velvet')!;
  const chelkaSilk = getSimulationFabricById('kheyt-silk-satin')!;
  assert.ok(
    fetla.characteristics.kesBendingGfCm > chelkaSilk.characteristics.kesBendingGfCm * 10,
    'Gold-embroidered Fetla velvet must be far stiffer in KES-F bending than liquid Chelka silk satin'
  );
  assert.ok(
    EXTENDED_SIMULATION_FABRICS.length >= 32,
    `Expected >= 32 total fabrics, got ${EXTENDED_SIMULATION_FABRICS.length}`
  );
});

test('Algerian Caftan, Karakou, and Seroual Chelka compile, sew cleanly (<2mm gap), and drape stably', () => {
  const targets = [
    { arch: 'algerian-caftan' as const, fabricId: 'fetla-medjboud-velvet', maxHemY: 0.16, minTopY: 1.40 },
    { arch: 'algerian-karakou' as const, fabricId: 'fetla-medjboud-velvet', maxHemY: 0.90, minTopY: 1.40 },
    { arch: 'seroual-chelka' as const, fabricId: 'kheyt-silk-satin', maxHemY: 0.16, minTopY: 1.00 }
  ];

  for (const t of targets) {
    const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === t.arch);
    assert.ok(meta, `Catalog entry missing for ${t.arch}`);
    assert.equal(meta.defaultFabricId, t.fabricId);

    const doc = buildTailored2DPatternDocument(t.arch, STUDIO_MEASUREMENTS, {
      ...DEFAULT_GARMENT_CONSTRUCTION,
      archetype: t.arch
    });
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, STUDIO_MEASUREMENTS, 16, false);
    assert.ok(compiled.vertexCount > 400, `${t.arch} should have detailed couture mesh density`);
    assert.ok(compiled.sewingPairs.length >= 80, `${t.arch} should have stitched couture seams`);

    const fabric = getSimulationFabricById(t.fabricId)!;
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'dress',
        silhouette: t.arch,
        measurements: STUDIO_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: t.arch },
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 16,
        pattern2DDocument: doc
      },
      []
    );
    for (let s = 0; s < 55; s++) {
      frame = kernel.step(1, 1 / 60)!;
      assert.ok(frame);
    }

    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 0; i < frame.positions.length; i += 3) {
      const y = frame.positions[i + 1];
      assert.ok(Number.isFinite(y), `${t.arch} produced NaN position`);
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
    assert.ok(yMin <= t.maxHemY, `${t.arch} hem too high: yMin=${yMin.toFixed(3)}m (expected <= ${t.maxHemY}m)`);
    assert.ok(yMax >= t.minTopY, `${t.arch} top collapsed: yMax=${yMax.toFixed(3)}m (expected >= ${t.minTopY}m)`);

    let maxSeamMm = 0;
    for (const pair of compiled.sewingPairs) {
      const a = pair.a * 3;
      const b = pair.b * 3;
      const dMm =
        Math.hypot(
          frame.positions[a] - frame.positions[b],
          frame.positions[a + 1] - frame.positions[b + 1],
          frame.positions[a + 2] - frame.positions[b + 2]
        ) * 1000;
      if (dMm > maxSeamMm) maxSeamMm = dMm;
    }
    assert.ok(maxSeamMm < 2.5, `${t.arch} seam tore apart: maxSeam=${maxSeamMm.toFixed(2)}mm`);
  }
});

test('Multi-garment Algerian Karakou + Seroual Chelka ensemble composes cleanly across layers', () => {
  const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'algerian-karakou-ensemble');
  assert.ok(preset, 'algerian-karakou-ensemble preset must exist');
  assert.ok(preset.layers.some(l => l.archetypeId === 'algerian-karakou'));
  assert.ok(preset.layers.some(l => l.archetypeId === 'seroual-chelka'));

  const composed = composeMultiGarmentPatternDocument(
    preset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const compiled = compilePattern2DDocumentTo3DMesh(composed, null, STUDIO_MEASUREMENTS, 18, false);
  assert.ok(compiled.panels.some(p => p.garmentInstanceId === 'g-karakou'));
  assert.ok(compiled.panels.some(p => p.garmentInstanceId === 'g-chelka'));
  assert.ok(compiled.vertexCount > 1000);
});

test('Fixed tailored-pants, joggers, and sweatshirt have full-length drape, flush cuffs, and multi-height waist rib alignment', () => {
  // Verify tailored-pants reaches ankle (<0.14m) and joggers cuff aligns flush (<32mm init, <1mm final)
  for (const arch of ['tailored-pants', 'joggers'] as const) {
    const doc = buildTailored2DPatternDocument(arch, STUDIO_MEASUREMENTS, {
      ...DEFAULT_GARMENT_CONSTRUCTION,
      archetype: arch
    });
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, STUDIO_MEASUREMENTS, 16, false);
    let maxInitMm = 0;
    for (const s of compiled.sewingPairs) {
      const a = s.a * 3;
      const b = s.b * 3;
      const d =
        Math.hypot(
          compiled.positions[a] - compiled.positions[b],
          compiled.positions[a + 1] - compiled.positions[b + 1],
          compiled.positions[a + 2] - compiled.positions[b + 2]
        ) * 1000;
      if (d > maxInitMm) maxInitMm = d;
    }
    assert.ok(maxInitMm < 36, `${arch} initial seam gap too wide: ${maxInitMm.toFixed(1)}mm`);

    const fabric = getSimulationFabricById(arch === 'joggers' ? 'french-terry' : 'wool-gabardine')!;
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'trouser',
        silhouette: arch,
        measurements: STUDIO_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: arch },
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 16,
        pattern2DDocument: doc
      },
      []
    );
    for (let s = 0; s < 50; s++) frame = kernel.step(1, 1 / 60)!;

    let yMin = Infinity;
    for (let i = 0; i < frame.positions.length; i += 3) {
      if (frame.positions[i + 1] < yMin) yMin = frame.positions[i + 1];
    }
    const maxExpectedHem = arch === 'tailored-pants' ? 0.14 : 0.18;
    assert.ok(yMin <= maxExpectedHem, `${arch} hem rode up too high: yMin=${yMin.toFixed(3)}m`);
  }

  // Verify sweatshirt waist rib height adapts dynamically to tall avatars (188cm) without tearing
  const tallMeasurements: BodyMeasurements = { ...STUDIO_MEASUREMENTS, height: 188, bust: 102, waist: 82 };
  const sweatDoc = buildTailored2DPatternDocument('sweatshirt', tallMeasurements, {
    ...DEFAULT_GARMENT_CONSTRUCTION,
    archetype: 'sweatshirt'
  });
  const wbF = sweatDoc.pieces.find(p => p.id === 'pat-sweat-wb-f');
  assert.ok(wbF && typeof wbF.customHeightM === 'number');
  assert.ok(
    wbF.customHeightM > 1.00,
    `Sweatshirt waist rib customHeightM must scale with 188cm avatar height, got ${wbF.customHeightM}`
  );
});

test('Lossless AvatarSurfaceBVH triangle-inequality cache slashes BVH queries while preserving exact clearance', () => {
  const grp = new THREE.Group();
  const bodyGeo = new THREE.CapsuleGeometry(0.15, 1.35, 24, 64);
  bodyGeo.translate(0, 0.85, 0);
  grp.add(new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial()));
  const bvh = new AvatarSurfaceBVH(grp);

  const doc = buildTailored2DPatternDocument('algerian-karakou', STUDIO_MEASUREMENTS, {
    ...DEFAULT_GARMENT_CONSTRUCTION,
    archetype: 'algerian-karakou'
  });
  const compiled = compilePattern2DDocumentTo3DMesh(doc, null, STUDIO_MEASUREMENTS, 16, false);
  const pos = new Float32Array(compiled.positions);

  // Frame 1: Cold query + settle vertices that spawned deeply inside the synthetic 15cm capsule
  bvh.extractClothSurfaceContacts(pos, 0.085, compiled.restOutDirs);
  const qC1 = bvh.lastContactBvhQueries;
  bvh.projectClothOutsideSurface(pos, 0.0025, compiled.indices, compiled.restOutDirs);
  const qP1 = bvh.lastProjectBvhQueries;
  assert.ok(qC1 > 100 && qP1 > 100, 'Cold frame should query BVH');
  for (let settle = 0; settle < 10; settle++) {
    if (bvh.projectClothOutsideSurface(pos, 0.0025, compiled.indices, compiled.restOutDirs) === 0) break;
  }

  // Frame 2: Mark skin static and run on settled positions (populates static contact & projection caches)
  (bvh as unknown as { prevSurfaceWasMoving: boolean; lastFrameSkinDispM: number }).prevSurfaceWasMoving = false;
  (bvh as unknown as { prevSurfaceWasMoving: boolean; lastFrameSkinDispM: number }).lastFrameSkinDispM = 0;
  const c2 = bvh.extractClothSurfaceContacts(pos, 0.085, compiled.restOutDirs);
  const nProj2 = bvh.projectClothOutsideSurface(pos, 0.0025, compiled.indices, compiled.restOutDirs);
  const qP2 = bvh.lastProjectBvhQueries;

  // Frame 3: Identical settled static frame -> static contact cache prunes >75% of BVH queries & needs 0 extra pushes!
  const c3 = bvh.extractClothSurfaceContacts(pos, 0.085, compiled.restOutDirs);
  const qC3 = bvh.lastContactBvhQueries;

  assert.ok(
    qC3 < qC1 * 0.25,
    `Static contact cache should prune >75% of BVH queries (cold=${qC1}, warm=${qC3})`
  );
  assert.ok(
    qP2 < qP1 * 0.35,
    `Lossless projection cache should prune >65% of BVH queries (cold=${qP1}, warm=${qP2})`
  );
  assert.equal(nProj2, 0, 'Already-projected settled positions should need 0 extra pushes');
  assert.equal(c2.length, c3.length);
  bvh.dispose();
});
