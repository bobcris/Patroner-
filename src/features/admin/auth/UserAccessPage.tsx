/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users
} from 'lucide-react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import {
  CANONICAL_ROLE_LABELS,
  activateBreakGlass,
  changeOwnPassword,
  confirmMfaEnrollment,
  createAdminUser,
  createPlatformOrganization,
  disableMfa,
  fetchAdminUsers,
  fetchOwnSessions,
  fetchPlatformOrganizations,
  fetchSecurityAuditEvents,
  linkAdminUserOidcIdentity,
  revokeAdminUserSessions,
  revokeBreakGlass,
  revokeOwnSession,
  startMfaEnrollment,
  updateAdminUserRoles,
  updateAdminUserStatus,
  updatePlatformOrganizationStatus,
  type AuthUserSummary,
  type CanonicalRole,
  type OrganizationDirectoryItem,
  type OrganizationLifecycleStatus,
  type SecurityAuditEventItem,
  type SessionListItem
} from '../../../services/auth/client';
import { useAuthSession } from '../../../state/AuthSessionContext';
import { AdminStateNotice } from '../AdminStateNotice';

const ALL_ROLES: readonly CanonicalRole[] = [
  'platform_admin',
  'org_admin',
  'dataset_admin',
  'reviewer_a',
  'reviewer_b',
  'adjudicator',
  'read_only_auditor'
];

