/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { PRESET_FABRICS } from '../src/domain/design/preset-fabrics';
import type { DesignSpecification } from '../src/types';
import type { AiConceptCandidate, AiEpistemicClaim } from '../src/features/creative-studio/types';
import {
  AiGatewayErrorCode,
  ApiErrorEnvelope,
  CapabilitiesDocument,
  ConceptRequestSchema,
  ProviderAvailabilityStatus,
  SERVER_GOVERNANCE_INVARIANTS,
  VariationsRequestSchema
} from './schemas/ai-schemas';
import {
  AiProvider,
  GeminiAiProvider,
  ProviderInvocationError,
  classifyProviderError
} from './provider/gemini-provider';
import {
  RateLimiterInstance,
  SafeLogger,
  createRateLimiter,
  defaultSafeLogger,
  generateRequestId
} from './security';

export const DEFAULT_MAX_REQUEST_BYTES = 64 * 1024; // 64 KiB JSON cap for text-only TR-01-INC-02 endpoints

export interface AiGatewayRouterOptions {
  readonly provider?: AiProvider;
  readonly rateLimiter?: RateLimiterInstance;
  readonly maxRequestBytes?: number;
  readonly logger?: SafeLogger;
}

function sendErrorEnvelope(
  res: Response,
  statusCode: number,
  params: {
    readonly requestId: string;
    readonly errorCode: AiGatewayErrorCode;
    readonly providerStatus: ProviderAvailabilityStatus;
    readonly message: string;
    readonly retryable: boolean;
    readonly details?: ReadonlyArray<{ readonly path: string; readonly message: string }>;
  }
): void {
  const envelope: ApiErrorEnvelope = {
    ok: false,
    apiVersion: 'v1',
    requestId: params.requestId,
    errorCode: params.errorCode,
    providerStatus: params.providerStatus,
    operationOutcome: 'failed-operation',
    analyzedReferenceImages: false,
    message: params.message,
    retryable: params.retryable,
    ...(params.details ? { details: params.details } : {}),
    governance: SERVER_GOVERNANCE_INVARIANTS
  };
  res.status(statusCode).json(envelope);
}

function resolveFabricByIdOrHint(fabricId: string, fabricHint?: string) {
  const exact = PRESET_FABRICS.find(f => f.id === fabricId);
  if (exact) return exact;
  if (fabricHint) {
    const lower = fabricHint.toLowerCase();
    const byHint = PRESET_FABRICS.find(
      f => f.name.toLowerCase().includes(lower) || lower.includes(f.name.toLowerCase())
    );
    if (byHint) return byHint;
  }
  return PRESET_FABRICS[0];
}

function attachClientAbortSignal(res: Response): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => res.off('close', onClose)
  };
}

/**
 * Creates the canonical `/api` router mounting:
 * - GET  /v1/capabilities
 * - POST /v1/ai/concept
 * - POST /v1/ai/variations
 * - Structured JSON 404 fallback for any unknown /api/* route
 */
