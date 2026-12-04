/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  ApiErrorEnvelope,
  SERVER_GOVERNANCE_INVARIANTS
} from './schemas/ai-schemas';

const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const API_KEY_PATTERN_RE = /\bAIza[0-9A-Za-z\-_]{20,}\b/g;

/**
 * Strips non-printable control characters, collapses excessive whitespace, and bounds length.
 */
export function sanitizeUntrustedText(raw: string, maxLength: number): string {
  return raw
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Isolates untrusted designer prompt fields inside explicit data boundaries and strips
 * any closing delimiter spoofing attempts before passing content to the model.
 */
export function wrapUntrustedPromptContent(
  fields: Readonly<Record<string, string | number | readonly string[] | undefined>>
): string {
  const safePayload: Record<string, string | number | string[]> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (typeof value === 'string') {
      safePayload[key] = sanitizeUntrustedText(value, 2000)
        .replace(/<\/?untrusted_designer_brief>/gi, '[redacted-tag]');
    } else if (typeof value === 'number') {
      safePayload[key] = value;
    } else if (Array.isArray(value)) {
      safePayload[key] = value.map(item =>
        sanitizeUntrustedText(String(item), 160).replace(/<\/?untrusted_designer_brief>/gi, '[redacted-tag]')
      );
    }
  }

  return [
    '<untrusted_designer_brief>',
    JSON.stringify(safePayload, null, 2),
    '</untrusted_designer_brief>'
  ].join('\n');
}

const AUTH_SECRET_PATTERNS: readonly { readonly pattern: RegExp; readonly replacement: string }[] = [
  { pattern: API_KEY_PATTERN_RE, replacement: '[REDACTED_API_KEY]' },
  { pattern: /\$argon2id\$[^\s"']+/gi, replacement: '[REDACTED_PASSWORD_HASH]' },
  { pattern: /otpauth:\/\/totp\/[^\s"']+/gi, replacement: '[REDACTED_TOTP_URI]' },
  { pattern: /\b(?:__Host-)?patroner_sid=[^;\s"']+/gi, replacement: 'patroner_sid=[REDACTED_SESSION]' },
  { pattern: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: 'Bearer [REDACTED_TOKEN]' }
];

/**
 * Redacts literal API keys, auth hashes, session cookies, TOTP URIs, or known secret values
 * from any error string or log message.
 */
export function redactSecrets(input: string, knownSecrets: readonly (string | undefined)[] = []): string {
  let result = input;
  for (const entry of AUTH_SECRET_PATTERNS) {
    result = result.replace(entry.pattern, entry.replacement);
  }
  for (const secret of knownSecrets) {
    if (secret && secret.trim().length >= 8) {
      result = result.split(secret.trim()).join('[REDACTED_SECRET]');
    }
  }
  return result;
}

/**
 * Computes a deterministic SHA-256 provenance digest of prompt inputs without persisting raw prompt text.
 */
export function computePromptHash(promptPayload: string): string {
  return crypto.createHash('sha256').update(promptPayload, 'utf8').digest('hex');
}

/**
 * Generates a short opaque request identifier for traceability across logs and error envelopes.
 */
export function generateRequestId(): string {
  return `req_${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Security headers compatible with the AI Studio iframe preview host configuration.
 * Intentionally omits `X-Frame-Options: DENY` so authorized preview embedding remains functional.
 */
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}

export interface RateLimitConfig {
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly now?: () => number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterInstance {
  readonly windowMs: number;
  readonly maxRequests: number;
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  reset: () => void;
}

/**
 * Lightweight in-memory fixed-window rate limiter keyed by client IP and optional session header.
 * Note: Does NOT claim multi-instance distributed rate limiting or tenant authentication.
 */
export function createRateLimiter(config: RateLimitConfig): RateLimiterInstance {
  const buckets = new Map<string, RateBucket>();
  const nowFn = config.now ?? (() => Date.now());

  const pruneExpired = (now: number) => {
    if (buckets.size < 256) return;
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const now = nowFn();
    pruneExpired(now);

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const sessionHeader = req.header('x-patroner-session');
    const sessionPart =
      typeof sessionHeader === 'string' && sessionHeader.trim().length > 0
        ? sanitizeUntrustedText(sessionHeader, 64)
        : 'anon';
    const bucketKey = `${ip}|${sessionPart}`;

    let bucket = buckets.get(bucketKey);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + config.windowMs };
      buckets.set(bucketKey, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, config.maxRequests - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(config.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > config.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      const requestId = (res.locals.requestId as string | undefined) ?? generateRequestId();
      const envelope: ApiErrorEnvelope = {
        ok: false,
        apiVersion: 'v1',
        requestId,
        errorCode: 'RATE_LIMITED',
        providerStatus: 'RATE_LIMITED',
        operationOutcome: 'failed-operation',
        analyzedReferenceImages: false,
        message: `Rate limit exceeded. Retry after ${retryAfterSec}s.`,
        retryable: true,
        governance: SERVER_GOVERNANCE_INVARIANTS
      };
      res.status(429).json(envelope);
      return;
    }

    next();
  };

  return {
    windowMs: config.windowMs,
    maxRequests: config.maxRequests,
    middleware,
    reset: () => buckets.clear()
  };
}

export interface SafeLogRecord {
  readonly event: string;
  readonly requestId: string;
  readonly method?: string;
  readonly path?: string;
  readonly statusCode?: number;
  readonly latencyMs?: number;
  readonly providerStatus?: string;
  readonly errorCode?: string;
  readonly model?: string;
}

export type SafeLogger = (record: SafeLogRecord) => void;

/**
 * Secret-safe structured server logger: never accepts prompt content, headers, or credentials.
 */
export function defaultSafeLogger(record: SafeLogRecord): void {
  if (process.env.NODE_ENV === 'test') return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    service: 'patroner-ai-gateway',
    ...record
  });
  process.stdout.write(`${line}\n`);
}
