# GE-04 — RECOMMENDED TARGET ARCHITECTURE (GOOGLE CLOUD INFRASTRUCTURE)

- **Document ID:** `GE-04`
- **Program:** Patroner — Google Ecosystem Infrastructure Strategy
- **Recommended Strategy:** Alternative C — Retain Patroner's Existing Custom Backend (Express + Authoritative Python `services/geometry-engine`) & PostgreSQL 16+ Architecture, Deployed Directly on Google Cloud Infrastructure
- **Date (UTC):** `2026-12-06`
- **Authorization Status:** Read-Only Research & Architecture Proposal — **NOT YET FORMALLY APPROVED; NO IMPLEMENTATION / NO PROVISIONING**
- **PF-03 Authorization:** **NOT AUTHORIZED**

---

## 1. Architectural Thesis & Separation of Existing Implementation vs. Proposed Target

This document explicitly distinguishes what is **already implemented and verified in the Patroner repository** from what is **proposed for future Google Cloud deployment** upon explicit Project Owner authorization.

| Layer | Existing Verified Implementation (In Repo Today) | Proposed Target Google Cloud Deployment (Requires Owner Approval) |
| :--- | :--- | :--- |
| **Web Frontend & API Server** | React `19.0.1` + Vite `8.3.0` SPA served by Express `^4.21.2` (`server.ts`, port `3000`, `/healthz`, `/api/v1/auth`, `/api/v1/platform`, `/api/v1/admin`, `/api/v1/dataset-atelier`, `/api` AI gateway). | **Google Cloud Run** service (`patroner-web-api`, stateless container serving `dist/` + Express `/api/v1`, true scale-to-zero in dev/staging, `min-instances >= 1` only in commercial production). |
| **Authoritative Python Computational Layer** | `services/geometry-engine` (Python `>=3.12,<3.13`, `mpmath==1.4.1`, `python-flint==0.9.0`, `pydantic==2.14.3`, `jsonschema==4.26.0`, `numpy==2.2.6`, `scipy==1.15.3`, `pytest==9.2.0`). Runs locally via `uv`/`pytest`; not yet deployed as an HTTP/RPC service. | Dedicated internal **Google Cloud Run** service (`patroner-geometry-engine` / future `services/fashion-engine`, IAM-authenticated service-to-service ingress only, never public) connecting directly to Cloud SQL (`psycopg` v3) and Private GCS. |
| **Relational System of Record** | PostgreSQL 16+ schema (`0001`–`0004` migrations: **26 tables**, **19 `FORCE RLS` tables**, **22 policies**, **23 triggers**, **6 `SECURITY INVOKER` functions**, **58 FKs**), `PostgresIdentityRepository`, `PostgresDatasetAtelierRepository`, `withTenantTransaction`. Currently `PATRONER_DATABASE_URL` is unset in AI Studio preview (local dev file adapter active). | **Cloud SQL for PostgreSQL 16+** (aligns with approved Owner Default **`OD-02`**). Direct PostgreSQL connection via **Cloud SQL Auth Proxy** / Cloud Run native Unix socket (`/cloudsql/<PROJECT>:<REGION>:<INSTANCE>`) or VPC Private IP. **Single relational database authority** (no Firestore, no redundant SQL Connect GraphQL layer). |
| **Identity, Sessions, MFA & RBAC** | Self-contained PF-01 implementation (`server/auth/*`): Argon2id (`@noble/hashes/argon2`), AES-256-GCM TOTP with step anti-replay, HMAC-SHA256 recovery codes, SHA-256 hashed opaque `auth_sessions`, `HttpOnly` cookies, `X-Patroner-CSRF` + `Origin` checks, 27-permission × 7-role RBAC, org-scoped `break_glass_grants` (`<= 4h`), OIDC-ready `user_oidc_identities` (`OD-01`). | **Retained 100% unchanged as authoritative identity plane.** No migration to Firebase Authentication as primary identity store. Future enterprise SSO (Google Workspace / SAML / OIDC) plugs into the existing `user_oidc_identities` table (`OD-01`) when separately authorized. |
| **Private Binary Object Storage** | Tenant-confined local disk (`tenants/{org_id}/blobs/{originals,previews,patterns}/{sha256}.{ext}`) behind `DatasetAtelierStorageAdapter`, EXIF-stripped previews, SHA-256 verification, authenticated Express media proxy (`OD-05`), and pluggable `MalwareScanPolicy` (`OD-06`). | **Private Google Cloud Storage (GCS)** buckets (aligns with approved Owner Default **`OD-03`**), introduced only when **PF-03** is separately authorized. Preserves tenant-scoped prefixing (`tenants/{org_id}/...`), zero public bucket access, authenticated media proxy (`OD-05`), quarantine bucket/prefix + malware scan hook (`OD-06`), and S3/GCS-portable `DatasetBlobStore` port. |
| **Secrets & Configuration** | Environment variables (`PATRONER_AUTH_ENCRYPTION_KEY`, `PATRONER_EMBEDDED_PREVIEW_MODE`, etc.); `PATRONER_DATABASE_URL` and `PATRONER_MIGRATOR_DATABASE_URL` unset. | **Google Cloud Secret Manager** injected at runtime into Cloud Run revisions (never committed to repo, never exposed to browser). Separate runtime (`patroner_app`) and migrator (`patroner_migrator`) secret credentials. |
| **AI Capabilities (Non-Authoritative)** | Server-side `/api` AI Gateway (`server/ai-gateway.ts`) using `@google/genai`. Strict domain invariant: `ai_suggestions.authority = 'AI_SUGGESTION_NON_AUTHORITATIVE'` and `technical_patterns` `CHECK (NOT (classification = 'ai-generated-reconstruction' AND is_e3_ground_truth = TRUE))`. | Retain server-side `/api` AI Gateway on Cloud Run (using Gemini API / Vertex AI strictly for non-authoritative suggestions and creative ideation). **AI never becomes authority for geometry, measurements, validation, or production approval.** |

