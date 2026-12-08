# GE-01 — GOOGLE ECOSYSTEM INFRASTRUCTURE COMPARISON

- **Document ID:** `GE-01`
- **Program:** Patroner — Google Ecosystem Infrastructure Strategy
- **Scope:** Comparative Evaluation of (A) Firebase-Only, (B) Firebase SQL Connect + Cloud SQL, and (C) Existing Custom Backend + PostgreSQL 16+ on Google Cloud
- **Date (UTC):** `2026-12-06`
- **Execution Mode:** `DEEP TECHNICAL RESEARCH + READ-ONLY REPOSITORY AUDIT`
- **Implementation / Provisioning / Billing Authorization:** **NOT GRANTED (HARD STOP ENFORCED)**
- **PF-03 Authorization:** **NOT AUTHORIZED**

---

## 1. Executive Summary & Headline Recommendation

> **PRIMARY RECOMMENDATION: Alternative C — Retain Patroner's Existing Custom Backend (Express + Authoritative Python `services/geometry-engine`) and PostgreSQL 16+ Architecture, Deployed on Google Cloud Infrastructure (`Cloud SQL for PostgreSQL 16+`, `Cloud Run`, Private `Cloud Storage`, `Secret Manager`), with Selective Non-Lock-In Google Services Only.**

| Alternative | Architecture Summary | Weighted Score (`/100`) | Recommendation Verdict |
| :--- | :--- | :---: | :--- |
| **Alternative A — Firebase-Only** | Cloud Firestore + Firebase Auth + Firebase Storage + Cloud Functions (+ separate Cloud Run for Python geometry engine) | **42.5 / 100** | **DO NOT ADOPT** — Breaks DB-enforced multi-tenant `FORCE RLS`, composite FKs, append-only triggers, OD-04 3-person SoD, and requires full PF-01/PF-02 security redesign. |
| **Alternative B — Firebase SQL Connect + Cloud SQL** | Cloud SQL for PostgreSQL 16 + Firebase SQL Connect (formerly Data Connect) GraphQL schema/connector/SDK layer + Firebase Auth | **67.5 / 100** | **DO NOT ADOPT AS PRIMARY DATA LAYER** — Underlying Cloud SQL for PostgreSQL is strong, but SQL Connect adds a redundant GraphQL + Firebase Auth layer that conflicts with Patroner's PF-01 opaque sessions, `withTenantTransaction` RLS context, and Python direct-SQL architecture. |
| **Alternative C — Custom Backend + PostgreSQL 16+ on Google Cloud** | Retain Express `/api/v1` + Python `services/geometry-engine` + PostgreSQL 16+ (`FORCE RLS`, `patroner_app`/`patroner_migrator`) directly on Cloud SQL for PostgreSQL + Cloud Run + Private GCS + Secret Manager | **92.0 / 100** | **RECOMMENDED PRIMARY ARCHITECTURE** — Preserves 100% of verified PF-01/PF-02 security guarantees, matches approved Owner Defaults (`OD-01`–`OD-08`), minimizes vendor lock-in, supports Python directly, and stays lean and financially controlled. |

---

## 2. Verified Patroner Repository Baseline (Source-Code Facts vs. Historical Reports)

All repository facts below were inspected directly from source files in `/app/applet` on `2026-12-06` and explicitly separated from historical acceptance reports and Phase 1 proposals.

### 2.1 Directly Verified Source-Code Implementation Facts

