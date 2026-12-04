/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { generateRequestId, sanitizeUntrustedText } from '../security';
import {
  DEFAULT_ARGON2ID_PARAMS,
  generateOpaqueToken,
  hashOpaqueToken,
  timingSafeStringEqual,
  type Argon2idParams
} from './crypto';
import { computeEffectivePermissions, evaluatePermission } from './rbac';
import {
  toPublicUserSummary,
  type AuthenticatedContext,
  type IdentityRepository,
  type PermissionCode,
  type SessionRecord,
  type UserAccountRecord
} from './types';

export const STANDALONE_PROD_COOKIE_NAME = '__Host-patroner_sid';
export const STANDARD_COOKIE_NAME = 'patroner_sid';
export const CSRF_HEADER_NAME = 'x-patroner-csrf';

export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const SESSION_ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000; // 12 hours
export const PLATFORM_ADMIN_ABSOLUTE_LIFETIME_MS = 4 * 60 * 60 * 1000; // 4 hours

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
      authFailureReason?: 'missing' | 'expired' | 'revoked' | 'disabled';
    }
  }
}

export interface AuthRuntimeConfig {
  readonly mode: 'development' | 'production' | 'test';
  readonly repository: IdentityRepository;
  readonly encryptionKey: string;
  readonly embeddedPreviewMode: boolean;
  readonly trustedOrigins: ReadonlySet<string>;
  readonly argon2Params: Argon2idParams;
  readonly idleTimeoutMs: number;
  readonly absoluteLifetimeMs: number;
  readonly platformAdminLifetimeMs: number;
  readonly now: () => number;
}

