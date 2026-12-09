/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Database,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Search,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Users,
  X
} from 'lucide-react';
import { fetchAiCapabilities } from '../../services/ai/fashion-service';
import type { AiCapabilitiesSummary } from '../creative-studio/types';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';
import { AuthSessionProvider, useAuthSession } from '../../state/AuthSessionContext';
import {
  fetchSecurityAuditEvents,
  type SecurityAuditEventItem
} from '../../services/auth/client';
import { useWorkspacePreferences } from '../../design-system/workspace-preferences';
import {
  ADMIN_MODULE_REGISTRY,
  DATASET_ATELIER_SUBMODULES,
  buildAdminBreadcrumbs,
  formatAdminPath,
  getAdminModuleById,
  getDatasetAtelierSubModuleById
} from './admin-registry';
import type { AdminModuleId, AdminRouteTarget } from './types';
import {
  PlatformOverviewPage,
  type PlatformOverviewActivityItem
} from './PlatformOverviewPage';
import { AiSystemOpsPage } from './AiSystemOpsPage';
import { GovernanceAuditPage } from './GovernanceAuditPage';
import { PlatformConfigPage } from './PlatformConfigPage';
import { AdminCommandBar } from './AdminCommandBar';
import { AdminStateNotice } from './AdminStateNotice';
import { AuthScreen } from './auth/AuthScreen';
import { UserAccessPage } from './auth/UserAccessPage';
import {
  DatasetAtelierProvider,
  useDatasetAtelier
} from '../dataset-atelier/DatasetAtelierContext';
import { DatasetAtelierWorkspace } from '../dataset-atelier/DatasetAtelierWorkspace';

