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
import { CloStudioToolRail } from './CloStudioToolRail';
import { CloFitMapLegend, CloStudioBottomDock } from './CloStudioBottomDock';
import { FitBenchmarksDrawer } from './FitBenchmarksDrawer';

export interface Simulation3DWorkspaceProps {
  readonly compactSplitMode?: boolean;
}

/**
 * Patroner 3D Couture Drape Studio (CLO3D-Grade Interactive Workspace).
 *
 * Mounts an isolated Three.js + three-mesh-bvh WebGL2 viewport connected to the
 * asynchronous anisotropic XPBD Web Worker solver. Supports interactive Grab/Pull,
 * Pin, Tack/Baste, Steam/Iron brush, Strengthen, Freeze, 4 CLO3D Fit Maps,
 * Wind Compass, Parametric Avatar Poses/Morphs, Studio Lighting, and GLB/OBJ Export.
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
    const grabAnchorRef = useRef<{
      vertexIndex: number;
      worldPoint: readonly [number, number, number];
    } | null>(null);
    const steamingActiveRef = useRef(false);
    const [mountError, setMountError] = useState<string | null>(null);

    const isCadSupported = workspaceBundle.isCadSupported && workspaceBundle.pieces.length > 0;
    const effectiveTool = activeTool === 'cloth-pin' ? 'pin' : sim.studioTool;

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

    // Keyboard shortcuts for CLO3D studio tools (ignored when typing in inputs)
    useEffect(() => {
      if (compactSplitMode) return;
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === ' ') {
          e.preventDefault();
          sim.togglePlayPause();
        } else if (k === 'r') {
          sim.resetSimulation();
        } else if (k === 'v') {
          sim.setStudioTool('select');
        } else if (k === 'g') {
          sim.setStudioTool('grab');
        } else if (k === 'p') {
          sim.setStudioTool('pin');
        } else if (k === 't') {
          sim.setStudioTool('tack');
        } else if (k === 's') {
          sim.setStudioTool('steam');
        } else if (k === 'k') {
          sim.toggleStrengthen();
        } else if (k === 'f') {
          sim.toggleFrozen();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [compactSplitMode, sim]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };

      // 1. Live CLO3D Grab & Pull Cloth tool
      if (effectiveTool === 'grab' && e.button === 0) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          grabAnchorRef.current = {
            vertexIndex: hit.vertexIndex,
            worldPoint: hit.worldPoint
          };
          sim.setGrabHandle({
            vertexIndex: hit.vertexIndex,
            targetPos: hit.worldPoint,
            radiusM: 0.14
          });
        }
        return;
      }

      // 2. Live CLO3D Steam / Iron Brush tool
      if (effectiveTool === 'steam' && e.button === 0) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel') {
          e.currentTarget.setPointerCapture(e.pointerId);
          adapterRef.current?.setOrbitEnabled(false);
          steamingActiveRef.current = true;
          sim.applySteamStroke({
            center: hit.worldPoint,
            radiusM: 0.12,
            shrinkageDelta: sim.steamShrinkPct * 0.004,
            smoothStrength: 0.32
          });
        }
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (grabAnchorRef.current) {
        const projected = adapterRef.current?.projectClientToDragPlane(
          e.clientX,
          e.clientY,
          grabAnchorRef.current.worldPoint
        );
        if (projected) {
          sim.setGrabHandle({
            vertexIndex: grabAnchorRef.current.vertexIndex,
            targetPos: projected,
            radiusM: 0.14
          });
        }
        return;
      }

      if (steamingActiveRef.current) {
        const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
        if (hit && hit.hitType === 'garment-panel') {
          sim.applySteamStroke({
            center: hit.worldPoint,
            radiusM: 0.12,
            shrinkageDelta: sim.steamShrinkPct * 0.003,
            smoothStrength: 0.25
          });
        }
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (grabAnchorRef.current) {
        grabAnchorRef.current = null;
        sim.setGrabHandle(null);
        adapterRef.current?.setOrbitEnabled(true);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        pointerDownPosRef.current = null;
        return;
      }

      if (steamingActiveRef.current) {
        steamingActiveRef.current = false;
        adapterRef.current?.setOrbitEnabled(true);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        pointerDownPosRef.current = null;
        return;
      }

      const down = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (!down) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (dist > 5) return;

      const hit = adapterRef.current?.pickAtClientPoint(e.clientX, e.clientY);
      if (!hit) return;

      // Pin Tool
      if (effectiveTool === 'pin' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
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

      // CLO3D Tack / Baste Tool (2 clicks)
      if (effectiveTool === 'tack' && hit.hitType === 'garment-panel' && hit.vertexIndex !== undefined) {
        sim.handleTackVertexClick(hit.vertexIndex, hit.pieceCode);
        return;
      }

      // Default Selection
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
              This garment category is currently in Specs-Only mode without an active 2D CAD pattern block.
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

    const cursorClass =
      effectiveTool === 'pin' || effectiveTool === 'tack' || effectiveTool === 'steam'
        ? 'cursor-crosshair'
        : effectiveTool === 'grab'
          ? 'cursor-grab active:cursor-grabbing'
          : 'cursor-grab active:cursor-grabbing';

    return (
      <div
        data-testid="simulation-3d-workspace"
        className="flex-1 min-w-0 min-h-0 flex relative overflow-hidden bg-[#EAE6DE]"
      >
        {/* Optional Left Scene Tree Organizer (hidden in compact 2D/3D split view) */}
        {!compactSplitMode && <SimulationSceneTree />}

        {/* Dominant Unobstructed 3D Viewport Stage */}
        <div className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          {/* Isolated WebGL Canvas Host — zero React children inside ref node */}
          <div
            ref={canvasHostRef}
            data-testid="sim3d-canvas-host"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`w-full h-full ${cursorClass}`}
          />

          {/* Top Compact Transport, Surface Modes & Fit Maps Bar */}
          <SimulationTransportHud />

          {/* Left Floating CLO3D Icon Tool Rail */}
          {!compactSplitMode && <CloStudioToolRail />}

          {/* Right Vertical 8-Color Fit Map Legend (only when a Fit Map is active) */}
          <CloFitMapLegend />

          {/* Bottom Unified Collapsible Visual Studio Dock */}
          {!compactSplitMode && <CloStudioBottomDock />}

          {/* Subtle Bottom-Left Governance Tag (Ultra-compact, zero clutter) */}
          <div
            data-testid="sim3d-viewport-provenance"
            className="pointer-events-none absolute bottom-2.5 left-3 z-10 hidden xl:flex items-center gap-1"
          >
            <span className="px-1.5 py-0.5 rounded-xs bg-white/95 border border-neutral-300 text-[9px] font-mono text-neutral-600 shadow-2xs">
              {sim.meshSource === 'proposal-preview' ? 'PROPOSAL' : 'C0'} · {sim.particleDistanceMm}mm
            </span>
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
