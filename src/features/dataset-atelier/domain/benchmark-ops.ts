/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BenchmarkSplitName,
  DatasetAtelierStoreData,
  DatasetSnapshotRecord,
  GarmentDatasetCategory
} from './types';
import { PGQ_001_CATEGORY_TARGETS, summarizeGarmentEvidence } from './rules';

export interface CategorySplitMatrixRow {
  readonly category: GarmentDatasetCategory;
  readonly label: string;
  readonly target: number;
  readonly development: number;
  readonly qualification: number;
  readonly holdout: number;
  readonly unassigned: number;
  readonly totalActive: number;
  readonly eligibleActive: number;
}

export interface StratifiedPartitionProposal {
  readonly proposedAssignments: Readonly<Record<string, BenchmarkSplitName>>;
  readonly proposedChanges: readonly {
    readonly garmentId: string;
    readonly displayName: string;
    readonly category: GarmentDatasetCategory;
    readonly split: Exclude<BenchmarkSplitName, 'unassigned'>;
  }[];
  readonly skippedIneligibleCount: number;
  readonly preservedExistingCount: number;
}

export interface SnapshotDiffSummary {
  readonly olderId: string;
  readonly newerId: string;
  readonly olderLabel: string;
  readonly newerLabel: string;
  readonly manifestChanged: boolean;
  readonly totalGarmentsDelta: number;
  readonly eligibleGarmentsDelta: number;
  readonly evidenceImagesDelta: number;
  readonly partitionDeltas: Readonly<Record<BenchmarkSplitName, number>>;
}

/**
 * Computes a truthful Category x Benchmark Split matrix from persisted active garments.
 */
export function computeCategorySplitMatrix(
  store: DatasetAtelierStoreData
): readonly CategorySplitMatrixRow[] {
  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');

  return PGQ_001_CATEGORY_TARGETS.map(targetInfo => {
    const inCategory = activeGarments.filter(g => g.category === targetInfo.category);
    let development = 0;
    let qualification = 0;
    let holdout = 0;
    let unassigned = 0;
    let eligibleActive = 0;

    for (const g of inCategory) {
      const split = store.benchmarkPartitions[g.id] ?? 'unassigned';
      if (split === 'development') development += 1;
      else if (split === 'qualification') qualification += 1;
      else if (split === 'holdout') holdout += 1;
      else unassigned += 1;

      if (summarizeGarmentEvidence(g, store).benchmarkEligible) {
        eligibleActive += 1;
      }
    }

    return {
      category: targetInfo.category,
      label: targetInfo.label,
      target: targetInfo.targetCount,
      development,
      qualification,
      holdout,
      unassigned,
      totalActive: inCategory.length,
      eligibleActive
    };
  });
}

/**
 * Deterministically proposes garment-level stratified assignments (default 60/20/20)
 * strictly for currently unassigned benchmark-eligible garments, preserving all existing
 * split assignments and guaranteeing zero cross-split garment leakage.
 */
export function proposeStratifiedPartitions(
  store: DatasetAtelierStoreData,
  ratios: { readonly development: number; readonly qualification: number; readonly holdout: number } = {
    development: 0.6,
    qualification: 0.2,
    holdout: 0.2
  }
): StratifiedPartitionProposal {
  const proposedAssignments: Record<string, BenchmarkSplitName> = {
    ...store.benchmarkPartitions
  };
  const proposedChanges: {
    readonly garmentId: string;
    readonly displayName: string;
    readonly category: GarmentDatasetCategory;
    readonly split: Exclude<BenchmarkSplitName, 'unassigned'>;
  }[] = [];

  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');
  let skippedIneligibleCount = 0;
  let preservedExistingCount = 0;

  const eligibleUnassignedByCategory = new Map<GarmentDatasetCategory, typeof activeGarments>();

  for (const g of activeGarments) {
    const current = store.benchmarkPartitions[g.id] ?? 'unassigned';
    if (current !== 'unassigned') {
      preservedExistingCount += 1;
      continue;
    }
    const summary = summarizeGarmentEvidence(g, store);
    if (!summary.benchmarkEligible) {
      skippedIneligibleCount += 1;
      continue;
    }
    const bucket = eligibleUnassignedByCategory.get(g.category) ?? [];
    bucket.push(g);
    eligibleUnassignedByCategory.set(g.category, bucket);
  }

  // Track running global counts per category so repeated stratified runs stay balanced
  const ratioSum = Math.max(0.001, ratios.development + ratios.qualification + ratios.holdout);
  const norm = {
    development: ratios.development / ratioSum,
    qualification: ratios.qualification / ratioSum,
    holdout: ratios.holdout / ratioSum
  };

  for (const [category, garments] of eligibleUnassignedByCategory.entries()) {
    const sorted = [...garments].sort((a, b) => a.id.localeCompare(b.id));
    const counts = {
      development: activeGarments.filter(
        g => g.category === category && proposedAssignments[g.id] === 'development'
      ).length,
      qualification: activeGarments.filter(
        g => g.category === category && proposedAssignments[g.id] === 'qualification'
      ).length,
      holdout: activeGarments.filter(
        g => g.category === category && proposedAssignments[g.id] === 'holdout'
      ).length
    };

    for (const garment of sorted) {
      const nextTotal = counts.development + counts.qualification + counts.holdout + 1;
      const deficits: readonly {
        readonly split: Exclude<BenchmarkSplitName, 'unassigned'>;
        readonly deficit: number;
      }[] = [
        { split: 'development', deficit: nextTotal * norm.development - counts.development },
        { split: 'qualification', deficit: nextTotal * norm.qualification - counts.qualification },
        { split: 'holdout', deficit: nextTotal * norm.holdout - counts.holdout }
      ];

      const best = deficits.reduce((acc, item) => (item.deficit > acc.deficit ? item : acc), deficits[0]);
      counts[best.split] += 1;
      proposedAssignments[garment.id] = best.split;
      proposedChanges.push({
        garmentId: garment.id,
        displayName: garment.displayName,
        category: garment.category,
        split: best.split
      });
    }
  }

  return {
    proposedAssignments,
    proposedChanges,
    skippedIneligibleCount,
    preservedExistingCount
  };
}

/**
 * Compares two immutable dataset snapshots to report exact record and partition deltas.
 */
export function compareDatasetSnapshots(
  older: DatasetSnapshotRecord,
  newer: DatasetSnapshotRecord
): SnapshotDiffSummary {
  const splits: readonly BenchmarkSplitName[] = [
    'unassigned',
    'development',
    'qualification',
    'holdout'
  ];
  const partitionDeltas = {} as Record<BenchmarkSplitName, number>;
  for (const split of splits) {
    partitionDeltas[split] =
      (newer.partitionSummary[split] ?? 0) - (older.partitionSummary[split] ?? 0);
  }

  return {
    olderId: older.id,
    newerId: newer.id,
    olderLabel: older.label,
    newerLabel: newer.label,
    manifestChanged: older.manifestSha256 !== newer.manifestSha256,
    totalGarmentsDelta: newer.totalGarments - older.totalGarments,
    eligibleGarmentsDelta: newer.eligibleGarments - older.eligibleGarments,
    evidenceImagesDelta: newer.totalEvidenceImages - older.totalEvidenceImages,
    partitionDeltas
  };
}
