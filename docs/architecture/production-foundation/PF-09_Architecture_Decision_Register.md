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

## 3. Project Owner Decisions Record (`OD-01` – `OD-08` — APPROVED 03 Dec 2026)

> **Non-Provisioning Rule:** Preferred future infrastructure targets (`OD-02` Cloud SQL, `OD-03` Private GCS) are recorded strictly as architecture defaults. They do **NOT** authorize creating cloud accounts, provisioning services, or incurring costs in `PF-01`.
> **Canonical Role Normalization (`PF-ADR-013`):** The read-only auditor role code is standardized as `read_only_auditor` across server, API, tests, and UI, preserving all `PF-08` permission matrix rules verbatim.

| Decision ID | Decision Topic | Approved Project Owner Default | PF-01 / PF-02 Status |
| :--- | :--- | :--- | :--- |
| **`OD-01`** | **Identity Provider Strategy** | Self-contained email/password authentication, **Argon2id** password hashing (`@noble/hashes/argon2`), **TOTP MFA**, and **OIDC-ready** identity schema (without pretending an external OIDC provider is configured). | **Implemented in `PF-01`; persisted in PostgreSQL 16 in `PF-02`** |
| **`OD-02`** | **PostgreSQL Hosting Target** | **PostgreSQL 16+** database target; Cloud SQL preferred for a future managed deployment (**do not provision**). | **Schema, RLS & local PG 16.16 qualification implemented in `PF-02`; Cloud SQL NOT provisioned** |
| **`OD-03`** | **Object Storage Provider** | **Private Google Cloud Storage** preferred future object-storage target (**do not provision**). | **Recorded (Deferred to `PF-03`; NOT provisioned)** |
| **`OD-04`** | **Adjudicator Staffing Policy (`PF-ADR-012`)** | **Strict three-person separation of duties** — adjudicator must be distinct from Reviewer A and Reviewer B on every garment. | **Enforced in Express (`PF-01`) + PostgreSQL trigger (`PF-02`)** |
| **`OD-05`** | **Media Delivery Mechanism** | **Authenticated Express media proxy** as the initial delivery mechanism. | **Enforced in `PF-01` & tenant-scoped in `PF-02`** |
| **`OD-06`** | **Malware Scanning on Uploads** | Pluggable malware-scan status and policy interface; ClamAV integration deferred. | **Interface active (`PF-01`/`PF-02`); ClamAV deferred to `PF-03+`** |
| **`OD-07`** | **Lockfile Standardization (`GAP-07`)** | Preserve **`bun.lock`** and formalize **Bun** as the package-management standard. Do not introduce a competing `package-lock.json`. | **Adopted in `PF-01` & maintained in `PF-02`** |
| **`OD-08`** | **Session Cookie & Embedded Preview Mode** | `HttpOnly` secure cookie sessions (`SameSite=Lax`) in standalone production; explicit opt-in embedded preview mode requires strict `Origin` validation, CSRF protection, and `SameSite=None; Partitioned` cookie behavior. | **Implemented in `PF-01` & maintained in `PF-02`** |

---

## 4. Supplemental Project Owner Decisions (`OD-09`+)

> **Non-Replacement & Non-Provisioning Rule:** `OD-09` supplements `OD-01` through `OD-08` without replacing or weakening them. Recording `OD-09` does **NOT** authorize application implementation, cloud resource provisioning, billing activation, data migration, or `PF-03`.

| Decision ID | Decision Topic | Approved Project Owner Decision | Implementation / Provisioning Status | Canonical ADR & Supporting Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **`OD-09`** | **Google Cloud Target Architecture (Alternative C)** | Adopt **Google Cloud** as Patroner's preferred long-term deployment platform (`Cloud SQL for PostgreSQL 16+`, `Cloud Run`, Private `Google Cloud Storage` subject to `PF-03`, `Secret Manager`, `Google AI Studio` dev environment) while **retaining** the existing Express `/api/v1` API, authoritative Python services/geometry engine, `PF-01` custom identity/authorization, and `PF-02` PostgreSQL 16+ architecture. **Reject** Firebase Firestore as primary database and **reject** Firebase SQL Connect as primary data-access layer; prohibit duplicate backend or database layers without a demonstrated requirement. | **Approved Architecture Direction Only (08 Dec 2026); NOT provisioned; Implementation & `PF-03` NOT authorized** | [`docs/architecture/decisions/OD-09_Google_Cloud_Target_Architecture.md`](../decisions/OD-09_Google_Cloud_Target_Architecture.md); [`GE-01`–`GE-06`](../google-ecosystem/GE-06_Infrastructure_Readiness_Register.md) |

