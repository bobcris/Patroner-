# PATRONER — TR-01-INC-03-LQ-02

## Gemini Provider Failure Diagnostics & External API Qualification Report

- **Program:** `DEC-TR-01` (Workstream W3 — Multimodal Fashion Vision)
- **Task:** `TR-01-INC-03-LQ-02`
- **Classification:** Diagnostics and Qualification Only — No Product Scope Expansion
- **Execution Mode:** Option A — Workspace-Native (`/app/applet`; no local `.git` metadata; no Git branch, commit, push, merge, or Git rollback claims)
- **Executed At (UTC):** `2026-12-01T19:02:54Z – 2026-12-01T19:13:20Z`
- **Historical Verified Baseline:** `ec5ff977be16262d91861364c35216da4505992e`
- **Production Defaults Preserved:** `GEMINI_MODEL=gemini-4-hydrogen`, `AI_PROVIDER_TIMEOUT_MS=25000` (unchanged)

---

## A. Executive Verdict

**VERDICT: `EXTERNAL BLOCKER CONFIRMED` (Root Cause Identified with Full Upstream Evidence)**

The diagnostic investigation recovered the exact upstream Google Gemini API responses and definitively established **why `ai.models.get` (`GET /api/v1/capabilities?probe=true`) succeeds while `generateContent` fails**:

1. **`models.get` and `models.list` hit the read-only Gemini Developer API metadata catalog** (`https://generativelanguage.googleapis.com/v1beta/models/...`), which succeeds cleanly (`HTTP 200 OK`) for both `gemini-4-hydrogen` (`1,076 ms`) and `gemini-3.1-flash-lite` (`76 ms`), confirming valid server-injected credentials, enabled API access, active model identifiers, and zero authentication/permission/billing restrictions.
2. **Live `generateContent` fails upstream with `HTTP 503` / Google API status `"UNAVAILABLE"`** and exact upstream payload message:
   > `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."`
   - Zero `error.details`, zero `ErrorInfo`, zero `QuotaFailure`, zero `RetryInfo`, zero `401`/`403`/`429`/`400`/`404` errors.
3. **Every local/client/project hypothesis was ruled out by live controlled stages:**
   - **Authentication (`401`), Permission (`403`), Billing (`BILLING_DISABLED`), Quota (`429 RESOURCE_EXHAUSTED`), Invalid Parameters/Schema (`400 INVALID_ARGUMENT`), and Model/Endpoint Mismatch (`404 NOT_FOUND`):** All **RULED OUT**.
   - **Application request shape & custom `User-Agent` header:** **RULED OUT**. On `gemini-4-hydrogen`, even a bare `"Reply with OK."` prompt with zero schema and no custom `User-Agent` returned `503 UNAVAILABLE` (`high demand`). On `gemini-3.1-flash-lite`, intermittent capacity allowed both a minimal text prompt (`"OK."`, `703 ms`) **and** Patroner's full unmodified `POST /api/v1/ai/concept` structured-JSON endpoint (`HTTP 200 OK`, `operationOutcome: "successful-ai-result"`, `req_f669e8791e7fd157`) to succeed—though at severely degraded latency (`14,634 ms`), followed by a `25,003 ms` `local_timeout` (`HTTP 504`) on a `64×64` PNG `POST /api/v1/ai/vision` request (`req_45dd17bc963cf7f8`).
4. **Application-side diagnostic blind spot remediated (minimal, safe, non-breaking):**
   - Previously, `classifyProviderError` discarded upstream HTTP status codes, Google API `error.status`, and `error.details`, and collapsed upstream `500 INTERNAL` / `400 INVALID_ARGUMENT` / unrecognized errors into generic `HTTP 502 PROVIDER_FAILURE` without structured logging (explaining why `LQ-01` reported three opaque `502` responses on `gemini-3.1-flash-lite`).
   - `server/provider/gemini-provider.ts` now extracts a strictly allowlisted, secret-redacted `ProviderUpstreamDiagnostics` object across 14 granular categories and emits sanitized server-side JSON diagnostics while keeping browser-facing `ApiErrorEnvelope` responses completely free of raw upstream payloads or secrets.

---

## B. Baseline & Protected-Path Integrity (Phase A & Phase H)

