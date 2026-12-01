/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CONCEPTS } from '../../../domain/design/curated-concepts.ts';
import {
  AiLiveOperationError,
  CANONICAL_AI_ENDPOINTS,
  fetchAiCapabilities,
  generateConceptVariations,
  generateGarmentConcept,
  resolveAiServiceAvailability
} from '../../../services/ai/fashion-service.ts';
import {
  createInitialStudioState,
  creativeStudioReducer
} from '../studio-reducer.ts';

const SAMPLE_VARIATION_INPUT = {
  brief: 'Architectural tailored midi skirt with crisp side pleats',
  title: 'Column Pleat Study',
  category: 'skirt' as const,
  silhouette: 'straight' as const,
  fabricId: INITIAL_CONCEPTS[0].fabric.id,
  colorName: 'Chalk Oatmeal',
  colorHex: '#E8E3D9',
  easeProfile: 'classic' as const,
  lengthCm: 68,
  attachedAssetIds: ['asset-ref-1'],
  attachedAssetNames: ['runway-drape.png']
};

test('UX-2.2 C2 & D4: default demonstration mode makes zero fetch calls, separates availability from outcome, and never claims reference image analysis', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(null, { status: 500 });
  }) as unknown as typeof fetch;

  try {
    const status = resolveAiServiceAvailability();
    assert.equal(status.availability, 'demonstration');
    assert.equal(status.providerStatus, 'DEMONSTRATION_ONLY');

    const result = await generateConceptVariations(SAMPLE_VARIATION_INPUT);

    assert.equal(fetchCalls, 0);
    assert.equal(result.serviceAvailability, 'demonstration');
    assert.equal(result.operationOutcome, 'demonstration-result');
    assert.equal(result.analyzedReferenceImages, false);
    assert.equal(result.candidates.length, 3);

    for (const candidate of result.candidates) {
      assert.equal(candidate.serviceAvailability, 'demonstration');
      assert.equal(candidate.operationOutcome, 'demonstration-result');
      assert.equal(candidate.analyzedReferenceImages, false);
      assert.ok(candidate.epistemicClaims.length > 0);
      assert.match(candidate.disclaimer, /not visually analyzed/i);
      assert.equal(/silhouette analyzed/i.test(candidate.summary), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('UX-2.2 C2 & TR-01-INC-02: failed configured AI endpoint calls /api/v1/ai/variations, classifies failures honestly, and never silently falls back to demonstration output', async () => {
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  const scenarios: ReadonlyArray<{
    httpStatus: number;
    body: Record<string, unknown>;
    expectedCategory: string;
    expectedProviderStatus: string;
  }> = [
    {
      httpStatus: 503,
      body: {
        ok: false,
        errorCode: 'UNCONFIGURED',
        providerStatus: 'UNCONFIGURED',
        message: 'Server-side GEMINI_API_KEY is not configured.'
      },
      expectedCategory: 'unconfigured',
      expectedProviderStatus: 'UNCONFIGURED'
    },
    {
      httpStatus: 502,
      body: {
        ok: false,
        errorCode: 'AUTHENTICATION_FAILURE',
        providerStatus: 'AUTHENTICATION_FAILURE',
        message: 'AI provider rejected server credentials.'
      },
      expectedCategory: 'auth-failure',
      expectedProviderStatus: 'AUTHENTICATION_FAILURE'
    },
    {
      httpStatus: 429,
      body: {
        ok: false,
        errorCode: 'RATE_LIMITED',
        providerStatus: 'RATE_LIMITED',
        message: 'AI provider rate limit exceeded.'
      },
      expectedCategory: 'rate-limited',
      expectedProviderStatus: 'RATE_LIMITED'
    },
    {
      httpStatus: 504,
      body: {
        ok: false,
        errorCode: 'PROVIDER_TIMEOUT',
        providerStatus: 'TEMPORARILY_DEGRADED',
        message: 'AI provider timed out.'
      },
      expectedCategory: 'timeout',
      expectedProviderStatus: 'TEMPORARILY_DEGRADED'
    }
  ];

  try {
    const status = resolveAiServiceAvailability({ enableLiveEndpoint: true });
    assert.equal(status.availability, 'configured-ready');

    for (const scenario of scenarios) {
      globalThis.fetch = (async (url: unknown) => {
        calledUrls.push(String(url));
        return new Response(JSON.stringify(scenario.body), {
          status: scenario.httpStatus,
          headers: { 'Content-Type': 'application/json' }
        });
      }) as unknown as typeof fetch;

      const failed = await generateConceptVariations(SAMPLE_VARIATION_INPUT, {
        enableLiveEndpoint: true
      });

      assert.equal(failed.serviceAvailability, 'configured-error');
      assert.equal(failed.operationOutcome, 'failed-operation');
      assert.equal(failed.analyzedReferenceImages, false);
      assert.equal(failed.candidates.length, 0);
      assert.equal(failed.failureCategory, scenario.expectedCategory);
      assert.equal(failed.providerStatus, scenario.expectedProviderStatus);
      assert.ok(failed.errorMessage && failed.errorMessage.length > 0);
    }

    assert.equal(calledUrls.length, scenarios.length);
    for (const url of calledUrls) {
      assert.equal(url, CANONICAL_AI_ENDPOINTS.variations);
    }

    // Network failure classifies as server-unavailable with zero synthetic candidates
    globalThis.fetch = (async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:3000');
    }) as unknown as typeof fetch;

    const unreachable = await generateConceptVariations(SAMPLE_VARIATION_INPUT, { mode: 'live' });
    assert.equal(unreachable.operationOutcome, 'failed-operation');
    assert.equal(unreachable.failureCategory, 'server-unavailable');
    assert.equal(unreachable.providerStatus, 'SERVER_UNAVAILABLE');
    assert.equal(unreachable.candidates.length, 0);

    // Explicit demonstration mode remains cleanly invocable after a live failure (with zero fetch calls)
    let demoFetches = 0;
    globalThis.fetch = (async () => {
      demoFetches += 1;
      return new Response(null, { status: 500 });
    }) as unknown as typeof fetch;

    const explicitDemo = await generateConceptVariations(SAMPLE_VARIATION_INPUT, {
      mode: 'demonstration'
    });
    assert.equal(demoFetches, 0);
    assert.equal(explicitDemo.operationOutcome, 'demonstration-result');
    assert.equal(explicitDemo.candidates.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('TR-01-INC-02: fetchAiCapabilities reports honest server status and live success preserves provenance & non-authoritative boundary', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // Unconfigured server capabilities
    globalThis.fetch = (async (url: unknown) => {
      assert.equal(String(url), CANONICAL_AI_ENDPOINTS.capabilities);
      return new Response(
        JSON.stringify({
          apiVersion: 'v1',
          provider: {
            configured: false,
            availabilityStatus: 'UNCONFIGURED',
            availabilityReason: 'GEMINI_API_KEY is not configured.',
            lastCheckedAt: null,
            liveVerified: false
          },
          activeModel: 'gemini-4-hydrogen',
          supportedModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
          supportedOperations: ['concept', 'variations'],
          multimodalVisionSupported: false,
          demonstrationModeAvailable: true,
          limitations: ['Multimodal vision not active in TR-01-INC-02.']
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const cap = await fetchAiCapabilities();
    assert.equal(cap.reachable, true);
    assert.equal(cap.providerStatus, 'UNCONFIGURED');
    assert.equal(cap.liveVerified, false);
    assert.equal(cap.multimodalVisionSupported, false);

    const statusInfo = resolveAiServiceAvailability(undefined, cap);
    assert.equal(statusInfo.availability, 'demonstration');
    assert.equal(statusInfo.providerStatus, 'UNCONFIGURED');

    // Live concept success enforces isApproved: false even if a faulty payload tried to set true
    globalThis.fetch = (async (url: unknown) => {
      assert.equal(String(url), CANONICAL_AI_ENDPOINTS.concept);
      return new Response(
        JSON.stringify({
          ok: true,
          executionMode: 'live-server-gemini',
          analyzedReferenceImages: false,
          specification: {
            ...INITIAL_CONCEPTS[0],
            id: 'ai-concept-live-1',
            isApproved: true // Client must defensively force false
          },
          provenance: {
            providerId: 'google-gemini',
            model: 'gemini-4-hydrogen',
            promptVersion: 'patroner-concept-v1.0',
            promptHash: 'a'.repeat(64),
            executedAt: '2026-12-01T00:00:00.000Z',
            latencyMs: 120,
            requestId: 'req-1'
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const liveConcept = await generateGarmentConcept(
      {
        prompt: 'Tailored wool column skirt',
        category: 'skirt',
        silhouette: 'straight',
        fabricId: INITIAL_CONCEPTS[0].fabric.id,
        colorName: 'Chalk Oatmeal',
        colorHex: '#E8E3D9',
        easeProfile: 'classic',
        lengthCm: 68
      },
      { mode: 'live' }
    );
    assert.equal(liveConcept.executionMode, 'live-server-gemini');
    assert.equal(liveConcept.specification.isApproved, false);
    assert.equal(liveConcept.analyzedReferenceImages, false);
    assert.equal(liveConcept.provenance?.model, 'gemini-4-hydrogen');

    // Live concept failure MUST reject with AiLiveOperationError rather than silently returning demo output
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: false,
          errorCode: 'UNCONFIGURED',
          providerStatus: 'UNCONFIGURED',
          message: 'Server-side GEMINI_API_KEY is not configured.'
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )) as unknown as typeof fetch;

    await assert.rejects(
      () =>
        generateGarmentConcept(
          {
            prompt: 'Tailored wool column skirt',
            category: 'skirt',
            silhouette: 'straight',
            fabricId: INITIAL_CONCEPTS[0].fabric.id,
            colorName: 'Chalk Oatmeal',
            colorHex: '#E8E3D9',
            easeProfile: 'classic',
            lengthCm: 68
          },
          { mode: 'live' }
        ),
      (err: unknown) => {
        assert.ok(err instanceof AiLiveOperationError);
        assert.equal(err.operationOutcome, 'failed-operation');
        assert.equal(err.failureCategory, 'unconfigured');
        assert.equal(err.providerStatus, 'UNCONFIGURED');
        assert.equal(err.httpStatus, 503);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('UX-2.2 Phase 6: generating AI candidates lands in gallery only and never overwrites active spec or concept until explicitly applied', async () => {
  const spec = INITIAL_CONCEPTS[0];
  let state = createInitialStudioState({ projectId: 'proj-ai', spec });
  const initialConceptSnapshot = structuredClone(state.document.concept);

  const batch = await generateConceptVariations({
    brief: 'Evening silk bias skirt',
    title: 'Bias Study',
    category: 'skirt',
    silhouette: 'a-line',
    fabricId: 'silk-charmeuse',
    colorName: 'Midnight Ink',
    colorHex: '#1C212D',
    easeProfile: 'relaxed',
    lengthCm: 76,
    attachedAssetIds: [],
    attachedAssetNames: []
  });

  state = creativeStudioReducer(state, {
    type: 'ADD_AI_CANDIDATES',
    candidates: batch.candidates
  });

  // Gallery receives candidates, active concept untouched, board still uninitialized
  assert.equal(state.document.aiCandidates.length, 3);
  assert.deepEqual(state.document.concept, initialConceptSnapshot);
  assert.equal(Object.keys(state.document.layersById).length, 0);

  // Explicit Apply to Board adds a non-authoritative visual card and updates concept organizer
  const chosenId = batch.candidates[1].id;
  state = creativeStudioReducer(state, {
    type: 'APPLY_AI_CANDIDATE_TO_BOARD',
    candidateId: chosenId
  });
  assert.equal(Object.keys(state.document.layersById).length, 1);
  const addedLayer = Object.values(state.document.layersById)[0];
  assert.equal(addedLayer.authorityTag, 'NON_AUTHORITATIVE_VISUAL_LAYER');
  assert.equal(state.document.concept.title, batch.candidates[1].title);
});
