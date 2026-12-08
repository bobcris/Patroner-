/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CONTROLLED_ORG_ID, CONTROLLED_ORG_SLUG } from '../db/constants';
import { generateRequestId, sanitizeUntrustedText } from '../security';
import {
  DEFAULT_ARGON2ID_PARAMS,
  generateOpaqueToken,
  hashOpaqueToken,
  timingSafeStringEqual,
  type Argon2idParams
} from './crypto';
import {
  computeEffectivePermissions,
  evaluatePermission,
  isBreakGlassGrantActive
} from './rbac';
import {
  composeEffectiveRoles,
  toPublicUserSummary,
  type AuthenticatedContext,
  type BreakGlassGrantRecord,
  type CanonicalRole,
  type IdentityRepository,
  type OrganizationMembershipRecord,
  type OrganizationRecord,
  type PermissionCode,
  type PublicMembershipSummary,
  type SessionRecord,
  type UserAccountRecord
} from './types';

export const STANDALONE_PROD_COOKIE_NAME = '__Host-patroner_sid';
export const STANDARD_COOKIE_NAME = 'patroner_sid';
export const CSRF_HEADER_NAME = 'x-patroner-csrf';
export const ORG_CONTEXT_HEADER_NAME = 'x-patroner-org-id';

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
  readonly devAuthBypass: boolean;
  readonly trustedOrigins: ReadonlySet<string>;
  readonly argon2Params: Argon2idParams;
  readonly idleTimeoutMs: number;
  readonly absoluteLifetimeMs: number;
  readonly platformAdminLifetimeMs: number;
  readonly now: () => number;
}

