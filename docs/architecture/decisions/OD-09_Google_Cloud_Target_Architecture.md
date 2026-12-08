# OD-09 — GOOGLE CLOUD TARGET DEPLOYMENT ARCHITECTURE (ALTERNATIVE C)

- **Decision ID:** `OD-09`
- **Title:** Adopt Google Cloud as Patroner's Preferred Long-Term Deployment Platform While Retaining Existing Application, Python Computational, and PostgreSQL 16+ Architecture
- **Status:** **APPROVED BY PROJECT OWNER** (Architectural Direction Only — **Implementation, Infrastructure Provisioning, Billing Activation, and PF-03 Remain NOT AUTHORIZED**)
- **Approval Date (UTC):** `2026-12-08` *(Local: `2026-12-07`)*
- **Supersedes / Modifies:** **NONE** — Strictly supplements `OD-01` through `OD-08` (`docs/architecture/production-foundation/PF-09_Architecture_Decision_Register.md`), which remain unchanged.
- **Supporting Evidence Base:** `GE-01_Infrastructure_Comparison.md`, `GE-02_Firebase_Only_Feasibility.md`, `GE-03_SQL_Connect_Cloud_SQL_Feasibility.md`, `GE-04_Recommended_Target_Architecture.md`, `GE-05_Cost_and_Billing_Assessment.md`, `GE-06_Infrastructure_Readiness_Register.md`

---

## 1. Decision Statement

The Project Owner formally approves **Alternative C** from the Google Ecosystem Infrastructure Strategy (`GE-01`–`GE-05`, weighted score **`92.0 / 100`**):

> **Adopt Google Cloud as Patroner's preferred long-term deployment platform while retaining Patroner's existing custom application backend, authoritative Python computational layer, PF-01 custom identity/authorization architecture, and PF-02 PostgreSQL 16+ relational multi-tenant architecture.**

### 1.1 Approved Target Architecture Components (Pending Separate Implementation Authorization)

| Architectural Layer | Approved Target Choice | Existing Verified Repo Baseline Preserved |
| :--- | :--- | :--- |
| **Application API** | Existing **Express `/api/v1`** backend (`server.ts`) | Preserves `/healthz`, `/api/v1/auth`, `/api/v1/platform`, `/api/v1/admin`, `/api/v1/dataset-atelier`, `/api` AI gateway, and SPA serving without rewrite. |
| **Computational Authority** | Existing **Python services & geometry engine** (`services/geometry-engine` / future `services/fashion-engine`) | Preserves pinned Python `>=3.12,<3.13` (`mpmath`, `python-flint`, `pydantic`, `jsonschema`, `numpy`, `scipy`) as sole authoritative computational & verification oracle layer. AI remains strictly non-authoritative. |
| **Primary Relational Database** | **Cloud SQL for PostgreSQL 16+** (directly connected via Cloud SQL Auth Proxy / Private IP) | Preserves all **26** public tables, **19 `FORCE ROW LEVEL SECURITY`** tables, **22** RLS policies, **23** triggers, **6 `SECURITY INVOKER`** functions, **58** foreign keys, `patroner_app`/`patroner_migrator` role split, `withTenantTransaction`, and SHA-256 migrations `0001`–`0004`. Supplements `OD-02`. |
| **Application & Engine Compute** | **Google Cloud Run** (stateless OCI containers) | Runs Express Web/API container and IAM-isolated internal Python computational service with scale-to-zero in non-production and zero vendor-proprietary function lock-in. |
| **Private Asset Storage** | **Private Google Cloud Storage (GCS)** — **strictly subject to separate PF-03 authorization** | Preserves `DatasetBlobStore` / `DatasetAtelierStorageAdapter` abstraction, tenant-scoped keys (`tenants/{org_id}/...`), SHA-256 integrity, authenticated media proxy (`OD-05`), and pluggable `MalwareScanPolicy` (`OD-06`). Supplements `OD-03`. |
| **Secrets Management** | **Google Cloud Secret Manager** | Manages `PATRONER_AUTH_ENCRYPTION_KEY`, `PATRONER_DATABASE_URL`, and `PATRONER_MIGRATOR_DATABASE_URL` server-side via IAM workload identities; zero secrets in browser or repo. |
| **Development Environment** | **Google AI Studio** & Gemini-assisted engineering | Retains AI Studio development workflow while keeping server-side AI gateway (`server/ai-gateway.ts`) strictly non-authoritative for geometry, measurements, validation, and production approval. |
| **Authentication & Authorization** | Existing **Patroner PF-01 custom identity & authorization** | Preserves OWASP Argon2id (`@noble/hashes/argon2`, Python `argon2-cffi` compatible), AES-256-GCM encrypted TOTP with step anti-replay, salted recovery codes, SHA-256 hashed opaque `auth_sessions` (`HttpOnly` cookies), `X-Patroner-CSRF` + `Origin` checks, 27-permission × 7-role RBAC, org-scoped `break_glass_grants` (`<= 4h`), and OIDC-ready `user_oidc_identities`. Preserves `OD-01` & `OD-08`. |

