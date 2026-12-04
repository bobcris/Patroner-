/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_GOVERNANCE_INVARIANTS,
  ADMIN_MODULE_REGISTRY,
  DATASET_ATELIER_ENTRY_POINTS,
  DATASET_ATELIER_SUBMODULES,
  EVIDENCE_INTEGRITY_PRINCIPLES,
  EVIDENCE_LEVEL_DEFINITIONS,
  PGQ_001_DATASET_IDENTITY,
  buildAdminBreadcrumbs,
  formatAdminPath,
  getActiveAdminModules,
  getPlannedAdminModules,
  parseAdminPath
} from '../admin-registry';
import {
  createInitialViewportState,
  viewportInteractionReducer
} from '../../../state/ViewportInteractionContext';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('AD-01 / PF-01: Extensible administrative module registry separates active vs planned modules honestly', () => {
  assert.equal(ADMIN_MODULE_REGISTRY.length, 6);

  const active = getActiveAdminModules();
  const planned = getPlannedAdminModules();

  assert.deepEqual(
    active.map(m => m.id),
    ['platform-overview', 'dataset-atelier', 'user-access']
  );
  assert.deepEqual(
    planned.map(m => m.id),
    ['ai-system-ops', 'governance-audit', 'platform-config']
  );

  for (const mod of planned) {
    assert.ok(
      mod.unavailableReason && mod.unavailableReason.trim().length > 0,
      `Planned module ${mod.id} must declare an explicit unavailableReason`
    );
  }

  const userAccess = ADMIN_MODULE_REGISTRY.find(m => m.id === 'user-access');
  assert.equal(userAccess?.status, 'active');
  assert.ok(userAccess?.summary.includes('PF-02'));
});

test('AD-01 / DA-MASTER-01: Dataset Atelier activates all 9 operational sub-modules defaulting to Graph Workspace', () => {
  assert.equal(DATASET_ATELIER_SUBMODULES.length, 9);
  assert.equal(DATASET_ATELIER_SUBMODULES[0].id, 'graph-workspace');
  assert.equal(DATASET_ATELIER_SUBMODULES[0].status, 'active');

  assert.deepEqual(
    DATASET_ATELIER_SUBMODULES.map(s => s.id),
    [
      'graph-workspace',
      'dataset-gallery',
      'garment-registry',
      'visual-capture-studio',
      'technical-pattern-vault',
      'annotation-workspace',
      'review-adjudication',
      'dataset-dashboard',
      'benchmark-laboratory'
    ]
  );

  for (const sub of DATASET_ATELIER_SUBMODULES) {
    assert.equal(sub.status, 'active');
  }
});

test('AD-01: Dataset Atelier landing exposes all 8 required entry-point sections', () => {
  assert.equal(DATASET_ATELIER_ENTRY_POINTS.length, 8);
  assert.deepEqual(
    DATASET_ATELIER_ENTRY_POINTS.map(e => e.title),
    [
      'Dataset Overview',
      'Dataset Registry',
      'Garment Records',
      'Visual Evidence',
      'Technical Pattern Vault',
      'Human Review',
      'Adjudication',
      'Benchmark Preparation'
    ]
  );

  assert.equal(DATASET_ATELIER_ENTRY_POINTS[0].status, 'active');
  for (const entry of DATASET_ATELIER_ENTRY_POINTS.slice(1)) {
    assert.equal(entry.status, 'planned');
    assert.ok(entry.unavailableDetail && entry.unavailableDetail.length > 0);
  }
});

test('AD-01: PGQ-001 dataset identity is accurate and enforces zero-fabrication invariants', () => {
  assert.equal(PGQ_001_DATASET_IDENTITY.datasetId, 'PGQ-001');
  assert.equal(PGQ_001_DATASET_IDENTITY.datasetName, 'PATRONER OWNED GARMENT BENCHMARK');
  assert.equal(PGQ_001_DATASET_IDENTITY.version, '1.0');
  assert.match(PGQ_001_DATASET_IDENTITY.purpose, /human-reviewed, rights-cleared reference dataset/i);

  // Strict zero-fabrication counts
  assert.deepEqual(PGQ_001_DATASET_IDENTITY.recordCounts, {
    registeredGarments: 0,
    authorizedPhotographs: 0,
    technicalPatternFiles: 0,
    humanAnnotations: 0,
    adjudicatedCases: 0,
    completedEvaluations: 0
  });

  // Five explicit truthful readiness prerequisites
  assert.equal(PGQ_001_DATASET_IDENTITY.readinessChecklist.length, 5);
  assert.deepEqual(
    PGQ_001_DATASET_IDENTITY.readinessChecklist.map(r => r.stateLabel),
    [
      'Not yet established',
      'Not yet established',
      'Not verified',
      'Not completed',
      'Not established'
    ]
  );
});

test('AD-01: Evidence separation model cleanly defines E1, E2, E3 and core integrity principles', () => {
  assert.deepEqual(
    EVIDENCE_LEVEL_DEFINITIONS.map(e => e.code),
    ['E1', 'E2', 'E3']
  );
  for (const level of EVIDENCE_LEVEL_DEFINITIONS) {
    assert.equal(level.currentItemCount, 0);
  }
  assert.equal(EVIDENCE_INTEGRITY_PRINCIPLES.length, 4);
  const combined = EVIDENCE_INTEGRITY_PRINCIPLES.map(p => `${p.contrastPair} ${p.rule}`).join(' ');
  assert.match(combined, /Original Evidence vs\. AI Interpretation/);
  assert.match(combined, /Human Annotations vs\. Model Output/);
  assert.match(combined, /Original Production Pattern vs\. AI Reconstruction/);
});