const DEV_BYPASS_SESSION_ID = '00000000-0000-4000-8000-0000000000de';
const DEV_BYPASS_EMAIL = 'dev-admin@patroner.local';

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
  readonly activeOrganizationId?: string | null;
}): { readonly rawToken: string; readonly session: SessionRecord; readonly maxAgeSeconds: number } {
  const nowMs = params.config.now();
  const isPlatformAdmin = params.user.isPlatformAdmin || params.user.roles.includes('platform_admin');
  const lifetimeMs = isPlatformAdmin
    ? params.config.platformAdminLifetimeMs
    : params.config.absoluteLifetimeMs;
  const rawToken = generateOpaqueToken(32);
  const csrfToken = generateOpaqueToken(32);
  const nowIso = new Date(nowMs).toISOString();

  const session: SessionRecord = {
    id: crypto.randomUUID(),
    tokenHash: hashOpaqueToken(rawToken),
    csrfToken,
    userId: params.user.id,
    activeOrganizationId: params.activeOrganizationId ?? null,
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
    readonly organizationId?: string | null;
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
  const resolvedOrgId =
    input.organizationId !== undefined
      ? input.organizationId
      : (input.req.auth?.activeOrganization?.id ?? null);

  await config.repository.appendAuditEvent({
    id: crypto.randomUUID(),
    organizationId: resolvedOrgId,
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

export interface ResolvedTenantSessionContext {
  readonly activeOrganization: OrganizationRecord | null;
  readonly activeMembership: OrganizationMembershipRecord | null;
  readonly memberships: readonly PublicMembershipSummary[];
  readonly effectiveRoles: readonly CanonicalRole[];
  readonly activeBreakGlass: BreakGlassGrantRecord | null;
  readonly permissions: readonly PermissionCode[];
}

/**
 * Single authoritative server-side tenant & role resolver (PF-02).
 *
 * Derives active organization, active membership, effective canonical roles,
 * org-scoped break-glass status, and permissions strictly from server persistence —
 * NEVER from untrusted client headers, query params, or JWT-less payloads.
 */
export async function resolveUserTenantContext(params: {
  readonly repository: IdentityRepository;
  readonly user: UserAccountRecord;
  readonly preferredOrganizationId: string | null;
  readonly nowMs: number;
}): Promise<ResolvedTenantSessionContext> {
  const { repository, user, preferredOrganizationId, nowMs } = params;
  const nowIso = new Date(nowMs).toISOString();
  const isPlatformAdmin = user.isPlatformAdmin || user.roles.includes('platform_admin');

  const [rawMemberships, allOrgs] = await Promise.all([
    repository.listMembershipsForUser(user.id),
    repository.listOrganizations()
  ]);

  const orgById = new Map<string, OrganizationRecord>(allOrgs.map(o => [o.id, o]));

  const memberships: PublicMembershipSummary[] = rawMemberships
    .map((m): PublicMembershipSummary | null => {
      const org = orgById.get(m.organizationId);
      if (!org) return null;
      return {
        id: m.id,
        organizationId: m.organizationId,
        organizationSlug: org.slug,
        organizationDisplayName: org.displayName,
        organizationStatus: org.status,
        status: m.status,
        roles: [...m.roles]
      };
    })
    .filter((entry): entry is PublicMembershipSummary => entry !== null);

  let activeOrganization: OrganizationRecord | null = null;
  let activeMembership: OrganizationMembershipRecord | null = null;

  // 1. Honor session.activeOrganizationId ONLY if verified server-side
  if (preferredOrganizationId) {
    const preferredOrg = orgById.get(preferredOrganizationId) ?? null;
    const preferredMembership =
      rawMemberships.find(m => m.organizationId === preferredOrganizationId) ?? null;

    if (preferredOrg && preferredMembership && preferredMembership.status === 'active') {
      activeOrganization = preferredOrg;
      activeMembership = preferredMembership;
    } else if (preferredOrg && isPlatformAdmin) {
      // Platform admin may target an organization for control-plane ops or org-scoped break-glass;
      // activeMembership remains null unless explicitly assigned & active (ZERO ambient tenant roles).
      activeOrganization = preferredOrg;
      activeMembership =
        preferredMembership && preferredMembership.status === 'active'
          ? preferredMembership
          : null;
    }
  }

  // 2. Otherwise select an unambiguous active membership in an active organization
  if (!activeOrganization) {
    const activeMembershipsInActiveOrgs = rawMemberships.filter(m => {
      if (m.status !== 'active') return false;
      const org = orgById.get(m.organizationId);
      return org !== undefined && org.status === 'active';
    });

    if (activeMembershipsInActiveOrgs.length > 0) {
      const preferredDefault =
        activeMembershipsInActiveOrgs.find(m => m.organizationId === CONTROLLED_ORG_ID) ??
        activeMembershipsInActiveOrgs[0];
      activeMembership = preferredDefault;
      activeOrganization = orgById.get(preferredDefault.organizationId) ?? null;
    } else if (isPlatformAdmin) {
      // Platform admin with zero tenant memberships defaults target org to controlled org (management only)
      activeOrganization =
        orgById.get(CONTROLLED_ORG_ID) ??
        allOrgs.find(o => o.slug === CONTROLLED_ORG_SLUG) ??
        allOrgs.find(o => o.status === 'active') ??
        null;
      activeMembership = null;
    } else if (rawMemberships.length === 1) {
      // Preserve single membership reference so middleware can return explicit SUSPENDED / INACTIVE reason
      const sole = rawMemberships[0];
      activeOrganization = orgById.get(sole.organizationId) ?? null;
      activeMembership = sole;
    }
  }

  // Tenant roles apply ONLY when both organization AND membership are strictly active
  const activeTenantRoles =
    activeOrganization?.status === 'active' && activeMembership?.status === 'active'
      ? activeMembership.roles
      : [];

  const effectiveRoles = composeEffectiveRoles(isPlatformAdmin, activeTenantRoles);

  // Break-glass grant MUST match the active organization explicitly
  const activeBreakGlass =
    isPlatformAdmin && activeOrganization
      ? await repository.findActiveBreakGlassForUser(user.id, nowIso, activeOrganization.id)
      : null;

  const permissions = computeEffectivePermissions(
    effectiveRoles,
    activeBreakGlass,
    nowMs,
    activeOrganization?.id ?? null
  );

  return {
    activeOrganization,
    activeMembership,
    memberships,
    effectiveRoles,
    activeBreakGlass,
    permissions
  };
}

/**
 * Resolves and validates opaque session cookies against the IdentityRepository.
 * Does NOT reject unauthenticated requests on its own (see `requireAuth`).
 */
export function createSessionResolverMiddleware(config: AuthRuntimeConfig) {
  const devBypassCsrfToken = crypto.randomBytes(24).toString('hex');
  let devBypassUserPromise: Promise<UserAccountRecord> | null = null;

  const ensureDevBypassUser = async (): Promise<UserAccountRecord> => {
    if (!devBypassUserPromise) {
      devBypassUserPromise = (async () => {
        const nowIso = new Date(config.now()).toISOString();
        const existingDev = await config.repository.findUserByNormalizedEmail(DEV_BYPASS_EMAIL);
        let user: UserAccountRecord | null =
          existingDev && existingDev.status === 'active' ? existingDev : null;

        if (!user) {
          const existingUsers = await config.repository.listUsers();
          user =
            existingUsers.find(u => u.status === 'active' && u.isPlatformAdmin) ??
            existingUsers.find(u => u.status === 'active') ??
            null;
        }

        if (!user) {
          const devPasswordHash = await (await import('./crypto')).hashPasswordArgon2id(
            `DevOnly-${crypto.randomBytes(16).toString('hex')}!A1`,
            config.argon2Params
          );
          user = await config.repository.createUser({
            id: crypto.randomUUID(),
            email: DEV_BYPASS_EMAIL,
            normalizedEmail: DEV_BYPASS_EMAIL,
            displayName: 'Development Admin',
            status: 'active',
            isPlatformAdmin: true,
            roles: ['platform_admin', 'org_admin', 'dataset_admin', 'reviewer_a', 'adjudicator'],
            passwordHash: devPasswordHash,
            totpEnabled: false,
            totpSecretEncrypted: null,
            totpPendingSecretEncrypted: null,
            totpLastVerifiedStep: null,
            recoveryCodes: [],
            oidcIdentities: [],
            failedLoginCount: 0,
            lockedUntil: null,
            createdAt: nowIso,
            updatedAt: nowIso,
            createdByUserId: null,
            lastLoginAt: nowIso
          });
        }

        // Ensure active organization membership so Dataset Atelier & RLS queries work out of the box
        const orgs = await config.repository.listOrganizations();
        const targetOrg =
          orgs.find(o => o.id === CONTROLLED_ORG_ID && o.status === 'active') ??
          orgs.find(o => o.slug === CONTROLLED_ORG_SLUG && o.status === 'active') ??
          orgs.find(o => o.status === 'active') ??
          null;

        if (targetOrg) {
          const memberships = await config.repository.listMembershipsForUser(user.id);
          const hasActiveInTarget = memberships.some(
            m => m.organizationId === targetOrg.id && m.status === 'active'
          );
          if (!hasActiveInTarget) {
            await config.repository.upsertMembership({
              id: crypto.randomUUID(),
              organizationId: targetOrg.id,
              userId: user.id,
              status: 'active',
              roles: ['org_admin', 'dataset_admin', 'reviewer_a', 'adjudicator'],
              invitedByUserId: user.id,
              createdAt: nowIso,
              updatedAt: nowIso
            });
          }
        }

        return user;
      })().catch(err => {
        devBypassUserPromise = null;
        throw err;
      });
    }
    return devBypassUserPromise;
  };

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const requestId =
      (typeof res.locals.requestId === 'string' && res.locals.requestId) || generateRequestId();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const rawToken = extractSessionTokenFromRequest(req);
    if (!rawToken) {
      if (config.mode === 'development' && config.devAuthBypass) {
        try {
          const nowMs = config.now();
          const nowIso = new Date(nowMs).toISOString();
          const devUser = await ensureDevBypassUser();
          const resolved = await resolveUserTenantContext({
            repository: config.repository,
            user: devUser,
            preferredOrganizationId: CONTROLLED_ORG_ID,
            nowMs
          });
          const syntheticSession: SessionRecord = {
            id: DEV_BYPASS_SESSION_ID,
            tokenHash: 'dev-bypass-no-cookie',
            csrfToken: devBypassCsrfToken,
            userId: devUser.id,
            activeOrganizationId: resolved.activeOrganization?.id ?? null,
            createdAt: nowIso,
            lastSeenAt: nowIso,
            expiresAt: new Date(nowMs + config.absoluteLifetimeMs).toISOString(),
            idleExpiresAt: new Date(nowMs + config.idleTimeoutMs).toISOString(),
            mfaVerifiedAt: nowIso,
            revokedAt: null,
            userAgent: sanitizeUntrustedText(req.header('user-agent') ?? 'dev-bypass', 160),
            ipAddress: sanitizeUntrustedText(req.ip ?? '127.0.0.1', 64)
          };
          req.auth = {
            user: toPublicUserSummary(devUser, resolved.effectiveRoles),
            session: syntheticSession,
            activeOrganization: resolved.activeOrganization,
            activeMembership: resolved.activeMembership,
            memberships: resolved.memberships,
            permissions: resolved.permissions,
            activeBreakGlass: resolved.activeBreakGlass,
            requestId
          };
          req.authFailureReason = undefined;
          next();
          return;
        } catch (err) {
          next(err);
          return;
        }
      }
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

      const nextIdleMs = Math.min(Date.parse(session.expiresAt), nowMs + config.idleTimeoutMs);
      const nowIso = new Date(nowMs).toISOString();
      const updatedSession =
        (await config.repository.updateSession(session.id, cur => ({
          ...cur,
          lastSeenAt: nowIso,
          idleExpiresAt: new Date(nextIdleMs).toISOString()
        }))) ?? session;

      const resolved = await resolveUserTenantContext({
        repository: config.repository,
        user,
        preferredOrganizationId: updatedSession.activeOrganizationId,
        nowMs
      });

      req.auth = {
        user: toPublicUserSummary(user, resolved.effectiveRoles),
        session: updatedSession,
        activeOrganization: resolved.activeOrganization,
        activeMembership: resolved.activeMembership,
        memberships: resolved.memberships,
        permissions: resolved.permissions,
        activeBreakGlass: resolved.activeBreakGlass,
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

    const isDevBypassSession =
      config.mode === 'development' &&
      config.devAuthBypass &&
      req.auth?.session.id === DEV_BYPASS_SESSION_ID;

    if (requireCsrf && req.auth && !isDevBypassSession) {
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
      organizationId: null,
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
 * Single fail-closed tenant-context enforcement middleware (PF-02).
 *
 * Guarantees before any tenant route handler runs:
 * 1. Any client-supplied organization header/query hint is verified against the session's
 *    server-resolved active organization; mismatches or spoofing attempts fail closed with 403.
 * 2. Active organization exists and has lifecycle status `active`.
 * 3. Caller holds an `active` organization membership OR (if `platform_admin`) an active
 *    MFA-verified break-glass grant explicitly scoped to that organization.
 */
export function requireActiveOrganization(
  config: AuthRuntimeConfig,
  options: { readonly allowPlatformAdminWithoutBreakGlass?: boolean } = {}
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'UNAUTHENTICATED',
        message: 'Authentication required.'
      });
      return;
    }

    // Reject client-supplied org ID spoofing (header or query) that diverges from server-verified context
    const headerOrgHint = req.header(ORG_CONTEXT_HEADER_NAME)?.trim();
    const queryOrgHint =
      typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : undefined;
    const suppliedHint = headerOrgHint || queryOrgHint;
    if (suppliedHint) {
      const matchesActive =
        auth.activeOrganization !== null &&
        (suppliedHint === auth.activeOrganization.id ||
          suppliedHint === auth.activeOrganization.slug);
      if (!matchesActive) {
        await recordSecurityAudit(config, {
          req,
          organizationId: auth.activeOrganization?.id ?? null,
          eventType: 'CROSS_TENANT_ACCESS_DENIED',
          targetType: 'organization',
          targetId: sanitizeUntrustedText(suppliedHint, 80),
          outcome: 'deny',
          summary: `Blocked mismatched/spoofed client organization context "${sanitizeUntrustedText(suppliedHint, 80)}" for ${auth.user.email} (active org: ${auth.activeOrganization?.id ?? 'none'}).`
        });
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          requestId: auth.requestId,
          errorCode: 'TENANT_CONTEXT_DENIED',
          message:
            'Requested organization context does not match your server-verified active organization. Switch organizations explicitly via /api/v1/auth/active-organization.'
        });
        return;
      }
    }

    if (!auth.activeOrganization) {
      await recordSecurityAudit(config, {
        req,
        organizationId: null,
        eventType: 'TENANT_CONTEXT_MISSING',
        targetType: 'http-request',
        targetId: `${req.method} ${req.originalUrl}`,
        outcome: 'deny',
        summary: `Blocked tenant request for ${auth.user.email}: no active organization context.`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        requestId: auth.requestId,
        errorCode: 'NO_ACTIVE_ORGANIZATION',
        message: 'No active organization membership is assigned to this account.'
      });
      return;
    }

    if (auth.activeOrganization.status !== 'active') {
      await recordSecurityAudit(config, {
        req,
        organizationId: auth.activeOrganization.id,
        eventType: 'TENANT_ACCESS_DENIED_INACTIVE_ORG',
        targetType: 'organization',
        targetId: auth.activeOrganization.id,
        outcome: 'deny',
        summary: `Blocked tenant request for ${auth.user.email}: organization "${auth.activeOrganization.slug}" is "${auth.activeOrganization.status}".`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        requestId: auth.requestId,
        errorCode: 'ORGANIZATION_NOT_ACTIVE',
        message: `Organization "${auth.activeOrganization.slug}" is currently ${auth.activeOrganization.status} and cannot serve tenant requests.`
      });
      return;
    }

    const hasActiveMembership =
      auth.activeMembership !== null &&
      auth.activeMembership.organizationId === auth.activeOrganization.id &&
      auth.activeMembership.status === 'active';

    const hasValidBreakGlass =
      auth.user.isPlatformAdmin &&
      isBreakGlassGrantActive(auth.activeBreakGlass, config.now(), auth.activeOrganization.id);

    if (!hasActiveMembership && !hasValidBreakGlass) {
      if (auth.user.isPlatformAdmin && options.allowPlatformAdminWithoutBreakGlass) {
        next();
        return;
      }
      const isPlatformWithoutBg = auth.user.isPlatformAdmin;
      await recordSecurityAudit(config, {
        req,
        organizationId: auth.activeOrganization.id,
        eventType: isPlatformWithoutBg
          ? 'PLATFORM_AMBIENT_TENANT_ACCESS_DENIED'
          : 'TENANT_MEMBERSHIP_INACTIVE_DENIED',
        targetType: 'organization',
        targetId: auth.activeOrganization.id,
        outcome: 'deny',
        summary: isPlatformWithoutBg
          ? `Platform Admin ${auth.user.email} denied ambient dataset access to "${auth.activeOrganization.slug}" without org-scoped break-glass.`
          : `User ${auth.user.email} denied access to "${auth.activeOrganization.slug}": membership status is "${auth.activeMembership?.status ?? 'none'}".`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        requestId: auth.requestId,
        errorCode: isPlatformWithoutBg ? 'FORBIDDEN' : 'MEMBERSHIP_NOT_ACTIVE',
        message: isPlatformWithoutBg
          ? 'Platform Administrators have no ambient access to tenant datasets without an active audited break-glass grant scoped to this organization.'
          : 'Your membership in this organization is not active.'
      });
      return;
    }

    next();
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
      targetOrganizationId: req.auth.activeOrganization?.id ?? null,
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
        organizationId: req.auth.activeBreakGlass?.organizationId ?? req.auth.activeOrganization?.id ?? null,
        eventType: 'PLATFORM_BREAK_GLASS_ACCESSED',
        targetType: 'permission',
        targetId: permission,
        outcome: 'allow',
        summary: `Platform Admin ${req.auth.user.email} exercised "${permission}" on org ${req.auth.activeBreakGlass?.organizationId ?? 'unknown'} via break-glass ticket "${req.auth.activeBreakGlass?.ticketRef ?? 'unknown'}".`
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
  readonly devAuthBypass?: boolean;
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

  // Strictly forbidden outside development mode (never active in production or automated test suites)
  const devAuthBypass =
    overrides.mode === 'development' &&
    overrides.devAuthBypass !== false &&
    process.env.PATRONER_DEV_DISABLE_AUTH !== 'false';

  return {
    mode: overrides.mode,
    repository: overrides.repository,
    encryptionKey,
    embeddedPreviewMode,
    devAuthBypass,
    trustedOrigins,
    argon2Params: overrides.argon2Params ?? DEFAULT_ARGON2ID_PARAMS,
    idleTimeoutMs: overrides.idleTimeoutMs ?? SESSION_IDLE_TIMEOUT_MS,
    absoluteLifetimeMs: overrides.absoluteLifetimeMs ?? SESSION_ABSOLUTE_LIFETIME_MS,
    platformAdminLifetimeMs: overrides.platformAdminLifetimeMs ?? PLATFORM_ADMIN_ABSOLUTE_LIFETIME_MS,
    now: overrides.now ?? (() => Date.now())
  };
}
