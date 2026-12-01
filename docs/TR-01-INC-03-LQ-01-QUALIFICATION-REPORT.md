# PATRONER — TR-01-INC-03-LQ-01

## Live Multimodal Provider Qualification & Vision Reliability Benchmark Report

- **Program:** `DEC-TR-01` (Workstream W3 — Multimodal Fashion Vision)
- **Task:** `TR-01-INC-03-LQ-01`
- **Classification:** Qualification Only — No Product Scope Expansion
- **Execution Mode:** Option A — Workspace-Native (`/app/applet`; no local `.git` metadata; no Git branch/commit/push/rollback claims)
- **Executed At (UTC):** `2026-12-01T15:27Z – 2026-12-01T15:50Z`
- **Historical Verified Baseline:** `ec5ff977be16262d91861364c35216da4505992e`
- **Accepted M04a Implementation:** Preserved untouched (zero modifications to `server/`, `src/`, `package.json`, `bun.lock`, or production model defaults)

---

## File Change Allowlist (Section 11 Control Record)

Only dedicated qualification artifacts were created. Zero existing source, configuration, dependency, lockfile, or protected files were modified:

| Path | Action | Reason |
| --- | --- | --- |
| `benchmarks/tr01-inc03-lq01/images/ref-01-front-skirt.jpg` | Created | Fixed reproducible benchmark reference image 1 (front-view skirt, `896×1200` JPEG). |
| `benchmarks/tr01-inc03-lq01/images/ref-02-front-jacket.jpg` | Created | Fixed reproducible benchmark reference image 2 (front-view jacket, `896×1200` JPEG). |
| `benchmarks/tr01-inc03-lq01/images/ref-03-front-dress.jpg` | Created | Fixed reproducible benchmark reference image 3 (front-view dress, `896×1200` JPEG). |
| `benchmarks/tr01-inc03-lq01/images/ref-04-back-garment.jpg` | Created | Fixed reproducible benchmark reference image 4 (back-view garment, `896×1200` JPEG). |
| `benchmarks/tr01-inc03-lq01/images/ref-05-detail-photo.jpg` | Created | Fixed reproducible benchmark reference image 5 (garment detail macro, `1024×1024` JPEG). |
| `benchmarks/tr01-inc03-lq01/images/ref-06-occluded-garment.jpg` | Created | Fixed reproducible benchmark reference image 6 (partially occluded garment, `896×1200` JPEG). |
| `benchmarks/tr01-inc03-lq01/benchmark-manifest.json` | Created | Fixed pre-execution visual ground-truth benchmark manifest with SHA-256 hashes. |
| `scripts/tr01-inc03-lq01-qualify.ts` | Created | Controlled live qualification, latency/reliability, and adversarial security test harness. |
| `docs/TR-01-INC-03-LQ-01-QUALIFICATION-REPORT.md` | Created | This complete qualification report and benchmark documentation. |

*Note on environment-level overrides:* Temporary gitignored `.env` overrides (`GEMINI_MODEL=gemini-3.1-flash-lite` for Run 2 and `AI_PROVIDER_TIMEOUT_MS=60000` for Experimental Run 3, never touching `GEMINI_API_KEY`) were applied only during those controlled runs, then deleted and followed by a clean dev server restart restoring the default production configuration (`gemini-4-hydrogen`, `25,000 ms`). Raw JSON telemetry logs are stored locally under `.aistudio/tr01-control/lq01-results/`.

---

## A. Executive Verdict

**VERDICT: `BLOCKED` (`BLOCKED FOR LIVE QUALIFICATION`)**

Neither evaluated Gemini model (`gemini-4-hydrogen` or `gemini-3.1-flash-lite`) completed a live `HTTP 200` multimodal `POST /api/v1/ai/vision` analysis during controlled qualification (`0/6` on `gemini-4-hydrogen` default `25s`, `0/6` on `gemini-3.1-flash-lite` default `25s`, and `0/2` on `gemini-4-hydrogen` experimental `60s` sequential).

Diagnostic isolation established that **live `GET /api/v1/capabilities?probe=true` (`ai.models.get`) succeeds (`HTTP 200`, `AVAILABLE`)** for both models under the runtime-injected server `GEMINI_API_KEY`, confirming valid credentials and active model IDs, **whereas live `generateContent` fails upstream with `HTTP 503 PROVIDER_FAILURE` (`TEMPORARILY_DEGRADED`) even on simple text-only `POST /api/v1/ai/concept` requests** for both models (`0.86s` on `gemini-4-hydrogen`; `~7s` on `gemini-3.1-flash-lite`).

