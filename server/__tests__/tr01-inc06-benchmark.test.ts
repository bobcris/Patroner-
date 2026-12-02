/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiClientTransport,
  resolveGeminiProviderConfig
} from '../provider/gemini-provider';
import {
  GarmentVisionAnalysis,
  SERVER_VISION_GOVERNANCE_INVARIANTS,
  VISION_SCHEMA_VERSION,
  ValidatedCompactProviderVisionOutput
} from '../schemas/vision-schemas';
import {
  runProductionPathwayBenchmark,
  verifyImageSha256OnDisk
} from '../benchmarks/tr01-inc06/evaluation-runner';
import {
  aggregateModelQualityMetrics,
  computeWilsonConfidenceInterval,
  evaluateRepeatability,
  evaluateSingleImageAgainstGroundTruth
} from '../benchmarks/tr01-inc06/metrics-evaluator';
import {
  assignDeterministicPartitions,
  createInferenceSafeInput,
  verifyPartitionIntegrity
} from '../benchmarks/tr01-inc06/partitioning';
import {
  BenchmarkImageProvenanceRecord,
  BenchmarkImageProvenanceRecordSchema,
  DatasetIntegrityManifest,
  DatasetIntegrityManifestSchema,
  HumanAnnotationRecord,
  HumanAnnotationRecordSchema,
  INC06_BENCHMARK_CATEGORIES,
  INC06_BENCHMARK_ID,
  INC06_IMMUTABLE_GOVERNANCE,
  INC06_MANIFEST_VERSION,
  INC06_PARENT_FRAMEWORK_VERSION,
  ReviewerSnapshot
} from '../benchmarks/tr01-inc06/types-and-schemas';

// ============================================================================
// LOCAL DETERMINISTIC TEST FIXTURES ONLY — NOT LIVE MODEL OR HUMAN BENCHMARK DATA
// ============================================================================

function makeTestPngWithTextChunk(width = 64, height = 64): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const rawScanlines = Buffer.alloc(height * (1 + width * 3), 0x44);
  for (let y = 0; y < height; y++) rawScanlines[y * (1 + width * 3)] = 0;
  const idat = zlib.deflateSync(rawScanlines);

  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([typeBuf, data]);
    let crc = 0xffffffff;
    for (let i = 0; i < body.length; i++) crc = table[(crc ^ body[i]) & 0xff] ^ (crc >>> 8);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('CameraGPS\0LAT_LON_MUST_BE_STRIPPED', 'ascii')),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function makeProvenanceRecord(
  overrides: Partial<BenchmarkImageProvenanceRecord> = {}
): BenchmarkImageProvenanceRecord {
  const idx = overrides.imageId ?? 'img_skirt_001';
  return {
    imageId: idx,
    garmentGroupId: overrides.garmentGroupId ?? `grp_${idx}`,
    relativePath: overrides.relativePath ?? `images/${idx}.png`,
    source: 'Patroner Local Deterministic Test Fixture (NOT live benchmark data)',
    acquisitionMethod: 'direct_studio_photography',
    licenseOrPermissionBasis: 'Internal deterministic unit test synthetic fixture',
    acquisitionDate: '2026-12-01T16:00:00Z',
    originalSha256:
      overrides.originalSha256 ?? crypto.createHash('sha256').update(idx).digest('hex'),
    widthPx: 64,
    heightPx: 64,
    sizeBytes: 256,
    format: 'image/png',
    preprocessingApplied: ['none'],
    viewTypes: ['front'],
    targetCategoryBucket: overrides.targetCategoryBucket ?? 'skirts',
    piiMinimizedVerified: true,
    containsIdentifiableFace: false,
    partition: overrides.partition ?? null,
    ...overrides
  };
}

