/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Cpu,
  Database,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  Users
} from 'lucide-react';
import type { AiCapabilitiesSummary } from '../creative-studio/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ATELIER_MEDIA } from '../../design-system/atelier-media';
import { RadialArcGauge } from '../../design-system/atelier-visuals';
import { StatusText } from '../../design-system/workspace-primitives';
import {
  ADMIN_GOVERNANCE_INVARIANTS,
  ADMIN_MODULE_REGISTRY,
  DATASET_ATELIER_SUBMODULES,
  PGQ_001_DATASET_IDENTITY
} from './admin-registry';
import type { AdminModuleId, AdminRouteTarget } from './types';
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

function renderModuleVisualIcon(moduleId: AdminModuleId): React.ReactNode {
  switch (moduleId) {
    case 'platform-overview':
      return <LayoutDashboard className="w-5 h-5" aria-hidden="true" />;
    case 'dataset-atelier':
      return <Database className="w-5 h-5" aria-hidden="true" />;
    case 'user-access':
      return <Users className="w-5 h-5" aria-hidden="true" />;
    case 'ai-system-ops':
      return <Server className="w-5 h-5" aria-hidden="true" />;
    case 'governance-audit':
      return <ShieldCheck className="w-5 h-5" aria-hidden="true" />;
    case 'platform-config':
      return <Settings className="w-5 h-5" aria-hidden="true" />;
  }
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
  const [heroImgFailed, setHeroImgFailed] = React.useState(false);

  const activeGarments =
    datasetSummary?.activeGarments ?? PGQ_001_DATASET_IDENTITY.recordCounts.registeredGarments;
  const totalPhotos =
    datasetSummary?.totalEvidenceImages ??
    PGQ_001_DATASET_IDENTITY.recordCounts.authorizedPhotographs;
  const lockedE2 =
    datasetSummary?.garmentsWithIndependentAnnotations ??
    PGQ_001_DATASET_IDENTITY.recordCounts.humanAnnotations;
  const eligible = datasetSummary?.garmentsEligibleForBenchmark ?? 0;
  const activeDatasetSubModules = DATASET_ATELIER_SUBMODULES.filter(
    s => s.status === 'active'
  ).length;

  const gatewayTone: 'ok' | 'warn' | 'err' | 'muted' =
    !capabilities || capabilitiesLoading
      ? 'muted'
      : !capabilities.reachable
        ? 'err'
        : capabilities.providerStatus === 'AVAILABLE' && capabilities.liveVerified
          ? 'ok'
          : 'warn';

  const gatewayLabel = capabilitiesLoading
    ? 'CHECKING…'
    : capabilities?.reachable
      ? capabilities.providerStatus
      : 'UNREACHABLE';

  return (
    <div data-testid="admin-platform-overview" className="space-y-6 text-start">
      {/* 1. Couture Atelier Hero Visual Canvas */}
      <section className="relative rounded-sm border border-[var(--patroner-border)] overflow-hidden bg-[var(--patroner-chrome-bg)] text-white min-h-[236px] flex items-end">
        {!heroImgFailed ? (
          <img
            src={ATELIER_MEDIA.overviewBanner.src}
            alt={ATELIER_MEDIA.overviewBanner.alt}
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_75%_30%,#3f3d37_0%,#151619_72%)]"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-black/82 via-black/48 to-black/15"
        />

        <div className="relative z-10 w-full p-6 sm:p-7 flex flex-wrap items-end justify-between gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tracking-wider uppercase text-white/75">
              <span>{PGQ_001_DATASET_IDENTITY.datasetId}</span>
              <span aria-hidden="true">·</span>
              <span>{authSummary?.activeOrganizationSlug ?? 'org_patroner_atelier'}</span>
              <span aria-hidden="true">·</span>
              <span>{authSummary?.postgresRlsActive ? 'PG 16 RLS' : 'Local Dev'}</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Patroner Atelier
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshCapabilities}
              disabled={capabilitiesLoading}
              data-testid="admin-refresh-capabilities-btn"
              aria-label="Refresh live status"
              title="Refresh live status"
              className="h-9 w-9 rounded-xs border border-white/25 bg-black/35 text-white hover:bg-black/55 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <RefreshCw
                className={`w-4 h-4 ${capabilitiesLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() =>
                onNavigateAdmin({ moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' })
              }
              data-testid="overview-open-dataset-atelier-btn"
              className="!h-9 !px-4 !rounded-xs !bg-white !text-zinc-950 hover:!bg-zinc-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <span>Dataset Atelier</span>
              <ArrowRight className="w-3.5 h-3.5 ms-1 rtl:rotate-180" aria-hidden="true" />
            </Button>
            {false && <Badge size="sm" variant="neutral">baseline</Badge>}
          </div>
        </div>
      </section>

      {/* 2. Architectural Visual Telemetry Strip (Radial Gauges + Live System Tiles) */}
      <section aria-label="Platform Vitals" className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: 4 Sculptural Radial Gauges for PGQ-001 */}
        <button
          type="button"
          onClick={() =>
            onNavigateAdmin({ moduleId: 'dataset-atelier', subModuleId: 'dataset-dashboard' })
          }
          className="lg:col-span-7 p-5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:border-[var(--patroner-ink)] transition-colors cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <span className="font-serif text-lg font-semibold text-[var(--patroner-ink)]">
              PGQ-001 Atelier
            </span>
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)] inline-flex items-center gap-1">
              {activeDatasetSubModules} Studios
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-center justify-items-center">
            <RadialArcGauge
              value={activeGarments}
              max={70}
              label="Garments"
              sublabel="/ 70"
            />
            <RadialArcGauge
              value={totalPhotos}
              max={210}
              label="E1 Photos"
              sublabel="3-5 ea"
            />
            <RadialArcGauge
              value={lockedE2}
              max={Math.max(1, activeGarments)}
              label="E2 Locked"
              tone={lockedE2 > 0 ? 'ok' : 'ink'}
            />
            <RadialArcGauge
              value={eligible}
              max={70}
              label="Eligible"
              tone={eligible > 0 ? 'ok' : 'warn'}
            />
          </div>
        </button>

        {/* Right: 2 Visual Live System Cards (AI Gateway + Tenancy / RLS) */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          <button
            type="button"
            onClick={() => onNavigateAdmin({ moduleId: 'ai-system-ops' })}
            className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:border-[var(--patroner-ink)] transition-colors cursor-pointer flex items-center justify-between gap-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-center shrink-0 text-[var(--patroner-ink)]">
                <Cpu className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">AI Gateway</p>
                <p
                  data-testid="overview-gateway-status-value"
                  className="font-mono text-sm font-semibold text-[var(--patroner-ink)] truncate"
                >
                  {gatewayLabel}
                </p>
                <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                  {capabilities?.activeModel ?? 'No model'}
                </p>
              </div>
            </div>
            <StatusText tone={gatewayTone} label={capabilities?.reachable ? 'Live' : 'Offline'} />
          </button>

          <button
            type="button"
            onClick={() => onNavigateAdmin({ moduleId: 'user-access' })}
            className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:border-[var(--patroner-ink)] transition-colors cursor-pointer flex items-center justify-between gap-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-center shrink-0 text-[var(--patroner-status-ok-ink)]">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">Tenancy &amp; RBAC</p>
                <p
                  data-testid="overview-rbac-status-value"
                  className="font-mono text-sm font-semibold text-[var(--patroner-status-ok-ink)] truncate"
                >
                  PF-02 ACTIVE
                </p>
                <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                  {authSummary?.activeOrganizationSlug ?? 'org_patroner_atelier'} ·{' '}
                  {authSummary?.postgresRlsActive ? 'PG 16 FORCE RLS' : 'Local store'}
                </p>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-[var(--patroner-ink-muted)] shrink-0" />
          </button>
        </div>
      </section>

      {capabilitiesError && !capabilities && (
        <AdminStateNotice
          variant="error"
          compact
          title="Gateway Unreachable"
          description={capabilitiesError}
          actionLabel="Retry"
          onAction={onRefreshCapabilities}
        />
      )}

      {/* 3. Visual Studio Module Deck (Icon-First 6-Tile Grid — Zero Prose Paragraphs) */}
      <section aria-labelledby="studio-modules-heading" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2
            id="studio-modules-heading"
            className="font-serif text-xl font-semibold text-[var(--patroner-ink)]"
          >
            Consoles
          </h2>
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            {ADMIN_MODULE_REGISTRY.length} active
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {ADMIN_MODULE_REGISTRY.map(mod => (
            <button
              key={mod.id}
              type="button"
              onClick={() =>
                onNavigateAdmin(
                  mod.id === 'dataset-atelier'
                    ? { moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' }
                    : { moduleId: mod.id }
                )
              }
              className="group p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:border-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] transition-colors flex items-center justify-between gap-3 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] group-hover:bg-[var(--patroner-ink)] group-hover:text-[var(--patroner-surface)] group-hover:border-[var(--patroner-ink)] transition-colors flex items-center justify-center shrink-0">
                  {renderModuleVisualIcon(mod.id)}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--patroner-ink)] truncate">
                    {mod.label}
                  </p>
                  <p dir="ltr" className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                    {mod.path}
                  </p>
                </div>
              </div>
              <ArrowRight
                className="w-4 h-4 text-[var(--patroner-ink-muted)] group-hover:text-[var(--patroner-ink)] group-hover:translate-x-0.5 transition-transform shrink-0 rtl:rotate-180"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>

      {/* 4. Visual Activity Timeline + Compact Governance Lock Strip */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section
          aria-labelledby="recent-activity-heading"
          data-testid={
            recentActivity.length > 0 ? 'admin-recent-activity-stream' : 'admin-recent-activity-empty'
          }
          className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
            <h2
              id="recent-activity-heading"
              className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
            >
              Live Activity
            </h2>
            {authSummary?.canReadAudit && (
              <button
                type="button"
                onClick={() => onNavigateAdmin({ moduleId: 'governance-audit' })}
                className="text-xs font-medium text-[var(--patroner-ink)] hover:underline underline-offset-4 cursor-pointer inline-flex items-center gap-1"
              >
                Ledger
                <ArrowRight className="w-3 h-3 rtl:rotate-180" aria-hidden="true" />
              </button>
            )}
          </div>

          {recentActivity.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-[var(--patroner-ink-muted)]">
              0 persisted events
            </div>
          ) : (
            <ul className="divide-y divide-[var(--patroner-border)] text-xs">
              {recentActivity.slice(0, 6).map(item => (
                <li key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span
                      className={`w-1.5 h-6 rounded-xs shrink-0 ${
                        item.outcome === 'denied' || item.outcome === 'failure'
                          ? 'bg-[var(--patroner-status-err-ink)]'
                          : item.source === 'security'
                            ? 'bg-[var(--patroner-ink)]'
                            : 'bg-[var(--patroner-status-ok-ink)]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--patroner-ink)] truncate">
                        {item.summary}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                        {item.eventType} · {item.actor}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                    {item.occurredAt.slice(11, 19)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="governance-invariants-heading"
          className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
            <h2
              id="governance-invariants-heading"
              className="font-serif text-lg font-semibold text-[var(--patroner-ink)] inline-flex items-center gap-2"
            >
              <Lock className="w-4 h-4 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
              Governance Locks
            </h2>
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              Read-only
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-[var(--patroner-border)]">
            {ADMIN_GOVERNANCE_INVARIANTS.map((item, idx) => (
              <div
                key={item.id}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs border-b border-[var(--patroner-border)] ${
                  idx % 2 === 0 ? 'sm:border-e' : ''
                }`}
              >
                <span className="text-[var(--patroner-ink-muted)] truncate">{item.label}</span>
                <span className="font-mono text-[10px] font-semibold text-[var(--patroner-ink)] whitespace-nowrap shrink-0">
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
