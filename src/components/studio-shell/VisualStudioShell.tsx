/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { StickyNote, X } from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import {
  CanonicalEnvironment,
  isTextEditingTarget,
  resolveActiveHistoryStack,
  resolveGlobalShortcut
} from '../../state/interaction-contract';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { StudioTopBar } from './StudioTopBar';
import { ContextualToolRail } from './ContextualToolRail';
import { ContextualInspector } from './ContextualInspector';
import { CollapsibleBottomDock } from './CollapsibleBottomDock';
import { UnifiedBottomStatusBar } from './UnifiedBottomStatusBar';
import { WorkspaceAlertBanner } from './WorkspaceAlertBanner';
import { LiveRegionAnnouncer } from './LiveRegionAnnouncer';
import { Split2D3DWorkspace } from './Split2D3DWorkspace';
import { WorkspaceErrorBoundary } from '../layout/WorkspaceErrorBoundary';

const CommandPalette = lazy(() =>
  import('./CommandPalette').then(m => ({ default: m.CommandPalette }))
);
import { StudioPerfBoundary } from '../../features/creative-studio/perf-probe';
import { useOptionalCreativeStudio } from '../../features/creative-studio/CreativeStudioContext';
import { useOptionalPatternAtelierView } from '../../features/pattern-workspace/PatternAtelierViewContext';
import { useOptionalPatternProposalSummary } from '../../features/pattern-workspace/PatternProposalSummaryContext';
import { useOptionalWorkspaceIntelligence } from '../../features/pattern-workspace/WorkspaceIntelligenceContext';
import { PayloadV3AuditDrawer } from '../../features/pattern-workspace/PayloadV3AuditDrawer';
import { useOptionalSimulationRuntime } from '../../features/simulation-3d/runtime/SimulationRuntimeContext';

export interface VisualStudioShellProps {
  renderCreativeStudio: () => React.ReactNode;
  renderPatternAtelier: () => React.ReactNode;
  renderSimulation3D?: (options: { readonly compactSplitMode: boolean }) => React.ReactNode;
  renderProductionWorkbench?: () => React.ReactNode;
  renderProductionOverview: () => React.ReactNode;
  renderAdminDashboard?: (options: { readonly onAnnounce: (message: string) => void }) => React.ReactNode;
}

/**
 * Authoritative disclosure strings preserved across all four Patroner environments.
 */
export const ENVIRONMENT_AUTHORITY_DISCLOSURES: Readonly<
  Record<CanonicalEnvironment, { readonly title: string; readonly disclosure: string }>
> = {
  'creative-studio': {
    title: 'Creative Studio',
    disclosure: 'Studio Demonstration Mode · Concept proposals require approval before drafting'
  },
  'pattern-atelier': {
    title: 'Pattern Atelier',
    disclosure: 'C0-Legacy TypeScript Prototype Geometry · Non-authoritative drafting preview'
  },
  'simulation-3d': {
    title: '3D Simulation',
    disclosure: 'Prototype Simulation · Physical AC-09 Validation Pending · isProductionReady: false'
  },
  production: {
    title: 'Production',
    disclosure: 'Production Engineering Workbench · Physical AC-09 Validation Pending · isProductionReady: false'
  }
};

/**
 * Pure guard for the 3D Simulation single-key `P` Cloth Pin shortcut.
 * Strictly ignores text inputs, modifier combos, and non-3D environments.
 */
export function shouldActivateClothPinShortcut(
  event: {
    readonly key?: string;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
  },
  context: {
    readonly canonicalEnvironment: CanonicalEnvironment;
    readonly splitView2d3d: boolean;
    readonly isTextInputFocused: boolean;
    readonly commandPaletteOpen: boolean;
  }
): boolean {
  if (context.isTextInputFocused || context.commandPaletteOpen) return false;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  if (typeof event?.key !== 'string' || event.key.toLowerCase() !== 'p') return false;
  return context.canonicalEnvironment === 'simulation-3d' || context.splitView2d3d;
}

