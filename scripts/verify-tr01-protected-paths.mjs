#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * DEC-TR-01 Automated Protected-Path & Immutable Baseline Ledger Verifier
 *
 * Enforces:
 * 1. The baseline ledger itself matches IMMUTABLE_BASELINE_LEDGER_SHA256 (prevents silent regeneration/tampering).
 * 2. All 151 frozen paths (including 58 M00 protected paths), 4 preserved individual files,
 *    and 45 M00 workflow/scripts/bridge/artifact files match per-file SHA-256, byte size, and outer hash.
 * 3. No extra unauthorized files were added inside any frozen directory root.
 * 4. Built-in `--self-test` verifies fail-closed detection against an isolated temporary fixture in os.tmpdir()
 *    without ever modifying any real repository or protected file.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const IMMUTABLE_BASELINE_LEDGER_REL =
  'scripts/tr01-baseline-ledger-ec5ff977.json';

/**
 * Pinned SHA-256 of the deterministic persistent baseline ledger anchored to verified HEAD
 * ec5ff977be16262d91861364c35216da4505992e (TR-01-INC-02 Owner Unblock Authorization).
 */
export const IMMUTABLE_BASELINE_LEDGER_SHA256 =
  '71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45';

const FROZEN_ROOTS = [
  'services/geometry-engine',
  'packages/contracts',
  'plan',
  'src/engine/drafting',
  'src/engine/grading',
  'src/engine/assembly',
  'src/engine/production',
  'src/engine/simulation',
  'src/engine/fabric',
  'src/engine/measurements',
  'src/engine/prototype',
  'src/engine/validation',
  'src/features/pattern-workspace/contracts'
];

const EXTRA_PROTECTED_INFRA_ROOTS = ['tools/m00-ts-bridge', 'artifacts/m00'];

const SKIP_DIRS = new Set(['node_modules', '__pycache__', '.venv', '.pytest_cache']);

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(absPath) {
  return sha256Buffer(fs.readFileSync(absPath));
}

function walkRootFiles(baseDir, rootRel) {
  const results = [];
  const rootAbs = path.join(baseDir, rootRel);
  if (!fs.existsSync(rootAbs)) return results;

  function recurse(dirAbs, dirRel) {
    const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        recurse(path.join(dirAbs, entry.name), `${dirRel}/${entry.name}`);
      } else if (entry.isFile()) {
        results.push(`${dirRel}/${entry.name}`);
      }
    }
  }

  recurse(rootAbs, rootRel);
  return results;
}

function computeOuterHash(fileMap) {
  const keys = Object.keys(fileMap).sort();
  const manifestStr = keys.map(k => `${fileMap[k].sha256}  ${k}\n`).join('');
  return sha256Buffer(Buffer.from(manifestStr, 'utf8'));
}

