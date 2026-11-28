/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileJson2,
  RefreshCw,
  ShieldAlert,
  X
} from 'lucide-react';
import type {
  CrossEnvProposalSummary,
  WorkspaceRevisionDriftReport,
  WpBProposalPayloadV3SerializationResult
} from './contracts/wp-b-shared-contracts';

export interface PayloadV3AuditDrawerProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly summary: CrossEnvProposalSummary | null;
  readonly driftReport: WorkspaceRevisionDriftReport | null;
  readonly buildPayloadV3Snapshot: () => WpBProposalPayloadV3SerializationResult | null;
  readonly onAcknowledgeDriftBaseline?: () => void;
}

type PayloadViewTab = 'v3' | 'v2-embedded' | 'drift';

export const PayloadV3AuditDrawer: React.FC<PayloadV3AuditDrawerProps> = ({
  isOpen,
  onClose,
  summary,
  driftReport,
  buildPayloadV3Snapshot,
  onAcknowledgeDriftBaseline
}) => {
  const [activeTab, setActiveTab] = useState<PayloadViewTab>('v3');
  const [copied, setCopied] = useState(false);

  const snapshot = useMemo(() => {
    if (!isOpen) return null;
    return buildPayloadV3Snapshot();
  }, [isOpen, buildPayloadV3Snapshot]);

  const embeddedV2Json = useMemo(() => {
    if (!snapshot || !snapshot.ok) return null;
    return JSON.stringify(snapshot.payload.payloadV2, null, 2);
  }, [snapshot]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!isOpen) return null;

  const displayedJson =
    activeTab === 'v2-embedded'
      ? embeddedV2Json ?? '// Payload v2 unavailable'
      : snapshot?.ok
        ? snapshot.json
        : snapshot && !snapshot.ok
          ? `// Serialization failed closed: ${snapshot.error}`
          : '// No active Pattern Atelier artifact snapshot available.';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedJson);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      data-testid="wpb5-payload-v3-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="WP-B5 Read-Only Payload v3 Audit Inspector"
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/40"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-stone-300 bg-white text-stone-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-stone-50 px-4 py-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-900">
              <FileJson2 className="h-4 w-4 text-indigo-700" />
              <span>WP-B5 Read-Only Payload v3 & Drift Audit</span>
            </div>
            <p className="mt-0.5 text-[11px] text-stone-600">
              Additive <span className="font-mono">patroner.pattern-edit-proposal.v3</span> outer envelope embedding
              verbatim <span className="font-mono">patroner.pattern-edit-proposal.v2</span>. Local inspection only —
              never submitted to a backend.
            </p>
          </div>
          <button
            type="button"
            data-testid="wpb5-close-payload-v3-btn"
            onClick={onClose}
            aria-label="Close Payload v3 Audit Drawer"
            className="border border-stone-300 bg-white p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mandatory Authority Strip */}
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-amber-50/70 px-4 py-2 font-mono text-[10px] text-amber-950">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          <span>READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED</span>
          <span>·</span>
          <span>isCertified: false</span>
          <span>·</span>
          <span>isProductionReady: false</span>
          <span>·</span>
          <span>cutOffsetSynthesizedInTs: false</span>
        </div>

        {/* Tabs & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-2">
          <div className="flex items-center gap-1 text-[11px]">
            {(
              [
                { id: 'v3', label: 'Payload v3 JSON' },
                { id: 'v2-embedded', label: 'Embedded v2 (Verbatim)' },
                {
                  id: 'drift',
                  label: `Revision Drift (${driftReport?.changedDimensions.length ?? 0})`
                }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                data-testid={`wpb5-drawer-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`border px-2.5 py-1 font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'border-stone-900 bg-stone-900 text-white'
                    : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'drift' && (
            <button
              type="button"
              data-testid="wpb5-copy-payload-btn"
              onClick={handleCopy}
              className="flex items-center gap-1.5 border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Copied JSON</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy {activeTab === 'v2-embedded' ? 'v2' : 'v3'} JSON</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {activeTab === 'drift' ? (
            <div className="space-y-3 text-xs">
              {driftReport ? (
                <>
                  <div className="border border-stone-200 bg-stone-50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wider text-[10px] text-stone-700">
                        Drift Reconciliation Status
                      </span>
                      <span className="font-mono text-[10px] font-semibold uppercase text-stone-900">
                        {driftReport.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-stone-700">
                      {driftReport.summaryMessage}
                    </p>
                    <div className="mt-2 font-mono text-[10px] text-stone-500">
                      preservedOriginalHistory: true · silentlyRewritten: false · silentlyDiscarded: false
                    </div>
                  </div>

                  {driftReport.changedDimensions.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-600">
                        Changed Upstream Source Dimensions ({driftReport.changedDimensions.length})
                      </div>
                      {driftReport.changedDimensions.map(dim => (
                        <div
                          key={dim.dimension}
                          className="border border-amber-300 bg-amber-50/70 p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-amber-950">
                            <span className="flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                              {dim.label}
                            </span>
                            <span className="font-mono text-[10px] uppercase">{dim.severity}</span>
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-stone-700">
                            {dim.originValue} → {dim.currentValue}
                          </div>
                          <p className="mt-0.5 text-[10px] text-stone-600">{dim.impactSummary}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {driftReport.affectedOperations.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-600">
                        Parametric Operations Disposition ({driftReport.affectedOperations.length})
                      </div>
                      <div className="divide-y divide-stone-200 border border-stone-200">
                        {driftReport.affectedOperations.map(op => (
                          <div key={op.opId} className="bg-white p-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                              <span className="font-semibold text-stone-900">
                                #{op.sequence} {op.kind} ({op.domain})
                              </span>
                              <span className="border border-stone-300 bg-stone-100 px-1.5 py-0.5 uppercase text-stone-700">
                                {op.disposition}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-stone-600">{op.reason}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {driftReport.status !== 'aligned' && onAcknowledgeDriftBaseline && (
                    <div className="border border-stone-200 bg-stone-50 p-3">
                      <div className="text-[11px] text-stone-700">
                        You may explicitly align the drift baseline marker to the current workspace context without
                        mutating or discarding proposal history.
                      </div>
                      <button
                        type="button"
                        onClick={onAcknowledgeDriftBaseline}
                        className="mt-2 flex items-center gap-1.5 border border-stone-800 bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-stone-800"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Mark Current Source Context as Reviewed</span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="border border-dashed border-stone-300 bg-stone-50 p-4 text-center text-stone-500">
                  No drift report available.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {snapshot?.ok && snapshot.payload.unavailableSections.length > 0 && activeTab === 'v3' && (
                <div className="border border-stone-200 bg-stone-50 p-2 text-[10px] text-stone-600">
                  <span className="font-semibold uppercase text-stone-800">Unavailable Advisory Sections: </span>
                  {snapshot.payload.unavailableSections
                    .map(s => `${s.section} (${s.reason})`)
                    .join(' · ')}
                </div>
              )}
              {summary && (
                <div className="flex flex-wrap items-center gap-3 border border-stone-200 bg-stone-50 px-3 py-1.5 font-mono text-[10px] text-stone-700">
                  <span>Revision: {summary.summaryRevisionKey}</span>
                  <span>Category: {summary.activeGarmentCategory}</span>
                  <span>Size: {summary.activeSizeLabel}</span>
                  <span>Active Ops: {summary.totalActiveOps}</span>
                </div>
              )}
              <pre
                data-testid="wpb5-payload-json-pre"
                className="overflow-x-auto border border-stone-200 bg-stone-950 p-3 font-mono text-[10px] leading-relaxed text-stone-100"
              >
                {displayedJson}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
