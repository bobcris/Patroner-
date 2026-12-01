/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from '../../server';
import {
  classifyProviderError,
  emitSanitizedProviderDiagnostic,
  GeminiAiProvider,
  ProviderInvocationError,
  type GeminiClientTransport,
  type GeminiProviderConfig
} from '../provider/gemini-provider';

function makeApiError(status: number, body: unknown): Error & { status: number } {
  const err = new Error(typeof body === 'string' ? body : JSON.stringify(body)) as Error & { status: number };
  err.name = 'ApiError';
  err.status = status;
  return err;
}

test('LQ-02: classifies 401 UNAUTHENTICATED / API_KEY_INVALID as authentication_failure without leaking keys', () => {
  const fakeKey = 'AIzaSyFakeSecretKeyForTesting1234567890';
  const err = makeApiError(401, {
    error: {
      code: 401,
      status: 'UNAUTHENTICATED',
      message: `API key not valid: ${fakeKey} (Bearer eyJhbGciOi.secret.token)`,
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }]
    }
  });

  const classified = classifyProviderError(err, [fakeKey], {
    model: 'gemini-4-hydrogen',
    operation: 'concept',
    elapsedMs: 120
  });

  assert.equal(classified.errorCode, 'AUTHENTICATION_FAILURE');
  assert.equal(classified.providerStatus, 'AUTHENTICATION_FAILURE');
  assert.equal(classified.httpStatus, 502);
  assert.equal(classified.retryable, false);
  assert.equal(classified.diagnostics?.provider, 'google-gemini');
  assert.equal(classified.diagnostics?.model, 'gemini-4-hydrogen');
  assert.equal(classified.diagnostics?.operation, 'concept');
  assert.equal(classified.diagnostics?.category, 'authentication_failure');
  assert.equal(classified.diagnostics?.upstreamHttpStatus, 401);
  assert.equal(classified.diagnostics?.googleApiStatus, 'UNAUTHENTICATED');
  assert.equal(classified.diagnostics?.providerReason, 'API_KEY_INVALID');
  assert.equal(classified.diagnostics?.elapsedMs, 120);
  assert.ok(!classified.diagnostics?.sanitizedSummary?.includes(fakeKey));
  assert.ok(!classified.diagnostics?.sanitizedSummary?.includes('eyJhbGciOi'));
  assert.ok(!classified.message.includes(fakeKey));
});

test('LQ-02: distinguishes billing_restriction from permission_failure on 403 responses', () => {
  const billingErr = makeApiError(403, {
    error: {
      code: 403,
      status: 'PERMISSION_DENIED',
      message: 'This API method requires billing to be enabled.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'BILLING_DISABLED' }]
    }
  });
  const permErr = makeApiError(403, {
    error: {
      code: 403,
      status: 'PERMISSION_DENIED',
      message: 'Generative Language API has not been used in project before or it is disabled.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'SERVICE_DISABLED' }]
    }
  });

  const billing = classifyProviderError(billingErr, [], { model: 'gemini-4-hydrogen', operation: 'vision' });
  const perm = classifyProviderError(permErr, [], { model: 'gemini-4-hydrogen', operation: 'vision' });

  assert.equal(billing.diagnostics?.category, 'billing_restriction');
  assert.equal(billing.diagnostics?.providerReason, 'BILLING_DISABLED');
  assert.equal(billing.errorCode, 'UNAUTHORIZED');
  assert.equal(billing.retryable, false);

  assert.equal(perm.diagnostics?.category, 'permission_failure');
  assert.equal(perm.diagnostics?.providerReason, 'SERVICE_DISABLED');
  assert.equal(perm.errorCode, 'UNAUTHORIZED');
  assert.equal(perm.retryable, false);
});

