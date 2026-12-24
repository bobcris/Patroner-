/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  MousePointer2,
  Move,
  Scaling,
  RotateCw,
  Shapes,
  Combine,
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
  Snowflake,
  GitCommitHorizontal,
  Wind,
  Minimize2,
  ArrowUpDown,
  Grid3x3,
  Aperture,
  Spline,
  Stamp,
  ArrowUpFromDot,
  Wand2,
  FoldHorizontal,
  ChevronRight
} from 'lucide-react';
import type { SimulationStudioTool } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

interface ToolBtnSpec {
  readonly id: SimulationStudioTool;
  readonly label: string;
  readonly hotkey?: string;
  readonly Icon: React.FC<{ className?: string }>;
  readonly accent?: string;
}

interface ToolCategorySpec {
  readonly id: string;
  readonly label: string;
  readonly tools: readonly ToolBtnSpec[];
}

const TOOL_CATEGORIES: readonly ToolCategorySpec[] = [
  {
    id: 'transform',
    label: 'Select & Transform',
    tools: [
      { id: 'select', label: 'Select / Orbit', hotkey: 'V', Icon: MousePointer2 },
      { id: 'move-3d', label: 'Move Panel 3D', Icon: Move, accent: 'bg-[#C2593F] text-white' },
      { id: 'scale-3d', label: 'Scale Panel 3D', Icon: Scaling, accent: 'bg-[#C2593F] text-white' },
      { id: 'rotate-3d', label: 'Rotate Panel 3D', Icon: RotateCw, accent: 'bg-[#C2593F] text-white' }
    ]
  },
  {
    id: 'create',
    label: 'Create & Boolean',
    tools: [
      { id: 'create-form-3d', label: 'Create 3D Form', Icon: Shapes, accent: 'bg-[#C2593F] text-white' },
      { id: 'boolean-3d', label: 'Boolean (Union / Sub / Int)', Icon: Combine, accent: 'bg-[#C2593F] text-white' }
    ]
  },
  {
    id: 'sew-lines',
    label: 'Sew, Fold & Stitch',
    tools: [
      { id: 'sew-3d', label: '3D Panel Sewing', Icon: Link2, accent: 'bg-sky-600 text-white' },
      { id: 'fold-line-3d', label: '3D Fold / Crease Line', Icon: FoldVertical, accent: 'bg-amber-600 text-white' },
      { id: 'stitch-line-3d', label: '3D Stitch Styles (14)', Icon: Spline, accent: 'bg-[#C2593F] text-white' },
      { id: 'edge-finish-3d', label: '3D Seam & Edge Finish', Icon: GitCommitHorizontal, accent: 'bg-emerald-700 text-white' },
      { id: 'seam-draw', label: 'Draw Piping / Embroidery', hotkey: '1', Icon: Spline, accent: 'bg-amber-600 text-white' },
      { id: 'tack', label: 'Tack / Baste Stitch', hotkey: 'T', Icon: Link2 }
    ]
  },
  {
    id: 'sculpt',
    label: 'Drape & Sculpt',
    tools: [
      { id: 'grab', label: 'Pull & Drape Cloth', hotkey: 'G', Icon: Hand, accent: 'bg-[#C2593F] text-white' },
      { id: 'push-cloth', label: 'Push / Lift Cloth', hotkey: '3', Icon: ArrowUpFromDot, accent: 'bg-emerald-600 text-white' },
      { id: 'smooth-unfold', label: 'Smooth / Unfold', hotkey: '4', Icon: Wand2, accent: 'bg-sky-600 text-white' },
      { id: 'pinch-fold', label: 'Pinch / Tuck Fold', hotkey: '5', Icon: FoldHorizontal, accent: 'bg-amber-600 text-white' },
      { id: 'ruffle', label: 'Ruffle / Flounce', hotkey: 'J', Icon: Waves, accent: 'bg-fuchsia-600 text-white' },
      { id: 'puff', label: 'Pneumatic Puff', hotkey: 'U', Icon: Cloud, accent: 'bg-amber-500 text-neutral-950' },
      { id: 'dart', label: 'Couture Dart Pinch', hotkey: 'H', Icon: Minimize2, accent: 'bg-teal-600 text-white' },
      { id: 'hem', label: 'Hemline Sculpt', hotkey: 'Y', Icon: ArrowUpDown, accent: 'bg-indigo-600 text-white' },
      { id: 'smock', label: 'Smocking / Pleat', hotkey: 'Q', Icon: Grid3x3, accent: 'bg-violet-600 text-white' },
      { id: 'elastic', label: 'Elastic Gather', hotkey: 'E', Icon: Shrink },
      { id: 'fold', label: 'Knife Crease Brush', hotkey: 'C', Icon: FoldVertical },
      { id: 'steam', label: 'Steam / Iron Brush', hotkey: 'S', Icon: Flame }
    ]
  },
  {
    id: 'cut-trim',
    label: 'Parts, Hardware & Cut',
    tools: [
      { id: 'fabric-part-3d', label: 'Multi-Fabric / Patchwork', Icon: Grid3x3, accent: 'bg-[#C2593F] text-white' },
      { id: 'zipper-3d', label: '3D Zipper Installer', Icon: ArrowUpDown, accent: 'bg-amber-600 text-white' },
      { id: 'button-3d', label: '3D Couture Buttons', Icon: CircleDot, accent: 'bg-amber-700 text-white' },
      { id: 'cordon-3d', label: '3D Cordon / Drawstring', Icon: Waves, accent: 'bg-teal-700 text-white' },
      { id: 'trim', label: 'Attach 3D Hardware', hotkey: 'B', Icon: Gem },
      { id: 'cinch', label: 'Cinch / Corset Belt', hotkey: 'N', Icon: CircleDot, accent: 'bg-yellow-600 text-white' },
      { id: 'cut', label: 'Scissor Slash Cut', hotkey: 'X', Icon: Scissors, accent: 'bg-rose-600 text-white' },
      { id: 'cutout', label: 'Aperture Cutout Punch', hotkey: 'Z', Icon: Aperture, accent: 'bg-rose-500 text-white' }
    ]
  },
  {
    id: 'surface',
    label: 'Paint, Motif & Wind',
    tools: [
      { id: 'paint', label: 'Paint & Gold Foil', hotkey: 'D', Icon: Paintbrush, accent: 'bg-amber-600 text-white' },
      { id: 'stamp', label: 'Motif / Logo Stamp', hotkey: '2', Icon: Stamp, accent: 'bg-purple-600 text-white' },
      { id: 'chalk', label: 'Tailor Chalk Line', hotkey: 'L', Icon: Pencil, accent: 'bg-sky-600 text-white' },
      { id: 'wet', label: 'Wet / Rain Brush', hotkey: 'I', Icon: Droplets, accent: 'bg-blue-600 text-white' },
      { id: 'blower', label: 'Wind Blower Wand', hotkey: 'O', Icon: Tornado, accent: 'bg-emerald-600 text-white' }
    ]
  },
  {
    id: 'pin-measure',
    label: 'Pin & Measure',
    tools: [
      { id: 'pin', label: 'Dressmaker Pin', hotkey: 'P', Icon: Pin },
      { id: 'measure', label: '3D Tape Measure', hotkey: 'M', Icon: Ruler }
    ]
  }
];

