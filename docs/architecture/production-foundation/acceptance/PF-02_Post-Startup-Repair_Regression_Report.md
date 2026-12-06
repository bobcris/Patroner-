# PF-02 POST-STARTUP-REPAIR REGRESSION QUALIFICATION REPORT

- **Document ID:** `PF-02-REG-01`
- **Program:** Patroner — Dataset Atelier Production Foundation (Formal Verification Gate Before PF-03)
- **Canonical Baseline:** `docs/architecture/production-foundation/acceptance/PF-02_Post_Implementation_Integrity_Audit.md` (`ACCEPTED WITH MINOR OBSERVATIONS`, SHA-256 `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390`)
- **Verification Date (UTC):** `2026-12-06` (`08:37` – `08:47 UTC`)
- **Execution Mode:** `READ-ONLY INSPECTION + TEST EXECUTION`
- **Implementation Authorization:** `NOT GRANTED` (0 application source files, migrations, RLS policies, or governance states modified)
- **PF-03 Authorization:** `NOT GRANTED` (Hard stop enforced)

---

## 1. Executive Verdict

> **FORMAL QUALIFICATION VERDICT: `INCOMPLETE`**

### Verdict Summary

- **Startup-Race Repair & Non-PostgreSQL Regression Surface: `VERIFIED` (Zero Regressions Found)**
  - Code inspection of `server.ts`, HTTP port-binding measurements (`8–22 ms` across 3 start/stop cycles), `EADDRINUSE` port-collision handling, deferred Vite warmup, process-only `/healthz` semantics, live Chromium browser rendering on `/` and `/admin`, live authentication/CSRF/Origin/RBAC/Dataset Atelier/session-revocation flows, `bun run lint` (`0` errors), `bun run build` (`0` errors), `verify-tr01-protected-paths.mjs` (`200/200`, `0` violations), PF-02 audit SHA-256 verification, all **16** immutable governance invariants, and all **1,156** executable non-PostgreSQL automated tests across **81** test files are **`VERIFIED`** with zero material regressions.
- **Blocking Preconditions Preventing `PASS` Classification: `BLOCKED`**
  1. **Local PostgreSQL 16.16 Binaries Unavailable (`BLOCKED`):** Container refresh (`2026-12-06 06:57 UTC`) cleared the ephemeral `/usr/lib/postgresql/16/bin` packages installed during the earlier PF-02 audit (matching `OBS-06` in `PF-02_Post_Implementation_Integrity_Audit.md`). Both real PostgreSQL 16.16 test suites (`server/__tests__/postgres-rls-isolation.test.ts`, 9 tests; `server/__tests__/multi-tenant-api.test.ts`, 7 tests; **16 tests total**) exited in `before()` with `Error: PostgreSQL 16 binaries not found at /usr/lib/postgresql/16/bin.` and were cancelled (`bun run test` exit code `1`: `1,156 pass`, `0 fail`, `16 cancelled`, `0 skipped`). Per Section 4 and Section 8, no mocks were substituted and no database packages or external infrastructure were installed or provisioned under this read-only verification mandate.
  2. **Git Metadata Absent in Container (`BLOCKED` / `NOT APPLICABLE` to Container Image):** `/app/applet` has no `.git` directory (`git rev-parse` and `git status` exit `128`). Lineage is anchored instead by the verified TR-01 baseline ledger (`scripts/tr01-baseline-ledger-ec5ff977.json`).

Under Section 10 (*"`INCOMPLETE`: Required checks could not be executed or evidence is insufficient"*), this gate **cannot** be marked `PASS` or `PASS WITH OBSERVATIONS` until PostgreSQL 16.16 integration tests are re-executed against real PostgreSQL 16.16.

---

## 2. Verification Date and Environment

