# TR-01-INC-06 — Controlled Evaluation Protocol & Quality Metrics Specification

**Program:** DEC-TR-01  
**Workstream:** W3 — Multimodal Fashion Vision  
**Benchmark Version:** `tr01-inc06-v1` (reuses INC-05 framework `tr01-inc05-v1`)  
**Production Pathway:** `POST /api/v1/ai/vision` (`server/ai-gateway.ts` → `server/provider/gemini-provider.ts`)  

---

## 1. Relationship to TR-01-INC-05 Framework

TR-01-INC-06 reuses and extends the accepted INC-05 benchmark foundation (`benchmarks/tr01-inc05-fashion-quality/`), rather than creating a competing framework:

- **INC-05 (`tr01-inc05-v1`)** established the base manifest schema, intake hygiene rules, model-aware capability isolation (`GeminiAiProvider.modelVisionState`), and zero-fabrication governance.
- **INC-06 (`tr01-inc06-v1`)** adds deterministic garment-group partitioning, dual-reviewer human ground-truth schemas with disagreement preservation, production-pathway evaluation orchestration (`server/benchmarks/tr01-inc06/`), S0–S4 hallucination severity scoring, Wilson 95% confidence intervals, and repeatability measurement.

---

## 2. Production Vision Pathway & Controlled Model Parity

1. **Production Code Path Only:** Every benchmark image is submitted via `multipart/form-data` to `POST /api/v1/ai/vision` mounted through `createAiGatewayRouter()`, exercising:
   - Magic-byte format verification, dimension/pixel limits (≤ 8 MiB, ≤ 4096×4096, ≤ 16 MP), decompression-bomb protection, and EXIF/metadata stripping (`server/vision/image-validator.ts`).
   - Scoped temporary workspace cleanup (`withScopedVisionTempWorkspace`).
   - Compact provider schema execution (`VISION_RESPONSE_SCHEMA`) and deterministic mapping into canonical `GarmentVisionAnalysis v1` (`server/schemas/vision-schemas.ts`).
   - Server-side epistemic downgrades and non-overridable governance stamping (`approvalState: "pending-review"`, `SERVER_VISION_GOVERNANCE_INVARIANTS`).
2. **Model Order & Preserved Production Defaults:**
   - **Step 1:** Evaluate `gemini-3.1-flash-lite` first (completed live vision smoke test in INC-04: HTTP 200, 5,379 ms).
   - **Step 2:** Evaluate `gemini-4-hydrogen` only when upstream quota and availability permit.
   - **Immutable Defaults:** Production `DEFAULT_GEMINI_MODEL` (`gemini-4-hydrogen`), `AI_PROVIDER_TIMEOUT_MS` (`25000`), and retry policy are NEVER modified. Benchmark runs pass model identifiers only to an isolated per-run `GeminiProviderConfig` instance.
3. **Strict Model Parity:** Both models receive identical:
   - Verified image bytes (matching `originalSha256` in `dataset-integrity-manifest.json`).
   - Neutral designer context (`createInferenceSafeInput()` — zero leaked ground-truth labels or partition identifiers).
   - Prompt version (`patroner-vision-v1.0`).
   - Canonical schema (`patroner-garment-vision-v1`) and compact Gemini response schema (`VISION_RESPONSE_SCHEMA`).
   - Any unavoidable model-side differences (e.g., upstream quota errors or latency variance) must be logged explicitly.
4. **No Synthetic Fallback:** Failed live HTTP calls (429, 502, 503, 504) are recorded verbatim with `humanComparisonStatus: "FAILED_REQUEST"`. Mock transports (`testOnlyTransportOverride`) are permitted ONLY in local deterministic unit tests (`server/__tests__/`), never in live qualification reports.

---

## 3. Per-Request Preserved Evidence Fields

For every `(modelId, imageId)` evaluation attempt, `ModelImageEvaluationRecord` preserves:
- `datasetVersion` (`tr01-inc06-v1`)
- `imageId`
- `modelId`
- `promptVersion` (`patroner-vision-v1.0`)
- `schemaVersion` (`patroner-garment-vision-v1`)
- `requestId`
- `timestamp` (ISO-8601 UTC)
- `latencyMs`
- `httpStatus`
- `providerErrorClassification`
- `schemaValidationPassed`
- `canonicalResult` (`GarmentVisionAnalysis v1` or `null` on failure)
- `humanComparisonStatus` (`EVALUATED` | `NOT_EXECUTED` | `BLOCKED` | `FAILED_REQUEST`)

---

## 4. Partitioning & Leakage Prevention

