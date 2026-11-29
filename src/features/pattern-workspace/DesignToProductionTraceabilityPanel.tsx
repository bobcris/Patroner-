/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C3 — End-to-End Design-to-Production Traceability & Revision Comparison Panel.
 *
 * Renders the strictly read-only lineage DAG across Creative Studio, Specification &
 * Measurements, Pattern Pieces & WP-A Proposal Operations, and M05 Production Artifacts.
 * Clicking any node highlights both upstream ancestors (`queryBackwardLineage`) and
 * downstream impacted nodes (`queryForwardImpact`), alongside honest revision diffs
 * (`changed`, `unchanged`, `missing-source-evidence`) and staleness root-cause attribution.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  GitBranch,
  History,
  Link2,
  ShieldAlert
} from 'lucide-react';
import type {
  DesignToProductionTraceabilityReport,
  RevisionDiffAvailability,
  TraceabilityNode,
  TraceabilityNodeKind,
  WorkflowNavigationTarget
} from './contracts/wp-c-shared-contracts';
import {
  queryBackwardLineage,
  queryForwardImpact
} from './revision-traceability-engine';

export interface DesignToProductionTraceabilityPanelProps {
  readonly report: DesignToProductionTraceabilityReport;
  readonly onNavigateTarget?: (target: WorkflowNavigationTarget) => void;
}

interface StageGroupConfig {
  readonly stageId: string;
  readonly title: string;
  readonly kinds: readonly TraceabilityNodeKind[];
}

const STAGE_GROUPS: readonly StageGroupConfig[] = [
  {
    stageId: 'creative-studio',
    title: '1. Creative Studio',
    kinds: ['studio-concept', 'source-asset', 'ai-candidate']
  },
  {
    stageId: 'spec-measurements',
    title: '2. Spec & Measurements',
    kinds: ['spec-revision', 'measurement-revision']
  },
  {
    stageId: 'pattern-atelier',
    title: '3. Pattern Pieces & WP-A',
    kinds: ['pattern-piece', 'wp-a-operation']
  },
  {
    stageId: 'production-m05',
    title: '4. M05 Production Artifacts',
    kinds: ['m05-production-sheet', 'm05-bom-item', 'm05-sewing-operation']
  }
];

const DIFF_BADGE: Readonly<
  Record<RevisionDiffAvailability, { readonly label: string; readonly cls: string }>
> = {
  changed: {
    label: 'CHANGED',
    cls: 'bg-amber-100 text-amber-950 border-amber-300'
  },
  unchanged: {
    label: 'UNCHANGED',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200'
  },
  'missing-source-evidence': {
    label: 'MISSING EVIDENCE',
    cls: 'bg-neutral-200 text-neutral-700 border-neutral-300'
  }
};

function getNodeStatusBadge(status: TraceabilityNode['status']): string {
  switch (status) {
    case 'current':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'advisory-proposal':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'stale':
      return 'bg-amber-100 text-amber-950 border-amber-300';
    case 'blocked':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 'missing-evidence':
      return 'bg-neutral-200 text-neutral-700 border-neutral-300';
    case 'historical':
      return 'bg-neutral-100 text-neutral-600 border-neutral-200';
  }
}

export const DesignToProductionTraceabilityPanel: React.FC<
  DesignToProductionTraceabilityPanelProps
