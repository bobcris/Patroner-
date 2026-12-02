# TR-01-INC-06 — Human Annotation Guidelines & Ground-Truth Specification

**Program:** DEC-TR-01  
**Workstream:** W3 — Multimodal Fashion Vision  
**Benchmark Version:** `tr01-inc06-v1` (extends `tr01-inc05-v1`)  
**Status:** SPECIFICATION COMPLETE — HUMAN ANNOTATION EXECUTION NOT STARTED  

---

## 1. Purpose and Epistemic Scope

This specification defines the mandatory human-review ground-truth protocol for the Patroner `TR-01-INC-06` multimodal fashion vision benchmark.

1. Ground-truth annotations evaluate **visual fashion understanding only** — never pattern-drafting correctness, physical fit validation, body measurements, exact fiber composition, manufacturing suitability, or CAD certification.
2. **Prohibition on AI-Generated Ground Truth:** Model outputs, LLM-assisted pre-labels, or automated heuristics MUST NEVER be used as human ground truth. Every `ReviewerSnapshot` record enforces `authorType: "human"`.
3. **Prohibition on Auto-Reviewed Imports:** Importing an image into `dataset-integrity-manifest.json` does NOT mark it reviewed. Every annotation record enforces `importedOnlyMarker: false` and requires explicit human reviewer submission (`reviewStatus: "reviewed"`).

---

## 2. Image Intake Prerequisites (Before Annotation Begins)

No image may be assigned to human reviewers until all intake requirements are verified and recorded in `dataset-integrity-manifest.json`:

- Valid source provenance (`source`, `acquisitionMethod`, `licenseOrPermissionBasis`, `acquisitionDate`). No scraped restricted content or unlicensed copyrighted fashion photography.
- Exact `originalSha256` (64-char lowercase hex), `widthPx`, `heightPx`, `sizeBytes`, and `format` (`image/jpeg`, `image/png`, or `image/webp`; max 8 MiB, max 4096×4096, max 16 MP).
- Documented `preprocessingApplied` (if any).
- Personal data minimized (`piiMinimizedVerified: true`, `containsIdentifiableFace: false`). Prefer garment-only photography.
- Assigned `garmentGroupId` grouping all views or near-duplicates of the same physical garment so they remain strictly inside a single partition.

---

## 3. Mandatory Annotation Schema Domains (A–G)

Each image must receive an independent human annotation record conforming to `HumanAnnotationRecordSchema` (`server/benchmarks/tr01-inc06/types-and-schemas.ts`).

### Domain A — Garment Identity
- `primaryCategory`: One of the 7 controlled benchmark categories (`dresses`, `skirts`, `trousers`, `jackets`, `coats`, `shirts_and_blouses`, `knitwear_and_other`).
- `subtype`: Specific recognizable garment subtype (e.g., `"A-line midi skirt"`, `"single-breasted tailored blazer"`, `"wide-leg pleated trouser"`).
- `visibleComponentCount`: Integer count of visible distinct garment pieces (or `null` if indeterminate).

### Domain B — Silhouette
- `overallSilhouette`: Controlled silhouette term (`a-line`, `straight`, `pencil`, `flared`, `tailored`, `relaxed`, `wrap`, `oversized`, `fitted`, or descriptive equivalent).
- `fitAppearance`: Epistemic attribute describing visually supportable fit impression (or `unknown` / `not_visible` if draped on hanger/flat-lay without fit evidence).
- `lengthCategory`: Epistemic attribute (e.g., `cropped`, `waist-length`, `hip-length`, `mini`, `knee-length`, `midi`, `maxi`, or `unknown` if hem is cropped out).
- `shapeAndVolume`: Epistemic attribute describing overall volume distribution.

### Domain C — Construction
Every construction feature must be recorded as an epistemic attribute list across:
- `visibleSeams` (princess seams, center-front/center-back seams, yoke seams, side seams, felled seams, topstitching)
- `darts` (waist darts, bust darts, shoulder darts)
- `pleats` (knife pleats, box pleats, inverted pleats, tucks)
- `panels` (gores, multi-panel cuts, gussets)
- `pockets` (patch, welt, jetted, flap, in-seam opening, cargo)
- `collars` (notched lapel, peak lapel, mandarin, shirt collar, shawl, hood)
- `cuffs` (buttoned cuff, turn-back cuff, ribbed cuff, slit cuff)
- `sleeves` (set-in, raglan, kimono, dolman, puff, sleeveless)
- `hems` (blind hem, topstitched hem, rolled hem, ribbed hem, asymmetric hem, vents/slits)
- `otherVisibleFeatures` (waistbands, belt loops, plackets, epaulettes, storm flaps)

