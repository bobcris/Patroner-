/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  MousePointer2,
  Hand,
  Pin,
  Link2,
  Flame,
  Shield,
  Snowflake,
  Scissors,
  CircleDot,
  Wind
} from 'lucide-react';
import type { SimulationStudioTool } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

interface ToolBtnSpec {
  readonly id: SimulationStudioTool;
  readonly label: string;
  readonly hotkey: string;
  readonly Icon: React.FC<{ className?: string }>;
}

const STUDIO_TOOLS: readonly ToolBtnSpec[] = [
  { id: 'select', label: 'Select / Orbit', hotkey: 'V', Icon: MousePointer2 },
  { id: 'grab', label: 'Grab & Pull Cloth', hotkey: 'G', Icon: Hand },
  { id: 'pin', label: 'Dressmaker Pin', hotkey: 'P', Icon: Pin },
  { id: 'tack', label: 'Tack / Baste Stitch', hotkey: 'T', Icon: Link2 },
  { id: 'steam', label: 'Steam / Iron Brush', hotkey: 'S', Icon: Flame }
];

/**
 * Floating Left CLO3D-inspired Icon Tool Rail.
 * Pure visual icons + crisp tooltips, solid architectural surface (no backdrop-blur over WebGL).
 */
export const CloStudioToolRail: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';

  const surfaceCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-800';
  const dividerCls = isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200';
  const idleBtnCls = isDarkStage
    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950';

  return (
    <div
      data-testid="sim3d-clo-tool-rail"
      role="toolbar"
      aria-label="3D Drape & Sculpt Tools"
      aria-orientation="vertical"
      className={`pointer-events-auto absolute left-3 top-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-1 p-1 rounded-sm border shadow-sm ${surfaceCls}`}
    >
      {/* Interactive Manipulation Tools */}
      {STUDIO_TOOLS.map(({ id, label, hotkey, Icon }) => {
        const active = sim.studioTool === id;
        return (
          <button
            key={id}
            type="button"
            data-testid={`sim3d-tool-${id}`}
            aria-label={`${label} (${hotkey})`}
            aria-pressed={active}
            title={`${label} (${hotkey})`}
            onClick={() => sim.setStudioTool(id)}
            className={`relative w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
              active
                ? 'bg-[#C2593F] text-white shadow-2xs'
                : idleBtnCls
            }`}
          >
            <Icon className="w-4 h-4" />
            <span
              className={`absolute bottom-0.5 right-0.5 text-[8px] font-mono leading-none ${
                active ? 'text-white/85' : 'opacity-45'
              }`}
            >
              {hotkey}
            </span>
          </button>
        );
      })}

      <div className={`w-5 h-px my-0.5 ${dividerCls}`} aria-hidden="true" />

      {/* CLO3D Strengthen (Starch) */}
      <button
        type="button"
        data-testid="sim3d-toggle-strengthen"
        aria-label="Strengthen Cloth (K)"
        aria-pressed={sim.strengthenActive}
        title="Strengthen / Starch Pass (K)"
        onClick={sim.toggleStrengthen}
        className={`relative w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.strengthenActive
            ? 'bg-amber-500 text-neutral-950 shadow-2xs'
            : idleBtnCls
        }`}
      >
        <Shield className="w-4 h-4" />
      </button>

      {/* CLO3D Freeze Cloth */}
      <button
        type="button"
        data-testid="sim3d-toggle-freeze"
        aria-label="Freeze Garment (F)"
        aria-pressed={sim.frozenActive}
        title="Freeze Cloth Mesh (F)"
        onClick={sim.toggleFrozen}
        className={`relative w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.frozenActive
            ? 'bg-sky-500 text-white shadow-2xs'
            : idleBtnCls
        }`}
      >
        <Snowflake className="w-4 h-4" />
      </button>

      <div className={`w-5 h-px my-0.5 ${dividerCls}`} aria-hidden="true" />

      {/* 3D Sewing Seam Lines */}
      <button
        type="button"
        data-testid="sim3d-toggle-seams"
        aria-label="Toggle 3D Sewing Seam Lines"
        aria-pressed={sim.sceneVisibility.showSeamLines}
        title="3D Sewing Seam Lines"
        onClick={() => sim.toggleSceneFlag('showSeamLines')}
        className={`w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.sceneVisibility.showSeamLines
            ? isDarkStage
              ? 'bg-amber-500/25 text-amber-300'
              : 'bg-amber-50 text-amber-800 border border-amber-300'
            : idleBtnCls
        }`}
      >
        <Scissors className="w-4 h-4" />
      </button>

      {/* CLO3D Arrangement Points */}
      <button
        type="button"
        data-testid="sim3d-toggle-arrangement"
        aria-label="Toggle Arrangement Points"
        aria-pressed={sim.sceneVisibility.showArrangementPoints}
        title="Arrangement Points & Bounding Rings"
        onClick={() => sim.toggleSceneFlag('showArrangementPoints')}
        className={`w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.sceneVisibility.showArrangementPoints
            ? 'bg-sky-600 text-white'
            : idleBtnCls
        }`}
      >
        <CircleDot className="w-4 h-4" />
      </button>

      {/* Wind Fan Quick Toggle */}
      <button
        type="button"
        data-testid="sim3d-toggle-wind"
        aria-label="Toggle Studio Wind"
        aria-pressed={sim.wind.enabled}
        title={sim.wind.enabled ? `Wind Active (${sim.wind.speedMps.toFixed(1)} m/s)` : 'Enable Wind Force'}
        onClick={() => {
          const next = !sim.wind.enabled;
          sim.updateWind({ enabled: next });
          if (next && !sim.isRunning) {
            sim.setIsRunning(true);
          }
        }}
        className={`w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.wind.enabled
            ? 'bg-emerald-600 text-white'
            : idleBtnCls
        }`}
      >
        <Wind className="w-4 h-4" />
      </button>
    </div>
  );
});

CloStudioToolRail.displayName = 'CloStudioToolRail';
