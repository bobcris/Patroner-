# NP-2 Browser Qualification Report

**Program:** NP-2 (`NP2-W0` – `NP2-W5`)  
**Browser Runtime:** Headless Chromium (`/ms-playwright` via `playwright-cli`), SwiftShader CPU WebGL2  
**Target URL:** `http://localhost:3000/` (dev server restarted cleanly after final build)  
**Qualification Rounds:** 2 rounds (Round 1 inspection + visual critique -> surgical fixes -> Round 2 full verification)

---

## 1. Console, Runtime & Network Cleanliness

| Metric | Result | Notes |
|---|---|---|
| Console `error` count | **0** | Zero JavaScript or React errors across all 4 environments + 2D\|3D split |
| Uncaught `pageerror` count | **0** | Zero uncaught exceptions |
| Failed network requests | **0** | Zero 404/500 or failed asset loads |
| WebGPU adapter probe warnings | 4 (`No available adapters.`) | Expected honest Chromium warning during `navigator.gpu.requestAdapter()` probe in headless SwiftShader, triggering automatic WebGL2 fallback |

---

## 2. Four-Viewport × Four-Environment Overflow & Chrome Verification

Zero horizontal (`scrollWidth <= clientWidth`) and zero vertical (`scrollHeight <= clientHeight`) document overflow across **all 16 viewport × environment combinations** plus **Split `2D|3D`**:

| Viewport | Top Bar Height | Bottom Bar Height | Creative Studio Overflow (X/Y) | Pattern Atelier Overflow (X/Y) | 3D Simulation Overflow (X/Y) | Production Overflow (X/Y) |
|---|---|---|---|---|---|---|
| `1440 × 900` | `44 px` | `26 px` | `false / false` | `false / false` | `false / false` | `false / false` |
| `1280 × 800` | `44 px` | `26 px` | `false / false` | `false / false` | `false / false` | `false / false` |
| `1024 × 768` | `44 px` | `26 px` | `false / false` | `false / false` | `false / false` | `false / false` |
| `768 × 1024` | `44 px` | `26 px` | `false / false` | `false / false` | `false / false` | `false / false` |

Split `2D|3D` (`1440 × 900`): `hasSplit: true`, `hasLive2dSvg: true`, `hasLive3dCanvas: true`, `overflowX: false`, `overflowY: false`.

---

## 3. Pattern Atelier Canvas-Space Priority Measurements (`NP2-W2`)

Measured live in Chromium DOM with default responsive inspector state:

| Viewport | Default Panels | Full CAD Stage (incl. 24px rulers) | Full Stage % of Viewport | Inner SVG Surface (excl. 24px rulers) | Inner SVG % of Viewport |
|---|---|---|---|---|---|
| `1440 × 900` | Inspector Open (`280px`), Organizer Closed | `1132 × 830 px` | **72.50%** (target `>= 72%`) | `1108 × 806 px` | `68.91%` |
| `1280 × 800` | Inspector Open (`268px`), Organizer Closed | `980 × 730 px` | **69.86%** | `956 × 706 px` | `65.91%` |
| `1024 × 768` | Inspector Open (`260px`), Organizer Closed | `732 × 698 px` | **64.97%** (~65% target) | `708 × 674 px` | `60.68%` |
| `768 × 1024` | Both Collapsed (Overlay mode) | `724 × 954 px` | **87.84%** (target `>= 87%`) | `700 × 930 px` | `82.78%` |

*(Collapsing the right inspector via `Cmd/Ctrl+I` at `1440×900` expands Pattern Atelier to `89.4%` of viewport area.)*

---

## 4. Interactive User Journeys Verified in Live Browser

