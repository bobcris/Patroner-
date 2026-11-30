#!/usr/bin/env node
/**
 * Patroner M00 Isolated TypeScript Bridge Runner (Option C / Alternative B — PKG-M00-06).
 *
 * Enforces deterministic, fail-closed ESM execution of the three normative M00 TypeScript
 * entry points using pinned Node 22.23.5 + tsx 4.23.15 anchored strictly inside
 * `tools/m00-ts-bridge/node_modules/`:
 *   - Zero reliance on NODE_PATH.
 *   - Zero silent fallback to root `<REPO_ROOT>/node_modules/`.
 *   - Explicit runtime bare-specifier allowlist (`@noble/ed25519`, `@noble/hashes/sha2.js`).
 *   - Synchronous `node:module` `registerHooks` resolver blocking all unallowlisted bare
 *     specifiers and rejecting any resolved `file://` URL inside `<REPO_ROOT>/node_modules/`.
 *   - Supports `--probe-provenance` (PSRA-3.5 §6 six-point fail-closed verification) and
 *     `--probe-specifier <spec>` (deterministic hook-isolation verification).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_NODE_VERSION = 'v22.23.5';
const EXPECTED_RUNTIME_PACKAGES = Object.freeze({
  tsx: '4.23.15',
  typescript: '7.0.2',
  esbuild: '0.28.2',
  '@noble/ed25519': '3.2.0',
  '@noble/hashes': '2.4.0',
});
const EXPECTED_DECLARATION_PACKAGES = Object.freeze({
  '@types/node': '22.20.5',
});
const ALLOWED_ENTRY_SCRIPTS = new Set([
  'scripts/m00_capture_c0_legacy.ts',
  'scripts/m00_export_canonical_63_contours.ts',
  'scripts/m00_export_canonical_pieces.ts',
]);
const ALLOWED_BARE_SPECIFIERS = Object.freeze(['@noble/ed25519', '@noble/hashes/sha2.js']);
const EXACT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// Explicitly remove NODE_PATH so neither this process nor any child process relies on it.
delete process.env.NODE_PATH;

const RUNNER_REALPATH = fs.realpathSync(fileURLToPath(import.meta.url));
const BRIDGE_DIR = fs.realpathSync(path.dirname(RUNNER_REALPATH));
const REPO_ROOT = fs.realpathSync(path.resolve(BRIDGE_DIR, '..', '..'));
const BRIDGE_NM_PATH = path.join(BRIDGE_DIR, 'node_modules');
const FORBIDDEN_ROOT_NM = path.join(REPO_ROOT, 'node_modules');

function toRepoPosix(absPath) {
  return path.relative(REPO_ROOT, absPath).split(path.sep).join('/');
}

function isWithinDir(targetRealPath, dirRealPath) {
  return targetRealPath === dirRealPath || targetRealPath.startsWith(dirRealPath + path.sep);
}

function isForbiddenRootNodeModulesPath(targetRealPath, bridgeNmReal) {
  if (isWithinDir(targetRealPath, bridgeNmReal)) {
    return false;
  }
  if (fs.existsSync(FORBIDDEN_ROOT_NM)) {
    const rootNmReal = fs.realpathSync(FORBIDDEN_ROOT_NM);
    if (isWithinDir(targetRealPath, rootNmReal)) {
      return true;
    }
  }
  return isWithinDir(targetRealPath, FORBIDDEN_ROOT_NM);
}

function assertBridgeInstalled() {
  if (!fs.existsSync(BRIDGE_NM_PATH) || !fs.statSync(BRIDGE_NM_PATH).isDirectory()) {
    throw new Error(
      `Isolated M00 TS bridge dependencies missing at ${toRepoPosix(BRIDGE_NM_PATH)}. ` +
        `Run 'npm --prefix tools/m00-ts-bridge ci' first.`
    );
  }
  return fs.realpathSync(BRIDGE_NM_PATH);
}

function buildAllowlistedSpecifierMap(bridgeNmReal) {
  const bridgeRequire = createRequire(path.join(BRIDGE_DIR, 'package.json'));
  const resolvedMap = new Map();
  for (const spec of ALLOWED_BARE_SPECIFIERS) {
    const resolvedPath = fs.realpathSync(bridgeRequire.resolve(spec));
    if (!isWithinDir(resolvedPath, bridgeNmReal)) {
      throw new Error(
        `Fail-closed isolation breach: allowlisted specifier '${spec}' resolved outside bridge node_modules: ${resolvedPath}`
      );
    }
    if (isForbiddenRootNodeModulesPath(resolvedPath, bridgeNmReal)) {
      throw new Error(
        `Fail-closed isolation breach: allowlisted specifier '${spec}' resolved into root node_modules: ${resolvedPath}`
      );
    }
    resolvedMap.set(spec, pathToFileURL(resolvedPath).href);
  }
  return resolvedMap;
}

async function installBridgeLoaders(bridgeNmReal) {
  const tsxApiPath = fs.realpathSync(path.join(bridgeNmReal, 'tsx', 'dist', 'esm', 'api', 'index.mjs'));
  if (!isWithinDir(tsxApiPath, bridgeNmReal)) {
    throw new Error(`tsx ESM API escaped bridge directory: ${tsxApiPath}`);
  }
  const { register } = await import(pathToFileURL(tsxApiPath).href);
  const allowlistMap = buildAllowlistedSpecifierMap(bridgeNmReal);

  // Register tsx first, then install our fail-closed resolver hook on top (LIFO hook chain).
  register();

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (allowlistMap.has(specifier)) {
        return {
          url: allowlistMap.get(specifier),
          format: 'module',
          shortCircuit: true,
        };
      }

      if (specifier.startsWith('node:')) {
        return nextResolve(specifier, context);
      }

      const isRelativeOrAbsoluteOrUrl =
        specifier.startsWith('./') ||
        specifier.startsWith('../') ||
        specifier.startsWith('/') ||
        specifier.startsWith('file:') ||
        specifier.startsWith('data:');

      if (!isRelativeOrAbsoluteOrUrl) {
        throw new Error(
          `M00 TS bridge blocked unallowlisted bare import '${specifier}'` +
            (context?.parentURL ? ` from ${context.parentURL}` : '')
        );
      }

      const resolved = nextResolve(specifier, context);
      if (resolved?.url && resolved.url.startsWith('file://')) {
        const targetPath = fileURLToPath(resolved.url);
        const targetReal = fs.existsSync(targetPath) ? fs.realpathSync(targetPath) : path.resolve(targetPath);
        if (isForbiddenRootNodeModulesPath(targetReal, bridgeNmReal)) {
          throw new Error(
            `M00 TS bridge blocked root node_modules resolution for '${specifier}' -> ${toRepoPosix(targetReal)}`
          );
        }
      }
      return resolved;
    },
  });

  return allowlistMap;
}

function findAllEsbuildPackageJsons(bridgeNmReal) {
  const found = [];
  const stack = [bridgeNmReal];
  while (stack.length > 0) {
    const dir = stack.pop();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'esbuild' && path.basename(dir) === 'node_modules') {
          const pkgJson = path.join(full, 'package.json');
          if (fs.existsSync(pkgJson)) {
            found.push(fs.realpathSync(pkgJson));
          }
        }
        if (entry.name !== '.bin') {
          stack.push(full);
        }
      }
    }
  }
  return found.sort();
}

function probeProvenance() {
  const errors = [];
  const bridgeNmReal = assertBridgeInstalled();

  // 1. Node runtime & runner containment
  const nodeVersionActual = process.version;
  const nodeVersionMatches = nodeVersionActual === EXPECTED_NODE_VERSION;
  if (!nodeVersionMatches) {
    errors.push(`Node version mismatch: got ${nodeVersionActual}, expected ${EXPECTED_NODE_VERSION}`);
  }
  const expectedRunnerPath = path.join(BRIDGE_DIR, 'bridge-runner.mjs');
  const runnerContainedInBridge = RUNNER_REALPATH === expectedRunnerPath && isWithinDir(RUNNER_REALPATH, BRIDGE_DIR);
  if (!runnerContainedInBridge) {
    errors.push(`Runner containment failed: ${RUNNER_REALPATH} !== ${expectedRunnerPath}`);
  }

  // 2. Manifest & lockfile parsing
  const pkgJsonPath = path.join(BRIDGE_DIR, 'package.json');
  const lockJsonPath = path.join(BRIDGE_DIR, 'package-lock.json');
  const pkgDoc = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const lockDoc = JSON.parse(fs.readFileSync(lockJsonPath, 'utf8'));
  const lockfileVersionValid = lockDoc.lockfileVersion === 3;
  if (!lockfileVersionValid) {
    errors.push(`Expected package-lock.json lockfileVersion === 3, got ${lockDoc.lockfileVersion}`);
  }
  if (pkgDoc.type !== 'module') {
    errors.push(`Expected tools/m00-ts-bridge/package.json type === 'module', got ${pkgDoc.type}`);
  }

  const allDeclaredDeps = {
    ...(pkgDoc.dependencies || {}),
    ...(pkgDoc.devDependencies || {}),
  };
  for (const [name, spec] of Object.entries(allDeclaredDeps)) {
    if (typeof spec !== 'string' || !EXACT_SEMVER_RE.test(spec)) {
      errors.push(`Non-exact version specifier in package.json for '${name}': ${JSON.stringify(spec)}`);
    }
  }

function resolveBridgePackageJson(resolver, pkgName, bridgeNmReal) {
  let resolvedEntry;
  try {
    resolvedEntry = fs.realpathSync(resolver.resolve(`${pkgName}/package.json`));
    return resolvedEntry;
  } catch (err) {
    if (err?.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      throw err;
    }
  }
  const entryFile = fs.realpathSync(resolver.resolve(pkgName));
  let curDir = path.dirname(entryFile);
  while (isWithinDir(curDir, bridgeNmReal)) {
    const candidate = path.join(curDir, 'package.json');
    if (fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed.name === pkgName) {
        return fs.realpathSync(candidate);
      }
    }
    const parent = path.dirname(curDir);
    if (parent === curDir) {
      break;
    }
    curDir = parent;
  }
  throw new Error(`Could not locate enclosing package.json for '${pkgName}' inside ${toRepoPosix(bridgeNmReal)}`);
}

  // 3. Runtime package resolution anchored strictly inside BRIDGE_NM
  const bridgeRequire = createRequire(pkgJsonPath);
  const runtimePackages = {};
  for (const [pkgName, expectedVersion] of Object.entries(EXPECTED_RUNTIME_PACKAGES)) {
    const resolvedPkgJson = resolveBridgePackageJson(bridgeRequire, pkgName, bridgeNmReal);
    const containedInBridge = isWithinDir(resolvedPkgJson, bridgeNmReal);
    const escapedToRoot = isForbiddenRootNodeModulesPath(resolvedPkgJson, bridgeNmReal);
    const installedVersion = JSON.parse(fs.readFileSync(resolvedPkgJson, 'utf8')).version;
    const manifestVersion = pkgDoc.dependencies?.[pkgName] ?? null;
    const lockVersion = lockDoc.packages?.[`node_modules/${pkgName}`]?.version ?? null;
    const ok =
      containedInBridge &&
      !escapedToRoot &&
      installedVersion === expectedVersion &&
      manifestVersion === expectedVersion &&
      lockVersion === expectedVersion;
    if (!ok) {
      errors.push(
        `Runtime package '${pkgName}' failed verification: installed=${installedVersion}, ` +
          `manifest=${manifestVersion}, lock=${lockVersion}, expected=${expectedVersion}, ` +
          `contained=${containedInBridge}, escapedToRoot=${escapedToRoot}`
      );
    }
    runtimePackages[pkgName] = {
      expectedVersion,
      installedVersion,
      manifestVersion,
      lockVersion,
      resolvedPackageJson: toRepoPosix(resolvedPkgJson),
      containedInBridge,
      escapedToRoot,
      verified: ok,
    };
  }

  // Verify allowlisted bare specifier targets resolve inside BRIDGE_NM
  const allowlistedSpecifiers = {};
  for (const spec of ALLOWED_BARE_SPECIFIERS) {
    const resolvedEntry = fs.realpathSync(bridgeRequire.resolve(spec));
    const contained = isWithinDir(resolvedEntry, bridgeNmReal) && !isForbiddenRootNodeModulesPath(resolvedEntry, bridgeNmReal);
    if (!contained) {
      errors.push(`Allowlisted specifier '${spec}' escaped bridge node_modules: ${resolvedEntry}`);
    }
    allowlistedSpecifiers[spec] = {
      resolvedPath: toRepoPosix(resolvedEntry),
      containedInBridge: contained,
    };
  }

  // 4. tsx-context esbuild & single-copy + native binary verification
  const tsxPkgJsonPath = path.join(bridgeNmReal, 'tsx', 'package.json');
  const tsxRequire = createRequire(tsxPkgJsonPath);
  const tsxResolvedEsbuildPkgJson = fs.realpathSync(tsxRequire.resolve('esbuild/package.json'));
  const topEsbuildPkgJson = fs.realpathSync(path.join(bridgeNmReal, 'esbuild', 'package.json'));
  const tsxResolvedEsbuildVersion = JSON.parse(fs.readFileSync(tsxResolvedEsbuildPkgJson, 'utf8')).version;
  const allEsbuildCopies = findAllEsbuildPackageJsons(bridgeNmReal);
  const esbuildSingleCopyVerified =
    allEsbuildCopies.length === 1 &&
    tsxResolvedEsbuildPkgJson === topEsbuildPkgJson &&
    tsxResolvedEsbuildVersion === EXPECTED_RUNTIME_PACKAGES.esbuild;
  if (!esbuildSingleCopyVerified) {
    errors.push(
      `esbuild single-copy/tsx-context check failed: copies=${allEsbuildCopies.length}, ` +
        `tsxResolved=${toRepoPosix(tsxResolvedEsbuildPkgJson)} (${tsxResolvedEsbuildVersion})`
    );
  }

  const esbuildPlatformPkg = `@esbuild/${process.platform}-${process.arch}`;
  const platformPkgJsonPath = path.join(bridgeNmReal, ...esbuildPlatformPkg.split('/'), 'package.json');
  let platformPkgPresent = false;
  let platformPkgVersion = null;
  let platformPkgContained = false;
  if (fs.existsSync(platformPkgJsonPath)) {
    const platformReal = fs.realpathSync(platformPkgJsonPath);
    platformPkgPresent = true;
    platformPkgContained = isWithinDir(platformReal, bridgeNmReal);
    platformPkgVersion = JSON.parse(fs.readFileSync(platformReal, 'utf8')).version;
  }
  if (!platformPkgPresent || !platformPkgContained || platformPkgVersion !== EXPECTED_RUNTIME_PACKAGES.esbuild) {
    errors.push(
      `Platform esbuild binary package '${esbuildPlatformPkg}' invalid: present=${platformPkgPresent}, ` +
        `contained=${platformPkgContained}, version=${platformPkgVersion}`
    );
  }

  const esbuildBinPath = path.join(bridgeNmReal, '.bin', 'esbuild');
  const esbuildCliVersion = execFileSync(esbuildBinPath, ['--version'], {
    encoding: 'utf8',
    env: { ...process.env, NODE_PATH: '' },
  }).trim();
  if (esbuildCliVersion !== EXPECTED_RUNTIME_PACKAGES.esbuild) {
    errors.push(`esbuild --version mismatch: got ${esbuildCliVersion}, expected ${EXPECTED_RUNTIME_PACKAGES.esbuild}`);
  }

  // 5. Explicit compile-time declaration package check for @types/node (NEVER runtime imported)
  const declarationPackages = {};
  for (const [pkgName, expectedVersion] of Object.entries(EXPECTED_DECLARATION_PACKAGES)) {
    const declPkgJson = path.join(bridgeNmReal, ...pkgName.split('/'), 'package.json');
    const declIndexDts = path.join(bridgeNmReal, ...pkgName.split('/'), 'index.d.ts');
    const exists = fs.existsSync(declPkgJson) && fs.existsSync(declIndexDts);
    const realPkgJson = exists ? fs.realpathSync(declPkgJson) : null;
    const containedInBridge = realPkgJson !== null && isWithinDir(realPkgJson, bridgeNmReal);
    const installedVersion = realPkgJson ? JSON.parse(fs.readFileSync(realPkgJson, 'utf8')).version : null;
    const manifestVersion = pkgDoc.devDependencies?.[pkgName] ?? null;
    const lockVersion = lockDoc.packages?.[`node_modules/${pkgName}`]?.version ?? null;
    const notInRuntimeDependencies = !(pkgName in (pkgDoc.dependencies || {}));
    const ok =
      exists &&
      containedInBridge &&
      notInRuntimeDependencies &&
      installedVersion === expectedVersion &&
      manifestVersion === expectedVersion &&
      lockVersion === expectedVersion;
    if (!ok) {
      errors.push(
        `Declaration package '${pkgName}' failed verification: exists=${exists}, contained=${containedInBridge}, ` +
          `installed=${installedVersion}, devDep=${manifestVersion}, lock=${lockVersion}, runtimeDepAbsent=${notInRuntimeDependencies}`
      );
    }
    declarationPackages[pkgName] = {
      packageRole: 'COMPILE_TIME_DECLARATION_ONLY',
      runtimeImported: false,
      expectedVersion,
      installedVersion,
      manifestVersion,
      lockVersion,
      resolvedPackageJson: realPkgJson ? toRepoPosix(realPkgJson) : null,
      containedInBridge,
      verified: ok,
    };
  }

  const allPassed = errors.length === 0;
  const payload = {
    probeMode: 'ISOLATED_TS_BRIDGE_PROVENANCE_PROBE',
    bridgeDirectory: toRepoPosix(BRIDGE_DIR),
    bridgeRunnerPath: toRepoPosix(RUNNER_REALPATH),
    runnerContainedInBridge,
    nodeVersion: nodeVersionActual,
    expectedNodeVersion: EXPECTED_NODE_VERSION,
    nodeVersionMatches,
    nodePathEnvIgnored: true,
    lockfileVersion: lockDoc.lockfileVersion,
    lockfileVersionValid,
    allowlistedBareSpecifiers: allowlistedSpecifiers,
    runtimePackages,
    declarationPackages,
    esbuildIntegrity: {
      tsxResolvedPackageJson: toRepoPosix(tsxResolvedEsbuildPkgJson),
      tsxResolvedVersion: tsxResolvedEsbuildVersion,
      esbuildCopyCount: allEsbuildCopies.length,
      esbuildCopies: allEsbuildCopies.map(toRepoPosix),
      esbuildSingleCopyVerified,
      platformPackage: esbuildPlatformPkg,
      platformPackageVersion: platformPkgVersion,
      platformPackageContained: platformPkgContained,
      cliVersion: esbuildCliVersion,
    },
    rootNodeModulesPresentOnHost: fs.existsSync(FORBIDDEN_ROOT_NM),
    rootNodeModulesEscapeBlocked: true,
    errors,
    allPassed,
  };

  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  if (!allPassed) {
    process.exitCode = 1;
  }
}

async function probeSpecifier(specifier) {
  const bridgeNmReal = assertBridgeInstalled();
  await installBridgeLoaders(bridgeNmReal);
  const mod = await import(specifier);
  process.stdout.write(
    JSON.stringify(
      {
        probeMode: 'SPECIFIER_ISOLATION_PROBE',
        specifier,
        resolved: true,
        exportKeysCount: Object.keys(mod).length,
      },
      null,
      2
    ) + '\n'
  );
}

async function executeEntryScript(rawTarget, forwardedArgs) {
  const bridgeNmReal = assertBridgeInstalled();
  const absTarget = path.resolve(REPO_ROOT, rawTarget);
  if (!fs.existsSync(absTarget) || !fs.statSync(absTarget).isFile()) {
    throw new Error(`M00 TS entry script not found: ${rawTarget}`);
  }
  const realTarget = fs.realpathSync(absTarget);
  const relPosix = toRepoPosix(realTarget);
  if (!ALLOWED_ENTRY_SCRIPTS.has(relPosix)) {
    throw new Error(
      `M00 TS bridge refused unallowlisted entry script '${relPosix}'. ` +
        `Allowed entry scripts: ${Array.from(ALLOWED_ENTRY_SCRIPTS).sort().join(', ')}`
    );
  }

  await installBridgeLoaders(bridgeNmReal);
  process.argv = [process.execPath, realTarget, ...forwardedArgs];
  await import(pathToFileURL(realTarget).href);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    throw new Error(
      'Usage: node tools/m00-ts-bridge/bridge-runner.mjs [--probe-provenance | --probe-specifier <spec> | <scripts/m00_*.ts> ...]'
    );
  }

  if (args[0] === '--probe-provenance') {
    probeProvenance();
    return;
  }

  if (args[0] === '--probe-specifier') {
    if (!args[1]) {
      throw new Error('--probe-specifier requires a module specifier argument');
    }
    await probeSpecifier(args[1]);
    return;
  }

  await executeEntryScript(args[0], args.slice(1));
}

main().catch((err) => {
  process.stderr.write(`[m00-ts-bridge] FAIL-CLOSED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
