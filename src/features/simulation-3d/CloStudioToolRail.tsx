/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  MousePointer2,
  Hand,
  Scissors,
  Paintbrush,
  Pencil,
  Waves,
  Cloud,
  CircleDot,
  Tornado,
  Droplets,
  Shrink,
  FoldVertical,
  Flame,
  Pin,
  Link2,
  Gem,
  Ruler,
  FlipHorizontal2,
  Expand,
  Shield,
  Snowflake,
  GitCommitHorizontal,
  Crosshair,
  Wind,
  Minimize2,
  ArrowUpDown,
  Grid3x3,
  Aperture,
  Spline,
  Stamp,
  ArrowUpFromDot,
  Wand2,
  FoldHorizontal
} from 'lucide-react';
import type { SimulationStudioTool } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

interface ToolBtnSpec {
  readonly id: SimulationStudioTool;
  readonly label: string;
  readonly hotkey: string;
  readonly Icon: React.FC<{ className?: string }>;
  readonly accent?: string;
}

const CREATIVE_STUDIO_TOOLS: readonly ToolBtnSpec[] = [
  { id: 'select', label: 'Select / Orbit', hotkey: 'V', Icon: MousePointer2 },
  { id: 'grab', label: 'Pull & Drape Cloth', hotkey: 'G', Icon: Hand, accent: 'bg-[#C2593F] text-white' },
  { id: 'push-cloth', label: '3D Push / Lift Out Cloth', hotkey: '3', Icon: ArrowUpFromDot, accent: 'bg-emerald-600 text-white' },
  { id: 'smooth-unfold', label: '3D Smooth / Unfold Creases', hotkey: '4', Icon: Wand2, accent: 'bg-sky-600 text-white' },
  { id: 'pinch-fold', label: '3D Pinch / Tuck Fold', hotkey: '5', Icon: FoldHorizontal, accent: 'bg-amber-600 text-white' },
  { id: 'cut', label: '3D Scissor / Slash Cut', hotkey: 'X', Icon: Scissors, accent: 'bg-rose-600 text-white' },
  { id: 'cutout', label: '3D Couture Cutout Punch', hotkey: 'Z', Icon: Aperture, accent: 'bg-rose-500 text-white' },
  { id: 'paint', label: '3D Paint & Gold Foil Brush', hotkey: 'D', Icon: Paintbrush, accent: 'bg-amber-600 text-white' },
  { id: 'seam-draw', label: '3D Seam & Piping Line', hotkey: '1', Icon: Spline, accent: 'bg-amber-600 text-white' },
  { id: 'stamp', label: '3D Motif & Artwork Stamp', hotkey: '2', Icon: Stamp, accent: 'bg-purple-600 text-white' },
  { id: 'chalk', label: '3D Tailor Chalk Style Line', hotkey: 'L', Icon: Pencil, accent: 'bg-sky-600 text-white' },
  { id: 'ruffle', label: '3D Ruffle / Flounce Grow', hotkey: 'J', Icon: Waves, accent: 'bg-fuchsia-600 text-white' },
  { id: 'puff', label: '3D Pneumatic Puff Sculpt', hotkey: 'U', Icon: Cloud, accent: 'bg-amber-500 text-neutral-950' },
  { id: 'cinch', label: '3D Cinch / Corset Belt', hotkey: 'N', Icon: CircleDot, accent: 'bg-yellow-600 text-white' },
  { id: 'blower', label: '3D Wind Blower / Vortex Wand', hotkey: 'O', Icon: Tornado, accent: 'bg-emerald-600 text-white' },
  { id: 'wet', label: '3D Wet / Rain Soak Brush', hotkey: 'I', Icon: Droplets, accent: 'bg-blue-600 text-white' },
  { id: 'dart', label: '3D Couture Dart / Pinch-Tailor', hotkey: 'H', Icon: Minimize2, accent: 'bg-teal-600 text-white' },
  { id: 'hem', label: '3D Interactive Hemline Sculpt', hotkey: 'Y', Icon: ArrowUpDown, accent: 'bg-indigo-600 text-white' },
  { id: 'smock', label: '3D Smocking / Origami Pleat', hotkey: 'Q', Icon: Grid3x3, accent: 'bg-violet-600 text-white' },
  { id: 'elastic', label: 'Elastic Gather / Ruche', hotkey: 'E', Icon: Shrink },
  { id: 'fold', label: 'Fold / Knife Crease', hotkey: 'C', Icon: FoldVertical },
  { id: 'steam', label: 'Steam / Iron Brush', hotkey: 'S', Icon: Flame },
  { id: 'pin', label: 'Dressmaker Pin', hotkey: 'P', Icon: Pin },
  { id: 'tack', label: 'Tack / Baste Stitch', hotkey: 'T', Icon: Link2 },
  { id: 'trim', label: 'Attach 3D Trim Hardware', hotkey: 'B', Icon: Gem },
  { id: 'measure', label: '3D Tailor Tape Measure', hotkey: 'M', Icon: Ruler }
];

