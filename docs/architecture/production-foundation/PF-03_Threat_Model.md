# PF-03 — PRODUCTION THREAT MODEL & SECURITY CONTROLS

- **Document ID:** `PF-03`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Phase 1 Design Only)

---

## 1. System Trust Boundaries & Attack Surface

Dataset Atelier operates across five explicit trust boundaries:

1. **TB-1 (Browser Client ↔ Reverse Proxy / Express API):** Untrusted internet/intranet clients, React SPA inside Patroner Administration Dashboard, multipart media/pattern uploads, and cookie/session headers.
2. **TB-2 (Express API ↔ PostgreSQL Persistence Layer):** Authenticated application transactions enforcing tenant context (`SET LOCAL app.current_org_id`), optimistic concurrency, and append-only triggers.
3. **TB-3 (Express API ↔ Private Object Storage):** Binary upload/download of E1 original photos, EXIF-stripped previews, E3 technical patterns (PDF/SVG/DXF/AI/raster), and signed export archives under tenant-prefixed keys.
4. **TB-4 (Tenant A ↔ Tenant B & Reviewer A ↔ Reviewer B):** Logical isolation boundaries between independent organizations and between independent human annotators within the same organization.
5. **TB-5 (Express API ↔ External AI Provider & CI/Supply Chain):** Server-side Gemini API calls (`GEMINI_API_KEY`), npm/bun packages, and encrypted backup storage.

---

## 2. Comprehensive Threat Register (14 Mandatory Threat Classes)

Scoring scale: **Likelihood** (`Low` / `Medium` / `High`), **Impact** (`Low` / `Medium` / `High` / `Critical`), **Residual Risk** after planned mitigations (`Low` / `Medium`).

### T-01: Cross-Tenant Data Leakage
- **Current Baseline Exposure:** **CRITICAL** — Zero tenant model exists; single shared `store.json` and global blob folder.
- **Attack Vectors:** Manipulating `:garmentId` / `:evidenceId` / `:patternId` / `:collectionId` in URLs (IDOR); SQL missing `WHERE organization_id = $1`; shared SHA-256 blob deduplication revealing whether another tenant uploaded an identical image; shared in-memory caches; mis-scoped export manifests.
- **Likelihood:** High (without defense-in-depth) | **Impact:** Critical
- **Mitigations:**
  1. Non-nullable `organization_id` on every tenant table + composite foreign keys `(organization_id, parent_id)`.
  2. PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) bound to transaction-local `app.current_org_id`.
  3. Dedicated non-superuser DB role (`patroner_app`) without `BYPASSRLS`.
  4. Tenant-prefixed object keys (`tenants/{org_id}/datasets/{dataset_id}/...`) — zero cross-tenant blob sharing.
  5. Consistent `404 NOT_FOUND` responses on cross-tenant ID probes + `CROSS_TENANT_ACCESS_DENIED` audit logging.
- **Test Strategy:** Automated multi-tenant integration suite seeding Org A and Org B, probing every one of the 23+ API routes, media endpoints, pattern downloads, and exports with Org A credentials targeting Org B IDs; direct SQL test verifying RLS blocks cross-tenant `SELECT`/`UPDATE`/`DELETE` even when application `WHERE` clause is intentionally omitted.
- **Residual Risk:** **Low**

### T-02: Privilege Escalation (Vertical & Horizontal)
- **Current Baseline Exposure:** **CRITICAL** — Zero RBAC; any client can invoke destructive or administrative mutations.
- **Attack Vectors:** Reviewer calling `POST /adjudication`, `PUT /review-assignment`, `POST /benchmark/snapshots`, or `DELETE /garments/:id`; `org_admin` attempting to grant `platform_admin`; `dataset_admin` attempting to modify org memberships; mass-assignment of `role` or `isPlatformAdmin` in request JSON.
- **Likelihood:** High | **Impact:** Critical
- **Mitigations:**
  1. Fail-closed route-level `requirePermission(...)` middleware with explicit allowlist per endpoint.
  2. Strict Zod schemas rejecting/stripping unrecognized fields (`.strict()` on privileged endpoints).
  3. Role-assignment authority matrix enforced server-side (only `platform_admin` can grant `platform_admin`; step-up MFA required).
  4. Server-side Separation of Duties (`reviewer_a !== reviewer_b`, `adjudicator !== reviewer_a/b`).
