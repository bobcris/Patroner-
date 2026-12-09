/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAcceptAllAgreedDecisions,
  computeGraphVisibilityFilter,
  computePatternVaultSummary,
  computeReviewQueue,
  DEFAULT_GRAPH_LAYER_FILTERS
} from '../domain/workflow-ops';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type DatasetAtelierStoreData,
  type FieldComparisonResult,
  type GarmentRecord,
  type TechnicalPatternRecord
} from '../domain/types';
import { createEmptyObservationMap } from '../domain/rules';

function emptyStore(): DatasetAtelierStoreData {
  const now = '2026-12-09T00:00:00.000Z';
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
  const ts = '2026-12-09T00:00:00.000Z';
  return {
    id,
    datasetId: 'PGQ-001',
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    recordVersion: 1,
    category: 'dresses',
    subtype: 'tailored',
    collectionId: null,
    displayName: `Garment ${id}`,
    description: '',
    physicalSizeLabel: 'M',
    sizeLabelState: 'recorded',
    knownMeasurements: [],
    ownershipBasis: 'workshop-owned',
    ownerReference: 'RACK-1',
    ownershipNotes: '',
    rightsClearanceState: 'cleared-owned',
    lifecycleState: 'active',
    createdAt: ts,
    createdBy: 'curator',
    updatedAt: ts,
    updatedBy: 'curator',
    history: []
  };
}

test('WORKFLOW-OPS: computeReviewQueue classifies active garments truthfully across all 4 stages', () => {
  const ts = '2026-12-09T01:00:00.000Z';
  const obsA = {
    ...createEmptyObservationMap(),
    silhouette: {
      value: 'A-line',
      status: 'observed' as const,
      confidence: 'high' as const,
      evidenceIds: [],
      note: ''
    }
  };
  const obsBConflict = {
    ...createEmptyObservationMap(),
    silhouette: {
      value: 'Column',
      status: 'observed' as const,
      confidence: 'medium' as const,
      evidenceIds: [],
      note: ''
    }
  };

  const store: DatasetAtelierStoreData = {
    ...emptyStore(),
    garments: [
      makeGarment('PGQ-001-DR-001'), // needs assignment
      makeGarment('PGQ-001-DR-002'), // assigned both, awaiting reviews
      makeGarment('PGQ-001-DR-003'), // both submitted with conflict -> ready-to-adjudicate
      makeGarment('PGQ-001-DR-004') // adjudicated
    ],
    reviewAssignments: [
      {
        id: 'ra-2',
        datasetId: 'PGQ-001',
        garmentId: 'PGQ-001-DR-002',
        reviewerA: {
          slot: 'reviewer-a',
          reviewerUserId: 'u-a',
          reviewerName: 'Alice',
          status: 'assigned',
          latestAnnotationId: null,
          submittedAnnotationId: null,
          submittedAt: null
        },
        reviewerB: {
          slot: 'reviewer-b',
          reviewerUserId: 'u-b',
          reviewerName: 'Bob',
          status: 'assigned',
          latestAnnotationId: null,
          submittedAnnotationId: null,
          submittedAt: null
        },
        isolationPolicyNote: '',
        createdAt: ts,
        updatedAt: ts
      }
    ],
    annotations: [
      {
        id: 'ann-3-a',
        datasetId: 'PGQ-001',
        garmentId: 'PGQ-001-DR-003',
        evidenceLevel: 'E2_HUMAN_SUBMITTED',
        reviewerSlot: 'reviewer-a',
        reviewerName: 'Alice',
        revision: 1,
        status: 'submitted',
        locked: true,
        observations: obsA,
        regionMarkers: [],
        reviewerComments: '',
        createdAt: ts,
        updatedAt: ts,
        submittedAt: ts
      },
      {
        id: 'ann-3-b',
        datasetId: 'PGQ-001',
        garmentId: 'PGQ-001-DR-003',
        evidenceLevel: 'E2_HUMAN_SUBMITTED',
        reviewerSlot: 'reviewer-b',
        reviewerName: 'Bob',
        revision: 1,
        status: 'submitted',
        locked: true,
        observations: obsBConflict,
        regionMarkers: [],
        reviewerComments: '',
        createdAt: ts,
        updatedAt: ts,
        submittedAt: ts
      }
    ],
    adjudications: [
      {
        id: 'adj-4',
        datasetId: 'PGQ-001',
        garmentId: 'PGQ-001-DR-004',
        evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH',
        reviewerASubmissionId: 'ann-4-a',
        reviewerBSubmissionId: 'ann-4-b',
        status: 'resolved',
        disagreementCount: 0,
        adjudicatorName: 'Chief Adjudicator',
        summaryJustification: 'Locked',
        decisions: {},
        createdAt: ts,
        resolvedAt: ts
      }
    ]
  };

  const queue = computeReviewQueue(store);
  assert.equal(queue.totalActive, 4);
  assert.equal(queue.counts['needs-assignment'], 1);
  assert.equal(queue.counts['awaiting-reviews'], 1);
  assert.equal(queue.counts['ready-to-adjudicate'], 1);
  assert.equal(queue.counts.adjudicated, 1);

  // Ready-to-adjudicate should be prioritized first
  assert.equal(queue.items[0].garmentId, 'PGQ-001-DR-003');
  assert.equal(queue.items[0].conflictCount, 1);
});

