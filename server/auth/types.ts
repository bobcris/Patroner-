/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Canonical PF-01 / PF-02 Identity, Organization Tenancy, Session, RBAC, and Policy Contracts.
 *
 * Governance Scope Boundary:
 * - PF-01: Server-enforced authentication, opaque sessions, Argon2id, TOTP MFA, OIDC-ready schema,
 *   canonical 7-role RBAC, and blind dual-review isolation + OD-04 3-person SoD.
 * - PF-02: Explicit Organization, OrganizationMembership, TenantRoleCode, active org resolution,
 *   PostgreSQL 16+ relational schema with composite FKs, transaction-local `app.current_org_id`,
 *   and database-enforced `ENABLE` + `FORCE ROW LEVEL SECURITY`.
 * - Does NOT claim cloud object storage migration (PF-03+), production readiness, or certification.
 */

export const CANONICAL_ROLES = [
  'platform_admin',
  'org_admin',
  'dataset_admin',
  'reviewer_a',
  'reviewer_b',
  'adjudicator',
  'read_only_auditor'
] as const;

export type CanonicalRole = (typeof CANONICAL_ROLES)[number];

export const TENANT_ROLE_CODES = [
  'org_admin',
  'dataset_admin',
  'reviewer_a',
  'reviewer_b',
  'adjudicator',
  'read_only_auditor'
] as const;

export type TenantRoleCode = (typeof TENANT_ROLE_CODES)[number];

export const ORGANIZATION_LIFECYCLE_STATUSES = [
  'provisioning',
  'active',
  'suspended',
  'offboarding',
  'pending_purge',
  'purged'
] as const;

