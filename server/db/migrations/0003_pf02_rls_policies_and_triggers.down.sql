-- PF-02 Migration 0003 (DOWN): Disables RLS policies and removes PF-02 triggers/functions.
DO $$
DECLARE
  tbl TEXT;
  all_rls_tables TEXT[] := ARRAY[
    'organization_memberships',
    'membership_role_assignments',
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
    'benchmark_runs',
    'audit_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_rls_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_immutable_org_id ON %I', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS org_memberships_select_policy ON organization_memberships;
DROP POLICY IF EXISTS org_memberships_write_policy ON organization_memberships;
DROP POLICY IF EXISTS role_assignments_select_policy ON membership_role_assignments;
DROP POLICY IF EXISTS role_assignments_write_policy ON membership_role_assignments;
DROP POLICY IF EXISTS audit_events_select_policy ON audit_events;
DROP POLICY IF EXISTS audit_events_insert_policy ON audit_events;

DROP TRIGGER IF EXISTS trg_audit_events_append_only ON audit_events;
DROP TRIGGER IF EXISTS trg_garment_history_append_only ON garment_history_entries;
DROP TRIGGER IF EXISTS trg_dataset_snapshots_append_only ON dataset_snapshots;
DROP TRIGGER IF EXISTS trg_annotations_locked_immutable ON annotations;
DROP TRIGGER IF EXISTS trg_adjudications_sod ON adjudications;

DROP FUNCTION IF EXISTS enforce_adjudicator_three_person_sod();
DROP FUNCTION IF EXISTS prevent_locked_annotation_update();
DROP FUNCTION IF EXISTS prevent_append_only_mutation();
DROP FUNCTION IF EXISTS prevent_organization_id_change();
DROP FUNCTION IF EXISTS app_auth_lookup_user_id();
DROP FUNCTION IF EXISTS app_current_org_id();
