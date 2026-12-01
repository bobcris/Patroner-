# PATRONER — TR-01-INC-04

## Multimodal Vision Schema Remediation & Benchmark Recovery Report

- **Program:** `DEC-TR-01`
- **Workstream:** `W3 — Multimodal Fashion Vision`
- **Parent / Predecessors:** `TR-01-INC-03` / `LQ-01`, `LQ-02`, `LQ-03`
- **Execution Mode:** Option A — Workspace-Native (`/app/applet`; zero local `.git` metadata; no Git branch, commit, push, merge, or Git rollback actions claimed)
- **Verified Baseline Ledger:** `scripts/tr01-baseline-ledger-ec5ff977.json` (SHA-256: `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45`, associated historical baseline `ec5ff977be16262d91861364c35216da4505992e`)
- **Machine-Readable Qualification Record:** `benchmarks/tr01-inc04/qualification-results.json`
- **Production Defaults Preserved:** `GEMINI_MODEL=gemini-4-hydrogen`, `AI_PROVIDER_TIMEOUT_MS=25000`, `.env` absent (`DOTENV_EXISTS=false`)

---

## 1. Executive Summary

`TR-01-INC-04` resolved the application-side Gemini multimodal structured-output schema incompatibility uncovered during `TR-01-INC-03-LQ-03` (`HTTP 400 INVALID_ARGUMENT: "The specified schema produces a constraint that has too many states for serving"`) without altering Patroner's client-facing `GarmentVisionAnalysis` v1 contract (`patroner-garment-vision-v1`) or engineering governance invariants.

Replacing the `18×`-embedded nested `VISION_FINDING_SCHEMA` (`204` nodes, `55` enums / `420` enum literals, `73` nullable branches, `16,285` serialized bytes) with a flat slot-keyed provider wire schema (`22` nodes, `4` enums / `33` enum literals, `0` nullable branches, `1,431` serialized bytes) plus strict server-side Zod validation and deterministic canonical mapping restored live Gemini multimodal execution on `gemini-3.1-flash-lite` (`HTTP 200 OK`, `5,379 ms` provider latency, `vision.availabilityStatus: VERIFIED`). The original `LQ-01` six-image benchmark remains unrecoverable in this container snapshot, so six-image quality qualification was `NOT EXECUTED`.

---

## 2. Phase 0 — Benchmark Recovery Outcome

Inspected `/app/applet` and `/.aistudio`:

| Expected LQ-01 Artifact | On-Disk Status | Notes |
| --- | --- | --- |
| `benchmarks/tr01-inc03-lq01/benchmark-manifest.json` | **Missing / Not Recoverable** | Absent from restored snapshot (`2026-12-01T22:45Z`). |
| `benchmarks/tr01-inc03-lq01/images/ref-01..ref-06.jpg` | **Missing / Not Recoverable** | Absent from restored snapshot. |
| `scripts/tr01-inc03-lq01-qualify.ts` | **Missing / Not Recoverable** | Absent from restored snapshot. |
| `docs/TR-01-INC-03-LQ-01-QUALIFICATION-REPORT.md` | Present | Historical qualification narrative report only. |

Per authorization rules, missing benchmark images and human-reviewed ground truth were **never** recreated, approximated, or substituted.

---

## 3. Forensic Root-Cause Analysis (Before Remediation)

Measurement of the pre-remediation `VISION_RESPONSE_SCHEMA` in `server/provider/gemini-provider.ts` against Patroner's working text structured schemas established why Gemini rejected multimodal requests before inference:

| Structural Metric | Pre-Fix `VISION_RESPONSE_SCHEMA` | `CONCEPT_RESPONSE_SCHEMA` | `VARIATIONS_RESPONSE_SCHEMA` |
| --- | --- | --- | --- |
| Serialized Bytes | **16,285** | 765 | 1,037 |
| Max Nesting Depth | 5 | 4 | 6 |
| Total Schema Nodes | **204** | 15 | 19 |
| Object Nodes | **25** | 2 | 3 |
| Array Nodes | **9** | 3 | 3 |
| Enum Field Count | **55** | 1 | 3 |
| Total Enum Literals | **420** | 7 | 19 |
| Nullable Fields (`nullable: true`) | **73** | 0 | 0 |
| Required Properties Total | **194** | 11 | 15 |

