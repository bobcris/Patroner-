# NP-2 Performance & Runtime Guardrails Report

**Program:** NP-2 (`NP2-W0` – `NP2-W5`)  
**Runtime Environment:** Vite production build + Headless Chromium SwiftShader CPU WebGL2 + Node.js `tsx --test`

---

## 1. Production Bundle Metrics (`dist/assets/`)

| Asset | Uncompressed Size | Purpose |
|---|---|---|
| `cloth-sim.worker-*.js` | `18,912 B` (`18.5 KiB`) | Dedicated Phase 1 XPBD/Verlet Web Worker physics bundle (zero Three.js or React coupling) |
| `index-*.css` | `112,612 B` (`110.0 KiB`) | Compiled Tailwind CSS v4 styles |
| `index-*.js` | `5,419,187 B` (`5,292.2 KiB`) | Main SPA bundle (includes Three.js `^0.187.0` + existing CAD/Studio/Production modules) |

- Vite production compile time (`compile_applet`): ~`4–5 s`.
- TypeScript strict check (`tsc --noEmit` via `lint_applet`): `0` errors.

---

## 2. Asynchronous 3D Cloth Simulation & Renderer Guardrails (`NP2-W3`)

| Metric / Guardrail | Measured / Verified Value | Implementation Basis |
|---|---|---|
| Physics Worker Architecture | Dedicated ES Module Web Worker (`cloth-sim.worker.ts`) | Offloads XPBD/Verlet solver off the UI thread |
| Memory Transfer Mechanism | Transferable `ArrayBuffer`s (`positions`, `normals`, `strainMap`, `pressureMap`, `easeMap`) | Zero `SharedArrayBuffer` / COOP-COEP requirement |
| Measured Live Physics Throughput (CPU SwiftShader browser) | `19` deterministic simulation steps in `750 ms` (~`25.3 steps/s` while UI remained fully interactive) | Measured in Round 2 Playwright run (`Step #19`) |
| Mesh Geometry Density (Default Midi Skirt) | `900 vertices`, `1,728 triangles` | Bounded software-GL friendly vertex budget |
| Software-WebGL Guardrail (`isSoftwareGl`) | Auto-detected SwiftShader (`Three.js WebGL2 (SW)`), caps `pixelRatio = 1`, disables shadow maps, uses coalesced on-demand `requestRender()` + `afterDraw()` loop pacing | Prevents frame-queue starvation in CPU/headless WebGL |
| Overlay Compositing Guardrail | Zero `backdrop-blur` over WebGL canvas (`SimulationTransportHud`, `Simulation3DWorkspace`) | Verified statically in `np2-shell-integration.test.ts` |
| 3D Viewport Initial Mount Latency (SwiftShader) | `2,095 ms` (includes WebGPU adapter probe, WebGL2 init, RoomEnvironment PMREM bake, initial worker mesh transfer, and `800 ms` settle window) | Measured end-to-end in Round 2 Playwright |
| WebGL Resource Teardown | Full `.dispose()` on geometries, materials, textures, PMREM target, OrbitControls, and renderer on unmount | Implemented in `ThreeRendererAdapter.dispose()` |

---

## 3. Interaction & Kernel Timing

| Operation | Measured Timing |
|---|---|
| Command Palette (`Ctrl+K`) open + search `"Production"` + execute + environment mount | `1,415 ms` total (includes scripted `420 ms` synthetic waits; sub-100ms interactive filter response) |
| Unit-tested `ClothSimKernel` deterministic stability (multi-step headless Node) | `242.8 ms` (`np2-simulation-ports.test.ts`) |
| Unit-tested 6-fabric catalog drape differentiation (`silk` vs `denim` + `ponte-roma`) | `200.4 ms` (`np2-simulation-ports.test.ts`) |
| Unit-tested `ClothPin` immobilization constraint | `99.5 ms` (`np2-simulation-ports.test.ts`) |
| Unit-tested `WorkerClothSolverAdapter` stale-revision rejection & baseline/proposal isolation | `25.4 ms` (`np2-simulation-ports.test.ts`) |
