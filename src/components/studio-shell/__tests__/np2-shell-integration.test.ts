/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readCodeOnly(relPath: string): string {
  return readSrc(relPath)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '');
}

test('NP2-W4/W5: ProductionPackagePanel keeps its single authoritative mount strictly inside ProductionOverview.tsx', () => {
  const nonOverviewFiles = [
    'src/features/production/ProductionWorkspace.tsx',
    'src/features/production/ProductionNavigatorDrawer.tsx',
    'src/features/production/ProductionInspectorSection.tsx',
    'src/components/studio-shell/VisualStudioShell.tsx',
    'src/components/studio-shell/ContextualInspector.tsx',
    'src/components/studio-shell/CollapsibleBottomDock.tsx'
  ];

  for (const rel of nonOverviewFiles) {
    const content = readCodeOnly(rel);
    assert.equal(
      content.includes('ProductionPackagePanel'),
      false,
      `${rel} must never mount ProductionPackagePanel directly`
    );
  }

  const overview = readSrc('src/features/production/ProductionOverview.tsx');
  assert.ok(overview.includes('<ProductionPackagePanel'), 'ProductionOverview.tsx must retain authoritative mount');
});

test('NP2-W3: 3D simulation avoids SharedArrayBuffer and avoids backdrop-blur over WebGL canvas', () => {
  const simFiles = [
    'src/features/simulation-3d/worker/cloth-sim.worker.ts',
    'src/features/simulation-3d/worker/cloth-sim-kernel.ts',
    'src/features/simulation-3d/runtime/WorkerClothSolverAdapter.ts',
    'src/features/simulation-3d/runtime/ThreeRendererAdapter.ts',
    'src/features/simulation-3d/Simulation3DWorkspace.tsx',
    'src/features/simulation-3d/SimulationTransportHud.tsx'
  ];

  for (const rel of simFiles) {
    const content = readCodeOnly(rel);
    assert.equal(
      content.includes('SharedArrayBuffer'),
      false,
      `${rel} must not depend on SharedArrayBuffer / COOP-COEP`
    );
  }

  const hud = readCodeOnly('src/features/simulation-3d/SimulationTransportHud.tsx');
  const workspace = readCodeOnly('src/features/simulation-3d/Simulation3DWorkspace.tsx');
  assert.equal(hud.includes('backdrop-blur'), false, 'Transport HUD must not use backdrop-blur over WebGL');
  assert.equal(workspace.includes('backdrop-blur'), false, '3D workspace overlays must not use backdrop-blur over WebGL');
});

test('NP2-W5: ContextualInspector excludes raw digest terms and VisualStudioShell preserves authority disclosures', () => {
  const inspector = readSrc('src/components/studio-shell/ContextualInspector.tsx');
  const stripped = inspector.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
  assert.equal(stripped.includes('canonicalContentDigest'), false);
  assert.equal(stripped.includes('sha256'), false);
  assert.equal(stripped.includes('SHA-256'), false);

  const shell = readSrc('src/components/studio-shell/VisualStudioShell.tsx');
  assert.ok(shell.includes('C0-Legacy TypeScript Prototype Geometry'));
  assert.ok(shell.includes('Physical AC-09 Validation Pending'));
  assert.ok(shell.includes('isProductionReady: false'));
  assert.ok(shell.includes('Split2D3DWorkspace'));
  assert.ok(shell.includes('CommandPalette'));
  assert.ok(shell.includes('UnifiedBottomStatusBar'));
});