| Control | Result | Verified Evidence |
| --- | --- | --- |
| Persistent Baseline Ledger (`scripts/tr01-baseline-ledger-ec5ff977.json`) | **INTACT** | SHA-256: `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45` |
| Protected-Path Verifier (`--self-test`) | **PASS (`3/3`)** | `clean-fixture-pass`, `tampered-protected-file-detected`, `silently-regenerated-ledger-rejected` |
| Protected-Path Verifier (Workspace Audit) | **PASS (`200/200`, `0` violations)** | `sourceRemoteCommitSha: ec5ff977be16262d91861364c35216da4505992e` |
| Outer Integrity Hashes | **INTACT** | `m00ProtectedOuterSha256: f6715ac71be0eb161ab79f616533d2f020462857dd4569d168e2e57fefd310c3` |
| Temporary `.env` Cleanup | **VERIFIED** | `DOTENV_EXISTS: false`; production defaults restored on live port `3000` |
| Protected / Untouched Server Files | **UNCHANGED** | `server.ts`, `server/ai-gateway.ts`, `server/security.ts`, `package.json`, `bun.lock` byte-identical to pre-task hashes |

---

## C. Exact Upstream Failure Evidence Recovered (Phases C, D, E)

Captured sequentially inside the live dev server process (using the runtime-injected `GEMINI_API_KEY`, zero retries, bounded timeouts, strictly sanitized output stored locally in `.aistudio/tr01-control/lq02-live-probe.json` and `.aistudio/tr01-control/lq02-diag.jsonl`):

| Timestamp (UTC) | Model | Operation / Stage | HTTP / Upstream Status | Google API Status | Category | Latency (ms) | Sanitized Upstream Summary |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| `2026-12-01T19:02:56Z` | `gemini-4-hydrogen` | Stage 1: `models.get` | `200 OK` | N/A | Success | `1,076` | `models/gemini-4-hydrogen` (`version: 3.0`, `generateContent` supported) |
| `2026-12-01T19:02:56Z` | `gemini-4-hydrogen` | Stage 2: Minimal text `"Reply with OK."` (SDK w/ UA) | `503` | `UNAVAILABLE` | `service_outage` | `704` | `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` |
| `2026-12-01T19:02:58Z` | `gemini-4-hydrogen` | Stage 2b: Minimal text `"Reply with OK."` (plain SDK) | `503` | `UNAVAILABLE` | `service_outage` | `1,647` | `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` |
| `2026-12-01T19:03:51Z` | `gemini-4-hydrogen` | Live `POST /api/v1/ai/concept` (`req_d24bc183b9d2349c`) | `503` | `UNAVAILABLE` | `service_outage` | `4,413` | `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` |
| `2026-12-01T19:02:58Z` | `gemini-3.1-flash-lite` | Stage 1: `models.get` | `200 OK` | N/A | Success | `76` | `models/gemini-3.1-flash-lite` (`version: 3.1-flash-lite-05-2026`, `generateContent` supported) |
| `2026-12-01T19:02:59Z` | `gemini-3.1-flash-lite` | Stage 2: Minimal text `"Reply with OK."` (SDK w/ UA) | `503` | `UNAVAILABLE` | `service_outage` | `1,147` | `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` |
| `2026-12-01T19:03:00Z` | `gemini-3.1-flash-lite` | Stage 2b: Minimal text `"Reply with OK."` (plain SDK) | `200 OK` | N/A | Success | `703` | Response snippet: `"OK."` |
| `2026-12-01T19:03:00Z` | `gemini-3.1-flash-lite` | Stage 3: Minimal structured JSON (2-field schema) | `503` | `UNAVAILABLE` | `service_outage` | `405` | `"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."` |
| `2026-12-01T19:04:58Z` | `gemini-3.1-flash-lite` | Live `POST /api/v1/ai/concept` (`req_f669e8791e7fd157`) | `200 OK` | N/A | Success | `14,634` | `operationOutcome: "successful-ai-result"` (full `CONCEPT_RESPONSE_SCHEMA` + `User-Agent: aistudio-build`) |
| `2026-12-01T19:06:10Z` | `gemini-3.1-flash-lite` | Live `POST /api/v1/ai/vision` (`req_45dd17bc963cf7f8`, `64×64` PNG) | `504` (local) | `null` | `local_timeout` | `25,003` | `"AI provider timed out after 25000ms."` (`vision.availabilityStatus` -> `TEMPORARILY_UNAVAILABLE`) |