/**
 * Floating Left 2-Column Creative 3D Fashion Authoring & Physics Tool Matrix.
 * Compact, zero-text visual icon rail with crisp hotkey glyphs that fits comfortably
 * inside any desktop viewport height without vertical overflow.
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
      aria-label="3D Couture Creative Authoring & Physics Tools"
      aria-orientation="vertical"
      className={`pointer-events-auto absolute left-3 top-[56px] z-10 flex flex-col items-center gap-1 p-1 rounded-sm border shadow-sm ${surfaceCls}`}
    >
      {/* 17 Interactive 3D Creative & Construction Tools + Symmetry Mirror (9x2 Grid) */}
      <div className="grid grid-cols-2 gap-0.5">
        {CREATIVE_STUDIO_TOOLS.map(({ id, label, hotkey, Icon, accent }) => {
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
              className={`relative w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
                active ? (accent ?? 'bg-[#C2593F] text-white') + ' shadow-2xs' : idleBtnCls
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span
                className={`absolute bottom-0 right-0.5 text-[7px] font-mono leading-none ${
                  active ? 'opacity-90' : 'opacity-45'
                }`}
              >
                {hotkey}
              </span>
            </button>
          );
        })}

        {/* 18th Slot: Bilateral L<->R Symmetry Mirror Quick Toggle */}
        <button
          type="button"
          data-testid="sim3d-rail-symmetry"
          aria-label="Toggle Left-Right Bilateral Symmetry Mirror"
          aria-pressed={sim.symmetryMirror}
          title={sim.symmetryMirror ? 'Symmetry Mirror: ON (L↔R)' : 'Symmetry Mirror: OFF'}
          onClick={sim.toggleSymmetryMirror}
          className={`relative w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.symmetryMirror ? 'bg-sky-600 text-white shadow-2xs' : idleBtnCls
          }`}
        >
          <FlipHorizontal2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className={`w-12 h-px my-0.5 ${dividerCls}`} aria-hidden="true" />

      {/* 6 Compact Studio State & Physics Toggles (3x2 Grid) */}
      <div className="grid grid-cols-2 gap-0.5">
        <button
          type="button"
          data-testid="sim3d-toggle-arrange"
          aria-label="Explode Panels to 3D Arrangement (A)"
          aria-pressed={sim.arrangedExploded}
          title="Arrange / Explode 3D Panels (A)"
          onClick={sim.explodePanelsToArrangement}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.arrangedExploded ? 'bg-sky-600 text-white shadow-2xs' : idleBtnCls
          }`}
        >
          <Expand className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          data-testid="sim3d-toggle-strengthen"
          aria-label="Strengthen Cloth (K)"
          aria-pressed={sim.strengthenActive}
          title="Strengthen / Starch Pass (K)"
          onClick={sim.toggleStrengthen}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.strengthenActive ? 'bg-amber-500 text-neutral-950 shadow-2xs' : idleBtnCls
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          data-testid="sim3d-toggle-freeze"
          aria-label="Freeze Garment (F)"
          aria-pressed={sim.frozenActive}
          title="Freeze Cloth Mesh (F)"
          onClick={sim.toggleFrozen}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.frozenActive ? 'bg-sky-500 text-white shadow-2xs' : idleBtnCls
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          data-testid="sim3d-toggle-seams"
          aria-label="Toggle 3D Topstitch Seam Lines"
          aria-pressed={sim.sceneVisibility.showSeamLines}
          title="3D Topstitch Seam Lines"
          onClick={() => sim.toggleSceneFlag('showSeamLines')}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.sceneVisibility.showSeamLines
              ? isDarkStage
                ? 'bg-amber-500/25 text-amber-300'
                : 'bg-amber-50 text-amber-800 border border-amber-300'
              : idleBtnCls
          }`}
        >
          <GitCommitHorizontal className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          data-testid="sim3d-toggle-arrangement"
          aria-label="Toggle Arrangement Points"
          aria-pressed={sim.sceneVisibility.showArrangementPoints}
          title="Arrangement Points & Bounding Rings"
          onClick={() => sim.toggleSceneFlag('showArrangementPoints')}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.sceneVisibility.showArrangementPoints ? 'bg-sky-600 text-white' : idleBtnCls
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          data-testid="sim3d-toggle-wind"
          aria-label="Toggle Studio Wind"
          aria-pressed={sim.wind.enabled}
          title={
            sim.wind.enabled
              ? `Wind Active (${sim.wind.speedMps.toFixed(1)} m/s)`
              : 'Enable Wind Force'
          }
          onClick={() => {
            const next = !sim.wind.enabled;
            sim.updateWind({ enabled: next });
            if (next && !sim.isRunning) {
              sim.setIsRunning(true);
            }
          }}
          className={`w-7 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
            sim.wind.enabled ? 'bg-emerald-600 text-white' : idleBtnCls
          }`}
        >
          <Wind className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

CloStudioToolRail.displayName = 'CloStudioToolRail';
