# Scientific Foundations

## 1. Multiscale Physical Formulation
Textiles are hierarchical fibrous assemblies whose macroscopic drape, stretch, shear locking, and hysteresis emerge directly from yarn-level architecture and inter-yarn contact rather than isotropic continuum elasticity. FSSE formalizes this hierarchy in strictly consistent SI units ($\text{m}, \text{kg}, \text{s}, \text{N}, \text{Pa}, \text{N/m}, \text{N}\cdot\text{m}$).

### 1.1 Scale 0 → Scale 1 Effective Fiber-to-Yarn Mechanics
Given linear mass density $\mu_{\text{tex}}$ ($\text{tex} = 10^{-6}\text{ kg/m}$), fiber density $\rho_f$, and packing fraction $\phi$:
$$A_f = \frac{\mu_{\text{tex}} \cdot 10^{-6}}{\rho_f}, \qquad A_{\text{env}} = \frac{A_f}{\phi} = \pi a b$$
where $a$ and $b$ are the in-plane major and thickness-normal minor semi-axes of the yarn cross-section. With physical twist $T$ ($\text{turns/m}$) and mean radius $\bar{r} = \frac{1}{2}(a+b)$, the surface helix obliquity angle $\alpha = \arctan(2\pi \bar{r} |T|)$ yields:
$$EA = E_f A_f \cos^2(\alpha) \cdot \eta_{\text{cohesion}}(\alpha, \mu_{ff})$$
For bending rigidity $EI$, staple and multifilament yarns permit inter-fiber sliding during bending (Hearle, Grosberg & Backer 1969), so effective yarn flexural rigidity is scaled by a twist- and friction-dependent slip factor $\eta_{\text{bend}} \in [0.05, 0.85]$ applied to the elliptical second moment of area $I = \frac{\pi}{4} a b^3 \phi$.

### 1.2 Scale 1 Discrete Elastic Rod Kinematics & Energy
Each yarn centerline is discretized into vertices $\mathbf{x}_0, \dots, \mathbf{x}_{N-1}$ with edges $\mathbf{e}_i = \mathbf{x}_{i+1} - \mathbf{x}_i$, rest lengths $\bar{\ell}_i$, and orthonormal Bishop parallel-transport frames $(\mathbf{t}_i, \mathbf{u}_i, \mathbf{v}_i)$:
- **Axial Stretching**: $E_s = \frac{1}{2} \sum_i k_{\text{eff}}(\varepsilon_i) \varepsilon_i^2 \bar{\ell}_i$, where $\varepsilon_i = \|\mathbf{e}_i\|/\bar{\ell}_i - 1$ with nonlinear tensile fiber lock ($1 + 6\varepsilon_i^2$) and soft buckling compliance ($0.22 EA$) in axial compression.
- **Curvature-Binormal Bending** (Bergou et al. 2008):
  $$(\kappa\mathbf{b})_i = \frac{2 \mathbf{e}_{i-1} \times \mathbf{e}_i}{\|\mathbf{e}_{i-1}\|\|\mathbf{e}_i\| + \mathbf{e}_{i-1}\cdot\mathbf{e}_i}, \qquad E_b = \frac{1}{2} \sum_{i=1}^{N-2} \frac{EI_i}{\tilde{\ell}_i} \|(\kappa\mathbf{b})_i - (\kappa\mathbf{b})_{\text{rest}, i}\|^2$$
- **Torsion / Twist**: $E_t = \frac{1}{2} \sum_{i=1}^{N-2} \frac{GJ_i}{\tilde{\ell}_i} (\Delta\theta_i - \Delta\bar{\theta}_i)^2$.

### 1.3 Inter-Yarn Contact & Coulomb Friction
Non-adjacent segment pairs within spatial-hash proximity are resolved via exact analytical segment-segment closest points. Penetration $\delta = R_{\text{eff},A}(\mathbf{n}) + R_{\text{eff},B}(\mathbf{n}) - d > 0$ produces nonlinear transverse yarn compaction:
$$F_n = k_n \delta \left(1 + 8 (\delta / R_{\text{sum}})^2\right)$$
Tangential slip history $\mathbf{u}_t$ is projected onto the tangent plane and evaluated against the Coulomb friction cone:
$$\|\mathbf{F}_t^{\text{trial}}\| \le \mu_s F_n \implies \text{stick}, \qquad \|\mathbf{F}_t^{\text{trial}}\| > \mu_s F_n \implies \mathbf{F}_t = \mu_k F_n \frac{\mathbf{F}_t^{\text{trial}}}{\|\mathbf{F}_t^{\text{trial}}\|}$$

### 1.4 Scale 2 Orthotropic Nonlinear Hyperelasticity & Viscoelasticity
With 2D deformation gradient $\mathbf{F} = \partial\mathbf{x}/\partial\mathbf{X}$ and Green-Lagrange strain $\mathbf{E} = \frac{1}{2}(\mathbf{F}^T\mathbf{F}-\mathbf{I})$, the homogenized continuum strain energy per unit reference area is:
$$W(\mathbf{F}, \mathbf{K}) = \frac{1}{2}\left(C_{11} E_{11}^2 + C_{22} E_{22}^2 + 2 C_{12} E_{11} E_{22} + 4 G_{12} E_{12}^2\right) + \frac{\alpha_1}{4}\langle E_{11}\rangle_+^4 + \frac{\alpha_2}{4}\langle E_{22}\rangle_+^4 + \frac{\beta_s}{4}(2E_{12})^4 + W_{\text{lock}} + W_{\text{bend}}(\mathbf{K})$$
Maxwell-Betti orthotropic reciprocity ($\nu_{12} E_2 = \nu_{21} E_1$) and positive-definiteness ($1 - \nu_{12}\nu_{21} > 0$) are enforced identically. Time-dependent relaxation and cyclic hysteresis follow the Generalized Maxwell exponential convolution recurrence (Simo & Hughes 1998).

## 2. Explicit Modeling Assumptions & Limitations
- Fiber-level behavior (Scale 0) is homogenized analytically into yarn stiffnesses; individual fiber-to-fiber migration inside a yarn is not explicitly resolved.
- Reference calibration datasets (`reference-datasets.ts`) are `literature-derived` structural priors, not newly measured proprietary laboratory coupon tests.
- Quasistatic RUC homogenization assumes periodic boundary displacement fields without stochastic yarn unevenness.
