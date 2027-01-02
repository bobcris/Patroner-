/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Undo2,
  Redo2,
  ClipboardCheck,
  GitBranch,
  CornerUpLeft,
  Shirt,
  Layers,
  Circle,
  Eye,
  Grid,
  Activity,
  Scissors,
  Footprints,
  LayoutGrid,
  RefreshCcw,
  Camera,
  Bone,
  Shield,
  Sparkles,
  SlidersHorizontal,
  Clapperboard,
  ChevronDown,
  Microscope
} from 'lucide-react';
import type { SimulationVisualizationMode } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

const SURFACE_MODES: ReadonlyArray<{
  readonly id: SimulationVisualizationMode;
  readonly label: string;
  readonly Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'pbr-fabric', label: 'Textured', Icon: Shirt },
  { id: 'thick-surface', label: 'Thick', Icon: Layers },
  { id: 'monochrome', label: 'Clay', Icon: Circle },
  { id: 'translucent', label: 'X-Ray', Icon: Eye },
  { id: 'wireframe', label: 'Mesh', Icon: Grid }
];

const FIT_MAP_MODES: ReadonlyArray<{
  readonly id: SimulationVisualizationMode;
  readonly label: string;
}> = [
  { id: 'stress', label: 'Stress' },
  { id: 'strain', label: 'Strain' },
  { id: 'pressure', label: 'Pressure' },
  { id: 'ease', label: 'Fit Ease' }
];

/**
 * Floating 3D Simulation Transport, Undo/Redo, Live Sewing, View Menu & 2D Split HUD.
 * Clean single-row layout with solid popover menus (ZERO backdrop-blur, ZERO wrapping).
 */
