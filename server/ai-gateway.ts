/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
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
  SERVER_VISION_GOVERNANCE_INVARIANTS,
  VisionRequestContextSchema,
  VisionSourceImageProvenance,
  buildValidatedGarmentVisionAnalysis
} from './schemas/vision-schemas';
import {
  ImageValidationError,
  VISION_IMAGE_LIMITS,
  ValidatedNormalizedImage,
  validateAndNormalizeImageBuffer,
  withScopedVisionTempWorkspace
} from './vision/image-validator';
import { MultipartParseError, parseMultipartUpload } from './vision/multipart-parser';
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
  readonly visionTempBaseDir?: string;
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
        vision: {
          endpointImplemented: true,
          modelSupportsVision: snapshot.vision.modelSupportsVision,
          supported: snapshot.vision.supported,
          availabilityStatus: snapshot.vision.availabilityStatus,
          availabilityReason: snapshot.vision.availabilityReason,
          verifiedByVisionOperation: snapshot.vision.verifiedByVisionOperation,
          lastVerifiedAt: snapshot.vision.lastVerifiedAt,
          activeModel: snapshot.vision.activeModel,
          limits: {
            maxFileBytes: VISION_IMAGE_LIMITS.maxFileBytes,
            maxWidthPx: VISION_IMAGE_LIMITS.maxWidthPx,
            maxHeightPx: VISION_IMAGE_LIMITS.maxHeightPx,
            maxTotalPixels: VISION_IMAGE_LIMITS.maxTotalPixels,
            maxImagesPerRequest: VISION_IMAGE_LIMITS.maxImagesPerRequest,
            acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
          }
        },
        supportedOperations: ['concept', 'variations', 'vision'],
        supportedModels: snapshot.supportedModels,
        activeModel: snapshot.activeModel,
        limitations: [
          'Text-generation capability probes do not prove multimodal vision availability; vision is marked VERIFIED only after a live image analysis succeeds.',
          'All AI text and M04a vision outputs are non-authoritative proposals requiring explicit human designer review and approval.',
          'M04a visual interpretation cannot establish exact fiber composition, hidden internal construction, body measurements, or physical fit.',
          'Authentication and multi-tenant isolation are not implemented in this single-workspace gateway.',
          'Authoritative geometry, grading, cut-path synthesis, and physical-fit certification remain governed by frozen engineering paths.'
        ],
        demonstrationModeAvailable: true,
        multimodalVisionSupported: snapshot.vision.supported,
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

  /**
   * POST /api/v1/ai/vision
   * M04a Multimodal Fashion Vision endpoint accepting bounded multipart/form-data image uploads
   * (1-4 JPEG/PNG/WebP files <= 8 MiB each, <= 4096x4096, <= 16 MP) and optional analysis context.
   * Never persists images to cloud storage and unconditionally cleans up scoped temp files/buffers.
   */
  router.post('/v1/ai/vision', rateLimiter.middleware, async (req: Request, res: Response) => {
    const requestId = res.locals.requestId as string;
    const operationId = `visop_${crypto.randomBytes(8).toString('hex')}`;
    const startedAt = Date.now();
    const { signal, cleanup } = attachClientAbortSignal(res);

    const maxTotalMultipartBytes =
      VISION_IMAGE_LIMITS.maxImagesPerRequest * VISION_IMAGE_LIMITS.maxFileBytes +
      VISION_IMAGE_LIMITS.maxMultipartOverheadBytes;

    try {
      const parsedUpload = await parseMultipartUpload(req, {
        maxFiles: VISION_IMAGE_LIMITS.maxImagesPerRequest,
        maxFileBytes: VISION_IMAGE_LIMITS.maxFileBytes,
        maxTotalBytes: maxTotalMultipartBytes,
        signal
      });

      if (parsedUpload.files.length === 0) {
        sendErrorEnvelope(res, 400, {
          requestId,
          errorCode: 'VALIDATION_ERROR',
          providerStatus: 'PROVIDER_FAILURE',
          message: 'At least one JPEG, PNG, or WebP garment reference image is required.',
          retryable: false
        });
        return;
      }

      // Parse optional analysis context JSON field
      let parsedContextRaw: unknown = {};
      if (parsedUpload.fields.context && parsedUpload.fields.context.trim().length > 0) {
        try {
          parsedContextRaw = JSON.parse(parsedUpload.fields.context);
        } catch {
          for (const f of parsedUpload.files) f.buffer.fill(0);
          sendErrorEnvelope(res, 400, {
            requestId,
            errorCode: 'VALIDATION_ERROR',
            providerStatus: 'PROVIDER_FAILURE',
            message: 'Malformed JSON in optional "context" form field.',
            retryable: false
          });
          return;
        }
      } else if (parsedUpload.fields.designerNote) {
        parsedContextRaw = { designerNote: parsedUpload.fields.designerNote };
      }

      const contextValidation = VisionRequestContextSchema.safeParse(parsedContextRaw);
      if (!contextValidation.success) {
        for (const f of parsedUpload.files) f.buffer.fill(0);
        const details = contextValidation.error.issues.map(issue => ({
          path: issue.path.join('.') || 'context',
          message: issue.message
        }));
        sendErrorEnvelope(res, 400, {
          requestId,
          errorCode: 'VALIDATION_ERROR',
          providerStatus: 'PROVIDER_FAILURE',
          message: 'Vision analysis context failed validation.',
          retryable: false,
          details
        });
        return;
      }

      const analysis = await withScopedVisionTempWorkspace(
        requestId,
        async workspace => {
          const validatedImages: ValidatedNormalizedImage[] = [];
          try {
            for (let i = 0; i < parsedUpload.files.length; i++) {
              const part = parsedUpload.files[i];
              const validated = validateAndNormalizeImageBuffer({
                buffer: part.buffer,
                fileName: part.fileName,
                suppliedMimeType: part.mimeType,
                imageIndex: i
              });
              // Wipe raw uploaded buffer immediately after normalization
              part.buffer.fill(0);
              workspace.stageNormalizedImage(validated);
              validatedImages.push(validated);
            }
          } catch (err) {
            for (const part of parsedUpload.files) part.buffer.fill(0);
            for (const img of validatedImages) img.normalizedBuffer.fill(0);
            throw err;
          }

          const execution = await provider.analyzeGarmentVision(
            {
              images: validatedImages,
              context: contextValidation.data
            },
            { requestId, operationId, signal }
          );

          const sourceImages: VisionSourceImageProvenance[] = validatedImages.map((img, idx) => ({
            imageId: img.imageId,
            fileName: img.fileName,
            detectedFormat: img.detectedFormat,
            width: img.width,
            height: img.height,
            pixelCount: img.pixelCount,
            sizeBytes: img.normalizedSizeBytes,
            sha256: img.sha256,
            metadataStripped: img.metadataStripped,
            viewHint: contextValidation.data.viewHints?.[idx] ?? null
          }));

          return buildValidatedGarmentVisionAnalysis({
            analysisId: `vis_${crypto.randomBytes(8).toString('hex')}`,
            createdAt: execution.provenance.executedAt,
            sourceImages,
            providerOutput: execution.output,
            provenance: execution.provenance
          });
        },
        options.visionTempBaseDir
      );

      logger({
        event: 'api_vision_success',
        requestId,
        method: req.method,
        path: req.path,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        providerStatus: 'AVAILABLE',
        model: analysis.provenance.model
      });

      res.status(200).json({
        ok: true,
        apiVersion: 'v1',
        requestId,
        serviceAvailability: 'configured-ready',
        operationOutcome: 'successful-ai-result',
        analyzedReferenceImages: true,
        analysis,
        governance: SERVER_VISION_GOVERNANCE_INVARIANTS
      });
    } catch (err) {
      if (err instanceof MultipartParseError) {
        logger({
          event: 'api_vision_multipart_error',
          requestId,
          method: req.method,
          path: req.path,
          statusCode: err.statusCode,
          latencyMs: Date.now() - startedAt,
          errorCode: err.errorCode
        });
        if (!res.writableEnded) {
          sendErrorEnvelope(res, err.statusCode, {
            requestId,
            errorCode: err.errorCode,
            providerStatus: err.errorCode === 'REQUEST_CANCELLED' ? 'TEMPORARILY_DEGRADED' : 'PROVIDER_FAILURE',
            message: err.message,
            retryable: err.errorCode === 'REQUEST_CANCELLED'
          });
        }
        return;
      }

      if (err instanceof ImageValidationError) {
        logger({
          event: 'api_vision_image_validation_error',
          requestId,
          method: req.method,
          path: req.path,
          statusCode: err.statusCode,
          latencyMs: Date.now() - startedAt,
          errorCode: err.errorCode
        });
        if (!res.writableEnded) {
          sendErrorEnvelope(res, err.statusCode, {
            requestId,
            errorCode: err.errorCode,
            providerStatus: 'PROVIDER_FAILURE',
            message: err.message,
            retryable: false,
            details: [{ path: 'images', message: err.reasonCode }]
          });
        }
        return;
      }

      const classified =
        err instanceof ProviderInvocationError ? err : classifyProviderError(err);
      logger({
        event: 'api_vision_provider_error',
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
