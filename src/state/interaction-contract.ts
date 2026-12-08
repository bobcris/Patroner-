/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * NP2-W0 — Unified Project-Wide Interaction Contract
 *
 * Single authoritative pure-logic contract shared across all four Patroner environments:
 *   1. Creative Studio (`creative-studio`)
 *   2. Pattern Atelier (`pattern-atelier`)
 *   3. 3D Simulation (`simulation-3d`)
 *   4. Production (`production`)
 *
 * GOVERNANCE INVARIANTS (NON-NEGOTIABLE):
 * - Selection, navigation, panels, shortcuts, and camera state are strictly ephemeral UI state.
 * - Never mutates canonical geometry, Payload v2/v3, M05 artifacts, or frozen engine modules.
 * - Strictly preserves the three independent authoring histories:
 *     1. Creative Studio history (`creative-studio`)
 *     2. Pattern Board Arrangement history (`pattern-board`)
 *     3. Pattern Geometry Proposal history (`pattern-proposal`)
 *   while keeping viewport camera/zoom/pan/overlay history (`viewport-ephemeral`) outside authoring stacks.
 */

export type CanonicalEnvironment =
  | 'creative-studio'
  | 'pattern-atelier'
  | 'simulation-3d'
  | 'production';

/**
 * Backward-compatible StudioEnvironment union.
 * `'simulation-production'` is retained strictly for backward compatibility with frozen
 * WP-C shared contracts and existing UX-2.1 tests; UI navigation dispatches the four
 * canonical environments directly.
 */
export type StudioEnvironment = CanonicalEnvironment | 'simulation-production';

export type SimulationProductionSubView = 'production-overview' | 'prototype-drape-3d';

export type AuthoringHistoryStackId =
  | 'creative-studio'
  | 'pattern-board'
  | 'pattern-proposal'
  | 'viewport-ephemeral';

export type UnifiedEntityKind =
  | 'studio-layer'
  | 'reference-image'
  | 'garment-element'
  | 'pattern-piece'
  | 'pattern-vertex'
  | 'pattern-segment'
  | 'pattern-feature'
  | 'simulation-panel'
  | 'simulation-pin'
  | 'avatar-zone'
  | 'production-entity'
  | 'diagnostic-finding'
  // Backward-compatible legacy aliases preserved for UX-2.1 / WP-A/B/C tests
  | 'seam'
  | 'simulation-entity';

export const CANONICAL_UNIFIED_ENTITY_KINDS: readonly UnifiedEntityKind[] = [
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
] as const;

export interface EntityProvenanceRef {
  readonly projectId?: string;
  readonly revisionId?: string;
  readonly authorityClass?:
    | 'non-canonical-creative'
    | 'c0-legacy-baseline'
    | 'proposal-only'
    | 'prototype-simulation'
    | 'production-advisory';
}

export type SelectedEntity =
  | {
      kind: 'studio-layer';
      id: string;
      layerId: string;
      layerType: string;
      label: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'reference-image';
      id: string;
      label: string;
      name: string;
      sizeBytes: number;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'garment-element';
      id: string;
      label: string;
      category: string;
      silhouette: string;
      pieceId?: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'pattern-piece';
      id: string;
      pieceId: string;
      pieceCode: string;
      label: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'pattern-vertex';
      id: string;
      pieceId: string;
      vertexIndex: number;
      label: string;
      xCm?: number;
      yCm?: number;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'pattern-segment';
      id: string;
      pieceId: string;
      segmentId: string;
      label: string;
      lengthCm?: number;
      pairedSeamName?: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'pattern-feature';
      id: string;
      pieceId: string;
      featureType: 'notch' | 'dart' | 'internal-line' | 'construction' | 'pleat' | 'grainline';
      label: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'simulation-panel';
      id: string;
      pieceId: string;
      pieceCode?: string;
      label: string;
      meshSource: 'baseline' | 'proposal-preview';
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'simulation-pin';
      id: string;
      pinId: string;
      pieceId?: string;
      vertexIndex: number;
      label: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'avatar-zone';
      id: string;
      zoneId: string;
      label: string;
      measurementCm?: number;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'diagnostic-finding';
      id: string;
      findingId: string;
      severity: 'info' | 'warning' | 'error' | 'blocking';
      pieceId?: string;
      label: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'seam';
      id: string;
      pieceId: string;
      seamId: string;
      label: string;
      lengthCm?: number;
      pairedSeamName?: string;
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'simulation-entity';
      id: string;
      pieceId?: string;
      label: string;
      zone?: string;
      prototypeMode: 'prototype-drape' | 'avatar-parametric' | 'fit-zone';
      provenance?: EntityProvenanceRef;
    }
  | {
      kind: 'production-entity';
      id: string;
      pieceId?: string;
      label: string;
      artifactType: 'tech-pack' | 'dxf-export' | 'bom' | 'piece-sheet' | 'validation-gate';
      provenance?: EntityProvenanceRef;
    };

