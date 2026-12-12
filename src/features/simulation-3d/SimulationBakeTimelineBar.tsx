/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Clapperboard,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Download,
  RefreshCw,
  Trash2,
  X,
  Sparkles,
  Square
} from 'lucide-react';
import {
  estimateBakeMemoryBytes,
  formatBakeMemorySize,
  type BakeFpsOption,
  type BakePlaybackSpeed
} from './runtime/cloth-bake-cache';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

const FRAME_PRESETS: ReadonlyArray<number> = [30, 60, 120, 180, 240];
const FPS_OPTIONS: ReadonlyArray<BakeFpsOption> = [24, 30, 60];
const SPEED_CYCLE: ReadonlyArray<BakePlaybackSpeed> = [0.25, 0.5, 1, 1.5, 2];

/**
 * Floating CLO3D / Blender-style Cloth Simulation Bake & 60 FPS Scrubbable Timeline Bar.
 * Stacks cleanly inside `CloStudioBottomDock` with zero overlap and zero backdrop-blur over WebGL.
 */
export const SimulationBakeTimelineBar: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const { status } = sim.bakeSummary;

  if (!sim.bakeBarOpen && status === 'idle') {
    return null;
  }

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const shellCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-900';
  const mutedCls = isDarkStage ? 'text-neutral-400' : 'text-neutral-500';
  const btnIdleCls = isDarkStage
    ? 'bg-[#22242A] border-neutral-700 text-neutral-200 hover:border-neutral-500 hover:text-white'
    : 'bg-neutral-50 border-neutral-200 text-neutral-800 hover:border-neutral-400 hover:text-neutral-950';
  const dividerCls = isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200';

  const vertexCount = sim.metrics.vertexCount > 0 ? sim.metrics.vertexCount : 2400;
  const estBytes = estimateBakeMemoryBytes(vertexCount, sim.bakeSettings.frameCount);
  const estDurationSec = Math.max(0, (sim.bakeSettings.frameCount - 1) / sim.bakeSettings.fps);

  const cycleSpeed = () => {
    const idx = SPEED_CYCLE.indexOf(sim.bakePlaybackSpeed);
    const next = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
    sim.setBakePlaybackSpeed(next);
  };

  return (
    <div
      data-testid="sim3d-bake-timeline-bar"
      role="region"
      aria-label="Cloth Simulation Bake Timeline"
      className={`pointer-events-auto w-full max-w-5xl rounded-sm border shadow-md px-3 py-2 ${shellCls}`}
    >
      {/* STATE 1: SETUP (IDLE) */}
      {status === 'idle' && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1">
              <Clapperboard className="w-3.5 h-3.5 text-[#C2593F]" />
              <span className="text-[10.5px] font-semibold tracking-tight whitespace-nowrap">
                Bake
              </span>
            </div>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Frame Count Presets */}
            <div role="group" aria-label="Bake frame count" className="flex items-center gap-0.5">
              {FRAME_PRESETS.map(frames => {
                const active = sim.bakeSettings.frameCount === frames;
                return (
                  <button
                    key={frames}
                    type="button"
                    data-testid={`sim3d-bake-frames-${frames}`}
                    aria-pressed={active}
                    onClick={() => sim.updateBakeSettings({ frameCount: frames })}
                    className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono tabular-nums cursor-pointer transition-colors ${
                      active ? 'bg-[#C2593F] text-white border-[#C2593F]' : btnIdleCls
                    }`}
                  >
                    {frames}f
                  </button>
                );
              })}
            </div>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Target Cache FPS */}
            <div role="group" aria-label="Bake sample rate" className="flex items-center gap-0.5">
              {FPS_OPTIONS.map(fps => {
                const active = sim.bakeSettings.fps === fps;
                return (
                  <button
                    key={fps}
                    type="button"
                    data-testid={`sim3d-bake-fps-${fps}`}
                    aria-pressed={active}
                    onClick={() => sim.updateBakeSettings({ fps })}
                    className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono tabular-nums cursor-pointer transition-colors ${
                      active
                        ? isDarkStage
                          ? 'bg-neutral-100 text-neutral-950 border-neutral-100'
                          : 'bg-neutral-900 text-white border-neutral-900'
                        : btnIdleCls
                    }`}
                  >
                    {fps}fps
                  </button>
                );
              })}
            </div>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Max Quality Couture Solver Toggle (Default ON) */}
            <button
              type="button"
              data-testid="sim3d-bake-max-quality-toggle"
              aria-pressed={sim.bakeSettings.maxQualitySolver}
              title="Run offline bake on Maximum Couture solver settings (10 substeps × 5 iterations, Full BVH, FEM + DAT + Self-Collision), then restore live solver settings automatically"
              onClick={() =>
                sim.updateBakeSettings({
                  maxQualitySolver: !sim.bakeSettings.maxQualitySolver,
                  highFidelityBvh: !sim.bakeSettings.maxQualitySolver
                })
              }
              className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                sim.bakeSettings.maxQualitySolver
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : btnIdleCls
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {sim.bakeSettings.maxQualitySolver ? 'Max 10×5 · BVH' : 'Live Solver'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${mutedCls}`}>
              {estDurationSec.toFixed(1)}s · ~{formatBakeMemorySize(estBytes)}
            </span>

            <button
              type="button"
              data-testid="sim3d-start-bake-btn"
              onClick={() => sim.startBakeSimulation()}
              className="h-6 px-2.5 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Clapperboard className="w-3 h-3" />
              <span>Bake Sim</span>
            </button>

            <button
              type="button"
              data-testid="sim3d-bake-close-btn"
              aria-label="Close Bake Timeline Bar"
              onClick={() => sim.setBakeBarOpen(false)}
              className={`h-6 w-6 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* STATE 2: BAKING IN PROGRESS */}
      {status === 'baking' && (() => {
        const target = Math.max(1, sim.bakeSummary.targetFrameCount);
        const done = Math.min(target, sim.bakeSummary.frameCount);
        const pct = Math.round((done / target) * 100);
        return (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="w-2 h-2 rounded-full bg-[#C2593F] animate-pulse" />
              <span className="text-[11px] font-semibold whitespace-nowrap">
                Baking Cloth Cache
              </span>
              {sim.bakeSettings.maxQualitySolver && (
                <span className="px-1.5 py-0.5 rounded-xs bg-emerald-600/15 text-emerald-600 border border-emerald-600/30 text-[9px] font-mono font-semibold whitespace-nowrap">
                  MAX 10×5 · BVH
                </span>
              )}
            </div>

            <div className="flex-1 min-w-[160px] flex items-center gap-2.5">
              <div
                role="progressbar"
                aria-label="Bake simulation progress"
                aria-valuemin={0}
                aria-valuemax={target}
                aria-valuenow={done}
                className={`flex-1 h-2 rounded-xs overflow-hidden ${
                  isDarkStage ? 'bg-neutral-800' : 'bg-neutral-200'
                }`}
              >
                <div
                  className="h-full bg-[#C2593F] transition-all duration-100"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span
                data-testid="sim3d-bake-progress-text"
                className="text-[10.5px] font-mono tabular-nums whitespace-nowrap"
              >
                {done} / {target} ({pct}%)
              </span>
              {sim.bakeSummary.avgBakeStepMs > 0 && (
                <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap hidden sm:inline ${mutedCls}`}>
                  {sim.bakeSummary.avgBakeStepMs.toFixed(0)}ms/f
                </span>
              )}
            </div>

            <button
              type="button"
              data-testid="sim3d-cancel-bake-btn"
              onClick={sim.cancelBakeSimulation}
              className="h-7 px-2.5 rounded-xs border border-rose-500/50 bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3" />
              <span>Cancel</span>
            </button>
          </div>
        );
      })()}

      {/* STATE 3: BAKED PLAYBACK READY (60 FPS INTERPOLATED SCRUBBER) */}
      {status === 'ready' && (() => {
        const totalFrames = Math.max(1, sim.bakeSummary.frameCount);
        const maxIdx = Math.max(0, totalFrames - 1);
        const clampedFrame = Math.max(0, Math.min(maxIdx, sim.bakeCurrentFrame));
        const curSec = clampedFrame / sim.bakeSummary.fps;
        const totalSec = sim.bakeSummary.durationSec;

        return (
          <div className="flex flex-wrap items-center gap-2">
            {/* Status Pill */}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span
                data-testid="sim3d-bake-ready-badge"
                className="text-[10px] font-mono font-semibold uppercase tracking-wide text-emerald-600"
              >
                Baked · 60Hz
              </span>
            </div>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Transport Controls: Step Back, Play/Pause, Step Forward */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="sim3d-bake-step-back-btn"
                aria-label="Previous baked frame"
                title="Step Back 1 Frame"
                onClick={() => sim.stepBakeFrame(-1)}
                className={`h-7 w-7 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-play-btn"
                aria-label={sim.bakePlaybackPlaying ? 'Pause baked playback' : 'Play baked playback'}
                onClick={sim.toggleBakePlayback}
                className={`h-7 px-2.5 rounded-xs text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  sim.bakePlaybackPlaying
                    ? 'bg-[#C2593F] hover:bg-[#AA4A33] text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {sim.bakePlaybackPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{sim.bakePlaybackPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-step-fwd-btn"
                aria-label="Next baked frame"
                title="Step Forward 1 Frame"
                onClick={() => sim.stepBakeFrame(1)}
                className={`h-7 w-7 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Frame Scrubber */}
            <div className="flex-1 min-w-[160px] flex items-center gap-2">
              <input
                type="range"
                data-testid="sim3d-bake-scrubber"
                aria-label="Baked simulation frame scrubber"
                min={0}
                max={Math.max(1, maxIdx)}
                step={1}
                value={clampedFrame}
                onChange={e => sim.scrubBakeFrame(Number(e.target.value))}
                className="flex-1 h-1.5 accent-[#C2593F] cursor-pointer"
              />
              <span
                data-testid="sim3d-bake-frame-readout"
                className="text-[10px] font-mono tabular-nums whitespace-nowrap"
              >
                F {String(clampedFrame + 1).padStart(3, '0')}/{totalFrames}
                <span className={`ml-1.5 hidden md:inline ${mutedCls}`}>
                  {curSec.toFixed(2)}s / {totalSec.toFixed(2)}s ·{' '}
                  {formatBakeMemorySize(sim.bakeSummary.memoryBytes)}
                </span>
              </span>
            </div>

            {/* Playback Speed, Loop, Export .mdd, Re-Bake, Clear / Live Sim */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="sim3d-bake-speed-btn"
                title="Cycle Baked Playback Speed"
                onClick={cycleSpeed}
                className={`h-7 px-2 rounded-xs border text-[10px] font-mono tabular-nums cursor-pointer ${btnIdleCls}`}
              >
                {sim.bakePlaybackSpeed}×
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-loop-btn"
                aria-pressed={sim.bakePlaybackLoop}
                aria-label="Toggle playback loop"
                title={sim.bakePlaybackLoop ? 'Looping Enabled' : 'Play Once'}
                onClick={sim.toggleBakePlaybackLoop}
                className={`h-7 w-7 rounded-xs border inline-flex items-center justify-center cursor-pointer ${
                  sim.bakePlaybackLoop
                    ? 'bg-[#C2593F] text-white border-[#C2593F]'
                    : btnIdleCls
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-export-mdd-btn"
                title="Export standard NewTek .mdd point cache (CLO3D / Blender)"
                onClick={sim.downloadBakedMdd}
                className={`h-7 px-2 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
              >
                <Download className="w-3 h-3" />
                <span>.MDD</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-rebake-btn"
                title="Re-Bake on Max Quality Settings"
                onClick={() => sim.startBakeSimulation()}
                className={`h-7 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
              >
                <RefreshCw className="w-3 h-3" />
                <span className="hidden lg:inline">Re-Bake</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-clear-btn"
                title="Clear Bake Cache & Return to Live Cloth Simulation"
                onClick={sim.clearBakeCache}
                className={`h-7 px-2 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
              >
                <Trash2 className="w-3 h-3 text-rose-500" />
                <span>Live Sim</span>
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
});

SimulationBakeTimelineBar.displayName = 'SimulationBakeTimelineBar';