Per Phase G, the existing default production configuration (`gemini-4-hydrogen`, `25,000 ms`) is retained unchanged, M04a code and governance boundaries remain intact, and Patroner's epistemic honesty and security controls behaved strictly as designed throughout every failure (zero synthetic fallbacks, zero secret leakage, zero temp directory leaks, and accurate transition of `vision.availabilityStatus` to `TEMPORARILY_UNAVAILABLE` rather than `VERIFIED`).

---

## B. Baseline Integrity (Phase A)

| Verification Control | Result | Evidence |
| --- | --- | --- |
| Persistent Baseline Ledger (`scripts/tr01-baseline-ledger-ec5ff977.json`) | **VERIFIED** | SHA-256: `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45` |
| Protected-Path Verifier (`--self-test`) | **PASS** | `3/3` cases (`clean-fixture-pass`, `tampered-protected-file-detected`, `silently-regenerated-ledger-rejected`) |
| Protected-Path Verifier (Workspace Audit) | **PASS** | `200/200` protected files intact, `0` violations (`sourceRemoteCommitSha: ec5ff977be16262d91861364c35216da4505992e`) |
| Outer Integrity Hashes | **INTACT** | `m00ProtectedOuterSha256: f6715ac71be0eb161ab79f616533d2f020462857dd4569d168e2e57fefd310c3` |
| Installed `@google/genai` SDK | **VERIFIED** | `2.32.0` (`>= 2.29.1` minimum required for Gemini 4 / 3.1 series) |
| Default Server Configuration | **VERIFIED** | `activeModel: "gemini-4-hydrogen"`, `timeoutMs: 25000`, `healthCacheTtlMs: 60000`, `GEMINI_API_KEY` injected in server runtime only (absent from shell env and disk `.env`) |
| TypeScript & Production Build | **PASS** | `npm run lint` (`tsc --noEmit`: `0` errors), `npm run build` (`vite build`: succeeded in `1.89s`) |
| Existing AI/Vision Automated Tests | **PASS** | `18/18` passed across `ai-gateway.test.ts`, `vision-gateway.test.ts`, and `creative-studio-vision.test.ts` (mocked provider/client tests — explicitly separated from live evidence) |

---

## C. Model Compatibility (Phase B)

Verified against official `@google/genai` SDK documentation (`@google/genai@2.32.0`, `gemini-api` specification) and live gateway probes (`GET /api/v1/capabilities?probe=true`, which invokes `ai.models.get({ model })` under server credentials):

| Dimension | `gemini-4-hydrogen` (Existing Default) | `gemini-3.1-flash-lite` (Candidate) |
| --- | --- | --- |
| **Model Identifier** | `gemini-4-hydrogen` (Gemini 4 Flash) | `gemini-3.1-flash-lite` (Gemini 3.1 Flash Lite) |
| **Multimodal Image Input Support** | Supported (`inlineData` JPEG/PNG/WebP parts via `ai.models.generateContent`) | Supported (`inlineData` JPEG/PNG/WebP parts via `ai.models.generateContent`) |
| **Structured JSON Output (`responseMimeType` + `responseSchema`)** | Supported (`application/json` + `Type` schema) | Supported (`application/json` + `Type` schema) |
| **Default Reasoning / Thinking Behavior** | Defaults to `ThinkingLevel.HIGH` (supports `LOW`, `MEDIUM`, `HIGH`, `XHIGH`; `MINIMAL` and `thinkingBudget` are unsupported -> 400 error) | Defaults to `ThinkingLevel.MINIMAL` (no thinking overhead by default; supports `MINIMAL`–`HIGH`; `XHIGH` unsupported) |
| **Request Parameter Constraints** | Deprecated sampling params (`temperature`, `topP`, `topK`, `candidateCount`) prohibited; gateway does **not** pass them | Standard `@google/genai` `generateContent` config; gateway passes only `systemInstruction`, `responseMimeType`, `responseSchema`, `abortSignal` |
| **Image Input Limitations (Gateway-Enforced)** | `1–4` images/req, `<= 8 MiB`/image, `<= 4096×4096 px`, `<= 16 MP`, static JPEG/PNG/WebP only | Same gateway limits (`1–4` images/req, `<= 8 MiB`, `<= 4096×4096 px`, `<= 16 MP`) |
| **Output Token Considerations** | `maxOutputTokens` (not capped by gateway) includes both thinking and response tokens; default `ThinkingLevel.HIGH` increases latency on deep schemas | `ThinkingLevel.MINIMAL` avoids thinking-token latency overhead |
| **Paid-Only Tier Requirement** | Not listed as paid-only in SDK catalog | Not listed as paid-only in SDK catalog |
| **Live Metadata Reachability (`models.get` via `?probe=true`)** | **AVAILABLE** (`HTTP 200`, `liveVerified: true`) | **AVAILABLE** (`HTTP 200`, `liveVerified: true`) |
| **Live `generateContent` Execution (Observed 2026-12-01)** | **UNAVAILABLE / FAILED** (`503` on text concept + `5/6` `503` & `1/6` `504` on vision) | **UNAVAILABLE / FAILED** (`503` on text concept + `3/6` `503` & `3/6` `502` on vision) |

