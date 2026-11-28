/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  GitCompareArrows,
  Info,
  Link2,
  ShieldAlert
} from 'lucide-react';
import type {
  UnifiedAssemblyReport,
  UnifiedAssemblySeamNode
} from './contracts/wp-b-shared-contracts';

export interface UnifiedAssemblyInspectorSectionProps {
  readonly report: UnifiedAssemblyReport;
  readonly focusedNodeId: string | null;
  readonly onFocusNode: (node: UnifiedAssemblySeamNode | null) => void;
  readonly onSelectDiagnosticKey?: (diagnosticKey: string) => void;
}

type SourceFilter = 'all' | UnifiedAssemblySeamNode['source'];

function formatSignedCm(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(2)} cm`;
}

function formatMethodTag(method: UnifiedAssemblySeamNode['baselineMethod']): string {
  switch (method) {
    case 'm043-interval-bounded-arc':
      return 'M04.3 Interval-Bounded';
    case 'wp-a1-cubic-arc-estimate':
      return 'WP-A1 Cubic Estimate';
    case 'c0-baseline-seam-metadata':
      return 'C0 Baseline Metadata';
  }
}

function statusBorderClass(status: UnifiedAssemblySeamNode['status']): string {
  switch (status) {
    case 'aligned':
      return 'border-l-emerald-500';
    case 'advisory-ease-shift':
      return 'border-l-indigo-500';
    case 'tolerance-warning':
      return 'border-l-amber-500';
    case 'unresolved-or-stale':
      return 'border-l-rose-500';
  }
}

function statusLabel(status: UnifiedAssemblySeamNode['status']): string {
  switch (status) {
    case 'aligned':
      return 'ALIGNED';
    case 'advisory-ease-shift':
      return 'PROPOSAL SHIFT';
    case 'tolerance-warning':
      return 'TOLERANCE CHECK';
    case 'unresolved-or-stale':
      return 'STALE / UNRESOLVED';
  }
}

export const UnifiedAssemblyInspectorSection: React.FC<UnifiedAssemblyInspectorSectionProps> = ({
  report,
  focusedNodeId,
  onFocusNode,
  onSelectDiagnosticKey
}) => {
  const [filter, setFilter] = useState<SourceFilter>('all');

  const filteredNodes = useMemo(() => {
    if (filter === 'all') return report.seamNodes;
    return report.seamNodes.filter(node => node.source === filter);
  }, [report.seamNodes, filter]);

  const counts = useMemo(() => {
    let m043 = 0;
    let wpa1 = 0;
    let baseline = 0;
    for (const n of report.seamNodes) {
      if (n.source === 'm043-bodice-sleeve') m043 += 1;
      else if (n.source === 'wp-a1-seam-pair') wpa1 += 1;
      else baseline += 1;
    }
    return { m043, wpa1, baseline };
  }, [report.seamNodes]);

  if (!report.supported) {
    return (
      <section
        data-testid="wpb2-unified-assembly-unsupported"
        className="border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700"
      >
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <div className="font-semibold uppercase tracking-wider text-[10px] text-stone-900">
              Unified Multi-Piece Assembly Unavailable
            </div>
            <p className="text-[11px] leading-relaxed text-stone-600">
              {report.disclosureText}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="wpb2-unified-assembly-section"
      className="space-y-3 border border-stone-200 bg-white p-3 text-stone-800"
    >
      {/* Header & Advisory Authority Banner */}
      <div className="flex items-start justify-between gap-2 border-b border-stone-200 pb-2">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-900">
            <GitCompareArrows className="h-3.5 w-3.5 text-indigo-600" />
            <span>WP-B2 Unified Advisory Assembly Graph</span>
          </div>
          <p className="mt-0.5 text-[11px] text-stone-500">
            Category: <span className="font-medium uppercase text-stone-800">{report.category}</span> ·{' '}
            {report.seamNodes.length} seam relation{report.seamNodes.length === 1 ? '' : 's'}
          </p>
        </div>
        <span className="border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-stone-700">
          ADVISORY · UNCERTIFIED
        </span>
      </div>

      {/* Preserved M04.3 Interval-Bounded Summary (Bodice–Sleeve) */}
      {report.m043PreservedSummary.present && (
        <div
          data-testid="wpb2-m043-preserved-summary"
          className="border border-indigo-200 bg-indigo-50/50 p-2.5 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold uppercase tracking-wider text-[10px] text-indigo-950">
              M04.3 Bodice–Sleeve Interval Bounds (Preserved Verbatim)
            </span>
            <span className="font-mono text-[10px] text-indigo-800">
              {report.m043PreservedSummary.overallStatus ?? 'N/A'}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
            {[
              { title: 'Front Ease', m: report.m043PreservedSummary.frontEaseInterval },
              { title: 'Back Ease', m: report.m043PreservedSummary.backEaseInterval },
              { title: 'Total Ease', m: report.m043PreservedSummary.totalEaseInterval }
            ].map(row => (
              <div key={row.title} className="border border-indigo-200/80 bg-white px-2 py-1">
                <div className="text-[9px] uppercase text-stone-500">{row.title}</div>
                <div className="font-semibold text-stone-900">
                  {row.m
                    ? `${row.m.easeCm >= 0 ? '+' : ''}${row.m.easeCm.toFixed(2)} ± ${row.m.easeUncertaintyCm.toFixed(3)} cm`
                    : '—'}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 text-[10px] text-indigo-900/80">
            Strict uncertainty gate:{' '}
            <span className="font-mono font-medium">
              {report.m043PreservedSummary.strictUncertaintyGateActive
                ? `ACTIVE (±${(report.m043PreservedSummary.strictUncertaintyThresholdCm ?? 0).toFixed(3)} cm)`
                : 'INACTIVE'}
            </span>
            . Interval uncertainties are never collapsed to scalar values.
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-stone-200 pb-2 text-[10px]">
        {(
          [
            { id: 'all', label: `All (${report.seamNodes.length})` },
            { id: 'm043-bodice-sleeve', label: `M04.3 (${counts.m043})` },
            { id: 'wp-a1-seam-pair', label: `WP-A1 Pairs (${counts.wpa1})` },
            { id: 'baseline-piece-seam', label: `Baseline (${counts.baseline})` }
          ] as const
        ).map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`border px-2 py-1 font-medium transition-colors ${
              filter === tab.id
                ? 'border-stone-900 bg-stone-900 text-white'
                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Seam Nodes List */}
      {filteredNodes.length === 0 ? (
        <div className="border border-dashed border-stone-300 bg-stone-50 p-3 text-center text-[11px] text-stone-500">
          No seam relationships in this filter. Use Seam Walk (WP-A1) to author interactive seam correspondence pairs.
        </div>
      ) : (
        <div className="space-y-2">
          {filteredNodes.map(node => {
            const isFocused = focusedNodeId === node.nodeId;
            return (
              <div
                key={node.nodeId}
                data-testid={`wpb2-seam-node-${node.nodeId}`}
                className={`border border-l-4 p-2.5 text-[11px] transition-colors ${statusBorderClass(
                  node.status
                )} ${
                  isFocused
                    ? 'border-indigo-400 bg-indigo-50/40'
                    : 'border-stone-200 bg-white hover:bg-stone-50/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                      <Link2 className="h-3 w-3 shrink-0 text-stone-500" />
                      <span className="truncate">{node.label}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-stone-500">
                      {node.primaryPieceCode} ↔ {node.secondaryPieceCode ?? '—'} ·{' '}
                      <span className="text-stone-700">{statusLabel(node.status)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFocusNode(isFocused ? null : node)}
                    title={isFocused ? 'Clear assembly highlight' : 'Focus seam pair on CAD canvas'}
                    className={`flex shrink-0 items-center gap-1 border px-2 py-1 text-[10px] font-medium transition-colors ${
                      isFocused
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-stone-300 bg-white text-stone-700 hover:border-stone-500 hover:text-stone-900'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>{isFocused ? 'Focused' : 'Focus'}</span>
                  </button>
                </div>

                {/* Original vs Proposal Method Comparison */}
                <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px] tabular-nums">
                  <div className="border border-stone-200 bg-stone-50 px-2 py-1">
                    <div className="text-[9px] uppercase text-stone-500">
                      Original · {formatMethodTag(node.baselineMethod)}
                    </div>
                    <div className="mt-0.5 text-stone-900">
                      {node.m043Interval ? (
                        <span>
                          Δ {node.m043Interval.easeCm >= 0 ? '+' : ''}
                          {node.m043Interval.easeCm.toFixed(2)} ±{' '}
                          {node.m043Interval.easeUncertaintyCm.toFixed(3)} cm
                        </span>
                      ) : (
                        <span>
                          A {node.baselineLengthACm !== null ? `${node.baselineLengthACm.toFixed(2)}` : '—'} / B{' '}
                          {node.baselineLengthBCm !== null ? `${node.baselineLengthBCm.toFixed(2)}` : '—'} (Δ{' '}
                          {formatSignedCm(node.baselineDeltaCm)})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="border border-stone-200 bg-stone-50 px-2 py-1">
                    <div className="text-[9px] uppercase text-stone-500">
                      Proposal · {node.proposalMethod ? formatMethodTag(node.proposalMethod) : 'No Proposal Edit'}
                    </div>
                    <div className="mt-0.5 text-stone-900">
                      {node.proposalMethod ? (
                        <span>
                          Δ {formatSignedCm(node.proposalDeltaCm)} (Impact {formatSignedCm(node.proposalImpactDeltaCm)})
                        </span>
                      ) : (
                        <span className="text-stone-400">Matches baseline artifact</span>
                      )}
                    </div>
                  </div>
                </div>

                <p className="mt-1.5 text-[10px] leading-snug text-stone-600">{node.statusNote}</p>

                {node.diagnosticAnchorKeys.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-amber-800">
                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" />
                    <span>Original-artifact diagnostics anchored ({node.diagnosticAnchorKeys.length}):</span>
                    {node.diagnosticAnchorKeys.slice(0, 3).map(key =>
                      onSelectDiagnosticKey ? (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onSelectDiagnosticKey(key)}
                          className="border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[9px] text-amber-900 hover:bg-amber-100"
                        >
                          {key}
                        </button>
                      ) : (
                        <span
                          key={key}
                          className="border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[9px] text-amber-900"
                        >
                          {key}
                        </span>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* D3 Diagnostic Anchoring & Limitations Disclosure */}
      <div className="border-t border-stone-200 pt-2 text-[10px] text-stone-500">
        <div className="flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
          <div className="space-y-1">
            <div>
              Spatial diagnostics ({report.originalDiagnosticsAnchoredCount}) remain anchored to the original artifact
              (D3) and never silently migrate onto unverified proposal contours.
            </div>
            {report.limitations.slice(0, 2).map((lim, idx) => (
              <div key={idx} className="text-stone-500">
                • {lim}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