| Environment Property | Verified Value | Status |
| :--- | :--- | :---: |
| **Verification Timestamp (UTC)** | `2026-12-06 08:37` – `08:47 UTC` | `VERIFIED` |
| **Workspace Path** | `/app/applet` (readable and accessible) | `VERIFIED` |
| **Runtime / Tooling** | Node.js `v22.23.5`, Bun `1.4.5`, Vite `8.3.8`, TypeScript (`tsc --noEmit`), Playwright CLI (`playwright-cli`, headless Chromium) | `VERIFIED` |
| **Lockfile State** | `bun.lock` present (`79,014` bytes); `package-lock.json` absent | `VERIFIED` |
| **Dev Server Runtime Configuration** | `NODE_ENV=development`, `DISABLE_HMR=true`, `PATRONER_EMBEDDED_PREVIEW_MODE=true`, `PATRONER_AUTH_ENCRYPTION_KEY` present (`len=64`, value redacted), `PATRONER_DATABASE_URL` unset (local dev file adapter active), `PATRONER_MIGRATOR_DATABASE_URL` unset | `VERIFIED` |
| **Local PostgreSQL 16.16 Binaries** | `/usr/lib/postgresql/16/bin/postgres` and `/usr/lib/postgresql/16/bin/initdb`: **No such file or directory** | `BLOCKED` |
| **External Cloud Provisioning** | Zero external databases, storage buckets, credentials, or secrets created or connected | `VERIFIED` |

---

## 3. Repository Branch, Commit and Working-Tree State

| Check | Exact Command & Observed Output | Status |
| :--- | :--- | :---: |
| **Current Git Branch** | `git rev-parse --abbrev-ref HEAD` → `fatal: not a git repository (or any of the parent directories): .git` (exit `128`) | `BLOCKED` |
| **Current HEAD Commit** | `git rev-parse HEAD` → `fatal: not a git repository (or any of the parent directories): .git` (exit `128`) | `BLOCKED` |
| **Working-Tree Status** | `git status --short` → `fatal: not a git repository (or any of the parent directories): .git` (exit `128`) | `BLOCKED` |
| **TR-01 Ledger Provenance Anchor** | `scripts/tr01-baseline-ledger-ec5ff977.json` → `sourceRemoteCommitSha: ec5ff977be16262d91861364c35216da4505992e`, `ledgerSha256: 71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45`, `checkedFiles: 200`, `violations: []` | `VERIFIED` |
| **Identifiable Startup-Repair Scope** | Single file timestamped `Dec 6 07:02 UTC`: `server.ts` (`407` lines, `13,494` bytes) — added `warmupVite?: () => void` on `PatronerServerHandle` (`line 62`), mounted `GET /healthz` (`lines 159–161`), moved `ensureViteReady()` invocation from pre-bind `createServerApp` into post-bind `setImmediate(() => handle.warmupVite?.())` (`lines 233–235`, `321–323`). | `VERIFIED` |
| **PF-02 Audit SHA-256 Match** | `sha256sum docs/architecture/production-foundation/acceptance/PF-02_Post_Implementation_Integrity_Audit.md` → `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390` (exact match to reported SHA-256). | `VERIFIED` |
| **Local Data Observation** | `.patroner-local-data/auth/identity-store.json` (`1,058` bytes, SHA-256 `5edc7a2680fcfc82a10665d880358797d9615b1f30ba08f21f27bfb18c41a43f`) was auto-initialized with the empty default shell (`bootstrapRequired: true`, 0 users) by `LocalDevFileIdentityRepository` on the live port-3000 server read probes. Zero dataset files or blobs exist under `.patroner-local-data/dataset-atelier/`. | `VERIFIED` |

---

## 4. Startup-Race Repair Code Inspection (`server.ts`)

Direct line-by-line inspection of `/server.ts` (`407` lines):

