/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C4 — Advisory Manufacturing Process, Workmanship & Sew-Contour BOM Projection Panel.
 *
 * Mounted alongside `ProductionProposalPreflightPanel` in `ProductionOverview.tsx`,
 * leaving the canonical M05 `ProductionPackagePanel` completely untouched and single-mounted.
 *
 * MANDATORY GOVERNANCE INVARIANTS:
 * - Displays explicit `UNVERIFIED SEW-CONTOUR ESTIMATE — CUT OFFSETS NOT REGENERATED IN TYPESCRIPT`
 *   banner (`cutOffsetSynthesizedInTs: false`, `cuttingContourAreaRecalculated: false`).
 * - Shows 4-stage manufacturing sequence (Prep & Stay, Sub-Assembly, Main Assembly, Finishing)
 *   with baseline M05 ops + WP-A proposal deltas.
 * - Shows sew-contour perimeter & thread delta (disclosing 2.8× lockstitch & 15% wastage)
 *   and explicitly states fabric yield/cutting area is NOT recalculated in TypeScript.
 * - Shows notch & declarative seam allowance delta summary, Fabric Workmanship Advisory
 *   (`isLaboratoryCertified: false`), and DEC-11 QC checkpoint reference list.
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  Scissors,
  ShieldAlert,
  Wrench
} from 'lucide-react';
import type {
  ManufacturingProcessAdvisoryReport,
  ManufacturingProcessStageId,
  WorkflowNavigationTarget
} from './contracts/wp-c-shared-contracts';

export interface ManufacturingProcessAdvisoryPanelProps {
  readonly report: ManufacturingProcessAdvisoryReport;
  readonly onNavigateTarget?: (target: WorkflowNavigationTarget) => void;
}

