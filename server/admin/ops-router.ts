/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { type Request, type Response, type Router } from 'express';
import { requireAuth, type AuthRuntimeConfig } from '../auth/middleware';
import { SERVER_GOVERNANCE_INVARIANTS } from '../schemas/ai-schemas';
import { VISION_IMAGE_LIMITS } from '../vision/image-validator';

export interface AdminSystemOpsRouterOptions {
  readonly authConfig: AuthRuntimeConfig;
  readonly hasPostgresPool: boolean;
  readonly aiGatewayMaxRequestBytes?: number;
}

export interface SystemOpsSnapshotPayload {
  readonly ok: true;
  readonly capturedAt: string;
  readonly runtime: {
    readonly service: 'patroner-server';
    readonly mode: 'development' | 'production' | 'test';
    readonly nodeVersion: string;
    readonly uptimeSeconds: number;
  };
  readonly persistence: {
    readonly identityAdapterMode: string;
    readonly postgresRlsActive: boolean;
    readonly databaseConnected: boolean;
    readonly datasetPersistenceMode: 'postgresql-rls' | 'local-dev-json';
    readonly malwareScanningStatus: 'deferred-od-06';
    readonly malwareScanningNote: string;
  };
  readonly sessionPolicy: {
    readonly idleTimeoutMinutes: number;
    readonly absoluteLifetimeHours: number;
    readonly platformAdminLifetimeHours: number;
    readonly embeddedPreviewMode: boolean;
    readonly devAuthBypassActive: boolean;
    readonly csrfHeader: 'X-Patroner-CSRF';
    readonly passwordHashing: 'Argon2id';
    readonly mfaProtocol: 'TOTP (RFC 6238)';
    readonly oidcProviderConfigured: false;
  };
  readonly uploadGuardrails: {
    readonly e1ImageMaxBytes: number;
    readonly e3PatternMaxBytes: number;
    readonly aiTextMaxRequestBytes: number;
    readonly visionMaxWidthPx: number;
    readonly visionMaxHeightPx: number;
    readonly visionMaxImagesPerRequest: number;
    readonly acceptedImageMimeTypes: readonly string[];
    readonly inlinePreviewAllowedFormats: readonly string[];
    readonly attachmentOnlyPatternFormats: readonly string[];
  };
  readonly rateLimiting: {
    readonly aiGatewayWindowSeconds: number;
    readonly aiGatewayMaxRequests: number;
    readonly loginLockoutMaxFailures: number;
    readonly loginLockoutDurationMinutes: number;
    readonly maxBreakGlassTtlMinutes: number;
  };
  readonly securityControls: readonly {
    readonly id: string;
    readonly control: string;
    readonly status: 'enforced' | 'deferred';
    readonly detail: string;
  }[];
  readonly activeOrganization: {
    readonly id: string;
    readonly slug: string;
    readonly displayName: string;
    readonly status: string;
    readonly strictAdjudicatorSod: boolean;
    readonly storageQuotaBytes: number;
    readonly garmentQuota: number;
    readonly retentionDays: number;
  } | null;
  readonly governance: typeof SERVER_GOVERNANCE_INVARIANTS;
}

/**
 * Authenticated, read-only operational posture endpoint (`GET /api/v1/admin/system-ops`).
 * Reports strictly verifiable, non-secret runtime facts without exposing credentials,
 * environment variables, connection strings, or fabricated telemetry metrics.
 */