Embedding `VISION_FINDING_SCHEMA` (`9` required keys, `3` enums, `4` nullables) **18 times** across nested section objects and arrays expanded the JSON constrained-decoding FSM state space past Gemini serving limits (`HTTP 400 INVALID_ARGUMENT`).

---

## 4. Schema Remediation Design & Complexity Comparison

### Remediation Architecture
1. **Provider Wire Schema (`VISION_RESPONSE_SCHEMA` in `server/provider/gemini-provider.ts`):**
   - Flattens all garment findings into a single `findings` array of compact objects keyed by a constrained `slot` enum (`COMPACT_VISION_SLOTS`, 18 slots mapping 1:1 to every `GarmentVisionAnalysis` section and array bucket).
   - Removes per-item `id` (assigned deterministically server-side) and `category` (derived deterministically from `COMPACT_SLOT_TO_CATEGORY`).
   - Eliminates all `nullable: true` union branches using explicit sentinel conventions (`confidence: -1` for unknown, `""` for optional strings `uncertaintyNote`, `imageRef`, `suggestedColorHex`; `'unknown'` in `VISION_VIEW_REFS` for `viewRef`).
2. **Strict Zod Validation & Deterministic Canonical Mapper (`server/schemas/vision-schemas.ts`):**
   - `ProviderCompactVisionOutputSchema` (`.strict()`) rejects unknown/extra fields (e.g., model-injected `approvalState`, `isApproved`, `isCertified`, `isProductionReady`), invalid enums, invalid hex codes, out-of-range confidence (`< -1` or `> 1`, or negative values other than `-1`), and empty `findings`.
   - `mapCompactProviderVisionToCanonicalOutput(...)` deterministically enforces per-slot array caps (`visibleSeams <= 10`, `closuresAndFastenings <= 8`, `pockets <= 8`, `decorativeElements <= 8`, `secondaryColors <= 6`, `designFeatures <= 12`), requires `category` classification, defaults omitted non-classification core slots strictly to conservative `epistemicStatus: 'unknown'` with `confidence: null`, and re-validates the complete mapped structure through `ProviderVisionOutputSchema.safeParse(...)` before `buildValidatedGarmentVisionAnalysis(...)` enforces epistemic downgrades and governance invariants.

### Quantitative Improvement

| Structural Metric | Before | After | Reduction |
| --- | --- | --- | --- |
| Serialized Bytes | 16,285 | **1,431** | **-91.2%** |
| Max Nesting Depth | 5 | **4** | -20.0% |
| Total Schema Nodes | 204 | **22** | **-89.2%** |
| Object Nodes | 25 | **3** | **-88.0%** |
| Array Nodes | 9 | **4** | -55.6% |
| Enum Field Count | 55 | **4** | **-92.7%** |
| Total Enum Literals | 420 | **33** | **-92.1%** |
| Nullable Fields (`nullable: true`) | 73 | **0** | **-100.0%** |
| Required Properties Total | 194 | **17** | **-91.2%** |

---

## 5. Preserved Contracts & Epistemic / Security Invariants

- **`GarmentVisionAnalysis` v1 (`VISION_SCHEMA_VERSION = 'patroner-garment-vision-v1'`):** Zero client-facing or gateway response contract changes; `server/ai-gateway.ts` and `src/services/ai/fashion-service.ts` remain hash-identical.
- **Epistemic Separation:** `observed`, `inferred`, and `unknown` (with forced `confidence: null` and `confidenceIsCalibrated: false`) are preserved verbatim; server policy still downgrades overstated `'observed'` fiber composition, hidden internal construction, and unsupplied back-view claims to `'inferred'` (`epistemicAdjustedByServer: true`).
- **Human Review & Governance Boundary:** Every vision response forces `approvalState: 'pending-review'` and immutable `SERVER_VISION_GOVERNANCE_INVARIANTS` (`m00Status: 'NOT_ACCEPTED'`, `isProductionReady: false`, `isCertified: false`, `m04bStatus: 'BLOCKED'`).
- **Prompt Injection & Media Hardening:** Untrusted brief/tag neutralization (`[redacted-tag]`), magic-byte / CRC / dimension / pixel / decompression-bomb validation, EXIF/COM metadata stripping, and scoped temp directory zeroing/cleanup remain enforced.

---

## 6. Local Qualification Results (Phases 3 & 4 — Mocked Provider)

All local deterministic tests ran and passed after final edits:

