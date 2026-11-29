/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AlertTriangle, FileJson, ArrowRight, X } from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { useOptionalPatternProposalSummary } from '../../features/pattern-workspace/PatternProposalSummaryContext';

/**
 * NP2-W0 Conditional Alert Strip (~28px).
 *
 * Strictly zero-height (returns `null`) when the workspace is nominal/aligned,
 * eliminating redundant always-on status strips above the canvas.
 * Appears ONLY when genuine revision drift, stale production package,
 * invalid draft geometry, or active cross-environment unverified proposals need disclosure.
 */
export const WorkspaceAlertBanner: React.FC = React.memo(() => {
  const { workspaceBundle, isPackageStale } = useProjectWorkspace();
  const { canonicalEnvironment, setEnvironment, openDockTab } = useViewportInteraction();
  const proposalSummary = useOptionalPatternProposalSummary();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const driftReport = proposalSummary?.driftReport;
  const summary = proposalSummary?.summary;

  let alertKey: string | null = null;
  let tone: 'amber' | 'rose' = 'amber';
  let message = '';
  let primaryActionLabel: string | null = null;
  let onPrimaryAction: (() => void) | null = null;
  let secondaryActionLabel: string | null = null;
  let onSecondaryAction: (() => void) | null = null;

  if (driftReport && driftReport.status !== 'aligned') {
    alertKey = `drift:${driftReport.currentContext.specificationVersion}:${driftReport.currentContext.measurementRevisionKey}`;
    tone = 'amber';
    message = `Revision Drift Detected (${driftReport.changedDimensions.length}): ${driftReport.summaryMessage}`;
    primaryActionLabel = 'Inspect Payload v3';
    onPrimaryAction = () => proposalSummary?.openPayloadV3Drawer();
    secondaryActionLabel = 'Open Atelier';
    onSecondaryAction = () => setEnvironment('pattern-atelier');
  } else if (workspaceBundle.isCadSupported && !workspaceBundle.draftValidation.isValid) {
    const failCount = workspaceBundle.draftValidation.failureCount;
    alertKey = `draft-invalid:${failCount}`;
    tone = 'rose';
    message = `Draft Geometry Validation Needs Review (${failCount} failure${failCount === 1 ? '' : 's'}) — Export remains fail-closed.`;
    primaryActionLabel = 'Engineering Health';
    onPrimaryAction = () => openDockTab('engineering');
  } else if (
    workspaceBundle.isCadSupported &&
    isPackageStale &&
    canonicalEnvironment === 'production'
  ) {
    alertKey = `stale-pkg:${workspaceBundle.liveSnapshot?.revisionId ?? 'stale'}`;
    tone = 'amber';
    message = 'Production package snapshot is stale relative to active drafting revision.';
    primaryActionLabel = 'Engineering Health';
    onPrimaryAction = () => openDockTab('engineering');
  } else if (
    summary &&
    summary.hasActiveProposal &&
    canonicalEnvironment !== 'pattern-atelier'
  ) {
    alertKey = `proposal-active:${summary.summaryRevisionKey}`;
    tone = 'amber';
    message = `Active Unverified Proposal (${summary.editedPieceCodes.length} piece${summary.editedPieceCodes.length === 1 ? '' : 's'}, ${summary.totalActiveOps} op${summary.totalActiveOps === 1 ? '' : 's'}) — Baseline C0 geometry remains authoritative.`;
    primaryActionLabel = 'Payload v3';
    onPrimaryAction = () => proposalSummary?.openPayloadV3Drawer();
    secondaryActionLabel = 'Return to Atelier';
    onSecondaryAction = () => setEnvironment('pattern-atelier');
  }

  if (!alertKey || dismissedKey === alertKey) {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="workspace-alert-banner"
      className={`h-7 px-3 border-b flex items-center justify-between gap-2 text-[11px] shrink-0 ${
        tone === 'rose'
          ? 'bg-rose-50 border-rose-200 text-rose-950'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <AlertTriangle
          className={`w-3.5 h-3.5 shrink-0 ${
            tone === 'rose' ? 'text-rose-600' : 'text-amber-600'
          }`}
        />
        <span className="truncate font-medium" title={message}>
          {message}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {primaryActionLabel && onPrimaryAction && (
          <button
            type="button"
            onClick={onPrimaryAction}
            className="h-5 px-2 rounded-xs bg-white/90 border border-current/25 text-[10px] font-medium hover:bg-white inline-flex items-center gap-1 cursor-pointer"
          >
            <FileJson className="w-3 h-3" />
            <span>{primaryActionLabel}</span>
          </button>
        )}
        {secondaryActionLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            className="h-5 px-2 rounded-xs bg-neutral-900 text-white text-[10px] font-medium hover:bg-neutral-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{secondaryActionLabel}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissedKey(alertKey)}
          aria-label="Dismiss workspace alert"
          className="p-0.5 rounded-xs hover:bg-black/5 cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
});

WorkspaceAlertBanner.displayName = 'WorkspaceAlertBanner';