---

## 2. Essential vs. Optional vs. Excluded Google Ecosystem Services

To prevent architectural bloat and vendor lock-in, every Google Cloud / Firebase service is classified strictly:

| Classification | Service | Role in Patroner Target Architecture | Lock-In & Portability Assessment |
| :--- | :--- | :--- | :--- |
| **ESSENTIAL (Core)** | **Cloud SQL for PostgreSQL 16+** | Single relational system of record (Identity, Tenancy, Dataset Atelier, Fashion Projects, Manufacturing, future Commerce). | **Very Low Lock-In** — Standard PostgreSQL 16 SQL, `FORCE RLS`, triggers, `pg_dump` / `pg_restore` portable to any cloud or on-prem Postgres. |
| **ESSENTIAL (Core)** | **Google Cloud Run** | Hosts stateless `patroner-web-api` (Node/Express + SPA) and internal `patroner-geometry-engine` (Python 3.12 + `mpmath`/`python-flint`/`scipy`) containers with true scale-to-zero. | **Very Low Lock-In** — Standard OCI/Docker containers runnable on any Kubernetes, Fly.io, AWS ECS, or on-prem host. |
| **ESSENTIAL (Deferred to PF-03)** | **Private Google Cloud Storage (GCS)** | Tenant-partitioned immutable object storage for E1 evidence, EXIF-stripped previews, E3 technical patterns, 3D/CAD artifacts, and production packages (`OD-03`). | **Low Lock-In** — Accessed exclusively behind Patroner's `DatasetBlobStore` abstraction (GCS API or S3-compatible interoperability). |
| **ESSENTIAL (Core)** | **Google Cloud Secret Manager & Cloud IAM** | Least-privilege workload service accounts, secret storage/rotation for `patroner_app`, `patroner_migrator`, and `PATRONER_AUTH_ENCRYPTION_KEY`. | **Low Lock-In** — Standard env-var/secret-mount injection; zero application SDK coupling required. |
| **ESSENTIAL (Operations)** | **Cloud Logging, Cloud Monitoring & Billing Budgets** | Structured request/audit log ingestion (`requestId`), error alerting, Cloud SQL connection/CPU/disk alerts, and strict billing threshold notifications. | **Low Lock-In** — Standard JSON `stdout`/`stderr` structured logging. |
| **OPTIONAL (Additive Only)** | **Cloud Armor / Firebase App Check** | Optional edge WAF / reCAPTCHA Enterprise attestation on public endpoints (`/api/v1/auth/login`) to block automated credential stuffing. Strictly additive; never replaces PF-01 auth/CSRF/Origin. | **Low Lock-In** — Edge/middleware layer removable without schema or auth impact. |
| **OPTIONAL (Additive Only)** | **Firebase Hosting or Cloud CDN** | Optional static edge caching in front of Cloud Run if global static latency becomes a bottleneck later. Not needed during development. | **Low Lock-In** — Pure HTTP reverse-proxy/CDN layer. |
| **EXCLUDED (Do Not Adopt)** | **Cloud Firestore** | Rejected (`GE-02`): no FKs, no `FORCE RLS` for Admin SDK, 1 MiB doc / 500-op tx limits, hot-doc audit contention, high lock-in. | Avoids severe lock-in and PF-02 regression. |
| **EXCLUDED (Do Not Adopt)** | **Firebase Authentication (as Primary IdP)** | Rejected (`GE-02`): conflicts with PF-01 opaque sessions, Argon2id `argon2-cffi` parity, custom TOTP step anti-replay, and 27-permission break-glass RBAC. | Avoids Identity Platform lock-in while keeping `user_oidc_identities` ready for optional SSO (`OD-01`). |
| **EXCLUDED (Do Not Adopt)** | **Firebase SQL Connect (Data Connect)** | Rejected (`GE-03`): redundant GraphQL + Firebase Auth proxy over Cloud SQL that creates schema drift and impedes Python direct-SQL transactions. | Avoids redundant proxy layer and per-op metering. |
| **EXCLUDED (Do Not Adopt)** | **Cloud Functions (for Core Backend)** | Rejected: splitting Express `/api/v1` and Python scientific libraries (`python-flint`/`scipy`) into micro-functions increases cold-start and packaging complexity compared to Cloud Run. | Cloud Run handles both Node and Python cleanly with identical serverless billing. |

