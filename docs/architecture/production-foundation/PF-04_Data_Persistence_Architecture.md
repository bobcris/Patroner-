# PF-04 — PRODUCTION DATA PERSISTENCE & OBJECT STORAGE ARCHITECTURE

- **Document ID:** `PF-04`
- **Program:** Patroner — Dataset Atelier Production Foundation (Phase 1)
- **Status:** Phase 1 Architecture & Security Baseline (Design Only — Pending Owner Authorization)
- **Date:** 03 December 2026
- **Implementation Authorization:** **NONE** (Phase 1 Design Only; zero external accounts created, zero cloud spend incurred)

---

## 1. Storage Abstraction Strategy (Evolution of `DatasetAtelierStorageAdapter`)

Direct inspection of `server/dataset-atelier/storage-adapter.ts` reveals two structural constraints in the current interface:
1. All methods are **synchronous** (`readStore(): DatasetAtelierStoreData`, `writeStore(next: DatasetAtelierStoreData): void`, `putBlob(...)`), which matches local `fs.*Sync` calls but cannot back networked PostgreSQL or object storage.
2. Whole-store replacement (`readStore()` → mutate in memory → `writeStore()`) causes lost updates under concurrent multi-user traffic and scales poorly as garments, annotations, and audit events grow.

### 1.1 Async Repository & Blob Abstraction (`DatasetAtelierPersistencePort`)
Rather than discarding the adapter pattern, `PF-04` evolves it into two clean, composable async ports while **retaining `LocalFileDatasetStorageAdapter` for local development and automated tests**:

1. **`DatasetAtelierRepository` (Transactional Metadata & Domain Port):**
   - `storageMode: 'local-development-file-store' | 'postgresql-rls'`
   - Scoped operations accepting `ctx: AuthorizationContext` and executing atomically:
     - `getWorkspaceProjection(ctx, datasetId)` (applies server-side blind-review filtering in SQL / repository layer)
     - `createCollection(ctx, datasetId, input)`, `deleteCollection(ctx, datasetId, collectionId)`
     - `createGarment(ctx, datasetId, input)` (atomic category sequence allocation)
     - `updateGarment(ctx, datasetId, garmentId, patch, expectedVersion)` (optimistic concurrency)
     - `transitionGarmentLifecycle(ctx, datasetId, garmentId, input, expectedVersion)`
     - `deleteEmptyGarment(ctx, datasetId, garmentId)`
     - `recordEvidenceBatch(ctx, datasetId, garmentId, records)` / `updateEvidenceMetadata(...)`
     - `recordTechnicalPattern(ctx, datasetId, garmentId, record)`
     - `upsertReviewAssignment(ctx, datasetId, garmentId, assignment)`
     - `saveOrSubmitAnnotation(ctx, datasetId, garmentId, slot, input)` (with revision locking & auto-open adjudication)
     - `resolveAdjudication(ctx, datasetId, garmentId, decision)` (preserving Reviewer A/B rows untouched)
     - `getGraphLayout(ctx, datasetId, scope)` / `saveGraphLayout(ctx, datasetId, scope, layout, expectedVersion)` (strictly decoupled from `garments.record_version`)
     - `createGraphEdge(...)` / `deleteGraphEdge(...)`
     - `updateBenchmarkPartitions(...)` / `createSnapshot(...)`
     - `appendAuditEvent(tx, event)` / `queryAuditEvents(ctx, filter)` / `verifyAuditChain(ctx, orgId)`
     - `recordAiSuggestion(...)` / `buildExportManifest(ctx, datasetId)`
2. **`DatasetBlobStore` (Content-Addressed Binary Storage Port):**
   - Implementations: `LocalFileBlobStore` (dev/test, confined to `.patroner-local-data/dataset-atelier/blobs/`) and `S3CompatibleBlobStore` (production: Google Cloud Storage S3-interop / Cloud Storage native SDK, AWS S3, Cloudflare R2, or MinIO in controlled single-cluster deployments).
   - Methods: `putObject(tenantPrefix, bucket, sha256, ext, buffer, contentType)`, `getObjectStream(objectKey)`, `headObject(objectKey)`, `verifyObjectDigest(objectKey, expectedSha256)`, `createSignedDownloadUrl(objectKey, ttlSeconds, downloadFilename)`, `deleteObject(objectKey)` (strictly gated by retention/purge workflow).

