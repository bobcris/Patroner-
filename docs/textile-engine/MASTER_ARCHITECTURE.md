# Patroner Multiscale Fabric Structure Simulation Engine (FSSE) — Master Architecture

## 1. Purpose & Design Philosophy
The Patroner Multiscale Fabric Structure Simulation Engine (`src/engine/textile/`) replaces generic isotropic surface approximations with a deterministic, SI-unit multiscale pipeline spanning four physical scales:

- **Scale 0 — Effective Fiber Material Scale** (`textile-schema.ts`): Models fiber class (`cotton`, `polyester`, `wool`, `silk`, `nylon`, `linen`, `elastane-blend`), spinning architecture (`staple-spun`, `multifilament`, `monofilament`, `core-spun`), fiber modulus $E_f$, bulk density $\rho_f$, packing fraction $\phi$, inter-fiber friction $\mu_{ff}$, surface static/kinetic Coulomb friction ($\mu_s, \mu_k$), breaking strain $\varepsilon_{\text{break}}$, and viscoelastic damping. *Explicit Scope Boundary*: Scale 0 parameterizes effective fiber-assembly behavior mapped analytically to yarn stiffnesses; individual micron-scale fiber contact is not simulated directly.
- **Scale 1 — Yarn & Textile Construction Scale** (`yarn-geometry.ts`, `yarn-mechanics.ts`, `woven-engine.ts`, `knitted-engine.ts`, `contact-friction.ts`): Represents continuous 3D yarn centerlines $\mathbf{r}(s)$ with parallel-transported Bishop material frames $(\mathbf{t}, \mathbf{u}, \mathbf{v})$, physical twist $\theta(s)$, circular/elliptical/lenticular cross-sections, geometrically nonlinear Discrete Elastic Rod mechanics (axial, curvature-binormal bending, torsion, transverse compression), independent **Woven** and **Knitted** Representative Unit Cell (RUC) generators, and a shared spatial-hash **Yarn Contact & Coulomb Friction** solver.
- **Scale 2 — Fabric Continuum Scale** (`constitutive-mechanics.ts`, `homogenization-engine.ts`): Derives orthotropic nonlinear hyperelastic strain energy densities $W_{\text{eff}}(\mathbf{F}, \mathbf{K}, \mathbf{q})$ and Generalized Maxwell viscoelastic relaxation states directly from periodic RUC virtual mechanical experiments, with analytical stress derivatives $\mathbf{P} = \partial W / \partial \mathbf{F}$ verified against central finite differences and explicit Out-of-Domain (OOD) detection.
- **Scale 3 — Garment Scale Integration** (`garment-bridge.ts`, `SimulationRuntimeContext.tsx`): Translates calibrated `MaterialProfileRecord` instances (with cutting grain orientation $\theta_{\text{grain}}$) into Patroner's native `SimulationFabricPreset` (`EnhancedFabricProperty` + `CloFabricPhysicsSpec` + `FabricCharacteristicsDna`) consumed by the live 3D XPBD/FEM cloth solver and procedural PBR shaders.

## 2. Subsystem Map
| Module | File Path | Responsibility |
| :--- | :--- | :--- |
| Versioned Schema & Validator | `src/engine/textile/textile-schema.ts` | SI data contracts, fiber-to-yarn mechanics derivation, FNV-1a structural hashing, deterministic JSON serialization |
| Continuous Yarn Geometry | `src/engine/textile/yarn-geometry.ts` | Catmull-Rom spline resampling, arc-length reparameterization, Bishop frames, swept 3D cross-section mesh builder |
| Discrete Elastic Rod Mechanics | `src/engine/textile/yarn-mechanics.ts` | Bergou-style axial, curvature-binormal bending, torsion energies, analytical forces, relaxation solver |
| Woven Structural Engine | `src/engine/textile/woven-engine.ts` | Independent Plain (1/1), parameterized Twill, and parameterized Satin RUC generator |
| Knitted Structural Engine | `src/engine/textile/knitted-engine.ts` | Independent Single Jersey, Rib (1×1/2×2), and Interlock continuous-loop RUC generator |
| Shared Contact & Friction | `src/engine/textile/contact-friction.ts` | 3D spatial-hash broadphase, exact segment-segment narrowphase, elliptical radius, Coulomb stick-slip |
| Continuum Constitutive Model | `src/engine/textile/constitutive-mechanics.ts` | Orthotropic nonlinear $W(\mathbf{F}, \mathbf{K}, \mathbf{q})$, $\mathbf{P} = \partial W / \partial \mathbf{F}$, Maxwell viscoelasticity, OOD guard |
| Multiscale Homogenization | `src/engine/textile/homogenization-engine.ts` | Periodic RUC virtual test harness (uniaxial, biaxial, shear, bending, compression, cyclic) and constitutive fitting |
| Structural Damage & Tearing | `src/engine/textile/structural-damage.ts` | Woven yarn breakage/pullout/interlacing failure and Knitted loop disconnect/unraveling/vertical wale runs |
| Reference Calibration Library | `src/engine/textile/reference-datasets.ts` | 6 literature-derived reference textile samples (3 Woven, 3 Knitted) with explicit provenance |
| Validation & Profiling | `src/engine/textile/validation-suite.ts` | Automated validation protocol, relative error/MAE/RMSE metrics, memory & runtime profiling |
| Persistence Repository | `src/engine/textile/material-profile-store.ts` | Versioned profile CRUD, `localStorage` persistence, JSON import/export, side-by-side comparison |
| Scale 3 Garment Bridge | `src/engine/textile/garment-bridge.ts` | Grain-rotated orthotropic mapping to Patroner `SimulationFabricPreset` & KES-F equivalents |
| Integrated 3D Studio UI | `src/features/simulation-3d/textile-lab/` | 5-tab Textile Laboratory drawer (`TextileLaboratoryDrawer.tsx`, `TextileLabViewport3D.tsx`, `TextileLabCharts.tsx`) |

## 3. Data Flow
```
Scale 0 (FiberMaterialSpec)
   │  deriveYarnMechanicsFromFiber()
   ▼
Scale 1 (YarnDefinition + Woven/Knitted Construction)
   │  generateWovenRuc() / generateKnittedRuc()
   ▼
TextileRucAssembly (3D Centerlines, Bishop Frames, Interlacing / Loop Graph)
   │  runRucMechanicalTest() [Discrete Elastic Rods + Spatial-Hash Coulomb Friction]
   ▼
Scale 2 (HomogenizedConstitutiveParams W_eff(F, K, q) + CalibrationMetadata)
   │  MaterialProfileStore (Versioned JSON / localStorage)
   │  mapMaterialProfileToSimulationFabric(profile, grainAngleDeg)
   ▼
Scale 3 (Patroner 3D Studio SimulationRuntimeContext → Live 3D Garment Solver)
```

## 4. Separation of Concerns & Determinism
- **Zero UI/DOM coupling in `src/engine/textile/`**: All physics, geometry, homogenization, damage, and persistence modules run identically in Node.js test harnesses and browser runtimes.
- **Deterministic Execution**: Zero `Math.random()` calls in geometry, contact, or homogenization; identical `TextileDefinition` inputs yield bit-identical `structuralHash` and centerline coordinates.
- **Non-Breaking Extension**: Existing Patroner 3D fabrics (`EXTENDED_SIMULATION_FABRICS`), 2D CAD tools, and garment presets remain untouched; calibrated FSSE materials register cleanly via `registerDynamicSimulationFabric()`.
