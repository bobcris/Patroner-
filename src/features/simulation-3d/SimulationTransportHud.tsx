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
  CornerUpLeft
} from 'lucide-react';
import type {
  SimulationCameraPreset,
  SimulationVisualizationMode
} from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

const VIS_MODES: ReadonlyArray<{ id: SimulationVisualizationMode; label: string }> = [
  { id: 'pbr-fabric', label: 'PBR' },
  { id: 'strain', label: 'Strain' },
  { id: 'pressure', label: 'Pressure' },
  { id: 'ease', label: 'Ease' },
  { id: 'wireframe', label: 'Wire' }
];

const CAMERA_PRESETS: ReadonlyArray<{ id: SimulationCameraPreset; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'three-quarter', label: '3/4' },
  { id: 'right', label: 'Side' },
  { id: 'back', label: 'Back' },
  { id: 'top', label: 'Top' }
];

/**
 * Floating 3D Simulation Transport & Display HUD.
 * NOTE: Uses crisp solid surfaces (NO backdrop-blur over WebGL canvas) for GPU & software-GL performance.
 */
export const SimulationTransportHud: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();

  return (
    <>
      <div
        data-testid="sim3d-transport-hud"
        className="pointer-events-none absolute top-2.5 inset-x-3 z-10 flex flex-wrap items-center justify-between gap-1.5"
      >
        {/* Top-Left Cluster: Transport + Visualization Mode */}
        <div className="pointer-events-auto flex items-center gap-1 bg-white border border-neutral-300 shadow-sm rounded-sm px-1.5 py-1">
          <button
            type="button"
            data-testid="sim3d-play-pause-btn"
            onClick={sim.togglePlayPause}
            className={`h-6 px-2.5 rounded-xs text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              sim.isRunning
                ? 'bg-amber-700 text-white hover:bg-amber-800'
                : 'bg-neutral-900 text-white hover:bg-neutral-800'
            }`}
          >
            {sim.isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{sim.isRunning ? 'Pause' : 'Simulate'}</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-reset-btn"
            onClick={sim.resetSimulation}
            title="Reset cloth mesh to initial rest drape"
            className="h-6 px-2 rounded-xs border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <div className="h-4 w-px bg-neutral-200 mx-0.5" aria-hidden="true" />

          <div
            role="group"
            aria-label="3D Visualization Mode"
            className="flex items-center gap-0.5"
          >
            {VIS_MODES.map(mode => {
              const active = sim.visualizationMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`sim3d-vis-${mode.id}`}
                  aria-pressed={active}
                  onClick={() => sim.setVisualizationMode(mode.id)}
                  className={`h-6 px-1.5 rounded-xs text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Top-Right Cluster: Proposal Preview / Baseline + Benchmarks Drawer */}
        <div className="pointer-events-auto flex items-center gap-1 bg-white border border-neutral-300 shadow-sm rounded-sm px-1.5 py-1">
          {sim.meshSource === 'proposal-preview' ? (
            <button
              type="button"
              data-testid="sim3d-return-baseline-btn"
              onClick={sim.returnToBaseline}
              className="h-6 px-2 rounded-xs bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <CornerUpLeft className="w-3 h-3" />
              <span>Return to Baseline</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="sim3d-proposal-preview-btn"
              onClick={sim.enterProposalPreview}
              title="Opt-in advisory preview of unverified Pattern Atelier proposals (never alters AC-09 or baseline)"
              className="h-6 px-2 rounded-xs border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <GitBranch className="w-3 h-3" />
              <span className="hidden 2xl:inline">Proposal Preview</span>
              <span className="2xl:hidden">Proposal</span>
            </button>
          )}

          <button
            type="button"
            data-testid="sim3d-open-benchmarks-btn"
            aria-expanded={sim.benchmarksDrawerOpen}
            onClick={sim.toggleBenchmarksDrawer}
            className={`h-6 px-2 rounded-xs border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              sim.benchmarksDrawerOpen
                ? 'bg-neutral-900 text-white border-neutral-900'
                : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100'
            }`}
          >
            <ClipboardCheck className="w-3 h-3" />
            <span className="hidden lg:inline">Benchmarks &amp; AC-09</span>
            <span className="lg:hidden">AC-09</span>
          </button>
        </div>
      </div>

      {/* Bottom-Right Compact Camera Preset Bar */}
      <div
        role="group"
        aria-label="Camera View Presets"
        className="pointer-events-auto hidden md:flex items-center gap-0.5 absolute bottom-2.5 right-3 z-10 bg-white border border-neutral-300 shadow-sm rounded-sm px-1.5 py-1"
      >
        {CAMERA_PRESETS.map(preset => (
          <button
            key={preset.id}
            type="button"
            data-testid={`sim3d-cam-${preset.id}`}
            onClick={() => sim.setCameraPreset(preset.id)}
            className="h-5 px-1.5 rounded-xs text-[10px] font-mono text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </>
  );
});

SimulationTransportHud.displayName = 'SimulationTransportHud';
