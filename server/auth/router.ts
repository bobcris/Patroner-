/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import { CONTROLLED_ORG_ID, CONTROLLED_ORG_SLUG, isValidUuid } from '../db/constants';
import { createRateLimiter, generateRequestId, sanitizeUntrustedText } from '../security';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptSecretAtRest,
  encryptSecretAtRest,
  generateRecoveryCodes,
  generateTotpSecret,
  hashPasswordArgon2id,
  normalizeEmail,
  validatePasswordStrength,
  verifyPasswordArgon2id,
  verifyTotpCode
} from './crypto';
import {
  buildClearSessionCookieHeaders,
  buildSetSessionCookieHeader,
  createCsrfOriginMiddleware,
  createSessionRecordForUser,
  isRequestSecure,
  recordSecurityAudit,
  requireAuth,
  requirePermission,
  resolveUserTenantContext,
  type AuthRuntimeConfig
} from './middleware';
import { computeEffectivePermissions, validateRoleAssignmentChange } from './rbac';
import {
  CANONICAL_ROLES,
  MEMBERSHIP_STATUSES,
  ORGANIZATION_LIFECYCLE_STATUSES,
  TENANT_ROLE_CODES,
  composeEffectiveRoles,
  extractTenantRoles,
  toPublicUserSummary,
  type BreakGlassGrantRecord,
  type CanonicalRole,
  type OidcIdentityMapping,
  type OrganizationMembershipRecord,
  type OrganizationRecord,
  type PublicSessionSummary,
  type TenantRoleCode,
  type UserAccountRecord
} from './types';

const MAX_CONSECUTIVE_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const MAX_BREAK_GLASS_TTL_MINUTES = 240; // 4 hours

const roleSchema = z.enum(CANONICAL_ROLES);
const tenantRoleSchema = z.enum(TENANT_ROLE_CODES);
const orgStatusSchema = z.enum(ORGANIZATION_LIFECYCLE_STATUSES);
const membershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);

const bootstrapSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(12).max(128)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
  totpCode: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(32).optional()
});

const switchOrgSchema = z.object({
  organizationId: z.string().trim().min(2).max(80)
});

const totpCodeSchema = z.object({
  totpCode: z.string().trim().min(6).max(12)
});

const disableMfaSchema = z.object({
  password: z.string().min(1).max(128),
  totpCode: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(32).optional()
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128)
});

const breakGlassSchema = z.object({
  organizationId: z.string().trim().min(2).max(80).optional(),
  ticketRef: z.string().trim().min(2).max(64),
  reason: z.string().trim().min(8).max(300),
  ttlMinutes: z.number().int().min(5).max(MAX_BREAK_GLASS_TTL_MINUTES).default(60),
  totpCode: z.string().trim().max(16).optional()
});

const createOrgSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9_-]{2,63}$/, 'Slug must use lowercase letters, digits, underscores, or hyphens.'),
  displayName: z.string().trim().min(2).max(120),
  storageQuotaBytes: z.number().int().min(1048576).max(1099511627776).optional().default(53687091200),
  garmentQuota: z.number().int().min(10).max(1000000).optional().default(5000),
  retentionDays: z.number().int().min(30).max(36500).optional().default(2555)
});

const updateOrgStatusSchema = z.object({
  status: orgStatusSchema,
  reason: z.string().trim().min(3).max(240)
});

const upsertMembershipSchema = z.object({
  userId: z.string().trim().min(2).max(80),
  status: membershipStatusSchema.optional().default('active'),
  roles: z.array(tenantRoleSchema).min(1).max(6),
  reason: z.string().trim().min(3).max(240).optional().default('Administrative membership update')
});

const updateMembershipSchema = z.object({
  status: membershipStatusSchema.optional(),
  roles: z.array(tenantRoleSchema).min(1).max(6).optional(),
  reason: z.string().trim().min(3).max(240)
});

const createUserSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(12).max(128),
  roles: z.array(roleSchema).min(1).max(7),
  organizationId: z.string().trim().min(2).max(80).optional()
});

const updateUserRolesSchema = z.object({
  roles: z.array(roleSchema).min(1).max(7),
  reason: z.string().trim().min(3).max(240)
});

const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'disabled']),
  reason: z.string().trim().min(3).max(240)
});

const updateMembershipStatusBodySchema = z.object({
  status: membershipStatusSchema,
  reason: z.string().trim().min(3).max(240)
});

const linkOidcSchema = z.object({
  provider: z.string().trim().min(2).max(64),
  subject: z.string().trim().min(2).max(180),
  emailVerified: z.boolean().default(false)
});

function setSessionCookie(
  req: Request,
  res: Response,
  config: AuthRuntimeConfig,
  rawToken: string,
  maxAgeSeconds: number
): void {
  const secure = isRequestSecure(req, config.mode);
  const cookieHeader = buildSetSessionCookieHeader({
    rawToken,
    maxAgeSeconds,
    secure,
    embeddedPreviewMode: config.embeddedPreviewMode
  });
  res.setHeader('Set-Cookie', cookieHeader);
}

function clearSessionCookies(req: Request, res: Response, config: AuthRuntimeConfig): void {
  const secure = isRequestSecure(req, config.mode);
  const headers = buildClearSessionCookieHeaders(secure, config.embeddedPreviewMode);
  res.setHeader('Set-Cookie', [...headers]);
}

async function resolveOrganizationRef(
  config: AuthRuntimeConfig,
  idOrSlug: string
): Promise<OrganizationRecord | null> {
  if (isValidUuid(idOrSlug)) {
    const byId = await config.repository.findOrganizationById(idOrSlug);
    if (byId) return byId;
  }
  return config.repository.findOrganizationBySlug(idOrSlug);
}

export interface AuthRoutersBundle {
  readonly authRouter: Router;
  readonly adminUsersRouter: Router;
  readonly platformRouter: Router;
}

