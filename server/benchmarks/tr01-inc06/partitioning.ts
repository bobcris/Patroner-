/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { VisionViewRef } from '../../schemas/vision-schemas';
import {
  BenchmarkImageProvenanceRecord,
  DatasetPartition,
  INC06_PROPOSED_RESEARCH_THRESHOLDS
} from './types-and-schemas';

export const DEFAULT_PARTITION_SEED = 'patroner-tr01-inc06-partition-v1';

export interface PartitionRatios {
  readonly development: number;
  readonly validation: number;
  readonly heldOut: number;
}

export const DEFAULT_PARTITION_RATIOS: PartitionRatios = Object.freeze({
  development: 0.2,
  validation: 0.2,
  heldOut: 0.6
});

export interface PartitionAssignmentResult {
  readonly seed: string;
  readonly ratios: PartitionRatios;
  readonly assignments: readonly BenchmarkImageProvenanceRecord[];
  readonly summary: PartitionIntegrityReport;
}

export interface PartitionIntegrityReport {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly totalImages: number;
  readonly totalGarmentGroups: number;
  readonly countsByPartition: Readonly<Record<DatasetPartition, number>>;
  readonly groupCountsByPartition: Readonly<Record<DatasetPartition, number>>;
  readonly actualRatios: Readonly<Record<DatasetPartition, number>>;
  readonly smallSampleLimitation: boolean;
  readonly smallSampleDisclosure: string | null;
}

function deterministicGroupDigest(seed: string, garmentGroupId: string): string {
  return crypto.createHash('sha256').update(`${seed}:${garmentGroupId}`, 'utf8').digest('hex');
}

/**
 * Deterministically assigns `development` (20%), `validation` (20%), and `held_out` (60%)
 * partitions at the garment-group level (`garmentGroupId`), stratified by `targetCategoryBucket`.
 * All photographs of the same garment (front/back/side/detail or near-duplicates) are kept
 * strictly in the same partition to prevent cross-partition data leakage.
 */
export function assignDeterministicPartitions(
  records: readonly BenchmarkImageProvenanceRecord[],
  options?: {
    readonly seed?: string;
    readonly ratios?: PartitionRatios;
  }
): PartitionAssignmentResult {
  const seed = options?.seed ?? DEFAULT_PARTITION_SEED;
  const ratios = options?.ratios ?? DEFAULT_PARTITION_RATIOS;

  const ratioSum = ratios.development + ratios.validation + ratios.heldOut;
  if (Math.abs(ratioSum - 1) > 1e-6) {
    throw new Error(`Partition ratios must sum to 1.0 (received ${ratioSum}).`);
  }

  // Group records by garmentGroupId so all views of one garment move atomically
  const groupsById = new Map<string, BenchmarkImageProvenanceRecord[]>();
  for (const rec of records) {
    const existing = groupsById.get(rec.garmentGroupId);
    if (existing) {
      existing.push(rec);
    } else {
      groupsById.set(rec.garmentGroupId, [rec]);
    }
  }

  // Stratify groups by primary category bucket of first record in group
  const groupsByCategory = new Map<string, string[]>();
  for (const [groupId, items] of groupsById.entries()) {
    const bucket = items[0].targetCategoryBucket;
    const arr = groupsByCategory.get(bucket);
    if (arr) arr.push(groupId);
    else groupsByCategory.set(bucket, [groupId]);
  }

  const groupPartition = new Map<string, DatasetPartition>();
  const sortedCategories = Array.from(groupsByCategory.keys()).sort();

  for (const category of sortedCategories) {
    const groupIds = (groupsByCategory.get(category) ?? []).slice().sort((a, b) => {
      const ha = deterministicGroupDigest(seed, a);
      const hb = deterministicGroupDigest(seed, b);
      return ha.localeCompare(hb);
    });

    const n = groupIds.length;
    if (n === 0) continue;

    // Deterministic allocation prioritizing held_out (60%) when bucket size is small
    let heldOutCount = Math.max(1, Math.round(n * ratios.heldOut));
    if (heldOutCount > n) heldOutCount = n;
    const remaining = n - heldOutCount;
    const devCount = Math.floor(remaining / 2);
    const valCount = remaining - devCount;

    for (let i = 0; i < groupIds.length; i++) {
      const gid = groupIds[i];
      if (i < heldOutCount) {
        groupPartition.set(gid, 'held_out');
      } else if (i < heldOutCount + devCount) {
        groupPartition.set(gid, 'development');
      } else if (i < heldOutCount + devCount + valCount) {
        groupPartition.set(gid, 'validation');
      } else {
        groupPartition.set(gid, 'held_out');
      }
    }
  }

  const assigned: BenchmarkImageProvenanceRecord[] = records.map(rec => ({
    ...rec,
    partition: groupPartition.get(rec.garmentGroupId) ?? 'held_out'
  }));

  const summary = verifyPartitionIntegrity(assigned);
  return {
    seed,
    ratios,
    assignments: assigned,
    summary
  };
}

