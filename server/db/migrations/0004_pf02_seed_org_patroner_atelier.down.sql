-- PF-02 Migration 0004 (DOWN): Removes initial controlled seed records only if empty.
SELECT set_config('app.current_org_id', '10000000-0000-4000-8000-000000000001', true);

DELETE FROM graph_layouts
WHERE id = '30000000-0000-4000-8000-000000000001'::uuid;

DELETE FROM datasets
WHERE id = '20000000-0000-4000-8000-000000000001'::uuid
  AND NOT EXISTS (
    SELECT 1 FROM garments WHERE dataset_id = '20000000-0000-4000-8000-000000000001'::uuid
  );

DELETE FROM organizations
WHERE id = '10000000-0000-4000-8000-000000000001'::uuid
  AND NOT EXISTS (
    SELECT 1 FROM datasets WHERE organization_id = '10000000-0000-4000-8000-000000000001'::uuid
  )
  AND NOT EXISTS (
    SELECT 1 FROM organization_memberships WHERE organization_id = '10000000-0000-4000-8000-000000000001'::uuid
  );
