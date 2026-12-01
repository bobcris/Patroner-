/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DesignSpecification, EaseProfile, GarmentCategory, Silhouette } from '../../types';
import { PRESET_FABRICS } from '../../domain/design/preset-fabrics';
import type {
  AiCapabilitiesSummary,
  AiConceptCandidate,
  AiEpistemicClaim,
  AiExecutionProvenance,
  AiFailureCategory,
  AiOperationOutcome,
  AiProviderAvailabilityStatus,
  AiServiceAvailability,
  AiVisionCapabilitiesSummary,
  GarmentVisionAnalysis,
  VisionApprovalSummaryState,
  VisionCapabilityStatus,
  VisionFinding,
  VisionFindingReviewDecision,
  VisionViewRef
} from '../../features/creative-studio/types';

/**
 * Canonical versioned server AI Gateway endpoints (TR-01-INC-02 + TR-01-INC-03).
 * All provider credentials remain strictly server-side.
 */
export const CANONICAL_AI_ENDPOINTS = Object.freeze({
  capabilities: '/api/v1/capabilities',
  concept: '/api/v1/ai/concept',
  variations: '/api/v1/ai/variations',
  vision: '/api/v1/ai/vision'
});

export const VISION_UPLOAD_LIMITS = Object.freeze({
  maxFileBytes: 8 * 1024 * 1024, // 8 MiB compressed per image
  maxWidthPx: 4096,
  maxHeightPx: 4096,
  maxTotalPixels: 16_000_000,
  maxImagesPerRequest: 4,
  acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as readonly string[],
  acceptedExtensions: ['.jpg', '.jpeg', '.png', '.webp'] as readonly string[]
});

export interface ConceptGenerationInput {
  prompt: string;
  category: GarmentCategory;
  silhouette: Silhouette;
  fabricId: string;
  colorName: string;
  colorHex: string;
  easeProfile: EaseProfile;
  lengthCm: number;
  referenceImageBase64?: string;
  referenceImageName?: string;
}

export interface ConceptGenerationResult {
  specification: DesignSpecification;
  executionMode: 'live-server-gemini' | 'studio-demonstration-mode';
  engineNotes: string;
  analyzedReferenceImages?: boolean;
  provenance?: AiExecutionProvenance;
}

export interface ConceptGenerationOptions {
  /** Explicitly opt into calling the server-side `/api/v1/ai/*` gateway. */
  enableLiveEndpoint?: boolean;
  /**
   * Explicit execution mode override:
   * - 'live': invoke the server-side AI gateway (fails explicitly on error; never falls back silently)
   * - 'demonstration': invoke deterministic local Demonstration Mode with zero network calls
   * - 'auto' (default): follow `enableLiveEndpoint` / `VITE_ENABLE_FASHION_CONCEPT_API`
   */
  mode?: 'auto' | 'live' | 'demonstration';
  endpointUrl?: string;
  signal?: AbortSignal;
}

interface GatewayErrorEnvelopeShape {
  ok?: boolean;
  errorCode?: string;
  providerStatus?: AiProviderAvailabilityStatus;
  message?: string;
  retryable?: boolean;
  requestId?: string;
}

export interface ClassifiedClientFailure {
  readonly errorCode: string;
  readonly providerStatus: AiProviderAvailabilityStatus;
  readonly failureCategory: AiFailureCategory;
  readonly httpStatus: number | null;
  readonly retryable: boolean;
  readonly message: string;
  readonly statusNote: string;
}

/**
 * Typed failure thrown when a live server AI concept operation fails.
 * Enforces Mandatory Correction 2: a failed live operation MUST remain a failure
 * and must NEVER silently return successful demonstration output.
 */
export class AiLiveOperationError extends Error {
  readonly errorCode: string;
  readonly providerStatus: AiProviderAvailabilityStatus;
  readonly failureCategory: AiFailureCategory;
  readonly httpStatus: number | null;
  readonly retryable: boolean;
  readonly operationOutcome = 'failed-operation' as const;
  readonly analyzedReferenceImages = false as const;

  constructor(failure: ClassifiedClientFailure) {
    super(failure.message);
    this.name = 'AiLiveOperationError';
    this.errorCode = failure.errorCode;
    this.providerStatus = failure.providerStatus;
    this.failureCategory = failure.failureCategory;
    this.httpStatus = failure.httpStatus;
    this.retryable = failure.retryable;
  }
}

function isLiveConceptEndpointEnabled(options?: ConceptGenerationOptions): boolean {
  if (options?.mode === 'live') return true;
  if (options?.mode === 'demonstration') return false;
  if (typeof options?.enableLiveEndpoint === 'boolean') {
    return options.enableLiveEndpoint;
  }
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  return metaEnv?.VITE_ENABLE_FASHION_CONCEPT_API === 'true';
}