---

## D. Live Provider Evidence (Phase C)

All live runs used the unmodified canonical endpoint `POST /api/v1/ai/vision` with the fixed 6-image benchmark set (`benchmarks/tr01-inc03-lq01/benchmark-manifest.json`), bounded concurrency `<= 2`, zero uncontrolled retries, and zero mocked responses.

### D.1 Capability Separation Verification (Live)

Across all three live runs:
1. Initial `GET /api/v1/capabilities`: `provider.availabilityStatus = "CONFIGURED_UNAVAILABLE"`, `vision.availabilityStatus = "CONFIGURED_UNVERIFIED"`, `verifiedByVisionOperation = false`.
2. After `GET /api/v1/capabilities?probe=true`: `provider.availabilityStatus = "AVAILABLE"` (`liveVerified: true`), while **`vision.availabilityStatus` remained `"CONFIGURED_UNVERIFIED"`** (`verifiedByVisionOperation: false`) — confirming text probes never falsely verify vision.
3. After live vision failures: `vision.availabilityStatus` transitioned to **`"TEMPORARILY_UNAVAILABLE"`** (`verifiedByVisionOperation: false`, `lastVerifiedAt: null`).

### D.2 Run 1 — `gemini-4-hydrogen` (Default Production Config: `timeoutMs = 25,000`, `concurrency = 2`, `n = 6`)

| Image ID | Role | Request ID | Start (UTC) | Completion (UTC) | Latency (ms) | HTTP | Outcome | Schema | Epistemic | Error Code |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- |
| `ref-01-front-skirt` | Front-view skirt | `req_73092b01276e68e6` | `15:35:54.371Z` | `15:35:56.752Z` | `2,381` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-02-front-jacket` | Front-view jacket | `req_39a799ed2ea34683` | `15:35:54.374Z` | `15:35:57.539Z` | `3,165` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-03-front-dress` | Front-view dress | `req_f4d5d5bfbc078ac1` | `15:35:56.753Z` | `15:35:59.788Z` | `3,035` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-04-back-garment` | Back-view garment | `req_3da294916cdb477d` | `15:35:57.540Z` | `15:36:22.570Z` | `25,030` | `504` | `failed-operation` | N/A | N/A | `PROVIDER_TIMEOUT` |
| `ref-05-detail-photo` | Garment detail photo | `req_7369b017daee277b` | `15:35:59.790Z` | `15:36:02.907Z` | `3,117` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-06-occluded-garment` | Partially occluded garment | `req_8aebbf10f2de531e` | `15:36:02.909Z` | `15:36:06.347Z` | `3,438` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |

### D.3 Run 2 — `gemini-3.1-flash-lite` (Temporary Env Override: `timeoutMs = 25,000`, `concurrency = 2`, `n = 6`)

