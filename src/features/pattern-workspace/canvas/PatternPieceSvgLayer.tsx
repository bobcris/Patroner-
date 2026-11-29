/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C5 — Extracted Pure Piece SVG Layer & Helpers for `PatternCadCanvas`.
 *
 * Behavior-preserving extraction of:
 * - `SIZE_PALETTE`
 * - `segmentsToSvgPath`
 * - `MeasurePendingPreviewLine`
 * - `PatternPieceSvgGroup` (extracted from `renderStandardPiece`)
 *
 * Zero change to SVG coordinates, `data-testid` attributes, selection styling,
 * or D2 stale-cut contour disclosure semantics.
 */

import React from 'react';
import type {
  PatternPieceRenderModel,
  RenderCurveSegment,
  RenderPoint2D
} from '../contracts/pattern-render-artifact';
import {
  useOptionalPatternAtelierCursor,
  type PatternCadLayerVisibility,
  type PatternCadViewMode
} from '../PatternAtelierViewContext';
import type { PatternGeometryProposalState } from '../geometry-edit-proposal';
import { getPieceLocalVisualBoundsCm } from '../board-arrangement';

export const SIZE_PALETTE: Record<string, { stroke: string; label: string }> = {
  XS: { stroke: '#9333ea', label: 'XS (EU 34)' },
  S: { stroke: '#2563eb', label: 'S (EU 36)' },
  M: { stroke: '#16a34a', label: 'M (EU 38 - Base)' },
  L: { stroke: '#d97706', label: 'L (EU 40)' },
  XL: { stroke: '#dc2626', label: 'XL (EU 42)' },
  XXL: { stroke: '#7c3aed', label: 'XXL (EU 44)' }
};

