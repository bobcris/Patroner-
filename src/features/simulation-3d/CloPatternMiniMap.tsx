/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Expand, Scissors, X } from 'lucide-react';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

/**
 * CLO3D-Inspired Synchronized 2D Pattern & Color-Coded Sewing Seam Mini-Map.
 * Visual-first architectural blueprint overlay showing the 4 active pattern blocks,
 * color-matched sewing pairs, grainlines, and instant Explode / Live Sew / Hem / Flare controls.
 */
export const CloPatternMiniMap: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  if (!sim.showPatternMiniMap) return null;

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const shellCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-900';

  const flarePx = Math.round((sim.construction.flareScale - 1) * 14);
  const hemPx = Math.round(sim.construction.hemDeltaCm * 0.55);
  const botY = Math.max(96, Math.min(138, 118 + hemPx));
  const isFullLength =
    sim.construction.archetype === 'atelier-dress' ||
    sim.construction.archetype === 'wrap-gown' ||
    sim.construction.archetype === 'couture-cape';
  const topY = isFullLength ? 20 : 40;

  // Color-coded CLO3D sewing seam colors (Left Side = Cyan, Center Front = Amber, Right Side = Emerald, Center Back = Rose)
  const panels = [
    { id: 'FR', label: 'CF-R', x: 16, leftSeam: '#F59E0B', rightSeam: '#0EA5E9' },
    { id: 'BR', label: 'CB-R', x: 82, leftSeam: '#0EA5E9', rightSeam: '#EC4899' },
    { id: 'BL', label: 'CB-L', x: 148, leftSeam: '#EC4899', rightSeam: '#10B981' },
    { id: 'FL', label: 'CF-L', x: 214, leftSeam: '#10B981', rightSeam: '#F59E0B' }
  ];

  return (
    <div
      data-testid="sim3d-pattern-minimap"
      className={`pointer-events-auto absolute top-14 right-3 z-10 w-72 rounded-sm border shadow-md p-2.5 flex flex-col gap-2 ${shellCls}`}
    >
      {/* Crisp Mini Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono font-semibold tracking-wider uppercase">
            2D Sewing Map
          </span>
          <span className="text-[9px] font-mono opacity-60">
            · {sim.metrics.sewingClosurePct}% sewn
          </span>
        </div>
        <button
          type="button"
          aria-label="Close 2D Sewing Map"
          onClick={sim.togglePatternMiniMap}
          className="w-5 h-5 rounded-xs flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Interactive 2D Pattern Blocks SVG with Color-Coded Matching Seams & Grainlines */}
      <svg
        viewBox="0 0 280 152"
        className={`w-full h-36 rounded-xs border ${
          isDarkStage ? 'bg-[#111216] border-neutral-800' : 'bg-[#F7F5F0] border-neutral-200'
        }`}
      >
        {/* Subtle 2D cutting mat grid */}
        <defs>
          <pattern id="clo2dGrid" width="14" height="14" patternUnits="userSpaceOnUse">
            <path
              d="M 14 0 L 0 0 0 14"
              fill="none"
              stroke={isDarkStage ? '#262932' : '#E6E1D8'}
              strokeWidth="0.6"
            />
          </pattern>
        </defs>
        <rect width="280" height="152" fill="url(#clo2dGrid)" />

        {/* Virtual sewing bridges between adjacent panels */}
        {[0, 1, 2].map(i => {
          const pA = panels[i];
          const pB = panels[i + 1];
          const midY = (topY + botY) * 0.5;
          return (
            <line
              key={pA.id}
              x1={pA.x + 48 + flarePx * 0.3}
              y1={midY}
              x2={pB.x - flarePx * 0.3}
              y2={midY}
              stroke={pA.rightSeam}
              strokeWidth="1.2"
              strokeDasharray="3 2"
              opacity={sim.arrangedExploded ? 0.95 : 0.45}
            />
          );
        })}

        {/* 4 Pattern Blocks */}
        {panels.map(p => {
          const xLTop = p.x + 6;
          const xRTop = p.x + 42;
          const xLBot = Math.max(4, p.x - flarePx * 0.45);
          const xRBot = Math.min(276, p.x + 48 + flarePx * 0.45);
          const midX = (xLTop + xRTop) * 0.5;
          const path = `M ${xLTop} ${topY} L ${xRTop} ${topY} L ${xRBot} ${botY} Q ${midX} ${botY + 5} ${xLBot} ${botY} Z`;

          return (
            <g key={p.id}>
              <path
                d={path}
                fill={isDarkStage ? '#23262E' : '#FFFFFF'}
                stroke={isDarkStage ? '#4B505E' : '#B8B0A0'}
                strokeWidth="1"
              />
              {/* Left color-coded sewing edge */}
              <line x1={xLTop} y1={topY} x2={xLBot} y2={botY} stroke={p.leftSeam} strokeWidth="2.4" />
              {/* Right color-coded sewing edge */}
              <line x1={xRTop} y1={topY} x2={xRBot} y2={botY} stroke={p.rightSeam} strokeWidth="2.4" />
              {/* Grainline arrow */}
              <line
                x1={midX}
                y1={topY + 12}
                x2={midX}
                y2={botY - 12}
                stroke={isDarkStage ? '#6B7280' : '#9CA3AF'}
                strokeWidth="0.9"
                strokeDasharray="2 2"
              />
              <text
                x={midX}
                y={topY + 26}
                textAnchor="middle"
                fill={isDarkStage ? '#D1D5DB' : '#374151'}
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="600"
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Instant 2D-to-3D Arrange & Live Sew Actions */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="sim3d-minimap-explode"
          onClick={sim.explodePanelsToArrangement}
          className={`h-7 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
            sim.arrangedExploded
              ? 'bg-sky-600 text-white border-sky-600'
              : isDarkStage
                ? 'bg-[#22242A] border-neutral-700 hover:border-neutral-500'
                : 'bg-neutral-50 border-neutral-200 hover:border-neutral-400'
          }`}
        >
          <Expand className="w-3 h-3" />
          <span>{sim.arrangedExploded ? 'Arranged' : 'Arrange 3D'}</span>
        </button>

        <button
          type="button"
          data-testid="sim3d-minimap-sew"
          onClick={sim.triggerLiveSewPanels}
          className="h-7 px-2 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
        >
          <Scissors className="w-3 h-3" />
          <span>Sew & Drape</span>
        </button>
      </div>

      {/* Live 2D Pattern Cut Sliders (re-cuts 3D cloth live!) */}
      <div className="grid grid-cols-2 gap-2.5 pt-0.5">
        <label className="flex flex-col gap-0.5">
          <div className="flex justify-between text-[9px] font-mono opacity-80">
            <span>Hem</span>
            <span className="tabular-nums">
              {sim.construction.hemDeltaCm > 0 ? `+${sim.construction.hemDeltaCm}` : sim.construction.hemDeltaCm}cm
            </span>
          </div>
          <input
            type="range"
            min={-16}
            max={20}
            step={2}
            value={sim.construction.hemDeltaCm}
            onChange={e => sim.updateConstruction({ hemDeltaCm: Number(e.target.value) })}
            className="w-full h-1 accent-[#C2593F] cursor-pointer"
          />
        </label>

        <label className="flex flex-col gap-0.5">
          <div className="flex justify-between text-[9px] font-mono opacity-80">
            <span>Flare</span>
            <span className="tabular-nums">{Math.round(sim.construction.flareScale * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={1.9}
            step={0.1}
            value={sim.construction.flareScale}
            onChange={e => sim.updateConstruction({ flareScale: Number(e.target.value) })}
            className="w-full h-1 accent-[#C2593F] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
});

CloPatternMiniMap.displayName = 'CloPatternMiniMap';