**Local Dev & Test Continuity:** `LocalFileDatasetStorageAdapter` is wrapped in an async mutex-guarded adapter implementing `DatasetAtelierRepository` + `DatasetBlobStore`, preserving 100% offline local development and fast `node:test` execution with zero external DB dependency.

---

## 2. Production Relational Database Architecture (PostgreSQL 16+)

### 2.1 Why PostgreSQL 16+
- Directly aligns with **Patroner Architecture Correction Addendum v4.1 / `ADR-001` & `ADR-002`** (where PostgreSQL is already the canonical relational store for `services/fashion-engine` `M01`–`M08`), ensuring Dataset Atelier's schema integrates natively with the future Python Fashion World Model without a second database engine.
- Native **Row-Level Security (`FORCE ROW LEVEL SECURITY`)** provides database-kernel tenant isolation independent of application query bugs.
- Native **ACID transactions**, `JSONB` for structured 20-field observations/region markers, `BEFORE UPDATE OR DELETE` append-only triggers, `SELECT ... FOR UPDATE` deterministic ID allocation, and Point-in-Time Recovery (PITR).

### 2.2 Canonical Schema Overview (Normalized Multi-Tenant Tables)

#### A. Platform, Identity & Tenancy Plane
1. `organizations`: `id (UUID PK)`, `slug (TEXT UNIQUE)`, `display_name`, `status ('provisioning'|'active'|'suspended'|'offboarding'|'pending_purge'|'purged')`, `storage_quota_bytes (BIGINT)`, `garment_quota (INT)`, `retention_days (INT)`, `strict_adjudicator_sod (BOOLEAN DEFAULT TRUE)`, `created_at`, `updated_at`.
2. `users`: `id (UUID PK)`, `email_normalized (CITEXT UNIQUE)`, `display_name`, `status ('invited'|'active'|'suspended'|'deactivated')`, `is_platform_admin (BOOLEAN DEFAULT FALSE)`, `mfa_enabled (BOOLEAN DEFAULT FALSE)`, `mfa_totp_secret_enc (BYTEA)`, `created_at`, `updated_at`.
3. `user_credentials`: `user_id (UUID PK FK -> users)`, `password_hash (TEXT)`, `hash_algorithm ('argon2id'|'scrypt')`, `password_changed_at`, `failed_attempts (INT)`, `locked_until (TIMESTAMPTZ)`.
4. `user_identities`: `id (UUID PK)`, `user_id (UUID FK -> users)`, `provider (TEXT)`, `provider_subject (TEXT)`, `email_verified (BOOLEAN)`, `UNIQUE(provider, provider_subject)`.
5. `auth_sessions`: `id (UUID PK)`, `user_id (UUID FK -> users)`, `token_hash (CHAR(64) UNIQUE)`, `csrf_secret_hash (CHAR(64))`, `active_organization_id (UUID FK -> organizations NULL)`, `mfa_verified_at (TIMESTAMPTZ NULL)`, `ip_hash (CHAR(64))`, `user_agent_summary (TEXT)`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at (TIMESTAMPTZ NULL)`.
6. `password_reset_tokens`: `id (UUID PK)`, `user_id (UUID FK -> users)`, `token_hash (CHAR(64) UNIQUE)`, `expires_at`, `used_at (TIMESTAMPTZ NULL)`.
7. `organization_memberships`: `id (UUID PK)`, `organization_id (UUID FK)`, `user_id (UUID FK)`, `status ('invited'|'active'|'suspended'|'removed')`, `invited_by_user_id`, `created_at`, `updated_at`, `UNIQUE(organization_id, user_id)`.
8. `role_assignments`: `id (UUID PK)`, `organization_id (UUID FK)`, `membership_id (UUID FK)`, `role_code ('org_admin'|'dataset_admin'|'reviewer_a'|'reviewer_b'|'adjudicator'|'auditor')`, `scope_type ('organization'|'dataset')`, `scope_dataset_id (UUID NULL)`, `granted_by_user_id`, `created_at`, `revoked_at (TIMESTAMPTZ NULL)`.
9. `break_glass_grants`: `id (UUID PK)`, `platform_admin_user_id (UUID FK)`, `organization_id (UUID FK)`, `ticket_ref (TEXT NOT NULL)`, `reason (TEXT NOT NULL)`, `expires_at (TIMESTAMPTZ NOT NULL)`, `revoked_at`, `created_at` (`CHECK (expires_at <= created_at + INTERVAL '4 hours')`).

#### B. Dataset Atelier Domain Plane (Every table carries `organization_id UUID NOT NULL` + Composite FKs + RLS)
10. `datasets`: `id (UUID PK)`, `organization_id (UUID NOT NULL)`, `code (TEXT NOT NULL)` (e.g., `'PGQ-001'`), `name`, `version`, `schema_version`, `purpose`, `ownership_basis`, `target_garments (INT DEFAULT 70)`, `created_at`, `updated_at`, `UNIQUE(organization_id, id)`, `UNIQUE(organization_id, code)`.
11. `dataset_category_counters`: `organization_id`, `dataset_id`, `category`, `last_seq (INT NOT NULL DEFAULT 0)`, `PRIMARY KEY(organization_id, dataset_id, category)` — locked via `SELECT ... FOR UPDATE` for collision-free `PGQ-001-DR-001` IDs.
12. `collections`: `id (UUID PK)`, `organization_id`, `dataset_id`, `code`, `name`, `season_or_group`, `description`, `created_by_user_id`, `created_at`, `UNIQUE(organization_id, id)`, `FOREIGN KEY(organization_id, dataset_id) REFERENCES datasets(organization_id, id)`.
13. `garments`: `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_code (TEXT NOT NULL)` (e.g., `'PGQ-001-DR-001'`), `collection_id (UUID NULL)`, `schema_version`, `record_version (INT NOT NULL DEFAULT 1)`, `category`, `subtype`, `display_name`, `description`, `physical_size_label`, `size_label_state`, `known_measurements (JSONB)`, `ownership_basis`, `owner_reference`, `ownership_notes`, `rights_clearance_state`, `lifecycle_state ('active'|'archived'|'withdrawn')`, `created_by_user_id`, `updated_by_user_id`, `created_at`, `updated_at`, `UNIQUE(organization_id, id)`, `UNIQUE(organization_id, dataset_id, garment_code)`.
14. `garment_history_entries` (**APPEND-ONLY TRIGGER**): `id (UUID PK)`, `organization_id`, `garment_id`, `version (INT)`, `action`, `summary`, `actor_user_id`, `created_at`.
15. `storage_objects`: `id (UUID PK)`, `organization_id`, `dataset_id`, `bucket_category ('originals'|'previews'|'patterns'|'exports')`, `object_key (TEXT UNIQUE)`, `sha256 (CHAR(64))`, `size_bytes (BIGINT)`, `detected_mime_type`, `scan_status ('pending'|'clean'|'quarantined'|'not-configured')`, `created_by_user_id`, `created_at`, `legal_hold (BOOLEAN DEFAULT FALSE)`.
16. `evidence_images` (`E1`): `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `evidence_level ('E1')`, `revision (INT)`, `view_type`, `original_file_name`, `detected_mime_type`, `width`, `height`, `pixel_count`, `original_object_id (UUID FK -> storage_objects)`, `preview_object_id (UUID FK -> storage_objects)`, `original_sha256`, `preview_sha256`, `preview_metadata_stripped (BOOLEAN)`, `source_identity`, `capture_date`, `uploaded_by_user_id`, `rights_declaration`, `integrity_state`, `quality_warnings (JSONB)`, `processing_history (JSONB)`, `created_at`, `updated_at`.
17. `technical_patterns` (`E3` / Derived): `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `classification`, `authority_level`, `is_e3_ground_truth (BOOLEAN)`, `source_format`, `native_preview_supported (BOOLEAN)`, `original_file_name`, `object_id (UUID NULL FK -> storage_objects)`, `file_size_bytes`, `sha256 (CHAR(64) NULL)`, `revision`, `source_attribution`, `approval_state`, `approval_date`, `size_range`, `units`, `seam_allowance_metadata`, `grainline_notch_metadata`, `technical_documentation`, `created_by_user_id`, `created_at`, `CHECK (NOT (classification = 'ai-generated-reconstruction' AND is_e3_ground_truth = TRUE))`.
18. `review_assignments`: `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `reviewer_a_user_id (UUID NULL)`, `reviewer_a_status`, `reviewer_a_latest_annotation_id`, `reviewer_a_submitted_annotation_id`, `reviewer_a_submitted_at`, `reviewer_b_user_id (UUID NULL)`, `reviewer_b_status`, `reviewer_b_latest_annotation_id`, `reviewer_b_submitted_annotation_id`, `reviewer_b_submitted_at`, `created_at`, `updated_at`, `UNIQUE(organization_id, garment_id)`, `CHECK (reviewer_a_user_id IS NULL OR reviewer_b_user_id IS NULL OR reviewer_a_user_id <> reviewer_b_user_id)`.
19. `annotations` (`E2`): `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `evidence_level ('E2_HUMAN_DRAFT'|'E2_HUMAN_SUBMITTED')`, `reviewer_slot ('reviewer-a'|'reviewer-b')`, `author_user_id (UUID NOT NULL)`, `revision (INT NOT NULL)`, `status ('draft'|'submitted')`, `locked (BOOLEAN NOT NULL DEFAULT FALSE)`, `observations (JSONB)`, `region_markers (JSONB)`, `reviewer_comments`, `created_at`, `updated_at`, `submitted_at`, `UNIQUE(organization_id, garment_id, reviewer_slot, revision)` + trigger preventing `UPDATE` once `locked = TRUE`.
20. `adjudications` (`E2` Consensus): `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `evidence_level ('E2_ADJUDICATED_GROUND_TRUTH')`, `reviewer_a_submission_id (UUID FK)`, `reviewer_b_submission_id (UUID FK)`, `status ('open'|'resolved')`, `disagreement_count`, `adjudicator_user_id (UUID NULL)`, `summary_justification`, `decisions (JSONB)`, `created_at`, `resolved_at`, `UNIQUE(organization_id, garment_id)`.
21. `ai_suggestions`: `id (UUID PK)`, `organization_id`, `dataset_id`, `garment_id`, `authority ('AI_SUGGESTION_NON_AUTHORITATIVE')`, `source_type`, `model_id`, `payload (JSONB)`, `created_by_user_id`, `created_at`.
22. `graph_custom_edges`: `id (UUID PK)`, `organization_id`, `dataset_id`, `kind`, `source_node_id`, `source_kind`, `target_node_id`, `target_kind`, `label`, `created_by_user_id`, `created_at`, `UNIQUE(organization_id, dataset_id, source_node_id, target_node_id, kind)`.
23. `graph_layouts`: `id (UUID PK)`, `organization_id`, `dataset_id`, `owner_user_id (UUID NULL)` (`NULL` = org shared default), `layout_version (INT NOT NULL DEFAULT 1)`, `active_preset`, `node_positions (JSONB)`, `viewport (JSONB)`, `updated_at`, `UNIQUE(organization_id, dataset_id, COALESCE(owner_user_id, '00000000-0000-0000-0000-000000000000'::uuid))`.
24. `benchmark_partitions`: `organization_id`, `dataset_id`, `garment_id`, `split_name ('unassigned'|'development'|'qualification'|'holdout')`, `updated_by_user_id`, `updated_at`, `PRIMARY KEY(organization_id, dataset_id, garment_id)`.
25. `dataset_snapshots` (**APPEND-ONLY TRIGGER**): `id (UUID PK)`, `organization_id`, `dataset_id`, `dataset_version`, `label`, `total_garments`, `eligible_garments`, `total_evidence_images`, `partition_summary (JSONB)`, `manifest_sha256 (CHAR(64))`, `manifest_object_id (UUID FK -> storage_objects)`, `qualification_claimed (BOOLEAN NOT NULL DEFAULT FALSE CHECK (qualification_claimed = FALSE))`, `notes`, `created_by_user_id`, `created_at`.
26. `benchmark_runs`: `id (UUID PK)`, `organization_id`, `dataset_id`, `snapshot_id (UUID FK)`, `model_config_ref`, `status`, `sample_size`, `honesty_note`, `created_by_user_id`, `created_at`.