test('LQ-02: distinguishes quota_exhaustion from rate_limiting and extracts quotaId and retryDelay', () => {
  const quotaErr = makeApiError(429, {
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'You exceeded your current quota, please check your plan and billing details.',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
          violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }]
        },
        {
          '@type': 'type.googleapis.com/google.rpc.RetryInfo',
          retryDelay: '42.5s'
        }
      ]
    }
  });
  const rateErr = makeApiError(429, {
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'Rate limit exceeded: too many requests per minute.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '8s' }]
    }
  });

  const quota = classifyProviderError(quotaErr);
  const rate = classifyProviderError(rateErr);

  assert.equal(quota.httpStatus, 429);
  assert.equal(quota.errorCode, 'RATE_LIMITED');
  assert.equal(quota.diagnostics?.category, 'quota_exhaustion');
  assert.equal(quota.diagnostics?.providerReason, 'GenerateRequestsPerDayPerProjectPerModel');
  assert.equal(quota.diagnostics?.retryAfterSeconds, 42.5);

  assert.equal(rate.httpStatus, 429);
  assert.equal(rate.diagnostics?.category, 'rate_limiting');
  assert.equal(rate.diagnostics?.retryAfterSeconds, 8);
});

test('LQ-02: distinguishes 400 invalid_request and 404 model_restriction from 503/500 service_outage', () => {
  const badReq = classifyProviderError(
    makeApiError(400, {
      error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid JSON schema: unknown field.' }
    })
  );
  assert.equal(badReq.httpStatus, 502);
  assert.equal(badReq.retryable, false);
  assert.equal(badReq.diagnostics?.category, 'invalid_request');
  assert.equal(badReq.diagnostics?.upstreamHttpStatus, 400);
  assert.equal(badReq.diagnostics?.googleApiStatus, 'INVALID_ARGUMENT');

  const notFound = classifyProviderError(
    makeApiError(404, {
      error: { code: 404, status: 'NOT_FOUND', message: 'models/foo is not found for API version v1beta.' }
    })
  );
  assert.equal(notFound.errorCode, 'UNSUPPORTED_MODEL');
  assert.equal(notFound.retryable, false);
  assert.equal(notFound.diagnostics?.category, 'model_restriction');

  const highDemand = classifyProviderError(
    makeApiError(503, {
      error: {
        code: 503,
        status: 'UNAVAILABLE',
        message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'
      }
    }),
    [],
    { model: 'gemini-4-hydrogen', operation: 'concept', elapsedMs: 704 }
  );
  assert.equal(highDemand.httpStatus, 503);
  assert.equal(highDemand.providerStatus, 'TEMPORARILY_DEGRADED');
  assert.equal(highDemand.retryable, true);
  assert.equal(highDemand.diagnostics?.category, 'service_outage');
  assert.equal(highDemand.diagnostics?.upstreamHttpStatus, 503);
  assert.equal(highDemand.diagnostics?.googleApiStatus, 'UNAVAILABLE');
  assert.equal(highDemand.diagnostics?.providerErrorCode, 'UNAVAILABLE');
  assert.equal(highDemand.diagnostics?.elapsedMs, 704);

  const internalErr = classifyProviderError(
    makeApiError(500, {
      error: { code: 500, status: 'INTERNAL', message: 'An internal error has occurred.' }
    })
  );
  assert.equal(internalErr.httpStatus, 502);
  assert.equal(internalErr.diagnostics?.category, 'service_outage');
  assert.equal(internalErr.diagnostics?.upstreamHttpStatus, 500);
  assert.equal(internalErr.diagnostics?.googleApiStatus, 'INTERNAL');
});

test('LQ-02: distinguishes local_timeout, upstream_timeout, request_cancelled, and network_failure', () => {
  const localTimeout = classifyProviderError(
    new ProviderInvocationError({
      message: 'AI provider timed out after 25000ms.',
      errorCode: 'PROVIDER_TIMEOUT',
      providerStatus: 'TEMPORARILY_DEGRADED',
      httpStatus: 504,
      retryable: true
    }),
    [],
    { model: 'gemini-3.1-flash-lite', operation: 'vision', elapsedMs: 25003 }
  );
  assert.equal(localTimeout.diagnostics?.category, 'local_timeout');
  assert.equal(localTimeout.diagnostics?.upstreamHttpStatus, null);

  const upstreamTimeout = classifyProviderError(
    makeApiError(504, {
      error: { code: 504, status: 'DEADLINE_EXCEEDED', message: 'Deadline expired before operation could complete.' }
    })
  );
  assert.equal(upstreamTimeout.diagnostics?.category, 'upstream_timeout');
  assert.equal(upstreamTimeout.diagnostics?.upstreamHttpStatus, 504);

  const netErr = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
  const classifiedNet = classifyProviderError(netErr);
  assert.equal(classifiedNet.httpStatus, 503);
  assert.equal(classifiedNet.diagnostics?.category, 'network_failure');
  assert.equal(classifiedNet.diagnostics?.networkErrorCode, 'ECONNRESET');

  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';
  const classifiedAbort = classifyProviderError(abortErr);
  assert.equal(classifiedAbort.httpStatus, 499);
  assert.equal(classifiedAbort.diagnostics?.category, 'request_cancelled');
});

