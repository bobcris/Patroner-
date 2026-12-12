/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  type SimulationConfig
} from '../ports/simulation-ports';
import {
  addPattern2DSewingLine,
  buildTailored2DPatternDocument,
  computeEdgeArcLengthCm,
  createPattern2DPolygonPiece,
  createPattern2DRectanglePiece,
  deletePattern2DSewingLine,
  deleteVertexFromPattern2DPiece,
  duplicatePattern2DPiece,
  evaluateEdgePointBoard,
  findEdgeParameterForArcLengthCm,
  hitTestPattern2DEdge,
  hitTestPattern2DFace,
  hitTestPattern2DSewing,
  hitTestPattern2DVertex,
  insertVertexOnPattern2DEdge,
  movePattern2DEdge,
  movePattern2DPieceOnBoard,
  movePattern2DVertex,
  setPattern2DEdgeCurveControl,
  updatePattern2DSewingLine
} from '../runtime/pattern-2d-cad-engine';
import {
  compilePattern2DDocumentTo3DMesh,
  triangulatePolygonDelaunay2D
} from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';

const SAMPLE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  bust: 90,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  waistToHip: 21,
  skirtLength: 62
};

function makeBaseSimConfig(
  pattern2DDocument: ReturnType<typeof buildTailored2DPatternDocument>,
  arrangedExploded = false
): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'skirt',
    silhouette: 'A-Line Midi',
    measurements: SAMPLE_MEASUREMENTS,
    poseId: 'CANONICAL_A_POSE',
    fabric: ENHANCED_PRESET_FABRICS[0],
    pieces: [],
    gravityY: -9.81,
    substeps: 6,
    meshSource: 'baseline',
    particleDistanceMm: 20,
    physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE },
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' },
    arrangedExploded,
    pattern2DDocument
  };
}