*SDK Error Structure Verification (`@google/genai@2.32.0`):* `ApiError` exposes `status` (exact HTTP code) and JSON `message` (`error.code`, `error.status`, `error.message`, `error.details`). None of the live `503 UNAVAILABLE` responses included `error.details`, `ErrorInfo`, `QuotaFailure`, `RetryInfo`, or a correlation ID; `@google/genai@2.32.0` does not attach HTTP response headers to `ApiError`.

---

## D. Non-Sensitive API Project, Credential & Endpoint Diagnostics

| Runtime Diagnostic Field | Observed Value (Non-Secret) | Interpretation |
| --- | --- | --- |
| Installed SDK | `@google/genai@2.32.0` | Current (`>= 2.29.1` minimum); Gemini 4 / 3.1 compatible |
| Runtime Node.js | `v22.23.5` | Standard LTS runtime |
| `GEMINI_API_KEY` Configured | `true` (length `53`, runtime-injected only; never logged) | Valid credential accepted by `models.get`, `models.list`, and `generateContent` |
| `GOOGLE_API_KEY` Configured | `false` | No conflicting duplicate key |
| `GOOGLE_GEMINI_BASE_URL` Override | `false` (`null`) | No custom proxy override |
| `GOOGLE_VERTEX_BASE_URL` / `GOOGLE_GENAI_USE_VERTEXAI` | `false` / `false` | Gemini Developer API (not Vertex AI) |
| Active SDK Endpoint (`apiClient.getBaseUrl()`) | `https://generativelanguage.googleapis.com/` | Canonical Google Gemini Developer API endpoint |
| Active SDK API Version (`apiClient.getApiVersion()`) | `v1beta` | Canonical SDK default |
| `models.list({ pageSize: 20 })` | `200 OK` (`69 ms`, `20` models returned) | Credential & project can enumerate active catalog including `gemini-3.1-flash-lite` |
| Production Defaults (`GEMINI_MODEL` / `AI_PROVIDER_TIMEOUT_MS`) | `gemini-4-hydrogen` / `25000 ms` | Verified active and unchanged |

---

## E. Model Comparison Table (Metadata vs. Text vs. Structured JSON vs. Multimodal)

| Stage / Dimension | `gemini-4-hydrogen` (Default) | `gemini-3.1-flash-lite` (Candidate) |
| --- | --- | --- |
| **Stage 1: `models.get` Metadata** | **PASS (`200 OK`, `1,076 ms`)** — `version: "3.0"`, `1M/64K` tokens, `thinking: true`, `generateContent` listed | **PASS (`200 OK`, `76 ms`)** — `version: "3.1-flash-lite-05-2026"`, `1M/64K` tokens, `thinking: true`, `generateContent` listed |
| **Stage 2: Minimal Text (`"Reply with OK."`)** | **FAIL (`0/2`)** — `503 UNAVAILABLE` (`high demand`) on both UA (`704 ms`) and plain (`1,647 ms`) clients | **INTERMITTENT (`1/2`)** — `503 UNAVAILABLE` (`1,147 ms`), then **`200 OK` (`"OK."`, `703 ms`)** |
| **Stage 3: Structured JSON (`responseSchema`)** | **FAIL (`0/1`)** — Live `POST /api/v1/ai/concept` returned `503 UNAVAILABLE` (`4,413 ms`); minimal stage skipped per Phase D gate | **INTERMITTENT (`1/2`)** — Minimal 2-field JSON hit `503 UNAVAILABLE` (`405 ms`); live `POST /api/v1/ai/concept` **SUCCEEDED (`200 OK`, `14,634 ms`)** |
| **Stage 4: Minimal Multimodal Vision** | **SKIPPED** (Stage 2/3 failed; `0/8` in `LQ-01`) | **FAIL (`0/1`)** — `64×64` PNG live `POST /api/v1/ai/vision` hit **`504 local_timeout` (`25,003 ms`)** |
| **Observed Root Behavior** | Sustained upstream `503 UNAVAILABLE` high-demand load shedding | Severe intermittent `503 UNAVAILABLE` load shedding + extreme queuing latency (`14.6 s` text, `>25 s` tiny image) |

---

## F. Exact File Inventory with Pre/Post SHA-256 Hashes

