-- PF-02 Migration 0001 (UP): Core Multi-Tenant Organizations, Platform Identity,
-- Organization Memberships, Tenant-Scoped Role Assignments, Opaque Sessions & Break-Glass Grants.
-- Compatible with PostgreSQL 16+.

CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 120),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('provisioning', 'active', 'suspended', 'offboarding', 'pending_purge', 'purged')),
  strict_adjudicator_sod BOOLEAN NOT NULL DEFAULT TRUE,
  storage_quota_bytes BIGINT NOT NULL DEFAULT 10737418240 CHECK (storage_quota_bytes >= 0),
  garment_quota INTEGER NOT NULL DEFAULT 1000 CHECK (garment_quota >= 0),
  retention_days INTEGER NOT NULL DEFAULT 365 CHECK (retention_days >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Platform-level user identities (strictly separate from organization memberships).
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  normalized_email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash TEXT NOT NULL,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  totp_secret_encrypted TEXT NULL,
  totp_pending_secret_encrypted TEXT NULL,
  totp_last_verified_step BIGINT NULL,
  recovery_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  last_login_at TIMESTAMPTZ NULL
);

-- OIDC-ready external identity mapping (OD-01; provider_configured locked FALSE until IdP is wired).
CREATE TABLE IF NOT EXISTS user_oidc_identities (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (char_length(provider) BETWEEN 2 AND 64),
  subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 2 AND 180),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  provider_configured BOOLEAN NOT NULL DEFAULT FALSE CHECK (provider_configured = FALSE),
  status TEXT NOT NULL DEFAULT 'schema-ready-provider-not-configured'
    CHECK (status = 'schema-ready-provider-not-configured'),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  linked_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (provider, subject)
);

-- Explicit tenant membership linking platform user identity to an organization.
CREATE TABLE IF NOT EXISTS organization_memberships (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'removed')),
  invited_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id),
  UNIQUE (organization_id, id)
);

CREATE INDEX IF NOT EXISTS idx_org_memberships_user_id
  ON organization_memberships (user_id, status);

-- Tenant-scoped canonical role assignments bound via composite FK to organization_memberships.
CREATE TABLE IF NOT EXISTS membership_role_assignments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  role_code TEXT NOT NULL CHECK (
    role_code IN (
      'org_admin',
      'dataset_admin',
      'reviewer_a',
      'reviewer_b',
      'adjudicator',
      'read_only_auditor'
    )
  ),
  scope_type TEXT NOT NULL DEFAULT 'organization' CHECK (scope_type IN ('organization', 'dataset')),
  scope_dataset_id UUID NULL,
  granted_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL,
  FOREIGN KEY (organization_id, membership_id)
    REFERENCES organization_memberships(organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_membership_active_role_unique
  ON membership_role_assignments (
    organization_id,
    membership_id,
    role_code,
    COALESCE(scope_dataset_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE revoked_at IS NULL;

-- Server-managed opaque sessions storing SHA-256 token hashes and active organization context.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  active_organization_id UUID NULL REFERENCES organizations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  idle_expires_at TIMESTAMPTZ NOT NULL,
  mfa_verified_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  user_agent TEXT NOT NULL DEFAULT 'unknown',
  ip_address TEXT NOT NULL DEFAULT 'unknown'
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active
  ON auth_sessions (user_id)
  WHERE revoked_at IS NULL;

-- Time-bounded, ticketed, org-scoped Platform Administrator break-glass grants (max 4 hours).
CREATE TABLE IF NOT EXISTS break_glass_grants (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  ticket_ref TEXT NOT NULL CHECK (char_length(ticket_ref) BETWEEN 2 AND 64),
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 8 AND 300),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  CHECK (expires_at > granted_at AND expires_at <= granted_at + INTERVAL '4 hours')
);

CREATE INDEX IF NOT EXISTS idx_break_glass_user_org_active
  ON break_glass_grants (user_id, organization_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS purged_organizations_tombstone (
  organization_id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  purged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  final_manifest_sha256 CHAR(64) NULL
);
