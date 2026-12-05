-- PF-02 Migration 0002 (UP): Multi-Tenant Dataset Atelier Relational Domain.
-- Every tenant-owned table enforces mandatory organization_id UUID NOT NULL and
-- composite foreign keys (organization_id, parent_id) to make cross-tenant references impossible.

CREATE TABLE IF NOT EXISTS datasets (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  code TEXT NOT NULL CHECK (char_length(code) BETWEEN 2 AND 64),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  version TEXT NOT NULL DEFAULT '1.0',
  schema_version TEXT NOT NULL DEFAULT '1.0',
  purpose TEXT NOT NULL DEFAULT '',
  ownership_basis TEXT NOT NULL DEFAULT '',
  target_garments INTEGER NOT NULL DEFAULT 70 CHECK (target_garments >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS dataset_category_counters (
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  category TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  PRIMARY KEY (organization_id, dataset_id, category),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS collections (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  code TEXT NOT NULL CHECK (char_length(code) BETWEEN 1 AND 32),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  season_or_group TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_by_label TEXT NOT NULL DEFAULT 'Atelier Operator',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS garments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_code TEXT NOT NULL CHECK (char_length(garment_code) BETWEEN 3 AND 64),
  collection_id UUID NULL,
  schema_version TEXT NOT NULL DEFAULT '1.0',
  record_version INTEGER NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  category TEXT NOT NULL CHECK (
    category IN (
      'dresses',
      'skirts',
      'trousers',
      'jackets',
      'coats',
      'shirts-blouses',
      'knitwear-other'
    )
  ),
  subtype TEXT NOT NULL,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  physical_size_label TEXT NOT NULL DEFAULT '',
  size_label_state TEXT NOT NULL DEFAULT 'not-recorded',
  known_measurements JSONB NOT NULL DEFAULT '[]'::jsonb,
  ownership_basis TEXT NOT NULL DEFAULT 'workshop-owned',
  owner_reference TEXT NOT NULL DEFAULT '',
  ownership_notes TEXT NOT NULL DEFAULT '',
  rights_clearance_state TEXT NOT NULL DEFAULT 'pending-verification',
  lifecycle_state TEXT NOT NULL DEFAULT 'active'
    CHECK (lifecycle_state IN ('active', 'archived', 'withdrawn')),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_by_label TEXT NOT NULL DEFAULT 'Atelier Operator',
  updated_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_by_label TEXT NOT NULL DEFAULT 'Atelier Operator',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, dataset_id, garment_code),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, collection_id)
    REFERENCES collections(organization_id, id) ON DELETE SET NULL (collection_id)
);

CREATE TABLE IF NOT EXISTS garment_history_entries (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- E1 Visual Evidence (immutable originals + EXIF-stripped previews)
CREATE TABLE IF NOT EXISTS evidence_images (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  evidence_level TEXT NOT NULL DEFAULT 'E1' CHECK (evidence_level = 'E1'),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  view_type TEXT NOT NULL,
  original_file_name TEXT NOT NULL,
  detected_mime_type TEXT NOT NULL CHECK (detected_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  pixel_count BIGINT NOT NULL CHECK (pixel_count > 0),
  original_size_bytes BIGINT NOT NULL CHECK (original_size_bytes > 0),
  original_sha256 CHAR(64) NOT NULL,
  preview_size_bytes BIGINT NOT NULL CHECK (preview_size_bytes > 0),
  preview_sha256 CHAR(64) NOT NULL,
  preview_metadata_stripped BOOLEAN NOT NULL DEFAULT TRUE,
  source_identity TEXT NOT NULL DEFAULT '',
  capture_date TEXT NOT NULL DEFAULT 'unknown',
  uploaded_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  uploaded_by_label TEXT NOT NULL,
  rights_declaration TEXT NOT NULL DEFAULT 'pending-verification',
  integrity_state TEXT NOT NULL DEFAULT 'verified'
    CHECK (integrity_state IN ('verified', 'digest-mismatch', 'missing-file', 'unverified')),
  malware_scan_status TEXT NOT NULL DEFAULT 'not-scanned-clamav-deferred',
  quality_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- E3 Ground Truth & Derived Technical Patterns (AI reconstructions can NEVER be E3 ground truth)
CREATE TABLE IF NOT EXISTS technical_patterns (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  classification TEXT NOT NULL CHECK (
    classification IN (
      'original-approved-production',
      'original-approval-not-established',
      'technical-reference',
      'ai-generated-reconstruction',
      'other-derived'
    )
  ),
  authority_level TEXT NOT NULL,
  is_e3_ground_truth BOOLEAN NOT NULL DEFAULT FALSE,
  source_format TEXT NOT NULL,
  native_preview_supported BOOLEAN NOT NULL DEFAULT FALSE,
  original_file_name TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  sha256 CHAR(64) NULL,
  revision TEXT NOT NULL DEFAULT 'v1',
  source_attribution TEXT NOT NULL DEFAULT '',
  approval_state TEXT NOT NULL DEFAULT 'not-established',
  approval_date TEXT NOT NULL DEFAULT 'unknown',
  size_range TEXT NOT NULL DEFAULT 'unknown',
  units TEXT NOT NULL DEFAULT 'cm',
  seam_allowance_metadata TEXT NOT NULL DEFAULT 'unknown',
  grainline_notch_metadata TEXT NOT NULL DEFAULT 'unknown',
  technical_documentation TEXT NOT NULL DEFAULT '',
  malware_scan_status TEXT NOT NULL DEFAULT 'not-scanned-clamav-deferred',
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_by_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT (classification = 'ai-generated-reconstruction' AND is_e3_ground_truth = TRUE)),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- Dual independent review assignments enforcing Reviewer A <> Reviewer B at the database layer.
CREATE TABLE IF NOT EXISTS review_assignments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  reviewer_a_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewer_a_name TEXT NOT NULL DEFAULT '',
  reviewer_a_status TEXT NOT NULL DEFAULT 'unassigned',
  reviewer_a_latest_annotation_id UUID NULL,
  reviewer_a_submitted_annotation_id UUID NULL,
  reviewer_a_submitted_at TIMESTAMPTZ NULL,
  reviewer_b_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewer_b_name TEXT NOT NULL DEFAULT '',
  reviewer_b_status TEXT NOT NULL DEFAULT 'unassigned',
  reviewer_b_latest_annotation_id UUID NULL,
  reviewer_b_submitted_annotation_id UUID NULL,
  reviewer_b_submitted_at TIMESTAMPTZ NULL,
  isolation_policy_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, garment_id),
  CHECK (
    reviewer_a_user_id IS NULL
    OR reviewer_b_user_id IS NULL
    OR reviewer_a_user_id <> reviewer_b_user_id
  ),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- E2 Structured Human Annotations (drafts & locked immutable submissions)
CREATE TABLE IF NOT EXISTS annotations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  evidence_level TEXT NOT NULL CHECK (evidence_level IN ('E2_HUMAN_DRAFT', 'E2_HUMAN_SUBMITTED')),
  reviewer_slot TEXT NOT NULL CHECK (reviewer_slot IN ('reviewer-a', 'reviewer-b')),
  author_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewer_name TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'submitted')),
  locked BOOLEAN NOT NULL DEFAULT FALSE,
  observations JSONB NOT NULL DEFAULT '{}'::jsonb,
  region_markers JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewer_comments TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, garment_id, reviewer_slot, revision),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- E2 Adjudicated Ground Truth (preserves Reviewer A & B submissions via composite FKs)
