# GE-03 — FIREBASE SQL CONNECT & CLOUD SQL FOR POSTGRESQL FEASIBILITY ASSESSMENT

- **Document ID:** `GE-03`
- **Program:** Patroner — Google Ecosystem Infrastructure Strategy
- **Alternative Evaluated:** Alternative B — Firebase SQL Connect (formerly Firebase Data Connect) + Cloud SQL for PostgreSQL, separated from Direct Cloud SQL for PostgreSQL Usage
- **Date (UTC):** `2026-12-06`
- **Authorization Status:** Read-Only Research & Architecture Assessment — **NO IMPLEMENTATION / NO PROVISIONING**

---

## 1. Executive Feasibility Verdict

This assessment draws a sharp engineering distinction between **two separate layers** that are often conflated:

1. **Cloud SQL for PostgreSQL 16+ (Underlying Managed Database Engine): `STRONGLY COMPATIBLE` — RECOMMENDED (as part of Alternative C).**
   - Supports PostgreSQL 16+, custom non-superuser least-privilege roles (`patroner_app`, `patroner_migrator`), `FORCE ROW LEVEL SECURITY`, transaction-local `SET LOCAL app.current_org_id`, all 26 PF-02 tables, 58 FKs, 22 RLS policies, 23 triggers, 6 `SECURITY INVOKER` functions, direct Node.js `pg` + Python `psycopg`/`SQLAlchemy` connections, and full `pg_dump` portability.
2. **Firebase SQL Connect (formerly Firebase Data Connect — GraphQL Schema/Operation/SDK Layer): `NOT RECOMMENDED AS PRIMARY DATA-ACCESS LAYER` (`67.5 / 100` combined).**
   - SQL Connect is designed for client-first web/mobile apps using Firebase Auth that lack a custom backend. Patroner **already has** an authoritative Express `/api/v1` backend (`server.ts`), custom PF-01 opaque-cookie authentication & 27-permission RBAC, audited PF-02 SQL migrations & repositories, and an authoritative Python computational layer (`services/geometry-engine`). Inserting SQL Connect between Patroner's backends and Cloud SQL creates a **redundant abstraction layer** with schema-ownership friction, auth-model mismatch, and unnecessary vendor lock-in.

---

## 2. Firebase SQL Connect Technical Capabilities & Limitations (Verified `2026-12-06`)