| # | Inspection Area | Verified Code Location & Behavior | Status |
| :---: | :--- | :--- | :---: |
| 1 | **HTTP Server Construction & Startup Sequence** | `startServer` (`lines 297–341`) constructs `http.createServer()` (`line 302`), awaits `createServerApp({ ...options, httpServer: server })` (`lines 303–306`), binds `server.on('request', handle.app)` (`line 307`), awaits `server.listen(port, host)` (`lines 309–319`), and only afterward schedules `setImmediate(() => handle.warmupVite?.())` (`lines 321–323`). | `VERIFIED` |
| 2 | **Port Binding & Error Handling** | `server.once('error', onError)` (`lines 310–311`) rejects `startServer` immediately on bind error (e.g., `EADDRINUSE`); entrypoint `.catch()` (`lines 402–405`) logs the error to `stderr` and exits with code `1`. Post-listen errors log to `stderr` (`lines 314–316`). | `VERIFIED` |
| 3 | **Deferred Vite Initialization** | When `mode === 'development'` and `options.deferViteStartup === true` (`lines 197–240`), `createServerApp` does NOT await or start `initVite()`. `warmupVite` is invoked post-bind via `setImmediate` (`line 322`), and non-API requests await `ensureViteReady()` (`lines 236–240`). | `VERIFIED` |
| 4 | **Vite Warmup Failure Propagation** | Inside `ensureViteReady()` (`lines 222–228`), any `initVite()` failure resets `viteReadyPromise = null`, writes the full stack trace to `process.stderr` (`lines 224–226`), and rethrows `err`. During background warmup (`line 234`), `.catch(() => {})` prevents an unhandled promise rejection crash while preserving `stderr` logging; subsequent non-API HTTP requests re-invoke `ensureViteReady()` and forward any failure via Express `next(err)` (`line 239`). *(See `REG-OBS-01` in Section 16.)* | `VERIFIED` |
| 5 | **`/healthz` Implementation** | `app.get('/healthz', (_req, res) => { res.status(200).json({ ok: true, service: 'patroner-server', mode }); })` (`lines 159–161`). Pure synchronous JSON response; touches no DB, auth repository, or filesystem state. | `VERIFIED` |
| 6 | **API Middleware Ordering** | Exact middleware order (`lines 153–244`): `app.disable('x-powered-by')` → `trust proxy: 1` → `applySecurityHeaders` → `GET /healthz` → `app.use('/api', createSessionResolverMiddleware(authConfig))` → `/api/v1/auth` → `/api/v1/platform` → `/api/v1/admin` → `/api/v1/dataset-atelier` → `/api` AI Gateway (includes JSON 404 catch-all for unknown `/api/*`) → Vite/static SPA fallback. | `VERIFIED` |
| 7 | **Auth, CSRF, Origin & RBAC Middleware** | Pre-mount fail-closed guards `assertAppRoleLeastPrivilege(activePool)` (`line 122`) and `assertIdentityAdapterSafeForMode(...)` (`lines 147–151`) execute before Express starts. All `/api/*` routes remain behind `createSessionResolverMiddleware`, router-level CSRF/Origin checks, `requireAuth`, `requireActiveOrganization`, and `requirePermission`. Zero bypasses introduced. | `VERIFIED` |
| 8 | **Graceful Shutdown** | `SIGTERM` / `SIGINT` (`lines 388–400`) invoke idempotent `shutdown()`, set an unref'd `3000 ms` force-exit timer, call `server.close()` + `closeIdleConnections()` + `closeAllConnections()` (`lines 333–337`), await `viteReadyPromise` / `viteClose` (`lines 278–287`), and close `ownedPool` (`lines 289–291`). | `VERIFIED` |
| 9 | **Repeated Startup & Restart Behavior** | Tested across 3 consecutive isolated `startServer(0, { mode: 'development', deferViteStartup: true })` → `/healthz` → `close()` cycles (`Section 5`). All 3 cycles bound, answered `200 OK`, and shut down cleanly with zero leaked listeners or unhandled rejections. | `VERIFIED` |

### Required Safety Properties Checklist

| Safety Property | Verification Status |
| :--- | :---: |
| HTTP binding does not depend on Vite cold-start completion | `VERIFIED` |
| Deferred Vite initialization failures remain observable (`stderr` + Express `next(err)`) | `VERIFIED` |
| Errors are not silently swallowed (background catch prevents unhandled rejection crash only after `ensureViteReady` writes full error to `stderr` and clears cached promise) | `VERIFIED` *(see `REG-OBS-01`)* |
| `/healthz` reports process-level health only | `VERIFIED` |
| `/healthz` does not imply PostgreSQL, authentication, Dataset Atelier, or production readiness | `VERIFIED` |
| Health checks do not mutate application state | `VERIFIED` |
| No security middleware bypassed | `VERIFIED` |
| No fallback to weaker authentication or storage adapters introduced | `VERIFIED` |
| No false-positive readiness response conceals a failed critical subsystem | `VERIFIED` |

---

## 5. HTTP Server Binding Evidence

| Test Case | Port | Bind Latency | `/healthz` Status & Latency | Shutdown Latency | Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Live Dev Server (`npm run dev --port 3000 --host 0.0.0.0`)** | `3000` (`0.0.0.0`) | Already listening (`PID 523` / restarted via control plane) | `HTTP 200` (`2.4 ms`) | Managed by dev server supervisor | `VERIFIED` |
| **Isolated Cycle 1 (`mode: 'development', deferViteStartup: true`)** | `41606` (`127.0.0.1`) | `22 ms` | `HTTP 200` (`772 ms`, concurrent with initial cold `import('vite')`) | `628 ms` | `VERIFIED` |
| **Isolated Cycle 2 (`mode: 'development', deferViteStartup: true`)** | `27359` (`127.0.0.1`) | `10 ms` | `HTTP 200` (`21 ms`) | `164 ms` | `VERIFIED` |
| **Isolated Cycle 3 (`mode: 'development', deferViteStartup: true`)** | `55396` (`127.0.0.1`) | `8 ms` | `HTTP 200` (`18 ms`) | `119 ms` | `VERIFIED` |
| **Port Collision Test (duplicate bind on `127.0.0.1:41606`)** | `41606` | Rejected immediately | `EADDRINUSE: listen EADDRINUSE: address already in use 127.0.0.1:41606` | Clean rejection, zero crash of primary server | `VERIFIED` |

