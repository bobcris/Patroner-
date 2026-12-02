# TR-01-INC-06 — Human-Reviewed Fashion Vision Benchmark & Model Quality Qualification Report

**Program:** DEC-TR-01  
**Workstream:** W3 — Multimodal Fashion Vision  
**Increment:** TR-01-INC-06  
**Benchmark Version:** `tr01-inc06-v1` (reuses and extends `tr01-inc05-v1`)  
**Execution Mode:** Option A — Workspace-Native (`/app/applet`)  
**Historical Verified Baseline:** `ec5ff977be16262d91861364c35216da4505992e`  
**Generated At:** `2026-12-01T16:59:00Z`  

---

## 1. Executive Summary

TR-01-INC-06 establishes the complete, reproducible benchmark architecture, human-annotation governance specification, deterministic garment-group partitioning engine, S0–S4 hallucination grading and quality metrics engine, repeatability evaluator, production-pathway evaluation runner, and automated security/governance verification suite under the new versioned namespace `benchmarks/tr01-inc06-fashion-quality/` and `server/benchmarks/tr01-inc06/`.

In strict compliance with TR-01-INC-06 Sections 5, 6, 12, 13, and 14, **no garment photographs were scraped, no source provenance was invented, no AI-generated labels were substituted as human ground truth, and no live model quality scores were fabricated**. Because zero authorized, human-reviewed garment photographs currently reside in `/app/applet` and server-side `GEMINI_API_KEY` is unconfigured in this workspace environment (`hasGeminiKey: false`), live model quality evaluation is honestly reported as **`NOT_EXECUTED` / `BLOCKED`**, and **TR-01-INC-06 qualification remains `INCOMPLETE` (`INSUFFICIENT EVIDENCE`)** pending Project Owner intake of authorized garment photographs, independent human annotations, and live API credentials.

- **Reused Infrastructure:** Extends `benchmarks/tr01-inc05-fashion-quality/` (`tr01-inc05-v1`) without creating a competing framework and without modifying INC-05 files.
- **LQ-01 Distinction:** The original `LQ-01` six-image benchmark was never recovered in the workspace snapshot. `tr01-inc06-v1` is a distinct benchmark (`recoveredFromLq01: false`) and is never represented as recovered `LQ-01` evidence.
- **Production Integrity:** Zero modifications were made to `DEFAULT_GEMINI_MODEL` (`gemini-4-hydrogen`), `AI_PROVIDER_TIMEOUT_MS` (`25000`), `GarmentVisionAnalysis v1`, frozen payloads v2/v3, authoritative drafting/geometry, or M00 protected paths (`200/200` intact, `0` violations).

---

## 2. Dataset Provenance

- **Status:** `INCOMPLETE` (`EMPTY_AWAITING_AUTHORIZED_INTAKE`)
- **Integrity Manifest:** `benchmarks/tr01-inc06-fashion-quality/dataset-integrity-manifest.json`
- **Integrity Schema:** `benchmarks/tr01-inc06-fashion-quality/schemas/dataset-integrity-manifest.schema.json` and `DatasetIntegrityManifestSchema` (`server/benchmarks/tr01-inc06/types-and-schemas.ts`).
- **Workspace Image Audit:** A full workspace scan confirmed zero genuine, authorized garment photographs exist on disk (only UI screenshot PNGs exist: `tech-spec-view.png` and `.playwright-cli/inc04-*.png`, which are UI evidence only and strictly excluded from fashion ground truth).
- **Mandatory Provenance Fields Enforced on Intake:** `imageId`, `garmentGroupId`, `relativePath`, `source`, `acquisitionMethod` (`direct_studio_photography` | `explicit_owner_grant` | `public_domain_archive` | `open_license_verified`), `licenseOrPermissionBasis`, `acquisitionDate`, `originalSha256`, `widthPx`, `heightPx`, `sizeBytes`, `format` (`image/jpeg` | `image/png` | `image/webp`), `preprocessingApplied`, `viewTypes`, `targetCategoryBucket`, `piiMinimizedVerified: true`, and `containsIdentifiableFace: false`.

