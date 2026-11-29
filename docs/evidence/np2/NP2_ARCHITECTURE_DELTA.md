# NP-2 Architecture Delta (`NP2-W0` – `NP2-W5`)

**Program:** NP-2 — Four-Environment UX Architecture, Unified Interaction System, 3D Simulation & Production Workbench  
**Scope:** Strictly additive/shell/workspace UX & client-side 3D simulation architecture. Zero frozen engine, contract, or governance files modified.

---

## 1. Shell & Workspace Chrome Architecture

| Component | Pre-NP-2 State | Post-NP-2 State |
|---|---|---|
| Top bar (`StudioTopBar.tsx`) | 3-tab shell (`Creative Studio`, `Pattern Atelier`, `Simulation & Production`) | Compact `44px` 4-environment top bar (`Creative Studio`, `Pattern Atelier`, `3D Simulation`, `Production`) + `2D|3D` split toggle, `⌘K` Command Palette trigger, active independent history indicator (`Studio` / `Board` / `Proposal` / `View`), organizer/inspector toggles |
| Bottom status & dock bar (`UnifiedBottomStatusBar.tsx`) | Duplicate Pattern Atelier bottom bar + separate `CollapsibleBottomDock` chrome | Single unified `26px` bottom bar combining active viewport telemetry, governance authority pill, and bottom-dock tab triggers (`Tech Spec`, `Sizing & Ease`, `History`, `Engineering`) |
| Alert banner (`WorkspaceAlertBanner.tsx`) | Static per-view banners | Conditional `28px` dismissible workspace alert strip surfacing revision drift, stale proposal advisories, and fail-closed production gates |
| Command Palette (`CommandPalette.tsx`) | Not present | Unified `Cmd/Ctrl+K` keyboard-accessible palette across 9 categories with multi-token filtering and honest tool availability disclosures |
| Split View (`Split2D3DWorkspace.tsx`) | Not present | Live synchronized `2D Pattern Atelier | 3D Simulation` split workspace preserving single shared context instances |

---

## 2. Environment-by-Environment Structural Delta

### `NP2-W1` — Creative Studio
- Replaced permanent `40px` `studio-action-bar` with a floating top-center canvas HUD inside `CreativeStudioWorkspace.tsx`.
- Aligned `StudioLayersPanel.tsx` drawer behavior to `resolveResponsivePolicy`.

### `NP2-W2` — Pattern Atelier
- Removed the static `95px` multi-row `pattern-atelier-subbar` and duplicate Pattern Atelier bottom bar from `PatternWorkspace.tsx`.
- Added floating `PatternFloatingToolBar.tsx` positioned cleanly below the `22px` horizontal CAD ruler (`top-7`), with a contextual bodice dart/sleeve slot passed directly from `PatternWorkspace.tsx`.
- Added independent floating `PatternLayerVisibilityPopover.tsx` (`Shift+L`) with `Clean` / `QA` / `Cut` visibility presets and spatial diagnostics toggle.
- Added floating bottom-left `PatternNumericHud.tsx` supporting `cm` / `mm` / `in` unit conversion and board-offset precision entry.
- Aligned `PatternLayersDrawer.tsx` to `ViewportInteractionContext` and `responsivePolicy`.

### `NP2-W3` — Dedicated 3D Simulation Environment (`src/features/simulation-3d/`)
- Strict hexagonal port separation (`ports/simulation-ports.ts`): `RendererPort` and `ClothSolverPort` cleanly isolate Three.js rendering from asynchronous physics computation.
- **Renderer (`runtime/ThreeRendererAdapter.ts`):** Honest WebGPU capability probe (`navigator.gpu.requestAdapter()`) with automatic WebGL2 fallback, software-WebGL detection (`isSoftwareGl`), `pixelRatio = 1` and shadows disabled under software GL, coalesced on-demand `requestRender()`, `afterDraw()` loop pacing, procedural canvas PBR textile weave textures for all 6 fabrics, studio plinth + floor grid, tailored canvas dress form with brass collar & walnut finial, wireframe + strain/pressure/ease vertex-color heatmaps, 3D cloth pin markers, and full WebGL resource `.dispose()`.
- **Asynchronous Physics (`worker/cloth-sim-kernel.ts`, `worker/cloth-sim.worker.ts`, `runtime/WorkerClothSolverAdapter.ts`):** Phase 1 Web Worker XPBD/Verlet cloth solver using transferable `ArrayBuffer`s (`SharedArrayBuffer` strictly avoided; no COOP/COEP dependency), deterministic per-step clamping, revision-guarded stale-step rejection, interactive `ClothPin` vertex immobilization, and unified 6-fabric catalog integration (`ENHANCED_PRESET_FABRICS` including `ponte-roma`).
- **Workspace UI (`Simulation3DWorkspace.tsx`, `SimulationTransportHud.tsx`, `SimulationSceneTree.tsx`, `SimulationInspectorSection.tsx`, `FitBenchmarksDrawer.tsx`):** Dominant 3D viewport above the fold, solid-surface single-row top transport HUD (zero `backdrop-blur` over WebGL), bottom-right camera presets, slide-over `FitBenchmarksDrawer` (`B1–B4` + `AC-09: PENDING`), and explicit opt-in `Proposal Preview` with provenance card, stale-drift disclosure, and deterministic `Return to Baseline`.

### `NP2-W4` — Dedicated Production Workbench (`src/features/production/`)
- Created `ProductionWorkspace.tsx` wrapping the **untouched** `ProductionOverview.tsx` (SHA-256 unchanged), preserving the single authoritative mount of `<ProductionPackagePanel>`.
- Added structured `ProductionNavigatorDrawer.tsx` (5 workbench section links + active pattern pieces list + fail-closed gate badge).
- Added active `ProductionInspectorSection.tsx` displaying release gate posture, WP-C4-R1 manufacturing advisory SA disclosures, and cross-environment revision traceability without mutating canonical artifacts or exposing raw SHA-256 digests in the designer inspector.

---

## 3. Dependency Delta (Authorized Under `D-NP2-3`)

| Package | Version | Purpose |
|---|---|---|
| `three` | `^0.187.0` | Dedicated 3D garment simulation renderer, OrbitControls, RoomEnvironment IBL, BufferGeometry |
| `@types/three` | `^0.187.0` | TypeScript declarations for Three.js |

No other dependencies were added, upgraded, or removed.