export function parseTrustedOrigins(raw: string | undefined): ReadonlySet<string> {
  if (!raw || raw.trim().length === 0) return new Set();
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed configured origin entries
    }
  }
  return origins;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const segment of cookieHeader.split(';')) {
    const eqIdx = segment.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = segment.slice(0, eqIdx).trim();
    const val = segment.slice(eqIdx + 1).trim();
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

export function isRequestSecure(req: Request, mode: 'development' | 'production' | 'test'): boolean {
  if (mode === 'production') return true;
  if (req.secure) return true;
  const proto = req.header('x-forwarded-proto');
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return false;
}

export function resolveSessionCookieName(
  secure: boolean,
  embeddedPreviewMode: boolean
): string {
  if (secure && !embeddedPreviewMode) {
    return STANDALONE_PROD_COOKIE_NAME;
  }
  return STANDARD_COOKIE_NAME;
}

export function extractSessionTokenFromRequest(req: Request): string | null {
  const cookies = parseCookies(req.header('cookie'));
  const raw = cookies[STANDALONE_PROD_COOKIE_NAME] ?? cookies[STANDARD_COOKIE_NAME];
  if (!raw || raw.length < 16 || raw.length > 256) {
    return null;
  }
  return raw;
}

export function buildSetSessionCookieHeader(params: {
  readonly rawToken: string;
  readonly maxAgeSeconds: number;
  readonly secure: boolean;
  readonly embeddedPreviewMode: boolean;
}): string {
  const name = resolveSessionCookieName(params.secure, params.embeddedPreviewMode);
  const parts = [
    `${name}=${params.rawToken}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(params.maxAgeSeconds))}`
  ];

  if (params.embeddedPreviewMode && params.secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    if (params.secure) {
      parts.push('Secure');
    }
    parts.push('SameSite=Lax');
  }

  return parts.join('; ');
}

export function buildClearSessionCookieHeaders(
  secure: boolean,
  embeddedPreviewMode: boolean
): readonly string[] {
  const clearStandard = buildSetSessionCookieHeader({
    rawToken: '',
    maxAgeSeconds: 0,
    secure,
    embeddedPreviewMode
  });
  const headers = [clearStandard];
  // Clear both names defensively to prevent stale cookie residue across mode switches
  if (secure) {
    headers.push(`${STANDALONE_PROD_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    headers.push(
      embeddedPreviewMode
        ? `${STANDARD_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
        : `${STANDARD_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
    );
  } else {
    headers.push(`${STANDARD_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  }
  return Array.from(new Set(headers));
}

export function getClientIp(req: Request): string {
  return sanitizeUntrustedText(req.ip || req.socket?.remoteAddress || 'unknown', 64);
}

export function getExpectedRequestHost(req: Request): string | null {
  const forwardedHost = req.header('x-forwarded-host');
  const rawHost =
    typeof forwardedHost === 'string' && forwardedHost.trim().length > 0
      ? forwardedHost.split(',')[0].trim()
      : req.header('host')?.trim();
  return rawHost && rawHost.length > 0 ? rawHost.toLowerCase() : null;
}

export function isOriginAllowed(req: Request, trustedOrigins: ReadonlySet<string>): {
  readonly allowed: boolean;
  readonly reason?: string;
} {
  const originHeader = req.header('origin');
  const secFetchSite = req.header('sec-fetch-site')?.toLowerCase();

  if (originHeader) {
    let parsed: URL;
    try {
      parsed = new URL(originHeader);
    } catch {
      return { allowed: false, reason: 'Malformed Origin header.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { allowed: false, reason: 'Unsupported Origin protocol.' };
    }
    if (trustedOrigins.has(parsed.origin)) {
      return { allowed: true };
    }
    const expectedHost = getExpectedRequestHost(req);
    if (expectedHost && parsed.host.toLowerCase() === expectedHost) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Origin "${parsed.origin}" does not match trusted host "${expectedHost ?? 'unknown'}".`
    };
  }

  if (secFetchSite === 'cross-site') {
    return { allowed: false, reason: 'Cross-site state-changing request without trusted Origin.' };
  }

  return { allowed: true };
}

export function createSessionRecordForUser(params: {
  readonly user: UserAccountRecord;
  readonly req: Request;
  readonly config: AuthRuntimeConfig;
  readonly mfaVerifiedAt: string | null;
}): { readonly rawToken: string; readonly session: SessionRecord; readonly maxAgeSeconds: number } {
  const nowMs = params.config.now();
  const isPlatformAdmin = params.user.roles.includes('platform_admin');
  const lifetimeMs = isPlatformAdmin
    ? params.config.platformAdminLifetimeMs
    : params.config.absoluteLifetimeMs;
  const rawToken = generateOpaqueToken(32);
  const csrfToken = generateOpaqueToken(32);
  const nowIso = new Date(nowMs).toISOString();

  const session: SessionRecord = {
    id: `ses_${crypto.randomBytes(8).toString('hex')}`,
    tokenHash: hashOpaqueToken(rawToken),
    csrfToken,
    userId: params.user.id,
    createdAt: nowIso,
    lastSeenAt: nowIso,
    expiresAt: new Date(nowMs + lifetimeMs).toISOString(),
    idleExpiresAt: new Date(nowMs + params.config.idleTimeoutMs).toISOString(),
    mfaVerifiedAt: params.mfaVerifiedAt,
    revokedAt: null,
    userAgent: sanitizeUntrustedText(params.req.header('user-agent') ?? 'unknown', 180),
    ipAddress: getClientIp(params.req)
  };

  return {
    rawToken,
    session,
    maxAgeSeconds: Math.floor(lifetimeMs / 1000)
  };
}

export async function recordSecurityAudit(
  config: AuthRuntimeConfig,
  input: {
    readonly req: Request;
    readonly eventType: string;
    readonly targetType: string;
    readonly targetId: string;
    readonly outcome: 'allow' | 'deny' | 'info';
    readonly summary: string;
    readonly actorUserId?: string | null;
    readonly actorEmail?: string | null;
    readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
  }
): Promise<void> {
  const requestId =
    input.req.auth?.requestId ??
    (typeof input.req.res?.locals?.requestId === 'string'
      ? input.req.res.locals.requestId
      : generateRequestId());
  await config.repository.appendAuditEvent({
    id: `sec_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: new Date(config.now()).toISOString(),
    actorUserId: input.actorUserId ?? input.req.auth?.user.id ?? null,
    actorEmail: input.actorEmail ?? input.req.auth?.user.email ?? null,
    eventType: input.eventType,
    targetType: input.targetType,
    targetId: input.targetId,
    outcome: input.outcome,
    ipAddress: getClientIp(input.req),
    requestId,
    summary: sanitizeUntrustedText(input.summary, 400),
    metadata: input.metadata
  });
}

/**
 * Resolves and validates opaque session cookies against the IdentityRepository.
 * Does NOT reject unauthenticated requests on its own (see `requireAuth`).
 */
export function createSessionResolverMiddleware(config: AuthRuntimeConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const requestId =
      (typeof res.locals.requestId === 'string' && res.locals.requestId) || generateRequestId();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const rawToken = extractSessionTokenFromRequest(req);
    if (!rawToken) {
      req.authFailureReason = 'missing';
      next();
      return;
    }

    try {
      const tokenHash = hashOpaqueToken(rawToken);
      const session = await config.repository.findSessionByTokenHash(tokenHash);
      if (!session) {
        req.authFailureReason = 'revoked';
        next();
        return;
      }

      if (session.revokedAt !== null) {
        req.authFailureReason = 'revoked';
        next();
        return;
      }

      const nowMs = config.now();
      if (Date.parse(session.expiresAt) <= nowMs || Date.parse(session.idleExpiresAt) <= nowMs) {
        req.authFailureReason = 'expired';
        await config.repository.revokeSessionById(session.id, new Date(nowMs).toISOString());
        next();
        return;
      }

      const user = await config.repository.findUserById(session.userId);
      if (!user || user.status !== 'active') {
        req.authFailureReason = 'disabled';
        await config.repository.revokeSessionById(session.id, new Date(nowMs).toISOString());
        next();
        return;
      }

      // Sliding idle renewal bounded by absolute session expiration
      const nextIdleMs = Math.min(Date.parse(session.expiresAt), nowMs + config.idleTimeoutMs);
      const nowIso = new Date(nowMs).toISOString();
      const updatedSession =
        (await config.repository.updateSession(session.id, cur => ({
          ...cur,
          lastSeenAt: nowIso,
          idleExpiresAt: new Date(nextIdleMs).toISOString()
        }))) ?? session;

      const activeBreakGlass = user.roles.includes('platform_admin')
        ? await config.repository.findActiveBreakGlassForUser(user.id, nowIso)
        : null;

      const permissions = computeEffectivePermissions(user.roles, activeBreakGlass, nowMs);

      req.auth = {
        user: toPublicUserSummary(user),
        session: updatedSession,
        permissions,
        activeBreakGlass,
        requestId
      };
      req.authFailureReason = undefined;
      next();
    } catch (err) {
      next(err);
    }
  };
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Enforces Origin/Host validation and session-bound `X-Patroner-CSRF` verification
 * on all state-changing requests.
 */
export function createCsrfOriginMiddleware(
  config: AuthRuntimeConfig,
  options: { readonly requireCsrfToken?: boolean } = {}
) {
  const requireCsrf = options.requireCsrfToken ?? true;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originCheck = isOriginAllowed(req, config.trustedOrigins);
    if (!originCheck.allowed) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'CSRF_VALIDATION_FAILED',
        targetType: 'http-request',
        targetId: `${req.method} ${req.originalUrl}`,
        outcome: 'deny',
        summary: originCheck.reason ?? 'Untrusted Origin header rejected.'
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'ORIGIN_MISMATCH',
        message: 'Request origin is not trusted.'
      });
      return;
    }

    if (requireCsrf && req.auth) {
      const providedCsrf = req.header(CSRF_HEADER_NAME);
      if (
        typeof providedCsrf !== 'string' ||
        providedCsrf.length === 0 ||
        !timingSafeStringEqual(providedCsrf, req.auth.session.csrfToken)
      ) {
        await recordSecurityAudit(config, {
          req,
          eventType: 'CSRF_VALIDATION_FAILED',
          targetType: 'http-request',
          targetId: `${req.method} ${req.originalUrl}`,
          outcome: 'deny',
          summary: 'Missing or invalid X-Patroner-CSRF token on state-changing request.'
        });
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          requestId: res.locals.requestId ?? generateRequestId(),
          errorCode: 'CSRF_TOKEN_INVALID',
          message: 'Missing or invalid CSRF protection token.'
        });
        return;
      }
    }

    next();
  };
}