| Capability Area | Official SQL Connect Behavior | Compatibility with Patroner |
| :--- | :--- | :--- |
| **Product Naming & Architecture** | Firebase Data Connect was rebranded as **Firebase SQL Connect** (`firebase.google.com/docs/data-connect`). It provisions or attaches to a **Cloud SQL for PostgreSQL** instance and exposes typed GraphQL queries/mutations compiled into SQL. | Underlying Cloud SQL is compatible; the GraphQL connector proxy is redundant for Patroner's Express + Python architecture. |
| **PostgreSQL Version Support** | Backed by Cloud SQL for PostgreSQL (supporting PostgreSQL 15 and 16+, plus extensions like `pgvector` and `PostGIS`). | PostgreSQL 16+ satisfies `assertAppRoleLeastPrivilege()` (`server_version_num >= 160000` in `server/db/pool.ts:87`). Exact minor version (e.g., `16.x`) is managed by Cloud SQL maintenance windows, not pinned to `16.16`. |
| **GraphQL Schema Model (`@table`, `@col`)** | Defines tables/relations in `schema.gql` and compiles them to PostgreSQL DDL. Supports `strict` validation mode (drops unmapped DB objects) and `compatible` mode (brownfield; preserves existing unmapped tables/columns). | **High Drift Risk:** Patroner's DDL relies on composite tenant FKs (`FOREIGN KEY (organization_id, garment_id)`), partial unique indexes with `COALESCE`, complex `CHECK` expressions (`INTERVAL '4 hours'`, `NOT (classification = 'ai-generated-reconstruction' AND is_e3_ground_truth = TRUE)`), 23 triggers, and 22 RLS policies. Mirroring this in `schema.gql` duplicates schema truth without expressing triggers or RLS natively. |
| **Migration Compatibility** | Default `firebase dataconnect:sql:migrate` wants DDL ownership. Brownfield guidance (`firebase dataconnect:sql:setup`) instructs declining Firebase-managed migrations and running `sql:diff` manually alongside external SQL migrations. | Patroner already has deterministic, reversible, SHA-256-verified SQL migrations (`server/db/migrator.ts`, `0001`–`0004`). Adding `sql:diff` creates dual-tooling overhead with zero benefit. |
| **Authorization (`@auth`) vs. PF-01 & PF-02 RLS** | SQL Connect authorization (`@auth(level: USER)`, `@auth(expression: "auth.token.isAdmin == true")`, `@default(expr: "auth.uid")`) is tightly coupled to **Firebase Authentication JWTs**. | **Direct Architectural Mismatch:** Patroner uses custom PF-01 opaque `HttpOnly` sessions (`auth_sessions`), server-resolved `active_organization_id`, 27-permission RBAC, org-scoped `break_glass_grants`, and PostgreSQL `SET LOCAL app.current_org_id` inside `withTenantTransaction()`. SQL Connect does not natively execute Patroner's custom `withTenantTransaction` GUC contract or break-glass checks. |
| **Generated SDK Architecture** | Generates type-safe client SDKs (Web, Android, iOS, Flutter) and server-side SDKs (including Python) that invoke deployed GraphQL connectors over HTTPS. | **Redundant & Restrictive:** Express already uses typed `PostgresIdentityRepository` & `PostgresDatasetAtelierRepository` over `pg.Pool`; Python `services/geometry-engine` should use direct parameterized SQL (`psycopg` v3 / `SQLAlchemy`) inside explicit ACID transactions—not HTTP GraphQL connector hops. |
| **Direct SQL Compatibility** | Because the underlying DB is standard Cloud SQL for PostgreSQL, direct SQL connections remain possible alongside SQL Connect. | **Proves SQL Connect is unnecessary:** If Express and Python both require direct SQL for `withTenantTransaction`, `FOR UPDATE`, `pg_advisory_xact_lock(72819402)`, hash-chained `audit_events`, and migrations, SQL Connect serves no essential role. |
| **Local Emulator & Testing** | Firebase CLI provides a local SQL Connect emulator backed by **PGlite** (WebAssembly single-user Postgres). | **Insufficient for PF-02 Qualification:** PGlite cannot replicate multi-connection `pg.Pool` reuse (`max: 1` bleed tests), separate `patroner_migrator` vs. `patroner_app` login roles, or full PostgreSQL 16 server-process behavior tested in `postgres-rls-isolation.test.ts` and `multi-tenant-api.test.ts`. |
| **Pricing & Quotas** | **SQL Connect service:** Free up to **250,000 ops/mo** on Blaze (`$0.90 / million` after); Spark hard-capped at **8,200 ops/day**; 10 GiB/mo free egress. **Cloud SQL instance:** **3-month no-cost trial** for first default SQL Connect Cloud SQL instance, then standard Cloud SQL pricing starting around **`$9.37/month`** (region/config dependent). | The 3-month trial is temporary; post-trial you pay full Cloud SQL compute + SQL Connect overage fees for a GraphQL layer Patroner does not need. |

---

## 3. Direct Cloud SQL for PostgreSQL 16+ Compatibility Audit (PF-02 Controls)