- **Dedicated Remediation Suite (`server/__tests__/vision-schema-remediation.test.ts`):** `4/4` passed
  - Verified schema complexity limits (`nullableFieldCount === 0`, `serializedBytes < 2000`, `maxDepth <= 4`, `objectCount === 3`).
  - Verified deterministic compact-to-canonical mapping, `-1` and `""` normalization, and conservative `'unknown'` handling for omitted secondary slots.
  - Verified strict rejection (`HTTP 502 INVALID_PROVIDER_RESPONSE`) for missing top-level/nested fields, empty `findings`, missing `category`, raw `null` sentinels, invalid enums (`slot`, `epistemicStatus`, `viewRef`), out-of-range confidence (`-0.35`, `1.25`), bad hex (`#123`), excessive arrays (`>12 designFeatures`), and extra governance properties (`approvalState`, `isCertified`, `isProductionReady`) at both root and item levels.
  - Verified end-to-end gateway compact schema execution, overstated claim downgrade (`100% silk`, `Internal fusing`), prompt injection sanitization, malformed/truncated JSON handling, upstream `HTTP 400 INVALID_ARGUMENT` handling without leakage, and guaranteed temp directory cleanup.
- **Existing Vision & Diagnostics Suites:**
  - `server/__tests__/vision-gateway.test.ts`: `11/11` passed
  - `server/__tests__/provider-diagnostics.test.ts`: `7/7` passed
  - `server/__tests__/ai-gateway.test.ts`: `3/3` passed
  - `src/features/creative-studio/__tests__/creative-studio-vision.test.ts`: `4/4` passed

---

## 7. Controlled Live Smoke Qualification (Phase 5 — `gemini-3.1-flash-lite`)

With `.env` temporarily set to `GEMINI_MODEL=gemini-3.1-flash-lite` (immediately deleted afterward) and using a single non-benchmark synthetic studio garment photograph (`896×1200` JPEG, `651,462` bytes, SHA-256 `cebbac33be844452ca1f6d4851406aef9ecc5ddb69d687dda231efa01a961246`, showing a dark wool-appearance A-line midi skirt):

| Step | Endpoint | Model | HTTP | Latency | Outcome |
| --- | --- | --- | --- | --- | --- |
| Pre-call text probe | `GET /api/v1/capabilities?probe=true` | `gemini-3.1-flash-lite` | `200` | — | `provider: AVAILABLE`, `vision: CONFIGURED_UNVERIFIED` |
| **Live multimodal vision** | `POST /api/v1/ai/vision` | `gemini-3.1-flash-lite` | **`200`** | **`5,417 ms`** (provider `5,379 ms`) | **`ok: true`**, `analyzedReferenceImages: true`, valid `patroner-garment-vision-v1`, `approvalState: pending-review` |
| Post-call capability check | `GET /api/v1/capabilities` | `gemini-3.1-flash-lite` | `200` | — | **`vision.availabilityStatus: VERIFIED`**, `verifiedByVisionOperation: true` |

- **Request / Operation IDs:** `requestId: req_2b21ef586477d46d`, `operationId: visop_1cebf2a3745d3f28`, `promptHash: 6887d94a8397531719723bfb46b817e4df75f2a88f3dc3e13f4800c29e6ca1d7`.
- **Sample Output Fidelity (Smoke Only, Not 6-Image Benchmark):**
  - `category`: `skirt` (`observed`), `silhouette`: `A-line` (`observed`), `garmentLength`: `midi` (`observed`), `visibleSeams`: `panel seams` (`observed`), `closures`: `waist button` (`observed`), `pockets`: `unknown` (`epistemicStatus: "unknown"`, `confidence: null`, `"Could be hidden side-seam pockets not visible from front."`), `visibleTexture`: `felted/brushed` (`inferred`), `primaryColor`: `charcoal grey` (`observed`, `suggestedColorHex: #2D343E`), `uncertainties`: `2`, `limitations`: `8`.

---

## 8. Production Default Model Check (`gemini-4-hydrogen`)

After deleting `.env` and restarting the server back to production defaults (`GEMINI_MODEL=gemini-4-hydrogen`, `AI_PROVIDER_TIMEOUT_MS=25000`), a single live check ran against `gemini-4-hydrogen`:

- `GET /api/v1/capabilities?probe=true`: `HTTP 200` (`providerStatus: AVAILABLE`)
- `POST /api/v1/ai/vision` (`req_88b146a6dbefe0e8`): **`HTTP 429 RATE_LIMITED`** in `275 ms` (`"AI provider rate limit or quota exceeded. Please retry later."`, external Free-Tier quota exhaustion consistent with `TR-01-INC-03-LQ-03`).

**Result:** Schema remediation could not be live-exercised on `gemini-4-hydrogen` due to external project quota exhaustion (not an HTTP 400 schema failure).

---

## 9. Six-Image Quality Benchmark Status

**`NOT EXECUTED`** — Because `benchmarks/tr01-inc03-lq01/` (`benchmark-manifest.json`, `images/ref-01..ref-06.jpg`) and `scripts/tr01-inc03-lq01-qualify.ts` could not be recovered from the workspace snapshot, reproducible multi-garment precision/calibration/recall qualification was not run and is explicitly unverified.

---

## 10. Regression, Build, Protected-Path & Browser Verification (Phase 6)

| Check | Result | Scope |
| --- | --- | --- |
| `npm test` (`scripts/test-runner.ts`) | **PASSED (`1,103 / 1,103`, `0` fail)** | All 194 client/domain/CAD/atelier/UI test suites |
| Server Gateway & Security Tests (`tsx --test server/__tests__/*.test.ts`) | **PASSED (`25 / 25`, `0` fail)** | `ai-gateway`, `provider-diagnostics`, `vision-gateway`, `vision-schema-remediation` |
| Combined Automated Suite Total | **PASSED (`1,128 / 1,128`, `0` fail)** | Zero regressions |
| `npm run build` (`vite build`) | **PASSED** | Production bundle built cleanly |
| `npm run lint` (`tsc --noEmit`) | **PASSED** | Zero TypeScript errors |
| `node scripts/verify-tr01-protected-paths.mjs --self-test` & run | **PASSED (`200 / 200`, `0` violations)** | Ledger SHA-256 `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45` |
| Bundle Secret & SDK Leak Scan (`dist/assets/*.js`) | **CLEAN (`0` matches)** | Zero `AIzaSy`, `GEMINI_API_KEY`, or `@google/genai` exposure |
| Runtime Defaults Check | **CLEAN (`DOTENV_EXISTS=false`)** | Restored to `gemini-4-hydrogen`, `25000 ms` |
| Headless Chromium UI Check (`playwright-cli`, `1440×900`) | **PASSED (`0` app console errors)** | Verified Creative Studio, Garment Vision tab (`CONFIGURED_UNVERIFIED` on `gemini-4-hydrogen`), Studio Dark theme, and `dir="rtl"` layout |

---

## 11. Workspace Integrity & File SHA-256 Inventory

### Modified Files (Scope-Strict)
- `server/schemas/vision-schemas.ts`
  - Pre-change: `5dc4307dd1507ed0b73e2df2e654c55ad1c718c7b5230ccf43c756d9775e6d80`
  - Post-change: `dc905992f1c7f170a60675f2eb072cdd84609e3b442df94445c0687e5ae9e4ef`
- `server/provider/gemini-provider.ts`
  - Pre-change: `54aa25c90e1c2b4f7cbab9f60d605e777fa15a9b38b28ee9dff74279cbf1f650`
  - Post-change: `89b42e5e66654bb5bad6cacb30620a60007f4cb644054fd74275ac00306a2c29`

### New Code / Evidence Files
- `server/__tests__/vision-schema-remediation.test.ts` (`ded4effd61c30f914de9a33f01d87892247ba7ef3fa3120858d7ae3f300098a3`)
- `benchmarks/tr01-inc04/qualification-results.json`
- `docs/TR-01-INC-04-SCHEMA-REMEDIATION-AND-REQUALIFICATION-REPORT.md`

### Unchanged Audited Files (Pre == Post SHA-256)
- `server/schemas/ai-schemas.ts`: `bd167e18725761c923be5d9bf8cf8e571228cc3f78098849a96c0f024dda5744`
- `server/ai-gateway.ts`: `2f62dbfa8def2e5712af0351421c70e8b9901f5b2caeb47bf6de2edf4fce4a4f`
- `server/__tests__/vision-gateway.test.ts`: `fe005b910991a49d107dfc796e3a6e3b5f84b8a0f32aea1c8d7b7e7462168413`
- `server/__tests__/provider-diagnostics.test.ts`: `74ad822061758c555b96345d85fd8ac34c8a348e81f610c4c2a8e30fe5b9a45e`
- `server/security.ts`: `5ccf358c140676d08576cd01a424d720c19173dceb46e4865719059704afe0a0`
- `server.ts`: `cc4bf83e4bfae35e3b498749cc1d1147c7b862e8019067635a2e9fbc2f472a4b`
- `src/services/ai/fashion-service.ts`: `aa3d58451bb0070ee935f5255310a4fb0e6d674600ee8a07919faac138f9d0ba`