CREATE TABLE IF NOT EXISTS adjudications (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  evidence_level TEXT NOT NULL DEFAULT 'E2_ADJUDICATED_GROUND_TRUTH'
    CHECK (evidence_level = 'E2_ADJUDICATED_GROUND_TRUTH'),
  reviewer_a_submission_id UUID NOT NULL,
  reviewer_b_submission_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  disagreement_count INTEGER NOT NULL DEFAULT 0 CHECK (disagreement_count >= 0),
  adjudicator_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  adjudicator_name TEXT NULL,
  summary_justification TEXT NOT NULL DEFAULT '',
  decisions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, garment_id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, reviewer_a_submission_id)
    REFERENCES annotations(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, reviewer_b_submission_id)
    REFERENCES annotations(organization_id, id) ON DELETE RESTRICT
);

-- Strictly Non-Authoritative AI Suggestions
CREATE TABLE IF NOT EXISTS ai_suggestions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  authority TEXT NOT NULL DEFAULT 'AI_SUGGESTION_NON_AUTHORITATIVE'
    CHECK (authority = 'AI_SUGGESTION_NON_AUTHORITATIVE'),
  source_type TEXT NOT NULL,
  model_id TEXT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- Semantic Graph Custom Edges
CREATE TABLE IF NOT EXISTS graph_custom_edges (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  kind TEXT NOT NULL,
  source_node_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  label TEXT NOT NULL,
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, dataset_id, source_node_id, target_node_id, kind),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE
);

