/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CanonicalRole =
  | 'platform_admin'
  | 'org_admin'
  | 'dataset_admin'
  | 'reviewer_a'
  | 'reviewer_b'
  | 'adjudicator'
  | 'read_only_auditor';

export const CANONICAL_ROLE_LABELS: Readonly<Record<CanonicalRole, string>> = Object.freeze({
  platform_admin: 'Platform Administrator',
  org_admin: 'Organization Administrator',
  dataset_admin: 'Dataset Administrator',
  reviewer_a: 'Reviewer A',
  reviewer_b: 'Reviewer B',
  adjudicator: 'Adjudicator',
  read_only_auditor: 'Read-Only Auditor'
});

export interface OidcIdentitySummary {
  readonly id: string;
  readonly provider: string;
  readonly subject: string;
  readonly emailVerified: boolean;
  readonly providerConfigured: false;
  readonly status: 'schema-ready-provider-not-configured';
  readonly linkedAt: string;
  readonly linkedByUserId: string;
}

export type TenantRoleCode = Exclude<CanonicalRole, 'platform_admin'>;
export type OrganizationLifecycleStatus = 'provisioning' | 'active' | 'suspended' | 'archived';
export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'removed';

export interface OrganizationSummary {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly status: OrganizationLifecycleStatus;
  readonly strictAdjudicatorSod?: boolean;
  readonly storageQuotaBytes?: number;
  readonly garmentQuota?: number;
  readonly retentionDays?: number;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface OrganizationDirectoryItem extends OrganizationSummary {
  readonly memberCount: number;
  readonly activeMemberCount: number;
}

export interface PublicMembershipSummary {
  readonly membershipId: string;
  readonly organizationId: string;
  readonly organizationSlug: string;
  readonly organizationName: string;
  readonly organizationStatus: OrganizationLifecycleStatus;
  readonly membershipStatus: MembershipStatus;
  readonly roles: readonly TenantRoleCode[];
}

export interface AuthUserSummary {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly status: 'active' | 'disabled';
  readonly isPlatformAdmin?: boolean;
  readonly roles: readonly CanonicalRole[];
  readonly membershipStatus?: MembershipStatus | null;
  readonly totpEnabled: boolean;
  readonly recoveryCodesRemaining: number;
  readonly oidcIdentities: readonly OidcIdentitySummary[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastLoginAt: string | null;
}

export interface ActiveSessionInfo {
  readonly id: string;
  readonly activeOrganizationId?: string | null;
  readonly createdAt?: string;
  readonly lastSeenAt?: string;
  readonly expiresAt: string;
  readonly idleExpiresAt: string;
  readonly mfaVerified: boolean;
}

export interface SessionListItem {
  readonly id: string;
  readonly activeOrganizationId?: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly idleExpiresAt: string;
  readonly mfaVerified: boolean;
  readonly userAgent: string;
  readonly isCurrent: boolean;
}

export interface BreakGlassGrantInfo {
  readonly id: string;
  readonly userId: string;
  readonly organizationId: string;
  readonly ticketRef: string;
  readonly reason: string;
  readonly grantedAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export interface SecurityAuditEventItem {
  readonly id: string;
  readonly timestamp: string;
  readonly organizationId?: string | null;
  readonly actorUserId: string | null;
  readonly actorEmail: string | null;
  readonly eventType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly outcome: 'allow' | 'deny' | 'info';
  readonly ipAddress: string;
  readonly requestId: string;
  readonly summary: string;
}

export interface BootstrapStatusPayload {
  readonly ok: true;
  readonly bootstrapRequired: boolean;
  readonly devAuthBypassActive?: boolean;
  readonly embeddedPreviewMode: boolean;
  readonly identityAdapterMode: string;
  readonly controlledOrganizationSlug?: string;
  readonly oidcProviderConfigured: false;
  readonly securityPosture: {
    readonly authenticationImplemented: boolean;
    readonly serverEnforcedRbac: boolean;
    readonly tenantIsolationImplemented: boolean;
    readonly postgresRlsActive?: boolean;
    readonly productionReady: boolean;
    readonly certified: boolean;
  };
}

export interface AuthSessionPayload {
  readonly ok: true;
  readonly user: AuthUserSummary;
  readonly activeOrganization?: OrganizationSummary | null;
  readonly memberships?: readonly PublicMembershipSummary[];
  readonly permissions: readonly string[];
  readonly csrfToken?: string;
  readonly activeBreakGlass?: BreakGlassGrantInfo | null;
  readonly session: ActiveSessionInfo;
  readonly securityPosture?: {
    readonly authenticationImplemented: boolean;
    readonly serverEnforcedRbac: boolean;
    readonly tenantIsolationImplemented: boolean;
    readonly postgresRlsActive?: boolean;
    readonly oidcProviderConfigured: boolean;
    readonly identityAdapterMode: string;
  };
}

export interface MfaRequiredResponse {
  readonly ok: false;
  readonly errorCode: 'MFA_REQUIRED';
  readonly mfaRequired: true;
  readonly message: string;
}

export class AuthApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly mfaRequired: boolean;

