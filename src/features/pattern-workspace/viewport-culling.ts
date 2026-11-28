/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B6 — Bounded SVG Viewport Culling & Level-of-Detail (LOD) Hardening Engine.
 *
 * Addresses the documented 200-marker SVG rendering ceiling via deterministic,
 * pure-TypeScript frustum culling and bounded LOD helpers without altering
 * diagnostic authority, severity ranking, or visibility semantics.
 *
 * CRITICAL INVARIANTS (WP-B6 §10.4):
 * - No visible diagnostic is ever dropped.
 * - Selected or hovered diagnostics are ALWAYS retained regardless of viewport margin.
 * - Critical `CRITICAL_BLOCKING` and `ERROR` markers receive an expanded safety
 *   margin so boundary-straddling critical markers never falsely disappear.
 * - Deterministic, pure functions with zero DOM/React dependencies.
 */

import {
  BASE_PX_PER_CM,
  CadCamera,
  CadRectCm,
  screenToWorldCm
} from './cad-math';
import type {
  CoordinateYAxisDirection,
  RenderPoint2D
} from './contracts/pattern-render-artifact';
import type {
  DiagnosticMarkerCluster,
  DiagnosticSeverity,
  ProjectedCanvasDiagnostics,
  ProjectedDiagnosticItem
} from './spatial-diagnostics';

export const DEFAULT_CULL_MARGIN_PX = 96;
export const CRITICAL_SEVERITY_EXTRA_MARGIN_PX = 64;
export const DEFAULT_LOW_ZOOM_LOD_THRESHOLD = 0.42;

export interface ViewportSizePx {
  readonly width: number;
  readonly height: number;
}

export interface CulledDiagnosticsResult {
  readonly projected: ProjectedCanvasDiagnostics;
  readonly totalItemsBeforeCull: number;
  readonly renderedItemsCount: number;
  readonly totalClustersBeforeCull: number;
  readonly renderedClustersCount: number;
  readonly culledClustersCount: number;
  readonly criticalRetainedCount: number;
}

export interface GradedNestLodPolicy {
  readonly renderSewLines: boolean;
  readonly renderCardinalVectorLabels: boolean;
  readonly renderLandmarkDots: boolean;
  readonly strokeSimplificationActive: boolean;
}

/**
 * Computes the visible world-space centimeter rectangle corresponding to the
 * current SVG viewport plus a screen-pixel margin.
 */
export function computeVisibleWorldRectCm(
  camera: CadCamera,
  viewport: ViewportSizePx,
  yAxisDirection: CoordinateYAxisDirection,
  marginPx: number = DEFAULT_CULL_MARGIN_PX
): CadRectCm | null {
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    !Number.isFinite(camera.zoom) ||
    camera.zoom <= 0
  ) {
    return null;
  }

  const m = Number.isFinite(marginPx) && marginPx >= 0 ? marginPx : 0;
  const projection = { basePxPerCm: BASE_PX_PER_CM, yAxisDirection };
  const pMin = screenToWorldCm({ x: -m, y: -m }, camera, projection);
  const pMax = screenToWorldCm(
    { x: viewport.width + m, y: viewport.height + m },
    camera,
    projection
  );

  const minX = Math.min(pMin.x, pMax.x);
  const maxX = Math.max(pMin.x, pMax.x);
  const minY = Math.min(pMin.y, pMax.y);
  const maxY = Math.max(pMin.y, pMax.y);

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxY)
  ) {
    return null;
  }

  return { minX, minY, maxX, maxY };
}

export function rectsIntersectCm(a: CadRectCm, b: CadRectCm): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

export function isPointInScreenViewportPx(
  pt: RenderPoint2D,
  viewport: ViewportSizePx,
  marginPx: number
): boolean {
  if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  return (
    pt.x >= -marginPx &&
    pt.x <= viewport.width + marginPx &&
    pt.y >= -marginPx &&
    pt.y <= viewport.height + marginPx
  );
}

function isCriticalSeverity(severity: DiagnosticSeverity): boolean {
  return severity === 'CRITICAL_BLOCKING' || severity === 'ERROR';
}

function isProjectedItemVisibleInViewport(
  item: ProjectedDiagnosticItem,
  viewport: ViewportSizePx,
  worldRect: CadRectCm | null,
  baseMarginPx: number
): boolean {
  if (item.isSelected || item.isHovered) return true;
  const margin = isCriticalSeverity(item.resolved.source.severity)
    ? baseMarginPx + CRITICAL_SEVERITY_EXTRA_MARGIN_PX
    : baseMarginPx;

  if (isPointInScreenViewportPx(item.screenAnchorPx, viewport, margin)) {
    return true;
  }
  if (worldRect && item.boardBoundsCm && rectsIntersectCm(item.boardBoundsCm, worldRect)) {
    return true;
  }
  return false;
}

