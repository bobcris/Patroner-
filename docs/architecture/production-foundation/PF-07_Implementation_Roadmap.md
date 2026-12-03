# PF-07 — DEPENDENCY-AWARE IMPLEMENTATION ROADMAP (`PF-01` TO `PF-07`)

- **Document ID:** `PF-07`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Design & Planning Deliverable (Zero Implementation Executed)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** — Implementation of `PF-01` through `PF-07` is strictly gated on explicit Project Owner review and authorization of this Phase 1 package.

---

## 1. Execution Dependency Graph

```
[Phase 1 Architecture Baseline — COMPLETE, Awaiting Owner Sign-Off]
        │
        ▼
┌───────────────────────────────────────────────────────────┐
│ PF-01: Identity & Session Foundation                      │
│ (Users, Password/MFA, Opaque Sessions, CSRF, Auth UI)     │
└──────────────────────────┬────────────────────────────────┘
                           │
                           ▼
┌───────────────────────────────────────────────────────────┐
│ PF-02: Server-Side Authorization & Role Enforcement       │
│ (7 Roles, Permission Matrix, Blind Review Isolation, SoD) │
└──────────────────────────┬────────────────────────────────┘
                           │
                           ▼
┌───────────────────────────────────────────────────────────┐
│ PF-03: Tenant Context & Multi-Tenant Isolation            │
│ (Orgs, Memberships, Org-Scoped Routes, Break-Glass)       │
└──────────────┬───────────────────────────┬────────────────┘
               │                           │ (parallelizable after PF-03 interface freeze)
               ▼                           ▼
┌─────────────────────────────────┐ ┌──────────────────────────────────┐
│ PF-04: PostgreSQL Persistence   │ │ PF-05: Object Storage & Content  │
│ Adapter, RLS & SQL Migrations   │ │ Integrity (S3/GCS + SHA-256)     │
└──────────────┬──────────────────┘ └─────────────────┬────────────────┘
               │                                      │
               └──────────────────┬───────────────────┘
                                  ▼
┌───────────────────────────────────────────────────────────┐
│ PF-06: Audit Chain, Security Telemetry & Observability    │
│ (Append-Only Hash-Chained Audit, Governance UI, Metrics)  │
└──────────────────────────┬────────────────────────────────┘
                           │
                           ▼
┌───────────────────────────────────────────────────────────┐
│ PF-07: Migration, Recovery & Security Qualification       │
│ (Local->PG Importer, Parity, Pentest/Matrix, Cutover)     │
└───────────────────────────────────────────────────────────┘
```

### Engineering Effort Estimation Assumptions
- **Team Profile:** 1 Principal/Senior Full-Stack Engineer (TypeScript/Express/React/PostgreSQL/Security) working dedicated engineering days (`1 eng-day = 6.5 focused productive hours`, including automated tests, code review, and governance checks).
- **Zero Scope Creep:** All 9 Dataset Atelier sub-modules preserve their existing UI/UX, design tokens, and domain rules; no CAD geometry (`M00`/`M02`), Payload `v2`/`v3`, or `OPP-2A` modifications are permitted.
- **Lockfile Prerequisite:** Standardizing a single deterministic lockfile (`package-lock.json` or `bun.lock` CI audit gate) is folded into `PF-01` before adding any new runtime packages.

---

## 2. Detailed Work Packages (`PF-01` – `PF-07`)

---

