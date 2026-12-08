/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DatasetAtelierStoreData,
  RightsClearanceState
} from './types';
import { computeReviewComparison, summarizeGarmentEvidence } from './rules';

export interface DatasetFunnelStage {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly pctOfActive: number;
}

export interface RightsClearanceBreakdownItem {
  readonly state: RightsClearanceState;
  readonly label: string;
  readonly count: number;
}

export interface ReviewerAgreementSummary {
  readonly dualReviewedGarments: number;
  readonly totalComparedFields: number;
  readonly agreedFields: number;
  readonly conflictFields: number;
  readonly missingFields: number;
  readonly agreementRatePct: number | null;
}

export interface DatasetIntelligenceSummary {
  readonly activeGarmentCount: number;
  readonly funnel: readonly DatasetFunnelStage[];
  readonly rightsBreakdown: readonly RightsClearanceBreakdownItem[];
  readonly reviewerAgreement: ReviewerAgreementSummary;
  readonly splitDistribution: Readonly<Record<'unassigned' | 'development' | 'qualification' | 'holdout', number>>;
  readonly e3ApprovedPatternCount: number;
  readonly aiReconstructionPatternCount: number;
}

const RIGHTS_LABELS: Readonly<Record<RightsClearanceState, string>> = Object.freeze({
  'cleared-owned': 'Cleared — Workshop Owned',
  'pending-verification': 'Pending Verification',
  restricted: 'Restricted',
  withdrawn: 'Withdrawn',
  unknown: 'Unknown'
});

/**
 * Computes strictly truthful Dataset Intelligence metrics from persisted PGQ-001 records.
 * Never fabricates scores or rates: returns `null` agreementRatePct when 0 dual-reviewed garments exist.
 */
export function computeDatasetIntelligence(
  store: DatasetAtelierStoreData
): DatasetIntelligenceSummary {
  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');
  const total = activeGarments.length;

  let withRequiredE1 = 0;
  let withDualE2 = 0;
  let adjudicated = 0;
  let withE3Approved = 0;
  let benchmarkEligible = 0;

  const rightsCounts: Record<RightsClearanceState, number> = {
    'cleared-owned': 0,
    'pending-verification': 0,
    restricted: 0,
    withdrawn: 0,
    unknown: 0
  };

  const splitDistribution: Record<'unassigned' | 'development' | 'qualification' | 'holdout', number> = {
    unassigned: 0,
    development: 0,
    qualification: 0,
    holdout: 0
  };

  let dualReviewedGarments = 0;
  let totalComparedFields = 0;
  let agreedFields = 0;
  let conflictFields = 0;
  let missingFields = 0;

  for (const garment of activeGarments) {
    rightsCounts[garment.rightsClearanceState] =
      (rightsCounts[garment.rightsClearanceState] ?? 0) + 1;

    const split = store.benchmarkPartitions[garment.id] ?? 'unassigned';
    splitDistribution[split] = (splitDistribution[split] ?? 0) + 1;

    const summary = summarizeGarmentEvidence(garment, store);
    if (summary.missingRequiredViews.length === 0) withRequiredE1 += 1;
    if (summary.reviewerASubmitted && summary.reviewerBSubmitted) withDualE2 += 1;
    if (summary.adjudicationStatus === 'resolved') adjudicated += 1;
    if (summary.hasE3OriginalApprovedPattern) withE3Approved += 1;
    if (summary.benchmarkEligible) benchmarkEligible += 1;

    const submittedA = store.annotations
      .filter(a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-a' && a.status === 'submitted')
      .sort((a, b) => b.revision - a.revision)[0];
    const submittedB = store.annotations
      .filter(a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-b' && a.status === 'submitted')
      .sort((a, b) => b.revision - a.revision)[0];

    if (submittedA && submittedB) {
      dualReviewedGarments += 1;
      const diff = computeReviewComparison(submittedA, submittedB);
      totalComparedFields += diff.fields.length;
      agreedFields += diff.agreedCount;
      conflictFields += diff.conflictCount;
      missingFields += diff.missingCount;
    }
  }

  const pct = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 100));

  const funnel: DatasetFunnelStage[] = [
    { id: 'registered', label: 'Registered Active Garments', count: total, pctOfActive: total > 0 ? 100 : 0 },
    { id: 'e1-complete', label: 'Required E1 Views (Front/Back/Detail)', count: withRequiredE1, pctOfActive: pct(withRequiredE1) },
    { id: 'e2-dual', label: 'Dual Independent E2 Reviews Submitted', count: withDualE2, pctOfActive: pct(withDualE2) },
    { id: 'adjudicated', label: 'Adjudicated Consensus Ground Truth', count: adjudicated, pctOfActive: pct(adjudicated) },
    { id: 'e3-linked', label: 'Original Approved E3 Pattern Linked', count: withE3Approved, pctOfActive: pct(withE3Approved) },
    { id: 'benchmark-eligible', label: 'Benchmark Eligible (E1+E2+Rights)', count: benchmarkEligible, pctOfActive: pct(benchmarkEligible) }
  ];

  const rightsBreakdown: RightsClearanceBreakdownItem[] = (
    ['cleared-owned', 'pending-verification', 'restricted', 'withdrawn', 'unknown'] as const
  ).map(state => ({
    state,
    label: RIGHTS_LABELS[state],
    count: rightsCounts[state]
  }));

  const e3ApprovedPatternCount = store.technicalPatterns.filter(
    p => p.authorityLevel === 'E3_ORIGINAL_APPROVED'
  ).length;
  const aiReconstructionPatternCount = store.technicalPatterns.filter(
    p => p.authorityLevel === 'AI_RECONSTRUCTION_NON_GROUND_TRUTH'
  ).length;

  return {
    activeGarmentCount: total,
    funnel,
    rightsBreakdown,
    reviewerAgreement: {
      dualReviewedGarments,
      totalComparedFields,
      agreedFields,
      conflictFields,
      missingFields,
      agreementRatePct:
        totalComparedFields > 0 ? Math.round((agreedFields / totalComparedFields) * 100) : null
    },
    splitDistribution,
    e3ApprovedPatternCount,
    aiReconstructionPatternCount
  };
}
