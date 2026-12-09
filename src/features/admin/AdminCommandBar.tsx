/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Database,
  FolderKanban,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Shirt,
  SlidersHorizontal,
  Sun,
  X
} from 'lucide-react';
import {
  ADMIN_MODULE_REGISTRY,
  DATASET_ATELIER_SUBMODULES
} from './admin-registry';
import type { AdminRouteTarget } from './types';
import type { DatasetAtelierWorkspacePayload } from '../dataset-atelier/domain/types';
import { useWorkspacePreferences } from '../../design-system/workspace-preferences';

export interface AdminCommandBarProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onNavigate: (target: AdminRouteTarget) => void;
  readonly onSelectGarment?: (garmentId: string) => void;
  readonly onOpenGarmentDossier?: (garmentId: string) => void;
  readonly onCreateGarment?: () => void;
  readonly onCreateCollection?: () => void;
  readonly onRefreshCapabilities?: () => void;
  readonly datasetWorkspace: DatasetAtelierWorkspacePayload | null;
}

interface CommandItem {
  readonly id: string;
  readonly group: 'Quick Actions' | 'Modules' | 'Dataset Atelier' | 'Garments' | 'Collections' | 'Preferences';
  readonly label: string;
  readonly detail: string;
  readonly keywords: string;
  readonly onSelect: () => void;
}

