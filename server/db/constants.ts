/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Deterministic immutable UUIDs for the single controlled initial Patroner deployment.
 * Zero garments and zero evidence blobs are seeded; only the empty org + PGQ-001 metadata shell.
 */
export const CONTROLLED_ORG_ID = '10000000-0000-4000-8000-000000000001' as const;
export const CONTROLLED_ORG_SLUG = 'org_patroner_atelier' as const;
export const CONTROLLED_ORG_DISPLAY_NAME = 'Patroner Atelier' as const;

export const CONTROLLED_PGQ001_DATASET_ID = '20000000-0000-4000-8000-000000000001' as const;
export const CONTROLLED_PGQ001_CODE = 'PGQ-001' as const;
export const CONTROLLED_PGQ001_LAYOUT_ID = '30000000-0000-4000-8000-000000000001' as const;
export const CONTROLLED_DATASET_ID = CONTROLLED_PGQ001_DATASET_ID;
export const CONTROLLED_DATASET_CODE = CONTROLLED_PGQ001_CODE;

export const STRICT_TENANT_DOMAIN_TABLES = [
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
] as const;

export const ALL_RLS_ENFORCED_TABLES = [
  'organization_memberships',
  'membership_role_assignments',
  ...STRICT_TENANT_DOMAIN_TABLES,
  'audit_events'
] as const;

export const APPEND_ONLY_TABLES = [
  'garment_history_entries',
  'dataset_snapshots',
  'audit_events'
] as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}