---

## 6. Deferred Vite Initialization Evidence

- **Binding Decoupled from Vite Cold-Start (`VERIFIED`):** Across all 3 isolated `mode: 'development', deferViteStartup: true` launches, TCP port binding completed in `8–22 ms`, while Vite initialized asynchronously via `setImmediate(() => handle.warmupVite?.())`.
- **Non-API SPA Serving After Deferred Warmup (`VERIFIED`):** `GET /` on isolated Cycle 1 returned `HTTP 200` with `<div id="root"></div>`, and live `http://localhost:3000/` + `http://localhost:3000/admin` rendered the full React 19 application in headless Chromium.
- **Concurrent Cache Observation (`REG-OBS-04`, Non-Blocking):** Running a second concurrent `mode: 'development'` Vite instance against the same working directory simultaneously mutates `node_modules/.vite/deps/_metadata.json`, causing an already-running dev server to return `504 (Outdated Optimize Dep)` on lazy chunks (`@xyflow_react.js`) until the dev server is restarted. Once restarted cleanly with a single Vite server on port 3000, `/admin` loaded cleanly with zero `504` errors (`Section 8`).

---

## 7. `/healthz` Semantics and Limitations

- **Exact Live Response (`GET http://127.0.0.1:3000/healthz`):**
  ```json
  {"ok":true,"service":"patroner-server","mode":"development"}
  ```
- **Observed HTTP Status:** `200 OK` (`Content-Type: application/json; charset=utf-8`), security headers applied (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `x-powered-by` disabled).
- **Verified Semantics & Explicit Limitations:**
  - **What `/healthz` proves:** Only that the Node.js/Express HTTP process is alive and accepting requests on its bound port (**process-level liveness**).
  - **What `/healthz` does NOT claim or verify:** It does **not** check PostgreSQL connectivity or RLS status, does **not** verify authentication repository readiness, does **not** verify Dataset Atelier storage availability, does **not** verify Vite middleware completion, and does **not** claim production readiness or certification.
  - **State Immutability:** Confirmed zero state mutation (`VERIFIED`).
  - **Minor Hardening Note (`REG-OBS-02`):** Response currently omits `Cache-Control: no-store` and an explicit `probe: 'liveness'` discriminator; non-blocking and documented for future authorized refinement.

---

## 8. Endpoint and Browser Verification

### 8.1 Endpoint Verification Matrix

