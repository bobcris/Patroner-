# Performance & Memory Report

## 1. Measurement Methodology
All metrics below were measured directly by running `validateReferenceTextileSample()` via `npx --yes tsx` on the real FSSE engine (Node.js V8 single-threaded execution, full RUC generation + rest contact inspection + 6-protocol periodic RUC homogenization + derivative consistency verification + cyclic viscoelastic hysteresis).

## 2. Measured End-to-End Homogenization & Memory Benchmarks
| Reference Textile | Yarns | Rod Segments | RUC TypedArray Memory | Full 6-Test Homogenization Time |
| :--- | :---: | :---: | :---: | :---: |
| Plain Cotton (1/1) | 8 | 256 | 21.3 KB | 848.9 ms |
| 2/2 Twill Cotton | 8 | 256 | 21.3 KB | 977.7 ms |
| 5H Satin Polyester | 10 | 400 | 33.1 KB | 1,087.0 ms |
| Single Jersey Cotton | 3 | 126 | 10.4 KB | 147.8 ms |
| 1×1 Rib Knit | 3 | 168 | 13.9 KB | 220.1 ms |
| Interlock Double-Knit | 6 | 252 | 20.9 KB | 689.8 ms |

*Note*: Single interactive RUC generation (`generateWovenRuc` / `generateKnittedRuc`) completes in **3–25 ms**, enabling live parameter slider editing inside Construction Studio. Single interactive virtual mechanical tests (`runRucMechanicalTest`) complete in **25–180 ms**.

## 3. Data-Oriented Optimization & Complexity Controls
- **Flat TypedArrays**: All centerline positions, tangents, Bishop directors, strains, and forces live in contiguous `Float32Array` / `Uint8Array` buffers, keeping per-RUC memory between **10.4 KB and 33.1 KB**.
- **Spatial-Hash Broadphase**: `YarnContactFrictionSolver` hashes segments into 3D grid cells of size $3 r_{\max}$, maintaining $O(N)$ average contact detection cost instead of $O(N^2)$.
- **Configurable Swept Mesh LOD**: `buildSweptYarnsMesh()` exposes `radialSegments` (`6..16` sides) and `axialStride`, keeping interactive 3D Explorer triangle counts compact (`~2k–12k` triangles).
- **On-Demand 3D Viewport Rendering**: `TextileLabViewport3D.tsx` renders only when camera, parameters, or deformation change (`requestRender()` coalescing + `WebGL2RenderingContext.fenceSync` pacing on software WebGL/SwiftShader), consuming zero idle CPU/GPU cycles when viewing charts or parameters.

## 4. Known Scaling Constraints & Future Acceleration
- Multi-tile RUC homogenization (`repeatTiles >= 2`, `> 1,200` rod segments) runs synchronously on the main thread if invoked directly; offloading full homogenization sweeps to a dedicated Web Worker is the planned next optimization when large multi-repeat swatches are calibrated interactively.