export const AdminCommandBar: React.FC<AdminCommandBarProps> = ({
  open,
  onClose,
  onNavigate,
  onSelectGarment,
  onOpenGarmentDossier,
  onCreateGarment,
  onCreateCollection,
  onRefreshCapabilities,
  datasetWorkspace
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { theme, density, toggleTheme, toggleDensity } = useWorkspacePreferences();

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const allItems = useMemo<readonly CommandItem[]>(() => {
    const items: CommandItem[] = [];

    if (onCreateGarment) {
      items.push({
        id: 'action:new-garment',
        group: 'Quick Actions',
        label: 'Register New Owned Garment',
        detail: 'PGQ-001 · Opens owned garment registration modal',
        keywords: 'new register add create garment pgq-001 quick action',
        onSelect: () => {
          onNavigate({ moduleId: 'dataset-atelier', subModuleId: 'garment-registry' });
          onCreateGarment();
          onClose();
        }
      });
    }

    if (onCreateCollection) {
      items.push({
        id: 'action:new-collection',
        group: 'Quick Actions',
        label: 'Create New Garment Collection',
        detail: 'PGQ-001 · Group garments by season or archive rack',
        keywords: 'new create collection folder group quick action',
        onSelect: () => {
          onNavigate({ moduleId: 'dataset-atelier', subModuleId: 'garment-registry' });
          onCreateCollection();
          onClose();
        }
      });
    }

    if (onRefreshCapabilities) {
      items.push({
        id: 'action:refresh-capabilities',
        group: 'Quick Actions',
        label: 'Refresh AI Gateway & System Health',
        detail: 'Re-query /api/v1/capabilities live server posture',
        keywords: 'refresh reload capabilities health ai gateway status check',
        onSelect: () => {
          onRefreshCapabilities();
          onClose();
        }
      });
    }

    for (const mod of ADMIN_MODULE_REGISTRY) {
      items.push({
        id: `mod:${mod.id}`,
        group: 'Modules',
        label: mod.label,
        detail: mod.path,
        keywords: `${mod.label} ${mod.shortLabel} ${mod.path} ${mod.summary}`,
        onSelect: () => {
          onNavigate(
            mod.id === 'dataset-atelier'
              ? { moduleId: 'dataset-atelier', subModuleId: 'graph-workspace' }
              : { moduleId: mod.id }
          );
          onClose();
        }
      });
    }

    for (const sub of DATASET_ATELIER_SUBMODULES) {
      items.push({
        id: `sub:${sub.id}`,
        group: 'Dataset Atelier',
        label: `Dataset Atelier · ${sub.label}`,
        detail: sub.path,
        keywords: `dataset atelier pgq-001 ${sub.label} ${sub.shortLabel} ${sub.summary}`,
        onSelect: () => {
          onNavigate({ moduleId: 'dataset-atelier', subModuleId: sub.id });
          onClose();
        }
      });
    }

    if (datasetWorkspace) {
      for (const garment of datasetWorkspace.store.garments.slice(0, 60)) {
        items.push({
          id: `garment:${garment.id}`,
          group: 'Garments',
          label: `${garment.id} — ${garment.displayName}`,
          detail: `${garment.category} · ${garment.lifecycleState}`,
          keywords: `${garment.id} ${garment.displayName} ${garment.category} ${garment.subtype} ${garment.ownerReference}`,
          onSelect: () => {
            onSelectGarment?.(garment.id);
            onNavigate({ moduleId: 'dataset-atelier', subModuleId: 'garment-registry' });
            onOpenGarmentDossier?.(garment.id);
            onClose();
          }
        });
      }

      for (const col of datasetWorkspace.store.collections.slice(0, 30)) {
        items.push({
          id: `col:${col.id}`,
          group: 'Collections',
          label: col.name,
          detail: col.description || 'Dataset collection',
          keywords: `collection ${col.name} ${col.description}`,
          onSelect: () => {
            onNavigate({ moduleId: 'dataset-atelier', subModuleId: 'dataset-gallery' });
            onClose();
          }
        });
      }
    }

    items.push(
      {
        id: 'pref:theme',
        group: 'Preferences',
        label: theme === 'atelier-light' ? 'Switch to Studio Dark Theme' : 'Switch to Atelier Light Theme',
        detail: `Current: ${theme}`,
        keywords: 'theme dark light appearance color surface',
        onSelect: () => {
          toggleTheme();
          onClose();
        }
      },
      {
        id: 'pref:density',
        group: 'Preferences',
        label:
          density === 'comfortable'
            ? 'Enable Compact Table Density'
            : 'Restore Comfortable Table Density',
        detail: `Current: ${density}`,
        keywords: 'density compact comfortable table spacing layout',
        onSelect: () => {
          toggleDensity();
          onClose();
        }
      }
    );

    return items;
  }, [
    datasetWorkspace,
    theme,
    density,
    onNavigate,
    onSelectGarment,
    onOpenGarmentDossier,
    onCreateGarment,
    onCreateCollection,
    onRefreshCapabilities,
    onClose,
    toggleTheme,
    toggleDensity
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 18);
    return allItems.filter(item => item.keywords.toLowerCase().includes(q)).slice(0, 24);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (typeof e.key !== 'string') return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
    }
  };

  const renderGroupIcon = (item: CommandItem) => {
    if (item.id === 'action:refresh-capabilities') {
      return <RefreshCw className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
    }
    switch (item.group) {
      case 'Quick Actions':
        return <Plus className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
      case 'Modules':
        return <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
      case 'Dataset Atelier':
        return <Database className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
      case 'Garments':
        return <Shirt className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
      case 'Collections':
        return <FolderKanban className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />;
      case 'Preferences':
        return theme === 'atelier-light' ? (
          <Moon className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
        ) : (
          <Sun className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
        );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Administration Quick Search"
      data-testid="admin-command-bar-dialog"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/45"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-xl border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] rounded-sm shadow-2xl overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="px-3.5 py-2.5 border-b border-[var(--patroner-border)] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-[var(--patroner-ink-muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Jump to admin module, Dataset Atelier view, garment ID, or preference…"
            aria-label="Search administration modules and records"
            data-testid="admin-command-bar-input"
            className="flex-1 bg-transparent text-xs text-[var(--patroner-ink)] placeholder:text-[var(--patroner-ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="h-6 w-6 rounded-xs flex items-center justify-center text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-[360px] overflow-y-auto divide-y divide-[var(--patroner-border)]">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--patroner-ink-muted)]">
              No modules, Dataset Atelier sections, or garments match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`w-full px-4 py-2.5 text-start flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)]'
                      : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.id === 'pref:density' ? (
                      <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    ) : (
                      renderGroupIcon(item)
                    )}
                    <span className="min-w-0">
                      <span className="block text-xs font-medium truncate">{item.label}</span>
                      <span
                        className={`block font-mono text-[10px] truncate ${
                          isSelected
                            ? 'text-[var(--patroner-surface)] opacity-80'
                            : 'text-[var(--patroner-ink-muted)]'
                        }`}
                      >
                        {item.detail}
                      </span>
                    </span>
                  </span>
                  <span
                    className={`font-mono text-[10px] uppercase shrink-0 ${
                      isSelected
                        ? 'text-[var(--patroner-surface)] opacity-75'
                        : 'text-[var(--patroner-ink-muted)]'
                    }`}
                  >
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-between text-[10px] font-mono text-[var(--patroner-ink-muted)]">
          <span>↑↓ Navigate · Enter Select · Esc Close</span>
          <span>Cross-Module Search</span>
        </div>
      </div>
    </div>
  );
};
