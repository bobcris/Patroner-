/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  CornerDownLeft,
  ShieldAlert,
  Sparkles,
  Scissors,
  Box,
  Factory,
  Columns2,
  PanelLeft,
  PanelRight,
  PanelBottom,
  RotateCcw,
  Maximize2,
  Play,
  Pause,
  HelpCircle,
  Lock
} from 'lucide-react';
import {
  CommandPaletteCategory,
  CommandPaletteItem,
  filterCommandPaletteItems
} from '../../state/interaction-contract';
import {
  ENVIRONMENT_TOOLS,
  useViewportInteraction,
  WorkspaceToolId
} from '../../state/ViewportInteractionContext';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useOptionalCreativeStudio } from '../../features/creative-studio/CreativeStudioContext';
import { useOptionalPatternAtelierView } from '../../features/pattern-workspace/PatternAtelierViewContext';
import { useOptionalPatternProposalSummary } from '../../features/pattern-workspace/PatternProposalSummaryContext';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface CommandPaletteSimulationActions {
  readonly isRunning: boolean;
  readonly togglePlayPause: () => void;
  readonly resetSimulation: () => void;
  readonly openBenchmarksDrawer: () => void;
}

export interface CommandPaletteProps {
  readonly simulationActions?: CommandPaletteSimulationActions | null;
}

