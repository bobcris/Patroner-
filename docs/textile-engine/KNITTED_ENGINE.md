# Independent Knitted Textile Engine (`knitted-engine.ts`)

## 1. Architecture & Responsibilities
`knitted-engine.ts` constructs deterministic 3D continuous-loop RUCs for weft-knitted fabrics. Unlike woven fabrics, knitted mechanics are governed by interlocking loop columns (**wales**, Y-axis) connected sequentially by continuous **courses** (X-axis).

## 2. Parametric 3D Loop Geometry
`buildSingleLoopControlPoints()` constructs an 8-landmark Leaf/Vassiliadis-style 3D loop centerline per stitch:
1. Left sinker valley ($z_{\text{back}}$)
2. Left foot bend (interlocks behind/in-front of previous course's head)
3. Left inclined leg rising through $z_{\text{mid}}$
4. Left shoulder transition ($z_{\text{front}}$)
5. Loop head apex ($y_{\text{base}} + 1.34\,p_{\text{course}}$, $z_{\text{front}}$)
6. Right shoulder transition
7. Right inclined leg descending
8. Right foot bend into adjacent sinker valley

Because consecutive courses shift by $+p_{\text{course}}$ in Y, course $c$'s head apex ($+f \cdot z_{\text{amp}}$) passes cleanly across course $c+1$'s foot ($-f \cdot z_{\text{amp}}$) with guaranteed vertical clearance $2 z_{\text{amp}} \ge 2.44\,r_{\text{minor}}$.

## 3. Supported Knitted Subtypes
- **Single Jersey (`single-jersey`)**: Single needle bed (`faceSign = +1`), one continuous yarn per course, pronounced course-vs-wale stretch anisotropy.
- **Rib Knit (`rib`)**: Configurable `ribFrontWales` and `ribBackWales` (1×1, 2×2). Alternates needle-bed sign (`+1` / `-1`) and z-bed offset, creating deep corrugated thickness ($0.695\text{ mm}$ in 1×1 reference) and accordion course-wise extensibility.
- **Interlock Knit (`interlock`)**: Twin needle-bed phase-shifted course systems (`interlock-front-c*` and `interlock-back-c*`), doubling course yarns, increasing areal density ($208.4\text{ g/m}^2$), and stabilizing course stretch and ladder runs.

## 4. Explicit Loop Topology Graph
Every generated loop emits a `KnittedLoopNode` storing `courseIndex`, `waleIndex`, `faceSign`, `vertexStart..vertexEnd`, `headVertexIndex`, `leftLegVertexIndex`, `rightLegVertexIndex`, `interlockedBelowLoopId`, and `interlockedAboveLoopId`. This bidirectional graph enables `structural-damage.ts` to traverse vertical wale chains and physically unwind loop arches into taut ladder bars during stitch runs.

## 5. Measured Reference RUC Outputs
| Sample | Yarns | Segments | Loops | GSM ($\text{g/m}^2$) | Thickness (mm) | Course $E_1$ (N/m) | Wale $E_2$ (N/m) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Single Jersey Cotton | 3 | 126 | 9 | 126.2 | 0.383 | 464 | 5,690 |
| 1×1 Rib Knit | 3 | 168 | 12 | 137.0 | 0.695 | 333 | 3,237 |
| Interlock Double-Knit | 6 | 252 | 18 | 208.4 | 0.488 | 1,546 | 15,038 |
