/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CheckCircle2, HelpCircle, ShieldAlert, XCircle } from 'lucide-react';
import type { SimulationProposalDivergenceReport } from './contracts/wp-b-shared-contracts';

export interface BenchmarkQualificationCardProps {
  readonly report: SimulationProposalDivergenceReport;
}

export const BenchmarkQualificationCard: React.FC<BenchmarkQualificationCardProps> = ({
  report
}) => {
  return (
    <section
      data-testid="wpb4-benchmark-qualification-card"
      className="space-y-2.5 border border-stone-200 bg-white p-3 text-stone-800"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-200 pb-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-900">
            WP-B4 Analytical Benchmark Provenance (B1–B4) & AC-09 Boundary
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-stone-500">
            Solver: {report.solverVersion} · Status: Prototype Analytical Software Suite
          </div>
        </div>
        <span className="border border-amber-400 bg-amber-50 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-amber-900">
          AC-09: {report.ac09Status}
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-stone-600">{report.solverAuthorityNote}</p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {report.benchmarks.map(entry => (
          <div
            key={entry.benchmarkId}
            data-testid={`wpb4-benchmark-${entry.benchmarkId}`}
            className="border border-stone-200 bg-stone-50/70 p-2 text-[11px]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                {entry.status === 'PASS' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                ) : entry.status === 'FAIL' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
                ) : (
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                )}
                <span className="font-mono text-[10px]">{entry.benchmarkId}</span>
                <span className="truncate text-[11px]">{entry.name}</span>
              </div>
              <span
                className={`border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                  entry.status === 'PASS'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : entry.status === 'FAIL'
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : 'border-stone-300 bg-stone-100 text-stone-700'
                }`}
              >
                {entry.status}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-stone-700">{entry.metricSummary}</div>
            <div className="mt-1 text-[10px] leading-snug text-stone-500">
              {entry.qualificationBoundary}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-2 border-t border-stone-200 pt-2 text-[10px] text-stone-600">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
        <div>
          <span className="font-semibold text-stone-800">Hardware Qualification Separation: </span>
          {report.ac09Explanation}
        </div>
      </div>
    </section>
  );
};
