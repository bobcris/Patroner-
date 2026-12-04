/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { AuthApiError } from '../../../services/auth/client';
import { useAuthSession } from '../../../state/AuthSessionContext';

export interface AuthScreenProps {
  readonly onReturnWorkspaces: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onReturnWorkspaces }) => {
  const { status, bootstrapRequired, identityAdapterMode, bootstrapAdmin, login } =
    useAuthSession();

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);
  const [mfaChallengeActive, setMfaChallengeActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await bootstrapAdmin({
        email: email.trim(),
        displayName: displayName.trim(),
        password
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to claim initial administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await login({
        email: email.trim(),
        password,
        ...(mfaChallengeActive && !useRecoveryMode && totpCode.trim()
          ? { totpCode: totpCode.trim() }
          : {}),
        ...(mfaChallengeActive && useRecoveryMode && recoveryCode.trim()
          ? { recoveryCode: recoveryCode.trim() }
          : {})
      });
      if (result.mfaRequired) {
        setMfaChallengeActive(true);
        setErrorMsg(null);
      }
    } catch (err) {
      if (err instanceof AuthApiError && err.mfaRequired) {
        setMfaChallengeActive(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="admin-auth-screen"
      className="flex-1 min-h-0 flex items-center justify-center p-6 bg-[var(--patroner-canvas)] text-[var(--patroner-ink)] overflow-y-auto"
    >
      <div className="w-full max-w-md border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm shadow-sm overflow-hidden text-start">
        <div className="px-6 py-5 border-b border-[var(--patroner-border)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Patroner Administration · PF-01 Identity
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              <Lock className="w-3 h-3" aria-hidden="true" />
              HttpOnly Session
            </span>
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[var(--patroner-ink)]">
            {bootstrapRequired
              ? 'Claim Initial Platform Administrator'
              : mfaChallengeActive
                ? 'Two-Factor Verification'
                : 'Sign In to Administration'}
          </h1>
          <p className="text-xs text-[var(--patroner-ink-muted)] leading-relaxed">
            {bootstrapRequired
              ? 'No administrator account exists yet. Complete this one-time claim to establish the initial Platform Administrator. Self-registration permanently locks afterward.'
              : mfaChallengeActive
                ? 'Enter the 6-digit code from your authenticator app or a single-use recovery code.'
                : 'Authenticate with your Patroner account credentials. Server-enforced RBAC governs Dataset Atelier and administrative modules.'}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {status === 'expired' && !bootstrapRequired && (
            <div
              role="status"
              data-testid="auth-expired-notice"
              className="px-3.5 py-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] text-xs"
            >
              Your previous session expired or was revoked. Sign in again to continue.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              data-testid="auth-error-alert"
              className="px-3.5 py-2.5 rounded-xs border border-[var(--patroner-status-err-border)] bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)] text-xs"
            >
              {errorMsg}
            </div>
          )}

          {bootstrapRequired ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-3.5" data-testid="bootstrap-admin-form">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--patroner-ink)]">Administrator Email</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="admin@patroner.local"
                  className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)]"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--patroner-ink)]">Display Name</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="Platform Administrator"
                  className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)]"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--patroner-ink)]">
                  Password (12+ chars, upper, lower, number)
                </span>
                <input
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter a strong passphrase"
                  className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)]"
                />
              </label>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={submitting}
                data-testid="bootstrap-submit-btn"
                icon={<ShieldCheck className="w-4 h-4" />}
                className="w-full justify-center h-9 !bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
              >
                {submitting ? 'Claiming Administrator…' : 'Claim Initial Platform Admin'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5" data-testid="login-form">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--patroner-ink)]">Email Address</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  disabled={mfaChallengeActive}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="operator@patroner.local"
                  className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)] disabled:opacity-65"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--patroner-ink)]">Password</span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  disabled={mfaChallengeActive}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs text-[var(--patroner-ink)] disabled:opacity-65"
                />
              </label>

              {mfaChallengeActive && (
                <div className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2.5">
                  {!useRecoveryMode ? (
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[var(--patroner-ink)]">
                        6-Digit Authenticator Code (TOTP)
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        autoComplete="one-time-code"
                        value={totpCode}
                        onChange={e => setTotpCode(e.target.value)}
                        placeholder="123456"
                        data-testid="login-totp-input"
                        className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] font-mono text-sm tracking-widest text-[var(--patroner-ink)]"
                      />
                    </label>
                  ) : (
                    <label className="block space-y-1 text-xs">
                      <span className="font-medium text-[var(--patroner-ink)]">
                        One-Time Recovery Code
                      </span>
                      <input
                        type="text"
                        required
                        value={recoveryCode}
                        onChange={e => setRecoveryCode(e.target.value)}
                        placeholder="ABCD-1234"
                        data-testid="login-recovery-input"
                        className="w-full h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] font-mono text-xs uppercase text-[var(--patroner-ink)]"
                      />
                    </label>
                  )}

                  <div className="flex items-center justify-between text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setUseRecoveryMode(v => !v);
                        setErrorMsg(null);
                      }}
                      className="text-[var(--patroner-ink)] underline underline-offset-2 cursor-pointer"
                    >
                      {useRecoveryMode ? 'Use authenticator code' : 'Use a recovery code'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallengeActive(false);
                        setTotpCode('');
                        setRecoveryCode('');
                        setErrorMsg(null);
                      }}
                      className="text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] cursor-pointer"
                    >
                      Change account
                    </button>
                  </div>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={submitting}
                data-testid="login-submit-btn"
                icon={<KeyRound className="w-4 h-4" />}
                className="w-full justify-center h-9 !bg-[var(--patroner-ink)] !text-[var(--patroner-surface)]"
              >
                {submitting
                  ? 'Authenticating…'
                  : mfaChallengeActive
                    ? 'Verify & Sign In'
                    : 'Sign In'}
              </Button>
            </form>
          )}

          <div className="pt-3 border-t border-[var(--patroner-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--patroner-ink-muted)]">
            <span className="font-mono truncate">Store: {identityAdapterMode}</span>
            <button
              type="button"
              onClick={onReturnWorkspaces}
              data-testid="auth-return-workspaces-btn"
              className="inline-flex items-center gap-1 text-[var(--patroner-ink)] hover:opacity-75 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Return to Workspaces
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
