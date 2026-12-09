/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { X, ShieldAlert } from 'lucide-react';
import {
  Ac09PhysicalToileRecord,
  Ac09ToileBlockKey,
  calibrateConstitutiveMaterial,
  createPendingAc09ToileRecord,
  evaluateAc09ToileRecord,
  runAnalyticalCredibilityBenchmarks
} from '../../engine/simulation';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { useOptionalPatternProposalSummary } from '../pattern-workspace/PatternProposalSummaryContext';
import { buildSimulationProposalDivergenceReport } from '../pattern-workspace/simulation-proposal-bridge';
import { SimulationProposalAdvisoryBanner } from '../pattern-workspace/SimulationProposalAdvisoryBanner';
import { BenchmarkQualificationCard } from '../pattern-workspace/BenchmarkQualificationCard';
import { Ac09PhysicalValidationPanel } from '../simulation/Ac09PhysicalValidationPanel';
import { useSimulationRuntime } from './runtime/SimulationRuntimeContext';

/**
 * NP2-W3 Slide-Over Drawer for Analytical Benchmarks (B1–B4) & AC-09 Physical Validation.
 * Keeps the 3D simulation canvas dominant above the fold while preserving 100% of
 * M06 / WP-B4 governance disclosures and AC-09 physical toile validation workflows.
 */
export const FitBenchmarksDrawer: React.FC = React.memo(() => {
  const { currentSpec, measurements, workspaceBundle } = useProjectWorkspace();
  const { setEnvironment } = useViewportInteraction();
  const proposalSummary = useOptionalPatternProposalSummary();
  const sim = useSimulationRuntime();

  const canonicalPoseId: 'CANONICAL_A_POSE' | 'ARM_FORWARD_45' | 'SEATED_90' =
    sim.poseId === 'ARM_FORWARD_45' || sim.poseId === 'SEATED_90'
      ? sim.poseId
      : 'CANONICAL_A_POSE';

  const defaultBlock: Ac09ToileBlockKey =
    currentSpec.garmentCategory === 'bodice' ? 'bodice-sleeve-v1' : 'skirt-block-v1';
  const [activeBlock, setActiveBlock] = useState<Ac09ToileBlockKey>(defaultBlock);
  const [ac09Records, setAc09Records] = useState<Record<Ac09ToileBlockKey, Ac09PhysicalToileRecord>>(
    () => ({
      'skirt-block-v1': createPendingAc09ToileRecord({
        toileBlockKey: 'skirt-block-v1',
        designSpec: currentSpec,
        measurements,
        patternPieces: currentSpec.garmentCategory === 'skirt' ? [...workspaceBundle.pieces] : undefined,
        approvedPatternRevisionId: workspaceBundle.liveSnapshot?.revisionId,
        poseId: canonicalPoseId
      }),
      'bodice-sleeve-v1': createPendingAc09ToileRecord({
        toileBlockKey: 'bodice-sleeve-v1',
        designSpec: currentSpec,
        measurements,
        assemblyResult:
          currentSpec.garmentCategory === 'bodice'
            ? workspaceBundle.assemblyResult ?? undefined
            : undefined,
        patternPieces: currentSpec.garmentCategory === 'bodice' ? [...workspaceBundle.pieces] : undefined,
        approvedPatternRevisionId: workspaceBundle.liveSnapshot?.revisionId,
        poseId: canonicalPoseId
      })
    })
  );

  // Only compute B1-B4 analytical benchmarks when drawer is open (keeps viewport mount lightweight)
  const benchmarkQualification = useMemo(() => {
    if (!sim.benchmarksDrawerOpen) return null;
    const mat = calibrateConstitutiveMaterial(currentSpec.fabric);
    return runAnalyticalCredibilityBenchmarks(mat);
  }, [sim.benchmarksDrawerOpen, currentSpec.fabric]);

  const divergenceReport = useMemo(
    () =>
      buildSimulationProposalDivergenceReport({
        proposalSummary: proposalSummary?.summary ?? null,
        benchmarkQualification
      }),
    [proposalSummary?.summary, benchmarkQualification]
  );

  const activeRecord = ac09Records[activeBlock];
  const activeEvaluation = useMemo(
    () => evaluateAc09ToileRecord(activeRecord),
    [activeRecord]
  );

  if (!sim.benchmarksDrawerOpen) return null;

  return (
    <div
      data-testid="sim3d-benchmarks-drawer-backdrop"
      className="fixed inset-0 z-40 flex justify-end bg-neutral-950/35"
      onClick={e => {
        if (e.target === e.currentTarget) {
          sim.setBenchmarksDrawerOpen(false);
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Analytical Benchmarks and AC-09 Physical Validation"
        data-testid="sim3d-benchmarks-drawer"
        className="w-full max-w-4xl h-full bg-[#F5F4F0] border-l border-neutral-300 shadow-2xl flex flex-col overflow-hidden"
      >
        <header className="h-11 px-4 bg-white border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
            <h2 className="text-xs font-semibold text-neutral-900 truncate">
              Analytical Benchmarks (B1–B4) &amp; AC-09 Physical Validation
            </h2>
            <span className="px-1.5 py-0.5 rounded-xs border border-amber-300 bg-amber-50 font-mono text-[10px] font-semibold text-amber-950">
              AC-09: {activeEvaluation.status}
            </span>
          </div>
          <button
            type="button"
            data-testid="sim3d-close-benchmarks-btn"
            onClick={() => sim.setBenchmarksDrawerOpen(false)}
            aria-label="Close benchmarks and AC-09 drawer"
            className="p-1 rounded-xs text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <SimulationProposalAdvisoryBanner
            report={divergenceReport}
            onReturnToPatternAtelier={() => {
              sim.setBenchmarksDrawerOpen(false);
              setEnvironment('pattern-atelier');
            }}
            onInspectPayloadV3={proposalSummary?.openPayloadV3Drawer}
          />

          <BenchmarkQualificationCard report={divergenceReport} />

          <Ac09PhysicalValidationPanel
            activeBlock={activeBlock}
            onSelectBlock={setActiveBlock}
            record={activeRecord}
            evaluation={activeEvaluation}
            currentSpec={currentSpec}
            onUpdateRecord={updater =>
              setAc09Records(prev => ({
                ...prev,
                [activeBlock]: updater(prev[activeBlock])
              }))
            }
            onResetPending={() =>
              setAc09Records(prev => ({
                ...prev,
                [activeBlock]: createPendingAc09ToileRecord({
                  toileBlockKey: activeBlock,
                  designSpec: currentSpec,
                  measurements,
                  patternPieces: [...workspaceBundle.pieces],
                  approvedPatternRevisionId: workspaceBundle.liveSnapshot?.revisionId,
                  poseId: canonicalPoseId
                })
              }))
            }
          />
        </div>
      </section>
    </div>
  );
});

FitBenchmarksDrawer.displayName = 'FitBenchmarksDrawer';