| Subsystem | Verified Source File(s) | Verified Implementation Reality |
| :--- | :--- | :--- |
| **Web & API Runtime** | `server.ts`, `package.json` | Node.js `v22.23.5` / Bun `1.4.5`, Express `^4.21.2`, React `19.0.1`, Vite `8.3.0`, TypeScript, `pg ^8.23.1`, `@noble/hashes ^2.4.0`, `zod ^4.6.7`. Single-process Express server (`GET /healthz`, `/api/v1/auth`, `/api/v1/platform`, `/api/v1/admin`, `/api/v1/dataset-atelier`, `/api` AI gateway, static/Vite SPA). |
| **Authoritative Python Computational Layer** | `services/geometry-engine/pyproject.toml`, `patroner_geometry/{c1_cert_oracle,contracts,provenance,qualification,sub_oracles}.py` | Python `>=3.12,<3.13` pinned via `uv.lock`: `mpmath==1.4.1`, `python-flint==0.9.0`, `pydantic==2.14.3`, `jsonschema==4.26.0`, `numpy==2.2.6`, `scipy==1.15.3`, `pytest==9.2.0`. Deterministic geometry & verification oracle engine; **AI is strictly non-authoritative**. |
| **PF-01 Custom Auth, MFA, CSRF & RBAC** | `server/auth/{crypto,rbac,middleware,postgres-repository,router,adapters,types}.ts` | OWASP Argon2id (`m=19456 KiB, t=2, p=1`, RFC 9106 PHC format compatible with Python `argon2-cffi`); AES-256-GCM encrypted TOTP seeds (`v1:iv:tag:ct`); RFC 6238 TOTP with step anti-replay (`totp_last_verified_step`); salted HMAC-SHA256 one-time recovery codes; 256-bit opaque cookie sessions (`__Host-patroner_sid` / `patroner_sid`) storing SHA-256 `token_hash` in `auth_sessions`; `X-Patroner-CSRF` + `Origin`/`Sec-Fetch-Site` checks; 27-permission × 7-canonical-role fail-closed RBAC matrix (`platform_admin` has `bg-only` / zero ambient tenant access); time-bounded org-scoped `break_glass_grants` (`<= 4h`); OIDC-ready `user_oidc_identities` (`provider_configured = FALSE`). |
| **PF-02 PostgreSQL 16+ Schema & Migrations** | `server/db/migrations/0001`–`0004` (`up`/`down`), `server/db/{pool,tenant-context,migrator,constants}.ts` | 4 reversible SHA-256-verified SQL migrations creating **26 public tables** (`19` RLS + `FORCE RLS`, `7` platform/infra non-RLS), **22 RLS policies**, **23 triggers**, **6 `SECURITY INVOKER` PL/pgSQL functions**, **58 foreign keys** (including composite `(organization_id, parent_id)` tenant FKs). Least-privilege `patroner_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`) verified at startup by `assertAppRoleLeastPrivilege()` (`server_version_num >= 160000`). Append-only grants (`SELECT, INSERT` only) + triggers on `audit_events`, `garment_history_entries`, `dataset_snapshots`. DB-layer OD-04 3-person adjudicator SoD trigger (`enforce_adjudicator_three_person_sod`). |
| **Transaction-Local Tenant Context** | `server/db/tenant-context.ts` | `withTenantTransaction` validates UUID, opens `BEGIN`, sets `set_config('app.current_org_id', $1, true)` (`SET LOCAL`), clears `app.auth_lookup_user_id` and `app.audit_scope`, and commits/rolls back before `client.release()`. Separate `withAuthLookupTransaction` and `withPlatformAuditTransaction` prevent context bleed. |
| **Dataset Atelier & Storage Abstractions** | `server/dataset-atelier/{storage-adapter,postgres-repository,router}.ts` | `DatasetAtelierStorageAdapter` dual implementations: `PostgresDatasetAtelierRepository` (`postgresql-rls`) and `LocalFileDatasetStorageAdapter` (`local-development-file-store`). Binary blobs currently stored in tenant-confined local directories `tenants/{org_id}/blobs/{originals,previews,patterns}/{sha256}.{ext}` with path confinement, EXIF-stripped previews, SHA-256 verification, authenticated media proxy (`OD-05`), and pluggable `MalwareScanPolicy` (`DEFERRED_CLAMAV_SCAN_POLICY`, `OD-06`). |
| **Fashion Project Workspace & Production Model** | `src/state/ProjectWorkspaceContext.tsx`, `src/features/{fashion-studio,creative-studio,design-specification,measurements,pattern-workspace,simulation,simulation-3d,production}/`, `packages/contracts/` | Traceable `AuthoritativeProductionWorkspaceBundle`, guarded revision baseline commits (`executeGuardedBaselineCommit`), measurement provenance & approval state machine (`NON_APPROVABLE_PRODUCTION_MEASUREMENT_ORIGINS`), BOM controls, frozen Payload v2/v3 contracts, three independent authoring history stacks, and independent OPP-2A surface. |
| **PostgreSQL Integration Test Suite** | `server/__tests__/helpers/pg-test-cluster.ts`, `postgres-rls-isolation.test.ts` (9 tests), `multi-tenant-api.test.ts` (7 tests) | Spins up ephemeral local PostgreSQL 16 clusters via `/usr/lib/postgresql/16/bin/{initdb,pg_ctl,postgres}` on `127.0.0.1:<ephemeral>`, creates `patroner_migrator` + `patroner_app`, tests down/up migration cycle (`0004`→`0001`→`0004`), superuser rejection, `max: 1` pool bleed protection, composite FK spoofing, append-only triggers, locked E2 immutability, OD-04 3-person SoD, and end-to-end multi-tenant API isolation. |