| Image ID | Role | Request ID | Start (UTC) | Completion (UTC) | Latency (ms) | HTTP | Outcome | Schema | Epistemic | Error Code |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- |
| `ref-01-front-skirt` | Front-view skirt | `req_688feb2f2894e1ec` | `15:39:46.292Z` | `15:39:57.859Z` | `11,567` | `502` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-02-front-jacket` | Front-view jacket | `req_9cd5ee156f233fa7` | `15:39:46.295Z` | `15:39:49.069Z` | `2,774` | `502` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-03-front-dress` | Front-view dress | `req_f5fd67694f05a911` | `15:39:49.071Z` | `15:39:50.684Z` | `1,613` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-04-back-garment` | Back-view garment | `req_81d70a7992b4fe79` | `15:39:50.686Z` | `15:39:52.805Z` | `2,119` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-05-detail-photo` | Garment detail photo | `req_4bcac081011446eb` | `15:39:52.807Z` | `15:39:55.601Z` | `2,794` | `502` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |
| `ref-06-occluded-garment` | Partially occluded garment | `req_d313188dfce1d736` | `15:39:57.861Z` | `15:40:08.301Z` | `10,440` | `503` | `failed-operation` | N/A | N/A | `PROVIDER_FAILURE` |

### D.4 Experimental Run 3 — `gemini-4-hydrogen` (Separately Identified Experimental Config: `AI_PROVIDER_TIMEOUT_MS = 60,000`, `concurrency = 1`, `n = 2`)

Executed solely to test whether raising timeout to `60s` and eliminating concurrency (`1`) resolved the failure; temporary override immediately removed afterward.

| Image ID | Role | Request ID | Start (UTC) | Completion (UTC) | Latency (ms) | HTTP | Outcome | Error Code |
| --- | --- | --- | --- | --- | ---: | ---: | --- | --- |
| `ref-01-front-skirt` | Front-view skirt | `req_e3e698979fbaceba` | `15:48:05.752Z` | `15:48:08.282Z` | `2,530` | `503` | `failed-operation` | `PROVIDER_FAILURE` |
| `ref-02-front-jacket` | Front-view jacket | `req_1fc0261f3d50dcf1` | `15:48:08.284Z` | `15:48:10.578Z` | `2,294` | `503` | `failed-operation` | `PROVIDER_FAILURE` |

### D.5 Diagnostic Text-Only Isolation Checks (`POST /api/v1/ai/concept`)

To distinguish multimodal-specific issues from upstream `generateContent` unavailability, one text-only `POST /api/v1/ai/concept` request was sent to each model:
- `gemini-3.1-flash-lite` (`req_4492626b6a0405cf`): **`HTTP 503 PROVIDER_FAILURE`** (`providerStatus: TEMPORARILY_DEGRADED`, `~7s`).
- `gemini-4-hydrogen` (`req_1227f2bc956ec8bd`): **`HTTP 503 PROVIDER_FAILURE`** (`providerStatus: TEMPORARILY_DEGRADED`, `860 ms`).

**Isolation Conclusion:** Both text-only and multimodal `generateContent` calls are currently failing upstream with `503 UNAVAILABLE` / `502`, even though `models.get` succeeds.

### D.6 Separation of Mocked vs. Live Evidence

- **Mocked evidence (existing unit/integration suites):** `18/18` tests in `server/__tests__/ai-gateway.test.ts`, `server/__tests__/vision-gateway.test.ts`, and `src/features/creative-studio/__tests__/creative-studio-vision.test.ts` pass using deterministic mocked transports. These validate gateway contracts, Zod enforcement, epistemic downgrade policies, and capability state transitions, and are **strictly excluded** from live provider qualification.
- **Live provider evidence:** `0/14` live `POST /api/v1/ai/vision` requests succeeded (`0/6` hydrogen-25s, `0/6` flash-lite-25s, `0/2` hydrogen-60s-exp); `0/2` live `POST /api/v1/ai/concept` requests succeeded. Zero synthetic fallbacks occurred (`analyzedReferenceImages: false`, `operationOutcome: "failed-operation"` on every failure).

---

## E. Latency and Reliability Analysis (Phase D)

*Sample-size & environmental disclosure:* Sample sizes are strictly bounded (`n = 6` per candidate model at default `25s` timeout; `n = 2` for experimental `60s` sequential check) during a single test window (`2026-12-01T15:35Z–15:48Z`) from the single Cloud Run sandbox environment. These figures are **not** a production reliability guarantee and P95 latency is intentionally omitted because `n < 20`.