function classifyGatewayFailure(params: {
  httpStatus: number | null;
  envelope?: GatewayErrorEnvelopeShape | null;
  fallbackMessage?: string;
  isAbort?: boolean;
  isNetworkError?: boolean;
}): ClassifiedClientFailure {
  const { httpStatus, envelope, fallbackMessage, isAbort, isNetworkError } = params;
  const code = envelope?.errorCode ?? '';
  const providerStatusFromServer = envelope?.providerStatus;

  if (isAbort || code === 'REQUEST_CANCELLED') {
    return {
      errorCode: 'REQUEST_CANCELLED',
      providerStatus: 'TEMPORARILY_DEGRADED',
      failureCategory: 'cancelled',
      httpStatus,
      retryable: true,
      message: envelope?.message ?? 'AI request was cancelled before completion.',
      statusNote: 'Live AI request was cancelled. No AI analysis was completed.'
    };
  }

  if (isNetworkError) {
    const detail = fallbackMessage ? ` (${fallbackMessage})` : '';
    return {
      errorCode: 'SERVER_UNAVAILABLE',
      providerStatus: 'SERVER_UNAVAILABLE',
      failureCategory: 'server-unavailable',
      httpStatus: null,
      retryable: true,
      message: `AI server is unreachable${detail}. Use Demonstration Mode explicitly if you want local synthesis.`,
      statusNote: 'AI server endpoint could not be reached. No AI analysis was completed.'
    };
  }

  if (code === 'UNCONFIGURED' || providerStatusFromServer === 'UNCONFIGURED') {
    return {
      errorCode: 'UNCONFIGURED',
      providerStatus: 'UNCONFIGURED',
      failureCategory: 'unconfigured',
      httpStatus,
      retryable: false,
      message:
        envelope?.message ??
        'Live AI provider is not configured on the server (HTTP 503). Switch explicitly to Demonstration Mode for local synthesis.',
      statusNote: `AI provider is unconfigured on the server (HTTP ${httpStatus ?? 503}). No AI analysis was completed.`
    };
  }

  if (code === 'DISABLED' || providerStatusFromServer === 'DISABLED') {
    return {
      errorCode: 'DISABLED',
      providerStatus: 'DISABLED',
      failureCategory: 'disabled',
      httpStatus,
      retryable: false,
      message:
        envelope?.message ??
        'Server-side AI gateway is disabled. Switch explicitly to Demonstration Mode for local synthesis.',
      statusNote: `AI gateway is disabled (HTTP ${httpStatus ?? 503}). No AI analysis was completed.`
    };
  }

  if (code === 'AUTHENTICATION_FAILURE' || providerStatusFromServer === 'AUTHENTICATION_FAILURE') {
    return {
      errorCode: 'AUTHENTICATION_FAILURE',
      providerStatus: 'AUTHENTICATION_FAILURE',
      failureCategory: 'auth-failure',
      httpStatus,
      retryable: false,
      message:
        envelope?.message ??
        `AI provider rejected server credentials (HTTP ${httpStatus ?? 502}).`,
      statusNote: `AI provider authentication failed (HTTP ${httpStatus ?? 502}). No AI analysis was completed.`
    };
  }

  if (code === 'UNAUTHORIZED' || providerStatusFromServer === 'UNAUTHORIZED') {
    return {
      errorCode: 'UNAUTHORIZED',
      providerStatus: 'UNAUTHORIZED',
      failureCategory: 'unauthorized',
      httpStatus,
      retryable: false,
      message:
        envelope?.message ??
        `AI provider denied permission for the configured model (HTTP ${httpStatus ?? 502}).`,
      statusNote: `AI provider permission denied (HTTP ${httpStatus ?? 502}). No AI analysis was completed.`
    };
  }

  if (httpStatus === 429 || code === 'RATE_LIMITED' || providerStatusFromServer === 'RATE_LIMITED') {
    return {
      errorCode: 'RATE_LIMITED',
      providerStatus: 'RATE_LIMITED',
      failureCategory: 'rate-limited',
      httpStatus: httpStatus ?? 429,
      retryable: true,
      message:
        envelope?.message ??
        'AI gateway or provider rate limit exceeded (HTTP 429). Wait briefly before retrying.',
      statusNote: 'AI request rate-limited (HTTP 429). No AI analysis was completed.'
    };
  }

  if (httpStatus === 504 || code === 'PROVIDER_TIMEOUT') {
    return {
      errorCode: 'PROVIDER_TIMEOUT',
      providerStatus: 'TEMPORARILY_DEGRADED',
      failureCategory: 'timeout',
      httpStatus: httpStatus ?? 504,
      retryable: true,
      message:
        envelope?.message ??
        'AI provider timed out before returning a response (HTTP 504).',
      statusNote: 'AI provider timed out (HTTP 504). No AI analysis was completed.'
    };
  }

  if (httpStatus === 501 || code === 'UNSUPPORTED_MODEL') {
    return {
      errorCode: 'UNSUPPORTED_MODEL',
      providerStatus: providerStatusFromServer ?? 'PROVIDER_FAILURE',
      failureCategory: 'unsupported-model',
      httpStatus: 501,
      retryable: false,
      message:
        envelope?.message ??
        'Configured AI model does not support multimodal garment vision analysis.',
      statusNote: 'Configured model does not support multimodal vision (HTTP 501). No visual analysis was completed.'
    };
  }

  if (
    httpStatus === 400 ||
    httpStatus === 413 ||
    httpStatus === 415 ||
    code === 'VALIDATION_ERROR' ||
    code === 'PAYLOAD_TOO_LARGE' ||
    code === 'UNSUPPORTED_MEDIA_TYPE' ||
    code === 'INVALID_IMAGE'
  ) {
    return {
      errorCode:
        code ||
        (httpStatus === 413
          ? 'PAYLOAD_TOO_LARGE'
          : httpStatus === 415
            ? 'UNSUPPORTED_MEDIA_TYPE'
            : 'VALIDATION_ERROR'),
      providerStatus: providerStatusFromServer ?? 'PROVIDER_FAILURE',
      failureCategory: 'validation-error',
      httpStatus,
      retryable: false,
      message:
        envelope?.message ??
        `AI request failed validation (HTTP ${httpStatus ?? 400}).`,
      statusNote: `AI request validation failed (HTTP ${httpStatus ?? 400}). No AI analysis was completed.`
    };
  }

  if (httpStatus === 404 || code === 'ROUTE_NOT_FOUND') {
    return {
      errorCode: 'ROUTE_NOT_FOUND',
      providerStatus: 'SERVER_UNAVAILABLE',
      failureCategory: 'server-unavailable',
      httpStatus: 404,
      retryable: false,
      message:
        envelope?.message ??
        'AI gateway endpoint was not found (HTTP 404). Verify that the Patroner backend server is running.',
      statusNote: 'Configured AI endpoint returned HTTP 404. No AI analysis was completed.'
    };
  }

  return {
    errorCode: code || 'PROVIDER_FAILURE',
    providerStatus: providerStatusFromServer ?? 'PROVIDER_FAILURE',
    failureCategory: 'provider-failure',
    httpStatus,
    retryable: envelope?.retryable ?? true,
    message:
      envelope?.message ??
      fallbackMessage ??
      `AI service error (HTTP ${httpStatus ?? 'unknown'}). No AI analysis was completed.`,
    statusNote: `Configured AI endpoint returned HTTP ${httpStatus ?? 'unknown'}. No AI analysis was completed.`
  };
}

