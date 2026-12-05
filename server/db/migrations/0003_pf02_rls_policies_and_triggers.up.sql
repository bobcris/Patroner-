-- PF-02 Migration 0003 (UP): Database-Enforced Row-Level Security (ENABLE + FORCE),
-- Immutable organization_id Triggers, Append-Only Audit/History/Snapshot Triggers,
-- and Locked Annotation Immutability.

-- Fail-closed tenant context reader: returns NULL on missing, empty, or malformed UUID.
CREATE OR REPLACE FUNCTION app_current_org_id() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := NULLIF(current_setting('app.current_org_id', true), '');
  IF raw_val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

-- Fail-closed auth lookup helper strictly for resolving an authenticated user's own memberships.
CREATE OR REPLACE FUNCTION app_auth_lookup_user_id() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := NULLIF(current_setting('app.auth_lookup_user_id', true), '');
  IF raw_val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

-- Immutability guard: organization_id can NEVER be reassigned across tenants.
CREATE OR REPLACE FUNCTION prevent_organization_id_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'organization_id is immutable and cannot be transferred across tenants'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- Append-only guard for audit_events, garment_history_entries, and dataset_snapshots.
CREATE OR REPLACE FUNCTION prevent_append_only_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only; % operations are prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

-- Locked annotation immutability guard (E2 submitted records cannot be modified in place).
CREATE OR REPLACE FUNCTION prevent_locked_annotation_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.locked = TRUE THEN
    RAISE EXCEPTION 'Locked submitted E2 annotation "%" cannot be modified; create a new revision', OLD.id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- Strict 3-person Separation of Duties DB guard on adjudications (OD-04).
CREATE OR REPLACE FUNCTION enforce_adjudicator_three_person_sod() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  strict_sod BOOLEAN := TRUE;
  rev_a_author UUID;
  rev_b_author UUID;
  assigned_a UUID;
  assigned_b UUID;
BEGIN
  IF NEW.adjudicator_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT strict_adjudicator_sod INTO strict_sod
    FROM organizations
    WHERE id = NEW.organization_id;

  IF COALESCE(strict_sod, TRUE) THEN
    SELECT author_user_id INTO rev_a_author
      FROM annotations
      WHERE organization_id = NEW.organization_id AND id = NEW.reviewer_a_submission_id;

    SELECT author_user_id INTO rev_b_author
      FROM annotations
      WHERE organization_id = NEW.organization_id AND id = NEW.reviewer_b_submission_id;

    SELECT reviewer_a_user_id, reviewer_b_user_id INTO assigned_a, assigned_b
      FROM review_assignments
      WHERE organization_id = NEW.organization_id AND garment_id = NEW.garment_id;

    IF NEW.adjudicator_user_id IN (rev_a_author, rev_b_author, assigned_a, assigned_b) THEN
      RAISE EXCEPTION 'OD-04 Separation of Duties violation: adjudicator cannot be Reviewer A or Reviewer B on this garment'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Attach append-only and immutability triggers
DROP TRIGGER IF EXISTS trg_audit_events_append_only ON audit_events;
CREATE TRIGGER trg_audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_garment_history_append_only ON garment_history_entries;
CREATE TRIGGER trg_garment_history_append_only
  BEFORE UPDATE OR DELETE ON garment_history_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_dataset_snapshots_append_only ON dataset_snapshots;
CREATE TRIGGER trg_dataset_snapshots_append_only
  BEFORE UPDATE OR DELETE ON dataset_snapshots
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_annotations_locked_immutable ON annotations;
CREATE TRIGGER trg_annotations_locked_immutable
  BEFORE UPDATE OR DELETE ON annotations
  FOR EACH ROW EXECUTE FUNCTION prevent_locked_annotation_update();

DROP TRIGGER IF EXISTS trg_adjudications_sod ON adjudications;
CREATE TRIGGER trg_adjudications_sod
  BEFORE INSERT OR UPDATE ON adjudications
  FOR EACH ROW EXECUTE FUNCTION enforce_adjudicator_three_person_sod();

