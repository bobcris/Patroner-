# PF-09 — ARCHITECTURE DECISION REGISTER (PRODUCTION FOUNDATION)

- **Document ID:** `PF-09`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture Decisions & Owner Approval Queue
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Design Only)

---

## 1. Architecture Decision Summary (`PF-ADR-001` – `PF-ADR-012`)

| ADR ID | Decision Title | Proposed Choice | Status | Owner Sign-Off Needed? |
| :--- | :--- | :--- | :--- | :---: |
| **`PF-ADR-001`** | Multi-Tenant Data Model on Single Controlled Deployment | Shared PostgreSQL schema with mandatory `organization_id` + composite FKs + PostgreSQL `FORCE ROW LEVEL SECURITY` (`app.current_org_id`), deployed initially as one controlled Patroner instance (`org_patroner_atelier`). | Proposed (Aligned with Approved Multi-Tenant Strategy) | Confirm |
| **`PF-ADR-002`** | Primary Authentication & Session Transport | Server-managed opaque sessions (`SHA-256` hashed in PostgreSQL `auth_sessions`) + `Argon2id`/`scrypt` credentials + TOTP MFA + OIDC federation table; `HttpOnly; Secure; SameSite=Lax` cookie for standard deployment (`SameSite=None; Partitioned` or in-memory Bearer + `HttpOnly` refresh strictly for embedded iframe preview). | **PENDING OWNER DECISION** | **YES** |
| **`PF-ADR-003`** | Cryptographic Reviewer A / Reviewer B Blind Isolation | Replace client `?viewerRole=` & `setViewerRole` with distinct user accounts bound via `review_assignments.{reviewer_a,reviewer_b}_user_id` (`CHECK a <> b`), server SQL/repository draft filtering, SoD adjudicator lock, and denial of `/export`, `/ai-suggestions`, and E3 patterns during open reviews. | Proposed (Mandatory Security Baseline) | Confirm |
| **`PF-ADR-004`** | Production Relational Database Engine | **PostgreSQL 16+** (aligned with `ADR-001` / `ADR-002` target Python engine), retaining async-wrapped `LocalFileDatasetStorageAdapter` for local offline development and `node:test`. | Proposed (Hosting Provider Pending) | **YES (Hosting)** |
| **`PF-ADR-005`** | Production Object Storage & Key Namespacing | Private S3-compatible object storage (GCS / S3 / R2 / MinIO) with strict tenant-scoped content-addressed keys `tenants/{org_id}/datasets/{ds_id}/{bucket}/{sha256}.{ext}` — zero cross-tenant blob deduplication. | Proposed (Provider Pending) | **YES (Provider)** |
| **`PF-ADR-006`** | Async Storage Abstraction Evolution | Refactor synchronous `DatasetAtelierStorageAdapter` into two composable async ports (`DatasetAtelierRepository` + `DatasetBlobStore`) with dual-adapter contract test suite. | Proposed | Confirm |
| **`PF-ADR-007`** | Concurrency Control & Idempotency | Optimistic concurrency (`record_version` / `If-Match` → `409 VERSION_CONFLICT`), `SELECT ... FOR UPDATE` category ID counters, and `idempotency_keys` SHA-256 payload binding (`DOS-02-R1`, `DOS-02-R3`). | Proposed (Normative `ADR-001` / `DOS-02`) | Confirm |
| **`PF-ADR-008`** | Tamper-Evident Append-Only Audit Ledger | Unbounded PostgreSQL `audit_events` table protected by `BEFORE UPDATE OR DELETE` trigger + `patroner_app` grant restriction + per-org SHA-256 hash chain, replacing the 500-event `store.json` slice. | Proposed (Mandatory Security Baseline) | Confirm |
| **`PF-ADR-009`** | Media Serving & Non-Raster Pattern Security | Authenticated backend proxy or short-lived (`<= 60s`) pre-signed URLs; `Cache-Control: private, no-store` on originals & E3 patterns; non-raster patterns (SVG/PDF/DXF/AI) ALWAYS `application/octet-stream` + `Content-Disposition: attachment` + `nosniff`. | Proposed (Preserves & Hardens Current Baseline) | Confirm |
| **`PF-ADR-010`** | Addendum v4.1 Bridge Posture (Express Now, Python-Compatible Schema) | Implement `PF-01`–`PF-07` in existing Express/TypeScript server to unblock PGQ-001 securely without rewriting UI, while keeping PostgreSQL schema, UUIDs, RFC 8785 manifests, and `/api/v1` contracts 100% compatible with future Python `services/fashion-engine` (`ADR-001`) without moving any CAD/geometry math into TypeScript. | Proposed | **YES** |
| **`PF-ADR-011`** | Lockfile & Dependency Audit Standardization | Resolve `GAP-07` (`ENOLOCK`) by committing a single authoritative lockfile (`package-lock.json` or formalizing `bun.lock` + `bun audit` CI gate) before adding `pg` or S3 SDK in `PF-04`/`PF-05`. | **PENDING OWNER DECISION** | **YES** |
| **`PF-ADR-012`** | Strict Adjudicator Separation of Duties Policy | Enforce `adjudicator_user_id NOT IN (reviewer_a_user_id, reviewer_b_user_id)` by default on `PGQ-001` (`organizations.strict_adjudicator_sod = true`), requiring at least 3 distinct human accounts for full qualification adjudication (or explicit org-level override for small 2-person test workshops). | **PENDING OWNER DECISION** | **YES** |

