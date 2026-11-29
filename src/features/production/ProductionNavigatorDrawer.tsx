/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ShieldCheck,
  Scissors,
  Layers,
  FileDown,
  GitBranch,
  AlertTriangle,
  X
} from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { useOptionalPatternProposalSummary } from '../pattern-workspace/PatternProposalSummaryContext';

export type ProductionSectionId =
  | 'overview-gates'
  | 'preflight-advisory'
  | 'pieces-bom'
  | 'export-package'
  | 'assembly-trace';

export interface ProductionNavigatorDrawerProps {
  readonly activeSection: ProductionSectionId;
  readonly onSelectSection: (section: ProductionSectionId) => void;
}

const NAV_SECTIONS: ReadonlyArray<{
  readonly id: ProductionSectionId;
  readonly label: string;
  readonly description: string;
  readonly icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overview-gates',
    label: 'Overview & Release Gates',
    description: 'Export gate status & lifecycle state',
    icon: ShieldCheck
  },
  {
    id: 'preflight-advisory',
    label: 'Preflight & SA Advisory',
    description: 'WP-B3 / WP-C4 read-only disclosures',
    icon: AlertTriangle
  },
  {
    id: 'pieces-bom',
    label: 'Pieces, BOM & Dimensions',
    description: 'Cut registry, fabric yield & POMs',
    icon: Layers
  },
  {
    id: 'export-package',
    label: 'M05 Package & DXF Gates',
    description: 'Authoritative package & export controls',
    icon: FileDown
  },
  {
    id: 'assembly-trace',
    label: 'Assembly & Traceability',
    description: 'Seam pairing & cross-env lineage',
    icon: GitBranch
  }
];

export const ProductionNavigatorDrawer: React.FC<ProductionNavigatorDrawerProps> = React.memo(
  ({ activeSection, onSelectSection }) => {
    const { workspaceBundle } = useProjectWorkspace();
    const {
      layersPanelOpen,
      setLayersPanelOpen,
      responsivePolicy,
      selectEntity,
      selectedPieceId
    } = useViewportInteraction();
    const proposalSummary = useOptionalPatternProposalSummary();

    if (!layersPanelOpen) return null;

    const isSlideOver = responsivePolicy.organizerMode === 'slide-over';
    const widthPx = responsivePolicy.organizerWidthPx;
    const isBlocked = !workspaceBundle.exportValidation.isExportPermitted;

    return (
      <>
        {isSlideOver && (
          <div
            className="fixed inset-0 bg-neutral-950/30 z-20"
            onClick={() => setLayersPanelOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside
          aria-label="Production Workbench Navigator"
          data-testid="production-navigator-drawer"
          style={{ width: `${widthPx}px` }}
          className={
            isSlideOver
              ? 'fixed left-11 top-11 bottom-[26px] z-30 shadow-2xl bg-white border-r border-neutral-200 flex flex-col overflow-hidden shrink-0'
              : 'h-full bg-white border-r border-neutral-200 flex flex-col overflow-hidden shrink-0'
          }
        >
          <div className="h-9 px-3 border-b border-neutral-200 bg-neutral-50 flex items-center justify-between shrink-0">
            <span className="text-[11px] font-semibold text-neutral-900 tracking-wide">
              Production Navigator
            </span>
            <button
              type="button"
              onClick={() => setLayersPanelOpen(false)}
              aria-label="Close production navigator"
              className="p-1 text-neutral-500 hover:text-neutral-900 rounded-xs hover:bg-neutral-200/70 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-4 text-xs">
            {/* Gate Summary Pill */}
            <div
              data-testid="production-nav-gate-summary"
              className={`p-2 rounded-xs border text-[11px] space-y-1 ${
                isBlocked
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-950'
              }`}
            >
              <div className="font-mono text-[10px] font-bold uppercase">
                {isBlocked ? 'Export Gate: Fail-Closed' : 'Local Draft Export Ready'}
              </div>
              <div className="text-[10px] opacity-85">
                M00: NOT ACCEPTED · isProductionReady: false
              </div>
              {proposalSummary?.summary.hasActiveProposal && (
                <div className="text-[10px] font-medium text-amber-900 pt-0.5 border-t border-amber-200/80">
                  {proposalSummary.summary.totalActiveOps} unverified Pattern Atelier proposal op(s) excluded from canonical M05.
                </div>
              )}
            </div>

            {/* Structured Workbench Sections */}
            <nav aria-label="Production Workbench Sections" className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 px-1 block">
                Workbench Sections
              </span>
              {NAV_SECTIONS.map(sec => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    data-testid={`prod-nav-${sec.id}`}
                    onClick={() => onSelectSection(sec.id)}
                    className={`w-full px-2 py-1.5 rounded-xs text-left flex items-start gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-neutral-900 text-white'
                        : 'text-neutral-800 hover:bg-neutral-100'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        active ? 'text-white' : 'text-neutral-500'
                      }`}
                    />
                    <span className="min-w-0">
                      <span className="block text-[11px] font-medium truncate">{sec.label}</span>
                      <span
                        className={`block text-[10px] truncate ${
                          active ? 'text-neutral-300' : 'text-neutral-500'
                        }`}
                      >
                        {sec.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Quick Pattern Piece Selection */}
            {workspaceBundle.pieces.length > 0 && (
              <section className="space-y-1 pt-2 border-t border-neutral-100">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 px-1 block">
                  Pattern Pieces ({workspaceBundle.pieces.length})
                </span>
                {workspaceBundle.pieces.map(piece => {
                  const isSel = selectedPieceId === piece.id;
                  return (
                    <button
                      key={piece.id}
                      type="button"
                      onClick={() =>
                        selectEntity({
                          kind: 'production-entity',
                          id: `prod-piece:${piece.id}`,
                          pieceId: piece.id,
                          label: `${piece.pieceCode} · ${piece.name}`,
                          artifactType: 'piece-sheet',
                          provenance: { authorityClass: 'production-advisory' }
                        })
                      }
                      className={`w-full px-2 py-1 rounded-xs flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-neutral-900 text-white'
                          : 'text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Scissors className="w-3 h-3 shrink-0 opacity-70" />
                        <span className="truncate text-[11px]">{piece.name}</span>
                      </span>
                      <span className="font-mono text-[10px] shrink-0 opacity-75">
                        {piece.pieceCode}
                      </span>
                    </button>
                  );
                })}
              </section>
            )}
          </div>
        </aside>
      </>
    );
  }
);

ProductionNavigatorDrawer.displayName = 'ProductionNavigatorDrawer';