---

## 3. Preserving Every Non-Negotiable Security, Database & Domain Contract

### 3.1 PostgreSQL Role Isolation & Bootstrap Protocol on Cloud SQL

1. **Bootstrap (`cloudsqlsuperuser`, out-of-band admin session only — never stored in Cloud Run runtime):**
   - Creates `patroner_migrator` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`).
   - Creates `patroner_app` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`).
   - Creates database `patroner` owned by `patroner_migrator` and sets `ALTER SCHEMA public OWNER TO patroner_migrator`.
2. **Migration Execution (Isolated Cloud Run Job or CI/CD Job using `PATRONER_MIGRATOR_DATABASE_URL`):**
   - Executes `runMigrationsUp()` (`server/db/migrator.ts`) as `patroner_migrator` with SHA-256 checksum validation.
   - Executes `grantLeastPrivilegeAppPermissions(migratorPool, 'patroner_app')` (`server/db/pool.ts:114–164`), ensuring `patroner_app` holds:
     - `SELECT, INSERT, UPDATE, DELETE` on mutable operational tables.
     - `SELECT, INSERT` **ONLY** on append-only tables (`audit_events`, `garment_history_entries`, `dataset_snapshots`) — plus future `OBS-01` hardening on `purged_organizations_tombstone`.
     - **ZERO** DDL privileges and **ZERO** access to `schema_migrations` (`42501`).
3. **Runtime Application Enforcement (`patroner-web-api` & `patroner-geometry-engine` using `PATRONER_DATABASE_URL`):**
   - Startup executes `assertAppRoleLeastPrivilege(pool)` (`server/db/pool.ts:83–103`), failing closed if `server_version_num < 160000`, `rolsuper = true`, or `rolbypassrls = true`.
   - Every tenant database read/write executes inside `withTenantTransaction` (`BEGIN; SELECT set_config('app.current_org_id', $1, true); ... COMMIT/ROLLBACK;`) enforced by `FORCE ROW LEVEL SECURITY` on all 19 tenant-isolated tables.
   - Python `services/geometry-engine` implements an identical context manager (`with_tenant_transaction(conn, org_id, user_id)`) connecting as `patroner_app` (or a dedicated least-privilege `patroner_engine` role with `NOSUPERUSER NOBYPASSRLS`) so both TypeScript and Python obey the exact same PostgreSQL kernel-enforced RLS policies and triggers.