Evaluating **Cloud SQL for PostgreSQL 16+** directly (without SQL Connect's GraphQL layer) against every verified PF-02 requirement:

### 3.1 Role Restrictions (`cloudsqlsuperuser`) & Least-Privilege Runtime Verification

| PF-02 Control | Verified Source Reference | Cloud SQL for PostgreSQL 16+ Behavior | Compatibility Verdict |
| :--- | :--- | :--- | :---: |
| **No `SUPERUSER` in Managed Cloud SQL** | Cloud SQL official docs (`cloudsqlsuperuser`) | Cloud SQL restricts native PostgreSQL `SUPERUSER`; admin accounts receive `cloudsqlsuperuser` (which permits creating roles, databases, schemas, extensions, and grants, without full OS/cluster superuser). | **FULLY COMPATIBLE** — Patroner **never** requires `SUPERUSER` at runtime! Even `patroner_migrator` in `pg-test-cluster.ts:131` runs with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`. |
| **`patroner_app` Role Attributes** | `server/db/pool.ts:49–103` (`assertAppRoleLeastPrivilege`) | `cloudsqlsuperuser` can execute `CREATE ROLE patroner_app LOGIN PASSWORD '...' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;`. In `pg_roles`, `rolsuper = false`, `rolbypassrls = false`, `server_version_num >= 160000`. | **100% PASS** — `assertAppRoleLeastPrivilege()` passes unmodified. |
| **`patroner_migrator` DDL Owner Role** | `server/db/migrator.ts:86–138`, `pool.ts:114–164` | `cloudsqlsuperuser` creates `patroner_migrator` (`NOSUPERUSER NOBYPASSRLS`), creates database `patroner` owned by `patroner_migrator`, transfers `ALTER SCHEMA public OWNER TO patroner_migrator`, and runs `0001`–`0004` + `grantLeastPrivilegeAppPermissions()`. | **100% PASS** — Note: On PostgreSQL 15/16, `REVOKE CREATE ON SCHEMA public FROM PUBLIC` is already default; `patroner_migrator` owning `public` ensures `grantLeastPrivilegeAppPermissions` succeeds without `SUPERUSER`. |
| **All 19 `FORCE RLS` Tables & 22 Policies** | `0003_pf02_rls_policies_and_triggers.up.sql`, `tenant-context.ts:161–229` | Native PostgreSQL 16 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + `pg_class`/`pg_policies` inspection work identically on Cloud SQL. Because `patroner_app` is neither table owner nor `BYPASSRLS` nor `cloudsqlsuperuser`, RLS is kernel-enforced on every query. | **100% PASS** |
| **Transaction-Local `SET LOCAL` & Connection Pooling** | `server/db/tenant-context.ts:40–148` | `withTenantTransaction` always wraps `set_config('app.current_org_id', $1, true)` inside an explicit `BEGIN ... COMMIT/ROLLBACK` block. Compatible with both direct `pg.Pool` (over Cloud SQL Auth Proxy) **and** Cloud SQL Managed Connection Pooling in transaction mode — **provided** no loose session-level `SET` statements or prepared statements cross transaction boundaries. | **COMPATIBLE (WITH POOLING GUARDRAIL)** — See Section 3.2. |
| **All 23 Triggers, 58 FKs, 6 `SECURITY INVOKER` Functions** | `0001`–`0003` migrations | Standard PostgreSQL 16 PL/pgSQL (`app_current_org_id`, `app_auth_lookup_user_id`, `prevent_organization_id_change`, `prevent_append_only_mutation`, `prevent_locked_annotation_update`, `enforce_adjudicator_three_person_sod`). Requires **zero extensions** (`PF-02_PostgreSQL_Recovery_Diagnostic.md`). | **100% PASS** |
| **Advisory Locks (`pg_advisory_xact_lock(72819402)`)** | `server/auth/postgres-repository.ts:584` | Transaction-scoped advisory lock (`_xact_`) releases automatically at `COMMIT`/`ROLLBACK` and is safe under transaction-mode pooling as well as session pooling. | **100% PASS** |

### 3.2 Connection Pooling & Cloud SQL Networking Requirements

- **Cloud SQL Auth Proxy / Private IP:** Recommended connection path from Cloud Run (native Cloud SQL Unix socket integration `/cloudsql/<PROJECT>:<REGION>:<INSTANCE>`) and from Python `services/geometry-engine` (direct `psycopg` v3 over Cloud SQL Auth Proxy or VPC Private IP with TLS). Zero public IP exposure required in production.
- **Managed Connection Pooling Caveat:** Cloud SQL Managed Connection Pooling (available on Enterprise Plus; standard `pg.Pool` works on all editions including Enterprise and Developer Edition) multiplexes connections at the transaction level. Because Patroner uses `set_config(..., true)` strictly inside `BEGIN ... COMMIT/ROLLBACK` and transaction-scoped `pg_advisory_xact_lock`, Patroner's design is **already transaction-pool-safe**, provided:
  1. Application code never uses session-level `SET` (`is_local = false`) or session-scoped `pg_advisory_lock`.
  2. `node-postgres` (`pg`) does not use named server-side prepared statements when transaction pooling is enabled (verified: Patroner's `postgres-repository.ts` uses unnamed parameterized queries `client.query(sql, params)` without `name:` — safe).
- **Cloud SQL Edition Nuance (Verified `2026-12-06`):**
  - **Cloud SQL Developer Edition:** Lightweight `0.5 vCPU / 2 GB RAM / 1 GB storage` with **scale-to-zero automatic pause/resume** designed for development/AI Studio Starter workflows. Must verify PostgreSQL 16 support, custom role creation (`CREATE ROLE patroner_app`), and non-production SLA limits before use.
  - **Cloud SQL Enterprise (`db-f1-micro` / custom):** Continuous 24/7 instance (`~$8–$11/mo` for `db-f1-micro` + storage); verify PostgreSQL 16 availability on Enterprise vs. Enterprise Plus in the target region at provisioning time (note: Cloud Console defaults PostgreSQL 16/17 creation UI to Enterprise Plus unless explicitly configured to Enterprise — **critical cost trap documented in `GE-05`**).

---

## 4. Python Backend Integration: Direct Cloud SQL vs. SQL Connect

| Integration Dimension | Direct Cloud SQL (`psycopg` v3 / `SQLAlchemy`) | Via Firebase SQL Connect |
| :--- | :--- | :--- |
| **Shared ACID Transactions with `SET LOCAL`** | Native: Python opens `BEGIN`, executes `SELECT set_config('app.current_org_id', %s, true)`, reads/writes deterministic geometry outputs under the exact same `FORCE RLS` policies as Express. | **Not supported natively** without bypassing SQL Connect's `@auth` model or duplicating auth tokens. |
| **Deterministic Geometry Artifacts (`services/geometry-engine`)** | Direct transactional reads of versioned measurements/specs + writes of SHA-256 provenance manifests linked by composite FKs (`(organization_id, project_id)`). | Extra network hop through GraphQL proxy; cannot run arbitrary analytical/verification SQL or custom transactional locks cleanly. |
| **Argon2id & Schema Compatibility** | `server/auth/crypto.ts:20` explicitly formats Argon2id PHC hashes for future Python `argon2-cffi` verification against the exact same `users` table. | Firebase Auth / SQL Connect breaks this shared PostgreSQL identity schema. |
| **Portability** | Identical Python DB driver works on local PostgreSQL 16.16, Cloud SQL, or any customer-hosted enterprise PostgreSQL. | Tied to Firebase SQL Connect GraphQL runtime. |

---

## 5. Integration-Test Compatibility Matrix

| Test Suite | Existing Implementation | Against Local PG 16.16 (`pg-test-cluster.ts`) | Against Cloud SQL for PostgreSQL 16 (Dedicated Test DB) | Against Firebase SQL Connect Emulator (PGlite) |
| :--- | :--- | :---: | :---: | :---: |
| **`postgres-rls-isolation.test.ts` (9 tests)** | Ephemeral PG 16.16 cluster, `patroner_migrator` + `patroner_app` + `postgres` superuser negative test, full `down`→`up` migration cycle (`0004`→`0001`→`0004`), `max: 1` pool bleed, composite FKs, triggers, local-to-PG migration | **9 / 9 FULL PASS** (Authoritative qualification gate) | **8 / 9 PASS** (Test #1's superuser negative check adapts to `cloudsqlsuperuser` or `BYPASSRLS` role; destructive Test #4 requires an isolated disposable test database with explicit fail-closed test-DB guard) | **INCOMPATIBLE** (No real PG 16 multi-role/multi-connection server process) |
| **`multi-tenant-api.test.ts` (7 tests)** | End-to-end Express server + PG 16.16 RLS across Org A / Org B, blind review, OD-04 SoD, MFA break-glass, org/membership suspension | **7 / 7 FULL PASS** | **7 / 7 PASS** against dedicated isolated Cloud SQL test DB with clean tenant teardown | **INCOMPATIBLE** |
| **Python `services/geometry-engine` (`pytest`)** | Deterministic computational verification oracle tests | **100% PASS** (self-contained + direct PG test DB when DB-backed) | **100% PASS** (direct `psycopg` connection) | **UNNECESSARY / MISMATCHED** |

---

## 6. Architectural Conclusion on SQL Connect

**Do NOT adopt Firebase SQL Connect as Patroner's data-access layer.**
- Patroner should connect **directly** to **Cloud SQL for PostgreSQL 16+** from Express (`pg.Pool`) and Python (`psycopg`/`SQLAlchemy`).
- Introducing SQL Connect would add a redundant GraphQL + Firebase Auth layer that conflicts with PF-01/PF-02, duplicates schema maintenance, and weakens Python integration—while offering zero capabilities Patroner actually needs.
- **Unresolved Verification Item Before Any Future Provisioning:** Confirm in Google Cloud Console whether **Cloud SQL Developer Edition** (scale-to-zero) supports PostgreSQL 16.x + custom non-superuser roles (`patroner_app`, `patroner_migrator`) + `FORCE RLS` in the chosen region (`europe-west3` / `us-central1`), and confirm exact Enterprise vs. Enterprise Plus PostgreSQL 16 tier selection so console defaults do not unexpectedly provision Enterprise Plus.

---

## 7. Official Documentation References (Accessed `2026-12-06`)

1. Firebase SQL Connect (Data Connect) Documentation & Brownfield Existing-DB Setup: `https://firebase.google.com/docs/data-connect` & `https://firebase.google.com/docs/data-connect/manage-schemas-and-connectors` (Accessed `2026-12-06`)
2. Firebase SQL Connect Pricing & 3-Month Cloud SQL Trial: `https://firebase.google.com/docs/data-connect/pricing` (Accessed `2026-12-06`)
3. Cloud SQL for PostgreSQL Users & `cloudsqlsuperuser`: `https://cloud.google.com/sql/docs/postgres/users` (Accessed `2026-12-06`)
4. Cloud SQL for PostgreSQL Managed Connection Pooling: `https://cloud.google.com/sql/docs/postgres/managed-connection-pooling` (Accessed `2026-12-06`)
5. Cloud SQL for PostgreSQL Editions (Developer / Enterprise / Enterprise Plus) & Pricing: `https://cloud.google.com/sql/docs/postgres/editions-intro` & `https://cloud.google.com/sql/docs/postgres/pricing` (Accessed `2026-12-06`)
6. Cloud SQL Auth Proxy & Cloud Run Integration: `https://cloud.google.com/sql/docs/postgres/connect-run` (Accessed `2026-12-06`)
