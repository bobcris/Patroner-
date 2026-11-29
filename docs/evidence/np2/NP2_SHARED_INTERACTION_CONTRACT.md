# NP-2 Shared Interaction Contract (`NP2-W0`)

**Program:** NP-2 — Four-Environment UX Architecture, Unified Interaction System, 3D Simulation & Production Workbench  
**Authoritative Module:** `src/state/interaction-contract.ts` + `src/state/ViewportInteractionContext.tsx`  
**Status:** Implemented & Unit-Verified (`src/state/__tests__/np2-interaction-contract.test.ts`)

---

## 1. Four First-Class Canonical Environments & Split View

| Canonical Environment ID | Label | Top-Bar Shortcut | Backward-Compatible Legacy Alias Mapping |
|---|---|---|---|
| `creative-studio` | Creative Studio | `1` | `creative-studio` |
| `pattern-atelier` | Pattern Atelier | `2` | `pattern-atelier` |
| `simulation-3d` | 3D Simulation | `3` | `simulation-production` + `simProdSubView: 'simulation'` |
| `production` | Production | `4` | `simulation-production` + `simProdSubView: 'production'` |

- **2D | 3D Split Mode:** First-class view toggle (`Shift+S` or top-bar `2D|3D` button) implemented in `Split2D3DWorkspace.tsx`, mounting live `PatternWorkspace` and live `Simulation3DWorkspace` side by side without tearing down shared `ProjectWorkspaceContext` or `PatternAtelierViewContext`.

---

## 2. Unified 12-Kind Selected Entity Model

All four environments share a single discriminated union `UnifiedSelectedEntity` (`src/state/interaction-contract.ts`) with explicit provenance (`authorityClass`):

1. `project`
2. `studio-layer`
3. `pattern-piece`
4. `pattern-seam`
5. `pattern-node`
6. `pattern-diagnostic`
7. `pattern-proposal-op`
8. `simulation-panel`
9. `simulation-pin`
10. `avatar-zone`
11. `production-artifact`
12. `production-gate`

Stale entity reconciliation (`reconcileSelectedEntity`) deterministically clears or falls back when active piece IDs or artifact revisions change, preventing dangling inspector references.

---

## 3. Three Independent Authoring History Stacks (+ Ephemeral Viewport History)

NP-2 strictly preserves three separate authoring undo/redo stacks and never merges them:

| Active Context | Resolved Stack (`resolveActiveHistoryStack`) | Underlying Store | Scope |
|---|---|---|---|
| `creative-studio` | `creative-studio` (`Studio`) | `CreativeStudioContext` (`undoStudio` / `redoStudio`) | Concept moodboard layers, cards, palettes |
| `pattern-atelier` (default / board arrangement) | `pattern-board` (`Board`) | `PatternAtelierViewContext` (`undoBoard` / `redoBoard`) | Ephemeral 2D piece placement & groups |
| `pattern-atelier` (`edit-contour` / geometry proposal tools) | `pattern-proposal` (`Proposal`) | `PatternAtelierViewContext` (`undoProposal` / `redoProposal`) | Unverified client-side WP-A geometry proposals |
| `simulation-3d` / `production` (viewport camera/tool actions) | `viewport-ephemeral` (`View`) | `ViewportInteractionContext` (`undoViewport` / `redoViewport`) | Strictly outside authoring & canonical engineering history |

---

## 4. Single Authoritative Responsive Breakpoint Policy

Defined once in `resolveResponsivePolicy(viewportWidth)` and shared across `VisualStudioShell`, `StudioLayersPanel`, `PatternLayersDrawer`, `SimulationSceneTree`, `ProductionNavigatorDrawer`, and `ContextualInspector`:

| Tier | Width Range | Left Organizer Default | Right Inspector Default | Drawer Mode | Mutual Exclusion |
|---|---|---|---|---|---|
| `desktop-wide` | `>= 1440px` | Closed in Atelier, Open in 3D/Prod | Open (`280px`) | Docked inline | No |
| `desktop-compact` | `1280px – 1439px` | Collapsed by default | Open (`268px`) | Docked inline | No |
| `laptop-narrow` | `1024px – 1279px` | Collapsed by default | Open (`260px`) | Docked inline | No |
| `tablet-overlay` | `< 1024px` | Collapsed by default | Collapsed by default | Slide-over overlay | **Yes (strictly mutually exclusive)** |

---

## 5. Global Keyboard Shortcuts & Text-Input Protection

- `isTextEditingTarget(target)` guards `<input>`, `<textarea>`, `<select>`, and `contentEditable` elements so typing inside numeric HUDs, search inputs, or tech-spec fields never triggers environment switches or tool changes.
- `Cmd/Ctrl + K`: Opens unified 9-category `CommandPalette` (`Navigation`, `Tools`, `Display`, `Pattern`, `3D Simulation`, `Production`, `History`, `Panels`, `Governance`).
- `1` / `2` / `3` / `4`: Environment switching.
- `Shift + S`: Toggle `2D|3D` split workspace.
- `Cmd/Ctrl + \`: Toggle left organizer drawer.
- `Cmd/Ctrl + I`: Toggle right Contextual Inspector.
- `Cmd/Ctrl + J`: Toggle bottom dock.
- `Cmd/Ctrl + Z` / `Shift + Cmd/Ctrl + Z`: Context-routed Undo / Redo against the active independent history stack.
- `Escape`: Progressive dismissal (Command Palette -> 3D Benchmarks Drawer -> Payload v3 Drawer -> Non-select tool reset).
