/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { validateFabricProperties } from '../../../engine/fabric/fabric-validator';
import {
  EXTENDED_SIMULATION_FABRICS,
  FABRIC_LIBRARY_CATEGORIES,
  getSimulationFabricById
} from '../../../engine/fabric/simulation-fabric-library';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  type SimulationConfig
} from '../ports/simulation-ports';
import {
  ANATOMICAL_BAND_SPECS,
  EDGE_FINISH_PRESETS,
  GARMENT_FEATURE_SPECS,
  SEAM_TYPE_SPECS,
  addPattern2DGarmentFeature,
  addPattern2DSewingLine,
  applyFabricSeamProfile,
  applyPattern2DEdgeFinishPreset,
  autoApplyContactEdgeFinishes,
  autoApplyStayTapeToStructuralSeams,
  buildSimpleClothPatternDocument,
  buildTailored2DPatternDocument,
  clearAllPattern2DSewingLines,
  computeEdgeArcLengthCm,
  createPattern2DPolygonPiece,
  createPattern2DRectanglePiece,
  deletePattern2DGarmentFeature,
  deletePattern2DSewingLine,
  deleteVertexFromPattern2DPiece,
  duplicatePattern2DPiece,
  ensurePhysicalBandPieces,
  evaluateEdgePointBoard,
  findEdgeParameterForArcLengthCm,
  flipAllPattern2DNormals,
  flipPattern2DPieceNormal,
  hitTestPattern2DEdge,
  hitTestPattern2DFace,
  hitTestPattern2DSewing,
  hitTestPattern2DVertex,
  insertVertexOnPattern2DEdge,
  inspectAnatomicalContactBands,
  movePattern2DEdge,
  movePattern2DPieceOnBoard,
  movePattern2DVertex,
  resolveFabricSeamRecommendation,
  setPattern2DEdgeCurveControl,
  toggleGarmentMultiLayer,
  updateAllPattern2DSewingStrength,
  updateAnatomicalContactBand,
  updatePattern2DGarmentFeature,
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
  assert.equal(pants.pieces.length, 6, 'Tailored pants should have Front L/R, Back L/R & Front/Back Waistband panels');
  assert.ok(pants.sewingLines.length >= 10, 'Pants should include outseams, inseams, crotch seams & waistband seams');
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
    cpX: Math.max(doc.pieces[0].vertices[1].x, doc.pieces[0].vertices[2].x) + 12,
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

test('Zero hidden anchors/tethers: removing sewing lines causes cloth to genuinely drop under gravity', () => {
  const dressSewn = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const compiledSewn = compilePattern2DDocumentTo3DMesh(dressSewn, null, SAMPLE_MEASUREMENTS, 20, false);

  // Verify ZERO hardcoded baseInvMass = 0 anchors and ZERO invisible tetherTopVertex harnesses!
  for (let i = 0; i < compiledSewn.vertexCount; i++) {
    assert.ok(compiledSewn.baseInvMass[i] > 0, `Vertex ${i} must not be artificially pinned (invMass = 0)`);
    assert.equal(compiledSewn.tetherTopVertex[i], -1, `Vertex ${i} must not have an invisible tether harness`);
  }

  const meanY = (positions: Float32Array): number => {
    let sum = 0;
    const count = positions.length / 3;
    for (let i = 0; i < count; i++) sum += positions[i * 3 + 1];
    return sum / Math.max(1, count);
  };

  // Run unsewn dress (all sewing lines deleted) for 70 frames -> panels must fall dramatically under gravity!
  const dressUnsewn = clearAllPattern2DSewingLines(dressSewn);
  assert.equal(dressUnsewn.sewingLines.length, 0);

  const kernelUnsewn = new ClothSimKernel();
  const unsewnInit = kernelUnsewn.initialize(makeBaseSimConfig(dressUnsewn, false), []);
  const startMeanY = meanY(unsewnInit.positions);
  let unsewnEnd = unsewnInit;
  for (let f = 0; f < 70; f++) {
    unsewnEnd = kernelUnsewn.step(1, 1 / 60) ?? unsewnEnd;
  }
  const unsewnDrop = startMeanY - meanY(unsewnEnd.positions);
  assert.ok(
    unsewnDrop > 0.30,
    `Expected unsewn dress panels to fall freely (>0.30m drop), but only dropped ${unsewnDrop.toFixed(3)}m`
  );

  // Run sewn dress for 70 frames -> shoulder & waist seams keep it hanging naturally on the avatar!
  const kernelSewn = new ClothSimKernel();
  const sewnInit = kernelSewn.initialize(makeBaseSimConfig(dressSewn, false), []);
  const sewnStartY = meanY(sewnInit.positions);
  let sewnEnd = sewnInit;
  for (let f = 0; f < 70; f++) {
    sewnEnd = kernelSewn.step(1, 1 / 60) ?? sewnEnd;
  }
  const sewnDrop = sewnStartY - meanY(sewnEnd.positions);
  assert.ok(
    sewnDrop < unsewnDrop * 0.45 && meanY(sewnEnd.positions) > 0.72,
    `Expected sewn dress to stay supported on shoulders (meanY=${meanY(sewnEnd.positions).toFixed(3)}m, drop=${sewnDrop.toFixed(3)}m vs unsewn drop=${unsewnDrop.toFixed(3)}m)`
  );
});

test('3D sewing topology has zero crossed/mirrored back, shoulder, armhole, or trouser seams', () => {
  // 1. Atelier Dress: Front & Back shoulders, side seams, and waist seams must align flush with zero mirroring!
  const dressDoc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const dressMesh = compilePattern2DDocumentTo3DMesh(dressDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const avgDressGap =
    dressMesh.sewingPairs.reduce((s, p) => s + p.initialGap, 0) / Math.max(1, dressMesh.sewingPairs.length);
  assert.ok(
    avgDressGap < 0.085,
    `Dress seams must align cleanly without mirrored back twist (avgGap=${avgDressGap.toFixed(4)}m)`
  );
  for (const pair of dressMesh.sewingPairs) {
    const ax = dressMesh.positions[pair.a * 3];
    const bx = dressMesh.positions[pair.b * 3];
    if (pair.sewingId === 'sew-bd-sh-l' || pair.sewingId === 'sew-bd-side-l') {
      assert.ok(ax > 0.02 && bx > 0.02, `Left seam ${pair.sewingId} must lie on +X side (ax=${ax.toFixed(3)}, bx=${bx.toFixed(3)})`);
    }
    if (pair.sewingId === 'sew-bd-sh-r' || pair.sewingId === 'sew-bd-side-r') {
      assert.ok(ax < -0.02 && bx < -0.02, `Right seam ${pair.sewingId} must lie on -X side (ax=${ax.toFixed(3)}, bx=${bx.toFixed(3)})`);
    }
    if (pair.sewingId === 'sew-waist-b' || pair.sewingId === 'sew-waist-f') {
      assert.ok(
        Math.abs(ax - bx) < 0.06,
        `Waist seam ${pair.sewingId} must not X-twist (|ax - bx|=${Math.abs(ax - bx).toFixed(3)}m)`
      );
    }
  }

  // 2. Crew T-Shirt: Shoulders & left/right set-in sleeves must align on matching anatomical sides!
  const teeDoc = buildTailored2DPatternDocument(
    'crew-tshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const teeMesh = compilePattern2DDocumentTo3DMesh(teeDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  for (const pair of teeMesh.sewingPairs) {
    const ax = teeMesh.positions[pair.a * 3];
    const bx = teeMesh.positions[pair.b * 3];
    if (pair.sewingId === 'sew-arm-l-f' || pair.sewingId === 'sew-arm-l-b' || pair.sewingId === 'sew-sh-l') {
      assert.ok(ax > 0.02 && bx > 0.02, `T-shirt left seam ${pair.sewingId} must stay on +X (ax=${ax.toFixed(3)}, bx=${bx.toFixed(3)})`);
    }
    if (pair.sewingId === 'sew-arm-r-f' || pair.sewingId === 'sew-arm-r-b' || pair.sewingId === 'sew-sh-r') {
      assert.ok(ax < -0.02 && bx < -0.02, `T-shirt right seam ${pair.sewingId} must stay on -X (ax=${ax.toFixed(3)}, bx=${bx.toFixed(3)})`);
    }
  }

  // 3. Tailored Pants: Outseams, inseams, CF fly, and CB seat must stay uncrossed!
  const pantsDoc = buildTailored2DPatternDocument(
    'tailored-pants',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const pantsMesh = compilePattern2DDocumentTo3DMesh(pantsDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const avgPantsGap =
    pantsMesh.sewingPairs.reduce((s, p) => s + p.initialGap, 0) / Math.max(1, pantsMesh.sewingPairs.length);
  assert.ok(
    avgPantsGap < 0.095,
    `Tailored pants seams must align cleanly without leg/crotch crossing (avgGap=${avgPantsGap.toFixed(4)}m)`
  );
});

test('Auto-outward triangle winding and Flip Normal / Flip All Normals invert 3D face orientation', () => {
  const doc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const computePanelOutwardScore = (
    mesh: ReturnType<typeof compilePattern2DDocumentTo3DMesh>,
    panelIndex: number
  ): number => {
    const panel = mesh.panels[panelIndex];
    let score = 0;
    const triStart = panel.triangleStart * 3;
    const triEnd = triStart + panel.triangleCount * 3;
    for (let t = triStart; t < triEnd; t += 3) {
      const a = mesh.indices[t] * 3;
      const b = mesh.indices[t + 1] * 3;
      const c = mesh.indices[t + 2] * 3;
      const abx = mesh.positions[b] - mesh.positions[a];
      const aby = mesh.positions[b + 1] - mesh.positions[a + 1];
      const abz = mesh.positions[b + 2] - mesh.positions[a + 2];
      const acx = mesh.positions[c] - mesh.positions[a];
      const acy = mesh.positions[c + 1] - mesh.positions[a + 1];
      const acz = mesh.positions[c + 2] - mesh.positions[a + 2];
      const nx = aby * acz - abz * acy;
      const nz = abx * acy - aby * acx;
      const cx = (mesh.positions[a] + mesh.positions[b] + mesh.positions[c]) / 3;
      const cz = (mesh.positions[a + 2] + mesh.positions[b + 2] + mesh.positions[c + 2]) / 3;
      score += nx * cx + nz * cz;
    }
    return score;
  };

  // Default: EVERY piece must have outward-facing normals (score > 0)
  const baseMesh = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, false);
  for (let p = 0; p < baseMesh.panels.length; p++) {
    const sc = computePanelOutwardScore(baseMesh, p);
    assert.ok(sc > 0, `Default panel ${baseMesh.panels[p].pieceCode} must face outward (score=${sc.toFixed(5)})`);
  }

  // Flip single piece (`pat-bodice-f`) -> only panel 0 inverts (< 0), all others stay outward (> 0)
  const flippedFrontDoc = flipPattern2DPieceNormal(doc, doc.pieces[0].id);
  const flippedFrontMesh = compilePattern2DDocumentTo3DMesh(
    flippedFrontDoc,
    null,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );
  assert.ok(computePanelOutwardScore(flippedFrontMesh, 0) < 0, 'Flipped BD-F must face inward');
  for (let p = 1; p < flippedFrontMesh.panels.length; p++) {
    assert.ok(computePanelOutwardScore(flippedFrontMesh, p) > 0, `Unflipped panel ${p} must remain outward`);
  }

  // Flip all -> every piece reverses relative to base
  const flippedAllDoc = flipAllPattern2DNormals(doc);
  const flippedAllMesh = compilePattern2DDocumentTo3DMesh(
    flippedAllDoc,
    null,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );
  for (let p = 0; p < flippedAllMesh.panels.length; p++) {
    assert.ok(
      computePanelOutwardScore(flippedAllMesh, p) < 0,
      `All-flipped panel ${flippedAllMesh.panels[p].pieceCode} must face inward`
    );
  }
});

test('AvatarSurfaceBVH exposes live collisionGeometry and inscribes torso capsules inside elliptical skin (no front/back bulge)', async () => {
  const THREE = await import('three');
  const { AvatarSurfaceBVH } = await import('../runtime/AvatarSurfaceBVH');

  // Build an elliptical torso cylinder: wide side-to-side (rx = 0.14m), slim front-to-back (rz = 0.085m)
  const geo = new THREE.CylinderGeometry(1, 1, 0.50, 32, 8, false);
  geo.scale(0.14, 1.0, 0.085);
  geo.translate(0, 1.12, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.name = 'AvatarBody';
  const root = new THREE.Group();
  root.add(mesh);

  const bHips = new THREE.Bone();
  bHips.position.set(0, 0.96, 0);
  const bSpine1 = new THREE.Bone();
  bSpine1.position.set(0, 1.12, 0);
  const bSpine2 = new THREE.Bone();
  bSpine2.position.set(0, 1.28, 0);
  root.add(bHips, bSpine1, bSpine2);
  root.updateMatrixWorld(true);

  const bvh = new AvatarSurfaceBVH(root);
  const colGeo = bvh.getCollisionGeometry();
  assert.ok(colGeo && colGeo.attributes.position.count > 0, 'Must expose live BVH collision BufferGeometry');

  const boneMap = new Map<string, InstanceType<typeof THREE.Bone>>([
    ['Hips', bHips],
    ['Spine1', bSpine1],
    ['Spine2', bSpine2]
  ]);
  const caps = bvh.calibrateAnatomicalCapsules(boneMap);
  assert.ok(caps.length >= 2, 'Should calibrate spine capsules');

  // CRITICAL: Every torso capsule radius MUST be strictly <= the slim front-to-back skin depth (0.085m),
  // NEVER bulging out to the wide lateral radius (0.14m)!
  for (const cap of caps) {
    assert.ok(
      cap.radiusA < 0.085 && cap.radiusB < 0.085,
      `Inscribed capsule ${cap.boneA}->${cap.boneB} (${cap.radiusA.toFixed(3)}m, ${cap.radiusB.toFixed(3)}m) must stay strictly inside 0.085m front-to-back skin depth!`
    );
  }
  bvh.dispose();
});

test('28-fabric simulation library passes validation, preserves 6 canonical presets, and yields distinct physics in ClothSimKernel', () => {
  assert.equal(ENHANCED_PRESET_FABRICS.length, 6, 'Canonical 6-fabric baseline must remain intact');
  assert.equal(EXTENDED_SIMULATION_FABRICS.length, 28, 'Extended library must ship 28 categorized textiles');

  const ids = new Set<string>();
  const usedCats = new Set<string>();
  for (const fab of EXTENDED_SIMULATION_FABRICS) {
    assert.ok(!ids.has(fab.id), `Duplicate fabric id ${fab.id}`);
    ids.add(fab.id);
    usedCats.add(fab.category);

    const validation = validateFabricProperties(fab);
    assert.equal(
      validation.isValid,
      true,
      `Fabric ${fab.id} failed validation: ${validation.errors.join('; ')}`
    );
    assert.ok(fab.cloPhysics.stretchWarp > 0 && fab.cloPhysics.stretchWeft > 0);
    assert.ok(fab.cloPhysics.elasticRecovery >= 0.35 && fab.cloPhysics.elasticRecovery <= 1.0);
    assert.ok(getSimulationFabricById(fab.id)?.id === fab.id);
  }
  assert.equal(
    usedCats.size,
    FABRIC_LIBRARY_CATEGORIES.length,
    'Every fabric category should contain at least one textile'
  );

  // Run Silk Chiffon vs Lambskin Leather vs Power Lycra on the same skirt mesh and verify distinct physics
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const runFabric = (fabricId: string) => {
    const fab = getSimulationFabricById(fabricId)!;
    const kernel = new ClothSimKernel();
    const cfg = {
      ...makeBaseSimConfig(skirtDoc, false),
      fabric: fab,
      physicsOverride: {
        ...DEFAULT_FABRIC_PHYSICS_OVERRIDE,
        thicknessMm: fab.thicknessMm,
        bucklingRatio: fab.cloPhysics.bucklingRatio,
        bucklingStiffness: fab.cloPhysics.bucklingStiffness,
        friction: fab.cloPhysics.skinFriction,
        damping: fab.cloPhysics.internalDamping
      }
    };
    let frame = kernel.initialize(cfg, []);
    for (let i = 0; i < 30; i++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    return frame;
  };

  const chiffon = runFabric('silk-chiffon');
  const leather = runFabric('lambskin-leather');
  const lycra = runFabric('power-lycra');
  assert.ok(Number.isFinite(chiffon.metrics.maxStrainPct));
  assert.ok(Number.isFinite(leather.metrics.maxStrainPct));
  assert.ok(Number.isFinite(lycra.metrics.maxStrainPct));

  // Position divergence between ultra-light fluid Silk Chiffon and stiff heavy Lambskin Leather must be measurable
  let maxDiff = 0;
  for (let i = 0; i < chiffon.positions.length; i++) {
    const d = Math.abs(chiffon.positions[i] - leather.positions[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(
    maxDiff > 0.005,
    `Expected Silk Chiffon and Lambskin Leather to drape distinctly (maxDiff=${maxDiff.toFixed(4)}m)`
  );
});

test('Dress shoulder seams close cleanly over clavicle and sewing types + strength measurably alter seam behavior', () => {
  const dressDoc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  // 1. Default high-strength shoulder seams (98%) must close flush with zero ~3cm clavicle gap
  const strongMesh = compilePattern2DDocumentTo3DMesh(dressDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const shoulderPairs = strongMesh.sewingPairs.filter(
    p => p.sewingId === 'sew-bd-sh-l' || p.sewingId === 'sew-bd-sh-r'
  );
  assert.ok(shoulderPairs.length >= 4, 'Dress must compile left & right shoulder sewing pairs');

  const strongKernel = new ClothSimKernel();
  let strongFrame = strongKernel.initialize(makeBaseSimConfig(dressDoc, false), []);
  for (let i = 0; i < 40; i++) {
    strongFrame = strongKernel.step(1, 1 / 60) ?? strongFrame;
  }
  let maxStrongShoulderGap = 0;
  for (const p of shoulderPairs) {
    const ax = strongFrame.positions[p.a * 3];
    const ay = strongFrame.positions[p.a * 3 + 1];
    const az = strongFrame.positions[p.a * 3 + 2];
    const bx = strongFrame.positions[p.b * 3];
    const by = strongFrame.positions[p.b * 3 + 1];
    const bz = strongFrame.positions[p.b * 3 + 2];
    const gap = Math.hypot(ax - bx, ay - by, az - bz);
    if (gap > maxStrongShoulderGap) maxStrongShoulderGap = gap;
  }
  assert.ok(
    maxStrongShoulderGap < 0.014,
    `Expected reinforced dress shoulder seams to close tightly (<1.4cm), got ${(maxStrongShoulderGap * 100).toFixed(2)}cm`
  );

  // 2. Weak seams (strength = 10% + low globalSeamStrength) must leave a visibly larger gap than 100% strength
  const weakDoc = updateAllPattern2DSewingStrength(dressDoc, 10);
  const weakKernel = new ClothSimKernel();
  let weakFrame = weakKernel.initialize(
    {
      ...makeBaseSimConfig(weakDoc, false),
      physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, globalSeamStrength: 0.25 }
    },
    []
  );
  for (let i = 0; i < 40; i++) {
    weakFrame = weakKernel.step(1, 1 / 60) ?? weakFrame;
  }
  let maxWeakShoulderGap = 0;
  for (const p of shoulderPairs) {
    const gap = Math.hypot(
      weakFrame.positions[p.a * 3] - weakFrame.positions[p.b * 3],
      weakFrame.positions[p.a * 3 + 1] - weakFrame.positions[p.b * 3 + 1],
      weakFrame.positions[p.a * 3 + 2] - weakFrame.positions[p.b * 3 + 2]
    );
    if (gap > maxWeakShoulderGap) maxWeakShoulderGap = gap;
  }
  assert.ok(
    maxWeakShoulderGap > maxStrongShoulderGap * 3 && maxWeakShoulderGap > 0.002,
    `Weak seams (${(maxWeakShoulderGap * 100).toFixed(2)}cm) should separate markedly more (>3x) than 98% seams (${(maxStrongShoulderGap * 100).toFixed(2)}cm)`
  );

  // 3. Verify all 7 seam types exist and elastic-gather contracts seam-adjacent springs vs standard
  assert.equal(Object.keys(SEAM_TYPE_SPECS).length, 9);
  const firstSeam = dressDoc.sewingLines[0];
  const gatherDoc = updatePattern2DSewingLine(dressDoc, firstSeam.id, {
    seamType: 'elastic-gather',
    gatherRatioPct: 75
  });
  const pipedDoc = updatePattern2DSewingLine(dressDoc, firstSeam.id, {
    seamType: 'piped-welted'
  });
  const stdMesh = compilePattern2DDocumentTo3DMesh(dressDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const gatherMesh = compilePattern2DDocumentTo3DMesh(gatherDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const pipedMesh = compilePattern2DDocumentTo3DMesh(pipedDoc, null, SAMPLE_MEASUREMENTS, 20, false);

  const avgRestLen = (m: ReturnType<typeof compilePattern2DDocumentTo3DMesh>) =>
    m.springs.reduce((s, sp) => s + sp.restLength, 0) / Math.max(1, m.springs.length);
  assert.ok(
    avgRestLen(gatherMesh) < avgRestLen(stdMesh),
    'Elastic gather seam must contract boundary spring rest lengths'
  );
  assert.ok(
    pipedMesh.dihedrals.some(d => (d.stiffnessScale ?? 1) > 1.3 && d.restAngleRad !== undefined),
    'Piped-welted seam must compile reinforced cross-seam fold dihedrals'
  );
});

test('Edge folding, elastic cuffs/bands, and Auto-Bind hold contact zones via physics with ZERO hidden pins', () => {
  // Check across Sweatshirt (neck + wrists + waist hem) and Tailored Pants (waist + ankles)
  const sweatRaw = buildTailored2DPatternDocument(
    'sweatshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const sweatAuto = autoApplyContactEdgeFinishes(sweatRaw);
  const appliedPresets = new Set<string>();
  for (const p of sweatAuto.pieces) {
    if (!p.edgeFinishes) continue;
    for (const fin of Object.values(p.edgeFinishes)) {
      appliedPresets.add(fin.preset);
    }
  }
  assert.ok(appliedPresets.has('neck-band'), 'Sweatshirt Auto-Bind should tag neckline');
  assert.ok(appliedPresets.has('wrist-cuff'), 'Sweatshirt Auto-Bind should tag sleeve cuffs');

  const pantsRaw = buildTailored2DPatternDocument(
    'tailored-pants',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const pantsAuto = autoApplyContactEdgeFinishes(pantsRaw);
  const pantsPresets = new Set<string>();
  for (const p of pantsAuto.pieces) {
    if (!p.edgeFinishes) continue;
    for (const fin of Object.values(p.edgeFinishes)) {
      pantsPresets.add(fin.preset);
    }
  }
  assert.ok(pantsPresets.has('waist-hip-elastic'), 'Pants Auto-Bind should tag waist/hip opening');
  assert.ok(
    pantsPresets.has('ankle-foot-cuff') || pantsPresets.has('folded-hem'),
    'Pants Auto-Bind should tag ankle/foot cuff or hem'
  );

  // Compare plain rectangle edge vs explicit wrist-cuff edge finish in compiler
  let docPlain = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  // Strip default finishes on first piece to compare raw vs finished
  docPlain = {
    ...docPlain,
    pieces: docPlain.pieces.map((p, idx) => (idx === 0 ? { ...p, edgeFinishes: undefined } : p))
  };
  const docCuffed = applyPattern2DEdgeFinishPreset(docPlain, docPlain.pieces[0].id, 0, 'wrist-cuff');
  assert.equal(Object.keys(EDGE_FINISH_PRESETS).length, 15);

  const rawMesh = compilePattern2DDocumentTo3DMesh(docPlain, null, SAMPLE_MEASUREMENTS, 20, false);
  const cuffMesh = compilePattern2DDocumentTo3DMesh(docCuffed, null, SAMPLE_MEASUREMENTS, 20, false);

  // 1. ZERO artificial invMass = 0 pins on contact-bound edges!
  for (let i = 0; i < cuffMesh.vertexCount; i++) {
    assert.equal(cuffMesh.baseInvMass[i], 1.0, `Contact-bound vertex ${i} must stay freely dynamic (invMass = 1)`);
  }

  // 2. Contact grip must be boosted (> 1.0) on cuffed edge vertices
  let maxGrip = 1.0;
  for (let i = 0; i < cuffMesh.vertexContactGrip.length; i++) {
    if (cuffMesh.vertexContactGrip[i] > maxGrip) maxGrip = cuffMesh.vertexContactGrip[i];
  }
  assert.ok(maxGrip > 1.5, `Expected wrist-cuff edge finish to boost contact grip (>1.5), got ${maxGrip.toFixed(2)}`);

  // 3. Elastic contraction must shorten total spring rest length on the cuffed edge
  const totalRestRaw = rawMesh.springs.reduce((s, sp) => s + sp.restLength, 0);
  const totalRestCuff = cuffMesh.springs.reduce((s, sp) => s + sp.restLength, 0);
  assert.ok(
    totalRestCuff < totalRestRaw - 0.01,
    `Expected elastic wrist-cuff to contract boundary rest lengths (raw=${totalRestRaw.toFixed(3)}, cuff=${totalRestCuff.toFixed(3)})`
  );

  // 4. Folded hem/cuff reinforcement must raise stiffnessScale on boundary-adjacent dihedrals
  const stiffDihedrals = cuffMesh.dihedrals.filter(d => (d.stiffnessScale ?? 1) > 1.2);
  assert.ok(stiffDihedrals.length > 0, 'Folded edge finish should reinforce adjacent dihedral creases');
});

test('Real-world skirt waist hold stays securely on hips with ZERO fake pins, while unsewn skirt drops freely', () => {
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const woolTweed =
    EXTENDED_SIMULATION_FABRICS.find(f => /tweed|wool/i.test(f.id)) ?? ENHANCED_PRESET_FABRICS[0];

  const makeConfig = (doc: typeof skirtDoc): SimulationConfig => ({
    ...makeBaseSimConfig(doc, false),
    fabric: woolTweed,
    particleDistanceMm: 12,
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
  });

  // 1. Sewn Midi Skirt — ZERO fake pins (all invMass === 1.0)
  const compiledSewn = compilePattern2DDocumentTo3DMesh(skirtDoc, null, SAMPLE_MEASUREMENTS, 12, false);
  for (let i = 0; i < compiledSewn.vertexCount; i++) {
    assert.equal(compiledSewn.baseInvMass[i], 1.0, `Skirt vertex ${i} must have invMass=1.0`);
  }
  assert.ok(
    compiledSewn.springs.some(sp => sp.isStayTape),
    'Skirt waistband should compile inextensible stay-tape hoop springs'
  );

  const kernelSewn = new ClothSimKernel();
  let frameSewn = kernelSewn.initialize(makeConfig(skirtDoc), []);
  // Measure initial average waistband Y across waistband pieces
  const wbIndices: number[] = [];
  for (let pIdx = 0; pIdx < compiledSewn.panels.length; pIdx++) {
    const r = compiledSewn.panels[pIdx];
    if (/waistband|wb/i.test(r.name)) {
      for (let v = r.vertexStart; v < r.vertexStart + r.vertexCount; v++) {
        wbIndices.push(v);
      }
    }
  }
  assert.ok(wbIndices.length >= 16, 'Expected waistband vertices on midi-skirt');

  const initWaistY =
    wbIndices.reduce((acc, idx) => acc + frameSewn.positions[idx * 3 + 1], 0) / wbIndices.length;

  for (let step = 0; step < 120; step++) {
    frameSewn = kernelSewn.step(1, 1 / 60) ?? frameSewn;
  }
  const finalWaistY =
    wbIndices.reduce((acc, idx) => acc + frameSewn.positions[idx * 3 + 1], 0) / wbIndices.length;
  const waistDropM = initWaistY - finalWaistY;

  assert.ok(
    waistDropM < 0.065,
    `Sewn heavy wool skirt waistband must stay up on waist/hips via hoop tension + friction (dropped ${(waistDropM * 100).toFixed(2)} cm)`
  );

  // 2. Unsewn Midi Skirt — deleting all sewing lines MUST let panels drop freely under gravity
  const unsewnDoc = clearAllPattern2DSewingLines(skirtDoc);
  const kernelUnsewn = new ClothSimKernel();
  let frameUnsewn = kernelUnsewn.initialize(makeConfig(unsewnDoc), []);
  const initUnsewnY = frameUnsewn.positions[1];
  for (let step = 0; step < 100; step++) {
    frameUnsewn = kernelUnsewn.step(1, 1 / 60) ?? frameUnsewn;
  }
  const dropUnsewnM = initUnsewnY - frameUnsewn.positions[1];
  assert.ok(
    dropUnsewnM > 0.25,
    `Unsewn skirt panel must fall freely under gravity (dropped ${(dropUnsewnM * 100).toFixed(1)} cm)`
  );
});

test('Seam-matched isotropic meshing produces crisp 12mm polygon count and flush closed dress shoulders', () => {
  const dressDoc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const compiled = compilePattern2DDocumentTo3DMesh(dressDoc, null, SAMPLE_MEASUREMENTS, 12, false);

  assert.ok(
    compiled.vertexCount >= 1700,
    `Expected high-fidelity 12mm dress mesh (>=1700 verts), got ${compiled.vertexCount}`
  );
  assert.ok(
    compiled.sewingPairs.some(p => p.stayTape && p.seamPress === 'flat'),
    'Expected dress shoulder & waist seams to compile with stayTape + flat seamPress'
  );

  const kernel = new ClothSimKernel();
  let frame = kernel.initialize(
    {
      ...makeBaseSimConfig(dressDoc, false),
      particleDistanceMm: 12,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    },
    []
  );

  for (let step = 0; step < 90; step++) {
    frame = kernel.step(1, 1 / 60) ?? frame;
  }

  // Verify shoulder sewing pairs are closed tightly (< 5mm mean gap)
  const shoulderPairs = compiled.sewingPairs.filter(
    p => p.sewingId === 'sew-bd-sh-l' || p.sewingId === 'sew-bd-sh-r'
  );
  assert.ok(shoulderPairs.length >= 6, `Expected fine matched shoulder seam pairs, got ${shoulderPairs.length}`);
  let sumGap = 0;
  for (const p of shoulderPairs) {
    const dx = frame.positions[p.b * 3] - frame.positions[p.a * 3];
    const dy = frame.positions[p.b * 3 + 1] - frame.positions[p.a * 3 + 1];
    const dz = frame.positions[p.b * 3 + 2] - frame.positions[p.a * 3 + 2];
    sumGap += Math.hypot(dx, dy, dz);
  }
  const meanShoulderGap = sumGap / shoulderPairs.length;
  assert.ok(
    meanShoulderGap < 0.005,
    `Expected closed shoulder seams (< 5mm mean gap), got ${(meanShoulderGap * 1000).toFixed(2)} mm`
  );
});

test('Fabric-aware Grab/Pull keeps fitted Wool Tweed anchored on the avatar while Power Lycra yields measurably more', () => {
  const dressDoc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const tweed =
    EXTENDED_SIMULATION_FABRICS.find(f => /tweed|wool/i.test(f.id)) ?? ENHANCED_PRESET_FABRICS[0];
  const lycra = getSimulationFabricById('power-lycra') ?? ENHANCED_PRESET_FABRICS[0];

  const runGrabTest = (fabric: typeof tweed) => {
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(dressDoc, false),
        fabric,
        particleDistanceMm: 20,
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
      },
      []
    );
    for (let i = 0; i < 45; i++) frame = kernel.step(1, 1 / 60) ?? frame;

    // Pick a front bodice chest vertex (high Y, positive Z, near center X)
    let targetV = 0;
    let bestScore = -Infinity;
    const nVerts = frame.positions.length / 3;
    for (let i = 0; i < nVerts; i++) {
      const x = frame.positions[i * 3];
      const y = frame.positions[i * 3 + 1];
      const z = frame.positions[i * 3 + 2];
      if (y > 1.24 && y < 1.36 && z > 0.05) {
        const score = z - Math.abs(x) * 2;
        if (score > bestScore) {
          bestScore = score;
          targetV = i;
        }
      }
    }
    const ox = frame.positions[targetV * 3];
    const oy = frame.positions[targetV * 3 + 1];
    const oz = frame.positions[targetV * 3 + 2];

    // Pull aggressively 55cm sideways + 15cm down — rigid wool MUST stay realistically bounded!
    kernel.setGrabHandle({
      vertexIndex: targetV,
      targetPos: [ox + 0.55, oy - 0.15, oz + 0.12],
      radiusM: 0.11
    });
    for (let i = 0; i < 45; i++) frame = kernel.step(1, 1 / 60) ?? frame;

    const dx = frame.positions[targetV * 3] - ox;
    const dy = frame.positions[targetV * 3 + 1] - oy;
    const dz = frame.positions[targetV * 3 + 2] - oz;
    return Math.hypot(dx, dy, dz);
  };

  const tweedDisp = runGrabTest(tweed);
  const lycraDisp = runGrabTest(lycra);

  assert.ok(
    tweedDisp < 0.11,
    `Rigid Wool Tweed on fitted bodice must NOT stretch off the avatar (moved ${(tweedDisp * 100).toFixed(1)} cm)`
  );
  assert.ok(
    lycraDisp > tweedDisp * 1.25 && lycraDisp < 0.24,
    `Power Lycra (${(lycraDisp * 100).toFixed(1)} cm) should yield measurably more than Wool Tweed (${(tweedDisp * 100).toFixed(1)} cm) while staying realistic`
  );
});

test('Anatomical Contact Band tools (Waist, Neck, Hands, Feet) + Stay Tape & Puckering update CAD and 3D physics cleanly', () => {
  assert.equal(Object.keys(ANATOMICAL_BAND_SPECS).length, 4);

  // 1. Midi Skirt -> Waistband active
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const skirtBands = inspectAnatomicalContactBands(skirtDoc);
  assert.ok(skirtBands.waist.edgeCount >= 4, 'Skirt must expose waistband edges');
  assert.equal(skirtBands.waist.enabled, true, 'Skirt waistband should be enabled by default');
  assert.equal(skirtBands.waist.stayTapeEnabled, true, 'Skirt waistband stay tape should be active by default');

  const tighterWaistDoc = updateAnatomicalContactBand(skirtDoc, 'waist', {
    elasticRatioPct: 76,
    elasticStrength: 98,
    foldWidthMm: 34,
    contactGrip: 99
  });
  const tighterBands = inspectAnatomicalContactBands(tighterWaistDoc);
  assert.equal(tighterBands.waist.finish.elasticRatioPct, 76);
  assert.equal(tighterBands.waist.finish.foldWidthMm, 34);
  assert.equal(tighterBands.waist.finish.contactGrip, 99);

  // 2. Sweatshirt -> Neck + Hands (Wrists) + Waist hem
  const sweatDoc = buildTailored2DPatternDocument(
    'sweatshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const sweatBands = inspectAnatomicalContactBands(sweatDoc);
  assert.ok(sweatBands.neck.edgeCount >= 2, 'Sweatshirt must expose neck band edges');
  assert.ok(sweatBands.hands.edgeCount >= 2, 'Sweatshirt must expose left/right hand wrist cuffs');

  const cuffedSweat = updateAnatomicalContactBand(
    updateAnatomicalContactBand(sweatDoc, 'neck', { enabled: true, elasticRatioPct: 86, contactGrip: 90 }),
    'hands',
    { enabled: true, elasticRatioPct: 74, contactGrip: 92 }
  );
  const cuffedSweatBands = inspectAnatomicalContactBands(cuffedSweat);
  assert.equal(cuffedSweatBands.neck.enabled, true);
  assert.equal(cuffedSweatBands.hands.enabled, true);
  assert.equal(cuffedSweatBands.hands.finish.elasticRatioPct, 74);

  // 3. Joggers -> Waist + Feet (Ankle Cuffs)
  const joggerDoc = buildTailored2DPatternDocument(
    'joggers',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const joggerBands = inspectAnatomicalContactBands(joggerDoc);
  assert.ok(joggerBands.waist.edgeCount >= 4, 'Joggers must expose waist band edges');
  assert.ok(joggerBands.feet.edgeCount >= 4, 'Joggers must expose left/right foot/ankle cuff edges');

  const tighterAnkles = updateAnatomicalContactBand(joggerDoc, 'feet', {
    enabled: true,
    elasticRatioPct: 70,
    contactGrip: 95
  });
  assert.equal(inspectAnatomicalContactBands(tighterAnkles).feet.finish.elasticRatioPct, 70);

  // 4. Stay Tape & Seam Puckering compile cleanly into 3D springs & dihedrals
  const tapedSweat = autoApplyStayTapeToStructuralSeams(cuffedSweat);
  const firstSeam = tapedSweat.sewingLines[0];
  const puckeredDoc = updatePattern2DSewingLine(tapedSweat, firstSeam.id, {
    puckering: 80,
    seamPress: 'ridge',
    stayTape: true
  });
  const compiledPuckered = compilePattern2DDocumentTo3DMesh(
    puckeredDoc,
    null,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );
  assert.ok(
    compiledPuckered.sewingPairs.some(p => p.seamPress === 'ridge' && p.stayTape),
    'Expected seamPress=ridge and stayTape=true to compile onto 3D sewing pairs'
  );
  assert.ok(
    compiledPuckered.dihedrals.some(d => d.restAngleRad !== undefined && d.restAngleRad !== 0),
    'Expected puckering=80% to compile alternating cross-seam micro-ripple dihedrals'
  );
});

test('360-frame closed-loop band hoops hold Midi Skirt & Joggers waistbands with ZERO fake pins, while breaking a seam destroys the hoop', () => {
  const woolTweed =
    EXTENDED_SIMULATION_FABRICS.find(f => /tweed|wool/i.test(f.id)) ?? ENHANCED_PRESET_FABRICS[0];

  for (const arch of ['midi-skirt', 'joggers'] as const) {
    const doc = buildTailored2DPatternDocument(
      arch,
      SAMPLE_MEASUREMENTS,
      DEFAULT_GARMENT_CONSTRUCTION
    );
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, false);

    // Must compile closed waist hoop(s) from live sewn topology with ZERO fake pins
    const waistHoops = compiled.bandHoops.filter(h => h.zone === 'waist');
    assert.ok(waistHoops.length >= 1, `${arch}: expected at least 1 closed waist band hoop`);
    for (let i = 0; i < compiled.vertexCount; i++) {
      assert.equal(compiled.baseInvMass[i], 1.0, `${arch}: vertex ${i} must have invMass=1.0`);
    }

    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(doc, false),
        fabric: woolTweed,
        particleDistanceMm: 20,
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: arch }
      },
      []
    );
    const hoopVerts = Array.from(waistHoops[0].vertexIndices);
    const initY =
      hoopVerts.reduce((s, v) => s + frame.positions[v * 3 + 1], 0) / hoopVerts.length;

    for (let step = 0; step < 360; step++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    const finalY =
      hoopVerts.reduce((s, v) => s + frame.positions[v * 3 + 1], 0) / hoopVerts.length;
    const dropM = initY - finalY;
    assert.ok(
      dropM < 0.055,
      `${arch}: closed waistband hoop must hold securely over 360 frames (dropped ${(dropM * 100).toFixed(2)} cm)`
    );

    // Deleting waistband side closure seam MUST break the top waistband hoop immediately,
    // and opening the adjacent left side/hip seam MUST break ALL waist hoops (ZERO waist hoops emitted)!
    const wbSideSeam = doc.sewingLines.find(s => /wb-side-l/i.test(s.id));
    assert.ok(wbSideSeam, `${arch}: expected a waistband side seam (wb-side-l) to delete`);
    const topOpenedDoc = deletePattern2DSewingLine(doc, wbSideSeam!.id);
    const topOpenedCompiled = compilePattern2DDocumentTo3DMesh(
      topOpenedDoc,
      null,
      SAMPLE_MEASUREMENTS,
      20,
      false
    );
    assert.ok(
      topOpenedCompiled.bandHoops.filter(h => h.zone === 'waist').length < waistHoops.length,
      `${arch}: deleting waistband side seam must break the top waistband hoop`
    );

    const sideHipSeam = topOpenedDoc.sewingLines.find(s => /side-l-hip|l-outseam-hip/i.test(s.id));
    const fullyOpenedDoc = sideHipSeam
      ? deletePattern2DSewingLine(topOpenedDoc, sideHipSeam.id)
      : topOpenedDoc;
    const brokenCompiled = compilePattern2DDocumentTo3DMesh(
      fullyOpenedDoc,
      null,
      SAMPLE_MEASUREMENTS,
      20,
      false
    );
    assert.equal(
      brokenCompiled.bandHoops.filter(h => h.zone === 'waist').length,
      0,
      `${arch}: opening the left waist/hip closure must break ALL waist hoops (ZERO waist hoops emitted)`
    );
  }
});

test('Sweatshirt & Multi-Layer Tailored Suit wrap sleeves cleanly along 2-segment arms with aligned armholes & real L0/L1 layers', () => {
  const sweatDoc = buildTailored2DPatternDocument(
    'sweatshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const sweatCompiled = compilePattern2DDocumentTo3DMesh(
    sweatDoc,
    null,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );

  // Sweatshirt must have dedicated Neck Rib, Left/Right Wrist Cuffs, and Waist Rib hoops!
  const sweatBands = inspectAnatomicalContactBands(sweatDoc);
  assert.equal(sweatBands.neck.hasDedicatedBand, true, 'Sweatshirt should have dedicated Neck Rib panels');
  assert.equal(sweatBands.hands.hasDedicatedBand, true, 'Sweatshirt should have dedicated Wrist Cuff panels');
  assert.equal(sweatBands.waist.hasDedicatedBand, true, 'Sweatshirt should have dedicated Waist Rib panels');
  assert.ok(
    sweatCompiled.bandHoops.some(h => h.zone === 'hands'),
    'Sweatshirt must compile closed wrist cuff hoops'
  );

  // Check armhole seam closure after 90 frames (< 8mm mean gap)
  const kernel = new ClothSimKernel();
  let frame = kernel.initialize(
    {
      ...makeBaseSimConfig(sweatDoc, false),
      particleDistanceMm: 20,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'sweatshirt' }
    },
    []
  );
  for (let i = 0; i < 90; i++) frame = kernel.step(1, 1 / 60) ?? frame;
  const armPairs = sweatCompiled.sewingPairs.filter(p => p.sewingId.startsWith('sew-arm-'));
  assert.ok(armPairs.length >= 16, 'Expected armhole sewing pairs on sweatshirt');
  let armGapSum = 0;
  for (const p of armPairs) {
    armGapSum += Math.hypot(
      frame.positions[p.b * 3] - frame.positions[p.a * 3],
      frame.positions[p.b * 3 + 1] - frame.positions[p.a * 3 + 1],
      frame.positions[p.b * 3 + 2] - frame.positions[p.a * 3 + 2]
    );
  }
  const meanArmGap = armGapSum / armPairs.length;
  assert.ok(
    meanArmGap < 0.008,
    `Sweatshirt armhole seams must close flush (< 8mm mean gap), got ${(meanArmGap * 1000).toFixed(2)} mm`
  );

  // Multi-Layer Tailored Suit must contain both Layer 0 inner shirt & Layer 1 outer blazer with non-zero vertexLayerOffset!
  const suitDoc = buildTailored2DPatternDocument(
    'tailored-suit',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(suitDoc.pieces.some(p => p.layerIndex === 0), 'Tailored suit must include Layer 0 inner shirt');
  assert.ok(suitDoc.pieces.some(p => p.layerIndex === 1), 'Tailored suit must include Layer 1 outer blazer');
  const suitCompiled = compilePattern2DDocumentTo3DMesh(
    suitDoc,
    null,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );
  let maxLayerOff = 0;
  for (let i = 0; i < suitCompiled.vertexLayerOffset.length; i++) {
    if (suitCompiled.vertexLayerOffset[i] > maxLayerOff) maxLayerOff = suitCompiled.vertexLayerOffset[i];
  }
  assert.ok(maxLayerOff >= 0.01, `Expected Layer 1 vertexLayerOffset >= 10mm, got ${(maxLayerOff * 1000).toFixed(1)} mm`);
});

test('Nonlinear fabric physics strongly differentiates Silk Chiffon vs Lambskin Leather, and Pull Intensity scales reach cleanly', () => {
  const clothDoc = buildSimpleClothPatternDocument(SAMPLE_MEASUREMENTS, 'shawl');
  const chiffon = getSimulationFabricById('silk-chiffon') ?? ENHANCED_PRESET_FABRICS[0];
  const leather = getSimulationFabricById('lambskin-leather') ?? ENHANCED_PRESET_FABRICS[0];

  const simulateCloth = (fabric: typeof chiffon) => {
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(clothDoc, false),
        fabric,
        particleDistanceMm: 20,
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'couture-cape' }
      },
      []
    );
    for (let i = 0; i < 100; i++) frame = kernel.step(1, 1 / 60) ?? frame;
    return frame.positions;
  };

  const posChiffon = simulateCloth(chiffon);
  const posLeather = simulateCloth(leather);
  assert.equal(posChiffon.length, posLeather.length);
  let maxDiff = 0;
  for (let i = 0; i < posChiffon.length; i += 3) {
    const d = Math.hypot(
      posChiffon[i] - posLeather[i],
      posChiffon[i + 1] - posLeather[i + 1],
      posChiffon[i + 2] - posLeather[i + 2]
    );
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(
    maxDiff > 0.035,
    `Expected Silk Chiffon vs Lambskin Leather to diverge unmistakably (>3.5cm), got ${(maxDiff * 100).toFixed(2)} cm`
  );

  // Pull Intensity test on a draped skirt hem: high intensity (1.4) pulls measurably further than low intensity (0.25)
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const jersey = getSimulationFabricById('cotton-jersey') ?? ENHANCED_PRESET_FABRICS[0];
  const measurePullAtIntensity = (intensity: number) => {
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(skirtDoc, false),
        fabric: jersey,
        particleDistanceMm: 20,
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
      },
      []
    );
    for (let i = 0; i < 40; i++) frame = kernel.step(1, 1 / 60) ?? frame;

    // Pick lowest front hem vertex
    let targetV = 0;
    let lowestY = Infinity;
    const nVerts = frame.positions.length / 3;
    for (let i = 0; i < nVerts; i++) {
      const y = frame.positions[i * 3 + 1];
      const z = frame.positions[i * 3 + 2];
      if (z > 0.05 && y < lowestY) {
        lowestY = y;
        targetV = i;
      }
    }
    const ox = frame.positions[targetV * 3];
    const oy = frame.positions[targetV * 3 + 1];
    const oz = frame.positions[targetV * 3 + 2];

    kernel.setGrabHandle({
      vertexIndex: targetV,
      targetPos: [ox + 0.35, oy, oz + 0.25],
      radiusM: 0.11,
      intensity
    });
    for (let i = 0; i < 40; i++) frame = kernel.step(1, 1 / 60) ?? frame;
    return Math.hypot(
      frame.positions[targetV * 3] - ox,
      frame.positions[targetV * 3 + 1] - oy,
      frame.positions[targetV * 3 + 2] - oz
    );
  };

  const lowPull = measurePullAtIntensity(0.25);
  const highPull = measurePullAtIntensity(1.4);
  assert.ok(
    highPull > lowPull * 1.45 && highPull < 0.24,
    `High pull intensity (${(highPull * 100).toFixed(1)} cm) should pull measurably further than low intensity (${(lowPull * 100).toFixed(1)} cm) while staying realistic`
  );
});

test('Simple Cloth, Multi-Layer overlay toggle, and + Add 3D Band builder generate valid sewn 3D meshes', () => {
  // 1. Simple Cloth
  const simpleDoc = buildSimpleClothPatternDocument(SAMPLE_MEASUREMENTS, 'shawl');
  assert.equal(simpleDoc.pieces.length, 1);
  assert.equal(simpleDoc.pieces[0].arrangementZone, 'simple-cloth');
  const simpleMesh = compilePattern2DDocumentTo3DMesh(simpleDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  assert.ok(simpleMesh.vertexCount > 150, 'Simple cloth should compile to a dense smooth draped sheet');

  // 2. Multi-Layer Toggle on Midi Skirt
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const multiDoc = toggleGarmentMultiLayer(skirtDoc);
  assert.ok(multiDoc.pieces.length > skirtDoc.pieces.length, 'Multi-layer toggle should add outer layer panels');
  assert.ok(multiDoc.pieces.some(p => p.layerIndex === 1), 'Outer overlay pieces must have layerIndex=1');
  const backToSingle = toggleGarmentMultiLayer(multiDoc);
  assert.equal(backToSingle.pieces.length, skirtDoc.pieces.length, 'Second toggle must cleanly remove overlay');

  // 3. + Add 3D Band on Crew T-Shirt (adds real sewn neck rib panels!)
  const teeDoc = buildTailored2DPatternDocument(
    'crew-tshirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.equal(inspectAnatomicalContactBands(teeDoc).neck.hasDedicatedBand, false);
  const bandedTee = ensurePhysicalBandPieces(teeDoc, 'neck');
  assert.equal(inspectAnatomicalContactBands(bandedTee).neck.hasDedicatedBand, true);
  assert.ok(bandedTee.pieces.length >= teeDoc.pieces.length + 2, 'Should draft front & back 3D neck rib panels');
  const bandedMesh = compilePattern2DDocumentTo3DMesh(bandedTee, null, SAMPLE_MEASUREMENTS, 20, false);
  assert.ok(bandedMesh.bandHoops.some(h => h.zone === 'neck'), 'Drafted 3D neck band should compile a closed neck hoop');
});

test('Elastic waistband hugs curved rigged-avatar BVH waist skin tightly (zero fake pins) & sloped bodice shoulders spawn flush end-to-end', () => {
  // 1. Sloped bodice shoulders (Atelier Dress) must spawn flush across ENTIRE shoulder seam (neck -> outer armhole tip!)
  const dressDoc = buildTailored2DPatternDocument(
    'atelier-dress',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const dressMesh = compilePattern2DDocumentTo3DMesh(dressDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  const shPairs = dressMesh.sewingPairs.filter(
    p => p.sewingId === 'sew-bd-sh-l' || p.sewingId === 'sew-bd-sh-r'
  );
  assert.ok(shPairs.length >= 4, 'Expected left & right shoulder sewing pairs');
  let maxInitialShoulderGap = 0;
  for (const p of shPairs) {
    const gap = Math.hypot(
      dressMesh.positions[p.a * 3] - dressMesh.positions[p.b * 3],
      dressMesh.positions[p.a * 3 + 1] - dressMesh.positions[p.b * 3 + 1],
      dressMesh.positions[p.a * 3 + 2] - dressMesh.positions[p.b * 3 + 2]
    );
    if (gap > maxInitialShoulderGap) maxInitialShoulderGap = gap;
  }
  assert.ok(
    maxInitialShoulderGap < 0.015,
    `Sloped bodice shoulder seams must spawn flush (<1.5cm) from neck to armhole tip, got ${(maxInitialShoulderGap * 100).toFixed(2)} cm`
  );

  // 2. Midi Skirt elastic waistband must have FEM-consistent shrunk planarRestPositions & full closed-band hoops
  const skirtDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const slimAvatarProfile = {
    avatarKey: 'test-slim-glb',
    waistY: 1.04,
    bustY: 1.25,
    collarY: 1.41,
    hipY: 0.87,
    crotchY: 0.77,
    kneeY: 0.48,
    ankleY: 0.11,
    waistRadiusM: 0.108, // Slim real GLB avatar waist (~67.9cm circ)
    hipRadiusM: 0.154,   // Curved iliac hip (~96.8cm circ)
    bustRadiusM: 0.142,
    shoulderHalfWidthM: 0.175,
    yMin: 0.08,
    yMax: 1.44,
    sliceCount: 28,
    angleCount: 24,
    radii: new Float32Array(28 * 24).fill(0.125),
    centerX: new Float32Array(28).fill(0),
    centerZ: new Float32Array(28).fill(0)
  };
  // Fill realistic hourglass radii profile (waist pinch at y=1.04, hip swell at y=0.87)
  for (let iy = 0; iy < slimAvatarProfile.sliceCount; iy++) {
    const y =
      slimAvatarProfile.yMin +
      (iy / (slimAvatarProfile.sliceCount - 1)) * (slimAvatarProfile.yMax - slimAvatarProfile.yMin);
    const hipBump = Math.exp(-Math.pow((y - 0.87) / 0.12, 2)) * 0.046;
    const bustBump = Math.exp(-Math.pow((y - 1.25) / 0.11, 2)) * 0.034;
    const r = 0.108 + hipBump + bustBump;
    for (let ia = 0; ia < slimAvatarProfile.angleCount; ia++) {
      slimAvatarProfile.radii[iy * slimAvatarProfile.angleCount + ia] = r;
    }
  }

  const compiledClosed = compilePattern2DDocumentTo3DMesh(
    skirtDoc,
    slimAvatarProfile,
    SAMPLE_MEASUREMENTS,
    20,
    false
  );
  const waistHoops = compiledClosed.bandHoops.filter(h => h.zone === 'waist');
  assert.ok(waistHoops.length >= 2, `Expected closed top/bottom (and interior) waist hoops, got ${waistHoops.length}`);
  const avatarWaistCircM = 2 * Math.PI * slimAvatarProfile.waistRadiusM;
  for (const wh of waistHoops) {
    assert.ok(
      wh.targetPerimeterM <= avatarWaistCircM * 0.92,
      `Elastic waist hoop targetPerimeter (${(wh.targetPerimeterM * 100).toFixed(1)}cm) must be tighter than avatar waist skin (${(avatarWaistCircM * 100).toFixed(1)}cm)`
    );
  }

  // Verify ZERO fake world pins (every single baseInvMass === 1.0)
  for (let i = 0; i < compiledClosed.baseInvMass.length; i++) {
    assert.equal(compiledClosed.baseInvMass[i], 1.0);
  }

  // Simulate 240 frames with live synthetic BVH surface contacts matching the slim hourglass avatar skin!
  const makeContactsForPositions = (pos: Float32Array, out: Float32Array) => {
    const nV = pos.length / 3;
    for (let i = 0; i < nV; i++) {
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      const hipBump = Math.exp(-Math.pow((py - 0.87) / 0.12, 2)) * 0.046;
      const bustBump = Math.exp(-Math.pow((py - 1.25) / 0.11, 2)) * 0.034;
      const rSurf = 0.108 + hipBump + bustBump;
      const dRdy =
        hipBump * (-2 * (py - 0.87) / (0.12 * 0.12)) +
        bustBump * (-2 * (py - 1.25) / (0.11 * 0.11));
      const rHoriz = Math.max(1e-4, Math.hypot(px, pz));
      const rx = px / rHoriz;
      const rz = pz / rHoriz;
      let nx = rx;
      let ny = Math.max(-0.55, Math.min(0.85, -dRdy));
      let nz = rz;
      const nLen = Math.hypot(nx, ny, nz);
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const o = i * 9;
      out[o] = rx * rSurf;
      out[o + 1] = py;
      out[o + 2] = rz * rSurf;
      out[o + 3] = nx;
      out[o + 4] = ny;
      out[o + 5] = nz;
      out[o + 6] = 0;
      out[o + 7] = 0;
      out[o + 8] = 0;
    }
  };

  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(slimAvatarProfile);
  let frame = kernel.initialize(
    {
      ...makeBaseSimConfig(skirtDoc, false),
      particleDistanceMm: 20,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
    },
    []
  );
  const contacts = new Float32Array((frame.positions.length / 3) * 9);
  const wbVerts = waistHoops[0].vertexIndices;
  assert.ok(wbVerts.length >= 8, 'Waistband hoop must contain waist ring vertices');
  const sampleWaistMeanY = (pos: Float32Array) => {
    let sum = 0;
    for (let k = 0; k < wbVerts.length; k++) {
      sum += pos[wbVerts[k] * 3 + 1];
    }
    return sum / wbVerts.length;
  };
  const yStart = sampleWaistMeanY(frame.positions);
  for (let step = 0; step < 240; step++) {
    makeContactsForPositions(frame.positions, contacts);
    kernel.setSkeletonColliders({
      hipsDelta: [0, 0, 0],
      hipsYawRad: 0,
      pelvisCenter: [0, 0.92, 0],
      chestCenter: [0, 1.25, 0],
      capsules: [],
      surfaceContacts: contacts
    });
    frame = kernel.step(1, 1 / 60) ?? frame;
  }
  const yEnd = sampleWaistMeanY(frame.positions);
  const dropM = yStart - yEnd;
  assert.ok(
    dropM < 0.025,
    `Elastic waistband on slim curved BVH avatar must stay skin-tight at waist (<2.5cm drop over 240 frames), got ${(dropM * 100).toFixed(2)} cm`
  );
});

test('All 15 garment archetypes compile cleanly with zero degenerate edges, bounded strain, and anatomical silhouette placement', () => {
  const archetypes = [
    'tailored-pants',
    'joggers',
    'crew-tshirt',
    'sweatshirt',
    'tailored-suit',
    'midi-skirt',
    'pencil-skirt',
    'knife-pleat',
    'atelier-dress',
    'cropped-top',
    'corset-peplum',
    'draped-tunic',
    'couture-cape',
    'wrap-gown',
    'ballgown'
  ] as const;

  const wool = getSimulationFabricById('wool-crepe') ?? ENHANCED_PRESET_FABRICS[0];

  for (const arch of archetypes) {
    const construction = { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: arch };
    const doc = buildTailored2DPatternDocument(arch, SAMPLE_MEASUREMENTS, construction);
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, false);

    // 1. Every structural edge must have non-degenerate 3D length (> 0.1mm)
    let zeroEdges = 0;
    for (const sp of compiled.springs) {
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const dist = Math.hypot(
        compiled.positions[b3] - compiled.positions[a3],
        compiled.positions[b3 + 1] - compiled.positions[a3 + 1],
        compiled.positions[b3 + 2] - compiled.positions[a3 + 2]
      );
      if (dist < 1e-4) zeroEdges++;
    }
    assert.equal(zeroEdges, 0, `${arch} must have 0 degenerate zero-length edges`);

    // 1b. Bifurcated trouser legs & jogger cuffs must encode the 0.5 leg-tube sentinel so BVH enforces same-side collision
    if (arch === 'tailored-pants' || arch === 'joggers') {
      let legTubeTaggedVerts = 0;
      for (let vi = 0; vi < compiled.restOutDirs.length; vi += 2) {
        const lenSq =
          compiled.restOutDirs[vi] * compiled.restOutDirs[vi] +
          compiled.restOutDirs[vi + 1] * compiled.restOutDirs[vi + 1];
        if (lenSq >= 0.04 && lenSq < 0.55) legTubeTaggedVerts++;
      }
      assert.ok(
        legTubeTaggedVerts > compiled.vertexCount * 0.5,
        `${arch} leg & ankle vertices must carry the 0.5 bifurcated leg-tube sentinel in restOutDirs (got ${legTubeTaggedVerts}/${compiled.vertexCount})`
      );
    }

    // 2. Simulate 60 frames with ZERO world pins and verify clean finite positions & realistic strain
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(doc, false),
        fabric: wool,
        particleDistanceMm: 20,
        construction
      },
      []
    );
    for (let s = 0; s < 60; s++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < frame.positions.length; i += 3) {
      const y = frame.positions[i + 1];
      assert.ok(Number.isFinite(y), `${arch} produced non-finite vertex coordinate`);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    const strainLimit = arch === 'joggers' ? 105 : 60;
    assert.ok(
      frame.metrics.maxStrainPct < strainLimit,
      `${arch} settled strain should stay below ${strainLimit}%, got ${frame.metrics.maxStrainPct.toFixed(1)}%`
    );

    if (arch === 'corset-peplum') {
      assert.ok(minY >= 0.85 && maxY <= 1.36, `Corset must sit strictly bust-to-waist [0.85..1.36], got [${minY.toFixed(2)}..${maxY.toFixed(2)}]`);
    } else if (arch === 'couture-cape') {
      assert.ok(maxY >= 1.38 && minY >= 0.45, `Couture Cape must hang cleanly from shoulders without sliding off, got [${minY.toFixed(2)}..${maxY.toFixed(2)}]`);
    } else if (arch === 'midi-skirt' || arch === 'pencil-skirt' || arch === 'knife-pleat' || arch === 'tailored-pants') {
      assert.ok(maxY >= 1.00, `${arch} waistband must stay securely at waist (>= 1.00m), got ${maxY.toFixed(2)}m`);
    }
  }
});

test('2D fashion pattern measurements (Tight vs Tailored vs Loose) and fabric stiffness (Denim vs Lycra) govern 3D fit physics', () => {
  const wool = getSimulationFabricById('wool-crepe') ?? ENHANCED_PRESET_FABRICS[0];
  const denim = getSimulationFabricById('selvedge-denim') ?? ENHANCED_PRESET_FABRICS[0];
  const lycra = getSimulationFabricById('power-lycra') ?? ENHANCED_PRESET_FABRICS[0];

  const runFitCase = (fitEaseCm: number, fabric: typeof wool) => {
    const construction = { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' as const, fitEaseCm };
    const doc = buildTailored2DPatternDocument('atelier-dress', SAMPLE_MEASUREMENTS, construction);
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        ...makeBaseSimConfig(doc, false),
        fabric,
        particleDistanceMm: 20,
        construction
      },
      []
    );
    for (let s = 0; s < 75; s++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    return frame.metrics;
  };

  const tightDenim = runFitCase(-6, denim);
  const tightLycra = runFitCase(-6, lycra);
  const tailoredWool = runFitCase(0, wool);
  const looseWool = runFitCase(10, wool);

  assert.ok(
    tightLycra.avgPressureKpa > tailoredWool.avgPressureKpa &&
      tailoredWool.avgPressureKpa > looseWool.avgPressureKpa,
    `Expected monotonic contact pressure Tight > Tailored > Loose, got ${tightLycra.avgPressureKpa} / ${tailoredWool.avgPressureKpa} / ${looseWool.avgPressureKpa}`
  );
  assert.ok(
    looseWool.avgEaseCm > tailoredWool.avgEaseCm && tailoredWool.avgEaseCm > tightLycra.avgEaseCm,
    `Expected monotonic air-gap ease Loose > Tailored > Tight, got ${looseWool.avgEaseCm} / ${tailoredWool.avgEaseCm} / ${tightLycra.avgEaseCm}`
  );
  assert.ok(
    tightDenim.maxStressKpa > tightLycra.maxStressKpa * 1.4,
    `Expected rigid Selvedge Denim tensile stress (${tightDenim.maxStressKpa} kPa) to significantly exceed Power Lycra (${tightLycra.maxStressKpa} kPa)`
  );
  assert.ok(
    tightDenim.avgPressureKpa > tightLycra.avgPressureKpa,
    `Expected rigid Selvedge Denim contact pressure (${tightDenim.avgPressureKpa}) > Power Lycra (${tightLycra.avgPressureKpa})`
  );
});

test('Garment features (Zipper, Buttons, Darts, Notches), live 3D zipper unzipping, and fabric-driven seam profiles work end-to-end', () => {
  assert.equal(Object.keys(GARMENT_FEATURE_SPECS).length, 8);

  // 1. Fabric-to-seam adaptation: Denim -> flat-felled, Silk -> french, Knit -> overlock-stretch, Leather -> piped-welted
  const baseDoc = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const denimRec = resolveFabricSeamRecommendation({ id: 'selvedge-denim', category: 'denim', gsm: 410 });
  assert.equal(denimRec.seamType, 'flat-felled');
  assert.ok(denimRec.globalSeamStrength > 1.15);

  const silkRec = resolveFabricSeamRecommendation({ id: 'silk-chiffon', category: 'silk', gsm: 38 });
  assert.equal(silkRec.seamType, 'french');

  const knitRec = resolveFabricSeamRecommendation({ id: 'power-lycra', category: 'stretch', gsm: 210, isKnit: true });
  assert.equal(knitRec.seamType, 'overlock-stretch');

  const leatherRec = resolveFabricSeamRecommendation({ id: 'lambskin-leather', category: 'leather', gsm: 560 });
  assert.equal(leatherRec.seamType, 'piped-welted');

  const denimApplied = applyFabricSeamProfile(baseDoc, { id: 'selvedge-denim', category: 'denim', gsm: 410 });
  assert.ok(denimApplied.doc.sewingLines.every(s => s.seamType === 'flat-felled'));

  // 2. Garment Feature CRUD + 3D hardware anchor compilation + Zipper physically unzips a 3D seam
  const targetSeam = baseDoc.sewingLines.find(s => s.id === 'sew-skirt-cb') ?? baseDoc.sewingLines[0];
  const hostPiece = baseDoc.pieces.find(p => p.id === targetSeam.a.pieceId) ?? baseDoc.pieces[0];
  const zStart = hostPiece.vertices[targetSeam.a.edgeIndex] ?? hostPiece.vertices[0];
  const zEnd = hostPiece.vertices[(targetSeam.a.edgeIndex + 1) % hostPiece.vertices.length] ?? hostPiece.vertices[1];
  let featDoc = baseDoc;
  const zipAdd = addPattern2DGarmentFeature(featDoc, {
    kind: 'zipper',
    label: 'Center-Back Metal Zipper',
    pieceId: targetSeam.a.pieceId,
    sewingId: targetSeam.id,
    edgeIndex: targetSeam.a.edgeIndex,
    tStart: 0.05,
    tEnd: 0.85,
    localX: zStart.x,
    localY: zStart.y,
    localX2: zEnd.x,
    localY2: zEnd.y,
    openRatio: 0,
    finish: 'brass',
    colorHex: '#D4AF37',
    sizeMm: 8
  });
  featDoc = zipAdd.doc;

  const btnAdd = addPattern2DGarmentFeature(featDoc, {
    kind: 'button-row',
    label: 'Horn Buttons',
    pieceId: baseDoc.pieces[0].id,
    edgeIndex: 0,
    tStart: 0.15,
    tEnd: 0.85,
    localX: 8,
    localY: 6,
    localX2: 8,
    localY2: 32,
    count: 4,
    finish: 'horn',
    colorHex: '#8C6239',
    sizeMm: 14
  });
  featDoc = btnAdd.doc;
  assert.equal(featDoc.features?.length, 2);

  // Closed zipper (0% open) vs Open zipper (85% open) must produce measurable 3D seam opening
  const closedCompiled = compilePattern2DDocumentTo3DMesh(featDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  assert.ok(closedCompiled.featureAnchors.length >= 2, 'Expected compiled 3D hardware anchors for zipper + button row');
  assert.ok(
    closedCompiled.sewingPairs.some(p => p.sewingId === targetSeam.id && (p.zipperOpenRatio ?? 0) === 0),
    'Closed zipper should compile zipperOpenRatio=0 on linked seam'
  );

  const openDoc = updatePattern2DGarmentFeature(featDoc, zipAdd.featureId, { openRatio: 0.85 });
  const openCompiled = compilePattern2DDocumentTo3DMesh(openDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  assert.ok(
    openCompiled.sewingPairs.some(p => p.sewingId === targetSeam.id && (p.zipperOpenRatio ?? 0) > 0.8),
    'Open zipper should compile zipperOpenRatio=0.85 onto linked seam pairs'
  );

  const measureSeamGap = (doc: typeof featDoc): number => {
    const kernel = new ClothSimKernel();
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 20, false);
    const pairs = compiled.sewingPairs.filter(p => p.sewingId === targetSeam.id && (p.tAlongSeam ?? 0) <= 0.75);
    const initFrame = kernel.initialize(makeBaseSimConfig(doc, false), []);
    assert.ok((initFrame.featureAnchors?.length ?? 0) >= 2, 'ClothSimKernel should emit featureAnchors for 3D hardware');
    let frame = initFrame;
    for (let i = 0; i < 40; i++) frame = kernel.step(1, 1 / 60) ?? frame;
    let sum = 0;
    for (const p of pairs) {
      sum += Math.hypot(
        frame.positions[p.a * 3] - frame.positions[p.b * 3],
        frame.positions[p.a * 3 + 1] - frame.positions[p.b * 3 + 1],
        frame.positions[p.a * 3 + 2] - frame.positions[p.b * 3 + 2]
      );
    }
    return sum / Math.max(1, pairs.length);
  };

  const closedGap = measureSeamGap(featDoc);
  const openGap = measureSeamGap(openDoc);
  assert.ok(
    openGap > closedGap + 0.002,
    `Expected 85% open zipper seam gap (${(openGap * 100).toFixed(2)}cm) to visibly exceed closed zipper gap (${(closedGap * 100).toFixed(2)}cm)`
  );

  // Delete feature
  const afterDelete = deletePattern2DGarmentFeature(openDoc, btnAdd.featureId);
  assert.equal(afterDelete.features?.length, 1);

  // 3. Verify screenshot geometry fixes: curved cape deltoid shoulder + upward back waistband curve
  const capeDoc = buildTailored2DPatternDocument('couture-cape', SAMPLE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const capeFront = capeDoc.pieces[0];
  assert.ok(
    Object.keys(capeFront.edgeCurves).length >= 2,
    'Couture cape front must have curved outer deltoid shoulder edges (no sharp triangular wing)'
  );
  const wbBack = baseDoc.pieces.find(p => p.arrangementZone === 'waistband-back');
  assert.ok(wbBack && wbBack.edgeCurves[0] && wbBack.edgeCurves[0].cpY < 0, 'Back waistband top edge must contour slightly upward at center-back');
});