test('LQ-02: never leaks raw upstream provider messages or secrets in browser-facing gateway responses', async () => {
  const secretKey = 'AIzaSyDoNotLeakThisKeyToBrowser999999999';
  const upstreamRawDetail = `Internal trace key=${secretKey} high-demand shard-west-99`;
  const mockTransport: GeminiClientTransport = {
    probeModel: async () => undefined,
    generateJson: async () => {
      throw makeApiError(503, {
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          message: upstreamRawDetail
        }
      });
    },
    generateMultimodalJson: async () => {
      throw makeApiError(503, {
        error: {
          code: 503,
          status: 'UNAVAILABLE',
          message: upstreamRawDetail
        }
      });
    }
  };

  const config: GeminiProviderConfig = {
    apiKey: secretKey,
    configured: true,
    disabled: false,
    model: 'gemini-4-hydrogen',
    supportedModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    timeoutMs: 25_000,
    healthCacheTtlMs: 60_000
  };

  const provider = new GeminiAiProvider(config, mockTransport);
  const running = await startServer(0, {
    mode: 'production',
    gateway: {
      provider,
      logger: () => undefined
    }
  });

  try {
    const res = await fetch(`http://127.0.0.1:${running.port}/api/v1/ai/concept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Tailored ivory wool skirt',
        category: 'skirt',
        silhouette: 'a-line',
        fabricId: 'fab_wool_gabardine',
        colorName: 'Ivory',
        colorHex: '#F5F2EB',
        easeProfile: 'classic',
        lengthCm: 72
      })
    });
    const text = await res.text();
    const body = JSON.parse(text);

    assert.equal(res.status, 503);
    assert.equal(body.ok, false);
    assert.equal(body.errorCode, 'PROVIDER_FAILURE');
    assert.equal(body.providerStatus, 'TEMPORARILY_DEGRADED');
    assert.equal(body.operationOutcome, 'failed-operation');
    assert.equal(body.analyzedReferenceImages, false);
    assert.equal(body.governance?.m00Status, 'NOT_ACCEPTED');
    assert.equal(body.governance?.isProductionReady, false);
    assert.equal(body.governance?.isCertified, false);
    // Browser client must NEVER see raw upstream payload, shard identifiers, diagnostics object, or API key.
    assert.ok(!text.includes(secretKey));
    assert.ok(!text.includes('shard-west-99'));
    assert.equal(body.diagnostics, undefined);
    assert.equal(body.sanitizedSummary, undefined);
  } finally {
    await running.close();
  }
});

test('LQ-02: rejects unconfined diagnostic log paths outside .aistudio/tr01-control/', () => {
  const forbiddenPath = '/tmp/should-never-be-written-patroner.jsonl';
  process.env.PATRONER_DIAGNOSTIC_LOG_FILE = forbiddenPath;
  try {
    emitSanitizedProviderDiagnostic(
      {
        provider: 'google-gemini',
        model: 'gemini-4-hydrogen',
        operation: 'concept',
        category: 'service_outage',
        upstreamHttpStatus: 503,
        googleApiStatus: 'UNAVAILABLE',
        providerErrorCode: 'UNAVAILABLE',
        providerReason: null,
        sanitizedSummary: 'Service unavailable',
        correlationId: null,
        retryAfterSeconds: null,
        networkErrorCode: null,
        elapsedMs: 500
      },
      'req_test123'
    );
    assert.equal(fs.existsSync(forbiddenPath), false);
  } finally {
    delete process.env.PATRONER_DIAGNOSTIC_LOG_FILE;
  }
});