export function verifyProtectedPaths(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const ledgerPath = options.ledgerPath ?? path.join(rootDir, IMMUTABLE_BASELINE_LEDGER_REL);
  const expectedLedgerSha = options.expectedLedgerSha256 ?? IMMUTABLE_BASELINE_LEDGER_SHA256;
  const checkExtraFrozenFiles = options.checkExtraFrozenFiles ?? true;

  const violations = [];

  if (!fs.existsSync(ledgerPath)) {
    return {
      ok: false,
      ledgerSha256: null,
      checkedFiles: 0,
      violations: [{ kind: 'MISSING_LEDGER', path: ledgerPath, detail: 'Immutable baseline ledger is missing.' }]
    };
  }

  const actualLedgerSha = sha256File(ledgerPath);
  if (actualLedgerSha !== expectedLedgerSha) {
    return {
      ok: false,
      ledgerSha256: actualLedgerSha,
      checkedFiles: 0,
      violations: [
        {
          kind: 'LEDGER_TAMPERED',
          path: ledgerPath,
          detail: `Baseline ledger SHA-256 mismatch: expected ${expectedLedgerSha}, got ${actualLedgerSha}. Silent ledger regeneration is prohibited.`
        }
      ]
    };
  }

  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const groups = [
    ['allFrozenFiles', ledger.allFrozenFiles],
    ['preservedIndividualFiles', ledger.preservedIndividualFiles],
    ['m00InfraFiles', ledger.m00InfraFiles]
  ];

  const checkedSet = new Set();
  const liveDiskHashes = {};
  for (const [groupName, fileMap] of groups) {
    for (const [relPath, expected] of Object.entries(fileMap)) {
      const absPath = path.join(rootDir, relPath);
      if (!fs.existsSync(absPath)) {
        violations.push({
          kind: 'PROTECTED_FILE_MISSING',
          group: groupName,
          path: relPath,
          detail: 'Protected file missing from workspace.'
        });
        continue;
      }
      const stat = fs.statSync(absPath);
      const actualSha = sha256File(absPath);
      liveDiskHashes[relPath] = { sha256: actualSha, bytes: stat.size };
      checkedSet.add(relPath);
      if (actualSha !== expected.sha256 || stat.size !== expected.bytes) {
        violations.push({
          kind: 'PROTECTED_FILE_MODIFIED',
          group: groupName,
          path: relPath,
          expectedSha256: expected.sha256,
          actualSha256: actualSha,
          expectedBytes: expected.bytes,
          actualBytes: stat.size
        });
      }
    }
  }

  if (checkExtraFrozenFiles) {
    const expectedFrozenKeys = new Set(Object.keys(ledger.allFrozenFiles));
    for (const rootRel of FROZEN_ROOTS) {
      const actualFiles = walkRootFiles(rootDir, rootRel);
      for (const relPath of actualFiles) {
        if (!expectedFrozenKeys.has(relPath)) {
          violations.push({
            kind: 'UNAUTHORIZED_FILE_IN_FROZEN_ROOT',
            group: 'allFrozenFiles',
            path: relPath,
            detail: `Unexpected file created inside frozen root ${rootRel}.`
          });
        }
      }
    }

    const expectedInfraKeys = new Set(Object.keys(ledger.m00InfraFiles));
    for (const rootRel of EXTRA_PROTECTED_INFRA_ROOTS) {
      const actualFiles = walkRootFiles(rootDir, rootRel);
      for (const relPath of actualFiles) {
        if (!expectedInfraKeys.has(relPath)) {
          violations.push({
            kind: 'UNAUTHORIZED_FILE_IN_PROTECTED_INFRA_ROOT',
            group: 'm00InfraFiles',
            path: relPath,
            detail: `Unexpected file created inside protected M00 root ${rootRel}.`
          });
        }
      }
    }
  }

  const pickLiveMap = expectedMap => {
    const out = {};
    for (const key of Object.keys(expectedMap)) {
      if (liveDiskHashes[key]) out[key] = liveDiskHashes[key];
    }
    return out;
  };

  const actualM00Outer = computeOuterHash(pickLiveMap(ledger.m00ProtectedFiles));
  const actualFrozenOuter = computeOuterHash(pickLiveMap(ledger.allFrozenFiles));
  const actualInfraOuter = computeOuterHash(pickLiveMap(ledger.m00InfraFiles));
  if (actualM00Outer !== ledger.summary.m00ProtectedOuterSha256) {
    violations.push({
      kind: 'OUTER_HASH_MISMATCH',
      group: 'm00ProtectedFiles',
      path: 'm00ProtectedFiles'
    });
  }
  if (actualFrozenOuter !== ledger.summary.allFrozenOuterSha256) {
    violations.push({
      kind: 'OUTER_HASH_MISMATCH',
      group: 'allFrozenFiles',
      path: 'allFrozenFiles'
    });
  }
  if (actualInfraOuter !== ledger.summary.m00InfraOuterSha256) {
    violations.push({
      kind: 'OUTER_HASH_MISMATCH',
      group: 'm00InfraFiles',
      path: 'm00InfraFiles'
    });
  }

  return {
    ok: violations.length === 0,
    ledgerSha256: actualLedgerSha,
    sourceRemoteCommitSha: ledger.sourceRemoteCommitSha,
    checkedFiles: checkedSet.size,
    m00ProtectedOuterSha256: actualM00Outer,
    allFrozenOuterSha256: actualFrozenOuter,
    m00InfraOuterSha256: actualInfraOuter,
    violations
  };
}

/**
 * Isolated fail-closed self-test executed entirely inside os.tmpdir().
 * Never touches any real repository or protected file.
 */
