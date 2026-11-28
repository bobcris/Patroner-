/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, ArrowUpRight, Info, ShieldCheck } from 'lucide-react';
import type { SimulationProposalDivergenceReport } from './contracts/wp-b-shared-contracts';

export interface SimulationProposalAdvisoryBannerProps {
  readonly report: SimulationProposalDivergenceReport;
  readonly onReturnToPatternAtelier?: () => void;
  readonly onInspectPayloadV3?: () => void;
}

export const SimulationProposalAdvisoryBanner: React.FC<SimulationProposalAdvisoryBannerProps> = ({
  report,
  onReturnToPatternAtelier,
  onInspectPayloadV3
}) => {
  const hasDivergence = report.hasActiveProposalDivergence || report.measurementOrSpecDrifted;

  return (
    <div
      data-testid="wpb4-simulation-advisory-banner"
      className={`border p-3 text-xs ${
        hasDivergence
          ? 'border-amber-400 bg-amber-50/90 text-amber-950'
          : 'border-stone-300 bg-stone-50 text-stone-800'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {hasDivergence ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-stone-600" />
          )}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold uppercase tracking-wider text-[10px]">
                {hasDivergence
                  ? '3D Simulation Uses Baseline Geometry Only — Active Pattern Proposal Not Applied'
                  : '3D Prototype Drape Geometry Source: C0-Legacy Baseline Only'}
              </span>
              <span className="border border-stone-400/70 bg-white/80 px-1.5 py-0.5 font-mono text-[9px] uppercase text-stone-800">
                AC-09: {report.ac09Status} (BASELINE LOCKED)
              </span>
            </div>

            <p className="text-[11px] leading-relaxed opacity-90">
              {hasDivergence ? (
                <>
                  {report.activeProposalOpCount > 0 ? (
                    <>
                      Pattern Atelier has{' '}
                      <span className="font-mono font-semibold">{report.activeProposalOpCount}</span> active proposal
                      operation{report.activeProposalOpCount === 1 ? '' : 's'}
                    </>
                  ) : (
                    <>Pattern Atelier has unverified sew-contour proposal edits</>
                  )}
                  {report.editedPieceCodes.length > 0 && (
                    <>
                      {' '}
                      affecting <span className="font-mono font-semibold">{report.editedPieceCodes.join(', ')}</span>
                    </>
                  )}
                  . Unverified TypeScript proposals are never transferred into the CST-XPBD 3D solver mesh.
                </>
              ) : (
                <>
                  The interactive 3D CST-XPBD prototype evaluates only the baseline pattern block. Unverified Pattern
                  Atelier edits are never silently meshed into 3D simulation.
                </>
              )}
            </p>

            <div className="flex items-center gap-1.5 text-[10px] opacity-80">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>{report.ac09Explanation}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onInspectPayloadV3 && hasDivergence && (
            <button
              type="button"
              onClick={onInspectPayloadV3}
              className="border border-amber-700 bg-white px-2 py-1 text-[10px] font-medium text-amber-950 hover:bg-amber-100"
            >
              Inspect Payload v3
            </button>
          )}
          {onReturnToPatternAtelier && (
            <button
              type="button"
              onClick={onReturnToPatternAtelier}
              className="flex items-center gap-1 border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] font-medium text-white hover:bg-stone-800"
            >
              <span>Pattern Atelier</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
