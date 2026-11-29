/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  CheckCircle2,
  FileCheck2,
  Scissors,
  ShieldAlert
} from 'lucide-react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { useOptionalPatternProposalSummary } from '../pattern-workspace/PatternProposalSummaryContext';
import { useOptionalWorkspaceIntelligence } from '../pattern-workspace/WorkspaceIntelligenceContext';

/**
 * NP2-W4 Active Production Inspector Panel.
 * Surfaces fail-closed release gates, WP-C4 manufacturing advisory SA disclosures,
 * stale/drift alerts, and cross-environment traceability links without mutating canonical M05.
 */
export const ProductionInspectorSection: React.FC = React.memo(() => {
  const { currentSpec, activeSize, workspaceBundle } = useProjectWorkspace();
  const { setEnvironment, openDockTab } = useViewportInteraction();
  const proposalSummary = useOptionalPatternProposalSummary();
  const intelligence = useOptionalWorkspaceIntelligence();

  const exportGate = workspaceBundle.exportValidation;
  const advisory = intelligence?.manufacturingAdvisoryReport ?? null;
  const drift = proposalSummary?.driftReport ?? null;

  return (
    <div data-testid="inspector-production-workbench" className="space-y-4">
      {/* 1. Release Posture */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-neutral-500 tracking-wide">
            Release Readiness
          </span>
          <span
            data-testid="prod-inspector-gate-badge"
            className={`px-1.5 py-0.5 rounded-xs font-mono text-[10px] font-semibold border ${
              exportGate.isExportPermitted
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            {exportGate.isExportPermitted ? 'DRAFT PERMITTED' : 'FAIL-CLOSED'}
          </span>
        </div>

        <div className="p-2.5 rounded-xs border border-amber-200 bg-amber-50 text-[11px] text-amber-950 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>Industrial Governance Posture</span>
          </div>
          <p className="text-[10px] leading-relaxed opacity-90">
            M00: NOT ACCEPTED · Gate Auth-2/3/4: CLOSED · AC-09: PENDING · isProductionReady: false.
          </p>
        </div>

        {!exportGate.isExportPermitted && (
          <div
            data-testid="prod-inspector-blocker-card"
            className="p-2.5 rounded-xs border border-rose-200 bg-rose-50 text-[11px] text-rose-950 space-y-1"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
              <span>Export Gate Blocked</span>
            </div>
            <p className="text-[10px] font-mono leading-snug">
              {exportGate.rejectionCode ?? 'EXPORT_BLOCKED'}
            </p>
            <p className="text-[10px] leading-relaxed">
              {exportGate.rejectionReason}
            </p>
          </div>
        )}
      </section>

      {/* 2. Garment & Specification Summary */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <span className="text-[11px] font-semibold text-neutral-500 tracking-wide block">
          Active Production Target
        </span>
        <dl className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <dt className="text-neutral-500">Style</dt>
            <dd className="text-neutral-900 font-medium truncate">{currentSpec.name}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Active Size</dt>
            <dd className="font-mono text-neutral-900 font-medium">{String(activeSize).toUpperCase()}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Pieces</dt>
            <dd className="font-mono tabular-nums text-neutral-900 font-medium">
              {workspaceBundle.pieces.length}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">2D Validation</dt>
            <dd className="font-medium flex items-center gap-1 text-neutral-900">
              {workspaceBundle.draftValidation.isValid ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-3 h-3 text-rose-600" />
              )}
              {workspaceBundle.draftValidation.passedCount}/{workspaceBundle.draftValidation.checks.length}
            </dd>
          </div>
        </dl>
      </section>

      {/* 3. Manufacturing Advisory & SA Disclosures (WP-C4) */}
      <section className="pt-3 border-t border-neutral-100 space-y-2">
        <span className="text-[11px] font-semibold text-neutral-500 tracking-wide block">
          Manufacturing Advisory Summary
        </span>
        {advisory ? (
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between px-2 py-1 rounded-xs bg-neutral-50 border border-neutral-200">
              <span className="text-neutral-600">Process Stages</span>
              <span className="font-mono font-semibold text-neutral-900">
                {advisory.stages.length}
              </span>
            </div>
            <div className="flex items-center justify-between px-2 py-1 rounded-xs bg-neutral-50 border border-neutral-200">
              <span className="text-neutral-600">SA Conflicts</span>
              <span
                className={`font-mono font-semibold ${
                  advisory.totalAllowanceConflictCount > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {advisory.totalAllowanceConflictCount}
              </span>
            </div>
            <div className="flex items-center justify-between px-2 py-1 rounded-xs bg-neutral-50 border border-neutral-200">
              <span className="text-neutral-600">User SA Overrides</span>
              <span className="font-mono font-semibold text-neutral-900">
                {advisory.allowanceDeltas.reduce((acc, d) => acc + d.segmentOverrideCount, 0)}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-neutral-500">
            Advisory report active inside Production Overview.
          </p>
        )}
      </section>

      {/* 4. Revision Drift & Stale Proposal Disclosure */}
      {proposalSummary && proposalSummary.summary.driftStatus !== 'aligned' && (
        <section className="pt-3 border-t border-neutral-100 space-y-1.5">
          <div className="p-2 rounded-xs bg-amber-50 border border-amber-300 text-[11px] text-amber-950 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Upstream Drift Detected</span>
            </div>
            <p className="text-[10px] leading-relaxed">
              {drift?.summaryMessage ?? 'Active Pattern Atelier proposal diverges from the current specification or measurements.'}
            </p>
          </div>
        </section>
      )}

      {/* 5. Traceability Quick Navigation */}
      <section className="pt-3 border-t border-neutral-100 space-y-1.5">
        <span className="text-[11px] font-semibold text-neutral-500 tracking-wide block">
          Cross-Environment Traceability
        </span>
        <button
          type="button"
          onClick={() => setEnvironment('pattern-atelier')}
          className="w-full h-7 px-2.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[11px] font-medium flex items-center justify-between cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Scissors className="w-3.5 h-3.5 text-neutral-500" />
            Review 2D Pattern Atelier
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400" />
        </button>
        <button
          type="button"
          onClick={() => setEnvironment('simulation-3d')}
          className="w-full h-7 px-2.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[11px] font-medium flex items-center justify-between cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 text-neutral-500" />
            Inspect 3D Drape &amp; AC-09
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400" />
        </button>
        <button
          type="button"
          onClick={() => openDockTab('engineering')}
          className="w-full h-7 px-2.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-800 text-[11px] font-medium flex items-center justify-between cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5 text-neutral-500" />
            Open Engineering Governance
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400" />
        </button>
      </section>
    </div>
  );
});

ProductionInspectorSection.displayName = 'ProductionInspectorSection';
