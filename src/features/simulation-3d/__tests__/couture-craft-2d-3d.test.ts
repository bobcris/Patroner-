/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUTTON_THREAD_STYLE_CATALOG,
  BUTTON_THREAD_STYLE_LIST,
  CORDON_STYLE_CATALOG,
  CORDON_STYLE_LIST,
  COUTURE_STITCH_STYLE_CATALOG,
  COUTURE_STITCH_STYLE_LIST,
  GARMENT_CRAFT_PART_LIST,
  ZIPPER_STYLE_CATALOG,
  ZIPPER_STYLE_LIST,
  clipPolygonToRect,
  generate2DStitchMotifSegments,
  getStitchMotifLocalSegments
} from '../runtime/couture-craft-specs';
import {
  EDGE_FINISH_PRESETS,
  SEAM_TYPE_SPECS,
  addGarmentCraftPart,
  addPattern2DGarmentFeature,
  applyPattern2DEdgeFinishPreset,
  buildTailored2DPatternDocument,
  setPattern2DPieceMaterial,
  splitPieceIntoPatchworkGrid,
  updatePattern2DGarmentFeature,
  updatePattern2DSewingLine
} from '../runtime/pattern-2d-cad-engine';
import { addPattern2DInternalLine } from '../runtime/pattern-2d-booleans';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';
import { EXTENDED_SIMULATION_FABRICS } from '../../../engine/fabric/simulation-fabric-library';
import type { BodyMeasurements } from '../../../types';

const TEST_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 172,
  neckCircumference: 36,
  acrossBack: 38,
  bust: 90,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  backWaistLength: 41,
  waistToHip: 20,
  sleeveLength: 60,
  bicepsCircumference: 28,
  skirtLength: 64
};

const FABRIC_BY_ID = new Map(EXTENDED_SIMULATION_FABRICS.map(f => [f.id, f]));

test('all 14 couture stitch styles generate valid 2D and 3D motif segments and distinct physics', () => {
  assert.equal(COUTURE_STITCH_STYLE_LIST.length, 14);
  for (const spec of COUTURE_STITCH_STYLE_LIST) {
    const local3D = getStitchMotifLocalSegments(spec.id);
    assert.ok(local3D.length >= 1, `${spec.id} must produce 3D motif segments`);
    for (const seg of local3D) {
      assert.ok(Number.isFinite(seg.u0) && Number.isFinite(seg.v0) && Number.isFinite(seg.lift0Mm));
      assert.ok(Number.isFinite(seg.u1) && Number.isFinite(seg.v1) && Number.isFinite(seg.lift1Mm));
    }
    const segs2D = generate2DStitchMotifSegments(spec.id, 0, 0, 24, 0, 1.2, 0.8);
    assert.ok(segs2D.length >= 4, `${spec.id} must produce 2D SVG motif segments`);
    assert.ok(spec.tensileStiffnessMult > 0.4 && spec.tensileStiffnessMult <= 3.0);
  }
  assert.ok(
    COUTURE_STITCH_STYLE_CATALOG.piping.tensileStiffnessMult >
      COUTURE_STITCH_STYLE_CATALOG.baste.tensileStiffnessMult
  );
});

test('all 4 button thread styles, 4 zipper styles, 4 cordon styles, and 15 edge finish presets are complete', () => {
  assert.equal(BUTTON_THREAD_STYLE_LIST.length, 4);
  for (const id of ['x-cross', 'parallel', 'square-box', 'crowfoot'] as const) {
    assert.ok(BUTTON_THREAD_STYLE_CATALOG[id].threadBars.length >= 2);
  }

  assert.equal(ZIPPER_STYLE_LIST.length, 4);
  assert.equal(ZIPPER_STYLE_CATALOG.invisible.showExposedTeeth, false);
  assert.equal(ZIPPER_STYLE_CATALOG['two-way'].dualSliders, true);
  assert.ok(
    ZIPPER_STYLE_CATALOG['chunky-vislon'].tapeStiffnessMult >
      ZIPPER_STYLE_CATALOG.invisible.tapeStiffnessMult
  );

  assert.equal(CORDON_STYLE_LIST.length, 4);
  assert.ok(CORDON_STYLE_CATALOG['flat-tape'].flatAspect > 1.8);
  assert.ok(CORDON_STYLE_CATALOG['metallic-braid'].metalness > 0.5);

  assert.equal(Object.keys(EDGE_FINISH_PRESETS).length, 15);
  assert.ok(EDGE_FINISH_PRESETS['serged-overlock'].finish.stitchStyle === 'overlock');
  assert.ok(EDGE_FINISH_PRESETS['serged-folded-facing'].finish.foldEnabled);
  assert.ok(EDGE_FINISH_PRESETS['hong-kong-bound'].finish.foldStrength >= 0.7);
  assert.ok(EDGE_FINISH_PRESETS['blanket-edge'].finish.stitchStyle === 'blanket');

  assert.ok(SEAM_TYPE_SPECS['hong-kong-bound']);
  assert.ok(SEAM_TYPE_SPECS['serged-facing']);
});