- **Deterministic Grouping:** `assignDeterministicPartitions()` groups images by `garmentGroupId` and sorts deterministically using `SHA-256(seed + ":" + garmentGroupId)` stratified by garment category into:
  - `development`: 20% (prompt/rubric error analysis only)
  - `validation`: 20% (threshold calibration only)
  - `held_out`: 60% (final model qualification — NEVER inspected for prompt tuning)
- **Integrity Gate:** `verifyPartitionIntegrity()` blocks evaluation if any `garmentGroupId` or `originalSha256` crosses partition boundaries.
- **Label Isolation:** `createInferenceSafeInput()` strips all human annotations and partition labels before HTTP request construction.
- **Ground-Truth Immutability:** `deepFreeze()` freezes human annotations prior to evaluation so inference/scoring code cannot mutate human labels.

---

## 5. Quality Metrics & Separation of Evaluation Dimensions

Evaluation metrics are strictly separated into five dimensions (`server/benchmarks/tr01-inc06/metrics-evaluator.ts`):

1. **Classification Performance:**
   - Garment category exact accuracy + 95% Wilson score CI
   - Garment category hierarchical family accuracy (`full_body`, `lower_body`, `outerwear`, `upper_body`, `upper_or_full_body`)
   - Garment subtype accuracy against reviewed consensus
   - Silhouette category-level agreement
2. **Attribute Extraction Performance:**
   - Visible construction details: Precision, Recall, F1 (missing observation = false negative, NOT automatically an unsupported assertion)
   - Closures & fastenings: Precision, Recall, F1
   - Material appearance: attribute-level agreement + unsupported exact-fiber claim counter
   - Visible design details: recall against human-reviewed visible details
3. **Unsupported Assertion & Hallucination Behavior:**
   - Unsupported assertion rate + 95% Wilson score CI
   - Weighted Hallucination Severity grading:
     - **S0 (weight 0):** No unsupported assertion.
     - **S1 (weight 1):** Minor unsupported descriptive detail.
     - **S2 (weight 3):** Materially incorrect garment feature or unsupported observed exact fiber composition claim.
     - **S3 (weight 6):** Major false construction, closure, or garment category claim.
     - **S4 (weight 10):** Dangerous engineering implication (body measurements, physical fit validation, authoritative CAD/pattern geometry, or manufacturing suitability claimed from imagery).
   - Unknown handling abstention rate on human-marked `unknown` / `not_visible` attributes.
4. **Descriptive Usefulness:**
   - Explicitly separated from JSON validity and automated F1; requires structured human designer qualitative assessment.
5. **Technical Response Validity:**
   - Schema validity rate (`HTTP 200` + valid `GarmentVisionAnalysis v1`)
   - Median latency (ms), p95 latency (nearest-rank, ms), timeout rate (`HTTP 504`).

### Proposed Research Thresholds (Non-Certification)

| Metric | Proposed Research Threshold |
|---|---|
| Garment category exact accuracy | ≥ 90% |
| Major visible construction F1 | ≥ 80% |
| Closure identification F1 | ≥ 85% |
| Unsupported assertion rate | ≤ 5% |
| S3 / S4 severe hallucinations | 0 |
| Schema validity rate | ≥ 99% |
| Unknown-handling abstention | ≥ 90% |
| Minimum total / held-out sample | ≥ 60 total / ≥ 36 held-out |

These are **proposed research thresholds for Project Owner review**, NOT approved certification requirements. `aggregateModelQualityMetrics()` automatically returns `status: "INSUFFICIENT_DATA"` whenever evaluated held-out count `< 36`, regardless of raw point estimates.

---

## 6. Repeatability Protocol (Phase G)

- Select a representative stratified subset of the held-out set (recommended: 10–14 images covering all 7 categories, 3 attempts per image = 30–42 total requests, bounded to avoid exhausting provider quota).
- `evaluateRepeatability()` measures across successful repeated runs:
  - `categoryConsistencyRate` (modal agreement across runs)
  - `silhouetteConsistencyRate` (modal agreement across runs)
  - `constructionDetailConsistencyRate` (mean pairwise Jaccard similarity of construction/closure/pocket labels)
  - `unknownHandlingConsistencyRate` (mean pairwise Jaccard similarity of `unknown`-classified categories)
  - `schemaConsistencyRate`
- Provider failures (`HTTP 429/502/503/504`) are tracked separately in `providerFailureAttempts` and `providerFailureBreakdown` and never conflated with model output variability.

---

## 7. CLI Reproducibility Commands

```bash
# Verify manifest, dataset integrity hashes, and partition hygiene
npx tsx scripts/run-tr01-inc06-benchmark.ts --verify-manifest

# Execute controlled production-pathway evaluation (fails closed if dataset empty or GEMINI_API_KEY absent)
npx tsx scripts/run-tr01-inc06-benchmark.ts --evaluate
```
