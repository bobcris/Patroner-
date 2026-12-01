/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { z } from 'zod';

/**
 * Canonical provider availability states required by DEC-TR-01 / TR-01-INC-02.
 */
export const PROVIDER_AVAILABILITY_STATUSES = [
  'AVAILABLE',
  'CONFIGURED_UNAVAILABLE',
  'UNCONFIGURED',
  'AUTHENTICATION_FAILURE',
  'RATE_LIMITED',
  'PROVIDER_FAILURE',
  'TEMPORARILY_DEGRADED',
  'DISABLED',
  'DEMONSTRATION_ONLY',
  'UNAUTHORIZED'
] as const;

export type ProviderAvailabilityStatus = (typeof PROVIDER_AVAILABILITY_STATUSES)[number];

export const AI_GATEWAY_ERROR_CODES = [
  'UNCONFIGURED',
  'DISABLED',
  'AUTHENTICATION_FAILURE',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_FAILURE',
  'INVALID_PROVIDER_RESPONSE',
  'VALIDATION_ERROR',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'INVALID_IMAGE',
  'UNSUPPORTED_MODEL',
  'ROUTE_NOT_FOUND',
  'REQUEST_CANCELLED',
  'INTERNAL_ERROR'
] as const;

export type AiGatewayErrorCode = (typeof AI_GATEWAY_ERROR_CODES)[number];

export const GARMENT_CATEGORIES = ['skirt', 'bodice', 'trouser', 'dress'] as const;
export const SILHOUETTES = [
  'straight',
  'a-line',
  'pencil',
  'flared',
  'tailored',
  'relaxed',
  'wrap'
] as const;
export const EASE_PROFILES = [
  'ultra-fitted',
  'fitted',
  'classic',
  'relaxed',
  'oversized'
] as const;
export const FEATURE_CATEGORIES = [
  'closure',
  'dart',
  'hem',
  'neckline',
  'pocket',
  'vent',
  'waistband'
] as const;

/**
 * Non-overridable governance invariants stamped on every AI gateway response.
 * Untrusted prompt content or model output can NEVER alter these flags.
 */
export const SERVER_GOVERNANCE_INVARIANTS = Object.freeze({
  m00Status: 'NOT_ACCEPTED' as const,
  isProductionReady: false as const,
  isCertified: false as const,
  externalCadInteroperabilityVerified: false as const,
  cutOffsetSynthesizedInTs: false as const,
  requiresHumanDesignerApproval: true as const,
  authorityBoundary: 'NON_AUTHORITATIVE_AI_PROPOSAL' as const,
  multimodalVisionActive: false as const
});

export type ServerGovernanceInvariants = typeof SERVER_GOVERNANCE_INVARIANTS;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export const ConceptRequestSchema = z
  .object({
    prompt: z.string().trim().min(1, 'Prompt is required.').max(2000, 'Prompt exceeds 2000 characters.'),
    category: z.enum(GARMENT_CATEGORIES),
    silhouette: z.enum(SILHOUETTES),
    fabricId: z.string().trim().min(1).max(120),
    colorName: z.string().trim().min(1).max(80),
    colorHex: z.string().trim().regex(HEX_COLOR_RE, 'colorHex must be a 6-digit hex color like #1C212D.'),
    easeProfile: z.enum(EASE_PROFILES),
    lengthCm: z.number().finite().min(20).max(200),
    // Optional metadata only in TR-01-INC-02: media payloads are NOT visually analyzed in this increment.
    referenceImageName: z.string().trim().max(160).optional(),
    referenceImageBase64: z.string().max(16_384, 'Reference media upload is outside TR-01-INC-02 scope.').optional()
  })
  .strict();

export type ValidatedConceptRequest = z.infer<typeof ConceptRequestSchema>;

export const VariationsRequestSchema = z
  .object({
    brief: z.string().trim().min(1, 'Creative brief is required.').max(2000, 'Brief exceeds 2000 characters.'),
    title: z.string().trim().max(120).default(''),
    category: z.enum(GARMENT_CATEGORIES),
    silhouette: z.enum(SILHOUETTES),
    fabricId: z.string().trim().min(1).max(120),
    colorName: z.string().trim().min(1).max(80),
    colorHex: z.string().trim().regex(HEX_COLOR_RE, 'colorHex must be a 6-digit hex color like #1C212D.'),
    easeProfile: z.enum(EASE_PROFILES),
    lengthCm: z.number().finite().min(20).max(200),
    attachedAssetIds: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
    attachedAssetNames: z.array(z.string().trim().min(1).max(160)).max(20).default([])
  })
  .strict();

