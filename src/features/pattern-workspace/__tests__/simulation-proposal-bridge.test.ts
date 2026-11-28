/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CONCEPTS } from '../../../domain/design/curated-concepts';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import {
  calibrateConstitutiveMaterial,
  createPendingAc09ToileRecord,
  evaluateAc09ToileRecord,
  runAnalyticalCredibilityBenchmarks
} from '../../../engine/simulation';
import { SOLVER_VERSION } from '../../../engine/simulation/analytical-benchmarks';
import { buildSimulationProposalDivergenceReport } from '../simulation-proposal-bridge';
import {
  createWpBAdvisoryDisclosure,
  WP_B_CONTRACTS_SCHEMA_VERSION,
  type CrossEnvProposalSummary
} from '../contracts/wp-b-shared-contracts';

function makeSummary(overrides: Partial<CrossEnvProposalSummary> = {}): CrossEnvProposalSummary {
  return {
    ...createWpBAdvisoryDisclosure('UNVERIFIED_VISUAL_PROPOSAL'),
    schemaVersion: WP_B_CONTRACTS_SCHEMA_VERSION,
    summaryRevisionKey: 'rev-00000001',
    sourceArtifactRevisionId: 'bodice-1:v1',
    activeSpecId: 'bodice-1',
    activeSpecName: 'Classic Tailored Bodice',
    activeGarmentCategory: 'bodice',
    activeSizeLabel: 'M',
    hasActiveProposal: false,
    editedPieceIds: [],
    editedPieceCodes: [],
    totalActiveOps: 0,
    invalidatedOpCount: 0,
    seamPairCount: 0,
    declarativeSaRuleCount: 0,
    proposedNotchCount: 0,
    proposedDrillCount: 0,
    proposedDartCount: 0,
    productionAnnotationPieceCount: 0,
    cutContourPotentiallyStalePieceIds: [],
    driftStatus: 'aligned',
    driftChangedDimensions: [],
    driftSummaryMessage: 'Aligned.',
    ...overrides
  };
}

test('WP-B4: Baseline simulation bridge discloses baseline-only geometry, AC-09 PENDING lock, and B1-B4 provenance', () => {
  const bodiceSpec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'bodice')!;
  const constitutive = calibrateConstitutiveMaterial(bodiceSpec.fabric);
  const qual = runAnalyticalCredibilityBenchmarks(constitutive);

  const report = buildSimulationProposalDivergenceReport({
    proposalSummary: makeSummary({ hasActiveProposal: false }),
    benchmarkQualification: qual
  });

  assert.equal(report.simulationUsesBaselineGeometryOnly, true);
  assert.equal(report.proposalIncorporatedIntoSimulation, false);
  assert.equal(report.ac09BaselineLocked, true);
  assert.equal(report.ac09Status, 'PENDING');
  assert.equal(report.hasActiveProposalDivergence, false);
  assert.equal(report.isCertified, false);
  assert.equal(report.isProductionReady, false);
  assert.equal(report.externalCadInteroperabilityVerified, false);
  assert.equal(report.cutOffsetSynthesizedInTs, false);
  assert.equal(report.submissionStatus, 'READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED');
  assert.equal(report.solverVersion, SOLVER_VERSION);
  assert.equal(report.benchmarks.length, 4);
  for (const b of report.benchmarks) {
    assert.ok(b.benchmarkId.startsWith('B'));
    assert.ok(b.qualificationBoundary.length > 20);
    assert.ok(b.status === 'PASS' || b.status === 'FAIL');
  }
});

test('WP-B4: Active WP-A proposals surface explicit divergence warning without transferring proposal geometry or altering AC-09 baseline', () => {
  const bodiceSpec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'bodice')!;
  const measurements = STANDARD_SIZING_SYSTEM.sizes.M;

  // Create AC-09 pending record bound to baseline
  const ac09Record = createPendingAc09ToileRecord({
    toileBlockKey: 'bodice-sleeve-v1',
    designSpec: bodiceSpec,
    measurements,
    approvedPatternRevisionId: 'rev-baseline-1',
    poseId: 'CANONICAL_A_POSE'
  });
  const ac09Before = JSON.stringify(ac09Record);
  const evalBefore = evaluateAc09ToileRecord(ac09Record);
  assert.equal(evalBefore.status, 'PENDING');

  const activeSummary = makeSummary({
    hasActiveProposal: true,
    editedPieceIds: ['piece-bodice-front', 'piece-sleeve'],
    editedPieceCodes: ['BOD-F', 'SLV'],
    totalActiveOps: 4,
    driftStatus: 'source-changed-proposal-stale',
    driftChangedDimensions: ['measurement']
  });

  const report = buildSimulationProposalDivergenceReport({
    proposalSummary: activeSummary,
    benchmarkQualification: null
  });

  assert.equal(report.hasActiveProposalDivergence, true);
  assert.deepEqual(report.editedPieceCodes, ['BOD-F', 'SLV']);
  assert.equal(report.activeProposalOpCount, 4);
  assert.equal(report.measurementOrSpecDrifted, true);
  assert.equal(report.simulationUsesBaselineGeometryOnly, true);
  assert.equal(report.proposalIncorporatedIntoSimulation, false);
  assert.equal(report.ac09BaselineLocked, true);
  assert.equal(report.ac09Status, 'PENDING');
  assert.match(report.disclosureText, /NOT been incorporated/i);
  assert.match(report.ac09Explanation, /PENDING/i);

  // Fallback benchmark provenance when no live qual report passed
  assert.equal(report.benchmarks.length, 4);
  assert.ok(report.benchmarks.every(b => b.status === 'UNASSESSED'));

  // AC-09 record remains strictly immutable and PENDING
  assert.equal(JSON.stringify(ac09Record), ac09Before);
  assert.equal(evaluateAc09ToileRecord(ac09Record).status, 'PENDING');
});