### 3.2 Protecting Fashion Project, Deterministic Geometry & Governance Contracts

- **Deterministic Python Authority:** All future pattern drafting, offset synthesis, grading, C1 certification oracles (`c1_cert_oracle.py`), and sub-oracles (`sub_oracles.py`) remain strictly inside Python `services/geometry-engine`. `cutOffsetSynthesizedInTs: false` remains permanently enforced.
- **Traceable Revisions & Provenance:** Future Fashion Project tables (`fashion_projects`, `project_revisions`, `measurement_provenance_records`, `bom_revisions`, `production_packages`) follow the exact PF-02 relational pattern: mandatory `organization_id UUID NOT NULL`, composite `(organization_id, parent_id)` FKs, `ENABLE + FORCE ROW LEVEL SECURITY`, `trg_immutable_org_id`, and immutable GCS artifact SHA-256 references.
- **Preserved Frontend & Contract Invariants:** Frozen Payload v2/v3 schemas (`packages/contracts/`), three independent authoring history stacks, and independent `OPP-2A` remain completely untouched by infrastructure deployment.

---

## 4. Environment Topology & Dual-Track Reproducible Testing

| Environment | Database Target | Compute | Object Storage | Isolation & Safety Rule |
| :--- | :--- | :--- | :--- | :--- |
| **Local / CI Qualification (Track 1 — Authoritative)** | Ephemeral real **PostgreSQL 16.16** (`pg-test-cluster.ts` in local container/workstation or GitHub Actions `postgres:16.16` service container) | Local Node/Bun + Python `pytest` | Local temp directory | Runs **all 16** PostgreSQL isolation/API tests including destructive `down`/`up` (`0004`→`0001`→`0004`) and superuser rejection. Zero cloud spend. |
| **Development (Cloud, when authorized)** | Dedicated **Cloud SQL for PostgreSQL 16+** dev instance (Developer Edition if PG 16 + custom roles verified, otherwise Enterprise `db-f1-micro`) | Cloud Run (`patroner-web-api-dev`, scale-to-zero) | Private GCS dev bucket (`PF-03`) | Separate GCP project or strictly isolated instance/secrets from staging/prod. Destructive tests **NEVER** pointed here. |
| **Cloud Parity Test DB (Track 2 — Optional)** | Dedicated disposable Cloud SQL test DB (strictly separate from dev/staging/prod) | CI test runner via Cloud SQL Auth Proxy | Dedicated ephemeral test prefix | Must fail closed unless DB name/sentinel verifies `patroner_ci_test` identity; verifies Cloud SQL `cloudsqlsuperuser` + TLS + pooling parity without weakening Track 1. |
| **Staging & Future Production** | Dedicated **Cloud SQL Enterprise / Enterprise Plus** (Regional HA + Automated Daily Backups + PITR in prod) | Cloud Run (VPC Private IP / Auth Proxy, IAM-isolated Python service) | Private GCS (Uniform Bucket-Level Access, versioning, CMEK optional) | Separate GCP projects (`patroner-staging`, `patroner-prod`), separate Cloud Billing alerts, audited release promotion via Cloud Run migration jobs. |

---

## 5. Phased Adoption Roadmap (All Steps Subject to Explicit Project Owner Authorization)

