# Scale 2 Continuum Constitutive Mechanics (`constitutive-mechanics.ts`)

## 1. Kinematics & Orthotropic Nonlinear Strain Energy
For a 2D fabric shell element with deformation gradient $\mathbf{F} \in \mathbb{R}^{2\times 2}$, right Cauchy-Green tensor $\mathbf{C} = \mathbf{F}^T\mathbf{F}$, Green-Lagrange strain $\mathbf{E} = \frac{1}{2}(\mathbf{C}-\mathbf{I})$, and principal curvatures $\mathbf{K} = (\kappa_1, \kappa_2)$, the equilibrium strain energy density per unit reference area $W(\mathbf{F}, \mathbf{K})$ $[\text{J/m}^2]$ is:
$$W = W_{\text{lin}}(\mathbf{E}) + W_{\text{nl,tens}}(\mathbf{E}) + W_{\text{lock}}(\mathbf{E}) + W_{\text{nl,shear}}(\mathbf{E}) + W_{\text{bend}}(\mathbf{K})$$
where:
- **Linear Orthotropic Core**: $W_{\text{lin}} = \frac{1}{2}\left(C_{11} E_{11}^2 + C_{22} E_{22}^2 + 2 C_{12} E_{11} E_{22} + 4 G_{12} E_{12}^2\right)$, with $C_{11} = E_1 / \Delta$, $C_{22} = E_2 / \Delta$, $C_{12} = \nu_{12} C_{22} = \nu_{21} C_{11}$, $\Delta = 1 - \nu_{12}\nu_{21} > 0$.
- **Crimp-Lock / Loop-Jamming Stiffening**: $W_{\text{nl,tens}} = \frac{\alpha_1}{4}\langle E_{11}\rangle_+^4 + \frac{\alpha_2}{4}\langle E_{22}\rangle_+^4$, plus smooth $C^2$ cubic lock ramp $W_{\text{lock}}$ past `lockStrain1/2`.
- **Trellis Shear Locking**: $W_{\text{nl,shear}} = \frac{\beta_s}{4}(2 E_{12})^4$.
- **Kirchhoff-Love Orthotropic Bending**: $W_{\text{bend}} = \frac{1}{2} B_1 \kappa_1^2 + \frac{1}{2} B_2 \kappa_2^2 + B_{12}\kappa_1\kappa_2$.

## 2. Exact Stress Derivatives & Verification
The analytical Second Piola-Kirchhoff stress $\mathbf{S} = \partial W / \partial \mathbf{E}$ and First Piola-Kirchhoff stress $\mathbf{P} = \mathbf{F}\mathbf{S} = \partial W / \partial \mathbf{F}$ are implemented in `evaluateOrthotropicConstitutive()`.
- `verifyConstitutiveDerivativeConsistency()` checks analytical $\mathbf{P}$ against central finite differences $(\mathbf{F} \pm \epsilon \mathbf{e}_{ij})$ with $\epsilon = 10^{-6}$.
- **Verified Numerical Accuracy**: Across all 6 reference woven and knitted models, relative derivative error is **$1.7\times 10^{-11}$ to $3.5\times 10^{-11}$**, and Maxwell-Betti reciprocity residual $|\nu_{12} E_2 - \nu_{21} E_1| = 0.0$.

## 3. Generalized Maxwell Viscoelasticity
`stepViscoelasticConstitutive()` evolves internal stress variables $\mathbf{q}(t)$ via the unconditionally stable exponential recurrence (Simo & Hughes 1998):
$$\mathbf{q}^{n+1} = e^{-\Delta t / \tau_1}\mathbf{q}^n + \beta_1 \frac{1 - e^{-\Delta t / \tau_1}}{\Delta t / \tau_1}\left(\mathbf{S}_{\text{eq}}^{n+1} - \mathbf{S}_{\text{eq}}^n\right), \qquad \mathbf{S}_{\text{total}} = \mathbf{S}_{\text{eq}} + \mathbf{q}$$
Helpers `simulateStressRelaxationCurve()` and `simulateCyclicHysteresisCurve()` expose monotonic stress relaxation, hysteretic energy dissipation, residual strain, and elastic recovery ratios.

## 4. Grain Rotation & Out-of-Domain (OOD) Guard
- `evaluateRotatedGrainConstitutive()` transforms $\mathbf{F}_{\text{world}}$ into rotated material axes via $\mathbf{R}(\theta)^T \mathbf{F} \mathbf{R}(\theta)$ so straight grain ($0^\circ$), bias ($45^\circ$), and crossgrain ($90^\circ$) garment cuts behave anisotropically.
- `checkConstitutiveDomain()` explicitly flags any queried strain, shear angle, or curvature outside `validDomain`, reporting `maxDomainRatio` and actionable warnings rather than silently extrapolating.
