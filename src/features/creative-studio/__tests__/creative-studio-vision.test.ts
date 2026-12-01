/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CANONICAL_AI_ENDPOINTS,
  VISION_UPLOAD_LIMITS,
  analyzeGarmentVision,
  collectVisionFindings,
  deriveVisionApprovalSummary,
  fetchAiCapabilities,
  validateVisionUploadFiles
} from '../../../services/ai/fashion-service';
import type { GarmentVisionAnalysis } from '../types';

function makeDummyFile(name: string, type: string, sizeBytes = 256): File {
  const bytes = new Uint8Array(sizeBytes).fill(0x41);
  return new File([bytes], name, { type });
}

function makeMockGarmentVisionAnalysis(): GarmentVisionAnalysis {
  return {
    schemaVersion: 'patroner-garment-vision-v1',
    analysisId: 'vis_mock_01',
    status: 'completed',
    createdAt: '2026-12-01T14:00:00.000Z',
    sourceImages: [
      {
        imageId: 'img_1_abcdef1234',
        fileName: 'tailored-skirt.png',
        detectedFormat: 'image/png',
        width: 800,
        height: 1200,
        pixelCount: 960_000,
        sizeBytes: 120_000,
        sha256: 'a'.repeat(64),
        metadataStripped: true,
        viewHint: 'front'
      }
    ],
    garmentClassification: {
      category: {
        id: 'cls-cat',
        category: 'garment-classification',
        label: 'Midi Skirt',
        description: 'Structured front-view midi skirt.',
        epistemicStatus: 'observed',
        confidence: 0.91,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      probableSubtype: {
        id: 'cls-sub',
        category: 'garment-classification',
        label: 'A-line paneled skirt',
        description: 'Probable 4-panel A-line flare.',
        epistemicStatus: 'inferred',
        confidence: 0.72,
        confidenceIsCalibrated: false,
        uncertaintyNote: 'Back panel layout not visible.',
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      viewCoverage: ['front']
    },
    visualObservations: {
      silhouette: {
        id: 'obs-sil',
        category: 'silhouette',
        label: 'A-line silhouette',
        description: 'Gradual widening toward hem.',
        epistemicStatus: 'observed',
        confidence: 0.88,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      proportions: {
        id: 'obs-prop',
        category: 'proportions',
        label: 'High-waisted midi',
        description: 'Natural waist with mid-calf hem.',
        epistemicStatus: 'observed',
        confidence: 0.86,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      necklineAndCollar: {
        id: 'obs-neck',
        category: 'neckline-collar',
        label: 'Not applicable',
        description: 'Lower-body garment without neckline.',
        epistemicStatus: 'observed',
        confidence: 0.95,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      sleeves: {
        id: 'obs-slv',
        category: 'sleeves',
        label: 'Not applicable',
        description: 'Sleeveless lower-body garment.',
        epistemicStatus: 'observed',
        confidence: 0.95,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      garmentLength: {
        id: 'obs-len',
        category: 'length',
        label: 'Mid-calf length',
        description: 'Hem stops below knee.',
        epistemicStatus: 'observed',
        confidence: 0.84,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      }
    },
    constructionInterpretation: {
      visibleSeams: [],
      closuresAndFastenings: [
        {
          id: 'con-close-1',
          category: 'closures',
          label: 'Closure unknown',
          description: 'No front closure visible; back view missing.',
          epistemicStatus: 'unknown',
          confidence: null,
          confidenceIsCalibrated: false,
          uncertaintyNote: 'Back view not supplied.',
          imageRef: null,
          viewRef: 'unknown'
        }
      ],
      pockets: [],
      decorativeElements: [],
      hiddenConstructionNote: 'Interior facing and lining cannot be observed.'
    },
    materialsAppearance: {
      visibleTexture: {
        id: 'mat-tex',
        category: 'material-appearance',
        label: 'Smooth matte surface',
        description: 'Even woven matte appearance.',
        epistemicStatus: 'observed',
        confidence: 0.8,
        confidenceIsCalibrated: false,
        uncertaintyNote: 'Exact fiber cannot be verified visually.',
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      drapeImpression: {
        id: 'mat-drape',
        category: 'material-appearance',
        label: 'Structured drape',
        description: 'Holds clean flare.',
        epistemicStatus: 'inferred',
        confidence: 0.71,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      sheenAndWeightImpression: {
        id: 'mat-sheen',
        category: 'material-appearance',
        label: 'Matte mid-weight impression',
        description: 'Low specular highlight.',
        epistemicStatus: 'inferred',
        confidence: 0.68,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      compositionDisclosure:
        'Visual surface appearance only. Exact fiber composition cannot be established from imagery alone.'
    },
    colorAndPattern: {
      primaryColor: {
        id: 'col-prim',
        category: 'color-pattern',
        label: 'Charcoal Navy',
        description: 'Deep navy-slate tone.',
        epistemicStatus: 'observed',
        confidence: 0.85,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      secondaryColors: [],
      patternAndSurface: {
        id: 'col-pat',
        category: 'color-pattern',
        label: 'Solid',
        description: 'Unpatterned solid finish.',
        epistemicStatus: 'observed',
        confidence: 0.92,
        confidenceIsCalibrated: false,
        uncertaintyNote: null,
        imageRef: 'img_1_abcdef1234',
        viewRef: 'front'
      },
      suggestedColorHex: '#1F2633'
    },
    designFeatures: [],
    uncertainties: [
      {
        id: 'unc-1',
        area: 'Back closure',
        reason: 'Front image only',
        missingInformation: 'Provide back-view photo'
      }
    ],
    limitations: ['Visual interpretation only; exact fiber composition cannot be verified.'],
    provenance: {
      operationId: 'visop_test_1',
      requestId: 'req_test_1',
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      promptVersion: 'patroner-vision-v1.0',
      schemaVersion: 'patroner-garment-vision-v1',
      promptHash: 'b'.repeat(64),
      executedAt: '2026-12-01T14:00:00.000Z',
      latencyMs: 310
    },
    approvalState: 'pending-review',
    governance: {
      m00Status: 'NOT_ACCEPTED',
      isProductionReady: false,
      isCertified: false,
      externalCadInteroperabilityVerified: false,
      cutOffsetSynthesizedInTs: false,
      requiresHumanDesignerApproval: true,
      authorityBoundary: 'NON_AUTHORITATIVE_VISUAL_INTERPRETATION',
      multimodalVisionActive: true,
      physicalFitValidated: false,
      bodyMeasurementsGenerated: false,
      exactFiberCompositionVerified: false,
      m04bStatus: 'BLOCKED'
    }
  };
}

test('11D: client upload preflight rejects empty, >4 images, >8 MiB, SVG, HTML, PDF, and GIF while accepting JPEG/PNG/WebP', () => {
  assert.equal(CANONICAL_AI_ENDPOINTS.vision, '/api/v1/ai/vision');

  assert.equal(validateVisionUploadFiles([]).valid, false);
  assert.equal(validateVisionUploadFiles([makeDummyFile('zero.png', 'image/png', 0)]).valid, false);
  assert.equal(
    validateVisionUploadFiles([makeDummyFile('huge.jpg', 'image/jpeg', VISION_UPLOAD_LIMITS.maxFileBytes + 1)]).valid,
    false
  );
  assert.equal(validateVisionUploadFiles([makeDummyFile('xss.svg', 'image/svg+xml')]).valid, false);
  assert.equal(validateVisionUploadFiles([makeDummyFile('page.html', 'text/html')]).valid, false);
  assert.equal(validateVisionUploadFiles([makeDummyFile('doc.pdf', 'application/pdf')]).valid, false);
  assert.equal(validateVisionUploadFiles([makeDummyFile('anim.gif', 'image/gif')]).valid, false);

  const fiveFiles = Array.from({ length: 5 }, (_, idx) => makeDummyFile(`v${idx}.png`, 'image/png'));
  assert.equal(validateVisionUploadFiles(fiveFiles).valid, false);

  const validThree = [
    makeDummyFile('front.jpg', 'image/jpeg'),
    makeDummyFile('back.png', 'image/png'),
    makeDummyFile('detail.webp', 'image/webp')
  ];
  const ok = validateVisionUploadFiles(validThree);
  assert.equal(ok.valid, true);
  assert.equal(ok.acceptedFiles.length, 3);
});

test('11D: fetchAiCapabilities parses separate vision capability status without conflating text availability', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        apiVersion: 'v1',
        provider: {
          configured: true,
          availabilityStatus: 'AVAILABLE',
          availabilityReason: 'Text model probe succeeded.',
          lastCheckedAt: '2026-12-01T14:00:00.000Z',
          liveVerified: true
        },
        vision: {
          endpointImplemented: true,
          modelSupportsVision: true,
          supported: true,
          availabilityStatus: 'CONFIGURED_UNVERIFIED',
          availabilityReason: 'Vision has not yet been verified by a live image analysis request.',
          verifiedByVisionOperation: false,
          lastVerifiedAt: null,
          activeModel: 'gemini-4-hydrogen',
          limits: {
            maxFileBytes: 8 * 1024 * 1024,
            maxWidthPx: 4096,
            maxHeightPx: 4096,
            maxTotalPixels: 16_000_000,
            maxImagesPerRequest: 4,
            acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
          }
        },
        activeModel: 'gemini-4-hydrogen',
        supportedModels: ['gemini-4-hydrogen'],
        supportedOperations: ['concept', 'variations', 'vision'],
        multimodalVisionSupported: true,
        demonstrationModeAvailable: true,
        limitations: []
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const cap = await fetchAiCapabilities({ probe: true });
    assert.equal(cap.reachable, true);
    assert.equal(cap.providerStatus, 'AVAILABLE');
    assert.equal(cap.liveVerified, true);
    assert.equal(cap.vision?.availabilityStatus, 'CONFIGURED_UNVERIFIED');
    assert.equal(cap.vision?.verifiedByVisionOperation, false);
    assert.equal(cap.vision?.endpointImplemented, true);
    assert.equal(cap.vision?.limits.maxImagesPerRequest, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('11D [MOCKED CLIENT]: analyzeGarmentVision enforces C2 honesty on success, failure (zero silent fallback), unsupported model, and abort', async () => {
  const originalFetch = globalThis.fetch;
  const sampleFile = makeDummyFile('front.png', 'image/png');

  try {
    // 1. Mocked success -> successful-ai-result, analyzedReferenceImages: true, approvalState: 'pending-review'
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          analyzedReferenceImages: true,
          analysis: { ...makeMockGarmentVisionAnalysis(), approvalState: 'approved' }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const okRes = await analyzeGarmentVision([sampleFile], { designerNote: 'Check seams' });
    assert.equal(okRes.operationOutcome, 'successful-ai-result');
    assert.equal(okRes.analyzedReferenceImages, true);
    assert.equal(okRes.visionStatus, 'VERIFIED');
    assert.equal(okRes.analysis?.approvalState, 'pending-review', 'Client must hard-enforce pending-review');

    // 2. Provider 503 failure -> failed-operation, analyzedReferenceImages: false, ZERO fallback analysis
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          errorCode: 'PROVIDER_FAILURE',
          providerStatus: 'TEMPORARILY_DEGRADED',
          message: 'Upstream Gemini service temporarily unavailable.',
          retryable: true
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const fail503 = await analyzeGarmentVision([sampleFile]);
    assert.equal(fail503.operationOutcome, 'failed-operation');
    assert.equal(fail503.analyzedReferenceImages, false);
    assert.equal(fail503.analysis, null);
    assert.equal(fail503.visionStatus, 'TEMPORARILY_UNAVAILABLE');
    assert.equal(fail503.retryable, true);

    // 3. Unconfigured (503 UNCONFIGURED) -> failed-operation, visionStatus UNCONFIGURED
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          errorCode: 'UNCONFIGURED',
          providerStatus: 'UNCONFIGURED',
          message: 'Server-side GEMINI_API_KEY is not configured.',
          retryable: false
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const unconf = await analyzeGarmentVision([sampleFile]);
    assert.equal(unconf.operationOutcome, 'failed-operation');
    assert.equal(unconf.failureCategory, 'unconfigured');
    assert.equal(unconf.visionStatus, 'UNCONFIGURED');
    assert.equal(unconf.analysis, null);

    // 4. Unsupported model (501 UNSUPPORTED_MODEL)
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          errorCode: 'UNSUPPORTED_MODEL',
          providerStatus: 'PROVIDER_FAILURE',
          message: 'Model does not support multimodal image input.',
          retryable: false
        }),
        { status: 501, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const unsup = await analyzeGarmentVision([sampleFile]);
    assert.equal(unsup.operationOutcome, 'failed-operation');
    assert.equal(unsup.failureCategory, 'unsupported-model');
    assert.equal(unsup.visionStatus, 'UNSUPPORTED_MODEL');

    // 5. Aborted request -> failed-operation with failureCategory 'cancelled'
    globalThis.fetch = (async () => {
      const err = new Error('The user aborted a request.');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;

    const aborted = await analyzeGarmentVision([sampleFile]);
    assert.equal(aborted.operationOutcome, 'failed-operation');
    assert.equal(aborted.failureCategory, 'cancelled');
    assert.equal(aborted.analyzedReferenceImages, false);
    assert.equal(aborted.analysis, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('11D: deriveVisionApprovalSummary tracks pending, partial, approved, and rejected review states accurately', () => {
  const analysis = makeMockGarmentVisionAnalysis();
  const findings = collectVisionFindings(analysis);
  assert.ok(findings.length >= 10);

  const initial = deriveVisionApprovalSummary(analysis, {});
  assert.equal(initial.state, 'pending-review');
  assert.equal(initial.acceptedCount, 0);
  assert.equal(initial.pendingCount, findings.length);

  const partial = deriveVisionApprovalSummary(analysis, { [findings[0].id]: 'accepted' });
  assert.equal(partial.state, 'partially-reviewed');
  assert.equal(partial.acceptedCount, 1);

  const allAcceptedMap = Object.fromEntries(findings.map(f => [f.id, 'accepted' as const]));
  const approved = deriveVisionApprovalSummary(analysis, allAcceptedMap);
  assert.equal(approved.state, 'approved-findings');
  assert.equal(approved.pendingCount, 0);

  const allRejectedMap = Object.fromEntries(findings.map(f => [f.id, 'rejected' as const]));
  const rejected = deriveVisionApprovalSummary(analysis, allRejectedMap);
  assert.equal(rejected.state, 'rejected-findings');
  assert.equal(rejected.acceptedCount, 0);
});
