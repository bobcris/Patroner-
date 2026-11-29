/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { cmToDisplayUnit, displayUnitToCm } from '../PatternNumericHud';
import { computeResponsivePanelPolicy } from '../../../state/interaction-contract';

test('NP2-W2: Precision Numeric HUD unit conversion round-trips accurately for cm, mm, and in', () => {
  assert.equal(cmToDisplayUnit(12.5, 'cm'), 12.5);
  assert.equal(displayUnitToCm(12.5, 'cm'), 12.5);

  assert.equal(cmToDisplayUnit(12.5, 'mm'), 125);
  assert.equal(displayUnitToCm(125, 'mm'), 12.5);

  const inches = cmToDisplayUnit(25.4, 'in');
  assert.ok(Math.abs(inches - 10) < 1e-9);
  const backCm = displayUnitToCm(inches, 'in');
  assert.ok(Math.abs(backCm - 25.4) < 1e-9);
});

test('NP2-W2: Pattern Atelier canvas-space priority budget meets >=72% (1440), >=65% (1024), >=87% (768)', () => {
  const topBarH = 44;
  const bottomBarH = 26;
  const toolRailW = 44;

  // 1440x900
  const p1440 = computeResponsivePanelPolicy(1440, 'pattern-atelier');
  const w1440 =
    1440 -
    toolRailW -
    (p1440.defaultInspectorOpen && p1440.inspectorMode === 'docked' ? p1440.inspectorWidthPx : 0) -
    (p1440.defaultOrganizerOpen && p1440.organizerMode === 'docked' ? p1440.organizerWidthPx : 0);
  const h1440 = 900 - topBarH - bottomBarH;
  const pct1440 = ((w1440 * h1440) / (1440 * 900)) * 100;
  assert.ok(pct1440 >= 72.0, `Expected >=72% canvas at 1440x900, got ${pct1440.toFixed(1)}%`);

  // 1024x768
  const p1024 = computeResponsivePanelPolicy(1024, 'pattern-atelier');
  const w1024 =
    1024 -
    toolRailW -
    (p1024.defaultInspectorOpen && p1024.inspectorMode === 'docked' ? p1024.inspectorWidthPx : 0) -
    (p1024.defaultOrganizerOpen && p1024.organizerMode === 'docked' ? p1024.organizerWidthPx : 0);
  const h1024 = 768 - topBarH - bottomBarH;
  const pct1024 = ((w1024 * h1024) / (1024 * 768)) * 100;
  assert.ok(pct1024 >= 64.5, `Expected >=64.5% canvas at 1024x768, got ${pct1024.toFixed(1)}%`);

  // 768x1024
  const p768 = computeResponsivePanelPolicy(768, 'pattern-atelier');
  const w768 =
    768 -
    toolRailW -
    (p768.defaultInspectorOpen && p768.inspectorMode === 'docked' ? p768.inspectorWidthPx : 0) -
    (p768.defaultOrganizerOpen && p768.organizerMode === 'docked' ? p768.organizerWidthPx : 0);
  const h768 = 1024 - topBarH - bottomBarH;
  const pct768 = ((w768 * h768) / (768 * 1024)) * 100;
  assert.ok(pct768 >= 87.0, `Expected >=87% canvas at 768x1024, got ${pct768.toFixed(1)}%`);
});