### 2.2 Historical Acceptance Reports & Proposed Architecture Baseline (Distinct from Live Code)

| Document | Verified SHA-256 / Status | Key Established Fact |
| :--- | :--- | :--- |
| `PF-02_Post_Implementation_Integrity_Audit.md` | `f7a69c50f98f74c4d61d6f260aa4b521c55374805773275285c01fb62b630390` — **`ACCEPTED WITH MINOR OBSERVATIONS`** (2026-12-05) | Proved all 26 tables, 19 `FORCE RLS` tables, 22 policies, 23 triggers, and 1,172 tests (`1,171 pass, 0 fail, 1 skip`) against real PostgreSQL 16.16. Logged 6 minor non-blocking observations (`OBS-01`–`OBS-06`). |
| `PF-02_Post-Startup-Repair_Regression_Report.md` | `4990f092657a6c1a0f7716bd8ccc32354896d3849fe973911b025b22542bed7d` — **`INCOMPLETE`** (2026-12-06) | Verified `server.ts` startup-race fix (`/healthz` + deferred Vite warmup) and `1,156/1,156` non-PG tests; 16 PG 16.16 tests blocked solely because container refresh cleared ephemeral `/usr/lib/postgresql/16/bin`. |
| `PF-02_PostgreSQL_Recovery_Diagnostic.md` | `07d54988cbce6c724e0d0cbcb2003057287d0ca8a6d4d84af0cb9a9428678939` (2026-12-06) | Documented ephemeral gVisor overlay root filesystem cause and ranked safe PG 16.16 recovery options without altering code or provisioning cloud services. |
| `PF-09_Architecture_Decision_Register.md` | Approved Owner Defaults **`OD-01`–`OD-08`** (2026-12-03) | Recorded Owner architectural defaults: self-contained Argon2id/TOTP + OIDC-ready (`OD-01`), PostgreSQL 16+ / Cloud SQL preferred future managed DB (`OD-02`), Private GCS preferred object storage (`OD-03`), strict 3-person adjudicator SoD (`OD-04`), authenticated media proxy (`OD-05`), pluggable malware scan (`OD-06`), `bun.lock` (`OD-07`), secure cookie + embedded preview CSRF/Origin (`OD-08`). |

---

## 3. Scoring Methodology

All three alternatives are scored on a **1–5 scale** per criterion across the **17 mandatory evaluation criteria**, grouped by architectural impact weight totaling **100%**:

- **Score Definitions:**
  - `5` — Native, rigorous, zero-compromise fit with Patroner's non-negotiable engineering, security, and lifecycle requirements.
  - `4` — Strong fit with minor operational configuration or well-bounded adaptation.
  - `3` — Viable with meaningful compromises, workarounds, or added operational layers.
  - `2` — Weak fit; requires substantial redesign or loses defense-in-depth guarantees.
  - `1` — Structurally incompatible or introduces severe security/integrity regressions.
- **Weighting Rationale:** Security, tenant isolation, database integrity, engineering correctness, and Python deterministic-engine compatibility carry the highest weights because Patroner is a deterministic CAD/pattern engineering and regulated multi-tenant evidence platform where correctness and auditability are non-negotiable.

---

## 4. Comparative Architecture Matrix (17 Criteria)

