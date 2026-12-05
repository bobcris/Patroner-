/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { startServer } from '../../server';
import { computeTotpCode } from '../auth/crypto';
import { createEmptyObservationMap } from '../../src/features/dataset-atelier/domain/rules';

const FAST_ARGON2 = { m: 512, t: 1, p: 1, dkLen: 32 } as const;

// Minimal valid 2x2 PNG builder
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildValidTestPng(seedByte = 0x55): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.from([
    0, seedByte, 0x40, 0x90, 0xff, seedByte, 0x50, 0xa0, 0xff,
    0, 0x20, seedByte, 0x70, 0xff, 0x30, seedByte, 0x60, 0xff
  ]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

class TestHttpClient {
  readonly baseOrigin: string;
  cookieHeader = '';
  csrfToken: string | null = null;
  lastSetCookies: string[] = [];

  constructor(port: number) {
    this.baseOrigin = `http://127.0.0.1:${port}`;
  }

  private captureCookies(res: Response) {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    const fallback = res.headers.get('set-cookie');
    const cookies = rawList.length > 0 ? rawList : fallback ? [fallback] : [];
    this.lastSetCookies = cookies;
    if (cookies.length === 0) return;

    const jar = new Map<string, string>();
    if (this.cookieHeader) {
      for (const pair of this.cookieHeader.split(';')) {
        const idx = pair.indexOf('=');
        if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
    }
    for (const sc of cookies) {
      const first = sc.split(';')[0];
      const idx = first.indexOf('=');
      if (idx > 0) {
        const name = first.slice(0, idx).trim();
        const val = first.slice(idx + 1).trim();
        if (val === '' || /Max-Age=0/i.test(sc)) {
          jar.delete(name);
        } else {
          jar.set(name, val);
        }
      }
    }
    this.cookieHeader = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async req(
    urlPath: string,
    init: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      headers?: Record<string, string>;
      omitCsrf?: boolean;
      origin?: string | null;
    } = {}
  ): Promise<{ res: Response; json: any; text: string }> {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.headers ?? {})
    };
    if (this.cookieHeader) {
      headers.Cookie = this.cookieHeader;
    }
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    if (isMutating) {
      if (init.origin !== null) {
        headers.Origin = init.origin ?? this.baseOrigin;
      }
      if (!init.omitCsrf && this.csrfToken && !headers['X-Patroner-CSRF']) {
        headers['X-Patroner-CSRF'] = this.csrfToken;
      }
    }
    let body: BodyInit | undefined;
    if (init.formData) {
      body = init.formData;
    } else if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.body);
    }

    const res = await fetch(`${this.baseOrigin}${urlPath}`, {
      method,
      headers,
      body
    });
    this.captureCookies(res);
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (res.ok && json && typeof json.csrfToken === 'string') {
      this.csrfToken = json.csrfToken;
    }
    return { res, json, text };
  }

  async login(email: string, password: string, extra?: { totpCode?: string; recoveryCode?: string }) {
    return this.req('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password, ...extra }
    });
  }
}