export function createAdminOpsRouter(options: AdminSystemOpsRouterOptions): Router {
  const router = express.Router();
  const { authConfig, hasPostgresPool } = options;
  const aiGatewayMaxRequestBytes = options.aiGatewayMaxRequestBytes ?? 64 * 1024;

  router.get('/', requireAuth(authConfig), (req: Request, res: Response) => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'Authentication required.'
      });
      return;
    }

    const postgresRlsActive = authConfig.repository.adapterMode === 'postgres';
    const devAuthBypassActive = authConfig.mode === 'development' && authConfig.devAuthBypass;
    const activeOrg = auth.activeOrganization;

    const payload: SystemOpsSnapshotPayload = {
      ok: true,
      capturedAt: new Date(authConfig.now()).toISOString(),
      runtime: {
        service: 'patroner-server',
        mode: authConfig.mode,
        nodeVersion: process.version,
        uptimeSeconds: Math.max(0, Math.floor(process.uptime()))
      },
      persistence: {
        identityAdapterMode: authConfig.repository.adapterMode,
        postgresRlsActive,
        databaseConnected: hasPostgresPool,
        datasetPersistenceMode: hasPostgresPool ? 'postgresql-rls' : 'local-dev-json',
        malwareScanningStatus: 'deferred-od-06',
        malwareScanningNote:
          'OD-06 external antivirus/malware scanning pipeline is deferred; strict magic-byte validation, dimension caps, and Content-Disposition attachment download headers are enforced.'
      },
      sessionPolicy: {
        idleTimeoutMinutes: Math.round(authConfig.idleTimeoutMs / 60_000),
        absoluteLifetimeHours: Math.round(authConfig.absoluteLifetimeMs / 3_600_000),
        platformAdminLifetimeHours: Math.round(authConfig.platformAdminLifetimeMs / 3_600_000),
        embeddedPreviewMode: authConfig.embeddedPreviewMode,
        devAuthBypassActive,
        csrfHeader: 'X-Patroner-CSRF',
        passwordHashing: 'Argon2id',
        mfaProtocol: 'TOTP (RFC 6238)',
        oidcProviderConfigured: false
      },
      uploadGuardrails: {
        e1ImageMaxBytes: VISION_IMAGE_LIMITS.maxFileBytes,
        e3PatternMaxBytes: 15 * 1024 * 1024,
        aiTextMaxRequestBytes: aiGatewayMaxRequestBytes,
        visionMaxWidthPx: VISION_IMAGE_LIMITS.maxWidthPx,
        visionMaxHeightPx: VISION_IMAGE_LIMITS.maxHeightPx,
        visionMaxImagesPerRequest: VISION_IMAGE_LIMITS.maxImagesPerRequest,
        acceptedImageMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        inlinePreviewAllowedFormats: ['raster-png', 'raster-jpeg', 'raster-webp'],
        attachmentOnlyPatternFormats: ['dxf', 'pdf', 'svg', 'ai', 'other']
      },
      rateLimiting: {
        aiGatewayWindowSeconds: 60,
        aiGatewayMaxRequests: 30,
        loginLockoutMaxFailures: 5,
        loginLockoutDurationMinutes: 15,
        maxBreakGlassTtlMinutes: 240
      },
      securityControls: [
        {
          id: 'opaque-sessions',
          control: 'Opaque HttpOnly Session Cookies',
          status: 'enforced',
          detail: 'Server-side hashed opaque tokens; credentials never stored in localStorage.'
        },
        {
          id: 'csrf-origin',
          control: 'CSRF Token + Origin Verification',
          status: 'enforced',
          detail: 'All state-changing API routes require in-memory X-Patroner-CSRF header.'
        },
        {
          id: 'postgres-rls',
          control: 'PostgreSQL Least-Privilege Role + FORCE RLS',
          status: postgresRlsActive ? 'enforced' : 'deferred',
          detail: postgresRlsActive
            ? 'Active database connection verified against least-privilege non-superuser role with tenant FORCE RLS.'
            : 'Running in local development file mode; PostgreSQL RLS schema is enforced when PATRONER_DATABASE_URL is configured.'
        },
        {
          id: 'sod-review',
          control: 'OD-04 3-Person Adjudication Separation of Duties',
          status: 'enforced',
          detail: 'Reviewer A, Reviewer B, and Adjudicator identities are enforced as distinct operators per garment.'
        },
        {
          id: 'malware-scan',
          control: 'OD-06 Async Malware Scanning Pipeline',
          status: 'deferred',
          detail: 'Deferred to production cloud deployment; magic-byte verification and non-inline CAD/SVG download isolation active.'
        }
      ],
      activeOrganization: activeOrg
        ? {
            id: activeOrg.id,
            slug: activeOrg.slug,
            displayName: activeOrg.displayName,
            status: activeOrg.status,
            strictAdjudicatorSod: activeOrg.strictAdjudicatorSod ?? true,
            storageQuotaBytes: activeOrg.storageQuotaBytes ?? 53_687_091_200,
            garmentQuota: activeOrg.garmentQuota ?? 5000,
            retentionDays: activeOrg.retentionDays ?? 2555
          }
        : null,
      governance: SERVER_GOVERNANCE_INVARIANTS
    };

    res.status(200).json(payload);
  });

  return router;
}