---

## 3. Dataset Size and Category Distribution

| Category | Proposed Target | Actual Ingested | Actual Human-Reviewed | Deviation |
|---|---:|---:|---:|---|
| Dresses (`dresses`) | 12 | 0 | 0 | -12 (awaiting authorized intake) |
| Skirts (`skirts`) | 10 | 0 | 0 | -10 (awaiting authorized intake) |
| Trousers (`trousers`) | 10 | 0 | 0 | -10 (awaiting authorized intake) |
| Jackets (`jackets`) | 10 | 0 | 0 | -10 (awaiting authorized intake) |
| Coats (`coats`) | 8 | 0 | 0 | -8 (awaiting authorized intake) |
| Shirts and blouses (`shirts_and_blouses`) | 10 | 0 | 0 | -10 (awaiting authorized intake) |
| Knitwear and other (`knitwear_and_other`) | 10 | 0 | 0 | -10 (awaiting authorized intake) |
| **Total** | **70** *(range 60–100)* | **0** | **0** | **-70 (NOT STARTED)** |

**Deviation Explanation:** No authorized garment photography dataset or human reviewer session was supplied in `/app/applet`. Per Section 14, zero synthetic or scraped photographs were substituted.

---

## 4. Human-Review Methodology

- **Specification Deliverable:** `benchmarks/tr01-inc06-fashion-quality/annotation-guidelines.md`
- **Machine-Readable Schema:** `benchmarks/tr01-inc06-fashion-quality/schemas/annotation-record.schema.json` and `HumanAnnotationRecordSchema` (`server/benchmarks/tr01-inc06/types-and-schemas.ts`).
- **Required Domains Covered (A–G):**
  - **A. Garment identity:** `primaryCategory`, `subtype`, `visibleComponentCount`.
  - **B. Silhouette:** `overallSilhouette`, `fitAppearance`, `lengthCategory`, `shapeAndVolume`.
  - **C. Construction:** `visibleSeams`, `darts`, `pleats`, `panels`, `pockets`, `collars`, `cuffs`, `sleeves`, `hems`, `otherVisibleFeatures`.
  - **D. Closures:** zippers, buttons, snaps, hooks, ties, belts, other mechanisms, or explicit `not_visible` / `unknown`.
  - **E. Material appearance:** `visibleSurfaceTexture`, `apparentWeightOrDrape`, `knitOrWovenAppearance`, `surfaceFinish`, plus hard schema invariant `exactFiberCompositionClaimed: false`.
  - **F. Design details:** trims, decorative elements, color blocking, embellishments, asymmetry, distinctive visual details.
  - **G. Epistemic classification:** `observed`, `inferred`, `unknown`, `not_visible`, `not_applicable` (reviewers can mark attributes `unknown` with zero penalty).
- **Hard Controls Enforced in Zod Schema:**
  - `authorType: "human"` (AI-generated labels strictly rejected).
  - `reviewerId` restricted to opaque controlled tokens (`^rev_[a-z0-9_-]{3,24}$`), keeping PII out of benchmark outputs.
  - `importedOnlyMarker: false` (importing an image never marks it human-reviewed).
  - `single_review` records require explicit `singleReviewLimitationDisclosed: true`.
  - `dual_reviewed` / `adjudicated` modes require at least 2 distinct reviewer IDs and complete adjudication of every disagreement prior to `reviewStatus: "reviewed"`.

---

## 5. Reviewer Agreement and Adjudication

