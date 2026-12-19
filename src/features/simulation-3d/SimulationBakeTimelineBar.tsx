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
  Rewind,
  FastForward,
  Repeat,
  ArrowLeftRight,
  Download,
  RefreshCw,
  Trash2,
  X,
  Sparkles,
  Square
} from 'lucide-react';
import {
  BAKE_DURATION_PRESETS_SEC,
  BAKE_MAX_FRAMES,
  estimateBakeMemoryBytes,
  formatBakeMemorySize,
  framesForBakeDuration,
  type BakeFpsOption,
  type BakePlaybackSpeed
} from './runtime/cloth-bake-cache';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

const FPS_OPTIONS: ReadonlyArray<BakeFpsOption> = [24, 30, 60];
const SPEED_CYCLE: ReadonlyArray<BakePlaybackSpeed> = [0.25, 0.5, 1, 1.5, 2];

/**
 * Floating CLO3D / Blender-style Cloth Simulation Bake & 60 FPS Scrubbable Timeline Bar.
 * Supports extended bakes up to 3600 frames (60s @ 60fps / 120s @ 30fps / 150s @ 24fps),
 * custom duration input, live ETA countdown, ±10f stepping, and Loop / Ping-Pong / Once playback.
 */
export const SimulationBakeTimelineBar: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const { status } = sim.bakeSummary;

  if (!sim.bakeBarOpen && status === 'idle') {
    return null;
  }

  const isDarkStage =
    sim.lightingPreset !== 'atelier-daylight' && sim.lightingPreset !== 'concrete-loft';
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
  const estDurationSec = Math.max(0, sim.bakeSettings.frameCount / sim.bakeSettings.fps);
  const maxDurationSec = Math.floor(BAKE_MAX_FRAMES / sim.bakeSettings.fps);

  const cycleSpeed = () => {
    const idx = SPEED_CYCLE.indexOf(sim.bakePlaybackSpeed);
    const next = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
    sim.setBakePlaybackSpeed(next);
  };

  const applyDurationSec = (sec: number) => {
    const clampedSec = Math.max(1, Math.min(maxDurationSec, sec));
    sim.updateBakeSettings({
      frameCount: framesForBakeDuration(clampedSec, sim.bakeSettings.fps)
    });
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

            {/* Duration Presets (3s .. 60s -> up to 3600 frames) */}
            <div role="group" aria-label="Bake duration presets" className="flex items-center gap-0.5">
              {BAKE_DURATION_PRESETS_SEC.map(sec => {
                const targetFrames = framesForBakeDuration(sec, sim.bakeSettings.fps);
                const active = Math.abs(sim.bakeSettings.frameCount - targetFrames) <= 1;
                return (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`sim3d-bake-sec-${sec}`}
                    aria-pressed={active}
                    title={`Bake ${sec}s (${targetFrames} frames @ ${sim.bakeSettings.fps}fps)`}
                    onClick={() => sim.updateBakeSettings({ frameCount: targetFrames })}
                    className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono tabular-nums cursor-pointer transition-colors ${
                      active ? 'bg-[#C2593F] text-white border-[#C2593F]' : btnIdleCls
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>

            {/* Custom Duration Input (seconds -> auto-computes frames up to 3600f) */}
            <label
              className="flex items-center gap-1"
              title={`Custom bake duration (1–${maxDurationSec}s, max ${BAKE_MAX_FRAMES} frames)`}
            >
              <input
                type="number"
                data-testid="sim3d-bake-custom-sec"
                aria-label="Custom bake duration in seconds"
                min={1}
                max={maxDurationSec}
                step={1}
                value={Math.max(1, Math.round(estDurationSec))}
                onChange={e => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) applyDurationSec(v);
                }}
                className={`h-6 w-12 px-1.5 rounded-xs border text-[10px] font-mono tabular-nums text-right ${
                  isDarkStage
                    ? 'bg-[#121317] border-neutral-700 text-neutral-100'
                    : 'bg-white border-neutral-300 text-neutral-900'
                }`}
              />
              <span className={`text-[9.5px] font-mono ${mutedCls}`}>sec</span>
            </label>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Target Cache FPS (preserves current duration in seconds when switching FPS) */}
            <div role="group" aria-label="Bake sample rate" className="flex items-center gap-0.5">
              {FPS_OPTIONS.map(fps => {
                const active = sim.bakeSettings.fps === fps;
                return (
                  <button
                    key={fps}
                    type="button"
                    data-testid={`sim3d-bake-fps-${fps}`}
                    aria-pressed={active}
                    onClick={() => {
                      const preservedFrames = framesForBakeDuration(
                        Math.max(1, Math.round(estDurationSec)),
                        fps
                      );
                      sim.updateBakeSettings({ fps, frameCount: preservedFrames });
                    }}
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
            <span
              data-testid="sim3d-bake-estimate-text"
              className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${mutedCls}`}
            >
              {sim.bakeSettings.frameCount}f ({estDurationSec.toFixed(1)}s) · ~
              {formatBakeMemorySize(estBytes)}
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
        const etaSec =
          sim.bakeSummary.avgBakeStepMs > 0
            ? Math.max(0, ((target - done) * sim.bakeSummary.avgBakeStepMs) / 1000)
            : 0;
        return (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 shrink-0">
              <Clapperboard className="w-3.5 h-3.5 text-[#C2593F]" />
              <span className="text-[11px] font-semibold whitespace-nowrap">
                Baking Cloth Cache
              </span>
              {sim.bakeSettings.maxQualitySolver && (
                <span className="px-1.5 py-0.5 rounded-xs bg-emerald-600/15 text-emerald-500 border border-emerald-600/30 text-[9px] font-mono font-semibold whitespace-nowrap">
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
                <span
                  className={`text-[10px] font-mono tabular-nums whitespace-nowrap hidden sm:inline ${mutedCls}`}
                >
                  {sim.bakeSummary.avgBakeStepMs.toFixed(0)}ms/f · ETA {etaSec.toFixed(0)}s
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
              <span>Stop &amp; Keep</span>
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
        const modeLabel =
          sim.bakePlaybackMode === 'pingpong'
            ? 'Ping-Pong'
            : sim.bakePlaybackMode === 'loop'
              ? 'Loop'
              : 'Once';

        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Status Label */}
            <div className="flex items-center gap-1 shrink-0">
              <Clapperboard className="w-3.5 h-3.5 text-emerald-500" />
              <span
                data-testid="sim3d-bake-ready-badge"
                className="text-[10px] font-mono font-semibold uppercase tracking-wide text-emerald-500 whitespace-nowrap"
              >
                Baked · {sim.bakeSummary.fps}Hz
              </span>
            </div>

            <div className={`h-4 w-px ${dividerCls}`} aria-hidden="true" />

            {/* Pro Transport Controls: Start, -10f, -1f, Play/Pause, +1f, +10f, End */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="sim3d-bake-jump-start-btn"
                aria-label="Jump to first baked frame"
                title="Jump to Start (Frame 1)"
                onClick={() => sim.jumpBakeFrame('start')}
                className={`h-6 px-1 rounded-xs border text-[9px] font-mono inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                |&lt;
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-step-back10-btn"
                aria-label="Step back 10 frames"
                title="Step Back 10 Frames"
                onClick={() => sim.stepBakeFrame(-10)}
                className={`h-6 w-6 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <Rewind className="w-3 h-3" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-step-back-btn"
                aria-label="Previous baked frame"
                title="Step Back 1 Frame"
                onClick={() => sim.stepBakeFrame(-1)}
                className={`h-6 w-6 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <SkipBack className="w-3 h-3" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-play-btn"
                aria-label={
                  sim.bakePlaybackPlaying ? 'Pause baked playback' : 'Play baked playback'
                }
                onClick={sim.toggleBakePlayback}
                className={`h-6 px-2 rounded-xs text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  sim.bakePlaybackPlaying
                    ? 'bg-[#C2593F] hover:bg-[#AA4A33] text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {sim.bakePlaybackPlaying ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{sim.bakePlaybackPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-step-fwd-btn"
                aria-label="Next baked frame"
                title="Step Forward 1 Frame"
                onClick={() => sim.stepBakeFrame(1)}
                className={`h-6 w-6 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <SkipForward className="w-3 h-3" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-step-fwd10-btn"
                aria-label="Step forward 10 frames"
                title="Step Forward 10 Frames"
                onClick={() => sim.stepBakeFrame(10)}
                className={`h-6 w-6 rounded-xs border inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                <FastForward className="w-3 h-3" />
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-jump-end-btn"
                aria-label="Jump to last baked frame"
                title="Jump to End"
                onClick={() => sim.jumpBakeFrame('end')}
                className={`h-6 px-1 rounded-xs border text-[9px] font-mono inline-flex items-center justify-center cursor-pointer ${btnIdleCls}`}
              >
                &gt;|
              </button>
            </div>

            {/* Frame Scrubber */}
            <div className="flex-1 min-w-[110px] flex items-center gap-1.5">
              <input
                type="range"
                data-testid="sim3d-bake-scrubber"
                aria-label="Baked simulation frame scrubber"
                min={0}
                max={Math.max(1, maxIdx)}
                step={1}
                value={clampedFrame}
                onChange={e => sim.scrubBakeFrame(Number(e.target.value))}
                className="flex-1 min-w-[56px] h-1.5 accent-[#C2593F] cursor-pointer"
              />
              <span
                data-testid="sim3d-bake-frame-readout"
                className="text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0"
              >
                F {String(clampedFrame + 1).padStart(3, '0')}/{totalFrames}
                <span className={`ml-1 hidden xl:inline ${mutedCls}`}>
                  {curSec.toFixed(1)}s/{totalSec.toFixed(1)}s ·{' '}
                  {formatBakeMemorySize(sim.bakeSummary.memoryBytes)}
                </span>
              </span>
            </div>

            {/* Playback Speed, Mode (Loop / Ping-Pong / Once), Export .mdd, Re-Bake, Clear / Live Sim */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="sim3d-bake-speed-btn"
                title="Cycle Baked Playback Speed"
                onClick={cycleSpeed}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono tabular-nums cursor-pointer ${btnIdleCls}`}
              >
                {sim.bakePlaybackSpeed}×
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-mode-btn"
                aria-label={`Playback mode: ${modeLabel}`}
                title={`Playback Mode: ${modeLabel} (click to cycle Loop / Ping-Pong / Once)`}
                onClick={sim.cycleBakePlaybackMode}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                  sim.bakePlaybackMode !== 'once'
                    ? 'bg-[#C2593F] text-white border-[#C2593F]'
                    : btnIdleCls
                }`}
              >
                {sim.bakePlaybackMode === 'pingpong' ? (
                  <ArrowLeftRight className="w-3 h-3" />
                ) : (
                  <Repeat className="w-3 h-3" />
                )}
                <span className="hidden lg:inline">{modeLabel}</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-export-mdd-btn"
                title="Export standard NewTek .mdd point cache (CLO3D / Blender)"
                onClick={sim.downloadBakedMdd}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
              >
                <Download className="w-3 h-3" />
                <span>.MDD</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-rebake-btn"
                title="Re-Bake on Max Quality Settings"
                onClick={() => sim.startBakeSimulation()}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
              >
                <RefreshCw className="w-3 h-3" />
                <span className="hidden xl:inline">Re-Bake</span>
              </button>

              <button
                type="button"
                data-testid="sim3d-bake-clear-btn"
                title="Clear Bake Cache & Return to Live Cloth Simulation"
                onClick={sim.clearBakeCache}
                className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${btnIdleCls}`}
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
