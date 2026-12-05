-- PF-02 Migration 0001 (DOWN): Reverses core multi-tenant identity tables.
DROP TABLE IF EXISTS purged_organizations_tombstone CASCADE;
DROP TABLE IF EXISTS break_glass_grants CASCADE;
DROP TABLE IF EXISTS auth_sessions CASCADE;
DROP TABLE IF EXISTS membership_role_assignments CASCADE;
DROP TABLE IF EXISTS organization_memberships CASCADE;
DROP TABLE IF EXISTS user_oidc_identities CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS organizations CASCADE;
