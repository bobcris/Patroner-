/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ChevronUp,
  ChevronDown,
  Layers,
  Compass,
  History,
  ShieldAlert,
  Maximize2
} from 'lucide-react';
import {
  DockTabId,
  useViewportInteraction
} from '../../state/ViewportInteractionContext';
import {
  useOptionalPatternAtelierCamera,
  useOptionalPatternAtelierCursor,
  useOptionalPatternAtelierView
} from '../../features/pattern-workspace/PatternAtelierViewContext';
import { useOptionalCreativeStudio } from '../../features/creative-studio/CreativeStudioContext';

export interface SimulationStatusTelemetry {
  readonly backendLabel: string;
  readonly isRunning: boolean;
  readonly fps: number;
  readonly triangleCount: number;
  readonly meshSource: 'baseline' | 'proposal-preview';
}

export interface UnifiedBottomStatusBarProps {
  readonly simulationTelemetry?: SimulationStatusTelemetry | null;
}

const DOCK_TABS: ReadonlyArray<{
  id: DockTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'tech-spec', label: 'Tech Spec', shortLabel: 'Spec', icon: Layers },
  { id: 'sizing-ease', label: 'Sizing & Ease', shortLabel: 'Sizing', icon: Compass },
  { id: 'history', label: 'History', shortLabel: 'Hist', icon: History },
  { id: 'engineering', label: 'Engineering', shortLabel: 'Eng', icon: ShieldAlert }
];

const PatternStatusTelemetry: React.FC = React.memo(() => {
  const camera = useOptionalPatternAtelierCamera();
  const cursorCm = useOptionalPatternAtelierCursor();
  const atelier = useOptionalPatternAtelierView();

  const zoomPct = Math.round((camera?.zoom ?? 1) * 100);
  const coordText = cursorCm
    ? `X ${cursorCm.x.toFixed(1)} · Y ${cursorCm.y.toFixed(1)} cm`
    : 'X — · Y — cm';
  const snapOn = atelier?.unifiedSnapConfig.enabled ?? true;

  return (
    <div className="flex items-center gap-2 font-mono tabular-nums text-[10px] text-neutral-700 whitespace-nowrap">
      <span data-testid="status-bar-cad-coords">{coordText}</span>
      <span className="text-neutral-300" aria-hidden="true">·</span>
      <span>{snapOn ? 'Snap On' : 'Snap Off'}</span>
      <span className="text-neutral-300 hidden sm:inline" aria-hidden="true">·</span>
      <span className="hidden sm:inline" data-testid="status-bar-zoom-readout">{zoomPct}%</span>
      {atelier && (
        <button
          type="button"
          onClick={atelier.requestFitAll}
          title="Fit all pattern pieces (Cmd/Ctrl+0)"
          className="h-[18px] px-1.5 rounded-xs border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100 inline-flex items-center gap-1 cursor-pointer"
        >
          <Maximize2 className="w-2.5 h-2.5" />
          <span className="hidden md:inline">Fit</span>
        </button>
      )}
    </div>
  );
});
PatternStatusTelemetry.displayName = 'PatternStatusTelemetry';

