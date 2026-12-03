# PF-06 — MIGRATION, INTEGRITY VERIFICATION & RECOVERY PLAN

- **Document ID:** `PF-06`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Phase 1 Design Only)

---

## 1. Migration Scope & Source-to-Target Inventory

This plan governs the controlled transition from the current local-development file store (`.patroner-local-data/dataset-atelier/`) to the production multi-tenant **PostgreSQL 16+ (with RLS) + S3-Compatible Object Storage** persistence layer, while keeping `LocalFileDatasetStorageAdapter` functional for local offline development and unit testing.

### 1.1 Source Artifact Mapping
| Local Source Artifact (`.patroner-local-data/dataset-atelier/`) | Production Target | Transformation & Integrity Rule |
| :--- | :--- | :--- |
| `store.json` → `dataset` (`PGQ-001`) | `organizations` (`org_patroner_atelier`) + `datasets` (`code = 'PGQ-001'`) | Bootstrap organization created first; deterministic UUIDv5 or mapped UUID assigned to `PGQ-001`; all child rows stamped with `organization_id`. |
| `store.json` → `collections[]` | `collections` | Preserves `code`, `name`, `season_or_group`, `description`, `created_at`; maps legacy `createdBy` text to bootstrap/system operator `user_id` + preserves original string in migration audit metadata. |
| `store.json` → `garments[]` + `history[]` | `garments` + `garment_history_entries` + `dataset_category_counters` | Preserves exact `garment_code` (`PGQ-001-DR-001`), `record_version`, `rights_clearance_state`, `lifecycle_state`; seeds `dataset_category_counters.last_seq` to `MAX(seq)` per category so next ID never collides. |
| `blobs/originals/{sha}.{ext}`, `blobs/previews/{sha}.{ext}` + `evidenceImages[]` | Object Storage `tenants/{org_id}/datasets/{ds_id}/{originals,previews}/{sha}.{ext}` + `storage_objects` + `evidence_images` | Re-hashes every binary file on read and asserts computed SHA-256 == filename SHA-256 == `store.json` digest before upload; aborts migration on any mismatch. |
| `blobs/patterns/{sha}.{ext}` + `technicalPatterns[]` | Object Storage `tenants/{org_id}/datasets/{ds_id}/patterns/{sha}.{ext}` + `storage_objects` + `technical_patterns` | Preserves `classification`, `authority_level`, `is_e3_ground_truth`; enforces DB check that AI reconstructions can never be marked `is_e3_ground_truth = true`. |
| `store.json` → `reviewAssignments[]`, `annotations[]`, `adjudications[]` | `review_assignments`, `annotations`, `adjudications` | Maps legacy free-text `reviewerName` / `adjudicatorName` via an explicit operator-approved `actor-identity-map.json` to distinct real `users.id` records (`reviewer_a_user_id !== reviewer_b_user_id`). Unmapped legacy strings fail dry-run until resolved! |
| `store.json` → `graphCustomEdges[]`, `benchmarkPartitions`, `snapshots[]`, `benchmarkRuns[]`, `aiSuggestions[]` | Corresponding PostgreSQL tables + frozen snapshot manifest object in `snapshots/` | Preserves exact `manifest_sha256` and `qualification_claimed = false`. |
| `store.json` → `auditEvents[]` | `audit_events` (re-chained sequentially from oldest to newest) | Orders existing events chronologically, computes Genesis + chained `event_hash`, and appends final `MIGRATION_LOCAL_TO_PG_COMPLETED` event referencing source `store.json` SHA-256. |
| `graph-layout.json` | `graph_layouts` (`owner_user_id = NULL` org shared default) | Migrated independently; asserts `garments.record_version` unchanged (`0` diffs). |

*Current Verified Baseline Note (`03 Dec 2026`):* Direct inspection of `.patroner-local-data/dataset-atelier/` confirmed 0 garments, 0 photographs, 0 patterns, 0 annotations, and 0 adjudications currently persisted on disk. Executing `PF-01`–`PF-07` **before** physical PGQ-001 workshop intake begins minimizes migration risk to near-zero; nevertheless, the full migration tool and verification harness are mandatory so any staging or pre-production data created beforehand migrates with 100% cryptographic fidelity.

---

## 2. Five-Phase Controlled Migration Procedure

### Phase M1 — Pre-Flight Backup & Freeze
1. Announce maintenance window and put the legacy local-file server into read-only mode (or stop Express process cleanly so no concurrent `store.json` write occurs).
2. Create an immutable timestamped archive of `.patroner-local-data/dataset-atelier/` (`tar -czf backup-local-da-<timestamp>.tar.gz`) and compute its SHA-256 checksum (`backup.sha256`).
3. Run legacy disk integrity check (`verifyBlobsOnDisk`) and export canonical pre-migration manifest (`pre-migration-manifest.json` + `preManifestSha256`).

### Phase M2 — Schema Provisioning & Dry-Run Validation
1. Provision PostgreSQL 16+ database with dedicated roles (`patroner_migrator`, `patroner_app`, `patroner_backup`) and private S3-compatible object bucket (public access blocked, encryption + versioning enabled).
2. Execute all SQL migrations (`0001` through latest) via `patroner_migrator` and verify RLS (`FORCE ROW LEVEL SECURITY`) + append-only triggers are active on all target tables.
3. Bootstrap initial `platform_admin`, `org_patroner_atelier`, and real reviewer/adjudicator user accounts (`actor-identity-map.json`).
4. Run idempotent migration tool in **dry-run mode** (`tsx scripts/migrate-local-to-pg.ts --source .patroner-local-data/dataset-atelier --actor-map actor-identity-map.json --dry-run`):
   - Validates JSON schema integrity, all foreign-key references, all binary blob digests on disk, actor-to-user mapping completeness, and Separation of Duties (`reviewerA !== reviewerB`).
   - Emits a structured dry-run report; **zero writes** to PostgreSQL or Object Storage.

