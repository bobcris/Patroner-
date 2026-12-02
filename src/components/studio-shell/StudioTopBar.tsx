/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Undo2,
  Redo2,
  PanelLeft,
  PanelRight,
  ShieldAlert,
  Shield,
  Sparkles,
  Scissors,
  Box,
  Factory,
  Columns2,
  Search
} from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import {
  CanonicalEnvironment,
  useViewportInteraction
} from '../../state/ViewportInteractionContext';
import { resolveActiveHistoryStack } from '../../state/interaction-contract';
import { useOptionalCreativeStudio } from '../../features/creative-studio/CreativeStudioContext';
import { useOptionalPatternAtelierView } from '../../features/pattern-workspace/PatternAtelierViewContext';
import { getThemeLabel, ThemeToggleButton } from './ThemeToggleButton';

export interface StudioTopBarProps {
  readonly onAnnounce?: (message: string) => void;
}

const ENVIRONMENT_ITEMS: ReadonlyArray<{
  id: CanonicalEnvironment;
  label: string;
  shortLabel: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'creative-studio', label: 'Creative Studio', shortLabel: 'Studio', shortcut: '⌘1', icon: Sparkles },
  { id: 'pattern-atelier', label: 'Pattern Atelier', shortLabel: 'Atelier', shortcut: '⌘2', icon: Scissors },
  { id: 'simulation-3d', label: '3D Simulation', shortLabel: '3D Sim', shortcut: '⌘3', icon: Box },
  { id: 'production', label: 'Production', shortLabel: 'Prod', shortcut: '⌘4', icon: Factory }
];

