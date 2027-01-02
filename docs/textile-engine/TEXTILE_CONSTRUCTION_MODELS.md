# Textile Construction Models

## 1. Architectural Separation: Woven vs. Knitted
Patroner FSSE strictly separates **Woven** and **Knitted** textile generation into independent structural engines (`woven-engine.ts` and `knitted-engine.ts`) because their kinematics, anisotropy, shear locking, and failure modes are fundamentally distinct:

| Structural Property | Woven Engine (`woven-engine.ts`) | Knitted Engine (`knitted-engine.ts`) |
| :--- | :--- | :--- |
| Yarn System | Orthogonal interlacing **Warp (Y)** & **Weft (X)** yarns | Continuous **Course (X)** yarns forming interlocked **Wale (Y)** loop columns |
| Primary Extensibility Mechanism | Crimp exchange & straightening, rapidly locking into yarn axial modulus | 3D loop-leg rotation & course-to-wale yarn transfer, soft until loop jamming |
| Anisotropy Signature | High warp & weft moduli ($10^4\text{–}10^5$ N/m); low bias shear relative to warp/weft | Course modulus markedly lower than wale modulus; both far softer than wovens |
| Shear Resistance | Controlled by mean float length & crossover friction (Plain > Twill > Satin) | Governed by loop leg inclination & needle-bed depth |
| Damage Topology | Yarn fracture, frictional pullout of severed ends, interlacing crossover release | Yarn fracture, loop head/foot disconnection, vertical wale ladder/run propagation |

## 2. Supported Construction Families & Subtypes
### 2.1 Woven Constructions
1. **Plain Weave (1/1)**: Alternating over/under matrix $M_{j,i} = (-1)^{i+j}$. Mean float length = $1.00$. Maximum interlacing contact density and highest trellis shear stiffness.
2. **Parameterized Twill**: Configurable `twillWarpFloat`, `twillWeftFloat`, and diagonal `twillShift` ($+1$ Z-twill, $-1$ S-twill). Reference 2/2 twill has mean float = $2.00$, diagonal rib structure, and softer shear than plain weave.
3. **Parameterized Satin**: Configurable `satinHarness` ($H \ge 5$) and coprime `satinMove` ($1 < M < H-1$, $\gcd(H,M)=1$), validated strictly by `validateTextileDefinition()`. Reference 5-harness move-2 satin produces long floats (mean float = $2.50$) and low shear rigidity.

### 2.2 Knitted Constructions
1. **Single Jersey**: Single needle bed (`faceSign = +1` across all wales). High course extensibility and classic loop head/leg/sinker geometry.
2. **Rib Knit**: Configurable `ribFrontWales` and `ribBackWales` (e.g., 1×1, 2×2) alternating front knit (`+1`) and back purl (`-1`) needle beds, yielding corrugated thickness and extreme course-wise stretch.
3. **Interlock Knit**: Twin phase-shifted needle-bed course systems (`knit-course` front + `knit-interlock-back`), doubling yarn count and increasing thickness, dimensional stability, and ladder-run resistance.

## 3. Coordinate System & Periodicity
- **X-axis**: Weft (woven) / Course (knitted), RUC span $[-L_x/2, +L_x/2]$.
- **Y-axis**: Warp (woven) / Wale (knitted), RUC span $[-L_y/2, +L_y/2]$.
- **Z-axis**: Through-thickness fabric normal, caliper thickness $L_z$.
- Every yarn centerline is generated with periodic Catmull-Rom tangent closure across $L_x$ or $L_y$ and uniformly reparameterized by arc length (`reparameterizeByArcLength`).
