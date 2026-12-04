/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AuthApiError,
  claimInitialPlatformAdmin,
  fetchBootstrapStatus,
  fetchCurrentSession,
  loginWithPassword,
  logoutAllSessions,
  logoutCurrentSession,
  setCsrfToken,
  subscribeAuthExpired,
  type ActiveSessionInfo,
  type AuthUserSummary,
  type BreakGlassGrantInfo,
  type CanonicalRole
} from '../services/auth/client';

export type AuthSessionStatus = 'loading' | 'unauthenticated' | 'expired' | 'authenticated';

export interface AuthSessionContextValue {
  readonly status: AuthSessionStatus;
  readonly bootstrapRequired: boolean;
  readonly identityAdapterMode: string;
  readonly embeddedPreviewMode: boolean;
  readonly user: AuthUserSummary | null;
  readonly permissions: readonly string[];
  readonly session: ActiveSessionInfo | null;
  readonly activeBreakGlass: BreakGlassGrantInfo | null;
  readonly hasPermission: (permission: string) => boolean;
  readonly hasRole: (role: CanonicalRole) => boolean;
  readonly refreshSession: () => Promise<void>;
  readonly bootstrapAdmin: (input: {
    readonly email: string;
    readonly displayName: string;
    readonly password: string;
  }) => Promise<void>;
  readonly login: (input: {
    readonly email: string;
    readonly password: string;
    readonly totpCode?: string;
    readonly recoveryCode?: string;
  }) => Promise<{ readonly mfaRequired: boolean; readonly message?: string }>;
  readonly logout: () => Promise<void>;
  readonly logoutAll: () => Promise<void>;
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

export const AuthSessionProvider: React.FC<{ readonly children: React.ReactNode }> = ({
  children
}) => {
  const [status, setStatus] = useState<AuthSessionStatus>('loading');
  const [bootstrapRequired, setBootstrapRequired] = useState(false);
  const [identityAdapterMode, setIdentityAdapterMode] = useState('development-local-file');
  const [embeddedPreviewMode, setEmbeddedPreviewMode] = useState(false);
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [permissions, setPermissions] = useState<readonly string[]>([]);
  const [session, setSession] = useState<ActiveSessionInfo | null>(null);
  const [activeBreakGlass, setActiveBreakGlass] = useState<BreakGlassGrantInfo | null>(null);

  const loadSessionState = useCallback(async (signal?: AbortSignal) => {
    try {
      const boot = await fetchBootstrapStatus(signal);
      if (signal?.aborted) return;
      setBootstrapRequired(boot.bootstrapRequired);
      setIdentityAdapterMode(boot.identityAdapterMode);
      setEmbeddedPreviewMode(boot.embeddedPreviewMode);

      if (boot.bootstrapRequired) {
        setUser(null);
        setPermissions([]);
        setSession(null);
        setActiveBreakGlass(null);
        setCsrfToken(null);
        setStatus('unauthenticated');
        return;
      }

      const me = await fetchCurrentSession(signal);
      if (signal?.aborted) return;
      setUser(me.user);
      setPermissions(me.permissions);
      setSession(me.session);
      setActiveBreakGlass(me.activeBreakGlass ?? null);
      setStatus('authenticated');
    } catch (err) {
      if (signal?.aborted) return;
      setUser(null);
      setPermissions([]);
      setSession(null);
      setActiveBreakGlass(null);
      setCsrfToken(null);
      if (err instanceof AuthApiError && err.errorCode === 'SESSION_EXPIRED') {
        setStatus('expired');
      } else {
        setStatus('unauthenticated');
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSessionState(controller.signal);
    return () => controller.abort();
  }, [loadSessionState]);

  useEffect(() => {
    return subscribeAuthExpired(reason => {
      setUser(null);
      setPermissions([]);
      setSession(null);
      setActiveBreakGlass(null);
      setStatus(reason === 'expired' ? 'expired' : 'unauthenticated');
    });
  }, []);

  const refreshSession = useCallback(async () => {
    await loadSessionState();
  }, [loadSessionState]);

  const bootstrapAdmin = useCallback(
    async (input: {
      readonly email: string;
      readonly displayName: string;
      readonly password: string;
    }) => {
      const res = await claimInitialPlatformAdmin(input);
      setBootstrapRequired(false);
      setUser(res.user);
      setPermissions(res.permissions);
      setSession(res.session);
      setActiveBreakGlass(null);
      setStatus('authenticated');
    },
    []
  );

  const login = useCallback(
    async (input: {
      readonly email: string;
      readonly password: string;
      readonly totpCode?: string;
      readonly recoveryCode?: string;
    }): Promise<{ readonly mfaRequired: boolean; readonly message?: string }> => {
      const res = await loginWithPassword(input);
      if (!res.ok) {
        return { mfaRequired: true, message: res.message };
      }
      setBootstrapRequired(false);
      setUser(res.user);
      setPermissions(res.permissions);
      setSession(res.session);
      setActiveBreakGlass(res.activeBreakGlass ?? null);
      setStatus('authenticated');
      return { mfaRequired: false };
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await logoutCurrentSession();
    } finally {
      setUser(null);
      setPermissions([]);
      setSession(null);
      setActiveBreakGlass(null);
      setStatus('unauthenticated');
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await logoutAllSessions();
    } finally {
      setUser(null);
      setPermissions([]);
      setSession(null);
      setActiveBreakGlass(null);
      setStatus('unauthenticated');
    }
  }, []);

  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const roleSet = useMemo(() => new Set(user?.roles ?? []), [user]);

  const hasPermission = useCallback(
    (permission: string) => permissionSet.has(permission),
    [permissionSet]
  );

  const hasRole = useCallback((role: CanonicalRole) => roleSet.has(role), [roleSet]);

  const value = useMemo<AuthSessionContextValue>(
    () => ({
      status,
      bootstrapRequired,
      identityAdapterMode,
      embeddedPreviewMode,
      user,
      permissions,
      session,
      activeBreakGlass,
      hasPermission,
      hasRole,
      refreshSession,
      bootstrapAdmin,
      login,
      logout,
      logoutAll
    }),
    [
      status,
      bootstrapRequired,
      identityAdapterMode,
      embeddedPreviewMode,
      user,
      permissions,
      session,
      activeBreakGlass,
      hasPermission,
      hasRole,
      refreshSession,
      bootstrapAdmin,
      login,
      logout,
      logoutAll
    ]
  );

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
};

export function useAuthSession(): AuthSessionContextValue {
  const ctx = useContext(AuthSessionContext);
  if (!ctx) {
    throw new Error('useAuthSession must be used within AuthSessionProvider.');
  }
  return ctx;
}