export const StudioTopBar: React.FC<StudioTopBarProps> = React.memo(({ onAnnounce }) => {
  const { currentSpec, activeSize, workspaceBundle, isPackageStale, isSynchronized } =
    useProjectWorkspace();
  const {
    activeSurface,
    openAdminDashboard,
    closeAdminDashboard,
    canonicalEnvironment,
    setEnvironment,
    splitView2d3d,
    toggleSplitView2d3d,
    toggleCommandPalette,
    activeTool,
    canUndo: vpCanUndo,
    canRedo: vpCanRedo,
    undo: vpUndo,
    redo: vpRedo,
    historyPast,
    historyFuture,
    layersPanelOpen,
    toggleLayersPanel,
    inspectorOpen,
    toggleInspector,
    openDockTab
  } = useViewportInteraction();
  const studio = useOptionalCreativeStudio();
  const patternAtelier = useOptionalPatternAtelierView();

  // Route Undo/Redo cleanly to the active independent stack without ever merging stacks
  const activeHistory = resolveActiveHistoryStack({
    canonicalEnvironment,
    activeTool,
    cadViewMode: patternAtelier?.cadViewMode,
    hasProposalEdits: Boolean(patternAtelier?.proposalState?.hasEdits)
  });

  let canUndo = false;
  let canRedo = false;
  let handleUndo: () => void = () => {};
  let handleRedo: () => void = () => {};
  let undoTitle = 'Nothing to undo';
  let redoTitle = 'Nothing to redo';

  if (activeHistory.stack === 'creative-studio' && studio) {
    canUndo = studio.canUndo;
    canRedo = studio.canRedo;
    handleUndo = studio.undoStudio;
    handleRedo = studio.redoStudio;
    undoTitle = studio.canUndo
      ? `Undo Studio: ${studio.lastUndoLabel ?? 'Edit'} (⌘Z)`
      : 'Nothing to undo in Creative Studio History';
    redoTitle = studio.canRedo
      ? `Redo Studio: ${studio.lastRedoLabel ?? 'Edit'} (⇧⌘Z)`
      : 'Nothing to redo in Creative Studio History';
  } else if (activeHistory.stack === 'pattern-proposal' && patternAtelier) {
    canUndo = patternAtelier.canUndoProposal;
    canRedo = patternAtelier.canRedoProposal;
    handleUndo = patternAtelier.undoProposal;
    handleRedo = patternAtelier.redoProposal;
    undoTitle = patternAtelier.canUndoProposal
      ? `Undo Proposal: ${patternAtelier.lastProposalActionLabel ?? 'Geometry op'} (⌘Z)`
      : 'Nothing to undo in Pattern Geometry Proposal History';
    redoTitle = patternAtelier.canRedoProposal
      ? 'Redo Pattern Geometry Proposal (⇧⌘Z)'
      : 'Nothing to redo in Pattern Geometry Proposal History';
  } else if (activeHistory.stack === 'pattern-board' && patternAtelier) {
    canUndo = patternAtelier.canUndoBoard;
    canRedo = patternAtelier.canRedoBoard;
    handleUndo = patternAtelier.undoBoard;
    handleRedo = patternAtelier.redoBoard;
    undoTitle = patternAtelier.canUndoBoard
      ? `Undo Board: ${patternAtelier.lastBoardActionLabel ?? 'Piece arrangement'} (⌘Z)`
      : 'Nothing to undo in Pattern Board Arrangement History';
    redoTitle = patternAtelier.canRedoBoard
      ? 'Redo Pattern Board Arrangement (⇧⌘Z)'
      : 'Nothing to redo in Pattern Board Arrangement History';
  } else {
    canUndo = vpCanUndo;
    canRedo = vpCanRedo;
    handleUndo = vpUndo;
    handleRedo = vpRedo;
    undoTitle = vpCanUndo
      ? `Undo View: ${historyPast[historyPast.length - 1]?.actionLabel ?? 'Viewport action'} (⌘Z)`
      : 'Nothing to undo in Viewport View History';
    redoTitle = vpCanRedo
      ? `Redo View: ${historyFuture[0]?.actionLabel ?? 'Viewport action'} (⇧⌘Z)`
      : 'Nothing to redo in Viewport View History';
  }

  const studioSaveLabel =
    canonicalEnvironment !== 'creative-studio' || !studio
      ? null
      : studio.autosaveStatus === 'saving'
        ? 'Saving…'
        : studio.autosaveStatus === 'saved-indexeddb'
          ? 'Saved'
          : studio.autosaveStatus === 'session-only-memory'
            ? 'Session only'
            : studio.autosaveStatus === 'save-error'
              ? 'Save error'
              : null;

  const { isCadSupported, approvalVerification, draftValidation } = workspaceBundle;

  const statusText = !isCadSupported
    ? 'Specs Only'
    : approvalVerification.isValid
      ? 'Approved'
      : approvalVerification.state === 'revoked'
        ? 'Revoked'
        : approvalVerification.state === 'invalid'
          ? 'Invalid'
          : 'Draft';

  const statusDot = !isCadSupported
    ? 'bg-neutral-400'
    : approvalVerification.isValid
      ? 'bg-emerald-400'
      : approvalVerification.state === 'revoked' || approvalVerification.state === 'invalid'
        ? 'bg-rose-400'
        : 'bg-amber-400';

  const needsEngineeringReview =
    (isCadSupported && isPackageStale) ||
    !isCadSupported ||
    !approvalVerification.isValid ||
    !draftValidation.isValid ||
    !isSynchronized;

  return (
    <header
      data-testid="studio-top-bar"
      className="h-11 shrink-0 bg-[var(--patroner-chrome-bg)] text-[var(--patroner-chrome-ink)] border-b border-[var(--patroner-chrome-border)] px-2.5 lg:px-3.5 flex items-center justify-between gap-2 z-40"
    >
      {/* Zone 1: Brand + Active Project Context */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setEnvironment('creative-studio')}
          className="text-[15px] lg:text-base font-serif font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 rounded-xs"
        >
          Patroner
        </button>

        <span className="hidden md:inline text-neutral-700 shrink-0" aria-hidden="true">
          /
        </span>

        <div className="hidden md:flex items-center gap-1.5 min-w-0 text-[11px]">
          <span
            className="hidden xl:inline text-neutral-200 font-medium truncate max-w-[175px]"
            title={currentSpec.name}
          >
            {currentSpec.name}
          </span>
          <span className="hidden xl:inline text-neutral-600 shrink-0" aria-hidden="true">
            ·
          </span>
          <span className="hidden xl:inline font-mono tabular-nums text-neutral-400 whitespace-nowrap shrink-0">
            {String(activeSize).toUpperCase()}
          </span>
          <span className="hidden xl:inline text-neutral-600 shrink-0" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-1 text-neutral-300 font-medium whitespace-nowrap shrink-0">
            <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} aria-hidden="true" />
            <span>{statusText}</span>
          </span>
          {studioSaveLabel && (
            <span
              data-testid="studio-autosave-status"
              className={`hidden 2xl:inline text-[10px] whitespace-nowrap shrink-0 ${
                studio?.autosaveStatus === 'session-only-memory' ||
                studio?.autosaveStatus === 'save-error'
                  ? 'text-amber-300'
                  : 'text-neutral-400'
              }`}
            >
              · {studioSaveLabel}
            </span>
          )}
        </div>
      </div>

      {/* Zone 2: Four First-Class Environments + 2D|3D Split Toggle + Central Administration Entry */}
      <div className="flex items-center gap-1.5 shrink-0">
        <nav
          role="tablist"
          aria-label="Workspace Environment"
          data-testid="environment-switcher"
          className="flex items-center bg-[#202227] border border-neutral-800 rounded-md p-0.5 shrink-0"
        >
          {ENVIRONMENT_ITEMS.map(item => {
            const Icon = item.icon;
            const isActive =
              activeSurface === 'workspace' && !splitView2d3d && canonicalEnvironment === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`env-tab-${item.id}`}
                title={`${item.label} (${item.shortcut})`}
                onClick={() => setEnvironment(item.id)}
                className={`px-2 lg:px-2.5 py-1 rounded-sm text-[11px] font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                  isActive
                    ? 'bg-neutral-100 text-neutral-950 shadow-2xs'
                    : 'text-neutral-400 hover:text-neutral-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">{item.label}</span>
                <span className="xl:hidden">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {activeSurface === 'workspace' && (
          <button
            type="button"
            onClick={toggleSplitView2d3d}
            aria-pressed={splitView2d3d}
            data-testid="toggle-split-2d3d-btn"
            title="Toggle 2D Pattern Atelier | 3D Simulation Split View (Shift+S)"
            className={`h-7 px-2 rounded-sm text-[11px] font-medium border flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
              splitView2d3d
                ? 'bg-neutral-100 text-neutral-950 border-neutral-100'
                : 'bg-[#202227] text-neutral-300 border-neutral-800 hover:text-white hover:border-neutral-600'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">2D|3D</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (activeSurface === 'admin') {
              closeAdminDashboard();
              onAnnounce?.('Returned to Patroner workspaces.');
            } else {
              openAdminDashboard();
              onAnnounce?.('Opened Patroner Administration Dashboard.');
            }
          }}
          aria-pressed={activeSurface === 'admin'}
          data-testid="open-admin-dashboard-btn"
          title="Open Patroner Administration Dashboard & Dataset Atelier"
          className={`h-7 px-2 rounded-sm text-[11px] font-medium border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
            activeSurface === 'admin'
              ? 'bg-neutral-100 text-neutral-950 border-neutral-100'
              : 'bg-[#202227] text-neutral-300 border-neutral-800 hover:text-white hover:border-neutral-600'
          }`}
        >
          <Shield className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Admin</span>
        </button>
      </div>

      {/* Zone 3: Command Palette, Active Independent History Pill & Panel Controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={toggleCommandPalette}
          data-testid="open-command-palette-btn"
          title="Open Command Palette (Cmd/Ctrl+K)"
          aria-label="Open Command Palette"
          className="h-7 px-2 rounded-sm bg-[#202227] border border-neutral-800 text-[11px] text-neutral-300 hover:text-white hover:border-neutral-600 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Search className="w-3 h-3 shrink-0" />
          <kbd className="font-mono text-[10px] text-neutral-400">⌘K</kbd>
        </button>

        {/* Active Independent History Pill (explicit stack indicator + routed Undo/Redo) */}
        {activeSurface === 'workspace' && (
          <div
            data-testid="active-history-pill"
            data-history-stack={activeHistory.stack}
            className="flex items-center bg-[#202227] border border-neutral-800 rounded-sm px-1 gap-0.5"
            aria-label={activeHistory.label}
          >
            <span
              className="hidden lg:inline px-1 text-[10px] font-mono text-neutral-400 whitespace-nowrap"
              title={`Active Undo/Redo stack: ${activeHistory.label}`}
            >
              {activeHistory.shortLabel}
            </span>
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              data-testid="viewport-undo-btn"
              title={undoTitle}
              aria-label={`Undo ${activeHistory.label}`}
              className="h-6 w-6 flex items-center justify-center rounded-xs text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              data-testid="viewport-redo-btn"
              title={redoTitle}
              aria-label={`Redo ${activeHistory.label}`}
              className="h-6 w-6 flex items-center justify-center rounded-xs text-neutral-300 hover:bg-neutral-800 hover:text-white disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <ThemeToggleButton
          onThemeChange={mode =>
            onAnnounce?.(`Workspace theme switched to ${getThemeLabel(mode)}.`)
          }
        />

        {activeSurface === 'workspace' && (
          <>
            <button
              type="button"
              onClick={toggleLayersPanel}
              aria-pressed={layersPanelOpen}
              data-testid="toggle-organizer-btn"
              title={
                layersPanelOpen
                  ? 'Hide Left Organizer (Cmd/Ctrl+\\)'
                  : 'Show Left Organizer (Cmd/Ctrl+\\)'
              }
              aria-label="Toggle Left Organizer Panel"
              className={`tr01-topbar-btn h-7 w-7 rounded-sm flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                layersPanelOpen
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:bg-neutral-800/70 hover:text-white'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleInspector}
              aria-pressed={inspectorOpen}
              data-testid="toggle-inspector-btn"
              title={inspectorOpen ? 'Hide Inspector (Cmd/Ctrl+.)' : 'Show Inspector (Cmd/Ctrl+.)'}
              aria-label="Toggle Contextual Inspector"
              className={`tr01-topbar-btn h-7 w-7 rounded-sm flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                inspectorOpen
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:bg-neutral-800/70 hover:text-white'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => openDockTab('engineering')}
              data-testid="open-engineering-view-btn"
              title="Open Engineering Quality, Traceability & Governance View"
              className={`h-7 px-2 rounded-sm text-[11px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                needsEngineeringReview
                  ? 'border-amber-700/60 bg-amber-950/50 text-amber-200 hover:bg-amber-950/80'
                  : 'border-neutral-700 bg-neutral-800/70 text-neutral-200 hover:bg-neutral-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">
                {isCadSupported && isPackageStale ? 'Stale' : 'Eng'}
              </span>
            </button>
          </>
        )}
      </div>
    </header>
  );
});

StudioTopBar.displayName = 'StudioTopBar';