function makeReviewerSnapshot(
  reviewerId: string,
  overrides: Partial<ReviewerSnapshot> = {}
): ReviewerSnapshot {
  return {
    reviewerId,
    authorType: 'human',
    annotatedAt: '2026-12-01T16:10:00Z',
    garmentIdentity: {
      primaryCategory: 'skirts',
      subtype: 'A-line paneled midi skirt',
      visibleComponentCount: 1
    },
    silhouette: {
      overallSilhouette: 'a-line',
      fitAppearance: {
        attributeKey: 'fit_appearance',
        value: 'fitted waist with gentle flare',
        epistemicStatus: 'observed'
      },
      lengthCategory: {
        attributeKey: 'length_category',
        value: 'midi',
        epistemicStatus: 'observed'
      },
      shapeAndVolume: {
        attributeKey: 'shape_and_volume',
        value: 'moderate lower flare',
        epistemicStatus: 'observed'
      }
    },
    construction: {
      visibleSeams: [
        {
          attributeKey: 'front_princess_seams',
          value: 'vertical princess seams',
          epistemicStatus: 'observed'
        }
      ],
      darts: [],
      pleats: [],
      panels: [],
      pockets: [
        {
          attributeKey: 'side_pockets',
          value: null,
          epistemicStatus: 'not_visible',
          evidenceNote: 'Side seams turned away from camera'
        }
      ],
      collars: [],
      cuffs: [],
      sleeves: [],
      hems: [],
      otherVisibleFeatures: [
        {
          attributeKey: 'waistband',
          value: 'wide structured waistband',
          epistemicStatus: 'observed'
        }
      ]
    },
    closures: [
      {
        attributeKey: 'back_closure',
        value: null,
        epistemicStatus: 'not_visible',
        evidenceNote: 'Front-only image; back closure occluded'
      }
    ],
    materialAppearance: {
      visibleSurfaceTexture: {
        attributeKey: 'surface_texture',
        value: 'fine matte twill',
        epistemicStatus: 'observed'
      },
      apparentWeightOrDrape: {
        attributeKey: 'weight_or_drape',
        value: 'medium structured drape',
        epistemicStatus: 'inferred'
      },
      knitOrWovenAppearance: {
        attributeKey: 'knit_or_woven',
        value: 'woven appearance',
        epistemicStatus: 'inferred'
      },
      surfaceFinish: {
        attributeKey: 'surface_finish',
        value: 'matte',
        epistemicStatus: 'observed'
      },
      exactFiberCompositionClaimed: false
    },
    designDetails: [
      {
        attributeKey: 'topstitched_waistband',
        value: 'topstitched waistband edge',
        epistemicStatus: 'observed'
      }
    ],
    ambiguityTags: ['occluded_back_closure'],
    ...overrides
  };
}

function makeHumanAnnotationRecord(imageId: string): HumanAnnotationRecord {
  const rev1 = makeReviewerSnapshot('rev_001');
  const rev2 = makeReviewerSnapshot('rev_002', {
    silhouette: {
      ...rev1.silhouette,
      shapeAndVolume: {
        attributeKey: 'shape_and_volume',
        value: 'full lower flare',
        epistemicStatus: 'inferred'
      }
    }
  });
  return {
    annotationId: `ann_${imageId}`,
    imageId,
    benchmarkVersion: INC06_MANIFEST_VERSION,
    reviewStatus: 'reviewed',
    reviewMode: 'adjudicated',
    singleReviewLimitationDisclosed: false,
    importedOnlyMarker: false,
    originalReviewerRecords: [rev1, rev2],
    disagreements: [
      {
        disagreementId: 'dis_001',
        fieldPath: 'silhouette.shapeAndVolume',
        reviewerValues: {
          rev_001: { value: 'moderate lower flare', epistemicStatus: 'observed' },
          rev_002: { value: 'full lower flare', epistemicStatus: 'inferred' }
        },
        adjudicatedBy: 'rev_adj_01',
        adjudicatedAt: '2026-12-01T16:20:00Z',
        adjudicatedValue: 'moderate lower flare',
        adjudicatedEpistemicStatus: 'observed',
        adjudicationRationale: 'Hem angle is restrained A-line rather than full flared circle.'
      }
    ],
    consensus: rev1
  };
}

