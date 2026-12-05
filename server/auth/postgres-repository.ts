/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  CONTROLLED_ORG_DISPLAY_NAME,
  CONTROLLED_ORG_ID,
  CONTROLLED_ORG_SLUG,
  isValidUuid
} from '../db/constants';
import { assertAppRoleLeastPrivilege } from '../db/pool';
import {
  withAuthLookupTransaction,
  withPlatformAuditTransaction,
  withTenantTransaction
} from '../db/tenant-context';
import type {
  BreakGlassGrantRecord,
  CanonicalRole,
  IdentityAdapterMode,
  IdentityRepository,
  MembershipStatus,
  OidcIdentityMapping,
  OrganizationLifecycleStatus,
  OrganizationMembershipRecord,
  OrganizationRecord,
  RecoveryCodeRecord,
  SecurityAuditEventRecord,
  SessionRecord,
  TenantRoleCode,
  UserAccountRecord
} from './types';

const GENESIS_AUDIT_HASH = '0'.repeat(64);

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapOrgRow(row: Record<string, unknown>): OrganizationRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    status: row.status as OrganizationLifecycleStatus,
    strictAdjudicatorSod: Boolean(row.strict_adjudicator_sod),
    storageQuotaBytes: Number(row.storage_quota_bytes),
    garmentQuota: Number(row.garment_quota),
    retentionDays: Number(row.retention_days),
    createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at as Date) ?? new Date().toISOString()
  };
}

function mapSessionRow(row: Record<string, unknown>): SessionRecord {
  return {
    id: String(row.id),
    tokenHash: String(row.token_hash),
    csrfToken: String(row.csrf_token),
    userId: String(row.user_id),
    activeOrganizationId: row.active_organization_id ? String(row.active_organization_id) : null,
    createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
    lastSeenAt: toIso(row.last_seen_at as Date) ?? new Date().toISOString(),
    expiresAt: toIso(row.expires_at as Date) ?? new Date().toISOString(),
    idleExpiresAt: toIso(row.idle_expires_at as Date) ?? new Date().toISOString(),
    mfaVerifiedAt: toIso(row.mfa_verified_at as Date | null),
    revokedAt: toIso(row.revoked_at as Date | null),
    userAgent: String(row.user_agent ?? 'unknown'),
    ipAddress: String(row.ip_address ?? 'unknown')
  };
}

function mapBreakGlassRow(row: Record<string, unknown>): BreakGlassGrantRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    organizationId: String(row.organization_id),
    ticketRef: String(row.ticket_ref),
    reason: String(row.reason),
    grantedAt: toIso(row.granted_at as Date) ?? new Date().toISOString(),
    expiresAt: toIso(row.expires_at as Date) ?? new Date().toISOString(),
    revokedAt: toIso(row.revoked_at as Date | null)
  };
}

function mapAuditRow(row: Record<string, unknown>): SecurityAuditEventRecord {
  return {
    id: String(row.id),
    organizationId: row.organization_id ? String(row.organization_id) : null,
    timestamp: toIso(row.created_at as Date) ?? new Date().toISOString(),
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    eventType: String(row.event_type),
    targetType: String(row.entity_type),
    targetId: String(row.entity_id),
    outcome: row.outcome as 'allow' | 'deny' | 'info',
    ipAddress: String(row.ip_address ?? 'unknown'),
    requestId: String(row.request_id),
    summary: String(row.summary),
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, string | number | boolean | null>)
        : undefined
  };
}