export function createAiGatewayRouter(options: AiGatewayRouterOptions = {}): Router {
  const router = express.Router();
  const provider: AiProvider = options.provider ?? new GeminiAiProvider();
  const maxRequestBytes = options.maxRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
  const rateLimiter =
    options.rateLimiter ??
    createRateLimiter({
      windowMs: 60_000,
      maxRequests: 30
    });
  const logger: SafeLogger = options.logger ?? defaultSafeLogger;

  // Assign opaque request ID per API request
  router.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = generateRequestId();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  // Strict JSON body size cap
  router.use(
    express.json({
      limit: maxRequestBytes,
      strict: true
    })
  );

  // Convert body-parser JSON syntax & payload-too-large errors into structured envelopes
  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const requestId = (res.locals.requestId as string | undefined) ?? generateRequestId();
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413) {
      logger({
        event: 'api_payload_too_large',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 413,
        errorCode: 'PAYLOAD_TOO_LARGE'
      });
      sendErrorEnvelope(res, 413, {
        requestId,
        errorCode: 'PAYLOAD_TOO_LARGE',
        providerStatus: 'PROVIDER_FAILURE',
        message: `Request body exceeds maximum allowed size (${maxRequestBytes} bytes).`,
        retryable: false
      });
      return;
    }
    if (bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400) {
      logger({
        event: 'api_malformed_json',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR'
      });
      sendErrorEnvelope(res, 400, {
        requestId,
        errorCode: 'VALIDATION_ERROR',
        providerStatus: 'PROVIDER_FAILURE',
        message: 'Malformed JSON request body.',
        retryable: false
      });
      return;
    }
    next(err);
  });

  /**
   * GET /api/v1/capabilities
   * Reports API version, provider configuration, actual availability status, models, and limitations.
   * Never exposes API keys, environment secret values, or internal credentials.
   */
  router.get('/v1/capabilities', async (req: Request, res: Response) => {
    const requestId = res.locals.requestId as string;
    const probe = req.query.probe === 'true' || req.query.probe === '1';

    if (probe) {
      let rateLimited = false;
      rateLimiter.middleware(req, res, () => {
        // allowed
      });
      if (res.headersSent) {
        rateLimited = true;
      }
      if (rateLimited) return;
    }

    const { signal, cleanup } = attachClientAbortSignal(res);
    const startedAt = Date.now();
    try {
      const snapshot = await provider.getAvailability({ probe, signal });
      const document: CapabilitiesDocument = {
        apiVersion: 'v1',
        provider: {
          id: 'google-gemini',
          sdk: '@google/genai',
          configured: snapshot.configured,
          availabilityStatus: snapshot.availabilityStatus,
          availabilityReason: snapshot.availabilityReason,
          lastCheckedAt: snapshot.lastCheckedAt,
          liveVerified: snapshot.liveVerified
        },
        supportedOperations: ['concept', 'variations'],
        supportedModels: snapshot.supportedModels,
        activeModel: snapshot.activeModel,
        limitations: [
          'Multimodal image vision analysis is not active in TR-01-INC-02 (deferred to M04a).',
          'All AI outputs are non-authoritative proposals requiring explicit human designer approval.',
          'Authentication and multi-tenant isolation are not implemented in this single-workspace gateway.',
          'Authoritative geometry, grading, cut-path synthesis, and physical-fit certification remain governed by frozen engineering paths.'
        ],
        demonstrationModeAvailable: true,
        multimodalVisionSupported: false,
        securityPosture: {
          serverOnlyCredentials: true,
          authenticationImplemented: false,
          tenantIsolationImplemented: false,
          rateLimitWindowMs: rateLimiter.windowMs,
          rateLimitMaxRequests: rateLimiter.maxRequests,
          maxRequestBytes
        },
        governance: SERVER_GOVERNANCE_INVARIANTS
      };

      logger({
        event: 'api_capabilities',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        providerStatus: snapshot.availabilityStatus,
        model: snapshot.activeModel
      });

      res.status(200).json(document);
    } catch (err) {
      const classified = classifyProviderError(err);
      logger({
        event: 'api_capabilities_error',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: classified.httpStatus,
        errorCode: classified.errorCode,
        providerStatus: classified.providerStatus
      });
      sendErrorEnvelope(res, classified.httpStatus, {
        requestId,
        errorCode: classified.errorCode,
        providerStatus: classified.providerStatus,
        message: classified.message,
        retryable: classified.retryable
      });
    } finally {
      cleanup();
    }
  });

  /**
   * POST /api/v1/ai/concept
   * Generates a single structured non-authoritative DesignSpecification proposal via server-side Gemini.
   */
  router.post('/v1/ai/concept', rateLimiter.middleware, async (req: Request, res: Response) => {
    const requestId = res.locals.requestId as string;
    const startedAt = Date.now();
    const parsed = ConceptRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      const details = parsed.error.issues.map(issue => ({
        path: issue.path.join('.') || 'body',
        message: issue.message
      }));
      logger({
        event: 'api_concept_validation_error',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR'
      });
      sendErrorEnvelope(res, 400, {
        requestId,
        errorCode: 'VALIDATION_ERROR',
        providerStatus: 'PROVIDER_FAILURE',
        message: 'Concept generation request failed validation.',
        retryable: false,
        details
      });
      return;
    }

    const input = parsed.data;
    const { signal, cleanup } = attachClientAbortSignal(res);

    try {
      const execution = await provider.generateConcept(input, { requestId, signal });
      const selectedFabric = resolveFabricByIdOrHint(input.fabricId);

      const designNotes = [...execution.output.designNotes];
      if (input.referenceImageName) {
        designNotes.push(
          `Reference image metadata attached ("${input.referenceImageName}"); automated visual silhouette analysis is not active in TR-01-INC-02.`
        );
      }

      const specification: DesignSpecification = {
        id: `ai-concept-${Date.now().toString(36)}`,
        name: execution.output.name,
        prompt: input.prompt,
        garmentCategory: input.category,
        silhouette: input.silhouette,
        fabric: selectedFabric,
        color: {
          name: input.colorName,
          hex: input.colorHex
        },
        easeProfile: input.easeProfile,
        lengthCm: input.lengthCm,
        constructionFeatures: execution.output.constructionFeatures.map((feat, idx) => ({
          id: `ai-feat-${Date.now().toString(36)}-${idx + 1}`,
          category: feat.category,
          name: feat.name,
          description: feat.description,
          patternImpact: feat.patternImpact
        })),
        designNotes,
        // Hard-forced non-authoritative governance invariant: AI can never auto-approve
        isApproved: false,
        version: 1,
        aiEstimates: {
          suggestedSilhouette: execution.output.suggestedSilhouette,
          styleConfidenceScore: Math.round(execution.output.styleConfidenceScore),
          suggestedFabrics: execution.output.suggestedFabrics,
          technicalAdvice: execution.output.technicalAdvice,
          disclaimer:
            'Live Gemini text proposal (non-authoritative). Reference images were not visually analyzed. Human designer approval is required before drafting.'
        }
      };

      logger({
        event: 'api_concept_success',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        providerStatus: 'AVAILABLE',
        model: execution.provenance.model
      });

      res.status(200).json({
        ok: true,
        apiVersion: 'v1',
        requestId,
        executionMode: 'live-server-gemini',
        serviceAvailability: 'configured-ready',
        operationOutcome: 'successful-ai-result',
        analyzedReferenceImages: false,
        specification,
        provenance: execution.provenance,
        governance: SERVER_GOVERNANCE_INVARIANTS
      });
    } catch (err) {
      const classified =
        err instanceof ProviderInvocationError ? err : classifyProviderError(err);
      logger({
        event: 'api_concept_error',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: classified.httpStatus,
        latencyMs: Date.now() - startedAt,
        errorCode: classified.errorCode,
        providerStatus: classified.providerStatus
      });
      if (!res.writableEnded) {
        sendErrorEnvelope(res, classified.httpStatus, {
          requestId,
          errorCode: classified.errorCode,
          providerStatus: classified.providerStatus,
          message: classified.message,
          retryable: classified.retryable
        });
      }
    } finally {
      cleanup();
    }
  });

  /**
   * POST /api/v1/ai/variations
   * Generates up to 3 structured non-authoritative AiConceptCandidate variations via server-side Gemini.
   */
  router.post('/v1/ai/variations', rateLimiter.middleware, async (req: Request, res: Response) => {
    const requestId = res.locals.requestId as string;
    const startedAt = Date.now();
    const parsed = VariationsRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      const details = parsed.error.issues.map(issue => ({
        path: issue.path.join('.') || 'body',
        message: issue.message
      }));
      logger({
        event: 'api_variations_validation_error',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR'
      });
      sendErrorEnvelope(res, 400, {
        requestId,
        errorCode: 'VALIDATION_ERROR',
        providerStatus: 'PROVIDER_FAILURE',
        message: 'Concept variations request failed validation.',
        retryable: false,
        details
      });
      return;
    }

    const input = parsed.data;
    const { signal, cleanup } = attachClientAbortSignal(res);

    try {
      const execution = await provider.generateVariations(input, { requestId, signal });
      const nowIso = execution.provenance.executedAt;

      const candidates: AiConceptCandidate[] = execution.output.variations.map((item, idx) => {
        const fabric = resolveFabricByIdOrHint(input.fabricId, item.fabricHint);
        const clampedLength = Math.max(25, Math.min(160, Math.round(item.lengthCm)));
        const claims: AiEpistemicClaim[] = [
          {
            field: 'silhouette',
            value: item.silhouette,
            tag: 'INFERRED_CATEGORY_PRIOR',
            rationale: `Proposed by server-side Gemini (${execution.provenance.model}) from text brief only.`
          },
          {
            field: 'fabric',
            value: fabric.name,
            tag: 'INFERRED_CATEGORY_PRIOR',
            rationale: `Mapped from model hint ("${item.fabricHint}") to curated atelier catalog.`
          },
          {
            field: 'targetLengthCm',
            value: `${clampedLength} cm`,
            tag: 'AMBIGUOUS_REQUIRES_CONFIRMATION',
            rationale: 'Visual target length proposed by AI; requires explicit designer confirmation before drafting.'
          }
        ];

        const notes = [...item.designNotes];
        if (input.attachedAssetNames.length > 0) {
          notes.push(
            `Board references listed as context metadata only (${input.attachedAssetNames.slice(0, 3).join(', ')}). Multimodal image vision is not active in TR-01-INC-02.`
          );
        }

        return {
          id: `live-cand-${Date.now().toString(36)}-${idx + 1}`,
          createdAt: nowIso,
          serviceAvailability: 'configured-ready',
          operationOutcome: 'successful-ai-result',
          analyzedReferenceImages: false,
          referencedAssetIds: [...input.attachedAssetIds],
          title: item.title,
          summary: item.summary,
          garmentCategory: input.category,
          silhouette: item.silhouette,
          fabricId: fabric.id,
          fabricName: fabric.name,
          colorName: item.colorName,
          colorHex: item.colorHex,
          easeProfile: item.easeProfile,
          lengthCm: clampedLength,
          constructionFeatures: item.constructionFeatures.map((feat, fIdx) => ({
            id: `live-feat-${idx + 1}-${fIdx + 1}`,
            category: feat.category,
            name: feat.name,
            description: feat.description,
            patternImpact: feat.patternImpact
          })),
          designNotes: notes,
          epistemicClaims: claims,
          disclaimer: `Live Gemini text proposal (${execution.provenance.model}). Reference images were not visually analyzed. Candidate is non-authoritative and cannot overwrite your active specification until explicitly applied or promoted.`
        };
      });

      logger({
        event: 'api_variations_success',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        providerStatus: 'AVAILABLE',
        model: execution.provenance.model
      });

      res.status(200).json({
        ok: true,
        apiVersion: 'v1',
        requestId,
        serviceAvailability: 'configured-ready',
        operationOutcome: 'successful-ai-result',
        analyzedReferenceImages: false,
        candidates,
        provenance: execution.provenance,
        governance: SERVER_GOVERNANCE_INVARIANTS
      });
    } catch (err) {
      const classified =
        err instanceof ProviderInvocationError ? err : classifyProviderError(err);
      logger({
        event: 'api_variations_error',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: classified.httpStatus,
        latencyMs: Date.now() - startedAt,
        errorCode: classified.errorCode,
        providerStatus: classified.providerStatus
      });
      if (!res.writableEnded) {
        sendErrorEnvelope(res, classified.httpStatus, {
          requestId,
          errorCode: classified.errorCode,
          providerStatus: classified.providerStatus,
          message: classified.message,
          retryable: classified.retryable
        });
      }
    } finally {
      cleanup();
    }
  });

  // Structured JSON 404 for any unknown /api/* route (never falls through to SPA HTML)
  router.use((req: Request, res: Response) => {
    const requestId = (res.locals.requestId as string | undefined) ?? generateRequestId();
    logger({
      event: 'api_route_not_found',
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: 404,
      errorCode: 'ROUTE_NOT_FOUND'
    });
    sendErrorEnvelope(res, 404, {
      requestId,
      errorCode: 'ROUTE_NOT_FOUND',
      providerStatus: 'PROVIDER_FAILURE',
      message: `API route not found: ${req.method} ${req.originalUrl}`,
      retryable: false
    });
  });

  // Catch-all error handler returning safe JSON envelope without stack traces or secrets
  router.use((_err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = (res.locals.requestId as string | undefined) ?? generateRequestId();
    logger({
      event: 'api_internal_error',
      requestId,
      method: req.method,
      path: req.path,
      statusCode: 500,
      errorCode: 'INTERNAL_ERROR'
    });
    if (!res.headersSent) {
      sendErrorEnvelope(res, 500, {
        requestId,
        errorCode: 'INTERNAL_ERROR',
        providerStatus: 'PROVIDER_FAILURE',
        message: 'Internal AI gateway error.',
        retryable: true
      });
    }
  });

  return router;
}
