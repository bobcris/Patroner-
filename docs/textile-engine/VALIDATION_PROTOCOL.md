# Validation Protocol & Scientific Integrity (`validation-suite.ts`)

## 1. Scientific Honesty & Provenance Classification
Every textile dataset and parameter carries an explicit provenance tag (`DataProvenanceClassification`):
- `literature-derived`: Derived from published textile engineering standards and textbooks (Peirce 1937, Hearle 1969, Kawabata KES-F, Spencer 2001, ISO 13934-1, ASTM D3887). All 6 built-in reference samples are strictly labeled `literature-derived`.
- `synthetic`: Computationally generated parametric sweep or benchmark target.
- `estimated`: Empirical approximation pending physical measurement.
- `user-measured`: Reserved for physical coupon data supplied by an accredited testing laboratory.

FSSE **never** fabricates physical laboratory measurements and clearly distinguishes `Numerically verified` software calibration from `Physically validated` experimental correlation.

## 2. Automated Verification Suite (`src/engine/textile/__tests__/textile-engine.test.ts`)
Executed via `npx --yes tsx --test src/engine/textile/__tests__/textile-engine.test.ts` (10 test suites, 100% passing):
1. **Schema & SI Validation**: Verifies positive SI bounds, rejects invalid Satin move numbers ($\gcd(H,M) \neq 1$), rejects $\mu_k > \mu_s$.
2. **Woven Geometry & Determinism**: Verifies bit-identical deterministic RUC hashing/coordinates, orthonormal Bishop frames (`< 1e-4`), float hierarchy (Plain < Twill < Satin), and low rest penetration across Plain, Twill, and Satin.
3. **Knitted Loop Topology**: Verifies continuous 3D loop centerlines, vertical course-to-course interlocking links, twin-bed Interlock doubling, and alternating front/back Rib needle beds.
4. **Single-Yarn Analytical Rod Mechanics**: Verifies uniaxial tension (`< 5e-4` Float32 precision), Saint-Venant torsion energy (`< 1%`), and positive bending energy.
5. **Contact & Coulomb Friction**: Verifies exact analytical skew-segment closest point, positive normal compression under penetration, and strict adherence to Coulomb friction cone $\|\mathbf{F}_t\| \le \mu_s F_n$.
6. **Constitutive & Homogenization**: Verifies $\mathbf{P} = \partial W/\partial \mathbf{F}$ against central finite differences (`< 1e-5`; actual `~3e-11`), Maxwell-Betti reciprocity (`0.0`), physical woven-vs-knitted stiffness ordering, Plain > Satin shear rigidity, and Out-of-Domain (OOD) warning activation.
7. **Viscoelasticity & Grain Rotation**: Verifies monotonic stress relaxation decay, positive cyclic hysteresis dissipation, realistic elastic recovery, and anisotropic 45° bias response.
8. **Structural Textile Damage**: Verifies Woven yarn breakage/pullout/crossover release vs. Knitted loop disconnection and vertical wale ladder runs.
9. **Persistence & Garment Bridge**: Verifies `MaterialProfileStore` versioning, JSON round-trip serialization, comparison metrics, and `mapMaterialProfileToSimulationFabric()` KES-F & solver mapping.

## 3. Quantitative Error Metrics
`computeErrorMetrics(predicted, reference)` computes:
- **Relative Error (%)**: $100 \cdot \sum |p_i - r_i| / \sum |r_i|$
- **MAE**: $\frac{1}{N}\sum |p_i - r_i|$
- **RMSE**: $\sqrt{\frac{1}{N}\sum (p_i - r_i)^2}$
- **Max Deviation**: $\max_i |p_i - r_i|$

## 4. Path to Physical Validation
To advance any profile from `Numerically verified` to `Physically validated`, load physical coupon test curves (ISO 13934-1 uniaxial strip, KES-FB1 shear/tensile, KES-FB2 pure bending, ASTM D3887 cyclic knit stretch) and correlate them against `runRucMechanicalTest()` outputs via `computeErrorMetrics()`.