---

## 12. Remaining Limitations & Blockers Before M04a Production Readiness

1. **Missing Six-Image Benchmark:** Multi-garment visual accuracy, hallucination rates across front/back/side/detail views, and refusal accuracy on unsupported/non-garment photos remain unmeasured until a curated human-reviewed benchmark set is supplied by the owner.
2. **External Quota / Capacity on `gemini-4-hydrogen`:** `GenerateRequestsPerDayPerProjectPerModel-FreeTier` `HTTP 429` exhaustion prevents running multimodal (and text) workloads on the current production default model until project quota/billing tier or production model selection is explicitly authorized by the project owner.
3. **Closed Downstream Gates:** `M04b` and `WP-D` remain blocked pending post-qualification authorization; Pattern Atelier, drafting geometry, Payload v2/v3, and `OPP-2A` remain untouched.

---

## 13. Formal Qualification Decisions

```
SCHEMA REMEDIATION: ACCEPTED
ORIGINAL LQ-01 BENCHMARK: NOT RECOVERED
LOCAL VISION & SECURITY QUALIFICATION: VERIFIED
LIVE SCHEMA ACCEPTANCE (FLASH LITE): VERIFIED
LIVE SCHEMA ACCEPTANCE (HYDROGEN): BLOCKED ON EXTERNAL QUOTA
SIX-IMAGE QUALITY QUALIFICATION: NOT EXECUTED
IS M04a PRODUCTION-INTEGRATION READY: NOT YET — BLOCKED ON MISSING REPRODUCIBLE BENCHMARK & EXTERNAL HYDROGEN QUOTA/CAPACITY
IS M04b READY TO START: NO (REQUIRES EXPLICIT POST-QUALIFICATION AUTHORIZATION)
IS M00 STILL NOT ACCEPTED: YES
```

---

## 14. Governance Invariants Confirmed

- `M00`: `NOT ACCEPTED`
- `Gate Auth-2 / Auth-3 / Auth-4`: `CLOSED`
- `DEC-13 Stage 2`: `CLOSED`
- `P1-3`: `NOT AUTHORIZED`
- `M02`: `BLOCKED ON GATE AUTH-2`
- `AC-09`: `PENDING`
- `isProductionReady`: `false`
- `isCertified`: `false`
- `externalCadInteroperabilityVerified`: `false`
- `cutOffsetSynthesizedInTs`: `false`
- Payload v2 / v3: `FROZEN`
- Three authoring history stacks: `PRESERVED`
- `OPP-2A`: `UNTOUCHED`
- `WP-D`: `NOT AUTHORIZED`
- `M04b`: `BLOCKED`
- `M04a`: `ACCEPTED` (live schema acceptance verified on `gemini-3.1-flash-lite`; six-image benchmark & `gemini-4-hydrogen` external quota outstanding)

---

## 15. Next Recommended Owner Actions

1. Supply or authorize a fresh curated multi-view garment reference benchmark set so six-image M04a quality, calibration, and prompt-injection/refusal precision can be measured end-to-end.
2. Decide in Google AI Studio / Cloud Console whether to provision paid quota/billing on the project for `gemini-4-hydrogen` or explicitly authorize `gemini-3.1-flash-lite` (or another qualified model) for live multimodal operations via a separate model-selection directive.

---

## 16. Prohibited Scope Confirmation

No changes were made to `GEMINI_MODEL`, `AI_PROVIDER_TIMEOUT_MS`, retry policies, `package.json`, `bun.lock`, `server.ts`, M00 protected files, drafting geometry, Payload v2/v3, or M04b/WP-D features.

---

## 17. Report Sign-Off

Verified locally (`1,128/1,128` tests, `tsc --noEmit`, `vite build`, `200/200` protected-path integrity, headless Chromium light/dark/RTL inspection) and verified live on `gemini-3.1-flash-lite` (`HTTP 200 OK`, `5,379 ms` provider latency, zero secrets persisted).
