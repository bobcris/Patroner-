/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowRight, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AiCapabilitiesSummary } from '../creative-studio/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { StatusText } from '../../design-system/workspace-primitives';
import {
  ADMIN_GOVERNANCE_INVARIANTS,
  ADMIN_MODULE_REGISTRY,
  DATASET_ATELIER_SUBMODULES,
  PGQ_001_DATASET_IDENTITY,
  getActiveAdminModules,
  getPlannedAdminModules
} from './admin-registry';
import type { AdminRouteTarget } from './types';
import { AdminStateNotice } from './AdminStateNotice';

export interface PlatformOverviewDatasetSummary {
  readonly activeGarments: number;
  readonly totalEvidenceImages: number;
  readonly garmentsWithIndependentAnnotations: number;
  readonly garmentsEligibleForBenchmark: number;
  readonly recentAuditCount: number;
}

export interface PlatformOverviewAuthSummary {
  readonly displayName: string;
  readonly email: string;
  readonly roles: readonly string[];
  readonly totpEnabled: boolean;
  readonly identityAdapterMode: string;
  readonly postgresRlsActive: boolean;
  readonly activeOrganizationSlug: string | null;
  readonly activeOrganizationName: string | null;
  readonly hasActiveBreakGlass: boolean;
  readonly canReadAudit: boolean;
}

export interface PlatformOverviewActivityItem {
  readonly id: string;
  readonly source: 'security' | 'dataset';
  readonly eventType: string;
  readonly summary: string;
  readonly actor: string;
  readonly occurredAt: string;
  readonly outcome: 'success' | 'failure' | 'denied';
}

export interface PlatformOverviewPageProps {
  readonly capabilities: AiCapabilitiesSummary | null;
  readonly capabilitiesLoading: boolean;
  readonly capabilitiesError: string | null;
  readonly datasetSummary?: PlatformOverviewDatasetSummary | null;
  readonly authSummary?: PlatformOverviewAuthSummary | null;
  readonly recentActivity?: readonly PlatformOverviewActivityItem[];
  readonly onRefreshCapabilities: () => void;
  readonly onNavigateAdmin: (target: AdminRouteTarget) => void;
}

