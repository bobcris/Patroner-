/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertTriangle,
  Box,
  Crosshair,
  FolderPlus,
  Layers,
  Magnet,
  PenTool,
  Ruler,
  Ungroup
} from 'lucide-react';
import type { BodiceDartStyle, SleeveEaseStrategy } from '../../types';
import type { AssemblyScenarioMode } from './AssemblyInspectionPanel';
import type { PatternCadViewMode } from './PatternAtelierViewContext';
import type { MeasureToolSubMode } from './precision-measurement';
import { SNAP_INTERVAL_OPTIONS_CM } from './board-arrangement';

export interface PatternFloatingToolBarProps {
  readonly effectiveViewMode: PatternCadViewMode;
  readonly setCadViewMode: (mode: PatternCadViewMode) => void;
  readonly isCadSupported: boolean;
  readonly garmentCategory: string;
  readonly pieceCount: number;
  readonly activeTool: string;
  readonly onSetTool?: (tool: 'select' | 'inspect-entity' | 'measure-preview' | 'edit-contour') => void;
  readonly layersDrawerOpen: boolean;
  readonly onToggleLayersDrawer: () => void;
  readonly snapEnabled: boolean;
  readonly snapIntervalCm: number;
  readonly onToggleSnap: () => void;
  readonly onChangeSnapInterval: (intervalCm: number) => void;
  readonly selectedPieceCount: number;
  readonly hasGroupedInSelection: boolean;
  readonly onGroupSelected?: () => void;
  readonly onUngroupSelected?: () => void;
  readonly hasProposalEdits: boolean;
  readonly isProposalStale: boolean;
  readonly compareOriginalGeometry: boolean;
  readonly onToggleCompareOriginal?: () => void;
  readonly measureSubMode: MeasureToolSubMode;
  readonly onChangeMeasureSubMode: (mode: MeasureToolSubMode) => void;
  readonly bodiceDartStyle: BodiceDartStyle;
  readonly onChangeBodiceDartStyle: (style: BodiceDartStyle) => void;
  readonly sleeveEaseStrategy: SleeveEaseStrategy;
  readonly onChangeSleeveEaseStrategy: (strategy: SleeveEaseStrategy) => void;
  readonly assemblyScenario: AssemblyScenarioMode;
  readonly onChangeAssemblyScenario: (mode: AssemblyScenarioMode) => void;
  readonly selectedPrototypeId: string;
  readonly onChangeSelectedPrototypeId: (id: string) => void;
  readonly overlapCount: number;
  readonly onOpenSimulation3D: () => void;
  readonly bodiceControlsSlot?: React.ReactNode;
}

/**
 * NP2-W2 — Floating Contextual Tool Bar over the Pattern Atelier CAD Canvas.
 *
 * Replaces the 95px multi-row static subbar with a single compact floating bar
 * displaying view mode tabs + 3–6 tool-contextual controls, maximizing usable 2D drafting area.
 */