test('Tailored 2D pattern library generates detailed multi-panel blocks & sewing lines across archetypes', () => {
  const skirt = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(skirt.pieces.length >= 4, 'Skirt should have front, back left, back right & waistband panels');
  assert.ok(skirt.sewingLines.length >= 4, 'Skirt should include side seams, center back & waistband sewing');
  assert.ok(
    skirt.pieces.some(p => Object.keys(p.edgeCurves).length > 0),
    'Tailored skirt should include smooth Bezier hip/waist curves'
  );

  const dress = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(dress.pieces.length >= 4);
  assert.ok(dress.sewingLines.length >= 5);

  const tshirt = buildTailored2DPatternDocument(
    'crew-tshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(tshirt.pieces.length >= 4, 'T-shirt should include front, back & left/right set-in sleeves');
  assert.ok(tshirt.sewingLines.length >= 6);

  const pants = buildTailored2DPatternDocument(
    'tailored-pants',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.equal(pants.pieces.length, 4, 'Tailored pants should have Front L/R & Back L/R panels');
  assert.ok(pants.sewingLines.length >= 6, 'Pants should include outseams, inseams, and front/back crotch seams');
});

test('2D CAD Face, Edge, Vertex selection, Bezier curvature, edge split & creation mutations', () => {
  let doc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const firstPiece = doc.pieces[0];
  const v0x = firstPiece.boardX + firstPiece.vertices[0].x;
  const v0y = firstPiece.boardY + firstPiece.vertices[0].y;

  // Vertex hit-test & move
  const vHit = hitTestPattern2DVertex(doc, v0x, v0y, 3.0);
  assert.ok(vHit);
  assert.equal(vHit.pieceId, firstPiece.id);
  assert.equal(vHit.vertexIndex, 0);

  doc = movePattern2DVertex(
    doc,
    firstPiece.id,
    0,
    firstPiece.vertices[0].x + 2.5,
    firstPiece.vertices[0].y - 1.5
  );
  assert.equal(doc.pieces[0].vertices[0].x, firstPiece.vertices[0].x + 2.5);

  // Edge hit-test, curve edit & edge split preserving sewing refs
  const edgeMid = evaluateEdgePointBoard(doc.pieces[0], 1, 0.5);
  const eHit = hitTestPattern2DEdge(doc, edgeMid.x, edgeMid.y, 3.0);
  assert.ok(eHit);
  assert.equal(eHit.pieceId, firstPiece.id);
  assert.equal(eHit.edgeIndex, 1);

  const origLen = computeEdgeArcLengthCm(doc.pieces[0], 1, 0, 1);
  doc = setPattern2DEdgeCurveControl(doc, firstPiece.id, 1, {
    cpX: doc.pieces[0].vertices[1].x + 8,
    cpY: (doc.pieces[0].vertices[1].y + doc.pieces[0].vertices[2].y) * 0.5
  });
  const curvedLen = computeEdgeArcLengthCm(doc.pieces[0], 1, 0, 1);
  assert.ok(curvedLen > origLen, 'Curving an edge outward should increase its arc length');

  const prevVertCount = doc.pieces[0].vertices.length;
  doc = insertVertexOnPattern2DEdge(doc, firstPiece.id, 1, 0.5);
  assert.equal(doc.pieces[0].vertices.length, prevVertCount + 1);

  // Delete vertex
  doc = deleteVertexFromPattern2DPiece(doc, firstPiece.id, 2);
  assert.equal(doc.pieces[0].vertices.length, prevVertCount);

  // Move edge & face
  doc = movePattern2DEdge(doc, firstPiece.id, 0, 0, 2);
  doc = movePattern2DPieceOnBoard(doc, firstPiece.id, 5, 3);
  const faceCenterX = doc.pieces[0].boardX + 18;
  const faceCenterY = doc.pieces[0].boardY + 25;
  const centerHit = hitTestPattern2DFace(doc, faceCenterX, faceCenterY);
  assert.ok(centerHit);
  assert.equal(centerHit.id, firstPiece.id);

  // Create Rectangle, Polygon, and Mirrored Duplicate
  const rectRes = createPattern2DRectanglePiece(doc, 130, 10, 24, 32, 'custom-front');
  assert.equal(rectRes.doc.pieces.length, doc.pieces.length + 1);
  doc = rectRes.doc;

  const polyRes = createPattern2DPolygonPiece(
    doc,
    [
      { x: 170, y: 10 },
      { x: 195, y: 12 },
      { x: 192, y: 40 },
      { x: 168, y: 38 }
    ],
    'custom-back'
  );
  assert.ok(polyRes);
  assert.equal(polyRes.doc.pieces.length, doc.pieces.length + 1);
  doc = polyRes.doc;

  const dupRes = duplicatePattern2DPiece(doc, rectRes.pieceId, true);
  assert.ok(dupRes);
  assert.equal(dupRes.doc.pieces.length, doc.pieces.length + 1);
});

test('Segment Sewing, Free Sewing partial range, auto-match length solver, Flip & Delete', () => {
  let doc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const rectA = createPattern2DRectanglePiece(doc, 130, 10, 20, 40, 'custom-front');
  const rectB = createPattern2DRectanglePiece(rectA.doc, 160, 10, 20, 40, 'custom-back');
  doc = rectB.doc;

  const pA = doc.pieces.find(p => p.id === rectA.pieceId)!;
  const pB = doc.pieces.find(p => p.id === rectB.pieceId)!;

  // Test CLO3D Free Sewing exact match-length parameter solver
  const targetLenCm = 16.0;
  const tMatch = findEdgeParameterForArcLengthCm(pB, 3, 0.1, targetLenCm, 1);
  const actualLen = computeEdgeArcLengthCm(pB, 3, 0.1, tMatch);
  assert.ok(Math.abs(actualLen - targetLenCm) < 0.25, `Expected ~16cm match, got ${actualLen}`);

  // Add Free Sewing partial seam [0.1..0.5] -> [0.1..tMatch]
  const freeRes = addPattern2DSewingLine(doc, {
    kind: 'free',
    a: { pieceId: pA.id, edgeIndex: 1, tStart: 0.1, tEnd: 0.5 },
    b: { pieceId: pB.id, edgeIndex: 3, tStart: 0.1, tEnd: tMatch }
  });
  doc = freeRes.doc;
  const addedSeam = doc.sewingLines.find(s => s.id === freeRes.sewingId)!;
  assert.equal(addedSeam.kind, 'free');

  // Hit-test sewing line
  const midSeamA = evaluateEdgePointBoard(pA, 1, 0.3);
  const sewHit = hitTestPattern2DSewing(doc, midSeamA.x, midSeamA.y, 3.0);
  assert.ok(sewHit);
  assert.equal(sewHit.id, freeRes.sewingId);

  // Flip direction & update seam type
  const origReversed = addedSeam.reversed;
  doc = updatePattern2DSewingLine(doc, freeRes.sewingId, {
    reversed: !origReversed,
    seamType: 'elastic-gather'
  });
  const updated = doc.sewingLines.find(s => s.id === freeRes.sewingId)!;
  assert.equal(updated.reversed, !origReversed);
  assert.equal(updated.seamType, 'elastic-gather');

  // Delete seam
  const countBefore = doc.sewingLines.length;
  doc = deletePattern2DSewingLine(doc, freeRes.sewingId);
  assert.equal(doc.sewingLines.length, countBefore - 1);
});

test('Bowyer-Watson 2D Delaunay triangulator & 2D-to-3D Mesh Compiler produce clean watertight panels & sewing pairs', () => {
  // Verify concave polygon triangulation does not bridge outside the concave notch
  const concavePoly = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 6, y: 10 },
    { x: 5, y: 4 },
    { x: 4, y: 10 },
    { x: 0, y: 10 }
  ];
  const triFlat = triangulatePolygonDelaunay2D(concavePoly, concavePoly);
  assert.ok(triFlat.length >= 15 && triFlat.length % 3 === 0, 'Concave polygon should produce interior triangles');
  for (let i = 0; i < triFlat.length; i += 3) {
    const a = triFlat[i];
    const b = triFlat[i + 1];
    const c = triFlat[i + 2];
    const cx = (concavePoly[a].x + concavePoly[b].x + concavePoly[c].x) / 3;
    const cy = (concavePoly[a].y + concavePoly[b].y + concavePoly[c].y) / 3;
    assert.ok(!(cx > 4.2 && cx < 5.8 && cy > 7.5), 'No triangle should bridge across the concave cutout');
  }

  const doc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const compiled = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, false);

  assert.ok(compiled.vertexCount > 150, 'Multi-panel skirt should have rich interior & boundary vertices');
  assert.ok(compiled.indices.length >= 300 && compiled.indices.length % 3 === 0);
  assert.equal(compiled.panels.length, doc.pieces.length);
  assert.ok(compiled.springs.length > compiled.vertexCount, 'Mesh should generate structural springs');
  assert.ok(compiled.dihedrals.length > 50, 'Mesh should generate shared-edge dihedral bending constraints');
  assert.ok(compiled.sewingPairs.length >= 20, 'Compiled skirt should map boundary vertices into 3D sewing pairs');

  for (let i = 0; i < compiled.positions.length; i++) {
    assert.ok(Number.isFinite(compiled.positions[i]), `Position[${i}] must be finite`);
    assert.ok(Number.isFinite(compiled.planarRestPositions[i]), `PlanarRest[${i}] must be finite`);
  }

  // Exploded 3D Arrangement should have larger initial sewing gaps and visible thread bridges
  const exploded = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, true);
  assert.ok(exploded.sewingThreadEdges.length > 0, 'Exploded view should emit visible 3D sewing thread edges');
  const avgGapNormal =
    compiled.sewingPairs.reduce((acc, p) => acc + p.initialGap, 0) / compiled.sewingPairs.length;
  const avgGapExploded =
    exploded.sewingPairs.reduce((acc, p) => acc + p.initialGap, 0) / exploded.sewingPairs.length;
  assert.ok(avgGapExploded > avgGapNormal, 'Exploded arrangement must separate panels radially');
});

