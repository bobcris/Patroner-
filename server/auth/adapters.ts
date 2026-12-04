/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BreakGlassGrantRecord,
  IdentityAdapterMode,
  IdentityRepository,
  SecurityAuditEventRecord,
  SessionRecord,
  UserAccountRecord
} from './types';

interface PersistedIdentitySnapshot {
  readonly schemaVersion: '1.0';
  readonly users: readonly UserAccountRecord[];
  readonly sessions: readonly SessionRecord[];
  readonly breakGlassGrants: readonly BreakGlassGrantRecord[];
  readonly auditEvents: readonly SecurityAuditEventRecord[];
}

function emptySnapshot(): PersistedIdentitySnapshot {
  return {
    schemaVersion: '1.0',
    users: [],
    sessions: [],
    breakGlassGrants: [],
    auditEvents: []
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
        'Configure a production-safe PostgreSQL identity repository (PF-04) before running with NODE_ENV=production.'
    );
  }

  if (!params.encryptionKey || params.encryptionKey.trim().length < 32) {
    throw new ProductionIdentityAdapterError(
      'Production startup refused: PATRONER_AUTH_ENCRYPTION_KEY must be set to at least 32 characters.'
    );
  }
}

/**
 * Isolated in-memory identity repository for unit and integration tests.
 * Marked `isProductionSafe: false` so production startup always refuses it.
 */
export class InMemoryTestIdentityRepository implements IdentityRepository {
  readonly adapterMode: IdentityAdapterMode = 'isolated-test-memory';
  readonly isProductionSafe = false;

  private users: UserAccountRecord[] = [];
  private sessions: SessionRecord[] = [];
  private breakGlassGrants: BreakGlassGrantRecord[] = [];
  private auditEvents: SecurityAuditEventRecord[] = [];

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
    if (this.users.some(u => u.normalizedEmail === user.normalizedEmail)) {
      throw new Error('EMAIL_ALREADY_EXISTS');
    }
    this.users.push(user);
    return user;
  }

  async claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }> {
    if (this.users.length > 0) {
      return { claimed: false };
    }
    this.users.push(user);
    return { claimed: true, user };
  }

  async updateUser(
    userId: string,
    updater: (current: UserAccountRecord) => UserAccountRecord
  ): Promise<UserAccountRecord | null> {
    const idx = this.users.findIndex(u => u.id === userId);
    if (idx === -1) return null;
    const updated = updater(this.users[idx]);
    this.users[idx] = updated;
    return updated;
  }

  async createSession(session: SessionRecord): Promise<SessionRecord> {
    this.sessions.push(session);
    return session;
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
    const updated = updater(this.sessions[idx]);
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
    this.breakGlassGrants.push(grant);
    return grant;
  }

  async findActiveBreakGlassForUser(
    userId: string,
    nowIso: string
  ): Promise<BreakGlassGrantRecord | null> {
    const nowMs = Date.parse(nowIso);
    const active = this.breakGlassGrants
      .filter(g => g.userId === userId && g.revokedAt === null && Date.parse(g.expiresAt) > nowMs)
      .sort((a, b) => Date.parse(b.grantedAt) - Date.parse(a.grantedAt));
    return active[0] ?? null;
  }

  async revokeBreakGlassForUser(userId: string, revokedAt: string): Promise<number> {
    let count = 0;
    this.breakGlassGrants = this.breakGlassGrants.map(g => {
      if (g.userId === userId && g.revokedAt === null) {
        count += 1;
        return { ...g, revokedAt };
      }
      return g;
    });
    return count;
  }

  async appendAuditEvent(event: SecurityAuditEventRecord): Promise<SecurityAuditEventRecord> {
    this.auditEvents.push(event);
    return event;
  }

  async listAuditEvents(limit = 200): Promise<readonly SecurityAuditEventRecord[]> {
    const bounded = Math.max(1, Math.min(limit, 1000));
    return this.auditEvents.slice(-bounded).reverse();
  }
}

/**
 * Development-only local file identity repository.
 * - Uses atomic write-temp + rename and `0o600` file permissions.
 * - Marked `isProductionSafe: false` so production startup REFUSES to operate with it.
 * - Scheduled to be replaced by PostgreSQL 16+ repository in PF-04.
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
    return {
      schemaVersion: '1.0',
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      breakGlassGrants: Array.isArray(parsed.breakGlassGrants) ? parsed.breakGlassGrants : [],
      auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : []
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
      // Ignore chmod errors on filesystems that do not support POSIX modes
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
    return this.serializedMutate(current => {
      if (current.users.some(u => u.normalizedEmail === user.normalizedEmail)) {
        throw new Error('EMAIL_ALREADY_EXISTS');
      }
      return {
        next: { ...current, users: [...current.users, user] },
        result: user
      };
    });
  }

  async claimInitialPlatformAdmin(
    user: UserAccountRecord
  ): Promise<{ readonly claimed: boolean; readonly user?: UserAccountRecord }> {
    return this.serializedMutate<{ readonly claimed: boolean; readonly user?: UserAccountRecord }>(
      current => {
        if (current.users.length > 0) {
          return { next: current, result: { claimed: false } };
        }
        return {
          next: { ...current, users: [user] },
          result: { claimed: true, user }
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
      const updated = updater(existing);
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
    return this.serializedMutate(current => ({
      next: { ...current, sessions: [...current.sessions, session] },
      result: session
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
      const updated = updater(existing);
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
    return this.serializedMutate(current => ({
      next: { ...current, breakGlassGrants: [...current.breakGlassGrants, grant] },
      result: grant
    }));
  }

  async findActiveBreakGlassForUser(
    userId: string,
    nowIso: string
  ): Promise<BreakGlassGrantRecord | null> {
    const nowMs = Date.parse(nowIso);
    const active = this.readSnapshot()
      .breakGlassGrants.filter(
        g => g.userId === userId && g.revokedAt === null && Date.parse(g.expiresAt) > nowMs
      )
      .sort((a, b) => Date.parse(b.grantedAt) - Date.parse(a.grantedAt));
    return active[0] ?? null;
  }

  async revokeBreakGlassForUser(userId: string, revokedAt: string): Promise<number> {
    return this.serializedMutate(current => {
      let count = 0;
      const breakGlassGrants = current.breakGlassGrants.map(g => {
        if (g.userId === userId && g.revokedAt === null) {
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
    return this.serializedMutate(current => ({
      next: { ...current, auditEvents: [...current.auditEvents, event] },
      result: event
    }));
  }

  async listAuditEvents(limit = 200): Promise<readonly SecurityAuditEventRecord[]> {
    const bounded = Math.max(1, Math.min(limit, 1000));
    return this.readSnapshot().auditEvents.slice(-bounded).reverse();
  }
}
