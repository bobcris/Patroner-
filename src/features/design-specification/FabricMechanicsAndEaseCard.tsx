/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C2 — Unified Six-Fabric Mechanics & Fabric-Adapted Ease Clarity Card.
 *
 * Displays directional shrinkage, stretch, GSM, caliper thickness, molding factor,
 * explicit evidence-tier disclosure (illustrative reference priors vs lab-tested),
 * and fabric-adapted circumference + sleeve cap ease calculations from `ease-engine.ts`.
 *
 * Supports both full mode (for `DesignSpecificationView`) with optional 6-fabric selector
 * (including `ponte-roma`) and compact mode (for `MeasurementWorkspace`).
 */

import React from 'react';
import { AlertTriangle, Beaker, Layers, Sparkles } from 'lucide-react';
import type { FabricProperty } from '../../types';
import { BRIDGED_FABRIC_CATALOG } from '../../domain/design/fabric-catalog-bridge';
import type { FabricEaseClaritySummary } from '../pattern-workspace/contracts/wp-c-shared-contracts';

export interface FabricMechanicsAndEaseCardProps {
  readonly summary: FabricEaseClaritySummary;
  readonly onSelectFabric?: (fabric: FabricProperty) => void;
  readonly compact?: boolean;
}

function fmtCm(val: number | null, signed = false): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = signed && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)} cm`;
}

export const FabricMechanicsAndEaseCard: React.FC<FabricMechanicsAndEaseCardProps> = ({
  summary,
  onSelectFabric,
  compact = false
}) => {
  return (
    <div
      data-testid={compact ? 'fabric-ease-clarity-compact' : 'fabric-mechanics-ease-card'}
      className="rounded-xs border border-neutral-200 bg-white p-3 space-y-3 text-xs text-neutral-800"
    >
      {/* Header & Evidence Tier */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-neutral-700 shrink-0" />
            <h4 className="font-semibold text-[12px] text-neutral-900">
              {compact
                ? 'Fabric-Adapted Ease Summary'
                : 'Fabric Mechanics & Fabric-Adapted Ease Clarity'}
            </h4>
          </div>
          <p className="text-[10.5px] text-neutral-600">
            Active Textile: <strong className="text-neutral-900">{summary.fabricName}</strong> (
            {summary.composition}) · Ease Profile:{' '}
            <span className="font-mono uppercase">{summary.easeProfile}</span>
          </p>
        </div>

        <span
          data-testid="fabric-evidence-tier-badge"
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border font-mono text-[9.5px] shrink-0 ${
            summary.isLaboratoryCalibrated
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
              : 'bg-amber-50 text-amber-950 border-amber-300'
          }`}
        >
          <Beaker className="w-3 h-3 shrink-0" />
          <span>{summary.evidenceTierLabel}</span>
        </span>
      </div>

      {/* Unified Six-Fabric Selector (Full mode when onSelectFabric provided) */}
      {!compact && onSelectFabric && (
        <div className="space-y-1.5" data-testid="unified-six-fabric-selector">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Canonical 6-Fabric Catalog (Single Source · D-C2)
            </span>
            <span className="font-mono text-[9.5px] text-neutral-500">
              {BRIDGED_FABRIC_CATALOG.length} Fabrics Synchronized
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {BRIDGED_FABRIC_CATALOG.map(entry => {
              const selected = entry.baseFabric.id === summary.fabricId;
              return (
                <button
                  key={entry.baseFabric.id}
                  type="button"
                  data-testid={`fabric-catalog-option-${entry.baseFabric.id}`}
                  aria-pressed={selected}
                  onClick={() => onSelectFabric(entry.baseFabric)}
                  className={`text-left p-2 rounded-xs border transition-colors cursor-pointer space-y-0.5 ${
                    selected
                      ? 'bg-neutral-900 text-white border-neutral-900'
                      : 'bg-neutral-50/70 text-neutral-800 border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <div className="text-[10.5px] font-semibold leading-tight truncate">
                    {entry.baseFabric.name}
                  </div>
                  <div
                    className={`font-mono text-[9px] truncate ${
                      selected ? 'text-neutral-300' : 'text-neutral-500'
                    }`}
                  >
                    {entry.enhancedFabric.gsm} g/m² · {entry.baseFabric.stretch} stretch
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Physical & Directional Mechanics Strip */}
      <div
        data-testid="fabric-mechanics-metrics"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5"
      >
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">GSM / Caliper</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.gsm} g/m² · {summary.thicknessMm.toFixed(2)} mm
          </div>
        </div>
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">Warp Shrink</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.warpShrinkagePct.toFixed(1)}%
          </div>
        </div>
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">Weft Shrink</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.weftShrinkagePct.toFixed(1)}%
          </div>
        </div>
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">Warp / Weft Stretch</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.warpStretchPct.toFixed(1)}% / {summary.weftStretchPct.toFixed(1)}%
          </div>
        </div>
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">Bias Stretch</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.biasStretchPct.toFixed(1)}%
          </div>
        </div>
        <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70">
          <div className="font-mono text-[9px] uppercase text-neutral-500">Molding Factor</div>
          <div className="font-mono text-[11px] font-semibold text-neutral-900">
            {summary.moldingFactor.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Fabric-Adapted Circumference Ease Breakdown Table */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Fabric-Adapted Circumference Ease (Advisory · ease-engine)
          </span>
        </div>
        <div className="overflow-x-auto border border-neutral-200 rounded-xs">
          <table className="w-full text-left border-collapse font-mono text-[10px]">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-600">
                <th className="py-1.5 px-2 font-semibold">Girth</th>
                <th className="py-1.5 px-2 font-semibold text-right">Body</th>
                <th className="py-1.5 px-2 font-semibold text-right">Total Ease</th>
                <th className="py-1.5 px-2 font-semibold text-right">Finished</th>
                {!compact && (
                  <>
                    <th className="py-1.5 px-2 font-semibold text-right">Stretch Ded.</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Pre-Shrink Cut</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {summary.dimensions.map(dim => (
                <tr key={dim.dimension} data-testid={`fabric-ease-row-${dim.dimension}`}>
                  <td className="py-1.5 px-2 font-semibold text-neutral-900">{dim.label}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">
                    {dim.bodyMeasurementCm.toFixed(1)} cm
                  </td>
                  {dim.status === 'available' ? (
                    <>
                      <td className="py-1.5 px-2 text-right tabular-nums text-indigo-800 font-semibold">
                        {fmtCm(dim.totalAppliedEaseCm, true)}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums font-semibold text-neutral-900">
                        {fmtCm(dim.finishedGarmentDimensionCm)}
                      </td>
                      {!compact && (
                        <>
                          <td className="py-1.5 px-2 text-right tabular-nums text-neutral-600">
                            {fmtCm(dim.stretchDeductionCm, true)}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-neutral-700">
                            {fmtCm(dim.preShrinkCuttingDimensionCm)}
                          </td>
                        </>
                      )}
                    </>
                  ) : (
                    <td
                      colSpan={compact ? 2 : 4}
                      className="py-1.5 px-2 text-amber-800 font-sans text-[10px]"
                    >
                      {dim.unavailableReason ?? 'Unavailable'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sleeve Cap Ease Adaptation (Bodice only) */}
      {summary.sleeveCapEase && (
        <div
          data-testid="fabric-sleeve-cap-ease"
          className="p-2 rounded-xs border border-indigo-200 bg-indigo-50/50 space-y-0.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
            <span className="font-semibold text-indigo-950 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-indigo-700" />
              Sleeve Cap Ease ({summary.sleeveCapEase.strategy})
            </span>
            <span className="font-bold text-indigo-900">
              {summary.sleeveCapEase.adaptedCapEaseCm.toFixed(2)} cm (range{' '}
              {summary.sleeveCapEase.minCapEaseCm.toFixed(1)}–
              {summary.sleeveCapEase.maxCapEaseCm.toFixed(1)} cm)
            </span>
          </div>
          <p className="text-[10px] text-indigo-900/90 leading-snug">
            {summary.sleeveCapEase.crimpCapacityDescription}
          </p>
        </div>
      )}

      {/* Handling Notes & Audit Warnings (Full mode) */}
      {!compact && (summary.handlingNotes.length > 0 || summary.auditWarnings.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {summary.handlingNotes.length > 0 && (
            <div className="p-2 rounded-xs border border-neutral-200 bg-neutral-50/70 space-y-1">
              <div className="font-mono text-[9.5px] font-semibold uppercase text-neutral-600">
                Atelier Handling Notes
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-neutral-700">
                {summary.handlingNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.auditWarnings.length > 0 && (
            <div className="p-2 rounded-xs border border-amber-200 bg-amber-50/60 space-y-1">
              <div className="font-mono text-[9.5px] font-semibold uppercase text-amber-900 inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-amber-700" />
                Evidence & Calibration Disclosure
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-amber-900">
                {summary.auditWarnings.map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