export const SimulationTransportHud: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const displayMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target as Node)) {
        setDisplayMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [displayMenuOpen]);

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';

  const clusterCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-800';
  const dividerCls = isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200';
  const idleBtnCls = isDarkStage
    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950';

  const compactSplit = sim.showPatternMiniMap;
  const activeSurface = SURFACE_MODES.find(m => m.id === sim.visualizationMode);
  const activeFit = FIT_MAP_MODES.find(m => m.id === sim.visualizationMode);
  const activeViewLabel = activeFit ? activeFit.label : activeSurface?.label ?? 'View';

  return (
    <div
      data-testid="sim3d-transport-hud"
      className="pointer-events-none absolute top-2.5 inset-x-2.5 z-20 flex flex-nowrap items-center justify-between gap-1.5"
    >
      {/* Top-Left Cluster: Transport + Undo/Redo + Live Sew + Walk + Bake + Display Menu */}
      <div
        className={`pointer-events-auto flex items-center gap-0.5 border shadow-sm rounded-sm px-1.5 py-1 min-w-0 ${clusterCls}`}
      >
        <button
          type="button"
          data-testid="sim3d-play-pause-btn"
          onClick={sim.togglePlayPause}
          title="Play / Pause Cloth Simulation (Space)"
          className={`h-6 ${compactSplit ? 'px-1.5' : 'px-2'} rounded-xs text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            sim.isRunning
              ? 'bg-[#C2593F] text-white hover:bg-[#AA4A33]'
              : isDarkStage
                ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
                : 'bg-neutral-900 text-white hover:bg-neutral-800'
          }`}
        >
          {sim.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          <span>{sim.isRunning ? 'Pause' : 'Drape'}</span>
        </button>

        <button
          type="button"
          data-testid="sim3d-reset-btn"
          onClick={sim.resetSimulation}
          title="Reset 3D Arrangement (R)"
          className={`h-6 w-6 rounded-xs flex items-center justify-center cursor-pointer shrink-0 ${idleBtnCls}`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <div className={`h-4 w-px mx-0.5 shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Unified 2D/3D Undo & Redo */}
        <button
          type="button"
          data-testid="sim3d-undo-btn"
          disabled={!sim.canUndo}
          onClick={sim.undoPatternEdit}
          title={sim.undoLabel ? `Undo: ${sim.undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
          className={`h-6 w-6 rounded-xs flex items-center justify-center cursor-pointer disabled:opacity-35 shrink-0 ${idleBtnCls}`}
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          data-testid="sim3d-redo-btn"
          disabled={!sim.canRedo}
          onClick={sim.redoPatternEdit}
          title={sim.redoLabel ? `Redo: ${sim.redoLabel} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'}
          className={`h-6 w-6 rounded-xs flex items-center justify-center cursor-pointer disabled:opacity-35 shrink-0 ${idleBtnCls}`}
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className={`h-4 w-px mx-0.5 shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Live 3D Panel Sewing */}
        <button
          type="button"
          data-testid="sim3d-live-sew-btn"
          onClick={sim.triggerLiveSewPanels}
          title="Live 3D Panel Sewing — Stitch arranged pattern panels together"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            sim.arrangedExploded && sim.metrics.sewingClosurePct < 99
              ? 'bg-sky-600 text-white hover:bg-sky-700'
              : idleBtnCls
          }`}
        >
          <Scissors className="w-3 h-3" />
          {!compactSplit && <span>Sew</span>}
        </button>

        {/* Runway Walk Animation */}
        <button
          type="button"
          data-testid="sim3d-walk-cycle-btn"
          aria-pressed={sim.walkCycleActive}
          onClick={sim.toggleWalkCycle}
          title="Runway Catwalk Walk Animation (W)"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            sim.walkCycleActive ? 'bg-emerald-600 text-white hover:bg-emerald-700' : idleBtnCls
          }`}
        >
          <Footprints className="w-3 h-3" />
          {!compactSplit && <span>Walk</span>}
        </button>

        {/* Bake Cache */}
        <button
          type="button"
          data-testid="sim3d-bake-toggle-btn"
          aria-pressed={sim.bakeBarOpen || sim.bakeSummary.status !== 'idle'}
          onClick={sim.toggleBakeBar}
          title="Bake Cloth Simulation on Max Quality for Smooth 60 FPS Playback"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            sim.bakeSummary.status === 'baking'
              ? 'bg-[#C2593F] text-white'
              : sim.bakeSummary.status === 'ready'
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : sim.bakeBarOpen
                  ? isDarkStage
                    ? 'bg-neutral-100 text-neutral-950'
                    : 'bg-neutral-900 text-white'
                  : idleBtnCls
          }`}
        >
          <Clapperboard className="w-3 h-3" />
          {(!compactSplit || sim.bakeSummary.status === 'baking') && (
            <span>
              {sim.bakeSummary.status === 'baking'
                ? `${Math.round(
                    (sim.bakeSummary.frameCount / Math.max(1, sim.bakeSummary.targetFrameCount)) * 100
                  )}%`
                : sim.bakeSummary.status === 'ready'
                  ? 'Baked'
                  : 'Bake'}
            </span>
          )}
        </button>

        <div className={`h-4 w-px mx-0.5 shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Grouped View / Surface / Fit Map / Overlays Dropdown Menu */}
        <div ref={displayMenuRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="sim3d-display-menu-btn"
            aria-expanded={displayMenuOpen}
            onClick={() => setDisplayMenuOpen(v => !v)}
            title="Surface Modes, Fit Maps & Scene Overlays"
            className={`h-6 ${compactSplit ? 'px-1.5' : 'px-2'} rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              activeFit
                ? 'bg-[#C2593F] text-white'
                : displayMenuOpen
                  ? isDarkStage
                    ? 'bg-neutral-800 text-white'
                    : 'bg-neutral-200 text-neutral-950'
                  : idleBtnCls
            }`}
          >
            {activeFit ? <Activity className="w-3 h-3" /> : <Shirt className="w-3 h-3" />}
            {!compactSplit && <span>{activeViewLabel}</span>}
            <ChevronDown className="w-2.5 h-2.5 opacity-70" />
          </button>

          {displayMenuOpen && (
            <div
              data-testid="sim3d-display-menu"
              className={`absolute ${compactSplit ? 'right-0' : 'left-0'} top-7.5 w-60 rounded-sm border shadow-lg p-2 z-40 space-y-2 text-[10.5px] ${clusterCls}`}
            >
              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider opacity-55 mb-1">
                  Surface Shading
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {SURFACE_MODES.map(({ id, label, Icon }) => {
                    const active = sim.visualizationMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`sim3d-vis-${id}`}
                        aria-pressed={active}
                        onClick={() => sim.setVisualizationMode(id)}
                        className={`h-6 px-1.5 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : isDarkStage
                              ? 'border-neutral-700 hover:bg-neutral-800'
                              : 'border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        <Icon className="w-3 h-3 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`h-px ${dividerCls}`} />

              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider opacity-55 mb-1">
                  Diagnostic Fit Maps
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {FIT_MAP_MODES.map(mode => {
                    const active = sim.visualizationMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        data-testid={`sim3d-vis-${mode.id}`}
                        aria-pressed={active}
                        onClick={() => sim.setVisualizationMode(mode.id)}
                        className={`h-6 px-2 rounded-xs border text-[10px] font-mono cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#C2593F] text-white border-[#C2593F]'
                            : isDarkStage
                              ? 'border-neutral-700 hover:bg-neutral-800'
                              : 'border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`h-px ${dividerCls}`} />

              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider opacity-55 mb-1">
                  Stage & Avatar Actions
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    data-testid="sim3d-autofit-btn"
                    onClick={() => {
                      sim.autoFitGarment();
                      setDisplayMenuOpen(false);
                    }}
                    className={`h-6 px-2 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      isDarkStage ? 'border-neutral-700 hover:bg-neutral-800' : 'border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#C2593F]" />
                    <span>Auto-Fit</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-twirl-btn"
                    onClick={() => {
                      sim.triggerTwirl(9.5);
                      setDisplayMenuOpen(false);
                    }}
                    className={`h-6 px-2 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      isDarkStage ? 'border-neutral-700 hover:bg-neutral-800' : 'border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    <RefreshCcw className="w-3 h-3" />
                    <span>Twirl</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-hud-collider-btn"
                    aria-pressed={sim.sceneVisibility.showCollisionMesh}
                    onClick={() => sim.toggleSceneFlag('showCollisionMesh')}
                    className={`h-6 px-2 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      sim.sceneVisibility.showCollisionMesh
                        ? 'bg-cyan-600 text-white border-cyan-600'
                        : isDarkStage
                          ? 'border-neutral-700 hover:bg-neutral-800'
                          : 'border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    <Shield className="w-3 h-3" />
                    <span>Collider</span>
                  </button>
                  {sim.riggedAvatarPreset !== 'dress-form' && (
                    <button
                      type="button"
                      data-testid="sim3d-hud-rig-btn"
                      aria-pressed={sim.showSkeleton}
                      onClick={sim.toggleShowSkeleton}
                      className={`h-6 px-2 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                        sim.showSkeleton
                          ? 'bg-sky-600 text-white border-sky-600'
                          : isDarkStage
                            ? 'border-neutral-700 hover:bg-neutral-800'
                            : 'border-neutral-200 hover:bg-neutral-100'
                      }`}
                    >
                      <Bone className="w-3 h-3" />
                      <span>Rig X-Ray</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="sim3d-snap-look-btn"
                    onClick={() => {
                      sim.saveVisualSnapshot();
                      setDisplayMenuOpen(false);
                    }}
                    className={`h-6 px-2 rounded-xs border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                      isDarkStage ? 'border-neutral-700 hover:bg-neutral-800' : 'border-neutral-200 hover:bg-neutral-100'
                    }`}
                  >
                    <Camera className="w-3 h-3" />
                    <span>Snap Look</span>
                  </button>
                  <button
                    type="button"
                    data-testid="sim3d-open-benchmarks-btn"
                    onClick={() => {
                      sim.toggleBenchmarksDrawer();
                      setDisplayMenuOpen(false);
                    }}
                    className={`h-6 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                      sim.benchmarksDrawerOpen
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100'
                    }`}
                  >
                    <ClipboardCheck className="w-3 h-3" />
                    <span>AC-09</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Cluster: Active Flags + 2D Editor Split Toggle + Proposal + Settings */}
      <div
        className={`pointer-events-auto flex items-center gap-1 border shadow-sm rounded-sm px-1.5 py-1 shrink-0 ${clusterCls}`}
      >
        {sim.frozenActive && (
          <span className="h-5 px-1.5 rounded-xs bg-sky-500 text-white text-[9px] font-mono font-semibold inline-flex items-center whitespace-nowrap">
            FROZEN
          </span>
        )}
        {sim.pendingTackVertex !== null && (
          <span className="h-5 px-1.5 rounded-xs bg-amber-600 text-white text-[9px] font-mono font-semibold inline-flex items-center whitespace-nowrap">
            TACK: 2ND
          </span>
        )}
        {sim.pendingMeasureVertex !== null && (
          <span className="h-5 px-1.5 rounded-xs bg-yellow-500 text-neutral-950 text-[9px] font-mono font-semibold inline-flex items-center whitespace-nowrap">
            TAPE: 2ND
          </span>
        )}

        {/* CLO3D 2D Pattern & Sewing Editor Split Toggle */}
        <button
          type="button"
          data-testid="sim3d-toggle-2d-map"
          aria-pressed={sim.showPatternMiniMap}
          onClick={sim.togglePatternMiniMap}
          title="Open / Close 2D Pattern & Sewing Editor"
          className={`h-6 ${compactSplit ? 'px-1.5' : 'px-2'} rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
            sim.showPatternMiniMap ? 'bg-[#C2593F] text-white' : idleBtnCls
          }`}
        >
          <LayoutGrid className="w-3 h-3" />
          <span>{compactSplit ? '2D' : '2D Pattern'}</span>
        </button>

        {/* Multiscale Fabric Structure & Textile Laboratory */}
        <button
          type="button"
          data-testid="sim3d-open-textile-lab-btn"
          aria-pressed={sim.textileLabOpen}
          onClick={sim.toggleTextileLab}
          title="Open Patroner Multiscale Textile Structure Laboratory (FSSE)"
          className={`h-6 ${compactSplit ? 'px-1.5' : 'px-2'} rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
            sim.textileLabOpen ? 'bg-[#C2593F] text-white' : idleBtnCls
          }`}
        >
          <Microscope className="w-3 h-3" />
          <span>{compactSplit ? 'Lab' : 'Textile Lab'}</span>
        </button>

        {!compactSplit &&
          (sim.meshSource === 'proposal-preview' ? (
            <button
              type="button"
              data-testid="sim3d-return-baseline-btn"
              onClick={sim.returnToBaseline}
              className="h-6 px-1.5 rounded-xs bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <CornerUpLeft className="w-3 h-3" />
              <span>Base</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="sim3d-proposal-preview-btn"
              onClick={sim.enterProposalPreview}
              title="Opt-in advisory preview of Pattern Atelier proposal"
              className={`h-6 w-6 rounded-xs inline-flex items-center justify-center cursor-pointer ${idleBtnCls}`}
            >
              <GitBranch className="w-3 h-3" />
            </button>
          ))}

        <button
          type="button"
          data-testid="sim3d-open-settings-btn"
          aria-haspopup="dialog"
          aria-expanded={sim.settingsMenuOpen}
          onClick={() => sim.openSettingsMenu()}
          title="3D Simulation Performance, Solver & Collision Settings"
          className={`h-6 ${compactSplit ? 'w-6 justify-center' : 'px-2'} rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            sim.settingsMenuOpen
              ? 'bg-[#C2593F] text-white border-[#C2593F]'
              : isDarkStage
                ? 'bg-neutral-800 border-neutral-600 text-neutral-100 hover:bg-neutral-700'
                : 'bg-neutral-50 border-neutral-300 text-neutral-800 hover:bg-neutral-100'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" />
          {!compactSplit && <span>Settings</span>}
        </button>
      </div>
    </div>
  );
});

SimulationTransportHud.displayName = 'SimulationTransportHud';