- **Test Strategy:** Exhaustive `role x endpoint` authorization matrix automated test (`7 roles x all endpoints`, verifying exact `200`/`201` vs `403` outcomes), plus mass-assignment fuzz tests and self-escalation negative tests.
- **Residual Risk:** **Low**

### T-03: Reviewer Identity Spoofing & Blind-Review Contamination
- **Current Baseline Exposure:** **CRITICAL** — `GET /state?viewerRole=operator` and `PUT /annotations/:slot` trust client query params and `reviewerName` strings; `ReviewPipelineView.tsx` allows switching roles in the browser.
- **Attack Vectors:** Reviewer B querying `/state?viewerRole=operator` or `/state?viewerRole=reviewer-a` to copy Reviewer A's draft; Reviewer A submitting under slot `reviewer-b`; Reviewer downloading `/export` or E3 pattern to bias visual labeling; forging `reviewerName` in body.
- **Likelihood:** High | **Impact:** High (invalidates entire E2 benchmark scientific validity)
- **Mitigations:**
  1. Remove untrusted `viewerRole` query parameter in authenticated mode; derive visibility exclusively from `ctx.userId` + `ctx.effectiveRoles` + `review_assignments`.
  2. Server binds `author_user_id = ctx.userId` and looks up display name from `users` table.
  3. Server-side query/projection omits the peer reviewer's unsubmitted drafts at the SQL/repository layer (never fetched and stripped late in UI).
  4. Deny `dataset:export`, `ai_suggestion:generate`, and `pattern:e3:read` to reviewers on garments with unlocked E2 reviews.
- **Test Strategy:** Dedicated blind-isolation integration test suite: Reviewer A saves draft -> Reviewer B queries state, garment detail, graph, export, and direct annotation endpoints -> asserts zero byte leakage of Reviewer A's observations, markers, or comments until Reviewer B locks own submission; asserts Reviewer A receives `403` on `PUT /annotations/reviewer-b`.
- **Residual Risk:** **Low**

### T-04: Direct API Authorization Bypass
- **Current Baseline Exposure:** **CRITICAL** — Routes mounted directly without auth middleware.
- **Attack Vectors:** Calling internal/legacy endpoints directly via `curl` bypassing React UI hiding; HTTP verb tampering (`HEAD`/`OPTIONS`/method override); URL normalization tricks (`/api/v1/dataset-atelier//export`, encoded slashes `%2f`); hitting `/api/v1/ai/*` or media endpoints without session.
- **Likelihood:** High | **Impact:** Critical
- **Mitigations:**
  1. Global fail-closed authentication barrier mounted at router entry BEFORE all route handlers (explicit public route allowlist limited to health and auth login/recovery).
  2. Disable `X-HTTP-Method-Override`; enforce strict Express path routing (`strict: false`, normalized route matching).
  3. Media streaming (`/media/:id/:variant`), pattern download (`/patterns/:id/file`), and `/export` go through the exact same auth + tenant + permission middleware chain.
  4. Automated CI route-inventory guard failing tests if any newly registered Express route lacks an explicit `@public` or `requirePermission` middleware descriptor.
- **Test Strategy:** Automated route introspection test enumerating every registered Express layer on the app and asserting 100% return `401` without a valid session (except explicit public auth/health endpoints).
- **Residual Risk:** **Low**

