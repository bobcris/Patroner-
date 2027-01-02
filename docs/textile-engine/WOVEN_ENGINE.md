# Independent Woven Textile Engine (`woven-engine.ts`)

## 1. Architecture & Responsibilities
`woven-engine.ts` constructs deterministic 3D Representative Unit Cells (RUCs) for orthogonal interlaced fabrics without sharing loop assumptions with the knitted engine.

## 2. Weave Matrix & Supported Subtypes
`buildWeaveMatrix(spec)` constructs the binary interlacing matrix $M[j][i] \in \{+1, -1\}$ (`+1`: warp over weft; `-1`: weft over warp):
- **Plain (1/1)**: $M[j][i] = ((i+j) \bmod 2 === 0) ? +1 : -1$.
- **Parameterized Twill**: Period $P = f_{\text{warp}} + f_{\text{weft}}$, phase $(i - j \cdot \text{shift}) \bmod P < f_{\text{warp}}$. Supports 2/2, 3/1, 2/1, and Z/S diagonal shifts.
- **Parameterized Satin**: Harness count $H \ge 5$ and coprime move number $M$ ($\gcd(H,M)=1$); binding pick at $(j \cdot M) \bmod H$.

## 3. Peirce/Kemp Crimp Height Balance & Contact Flattening
`resolveWovenCrimpHeights()` partitions vertical interlacing separation between warp ($h_{\text{warp}}$) and weft ($h_{\text{weft}}$) using the Peirce square-root crimp ratio:
$$\frac{h_{\text{warp}}}{h_{\text{warp}} + h_{\text{weft}}} = \text{clamp}\left(\frac{\sqrt{c_{\text{warp}}}}{\sqrt{c_{\text{warp}}} + \sqrt{c_{\text{weft}}}},\, 0.22,\, 0.78\right)$$
Total separation $h_{\text{warp}} + h_{\text{weft}} = b_{\text{warp}} f + b_{\text{weft}} f + \delta_{\text{clear}}$ guarantees crossover clearance while localized area-preserving flattening (`flatteningProfile`) models lenticular compression at interlacing crests.

## 4. Derived Physical Properties
From the actual 3D arc lengths $L_k$ of all warp and weft yarns inside the RUC area $A = L_x L_y$:
- **Areal Density**: $\rho_A = \frac{1}{L_x L_y}\sum_k L_k \cdot \text{tex}_k \cdot 10^{-6}\;[\text{kg/m}^2]$
- **Cover Factor**: $C = C_{\text{warp}} + C_{\text{weft}} - C_{\text{warp}} C_{\text{weft}}$
- **Mean Float Length**: Computed directly from weave matrix over/under transitions (Plain $= 1.00$, 2/2 Twill $= 2.00$, 5H Satin $= 2.50$).

## 5. Measured Reference RUC Outputs
| Sample | Yarns | Segments | GSM ($\text{g/m}^2$) | Thickness (mm) | Mean Float | Rest Max Pen ($\mu\text{m}$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Plain Cotton (1/1) | 8 | 256 | 147.3 | 0.318 | 1.00 | 5.31 |
| 2/2 Twill Cotton | 8 | 256 | 170.9 | 0.448 | 2.00 | 7.89 |
| 5H Satin Polyester | 10 | 400 | 95.5 | 0.278 | 2.50 | 16.42 |