/**
 * Resolves any StudioEnvironment (including legacy `'simulation-production'`) into one of
 * the four canonical NP-2 environments.
 */
export function resolveCanonicalEnvironment(
  env: StudioEnvironment,
  simProdSubView: SimulationProductionSubView = 'production-overview'
): CanonicalEnvironment {
  if (env === 'simulation-production') {
    return simProdSubView === 'prototype-drape-3d' ? 'simulation-3d' : 'production';
  }
  return env;
}

/**
 * Safely reconciles a selected entity against live piece/layer/pin IDs so stale or deleted
 * references never crash inspectors or trigger ghost highlights.
 */
export function reconcileSelectedEntity(
  entity: SelectedEntity | null,
  liveRefs: {
    readonly pieceIds: ReadonlySet<string>;
    readonly studioLayerIds?: ReadonlySet<string>;
    readonly pinIds?: ReadonlySet<string>;
  }
): { readonly entity: SelectedEntity | null; readonly staleCleared: boolean } {
  if (!entity) return { entity: null, staleCleared: false };

  switch (entity.kind) {
    case 'pattern-piece':
    case 'pattern-vertex':
    case 'pattern-segment':
    case 'pattern-feature':
    case 'seam':
    case 'simulation-panel': {
      if (liveRefs.pieceIds.size > 0 && !liveRefs.pieceIds.has(entity.pieceId)) {
        return { entity: null, staleCleared: true };
      }
      return { entity, staleCleared: false };
    }
    case 'studio-layer': {
      if (liveRefs.studioLayerIds && !liveRefs.studioLayerIds.has(entity.layerId)) {
        return { entity: null, staleCleared: true };
      }
      return { entity, staleCleared: false };
    }
    case 'simulation-pin': {
      if (liveRefs.pinIds && !liveRefs.pinIds.has(entity.pinId)) {
        return { entity: null, staleCleared: true };
      }
      return { entity, staleCleared: false };
    }
    default:
      return { entity, staleCleared: false };
  }
}

/**
 * Tools in Pattern Atelier that write to the Geometry Proposal authoring stack
 * (distinct from Pattern Board Arrangement stack).
 */
export const PATTERN_PROPOSAL_AUTHORING_TOOLS: ReadonlySet<string> = new Set([
  'edit-contour',
  'draft-curve',
  'construction-draw',
  'notch-drill',
  'grainline-fold',
  'dart-author',
  'pleat-fullness',
  'allowance-rule',
  'grade-rule',
  'piece-trace'
]);

/**
 * Deterministic router selecting which of the 3 independent authoring histories
 * (or ephemeral viewport stack) receives Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z.
 *
 * Guarantees:
 * - Never merges the 3 authoring stacks.
 * - Never routes a geometry proposal tool to board arrangement history.
 * - Never inserts camera/viewport actions into any authoring stack.
 */
