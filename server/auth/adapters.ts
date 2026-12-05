/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONTROLLED_ORG_DISPLAY_NAME,
  CONTROLLED_ORG_ID,
  CONTROLLED_ORG_SLUG
} from '../db/constants';
import {
  extractTenantRoles,
  type BreakGlassGrantRecord,
  type IdentityAdapterMode,
  type IdentityRepository,
  type MembershipStatus,
  type OrganizationLifecycleStatus,
  type OrganizationMembershipRecord,
  type OrganizationRecord,
  type SecurityAuditEventRecord,
  type SessionRecord,
  type UserAccountRecord
} from './types';

interface PersistedIdentitySnapshot {
  readonly schemaVersion: '2.0';
  readonly organizations: readonly OrganizationRecord[];
  readonly memberships: readonly OrganizationMembershipRecord[];
  readonly users: readonly UserAccountRecord[];
  readonly sessions: readonly SessionRecord[];
  readonly breakGlassGrants: readonly BreakGlassGrantRecord[];
  readonly auditEvents: readonly SecurityAuditEventRecord[];
}

export function createControlledBootstrapOrganizationRecord(
  nowIso = new Date().toISOString()
): OrganizationRecord {
  return {
    id: CONTROLLED_ORG_ID,
    slug: CONTROLLED_ORG_SLUG,
    displayName: CONTROLLED_ORG_DISPLAY_NAME,
    status: 'active',
    strictAdjudicatorSod: true,
    storageQuotaBytes: 10 * 1024 * 1024 * 1024,
    garmentQuota: 1000,
    retentionDays: 365,
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

function emptySnapshot(nowIso = new Date().toISOString()): PersistedIdentitySnapshot {
  return {
    schemaVersion: '2.0',
    organizations: [createControlledBootstrapOrganizationRecord(nowIso)],
    memberships: [],
    users: [],
    sessions: [],
    breakGlassGrants: [],
    auditEvents: []
  };
}

function normalizeUserRecord(raw: UserAccountRecord): UserAccountRecord {
  const isPlatformAdmin =
    typeof raw.isPlatformAdmin === 'boolean'
      ? raw.isPlatformAdmin
      : raw.roles.includes('platform_admin');
  return {
    ...raw,
    isPlatformAdmin
  };
}

function normalizeSessionRecord(raw: SessionRecord): SessionRecord {
  return {
    ...raw,
    activeOrganizationId: raw.activeOrganizationId ?? null
  };
}

function normalizeBreakGlassRecord(raw: BreakGlassGrantRecord): BreakGlassGrantRecord {
  return {
    ...raw,
    organizationId: raw.organizationId || CONTROLLED_ORG_ID
  };
}

function normalizeAuditRecord(raw: SecurityAuditEventRecord): SecurityAuditEventRecord {
  return {
    ...raw,
    organizationId: raw.organizationId ?? null
  };
}

/**
 * Thrown when production startup is attempted with an insecure development/test
 * identity adapter or without an explicit server-side encryption key.
 */
export class ProductionIdentityAdapterError extends Error {
  readonly code = 'INSECURE_PRODUCTION_IDENTITY_ADAPTER' as const;

  constructor(message: string) {
    super(message);
    this.name = 'ProductionIdentityAdapterError';
  }
}

export function assertIdentityAdapterSafeForMode(params: {
  readonly mode: 'development' | 'production' | 'test';
  readonly repository: IdentityRepository;
  readonly encryptionKey: string | undefined;
}): void {
  if (params.mode !== 'production') {
    return;
  }

  if (!params.repository.isProductionSafe) {
    throw new ProductionIdentityAdapterError(
      `Production startup refused: identity adapter "${params.repository.adapterMode}" is NOT production-safe. ` +
        'Configure a least-privilege PostgreSQL 16+ identity repository (PF-02) before running with NODE_ENV=production.'
    );
  }

  if (!params.encryptionKey || params.encryptionKey.trim().length < 32) {
    throw new ProductionIdentityAdapterError(
      'Production startup refused: PATRONER_AUTH_ENCRYPTION_KEY must be set to at least 32 characters.'
    );
  }
}

/**
 * Isolated in-memory identity & tenancy repository for unit and integration tests.
 * Marked `isProductionSafe: false` so production startup always refuses it.
 */
export class InMemoryTestIdentityRepository implements IdentityRepository {
  readonly adapterMode: IdentityAdapterMode = 'isolated-test-memory';
  readonly isProductionSafe = false;

  private organizations: OrganizationRecord[] = [createControlledBootstrapOrganizationRecord()];
  private memberships: OrganizationMembershipRecord[] = [];
  private users: UserAccountRecord[] = [];
  private sessions: SessionRecord[] = [];
  private breakGlassGrants: BreakGlassGrantRecord[] = [];
  private auditEvents: SecurityAuditEventRecord[] = [];

  async listOrganizations(): Promise<readonly OrganizationRecord[]> {
    return this.organizations.map(o => ({ ...o }));
  }

  async findOrganizationById(organizationId: string): Promise<OrganizationRecord | null> {
    return this.organizations.find(o => o.id === organizationId) ?? null;
  }

  async findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null> {
    return this.organizations.find(o => o.slug === slug) ?? null;
  }

  async createOrganization(org: OrganizationRecord): Promise<OrganizationRecord> {
    if (this.organizations.some(o => o.slug === org.slug || o.id === org.id)) {
      throw new Error('ORGANIZATION_ALREADY_EXISTS');
    }
    this.organizations.push(org);
    return org;
  }

  async updateOrganizationStatus(
    organizationId: string,
    status: OrganizationLifecycleStatus,
    updatedAt: string
  ): Promise<OrganizationRecord | null> {
    const idx = this.organizations.findIndex(o => o.id === organizationId);
    if (idx === -1) return null;
    const updated: OrganizationRecord = {
      ...this.organizations[idx],
      status,
      updatedAt
    };
    this.organizations[idx] = updated;
    return updated;
  }

  async ensureControlledBootstrapOrganization(): Promise<OrganizationRecord> {
    const existing =
      this.organizations.find(o => o.id === CONTROLLED_ORG_ID) ??
      this.organizations.find(o => o.slug === CONTROLLED_ORG_SLUG);
    if (existing) return existing;
    const created = createControlledBootstrapOrganizationRecord();
    this.organizations.push(created);
    return created;
  }

  async listMembershipsForUser(userId: string): Promise<readonly OrganizationMembershipRecord[]> {
    return this.memberships.filter(m => m.userId === userId).map(m => ({ ...m, roles: [...m.roles] }));
  }

  async listMembershipsForOrganization(
    organizationId: string
  ): Promise<readonly OrganizationMembershipRecord[]> {
    return this.memberships
      .filter(m => m.organizationId === organizationId)
      .map(m => ({ ...m, roles: [...m.roles] }));
  }

  async findMembership(
    organizationId: string,
    userId: string
  ): Promise<OrganizationMembershipRecord | null> {
    const found = this.memberships.find(
      m => m.organizationId === organizationId && m.userId === userId
    );
    return found ? { ...found, roles: [...found.roles] } : null;
  }

  async upsertMembership(
    membership: OrganizationMembershipRecord
  ): Promise<OrganizationMembershipRecord> {
    const idx = this.memberships.findIndex(
      m => m.organizationId === membership.organizationId && m.userId === membership.userId
    );
    if (idx >= 0) {
      const updated: OrganizationMembershipRecord = {
        ...this.memberships[idx],
        status: membership.status,
        roles: [...membership.roles],
        updatedAt: membership.updatedAt
      };
      this.memberships[idx] = updated;
      return updated;
    }
    this.memberships.push({ ...membership, roles: [...membership.roles] });
    return membership;
  }

  async updateMembershipStatus(
    organizationId: string,
    userId: string,
    status: MembershipStatus,
    updatedAt: string
  ): Promise<OrganizationMembershipRecord | null> {
    const idx = this.memberships.findIndex(
      m => m.organizationId === organizationId && m.userId === userId
    );
    if (idx === -1) return null;
    const updated: OrganizationMembershipRecord = {
      ...this.memberships[idx],
      status,
      updatedAt
    };
    this.memberships[idx] = updated;
    return updated;
  }

  async countUsers(): Promise<number> {
    return this.users.length;
  }

  async listUsers(): Promise<readonly UserAccountRecord[]> {
    return this.users.map(u => ({ ...u }));
  }

  async findUserById(userId: string): Promise<UserAccountRecord | null> {
    return this.users.find(u => u.id === userId) ?? null;
  }

  async findUserByNormalizedEmail(normalizedEmail: string): Promise<UserAccountRecord | null> {
    return this.users.find(u => u.normalizedEmail === normalizedEmail) ?? null;
  }

  async createUser(user: UserAccountRecord): Promise<UserAccountRecord> {
    const normalized = normalizeUserRecord(user);
    if (this.users.some(u => u.normalizedEmail === normalized.normalizedEmail)) {
      throw new Error('EMAIL_ALREADY_EXISTS');
    }
    this.users.push(normalized);
    return normalized;
  }

  async claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }> {
    if (this.users.length > 0) {
      return { claimed: false };
    }
    const normalized = normalizeUserRecord(user);
    this.users.push(normalized);
    return { claimed: true, user: normalized };
  }

  async updateUser(
    userId: string,
    updater: (current: UserAccountRecord) => UserAccountRecord
  ): Promise<UserAccountRecord | null> {
    const idx = this.users.findIndex(u => u.id === userId);
    if (idx === -1) return null;
    const updated = normalizeUserRecord(updater(this.users[idx]));
    this.users[idx] = updated;
    return updated;
  }

  async createSession(session: SessionRecord): Promise<SessionRecord> {
    const normalized = normalizeSessionRecord(session);
    this.sessions.push(normalized);
    return normalized;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    return this.sessions.find(s => s.tokenHash === tokenHash) ?? null;
  }

  async listActiveSessionsForUser(
    userId: string,
    nowIso: string
  ): Promise<readonly SessionRecord[]> {
    const nowMs = Date.parse(nowIso);
    return this.sessions.filter(
      s =>
        s.userId === userId &&
        s.revokedAt === null &&
        Date.parse(s.expiresAt) > nowMs &&
        Date.parse(s.idleExpiresAt) > nowMs
    );
  }

  async updateSession(
    sessionId: string,
    updater: (current: SessionRecord) => SessionRecord
  ): Promise<SessionRecord | null> {
    const idx = this.sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) return null;
    const updated = normalizeSessionRecord(updater(this.sessions[idx]));
    this.sessions[idx] = updated;
    return updated;
  }

  async revokeSessionById(sessionId: string, revokedAt: string): Promise<boolean> {
    const idx = this.sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) return false;
    if (this.sessions[idx].revokedAt !== null) return false;
    this.sessions[idx] = { ...this.sessions[idx], revokedAt };
    return true;
  }

  async revokeAllSessionsForUser(
    userId: string,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<number> {
    let count = 0;
    this.sessions = this.sessions.map(s => {
      if (s.userId === userId && s.revokedAt === null && s.id !== exceptSessionId) {
        count += 1;
        return { ...s, revokedAt };
      }
      return s;
    });
    return count;
  }

  async createBreakGlassGrant(grant: BreakGlassGrantRecord): Promise<BreakGlassGrantRecord> {
    const normalized = normalizeBreakGlassRecord(grant);
    this.breakGlassGrants.push(normalized);
    return normalized;
  }

  async findActiveBreakGlassForUser(
    userId: string,
    nowIso: string,
    organizationId?: string
  ): Promise<BreakGlassGrantRecord | null> {
    const nowMs = Date.parse(nowIso);
    const active = this.breakGlassGrants
      .filter(
        g =>
          g.userId === userId &&
          g.revokedAt === null &&
          Date.parse(g.expiresAt) > nowMs &&
          (!organizationId || g.organizationId === organizationId)
      )
      .sort((a, b) => Date.parse(b.grantedAt) - Date.parse(a.grantedAt));
    return active[0] ?? null;
  }

  async revokeBreakGlassForUser(
    userId: string,
    revokedAt: string,
    organizationId?: string
  ): Promise<number> {
    let count = 0;
    this.breakGlassGrants = this.breakGlassGrants.map(g => {
      if (
        g.userId === userId &&
        g.revokedAt === null &&
        (!organizationId || g.organizationId === organizationId)
      ) {
        count += 1;
        return { ...g, revokedAt };
      }
      return g;
    });
    return count;
  }

  async appendAuditEvent(event: SecurityAuditEventRecord): Promise<SecurityAuditEventRecord> {
    const normalized = normalizeAuditRecord(event);
    this.auditEvents.push(normalized);
    return normalized;
  }

  async listAuditEvents(
    options: {
      readonly organizationId?: string | null;
      readonly includePlatform?: boolean;
      readonly limit?: number;
    } = {}
  ): Promise<readonly SecurityAuditEventRecord[]> {
    const limit = Math.max(1, Math.min(options.limit ?? 200, 1000));
    const filtered = this.auditEvents.filter(e => {
      if (options.organizationId) {
        return e.organizationId === options.organizationId || (options.includePlatform && e.organizationId === null);
      }
      if (options.includePlatform) {
        return e.organizationId === null;
      }
      return true;
    });
    return filtered.slice(-limit).reverse();
  }
}

