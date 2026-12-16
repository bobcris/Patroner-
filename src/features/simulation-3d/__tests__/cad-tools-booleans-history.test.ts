/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTailored2DPatternDocument,
  computePolygonAreaCm2,
  getPieceLocalBoundsCm,
  samplePieceContourLocal
} from '../runtime/pattern-2d-cad-engine';
import {
  PATTERN_2D_FORM_LIST,
  addPattern2DFormPiece,
  addPattern2DInternalLine,
  applyBooleanOperationToPatternDoc,
  canRedoHistory,
  canUndoHistory,
  computePolygonBoolean2D,
  createHistoryState,
  deletePattern2DInternalLine,
  pushHistoryState,
  redoHistoryState,
  replacePresentHistoryState,
  rotatePattern2DPiece,
  scalePattern2DPiece,
  translatePattern2DPiece,
  undoHistoryState,
  updatePattern2DInternalLine,
  updatePattern2DPieceTransform3D
} from '../runtime/pattern-2d-booleans';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { DEFAULT_GARMENT_CONSTRUCTION } from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const TEST_MEAS: BodyMeasurements = {
  unit: 'cm',
  bust: 88,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  waistToHip: 21,
  skirtLength: 62
};

describe('Parametric 2D/3D Forms', () => {
  it('generates all 8 parametric forms with positive area and clean 3D mesh compilation', () => {
    const baseDoc = buildTailored2DPatternDocument('midi-skirt', TEST_MEAS, DEFAULT_GARMENT_CONSTRUCTION);
    for (const spec of PATTERN_2D_FORM_LIST) {
      const { doc, pieceId } = addPattern2DFormPiece(baseDoc, spec.id);
      assert.equal(doc.pieces.length, baseDoc.pieces.length + 1);
      const created = doc.pieces.find(p => p.id === pieceId);
      assert.ok(created, `Form ${spec.id} should exist`);
      const area = computePolygonAreaCm2(samplePieceContourLocal(created, 8));
      assert.ok(area > 50, `Form ${spec.id} area (${area.toFixed(1)} cm²) should be > 50 cm²`);

      const mesh = compilePattern2DDocumentTo3DMesh(doc, null, TEST_MEAS, 20, false);
      assert.ok(mesh.panels.some(p => p.pieceId === pieceId), `Form ${spec.id} should compile to a 3D panel`);
      assert.ok(mesh.vertexCount > 0 && mesh.indices.length > 0);
    }
  });
});

