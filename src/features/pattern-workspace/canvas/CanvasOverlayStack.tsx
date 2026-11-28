/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B0 / WP-B6 — Modular Pattern Atelier CAD Canvas Overlay Stack.
 *
 * Extracted from `PatternCadCanvas.tsx` (D-B4 behavior-preserving hub modularization)
 * to encapsulate:
 *  - UX-2.3.3.3 Spatial Diagnostics Overlay (with WP-B6 viewport culling)
 *  - WP-B2 Unified Assembly Link / Focus Overlay
 *  - Advisory piece-overlap boxes
 *  - Live centimeter snap alignment guides
 *  - Marquee selection rectangle
 */

import React from 'react';
import { PatternDiagnosticsOverlay } from '../PatternDiagnosticsOverlay';
import { PatternAssemblyLinkOverlay } from '../PatternAssemblyLinkOverlay';
import type { ProjectedCanvasDiagnostics } from '../spatial-diagnostics';
import type { BoardOverlapAdvisory, SnapCandidateGuide } from '../board-arrangement';
import type { RenderPoint2D } from '../contracts/pattern-render-artifact';
import type { UnifiedAssemblySeamNode } from '../contracts/wp-b-shared-contracts';

export interface CanvasOverlayStackProps {
  readonly shouldRenderDiagnosticsOverlay: boolean;
  readonly projectedDiagnostics: ProjectedCanvasDiagnostics;
  readonly invScale: number;
  readonly isYUp: boolean;
  readonly labelFontCm: number;
  readonly subLabelFontCm: number;
  readonly canInteractWithDiagnostics: boolean;
  readonly selectedDiagnosticKey: string | null;
  readonly onSelectDiagnostic?: (diagnosticKey: string | null) => void;
  readonly onHoverDiagnostic?: (diagnosticKey: string | null) => void;
  readonly focusedAssemblyNode?: UnifiedAssemblySeamNode | null;
  readonly overlapAdvisories: readonly BoardOverlapAdvisory[];
  readonly activeSnapGuides: readonly SnapCandidateGuide[];
  readonly marqueePreviewCm: {
    readonly start: RenderPoint2D;
    readonly current: RenderPoint2D;
  } | null;
}

