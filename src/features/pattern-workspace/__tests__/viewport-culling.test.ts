/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CadCamera } from '../cad-math';
import type {
  DiagnosticMarkerCluster,
  DiagnosticSeverity,
  ProjectedCanvasDiagnostics,
  ProjectedDiagnosticItem
} from '../spatial-diagnostics';
import {
  computeVisibleWorldRectCm,
  cullProjectedDiagnosticsForViewport,
  isWorldBoundsVisibleInViewport,
  rectsIntersectCm,
  resolveGradedNestLodPolicy
} from '../viewport-culling';

function makeProjectedItem(
  idx: number,
  screenX: number,
  screenY: number,
  severity: DiagnosticSeverity,
  opts: { isSelected?: boolean; isHovered?: boolean; boardBoundsCm?: { minX: number; minY: number; maxX: number; maxY: number } } = {}
): ProjectedDiagnosticItem {
  return {
    resolved: {
      diagnosticKey: `diag-${idx}::#0`,
      occurrenceIndex: 0,
      source: {
        id: `diag-${idx}`,
        code: `CODE-${idx}`,
        severity,
        message: `Synthetic diagnostic ${idx}`,
        diagnosticOrigin: 'c0-validation'
      },
      outcome: 'mapped-point',
      isMapped: true,
      isInconclusive: false,
      pieceId: 'piece-1',
      pieceCode: 'BOD-F',
      resolvedSegments: [],
      missingSecondarySegmentIds: [],
      ambiguousSecondarySegmentIds: [],
      extractedIntervals: [],
      resolutionNote: 'ok'
    },
    boardOffsetCm: { x: 0, y: 0 },
    boardAnchorCm: { x: screenX / 10, y: screenY / 10 },
    screenAnchorPx: { x: screenX, y: screenY },
    boardBoundsCm: opts.boardBoundsCm,
    hiddenHostLayer: null,
    isSelected: Boolean(opts.isSelected),
    isHovered: Boolean(opts.isHovered)
  };
}

function makeDenseProjectedFixture(count: number): ProjectedCanvasDiagnostics {
  const items: ProjectedDiagnosticItem[] = [];
  const clusters: DiagnosticMarkerCluster[] = [];

  for (let i = 0; i < count; i += 1) {
    // Spread items across a 4000×3000 px world so roughly ~1/4 sit in a 1000×700 viewport
    const sx = (i % 25) * 160 - 400;
    const sy = Math.floor(i / 25) * 180 - 200;
    const sev: DiagnosticSeverity =
      i % 20 === 0
        ? 'CRITICAL_BLOCKING'
        : i % 10 === 0
          ? 'ERROR'
          : i % 3 === 0
            ? 'WARNING'
            : 'INFO';
    const item = makeProjectedItem(i, sx, sy, sev);
    items.push(item);
    clusters.push({
      clusterId: `cluster-${i}`,
      members: [item],
      primaryMember: item,
      highestSeverity: sev,
      hasInconclusive: false,
      hasHiddenHostLayer: false,
      containsSelected: false,
      containsHovered: false,
      boardAnchorCm: item.boardAnchorCm,
      screenAnchorPx: item.screenAnchorPx
    });
  }

  return {
    visibleItems: items,
    clusters,
    hiddenByLayerCount: 0,
    hiddenByFilterCount: 0,
    culledOffscreenCount: 0
  };
}

test('WP-B6: Dense 260-marker fixture culls off-screen markers while retaining 100% of visible markers', () => {
  const camera: CadCamera = { zoom: 1.0, panX: 100, panY: 100 };
  const viewport = { width: 1000, height: 700 };
  const dense = makeDenseProjectedFixture(260);

  const result = cullProjectedDiagnosticsForViewport(
    dense,
    camera,
    viewport,
    'svg-y-down',
    80
  );

  assert.equal(result.totalClustersBeforeCull, 260);
  assert.ok(result.culledClustersCount > 100, `Expected significant culling on 260-marker fixture, culled=${result.culledClustersCount}`);
  assert.ok(result.renderedClustersCount < 150);

  // Every cluster strictly inside [0..width, 0..height] MUST be retained
  const renderedIds = new Set(result.projected.clusters.map(c => c.clusterId));
  for (const c of dense.clusters) {
    const strictlyInside =
      c.screenAnchorPx.x >= 0 &&
      c.screenAnchorPx.x <= viewport.width &&
      c.screenAnchorPx.y >= 0 &&
      c.screenAnchorPx.y <= viewport.height;
    if (strictlyInside) {
      assert.ok(renderedIds.has(c.clusterId), `Visible cluster ${c.clusterId} was incorrectly culled!`);
    }
  }
});