/**
 * Development-only local file identity & tenancy repository.
 * - Uses atomic write-temp + rename and `0o600` file permissions.
 * - Marked `isProductionSafe: false` so production startup REFUSES to operate with it.
 * - Automatically seeds `org_patroner_atelier` idempotently and migrates legacy PF-01 v1.0 snapshots
 *   in memory without destroying source data.
 */
export class LocalDevFileIdentityRepository implements IdentityRepository {
  readonly adapterMode: IdentityAdapterMode = 'development-local-file';
  readonly isProductionSafe = false;

  private readonly baseDir: string;
  private readonly storeFilePath: string;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(storageDir?: string) {
    this.baseDir = path.resolve(
      storageDir ?? path.join(process.cwd(), '.patroner-local-data', 'auth')
    );
    const candidate = path.resolve(this.baseDir, 'identity-store.json');
    if (!candidate.startsWith(this.baseDir + path.sep)) {
      throw new Error('Resolved identity store path escaped base directory.');
    }
    this.storeFilePath = candidate;
    fs.mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
  }

  private readSnapshot(): PersistedIdentitySnapshot {
    if (!fs.existsSync(this.storeFilePath)) {
      return emptySnapshot();
    }
    const raw = fs.readFileSync(this.storeFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedIdentitySnapshot>;
    const users = Array.isArray(parsed.users) ? parsed.users.map(normalizeUserRecord) : [];
    const organizations =
      Array.isArray(parsed.organizations) && parsed.organizations.length > 0
        ? [...parsed.organizations]
        : [createControlledBootstrapOrganizationRecord()];

    // Ensure controlled bootstrap org always exists
    if (!organizations.some(o => o.id === CONTROLLED_ORG_ID || o.slug === CONTROLLED_ORG_SLUG)) {
      organizations.unshift(createControlledBootstrapOrganizationRecord());
    }

    let memberships: OrganizationMembershipRecord[] = Array.isArray(parsed.memberships)
      ? parsed.memberships.map(m => ({ ...m, roles: [...m.roles] }))
      : [];

    // Backward-compatible projection for PF-01 v1.0 local dev files that stored org roles directly on users
    if (memberships.length === 0 && users.length > 0) {
      const synthesized: OrganizationMembershipRecord[] = [];
      for (const u of users) {
        const tenantRoles = extractTenantRoles(u.roles);
        if (tenantRoles.length > 0) {
          synthesized.push({
            id: crypto.randomUUID(),
            organizationId: CONTROLLED_ORG_ID,
            userId: u.id,
            status: u.status === 'active' ? 'active' : 'suspended',
            roles: tenantRoles,
            invitedByUserId: u.createdByUserId,
            createdAt: u.createdAt,
            updatedAt: u.updatedAt
          });
        }
      }
      memberships = synthesized;
    }

    return {
      schemaVersion: '2.0',
      organizations,
      memberships,
      users,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions.map(normalizeSessionRecord) : [],
      breakGlassGrants: Array.isArray(parsed.breakGlassGrants)
        ? parsed.breakGlassGrants.map(normalizeBreakGlassRecord)
        : [],
      auditEvents: Array.isArray(parsed.auditEvents)
        ? parsed.auditEvents.map(normalizeAuditRecord)
        : []
    };
  }

  private writeSnapshotAtomic(snapshot: PersistedIdentitySnapshot): void {
    fs.mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
    const tempName = `.identity-store.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    const tempPath = path.resolve(this.baseDir, tempName);
    if (!tempPath.startsWith(this.baseDir + path.sep)) {
      throw new Error('Atomic temp file escaped identity storage directory.');
    }
    fs.writeFileSync(tempPath, JSON.stringify(snapshot, null, 2), {
      encoding: 'utf8',
      mode: 0o600
    });
    fs.renameSync(tempPath, this.storeFilePath);
    try {
      fs.chmodSync(this.storeFilePath, 0o600);
    } catch {
      // Ignore chmod errors on non-POSIX filesystems
    }
  }

  private serializedMutate<T>(
    fn: (snapshot: PersistedIdentitySnapshot) => {
      readonly next: PersistedIdentitySnapshot;
      readonly result: T;
    }
  ): Promise<T> {
    const run = this.writeQueue.then(() => {
      const current = this.readSnapshot();
      const { next, result } = fn(current);
      if (next !== current) {
        this.writeSnapshotAtomic(next);
      }
      return result;
    });
    this.writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async listOrganizations(): Promise<readonly OrganizationRecord[]> {
    return this.readSnapshot().organizations;
  }

  async findOrganizationById(organizationId: string): Promise<OrganizationRecord | null> {
    return this.readSnapshot().organizations.find(o => o.id === organizationId) ?? null;
  }

  async findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null> {
    return this.readSnapshot().organizations.find(o => o.slug === slug) ?? null;
  }

  async createOrganization(org: OrganizationRecord): Promise<OrganizationRecord> {
    return this.serializedMutate(current => {
      if (current.organizations.some(o => o.slug === org.slug || o.id === org.id)) {
        throw new Error('ORGANIZATION_ALREADY_EXISTS');
      }
      return {
        next: { ...current, organizations: [...current.organizations, org] },
        result: org
      };
    });
  }

  async updateOrganizationStatus(
    organizationId: string,
    status: OrganizationLifecycleStatus,
    updatedAt: string
  ): Promise<OrganizationRecord | null> {
    return this.serializedMutate(current => {
      const existing = current.organizations.find(o => o.id === organizationId);
      if (!existing) return { next: current, result: null };
      const updated: OrganizationRecord = { ...existing, status, updatedAt };
      return {
        next: {
          ...current,
          organizations: current.organizations.map(o => (o.id === organizationId ? updated : o))
        },
        result: updated
      };
    });
  }

  async ensureControlledBootstrapOrganization(): Promise<OrganizationRecord> {
    return this.serializedMutate(current => {
      const existing =
        current.organizations.find(o => o.id === CONTROLLED_ORG_ID) ??
        current.organizations.find(o => o.slug === CONTROLLED_ORG_SLUG);
      if (existing) return { next: current, result: existing };
      const created = createControlledBootstrapOrganizationRecord();
      return {
        next: { ...current, organizations: [created, ...current.organizations] },
        result: created
      };
    });
  }

  async listMembershipsForUser(userId: string): Promise<readonly OrganizationMembershipRecord[]> {
    return this.readSnapshot().memberships.filter(m => m.userId === userId);
  }

  async listMembershipsForOrganization(
    organizationId: string
  ): Promise<readonly OrganizationMembershipRecord[]> {
    return this.readSnapshot().memberships.filter(m => m.organizationId === organizationId);
  }

  async findMembership(
    organizationId: string,
    userId: string
  ): Promise<OrganizationMembershipRecord | null> {
    return (
      this.readSnapshot().memberships.find(
        m => m.organizationId === organizationId && m.userId === userId
      ) ?? null
    );
  }

  async upsertMembership(
    membership: OrganizationMembershipRecord
  ): Promise<OrganizationMembershipRecord> {
    return this.serializedMutate(current => {
      const existing = current.memberships.find(
        m => m.organizationId === membership.organizationId && m.userId === membership.userId
      );
      if (existing) {
        const updated: OrganizationMembershipRecord = {
          ...existing,
          status: membership.status,
          roles: [...membership.roles],
          updatedAt: membership.updatedAt
        };
        return {
          next: {
            ...current,
            memberships: current.memberships.map(m =>
              m.organizationId === membership.organizationId && m.userId === membership.userId
                ? updated
                : m
            )
          },
          result: updated
        };
      }
      return {
        next: { ...current, memberships: [...current.memberships, membership] },
        result: membership
      };
    });
  }

  async updateMembershipStatus(
    organizationId: string,
    userId: string,
    status: MembershipStatus,
    updatedAt: string
  ): Promise<OrganizationMembershipRecord | null> {
    return this.serializedMutate(current => {
      const existing = current.memberships.find(
        m => m.organizationId === organizationId && m.userId === userId
      );
      if (!existing) return { next: current, result: null };
      const updated: OrganizationMembershipRecord = { ...existing, status, updatedAt };
      return {
        next: {
          ...current,
          memberships: current.memberships.map(m =>
            m.organizationId === organizationId && m.userId === userId ? updated : m
          )
        },
        result: updated
      };
    });
  }

  async countUsers(): Promise<number> {
    return this.readSnapshot().users.length;
  }

  async listUsers(): Promise<readonly UserAccountRecord[]> {
    return this.readSnapshot().users;
  }

  async findUserById(userId: string): Promise<UserAccountRecord | null> {
    return this.readSnapshot().users.find(u => u.id === userId) ?? null;
  }

  async findUserByNormalizedEmail(normalizedEmail: string): Promise<UserAccountRecord | null> {
    return this.readSnapshot().users.find(u => u.normalizedEmail === normalizedEmail) ?? null;
  }

  async createUser(user: UserAccountRecord): Promise<UserAccountRecord> {
    const normalized = normalizeUserRecord(user);
    return this.serializedMutate(current => {
      if (current.users.some(u => u.normalizedEmail === normalized.normalizedEmail)) {
        throw new Error('EMAIL_ALREADY_EXISTS');
      }
      return {
        next: { ...current, users: [...current.users, normalized] },
        result: normalized
      };
    });
  }

  async claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }> {
    const normalized = normalizeUserRecord(user);
    return this.serializedMutate<{ readonly claimed: boolean; readonly user?: UserAccountRecord }>(
      current => {
        if (current.users.length > 0) {
          return { next: current, result: { claimed: false } };
        }
        return {
          next: { ...current, users: [normalized] },
          result: { claimed: true, user: normalized }
        };
      }
    );
  }

  async updateUser(
    userId: string,
    updater: (current: UserAccountRecord) => UserAccountRecord
  ): Promise<UserAccountRecord | null> {
    return this.serializedMutate(current => {
      const existing = current.users.find(u => u.id === userId);
      if (!existing) return { next: current, result: null };
      const updated = normalizeUserRecord(updater(existing));
      return {
        next: {
          ...current,
          users: current.users.map(u => (u.id === userId ? updated : u))
        },
        result: updated
      };
    });
  }

  async createSession(session: SessionRecord): Promise<SessionRecord> {
    const normalized = normalizeSessionRecord(session);
    return this.serializedMutate(current => ({
      next: { ...current, sessions: [...current.sessions, normalized] },
      result: normalized
    }));
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    return this.readSnapshot().sessions.find(s => s.tokenHash === tokenHash) ?? null;
  }

  async listActiveSessionsForUser(
    userId: string,
    nowIso: string
  ): Promise<readonly SessionRecord[]> {
    const nowMs = Date.parse(nowIso);
    return this.readSnapshot().sessions.filter(
      s =>
        s.userId === userId &&
        s.revokedAt === null &&
        Date.parse(s.expiresAt) > nowMs &&
        Date.parse(s.idleExpiresAt) > nowMs
    );
  }

  async updateSession(
    sessionId: string,
    updater: (current: SessionRecord) => SessionRecord
  ): Promise<SessionRecord | null> {
    return this.serializedMutate(current => {
      const existing = current.sessions.find(s => s.id === sessionId);
      if (!existing) return { next: current, result: null };
      const updated = normalizeSessionRecord(updater(existing));
      return {
        next: {
          ...current,
          sessions: current.sessions.map(s => (s.id === sessionId ? updated : s))
        },
        result: updated
      };
    });
  }

  async revokeSessionById(sessionId: string, revokedAt: string): Promise<boolean> {
    return this.serializedMutate(current => {
      const existing = current.sessions.find(s => s.id === sessionId);
      if (!existing || existing.revokedAt !== null) {
        return { next: current, result: false };
      }
      return {
        next: {
          ...current,
          sessions: current.sessions.map(s => (s.id === sessionId ? { ...s, revokedAt } : s))
        },
        result: true
      };
    });
  }

  async revokeAllSessionsForUser(
    userId: string,
    revokedAt: string,
    exceptSessionId?: string
  ): Promise<number> {
    return this.serializedMutate(current => {
      let count = 0;
      const sessions = current.sessions.map(s => {
        if (s.userId === userId && s.revokedAt === null && s.id !== exceptSessionId) {
          count += 1;
          return { ...s, revokedAt };
        }
        return s;
      });
      return {
        next: count > 0 ? { ...current, sessions } : current,
        result: count
      };
    });
  }

  async createBreakGlassGrant(grant: BreakGlassGrantRecord): Promise<BreakGlassGrantRecord> {
    const normalized = normalizeBreakGlassRecord(grant);
    return this.serializedMutate(current => ({
      next: { ...current, breakGlassGrants: [...current.breakGlassGrants, normalized] },
      result: normalized
    }));
  }

  async findActiveBreakGlassForUser(
    userId: string,
    nowIso: string,
    organizationId?: string
  ): Promise<BreakGlassGrantRecord | null> {
    const nowMs = Date.parse(nowIso);
    const active = this.readSnapshot()
      .breakGlassGrants.filter(
        g =>
          g.userId === userId &&
          g.revokedAt === null &&
          Date.parse(g.expiresAt) > nowMs &&
          (!organizationId || g.organizationId === organizationId)
      )
      .sort((a, b) => Date.parse(b.grantedAt) - Date.parse(a.grantedAt));
    return active[0] ?? null;
  }

  async revokeBreakGlassForUser(
    userId: string,
    revokedAt: string,
    organizationId?: string
  ): Promise<number> {
    return this.serializedMutate(current => {
      let count = 0;
      const breakGlassGrants = current.breakGlassGrants.map(g => {
        if (
          g.userId === userId &&
          g.revokedAt === null &&
          (!organizationId || g.organizationId === organizationId)
        ) {
          count += 1;
          return { ...g, revokedAt };
        }
        return g;
      });
      return {
        next: count > 0 ? { ...current, breakGlassGrants } : current,
        result: count
      };
    });
  }

  async appendAuditEvent(event: SecurityAuditEventRecord): Promise<SecurityAuditEventRecord> {
    const normalized = normalizeAuditRecord(event);
    return this.serializedMutate(current => ({
      next: { ...current, auditEvents: [...current.auditEvents, normalized] },
      result: normalized
    }));
  }

  async listAuditEvents(
    options: {
      readonly organizationId?: string | null;
      readonly includePlatform?: boolean;
      readonly limit?: number;
    } = {}
  ): Promise<readonly SecurityAuditEventRecord[]> {
    const limit = Math.max(1, Math.min(options.limit ?? 200, 1000));
    const filtered = this.readSnapshot().auditEvents.filter(e => {
      if (options.organizationId) {
        return e.organizationId === options.organizationId || (options.includePlatform && e.organizationId === null);
      }
      if (options.includePlatform) {
        return e.organizationId === null;
      }
      return true;
    });
    return filtered.slice(-limit).reverse();
  }
}