const CATEGORY_ORDER: readonly CommandPaletteCategory[] = [
  'Navigate',
  'Tools',
  'View',
  'Panels',
  'Selection',
  'Simulation',
  'Production',
  'Project',
  'Help'
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ simulationActions }) => {
  const { currentSpec, workspaceBundle } = useProjectWorkspace();
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeEnvironment,
    canonicalEnvironment,
    openAdminDashboard,
    setEnvironment,
    splitView2d3d,
    toggleSplitView2d3d,
    setActiveTool,
    selectEntity,
    toggleLayersPanel,
    toggleInspector,
    toggleDock,
    openDockTab,
    resetCamera
  } = useViewportInteraction();
  const studio = useOptionalCreativeStudio();
  const patternAtelier = useOptionalPatternAtelierView();
  const proposalSummary = useOptionalPatternProposalSummary();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [confirmingItem, setConfirmingItem] = useState<CommandPaletteItem | null>(null);
  const [helpFeedback, setHelpFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(modalRef, commandPaletteOpen, {
    initialFocusRef: inputRef,
    restoreFocusOnClose: true
  });

  // Reset search/confirmation state cleanly whenever palette opens
  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setActiveIndex(0);
      setConfirmingItem(null);
      setHelpFeedback(null);
    }
  }, [commandPaletteOpen]);

  const allItems = useMemo<readonly CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [
      // 1. Navigate
      {
        id: 'nav-creative-studio',
        label: 'Go to Creative Studio',
        description: 'Moodboard, visual references, color palettes & design brief',
        category: 'Navigate',
        shortcut: '⌘1',
        keywords: ['studio', 'moodboard', 'creative', 'brief'],
        execute: () => setEnvironment('creative-studio')
      },
      {
        id: 'nav-pattern-atelier',
        label: 'Go to Pattern Atelier',
        description: '2D parametric CAD pieces, seam walk, darts & grading nest',
        category: 'Navigate',
        shortcut: '⌘2',
        keywords: ['pattern', 'cad', 'atelier', 'drafting', '2d'],
        execute: () => setEnvironment('pattern-atelier')
      },
      {
        id: 'nav-simulation-3d',
        label: 'Go to 3D Simulation',
        description: 'Dedicated Three.js 3D garment drape, fit inspection & cloth pinning',
        category: 'Navigate',
        shortcut: '⌘3',
        keywords: ['3d', 'drape', 'simulation', 'cloth', 'avatar', 'fit'],
        execute: () => setEnvironment('simulation-3d')
      },
      {
        id: 'nav-production',
        label: 'Go to Production Workbench',
        description: 'Manufacturing preflight, BOM, tech pack & fail-closed export gates',
        category: 'Navigate',
        shortcut: '⌘4',
        keywords: ['production', 'tech pack', 'dxf', 'export', 'manufacturing', 'bom'],
        execute: () => setEnvironment('production')
      },
      {
        id: 'nav-split-2d-3d',
        label: splitView2d3d ? 'Exit 2D | 3D Split View' : 'Enter 2D | 3D Split View',
        description: 'Side-by-side Pattern Atelier and 3D Simulation with synchronized selection',
        category: 'Navigate',
        shortcut: '⇧S',
        keywords: ['split', '2d', '3d', 'dual', 'side by side'],
        execute: () => toggleSplitView2d3d()
      },
      {
        id: 'nav-admin-dashboard',
        label: 'Go to Administration Dashboard',
        description: 'Central platform overview, registered administrative modules & governance status',
        category: 'Navigate',
        keywords: ['admin', 'administration', 'dashboard', 'platform', 'overview'],
        execute: () => openAdminDashboard({ moduleId: 'platform-overview' })
      },
      {
        id: 'nav-dataset-atelier',
        label: 'Go to Dataset Atelier (PGQ-001)',
        description: 'PATRONER OWNED GARMENT BENCHMARK v1.0 overview & evidence separation foundation',
        category: 'Navigate',
        keywords: ['admin', 'dataset', 'atelier', 'pgq-001', 'benchmark', 'garment', 'vision'],
        execute: () =>
          openAdminDashboard({ moduleId: 'dataset-atelier', subModuleId: 'dataset-dashboard' })
      },

      // 2. Panels
      {
        id: 'panel-toggle-organizer',
        label: 'Toggle Left Organizer Panel',
        description: 'Show or hide Layers / Scene Tree / Production Navigator',
        category: 'Panels',
        shortcut: '⌘\\',
        keywords: ['layers', 'organizer', 'scene tree', 'navigator', 'left'],
        execute: () => toggleLayersPanel()
      },
      {
        id: 'panel-toggle-inspector',
        label: 'Toggle Right Contextual Inspector',
        description: 'Show or hide adaptive entity properties inspector',
        category: 'Panels',
        shortcut: '⌘.',
        keywords: ['inspector', 'properties', 'right'],
        execute: () => toggleInspector()
      },
      {
        id: 'panel-toggle-dock',
        label: 'Toggle Bottom Dock',
        description: 'Expand or collapse Tech Spec, Sizing, History & Engineering Health',
        category: 'Panels',
        shortcut: '⌘J',
        keywords: ['dock', 'bottom', 'drawer'],
        execute: () => toggleDock()
      },
      {
        id: 'panel-open-tech-spec',
        label: 'Open Tech Spec Panel',
        description: 'Inspect and edit garment design specification in bottom dock',
        category: 'Panels',
        keywords: ['spec', 'tech spec', 'design'],
        execute: () => openDockTab('tech-spec')
      },
      {
        id: 'panel-open-sizing',
        label: 'Open Sizing & Measurements Panel',
        description: 'Inspect anatomical measurements, ease and provenance',
        category: 'Panels',
        keywords: ['sizing', 'measurements', 'ease', 'body'],
        execute: () => openDockTab('sizing-ease')
      },
      {
        id: 'panel-open-engineering',
        label: 'Open Engineering Health & Quality Report',
        description: '8-domain pattern quality, traceability & governance posture',
        category: 'Panels',
        keywords: ['quality', 'traceability', 'governance', 'engineering', 'health'],
        execute: () => openDockTab('engineering')
      },

      // 3. View
      {
        id: 'view-fit-all',
        label: 'Zoom to Fit All',
        description: 'Frame active pieces or board within the center viewport',
        category: 'View',
        shortcut: '⌘0',
        keywords: ['fit', 'zoom', 'frame', 'reset view'],
        execute: () => {
          if (canonicalEnvironment === 'pattern-atelier' && patternAtelier) {
            patternAtelier.requestFitAll();
          } else if (canonicalEnvironment === 'creative-studio' && studio) {
            studio.setStudioCamera({ zoom: 1, panX: 48, panY: 48 });
          } else {
            resetCamera();
          }
        }
      },
      {
        id: 'view-pattern-pieces',
        label: 'Pattern View: 2D Pieces',
        description: 'Switch Pattern Atelier to 2D drafting pieces view',
        category: 'View',
        keywords: ['pieces', 'drafting', '2d'],
        execute: () => {
          setEnvironment('pattern-atelier');
          patternAtelier?.setCadViewMode('pieces');
        }
      },
      {
        id: 'view-pattern-assembly',
        label: 'Pattern View: Assembly & Seams',
        description: 'Inspect stitched assembly graph and seam balance',
        category: 'View',
        keywords: ['assembly', 'seams', 'graph'],
        execute: () => {
          setEnvironment('pattern-atelier');
          patternAtelier?.setCadViewMode('assembly');
        }
      },
      {
        id: 'view-pattern-grading',
        label: 'Pattern View: Advisory Grading Nest',
        description: 'Inspect multi-size advisory graded pattern nest (XS–XXL)',
        category: 'View',
        keywords: ['grading', 'nest', 'sizes'],
        execute: () => {
          setEnvironment('pattern-atelier');
          patternAtelier?.setCadViewMode('grading');
        }
      },
      {
        id: 'view-pattern-fit',
        label: 'Pattern View: Prototype Fit & Ease',
        description: 'Review body ease and prototype fit diagnostics',
        category: 'View',
        keywords: ['fit', 'ease', 'diagnostics'],
        execute: () => {
          setEnvironment('pattern-atelier');
          patternAtelier?.setCadViewMode('fit');
        }
      },

      // 4. Selection
      {
        id: 'sel-clear',
        label: 'Clear Active Selection',
        description: 'Deselect current piece, vertex, layer, or simulation entity',
        category: 'Selection',
        shortcut: 'Esc',
        keywords: ['clear', 'deselect', 'none'],
        execute: () => {
          selectEntity(null, false);
          patternAtelier?.clearPieceSelection();
          patternAtelier?.clearInspectedEntity();
        }
      },
      ...workspaceBundle.pieces.slice(0, 6).map(piece => ({
        id: `sel-piece-${piece.id}`,
        label: `Select Piece: ${piece.name} (${piece.pieceCode})`,
        description: 'Synchronize selection across Pattern Atelier, 3D Simulation, and Production',
        category: 'Selection' as const,
        keywords: ['piece', piece.pieceCode, piece.name],
        execute: () => {
          selectEntity({
            kind: 'pattern-piece',
            id: piece.id,
            pieceId: piece.id,
            pieceCode: piece.pieceCode,
            label: piece.name
          });
          patternAtelier?.selectPiece(piece.id);
        }
      })),

      // 5. Simulation
      {
        id: 'sim-toggle-play',
        label: simulationActions?.isRunning
          ? 'Pause 3D Cloth Simulation'
          : 'Start 3D Cloth Simulation',
        description: 'Run or pause asynchronous Web Worker cloth drape solver',
        category: 'Simulation',
        shortcut: 'Space',
        keywords: ['play', 'pause', 'drape', 'cloth', 'solver'],
        disabled: !simulationActions,
        disabledReason: 'Open 3D Simulation or 2D|3D Split View to control the solver',
        execute: () => {
          if (canonicalEnvironment !== 'simulation-3d' && !splitView2d3d) {
            setEnvironment('simulation-3d');
          }
          simulationActions?.togglePlayPause();
        }
      },
      {
        id: 'sim-reset-drape',
        label: 'Reset 3D Garment Drape',
        description: 'Return garment mesh to initial drape state and release active pins',
        category: 'Simulation',
        keywords: ['reset', 'drape', 'cloth', 'restart'],
        disabled: !simulationActions,
        disabledReason: 'Open 3D Simulation to reset cloth drape',
        execute: () => simulationActions?.resetSimulation()
      },
      {
        id: 'sim-open-benchmarks',
        label: 'Open Fit Benchmarks & AC-09 Qualification Drawer',
        description: 'Inspect B1–B4 solver benchmarks and AC-09 Physical Validation status (PENDING)',
        category: 'Simulation',
        keywords: ['benchmark', 'ac-09', 'b1', 'b2', 'b3', 'b4', 'toile'],
        governanceTag: 'AC-09 PENDING',
        execute: () => {
          if (canonicalEnvironment !== 'simulation-3d') {
            setEnvironment('simulation-3d');
          }
          simulationActions?.openBenchmarksDrawer();
        }
      },

      // 6. Production
      {
        id: 'prod-open-payload-v3',
        label: 'Inspect Payload v3 & Revision Drift Audit Drawer',
        description: 'Read-only additive Payload v3 snapshot (Payload v2/v3 unchanged)',
        category: 'Production',
        keywords: ['payload', 'v3', 'drift', 'audit', 'export'],
        disabled: !proposalSummary,
        disabledReason: 'Proposal summary context unavailable',
        execute: () => proposalSummary?.openPayloadV3Drawer()
      },
      {
        id: 'prod-open-gates',
        label: 'Inspect Production Export Gates',
        description: 'Review fail-closed release blockers and manufacturing advisory disclosures',
        category: 'Production',
        keywords: ['gates', 'export', 'release', 'dxf', 'bom', 'preflight'],
        governanceTag: 'isProductionReady: false',
        execute: () => {
          setEnvironment('production');
          selectEntity({
            kind: 'production-entity',
            id: `prod-pkg:${currentSpec.id}`,
            label: 'Production Package & Export Gate',
            artifactType: 'validation-gate'
          });
        }
      },

      // 7. Project
      {
        id: 'proj-discard-proposals',
        label: 'Discard All Unverified Pattern Geometry Proposals',
        description: 'Revert proposal-only contour & parametric edits back to C0-Legacy baseline',
        category: 'Project',
        keywords: ['discard', 'proposal', 'revert', 'baseline'],
        disabled: !patternAtelier?.proposalState?.hasEdits,
        disabledReason: 'No active unverified geometry proposals to discard',
        requiresConfirmation: true,
        confirmationPrompt:
          'Discard all unverified Pattern Atelier geometry proposals and return to the C0-Legacy baseline? This records an undoable entry in Proposal History.',
        governanceTag: 'Proposal-Only',
        execute: () => patternAtelier?.discardAllProposalEdits()
      },

      // 8. Help
      {
        id: 'help-shortcuts',
        label: 'Show Keyboard Shortcut Reference',
        description: '⌘1–4 Environments · ⇧S Split 2D/3D · P Cloth Pin (3D) · ⌘K Palette · ⌘Z/⇧Z Active History · ⌘\\/⌘./⌘J Panels',
        category: 'Help',
        shortcut: '?',
        keywords: ['shortcuts', 'keyboard', 'keys', 'help', 'pin'],
        execute: () => {
          setHelpFeedback(
            'Shortcuts: ⌘1 Studio · ⌘2 Pattern Atelier · ⌘3 3D Simulation · ⌘4 Production · ⇧S Split 2D/3D · P Cloth Pin (3D) · ⌘K Palette · ⌘\\ Organizer · ⌘. Inspector · ⌘J Dock · ⌘Z/⇧Z Active Stack Undo/Redo · Esc Cancel'
          );
        }
      }
    ];

    // 9. Tools (all tools for active canonical environment, preserving honest unavailable reasons)
    const envTools = ENVIRONMENT_TOOLS[canonicalEnvironment] ?? ENVIRONMENT_TOOLS[activeEnvironment] ?? [];
    for (const tool of envTools) {
      items.push({
        id: `tool-${canonicalEnvironment}-${tool.id}`,
        label: `Tool: ${tool.label}`,
        description: tool.description,
        category: 'Tools',
        shortcut: tool.shortKey,
        keywords: ['tool', tool.id, canonicalEnvironment],
        disabled: !tool.available,
        disabledReason: tool.unavailableReason,
        execute: () => {
          if (tool.available) {
            setActiveTool(tool.id as WorkspaceToolId);
          }
        }
      });
    }

    return items;
  }, [
    activeEnvironment,
    canonicalEnvironment,
    currentSpec.id,
    openAdminDashboard,
    openDockTab,
    patternAtelier,
    proposalSummary,
    resetCamera,
    selectEntity,
    setActiveTool,
    setEnvironment,
    simulationActions,
    splitView2d3d,
    studio,
    toggleDock,
    toggleInspector,
    toggleLayersPanel,
    toggleSplitView2d3d,
    workspaceBundle.pieces
  ]);

  const filteredItems = useMemo(
    () => filterCommandPaletteItems(allItems, query),
    [allItems, query]
  );

  const orderedItems = useMemo(() => {
    const rank = new Map(CATEGORY_ORDER.map((cat, idx) => [cat, idx]));
    return [...filteredItems].sort(
      (a, b) => (rank.get(a.category) ?? 99) - (rank.get(b.category) ?? 99)
    );
  }, [filteredItems]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const runItem = (item: CommandPaletteItem) => {
    if (item.disabled) return;
    if (item.requiresConfirmation) {
      setConfirmingItem(item);
      return;
    }
    if (item.category === 'Help') {
      item.execute();
      return;
    }
    item.execute();
    setCommandPaletteOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (confirmingItem) {
        setConfirmingItem(null);
      } else {
        setCommandPaletteOpen(false);
      }
      return;
    }
    if (confirmingItem) {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmingItem.execute();
        setConfirmingItem(null);
        setCommandPaletteOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (orderedItems.length === 0 ? 0 : (prev + 1) % orderedItems.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev =>
        orderedItems.length === 0 ? 0 : (prev - 1 + orderedItems.length) % orderedItems.length
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = orderedItems[activeIndex];
      if (target) runItem(target);
    }
  };

  const renderCategoryIcon = (cat: CommandPaletteCategory) => {
    switch (cat) {
      case 'Navigate':
        return <Columns2 className="w-3.5 h-3.5 text-neutral-400" />;
      case 'Tools':
        return <Scissors className="w-3.5 h-3.5 text-neutral-400" />;
      case 'View':
        return <Maximize2 className="w-3.5 h-3.5 text-neutral-400" />;
      case 'Panels':
        return <PanelLeft className="w-3.5 h-3.5 text-neutral-400" />;
      case 'Selection':
        return <Sparkles className="w-3.5 h-3.5 text-neutral-400" />;
      case 'Simulation':
        return simulationActions?.isRunning ? (
          <Pause className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Play className="w-3.5 h-3.5 text-neutral-400" />
        );
      case 'Production':
        return <Factory className="w-3.5 h-3.5 text-neutral-400" />;
      case 'Project':
        return <RotateCcw className="w-3.5 h-3.5 text-amber-400" />;
      case 'Help':
        return <HelpCircle className="w-3.5 h-3.5 text-neutral-400" />;
    }
  };

  return (
    <div
      data-testid="command-palette-backdrop"
      className="fixed inset-0 z-50 bg-neutral-950/55 flex items-start justify-center pt-[10vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Patroner Command Palette"
        data-testid="command-palette-modal"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-[560px] bg-[#18191D] text-neutral-100 border border-neutral-700/90 rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[72dvh] focus:outline-none"
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-3.5 h-11 border-b border-neutral-800 shrink-0">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            data-testid="command-palette-input"
            placeholder="Search environments, tools, pieces, simulation, or production actions…"
            aria-label="Search commands"
            className="flex-1 bg-transparent text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="text-neutral-500 hover:text-neutral-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-neutral-800 text-neutral-400 border border-neutral-700">
            ESC
          </kbd>
        </div>

        {/* Inline Governance Confirmation Step */}
        {confirmingItem && (
          <div
            data-testid="command-palette-confirm"
            className="p-3.5 bg-amber-950/60 border-b border-amber-700/60 text-xs space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-100">{confirmingItem.label}</p>
                <p className="text-amber-200/90 leading-relaxed">
                  {confirmingItem.confirmationPrompt}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingItem(null)}
                className="px-2.5 py-1 rounded-xs border border-neutral-600 text-neutral-200 hover:bg-neutral-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmingItem.execute();
                  setConfirmingItem(null);
                  setCommandPaletteOpen(false);
                }}
                className="px-2.5 py-1 rounded-xs bg-amber-500 text-neutral-950 font-semibold hover:bg-amber-400 cursor-pointer"
              >
                Confirm Action
              </button>
            </div>
          </div>
        )}

        {/* Inline Help Feedback Banner */}
        {helpFeedback && (
          <div
            data-testid="command-palette-help-banner"
            className="px-3.5 py-2 bg-neutral-900 border-b border-neutral-800 text-[11px] text-neutral-300 leading-relaxed flex items-start justify-between gap-2"
          >
            <span>{helpFeedback}</span>
            <button
              type="button"
              onClick={() => setHelpFeedback(null)}
              className="text-neutral-500 hover:text-neutral-200 shrink-0 cursor-pointer"
              aria-label="Dismiss shortcut help"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Filtered Command List */}
        <div
          role="listbox"
          aria-label="Available Commands"
          data-testid="command-palette-list"
          className="flex-1 overflow-y-auto py-1.5 divide-y divide-neutral-800/40"
        >
          {orderedItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-neutral-500">
              No matching commands for “{query}”. Try “Pattern”, “3D”, “Split”, “Production”, or “Inspect”.
            </div>
          ) : (
            orderedItems.map((item, idx) => {
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  aria-disabled={item.disabled}
                  data-testid={`cmd-item-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(item)}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                    item.disabled
                      ? 'opacity-55 cursor-not-allowed text-neutral-500'
                      : isHighlighted
                        ? 'bg-neutral-800 text-white cursor-pointer'
                        : 'text-neutral-200 hover:bg-neutral-800/60 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 shrink-0">
                      {item.disabled ? (
                        <Lock className="w-3.5 h-3.5 text-neutral-500" />
                      ) : (
                        renderCategoryIcon(item.category)
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium truncate">{item.label}</span>
                        <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                          {item.category}
                        </span>
                        {item.governanceTag && (
                          <span className="text-[10px] font-mono text-amber-300/90 shrink-0">
                            · {item.governanceTag}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {item.disabled && item.disabledReason
                          ? `Unavailable: ${item.disabledReason}`
                          : item.description}
                      </p>
                    </div>
                  </div>
                  {item.shortcut && (
                    <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-neutral-900 border border-neutral-700 text-neutral-300 shrink-0">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-3.5 h-7 bg-[#121316] border-t border-neutral-800 flex items-center justify-between text-[10px] text-neutral-500 shrink-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Run
            </span>
            <span>↑↓ Navigate</span>
            <span>Esc Close</span>
          </div>
          <span className="font-mono">
            {orderedItems.length} commands · 3 independent authoring stacks preserved
          </span>
        </div>
      </div>
    </div>
  );
};
