/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B1 — Advisory Graded Nest & Cardinal Vector SVG Overlay.
 *
 * Visualizes existing authorized Bodice graded sizes (`XS`–`XXL`) aligned by
 * the selected stack anchor, with cardinal grade-vector arrows, bounded LOD,
 * viewport culling, and explicit base-size WP-A proposal divergence ghosting.
 *
 * Strictly read-only visualization; never mutates source graded geometry and
 * never invokes P1-3 Skirt grading.
 */

import React from 'react';
import type { CadRectCm } from './cad-math';
import type {
  GradedNestAnalysisReport,
  GradedPieceSlot
} from './contracts/wp-b-shared-contracts';
import type { PatternArtifactBundle } from './contracts/pattern-render-artifact';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';
import {
  isWorldBoundsVisibleInViewport,
  resolveGradedNestLodPolicy
} from './viewport-culling';

const SIZE_STROKE_PALETTE: Readonly<Record<string, { stroke: string; label: string }>> = {
  XS: { stroke: '#9333ea', label: 'XS' },
  S: { stroke: '#2563eb', label: 'S' },
  M: { stroke: '#16a34a', label: 'M (Base)' },
  L: { stroke: '#d97706', label: 'L' },
  XL: { stroke: '#dc2626', label: 'XL' },
  XXL: { stroke: '#7c3aed', label: 'XXL' }
};

const SLOTS: readonly GradedPieceSlot[] = ['bodice-front', 'bodice-back', 'sleeve'];

function sewSegmentsToPath(
  segments: PatternArtifactBundle['pieces'][number]['sewSegments']
): string {
  if (segments.length === 0) return '';
  const parts: string[] = [`M ${segments[0].p0.x} ${segments[0].p0.y}`];
  for (const seg of segments) {
    if (seg.kind === 'cubic-bezier' && seg.p1 && seg.p2) {
      parts.push(`C ${seg.p1.x} ${seg.p1.y}, ${seg.p2.x} ${seg.p2.y}, ${seg.p3.x} ${seg.p3.y}`);
    } else {
      parts.push(`L ${seg.p3.x} ${seg.p3.y}`);
    }
  }
  parts.push('Z');
  return parts.join(' ');
}

export interface PatternGradedNestOverlayProps {
  readonly report: GradedNestAnalysisReport;
  readonly invScale: number;
  readonly zoom: number;
  readonly isYUp: boolean;
  readonly showSewLines: boolean;
  readonly showCardinalVectors: boolean;
  readonly visibleWorldRectCm: CadRectCm | null;
  readonly sourceArtifact?: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
}