test('WORKFLOW-OPS: buildAcceptAllAgreedDecisions locks only agreed rows and never touches conflicts', () => {
  const fields: FieldComparisonResult[] = [
    {
      fieldKey: 'silhouette',
      label: 'Silhouette',
      outcome: 'agreed',
      reviewerA: { value: 'A-line', status: 'observed', confidence: 'high', evidenceIds: [], note: '' },
      reviewerB: { value: 'A-line', status: 'observed', confidence: 'high', evidenceIds: [], note: '' }
    },
    {
      fieldKey: 'collar',
      label: 'Collar',
      outcome: 'conflict',
      reviewerA: { value: 'Notched lapel', status: 'observed', confidence: 'high', evidenceIds: [], note: '' },
      reviewerB: { value: 'Shawl collar', status: 'observed', confidence: 'high', evidenceIds: [], note: '' }
    }
  ];

  const { nextDecisions, acceptedCount } = buildAcceptAllAgreedDecisions(fields, {});
  assert.equal(acceptedCount, 1);
  assert.equal(nextDecisions.silhouette?.finalValue, 'A-line');
  assert.equal(nextDecisions.collar, undefined);
});

test('WORKFLOW-OPS: computeGraphVisibilityFilter hides disabled semantic layers and prunes orphaned edges', () => {
  const nodes = [
    { id: 'dataset:PGQ-001', type: 'dataset' },
    { id: 'garment:G1', type: 'garment' },
    { id: 'evidence:E1', type: 'evidence-image' },
    { id: 'pattern:P1', type: 'technical-pattern' },
    { id: 'annotation:A1', type: 'annotation' }
  ];
  const edges = [
    { id: 'e0', source: 'dataset:PGQ-001', target: 'garment:G1' },
    { id: 'e1', source: 'garment:G1', target: 'evidence:E1' },
    { id: 'e2', source: 'garment:G1', target: 'pattern:P1' },
    { id: 'e3', source: 'garment:G1', target: 'annotation:A1' }
  ];

  const filtered = computeGraphVisibilityFilter(nodes, edges, {
    ...DEFAULT_GRAPH_LAYER_FILTERS,
    'e1-evidence': false,
    'e2-reviews': false
  });
  assert.deepEqual(
    filtered.visibleNodes.map(n => n.id),
    ['dataset:PGQ-001', 'garment:G1', 'pattern:P1']
  );
  assert.deepEqual(
    filtered.visibleEdges.map(e => e.id),
    ['e0', 'e2']
  );
});

test('WORKFLOW-OPS: computePatternVaultSummary separates E3 ground truth from AI reconstructions cleanly', () => {
  const ts = '2026-12-09T00:00:00.000Z';
  const base: Omit<TechnicalPatternRecord, 'id' | 'classification' | 'authorityLevel' | 'isE3GroundTruth' | 'sourceFormat' | 'sha256'> = {
    datasetId: 'PGQ-001',
    garmentId: 'G1',
    nativePreviewSupported: false,
    originalFileName: 'block.pdf',
    fileSizeBytes: 1024,
    revision: 'v1.0',
    sourceAttribution: 'Workshop',
    approvalState: 'approved',
    approvalDate: '2026-12-01',
    sizeRange: '34-44',
    units: 'cm',
    seamAllowanceMetadata: '1cm',
    grainlineNotchMetadata: 'CF',
    technicalDocumentation: '',
    createdAt: ts,
    createdBy: 'curator',
    fileUrl: null
  };

  const summary = computePatternVaultSummary([
    {
      ...base,
      id: 'p1',
      classification: 'original-approved-production',
      authorityLevel: 'E3_ORIGINAL_APPROVED',
      isE3GroundTruth: true,
      sourceFormat: 'pdf',
      sha256: 'abc123'
    },
    {
      ...base,
      id: 'p2',
      classification: 'ai-generated-reconstruction',
      authorityLevel: 'AI_RECONSTRUCTION_NON_GROUND_TRUTH',
      isE3GroundTruth: false,
      sourceFormat: 'dxf',
      sha256: null
    }
  ]);

  assert.equal(summary.totalCount, 2);
  assert.equal(summary.e3OriginalApprovedCount, 1);
  assert.equal(summary.aiReconstructionCount, 1);
  assert.equal(summary.shaVerifiedFileCount, 1);
  assert.equal(summary.metadataOnlyCount, 1);
  assert.equal(summary.formatCounts.pdf, 1);
  assert.equal(summary.formatCounts.dxf, 1);
});