test('WP-B6: Selected, hovered, and boundary-critical ERROR/CRITICAL_BLOCKING markers are never dropped', () => {
  const camera: CadCamera = { zoom: 1.0, panX: 0, panY: 0 };
  const viewport = { width: 800, height: 600 };

  const selectedOffscreen = makeProjectedItem(1, -5000, -5000, 'INFO', { isSelected: true });
  const hoveredOffscreen = makeProjectedItem(2, 6000, 6000, 'WARNING', { isHovered: true });
  // Sits at -130px: outside base 96px margin, INSIDE critical 96+64=160px safety margin
  const boundaryCritical = makeProjectedItem(3, -130, 300, 'CRITICAL_BLOCKING');
  const boundaryError = makeProjectedItem(4, 940, 300, 'ERROR');
  const farInfo = makeProjectedItem(5, -300, 300, 'INFO');

  const projected: ProjectedCanvasDiagnostics = {
    visibleItems: [selectedOffscreen, hoveredOffscreen, boundaryCritical, boundaryError, farInfo],
    clusters: [selectedOffscreen, hoveredOffscreen, boundaryCritical, boundaryError, farInfo].map(
      (it, i) => ({
        clusterId: `c-${i + 1}`,
        members: [it],
        primaryMember: it,
        highestSeverity: it.resolved.source.severity,
        hasInconclusive: false,
        hasHiddenHostLayer: false,
        containsSelected: it.isSelected,
        containsHovered: it.isHovered,
        boardAnchorCm: it.boardAnchorCm,
        screenAnchorPx: it.screenAnchorPx
      })
    ),
    hiddenByLayerCount: 0,
    hiddenByFilterCount: 0,
    culledOffscreenCount: 0
  };

  const result = cullProjectedDiagnosticsForViewport(projected, camera, viewport, 'svg-y-down');
  const ids = new Set(result.projected.clusters.map(c => c.clusterId));

  assert.ok(ids.has('c-1'), 'Selected diagnostic must be retained even offscreen');
  assert.ok(ids.has('c-2'), 'Hovered diagnostic must be retained even offscreen');
  assert.ok(ids.has('c-3'), 'Boundary CRITICAL_BLOCKING marker must be retained via safety margin');
  assert.ok(ids.has('c-4'), 'Boundary ERROR marker must be retained via safety margin');
  assert.equal(ids.has('c-5'), false, 'Far offscreen INFO marker should be culled');
  assert.equal(result.criticalRetainedCount, 2);
});

test('WP-B6: Zero-sized unmeasured viewport fails open without hiding diagnostics', () => {
  const camera: CadCamera = { zoom: 1.0, panX: 0, panY: 0 };
  const dense = makeDenseProjectedFixture(40);
  const result = cullProjectedDiagnosticsForViewport(
    dense,
    camera,
    { width: 0, height: 0 },
    'svg-y-down'
  );
  assert.equal(result.renderedClustersCount, 40);
  assert.equal(result.culledClustersCount, 0);
});

test('WP-B6: Visible world rect and graded-nest piece culling respond accurately to pan, zoom, and yAxisDirection', () => {
  const vp = { width: 1200, height: 800 };
  const camNormal: CadCamera = { zoom: 1.0, panX: 100, panY: 100 };
  const camZoomedOut: CadCamera = { zoom: 0.3, panX: 100, panY: 100 };

  const rectNormal = computeVisibleWorldRectCm(camNormal, vp, 'svg-y-down', 80)!;
  const rectZoomedOut = computeVisibleWorldRectCm(camZoomedOut, vp, 'svg-y-down', 80)!;
  const rectYUp = computeVisibleWorldRectCm(camNormal, vp, 'cartesian-y-up', 80)!;

  assert.ok(rectZoomedOut.maxX - rectZoomedOut.minX > rectNormal.maxX - rectNormal.minX);
  assert.ok(rectYUp.minY < rectYUp.maxY);

  // Piece inside viewport vs piece far offscreen
  const pieceBox = { minX: 0, minY: 0, maxX: 25, maxY: 45 };
  assert.equal(isWorldBoundsVisibleInViewport(pieceBox, { x: 10, y: 10 }, rectNormal), true);
  assert.equal(isWorldBoundsVisibleInViewport(pieceBox, { x: 2500, y: 2500 }, rectNormal), false);
  assert.equal(rectsIntersectCm(pieceBox, { minX: 20, minY: 40, maxX: 50, maxY: 60 }), true);
  assert.equal(rectsIntersectCm(pieceBox, { minX: 30, minY: 0, maxX: 50, maxY: 45 }), false);
});

test('WP-B6: Graded nest LOD policy simplifies dense 6-size low-zoom scenes while keeping normal zoom full detail', () => {
  const normal6 = resolveGradedNestLodPolicy(1.0, 6, true);
  assert.equal(normal6.renderSewLines, true);
  assert.equal(normal6.renderCardinalVectorLabels, true);
  assert.equal(normal6.renderLandmarkDots, true);
  assert.equal(normal6.strokeSimplificationActive, false);

  const lowZoom6 = resolveGradedNestLodPolicy(0.25, 6, true);
  assert.equal(lowZoom6.renderSewLines, false);
  assert.equal(lowZoom6.renderCardinalVectorLabels, false);
  assert.equal(lowZoom6.renderLandmarkDots, false);
  assert.equal(lowZoom6.strokeSimplificationActive, true);

  const lowZoom2 = resolveGradedNestLodPolicy(0.25, 2, true);
  assert.equal(lowZoom2.renderSewLines, true);
  assert.equal(lowZoom2.renderLandmarkDots, true);
});