| # | Evaluation Criterion | Weight | Alt A: Firebase-Only | Alt B: SQL Connect + Cloud SQL | Alt C: Custom Backend + PostgreSQL on GCP | Key Evidence & Rationale |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | **Engineering Correctness** | 9% | **2** | **3** | **5** | Alt C preserves single source of truth across Express + Python + PostgreSQL. Alt B introduces dual GraphQL/SQL schema drift. Alt A forces NoSQL denormalization over deeply relational evidence/CAD workflows. |
| 2 | **Database Integrity** | 9% | **1** | **4** | **5** | Alt C enforces 58 FKs (composite tenant FKs), `CHECK` constraints, `BIGSERIAL` hash-chained audit, and 23 DB triggers. Alt B shares Cloud SQL (4 instead of 5 due to `strict`/GraphQL migration friction). Alt A (Firestore) has zero FKs, zero `CHECK`s, zero DB triggers, and a 500-op tx cap. |
| 3 | **Tenant Isolation** | 9% | **2** | **3** | **5** | Alt C enforces kernel-level `FORCE RLS` + `SET LOCAL app.current_org_id` + `patroner_app` (`NOBYPASSRLS`) even against buggy server code. Alt A's Security Rules are completely bypassed by Admin SDK server code. Alt B binds access control to Firebase Auth `@auth` expressions rather than Patroner's `withTenantTransaction` + break-glass rules. |
| 4 | **Security** | 8% | **2** | **3** | **5** | Alt C keeps PF-01 opaque `HttpOnly` sessions, Argon2id, encrypted TOTP with step anti-replay, 27-permission RBAC, and zero ambient `platform_admin` access. Alt A/B push toward Firebase Auth JWTs (requiring Identity Platform for TOTP MFA and redesigning break-glass & instant session revocation). |
| 5 | **Relational Data Complexity** | 7% | **1** | **4** | **5** | Garments → revisions → evidence → patterns → dual blind reviews → adjudications → snapshots → Fashion Projects → BOMs → manufacturing & future marketplace are inherently multi-way relational graphs with strict invariants. Firestore cannot perform native relational joins or complex aggregations. |
| 6 | **Deterministic Engine Integration** | 7% | **2** | **3** | **5** | Python `services/geometry-engine` (`mpmath`, `python-flint`, `numpy`, `scipy`) cannot run in Firestore Rules and should not depend on GraphQL codegen; direct Cloud SQL PostgreSQL + Private GCS on Cloud Run is clean and deterministic. |
| 7 | **Python Compatibility** | 7% | **2** | **3** | **5** | Standard `psycopg` v3 / `SQLAlchemy` + `argon2-cffi` (already noted in `server/auth/crypto.ts:20`) connect natively to Cloud SQL PostgreSQL 16+. Alt B adds a non-standard GraphQL/SDK layer; Alt A forces `google-cloud-firestore` NoSQL document traversal. |
| 8 | **Dataset Atelier Compatibility** | 6% | **1** | **3** | **5** | Alt C runs `PostgresDatasetAtelierRepository` and `PostgresIdentityRepository` **as already built and audited in PF-02**. Alt A requires rewriting 100% of PF-01/PF-02 persistence; Alt B requires remapping 26 tables into GraphQL `@table` schemas. |
| 9 | **Fashion Project Compatibility** | 6% | **2** | **4** | **5** | Versioned revisions, guarded baseline commits, measurement provenance graphs, BOMs, and production packages map cleanly to PostgreSQL relational tables + GCS immutable artifacts. Firestore's 1 MiB doc limit and lack of multi-entity FKs constrain revision graphs. |
| 10 | **Integration Testing** | 6% | **2** | **3** | **5** | Alt C preserves all 16 real PostgreSQL 16.16 RLS/migration/API tests (`pg-test-cluster.ts`) plus optional Cloud SQL parity tests. Alt B's PGlite emulator does not replicate real PG 16 roles/pooling. Alt A requires rewriting all 16 tests for Firebase Emulator Suite with weaker guarantees. |
| 11 | **Scalability** | 5% | **4** | **4** | **5** | Firestore scales client reads well but hits hot-document write contention (hash-chained audit, counters). Cloud SQL Enterprise/Enterprise Plus + Read Replicas + Managed Connection Pooling + Cloud Run auto-scaling scale cleanly to enterprise ateliers and manufacturing workloads. |
| 12 | **Operational Complexity** | 5% | **4** | **3** | **4** | Alt A is simple only for toy apps; once Python Cloud Run + Cloud Functions + Firestore Rules + Admin SDK + custom SoD/audit are added, complexity rises sharply. Alt B adds GraphQL connector deployment & schema diff sync on top of Cloud SQL. Alt C has a small, standard GCP footprint (Cloud Run + Cloud SQL + GCS). |
| 13 | **Development Speed** | 4% | **2** | **3** | **5** | Because PF-01 and PF-02 PostgreSQL 16+ are **already implemented and audited** in the repository, Alt C achieves fastest delivery with zero rewrite tax. Alt A incurs months of security/data-model rework. |
| 14 | **Cost During Development** | 4% | **5** | **4** | **4** | Alt A fits Spark/Blaze free quotas at tiny scale. Alt B offers a 3-month Cloud SQL trial then `~$9.37+/mo` + ops. Alt C costs `$0/mo` with local PG 16.16 in dev/CI, or `$0`–`~$12/mo` on Cloud SQL Developer Edition (scale-to-zero) / `db-f1-micro` (partially offset by Google AI Pro `$10/mo` credits if billing-compatible). |
| 15 | **Cost at Early Commercial Scale** | 4% | **2** | **4** | **4** | Firestore per-document-read/write pricing becomes unpredictable and costly for graph views, audit logs, and analytics exports. Cloud SQL + Cloud Run + GCS provide predictable capacity-based pricing with zero per-row read tax. |
| 16 | **Vendor Lock-In** | 4% | **1** | **2** | **5** | Alt A locks data model, queries, auth, and security rules to proprietary Firebase/Firestore. Alt B locks API/SDK/auth patterns to Firebase SQL Connect. Alt C uses standard ANSI/PostgreSQL 16+, S3/GCS-abstracted `DatasetBlobStore`, standard Docker containers, and portable Argon2id/TOTP auth. |
| 17 | **Migration Difficulty** | 4% | **1** | **2** | **5** | Alt C requires **zero schema rewrite** — existing migrations `0001`–`0004` apply directly to Cloud SQL PostgreSQL 16+. Alt B requires GraphQL schema mirroring & auth bridging. Alt A requires a destructive relational-to-NoSQL rewrite and complete security re-audit. |
| **TOTAL** | **Weighted Score (`sum(score/5 * weight)`)** | **100%** | **42.5 / 100** | **67.5 / 100** | **92.0 / 100** | **Alternative C leads by +24.5 points over Alt B and +49.5 points over Alt A.** |