| Path | Action | Pre-Task SHA-256 | Post-Task SHA-256 | Purpose |
| --- | --- | --- | --- | --- |
| `server/provider/gemini-provider.ts` | Modified | `49abd8b45b2ab399cca46180e93c5b7bd144604a9b395d03b4e162ab1db2a907` | `54aa25c90e1c2b4f7cbab9f60d605e777fa15a9b38b28ee9dff74279cbf1f650` | Added 14-category `ProviderDiagnosticCategory`, `ProviderUpstreamDiagnostics`, JSON Google error parser, `429`-before-billing ordering fix, and strictly allowlisted secret-redacted diagnostic logging (`emitSanitizedProviderDiagnostic`). Preserved all production defaults and public HTTP contracts. |
| `server/__tests__/provider-diagnostics.test.ts` | Created | *(new file)* | `74ad822061758c555b96345d85fd8ac34c8a348e81f610c4c2a8e30fe5b9a45e` | Focused `node:test` unit + live-router isolation suite covering all failure categories, `RetryInfo`/`QuotaFailure` extraction, secret redaction, unconfined-path rejection, and zero leakage to browser responses. |
| `docs/TR-01-INC-03-LQ-02-DIAGNOSTIC-REPORT.md` | Created | *(new file)* | *(this report)* | Complete Section 13 diagnostic & qualification report. |
| `server/ai-gateway.ts` | Unchanged | `2f62dbfa8def2e5712af0351421c70e8b9901f5b2caeb47bf6de2edf4fce4a4f` | `2f62dbfa8def2e5712af0351421c70e8b9901f5b2caeb47bf6de2edf4fce4a4f` | Verified untouched. |
| `server/security.ts` | Unchanged | `5ccf358c140676d08576cd01a424d720c19173dceb46e4865719059704afe0a0` | `5ccf358c140676d08576cd01a424d720c19173dceb46e4865719059704afe0a0` | Verified untouched. |
| `server.ts` | Unchanged | `cc4bf83e4bfae35e3b498749cc1d1147c7b862e8019067635a2e9fbc2f472a4b` | `cc4bf83e4bfae35e3b498749cc1d1147c7b862e8019067635a2e9fbc2f472a4b` | Verified untouched. |

*Note:* Temporary diagnostic `.env` was deleted immediately after Phase D/E/F capture (`DOTENV_EXISTS: false`). Temporary one-shot live probe code was completely removed from `server/provider/gemini-provider.ts` prior to final build and tests.

---

## G. Security & Secret Redaction Assessment

- **Zero secret exposure:** `GEMINI_API_KEY` was never printed, logged, serialized, or returned in any response or diagnostic artifact. `sanitizeDiagnosticMessage` strips known secrets, `AIza...` tokens, `Bearer ...` headers, and `key=...` query parameters, truncates to `240` characters, and enforces single-line output.
- **Strict allowlist logging:** `emitSanitizedProviderDiagnostic` logs only explicitly allowlisted non-secret diagnostic keys (`provider`, `model`, `operation`, `category`, `upstreamHttpStatus`, `googleApiStatus`, `providerErrorCode`, `providerReason`, `sanitizedSummary`, `correlationId`, `retryAfterSeconds`, `networkErrorCode`, `elapsedMs`). Prompts, uploaded images, request headers, and raw stack traces are never logged.
- **Confined optional log path:** `PATRONER_DIAGNOSTIC_LOG_FILE` strictly rejects any path resolving outside `<cwd>/.aistudio/tr01-control/` (verified by unit test).
- **Browser client isolation:** Verified both live (`POST /api/v1/ai/concept` -> `HTTP 503` generic envelope) and via automated gateway test that raw upstream provider messages, `diagnostics`, and `sanitizedSummary` are **never** returned to browser clients.

---

## H. Build, Type-Check, Test & Live Runtime Verification (Phase H)

| Verification Gate | Result | Details |
| --- | --- | --- |
| TypeScript (`npm run lint` / `tsc --noEmit`) | **PASS** | `0` errors |
| Production Bundle (`npm run build` / `vite build`) | **PASS** | Clean build; zero server dependency or secret leakage in `dist/assets/*.js` |
| Focused Server Suites (`ai-gateway`, `provider-diagnostics`, `vision-gateway`) | **PASS (`21/21`)** | `0` failed, `0` skipped |
| Full Regression Suite (`npm test`) | **PASS (`1,103/1,103`)** | `194` suites, `0` failed, `0` skipped |
| Protected-Path Audit (`verify-tr01-protected-paths.mjs`) | **PASS (`200/200`)** | Self-test `3/3` PASS; workspace `0` violations |
| Live Dev Server (`http://127.0.0.1:3000`) | **PASS** | `GET /api/v1/capabilities` returns `configured: true`, `CONFIGURED_UNAVAILABLE`, `vision: CONFIGURED_UNVERIFIED`, `activeModel: "gemini-4-hydrogen"`; `GET /api/v1/does-not-exist` returns `404 application/json` |

