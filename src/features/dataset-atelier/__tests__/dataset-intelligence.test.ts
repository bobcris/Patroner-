/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDatasetIntelligence } from '../domain/intelligence';
import { ANNOTATION_TAXONOMY, createEmptyObservationMap } from '../domain/rules';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type AnnotationRecord,
  type DatasetAtelierStoreData,
  type GarmentRecord
} from '../domain/types';

function makeStore(): DatasetAtelierStoreData {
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

function makeGarment(id: string): GarmentRecord {
  const now = '2026-12-08T00:00:00.000Z';
  return {
    id,
    datasetId: 'PGQ-001',
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    recordVersion: 1,
    category: 'dresses',
    subtype: 'Wrap Midi Dress',
    collectionId: null,
    displayName: `Garment ${id}`,
    description: '',
    physicalSizeLabel: 'EU 38',
    sizeLabelState: 'recorded',
    knownMeasurements: [],
    ownershipBasis: 'workshop-owned',
    ownerReference: 'Rack A',
    ownershipNotes: '',
    rightsClearanceState: 'cleared-owned',
    lifecycleState: 'active',
    createdAt: now,
    createdBy: 'Operator',
    updatedAt: now,
    updatedBy: 'Operator',
    history: []
  };
}

test('DA-INTELLIGENCE: Empty store returns strictly zero counts and null agreement rate (zero fabrication)', () => {
  const intel = computeDatasetIntelligence(makeStore());
  assert.equal(intel.activeGarmentCount, 0);
  assert.equal(intel.reviewerAgreement.dualReviewedGarments, 0);
  assert.equal(intel.reviewerAgreement.agreementRatePct, null);
  assert.equal(intel.splitDistribution.unassigned, 0);
  assert.equal(intel.funnel.every(stage => stage.count === 0 && stage.pctOfActive === 0), true);
});

test('DA-INTELLIGENCE: Dual independent submissions compute truthful inter-reviewer agreement and split metrics', () => {
  const g1 = makeGarment('PGQ-001-DR-001');
  const obsA = createEmptyObservationMap();
  const obsB = createEmptyObservationMap();
  obsA.silhouette = { value: 'A-line', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };
  obsB.silhouette = { value: 'Column', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };

  const mkAnn = (slot: 'reviewer-a' | 'reviewer-b', obs: typeof obsA): AnnotationRecord => ({
    id: `ann_${slot}`,
    datasetId: 'PGQ-001',
    garmentId: g1.id,
    evidenceLevel: 'E2_HUMAN_SUBMITTED',
    reviewerSlot: slot,
    reviewerName: slot,
    revision: 1,
    status: 'submitted',
    locked: true,
    observations: obs,
    regionMarkers: [],
    reviewerComments: '',
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
    submittedAt: '2026-12-08T00:00:00.000Z'
  });

  const store: DatasetAtelierStoreData = {
    ...makeStore(),
    garments: [g1],
    annotations: [mkAnn('reviewer-a', obsA), mkAnn('reviewer-b', obsB)],
    benchmarkPartitions: { [g1.id]: 'qualification' }
  };

  const intel = computeDatasetIntelligence(store);
  assert.equal(intel.activeGarmentCount, 1);
  assert.equal(intel.reviewerAgreement.dualReviewedGarments, 1);
  assert.equal(intel.reviewerAgreement.conflictFields, 1);
  assert.equal(intel.reviewerAgreement.agreedFields, ANNOTATION_TAXONOMY.length - 1);
  assert.equal(intel.reviewerAgreement.agreementRatePct, 95);
  assert.equal(intel.splitDistribution.qualification, 1);
  assert.equal(intel.rightsBreakdown.find(r => r.state === 'cleared-owned')?.count, 1);
});
