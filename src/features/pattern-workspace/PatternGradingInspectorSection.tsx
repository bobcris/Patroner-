/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B1 — Advisory Grading Nest & Vector Inspector Panel.
 *
 * Displays multi-size visibility toggles, selectable stack alignment anchors,
 * cardinal landmark grade vectors (ΔX, ΔY, magnitude), per-size armhole/ease
 * comparison, base-M WP-A proposal divergence warning, and fail-closed
 * governance disclosure for unsupported categories (P1-3 Skirt grading).
 *
 * View-only controls here NEVER write to Board, Geometry Proposal, or Viewport undo stacks.
 */

import React from 'react';
import { AlertTriangle, Compass, Eye, EyeOff, Layers } from 'lucide-react';
import type {
  GradeNestStackAnchor,
  GradedNestAnalysisReport
} from './contracts/wp-b-shared-contracts';
import { GRADE_NEST_ANCHOR_OPTIONS } from './grading-nest-analysis';

const SIZE_SWATCH: Readonly<Record<string, string>> = {
  XS: '#9333ea',
  S: '#2563eb',
  M: '#16a34a',
  L: '#d97706',
  XL: '#dc2626',
  XXL: '#7c3aed'
};

export interface PatternGradingInspectorSectionProps {
  readonly report: GradedNestAnalysisReport;
  readonly enabledGradingSizes: Readonly<Record<string, boolean>>;
  readonly onToggleGradingSize: (size: string) => void;
  readonly stackAnchor: GradeNestStackAnchor;
  readonly onChangeStackAnchor: (anchor: GradeNestStackAnchor) => void;
  readonly showCardinalVectors: boolean;
  readonly onToggleCardinalVectors: () => void;
  readonly compareToSize: string | null;
  readonly onChangeCompareToSize: (size: string | null) => void;
}