describe('2D & 3D Move / Scale / Rotate Transforms', () => {
  it('moves, scales, and rotates a piece while preserving area invariants and transforming internal lines', () => {
    const base = buildTailored2DPatternDocument('midi-skirt', TEST_MEAS, DEFAULT_GARMENT_CONSTRUCTION);
    const { doc: withForm, pieceId } = addPattern2DFormPiece(base, 'rectangle', {
      boardX: 0,
      boardY: 0,
      widthCm: 20,
      heightCm: 10
    });
    const { doc: withLine, lineId } = addPattern2DInternalLine(withForm, {
      pieceId,
      kind: 'fold',
      x1: -5,
      y1: 0,
      x2: 5,
      y2: 0,
      foldAngleDeg: 60,
      foldStrength: 85
    });

    const p0 = withLine.pieces.find(p => p.id === pieceId)!;
    const area0 = computePolygonAreaCm2(samplePieceContourLocal(p0, 4));
    assert.ok(Math.abs(area0 - 200) < 0.5, `Initial rect area should be 200 cm², got ${area0}`);

    // Translate
    const moved = translatePattern2DPiece(withLine, pieceId, 12.5, -7.5);
    const pMoved = moved.pieces.find(p => p.id === pieceId)!;
    assert.equal(pMoved.boardX, 12.5);
    assert.equal(pMoved.boardY, -7.5);

    // Scale 1.5x X, 2.0x Y => area should be 3x = 600 cm²
    const scaled = scalePattern2DPiece(moved, pieceId, 1.5, 2.0);
    const pScaled = scaled.pieces.find(p => p.id === pieceId)!;
    const areaScaled = computePolygonAreaCm2(samplePieceContourLocal(pScaled, 4));
    assert.ok(Math.abs(areaScaled - 600) < 1.0, `Scaled area should be 600 cm², got ${areaScaled}`);
    const scaledLine = scaled.internalLines!.find(l => l.id === lineId)!;
    assert.ok(Math.abs((scaledLine.x2 - scaledLine.x1) - 15) < 0.1, 'Internal line X span should scale by 1.5x');

    // Rotate 90° => area preserved (600 cm²), width/height swapped
    const rotated = rotatePattern2DPiece(scaled, pieceId, 90);
    const pRot = rotated.pieces.find(p => p.id === pieceId)!;
    const areaRot = computePolygonAreaCm2(samplePieceContourLocal(pRot, 4));
    assert.ok(Math.abs(areaRot - 600) < 1.0, `Rotated area should remain 600 cm², got ${areaRot}`);
    const boundsRot = getPieceLocalBoundsCm(pRot);
    assert.ok(Math.abs(boundsRot.width - 20) < 0.2, `Rotated width should be 20 cm, got ${boundsRot.width}`);
    assert.ok(Math.abs(boundsRot.height - 30) < 0.2, `Rotated height should be 30 cm, got ${boundsRot.height}`);

    // 3D Transform compilation shifts 3D centroid accurately
    const meshBefore = compilePattern2DDocumentTo3DMesh(rotated, null, TEST_MEAS, 20, false);
    const panelBefore = meshBefore.panels.find(p => p.pieceId === pieceId)!;
    let avgYBefore = 0;
    for (let v = panelBefore.vertexStart; v < panelBefore.vertexStart + panelBefore.vertexCount; v++) {
      avgYBefore += meshBefore.positions[v * 3 + 1];
    }
    avgYBefore /= panelBefore.vertexCount;

    const shifted3D = updatePattern2DPieceTransform3D(rotated, pieceId, { offsetY: 0.15, rotYDeg: 25 });
    const meshAfter = compilePattern2DDocumentTo3DMesh(shifted3D, null, TEST_MEAS, 20, false);
    const panelAfter = meshAfter.panels.find(p => p.pieceId === pieceId)!;
    let avgYAfter = 0;
    for (let v = panelAfter.vertexStart; v < panelAfter.vertexStart + panelAfter.vertexCount; v++) {
      avgYAfter += meshAfter.positions[v * 3 + 1];
    }
    avgYAfter /= panelAfter.vertexCount;
    assert.ok(Math.abs((avgYAfter - avgYBefore) - 0.15) < 0.01, `3D offsetY should shift mesh by +0.15m`);
  });
});

describe('2D Polygon Booleans (Union, Subtract, Intersect)', () => {
  it('computes exact Union, Intersect, and Subtract areas on overlapping rectangles', () => {
    // A: [0..20] x [0..20] (area 400)
    // B: [10..30] x [0..20] (area 400)
    // Overlap: [10..20] x [0..20] (area 200)
    const polyA = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 }
    ];
    const polyB = [
      { x: 10, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 20 },
      { x: 10, y: 20 }
    ];

    const unionLoops = computePolygonBoolean2D(polyA, polyB, 'union');
    assert.equal(unionLoops.length, 1);
    const unionArea = computePolygonAreaCm2(unionLoops[0]);
    assert.ok(Math.abs(unionArea - 600) < 1.0, `Union area should be 600, got ${unionArea}`);

    const intersectLoops = computePolygonBoolean2D(polyA, polyB, 'intersect');
    assert.equal(intersectLoops.length, 1);
    const intersectArea = computePolygonAreaCm2(intersectLoops[0]);
    assert.ok(Math.abs(intersectArea - 200) < 1.0, `Intersect area should be 200, got ${intersectArea}`);

    const subLoops = computePolygonBoolean2D(polyA, polyB, 'subtract');
    assert.equal(subLoops.length, 1);
    const subArea = computePolygonAreaCm2(subLoops[0]);
    assert.ok(Math.abs(subArea - 200) < 1.0, `Subtract area should be 200, got ${subArea}`);
  });

  it('applies Boolean Union & Subtract inside Pattern2DDocument and compiles cleanly to 3D', () => {
    const base = buildTailored2DPatternDocument('midi-skirt', TEST_MEAS, DEFAULT_GARMENT_CONSTRUCTION);
    const r1 = addPattern2DFormPiece(base, 'rectangle', { boardX: 100, boardY: 0, widthCm: 24, heightCm: 24 });
    const r2 = addPattern2DFormPiece(r1.doc, 'circle', { boardX: 110, boardY: 0, widthCm: 18, heightCm: 18 });

    const subRes = applyBooleanOperationToPatternDoc(r2.doc, r1.pieceId, r2.pieceId, 'subtract');
    assert.equal(subRes.ok, true, subRes.reason);
    assert.ok(subRes.resultPieceId);
    assert.equal(subRes.doc.pieces.length, base.pieces.length + 1);

    const mesh = compilePattern2DDocumentTo3DMesh(subRes.doc, null, TEST_MEAS, 20, false);
    assert.ok(mesh.panels.some(p => p.pieceId === subRes.resultPieceId));
    assert.ok(mesh.indices.length > 0);
  });
});

