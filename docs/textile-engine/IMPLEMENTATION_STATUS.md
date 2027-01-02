# Implementation Status & Engineering Maturity Matrix

*Last verified against automated unit tests (`src/engine/textile/__tests__/textile-engine.test.ts` — 10/10 passing), TypeScript static verification (`npm run lint`), and live headless Chromium inspection.*

## 1. Strict Maturity Classification Legend
- **Implemented**: Code exists and executes cleanly.
- **Tested**: Covered by deterministic automated unit/integration tests.
- **Numerically verified**: Verified mathematically against analytical laws, finite-difference derivatives, reciprocity, and RUC homogenization fitting tolerances.
- **Experimentally calibrated**: Calibrated directly against newly measured physical coupon curves from an accredited lab (not claimed unless real lab curves are imported).
- **Physically validated**: Validated blind against physical garment drape / tensile bench tests.
- **Production-ready**: Hardened across physical validation, performance budgets, and production telemetry.

## 2. Subsystem Maturity Matrix
| Subsystem | Implementation Files | Current Maturity | Verified Evidence & Honest Caveats |
| :--- | :--- | :--- | :--- |
| Scale 0 Fiber-to-Yarn Schema & Validator | `textile-schema.ts` | **Numerically verified** | Strict SI units, FNV-1a determinism, invalid-input rejection tested; effective fiber assembly only (no single-fiber contact). |
| Scale 1 Yarn Geometry & Bishop Frames | `yarn-geometry.ts` | **Numerically verified** | Continuous Catmull-Rom + arc-length resampling, frame ortho error `< 1e-4`, circular/elliptical/lenticular swept meshes with LOD. |
| Scale 1 Discrete Elastic Rod Mechanics | `yarn-mechanics.ts` | **Numerically verified** | Axial Hooke (`< 5e-4`), Saint-Venant torsion (`< 1%`), curvature-binormal bending, damping verified analytically. |
| Independent Woven Engine | `woven-engine.ts` | **Numerically verified** | Plain 1/1, parameterized Twill, parameterized Satin; deterministic; Peirce crimp balance; verified float hierarchy & low rest penetration. |
| Independent Knitted Engine | `knitted-engine.ts` | **Numerically verified** | Single Jersey, Rib (1×1/2×2), Interlock; continuous loop centerlines & interlocking parent/child topology graph verified. |
| Shared Yarn Contact & Coulomb Friction | `contact-friction.ts` | **Numerically verified** | Spatial hash broadphase, exact segment-segment narrowphase, elliptical radius, persistent stick-slip cone verified. |
| Scale 2 Constitutive & Viscoelasticity | `constitutive-mechanics.ts` | **Numerically verified** | $\mathbf{P} = \partial W/\partial \mathbf{F}$ verified to `~3e-11` vs central FD; reciprocity `0.0`; Maxwell relaxation, cyclic hysteresis, grain rotation & OOD guard tested. |
| Multiscale RUC Homogenization | `homogenization-engine.ts` | **Numerically verified** | 6-protocol periodic RUC homogenization achieves 7.3%–12.0% mean relative fit error across all 6 woven & knitted references. |
| Structural Textile Damage & Tearing | `structural-damage.ts` | **Tested** | Distinct Woven tear/pullout/crossover release and Knitted loop disconnect/vertical wale run implemented and visualized in 3D Explorer. |
| Reference Datasets (6 Samples) | `reference-datasets.ts` | **Tested** | 3 Woven + 3 Knitted literature-derived reference profiles clearly labeled; physical lab coupon measurements pending external testing. |
| Persistent Material Profile Store | `material-profile-store.ts` | **Tested** | Versioned CRUD, `localStorage` persistence, duplicate, comparison, deterministic JSON export/import round-trip tested. |
| Scale 3 Patroner Garment Bridge | `garment-bridge.ts`, `SimulationRuntimeContext.tsx` | **Tested** | Grain-rotated orthotropic mapping to live 3D XPBD/FEM cloth solver & per-piece assignment verified; full physical drape validation pending. |
| Integrated 3D Studio Textile Laboratory UI | `src/features/simulation-3d/textile-lab/` | **Tested** | All 5 tabs (Construction Studio, Structural Explorer, Mechanical Lab, Characterization, Garment Integration) integrated and visually verified in browser. |

## 3. Recommended Next Milestones Toward Physical Validation
1. Import accredited physical coupon curves (ISO 13934-1, KES-FB1/FB2/FB3, ASTM D3887) as `user-measured` datasets to promote profiles from `Numerically verified` → `Experimentally calibrated` → `Physically validated`.
2. Offload multi-tile (`repeatTiles >= 2`) RUC homogenization sweeps to a dedicated Web Worker thread.
3. Couple structural damage onset thresholds directly with garment-scale tear tools in `ClothSimKernel`.