### T-05: Unauthorized File Access & Path Traversal
- **Current Baseline Exposure:** **MEDIUM** — Path traversal is mitigated in `LocalFileDatasetStorageAdapter` (`path.resolve` + `startsWith(bucketDir + path.sep)` + regex SHA-256), but `/media/*` and `/patterns/*` lack authentication and tenant scoping.
- **Attack Vectors:** Guessing or replaying `/media/ev_.../original` or `/patterns/pat_.../file` URLs; leaking object-storage pre-signed URLs; path traversal via crafted filenames or SHA-256 parameters; cached media served to subsequent shared-workstation users.
- **Likelihood:** Medium | **Impact:** High (exposure of proprietary workshop garments & unreleased production patterns)
- **Mitigations:**
  1. Object storage buckets strictly **private** (Block Public Access enabled; IAM least-privilege to backend service role only).
  2. All media/pattern downloads authorized via backend (streaming proxy or short-lived `<= 60s` tenant-scoped pre-signed URL after verifying session + org + permission).
  3. Use unpredictable UUIDv7/UUIDv4 IDs (`ev_...`, `pat_...`), never sequential integers.
  4. Set `Cache-Control: private, no-store` on authenticated sensitive binary responses (`original` photos, E3 patterns) and `X-Content-Type-Options: nosniff`.
  5. Retain strict path-confinement validation in `LocalFileDatasetStorageAdapter` for dev/test.
- **Test Strategy:** Integration tests for unauthenticated media/pattern fetch (`401`), cross-tenant fetch (`404`), reviewer-blocked E3 fetch (`403`), traversal strings (`../../etc/passwd`), and header assertions (`nosniff`, `no-store`, `Content-Disposition: attachment`).
- **Residual Risk:** **Low**

### T-06: Malicious File Uploads (Polyglots, Image Bombs, SVG XSS, Malware)
- **Current Baseline Exposure:** **LOW-MEDIUM** — Strong baseline already exists (`server/vision/image-validator.ts` magic bytes, CRC-32, 8 MiB / 16 MP caps, EXIF stripping; forced attachment download for SVG/PDF/DXF/AI), but lacks malware scanning, SVG sanitization/quarantine policy, and per-tenant storage quotas.
- **Attack Vectors:** Decompression bombs (PNG/WebP pixel bombs); polyglot JPEG/HTML or SVG with embedded `<script>` / XXE; oversized multipart streams exhausting memory/disk; uploading malicious PDF/AI executables into Technical Pattern Vault; storage exhaustion DoS.
- **Likelihood:** Medium | **Impact:** High
- **Mitigations:**
  1. Preserve and enforce existing strict magic-byte validation, dimension/pixel limits (`4096x4096`, `16 MP`), 8 MiB E1 cap, 15 MiB E3 cap, and EXIF/metadata stripping for previews.
  2. **Never serve uploaded files inline from the app origin** except validated raster previews (`image/jpeg`, `image/png`, `image/webp`) with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. Non-raster patterns (SVG, PDF, DXF, AI) ALWAYS served as `application/octet-stream` with `Content-Disposition: attachment` (or from an isolated sandboxed content domain).
  3. Add optional async malware scanning hook (`scan_status`: `pending` -> `clean` | `quarantined`; block downloads of non-clean files in production deployments with AV enabled).
  4. Enforce per-organization storage quotas (`max_storage_bytes`, `max_garments`) checked atomically before committing uploads.
- **Test Strategy:** Fuzz/negative upload test suite: SVG disguised as PNG, ELF/MZ executable headers, oversized >8 MiB / >16 MP images, malformed multipart boundaries, zip/PDF polyglots, quota-exceeded rejection (`413`/`422`).
- **Residual Risk:** **Low**

