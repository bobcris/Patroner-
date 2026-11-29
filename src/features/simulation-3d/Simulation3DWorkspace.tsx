/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Scissors } from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { ThreeRendererAdapter } from './runtime/ThreeRendererAdapter';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';
import { SimulationSceneTree } from './SimulationSceneTree';
import { SimulationTransportHud } from './SimulationTransportHud';
import { FitBenchmarksDrawer } from './FitBenchmarksDrawer';

export interface Simulation3DWorkspaceProps {
  readonly compactSplitMode?: boolean;
}

/**
 * NP2-W3 Dedicated 3D Simulation Environment.
 *
 * Mounts an isolated Three.js WebGPU-probing / WebGL2-fallback canvas container
 * connected to the asynchronous Web Worker cloth solver via strict ports.
 * Keeps the 3D viewport dominant above the fold while hosting B1-B4 benchmarks
 * and AC-09 physical validation in a dedicated slide-over drawer.
 */
export const Simulation3DWorkspace: React.FC<Simulation3DWorkspaceProps> = React.memo(
  ({ compactSplitMode = false }) => {
    const { currentSpec, workspaceBundle } = useProjectWorkspace();
    const {
      activeTool,
      selectedPieceId,
      selectEntity,
      setEnvironment
    } = useViewportInteraction();
    const sim = useSimulationRuntime();

    const canvasHostRef = useRef<HTMLDivElement | null>(null);
    const adapterRef = useRef<ThreeRendererAdapter | null>(null);
    const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
    const [mountError, setMountError] = useState<string | null>(null);

    const isCadSupported = workspaceBundle.isCadSupported && workspaceBundle.pieces.length > 0;

    // Mount Three.js renderer inside isolated container ref with clean teardown
    useEffect(() => {
      const host = canvasHostRef.current;
      if (!host || !isCadSupported) return;

      let active = true;
      const adapter = new ThreeRendererAdapter();
      adapterRef.current = adapter;

      void adapter.mount(host).then(report => {
        if (!active) {
          adapter.dispose();
          return;
        }
        sim.setRendererCapabilities(report);
        if (report.backend === 'fallback-unavailable') {
          setMountError(report.fallbackReason ?? 'WebGL2 renderer unavailable');
          return;
        }
        setMountError(null);
        sim.attachRenderer(adapter);
      });

      const ro = new ResizeObserver(entries => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            adapter.resize(width, height);
          }
        }
      });
      ro.observe(host);

      return () => {
        active = false;
        ro.disconnect();
        sim.attachRenderer(null);
        adapter.dispose();
        adapterRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isCadSupported]);

    // Sync selected piece highlight to renderer
    useEffect(() => {
      adapterRef.current?.setSelectedPieceId(selectedPieceId);
    }, [selectedPieceId]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const down = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (!down) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      // Ignore orbit drag gestures; treat crisp clicks (< 5px travel) as picks or pin drops
      if (dist > 5) return;

      const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
      if (!hit) return;

      if (activeTool === 'cloth-pin' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        const label = `Pin #${sim.pins.length + 1} (${hit.pieceCode ?? 'P1'})`;
        sim.addPin({
          vertexIndex: hit.vertexIndex,
          pieceId: hit.pieceId ?? 'panel-1',
          position: hit.worldPoint,
          label
        });
        selectEntity({
          kind: 'simulation-pin',
          id: `pin-v-${hit.vertexIndex}`,
          pinId: `pin-v-${hit.vertexIndex}`,
          pieceId: hit.pieceId,
          vertexIndex: hit.vertexIndex,
          label
        });
        return;
      }

      if (hit.hitType === 'garment-panel' && hit.pieceId) {
        selectEntity({
          kind: 'simulation-panel',
          id: `sim-panel:${hit.pieceId}`,
          pieceId: hit.pieceId,
          pieceCode: hit.pieceCode,
          label: hit.panelName ?? 'Garment Panel',
          meshSource: sim.meshSource,
          provenance: { authorityClass: 'prototype-simulation' }
        });
      } else if (hit.hitType === 'avatar-zone' && hit.zoneId) {
        selectEntity({
          kind: 'avatar-zone',
          id: `avatar-zone:${hit.zoneId}`,
          zoneId: hit.zoneId,
          label: hit.zoneLabel ?? hit.zoneId,
          provenance: { authorityClass: 'prototype-simulation' }
        });
      }
    };

    if (!isCadSupported) {
      return (
        <div
          data-testid="sim3d-unsupported-category"
          className="flex-1 min-h-0 flex items-center justify-center p-6 bg-[#EAE6DE]"
        >
          <div className="max-w-md bg-white border border-neutral-300 rounded-sm p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-amber-800 font-mono text-xs font-semibold uppercase">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>3D Drape Unavailable ({currentSpec.garmentCategory})</span>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              This garment category is currently in Specs-Only mode without an active 2D CAD pattern block. Switch to a skirt or bodice specification in Pattern Atelier to inspect 3D prototype drape.
            </p>
            <button
              type="button"
              onClick={() => setEnvironment('pattern-atelier')}
              className="h-8 px-3 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              Open Pattern Atelier
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        data-testid="simulation-3d-workspace"
        className="flex-1 min-w-0 min-h-0 flex relative overflow-hidden bg-[#EAE6DE]"
      >
        {/* Left Scene Tree Organizer (hidden in compact 2D/3D split view) */}
        {!compactSplitMode && <SimulationSceneTree />}

        {/* Dominant 3D Viewport Stage */}
        <div className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          {/* Isolated WebGL Canvas Host — zero React children inside ref node */}
          <div
            ref={canvasHostRef}
            data-testid="sim3d-canvas-host"
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            className={`w-full h-full ${
              activeTool === 'cloth-pin' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
            }`}
          />

          {/* Floating Solid-Surface Transport & Display HUD */}
          <SimulationTransportHud />

          {/* Bottom-Left Compact Provenance & Tool Hint Badge (Solid surface, no backdrop-blur) */}
          <div
            data-testid="sim3d-viewport-provenance"
            className="pointer-events-none absolute bottom-2.5 left-3 z-10 flex flex-wrap items-center gap-1.5"
          >
            <span className="px-2 py-0.5 rounded-xs bg-white border border-neutral-300 text-[10px] font-mono text-neutral-700 shadow-2xs">
              {sim.meshSource === 'proposal-preview'
                ? 'PROPOSAL PREVIEW (UNVERIFIED · NON-CANONICAL)'
                : 'C0-LEGACY BASELINE · ADVISORY DRAPE'}
            </span>
            <span className="px-2 py-0.5 rounded-xs bg-amber-50 border border-amber-300 text-[10px] font-mono font-semibold text-amber-950 shadow-2xs">
              AC-09: PENDING
            </span>
            {activeTool === 'cloth-pin' && (
              <span className="px-2 py-0.5 rounded-xs bg-neutral-900 text-white text-[10px] font-mono shadow-2xs">
                Click garment to place Cloth Pin
              </span>
            )}
          </div>

          {/* Honest Fallback Notice if WebGL2 context failed */}
          {mountError && (
            <div
              data-testid="sim3d-mount-error"
              className="absolute inset-0 flex items-center justify-center bg-[#EAE6DE]/95 p-6 z-20"
            >
              <div className="max-w-md bg-white border border-amber-300 rounded-sm p-4 space-y-2 text-xs">
                <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>3D Hardware Context Unavailable</span>
                </div>
                <p className="text-neutral-600">{mountError}</p>
              </div>
            </div>
          )}
        </div>

        {/* Slide-Over Analytical Benchmarks (B1-B4) & AC-09 Physical Validation Drawer */}
        <FitBenchmarksDrawer />
      </div>
    );
  }
);

Simulation3DWorkspace.displayName = 'Simulation3DWorkspace';