---

## 2. Detailed Key Decision Rationale

### `PF-ADR-001`: Shared PostgreSQL Schema + RLS vs. Database-Per-Tenant
- **Options Considered:** (A) Separate DB instance per tenant; (B) Separate Postgres schema per tenant; (C) Shared normalized schema with mandatory `organization_id`, composite foreign keys, and `FORCE ROW LEVEL SECURITY`.
- **Decision:** **Option C**. Separate DBs/schemas introduce severe migration fan-out and operational overhead for an initial single controlled deployment, while Shared Schema + `FORCE RLS` + composite FKs achieves strong kernel-level isolation, trivial backups, and clean scaling to hundreds of ateliers.

### `PF-ADR-002`: Opaque DB-Backed Sessions vs. Stateless JWTs & External IdP
- **Options Considered:** (A) Stateless JWTs in `localStorage`; (B) Mandatory external IdP (Firebase Auth / Auth0 / Clerk) from Day 1; (C) Server-managed opaque sessions (`SHA-256` hash in PostgreSQL) with pluggable `user_identities` OIDC federation.
- **Decision:** **Option C**. Eliminates `localStorage` XSS token theft, guarantees instantaneous revocation on offboarding/suspension, incurs zero external vendor lock-in or cost in Phase 1, and preserves clean plug-in support for Google Workspace / OIDC / Firebase Auth whenever authorized.

### `PF-ADR-005`: Tenant-Scoped Object Keys vs. Global Content-Addressed Deduplication
- **Options Considered:** (A) Global `{bucket}/{sha256}.{ext}` (current local prototype); (B) Tenant-scoped `tenants/{org_id}/datasets/{ds_id}/{bucket}/{sha256}.{ext}`.
- **Decision:** **Option B**. Global deduplication creates cross-tenant file-existence side channels and dangerous reference-counting bugs during tenant purge. Intra-dataset deduplication within a tenant's prefix captures the practical benefit safely.

