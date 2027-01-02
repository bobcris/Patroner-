# Shared Yarn-to-Yarn Contact & Coulomb Friction Engine (`contact-friction.ts`)

## 1. Unified Contact Architecture
`YarnContactFrictionSolver` operates identically across Woven interlacing contacts and Knitted loop-to-loop contacts without hardcoded construction-specific contact tables.

## 2. Broadphase & Narrowphase Detection
1. **3D Uniform Spatial Hashing**: Each intact segment's AABB (padded by yarn major radius + optional proximity margin) is hashed into integer cells of width $h_{\text{cell}} = \max(2\times 10^{-4},\, 3 r_{\max} + m_{\text{prox}})$, avoiding $O(N^2)$ pair enumeration.
2. **Topological Exclusion**: Adjacent segments on the same yarn (`|segA - segB| <= 3`) and ruptured segments (`brokenSegments[seg] === 1`) are skipped.
3. **Analytical Segment-Segment Narrowphase**: `closestPointsBetweenSegments()` computes exact clamped parameters $s, t \in [0, 1]$, closest points $\mathbf{p}_A(s), \mathbf{p}_B(t)$, and Euclidean distance $d$.

## 3. Elliptical Cross-Section Effective Radius & Normal Compression
Rather than isotropic spheres, `evalEffectiveContactRadius()` evaluates the exact support function of each yarn's oriented elliptical cross-section along the contact normal $\mathbf{n}$:
$$R_{\text{eff}}(\mathbf{n}) = \sqrt{(b\,n_u)^2 + (a\,n_v)^2}$$
where $n_u = |\mathbf{n}\cdot\mathbf{u}|$ (thickness normal) and $n_v = |\mathbf{n}\cdot\mathbf{v}|$ (in-plane width). When penetration $\delta = R_A + R_B - d > 0$, nonlinear compaction stiffness engages:
$$F_n = k_n \delta \left(1 + 8\left(\frac{\delta}{R_A + R_B}\right)^2\right), \qquad k_n = 0.45\,E_{\text{trans}}\,\bar{\ell}$$

## 4. Persistent Contact State & Coulomb Stick-Slip Friction
Each canonical segment pair key (`yA:sA|yB:sB`) retains persistent tangential displacement $\mathbf{u}_t$ projected onto the instantaneous contact tangent plane:
- **Trial Tangential Force**: $\mathbf{F}_t^{\text{trial}} = -k_t \mathbf{u}_t$ with $k_t = 0.55\,k_n$.
- **Stick Condition**: $\|\mathbf{F}_t^{\text{trial}}\| \le \mu_s F_n \implies \mathbf{F}_t = \mathbf{F}_t^{\text{trial}}$ (`sliding = false`).
- **Kinetic Slip + Return Mapping**: $\|\mathbf{F}_t^{\text{trial}}\| > \mu_s F_n \implies \mathbf{F}_t = \mu_k F_n \hat{\mathbf{F}}_t^{\text{trial}}$ (`sliding = true`), clamping $\mathbf{u}_t$ onto the friction cone and accumulating dissipated friction energy $W_{\text{fric}}$.
- **Damage Coupling**: Broken woven yarns accept per-yarn friction decay multipliers (`damagedYarnFrictionMultipliers`) to model pullout softening.

## 5. Visualization & Telemetry Export
Every step emits `ContactStepTelemetry` (`candidatePairs`, `activeContacts`, `stickingContacts`, `slidingContacts`, `maxPenetrationM`, `totalNormalForceN`, `totalTangentialForceN`, `contactEnergyJ`, `frictionDissipationJ`) and `ContactPointRecord[]` rendered as color-coded instanced markers (cyan = stick, crimson = slip) in `TextileLabViewport3D.tsx`.
