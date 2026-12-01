/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FOCUSABLE_SELECTOR,
  computeNextFocusIndex
} from '../../../hooks/useFocusTrap';
import { formatWorkspaceAnnouncement } from '../LiveRegionAnnouncer';
import {
  PATRONER_THEME_STORAGE_KEY,
  getThemeLabel,
  resolveInitialTheme,
  toggleThemeMode
} from '../ThemeToggleButton';
import { shouldActivateClothPinShortcut } from '../VisualStudioShell';
import {
  IMMUTABLE_BASELINE_LEDGER_SHA256,
  runSelfTest,
  verifyProtectedPaths
} from '../../../../scripts/verify-tr01-protected-paths.mjs';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readCodeOnly(relPath: string): string {
  return readFile(relPath)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '');
}

test('TR-01-INC-01: useFocusTrap pure cyclic focus index wraps forward and backward', () => {
  assert.equal(computeNextFocusIndex(0, 0, false), -1);
  assert.equal(computeNextFocusIndex(0, 4, false), 1);
  assert.equal(computeNextFocusIndex(3, 4, false), 0);
  assert.equal(computeNextFocusIndex(0, 4, true), 3);
  assert.equal(computeNextFocusIndex(2, 4, true), 1);
  assert.equal(computeNextFocusIndex(-1, 4, false), 0);
  assert.equal(computeNextFocusIndex(-1, 4, true), 3);
  assert.equal(computeNextFocusIndex(9, 4, false), 0);
  assert.ok(FOCUSABLE_SELECTOR.includes('button:not([disabled])'));
  assert.ok(FOCUSABLE_SELECTOR.includes('input:not([disabled])'));
  assert.ok(FOCUSABLE_SELECTOR.includes('[tabindex]:not([tabindex="-1"])'));
});

test('TR-01-INC-01: LiveRegionAnnouncer formats environment, split-view, and custom messages', () => {
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'creative-studio',
      splitView2d3d: false,
      activeTool: 'select'
    }),
    'Creative Studio active. Selected tool: select.'
  );
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'pattern-atelier',
      splitView2d3d: false,
      activeTool: 'measure'
    }),
    'Pattern Atelier active. Selected tool: measure.'
  );
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'simulation-3d',
      splitView2d3d: false,
      activeTool: 'cloth-pin'
    }),
    '3D Simulation active. Selected tool: cloth-pin.'
  );
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'production',
      splitView2d3d: false,
      activeTool: 'inspect'
    }),
    'Production Workbench active. Selected tool: inspect.'
  );
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'pattern-atelier',
      splitView2d3d: true,
      activeTool: 'cloth-pin'
    }),
    '2D Pattern Atelier and 3D Simulation Split View active. Selected tool: cloth-pin.'
  );
  assert.equal(
    formatWorkspaceAnnouncement({
      canonicalEnvironment: 'creative-studio',
      splitView2d3d: false,
      activeTool: 'select',
      customMessage: '  Theme switched to Studio Dark.  '
    }),
    'Theme switched to Studio Dark.'
  );
});

test('TR-01-INC-01: ThemeToggleButton helpers resolve and toggle ephemeral workspace theme', () => {
  assert.equal(PATRONER_THEME_STORAGE_KEY, 'patroner-ui-theme');
  assert.equal(resolveInitialTheme(null, false), 'atelier-light');
  assert.equal(resolveInitialTheme(null, true), 'studio-dark');
  assert.equal(resolveInitialTheme('studio-dark', false), 'studio-dark');
  assert.equal(resolveInitialTheme('atelier-light', true), 'atelier-light');
  assert.equal(resolveInitialTheme('invalid-value', false), 'atelier-light');
  assert.equal(toggleThemeMode('atelier-light'), 'studio-dark');
  assert.equal(toggleThemeMode('studio-dark'), 'atelier-light');
  assert.equal(getThemeLabel('atelier-light'), 'Atelier Light');
  assert.equal(getThemeLabel('studio-dark'), 'Studio Dark');
});

