/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertTriangle,
  Box,
  ClipboardCheck,
  CornerUpLeft,
  GitBranch,
  Pin,
  Trash2,
  Cpu
} from 'lucide-react';
import type { ExtendedAvatarPoseId } from './ports/simulation-ports';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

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

      {/* 2. Unified Six-Fabric Catalog Selector */}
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
            {sim.fabricCatalog.map(fab => (
              <option key={fab.id} value={fab.id}>
                {fab.name} ({fab.gsm} gsm)
              </option>
            ))}
          </select>
        </label>

        <dl className="grid grid-cols-2 gap-2 text-[11px] pt-1">
          <div>
            <dt className="text-neutral-500">Weight</dt>
            <dd className="font-mono tabular-nums text-neutral-900 font-medium">
              {sim.selectedFabric.gsm} gsm
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Drape Coeff</dt>
            <dd className="font-mono tabular-nums text-neutral-900 font-medium">
              {(sim.selectedFabric.directional.bias.drapeCoefficient ?? 0.5).toFixed(2)}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Warp Modulus</dt>
            <dd className="font-mono tabular-nums text-neutral-900 font-medium">
              {sim.selectedFabric.directional.warp.tensileModulusN ?? 450} N
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Stretch Class</dt>
            <dd className="text-neutral-900 capitalize truncate">
              {sim.selectedFabric.stretch}
            </dd>
          </div>
        </dl>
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
