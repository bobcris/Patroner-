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
  EDGE_FINISH_PRESETS,
  SEAM_TYPE_SPECS,
  addPattern2DSewingLine,
  applyPattern2DEdgeFinishPreset,
  autoApplyContactEdgeFinishes,
  buildTailored2DPatternDocument,
  clearAllPattern2DSewingLines,
  computeEdgeArcLengthCm,
  createPattern2DPolygonPiece,
  createPattern2DRectanglePiece,
  deletePattern2DSewingLine,
  deleteVertexFromPattern2DPiece,
  duplicatePattern2DPiece,
  evaluateEdgePointBoard,
  findEdgeParameterForArcLengthCm,
  flipAllPattern2DNormals,
  flipPattern2DPieceNormal,
  hitTestPattern2DEdge,
  hitTestPattern2DFace,
  hitTestPattern2DSewing,
  hitTestPattern2DVertex,
  insertVertexOnPattern2DEdge,
  movePattern2DEdge,
  movePattern2DPieceOnBoard,
  movePattern2DVertex,
  setPattern2DEdgeCurveControl,
  updateAllPattern2DSewingStrength,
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
    maxWeakShoulderGap > maxStrongShoulderGap + 0.004,
    `Weak seams (${(maxWeakShoulderGap * 100).toFixed(2)}cm) should separate more than 98% seams (${(maxStrongShoulderGap * 100).toFixed(2)}cm)`
  );

  // 3. Verify all 7 seam types exist and elastic-gather contracts seam-adjacent springs vs standard
  assert.equal(Object.keys(SEAM_TYPE_SPECS).length, 7);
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
  assert.equal(Object.keys(EDGE_FINISH_PRESETS).length, 9);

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