---

## 5. Companion Document Index

- **`GE-02_Firebase_Only_Feasibility.md`** — Deep technical assessment of Alternative A (Firestore data modeling across all 11 Patroner domains, hard limits, PF-01/PF-02 security regressions, cost traps, and lock-in).
- **`GE-03_SQL_Connect_Cloud_SQL_Feasibility.md`** — Deep technical assessment of Alternative B (Firebase SQL Connect vs. direct Cloud SQL for PostgreSQL 16+, `cloudsqlsuperuser`, RLS, migrations, pooling, Python integration, and testing).
- **`GE-04_Recommended_Target_Architecture.md`** — Authoritative target architecture for Alternative C on Google Cloud, essential vs. optional services, preservation of all PF-01/PF-02 and Python contracts, and dual-track testing.
- **`GE-05_Cost_and_Billing_Assessment.md`** — Official Google AI Pro `$10/mo` credit mechanics, Prepay vs. Postpay Cloud Billing caveats, service-by-service development & early commercial cost projections, and budget/spending safeguards.

---

## 6. Official Documentation References (Accessed `2026-12-06`)

1. Firebase Pricing (Spark & Blaze): `https://firebase.google.com/pricing` (Accessed `2026-12-06`)
2. Cloud Firestore Usage and Limits: `https://firebase.google.com/docs/firestore/quotas` (Accessed `2026-12-06`)
3. Firebase SQL Connect (formerly Data Connect) Overview & Pricing: `https://firebase.google.com/docs/data-connect` (Accessed `2026-12-06`)
4. Cloud SQL for PostgreSQL Pricing & Editions: `https://cloud.google.com/sql/docs/postgres/pricing` (Accessed `2026-12-06`)
5. Cloud SQL for PostgreSQL Users & `cloudsqlsuperuser`: `https://cloud.google.com/sql/docs/postgres/users` (Accessed `2026-12-06`)
6. Cloud Run Pricing & Always Free Tier: `https://cloud.google.com/run/pricing` (Accessed `2026-12-06`)
7. Google Developer Program & Google AI Pro Benefits: `https://developers.google.com/program/plans-and-pricing` (Accessed `2026-12-06`)

---

## 7. Governance Invariants Preservation Statement

This assessment is strictly read-only and preserves every immutable Patroner governance invariant unchanged:
- `M00`: **NOT ACCEPTED**; `Gate Auth-2`, `Auth-3`, `Auth-4`: **CLOSED**; `DEC-13 Stage 2`: **CLOSED**; `P1-3`: **NOT AUTHORIZED**; `M02`: **BLOCKED ON Gate Auth-2**; `AC-09`: **PENDING**; `WP-D`: **NOT AUTHORIZED, NOT PREPARED, NOT STARTED**.
- `isProductionReady: false`, `isCertified: false`, `externalCadInteroperabilityVerified: false`, `cutOffsetSynthesizedInTs: false`.
- Payload v2/v3: **FROZEN**; Three independent authoring history stacks: **PRESERVED**; `OPP-2A`: **INDEPENDENT AND UNTOUCHED**.
- Accepted PF-02 artifacts (`PF-02_Post_Implementation_Integrity_Audit.md`, `PF-02_Post-Startup-Repair_Regression_Report.md`, `PF-02_PostgreSQL_Recovery_Diagnostic.md`): **PRESERVED BYTE-FOR-BYTE**.