export function resolveActiveHistoryStack(params: {
  readonly canonicalEnvironment: CanonicalEnvironment;
  readonly activeTool: string;
  readonly cadViewMode?: string;
  readonly hasProposalEdits?: boolean;
}): {
  readonly stack: AuthoringHistoryStackId;
  readonly label: string;
  readonly shortLabel: string;
} {
  if (params.canonicalEnvironment === 'creative-studio') {
    return {
      stack: 'creative-studio',
      label: 'Creative Studio History',
      shortLabel: 'Studio'
    };
  }
  if (params.canonicalEnvironment === 'pattern-atelier') {
    if (
      params.cadViewMode !== 'assembly' &&
      params.cadViewMode !== 'grading' &&
      params.cadViewMode !== 'fit' &&
      PATTERN_PROPOSAL_AUTHORING_TOOLS.has(params.activeTool)
    ) {
      return {
        stack: 'pattern-proposal',
        label: 'Pattern Geometry Proposal History',
        shortLabel: 'Proposal'
      };
    }
    return {
      stack: 'pattern-board',
      label: 'Pattern Board Arrangement History',
      shortLabel: 'Board'
    };
  }
  return {
    stack: 'viewport-ephemeral',
    label: 'Viewport View History',
    shortLabel: 'View'
  };
}

/**
 * Single authoritative responsive layout policy shared by ALL four environments and
 * BOTH Left Organizer (Studio Layers / Pattern Layers / 3D Scene Tree / Production Nav)
 * and Right Contextual Inspector.
 */
export type LayoutBreakpointClass =
  | 'wide-desktop'      // >= 1440px
  | 'standard-laptop'   // 1280px - 1439px
  | 'compact-tablet'    // 1024px - 1279px
  | 'portrait-tablet';  // < 1024px

export interface ResponsivePanelPolicy {
  readonly breakpointClass: LayoutBreakpointClass;
  readonly inspectorMode: 'docked' | 'slide-over';
  readonly inspectorWidthPx: number;
  readonly organizerMode: 'docked' | 'slide-over';
  readonly organizerWidthPx: number;
  readonly defaultInspectorOpen: boolean;
  readonly defaultOrganizerOpen: boolean;
  readonly mutuallyExclusiveDrawers: boolean;
}

export function classifyViewportBreakpoint(widthPx: number): LayoutBreakpointClass {
  if (widthPx >= 1440) return 'wide-desktop';
  if (widthPx >= 1280) return 'standard-laptop';
  if (widthPx >= 1024) return 'compact-tablet';
  return 'portrait-tablet';
}

export function computeResponsivePanelPolicy(
  widthPx: number,
  canonicalEnv: CanonicalEnvironment
): ResponsivePanelPolicy {
  const breakpointClass = classifyViewportBreakpoint(widthPx);

  switch (breakpointClass) {
    case 'wide-desktop':
      return {
        breakpointClass,
        inspectorMode: 'docked',
        inspectorWidthPx: 264,
        organizerMode: 'docked',
        organizerWidthPx: 224,
        defaultInspectorOpen: true,
        // Pattern Atelier collapses organizer by default at 1440x900 to achieve >=72% CAD canvas area
        defaultOrganizerOpen: canonicalEnv !== 'pattern-atelier',
        mutuallyExclusiveDrawers: false
      };
    case 'standard-laptop':
      return {
        breakpointClass,
        inspectorMode: 'docked',
        inspectorWidthPx: 256,
        organizerMode: 'docked',
        organizerWidthPx: 224,
        defaultInspectorOpen: true,
        // Automatically collapses organizer on constrained laptop widths
        defaultOrganizerOpen: false,
        mutuallyExclusiveDrawers: false
      };
    case 'compact-tablet':
      return {
        breakpointClass,
        inspectorMode: 'docked',
        inspectorWidthPx: 248,
        organizerMode: 'slide-over',
        organizerWidthPx: 256,
        defaultInspectorOpen: true,
        defaultOrganizerOpen: false,
        mutuallyExclusiveDrawers: false
      };
    case 'portrait-tablet':
      return {
        breakpointClass,
        inspectorMode: 'slide-over',
        inspectorWidthPx: 280,
        organizerMode: 'slide-over',
        organizerWidthPx: 280,
        defaultInspectorOpen: false,
        defaultOrganizerOpen: false,
        mutuallyExclusiveDrawers: true
      };
  }
}

/**
 * Focus & text-input protection helper.
 * Prevents single-key shortcuts and non-text Cmd/Ctrl+Z routing from hijacking native text inputs.
 */
export function isTextEditingTarget(target: {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly getAttribute?: (name: string) => string | null;
} | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const role = target.getAttribute?.('role');
  if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true;
  return false;
}

