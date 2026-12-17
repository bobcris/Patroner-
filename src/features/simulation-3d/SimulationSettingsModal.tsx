/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import {
  X,
  RotateCcw,
  Gauge,
  Sliders,
  ShieldCheck,
  Monitor,
  Zap,
  Sparkles,
  Check
} from 'lucide-react';
import type {
  ClothSolverQualityPreset,
  ParticleDistanceMm,
  ShadowQualityId,
  SimulationCameraPreset,
  SimulationLightingPreset,
  SurfaceCollisionQuality,
  ViewportRenderQuality
} from './ports/simulation-ports';
import { CLOTH_SOLVER_PRESETS } from './runtime/sim-params-math';
import {
  useSimulationRuntime,
  type SimulationSettingsTab
} from './runtime/SimulationRuntimeContext';

const SETTINGS_TABS: ReadonlyArray<{
  readonly id: SimulationSettingsTab;
  readonly label: string;
  readonly Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'performance', label: 'Performance', Icon: Gauge },
  { id: 'solver', label: 'Cloth Solver', Icon: Sliders },
  { id: 'collision', label: 'Collision', Icon: ShieldCheck },
  { id: 'viewport', label: 'Viewport', Icon: Monitor }
];

const QUALITY_PRESET_ORDER: readonly ClothSolverQualityPreset[] = [
  'turbo',
  'fast',
  'balanced',
  'couture'
];

const PIXEL_RATIO_OPTIONS: ReadonlyArray<{ readonly value: number; readonly label: string }> = [
  { value: 0.75, label: '0.75×' },
  { value: 1.0, label: '1.0×' },
  { value: 1.25, label: '1.25×' },
  { value: 1.5, label: '1.5×' },
  { value: 2.0, label: '2.0×' }
];

const SHADOW_OPTIONS: ReadonlyArray<{ readonly id: ShadowQualityId; readonly label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'low', label: 'Low (512)' },
  { id: 'medium', label: 'Med (1024)' },
  { id: 'high', label: 'High (2048)' }
];

const RENDER_QUALITY_OPTIONS: ReadonlyArray<{
  readonly id: ViewportRenderQuality;
  readonly label: string;
  readonly hint: string;
}> = [
  { id: 'pbr', label: 'Couture PBR', hint: 'Weave bump, sheen & studio reflections' },
  { id: 'fast-matte', label: 'Fast Matte', hint: 'Lightweight shading for maximum FPS' }
];

const COLLISION_MODE_OPTIONS: ReadonlyArray<{
  readonly id: SurfaceCollisionQuality;
  readonly label: string;
  readonly hint: string;
}> = [
  { id: 'capsules-only', label: 'Capsules Only', hint: 'Fastest analytical limbs — skips BVH mesh queries' },
  { id: 'balanced-fast', label: 'Smart Fast', hint: 'Recommended — strided BVH + fast limb anti-poke' },
  { id: 'exact', label: 'Exact Full BVH', hint: 'Highest precision full-surface triangle queries' }
];

const STRIDE_OPTIONS: ReadonlyArray<{ readonly value: 1 | 2 | 3; readonly label: string }> = [
  { value: 1, label: 'Every Frame' },
  { value: 2, label: 'Every 2nd' },
  { value: 3, label: 'Every 3rd' }
];

const PARTICLE_DISTANCE_OPTIONS: ReadonlyArray<{
  readonly value: ParticleDistanceMm;
  readonly label: string;
  readonly sub: string;
}> = [
  { value: 20, label: '20 mm', sub: 'Fast' },
  { value: 12, label: '12 mm', sub: 'Balanced' },
  { value: 8, label: '8 mm', sub: 'Couture' },
  { value: 5, label: '5 mm', sub: 'Fine' },
  { value: 3, label: '3 mm', sub: 'Micro' },
  { value: 2, label: '2 mm', sub: 'Ultra' }
];