export type ValidatedVariationsRequest = z.infer<typeof VariationsRequestSchema>;

export const ProviderFeatureSchema = z.object({
  category: z.enum(FEATURE_CATEGORIES),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(320),
  patternImpact: z.string().trim().min(1).max(320)
});

export const ProviderConceptOutputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  suggestedSilhouette: z.string().trim().min(1).max(120),
  styleConfidenceScore: z.number().min(0).max(100),
  suggestedFabrics: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
  technicalAdvice: z.string().trim().min(1).max(600),
  designNotes: z.array(z.string().trim().min(1).max(320)).min(1).max(8),
  constructionFeatures: z.array(ProviderFeatureSchema).min(1).max(6)
});

export type ValidatedProviderConceptOutput = z.infer<typeof ProviderConceptOutputSchema>;

export const ProviderVariationItemSchema = z.object({
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(400),
  silhouette: z.enum(SILHOUETTES),
  easeProfile: z.enum(EASE_PROFILES),
  lengthCm: z.number().finite().min(25).max(160),
  colorName: z.string().trim().min(1).max(80),
  colorHex: z.string().trim().regex(HEX_COLOR_RE),
  fabricHint: z.string().trim().min(1).max(120),
  designNotes: z.array(z.string().trim().min(1).max(320)).min(1).max(6),
  constructionFeatures: z.array(ProviderFeatureSchema).min(1).max(5)
});

export const ProviderVariationsOutputSchema = z.object({
  variations: z.array(ProviderVariationItemSchema).min(1).max(3)
});

export type ValidatedProviderVariationsOutput = z.infer<typeof ProviderVariationsOutputSchema>;

export interface AiInvocationProvenance {
  readonly providerId: 'google-gemini';
  readonly model: string;
  readonly promptVersion: string;
  readonly promptHash: string;
  readonly executedAt: string;
  readonly latencyMs: number;
  readonly requestId: string;
}

export interface ApiErrorEnvelope {
  readonly ok: false;
  readonly apiVersion: 'v1';
  readonly requestId: string;
  readonly errorCode: AiGatewayErrorCode;
  readonly providerStatus: ProviderAvailabilityStatus;
  readonly operationOutcome: 'failed-operation';
  readonly analyzedReferenceImages: false;
  readonly message: string;
  readonly retryable: boolean;
  readonly details?: ReadonlyArray<{ readonly path: string; readonly message: string }>;
  readonly governance: ServerGovernanceInvariants;
}

export interface CapabilitiesDocument {
  readonly apiVersion: 'v1';
  readonly provider: {
    readonly id: 'google-gemini';
    readonly sdk: '@google/genai';
    readonly configured: boolean;
    readonly availabilityStatus: ProviderAvailabilityStatus;
    readonly availabilityReason: string;
    readonly lastCheckedAt: string | null;
    readonly liveVerified: boolean;
  };
  readonly vision: {
    readonly endpointImplemented: true;
    readonly modelSupportsVision: boolean;
    readonly supported: boolean;
    readonly availabilityStatus:
      | 'UNCONFIGURED'
      | 'CONFIGURED_UNVERIFIED'
      | 'VERIFIED'
      | 'TEMPORARILY_UNAVAILABLE'
      | 'UNSUPPORTED_MODEL'
      | 'DISABLED'
      | 'AUTHENTICATION_FAILURE'
      | 'UNAUTHORIZED'
      | 'RATE_LIMITED'
      | 'PROVIDER_FAILURE';
    readonly availabilityReason: string;
    readonly verifiedByVisionOperation: boolean;
    readonly lastVerifiedAt: string | null;
    readonly activeModel: string;
    readonly limits: {
      readonly maxFileBytes: number;
      readonly maxWidthPx: number;
      readonly maxHeightPx: number;
      readonly maxTotalPixels: number;
      readonly maxImagesPerRequest: number;
      readonly acceptedMimeTypes: readonly ['image/jpeg', 'image/png', 'image/webp'];
    };
  };
  readonly supportedOperations: readonly ['concept', 'variations', 'vision'];
  readonly supportedModels: readonly string[];
  readonly activeModel: string;
  readonly limitations: readonly string[];
  readonly demonstrationModeAvailable: true;
  readonly multimodalVisionSupported: boolean;
  readonly securityPosture: {
    readonly serverOnlyCredentials: true;
    readonly authenticationImplemented: false;
    readonly tenantIsolationImplemented: false;
    readonly rateLimitWindowMs: number;
    readonly rateLimitMaxRequests: number;
    readonly maxRequestBytes: number;
  };
  readonly governance: ServerGovernanceInvariants;
}