  constructor(message: string, status: number, errorCode = 'AUTH_ERROR', mfaRequired = false) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.errorCode = errorCode;
    this.mfaRequired = mfaRequired;
  }
}

// In-memory CSRF token ONLY — NEVER persisted in localStorage or sessionStorage.
let inMemoryCsrfToken: string | null = null;
const expiredListeners = new Set<(reason: 'expired' | 'unauthenticated') => void>();

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token && token.length > 0 ? token : null;
}

export function subscribeAuthExpired(
  listener: (reason: 'expired' | 'unauthenticated') => void
): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

export function notifyAuthSessionExpired(reason: 'expired' | 'unauthenticated' = 'expired'): void {
  inMemoryCsrfToken = null;
  for (const listener of expiredListeners) {
    listener(reason);
  }
}

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function authRequest<T>(
  url: string,
  init: RequestInit & { readonly suppressExpiredBroadcast?: boolean } = {}
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {})
  };
  if (STATE_CHANGING.has(method) && inMemoryCsrfToken) {
    headers['X-Patroner-CSRF'] = inMemoryCsrfToken;
  }
  if (init.headers) {
    Object.assign(headers, init.headers);
  }

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const code =
      (payload && typeof payload.errorCode === 'string' && payload.errorCode) || 'AUTH_ERROR';
    const message =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Request failed (${res.status})`;
    if (
      res.status === 401 &&
      !init.suppressExpiredBroadcast &&
      (code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED' || code === 'ACCOUNT_DISABLED')
    ) {
      notifyAuthSessionExpired(code === 'SESSION_EXPIRED' ? 'expired' : 'unauthenticated');
    }
    throw new AuthApiError(message, res.status, code, Boolean(payload?.mfaRequired));
  }

  if (payload && typeof payload.csrfToken === 'string') {
    setCsrfToken(payload.csrfToken);
  }
  return payload as T;
}

export function fetchBootstrapStatus(signal?: AbortSignal): Promise<BootstrapStatusPayload> {
  return authRequest<BootstrapStatusPayload>('/api/v1/auth/bootstrap-status', {
    method: 'GET',
    signal,
    suppressExpiredBroadcast: true
  });
}

export function claimInitialPlatformAdmin(input: {
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
}): Promise<AuthSessionPayload> {
  return authRequest<AuthSessionPayload>('/api/v1/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify(input),
    suppressExpiredBroadcast: true
  });
}

export function loginWithPassword(input: {
  readonly email: string;
  readonly password: string;
  readonly totpCode?: string;
  readonly recoveryCode?: string;
}): Promise<AuthSessionPayload | MfaRequiredResponse> {
  return authRequest<AuthSessionPayload | MfaRequiredResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
    suppressExpiredBroadcast: true
  });
}

export function fetchCurrentSession(signal?: AbortSignal): Promise<AuthSessionPayload> {
  return authRequest<AuthSessionPayload>('/api/v1/auth/me', {
    method: 'GET',
    signal,
    suppressExpiredBroadcast: true
  });
}

export async function logoutCurrentSession(): Promise<void> {
  await authRequest<{ readonly ok: true }>('/api/v1/auth/logout', {
    method: 'POST',
    body: JSON.stringify({})
  });
  setCsrfToken(null);
}

export async function logoutAllSessions(): Promise<{ readonly ok: true; readonly revokedCount: number }> {
  const res = await authRequest<{ readonly ok: true; readonly revokedCount: number }>(
    '/api/v1/auth/logout-all',
    {
      method: 'POST',
      body: JSON.stringify({})
    }
  );
  setCsrfToken(null);
  return res;
}

export function fetchOwnSessions(): Promise<{
  readonly ok: true;
  readonly sessions: readonly SessionListItem[];
}> {
  return authRequest('/api/v1/auth/sessions', { method: 'GET' });
}

export function revokeOwnSession(sessionId: string): Promise<{ readonly ok: true }> {
  return authRequest(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE'
  });
}

export function startMfaEnrollment(): Promise<{
  readonly ok: true;
  readonly secretBase32: string;
  readonly otpauthUri: string;
}> {
  return authRequest('/api/v1/auth/mfa/enroll', {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export function confirmMfaEnrollment(totpCode: string): Promise<{
  readonly ok: true;
  readonly user: AuthUserSummary;
  readonly recoveryCodes: readonly string[];
  readonly csrfToken: string;
}> {
  return authRequest('/api/v1/auth/mfa/confirm', {
    method: 'POST',
    body: JSON.stringify({ totpCode })
  });
}

export function disableMfa(input: {
  readonly password: string;
  readonly totpCode?: string;
  readonly recoveryCode?: string;
}): Promise<{ readonly ok: true; readonly user: AuthUserSummary }> {
  return authRequest('/api/v1/auth/mfa/disable', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function changeOwnPassword(input: {
  readonly currentPassword: string;
  readonly newPassword: string;
}): Promise<{ readonly ok: true; readonly csrfToken: string }> {
  return authRequest('/api/v1/auth/password', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function switchActiveOrganization(organizationId: string): Promise<AuthSessionPayload> {
  return authRequest<AuthSessionPayload>('/api/v1/auth/active-organization', {
    method: 'POST',
    body: JSON.stringify({ organizationId })
  });
}

export function activateBreakGlass(input: {
  readonly organizationId?: string;
  readonly ticketRef: string;
  readonly reason: string;
  readonly ttlMinutes: number;
  readonly totpCode?: string;
}): Promise<{
  readonly ok: true;
  readonly grant: BreakGlassGrantInfo;
  readonly organization?: OrganizationSummary;
  readonly permissions: readonly string[];
}> {
  return authRequest('/api/v1/platform/break-glass', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function revokeBreakGlass(
  organizationId?: string
): Promise<{ readonly ok: true; readonly revokedCount: number }> {
  const qs = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
  return authRequest(`/api/v1/platform/break-glass${qs}`, { method: 'DELETE' });
}

export function fetchPlatformOrganizations(): Promise<{
  readonly ok: true;
  readonly organizations: readonly OrganizationDirectoryItem[];
}> {
  return authRequest('/api/v1/platform/orgs', { method: 'GET' });
}

export function createPlatformOrganization(input: {
  readonly slug: string;
  readonly displayName: string;
  readonly storageQuotaBytes?: number;
  readonly garmentQuota?: number;
  readonly retentionDays?: number;
}): Promise<{ readonly ok: true; readonly organization: OrganizationSummary }> {
  return authRequest('/api/v1/platform/orgs', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function updatePlatformOrganizationStatus(
  orgId: string,
  input: { readonly status: OrganizationLifecycleStatus; readonly reason: string }
): Promise<{ readonly ok: true; readonly organization: OrganizationSummary }> {
  return authRequest(`/api/v1/platform/orgs/${encodeURIComponent(orgId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(input)
  });
}

