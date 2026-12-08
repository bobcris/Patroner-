/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  FileCode2,
  GitFork,
  History,
  Scale,
  X
} from 'lucide-react';
import type { BenchmarkSplitName } from '../domain/types';
import {
  computeReviewComparison,
  getCategoryTarget,
  summarizeGarmentEvidence
} from '../domain/rules';
import { updateBenchmarkPartitions } from '../../../services/dataset-atelier/client';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import type { DatasetAtelierSubModuleId } from '../../admin/types';
import { StatusText } from '../../../design-system/workspace-primitives';

export interface GarmentDossierDrawerProps {
  readonly onOpenSubModule: (sub: DatasetAtelierSubModuleId) => void;
}

type DossierTab = 'overview' | 'e1' | 'e2' | 'e3' | 'history';

export const GarmentDossierDrawer: React.FC<GarmentDossierDrawerProps> = ({
  onOpenSubModule
}) => {
  const {
    workspace,
    dossierGarmentId,
    closeGarmentDossier,
    setSelectedGarmentId,
    setSelectedNodeId,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();

  const [activeTab, setActiveTab] = useState<DossierTab>('overview');
  const [updatingSplit, setUpdatingSplit] = useState(false);

  useEffect(() => {
    if (!dossierGarmentId) return;
    setActiveTab('overview');
  }, [dossierGarmentId]);

  useEffect(() => {
    if (!dossierGarmentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key === 'string' && e.key === 'Escape') {
        closeGarmentDossier();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dossierGarmentId, closeGarmentDossier]);

  const garment = useMemo(() => {
    if (!workspace || !dossierGarmentId) return null;
    return workspace.store.garments.find(g => g.id === dossierGarmentId) ?? null;
  }, [workspace, dossierGarmentId]);

  if (!workspace || !garment) return null;

  const { store } = workspace;
  const summary = summarizeGarmentEvidence(garment, store);
  const category = getCategoryTarget(garment.category);
  const collection = garment.collectionId
    ? store.collections.find(c => c.id === garment.collectionId) ?? null
    : null;
  const currentSplit = store.benchmarkPartitions[garment.id] ?? 'unassigned';

  const e1Photos = store.evidenceImages.filter(i => i.garmentId === garment.id);
  const patterns = store.technicalPatterns.filter(p => p.garmentId === garment.id);
  const e3Approved = patterns.filter(p => p.authorityLevel === 'E3_ORIGINAL_APPROVED');
  const aiRecons = patterns.filter(
    p => p.authorityLevel === 'AI_RECONSTRUCTION_NON_GROUND_TRUTH'
  );
  const otherPatterns = patterns.filter(
    p =>
      p.authorityLevel !== 'E3_ORIGINAL_APPROVED' &&
      p.authorityLevel !== 'AI_RECONSTRUCTION_NON_GROUND_TRUTH'
  );

  const submittedA = store.annotations
    .filter(a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-a' && a.status === 'submitted')
    .sort((a, b) => b.revision - a.revision)[0];
  const submittedB = store.annotations
    .filter(a => a.garmentId === garment.id && a.reviewerSlot === 'reviewer-b' && a.status === 'submitted')
    .sort((a, b) => b.revision - a.revision)[0];
  const reviewDiff =
    submittedA && submittedB ? computeReviewComparison(submittedA, submittedB) : null;
  const adjudication =
    store.adjudications.find(a => a.garmentId === garment.id) ?? null;

  const garmentAuditEvents = store.auditEvents.filter(
    ev =>
      ev.entityId === garment.id ||
      ev.summary.includes(garment.id)
  );

  const jumpToModule = (sub: DatasetAtelierSubModuleId) => {
    setSelectedGarmentId(garment.id);
    setSelectedNodeId(`garment:${garment.id}`);
    closeGarmentDossier();
    onOpenSubModule(sub);
  };

  const handlePartitionChange = async (split: BenchmarkSplitName) => {
    setUpdatingSplit(true);
    try {
      const res = await updateBenchmarkPartitions({
        ...store.benchmarkPartitions,
        [garment.id]: split
      });
      applyWorkspace(res.workspace);
      showNotice('info', `Assigned ${garment.id} to benchmark split "${split}".`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Partition update failed.');
    } finally {
      setUpdatingSplit(false);
    }
  };

  const readinessChecks = [
    {
      id: 'rights',
      label: 'Rights Clearance',
      passed: garment.rightsClearanceState === 'cleared-owned',
      detail: garment.rightsClearanceState
    },
    {
      id: 'e1',
      label: 'Required E1 Views (Front / Back / Detail)',
      passed: summary.missingRequiredViews.length === 0 && summary.hasE1Verified,
      detail:
        summary.missingRequiredViews.length === 0
          ? `${e1Photos.length} verified photo(s)`
          : `Missing: ${summary.missingRequiredViews.join(', ')}`
    },
    {
      id: 'e2',
      label: 'Dual Independent E2 Submissions',
      passed: summary.reviewerASubmitted && summary.reviewerBSubmitted,
      detail: `Reviewer A: ${summary.reviewerASubmitted ? 'Submitted' : 'Pending'} · Reviewer B: ${summary.reviewerBSubmitted ? 'Submitted' : 'Pending'}`
    },
    {
      id: 'adj',
      label: 'Adjudication Consensus',
      passed: summary.adjudicationStatus === 'resolved' || (summary.reviewerASubmitted && summary.reviewerBSubmitted && (reviewDiff?.conflictCount ?? 0) === 0),
      detail:
        summary.adjudicationStatus === 'resolved'
          ? 'Resolved & locked'
          : summary.adjudicationStatus === 'open'
            ? 'Open conflicts pending adjudication'
            : 'No adjudication required yet'
    },
    {
      id: 'e3',
      label: 'Original Approved E3 Pattern (Optional Reference)',
      passed: summary.hasE3OriginalApprovedPattern,
      detail: `${e3Approved.length} E3 original · ${aiRecons.length} AI recon isolated`
    }
  ];

  const tabs: readonly { readonly id: DossierTab; readonly label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'e1', label: `E1 Photos (${e1Photos.length})` },
    { id: 'e2', label: 'E2 Reviews' },
    { id: 'e3', label: `E3 Patterns (${patterns.length})` },
    { id: 'history', label: `History (${garment.history.length + garmentAuditEvents.length})` }
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Garment Detail Dossier — ${garment.displayName}`}
      data-testid="garment-dossier-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      onClick={e => {
        if (e.target === e.currentTarget) closeGarmentDossier();
      }}
    >
      <div className="w-full max-w-2xl h-full bg-[var(--patroner-surface)] text-[var(--patroner-ink)] border-s border-[var(--patroner-border)] shadow-2xl flex flex-col overflow-hidden text-start">
        {/* Dossier Header */}
        <header className="px-5 py-4 border-b border-[var(--patroner-border)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[var(--patroner-ink-muted)]">
              <span className="font-semibold text-[var(--patroner-ink)]">{garment.id}</span>
              <span aria-hidden="true">·</span>
              <span>{category.label}</span>
              <span aria-hidden="true">·</span>
              <span>v{garment.recordVersion}</span>
              <span aria-hidden="true">·</span>
              <span className="uppercase">{garment.lifecycleState}</span>
            </div>
            <h2 className="font-serif text-2xl font-semibold tracking-tight truncate">
              {garment.displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--patroner-ink-muted)]">
              <span>{garment.subtype}</span>
              <span aria-hidden="true">·</span>
              <span>Size: {garment.physicalSizeLabel || 'Unrecorded'}</span>
              {collection && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Collection: {collection.name} ({collection.code})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusText
              tone={summary.benchmarkEligible ? 'ok' : 'warn'}
              label={summary.benchmarkEligible ? 'Benchmark Eligible' : 'Incomplete'}
            />
            <button
              type="button"
              onClick={closeGarmentDossier}
              data-testid="garment-dossier-close-btn"
              aria-label="Close garment dossier"
              className="h-8 w-8 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Sub-Navigation Tabs */}
        <nav
          role="tablist"
          aria-label="Garment Dossier Sections"
          className="px-5 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center gap-1 overflow-x-auto shrink-0"
        >
          {tabs.map(tab => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`dossier-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--patroner-ink)] text-[var(--patroner-ink)]'
                    : 'border-transparent text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Scrollable Dossier Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 text-xs">
          {activeTab === 'overview' && (
            <>
              {/* Quick Module Deep-Links */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => jumpToModule('visual-capture-studio')}
                  className="h-8 px-2.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Evidence
                </button>
                <button
                  type="button"
                  onClick={() => jumpToModule('annotation-workspace')}
                  className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  Annotate E2
                </button>
                <button
                  type="button"
                  onClick={() => jumpToModule('review-adjudication')}
                  className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Adjudicate
                </button>
                <button
                  type="button"
                  onClick={() => jumpToModule('technical-pattern-vault')}
                  className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Patterns
                </button>
                <button
                  type="button"
                  onClick={() => jumpToModule('graph-workspace')}
                  className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <GitFork className="w-3.5 h-3.5" />
                  Graph
                </button>
              </div>

              {/* Readiness Checklist */}
              <section className="rounded-sm border border-[var(--patroner-border)] overflow-hidden">
                <div className="px-4 py-2.5 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] flex items-center justify-between">
                  <h3 className="font-semibold text-[var(--patroner-ink)]">
                    PGQ-001 Qualification Readiness Checklist
                  </h3>
                  <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                    {summary.blockers.length} blocker{summary.blockers.length === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="divide-y divide-[var(--patroner-border)]">
                  {readinessChecks.map(check => (
                    <li
                      key={check.id}
                      className="px-4 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        {check.passed ? (
                          <CheckCircle2
                            className="w-4 h-4 text-[var(--patroner-status-ok-ink)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className="w-4 h-4 text-[var(--patroner-status-warn-ink)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--patroner-ink)]">{check.label}</p>
                          <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                            {check.detail}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          check.passed
                            ? 'text-[var(--patroner-status-ok-ink)]'
                            : 'text-[var(--patroner-ink-muted)]'
                        }`}
                      >
                        {check.passed ? 'VERIFIED' : 'PENDING'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Provenance & Benchmark Partition */}
              <section className="rounded-sm border border-[var(--patroner-border)] p-4 space-y-3">
                <h3 className="font-semibold text-[var(--patroner-ink)]">
                  Ownership Provenance &amp; Benchmark Split
                </h3>
                <dl className="divide-y divide-[var(--patroner-border)]">
                  <div className="py-2 flex items-baseline justify-between gap-3">
                    <dt className="text-[var(--patroner-ink-muted)]">Ownership Basis</dt>
                    <dd className="font-mono">{garment.ownershipBasis}</dd>
                  </div>
                  <div className="py-2 flex items-baseline justify-between gap-3">
                    <dt className="text-[var(--patroner-ink-muted)]">Physical Rack / Owner Ref</dt>
                    <dd className="font-mono">{garment.ownerReference || 'Not specified'}</dd>
                  </div>
                  <div className="py-2 flex items-baseline justify-between gap-3">
                    <dt className="text-[var(--patroner-ink-muted)]">Rights Clearance</dt>
                    <dd className="font-mono">{garment.rightsClearanceState}</dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <dt className="text-[var(--patroner-ink-muted)]">
                      Garment-Level Benchmark Split
                    </dt>
                    <dd>
                      <select
                        aria-label={`Benchmark split for ${garment.id}`}
                        disabled={updatingSplit}
                        value={currentSplit}
                        onChange={e =>
                          void handlePartitionChange(e.target.value as BenchmarkSplitName)
                        }
                        className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-xs"
                      >
                        <option value="unassigned">unassigned</option>
                        <option value="development">development</option>
                        <option value="qualification">qualification</option>
                        <option value="holdout">holdout</option>
                      </select>
                    </dd>
                  </div>
                </dl>
                {garment.ownershipNotes && (
                  <p className="pt-2 border-t border-[var(--patroner-border)] text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
                    {garment.ownershipNotes}
                  </p>
                )}
              </section>
            </>
          )}

          {activeTab === 'e1' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[var(--patroner-ink-muted)]">
                  Originals preserved intact · Previews EXIF-stripped · Required views:{' '}
                  <span className="font-mono text-[var(--patroner-ink)]">front, back, detail</span>
                </p>
                <button
                  type="button"
                  onClick={() => jumpToModule('visual-capture-studio')}
                  className="text-xs font-medium underline underline-offset-4 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  Upload E1 <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {e1Photos.length === 0 ? (
                <div className="p-8 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-center space-y-2">
                  <Camera className="w-6 h-6 mx-auto opacity-45" />
                  <p className="font-medium">No E1 Photographs Captured Yet</p>
                  <button
                    type="button"
                    onClick={() => jumpToModule('visual-capture-studio')}
                    className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
                  >
                    Open Visual Capture Studio
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {e1Photos.map(img => (
                    <div
                      key={img.id}
                      className="rounded-xs border border-[var(--patroner-border)] overflow-hidden bg-[var(--patroner-surface)]"
                    >
                      <img
                        src={img.previewUrl}
                        alt={`${garment.displayName} — ${img.viewType}`}
                        className="w-full h-40 object-cover bg-[var(--patroner-surface-muted)]"
                      />
                      <div className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="uppercase font-semibold">{img.viewType}</span>
                          <span className="text-[var(--patroner-ink-muted)]">
                            {img.width}×{img.height}px
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate">
                          {img.originalFileName}
                        </p>
                        <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                          SHA-256: {img.originalSha256.slice(0, 16)}… · {img.rightsDeclaration}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'e2' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-1">
                  <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    Reviewer A Slot
                  </p>
                  <p className="font-semibold">
                    {submittedA ? `Submitted (Rev ${submittedA.revision})` : 'Not Submitted'}
                  </p>
                  {submittedA && (
                    <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                      {submittedA.reviewerName}
                    </p>
                  )}
                </div>
                <div className="p-3.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-1">
                  <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    Reviewer B Slot
                  </p>
                  <p className="font-semibold">
                    {submittedB ? `Submitted (Rev ${submittedB.revision})` : 'Not Submitted'}
                  </p>
                  {submittedB && (
                    <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                      {submittedB.reviewerName}
                    </p>
                  )}
                </div>
              </div>

              {reviewDiff ? (
                <div className="rounded-sm border border-[var(--patroner-border)] p-4 space-y-2">
                  <h3 className="font-semibold">Dual Independent Review Comparison</h3>
                  <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
                    <span className="text-[var(--patroner-status-ok-ink)]">
                      Agreed: {reviewDiff.agreedCount}
                    </span>
                    <span className="text-[var(--patroner-status-warn-ink)]">
                      Conflicts: {reviewDiff.conflictCount}
                    </span>
                    <span className="text-[var(--patroner-ink-muted)]">
                      Missing: {reviewDiff.missingCount}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-[var(--patroner-ink-muted)]">
                  Dual-reviewer comparison unlocks once both Reviewer A and Reviewer B independently
                  submit their taxonomy annotations.
                </p>
              )}

              <div className="rounded-sm border border-[var(--patroner-border)] p-4 space-y-1.5">
                <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                  Adjudication Status
                </p>
                <p className="font-semibold">
                  {adjudication
                    ? adjudication.status === 'resolved'
                      ? `Resolved by ${adjudication.adjudicatorName ?? 'Adjudicator'} (${adjudication.resolvedAt ? adjudication.resolvedAt.slice(0, 10) : 'recorded'})`
                      : `Open adjudication (${adjudication.disagreementCount} disagreement(s))`
                    : 'No adjudication record yet'}
                </p>
                {adjudication?.summaryJustification && (
                  <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                    {adjudication.summaryJustification}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => jumpToModule('annotation-workspace')}
                  className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
                >
                  Open Annotation Workspace
                </button>
                <button
                  type="button"
                  onClick={() => jumpToModule('review-adjudication')}
                  className="px-3 py-1.5 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
                >
                  Open Adjudication
                </button>
              </div>
            </div>
          )}

          {activeTab === 'e3' && (
            <div className="space-y-4">
              <div className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] text-[var(--patroner-ink-muted)]">
                Authority separation enforced: Original Approved E3 Patterns are strictly isolated
                from AI Reconstructions.{' '}
                <span className="font-mono text-[var(--patroner-ink)]">
                  externalCadInteroperabilityVerified: false · isCertified: false
                </span>
              </div>

              {patterns.length === 0 ? (
                <div className="p-8 rounded-sm border border-[var(--patroner-border)] text-center space-y-2">
                  <FileCode2 className="w-6 h-6 mx-auto opacity-45" />
                  <p className="font-medium">No Technical Patterns Attached</p>
                  <button
                    type="button"
                    onClick={() => jumpToModule('technical-pattern-vault')}
                    className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
                  >
                    Open Technical Pattern Vault
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    { title: 'E3 Original Approved Ground Truth', list: e3Approved },
                    { title: 'AI Reconstructions (Non-Ground-Truth)', list: aiRecons },
                    { title: 'Other / Unverified Patterns', list: otherPatterns }
                  ]
                    .filter(group => group.list.length > 0)
                    .map(group => (
                      <section
                        key={group.title}
                        className="rounded-sm border border-[var(--patroner-border)] overflow-hidden"
                      >
                        <div className="px-3.5 py-2 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] font-semibold">
                          {group.title} ({group.list.length})
                        </div>
                        <ul className="divide-y divide-[var(--patroner-border)]">
                          {group.list.map(pat => (
                            <li key={pat.id} className="p-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-medium truncate">{pat.originalFileName}</p>
                                <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                                  {pat.sourceFormat.toUpperCase()} · {pat.classification} · SHA-256:{' '}
                                  {pat.sha256 ? `${pat.sha256.slice(0, 12)}…` : 'metadata-only'}
                                </p>
                              </div>
                              <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                                {pat.approvalState}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-4">
              <section className="rounded-sm border border-[var(--patroner-border)] overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] font-semibold flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  Metadata Revisions ({garment.history.length})
                </div>
                {garment.history.length === 0 ? (
                  <p className="p-4 text-[var(--patroner-ink-muted)]">
                    Initial record version v{garment.recordVersion} created at{' '}
                    <span className="font-mono">{garment.createdAt.slice(0, 19).replace('T', ' ')}</span>.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--patroner-border)]">
                    {garment.history.map(rev => (
                      <li key={rev.id} className="p-3 space-y-0.5">
                        <div className="flex items-center justify-between font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                          <span>v{rev.version} · {rev.actor}</span>
                          <span>{rev.timestamp.slice(0, 19).replace('T', ' ')}</span>
                        </div>
                        <p>{rev.summary}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-sm border border-[var(--patroner-border)] overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] font-semibold">
                  Garment Audit Events ({garmentAuditEvents.length})
                </div>
                {garmentAuditEvents.length === 0 ? (
                  <p className="p-4 text-[var(--patroner-ink-muted)]">
                    No garment-scoped audit events recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--patroner-border)] max-h-64 overflow-y-auto">
                    {garmentAuditEvents.map(ev => (
                      <li key={ev.id} className="p-3 flex items-baseline justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)] me-2">
                            {ev.eventType}
                          </span>
                          <span>{ev.summary}</span>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                          {ev.actor}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