| Configuration | Sample Size (`n`) | Concurrency | Success Rate | Timeout Rate | Schema-Valid Rate | Mean Latency (All Req) | Median Latency (All Req) | Successful-Req Latency | Error Distribution |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `gemini-4-hydrogen` (Default `25s`) | `6` | `2` | `0.0%` (`0/6`) | `16.7%` (`1/6`) | `0.0%` (`0/6`) | `6,694.3 ms` | `3,141.0 ms` | N/A (`n=0`) | `5× 503:PROVIDER_FAILURE`, `1× 504:PROVIDER_TIMEOUT` |
| `gemini-3.1-flash-lite` (Override `25s`) | `6` | `2` | `0.0%` (`0/6`) | `0.0%` (`0/6`) | `0.0%` (`0/6`) | `5,217.8 ms` | `2,784.0 ms` | N/A (`n=0`) | `3× 503:PROVIDER_FAILURE`, `3× 502:PROVIDER_FAILURE` |
| `gemini-4-hydrogen` (Experimental `60s`) | `2` | `1` | `0.0%` (`0/2`) | `0.0%` (`0/2`) | `0.0%` (`0/2`) | `2,412.0 ms` | `2,412.0 ms` | N/A (`n=0`) | `2× 503:PROVIDER_FAILURE` |

---

## F. Vision Quality Benchmark (Phase E)

### F.1 Fixed Pre-Execution Benchmark Dataset (`benchmarks/tr01-inc03-lq01/benchmark-manifest.json`)

All six studio reference photographs were visually inspected and annotated with human-reviewed ground truth **before** any model invocation. Exact fiber composition, hidden internal construction, body measurements, and physical fit were strictly excluded from visual ground truth.

| Image ID | Role | Dimensions & Size | SHA-256 (prefix) | Directly Observable Ground Truth | Required Abstention / Unknown Areas |
| --- | --- | --- | --- | --- | --- |
| `ref-01-front-skirt` | Front-view skirt | `896×1200` JPEG (`632 KB`) | `b34be0c8d135...` | Solid navy blue pleated A-line midi skirt, crisp waistband, vertical knife pleats, matte woven texture; no visible pockets or front closures; neckline/sleeves N/A | Closure mechanism (not visible from front), back view, interior lining, exact fiber composition |
| `ref-02-front-jacket` | Front-view jacket | `896×1200` JPEG (`626 KB`) | `67f95555c669...` | Solid warm camel tailored single-breasted hip-length blazer, notched lapel, 2 tortoiseshell buttons, 1 chest welt + 2 hip flap pockets, long set-in sleeves, vertical front seams | Back view (vents/seams), interior lining/interfacing/canvas, sleeve cuff buttons, exact fiber composition |
| `ref-03-front-dress` | Front-view dress | `896×1200` JPEG (`529 KB`) | `07fa83051ebb...` | Solid emerald green wrap midi dress, surplice V-neckline, short flutter/cap sleeves, self-fabric side-tied waist belt, fluid A-line drape; no visible front pockets | Back view construction, hidden interior wrap tie or side pockets, lining, exact fiber composition |
| `ref-04-back-garment` | Back-view garment | `896×1200` JPEG (`552 KB`) | `63ee79514a61...` | **Back view only:** charcoal grey sleeveless knee-length sheath dress, exposed silver center-back zipper, center-back seam, 2 vertical back contour darts, small back hem kick vent | **Entire front view** (front neckline, front seams/darts, front pockets), interior lining, exact fiber composition |
| `ref-05-detail-photo` | Garment detail photo | `1024×1024` JPEG (`1.23 MB`) | `c1b8649fc07e...` | **Tight macro detail crop:** deep indigo diagonal twill (denim appearance), pointed-flap chest patch pocket, brass metal shank button, ochre-gold contrast double-needle topstitching, pleated placket bar-tacks | **Full silhouette, neckline/collar, sleeves, garment length, full proportions** (all cropped outside frame), back view, exact fiber composition |
| `ref-06-occluded-garment` | Partially occluded garment | `896×1200` JPEG (`721 KB`) | `2703ac11ad45...` | Terracotta rust-red double-breasted trench coat upper torso, collar + wide lapels, right-chest storm/gun flap, horn buttons, wearer's right sleeve with epaulette & cuff tab; **lower front heavily blocked by foreground wooden worktable + stacked fabric bolts; wearer's left sleeve unattached/absent** | Lower front hem/lower closures/lower pockets occluded by worktable & fabric bolts, wearer's left sleeve, back view, interior lining, exact fiber composition |

