/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B4 — 3D Simulation Proposal Divergence & AC-09 Advisory Bridge Engine.
 *
 * Strictly read-only advisory bridge informing Simulation & Production views
 * when unverified WP-A proposals diverge from the baseline C0-Legacy geometry
 * rendered in `SimulationFitPanel`.
 *
 * ABSOLUTE RESTRICTIONS (WP-B4, ADR-001, AC-09):
 * - NEVER feeds WP-A proposal geometry into `cloth-solver.ts` or `fit-evaluator.ts`.
 * - NEVER modifies `cloth-solver.ts`, material constitutive equations, or AC-09 records.
 * - AC-09 remains strictly `PENDING` and locked to its approved baseline snapshot.
 * - Surfaces B1–B4 benchmark provenance honestly without claiming DEC-02 or physical accuracy.
 */

import { SOLVER_VERSION } from '../../engine/simulation/analytical-benchmarks';
import type { ClothSolverQualificationReport } from '../../engine/simulation/simulation-types';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  WP_B_LEGACY_ADVISORY_TIER,
  type AnalyticalBenchmarkProvenanceEntry,
  type CrossEnvProposalSummary,
  type SimulationProposalDivergenceReport
} from './contracts/wp-b-shared-contracts';

const DEFAULT_BENCHMARK_BOUNDARIES: Readonly<Record<string, string>> = {
  B1_UNIAXIAL_MEMBRANE:
    'Linear orthotropic 2D CST membrane tension check only; does not qualify nonlinear large-strain fabric response or physical wearer fit.',
  B2_CANTILEVER_BENDING:
    'Prototype cantilever drape bending reference check only; real woven/knit hysteresis and seam-stiffness interactions remain unassessed.',
  B3_CATENARY_CURVE:
    'Static catenary profile convergence check only; dynamic motion, friction, and garment-to-body slip remain outside browser prototype scope.',
  B4_MESH_CONVERGENCE:
    'Refinement convergence check on synthetic strip mesh only; does not substitute for DEC-02 authoritative solver or AC-09 physical toile validation.'
};

export interface BuildSimulationProposalDivergenceInput {
  readonly proposalSummary: CrossEnvProposalSummary | null;
  readonly benchmarkQualification?: ClothSolverQualificationReport | null;
}

/**
 * Pure deterministic WP-B4 bridge report builder.
 */
export function buildSimulationProposalDivergenceReport(
  input: BuildSimulationProposalDivergenceInput
): SimulationProposalDivergenceReport {
  const summary = input.proposalSummary;
  const qual = input.benchmarkQualification ?? null;

  const hasActiveProposalDivergence = Boolean(summary?.hasActiveProposal);
  const editedPieceCodes = summary?.editedPieceCodes ?? [];
  const activeProposalOpCount = summary?.totalActiveOps ?? 0;
  const measurementOrSpecDrifted = Boolean(
    summary && summary.driftStatus !== 'aligned'
  );

  const benchmarks: AnalyticalBenchmarkProvenanceEntry[] = qual
    ? qual.benchmarks.map(b => ({
        benchmarkId: b.benchmarkId,
        name: b.title,
        status: b.passed ? 'PASS' : 'FAIL',
        metricSummary: `Measured ${b.measuredValue.toFixed(3)} vs Analytical ${b.analyticalValue.toFixed(3)} ${b.unit} (err ${b.errorValue.toFixed(3)} ${b.errorUnit}, tol ≤ ${b.toleranceLimit})`,
        qualificationBoundary:
          DEFAULT_BENCHMARK_BOUNDARIES[b.benchmarkId] ??
          'Prototype analytical reference benchmark only; not authoritative DEC-02 or AC-09 certification.'
      }))
    : [
        {
          benchmarkId: 'B1_UNIAXIAL_MEMBRANE',
          name: 'B1 — Uniaxial Membrane Tension',
          status: 'UNASSESSED',
          metricSummary: 'Not yet evaluated in active simulation case.',
          qualificationBoundary: DEFAULT_BENCHMARK_BOUNDARIES.B1_UNIAXIAL_MEMBRANE
        },
        {
          benchmarkId: 'B2_CANTILEVER_BENDING',
          name: 'B2 — Cantilever Bending',
          status: 'UNASSESSED',
          metricSummary: 'Not yet evaluated in active simulation case.',
          qualificationBoundary: DEFAULT_BENCHMARK_BOUNDARIES.B2_CANTILEVER_BENDING
        },
        {
          benchmarkId: 'B3_CATENARY_CURVE',
          name: 'B3 — Catenary Curve',
          status: 'UNASSESSED',
          metricSummary: 'Not yet evaluated in active simulation case.',
          qualificationBoundary: DEFAULT_BENCHMARK_BOUNDARIES.B3_CATENARY_CURVE
        },
        {
          benchmarkId: 'B4_MESH_CONVERGENCE',
          name: 'B4 — Mesh Convergence',
          status: 'UNASSESSED',
          metricSummary: 'Not yet evaluated in active simulation case.',
          qualificationBoundary: DEFAULT_BENCHMARK_BOUNDARIES.B4_MESH_CONVERGENCE
        }
      ];

  const solverVersion = qual?.solverVersion ?? SOLVER_VERSION;

  const disclosureText = hasActiveProposalDivergence
    ? `Displayed 3D prototype drape uses unedited C0-Legacy baseline geometry ONLY. Active WP-A proposals (${activeProposalOpCount} op(s)${editedPieceCodes.length > 0 ? ` on ${editedPieceCodes.join(', ')}` : ''}) have NOT been incorporated into the 3D simulation or AC-09 physical validation baseline.`
    : 'Displayed 3D prototype drape uses C0-Legacy baseline geometry only. Browser CST-XPBD drape is non-authoritative (DEC-02 deferred; AC-09 physical toile validation remains PENDING).';

  return {
    ...createWpBAdvisoryDisclosure(WP_B_LEGACY_ADVISORY_TIER, disclosureText),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    simulationUsesBaselineGeometryOnly: true,
    proposalIncorporatedIntoSimulation: false,
    ac09BaselineLocked: true,
    ac09Status: 'PENDING',
    hasActiveProposalDivergence,
    editedPieceCodes: [...editedPieceCodes],
    activeProposalOpCount,
    measurementOrSpecDrifted,
    solverVersion,
    solverAuthorityNote:
      'Browser prototype CST-XPBD solver (C0-Legacy M06). Analytical benchmarks B1–B4 verify internal solver consistency on simplified strips only — they do not establish DEC-02 solver authority, physical garment accuracy, or AC-09 physical toile compliance.',
    benchmarks,
    ac09Explanation:
      'AC-09 physical toile validation remains strictly PENDING and bound to the baseline pattern revision snapshot. Client-side WP-A/WP-B visual proposals are unverified 2D drafts and can never modify recorded physical toile measurements or approve AC-09 criteria.'
  };
}
