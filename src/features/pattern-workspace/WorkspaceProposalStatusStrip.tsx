/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileJson2,
  Layers
} from 'lucide-react';
import type {
  CrossEnvProposalSummary,
  WorkspaceRevisionDriftReport
} from './contracts/wp-b-shared-contracts';

export interface WorkspaceProposalStatusStripProps {
  readonly summary: CrossEnvProposalSummary | null;
  readonly driftReport: WorkspaceRevisionDriftReport | null;
  readonly isCurrentEnvironmentPatternAtelier: boolean;
  readonly onOpenPayloadV3Drawer: () => void;
  readonly onJumpToPatternAtelier?: () => void;
}

export const WorkspaceProposalStatusStrip: React.FC<WorkspaceProposalStatusStripProps> = ({
  summary,
  driftReport,
  isCurrentEnvironmentPatternAtelier,
  onOpenPayloadV3Drawer,
  onJumpToPatternAtelier
}) => {
  if (!summary) return null;

  const isDrifted = summary.driftStatus !== 'aligned';
  const isCategoryMismatch = summary.driftStatus === 'category-mismatch-reconciliation-required';
  const hasProposal = summary.hasActiveProposal;

  // Compact unobtrusive bar when aligned with no active proposal; prominent advisory bar when proposal or drift exists
  if (!hasProposal && !isDrifted) {
    return (
      <div
        data-testid="wpb5-workspace-proposal-strip"
        data-drift-status={summary.driftStatus}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-3 py-1 text-[11px] text-stone-600"
      >
        <div className="flex flex-wrap items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span className="font-medium text-stone-800">
            Baseline Aligned ({summary.activeGarmentCategory.toUpperCase()} · Size {summary.activeSizeLabel})
          </span>
          <span className="hidden text-stone-400 sm:inline">|</span>
          <span className="hidden text-[10px] text-stone-500 sm:inline">
            No unverified Pattern Atelier proposals active · Advisory bridge ready
          </span>
        </div>

        <button
          type="button"
          data-testid="wpb5-open-payload-v3-btn"
          onClick={onOpenPayloadV3Drawer}
          className="flex items-center gap-1 border border-stone-300 bg-white px-2 py-0.5 text-[10px] font-medium text-stone-700 hover:border-stone-500 hover:text-stone-900"
        >
          <FileJson2 className="h-3 w-3" />
          <span>Payload v3 Audit</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="wpb5-workspace-proposal-strip"
      data-drift-status={summary.driftStatus}
      className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${
        isCategoryMismatch
          ? 'border-rose-300 bg-rose-50 text-rose-950'
          : isDrifted
            ? 'border-amber-300 bg-amber-50 text-amber-950'
            : 'border-indigo-200 bg-indigo-50/80 text-indigo-950'
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {isDrifted ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
        ) : (
          <Layers className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
        )}

        <span className="font-semibold uppercase tracking-wider text-[10px]">
          {isCategoryMismatch
            ? 'Category Drift — Proposal Reconciliation Required'
            : isDrifted
              ? 'Source Changed — Pattern Proposal Stale'
              : 'Unverified Pattern Proposal Active'}
        </span>

        <span className="font-mono text-[10px] opacity-90">
          {summary.editedPieceCodes.length > 0
            ? `Pieces: ${summary.editedPieceCodes.join(', ')}`
            : `${summary.totalActiveOps} op(s)`}
          {summary.cutContourPotentiallyStalePieceIds.length > 0
            ? ` · ${summary.cutContourPotentiallyStalePieceIds.length} cut stale`
            : ''}
          {driftReport && driftReport.changedDimensions.length > 0
            ? ` · Changed: ${driftReport.changedDimensions.map(d => d.label).join(', ')}`
            : ''}
        </span>

        <span className="hidden border border-current/25 bg-white/70 px-1.5 py-0.5 font-mono text-[9px] uppercase md:inline">
          READ-ONLY LOCAL · NOT SUBMITTED
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-testid="wpb5-open-payload-v3-btn"
          onClick={onOpenPayloadV3Drawer}
          className="flex items-center gap-1 border border-stone-800 bg-stone-900 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-stone-800"
        >
          <FileJson2 className="h-3 w-3" />
          <span>Inspect Payload v3</span>
        </button>

        {!isCurrentEnvironmentPatternAtelier && onJumpToPatternAtelier && (
          <button
            type="button"
            data-testid="wpb5-jump-pattern-atelier-btn"
            onClick={onJumpToPatternAtelier}
            className="flex items-center gap-1 border border-stone-400 bg-white px-2 py-0.5 text-[10px] font-medium text-stone-900 hover:bg-stone-100"
          >
            <span>Pattern Atelier</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
};
