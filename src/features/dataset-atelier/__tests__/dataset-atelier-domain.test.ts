/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNOTATION_TAXONOMY,
  PGQ_001_CATEGORY_TARGETS,
  PGQ_001_TARGET_TOTAL_GARMENTS,
  computeDatasetIntegrityReport,
  computeGraphLayoutPositions,
  computeReviewComparison,
  createEmptyObservationMap,
  generateNextGarmentId,
  isNativePatternPreviewSupported,
  resolvePatternAuthority,
  summarizeGarmentEvidence,
  validateBenchmarkPartitions,
  validateGraphConnection
} from '../domain/rules';
import {
  DATASET_ATELIER_SCHEMA_VERSION,
  type AnnotationRecord,
  type DatasetAtelierStoreData,
  type GarmentRecord
} from '../domain/types';

function makeEmptyStore(): DatasetAtelierStoreData {
  const now = '2026-12-02T00:00:00.000Z';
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

function makeGarment(id: string, category: GarmentRecord['category'] = 'dresses'): GarmentRecord {
  const now = '2026-12-02T00:00:00.000Z';
  return {
    id,
    datasetId: 'PGQ-001',
    schemaVersion: DATASET_ATELIER_SCHEMA_VERSION,
    recordVersion: 1,
    category,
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
    createdBy: 'Atelier Operator',
    updatedAt: now,
    updatedBy: 'Atelier Operator',
    history: []
  };
}

test('DA-DOMAIN: PGQ-001 category collection targets sum cleanly to 70 garments across 7 categories', () => {
  assert.equal(PGQ_001_CATEGORY_TARGETS.length, 7);
  const sum = PGQ_001_CATEGORY_TARGETS.reduce((acc, c) => acc + c.targetCount, 0);
  assert.equal(sum, PGQ_001_TARGET_TOTAL_GARMENTS);
  assert.equal(sum, 70);
  assert.equal(ANNOTATION_TAXONOMY.length, 20);
});

test('DA-DOMAIN: Deterministic garment IDs increment per category without collisions', () => {
  const g1 = makeGarment('PGQ-001-DR-001', 'dresses');
  const g2 = makeGarment('PGQ-001-DR-004', 'dresses');
  const g3 = makeGarment('PGQ-001-CT-001', 'coats');

  assert.equal(generateNextGarmentId('PGQ-001', 'dresses', []), 'PGQ-001-DR-001');
  assert.equal(generateNextGarmentId('PGQ-001', 'dresses', [g1, g2, g3]), 'PGQ-001-DR-005');
  assert.equal(generateNextGarmentId('PGQ-001', 'coats', [g1, g2, g3]), 'PGQ-001-CT-002');
});

test('DA-DOMAIN: Technical Pattern authority strictly isolates Original E3 from AI reconstructions', () => {
  assert.deepEqual(resolvePatternAuthority('original-approved-production'), {
    authorityLevel: 'E3_ORIGINAL_APPROVED',
    isE3GroundTruth: true
  });
  assert.deepEqual(resolvePatternAuthority('original-approval-not-established'), {
    authorityLevel: 'E3_UNVERIFIED_ORIGINAL',
    isE3GroundTruth: false
  });
  assert.deepEqual(resolvePatternAuthority('ai-generated-reconstruction'), {
    authorityLevel: 'AI_RECONSTRUCTION_NON_GROUND_TRUTH',
    isE3GroundTruth: false
  });

  // Security: only validated raster images have native inline preview; SVG/PDF/DXF/AI never inline
  assert.equal(isNativePatternPreviewSupported('raster-png'), true);
  assert.equal(isNativePatternPreviewSupported('svg'), false);
  assert.equal(isNativePatternPreviewSupported('pdf'), false);
  assert.equal(isNativePatternPreviewSupported('dxf'), false);
});

test('DA-DOMAIN: Graph connection validator enforces semantic edges and blocks forbidden authority crossings', () => {
  // Valid relationships
  assert.equal(
    validateGraphConnection({
      sourceId: 'garment:PGQ-001-DR-001',
      sourceKind: 'garment',
      targetId: 'collection:col_1',
      targetKind: 'collection'
    }).valid,
    true
  );

  const aiPatEdge = validateGraphConnection({
    sourceId: 'garment:PGQ-001-DR-001',
    sourceKind: 'garment',
    targetId: 'pattern:pat_ai',
    targetKind: 'technical-pattern',
    targetMeta: { isAiReconstruction: true }
  });
  assert.equal(aiPatEdge.valid, true);
  assert.equal(aiPatEdge.edgeKind, 'garment-has-ai-reconstruction');

  // Forbidden crossings
  const imgToPattern = validateGraphConnection({
    sourceId: 'evidence:ev_1',
    sourceKind: 'evidence-image',
    targetId: 'pattern:pat_1',
    targetKind: 'technical-pattern'
  });
  assert.equal(imgToPattern.valid, false);
  assert.match(imgToPattern.rejectionReason ?? '', /E1 visual evidence and E3 pattern truth/i);

  const reviewerToAdj = validateGraphConnection({
    sourceId: 'reviewer:a',
    sourceKind: 'reviewer',
    targetId: 'adjudication:adj_1',
    targetKind: 'adjudication'
  });
  assert.equal(reviewerToAdj.valid, false);

  const aiToHuman = validateGraphConnection({
    sourceId: 'ai:1',
    sourceKind: 'annotation',
    targetId: 'annotation:ann_1',
    targetKind: 'annotation',
    sourceMeta: { isAiSuggestion: true }
  });
  assert.equal(aiToHuman.valid, false);

  const selfLoop = validateGraphConnection({
    sourceId: 'garment:1',
    sourceKind: 'garment',
    targetId: 'garment:1',
    targetKind: 'garment'
  });
  assert.equal(selfLoop.valid, false);
});

test('DA-DOMAIN: Dual independent review comparison classifies agreed, conflict, missing, and confidence diffs', () => {
  const obsA = createEmptyObservationMap();
  const obsB = createEmptyObservationMap();

  obsA.garmentCategory = { value: 'Dress', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };
  obsB.garmentCategory = { value: 'dress', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };

  obsA.silhouette = { value: 'A-line', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };
  obsB.silhouette = { value: 'Pencil', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };

  obsA.length = { value: 'Midi', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };
  obsB.length = { value: 'Midi', status: 'observed', confidence: 'low', evidenceIds: [], note: '' };

  obsA.closure = { value: 'Concealed back zip', status: 'observed', confidence: 'high', evidenceIds: [], note: '' };
  // obsB.closure left unknown/empty

  const mkAnn = (slot: 'reviewer-a' | 'reviewer-b', observations: typeof obsA): AnnotationRecord => ({
    id: `ann_${slot}`,
    datasetId: 'PGQ-001',
    garmentId: 'PGQ-001-DR-001',
    evidenceLevel: 'E2_HUMAN_SUBMITTED',
    reviewerSlot: slot,
    reviewerName: slot,
    revision: 1,
    status: 'submitted',
    locked: true,
    observations,
    regionMarkers: [],
    reviewerComments: '',
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    submittedAt: '2026-12-02T00:00:00.000Z'
  });

  const diff = computeReviewComparison(mkAnn('reviewer-a', obsA), mkAnn('reviewer-b', obsB));
  assert.equal(diff.conflictCount, 1);
  assert.equal(diff.missingCount, 1);
  assert.equal(diff.confidenceDiffCount, 1);
  assert.equal(diff.agreedCount, ANNOTATION_TAXONOMY.length - 3);
});

test('DA-DOMAIN: Integrity report, benchmark partition validation, and auto-layout presets work on empty and populated stores', () => {
  const empty = makeEmptyStore();
  const emptyReport = computeDatasetIntegrityReport(empty);
  assert.equal(emptyReport.totalGarments, 0);
  assert.equal(emptyReport.exportReady, false);
  assert.equal(emptyReport.qualificationEstablished, false);

  const g = makeGarment('PGQ-001-DR-001');
  const populated: DatasetAtelierStoreData = {
    ...empty,
    garments: [g],
    benchmarkPartitions: { [g.id]: 'development' }
  };
  const summary = summarizeGarmentEvidence(g, populated);
  assert.equal(summary.benchmarkEligible, false);
  assert.deepEqual(summary.missingRequiredViews, ['front', 'back', 'detail']);

  const badPartitions = validateBenchmarkPartitions(populated, { 'PGQ-001-UNKNOWN': 'holdout' });
  assert.equal(badPartitions.valid, false);

  for (const preset of [
    'hierarchical',
    'garment-centered',
    'evidence-focused',
    'collection-grouped'
  ] as const) {
    const pos = computeGraphLayoutPositions({
      preset,
      store: populated,
      focusedGarmentId: g.id
    });
    assert.ok(pos['dataset:PGQ-001']);
    assert.ok(pos[`garment:${g.id}`]);
  }
});
