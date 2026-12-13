/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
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
  Clapperboard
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
  { id: 'pressure', label: 'Press' },
  { id: 'ease', label: 'Fit' }
];

/**
 * Floating 3D Simulation Transport, Live Sewing, Runway Walk, Surface & Fit-Map HUD.
 * Crisp solid surfaces (ZERO backdrop-blur over WebGL) with visual-first controls.
 */
export const SimulationTransportHud: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';

  const clusterCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-800';
  const dividerCls = isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200';
  const idleBtnCls = isDarkStage
    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
    : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950';

  const compactSplit = sim.showPatternMiniMap;

  return (
    <div
      data-testid="sim3d-transport-hud"
      className="pointer-events-none absolute top-2.5 inset-x-3 z-10 flex flex-nowrap items-center justify-between gap-1.5"
    >
      {/* Top-Left Cluster: Drape, Live Sew, Runway Walk, Rig, Twirl, Reset + Surface + 4 Fit Maps */}
      <div className={`pointer-events-auto flex items-center gap-0.5 border shadow-sm rounded-sm px-1.5 py-1 min-w-0 ${clusterCls}`}>
        <button
          type="button"
          data-testid="sim3d-play-pause-btn"
          onClick={sim.togglePlayPause}
          title="Play / Pause Cloth Simulation (Space)"
          className={`h-6 px-2 rounded-xs text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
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

        {/* One-Click Exact Avatar Auto-Fit & Damped Settle */}
        {!compactSplit && (
          <button
            type="button"
            data-testid="sim3d-autofit-btn"
            onClick={sim.autoFitGarment}
            title="Auto-Fit & Tailor Garment to Active Avatar Surface"
            className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${idleBtnCls}`}
          >
            <Sparkles className="w-3 h-3 text-[#C2593F]" />
            <span className="hidden 2xl:inline">Auto-Fit</span>
          </button>
        )}

        {/* CLO3D Live 3D Panel Sewing Trigger */}
        <button
          type="button"
          data-testid="sim3d-live-sew-btn"
          onClick={sim.triggerLiveSewPanels}
          title="Live 3D Panel Sewing — Stitch arranged pattern panels together"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            sim.arrangedExploded && sim.metrics.sewingClosurePct < 99
              ? 'bg-sky-600 text-white hover:bg-sky-700'
              : idleBtnCls
          }`}
        >
          <Scissors className="w-3 h-3" />
          <span className="hidden 2xl:inline">Sew</span>
        </button>

        {/* CLO3D Runway Catwalk Walk Cycle Toggle */}
        <button
          type="button"
          data-testid="sim3d-walk-cycle-btn"
          aria-pressed={sim.walkCycleActive}
          onClick={sim.toggleWalkCycle}
          title="Runway Catwalk Walk Animation (W)"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            sim.walkCycleActive ? 'bg-emerald-600 text-white hover:bg-emerald-700' : idleBtnCls
          }`}
        >
          <Footprints className="w-3 h-3" />
          <span className="hidden 2xl:inline">Walk</span>
        </button>

        {/* X-Ray Skeleton Rig Overlay Quick Toggle */}
        {!compactSplit && sim.riggedAvatarPreset !== 'dress-form' && (
          <button
            type="button"
            data-testid="sim3d-hud-rig-btn"
            aria-pressed={sim.showSkeleton}
            onClick={sim.toggleShowSkeleton}
            title="Toggle X-Ray Skeleton Rig Overlay"
            className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              sim.showSkeleton ? 'bg-sky-600 text-white hover:bg-sky-700' : idleBtnCls
            }`}
          >
            <Bone className="w-3 h-3" />
            <span className="hidden 2xl:inline">Rig</span>
          </button>
        )}

        {/* Live 3D Avatar Collision Mesh (BVH + Capsules) Overlay Toggle */}
        {!compactSplit && (
          <button
            type="button"
            data-testid="sim3d-hud-collider-btn"
            aria-pressed={sim.sceneVisibility.showCollisionMesh}
            onClick={() => sim.toggleSceneFlag('showCollisionMesh')}
            title="Show/Hide Live Avatar Collision Mesh (Cyan = BVH Skin Surface, Amber = Core Capsules, Violet = Arms)"
            className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              sim.sceneVisibility.showCollisionMesh
                ? 'bg-cyan-600 text-white hover:bg-cyan-700'
                : idleBtnCls
            }`}
          >
            <Shield className="w-3 h-3" />
            <span className="hidden 2xl:inline">Collider</span>
          </button>
        )}

        {/* Centrifugal Twirl Impulse Burst */}
        {!compactSplit && (
          <button
            type="button"
            data-testid="sim3d-twirl-btn"
            onClick={() => sim.triggerTwirl(9.5)}
            title="Centrifugal Runway Twirl Spin Impulse"
            className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              sim.metrics.twirlRpm > 4 ? 'bg-fuchsia-600 text-white hover:bg-fuchsia-700' : idleBtnCls
            }`}
          >
            <RefreshCcw className="w-3 h-3" />
            <span className="hidden 2xl:inline">Twirl</span>
          </button>
        )}

        {/* Max-Quality Bake Simulation & 60 FPS Cache Toggle */}
        <button
          type="button"
          data-testid="sim3d-bake-toggle-btn"
          aria-pressed={sim.bakeBarOpen || sim.bakeSummary.status !== 'idle'}
          onClick={sim.toggleBakeBar}
          title="Bake Cloth Simulation on Max Quality for Smooth 60 FPS Playback"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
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
          <span>
            {sim.bakeSummary.status === 'baking'
              ? `${Math.round(
                  (sim.bakeSummary.frameCount / Math.max(1, sim.bakeSummary.targetFrameCount)) * 100
                )}%`
              : sim.bakeSummary.status === 'ready'
                ? 'Baked'
                : 'Bake'}
          </span>
        </button>

        <button
          type="button"
          data-testid="sim3d-reset-btn"
          onClick={sim.resetSimulation}
          title="Reset 3D Arrangement (R)"
          className={`h-6 w-6 rounded-xs flex items-center justify-center cursor-pointer ${idleBtnCls}`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {!compactSplit && (
          <>
            <div className={`h-4 w-px mx-0.5 ${dividerCls}`} aria-hidden="true" />

            {/* CLO3D Surface Render Modes */}
            <div role="group" aria-label="3D Garment Surface Mode" className="flex items-center gap-0.5">
              {SURFACE_MODES.map(({ id, label, Icon }) => {
                const active = sim.visualizationMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`sim3d-vis-${id}`}
                    aria-pressed={active}
                    title={label}
                    onClick={() => sim.setVisualizationMode(id)}
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? isDarkStage
                          ? 'bg-neutral-100 text-neutral-950'
                          : 'bg-neutral-900 text-white'
                        : idleBtnCls
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="hidden 2xl:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className={`h-4 w-px mx-0.5 ${dividerCls}`} aria-hidden="true" />

            {/* CLO3D 4 Diagnostic Fit Maps */}
            <div role="group" aria-label="CLO3D Fit Maps" className="flex items-center gap-0.5">
              <Activity className="w-3 h-3 opacity-45 mr-0.5 hidden sm:block" />
              {FIT_MAP_MODES.map(mode => {
                const active = sim.visualizationMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-testid={`sim3d-vis-${mode.id}`}
                    aria-pressed={active}
                    title={`${mode.label} Fit Map`}
                    onClick={() => sim.setVisualizationMode(mode.id)}
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-mono font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      active ? 'bg-[#C2593F] text-white' : idleBtnCls
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Top-Right Cluster: Active Tool Flags + 2D Editor + Proposal Preview + AC-09 + Settings */}
      <div className={`pointer-events-auto flex items-center gap-1 border shadow-sm rounded-sm px-1.5 py-1 shrink-0 ${clusterCls}`}>
        {sim.strengthenActive && (
          <span className="h-5 px-1.5 rounded-xs bg-amber-500 text-neutral-950 text-[9px] font-mono font-semibold inline-flex items-center">
            STARCH
          </span>
        )}
        {sim.frozenActive && (
          <span className="h-5 px-1.5 rounded-xs bg-sky-500 text-white text-[9px] font-mono font-semibold inline-flex items-center">
            FROZEN
          </span>
        )}
        {sim.pendingTackVertex !== null && (
          <span className="h-5 px-1.5 rounded-xs bg-amber-600 text-white text-[9px] font-mono font-semibold inline-flex items-center">
            TACK: 2ND
          </span>
        )}
        {sim.pendingMeasureVertex !== null && (
          <span className="h-5 px-1.5 rounded-xs bg-yellow-500 text-neutral-950 text-[9px] font-mono font-semibold inline-flex items-center">
            TAPE: 2ND
          </span>
        )}

        {/* Instant Visual Lookbook Snapshot Capture */}
        {!compactSplit && (
          <button
            type="button"
            data-testid="sim3d-snap-look-btn"
            onClick={sim.saveVisualSnapshot}
            title="Capture 3D Lookbook Snapshot"
            className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${idleBtnCls}`}
          >
            <Camera className="w-3 h-3" />
            <span className="hidden 2xl:inline">Snap</span>
            {sim.snapshots.length > 0 && (
              <span className="px-1 rounded-xs bg-[#C2593F] text-white text-[9px] font-mono leading-tight">
                {sim.snapshots.length}
              </span>
            )}
          </button>
        )}

        {/* CLO3D 2D Pattern & Sewing Editor Toggle */}
        <button
          type="button"
          data-testid="sim3d-toggle-2d-map"
          aria-pressed={sim.showPatternMiniMap}
          onClick={sim.togglePatternMiniMap}
          title="Open CLO3D 2D Pattern Creation, Selection & Sewing Studio"
          className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
            sim.showPatternMiniMap ? 'bg-[#C2593F] text-white' : idleBtnCls
          }`}
        >
          <LayoutGrid className="w-3 h-3" />
          <span>2D</span>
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
              className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${idleBtnCls}`}
            >
              <GitBranch className="w-3 h-3" />
              <span className="hidden 2xl:inline">Proposal</span>
            </button>
          ))}

        {!compactSplit && (
          <button
            type="button"
            data-testid="sim3d-open-benchmarks-btn"
            aria-expanded={sim.benchmarksDrawerOpen}
            onClick={sim.toggleBenchmarksDrawer}
            title="Analytical Benchmarks & AC-09 Physical Validation"
            className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              sim.benchmarksDrawerOpen
                ? 'bg-neutral-900 text-white border-neutral-900'
                : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100'
            }`}
          >
            <ClipboardCheck className="w-3 h-3" />
            <span>AC-09</span>
          </button>
        )}

        <button
          type="button"
          data-testid="sim3d-open-settings-btn"
          aria-haspopup="dialog"
          aria-expanded={sim.settingsMenuOpen}
          onClick={() => sim.openSettingsMenu()}
          title="3D Simulation Performance, Solver & Collision Settings"
          className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            sim.settingsMenuOpen
              ? 'bg-[#C2593F] text-white border-[#C2593F]'
              : isDarkStage
                ? 'bg-neutral-800 border-neutral-600 text-neutral-100 hover:bg-neutral-700'
                : 'bg-neutral-50 border-neutral-300 text-neutral-800 hover:bg-neutral-100'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span className={compactSplit ? 'hidden xl:inline' : ''}>Settings</span>
        </button>
      </div>
    </div>
  );
});

SimulationTransportHud.displayName = 'SimulationTransportHud';