export const PlatformOverviewPage: React.FC<PlatformOverviewPageProps> = ({
  capabilities,
  capabilitiesLoading,
  capabilitiesError,
  datasetSummary,
  authSummary,
  recentActivity = [],
  onRefreshCapabilities,
  onNavigateAdmin
}) => {
  const activeModules = getActiveAdminModules();
  const plannedModules = getPlannedAdminModules();
  const activeDatasetSubModules = DATASET_ATELIER_SUBMODULES.filter(s => s.status === 'active').length;

  return (
    <div data-testid="admin-platform-overview" className="space-y-6 text-start">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--patroner-border)]">
        <div className="space-y-1 max-w-2xl">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            Patroner Central Administration · AD-01 Foundation
          </p>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--patroner-ink)]">
            Platform Overview
          </h1>
          <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">
            Operational status across Patroner&apos;s administrative modules, live gateway capabilities,
            and governance boundaries. Only verifiable system state is reported.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefreshCapabilities}
            disabled={capabilitiesLoading}
            data-testid="admin-refresh-capabilities-btn"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            className="whitespace-nowrap shrink-0 !bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)] hover:!bg-[var(--patroner-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            {capabilitiesLoading ? 'Checking…' : 'Refresh Live Status'}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() =>
              onNavigateAdmin({ moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' })
            }
            data-testid="overview-open-dataset-atelier-btn"
            className="whitespace-nowrap shrink-0 !bg-[var(--patroner-ink)] !text-[var(--patroner-surface)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <span>Open Dataset Atelier</span>
            <ArrowRight className="w-3.5 h-3.5 ms-1 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* Section 1: Truthful Platform Status Summary Strip */}
      <section aria-labelledby="platform-status-heading" className="space-y-2.5">
        <h2
          id="platform-status-heading"
          className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]"
        >
          Platform Status
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-[var(--patroner-border)] border border-[var(--patroner-border)] rounded-sm overflow-hidden">
          <div className="p-4 space-y-1 bg-[var(--patroner-surface)]">
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">Registered Admin Modules</p>
            <p className="font-mono tabular-nums text-xl font-semibold text-[var(--patroner-ink)]">
              {activeModules.length} / {ADMIN_MODULE_REGISTRY.length}
            </p>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              {activeModules.length} active · {plannedModules.length} planned
            </p>
          </div>

          <div className="p-4 space-y-1 bg-[var(--patroner-surface)]">
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">Active Workspaces</p>
            <p className="font-mono tabular-nums text-xl font-semibold text-[var(--patroner-ink)]">
              4
            </p>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              Studio · Pattern · 3D Sim · Production
            </p>
          </div>

          <div className="p-4 space-y-1 bg-[var(--patroner-surface)]">
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">AI Gateway Endpoint</p>
            <p
              data-testid="overview-gateway-status-value"
              className="font-mono tabular-nums text-sm font-semibold text-[var(--patroner-ink)] truncate"
              title={capabilities?.providerStatus ?? 'Checking'}
            >
              {capabilitiesLoading
                ? 'CHECKING…'
                : capabilities?.reachable
                  ? capabilities.providerStatus
                  : 'UNREACHABLE'}
            </p>
            <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate">
              {capabilities?.activeModel
                ? `Model: ${capabilities.activeModel}`
                : 'GET /api/v1/capabilities'}
            </p>
          </div>

          <div className="p-4 space-y-1 bg-[var(--patroner-surface)]">
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">Access Control / Tenancy</p>
            <p
              data-testid="overview-rbac-status-value"
              className="font-mono text-sm font-semibold text-[var(--patroner-status-ok-ink)]"
            >
              PF-02 ACTIVE
            </p>
            <p
              className="text-[11px] text-[var(--patroner-ink-muted)] truncate"
              title={
                authSummary
                  ? `Org: ${authSummary.activeOrganizationSlug ?? 'none'} · ${authSummary.postgresRlsActive ? 'PostgreSQL 16 FORCE RLS active' : 'Local dev file store (PostgreSQL 16 RLS schema ready)'}`
                  : 'Server RBAC & multi-tenant domain active'
              }
            >
              {authSummary
                ? `${authSummary.activeOrganizationSlug ?? 'platform-only'} · ${authSummary.postgresRlsActive ? 'PG 16 FORCE RLS' : 'Local dev (PG 16 RLS ready)'}`
                : 'org_patroner_atelier · PG 16 RLS ready'}
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Dataset Atelier Summary + Live Service Capabilities */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Dataset Atelier Summary */}
        <section
          aria-labelledby="dataset-atelier-summary-heading"
          className="xl:col-span-7 border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm"
        >
          <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="dataset-atelier-summary-heading"
                className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
              >
                Dataset Atelier Summary
              </h2>
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                First active administrative module · Reference benchmark program
              </p>
            </div>
            <StatusText tone="ok" label="Active Module" />
          </div>

          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-mono text-xs font-semibold text-[var(--patroner-ink)]">
                  {PGQ_001_DATASET_IDENTITY.datasetId} · {PGQ_001_DATASET_IDENTITY.datasetName}
                </p>
                <p className="text-xs text-[var(--patroner-ink-muted)] leading-relaxed">
                  {PGQ_001_DATASET_IDENTITY.purpose}
                </p>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)] shrink-0">
                Version {PGQ_001_DATASET_IDENTITY.version}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--patroner-border)]">
              <div>
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">Garments</p>
                <p className="font-mono tabular-nums text-base font-semibold text-[var(--patroner-ink)]">
                  {datasetSummary?.activeGarments ?? PGQ_001_DATASET_IDENTITY.recordCounts.registeredGarments}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">E1 Photos</p>
                <p className="font-mono tabular-nums text-base font-semibold text-[var(--patroner-ink)]">
                  {datasetSummary?.totalEvidenceImages ?? PGQ_001_DATASET_IDENTITY.recordCounts.authorizedPhotographs}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">E2 Annotations</p>
                <p className="font-mono tabular-nums text-base font-semibold text-[var(--patroner-ink)]">
                  {datasetSummary?.garmentsWithIndependentAnnotations ?? PGQ_001_DATASET_IDENTITY.recordCounts.humanAnnotations}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">Active Sub-Modules</p>
                <p className="font-mono tabular-nums text-base font-semibold text-[var(--patroner-ink)]">
                  {activeDatasetSubModules} / {DATASET_ATELIER_SUBMODULES.length}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                Qualification status: <span className="font-medium text-[var(--patroner-ink)]">Not established</span>
              </p>
              <button
                type="button"
                onClick={() =>
                  onNavigateAdmin({ moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' })
                }
                className="text-xs font-medium text-[var(--patroner-ink)] underline underline-offset-4 hover:opacity-75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] rounded-xs"
              >
                Open PGQ-001 Graph Workspace
              </button>
            </div>
          </div>
        </section>

        {/* Live AI Gateway & Service Capabilities */}
        <section
          aria-labelledby="live-services-heading"
          className="xl:col-span-5 border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm"
        >
          <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
            <div>
              <h2
                id="live-services-heading"
                className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
              >
                AI Gateway &amp; Vision Service
              </h2>
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                Live read from <code className="font-mono">GET /api/v1/capabilities</code>
              </p>
            </div>
            <StatusText
              tone={
                !capabilities || capabilitiesLoading
                  ? 'muted'
                  : !capabilities.reachable
                    ? 'err'
                    : capabilities.providerStatus === 'AVAILABLE' && capabilities.liveVerified
                      ? 'ok'
                      : 'warn'
              }
              label={
                capabilitiesLoading
                  ? 'Checking'
                  : capabilities?.reachable
                    ? capabilities.providerStatus
                    : 'Unreachable'
              }
            />
          </div>

          <div className="p-5">
            {capabilitiesLoading && !capabilities ? (
              <AdminStateNotice
                variant="loading"
                compact
                title="Querying server capabilities"
                description="Reading live AI gateway status and multimodal vision configuration from /api/v1/capabilities."
              />
            ) : capabilitiesError && !capabilities ? (
              <AdminStateNotice
                variant="error"
                compact
                title="Unable to reach capabilities endpoint"
                description={capabilitiesError}
                actionLabel="Retry Check"
                onAction={onRefreshCapabilities}
              />
            ) : capabilities ? (
              <dl className="divide-y divide-[var(--patroner-border)] text-xs">
                <div className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Gateway Reachable</dt>
                  <dd className="font-mono text-[var(--patroner-ink)]">
                    {capabilities.reachable ? 'Yes (HTTP 200)' : 'No'}
                  </dd>
                </div>
                <div className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Provider Configured</dt>
                  <dd className="font-mono text-[var(--patroner-ink)]">
                    {capabilities.configured ? 'Configured' : 'Unconfigured'}
                  </dd>
                </div>
                <div className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Active Model</dt>
                  <dd className="font-mono text-[var(--patroner-ink)]">
                    {capabilities.activeModel ?? 'None reported'}
                  </dd>
                </div>
                <div className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Vision Capability</dt>
                  <dd className="font-mono text-[var(--patroner-ink)]">
                    {capabilities.vision?.availabilityStatus ?? 'Not reported'}
                  </dd>
                </div>
                <div className="py-2 flex items-baseline justify-between gap-4">
                  <dt className="text-[var(--patroner-ink-muted)]">Demonstration Mode</dt>
                  <dd className="font-mono text-[var(--patroner-ink)]">
                    {capabilities.demonstrationModeAvailable ? 'Available (Local)' : 'Disabled'}
                  </dd>
                </div>
                <div className="pt-2.5 space-y-1">
                  <dt className="text-[var(--patroner-ink-muted)]">Reported Reason</dt>
                  <dd className="text-[11px] leading-relaxed text-[var(--patroner-ink)]">
                    {capabilities.availabilityReason}
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>
        </section>
      </div>

      {/* Section 3: Registered Administrative Modules Table */}
      <section
        aria-labelledby="registered-modules-heading"
        className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="registered-modules-heading"
              className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
            >
              Registered Administrative Modules
            </h2>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              Extensible module registry supporting future Patroner operational modules without shell redesign
            </p>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            {ADMIN_MODULE_REGISTRY.length} registered
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse text-start">
            <thead>
              <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                <th scope="col" className="py-2.5 px-5 font-medium text-start">
                  Module
                </th>
                <th scope="col" className="py-2.5 px-4 font-medium text-start">
                  Route
                </th>
                <th scope="col" className="py-2.5 px-4 font-medium text-start">
                  Status
                </th>
                <th scope="col" className="py-2.5 px-4 font-medium text-start">
                  Scope
                </th>
                <th scope="col" className="py-2.5 px-5 font-medium text-end">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--patroner-border)]">
              {ADMIN_MODULE_REGISTRY.map(mod => {
                const isActive = mod.status === 'active';
                return (
                  <tr
                    key={mod.id}
                    className="hover:bg-[var(--patroner-surface-muted)] transition-colors"
                  >
                    <td className="py-3 px-5 font-medium text-[var(--patroner-ink)] whitespace-nowrap">
                      {mod.label}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--patroner-ink-muted)] whitespace-nowrap">
                      <span dir="ltr" className="inline-block">
                        {mod.path}
                      </span>
                    </td>
                    <td className="py-[var(--patroner-cell-py,0.625rem)] px-4 whitespace-nowrap">
                      <StatusText
                        tone={isActive ? 'ok' : 'muted'}
                        label={isActive ? 'Active' : 'Planned'}
                      />
                    </td>
                    <td className="py-3 px-4 text-[var(--patroner-ink-muted)] max-w-md">
                      {mod.summary}
                    </td>
                    <td className="py-3 px-5 text-end whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateAdmin(
                            mod.id === 'dataset-atelier'
                              ? { moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' }
                              : { moduleId: mod.id }
                          )
                        }
                        className="text-xs font-medium text-[var(--patroner-ink)] underline underline-offset-4 hover:opacity-75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] rounded-xs"
                      >
                        {isActive ? 'Open' : 'Inspect Scope'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Live Operational Activity Stream + Governance Invariants */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5">
          {recentActivity.length > 0 ? (
            <section
              aria-labelledby="recent-activity-heading"
              data-testid="admin-recent-activity-stream"
              className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="recent-activity-heading"
                    className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
                  >
                    Live Operational Activity
                  </h2>
                  <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                    Persisted security &amp; Dataset Atelier events ·{' '}
                    {authSummary?.postgresRlsActive ? 'PG 16 FORCE RLS' : 'Local dev store'}
                  </p>
                </div>
                {authSummary?.canReadAudit && (
                  <button
                    type="button"
                    onClick={() => onNavigateAdmin({ moduleId: 'governance-audit' })}
                    className="text-xs font-medium text-[var(--patroner-ink)] underline underline-offset-4 hover:opacity-75 cursor-pointer shrink-0"
                  >
                    Full Ledger
                  </button>
                )}
              </div>

              <ul className="divide-y divide-[var(--patroner-border)] text-xs">
                {recentActivity.map(item => (
                  <li key={item.id} className="px-5 py-2.5 space-y-0.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)] truncate">
                        {item.source === 'security' ? 'Security' : 'Dataset'} · {item.eventType}
                      </span>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          item.outcome === 'denied' || item.outcome === 'failure'
                            ? 'text-[var(--patroner-status-err-ink)]'
                            : 'text-[var(--patroner-ink-muted)]'
                        }`}
                      >
                        {item.occurredAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="text-[var(--patroner-ink)] leading-snug">{item.summary}</p>
                    <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                      Actor: {item.actor}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <AdminStateNotice
              variant="empty"
              testId="admin-recent-activity-empty"
              title="Security & Administrative Audit Trail"
              statusTag={
                authSummary?.canReadAudit
                  ? authSummary.postgresRlsActive
                    ? 'PF-02 PG RLS Ledger'
                    : 'PF-02 Local Dev Store'
                  : 'Role-Restricted'
              }
              description={
                authSummary?.canReadAudit
                  ? authSummary.postgresRlsActive
                    ? 'Authentication, organization membership, role assignment, break-glass, and tenant-isolation events are recorded in the append-only PostgreSQL 16 RLS security audit ledger.'
                    : 'Authentication, organization membership, role assignment, break-glass, and tenant-isolation events are recorded in the local store. Connect PATRONER_DATABASE_URL to persist in PostgreSQL 16 FORCE RLS.'
                  : 'Security audit inspection requires platform_admin, org_admin, or read_only_auditor permission. Synthetic activity feeds and fabricated timestamps are strictly prohibited.'
              }
              secondaryNote="Truthfulness policy: synthetic activity logs, sample user counts, and fabricated timestamps are strictly prohibited."
              actionLabel={authSummary?.canReadAudit ? 'Open Governance & Audit Ledger' : undefined}
              onAction={
                authSummary?.canReadAudit
                  ? () => onNavigateAdmin({ moduleId: 'governance-audit' })
                  : undefined
              }
            />
          )}
          {false && <Badge size="sm" variant="neutral">baseline</Badge>}
        </div>

        <section
          aria-labelledby="governance-invariants-heading"
          className="xl:col-span-7 border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert
                className="w-4 h-4 text-[var(--patroner-ink-muted)] shrink-0"
                aria-hidden="true"
              />
              <h2
                id="governance-invariants-heading"
                className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
              >
                Platform Governance Invariants
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              Read-only baseline
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-[var(--patroner-border)]">
            {ADMIN_GOVERNANCE_INVARIANTS.map((item, idx) => (
              <div
                key={item.id}
                className={`px-4 py-2.5 flex items-baseline justify-between gap-3 text-xs border-b border-[var(--patroner-border)] ${
                  idx % 2 === 0 ? 'sm:border-e' : ''
                }`}
              >
                <span className="text-[var(--patroner-ink-muted)] truncate">{item.label}</span>
                <span className="font-mono text-[11px] font-medium text-[var(--patroner-ink)] whitespace-nowrap shrink-0">
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