test('TR-01-INC-01: P shortcut activates cloth-pin only in 3D/split view and never in text inputs', () => {
  const plainP = { key: 'p', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const upperP = { key: 'P', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

  // Allowed in simulation-3d and splitView2d3d
  assert.equal(
    shouldActivateClothPinShortcut(plainP, {
      canonicalEnvironment: 'simulation-3d',
      splitView2d3d: false,
      isTextInputFocused: false,
      commandPaletteOpen: false
    }),
    true
  );
  assert.equal(
    shouldActivateClothPinShortcut(upperP, {
      canonicalEnvironment: 'pattern-atelier',
      splitView2d3d: true,
      isTextInputFocused: false,
      commandPaletteOpen: false
    }),
    true
  );

  // Rejected when focused inside text input or command palette open
  assert.equal(
    shouldActivateClothPinShortcut(plainP, {
      canonicalEnvironment: 'simulation-3d',
      splitView2d3d: false,
      isTextInputFocused: true,
      commandPaletteOpen: false
    }),
    false
  );
  assert.equal(
    shouldActivateClothPinShortcut(plainP, {
      canonicalEnvironment: 'simulation-3d',
      splitView2d3d: false,
      isTextInputFocused: false,
      commandPaletteOpen: true
    }),
    false
  );

  // Rejected with modifier keys
  assert.equal(
    shouldActivateClothPinShortcut(
      { ...plainP, ctrlKey: true },
      {
        canonicalEnvironment: 'simulation-3d',
        splitView2d3d: false,
        isTextInputFocused: false,
        commandPaletteOpen: false
      }
    ),
    false
  );
  assert.equal(
    shouldActivateClothPinShortcut(
      { ...plainP, metaKey: true },
      {
        canonicalEnvironment: 'simulation-3d',
        splitView2d3d: false,
        isTextInputFocused: false,
        commandPaletteOpen: false
      }
    ),
    false
  );
  assert.equal(
    shouldActivateClothPinShortcut(
      { ...plainP, altKey: true },
      {
        canonicalEnvironment: 'simulation-3d',
        splitView2d3d: false,
        isTextInputFocused: false,
        commandPaletteOpen: false
      }
    ),
    false
  );

  // Rejected in non-3D environments when split view is off
  for (const env of ['creative-studio', 'pattern-atelier', 'production'] as const) {
    assert.equal(
      shouldActivateClothPinShortcut(plainP, {
        canonicalEnvironment: env,
        splitView2d3d: false,
        isTextInputFocused: false,
        commandPaletteOpen: false
      }),
      false,
      `P must not fire in ${env} without splitView2d3d`
    );
  }
});

test('TR-01-INC-01: Security, accessibility, lazy-loading, and touch-target structural contracts', () => {
  const threeAdapter = readCodeOnly('src/features/simulation-3d/runtime/ThreeRendererAdapter.ts');
  assert.equal(threeAdapter.includes('innerHTML'), false, 'ThreeRendererAdapter must not use innerHTML');
  assert.ok(
    threeAdapter.includes('replaceChildren(renderer.domElement)'),
    'ThreeRendererAdapter must mount canvas via replaceChildren()'
  );

  const css = readFile('src/index.css');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'index.css must respect prefers-reduced-motion');
  assert.ok(css.includes('pointer: coarse'), 'index.css must support coarse-pointer touch targets');
  assert.ok(css.includes('[data-theme="studio-dark"]'), 'index.css must define Studio Dark tokens');
  assert.ok(css.includes('[data-theme="atelier-light"]'), 'index.css must define Atelier Light tokens');
  assert.ok(css.includes('.skip-to-workspace-link'), 'index.css must style skip-to-workspace link');

  const app = readCodeOnly('src/App.tsx');
  assert.ok(app.includes("import { CreativeStudioWorkspace }"), 'CreativeStudioWorkspace stays eager for instant entry');
  assert.ok(app.includes("import('./features/pattern-workspace/PatternWorkspace')"), 'PatternWorkspace must be lazy-loaded');
  assert.ok(app.includes("import('./features/simulation-3d/Simulation3DWorkspace')"), 'Simulation3DWorkspace must be lazy-loaded');
  assert.ok(app.includes("import('./features/production/ProductionWorkspace')"), 'ProductionWorkspace must be lazy-loaded');
  assert.ok(app.includes("import('./features/production/ProductionOverview')"), 'ProductionOverview must be lazy-loaded');

  const shell = readCodeOnly('src/components/studio-shell/VisualStudioShell.tsx');
  assert.ok(shell.includes('<LiveRegionAnnouncer'), 'VisualStudioShell must mount LiveRegionAnnouncer');
  assert.ok(shell.includes('skip-to-workspace-link'), 'VisualStudioShell must render skip-to-workspace link');
  assert.ok(shell.includes('id="workspace-stage-main"'), 'VisualStudioShell must expose #workspace-stage-main target');
  assert.ok(shell.includes("import('./CommandPalette')"), 'CommandPalette must be lazy-loaded on demand');

  const palette = readCodeOnly('src/components/studio-shell/CommandPalette.tsx');
  assert.ok(palette.includes('useFocusTrap('), 'CommandPalette must use useFocusTrap');
  assert.ok(palette.includes('restoreFocusOnClose: true'), 'CommandPalette must restore focus on close');
  assert.ok(palette.includes('Cloth Pin'), 'CommandPalette help must document P Cloth Pin shortcut');

  const topBar = readCodeOnly('src/components/studio-shell/StudioTopBar.tsx');
  assert.ok(topBar.includes('<ThemeToggleButton'), 'StudioTopBar must mount ThemeToggleButton');

  const rail = readCodeOnly('src/components/studio-shell/ContextualToolRail.tsx');
  assert.ok(rail.includes('tr01-tool-rail'), 'ContextualToolRail must include tr01-tool-rail class');
  assert.ok(rail.includes('tr01-tool-btn'), 'ContextualToolRail must include tr01-tool-btn class');
  assert.ok(rail.includes('border-e') && rail.includes('start-full'), 'ContextualToolRail must use RTL logical positioning');
});

test('TR-01-INC-01: Immutable baseline ledger verifier self-test and 200-file protected-path parity pass', () => {
  assert.equal(IMMUTABLE_BASELINE_LEDGER_SHA256.length, 64);

  const selfTestResult = runSelfTest();
  assert.equal(selfTestResult.ok, true);
  assert.deepEqual(selfTestResult.casesVerified, [
    'clean-fixture-pass',
    'tampered-protected-file-detected',
    'silently-regenerated-ledger-rejected'
  ]);

  const workspaceResult = verifyProtectedPaths({ rootDir: ROOT });
  assert.equal(workspaceResult.ok, true, `Protected path violations: ${JSON.stringify(workspaceResult.violations)}`);
  assert.equal(workspaceResult.checkedFiles, 200);
  assert.equal(workspaceResult.violations.length, 0);
});

test('TR-01-INC-01: Production bundle keeps initial entry <= 1,500 KiB and defers Three.js chunk (when dist exists)', t => {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  const distAssetsDir = path.join(ROOT, 'dist', 'assets');
  if (!fs.existsSync(distIndex) || !fs.existsSync(distAssetsDir)) {
    t.skip('dist/ not built yet; run npm run build before bundle assertion');
    return;
  }

  const indexHtml = fs.readFileSync(distIndex, 'utf8');
  const entryMatch = indexHtml.match(/<script[^>]+src="\/assets\/(index-[^"]+\.js)"/);
  assert.ok(entryMatch, 'dist/index.html must reference an index-*.js entry bundle');
  const entryFile = entryMatch[1];
  const entryAbs = path.join(distAssetsDir, entryFile);
  const entryBytes = fs.statSync(entryAbs).size;
  const maxEntryBytes = 1500 * 1024;
  assert.ok(
    entryBytes <= maxEntryBytes,
    `Initial entry bundle ${entryFile} is ${(entryBytes / 1024).toFixed(1)} KiB, exceeding 1,500 KiB budget`
  );

  const assetFiles = fs.readdirSync(distAssetsDir);
  const threeChunk = assetFiles.find(f => /^three-vendor-.*\.js$/.test(f));
  assert.ok(threeChunk, 'three-vendor-*.js chunk must exist in dist/assets/');

  assert.equal(
    indexHtml.includes(threeChunk),
    false,
    `dist/index.html must not eagerly preload or load ${threeChunk} on initial entry`
  );

  const entrySource = fs.readFileSync(entryAbs, 'utf8');
  const staticThreeImport = new RegExp(`from\\s*["']\\.\\/${threeChunk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`);
  assert.equal(
    staticThreeImport.test(entrySource),
    false,
    `Entry chunk ${entryFile} must not statically import ${threeChunk}`
  );
});