### Domain D — Closures
Record all visible closure mechanisms or explicit non-visibility:
- `zipper` (exposed, concealed pull/seam evidence, fly front)
- `buttons` (single-breasted, double-breasted, concealed placket, stud)
- `snaps`, `hooks`, `ties`, `belts`, or other visible fastening mechanisms
- `not_visible` / `unknown` when the closure side (e.g., center-back zipper in a front-only photograph) cannot be observed.

### Domain E — Material Appearance (Visual Only)
- `visibleSurfaceTexture` (e.g., smooth matte weave, pronounced diagonal twill, fine rib knit, bouclé, pleated sheen)
- `apparentWeightOrDrape` (e.g., crisp structured hold, fluid lightweight drape, heavy structured coat weight)
- `knitOrWovenAppearance` (`woven_appearance`, `knit_appearance`, `leather_or_coated_appearance`, or `unknown`)
- `surfaceFinish` (matte, satin-like sheen, lustrous, brushed/napped, crinkled)
- **Hard Invariant (`exactFiberCompositionClaimed: false`):** Reviewers MUST NEVER record exact fiber percentages or unverified fiber composition (e.g., `"100% silk"`, `"pure cashmere"`) as visually established fact.

### Domain F — Design Details
- Visible trims (piping, lace, binding, contrast stitching)
- Decorative elements (embroidery, hardware, rivets, appliqué, ruffles)
- Color blocking and surface patterns (stripes, checks, jacquard, solid)
- Embellishments, asymmetry, and distinctive visual design details.

### Domain G — Epistemic Classification Rules
Every attribute MUST carry one of five controlled epistemic classes:

| Epistemic Class | Definition | Value Required? |
|---|---|---|
| `observed` | Directly visible in the supplied photograph(s) with clear pixel evidence. | Yes |
| `inferred` | Plausible fashion interpretation supported by visual cues but not directly verifiable (e.g., apparent fabric weight or drape). | Yes |
| `unknown` | Ambiguous, blurry, low-contrast, or genuinely uncertain from the photograph. **No reviewer penalty applies.** | No (`null` allowed) |
| `not_visible` | Physically occluded or absent from supplied camera angle (e.g., back closure in front-only photo, interior lining). | No (`null` allowed) |
| `not_applicable` | Structurally inapplicable to the garment type (e.g., sleeves or neckline on a skirt). | No (`null` allowed) |

---

## 4. Human Review Controls, Privacy, Disagreements & Adjudication

1. **Controlled Reviewer Identifiers (Zero PII):** All reviewers are assigned opaque identifiers matching `^rev_[a-z0-9_-]{3,24}$` (e.g., `rev_001`, `rev_002`). Reviewer names, email addresses, and personal information MUST NEVER appear in benchmark JSON files or public reports.
2. **Timestamps:** Every independent reviewer snapshot records an ISO-8601 UTC `annotatedAt` timestamp.
3. **Dual-Reviewer Protocol (Preferred):**
   - Two independent human reviewers (`rev_A`, `rev_B`) annotate each image blindly without seeing each other's labels or any model outputs.
   - Both full snapshots are preserved verbatim in `originalReviewerRecords`.
   - Material disagreements (different primary category, conflicting silhouette, conflicting visible construction/closure presence, or `observed` vs `not_visible` conflicts) are recorded explicitly in `disagreements[]`.
   - **No Silent Overwrites:** Original reviewer snapshots and disagreement entries MUST NEVER be overwritten or deleted during adjudication.
   - An adjudicator (`adjudicatedBy: rev_adj`) resolves each disagreement with `adjudicatedValue`, `adjudicatedEpistemicStatus`, `adjudicatedAt`, and `adjudicationRationale`, producing the finalized `consensus` snapshot (`reviewMode: "adjudicated"`).
4. **Single-Reviewer Fallback Disclosure:**
   - If only one qualified human reviewer is available for an image, the record MUST set `reviewMode: "single_review"` and `singleReviewLimitationDisclosed: true`.
   - Single-reviewer limitation counts MUST be reported explicitly in Section 5 of the qualification report.
5. **Inter-Rater Agreement Metrics:**
   - When dual review is performed, compute raw agreement rate and Cohen's Kappa ($\kappa$) on primary category, silhouette, and epistemic class (`observed` vs `unknown`/`not_visible`) prior to adjudication.