async function tryParseJsonEnvelope(res: Response): Promise<GatewayErrorEnvelopeShape | null> {
  try {
    const parsed = (await res.json()) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as GatewayErrorEnvelopeShape;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Queries `GET /api/v1/capabilities` to inspect actual server-side provider status,
 * active model, limitations, and live verification state. Never exposes secrets.
 */
export async function fetchAiCapabilities(options?: {
  probe?: boolean;
  endpointUrl?: string;
  signal?: AbortSignal;
}): Promise<AiCapabilitiesSummary> {
  const checkedLocallyAt = new Date().toISOString();
  const baseUrl = options?.endpointUrl ?? CANONICAL_AI_ENDPOINTS.capabilities;
  const url = options?.probe ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}probe=true` : baseUrl;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options?.signal
    });

    if (!res.ok) {
      const envelope = await tryParseJsonEnvelope(res);
      const classified = classifyGatewayFailure({ httpStatus: res.status, envelope });
      return {
        reachable: false,
        apiVersion: 'v1',
        providerStatus: classified.providerStatus,
        configured: false,
        liveVerified: false,
        availabilityReason: classified.message,
        activeModel: null,
        supportedModels: [],
        supportedOperations: [],
        multimodalVisionSupported: false,
        demonstrationModeAvailable: true,
        limitations: ['Server capabilities endpoint returned an error; Demonstration Mode remains available locally.'],
        lastCheckedAt: null,
        checkedLocallyAt,
        errorMessage: classified.message
      };
    }

    const payload = (await res.json()) as {
      apiVersion?: string;
      provider?: {
        configured?: boolean;
        availabilityStatus?: AiProviderAvailabilityStatus;
        availabilityReason?: string;
        lastCheckedAt?: string | null;
        liveVerified?: boolean;
      };
      vision?: {
        endpointImplemented?: boolean;
        modelSupportsVision?: boolean;
        supported?: boolean;
        availabilityStatus?: VisionCapabilityStatus;
        availabilityReason?: string;
        verifiedByVisionOperation?: boolean;
        lastVerifiedAt?: string | null;
        activeModel?: string | null;
        limits?: {
          maxFileBytes?: number;
          maxWidthPx?: number;
          maxHeightPx?: number;
          maxTotalPixels?: number;
          maxImagesPerRequest?: number;
          acceptedMimeTypes?: string[];
        };
      };
      activeModel?: string;
      supportedModels?: string[];
      supportedOperations?: string[];
      multimodalVisionSupported?: boolean;
      demonstrationModeAvailable?: boolean;
      limitations?: string[];
    };

    if (!payload || typeof payload !== 'object' || !payload.provider?.availabilityStatus) {
      return {
        reachable: false,
        apiVersion: 'v1',
        providerStatus: 'SERVER_UNAVAILABLE',
        configured: false,
        liveVerified: false,
        availabilityReason: 'Server capabilities response was malformed.',
        activeModel: null,
        supportedModels: [],
        supportedOperations: [],
        multimodalVisionSupported: false,
        demonstrationModeAvailable: true,
        limitations: ['Unable to verify server capabilities; Demonstration Mode remains available locally.'],
        lastCheckedAt: null,
        checkedLocallyAt,
        errorMessage: 'Malformed capabilities document returned by server.'
      };
    }

    const visionSummary: AiVisionCapabilitiesSummary | undefined = payload.vision?.availabilityStatus
      ? {
          endpointImplemented: Boolean(payload.vision.endpointImplemented),
          modelSupportsVision: Boolean(payload.vision.modelSupportsVision),
          supported: Boolean(payload.vision.supported),
          availabilityStatus: payload.vision.availabilityStatus,
          availabilityReason:
            payload.vision.availabilityReason ?? 'Server reported multimodal vision capability status.',
          verifiedByVisionOperation: Boolean(payload.vision.verifiedByVisionOperation),
          lastVerifiedAt: payload.vision.lastVerifiedAt ?? null,
          activeModel: typeof payload.vision.activeModel === 'string' ? payload.vision.activeModel : null,
          limits: {
            maxFileBytes: payload.vision.limits?.maxFileBytes ?? VISION_UPLOAD_LIMITS.maxFileBytes,
            maxWidthPx: payload.vision.limits?.maxWidthPx ?? VISION_UPLOAD_LIMITS.maxWidthPx,
            maxHeightPx: payload.vision.limits?.maxHeightPx ?? VISION_UPLOAD_LIMITS.maxHeightPx,
            maxTotalPixels: payload.vision.limits?.maxTotalPixels ?? VISION_UPLOAD_LIMITS.maxTotalPixels,
            maxImagesPerRequest:
              payload.vision.limits?.maxImagesPerRequest ?? VISION_UPLOAD_LIMITS.maxImagesPerRequest,
            acceptedMimeTypes: Array.isArray(payload.vision.limits?.acceptedMimeTypes)
              ? payload.vision.limits.acceptedMimeTypes
              : [...VISION_UPLOAD_LIMITS.acceptedMimeTypes]
          }
        }
      : undefined;

    return {
      reachable: true,
      apiVersion: payload.apiVersion ?? 'v1',
      providerStatus: payload.provider.availabilityStatus,
      configured: Boolean(payload.provider.configured),
      liveVerified: Boolean(payload.provider.liveVerified),
      availabilityReason:
        payload.provider.availabilityReason ?? 'Server reported provider availability status.',
      activeModel: typeof payload.activeModel === 'string' ? payload.activeModel : null,
      supportedModels: Array.isArray(payload.supportedModels) ? payload.supportedModels : [],
      supportedOperations: Array.isArray(payload.supportedOperations)
        ? payload.supportedOperations
        : [],
      multimodalVisionSupported: Boolean(payload.multimodalVisionSupported),
      demonstrationModeAvailable: payload.demonstrationModeAvailable !== false,
      limitations: Array.isArray(payload.limitations) ? payload.limitations : [],
      lastCheckedAt: payload.provider.lastCheckedAt ?? null,
      checkedLocallyAt,
      ...(visionSummary ? { vision: visionSummary } : {})
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      reachable: false,
      apiVersion: 'v1',
      providerStatus: isAbort ? 'TEMPORARILY_DEGRADED' : 'SERVER_UNAVAILABLE',
      configured: false,
      liveVerified: false,
      availabilityReason: isAbort
        ? 'Capabilities check was cancelled.'
        : `AI gateway server is unreachable (${msg}). Demonstration Mode remains available locally.`,
      activeModel: null,
      supportedModels: [],
      supportedOperations: [],
      multimodalVisionSupported: false,
      demonstrationModeAvailable: true,
      limitations: ['Backend AI gateway unreachable; local Demonstration Mode remains available.'],
      lastCheckedAt: null,
      checkedLocallyAt,
      errorMessage: isAbort ? 'Capabilities check cancelled.' : `AI gateway unreachable: ${msg}`
    };
  }
}

/**
 * AI Fashion Service for translating creative concepts into structured garment specifications.
 * Separates AI-inferred proposals from deterministic pattern drafting and human approvals.
 *
 * Governance & C2 invariants:
 * - Default mode (live endpoint disabled) performs zero network calls and returns explicit Demonstration Mode output.
 * - Live mode posts to `/api/v1/ai/concept` and NEVER silently falls back to demonstration success on error.
 * - Returned specifications always enforce `isApproved: false`.
 */
export async function generateGarmentConcept(
  input: ConceptGenerationInput,
  options?: ConceptGenerationOptions
): Promise<ConceptGenerationResult> {
  if (isLiveConceptEndpointEnabled(options)) {
    const url = options?.endpointUrl ?? CANONICAL_AI_ENDPOINTS.concept;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: options?.signal
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const classified = classifyGatewayFailure({
        httpStatus: null,
        fallbackMessage: err instanceof Error ? err.message : 'Network request failed',
        isAbort,
        isNetworkError: !isAbort
      });
      throw new AiLiveOperationError(classified);
    }

    if (!res.ok) {
      const envelope = await tryParseJsonEnvelope(res);
      const classified = classifyGatewayFailure({
        httpStatus: res.status,
        envelope
      });
      throw new AiLiveOperationError(classified);
    }

    let data: {
      specification?: DesignSpecification;
      provenance?: AiExecutionProvenance;
      analyzedReferenceImages?: boolean;
    };
    try {
      data = (await res.json()) as {
        specification?: DesignSpecification;
        provenance?: AiExecutionProvenance;
        analyzedReferenceImages?: boolean;
      };
    } catch {
      throw new AiLiveOperationError(
        classifyGatewayFailure({
          httpStatus: res.status,
          fallbackMessage: 'AI gateway returned invalid JSON for concept generation.'
        })
      );
    }

    if (!data?.specification || typeof data.specification !== 'object') {
      throw new AiLiveOperationError(
        classifyGatewayFailure({
          httpStatus: res.status,
          fallbackMessage: 'AI gateway response omitted the required garment specification.'
        })
      );
    }

    // Defensive governance enforcement: AI output can never auto-approve
    const safeSpec: DesignSpecification = {
      ...data.specification,
      isApproved: false
    };

    return {
      specification: safeSpec,
      executionMode: 'live-server-gemini',
      analyzedReferenceImages: false,
      provenance: data.provenance,
      engineNotes:
        'Generated via server-side Gemini text gateway (non-authoritative proposal; reference images were not visually analyzed).'
    };
  }

  // Deterministic Studio Demonstration Mode (zero network calls)
  const selectedFabric = PRESET_FABRICS.find(f => f.id === input.fabricId) || PRESET_FABRICS[0];

  const isMini = input.lengthCm < 50;
  const isMaxi = input.lengthCm > 85;
  const lengthDesc = isMini ? 'Mini length' : isMaxi ? 'Full maxi length' : 'Graceful midi length';

  const generatedSpec: DesignSpecification = {
    id: `concept-${Date.now().toString(36)}`,
    name: input.prompt
      ? input.prompt.slice(0, 38).trim()
      : `Tailored ${input.silhouette.toUpperCase()} ${input.category}`,
    prompt:
      input.prompt || `A bespoke ${input.silhouette} ${input.category} crafted in ${selectedFabric.name}.`,
    garmentCategory: input.category,
    silhouette: input.silhouette,
    fabric: selectedFabric,
    color: {
      name: input.colorName,
      hex: input.colorHex
    },
    easeProfile: input.easeProfile,
    lengthCm: input.lengthCm,
    constructionFeatures: [
      {
        id: `feat-closure-${Date.now()}`,
        category: 'closure',
        name: 'Concealed Center-Back YKK Zipper',
        description: 'Concealed coil zipper set flush with upper waist seam allowance.',
        patternImpact: '1.5cm seam allowance on Center Back; zipper stop notch drafted.'
      },
      {
        id: `feat-dart-${Date.now()}`,
        category: 'dart',
        name: input.silhouette === 'a-line' ? 'Relaxed Front Dart Suppression' : 'Contoured Dual Dart Pair',
        description: 'Anatomically positioned waist darts transferring fullness smoothly to the hip line.',
        patternImpact: 'Waist suppression distributed evenly between side seam curve and dart uptakes.'
      },
      {
        id: `feat-hem-${Date.now()}`,
        category: 'hem',
        name:
          selectedFabric.weight === 'lightweight'
            ? 'Fine Baby Rolled Hem'
            : '3.0cm Tailored Blind Hem',
        description: `${lengthDesc} finished with stabilized hem allowance.`,
        patternImpact: '3.0cm hem allowance extension on pattern cut path.'
      }
    ],
    designNotes: [
      `Engineered for ${selectedFabric.name} with ${input.easeProfile} ease profile.`,
      input.referenceImageName
        ? `Reference image attached for designer brief context: "${input.referenceImageName}" (stored with session brief; automated visual silhouette analysis is not performed in Studio Demonstration Mode).`
        : 'Synthesized from parametric brief controls (Studio Demonstration Mode).'
    ],
    isApproved: false, // Must be approved by designer before drafting
    version: 1,
    aiEstimates: {
      suggestedSilhouette: `${input.silhouette.toUpperCase()} (${lengthDesc})`,
      styleConfidenceScore: 94,
      suggestedFabrics: [selectedFabric.name, 'Virgin Wool Crepe', 'Belgian Linen'],
      technicalAdvice: `Given ${selectedFabric.stretch} stretch and ${selectedFabric.weight} weight, ensure interfacings are applied to waistline stay-facings.`,
      disclaimer:
        'Note: Visual concept and construction proposals are synthesized in Studio Demonstration Mode. Human designer approval is required to freeze specs for pattern drafting.'
    }
  };

  return {
    specification: generatedSpec,
    executionMode: 'studio-demonstration-mode',
    analyzedReferenceImages: false,
    engineNotes:
      'Studio Demonstration Mode (deterministic parametric synthesis; live multimodal vision endpoint disabled).'
  };
}

// ============================================================================
// UX-2.2 C2 & TR-01-INC-02 — Separated AI Service Availability vs Operation Outcome
// ============================================================================

export interface AiServiceStatusInfo {
  availability: AiServiceAvailability;
  providerStatus: AiProviderAvailabilityStatus;
  label: string;
  description: string;
  activeModel?: string | null;
  liveVerified?: boolean;
}

export interface ConceptVariationRequest {
  brief: string;
  title: string;
  category: GarmentCategory;
  silhouette: Silhouette;
  fabricId: string;
  colorName: string;
  colorHex: string;
  easeProfile: EaseProfile;
  lengthCm: number;
  attachedAssetIds: string[];
  attachedAssetNames: string[];
}

export interface ConceptVariationBatchResult {
  serviceAvailability: AiServiceAvailability;
  operationOutcome: AiOperationOutcome;
  analyzedReferenceImages: boolean;
  candidates: AiConceptCandidate[];
  statusNote: string;
  errorMessage?: string;
  providerStatus?: AiProviderAvailabilityStatus;
  failureCategory?: AiFailureCategory;
  errorCode?: string;
  retryable?: boolean;
  provenance?: AiExecutionProvenance;
}

/**
 * Resolves current AI service availability synchronously without performing hidden network requests (D4 + C2).
 * When a `serverCapabilities` snapshot from `/api/v1/capabilities` is provided, reflects the exact server status truthfully.
 */
export function resolveAiServiceAvailability(
  options?: ConceptGenerationOptions,
  serverCapabilities?: AiCapabilitiesSummary | null
): AiServiceStatusInfo {
  if (serverCapabilities) {
    if (!serverCapabilities.reachable) {
      return {
        availability: 'configured-error',
        providerStatus: serverCapabilities.providerStatus,
        label: 'AI Server Unreachable',
        description: serverCapabilities.availabilityReason,
        activeModel: null,
        liveVerified: false
      };
    }

    switch (serverCapabilities.providerStatus) {
      case 'AVAILABLE':
        return {
          availability: 'configured-ready',
          providerStatus: 'AVAILABLE',
          label: 'Live Gemini Gateway (Verified)',
          description: serverCapabilities.availabilityReason,
          activeModel: serverCapabilities.activeModel,
          liveVerified: true
        };
      case 'CONFIGURED_UNAVAILABLE':
        return {
          availability: 'configured-ready',
          providerStatus: 'CONFIGURED_UNAVAILABLE',
          label: 'Gemini Configured (Unverified)',
          description: serverCapabilities.availabilityReason,
          activeModel: serverCapabilities.activeModel,
          liveVerified: false
        };
      case 'UNCONFIGURED':
      case 'DISABLED':
      case 'DEMONSTRATION_ONLY':
        return {
          availability: 'demonstration',
          providerStatus: serverCapabilities.providerStatus,
          label:
            serverCapabilities.providerStatus === 'DISABLED'
              ? 'Demonstration Mode (Gateway Disabled)'
              : 'Demonstration Mode (Provider Unconfigured)',
          description: serverCapabilities.availabilityReason,
          activeModel: serverCapabilities.activeModel,
          liveVerified: false
        };
      default:
        return {
          availability: 'configured-error',
          providerStatus: serverCapabilities.providerStatus,
          label: `AI Provider Error (${serverCapabilities.providerStatus})`,
          description: serverCapabilities.availabilityReason,
          activeModel: serverCapabilities.activeModel,
          liveVerified: false
        };
    }
  }

  if (isLiveConceptEndpointEnabled(options)) {
    return {
      availability: 'configured-ready',
      providerStatus: 'CONFIGURED_UNAVAILABLE',
      label: 'Configured AI Service',
      description:
        'Server-side AI gateway endpoint (/api/v1/ai/*) is enabled for this session. Live availability is confirmed only after server check or execution.',
      liveVerified: false
    };
  }

  return {
    availability: 'demonstration',
    providerStatus: 'DEMONSTRATION_ONLY',
    label: 'Demonstration Mode',
    description:
      'Client-side deterministic exploration only. No external AI service is active and uploaded images are not visually analyzed.',
    liveVerified: false
  };
}

const DEMO_VARIATION_PROFILES: ReadonlyArray<{
  suffix: string;
  silhouetteMap: Record<Silhouette, Silhouette>;
  easeMap: Record<EaseProfile, EaseProfile>;
  lengthDeltaCm: number;
  fabricFallbackIdx: number;
  colorShift: { name: string; hex: string } | null;
  focusLabel: string;
  featureName: string;
  featureImpact: string;
}> = [
  {
    suffix: 'Architectural Tailored Study',
    silhouetteMap: {
      'a-line': 'a-line',
      straight: 'straight',
      pencil: 'pencil',
      flared: 'a-line',
      tailored: 'tailored',
      relaxed: 'straight',
      wrap: 'wrap'
    },
    easeMap: {
      'ultra-fitted': 'fitted',
      fitted: 'fitted',
      classic: 'classic',
      relaxed: 'classic',
      oversized: 'relaxed'
    },
    lengthDeltaCm: 0,
    fabricFallbackIdx: 0,
    colorShift: null,
    focusLabel: 'Clean seam geometry and restrained dart shaping',
    featureName: 'Structured Internal Waist Stay',
    featureImpact: 'Maintains waistline stability without bulky external waistband.'
  },
  {
    suffix: 'Fluid Volume Exploration',
    silhouetteMap: {
      'a-line': 'flared',
      straight: 'a-line',
      pencil: 'straight',
      flared: 'flared',
      tailored: 'relaxed',
      relaxed: 'relaxed',
      wrap: 'flared'
    },
    easeMap: {
      'ultra-fitted': 'classic',
      fitted: 'classic',
      classic: 'relaxed',
      relaxed: 'relaxed',
      oversized: 'oversized'
    },
    lengthDeltaCm: 6,
    fabricFallbackIdx: 2,
    colorShift: { name: 'Warm Stone', hex: '#C6BEB0' },
    focusLabel: 'Extended hem drape with softer movement ease',
    featureName: 'Extended Swing Hem Facing',
    featureImpact: 'Adds clean weight at hem edge for fluid stride drape.'
  },
  {
    suffix: 'Crisp Atelier Contrast',
    silhouetteMap: {
      'a-line': 'straight',
      straight: 'pencil',
      pencil: 'pencil',
      flared: 'a-line',
      tailored: 'tailored',
      relaxed: 'tailored',
      wrap: 'tailored'
    },
    easeMap: {
      'ultra-fitted': 'ultra-fitted',
      fitted: 'fitted',
      classic: 'fitted',
      relaxed: 'classic',
      oversized: 'classic'
    },
    lengthDeltaCm: -4,
    fabricFallbackIdx: 1,
    colorShift: { name: 'Midnight Ink', hex: '#1C212D' },
    focusLabel: 'Sharper silhouette contour with structured woven hand',
    featureName: 'Topstitched Concealed Back Vent',
    featureImpact: 'Adds walking clearance while preserving straight profile.'
  }
];

/**
 * Generates structured concept exploration candidates for the Creative Studio Results Gallery.
 * Strictly separates service availability from operation outcome (C2) and never silently
 * masquerades a failed endpoint or demonstration synthesis as completed AI visual analysis.
 */
export async function generateConceptVariations(
  input: ConceptVariationRequest,
  options?: ConceptGenerationOptions
): Promise<ConceptVariationBatchResult> {
  const runLive = isLiveConceptEndpointEnabled(options);
  const nowIso = new Date().toISOString();

  // Live server gateway path: never silently fall back to demonstration output on failure (C2)
  if (runLive) {
    const url = options?.endpointUrl ?? CANONICAL_AI_ENDPOINTS.variations;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: options?.signal
      });

      if (!res.ok) {
        const envelope = await tryParseJsonEnvelope(res);
        const classified = classifyGatewayFailure({ httpStatus: res.status, envelope });
        return {
          serviceAvailability: 'configured-error',
          operationOutcome: 'failed-operation',
          analyzedReferenceImages: false,
          candidates: [],
          providerStatus: classified.providerStatus,
          failureCategory: classified.failureCategory,
          errorCode: classified.errorCode,
          retryable: classified.retryable,
          statusNote: classified.statusNote,
          errorMessage: classified.message
        };
      }

      const payload = (await res.json()) as {
        candidates?: AiConceptCandidate[];
        analyzedReferenceImages?: boolean;
        provenance?: AiExecutionProvenance;
      };

      const returned = Array.isArray(payload.candidates) ? payload.candidates : [];
      if (returned.length === 0) {
        return {
          serviceAvailability: 'configured-error',
          operationOutcome: 'failed-operation',
          analyzedReferenceImages: false,
          candidates: [],
          providerStatus: 'PROVIDER_FAILURE',
          failureCategory: 'provider-failure',
          errorCode: 'INVALID_PROVIDER_RESPONSE',
          retryable: true,
          statusNote: 'Live AI gateway returned no valid concept candidates.',
          errorMessage: 'AI provider returned an empty candidate list. No AI analysis was completed.'
        };
      }

      return {
        serviceAvailability: 'configured-ready',
        operationOutcome: 'successful-ai-result',
        analyzedReferenceImages: false,
        providerStatus: 'AVAILABLE',
        provenance: payload.provenance,
        candidates: returned.map(c => ({
          ...c,
          serviceAvailability: 'configured-ready',
          operationOutcome: 'successful-ai-result',
          analyzedReferenceImages: false,
          ...(payload.provenance ? { provenance: payload.provenance } : {})
        })),
        statusNote: payload.provenance?.model
          ? `Completed via server-side Gemini (${payload.provenance.model}). Reference images were not visually analyzed.`
          : 'Completed via configured server-side AI service (reference images were not visually analyzed).'
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = err instanceof Error ? err.message : 'Network request failed';
      const classified = classifyGatewayFailure({
        httpStatus: null,
        fallbackMessage: msg,
        isAbort,
        isNetworkError: !isAbort
      });
      return {
        serviceAvailability: 'configured-error',
        operationOutcome: 'failed-operation',
        analyzedReferenceImages: false,
        candidates: [],
        providerStatus: classified.providerStatus,
        failureCategory: classified.failureCategory,
        errorCode: classified.errorCode,
        retryable: classified.retryable,
        statusNote: classified.statusNote,
        errorMessage: classified.message
      };
    }
  }

  // Explicit or default D4 Demonstration Mode: zero network requests, truthful epistemic claims
  const baseFabric = PRESET_FABRICS.find(f => f.id === input.fabricId) ?? PRESET_FABRICS[0];
  const baseTitle = input.title.trim() || `${input.silhouette} ${input.category}`;

  const candidates: AiConceptCandidate[] = DEMO_VARIATION_PROFILES.map((profile, idx) => {
    const fabric = idx === 0 ? baseFabric : PRESET_FABRICS[profile.fabricFallbackIdx] ?? baseFabric;
    const nextSilhouette = profile.silhouetteMap[input.silhouette] ?? input.silhouette;
    const nextEase = profile.easeMap[input.easeProfile] ?? input.easeProfile;
    const nextLength = Math.max(35, Math.min(145, Math.round(input.lengthCm + profile.lengthDeltaCm)));
    const nextColor = profile.colorShift ?? { name: input.colorName, hex: input.colorHex };

    const claims: AiEpistemicClaim[] = [
      {
        field: 'silhouette',
        value: nextSilhouette,
        tag: 'DEMONSTRATION_SYNTHESIS',
        rationale: 'Derived deterministically from your brief controls in Demonstration Mode.'
      },
      {
        field: 'fabric',
        value: fabric.name,
        tag: 'INFERRED_CATEGORY_PRIOR',
        rationale: `Selected from curated atelier library (${fabric.weight} weight, ${fabric.stretch} stretch).`
      },
      {
        field: 'targetLengthCm',
        value: `${nextLength} cm`,
        tag: 'AMBIGUOUS_REQUIRES_CONFIRMATION',
        rationale:
          'Visual target length only; requires explicit designer confirmation before Pattern Atelier drafting.'
      }
    ];

    const notes: string[] = [
      `Demonstration variation (${profile.focusLabel}).`,
      `Paired with ${fabric.name} and ${nextEase} ease direction.`
    ];
    if (input.attachedAssetNames.length > 0) {
      notes.push(
        `Board references listed for designer context only (${input.attachedAssetNames.slice(0, 3).join(', ')}). Automated image analysis is NOT active in Demonstration Mode.`
      );
    }

    return {
      id: `demo-cand-${Date.now().toString(36)}-${idx + 1}`,
      createdAt: nowIso,
      serviceAvailability: 'demonstration',
      operationOutcome: 'demonstration-result',
      analyzedReferenceImages: false,
      referencedAssetIds: [...input.attachedAssetIds],
      title: `${baseTitle.slice(0, 26).trim()} — ${profile.suffix}`,
      summary: `${profile.focusLabel}. Proposed in ${fabric.name} (${nextColor.name}) at ${nextLength} cm target length.`,
      garmentCategory: input.category,
      silhouette: nextSilhouette,
      fabricId: fabric.id,
      fabricName: fabric.name,
      colorName: nextColor.name,
      colorHex: nextColor.hex,
      easeProfile: nextEase,
      lengthCm: nextLength,
      constructionFeatures: [
        {
          id: `demo-feat-${idx}-1`,
          category: 'closure',
          name: 'Concealed Center-Back Zipper',
          description: 'Standard concealed coil zipper set flush with upper waist seam.',
          patternImpact: '1.5cm seam allowance on Center Back; zipper stop notch drafted.'
        },
        {
          id: `demo-feat-${idx}-2`,
          category: idx === 1 ? 'hem' : idx === 2 ? 'vent' : 'waistband',
          name: profile.featureName,
          description: profile.focusLabel,
          patternImpact: profile.featureImpact
        }
      ],
      designNotes: notes,
      epistemicClaims: claims,
      disclaimer:
        'Demonstration synthesis only (live AI endpoint disabled). Reference images were not visually analyzed. Candidate is non-authoritative and cannot overwrite your active specification until explicitly applied or promoted.'
    };
  });

  return {
    serviceAvailability: 'demonstration',
    operationOutcome: 'demonstration-result',
    analyzedReferenceImages: false,
    providerStatus: 'DEMONSTRATION_ONLY',
    candidates,
    statusNote:
      'Generated 3 demonstration concept variations locally (zero network requests; uploaded images were not visually analyzed).'
  };
}

// ============================================================================
// TR-01-INC-03 — M04a Multimodal Fashion Vision Client Boundary
// ============================================================================

export interface VisionUploadValidationResult {
  valid: boolean;
  errors: string[];
  acceptedFiles: File[];
}

/**
 * Client-side preflight validation for M04a garment vision image uploads.
 * Authoritative security validation (magic bytes, decompression bomb protection, dimension/pixel limits)
 * is ALWAYS enforced server-side as well.
 */
export function validateVisionUploadFiles(files: readonly File[]): VisionUploadValidationResult {
  const errors: string[] = [];
  const acceptedFiles: File[] = [];

  if (!files || files.length === 0) {
    return {
      valid: false,
      errors: ['Select at least one JPEG, PNG, or WebP garment image to analyze.'],
      acceptedFiles: []
    };
  }

  if (files.length > VISION_UPLOAD_LIMITS.maxImagesPerRequest) {
    errors.push(
      `Maximum ${VISION_UPLOAD_LIMITS.maxImagesPerRequest} garment images allowed per analysis request (selected ${files.length}).`
    );
  }

  const bounded = files.slice(0, VISION_UPLOAD_LIMITS.maxImagesPerRequest);
  for (const file of bounded) {
    const lowerName = (file.name || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();

    if (file.size <= 0) {
      errors.push(`"${file.name || 'Unnamed file'}" is empty (0 bytes).`);
      continue;
    }

    if (file.size > VISION_UPLOAD_LIMITS.maxFileBytes) {
      errors.push(
        `"${file.name}" exceeds the 8 MiB per-image limit (${(file.size / (1024 * 1024)).toFixed(1)} MiB).`
      );
      continue;
    }

    if (
      mime === 'image/svg+xml' ||
      lowerName.endsWith('.svg') ||
      lowerName.endsWith('.html') ||
      lowerName.endsWith('.htm')
    ) {
      errors.push(`"${file.name}" is rejected: SVG and HTML files are prohibited. Use JPEG, PNG, or WebP.`);
      continue;
    }

    const mimeAllowed = VISION_UPLOAD_LIMITS.acceptedMimeTypes.includes(mime);
    const extAllowed = VISION_UPLOAD_LIMITS.acceptedExtensions.some(ext => lowerName.endsWith(ext));
    if (!mimeAllowed && !(mime === '' && extAllowed)) {
      errors.push(
        `"${file.name}" has unsupported format (${mime || 'unknown'}). Allowed formats: JPEG, PNG, WebP.`
      );
      continue;
    }

    acceptedFiles.push(file);
  }

  return {
    valid: errors.length === 0 && acceptedFiles.length > 0,
    errors,
    acceptedFiles
  };
}

export interface VisionAnalysisRequestOptions {
  designerNote?: string;
  garmentCategoryHint?: GarmentCategory;
  viewHints?: VisionViewRef[];
  endpointUrl?: string;
  signal?: AbortSignal;
}

export interface VisionAnalysisBatchResult {
  serviceAvailability: AiServiceAvailability;
  operationOutcome: 'successful-ai-result' | 'failed-operation';
  analyzedReferenceImages: boolean;
  analysis: GarmentVisionAnalysis | null;
  providerStatus: AiProviderAvailabilityStatus;
  visionStatus: VisionCapabilityStatus;
  failureCategory?: AiFailureCategory;
  errorCode?: string;
  retryable?: boolean;
  statusNote: string;
  errorMessage?: string;
}

function mapFailureCategoryToVisionStatus(
  failureCategory: AiFailureCategory,
  providerStatus: AiProviderAvailabilityStatus
): VisionCapabilityStatus {
  switch (failureCategory) {
    case 'unconfigured':
      return 'UNCONFIGURED';
    case 'disabled':
      return 'DISABLED';
    case 'auth-failure':
      return 'AUTHENTICATION_FAILURE';
    case 'unauthorized':
      return 'UNAUTHORIZED';
    case 'rate-limited':
      return 'RATE_LIMITED';
    case 'unsupported-model':
      return 'UNSUPPORTED_MODEL';
    case 'server-unavailable':
      return 'SERVER_UNAVAILABLE';
    case 'timeout':
    case 'cancelled':
      return 'TEMPORARILY_UNAVAILABLE';
    default:
      return providerStatus === 'TEMPORARILY_DEGRADED' ? 'TEMPORARILY_UNAVAILABLE' : 'PROVIDER_FAILURE';
  }
}

/**
 * Invokes `POST /api/v1/ai/vision` with multipart/form-data image uploads and optional context.
 * Strictly enforces C2 epistemic honesty:
 * - Uploading an image does NOT imply successful AI analysis.
 * - Live vision failures remain explicit failed operations with ZERO silent fallback or fake findings.
 * - Every successful GarmentVisionAnalysis starts with `approvalState: 'pending-review'`.
 */
export async function analyzeGarmentVision(
  files: readonly File[],
  options?: VisionAnalysisRequestOptions
): Promise<VisionAnalysisBatchResult> {
  const preflight = validateVisionUploadFiles(files);
  if (!preflight.valid) {
    return {
      serviceAvailability: 'configured-error',
      operationOutcome: 'failed-operation',
      analyzedReferenceImages: false,
      analysis: null,
      providerStatus: 'PROVIDER_FAILURE',
      visionStatus: 'PROVIDER_FAILURE',
      failureCategory: 'validation-error',
      errorCode: 'VALIDATION_ERROR',
      retryable: false,
      statusNote: 'Upload validation failed before contacting the vision gateway. No visual analysis was performed.',
      errorMessage: preflight.errors.join(' ')
    };
  }

  const formData = new FormData();
  for (const file of preflight.acceptedFiles) {
    formData.append('images', file, file.name);
  }

  const contextPayload: {
    designerNote?: string;
    garmentCategoryHint?: GarmentCategory;
    viewHints?: VisionViewRef[];
  } = {};
  if (options?.designerNote && options.designerNote.trim().length > 0) {
    contextPayload.designerNote = options.designerNote.trim().slice(0, 1000);
  }
  if (options?.garmentCategoryHint) {
    contextPayload.garmentCategoryHint = options.garmentCategoryHint;
  }
  if (options?.viewHints && options.viewHints.length > 0) {
    contextPayload.viewHints = options.viewHints.slice(0, VISION_UPLOAD_LIMITS.maxImagesPerRequest);
  }
  if (Object.keys(contextPayload).length > 0) {
    formData.append('context', JSON.stringify(contextPayload));
  }

  const url = options?.endpointUrl ?? CANONICAL_AI_ENDPOINTS.vision;

  try {
    const res = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: options?.signal
    });

    if (!res.ok) {
      const envelope = await tryParseJsonEnvelope(res);
      const classified = classifyGatewayFailure({ httpStatus: res.status, envelope });
      return {
        serviceAvailability:
          classified.failureCategory === 'unconfigured' || classified.failureCategory === 'disabled'
            ? 'demonstration'
            : 'configured-error',
        operationOutcome: 'failed-operation',
        analyzedReferenceImages: false,
        analysis: null,
        providerStatus: classified.providerStatus,
        visionStatus: mapFailureCategoryToVisionStatus(
          classified.failureCategory,
          classified.providerStatus
        ),
        failureCategory: classified.failureCategory,
        errorCode: classified.errorCode,
        retryable: classified.retryable,
        statusNote: classified.statusNote,
        errorMessage: classified.message
      };
    }

    const payload = (await res.json()) as {
      ok?: boolean;
      analyzedReferenceImages?: boolean;
      analysis?: GarmentVisionAnalysis;
    };

    if (
      !payload?.ok ||
      !payload.analysis ||
      payload.analysis.schemaVersion !== 'patroner-garment-vision-v1'
    ) {
      return {
        serviceAvailability: 'configured-error',
        operationOutcome: 'failed-operation',
        analyzedReferenceImages: false,
        analysis: null,
        providerStatus: 'PROVIDER_FAILURE',
        visionStatus: 'PROVIDER_FAILURE',
        failureCategory: 'provider-failure',
        errorCode: 'INVALID_PROVIDER_RESPONSE',
        retryable: true,
        statusNote: 'Vision gateway returned an invalid or incomplete GarmentVisionAnalysis payload.',
        errorMessage: 'Malformed vision analysis response from server. No findings were applied.'
      };
    }

    // Defensive client enforcement: every newly returned analysis starts pending designer review
    const safeAnalysis: GarmentVisionAnalysis = {
      ...payload.analysis,
      approvalState: 'pending-review'
    };

    return {
      serviceAvailability: 'configured-ready',
      operationOutcome: 'successful-ai-result',
      analyzedReferenceImages: true,
      analysis: safeAnalysis,
      providerStatus: 'AVAILABLE',
      visionStatus: 'VERIFIED',
      statusNote: `Completed visual garment interpretation via ${safeAnalysis.provenance.model} (${safeAnalysis.sourceImages.length} image${safeAnalysis.sourceImages.length === 1 ? '' : 's'}). Review each finding before applying to your studio brief.`
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = err instanceof Error ? err.message : 'Network request failed';
    const classified = classifyGatewayFailure({
      httpStatus: null,
      fallbackMessage: msg,
      isAbort,
      isNetworkError: !isAbort
    });
    return {
      serviceAvailability: 'configured-error',
      operationOutcome: 'failed-operation',
      analyzedReferenceImages: false,
      analysis: null,
      providerStatus: classified.providerStatus,
      visionStatus: mapFailureCategoryToVisionStatus(
        classified.failureCategory,
        classified.providerStatus
      ),
      failureCategory: classified.failureCategory,
      errorCode: classified.errorCode,
      retryable: classified.retryable,
      statusNote: classified.statusNote,
      errorMessage: classified.message
    };
  }
}

/**
 * Flattens all reviewable VisionFinding items from a GarmentVisionAnalysis in deterministic order.
 */
export function collectVisionFindings(analysis: GarmentVisionAnalysis): VisionFinding[] {
  return [
    analysis.garmentClassification.category,
    analysis.garmentClassification.probableSubtype,
    analysis.visualObservations.silhouette,
    analysis.visualObservations.proportions,
    analysis.visualObservations.necklineAndCollar,
    analysis.visualObservations.sleeves,
    analysis.visualObservations.garmentLength,
    ...analysis.constructionInterpretation.visibleSeams,
    ...analysis.constructionInterpretation.closuresAndFastenings,
    ...analysis.constructionInterpretation.pockets,
    ...analysis.constructionInterpretation.decorativeElements,
    analysis.materialsAppearance.visibleTexture,
    analysis.materialsAppearance.drapeImpression,
    analysis.materialsAppearance.sheenAndWeightImpression,
    analysis.colorAndPattern.primaryColor,
    ...analysis.colorAndPattern.secondaryColors,
    analysis.colorAndPattern.patternAndSurface,
    ...analysis.designFeatures
  ];
}

/**
 * Derives designer review progress without mutating server-stamped `analysis.approvalState`.
 */
export function deriveVisionApprovalSummary(
  analysis: GarmentVisionAnalysis,
  decisions: Readonly<Record<string, VisionFindingReviewDecision>> | undefined
): {
  state: VisionApprovalSummaryState;
  totalCount: number;
  acceptedCount: number;
  rejectedCount: number;
  pendingCount: number;
} {
  const all = collectVisionFindings(analysis);
  let acceptedCount = 0;
  let rejectedCount = 0;
  for (const finding of all) {
    const d = decisions?.[finding.id] ?? 'pending';
    if (d === 'accepted') acceptedCount += 1;
    else if (d === 'rejected') rejectedCount += 1;
  }
  const pendingCount = Math.max(0, all.length - acceptedCount - rejectedCount);

  let state: VisionApprovalSummaryState = 'pending-review';
  if (acceptedCount === 0 && rejectedCount === 0) {
    state = 'pending-review';
  } else if (pendingCount > 0) {
    state = 'partially-reviewed';
  } else if (acceptedCount > 0) {
    state = 'approved-findings';
  } else {
    state = 'rejected-findings';
  }

  return {
    state,
    totalCount: all.length,
    acceptedCount,
    rejectedCount,
    pendingCount
  };
}

