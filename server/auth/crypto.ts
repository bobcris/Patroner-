/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import type { RecoveryCodeRecord } from './types';

export interface Argon2idParams {
  readonly m: number; // memory in KiB
  readonly t: number; // iterations
  readonly p: number; // parallelism
  readonly dkLen: number;
}

/**
 * OWASP minimum recommended Argon2id baseline (m=19 MiB, t=2, p=1).
 * Outputs RFC 9106 / PHC-standard `$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>` strings
 * compatible with future Python `argon2-cffi` verification.
 */
export const DEFAULT_ARGON2ID_PARAMS: Argon2idParams = Object.freeze({
  m: 19_456,
  t: 2,
  p: 1,
  dkLen: 32
});

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export interface PasswordValidationResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  if (typeof password !== 'string' || password.length < 12) {
    return { ok: false, reason: 'Password must be at least 12 characters long.' };
  }
  if (password.length > 128) {
    return { ok: false, reason: 'Password must not exceed 128 characters.' };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      ok: false,
      reason: 'Password must include uppercase, lowercase, and numeric characters.'
    };
  }
  return { ok: true };
}

function toBase64NoPad(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/=+$/, '');
}

function fromBase64NoPad(str: string): Buffer {
  const padLen = (4 - (str.length % 4)) % 4;
  return Buffer.from(str + '='.repeat(padLen), 'base64');
}

export async function hashPasswordArgon2id(
  password: string,
  params: Argon2idParams = DEFAULT_ARGON2ID_PARAMS
): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await argon2idAsync(password, salt, {
    m: params.m,
    t: params.t,
    p: params.p,
    dkLen: params.dkLen
  });
  return `$argon2id$v=19$m=${params.m},t=${params.t},p=${params.p}$${toBase64NoPad(salt)}$${toBase64NoPad(derived)}`;
}