---

## I. Separated Remediation Steps

### I.1 Application-Side Remediation (Completed in This Task)
- **Completed:** Upgraded `classifyProviderError` in `server/provider/gemini-provider.ts` to capture exact upstream HTTP status, Google API status, `ErrorInfo`/`QuotaFailure`/`RetryInfo` details, network error codes, and `local_timeout` vs `upstream_timeout`, with secret-redacted allowlisted server-side logging and full unit test coverage (`server/__tests__/provider-diagnostics.test.ts`).
- **Not changed (per directive):** Production model default (`gemini-4-hydrogen`), default timeout (`25,000 ms`), image validation limits, and upload caps remain strictly unchanged.

### I.2 External / Owner Console Actions (Required Outside Workspace)
1. **Monitor Google Gemini API capacity / incident status:** The live failures are upstream `HTTP 503 UNAVAILABLE` (`"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."`) on `https://generativelanguage.googleapis.com/v1beta`. No code change can bypass upstream capacity shedding.
2. **Verify API tier & provisioning in Google AI Studio / Cloud Console (Owner Action):** Confirm whether the runtime-injected `GEMINI_API_KEY` is bound to a free/shared tier subject to high-demand load shedding on `gemini-4-hydrogen` / `gemini-3.1-flash-lite`, or whether migrating to a paid Gemini Developer API tier / provisioned throughput project is desired before re-running `TR-01-INC-03-LQ-01`.
3. **Optional future qualification decision (requires explicit owner authorization):** Once upstream capacity stabilizes (or billing tier is upgraded), re-run `TR-01-INC-03-LQ-01` across the 6-image benchmark set; if `gemini-4-hydrogen` thinking latency still exceeds `25 s` on complex vision schemas even without `503` shedding, consider an owner-authorized evaluation of `thinkingConfig.thinkingLevel` or a candidate model switch in a separate controlled increment.

---

## J. Governance Declaration

All governance invariants remain strictly preserved and unchanged:
- `M00`: **NOT ACCEPTED** (`m00Status: "NOT_ACCEPTED"`)
- `Gate Auth-2` / `Gate Auth-3` / `Gate Auth-4`: **CLOSED**
- `DEC-13 Stage 2`: **CLOSED**
- `P1-3`: **NOT AUTHORIZED**
- `M02`: **BLOCKED ON GATE AUTH-2**
- `AC-09`: **PENDING**
- `isProductionReady`: **`false`**
- `isCertified`: **`false`**
- `externalCadInteroperabilityVerified`: **`false`**
- `cutOffsetSynthesizedInTs`: **`false`**
- Payload v2/v3: **FROZEN**
- Three independent authoring history stacks: **PRESERVED**
- `OPP-2A`: **UNTOUCHED**
- `WP-D`: **NOT AUTHORIZED**
- `M04b`: **BLOCKED** (requires live M04a multimodal vision qualification first)

---

## K. Next-Step Recommendation

1. **Keep `M04b` BLOCKED** until upstream Google Gemini `503 UNAVAILABLE` high-demand congestion clears (or the owner verifies/upgrades the API project tier) and a fresh live `TR-01-INC-03-LQ-01` multimodal benchmark achieves reproducible `HTTP 200` schema-valid responses.
2. **Do not switch the production default model yet:** Neither `gemini-4-hydrogen` (`0/3` `generateContent`, all `503 UNAVAILABLE`) nor `gemini-3.1-flash-lite` (`2/5` `generateContent` text/concept succeeded at degraded latency `14.6 s`, `0/1` vision timed out at `25 s`) is currently meeting live multimodal SLA under the observed upstream congestion window.
3. When re-running live qualification later, Patroner's new `emitSanitizedProviderDiagnostic` records will immediately distinguish capacity shedding (`service_outage`), quota (`quota_exhaustion`), schema rejection (`invalid_request`), and timeout (`local_timeout` vs `upstream_timeout`) without requiring further instrumentation.