### T-07: Session Theft, Fixation & Replay
- **Current Baseline Exposure:** **CRITICAL** — No sessions implemented yet.
- **Attack Vectors:** Stealing session token from `localStorage` via XSS; network sniffing over non-TLS; session fixation before login; replaying a revoked session token after logout or offboarding; stealing session DB dump.
- **Likelihood:** Medium | **Impact:** Critical
- **Mitigations:**
  1. Opaque 256-bit random session tokens stored **only as SHA-256 hashes** in `auth_sessions`.
  2. Never persist session tokens in `localStorage` or `sessionStorage`; use `HttpOnly; Secure` cookies (or in-memory Bearer strictly paired with `HttpOnly` refresh).
  3. Enforce TLS 1.2+/1.3 + `Strict-Transport-Security: max-age=31536000; includeSubDomains` at edge/reverse proxy.
  4. Mandatory session ID regeneration on login, MFA elevation, and privilege change.
  5. Immediate DB revocation on logout, password reset, or role downgrade; idle (30 min) and absolute (12 h / 4 h admin) expiry.
- **Test Strategy:** Automated session security tests verifying token hash storage (raw token never appears in DB), post-logout replay returns `401`, expired idle/absolute sessions return `401`, pre-login session ID is invalidated on login, cookie flags (`HttpOnly`, `Secure`, `SameSite`) verified.
- **Residual Risk:** **Low**

### T-08: CSRF & XSS
- **Current Baseline Exposure:** **MEDIUM** — React escapes JSX text and `sanitizeUntrustedText` strips control chars, but no CSP header is emitted by `server/security.ts`, and cookie auth (once added) will introduce CSRF exposure.
- **Attack Vectors:** Cross-site form/fetch forging `POST /garments` or `POST /adjudication` using ambient session cookies; reflected/stored XSS via garment notes, filenames, or region marker labels; SVG inline rendering XSS.
- **Likelihood:** Medium | **Impact:** High
- **Mitigations:**
  1. **CSRF:** Enforce strict `Origin` / `Referer` header allowlist matching `Host` / `X-Forwarded-Host` PLUS mandatory custom header (`X-Patroner-CSRF` validated against session-bound CSRF secret) on all `POST`/`PUT`/`PATCH`/`DELETE` routes. Never enable wildcard CORS (`*`) on credentialed routes.
  2. **XSS:** Zero `dangerouslySetInnerHTML` / `innerHTML` sinks for untrusted input; strict `Content-Security-Policy` (`default-src 'self'; object-src 'none'; base-uri 'self'; script-src 'self'` compatible with preview `frame-ancestors`); sanitize download filenames (`sanitizeDownloadFilename`) and force `attachment` on non-raster patterns.
- **Test Strategy:** Automated CSRF tests asserting state-changing requests with missing/mismatched `Origin` or missing/invalid `X-Patroner-CSRF` return `403 CSRF_VALIDATION_FAILED`; XSS payload tests (`<script>`, `javascript:`, SVG `<onload>`) across garment, annotation, and filename fields verifying safe escaping and headers.
- **Residual Risk:** **Low**

### T-09: Audit Log Tampering & Silent Truncation
- **Current Baseline Exposure:** **HIGH** — Current `appendAudit()` stores events in mutable `store.json` and silently drops events beyond 500 entries (`.slice(0, 500)`).
- **Attack Vectors:** Compromised operator/app modifying or deleting historical audit records to hide unauthorized exports or label tampering; flooding low-value events to push critical security events out of the 500-event ring buffer.
- **Likelihood:** Medium | **Impact:** High
- **Mitigations:**
  1. Dedicated PostgreSQL `audit_events` table with **unbounded retention** (monthly range partitioning + cold archival, zero silent truncation).
  2. PostgreSQL `BEFORE UPDATE OR DELETE` trigger unconditionally raising an exception (`RAISE EXCEPTION 'audit_events is append-only'`) — revoking `UPDATE`/`DELETE` grants from `patroner_app` DB role.
  3. Per-organization cryptographic hash chain: `event_hash = SHA-256(prev_hash || canonical_jcs_payload)` verified by scheduled integrity verification job (`POST /integrity/verify` extended to verify audit chain continuity).
  4. Structured JSON mirror emitted to stdout for external write-once log aggregation (e.g., Cloud Logging / SIEM).
