/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_UNIFIED_ENTITY_KINDS,
  CommandPaletteItem,
  computeResponsivePanelPolicy,
  filterCommandPaletteItems,
  isTextEditingTarget,
  reconcileSelectedEntity,
  resolveActiveHistoryStack,
  resolveCanonicalEnvironment,
  resolveGlobalShortcut
} from '../interaction-contract';
import {
  createInitialViewportState,
  ENVIRONMENT_TOOLS,
  extractSelectedPieceId,
  viewportInteractionReducer
} from '../ViewportInteractionContext';

test('NP2-W0: Four first-class canonical environments + backward-compatible legacy alias routing', () => {
  assert.equal(resolveCanonicalEnvironment('creative-studio'), 'creative-studio');
  assert.equal(resolveCanonicalEnvironment('pattern-atelier'), 'pattern-atelier');
  assert.equal(resolveCanonicalEnvironment('simulation-3d'), 'simulation-3d');
  assert.equal(resolveCanonicalEnvironment('production'), 'production');

  // Legacy 'simulation-production' maps cleanly by subView
  assert.equal(resolveCanonicalEnvironment('simulation-production', 'prototype-drape-3d'), 'simulation-3d');
  assert.equal(resolveCanonicalEnvironment('simulation-production', 'production-overview'), 'production');
});

test('NP2-W0: Unified entity model defines all 12 canonical kinds and safely reconciles stale IDs', () => {
  assert.equal(CANONICAL_UNIFIED_ENTITY_KINDS.length, 12);
  const expectedKinds = [
    'studio-layer',
    'reference-image',
    'garment-element',
    'pattern-piece',
    'pattern-vertex',
    'pattern-segment',
    'pattern-feature',
    'simulation-panel',
    'simulation-pin',
    'avatar-zone',
    'production-entity',
    'diagnostic-finding'
  ];
  assert.deepEqual([...CANONICAL_UNIFIED_ENTITY_KINDS], expectedKinds);

  const liveRefs = {
    pieceIds: new Set(['front-bodice', 'back-bodice']),
    studioLayerIds: new Set(['layer-1']),
    pinIds: new Set(['pin-a'])
  };

  // Live entity retained
  const livePiece = reconcileSelectedEntity(
    {
      kind: 'simulation-panel',
      id: 'panel-front',
      pieceId: 'front-bodice',
      label: 'Front Bodice',
      meshSource: 'baseline'
    },
    liveRefs
  );
  assert.equal(livePiece.staleCleared, false);
  assert.equal(extractSelectedPieceId(livePiece.entity), 'front-bodice');

  // Stale piece entity cleared deterministically
  const stalePiece = reconcileSelectedEntity(
    {
      kind: 'pattern-vertex',
      id: 'v-99',
      pieceId: 'deleted-piece',
      vertexIndex: 2,
      label: 'V2'
    },
    liveRefs
  );
  assert.equal(stalePiece.staleCleared, true);
  assert.equal(stalePiece.entity, null);

  // Stale pin entity cleared deterministically
  const stalePin = reconcileSelectedEntity(
    {
      kind: 'simulation-pin',
      id: 'pin-stale',
      pinId: 'pin-removed',
      vertexIndex: 14,
      label: 'Pin #2'
    },
    liveRefs
  );
  assert.equal(stalePin.staleCleared, true);
  assert.equal(stalePin.entity, null);
});

test('NP2-W0: Independent 3-stack authoring history router never merges stacks', () => {
  assert.equal(
    resolveActiveHistoryStack({
      canonicalEnvironment: 'creative-studio',
      activeTool: 'select'
    }).stack,
    'creative-studio'
  );

  // Pattern Atelier arrangement tool -> Pattern Board stack
  assert.equal(
    resolveActiveHistoryStack({
      canonicalEnvironment: 'pattern-atelier',
      activeTool: 'select',
      cadViewMode: 'pieces'
    }).stack,
    'pattern-board'
  );

  // Pattern Atelier geometry authoring tools -> Pattern Proposal stack
  for (const tool of ['edit-contour', 'construction-draw', 'notch-drill', 'dart-author', 'allowance-rule']) {
    assert.equal(
      resolveActiveHistoryStack({
        canonicalEnvironment: 'pattern-atelier',
        activeTool: tool,
        cadViewMode: 'pieces'
      }).stack,
      'pattern-proposal',
      `Tool ${tool} must route to pattern-proposal history`
    );
  }

  // Simulation and Production route to viewport-ephemeral (outside authoring stacks)
  assert.equal(
    resolveActiveHistoryStack({
      canonicalEnvironment: 'simulation-3d',
      activeTool: 'orbit-camera'
    }).stack,
    'viewport-ephemeral'
  );
  assert.equal(
    resolveActiveHistoryStack({
      canonicalEnvironment: 'production',
      activeTool: 'production-audit'
    }).stack,
    'viewport-ephemeral'
  );
});

