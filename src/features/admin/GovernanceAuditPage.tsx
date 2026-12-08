/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import {
  fetchSecurityAuditEvents,
  type SecurityAuditEventItem
} from '../../services/auth/client';
import { useAuthSession } from '../../state/AuthSessionContext';
import { useDatasetAtelier } from '../dataset-atelier/DatasetAtelierContext';
import {
  ADMIN_GOVERNANCE_INVARIANTS,
  EVIDENCE_INTEGRITY_PRINCIPLES
} from './admin-registry';
import {
  MetricStrip,
  StatusText,
  SurfacePanel,
  WorkspaceHeader
} from '../../design-system/workspace-primitives';
import { AdminStateNotice } from './AdminStateNotice';

interface UnifiedAuditRow {
  readonly id: string;
  readonly timestamp: string;
  readonly source: 'security' | 'dataset';
  readonly actor: string;
  readonly eventType: string;
  readonly target: string;
  readonly outcome: 'allow' | 'deny' | 'info';
  readonly summary: string;
}

export const GovernanceAuditPage: React.FC = () => {
  const { hasPermission, postgresRlsActive, activeOrganization } = useAuthSession();
  const { workspace: datasetWorkspace } = useDatasetAtelier();
  const canReadSecurityAudit =
    hasPermission('audit:org:read') || hasPermission('audit:platform:read');

  const [securityEvents, setSecurityEvents] = useState<readonly SecurityAuditEventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'security' | 'dataset'>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'allow' | 'deny' | 'info'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadAudit = useCallback(async () => {
    if (!canReadSecurityAudit) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSecurityAuditEvents(150);
      setSecurityEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security audit events.');
    } finally {
      setLoading(false);
    }
  }, [canReadSecurityAudit]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const unifiedRows = useMemo<readonly UnifiedAuditRow[]>(() => {
    const secRows: UnifiedAuditRow[] = securityEvents.map(ev => ({
      id: `sec:${ev.id}`,
      timestamp: ev.timestamp,
      source: 'security',
      actor: ev.actorEmail ?? ev.actorUserId ?? 'system',
      eventType: ev.eventType,
      target: `${ev.targetType}:${ev.targetId}`,
      outcome: ev.outcome,
      summary: ev.summary
    }));

    const dsRows: UnifiedAuditRow[] = (datasetWorkspace?.store.auditEvents ?? []).map(ev => ({
      id: `ds:${ev.id}`,
      timestamp: ev.timestamp,
      source: 'dataset',
      actor: ev.actor,
      eventType: ev.eventType,
      target: `${ev.entityType}:${ev.entityId}`,
      outcome: 'info',
      summary: ev.summary
    }));

    return [...secRows, ...dsRows].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [securityEvents, datasetWorkspace?.store.auditEvents]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedRows.filter(row => {
      if (sourceFilter !== 'all' && row.source !== sourceFilter) return false;
      if (outcomeFilter !== 'all' && row.outcome !== outcomeFilter) return false;
      if (q) {
        const hay =
          `${row.actor} ${row.eventType} ${row.target} ${row.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedRows, sourceFilter, outcomeFilter, searchQuery]);

  const denyCount = useMemo(
    () => unifiedRows.filter(r => r.outcome === 'deny').length,
    [unifiedRows]
  );

  const handleExportAuditJson = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      organizationSlug: activeOrganization?.slug ?? null,
      postgresRlsActive,
      governanceInvariants: ADMIN_GOVERNANCE_INVARIANTS,
      eventCount: filteredRows.length,
      events: filteredRows
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `patroner-governance-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div data-testid="admin-governance-audit-page" className="space-y-6 text-start">
      <WorkspaceHeader
        eyebrow="Administration · Governance & Audit"
        title="Governance & Audit Ledger"
        description="Immutable approval gates, engineering governance flags, E1/E2/E3 authority boundaries, and append-only security and Dataset Atelier audit trails."
        actions={
          <>
            {canReadSecurityAudit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAudit()}
                disabled={loading}
                data-testid="governance-refresh-audit-btn"
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                className="!bg-[var(--patroner-surface)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)] hover:!bg-[var(--patroner-surface-muted)]"
              >
                {loading ? 'Loading…' : 'Refresh Ledger'}
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleExportAuditJson}
              data-testid="governance-export-json-btn"
              icon={<Download className="w-3.5 h-3.5" />}
              className="!bg-[var(--patroner-ink)] !text-[var(--patroner-surface)] hover:opacity-90"
            >
              Export JSON Bundle
            </Button>
          </>
        }
      />

      <MetricStrip
        ariaLabel="Governance and Audit Summary"
        items={[
          {
            id: 'invariants',
            label: 'Governance Invariants',
            value: ADMIN_GOVERNANCE_INVARIANTS.length,
            detail: 'Immutable gates, flags & frozen stacks'
          },
          {
            id: 'ledger-backend',
            label: 'Audit Ledger Persistence',
            value: postgresRlsActive ? 'PG FORCE RLS' : 'LOCAL DEV STORE',
            detail: activeOrganization
              ? `Active scope: ${activeOrganization.slug}`
              : 'Platform audit scope',
            tone: postgresRlsActive ? 'ok' : 'warn'
          },
          {
            id: 'events-loaded',
            label: 'Recorded Audit Events',
            value: unifiedRows.length,
            detail: `${securityEvents.length} security · ${datasetWorkspace?.store.auditEvents.length ?? 0} dataset`
          },
          {
            id: 'denied-events',
            label: 'Access Denials Logged',
            value: denyCount,
            detail: 'Failed auth / RBAC / RLS boundary events',
            tone: denyCount > 0 ? 'warn' : 'ok'
          }
        ]}
      />

      {/* Immutable Governance Gate & Flag Ledger */}
      <SurfacePanel
        headingId="gov-gates-heading"
        title="Immutable Platform Governance Ledger"
        subtitle="Read-only engineering baseline — cannot be overridden from administrative UI"
        noPadding
        headerRight={
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--patroner-ink-muted)]">
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            <span>TR-01 / M00 Protected</span>
          </span>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 divide-[var(--patroner-border)]">
          {ADMIN_GOVERNANCE_INVARIANTS.map((item, idx) => (
            <div
              key={item.id}
              className={`px-5 py-2.5 flex items-baseline justify-between gap-3 text-xs border-b border-[var(--patroner-border)] ${
                idx % 2 === 0 ? 'md:border-e' : ''
              }`}
            >
              <div className="min-w-0">
                <span className="text-[var(--patroner-ink)] font-medium">{item.label}</span>
                <span className="ms-2 font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                  {item.category}
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[var(--patroner-ink)] whitespace-nowrap shrink-0">
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </SurfacePanel>

      {/* Evidence Separation Charter */}
      <SurfacePanel
        headingId="gov-evidence-heading"
        title="Dataset Atelier Evidence Integrity Rules (E1 / E2 / E3)"
        subtitle="Non-negotiable authority boundaries governing PGQ-001 ground-truth separation"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {EVIDENCE_INTEGRITY_PRINCIPLES.map(p => (
            <div
              key={p.id}
              className="p-3.5 border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] rounded-xs space-y-1"
            >
              <p className="text-xs font-semibold text-[var(--patroner-ink)]">{p.contrastPair}</p>
              <p className="text-[11px] leading-relaxed text-[var(--patroner-ink-muted)]">{p.rule}</p>
            </div>
          ))}
        </div>
      </SurfacePanel>

      {/* Live Unified Audit Stream */}
      <SurfacePanel
        headingId="gov-stream-heading"
        title="Unified Security & Dataset Audit Stream"
        subtitle="Chronological append-only events from authenticated PostgreSQL/file audit stores"
        noPadding
        headerRight={
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            {filteredRows.length} / {unifiedRows.length} shown
          </span>
        }
      >
        {!canReadSecurityAudit ? (
          <div className="p-5">
            <AdminStateNotice
              variant="unavailable"
              compact
              title="Security Audit Stream Restricted"
              statusTag="RBAC Enforced"
              description="Inspecting authentication, RBAC, and break-glass audit events requires platform_admin, org_admin, or read_only_auditor permission."
            />
          </div>
        ) : error ? (
          <div className="p-5">
            <AdminStateNotice
              variant="error"
              compact
              title="Unable to load audit events"
              description={error}
              actionLabel="Retry"
              onAction={() => void loadAudit()}
            />
          </div>
        ) : (
          <div>
            {/* Filter Controls */}
            <div className="px-5 py-3 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex flex-wrap items-center gap-3">
              <label className="relative flex-1 min-w-[200px] max-w-sm">
                <Search
                  className="w-3.5 h-3.5 text-[var(--patroner-ink-muted)] absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter actor, event type, target, or summary…"
                  aria-label="Filter audit events"
                  data-testid="governance-audit-search"
                  className="w-full h-8 ps-8 pe-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs text-[var(--patroner-ink)] placeholder:text-[var(--patroner-ink-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
                />
              </label>

              <div className="flex items-center gap-1.5 text-[11px] font-mono">
                {(['all', 'security', 'dataset'] as const).map(src => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`px-2.5 h-8 rounded-xs border cursor-pointer transition-colors ${
                      sourceFilter === src
                        ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                        : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] hover:text-[var(--patroner-ink)]'
                    }`}
                  >
                    {src === 'all' ? 'All Sources' : src === 'security' ? 'Security' : 'Dataset'}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by outcome"
                value={outcomeFilter}
                onChange={e =>
                  setOutcomeFilter(e.target.value as 'all' | 'allow' | 'deny' | 'info')
                }
                className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] font-mono text-[11px] text-[var(--patroner-ink)]"
              >
                <option value="all">All Outcomes</option>
                <option value="allow">Allow</option>
                <option value="deny">Deny</option>
                <option value="info">Info</option>
              </select>
            </div>

            {filteredRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--patroner-ink-muted)]">
                No recorded audit events match the active filters.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                <table className="w-full text-xs border-collapse text-start">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                      <th scope="col" className="py-2 px-5 font-medium text-start">
                        Timestamp
                      </th>
                      <th scope="col" className="py-2 px-3 font-medium text-start">
                        Source
                      </th>
                      <th scope="col" className="py-2 px-3 font-medium text-start">
                        Event
                      </th>
                      <th scope="col" className="py-2 px-3 font-medium text-start">
                        Actor
                      </th>
                      <th scope="col" className="py-2 px-3 font-medium text-start">
                        Outcome
                      </th>
                      <th scope="col" className="py-2 px-5 font-medium text-start">
                        Summary
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--patroner-border)]">
                    {filteredRows.map(row => (
                      <tr
                        key={row.id}
                        className="hover:bg-[var(--patroner-surface-muted)] transition-colors"
                      >
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-5 font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)] whitespace-nowrap">
                          {new Date(row.timestamp).toLocaleString()}
                        </td>
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-3 font-mono text-[11px] uppercase text-[var(--patroner-ink-muted)] whitespace-nowrap">
                          {row.source}
                        </td>
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-3 font-mono text-[11px] text-[var(--patroner-ink)] whitespace-nowrap">
                          {row.eventType}
                        </td>
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-3 text-[11px] text-[var(--patroner-ink)] whitespace-nowrap">
                          {row.actor}
                        </td>
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-3 whitespace-nowrap">
                          <StatusText
                            tone={
                              row.outcome === 'allow'
                                ? 'ok'
                                : row.outcome === 'deny'
                                  ? 'err'
                                  : 'muted'
                            }
                            label={row.outcome.toUpperCase()}
                          />
                        </td>
                        <td className="py-[var(--patroner-cell-py,0.625rem)] px-5 text-[11px] text-[var(--patroner-ink-muted)] max-w-md">
                          {row.summary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
};
