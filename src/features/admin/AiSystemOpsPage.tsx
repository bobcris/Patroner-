/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type { AiCapabilitiesSummary } from '../creative-studio/types';
import { Button } from '../../components/ui/Button';
import {
  fetchSystemOpsSnapshot,
  type SystemOpsSnapshot
} from '../../services/admin/ops-client';
import {
  MetricStrip,
  StatusText,
  SurfacePanel,
  WorkspaceHeader
} from '../../design-system/workspace-primitives';
import { AdminStateNotice } from './AdminStateNotice';

export interface AiSystemOpsPageProps {
  readonly capabilities: AiCapabilitiesSummary | null;
  readonly capabilitiesLoading: boolean;
  readonly capabilitiesError: string | null;
  readonly onRefreshCapabilities: (probe?: boolean) => void;
}

function formatBytesMiB(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;
  }
  return `${Math.round(bytes / 1024)} KiB`;
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
}

export const AiSystemOpsPage: React.FC<AiSystemOpsPageProps> = ({
  capabilities,
  capabilitiesLoading,
  capabilitiesError,
  onRefreshCapabilities
}) => {
  const [ops, setOps] = useState<SystemOpsSnapshot | null>(null);
  const [opsLoading, setOpsLoading] = useState(true);
  const [opsError, setOpsError] = useState<string | null>(null);

  const loadOps = useCallback(async (signal?: AbortSignal) => {
    setOpsLoading(true);
    setOpsError(null);
    try {
      const snapshot = await fetchSystemOpsSnapshot(signal);
      if (!signal?.aborted) {
        setOps(snapshot);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setOpsError(err instanceof Error ? err.message : 'Unable to read runtime system posture.');
      }
    } finally {
      if (!signal?.aborted) {
        setOpsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadOps(controller.signal);
    return () => controller.abort();
  }, [loadOps]);

  const handleRefreshAll = () => {
    onRefreshCapabilities(false);
    void loadOps();
  };

  return (
    <div data-testid="admin-ai-system-ops-page" className="space-y-6 text-start">
      <WorkspaceHeader
        eyebrow="Administration · AI & System Operations"
        title="AI & System Operations"
        description="Live read-only diagnostics for Patroner's server-side Gemini gateway, M04a multimodal vision pathway, persistence runtime, and request guardrails. Credentials and secrets are never exposed."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              disabled={capabilitiesLoading || opsLoading}
              data-testid="sysops-refresh-btn"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)] hover:!bg-[var(--patroner-surface-muted)]"
            >
              {capabilitiesLoading || opsLoading ? 'Refreshing…' : 'Refresh Diagnostics'}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => onRefreshCapabilities(true)}
              disabled={capabilitiesLoading}
              data-testid="sysops-live-probe-btn"
              icon={<Activity className="w-3.5 h-3.5" />}
              className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)] hover:opacity-90"
            >
              Run Gateway Probe
            </Button>
          </>
        }
      />

      <MetricStrip
        ariaLabel="System Operations Summary"
        items={[
          {
            id: 'gateway',
            label: 'AI Gateway Status',
            value: capabilitiesLoading
              ? 'CHECKING…'
              : capabilities?.reachable
                ? capabilities.providerStatus
                : 'UNREACHABLE',
            detail: capabilities?.activeModel
              ? `Model: ${capabilities.activeModel}`
              : 'GET /api/v1/capabilities',
            tone:
              capabilities?.reachable && capabilities.providerStatus === 'AVAILABLE'
                ? 'ok'
                : capabilities?.reachable
                  ? 'warn'
                  : 'err',
            testId: 'sysops-gateway-status'
          },
          {
            id: 'vision',
            label: 'M04a Multimodal Vision',
            value: capabilities?.vision?.availabilityStatus ?? 'NOT REPORTED',
            detail: capabilities?.vision?.verifiedByVisionOperation
              ? 'Verified by live vision operation'
              : 'Unverified until live image call succeeds',
            tone: capabilities?.vision?.verifiedByVisionOperation ? 'ok' : 'warn'
          },
          {
            id: 'persistence',
            label: 'Database & RLS Mode',
            value: ops
              ? ops.persistence.postgresRlsActive
                ? 'PG FORCE RLS'
                : ops.persistence.identityAdapterMode.toUpperCase()
              : opsLoading
                ? 'LOADING…'
                : 'UNAVAILABLE',
            detail: ops
              ? `Dataset store: ${ops.persistence.datasetPersistenceMode}`
              : 'GET /api/v1/admin/system-ops',
            tone: ops?.persistence.postgresRlsActive ? 'ok' : 'warn'
          },
          {
            id: 'runtime',
            label: 'Runtime Process',
            value: ops ? `${ops.runtime.nodeVersion}` : '—',
            detail: ops
              ? `${ops.runtime.mode} · uptime ${formatUptime(ops.runtime.uptimeSeconds)}`
              : 'Server process metadata'
          }
        ]}
      />

      {opsError && (
        <AdminStateNotice
          variant="error"
          compact
          title="Unable to query /api/v1/admin/system-ops"
          description={opsError}
          actionLabel="Retry"
          onAction={() => void loadOps()}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <SurfacePanel
          className="xl:col-span-6"
          headingId="sysops-gateway-heading"
          title="AI Gateway & M04a Vision Contract"
          subtitle="Server-side proxy boundaries — all AI outputs remain non-authoritative proposals"
          headerRight={
            <StatusText
              tone={
                capabilities?.reachable && capabilities.configured
                  ? 'ok'
                  : capabilities?.reachable
                    ? 'warn'
                    : 'err'
              }
              label={capabilities?.configured ? 'Server Key Configured' : 'Unconfigured / Demo'}
            />
          }
        >
          {capabilitiesError && !capabilities ? (
            <AdminStateNotice
              variant="error"
              compact
              title="Capabilities probe failed"
              description={capabilitiesError}
              actionLabel="Retry"
              onAction={() => onRefreshCapabilities(false)}
            />
          ) : capabilities ? (
            <dl className="divide-y divide-[var(--patroner-border)] text-xs">
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Provider SDK</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">google-gemini (@google/genai)</dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Active Text Model</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {capabilities.activeModel ?? 'None reported'}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Active Vision Model</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {capabilities.vision?.activeModel ?? 'None reported'}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Live Text Probe Verified</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {capabilities.liveVerified ? 'true' : 'false'}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">M04a Vision Endpoint</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {capabilities.vision?.endpointImplemented ? 'POST /api/v1/ai/vision' : 'Unavailable'}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Local Demonstration Fallback</dt>
                <dd className="font-mono text-[var(--patroner-ink)]">
                  {capabilities.demonstrationModeAvailable ? 'Available' : 'Disabled'}
                </dd>
              </div>
              <div className="pt-2.5 space-y-1">
                <dt className="text-[var(--patroner-ink-muted)]">Provider Availability Note</dt>
                <dd className="text-[11px] leading-relaxed text-[var(--patroner-ink)]">
                  {capabilities.availabilityReason}
                </dd>
              </div>
            </dl>
          ) : (
            <AdminStateNotice
              variant="loading"
              compact
              title="Loading AI gateway posture"
              description="Querying /api/v1/capabilities…"
            />
          )}
        </SurfacePanel>

        <SurfacePanel
          className="xl:col-span-6"
          headingId="sysops-guardrails-heading"
          title="Upload Guardrails & Rate Limits"
          subtitle="Enforced request bounds across AI gateway, E1 photography, and E3 pattern archive"
          headerRight={
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              <Server className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Server-Enforced</span>
            </span>
          }
        >
          {ops ? (
            <dl className="divide-y divide-[var(--patroner-border)] text-xs">
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">E1 Image Intake Cap</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {formatBytesMiB(ops.uploadGuardrails.e1ImageMaxBytes)} · max{' '}
                  {ops.uploadGuardrails.visionMaxWidthPx}×{ops.uploadGuardrails.visionMaxHeightPx}px
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">E3 Technical Pattern Cap</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {formatBytesMiB(ops.uploadGuardrails.e3PatternMaxBytes)} (attachment-only CAD/SVG/PDF)
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">AI Text JSON Cap</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {formatBytesMiB(ops.uploadGuardrails.aiTextMaxRequestBytes)}
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">AI Gateway Rate Limit</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.rateLimiting.aiGatewayMaxRequests} req / {ops.rateLimiting.aiGatewayWindowSeconds}s
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Login Brute-Force Lockout</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.rateLimiting.loginLockoutMaxFailures} failures →{' '}
                  {ops.rateLimiting.loginLockoutDurationMinutes}m lock
                </dd>
              </div>
              <div className="py-2 flex items-baseline justify-between gap-4">
                <dt className="text-[var(--patroner-ink-muted)]">Break-Glass Max TTL</dt>
                <dd className="font-mono tabular-nums text-[var(--patroner-ink)]">
                  {ops.rateLimiting.maxBreakGlassTtlMinutes} minutes
                </dd>
              </div>
              <div className="pt-2.5 space-y-1">
                <dt className="text-[var(--patroner-ink-muted)]">Malware Scanning Posture (OD-06)</dt>
                <dd className="text-[11px] leading-relaxed text-[var(--patroner-status-warn-ink)]">
                  {ops.persistence.malwareScanningNote}
                </dd>
              </div>
            </dl>
          ) : (
            <AdminStateNotice
              variant="loading"
              compact
              title="Loading runtime guardrails"
              description="Querying authenticated /api/v1/admin/system-ops snapshot…"
            />
          )}
        </SurfacePanel>
      </div>

      {/* Security & Runtime Controls Matrix */}
      <SurfacePanel
        headingId="sysops-controls-heading"
        title="Active Security & Operational Controls"
        subtitle="Verifiable server enforcement status reported directly by the running Patroner service"
        noPadding
        headerRight={
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--patroner-ink-muted)]">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{ops ? `Captured ${new Date(ops.capturedAt).toLocaleTimeString()}` : 'Live'}</span>
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse text-start">
            <thead>
              <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                <th scope="col" className="py-2.5 px-5 font-medium text-start">
                  Control
                </th>
                <th scope="col" className="py-2.5 px-4 font-medium text-start">
                  Status
                </th>
                <th scope="col" className="py-2.5 px-5 font-medium text-start">
                  Operational Detail
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--patroner-border)]">
              {(ops?.securityControls ?? []).map(ctrl => (
                <tr key={ctrl.id} className="hover:bg-[var(--patroner-surface-muted)] transition-colors">
                  <td className="py-[var(--patroner-cell-py,0.625rem)] px-5 font-medium text-[var(--patroner-ink)] whitespace-nowrap">
                    {ctrl.control}
                  </td>
                  <td className="py-[var(--patroner-cell-py,0.625rem)] px-4 whitespace-nowrap">
                    <StatusText
                      tone={ctrl.status === 'enforced' ? 'ok' : 'warn'}
                      label={ctrl.status === 'enforced' ? 'Enforced' : 'Deferred'}
                    />
                  </td>
                  <td className="py-[var(--patroner-cell-py,0.625rem)] px-5 text-[var(--patroner-ink-muted)]">
                    {ctrl.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfacePanel>
    </div>
  );
};