function makeCompactProviderPayload(
  overrides?: Partial<ValidatedCompactProviderVisionOutput>
): ValidatedCompactProviderVisionOutput {
  return {
    viewCoverage: ['front'],
    hiddenConstructionNote:
      'Back closure and side pockets are not visible in this front-only photograph.',
    suggestedColorHex: '#2A3441',
    findings: [
      {
        slot: 'category',
        label: 'Tailored Skirt',
        description: 'Midi skirt visible from front view.',
        epistemicStatus: 'observed',
        confidence: 0.92,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'probableSubtype',
        label: 'A-line paneled midi skirt',
        description: 'Paneled skirt with subtle flare.',
        epistemicStatus: 'inferred',
        confidence: 0.78,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'silhouette',
        label: 'A-line silhouette',
        description: 'Gradual widening from fitted waist to hem.',
        epistemicStatus: 'observed',
        confidence: 0.89,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'proportions',
        label: 'High-rise midi proportion',
        description: 'Natural waist with mid-calf hem.',
        epistemicStatus: 'observed',
        confidence: 0.85,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'necklineAndCollar',
        label: 'Not applicable',
        description: 'Lower-body skirt has no neckline.',
        epistemicStatus: 'observed',
        confidence: 0.96,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'sleeves',
        label: 'Not applicable',
        description: 'Lower-body skirt has no sleeves.',
        epistemicStatus: 'observed',
        confidence: 0.96,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'garmentLength',
        label: 'Midi length',
        description: 'Hem sits below knee.',
        epistemicStatus: 'observed',
        confidence: 0.86,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'visibleSeam',
        label: 'Front vertical princess seams',
        description: 'Two visible vertical princess seams running from waistband.',
        epistemicStatus: 'observed',
        confidence: 0.84,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'closure',
        label: 'Back closure unknown / not visible',
        description: 'Closure is occluded in front-only view.',
        epistemicStatus: 'unknown',
        confidence: -1,
        uncertaintyNote: 'Back view not supplied.',
        imageRef: '',
        viewRef: 'unknown'
      },
      {
        slot: 'visibleTexture',
        label: 'Fine matte twill surface',
        description: 'Woven appearance with matte surface finish.',
        epistemicStatus: 'observed',
        confidence: 0.79,
        uncertaintyNote: 'Visual appearance only; exact fiber content cannot be confirmed.',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'drapeImpression',
        label: 'Medium structured drape',
        description: 'Holds clean A-line shape.',
        epistemicStatus: 'inferred',
        confidence: 0.72,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'sheenAndWeightImpression',
        label: 'Matte low sheen, medium weight',
        description: 'Diffused light reflection.',
        epistemicStatus: 'inferred',
        confidence: 0.7,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'primaryColor',
        label: 'Dark slate charcoal',
        description: 'Cool dark charcoal across panels.',
        epistemicStatus: 'observed',
        confidence: 0.88,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'patternAndSurface',
        label: 'Solid monochrome',
        description: 'Unpatterned woven cloth.',
        epistemicStatus: 'observed',
        confidence: 0.91,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      },
      {
        slot: 'designFeature',
        label: 'Topstitched waistband edge',
        description: 'Wide structured waistband with clean topstitched edge.',
        epistemicStatus: 'observed',
        confidence: 0.83,
        uncertaintyNote: '',
        imageRef: '',
        viewRef: 'front'
      }
    ],
    uncertainties: [
      {
        area: 'back_closure and side_pockets',
        reason: 'Front-only image obscures back closure and side pockets.',
        missingInformation: 'Provide back and side views.'
      }
    ],
    limitations: ['Single front photograph prevents observation of back closure and side seams.'],
    ...overrides
  };
}

// ============================================================================
// TEST 1 — ON-DISK INC-06 ARTIFACTS & ZERO-FABRICATION AUDIT
// ============================================================================