test('Sutherland-Hodgman polygon clipper and patchwork 2x2 grid split preserve seams & assign multi-fabric slots', () => {
  const rect = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 }
  ];
  const sub = clipPolygonToRect(rect, 0, 10, 0, 10);
  assert.equal(sub.length, 4);

  const doc = buildTailored2DPatternDocument(
    'crew-tshirt',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const frontPiece = doc.pieces.find(p => p.arrangementZone === 'bodice-front') ?? doc.pieces[0];
  const initialCount = doc.pieces.length;

  const splitRes = splitPieceIntoPatchworkGrid(doc, frontPiece.id, 2, 2);
  assert.ok(splitRes, 'Patchwork 2x2 split must succeed');
  assert.equal(splitRes.createdPieceIds.length, 4);
  assert.equal(splitRes.doc.pieces.length, initialCount + 3);
  assert.ok(
    splitRes.doc.sewingLines.length > doc.sewingLines.length,
    'Internal patchwork sewing lines must be auto-created'
  );

  const patchPieces = splitRes.doc.pieces.filter(p => splitRes.createdPieceIds.includes(p.id));
  const uniqueFabrics = new Set(patchPieces.map(p => `${p.fabricId}:${p.colorHex}:${p.printFinish}`));
  assert.equal(uniqueFabrics.size, 4, 'Each 2x2 patchwork sub-piece should receive a distinct swatch');

  // Add a contrast pocket part
  const partRes = addGarmentCraftPart(splitRes.doc, 'patch-pocket');
  assert.equal(partRes.doc.pieces.length, splitRes.doc.pieces.length + 1);
  const addedPocket = partRes.doc.pieces.find(p => p.id === partRes.pieceId);
  assert.ok(addedPocket && addedPocket.fabricId === 'selvedge-denim');
  assert.equal(GARMENT_CRAFT_PART_LIST.length, 5);
});