- **Test Strategy:** Automated DB tests proving `UPDATE`/`DELETE` on `audit_events` fail with permission/trigger error; hash-chain tamper test modifying a row via superuser and asserting chain-verification utility detects the exact broken sequence number; high-volume test inserting >1,000 events verifying 0 drops.
- **Residual Risk:** **Low**

### T-10: Concurrent Write Conflicts & Lost Updates
- **Current Baseline Exposure:** **HIGH** — `LocalFileDatasetStorageAdapter` performs unsynchronized `readStore()` -> mutate -> `writeStore()`, causing lost updates and duplicate garment ID generation under concurrent multi-user requests.
- **Attack Vectors:** Two Dataset Admins simultaneously editing garment metadata or uploading photos; concurrent garment creation generating colliding `PGQ-001-DR-001` IDs; Reviewer A double-clicking Submit causing duplicate revisions; concurrent partition updates clobbering snapshot integrity.
- **Likelihood:** High (as soon as >1 user operates concurrently) | **Impact:** High (data corruption / silent data loss)
- **Mitigations:**
  1. Normalized relational tables in PostgreSQL (row-level locking instead of whole-store JSON replacement).
  2. Optimistic concurrency control (`record_version` / `If-Match` / `expectedVersion`, aligned with `DOS-02-R3`) returning `409 VERSION_CONFLICT` with current server version on stale writes.
  3. Atomic PostgreSQL sequence / per-`(organization_id, dataset_id, category)` counter row (`SELECT ... FOR UPDATE`) for collision-free garment ID generation.
  4. `Idempotency-Key` header support (`idempotency_keys` table with SHA-256 request payload digest, aligned with `DOS-02-R1`) on all non-idempotent `POST` mutations.
- **Test Strategy:** Concurrency stress test firing 20 parallel `POST /garments`, parallel `PATCH /garments/:id` with stale versions, and parallel `PUT /annotations/:slot` submits; verifying 0 ID collisions, deterministic `409 VERSION_CONFLICT` responses, and idempotent replay behavior.
- **Residual Risk:** **Low**

### T-11: Unauthorized Dataset Exports & Bulk Exfiltration
- **Current Baseline Exposure:** **HIGH** — `GET /api/v1/dataset-atelier/export` is completely open and unauthenticated.
- **Attack Vectors:** Unauthorized user or blind reviewer downloading complete PGQ-001 manifest; compromised auditor bulk-scraping high-resolution E1 images or E3 workshop CAD patterns; exporting garments with `rights_clearance_state = 'restricted'` or `'withdrawn'`.
- **Likelihood:** Medium | **Impact:** High (IP loss & rights-clearance breach)
- **Mitigations:**
  1. Restrict export strictly to `org_admin`, `dataset_admin`, and `auditor`; deny `reviewer_a` and `reviewer_b`.
  2. Require step-up re-authentication for full archive/binary bundle exports.
  3. Automatically exclude `withdrawn` and `restricted` rights-state garments from benchmark exports (or flag/block unless explicit compliance export flag with `org_admin` approval).
  4. Rate-limit export endpoints (`max 5 exports / 15 min / user`) and emit high-priority `DATASET_EXPORT_DOWNLOADED` audit event.
- **Test Strategy:** Automated permission tests verifying `403` for reviewers, `200` + audit log entry for `dataset_admin`, exclusion of drafts/withdrawn items, and rate-limit `429` enforcement.
- **Residual Risk:** **Low**

### T-12: Backup & Snapshot Exposure
- **Current Baseline Exposure:** **MEDIUM** — Local `.patroner-local-data` has `0o700`/`0o600` filesystem perms but no encryption at rest, no off-host backup encryption, and no restore-integrity verification.
- **Attack Vectors:** Unauthorized access to database dumps or object-storage snapshots; unencrypted backups stored on developer machines or world-readable buckets; accidental restoration of a purged tenant's data.
- **Likelihood:** Low-Medium | **Impact:** Critical
- **Mitigations:**
  1. Mandatory encryption at rest (AES-256 / KMS-managed keys) for PostgreSQL volumes, PITR WAL archives, object storage buckets, and exported backup bundles.
  2. Separate backup IAM role with write-once / object-lock immutability (`WORM` retention) so a compromised runtime app cannot delete or encrypt backups (ransomware defense).
  3. Maintain a `purged_organizations_tombstone` registry checked automatically during any disaster-recovery restore so legally purged tenant data is never resurrected.
  4. Never copy production backups into local development environments.