-- Graph Canvas Layouts (decoupled from garments.record_version)
CREATE TABLE IF NOT EXISTS graph_layouts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  owner_user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  layout_version INTEGER NOT NULL DEFAULT 1 CHECK (layout_version >= 1),
  active_preset TEXT NOT NULL DEFAULT 'hierarchical',
  node_positions JSONB NOT NULL DEFAULT '{}'::jsonb,
  viewport JSONB NOT NULL DEFAULT '{"x":0,"y":0,"zoom":0.92}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_graph_layouts_org_dataset_owner
  ON graph_layouts (
    organization_id,
    dataset_id,
    COALESCE(owner_user_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- Garment-level benchmark split assignments
CREATE TABLE IF NOT EXISTS benchmark_partitions (
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  garment_id UUID NOT NULL,
  split_name TEXT NOT NULL DEFAULT 'unassigned'
    CHECK (split_name IN ('unassigned', 'development', 'qualification', 'holdout')),
  updated_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, dataset_id, garment_id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, garment_id)
    REFERENCES garments(organization_id, id) ON DELETE CASCADE
);

-- Immutable benchmark snapshots (qualification_claimed locked FALSE per governance invariant)
CREATE TABLE IF NOT EXISTS dataset_snapshots (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  dataset_version TEXT NOT NULL,
  label TEXT NOT NULL,
  total_garments INTEGER NOT NULL DEFAULT 0,
  eligible_garments INTEGER NOT NULL DEFAULT 0,
  total_evidence_images INTEGER NOT NULL DEFAULT 0,
  partition_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  manifest_sha256 CHAR(64) NOT NULL,
  qualification_claimed BOOLEAN NOT NULL DEFAULT FALSE CHECK (qualification_claimed = FALSE),
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_by_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS benchmark_runs (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  dataset_id UUID NOT NULL,
  snapshot_id UUID NOT NULL,
  model_config_ref TEXT NOT NULL,
  status TEXT NOT NULL,
  sample_size INTEGER NOT NULL DEFAULT 0,
  honesty_note TEXT NOT NULL DEFAULT '',
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, dataset_id)
    REFERENCES datasets(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, snapshot_id)
    REFERENCES dataset_snapshots(organization_id, id) ON DELETE RESTRICT
);

-- Unified Append-Only Tamper-Evident Audit Ledger (hash-chained)
-- organization_id is NULL exclusively for global platform-plane events.
CREATE TABLE IF NOT EXISTS audit_events (
  seq_id BIGSERIAL PRIMARY KEY,
  id UUID NOT NULL UNIQUE,
  organization_id UUID NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  dataset_id UUID NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NULL,
  actor_label TEXT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'info' CHECK (outcome IN ('allow', 'deny', 'info')),
  ip_address TEXT NOT NULL DEFAULT 'unknown',
  request_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata JSONB NULL,
  prev_hash CHAR(64) NOT NULL,
  event_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_org_seq
  ON audit_events (organization_id, seq_id DESC);