test('2D -> 3D compilation emits multi-fabric materialKeys, zipper openRatio split, button thread styles, cordon cinch, stitch lines, and edge-finish-line anchors', () => {
  let doc = buildTailored2DPatternDocument(
    'atelier-dress',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const frontLeft =
    doc.pieces.find(p => p.arrangementZone === 'bodice-front') ?? doc.pieces[0];
  const seam =
    doc.sewingLines.find(s => s.a.pieceId === frontLeft.id || s.b.pieceId === frontLeft.id) ??
    doc.sewingLines[0];

  // 1. Assign per-piece fabric override
  doc = setPattern2DPieceMaterial(doc, frontLeft.id, {
    fabricId: 'selvedge-denim',
    colorHex: '#2C4A6E',
    printFinish: 'tartan'
  });

  // 2. Apply Hong Kong Bound edge finish to edge 2 & styled seam
  doc = applyPattern2DEdgeFinishPreset(doc, frontLeft.id, 2, 'hong-kong-bound');
  if (seam) {
    doc = updatePattern2DSewingLine(doc, seam.id, {
      seamType: 'hong-kong-bound',
      stitchStyle: 'blanket',
      threadColorHex: '#D4A039'
    });
  }

  // 3. Add Two-Way Zipper (50% open), Crowfoot Button Row, Metallic Cordon (82% cinch), and Feather Stitch Line
  const zipRes = addPattern2DGarmentFeature(doc, {
    kind: 'zipper',
    label: 'Two-Way Front Zipper',
    pieceId: frontLeft.id,
    localX: 2,
    localY: 5,
    localX2: 2,
    localY2: 38,
    sewingId: seam?.id,
    openRatio: 0.5,
    zipperStyle: 'two-way',
    tapeColorHex: '#181A1F'
  });
  doc = zipRes.doc;

  const btnRes = addPattern2DGarmentFeature(doc, {
    kind: 'button-row',
    label: 'Crowfoot Buttons',
    pieceId: frontLeft.id,
    localX: 6,
    localY: 8,
    localX2: 6,
    localY2: 36,
    count: 5,
    buttonThreadStyle: 'crowfoot',
    buttonHoles: 4,
    shankMm: 2.5,
    threadColorHex: '#F3EFE6'
  });
  doc = btnRes.doc;

  const cordRes = addPattern2DGarmentFeature(doc, {
    kind: 'drawstring',
    label: 'Metallic Cordon',
    pieceId: frontLeft.id,
    localX: 4,
    localY: 6,
    localX2: 8,
    localY2: 6,
    cordonStyle: 'metallic-braid',
    cordonThicknessMm: 6.0,
    cinchRatioPct: 82,
    sizeMm: 180
  });
  doc = cordRes.doc;

  doc = addPattern2DInternalLine(doc, {
    pieceId: frontLeft.id,
    kind: 'stitch',
    x1: 2,
    y1: 28,
    x2: 18,
    y2: 28,
    stitchStyle: 'feather',
    colorHex: '#EA7357'
  }).doc;

  const compiledClosed = compilePattern2DDocumentTo3DMesh(
    updatePattern2DGarmentFeature(doc, zipRes.featureId, { openRatio: 0 }),
    null,
    TEST_MEASUREMENTS,
    22,
    false
  );
  const compiledHalfOpen = compilePattern2DDocumentTo3DMesh(
    doc,
    null,
    TEST_MEASUREMENTS,
    22,
    false
  );

  // Verify per-piece materialKey emitted
  const customPanel = compiledHalfOpen.panels.find(p => p.pieceId === frontLeft.id);
  assert.ok(customPanel, 'Custom panel must exist');
  assert.equal(customPanel.materialKey, `piece:${frontLeft.id}`);

  // Verify zipper openRatio physically propagates onto linked sewing pairs for live unzipping
  if (seam) {
    const closedPairs = compiledClosed.sewingPairs.filter(p => p.sewingId === seam.id);
    const openPairs = compiledHalfOpen.sewingPairs.filter(p => p.sewingId === seam.id);
    assert.ok(openPairs.length > 0, 'Linked zipper seam must emit sewing pairs');
    assert.equal(closedPairs[0].zipperOpenRatio, 0);
    assert.equal(openPairs[0].zipperOpenRatio, 0.5);
  }

  // Verify 3D compiled anchors
  const anchors = compiledHalfOpen.featureAnchors;
  const zipAnchor = anchors.find(a => a.kind === 'zipper');
  assert.ok(zipAnchor && zipAnchor.subStyle === 'two-way' && zipAnchor.dualSliders === true);

  const btnAnchor = anchors.find(a => a.kind === 'button-row');
  assert.ok(
    btnAnchor &&
      btnAnchor.subStyle === 'crowfoot' &&
      btnAnchor.buttonHoles === 4 &&
      btnAnchor.shankMm === 2.5
  );

  const cordAnchor = anchors.find(a => a.kind === 'drawstring');
  assert.ok(cordAnchor && cordAnchor.subStyle === 'metallic-braid' && cordAnchor.cinchRatioPct === 82);

  const stitchAnchor = anchors.find(a => a.kind === 'stitch-line' && a.subStyle === 'feather');
  assert.ok(stitchAnchor && stitchAnchor.vertexIndices.length >= 2);

  const edgeFinishAnchor = anchors.find(
    a => a.kind === 'edge-finish-line' && a.subStyle === 'hong-kong-bound'
  );
  assert.ok(edgeFinishAnchor && edgeFinishAnchor.vertexIndices.length >= 2);
});

test('ClothSimKernel simulates multi-fabric patchwork garment with zipper, buttons, cordon & stitches stably without NaN', () => {
  let doc = buildTailored2DPatternDocument(
    'crew-tshirt',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const front = doc.pieces.find(p => p.arrangementZone === 'bodice-front') ?? doc.pieces[0];

  const split = splitPieceIntoPatchworkGrid(doc, front.id, 2, 2);
  assert.ok(split);
  doc = split.doc;
  doc = applyPattern2DEdgeFinishPreset(doc, split.createdPieceIds[0], 0, 'serged-folded-facing');
  doc = addPattern2DGarmentFeature(doc, {
    kind: 'button-row',
    label: 'Box-Stitch Buttons',
    pieceId: split.createdPieceIds[0],
    localX: 3,
    localY: 2,
    localX2: 3,
    localY2: 14,
    count: 4,
    buttonThreadStyle: 'square-box',
    shankMm: 2.0
  }).doc;
  doc = addPattern2DInternalLine(doc, {
    pieceId: split.createdPieceIds[1],
    kind: 'stitch',
    x1: 1,
    y1: 8,
    x2: 12,
    y2: 8,
    stitchStyle: 'cross-stitch',
    colorHex: '#B91C1C'
  }).doc;

  const garmentLayerPhysics = doc.pieces
    .filter(p => Boolean(p.fabricId))
    .map(p => ({
      instanceId: `piece:${p.id}`,
      layerIndex: 0,
      fabric: FABRIC_BY_ID.get(p.fabricId!) ?? EXTENDED_SIMULATION_FABRICS[0],
      frozen: false
    }));

  const kernel = new ClothSimKernel();
  const baseFabric = FABRIC_BY_ID.get('cotton-jersey') ?? EXTENDED_SIMULATION_FABRICS[0];
  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'crew-tshirt',
      poseId: 'TAILORED_STAND',
      fabric: baseFabric,
      garmentLayerPhysics,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      meshSource: 'baseline',
      measurements: TEST_MEASUREMENTS,
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: doc
    },
    []
  );
  assert.ok(initFrame.positions.length > 0);

  let lastFrame = initFrame;
  for (let i = 0; i < 30; i++) {
    const stepped = kernel.step(1, 1 / 60);
    assert.ok(stepped);
    lastFrame = stepped;
  }

  let nonFinite = 0;
  let maxCoord = 0;
  for (let i = 0; i < lastFrame.positions.length; i++) {
    if (!Number.isFinite(lastFrame.positions[i])) nonFinite++;
    const a = Math.abs(lastFrame.positions[i]);
    if (a > maxCoord) maxCoord = a;
  }
  assert.equal(nonFinite, 0, 'Multi-fabric patchwork cloth simulation must have zero NaN/Inf positions');
  assert.ok(maxCoord < 5.0, `Cloth positions must remain physically bounded (max=${maxCoord.toFixed(2)}m)`);
});