/**
 * Fail-closed authentication gate. Rejects unauthenticated, expired, revoked, or disabled sessions.
 */
export function requireAuth(config: AuthRuntimeConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.auth) {
      next();
      return;
    }

    const reason = req.authFailureReason ?? 'missing';
    const errorCode =
      reason === 'expired'
        ? 'SESSION_EXPIRED'
        : reason === 'disabled'
          ? 'ACCOUNT_DISABLED'
          : 'UNAUTHENTICATED';
    const message =
      reason === 'expired'
        ? 'Your session has expired. Sign in again to continue.'
        : reason === 'disabled'
          ? 'This account is disabled.'
          : 'Authentication required.';

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTHZ_UNAUTHENTICATED_DENIED',
      targetType: 'http-request',
      targetId: `${req.method} ${req.originalUrl}`,
      outcome: 'deny',
      summary: `Blocked unauthenticated request (${errorCode}).`
    });

    res.status(401).json({
      ok: false,
      apiVersion: 'v1',
      requestId: res.locals.requestId ?? generateRequestId(),
      errorCode,
      message
    });
  };
}

/**
 * Fail-closed server-side RBAC gate enforcing the PF-08 permission matrix.
 */
export function requirePermission(
  config: AuthRuntimeConfig,
  permission: PermissionCode,
  options: {
    readonly resolveTargetUserId?: (req: Request) => string | undefined;
  } = {}
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'UNAUTHENTICATED',
        message: 'Authentication required.'
      });
      return;
    }

    const evalResult = evaluatePermission({
      roles: req.auth.user.roles,
      permission,
      activeBreakGlass: req.auth.activeBreakGlass,
      actorUserId: req.auth.user.id,
      targetUserId: options.resolveTargetUserId?.(req),
      nowMs: config.now()
    });

    if (!evalResult.allowed) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'AUTHZ_PERMISSION_DENIED',
        targetType: 'permission',
        targetId: permission,
        outcome: 'deny',
        summary: `${req.auth.user.email} denied "${permission}" on ${req.method} ${req.originalUrl}: ${evalResult.reason}`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        requestId: req.auth.requestId,
        errorCode: 'FORBIDDEN',
        permission,
        message: evalResult.reason
      });
      return;
    }

    if (evalResult.viaBreakGlass) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'PLATFORM_BREAK_GLASS_ACCESSED',
        targetType: 'permission',
        targetId: permission,
        outcome: 'allow',
        summary: `Platform Admin ${req.auth.user.email} exercised "${permission}" via break-glass ticket "${req.auth.activeBreakGlass?.ticketRef ?? 'unknown'}".`
      });
    }

    next();
  };
}