| Journey | Verified Result |
|---|---|
| `<1024px` (`768×1024`) Mutually Exclusive Drawers | Opening Organizer -> `{ organizerOpen: true, inspectorOpen: false }`; then opening Inspector -> `{ organizerOpen: false, inspectorOpen: true }`. **PASS** |
| Pattern Atelier Numeric HUD Unit Switch (`cm`/`mm`/`in`) | Switched cleanly to `mm` and back to `cm`. **PASS** |
| Text-Input Shortcut Protection | Focused Pattern Numeric HUD `X` `<input>` and pressed `1` -> stayed in `Pattern Atelier` (`aria-selected="true"`). **PASS** |
| Command Palette (`Ctrl+K`) Search & Execute | Pressed `Ctrl+K`, typed `"Production"`, pressed `Enter` -> switched cleanly to `Production` environment (`aria-selected="true"`). **PASS** |
| Production Workbench (`NP2-W4`) | `ProductionNavigatorDrawer` mounted (`true`), untouched `ProductionOverview` fail-closed banner visible (`EXPORT GATE: BLOCKED`, `ISPRODUCTIONREADY: FALSE`), zero duplicate `ProductionPackagePanel` mounts. **PASS** |
| 3D Simulation WebGL2 Render & Single-Row HUD | Canvas `908 × 830 px`, top transport HUD single-row height `34 px` (zero finial overlap), status bar `Three.js WebGL2 (SW) · Paused · 0 fps · 1,728 tris \| Advisory Drape · AC-09 Pending`. **PASS** |
| 3D Async Web Worker Physics Stepping | Clicked `Simulate` -> waited `750ms` -> clicked `Pause` -> telemetry advanced to `Step #19` without blocking main thread. **PASS** |
| 6-Fabric Catalog Integration (`ponte-roma`) | Fabric dropdown populated with `6` options; selecting `ponte-roma` updated PBR material & telemetry (`Milano Ponte di Roma Double Knit`, `360 gsm`, `Drape Coeff 0.48`, `Warp Modulus 340 N`, `Low-Stretch`). **PASS** |
| 3D Proposal Preview & Return to Baseline | Entered opt-in `Proposal Preview` (`Return to Baseline` button active) and clicked `Return to Baseline` cleanly. **PASS** |
| Slide-Over Benchmarks & AC-09 Drawer | Opened drawer, verified `B1`, `B2`, `B3`, `B4` benchmark cards + `AC-09: PENDING`, dismissed cleanly via `Escape`. **PASS** |
| Synchronized `2D\|3D` Split Workspace | Mounted both live 2D Pattern SVG and live Three.js WebGL2 cloth drape side-by-side; inspector synchronized to `3D Panel · SK-01-F`. **PASS** |

---

## 5. Visual Critique & Round 1 -> Round 2 Fixes Applied

1. **Fixed 3D Camera Framing (`ThreeRendererAdapter.ts`):** Round 1 screenshot showed the midi skirt hem slightly cropped at the bottom edge. Pulled default `three-quarter` camera to `(1.06, 1.18, 2.08)` targeting `(0, 0.90, 0)` (and cardinal presets to distance `2.35`). Verified in Round 2 (`r2-sim3d-1440.png`): entire dress form from walnut finial to skirt hem and tripod plinth frames cleanly with top/bottom margin.
2. **Fixed 3D Transport HUD Wrapping (`SimulationTransportHud.tsx`):** Round 1 showed camera presets wrapping the top HUD into 2 rows over the mannequin finial. Moved camera presets (`Front | 3/4 | Side | Back | Top`) to a compact bottom-right bar. Verified in Round 2 (`r2-sim3d-1440.png`): top HUD height = `34 px` single row, zero finial overlap.
3. **Fixed Pattern Atelier Ruler Clearance (`PatternFloatingToolBar.tsx` + `PatternLayerVisibilityPopover.tsx`):** Shifted top offset from `top-2.5` to `top-7` (`28 px`) so the entire `22 px` horizontal drafting ruler (`-20 .. 80 cm`) remains 100% legible above the floating controls. Verified in Round 2 (`r2-pattern-1440.png`).
4. **Restored Bodice Controls Slot (`PatternWorkspace.tsx`):** Passed normalized Bodice Dart Style + Sleeve Ease `<select>` slot cleanly into `PatternFloatingToolBar` (zero chrome impact on skirt specs; keeps legacy `ux1-dual-experience.test.ts` 100% green).