export const PatternFloatingToolBar: React.FC<PatternFloatingToolBarProps> = React.memo(
  ({
    effectiveViewMode,
    setCadViewMode,
    isCadSupported,
    garmentCategory,
    pieceCount,
    activeTool,
    onSetTool,
    layersDrawerOpen,
    onToggleLayersDrawer,
    snapEnabled,
    snapIntervalCm,
    onToggleSnap,
    onChangeSnapInterval,
    selectedPieceCount,
    hasGroupedInSelection,
    onGroupSelected,
    onUngroupSelected,
    hasProposalEdits,
    isProposalStale,
    compareOriginalGeometry,
    onToggleCompareOriginal,
    measureSubMode,
    onChangeMeasureSubMode,
    bodiceDartStyle,
    onChangeBodiceDartStyle,
    sleeveEaseStrategy,
    onChangeSleeveEaseStrategy,
    assemblyScenario,
    onChangeAssemblyScenario,
    selectedPrototypeId,
    onChangeSelectedPrototypeId,
    overlapCount,
    onOpenSimulation3D,
    bodiceControlsSlot
  }) => {
    return (
      <div className="pointer-events-none absolute top-7 inset-x-3 z-20 flex justify-center pr-24">
        <div
          data-testid="pattern-floating-toolbar"
          className="pointer-events-auto max-w-full bg-white/95 border border-neutral-300/90 shadow-md rounded-md px-1.5 py-1 flex items-center gap-1.5 text-[11px] overflow-x-auto"
        >
          {/* Piece Organizer Drawer Toggle */}
          {effectiveViewMode === 'pieces' && (
            <button
              type="button"
              aria-pressed={layersDrawerOpen}
              data-testid="atelier-toggle-layers-btn"
              onClick={onToggleLayersDrawer}
              title="Toggle Piece Organizer Drawer (Cmd/Ctrl+\\)"
              className={`h-6 px-2 rounded-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                layersDrawerOpen
                  ? 'bg-neutral-900 text-white'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span className="hidden lg:inline">Pieces</span>
            </button>
          )}

          {/* View Mode Switcher */}
          <div
            role="tablist"
            aria-label="Pattern Atelier View Mode"
            className="inline-flex items-center bg-neutral-100 rounded-xs p-0.5 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveViewMode === 'pieces'}
              data-testid="cad-mode-pieces"
              onClick={() => setCadViewMode('pieces')}
              className={`h-5 px-2 rounded-xs text-[10px] font-medium cursor-pointer transition-colors ${
                effectiveViewMode === 'pieces'
                  ? 'bg-neutral-900 text-white'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              2D ({pieceCount})
            </button>
            {isCadSupported && (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveViewMode === 'assembly'}
                  data-testid="cad-mode-assembly"
                  onClick={() => setCadViewMode('assembly')}
                  className={`h-5 px-2 rounded-xs text-[10px] font-medium cursor-pointer transition-colors ${
                    effectiveViewMode === 'assembly'
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  Assembly
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveViewMode === 'grading'}
                  data-testid="cad-mode-grading"
                  onClick={() => setCadViewMode('grading')}
                  className={`h-5 px-2 rounded-xs text-[10px] font-medium cursor-pointer transition-colors ${
                    effectiveViewMode === 'grading'
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  Grading
                </button>
                {garmentCategory === 'bodice' && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveViewMode === 'fit'}
                    data-testid="cad-mode-fit"
                    onClick={() => setCadViewMode('fit')}
                    className={`h-5 px-2 rounded-xs text-[10px] font-medium cursor-pointer transition-colors ${
                      effectiveViewMode === 'fit'
                        ? 'bg-neutral-900 text-white'
                        : 'text-neutral-600 hover:text-neutral-900'
                    }`}
                  >
                    Fit
                  </button>
                )}
              </>
            )}
          </div>

          <span className="w-px h-4 bg-neutral-200 shrink-0" aria-hidden="true" />

          {/* Contextual Controls (3–6 items tailored to active mode/tool) */}
          {effectiveViewMode === 'pieces' && (
            <>
              {onSetTool && (
                <div className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    aria-pressed={activeTool === 'inspect-entity'}
                    data-testid="atelier-inspect-mode-btn"
                    onClick={() =>
                      onSetTool(activeTool === 'inspect-entity' ? 'select' : 'inspect-entity')
                    }
                    title="Inspect Geometry (I)"
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      activeTool === 'inspect-entity'
                        ? 'bg-teal-700 text-white'
                        : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <Crosshair className="w-3 h-3" />
                    <span className="hidden xl:inline">Inspect</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={activeTool === 'measure-preview'}
                    data-testid="atelier-measure-mode-btn"
                    onClick={() =>
                      onSetTool(activeTool === 'measure-preview' ? 'select' : 'measure-preview')
                    }
                    title="Measure Geometry (M)"
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      activeTool === 'measure-preview'
                        ? 'bg-amber-700 text-white'
                        : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <Ruler className="w-3 h-3" />
                    <span className="hidden xl:inline">Measure</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={activeTool === 'edit-contour'}
                    data-testid="atelier-edit-contour-mode-btn"
                    onClick={() =>
                      onSetTool(activeTool === 'edit-contour' ? 'select' : 'edit-contour')
                    }
                    title="Edit Contour Proposal (A)"
                    className={`h-6 px-1.5 rounded-xs text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      activeTool === 'edit-contour'
                        ? 'bg-indigo-700 text-white'
                        : hasProposalEdits
                          ? 'bg-indigo-50 text-indigo-900 border border-indigo-200'
                          : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <PenTool className="w-3 h-3" />
                    <span className="hidden xl:inline">Contour</span>
                  </button>
                </div>
              )}

              {/* Measure Submode Pills when Measure is active */}
              {activeTool === 'measure-preview' && (
                <div
                  role="group"
                  aria-label="Measurement target mode"
                  data-testid="atelier-measure-submode-group"
                  className="inline-flex items-center bg-amber-50 border border-amber-200 rounded-xs p-0.5 shrink-0"
                >
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'pair-distance', label: 'A→B' },
                      { id: 'single-feature', label: 'Feature' }
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={measureSubMode === opt.id}
                      data-testid={`atelier-measure-submode-${opt.id}`}
                      onClick={() => onChangeMeasureSubMode(opt.id)}
                      className={`px-1.5 py-0.5 rounded-xs text-[10px] font-medium cursor-pointer ${
                        measureSubMode === opt.id
                          ? 'bg-amber-700 text-white'
                          : 'text-neutral-700 hover:text-neutral-950'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Proposal Compare toggle when Edit Contour or edits active */}
              {(activeTool === 'edit-contour' || hasProposalEdits) && onToggleCompareOriginal && (
                <div className="inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-pressed={compareOriginalGeometry}
                    onClick={onToggleCompareOriginal}
                    className={`h-6 px-1.5 rounded-xs border text-[10px] font-medium cursor-pointer ${
                      compareOriginalGeometry
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-50'
                    }`}
                  >
                    {compareOriginalGeometry ? 'Comparing Baseline' : 'Compare Baseline'}
                  </button>
                  {isProposalStale && (
                    <span
                      data-testid="atelier-stale-proposal-pill"
                      className="px-1.5 py-0.5 rounded-xs border border-amber-400 bg-amber-100 text-amber-950 font-mono text-[9px] font-semibold"
                    >
                      Stale
                    </span>
                  )}
                </div>
              )}

              {/* Snap + Interval */}
              <div className="inline-flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-pressed={snapEnabled}
                  data-testid="atelier-snap-toggle"
                  onClick={onToggleSnap}
                  title="Toggle centimeter snapping (hold Alt to bypass)"
                  className={`h-6 px-1.5 rounded-xs border text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                    snapEnabled
                      ? 'bg-neutral-900 text-white border-neutral-900'
                      : 'bg-white text-neutral-500 border-neutral-300'
                  }`}
                >
                  <Magnet className="w-3 h-3" />
                  <span className="hidden md:inline">Snap</span>
                </button>
                <select
                  aria-label="Snap grid interval in centimeters"
                  data-testid="atelier-snap-interval"
                  value={snapIntervalCm}
                  disabled={!snapEnabled}
                  onChange={e => onChangeSnapInterval(Number(e.target.value))}
                  className="h-6 px-1 bg-white border border-neutral-300 rounded-xs text-[10px] font-mono text-neutral-800 cursor-pointer disabled:opacity-50"
                >
                  {SNAP_INTERVAL_OPTIONS_CM.map(v => (
                    <option key={v} value={v}>
                      {v} cm
                    </option>
                  ))}
                </select>
              </div>

              {/* Multi-selection Group/Ungroup */}
              {selectedPieceCount >= 2 && onGroupSelected && (
                <button
                  type="button"
                  onClick={onGroupSelected}
                  data-testid="atelier-group-btn"
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <FolderPlus className="w-3 h-3" />
                  <span>Group</span>
                </button>
              )}
              {hasGroupedInSelection && onUngroupSelected && (
                <button
                  type="button"
                  onClick={onUngroupSelected}
                  data-testid="atelier-ungroup-btn"
                  className="h-6 px-1.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Ungroup className="w-3 h-3" />
                  <span>Ungroup</span>
                </button>
              )}

              {/* Compact Bodice Dart / Sleeve controls for bodice specs */}
              {garmentCategory === 'bodice' && (
                bodiceControlsSlot ?? (
                  <div className="hidden xl:inline-flex items-center gap-1 border-l border-neutral-200 pl-1.5 shrink-0">
                    <select
                      aria-label="Bodice Dart Style"
                      data-testid="bodice-dart-select"
                      value={bodiceDartStyle}
                      onChange={e => onChangeBodiceDartStyle(e.target.value as BodiceDartStyle)}
                      className="h-6 px-1 bg-white border border-neutral-300 rounded-xs text-[10px] text-neutral-900 cursor-pointer"
                    >
                      <option value="waist">Waist Dart</option>
                      <option value="side-bust">Side Bust</option>
                      <option value="shoulder">Shoulder Dart</option>
                      <option value="french">French Dart</option>
                      <option value="waist-and-side">Waist + Side</option>
                    </select>
                    <select
                      aria-label="Sleeve Ease Strategy"
                      data-testid="sleeve-ease-select"
                      value={sleeveEaseStrategy}
                      onChange={e => onChangeSleeveEaseStrategy(e.target.value as SleeveEaseStrategy)}
                      className="h-6 px-1 bg-white border border-neutral-300 rounded-xs text-[10px] text-neutral-900 cursor-pointer"
                    >
                      <option value="tailored">Tailored Cap</option>
                      <option value="classic">Classic Cap</option>
                      <option value="fitted">Fitted Cap</option>
                      <option value="flat">Flat Cap</option>
                    </select>
                  </div>
                )
              )}

              {overlapCount > 0 && (
                <span
                  data-testid="subbar-overlap-advisory"
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-xs shrink-0"
                >
                  <AlertTriangle className="w-3 h-3" />
                  {overlapCount}
                </span>
              )}
            </>
          )}

          {effectiveViewMode === 'assembly' && (
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onChangeAssemblyScenario('active-draft')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                  assemblyScenario === 'active-draft'
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-600 border-neutral-300'
                }`}
              >
                Active Draft
              </button>
              <button
                type="button"
                onClick={() => onChangeAssemblyScenario('incompatible-xs-flat')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                  assemblyScenario === 'incompatible-xs-flat'
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white text-neutral-600 border-neutral-300'
                }`}
              >
                Mismatch (XS Flat)
              </button>
            </div>
          )}

          {effectiveViewMode === 'fit' && (
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onChangeSelectedPrototypeId('PROTO-BOD-2026-M-01')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                  selectedPrototypeId === 'PROTO-BOD-2026-M-01'
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-600 border-neutral-300'
                }`}
              >
                Conforming Fixture
              </button>
              <button
                type="button"
                onClick={() => onChangeSelectedPrototypeId('PROTO-BOD-2026-M-02')}
                className={`h-6 px-2 rounded-xs border text-[10px] font-medium cursor-pointer ${
                  selectedPrototypeId !== 'PROTO-BOD-2026-M-01'
                    ? 'bg-amber-700 text-white border-amber-700'
                    : 'bg-white text-neutral-600 border-neutral-300'
                }`}
              >
                Discrepant Fixture
              </button>
            </div>
          )}

          <span className="w-px h-4 bg-neutral-200 shrink-0" aria-hidden="true" />

          {/* Direct 3D Simulation Handoff */}
          <button
            type="button"
            data-testid="cad-mode-simulation"
            onClick={onOpenSimulation3D}
            title="Open Dedicated 3D Simulation Environment (Cmd/Ctrl+3)"
            className="h-6 px-2 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Box className="w-3 h-3" />
            <span>3D Sim</span>
          </button>
        </div>
      </div>
    );
  }
);

PatternFloatingToolBar.displayName = 'PatternFloatingToolBar';