const PHC_ARGON2ID_RE =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export async function verifyPasswordArgon2id(password: string, phcHash: string): Promise<boolean> {
  const match = PHC_ARGON2ID_RE.exec(phcHash);
  if (!match) return false;
  const m = Number(match[1]);
  const t = Number(match[2]);
  const p = Number(match[3]);
  const salt = fromBase64NoPad(match[4]);
  const expected = fromBase64NoPad(match[5]);

  if (
    !Number.isInteger(m) ||
    !Number.isInteger(t) ||
    !Number.isInteger(p) ||
    m < 64 ||
    t < 1 ||
    p < 1 ||
    expected.length < 16
  ) {
    return false;
  }

  const computed = Buffer.from(
    await argon2idAsync(password, salt, {
      m,
      t,
      p,
      dkLen: expected.length
    })
  );

  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

/**
 * Generates a 256-bit cryptographically random opaque token (session secret or CSRF token).
 */
export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * SHA-256 hex digest of an opaque token — only this hash is persisted server-side.
 */
export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// AES-256-GCM Secret Protection at Rest (TOTP Seeds)
// ============================================================================

function deriveAes256Key(keyMaterial: string): Buffer {
  return crypto.createHash('sha256').update(`patroner-pf01-at-rest:${keyMaterial}`, 'utf8').digest();
}

export function encryptSecretAtRest(plaintext: string, keyMaterial: string): string {
  const key = deriveAes256Key(keyMaterial);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptSecretAtRest(envelope: string, keyMaterial: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret envelope.');
  }
  const key = deriveAes256Key(keyMaterial);
  const iv = Buffer.from(parts[1], 'base64url');
  const authTag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

// ============================================================================
// RFC 4648 Base32 & RFC 6238 TOTP MFA (HMAC-SHA1, 6 digits, 30-second period)
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret.');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20)); // 160-bit RFC 4226 recommended secret
}

export function buildOtpAuthUri(params: {
  readonly issuer?: string;
  readonly email: string;
  readonly secretBase32: string;
}): string {
  const issuer = params.issuer ?? 'Patroner';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email)}`;
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function computeTotpForStep(secretBase32: string, step: number): string {
  const secretBytes = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const hi = Math.floor(step / 0x100000000);
  const lo = step >>> 0;
  counterBuf.writeUInt32BE(hi, 0);
  counterBuf.writeUInt32BE(lo, 4);

  const digest = crypto.createHmac('sha1', secretBytes).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

export function computeTotpCode(
  secretBase32: string,
  nowMs = Date.now(),
  stepSeconds = 30
): string {
  const step = Math.floor(nowMs / 1000 / stepSeconds);
  return computeTotpForStep(secretBase32, step);
}

export interface TotpVerificationResult {
  readonly valid: boolean;
  readonly matchedStep: number | null;
  readonly replayed: boolean;
}

/**
 * Verifies a 6-digit TOTP code across [-window, +window] steps with strict anti-replay:
 * any code matching a step `<= lastVerifiedStep` is rejected as replayed.
 */
export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  options: {
    readonly nowMs?: number;
    readonly window?: number;
    readonly stepSeconds?: number;
    readonly lastVerifiedStep?: number | null;
  } = {}
): TotpVerificationResult {
  const code = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) {
    return { valid: false, matchedStep: null, replayed: false };
  }
  const nowMs = options.nowMs ?? Date.now();
  const window = options.window ?? 1;
  const stepSeconds = options.stepSeconds ?? 30;
  const currentStep = Math.floor(nowMs / 1000 / stepSeconds);

  for (let delta = -window; delta <= window; delta++) {
    const candidateStep = currentStep + delta;
    if (candidateStep < 0) continue;
    const expected = computeTotpForStep(secretBase32, candidateStep);
    if (timingSafeStringEqual(code, expected)) {
      if (
        options.lastVerifiedStep !== null &&
        options.lastVerifiedStep !== undefined &&
        candidateStep <= options.lastVerifiedStep
      ) {
        return { valid: false, matchedStep: candidateStep, replayed: true };
      }
      return { valid: true, matchedStep: candidateStep, replayed: false };
    }
  }

  return { valid: false, matchedStep: null, replayed: false };
}

// ============================================================================
// One-Time MFA Recovery Codes (Stored ONLY as Salted One-Way Verifiers)
// ============================================================================

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomRecoveryCode(): string {
  const bytes = crypto.randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i++) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function normalizeRecoveryCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function hashRecoveryCode(normalizedCode: string, salt: string): string {
  return crypto
    .createHmac('sha256', salt)
    .update(`patroner-recovery-v1:${normalizedCode}`, 'utf8')
    .digest('hex');
}

export function generateRecoveryCodes(count = 8): {
  readonly plaintextCodes: readonly string[];
  readonly records: readonly RecoveryCodeRecord[];
} {
  const plaintextCodes: string[] = [];
  const records: RecoveryCodeRecord[] = [];
  for (let i = 0; i < count; i++) {
    const code = randomRecoveryCode();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashRecoveryCode(normalizeRecoveryCode(code), salt);
    plaintextCodes.push(code);
    records.push({
      id: `rc_${crypto.randomBytes(6).toString('hex')}`,
      salt,
      hash,
      usedAt: null
    });
  }
  return { plaintextCodes, records };
}

export function consumeRecoveryCode(
  rawCode: string,
  records: readonly RecoveryCodeRecord[],
  nowIso = new Date().toISOString()
): {
  readonly matched: boolean;
  readonly updatedRecords: readonly RecoveryCodeRecord[];
} {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length < 8) {
    return { matched: false, updatedRecords: records };
  }

  let matchedIndex = -1;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.usedAt !== null) continue;
    const candidateHash = hashRecoveryCode(normalized, rec.salt);
    if (timingSafeStringEqual(candidateHash, rec.hash) && matchedIndex === -1) {
      matchedIndex = i;
    }
  }

  if (matchedIndex === -1) {
    return { matched: false, updatedRecords: records };
  }

  const updated = records.map((rec, idx) =>
    idx === matchedIndex ? { ...rec, usedAt: nowIso } : rec
  );
  return { matched: true, updatedRecords: updated };
}
