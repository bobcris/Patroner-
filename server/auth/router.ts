/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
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
  type AuthRuntimeConfig
} from './middleware';
import { computeEffectivePermissions, validateRoleAssignmentChange } from './rbac';
import {
  CANONICAL_ROLES,
  toPublicUserSummary,
  type BreakGlassGrantRecord,
  type CanonicalRole,
  type OidcIdentityMapping,
  type PublicSessionSummary,
  type UserAccountRecord
} from './types';

const MAX_CONSECUTIVE_FAILED_LOGINS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const MAX_BREAK_GLASS_TTL_MINUTES = 240; // 4 hours

const roleSchema = z.enum(CANONICAL_ROLES);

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
  ticketRef: z.string().trim().min(2).max(64),
  reason: z.string().trim().min(8).max(300),
  ttlMinutes: z.number().int().min(5).max(MAX_BREAK_GLASS_TTL_MINUTES).default(60),
  totpCode: z.string().trim().max(16).optional()
});

const createUserSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(12).max(128),
  roles: z.array(roleSchema).min(1).max(7)
});

const updateUserRolesSchema = z.object({
  roles: z.array(roleSchema).min(1).max(7),
  reason: z.string().trim().min(3).max(240)
});

const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'disabled']),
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

export interface AuthRoutersBundle {
  readonly authRouter: Router;
  readonly adminUsersRouter: Router;
  readonly platformRouter: Router;
}

