/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Layers, SlidersHorizontal } from 'lucide-react';
import type { PatternCadLayerVisibility } from './PatternAtelierViewContext';

export interface PatternLayerVisibilityPopoverProps {
  readonly layerVisibility: PatternCadLayerVisibility;
  readonly toggleLayerVisibility: (key: keyof PatternCadLayerVisibility) => void;
  readonly showDiagnosticsOverlay: boolean;
  readonly toggleDiagnosticsOverlay: () => void;
  readonly diagnosticCount: number;
  readonly hasBlockingDiagnostics: boolean;
}

const CORE_LAYER_ITEMS: ReadonlyArray<{
  key: keyof PatternCadLayerVisibility;
  label: string;
}> = [
  { key: 'showSeamAllowance', label: 'Cut Line (SA)' },
  { key: 'showSewLines', label: 'Sew / Stitch Line' },
  { key: 'showGrainline', label: 'Grainline' },
  { key: 'showNotches', label: 'Notches' },
  { key: 'showDarts', label: 'Darts' },
  { key: 'showDimensions', label: 'Dimensions' },
  { key: 'showConstructions', label: 'Constructions' },
  { key: 'showInternalLines', label: 'Internal Lines' },
  { key: 'showSeamWalkOverlay', label: 'Seam Walk' },
  { key: 'showAllowanceRuleBadges', label: 'SA Rule Badges' },
  { key: 'showProductionAnnotations', label: 'Prod Notes' }
];

/**
 * NP2-W2 — Independent Layer & Display Visibility Popover (Shift+L).
 *
 * Replaces permanent display-toggle rows in the top subbar with a compact top-right
 * floating button + popover, including named presets and spatial diagnostics toggle.
 */