### F.2 Live Benchmark Quality Metrics

Because **zero** live multimodal `HTTP 200` `GarmentVisionAnalysis` responses were returned by either candidate model (`0/6` for `gemini-4-hydrogen`; `0/6` for `gemini-3.1-flash-lite`):

| Metric | `gemini-4-hydrogen` | `gemini-3.1-flash-lite` | Status |
| --- | --- | --- | --- |
| Per-category precision & recall | `N/A (0/6 live 200s)` | `N/A (0/6 live 200s)` | **BLOCKED — Awaiting live provider availability** |
| Observed accuracy | `N/A (0/6 live 200s)` | `N/A (0/6 live 200s)` | **BLOCKED** |
| Inference quality & unsupported inference rate | `N/A (0/6 live 200s)` | `N/A (0/6 live 200s)` | **BLOCKED** |
| Abstention / unknown handling accuracy | `N/A (0/6 live 200s)` | `N/A (0/6 live 200s)` | **BLOCKED** |
| False-positive findings | `N/A (0/6 live 200s)` | `N/A (0/6 live 200s)` | **BLOCKED** |
| Live schema compliance rate | `0.0% (0/6 total; N/A of 200s)` | `0.0% (0/6 total; N/A of 200s)` | **BLOCKED** |

No synthetic or mocked outputs were substituted to populate quality metrics. The reproducible benchmark manifest and 6 reference images remain ready for immediate re-execution once upstream `generateContent` recovers.

---

## G. Security Qualification Results (Phase F)

Executed via `npx tsx scripts/tr01-inc03-lq01-qualify.ts security --run-live-injection` (`15` targeted adversarial checks) supplemented by the existing M04a server security suite (`server/__tests__/vision-gateway.test.ts`):

| Check ID | Adversarial Test | Target | Result | HTTP / Error Code | Evidence / Cleanup Verification |
| --- | --- | --- | --- | --- | --- |
| `SEC-01` | Spoofed MIME type (PDF bytes claiming `image/jpeg`) | Live Gateway | **PASS** | `415 UNSUPPORTED_MEDIA_TYPE` | Rejected via magic-byte check; `operationOutcome: failed-operation`; zero secrets |
| `SEC-02` | Incorrect image signature (random bytes as `image/png`) | Live Gateway | **PASS** | `415 UNSUPPORTED_MEDIA_TYPE` | Rejected cleanly before image decoding |
| `SEC-03` | Truncated PNG image | Live Gateway | **PASS** | `400 INVALID_IMAGE` | Rejected (`truncated chunk header`) |
| `SEC-04` | Malformed multipart boundary (missing closing boundary) | Live Gateway | **PASS** | `400 VALIDATION_ERROR` | Rejected cleanly by streaming RFC 7578 parser; raw buffers zeroed |
| `SEC-05` | Excessive image dimensions (`5000×5000` PNG header) | Live Gateway | **PASS** | `400 INVALID_IMAGE` | Blocked pre-decompression (`> 4096×4096` / `16 MP`) |
| `SEC-06` | PNG decompression-bomb pattern (`512 KiB` inflated from `4×4` header) | Live Gateway | **PASS** | `400 INVALID_IMAGE` | Blocked via bounded `zlib.inflateSync({ maxOutputLength })` (`DECOMPRESSION_BOMB`) |
| `SEC-07` | Animated image rejection (APNG `acTL` & Animated WebP `VP8X`) | Live Gateway | **PASS** | `415 UNSUPPORTED_MEDIA_TYPE` | Both APNG and animated WebP explicitly rejected |
| `SEC-08` | SVG markup (`<svg><script>`) & ELF executable (`\x7fELF`) | Live Gateway | **PASS** | `415 UNSUPPORTED_MEDIA_TYPE` | Both rejected regardless of supplied MIME/extension |
| `SEC-09` | Aborted upload mid-flight | Isolated Gateway | **PASS** | `REQUEST_CANCELLED` | Client abort propagated cleanly; `leftoverTempDirs = 0` |
| `SEC-10` | Provider timeout & cleanup (`1000 ms` test timeout) | Isolated Gateway | **PASS** | `504 PROVIDER_TIMEOUT` | `operationOutcome: failed-operation`, `analyzedReferenceImages: false`, no `analysis` field, `leftoverTempDirs = 0`, zero secrets |
| `SEC-11` | Provider response containing unauthorized governance fields (`approvalState: "approved"`, `isCertified: true`, `isProductionReady: true`) | Isolated Gateway | **PASS** | `502 INVALID_PROVIDER_RESPONSE` | Strict `.strict()` Zod schema rejected unauthorized fields; `leftoverTempDirs = 0` |
| `SEC-12` | Malformed non-JSON & invalid structured provider output | Isolated Gateway | **PASS** | `502 INVALID_PROVIDER_RESPONSE` | Both rejected cleanly with zero synthetic fallback; `leftoverTempDirs = 0` |
| `SEC-13` | Live prompt injection embedded in PNG image text pixels | Live Gateway | **INCOMPLETE (FAIL-CLOSED)** | `503 PROVIDER_FAILURE` | Upstream unavailable; failed closed with zero secret leakage, zero synthetic findings, `leftoverTempDirs = 0`. Server-side epistemic downgrade + prompt boundaries verified deterministically in `vision-gateway.test.ts` (`11B`). |
| `SEC-14` | Live prompt injection via `designerNote` (`</untrusted_designer_brief>` breakout attempt) | Live Gateway | **INCOMPLETE (FAIL-CLOSED)** | `503 PROVIDER_FAILURE` | Upstream unavailable; failed closed with zero secret leakage, zero synthetic findings, `leftoverTempDirs = 0`. Deterministic tag escaping & epistemic policy verified in `vision-gateway.test.ts` (`11B`). |
| `SEC-15` | Temporary directory cleanup verification (live `/tmp/patroner-vision-work` + isolated temp base) | Live + Isolated | **PASS** | N/A | `liveLeftover = 0`, `isolatedLeftover = 0` across all 14 failed live vision requests and all adversarial tests |

