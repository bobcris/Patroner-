/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B0 Modular Extraction — Deterministic Canonical JSON Serialization Utilities.
 *
 * Extracted from `geometry-edit-proposal.ts` (behavior-preserving) and reused
 * across Payload v1, Payload v2, and WP-B5 Payload v3 serializers.
 *
 * Strictly pure TypeScript:
 * - Fail-closed on any non-finite numeric value (`NaN`, `Infinity`, `-Infinity`).
 * - Normalizes `-0` to `0` for byte-identical canonical JSON across runtimes.
 * - Sorts object keys lexicographically (UTF-16 code unit order) recursively.
 * - Never claims cryptographic approval or certification.
 */

export function normalizeCanonicalZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Recursively scans a JSON-serializable structure and returns the first dotted
 * path containing a non-finite number, or `null` when all numeric values are finite.
 */
export function findNonFiniteValuePath(value: unknown, currentPath: string): string | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? null : currentPath;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const bad = findNonFiniteValuePath(value[i], `${currentPath}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const bad = findNonFiniteValuePath(v, `${currentPath}.${k}`);
      if (bad) return bad;
    }
  }
  return null;
}

/**
 * Recursively produces a canonicalized copy of a JSON-compatible value with
 * lexicographically sorted keys, normalized zeros, and omitted `undefined` fields.
 */
export function canonicalizeJsonValue(value: unknown): unknown {
  if (typeof value === 'number') {
    return normalizeCanonicalZero(value);
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const k of keys) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) {
        out[k] = canonicalizeJsonValue(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Validates finiteness (fail-closed) and returns pretty-printed canonical JSON.
 */
export function stringifyDeterministicCanonicalJson(
  value: unknown,
  rootPath: string = 'payload'
): { readonly ok: true; readonly json: string } | { readonly ok: false; readonly error: string } {
  const badPath = findNonFiniteValuePath(value, rootPath);
  if (badPath) {
    return {
      ok: false,
      error: `Refused to serialize payload: non-finite numeric value at ${badPath}.`
    };
  }
  try {
    const canonical = canonicalizeJsonValue(value);
    return {
      ok: true,
      json: JSON.stringify(canonical, null, 2)
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to serialize deterministic JSON.'
    };
  }
}

/**
 * Lightweight, non-cryptographic FNV-1a 64-bit-pair revision fingerprint for UI
 * change-detection keys (NOT a cryptographic digest or approval token).
 */
export function computeNonCryptographicRevisionKey(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `rev-${partA}${partB}`;
}
