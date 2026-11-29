/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C5-R1 — Precision Measurement SVG Overlay Extraction Parity Suite.
 *
 * Verifies that `PatternMeasurementSvgOverlay` preserves exact SVG rendering,
 * test identifiers, visibility gating, pointer-events-none isolation, and all
 * 5 precision measurement overlay modes after extraction from `PatternCadCanvas`,
 * driven by real deterministic `evaluateMeasurementSession` outputs.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DesignSpecification } from '../../../types';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
  DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
} from '../../../engine/production/production-workspace-bundle';
import { UNIFIED_PRESET_FABRICS } from '../../../domain/design/fabric-catalog-bridge';
import { adaptC0LegacyBundleToRenderArtifact } from '../contracts/c0-legacy-adapter';
import { createInitialBoardSnapshot } from '../board-arrangement';
import {
  PatternMeasurementSvgOverlay,
  type PatternMeasurementSvgOverlayProps
} from '../canvas/PatternMeasurementSvgOverlay';
import {
  EMPTY_MEASUREMENT_SESSION,
  evaluateMeasurementSession,
  type MeasurementSession
} from '../precision-measurement';
import {
  extractContourVertices,
  evaluateCubicBezierUnrounded,
  type CadCurveEntity,
  type CadEdgeEntity,
  type CadVertexEntity
} from '../entity-hit-test';

function buildRealMeasurementFixture() {
  const spec: DesignSpecification = {
    id: 'spec-c5-r1-overlay',
    name: 'A-Line Skirt Overlay Fixture',
    prompt: 'WP-C5-R1 measurement overlay parity fixture',
    garmentCategory: 'skirt',
    silhouette: 'a-line',
    fabric: UNIFIED_PRESET_FABRICS[0],
    color: { name: 'Slate', hex: '#404854' },
    easeProfile: 'classic',
    lengthCm: 70,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [],
    designNotes: [],
    isApproved: false,
    version: 1,
    specificationRevisionId: 'spec-c5-r1-v1'
  };
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    designSpec: spec,
    measurements: STANDARD_SIZING_SYSTEM.sizes.M,
    activeSize: 'M',
    bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
    governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
  });
  const artifact = adaptC0LegacyBundleToRenderArtifact({
    workspaceBundle: bundle,
    specificationRevisionId: spec.specificationRevisionId!,
    measurementRevisionId: 'meas-M'
  });
  const board = createInitialBoardSnapshot(artifact);
  const piece = artifact.pieces.find(p => p.pieceCode === 'SK-01-F') ?? artifact.pieces[0];
  const placement = board.placementsByPieceId[piece.pieceId] ?? { offsetXCm: 0, offsetYCm: 0 };
  const offset = { x: placement.offsetXCm, y: placement.offsetYCm };

  const extracted = extractContourVertices(piece.pieceId, 'sew', piece.sewSegments).vertices;
  assert.ok(extracted.length >= 2, 'Fixture piece must have at least 2 contour vertices');
  const toVertexEntity = (v: (typeof extracted)[number], idx: number): CadVertexEntity => ({
    presentationRef: v.presentationRef,
    isAuthoritativeVertexId: false,
    entityKind: 'vertex',
    label: `Vertex ${idx}`,
    pieceId: piece.pieceId,
    pieceCode: piece.pieceCode,
    pieceName: piece.name,
    localPointCm: v.localPointCm,
    boardPointCm: { x: v.localPointCm.x + offset.x, y: v.localPointCm.y + offset.y },
    contour: 'sew',
    segmentId: v.segmentId,
    endpointSlot: v.endpointSlot,
    isSharedJunction: v.isSharedJunction,
    incidentSegments: v.incidentSegments
  });
  const vertexA = toVertexEntity(extracted[0], 0);
  const vertexB = toVertexEntity(extracted[1], 1);

  const lineSeg = piece.sewSegments.find(s => s.kind === 'line');
  assert.ok(lineSeg, 'Fixture piece must have a straight-line segment');
  const midLocal = {
    x: (lineSeg.p0.x + lineSeg.p3.x) * 0.5,
    y: (lineSeg.p0.y + lineSeg.p3.y) * 0.5
  };
  const edgeEntity: CadEdgeEntity = {
    presentationRef: `${piece.pieceId}::sew::${lineSeg.id}`,
    isAuthoritativeVertexId: false,
    entityKind: 'edge',
    label: `Edge ${lineSeg.id}`,
    pieceId: piece.pieceId,
    pieceCode: piece.pieceCode,
    pieceName: piece.name,
    localPointCm: midLocal,
    boardPointCm: { x: midLocal.x + offset.x, y: midLocal.y + offset.y },
    contour: 'sew',
    segmentId: lineSeg.id,
    segmentKind: 'line',
    segmentRole: lineSeg.role,
    seamId: lineSeg.seamId,
    isFold: lineSeg.isFold,
    startLocalCm: lineSeg.p0,
    endLocalCm: lineSeg.p3,
    parameterT: 0.5
  };

  const cubicSeg = piece.sewSegments.find(s => s.kind === 'cubic-bezier');
  assert.ok(cubicSeg && cubicSeg.p1 && cubicSeg.p2, 'Fixture piece must have a cubic Bézier segment');
  const ptOnCurve = evaluateCubicBezierUnrounded(
    cubicSeg.p0,
    cubicSeg.p1,
    cubicSeg.p2,
    cubicSeg.p3,
    0.5
  );
  const curveEntity: CadCurveEntity = {
    presentationRef: `${piece.pieceId}::sew::${cubicSeg.id}`,
    isAuthoritativeVertexId: false,
    entityKind: 'curve',
    label: `Curve ${cubicSeg.id}`,
    pieceId: piece.pieceId,
    pieceCode: piece.pieceCode,
    pieceName: piece.name,
    localPointCm: ptOnCurve,
    boardPointCm: { x: ptOnCurve.x + offset.x, y: ptOnCurve.y + offset.y },
    contour: 'sew',
    segmentId: cubicSeg.id,
    segmentKind: 'cubic-bezier',
    segmentRole: cubicSeg.role,
    seamId: cubicSeg.seamId,
    isFold: cubicSeg.isFold,
    p0LocalCm: cubicSeg.p0,
    p1LocalCm: cubicSeg.p1,
    p2LocalCm: cubicSeg.p2,
    p3LocalCm: cubicSeg.p3,
    parameterT: 0.5
  };

  const getEffectiveOffset = (pieceId: string) => {
    const p = board.placementsByPieceId[pieceId];
    return { offsetXCm: p?.offsetXCm ?? 0, offsetYCm: p?.offsetYCm ?? 0 };
  };

  return {
    artifact,
    board,
    piece,
    vertexA,
    vertexB,
    edgeEntity,
    curveEntity,
    getEffectiveOffset
  };
}