function computeAuditEventHash(
  prevHash: string,
  event: SecurityAuditEventRecord
): string {
  const payload = JSON.stringify({
    prevHash,
    id: event.id,
    organizationId: event.organizationId,
    timestamp: event.timestamp,
    actorUserId: event.actorUserId,
    eventType: event.eventType,
    targetType: event.targetType,
    targetId: event.targetId,
    outcome: event.outcome,
    requestId: event.requestId,
    summary: event.summary
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Production-grade PostgreSQL 16+ Identity, Organization Tenancy & RLS Repository (PF-02).
 *
 * Security guarantees:
 * - Connects strictly as a least-privilege application role (verified via `assertAppRoleLeastPrivilege`).
 * - Executes tenant-owned membership, role assignment, and tenant audit queries inside
 *   `withTenantTransaction` (`SET LOCAL app.current_org_id`) enforced by PostgreSQL `FORCE RLS`.
 * - Separates platform identity (`users.is_platform_admin`) from organization memberships.
 * - Maintains SHA-256 hash chaining on append-only `audit_events`.
 */
export class PostgresIdentityRepository implements IdentityRepository {
  readonly adapterMode: IdentityAdapterMode = 'postgres';
  readonly isProductionSafe = true;

  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /**
   * Must be called before serving traffic to enforce least-privilege PostgreSQL 16+ role checks.
   */
  async verifyDatabaseRole(): Promise<void> {
    await assertAppRoleLeastPrivilege(this.pool);
  }

  private async hydrateUserRow(
    client: Pool | PoolClient,
    row: Record<string, unknown>
  ): Promise<UserAccountRecord> {
    const userId = String(row.id);
    const oidcRes = await client.query(
      `SELECT id, provider, subject, email_verified, linked_at, linked_by_user_id
       FROM user_oidc_identities
       WHERE user_id = $1
       ORDER BY linked_at ASC`,
      [userId]
    );
    const oidcIdentities: OidcIdentityMapping[] = oidcRes.rows.map(r => ({
      id: String(r.id),
      provider: String(r.provider),
      subject: String(r.subject),
      emailVerified: Boolean(r.email_verified),
      providerConfigured: false,
      status: 'schema-ready-provider-not-configured',
      linkedAt: toIso(r.linked_at as Date) ?? new Date().toISOString(),
      linkedByUserId: String(r.linked_by_user_id)
    }));

    const isPlatformAdmin = Boolean(row.is_platform_admin);
    const roles: CanonicalRole[] = isPlatformAdmin ? ['platform_admin'] : [];

    return {
      id: userId,
      email: String(row.email),
      normalizedEmail: String(row.normalized_email),
      displayName: String(row.display_name),
      status: row.status as 'active' | 'disabled',
      isPlatformAdmin,
      roles,
      passwordHash: String(row.password_hash),
      totpEnabled: Boolean(row.totp_enabled),
      totpSecretEncrypted: row.totp_secret_encrypted ? String(row.totp_secret_encrypted) : null,
      totpPendingSecretEncrypted: row.totp_pending_secret_encrypted
        ? String(row.totp_pending_secret_encrypted)
        : null,
      totpLastVerifiedStep:
        row.totp_last_verified_step !== null && row.totp_last_verified_step !== undefined
          ? Number(row.totp_last_verified_step)
          : null,
      recoveryCodes: Array.isArray(row.recovery_codes)
        ? (row.recovery_codes as RecoveryCodeRecord[])
        : [],
      oidcIdentities,
      failedLoginCount: Number(row.failed_login_count ?? 0),
      lockedUntil: toIso(row.locked_until as Date | null),
      createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
      updatedAt: toIso(row.updated_at as Date) ?? new Date().toISOString(),
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      lastLoginAt: toIso(row.last_login_at as Date | null)
    };
  }

  // --------------------------------------------------------------------------
  // Organizations
  // --------------------------------------------------------------------------

  async listOrganizations(): Promise<readonly OrganizationRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM organizations ORDER BY created_at ASC, slug ASC`
    );
    return res.rows.map(mapOrgRow);
  }

  async findOrganizationById(organizationId: string): Promise<OrganizationRecord | null> {
    if (!isValidUuid(organizationId)) return null;
    const res = await this.pool.query(`SELECT * FROM organizations WHERE id = $1`, [organizationId]);
    return res.rows[0] ? mapOrgRow(res.rows[0]) : null;
  }

  async findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null> {
    const res = await this.pool.query(`SELECT * FROM organizations WHERE slug = $1`, [slug]);
    return res.rows[0] ? mapOrgRow(res.rows[0]) : null;
  }

  async createOrganization(org: OrganizationRecord): Promise<OrganizationRecord> {
    const res = await this.pool.query(
      `INSERT INTO organizations (
         id, slug, display_name, status, strict_adjudicator_sod,
         storage_quota_bytes, garment_quota, retention_days, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        org.id,
        org.slug,
        org.displayName,
        org.status,
        org.strictAdjudicatorSod,
        org.storageQuotaBytes,
        org.garmentQuota,
        org.retentionDays,
        org.createdAt,
        org.updatedAt
      ]
    );
    return mapOrgRow(res.rows[0]);
  }

  async updateOrganizationStatus(
    organizationId: string,
    status: OrganizationLifecycleStatus,
    updatedAt: string
  ): Promise<OrganizationRecord | null> {
    if (!isValidUuid(organizationId)) return null;
    const res = await this.pool.query(
      `UPDATE organizations SET status = $2, updated_at = $3 WHERE id = $1 RETURNING *`,
      [organizationId, status, updatedAt]
    );
    return res.rows[0] ? mapOrgRow(res.rows[0]) : null;
  }

  async ensureControlledBootstrapOrganization(): Promise<OrganizationRecord> {
    await this.pool.query(
      `INSERT INTO organizations (
         id, slug, display_name, status, strict_adjudicator_sod,
         storage_quota_bytes, garment_quota, retention_days
       ) VALUES ($1, $2, $3, 'active', TRUE, 10737418240, 1000, 365)
       ON CONFLICT (slug) DO NOTHING`,
      [CONTROLLED_ORG_ID, CONTROLLED_ORG_SLUG, CONTROLLED_ORG_DISPLAY_NAME]
    );
    const existing = await this.findOrganizationBySlug(CONTROLLED_ORG_SLUG);
    if (!existing) {
      throw new Error('Failed to ensure controlled bootstrap organization org_patroner_atelier.');
    }
    return existing;
  }

  // --------------------------------------------------------------------------
  // Memberships & Tenant-Scoped Role Assignments (RLS-enforced)
  // --------------------------------------------------------------------------

  async listMembershipsForUser(userId: string): Promise<readonly OrganizationMembershipRecord[]> {
    if (!isValidUuid(userId)) return [];
    return withAuthLookupTransaction(this.pool, userId, async client => {
      const mRes = await client.query(
        `SELECT * FROM organization_memberships WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId]
      );
      if (mRes.rows.length === 0) return [];
      const membershipIds = mRes.rows.map(r => String(r.id));
      const rRes = await client.query(
        `SELECT membership_id, role_code
         FROM membership_role_assignments
         WHERE membership_id = ANY($1::uuid[]) AND revoked_at IS NULL
         ORDER BY created_at ASC`,
        [membershipIds]
      );
      const rolesByMembership = new Map<string, TenantRoleCode[]>();
      for (const rr of rRes.rows) {
        const mid = String(rr.membership_id);
        const list = rolesByMembership.get(mid) ?? [];
        list.push(rr.role_code as TenantRoleCode);
        rolesByMembership.set(mid, list);
      }
      return mRes.rows.map(row => ({
        id: String(row.id),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        status: row.status as MembershipStatus,
        roles: rolesByMembership.get(String(row.id)) ?? [],
        invitedByUserId: row.invited_by_user_id ? String(row.invited_by_user_id) : null,
        createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
        updatedAt: toIso(row.updated_at as Date) ?? new Date().toISOString()
      }));
    });
  }

  async listMembershipsForOrganization(
    organizationId: string
  ): Promise<readonly OrganizationMembershipRecord[]> {
    return withTenantTransaction(this.pool, { organizationId }, async client => {
      const mRes = await client.query(
        `SELECT * FROM organization_memberships WHERE organization_id = $1 ORDER BY created_at ASC`,
        [organizationId]
      );
      if (mRes.rows.length === 0) return [];
      const rRes = await client.query(
        `SELECT membership_id, role_code
         FROM membership_role_assignments
         WHERE organization_id = $1 AND revoked_at IS NULL
         ORDER BY created_at ASC`,
        [organizationId]
      );
      const rolesByMembership = new Map<string, TenantRoleCode[]>();
      for (const rr of rRes.rows) {
        const mid = String(rr.membership_id);
        const list = rolesByMembership.get(mid) ?? [];
        list.push(rr.role_code as TenantRoleCode);
        rolesByMembership.set(mid, list);
      }
      return mRes.rows.map(row => ({
        id: String(row.id),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        status: row.status as MembershipStatus,
        roles: rolesByMembership.get(String(row.id)) ?? [],
        invitedByUserId: row.invited_by_user_id ? String(row.invited_by_user_id) : null,
        createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
        updatedAt: toIso(row.updated_at as Date) ?? new Date().toISOString()
      }));
    });
  }

  async findMembership(
    organizationId: string,
    userId: string
  ): Promise<OrganizationMembershipRecord | null> {
    if (!isValidUuid(organizationId) || !isValidUuid(userId)) return null;
    return withTenantTransaction(this.pool, { organizationId, userId }, async client => {
      const mRes = await client.query(
        `SELECT * FROM organization_memberships WHERE organization_id = $1 AND user_id = $2`,
        [organizationId, userId]
      );
      const row = mRes.rows[0];
      if (!row) return null;
      const rRes = await client.query(
        `SELECT role_code FROM membership_role_assignments
         WHERE organization_id = $1 AND membership_id = $2 AND revoked_at IS NULL
         ORDER BY created_at ASC`,
        [organizationId, row.id]
      );
      return {
        id: String(row.id),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        status: row.status as MembershipStatus,
        roles: rRes.rows.map(r => r.role_code as TenantRoleCode),
        invitedByUserId: row.invited_by_user_id ? String(row.invited_by_user_id) : null,
        createdAt: toIso(row.created_at as Date) ?? new Date().toISOString(),
        updatedAt: toIso(row.updated_at as Date) ?? new Date().toISOString()
      };
    });
  }

  async upsertMembership(
    membership: OrganizationMembershipRecord
  ): Promise<OrganizationMembershipRecord> {
    return withTenantTransaction(
      this.pool,
      { organizationId: membership.organizationId, userId: membership.invitedByUserId },
      async client => {
        const upRes = await client.query(
          `INSERT INTO organization_memberships (
             id, organization_id, user_id, status, invited_by_user_id, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (organization_id, user_id)
           DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at
           RETURNING *`,
          [
            membership.id,
            membership.organizationId,
            membership.userId,
            membership.status,
            membership.invitedByUserId,
            membership.createdAt,
            membership.updatedAt
          ]
        );
        const persistedId = String(upRes.rows[0].id);

        // Revoke previous active assignments and record the desired canonical set
        await client.query(
          `UPDATE membership_role_assignments
           SET revoked_at = $3
           WHERE organization_id = $1 AND membership_id = $2 AND revoked_at IS NULL`,
          [membership.organizationId, persistedId, membership.updatedAt]
        );

        const uniqueRoles = Array.from(new Set(membership.roles));
        for (const roleCode of uniqueRoles) {
          await client.query(
            `INSERT INTO membership_role_assignments (
               id, organization_id, membership_id, role_code, scope_type, granted_by_user_id, created_at
             ) VALUES ($1,$2,$3,$4,'organization',$5,$6)`,
            [
              crypto.randomUUID(),
              membership.organizationId,
              persistedId,
              roleCode,
              membership.invitedByUserId,
              membership.updatedAt
            ]
          );
        }

        return {
          id: persistedId,
          organizationId: membership.organizationId,
          userId: membership.userId,
          status: upRes.rows[0].status as MembershipStatus,
          roles: uniqueRoles,
          invitedByUserId: upRes.rows[0].invited_by_user_id
            ? String(upRes.rows[0].invited_by_user_id)
            : null,
          createdAt: toIso(upRes.rows[0].created_at as Date) ?? membership.createdAt,
          updatedAt: toIso(upRes.rows[0].updated_at as Date) ?? membership.updatedAt
        };
      }
    );
  }

  async updateMembershipStatus(
    organizationId: string,
    userId: string,
    status: MembershipStatus,
    updatedAt: string
  ): Promise<OrganizationMembershipRecord | null> {
    if (!isValidUuid(organizationId) || !isValidUuid(userId)) return null;
    return withTenantTransaction(this.pool, { organizationId }, async client => {
      const res = await client.query(
        `UPDATE organization_memberships
         SET status = $3, updated_at = $4
         WHERE organization_id = $1 AND user_id = $2
         RETURNING *`,
        [organizationId, userId, status, updatedAt]
      );
      const row = res.rows[0];
      if (!row) return null;
      const rRes = await client.query(
        `SELECT role_code FROM membership_role_assignments
         WHERE organization_id = $1 AND membership_id = $2 AND revoked_at IS NULL`,
        [organizationId, row.id]
      );
      return {
        id: String(row.id),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        status: row.status as MembershipStatus,
        roles: rRes.rows.map(r => r.role_code as TenantRoleCode),
        invitedByUserId: row.invited_by_user_id ? String(row.invited_by_user_id) : null,
        createdAt: toIso(row.created_at as Date) ?? updatedAt,
        updatedAt: toIso(row.updated_at as Date) ?? updatedAt
      };
    });
  }

  // --------------------------------------------------------------------------
  // Users (Platform Identity)
  // --------------------------------------------------------------------------

  async countUsers(): Promise<number> {
    const res = await this.pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM users`);
    return Number(res.rows[0]?.count ?? 0);
  }

  async listUsers(): Promise<readonly UserAccountRecord[]> {
    const res = await this.pool.query(`SELECT * FROM users ORDER BY created_at ASC`);
    const hydrated: UserAccountRecord[] = [];
    for (const row of res.rows) {
      hydrated.push(await this.hydrateUserRow(this.pool, row));
    }
    return hydrated;
  }

  async findUserById(userId: string): Promise<UserAccountRecord | null> {
    if (!isValidUuid(userId)) return null;
    const res = await this.pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
    if (!res.rows[0]) return null;
    return this.hydrateUserRow(this.pool, res.rows[0]);
  }

  async findUserByNormalizedEmail(normalizedEmail: string): Promise<UserAccountRecord | null> {
    const res = await this.pool.query(`SELECT * FROM users WHERE normalized_email = $1`, [
      normalizedEmail
    ]);
    if (!res.rows[0]) return null;
    return this.hydrateUserRow(this.pool, res.rows[0]);
  }

  async createUser(user: UserAccountRecord): Promise<UserAccountRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `INSERT INTO users (
           id, email, normalized_email, display_name, status, is_platform_admin,
           password_hash, totp_enabled, totp_secret_encrypted, totp_pending_secret_encrypted,
           totp_last_verified_step, recovery_codes, failed_login_count, locked_until,
           created_at, updated_at, created_by_user_id, last_login_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [
          user.id,
          user.email,
          user.normalizedEmail,
          user.displayName,
          user.status,
          user.isPlatformAdmin || user.roles.includes('platform_admin'),
          user.passwordHash,
          user.totpEnabled,
          user.totpSecretEncrypted,
          user.totpPendingSecretEncrypted,
          user.totpLastVerifiedStep,
          JSON.stringify(user.recoveryCodes),
          user.failedLoginCount,
          user.lockedUntil,
          user.createdAt,
          user.updatedAt,
          user.createdByUserId,
          user.lastLoginAt
        ]
      );
      await client.query('COMMIT');
      return this.hydrateUserRow(this.pool, res.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err && typeof err === 'object' && 'code' in err && err.code === '23505') {
        throw new Error('EMAIL_ALREADY_EXISTS');
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize concurrent first-run bootstrap attempts with an advisory transaction lock
      await client.query(`SELECT pg_advisory_xact_lock(72819402)`);
      const countRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM users`
      );
      if (Number(countRes.rows[0]?.count ?? 0) > 0) {
        await client.query('ROLLBACK');
        return { claimed: false };
      }
      const inserted = await client.query(
        `INSERT INTO users (
           id, email, normalized_email, display_name, status, is_platform_admin,
           password_hash, totp_enabled, totp_secret_encrypted, totp_pending_secret_encrypted,
           totp_last_verified_step, recovery_codes, failed_login_count, locked_until,
           created_at, updated_at, created_by_user_id, last_login_at
         ) VALUES ($1,$2,$3,$4,$5,TRUE,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          user.id,
          user.email,
          user.normalizedEmail,
          user.displayName,
          user.status,
          user.passwordHash,
          user.totpEnabled,
          user.totpSecretEncrypted,
          user.totpPendingSecretEncrypted,
          user.totpLastVerifiedStep,
          JSON.stringify(user.recoveryCodes),
          user.failedLoginCount,
          user.lockedUntil,
          user.createdAt,
          user.updatedAt,
          user.createdByUserId,
          user.lastLoginAt
        ]
      );
      await client.query('COMMIT');
      const hydrated = await this.hydrateUserRow(this.pool, inserted.rows[0]);
      return { claimed: true, user: hydrated };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async updateUser(
    userId: string,
    updater: (current: UserAccountRecord) => UserAccountRecord
  ): Promise<UserAccountRecord | null> {
    if (!isValidUuid(userId)) return null;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const curRes = await client.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      if (!curRes.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      const current = await this.hydrateUserRow(client, curRes.rows[0]);
      const updated = updater(current);

      await client.query(
        `UPDATE users SET
           display_name = $2,
           status = $3,
           is_platform_admin = $4,
           password_hash = $5,
           totp_enabled = $6,
           totp_secret_encrypted = $7,
           totp_pending_secret_encrypted = $8,
           totp_last_verified_step = $9,
           recovery_codes = $10::jsonb,
           failed_login_count = $11,
           locked_until = $12,
           updated_at = $13,
           last_login_at = $14
         WHERE id = $1`,
        [
          userId,
          updated.displayName,
          updated.status,
          updated.isPlatformAdmin || updated.roles.includes('platform_admin'),
          updated.passwordHash,
          updated.totpEnabled,
          updated.totpSecretEncrypted,
          updated.totpPendingSecretEncrypted,
          updated.totpLastVerifiedStep,
          JSON.stringify(updated.recoveryCodes),
          updated.failedLoginCount,
          updated.lockedUntil,
          updated.updatedAt,
          updated.lastLoginAt
        ]
      );

      // Sync newly added OIDC identity schema mappings
      for (const mapping of updated.oidcIdentities) {
        await client.query(
          `INSERT INTO user_oidc_identities (
             id, user_id, provider, subject, email_verified,
             provider_configured, status, linked_at, linked_by_user_id
           ) VALUES ($1,$2,$3,$4,$5,FALSE,'schema-ready-provider-not-configured',$6,$7)
           ON CONFLICT (provider, subject) DO NOTHING`,
          [
            mapping.id,
            userId,
            mapping.provider,
            mapping.subject,
            mapping.emailVerified,
            mapping.linkedAt,
            mapping.linkedByUserId
          ]
        );
      }

      const freshRes = await client.query(`SELECT * FROM users WHERE id = $1`, [userId]);
      await client.query('COMMIT');
      return this.hydrateUserRow(this.pool, freshRes.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // --------------------------------------------------------------------------
  // Sessions
  // --------------------------------------------------------------------------

  async createSession(session: SessionRecord): Promise<SessionRecord> {
    const res = await this.pool.query(
      `INSERT INTO auth_sessions (
         id, user_id, token_hash, csrf_token, active_organization_id,
         created_at, last_seen_at, expires_at, idle_expires_at,
         mfa_verified_at, revoked_at, user_agent, ip_address
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        session.id,
        session.userId,
        session.tokenHash,
        session.csrfToken,
        session.activeOrganizationId,
        session.createdAt,
        session.lastSeenAt,
        session.expiresAt,
        session.idleExpiresAt,
        session.mfaVerifiedAt,
        session.revokedAt,
        session.userAgent,
        session.ipAddress
      ]
    );
    return mapSessionRow(res.rows[0]);
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const res = await this.pool.query(`SELECT * FROM auth_sessions WHERE token_hash = $1`, [
      tokenHash
    ]);
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  async listActiveSessionsForUser(
    userId: string,
    nowIso: string
  ): Promise<readonly SessionRecord[]> {
    if (!isValidUuid(userId)) return [];
    const res = await this.pool.query(
      `SELECT * FROM auth_sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2 AND idle_expires_at > $2
       ORDER BY created_at DESC`,
      [userId, nowIso]
    );
    return res.rows.map(mapSessionRow);
  }

  async updateSession(
    sessionId: string,
    updater: (current: SessionRecord) => SessionRecord
  ): Promise<SessionRecord | null> {
    if (!isValidUuid(sessionId)) return null;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const curRes = await client.query(`SELECT * FROM auth_sessions WHERE id = $1 FOR UPDATE`, [
        sessionId
      ]);
      if (!curRes.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      const next = updater(mapSessionRow(curRes.rows[0]));
      const upd = await client.query(
        `UPDATE auth_sessions SET
           active_organization_id = $2,
           last_seen_at = $3,
           idle_expires_at = $4,
           mfa_verified_at = $5,
           revoked_at = $6
         WHERE id = $1
         RETURNING *`,
        [
          sessionId,
          next.activeOrganizationId,
          next.lastSeenAt,
          next.idleExpiresAt,
          next.mfaVerifiedAt,
          next.revokedAt
        ]
      );
      await client.query('COMMIT');
      return mapSessionRow(upd.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async revokeSessionById(sessionId: string, revokedAt: string): Promise<boolean> {
    if (!isValidUuid(sessionId)) return false;
    const res = await this.pool.query(
      `UPDATE auth_sessions SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId, revokedAt]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async revokeAllSessionsForUser(
    userId: string,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<number> {
    if (!isValidUuid(userId)) return 0;
    const res = exceptSessionId && isValidUuid(exceptSessionId)
      ? await this.pool.query(
          `UPDATE auth_sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL AND id <> $3`,
          [userId, revokedAt, exceptSessionId]
        )
      : await this.pool.query(
          `UPDATE auth_sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId, revokedAt]
        );
    return res.rowCount ?? 0;
  }

  // --------------------------------------------------------------------------
  // Break-Glass Grants (Strictly Org-Scoped)
  // --------------------------------------------------------------------------

  async createBreakGlassGrant(grant: BreakGlassGrantRecord): Promise<BreakGlassGrantRecord> {
    const res = await this.pool.query(
      `INSERT INTO break_glass_grants (
         id, user_id, organization_id, ticket_ref, reason, granted_at, expires_at, revoked_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        grant.id,
        grant.userId,
        grant.organizationId,
        grant.ticketRef,
        grant.reason,
        grant.grantedAt,
        grant.expiresAt,
        grant.revokedAt
      ]
    );
    return mapBreakGlassRow(res.rows[0]);
  }

  async findActiveBreakGlassForUser(
    userId: string,
    nowIso: string,
    organizationId?: string
  ): Promise<BreakGlassGrantRecord | null> {
    if (!isValidUuid(userId)) return null;
    const res =
      organizationId && isValidUuid(organizationId)
        ? await this.pool.query(
            `SELECT * FROM break_glass_grants
             WHERE user_id = $1 AND organization_id = $2 AND revoked_at IS NULL AND expires_at > $3
             ORDER BY granted_at DESC LIMIT 1`,
            [userId, organizationId, nowIso]
          )
        : await this.pool.query(
            `SELECT * FROM break_glass_grants
             WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
             ORDER BY granted_at DESC LIMIT 1`,
            [userId, nowIso]
          );
    return res.rows[0] ? mapBreakGlassRow(res.rows[0]) : null;
  }

  async revokeBreakGlassForUser(
    userId: string,
    revokedAt: string,
    organizationId?: string
  ): Promise<number> {
    if (!isValidUuid(userId)) return 0;
    const res =
      organizationId && isValidUuid(organizationId)
        ? await this.pool.query(
            `UPDATE break_glass_grants SET revoked_at = $2
             WHERE user_id = $1 AND organization_id = $3 AND revoked_at IS NULL`,
            [userId, revokedAt, organizationId]
          )
        : await this.pool.query(
            `UPDATE break_glass_grants SET revoked_at = $2
             WHERE user_id = $1 AND revoked_at IS NULL`,
            [userId, revokedAt]
          );
    return res.rowCount ?? 0;
  }

  // --------------------------------------------------------------------------
  // Append-Only Hash-Chained Security Audit Events (RLS-enforced)
  // --------------------------------------------------------------------------

  async appendAuditEvent(event: SecurityAuditEventRecord): Promise<SecurityAuditEventRecord> {
    const insertWithClient = async (client: PoolClient): Promise<SecurityAuditEventRecord> => {
      const prevRes = event.organizationId
        ? await client.query<{ event_hash: string }>(
            `SELECT event_hash FROM audit_events WHERE organization_id = $1 ORDER BY seq_id DESC LIMIT 1`,
            [event.organizationId]
          )
        : await client.query<{ event_hash: string }>(
            `SELECT event_hash FROM audit_events WHERE organization_id IS NULL ORDER BY seq_id DESC LIMIT 1`
          );
      const prevHash = prevRes.rows[0]?.event_hash ?? GENESIS_AUDIT_HASH;
      const eventHash = computeAuditEventHash(prevHash, event);

      const res = await client.query(
        `INSERT INTO audit_events (
           id, organization_id, actor_user_id, actor_email, event_type,
           entity_type, entity_id, outcome, ip_address, request_id,
           summary, metadata, prev_hash, event_hash, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15)
         RETURNING *`,
        [
          event.id,
          event.organizationId,
          event.actorUserId,
          event.actorEmail,
          event.eventType,
          event.targetType,
          event.targetId,
          event.outcome,
          event.ipAddress,
          event.requestId,
          event.summary,
          event.metadata ? JSON.stringify(event.metadata) : null,
          prevHash,
          eventHash,
          event.timestamp
        ]
      );
      return mapAuditRow(res.rows[0]);
    };

    if (event.organizationId) {
      return withTenantTransaction(
        this.pool,
        { organizationId: event.organizationId, userId: event.actorUserId },
        insertWithClient
      );
    }
    return withPlatformAuditTransaction(this.pool, insertWithClient);
  }

  async listAuditEvents(
    options: {
      readonly organizationId?: string | null;
      readonly includePlatform?: boolean;
      readonly limit?: number;
    } = {}
  ): Promise<readonly SecurityAuditEventRecord[]> {
    const limit = Math.max(1, Math.min(options.limit ?? 200, 1000));
    const events: SecurityAuditEventRecord[] = [];

    if (options.organizationId && isValidUuid(options.organizationId)) {
      const tenantRows = await withTenantTransaction(
        this.pool,
        { organizationId: options.organizationId },
        async client => {
          const res = await client.query(
            `SELECT * FROM audit_events WHERE organization_id = $1 ORDER BY seq_id DESC LIMIT $2`,
            [options.organizationId, limit]
          );
          return res.rows.map(mapAuditRow);
        }
      );
      events.push(...tenantRows);
    }

    if (options.includePlatform || !options.organizationId) {
      const platformRows = await withPlatformAuditTransaction(this.pool, async client => {
        const res = await client.query(
          `SELECT * FROM audit_events WHERE organization_id IS NULL ORDER BY seq_id DESC LIMIT $1`,
          [limit]
        );
        return res.rows.map(mapAuditRow);
      });
      events.push(...platformRows);
    }

    return events
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, limit);
  }
}
