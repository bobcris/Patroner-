/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareDatasetSnapshots,
  computeCategorySplitMatrix,
  proposeStratifiedPartitions
} from '../domain/benchmark-ops';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type DatasetAtelierStoreData,
  type DatasetSnapshotRecord,
  type GarmentDatasetCategory,
  type GarmentRecord
} from '../domain/types';
import { createEmptyObservationMap } from '../domain/rules';

function createEmptyDatasetStore(): DatasetAtelierStoreData {
  const now = '2026-12-08T00:00:00.000Z';
  return {
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    dataset: {
      id: 'PGQ-001',
      name: 'PATRONER OWNED GARMENT BENCHMARK',
      version: '1.0',
      schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
      purpose: 'Owned garment reference dataset',
      ownershipBasis: 'Workshop-owned',
      createdAt: now,
      updatedAt: now
    },
    collections: [],
    garments: [],
    evidenceImages: [],
    technicalPatterns: [],
    reviewAssignments: [],
    annotations: [],
    adjudications: [],
    aiSuggestions: [],
    customEdges: [],
    benchmarkPartitions: {},
    snapshots: [],
    benchmarkRuns: [],
    auditEvents: []
  };
}

function makeEligibleGarment(
  id: string,
  category: GarmentDatasetCategory,
  index: number
): GarmentRecord {
  const ts = `2026-12-08T00:00:0${index}.000Z`;
  return {
    id,
    datasetId: 'PGQ-001',
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    recordVersion: 1,
    category,
    subtype: 'tailored',
    collectionId: null,
    displayName: `Owned Garment ${id}`,
    description: 'Owned workshop reference garment',
    physicalSizeLabel: 'M',
    sizeLabelState: 'recorded',
    knownMeasurements: [],
    ownershipBasis: 'workshop-owned',
    ownerReference: `RACK-${index}`,
    ownershipNotes: 'Verified workshop property',
    rightsClearanceState: 'cleared-owned',
    lifecycleState: 'active',
    createdAt: ts,
    createdBy: 'test-curator',
    updatedAt: ts,
    updatedBy: 'test-curator',
    history: []
  };
}

function attachEligibility(store: DatasetAtelierStoreData, garmentId: string): DatasetAtelierStoreData {
  const ts = '2026-12-08T01:00:00.000Z';
  const views = ['front', 'back', 'detail'] as const;
  return {
    ...store,
    evidenceImages: [
      ...store.evidenceImages,
      ...views.map((viewType, idx) => ({
        id: `img-${garmentId}-${idx}`,
        datasetId: 'PGQ-001',
        garmentId,
        evidenceLevel: 'E1' as const,
        revision: 1,
        viewType,
        originalFileName: `${garmentId}-${viewType}.jpg`,
        detectedMimeType: 'image/jpeg' as const,
        width: 1200,
        height: 1600,
        pixelCount: 1200 * 1600,
        originalSizeBytes: 2048,
        originalSha256: `${garmentId}-${viewType}-sha256`,
        previewSizeBytes: 1024,
        previewSha256: `${garmentId}-${viewType}-preview-sha256`,
        previewMetadataStripped: true,
        sourceIdentity: 'Workshop',
        captureDate: '2026-12-08',
        uploadedAt: ts,
        uploadedBy: 'test-curator',
        rightsDeclaration: 'cleared-owned' as const,
        integrityState: 'verified' as const,
        qualityWarnings: [],
        processingHistory: [],
        originalUrl: `/original/${garmentId}-${viewType}.jpg`,
        previewUrl: `/preview/${garmentId}-${viewType}.jpg`
      }))
    ],
    annotations: [
      ...store.annotations,
      {
        id: `ann-${garmentId}-a`,
        datasetId: 'PGQ-001',
        garmentId,
        evidenceLevel: 'E2_HUMAN_SUBMITTED' as const,
        reviewerSlot: 'reviewer-a',
        reviewerName: 'Reviewer A',
        revision: 1,
        status: 'submitted',
        locked: true,
        observations: createEmptyObservationMap(),
        regionMarkers: [],
        reviewerComments: '',
        createdAt: ts,
        updatedAt: ts,
        submittedAt: ts
      },
      {
        id: `ann-${garmentId}-b`,
        datasetId: 'PGQ-001',
        garmentId,
        evidenceLevel: 'E2_HUMAN_SUBMITTED' as const,
        reviewerSlot: 'reviewer-b',
        reviewerName: 'Reviewer B',
        revision: 1,
        status: 'submitted',
        locked: true,
        observations: createEmptyObservationMap(),
        regionMarkers: [],
        reviewerComments: '',
        createdAt: ts,
        updatedAt: ts,
        submittedAt: ts
      }
    ],
    adjudications: [
      ...store.adjudications,
      {
        id: `adj-${garmentId}`,
        datasetId: 'PGQ-001',
        garmentId,
        evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH' as const,
        reviewerASubmissionId: `ann-${garmentId}-a`,
        reviewerBSubmissionId: `ann-${garmentId}-b`,
        status: 'resolved',
        disagreementCount: 0,
        adjudicatorName: 'Chief Adjudicator',
        summaryJustification: 'Verified in unit test fixture',
        decisions: {},
        createdAt: ts,
        resolvedAt: ts
      }
    ]
  };
}