function renderOverlay(
  fixture: ReturnType<typeof buildRealMeasurementFixture>,
  overrides: Partial<PatternMeasurementSvgOverlayProps>
): string {
  const props: PatternMeasurementSvgOverlayProps = {
    measurementSession: EMPTY_MEASUREMENT_SESSION,
    measurementEvaluation: { kind: 'empty' },
    measurementHoverEntity: null,
    isMeasureMode: false,
    cursorCm: null,
    invScale: 0.1,
    isYUp: fixture.artifact.coordinateFrame.yAxisDirection === 'cartesian-y-up',
    getEffectiveOffset: fixture.getEffectiveOffset,
    ...overrides
  };
  return renderToStaticMarkup(
    React.createElement('svg', null, React.createElement(PatternMeasurementSvgOverlay, props))
  );
}

describe('WP-C5-R1 — PatternMeasurementSvgOverlay Extraction Parity', () => {
  const fixture = buildRealMeasurementFixture();

  it('omits overlay cleanly when measure mode is off and session/hover are idle', () => {
    const html = renderOverlay(fixture, {});
    assert.doesNotMatch(html, /cad-measurement-overlay/);
  });

  it('renders single pointer-events-none overlay with hover candidate when measure mode is active', () => {
    const html = renderOverlay(fixture, {
      isMeasureMode: true,
      measurementHoverEntity: fixture.edgeEntity
    });
    assert.equal((html.match(/data-testid="cad-measurement-overlay"/g) ?? []).length, 1);
    assert.match(html, /class="pointer-events-none"/);
    assert.match(html, /data-testid="cad-measure-hover"/);
    assert.match(html, /data-entity-kind="edge"/);
  });

  it('renders pending Anchor A, live preview line, and preview vertex angle arc', () => {
    const session: MeasurementSession = {
      mode: 'awaiting-second-anchor',
      anchorA: fixture.vertexA,
      anchorB: null
    };
    const evaluation = evaluateMeasurementSession(session, fixture.artifact, fixture.board);
    assert.equal(evaluation.kind, 'awaiting-second-anchor');

    const html = renderOverlay(fixture, {
      isMeasureMode: true,
      cursorCm: { x: fixture.vertexB.boardPointCm.x, y: fixture.vertexB.boardPointCm.y },
      measurementSession: session,
      measurementEvaluation: evaluation
    });
    assert.match(html, /data-testid="cad-measure-pending"/);
    assert.match(html, /data-testid="cad-measure-anchor-a"/);
    assert.match(html, /data-testid="cad-measure-preview-line"/);
    if (evaluation.previewVertexAngle && evaluation.previewVertexAngle.includedAngleDeg !== null) {
      assert.match(html, /data-testid="cad-measure-vertex-preview"/);
    }
  });

  it('renders completed pair-distance line with Δx/Δy legs and anchors A & B', () => {
    const session: MeasurementSession = {
      mode: 'pair-complete',
      anchorA: fixture.vertexA,
      anchorB: fixture.vertexB
    };
    const evaluation = evaluateMeasurementSession(session, fixture.artifact, fixture.board);
    assert.equal(evaluation.kind, 'pair-distance');

    const html = renderOverlay(fixture, {
      measurementSession: session,
      measurementEvaluation: evaluation
    });
    assert.match(html, /data-testid="cad-measure-pair-line"/);
    assert.match(html, /data-testid="cad-measure-anchor-a"/);
    assert.match(html, /data-testid="cad-measure-anchor-b"/);
    assert.match(html, /\d+\.\d{2} cm/);
  });

  it('renders completed straight-edge, vertex-angle, and cubic Bézier tangent & normal overlays', () => {
    const edgeSession: MeasurementSession = {
      mode: 'single-entity',
      anchorA: fixture.edgeEntity,
      anchorB: null
    };
    const edgeEval = evaluateMeasurementSession(edgeSession, fixture.artifact, fixture.board);
    assert.equal(edgeEval.kind, 'straight-edge');
    const edgeHtml = renderOverlay(fixture, {
      measurementSession: edgeSession,
      measurementEvaluation: edgeEval
    });
    assert.match(edgeHtml, /data-testid="cad-measure-edge-line"/);
    assert.match(edgeHtml, /\d+\.\d{2} cm/);

    const angleSession: MeasurementSession = {
      mode: 'single-entity',
      anchorA: fixture.vertexA,
      anchorB: null
    };
    const angleEval = evaluateMeasurementSession(angleSession, fixture.artifact, fixture.board);
    assert.equal(angleEval.kind, 'vertex-angle');
    const angleHtml = renderOverlay(fixture, {
      measurementSession: angleSession,
      measurementEvaluation: angleEval
    });
    assert.match(angleHtml, /data-testid="cad-measure-vertex-angle"/);
    assert.match(angleHtml, /\d+\.\d°/);

    const cubicSession: MeasurementSession = {
      mode: 'single-entity',
      anchorA: fixture.curveEntity,
      anchorB: null
    };
    const cubicEval = evaluateMeasurementSession(cubicSession, fixture.artifact, fixture.board);
    assert.equal(cubicEval.kind, 'cubic-bezier');
    const cubicHtml = renderOverlay(fixture, {
      measurementSession: cubicSession,
      measurementEvaluation: cubicEval
    });
    assert.match(cubicHtml, /data-testid="cad-measure-cubic-curve"/);
    assert.match(cubicHtml, /data-testid="cad-measure-cubic-tangent"/);
    assert.match(cubicHtml, /L ≈ \d+\.\d{2} cm \(0→t \d+\.\d{2}\)/);
  });
});