### `PF-ADR-010`: Reconciling Express Backend Work with `Addendum v4.1` (`ADR-001`)
- **Context:** `ADR-001` designates Python (`services/fashion-engine`) as Patroner's target authoritative computational system and Next.js (`apps/web`) as the target platform, whereas `/app/applet` currently runs React 19 / Vite 8 / Express 4 with Dataset Atelier already built in Express + React.
- **Decision:** Build `PF-01`–`PF-07` strictly for Dataset Atelier operations (auth, tenancy, metadata, E1/E2/E3 catalog, blind review, snapshots, audit) directly in the existing Express/PostgreSQL architecture without duplicating or adding any pattern-drafting, grading, offset, or simulation math. PostgreSQL tables and S3 object keys serve as the shared system of record readable directly by Python `services/fashion-engine` once `M01`/`M04b` are separately authorized.

---

## 3. Unresolved Decisions Requiring Project Owner Approval Before `PF-01`

| Decision ID | Question Requiring Owner Approval | Recommended Default | Impacted Packages |
| :--- | :--- | :--- | :--- |
| **`OD-01`** | **Identity Provider Strategy:** Proceed with self-contained email/password + TOTP MFA + OIDC-ready schema, or require Google Workspace / Firebase Auth OIDC from `PF-01`? | Self-contained local auth + TOTP MFA + OIDC-ready schema (zero external cost; Google OIDC pluggable). | `PF-01`, `PF-02` |
| **`OD-02`** | **PostgreSQL Hosting Target:** Managed Cloud SQL (PostgreSQL 16) in GCP, Supabase/Neon, or self-managed container PostgreSQL for initial controlled deployment? | Managed Cloud SQL for PostgreSQL 16 (single controlled GCP project; matches Cloud Run runtime). | `PF-04`, `PF-07` |
| **`OD-03`** | **Object Storage Provider:** Google Cloud Storage (private bucket, CMEK/AES-256, Object Versioning/WORM), AWS S3, or self-hosted MinIO? | Google Cloud Storage private bucket (co-located in `europe-west3` with Cloud Run deployment). | `PF-05`, `PF-07` |
| **`OD-04`** | **Adjudicator Staffing Policy (`PF-ADR-012`):** Enforce strict 3-person Separation of Duties (`adjudicator !== reviewer_a && adjudicator !== reviewer_b`) on `PGQ-001`, or allow an `org_admin` override if only 2 workshop reviewers are initially staffed? | Strict 3-person SoD enabled by default on `PGQ-001` (`strict_adjudicator_sod = true`); configurable per non-qualification org. | `PF-02`, `PF-04` |
| **`OD-05`** | **Media Delivery Mechanism:** Stream E1 previews/originals & E3 patterns exclusively through the authenticated Express backend, or issue short-lived (`<= 60s`) pre-signed object-storage URLs? | Backend authenticated proxy for initial controlled deployment (simplest CSP/CORS & audit control); optional `?mode=signed-url` for large CAD downloads. | `PF-05` |
| **`OD-06`** | **Malware Scanning on Uploads:** Enable ClamAV/managed malware scanning gate on E1/E3 uploads in initial deployment, or defer to post-initial rollout while retaining strict magic-byte/CRC-32 + forced non-raster attachment downloads? | Include `scan_status` column & pluggable hook in `PF-05`; activate ClamAV sidecar when external/partner orgs onboard. | `PF-05` |
| **`OD-07`** | **Lockfile Standardization (`GAP-07`):** Standardize repository on `package-lock.json` (`npm ci` + `npm audit`) or `bun.lock` (`bun install --frozen-lockfile` + `bun audit`)? | Standardize on `package-lock.json` for `npm` toolchain alignment (or formally codify `bun.lock` + `bun audit` in CI). | `PF-01`, `PF-07` |
| **`OD-08`** | **Embedded Preview Auth Mode:** Should the AI Studio iframe preview use `SameSite=None; Partitioned` cookies or in-memory Bearer + `HttpOnly` refresh token? | Standard `HttpOnly; Secure; SameSite=Lax` in standalone prod; `SameSite=None; Partitioned` + strict `Origin` + `X-Patroner-CSRF` strictly when `EMBEDDED_PREVIEW_MODE=true`. | `PF-01` |