### Phase M3 — Controlled Data & Blob Transfer
1. Execute live migration (`--execute`):
   - **Step A (Blobs):** Uploads every verified `originals`, `previews`, and `patterns` binary to `tenants/{org_id}/datasets/{ds_id}/{bucket}/{sha256}.{ext}` with checksum verification (`Content-SHA256` / ETag / read-back verification).
   - **Step B (Database):** Opens a **single ACID PostgreSQL transaction** (`SET LOCAL app.current_org_id = org_patroner_atelier`), inserts all normalized entities in dependency order, verifies every row count, builds the initial cryptographic hash chain on `audit_events`, and commits atomically. If ANY row or constraint fails, PostgreSQL rolls back 100% cleanly.

### Phase M4 — Post-Migration Cryptographic Parity Verification
Run `tsx scripts/verify-migration-parity.ts`:
1. **Entity Count Parity:** Compares exact counts across all 13 entity groups (`collections`, `garments`, `garment_history_entries`, `evidence_images`, `technical_patterns`, `review_assignments`, `annotations`, `adjudications`, `ai_suggestions`, `graph_custom_edges`, `benchmark_partitions`, `dataset_snapshots`, `benchmark_runs`).
2. **Binary Digest Parity:** Verifies 100% of `storage_objects` exist in Object Storage and match `original_sha256`, `preview_sha256`, and pattern `sha256`.
3. **Canonical Manifest Parity:** Generates post-migration domain export manifest from PostgreSQL and compares every domain record field-by-field against `pre-migration-manifest.json` (excluding expected structural additions: `organizationId`, `userId`, `storageMode`, `securityPosture`).
4. **Graph Layout Isolation Check:** Confirms `graph_layouts` matches `graph-layout.json` and `garments.record_version` is identical to pre-migration values.
5. **Security & RLS Smoke Test:** Executes read/write probe as `patroner_app` without `app.current_org_id` (must return 0 rows) and with a synthetic secondary tenant (must return 0 PGQ-001 rows).

### Phase M5 — Controlled Cutover & Dual-Verification Window
1. Switch server environment configuration to `STORAGE_BACKEND=postgresql`, `BLOB_BACKEND=s3`, `AUTH_MODE=production`, and restart Express application.
2. Execute live smoke verification: login as `dataset_admin`, verify `GET /state` returns `securityPosture.authenticationImplemented: true`, inspect all 9 Dataset Atelier sub-modules, test Reviewer A/B blind isolation with two independent sessions, and verify `POST /integrity/verify` passes.
3. Retain read-only encrypted archive of `.patroner-local-data` off-host for 30 days as a cold rollback safety net before decommissioning local JSON files on the production host.

---

## 3. Rollback Strategy

### 3.1 Pre-Cutover Rollback (Failure in M2, M3, or M4)
- **Zero Impact:** Legacy `.patroner-local-data/dataset-atelier/` is untouched and read-only.
- **Action:** Abort migration, truncate/drop staging PostgreSQL schema or target org records, delete uploaded staging prefix `tenants/{org_id}/`, restore legacy server startup flag (`STORAGE_BACKEND=local`), and diagnose dry-run/parity error.

### 3.2 Post-Cutover Rollback (Severe Production Defect Within Rollback Window)
- **Scenario A — Application Regression (No Schema Corruption):** Revert container image to previous verified build (expand-and-contract migrations guarantee backward schema compatibility for N-1 app releases).
- **Scenario B — Emergency Revert to Pre-Cutover State (Only if < 1 hour post-cutover and zero irreversible external snapshots shared):**
  1. Freeze production traffic (maintenance mode).
  2. Export any delta mutations recorded since cutover from `audit_events` + PostgreSQL dump so zero operator work is lost.
  3. Restore PostgreSQL to pre-cutover PITR restore point (or restore legacy `.patroner-local-data` verified tarball only if returning to local non-production staging).
- **Schema Rollback Rule:** Never run destructive `DROP COLUMN` / `DROP TABLE` down-migrations in production; instead deploy compensating forward migrations (`000N+1`) after validating in staging.

---

## 4. Backup, Disaster Recovery & Restore Qualification

| Objective | Target | Mechanism |
| :--- | :--- | :--- |
| **Database RPO** | `<= 5 minutes` | Continuous PostgreSQL WAL archiving to encrypted backup bucket + daily automated full base backups. |
| **Database RTO** | `<= 60 minutes` | Automated PITR restore script into clean managed PostgreSQL instance + DNS/secret swap. |
| **Object Storage RPO** | `0 bytes` (committed blobs) | Bucket Versioning + Cross-AZ replication + WORM Object Lock on `originals/`, `patterns/`, `snapshots/`. |
| **Backup Encryption** | AES-256 / KMS | Separate backup encryption key and write-only backup IAM role (runtime app cannot delete backups). |
| **Purged-Tenant Non-Resurrection** | Mandatory | Every disaster-recovery restore runs `scripts/apply-purged-tenant-tombstones.ts` comparing restored `organizations` against the separate `purged_organizations_tombstone` compliance ledger and purging any resurrected offboarded tenant BEFORE opening traffic. |
| **Restore Verification Cadence** | Quarterly + Before Major Releases | Automated restore into isolated ephemeral staging DB -> run `verify-migration-parity`, `verify-audit-chain`, and `POST /integrity/verify` against read-only object storage replica. |