#### C. Audit, Idempotency & Governance Plane
27. `audit_events` (**APPEND-ONLY TRIGGER + HASH CHAIN**): `seq_id (BIGSERIAL)`, `id (UUID PK)`, `organization_id (UUID NULL)`, `dataset_id (UUID NULL)`, `actor_user_id (UUID NULL)`, `session_id (UUID NULL)`, `request_id (TEXT)`, `event_type (TEXT NOT NULL)`, `entity_type (TEXT NOT NULL)`, `entity_id (TEXT NOT NULL)`, `summary (TEXT NOT NULL)`, `metadata (JSONB)`, `prev_hash (CHAR(64) NOT NULL)`, `event_hash (CHAR(64) NOT NULL)`, `created_at (TIMESTAMPTZ NOT NULL DEFAULT NOW())`.
28. `idempotency_keys` (`DOS-02-R1`): `organization_id (UUID)`, `actor_user_id (UUID)`, `idempotency_key (TEXT)`, `method (TEXT)`, `route_path (TEXT)`, `request_body_sha256 (CHAR(64))`, `response_status (INT)`, `response_body (JSONB)`, `created_at`, `expires_at`, `PRIMARY KEY(organization_id, actor_user_id, idempotency_key)`.
29. `purged_organizations_tombstone`: `organization_id (UUID PK)`, `slug (TEXT UNIQUE)`, `purged_at`, `approved_by_user_id`, `final_manifest_sha256`.

