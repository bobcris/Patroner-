/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Activity,
  User,
  Wind,
  Sun,
  Download,
  Camera,
  RotateCw,
  Trash2,
  RefreshCw
} from 'lucide-react';
import type {
  AvatarDisplayStyle,
  ExtendedAvatarPoseId,
  ParticleDistanceMm,
  SimulationCameraPreset,
  SimulationLightingPreset,
  SimulationVisualizationMode
} from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

type BottomDockTab = 'fabric' | 'fit' | 'avatar' | 'physics' | 'stage';

const FABRIC_SWATCH_META: Readonly<
  Record<string, { readonly bg: string; readonly stripe: string; readonly short: string }>
> = {
  'wool-crepe': { bg: '#3A3835', stripe: '#56524C', short: 'Wool' },
  'cotton-twill': { bg: '#C7B89E', stripe: '#AE9C7F', short: 'Twill' },
  'silk-charmeuse': { bg: '#7D3C4A', stripe: '#A85769', short: 'Silk' },
  'linen-heavy': { bg: '#D8CEBC', stripe: '#B9AA90', short: 'Linen' },
  'selvedge-denim': { bg: '#2C3D55', stripe: '#4C6485', short: 'Denim' },
  'ponte-roma': { bg: '#25282E', stripe: '#3E434E', short: 'Ponte' }
};

const COLORWAY_DOTS: ReadonlyArray<{ readonly hex: string | null; readonly label: string; readonly preview: string }> = [
  { hex: null, label: 'Native', preview: 'conic-gradient(#D8CEBC, #7D3C4A, #2C3D55, #D8CEBC)' },
  { hex: '#F3EFE6', label: 'Ivory', preview: '#F3EFE6' },
  { hex: '#1F1E1C', label: 'Noir', preview: '#1F1E1C' },
  { hex: '#8F2D36', label: 'Bordeaux', preview: '#8F2D36' },
  { hex: '#28405C', label: 'Marine', preview: '#28405C' },
  { hex: '#4B5A45', label: 'Olive', preview: '#4B5A45' },
  { hex: '#B97A4B', label: 'Camel', preview: '#B97A4B' },
  { hex: '#C7A9B3', label: 'Blush', preview: '#C7A9B3' }
];

const CAMERA_PRESETS: ReadonlyArray<{ readonly id: SimulationCameraPreset; readonly label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'three-quarter', label: '3/4' },
  { id: 'right', label: 'Side' },
  { id: 'back', label: 'Back' },
  { id: 'top', label: 'Top' },
  { id: 'hem', label: 'Hem' }
];

const POSE_CARDS: ReadonlyArray<{ readonly id: ExtendedAvatarPoseId; readonly label: string; readonly svgPath: string }> = [
  {
    id: 'CANONICAL_A_POSE',
    label: 'A-Pose',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M11 11h10l3 8m-13-8l-3 8m4-8l1 9l-2 9m6-9l2 9'
  },
  {
    id: 'TAILORED_STAND',
    label: 'Stand',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l1 8m-9-8l-1 8m2-8l1 9l-1 9m4-9l1 9'
  },
  {
    id: 'ARM_FORWARD_45',
    label: 'Arm 45°',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l5-2m-13 2l-4 4m5-4l1 9l-1 9m4-9l1 9'
  },
  {
    id: 'RUNWAY_STRIDE',
    label: 'Runway',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M12 11h8l3 7m-11-7l-2 7m3-7l1 9l-3 9m5-9l4 9'
  },
  {
    id: 'SEATED_90',
    label: 'Seated',
    svgPath: 'M16 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5M13 11h6l3 6m-9-6l-2 6m3-6v8h6v7'
  }
];

const LIGHTING_SPHERES: ReadonlyArray<{
  readonly id: SimulationLightingPreset;
  readonly label: string;
  readonly sphereGrad: string;
}> = [
  {
    id: 'atelier-daylight',
    label: 'Daylight',
    sphereGrad: 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #E7DFD3 58%, #B5AA98 100%)'
  },
  {
    id: 'runway-spot',
    label: 'Runway',
    sphereGrad: 'radial-gradient(circle at 50% 20%, #FFF3D4 0%, #595247 55%, #161513 100%)'
  },
  {
    id: 'dramatic-rim',
    label: 'Rim Noir',
    sphereGrad: 'radial-gradient(circle at 78% 30%, #FFB870 0%, #2B3B5C 52%, #0D0F14 100%)'
  },
  {
    id: 'dark-cyclorama',
    label: 'Slate',
    sphereGrad: 'radial-gradient(circle at 35% 30%, #E8EEF8 0%, #586070 55%, #1E2026 100%)'
  }
];

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * CLO3D 8-Color Diagnostic Fit Map Vertical Scale Legend.
 * Visible only when Stress / Strain / Pressure / Ease map is active.
 */