test('PF-01 Auth API: Bootstrap lock, Argon2id, generic 401, lockout, TOTP MFA + replay + recovery codes, cookie flags, CSRF/Origin, session expiry, OIDC schema', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-pf01-auth-'));
  let nowMs = Date.parse('2026-12-03T12:00:00.000Z');
  const handle = await startServer(0, {
    mode: 'test',
    datasetAtelier: { storageDir: tempDir },
    auth: {
      argon2Params: FAST_ARGON2,
      now: () => nowMs,
      idleTimeoutMs: 60_000,
      absoluteLifetimeMs: 300_000,
      platformAdminLifetimeMs: 120_000
    }
  });

  try {
    const admin = new TestHttpClient(handle.port);

    // 1. Initial bootstrap status
    const bootStatus = await admin.req('/api/v1/auth/bootstrap-status');
    assert.equal(bootStatus.res.status, 200);
    assert.equal(bootStatus.json.bootstrapRequired, true);
    assert.equal(bootStatus.json.oidcProviderConfigured, false);
    assert.equal(bootStatus.json.securityPosture.authenticationImplemented, true);
    assert.equal(bootStatus.json.securityPosture.tenantIsolationImplemented, false);

    // 2. Claim initial platform_admin once, verify cookie flags & lock permanently
    const claim = await admin.req('/api/v1/auth/bootstrap', {
      method: 'POST',
      body: {
        email: 'founder@patroner.test',
        displayName: 'Platform Founder',
        password: 'FounderSecurePassword2026!'
      }
    });
    assert.equal(claim.res.status, 201);
    assert.deepEqual(claim.json.user.roles, ['platform_admin']);
    assert.ok(admin.csrfToken && admin.csrfToken.length >= 20);
    assert.ok(admin.lastSetCookies.some(c => /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c)));

    // Plaintext password must NEVER appear in repository
    const storedFounder = await handle.authRepository.findUserById(claim.json.user.id);
    assert.ok(storedFounder);
    assert.equal(storedFounder.passwordHash.includes('FounderSecurePassword2026!'), false);
    assert.ok(storedFounder.passwordHash.startsWith('$argon2id$'));

    // Second bootstrap attempt must permanently fail with 409
    const secondClaim = await new TestHttpClient(handle.port).req('/api/v1/auth/bootstrap', {
      method: 'POST',
      body: {
        email: 'attacker@patroner.test',
        displayName: 'Attacker',
        password: 'AttackerPassword2026!'
      }
    });
    assert.equal(secondClaim.res.status, 409);
    assert.equal(secondClaim.json.errorCode, 'BOOTSTRAP_ALREADY_COMPLETED');

    // 3. CSRF & Origin enforcement
    const noCsrf = await admin.req('/api/v1/admin/users', {
      method: 'POST',
      omitCsrf: true,
      body: {
        email: 'x@patroner.test',
        displayName: 'X',
        password: 'UserPassword2026!',
        roles: ['reviewer_a']
      }
    });
    assert.equal(noCsrf.res.status, 403);
    assert.equal(noCsrf.json.errorCode, 'CSRF_TOKEN_INVALID');

    const badOrigin = await admin.req('/api/v1/admin/users', {
      method: 'POST',
      origin: 'https://evil.example',
      body: {
        email: 'x@patroner.test',
        displayName: 'X',
        password: 'UserPassword2026!',
        roles: ['reviewer_a']
      }
    });
    assert.equal(badOrigin.res.status, 403);
    assert.equal(badOrigin.json.errorCode, 'ORIGIN_MISMATCH');

    // 4. Platform orgs active in PF-02 (returns controlled seeded organization org_patroner_atelier)
    const orgsRes = await admin.req('/api/v1/platform/orgs');
    assert.equal(orgsRes.res.status, 200);
    assert.equal(orgsRes.json.ok, true);
    assert.ok(
      Array.isArray(orgsRes.json.organizations) &&
        orgsRes.json.organizations.some((o: { slug: string }) => o.slug === 'org_patroner_atelier')
    );

    // 5. HTTPS proxy sets __Host-patroner_sid + Secure cookie
    const httpsClient = new TestHttpClient(handle.port);
    const httpsLogin = await httpsClient.req('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-Proto': 'https' },
      body: { email: 'founder@patroner.test', password: 'FounderSecurePassword2026!' }
    });
    assert.equal(httpsLogin.res.status, 200);
    assert.ok(
      httpsClient.lastSetCookies.some(
        c => c.startsWith('__Host-patroner_sid=') && /Secure/i.test(c) && /HttpOnly/i.test(c)
      )
    );

    // 6. TOTP MFA enrollment, confirmation, login challenge, anti-replay, and single-use recovery code
    const enroll = await admin.req('/api/v1/auth/mfa/enroll', { method: 'POST', body: {} });
    assert.equal(enroll.res.status, 200);
    const secretBase32: string = enroll.json.secretBase32;
    assert.ok(enroll.json.otpauthUri.startsWith('otpauth://totp/'));

    const enrollCode = computeTotpCode(secretBase32, nowMs);
    const confirm = await admin.req('/api/v1/auth/mfa/confirm', {
      method: 'POST',
      body: { totpCode: enrollCode }
    });
    assert.equal(confirm.res.status, 200);
    assert.equal(confirm.json.user.totpEnabled, true);
    const recoveryCodes: string[] = confirm.json.recoveryCodes;
    assert.equal(recoveryCodes.length, 8);

    // Login without TOTP returns MFA_REQUIRED challenge (does not issue a session cookie)
    const mfaClient = new TestHttpClient(handle.port);
    const noMfaLogin = await mfaClient.login('founder@patroner.test', 'FounderSecurePassword2026!');
    assert.equal(noMfaLogin.res.status, 200);
    assert.equal(noMfaLogin.json.ok, false);
    assert.equal(noMfaLogin.json.errorCode, 'MFA_REQUIRED');
    assert.equal(noMfaLogin.json.mfaRequired, true);
    assert.equal(mfaClient.cookieHeader, '');

    // Replaying the same TOTP code from enrollment must be rejected
    const replayLogin = await mfaClient.login('founder@patroner.test', 'FounderSecurePassword2026!', {
      totpCode: enrollCode
    });
    assert.equal(replayLogin.res.status, 401);

    // Advance 30s -> fresh TOTP code succeeds
    nowMs += 30_000;
    const freshCode = computeTotpCode(secretBase32, nowMs);
    const mfaLoginOk = await mfaClient.login('founder@patroner.test', 'FounderSecurePassword2026!', {
      totpCode: freshCode
    });
    assert.equal(mfaLoginOk.res.status, 200);
    assert.equal(mfaLoginOk.json.session.mfaVerified, true);

    // Login with one-time recovery code succeeds once and cannot be reused
    const recClient = new TestHttpClient(handle.port);
    const recLogin1 = await recClient.login('founder@patroner.test', 'FounderSecurePassword2026!', {
      recoveryCode: recoveryCodes[0]
    });
    assert.equal(recLogin1.res.status, 200);
    assert.equal(recLogin1.json.user.recoveryCodesRemaining, 7);

    const recLogin2 = await new TestHttpClient(handle.port).login(
      'founder@patroner.test',
      'FounderSecurePassword2026!',
      { recoveryCode: recoveryCodes[0] }
    );
    assert.equal(recLogin2.res.status, 401);

    // 7. Generic 401 & lockout after 5 failed logins (using a dedicated user)
    const createTarget = await admin.req('/api/v1/admin/users', {
      method: 'POST',
      body: {
        email: 'locktest@patroner.test',
        displayName: 'Lockout User',
        password: 'LockoutPassword2026!',
        roles: ['read_only_auditor']
      }
    });
    assert.equal(createTarget.res.status, 201);

    // Link OIDC schema-ready identity (honestly reports providerConfigured: false)
    const oidcLink = await admin.req(
      `/api/v1/admin/users/${createTarget.json.user.id}/oidc-identities`,
      {
        method: 'POST',
        body: { provider: 'future-okta', subject: 'sub_12345', emailVerified: true }
      }
    );
    assert.equal(oidcLink.res.status, 201);
    assert.equal(oidcLink.json.user.oidcIdentities[0].providerConfigured, false);
    assert.equal(oidcLink.json.user.oidcIdentities[0].status, 'schema-ready-provider-not-configured');

    const badEmailRes = await new TestHttpClient(handle.port).login(
      'does-not-exist@patroner.test',
      'WrongPassword2026!'
    );
    const badPassRes = await new TestHttpClient(handle.port).login(
      'locktest@patroner.test',
      'WrongPassword2026!'
    );
    assert.equal(badEmailRes.res.status, 401);
    assert.equal(badPassRes.res.status, 401);
    assert.equal(badEmailRes.json.errorCode, badPassRes.json.errorCode);
    assert.equal(badEmailRes.json.message, badPassRes.json.message);

    // 4 more failed attempts -> 5th triggers lockout
    for (let i = 0; i < 4; i++) {
      await new TestHttpClient(handle.port).login('locktest@patroner.test', 'WrongPassword2026!');
    }
    const lockedRes = await new TestHttpClient(handle.port).login(
      'locktest@patroner.test',
      'LockoutPassword2026!'
    );
    assert.equal(lockedRes.res.status, 429);
    assert.equal(lockedRes.json.errorCode, 'ACCOUNT_TEMPORARILY_LOCKED');

    // 8. Logout revokes session
    const logoutRes = await recClient.req('/api/v1/auth/logout', { method: 'POST', body: {} });
    assert.equal(logoutRes.res.status, 200);
    const afterLogoutMe = await recClient.req('/api/v1/auth/me');
    assert.equal(afterLogoutMe.res.status, 401);

    // 9. Idle session expiry returns 401 SESSION_EXPIRED
    nowMs += 90_000; // exceeds 60s idleTimeoutMs
    const expiredMe = await mfaClient.req('/api/v1/auth/me');
    assert.equal(expiredMe.res.status, 401);
    assert.equal(expiredMe.json.errorCode, 'SESSION_EXPIRED');
  } finally {
    await handle.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('PF-01 Embedded Preview Cookie Mode: SameSite=None; Partitioned only when explicitly opted in', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-pf01-embed-'));
  const handle = await startServer(0, {
    mode: 'test',
    datasetAtelier: { storageDir: tempDir },
    auth: {
      argon2Params: FAST_ARGON2,
      embeddedPreviewMode: true
    }
  });
  try {
    const client = new TestHttpClient(handle.port);
    const res = await client.req('/api/v1/auth/bootstrap', {
      method: 'POST',
      headers: { 'X-Forwarded-Proto': 'https' },
      body: {
        email: 'embed@patroner.test',
        displayName: 'Embed Admin',
        password: 'EmbedPassword2026!'
      }
    });
    assert.equal(res.res.status, 201);
    assert.ok(
      client.lastSetCookies.some(
        c => /SameSite=None/i.test(c) && /Partitioned/i.test(c) && /Secure/i.test(c)
      )
    );
  } finally {
    await handle.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('PF-01 All 23 Dataset Atelier Routes: unauthenticated 401, break-glass MFA step-up, role matrix, blind dual-review isolation, and OD-04 3-person adjudicator SoD', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-pf01-rbac-'));
  let nowMs = Date.parse('2026-12-03T15:00:00.000Z');
  const handle = await startServer(0, {
    mode: 'test',
    datasetAtelier: { storageDir: tempDir },
    auth: {
      argon2Params: FAST_ARGON2,
      now: () => nowMs
    }
  });

  try {
    // 1. Exhaustively verify ALL 23 Dataset Atelier routes reject unauthenticated calls with 401
    const anon = new TestHttpClient(handle.port);
    const all23Routes: readonly { method: string; path: string; body?: unknown }[] = [
      { method: 'GET', path: '/api/v1/dataset-atelier/state' },
      { method: 'POST', path: '/api/v1/dataset-atelier/collections', body: {} },
      { method: 'DELETE', path: '/api/v1/dataset-atelier/collections/c1' },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments', body: {} },
      { method: 'PATCH', path: '/api/v1/dataset-atelier/garments/g1', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments/g1/lifecycle', body: {} },
      { method: 'DELETE', path: '/api/v1/dataset-atelier/garments/g1?confirm=true' },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments/g1/evidence', body: {} },
      { method: 'PATCH', path: '/api/v1/dataset-atelier/evidence/e1', body: {} },
      { method: 'GET', path: '/api/v1/dataset-atelier/media/e1/preview' },
      { method: 'GET', path: '/api/v1/dataset-atelier/media/e1/original' },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments/g1/patterns', body: {} },
      { method: 'GET', path: '/api/v1/dataset-atelier/patterns/p1/file' },
      { method: 'PUT', path: '/api/v1/dataset-atelier/garments/g1/review-assignment', body: {} },
      { method: 'PUT', path: '/api/v1/dataset-atelier/garments/g1/annotations/reviewer-a', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments/g1/adjudication', body: {} },
      { method: 'PUT', path: '/api/v1/dataset-atelier/graph-layout', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/graph-edges', body: {} },
      { method: 'DELETE', path: '/api/v1/dataset-atelier/graph-edges/edge1' },
      { method: 'PUT', path: '/api/v1/dataset-atelier/benchmark/partitions', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/benchmark/snapshots', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/integrity/verify', body: {} },
      { method: 'POST', path: '/api/v1/dataset-atelier/garments/g1/ai-suggestions', body: {} },
      { method: 'GET', path: '/api/v1/dataset-atelier/export' }
    ];
    for (const route of all23Routes) {
      const r = await anon.req(route.path, { method: route.method, body: route.body });
      assert.equal(
        r.res.status,
        401,
        `Expected 401 on unauthenticated ${route.method} ${route.path}, got ${r.res.status}`
      );
    }

    // 2. Bootstrap Platform Admin & enroll TOTP MFA for break-glass testing
    const pa = new TestHttpClient(handle.port);
    const boot = await pa.req('/api/v1/auth/bootstrap', {
      method: 'POST',
      body: {
        email: 'pa@patroner.test',
        displayName: 'Platform Admin',
        password: 'PlatformAdminPass2026!'
      }
    });
    assert.equal(boot.res.status, 201);

    // Platform Admin denied ambient Dataset Atelier access
    assert.equal((await pa.req('/api/v1/dataset-atelier/state')).res.status, 403);

    // Break-glass denied without TOTP MFA enabled
    const bgNoMfa = await pa.req('/api/v1/platform/break-glass', {
      method: 'POST',
      body: { ticketRef: 'INC-100', reason: 'Emergency inspection', ttlMinutes: 30 }
    });
    assert.equal(bgNoMfa.res.status, 403);

    // Enroll MFA -> activate break-glass with step-up TOTP -> Dataset Atelier allowed -> revoke -> denied again
    const paEnroll = await pa.req('/api/v1/auth/mfa/enroll', { method: 'POST', body: {} });
    const paSecret: string = paEnroll.json.secretBase32;
    await pa.req('/api/v1/auth/mfa/confirm', {
      method: 'POST',
      body: { totpCode: computeTotpCode(paSecret, nowMs) }
    });
    nowMs += 30_000;
    const bgOk = await pa.req('/api/v1/platform/break-glass', {
      method: 'POST',
      body: {
        ticketRef: 'INC-100',
        reason: 'Emergency inspection of PGQ-001 storage',
        ttlMinutes: 30,
        totpCode: computeTotpCode(paSecret, nowMs)
      }
    });
    assert.equal(bgOk.res.status, 201);
    assert.equal((await pa.req('/api/v1/dataset-atelier/state')).res.status, 200);
    assert.equal((await pa.req('/api/v1/platform/break-glass', { method: 'DELETE' })).res.status, 200);
    assert.equal((await pa.req('/api/v1/dataset-atelier/state')).res.status, 403);

    // 3. Provision accounts across all operational roles
    const createAccount = async (email: string, displayName: string, roles: string[]) => {
      const r = await pa.req('/api/v1/admin/users', {
        method: 'POST',
        body: { email, displayName, password: 'RoleUserPass2026!', roles }
      });
      assert.equal(r.res.status, 201);
      const client = new TestHttpClient(handle.port);
      const login = await client.login(email, 'RoleUserPass2026!');
      assert.equal(login.res.status, 200);
      return { user: r.json.user, client };
    };

    const datasetAdmin = await createAccount('da@patroner.test', 'Dana DatasetAdmin', ['dataset_admin']);
    const reviewerA = await createAccount('reva@patroner.test', 'Alice ReviewerA', ['reviewer_a']);
    const reviewerB = await createAccount('revb@patroner.test', 'Bob ReviewerB', ['reviewer_b']);
    const unassignedRev = await createAccount('unassigned@patroner.test', 'Carl Unassigned', ['reviewer_a']);
    const dualRoleRevAdj = await createAccount('dual@patroner.test', 'Dan DualRole', ['reviewer_a', 'adjudicator']);
    const adjudicator = await createAccount('adj@patroner.test', 'Eva Adjudicator', ['adjudicator']);
    const auditor = await createAccount('audit@patroner.test', 'Frank Auditor', ['read_only_auditor']);

    // 4. Dataset Admin creates Garment 1, uploads E1 image, uploads E3 original pattern
    const g1Res = await datasetAdmin.client.req('/api/v1/dataset-atelier/garments', {
      method: 'POST',
      body: {
        category: 'jackets',
        subtype: 'Tailored Blazer',
        displayName: 'Charcoal Wool Blazer',
        rightsClearanceState: 'cleared-owned',
        actor: 'Spoofed Actor Name' // Server must ignore and attribute to Dana DatasetAdmin
      }
    });
    assert.equal(g1Res.res.status, 201);
    const g1Id: string = g1Res.json.garment.id;
    assert.equal(g1Res.json.garment.createdBy, 'Dana DatasetAdmin');

    const evForm = new FormData();
    evForm.append('viewType', 'front');
    evForm.append('rightsDeclaration', 'cleared-owned');
    evForm.append('sourceIdentity', 'Atelier Studio');
    evForm.append('captureDate', '2026-12-03');
    evForm.append('files', new Blob([new Uint8Array(buildValidTestPng())], { type: 'image/png' }), 'front.png');
    const evRes = await datasetAdmin.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/evidence`, {
      method: 'POST',
      formData: evForm
    });
    assert.equal(evRes.res.status, 201);
    const evId: string = evRes.json.evidenceImages[0].id;
    assert.equal(evRes.json.evidenceImages[0].malwareScanStatus, 'not-scanned-clamav-deferred');

    const patForm = new FormData();
    patForm.append('classification', 'original-approved-production');
    patForm.append('sourceFormat', 'pdf');
    patForm.append('originalFileName', 'blazer-master.pdf');
    patForm.append('approvalState', 'approved');
    patForm.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'blazer-master.pdf');
    const patRes = await datasetAdmin.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/patterns`, {
      method: 'POST',
      formData: patForm
    });
    assert.equal(patRes.res.status, 201);
    const patId: string = patRes.json.pattern.id;

    // Authenticated media proxy cache-control headers on original & pattern
    const origMedia = await datasetAdmin.client.req(`/api/v1/dataset-atelier/media/${evId}/original`);
    assert.equal(origMedia.res.status, 200);
    assert.equal(origMedia.res.headers.get('cache-control'), 'private, no-store');
    assert.equal(origMedia.res.headers.get('x-content-type-options'), 'nosniff');

    const patDl = await datasetAdmin.client.req(`/api/v1/dataset-atelier/patterns/${patId}/file`);
    assert.equal(patDl.res.status, 200);
    assert.equal(patDl.res.headers.get('cache-control'), 'private, no-store');

    // 5. Read-Only Auditor allowed reads/integrity/export/audit, denied all mutations
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/state')).res.status, 200);
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/integrity/verify', { method: 'POST', body: {} })).res.status, 200);
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/export')).res.status, 200);
    assert.equal((await auditor.client.req('/api/v1/admin/audit-events')).res.status, 200);
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/garments', { method: 'POST', body: {} })).res.status, 403);
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/graph-layout', { method: 'PUT', body: {} })).res.status, 403);
    assert.equal((await auditor.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/ai-suggestions`, { method: 'POST', body: {} })).res.status, 403);

    // 6. Assignment SoD & Blind Dual-Review Isolation
    // Same user cannot be both Reviewer A and Reviewer B
    const sameReviewerConflict = await datasetAdmin.client.req(
      `/api/v1/dataset-atelier/garments/${g1Id}/review-assignment`,
      {
        method: 'PUT',
        body: { reviewerAUserId: reviewerA.user.id, reviewerBUserId: reviewerA.user.id }
      }
    );
    assert.equal(sameReviewerConflict.res.status, 409);

    // Assign Alice (A) and Bob (B) to Garment 1
    const assignOk = await datasetAdmin.client.req(
      `/api/v1/dataset-atelier/garments/${g1Id}/review-assignment`,
      {
        method: 'PUT',
        body: { reviewerAUserId: reviewerA.user.id, reviewerBUserId: reviewerB.user.id }
      }
    );
    assert.equal(assignOk.res.status, 200);

    // Unassigned reviewer Carl denied media and annotation write on Garment 1
    assert.equal(
      (await unassignedRev.client.req(`/api/v1/dataset-atelier/media/${evId}/preview`)).res.status,
      403
    );
    const obsA = createEmptyObservationMap();
    obsA.garmentCategory = { value: 'Jacket', status: 'observed', confidence: 'high', evidenceIds: [evId], note: '' };
    assert.equal(
      (
        await unassignedRev.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/annotations/reviewer-a`, {
          method: 'PUT',
          body: { action: 'save-draft', observations: obsA, regionMarkers: [], reviewerComments: '' }
        })
      ).res.status,
      403
    );

    // Assigned Reviewer A denied E3 pattern file, export, AI suggestions, and Slot B write
    assert.equal((await reviewerA.client.req(`/api/v1/dataset-atelier/patterns/${patId}/file`)).res.status, 403);
    assert.equal((await reviewerA.client.req('/api/v1/dataset-atelier/export')).res.status, 403);
    assert.equal((await reviewerA.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/ai-suggestions`, { method: 'POST', body: {} })).res.status, 403);
    assert.equal(
      (
        await reviewerA.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/annotations/reviewer-b`, {
          method: 'PUT',
          body: { action: 'save-draft', observations: obsA, regionMarkers: [], reviewerComments: '' }
        })
      ).res.status,
      403
    );

    // Query ?viewerRole=adjudicator spoofing is IGNORED — Reviewer A still cannot see E3 patterns or audit events
    const spoofedState = await reviewerA.client.req('/api/v1/dataset-atelier/state?viewerRole=adjudicator');
    assert.equal(spoofedState.res.status, 200);
    assert.equal(spoofedState.json.store.technicalPatterns.length, 0);
    assert.equal(spoofedState.json.store.auditEvents.length, 0);

    // Reviewer A saves draft (spoofed reviewerName ignored)
    const draftA = await reviewerA.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/annotations/reviewer-a`, {
      method: 'PUT',
      body: {
        reviewerName: 'Spoofed Reviewer Name',
        action: 'save-draft',
        observations: obsA,
        regionMarkers: [],
        reviewerComments: 'Draft A'
      }
    });
    assert.equal(draftA.res.status, 200);
    assert.equal(draftA.json.annotation.reviewerName, 'Alice ReviewerA');
    assert.equal(draftA.json.annotation.reviewerUserId, reviewerA.user.id);

    // Reviewer B cannot see A's draft, AND Export omits draft annotations
    assert.equal((await reviewerB.client.req('/api/v1/dataset-atelier/state')).json.store.annotations.length, 0);
    const exportWithDraft = await datasetAdmin.client.req('/api/v1/dataset-atelier/export');
    assert.equal(exportWithDraft.res.status, 200);
    assert.equal(exportWithDraft.json.annotations.length, 0);
    assert.equal(exportWithDraft.json.securityPosture.authenticationImplemented, true);
    assert.equal(exportWithDraft.json.securityPosture.tenantIsolationImplemented, false);

    // Reviewer A submits & locks -> Reviewer B STILL cannot see A's locked submission before submitting B!
    assert.equal(
      (
        await reviewerA.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/annotations/reviewer-a`, {
          method: 'PUT',
          body: { action: 'submit', observations: obsA, regionMarkers: [], reviewerComments: 'Locked A' }
        })
      ).res.status,
      200
    );
    assert.equal((await reviewerB.client.req('/api/v1/dataset-atelier/state')).json.store.annotations.length, 0);

    // Reviewer B submits independently
    const obsB = createEmptyObservationMap();
    obsB.garmentCategory = { value: 'Blazer', status: 'observed', confidence: 'medium', evidenceIds: [evId], note: '' };
    assert.equal(
      (
        await reviewerB.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/annotations/reviewer-b`, {
          method: 'PUT',
          body: { action: 'submit', observations: obsB, regionMarkers: [], reviewerComments: 'Locked B' }
        })
      ).res.status,
      200
    );

    // Independent 3rd Adjudicator resolves G1 (spoofed adjudicatorName ignored)
    const adjOk = await adjudicator.client.req(`/api/v1/dataset-atelier/garments/${g1Id}/adjudication`, {
      method: 'POST',
      body: {
        adjudicatorName: 'Spoofed Adj',
        summaryJustification: 'Confirmed tailored blazer from front photograph.',
        decisions: {
          garmentCategory: {
            finalValue: 'Blazer',
            finalStatus: 'observed',
            resolutionSource: 'reviewer-b',
            justification: 'Structured lapels visible'
          }
        }
      }
    });
    assert.equal(adjOk.res.status, 200);
    assert.equal(adjOk.json.adjudication.adjudicatorName, 'Eva Adjudicator');
    assert.equal(adjOk.json.adjudication.adjudicatorUserId, adjudicator.user.id);

    // 7. Strict 3-Person Adjudicator SoD (OD-04): Dual-role (reviewer_a + adjudicator) CANNOT adjudicate own reviewed garment!
    const g2Res = await datasetAdmin.client.req('/api/v1/dataset-atelier/garments', {
      method: 'POST',
      body: {
        category: 'dresses',
        subtype: 'Shift Dress',
        displayName: 'Linen Shift Dress',
        rightsClearanceState: 'cleared-owned'
      }
    });
    const g2Id: string = g2Res.json.garment.id;
    await datasetAdmin.client.req(`/api/v1/dataset-atelier/garments/${g2Id}/review-assignment`, {
      method: 'PUT',
      body: { reviewerAUserId: dualRoleRevAdj.user.id, reviewerBUserId: reviewerB.user.id }
    });
    await dualRoleRevAdj.client.req(`/api/v1/dataset-atelier/garments/${g2Id}/annotations/reviewer-a`, {
      method: 'PUT',
      body: { action: 'submit', observations: obsA, regionMarkers: [], reviewerComments: 'Dual A' }
    });
    await reviewerB.client.req(`/api/v1/dataset-atelier/garments/${g2Id}/annotations/reviewer-b`, {
      method: 'PUT',
      body: { action: 'submit', observations: obsB, regionMarkers: [], reviewerComments: 'Dual B' }
    });

    const sodBlocked = await dualRoleRevAdj.client.req(`/api/v1/dataset-atelier/garments/${g2Id}/adjudication`, {
      method: 'POST',
      body: { summaryJustification: 'Attempting to self-adjudicate own review.', decisions: {} }
    });
    assert.equal(sodBlocked.res.status, 403);
    assert.equal(sodBlocked.json.errorCode, 'SOD_ADJUDICATION_BLOCKED');

    // Independent 3rd Adjudicator Eva CAN adjudicate G2
    const sodThirdPerson = await adjudicator.client.req(`/api/v1/dataset-atelier/garments/${g2Id}/adjudication`, {
      method: 'POST',
      body: { summaryJustification: 'Independent third-person adjudicator sign-off.', decisions: {} }
    });
    assert.equal(sodThirdPerson.res.status, 200);

    // 8. Disabling a user immediately revokes their active session
    const disableRes = await pa.req(`/api/v1/admin/users/${auditor.user.id}/status`, {
      method: 'PATCH',
      body: { status: 'disabled', reason: 'Offboarding test' }
    });
    assert.equal(disableRes.res.status, 200);
    assert.equal((await auditor.client.req('/api/v1/dataset-atelier/state')).res.status, 401);
  } finally {
    await handle.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