### 2.3 PostgreSQL Row-Level Security (RLS) Policy Pattern
Every tenant-owned table enables `ALTER TABLE <tbl> ENABLE ROW LEVEL SECURITY; ALTER TABLE <tbl> FORCE ROW LEVEL SECURITY;` with policy:
```sql
CREATE POLICY tenant_isolation_policy ON garments
  USING (organization_id = current_setting('app.current_org_id', true)::uuid)
  WITH CHECK (organization_id = current_setting('app.current_org_id', true)::uuid);
```
Because `current_setting(..., true)` returns `NULL` if unset, any query accidentally executed outside a properly initialized tenant transaction returns **zero rows** and fails any `INSERT`/`UPDATE` (fail-closed by construction).

---

## 3. Object Storage Architecture & SHA-256 Content Integrity

### 3.1 Storage Selection
- **Production Target:** S3-compatible private object storage (Google Cloud Storage in GCP deployment via S3-interoperability or native GCS adapter, AWS S3, or self-hosted MinIO for air-gapped controlled deployments). **No external account is created in Phase 1.**
- **Key Namespacing (Tenant-Scoped Content Addressing):**
  ```
  tenants/{organization_id}/datasets/{dataset_id}/originals/{sha256}.{ext}
  tenants/{organization_id}/datasets/{dataset_id}/previews/{sha256}.{ext}
  tenants/{organization_id}/datasets/{dataset_id}/patterns/{sha256}.{ext}
  tenants/{organization_id}/datasets/{dataset_id}/snapshots/{snapshot_id}-{manifest_sha256}.json
  ```
  **Rationale:** Scoping SHA-256 keys inside `tenants/{organization_id}/datasets/{dataset_id}/` retains intra-dataset deduplication while eliminating cross-tenant existence side-channels and cross-tenant deletion hazards.