test('AD-01: URL path parsing, formatting, and breadcrumbs work deterministically', () => {
  assert.equal(parseAdminPath('/'), null);
  assert.equal(parseAdminPath('/creative-studio'), null);

  assert.deepEqual(parseAdminPath('/admin'), { moduleId: 'platform-overview' });
  assert.deepEqual(parseAdminPath('/admin/overview'), { moduleId: 'platform-overview' });
  assert.deepEqual(parseAdminPath('/admin/dataset-atelier'), {
    moduleId: 'dataset-atelier',
    subModuleId: 'graph-workspace'
  });
  assert.deepEqual(parseAdminPath('/admin/dataset-atelier/dataset-dashboard'), {
    moduleId: 'dataset-atelier',
    subModuleId: 'dataset-dashboard'
  });
  assert.deepEqual(parseAdminPath('/admin/dataset-atelier/garment-registry'), {
    moduleId: 'dataset-atelier',
    subModuleId: 'garment-registry'
  });
  assert.deepEqual(parseAdminPath('/admin/user-access'), {
    moduleId: 'user-access'
  });

  const unknown = parseAdminPath('/admin/nonexistent-route');
  assert.equal(unknown?.unknownPath, '/admin/nonexistent-route');

  assert.equal(formatAdminPath({ moduleId: 'platform-overview' }), '/admin');
  assert.equal(
    formatAdminPath({ moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' }),
    '/admin/dataset-atelier'
  );
  assert.equal(
    formatAdminPath({ moduleId: 'dataset-atelier', subModuleId: 'technical-pattern-vault' }),
    '/admin/dataset-atelier/technical-pattern-vault'
  );

  const overviewCrumbs = buildAdminBreadcrumbs({ moduleId: 'platform-overview' });
  assert.deepEqual(
    overviewCrumbs.map(c => c.label),
    ['Administration', 'Platform Overview']
  );

  const subCrumbs = buildAdminBreadcrumbs({
    moduleId: 'dataset-atelier',
    subModuleId: 'benchmark-laboratory'
  });
  assert.deepEqual(
    subCrumbs.map(c => c.label),
    ['Administration', 'Dataset Atelier', 'Benchmark Laboratory']
  );
  assert.equal(subCrumbs[2].isCurrent, true);
});

test('AD-01: Orthogonal admin surface state preserves 4 canonical workspaces and exits cleanly on environment switch', () => {
  let state = createInitialViewportState({ initialEnvironment: 'creative-studio' });
  assert.equal(state.activeSurface, 'workspace');
  assert.equal(state.activeEnvironment, 'creative-studio');

  // Open Administration Dashboard directly to Dataset Atelier
  state = viewportInteractionReducer(state, {
    type: 'OPEN_ADMIN_DASHBOARD',
    route: { moduleId: 'dataset-atelier', subModuleId: 'dataset-dashboard' }
  });
  assert.equal(state.activeSurface, 'admin');
  assert.equal(state.adminRoute.moduleId, 'dataset-atelier');
  assert.equal(state.activeEnvironment, 'creative-studio');

  // Switching back to the SAME canonical environment ('creative-studio') must exit admin mode
  state = viewportInteractionReducer(state, {
    type: 'SET_ENVIRONMENT',
    environment: 'creative-studio'
  });
  assert.equal(state.activeSurface, 'workspace');
  assert.equal(state.activeEnvironment, 'creative-studio');

  // Re-open admin, navigate to planned sub-module, then close cleanly
  state = viewportInteractionReducer(state, {
    type: 'SET_ADMIN_ROUTE',
    route: { moduleId: 'dataset-atelier', subModuleId: 'visual-capture-studio' }
  });
  assert.equal(state.activeSurface, 'admin');
  assert.equal(state.adminRoute.subModuleId, 'visual-capture-studio');

  state = viewportInteractionReducer(state, { type: 'CLOSE_ADMIN_DASHBOARD' });
  assert.equal(state.activeSurface, 'workspace');
});

test('AD-01: Governance invariants and existing design-system integration remain intact', () => {
  const byId = new Map(ADMIN_GOVERNANCE_INVARIANTS.map(i => [i.id, i.status]));
  assert.equal(byId.get('m00'), 'NOT ACCEPTED');
  assert.equal(byId.get('auth-gates'), 'CLOSED');
  assert.equal(byId.get('dec-13'), 'CLOSED');
  assert.equal(byId.get('p1-3'), 'NOT AUTHORIZED');
  assert.equal(byId.get('m02'), 'BLOCKED ON GATE AUTH-2');
  assert.equal(byId.get('ac-09'), 'PENDING');
  assert.equal(byId.get('m04a'), 'ACCEPTED');
  assert.equal(byId.get('m04b'), 'BLOCKED');
  assert.equal(byId.get('prod-ready'), 'false');
  assert.equal(byId.get('certified'), 'false');
  assert.equal(byId.get('ext-cad'), 'false');
  assert.equal(byId.get('cut-offset'), 'false');
  assert.equal(byId.get('payload-v2-v3'), 'FROZEN');
  assert.equal(byId.get('history-stacks'), 'PRESERVED');

  // Verify shell integration reuses existing VisualStudioShell and design-system components
  const shellSrc = readSrc('src/components/studio-shell/VisualStudioShell.tsx');
  assert.ok(shellSrc.includes('renderAdminDashboard'));
  const adminShellSrc = readSrc('src/features/admin/AdminDashboardShell.tsx');
  assert.ok(adminShellSrc.includes('fetchAiCapabilities'));
  const overviewSrc = readSrc('src/features/admin/PlatformOverviewPage.tsx');
  assert.ok(overviewSrc.includes("from '../../components/ui/Badge'"));
  assert.ok(overviewSrc.includes("from '../../components/ui/Button'"));
});