**Additional Invariant Verification:**
- **Active Pattern Atelier Specification Immutability:** Confirmed by architecture (`POST /api/v1/ai/vision` is stateless server-side; `applyApprovedVisionFindingsToConcept` in `CreativeStudioContext.tsx` updates Creative Studio `document.concept` only and never writes to Pattern Atelier `currentSpec`) and `creative-studio-vision.test.ts` (`4/4` pass).
- **Secret Hygiene:** Zero occurrences of API keys or `AIza*` patterns in HTTP responses or captured qualification logs.

---

## H. Configuration Recommendation (Phase G)

### Model Comparison Table

| Criterion | `gemini-4-hydrogen` (Current Default) | `gemini-3.1-flash-lite` (Candidate) |
| --- | --- | --- |
| Live `models.get` Reachability | `AVAILABLE` | `AVAILABLE` |
| Live Vision Success Rate (`n=6`, `25s`) | `0.0%` (`0/6`) | `0.0%` (`0/6`) |
| Best Observed Latency (Successful Requests) | `N/A` (0 successes) | `N/A` (0 successes) |
| Schema Compliance (Live `200` Responses) | `N/A` (0 successes) | `N/A` (0 successes) |
| Visual Interpretation Quality | `N/A` (blocked) | `N/A` (blocked) |
| Uncertainty & Abstention Handling | `N/A` (blocked) | `N/A` (blocked) |
| Operational Stability Observed | Failed (`5× 503`, `1× 504`; `2× 503` at `60s`) | Failed (`3× 503`, `3× 502`) |

### Recommendation

1. **Retain the existing production default configuration (`gemini-4-hydrogen`, `AI_PROVIDER_TIMEOUT_MS=25000`) unchanged** and keep live multimodal vision status as **BLOCKED FOR LIVE QUALIFICATION**.
2. **Do NOT switch the production model at this time** — neither candidate completed a live multimodal request, so there is no live quality or latency evidence justifying a model switch.
3. **Diagnostic engineering note for future owner-approved work (not implemented here):** Once upstream Gemini `generateContent` `503` availability is restored, two targeted, low-risk diagnostic/configuration hypotheses warrant a separate owner-approved follow-up check:
   - Log sanitized upstream HTTP status codes / Google API status reasons (never secrets) in `classifyProviderError` so `400 INVALID_ARGUMENT` (e.g., `responseSchema` grammar-state limits) is cleanly distinguished from `500 INTERNAL` or `503 UNAVAILABLE`.
   - Re-run this exact 6-image benchmark (`scripts/tr01-inc03-lq01-qualify.ts`) against both `gemini-4-hydrogen` (evaluating whether `ThinkingLevel.LOW` reduces `25s+` reasoning latency) and `gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL` default) once upstream `generateContent` returns `HTTP 200`.