export const UserAccessPage: React.FC = () => {
  const {
    user,
    activeOrganization,
    memberships,
    postgresRlsActive,
    session,
    activeBreakGlass,
    identityAdapterMode,
    hasPermission,
    hasRole,
    refreshSession,
    logout,
    logoutAll
  } = useAuthSession();

  const canManageUsers = hasPermission('org:members:manage');
  const canReadAudit = hasPermission('audit:org:read') || hasPermission('audit:platform:read');
  const isPlatformAdmin = hasRole('platform_admin');

  const [activeTab, setActiveTab] = useState<'account' | 'directory' | 'organizations'>(
    canManageUsers ? 'directory' : 'account'
  );
  const [notice, setNotice] = useState<{
    readonly tone: 'success' | 'error' | 'info';
    readonly text: string;
  } | null>(null);

  // Own sessions & MFA state
  const [sessions, setSessions] = useState<readonly SessionListItem[]>([]);
  const [mfaEnrollment, setMfaEnrollment] = useState<{
    readonly secretBase32: string;
    readonly otpauthUri: string;
  } | null>(null);
  const [mfaConfirmCode, setMfaConfirmCode] = useState('');
  const [revealedRecoveryCodes, setRevealedRecoveryCodes] = useState<readonly string[] | null>(null);
  const [disableMfaPassword, setDisableMfaPassword] = useState('');
  const [disableMfaCode, setDisableMfaCode] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Break-glass state (explicitly org-scoped in PF-02)
  const [bgTargetOrgId, setBgTargetOrgId] = useState('');
  const [bgTicket, setBgTicket] = useState('');
  const [bgReason, setBgReason] = useState('');
  const [bgTtl, setBgTtl] = useState(60);
  const [bgTotp, setBgTotp] = useState('');

  // Platform Organizations state (PF-02)
  const [organizations, setOrganizations] = useState<readonly OrganizationDirectoryItem[]>([]);
  const [loadingOrgs, setLoadingOrgs] = useState(false);
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [newOrgName, setNewOrgName] = useState('');

  // Admin directory & audit state
  const [users, setUsers] = useState<readonly AuthUserSummary[]>([]);
  const [auditEvents, setAuditEvents] = useState<readonly SecurityAuditEventItem[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  // Create user form
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRoles, setNewUserRoles] = useState<CanonicalRole[]>(['reviewer_a']);

  // Role editor state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingRoles, setEditingRoles] = useState<CanonicalRole[]>([]);
  const [editingReason, setEditingReason] = useState('');

  // OIDC schema mapping form
  const [oidcUserId, setOidcUserId] = useState<string | null>(null);
  const [oidcProvider, setOidcProvider] = useState('oidc-future-idp');
  const [oidcSubject, setOidcSubject] = useState('');

  const loadAccountData = useCallback(async () => {
    try {
      const res = await fetchOwnSessions();
      setSessions(res.sessions);
    } catch {
      // Handled by global session expiry listener if 401
    }
  }, []);

  const loadDirectoryData = useCallback(async () => {
    if (!canManageUsers && !canReadAudit) return;
    setLoadingDirectory(true);
    try {
      const [uRes, aRes] = await Promise.all([
        canManageUsers || hasRole('read_only_auditor') ? fetchAdminUsers() : Promise.resolve(null),
        canReadAudit ? fetchSecurityAuditEvents(60) : Promise.resolve(null)
      ]);
      if (uRes) setUsers(uRes.users);
      if (aRes) setAuditEvents(aRes.events);
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to load directory data.'
      });
    } finally {
      setLoadingDirectory(false);
    }
  }, [canManageUsers, canReadAudit, hasRole]);

  const loadOrganizations = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setLoadingOrgs(true);
    try {
      const res = await fetchPlatformOrganizations();
      setOrganizations(res.organizations);
      setBgTargetOrgId(prev => prev || activeOrganization?.id || res.organizations[0]?.id || '');
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to load organizations.'
      });
    } finally {
      setLoadingOrgs(false);
    }
  }, [isPlatformAdmin, activeOrganization?.id]);

  useEffect(() => {
    void loadAccountData();
    if (isPlatformAdmin) {
      void loadOrganizations();
    }
  }, [loadAccountData, loadOrganizations, isPlatformAdmin]);

  useEffect(() => {
    if (activeTab === 'directory') {
      void loadDirectoryData();
    } else if (activeTab === 'organizations' && isPlatformAdmin) {
      void loadOrganizations();
    }
  }, [activeTab, loadDirectoryData, loadOrganizations, isPlatformAdmin]);

  if (!user) return null;

  const handleStartMfa = async () => {
    setNotice(null);
    setRevealedRecoveryCodes(null);
    try {
      const res = await startMfaEnrollment();
      setMfaEnrollment({ secretBase32: res.secretBase32, otpauthUri: res.otpauthUri });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'MFA setup failed.' });
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await confirmMfaEnrollment(mfaConfirmCode.trim());
      setRevealedRecoveryCodes(res.recoveryCodes);
      setMfaEnrollment(null);
      setMfaConfirmCode('');
      await refreshSession();
      await loadAccountData();
      setNotice({
        tone: 'success',
        text: 'TOTP MFA enabled and current session rotated. Save the 8 one-time recovery codes below now.'
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Invalid TOTP code.' });
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await disableMfa({
        password: disableMfaPassword,
        totpCode: disableMfaCode.trim()
      });
      setDisableMfaPassword('');
      setDisableMfaCode('');
      await refreshSession();
      setNotice({ tone: 'info', text: 'TOTP MFA disabled for this account.' });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not disable MFA.' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await changeOwnPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      await loadAccountData();
      setNotice({
        tone: 'success',
        text: 'Password updated with Argon2id and all other active sessions were revoked.'
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Password change failed.' });
    }
  };

  const handleActivateBreakGlass = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const targetOrgId = bgTargetOrgId || activeOrganization?.id || undefined;
      await activateBreakGlass({
        ...(targetOrgId ? { organizationId: targetOrgId } : {}),
        ticketRef: bgTicket.trim(),
        reason: bgReason.trim(),
        ttlMinutes: bgTtl,
        ...(bgTotp.trim() ? { totpCode: bgTotp.trim() } : {})
      });
      setBgTicket('');
      setBgReason('');
      setBgTotp('');
      await refreshSession();
      setNotice({
        tone: 'success',
        text: 'Time-bounded, organization-scoped break-glass dataset access activated.'
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Break-glass failed.' });
    }
  };

  const handleRevokeBreakGlass = async () => {
    setNotice(null);
    try {
      await revokeBreakGlass();
      await refreshSession();
      setNotice({ tone: 'info', text: 'Active break-glass dataset grant revoked.' });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Revocation failed.' });
    }
  };

  const handleCreateOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await createPlatformOrganization({
        slug: newOrgSlug.trim().toLowerCase(),
        displayName: newOrgName.trim()
      });
      setNewOrgSlug('');
      setNewOrgName('');
      await loadOrganizations();
      setNotice({
        tone: 'success',
        text: `Provisioned organization "${res.organization.slug}" (${res.organization.id}).`
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Organization creation failed.'
      });
    }
  };

  const handleUpdateOrganizationStatus = async (
    org: OrganizationDirectoryItem,
    nextStatus: OrganizationLifecycleStatus
  ) => {
    setNotice(null);
    try {
      await updatePlatformOrganizationStatus(org.id, {
        status: nextStatus,
        reason: `Platform administrative status transition to ${nextStatus}`
      });
      await loadOrganizations();
      setNotice({
        tone: 'info',
        text: `Organization "${org.slug}" status updated to "${nextStatus}".`
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Organization status update failed.'
      });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await createAdminUser({
        email: newEmail.trim(),
        displayName: newDisplayName.trim(),
        password: newUserPassword,
        roles: newUserRoles
      });
      setNewEmail('');
      setNewDisplayName('');
      setNewUserPassword('');
      setNewUserRoles(['reviewer_a']);
      await loadDirectoryData();
      setNotice({
        tone: 'success',
        text: `Created account "${res.user.email}" with roles [${res.user.roles.join(', ')}].`
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'User creation failed.' });
    }
  };

  const handleSaveRoles = async (userId: string) => {
    setNotice(null);
    try {
      const res = await updateAdminUserRoles(userId, {
        roles: editingRoles,
        reason: editingReason.trim()
      });
      setEditingUserId(null);
      setEditingReason('');
      await loadDirectoryData();
      setNotice({
        tone: 'success',
        text: `Updated roles for ${res.user.email} (revoked ${res.revokedSessions} active session(s)).`
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Role update failed.' });
    }
  };

  const handleToggleStatus = async (target: AuthUserSummary) => {
    setNotice(null);
    const nextStatus = target.status === 'active' ? 'disabled' : 'active';
    try {
      const res = await updateAdminUserStatus(target.id, {
        status: nextStatus,
        reason: `Administrative status change to ${nextStatus}`
      });
      await loadDirectoryData();
      setNotice({
        tone: 'info',
        text: `${res.user.email} is now ${res.user.status} (revoked ${res.revokedSessions} session(s)).`
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Status update failed.' });
    }
  };

  const handleRevokeTargetSessions = async (target: AuthUserSummary) => {
    setNotice(null);
    try {
      const res = await revokeAdminUserSessions(target.id);
      await loadDirectoryData();
      setNotice({
        tone: 'info',
        text: `Revoked ${res.revokedSessions} active session(s) for ${target.email}.`
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Session revocation failed.' });
    }
  };

  const handleLinkOidc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oidcUserId) return;
    setNotice(null);
    try {
      const res = await linkAdminUserOidcIdentity(oidcUserId, {
        provider: oidcProvider.trim(),
        subject: oidcSubject.trim(),
        emailVerified: true
      });
      setOidcUserId(null);
      setOidcSubject('');
      await loadDirectoryData();
      setNotice({
        tone: 'info',
        text: `Recorded schema-ready OIDC subject for ${res.user.email} (external OIDC IdP not yet configured).`
      });
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'OIDC mapping failed.' });
    }
  };

  const assignableRoles = isPlatformAdmin
    ? ALL_ROLES
    : ALL_ROLES.filter(r => r !== 'platform_admin');

  return (
    <div data-testid="admin-user-access-page" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--patroner-border)]">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            PF-01 / PF-02 Identity, Multi-Tenant Domain &amp; Server-Enforced RBAC
          </p>
          <h1 className="font-serif text-3xl font-semibold text-[var(--patroner-ink)]">
            User &amp; Access Management
          </h1>
          <p className="text-xs text-[var(--patroner-ink-muted)] max-w-2xl">
            Manage authenticated operator accounts, tenant organization memberships, canonical RBAC
            roles, TOTP MFA, org-scoped break-glass elevation, and audited security events.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void logout()}
            data-testid="account-signout-btn"
            icon={<LogOut className="w-3.5 h-3.5" />}
            className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)]"
          >
            Sign Out
          </Button>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[var(--patroner-border)]">
        <button
          type="button"
          data-testid="tab-account-security"
          onClick={() => setActiveTab('account')}
          className={`px-4 py-2 text-xs font-medium border-b-2 cursor-pointer ${
            activeTab === 'account'
              ? 'border-[var(--patroner-ink)] text-[var(--patroner-ink)]'
              : 'border-transparent text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)]'
          }`}
        >
          Account &amp; Session Security
        </button>
        <button
          type="button"
          data-testid="tab-user-directory"
          onClick={() => setActiveTab('directory')}
          className={`px-4 py-2 text-xs font-medium border-b-2 cursor-pointer ${
            activeTab === 'directory'
              ? 'border-[var(--patroner-ink)] text-[var(--patroner-ink)]'
              : 'border-transparent text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)]'
          }`}
        >
          Users, Roles &amp; Security Audit
        </button>
        {isPlatformAdmin && (
          <button
            type="button"
            data-testid="tab-organizations"
            onClick={() => setActiveTab('organizations')}
            className={`px-4 py-2 text-xs font-medium border-b-2 cursor-pointer ${
              activeTab === 'organizations'
                ? 'border-[var(--patroner-ink)] text-[var(--patroner-ink)]'
                : 'border-transparent text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)]'
            }`}
          >
            Organizations (PF-02)
          </button>
        )}
      </div>

      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          data-testid="user-access-notice"
          className={`px-4 py-2.5 rounded-xs border text-xs ${
            notice.tone === 'error'
              ? 'border-[var(--patroner-status-err-border)] bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)]'
              : notice.tone === 'success'
                ? 'border-[var(--patroner-status-ok-border)] bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)]'
                : 'border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {activeTab === 'account' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Identity & Active Sessions */}
          <section className="xl:col-span-6 space-y-5">
            <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold">Signed-In Identity</h2>
                <Badge size="sm" variant="neutral">
                  {user.totpEnabled ? 'MFA Enabled' : 'MFA Not Enrolled'}
                </Badge>
              </div>
              <dl className="divide-y divide-[var(--patroner-border)]">
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Display Name</dt>
                  <dd className="font-medium">{user.displayName}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Email</dt>
                  <dd className="font-mono">{user.email}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Assigned Roles</dt>
                  <dd className="font-mono">{user.roles.join(', ')}</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Active Organization</dt>
                  <dd className="font-mono">
                    {activeOrganization
                      ? `${activeOrganization.slug} (${activeOrganization.status})`
                      : 'None (Platform control plane only)'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Tenant Memberships</dt>
                  <dd className="font-mono">
                    {memberships.length > 0
                      ? memberships
                          .map(m => `${m.organizationSlug} [${m.roles.join(', ')}]`)
                          .join(' · ')
                      : 'None'}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Identity Store / RLS</dt>
                  <dd className="font-mono">
                    {identityAdapterMode}
                    {postgresRlsActive ? ' (PG 16 FORCE RLS)' : ''}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Session Expires</dt>
                  <dd className="font-mono">{session?.expiresAt ?? '—'}</dd>
                </div>
              </dl>
            </div>

            {/* Active Sessions */}
            <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold">Active Sessions ({sessions.length})</h2>
                <button
                  type="button"
                  onClick={() => void logoutAll()}
                  className="text-[11px] font-medium underline underline-offset-2 text-[var(--patroner-status-err-ink)] cursor-pointer"
                >
                  Revoke All &amp; Sign Out
                </button>
              </div>
              <ul className="divide-y divide-[var(--patroner-border)]">
                {sessions.map(s => (
                  <li key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] truncate">
                        {s.id} {s.isCurrent ? '(Current)' : ''}
                      </p>
                      <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate">
                        {s.userAgent} · MFA: {s.mfaVerified ? 'Yes' : 'No'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void revokeOwnSession(s.id).then(() => {
                          if (s.isCurrent) {
                            void refreshSession();
                          } else {
                            void loadAccountData();
                          }
                        })
                      }
                      className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] text-[11px] hover:bg-[var(--patroner-surface-muted)] cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* Change Password */}
            <form
              onSubmit={handleChangePassword}
              className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3 text-xs"
            >
              <h2 className="font-serif text-lg font-semibold">Change Password</h2>
              <label className="block space-y-1">
                <span>Current Password</span>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
              <label className="block space-y-1">
                <span>New Strong Password (12+ chars, upper, lower, number)</span>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
              <Button
                type="submit"
                variant="outline"
                size="sm"
                className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)]"
              >
                Update Password &amp; Rotate Sessions
              </Button>
            </form>
          </section>

          {/* TOTP MFA + Platform Break-Glass */}
          <section className="xl:col-span-6 space-y-5">
            <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  TOTP Multi-Factor Authentication
                </h2>
                <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                  Recovery codes left: {user.recoveryCodesRemaining}
                </span>
              </div>

              {!user.totpEnabled ? (
                !mfaEnrollment ? (
                  <div className="space-y-3">
                    <p className="text-[var(--patroner-ink-muted)]">
                      Protect your account with RFC 6238 TOTP (6-digit authenticator codes) and 8
                      single-use hashed recovery codes.
                    </p>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      data-testid="start-mfa-enroll-btn"
                      onClick={() => void handleStartMfa()}
                      className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
                    >
                      Enroll Authenticator App (TOTP)
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={handleConfirmMfa} className="space-y-3">
                    <div className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-1.5">
                      <p className="font-medium">Add this secret key to your authenticator app:</p>
                      <p
                        data-testid="mfa-secret-base32"
                        className="font-mono text-xs break-all select-all"
                      >
                        {mfaEnrollment.secretBase32}
                      </p>
                      <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)] break-all">
                        {mfaEnrollment.otpauthUri}
                      </p>
                    </div>
                    <label className="block space-y-1">
                      <span>Verify 6-Digit Code</span>
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        value={mfaConfirmCode}
                        onChange={e => setMfaConfirmCode(e.target.value)}
                        placeholder="123456"
                        data-testid="mfa-confirm-code-input"
                        className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        data-testid="mfa-confirm-submit-btn"
                        className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
                      >
                        Confirm &amp; Enable MFA
                      </Button>
                      <button
                        type="button"
                        onClick={() => setMfaEnrollment(null)}
                        className="text-xs text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )
              ) : (
                <form onSubmit={handleDisableMfa} className="space-y-3">
                  <p className="text-[var(--patroner-status-ok-ink)] font-medium flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    TOTP MFA is active on this account.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block space-y-1">
                      <span>Current Password</span>
                      <input
                        type="password"
                        required
                        value={disableMfaPassword}
                        onChange={e => setDisableMfaPassword(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>Current TOTP Code</span>
                      <input
                        type="text"
                        required
                        value={disableMfaCode}
                        onChange={e => setDisableMfaCode(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                      />
                    </label>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)]"
                  >
                    Disable MFA
                  </Button>
                </form>
              )}

              {revealedRecoveryCodes && (
                <div
                  data-testid="mfa-recovery-codes-box"
                  className="p-3.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] space-y-2"
                >
                  <p className="font-semibold">
                    One-Time Recovery Codes (shown once — stored hashed only):
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-xs">
                    {revealedRecoveryCodes.map(code => (
                      <span key={code}>{code}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {isPlatformAdmin && (
              <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    Platform Break-Glass Dataset Access
                  </h2>
                  <Badge size="sm" variant="neutral">
                    {activeBreakGlass ? 'ACTIVE' : 'INACTIVE'}
                  </Badge>
                </div>
                <p className="text-[var(--patroner-ink-muted)]">
                  Platform Administrators have zero ambient access to Dataset Atelier records.
                  Time-bounded break-glass elevation (max 4 hours) is explicitly logged and
                  revocable.
                </p>

                {activeBreakGlass ? (
                  <div className="p-3 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] space-y-2">
                    <p className="font-mono">
                      Ticket: {activeBreakGlass.ticketRef} · Target Org:{' '}
                      {organizations.find(o => o.id === activeBreakGlass.organizationId)?.slug ??
                        activeBreakGlass.organizationId}{' '}
                      · Expires: {activeBreakGlass.expiresAt}
                    </p>
                    <p>{activeBreakGlass.reason}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="revoke-break-glass-btn"
                      onClick={() => void handleRevokeBreakGlass()}
                    >
                      Revoke Break-Glass Immediately
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={handleActivateBreakGlass} className="space-y-2.5">
                    <label className="block space-y-1">
                      <span>Target Organization (Explicit Scope)</span>
                      <select
                        value={bgTargetOrgId || activeOrganization?.id || ''}
                        onChange={e => setBgTargetOrgId(e.target.value)}
                        data-testid="break-glass-org-select"
                        className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                      >
                        {organizations.length > 0 ? (
                          organizations.map(org => (
                            <option key={org.id} value={org.id}>
                              {org.slug} — {org.displayName} ({org.status})
                            </option>
                          ))
                        ) : activeOrganization ? (
                          <option value={activeOrganization.id}>
                            {activeOrganization.slug} — {activeOrganization.displayName}
                          </option>
                        ) : (
                          <option value="org_patroner_atelier">org_patroner_atelier</option>
                        )}
                      </select>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span>Incident / Ticket Reference</span>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={bgTicket}
                          onChange={e => setBgTicket(e.target.value)}
                          placeholder="INC-2026-001"
                          data-testid="break-glass-ticket-input"
                          className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span>Duration (minutes, max 240)</span>
                        <input
                          type="number"
                          min={5}
                          max={240}
                          value={bgTtl}
                          onChange={e => setBgTtl(Number(e.target.value))}
                          className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span>Audit Justification (min 8 chars)</span>
                      <input
                        type="text"
                        required
                        minLength={8}
                        value={bgReason}
                        onChange={e => setBgReason(e.target.value)}
                        placeholder="Investigating PGQ-001 storage integrity check"
                        data-testid="break-glass-reason-input"
                        className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                      />
                    </label>
                    {user.totpEnabled ? (
                      <label className="block space-y-1">
                        <span>Fresh 6-Digit TOTP Code (Step-Up MFA)</span>
                        <input
                          type="text"
                          required
                          value={bgTotp}
                          onChange={e => setBgTotp(e.target.value)}
                          placeholder="123456"
                          data-testid="break-glass-totp-input"
                          className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                        />
                      </label>
                    ) : (
                      <p
                        data-testid="break-glass-mfa-required-note"
                        className="px-3 py-2 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] text-[11px]"
                      >
                        Enroll TOTP Multi-Factor Authentication above before activating break-glass
                        elevation. Server-side break-glass requires enrolled MFA and a fresh TOTP
                        code.
                      </p>
                    )}
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={!user.totpEnabled}
                      data-testid="activate-break-glass-btn"
                      className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)] disabled:opacity-50"
                    >
                      Activate Audited Break-Glass
                    </Button>
                  </form>
                )}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'organizations' && isPlatformAdmin ? (
        <div data-testid="organizations-management-panel" className="space-y-5">
          <form
            onSubmit={handleCreateOrganization}
            data-testid="create-org-form"
            className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4" aria-hidden="true" />
                Provision Tenant Organization
              </h2>
              <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                Platform Control Plane · Strict Row-Level Isolation
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span>Organization Slug (lowercase, immutable convention)</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  pattern="[a-z0-9][a-z0-9_-]{2,63}"
                  value={newOrgSlug}
                  onChange={e => setNewOrgSlug(e.target.value)}
                  placeholder="org_maison_atelier"
                  data-testid="create-org-slug"
                  className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span>Display Name</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newOrgName}
                  onChange={e => setNewOrgName(e.target.value)}
                  placeholder="Maison Atelier"
                  data-testid="create-org-name"
                  className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="create-org-submit-btn"
              className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
            >
              Create Organization
            </Button>
          </form>

          <section className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4" aria-hidden="true" />
                Registered Organizations ({organizations.length})
              </h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadOrganizations()}
                disabled={loadingOrgs}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)]"
              >
                Refresh
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    <th className="py-2.5 px-4 text-start">Organization</th>
                    <th className="py-2.5 px-4 text-start">Status</th>
                    <th className="py-2.5 px-4 text-start">Members</th>
                    <th className="py-2.5 px-4 text-start">Quotas / SoD</th>
                    <th className="py-2.5 px-4 text-end">Lifecycle Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--patroner-border)]">
                  {organizations.map(org => (
                    <tr key={org.id} data-testid={`org-row-${org.slug}`}>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-[var(--patroner-ink)]">{org.displayName}</p>
                        <p className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                          {org.slug} · {org.id}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">{org.status}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        {org.activeMemberCount} active / {org.memberCount} total
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                        Max {org.garmentQuota ?? 5000} garments · Strict 3-person SoD
                      </td>
                      <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-1.5">
                        {org.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrganizationStatus(org, 'suspended')}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrganizationStatus(org, 'active')}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            Activate
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : !canManageUsers && !canReadAudit ? (
        <AdminStateNotice
          variant="unavailable"
          testId="user-access-unauthorized"
          title="Administrative User Directory Restricted"
          statusTag="Unauthorized (403)"
          description="Your assigned role does not hold org:members:manage or audit:org:read permissions. Use the Account & Session Security tab to manage your own MFA, password, and active sessions."
        />
      ) : (
        <div className="space-y-5">
          {/* Create User Form */}
          {canManageUsers && (
            <form
              onSubmit={handleCreateUser}
              data-testid="create-user-form"
              className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-5 space-y-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  Create Operator Account
                </h2>
                <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                  Argon2id hashed · Self-registration disabled
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span>Email</span>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={e => setNewEmail(e.target.value)}
                    placeholder="reviewer-a@patroner.local"
                    data-testid="create-user-email"
                    className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span>Display Name</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newDisplayName}
                    onChange={e => setNewDisplayName(e.target.value)}
                    placeholder="Reviewer A"
                    data-testid="create-user-name"
                    className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span>Initial Strong Password</span>
                  <input
                    type="password"
                    required
                    minLength={12}
                    value={newUserPassword}
                    onChange={e => setNewUserPassword(e.target.value)}
                    data-testid="create-user-password"
                    className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
              </div>

              <fieldset className="space-y-1.5">
                <legend className="font-medium">Canonical Roles</legend>
                <div className="flex flex-wrap gap-2">
                  {assignableRoles.map(role => {
                    const checked = newUserRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewUserRoles(prev =>
                              prev.includes(role)
                                ? prev.filter(r => r !== role)
                                : [...prev, role]
                            )
                          }
                        />
                        <span className="font-mono text-[11px]">{role}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-testid="create-user-submit-btn"
                disabled={newUserRoles.length === 0}
                className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
              >
                Create Account
              </Button>
            </form>
          )}

          {/* User Accounts Table */}
          <section className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                <Users className="w-4 h-4" aria-hidden="true" />
                User Accounts ({users.length})
              </h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadDirectoryData()}
                disabled={loadingDirectory}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)]"
              >
                Refresh
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    <th className="py-2.5 px-4 text-start">User</th>
                    <th className="py-2.5 px-4 text-start">Roles</th>
                    <th className="py-2.5 px-4 text-start">Status / MFA</th>
                    <th className="py-2.5 px-4 text-start">OIDC Mapping</th>
                    {canManageUsers && <th className="py-2.5 px-4 text-end">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--patroner-border)]">
                  {users.map(u => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-[var(--patroner-ink)]">{u.displayName}</p>
                        <p className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                          {u.email}
                        </p>
                      </td>
                      <td className="py-2.5 px-4">
                        {editingUserId === u.id ? (
                          <div className="space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              {assignableRoles.map(role => (
                                <label key={role} className="inline-flex items-center gap-1 text-[11px]">
                                  <input
                                    type="checkbox"
                                    checked={editingRoles.includes(role)}
                                    onChange={() =>
                                      setEditingRoles(prev =>
                                        prev.includes(role)
                                          ? prev.filter(r => r !== role)
                                          : [...prev, role]
                                      )
                                    }
                                  />
                                  <span className="font-mono">{role}</span>
                                </label>
                              ))}
                            </div>
                            <input
                              type="text"
                              value={editingReason}
                              onChange={e => setEditingReason(e.target.value)}
                              placeholder="Audit reason for role change…"
                              className="w-full h-7 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px]"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleSaveRoles(u.id)}
                                className="px-2 py-0.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-[11px] cursor-pointer"
                              >
                                Save Roles
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUserId(null)}
                                className="px-2 py-0.5 rounded-xs border border-[var(--patroner-border)] text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {u.roles.map(r => (
                              <span
                                key={r}
                                title={CANONICAL_ROLE_LABELS[r]}
                                className="px-1.5 py-0.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px]"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        <p>{u.status}</p>
                        <p className="text-[10px] text-[var(--patroner-ink-muted)]">
                          MFA: {u.totpEnabled ? 'enabled' : 'off'}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                        {u.oidcIdentities.length > 0
                          ? `${u.oidcIdentities.length} mapped (IdP not configured)`
                          : 'None (OIDC schema ready)'}
                      </td>
                      {canManageUsers && (
                        <td className="py-2.5 px-4 text-end whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUserId(u.id);
                              setEditingRoles([...u.roles]);
                              setEditingReason('');
                            }}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            Roles
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(u)}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            {u.status === 'active' ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRevokeTargetSessions(u)}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            Revoke Sessions
                          </button>
                          <button
                            type="button"
                            onClick={() => setOidcUserId(u.id)}
                            className="px-2 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                          >
                            OIDC
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {oidcUserId && canManageUsers && (
              <form
                onSubmit={handleLinkOidc}
                className="p-4 border-t border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex flex-wrap items-end gap-2.5 text-xs"
              >
                <label className="space-y-1">
                  <span className="font-mono text-[10px]">OIDC Provider Key</span>
                  <input
                    type="text"
                    required
                    value={oidcProvider}
                    onChange={e => setOidcProvider(e.target.value)}
                    className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)]"
                  />
                </label>
                <label className="space-y-1 flex-1 min-w-[200px]">
                  <span className="font-mono text-[10px]">External Subject (sub)</span>
                  <input
                    type="text"
                    required
                    value={oidcSubject}
                    onChange={e => setOidcSubject(e.target.value)}
                    placeholder="sub-12345"
                    className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)]"
                  />
                </label>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
                >
                  Save Schema Mapping
                </Button>
                <button
                  type="button"
                  onClick={() => setOidcUserId(null)}
                  className="h-8 px-2 text-xs text-[var(--patroner-ink-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}
          </section>

          {/* Security Audit Events */}
          {canReadAudit && (
            <section className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
                <h2 className="font-serif text-lg font-semibold">
                  Security &amp; Authorization Audit Trail ({auditEvents.length})
                </h2>
                <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                  Append-only · Secrets redacted
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--patroner-border)] text-xs">
                {auditEvents.length === 0 ? (
                  <p className="p-4 text-[var(--patroner-ink-muted)]">
                    No security audit events recorded yet.
                  </p>
                ) : (
                  auditEvents.map(ev => (
                    <div key={ev.id} className="px-5 py-2.5 flex flex-wrap items-baseline justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-mono text-[11px]">
                          <span
                            className={
                              ev.outcome === 'deny'
                                ? 'text-[var(--patroner-status-err-ink)] font-semibold'
                                : 'text-[var(--patroner-ink)] font-semibold'
                            }
                          >
                            [{ev.outcome.toUpperCase()}] {ev.eventType}
                          </span>{' '}
                          <span className="text-[var(--patroner-ink-muted)]">
                            by {ev.actorEmail ?? 'anonymous'}
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--patroner-ink)]">{ev.summary}</p>
                      </div>
                      <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                        {ev.timestamp}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