-- ============================================================================
-- Enable & FORCE Row-Level Security on ALL tenant-owned tables (19 tables)
-- ============================================================================

-- 1 & 2. Tenant Memberships & Tenant Role Assignments
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_memberships_select_policy ON organization_memberships;
CREATE POLICY org_memberships_select_policy ON organization_memberships
  FOR SELECT
  USING (
    organization_id = app_current_org_id()
    OR (app_auth_lookup_user_id() IS NOT NULL AND user_id = app_auth_lookup_user_id())
  );
DROP POLICY IF EXISTS org_memberships_write_policy ON organization_memberships;
CREATE POLICY org_memberships_write_policy ON organization_memberships
  FOR ALL
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

ALTER TABLE membership_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_role_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS role_assignments_select_policy ON membership_role_assignments;
CREATE POLICY role_assignments_select_policy ON membership_role_assignments
  FOR SELECT
  USING (
    organization_id = app_current_org_id()
    OR (
      app_auth_lookup_user_id() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM organization_memberships m
        WHERE m.id = membership_role_assignments.membership_id
          AND m.organization_id = membership_role_assignments.organization_id
          AND m.user_id = app_auth_lookup_user_id()
      )
    )
  );
DROP POLICY IF EXISTS role_assignments_write_policy ON membership_role_assignments;
CREATE POLICY role_assignments_write_policy ON membership_role_assignments
  FOR ALL
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

-- 3–18. Strict single-tenant RLS on all 16 Dataset Atelier domain tables (ZERO bypasses)
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'datasets',
    'dataset_category_counters',
    'collections',
    'garments',
    'garment_history_entries',
    'evidence_images',
    'technical_patterns',
    'review_assignments',
    'annotations',
    'adjudications',
    'ai_suggestions',
    'graph_custom_edges',
    'graph_layouts',
    'benchmark_partitions',
    'dataset_snapshots',
    'benchmark_runs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (organization_id = app_current_org_id()) WITH CHECK (organization_id = app_current_org_id())',
      tbl
    );
    EXECUTE format('DROP TRIGGER IF EXISTS trg_immutable_org_id ON %I', tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_immutable_org_id BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_organization_id_change()',
      tbl
    );
  END LOOP;
END $$;

-- Attach immutable organization_id trigger to membership tables as well
DROP TRIGGER IF EXISTS trg_immutable_org_id ON organization_memberships;
CREATE TRIGGER trg_immutable_org_id
  BEFORE UPDATE ON organization_memberships
  FOR EACH ROW EXECUTE FUNCTION prevent_organization_id_change();

DROP TRIGGER IF EXISTS trg_immutable_org_id ON membership_role_assignments;
CREATE TRIGGER trg_immutable_org_id
  BEFORE UPDATE ON membership_role_assignments
  FOR EACH ROW EXECUTE FUNCTION prevent_organization_id_change();

-- 19. Audit Events Scoped RLS:
-- Tenant transactions can ONLY read/insert rows for app_current_org_id().
-- Platform-plane audit writes/reads require explicit SET LOCAL app.audit_scope = 'platform'
-- and are restricted to platform events (organization_id IS NULL) on read unless a tenant context is active.
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_events_select_policy ON audit_events;
CREATE POLICY audit_events_select_policy ON audit_events
  FOR SELECT
  USING (
    (organization_id IS NOT NULL AND organization_id = app_current_org_id())
    OR (organization_id IS NULL AND current_setting('app.audit_scope', true) = 'platform')
  );
DROP POLICY IF EXISTS audit_events_insert_policy ON audit_events;
CREATE POLICY audit_events_insert_policy ON audit_events
  FOR INSERT
  WITH CHECK (
    (organization_id IS NOT NULL AND organization_id = app_current_org_id())
    OR (organization_id IS NULL AND current_setting('app.audit_scope', true) = 'platform')
  );