export function createAuthRouters(config: AuthRuntimeConfig): AuthRoutersBundle {
  let dummyHashPromise: Promise<string> | null = null;
  const getDummyPasswordHash = (): Promise<string> => {
    if (!dummyHashPromise) {
      dummyHashPromise = hashPasswordArgon2id(
        'PatronerDummyAntiEnum!928374',
        config.argon2Params
      );
    }
    return dummyHashPromise;
  };

  const loginRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: config.mode === 'test' ? 300 : 20,
    now: config.now
  });

  const authenticatedGate = requireAuth(config);
  const originOnlyGate = createCsrfOriginMiddleware(config, { requireCsrfToken: false });
  const csrfAndOriginGate = createCsrfOriginMiddleware(config, { requireCsrfToken: true });

  const isPgRls = config.repository.adapterMode === 'postgres';

  // ==========================================================================
  // 1. /api/v1/auth Router
  // ==========================================================================
  const authRouter = express.Router();
  authRouter.use(express.json({ limit: '64kb' }));

  authRouter.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'INVALID_JSON',
        message: 'Malformed JSON request body.'
      });
      return;
    }
    next(err);
  });

  // Public: check whether one-time first-run platform_admin claim is needed
  authRouter.get('/bootstrap-status', async (_req, res) => {
    const devAuthBypassActive = config.mode === 'development' && config.devAuthBypass;
    const userCount = devAuthBypassActive ? 1 : await config.repository.countUsers();
    res.json({
      ok: true,
      bootstrapRequired: !devAuthBypassActive && userCount === 0,
      devAuthBypassActive,
      embeddedPreviewMode: config.embeddedPreviewMode,
      identityAdapterMode: config.repository.adapterMode,
      controlledOrganizationSlug: CONTROLLED_ORG_SLUG,
      oidcProviderConfigured: false,
      securityPosture: {
        authenticationImplemented: true,
        serverEnforcedRbac: true,
        tenantIsolationImplemented: isPgRls,
        postgresRlsActive: isPgRls,
        productionReady: false,
        certified: false
      }
    });
  });

  // Public one-time atomic first-run Platform Admin bootstrap
  authRouter.post('/bootstrap', loginRateLimit.middleware, originOnlyGate, async (req, res) => {
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'VALIDATION_ERROR',
        message:
          'Provide a valid email, display name, and strong password (12+ chars with upper, lower, number).'
      });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.password);
    if (!strength.ok) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'WEAK_PASSWORD',
        message: strength.reason
      });
      return;
    }

    if ((await config.repository.countUsers()) > 0) {
      res.status(409).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'BOOTSTRAP_ALREADY_COMPLETED',
        message: 'Initial administrator account has already been claimed. Sign in instead.'
      });
      return;
    }

    // Idempotently ensure the single controlled Patroner organization exists
    const controlledOrg = await config.repository.ensureControlledBootstrapOrganization();

    const nowMs = config.now();
    const nowIso = new Date(nowMs).toISOString();
    const passwordHash = await hashPasswordArgon2id(parsed.data.password, config.argon2Params);
    const normalized = normalizeEmail(parsed.data.email);
    const adminUser: UserAccountRecord = {
      id: crypto.randomUUID(),
      email: normalized,
      normalizedEmail: normalized,
      displayName: sanitizeUntrustedText(parsed.data.displayName, 80),
      status: 'active',
      isPlatformAdmin: true,
      // Strict separation: platform_admin holds NO ambient tenant roles
      roles: ['platform_admin'],
      passwordHash,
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
    };

    const claim = await config.repository.claimInitialPlatformAdmin(adminUser);
    if (!claim.claimed || !claim.user) {
      res.status(409).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'BOOTSTRAP_ALREADY_COMPLETED',
        message: 'Initial administrator account has already been claimed.'
      });
      return;
    }

    const { rawToken, session, maxAgeSeconds } = createSessionRecordForUser({
      user: claim.user,
      req,
      config,
      mfaVerifiedAt: null,
      activeOrganizationId: controlledOrg.id
    });
    await config.repository.createSession(session);
    setSessionCookie(req, res, config, rawToken, maxAgeSeconds);

    await recordSecurityAudit(config, {
      req,
      organizationId: null,
      actorUserId: claim.user.id,
      actorEmail: claim.user.email,
      eventType: 'PLATFORM_BOOTSTRAP_CLAIMED',
      targetType: 'user',
      targetId: claim.user.id,
      outcome: 'allow',
      summary: `Initial platform_admin account "${claim.user.email}" claimed via one-time bootstrap (controlled org: ${controlledOrg.slug}).`
    });

    const resolved = await resolveUserTenantContext({
      repository: config.repository,
      user: claim.user,
      preferredOrganizationId: controlledOrg.id,
      nowMs
    });

    res.status(201).json({
      ok: true,
      user: toPublicUserSummary(claim.user, resolved.effectiveRoles),
      activeOrganization: resolved.activeOrganization,
      memberships: resolved.memberships,
      permissions: resolved.permissions,
      csrfToken: session.csrfToken,
      session: {
        id: session.id,
        activeOrganizationId: session.activeOrganizationId,
        expiresAt: session.expiresAt,
        idleExpiresAt: session.idleExpiresAt,
        mfaVerified: false
      }
    });
  });

  // Public: Email + Password (+ optional TOTP / Recovery Code) Login
  authRouter.post('/login', loginRateLimit.middleware, originOnlyGate, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'VALIDATION_ERROR',
        message: 'Email and password are required.'
      });
      return;
    }

    const nowMs = config.now();
    const nowIso = new Date(nowMs).toISOString();
    const normalized = normalizeEmail(parsed.data.email);
    const user = await config.repository.findUserByNormalizedEmail(normalized);

    const failGeneric = async (auditSummary: string, userId: string | null = null) => {
      await recordSecurityAudit(config, {
        req,
        organizationId: null,
        actorUserId: userId,
        actorEmail: normalized,
        eventType: 'AUTH_LOGIN_FAILED',
        targetType: 'auth',
        targetId: userId ?? normalized,
        outcome: 'deny',
        summary: auditSummary
      });
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.'
      });
    };

    if (!user) {
      await verifyPasswordArgon2id(parsed.data.password, await getDummyPasswordHash());
      await failGeneric('Login failed for unknown email.');
      return;
    }

    if (user.lockedUntil && Date.parse(user.lockedUntil) > nowMs) {
      await verifyPasswordArgon2id(parsed.data.password, await getDummyPasswordHash());
      await recordSecurityAudit(config, {
        req,
        organizationId: null,
        actorUserId: user.id,
        actorEmail: user.email,
        eventType: 'AUTH_LOGIN_BLOCKED_LOCKED',
        targetType: 'user',
        targetId: user.id,
        outcome: 'deny',
        summary: 'Login attempted while account temporarily locked out.'
      });
      res.status(429).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'ACCOUNT_TEMPORARILY_LOCKED',
        message: 'Too many failed sign-in attempts. Please wait and try again.'
      });
      return;
    }

    const passwordValid = await verifyPasswordArgon2id(parsed.data.password, user.passwordHash);
    if (!passwordValid || user.status !== 'active') {
      if (user.status === 'active') {
        const nextFailed = user.failedLoginCount + 1;
        const shouldLock = nextFailed >= MAX_CONSECUTIVE_FAILED_LOGINS;
        await config.repository.updateUser(user.id, cur => ({
          ...cur,
          failedLoginCount: nextFailed,
          lockedUntil: shouldLock ? new Date(nowMs + LOCKOUT_DURATION_MS).toISOString() : null,
          updatedAt: nowIso
        }));
        if (shouldLock) {
          await recordSecurityAudit(config, {
            req,
            organizationId: null,
            actorUserId: user.id,
            actorEmail: user.email,
            eventType: 'AUTH_LOCKOUT_TRIGGERED',
            targetType: 'user',
            targetId: user.id,
            outcome: 'deny',
            summary: `Account locked for 15 minutes after ${nextFailed} consecutive failed attempts.`
          });
        }
      }
      await failGeneric(
        user.status !== 'active' ? 'Login attempted on disabled account.' : 'Invalid password.',
        user.id
      );
      return;
    }

    // MFA Verification if TOTP is enabled
    let mfaVerifiedAt: string | null = null;
    if (user.totpEnabled && user.totpSecretEncrypted) {
      const providedTotp = parsed.data.totpCode?.trim();
      const providedRecovery = parsed.data.recoveryCode?.trim();

      if (!providedTotp && !providedRecovery) {
        res.status(200).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'MFA_REQUIRED',
          mfaRequired: true,
          message: 'Enter your 6-digit authenticator code or a one-time recovery code.'
        });
        return;
      }

      if (providedTotp) {
        const secretBase32 = decryptSecretAtRest(user.totpSecretEncrypted, config.encryptionKey);
        const check = verifyTotpCode(secretBase32, providedTotp, {
          nowMs,
          lastVerifiedStep: user.totpLastVerifiedStep
        });
        if (!check.valid || check.matchedStep === null) {
          await recordSecurityAudit(config, {
            req,
            organizationId: null,
            actorUserId: user.id,
            actorEmail: user.email,
            eventType: check.replayed ? 'AUTH_MFA_REPLAY_REJECTED' : 'AUTH_MFA_CHALLENGE_FAILED',
            targetType: 'user',
            targetId: user.id,
            outcome: 'deny',
            summary: check.replayed
              ? 'Rejected replayed TOTP verification code.'
              : 'Invalid TOTP verification code.'
          });
          res.status(401).json({
            ok: false,
            apiVersion: 'v1',
            requestId: res.locals.requestId ?? generateRequestId(),
            errorCode: check.replayed ? 'MFA_CODE_REPLAYED' : 'INVALID_MFA_CODE',
            mfaRequired: true,
            message: check.replayed
              ? 'This authenticator code was already used. Wait for the next code.'
              : 'Invalid authenticator code.'
          });
          return;
        }
        mfaVerifiedAt = nowIso;
        await config.repository.updateUser(user.id, cur => ({
          ...cur,
          totpLastVerifiedStep: check.matchedStep,
          updatedAt: nowIso
        }));
      } else if (providedRecovery) {
        const consumed = consumeRecoveryCode(providedRecovery, user.recoveryCodes, nowIso);
        if (!consumed.matched) {
          await recordSecurityAudit(config, {
            req,
            organizationId: null,
            actorUserId: user.id,
            actorEmail: user.email,
            eventType: 'AUTH_MFA_CHALLENGE_FAILED',
            targetType: 'user',
            targetId: user.id,
            outcome: 'deny',
            summary: 'Invalid or already-consumed MFA recovery code.'
          });
          res.status(401).json({
            ok: false,
            apiVersion: 'v1',
            requestId: res.locals.requestId ?? generateRequestId(),
            errorCode: 'INVALID_RECOVERY_CODE',
            mfaRequired: true,
            message: 'Invalid or already-used recovery code.'
          });
          return;
        }
        mfaVerifiedAt = nowIso;
        await config.repository.updateUser(user.id, cur => ({
          ...cur,
          recoveryCodes: consumed.updatedRecords,
          updatedAt: nowIso
        }));
      }
    }

    if (req.auth) {
      await config.repository.revokeSessionById(req.auth.session.id, nowIso);
    }

    const refreshedUser =
      (await config.repository.updateUser(user.id, cur => ({
        ...cur,
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: nowIso,
        updatedAt: nowIso
      }))) ?? user;

    const resolved = await resolveUserTenantContext({
      repository: config.repository,
      user: refreshedUser,
      preferredOrganizationId: null,
      nowMs
    });

    const { rawToken, session, maxAgeSeconds } = createSessionRecordForUser({
      user: refreshedUser,
      req,
      config,
      mfaVerifiedAt,
      activeOrganizationId: resolved.activeOrganization?.id ?? null
    });
    await config.repository.createSession(session);
    setSessionCookie(req, res, config, rawToken, maxAgeSeconds);

    await recordSecurityAudit(config, {
      req,
      organizationId: resolved.activeOrganization?.id ?? null,
      actorUserId: refreshedUser.id,
      actorEmail: refreshedUser.email,
      eventType: 'AUTH_LOGIN_SUCCEEDED',
      targetType: 'session',
      targetId: session.id,
      outcome: 'allow',
      summary: `Authenticated "${refreshedUser.email}" (MFA verified: ${Boolean(mfaVerifiedAt)}, org: ${resolved.activeOrganization?.slug ?? 'none'}).`
    });

    res.json({
      ok: true,
      user: toPublicUserSummary(refreshedUser, resolved.effectiveRoles),
      activeOrganization: resolved.activeOrganization,
      memberships: resolved.memberships,
      permissions: resolved.permissions,
      csrfToken: session.csrfToken,
      activeBreakGlass: resolved.activeBreakGlass,
      session: {
        id: session.id,
        activeOrganizationId: session.activeOrganizationId,
        expiresAt: session.expiresAt,
        idleExpiresAt: session.idleExpiresAt,
        mfaVerified: Boolean(session.mfaVerifiedAt)
      }
    });
  });

  // Authenticated: Inspect active session, organization context, memberships & effective permissions
  authRouter.get('/me', authenticatedGate, (req, res) => {
    const auth = req.auth!;
    res.json({
      ok: true,
      user: auth.user,
      activeOrganization: auth.activeOrganization,
      activeMembership: auth.activeMembership
        ? {
            id: auth.activeMembership.id,
            organizationId: auth.activeMembership.organizationId,
            status: auth.activeMembership.status,
            roles: auth.activeMembership.roles
          }
        : null,
      memberships: auth.memberships,
      permissions: auth.permissions,
      csrfToken: auth.session.csrfToken,
      activeBreakGlass: auth.activeBreakGlass,
      session: {
        id: auth.session.id,
        activeOrganizationId: auth.session.activeOrganizationId,
        createdAt: auth.session.createdAt,
        lastSeenAt: auth.session.lastSeenAt,
        expiresAt: auth.session.expiresAt,
        idleExpiresAt: auth.session.idleExpiresAt,
        mfaVerified: Boolean(auth.session.mfaVerifiedAt)
      },
      securityPosture: {
        authenticationImplemented: true,
        serverEnforcedRbac: true,
        tenantIsolationImplemented: isPgRls,
        postgresRlsActive: isPgRls,
        oidcProviderConfigured: false,
        identityAdapterMode: config.repository.adapterMode
      }
    });
  });

  // Authenticated: Switch active organization strictly among server-verified memberships
  // (or any existing organization for platform_admin control-plane management / break-glass targeting)
  authRouter.post('/active-organization', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const parsed = switchOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'VALIDATION_ERROR',
        message: 'Provide a valid organizationId or organization slug.'
      });
      return;
    }

    const auth = req.auth!;
    const targetOrg = await resolveOrganizationRef(config, parsed.data.organizationId);
    if (!targetOrg) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'CROSS_TENANT_ACCESS_DENIED',
        targetType: 'organization',
        targetId: sanitizeUntrustedText(parsed.data.organizationId, 80),
        outcome: 'deny',
        summary: `User "${auth.user.email}" attempted to switch to non-existent organization "${sanitizeUntrustedText(parsed.data.organizationId, 80)}".`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'TENANT_ACCESS_DENIED',
        message: 'You do not have an active membership in the requested organization.'
      });
      return;
    }

    const membership = await config.repository.findMembership(targetOrg.id, auth.user.id);
    const hasActiveMembership = membership !== null && membership.status === 'active';

    if (!hasActiveMembership && !auth.user.isPlatformAdmin) {
      await recordSecurityAudit(config, {
        req,
        organizationId: auth.activeOrganization?.id ?? null,
        eventType: 'CROSS_TENANT_ACCESS_DENIED',
        targetType: 'organization',
        targetId: targetOrg.id,
        outcome: 'deny',
        summary: `User "${auth.user.email}" denied switching active organization to "${targetOrg.slug}" (membership: ${membership?.status ?? 'none'}).`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'TENANT_ACCESS_DENIED',
        message: 'You do not have an active membership in the requested organization.'
      });
      return;
    }

    if (targetOrg.status !== 'active' && !auth.user.isPlatformAdmin) {
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'ORGANIZATION_NOT_ACTIVE',
        message: `Organization "${targetOrg.slug}" is currently ${targetOrg.status}.`
      });
      return;
    }

    const updatedSession = await config.repository.updateSession(auth.session.id, cur => ({
      ...cur,
      activeOrganizationId: targetOrg.id
    }));

    const fullUser = (await config.repository.findUserById(auth.user.id))!;
    const nowMs = config.now();
    const resolved = await resolveUserTenantContext({
      repository: config.repository,
      user: fullUser,
      preferredOrganizationId: targetOrg.id,
      nowMs
    });

    await recordSecurityAudit(config, {
      req,
      organizationId: targetOrg.id,
      eventType: 'ACTIVE_ORGANIZATION_SWITCHED',
      targetType: 'organization',
      targetId: targetOrg.id,
      outcome: 'allow',
      summary: `User "${auth.user.email}" switched active organization to "${targetOrg.slug}".`
    });

    res.json({
      ok: true,
      user: toPublicUserSummary(fullUser, resolved.effectiveRoles),
      activeOrganization: resolved.activeOrganization,
      memberships: resolved.memberships,
      permissions: resolved.permissions,
      activeBreakGlass: resolved.activeBreakGlass,
      session: {
        id: updatedSession?.id ?? auth.session.id,
        activeOrganizationId: targetOrg.id,
        expiresAt: auth.session.expiresAt,
        idleExpiresAt: auth.session.idleExpiresAt,
        mfaVerified: Boolean(auth.session.mfaVerifiedAt)
      }
    });
  });

  // Authenticated: Logout current session
  authRouter.post('/logout', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date(config.now()).toISOString();
    await config.repository.revokeSessionById(auth.session.id, nowIso);
    clearSessionCookies(req, res, config);

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_LOGOUT',
      targetType: 'session',
      targetId: auth.session.id,
      outcome: 'info',
      summary: `User "${auth.user.email}" signed out and revoked current session.`
    });

    res.json({ ok: true });
  });

  // Authenticated: Revoke all sessions for current user
  authRouter.post('/logout-all', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date(config.now()).toISOString();
    const revokedCount = await config.repository.revokeAllSessionsForUser(auth.user.id, nowIso);
    clearSessionCookies(req, res, config);

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_SESSION_REVOKED',
      targetType: 'user',
      targetId: auth.user.id,
      outcome: 'info',
      summary: `User "${auth.user.email}" revoked all ${revokedCount} active session(s).`
    });

    res.json({ ok: true, revokedCount });
  });

  // Authenticated: List current user's active sessions
  authRouter.get('/sessions', authenticatedGate, async (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date(config.now()).toISOString();
    const sessions = await config.repository.listActiveSessionsForUser(auth.user.id, nowIso);
    const summaries: PublicSessionSummary[] = sessions.map(s => ({
      id: s.id,
      activeOrganizationId: s.activeOrganizationId,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      idleExpiresAt: s.idleExpiresAt,
      mfaVerified: Boolean(s.mfaVerifiedAt),
      userAgent: s.userAgent,
      isCurrent: s.id === auth.session.id
    }));
    res.json({ ok: true, sessions: summaries });
  });

  // Authenticated: Revoke one of own sessions
  authRouter.delete('/sessions/:sessionId', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date(config.now()).toISOString();
    const sessions = await config.repository.listActiveSessionsForUser(auth.user.id, nowIso);
    const target = sessions.find(s => s.id === req.params.sessionId);
    if (!target) {
      res.status(404).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'NOT_FOUND',
        message: 'Active session not found.'
      });
      return;
    }
    await config.repository.revokeSessionById(target.id, nowIso);
    if (target.id === auth.session.id) {
      clearSessionCookies(req, res, config);
    }
    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_SESSION_REVOKED',
      targetType: 'session',
      targetId: target.id,
      outcome: 'info',
      summary: `User "${auth.user.email}" revoked session ${target.id}.`
    });
    res.json({ ok: true, revokedSessionId: target.id });
  });

  // Authenticated: Start TOTP MFA enrollment
  authRouter.post('/mfa/enroll', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date(config.now()).toISOString();
    const secretBase32 = generateTotpSecret();
    const encrypted = encryptSecretAtRest(secretBase32, config.encryptionKey);

    await config.repository.updateUser(auth.user.id, cur => ({
      ...cur,
      totpPendingSecretEncrypted: encrypted,
      updatedAt: nowIso
    }));

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_MFA_ENROLL_INITIATED',
      targetType: 'user',
      targetId: auth.user.id,
      outcome: 'info',
      summary: `User "${auth.user.email}" initiated TOTP MFA enrollment.`
    });

    res.json({
      ok: true,
      secretBase32,
      otpauthUri: buildOtpAuthUri({
        issuer: 'Patroner',
        email: auth.user.email,
        secretBase32
      })
    });
  });

  // Authenticated: Confirm TOTP MFA enrollment
  authRouter.post('/mfa/confirm', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const parsed = totpCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'VALIDATION_ERROR',
        message: 'A 6-digit authenticator code is required.'
      });
      return;
    }

    const auth = req.auth!;
    const fullUser = await config.repository.findUserById(auth.user.id);
    if (!fullUser || !fullUser.totpPendingSecretEncrypted) {
      res.status(409).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'MFA_ENROLLMENT_NOT_STARTED',
        message: 'Start MFA enrollment before confirming a code.'
      });
      return;
    }

    const nowMs = config.now();
    const nowIso = new Date(nowMs).toISOString();
    const pendingSecret = decryptSecretAtRest(
      fullUser.totpPendingSecretEncrypted,
      config.encryptionKey
    );
    const check = verifyTotpCode(pendingSecret, parsed.data.totpCode, { nowMs });
    if (!check.valid || check.matchedStep === null) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'AUTH_MFA_CHALLENGE_FAILED',
        targetType: 'user',
        targetId: auth.user.id,
        outcome: 'deny',
        summary: 'Failed TOTP confirmation code during MFA enrollment.'
      });
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'INVALID_MFA_CODE',
        message: 'Authenticator code did not match. Check device clock and try again.'
      });
      return;
    }

    const recovery = generateRecoveryCodes(8);
    const updatedUser = (await config.repository.updateUser(fullUser.id, cur => ({
      ...cur,
      totpEnabled: true,
      totpSecretEncrypted: cur.totpPendingSecretEncrypted,
      totpPendingSecretEncrypted: null,
      totpLastVerifiedStep: check.matchedStep,
      recoveryCodes: recovery.records,
      updatedAt: nowIso
    })))!;

    await config.repository.revokeSessionById(auth.session.id, nowIso);
    const rotated = createSessionRecordForUser({
      user: updatedUser,
      req,
      config,
      mfaVerifiedAt: nowIso,
      activeOrganizationId: auth.session.activeOrganizationId
    });
    await config.repository.createSession(rotated.session);
    setSessionCookie(req, res, config, rotated.rawToken, rotated.maxAgeSeconds);

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_MFA_ENABLED',
      targetType: 'user',
      targetId: updatedUser.id,
      outcome: 'allow',
      summary: `User "${updatedUser.email}" enabled TOTP MFA and generated 8 hashed recovery codes.`
    });

    res.json({
      ok: true,
      user: toPublicUserSummary(updatedUser, auth.user.roles),
      recoveryCodes: recovery.plaintextCodes,
      csrfToken: rotated.session.csrfToken
    });
  });

  // Authenticated: Disable MFA
  authRouter.post('/mfa/disable', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const parsed = disableMfaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'VALIDATION_ERROR',
        message: 'Current password and authenticator/recovery code are required.'
      });
      return;
    }
    const auth = req.auth!;
    const fullUser = await config.repository.findUserById(auth.user.id);
    if (!fullUser || !fullUser.totpEnabled || !fullUser.totpSecretEncrypted) {
      res.status(409).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'MFA_NOT_ENABLED',
        message: 'MFA is not currently enabled on this account.'
      });
      return;
    }

    const pwOk = await verifyPasswordArgon2id(parsed.data.password, fullUser.passwordHash);
    if (!pwOk) {
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect.'
      });
      return;
    }

    const nowMs = config.now();
    const nowIso = new Date(nowMs).toISOString();
    let mfaOk = false;
    if (parsed.data.totpCode) {
      const secret = decryptSecretAtRest(fullUser.totpSecretEncrypted, config.encryptionKey);
      const check = verifyTotpCode(secret, parsed.data.totpCode, {
        nowMs,
        lastVerifiedStep: fullUser.totpLastVerifiedStep
      });
      mfaOk = check.valid;
    } else if (parsed.data.recoveryCode) {
      mfaOk = consumeRecoveryCode(parsed.data.recoveryCode, fullUser.recoveryCodes, nowIso).matched;
    }

    if (!mfaOk) {
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'INVALID_MFA_CODE',
        message: 'Valid TOTP or recovery code required to disable MFA.'
      });
      return;
    }

    const updatedUser = (await config.repository.updateUser(fullUser.id, cur => ({
      ...cur,
      totpEnabled: false,
      totpSecretEncrypted: null,
      totpPendingSecretEncrypted: null,
      totpLastVerifiedStep: null,
      recoveryCodes: [],
      updatedAt: nowIso
    })))!;

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_MFA_DISABLED',
      targetType: 'user',
      targetId: updatedUser.id,
      outcome: 'info',
      summary: `User "${updatedUser.email}" disabled TOTP MFA.`
    });

    res.json({ ok: true, user: toPublicUserSummary(updatedUser, auth.user.roles) });
  });

  // Authenticated: Change own password
  authRouter.post('/password', authenticatedGate, csrfAndOriginGate, async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'VALIDATION_ERROR',
        message: 'Current and new passwords are required.'
      });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.newPassword);
    if (!strength.ok) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'WEAK_PASSWORD',
        message: strength.reason
      });
      return;
    }

    const auth = req.auth!;
    const fullUser = await config.repository.findUserById(auth.user.id);
    if (!fullUser) {
      res.status(401).json({ ok: false, errorCode: 'UNAUTHENTICATED', message: 'Authentication required.' });
      return;
    }

    const pwOk = await verifyPasswordArgon2id(parsed.data.currentPassword, fullUser.passwordHash);
    if (!pwOk) {
      res.status(401).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect.'
      });
      return;
    }

    const nowIso = new Date(config.now()).toISOString();
    const newHash = await hashPasswordArgon2id(parsed.data.newPassword, config.argon2Params);
    const updatedUser = (await config.repository.updateUser(fullUser.id, cur => ({
      ...cur,
      passwordHash: newHash,
      updatedAt: nowIso
    })))!;

    await config.repository.revokeAllSessionsForUser(fullUser.id, nowIso);
    const rotated = createSessionRecordForUser({
      user: updatedUser,
      req,
      config,
      mfaVerifiedAt: auth.session.mfaVerifiedAt,
      activeOrganizationId: auth.session.activeOrganizationId
    });
    await config.repository.createSession(rotated.session);
    setSessionCookie(req, res, config, rotated.rawToken, rotated.maxAgeSeconds);

    await recordSecurityAudit(config, {
      req,
      eventType: 'AUTH_PASSWORD_CHANGED',
      targetType: 'user',
      targetId: fullUser.id,
      outcome: 'info',
      summary: `User "${fullUser.email}" changed password and rotated all sessions.`
    });

    res.json({ ok: true, csrfToken: rotated.session.csrfToken });
  });

  // ==========================================================================
  // 2. /api/v1/platform Router (Org-Scoped Break-Glass & Multi-Tenant Orgs)
  // ==========================================================================
  const platformRouter = express.Router();
  platformRouter.use(express.json({ limit: '64kb' }));
  platformRouter.use(authenticatedGate);

  // Activate time-bounded, ticketed, MFA-stepped-up break-glass scoped to ONE explicit organization
  platformRouter.post(
    '/break-glass',
    csrfAndOriginGate,
    requirePermission(config, 'platform:break_glass:request'),
    async (req, res) => {
      const parsed = breakGlassSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide ticketRef, reason (8+ chars), ttlMinutes (5-240), and optional organizationId.'
        });
        return;
      }

      const auth = req.auth!;
      const fullUser = await config.repository.findUserById(auth.user.id);
      const nowMs = config.now();
      const nowIso = new Date(nowMs).toISOString();

      const targetOrgRef =
        parsed.data.organizationId ?? auth.activeOrganization?.id ?? CONTROLLED_ORG_ID;
      const targetOrg = await resolveOrganizationRef(config, targetOrgRef);
      if (!targetOrg) {
        res.status(404).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'ORGANIZATION_NOT_FOUND',
          message: 'Target organization for break-glass elevation was not found.'
        });
        return;
      }
      if (targetOrg.status !== 'active') {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'ORGANIZATION_NOT_ACTIVE',
          message: `Cannot grant break-glass access for "${targetOrg.slug}" while status is "${targetOrg.status}".`
        });
        return;
      }

      if (!fullUser?.totpEnabled || !fullUser.totpSecretEncrypted) {
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'MFA_ENROLLMENT_REQUIRED',
          message:
            'Platform Administrators must enroll TOTP MFA before activating break-glass tenant access.'
        });
        return;
      }

      if (!parsed.data.totpCode) {
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'MFA_STEP_UP_REQUIRED',
          message: 'Enter a fresh 6-digit TOTP code to activate break-glass access.'
        });
        return;
      }

      const secret = decryptSecretAtRest(fullUser.totpSecretEncrypted, config.encryptionKey);
      const check = verifyTotpCode(secret, parsed.data.totpCode, {
        nowMs,
        lastVerifiedStep: fullUser.totpLastVerifiedStep
      });
      if (!check.valid || check.matchedStep === null) {
        res.status(401).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'INVALID_MFA_CODE',
          message: 'Invalid or replayed authenticator code for break-glass elevation.'
        });
        return;
      }
      await config.repository.updateUser(fullUser.id, cur => ({
        ...cur,
        totpLastVerifiedStep: check.matchedStep,
        updatedAt: nowIso
      }));

      const grant: BreakGlassGrantRecord = {
        id: crypto.randomUUID(),
        userId: auth.user.id,
        organizationId: targetOrg.id,
        ticketRef: sanitizeUntrustedText(parsed.data.ticketRef, 64),
        reason: sanitizeUntrustedText(parsed.data.reason, 300),
        grantedAt: nowIso,
        expiresAt: new Date(nowMs + parsed.data.ttlMinutes * 60_000).toISOString(),
        revokedAt: null
      };
      await config.repository.createBreakGlassGrant(grant);

      // Align current session's active org target to the explicitly granted organization
      await config.repository.updateSession(auth.session.id, cur => ({
        ...cur,
        activeOrganizationId: targetOrg.id
      }));

      await recordSecurityAudit(config, {
        req,
        organizationId: targetOrg.id,
        eventType: 'PLATFORM_BREAK_GLASS_GRANTED',
        targetType: 'break-glass',
        targetId: grant.id,
        outcome: 'allow',
        summary: `Platform Admin "${auth.user.email}" activated org-scoped break-glass for "${targetOrg.slug}" (${parsed.data.ttlMinutes}m, ticket ${grant.ticketRef}): ${grant.reason}`
      });

      res.status(201).json({
        ok: true,
        grant,
        organization: targetOrg,
        permissions: computeEffectivePermissions(auth.user.roles, grant, nowMs, targetOrg.id)
      });
    }
  );

  platformRouter.delete(
    '/break-glass',
    csrfAndOriginGate,
    requirePermission(config, 'platform:break_glass:request'),
    async (req, res) => {
      const auth = req.auth!;
      const nowIso = new Date(config.now()).toISOString();
      const orgFilter =
        typeof req.query.organizationId === 'string' && isValidUuid(req.query.organizationId)
          ? req.query.organizationId
          : undefined;
      const revoked = await config.repository.revokeBreakGlassForUser(
        auth.user.id,
        nowIso,
        orgFilter
      );
      await recordSecurityAudit(config, {
        req,
        organizationId: orgFilter ?? auth.activeOrganization?.id ?? null,
        eventType: 'PLATFORM_BREAK_GLASS_REVOKED',
        targetType: 'user',
        targetId: auth.user.id,
        outcome: 'info',
        summary: `Platform Admin "${auth.user.email}" revoked ${revoked} active break-glass grant(s).`
      });
      res.json({ ok: true, revokedCount: revoked });
    }
  );

  // PF-02 Platform Organization Management (platform_admin only)
  platformRouter.get('/orgs', requirePermission(config, 'platform:orgs:manage'), async (_req, res) => {
    const orgs = await config.repository.listOrganizations();
    const enriched = await Promise.all(
      orgs.map(async org => {
        const memberships = await config.repository.listMembershipsForOrganization(org.id);
        return {
          ...org,
          memberCount: memberships.length,
          activeMemberCount: memberships.filter(m => m.status === 'active').length
        };
      })
    );
    res.json({ ok: true, organizations: enriched });
  });

  platformRouter.post(
    '/orgs',
    csrfAndOriginGate,
    requirePermission(config, 'platform:orgs:manage'),
    async (req, res) => {
      const parsed = createOrgSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide a valid lowercase slug (3-64 chars) and displayName.'
        });
        return;
      }

      const existing = await config.repository.findOrganizationBySlug(parsed.data.slug);
      if (existing) {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'ORGANIZATION_SLUG_EXISTS',
          message: `An organization with slug "${parsed.data.slug}" already exists.`
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const org: OrganizationRecord = {
        id: crypto.randomUUID(),
        slug: parsed.data.slug.toLowerCase(),
        displayName: sanitizeUntrustedText(parsed.data.displayName, 120),
        status: 'active',
        strictAdjudicatorSod: true,
        storageQuotaBytes: parsed.data.storageQuotaBytes,
        garmentQuota: parsed.data.garmentQuota,
        retentionDays: parsed.data.retentionDays,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      const created = await config.repository.createOrganization(org);

      await recordSecurityAudit(config, {
        req,
        organizationId: created.id,
        eventType: 'ORGANIZATION_CREATED',
        targetType: 'organization',
        targetId: created.id,
        outcome: 'allow',
        summary: `Platform Admin "${req.auth!.user.email}" created organization "${created.slug}" (${created.id}).`
      });

      res.status(201).json({ ok: true, organization: created });
    }
  );

  platformRouter.patch(
    '/orgs/:orgId/status',
    csrfAndOriginGate,
    requirePermission(config, 'platform:orgs:manage'),
    async (req, res) => {
      const parsed = updateOrgStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide a valid lifecycle status and reason.'
        });
        return;
      }

      const targetOrg = await resolveOrganizationRef(config, req.params.orgId);
      if (!targetOrg) {
        res.status(404).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'ORGANIZATION_NOT_FOUND',
          message: 'Organization not found.'
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const updated = await config.repository.updateOrganizationStatus(
        targetOrg.id,
        parsed.data.status,
        nowIso
      );

      if (parsed.data.status !== 'active') {
        // Revoke active break-glass grants targeting this non-active org
        await config.repository.revokeBreakGlassForUser(req.auth!.user.id, nowIso, targetOrg.id);
      }

      await recordSecurityAudit(config, {
        req,
        organizationId: targetOrg.id,
        eventType: 'ORGANIZATION_STATUS_CHANGED',
        targetType: 'organization',
        targetId: targetOrg.id,
        outcome: 'allow',
        summary: `Platform Admin "${req.auth!.user.email}" transitioned "${targetOrg.slug}" from "${targetOrg.status}" to "${parsed.data.status}". Reason: ${sanitizeUntrustedText(parsed.data.reason, 240)}`
      });

      res.json({ ok: true, organization: updated });
    }
  );

  platformRouter.post(
    '/orgs/:orgId/memberships',
    csrfAndOriginGate,
    requirePermission(config, 'platform:orgs:manage'),
    async (req, res) => {
      const parsed = upsertMembershipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide userId and at least one canonical tenant role.'
        });
        return;
      }

      const targetOrg = await resolveOrganizationRef(config, req.params.orgId);
      if (!targetOrg) {
        res.status(404).json({ ok: false, errorCode: 'ORGANIZATION_NOT_FOUND', message: 'Organization not found.' });
        return;
      }

      const targetUser = await config.repository.findUserById(parsed.data.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      const existing = await config.repository.findMembership(targetOrg.id, targetUser.id);
      const nowIso = new Date(config.now()).toISOString();
      const uniqueRoles = Array.from(new Set(parsed.data.roles)) as TenantRoleCode[];

      const membership: OrganizationMembershipRecord = {
        id: existing?.id ?? crypto.randomUUID(),
        organizationId: targetOrg.id,
        userId: targetUser.id,
        status: parsed.data.status,
        roles: uniqueRoles,
        invitedByUserId: existing?.invitedByUserId ?? req.auth!.user.id,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      const saved = await config.repository.upsertMembership(membership);
      await config.repository.revokeAllSessionsForUser(targetUser.id, nowIso);

      await recordSecurityAudit(config, {
        req,
        organizationId: targetOrg.id,
        eventType: 'MEMBERSHIP_UPSERTED',
        targetType: 'membership',
        targetId: saved.id,
        outcome: 'allow',
        summary: `Platform Admin "${req.auth!.user.email}" bound "${targetUser.email}" to "${targetOrg.slug}" (${saved.status}) with roles [${saved.roles.join(', ')}].`
      });

      res.status(existing ? 200 : 201).json({ ok: true, membership: saved });
    }
  );

  platformRouter.patch(
    '/orgs/:orgId/memberships/:userId',
    csrfAndOriginGate,
    requirePermission(config, 'platform:orgs:manage'),
    async (req, res) => {
      const parsed = updateMembershipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide status and/or roles along with a reason.'
        });
        return;
      }

      const targetOrg = await resolveOrganizationRef(config, req.params.orgId);
      if (!targetOrg) {
        res.status(404).json({ ok: false, errorCode: 'ORGANIZATION_NOT_FOUND', message: 'Organization not found.' });
        return;
      }

      const existing = await config.repository.findMembership(targetOrg.id, req.params.userId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Membership not found.' });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const next: OrganizationMembershipRecord = {
        ...existing,
        status: parsed.data.status ?? existing.status,
        roles: parsed.data.roles
          ? (Array.from(new Set(parsed.data.roles)) as TenantRoleCode[])
          : existing.roles,
        updatedAt: nowIso
      };
      const saved = await config.repository.upsertMembership(next);
      await config.repository.revokeAllSessionsForUser(req.params.userId, nowIso);

      await recordSecurityAudit(config, {
        req,
        organizationId: targetOrg.id,
        eventType: 'MEMBERSHIP_UPDATED',
        targetType: 'membership',
        targetId: saved.id,
        outcome: 'allow',
        summary: `Updated membership for user ${req.params.userId} in "${targetOrg.slug}": status=${saved.status}, roles=[${saved.roles.join(', ')}]. Reason: ${sanitizeUntrustedText(parsed.data.reason, 240)}`
      });

      res.json({ ok: true, membership: saved });
    }
  );

  // ==========================================================================
  // 3. /api/v1/admin Router (Org-Scoped User, Membership, Role & Audit Admin)
  // ==========================================================================
  const adminUsersRouter = express.Router();
  adminUsersRouter.use(express.json({ limit: '64kb' }));
  adminUsersRouter.use(authenticatedGate);

  // List users strictly scoped to the caller's active organization
  adminUsersRouter.get('/users', async (req, res) => {
    const auth = req.auth!;
    const roles = auth.user.roles;
    const isPlatformAdmin = auth.user.isPlatformAdmin;
    const canManage =
      isPlatformAdmin ||
      roles.includes('org_admin') ||
      roles.includes('read_only_auditor');
    const isDatasetAdmin = roles.includes('dataset_admin');

    if (!canManage && !isDatasetAdmin) {
      await recordSecurityAudit(config, {
        req,
        eventType: 'AUTHZ_PERMISSION_DENIED',
        targetType: 'admin-users',
        targetId: 'list',
        outcome: 'deny',
        summary: `User "${auth.user.email}" denied user directory listing.`
      });
      res.status(403).json({
        ok: false,
        apiVersion: 'v1',
        errorCode: 'FORBIDDEN',
        message: 'Insufficient role to view user accounts.'
      });
      return;
    }

    const activeOrgId = auth.activeOrganization?.id ?? null;
    const allUsers = await config.repository.listUsers();

    // Platform Admin inspecting platform-wide directory explicitly
    if (isPlatformAdmin && req.query.scope === 'platform') {
      res.json({
        ok: true,
        organizationId: activeOrgId,
        users: allUsers.map(u => toPublicUserSummary(u))
      });
      return;
    }

    if (!activeOrgId) {
      res.json({ ok: true, organizationId: null, users: [] });
      return;
    }

    const orgMemberships = await config.repository.listMembershipsForOrganization(activeOrgId);
    const membershipByUserId = new Map(orgMemberships.map(m => [m.userId, m]));

    const orgUsers = allUsers
      .map(u => {
        const membership = membershipByUserId.get(u.id) ?? null;
        // Tenant roles ALWAYS come from this org's membership; platform_admins are shown only to platform_admins
        if (!membership) {
          if (isPlatformAdmin && u.isPlatformAdmin) {
            return {
              ...toPublicUserSummary(u, ['platform_admin']),
              membershipStatus: null as string | null,
              organizationId: activeOrgId
            };
          }
          return null;
        }
        const effective = composeEffectiveRoles(u.isPlatformAdmin, membership.roles);
        return {
          ...toPublicUserSummary(u, effective),
          membershipStatus: membership.status,
          organizationId: activeOrgId
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const visible = canManage
      ? orgUsers
      : orgUsers.filter(
          u =>
            u.status === 'active' &&
            u.membershipStatus === 'active' &&
            (u.roles.includes('reviewer_a') ||
              u.roles.includes('reviewer_b') ||
              u.roles.includes('adjudicator'))
        );

    res.json({ ok: true, organizationId: activeOrgId, users: visible });
  });

  // Create user account + explicit tenant membership in target organization
  adminUsersRouter.post(
    '/users',
    csrfAndOriginGate,
    requirePermission(config, 'org:members:manage'),
    async (req, res) => {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message:
            'Provide email, displayName, strong password (12+ chars), and at least one canonical role.'
        });
        return;
      }

      const strength = validatePasswordStrength(parsed.data.password);
      if (!strength.ok) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'WEAK_PASSWORD',
          message: strength.reason
        });
        return;
      }

      const auth = req.auth!;
      // Determine target organization strictly without allowing org_admin cross-tenant spoofing
      let targetOrg: OrganizationRecord | null = auth.activeOrganization;
      if (parsed.data.organizationId) {
        const requestedOrg = await resolveOrganizationRef(config, parsed.data.organizationId);
        if (!auth.user.isPlatformAdmin) {
          if (!requestedOrg || requestedOrg.id !== auth.activeOrganization?.id) {
            await recordSecurityAudit(config, {
              req,
              eventType: 'CROSS_TENANT_ACCESS_DENIED',
              targetType: 'organization',
              targetId: sanitizeUntrustedText(parsed.data.organizationId, 80),
              outcome: 'deny',
              summary: `Org Admin "${auth.user.email}" attempted to create a member in another organization.`
            });
            res.status(403).json({
              ok: false,
              apiVersion: 'v1',
              errorCode: 'TENANT_CONTEXT_DENIED',
              message: 'Organization Administrators may only create members inside their active organization.'
            });
            return;
          }
        } else {
          if (!requestedOrg) {
            res.status(404).json({
              ok: false,
              apiVersion: 'v1',
              errorCode: 'ORGANIZATION_NOT_FOUND',
              message: 'Target organization not found.'
            });
            return;
          }
          targetOrg = requestedOrg;
        }
      }

      const uniqueRoles = Array.from(new Set(parsed.data.roles)) as CanonicalRole[];
      const tenantRoles = extractTenantRoles(uniqueRoles);
      const wantsPlatformAdmin = uniqueRoles.includes('platform_admin');

      if (tenantRoles.length > 0 && !targetOrg) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'NO_ACTIVE_ORGANIZATION',
          message: 'An active organization is required to assign tenant roles.'
        });
        return;
      }

      const allUsers = await config.repository.listUsers();
      const roleCheck = validateRoleAssignmentChange({
        actorUserId: auth.user.id,
        actorRoles: auth.user.roles,
        targetUser: null,
        desiredRoles: uniqueRoles,
        allUsers
      });

      if (!roleCheck.ok) {
        await recordSecurityAudit(config, {
          req,
          organizationId: targetOrg?.id ?? null,
          eventType: 'AUTHZ_ROLE_ASSIGNMENT_DENIED',
          targetType: 'user',
          targetId: normalizeEmail(parsed.data.email),
          outcome: 'deny',
          summary: roleCheck.message ?? 'Role assignment denied.'
        });
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: roleCheck.errorCode ?? 'FORBIDDEN',
          message: roleCheck.message
        });
        return;
      }

      const normalized = normalizeEmail(parsed.data.email);
      if (await config.repository.findUserByNormalizedEmail(normalized)) {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'EMAIL_ALREADY_EXISTS',
          message: 'An account with this normalized email already exists.'
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const passwordHash = await hashPasswordArgon2id(parsed.data.password, config.argon2Params);
      const user: UserAccountRecord = {
        id: crypto.randomUUID(),
        email: normalized,
        normalizedEmail: normalized,
        displayName: sanitizeUntrustedText(parsed.data.displayName, 80),
        status: 'active',
        isPlatformAdmin: wantsPlatformAdmin,
        roles: uniqueRoles,
        passwordHash,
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
        createdByUserId: auth.user.id,
        lastLoginAt: null
      };

      const created = await config.repository.createUser(user);
      let createdMembership: OrganizationMembershipRecord | null = null;

      if (tenantRoles.length > 0 && targetOrg) {
        createdMembership = await config.repository.upsertMembership({
          id: crypto.randomUUID(),
          organizationId: targetOrg.id,
          userId: created.id,
          status: 'active',
          roles: tenantRoles,
          invitedByUserId: auth.user.id,
          createdAt: nowIso,
          updatedAt: nowIso
        });
      }

      await recordSecurityAudit(config, {
        req,
        organizationId: targetOrg?.id ?? null,
        eventType: 'MEMBER_CREATED',
        targetType: 'user',
        targetId: created.id,
        outcome: 'allow',
        summary: `Admin "${auth.user.email}" created account "${created.email}" in "${targetOrg?.slug ?? 'platform'}" with roles [${uniqueRoles.join(', ')}].`
      });

      res.status(201).json({
        ok: true,
        user: {
          ...toPublicUserSummary(created, uniqueRoles),
          membershipStatus: createdMembership?.status ?? null,
          organizationId: targetOrg?.id ?? null
        },
        membership: createdMembership
      });
    }
  );

  // Update roles (org-scoped for org_admin; platform_admin may also adjust platform_admin flag)
  adminUsersRouter.patch(
    '/users/:userId/roles',
    csrfAndOriginGate,
    requirePermission(config, 'org:roles:assign'),
    async (req, res) => {
      const parsed = updateUserRolesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide at least one canonical role and a reason.'
        });
        return;
      }

      const auth = req.auth!;
      const activeOrgId = auth.activeOrganization?.id ?? null;
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      // Org boundary check: org_admin may ONLY modify members of their active organization
      const targetMembership = activeOrgId
        ? await config.repository.findMembership(activeOrgId, targetUser.id)
        : null;
      if (!auth.user.isPlatformAdmin && !targetMembership) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      const currentEffectiveRoles = composeEffectiveRoles(
        targetUser.isPlatformAdmin,
        targetMembership?.roles ?? []
      );
      const targetWithOrgRoles: UserAccountRecord = {
        ...targetUser,
        roles: currentEffectiveRoles
      };

      const uniqueRoles = Array.from(new Set(parsed.data.roles)) as CanonicalRole[];
      const allUsers = await config.repository.listUsers();
      const orgMemberships = activeOrgId
        ? await config.repository.listMembershipsForOrganization(activeOrgId)
        : [];
      const membershipMap = new Map(orgMemberships.map(m => [m.userId, m]));
      const scopedAllUsers = allUsers.map(u => ({
        ...u,
        roles: composeEffectiveRoles(u.isPlatformAdmin, membershipMap.get(u.id)?.roles ?? [])
      }));

      const roleCheck = validateRoleAssignmentChange({
        actorUserId: auth.user.id,
        actorRoles: auth.user.roles,
        targetUser: targetWithOrgRoles,
        desiredRoles: uniqueRoles,
        allUsers: scopedAllUsers
      });

      if (!roleCheck.ok) {
        await recordSecurityAudit(config, {
          req,
          eventType: 'AUTHZ_ROLE_ASSIGNMENT_DENIED',
          targetType: 'user',
          targetId: targetUser.id,
          outcome: 'deny',
          summary: roleCheck.message ?? 'Role modification denied.'
        });
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: roleCheck.errorCode ?? 'FORBIDDEN',
          message: roleCheck.message
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const previousRoles = [...currentEffectiveRoles];
      const nextPlatformAdmin = uniqueRoles.includes('platform_admin');
      const nextTenantRoles = extractTenantRoles(uniqueRoles);

      const updated = (await config.repository.updateUser(targetUser.id, cur => ({
        ...cur,
        isPlatformAdmin: auth.user.isPlatformAdmin ? nextPlatformAdmin : cur.isPlatformAdmin,
        roles: uniqueRoles,
        updatedAt: nowIso
      })))!;

      if (activeOrgId && nextTenantRoles.length > 0) {
        await config.repository.upsertMembership({
          id: targetMembership?.id ?? crypto.randomUUID(),
          organizationId: activeOrgId,
          userId: targetUser.id,
          status: targetMembership?.status ?? 'active',
          roles: nextTenantRoles,
          invitedByUserId: targetMembership?.invitedByUserId ?? auth.user.id,
          createdAt: targetMembership?.createdAt ?? nowIso,
          updatedAt: nowIso
        });
      }

      const revokedCount = await config.repository.revokeAllSessionsForUser(targetUser.id, nowIso);
      if (targetUser.id === auth.user.id) {
        const rotated = createSessionRecordForUser({
          user: updated,
          req,
          config,
          mfaVerifiedAt: auth.session.mfaVerifiedAt,
          activeOrganizationId: auth.session.activeOrganizationId
        });
        await config.repository.createSession(rotated.session);
        setSessionCookie(req, res, config, rotated.rawToken, rotated.maxAgeSeconds);
      }

      await recordSecurityAudit(config, {
        req,
        eventType: 'ROLE_ASSIGNED',
        targetType: 'user',
        targetId: targetUser.id,
        outcome: 'allow',
        summary: `Admin "${auth.user.email}" updated roles for "${targetUser.email}" from [${previousRoles.join(', ')}] to [${uniqueRoles.join(', ')}] (revoked ${revokedCount} session(s)). Reason: ${sanitizeUntrustedText(parsed.data.reason, 240)}`
      });

      res.json({
        ok: true,
        user: toPublicUserSummary(updated, uniqueRoles),
        revokedSessions: revokedCount
      });
    }
  );

  // Update membership status within active organization (suspend/activate/remove membership)
  adminUsersRouter.patch(
    '/users/:userId/membership-status',
    csrfAndOriginGate,
    requirePermission(config, 'org:members:manage'),
    async (req, res) => {
      const parsed = updateMembershipStatusBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide a valid membership status and reason.'
        });
        return;
      }

      const auth = req.auth!;
      const activeOrgId = auth.activeOrganization?.id;
      if (!activeOrgId) {
        res.status(403).json({ ok: false, errorCode: 'NO_ACTIVE_ORGANIZATION', message: 'Active organization required.' });
        return;
      }

      const existing = await config.repository.findMembership(activeOrgId, req.params.userId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'Organization membership not found.' });
        return;
      }

      if (req.params.userId === auth.user.id && parsed.data.status !== 'active') {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'SELF_DISABLE_BLOCKED',
          message: 'You cannot suspend or remove your own active membership.'
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const updated = await config.repository.updateMembershipStatus(
        activeOrgId,
        req.params.userId,
        parsed.data.status,
        nowIso
      );

      let revokedSessions = 0;
      if (parsed.data.status !== 'active') {
        revokedSessions = await config.repository.revokeAllSessionsForUser(req.params.userId, nowIso);
      }

      await recordSecurityAudit(config, {
        req,
        organizationId: activeOrgId,
        eventType: 'MEMBERSHIP_STATUS_CHANGED',
        targetType: 'membership',
        targetId: existing.id,
        outcome: 'allow',
        summary: `Admin "${auth.user.email}" set membership status of user ${req.params.userId} to "${parsed.data.status}" (revoked ${revokedSessions} session(s)). Reason: ${sanitizeUntrustedText(parsed.data.reason, 240)}`
      });

      res.json({ ok: true, membership: updated, revokedSessions });
    }
  );

  // Enable or disable user account (org-scoped check for org_admin)
  adminUsersRouter.patch(
    '/users/:userId/status',
    csrfAndOriginGate,
    requirePermission(config, 'org:members:manage'),
    async (req, res) => {
      const parsed = updateUserStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide status ("active" | "disabled") and a reason.'
        });
        return;
      }

      const auth = req.auth!;
      const activeOrgId = auth.activeOrganization?.id ?? null;
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      const targetMembership = activeOrgId
        ? await config.repository.findMembership(activeOrgId, targetUser.id)
        : null;
      if (!auth.user.isPlatformAdmin && !targetMembership) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      if (targetUser.id === auth.user.id && parsed.data.status === 'disabled') {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'SELF_DISABLE_BLOCKED',
          message: 'You cannot disable your own active administrator account.'
        });
        return;
      }

      if (!auth.user.isPlatformAdmin && targetUser.isPlatformAdmin) {
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'FORBIDDEN',
          message: 'Organization Administrators cannot modify Platform Administrator accounts.'
        });
        return;
      }

      if (parsed.data.status === 'disabled' && targetUser.status === 'active') {
        const allUsers = await config.repository.listUsers();
        if (
          targetUser.isPlatformAdmin &&
          allUsers.filter(u => u.status === 'active' && u.isPlatformAdmin).length <= 1
        ) {
          res.status(409).json({
            ok: false,
            apiVersion: 'v1',
            errorCode: 'LAST_ADMIN_PROTECTED',
            message: 'Cannot disable the sole active Platform Administrator.'
          });
          return;
        }
        if (activeOrgId && targetMembership?.roles.includes('org_admin')) {
          const orgMemberships = await config.repository.listMembershipsForOrganization(activeOrgId);
          const activeUserIds = new Set(allUsers.filter(u => u.status === 'active').map(u => u.id));
          const activeOrgAdmins = orgMemberships.filter(
            m => m.status === 'active' && m.roles.includes('org_admin') && activeUserIds.has(m.userId)
          );
          if (activeOrgAdmins.length <= 1) {
            res.status(409).json({
              ok: false,
              apiVersion: 'v1',
              errorCode: 'LAST_ADMIN_PROTECTED',
              message: 'Cannot disable the sole active Organization Administrator.'
            });
            return;
          }
        }
      }

      const nowIso = new Date(config.now()).toISOString();
      const updated = (await config.repository.updateUser(targetUser.id, cur => ({
        ...cur,
        status: parsed.data.status,
        failedLoginCount: parsed.data.status === 'active' ? 0 : cur.failedLoginCount,
        lockedUntil: parsed.data.status === 'active' ? null : cur.lockedUntil,
        updatedAt: nowIso
      })))!;

      let revokedSessions = 0;
      if (parsed.data.status === 'disabled') {
        revokedSessions = await config.repository.revokeAllSessionsForUser(targetUser.id, nowIso);
        await config.repository.revokeBreakGlassForUser(targetUser.id, nowIso);
      }

      await recordSecurityAudit(config, {
        req,
        eventType: parsed.data.status === 'disabled' ? 'MEMBER_SUSPENDED' : 'MEMBER_ACTIVATED',
        targetType: 'user',
        targetId: targetUser.id,
        outcome: 'allow',
        summary: `Admin "${auth.user.email}" set "${targetUser.email}" status to "${parsed.data.status}" (revoked ${revokedSessions} session(s)). Reason: ${sanitizeUntrustedText(parsed.data.reason, 240)}`
      });

      res.json({ ok: true, user: toPublicUserSummary(updated), revokedSessions });
    }
  );

  // Admin or self session revocation
  adminUsersRouter.post(
    '/users/:userId/revoke-sessions',
    csrfAndOriginGate,
    requirePermission(config, 'org:sessions:revoke', {
      resolveTargetUserId: req => req.params.userId
    }),
    async (req, res) => {
      const auth = req.auth!;
      const activeOrgId = auth.activeOrganization?.id ?? null;
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      if (targetUser.id !== auth.user.id && !auth.user.isPlatformAdmin) {
        const targetMembership = activeOrgId
          ? await config.repository.findMembership(activeOrgId, targetUser.id)
          : null;
        if (!targetMembership) {
          res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
          return;
        }
        if (targetUser.isPlatformAdmin) {
          res.status(403).json({
            ok: false,
            apiVersion: 'v1',
            errorCode: 'FORBIDDEN',
            message: 'Cannot revoke sessions of a Platform Administrator.'
          });
          return;
        }
      }

      const nowIso = new Date(config.now()).toISOString();
      const revokedCount = await config.repository.revokeAllSessionsForUser(targetUser.id, nowIso);
      if (targetUser.id === auth.user.id) {
        clearSessionCookies(req, res, config);
      }
      await recordSecurityAudit(config, {
        req,
        eventType: 'AUTH_SESSION_REVOKED',
        targetType: 'user',
        targetId: targetUser.id,
        outcome: 'allow',
        summary: `Actor "${auth.user.email}" revoked ${revokedCount} active session(s) for "${targetUser.email}".`
      });
      res.json({ ok: true, revokedCount });
    }
  );

  // OIDC-ready external identity mapping
  adminUsersRouter.post(
    '/users/:userId/oidc-identities',
    csrfAndOriginGate,
    requirePermission(config, 'org:members:manage'),
    async (req, res) => {
      const parsed = linkOidcSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'VALIDATION_ERROR',
          message: 'Provide provider and subject identifiers.'
        });
        return;
      }

      const auth = req.auth!;
      const activeOrgId = auth.activeOrganization?.id ?? null;
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      if (!auth.user.isPlatformAdmin) {
        const targetMembership = activeOrgId
          ? await config.repository.findMembership(activeOrgId, targetUser.id)
          : null;
        if (!targetMembership) {
          res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
          return;
        }
      }

      const provider = sanitizeUntrustedText(parsed.data.provider, 64).toLowerCase();
      const subject = sanitizeUntrustedText(parsed.data.subject, 180);
      if (targetUser.oidcIdentities.some(id => id.provider === provider && id.subject === subject)) {
        res.status(409).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'OIDC_IDENTITY_EXISTS',
          message: 'This OIDC provider/subject mapping is already linked.'
        });
        return;
      }

      const nowIso = new Date(config.now()).toISOString();
      const mapping: OidcIdentityMapping = {
        id: crypto.randomUUID(),
        provider,
        subject,
        emailVerified: parsed.data.emailVerified,
        providerConfigured: false,
        status: 'schema-ready-provider-not-configured',
        linkedAt: nowIso,
        linkedByUserId: auth.user.id
      };

      const updated = (await config.repository.updateUser(targetUser.id, cur => ({
        ...cur,
        oidcIdentities: [...cur.oidcIdentities, mapping],
        updatedAt: nowIso
      })))!;

      await recordSecurityAudit(config, {
        req,
        eventType: 'OIDC_IDENTITY_LINKED',
        targetType: 'user',
        targetId: targetUser.id,
        outcome: 'allow',
        summary: `Linked schema-ready OIDC mapping (${provider}) for "${targetUser.email}" (external IdP not configured).`
      });

      res.status(201).json({
        ok: true,
        mapping,
        user: toPublicUserSummary(updated),
        notice: 'OIDC identity mapping stored in schema-ready form; external OIDC federation is not configured.'
      });
    }
  );

  // Read-only security audit events (strictly org-scoped for non-platform users)
  adminUsersRouter.get(
    '/audit-events',
    requirePermission(config, 'audit:org:read'),
    async (req, res) => {
      const auth = req.auth!;
      const limitRaw = Number(req.query.limit ?? 100);
      const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 100;

      const includePlatform =
        auth.user.isPlatformAdmin && req.query.scope === 'platform';

      const events = await config.repository.listAuditEvents({
        organizationId: includePlatform ? null : (auth.activeOrganization?.id ?? null),
        includePlatform: auth.user.isPlatformAdmin,
        limit
      });
      res.json({ ok: true, organizationId: auth.activeOrganization?.id ?? null, events });
    }
  );

  return { authRouter, adminUsersRouter, platformRouter };
}