export const PatternGradingInspectorSection: React.FC<PatternGradingInspectorSectionProps> =
  React.memo(
    ({
      report,
      enabledGradingSizes,
      onToggleGradingSize,
      stackAnchor,
      onChangeStackAnchor,
      showCardinalVectors,
      onToggleCardinalVectors,
      compareToSize,
      onChangeCompareToSize
    }) => {
      if (!report.supported) {
        return (
          <section
            data-testid="grading-inspector-unsupported"
            className="space-y-2.5 text-xs"
          >
            <div className="flex items-center gap-1.5 font-semibold text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Grading Unavailable — Fail Closed</span>
            </div>
            <p className="p-2.5 rounded-xs border border-amber-300 bg-amber-50 text-[11px] text-amber-950 leading-relaxed">
              {report.unsupportedReason}
            </p>
            <div className="text-[10px] font-mono text-neutral-500 space-y-0.5">
              <div>Category: {report.category} · P1-3 Authorized: false</div>
              <div>isProductionReady: false · M02d: BLOCKED (Gate Auth-2 CLOSED)</div>
            </div>
          </section>
        );
      }

      const activeTargetSize =
        compareToSize ??
        report.cardinalVectors[0]?.toSize ??
        report.availableSizes.find(s => s !== report.baseSize) ??
        null;

      return (
        <div className="space-y-3.5 text-xs" data-testid="inspector-atelier-grading">
          {/* Authority Disclosure Header */}
          <section className="space-y-1.5 border-b border-neutral-200 pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-neutral-600" />
                <h3 className="text-xs font-semibold text-neutral-900">
                  Advisory Graded Nest (Bodice)
                </h3>
              </div>
              <span className="font-mono text-[10px] font-semibold text-neutral-600">
                Base {report.baseSize} · {report.visibleSizes.length}/{report.availableSizes.length}
              </span>
            </div>
            <p className="text-[10px] text-neutral-600 leading-snug">
              Visualization of C0-Legacy regenerated Bodice sizes (XS–XXL). Non-authoritative
              preview (isProductionReady: false; P1-3 Skirt grading NOT AUTHORIZED).
            </p>
          </section>

          {/* Base-M WP-A Proposal Divergence Warning */}
          {report.baseProposalDivergence.hasDivergence && (
            <div
              data-testid="grading-proposal-divergence-warning"
              className="p-2.5 rounded-xs border border-rose-300 bg-rose-50/90 text-[11px] text-rose-950 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold text-rose-900">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Base-{report.baseProposalDivergence.baseSize} Proposal Divergence</span>
              </div>
              <p className="text-[10.5px] leading-snug">
                {report.baseProposalDivergence.disclosureMessage}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5 font-mono text-[10px]">
                {Object.entries(report.baseProposalDivergence.perimeterDeltaByPieceCode).map(
                  ([code, delta]) => (
                    <span
                      key={code}
                      className="px-1.5 py-0.5 rounded-xs bg-white border border-rose-200 text-rose-900"
                    >
                      {code}: Δ{delta >= 0 ? '+' : ''}
                      {delta.toFixed(2)} cm
                    </span>
                  )
                )}
              </div>
            </div>
          )}

          {/* Stack Alignment Anchor Selector (5 Modes) */}
          <section className="space-y-1.5" data-testid="grading-anchor-selector">
            <label
              htmlFor="grading-stack-anchor-select"
              className="text-[11px] font-semibold text-neutral-600 flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-neutral-500" />
              <span>Stack Alignment Anchor</span>
            </label>
            <select
              id="grading-stack-anchor-select"
              data-testid="grading-stack-anchor-select"
              value={stackAnchor}
              onChange={e => onChangeStackAnchor(e.target.value as GradeNestStackAnchor)}
              className="w-full px-2 py-1.5 rounded-xs border border-neutral-300 bg-white text-[11px] text-neutral-900 cursor-pointer"
            >
              {GRADE_NEST_ANCHOR_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-neutral-500">
              {GRADE_NEST_ANCHOR_OPTIONS.find(o => o.id === stackAnchor)?.description}
            </p>
          </section>

          {/* Independent Size Visibility Toggles */}
          <section className="space-y-1.5" data-testid="grading-size-toggles">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-neutral-600">
                Available Sizes ({report.availableSizes.join('–')})
              </span>
              <span className="text-[10px] text-neutral-500">Click to toggle</span>
            </div>
            <div className="space-y-1">
              {report.sizeMetrics.map(m => {
                const isOn = Boolean(enabledGradingSizes[m.size]);
                return (
                  <button
                    key={m.size}
                    type="button"
                    data-testid={`grading-size-toggle-${m.size}`}
                    aria-pressed={isOn}
                    onClick={() => onToggleGradingSize(m.size)}
                    className={`w-full px-2 py-1.5 rounded-xs border text-left flex items-center justify-between transition-colors cursor-pointer ${
                      isOn
                        ? 'bg-white border-neutral-300 text-neutral-900'
                        : 'bg-neutral-50 border-neutral-200 text-neutral-400'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: SIZE_SWATCH[m.size] ?? '#18181b' }}
                      />
                      <span className="font-semibold">
                        {m.size}
                        {m.isBaseSize ? ' ★' : ''}
                      </span>
                      <span className="text-[10px] text-neutral-500">
                        B {m.bustCm} · W {m.waistCm} cm
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 font-mono text-[10px]">
                      {m.capEaseCm !== null && (
                        <span className="text-neutral-600">
                          Ease {m.capEaseCm >= 0 ? '+' : ''}
                          {m.capEaseCm.toFixed(2)}
                        </span>
                      )}
                      {isOn ? (
                        <Eye className="w-3 h-3 text-neutral-600" />
                      ) : (
                        <EyeOff className="w-3 h-3 text-neutral-400" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Per-Size Armhole & Ease Comparison Table */}
          <section className="pt-2.5 border-t border-neutral-200 space-y-1.5">
            <h4 className="text-[11px] font-semibold text-neutral-600">
              Per-Size Armhole &amp; Cap Ease Comparison
            </h4>
            <div className="overflow-x-auto border border-neutral-200 rounded-xs bg-white">
              <table className="w-full text-[10px] font-mono tabular-nums">
                <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <tr>
                    <th className="px-1.5 py-1 text-left">Size</th>
                    <th className="px-1.5 py-1 text-right">Armhole</th>
                    <th className="px-1.5 py-1 text-right">Cap</th>
                    <th className="px-1.5 py-1 text-right">Ease</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {report.sizeMetrics.map(m => (
                    <tr key={m.size} className={m.isBaseSize ? 'bg-emerald-50/40 font-semibold' : ''}>
                      <td className="px-1.5 py-1 text-neutral-900">{m.size}</td>
                      <td className="px-1.5 py-1 text-right text-neutral-700">
                        {m.bodiceArmholeTotalCm !== null ? `${m.bodiceArmholeTotalCm.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-1.5 py-1 text-right text-neutral-700">
                        {m.sleeveCapTotalCm !== null ? `${m.sleeveCapTotalCm.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-1.5 py-1 text-right text-neutral-900">
                        {m.capEaseCm !== null
                          ? `${m.capEaseCm >= 0 ? '+' : ''}${m.capEaseCm.toFixed(2)}${m.capEasePct !== null ? ` (${m.capEasePct.toFixed(1)}%)` : ''}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Cardinal Grade-Vector Inspector */}
          <section
            className="pt-2.5 border-t border-neutral-200 space-y-2"
            data-testid="grading-cardinal-vectors-panel"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold text-neutral-600">
                Cardinal Grade Vectors ({report.baseSize} → {activeTargetSize ?? '—'})
              </h4>
              <button
                type="button"
                data-testid="grading-toggle-vectors-btn"
                aria-pressed={showCardinalVectors}
                onClick={onToggleCardinalVectors}
                className={`px-2 py-0.5 rounded-xs border text-[10px] font-medium cursor-pointer transition-colors ${
                  showCardinalVectors
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-neutral-700 border-neutral-300'
                }`}
              >
                {showCardinalVectors ? 'Vectors On' : 'Vectors Off'}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="grading-compare-size-select" className="text-[10px] text-neutral-500">
                Compare {report.baseSize} to:
              </label>
              <select
                id="grading-compare-size-select"
                data-testid="grading-compare-size-select"
                value={activeTargetSize ?? ''}
                onChange={e => onChangeCompareToSize(e.target.value || null)}
                className="px-1.5 py-0.5 rounded-xs border border-neutral-300 bg-white text-[10.5px] font-mono text-neutral-900 cursor-pointer"
              >
                {report.availableSizes
                  .filter(sz => sz !== report.baseSize)
                  .map(sz => (
                    <option key={sz} value={sz}>
                      {sz}
                    </option>
                  ))}
              </select>
            </div>

            <div className="max-h-44 overflow-y-auto border border-neutral-200 rounded-xs bg-white divide-y divide-neutral-100">
              {report.cardinalVectors.map(vec => (
                <div
                  key={vec.vectorId}
                  className="px-2 py-1 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums"
                >
                  <span className="truncate text-neutral-800">
                    <span className="font-semibold text-neutral-900">{vec.pieceCode}</span> ·{' '}
                    {vec.landmarkLabel}
                  </span>
                  <span className="shrink-0 text-teal-800">
                    ΔX {vec.dxCm >= 0 ? '+' : ''}
                    {vec.dxCm.toFixed(2)} · ΔY {vec.dyCm >= 0 ? '+' : ''}
                    {vec.dyCm.toFixed(2)} · |v| {vec.magnitudeCm.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {report.unavailableDataNotes.length > 0 && (
            <div className="p-2 rounded-xs bg-neutral-50 border border-neutral-200 text-[10px] text-neutral-600 space-y-0.5">
              <div className="font-semibold text-neutral-700">Unavailable Source Data Notes</div>
              {report.unavailableDataNotes.map((note, idx) => (
                <div key={idx}>• {note}</div>
              ))}
            </div>
          )}
        </div>
      );
    }
  );

PatternGradingInspectorSection.displayName = 'PatternGradingInspectorSection';