export const CloFitMapLegend: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const mode = sim.visualizationMode;
  if (mode !== 'stress' && mode !== 'strain' && mode !== 'pressure' && mode !== 'ease') {
    return null;
  }

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const labels =
    mode === 'stress'
      ? { title: 'STRESS', top: '100 kPa', mid: '50', bot: '0 kPa' }
      : mode === 'strain'
        ? { title: 'STRAIN', top: '120%', mid: '110%', bot: '100%' }
        : mode === 'pressure'
          ? { title: 'PRESSURE', top: '2.5 kPa', mid: '1.2', bot: '0 kPa' }
          : { title: 'FIT', top: 'Tight', mid: 'Wear', bot: 'Ease' };

  return (
    <div
      data-testid="sim3d-fit-legend"
      className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-sm border shadow-sm ${
        isDarkStage
          ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
          : 'bg-white border-neutral-300 text-neutral-800'
      }`}
    >
      <span className="text-[9px] font-mono font-semibold tracking-wider">{labels.title}</span>
      <div className="flex items-stretch gap-1.5 h-36">
        <div
          className="w-3 rounded-xs border border-black/15"
          style={{
            background:
              'linear-gradient(to bottom, #DC2626 0%, #F97316 18%, #FACC15 36%, #84CC16 54%, #10B981 72%, #06B6D4 86%, #1D4ED8 100%)'
          }}
        />
        <div className="flex flex-col justify-between text-[9px] font-mono tabular-nums opacity-80">
          <span>{labels.top}</span>
          <span>{labels.mid}</span>
          <span>{labels.bot}</span>
        </div>
      </div>
    </div>
  );
});

CloFitMapLegend.displayName = 'CloFitMapLegend';

/**
 * Unified Collapsible Bottom Studio Dock — Visual-First CLO3D Control Strip.
 * Default collapsed so 90%+ of the viewport remains pure unobstructed 3D garment stage.
 */
export const CloStudioBottomDock: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<BottomDockTab>('fabric');

  const isDarkStage = sim.lightingPreset !== 'atelier-daylight';
  const shellCls = isDarkStage
    ? 'bg-[#18191D] border-neutral-700 text-neutral-200'
    : 'bg-white border-neutral-300 text-neutral-900';
  const mutedCls = isDarkStage ? 'text-neutral-400' : 'text-neutral-500';
  const tileIdleCls = isDarkStage
    ? 'bg-[#22242A] border-neutral-700 hover:border-neutral-500 text-neutral-200'
    : 'bg-neutral-50 border-neutral-200 hover:border-neutral-400 text-neutral-800';

  const openTab = (tab: BottomDockTab) => {
    if (expanded && activeTab === tab) {
      setExpanded(false);
    } else {
      setActiveTab(tab);
      setExpanded(true);
    }
  };

  const handleWindCompassPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.buttons !== 1 && e.type === 'pointermove') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const angleRad = Math.atan2(dx, -dy);
    const azimuthDeg = Math.round(((angleRad * 180) / Math.PI + 360) % 360);
    const radiusFrac = Math.min(1, Math.hypot(dx, dy) / (rect.width * 0.44));
    const speedMps = Number((0.8 + radiusFrac * 9.2).toFixed(1));
    sim.updateWind({ enabled: true, azimuthDeg, speedMps });
    if (!sim.isRunning) {
      sim.setIsRunning(true);
    }
  };

  const handleExportPNG = () => {
    const dataUrl = sim.captureSnapshot();
    if (dataUrl) {
      triggerDownload(dataUrl, `patroner-3d-drape-${Date.now()}.png`);
    }
  };

  const handleExportOBJ = () => {
    const obj = sim.exportOBJ();
    if (!obj) return;
    const blob = new Blob([obj], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `patroner-garment-${sim.selectedFabricId}.obj`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportGLB = async () => {
    const blob = await sim.exportGLB();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `patroner-garment-${sim.selectedFabricId}.glb`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const tabs: ReadonlyArray<{
    readonly id: BottomDockTab;
    readonly label: string;
    readonly Icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'fabric', label: 'Fabric', Icon: Layers },
    { id: 'fit', label: 'Fit Maps', Icon: Activity },
    { id: 'avatar', label: 'Avatar', Icon: User },
    { id: 'physics', label: 'Physics', Icon: Wind },
    { id: 'stage', label: 'Stage', Icon: Sun }
  ];

  const windRad = (sim.wind.azimuthDeg * Math.PI) / 180;
  const windNorm = Math.min(1, sim.wind.speedMps / 10);
  const windDotX = 36 + Math.sin(windRad) * windNorm * 26;
  const windDotY = 36 - Math.cos(windRad) * windNorm * 26;

  return (
    <div
      data-testid="sim3d-bottom-dock"
      className="pointer-events-none absolute bottom-2.5 inset-x-3 z-10 flex flex-col items-center gap-1.5"
    >
      {/* Expandable Visual Studio Strip */}
      {expanded && (
        <div
          data-testid={`sim3d-dock-panel-${activeTab}`}
          className={`pointer-events-auto w-full max-w-4xl rounded-sm border shadow-md px-3.5 py-2.5 ${shellCls}`}
        >
          {/* 1. FABRIC SWATCHES, COLORWAY & PHYSICS */}
          {activeTab === 'fabric' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Visual Textile Swatch Tiles */}
              <div className="flex items-center gap-1.5">
                {sim.fabricCatalog.map(fab => {
                  const meta = FABRIC_SWATCH_META[fab.id] ?? {
                    bg: '#666',
                    stripe: '#888',
                    short: fab.name.slice(0, 6)
                  };
                  const active = sim.selectedFabricId === fab.id;
                  return (
                    <button
                      key={fab.id}
                      type="button"
                      data-testid={`sim3d-swatch-${fab.id}`}
                      title={`${fab.name} · ${fab.gsm} gsm`}
                      onClick={() => sim.setSelectedFabricId(fab.id)}
                      className={`group flex flex-col items-center gap-1 p-1 rounded-xs border cursor-pointer transition-all ${
                        active
                          ? 'border-[#C2593F] ring-1 ring-[#C2593F]'
                          : isDarkStage
                            ? 'border-neutral-700 hover:border-neutral-500'
                            : 'border-neutral-200 hover:border-neutral-400'
                      }`}
                    >
                      <span
                        className="w-10 h-10 rounded-xs block border border-black/15"
                        style={{
                          backgroundColor: meta.bg,
                          backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 3px, ${meta.stripe}55 3px, ${meta.stripe}55 5px)`
                        }}
                      />
                      <span className="text-[10px] font-medium leading-none">{meta.short}</span>
                    </button>
                  );
                })}
              </div>

              {/* Colorway Dye Dots */}
              <div className="flex flex-col gap-1.5">
                <span className={`text-[9px] font-mono uppercase tracking-wider ${mutedCls}`}>
                  Colorway
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {COLORWAY_DOTS.map(dot => {
                    const active = sim.physicsOverride.colorwayHex === dot.hex;
                    return (
                      <button
                        key={dot.label}
                        type="button"
                        title={dot.label}
                        onClick={() => sim.updatePhysicsOverride({ colorwayHex: dot.hex })}
                        className={`w-5 h-5 rounded-full border cursor-pointer ${
                          active ? 'ring-2 ring-[#C2593F] ring-offset-1' : 'border-black/25'
                        }`}
                        style={{ background: dot.preview }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Compact Visual Physics Sliders */}
              <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 flex-1 min-w-[260px]">
                {(
                  [
                    ['Weight', 'weightScale', 0.5, 1.8, `${Math.round(sim.selectedFabric.gsm * sim.physicsOverride.weightScale)}g`],
                    ['Warp', 'warpStretch', 0.4, 2.2, `${Math.round(sim.physicsOverride.warpStretch * 100)}%`],
                    ['Weft', 'weftStretch', 0.4, 2.2, `${Math.round(sim.physicsOverride.weftStretch * 100)}%`],
                    ['Bend', 'bendingStiffness', 0.3, 2.5, `${Math.round(sim.physicsOverride.bendingStiffness * 100)}%`],
                    ['Shear', 'shearStiffness', 0.4, 2.2, `${Math.round(sim.physicsOverride.shearStiffness * 100)}%`],
                    ['Seam', 'seamTension', 0.78, 1.15, `${Math.round(sim.physicsOverride.seamTension * 100)}%`]
                  ] as const
                ).map(([label, key, min, max, readout]) => (
                  <label key={key} className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={mutedCls}>{label}</span>
                      <span className="tabular-nums">{readout}</span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={0.05}
                      value={sim.physicsOverride[key]}
                      onChange={e =>
                        sim.updatePhysicsOverride({ [key]: Number(e.target.value) })
                      }
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                title="Reset fabric physics"
                onClick={sim.resetPhysicsOverride}
                className={`p-1.5 rounded-xs border cursor-pointer ${tileIdleCls}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 2. CLO3D 4 DIAGNOSTIC FIT MAPS + STEAM DIAL */}
          {activeTab === 'fit' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                {(
                  [
                    ['stress', 'Stress', `${sim.metrics.maxStressKpa.toFixed(0)} kPa`],
                    ['strain', 'Strain', `${(100 + sim.metrics.maxStrainPct).toFixed(1)}%`],
                    ['pressure', 'Pressure', `${sim.metrics.avgPressureKpa.toFixed(2)} kPa`],
                    ['ease', 'Fit Ease', `${sim.metrics.minEaseCm.toFixed(1)} cm`]
                  ] as ReadonlyArray<readonly [SimulationVisualizationMode, string, string]>
                ).map(([modeId, label, metric]) => {
                  const active = sim.visualizationMode === modeId;
                  return (
                    <button
                      key={modeId}
                      type="button"
                      data-testid={`sim3d-fitcard-${modeId}`}
                      onClick={() => sim.setVisualizationMode(modeId)}
                      className={`w-34 px-2.5 py-2 rounded-xs border text-left cursor-pointer transition-all ${
                        active
                          ? 'border-[#C2593F] ring-1 ring-[#C2593F]'
                          : tileIdleCls
                      }`}
                    >
                      <div
                        className="h-2.5 w-full rounded-xs mb-1.5"
                        style={{
                          background:
                            modeId === 'ease'
                              ? 'linear-gradient(to right, #DC2626, #FACC15, #10B981, #06B6D4)'
                              : 'linear-gradient(to right, #1D4ED8, #06B6D4, #10B981, #FACC15, #DC2626)'
                        }}
                      />
                      <div className="flex items-baseline justify-between gap-1.5 whitespace-nowrap">
                        <span className="text-[11px] font-semibold">{label}</span>
                        <span className="text-[10px] font-mono tabular-nums opacity-85">{metric}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Steam Brush Shrink / Ease Control */}
              <div className="flex items-center gap-3 pl-3 border-l border-neutral-200/30">
                <label className="flex flex-col gap-1 w-44">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className={mutedCls}>Steam Shrink / Ease</span>
                    <span className="tabular-nums font-semibold">
                      {sim.steamShrinkPct > 0 ? `+${sim.steamShrinkPct}%` : `${sim.steamShrinkPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={5}
                    step={0.5}
                    value={sim.steamShrinkPct}
                    onChange={e => sim.setSteamShrinkPct(Number(e.target.value))}
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => sim.setStudioTool('steam')}
                  className={`h-8 px-2.5 rounded-xs text-[11px] font-medium cursor-pointer border ${
                    sim.studioTool === 'steam'
                      ? 'bg-[#C2593F] text-white border-[#C2593F]'
                      : tileIdleCls
                  }`}
                >
                  Steam Tool
                </button>
              </div>
            </div>
          )}

          {/* 3. AVATAR POSE SILHOUETTES, STYLE & MORPH SLIDERS */}
          {activeTab === 'avatar' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Visual Pose Silhouette Cards */}
              <div className="flex items-center gap-1.5">
                {POSE_CARDS.map(pose => {
                  const active = sim.poseId === pose.id;
                  return (
                    <button
                      key={pose.id}
                      type="button"
                      data-testid={`sim3d-pose-${pose.id}`}
                      onClick={() => sim.setPoseId(pose.id)}
                      className={`w-14 py-1.5 rounded-xs border flex flex-col items-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-[#C2593F] text-white border-[#C2593F]'
                          : tileIdleCls
                      }`}
                    >
                      <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d={pose.svgPath} />
                      </svg>
                      <span className="text-[9px] font-medium leading-none">{pose.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Avatar Finish Style */}
              <div className="flex flex-col gap-1">
                <span className={`text-[9px] font-mono uppercase tracking-wider ${mutedCls}`}>
                  Form Style
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      ['linen-form', 'Linen'],
                      ['studio-mannequin', 'Studio'],
                      ['xray-glass', 'X-Ray'],
                      ['wireframe', 'Cage']
                    ] as ReadonlyArray<readonly [AvatarDisplayStyle, string]>
                  ).map(([styleId, label]) => (
                    <button
                      key={styleId}
                      type="button"
                      onClick={() => sim.setAvatarStyle(styleId)}
                      className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                        sim.avatarStyle === styleId
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : tileIdleCls
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Sculptural Morph Sliders */}
              <div className="grid grid-cols-3 gap-3 flex-1 min-w-[240px]">
                {(
                  [
                    ['Bust', 'bustDeltaCm', sim.avatarMorph.bustDeltaCm],
                    ['Waist', 'waistDeltaCm', sim.avatarMorph.waistDeltaCm],
                    ['Hip', 'hipDeltaCm', sim.avatarMorph.hipDeltaCm]
                  ] as const
                ).map(([label, key, val]) => (
                  <label key={key} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={mutedCls}>{label}</span>
                      <span className="tabular-nums">{val > 0 ? `+${val}` : val} cm</span>
                    </div>
                    <input
                      type="range"
                      min={-8}
                      max={10}
                      step={1}
                      value={val}
                      onChange={e => sim.updateAvatarMorph({ [key]: Number(e.target.value) })}
                      className="w-full h-1 accent-[#C2593F] cursor-pointer"
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                title="Reset avatar morphs"
                onClick={sim.resetAvatarMorph}
                className={`p-1.5 rounded-xs border cursor-pointer ${tileIdleCls}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 4. INTERACTIVE WIND COMPASS, PARTICLE DISTANCE & PINS/TACKS */}
          {activeTab === 'physics' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Interactive 2D Wind Compass */}
              <div className="flex items-center gap-3">
                <svg
                  viewBox="0 0 72 72"
                  data-testid="sim3d-wind-compass"
                  onPointerDown={handleWindCompassPointer}
                  onPointerMove={handleWindCompassPointer}
                  className="w-16 h-16 cursor-crosshair shrink-0 select-none"
                >
                  <circle
                    cx="36"
                    cy="36"
                    r="31"
                    fill={isDarkStage ? '#111216' : '#F5F4F0'}
                    stroke={sim.wind.enabled ? '#10B981' : '#9CA3AF'}
                    strokeWidth="1.5"
                  />
                  <circle cx="36" cy="36" r="16" fill="none" stroke="#9CA3AF" strokeOpacity="0.35" strokeDasharray="2 2" />
                  <line x1="36" y1="6" x2="36" y2="66" stroke="#9CA3AF" strokeOpacity="0.25" />
                  <line x1="6" y1="36" x2="66" y2="36" stroke="#9CA3AF" strokeOpacity="0.25" />
                  <line
                    x1="36"
                    y1="36"
                    x2={windDotX}
                    y2={windDotY}
                    stroke={sim.wind.enabled ? '#10B981' : '#C2593F'}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <circle
                    cx={windDotX}
                    cy={windDotY}
                    r="4.5"
                    fill={sim.wind.enabled ? '#10B981' : '#C2593F'}
                  />
                </svg>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold">Wind</span>
                    <button
                      type="button"
                      onClick={() => sim.updateWind({ enabled: !sim.wind.enabled })}
                      className={`h-5 px-2 rounded-xs text-[10px] font-mono cursor-pointer ${
                        sim.wind.enabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-neutral-200 text-neutral-700'
                      }`}
                    >
                      {sim.wind.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <span className={`text-[10px] font-mono tabular-nums ${mutedCls}`}>
                    {sim.wind.speedMps.toFixed(1)} m/s · {sim.wind.azimuthDeg}°
                  </span>
                </div>
              </div>

              {/* CLO3D Particle Distance (Mesh Resolution) */}
              <div className="flex flex-col gap-1">
                <span className={`text-[9px] font-mono uppercase tracking-wider ${mutedCls}`}>
                  Particle Distance
                </span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      [20, '20mm', 'Draft'],
                      [12, '12mm', 'Atelier'],
                      [8, '8mm', 'Couture']
                    ] as ReadonlyArray<readonly [ParticleDistanceMm, string, string]>
                  ).map(([pd, mm, tag]) => {
                    const active = sim.particleDistanceMm === pd;
                    return (
                      <button
                        key={pd}
                        type="button"
                        data-testid={`sim3d-pd-${pd}`}
                        onClick={() => sim.setParticleDistanceMm(pd)}
                        className={`px-2.5 py-1.5 rounded-xs border text-center cursor-pointer ${
                          active
                            ? 'bg-[#C2593F] text-white border-[#C2593F]'
                            : tileIdleCls
                        }`}
                      >
                        <div className="text-[11px] font-mono font-semibold leading-none">{mm}</div>
                        <div className="text-[9px] opacity-80 mt-0.5 leading-none">{tag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Pins & Tacks Quick Pills */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sim.pins.length === 0}
                  onClick={sim.clearPins}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Pins ({sim.pins.length})</span>
                </button>
                <button
                  type="button"
                  disabled={sim.tacks.length === 0}
                  onClick={sim.clearTacks}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${tileIdleCls}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Tacks ({sim.tacks.length})</span>
                </button>
              </div>
            </div>
          )}

          {/* 5. STUDIO LIGHTING SPHERES, TURNTABLE & 3D EXPORT */}
          {activeTab === 'stage' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Visual Lighting Sphere Thumbnails */}
              <div className="flex items-center gap-2">
                {LIGHTING_SPHERES.map(light => {
                  const active = sim.lightingPreset === light.id;
                  return (
                    <button
                      key={light.id}
                      type="button"
                      data-testid={`sim3d-light-${light.id}`}
                      onClick={() => sim.setLightingPreset(light.id)}
                      className={`flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-xs border cursor-pointer ${
                        active
                          ? 'border-[#C2593F] ring-1 ring-[#C2593F]'
                          : tileIdleCls
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-full block shadow-inner border border-black/20"
                        style={{ background: light.sphereGrad }}
                      />
                      <span className="text-[10px] font-medium leading-none">{light.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Turntable & Real Exporters */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="sim3d-turntable-btn"
                  aria-pressed={sim.turntableEnabled}
                  onClick={sim.toggleTurntable}
                  className={`h-8 px-3 rounded-xs border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    sim.turntableEnabled
                      ? 'bg-[#C2593F] text-white border-[#C2593F]'
                      : tileIdleCls
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>360°</span>
                </button>

                <button
                  type="button"
                  data-testid="sim3d-export-png"
                  onClick={handleExportPNG}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer ${tileIdleCls}`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>.PNG</span>
                </button>

                <button
                  type="button"
                  data-testid="sim3d-export-glb"
                  onClick={() => void handleExportGLB()}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer ${tileIdleCls}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.GLB</span>
                </button>

                <button
                  type="button"
                  data-testid="sim3d-export-obj"
                  onClick={handleExportOBJ}
                  className={`h-8 px-2.5 rounded-xs border text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer ${tileIdleCls}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.OBJ</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Always-Available Bottom Dock Bar */}
      <div
        className={`pointer-events-auto flex items-center gap-1 rounded-sm border shadow-sm px-1.5 py-1 ${shellCls}`}
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = expanded && activeTab === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`sim3d-dock-tab-${id}`}
              aria-expanded={active}
              onClick={() => openTab(id)}
              className={`h-7 px-2.5 rounded-xs text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#C2593F] text-white'
                  : isDarkStage
                    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}

        <div
          className={`h-4 w-px mx-1 ${isDarkStage ? 'bg-neutral-700' : 'bg-neutral-200'}`}
          aria-hidden="true"
        />

        {/* Compact Camera Presets */}
        <div role="group" aria-label="Camera View Presets" className="hidden md:flex items-center gap-0.5">
          {CAMERA_PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              data-testid={`sim3d-cam-${preset.id}`}
              onClick={() => sim.setCameraPreset(preset.id)}
              className={`h-6 px-1.5 rounded-xs text-[10px] font-mono cursor-pointer ${
                isDarkStage
                  ? 'text-neutral-400 hover:bg-neutral-800 hover:text-white'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          data-testid="sim3d-dock-collapse-btn"
          aria-label={expanded ? 'Collapse studio dock' : 'Expand studio dock'}
          onClick={() => setExpanded(prev => !prev)}
          className={`h-7 w-7 rounded-xs flex items-center justify-center cursor-pointer ${
            isDarkStage ? 'hover:bg-neutral-800' : 'hover:bg-neutral-100'
          }`}
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
});

CloStudioBottomDock.displayName = 'CloStudioBottomDock';