export const CanvasOverlayStack: React.FC<CanvasOverlayStackProps> = React.memo(
  ({
    shouldRenderDiagnosticsOverlay,
    projectedDiagnostics,
    invScale,
    isYUp,
    labelFontCm,
    subLabelFontCm,
    canInteractWithDiagnostics,
    selectedDiagnosticKey,
    onSelectDiagnostic,
    onHoverDiagnostic,
    focusedAssemblyNode,
    overlapAdvisories,
    activeSnapGuides,
    marqueePreviewCm
  }) => {
    return (
      <>
        {/* UX-2.3.3.3 + WP-B6: Viewport-culled Spatial Diagnostic Mapping Overlay */}
        {shouldRenderDiagnosticsOverlay && (
          <PatternDiagnosticsOverlay
            projectedDiagnostics={projectedDiagnostics}
            invScale={invScale}
            isYUp={isYUp}
            canInteractWithDiagnostics={canInteractWithDiagnostics}
            selectedDiagnosticKey={selectedDiagnosticKey}
            onSelectDiagnostic={onSelectDiagnostic}
            onHoverDiagnostic={onHoverDiagnostic}
          />
        )}

        {/* WP-B2: Click-to-focus Unified Assembly Link Pin */}
        {focusedAssemblyNode && (
          <PatternAssemblyLinkOverlay
            focusedNode={focusedAssemblyNode}
            invScale={invScale}
            isYUp={isYUp}
          />
        )}

        {/* Visual Overlap Advisory Overlays (Advisory Only — Never Certification) */}
        {overlapAdvisories.length > 0 && (
          <g data-testid="cad-overlap-overlays" className="pointer-events-none">
            {overlapAdvisories.map(adv => {
              if (!adv.overlapBoundsCm) return null;
              const b = adv.overlapBoundsCm;
              const style =
                adv.classification === 'unintentional-overlap'
                  ? { fill: 'rgba(225, 29, 72, 0.14)', stroke: '#e11d48', tag: 'OVERLAP · ADVISORY' }
                  : adv.classification === 'intentional-overlap'
                    ? { fill: 'rgba(79, 70, 229, 0.08)', stroke: '#4f46e5', tag: 'INTENTIONAL' }
                    : adv.classification === 'containment'
                      ? { fill: 'rgba(217, 119, 6, 0.10)', stroke: '#d97706', tag: 'CONTAINED' }
                      : adv.classification === 'touching-boundaries'
                        ? { fill: 'none', stroke: '#059669', tag: 'TOUCHING' }
                        : { fill: 'rgba(245, 158, 11, 0.12)', stroke: '#b45309', tag: 'UNRESOLVED' };

              const w = Math.max(0.6, b.maxX - b.minX);
              const h = Math.max(0.6, b.maxY - b.minY);
              return (
                <g key={adv.id} data-testid={`cad-overlap-${adv.classification}`}>
                  <rect
                    x={b.minX}
                    y={b.minY}
                    width={w}
                    height={h}
                    fill={style.fill}
                    stroke={style.stroke}
                    strokeWidth={1.4 * invScale}
                    strokeDasharray={`${3 * invScale} ${2 * invScale}`}
                  />
                  <text
                    x={b.minX + w * 0.5}
                    y={b.minY + Math.min(h * 0.5, labelFontCm * 1.1)}
                    textAnchor="middle"
                    fontSize={subLabelFontCm * 0.9}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="700"
                    fill={style.stroke}
                  >
                    {style.tag}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Live Centimeter Snap Alignment Guides */}
        {activeSnapGuides.length > 0 && (
          <g data-testid="cad-snap-guides" className="pointer-events-none">
            {activeSnapGuides.map((g, idx) => {
              const stroke = g.kind === 'feature' ? '#0284c7' : '#0ea5e9';
              if (g.axis === 'vertical') {
                return (
                  <g key={`snap-v-${idx}`}>
                    <line
                      x1={g.positionCm}
                      y1={g.startCm}
                      x2={g.positionCm}
                      y2={g.endCm}
                      stroke={stroke}
                      strokeWidth={1.3 * invScale}
                      strokeDasharray={g.kind === 'grid' ? `${3 * invScale} ${3 * invScale}` : undefined}
                    />
                    <text
                      x={g.positionCm + 0.6}
                      y={g.startCm + labelFontCm}
                      fontSize={subLabelFontCm * 0.9}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontWeight="600"
                      fill={stroke}
                    >
                      {g.label}
                    </text>
                  </g>
                );
              }
              return (
                <g key={`snap-h-${idx}`}>
                  <line
                    x1={g.startCm}
                    y1={g.positionCm}
                    x2={g.endCm}
                    y2={g.positionCm}
                    stroke={stroke}
                    strokeWidth={1.3 * invScale}
                    strokeDasharray={g.kind === 'grid' ? `${3 * invScale} ${3 * invScale}` : undefined}
                  />
                  <text
                    x={g.startCm + 0.6}
                    y={g.positionCm - 0.5}
                    fontSize={subLabelFontCm * 0.9}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="600"
                    fill={stroke}
                  >
                    {g.label}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Marquee Selection Rectangle */}
        {marqueePreviewCm && (
          <rect
            data-testid="cad-selection-marquee"
            x={Math.min(marqueePreviewCm.start.x, marqueePreviewCm.current.x)}
            y={Math.min(marqueePreviewCm.start.y, marqueePreviewCm.current.y)}
            width={Math.abs(marqueePreviewCm.current.x - marqueePreviewCm.start.x)}
            height={Math.abs(marqueePreviewCm.current.y - marqueePreviewCm.start.y)}
            fill="rgba(37, 99, 235, 0.08)"
            stroke="#2563eb"
            strokeWidth={1.2 * invScale}
            strokeDasharray={`${4 * invScale} ${2.5 * invScale}`}
            className="pointer-events-none"
          />
        )}
      </>
    );
  }
);

CanvasOverlayStack.displayName = 'CanvasOverlayStack';
