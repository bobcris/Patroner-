-- PF-02 Migration 0002 (DOWN): Reverses Dataset Atelier tenant-owned tables.
DROP TABLE IF EXISTS audit_events CASCADE;
DROP TABLE IF EXISTS benchmark_runs CASCADE;
DROP TABLE IF EXISTS dataset_snapshots CASCADE;
DROP TABLE IF EXISTS benchmark_partitions CASCADE;
DROP TABLE IF EXISTS graph_layouts CASCADE;
DROP TABLE IF EXISTS graph_custom_edges CASCADE;
DROP TABLE IF EXISTS ai_suggestions CASCADE;
DROP TABLE IF EXISTS adjudications CASCADE;
DROP TABLE IF EXISTS annotations CASCADE;
DROP TABLE IF EXISTS review_assignments CASCADE;
DROP TABLE IF EXISTS technical_patterns CASCADE;
DROP TABLE IF EXISTS evidence_images CASCADE;
DROP TABLE IF EXISTS garment_history_entries CASCADE;
DROP TABLE IF EXISTS garments CASCADE;
DROP TABLE IF EXISTS collections CASCADE;
DROP TABLE IF EXISTS dataset_category_counters CASCADE;
DROP TABLE IF EXISTS datasets CASCADE;