export const PatternLayerVisibilityPopover: React.FC<PatternLayerVisibilityPopoverProps> =
  React.memo(
    ({
      layerVisibility,
      toggleLayerVisibility,
      showDiagnosticsOverlay,
      toggleDiagnosticsOverlay,
      diagnosticCount,
      hasBlockingDiagnostics
    }) => {
      const [open, setOpen] = useState(false);
      const containerRef = useRef<HTMLDivElement | null>(null);

      // Shift+L toggles popover cleanly (when not typing in an input)
      useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
          if (typeof e.key !== 'string') return;
          const target = e.target as HTMLElement | null;
          const isInput =
            target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement ||
            Boolean(target?.isContentEditable);
          if (e.key === 'Escape' && open) {
            setOpen(false);
            return;
          }
          if (!isInput && !e.metaKey && !e.ctrlKey && !e.altKey && e.shiftKey && e.key.toLowerCase() === 'l') {
            e.preventDefault();
            setOpen(prev => !prev);
          }
        };
        const onMouseDown = (e: MouseEvent) => {
          if (open && containerRef.current && !containerRef.current.contains(e.target as Node)) {
            setOpen(false);
          }
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('mousedown', onMouseDown);
        return () => {
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('mousedown', onMouseDown);
        };
      }, [open]);

      const applyPreset = (preset: 'clean' | 'qa' | 'cut') => {
        const desired: Record<keyof PatternCadLayerVisibility, boolean> =
          preset === 'clean'
            ? {
                showSeamAllowance: true,
                showSewLines: true,
                showGrainline: true,
                showNotches: true,
                showDarts: true,
                showDimensions: false,
                showConstructions: false,
                showInternalLines: true,
                showSeamWalkOverlay: false,
                showAllowanceRuleBadges: false,
                showProductionAnnotations: false
              }
            : preset === 'qa'
              ? {
                  showSeamAllowance: true,
                  showSewLines: true,
                  showGrainline: true,
                  showNotches: true,
                  showDarts: true,
                  showDimensions: true,
                  showConstructions: true,
                  showInternalLines: true,
                  showSeamWalkOverlay: true,
                  showAllowanceRuleBadges: true,
                  showProductionAnnotations: true
                }
              : {
                  showSeamAllowance: true,
                  showSewLines: false,
                  showGrainline: true,
                  showNotches: true,
                  showDarts: false,
                  showDimensions: false,
                  showConstructions: false,
                  showInternalLines: false,
                  showSeamWalkOverlay: false,
                  showAllowanceRuleBadges: false,
                  showProductionAnnotations: true
                };

        for (const key of Object.keys(desired) as Array<keyof PatternCadLayerVisibility>) {
          if (Boolean(layerVisibility[key]) !== desired[key]) {
            toggleLayerVisibility(key);
          }
        }
      };

      return (
        <div ref={containerRef} className="absolute top-7 right-2.5 z-20 flex items-center gap-1">
          {/* Quick Spatial Diagnostics Pill */}
          <button
            type="button"
            aria-pressed={showDiagnosticsOverlay}
            data-testid="atelier-diagnostics-toggle"
            onClick={toggleDiagnosticsOverlay}
            title="Toggle Spatial Diagnostics Overlay"
            className={`h-8 px-2 rounded-md border shadow-sm text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer transition-colors ${
              showDiagnosticsOverlay
                ? diagnosticCount > 0
                  ? hasBlockingDiagnostics
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-amber-700 text-white border-amber-700'
                  : 'bg-neutral-900 text-white border-neutral-900'
                : 'bg-white/95 text-neutral-600 border-neutral-300 hover:text-neutral-900'
            }`}
          >
            <span>Diag</span>
            {diagnosticCount > 0 && (
              <span data-testid="atelier-diagnostics-count" className="font-bold">
                ({diagnosticCount})
              </span>
            )}
          </button>

          {/* Layers Popover Trigger */}
          <button
            type="button"
            aria-expanded={open}
            data-testid="pattern-layer-popover-btn"
            onClick={() => setOpen(prev => !prev)}
            title="Display Layers & Presets (Shift+L)"
            className={`h-8 px-2.5 rounded-md border shadow-sm text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              open
                ? 'bg-neutral-900 text-white border-neutral-900'
                : 'bg-white/95 text-neutral-800 border-neutral-300 hover:bg-neutral-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Display</span>
            <kbd className="hidden md:inline text-[9px] font-mono opacity-65">⇧L</kbd>
          </button>

          {/* Popover Surface */}
          {open && (
            <div
              role="dialog"
              aria-label="Drafting Display Layers"
              data-testid="pattern-layer-popover"
              className="absolute top-full right-0 mt-1.5 w-64 bg-white border border-neutral-300 rounded-md shadow-xl p-2.5 space-y-2.5 text-[11px]"
            >
              <div className="flex items-center justify-between border-b border-neutral-200 pb-1.5">
                <span className="font-semibold text-neutral-900 inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  Display Visibility
                </span>
                <span className="text-[10px] font-mono text-neutral-500">⇧L</span>
              </div>

              {/* Named Display Presets */}
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => applyPreset('clean')}
                  className="px-1.5 py-1 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-[10px] font-medium text-neutral-800 cursor-pointer"
                >
                  Drafting
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('qa')}
                  className="px-1.5 py-1 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-[10px] font-medium text-neutral-800 cursor-pointer"
                >
                  Full QA
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('cut')}
                  className="px-1.5 py-1 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-[10px] font-medium text-neutral-800 cursor-pointer"
                >
                  Cut Sheet
                </button>
              </div>

              {/* Layer Toggle Grid */}
              <div className="grid grid-cols-2 gap-1">
                {CORE_LAYER_ITEMS.map(item => {
                  const active = Boolean(layerVisibility[item.key]);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={active}
                      data-testid={`layer-toggle-${item.key}`}
                      onClick={() => toggleLayerVisibility(item.key)}
                      className={`px-2 py-1 rounded-xs border text-[10px] flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                        active
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {active ? (
                        <Eye className="w-2.5 h-2.5 shrink-0" />
                      ) : (
                        <EyeOff className="w-2.5 h-2.5 shrink-0 opacity-50" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      );
    }
  );

PatternLayerVisibilityPopover.displayName = 'PatternLayerVisibilityPopover';