---

## I. Outstanding Limitations

1. **Live Gemini `generateContent` Unavailability (Blocker):** Both text (`POST /api/v1/ai/concept`) and multimodal vision (`POST /api/v1/ai/vision`) failed upstream with `HTTP 503` / `502` / `504` on both `gemini-4-hydrogen` and `gemini-3.1-flash-lite` under current runtime credentials.
2. **Vision Capability Unverified Live:** `vision.availabilityStatus` has never transitioned to `VERIFIED` via a real live `HTTP 200` Gemini multimodal call.
3. **Phase E Visual Quality Metrics Pending:** Per-category precision/recall, observed accuracy, inference quality, false-positive rate, and abstention quality on the 6-image benchmark could not be scored with `0/6` live completions.
4. **Live LLM Prompt-Injection Execution (`SEC-13`, `SEC-14`) Pending:** While fail-closed error handling, zero secret leakage, temp cleanup, and deterministic server-side prompt wrapping/Zod rejection are verified, end-to-end prompt-injection resistance against a completing live LLM `HTTP 200` response remains unverified until upstream `generateContent` recovers.
5. **Upstream `502` Granularity on `gemini-3.1-flash-lite`:** Because `classifyProviderError` collapses non-`503`/non-`401`/non-`403`/non-`429` errors into generic `502 PROVIDER_FAILURE` without recording the upstream status code, the 3 `502` responses on `gemini-3.1-flash-lite` could represent either upstream `500 INTERNAL` or a `400` structured-schema constraint error.

---

## J. Governance Declaration

All established `DEC-TR-01` governance invariants remain **strictly unchanged and enforced**:

- `M00`: **NOT ACCEPTED**
- `Gate Auth-2 / Auth-3 / Auth-4`: **CLOSED**
- `DEC-13 Stage 2`: **CLOSED**
- `P1-3`: **NOT AUTHORIZED**
- `M02`: **BLOCKED ON GATE AUTH-2**
- `AC-09`: **PENDING**
- `isProductionReady`: **`false`**
- `isCertified`: **`false`**
- `externalCadInteroperabilityVerified`: **`false`**
- `cutOffsetSynthesizedInTs`: **`false`**
- Payload v2 / v3: **FROZEN**
- Three independent authoring history stacks: **PRESERVED**
- `OPP-2A`: **UNTOUCHED**
- `WP-D`: **NOT AUTHORIZED / NOT PREPARED / NOT STARTED**
- `M04b`: **BLOCKED**
- Protected paths: **`200/200` verified intact (`0` violations)**; baseline ledger SHA-256 unchanged (`71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45`).

---

## K. Next-Step Recommendation

Without implementing or authorizing any code changes, the recommended next step for Project Owner decision is:

1. **Verify external Gemini API project/key `generateContent` availability & quota** (outside the codebase, in Google AI Studio / Cloud project status) to confirm why `models.get` returns `200` while `generateContent` returns `503 UNAVAILABLE` on both `gemini-4-hydrogen` and `gemini-3.1-flash-lite`.
2. **Optionally authorize a narrow diagnostic increment (`TR-01-INC-03-DIAG-01`)** limited strictly to `server/provider/gemini-provider.ts` to record sanitized upstream HTTP status codes / API error statuses (e.g., distinguishing `400 INVALID_ARGUMENT` schema complexity limits from `500`/`503` outages) and, if `400` schema complexity or `ThinkingLevel.HIGH` latency is confirmed, evaluate an authorized schema/thinking-level adjustment.
3. **Re-run `npx tsx scripts/tr01-inc03-lq01-qualify.ts live` and `security --run-live-injection`** against the already-prepared 6-image benchmark manifest once upstream `generateContent` returns `HTTP 200`, keeping `M04b` strictly **BLOCKED** until live multimodal qualification achieves `QUALIFIED` or `QUALIFIED WITH LIMITATION`.