describe('Internal Fold & Stitch Lines', () => {
  it('compiles internal fold lines into dihedral crease constraints and 3D anchors', () => {
    const base = buildTailored2DPatternDocument('midi-skirt', TEST_MEAS, DEFAULT_GARMENT_CONSTRUCTION);
    const firstPiece = base.pieces[0];
    const b = getPieceLocalBoundsCm(firstPiece);
    const midY = (b.minY + b.maxY) * 0.5;

    const { doc: withFold, lineId: foldId } = addPattern2DInternalLine(base, {
      pieceId: firstPiece.id,
      kind: 'fold',
      x1: b.minX + 2,
      y1: midY,
      x2: b.maxX - 2,
      y2: midY,
      foldAngleDeg: 35,
      foldStrength: 90
    });
    const { doc: withBoth, lineId: stitchId } = addPattern2DInternalLine(withFold, {
      pieceId: firstPiece.id,
      kind: 'stitch',
      x1: b.minX + 3,
      y1: midY + 4,
      x2: b.maxX - 3,
      y2: midY + 4,
      stitchStyle: 'double-needle',
      colorHex: '#C2593F'
    });

    const mesh = compilePattern2DDocumentTo3DMesh(withBoth, null, TEST_MEAS, 20, false);
    const foldAnchor = mesh.featureAnchors.find(a => a.id === foldId);
    const stitchAnchor = mesh.featureAnchors.find(a => a.id === stitchId);
    assert.ok(foldAnchor && foldAnchor.kind === 'fold-line' && foldAnchor.vertexIndices.length >= 2);
    assert.ok(stitchAnchor && stitchAnchor.kind === 'stitch-line' && stitchAnchor.vertexIndices.length >= 2);

    const creasedDihedrals = mesh.dihedrals.filter(
      d => d.restAngleRad !== undefined && Math.abs(d.restAngleRad) > 0.1
    );
    assert.ok(creasedDihedrals.length > 0, 'Internal fold line should generate real dihedral crease angles');

    const updated = updatePattern2DInternalLine(withBoth, foldId, { foldAngleDeg: 90 });
    assert.equal(updated.internalLines!.find(l => l.id === foldId)!.foldAngleDeg, 90);
    const deleted = deletePattern2DInternalLine(updated, stitchId);
    assert.equal(deleted.internalLines!.length, 1);
  });
});

describe('Immutable Undo / Redo History Stack', () => {
  it('supports push, undo, redo, branch truncation, and live drag coalescing', () => {
    let hist = createHistoryState(1, 'Initial');
    assert.equal(canUndoHistory(hist), false);
    assert.equal(canRedoHistory(hist), false);

    hist = pushHistoryState(hist, 2, 'Add Form');
    hist = pushHistoryState(hist, 3, 'Scale Form');
    assert.equal(hist.present.state, 3);
    assert.equal(canUndoHistory(hist), true);
    assert.equal(canRedoHistory(hist), false);

    hist = undoHistoryState(hist);
    assert.equal(hist.present.state, 2);
    assert.equal(canRedoHistory(hist), true);

    hist = redoHistoryState(hist);
    assert.equal(hist.present.state, 3);
    assert.equal(canRedoHistory(hist), false);

    // Undo and push new branch -> clears redo stack
    hist = undoHistoryState(hist);
    hist = pushHistoryState(hist, 99, 'Boolean Subtract');
    assert.equal(hist.present.state, 99);
    assert.equal(canRedoHistory(hist), false);

    // Replace present during live drag without inflating past
    const pastLen = hist.past.length;
    hist = replacePresentHistoryState(hist, 100);
    assert.equal(hist.past.length, pastLen);
    assert.equal(hist.present.state, 100);
  });
});
