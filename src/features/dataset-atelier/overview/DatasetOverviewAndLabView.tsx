/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  History,
  RefreshCw,
  ShieldCheck,
  Target,
  ArrowRight
} from 'lucide-react';
import type { BenchmarkSplitName } from '../domain/types';
import {
  summarizeGarmentEvidence,
  validateBenchmarkPartitions
} from '../domain/rules';
import { computeDatasetIntelligence } from '../domain/intelligence';
import {
  compareDatasetSnapshots,
  computeCategorySplitMatrix,
  proposeStratifiedPartitions,
  type StratifiedPartitionProposal
} from '../domain/benchmark-ops';
import {
  createDatasetSnapshot,
  getExportManifestUrl,
  updateBenchmarkPartitions,
  verifyDatasetDiskIntegrity
} from '../../../services/dataset-atelier/client';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import type { DatasetAtelierSubModuleId } from '../../admin/types';

// ============================================================================
// Dataset Overview, PGQ-001 Targets, Disk Integrity Verification & Audit Log
// ============================================================================

export const DatasetOverviewAndIntegrityView: React.FC<{
  readonly onOpenSubModule: (sub: DatasetAtelierSubModuleId) => void;
}> = ({ onOpenSubModule }) => {
  const { workspace, applyWorkspace, showNotice, setCreateGarmentModalOpen } =
    useDatasetAtelier();
  const [verifying, setVerifying] = useState(false);

  if (!workspace) return null;

  const { store, integrity, securityPosture } = workspace;
  const intelligence = computeDatasetIntelligence(store);

  const handleVerifyDisk = async () => {
    setVerifying(true);
    try {
      const res = await verifyDatasetDiskIntegrity();
      applyWorkspace(res.workspace);
      showNotice(
        res.workspace.integrity.brokenReferenceCount === 0 ? 'success' : 'warning',
        `Verified binary files & SHA-256 digests on disk (${res.workspace.integrity.brokenReferenceCount} broken reference(s)).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Disk verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div data-testid="dataset-integrity-overview-view" className="space-y-6 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            {store.dataset.id} · Version {store.dataset.version} · {workspace.storageMode}
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">
            {store.dataset.name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={verifying}
            data-testid="verify-disk-integrity-btn"
            onClick={() => void handleVerifyDisk()}
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying Disk…' : 'Verify Digests on Disk'}
          </button>
          <a
            href={getExportManifestUrl()}
            data-testid="export-manifest-link"
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)]"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Manifest
          </a>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="h-9 px-3.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium cursor-pointer"
          >
            + Register Garment
          </button>
        </div>
      </header>

      {/* Honest KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-[var(--patroner-border)] border border-[var(--patroner-border)] rounded-sm overflow-hidden">
        <div className="p-4 bg-[var(--patroner-surface)]">
          <p className="text-[11px] text-[var(--patroner-ink-muted)]">Active Garments</p>
          <p className="font-mono text-xl font-semibold tabular-nums">
            {integrity.activeGarments} / {integrity.targetGarments}
          </p>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
            PGQ-001 target: 70
          </p>
        </div>
        <div className="p-4 bg-[var(--patroner-surface)]">
          <p className="text-[11px] text-[var(--patroner-ink-muted)]">E1 Photographs</p>
          <p className="font-mono text-xl font-semibold tabular-nums">
            {integrity.totalEvidenceImages}
          </p>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
            Target: {integrity.targetMinImages}–{integrity.targetMaxImages}
          </p>
        </div>
        <div className="p-4 bg-[var(--patroner-surface)]">
          <p className="text-[11px] text-[var(--patroner-ink-muted)]">E2 Locked Ground Truth</p>
          <p className="font-mono text-xl font-semibold tabular-nums">
            {integrity.garmentsWithIndependentAnnotations}
          </p>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
            Open adj.: {integrity.garmentsRequiringAdjudication}
          </p>
        </div>
        <div className="p-4 bg-[var(--patroner-surface)]">
          <p className="text-[11px] text-[var(--patroner-ink-muted)]">E3 Original Patterns</p>
          <p className="font-mono text-xl font-semibold tabular-nums">
            {integrity.garmentsWithOriginalApprovedPatterns}
          </p>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
            AI recon isolated
          </p>
        </div>
        <div className="p-4 bg-[var(--patroner-surface)]">
          <p className="text-[11px] text-[var(--patroner-ink-muted)]">Qualification</p>
          <p className="font-mono text-sm font-semibold text-[var(--patroner-status-warn-ink)] mt-1">
            NOT ESTABLISHED
          </p>
          <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
            Eligible: {integrity.garmentsEligibleForBenchmark}
          </p>
        </div>
      </div>

      {/* Category Progress vs PGQ-001 Targets + Integrity Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold">PGQ-001 Category Targets</h2>
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                Operational collection targets (70 owned garments · 3–5 photos each)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSubModule('graph-workspace')}
              className="text-xs font-medium underline underline-offset-4 cursor-pointer inline-flex items-center gap-1"
            >
              Open Graph <ArrowRight className="w-3 h-3 rtl:rotate-180" />
            </button>
          </div>
          <div className="space-y-2.5 text-xs">
            {integrity.categoryProgress.map(cat => {
              const pct = Math.min(100, Math.round((cat.current / Math.max(1, cat.target)) * 100));
              return (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-sans font-medium text-[var(--patroner-ink)]">
                      {cat.label}
                    </span>
                    <span className="tabular-nums text-[var(--patroner-ink-muted)]">
                      {cat.current} / {cat.target}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-[var(--patroner-ink)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-5 space-y-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              Dataset Integrity &amp; Health
            </h2>
            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              {integrity.verifiedFilesOnDisk ? 'Disk Verified' : 'Metadata Check'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
              <span className="text-[var(--patroner-ink-muted)] block text-[10px]">
                DUPLICATE DIGESTS
              </span>
              <strong>{integrity.duplicateDigestCount}</strong>
            </div>
            <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
              <span className="text-[var(--patroner-ink-muted)] block text-[10px]">
                BROKEN REFERENCES
              </span>
              <strong>{integrity.brokenReferenceCount}</strong>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
              Active Findings ({integrity.issues.length})
            </p>
            {integrity.issues.length === 0 ? (
              <p className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink-muted)]">
                0 structural integrity defects detected.
              </p>
            ) : (
              <ul className="max-h-48 overflow-y-auto space-y-1.5">
                {integrity.issues.map(issue => (
                  <li
                    key={issue.id}
                    className={`p-2.5 rounded-xs border text-[11px] ${
                      issue.severity === 'error'
                        ? 'bg-[var(--patroner-status-err-bg)] border-[var(--patroner-status-err-border)] text-[var(--patroner-status-err-ink)]'
                        : issue.severity === 'warning'
                          ? 'bg-[var(--patroner-status-warn-bg)] border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)]'
                          : 'bg-[var(--patroner-surface-muted)] border-[var(--patroner-border)]'
                    }`}
                  >
                    <p className="font-medium">{issue.message}</p>
                    <p className="opacity-85 mt-0.5">{issue.recommendedAction}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Dataset Intelligence Analytics (Strictly Computed From Real Records) */}
      <section
        data-testid="dataset-intelligence-panel"
        className="rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-5 space-y-4 text-xs"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-[var(--patroner-border)]">
          <div>
            <h2 className="font-serif text-lg font-semibold">Dataset Intelligence &amp; Readiness Funnel</h2>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              Live E1/E2/E3 pipeline progression, rights clearance, inter-reviewer agreement, and split balance computed directly from persisted records
            </p>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            {intelligence.activeGarmentCount} active garment{intelligence.activeGarmentCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* E1 -> E2 -> E3 Readiness Funnel */}
          <div className="xl:col-span-6 space-y-2.5">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Evidence Progression Funnel
            </p>
            {intelligence.funnel.map(stage => (
              <div key={stage.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--patroner-ink)]">{stage.label}</span>
                  <span className="font-mono tabular-nums text-[var(--patroner-ink-muted)]">
                    {stage.count} ({stage.pctOfActive}%)
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-[var(--patroner-ink)] transition-all"
                    style={{ width: `${stage.pctOfActive}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Rights Clearance + Inter-Reviewer Agreement + Split Balance */}
          <div className="xl:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                Rights Clearance Breakdown
              </p>
              <dl className="divide-y divide-[var(--patroner-border)] text-[11px]">
                {intelligence.rightsBreakdown.map(item => (
                  <div key={item.state} className="py-1 flex items-center justify-between gap-2">
                    <dt className="text-[var(--patroner-ink-muted)] truncate">{item.label}</dt>
                    <dd className="font-mono tabular-nums font-semibold text-[var(--patroner-ink)]">
                      {item.count}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="p-3.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                Inter-Reviewer Agreement (E2)
              </p>
              <p className="font-mono tabular-nums text-lg font-semibold text-[var(--patroner-ink)]">
                {intelligence.reviewerAgreement.agreementRatePct !== null
                  ? `${intelligence.reviewerAgreement.agreementRatePct}%`
                  : 'N/A'}
              </p>
              <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
                {intelligence.reviewerAgreement.dualReviewedGarments === 0
                  ? '0 garments have dual submitted reviews yet.'
                  : `${intelligence.reviewerAgreement.dualReviewedGarments} dual-reviewed · ${intelligence.reviewerAgreement.agreedFields} agreed · ${intelligence.reviewerAgreement.conflictFields} conflicts`}
              </p>
              <div className="pt-2 border-t border-[var(--patroner-border)] font-mono text-[10px] text-[var(--patroner-ink-muted)] flex flex-wrap gap-x-3 gap-y-1">
                <span>Dev: {intelligence.splitDistribution.development}</span>
                <span>Qual: {intelligence.splitDistribution.qualification}</span>
                <span>Holdout: {intelligence.splitDistribution.holdout}</span>
                <span>Unassigned: {intelligence.splitDistribution.unassigned}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Audit Trail & Persistence Security Disclosure */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start text-xs">
        <section className="xl:col-span-7 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-5 space-y-3">
          <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
            <History className="w-4 h-4" />
            Dataset Atelier Audit Trail ({store.auditEvents.length})
          </h2>
          {store.auditEvents.length === 0 ? (
            <p className="text-[var(--patroner-ink-muted)]">
              No operational events recorded yet. Actions on garments, E1 uploads, E2 reviews,
              adjudications, and snapshots are logged here automatically.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--patroner-border)] max-h-56 overflow-y-auto">
              {store.auditEvents.slice(0, 25).map(ev => (
                <li key={ev.id} className="py-2 flex items-baseline justify-between gap-3">
                  <div>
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

        <section className="xl:col-span-5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-5 space-y-2.5">
          <h2 className="font-serif text-lg font-semibold">Storage &amp; Security Posture</h2>
          <p className="text-[var(--patroner-ink-muted)] leading-relaxed">
            {securityPosture.disclosure}
          </p>
          <dl className="divide-y divide-[var(--patroner-border)] font-mono text-[11px] pt-1">
            <div className="py-1.5 flex justify-between">
              <dt className="text-[var(--patroner-ink-muted)]">storageMode</dt>
              <dd>{workspace.storageMode}</dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-[var(--patroner-ink-muted)]">authenticationImplemented</dt>
              <dd>{String(securityPosture.authenticationImplemented)}</dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-[var(--patroner-ink-muted)]">serverEnforcedRbac</dt>
              <dd>{String(securityPosture.serverEnforcedRbac)}</dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-[var(--patroner-ink-muted)]">postgresRlsActive</dt>
              <dd>{String(Boolean(securityPosture.postgresRlsActive))}</dd>
            </div>
            <div className="py-1.5 flex justify-between">
              <dt className="text-[var(--patroner-ink-muted)]">secureMultiUserReviewerIsolation</dt>
              <dd>{String(securityPosture.secureMultiUserReviewerIsolation)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// Benchmark Laboratory — Garment-Level Partitioning & Immutable Snapshots
// ============================================================================

export const BenchmarkLaboratoryView: React.FC = () => {
  const { workspace, applyWorkspace, openGarmentDossier, showNotice } = useDatasetAtelier();
  const [snapshotLabel, setSnapshotLabel] = useState('PGQ-001 Checkpoint');
  const [snapshotNotes, setSnapshotNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [proposal, setProposal] = useState<StratifiedPartitionProposal | null>(null);
  const [applyingProposal, setApplyingProposal] = useState(false);
  const [compareOlderId, setCompareOlderId] = useState('');
  const [compareNewerId, setCompareNewerId] = useState('');

  if (!workspace) return null;

  const { store, integrity } = workspace;
  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');
  const partValidation = validateBenchmarkPartitions(store, store.benchmarkPartitions);
  const categoryMatrix = computeCategorySplitMatrix(store);

  const olderSnap =
    store.snapshots.find(s => s.id === compareOlderId) ??
    store.snapshots[store.snapshots.length - 1] ??
    null;
  const newerSnap =
    store.snapshots.find(s => s.id === compareNewerId) ?? store.snapshots[0] ?? null;
  const snapshotDiff =
    store.snapshots.length >= 2 && olderSnap && newerSnap && olderSnap.id !== newerSnap.id
      ? compareDatasetSnapshots(olderSnap, newerSnap)
      : null;

  const handlePreviewStratified = () => {
    const nextProposal = proposeStratifiedPartitions(store);
    setProposal(nextProposal);
    if (nextProposal.proposedChanges.length === 0) {
      showNotice(
        'info',
        `No unassigned benchmark-eligible garments to stratify (${nextProposal.skippedIneligibleCount} ineligible, ${nextProposal.preservedExistingCount} already assigned).`
      );
    }
  };

  const handleApplyProposal = async () => {
    if (!proposal || proposal.proposedChanges.length === 0) return;
    setApplyingProposal(true);
    try {
      const res = await updateBenchmarkPartitions(proposal.proposedAssignments);
      applyWorkspace(res.workspace);
      setProposal(null);
      showNotice(
        'success',
        `Applied stratified 60/20/20 split to ${proposal.proposedChanges.length} eligible garment(s).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Stratified split apply failed.');
    } finally {
      setApplyingProposal(false);
    }
  };

  const handlePartitionChange = async (garmentId: string, split: BenchmarkSplitName) => {
    try {
      const nextMap = {
        ...store.benchmarkPartitions,
        [garmentId]: split
      };
      const res = await updateBenchmarkPartitions(nextMap);
      applyWorkspace(res.workspace);
      showNotice('info', `Assigned ${garmentId} (all E1 views together) to "${split}".`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Partition update failed.');
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshotLabel.trim()) return;
    setSaving(true);
    try {
      const res = await createDatasetSnapshot({
        label: snapshotLabel.trim(),
        notes: snapshotNotes.trim()
      });
      applyWorkspace(res.workspace);
      setSnapshotNotes('');
      showNotice(
        'success',
        `Captured immutable snapshot "${res.snapshot.label}" (SHA-256 ${res.snapshot.manifestSha256.slice(0, 12)}…).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Snapshot creation failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="benchmark-laboratory-view" className="space-y-6 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            PGQ-001 · Garment-Level Splits &amp; Reproducible Snapshots
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">Benchmark Laboratory</h1>
        </div>
        <span className="px-2.5 py-1 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] font-mono text-[11px]">
          Fashion Qualification: NOT ESTABLISHED
        </span>
      </header>

      {/* Truthful Qualification Gate Banner */}
      <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-start gap-3 text-xs">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--patroner-status-warn-ink)]" />
        <div className="space-y-1">
          <p className="font-semibold">
            Garment-Level Leakage Prevention &amp; Honest Evaluation Gate
          </p>
          <p className="text-[var(--patroner-ink-muted)] leading-relaxed">
            Partitions are strictly assigned at the <strong>garment level</strong> so photographs of
            the same physical garment can never leak across Development, Qualification, and Holdout
            splits. Benchmark accuracy and hallucination scores are intentionally refused until
            sufficient rights-cleared, dual-reviewed, and adjudicated garments exist ({integrity.garmentsEligibleForBenchmark}{' '}
            currently eligible).
          </p>
        </div>
      </div>

      {/* Split Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
        {(['unassigned', 'development', 'qualification', 'holdout'] as const).map(split => (
          <div
            key={split}
            className="p-3.5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)]"
          >
            <p className="text-[10px] uppercase text-[var(--patroner-ink-muted)]">{split}</p>
            <p className="text-xl font-semibold tabular-nums">{partValidation.counts[split]}</p>
            <p className="text-[10px] text-[var(--patroner-ink-muted)]">
              Eligible: {partValidation.eligibleCounts[split]}
            </p>
          </div>
        ))}
      </div>

      {/* Category x Split Balance Matrix */}
      <section
        data-testid="benchmark-category-split-matrix"
        className="rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs"
      >
        <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-semibold">Category × Split Balance Matrix</h2>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              Garment-level distribution across PGQ-001 categories · 0 cross-split leakage by design
            </p>
          </div>
          <button
            type="button"
            data-testid="preview-stratified-split-btn"
            onClick={handlePreviewStratified}
            className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
          >
            Preview Stratified 60/20/20 Split
          </button>
        </div>

        {proposal && proposal.proposedChanges.length > 0 && (
          <div
            data-testid="stratified-proposal-banner"
            className="px-4 py-3 bg-[var(--patroner-status-warn-bg)] border-b border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5">
              <p className="font-semibold">
                Stratified Proposal Ready: {proposal.proposedChanges.length} eligible garment(s)
              </p>
              <p className="text-[11px]">
                Preserves {proposal.preservedExistingCount} existing assignment(s) · Skips{' '}
                {proposal.skippedIneligibleCount} ineligible garment(s).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={applyingProposal}
                data-testid="apply-stratified-split-btn"
                onClick={() => void handleApplyProposal()}
                className="h-8 px-3 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
              >
                {applyingProposal ? 'Applying…' : 'Apply Proposal'}
              </button>
              <button
                type="button"
                onClick={() => setProposal(null)}
                className="h-8 px-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                <th className="py-2 px-4 text-start">Category</th>
                <th className="py-2 px-3 text-end">Active / Target</th>
                <th className="py-2 px-3 text-end">Eligible</th>
                <th className="py-2 px-3 text-end">Dev</th>
                <th className="py-2 px-3 text-end">Qual</th>
                <th className="py-2 px-3 text-end">Holdout</th>
                <th className="py-2 px-4 text-end">Unassigned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--patroner-border)] font-mono tabular-nums text-[11px]">
              {categoryMatrix.map(row => (
                <tr key={row.category} className="hover:bg-[var(--patroner-surface-muted)]">
                  <td className="py-2 px-4 font-sans font-medium text-[var(--patroner-ink)]">
                    {row.label}
                  </td>
                  <td className="py-2 px-3 text-end text-[var(--patroner-ink-muted)]">
                    {row.totalActive} / {row.target}
                  </td>
                  <td className="py-2 px-3 text-end">{row.eligibleActive}</td>
                  <td className="py-2 px-3 text-end">{row.development}</td>
                  <td className="py-2 px-3 text-end">{row.qualification}</td>
                  <td className="py-2 px-3 text-end">{row.holdout}</td>
                  <td className="py-2 px-4 text-end text-[var(--patroner-ink-muted)]">
                    {row.unassigned}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Garment Partition Assignment Table */}
        <section className="xl:col-span-7 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs">
          <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
              <Target className="w-4 h-4" />
              Garment-Level Partition Assignments
            </h2>
            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              {activeGarments.length} garment(s)
            </span>
          </div>
          {activeGarments.length === 0 ? (
            <div className="p-8 text-center text-[var(--patroner-ink-muted)]">
              Register and adjudicate garments to assign Development, Qualification, and Holdout
              splits.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    <th className="py-2 px-4 text-start">Garment</th>
                    <th className="py-2 px-3 text-start">Eligibility</th>
                    <th className="py-2 px-4 text-end">Split</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--patroner-border)]">
                  {activeGarments.map(g => {
                    const summary = summarizeGarmentEvidence(g, store);
                    const split = store.benchmarkPartitions[g.id] ?? 'unassigned';
                    return (
                      <tr key={g.id}>
                        <td className="py-2.5 px-4">
                          <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                            {g.id}
                          </p>
                          <button
                            type="button"
                            onClick={() => openGarmentDossier(g.id)}
                            className="font-medium hover:underline underline-offset-2 cursor-pointer text-start"
                          >
                            {g.displayName}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          {summary.benchmarkEligible ? (
                            <span className="inline-flex items-center gap-1 text-[var(--patroner-status-ok-ink)] font-mono text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Eligible
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--patroner-ink-muted)]">
                              {summary.blockers[0] ?? 'Not ready'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-end">
                          <select
                            aria-label={`Benchmark split for ${g.id}`}
                            data-testid={`partition-select-${g.id}`}
                            value={split}
                            onChange={e =>
                              void handlePartitionChange(
                                g.id,
                                e.target.value as BenchmarkSplitName
                              )
                            }
                            className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs font-mono"
                          >
                            <option value="unassigned">unassigned</option>
                            <option value="development">development</option>
                            <option value="qualification">qualification</option>
                            <option value="holdout">holdout</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Immutable Dataset Snapshots */}
        <section className="xl:col-span-5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-4 space-y-4 text-xs">
          <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
            <Archive className="w-4 h-4" />
            Dataset Snapshots ({store.snapshots.length})
          </h2>

          <form onSubmit={handleCreateSnapshot} className="space-y-2.5">
            <label className="space-y-1 block">
              <span className="font-medium">Snapshot Label</span>
              <input
                type="text"
                required
                data-testid="snapshot-label-input"
                value={snapshotLabel}
                onChange={e => setSnapshotLabel(e.target.value)}
                className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>
            <label className="space-y-1 block">
              <span className="font-medium">Notes</span>
              <input
                type="text"
                value={snapshotNotes}
                onChange={e => setSnapshotNotes(e.target.value)}
                placeholder="Optional release / checkpoint note"
                className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              data-testid="create-snapshot-btn"
              className="w-full h-9 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 cursor-pointer"
            >
              {saving ? 'Computing SHA-256 Snapshot…' : 'Capture Dataset Snapshot'}
            </button>
          </form>

          {store.snapshots.length > 0 && (
            <ul className="divide-y divide-[var(--patroner-border)] pt-2 border-t border-[var(--patroner-border)] space-y-2">
              {store.snapshots.map(snap => (
                <li key={snap.id} className="pt-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{snap.label}</span>
                    <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                      {snap.eligibleGarments}/{snap.totalGarments} eligible · E1:{snap.totalEvidenceImages}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] break-all">
                    SHA-256: {snap.manifestSha256}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {store.snapshots.length >= 2 && (
            <div
              data-testid="snapshot-diff-panel"
              className="pt-3 border-t border-[var(--patroner-border)] space-y-2.5"
            >
              <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                Compare Two Snapshots
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Baseline older snapshot"
                  value={olderSnap?.id ?? ''}
                  onChange={e => setCompareOlderId(e.target.value)}
                  className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px]"
                >
                  {store.snapshots.map(s => (
                    <option key={s.id} value={s.id}>
                      Base: {s.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Target newer snapshot"
                  value={newerSnap?.id ?? ''}
                  onChange={e => setCompareNewerId(e.target.value)}
                  className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px]"
                >
                  {store.snapshots.map(s => (
                    <option key={s.id} value={s.id}>
                      Target: {s.label}
                    </option>
                  ))}
                </select>
              </div>
              {snapshotDiff ? (
                <dl className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] divide-y divide-[var(--patroner-border)] font-mono text-[11px]">
                  <div className="py-1 flex justify-between">
                    <dt className="text-[var(--patroner-ink-muted)]">Manifest SHA-256</dt>
                    <dd>{snapshotDiff.manifestChanged ? 'Changed' : 'Identical'}</dd>
                  </div>
                  <div className="py-1 flex justify-between">
                    <dt className="text-[var(--patroner-ink-muted)]">Garments Delta</dt>
                    <dd>{snapshotDiff.totalGarmentsDelta >= 0 ? `+${snapshotDiff.totalGarmentsDelta}` : snapshotDiff.totalGarmentsDelta}</dd>
                  </div>
                  <div className="py-1 flex justify-between">
                    <dt className="text-[var(--patroner-ink-muted)]">Eligible Delta</dt>
                    <dd>{snapshotDiff.eligibleGarmentsDelta >= 0 ? `+${snapshotDiff.eligibleGarmentsDelta}` : snapshotDiff.eligibleGarmentsDelta}</dd>
                  </div>
                  <div className="py-1 flex justify-between">
                    <dt className="text-[var(--patroner-ink-muted)]">E1 Photos Delta</dt>
                    <dd>{snapshotDiff.evidenceImagesDelta >= 0 ? `+${snapshotDiff.evidenceImagesDelta}` : snapshotDiff.evidenceImagesDelta}</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                  Select two distinct snapshots to compute manifest deltas.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
