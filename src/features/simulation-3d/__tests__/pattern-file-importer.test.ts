/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSewImportedFrontBack,
  createSampleSvgPattern,
  detectPatternFileFormat,
  exportPattern2DToSvg,
  importPatternFile
} from '../runtime/pattern-file-importer';
import {
  buildTailored2DPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { DEFAULT_GARMENT_CONSTRUCTION } from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const SAMPLE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  bust: 90,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  waistToHip: 21,
  skirtLength: 62
};

test('SVG importer parses sample bodice, Bezier paths, polygons, rects, transforms, and physical units', () => {
  const sampleSvg = createSampleSvgPattern();
  assert.equal(detectPatternFileFormat('bodice.svg', sampleSvg), 'svg');

  const res = importPatternFile('bodice.svg', sampleSvg);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'svg');
  assert.equal(res.detectedUnit, 'cm');
  assert.ok(res.document);
  assert.equal(res.document.pieces.length, 2);
  assert.equal(res.pieceSummaries[0].name, 'Front Bodice');
  assert.equal(res.pieceSummaries[1].name, 'Back Bodice');
  assert.equal(res.pieceSummaries[0].arrangementZone, 'bodice-front');
  assert.equal(res.pieceSummaries[1].arrangementZone, 'bodice-back');
  assert.ok(res.pieceSummaries[0].widthCm > 35 && res.pieceSummaries[0].heightCm > 50);

  // Auto-sew + compile imported SVG directly into a valid 3D mesh
  const sewnDoc = autoSewImportedFrontBack(res.document);
  assert.equal(sewnDoc.sewingLines.length, 2);
  const compiled = compilePattern2DDocumentTo3DMesh(sewnDoc, null, SAMPLE_MEASUREMENTS, 20, false);
  assert.ok(compiled.vertexCount > 60 && compiled.sewingPairs.length >= 4);

  // Polygon + Rect + cubic Bezier + translate/scale transform
  const multiSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="100cm" height="100cm" viewBox="0 0 100 100">
    <rect id="waistband-front" x="5" y="5" width="36" height="6" />
    <polygon id="skirt-front" points="5,15 41,15 48,75 2,75" transform="translate(2, 3)" />
    <path id="sleeve-left" d="M 55 10 C 62 2 76 2 83 10 L 80 42 L 58 42 Z" />
  </svg>`;
  const multiRes = importPatternFile('multi.svg', multiSvg);
  assert.equal(multiRes.ok, true);
  assert.equal(multiRes.document?.pieces.length, 3);
  assert.equal(multiRes.pieceSummaries[0].arrangementZone, 'waistband-front');
  assert.equal(multiRes.pieceSummaries[1].arrangementZone, 'skirt-front');
  assert.equal(multiRes.pieceSummaries[2].arrangementZone, 'sleeve-left');
});

test('DXF / ASTM-AAMA importer parses LWPOLYLINE, chained LINE loops, and $INSUNITS mm->cm scaling', () => {
  const dxf = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '4', // millimeters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    '0', 'LWPOLYLINE',
    '8', 'FRONT_BODICE',
    '10', '0', '20', '0',
    '10', '420', '20', '0',
    '10', '420', '20', '560',
    '10', '0', '20', '560',
    '0', 'LINE', '8', 'BACK_SKIRT', '10', '500', '20', '0', '11', '900', '21', '0',
    '0', 'LINE', '8', 'BACK_SKIRT', '10', '900', '20', '0', '11', '920', '21', '600',
    '0', 'LINE', '8', 'BACK_SKIRT', '10', '920', '20', '600', '11', '480', '21', '600',
    '0', 'LINE', '8', 'BACK_SKIRT', '10', '480', '20', '600', '11', '500', '21', '0',
    '0', 'ENDSEC',
    '0', 'EOF'
  ].join('\n');

  assert.equal(detectPatternFileFormat('block.dxf', dxf), 'dxf');
  const res = importPatternFile('block.dxf', dxf);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'dxf');
  assert.equal(res.detectedUnit, 'mm');
  assert.equal(res.document?.pieces.length, 2);
  assert.ok(
    Math.abs(res.pieceSummaries[0].widthCm - 42) < 0.5 &&
      Math.abs(res.pieceSummaries[0].heightCm - 56) < 0.5,
    `Expected 42x56cm after mm->cm conversion, got ${res.pieceSummaries[0].widthCm}x${res.pieceSummaries[0].heightCm}`
  );
  assert.equal(res.pieceSummaries[1].arrangementZone, 'skirt-back');
});

test('OBJ importer extracts grouped 2D panels with automatic meter-to-cm conversion', () => {
  const obj = [
    'o Front_Panel',
    'v 0.00 0.00 0.00',
    'v 0.40 0.00 0.00',
    'v 0.40 0.55 0.00',
    'v 0.00 0.55 0.00',
    'f 1 2 3 4',
    'o Back_Panel',
    'v 0.50 0.00 0.00',
    'v 0.90 0.00 0.00',
    'v 0.90 0.55 0.00',
    'v 0.50 0.55 0.00',
    'f 5 6 7 8'
  ].join('\n');

  assert.equal(detectPatternFileFormat('garment.obj', obj), 'obj');
  const res = importPatternFile('garment.obj', obj);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'obj');
  assert.equal(res.document?.pieces.length, 2);
  assert.ok(
    Math.abs(res.pieceSummaries[0].widthCm - 40) < 0.5 &&
      Math.abs(res.pieceSummaries[0].heightCm - 55) < 0.5,
    `Expected 40x55cm panel from 0.40x0.55m OBJ, got ${res.pieceSummaries[0].widthCm}x${res.pieceSummaries[0].heightCm}`
  );
});

test('JSON round-trip and calibrated SVG export->re-import preserve pattern pieces cleanly', () => {
  const original = buildTailored2DPatternDocument(
    'midi-skirt',
    SAMPLE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  // JSON round-trip preserves pieces, sewing lines, and archetype
  const jsonText = JSON.stringify(original);
  const jsonRes = importPatternFile('midi-skirt.json', jsonText);
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.format, 'json');
  assert.equal(jsonRes.document?.pieces.length, original.pieces.length);
  assert.equal(jsonRes.document?.sewingLines.length, original.sewingLines.length);

  // SVG export -> re-import preserves every panel at 1:1 physical cm scale
  const exportedSvg = exportPattern2DToSvg(original);
  assert.ok(exportedSvg.includes('cm"'));
  const reimported = importPatternFile('exported.svg', exportedSvg);
  assert.equal(reimported.ok, true);
  assert.equal(reimported.detectedUnit, 'cm');
  assert.equal(reimported.document?.pieces.length, original.pieces.length);
});
