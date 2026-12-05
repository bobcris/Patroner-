/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ARGON2ID_PARAMS,
  buildOtpAuthUri,
  computeTotpCode,
  consumeRecoveryCode,
  decryptSecretAtRest,
  encryptSecretAtRest,
  generateOpaqueToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hashOpaqueToken,
  hashPasswordArgon2id,
  validatePasswordStrength,
  verifyPasswordArgon2id,
  verifyTotpCode
} from '../auth/crypto';
import {
  InMemoryTestIdentityRepository,
  LocalDevFileIdentityRepository,
  ProductionIdentityAdapterError,
  assertIdentityAdapterSafeForMode
} from '../auth/adapters';
import {
  RBAC_PERMISSION_MATRIX,
  computeEffectivePermissions,
  evaluatePermission,
  validateRoleAssignmentChange
} from '../auth/rbac';
import {
  CANONICAL_ROLES,
  PERMISSION_CODES,
  type BreakGlassGrantRecord,
  type UserAccountRecord
} from '../auth/types';
import { redactSecrets } from '../security';
import { createServerApp } from '../../server';

const FAST_TEST_ARGON2 = { m: 512, t: 1, p: 1, dkLen: 32 } as const;

test('PF-01 Crypto: Argon2id PHC hashing (OWASP default params) and password strength validation', async () => {
  assert.equal(validatePasswordStrength('short1A').ok, false);
  assert.equal(validatePasswordStrength('alllowercase1234').ok, false);
  assert.equal(validatePasswordStrength('ALLUPPERCASE1234').ok, false);
  assert.equal(validatePasswordStrength('NoDigitsHereAtAll').ok, false);
  assert.equal(validatePasswordStrength('StrongAtelierPass2026!').ok, true);

  // Verify OWASP default params (m=19456, t=2, p=1) produce standard PHC string
  const owaspHash = await hashPasswordArgon2id('StrongAtelierPass2026!', DEFAULT_ARGON2ID_PARAMS);
  assert.match(owaspHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
  assert.equal(await verifyPasswordArgon2id('StrongAtelierPass2026!', owaspHash), true);
  assert.equal(await verifyPasswordArgon2id('WrongAtelierPass2026!', owaspHash), false);
  assert.equal(await verifyPasswordArgon2id('StrongAtelierPass2026!', 'not-a-phc-hash'), false);

  // Fast test params also verify accurately
  const fastHash = await hashPasswordArgon2id('FastTestPass99!', FAST_TEST_ARGON2);
  assert.equal(await verifyPasswordArgon2id('FastTestPass99!', fastHash), true);
  assert.equal(await verifyPasswordArgon2id('FastTestPass98!', fastHash), false);
});

test('PF-01 Crypto: Opaque session tokens, AES-256-GCM at-rest encryption, TOTP anti-replay, and single-use recovery codes', () => {
  const token = generateOpaqueToken(32);
  assert.ok(token.length >= 40);
  const digest = hashOpaqueToken(token);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(digest, token);

  // AES-256-GCM round-trip & tamper rejection
  const key = '0123456789abcdef0123456789abcdef0123456789abcdef';
  const secret = generateTotpSecret();
  const envelope = encryptSecretAtRest(secret, key);
  assert.ok(envelope.startsWith('v1:'));
  assert.equal(envelope.includes(secret), false);
  assert.equal(decryptSecretAtRest(envelope, key), secret);
  assert.throws(() => decryptSecretAtRest(envelope, 'wrong-key-material-0000000000000000'));
  const parts = envelope.split(':');
  const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:AAAA${parts[3].slice(4)}`;
  assert.throws(() => decryptSecretAtRest(tampered, key));

  // RFC 6238 TOTP & strict anti-replay
  const uri = buildOtpAuthUri({ email: 'admin@patroner.test', secretBase32: secret });
  assert.ok(uri.startsWith('otpauth://totp/Patroner:'));
  const fixedNow = 1_760_000_000_000;
  const code = computeTotpCode(secret, fixedNow);
  assert.match(code, /^\d{6}$/);

  const firstVerify = verifyTotpCode(secret, code, { nowMs: fixedNow, lastVerifiedStep: null });
  assert.equal(firstVerify.valid, true);
  assert.equal(firstVerify.replayed, false);
  assert.ok(firstVerify.matchedStep !== null);

  // Replaying same code / same step must be rejected
  const replayVerify = verifyTotpCode(secret, code, {
    nowMs: fixedNow,
    lastVerifiedStep: firstVerify.matchedStep
  });
  assert.equal(replayVerify.valid, false);
  assert.equal(replayVerify.replayed, true);

  // Next 30s step succeeds
  const nextCode = computeTotpCode(secret, fixedNow + 30_000);
  const nextVerify = verifyTotpCode(secret, nextCode, {
    nowMs: fixedNow + 30_000,
    lastVerifiedStep: firstVerify.matchedStep
  });
  assert.equal(nextVerify.valid, true);

  // 8 single-use salted recovery codes
  const { plaintextCodes, records } = generateRecoveryCodes(8);
  assert.equal(plaintextCodes.length, 8);
  assert.equal(records.length, 8);
  for (let i = 0; i < 8; i++) {
    assert.equal(records[i].hash.includes(plaintextCodes[i]), false);
    assert.equal(records[i].usedAt, null);
  }

  const consumed = consumeRecoveryCode(plaintextCodes[0], records, '2026-12-03T10:00:00.000Z');
  assert.equal(consumed.matched, true);
  assert.equal(consumed.updatedRecords[0].usedAt, '2026-12-03T10:00:00.000Z');

  // Reusing the same recovery code fails
  const reused = consumeRecoveryCode(plaintextCodes[0], consumed.updatedRecords);
  assert.equal(reused.matched, false);
});

test('PF-01 Security Redaction: redactSecrets scrubs Argon2id hashes, otpauth URIs, session cookies, and Bearer tokens', () => {
  const sample =
    'Hash=$argon2id$v=19$m=19456,t=2,p=1$abc123$xyz987 uri=otpauth://totp/Patroner:a@b.com?secret=JBSWY3DPEHPK3PXP Cookie: __Host-patroner_sid=secret_tok_123; patroner_sid=other_tok Authorization: Bearer mySecretToken123';
  const redacted = redactSecrets(sample);
  assert.equal(redacted.includes('xyz987'), false);
  assert.equal(redacted.includes('JBSWY3DPEHPK3PXP'), false);
  assert.equal(redacted.includes('secret_tok_123'), false);
  assert.equal(redacted.includes('other_tok'), false);
  assert.equal(redacted.includes('mySecretToken123'), false);
});

test('PF-01 Fail-Closed Production Guard: refuses insecure development/test adapters and missing encryption keys in production mode', async () => {
  const memRepo = new InMemoryTestIdentityRepository();
  const devFileRepo = new LocalDevFileIdentityRepository();

  assert.throws(
    () =>
      assertIdentityAdapterSafeForMode({
        mode: 'production',
        repository: memRepo,
        encryptionKey: '0123456789abcdef0123456789abcdef'
      }),
    ProductionIdentityAdapterError
  );

  assert.throws(
    () =>
      assertIdentityAdapterSafeForMode({
        mode: 'production',
        repository: devFileRepo,
        encryptionKey: '0123456789abcdef0123456789abcdef'
      }),
    ProductionIdentityAdapterError
  );

  // Also fails when a production-safe repo is provided without a >= 32-char encryption key
  const fakeProdSafeRepo = Object.assign(
    Object.create(Object.getPrototypeOf(memRepo)),
    memRepo,
    { isProductionSafe: true }
  );
  assert.throws(
    () =>
      assertIdentityAdapterSafeForMode({
        mode: 'production',
        repository: fakeProdSafeRepo,
        encryptionKey: 'too-short'
      }),
    ProductionIdentityAdapterError
  );

  // Full createServerApp in production mode must refuse default local-file adapter
  await assert.rejects(
    () => createServerApp({ mode: 'production' }),
    ProductionIdentityAdapterError
  );
});

test('PF-01 RBAC Matrix: exhaustive 7 roles x 27 permissions verification + break-glass + role assignment authority', () => {
  assert.equal(CANONICAL_ROLES.length, 7);
  assert.equal(PERMISSION_CODES.length, 27);

  // Every permission code must declare an explicit policy for all 7 canonical roles
  for (const perm of PERMISSION_CODES) {
    const row = RBAC_PERMISSION_MATRIX[perm];
    assert.ok(row, `Missing RBAC row for ${perm}`);
    for (const role of CANONICAL_ROLES) {
      assert.ok(
        ['allow', 'bg-only', 'self-only', 'deny'].includes(row[role]),
        `Invalid RBAC outcome for ${perm} / ${role}`
      );
    }
  }

  // Platform admin has ZERO ambient access to tenant datasets without break-glass
  assert.equal(
    evaluatePermission({ roles: ['platform_admin'], permission: 'dataset:read' }).allowed,
    false
  );
  assert.equal(
    evaluatePermission({ roles: ['platform_admin'], permission: 'garment:write' }).allowed,
    false
  );

  // Active break-glass unlocks bg-only permissions, NEVER reviewer/adjudicator SoD actions
  const activeBg: BreakGlassGrantRecord = {
    id: 'bg_1',
    userId: 'u_pa',
    organizationId: '10000000-0000-4000-8000-000000000001',
    ticketRef: 'INC-2026-001',
    reason: 'Emergency incident investigation',
    grantedAt: '2026-12-03T10:00:00.000Z',
    expiresAt: '2026-12-03T12:00:00.000Z',
    revokedAt: null
  };
  const nowActive = Date.parse('2026-12-03T11:00:00.000Z');
  const nowExpired = Date.parse('2026-12-03T12:01:00.000Z');

  assert.equal(
    evaluatePermission({
      roles: ['platform_admin'],
      permission: 'dataset:read',
      activeBreakGlass: activeBg,
      nowMs: nowActive
    }).allowed,
    true
  );
  assert.equal(
    evaluatePermission({
      roles: ['platform_admin'],
      permission: 'dataset:read',
      activeBreakGlass: activeBg,
      nowMs: nowExpired
    }).allowed,
    false
  );
  assert.equal(
    evaluatePermission({
      roles: ['platform_admin'],
      permission: 'annotation:slot_a:write',
      activeBreakGlass: activeBg,
      nowMs: nowActive
    }).allowed,
    false
  );
  assert.equal(
    evaluatePermission({
      roles: ['platform_admin'],
      permission: 'adjudication:resolve',
      activeBreakGlass: activeBg,
      nowMs: nowActive
    }).allowed,
    false
  );

  // Reviewers strictly isolated & denied export/AI/E3/adjudication/audit
  const revAPerms = computeEffectivePermissions(['reviewer_a']);
  assert.ok(revAPerms.includes('annotation:slot_a:write'));
  assert.equal(revAPerms.includes('annotation:slot_b:write'), false);
  assert.equal(revAPerms.includes('pattern:e3:read'), false);
  assert.equal(revAPerms.includes('dataset:export'), false);
  assert.equal(revAPerms.includes('ai_suggestion:generate'), false);
  assert.equal(revAPerms.includes('adjudication:resolve'), false);
  assert.equal(revAPerms.includes('audit:org:read'), false);

  const revBPerms = computeEffectivePermissions(['reviewer_b']);
  assert.ok(revBPerms.includes('annotation:slot_b:write'));
  assert.equal(revBPerms.includes('annotation:slot_a:write'), false);

  // Adjudicator can resolve adjudication & read E3 patterns, cannot author annotations or export
  const adjPerms = computeEffectivePermissions(['adjudicator']);
  assert.ok(adjPerms.includes('adjudication:resolve'));
  assert.ok(adjPerms.includes('pattern:e3:read'));
  assert.equal(adjPerms.includes('annotation:slot_a:write'), false);
  assert.equal(adjPerms.includes('annotation:slot_b:write'), false);
  assert.equal(adjPerms.includes('dataset:export'), false);

  // Read-only auditor strictly read-only
  const auditorPerms = computeEffectivePermissions(['read_only_auditor']);
  assert.deepEqual(
    [...auditorPerms].sort(),
    [
      'audit:org:read',
      'dataset:export',
      'dataset:read',
      'evidence:media:read',
      'integrity:verify',
      'pattern:e3:read'
    ]
  );

  // Role assignment authority & anti-self-escalation checks
  const mkUser = (id: string, roles: UserAccountRecord['roles']): UserAccountRecord => ({
    id,
    email: `${id}@patroner.test`,
    normalizedEmail: `${id}@patroner.test`,
    displayName: id,
    passwordHash: '$argon2id$v=19$m=512,t=1,p=1$aaa$bbb',
    status: 'active',
    isPlatformAdmin: roles.includes('platform_admin'),
    roles,
    totpEnabled: false,
    totpSecretEncrypted: null,
    totpPendingSecretEncrypted: null,
    totpLastVerifiedStep: null,
    recoveryCodes: [],
    failedLoginCount: 0,
    lockedUntil: null,
    oidcIdentities: [],
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    lastLoginAt: null,
    createdByUserId: null
  });

  const pa = mkUser('u_pa', ['platform_admin']);
  const oa = mkUser('u_oa', ['org_admin']);
  const rev = mkUser('u_rev', ['reviewer_a']);
  const allUsers = [pa, oa, rev];

  // Self-escalation blocked
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: oa.id,
      actorRoles: oa.roles,
      targetUser: oa,
      desiredRoles: ['org_admin', 'dataset_admin'],
      allUsers
    }).errorCode,
    'SELF_ESCALATION_BLOCKED'
  );

  // org_admin cannot grant platform_admin or modify platform_admin
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: oa.id,
      actorRoles: oa.roles,
      targetUser: rev,
      desiredRoles: ['platform_admin'],
      allUsers
    }).errorCode,
    'FORBIDDEN_ROLE_GRANT'
  );
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: oa.id,
      actorRoles: oa.roles,
      targetUser: pa,
      desiredRoles: ['reviewer_a'],
      allUsers
    }).errorCode,
    'FORBIDDEN_ROLE_GRANT'
  );

  // Last active platform_admin & org_admin protected
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: pa.id,
      actorRoles: pa.roles,
      targetUser: pa,
      desiredRoles: ['dataset_admin'],
      allUsers
    }).errorCode,
    'SELF_ESCALATION_BLOCKED'
  );
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: pa.id,
      actorRoles: pa.roles,
      targetUser: oa,
      desiredRoles: ['dataset_admin'],
      allUsers
    }).errorCode,
    'LAST_ADMIN_PROTECTED'
  );

  // Non-admin denied
  assert.equal(
    validateRoleAssignmentChange({
      actorUserId: rev.id,
      actorRoles: rev.roles,
      targetUser: rev,
      desiredRoles: ['reviewer_a'],
      allUsers
    }).errorCode,
    'FORBIDDEN'
  );
});