export const PatternGradedNestOverlay: React.FC<PatternGradedNestOverlayProps> = React.memo(
  ({
    report,
    invScale,
    zoom,
    isYUp,
    showSewLines,
    showCardinalVectors,
    visibleWorldRectCm,
    sourceArtifact,
    proposalState
  }) => {
    if (!report.supported) return null;

    const visibleSet = new Set(report.visibleSizes);
    const visibleMetrics = report.sizeMetrics.filter(m => visibleSet.has(m.size));
    const lod = resolveGradedNestLodPolicy(zoom, visibleMetrics.length, showSewLines);

    const baseMetrics = report.sizeMetrics.find(m => m.isBaseSize);
    const labelFontCm = Math.max(0.9, 10 * invScale);

    return (
      <g data-testid="cad-mode-grading" data-stack-anchor={report.stackAnchor}>
        {/* Stacked Size Contours (XS–XXL) with Viewport Culling & LOD */}
        {visibleMetrics.map(sizeMetric => {
          const pal = SIZE_STROKE_PALETTE[sizeMetric.size] ?? {
            stroke: '#18181b',
            label: sizeMetric.size
          };
          const isBase = sizeMetric.isBaseSize;

          return (
            <g key={sizeMetric.size} id={`nest-layer-${sizeMetric.size}`}>
              {SLOTS.map(slot => {
                const pieceData = sizeMetric.piecePathsBySlot[slot];
                if (!pieceData || !pieceData.cutPathData) return null;
                const shift = sizeMetric.anchorShiftBySlot[slot];
                if (!isWorldBoundsVisibleInViewport(pieceData.boundsCm, shift, visibleWorldRectCm)) {
                  return null;
                }

                return (
                  <g
                    key={`${sizeMetric.size}-${slot}`}
                    transform={`translate(${shift.x}, ${shift.y})`}
                  >
                    <path
                      d={pieceData.cutPathData}
                      fill={isBase ? '#FFFFFF' : 'none'}
                      fillOpacity={isBase ? 0.42 : 0}
                      stroke={pal.stroke}
                      strokeWidth={isBase ? 1.8 * invScale : 1.15 * invScale}
                      strokeDasharray={
                        isBase
                          ? undefined
                          : lod.strokeSimplificationActive
                            ? undefined
                            : `${4 * invScale} ${2 * invScale}`
                      }
                    />
                    {lod.renderSewLines && pieceData.sewPathData && (
                      <path
                        d={pieceData.sewPathData}
                        fill="none"
                        stroke={pal.stroke}
                        strokeWidth={0.7 * invScale}
                        strokeDasharray={`${2.5 * invScale} ${2 * invScale}`}
                        opacity="0.55"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Base-Size WP-A Sew Proposal Divergence Overlay (Explicitly Unpropagated) */}
        {report.baseProposalDivergence.hasDivergence &&
          baseMetrics &&
          sourceArtifact &&
          proposalState?.hasEdits && (
            <g data-testid="grading-base-proposal-overlay" className="pointer-events-none">
              {SLOTS.map(slot => {
                const basePieceMeta = baseMetrics.piecePathsBySlot[slot];
                if (!basePieceMeta) return null;
                const prop = proposalState.pieceProposals[basePieceMeta.pieceId];
                if (!prop?.modifiedFromOriginal) return null;
                const d = sewSegmentsToPath(prop.sewSegments);
                if (!d) return null;
                const shift = baseMetrics.anchorShiftBySlot[slot];
                return (
                  <g
                    key={`prop-base-${slot}`}
                    transform={`translate(${shift.x}, ${shift.y})`}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="#be123c"
                      strokeWidth={2.0 * invScale}
                      strokeDasharray={`${5 * invScale} ${2.5 * invScale}`}
                    />
                  </g>
                );
              })}
            </g>
          )}

        {/* Cardinal Grade Vector Arrows (Base -> Target Size) */}
        {showCardinalVectors && report.cardinalVectors.length > 0 && (
          <g data-testid="grading-cardinal-vectors" className="pointer-events-none">
            {report.cardinalVectors.map(vec => {
              const x1 = vec.originStackedCm.x;
              const y1 = vec.originStackedCm.y;
              const x2 = vec.targetStackedCm.x;
              const y2 = vec.targetStackedCm.y;
              if (vec.magnitudeCm < 0.02) return null;

              const midX = (x1 + x2) * 0.5;
              const midY = (y1 + y2) * 0.5;
              const uprightTransform = isYUp
                ? `translate(${midX}, ${midY + 6 * invScale}) scale(1, -1)`
                : `translate(${midX}, ${midY - 6 * invScale})`;

              return (
                <g key={vec.vectorId}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#0f766e"
                    strokeWidth={1.6 * invScale}
                  />
                  {lod.renderLandmarkDots && (
                    <>
                      <circle
                        cx={x1}
                        cy={y1}
                        r={2.5 * invScale}
                        fill="#ffffff"
                        stroke="#0f766e"
                        strokeWidth={1.2 * invScale}
                      />
                      <circle
                        cx={x2}
                        cy={y2}
                        r={2.8 * invScale}
                        fill="#0f766e"
                      />
                    </>
                  )}
                  {lod.renderCardinalVectorLabels && (
                    <g transform={uprightTransform}>
                      <text
                        x={0}
                        y={0}
                        textAnchor="middle"
                        fontSize={labelFontCm * 0.85}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        fontWeight="700"
                        fill="#0f766e"
                        stroke="#ffffff"
                        strokeWidth={2.2 * invScale}
                        paintOrder="stroke"
                      >
                        {vec.magnitudeCm.toFixed(2)}cm
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        )}
      </g>
    );
  }
);

PatternGradedNestOverlay.displayName = 'PatternGradedNestOverlay';