test('BENCH-OPS: computeCategorySplitMatrix returns 7 PGQ-001 categories with exact split counts', () => {
  const empty = createEmptyDatasetStore();
  const emptyMatrix = computeCategorySplitMatrix(empty);
  assert.equal(emptyMatrix.length, 7);
  assert.equal(
    emptyMatrix.reduce((acc, row) => acc + row.totalActive, 0),
    0
  );

  let populated: DatasetAtelierStoreData = {
    ...empty,
    garments: [
      makeEligibleGarment('PGQ-DR-001', 'dresses', 1),
      makeEligibleGarment('PGQ-DR-002', 'dresses', 2),
      makeEligibleGarment('PGQ-SK-001', 'skirts', 3)
    ],
    benchmarkPartitions: {
      'PGQ-DR-001': 'development',
      'PGQ-SK-001': 'holdout'
    }
  };
  populated = attachEligibility(populated, 'PGQ-DR-001');
  populated = attachEligibility(populated, 'PGQ-DR-002');

  const matrix = computeCategorySplitMatrix(populated);
  const dresses = matrix.find(r => r.category === 'dresses')!;
  const skirts = matrix.find(r => r.category === 'skirts')!;
  assert.equal(dresses.development, 1);
  assert.equal(dresses.unassigned, 1);
  assert.equal(dresses.eligibleActive, 2);
  assert.equal(skirts.holdout, 1);
  assert.equal(skirts.eligibleActive, 0);
});

test('BENCH-OPS: proposeStratifiedPartitions balances eligible garments 60/20/20 while preserving existing assignments and skipping ineligible ones', () => {
  let store = createEmptyDatasetStore();
  const garments = [
    makeEligibleGarment('PGQ-DR-001', 'dresses', 1),
    makeEligibleGarment('PGQ-DR-002', 'dresses', 2),
    makeEligibleGarment('PGQ-DR-003', 'dresses', 3),
    makeEligibleGarment('PGQ-DR-004', 'dresses', 4),
    makeEligibleGarment('PGQ-DR-005', 'dresses', 5),
    makeEligibleGarment('PGQ-DR-006', 'dresses', 6) // left ineligible
  ];
  store = {
    ...store,
    garments,
    benchmarkPartitions: {
      'PGQ-DR-001': 'development'
    }
  };
  for (const id of ['PGQ-DR-001', 'PGQ-DR-002', 'PGQ-DR-003', 'PGQ-DR-004', 'PGQ-DR-005']) {
    store = attachEligibility(store, id);
  }

  const proposal = proposeStratifiedPartitions(store);
  assert.equal(proposal.preservedExistingCount, 1);
  assert.equal(proposal.skippedIneligibleCount, 1);
  assert.equal(proposal.proposedChanges.length, 4);
  assert.equal(proposal.proposedAssignments['PGQ-DR-001'], 'development');
  assert.equal(proposal.proposedAssignments['PGQ-DR-006'], undefined);

  const assignedSplits = Object.values(proposal.proposedAssignments);
  assert.equal(assignedSplits.filter(s => s === 'development').length, 3);
  assert.equal(assignedSplits.filter(s => s === 'qualification').length, 1);
  assert.equal(assignedSplits.filter(s => s === 'holdout').length, 1);
});

test('BENCH-OPS: compareDatasetSnapshots reports truthful positive/negative deltas and SHA changes', () => {
  const s1: DatasetSnapshotRecord = {
    id: 'snap-1',
    datasetId: 'PGQ-001',
    datasetVersion: '1.0',
    label: 'Initial',
    createdAt: '2026-12-08T01:00:00.000Z',
    createdBy: 'test-curator',
    manifestSha256: 'aaaa1111',
    totalGarments: 2,
    eligibleGarments: 1,
    totalEvidenceImages: 6,
    partitionSummary: { unassigned: 1, development: 1, qualification: 0, holdout: 0 },
    qualificationClaimed: false,
    notes: ''
  };
  const s2: DatasetSnapshotRecord = {
    id: 'snap-2',
    datasetId: 'PGQ-001',
    datasetVersion: '1.0',
    label: 'Checkpoint 2',
    createdAt: '2026-12-08T02:00:00.000Z',
    createdBy: 'test-curator',
    manifestSha256: 'bbbb2222',
    totalGarments: 5,
    eligibleGarments: 4,
    totalEvidenceImages: 15,
    partitionSummary: { unassigned: 1, development: 2, qualification: 1, holdout: 1 },
    qualificationClaimed: false,
    notes: 'Added 3 dresses'
  };

  const diff = compareDatasetSnapshots(s1, s2);
  assert.equal(diff.manifestChanged, true);
  assert.equal(diff.totalGarmentsDelta, 3);
  assert.equal(diff.eligibleGarmentsDelta, 3);
  assert.equal(diff.evidenceImagesDelta, 9);
  assert.deepEqual(diff.partitionDeltas, {
    unassigned: 0,
    development: 1,
    qualification: 1,
    holdout: 1
  });
});