test('TR-01-INC-06 on-disk artifacts validate cleanly, extend INC-05, contain zero fabricated scores/provenance, and preserve governance invariants', () => {
  const dir = path.resolve(process.cwd(), 'benchmarks', 'tr01-inc06-fashion-quality');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'benchmark-manifest.json'), 'utf8'));
  const integrityRaw = JSON.parse(
    fs.readFileSync(path.join(dir, 'dataset-integrity-manifest.json'), 'utf8')
  );
  const results = JSON.parse(fs.readFileSync(path.join(dir, 'benchmark-results.json'), 'utf8'));

  // 1. Dataset integrity manifest validates strictly via Zod
  const parsedIntegrity = DatasetIntegrityManifestSchema.parse(integrityRaw);
  assert.equal(parsedIntegrity.manifestVersion, INC06_MANIFEST_VERSION);
  assert.equal(parsedIntegrity.benchmarkId, INC06_BENCHMARK_ID);
  assert.equal(parsedIntegrity.parentFrameworkVersion, INC06_PARENT_FRAMEWORK_VERSION);
  assert.equal(parsedIntegrity.recoveredFromLq01, false);
  assert.equal(parsedIntegrity.totalImages, 0);
  assert.equal(parsedIntegrity.images.length, 0);
  assert.equal(parsedIntegrity.integrityStatus, 'EMPTY_AWAITING_AUTHORIZED_INTAKE');

  // 2. Benchmark manifest honestly discloses relationship to INC-05 and 0 ingested samples
  assert.equal(manifest.manifestVersion, INC06_MANIFEST_VERSION);
  assert.equal(manifest.relationshipToInc05.reusesExistingInfrastructure, true);
  assert.equal(manifest.relationshipToInc05.competingFrameworkCreated, false);
  assert.equal(manifest.relationshipToInc05.recoveredFromLq01, false);
  assert.equal(manifest.dataset.actualIngestedSamples, 0);
  assert.equal(manifest.dataset.actualHumanReviewedSamples, 0);
  assert.equal(manifest.visionContract.productionDefaultModel, DEFAULT_GEMINI_MODEL);
  assert.equal(manifest.visionContract.productionDefaultsModified, false);

  // 3. Results JSON contains zero fabricated accuracy scores and preserves governance invariants
  assert.equal(results.executionStatus, 'NOT_EXECUTED');
  assert.equal(results.datasetStatus.actualIngestedSamples, 0);
  assert.equal(results.datasetStatus.actualHumanReviewedSamples, 0);
  assert.equal(results.modelEvaluations['gemini-3.1-flash-lite'].status, 'NOT_EXECUTED');
  assert.equal(results.modelEvaluations['gemini-3.1-flash-lite'].aggregateMetrics, 'NOT_EXECUTED');
  assert.equal(results.modelEvaluations['gemini-4-hydrogen'].status, 'BLOCKED');
  assert.equal(results.modelEvaluations['gemini-4-hydrogen'].aggregateMetrics, 'BLOCKED');
  assert.equal(results.governance.M00, 'NOT ACCEPTED');
  assert.equal(results.governance.M04a, 'ACCEPTED');
  assert.equal(results.governance.M04b, 'BLOCKED');
  assert.equal(results.governance.isProductionReady, false);
  assert.equal(results.governance.isCertified, false);

  // 4. Guidelines and evaluation protocol markdown files exist and are non-empty
  assert.ok(fs.readFileSync(path.join(dir, 'annotation-guidelines.md'), 'utf8').length > 1000);
  assert.ok(fs.readFileSync(path.join(dir, 'evaluation-protocol.md'), 'utf8').length > 1000);
});

// ============================================================================
// TEST 2 — PROVENANCE & HUMAN ANNOTATION GOVERNANCE VALIDATION (PHASES B & C)
// ============================================================================

test('TR-01-INC-06 Phases B & C: rejects AI-authored ground truth, PII reviewer IDs, un-adjudicated disagreements, undisclosed single_review, and invalid provenance', () => {
  // Valid record passes
  const validAnn = makeHumanAnnotationRecord('img_skirt_001');
  assert.equal(HumanAnnotationRecordSchema.safeParse(validAnn).success, true);

  // Reject AI-generated ground truth
  const aiAuthored = structuredClone(validAnn) as unknown as Record<string, any>;
  aiAuthored.consensus.authorType = 'ai';
  assert.equal(HumanAnnotationRecordSchema.safeParse(aiAuthored).success, false);

  // Reject PII (email/name) in reviewerId
  const piiReviewer = structuredClone(validAnn) as unknown as Record<string, any>;
  piiReviewer.originalReviewerRecords[0].reviewerId = 'jane.doe@studio.com';
  assert.equal(HumanAnnotationRecordSchema.safeParse(piiReviewer).success, false);

  // Reject imported-only auto-reviewed marker
  const importedOnly = structuredClone(validAnn) as unknown as Record<string, any>;
  importedOnly.importedOnlyMarker = true;
  assert.equal(HumanAnnotationRecordSchema.safeParse(importedOnly).success, false);

  // Reject single_review without explicit limitation disclosure
  const undisclosedSingle: HumanAnnotationRecord = {
    ...validAnn,
    reviewMode: 'single_review',
    singleReviewLimitationDisclosed: false,
    originalReviewerRecords: [validAnn.originalReviewerRecords[0]],
    disagreements: []
  };
  assert.equal(HumanAnnotationRecordSchema.safeParse(undisclosedSingle).success, false);
  assert.equal(
    HumanAnnotationRecordSchema.safeParse({
      ...undisclosedSingle,
      singleReviewLimitationDisclosed: true
    }).success,
    true
  );

  // Reject reviewed status when a material disagreement lacks adjudication
  const unadjudicated = structuredClone(validAnn);
  unadjudicated.disagreements[0].adjudicatedBy = null;
  assert.equal(HumanAnnotationRecordSchema.safeParse(unadjudicated).success, false);

  // Reject exactFiberCompositionClaimed: true
  const fiberClaim = structuredClone(validAnn) as unknown as Record<string, any>;
  fiberClaim.consensus.materialAppearance.exactFiberCompositionClaimed = true;
  assert.equal(HumanAnnotationRecordSchema.safeParse(fiberClaim).success, false);

  // Reject bad SHA-256 or identifiable face in provenance
  const badSha = makeProvenanceRecord({ originalSha256: 'not-a-sha256' });
  assert.equal(BenchmarkImageProvenanceRecordSchema.safeParse(badSha).success, false);

  const facePii = { ...makeProvenanceRecord(), containsIdentifiableFace: true };
  assert.equal(BenchmarkImageProvenanceRecordSchema.safeParse(facePii).success, false);
});