| Endpoint | Verification Executed | Exact Observed Response | Status |
| :--- | :--- | :--- | :---: |
| **`/`** | Live HTTP + headless Chromium (`playwright-cli`, `1440x900`) | `HTTP 200`; Title `"Patroner — AI Fashion Design & Pattern Engineering"`; rendered full Creative Studio workspace (`Patroner`, `Atelier Minimalist Wool Midi Skirt · M · Approved`, workspace tabs `Creative Studio` / `Pattern Atelier` / `3D Simulation` / `Production`, `Admin` button, tool rail, contextual inspector, bottom dock). Zero application console errors (only expected `DISABLE_HMR=true` WebSocket refusal on `ws://localhost:24678/`). | `VERIFIED` |
| **`/admin`** | Live HTTP + headless Chromium (`playwright-cli`, `1440x900`) on clean single dev server | `HTTP 200`; pathname `/admin`; rendered `Claim Initial Platform Administrator` (`Patroner Administration · PF-01 Identity`, `HttpOnly Session`, `Store: development-local-file`, `Claim Initial Platform Admin` and `Return to Workspaces` controls). Network: `GET /api/v1/capabilities => 200 OK`, `GET /api/v1/auth/bootstrap-status => 200 OK`. Zero application console errors (only expected `DISABLE_HMR=true` WebSocket refusal on `ws://localhost:24678/`). | `VERIFIED` |
| **`/healthz`** | Live port 3000 + 3 isolated server cycles | `HTTP 200` `{"ok":true,"service":"patroner-server","mode":"development"}` (process-level liveness only). | `VERIFIED` |
| **`/api/v1/auth/bootstrap-status`** | Live port 3000 | `HTTP 200` `{"ok":true,"bootstrapRequired":true,"embeddedPreviewMode":true,"identityAdapterMode":"development-local-file","controlledOrganizationSlug":"org_patroner_atelier","oidcProviderConfigured":false,"securityPosture":{"authenticationImplemented":true,"serverEnforcedRbac":true,"tenantIsolationImplemented":false,"postgresRlsActive":false,"productionReady":false,"certified":false}}` | `VERIFIED` |
| **Authentication Endpoints** (`/bootstrap`, `/login`, `/me`, `/logout`, `/admin/users`) | Isolated dev server (`deferViteStartup: true`, temp storageDir) | Bootstrap `201`; `badOrigin` POST rejected `403`; missing `X-Patroner-CSRF` POST rejected `403`; create `dataset_admin` `201`; login `200` (`HttpOnly` cookie set); `/api/v1/auth/me` continuity `200`; logout `200`; post-logout `/api/v1/auth/me` rejected `401` (session revoked). | `VERIFIED` |
| **Protected Dataset Atelier Endpoint** (`/api/v1/dataset-atelier/state`) | Live port 3000 + isolated dev server | Unauthenticated `GET` rejected `401` (`errorCode: UNAUTHENTICATED`); `platform_admin` ambient `GET` rejected `403`; authenticated `dataset_admin` `GET` succeeded `200`; post-logout `GET` with revoked cookie rejected `401`. | `VERIFIED` |

---

## 9. Full Test Command Results

| Command | Scope | Total | Passed | Failed | Cancelled | Skipped | Exit Code | Duration | Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `bun run test` | All **83** discovered test files (`196` suites under `src/` + `server/`) | `1,172` | `1,156` | `0` *(2 suite `before()` hooks errored on missing PG16 binaries)* | `16` *(the 2 PG16 suites)* | `0` | **`1`** | `226.8 s` (`225,462.5 ms` test time) | **`BLOCKED`** *(PG16 missing)* |
| `npx --yes tsx --test server/__tests__/auth-crypto-rbac.test.ts server/__tests__/auth-session-rbac-api.test.ts server/__tests__/dataset-atelier-api.test.ts` | Standalone server auth, crypto, session, RBAC & Dataset Atelier API suites (non-PG) | `9` | `9` | `0` | `0` | `0` | **`0`** | `5.0 s` (`3,363.8 ms` test time) | **`VERIFIED`** |
| `bun run lint` (`tsc --noEmit`) | Strict TypeScript compilation check | — | PASS | `0` | — | — | **`0`** | `10.9 s` (`10,903 ms`) | **`VERIFIED`** |
| `bun run build` (`vite build`) | Production client bundle (`1,897` modules) | — | PASS | `0` | — | — | **`0`** | `2.7 s` (`2,746 ms`; Vite `2.12 s`) | **`VERIFIED`** |

---

## 10. PostgreSQL 16.16 Integration-Test Results

**Overall PostgreSQL 16.16 Integration Status: `BLOCKED`**

Direct check of `/usr/lib/postgresql/16/bin/{postgres,initdb}` returned `No such file or directory`. When `bun run test` invoked both real PostgreSQL 16.16 suites, `startEphemeralPg16Cluster()` (`server/__tests__/helpers/pg-test-cluster.ts:83`) failed closed with:

```text
Error: PostgreSQL 16 binaries not found at /usr/lib/postgresql/16/bin.
```

No mocks were substituted. Every required PostgreSQL 16.16 capability below is recorded as **`BLOCKED`** for this post-repair run:

| Required PostgreSQL 16.16 Verification Capability | Test File | Status |
| :--- | :--- | :---: |
| Row-Level Security enforcement (`ENABLE` + `FORCE RLS` on all 19 tables) | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |
| Cross-tenant isolation (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) | `server/__tests__/postgres-rls-isolation.test.ts`, `multi-tenant-api.test.ts` | `BLOCKED` |
| Connection-pool reuse (`max: 1`) and `SET LOCAL` tenant-context reset | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |
| Composite foreign-key integrity (`23503`) | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |
| Tenant transaction context (`withTenantTransaction` fail-closed) | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |
| Dataset Atelier API authorization over PostgreSQL RLS | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| Authentication session lifecycle & revocation over PostgreSQL | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| CSRF enforcement over PostgreSQL-backed API | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| Origin validation over PostgreSQL-backed API | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| Reviewer identity & blind dual-review isolation over PostgreSQL | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| Three-person adjudicator SoD DB trigger (`trg_adjudications_sod`) | `server/__tests__/postgres-rls-isolation.test.ts`, `multi-tenant-api.test.ts` | `BLOCKED` |
| Single-org Platform Break-Glass MFA restrictions over PostgreSQL | `server/__tests__/multi-tenant-api.test.ts` | `BLOCKED` |
| Append-only audit integrity (`audit_events` DB grants + trigger) | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |
| Locked E2 evidence/annotation immutability DB trigger (`trg_annotations_locked_immutable`) | `server/__tests__/postgres-rls-isolation.test.ts` | `BLOCKED` |

---

## 11. Security Regression Results

| # | Security Control | Non-PG Unit / API / Live Dev Server Status | Real PostgreSQL 16.16 Re-Execution Status | Notes |
| :---: | :--- | :---: | :---: | :--- |
| 1 | Authentication (bootstrap, login, fail-closed prod guard) | `VERIFIED` | `BLOCKED` | Verified in `auth-session-rbac-api.test.ts` + isolated live dev server (`401` unauthenticated, `201` bootstrap, `200` login). |
| 2 | Password hashing (Argon2id) | `VERIFIED` | `NOT APPLICABLE` | Pure crypto unit tests in `auth-crypto-rbac.test.ts` passed. |
| 3 | Session token hashing (SHA-256 opaque cookie) | `VERIFIED` | `BLOCKED` | Verified in `auth-crypto-rbac.test.ts`, `auth-session-rbac-api.test.ts`, and live `HttpOnly` cookie check. |
| 4 | Session rotation & revocation | `VERIFIED` | `BLOCKED` | Verified live (`logout` → `200`, subsequent `/me` & `/dataset-atelier/state` → `401`) and in `auth-session-rbac-api.test.ts`. |
| 5 | TOTP MFA & recovery codes | `VERIFIED` | `BLOCKED` | Verified in `auth-crypto-rbac.test.ts` & `auth-session-rbac-api.test.ts`. |
| 6 | CSRF protection (`X-Patroner-CSRF`) | `VERIFIED` | `BLOCKED` | Negative check on isolated live dev server: missing CSRF header on `POST /api/v1/auth/logout` returned `403`. |
| 7 | Origin validation | `VERIFIED` | `BLOCKED` | Negative check on isolated live dev server: `Origin: https://evil.example` on `POST` returned `403`. |
| 8 | RBAC enforcement | `VERIFIED` | `BLOCKED` | Verified in `auth-session-rbac-api.test.ts`, `dataset-atelier-api.test.ts`, and live server (`platform_admin` ambient dataset read → `403`; `dataset_admin` → `200`). |
| 9 | Tenant isolation (API & org context) | `VERIFIED` *(API/local)* | `BLOCKED` *(PG16)* | Local/API checks passed; multi-tenant PostgreSQL end-to-end suite blocked on missing PG16 binaries. |
| 10 | PostgreSQL RLS (`ENABLE` + `FORCE RLS`) | `NOT APPLICABLE` | `BLOCKED` | Blocked on missing `/usr/lib/postgresql/16/bin`. |
| 11 | Reviewer separation (blind dual-review) | `VERIFIED` | `BLOCKED` | Verified in `dataset-atelier-api.test.ts`; PG16 re-run blocked. |
| 12 | Adjudicator separation of duties (OD-04) | `VERIFIED` *(API/domain)* | `BLOCKED` *(DB trigger)* | Domain/API SoD verified in `dataset-atelier-api.test.ts` & `dataset-atelier-domain.test.ts`; DB trigger re-run blocked. |
| 13 | Break-glass access restrictions | `VERIFIED` *(PF-01 API)* | `BLOCKED` *(PG16 multi-org)* | Verified in `auth-session-rbac-api.test.ts`; PG16 multi-org break-glass re-run blocked. |
| 14 | Audit integrity | `VERIFIED` *(API/local)* | `BLOCKED` *(PG16 append-only trigger)* | Verified in `auth-session-rbac-api.test.ts` & `dataset-atelier-api.test.ts`; PG16 trigger re-run blocked. |

---

## 12. TR-01 Protected-Path Verification

Command executed: `node scripts/verify-tr01-protected-paths.mjs` (duration `190 ms`, exit code **`0`**):