export function createDefaultAuthRuntimeConfig(overrides: {
  readonly mode: 'development' | 'production' | 'test';
  readonly repository: IdentityRepository;
  readonly encryptionKey?: string;
  readonly embeddedPreviewMode?: boolean;
  readonly trustedOrigins?: readonly string[];
  readonly argon2Params?: Argon2idParams;
  readonly idleTimeoutMs?: number;
  readonly absoluteLifetimeMs?: number;
  readonly platformAdminLifetimeMs?: number;
  readonly now?: () => number;
}): AuthRuntimeConfig {
  const envOrigins = parseTrustedOrigins(process.env.PATRONER_TRUSTED_ORIGINS);
  const trustedOrigins = new Set<string>(envOrigins);
  if (overrides.trustedOrigins) {
    for (const origin of overrides.trustedOrigins) {
      try {
        trustedOrigins.add(new URL(origin).origin);
      } catch {
        // Ignore invalid test origins
      }
    }
  }
  if (process.env.APP_URL) {
    try {
      trustedOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore placeholder APP_URL
    }
  }

  const encryptionKey =
    overrides.encryptionKey ??
    process.env.PATRONER_AUTH_ENCRYPTION_KEY ??
    (overrides.mode === 'production'
      ? ''
      : crypto.createHash('sha256').update(`patroner-dev-only-key:${process.cwd()}`).digest('hex'));

  const embeddedPreviewMode =
    overrides.embeddedPreviewMode ??
    process.env.PATRONER_EMBEDDED_PREVIEW_MODE === 'true';

  return {
    mode: overrides.mode,
    repository: overrides.repository,
    encryptionKey,
    embeddedPreviewMode,
    trustedOrigins,
    argon2Params: overrides.argon2Params ?? DEFAULT_ARGON2ID_PARAMS,
    idleTimeoutMs: overrides.idleTimeoutMs ?? SESSION_IDLE_TIMEOUT_MS,
    absoluteLifetimeMs: overrides.absoluteLifetimeMs ?? SESSION_ABSOLUTE_LIFETIME_MS,
    platformAdminLifetimeMs: overrides.platformAdminLifetimeMs ?? PLATFORM_ADMIN_ABSOLUTE_LIFETIME_MS,
    now: overrides.now ?? (() => Date.now())
  };
}