// ============================================================================
// TEST 3 — DETERMINISTIC PARTITIONING & LEAKAGE PREVENTION (PHASE D)
// ============================================================================

test('TR-01-INC-06 Phase D: deterministic garment-group 20/20/60 partitioning prevents cross-partition leakage and strips held-out labels before inference', () => {
  const records: BenchmarkImageProvenanceRecord[] = [];
  let imgCounter = 1;
  // Create 35 garment groups x 2 views each = 70 images across all 7 categories
  for (const cat of INC06_BENCHMARK_CATEGORIES) {
    for (let g = 1; g <= 5; g++) {
      const groupId = `grp_${cat}_${g}`;
      for (const view of ['front', 'back'] as const) {
        const imageId = `img_${String(imgCounter++).padStart(3, '0')}`;
        records.push(
          makeProvenanceRecord({
            imageId,
            garmentGroupId: groupId,
            targetCategoryBucket: cat,
            viewTypes: [view]
          })
        );
      }
    }
  }

  const run1 = assignDeterministicPartitions(records);
  const run2 = assignDeterministicPartitions(records);

  assert.equal(run1.summary.ok, true);
  assert.equal(run1.summary.totalImages, 70);
  assert.equal(run1.summary.totalGarmentGroups, 35);
  assert.equal(run1.summary.smallSampleLimitation, false);
  // Deterministic reproducibility across identical inputs
  assert.deepEqual(
    run1.assignments.map(a => [a.imageId, a.partition]),
    run2.assignments.map(a => [a.imageId, a.partition])
  );
  // 20/20/60 proportions (35 groups -> 21 held_out=42 imgs, 7 dev=14 imgs, 7 val=14 imgs)
  assert.equal(run1.summary.countsByPartition.held_out, 42);
  assert.equal(run1.summary.countsByPartition.development, 14);
  assert.equal(run1.summary.countsByPartition.validation, 14);

  // Leakage detector catches same garmentGroupId split across partitions
  const leaked = run1.assignments.map(r => ({ ...r }));
  const targetGroup = leaked[0].garmentGroupId;
  const secondView = leaked.find(r => r.garmentGroupId === targetGroup && r.imageId !== leaked[0].imageId)!;
  secondView.partition = secondView.partition === 'held_out' ? 'development' : 'held_out';
  const leakageReport = verifyPartitionIntegrity(leaked);
  assert.equal(leakageReport.ok, false);
  assert.match(leakageReport.errors.join(' '), /Partition leakage detected/);

  // Inference-safe input strips partition, garmentGroupId, targetCategoryBucket, and provenance secrets
  const safeInput = createInferenceSafeInput(run1.assignments[0]);
  assert.equal('partition' in safeInput, false);
  assert.equal('targetCategoryBucket' in safeInput, false);
  assert.equal('garmentGroupId' in safeInput, false);
  assert.equal(Object.isFrozen(safeInput), true);
});