/**
 * Clean Single-Column Categorized 3D Atelier Tool Rail with Popout Flyout Menus.
 * Replaces overcrowded multi-column icon walls with crisp categorized studio menus.
 */
export const CloStudioToolRail: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const [openCatId, setOpenCatId] = useState<string | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openCatId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenCatId(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openCatId]);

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
      ref={railRef}
      data-testid="sim3d-clo-tool-rail"
      role="toolbar"
      aria-label="3D Couture Creative Authoring & CAD Tools"
      aria-orientation="vertical"
      className={`pointer-events-auto absolute left-2.5 top-[52px] z-20 flex flex-col items-center gap-1 p-1 rounded-sm border shadow-sm ${surfaceCls}`}
    >
      {/* 7 Categorized Tool Groups with Popout Flyout Menus */}
      {TOOL_CATEGORIES.map(cat => {
        const activeSub = cat.tools.find(t => t.id === sim.studioTool);
        const displaySpec = activeSub ?? cat.tools[0];
        const DisplayIcon = displaySpec.Icon;
        const isOpen = openCatId === cat.id;

        return (
          <div key={cat.id} className="relative">
            <button
              type="button"
              data-testid={`sim3d-rail-cat-${cat.id}`}
              aria-label={cat.label}
              aria-expanded={isOpen}
              title={activeSub ? `${cat.label}: ${activeSub.label}` : cat.label}
              onClick={() => setOpenCatId(prev => (prev === cat.id ? null : cat.id))}
              className={`relative w-8 h-8 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
                activeSub
                  ? (activeSub.accent ?? 'bg-[#C2593F] text-white') + ' shadow-2xs'
                  : isOpen
                    ? isDarkStage
                      ? 'bg-neutral-800 text-white'
                      : 'bg-neutral-200 text-neutral-950'
                    : idleBtnCls
              }`}
            >
              <DisplayIcon className="w-4 h-4" />
              <ChevronRight
                className={`w-2.5 h-2.5 absolute bottom-0.5 right-0 ${
                  activeSub ? 'opacity-85' : 'opacity-40'
                }`}
              />
            </button>

            {isOpen && (
              <div
                data-testid={`sim3d-rail-flyout-${cat.id}`}
                className={`absolute left-[38px] top-0 min-w-[192px] rounded-sm border shadow-lg p-1.5 z-30 flex flex-col gap-0.5 ${surfaceCls}`}
              >
                <div className="px-2 py-0.5 text-[9px] font-mono uppercase tracking-wider opacity-55">
                  {cat.label}
                </div>
                {cat.tools.map(({ id, label, hotkey, Icon, accent }) => {
                  const active = sim.studioTool === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`sim3d-tool-${id}`}
                      aria-pressed={active}
                      onClick={() => {
                        sim.setStudioTool(id);
                        setOpenCatId(null);
                      }}
                      className={`h-7 px-2 rounded-xs text-[11px] font-medium flex items-center justify-between gap-3 cursor-pointer transition-colors whitespace-nowrap ${
                        active ? (accent ?? 'bg-[#C2593F] text-white') : idleBtnCls
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </span>
                      {hotkey && (
                        <span
                          className={`text-[9px] font-mono ${active ? 'opacity-85' : 'opacity-45'}`}
                        >
                          {hotkey}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className={`w-6 h-px my-0.5 ${dividerCls}`} aria-hidden="true" />

      {/* Compact Essential Studio Toggles */}
      <button
        type="button"
        data-testid="sim3d-rail-symmetry"
        aria-label="Toggle Left-Right Bilateral Symmetry Mirror"
        aria-pressed={sim.symmetryMirror}
        title={sim.symmetryMirror ? 'Symmetry Mirror: ON (L↔R)' : 'Symmetry Mirror: OFF'}
        onClick={sim.toggleSymmetryMirror}
        className={`w-8 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.symmetryMirror ? 'bg-sky-600 text-white shadow-2xs' : idleBtnCls
        }`}
      >
        <FlipHorizontal2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        data-testid="sim3d-toggle-arrange"
        aria-label="Explode Panels to 3D Arrangement (A)"
        aria-pressed={sim.arrangedExploded}
        title="Arrange / Explode 3D Panels (A)"
        onClick={sim.explodePanelsToArrangement}
        className={`w-8 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.arrangedExploded ? 'bg-sky-600 text-white shadow-2xs' : idleBtnCls
        }`}
      >
        <Expand className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        data-testid="sim3d-toggle-freeze"
        aria-label="Freeze Garment (F)"
        aria-pressed={sim.frozenActive}
        title="Freeze Cloth Mesh (F)"
        onClick={sim.toggleFrozen}
        className={`w-8 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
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
        className={`w-8 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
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
        className={`w-8 h-7 rounded-xs flex items-center justify-center cursor-pointer transition-colors ${
          sim.wind.enabled ? 'bg-emerald-600 text-white' : idleBtnCls
        }`}
      >
        <Wind className="w-3.5 h-3.5" />
      </button>
    </div>
  );
});

CloStudioToolRail.displayName = 'CloStudioToolRail';