### 3.2 Atomic Upload & Transaction Boundary Protocol
PostgreSQL and Object Storage do not share a two-phase commit coordinator. Patroner enforces a deterministic **Blob-First, DB-Commit, Orphan-Reap** protocol:
1. Validate multipart stream, magic bytes, dimensions/CRC-32, EXIF strip preview, and compute `originalSha256` & `previewSha256` in memory/ephemeral temp dir.
2. Check org storage quota inside a quick read check.
3. Upload binary objects to Object Storage with `Content-SHA256` / checksum verification (`If-None-Match: *` idempotent put).
4. Open PostgreSQL transaction (`SET LOCAL app.current_org_id`), insert `storage_objects` + `evidence_images` (or `technical_patterns`) + `audit_events`, and `COMMIT`.
5. **Failure Compensation:** If step 4 rolls back, schedule best-effort deletion of newly uploaded unreferenced objects (only if no other row references `object_key`), backed by a nightly **Orphan Object Sweeper** that quarantines objects older than 24 hours with zero `storage_objects` references.
6. **Integrity Verification (`POST /integrity/verify`):** Streams objects from Object Storage (or checks stored checksums + full SHA-256 re-hash on demand), updates `evidence_images.integrity_state` (`verified` | `digest-mismatch` | `missing-file`), verifies `audit_events` hash-chain continuity, and records `INTEGRITY_VERIFIED`.