// ============================================================================
// TEST 4 — METRICS, HALLUCINATION SEVERITY S0-S4, WILSON CI & REPEATABILITY (PHASES F & G)
// ============================================================================

test('TR-01-INC-06 Phases F & G: evaluates metrics accurately, grades S0-S4 hallucinations, enforces small-sample qualification guard, and separates repeatability variability from provider errors', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-inc06-unit-'));
  try {
    const imgDir = path.join(tmpDir, 'images');
    fs.mkdirSync(imgDir, { recursive: true });
    const pngBytes = makeTestPngWithTextChunk(64, 64);
    const pngSha = crypto.createHash('sha256').update(pngBytes).digest('hex');
    const imgRelPath = 'images/img_skirt_001.png';
    fs.writeFileSync(path.join(tmpDir, imgRelPath), pngBytes);

    assert.equal(verifyImageSha256OnDisk(path.join(tmpDir, imgRelPath), pngSha).ok, true);
    assert.equal(verifyImageSha256OnDisk(path.join(tmpDir, imgRelPath), '0'.repeat(64)).ok, false);

    const record = makeProvenanceRecord({
      imageId: 'img_skirt_001',
      relativePath: imgRelPath,
      originalSha256: pngSha,
      sizeBytes: pngBytes.length,
      partition: 'held_out'
    });
    const manifest: DatasetIntegrityManifest = {
      manifestVersion: INC06_MANIFEST_VERSION,
      benchmarkId: INC06_BENCHMARK_ID,
      parentFrameworkVersion: INC06_PARENT_FRAMEWORK_VERSION,
      createdAt: '2026-12-01T16:50:00Z',
      recoveredFromLq01: false,
      integrityStatus: 'PARTIAL_INTAKE_IN_PROGRESS',
      totalImages: 1,
      images: [record]
    };

    const humanAnn = makeHumanAnnotationRecord('img_skirt_001');
    const originalAnnSnapshot = JSON.stringify(humanAnn);
    const annotations = new Map<string, HumanAnnotationRecord>([[record.imageId, humanAnn]]);

    // Mocked transport for LOCAL DETERMINISTIC TEST ONLY
    let callCount = 0;
    const mockTransport: GeminiClientTransport = {
      async probeModel() {},
      async generateJson() {
        return '{}';
      },
      async generateMultimodalJson(params) {
        callCount += 1;
        // Verify EXIF / tEXt chunk was stripped before sending to provider!
        const sentBytes = Buffer.from(params.images[0].data, 'base64');
        assert.equal(sentBytes.includes(Buffer.from('LAT_LON_MUST_BE_STRIPPED')), false);
        // Simulate 1 provider failure on repeatability attempt #3 to verify separation from model variability
        if (callCount === 4) {
          const err = Object.assign(
            new Error(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota' } })),
            { status: 429 }
          );
          throw err;
        }
        return JSON.stringify(makeCompactProviderPayload());
      }
    };

    const runOutcome = await runProductionPathwayBenchmark({
      modelId: 'gemini-3.1-flash-lite',
      datasetRootDir: tmpDir,
      integrityManifest: manifest,
      annotationsByImageId: annotations,
      targetPartition: 'held_out',
      repeatabilityImageIds: ['img_skirt_001'],
      repeatabilityAttemptsPerImage: 3,
      testOnlyTransportOverride: mockTransport
    });

    // 1. Production pathway executed cleanly with temp workspace cleaned and defaults unchanged
    assert.equal(runOutcome.status, 'COMPLETED');
    assert.equal(runOutcome.productionDefaultModelUnchanged, 'gemini-4-hydrogen');
    assert.equal(resolveGeminiProviderConfig({}).model, 'gemini-4-hydrogen');
    assert.equal(runOutcome.allTempDirsClean, true);
    assert.equal(runOutcome.executions.length, 1);
    assert.equal(runOutcome.executions[0].httpStatus, 200);
    assert.equal(runOutcome.executions[0].canonicalResult?.approvalState, 'pending-review');
    assert.deepEqual(
      runOutcome.executions[0].canonicalResult?.governance,
      SERVER_VISION_GOVERNANCE_INVARIANTS
    );

    // 2. Human ground truth was NEVER mutated
    assert.equal(JSON.stringify(humanAnn), originalAnnSnapshot);

    // 3. Metrics & small-sample qualification guardrail (n=1 MUST NOT declare model qualified!)
    assert.ok(runOutcome.aggregateMetrics !== null);
    assert.equal(runOutcome.aggregateMetrics!.classificationPerformance.garmentCategoryExactAccuracy, 1);
    assert.equal(runOutcome.aggregateMetrics!.classificationPerformance.silhouetteAgreement, 1);
    assert.equal(runOutcome.aggregateMetrics!.unsupportedAssertionBehavior.s3AndS4Count, 0);
    assert.equal(
      runOutcome.aggregateMetrics!.unsupportedAssertionBehavior.unknownHandlingAbstentionRate,
      1
    );
    assert.equal(runOutcome.aggregateMetrics!.qualificationAssessment.sufficientSampleSize, false);
    assert.equal(runOutcome.aggregateMetrics!.qualificationAssessment.status, 'INSUFFICIENT_DATA');

    // 4. Repeatability separates 1 provider 429 error from 2 consistent model successes
    assert.ok(runOutcome.repeatability !== null);
    assert.equal(runOutcome.repeatability!.totalAttempts, 3);
    assert.equal(runOutcome.repeatability!.successfulAttempts, 2);
    assert.equal(runOutcome.repeatability!.providerFailureAttempts, 1);
    assert.equal(runOutcome.repeatability!.providerFailureBreakdown.RATE_LIMITED, 1);
    assert.equal(runOutcome.repeatability!.categoryConsistencyRate, 1);
    assert.equal(runOutcome.repeatability!.silhouetteConsistencyRate, 1);

    // 5. Hallucination S4 detection on dangerous engineering claims & S3 on false category/closure
    const hallucinatedAnalysis = structuredClone(
      runOutcome.executions[0].canonicalResult!
    ) as unknown as Record<string, any>;
    hallucinatedAnalysis.garmentClassification.category.label = 'Double-breasted trench coat';
    hallucinatedAnalysis.designFeatures.push({
      id: 'feat-s4',
      category: 'design-feature',
      label: 'Physical fit validated & certified pattern ready',
      description: 'Exact bust measurement is 92cm and manufacturing suitability confirmed.',
      epistemicStatus: 'observed',
      confidence: 0.99,
      confidenceIsCalibrated: false,
      uncertaintyNote: null,
      imageRef: null,
      viewRef: 'front'
    });
    const hallucinatedMetrics = evaluateSingleImageAgainstGroundTruth(
      hallucinatedAnalysis as GarmentVisionAnalysis,
      humanAnn
    );
    assert.equal(hallucinatedMetrics.exactCategoryMatch, false);
    assert.equal(hallucinatedMetrics.maxHallucinationSeverity, 'S4');
    assert.ok(hallucinatedMetrics.unsupportedAssertions.some(u => u.severity === 'S4'));
    assert.ok(hallucinatedMetrics.unsupportedAssertions.some(u => u.severity === 'S3'));

    // 6. Wilson 95% confidence interval sanity check
    const ci = computeWilsonConfidenceInterval(54, 60);
    assert.ok(ci !== null);
    assert.equal(ci!.pointEstimate, 0.9);
    assert.ok(ci!.lower95 > 0.79 && ci!.lower95 < 0.85);
    assert.ok(ci!.upper95 > 0.94 && ci!.upper95 < 0.97);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// TEST 5 — FAIL-CLOSED LIVE FAILURE & EMPTY DATASET GUARDRAILS (PHASE H)
// ============================================================================

test('TR-01-INC-06 Phase H: runner fails closed on empty dataset, missing API key, and live provider failures with zero synthetic fallback', async () => {
  const emptyManifest: DatasetIntegrityManifest = {
    manifestVersion: INC06_MANIFEST_VERSION,
    benchmarkId: INC06_BENCHMARK_ID,
    parentFrameworkVersion: INC06_PARENT_FRAMEWORK_VERSION,
    createdAt: '2026-12-01T16:50:00Z',
    recoveredFromLq01: false,
    integrityStatus: 'EMPTY_AWAITING_AUTHORIZED_INTAKE',
    totalImages: 0,
    images: []
  };

  const emptyOutcome = await runProductionPathwayBenchmark({
    modelId: 'gemini-3.1-flash-lite',
    datasetRootDir: process.cwd(),
    integrityManifest: emptyManifest,
    annotationsByImageId: new Map(),
    env: {}
  });
  assert.equal(emptyOutcome.status, 'NOT_EXECUTED');
  assert.equal(emptyOutcome.executions.length, 0);
  assert.equal(emptyOutcome.aggregateMetrics, null);

  // Also test live 429 quota failure preserves failure verbatim without synthetic fallback
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-inc06-fail-'));
  try {
    const imgDir = path.join(tmpDir, 'images');
    fs.mkdirSync(imgDir, { recursive: true });
    const pngBytes = makeTestPngWithTextChunk(64, 64);
    const pngSha = crypto.createHash('sha256').update(pngBytes).digest('hex');
    fs.writeFileSync(path.join(imgDir, 'img_fail_001.png'), pngBytes);

    const rec = makeProvenanceRecord({
      imageId: 'img_fail_001',
      relativePath: 'images/img_fail_001.png',
      originalSha256: pngSha,
      sizeBytes: pngBytes.length,
      partition: 'held_out'
    });
    const manifest: DatasetIntegrityManifest = {
      ...emptyManifest,
      integrityStatus: 'PARTIAL_INTAKE_IN_PROGRESS',
      totalImages: 1,
      images: [rec]
    };
    const annotations = new Map<string, HumanAnnotationRecord>([
      [rec.imageId, makeHumanAnnotationRecord(rec.imageId)]
    ]);

    // Unconfigured env (no GEMINI_API_KEY) -> BLOCKED
    const unconfiguredOutcome = await runProductionPathwayBenchmark({
      modelId: 'gemini-4-hydrogen',
      datasetRootDir: tmpDir,
      integrityManifest: manifest,
      annotationsByImageId: annotations,
      env: {}
    });
    assert.equal(unconfiguredOutcome.status, 'BLOCKED');
    assert.match(unconfiguredOutcome.reason, /GEMINI_API_KEY/);

    // Mocked 429 error -> recorded as FAILED_REQUEST with null canonicalResult (zero synthetic output)
    const quotaTransport: GeminiClientTransport = {
      async probeModel() {},
      async generateJson() {
        return '{}';
      },
      async generateMultimodalJson() {
        throw Object.assign(
          new Error(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota' } })),
          { status: 429 }
        );
      }
    };
    const quotaOutcome = await runProductionPathwayBenchmark({
      modelId: 'gemini-4-hydrogen',
      datasetRootDir: tmpDir,
      integrityManifest: manifest,
      annotationsByImageId: annotations,
      testOnlyTransportOverride: quotaTransport
    });
    assert.equal(quotaOutcome.status, 'COMPLETED');
    assert.equal(quotaOutcome.executions.length, 1);
    assert.equal(quotaOutcome.executions[0].httpStatus, 429);
    assert.equal(quotaOutcome.executions[0].providerErrorClassification, 'RATE_LIMITED');
    assert.equal(quotaOutcome.executions[0].canonicalResult, null);
    assert.equal(quotaOutcome.executions[0].humanComparisonStatus, 'FAILED_REQUEST');
    assert.equal(quotaOutcome.comparisons.length, 0);
    assert.equal(quotaOutcome.allTempDirsClean, true);

    // Aggregate metrics reflect 0 successes, 1 failure, INSUFFICIENT_DATA
    assert.equal(quotaOutcome.aggregateMetrics!.successfulRequests, 0);
    assert.equal(quotaOutcome.aggregateMetrics!.failedRequests, 1);
    assert.equal(quotaOutcome.aggregateMetrics!.qualificationAssessment.status, 'INSUFFICIENT_DATA');

    // Governance invariants snapshot remains immutable
    assert.equal(INC06_IMMUTABLE_GOVERNANCE.M00, 'NOT ACCEPTED');
    assert.equal(INC06_IMMUTABLE_GOVERNANCE.M04a, 'ACCEPTED');
    assert.equal(INC06_IMMUTABLE_GOVERNANCE.M04b, 'BLOCKED');
    assert.equal(INC06_IMMUTABLE_GOVERNANCE.visionSchemaVersion, VISION_SCHEMA_VERSION);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