export const UnifiedBottomStatusBar: React.FC<UnifiedBottomStatusBarProps> = React.memo(
  ({ simulationTelemetry }) => {
    const {
      canonicalEnvironment,
      splitView2d3d,
      camera,
      gridMode,
      dockOpen,
      activeDockTab,
      toggleDock,
      openDockTab,
      historyPast
    } = useViewportInteraction();
    const studio = useOptionalCreativeStudio();

    const authorityDisclosure =
      canonicalEnvironment === 'creative-studio'
        ? 'Non-Canonical Concept Board'
        : canonicalEnvironment === 'pattern-atelier'
          ? 'C0-Legacy Preview · Non-Authoritative'
          : canonicalEnvironment === 'simulation-3d'
            ? 'Advisory Drape · AC-09 Pending'
            : 'Production Advisory · isProductionReady: false';

    return (
      <footer
        aria-label="Unified Workspace Status and Dock Bar"
        data-testid="unified-bottom-status-bar"
        className="h-[26px] px-2.5 bg-[#ECEAE4] border-t border-neutral-300 flex items-center justify-between gap-2 shrink-0 text-[10px] text-neutral-700 select-none z-20"
      >
        {/* Left: Active Environment Live Telemetry */}
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          {canonicalEnvironment === 'pattern-atelier' || splitView2d3d ? (
            <PatternStatusTelemetry />
          ) : canonicalEnvironment === 'simulation-3d' ? (
            <div
              data-testid="status-bar-sim-telemetry"
              className="flex items-center gap-2 font-mono tabular-nums text-[10px] text-neutral-700 whitespace-nowrap"
            >
              <span>{simulationTelemetry?.backendLabel ?? 'Three.js WebGL2'}</span>
              <span className="text-neutral-300" aria-hidden="true">·</span>
              <span>{simulationTelemetry?.isRunning ? 'Drape Active' : 'Paused'}</span>
              <span className="text-neutral-300" aria-hidden="true">·</span>
              <span data-testid="status-bar-fps" className="font-semibold">
                {simulationTelemetry?.fps ?? 0} fps
              </span>
              <span className="text-neutral-300 hidden md:inline" aria-hidden="true">·</span>
              <span className="hidden md:inline">
                {(simulationTelemetry?.triangleCount ?? 0).toLocaleString()} tris
              </span>
            </div>
          ) : canonicalEnvironment === 'creative-studio' ? (
            <div className="flex items-center gap-2 font-mono tabular-nums text-[10px] text-neutral-700 whitespace-nowrap">
              <span data-testid="status-bar-zoom-readout">
                {Math.round((studio?.document.camera.zoom ?? camera.zoom) * 100)}%
              </span>
              <span className="text-neutral-300" aria-hidden="true">·</span>
              <span className="capitalize">Grid: {gridMode}</span>
              <span className="text-neutral-300 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">
                {studio?.activeCollectionLayers.length ?? 0} layers
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 font-mono text-[10px] text-neutral-700 whitespace-nowrap">
              <span>Export Gates: Fail-Closed</span>
              <span className="text-neutral-300 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">M00: NOT ACCEPTED</span>
            </div>
          )}

          <span className="text-neutral-300 hidden xl:inline" aria-hidden="true">|</span>
          <span
            data-testid="status-bar-authority-disclosure"
            className="hidden xl:inline text-neutral-500 truncate"
            title={authorityDisclosure}
          >
            {authorityDisclosure}
          </span>
        </div>

        {/* Right: Merged Bottom Dock Tabs & Collapse Control */}
        <div className="flex items-center gap-1 shrink-0">
          <div
            role="tablist"
            aria-label="Bottom Dock Panels"
            className="flex items-center gap-0.5"
          >
            {DOCK_TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = dockOpen && activeDockTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`dock-tab-${tab.id}`}
                  onClick={() => {
                    if (dockOpen && activeDockTab === tab.id) {
                      toggleDock();
                    } else {
                      openDockTab(tab.id);
                    }
                  }}
                  className={`h-[20px] px-1.5 lg:px-2 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-white text-neutral-950 border border-neutral-300 shadow-2xs'
                      : 'text-neutral-600 hover:text-neutral-950 hover:bg-white/60'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{tab.label}</span>
                  <span className="md:hidden">{tab.shortLabel}</span>
                  {tab.id === 'history' && historyPast.length > 0 && (
                    <span className="font-mono tabular-nums text-[9px] text-neutral-500">
                      ({historyPast.length})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={toggleDock}
            data-testid="dock-expand-collapse-btn"
            aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Collapse bottom dock' : 'Expand bottom dock'}
            className="h-[20px] px-1.5 rounded-xs text-[10px] text-neutral-600 hover:text-neutral-950 hover:bg-white/60 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {dockOpen ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronUp className="w-3 h-3" />
            )}
          </button>
        </div>
      </footer>
    );
  }
);

UnifiedBottomStatusBar.displayName = 'UnifiedBottomStatusBar';
