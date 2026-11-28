/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B2 — Unified Assembly Link & Focus SVG Overlay.
 *
 * Renders non-mutating visual focus pin and highlight cue for the selected
 * seam node from `UnifiedAssemblyInspectorSection` on the Pattern Atelier CAD canvas.
 */

import React from 'react';
import type { UnifiedAssemblySeamNode } from './contracts/wp-b-shared-contracts';

export interface PatternAssemblyLinkOverlayProps {
  readonly focusedNode: UnifiedAssemblySeamNode | null;
  readonly invScale: number;
  readonly isYUp: boolean;
}

export const PatternAssemblyLinkOverlay: React.FC<PatternAssemblyLinkOverlayProps> = React.memo(
  ({ focusedNode, invScale, isYUp }) => {
    if (!focusedNode || !focusedNode.focusPointBoardCm) return null;

    const { x, y } = focusedNode.focusPointBoardCm;
    const stroke =
      focusedNode.status === 'unresolved-or-stale'
        ? '#dc2626'
        : focusedNode.status === 'tolerance-warning'
          ? '#d97706'
          : focusedNode.status === 'advisory-ease-shift'
            ? '#7c3aed'
            : '#0f766e';

    const rOuter = 11 * invScale;
    const rInner = 4 * invScale;
    const labelY = isYUp ? y + 16 * invScale : y - 14 * invScale;
    const upright = isYUp
      ? `translate(${x}, ${labelY}) scale(1, -1)`
      : `translate(${x}, ${labelY})`;

    return (
      <g data-testid="cad-assembly-focus-overlay" className="pointer-events-none">
        <circle
          cx={x}
          cy={y}
          r={rOuter}
          fill={stroke}
          fillOpacity={0.14}
          stroke={stroke}
          strokeWidth={1.8 * invScale}
          strokeDasharray={`${4 * invScale} ${2 * invScale}`}
        />
        <circle cx={x} cy={y} r={rInner} fill={stroke} />
        <g transform={upright}>
          <text
            x={0}
            y={0}
            textAnchor="middle"
            fontSize={Math.max(0.9, 10 * invScale)}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontWeight="700"
            fill={stroke}
            stroke="#ffffff"
            strokeWidth={2.6 * invScale}
            paintOrder="stroke"
          >
            {focusedNode.label}
          </text>
        </g>
      </g>
    );
  }
);

PatternAssemblyLinkOverlay.displayName = 'PatternAssemblyLinkOverlay';
