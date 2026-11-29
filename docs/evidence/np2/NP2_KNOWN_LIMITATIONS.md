# NP-2 Known Limitations & Out-of-Scope Boundaries

**Program:** NP-2 (`NP2-W0` – `NP2-W5`)  
**Policy:** Honest disclosure of every architectural, runtime, and verification boundary. Zero fabricated capabilities.

---

## 1. Governance & Non-Authoritative Boundaries (By Design)
1. **Prototype Geometry & Drape Only:** Both Pattern Atelier 2D drafting (`C0-Legacy TypeScript Prototype Geometry`) and 3D Simulation (`Phase 1 Client-Side XPBD/Verlet Web Worker`) remain non-authoritative (`isProductionReady: false`, `isCertified: false`, `M00: NOT ACCEPTED`).
2. **Physical Toile Validation Pending (`AC-09: PENDING`):** Analytical strip benchmarks `B1–B4` verify internal prototype solver behavior only and do not qualify physical garment fit or close `AC-09`.
3. **Production Export Fail-Closed:** `ProductionOverview.tsx` and `ProductionPackagePanel` remain strictly gated behind `Gate Auth-2` (`CLOSED`) and unapproved demonstration-fixture lifecycle checks (`PATTERN_REVISION_NOT_APPROVED`).
4. **WP-D Not Started:** No server-side authoritative geometry integration, cloud persistence, or WP-D deliverables were initiated or prepared.

---

## 2. 3D Simulation Technical Boundaries (Phase 1)
1. **WebGPU Hardware Fallback in Headless / Non-WebGPU Browsers:** `ThreeRendererAdapter` probes `navigator.gpu.requestAdapter()` and deterministically falls back to Three.js `WebGL2` (`Three.js WebGL2 (SW)` under SwiftShader CPU rendering). Full WebGPU `TSL` compute shaders are deferred to a future phase when `RendererPort` / `ClothSolverPort` can target native GPU adapters.
2. **Cloth Mesh Topology:** Phase 1 simulates parametric cylindrical/paneled skirt and bodice prototype meshes derived from body measurements and active pattern descriptors rather than full arbitrary multi-seam triangular sewing remeshing with dart closing.
3. **Cloth Pin Shortcut vs Tool Rail:** Interactive 3D Cloth Pin placement (`cloth-pin`) is directly selectable via the 3D Simulation left tool rail (and verified in unit tests via `ClothSimKernel`), while single-key `P` keyboard shortcut wiring in `VisualStudioShell` is not yet registered in the global shortcut table and remains a minor ergonomic enhancement for a future pass.
4. **In-Session AC-09 State:** AC-09 validation entries inside `FitBenchmarksDrawer` remain in-session browser memory only (non-durable across reloads; exportable as JSON).

---

## 3. Responsive & Viewport Notes
1. **Pattern Atelier Canvas Area Breakdown:** At `1024×768` with the right Contextual Inspector docked open (`260px`), the full Pattern Atelier CAD viewport container (including its `24px` top/left drafting rulers) occupies `64.97%` of the viewport (`732 × 698 px`), and the inner SVG surface excluding the `24px` rulers occupies `60.68%` (`708 × 674 px`). Collapsing the right inspector via `Cmd/Ctrl+I` immediately expands usable drafting space to `> 86%`.
2. **Split `2D|3D` View Density:** Best experienced at `>= 1280px`; at `< 1024px`, users should use single-environment views (`Pattern Atelier` or `3D Simulation`) to keep touch and drafting targets spacious.
3. **Headless WebGL Readback:** Because Three.js `WebGLRenderer` intentionally keeps `preserveDrawingBuffer: false` for GPU memory efficiency, out-of-frame `2D Canvas drawImage()` pixel scraping reads a cleared buffer; visual rendering fidelity is directly verified via Playwright compositor PNG screenshots (`r2-sim3d-1440.png`, `r2-split-1440.png`).
