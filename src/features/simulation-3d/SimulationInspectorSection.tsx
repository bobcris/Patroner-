/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  CornerUpLeft,
  GitBranch,
  Pin,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Cpu
} from 'lucide-react';
import type {
  ClothSolverQualityPreset,
  ExtendedAvatarPoseId,
  ParticleDistanceMm
} from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import {
  FABRIC_LIBRARY_CATEGORIES,
  getSimulationFabricById
} from '../../engine/fabric/simulation-fabric-library';

const POSE_OPTIONS: ReadonlyArray<{ id: ExtendedAvatarPoseId; label: string }> = [
  { id: 'CANONICAL_A_POSE', label: 'Canonical A-Pose' },
  { id: 'TAILORED_STAND', label: 'Tailored Stand' },
  { id: 'ARM_FORWARD_45', label: 'Arm Forward 45°' },
  { id: 'RUNWAY_STRIDE', label: 'Runway Stride' },
  { id: 'CATWALK_WALK', label: 'Catwalk Walk' },
  { id: 'SEATED_90', label: 'Seated 90°' }
];

export const SimulationInspectorSection: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const [paramsExpanded, setParamsExpanded] = useState(true);

  return (
    <div data-testid="inspector-simulation-3d" className="space-y-4">
      {/* 1. Authority & Mesh Source Provenance */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide">
            Simulation Source
          </span>
          <span
            data-testid="sim3d-mesh-source-badge"
            className={`px-1.5 py-0.5 rounded-xs font-mono text-[10px] font-semibold border ${
              sim.meshSource === 'proposal-preview'
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-neutral-100 border-neutral-300 text-neutral-800'
            }`}
          >
            {sim.meshSource === 'proposal-preview' ? 'PROPOSAL PREVIEW' : 'BASELINE C0'}
          </span>
        </div>

        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xs px-2.5 py-1.5 leading-relaxed">
          Prototype advisory drape simulation only. Physical garment validation (AC-09) remains PENDING; isProductionReady: false.
        </p>

        {sim.meshSource === 'proposal-preview' ? (
          <div
            data-testid="sim3d-proposal-provenance-card"
            className="p-2.5 rounded-xs border border-amber-300 bg-amber-50/70 space-y-2 text-[11px]"
          >
            <div className="flex items-center gap-1.5 font-semibold text-amber-950">
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>Opt-In Unverified Proposal Preview</span>
            </div>
            <dl className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-amber-950/90">
              <div>
                <dt className="text-amber-800/80">Origin Spec</dt>
                <dd>{sim.proposalProvenance.originSpecRevision}</dd>
              </div>
              <div>
                <dt className="text-amber-800/80">Edited Pieces</dt>
                <dd>{sim.proposalProvenance.editedPieceCount}</dd>
              </div>
            </dl>
            {sim.proposalProvenance.isStale && (
              <div
                data-testid="sim3d-proposal-stale-warning"
                className="flex items-start gap-1.5 text-[10px] text-rose-900 bg-rose-50 border border-rose-200 rounded-xs p-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-700 mt-0.5" />
                <span>
                  Preview stale: {sim.proposalProvenance.staleReasons.join(' · ')}
                </span>
              </div>
            )}
            <button
              type="button"
              data-testid="inspector-return-baseline-btn"
              onClick={sim.returnToBaseline}
              className="w-full h-7 px-2.5 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CornerUpLeft className="w-3.5 h-3.5" />
              Return to Baseline Geometry
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="inspector-enter-proposal-preview-btn"
            onClick={sim.enterProposalPreview}
            className="w-full h-7 px-2.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Opt-In Proposal Preview
          </button>
        )}
      </section>

      {/* 1B. Live FPS & Cloth Simulation Parameters */}
      <section
        data-testid="sim3d-solver-params-inspector"
        className="pt-3 border-t border-neutral-100 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            aria-expanded={paramsExpanded}
            onClick={() => setParamsExpanded(prev => !prev)}
            className="flex items-center gap-1 text-[11px] font-semibold text-neutral-700 tracking-wide cursor-pointer"
          >
            {paramsExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-neutral-500" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-neutral-500" />
            )}
            <SlidersHorizontal className="w-3 h-3 text-[#C2593F]" />
            <span>Cloth Simulation Parameters</span>
          </button>
          <button
            type="button"
            data-testid="sim3d-inspector-reset-solver"
            title="Reset all cloth simulation parameters"
            onClick={sim.resetSolverParams}
            className="p-1 rounded-xs border border-neutral-200 hover:bg-neutral-100 text-neutral-500 hover:text-neutral-900 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        {/* Live FPS & Solver Step Performance Strip */}
        <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
          <div className="px-2 py-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
            <div className="text-[9px] text-neutral-500 uppercase">FPS</div>
            <div
              data-testid="sim3d-inspector-fps"
              className={`font-semibold ${
                sim.fps >= 30
                  ? 'text-emerald-700'
                  : sim.fps >= 15
                    ? 'text-amber-700'
                    : 'text-neutral-900'
              }`}
            >
              {sim.fps} fps
            </div>
          </div>
          <div className="px-2 py-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
            <div className="text-[9px] text-neutral-500 uppercase">Step</div>
            <div className="font-semibold text-neutral-900">
              {sim.isRunning ? `${sim.metrics.stepTimeMs.toFixed(1)} ms` : 'Paused'}
            </div>
          </div>
          <div className="px-2 py-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
            <div className="text-[9px] text-neutral-500 uppercase">Solver</div>
            <div className="font-semibold text-neutral-900">
              {sim.solverParams.substeps}×{sim.solverParams.constraintIterations}
            </div>
          </div>
        </div>

        {paramsExpanded && (
          <div className="space-y-3 pt-0.5">
            {/* Solver Quality Presets */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-neutral-500">
                <span>Solver Preset</span>
                <span className="font-mono uppercase text-[9px] text-neutral-400">
                  {sim.solverQualityPreset}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['turbo', 'Turbo'],
                    ['fast', 'Fast'],
                    ['balanced', 'Balanced'],
                    ['couture', 'Couture']
                  ] as ReadonlyArray<readonly [ClothSolverQualityPreset, string]>
                ).map(([presetId, label]) => {
                  const active = sim.solverQualityPreset === presetId;
                  return (
                    <button
                      key={presetId}
                      type="button"
                      data-testid={`sim3d-solver-preset-${presetId}`}
                      aria-pressed={active}
                      onClick={() => sim.applySolverQualityPreset(presetId)}
                      className={`h-6.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#C2593F] text-white border-[#C2593F]'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mesh Particle Distance (2mm – 20mm) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-neutral-500">
                <span>Particle Distance</span>
                <span className="font-mono tabular-nums text-neutral-800">
                  {sim.particleDistanceMm} mm
                  {sim.particleDistanceMm <= 4 ? ' · Ultra' : ''}
                </span>
              </div>
              <input
                type="range"
                aria-label="Particle Distance (mm)"
                data-testid="sim3d-inspector-pd-slider"
                min={2}
                max={20}
                step={1}
                value={sim.particleDistanceMm}
                onChange={e => sim.setParticleDistanceMm(Number(e.target.value))}
                className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
              />
              <div className="grid grid-cols-6 gap-1">
                {(
                  [
                    [20, '20'],
                    [12, '12'],
                    [8, '8'],
                    [5, '5'],
                    [3, '3'],
                    [2, '2']
                  ] as ReadonlyArray<readonly [ParticleDistanceMm, string]>
                ).map(([pd, label]) => (
                  <button
                    key={pd}
                    type="button"
                    data-testid={`sim3d-inspector-pd-${pd}`}
                    aria-pressed={sim.particleDistanceMm === pd}
                    title={`Set Particle Distance to ${pd}mm`}
                    onClick={() => sim.setParticleDistanceMm(pd)}
                    className={`h-6 rounded-xs border text-[9.5px] font-mono tabular-nums cursor-pointer transition-colors ${
                      sim.particleDistanceMm === pd
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Integrator & Forces */}
            <div className="space-y-2 pt-1.5 border-t border-neutral-100">
              <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wide">
                Integrator &amp; Forces
              </div>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Substeps</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {sim.solverParams.substeps}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth solver substeps"
                  data-testid="sim3d-param-substeps"
                  min={2}
                  max={12}
                  step={1}
                  value={sim.solverParams.substeps}
                  onChange={e => sim.updateSolverParams({ substeps: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Constraint Iterations</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {sim.solverParams.constraintIterations}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth constraint iterations"
                  data-testid="sim3d-param-iterations"
                  min={1}
                  max={8}
                  step={1}
                  value={sim.solverParams.constraintIterations}
                  onChange={e =>
                    sim.updateSolverParams({ constraintIterations: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Time Scale</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {sim.solverParams.timeScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Simulation time scale"
                  data-testid="sim3d-param-timescale"
                  min={0.25}
                  max={1.5}
                  step={0.05}
                  value={sim.solverParams.timeScale}
                  onChange={e => sim.updateSolverParams({ timeScale: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Gravity</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {sim.solverParams.gravityY.toFixed(2)} m/s²
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Gravity acceleration"
                  data-testid="sim3d-param-gravity"
                  min={-20}
                  max={5}
                  step={0.1}
                  value={sim.solverParams.gravityY}
                  onChange={e => sim.updateSolverParams({ gravityY: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Air Drag</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.solverParams.airDrag * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Aerodynamic air drag"
                  data-testid="sim3d-param-airdrag"
                  min={0}
                  max={3}
                  step={0.05}
                  value={sim.solverParams.airDrag}
                  onChange={e => sim.updateSolverParams({ airDrag: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>
            </div>

            {/* Collision & Contact */}
            <div className="space-y-2 pt-1.5 border-t border-neutral-100">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wide">
                  Collision &amp; Contact
                </span>
                <button
                  type="button"
                  data-testid="sim3d-inspector-self-collision"
                  aria-pressed={sim.construction.selfCollision}
                  onClick={() =>
                    sim.updateConstruction({ selfCollision: !sim.construction.selfCollision })
                  }
                  className={`h-5 px-1.5 rounded-xs border text-[9.5px] font-mono cursor-pointer ${
                    sim.construction.selfCollision
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-neutral-50 text-neutral-600 border-neutral-300'
                  }`}
                >
                  Self-Coll: {sim.construction.selfCollision ? 'ON' : 'OFF'}
                </button>
              </div>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Collision Offset</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {(sim.physicsOverride.collisionThicknessMm ?? 2.5).toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Avatar collision offset"
                  data-testid="sim3d-param-collision-offset"
                  min={1.5}
                  max={16.0}
                  step={0.5}
                  value={sim.physicsOverride.collisionThicknessMm ?? 2.5}
                  onChange={e =>
                    sim.updatePhysicsOverride({ collisionThicknessMm: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              {sim.construction.selfCollision && (
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-neutral-600">Self-Collision Dist</span>
                    <span className="tabular-nums font-medium text-neutral-900">
                      {sim.solverParams.selfCollisionOffsetMm.toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Self collision clearance distance"
                    data-testid="sim3d-param-selfcoll-dist"
                    min={4.0}
                    max={24.0}
                    step={0.5}
                    value={sim.solverParams.selfCollisionOffsetMm}
                    onChange={e =>
                      sim.updateSolverParams({ selfCollisionOffsetMm: Number(e.target.value) })
                    }
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </label>
              )}

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Skin Friction</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.physicsOverride.friction * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Skin contact friction"
                  data-testid="sim3d-param-friction"
                  min={0.1}
                  max={0.9}
                  step={0.02}
                  value={sim.physicsOverride.friction}
                  onChange={e => sim.updatePhysicsOverride({ friction: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Internal Damping</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.physicsOverride.damping * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth internal damping"
                  data-testid="sim3d-param-damping"
                  min={0.55}
                  max={1.65}
                  step={0.05}
                  value={sim.physicsOverride.damping}
                  onChange={e => sim.updatePhysicsOverride({ damping: Number(e.target.value) })}
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>
            </div>

            {/* Cloth Mechanics */}
            <div className="space-y-2 pt-1.5 border-t border-neutral-100">
              <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wide">
                Cloth Mechanics
              </div>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Stretch Stiffness</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.solverParams.stretchStiffness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth stretch stiffness"
                  data-testid="sim3d-param-stretch"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={sim.solverParams.stretchStiffness}
                  onChange={e =>
                    sim.updateSolverParams({ stretchStiffness: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Bending Stiffness</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.physicsOverride.bendingStiffness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth bending stiffness"
                  data-testid="sim3d-param-bending"
                  min={0.3}
                  max={2.5}
                  step={0.05}
                  value={sim.physicsOverride.bendingStiffness}
                  onChange={e =>
                    sim.updatePhysicsOverride({ bendingStiffness: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Shear Stiffness</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.physicsOverride.shearStiffness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Cloth shear stiffness"
                  data-testid="sim3d-param-shear"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={sim.physicsOverride.shearStiffness}
                  onChange={e =>
                    sim.updatePhysicsOverride({ shearStiffness: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Fabric Weight</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round(sim.selectedFabric.gsm * sim.physicsOverride.weightScale)} gsm
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Fabric mass density"
                  data-testid="sim3d-param-weight"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={sim.physicsOverride.weightScale}
                  onChange={e =>
                    sim.updatePhysicsOverride({ weightScale: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Warp / Weft Bend</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round((sim.physicsOverride.bendWarpScale ?? 1) * 100)}% /{' '}
                    {Math.round((sim.physicsOverride.bendWeftScale ?? 1) * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="range"
                    aria-label="Warp bending stiffness"
                    data-testid="sim3d-param-bend-warp"
                    min={0.25}
                    max={2.5}
                    step={0.05}
                    value={sim.physicsOverride.bendWarpScale ?? 1.0}
                    onChange={e =>
                      sim.updatePhysicsOverride({ bendWarpScale: Number(e.target.value) })
                    }
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                  <input
                    type="range"
                    aria-label="Weft bending stiffness"
                    data-testid="sim3d-param-bend-weft"
                    min={0.25}
                    max={2.5}
                    step={0.05}
                    value={sim.physicsOverride.bendWeftScale ?? 1.0}
                    onChange={e =>
                      sim.updatePhysicsOverride({ bendWeftScale: Number(e.target.value) })
                    }
                    className="w-full h-1 accent-[#C2593F] cursor-pointer"
                  />
                </div>
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Elastic Recovery</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round((sim.physicsOverride.elasticRecoveryScale ?? 1.0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Fabric elastic recovery"
                  data-testid="sim3d-param-elastic-recovery"
                  min={0.35}
                  max={1.5}
                  step={0.05}
                  value={sim.physicsOverride.elasticRecoveryScale ?? 1.0}
                  onChange={e =>
                    sim.updatePhysicsOverride({ elasticRecoveryScale: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Shrinkage / Ease</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {(sim.physicsOverride.shrinkagePct ?? 0) > 0 ? '+' : ''}
                    {sim.physicsOverride.shrinkagePct ?? 0}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Fabric shrinkage percentage"
                  data-testid="sim3d-param-shrinkage"
                  min={-12}
                  max={12}
                  step={1}
                  value={sim.physicsOverride.shrinkagePct ?? 0}
                  onChange={e =>
                    sim.updatePhysicsOverride({ shrinkagePct: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] font-mono">
                  <span className="text-neutral-600">Global Seam Strength</span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {Math.round((sim.physicsOverride.globalSeamStrength ?? 1.0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Global sewing seam strength"
                  data-testid="sim3d-param-global-seam-strength"
                  min={0.1}
                  max={1.25}
                  step={0.05}
                  value={sim.physicsOverride.globalSeamStrength ?? 1.0}
                  onChange={e =>
                    sim.updatePhysicsOverride({ globalSeamStrength: Number(e.target.value) })
                  }
                  className="w-full h-1 accent-[#C2593F] cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}
      </section>

      {/* 2. Categorized 24-Fabric Textile Physics Catalog Selector */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide block">
            Textile Physics Catalog ({sim.fabricCatalog.length} Fabrics)
          </span>
          <select
            aria-label="Simulation fabric"
            data-testid="sim3d-fabric-select"
            value={sim.selectedFabricId}
            onChange={e => sim.setSelectedFabricId(e.target.value)}
            className="w-full px-2 py-1.5 text-xs bg-neutral-50 border border-neutral-300 rounded-xs text-neutral-900 focus:outline-none focus:border-neutral-900"
          >
            {FABRIC_LIBRARY_CATEGORIES.map(cat => {
              const items = sim.fabricCatalog.filter(
                fab => getSimulationFabricById(fab.id)?.category === cat.id
              );
              if (items.length === 0) return null;
              return (
                <optgroup key={cat.id} label={cat.label}>
                  {items.map(fab => (
                    <option key={fab.id} value={fab.id}>
                      {fab.name} ({fab.gsm} gsm)
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </label>

        {(() => {
          const preset = getSimulationFabricById(sim.selectedFabricId);
          return (
            <dl className="grid grid-cols-2 gap-2 text-[11px] pt-1">
              <div>
                <dt className="text-neutral-500">Weight / Thick</dt>
                <dd className="font-mono tabular-nums text-neutral-900 font-medium">
                  {sim.selectedFabric.gsm}g · {sim.selectedFabric.thicknessMm.toFixed(2)}mm
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Drape Coeff</dt>
                <dd className="font-mono tabular-nums text-neutral-900 font-medium">
                  {(sim.selectedFabric.directional.bias.drapeCoefficient ?? 0.5).toFixed(2)}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Warp / Weft Stretch</dt>
                <dd className="font-mono tabular-nums text-neutral-900 font-medium">
                  {sim.selectedFabric.directional.warp.stretchPercent}% /{' '}
                  {sim.selectedFabric.directional.weft.stretchPercent}%
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Elastic Recovery</dt>
                <dd className="font-mono tabular-nums text-neutral-900 font-medium">
                  {Math.round((preset?.cloPhysics.elasticRecovery ?? 0.8) * 100)}%
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Buckling Ratio</dt>
                <dd className="font-mono tabular-nums text-neutral-900 font-medium">
                  {Math.round((preset?.cloPhysics.bucklingRatio ?? 0.48) * 100)}%
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Stretch Class</dt>
                <dd className="text-neutral-900 capitalize truncate">
                  {sim.selectedFabric.stretch}
                </dd>
              </div>
            </dl>
          );
        })()}
      </section>

      {/* 3. Avatar Pose */}
      <section className="pt-3 border-t border-neutral-100 space-y-1.5">
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide block">
            Parametric Dress Form Pose
          </span>
          <select
            aria-label="Avatar pose"
            data-testid="sim3d-pose-select"
            value={sim.poseId}
            onChange={e => sim.setPoseId(e.target.value as ExtendedAvatarPoseId)}
            className="w-full px-2 py-1.5 text-xs bg-neutral-50 border border-neutral-300 rounded-xs text-neutral-900 focus:outline-none focus:border-neutral-900"
          >
            {POSE_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* 4. Live Advisory Fit Telemetry */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide">
            Advisory Fit Telemetry
          </span>
          <span className="font-mono tabular-nums text-[10px] text-neutral-500">
            Step #{sim.metrics.iterationCount}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="p-2 rounded-xs bg-neutral-50 border border-neutral-200">
            <dt className="text-[10px] text-neutral-500">Max Strain</dt>
            <dd className="font-mono tabular-nums font-semibold text-neutral-900">
              {sim.metrics.maxStrainPct.toFixed(2)}%
            </dd>
          </div>
          <div className="p-2 rounded-xs bg-neutral-50 border border-neutral-200">
            <dt className="text-[10px] text-neutral-500">Avg Pressure</dt>
            <dd className="font-mono tabular-nums font-semibold text-neutral-900">
              {sim.metrics.avgPressureKpa.toFixed(2)} kPa
            </dd>
          </div>
          <div className="p-2 rounded-xs bg-neutral-50 border border-neutral-200">
            <dt className="text-[10px] text-neutral-500">Min Ease</dt>
            <dd className="font-mono tabular-nums font-semibold text-neutral-900">
              {sim.metrics.minEaseCm.toFixed(1)} cm
            </dd>
          </div>
          <div className="p-2 rounded-xs bg-neutral-50 border border-neutral-200">
            <dt className="text-[10px] text-neutral-500">Avg Ease</dt>
            <dd className="font-mono tabular-nums font-semibold text-neutral-900">
              {sim.metrics.avgEaseCm.toFixed(1)} cm
            </dd>
          </div>
        </dl>
      </section>

      {/* 5. Active Cloth Pins */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide flex items-center gap-1">
            <Pin className="w-3 h-3" />
            Cloth Pins ({sim.pins.length})
          </span>
          {sim.pins.length > 0 && (
            <button
              type="button"
              onClick={sim.clearPins}
              className="text-[10px] text-rose-700 hover:underline cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>
        {sim.pins.length === 0 ? (
          <p className="text-[11px] text-neutral-500">
            Activate the Cloth Pin tool (P) and click anywhere on the garment mesh.
          </p>
        ) : (
          <ul className="space-y-1">
            {sim.pins.map(pin => (
              <li
                key={pin.id}
                className="flex items-center justify-between px-2 py-1 rounded-xs bg-neutral-50 border border-neutral-200 text-[11px]"
              >
                <span className="truncate font-mono">{pin.label}</span>
                <button
                  type="button"
                  onClick={() => sim.removePin(pin.id)}
                  aria-label={`Remove ${pin.label}`}
                  className="text-neutral-400 hover:text-rose-700 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Benchmarks & AC-09 Drawer Shortcut */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <button
          type="button"
          onClick={() => sim.setBenchmarksDrawerOpen(true)}
          className="w-full h-7 px-2.5 rounded-xs border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          Open B1–B4 Benchmarks &amp; AC-09
        </button>
      </section>

      {/* 7. Honest Renderer & Async Worker Disclosure */}
      <section className="pt-3 border-t border-neutral-100 space-y-1.5 text-[10px] font-mono text-neutral-600">
        <div className="flex items-center gap-1.5 text-neutral-700 font-semibold">
          <Cpu className="w-3 h-3" />
          <span>Runtime Backend</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Renderer</span>
          <span className="text-neutral-900 uppercase">{sim.capabilities.backend}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>WebGPU Probe</span>
          <span className="text-neutral-900">
            {sim.capabilities.webGpuAvailable ? 'Detected' : 'Fallback to WebGL2'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Cloth Solver</span>
          <span className="text-neutral-900">{sim.solverBackend}</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Mesh Topology</span>
          <span className="text-neutral-900">
            <Box className="w-2.5 h-2.5 inline mr-1" />
            {sim.metrics.triangleCount.toLocaleString()} tris
          </span>
        </div>
      </section>
    </div>
  );
});

SimulationInspectorSection.displayName = 'SimulationInspectorSection';