- **Test Strategy:** Quarterly automated restore drill into an isolated staging environment verifying decryption, SHA-256 manifest parity, RLS enforcement post-restore, and tombstone check.
- **Residual Risk:** **Low**

### T-13: Secret & Credential Leakage
- **Current Baseline Exposure:** **LOW-MEDIUM** — `server/security.ts` already redacts `AIza...` keys and avoids logging prompts, and `.gitignore` ignores `.env*`; however, new DB URLs, S3 credentials, session pepper, and TOTP encryption keys will expand secret footprint.
- **Attack Vectors:** Committing `.env` or DB credentials to git; leaking `DATABASE_URL` or S3 secret key in Express error stack traces or structured logs; exposing private env vars via `VITE_` prefix into client bundle; storing plaintext TOTP secrets in DB.
- **Likelihood:** Medium | **Impact:** Critical
- **Mitigations:**
  1. All secrets sourced exclusively from server-side environment / cloud secret manager (never prefixed `VITE_`, never committed; only empty placeholder keys in `.env.example`).
  2. Extend `redactSecrets()` in `server/security.ts` to scrub `postgres://` connection strings, AWS/S3 secret keys, Bearer tokens, and `Set-Cookie` headers from all error handlers and logs.
  3. Encrypt MFA TOTP seeds at rest using authenticated encryption (`AES-256-GCM`) with versioned application master key (`PATRONER_KMS_KEY_V1`) supporting key rotation.
  4. Production Express error handler returns opaque `INTERNAL_ERROR` + `requestId` — never stack traces or raw SQL driver messages.
- **Test Strategy:** CI secret-scanning check + static check verifying no `VITE_` private secrets + automated error-injection tests confirming DB connection errors never leak credentials or SQL strings in HTTP responses or stdout logs.
- **Residual Risk:** **Low**

### T-14: Dependency & Supply Chain Compromise
- **Current Baseline Exposure:** **HIGH** — Verified `GAP-07`: repository currently has `bun.lock` (`76,096 B`) but **no `package-lock.json`**, causing `npm audit` to fail (`ENOLOCK`). Adding `pg`, S3 SDK, and auth/crypto libraries increases supply-chain exposure.
- **Attack Vectors:** Malicious transitive npm package exfiltrating `process.env` secrets; unpinned semver ranges (`^`) pulling compromised minor versions during cold builds; unpatched CVEs in Express, PostgreSQL driver, or XML/image parsers.
- **Likelihood:** Medium | **Impact:** Critical
- **Mitigations:**
  1. Standardize and commit a single authoritative lockfile (`package-lock.json` or `bun.lock` with `--frozen-lockfile` in CI/production builds) so deterministic audits (`npm audit` / `bun audit`) run on every PR.
  2. Prefer Node.js built-in `node:crypto` (`scrypt`, `randomBytes`, `createHash`, `createCipheriv`, `timingSafeEqual`) over unvetted third-party crypto packages; keep new production dependencies minimal and well-audited (`pg`, `drizzle-orm` or raw parameterized SQL + migration runner, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`).
  3. Automated dependency vulnerability gate in CI blocking High/Critical CVEs; generate SBOM on release builds.
  4. Run production container as non-root user with read-only root filesystem (writable `/tmp` only) and minimal outbound egress allowlist.
- **Test Strategy:** CI runs `--frozen-lockfile` install check, `npm audit --audit-level=high` (or `bun audit`), and license/SBOM verification on every build.
- **Residual Risk:** **Medium** (inherent residual ecosystem risk managed via continuous patching and egress confinement)
