# PF-02 POST-IMPLEMENTATION INTEGRITY AUDIT & FORMAL ACCEPTANCE DECISION

- **Document ID:** `PF-02-AUDIT-01`
- **Program:** Patroner — Dataset Atelier Production Foundation
- **Audit Scope:** PF-02 Multi-Tenant Domain, PostgreSQL 16 Schema, Row-Level Security (RLS), Role Boundaries & Local-Data Migration Readiness
- **Authorization Basis:** Project Owner Decision — **OPTION 1 APPROVED** (Read-Only Application Audit, Local Test-Environment Setup & Documentation Correction Only)
- **Audit Date:** 05 December 2026 (UTC)
- **PF-03 Authorization Status:** **NOT AUTHORIZED — HARD STOP ENFORCED**
- **Application Source / Migration / Policy Modifications Performed:** **NONE (0 files modified)**
- **External Cloud Infrastructure Provisioned:** **NONE (0 cloud resources created)**

---

## 1. Executive Verdict

> **FORMAL ACCEPTANCE VERDICT: `ACCEPTED WITH MINOR OBSERVATIONS`**

**Basis of Verdict:**
Direct catalog inspection and adversarial testing against real **PostgreSQL 16.16** (`Debian 16.16-1.pgdg12+1`) confirm that PF-02's core multi-tenant database isolation boundary is soundly implemented and operates as designed with **zero Critical or High security defects**:

1. All **19** tenant-owned and tenant/platform-scoped tables have both `ENABLE ROW LEVEL SECURITY` (`relrowsecurity = true`) and `FORCE ROW LEVEL SECURITY` (`relforcerowsecurity = true`) active in PostgreSQL 16.16, backed by **22** explicit `pg_policies` entries and **23** database triggers.
2. Runtime execution under the least-privilege `patroner_app` role (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`) fails closed across all 19 RLS tables when `app.current_org_id` is missing, empty, or malformed, blocks cross-tenant `SELECT`/`INSERT`/`UPDATE`/`DELETE` and composite foreign-key spoofing (`23503`), prevents pooled connection context bleed (`max: 1` pool across `COMMIT` and `ROLLBACK`), and enforces append-only immutability, locked E2 annotation immutability, and OD-04 3-person adjudicator Separation of Duties at the database layer.
3. The historical **19-versus-20 discrepancy** is fully reconciled: the actual PostgreSQL 16.16 catalog contains **26** public tables (**19** RLS + `FORCE RLS` tables and **7** platform/infrastructure non-RLS tables), matching `server/db/constants.ts` (`ALL_RLS_ENFORCED_TABLES.length === 19`) and SQL migrations `0001`–`0004` with 100% consistency. The discrepancy originated exclusively from an inaccurate table list in an earlier chat completion summary and does not exist in the migrations or repository architecture docs.
4. Full automated qualification passed with zero failures: **`1,172` tests (`1,171` passed, `0` failed, `1` skipped)** via `bun run test` (including all **16** real PostgreSQL 16.16 isolation and multi-tenant API tests), `tsc --noEmit` (`0` errors), `vite build` (`0` errors), and `verify-tr01-protected-paths.mjs` (**`200/200`** checked files, **`0`** violations).

**Why `ACCEPTED WITH MINOR OBSERVATIONS` (rather than unconditional `ACCEPTED`):**
Six non-blocking hardening and operational observations (`OBS-01` through `OBS-06`, Section 15) were identified during catalog and runtime review — notably: (a) `purged_organizations_tombstone` currently has `UPDATE`/`DELETE` grants for `patroner_app` instead of append-only grants; (b) `break_glass_grants` lacks `trg_immutable_org_id`; (c) `organization_memberships` and `membership_role_assignments` use `FOR ALL` on their write policies alongside `FOR SELECT` auth-lookup policies; (d) a user whose sole membership is `removed` can still complete `POST /api/v1/auth/login` with an empty role list (though all tenant endpoints immediately fail closed with `403 MEMBERSHIP_NOT_ACTIVE`); (e) `PATRONER_MIGRATOR_DATABASE_URL` has no standalone CLI runner yet; and (f) local PostgreSQL 16 binaries are not pre-baked into the ephemeral container image. None of these break tenant isolation or PF-02 security invariants, and all are straightforward follow-up hardening items.

---

## 2. Repository and Provenance Baseline

All baseline facts below were verified directly from `/app/applet` on `2026-12-05 UTC`:

| Baseline Dimension | Verified Value |
| :--- | :--- |
| **Workspace Root** | `/app/applet` |
| **VCS State** | Containerized workspace without `.git` (`git status` returns exit code `128`: `fatal: not a git repository`). |
| **Provenance Anchor** | `scripts/tr01-baseline-ledger-ec5ff977.json` — `sourceRemoteCommitSha: ec5ff977be16262d91861364c35216da4505992e`, `ledgerSha256: 71e6d2d9e653af9071a677bf8e3858a1af52af27c8075894eaab20d4249b3e45`. |
| **Node.js / Bun Versions** | Node.js `v22.23.5`; Bun `1.4.5`. |
| **Dependency Lockfile** | `bun.lock` present (`79,014` bytes); `package-lock.json` absent (`PF-ADR-011` / `OD-07`). |
| **PF-02 SQL Migrations Inspected** | `server/db/migrations/0001_pf02_core_tenancy_and_auth.{up,down}.sql`, `0002_pf02_dataset_atelier_domain.{up,down}.sql`, `0003_pf02_rls_policies_and_triggers.{up,down}.sql`, `0004_pf02_seed_org_patroner_atelier.{up,down}.sql`. |
| **PF-02 Runtime & Test Modules Inspected** | `server/db/constants.ts`, `server/db/pool.ts`, `server/db/tenant-context.ts`, `server/db/migrator.ts`, `server/auth/postgres-repository.ts`, `server/dataset-atelier/postgres-repository.ts`, `scripts/migrate-local-to-pg.ts`, `scripts/test-runner.ts`, `server/__tests__/helpers/pg-test-cluster.ts`, `server/__tests__/postgres-rls-isolation.test.ts`, `server/__tests__/multi-tenant-api.test.ts`. |
| **Phase 1 Docs Inspected** | `docs/architecture/production-foundation/PF-01` through `PF-10` (confirmed untouched; no erroneous 19-vs-20 chat table list appears in any committed repo document). |

---

## 3. PostgreSQL 16 Environment Evidence

To eliminate unverified claims and inspect the real PostgreSQL 16 system catalogs without provisioning any external cloud database, official signed PostgreSQL 16 packages were installed locally inside the Debian 12 (Bookworm) development container:

| Evidence Field | Verified Value |
| :--- | :--- |
| **APT Repository** | Official PGDG repository: `https://apt.postgresql.org/pub/repos/apt bookworm-pgdg/main` |
| **Verified Signing Key Fingerprint** | `B97B 0AFC AA1A 47F0 44F2 44A0 7FCC 7D46 ACCC 4CF8` (`PostgreSQL Debian Repository`, RSA 4096, `/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc`) |
| **Installed Binary Path** | `/usr/lib/postgresql/16/bin/{postgres,initdb,pg_ctl}` |
| **Exact `SELECT version()` Output** | `PostgreSQL 16.16 (Debian 16.16-1.pgdg12+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14+deb12u1) 12.2.0, 64-bit` |
| **Isolation Architecture** | Ephemeral clusters initialized via `initdb` under `/tmp/patroner-pg16-*`, bound strictly to `127.0.0.1` on an OS-allocated ephemeral port with dedicated temp socket/data dirs (`server/__tests__/helpers/pg-test-cluster.ts`), and cleanly stopped + deleted on teardown. |
| **Container Packaging Note** | During `apt-get install`, `dpkg` emitted sandbox `Operation not permitted` on `/var/log/postgresql` (`postgresql-common`) and `/var/log/sysstat` (`sysstat`). Core engine packages `postgresql-16` (`16.16-1.pgdg12+1`), `postgresql-client-16`, and `libpq5` (`19.0-2.pgdg12+1`) unpacked cleanly and executed all migrations, catalog queries, and adversarial tests without error. |
| **External Cloud Provisioning** | **NONE** — `PATRONER_DATABASE_URL` and `PATRONER_MIGRATOR_DATABASE_URL` remain unset; no Cloud SQL or external database was created. |

---

## 4. Exact Migration Results

All four PF-02 SQL migrations were executed as the non-superuser DDL owner role `patroner_migrator` against fresh PostgreSQL 16.16 clusters and verified for checksum stability, reversibility, idempotency, and controlled seeding:

### 4.1 Applied Migrations & SHA-256 Checksums (`schema_migrations`)

| Version | Migration Name | Verified `checksum_sha256` | Applied Role | Status |
| :---: | :--- | :--- | :---: | :---: |
| `0001` | `0001_pf02_core_tenancy_and_auth` | `eabda1ffa7ce91ce19ff919feaabf9a0cdd2105ad3cff7ccda3b1f63ff5ccc56` | `patroner_migrator` | **PASS** |
| `0002` | `0002_pf02_dataset_atelier_domain` | `86ed12e5e28ca8f05b9004306754efbff8b50c18337bdcbd5a069b9af6a00a21` | `patroner_migrator` | **PASS** |
| `0003` | `0003_pf02_rls_policies_and_triggers` | `b4ef7ac3ca771f91d539405fc08209abe5d3666b567718b928f788bfb41c8137` | `patroner_migrator` | **PASS** |
| `0004` | `0004_pf02_seed_org_patroner_atelier` | `f933b7c533e2e4299a87b609f87d37e1b715b504c8f42745a13e9e856a7546e1` | `patroner_migrator` | **PASS** |

### 4.2 Round-Trip, Idempotency & Controlled Seed Verification

| Verification Step | Observed Result | Verdict |
| :--- | :--- | :---: |
| **Forward `up` (`0001` → `0004`)** | Applied `4` migrations cleanly under `patroner_migrator`; created `26` public tables, `22` RLS policies, `23` triggers, `6` functions, `58` foreign keys. | **PASS** |
| **Reversible `down` (`0004` → `0001`)** | Rolled back `4` migrations cleanly; only `schema_migrations` remained. | **PASS** |
| **Re-apply `up` (`0001` → `0004`)** | Re-applied all `4` migrations cleanly with identical checksums. | **PASS** |
| **Idempotent `up` re-run** | `appliedNow: 0`, `alreadyApplied: 4`, zero duplicate rows or constraint errors. | **PASS** |
| **Seeded Organizations** | Exactly `1` row: `id = 10000000-0000-4000-8000-000000000001`, `slug = org_patroner_atelier`, `status = active`, `strict_adjudicator_sod = true`. Zero artificial tenants. | **PASS** |
| **Seeded Dataset & Layout** | Exactly `1` dataset (`id = 20000000-0000-4000-8000-000000000001`, `code = PGQ-001`, `target_garments = 70`) and `1` org default `graph_layouts` row (`30000000-0000-4000-8000-000000000001`). | **PASS** |
| **Zero Fabricated Domain Records** | `garments = 0`, `evidence_images = 0`, `technical_patterns = 0`, `annotations = 0`, `adjudications = 0`. | **PASS** |

---

## 5. Complete 26-Table Schema Inventory

Direct query against `pg_class`, `pg_namespace`, `information_schema.columns`, `pg_policies`, `information_schema.role_table_grants`, `information_schema.triggers`, and `pg_constraint` on PostgreSQL 16.16 (`public` schema, `relkind IN ('r','p')`) confirmed exactly **26 tables** (`19` RLS + `FORCE RLS`, `7` non-RLS):

| # | Schema | Table Name | Kind | Owner | Scope Classification | Tenant Column (`NOT NULL`?) | RLS Enabled | FORCE RLS | Policy Name(s) | `patroner_app` Grants | Triggers | Composite Tenant FKs | Integration Test Coverage |
| :---: | :---: | :--- | :---: | :---: | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `public` | `adjudications` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_adjudications_sod`, `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments`; `(organization_id, reviewer_a_submission_id)` → `annotations`; `(organization_id, reviewer_b_submission_id)` → `annotations` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 2 | `public` | `ai_suggestions` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation` (`verifyRlsEnforcement`), audit script |
| 3 | `public` | `annotations` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_annotations_locked_immutable`, `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 4 | `public` | `audit_events` | `r` | `patroner_migrator` | Hybrid Tenant / Platform Audit | `organization_id` (`NULLABLE`) | `true` | `true` | `audit_events_select_policy`, `audit_events_insert_policy` | `SELECT, INSERT` *(append-only)* | `trg_audit_events_append_only` | None (nullable `organization_id` FK → `organizations(id)`) | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 5 | `public` | `auth_sessions` | `r` | `patroner_migrator` | Platform / Auth Infrastructure | None (`active_organization_id` FK nullable) | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` | *(none)* | None (FKs → `users`, `organizations`) | `multi-tenant-api`, `auth-session-rbac-api` |
| 6 | `public` | `benchmark_partitions` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, audit script |
| 7 | `public` | `benchmark_runs` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, snapshot_id)` → `dataset_snapshots` | `postgres-rls-isolation`, audit script |
| 8 | `public` | `break_glass_grants` | `r` | `patroner_migrator` | Platform-scoped (Org-targeted) | `organization_id` (`NOT NULL`) | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` | *(none — see `OBS-02`)* | None (FKs → `users`, `organizations`) | `multi-tenant-api` (single-org MFA break-glass) |
| 9 | `public` | `collections` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 10 | `public` | `dataset_category_counters` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 11 | `public` | `dataset_snapshots` | `r` | `patroner_migrator` | Tenant-owned (Domain, Append-only) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT` *(append-only)* | `trg_dataset_snapshots_append_only`, `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets` | `postgres-rls-isolation`, audit script (incl. superuser trigger proof) |
| 12 | `public` | `datasets` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | Root tenant domain table (FK → `organizations(id)`) | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 13 | `public` | `evidence_images` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, `multi-tenant-api`, synthetic migration |
| 14 | `public` | `garment_history_entries` | `r` | `patroner_migrator` | Tenant-owned (Domain, Append-only) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT` *(append-only)* | `trg_garment_history_append_only`, `trg_immutable_org_id` | `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, audit script (incl. superuser trigger proof) |
| 15 | `public` | `garments` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, collection_id)` → `collections` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 16 | `public` | `graph_custom_edges` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets` | `postgres-rls-isolation`, audit script |
| 17 | `public` | `graph_layouts` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets` | `postgres-rls-isolation`, synthetic migration, audit script |
| 18 | `public` | `membership_role_assignments` | `r` | `patroner_migrator` | Tenant-owned (Auth/RBAC) | `organization_id` (`NOT NULL`) | `true` | `true` | `role_assignments_select_policy`, `role_assignments_write_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, membership_id)` → `organization_memberships` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 19 | `public` | `organization_memberships` | `r` | `patroner_migrator` | Tenant-owned (Auth/RBAC) | `organization_id` (`NOT NULL`) | `true` | `true` | `org_memberships_select_policy`, `org_memberships_write_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | Referenced by `membership_role_assignments` (FKs → `organizations`, `users`) | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 20 | `public` | `organizations` | `r` | `patroner_migrator` | Platform / Tenant Registry | None (table PK `id` IS tenant ID) | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` | *(none)* | Referenced by all tenant tables | `postgres-rls-isolation`, `multi-tenant-api` |
| 21 | `public` | `purged_organizations_tombstone` | `r` | `patroner_migrator` | Platform / Governance Tombstone | `organization_id` (`NOT NULL`, PK) | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` *(see `OBS-01`)* | *(none)* | None (FK `approved_by_user_id` → `users`) | Schema migration verified; offboarding workflow deferred |
| 22 | `public` | `review_assignments` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 23 | `public` | `schema_migrations` | `r` | `patroner_migrator` | Global / Migration Infrastructure | None | `false` | `false` | *(none — non-RLS)* | **NONE** (`DENIED: 42501`) | *(none)* | None | `postgres-rls-isolation`, audit script negative check |
| 24 | `public` | `technical_patterns` | `r` | `patroner_migrator` | Tenant-owned (Domain) | `organization_id` (`NOT NULL`) | `true` | `true` | `tenant_isolation_policy` | `SELECT, INSERT, UPDATE, DELETE` | `trg_immutable_org_id` | `(organization_id, dataset_id)` → `datasets`; `(organization_id, garment_id)` → `garments` | `postgres-rls-isolation`, `multi-tenant-api`, audit script |
| 25 | `public` | `user_oidc_identities` | `r` | `patroner_migrator` | Global / Identity Federation | None | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` | *(none)* | None (FK → `users`) | Schema migration verified; OIDC provider flow deferred |
| 26 | `public` | `users` | `r` | `patroner_migrator` | Global / Identity Directory | None | `false` | `false` | *(none — non-RLS)* | `SELECT, INSERT, UPDATE, DELETE` | *(none)* | None | `postgres-rls-isolation`, `multi-tenant-api` |

**Totals Verified Directly from `pg_class`:** `26` tables total = **`19`** with `relrowsecurity = true` AND `relforcerowsecurity = true` + **`7`** with `relrowsecurity = false` AND `relforcerowsecurity = false`. **Zero** tables have RLS enabled without `FORCE RLS`.

---

## 6. Complete RLS Policy Inventory (`pg_policies`)

Exact verbatim expressions returned by `SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname` (**22 policies across 19 tables**):

| # | Table | Policy Name | Permissive | Roles | Cmd | Exact `USING` (`qual`) Expression | Exact `WITH CHECK` (`with_check`) Expression |
| :---: | :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| 1 | `adjudications` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 2 | `ai_suggestions` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 3 | `annotations` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 4 | `audit_events` | `audit_events_insert_policy` | `PERMISSIVE` | `{public}` | `INSERT` | `NULL` | `(((organization_id IS NOT NULL) AND (organization_id = app_current_org_id())) OR ((organization_id IS NULL) AND (current_setting('app.audit_scope'::text, true) = 'platform'::text)))` |
| 5 | `audit_events` | `audit_events_select_policy` | `PERMISSIVE` | `{public}` | `SELECT` | `(((organization_id IS NOT NULL) AND (organization_id = app_current_org_id())) OR ((organization_id IS NULL) AND (current_setting('app.audit_scope'::text, true) = 'platform'::text)))` | `NULL` |
| 6 | `benchmark_partitions` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 7 | `benchmark_runs` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 8 | `collections` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 9 | `dataset_category_counters` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 10 | `dataset_snapshots` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 11 | `datasets` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 12 | `evidence_images` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 13 | `garment_history_entries` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 14 | `garments` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 15 | `graph_custom_edges` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 16 | `graph_layouts` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 17 | `membership_role_assignments` | `role_assignments_select_policy` | `PERMISSIVE` | `{public}` | `SELECT` | `((organization_id = app_current_org_id()) OR ((app_auth_lookup_user_id() IS NOT NULL) AND (EXISTS ( SELECT 1 FROM organization_memberships m WHERE ((m.id = membership_role_assignments.membership_id) AND (m.organization_id = membership_role_assignments.organization_id) AND (m.user_id = app_auth_lookup_user_id()))))))` | `NULL` |
| 18 | `membership_role_assignments` | `role_assignments_write_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 19 | `organization_memberships` | `org_memberships_select_policy` | `PERMISSIVE` | `{public}` | `SELECT` | `((organization_id = app_current_org_id()) OR ((app_auth_lookup_user_id() IS NOT NULL) AND (user_id = app_auth_lookup_user_id())))` | `NULL` |
| 20 | `organization_memberships` | `org_memberships_write_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 21 | `review_assignments` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |
| 22 | `technical_patterns` | `tenant_isolation_policy` | `PERMISSIVE` | `{public}` | `ALL` | `(organization_id = app_current_org_id())` | `(organization_id = app_current_org_id())` |

### 6.1 Supporting SQL Functions (`pg_proc`)

All **6** public functions execute with `SECURITY INVOKER` (`prosecdef = false`), eliminating `SECURITY DEFINER` privilege-escalation surface:

- `app_current_org_id()` (`STABLE`, `SECURITY INVOKER`) — parses `current_setting('app.current_org_id', true)` via strict UUID regex and returns `NULL` when missing, blank, or malformed.
- `app_auth_lookup_user_id()` (`STABLE`, `SECURITY INVOKER`) — parses `current_setting('app.auth_lookup_user_id', true)` via strict UUID regex and returns `NULL` when missing, blank, or malformed.
- `prevent_organization_id_change()` (`BEFORE UPDATE` on 18 tenant tables) — raises `42501` if `NEW.organization_id IS DISTINCT FROM OLD.organization_id`.
- `prevent_append_only_mutation()` (`BEFORE UPDATE OR DELETE` on `audit_events`, `garment_history_entries`, `dataset_snapshots`) — raises `42501`.
- `prevent_locked_annotation_update()` (`BEFORE UPDATE OR DELETE` on `annotations`) — raises `42501` if `OLD.locked = TRUE`.
- `enforce_adjudicator_three_person_sod()` (`BEFORE INSERT OR UPDATE` on `adjudications`) — raises `42501` when `organizations.strict_adjudicator_sod = TRUE` and `adjudicator_user_id` matches either `reviewer_a_user_id` or `reviewer_b_user_id`.

---

## 7. Explanation of the Historical 19-versus-20 Discrepancy

The apparent conflict between "19 RLS tables" and "20 tables" is completely resolved by comparing all four sources:

| Source | Total Tables | RLS Tables | Non-RLS Tables | Exact Explanation |
| :--- | :---: | :---: | :---: | :--- |
| **PostgreSQL 16.16 Live Catalog (`pg_class`)** | **26** | **19** | **7** | Ground truth: `2` identity/RBAC tenant tables (`organization_memberships`, `membership_role_assignments`) + `16` Dataset Atelier tenant tables + `1` unified `audit_events` = **19** RLS tables; plus `7` platform/infrastructure tables = **26** total. |
| **Codebase (`ALL_RLS_ENFORCED_TABLES` in `server/db/constants.ts`)** | — | **19** | — | Matches PostgreSQL 16.16 catalog 100% (`verifyRlsEnforcement` checks all 19 tables). |
| **Phase 1 Architecture Plan (`PF-04 §2.2`)** | **29** *(planned across PF-01..PF-07)* | — | — | Phase 1 design included `user_credentials` (merged into `users`), `password_reset_tokens` (deferred), `storage_objects` (deferred to **PF-03**), and `idempotency_keys` (deferred to later API work package), and omitted `schema_migrations` from its 29-table domain list. |
| **Earlier PF-02 Chat Completion Summary** | — | Claimed "19", listed "20" | — | **Root cause of discrepancy:** The prior chat completion message (written after conversation compaction) misquoted table names from memory rather than querying `pg_policies`: it wrote `user_role_assignments` (actual: `membership_role_assignments`), included `platform_break_glass_grants` (actual: non-RLS `break_glass_grants`), split `audit_events` into two nonexistent tables (`security_audit_events` and `dataset_audit_events`), omitted `dataset_category_counters`, and placed two names on bullet #19 — producing 20 misstated names under a "19" heading. |

**Repository Documentation Verification:** Direct grep across all files in `docs/architecture/production-foundation/` (`PF-01` through `PF-10`) confirmed that **none** of those nonexistent table names or the erroneous 19-vs-20 list were ever written into any repository document. Therefore, no historical Phase 1 design documents required alteration; this audit establishes the authoritative catalog-backed PF-02 inventory.

---

## 8. Non-RLS Table Security Assessment (All 7 Non-RLS Tables)

Every one of the **7** tables without PostgreSQL RLS was audited against all six security criteria:

| # | Table | 1. Purpose & Tenant Sensitivity | 2. Why RLS Is Omitted | 3. `patroner_app` Privileges | 4. Application-Layer Access Control | 5. Cross-Tenant Leakage Risk | 6. Hardening Assessment |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `organizations` | Master tenant registry (`id`, `slug`, `display_name`, `status`, quotas, `strict_adjudicator_sod`). Contains tenant metadata, no garment/evidence content. | Table PK `id` *is* the tenant ID; needed during login, session hydration, active-org switching, and platform org administration before/across tenant context. | `SELECT, INSERT, UPDATE, DELETE` | `/api/v1/platform/orgs*` strictly gated to `platform_admin`; non-platform users receive only organizations for which they hold an active membership (`GET /api/v1/auth/me`). | **Low** — tested (`GET /api/v1/platform/orgs` returns `403` for `org_admin`). | Acceptable for platform registry; consider removing `DELETE` grant from `patroner_app` (`organizations` uses status lifecycle, not hard delete). |
| 2 | `users` | Global identity directory (`email`, `password_hash`, `mfa_totp_secret_enc`, `is_platform_admin`, `status`). A single user may hold memberships across multiple orgs (`PF-02`). | Global pre-tenant identity lookup is required at `POST /api/v1/auth/login` by `normalized_email` before any tenant context exists. | `SELECT, INSERT, UPDATE, DELETE` | `GET /api/v1/admin/users` joins against RLS-enforced `organization_memberships` inside `withTenantTransaction` so `org_admin` sees only users within their active organization. | **Low** — verified in `multi-tenant-api.test.ts` (Org A Admin never sees Org B users). | Acceptable; keep password/MFA secret columns strictly internal to `PostgresIdentityRepository`. |
| 3 | `user_oidc_identities` | External OIDC subject-to-user mapping (`provider`, `provider_subject`, `user_id`). | Pre-tenant SSO subject resolution at callback time before tenant context exists. | `SELECT, INSERT, UPDATE, DELETE` | Not yet wired to live external OIDC providers in PF-02. | **Low** — no tenant domain data stored. | Acceptable. |
| 4 | `auth_sessions` | Opaque SHA-256 session tokens, CSRF secret hash, `user_id`, `active_organization_id`, `mfa_verified_at`, expiry/revocation. | Looked up by `token_hash` on every authenticated request *before* deriving `active_organization_id` to enter a tenant transaction. | `SELECT, INSERT, UPDATE, DELETE` | `PostgresIdentityRepository.getSessionByTokenHash` verifies non-revoked/unexpired session, checks user/org/membership active status, and rejects client-supplied org overrides (`403 TENANT_CONTEXT_DENIED`). | **Low** — cryptographically opaque 256-bit tokens hashed with SHA-256; active-org switch validates active membership (`403 TENANT_ACCESS_DENIED`). | Acceptable; cannot have tenant RLS without circular bootstrap dependency. |
| 5 | `break_glass_grants` | Time-bounded (`<= 4h` DB `CHECK`), ticket-backed emergency grants (`platform_admin_user_id`, `organization_id NOT NULL`, `ticket_ref`, `expires_at`, `revoked_at`). | Managed exclusively by `platform_admin` across target organizations (`POST/DELETE /api/v1/platform/break-glass`) and evaluated during session authorization. | `SELECT, INSERT, UPDATE, DELETE` | Enforced in `server/auth/router.ts` & `middleware.ts`: requires `platform_admin` + TOTP MFA enrollment + step-up TOTP verification; `findActiveBreakGlassForUser` filters explicitly by `organization_id = $activeOrgId`. Tested: Org A grant returns `403` when switched to Org B. | **Low** (application-enforced single-org scope verified). | **`OBS-02` (Minor):** Add `trg_immutable_org_id` trigger on `break_glass_grants` and revoke `DELETE` from `patroner_app` (revocation uses `revoked_at`, preserving audit history). |
| 6 | `purged_organizations_tombstone` | Immutable governance tombstone for permanently purged organizations (`organization_id PK`, `slug`, `purged_at`, `approved_by_user_id`, `final_manifest_sha256`). | Global governance registry recording formerly existing organizations after offboarding/purge (tenant no longer active). | `SELECT, INSERT, UPDATE, DELETE` | Not yet mutated by runtime endpoints in PF-02 (future offboarding workflow). | **Low** — contains only purged org ID/slug/hash tombstone. | **`OBS-01` (Minor):** Should be append-only like `audit_events` — revoke `UPDATE`/`DELETE` from `patroner_app` and add `prevent_append_only_mutation` trigger in a future hardening migration. |
| 7 | `schema_migrations` | Tracks applied SQL migration versions (`version`, `name`, `checksum_sha256`, `applied_at`). | DDL infrastructure metadata owned and read exclusively by `patroner_migrator`. | **NONE** (`DENIED: 42501`) | Never accessed by runtime application server. | **None** — `patroner_app` has zero grants (verified via negative `SELECT` check). | **Optimal.** |

---

## 9. Runtime Role and Privilege Evidence

### 9.1 Verbatim `pg_roles` Catalog Output

| `rolname` | `rolsuper` | `rolbypassrls` | `rolcreatedb` | `rolcreaterole` | `rolcanlogin` | `rolinherit` | Role Boundary Assessment |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `patroner_app` | `false` | `false` | `false` | `false` | `true` | `true` | **PASS** — strict least-privilege runtime role (`assertAppRoleLeastPrivilege` enforces `rolsuper = false` AND `rolbypassrls = false` AND PG `>= 160000`). |
| `patroner_migrator` | `false` | `false` | `false` | `false` | `true` | `true` | **PASS** — non-superuser schema/table owner used solely for migrations (`0001`–`0004`). |
| `postgres` | `true` | `true` | `true` | `true` | `true` | `true` | **PASS** — cluster bootstrap superuser only; **rejected** by `assertAppRoleLeastPrivilege` with `UnsafeDatabaseRoleError`. |

### 9.2 `patroner_app` Table Grants (`information_schema.role_table_grants`)

- **Total public tables with grants to `patroner_app`:** **`25`** of `26`.
- **Excluded table (0 grants):** `schema_migrations`.
- **Append-only tables (`{INSERT, SELECT}` only — zero `UPDATE`/`DELETE` grants):** `audit_events`, `garment_history_entries`, `dataset_snapshots` (`3` tables).
- **Standard DML tables (`{DELETE, INSERT, SELECT, UPDATE}`):** remaining `22` tables (see Section 5).

### 9.3 Negative Privilege & DDL Boundary Proofs (Executed as `patroner_app`)

| Negative Security Probe | Observed Result | Verdict |
| :--- | :--- | :---: |
| `SELECT * FROM schema_migrations` | Rejected — SQLSTATE `42501`: `permission denied for table schema_migrations` | **PASS** |
| `CREATE TABLE rogue_table (id int)` | Rejected — SQLSTATE `42501`: `permission denied for schema public` | **PASS** |
| `ALTER TABLE datasets DISABLE ROW LEVEL SECURITY` | Rejected — SQLSTATE `42501`: `must be owner of table datasets` | **PASS** |
| `assertAppRoleLeastPrivilege(superuserPool)` | Rejected — throws `UnsafeDatabaseRoleError` | **PASS** |
| `UPDATE` / `DELETE` on `audit_events`, `garment_history_entries`, `dataset_snapshots` as `patroner_app` | Rejected — SQLSTATE `42501`: `permission denied` | **PASS** |

---

## 10. Adversarial Tenant-Isolation Results (21 Scenarios)

Each scenario below explicitly separates **Database-Level RLS / Trigger / FK Enforcement** from **Application / API / Middleware Enforcement**:

| # | Adversarial Scenario | Enforcement Layer | Exact Observed Outcome | Verdict |
| :---: | :--- | :--- | :--- | :---: |
| 1 | Missing `app.current_org_id` across all **19** RLS tables | **DB-Level RLS** (`patroner_app`) | `0` rows returned on every single one of the 19 RLS tables. | **PASS** |
| 2 | Empty string `app.current_org_id = ''` | **DB-Level RLS** + App Guard | Direct SQL returns `0` rows (`app_current_org_id()` → `NULL`); `withTenantTransaction` rejects with `TenantContextError`. | **PASS** |
| 3 | Invalid non-UUID `app.current_org_id = 'not-a-valid-uuid'` / `'org_patroner_atelier'` | **DB-Level RLS** + App Guard | Direct SQL returns `0` rows (regex guard prevents cast error); `withTenantTransaction` rejects with `TenantContextError`. | **PASS** |
| 4 | Cross-tenant `SELECT` (Org A querying Org B garment by UUID & full scan) | **DB-Level RLS** (`patroner_app`) | Full scan returned only Org A rows; direct `WHERE id = $orgBGarmentId` returned `0` rows. | **PASS** |
| 5 | Cross-tenant `INSERT` (Org A context inserting row with `organization_id = ORG_B`) | **DB-Level RLS** (`WITH CHECK`) | Rejected — SQLSTATE `42501`: `new row violates row-level security policy for table "garments"`. | **PASS** |
| 6 | Cross-tenant `UPDATE` (Org A context updating Org B row by UUID) | **DB-Level RLS** (`USING`) | `rowCount = 0`; Org B row verified completely unmodified. | **PASS** |
| 7 | Cross-tenant `DELETE` (Org A context deleting Org B row by UUID) | **DB-Level RLS** (`USING`) | `rowCount = 0`; Org B row verified intact. | **PASS** |
| 8 | Cross-tenant composite FK forgery (Org B garment referencing Org A `collection_id`) | **DB-Level Composite FK** | Rejected — SQLSTATE `23503`: `violates foreign key constraint "garments_organization_id_collection_id_fkey"`. | **PASS** |
| 9 | `organization_id` mutation attempt on existing row | **DB-Level Trigger** (`trg_immutable_org_id`) | Rejected — SQLSTATE `42501`: `organization_id is immutable and cannot be transferred across tenants`. | **PASS** |
| 10 | Pooled connection reuse (`max: 1` pool) after `COMMIT` | **DB-Level `SET LOCAL`** | Org A saw `1` dataset in tx; immediate next query on same connection without context saw `0` rows. | **PASS** |
| 11 | Pooled connection reuse (`max: 1` pool) after SQL error / `ROLLBACK` | **DB-Level `SET LOCAL`** | After intentional throw + `ROLLBACK`, same pooled connection saw `0` rows without context and only Org B rows when switched to Org B. | **PASS** |
| 12 | `audit_events` tenant vs platform scope isolation | **DB-Level RLS** (`audit_events_*_policy`) | Org A context saw only Org A events (`organization_id = ORG_A`); `app.audit_scope = 'platform'` saw only `organization_id IS NULL` events; no context saw `0` rows. | **PASS** |
| 13 | Append-only immutability on `audit_events`, `garment_history_entries`, `dataset_snapshots` | **Defense-in-Depth (Grants + FORCE RLS + Trigger)** | `patroner_app`: `42501 permission denied`. `patroner_migrator` (table owner, `FORCE RLS`, no context): `rowCount = 0` (RLS blocks row visibility). `postgres` superuser (`BYPASSRLS`): `BEFORE UPDATE`/`DELETE` triggers reject with SQLSTATE `42501` (`Table "..." is append-only; UPDATE/DELETE operations are prohibited`) on all 3 tables! | **PASS** |
| 14 | Locked submitted E2 `annotations` mutation/deletion | **DB-Level Trigger** (`trg_annotations_locked_immutable`) | Both `UPDATE` and `DELETE` rejected — SQLSTATE `42501`: `Locked submitted E2 annotation ... cannot be modified`. | **PASS** |
| 15 | OD-04 3-person adjudicator Separation of Duties (Reviewer A & B self-adjudication vs 3rd adjudicator) | **DB-Level Trigger** (`trg_adjudications_sod`) + API | Reviewer A & Reviewer B inserts both rejected with SQLSTATE `42501` (`OD-04 Separation of Duties violation`); independent 3rd adjudicator succeeded (`1` row inserted). | **PASS** |
| 16 | `auth_lookup` isolation on `organization_memberships` | **DB-Level RLS** (`org_memberships_*_policy`) | Setting `app.auth_lookup_user_id` allowed `SELECT` of only that user's own membership rows; `UPDATE` under auth-lookup context (no `app.current_org_id`) affected `0` rows. | **PASS** |
| 17 | Client-supplied tenant spoofing (`X-Patroner-Org-Id` header & `?organizationId=` query) | **API Middleware** (`server/auth/middleware.ts`) | Both rejected with HTTP `403` (`errorCode: TENANT_CONTEXT_DENIED`). | **PASS** |
| 18 | Unauthorized active-organization switch (`POST /api/v1/auth/active-organization`) | **API / Identity Repo** | Rejected with HTTP `403` (`errorCode: TENANT_ACCESS_DENIED`). | **PASS** |
| 19 | Cross-tenant media, pattern download, export & review assignment forgery | **API + DB RLS + Tenant Blob Prefix** | Org B fetching Org A preview image or pattern PDF returned `404`; Org A export contained only Org A garment; assigning Org B reviewer to Org A garment rejected (`400`). | **PASS** |
| 20 | Platform Admin ambient access & single-org Break-Glass MFA isolation | **API + RBAC + Break-Glass Service** | Platform Admin ambient `GET /api/v1/dataset-atelier/state` returned `403`; break-glass without MFA returned `403 MFA_ENROLLMENT_REQUIRED`; break-glass for Org A allowed Org A read (`200`), remained `403` when switched to Org B, and returned `403` immediately after `DELETE /api/v1/platform/break-glass`. | **PASS** |
| 21 | Suspended org, suspended membership & `removed` membership fail-closed | **API Middleware + Session Revocation** | Suspending Org B immediately returned `403` for Org B admin; suspending Org B reviewer returned `401`/`403`; setting membership to `removed` immediately revoked active session (`401`), and a fresh re-login (see `OBS-04`) returned `roles: []` and failed closed on `/api/v1/dataset-atelier/state` with `403 MEMBERSHIP_NOT_ACTIVE`. | **PASS** *(with `OBS-04`)* |

---

## 11. Migration and Local-Data Integrity Results

### 11.1 `.patroner-local-data` Before-Audit vs. After-Audit Inventory

| Check Timestamp (UTC) | Directory Entries Present | Files Present | SHA-256 Digest Changes |
| :--- | :--- | :---: | :---: |
| **BEFORE Audit (`2026-12-05 19:30 UTC`)** | `.patroner-local-data/`, `auth/`, `dataset-atelier/`, `dataset-atelier/blobs/{originals,previews,patterns}` (all timestamped `Dec 5 19:15`) | **0 files** | Baseline captured |
| **AFTER Audit (`2026-12-05 19:51 UTC`)** | Identical 7 empty directories (`Dec 5 19:15`) | **0 files** | **0 modifications / 0 creations / 0 deletions** |

*Local Data Ephemerality Note:* In an earlier container instance on the same day, `.patroner-local-data/auth/identity-store.json` had existed (`14,424` bytes) from interactive preview testing; a subsequent container rebuild at `19:15 UTC` reset `.patroner-local-data/` to clean empty directories. `store.json` and `graph-layout.json` are unmaterialized (`0` garments, `0` blobs).

### 11.2 Live Dry-Run & Synthetic Populated Migration Verification

1. **Read-Only Dry-Run on Real `.patroner-local-data`** (`npx --yes tsx scripts/migrate-local-to-pg.ts --dry-run`, exit `0`):
   - `Ready For Execute: YES`, `Validation Errors: 0`, `Warnings: 1` (expected notice that `store.json` is absent and `PGQ-001` remains an empty seeded shell).
2. **Synthetic Populated Fixture End-to-End Proof** (isolated `/tmp/patroner-audit-mig-*` fixture containing `1` collection, `1` garment with history, `1` E1 evidence image with `2` SHA-256 PNG blobs, and `1` `graph-layout.json` node, executed against ephemeral PostgreSQL 16.16 and deleted on teardown):
   - `--dry-run`: `ok: true`, `referencedBlobs: 2`, `verifiedBlobs: 2`, `store.json SHA-256: 6637742fa4c43e6f7763e87281cc41437ed986885e551a816e873c55c6c9adab`.
   - `--execute`: `ok: true`, `sourceFilesUnmodified: true`, `verifiedCounts: { collections: 1, garments: 1, evidenceImages: 1, graphLayoutNodes: 1 }`, `crossTenantLeakCheckPassed: true` (`0` rows visible to random second org UUID).

---

## 12. Previous Runtime Error Investigation (`"1 error running the code"`)

An evidence-only investigation was performed across `/app/applet`, `/tmp`, and hidden workspace folders:

- **Directly Verified Container State:**
  - `.playwright-cli/` does not exist in the current container.
  - `.git/` does not exist in `/app/applet` (invoking `git status` returns exit code `128`).
  - No server crash logs, stack traces, or AI Studio tool-runner UI logs are persisted inside `/app/applet` or `/tmp` from prior turns (the container filesystem was refreshed at `19:15 UTC`).
  - All current application builds (`bun run lint`, `bun run build`) and automated tests (`bun run test`, `1,171` passed / `0` failed) execute with exit code `0`.
- **Honest Attribution Boundary:**
  - The `"1 error running the code"` indicator is rendered by the Google AI Studio host UI wrapper when any shell/tool invocation within a turn returns a non-zero exit code. Because AI Studio UI-wrapper telemetry from earlier conversation turns is not stored inside the container, the exact historical command that triggered that specific badge **cannot be forensically recovered from disk** and is **not** guessed here. Known non-zero command classes observed in this environment include `git status` in a non-git container (exit `128`) and transient verification commands prior to fixes. Importantly, **zero runtime, compilation, or test errors reproduce in the current codebase.**

---

## 13. Full Automated Test Results

**Runner Discovery Confirmation:** Inspection of `scripts/test-runner.ts` (line 35: `testRoots = [path.join(rootDir, 'src'), path.join(rootDir, 'server')]`) confirms that `bun run test` **automatically discovers and executes all 83 test files**, including all **10** server test files (`postgres-rls-isolation.test.ts` and `multi-tenant-api.test.ts` included).

| Command Executed | Scope / Files | Total | Passed | Failed | Skipped | Exit Code | Duration |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `bun run test` | All **83** test files (`src/` + `server/`, `196` suites) | `1,172` | `1,171` | **`0`** | `1` *(pre-existing baseline skip)* | **`0`** | `226.9 s` (`225,840.9 ms` test time) |
| `npx --yes tsx --test server/__tests__/postgres-rls-isolation.test.ts server/__tests__/multi-tenant-api.test.ts` | Standalone PF-02 PostgreSQL 16.16 RLS (`9` tests) + Multi-Tenant API (`7` tests) | `16` | `16` | **`0`** | `0` | **`0`** | `7.2 s` (`5,785.1 ms` test time) |
| `bun run lint` (`tsc --noEmit`) | Full TypeScript strict type-check | — | PASS | **`0`** | — | **`0`** | `11.0 s` (`11,012 ms`) |
| `bun run build` (`vite build`) | Production client bundle (`1,897` modules) | — | PASS | **`0`** | — | **`0`** | `3.2 s` (`3,198 ms`) |
| `node scripts/verify-tr01-protected-paths.mjs` | TR-01 Frozen & Protected Path Ledger | `200` | `200` | **`0`** | — | **`0`** | `< 1 s` |

---

## 14. Protected-Path and Governance Verification

`node scripts/verify-tr01-protected-paths.mjs` returned **`ok: true`**, `checkedFiles: 200`, `violations: []` (`m00ProtectedOuterSha256: f6715ac71be0eb161ab79f616533d2f020462857dd4569d168e2e57fefd310c3`, `allFrozenOuterSha256: 66422cd93caecaf56a3674858d38ba9570feae9859e6e1f02c1dc64457025d38`, `m00InfraOuterSha256: 95283f0bd472b710befcf3f658bf460480327401f2e8a445086fd7ca994a2830`).

All **16** immutable Patroner governance invariants remain 100% preserved:

| # | Governance Invariant | Status | Verification Evidence |
| :---: | :--- | :---: | :--- |
| 1 | `M00: NOT ACCEPTED` | **PRESERVED** | Confirmed unchanged across governance artifacts & `admin-registry.ts`. |
| 2 | `Gate Auth-2/3/4: CLOSED` | **PRESERVED** | No engine/grading/CAD/release gates opened. |
| 3 | `DEC-13 Stage 2: CLOSED` | **PRESERVED** | Unchanged. |
| 4 | `P1-3: NOT AUTHORIZED` | **PRESERVED** | Zero `P1-3` implementation. |
| 5 | `M02: BLOCKED` | **PRESERVED** | Unchanged. |
| 6 | `AC-09: PENDING` | **PRESERVED** | Qualification remains pending real PGQ-001 dataset completion. |
| 7 | `M04a: ACCEPTED` | **PRESERVED** | Baseline preserved. |
| 8 | `M04b: BLOCKED` | **PRESERVED** | Unchanged. |
| 9 | `WP-D: NOT AUTHORIZED` | **PRESERVED** | Zero WP-D changes. |
| 10 | `isProductionReady: false` | **PRESERVED** | Verified in `src/features/admin/admin-registry.ts:428` and `multi-tenant-api.test.ts` (`bootstrap-status`). |
| 11 | `isCertified: false` | **PRESERVED** | Verified in `src/features/admin/admin-registry.ts:429` and `multi-tenant-api.test.ts`. |
| 12 | `externalCadInteroperabilityVerified: false` | **PRESERVED** | Verified in `src/features/admin/admin-registry.ts:432`. |
| 13 | `Payload v2 & v3: FROZEN` | **PRESERVED** | Verified via `verify-tr01-protected-paths.mjs` (`200/200`). |
| 14 | `Three independent authoring history stacks: PRESERVED` | **PRESERVED** | Zero edits to authoring stacks. |
| 15 | `OPP-2A: INDEPENDENT AND UNTOUCHED` | **PRESERVED** | Verified via TR-01 protected paths. |
| 16 | `TR-01 Protected Paths (200/200): ZERO VIOLATIONS` | **PRESERVED** | `violations: []`, exit code `0`. |

---

## 15. Remaining Defects and Residual Risks

### 15.1 Critical & High Security Defects
- **None (`0` found).**

### 15.2 Minor Observations & Hardening Recommendations (Non-Blocking)

| ID | Severity | Component | Observation & Recommended Follow-Up (Requires Separate Authorization) |
| :---: | :---: | :--- | :--- |
| **`OBS-01`** | Low (Hardening) | `purged_organizations_tombstone` (`server/db/pool.ts`, `0003`) | `patroner_app` currently holds `SELECT, INSERT, UPDATE, DELETE` grants on `purged_organizations_tombstone`. Restrict to `SELECT, INSERT` and attach `prevent_append_only_mutation` before implementing tenant purge workflows. |
| **`OBS-02`** | Low (Hardening) | `break_glass_grants` (`0003`, `server/db/pool.ts`) | `break_glass_grants` has `organization_id NOT NULL` without `trg_immutable_org_id` and grants `DELETE` to `patroner_app`. Add `trg_immutable_org_id` and revoke `DELETE` (revocation uses `revoked_at`). |
| **`OBS-03`** | Low (Clarity) | `organization_memberships` & `membership_role_assignments` (`0003`) | Write policies (`org_memberships_write_policy`, `role_assignments_write_policy`) use `FOR ALL` alongside `FOR SELECT` auth-lookup policies. Safe because `FOR ALL` requires `organization_id = app_current_org_id()`, but narrowing write policies explicitly to `FOR INSERT`, `FOR UPDATE`, `FOR DELETE` makes intent self-documenting. |
| **`OBS-04`** | Low (UX/Defense-in-Depth) | `POST /api/v1/auth/login` (`server/auth/router.ts`) | When a non-platform user's sole membership is set to `status = 'removed'`, existing sessions are immediately revoked (`401`) and tenant routes fail closed (`403 MEMBERSHIP_NOT_ACTIVE`), but a fresh `POST /api/v1/auth/login` still returns HTTP `200` with `roles: []` and the default organization metadata. Consider rejecting login or omitting inactive organization metadata when a non-platform user has zero active memberships. |
| **`OBS-05`** | Low (Operational) | `.env.example` / `server/db/migrator.ts` | `PATRONER_MIGRATOR_DATABASE_URL` is documented in `.env.example`, and `runMigrationsUp`/`Down` exist as TypeScript library functions, but no standalone CLI entrypoint script (`scripts/run-db-migrations.ts`) is wired yet for external CI/CD deployments. |
| **`OBS-06`** | Low (Dev Env) | `server/__tests__/helpers/pg-test-cluster.ts` | PostgreSQL 16 tests require `/usr/lib/postgresql/16/bin` locally. Because the AI Studio container image does not pre-install PostgreSQL 16 across resets, `bun run test` will fail on those 2 suites after a fresh container reset unless PG16 binaries are present or an external `PATRONER_DATABASE_URL` test harness is configured. |

### 15.3 Residual Operational Risks
- **Local Development Mode Fallback:** While `PATRONER_DATABASE_URL` remains intentionally unset in the single-instance embedded preview, runtime persistence uses `LocalDevFileIdentityRepository` and `LocalFileDatasetStorageAdapter` (not PostgreSQL RLS). Production deployment must enforce `PATRONER_DATABASE_URL` (as `patroner_app`) with `NODE_ENV=production` fail-closed guards.
- **Lockfile Parity (`PF-ADR-011`):** `package-lock.json` remains absent (`bun.lock` is authoritative).

---

## 16. PF-03 Dependency Assessment

**PF-02 Readiness as Foundation for PF-03:**
PF-02 provides a verified, catalog-backed multi-tenant foundation ready to support PF-03 (Tenant-Scoped Object Storage, Fashion Asset Management & Secure Media Delivery):

- Tenant primary-key isolation (`organizations.id`), `withTenantTransaction` (`SET LOCAL app.current_org_id`), composite `(organization_id, ...)` foreign-key patterns, `FORCE ROW LEVEL SECURITY` templates, `trg_immutable_org_id`, append-only audit logging (`audit_events`), and least-privilege role separation (`patroner_migrator` vs `patroner_app`) are all verified in live PostgreSQL 16.16.
- PF-03 will extend the schema additively (migration `0005+`) to introduce `storage_objects` / unified fashion asset metadata tables under the exact same `organization_id NOT NULL` + `ENABLE/FORCE ROW LEVEL SECURITY` + `trg_immutable_org_id` + tenant-prefixed object key (`tenants/{organization_id}/...`) invariants.
- Recommended pre-PF-03 or bundled PF-03 hardening: fold `OBS-01`, `OBS-02`, and `OBS-05` into the next authorized migration/work package so all governance tombstones and migration CLIs are hardened alongside asset storage.

**HARD STOP GATE ENFORCED:**
- **PF-03 IS NOT AUTHORIZED AND HAS NOT BEEN STARTED.**
- Zero application source files, migrations, RLS policies, local user data, or external cloud resources were modified or provisioned during this audit.
- Execution stops here pending explicit Project Owner sign-off on this acceptance audit and separate authorization for PF-03 (or PF-02 minor-observation hardening).