test('ClothSimKernel simulates 2D-compiled multi-panel skirt cleanly and zips exploded panels via live sewing', () => {
  const doc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const kernel = new ClothSimKernel();

  // 1. Standard sewn multi-panel drape with NeDO FEM + DAT
  const initFrame = kernel.initialize(makeBaseSimConfig(doc, false), []);
  assert.ok(initFrame.metrics.vertexCount > 150);
  assert.equal(initFrame.panels?.length, doc.pieces.length);

  let lastFrame = initFrame;
  for (let i = 0; i < 20; i++) {
    const stepped = kernel.step(1, 1 / 60);
    assert.ok(stepped);
    lastFrame = stepped;
  }
  for (let i = 0; i < lastFrame.positions.length; i++) {
    assert.ok(Number.isFinite(lastFrame.positions[i]), 'Simulated 2D->3D cloth coordinates must remain finite');
  }

  // 2. Exploded 2D-to-3D Arrangement -> Live Sew & Drape
  const arranged = kernel.setPattern2DDocument(doc, true);
  assert.ok(arranged);
  assert.equal(arranged.metrics.sewingClosurePct, 0);
  assert.ok((arranged.sewingThreadEdges?.length ?? 0) > 0);

  kernel.triggerLiveSew();
  let sewnFrame = arranged;
  for (let i = 0; i < 45; i++) {
    const stepped = kernel.step(1, 1 / 60);
    assert.ok(stepped);
    sewnFrame = stepped;
  }
  assert.ok(
    sewnFrame.metrics.sewingClosurePct > 50,
    `Expected live sewing to close panels (>50%), got ${sewnFrame.metrics.sewingClosurePct}%`
  );
  for (let i = 0; i < sewnFrame.positions.length; i++) {
    assert.ok(Number.isFinite(sewnFrame.positions[i]), 'Live-sewn 2D->3D cloth coordinates must remain finite');
  }
});