test('NP2-W0: Single authoritative responsive breakpoint policy across 1440 / 1280 / 1024 / 768', () => {
  // 1440px: Pattern Atelier collapses organizer by default for >=72% canvas area
  const p1440Atelier = computeResponsivePanelPolicy(1440, 'pattern-atelier');
  assert.equal(p1440Atelier.breakpointClass, 'wide-desktop');
  assert.equal(p1440Atelier.inspectorMode, 'docked');
  assert.equal(p1440Atelier.inspectorWidthPx, 264);
  assert.equal(p1440Atelier.defaultInspectorOpen, true);
  assert.equal(p1440Atelier.defaultOrganizerOpen, false);
  assert.equal(p1440Atelier.mutuallyExclusiveDrawers, false);

  const p1440Studio = computeResponsivePanelPolicy(1440, 'creative-studio');
  assert.equal(p1440Studio.defaultOrganizerOpen, true);

  // 1280px: organizer auto-collapses, inspector docked at 256px
  const p1280 = computeResponsivePanelPolicy(1280, 'simulation-3d');
  assert.equal(p1280.breakpointClass, 'standard-laptop');
  assert.equal(p1280.inspectorMode, 'docked');
  assert.equal(p1280.inspectorWidthPx, 256);
  assert.equal(p1280.defaultOrganizerOpen, false);

  // 1024px: organizer becomes slide-over, inspector docked at 248px
  const p1024 = computeResponsivePanelPolicy(1024, 'pattern-atelier');
  assert.equal(p1024.breakpointClass, 'compact-tablet');
  assert.equal(p1024.organizerMode, 'slide-over');
  assert.equal(p1024.inspectorMode, 'docked');
  assert.equal(p1024.inspectorWidthPx, 248);

  // 768px: both panels slide-over and mutually exclusive
  const p768 = computeResponsivePanelPolicy(768, 'pattern-atelier');
  assert.equal(p768.breakpointClass, 'portrait-tablet');
  assert.equal(p768.organizerMode, 'slide-over');
  assert.equal(p768.inspectorMode, 'slide-over');
  assert.equal(p768.defaultInspectorOpen, false);
  assert.equal(p768.defaultOrganizerOpen, false);
  assert.equal(p768.mutuallyExclusiveDrawers, true);

  // Verify reducer enforces mutual exclusion at 768px
  let s = createInitialViewportState({ initialEnvironment: 'pattern-atelier', initialViewportWidth: 768 });
  assert.equal(s.inspectorOpen, false);
  assert.equal(s.layersPanelOpen, false);
  s = viewportInteractionReducer(s, { type: 'SET_LAYERS_PANEL_OPEN', open: true });
  assert.equal(s.layersPanelOpen, true);
  assert.equal(s.inspectorOpen, false);
  s = viewportInteractionReducer(s, { type: 'SET_INSPECTOR_OPEN', open: true });
  assert.equal(s.inspectorOpen, true);
  assert.equal(s.layersPanelOpen, false);
});

test('NP2-W0: Global shortcuts and text-input focus protection', () => {
  assert.equal(isTextEditingTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTextEditingTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTextEditingTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTextEditingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextEditingTarget({ tagName: 'BUTTON' }), false);

  // While editing text, Undo / Env switching / Split must NOT be hijacked
  assert.equal(
    resolveGlobalShortcut(
      { key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
      { isTextInputFocused: true }
    ),
    null
  );
  assert.equal(
    resolveGlobalShortcut(
      { key: 'S', metaKey: false, ctrlKey: false, shiftKey: true, altKey: false },
      { isTextInputFocused: true }
    ),
    null
  );

  // Escape and Cmd+K still work even from inside inputs
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: 'k', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
      { isTextInputFocused: true }
    ),
    { type: 'OPEN_COMMAND_PALETTE' }
  );
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: 'Escape', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false },
      { isTextInputFocused: true }
    ),
    { type: 'ESCAPE_CANCEL' }
  );

  // Outside text inputs: full shortcut map
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: '3', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false },
      { isTextInputFocused: false }
    ),
    { type: 'SWITCH_ENVIRONMENT', environment: 'simulation-3d' }
  );
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: '4', metaKey: false, ctrlKey: true, shiftKey: false, altKey: false },
      { isTextInputFocused: false }
    ),
    { type: 'SWITCH_ENVIRONMENT', environment: 'production' }
  );
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: 'S', metaKey: false, ctrlKey: false, shiftKey: true, altKey: false },
      { isTextInputFocused: false }
    ),
    { type: 'TOGGLE_SPLIT_2D_3D' }
  );
  assert.deepEqual(
    resolveGlobalShortcut(
      { key: 'z', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false },
      { isTextInputFocused: false }
    ),
    { type: 'HISTORY_REDO' }
  );
});

test('NP2-W0: Command palette multi-token filter and honest tool availability disclosures', () => {
  const sample: CommandPaletteItem[] = [
    {
      id: '1',
      label: 'Go to 3D Simulation',
      category: 'Navigate',
      keywords: ['drape', 'three'],
      execute: () => {}
    },
    {
      id: '2',
      label: 'Toggle 2D | 3D Split View',
      category: 'Navigate',
      keywords: ['dual'],
      execute: () => {}
    },
    {
      id: '3',
      label: 'Inspect Production Export Gates',
      category: 'Production',
      execute: () => {}
    }
  ];

  assert.equal(filterCommandPaletteItems(sample, '').length, 3);
  assert.equal(filterCommandPaletteItems(sample, '3d drape').length, 1);
  assert.equal(filterCommandPaletteItems(sample, 'split').length, 1);
  assert.equal(filterCommandPaletteItems(sample, 'production export').length, 1);

  // Every disabled tool across all 5 tool maps has an explicit non-empty unavailableReason
  for (const [env, tools] of Object.entries(ENVIRONMENT_TOOLS)) {
    for (const tool of tools) {
      if (!tool.available) {
        assert.ok(
          tool.unavailableReason && tool.unavailableReason.trim().length > 0,
          `Disabled tool ${env}/${tool.id} must declare unavailableReason`
        );
      }
    }
  }
  // 3D Simulation must have a real available 'cloth-pin' tool
  const clothPin = ENVIRONMENT_TOOLS['simulation-3d'].find(t => t.id === 'cloth-pin');
  assert.ok(clothPin && clothPin.available, 'simulation-3d must expose available cloth-pin tool');
});