---

## 2. Explicit Architectural Exclusions & Non-Duplication Rule

1. **Cloud Firestore is NOT adopted** as Patroner's primary database (`GE-02`, scored `42.5 / 100`). Firestore lacks foreign keys, `CHECK` constraints, database triggers, and `FORCE RLS` for server-side Admin SDK traffic, which would regress PF-02 tenant isolation, OD-04 3-person SoD, and append-only audit integrity.
2. **Firebase SQL Connect (formerly Data Connect) is NOT adopted** as Patroner's primary data-access layer (`GE-03`, scored `67.5 / 100`). It introduces a redundant GraphQL + Firebase Auth layer that conflicts with PF-01 opaque sessions, `withTenantTransaction` (`SET LOCAL app.current_org_id`), and direct Python `psycopg` transactions.
3. **Firebase Authentication is NOT adopted** as Patroner's primary identity authority (`GE-02`). Future enterprise SSO (Google Workspace / OIDC / SAML) integrates via Patroner's existing `user_oidc_identities` table (`OD-01`) only when explicitly authorized.
4. **No Duplicate Backend or Database Layers:** Do not introduce duplicate backend frameworks, secondary databases, or redundant data-access proxies without a demonstrated, formally approved engineering requirement.

---

## 3. Preservation of Existing Decisions (`OD-01` through `OD-08`)

`OD-09` strictly **supplements** `OD-01`–`OD-08` and leaves every prior Project Owner decision intact:

- **`OD-01` (Identity Provider Strategy):** Preserved unchanged — self-contained Argon2id + TOTP MFA + OIDC-ready schema.
- **`OD-02` (PostgreSQL Hosting Target):** Reinforced — PostgreSQL 16+ on Cloud SQL confirmed as preferred managed target (still **NOT** provisioned).
- **`OD-03` (Object Storage Provider):** Reinforced — Private GCS confirmed as preferred target (deferred to **PF-03**, still **NOT** provisioned).
- **`OD-04` (Strict 3-Person Adjudicator SoD):** Preserved unchanged at both Express and PostgreSQL trigger layers.
- **`OD-05` (Media Delivery Mechanism):** Preserved unchanged — authenticated Express media proxy.
- **`OD-06` (Malware Scanning Interface):** Preserved unchanged — pluggable `MalwareScanPolicy`, ClamAV deferred.
- **`OD-07` (Lockfile Standardization):** Preserved unchanged — `bun.lock` authoritative; no competing `package-lock.json`.
- **`OD-08` (Session Cookie & Embedded Preview Mode):** Preserved unchanged — `HttpOnly; Secure; SameSite=Lax` in standalone production and `SameSite=None; Partitioned` + strict `Origin`/`X-Patroner-CSRF` in embedded preview mode.

---

## 4. Non-Provisioning & Billing Safeguard Mandate

Recording `OD-09` grants **ZERO** authorization to create cloud projects, activate billing, provision Cloud SQL/Cloud Run/GCS, alter code/migrations/RLS policies, migrate data, or begin PF-03.

Before any future implementation gate is authorized:
1. All blocking prerequisites tracked in **`GE-06_Infrastructure_Readiness_Register.md`** (including closing the `PF-02R` local/CI PostgreSQL 16.16 regression gate and verifying Cloud Billing Prepay/Postpay rules and Cloud SQL Enterprise vs. Developer Edition PG 16 role support) must be resolved.
2. Multi-threshold Cloud Billing Budgets (`$20/mo` dev cap with `25%/50%/80%/100%` alerts), Cloud Run `--max-instances` caps, and Cloud SQL edition locks (`GE-05`, `GE-06`) must be approved and configured prior to provisioning.
3. Promotional Google AI Pro credits (`$10/mo` via AI Studio Prepay billing) must **never** be assumed to cover every Google Cloud infrastructure service without live console verification.

---

## 5. Immutable Governance Invariants Preserved

- `M00`: **NOT ACCEPTED**; `Gate Auth-2`, `Auth-3`, `Auth-4`: **CLOSED**; `DEC-13 Stage 2`: **CLOSED**; `P1-3`: **NOT AUTHORIZED**; `M02`: **BLOCKED ON Gate Auth-2**; `AC-09`: **PENDING**; `WP-D`: **NOT AUTHORIZED, NOT PREPARED, NOT STARTED**.
- `isProductionReady: false`, `isCertified: false`, `externalCadInteroperabilityVerified: false`, `cutOffsetSynthesizedInTs: false`.
- Payload v2/v3: **FROZEN**; Three independent authoring history stacks: **PRESERVED**; `OPP-2A`: **INDEPENDENT AND UNTOUCHED**.
- Accepted PF-02 evidence artifacts (`PF-02_Post_Implementation_Integrity_Audit.md`, `PF-02_Post-Startup-Repair_Regression_Report.md`, `PF-02_PostgreSQL_Recovery_Diagnostic.md`): **PRESERVED BYTE-FOR-BYTE**.