> = ({ report, onNavigateTarget }) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    report.nodes[0]?.nodeId ?? null
  );

  const selectedNode = useMemo(
    () => report.nodes.find(n => n.nodeId === selectedNodeId) ?? null,
    [report.nodes, selectedNodeId]
  );

  const upstreamIds = useMemo(
    () => new Set(selectedNodeId ? queryBackwardLineage(report, selectedNodeId) : []),
    [report, selectedNodeId]
  );

  const downstreamIds = useMemo(
    () => new Set(selectedNodeId ? queryForwardImpact(report, selectedNodeId) : []),
    [report, selectedNodeId]
  );

  const groupedNodes = useMemo(() => {
    return STAGE_GROUPS.map(group => ({
      ...group,
      nodes: report.nodes.filter(n => group.kinds.includes(n.kind))
    }));
  }, [report.nodes]);

  const diff = report.defaultComparison;

  return (
    <div
      data-testid="design-to-production-traceability-panel"
      className="space-y-3 text-xs text-neutral-800"
    >
      {/* Read-Only Lineage Governance Strip */}
      <div className="p-2.5 rounded-xs border border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-800">
          <GitBranch className="w-3.5 h-3.5 text-neutral-700 shrink-0" />
          <span>Design-to-Production Traceability Graph ({report.nodes.length} Nodes · {report.edges.length} Links)</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
          <span className="px-1.5 py-0.5 rounded-xs bg-white border border-neutral-200 text-neutral-700">
            Read-Only Lineage
          </span>
          <span className="px-1.5 py-0.5 rounded-xs bg-white border border-neutral-200 text-neutral-700">
            Payload v2/v3 Untouched
          </span>
          {report.staleNodeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-xs bg-amber-100 border border-amber-300 text-amber-950 font-semibold">
              {report.staleNodeCount} Stale
            </span>
          )}
        </div>
      </div>

      {/* Selected Node Impact Summary Bar */}
      {selectedNode && (
        <div
          data-testid="trace-selected-node-summary"
          className="p-2.5 rounded-xs border border-indigo-200 bg-indigo-50/60 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
              <span className="font-semibold text-[11.5px] text-indigo-950">
                {selectedNode.label}
              </span>
              <span className="font-mono text-[9.5px] text-indigo-800">
                ({selectedNode.kind})
              </span>
            </div>
            <div className="font-mono text-[10px] text-indigo-900 flex flex-wrap gap-3">
              <span data-testid="trace-upstream-count">
                Upstream Ancestors: <strong>{upstreamIds.size}</strong>
              </span>
              <span data-testid="trace-downstream-count">
                Downstream Impacted: <strong>{downstreamIds.size}</strong>
              </span>
            </div>
          </div>

          {selectedNode.navigationTarget && onNavigateTarget && (
            <button
              type="button"
              data-testid="trace-selected-jump-btn"
              onClick={() => onNavigateTarget(selectedNode.navigationTarget!)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-neutral-900 hover:bg-neutral-800 text-white font-mono text-[10px] font-semibold cursor-pointer shrink-0 transition-colors"
            >
              <span>{selectedNode.navigationTarget.label}</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* 4-Stage Interactive Lineage Explorer */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
        {groupedNodes.map(stage => (
          <div
            key={stage.stageId}
            data-testid={`trace-stage-${stage.stageId}`}
            className="rounded-xs border border-neutral-200 bg-white p-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-1 border-b border-neutral-100 pb-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-700">
                {stage.title}
              </span>
              <span className="font-mono text-[9.5px] text-neutral-500">{stage.nodes.length}</span>
            </div>

            {stage.nodes.length === 0 ? (
              <div className="p-2 text-[10px] text-neutral-400 italic">
                No nodes recorded in this stage.
              </div>
            ) : (
              <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                {stage.nodes.map(node => {
                  const isSelected = node.nodeId === selectedNodeId;
                  const isUpstream = upstreamIds.has(node.nodeId);
                  const isDownstream = downstreamIds.has(node.nodeId);

                  return (
                    <div
                      key={node.nodeId}
                      data-testid={`trace-node-${node.nodeId}`}
                      data-lineage-relation={
                        isSelected
                          ? 'selected'
                          : isUpstream
                            ? 'upstream'
                            : isDownstream
                              ? 'downstream'
                              : 'unrelated'
                      }
                      className={`p-1.5 rounded-xs border transition-colors ${
                        isSelected
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : isUpstream
                            ? 'bg-sky-50 border-sky-300'
                            : isDownstream
                              ? 'bg-amber-50 border-amber-300'
                              : 'bg-neutral-50/60 border-neutral-200 hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.nodeId)}
                          className="text-left min-w-0 flex-1 cursor-pointer space-y-0.5"
                        >
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-[10.5px] leading-tight truncate">
                              {node.label}
                            </span>
                            {isUpstream && (
                              <span className="px-1 rounded-xs bg-sky-200 text-sky-950 font-mono text-[8.5px] font-bold">
                                UPSTREAM
                              </span>
                            )}
                            {isDownstream && (
                              <span className="px-1 rounded-xs bg-amber-200 text-amber-950 font-mono text-[8.5px] font-bold">
                                IMPACTED
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[9.5px] truncate ${
                              isSelected ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {node.subtitle}
                          </div>
                        </button>

                        {node.navigationTarget && onNavigateTarget && (
                          <button
                            type="button"
                            onClick={() => onNavigateTarget(node.navigationTarget!)}
                            title={node.navigationTarget.label}
                            aria-label={`Navigate to ${node.label}`}
                            className={`p-0.5 rounded-xs cursor-pointer shrink-0 ${
                              isSelected
                                ? 'text-neutral-200 hover:text-white'
                                : 'text-neutral-500 hover:text-neutral-900'
                            }`}
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[8.5px]">
                        <span
                          className={`px-1 py-0.25 rounded-xs border ${
                            isSelected
                              ? 'bg-white/15 text-white border-white/25'
                              : getNodeStatusBadge(node.status)
                          }`}
                        >
                          {node.status}
                        </span>
                        {node.revisionRef && (
                          <span
                            className={`truncate ${
                              isSelected ? 'text-neutral-300' : 'text-neutral-400'
                            }`}
                          >
                            {node.revisionRef}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Staleness Root-Cause Attribution */}
      {report.stalenessAttributions.length > 0 && (
        <div
          data-testid="trace-staleness-attributions"
          className="p-2.5 rounded-xs border border-amber-300 bg-amber-50/70 space-y-1.5"
        >
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-950">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>Staleness Root-Cause Attribution ({report.stalenessAttributions.length})</span>
          </div>
          <div className="space-y-1.5">
            {report.stalenessAttributions.map(attr => (
              <div
                key={attr.artifactNodeId}
                className="p-2 rounded-xs border border-amber-200 bg-white space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[11px] text-neutral-900">
                    {attr.artifactLabel}
                  </span>
                  {attr.navigationTarget && onNavigateTarget && (
                    <button
                      type="button"
                      onClick={() => onNavigateTarget(attr.navigationTarget!)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 font-mono text-[9.5px] cursor-pointer"
                    >
                      <span>{attr.navigationTarget.label}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] text-neutral-700">{attr.reason}</p>
                <div className="text-[10px] text-amber-900">
                  <strong>Upstream Cause:</strong> {attr.upstreamCauseSummary}
                </div>
                <div className="text-[10px] text-neutral-600">
                  <strong>Recommended Action:</strong> {attr.recommendedAction}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Honest Revision Comparison Table */}
      <div
        data-testid="trace-revision-diff-section"
        className="rounded-xs border border-neutral-200 bg-white p-2.5 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-700">
            <History className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
            <span>
              Revision Comparison: {diff.fromLabel} → {diff.toLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px]">
            <span className="text-amber-800 font-semibold">{diff.changedCount} Changed</span>
            <span className="text-emerald-700">{diff.unchangedCount} Unchanged</span>
            <span className="text-neutral-600">{diff.missingEvidenceCount} Missing Evidence</span>
          </div>
        </div>

        <div className="overflow-x-auto border border-neutral-200 rounded-xs">
          <table className="w-full text-left border-collapse text-[10.5px]">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200 font-mono text-[9.5px] text-neutral-600">
                <th className="py-1.5 px-2">Field</th>
                <th className="py-1.5 px-2">Status</th>
                <th className="py-1.5 px-2">Baseline</th>
                <th className="py-1.5 px-2">Current / Target</th>
                <th className="py-1.5 px-2">Downstream Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {diff.fieldChanges.map(row => {
                const badge = DIFF_BADGE[row.availability];
                return (
                  <tr key={row.fieldKey} data-testid={`trace-diff-row-${row.fieldKey}`}>
                    <td className="py-1.5 px-2 font-semibold text-neutral-900 whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.25 rounded-xs border font-mono text-[9px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 font-mono text-[10px] text-neutral-600">
                      {row.baselineValue ?? '— (missing evidence)'}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-[10px] text-neutral-900">
                      {row.targetValue ?? '— (missing evidence)'}
                    </td>
                    <td className="py-1.5 px-2 text-[10px] text-neutral-600 leading-snug">
                      {row.downstreamImpact}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-neutral-500">
          <ShieldAlert className="w-3 h-3 shrink-0" />
          <span>
            Missing historical source evidence is explicitly reported rather than fabricated.
          </span>
        </div>
      </div>
    </div>
  );
};