export function createAuthRouters(config: AuthRuntimeConfig): AuthRoutersBundle {
  // Precompute a dummy Argon2id hash lazily so missing/disabled accounts perform
  // equivalent Argon2id verification work (anti-enumeration timing defense).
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

  // Dedicated tight brute-force rate limit for login/bootstrap endpoints
  const loginRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: config.mode === 'test' ? 200 : 20,
    now: config.now
  });

  const authenticatedGate = requireAuth(config);
  const originOnlyGate = createCsrfOriginMiddleware(config, { requireCsrfToken: false });
  const csrfAndOriginGate = createCsrfOriginMiddleware(config, { requireCsrfToken: true });

  // ==========================================================================
  // 1. /api/v1/auth Router
  // ==========================================================================
  const authRouter = express.Router();
  authRouter.use(express.json({ limit: '64kb' }));

  // Handle malformed JSON cleanly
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
    const userCount = await config.repository.countUsers();
    res.json({
      ok: true,
      bootstrapRequired: userCount === 0,
      embeddedPreviewMode: config.embeddedPreviewMode,
      identityAdapterMode: config.repository.adapterMode,
      oidcProviderConfigured: false,
      securityPosture: {
        authenticationImplemented: true,
        serverEnforcedRbac: true,
        tenantIsolationImplemented: false,
        productionReady: false,
        certified: false
      }
    });
  });

  // Public one-time atomic first-run Platform Admin bootstrap (locks permanently after 1st user)
  authRouter.post('/bootstrap', loginRateLimit.middleware, originOnlyGate, async (req, res) => {
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        apiVersion: 'v1',
        requestId: res.locals.requestId ?? generateRequestId(),
        errorCode: 'VALIDATION_ERROR',
        message: 'Provide a valid email, display name, and strong password (12+ chars with upper, lower, number).'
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

    const nowIso = new Date(config.now()).toISOString();
    const passwordHash = await hashPasswordArgon2id(parsed.data.password, config.argon2Params);
    const normalized = normalizeEmail(parsed.data.email);
    const adminUser: UserAccountRecord = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email: normalized,
      normalizedEmail: normalized,
      displayName: sanitizeUntrustedText(parsed.data.displayName, 80),
      status: 'active',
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
      mfaVerifiedAt: null
    });
    await config.repository.createSession(session);
    setSessionCookie(req, res, config, rawToken, maxAgeSeconds);

    await recordSecurityAudit(config, {
      req,
      actorUserId: claim.user.id,
      actorEmail: claim.user.email,
      eventType: 'PLATFORM_BOOTSTRAP_CLAIMED',
      targetType: 'user',
      targetId: claim.user.id,
      outcome: 'allow',
      summary: `Initial platform_admin account "${claim.user.email}" claimed via one-time bootstrap.`
    });

    res.status(201).json({
      ok: true,
      user: toPublicUserSummary(claim.user),
      permissions: computeEffectivePermissions(claim.user.roles, null, config.now()),
      csrfToken: session.csrfToken,
      session: {
        id: session.id,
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

    // Safe generic failure message prevents account enumeration
    const failGeneric = async (auditSummary: string, userId: string | null = null) => {
      await recordSecurityAudit(config, {
        req,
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

    // Rotate any prior cookie session to prevent session fixation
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

    const { rawToken, session, maxAgeSeconds } = createSessionRecordForUser({
      user: refreshedUser,
      req,
      config,
      mfaVerifiedAt
    });
    await config.repository.createSession(session);
    setSessionCookie(req, res, config, rawToken, maxAgeSeconds);

    const activeBreakGlass = refreshedUser.roles.includes('platform_admin')
      ? await config.repository.findActiveBreakGlassForUser(refreshedUser.id, nowIso)
      : null;

    await recordSecurityAudit(config, {
      req,
      actorUserId: refreshedUser.id,
      actorEmail: refreshedUser.email,
      eventType: 'AUTH_LOGIN_SUCCEEDED',
      targetType: 'session',
      targetId: session.id,
      outcome: 'allow',
      summary: `Authenticated "${refreshedUser.email}" (MFA verified: ${Boolean(mfaVerifiedAt)}).`
    });

    res.json({
      ok: true,
      user: toPublicUserSummary(refreshedUser),
      permissions: computeEffectivePermissions(refreshedUser.roles, activeBreakGlass, nowMs),
      csrfToken: session.csrfToken,
      activeBreakGlass,
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
        idleExpiresAt: session.idleExpiresAt,
        mfaVerified: Boolean(session.mfaVerifiedAt)
      }
    });
  });

  // Authenticated: Inspect active session & effective server permissions
  authRouter.get('/me', authenticatedGate, (req, res) => {
    const auth = req.auth!;
    res.json({
      ok: true,
      user: auth.user,
      permissions: auth.permissions,
      csrfToken: auth.session.csrfToken,
      activeBreakGlass: auth.activeBreakGlass,
      session: {
        id: auth.session.id,
        createdAt: auth.session.createdAt,
        lastSeenAt: auth.session.lastSeenAt,
        expiresAt: auth.session.expiresAt,
        idleExpiresAt: auth.session.idleExpiresAt,
        mfaVerified: Boolean(auth.session.mfaVerifiedAt)
      },
      securityPosture: {
        authenticationImplemented: true,
        serverEnforcedRbac: true,
        tenantIsolationImplemented: false,
        oidcProviderConfigured: false,
        identityAdapterMode: config.repository.adapterMode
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

  // Authenticated: Start TOTP MFA enrollment (stores encrypted pending secret; never logs secret)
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

  // Authenticated: Confirm TOTP MFA enrollment -> returns 8 one-time recovery codes ONCE & rotates session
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

    // Rotate session on security elevation
    await config.repository.revokeSessionById(auth.session.id, nowIso);
    const rotated = createSessionRecordForUser({
      user: updatedUser,
      req,
      config,
      mfaVerifiedAt: nowIso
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
      user: toPublicUserSummary(updatedUser),
      recoveryCodes: recovery.plaintextCodes,
      csrfToken: rotated.session.csrfToken
    });
  });

  // Authenticated: Disable MFA (requires password + valid TOTP or recovery code)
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

    res.json({ ok: true, user: toPublicUserSummary(updatedUser) });
  });

  // Authenticated: Change own password (rehashes with Argon2id, revokes all other sessions, rotates current)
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

    // Revoke ALL existing sessions and issue a fresh rotated session
    await config.repository.revokeAllSessionsForUser(fullUser.id, nowIso);
    const rotated = createSessionRecordForUser({
      user: updatedUser,
      req,
      config,
      mfaVerifiedAt: auth.session.mfaVerifiedAt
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
  // 2. /api/v1/platform Router (Break-Glass & Deferred PF-02 Multi-Tenant Orgs)
  // ==========================================================================
  const platformRouter = express.Router();
  platformRouter.use(express.json({ limit: '64kb' }));
  platformRouter.use(authenticatedGate);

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
          message: 'Provide ticketRef, reason (8+ chars), and ttlMinutes (5-240).'
        });
        return;
      }

      const auth = req.auth!;
      const fullUser = await config.repository.findUserById(auth.user.id);
      const nowMs = config.now();
      const nowIso = new Date(nowMs).toISOString();

      // Platform Admin break-glass strictly requires TOTP MFA enrollment + fresh step-up verification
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
        id: `bg_${crypto.randomBytes(6).toString('hex')}`,
        userId: auth.user.id,
        ticketRef: sanitizeUntrustedText(parsed.data.ticketRef, 64),
        reason: sanitizeUntrustedText(parsed.data.reason, 300),
        grantedAt: nowIso,
        expiresAt: new Date(nowMs + parsed.data.ttlMinutes * 60_000).toISOString(),
        revokedAt: null
      };
      await config.repository.createBreakGlassGrant(grant);

      await recordSecurityAudit(config, {
        req,
        eventType: 'PLATFORM_BREAK_GLASS_GRANTED',
        targetType: 'break-glass',
        targetId: grant.id,
        outcome: 'allow',
        summary: `Platform Admin "${auth.user.email}" activated break-glass (${parsed.data.ttlMinutes}m, ticket ${grant.ticketRef}): ${grant.reason}`
      });

      res.status(201).json({
        ok: true,
        grant,
        permissions: computeEffectivePermissions(auth.user.roles, grant, nowMs)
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
      const revoked = await config.repository.revokeBreakGlassForUser(auth.user.id, nowIso);
      await recordSecurityAudit(config, {
        req,
        eventType: 'PLATFORM_BREAK_GLASS_REVOKED',
        targetType: 'user',
        targetId: auth.user.id,
        outcome: 'info',
        summary: `Platform Admin "${auth.user.email}" revoked ${revoked} active break-glass grant(s).`
      });
      res.json({ ok: true, revokedCount: revoked });
    }
  );

  // PF-02 Multi-tenant organization management boundary: fail-closed with explicit PF-02 notice
  const sendDeferredOrgs = (_req: Request, res: Response) => {
    res.status(501).json({
      ok: false,
      apiVersion: 'v1',
      errorCode: 'DEFERRED_TO_PF02',
      message:
        'Multi-tenant organization provisioning requires PF-02 tenant isolation and PF-04 PostgreSQL persistence. Single controlled deployment active in PF-01.'
    });
  };
  platformRouter.get('/orgs', requirePermission(config, 'platform:orgs:manage'), sendDeferredOrgs);
  platformRouter.post(
    '/orgs',
    csrfAndOriginGate,
    requirePermission(config, 'platform:orgs:manage'),
    sendDeferredOrgs
  );

  // ==========================================================================
  // 3. /api/v1/admin Router (User, Role, Session & Security Audit Management)
  // ==========================================================================
  const adminUsersRouter = express.Router();
  adminUsersRouter.use(express.json({ limit: '64kb' }));
  adminUsersRouter.use(authenticatedGate);

  // List users:
  // - Full user directory for platform_admin, org_admin, read_only_auditor
  // - Reviewer directory (`?scope=reviewers`) also readable by dataset_admin for authenticated review assignment
  adminUsersRouter.get('/users', async (req, res) => {
    const auth = req.auth!;
    const roles = auth.user.roles;
    const canManage =
      roles.includes('platform_admin') ||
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

    const allUsers = await config.repository.listUsers();
    const visible = canManage
      ? allUsers.map(toPublicUserSummary)
      : allUsers
          .filter(
            u =>
              u.status === 'active' &&
              (u.roles.includes('reviewer_a') ||
                u.roles.includes('reviewer_b') ||
                u.roles.includes('adjudicator'))
          )
          .map(toPublicUserSummary);

    res.json({ ok: true, users: visible });
  });

  // Create user account (authorized administrative process only)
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
          message: 'Provide email, displayName, strong password (12+ chars), and at least one canonical role.'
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
      const uniqueRoles = Array.from(new Set(parsed.data.roles)) as CanonicalRole[];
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
        id: `usr_${crypto.randomBytes(8).toString('hex')}`,
        email: normalized,
        normalizedEmail: normalized,
        displayName: sanitizeUntrustedText(parsed.data.displayName, 80),
        status: 'active',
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
      await recordSecurityAudit(config, {
        req,
        eventType: 'MEMBER_CREATED',
        targetType: 'user',
        targetId: created.id,
        outcome: 'allow',
        summary: `Admin "${auth.user.email}" created account "${created.email}" with roles [${created.roles.join(', ')}].`
      });

      res.status(201).json({ ok: true, user: toPublicUserSummary(created) });
    }
  );

  // Update roles (enforces role assignment authority, anti-self-escalation, session invalidation)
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
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }

      const uniqueRoles = Array.from(new Set(parsed.data.roles)) as CanonicalRole[];
      const allUsers = await config.repository.listUsers();
      const roleCheck = validateRoleAssignmentChange({
        actorUserId: auth.user.id,
        actorRoles: auth.user.roles,
        targetUser,
        desiredRoles: uniqueRoles,
        allUsers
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
      const previousRoles = [...targetUser.roles];
      const updated = (await config.repository.updateUser(targetUser.id, cur => ({
        ...cur,
        roles: uniqueRoles,
        updatedAt: nowIso
      })))!;

      // Rotate/invalidate target user's sessions on privilege change
      const revokedCount = await config.repository.revokeAllSessionsForUser(targetUser.id, nowIso);
      if (targetUser.id === auth.user.id) {
        const rotated = createSessionRecordForUser({
          user: updated,
          req,
          config,
          mfaVerifiedAt: auth.session.mfaVerifiedAt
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

      res.json({ ok: true, user: toPublicUserSummary(updated), revokedSessions: revokedCount });
    }
  );

  // Enable or disable user account (immediately invalidates all active sessions on disable)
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
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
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

      if (
        !auth.user.roles.includes('platform_admin') &&
        targetUser.roles.includes('platform_admin')
      ) {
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
          targetUser.roles.includes('platform_admin') &&
          allUsers.filter(u => u.status === 'active' && u.roles.includes('platform_admin')).length <= 1
        ) {
          res.status(409).json({
            ok: false,
            apiVersion: 'v1',
            errorCode: 'LAST_ADMIN_PROTECTED',
            message: 'Cannot disable the sole active Platform Administrator.'
          });
          return;
        }
        if (
          targetUser.roles.includes('org_admin') &&
          allUsers.filter(u => u.status === 'active' && u.roles.includes('org_admin')).length <= 1
        ) {
          res.status(409).json({
            ok: false,
            apiVersion: 'v1',
            errorCode: 'LAST_ADMIN_PROTECTED',
            message: 'Cannot disable the sole active Organization Administrator.'
          });
          return;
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
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
      }
      if (
        !auth.user.roles.includes('platform_admin') &&
        targetUser.roles.includes('platform_admin') &&
        targetUser.id !== auth.user.id
      ) {
        res.status(403).json({
          ok: false,
          apiVersion: 'v1',
          errorCode: 'FORBIDDEN',
          message: 'Cannot revoke sessions of a Platform Administrator.'
        });
        return;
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

  // OIDC-ready external identity mapping (schema-ready; never pretends an external IdP is configured)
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
      const targetUser = await config.repository.findUserById(req.params.userId);
      if (!targetUser) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', message: 'User account not found.' });
        return;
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
        id: `oidc_${crypto.randomBytes(6).toString('hex')}`,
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

  // Read-only security audit events
  adminUsersRouter.get(
    '/audit-events',
    requirePermission(config, 'audit:org:read'),
    async (req, res) => {
      const limitRaw = Number(req.query.limit ?? 100);
      const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 100;
      const events = await config.repository.listAuditEvents(limit);
      res.json({ ok: true, events });
    }
  );

  return { authRouter, adminUsersRouter, platformRouter };
}