function fmtSigned(value: number | null, suffix = '', digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}${suffix}`;
}

export const ManufacturingProcessAdvisoryPanel: React.FC<
  ManufacturingProcessAdvisoryPanelProps
> = ({ report, onNavigateTarget }) => {
  const [activeStageId, setActiveStageId] = useState<ManufacturingProcessStageId>('prep-stay');

  const activeStage =
    report.stages.find(s => s.stageId === activeStageId) ?? report.stages[0] ?? null;

  const bom = report.bomAdvisoryDelta;
  const work = report.fabricWorkmanship;

  return (
    <section
      data-testid="manufacturing-process-advisory-panel"
      aria-label="Advisory Manufacturing Process and Workmanship"
      className="rounded-xs border border-neutral-200 bg-white p-4 space-y-4 text-xs text-neutral-800"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <Factory className="w-4 h-4 text-neutral-700 shrink-0" />
            <h3 className="font-semibold text-sm text-neutral-900">
              Advisory Manufacturing Process &amp; Workmanship Intelligence
            </h3>
          </div>
          <p className="text-[11px] text-neutral-600">
            Client-side advisory projection of sewing sequence, sew-contour thread estimate,
            notches/SA deltas, fabric workmanship, and DEC-11 QC checkpoints. Canonical M05 DXF,
            BOM, and production sheets below remain completely untouched.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
          <span
            data-testid="mfg-advisory-status-badge"
            className="px-1.5 py-0.5 rounded-xs bg-neutral-100 border border-neutral-200 text-neutral-700"
          >
            {report.hasActiveProposalDeltas ? 'PROPOSAL DELTAS DETECTED' : 'BASELINE ALIGNED'}
          </span>
          {report.totalAllowanceConflictCount > 0 && (
            <span
              data-testid="mfg-advisory-conflict-badge"
              className="px-1.5 py-0.5 rounded-xs bg-red-50 border border-red-300 text-red-900 font-semibold"
            >
              SA Rule Conflicts: {report.totalAllowanceConflictCount}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded-xs bg-amber-50 border border-amber-300 text-amber-950">
            isProductionReady: false
          </span>
        </div>
      </div>

      {/* Mandatory Unverified Sew-Contour Banner */}
      <div
        data-testid="mfg-advisory-unverified-banner"
        className="p-2.5 rounded-xs border border-amber-300 bg-amber-50/90 space-y-1"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-amber-950">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>{bom.estimateLabel}</span>
          </div>
          <div className="flex flex-wrap gap-1 font-mono text-[9px]">
            <span className="px-1.5 py-0.25 rounded-xs bg-white border border-amber-300 text-amber-950">
              cutOffsetSynthesizedInTs: false
            </span>
            <span className="px-1.5 py-0.25 rounded-xs bg-white border border-amber-300 text-amber-950">
              cuttingContourAreaRecalculated: false
            </span>
          </div>
        </div>
        <p className="text-[10.5px] text-amber-900 leading-snug">{bom.yieldDisclosure}</p>
      </div>

      {/* 4-Stage Process Sequence Tabs */}
      <div className="space-y-2">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
          4-Stage Construction Sequence (Baseline M05 + Proposal Deltas)
        </div>
        <div
          className="grid grid-cols-2 lg:grid-cols-4 gap-1.5"
          role="tablist"
          aria-label="Manufacturing process stages"
        >
          {report.stages.map(stage => {
            const active = stage.stageId === activeStage?.stageId;
            return (
              <button
                key={stage.stageId}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`mfg-stage-tab-${stage.stageId}`}
                onClick={() => setActiveStageId(stage.stageId)}
                className={`text-left p-2 rounded-xs border cursor-pointer transition-colors space-y-0.5 ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-neutral-50 text-neutral-800 border-neutral-200 hover:border-neutral-400'
                }`}
              >
                <div className="font-semibold text-[11px]">{stage.label}</div>
                <div
                  className={`font-mono text-[9.5px] flex flex-wrap items-center gap-1.5 ${
                    active ? 'text-neutral-300' : 'text-neutral-500'
                  }`}
                >
                  <span>{stage.baselineOperations.length} Baseline</span>
                  <span>·</span>
                  <span
                    className={
                      stage.proposalDeltas.length > 0
                        ? active
                          ? 'text-amber-300 font-semibold'
                          : 'text-amber-800 font-semibold'
                        : ''
                    }
                  >
                    {stage.proposalDeltas.length} Deltas
                  </span>
                  {stage.allowanceConflicts.length > 0 && (
                    <>
                      <span>·</span>
                      <span
                        className={
                          active
                            ? 'text-red-300 font-semibold'
                            : 'text-red-700 font-semibold'
                        }
                      >
                        {stage.allowanceConflicts.length} Conflicts
                      </span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Stage Detail */}
        {activeStage && (
          <div
            data-testid={`mfg-stage-panel-${activeStage.stageId}`}
            className="rounded-xs border border-neutral-200 bg-neutral-50/60 p-3 space-y-2.5"
          >
            <p className="text-[10.5px] text-neutral-600">{activeStage.description}</p>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {/* Baseline M05 Operations */}
              <div className="space-y-1.5">
                <div className="font-mono text-[9.5px] font-semibold uppercase text-neutral-600">
                  Baseline M05 Operations ({activeStage.baselineOperations.length})
                </div>
                {activeStage.baselineOperations.length === 0 ? (
                  <div className="p-2 rounded-xs border border-neutral-200 bg-white text-[10.5px] text-neutral-500">
                    No baseline M05 operations mapped to this stage for the active garment block.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {activeStage.baselineOperations.map(op => (
                      <div
                        key={op.operationCode}
                        className="p-2 rounded-xs border border-neutral-200 bg-white flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-mono text-[10px] font-semibold text-neutral-900">
                            #{op.sequenceOrder} · {op.operationCode} — {op.title}
                          </div>
                          <div className="font-mono text-[9.5px] text-neutral-500">
                            ISO {op.stitchClassIso4915} · SA {op.seamAllowanceCm.toFixed(1)} cm
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* WP-A4 Proposed Overrides & Advisory Proposal Deltas */}
              <div className="space-y-1.5">
                <div className="font-mono text-[9.5px] font-semibold uppercase text-amber-900">
                  WP-A4 Proposed SA Overrides (Unverified) &amp; Advisory Deltas ({activeStage.proposalDeltas.length})
                </div>
                {activeStage.proposalDeltas.length === 0 ? (
                  <div className="p-2 rounded-xs border border-neutral-200 bg-white text-[10.5px] text-neutral-500">
                    No active WP-A proposal deltas affecting this stage. Inherited Baseline Per-Edge SA Schedule remains unchanged.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {activeStage.proposalDeltas.map(delta => (
                      <div
                        key={delta.deltaId}
                        className="p-2 rounded-xs border border-amber-200 bg-amber-50/60 space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="px-1 py-0.25 rounded-xs bg-neutral-900 text-white font-mono text-[9px]">
                                {delta.pieceCode}
                              </span>
                              <span className="font-semibold text-[10.5px] text-neutral-900">
                                {delta.title}
                              </span>
                            </div>
                            <p className="text-[10px] text-neutral-700 leading-snug">
                              {delta.summary}
                            </p>
                          </div>
                          {delta.navigationTarget && onNavigateTarget && (
                            <button
                              type="button"
                              onClick={() => onNavigateTarget(delta.navigationTarget!)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 font-mono text-[9px] shrink-0 cursor-pointer"
                            >
                              <span>Inspect</span>
                              <ArrowUpRight className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[9.5px] text-amber-900">{delta.advisoryOnlyNote}</div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Dedicated SA Rule Conflicts (independent of distance deviation) */}
                {activeStage.allowanceConflicts.length > 0 && (
                  <div
                    data-testid="mfg-stage-sa-conflicts"
                    className="mt-2 rounded-xs border border-red-300 bg-red-50/80 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] font-bold uppercase text-red-900">
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                        <span>SA Rule Conflicts ({activeStage.allowanceConflicts.length})</span>
                      </span>
                      <span className="text-[9px] font-normal text-red-800">
                        Advisory Only · Uncertified
                      </span>
                    </div>
                    <div className="space-y-1">
                      {activeStage.allowanceConflicts.map(conflict => (
                        <div
                          key={conflict.id}
                          data-testid={`mfg-sa-conflict-${conflict.id}`}
                          className="p-1.5 rounded-xs border border-red-200 bg-white space-y-0.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="px-1 py-0.25 rounded-xs bg-red-700 text-white font-mono text-[9px]">
                                  {conflict.pieceCode}
                                </span>
                                <span className="font-mono text-[9.5px] font-semibold text-red-950">
                                  {conflict.code}
                                </span>
                                <span className="font-mono text-[9px] text-neutral-500">
                                  ({conflict.targetRef})
                                </span>
                              </div>
                              <p className="text-[10px] text-red-950 leading-snug">
                                {conflict.message}
                              </p>
                            </div>
                            {conflict.navigationTarget && onNavigateTarget && (
                              <button
                                type="button"
                                onClick={() => onNavigateTarget(conflict.navigationTarget!)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-xs border border-red-300 bg-red-50 hover:bg-red-100 font-mono text-[9px] text-red-900 shrink-0 cursor-pointer"
                              >
                                <span>Inspect</span>
                                <ArrowUpRight className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sew-Contour Perimeter & Advisory Thread Consumption Delta */}
      <div
        data-testid="mfg-bom-thread-advisory"
        className="rounded-xs border border-neutral-200 bg-neutral-50/50 p-3 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-700">
            <Scissors className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
            <span>Sew-Contour Perimeter &amp; Advisory Thread Delta</span>
          </div>
          <span className="font-mono text-[9.5px] text-neutral-600">
            Lockstitch ×{bom.lockstitchMultiplierUsed} · Waste +{Math.round(bom.threadWastageFactorUsed * 100)}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px]">
          <div className="p-2 rounded-xs bg-white border border-neutral-200">
            <div className="text-[9px] uppercase text-neutral-500">Baseline Sew Perim.</div>
            <div className="font-semibold text-neutral-900">
              {bom.baselineTotalSewPerimeterCm.toFixed(1)} cm
            </div>
          </div>
          <div className="p-2 rounded-xs bg-white border border-neutral-200">
            <div className="text-[9px] uppercase text-neutral-500">Proposed Sew Perim.</div>
            <div className="font-semibold text-neutral-900">
              {bom.proposedTotalSewPerimeterCm.toFixed(1)} cm ({fmtSigned(bom.sewPerimeterDeltaCm, ' cm', 1)})
            </div>
          </div>
          <div className="p-2 rounded-xs bg-white border border-neutral-200">
            <div className="text-[9px] uppercase text-neutral-500">Advisory Thread</div>
            <div className="font-semibold text-neutral-900">
              {bom.proposedAdvisoryThreadMeters.toFixed(2)} m ({fmtSigned(bom.advisoryThreadDeltaMeters, ' m', 2)})
            </div>
          </div>
          <div className="p-2 rounded-xs bg-amber-50 border border-amber-200">
            <div className="text-[9px] uppercase text-amber-900">Fabric Yield / Cut Area</div>
            <div className="font-semibold text-amber-950">Not Recalculated in TS</div>
          </div>
        </div>

        {bom.pieceEstimates.length > 0 && (
          <div className="overflow-x-auto border border-neutral-200 rounded-xs bg-white">
            <table className="w-full text-left border-collapse font-mono text-[10px]">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-600">
                  <th className="py-1.5 px-2">Piece</th>
                  <th className="py-1.5 px-2 text-right">Mult.</th>
                  <th className="py-1.5 px-2 text-right">Base Perim.</th>
                  <th className="py-1.5 px-2 text-right">Prop. Perim.</th>
                  <th className="py-1.5 px-2 text-right">Δ Thread</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {bom.pieceEstimates.map(pe => (
                  <tr key={pe.pieceId}>
                    <td className="py-1 px-2 font-semibold text-neutral-900">
                      {pe.pieceCode} <span className="font-sans font-normal text-neutral-500">({pe.pieceName})</span>
                    </td>
                    <td className="py-1 px-2 text-right">×{pe.unfoldedMultiplier}</td>
                    <td className="py-1 px-2 text-right tabular-nums">
                      {pe.baselineSewPerimeterCm !== null
                        ? `${pe.baselineSewPerimeterCm.toFixed(1)} cm`
                        : '—'}
                    </td>
                    <td className="py-1 px-2 text-right tabular-nums">
                      {pe.proposedSewPerimeterCm !== null
                        ? `${pe.proposedSewPerimeterCm.toFixed(1)} cm`
                        : '—'}
                    </td>
                    <td className="py-1 px-2 text-right tabular-nums">
                      {fmtSigned(pe.threadDeltaMetersPerGarment, ' m', 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Notch/SA Summary + Fabric Workmanship Advisory */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Fabric Workmanship Advisory Card */}
        <div
          data-testid="mfg-fabric-workmanship-card"
          className="rounded-xs border border-neutral-200 bg-white p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-700">
              <Wrench className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
              <span>Fabric Workmanship Advisory</span>
            </div>
            <span className="px-1.5 py-0.25 rounded-xs bg-amber-50 border border-amber-300 font-mono text-[9px] text-amber-950">
              isLaboratoryCertified: false
            </span>
          </div>

          <div className="text-[11px] font-semibold text-neutral-900">
            {work.fabricName}{' '}
            <span className="font-mono font-normal text-[10px] text-neutral-500">
              ({work.evidenceTier})
            </span>
          </div>

          <dl className="space-y-1.5 text-[10.5px]">
            <div className="p-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
              <dt className="font-mono text-[9px] uppercase text-neutral-500">
                Pre-Wash &amp; Shrinkage ({work.warpShrinkagePct.toFixed(1)}% W /{' '}
                {work.weftShrinkagePct.toFixed(1)}% F)
              </dt>
              <dd className="text-neutral-800 mt-0.5">{work.preWashAdvisory}</dd>
            </div>
            <div className="p-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
              <dt className="font-mono text-[9px] uppercase text-neutral-500">
                Needle &amp; Stitch Advisory
              </dt>
              <dd className="text-neutral-800 mt-0.5">{work.needleRecommendation}</dd>
            </div>
            <div className="p-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
              <dt className="font-mono text-[9px] uppercase text-neutral-500">
                Pressing &amp; Steam Guidance
              </dt>
              <dd className="text-neutral-800 mt-0.5">{work.pressingTemperatureAdvisory}</dd>
            </div>
            <div className="p-1.5 rounded-xs bg-neutral-50 border border-neutral-200">
              <dt className="font-mono text-[9px] uppercase text-neutral-500">
                Directional Behavior
              </dt>
              <dd className="text-neutral-800 mt-0.5">{work.directionalBehaviorSummary}</dd>
            </div>
          </dl>
        </div>

        {/* DEC-11 Quality Control Checkpoints & Notch/SA Deltas */}
        <div
          data-testid="mfg-qc-checkpoints-card"
          className="rounded-xs border border-neutral-200 bg-white p-3 space-y-2"
        >
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-700">
            <ClipboardCheck className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
            <span>DEC-11 QC Checkpoint Reference ({report.qcCheckpoints.length})</span>
          </div>

          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
            {report.qcCheckpoints.map(qc => (
              <div
                key={qc.checkpointId}
                data-testid={`mfg-qc-${qc.checkpointId}`}
                className={`p-2 rounded-xs border space-y-0.5 ${
                  qc.affectedByProposal
                    ? 'border-amber-300 bg-amber-50/50'
                    : 'border-neutral-200 bg-neutral-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[10.5px] text-neutral-900 inline-flex items-center gap-1">
                    {qc.affectedByProposal ? (
                      <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-neutral-500 shrink-0" />
                    )}
                    <span>{qc.checkpointName}</span>
                  </span>
                  <span className="font-mono text-[9.5px] text-neutral-600 shrink-0">
                    {qc.toleranceSpec}
                  </span>
                </div>
                <p className="text-[10px] text-neutral-600 leading-snug">{qc.criterion}</p>
                {qc.proposalAdvisoryNote && (
                  <p className="text-[10px] text-amber-900 font-medium">
                    Proposal Note: {qc.proposalAdvisoryNote}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Baseline Per-Edge SA Schedule, WP-A4 Proposed Overrides & SA Rule Conflicts Footer Summary */}
          {(report.notchDeltas.length > 0 || report.allowanceDeltas.length > 0) && (
            <div
              data-testid="mfg-sa-footer-summary"
              className="pt-1.5 border-t border-neutral-200 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[9.5px] text-neutral-600"
            >
              <span>
                Baseline Per-Edge SA Schedule:{' '}
                {report.allowanceDeltas.reduce((sum, a) => sum + a.baselineSegmentRuleCount, 0)} edge rules
              </span>
              <span>·</span>
              <span>
                WP-A4 Proposed SA Overrides (Unverified):{' '}
                {report.allowanceDeltas.reduce((sum, a) => sum + a.segmentOverrideCount, 0)}
              </span>
              <span>·</span>
              <span
                data-testid="mfg-sa-footer-conflict-count"
                className={
                  report.totalAllowanceConflictCount > 0
                    ? 'px-1 py-0.25 rounded-xs bg-red-50 border border-red-300 text-red-900 font-semibold'
                    : ''
                }
              >
                SA Rule Conflicts: {report.totalAllowanceConflictCount}
              </span>
              <span>·</span>
              <span>
                Stale cut notices:{' '}
                {report.allowanceDeltas.filter(a => a.cutContourPotentiallyStale).length}
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
