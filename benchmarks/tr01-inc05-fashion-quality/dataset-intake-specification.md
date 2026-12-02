# TR-01-INC-05 — Multimodal Fashion Quality Dataset Intake Specification

**Program:** DEC-TR-01  
**Workstream:** W3 — Multimodal Fashion Vision  
**Task:** TR-01-INC-05  
**Status:** ESTABLISHED & REPRODUCIBLE  

---

## 1. Objective

Establish a rigorous, reproducible intake and governance specification for human-reviewed fashion reference images used in multimodal quality qualification (`TR-01-INC-05`). 

This specification ensures that future benchmark test suites maintain strict epistemic separation between technical availability (HTTP 200 / Zod schema validation) and substantive fashion interpretation quality.

---

## 2. Intake Guidelines & Compliance Rules

1. **Source Provenance:** All benchmark garment images must originate from verified atelier reference photographs or standardized technical spec sheets.
2. **Format Constraints:** Accepted MIME types are restricted to `image/jpeg`, `image/png`, and `image/webp`. SVG, HTML, and script-embedding formats are strictly prohibited.
3. **Resolution Limits:** Individual images must not exceed 8 MiB, 4096×4096 pixels, or 16 megapixels total.
4. **Metadata Hygiene:** EXIF geolocation, camera device serial numbers, and personal identifiers must be stripped prior to intake.
5. **Epistemic Labeling:** Human subject-matter experts (fashion designers / pattern engineers) must provide ground-truth annotations categorized strictly into:
   - `observed` (directly visible)
   - `inferred` (reasonable design interpretation)
   - `unknown` (occluded or ambiguous)

---

## 3. Dataset Structure

```
benchmarks/tr01-inc05-fashion-quality/
├── benchmark-manifest.schema.json
├── dataset-intake-specification.md
└── benchmark-results.json
```

---

## 4. Governance Invariants

- **Zero Fabrication:** Never synthesize fake accuracy scores or fabricate ground truth when human expert review is pending.
- **Model Isolation:** Evaluation results must be recorded per model (`gemini-4-hydrogen` vs `gemini-3.1-flash-lite`).
- **Immutable Protected Paths:** All additions must respect the TR-01 baseline ledger.
