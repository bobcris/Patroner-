# Yarn Geometry & Discrete Elastic Rod Mechanics

## 1. Continuous Parametric Centerline & Material Frames (`yarn-geometry.ts`)
Every yarn is represented by a `YarnCenterline` backed by flat `Float32Array` buffers:
- **Centerline**: $\mathbf{r}(s_i) \in \mathbb{R}^3$ sampled uniformly in arc length $s_i \in [0, L]$ via `resampleCatmullRomCurve` followed by `reparameterizeByArcLength`.
- **Bishop Parallel-Transport Frames**: Initialized with unit normal $\mathbf{u}_0$ aligned near fabric normal $(0,0,1)$ and propagated across consecutive unit edge tangents $\mathbf{t}_{i-1} \to \mathbf{t}_i$ via minimum-rotation Rodrigues transport (`parallelTransportVector`) with explicit Gram-Schmidt re-orthogonalization to eliminate Float32 drift (`maxFrameOrthogonalityError < 1e-4`).
- **Physical Yarn Twist**: Material frame twist angle $\theta_e = 2\pi T s_{\text{mid}}$ (`twistTurnsPerM`) tracks rest twist gradients $\Delta\bar{\theta}_i$ and drives helical ply shading UVs on the swept 3D mesh.
- **Variable Cross-Sections**: Supports `circular`, `elliptical`, and `lenticular` (superellipse) cross-sections with area-preserving local contact flattening ($b' = f b$, $a' = a/\sqrt{f}$).

## 2. Swept 3D Mesh Generation & LOD
`buildSweptYarnsMesh()` constructs indexed triangle meshes directly from `YarnCenterline[]` with configurable radial subdivision (`radialSegments ∈ [6, 20]`), axial stride LOD, per-vertex centerline mapping (`centerlineVertexMap`, `yarnIndexMap`) for strain/damage heatmaps, and broken-segment omission (`brokenSegmentsByYarn`) so severed yarns render cleanly with physical gaps.

## 3. Discrete Elastic Rod Mechanics Kernel (`yarn-mechanics.ts`)
`accumulateYarnInternalForces()` evaluates exact discrete energies and analytical nodal gradients:
1. **Axial Tension / Buckling**:
   $$T_e = k_{\text{eff}}(\varepsilon_e)\,\varepsilon_e, \qquad k_{\text{eff}} = \begin{cases} EA(1 + 6\varepsilon_e^2) & \varepsilon_e \ge 0 \\ 0.22\,EA & \varepsilon_e < 0 \end{cases}$$
2. **Curvature-Binormal Bending** (Bergou et al. 2008):
   Computes $(\kappa\mathbf{b})_i$ and exact projected edge gradients $\partial E_b/\partial \mathbf{e}_{i-1}$ and $\partial E_b/\partial \mathbf{e}_i$, referencing heat-set rest curvature $(\kappa\mathbf{b})_{\text{rest}, i}$ (higher retention `0.78` in knitted loops vs `0.42` in woven yarns).
3. **Torsion**: Restores twist angle differences toward $\Delta\bar{\theta}_i$ with stiffness $GJ / \tilde{\ell}_i$.
4. **Jacobi-Preconditioned Relaxation** (`integrateYarnRelaxationStep`): Normalizes nodal updates by local diagonal stiffness $k_{\text{diag}} \approx 2EA/\bar{\ell} + 6EI/\bar{\ell}^3$ with displacement clamping and velocity damping so stiff micron-scale rods converge deterministically without timestep explosion.

## 4. Analytical Verification
`runSingleYarnMechanicalVerification()` verifies:
- Uniaxial small-strain tension matches analytical Hooke+nonlinear law within Float32 precision (`< 5e-4` relative error).
- Uniform twist energy matches analytical Saint-Venant torsion energy (`< 1%` relative error).
- Circular arc bending yields strictly positive finite bending energy.
