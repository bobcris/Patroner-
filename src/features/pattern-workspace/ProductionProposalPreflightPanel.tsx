/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileWarning,
  Info,
  Layers,
  ShieldAlert
} from 'lucide-react';
import type {
  ManufacturingPreflightReport,
  PieceManufacturingPreflightDiff
} from './contracts/wp-b-shared-contracts';

export interface ProductionProposalPreflightPanelProps {
  readonly report: ManufacturingPreflightReport;
  readonly onInspectPayloadV3?: () => void;
  readonly onNavigateToPatternAtelier?: () => void;
}

const PieceDiffRow: React.FC<{ readonly diff: PieceManufacturingPreflightDiff }> = ({ diff }) => {
  const [expanded, setExpanded] = useState(
    diff.cutContourPotentiallyStale || diff.proposedAllowanceComparisons.length > 0
  );

  const conflictTotal = diff.proposedAllowanceComparisons.reduce(
    (sum, item) => sum + item.conflictCount,
    0
  );

  const hasChanges =
    diff.sewContourEdited ||
    diff.proposedDefaultAllowanceCm !== null ||
    diff.proposedAllowanceComparisons.length > 0 ||
    diff.cornerOverrideCount > 0 ||
    diff.proposedNotchCount > 0 ||
    diff.proposedDrillCount > 0 ||
    diff.internalLineCount > 0 ||
    Boolean(
      diff.proposedAnnotationSummary.cutQuantityNote ||
        diff.proposedAnnotationSummary.fabricNote ||
        diff.proposedAnnotationSummary.interfacingNote ||
        diff.proposedAnnotationSummary.productionNotes ||
        diff.proposedAnnotationSummary.hasGrainlineOverride ||
        diff.proposedAnnotationSummary.onFoldDeclared !== null
    );

  return (
    <div
      data-testid={`wpb3-piece-diff-${diff.pieceCode}`}
      className="border border-stone-200 bg-white text-[11px]"
    >
      <button
        type="button"
        onClick={() => setExpanded(prev => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-stone-50"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          )}
          <span className="font-mono text-[10px] font-semibold text-stone-900">
            {diff.pieceCode}
          </span>
          <span className="truncate text-stone-700">{diff.pieceName}</span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 font-mono text-[10px]">
          {diff.cutContourPotentiallyStale && (
            <span className="border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-900">
              Cut Potentially Stale
            </span>
          )}
          {conflictTotal > 0 && (
            <span
              data-testid={`wpb3-piece-conflicts-${diff.pieceCode}`}
              className="border border-red-300 bg-red-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-red-900"
            >
              SA Rule Conflicts: {conflictTotal}
            </span>
          )}
          <span className="text-stone-500">
            WP-A4 Overrides: {diff.proposedAllowanceComparisons.length}
          </span>
          <span className="text-stone-500">
            Notches: {diff.baselineNotchCount}→{diff.baselineNotchCount + diff.proposedNotchCount}
          </span>
          {!hasChanges && conflictTotal === 0 && (
            <span className="text-[9px] uppercase text-stone-400">Baseline Match</span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-2 border-t border-stone-200 bg-stone-50/70 px-3 py-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2 font-mono text-[10px] tabular-nums sm:grid-cols-4">
            <div className="border border-stone-200 bg-white px-2 py-1">
              <div className="text-[9px] uppercase text-stone-500">Default SA</div>
              <div className="text-stone-900">
                {diff.baselineDefaultAllowanceCm !== null
                  ? `${diff.baselineDefaultAllowanceCm.toFixed(2)} cm`
                  : '—'}{' '}
                →{' '}
                {diff.proposedDefaultAllowanceCm !== null
                  ? `${diff.proposedDefaultAllowanceCm.toFixed(2)} cm`
                  : 'Baseline'}
              </div>
            </div>
            <div className="border border-stone-200 bg-white px-2 py-1">
              <div className="text-[9px] uppercase text-stone-500">Corner Overrides</div>
              <div className="text-stone-900">{diff.cornerOverrideCount}</div>
            </div>
            <div className="border border-stone-200 bg-white px-2 py-1">
              <div className="text-[9px] uppercase text-stone-500">Proposed Drills</div>
              <div className="text-stone-900">{diff.proposedDrillCount}</div>
            </div>
            <div className="border border-stone-200 bg-white px-2 py-1">
              <div className="text-[9px] uppercase text-stone-500">Internal Lines</div>
              <div className="text-stone-900">{diff.internalLineCount}</div>
            </div>
          </div>

          {diff.baselineSeamAllowanceRoles.length > 0 && (
            <div className="border border-stone-200 bg-white px-2.5 py-2 text-[10px]">
              <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-stone-500">
                Baseline Per-Edge SA Schedule ({diff.baselineSeamAllowanceRoles.length})
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[9.5px] text-stone-700">
                {diff.baselineSeamAllowanceRoles.map((entry, idx) => (
                  <span
                    key={`${entry.role}-${idx}`}
                    className="border border-stone-200 bg-stone-50 px-1.5 py-0.5"
                  >
                    {entry.role}: {entry.allowanceCm.toFixed(2)} cm
                  </span>
                ))}
              </div>
            </div>
          )}

          {diff.proposedAllowanceComparisons.length > 0 && (
            <div className="space-y-1">
              <div className="font-mono text-[9px] font-semibold uppercase tracking-wider text-indigo-900">
                WP-A4 Proposed SA Overrides (Unverified) ({diff.proposedAllowanceComparisons.length})
              </div>
              <div className="overflow-x-auto border border-stone-200 bg-white">
                <table className="w-full border-collapse text-left font-mono text-[10px] tabular-nums">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-100 text-[9px] uppercase text-stone-600">
                      <th className="px-2 py-1">Segment</th>
                      <th className="px-2 py-1">Role</th>
                      <th className="px-2 py-1">Baseline SA</th>
                      <th className="px-2 py-1">WP-A4 Override</th>
                      <th className="px-2 py-1">Delta</th>
                      <th className="px-2 py-1">Join / Conflicts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.proposedAllowanceComparisons.map(item => (
                      <tr key={item.ruleId} className="border-b border-stone-100 last:border-b-0">
                        <td className="px-2 py-1 text-stone-700">{item.segmentId}</td>
                        <td className="px-2 py-1 uppercase text-stone-700">{item.edgeRole}</td>
                        <td className="px-2 py-1 text-stone-600">
                          {item.baselineAllowanceCm !== null
                            ? `${item.baselineAllowanceCm.toFixed(2)} cm`
                            : '—'}
                        </td>
                        <td className="px-2 py-1 font-semibold text-stone-900">
                          {item.proposedAllowanceCm.toFixed(2)} cm
                        </td>
                        <td className="px-2 py-1 text-indigo-800">
                          {item.deltaCm !== null
                            ? `${item.deltaCm >= 0 ? '+' : ''}${item.deltaCm.toFixed(2)} cm`
                            : '—'}
                        </td>
                        <td className="px-2 py-1 uppercase text-stone-600">
                          <span>{item.cornerJoinStyle}</span>
                          {item.conflictCount > 0 && (
                            <span className="ml-1.5 border border-red-300 bg-red-50 px-1 py-0.5 text-[9px] font-semibold text-red-900">
                              SA Rule Conflicts: {item.conflictCount}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(diff.proposedAnnotationSummary.cutQuantityNote ||
            diff.proposedAnnotationSummary.fabricNote ||
            diff.proposedAnnotationSummary.interfacingNote ||
            diff.proposedAnnotationSummary.productionNotes ||
            diff.proposedAnnotationSummary.hasGrainlineOverride ||
            diff.proposedAnnotationSummary.onFoldDeclared !== null) && (
            <div className="border border-stone-200 bg-white p-2 text-[10px] text-stone-700">
              <div className="font-semibold uppercase tracking-wider text-[9px] text-stone-500">
                WP-A4 Proposed Production Annotations (Advisory Only)
              </div>
              <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                {diff.proposedAnnotationSummary.cutQuantityNote && (
                  <div>Cut Qty: {diff.proposedAnnotationSummary.cutQuantityNote}</div>
                )}
                {diff.proposedAnnotationSummary.onFoldDeclared !== null && (
                  <div>
                    On Fold: {diff.proposedAnnotationSummary.onFoldDeclared ? 'Yes' : 'No'}
                  </div>
                )}
                {diff.proposedAnnotationSummary.fabricNote && (
                  <div>Fabric: {diff.proposedAnnotationSummary.fabricNote}</div>
                )}
                {diff.proposedAnnotationSummary.interfacingNote && (
                  <div>Interfacing: {diff.proposedAnnotationSummary.interfacingNote}</div>
                )}
                {diff.proposedAnnotationSummary.hasGrainlineOverride && (
                  <div>Grainline Override: Declared (unverified proposal)</div>
                )}
                {diff.proposedAnnotationSummary.productionNotes && (
                  <div className="sm:col-span-2">
                    Notes: {diff.proposedAnnotationSummary.productionNotes}
                  </div>
                )}
              </div>
            </div>
          )}

          {diff.unresolvedNotes.length > 0 && (
            <div className="space-y-1 border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-950">
              {diff.unresolvedNotes.map((note, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-700" />
                  <span>{note}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ProductionProposalPreflightPanel: React.FC<ProductionProposalPreflightPanelProps> = ({
  report,
  onInspectPayloadV3,
  onNavigateToPatternAtelier
}) => {
  return (
    <section
      data-testid="wpb3-manufacturing-preflight-panel"
      className="space-y-3 border border-stone-300 bg-white p-4 text-stone-800"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-200 pb-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-900">
            <Layers className="h-4 w-4 text-indigo-700" />
            <span>WP-B3 Advisory Manufacturing Pre-Flight (Read-Only Diff)</span>
          </div>
          <p className="mt-1 text-[11px] text-stone-600">
            Compares active Pattern Atelier proposals (WP-A4 rules, notches, drills, sew-contour edits) against M05
            baseline metadata without modifying canonical DXF, BOM, or production sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="border border-stone-300 bg-stone-100 px-2 py-0.5 font-mono text-[10px] uppercase text-stone-800">
            isProductionReady: false
          </span>
          <span className="border border-stone-300 bg-stone-100 px-2 py-0.5 font-mono text-[10px] uppercase text-stone-800">
            cutOffsetSynthesizedInTs: false
          </span>
          {onInspectPayloadV3 && (
            <button
              type="button"
              onClick={onInspectPayloadV3}
              className="border border-stone-800 bg-stone-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-stone-800"
            >
              Inspect Payload v3
            </button>
          )}
          {onNavigateToPatternAtelier && (
            <button
              type="button"
              onClick={onNavigateToPatternAtelier}
              className="border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-50"
            >
              Open Pattern Atelier
            </button>
          )}
        </div>
      </div>

      {/* Mandatory Non-Synthesis & Export Gate Summary */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="border border-stone-200 bg-stone-50 p-2.5 text-[11px]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            Canonical M05 Artifacts
          </div>
          <div className="mt-1 font-mono text-xs font-semibold text-emerald-900">
            UNMODIFIED (DXF · BOM · SHEETS)
          </div>
          <div className="mt-0.5 text-[10px] text-stone-500">
            Baseline rev: {report.baselineRevisionId ?? 'Active session'}
          </div>
        </div>

        <div className="border border-stone-200 bg-stone-50 p-2.5 text-[11px]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            M05 Export Gate Status
          </div>
          <div
            className={`mt-1 font-mono text-xs font-semibold ${
              report.exportGatePermitted ? 'text-stone-900' : 'text-amber-900'
            }`}
          >
            {report.exportGatePermitted
              ? 'PERMITTED (BASELINE ONLY)'
              : `GATED (${report.exportGateRejectionCode ?? 'BLOCKED'})`}
          </div>
          <div className="mt-0.5 text-[10px] text-stone-500">
            Proposals never override or bypass M05 gates.
          </div>
        </div>

        <div className="border border-stone-200 bg-stone-50 p-2.5 text-[11px]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            Cut-Contour Staleness
          </div>
          <div
            className={`mt-1 font-mono text-xs font-semibold ${
              report.staleCutPieceCount > 0 ? 'text-amber-900' : 'text-stone-900'
            }`}
          >
            {report.staleCutPieceCount} piece{report.staleCutPieceCount === 1 ? '' : 's'} potentially stale
          </div>
          <div className="mt-0.5 text-[10px] text-stone-500">
            Python geometry engine required to recompute cut offsets.
          </div>
        </div>
      </div>

      {/* Cut-Staleness Warning Callout */}
      {report.staleCutPieceCount > 0 && (
        <div
          data-testid="wpb3-cut-staleness-warning"
          className="flex items-start gap-2 border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950"
        >
          <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              Active Sew-Contour Proposals Make Baseline Cutting Contours Potentially Stale
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900">
              {report.staleCutPieceCount}{' '}
              {report.staleCutPieceCount === 1 ? 'piece has' : 'pieces have'} unverified sew-contour
              edits in Pattern Atelier. Canonical DXF cutting geometry has NOT been regenerated in TypeScript
              (ADR-001 / D2). Submit a verified proposal to the Python geometry engine before production use.
            </p>
          </div>
        </div>
      )}

      {/* Export Gate Blockers */}
      {report.exportGateBlockingReasons.length > 0 && (
        <div className="border border-stone-200 bg-stone-50 p-2.5 text-[11px]">
          <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[10px] text-stone-700">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
            <span>M05 Baseline Export Gate Disclosures</span>
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px] text-stone-600">
            {report.exportGateBlockingReasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Per-Piece Diff Breakdown */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-stone-600">
          <span>Per-Piece Baseline vs Proposal Diff ({report.pieceDiffs.length} pieces)</span>
          <span>
            {report.hasAnyProposalChanges ? 'Unverified Proposal Changes Detected' : 'No Active Proposal Edits'}
          </span>
        </div>

        {report.pieceDiffs.length === 0 ? (
          <div className="border border-dashed border-stone-300 bg-stone-50 p-3 text-center text-[11px] text-stone-500">
            No active CAD pieces available for manufacturing pre-flight comparison.
          </div>
        ) : (
          <div className="space-y-1.5">
            {report.pieceDiffs.map(diff => (
              <PieceDiffRow key={diff.pieceId} diff={diff} />
            ))}
          </div>
        )}
      </div>

      {/* Explicit Not-Calculated Disclosures */}
      <div className="border-t border-stone-200 pt-2.5 text-[10px] text-stone-500">
        <div className="flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
          <div className="space-y-0.5">
            <div className="font-semibold uppercase tracking-wider text-[9px] text-stone-600">
              Explicit Non-Calculated & Governance Boundaries
            </div>
            {report.notCalculatedDisclosures.map((item, idx) => (
              <div key={idx}>• {item}</div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