1. **Gate 0 (Current State — Documentation & Pre-Requisites):** Complete Project Owner review of `GE-01`–`GE-05`; close the `PF-02R` PostgreSQL 16.16 regression gate (`16/16` tests passing on local PG 16.16 or GitHub Actions); remediate minor PF-02 audit observations (`OBS-01`–`OBS-05`, including standalone CLI migrator runner).
2. **Gate 1 (Billing & Sandbox Verification — Upon Owner Approval):** Verify Google Cloud Billing account compatibility (Prepay vs. Postpay, see `GE-05`), set hard budget alerts, and verify Cloud SQL Developer Edition vs. Enterprise PostgreSQL 16 + custom role creation in a dedicated non-production dev project.
3. **Gate 2 (Managed Dev PostgreSQL Dry-Run — Upon Owner Approval):** Provision dev Cloud SQL PostgreSQL 16+ instance, run `0001`–`0004` via `patroner_migrator`, verify `assertAppRoleLeastPrivilege` + `verifyRlsEnforcement` (`19/19` tables, `22/22` policies) as `patroner_app`, and test local-to-PG migration dry-run (`scripts/migrate-local-to-pg.ts`).
4. **Gate 3 (PF-03 Object Storage & Media Delivery — Separate Authorization Required):** Implement `DatasetBlobStore` GCS adapter (`OD-03`) with tenant-scoped object keys, quarantine workflow, and authenticated media proxy (`OD-05`), keeping local disk adapter for offline dev/tests.
5. **Gate 4 (Cloud Run Compute & Python Service Integration — Separate Authorization Required):** Containerize Express + SPA and Python `services/geometry-engine` on Cloud Run connected over Private IP / Cloud SQL Auth Proxy.

---

## 6. Assumptions, Risks & Unresolved Decisions Requiring Owner Approval

### 6.1 Explicit Assumptions (Not Yet Verified Against Live GCP Console)
- **A-01:** Target region will likely be `europe-west3` (matching current AI Studio preview deployment region) or `us-central1` (lowest GCP pricing / GCS free-tier eligibility). Region choice impacts both latency and free-tier eligibility.
- **A-02:** Cloud SQL Developer Edition scale-to-zero instance supports PostgreSQL 16+ custom non-superuser roles (`patroner_app` / `patroner_migrator`) and `FORCE RLS` — **must be empirically verified before relying on it for dev** (fallback: Cloud SQL Enterprise `db-f1-micro` or local PG 16.16).

### 6.2 Key Architecture Decisions Requiring Project Owner Sign-Off
- **DEC-GE-01:** Formally approve **Alternative C** (Custom Express + Python + PostgreSQL 16+ directly on Google Cloud) and formally reject Alternative A (Firebase-Only) and Alternative B (Firebase SQL Connect as primary data layer).
- **DEC-GE-02:** Confirm preferred GCP deployment region (`europe-west3` vs. `us-central1`) weighing European data residency/latency against US-only GCS/Cloud Run free-tier allowances.
- **DEC-GE-03:** Confirm whether development uses local/CI PostgreSQL 16.16 (`$0/mo`) until PF-03, or provisions a dedicated Cloud SQL dev instance immediately after billing safeguards (`GE-05`) are approved.
- **DEC-GE-04:** Confirm whether optional Firebase App Check (reCAPTCHA Enterprise on `/api/v1/auth/login`) is desired for future public deployments.

---

## 7. Official Documentation References (Accessed `2026-12-06`)

1. Cloud SQL for PostgreSQL Connect from Cloud Run: `https://cloud.google.com/sql/docs/postgres/connect-run` (Accessed `2026-12-06`)
2. Cloud SQL Auth Proxy Overview: `https://cloud.google.com/sql/docs/postgres/sql-proxy` (Accessed `2026-12-06`)
3. Cloud SQL for PostgreSQL Users & Roles (`cloudsqlsuperuser`): `https://cloud.google.com/sql/docs/postgres/users` (Accessed `2026-12-06`)
4. Cloud Run Service-to-Service Authentication (IAM): `https://cloud.google.com/run/docs/authenticating/service-to-service` (Accessed `2026-12-06`)
5. Cloud Storage Uniform Bucket-Level Access & Private Buckets: `https://cloud.google.com/storage/docs/uniform-bucket-level-access` (Accessed `2026-12-06`)
6. Secret Manager with Cloud Run: `https://cloud.google.com/run/docs/configuring/services/secrets` (Accessed `2026-12-06`)