export function segmentsToSvgPath(
  segments: readonly RenderCurveSegment[],
  fallbackPath?: string
): string {
  if (segments.length === 0) return fallbackPath ?? '';
  const parts: string[] = [];
  parts.push(`M ${segments[0].p0.x} ${segments[0].p0.y}`);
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

export interface MeasurePendingPreviewLineProps {
  readonly ptA: RenderPoint2D;
  readonly hoverTarget: RenderPoint2D | null;
  readonly isMeasureMode: boolean;
  readonly fallbackCursorCm?: RenderPoint2D | null;
  readonly invScale: number;
  readonly isYUp: boolean;
  readonly strokeColor: string;
}

export const MeasurePendingPreviewLine: React.FC<MeasurePendingPreviewLineProps> = React.memo(
  ({ ptA, hoverTarget, isMeasureMode, fallbackCursorCm, invScale, isYUp, strokeColor }) => {
    const contextCursorCm = useOptionalPatternAtelierCursor();
    const effectiveCursor = contextCursorCm ?? fallbackCursorCm ?? null;
    const previewTarget =
      isMeasureMode && hoverTarget
        ? hoverTarget
        : isMeasureMode && effectiveCursor
          ? effectiveCursor
          : null;
    if (!previewTarget) return null;
    const previewDist = Math.hypot(previewTarget.x - ptA.x, previewTarget.y - ptA.y);
    if (previewDist <= 1e-4) return null;
    const midX = (ptA.x + previewTarget.x) * 0.5;
    const midY = (ptA.y + previewTarget.y) * 0.5;
    const labelY = isYUp ? midY + 9 * invScale : midY - 9 * invScale;
    const upright = isYUp
      ? `translate(${midX}, ${labelY}) scale(1, -1)`
      : `translate(${midX}, ${labelY})`;

    return (
      <g data-testid="cad-measure-preview-line">
        <line
          x1={ptA.x}
          y1={ptA.y}
          x2={previewTarget.x}
          y2={previewTarget.y}
          stroke={strokeColor}
          strokeWidth={1.6 * invScale}
          strokeDasharray={`${5 * invScale} ${3 * invScale}`}
        />
        <g transform={upright}>
          <text
            x={0}
            y={0}
            textAnchor="middle"
            fontSize={Math.max(0.9, 10 * invScale)}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontWeight="700"
            fill={strokeColor}
            stroke="#ffffff"
            strokeWidth={3.0 * invScale}
            paintOrder="stroke"
          >
            {`${previewDist.toFixed(2)} cm`}
          </text>
        </g>
      </g>
    );
  }
);

MeasurePendingPreviewLine.displayName = 'MeasurePendingPreviewLine';

export interface PatternPieceSvgGroupProps {
  readonly piece: PatternPieceRenderModel;
  readonly activeSize: string;
  readonly effectiveViewMode: Exclude<PatternCadViewMode, 'simulation'>;
  readonly placement: { readonly offsetXCm: number; readonly offsetYCm: number };
  readonly isSelected: boolean;
  readonly isGrouped: boolean;
  readonly cutD: string;
  readonly sewD: string;
  readonly layerVisibility: PatternCadLayerVisibility;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly isInspectMode: boolean;
  readonly isMeasureMode: boolean;
  readonly activeTool: string;
  readonly spacePressed: boolean;
  readonly isYUp: boolean;
  readonly invScale: number;
  readonly cutStrokeCm: number;
  readonly sewStrokeCm: number;
  readonly thinStrokeCm: number;
  readonly labelFontCm: number;
  readonly subLabelFontCm: number;
  readonly onSelectPieceId: (pieceId: string) => void;
}

export const PatternPieceSvgGroup: React.FC<PatternPieceSvgGroupProps> = React.memo(
  ({
    piece,
    activeSize,
    effectiveViewMode,
    placement,
    isSelected,
    isGrouped,
    cutD,
    sewD,
    layerVisibility,
    proposalState,
    isInspectMode,
    isMeasureMode,
    activeTool,
    spacePressed,
    isYUp,
    invScale,
    cutStrokeCm,
    sewStrokeCm,
    thinStrokeCm,
    labelFontCm,
    subLabelFontCm,
    onSelectPieceId
  }) => {
    const centerX = piece.boundingBoxCm.minX + piece.boundingBoxCm.widthCm * 0.5;
    const labelY = piece.boundingBoxCm.minY + piece.boundingBoxCm.heightCm * 0.34;
    const vis = getPieceLocalVisualBoundsCm(piece);
    const labelBoxW = Math.max(12, subLabelFontCm * 15.5);
    const labelBoxH = layerVisibility.showDimensions ? labelFontCm * 4.2 : labelFontCm * 3.0;

    const isCutStale = Boolean(
      proposalState?.reconciliationStatus === 'aligned' &&
        proposalState.pieceProposals[piece.pieceId]?.modifiedFromOriginal
    );

    return (
      <g
        data-cad-piece-id={piece.pieceId}
        data-testid={`cad-piece-${piece.pieceId}`}
        data-selected={isSelected ? 'true' : 'false'}
        data-board-x={placement.offsetXCm.toFixed(2)}
        data-board-y={placement.offsetYCm.toFixed(2)}
        transform={`translate(${placement.offsetXCm}, ${placement.offsetYCm})`}
        onClick={e => {
          if (effectiveViewMode === 'pieces') return; // handled in pointerDown/Up for drag+marquee
          if (activeTool === 'pan' || spacePressed) return;
          e.stopPropagation();
          onSelectPieceId(piece.pieceId);
        }}
        className={
          (isInspectMode || isMeasureMode) && !spacePressed
            ? 'cursor-crosshair'
            : effectiveViewMode === 'pieces' && activeTool !== 'pan' && !spacePressed
              ? 'cursor-move'
              : 'cursor-pointer'
        }
        opacity={isSelected ? 1 : 0.9}
      >
        {/* Selection outline framed cleanly around full cut+sew bounds */}
        {isSelected && (
          <rect
            x={vis.minX - 0.8}
            y={vis.minY - 0.8}
            width={vis.maxX - vis.minX + 1.6}
            height={vis.maxY - vis.minY + 1.6}
            fill="none"
            stroke={isGrouped ? '#7c3aed' : '#2563eb'}
            strokeWidth={1.2 * invScale}
            strokeDasharray={`${4 * invScale} ${2.5 * invScale}`}
          />
        )}

        {/* Exterior Cut Line (D2: strictly read-only original cut contour; styled distinctly when sew proposal makes it potentially stale) */}
        {layerVisibility.showSeamAllowance && cutD && (
          <path
            d={cutD}
            fill={
              isSelected
                ? piece.hasBlockingError
                  ? '#FEF2F2'
                  : '#FFFFFF'
                : piece.hasBlockingError
                  ? '#FFF5F5'
                  : '#FAF8F4'
            }
            stroke={
              piece.hasBlockingError
                ? '#dc2626'
                : isCutStale
                  ? '#b45309'
                  : isSelected
                    ? '#0f172a'
                    : '#52525b'
            }
            strokeOpacity={isCutStale ? 0.6 : 1}
            strokeWidth={
              piece.hasBlockingError ? 2.1 * invScale : isSelected ? 1.8 * invScale : cutStrokeCm
            }
            strokeDasharray={
              piece.hasBlockingError
                ? `${5 * invScale} ${2.5 * invScale}`
                : isCutStale
                  ? `${6 * invScale} ${3 * invScale}`
                  : undefined
            }
            strokeLinejoin="round"
          />
        )}

        {/* Interior Stitch Line (muted when replaced on-canvas by active proposed sew contour overlay) */}
        {layerVisibility.showSewLines && sewD && !isCutStale && (
          <path
            d={sewD}
            fill="none"
            stroke={isSelected ? '#2563eb' : '#64748b'}
            strokeWidth={sewStrokeCm}
            strokeDasharray={`${4 * invScale} ${2.5 * invScale}`}
          />
        )}

        {/* Darts */}
        {layerVisibility.showDarts &&
          piece.darts.map(dart => (
            <g key={dart.id}>
              <line
                x1={dart.legLeft.x}
                y1={dart.legLeft.y}
                x2={dart.apex.x}
                y2={dart.apex.y}
                stroke="#dc2626"
                strokeWidth={sewStrokeCm}
              />
              <line
                x1={dart.legRight.x}
                y1={dart.legRight.y}
                x2={dart.apex.x}
                y2={dart.apex.y}
                stroke="#dc2626"
                strokeWidth={sewStrokeCm}
              />
              <circle cx={dart.apex.x} cy={dart.apex.y} r={2.5 * invScale} fill="#dc2626" />
            </g>
          ))}

        {/* Grainline */}
        {layerVisibility.showGrainline && piece.grainline && (
          <g>
            <line
              x1={piece.grainline.start.x}
              y1={piece.grainline.start.y}
              x2={piece.grainline.end.x}
              y2={piece.grainline.end.y}
              stroke="#18181b"
              strokeWidth={thinStrokeCm}
            />
            <polygon
              points={`${piece.grainline.start.x},${piece.grainline.start.y - 0.9} ${piece.grainline.start.x - 0.55},${piece.grainline.start.y + 0.7} ${piece.grainline.start.x + 0.55},${piece.grainline.start.y + 0.7}`}
              fill="#18181b"
            />
            <polygon
              points={`${piece.grainline.end.x},${piece.grainline.end.y + 0.9} ${piece.grainline.end.x - 0.55},${piece.grainline.end.y - 0.7} ${piece.grainline.end.x + 0.55},${piece.grainline.end.y - 0.7}`}
              fill="#18181b"
            />
          </g>
        )}

        {/* Notches */}
        {layerVisibility.showNotches &&
          piece.notches.map(n => (
            <g key={n.id}>
              <line
                x1={n.position.x - 0.75}
                y1={n.position.y}
                x2={n.position.x + 0.75}
                y2={n.position.y}
                stroke="#16a34a"
                strokeWidth={1.4 * invScale}
              />
              {n.notchType === 'double' && (
                <line
                  x1={n.position.x - 0.75}
                  y1={n.position.y + 0.75}
                  x2={n.position.x + 0.75}
                  y2={n.position.y + 0.75}
                  stroke="#16a34a"
                  strokeWidth={1.4 * invScale}
                />
              )}
            </g>
          ))}

        {/* Piece Identification Labels (paper-backed to clear grainline) */}
        <g
          transform={
            isYUp ? `translate(${centerX}, ${labelY}) scale(1, -1)` : `translate(${centerX}, ${labelY})`
          }
        >
          <rect
            x={-labelBoxW / 2}
            y={-labelFontCm * 1.05}
            width={labelBoxW}
            height={labelBoxH}
            rx={0.35}
            fill={isSelected ? '#FFFFFF' : '#FAF8F4'}
            fillOpacity="0.94"
          />
          <text
            x={0}
            y={0}
            textAnchor="middle"
            fontSize={labelFontCm}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontWeight="700"
            fill="#18181b"
          >
            {piece.pieceCode}
          </text>
          <text
            x={0}
            y={labelFontCm * 1.35}
            textAnchor="middle"
            fontSize={subLabelFontCm}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill="#52525b"
          >
            {piece.onFold ? 'CUT 1 ON FOLD' : `CUT ${piece.cutCount}`} · SIZE {activeSize}
          </text>
          {layerVisibility.showDimensions && (
            <text
              x={0}
              y={labelFontCm * 2.55}
              textAnchor="middle"
              fontSize={subLabelFontCm * 0.92}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fill="#71717a"
            >
              {piece.boundingBoxCm.widthCm.toFixed(1)} × {piece.boundingBoxCm.heightCm.toFixed(1)} cm
            </text>
          )}
          {piece.hasBlockingError && (
            <text
              x={0}
              y={-labelFontCm * 1.2}
              textAnchor="middle"
              fontSize={subLabelFontCm}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fontWeight="700"
              fill="#dc2626"
            >
              GEOMETRY ERROR
            </text>
          )}
        </g>
      </g>
    );
  }
);

PatternPieceSvgGroup.displayName = 'PatternPieceSvgGroup';
