/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Columns,
  Eye,
  FileCode2,
  Plus,
  Search,
  X
} from 'lucide-react';
import type { GarmentRecord } from '../domain/types';
import {
  PGQ_001_CATEGORY_TARGETS,
  getCategoryTarget,
  summarizeGarmentEvidence
} from '../domain/rules';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import type { DatasetAtelierSubModuleId } from '../../admin/types';

export const DatasetGalleryView: React.FC<{
  readonly onOpenSubModule: (sub: DatasetAtelierSubModuleId) => void;
}> = ({ onOpenSubModule }) => {
  const {
    workspace,
    setSelectedGarmentId,
    setSelectedNodeId,
    setCreateGarmentModalOpen,
    openGarmentDossier,
    comparisonGarmentIds,
    toggleComparisonGarment,
    clearComparison
  } = useDatasetAtelier();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [collectionFilter, setCollectionFilter] = useState('all');
  const [rightsFilter, setRightsFilter] = useState('all');
  const [readinessFilter, setReadinessFilter] = useState<'all' | 'eligible' | 'needs-work'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'id' | 'photos'>('newest');
  const [quickPreviewGarment, setQuickPreviewGarment] = useState<GarmentRecord | null>(null);
  const [showCompareDrawer, setShowCompareDrawer] = useState(false);

  const items = useMemo(() => {
    if (!workspace) return [];
    const active = workspace.store.garments.filter(g => g.lifecycleState === 'active');
    const filtered = active.filter(g => {
      if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
      if (collectionFilter !== 'all') {
        if (collectionFilter === '__none__' && g.collectionId !== null) return false;
        if (collectionFilter !== '__none__' && g.collectionId !== collectionFilter) return false;
      }
      if (rightsFilter !== 'all' && g.rightsClearanceState !== rightsFilter) return false;
      const summary = summarizeGarmentEvidence(g, workspace.store);
      if (readinessFilter === 'eligible' && !summary.benchmarkEligible) return false;
      if (readinessFilter === 'needs-work' && summary.benchmarkEligible) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return `${g.id} ${g.displayName} ${g.subtype}`.toLowerCase().includes(q);
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'id') return a.id.localeCompare(b.id);
      if (sortBy === 'photos') {
        const countA = workspace.store.evidenceImages.filter(i => i.garmentId === a.id).length;
        const countB = workspace.store.evidenceImages.filter(i => i.garmentId === b.id).length;
        return countB - countA;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [workspace, categoryFilter, collectionFilter, rightsFilter, readinessFilter, query, sortBy]);

  if (!workspace) return null;

  const comparedGarments = comparisonGarmentIds
    .map(id => workspace.store.garments.find(g => g.id === id))
    .filter((g): g is GarmentRecord => Boolean(g));

  return (
    <div data-testid="dataset-gallery-view" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            PGQ-001 · Visual Garment Index
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">Dataset Gallery</h1>
        </div>
        <div className="flex items-center gap-2">
          {comparedGarments.length >= 2 && (
            <button
              type="button"
              data-testid="open-comparison-drawer-btn"
              onClick={() => setShowCompareDrawer(true)}
              className="h-9 px-3 rounded-xs border border-[var(--patroner-ink)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Columns className="w-3.5 h-3.5" />
              Compare ({comparedGarments.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="h-9 px-3.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Garment
          </button>
        </div>
      </header>

      {/* Compact Filter Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--patroner-ink-muted)]" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter garments by name, ID, subtype…"
            className="w-full h-9 ps-8 pe-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
          />
        </div>

        <select
          aria-label="Filter gallery by category"
          value={categoryFilter}
          onChange={e => setCategoryFilter(e.target.value)}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="all">All Categories</option>
          {PGQ_001_CATEGORY_TARGETS.map(c => (
            <option key={c.category} value={c.category}>
              {c.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter gallery by collection"
          value={collectionFilter}
          onChange={e => setCollectionFilter(e.target.value)}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="all">All Collections</option>
          <option value="__none__">Unassigned Collection</option>
          {workspace.store.collections.map(col => (
            <option key={col.id} value={col.id}>
              {col.name} ({col.code})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter gallery by rights clearance"
          value={rightsFilter}
          onChange={e => setRightsFilter(e.target.value)}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="all">All Rights States</option>
          <option value="cleared-owned">Cleared — Owned</option>
          <option value="pending-verification">Pending Verification</option>
          <option value="restricted">Restricted</option>
          <option value="unknown">Unknown</option>
        </select>

        <select
          aria-label="Filter gallery by readiness"
          value={readinessFilter}
          onChange={e =>
            setReadinessFilter(e.target.value as 'all' | 'eligible' | 'needs-work')
          }
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="all">All Readiness States</option>
          <option value="eligible">Benchmark Eligible</option>
          <option value="needs-work">Incomplete / Needs Review</option>
        </select>

        <select
          aria-label="Sort gallery"
          value={sortBy}
          onChange={e => setSortBy(e.target.value as 'newest' | 'id' | 'photos')}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="newest">Sort: Newest</option>
          <option value="id">Sort: Garment ID</option>
          <option value="photos">Sort: Most E1 Photos</option>
        </select>

        <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)] ms-auto">
          {items.length} shown
        </span>
      </div>

      {/* Visual Gallery Grid */}
      {items.length === 0 ? (
        <div className="p-12 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center space-y-2.5">
          <Camera className="w-8 h-8 mx-auto text-[var(--patroner-ink-muted)] opacity-45" />
          <h2 className="font-serif text-xl font-semibold">No Matching Owned Garments</h2>
          <p className="text-xs text-[var(--patroner-ink-muted)] max-w-md mx-auto">
            Register real physical workshop garments and capture Front, Back, and Detail photos to
            build PGQ-001 visually.
          </p>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="mt-1 px-4 py-2 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium cursor-pointer"
          >
            + Register Garment
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map(garment => {
            const summary = summarizeGarmentEvidence(garment, workspace.store);
            const imgs = workspace.store.evidenceImages.filter(i => i.garmentId === garment.id);
            const primary = imgs.find(i => i.viewType === 'front') ?? imgs[0] ?? null;
            const cat = getCategoryTarget(garment.category);
            const isCompared = comparisonGarmentIds.includes(garment.id);

            return (
              <article
                key={garment.id}
                data-testid={`gallery-card-${garment.id}`}
                className={`rounded-sm border bg-[var(--patroner-surface)] overflow-hidden flex flex-col transition-shadow hover:shadow-sm ${
                  isCompared
                    ? 'border-[var(--patroner-ink)] ring-1 ring-[var(--patroner-ink)]'
                    : 'border-[var(--patroner-border)]'
                }`}
              >
                {/* Dominant Visual Frame */}
                <div className="relative aspect-[4/3] bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] overflow-hidden group">
                  {primary ? (
                    <img
                      src={primary.previewUrl}
                      alt={garment.displayName}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[var(--patroner-ink-muted)]">
                      <Camera className="w-7 h-7 opacity-40" />
                      <span className="text-[10px] font-mono uppercase">No E1 Photo</span>
                    </div>
                  )}

                  <span className="absolute top-2 start-2 px-2 py-0.5 text-[10px] font-mono font-semibold bg-[var(--patroner-chrome-bg)]/85 text-[var(--patroner-chrome-ink)] rounded-xs">
                    {cat.shortLabel}
                  </span>

                  <div className="absolute top-2 end-2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openGarmentDossier(garment.id)}
                      aria-label={`Open full dossier for ${garment.displayName}`}
                      title="Open Garment Detail Dossier"
                      className="h-7 w-7 rounded-xs bg-[var(--patroner-surface)]/90 border border-[var(--patroner-border)] flex items-center justify-center text-[var(--patroner-ink)] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleComparisonGarment(garment.id)}
                      aria-pressed={isCompared}
                      title="Select for side-by-side comparison"
                      className={`h-7 px-2 rounded-xs border text-[10px] font-mono cursor-pointer ${
                        isCompared
                          ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                          : 'bg-[var(--patroner-surface)]/90 text-[var(--patroner-ink)] border-[var(--patroner-border)]'
                      }`}
                    >
                      {isCompared ? 'Selected' : 'Compare'}
                    </button>
                  </div>
                </div>

                {/* Minimal Card Footer */}
                <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                        {garment.id}
                      </span>
                      {summary.benchmarkEligible && (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-[var(--patroner-status-ok-ink)] shrink-0"
                          aria-label="Benchmark Eligible"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => openGarmentDossier(garment.id)}
                      className="text-start block w-full hover:underline underline-offset-2 cursor-pointer"
                    >
                      <h2 className="text-xs font-semibold truncate">{garment.displayName}</h2>
                    </button>
                    <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate">
                      {garment.subtype}
                    </p>
                  </div>

                  {/* Unboxed Typographic E1/E2/E3 Summary */}
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--patroner-border)]">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
                      <span
                        className={
                          summary.hasE1Verified
                            ? 'text-[var(--patroner-status-ok-ink)] font-semibold'
                            : 'text-[var(--patroner-ink-muted)]'
                        }
                      >
                        E1 {summary.evidenceCount}
                      </span>
                      <span aria-hidden="true" className="text-[var(--patroner-border)]">
                        ·
                      </span>
                      <span
                        className={
                          summary.hasE2HumanGroundTruth
                            ? 'text-[var(--patroner-status-ok-ink)] font-semibold'
                            : 'text-[var(--patroner-ink-muted)]'
                        }
                      >
                        E2 {summary.hasE2HumanGroundTruth ? 'OK' : '—'}
                      </span>
                      <span aria-hidden="true" className="text-[var(--patroner-border)]">
                        ·
                      </span>
                      <span
                        className={
                          summary.hasE3OriginalApprovedPattern
                            ? 'text-[var(--patroner-status-ok-ink)] font-semibold'
                            : 'text-[var(--patroner-ink-muted)]'
                        }
                      >
                        E3 {summary.hasE3OriginalApprovedPattern ? 'OK' : '—'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGarmentId(garment.id);
                          setSelectedNodeId(`garment:${garment.id}`);
                          onOpenSubModule('visual-capture-studio');
                        }}
                        className="p-1 rounded-xs hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                        title="Evidence Studio"
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGarmentId(garment.id);
                          onOpenSubModule('annotation-workspace');
                        }}
                        className="p-1 rounded-xs hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                        title="Annotation Workspace"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGarmentId(garment.id);
                          onOpenSubModule('technical-pattern-vault');
                        }}
                        className="p-1 rounded-xs hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                        title="Pattern Vault"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Preview Modal */}
      {quickPreviewGarment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Garment Quick Preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-2xl rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                  {quickPreviewGarment.id}
                </p>
                <h2 className="font-serif text-xl font-semibold">
                  {quickPreviewGarment.displayName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setQuickPreviewGarment(null)}
                className="h-8 w-8 rounded-xs flex items-center justify-center hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {workspace.store.evidenceImages
                  .filter(i => i.garmentId === quickPreviewGarment.id)
                  .map(img => (
                    <div
                      key={img.id}
                      className="rounded-xs border border-[var(--patroner-border)] overflow-hidden bg-[var(--patroner-surface-muted)]"
                    >
                      <img
                        src={img.previewUrl}
                        alt={img.viewType}
                        className="w-full h-36 object-cover"
                      />
                      <p className="px-2 py-1 text-[10px] font-mono uppercase">{img.viewType}</p>
                    </div>
                  ))}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGarmentId(quickPreviewGarment.id);
                    setQuickPreviewGarment(null);
                    onOpenSubModule('visual-capture-studio');
                  }}
                  className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium cursor-pointer"
                >
                  Open in Evidence Studio
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-Side Garment Comparison Modal */}
      {showCompareDrawer && comparedGarments.length >= 2 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Side-by-Side Garment Comparison"
          data-testid="garment-comparison-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
              <h2 className="font-serif text-xl font-semibold">
                Side-by-Side Garment Comparison ({comparedGarments.length})
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearComparison();
                    setShowCompareDrawer(false);
                  }}
                  className="px-2.5 py-1 rounded-xs border border-[var(--patroner-border)] text-xs cursor-pointer"
                >
                  Clear Selection
                </button>
                <button
                  type="button"
                  onClick={() => setShowCompareDrawer(false)}
                  className="h-8 w-8 rounded-xs flex items-center justify-center hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {comparedGarments.map(g => {
                const summary = summarizeGarmentEvidence(g, workspace.store);
                const primary = workspace.store.evidenceImages.find(i => i.garmentId === g.id);
                return (
                  <div
                    key={g.id}
                    className="rounded-xs border border-[var(--patroner-border)] overflow-hidden"
                  >
                    <div className="h-44 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] flex items-center justify-center">
                      {primary ? (
                        <img
                          src={primary.previewUrl}
                          alt={g.displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Camera className="w-6 h-6 opacity-40" />
                      )}
                    </div>
                    <div className="p-3 space-y-2">
                      <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                        {g.id}
                      </p>
                      <p className="font-semibold">{g.displayName}</p>
                      <p className="text-[var(--patroner-ink-muted)]">{g.subtype}</p>
                      <dl className="divide-y divide-[var(--patroner-border)] text-[11px] pt-1">
                        <div className="py-1 flex justify-between">
                          <dt className="text-[var(--patroner-ink-muted)]">Category</dt>
                          <dd>{getCategoryTarget(g.category).label}</dd>
                        </div>
                        <div className="py-1 flex justify-between">
                          <dt className="text-[var(--patroner-ink-muted)]">E1 Photos</dt>
                          <dd className="font-mono">{summary.evidenceCount}</dd>
                        </div>
                        <div className="py-1 flex justify-between">
                          <dt className="text-[var(--patroner-ink-muted)]">E2 Ground Truth</dt>
                          <dd className="font-mono">
                            {summary.hasE2HumanGroundTruth ? 'Locked' : 'Pending'}
                          </dd>
                        </div>
                        <div className="py-1 flex justify-between">
                          <dt className="text-[var(--patroner-ink-muted)]">E3 Pattern</dt>
                          <dd className="font-mono">
                            {summary.hasE3OriginalApprovedPattern ? 'Original Approved' : 'None'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