export const VisualStudioShell: React.FC<VisualStudioShellProps> = ({
  renderCreativeStudio,
  renderPatternAtelier,
  renderSimulation3D,
  renderProductionWorkbench,
  renderProductionOverview,
  renderAdminDashboard
}) => {
  const { workspaceBundle, resetWorkspace } = useProjectWorkspace();

  const {
    activeSurface,
    activeEnvironment,
    canonicalEnvironment,
    splitView2d3d,
    commandPaletteOpen,
    setCommandPaletteOpen,
    toggleCommandPalette,
    setEnvironment,
    setSimProdSubView,
    toggleSplitView2d3d,
    toggleLayersPanel,
    toggleInspector,
    toggleDock,
    openDockTab,
    activeTool,
    setActiveTool,
    selectEntity,
    camera,
    ephemeralOverlays,
    removeEphemeralOverlay,
    undo: undoViewport,
    redo: redoViewport
  } = useViewportInteraction();

  const studio = useOptionalCreativeStudio();
  const proposalSummary = useOptionalPatternProposalSummary();
  const intelligence = useOptionalWorkspaceIntelligence();
  const atelierView = useOptionalPatternAtelierView();
  const simRuntime = useOptionalSimulationRuntime();
  const [liveAnnouncement, setLiveAnnouncement] = useState<string | null>(null);

  const pieces = workspaceBundle.pieces;
  const activeEnvNotes = ephemeralOverlays.filter(n => n.environment === activeEnvironment);

  // WP-C5 + NP-2: Cross-environment deep-link dispatcher (never creates a 4th history stack)
  useEffect(() => {
    if (!intelligence) return;
    return intelligence.registerNavigationHandler(plan => {
      if (plan.environment) {
        if (plan.environment === 'simulation-production') {
          setEnvironment(
            plan.simProdSubView === 'prototype-drape-3d' ? 'simulation-3d' : 'production'
          );
        } else {
          setEnvironment(plan.environment);
        }
      }
      if (plan.simProdSubView) {
        setSimProdSubView(plan.simProdSubView);
      }
      if (plan.dockTab) {
        openDockTab(plan.dockTab);
      }
      if (plan.cadViewMode && atelierView) {
        atelierView.setCadViewMode(plan.cadViewMode);
      }
      if (plan.pieceId) {
        const matched = pieces.find(
          p => p.id === plan.pieceId || (plan.pieceCode && p.pieceCode === plan.pieceCode)
        );
        if (matched) {
          selectEntity({
            kind: 'pattern-piece',
            id: matched.id,
            pieceId: matched.id,
            pieceCode: matched.pieceCode,
            label: matched.name
          });
        }
      }
    });
  }, [
    intelligence,
    setEnvironment,
    setSimProdSubView,
    openDockTab,
    atelierView,
    pieces,
    selectEntity
  ]);

  // NP2-W0/W5: Single authoritative global keyboard shortcut dispatcher with text-input protection
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTextFocused = isTextEditingTarget(event.target as HTMLElement | null);

      if (
        activeSurface === 'workspace' &&
        shouldActivateClothPinShortcut(
          {
            key: event.key,
            metaKey: event.metaKey,
            ctrlKey: event.ctrlKey,
            shiftKey: event.shiftKey,
            altKey: event.altKey
          },
          {
            canonicalEnvironment,
            splitView2d3d,
            isTextInputFocused: isTextFocused,
            commandPaletteOpen
          }
        )
      ) {
        event.preventDefault();
        setActiveTool('cloth-pin');
        setLiveAnnouncement('3D Cloth Pin tool activated.');
        return;
      }

      const intent = resolveGlobalShortcut(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey
        },
        { isTextInputFocused: isTextFocused }
      );
      if (!intent) return;

      switch (intent.type) {
        case 'OPEN_COMMAND_PALETTE':
          event.preventDefault();
          toggleCommandPalette();
          return;
        case 'SWITCH_ENVIRONMENT':
          event.preventDefault();
          setEnvironment(intent.environment);
          return;
        case 'TOGGLE_SPLIT_2D_3D':
          if (activeSurface !== 'workspace') return;
          event.preventDefault();
          toggleSplitView2d3d();
          return;
        case 'TOGGLE_ORGANIZER':
          if (activeSurface !== 'workspace') return;
          event.preventDefault();
          toggleLayersPanel();
          return;
        case 'TOGGLE_INSPECTOR':
          if (activeSurface !== 'workspace') return;
          event.preventDefault();
          toggleInspector();
          return;
        case 'TOGGLE_DOCK':
          if (activeSurface !== 'workspace') return;
          event.preventDefault();
          toggleDock();
          return;
        case 'HISTORY_UNDO':
        case 'HISTORY_REDO': {
          if (activeSurface !== 'workspace') return;
          event.preventDefault();
          const isUndo = intent.type === 'HISTORY_UNDO';
          const resolved = resolveActiveHistoryStack({
            canonicalEnvironment,
            activeTool,
            cadViewMode: atelierView?.cadViewMode
          });
          if (resolved.stack === 'creative-studio' && studio) {
            if (isUndo) studio.undoStudio();
            else studio.redoStudio();
          } else if (resolved.stack === 'pattern-proposal' && atelierView) {
            if (isUndo) atelierView.undoProposal();
            else atelierView.redoProposal();
          } else if (resolved.stack === 'pattern-board' && atelierView) {
            if (isUndo) atelierView.undoBoard();
            else atelierView.redoBoard();
          } else {
            if (isUndo) undoViewport();
            else redoViewport();
          }
          return;
        }
        case 'ESCAPE_CANCEL': {
          // Progressive Escape: Command Palette -> Benchmarks Drawer -> Payload v3 Drawer -> Active non-select tool
          if (commandPaletteOpen) {
            setCommandPaletteOpen(false);
            return;
          }
          if (simRuntime?.benchmarksDrawerOpen) {
            simRuntime.setBenchmarksDrawerOpen(false);
            return;
          }
          if (proposalSummary?.payloadV3DrawerOpen) {
            proposalSummary.closePayloadV3Drawer();
            return;
          }
          if (activeTool !== 'select' && !isTextFocused) {
            setActiveTool('select');
          }
          return;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSurface,
    canonicalEnvironment,
    splitView2d3d,
    activeTool,
    commandPaletteOpen,
    atelierView,
    studio,
    simRuntime,
    proposalSummary,
    toggleCommandPalette,
    setCommandPaletteOpen,
    setEnvironment,
    toggleSplitView2d3d,
    toggleLayersPanel,
    toggleInspector,
    toggleDock,
    setActiveTool,
    undoViewport,
    redoViewport
  ]);

  const simulationTelemetry = useMemo(() => {
    if (!simRuntime) return null;
    const backendLabel =
      simRuntime.capabilities.backend === 'webgpu'
        ? 'Three.js WebGPU'
        : simRuntime.capabilities.isSoftwareGl
          ? 'Three.js WebGL2 (SW)'
          : 'Three.js WebGL2';
    return {
      backendLabel,
      isRunning: simRuntime.isRunning,
      fps: simRuntime.fps,
      triangleCount: simRuntime.metrics.triangleCount,
      meshSource: simRuntime.meshSource
    };
  }, [simRuntime]);

  const paletteSimActions = useMemo(() => {
    if (!simRuntime) return null;
    return {
      isRunning: simRuntime.isRunning,
      togglePlayPause: simRuntime.togglePlayPause,
      resetSimulation: simRuntime.resetSimulation,
      openBenchmarksDrawer: () => simRuntime.setBenchmarksDrawerOpen(true)
    };
  }, [simRuntime]);

  const effectiveSim3D = (opts: { readonly compactSplitMode: boolean }) =>
    renderSimulation3D ? renderSimulation3D(opts) : null;

  const effectiveProduction = () =>
    renderProductionWorkbench ? renderProductionWorkbench() : renderProductionOverview();

  return (
    <div
      data-testid="visual-studio-shell"
      className="studio-viewport-frame relative w-full flex flex-col bg-[var(--patroner-canvas)] text-[var(--patroner-ink)] font-sans antialiased selection:bg-neutral-900 selection:text-white"
    >
      {/* WCAG 2.2 AA Skip Navigation Link */}
      <a
        href="#workspace-stage-main"
        data-testid="skip-to-workspace-link"
        className="skip-to-workspace-link"
      >
        Skip to main workspace
      </a>

      {/* WCAG 2.2 AA Polite Screen-Reader Status Announcer */}
      <LiveRegionAnnouncer externalAnnouncement={liveAnnouncement} />

      {/* Persistent Compact 44px Top Studio Bar */}
      <StudioPerfBoundary id="StudioTopBar">
        <StudioTopBar onAnnounce={setLiveAnnouncement} />
      </StudioPerfBoundary>

      {/* Main Horizontal Workspace Frame */}
      {activeSurface === 'admin' && renderAdminDashboard ? (
        <main
          id="workspace-stage-main"
          tabIndex={-1}
          data-testid="workspace-stage-main"
          className="flex-1 min-h-0 relative overflow-hidden flex flex-col focus:outline-none"
        >
          <WorkspaceErrorBoundary onResetWorkspace={resetWorkspace}>
            {renderAdminDashboard({ onAnnounce: setLiveAnnouncement })}
          </WorkspaceErrorBoundary>
        </main>
      ) : (
        <>
          <div className="flex-1 min-h-0 flex relative overflow-hidden">
            {/* Contextual Left Tool Rail (44px) */}
            <ContextualToolRail />

            {/* Dominant Center Visual Viewport Column */}
            <div
              data-testid="primary-workspace-viewport"
              className="flex-1 min-w-0 h-full flex flex-col overflow-hidden"
            >
              {/* Conditional 28px Workspace Alert Banner (Zero Height When Nominal) */}
              <WorkspaceAlertBanner />

              {/* Main Environment Work Surface (Internal Scroll Only — Zero Document Scroll) */}
              <main
                id="workspace-stage-main"
                tabIndex={-1}
                data-testid="workspace-stage-main"
                className="flex-1 min-h-0 relative overflow-hidden flex flex-col focus:outline-none"
              >
                {/* Ephemeral Unverified Visual Overlay Bar (strictly non-canonical, conditional) */}
                {camera.showOverlayNotes && activeEnvNotes.length > 0 && (
                  <div
                    data-testid="ephemeral-overlay-banner"
                    className="shrink-0 z-10 px-3 py-1 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center gap-2 text-[11px]"
                  >
                    <span className="font-medium text-amber-900">
                      Unverified Visual Notes (Non-Canonical):
                    </span>
                    {activeEnvNotes.map(note => (
                      <span
                        key={note.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-white border border-amber-300 text-amber-950"
                      >
                        <StickyNote className="w-3 h-3 text-amber-600" />
                        <span>{note.label}</span>
                        <button
                          type="button"
                          onClick={() => removeEphemeralOverlay(note.id)}
                          aria-label={`Dismiss ${note.label}`}
                          className="text-neutral-400 hover:text-rose-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <WorkspaceErrorBoundary onResetWorkspace={resetWorkspace}>
                  {splitView2d3d ? (
                    <Split2D3DWorkspace
                      renderPatternAtelier={renderPatternAtelier}
                      renderSimulation3D={effectiveSim3D}
                    />
                  ) : canonicalEnvironment === 'creative-studio' ? (
                    <div
                      data-testid="env-surface-creative-studio"
                      className="w-full h-full flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
                    >
                      {renderCreativeStudio()}
                    </div>
                  ) : canonicalEnvironment === 'pattern-atelier' ? (
                    <div
                      data-testid="env-surface-pattern-atelier"
                      className="w-full h-full flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
                    >
                      {renderPatternAtelier()}
                    </div>
                  ) : canonicalEnvironment === 'simulation-3d' ? (
                    <div
                      data-testid="env-surface-simulation-3d"
                      className="w-full h-full flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
                    >
                      {effectiveSim3D({ compactSplitMode: false })}
                    </div>
                  ) : (
                    <div
                      data-testid="env-surface-production"
                      className="w-full h-full flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
                    >
                      {effectiveProduction()}
                    </div>
                  )}
                </WorkspaceErrorBoundary>
              </main>

              {/* Collapsible Bottom Dock Content (header tabs merged into UnifiedBottomStatusBar) */}
              <CollapsibleBottomDock hideHeaderBar />
            </div>

            {/* Contextual Right Inspector (Docked / Slide-Over per responsivePolicy) */}
            <StudioPerfBoundary id="ContextualInspector">
              <ContextualInspector />
            </StudioPerfBoundary>
          </div>

          {/* Unified 26px Bottom Status & Dock Bar */}
          <UnifiedBottomStatusBar simulationTelemetry={simulationTelemetry} />
        </>
      )}

      {/* Cmd/Ctrl+K Command Palette (lazy-loaded on demand) */}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette simulationActions={paletteSimActions} />
        </Suspense>
      )}

      {/* WP-B5: Read-Only Additive Payload v3 & Drift Audit Drawer */}
      {proposalSummary && (
        <PayloadV3AuditDrawer
          isOpen={proposalSummary.payloadV3DrawerOpen}
          onClose={proposalSummary.closePayloadV3Drawer}
          summary={proposalSummary.summary}
          driftReport={proposalSummary.driftReport}
          buildPayloadV3Snapshot={proposalSummary.buildPayloadV3Snapshot}
          onAcknowledgeDriftBaseline={proposalSummary.acknowledgeDriftOrigin}
        />
      )}
    </div>
  );
};