export function upsertPlatformOrgMembership(
  orgId: string,
  input: {
    readonly userId: string;
    readonly roles: readonly TenantRoleCode[];
    readonly status?: MembershipStatus;
    readonly reason?: string;
  }
): Promise<{ readonly ok: true; readonly membership: unknown }> {
  return authRequest(`/api/v1/platform/orgs/${encodeURIComponent(orgId)}/memberships`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function fetchAdminUsers(): Promise<{
  readonly ok: true;
  readonly organizationId?: string | null;
  readonly users: readonly AuthUserSummary[];
}> {
  return authRequest('/api/v1/admin/users', { method: 'GET' });
}

export function createAdminUser(input: {
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
  readonly roles: readonly CanonicalRole[];
  readonly organizationId?: string;
}): Promise<{ readonly ok: true; readonly user: AuthUserSummary }> {
  return authRequest('/api/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function updateAdminMembershipStatus(
  userId: string,
  input: { readonly status: MembershipStatus; readonly reason: string }
): Promise<{ readonly ok: true; readonly revokedSessions: number }> {
  return authRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/membership-status`, {
    method: 'PATCH',
    body: JSON.stringify(input)
  });
}

export function updateAdminUserRoles(
  userId: string,
  input: { readonly roles: readonly CanonicalRole[]; readonly reason: string }
): Promise<{
  readonly ok: true;
  readonly user: AuthUserSummary;
  readonly revokedSessions: number;
}> {
  return authRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/roles`, {
    method: 'PATCH',
    body: JSON.stringify(input)
  });
}

export function updateAdminUserStatus(
  userId: string,
  input: { readonly status: 'active' | 'disabled'; readonly reason: string }
): Promise<{
  readonly ok: true;
  readonly user: AuthUserSummary;
  readonly revokedSessions: number;
}> {
  return authRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(input)
  });
}

export function revokeAdminUserSessions(
  userId: string
): Promise<{ readonly ok: true; readonly revokedSessions: number }> {
  return authRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export function linkAdminUserOidcIdentity(
  userId: string,
  input: { readonly provider: string; readonly subject: string; readonly emailVerified: boolean }
): Promise<{ readonly ok: true; readonly user: AuthUserSummary }> {
  return authRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/oidc-identities`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function fetchSecurityAuditEvents(limit = 100): Promise<{
  readonly ok: true;
  readonly events: readonly SecurityAuditEventItem[];
}> {
  return authRequest(`/api/v1/admin/audit-events?limit=${encodeURIComponent(String(limit))}`, {
    method: 'GET'
  });
}