### Work Package `PF-01`: Identity and Session Foundation
- **Prerequisites:** Owner approval of Phase 1 package (`PF-01`–`PF-10`), decision on authentication transport mode (`PF-ADR-002`) and lockfile standardization (`PF-ADR-011`).
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/auth/password.ts`, `server/auth/session-store.ts`, `server/auth/auth-middleware.ts`, `server/auth/csrf.ts`, `server/auth/auth-router.ts`, `server/auth/totp.ts`, `src/state/AuthSessionContext.tsx`, `src/features/admin/AuthLoginGate.tsx`, `server/__tests__/auth-session.test.ts`.
  - *Modified:* `server.ts` (mount `/api/v1/auth`), `server/security.ts` (extend `redactSecrets`, CSP header, cookie/origin helpers), `src/features/admin/AdminDashboardShell.tsx` (wrap with `AuthSessionContext`, operator profile/logout menu), `src/services/dataset-atelier/client.ts` (`credentials: 'include'`, `X-Patroner-CSRF`), `.env.example`, `package.json` (lockfile parity).
- **API & Schema Changes:**
  - Adds `/api/v1/auth/{login,logout,logout-all,me,step-up,mfa/enroll,mfa/verify,recovery/request,recovery/confirm}`.
  - Defines logical identity entities (`users`, `user_credentials`, `user_identities`, `auth_sessions`, `password_reset_tokens`) backed initially by local dev JSON/SQLite-free store adapter interface ready for `PF-04` PostgreSQL swap.
- **Acceptance Criteria:**
  1. Unauthenticated requests to any protected `/api/v1/dataset-atelier/*` route return `401 UNAUTHORIZED` when `AUTH_MODE=production`.
  2. Passwords hashed via `scrypt`/`Argon2id` with per-user salt; raw session tokens never stored on disk or DB (SHA-256 hash only).
  3. Session ID rotates on login/step-up; logout immediately invalidates session hash; CSRF `Origin` + `X-Patroner-CSRF` enforced on all mutations.
  4. First-run admin claim/bootstrap works with zero hardcoded passwords; account lockout triggers after 10 failed attempts.
- **Automated Test Requirements:** Unit & API integration tests for password hashing/constant-time verify, login/logout/logout-all, session fixation rotation, idle & absolute expiry, lockout throttling, TOTP MFA + recovery codes, CSRF positive/negative checks.
- **Risks:** Cookie `SameSite` friction inside AI Studio cross-origin iframe preview.
- **Rollback Strategy:** Feature-flag `AUTH_MODE=dev-local-bypass` (strictly disallowed when `NODE_ENV=production`) allows immediate local dev rollback without breaking existing tests.
- **Estimated Effort:** **4 – 6 engineering days**.

---

### Work Package `PF-02`: Server-Side Authorization and Role Enforcement
- **Prerequisites:** `PF-01` complete and passing all authentication/session tests.
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/auth/permissions.ts`, `server/auth/rbac-middleware.ts`, `server/auth/review-isolation.ts`, `src/features/admin/UserAccessManagementPage.tsx`, `server/__tests__/rbac-authorization.test.ts`, `server/__tests__/blind-review-isolation.test.ts`.
  - *Modified:* `server/dataset-atelier/router.ts` (attach `requirePermission(...)` to all 23 routes; remove untrusted `req.query.viewerRole` and client `actor`/`reviewerName`/`adjudicatorName` trust; enforce SoD on review assignments & adjudication), `src/features/dataset-atelier/domain/types.ts` (add `userId` fields on review assignments/annotations/adjudications), `src/features/dataset-atelier/DatasetAtelierContext.tsx`, `src/features/dataset-atelier/review/ReviewPipelineView.tsx` (remove client role switcher in authenticated mode; display server-derived role), `src/features/admin/admin-registry.ts` (activate `user-access` module), `src/features/admin/AdminDashboardShell.tsx`.
- **API & Schema Changes:**
  - Adds `/api/v1/orgs/:orgId/members/*` and `/api/v1/orgs/:orgId/members/:userId/roles` + `/permissions/me`.
  - Updates `PUT /review-assignment` to bind `reviewerAUserId` & `reviewerBUserId` (distinct user IDs).
  - Enforces blind-review filtering strictly from `req.ctx.userId`, blocking reviewers from `/export`, `/ai-suggestions`, and E3 pattern downloads during open reviews.
- **Acceptance Criteria:**
  1. Exhaustive `7 roles × 23+ endpoints` permission matrix passes 100% in automated tests.
  2. Reviewer A & Reviewer B cannot view peer drafts or unsubmitted observations via `/state`, `/export`, media, or direct routes; Reviewer A receives `403` attempting to write slot `reviewer-b`.
  3. Adjudication returns `403 SOD_ADJUDICATION_BLOCKED` if adjudicator is also Reviewer A or Reviewer B on that garment.
  4. Automated Express route-inventory guard verifies 0 unprotected non-public routes exist.
- **Automated Test Requirements:** Full RBAC matrix test (`7 × N`), blind-review leakage test across all endpoints, SoD negative tests, privilege escalation & mass-assignment tests, route-inventory guard test.
- **Risks:** Existing `server/__tests__/dataset-atelier-api.test.ts` assumes unauthenticated calls — must update test harness cleanly to authenticate distinct operator/reviewer/adjudicator sessions while preserving full E1/E2/E3 coverage.
- **Rollback Strategy:** Revert router middleware mount to `PF-01` baseline; domain JSON schema changes are additive (`reviewerAUserId` optional in legacy dev fixtures).
- **Estimated Effort:** **5 – 7 engineering days**.

---

### Work Package `PF-03`: Tenant Context and Multi-Tenant Isolation
- **Prerequisites:** `PF-02` complete.
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/tenancy/tenant-context.ts`, `server/tenancy/org-router.ts`, `server/tenancy/break-glass.ts`, `server/__tests__/multi-tenant-isolation.test.ts`.
  - *Modified:* `server/dataset-atelier/storage-adapter.ts` (evolve interface to async `DatasetAtelierRepository` + `DatasetBlobStore` scoped by `organizationId` & `datasetId`; namespace `LocalFileDatasetStorageAdapter` under `tenants/{orgId}/datasets/{datasetId}/`), `server/dataset-atelier/router.ts` (mount under `/api/v1/orgs/:orgId/datasets/:datasetId/*` + authenticated default alias), `src/features/dataset-atelier/domain/types.ts` (generalize `DatasetRecord.id` from literal `'PGQ-001'` to `string` with `code: string`, add `organizationId`), `src/features/dataset-atelier/DatasetAtelierContext.tsx`, `src/services/dataset-atelier/client.ts`, `src/features/admin/PlatformOverviewPage.tsx` (display active organization context).
- **API & Schema Changes:**
  - Adds `/api/v1/orgs`, `/api/v1/orgs/:orgId/status`, `/api/v1/orgs/:orgId/datasets`, `/api/v1/platform/break-glass`.
  - Moves Dataset Atelier canonical routes to `/api/v1/orgs/:orgId/datasets/:datasetId/*`.
  - Updates `graph_layouts` scoping to `(organizationId, datasetId, userId | shared)`.
- **Acceptance Criteria:**
  1. Every tenant-owned record carries non-nullable `organizationId`; cross-tenant resource IDs return opaque `404 NOT_FOUND` + `CROSS_TENANT_ACCESS_DENIED` audit event.
  2. `platform_admin` is denied tenant E1/E2/E3 access by default and succeeds only with an active time-bounded (`<= 4h`) `break_glass_grants` record.
  3. Suspending an organization immediately revokes all member sessions and returns `403 TENANT_SUSPENDED`.
  4. All 9 Dataset Atelier sub-modules continue functioning identically for bootstrap org `org_patroner_atelier` (`PGQ-001`).
- **Automated Test Requirements:** Two-tenant cross-access test suite (Org A vs Org B across every endpoint, media URL, pattern file, graph edge, snapshot, and export), break-glass expiry test, org suspension session-revocation test.
- **Risks:** Breaking legacy `admin-foundation.test.ts` assertions on `PGQ_001_DATASET_IDENTITY` — must preserve immutable `PGQ-001` identity specification constant intact.
- **Rollback Strategy:** Compatibility alias `/api/v1/dataset-atelier/*` keeps client calls stable; local adapter remains drop-in fallback for dev/tests.
- **Estimated Effort:** **4 – 6 engineering days**.

---

### Work Package `PF-04`: PostgreSQL Persistence Adapter and Migrations
- **Prerequisites:** `PF-03` complete (async `DatasetAtelierRepository` port frozen); Project Owner approval of PostgreSQL provider/deployment topology (`PF-ADR-004`).
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/db/pool.ts`, `server/db/rls-transaction.ts`, `server/db/migrator.ts`, `server/db/migrations/0001_core_tenancy_and_auth.sql`, `server/db/migrations/0002_dataset_atelier_domain.sql`, `server/db/migrations/0003_rls_and_immutability_triggers.sql`, `server/dataset-atelier/pg-repository.ts`, `server/auth/pg-auth-store.ts`, `server/__tests__/pg-rls-and-concurrency.test.ts`.
  - *Modified:* `package.json` (add `pg`, `@types/pg` via pinned lockfile), `server.ts` (backend factory selecting PostgreSQL vs LocalFile based on `STORAGE_BACKEND`), `server/dataset-atelier/router.ts` (wire `Idempotency-Key` and `If-Match` / `expectedVersion` `409 VERSION_CONFLICT` responses), `.env.example`.
- **API & Schema Changes:**
  - Deploys all 29 normalized PostgreSQL tables (`PF-04 §2.2`), composite tenant FKs, `FORCE ROW LEVEL SECURITY` policies, append-only triggers on `garment_history_entries`, `dataset_snapshots`, and `audit_events`, plus `idempotency_keys` and `dataset_category_counters`.
- **Acceptance Criteria:**
  1. `patroner_app` DB role has zero `BYPASSRLS`, zero DDL grants, and zero `UPDATE`/`DELETE` grants on append-only tables.
  2. Direct SQL test proves queries without `SET LOCAL app.current_org_id` return 0 rows and fail `INSERT`.
  3. 20 concurrent `POST /garments` produce 20 unique sequential IDs with zero collisions; stale `PATCH /garments/:id` returns `409 VERSION_CONFLICT`.
  4. Duplicate `Idempotency-Key` replays identical response; mismatched body with same key returns `422`.
  5. `LocalFileDatasetStorageAdapter` still passes all offline unit/integration tests without a running PostgreSQL instance.
- **Automated Test Requirements:** Ephemeral PostgreSQL integration test suite (migrations up + checksum verification, RLS negative tests, append-only trigger tests, 20-way concurrency stress test, idempotency replay/mismatch tests, dual-adapter contract compliance suite running identical tests against both LocalFile and PostgreSQL adapters).
- **Risks:** Connection pool exhaustion or leaked `SET LOCAL` outside transactions — mitigated strictly by wrapping all tenant queries in a single `withTenantTransaction(pool, ctx, fn)` helper that guarantees `BEGIN` → `SET LOCAL` → `COMMIT/ROLLBACK`.
- **Rollback Strategy:** Revert `STORAGE_BACKEND=local` in non-production; expand-and-contract SQL migrations ensure N-1 app compatibility in production.
- **Estimated Effort:** **7 – 9 engineering days**.

---

### Work Package `PF-05`: Object Storage and Content Integrity
- **Prerequisites:** `PF-03` complete (can run in parallel with `PF-04` once `DatasetBlobStore` interface is frozen); Owner approval of S3/GCS provider (`PF-ADR-005`).
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/storage/blob-store.ts`, `server/storage/local-blob-store.ts`, `server/storage/s3-blob-store.ts`, `server/storage/orphan-sweeper.ts`, `server/__tests__/object-storage-integrity.test.ts`.
  - *Modified:* `package.json` (add `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`), `server/dataset-atelier/router.ts` (integrate `DatasetBlobStore`, tenant-scoped keys, `storage_objects` quota enforcement, optional short-lived signed URLs, frozen snapshot manifest persistence), `server/dataset-atelier/pg-repository.ts`, `.env.example`.
- **API & Schema Changes:**
  - Adds `GET /api/v1/orgs/:orgId/storage/usage` and `GET /datasets/:datasetId/snapshots/:snapshotId/manifest`.
  - Upgrades `/media/:evidenceId/:variant` and `/patterns/:patternId/file` with tenant-prefixed object streaming + `Cache-Control: private, no-store` on originals/patterns + optional `?mode=signed-url` (`<= 60s`).
- **Acceptance Criteria:**
  1. Every uploaded binary is stored strictly under `tenants/{org_id}/datasets/{dataset_id}/{bucket}/{sha256}.{ext}` with verified `SHA-256` checksum.
  2. Bucket Public Access is blocked; unauthenticated object URLs fail; cross-tenant media access returns `404`.
  3. Simulated DB rollback after blob upload triggers compensating cleanup / orphan quarantine without corrupting DB metadata.
  4. `POST /integrity/verify` detects simulated missing or bit-flipped objects and flags `missing-file` / `digest-mismatch`.
  5. Per-organization storage quota rejects over-quota uploads cleanly (`413`/`422`).
- **Automated Test Requirements:** Contract tests against both `LocalBlobStore` and local S3-compatible mock/MinIO (upload, SHA-256 verify, bit-flip detection, rollback cleanup, quota rejection, non-raster attachment header verification, signed URL TTL enforcement).
- **Risks:** Large multipart uploads buffering in Node.js heap under concurrent traffic — enforce streaming size limits (8 MiB E1 / 15 MiB E3) and bounded upload concurrency.
- **Rollback Strategy:** `BLOB_BACKEND=local` switches back cleanly in dev/staging; S3 object versioning prevents accidental data loss during cutover.
- **Estimated Effort:** **4 – 6 engineering days**.

---

### Work Package `PF-06`: Audit and Operational Observability
- **Prerequisites:** `PF-04` and `PF-05` complete.
- **Exact Files & Modules Likely Affected:**
  - *New:* `server/audit/audit-service.ts`, `server/audit/hash-chain.ts`, `server/observability/health-router.ts`, `src/features/admin/GovernanceAuditPage.tsx`, `server/__tests__/audit-hash-chain.test.ts`.
  - *Modified:* `server/security.ts` (structured secret-safe audit/security log emitter), `server/dataset-atelier/router.ts` (remove 500-event cap; persist every domain + security event via `audit-service.ts`), `src/features/admin/admin-registry.ts` (activate `governance-audit` module for audit inspection while keeping M00/Gate Auth-2..4 invariants read-only locked), `src/features/admin/AdminDashboardShell.tsx`.
- **API & Schema Changes:**
  - Adds `GET /api/v1/orgs/:orgId/audit-events`, `POST /api/v1/orgs/:orgId/audit-events/verify-chain`, `GET /api/v1/health/live`, `GET /api/v1/health/ready` (checking DB + Object Storage connectivity without leaking secrets).
- **Acceptance Criteria:**
  1. Zero 500-event truncation; >10,000 events persist and paginate smoothly.
  2. Per-organization SHA-256 hash chain passes verification; simulated DB superuser tampering on any historical row is detected with exact broken `seq_id`.
  3. All authentication failures, cross-tenant denials, blind-review violation attempts, SoD blocks, break-glass grants, and exports appear in `audit_events` and structured stdout logs with zero leaked secrets/passwords/tokens.
- **Automated Test Requirements:** Hash-chain continuity & tamper detection tests, DB trigger immutability tests, pagination/filtering tests, secret-redaction log tests, readiness probe tests.
- **Risks:** Hash-chain write serialization contention on `audit_events` under very high write TPS — mitigated by locking a lightweight per-org `audit_chain_heads` row at transaction end (microsecond hold time; single controlled deployment load is orders of magnitude below contention threshold).
- **Rollback Strategy:** Observability/UI module can be toggled independently; `audit_events` append-only table remains forward-only and non-breaking.
- **Estimated Effort:** **4 – 5 engineering days**.

---

### Work Package `PF-07`: Migration, Recovery and Security Qualification
- **Prerequisites:** `PF-01` through `PF-06` complete and passing all unit/integration suites.
- **Exact Files & Modules Likely Affected:**
  - *New:* `scripts/migrate-local-to-pg.ts`, `scripts/verify-migration-parity.ts`, `scripts/apply-purged-tenant-tombstones.ts`, `server/__tests__/migration-and-recovery.test.ts`, `docs/architecture/production-foundation/PF-11_Security_Qualification_Report.md` (created only during PF-07 execution).
  - *Modified:* `scripts/test-runner.ts` (optionally include `server/__tests__` or add `npm run test:all` script so server tests are never missed in CI).
- **API & Schema Changes:** None (verification, migration tooling, and release qualification only).
- **Acceptance Criteria:**
  1. Full dry-run + live migration of seeded representative local dataset (multi-category garments, E1 originals/previews, E3 patterns, dual reviews, adjudications, graph layout, snapshots) passes 100% count, SHA-256, and manifest parity checks.
  2. Simulated PITR restore + purged-tenant tombstone check succeeds in staging with zero resurrected data.
  3. Every row in `PF-08_Security_Acceptance_Matrix.xlsx` transitions to `PASS` with linked automated test evidence; `npm audit` / `bun audit` reports 0 High/Critical CVEs.
  4. All 200 protected paths (`verify-tr01-protected-paths.mjs`) and all 15 immutable governance invariants remain 100% intact; Playwright visual verification confirms zero regressions across all 9 Dataset Atelier sub-modules.
- **Automated Test Requirements:** End-to-end migration + parity test, full `PF-08` security acceptance test suite, Playwright browser E2E test (login, org context, all 9 sub-modules, blind Reviewer A/B separate browser contexts, adjudication, snapshot/export), dependency audit gate.
- **Risks:** Overlooking server tests because `npm test` currently scans only `src/` — explicitly add unified `test:all` CI gate covering both `src/` (1,117+ tests) and `server/__tests__/` (31+ existing + all new PF security tests).
- **Rollback Strategy:** Follow `PF-06 §3` pre-cutover/post-cutover rollback playbook; retain 30-day encrypted archive of legacy `.patroner-local-data`.
- **Estimated Effort:** **5 – 7 engineering days**.

---

## 3. Effort Summary

| Work Package | Scope | Estimated Effort (1 Senior Eng) | Critical Path |
| :--- | :--- | :---: | :--- |
| **`PF-01`** | Identity & Session Foundation | 4 – 6 days | Yes |
| **`PF-02`** | Server-Side Authorization & Role Enforcement | 5 – 7 days | Yes |
| **`PF-03`** | Tenant Context & Multi-Tenant Isolation | 4 – 6 days | Yes |
| **`PF-04`** | PostgreSQL Persistence Adapter, RLS & Migrations | 7 – 9 days | Yes |
| **`PF-05`** | Object Storage & Content Integrity | 4 – 6 days | Parallel with `PF-04` |
| **`PF-06`** | Audit Hash-Chain & Operational Observability | 4 – 5 days | Yes |
| **`PF-07`** | Migration, Recovery & Security Qualification | 5 – 7 days | Yes |
| **Total Engineering Effort** | **Sequential (`1` engineer)** | **33 – 46 eng-days (~7 – 9 weeks)** | **With `PF-04`/`PF-05` parallel (`2` eng): ~29 – 40 calendar days (~6 – 8 weeks)** |

> **STOP GATE:** Zero application source modifications have been made. Execution of `PF-01` begins **only** after the Project Owner reviews this Phase 1 architecture package and resolves the open approval decisions listed in `PF-09 §3`.