const GRAVITY_QUICK_BUTTONS: ReadonlyArray<{ readonly label: string; readonly value: number }> = [
  { label: 'Earth', value: -9.81 },
  { label: 'Moon', value: -1.62 },
  { label: 'Zero-G', value: 0 },
  { label: 'Heavy', value: -15.5 }
];

const LIGHTING_OPTIONS: ReadonlyArray<{
  readonly id: SimulationLightingPreset;
  readonly label: string;
}> = [
  { id: 'fortnite-lobby', label: 'Fortnite Lobby' },
  { id: 'atelier-daylight', label: 'Atelier Daylight' },
  { id: 'runway-spot', label: 'Runway Spot' },
  { id: 'dramatic-rim', label: 'Dramatic Rim' },
  { id: 'dark-cyclorama', label: 'Dark Cyclorama' }
];

const CAMERA_PRESETS: ReadonlyArray<{
  readonly id: SimulationCameraPreset;
  readonly label: string;
}> = [
  { id: 'three-quarter', label: '3/4' },
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Side' },
  { id: 'hem', label: 'Hem' },
  { id: 'top', label: 'Top' }
];

interface ToggleRowProps {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly testId: string;
  readonly disabled?: boolean;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  onChange,
  testId,
  disabled = false
}) => (
  <div
    className={`flex items-center justify-between gap-4 py-2 border-b border-neutral-100 last:border-b-0 ${
      disabled ? 'opacity-50' : ''
    }`}
  >
    <div className="min-w-0">
      <div className="text-[12px] font-medium text-neutral-900">{label}</div>
      <div className="text-[11px] text-neutral-500 leading-snug">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-9 h-5 rounded-xs border transition-colors cursor-pointer disabled:cursor-not-allowed ${
        checked
          ? 'bg-[#C2593F] border-[#C2593F]'
          : 'bg-neutral-200 border-neutral-300 hover:bg-neutral-300'
      }`}
    >
      <span
        className={`block w-3.5 h-3.5 bg-white rounded-xs shadow-xs transition-transform ${
          checked ? 'translate-x-[17px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  </div>
);

interface SliderRowProps {
  readonly label: string;
  readonly valueText: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly onChange: (val: number) => void;
  readonly testId: string;
  readonly hint?: string;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
  testId,
  hint
}) => (
  <label className="block space-y-1.5 py-1.5">
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11.5px] font-medium text-neutral-800">{label}</span>
      <span className="font-mono text-[11px] tabular-nums font-semibold text-neutral-950">
        {valueText}
      </span>
    </div>
    <input
      type="range"
      data-testid={testId}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={e => onChange(Number(e.target.value))}
      className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
    />
    {hint && <div className="text-[10.5px] text-neutral-500">{hint}</div>}
  </label>
);

/**
 * Studio-grade 3D Simulation Settings Modal.
 * Provides live control over FPS performance, XPBD cloth solver, BVH collision, and viewport options.
 */
