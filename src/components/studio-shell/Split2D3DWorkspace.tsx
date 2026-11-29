/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Columns2, X } from 'lucide-react';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';

export interface Split2D3DWorkspaceProps {
  readonly renderPatternAtelier: () => React.ReactNode;
  readonly renderSimulation3D: (options: { readonly compactSplitMode: boolean }) => React.ReactNode;
}

/**
 * NP2-W5 First-Class 2D | 3D Split Workspace (D-NP2-1).
 * Mounts Pattern Atelier (left) and 3D Simulation (right) side-by-side sharing
 * unified ViewportInteractionContext selection while preserving independent histories.
 */
export const Split2D3DWorkspace: React.FC<Split2D3DWorkspaceProps> = React.memo(
  ({ renderPatternAtelier, renderSimulation3D }) => {
    const { setSplitView2d3d, setEnvironment } = useViewportInteraction();

    return (
      <div
        data-testid="split-2d-3d-workspace"
        className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
      >
        {/* Slim 28px Split Coordination Header */}
        <div className="h-7 px-3 bg-[#ECEAE4] border-b border-neutral-300 flex items-center justify-between gap-2 shrink-0 text-[10px]">
          <div className="flex items-center gap-2 font-medium text-neutral-700 min-w-0">
            <Columns2 className="w-3.5 h-3.5 text-neutral-800 shrink-0" />
            <span className="truncate">
              Synchronized 2D Pattern Atelier | 3D Advisory Drape Split
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSplitView2d3d(false);
                setEnvironment('pattern-atelier');
              }}
              className="px-1.5 py-0.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 cursor-pointer"
            >
              2D Only
            </button>
            <button
              type="button"
              onClick={() => {
                setSplitView2d3d(false);
                setEnvironment('simulation-3d');
              }}
              className="px-1.5 py-0.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 cursor-pointer"
            >
              3D Only
            </button>
            <button
              type="button"
              data-testid="exit-split-2d-3d-btn"
              onClick={() => setSplitView2d3d(false)}
              aria-label="Exit 2D/3D split view"
              className="p-0.5 rounded-xs text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 50/50 Side-by-Side Stage (Stacks cleanly on narrow viewports < 768px) */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <div
            data-testid="split-pane-2d"
            className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden border-b md:border-b-0 md:border-r border-neutral-300"
          >
            {renderPatternAtelier()}
          </div>
          <div
            data-testid="split-pane-3d"
            className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
          >
            {renderSimulation3D({ compactSplitMode: true })}
          </div>
        </div>
      </div>
    );
  }
);

Split2D3DWorkspace.displayName = 'Split2D3DWorkspace';