---

## 4. Database Migrations, Concurrency, Idempotency & Immutability

### 4.1 Database Migrations
- Forward-only, timestamped SQL migrations under `server/db/migrations/` (e.g., `0001_core_tenancy_and_auth.sql`, `0002_dataset_atelier_domain.sql`, `0003_rls_and_immutability_triggers.sql`) tracked in `schema_migrations (version, checksum_sha256, applied_at)`.
- **Expand-and-Contract Discipline:** Additive schema changes deploy before application code uses them; column drops occur only after old code versions drain.
- Migrations run under a dedicated `patroner_migrator` DB role (DDL owner), whereas the runtime server connects strictly as `patroner_app` (`SELECT`/`INSERT`/`UPDATE`/`DELETE` where allowed, **no DDL, no `BYPASSRLS`, no `UPDATE`/`DELETE` on append-only tables**).

### 4.2 Concurrency & Idempotency (`DOS-02-R1`, `DOS-02-R3`)
- **Optimistic Concurrency:** Mutable aggregates (`garments`, `graph_layouts`) carry integer `record_version` / `layout_version`. Clients send `If-Match: "<version>"` (or `expectedVersion` in PATCH body). Updates execute `UPDATE garments SET ..., record_version = record_version + 1 WHERE organization_id = $1 AND id = $2 AND record_version = $3`. Zero affected rows triggers `409 VERSION_CONFLICT` with the fresh server revision.
- **Idempotency:** Non-idempotent `POST` mutations accept `Idempotency-Key` (UUID, TTL 24 hours). Repeating the exact request with the same payload hash replays the cached status & body; reusing the key with a different payload hash returns `422 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`.

### 4.3 Immutable Dataset Snapshots, Backups, Retention & Deletion
- **Immutable Snapshots:** `POST /benchmark/snapshots` serializes the complete deterministic dataset manifest (RFC 8785 canonical JSON), computes `manifest_sha256`, writes the frozen manifest JSON blob to `snapshots/` in Object Storage (with Object Lock / WORM when enabled), and inserts an immutable row into `dataset_snapshots` (`qualification_claimed` DB-constrained to `FALSE` until separate governance qualification is authorized).
- **Backups & PITR:** Daily automated encrypted PostgreSQL snapshots + continuous WAL archiving (RPO `<= 5 minutes`, RTO `<= 60 minutes`) + Object Storage Bucket Versioning enabled with lifecycle transition to cold archive and WORM retention lock.
- **File Retention & Deletion:**
  - Active garments with attached E1/E2/E3 evidence **cannot be hard-deleted** (`409 EVIDENCE_PROTECTED`, preserving existing domain invariant); use `lifecycle_state = 'archived' | 'withdrawn'`.
  - Withdrawn garments remain preserved for provenance audit unless an explicit legal-erasure / rights-revocation workflow (`org_admin` + step-up MFA) triggers cryptographic purge of that garment's unreferenced blobs and redacts its metadata with an immutable `GARMENT_LEGAL_ERASURE_EXECUTED` audit tombstone.
  - Full tenant deletion follows the 6-stage lifecycle in `PF-01 §4.6`.