export type GlobalShortcutIntent =
  | { type: 'OPEN_COMMAND_PALETTE' }
  | { type: 'SWITCH_ENVIRONMENT'; environment: CanonicalEnvironment }
  | { type: 'TOGGLE_SPLIT_2D_3D' }
  | { type: 'TOGGLE_ORGANIZER' }
  | { type: 'TOGGLE_INSPECTOR' }
  | { type: 'TOGGLE_DOCK' }
  | { type: 'HISTORY_UNDO' }
  | { type: 'HISTORY_REDO' }
  | { type: 'ESCAPE_CANCEL' };

export interface MinimalKeyEvent {
  readonly key?: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Single authoritative global keyboard shortcut resolver for NP-2 shell actions.
 * Protects text editing inputs from shortcut interception (except Escape and Cmd/Ctrl+K).
 */
export function resolveGlobalShortcut(
  event: MinimalKeyEvent,
  options: { readonly isTextInputFocused: boolean }
): GlobalShortcutIntent | null {
  if (typeof event?.key !== 'string' || event.key.length === 0) {
    return null;
  }
  const mod = event.metaKey || event.ctrlKey;
  const keyLower = event.key.toLowerCase();

  // Escape always cancels modals/popovers/active modes progressively
  if (event.key === 'Escape') {
    return { type: 'ESCAPE_CANCEL' };
  }

  // Cmd/Ctrl+K opens Command Palette even from inside inputs
  if (mod && !event.altKey && keyLower === 'k') {
    return { type: 'OPEN_COMMAND_PALETTE' };
  }

  // Protect native text input editing (Undo/Redo, typing, Shift+S, etc.)
  if (options.isTextInputFocused) {
    return null;
  }

  // Environment switching: Cmd/Ctrl + 1..4
  if (mod && !event.altKey && !event.shiftKey) {
    if (event.key === '1') return { type: 'SWITCH_ENVIRONMENT', environment: 'creative-studio' };
    if (event.key === '2') return { type: 'SWITCH_ENVIRONMENT', environment: 'pattern-atelier' };
    if (event.key === '3') return { type: 'SWITCH_ENVIRONMENT', environment: 'simulation-3d' };
    if (event.key === '4') return { type: 'SWITCH_ENVIRONMENT', environment: 'production' };
    if (event.key === '\\') return { type: 'TOGGLE_ORGANIZER' };
    if (event.key === '.') return { type: 'TOGGLE_INSPECTOR' };
    if (keyLower === 'j') return { type: 'TOGGLE_DOCK' };
    if (keyLower === 'z') return { type: 'HISTORY_UNDO' };
    if (keyLower === 'y') return { type: 'HISTORY_REDO' };
  }

  // Cmd/Ctrl + Shift + Z -> Redo
  if (mod && event.shiftKey && !event.altKey && keyLower === 'z') {
    return { type: 'HISTORY_REDO' };
  }

  // Shift + S -> Toggle 2D/3D Split View (no Cmd/Ctrl so native Save is protected)
  if (!mod && !event.altKey && event.shiftKey && keyLower === 's') {
    return { type: 'TOGGLE_SPLIT_2D_3D' };
  }

  return null;
}

export type CommandPaletteCategory =
  | 'Navigate'
  | 'Tools'
  | 'Selection'
  | 'View'
  | 'Panels'
  | 'Project'
  | 'Simulation'
  | 'Production'
  | 'Help';

export interface CommandPaletteItem {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly category: CommandPaletteCategory;
  readonly shortcut?: string;
  readonly keywords?: readonly string[];
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly requiresConfirmation?: boolean;
  readonly confirmationPrompt?: string;
  readonly governanceTag?: string;
  readonly execute: () => void;
}

export function filterCommandPaletteItems(
  items: readonly CommandPaletteItem[],
  query: string
): readonly CommandPaletteItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return items;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return items.filter(item => {
    const haystack = [
      item.label,
      item.description ?? '',
      item.category,
      item.shortcut ?? '',
      ...(item.keywords ?? [])
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every(tok => haystack.includes(tok));
  });
}