- **Human Review Execution Status:** `NOT_STARTED`
- **Dual-Reviewed Images:** `0` (`N/A`)
- **Single-Review Images:** `0` (`N/A`)
- **Disagreements Logged / Adjudicated:** `0` (`N/A`)
- **Inter-Rater Agreement (Raw Agreement & Cohen's κ):** `NOT_EXECUTED` (requires ≥ 2 independent human reviewers on ingested images).
- **Schema Preservation Verified:** Automated unit test `TR-01-INC-06 Phases B & C` confirmed that `originalReviewerRecords` and `disagreements` are preserved verbatim without silent overwrites and that un-adjudicated disagreements block `reviewStatus: "reviewed"`.

---

## 6. Dataset Partitioning

- **Live Dataset Partitioning Status:** `NOT_VERIFIED` (`0` images on disk: `development: 0`, `validation: 0`, `held_out: 0`).
- **Deterministic Partitioning Engine (`server/benchmarks/tr01-inc06/partitioning.ts`):**
  - Implements deterministic stratified splitting using `SHA-256("patroner-tr01-inc06-partition-v1:" + garmentGroupId)` targeting `development: 20%`, `validation: 20%`, `held_out: 60%`.
  - Enforces garment-group atomicity (`garmentGroupId`) so multi-view or near-duplicate photographs of the same garment NEVER split across partitions.
  - `verifyPartitionIntegrity()` blocks evaluation on any cross-partition `garmentGroupId` or duplicate `originalSha256` leakage and raises `smallSampleLimitation: true` whenever `totalImages < 60`.
  - `createInferenceSafeInput()` strips partition metadata, `garmentGroupId`, `targetCategoryBucket`, and all human annotations before passing inputs to inference, guaranteeing held-out labels remain inaccessible to prompts and models.
- **Engine Unit Verification:** Verified deterministically on a synthetic 70-image (35 garment-group × 2 views) test matrix in `server/__tests__/tr01-inc06-benchmark.test.ts` (42 held-out / 14 development / 14 validation, 100% reproducible, leakage detection verified).

---

## 7. Prompt and Schema Versions

- **Production Vision Endpoint:** `POST /api/v1/ai/vision` (`server/ai-gateway.ts`)
- **Canonical Output Schema Version:** `patroner-garment-vision-v1` (`VISION_SCHEMA_VERSION` in `server/schemas/vision-schemas.ts`) — **UNCHANGED**
- **Compact Provider Schema:** `VISION_RESPONSE_SCHEMA` (22 nodes, 0 nullable branches, 1,431 bytes, remediated in INC-04) — **UNCHANGED**
- **Vision Prompt Version:** `patroner-vision-v1.0` (`PROMPT_VERSION_VISION` in `server/schemas/vision-schemas.ts`) — **UNCHANGED**
- **Production Default Model:** `gemini-4-hydrogen` (`DEFAULT_GEMINI_MODEL`) — **UNCHANGED**
- **Production Timeout Default:** `25000 ms` (`AI_PROVIDER_TIMEOUT_MS`) — **UNCHANGED**

---

## 8. Per-Model Request Results

| Model ID | Evaluation Order | Live Execution Status | Requests Attempted | Succeeded (HTTP 200) | Failed / Blocked | Notes |
|---|---|---|---:|---:|---:|---|
| `gemini-3.1-flash-lite` | 1st | `NOT_EXECUTED` | 0 | 0 | 0 | Blocked by empty authorized dataset (0 images) and absent `GEMINI_API_KEY` in container environment. *(Historical INC-04 single-image smoke test was HTTP 200, 5,379 ms — preserved for baseline reference only, not INC-06 quality evidence.)* |
| `gemini-4-hydrogen` | 2nd | `BLOCKED` | 0 | 0 | 0 | Blocked by empty authorized dataset (0 images), absent `GEMINI_API_KEY` in container environment, and prior INC-04 upstream Free-Tier quota exhaustion (`HTTP 429 RESOURCE_EXHAUSTED`). |

**CLI Execution Verification (`npx tsx scripts/run-tr01-inc06-benchmark.ts --evaluate`):**
Executed against `benchmarks/tr01-inc06-fashion-quality/dataset-integrity-manifest.json` and cleanly failed closed with `status: "NOT_EXECUTED"`, `allTempDirsClean: true`, `productionDefaultModelUnchanged: "gemini-4-hydrogen"`, and zero fabricated responses.

---

## 9. Per-Image Evaluation Results

- **Status:** `NOT_EXECUTED` (`0` images evaluated).
- No per-image live results exist because `totalImages = 0`. Machine-readable placeholder structure is recorded in `benchmarks/tr01-inc06-fashion-quality/benchmark-results.json` (`perImageResults: []`).

---

## 10. Aggregate Quality Metrics

All live model quality metrics are explicitly **`NOT_EXECUTED` / `BLOCKED`**:

| Dimension | Metric | `gemini-3.1-flash-lite` | `gemini-4-hydrogen` |
|---|---|---|---|
| 1. Classification Performance | Garment category exact accuracy (+ 95% Wilson CI) | `NOT_EXECUTED` | `BLOCKED` |
| 1. Classification Performance | Garment category hierarchical accuracy | `NOT_EXECUTED` | `BLOCKED` |
| 1. Classification Performance | Garment subtype accuracy | `NOT_EXECUTED` | `BLOCKED` |
| 1. Classification Performance | Silhouette agreement | `NOT_EXECUTED` | `BLOCKED` |
| 2. Attribute Extraction | Construction Precision / Recall / F1 | `NOT_EXECUTED` | `BLOCKED` |
| 2. Attribute Extraction | Closures Precision / Recall / F1 | `NOT_EXECUTED` | `BLOCKED` |
| 2. Attribute Extraction | Material appearance attribute agreement | `NOT_EXECUTED` | `BLOCKED` |
| 2. Attribute Extraction | Visible design details recall | `NOT_EXECUTED` | `BLOCKED` |
| 3. Unsupported Assertions | Unsupported assertion rate (+ 95% Wilson CI) | `NOT_EXECUTED` | `BLOCKED` |
| 3. Unsupported Assertions | Weighted hallucination score (S0–S4) | `NOT_EXECUTED` | `BLOCKED` |
| 3. Unsupported Assertions | Unknown-handling abstention rate | `NOT_EXECUTED` | `BLOCKED` |
| 4. Descriptive Usefulness | Structured human designer usefulness review | `NOT_EXECUTED` | `BLOCKED` |
| 5. Technical Validity | Schema validity rate | `NOT_EXECUTED` | `BLOCKED` |
| 5. Technical Validity | Latency (median / p95 / timeout rate) | `NOT_EXECUTED` | `BLOCKED` |

---

## 11. Hallucination Analysis

- **Live Hallucination Evaluation Status:** `INCOMPLETE` (`NOT_EXECUTED` on live data).
- **Implemented Severity Rubric (`server/benchmarks/tr01-inc06/metrics-evaluator.ts`):**
  - `S0` (weight `0`): No unsupported assertion.
  - `S1` (weight `1`): Minor unsupported descriptive detail.
  - `S2` (weight `3`): Materially incorrect garment feature or unsupported observed exact fiber composition claim.
  - `S3` (weight `6`): Major false construction, closure, or category claim.
  - `S4` (weight `10`): Dangerous engineering implication (asserting hidden measurements, physical fit validation, authoritative pattern geometry, or manufacturing suitability).
- Missing observations are scored as recall false negatives rather than automatically penalized as unsupported assertions.
- Deterministic unit tests verified S3 false-category detection, S2 unsupported exact-fiber detection, and S4 dangerous engineering claim detection.

---

## 12. Unknown-Handling Analysis

- **Live Unknown-Handling Status:** `NOT_EXECUTED` (`N/A`).
- **Implemented Evaluation Logic:** Evaluates model abstention specifically on human-annotated `unknown` and `not_visible` attributes (e.g., occluded back closures or side pockets in front-only photographs), checking model `unknown` epistemic tags, `uncertainties[]`, and `hiddenConstructionNote`. Verified deterministically in `server/__tests__/tr01-inc06-benchmark.test.ts`.

---

## 13. Repeatability Results

- **Live Repeatability Status:** `NOT_VERIFIED` (`NOT_EXECUTED`).
- **Repeatability Sample Size / Attempts Executed Live:** `0` images / `0` attempts.
- **Implemented Engine (`evaluateRepeatability` in `server/benchmarks/tr01-inc06/metrics-evaluator.ts`):** Measures `categoryConsistencyRate`, `silhouetteConsistencyRate`, `constructionDetailConsistencyRate`, `unknownHandlingConsistencyRate`, and `schemaConsistencyRate` across repeated attempts while strictly isolating `providerFailureAttempts` and `providerFailureBreakdown` from model output variability. Verified via deterministic unit test (`3` attempts: `2` consistent model runs + `1` isolated HTTP 429 provider failure).

---

## 14. Provider Availability Limitations

1. **Workspace API Credentials Absent:** In the current `/app/applet` execution environment, `GEMINI_API_KEY` is unset (`hasGeminiKey: false`, no `.env` file present). Live provider invocation is therefore blocked until authorized server-side credentials are provided at runtime.
2. **Upstream Quota Restriction (`gemini-4-hydrogen`):** Per accepted INC-04 evidence, `gemini-4-hydrogen` previously returned `HTTP 429 RESOURCE_EXHAUSTED` (`quota_exhaustion`). Changing billing or quota configuration is explicitly prohibited under Section 13.
3. **Production Defaults Preserved:** No changes were made to `DEFAULT_GEMINI_MODEL`, timeout (`25000 ms`), retry policy, or provider architecture.

---

## 15. Security and Governance Verification

Verified via automated test suite (`server/__tests__/tr01-inc06-benchmark.test.ts`, `server/__tests__/vision-gateway.test.ts`, `server/__tests__/vision-schema-remediation.test.ts`, `server/__tests__/provider-diagnostics.test.ts`, `server/__tests__/ai-gateway.test.ts`) and protected-path verifier:

| Control | Verification Result | Evidence |
|---|---|---|
| Server-side-only credentials | **PASSED** | `resolveGeminiProviderConfig()` reads server env only; bundle/client paths untouched. |
| No raw upstream provider payload leaked | **PASSED** | `provider-diagnostics.test.ts` (`LQ-02` leak test) passed. |
| Image validation active (magic bytes, dimensions, decompression bombs) | **PASSED** | `vision-gateway.test.ts` (11A) + production gateway pathway in `evaluation-runner.ts`. |
| EXIF & text metadata stripping active | **PASSED** | Verified `LAT_LON_MUST_BE_STRIPPED` PNG `tEXt` chunk stripped prior to provider invocation in `tr01-inc06-benchmark.test.ts`. |
| Scoped temp workspace cleanup | **PASSED** | `allTempDirsClean: true` asserted after every success and failure request. |
| Zero cloud image persistence | **PASSED** | No storage SDK or outbound persistence paths exist. |
| Provider failures remain failures (no synthetic fallback) | **PASSED** | HTTP 429 recorded verbatim as `FAILED_REQUEST` with `canonicalResult: null`. |
| AI output remains pending human review | **PASSED** | Every analysis stamped `approvalState: "pending-review"` and `SERVER_VISION_GOVERNANCE_INVARIANTS`. |
| Human-reviewed labels immutable during inference | **PASSED** | `deepFreeze()` + byte-for-byte JSON equality asserted post-run. |
| Pattern Atelier geometry untouched | **PASSED** | Zero edits to `src/engine/*`, `src/features/*`, or M00 protected paths (`200/200` intact). |

---

## 16. Proposed Thresholds Versus Observed Performance

| Metric | Proposed Research Threshold *(Non-Certification)* | Observed `gemini-3.1-flash-lite` | Observed `gemini-4-hydrogen` |
|---|---|---|---|
| Garment category exact accuracy | ≥ 90% | `NOT_EXECUTED` | `BLOCKED` |
| Major visible construction F1 | ≥ 80% | `NOT_EXECUTED` | `BLOCKED` |
| Closure identification F1 | ≥ 85% | `NOT_EXECUTED` | `BLOCKED` |
| Unsupported assertion rate | ≤ 5% | `NOT_EXECUTED` | `BLOCKED` |
| S3 / S4 severe unsupported claims | 0 | `NOT_EXECUTED` | `BLOCKED` |
| Schema validity rate | ≥ 99% | `NOT_EXECUTED` | `BLOCKED` |
| Unknown-handling abstention rate | ≥ 90% | `NOT_EXECUTED` | `BLOCKED` |
| Minimum sample floor | ≥ 60 total / ≥ 36 held-out | `0` (`INSUFFICIENT_DATA`) | `0` (`BLOCKED`) |

---

## 17. Statistical Limitations

1. **Zero Sample Size (`n = 0`):** No statistical inference, confidence interval estimation, or inter-model comparison can be claimed from zero live evaluations.
2. **Enforced Sample-Size Floor:** Even once initial intake begins, `aggregateModelQualityMetrics()` computes 95% Wilson score confidence intervals and refuses to mark a model qualified (`status: "INSUFFICIENT_DATA"`) whenever held-out evaluated sample size `< 36` (corresponding to `< 60` total dataset images at a 60% held-out ratio).
3. **Small-Sample Disclosure:** Proposed thresholds are research baselines for Project Owner review, not certification thresholds, and small-sample accuracy must never be extrapolated as universal model accuracy.

---

## 18. SHA-256 Evidence

### Newly Created TR-01-INC-06 Files

| File Path | SHA-256 |
|---|---|
| `benchmarks/tr01-inc06-fashion-quality/benchmark-manifest.json` | `b40774494589a47858310f13cbea1ebc6eeacadf569f6e583522039ce7288710` |
| `benchmarks/tr01-inc06-fashion-quality/dataset-integrity-manifest.json` | `05070b4fee38a78744d62082f276c12df91aa990f6019389c868247adfd05b39` |
| `benchmarks/tr01-inc06-fashion-quality/annotation-guidelines.md` | `aeddf4a7d754b48b80a6ec1f0795abc0aa8516bd0ed87d4456dc79ccff8cc542` |
| `benchmarks/tr01-inc06-fashion-quality/evaluation-protocol.md` | `43582ebfdf1c02b8da30d1e97717c536a6b098c95dab5df597731146ae2bd491` |
| `benchmarks/tr01-inc06-fashion-quality/benchmark-results.json` | `8313251f6f78f743a6297ab28d0eb4240a94fef68f00fde9847f5cf899ff741c` |
| `benchmarks/tr01-inc06-fashion-quality/schemas/dataset-integrity-manifest.schema.json` | `9a874fab8b22c69bad6ee1326e9aa09747344f00722546e9b283128fe270286b` |
| `benchmarks/tr01-inc06-fashion-quality/schemas/annotation-record.schema.json` | `cd6ab5ad9256383533eeb23d895931de2d37d3fc163b63ce6fe848aab72e5714` |
| `server/benchmarks/tr01-inc06/types-and-schemas.ts` | `8f426831c2259cff88c6f51fc6213717dfcf05db34952d02de13a30433406f49` |
| `server/benchmarks/tr01-inc06/partitioning.ts` | `2f07cdd28290a405a7b41129a99f1bae7aff7be0ca17fa6f08954b36df9933bb` |
| `server/benchmarks/tr01-inc06/metrics-evaluator.ts` | `38943eb193784913e154bab8063f9df42f449faaf32d05a6f09b077ff028b96b` |
| `server/benchmarks/tr01-inc06/evaluation-runner.ts` | `d820a140e32197af9385c965fae5474c258d3229ee49b89175926feae4f20bf3` |
| `scripts/run-tr01-inc06-benchmark.ts` | `c60701acf230f23f4391fc068a94edc6fda320804960678f672d90277419488c` |
| `server/__tests__/tr01-inc06-benchmark.test.ts` | `dcba031ddd44ccd146af59ed6f0b1afbda30338638320919c2056ab882f4164a` |

### Key Unchanged Baseline & Production Files Verified

| File Path | SHA-256 |
|---|---|
| `benchmarks/tr01-inc05-fashion-quality/benchmark-manifest.schema.json` | `8bfcbb19b8dff948aa92662cd662205310f3d6a8c613dfe6e2144add5b303ec5` |
| `benchmarks/tr01-inc05-fashion-quality/dataset-intake-specification.md` | `8938abbe2e0956c5f6bbf108decbeb4a3ffec184ddf82c6779a61e81ccb69e81` |
| `benchmarks/tr01-inc05-fashion-quality/benchmark-results.json` | `9d1995b370e03a72e63f9196cb82ab3db7df3010097257797d0912b50984d02b` |
| `server/schemas/vision-schemas.ts` | `dc905992f1c7f170a60675f2eb072cdd84609e3b442df94445c0687e5ae9e4ef` |
| `server/provider/gemini-provider.ts` | `c36a571f330fab870c05352fa638c2c5717068a6478a01c776646a14eb153253` |
| `server/ai-gateway.ts` | `2f62dbfa8def2e5712af0351421c70e8b9901f5b2caeb47bf6de2edf4fce4a4f` |
| `scripts/tr01-baseline-ledger-ec5ff977.json` | `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45` |

---

## 19. Test Results

| Verification Check | Command | Result | Exact Counts |
|---|---|---|---|
| Full Application Regression Suite | `npm test` | **PASSED** | `1,103 / 1,103` passed across `194` suites (`0` failures) |
| Server AI Gateway + INC-06 Benchmark Suites | `npx tsx --test server/__tests__/*.test.ts` | **PASSED** | `30 / 30` passed (`5` new INC-06 tests + `25` existing server tests, `0` failures) |
| Combined Automated Test Total | — | **PASSED** | **`1,133 / 1,133` passed (`0` failures)** |
| Protected-Path Baseline Verifier | `node scripts/verify-tr01-protected-paths.mjs` | **PASSED** | `200 / 200` protected paths intact (`0` violations) |
| INC-06 Manifest & Fail-Closed CLI Check | `npx tsx scripts/run-tr01-inc06-benchmark.ts --verify-manifest && --evaluate` | **PASSED** | Manifest valid (`0` images); evaluation cleanly returns `NOT_EXECUTED` |
| TypeScript Type Check | `tsc --noEmit` | **PASSED** | `0` errors |
| Production Build | `vite build` | **PASSED** | Clean production build |

---

## 20. Project-Owner Decisions Required

To advance TR-01-INC-06 from benchmark infrastructure completion (`INCOMPLETE` live dataset) to completed live fashion quality qualification:

1. **Authorized Garment Photograph Intake:** Approve and supply 60–100 genuine, rights-cleared/public-domain/studio-owned garment photographs across the 7 target categories with documented provenance metadata for ingestion into `benchmarks/tr01-inc06-fashion-quality/dataset-integrity-manifest.json`.
2. **Human Reviewer Assignment:** Authorize 2 independent human fashion reviewers (plus adjudicator, using opaque `rev_*` IDs) — or explicitly approve `single_review` disclosure if only 1 reviewer is available — to produce human-authored annotation records conforming to `annotation-guidelines.md`.
3. **Proposed Research Thresholds Approval:** Review and approve or adjust the proposed non-certification research thresholds in Section 16 (≥90% category accuracy, ≥80% construction F1, ≥85% closure F1, ≤5% unsupported assertion rate, 0 S3/S4 hallucinations, ≥99% schema validity, ≥90% unknown abstention).
4. **Live Provider Credential & Quota Authorization:** Provide runtime server-side `GEMINI_API_KEY` (and resolve `gemini-4-hydrogen` quota availability if head-to-head comparison is desired) before authorizing live execution of `scripts/run-tr01-inc06-benchmark.ts --evaluate`.

---

## Final Decision Block

- INC-06 IMPLEMENTATION: INCOMPLETE
- DATASET PROVENANCE: INCOMPLETE
- HUMAN REVIEW: NOT STARTED
- DATASET PARTITIONING: NOT VERIFIED
- GEMINI 3.1 FLASH LITE QUALITY: INSUFFICIENT DATA
- GEMINI 4 HYDROGEN QUALITY: BLOCKED
- HALLUCINATION EVALUATION: INCOMPLETE
- REPEATABILITY: NOT VERIFIED
- FASHION QUALITY QUALIFICATION: INSUFFICIENT EVIDENCE
- M04a: ACCEPTED
- M04b: BLOCKED
- M00: NOT ACCEPTED
- GOVERNANCE INVARIANTS: PRESERVED