export const SimulationSettingsModal: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const { settingsMenuOpen, setSettingsMenuOpen, settingsActiveTab, setSettingsActiveTab } = sim;

  useEffect(() => {
    if (!settingsMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSettingsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsMenuOpen, setSettingsMenuOpen]);

  if (!settingsMenuOpen) return null;

  const settings = sim.simulationSettings;
  const solver = sim.solverParams;

  const fpsColorCls =
    sim.fps >= 30
      ? 'bg-emerald-500'
      : sim.fps >= 15
        ? 'bg-amber-500'
        : sim.fps > 0
          ? 'bg-rose-500'
          : 'bg-neutral-400';

  return (
    <div
      data-testid="sim3d-settings-backdrop"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4"
      onClick={e => {
        if (e.target === e.currentTarget) {
          setSettingsMenuOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="3D Simulation Settings"
        data-testid="sim3d-settings-modal"
        className="w-full max-w-[660px] max-h-[84vh] bg-white border border-neutral-300 rounded-sm shadow-2xl flex flex-col overflow-hidden text-neutral-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-200 bg-neutral-50">
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-semibold tracking-tight text-neutral-950">
              3D Simulation Settings
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-neutral-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-900">
                <span className={`w-1.5 h-1.5 rounded-full ${fpsColorCls}`} />
                {sim.fps} FPS
              </span>
              <span className="opacity-35">·</span>
              <span>{sim.metrics.stepTimeMs.toFixed(1)} ms/step</span>
              <span className="opacity-35">·</span>
              <span>{sim.metrics.vertexCount.toLocaleString()} verts</span>
              {sim.adaptiveBoostActive && (
                <>
                  <span className="opacity-35">·</span>
                  <span className="text-[#C2593F] font-semibold">Adaptive Boost Active</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="sim3d-settings-close-btn"
            aria-label="Close Simulation Settings"
            onClick={() => setSettingsMenuOpen(false)}
            className="w-7 h-7 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Simulation Settings Categories"
          className="flex items-center border-b border-neutral-200 px-3 bg-white shrink-0"
        >
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const active = settingsActiveTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`sim3d-settings-tab-${id}`}
                onClick={() => setSettingsActiveTab(id)}
                className={`relative px-3 py-2.5 text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors border-b-2 -mb-px ${
                  active
                    ? 'border-[#C2593F] text-neutral-950'
                    : 'border-transparent text-neutral-500 hover:text-neutral-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {/* TAB 1: PERFORMANCE */}
          {settingsActiveTab === 'performance' && (
            <div data-testid="sim3d-settings-panel-performance" className="space-y-5">
              {/* Quality Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-500">
                    Quality & FPS Preset
                  </span>
                  <span className="text-[10.5px] font-mono uppercase text-neutral-500">
                    Active: <strong className="text-neutral-900">{sim.solverQualityPreset}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {QUALITY_PRESET_ORDER.map(presetId => {
                    const def = CLOTH_SOLVER_PRESETS[presetId];
                    const active = sim.solverQualityPreset === presetId;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        data-testid={`sim3d-settings-preset-${presetId}`}
                        aria-pressed={active}
                        onClick={() => sim.applySolverQualityPreset(presetId)}
                        className={`p-2.5 rounded-xs border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:border-neutral-400 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12px] font-semibold inline-flex items-center gap-1">
                            {presetId === 'turbo' && <Zap className="w-3 h-3 text-amber-400" />}
                            {presetId === 'couture' && <Sparkles className="w-3 h-3 text-[#C2593F]" />}
                            {def.label}
                          </span>
                          {active && <Check className="w-3.5 h-3.5 text-[#C2593F]" />}
                        </div>
                        <div
                          className={`mt-1 text-[10px] font-mono tabular-nums ${
                            active ? 'text-neutral-300' : 'text-neutral-500'
                          }`}
                        >
                          {def.particleDistanceMm}mm · {def.params.substeps}×{def.params.constraintIterations}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Resolution Scale (DPR Cap) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-neutral-800">
                    Viewport Resolution Scale
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-neutral-600">
                    {settings.pixelRatioCap.toFixed(2)}× DPR Cap
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {PIXEL_RATIO_OPTIONS.map(opt => {
                    const active = Math.abs(settings.pixelRatioCap - opt.value) < 0.05;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`sim3d-settings-dpr-${opt.value}`}
                        aria-pressed={active}
                        onClick={() => sim.updateSimulationSettings({ pixelRatioCap: opt.value })}
                        className={`h-7 rounded-xs border text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#C2593F] text-white border-[#C2593F] font-semibold'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Shadow Quality */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  Studio Shadow Quality
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {SHADOW_OPTIONS.map(opt => {
                    const active = settings.shadowQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-settings-shadow-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateSimulationSettings({ shadowQuality: opt.id })}
                        className={`h-7 rounded-xs border text-[11px] font-mono cursor-pointer transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900 font-semibold'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Surface Shading Mode */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  Fabric Surface Shading
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {RENDER_QUALITY_OPTIONS.map(opt => {
                    const active = settings.renderQuality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-settings-render-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateSimulationSettings({ renderQuality: opt.id })}
                        className={`p-2.5 rounded-xs border text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:bg-white'
                        }`}
                      >
                        <div className="text-[11.5px] font-semibold">{opt.label}</div>
                        <div
                          className={`text-[10.5px] mt-0.5 ${
                            active ? 'text-neutral-300' : 'text-neutral-500'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fit-Map Cadence & Performance Toggles */}
              <div className="pt-2 border-t border-neutral-200 space-y-2">
                <SliderRow
                  label="Background Telemetry Interval"
                  valueText={`Every ${settings.fitMapUpdateInterval} frames`}
                  min={1}
                  max={16}
                  step={1}
                  value={settings.fitMapUpdateInterval}
                  onChange={v => sim.updateSimulationSettings({ fitMapUpdateInterval: v })}
                  testId="sim3d-settings-fitmap-interval"
                  hint="How often strain/pressure telemetry recomputes while in textured PBR view."
                />

                <ToggleRow
                  label="Adaptive FPS Boost"
                  description="Automatically lowers effective substeps & BVH stride when FPS dips below 28."
                  checked={settings.adaptiveFpsBoost}
                  onChange={v => sim.updateSimulationSettings({ adaptiveFpsBoost: v })}
                  testId="sim3d-settings-adaptive-fps"
                />
                <ToggleRow
                  label="Show Live FPS Overlay"
                  description="Display real-time FPS, step time, and solver badge in the 3D viewport."
                  checked={settings.showFpsHud}
                  onChange={v => sim.updateSimulationSettings({ showFpsHud: v })}
                  testId="sim3d-settings-show-fps"
                />
              </div>
            </div>
          )}

          {/* TAB 2: CLOTH SOLVER */}
          {settingsActiveTab === 'solver' && (
            <div data-testid="sim3d-settings-panel-solver" className="space-y-4">
              {/* Particle Distance (2mm – 20mm) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-neutral-800">
                    Mesh Particle Distance
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-neutral-600">
                    {sim.particleDistanceMm} mm ({sim.metrics.triangleCount.toLocaleString()} tris)
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Mesh Particle Distance (mm)"
                  data-testid="sim3d-settings-pd-slider"
                  min={2}
                  max={20}
                  step={1}
                  value={sim.particleDistanceMm}
                  onChange={e => sim.setParticleDistanceMm(Number(e.target.value))}
                  className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
                />
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {PARTICLE_DISTANCE_OPTIONS.map(opt => {
                    const active = sim.particleDistanceMm === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`sim3d-settings-pd-${opt.value}`}
                        aria-pressed={active}
                        onClick={() => sim.setParticleDistanceMm(opt.value)}
                        className={`py-1.5 px-2 rounded-xs border text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:bg-white'
                        }`}
                      >
                        <div className="font-mono text-[11.5px] font-semibold tabular-nums whitespace-nowrap">
                          {opt.label}
                        </div>
                        <div
                          className={`text-[9.5px] ${active ? 'text-neutral-300' : 'text-neutral-500'}`}
                        >
                          {opt.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Solver Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1 pt-2 border-t border-neutral-200">
                <SliderRow
                  label="Substeps / Frame"
                  valueText={`${solver.substeps}`}
                  min={2}
                  max={12}
                  step={1}
                  value={solver.substeps}
                  onChange={v => sim.updateSolverParams({ substeps: v })}
                  testId="sim3d-settings-substeps"
                />
                <SliderRow
                  label="Constraint Iterations"
                  valueText={`${solver.constraintIterations}`}
                  min={1}
                  max={8}
                  step={1}
                  value={solver.constraintIterations}
                  onChange={v => sim.updateSolverParams({ constraintIterations: v })}
                  testId="sim3d-settings-iterations"
                />
                <SliderRow
                  label="Simulation Time Scale"
                  valueText={`${solver.timeScale.toFixed(2)}×`}
                  min={0.25}
                  max={1.5}
                  step={0.05}
                  value={solver.timeScale}
                  onChange={v => sim.updateSolverParams({ timeScale: v })}
                  testId="sim3d-settings-timescale"
                />
                <SliderRow
                  label="Air Drag"
                  valueText={`${Math.round(solver.airDrag * 100)}%`}
                  min={0}
                  max={3}
                  step={0.05}
                  value={solver.airDrag}
                  onChange={v => sim.updateSolverParams({ airDrag: v })}
                  testId="sim3d-settings-airdrag"
                />
                <SliderRow
                  label="Stretch Stiffness"
                  valueText={`${Math.round(solver.stretchStiffness * 100)}%`}
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={solver.stretchStiffness}
                  onChange={v => sim.updateSolverParams({ stretchStiffness: v })}
                  testId="sim3d-settings-stiffness"
                />
                <SliderRow
                  label="Fabric Damping"
                  valueText={sim.physicsOverride.damping.toFixed(2)}
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  value={sim.physicsOverride.damping}
                  onChange={v => sim.updatePhysicsOverride({ damping: v })}
                  testId="sim3d-settings-damping"
                />
                <SliderRow
                  label="Internal Puffer Pressure"
                  valueText={`${sim.construction.internalPressureKpa.toFixed(2)} kPa`}
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={sim.construction.internalPressureKpa}
                  onChange={v => sim.updateConstruction({ internalPressureKpa: v })}
                  testId="sim3d-settings-pressure"
                />
                <div className="space-y-1.5 py-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11.5px] font-medium text-neutral-800">Gravity Y</span>
                    <span className="font-mono text-[11px] tabular-nums font-semibold text-neutral-950">
                      {solver.gravityY.toFixed(2)} m/s²
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="sim3d-settings-gravity"
                    min={-20}
                    max={5}
                    step={0.1}
                    value={solver.gravityY}
                    onChange={e => sim.updateSolverParams({ gravityY: Number(e.target.value) })}
                    className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
                  />
                  <div className="flex items-center gap-1 pt-0.5">
                    {GRAVITY_QUICK_BUTTONS.map(g => (
                      <button
                        key={g.label}
                        type="button"
                        onClick={() => sim.updateSolverParams({ gravityY: g.value })}
                        className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                          Math.abs(solver.gravityY - g.value) < 0.15
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* NeDO Solver Core Upgrades */}
              <div className="pt-2 border-t border-neutral-200">
                <ToggleRow
                  label="Continuum Triangle FEM Membrane"
                  description="Inversion-safe Neo-Hookean triangle shear & area mechanics for authentic woven drape."
                  checked={solver.femMembrane !== false}
                  onChange={v => sim.updateSolverParams({ femMembrane: v })}
                  testId="sim3d-settings-fem-membrane"
                />
                <ToggleRow
                  label="Adaptive Warm-Start Initialization"
                  description="Tracks vertical velocity change so skin-supported cloth stays rock-steady with zero sag."
                  checked={solver.adaptiveInit !== false}
                  onChange={v => sim.updateSolverParams({ adaptiveInit: v })}
                  testId="sim3d-settings-adaptive-init"
                />
              </div>
            </div>
          )}

          {/* TAB 3: COLLISION */}
          {settingsActiveTab === 'collision' && (
            <div data-testid="sim3d-settings-panel-collision" className="space-y-4">
              {/* Surface Collision Mode */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  Avatar Surface Collision Engine
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {COLLISION_MODE_OPTIONS.map(opt => {
                    const active = settings.surfaceCollisionMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-settings-collision-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.updateSimulationSettings({ surfaceCollisionMode: opt.id })}
                        className={`p-2.5 rounded-xs border text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:bg-white'
                        }`}
                      >
                        <div className="text-[11.5px] font-semibold">{opt.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 leading-snug ${
                            active ? 'text-neutral-300' : 'text-neutral-500'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* BVH Contact Stride */}
              <div
                className={`space-y-1.5 ${
                  settings.surfaceCollisionMode === 'capsules-only' ? 'opacity-50' : ''
                }`}
              >
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  BVH Surface Contact Refresh Cadence
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {STRIDE_OPTIONS.map(opt => {
                    const active = settings.bvhContactStride === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={settings.surfaceCollisionMode === 'capsules-only'}
                        data-testid={`sim3d-settings-stride-${opt.value}`}
                        aria-pressed={active}
                        onClick={() => sim.updateSimulationSettings({ bvhContactStride: opt.value })}
                        className={`h-7 rounded-xs border text-[11px] font-mono cursor-pointer transition-colors disabled:cursor-not-allowed ${
                          active
                            ? 'bg-[#C2593F] text-white border-[#C2593F] font-semibold'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Collision Toggles */}
              <div className="pt-2 border-t border-neutral-200">
                <ToggleRow
                  label="Post-Step Anti-Poke Guard"
                  description="Projects cloth triangles outside the animated avatar surface after each solver frame."
                  checked={settings.postStepSurfaceProjection}
                  disabled={settings.surfaceCollisionMode === 'capsules-only'}
                  onChange={v => sim.updateSimulationSettings({ postStepSurfaceProjection: v })}
                  testId="sim3d-settings-antipoke"
                />
                <ToggleRow
                  label="Lockstep Avatar Synchronization"
                  description="Advances avatar walk motion in exact lockstep with each cloth frame to eliminate lag."
                  checked={settings.lockstepAvatarSync}
                  onChange={v => sim.updateSimulationSettings({ lockstepAvatarSync: v })}
                  testId="sim3d-settings-lockstep"
                />
                <ToggleRow
                  label="Cloth Self-Collision"
                  description="Prevents overlapping cloth folds and pleats from passing through each other."
                  checked={sim.construction.selfCollision}
                  onChange={v => sim.updateConstruction({ selfCollision: v })}
                  testId="sim3d-settings-self-collision"
                />
                <ToggleRow
                  label="DAT Separating-Plane Truncation"
                  description="Velocity-weighted Divide-and-Truncate separating planes prevent fold & multi-layer clipping."
                  checked={solver.datCollision !== false}
                  disabled={!sim.construction.selfCollision}
                  onChange={v => sim.updateSolverParams({ datCollision: v })}
                  testId="sim3d-settings-dat-collision"
                />
              </div>

              {/* Collision Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 pt-2 border-t border-neutral-200">
                <SliderRow
                  label="Skin Clearance"
                  valueText={`${(sim.physicsOverride.collisionThicknessMm ?? 2.5).toFixed(1)} mm`}
                  min={1.5}
                  max={16}
                  step={0.5}
                  value={sim.physicsOverride.collisionThicknessMm ?? 2.5}
                  onChange={v => sim.updatePhysicsOverride({ collisionThicknessMm: v })}
                  testId="sim3d-settings-clearance"
                />
                <SliderRow
                  label="Self-Collision Offset"
                  valueText={`${solver.selfCollisionOffsetMm.toFixed(1)} mm`}
                  min={4}
                  max={24}
                  step={0.5}
                  value={solver.selfCollisionOffsetMm}
                  onChange={v => sim.updateSolverParams({ selfCollisionOffsetMm: v })}
                  testId="sim3d-settings-self-offset"
                />
                <SliderRow
                  label="Skin Friction"
                  valueText={`${Math.round(sim.physicsOverride.friction * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={sim.physicsOverride.friction}
                  onChange={v => sim.updatePhysicsOverride({ friction: v })}
                  testId="sim3d-settings-friction"
                />
              </div>
            </div>
          )}

          {/* TAB 4: VIEWPORT */}
          {settingsActiveTab === 'viewport' && (
            <div data-testid="sim3d-settings-panel-viewport" className="space-y-5">
              {/* Studio Lighting */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  Studio Lighting Stage
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {LIGHTING_OPTIONS.map(opt => {
                    const active = sim.lightingPreset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`sim3d-settings-light-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => sim.setLightingPreset(opt.id)}
                        className={`h-7.5 px-2 rounded-xs border text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera Presets */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-neutral-800 block">
                  Camera Angle
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {CAMERA_PRESETS.map(cam => (
                    <button
                      key={cam.id}
                      type="button"
                      data-testid={`sim3d-settings-cam-${cam.id}`}
                      onClick={() => sim.setCameraPreset(cam.id)}
                      className="h-7 rounded-xs border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-[11px] font-mono text-neutral-800 cursor-pointer transition-colors"
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scene Visibility Flags */}
              <div className="pt-2 border-t border-neutral-200">
                <ToggleRow
                  label="Show Avatar"
                  description="Toggle human model or dress form visibility."
                  checked={sim.sceneVisibility.showAvatar}
                  onChange={() => sim.toggleSceneFlag('showAvatar')}
                  testId="sim3d-settings-vis-avatar"
                />
                <ToggleRow
                  label="Show Cloth Garment"
                  description="Toggle simulated 3D garment mesh visibility."
                  checked={sim.sceneVisibility.showGarment}
                  onChange={() => sim.toggleSceneFlag('showGarment')}
                  testId="sim3d-settings-vis-garment"
                />
                <ToggleRow
                  label="Show 3D Seam Lines"
                  description="Display stitched seam lines between pattern panels."
                  checked={sim.sceneVisibility.showSeamLines}
                  onChange={() => sim.toggleSceneFlag('showSeamLines')}
                  testId="sim3d-settings-vis-seams"
                />
                <ToggleRow
                  label="Show Studio Floor Grid"
                  description="Display calibrated floor measurement grid."
                  checked={sim.sceneVisibility.showStudioGrid}
                  onChange={() => sim.toggleSceneFlag('showStudioGrid')}
                  testId="sim3d-settings-vis-grid"
                />
                <ToggleRow
                  label="Show Cloth Pins"
                  description="Display active garment pins anchored on the mesh."
                  checked={sim.sceneVisibility.showPins}
                  onChange={() => sim.toggleSceneFlag('showPins')}
                  testId="sim3d-settings-vis-pins"
                />
                <ToggleRow
                  label="Show Arrangement Points"
                  description="Display blue 3D panel placement guide points around the avatar."
                  checked={sim.sceneVisibility.showArrangementPoints}
                  onChange={() => sim.toggleSceneFlag('showArrangementPoints')}
                  testId="sim3d-settings-vis-arrangement"
                />
                <ToggleRow
                  label="Show Collision Mesh Overlay"
                  description="Overlay the exact live BVH skin triangle surface (cyan) and inscribed collider capsules (amber/violet)."
                  checked={sim.sceneVisibility.showCollisionMesh}
                  onChange={() => sim.toggleSceneFlag('showCollisionMesh')}
                  testId="sim3d-settings-vis-collision"
                />
                {sim.riggedAvatarPreset !== 'dress-form' && (
                  <ToggleRow
                    label="Show Skeleton Rig Overlay"
                    description="Overlay X-ray bone hierarchy inside the rigged avatar."
                    checked={sim.showSkeleton}
                    onChange={() => sim.toggleShowSkeleton()}
                    testId="sim3d-settings-vis-skeleton"
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-neutral-200 bg-neutral-50 shrink-0">
          <button
            type="button"
            data-testid="sim3d-settings-reset-all-btn"
            onClick={() => {
              sim.resetSolverParams();
              sim.resetSimulationSettings();
            }}
            className="h-8 px-3 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset All Defaults</span>
          </button>

          <button
            type="button"
            data-testid="sim3d-settings-done-btn"
            onClick={() => setSettingsMenuOpen(false)}
            className="h-8 px-4 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[11.5px] font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
});

SimulationSettingsModal.displayName = 'SimulationSettingsModal';