| Field | Verified Value | Status |
| :--- | :--- | :---: |
| **`ok`** | `true` | `VERIFIED` |
| **Total Paths Checked** | `200` | `VERIFIED` |
| **Violations** | `0` (`[]`) | `VERIFIED` |
| **Changed Protected Files** | `0` | `VERIFIED` |
| **`ledgerSha256`** | `71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45` | `VERIFIED` |
| **`sourceRemoteCommitSha`** | `ec5ff977be16262d91861364c35216da4505992e` | `VERIFIED` |
| **`m00ProtectedOuterSha256`** | `f6715ac71be0eb161ab79f616533d2f020462857dd4569d168e2e57fefd310c3` | `VERIFIED` |
| **`allFrozenOuterSha256`** | `66422cd93caecaf56a3674858d38ba9570feae9859e6e1f02c1dc64457025d38` | `VERIFIED` |
| **`m00InfraOuterSha256`** | `95283f0bd472b710befcf3f658bf460480327401f2e8a445086fd7ca994a2830` | `VERIFIED` |

---

## 13. Governance Invariant Verification

All **16** immutable Patroner governance invariants were re-verified directly against source (`src/features/admin/admin-registry.ts`, `server/auth/router.ts`, live `/api/v1/auth/bootstrap-status`, and `verify-tr01-protected-paths.mjs`):

| # | Governance Invariant | Verified Value / Evidence | Status |
| :---: | :--- | :--- | :---: |
| 1 | `M00: NOT ACCEPTED` | Unchanged (`bootstrap-status` / `admin-registry.ts` / TR-01 ledger) | `VERIFIED` |
| 2 | `Gate Auth-2: CLOSED` | Unchanged | `VERIFIED` |
| 3 | `Gate Auth-3: CLOSED` | Unchanged | `VERIFIED` |
| 4 | `Gate Auth-4: CLOSED` | Unchanged | `VERIFIED` |
| 5 | `DEC-13 Stage 2: CLOSED` | Unchanged | `VERIFIED` |
| 6 | `P1-3: NOT AUTHORIZED` | Zero P1-3 implementation | `VERIFIED` |
| 7 | `M02: BLOCKED ON GATE AUTH-2` | Unchanged | `VERIFIED` |
| 8 | `AC-09: PENDING` | Unchanged (`ac09-physical-validation.test.ts` passed) | `VERIFIED` |
| 9 | `WP-D: NOT AUTHORIZED, NOT PREPARED, NOT STARTED` | Zero WP-D changes | `VERIFIED` |
| 10 | `isProductionReady: false` | `src/features/admin/admin-registry.ts:428` + live `/api/v1/auth/bootstrap-status` (`productionReady: false`) | `VERIFIED` |
| 11 | `isCertified: false` | `src/features/admin/admin-registry.ts:429` + live `/api/v1/auth/bootstrap-status` (`certified: false`) | `VERIFIED` |
| 12 | `externalCadInteroperabilityVerified: false` | `src/features/admin/admin-registry.ts:432` | `VERIFIED` |
| 13 | `cutOffsetSynthesizedInTs: false` | `src/features/admin/admin-registry.ts:438` | `VERIFIED` |
| 14 | `Payload v2 and v3: FROZEN` | `verify-tr01-protected-paths.mjs` (`200/200`, `violations: []`) | `VERIFIED` |
| 15 | `Three independent authoring history stacks: PRESERVED` | Zero modifications; Studio/Pattern/Simulation stacks intact | `VERIFIED` |
| 16 | `OPP-2A: INDEPENDENT AND UNTOUCHED` | `verify-tr01-protected-paths.mjs` (`200/200`, `violations: []`) | `VERIFIED` |

---

## 14. PF-02 Audit Integrity and SHA-256

- **Canonical File:** `docs/architecture/production-foundation/acceptance/PF-02_Post_Implementation_Integrity_Audit.md`
- **File Size:** `54,015` bytes
- **Expected SHA-256:** `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390`
- **Observed SHA-256 (Verified twice — pre- and post-test):** `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390`
- **Integrity Status:** **`VERIFIED`** (100% unchanged; not rewritten, modified, or replaced).

---

## 15. Skipped, Blocked or Unavailable Tests & Checks

