# Multiscale RUC-to-Continuum Homogenization (`homogenization-engine.ts`)

## 1. Purpose
`homogenizeTextileRuc()` bridges **Scale 1** (3D interlaced/looped yarn RUCs governed by discrete elastic rod mechanics and yarn-to-yarn Coulomb friction) to **Scale 2** (orthotropic nonlinear continuum shell constitutive parameters $W_{\text{eff}}(\mathbf{F}, \mathbf{K}, \mathbf{q})$ suitable for real-time garment simulation).

## 2. Boundary Conditions & Virtual Testing Battery
For a Representative Unit Cell of planar size $L_x \times L_y$, `applyAffinePeriodicState()` prescribes affine periodic boundary displacements $\mathbf{x}(\mathbf{X} + \mathbf{L}) = \mathbf{x}(\mathbf{X}) + \mathbf{F}\mathbf{L}$ on yarn endpoints while relaxing interior yarn vertices under internal rod forces and spatial-hash Coulomb friction.

Each homogenization run executes six virtual loading protocols via `runRucMechanicalTest()`:
1. **Uniaxial Axis 1** (Woven: Warp Y; Knitted: Course X) with transverse Poisson relaxation
2. **Uniaxial Axis 2** (Woven: Weft X; Knitted: Wale Y) with transverse Poisson relaxation
3. **Equibiaxial Tension** ($\mathbf{F} = \text{diag}(1+\varepsilon, 1+\varepsilon)$)
4. **Pure In-Plane Shear** ($F_{12} = \gamma$)
5. **Out-of-Plane Cylindrical Bending** (Axis 1 & Axis 2 curvatures $\kappa_1, \kappa_2 \in [0, 80]\text{ m}^{-1}$)
6. **Transverse Compression & Cyclic Load-Unload** (available on demand in Mechanical Lab)

## 3. Stress Extraction & Constitutive Fitting
At each load step, homogenized membrane stress combines virial yarn tension averaging $\frac{1}{A_0}\sum_e (T_e/\ell_e)\mathbf{e}\otimes\mathbf{e}$ with Hill-Mandel energy consistency $\partial \bar{W}/\partial \varepsilon$ and family-specific structural kinematics (crimp straightening in wovens vs. loop-leg rotation and jamming in knits).

`fitUniaxialPoly()` performs deterministic ordinary least-squares regression directly in **Green-Lagrange strain** $E = \varepsilon + \frac{1}{2}\varepsilon^2$ (for tensile curves) and engineering shear $\gamma$ (for shear curves) to fit $(E_1, \alpha_1)$, $(E_2, \alpha_2)$, and $(G_{12}, \beta_s)$, enforcing positive-definiteness and exact Maxwell-Betti reciprocity ($\nu_{21} = \nu_{12} E_2 / E_1$).

## 4. Measured Homogenization Accuracy (6 Canonical Samples)
| Reference Textile | Family / Subtype | $E_1$ (N/m) | $E_2$ (N/m) | $G_{12}$ (N/m) | $B_1$ ($\mu\text{N}\cdot\text{m}$) | Mean Fit Rel Error | Fit RMSE (N/m) | $\partial W/\partial \mathbf{F}$ Err |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Plain Cotton (1/1) | Woven / Plain | 83,248 | 47,468 | 4,622 | 159.95 | 12.00% | 493.58 | $3.53\times 10^{-11}$ |
| 2/2 Twill Cotton | Woven / Twill | 142,320 | 105,508 | 1,535 | 285.34 | 10.11% | 673.33 | $1.72\times 10^{-11}$ |
| 5H Satin Polyester | Woven / Satin | 245,213 | 185,250 | 809 | 59.55 | 7.32% | 915.85 | $1.83\times 10^{-11}$ |
| Single Jersey Cotton | Knitted / Jersey | 464 | 5,690 | 287 | 32.92 | 12.02% | 381.26 | $3.33\times 10^{-11}$ |
| 1×1 Rib Knit | Knitted / Rib | 333 | 3,237 | 140 | 30.86 | 9.65% | 189.63 | $3.19\times 10^{-11}$ |
| Interlock Knit | Knitted / Interlock | 1,546 | 15,038 | 670 | 42.96 | 11.25% | 880.86 | $3.26\times 10^{-11}$ |

## 5. Out-of-Domain (OOD) Safeguard
Every calibrated `HomogenizedConstitutiveParams` stores its tested `validDomain` (`maxStrain1`, `minStrain1`, `maxStrain2`, `minStrain2`, `maxShearAngleRad`, `maxCurvatureInvM`). Any query outside this envelope is explicitly flagged by `checkConstitutiveDomain()` so downstream tools never silently extrapolate beyond calibrated bounds.
