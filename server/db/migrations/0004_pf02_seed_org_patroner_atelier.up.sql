-- PF-02 Migration 0004 (UP): Idempotent Controlled Bootstrap Organization & PGQ-001 Dataset.
-- Seeds exactly ONE controlled organization ("org_patroner_atelier") and ONE dataset ("PGQ-001")
-- with ZERO garments and ZERO evidence blobs. Safe to rerun idempotently.

INSERT INTO organizations (
  id,
  slug,
  display_name,
  status,
  strict_adjudicator_sod,
  storage_quota_bytes,
  garment_quota,
  retention_days
)
VALUES (
  '10000000-0000-4000-8000-000000000001'::uuid,
  'org_patroner_atelier',
  'Patroner Atelier',
  'active',
  TRUE,
  10737418240,
  1000,
  365
)
ON CONFLICT (slug) DO NOTHING;

-- Establish transaction-local tenant context so RLS WITH CHECK passes under FORCE ROW LEVEL SECURITY.
SELECT set_config('app.current_org_id', '10000000-0000-4000-8000-000000000001', true);

INSERT INTO datasets (
  id,
  organization_id,
  code,
  name,
  version,
  schema_version,
  purpose,
  ownership_basis,
  target_garments
)
VALUES (
  '20000000-0000-4000-8000-000000000001'::uuid,
  '10000000-0000-4000-8000-000000000001'::uuid,
  'PGQ-001',
  'PATRONER OWNED GARMENT BENCHMARK',
  '1.0',
  '1.0',
  'A human-reviewed, rights-cleared reference dataset built from garments owned by the project/workshop for evaluating Patroner''s garment vision capabilities.',
  'Project / workshop-owned physical garments (rights-cleared reference program)',
  70
)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO graph_layouts (
  id,
  organization_id,
  dataset_id,
  owner_user_id,
  layout_version,
  active_preset,
  node_positions,
  viewport
)
VALUES (
  '30000000-0000-4000-8000-000000000001'::uuid,
  '10000000-0000-4000-8000-000000000001'::uuid,
  '20000000-0000-4000-8000-000000000001'::uuid,
  NULL,
  1,
  'hierarchical',
  '{}'::jsonb,
  '{"x":0,"y":0,"zoom":0.92}'::jsonb
)
ON CONFLICT DO NOTHING;