/**
 * Verifies deterministic partition hygiene:
 * - Every record has a valid partition assignment.
 * - Zero `garmentGroupId` appears in more than one partition.
 * - Zero identical image SHA-256 hash appears across different partitions.
 * - Flags small-sample statistical limitation whenever totalImages < 60.
 */
export function verifyPartitionIntegrity(
  records: readonly BenchmarkImageProvenanceRecord[]
): PartitionIntegrityReport {
  const errors: string[] = [];
  const countsByPartition: Record<DatasetPartition, number> = {
    development: 0,
    validation: 0,
    held_out: 0
  };
  const groupSetsByPartition: Record<DatasetPartition, Set<string>> = {
    development: new Set(),
    validation: new Set(),
    held_out: new Set()
  };

  const groupToPartition = new Map<string, DatasetPartition>();
  const shaToPartition = new Map<string, DatasetPartition>();
  const allGroups = new Set<string>();

  for (const rec of records) {
    allGroups.add(rec.garmentGroupId);
    if (!rec.partition) {
      errors.push(`Image "${rec.imageId}" is missing a deterministic partition assignment.`);
      continue;
    }

    countsByPartition[rec.partition] += 1;
    groupSetsByPartition[rec.partition].add(rec.garmentGroupId);

    const prevGroupPart = groupToPartition.get(rec.garmentGroupId);
    if (prevGroupPart && prevGroupPart !== rec.partition) {
      errors.push(
        `Partition leakage detected: garmentGroupId "${rec.garmentGroupId}" appears in both "${prevGroupPart}" and "${rec.partition}".`
      );
    } else {
      groupToPartition.set(rec.garmentGroupId, rec.partition);
    }

    const prevShaPart = shaToPartition.get(rec.originalSha256);
    if (prevShaPart && prevShaPart !== rec.partition) {
      errors.push(
        `Duplicate image hash leakage detected: SHA-256 ${rec.originalSha256.slice(0, 12)}... appears in both "${prevShaPart}" and "${rec.partition}".`
      );
    } else {
      shaToPartition.set(rec.originalSha256, rec.partition);
    }
  }

  const totalImages = records.length;
  const actualRatios: Record<DatasetPartition, number> = {
    development: totalImages > 0 ? Math.round((countsByPartition.development / totalImages) * 1000) / 1000 : 0,
    validation: totalImages > 0 ? Math.round((countsByPartition.validation / totalImages) * 1000) / 1000 : 0,
    held_out: totalImages > 0 ? Math.round((countsByPartition.held_out / totalImages) * 1000) / 1000 : 0
  };

  const smallSampleLimitation =
    totalImages < INC06_PROPOSED_RESEARCH_THRESHOLDS.minimumTotalDatasetForQualification;
  const smallSampleDisclosure = smallSampleLimitation
    ? `Dataset contains ${totalImages} images (< ${INC06_PROPOSED_RESEARCH_THRESHOLDS.minimumTotalDatasetForQualification} minimum target); statistical conclusions are limited and cannot be represented as universal model accuracy.`
    : null;

  return {
    ok: errors.length === 0,
    errors,
    totalImages,
    totalGarmentGroups: allGroups.size,
    countsByPartition,
    groupCountsByPartition: {
      development: groupSetsByPartition.development.size,
      validation: groupSetsByPartition.validation.size,
      held_out: groupSetsByPartition.held_out.size
    },
    actualRatios,
    smallSampleLimitation,
    smallSampleDisclosure
  };
}

export interface InferenceSafeBenchmarkInput {
  readonly imageId: string;
  readonly relativePath: string;
  readonly format: BenchmarkImageProvenanceRecord['format'];
  readonly viewHints: readonly VisionViewRef[];
  readonly neutralDesignerContext: string;
}

/**
 * Produces a strictly isolated inference payload for the vision pathway.
 * Strips partition names, targetCategoryBucket, garmentGroupId, and ALL human ground-truth labels
 * so held-out evaluation labels remain completely inaccessible to prompts and model inference.
 */
export function createInferenceSafeInput(
  record: BenchmarkImageProvenanceRecord,
  neutralDesignerContext = 'Controlled benchmark evaluation: describe only directly observable garment attributes and mark unobservable attributes as unknown.'
): InferenceSafeBenchmarkInput {
  return Object.freeze({
    imageId: record.imageId,
    relativePath: record.relativePath,
    format: record.format,
    viewHints: Object.freeze([...record.viewTypes]),
    neutralDesignerContext
  });
}
