/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Monitor, Moon, RefreshCw, SlidersHorizontal, Sun } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import {
  fetchSystemOpsSnapshot,
  type SystemOpsSnapshot
} from '../../services/admin/ops-client';
import { useAuthSession } from '../../state/AuthSessionContext';
import { useWorkspacePreferences } from '../../design-system/workspace-preferences';
import {
  MetricStrip,
  StatusText,
  SurfacePanel,
  WorkspaceHeader
} from '../../design-system/workspace-primitives';
import { AdminStateNotice } from './AdminStateNotice';

function formatGiB(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
}

export const PlatformConfigPage: React.FC = () => {
  const { activeOrganization, postgresRlsActive } = useAuthSession();
  const { theme, density, setTheme, setDensity } = useWorkspacePreferences();
  const [ops, setOps] = useState<SystemOpsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSystemOpsSnapshot(signal);
      if (!signal?.aborted) {
        setOps(data);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Unable to load runtime configuration.');
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadConfig(controller.signal);
    return () => controller.abort();
  }, [loadConfig]);

  const orgConfig = ops?.activeOrganization;

  return (
    <div data-testid="admin-platform-config-page" className="space-y-6 text-start">
      <WorkspaceHeader
        eyebrow="Administration · Platform Configuration"
        title="Platform & Workspace Configuration"
        description="Read-only inspection of tenant quotas, authentication session lifetimes, security policies, and live Patroner workspace display preferences."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadConfig()}
            disabled={loading}
            data-testid="config-refresh-btn"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)] hover:!bg-[var(--patroner-surface-muted)]"
          >
            {loading ? 'Refreshing…' : 'Refresh Policy Snapshot'}
          </Button>
        }
      />

      <MetricStrip
        ariaLabel="Platform Policy Overview"
        items={[
          {
            id: 'org',
            label: 'Active Organization',
            value: activeOrganization?.slug ?? 'platform-only',
            detail: activeOrganization?.displayName ?? 'No tenant selected'
          },
          {
            id: 'garment-quota',
            label: 'Garment Quota',
            value: orgConfig ? orgConfig.garmentQuota.toLocaleString() : '—',
            detail: orgConfig
              ? `Storage cap: ${formatGiB(orgConfig.storageQuotaBytes)}`
              : 'Tenant quota ceiling'
          },
          {
            id: 'retention',
            label: 'Audit & Record Retention',
            value: orgConfig ? `${orgConfig.retentionDays} days` : '—',
            detail: 'Organization retention policy'
          },
          {
            id: 'sod',
            label: 'OD-04 Adjudicator SoD',
            value: orgConfig?.strictAdjudicatorSod === false ? 'RELAXED' : 'STRICT 3-PERSON',
            detail: 'Distinct Reviewer A, Reviewer B & Adjudicator',
            tone: orgConfig?.strictAdjudicatorSod === false ? 'warn' : 'ok'
          }
        ]}
      />

      {error && (
        <AdminStateNotice
          variant="error"
          compact
          title="Unable to fetch platform configuration snapshot"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadConfig()}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Live Operator Workspace Preferences */}
        <SurfacePanel
          className="xl:col-span-5"
          headingId="config-workspace-prefs-heading"
          title="Workspace Display Preferences"
          subtitle="Persisted locally for your browser — applies immediately across Administration & Dataset Atelier"
          headerRight={
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Atelier Precision</span>
            </span>
          }
        >
          <div className="space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--patroner-ink)]">Surface Theme</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="config-theme-light-btn"
                  aria-pressed={theme === 'atelier-light'}
                  onClick={() => setTheme('atelier-light')}
                  className={`px-3 py-2.5 rounded-xs border text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    theme === 'atelier-light'
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                      : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Atelier Light</span>
                </button>
                <button
                  type="button"
                  data-testid="config-theme-dark-btn"
                  aria-pressed={theme === 'studio-dark'}
                  onClick={() => setTheme('studio-dark')}
                  className={`px-3 py-2.5 rounded-xs border text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    theme === 'studio-dark'
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                      : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Studio Dark</span>
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--patroner-border)]">
              <p className="text-xs font-medium text-[var(--patroner-ink)]">Table & Panel Density</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="config-density-comfortable-btn"
                  aria-pressed={density === 'comfortable'}
                  onClick={() => setDensity('comfortable')}
                  className={`px-3 py-2.5 rounded-xs border text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    density === 'comfortable'
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                      : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)]'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Comfortable</span>
                </button>
                <button
                  type="button"
                  data-testid="config-density-compact-btn"
                  aria-pressed={density === 'compact'}
                  onClick={() => setDensity('compact')}
                  className={`px-3 py-2.5 rounded-xs border text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    density === 'compact'
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                      : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Compact</span>
                </button>
              </div>
              <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
                Compact density tightens table cell height and panel padding for high-volume garment
                curation and audit review sessions.
              </p>
            </div>
          </div>
        </SurfacePanel>

        {/* Server Session, Security & Tenant Configuration */}
        <SurfacePanel
          className="xl:col-span-7"
          headingId="config-session-policy-heading"
          title="Server Authentication & Session Policy"
          subtitle="Read-only environment policy enforced by server.ts — edit via server environment configuration only"
          headerRight={
            <StatusText
              tone={postgresRlsActive ? 'ok' : 'warn'}
              label={postgresRlsActive ? 'PostgreSQL FORCE RLS' : 'Local Dev File Mode'}
            />
          }
        >
          {ops ? (
            <dl className="divide-y divide-[var(--patroner-border)] text-xs">
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Password Hashing</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.passwordHashing}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">MFA Standard</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.mfaProtocol}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Idle Session Timeout</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.idleTimeoutMinutes} minutes
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Standard Absolute Session TTL</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.absoluteLifetimeHours} hours
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Platform Admin Absolute TTL</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.platformAdminLifetimeHours} hours
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">CSRF Header Contract</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.csrfHeader}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Embedded Preview Cookie Mode</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {ops.sessionPolicy.embeddedPreviewMode ? 'Partitioned SameSite=None' : 'SameSite=Lax'}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">External OIDC Provider</dt>
                <dd className="font-mono text-[var(--patroner-ink-muted)]">
                  Schema-ready (not configured)
                </dd>
              </div>
            </dl>
          ) : (
            <AdminStateNotice
              variant="loading"
              compact
              title="Loading session policy"
              description="Fetching live policy parameters from /api/v1/admin/system-ops…"
            />
          )}
        </SurfacePanel>
      </div>
    </div>
  );
};