| Item | Classification | Exact Cause |
| :--- | :---: | :--- |
| `server/__tests__/postgres-rls-isolation.test.ts` (9 tests) | **`BLOCKED`** | `Error: PostgreSQL 16 binaries not found at /usr/lib/postgresql/16/bin.` in `before()` hook (`startEphemeralPg16Cluster`). All 9 subtests cancelled by `node:test`. |
| `server/__tests__/multi-tenant-api.test.ts` (7 tests) | **`BLOCKED`** | `Error: PostgreSQL 16 binaries not found at /usr/lib/postgresql/16/bin.` in `before()` hook (`startEphemeralPg16Cluster`). All 7 subtests cancelled by `node:test`. |
| Git VCS checks (`git rev-parse`, `git status`) | **`BLOCKED`** | `.git` directory is absent in the containerized workspace (`fatal: not a git repository`, exit `128`). |
| Standalone skipped tests in `bun run test` | **`NOT APPLICABLE`** (`0` skipped) | `node:test` reported `skipped: 0`, `todo: 0`, `pass: 1156`, `cancelled: 16`, `fail: 0` across `1,172` total tests. |

---

## 16. Remaining Observations and Risks

| ID | Severity | Status / Finding |
| :---: | :---: | :--- |
| **`BLK-01`** *(matches PF-02 `OBS-06`)* | **Blocker (for full `PASS`)** | Local PostgreSQL 16.16 binaries (`/usr/lib/postgresql/16/bin`) are not persisted across container resets. Until PostgreSQL 16 is locally available again (with explicit owner authorization to install local test packages, or a dedicated test DB environment), the 16 PostgreSQL RLS & multi-tenant API integration tests remain `BLOCKED` in this container. |
| **`REG-OBS-01`** | Low (Observability) | In `server.ts:234`, `warmupVite` invokes `ensureViteReady().catch(() => {})` to avoid an unhandled promise rejection during background startup. Failure is still written to `stderr` (`lines 224–226`) and propagated via Express `next(err)` on the next browser request (`line 239`), so errors are observable rather than hidden; optionally exposing a read-only dev diagnostic or fatal-exit policy on permanent Vite failure could be considered if desired. |
| **`REG-OBS-02`** | Low (Hardening) | `GET /healthz` (`server.ts:159–161`) returns `{"ok":true,"service":"patroner-server","mode":"development"}` without `Cache-Control: no-store` or an explicit `probe: "liveness"` field. Adding both in a future authorized change would make its process-only liveness boundary unmistakable to upstream proxies. |
| **`REG-OBS-03`** | Info (Container Runtime) | Under `DISABLE_HMR=true`, Vite 8 middleware still injects `/@vite/client`, causing headless Chromium to log 3 expected WebSocket refusal messages (`ws://localhost:24678/ ERR_CONNECTION_REFUSED`). Zero functional impact on `/` or `/admin`. |
| **`REG-OBS-04`** | Low (Dev Ergonomics) | Spawning a second concurrent `mode: 'development'` Vite server against the same workspace overwrites `node_modules/.vite/deps/_metadata.json` and causes the primary port-3000 dev server to serve `504 (Outdated Optimize Dep)` on lazy modules (`/admin` → `@xyflow/react`) until restarted. Running a single dev server avoids this completely. |
| **`REG-OBS-05`** | Info (Local File Store) | Live read requests against port 3000 with `PATRONER_DATABASE_URL` unset cause `LocalDevFileIdentityRepository` to materialize an empty `.patroner-local-data/auth/identity-store.json` (`1,058` bytes, `0` users, `bootstrapRequired: true`). |

---

## 17. Final SHA-256 of This Report

Because a cryptographic hash function (SHA-256) cannot be embedded inside the file it hashes without altering the resulting digest, the exact final SHA-256 of `docs/architecture/production-foundation/acceptance/PF-02_Post-Startup-Repair_Regression_Report.md` is computed immediately after writing via:

```bash
sha256sum docs/architecture/production-foundation/acceptance/PF-02_Post-Startup-Repair_Regression_Report.md
```

and reported verbatim alongside exact byte size in the accompanying Project Owner delivery summary.

---

### Stop Gate Confirmation

- **PF-03:** `NOT AUTHORIZED` — not started.
- **PF-04:** `NOT AUTHORIZED` — not started.
- **Application source / migrations / RLS / governance state:** `UNMODIFIED` (`0` changes).
- **External infrastructure:** `NONE` provisioned.
- **Production readiness / certification:** `NOT CLAIMED` (`isProductionReady: false`, `isCertified: false`).

Execution stops here pending explicit Project Owner review and authorization.
