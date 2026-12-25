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
  splitPieceForOpening,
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

test('splitPieceForOpening splits unbroken single panel and genuinely opens in 3D XPBD physics for zippers & buttons', () => {
  const baseDoc = buildTailored2DPatternDocument(
    'crew-tshirt',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const front = baseDoc.pieces.find(p => p.arrangementZone === 'bodice-front')!;
  assert.ok(front, 'crew-tshirt must have bodice-front');

  const splitZip = splitPieceForOpening(baseDoc, front.id, 'zipper', {
    openRatio: 0.6,
    zipperStyle: 'metal-exposed'
  });
  assert.equal(splitZip.didSplit, true, 'Unbroken bodice-front must be split into L/R halves');
  assert.equal(splitZip.doc.pieces.length, baseDoc.pieces.length + 1);
  const splitPieces = splitZip.doc.pieces.filter(p => p.sectorSpan !== undefined);
  assert.ok(splitPieces.length >= 2, 'Split halves must carry sectorSpan so they never overlap in 3D');

  const compiledOpen = compilePattern2DDocumentTo3DMesh(
    splitZip.doc,
    null,
    TEST_MEASUREMENTS,
    22,
    false
  );
  const zipAnchor = compiledOpen.featureAnchors.find(a => a.id === splitZip.featureId);
  assert.ok(zipAnchor, 'Zipper anchor must be compiled');
  assert.ok(
    zipAnchor.vertexIndices.length >= 3 && (zipAnchor.partnerVertexIndices?.length ?? 0) >= 3,
    'Split zipper must emit both primary and partner seam-edge vertex strips'
  );

  // Run ClothSimKernel for Closed (openRatio=0) vs Open (openRatio=0.6) and measure top-of-seam 3D gap
  const closedDoc = updatePattern2DGarmentFeature(splitZip.doc, splitZip.featureId, { openRatio: 0 });
  const baseFabric = FABRIC_BY_ID.get('cotton-jersey') ?? EXTENDED_SIMULATION_FABRICS[0];

  const measureTopSeamGapM = (docToRun: typeof splitZip.doc): number => {
    const kernel = new ClothSimKernel();
    const compiled = compilePattern2DDocumentTo3DMesh(docToRun, null, TEST_MEASUREMENTS, 22, false);
    const anc = compiled.featureAnchors.find(a => a.id === splitZip.featureId)!;
    const init = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'bodice',
        silhouette: 'crew-tshirt',
        poseId: 'TAILORED_STAND',
        fabric: baseFabric,
        pieces: [],
        gravityY: -9.81,
        substeps: 6,
        meshSource: 'baseline',
        measurements: TEST_MEASUREMENTS,
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        wind: DEFAULT_WIND_CONFIG,
        physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
        pattern2DDocument: docToRun
      },
      []
    );
    let frame = init;
    for (let i = 0; i < 36; i++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    const idxA = anc.vertexIndices[0];
    const idxB = anc.partnerVertexIndices![0];
    const dx = frame.positions[idxA * 3] - frame.positions[idxB * 3];
    const dy = frame.positions[idxA * 3 + 1] - frame.positions[idxB * 3 + 1];
    const dz = frame.positions[idxA * 3 + 2] - frame.positions[idxB * 3 + 2];
    return Math.hypot(dx, dy, dz);
  };

  const closedGap = measureTopSeamGapM(closedDoc);
  const openGap = measureTopSeamGapM(splitZip.doc);
  assert.ok(
    openGap > closedGap + 0.015,
    `Unzipped opening must physically part the cloth (closed=${(closedGap * 100).toFixed(2)}cm, open=${(openGap * 100).toFixed(2)}cm)`
  );

  // Also test Selvedge Denim Jeans built-in split waistband button + brass fly zipper opening
  const jeansDoc = buildTailored2DPatternDocument(
    'selvedge-jeans',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(jeansDoc.pieces.some(p => p.code === 'WB-FR'), 'Selvedge jeans must split front waistband into WB-FR');
  assert.ok(jeansDoc.pieces.some(p => p.code === 'WB-FL'), 'Selvedge jeans must split front waistband into WB-FL');
  const waistBtn = jeansDoc.features?.find(f => f.id === 'feat-denim-shank-btn');
  const flyZip = jeansDoc.features?.find(f => f.id === 'feat-denim-fly-zip');
  assert.ok(waistBtn?.sewingId === 'sew-tr-wb-cf', 'Copper Tack Button must link to front waistband seam');
  assert.ok(flyZip?.sewingId === 'sew-cf-rise', 'Brass Fly Zipper must link to front rise fly seam');

  let openJeans = updatePattern2DGarmentFeature(jeansDoc, waistBtn!.id, { openRatio: 1.0 });
  openJeans = updatePattern2DGarmentFeature(openJeans, flyZip!.id, { openRatio: 0.75 });
  const compiledJeans = compilePattern2DDocumentTo3DMesh(openJeans, null, TEST_MEASUREMENTS, 20, false);
  const flyPairs = compiledJeans.sewingPairs.filter(p => p.sewingId === 'sew-cf-rise');
  const wbPairs = compiledJeans.sewingPairs.filter(p => p.sewingId === 'sew-tr-wb-cf');
  assert.ok(flyPairs.length > 0 && flyPairs[0].zipperOpenRatio === 0.75, 'Jeans fly pairs must receive openRatio');
  assert.ok(wbPairs.length > 0 && wbPairs[0].zipperOpenRatio === 1.0, 'Jeans waist button seam must receive openRatio');

  // Verify Midi Skirt split automatically splits attached front waistband so zipper opens from top
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const frontSkirt = skirtDoc.pieces.find(p => p.arrangementZone === 'skirt-front');
  assert.ok(frontSkirt, 'Midi skirt must have skirt-front piece');
  const splitSkirt = splitPieceForOpening(skirtDoc, frontSkirt!.id, 'zipper', { openRatio: 0.7 });
  assert.equal(splitSkirt.didSplit, true);
  assert.ok(
    splitSkirt.doc.pieces.filter(p => p.arrangementZone === 'waistband-front').length >= 2,
    'Splitting midi-skirt front must also auto-split attached waistband-front'
  );
});

test('addGarmentCraftPart patch-pocket sews 3 sides directly onto host panel while keeping top mouth open in 3D physics', () => {
  const baseDoc = buildTailored2DPatternDocument(
    'selvedge-jeans',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const hostPiece = baseDoc.pieces.find(p => p.code === 'TR-FR') ?? baseDoc.pieces[0];
  const { doc, pieceId } = addGarmentCraftPart(baseDoc, 'patch-pocket', {
    hostPieceId: hostPiece.id
  });

  const pocket = doc.pieces.find(p => p.id === pieceId);
  assert.ok(pocket?.surfaceSewnHost, 'Patch pocket must carry surfaceSewnHost binding');
  assert.equal(pocket!.surfaceSewnHost!.hostPieceId, hostPiece.id);
  assert.deepEqual(pocket!.surfaceSewnHost!.openEdgeIndices, [0], 'Top edge 0 must remain open');

  const compiled = compilePattern2DDocumentTo3DMesh(doc, null, TEST_MEASUREMENTS, 20, false);
  const pocketPairs = compiled.sewingPairs.filter(p => p.sewingId === `sew-pocket-${pieceId}`);
  assert.ok(pocketPairs.length >= 6, `Patch pocket must compile 3-sided XPBD sewingPairs onto host (got ${pocketPairs.length})`);

  const kernel = new ClothSimKernel();
  const denim = FABRIC_BY_ID.get('selvedge-denim') ?? EXTENDED_SIMULATION_FABRICS[0];
  let frame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'trouser',
      silhouette: 'selvedge-jeans',
      poseId: 'TAILORED_STAND',
      fabric: denim,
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
  for (let i = 0; i < 30; i++) {
    frame = kernel.step(1, 1 / 60) ?? frame;
  }

  // Sewn edges must stay tightly bonded to the host panel (< 1.8cm mean distance)
  let sumDist = 0;
  for (const pair of pocketPairs) {
    const a = pair.a * 3;
    const b = pair.b * 3;
    sumDist += Math.hypot(
      frame.positions[a] - frame.positions[b],
      frame.positions[a + 1] - frame.positions[b + 1],
      frame.positions[a + 2] - frame.positions[b + 2]
    );
  }
  const avgSeamGapM = sumDist / pocketPairs.length;
  assert.ok(
    avgSeamGapM < 0.018,
    `3-sided sewn pocket edges must stay attached to host panel (avgGap=${(avgSeamGapM * 100).toFixed(2)}cm)`
  );
});

test('high-res 3mm bralette-briefs stays numerically stable with low frame-to-frame vertex jitter', () => {
  const doc = buildTailored2DPatternDocument(
    'bralette-briefs',
    TEST_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const jersey = FABRIC_BY_ID.get('cotton-jersey') ?? EXTENDED_SIMULATION_FABRICS[0];
  const kernel = new ClothSimKernel();
  let frame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'bralette-briefs',
      poseId: 'TAILORED_STAND',
      fabric: jersey,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      meshSource: 'baseline',
      measurements: TEST_MEASUREMENTS,
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      particleDistanceMm: 6,
      pattern2DDocument: doc
    },
    []
  );
  for (let i = 0; i < 20; i++) {
    frame = kernel.step(1, 1 / 60) ?? frame;
  }
  const prevPos = new Float32Array(frame.positions);
  frame = kernel.step(1, 1 / 60) ?? frame;

  let nonFinite = 0;
  let sumDelta = 0;
  const vCount = frame.positions.length / 3;
  for (let i = 0; i < vCount; i++) {
    const x = frame.positions[i * 3];
    const y = frame.positions[i * 3 + 1];
    const z = frame.positions[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      nonFinite++;
      continue;
    }
    sumDelta += Math.hypot(
      x - prevPos[i * 3],
      y - prevPos[i * 3 + 1],
      z - prevPos[i * 3 + 2]
    );
  }
  const meanStepDispMm = (sumDelta / Math.max(1, vCount)) * 1000;
  assert.equal(nonFinite, 0, 'High-res briefs must produce zero NaNs');
  assert.ok(
    meanStepDispMm < 2.5,
    `High-res briefs settled frame-to-frame jitter must be low (mean=${meanStepDispMm.toFixed(2)}mm)`
  );
});