function isClusterVisibleInViewport(
  cluster: DiagnosticMarkerCluster,
  viewport: ViewportSizePx,
  baseMarginPx: number
): boolean {
  if (cluster.containsSelected || cluster.containsHovered) return true;
  const margin = isCriticalSeverity(cluster.highestSeverity)
    ? baseMarginPx + CRITICAL_SEVERITY_EXTRA_MARGIN_PX
    : baseMarginPx;
  return isPointInScreenViewportPx(cluster.screenAnchorPx, viewport, margin);
}

/**
 * Applies bounded viewport frustum culling to projected diagnostics while
 * preserving selected, hovered, and boundary-critical markers.
 *
 * When viewport dimensions are invalid (0×0 during initial mount), fails open
 * by returning the unculled projection so visible diagnostics are never lost.
 */
export function cullProjectedDiagnosticsForViewport(
  projected: ProjectedCanvasDiagnostics,
  camera: CadCamera,
  viewport: ViewportSizePx,
  yAxisDirection: CoordinateYAxisDirection,
  marginPx: number = DEFAULT_CULL_MARGIN_PX
): CulledDiagnosticsResult {
  const totalItemsBeforeCull = projected.visibleItems.length;
  const totalClustersBeforeCull = projected.clusters.length;

  const worldRect = computeVisibleWorldRectCm(camera, viewport, yAxisDirection, marginPx);
  if (!worldRect) {
    const criticalRetainedCount = projected.clusters.filter(c =>
      isCriticalSeverity(c.highestSeverity)
    ).length;
    return {
      projected,
      totalItemsBeforeCull,
      renderedItemsCount: totalItemsBeforeCull,
      totalClustersBeforeCull,
      renderedClustersCount: totalClustersBeforeCull,
      culledClustersCount: 0,
      criticalRetainedCount
    };
  }

  const visibleItems = projected.visibleItems.filter(item =>
    isProjectedItemVisibleInViewport(item, viewport, worldRect, marginPx)
  );
  const clusters = projected.clusters.filter(cluster =>
    isClusterVisibleInViewport(cluster, viewport, marginPx)
  );
  const criticalRetainedCount = clusters.filter(c =>
    isCriticalSeverity(c.highestSeverity)
  ).length;
  const newlyCulledItems = totalItemsBeforeCull - visibleItems.length;

  return {
    projected: {
      ...projected,
      visibleItems,
      clusters,
      culledOffscreenCount: projected.culledOffscreenCount + newlyCulledItems
    },
    totalItemsBeforeCull,
    renderedItemsCount: visibleItems.length,
    totalClustersBeforeCull,
    renderedClustersCount: clusters.length,
    culledClustersCount: totalClustersBeforeCull - clusters.length,
    criticalRetainedCount
  };
}

/**
 * Evaluates bounding-box visibility for a graded-nest piece slot in world cm.
 */
export function isWorldBoundsVisibleInViewport(
  boundsCm: CadRectCm,
  offsetCm: RenderPoint2D,
  visibleWorldRect: CadRectCm | null
): boolean {
  if (!visibleWorldRect) return true;
  const shifted: CadRectCm = {
    minX: boundsCm.minX + offsetCm.x,
    minY: boundsCm.minY + offsetCm.y,
    maxX: boundsCm.maxX + offsetCm.x,
    maxY: boundsCm.maxY + offsetCm.y
  };
  return rectsIntersectCm(shifted, visibleWorldRect);
}

/**
 * Deterministic LOD policy for dense multi-size graded nest scenes so low-zoom
 * overviews stay crisp without creating excessive SVG label/dot DOM nodes.
 */
export function resolveGradedNestLodPolicy(
  zoom: number,
  visibleSizeCount: number,
  showSewLinesRequested: boolean
): GradedNestLodPolicy {
  const isVeryLowZoom = Number.isFinite(zoom) && zoom < DEFAULT_LOW_ZOOM_LOD_THRESHOLD;
  const isDenseScene = visibleSizeCount >= 5;
  return {
    renderSewLines: showSewLinesRequested && !(isVeryLowZoom && isDenseScene),
    renderCardinalVectorLabels: !isVeryLowZoom,
    renderLandmarkDots: !isVeryLowZoom || visibleSizeCount <= 3,
    strokeSimplificationActive: isVeryLowZoom && isDenseScene
  };
}