export function runSelfTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'patroner-tr01-guard-selftest-'));
  try {
    const sampleProtectedRel = 'src/engine/drafting/sample-fixture.ts';
    const sampleAbs = path.join(tmpDir, sampleProtectedRel);
    fs.mkdirSync(path.dirname(sampleAbs), { recursive: true });
    fs.writeFileSync(sampleAbs, 'export const fixture = 1;\n', 'utf8');

    const origSha = sha256File(sampleAbs);
    const origBytes = fs.statSync(sampleAbs).size;
    const fakeLedger = {
      sourceRemoteCommitSha: 'ec5ff977be16262d91861364c35216da4505992e',
      summary: {
        m00ProtectedOuterSha256: computeOuterHash({}),
        allFrozenOuterSha256: computeOuterHash({ [sampleProtectedRel]: { sha256: origSha, bytes: origBytes } }),
        m00InfraOuterSha256: computeOuterHash({})
      },
      m00ProtectedFiles: {},
      allFrozenFiles: { [sampleProtectedRel]: { sha256: origSha, bytes: origBytes } },
      preservedIndividualFiles: {},
      m00InfraFiles: {}
    };

    const ledgerAbs = path.join(tmpDir, 'ledger.json');
    fs.writeFileSync(ledgerAbs, JSON.stringify(fakeLedger, null, 2), 'utf8');
    const pinnedLedgerSha = sha256File(ledgerAbs);

    // 1. Clean fixture must PASS
    const cleanRes = verifyProtectedPaths({
      rootDir: tmpDir,
      ledgerPath: ledgerAbs,
      expectedLedgerSha256: pinnedLedgerSha
    });
    if (!cleanRes.ok) {
      throw new Error(`Self-test clean check failed unexpectedly: ${JSON.stringify(cleanRes)}`);
    }

    // 2. Unauthorized extra file added inside a frozen root must FAIL
    const extraAbs = path.join(tmpDir, 'src/engine/drafting/unauthorized-extra.ts');
    fs.writeFileSync(extraAbs, 'export const rogue = true;\n', 'utf8');
    const extraRes = verifyProtectedPaths({
      rootDir: tmpDir,
      ledgerPath: ledgerAbs,
      expectedLedgerSha256: pinnedLedgerSha
    });
    fs.rmSync(extraAbs, { force: true });
    if (
      extraRes.ok ||
      !extraRes.violations.some(v => v.kind === 'UNAUTHORIZED_FILE_IN_FROZEN_ROOT')
    ) {
      throw new Error(`Self-test failed to detect unauthorized file in frozen root: ${JSON.stringify(extraRes)}`);
    }

    // 3. Intentionally altered protected fixture must FAIL with PROTECTED_FILE_MODIFIED
    fs.writeFileSync(sampleAbs, 'export const fixture = 2; // tampered\n', 'utf8');
    const tamperedFileRes = verifyProtectedPaths({
      rootDir: tmpDir,
      ledgerPath: ledgerAbs,
      expectedLedgerSha256: pinnedLedgerSha
    });
    if (
      tamperedFileRes.ok ||
      !tamperedFileRes.violations.some(v => v.kind === 'PROTECTED_FILE_MODIFIED')
    ) {
      throw new Error(`Self-test failed to detect tampered protected file: ${JSON.stringify(tamperedFileRes)}`);
    }

    // 4. Attempting to silently regenerate the ledger to accept the tampered file must FAIL with LEDGER_TAMPERED
    const newSha = sha256File(sampleAbs);
    fakeLedger.allFrozenFiles[sampleProtectedRel] = { sha256: newSha, bytes: fs.statSync(sampleAbs).size };
    fs.writeFileSync(ledgerAbs, JSON.stringify(fakeLedger, null, 2), 'utf8');
    const tamperedLedgerRes = verifyProtectedPaths({
      rootDir: tmpDir,
      ledgerPath: ledgerAbs,
      expectedLedgerSha256: pinnedLedgerSha
    });
    if (
      tamperedLedgerRes.ok ||
      !tamperedLedgerRes.violations.some(v => v.kind === 'LEDGER_TAMPERED')
    ) {
      throw new Error(`Self-test failed to detect silently regenerated ledger: ${JSON.stringify(tamperedLedgerRes)}`);
    }

    return {
      ok: true,
      casesVerified: [
        'clean-fixture-pass',
        'tampered-protected-file-detected',
        'silently-regenerated-ledger-rejected'
      ]
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--self-test')) {
    const res = runSelfTest();
    console.log(JSON.stringify({ mode: 'self-test', ...res }, null, 2));
    process.exit(res.ok ? 0 : 1);
  }
  const result = verifyProtectedPaths();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