function renderModuleIcon(moduleId: AdminModuleId): React.ReactNode {
  switch (moduleId) {
    case 'platform-overview':
      return <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'dataset-atelier':
      return <Database className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'user-access':
      return <Users className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'ai-system-ops':
      return <Server className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'governance-audit':
      return <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'platform-config':
      return <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export interface AdminDashboardShellProps {
  readonly onAnnounce?: (message: string) => void;
}

/**
 * Central Patroner Administration Dashboard Shell (AD-01).
 * Hosted cleanly inside VisualStudioShell without creating a duplicate application shell.
 */
const AdminDashboardShellInner: React.FC<AdminDashboardShellProps> = ({ onAnnounce }) => {
  const { adminRoute, setAdminRoute, closeAdminDashboard } = useViewportInteraction();
  const {
    status: authStatus,
    devAuthBypassActive,
    user,
    activeOrganization,
    memberships,
    postgresRlsActive,
    hasPermission,
    hasRole,
    activeBreakGlass,
    identityAdapterMode,
    switchOrganization,
    logout
  } = useAuthSession();
  const {
    workspace: datasetWorkspace,
    setSelectedGarmentId,
    openGarmentDossier,
    setCreateGarmentModalOpen,
    setCreateCollectionModalOpen
  } = useDatasetAtelier();
  const { theme, toggleTheme } = useWorkspacePreferences();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [capabilities, setCapabilities] = useState<AiCapabilitiesSummary | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true);
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null);
  const [securityActivity, setSecurityActivity] = useState<readonly SecurityAuditEventItem[]>([]);

  const canReadAudit =
    authStatus === 'authenticated' &&
    (hasPermission('audit:org:read') || hasPermission('audit:platform:read'));

  const loadCapabilities = useCallback(async (signal?: AbortSignal, probe = false) => {
    setCapabilitiesLoading(true);
    setCapabilitiesError(null);
    try {
      const summary = await fetchAiCapabilities({ signal, probe });
      if (signal?.aborted) return;
      setCapabilities(summary);
      if (!summary.reachable && summary.errorMessage) {
        setCapabilitiesError(summary.errorMessage);
      }
    } catch (err) {
      if (signal?.aborted) return;
      setCapabilitiesError(
        err instanceof Error ? err.message : 'Failed to query /api/v1/capabilities.'
      );
    } finally {
      if (!signal?.aborted) {
        setCapabilitiesLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCapabilities(controller.signal, false);
    return () => controller.abort();
  }, [loadCapabilities]);

  useEffect(() => {
    if (!canReadAudit) {
      setSecurityActivity([]);
      return;
    }
    let active = true;
    fetchSecurityAuditEvents(12)
      .then(res => {
        if (active) setSecurityActivity(res.events);
      })
      .catch(() => {
        // Non-fatal on overview; Governance & Audit ledger surfaces full error recovery
      });
    return () => {
      active = false;
    };
  }, [canReadAudit, activeOrganization?.id, adminRoute.moduleId]);

  const recentActivity = React.useMemo<readonly PlatformOverviewActivityItem[]>(() => {
    const secItems: PlatformOverviewActivityItem[] = securityActivity.map(ev => ({
      id: `sec:${ev.id}`,
      source: 'security',
      eventType: ev.eventType,
      summary: ev.summary,
      actor: ev.actorEmail ?? ev.actorUserId ?? 'system',
      occurredAt: ev.timestamp,
      outcome: ev.outcome === 'deny' ? 'denied' : 'success'
    }));
    const dsItems: PlatformOverviewActivityItem[] = (datasetWorkspace?.store.auditEvents ?? []).map(
      ev => ({
        id: `ds:${ev.id}`,
        source: 'dataset',
        eventType: ev.eventType,
        summary: ev.summary,
        actor: ev.actor,
        occurredAt: ev.timestamp,
        outcome: 'success'
      })
    );
    return [...secItems, ...dsItems]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, 8);
  }, [securityActivity, datasetWorkspace]);

  // Global Cmd/Ctrl+K shortcut for cross-module Administration Command Bar & Escape for mobile drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string') return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandBarOpen(prev => !prev);
        return;
      }
      if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const handleNavigate = useCallback(
    (target: AdminRouteTarget) => {
      setAdminRoute(target);
      setMobileNavOpen(false);
      const mod = getAdminModuleById(target.moduleId);
      const sub =
        target.moduleId === 'dataset-atelier' && target.subModuleId
          ? getDatasetAtelierSubModuleById(target.subModuleId)
          : null;
      onAnnounce?.(
        sub && sub.id !== 'graph-workspace'
          ? `Administration: ${mod.label} — ${sub.label}`
          : `Administration: ${mod.label}`
      );
    },
    [setAdminRoute, onAnnounce]
  );

  if (authStatus === 'loading') {
    return (
      <div
        data-testid="admin-auth-loading"
        className="flex-1 min-h-0 flex items-center justify-center p-6 bg-[var(--patroner-canvas)] text-[var(--patroner-ink)]"
      >
        <div className="max-w-md w-full">
          <AdminStateNotice
            variant="loading"
            title="Verifying Administrative Session"
            description="Checking server-side session cookie and role permissions before loading Administration modules."
          />
        </div>
      </div>
    );
  }

  if (authStatus !== 'authenticated' || !user) {
    return <AuthScreen onReturnWorkspaces={closeAdminDashboard} />;
  }

  const activeModule = getAdminModuleById(adminRoute.moduleId);
  const activeDatasetSubModule =
    adminRoute.moduleId === 'dataset-atelier'
      ? getDatasetAtelierSubModuleById(adminRoute.subModuleId ?? 'graph-workspace')
      : null;
  const breadcrumbs = buildAdminBreadcrumbs(adminRoute);
  const canonicalRoutePath = formatAdminPath(adminRoute);
  const canReadDataset = hasPermission('dataset:read');

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      onAnnounce?.('Signed out of Patroner Administration.');
    } finally {
      setSigningOut(false);
    }
  };

  const sidebarNavContent = (
    <div className="flex flex-col h-full bg-[var(--patroner-surface)] text-[var(--patroner-ink)] text-start">
      <div className="px-4 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-serif text-base font-semibold leading-tight text-[var(--patroner-ink)] truncate">
            Administration
          </p>
          <p className="text-[11px] font-mono text-[var(--patroner-ink-muted)] truncate">
            Central Platform Console
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close administration navigation"
          className="lg:hidden h-8 w-8 rounded-xs flex items-center justify-center text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav
        aria-label="Administration Modules"
        data-testid="admin-sidebar-nav"
        className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5"
      >
        {/* Active Core Modules */}
        <div className="space-y-1">
          <p className="px-2 text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            Active Modules
          </p>
          <ul className="space-y-0.5">
            {ADMIN_MODULE_REGISTRY.filter(m => m.category === 'core').map(mod => {
              const isCurrentModule = adminRoute.moduleId === mod.id && !adminRoute.unknownPath;
              const isDatasetRootActive =
                mod.id === 'dataset-atelier' &&
                isCurrentModule &&
                (adminRoute.subModuleId ?? 'graph-workspace') === 'graph-workspace';

              return (
                <li key={mod.id} className="space-y-0.5">
                  <button
                    type="button"
                    data-testid={`admin-nav-${mod.id}`}
                    aria-current={
                      mod.id === 'dataset-atelier'
                        ? isDatasetRootActive
                          ? 'page'
                          : undefined
                        : isCurrentModule
                          ? 'page'
                          : undefined
                    }
                    onClick={() =>
                      handleNavigate(
                        mod.id === 'dataset-atelier'
                          ? { moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' }
                          : { moduleId: mod.id }
                      )
                    }
                    className={`w-full px-2.5 py-2 rounded-xs text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] ${
                      (mod.id === 'dataset-atelier' ? isDatasetRootActive : isCurrentModule)
                        ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)]'
                        : 'text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {renderModuleIcon(mod.id)}
                      <span className="truncate">{mod.label}</span>
                    </span>
                    {mod.id === 'dataset-atelier' && (
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          isDatasetRootActive
                            ? 'text-[var(--patroner-surface)] opacity-80'
                            : 'text-[var(--patroner-ink-muted)]'
                        }`}
                      >
                        PGQ-001
                      </span>
                    )}
                  </button>

                  {/* Dataset Atelier Sub-Navigation Tree */}
                  {mod.id === 'dataset-atelier' && (
                    <ul
                      aria-label="Dataset Atelier Sections"
                      className="ms-3.5 ps-2.5 border-s border-[var(--patroner-border)] space-y-0.5 py-1"
                    >
                      {DATASET_ATELIER_SUBMODULES.map(sub => {
                        const isSubCurrent =
                          adminRoute.moduleId === 'dataset-atelier' &&
                          !adminRoute.unknownPath &&
                          (adminRoute.subModuleId ?? 'graph-workspace') === sub.id;
                        const isPlanned = sub.status === 'planned';
                        return (
                          <li key={sub.id}>
                            <button
                              type="button"
                              data-testid={`admin-subnav-${sub.id}`}
                              aria-current={isSubCurrent ? 'page' : undefined}
                              onClick={() =>
                                handleNavigate({
                                  moduleId: 'dataset-atelier',
                                  subModuleId: sub.id
                                })
                              }
                              className={`w-full px-2 py-1.5 rounded-xs text-[11px] flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] ${
                                isSubCurrent
                                  ? 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] font-semibold border border-[var(--patroner-border)]'
                                  : isPlanned
                                    ? 'text-[var(--patroner-ink-muted)] hover:bg-[var(--patroner-surface-muted)] hover:text-[var(--patroner-ink)]'
                                    : 'text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)]'
                              }`}
                            >
                              <span className="truncate">{sub.label}</span>
                              {isPlanned && (
                                <Lock
                                  className="w-3 h-3 shrink-0 opacity-65"
                                  aria-label="Planned — not yet implemented"
                                />
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Operations & Governance Modules */}
        <div className="space-y-1">
          <p className="px-2 text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            Operations &amp; Governance
          </p>
          <ul className="space-y-0.5">
            {ADMIN_MODULE_REGISTRY.filter(m => m.category === 'operations').map(mod => {
              const isCurrentModule = adminRoute.moduleId === mod.id && !adminRoute.unknownPath;
              const isPlanned = mod.status === 'planned';
              return (
                <li key={mod.id}>
                  <button
                    type="button"
                    data-testid={`admin-nav-${mod.id}`}
                    aria-current={isCurrentModule ? 'page' : undefined}
                    onClick={() => handleNavigate({ moduleId: mod.id })}
                    className={`w-full px-2.5 py-2 rounded-xs text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] ${
                      isCurrentModule
                        ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)]'
                        : isPlanned
                          ? 'text-[var(--patroner-ink-muted)] hover:bg-[var(--patroner-surface-muted)] hover:text-[var(--patroner-ink)]'
                          : 'text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {renderModuleIcon(mod.id)}
                      <span className="truncate">{mod.label}</span>
                    </span>
                    {isPlanned && (
                      <Lock
                        className="w-3 h-3 shrink-0 opacity-65"
                        aria-label="Planned — not yet implemented"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      {/* Footer Authenticated Operator Summary & Return to Creative/Engineering Workspaces */}
      <div className="p-3 border-t border-[var(--patroner-border)] space-y-2.5">
        <div
          data-testid="admin-signed-in-summary"
          className="px-2.5 py-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-1"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs font-medium text-[var(--patroner-ink)] truncate">
              {user.displayName}
            </span>
            <Shield className="w-3.5 h-3.5 text-[var(--patroner-ink-muted)] shrink-0" aria-hidden="true" />
          </div>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)] truncate">
            {user.roles.join(', ')}
          </p>
          {activeOrganization && (
            <p
              data-testid="admin-active-org-slug"
              className="text-[10px] font-mono text-[var(--patroner-ink)] truncate"
              title={`${activeOrganization.displayName} (${activeOrganization.slug})`}
            >
              Org: {activeOrganization.slug}
            </p>
          )}
          {memberships.filter(m => m.membershipStatus === 'active').length > 1 && (
            <label className="block pt-1 space-y-0.5">
              <span className="sr-only">Switch Active Organization</span>
              <select
                data-testid="admin-org-switcher"
                aria-label="Switch Active Organization"
                value={activeOrganization?.id ?? ''}
                onChange={e => {
                  const nextId = e.target.value;
                  if (nextId && nextId !== activeOrganization?.id) {
                    void switchOrganization(nextId).then(() => {
                      onAnnounce?.('Switched active organization.');
                    });
                  }
                }}
                className="w-full h-7 px-1.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] font-mono text-[10px] text-[var(--patroner-ink)]"
              >
                {memberships
                  .filter(m => m.membershipStatus === 'active')
                  .map(m => (
                    <option key={m.organizationId} value={m.organizationId}>
                      {m.organizationSlug}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {devAuthBypassActive && (
            <p
              data-testid="admin-dev-auth-bypass-note"
              className="text-[10px] font-mono text-[var(--patroner-status-warn-ink)] truncate"
            >
              Dev mode · Auth disabled
            </p>
          )}
          {activeBreakGlass && (
            <p className="text-[10px] font-mono text-[var(--patroner-status-warn-ink)] truncate">
              Break-glass active ({activeBreakGlass.ticketRef})
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={closeAdminDashboard}
            data-testid="admin-return-workspaces-btn"
            className="flex-1 px-2 py-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] font-medium text-[var(--patroner-ink)] hover:bg-[var(--patroner-canvas)] flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" aria-hidden="true" />
            <span>Workspaces</span>
          </button>
          {!devAuthBypassActive && (
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              data-testid="admin-sign-out-btn"
              className="px-2.5 py-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[11px] font-medium text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] flex items-center justify-center gap-1 cursor-pointer transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{signingOut ? '…' : 'Sign Out'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-testid="admin-dashboard-shell"
      className="flex-1 min-h-0 flex relative bg-[var(--patroner-canvas)] text-[var(--patroner-ink)] overflow-hidden"
    >
      {/* Desktop Persistent Sidebar (260px) */}
      <aside
        aria-label="Administration Sidebar"
        className="hidden lg:flex lg:w-[260px] shrink-0 flex-col border-e border-[var(--patroner-border)]"
      >
        {sidebarNavContent}
      </aside>

      {/* Narrow / Tablet Slide-Over Drawer */}
      {mobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 top-11 z-40 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Administration Navigation Drawer"
        >
          <div className="w-[272px] max-w-[85vw] h-full border-e border-[var(--patroner-border)] shadow-xl relative z-10">
            {sidebarNavContent}
          </div>
          <button
            type="button"
            aria-label="Dismiss administration navigation backdrop"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-black/45 cursor-pointer"
          />
        </div>
      )}

      {/* Main Administrative Content Column */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {/* Contextual Administrative Sub-Header with Breadcrumbs */}
        <div className="h-11 shrink-0 px-4 lg:px-6 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              data-testid="admin-mobile-menu-btn"
              aria-label="Open administration navigation"
              aria-expanded={mobileNavOpen}
              className="lg:hidden h-8 w-8 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-center text-[var(--patroner-ink)] hover:bg-[var(--patroner-canvas)] shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <nav aria-label="Breadcrumb" data-testid="admin-breadcrumbs" className="min-w-0">
              <ol className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden">
                {breadcrumbs.map((crumb, idx) => (
                  <li key={crumb.id} className="flex items-center gap-1.5 min-w-0">
                    {idx > 0 && (
                      <ChevronRight
                        className="w-3.5 h-3.5 text-[var(--patroner-ink-muted)] shrink-0 rtl:rotate-180"
                        aria-hidden="true"
                      />
                    )}
                    {crumb.isCurrent || !crumb.target ? (
                      <span
                        aria-current={crumb.isCurrent ? 'page' : undefined}
                        className="font-medium text-[var(--patroner-ink)] truncate"
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleNavigate(crumb.target!)}
                        className="text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] rounded-xs"
                      >
                        {crumb.label}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandBarOpen(true)}
              data-testid="admin-command-bar-trigger"
              aria-label="Open quick search (Command+K)"
              className="h-7 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-canvas)] flex items-center gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Quick Jump</span>
              <span className="hidden sm:inline font-mono text-[10px] opacity-75">⌘K</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              data-testid="admin-theme-toggle-btn"
              aria-label={
                theme === 'atelier-light'
                  ? 'Switch to Studio Dark theme'
                  : 'Switch to Atelier Light theme'
              }
              title={
                theme === 'atelier-light' ? 'Switch to Studio Dark' : 'Switch to Atelier Light'
              }
              className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-canvas)] flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
            >
              {theme === 'atelier-light' ? (
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            <span
              dir="ltr"
              data-testid="admin-current-route-path"
              className="hidden xl:inline font-mono text-[11px] text-[var(--patroner-ink-muted)] whitespace-nowrap shrink-0"
            >
              {adminRoute.unknownPath ?? canonicalRoutePath}
            </span>
          </div>
        </div>

        {/* Active Viewport: Full-bleed Dataset Atelier Workspace or Scrolled Admin Page */}
        {!adminRoute.unknownPath &&
        adminRoute.moduleId === 'dataset-atelier' &&
        activeDatasetSubModule ? (
          canReadDataset ? (
            <DatasetAtelierWorkspace
              activeSubModuleId={activeDatasetSubModule.id}
              onSelectSubModule={subModuleId =>
                handleNavigate({ moduleId: 'dataset-atelier', subModuleId })
              }
            />
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-6 lg:px-8 lg:py-7">
              <div className="max-w-3xl mx-auto">
                <AdminStateNotice
                  variant="unavailable"
                  testId="dataset-atelier-unauthorized-notice"
                  title="Dataset Atelier Access Restricted"
                  statusTag="403 Forbidden"
                  description={
                    hasRole('platform_admin')
                      ? 'Platform Administrators do not receive implicit access to Dataset Atelier records. Activate a ticketed, time-bounded break-glass grant with MFA in User & Access Management when authorized to inspect dataset data.'
                      : 'Your authenticated account does not hold the dataset:read permission required to open Dataset Atelier.'
                  }
                  actionLabel={
                    hasRole('platform_admin')
                      ? 'Open Break-Glass Controls'
                      : 'Return to Platform Overview'
                  }
                  onAction={() =>
                    handleNavigate({
                      moduleId: hasRole('platform_admin') ? 'user-access' : 'platform-overview'
                    })
                  }
                />
              </div>
            </div>
          )
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-6 lg:px-8 lg:py-7">
            <div className="max-w-6xl mx-auto">
              {adminRoute.unknownPath ? (
                <AdminStateNotice
                  variant="unavailable"
                  testId="admin-unknown-route-notice"
                  title="Administrative Route Not Recognized"
                  statusTag="Route Unavailable"
                  description={`The requested path "${adminRoute.unknownPath}" does not match any active or registered Patroner administrative module.`}
                  actionLabel="Return to Platform Overview"
                  onAction={() => handleNavigate({ moduleId: 'platform-overview' })}
                />
              ) : adminRoute.moduleId === 'platform-overview' ? (
                <PlatformOverviewPage
                  capabilities={capabilities}
                  capabilitiesLoading={capabilitiesLoading}
                  capabilitiesError={capabilitiesError}
                  datasetSummary={
                    datasetWorkspace
                      ? {
                          activeGarments: datasetWorkspace.integrity.activeGarments,
                          totalEvidenceImages: datasetWorkspace.integrity.totalEvidenceImages,
                          garmentsWithIndependentAnnotations:
                            datasetWorkspace.integrity.garmentsWithIndependentAnnotations,
                          garmentsEligibleForBenchmark:
                            datasetWorkspace.integrity.garmentsEligibleForBenchmark,
                          recentAuditCount: datasetWorkspace.store.auditEvents.length
                        }
                      : null
                  }
                  authSummary={{
                    displayName: user.displayName,
                    email: user.email,
                    roles: user.roles,
                    totpEnabled: user.totpEnabled,
                    identityAdapterMode,
                    postgresRlsActive,
                    activeOrganizationSlug: activeOrganization?.slug ?? null,
                    activeOrganizationName: activeOrganization?.displayName ?? null,
                    hasActiveBreakGlass: Boolean(activeBreakGlass),
                    canReadAudit
                  }}
                  recentActivity={recentActivity}
                  onRefreshCapabilities={() => void loadCapabilities()}
                  onNavigateAdmin={handleNavigate}
                />
              ) : adminRoute.moduleId === 'user-access' ? (
                <UserAccessPage />
              ) : adminRoute.moduleId === 'ai-system-ops' ? (
                <AiSystemOpsPage
                  capabilities={capabilities}
                  capabilitiesLoading={capabilitiesLoading}
                  capabilitiesError={capabilitiesError}
                  onRefreshCapabilities={probe => void loadCapabilities(undefined, Boolean(probe))}
                />
              ) : adminRoute.moduleId === 'governance-audit' ? (
                <GovernanceAuditPage />
              ) : adminRoute.moduleId === 'platform-config' ? (
                <PlatformConfigPage />
              ) : (
                <div className="space-y-5">
                  <header className="pb-4 border-b border-[var(--patroner-border)] space-y-1">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                      Administration Dashboard · Registered Future Module
                    </p>
                    <h1 className="font-serif text-3xl font-semibold text-[var(--patroner-ink)]">
                      {activeModule.label}
                    </h1>
                    <p className="text-xs text-[var(--patroner-ink-muted)] max-w-2xl">
                      {activeModule.summary}
                    </p>
                  </header>

                  <AdminStateNotice
                    variant="unavailable"
                    testId={`admin-unavailable-module-${activeModule.id}`}
                    title={`${activeModule.label} is Not Yet Implemented`}
                    statusTag="Planned Module"
                    description={
                      activeModule.unavailableReason ??
                      'This administrative module is registered in the dashboard architecture and will be activated when separately authorized.'
                    }
                    details={activeModule.plannedCapabilities}
                    secondaryNote="Zero mock metrics, placeholder forms, or simulated backend state are rendered."
                    actionLabel="Return to Platform Overview"
                    onAction={() => handleNavigate({ moduleId: 'platform-overview' })}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <AdminCommandBar
        open={commandBarOpen}
        onClose={() => setCommandBarOpen(false)}
        onNavigate={handleNavigate}
        onSelectGarment={garmentId => setSelectedGarmentId(garmentId)}
        onOpenGarmentDossier={garmentId => openGarmentDossier(garmentId)}
        onCreateGarment={() => setCreateGarmentModalOpen(true)}
        onCreateCollection={() => setCreateCollectionModalOpen(true)}
        onRefreshCapabilities={() => void loadCapabilities(undefined, true)}
        datasetWorkspace={datasetWorkspace}
      />
    </div>
  );
};

export const AdminDashboardShell: React.FC<AdminDashboardShellProps> = props => (
  <AuthSessionProvider>
    <DatasetAtelierProvider>
      <AdminDashboardShellInner {...props} />
    </DatasetAtelierProvider>
  </AuthSessionProvider>
);