export type OrganizationLifecycleStatus = (typeof ORGANIZATION_LIFECYCLE_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['invited', 'active', 'suspended', 'removed'] as const;

export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const PERMISSION_CODES = [
  'platform:orgs:manage',
  'platform:break_glass:request',
  'org:members:manage',
  'org:roles:assign',
  'org:sessions:revoke',
  'dataset:read',
  'dataset:collections:write',
  'garment:write',
  'garment:delete_empty',
  'evidence:e1:upload',
  'evidence:media:read',
  'pattern:e3:write',
  'pattern:e3:read',
  'review:assign',
  'annotation:slot_a:write',
  'annotation:slot_b:write',
  'adjudication:resolve',
  'graph:layout:write_own',
  'graph:layout:write_shared',
  'graph:edges:write',
  'benchmark:partitions:write',
  'benchmark:snapshots:create',
  'integrity:verify',
  'dataset:export',
  'ai_suggestion:generate',
  'audit:org:read',
  'audit:platform:read'
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

export type UserAccountStatus = 'active' | 'disabled';

export interface OrganizationRecord {
  readonly id: string; // Immutable UUID
  readonly slug: string;
  readonly displayName: string;
  readonly status: OrganizationLifecycleStatus;
  readonly strictAdjudicatorSod: boolean;
  readonly storageQuotaBytes: number;
  readonly garmentQuota: number;
  readonly retentionDays: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OrganizationMembershipRecord {
  readonly id: string; // Immutable UUID
  readonly organizationId: string; // Immutable UUID
  readonly userId: string; // Immutable UUID
  readonly status: MembershipStatus;
  readonly roles: readonly TenantRoleCode[];
  readonly invitedByUserId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicMembershipSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly organizationSlug: string;
  readonly organizationDisplayName: string;
  readonly organizationStatus: OrganizationLifecycleStatus;
  readonly status: MembershipStatus;
  readonly roles: readonly TenantRoleCode[];
}

export interface RecoveryCodeRecord {
  readonly id: string;
  readonly salt: string;
  readonly hash: string;
  readonly usedAt: string | null;
}

/**
 * OIDC-ready external identity mapping (OD-01).
 * Explicitly tracks `providerConfigured: false` until a real external OIDC provider is integrated.
 */
export interface OidcIdentityMapping {
  readonly id: string;
  readonly provider: string;
  readonly subject: string;
  readonly emailVerified: boolean;
  readonly providerConfigured: false;
  readonly status: 'schema-ready-provider-not-configured';
  readonly linkedAt: string;
  readonly linkedByUserId: string;
}

export interface UserAccountRecord {
  readonly id: string; // Immutable UUID
  readonly email: string;
  readonly normalizedEmail: string;
  readonly displayName: string;
  readonly status: UserAccountStatus;
  /** Platform-level identity flag (strictly separate from tenant organization memberships). */
  readonly isPlatformAdmin: boolean;
  /**
   * Effective roles snapshot for the active organization context (plus `platform_admin` if
   * `isPlatformAdmin === true`). Tenant roles are authoritatively sourced from
   * `organization_memberships` + `membership_role_assignments`.
   */
  readonly roles: readonly CanonicalRole[];
  readonly passwordHash: string;
  readonly totpEnabled: boolean;
  readonly totpSecretEncrypted: string | null;
  readonly totpPendingSecretEncrypted: string | null;
  readonly totpLastVerifiedStep: number | null;
  readonly recoveryCodes: readonly RecoveryCodeRecord[];
  readonly oidcIdentities: readonly OidcIdentityMapping[];
  readonly failedLoginCount: number;
  readonly lockedUntil: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly createdByUserId: string | null;
  readonly lastLoginAt: string | null;
}

/**
 * Safe public projection of a user account.
 * NEVER exposes passwordHash, TOTP secrets, or recovery code hashes.
 */
export interface PublicUserSummary {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly status: UserAccountStatus;
  readonly isPlatformAdmin: boolean;
  readonly roles: readonly CanonicalRole[];
  readonly totpEnabled: boolean;
  readonly recoveryCodesRemaining: number;
  readonly oidcIdentities: readonly OidcIdentityMapping[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastLoginAt: string | null;
}

export interface SessionRecord {
  readonly id: string; // Immutable UUID
  readonly tokenHash: string;
  readonly csrfToken: string;
  readonly userId: string;
  readonly activeOrganizationId: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly idleExpiresAt: string;
  readonly mfaVerifiedAt: string | null;
  readonly revokedAt: string | null;
  readonly userAgent: string;
  readonly ipAddress: string;
}

export interface PublicSessionSummary {
  readonly id: string;
  readonly activeOrganizationId: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly idleExpiresAt: string;
  readonly mfaVerified: boolean;
  readonly userAgent: string;
  readonly isCurrent: boolean;
}

export interface BreakGlassGrantRecord {
  readonly id: string; // Immutable UUID
  readonly userId: string;
  /** Target tenant organization UUID — break-glass NEVER bypasses explicit tenant scoping. */
  readonly organizationId: string;
  readonly ticketRef: string;
  readonly reason: string;
  readonly grantedAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export interface SecurityAuditEventRecord {
  readonly id: string; // Immutable UUID
  /** NULL exclusively for global platform-plane events; non-null UUID for tenant-scoped events. */
  readonly organizationId: string | null;
  readonly timestamp: string;
  readonly actorUserId: string | null;
  readonly actorEmail: string | null;
  readonly eventType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly outcome: 'allow' | 'deny' | 'info';
  readonly ipAddress: string;
  readonly requestId: string;
  readonly summary: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface AuthenticatedContext {
  readonly user: PublicUserSummary;
  readonly session: SessionRecord;
  readonly activeOrganization: OrganizationRecord | null;
  readonly activeMembership: OrganizationMembershipRecord | null;
  readonly memberships: readonly PublicMembershipSummary[];
  readonly permissions: readonly PermissionCode[];
  readonly activeBreakGlass: BreakGlassGrantRecord | null;
  readonly requestId: string;
}

/**
 * Pluggable upload malware-scan policy interface (OD-06).
 * ClamAV integration is explicitly deferred; default policy records `not-scanned-clamav-deferred`.
 */
export type MalwareScanStatus =
  | 'not-scanned-clamav-deferred'
  | 'pending'
  | 'clean'
  | 'infected'
  | 'scan-error';

export interface MalwareScanResult {
  readonly status: MalwareScanStatus;
  readonly scannerName: string;
  readonly scannedAt: string;
  readonly detail: string;
  readonly allowed: boolean;
}

export interface MalwareScanPolicy {
  readonly scannerName: string;
  scanBuffer(input: {
    readonly fileName: string;
    readonly mimeType: string;
    readonly buffer: Buffer;
  }): Promise<MalwareScanResult>;
}

export const DEFERRED_CLAMAV_SCAN_POLICY: MalwareScanPolicy = {
  scannerName: 'deferred-clamav-stub',
  async scanBuffer() {
    return {
      status: 'not-scanned-clamav-deferred',
      scannerName: 'deferred-clamav-stub',
      scannedAt: new Date().toISOString(),
      detail: 'ClamAV scanning is deferred per OD-06; structural magic-byte/CRC validation enforced.',
      allowed: true
    };
  }
};

export type IdentityAdapterMode =
  | 'development-local-file'
  | 'isolated-test-memory'
  | 'postgres';

/**
 * Typed async Identity, Organization Tenancy & Session persistence port (PF-01 / PF-02).
 */
export interface IdentityRepository {
  readonly adapterMode: IdentityAdapterMode;
  readonly isProductionSafe: boolean;

  // Organizations (Platform Plane)
  listOrganizations(): Promise<readonly OrganizationRecord[]>;
  findOrganizationById(organizationId: string): Promise<OrganizationRecord | null>;
  findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null>;
  createOrganization(org: OrganizationRecord): Promise<OrganizationRecord>;
  updateOrganizationStatus(
    organizationId: string,
    status: OrganizationLifecycleStatus,
    updatedAt: string
  ): Promise<OrganizationRecord | null>;
  ensureControlledBootstrapOrganization(): Promise<OrganizationRecord>;

  // Memberships & Tenant-Scoped Role Assignments
  listMembershipsForUser(userId: string): Promise<readonly OrganizationMembershipRecord[]>;
  listMembershipsForOrganization(
    organizationId: string
  ): Promise<readonly OrganizationMembershipRecord[]>;
  findMembership(
    organizationId: string,
    userId: string
  ): Promise<OrganizationMembershipRecord | null>;
  upsertMembership(membership: OrganizationMembershipRecord): Promise<OrganizationMembershipRecord>;
  updateMembershipStatus(
    organizationId: string,
    userId: string,
    status: MembershipStatus,
    updatedAt: string
  ): Promise<OrganizationMembershipRecord | null>;

  // Platform User Identities
  countUsers(): Promise<number>;
  listUsers(): Promise<readonly UserAccountRecord[]>;
  findUserById(userId: string): Promise<UserAccountRecord | null>;
  findUserByNormalizedEmail(normalizedEmail: string): Promise<UserAccountRecord | null>;
  createUser(user: UserAccountRecord): Promise<UserAccountRecord>;
  claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }>;
  updateUser(
    userId: string,
    updater: (current: UserAccountRecord) => UserAccountRecord
  ): Promise<UserAccountRecord | null>;

  // Opaque Server-Side Sessions
  createSession(session: SessionRecord): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  listActiveSessionsForUser(userId: string, nowIso: string): Promise<readonly SessionRecord[]>;
  updateSession(
    sessionId: string,
    updater: (current: SessionRecord) => SessionRecord
  ): Promise<SessionRecord | null>;
  revokeSessionById(sessionId: string, revokedAt: string): Promise<boolean>;
  revokeAllSessionsForUser(
    userId: string,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<number>;

  // Org-Scoped Platform Break-Glass Grants
  createBreakGlassGrant(grant: BreakGlassGrantRecord): Promise<BreakGlassGrantRecord>;
  findActiveBreakGlassForUser(
    userId: string,
    nowIso: string,
    organizationId?: string
  ): Promise<BreakGlassGrantRecord | null>;
  revokeBreakGlassForUser(
    userId: string,
    revokedAt: string,
    organizationId?: string
  ): Promise<number>;

  // Append-Only Security Audit Events (platform or tenant-scoped)
  appendAuditEvent(event: SecurityAuditEventRecord): Promise<SecurityAuditEventRecord>;
  listAuditEvents(options?: {
    readonly organizationId?: string | null;
    readonly includePlatform?: boolean;
    readonly limit?: number;
  }): Promise<readonly SecurityAuditEventRecord[]>;
}

export function extractTenantRoles(roles: readonly CanonicalRole[]): readonly TenantRoleCode[] {
  return roles.filter((r): r is TenantRoleCode => r !== 'platform_admin');
}

export function composeEffectiveRoles(
  isPlatformAdmin: boolean,
  tenantRoles: readonly TenantRoleCode[]
): readonly CanonicalRole[] {
  const set = new Set<CanonicalRole>(tenantRoles);
  if (isPlatformAdmin) {
    set.add('platform_admin');
  }
  return Array.from(set);
}

export function toPublicUserSummary(
  user: UserAccountRecord,
  effectiveRolesOverride?: readonly CanonicalRole[]
): PublicUserSummary {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    status: user.status,
    isPlatformAdmin: user.isPlatformAdmin || user.roles.includes('platform_admin'),
    roles: effectiveRolesOverride ? [...effectiveRolesOverride] : [...user.roles],
    totpEnabled: user.totpEnabled,
    recoveryCodesRemaining: user.recoveryCodes.filter(c => c.usedAt === null).length,
    oidcIdentities: [...user.oidcIdentities],
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt
  };
}
