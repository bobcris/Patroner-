/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  History,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target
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
import { ATELIER_MEDIA } from '../../../design-system/atelier-media';
import {
  CategorySilhouetteMosaic,
  GarmentSilhouetteArt,
  PipelineFlowVisual,
  RadialArcGauge,
  SplitDistributionBar,
  StudioVisualBanner
} from '../../../design-system/atelier-visuals';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import type { DatasetAtelierSubModuleId } from '../../admin/types';

// ============================================================================
// Dataset Integrity Studio — Visual Gauges, Couture Silhouette Mosaic & Flow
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
        `Disk digests verified (${res.workspace.integrity.brokenReferenceCount} broken).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Disk verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const pipelineStages = [
    {
      id: 'active',
      code: 'OWNED',
      label: 'Garments',
      count: intelligence.activeGarmentCount,
      total: 70,
      onClick: () => onOpenSubModule('garment-registry')
    },
    {
      id: 'e1',
      code: 'E1',
      label: 'Verified Photos',
      count: intelligence.funnel.find(f => f.id === 'e1-complete')?.count ?? 0,
      total: Math.max(1, intelligence.activeGarmentCount),
      onClick: () => onOpenSubModule('visual-capture-studio')
    },
    {
      id: 'e2-dual',
      code: 'E2',
      label: 'Dual Review',
      count: intelligence.reviewerAgreement.dualReviewedGarments,
      total: Math.max(1, intelligence.activeGarmentCount),
      onClick: () => onOpenSubModule('annotation-workspace')
    },
    {
      id: 'e2-locked',
      code: 'ADJ',
      label: 'Locked Truth',
      count: integrity.garmentsWithIndependentAnnotations,
      total: Math.max(1, intelligence.activeGarmentCount),
      onClick: () => onOpenSubModule('review-adjudication')
    },
    {
      id: 'e3',
      code: 'E3',
      label: 'Original Pattern',
      count: integrity.garmentsWithOriginalApprovedPatterns,
      total: Math.max(1, intelligence.activeGarmentCount),
      onClick: () => onOpenSubModule('technical-pattern-vault')
    },
    {
      id: 'eligible',
      code: 'BENCH',
      label: 'Eligible',
      count: integrity.garmentsEligibleForBenchmark,
      total: Math.max(1, intelligence.activeGarmentCount),
      onClick: () => onOpenSubModule('benchmark-laboratory')
    }
  ];

  const securityBadges = [
    { label: 'PG 16 RLS', active: Boolean(securityPosture.postgresRlsActive) },
    { label: 'Server RBAC', active: securityPosture.serverEnforcedRbac },
    { label: 'Auth Session', active: securityPosture.authenticationImplemented },
    { label: 'Reviewer Isolation', active: securityPosture.secureMultiUserReviewerIsolation }
  ];

  return (
    <div data-testid="dataset-integrity-overview-view" className="space-y-6 text-start">
      {/* Crisp Minimal Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold truncate">
            Integrity Studio
          </h1>
          <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)] shrink-0">
            {store.dataset.id} · v{store.dataset.version}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={verifying}
            data-testid="verify-disk-integrity-btn"
            onClick={() => void handleVerifyDisk()}
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying…' : 'Verify Digests'}
          </button>
          <a
            href={getExportManifestUrl()}
            data-testid="export-manifest-link"
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Manifest
          </a>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="h-9 px-3.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Garment
          </button>
        </div>
      </header>

      {/* 1. Architectural Dial Strip (4 Radial Arc Gauges + Qualification Seal) */}
      <section className="p-5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-5 items-center justify-items-center">
        <RadialArcGauge
          value={integrity.activeGarments}
          max={integrity.targetGarments}
          label="Garments"
          sublabel={`/ ${integrity.targetGarments}`}
          size={84}
        />
        <RadialArcGauge
          value={integrity.totalEvidenceImages}
          max={integrity.targetMinImages}
          label="E1 Photos"
          sublabel={`/${integrity.targetMinImages}`}
          size={84}
        />
        <RadialArcGauge
          value={integrity.garmentsWithIndependentAnnotations}
          max={Math.max(1, integrity.activeGarments)}
          label="E2 Locked"
          tone={integrity.garmentsWithIndependentAnnotations > 0 ? 'ok' : 'ink'}
          size={84}
        />
        <RadialArcGauge
          value={integrity.garmentsWithOriginalApprovedPatterns}
          max={Math.max(1, integrity.activeGarments)}
          label="E3 Patterns"
          tone={integrity.garmentsWithOriginalApprovedPatterns > 0 ? 'ok' : 'ink'}
          size={84}
        />
        <div className="col-span-2 sm:col-span-1 flex flex-col items-center gap-1.5 text-center">
          <div className="w-[84px] h-[84px] rounded-full border-2 border-dashed border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] flex flex-col items-center justify-center text-[var(--patroner-status-warn-ink)]">
            <ShieldCheck className="w-5 h-5 mb-0.5" aria-hidden="true" />
            <span className="font-mono text-[9px] font-semibold">NOT EST.</span>
          </div>
          <span className="text-[11px] font-medium text-[var(--patroner-ink)]">Qualification</span>
        </div>
      </section>

      {/* 2. 7-Category Couture Silhouette Target Mosaic */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold">Collection Silhouettes</h2>
          <button
            type="button"
            onClick={() => onOpenSubModule('graph-workspace')}
            className="text-xs font-medium hover:underline underline-offset-4 cursor-pointer inline-flex items-center gap-1"
          >
            Graph <ArrowRight className="w-3 h-3 rtl:rotate-180" />
          </button>
        </div>
        <CategorySilhouetteMosaic
          items={integrity.categoryProgress}
          onSelectCategory={() => onOpenSubModule('dataset-gallery')}
        />
      </section>

      {/* 3. Interactive Pipeline Progression Visual */}
      <section data-testid="dataset-intelligence-panel" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold">Evidence Pipeline</h2>
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            {intelligence.activeGarmentCount} active
          </span>
        </div>
        <PipelineFlowVisual stages={pipelineStages} />
      </section>

      {/* 4. Visual Health, Agreement & Split Balance Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Disk & Digest Integrity */}
        <section className="lg:col-span-4 p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold">Digest Health</h2>
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              {integrity.verifiedFilesOnDisk ? 'Disk OK' : 'Indexed'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center font-mono">
            <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
              <p className="text-lg font-semibold tabular-nums">{integrity.duplicateDigestCount}</p>
              <p className="text-[10px] text-[var(--patroner-ink-muted)]">Dupes</p>
            </div>
            <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
              <p className="text-lg font-semibold tabular-nums">{integrity.brokenReferenceCount}</p>
              <p className="text-[10px] text-[var(--patroner-ink-muted)]">Broken</p>
            </div>
            <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
              <p className="text-lg font-semibold tabular-nums">{integrity.issues.length}</p>
              <p className="text-[10px] text-[var(--patroner-ink-muted)]">Alerts</p>
            </div>
          </div>
          {integrity.issues.length > 0 && (
            <ul className="max-h-28 overflow-y-auto space-y-1 text-[11px]">
              {integrity.issues.slice(0, 4).map(issue => (
                <li
                  key={issue.id}
                  className="px-2.5 py-1.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] truncate"
                  title={issue.message}
                >
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* E2 Agreement Dial + Split Bar */}
        <section className="lg:col-span-4 p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold">Agreement &amp; Splits</h2>
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">E2 / Lab</span>
          </div>
          <div className="flex items-center gap-4">
            <RadialArcGauge
              value={intelligence.reviewerAgreement.agreementRatePct ?? 0}
              max={100}
              displayValue={
                intelligence.reviewerAgreement.agreementRatePct !== null
                  ? `${intelligence.reviewerAgreement.agreementRatePct}%`
                  : '—'
              }
              label="E2 Sync"
              size={68}
              tone={
                intelligence.reviewerAgreement.agreementRatePct !== null ? 'ok' : 'ink'
              }
            />
            <div className="flex-1 min-w-0">
              <SplitDistributionBar
                development={intelligence.splitDistribution.development}
                qualification={intelligence.splitDistribution.qualification}
                holdout={intelligence.splitDistribution.holdout}
                unassigned={intelligence.splitDistribution.unassigned}
              />
            </div>
          </div>
        </section>

        {/* Security & Persistence Shield Grid */}
        <section className="lg:col-span-4 p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold inline-flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
              Security
            </h2>
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              {workspace.storageMode}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {securityBadges.map(item => (
              <div
                key={item.label}
                className={`px-2.5 py-2 rounded-xs border text-[11px] flex items-center justify-between gap-1.5 ${
                  item.active
                    ? 'bg-[var(--patroner-status-ok-bg)] border-[var(--patroner-status-ok-border)] text-[var(--patroner-status-ok-ink)]'
                    : 'bg-[var(--patroner-surface-muted)] border-[var(--patroner-border)] text-[var(--patroner-ink-muted)]'
                }`}
              >
                <span className="truncate font-medium">{item.label}</span>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 5. Compact Visual Audit Timeline */}
      <section className="rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
          <h2 className="font-serif text-lg font-semibold inline-flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
            Audit Log
          </h2>
          <span className="font-mono tabular-nums text-[10px] text-[var(--patroner-ink-muted)]">
            {store.auditEvents.length} events
          </span>
        </div>
        {store.auditEvents.length === 0 ? (
          <div className="p-6 text-center font-mono text-xs text-[var(--patroner-ink-muted)]">
            0 dataset events
          </div>
        ) : (
          <ul className="divide-y divide-[var(--patroner-border)] max-h-48 overflow-y-auto">
            {store.auditEvents.slice(0, 15).map(ev => (
              <li key={ev.id} className="px-4 py-2 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                    {ev.eventType}
                  </span>
                  <span className="truncate text-[var(--patroner-ink)]">{ev.summary}</span>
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
  );
};

// ============================================================================
// Benchmark Laboratory — Visual Split Architecture & Immutable Snapshots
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
        `0 unassigned eligible garments (${nextProposal.skippedIneligibleCount} ineligible · ${nextProposal.preservedExistingCount} assigned).`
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
        `Stratified 60/20/20 applied to ${proposal.proposedChanges.length} garment(s).`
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
      showNotice('info', `${garmentId} → ${split}`);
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
        `Snapshot "${res.snapshot.label}" · ${res.snapshot.manifestSha256.slice(0, 12)}…`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Snapshot creation failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="benchmark-laboratory-view" className="space-y-6 text-start">
      {/* Visual Atelier Banner */}
      <StudioVisualBanner
        imageSrc={ATELIER_MEDIA.patternTable.src}
        imageAlt={ATELIER_MEDIA.patternTable.alt}
        kicker={`PGQ-001 · Garment-Level Zero-Leakage Splits · ${integrity.garmentsEligibleForBenchmark} Eligible`}
        title="Benchmark Laboratory"
        actionLabel="Preview 60/20/20 Split"
        onAction={handlePreviewStratified}
        compact
      >
        <span className="inline-block font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-xs bg-amber-500/20 border border-amber-300/40 text-amber-200">
          Qualification: Not Established
        </span>
      </StudioVisualBanner>

      {/* Proportional Split Bar + 4 Crisp Split Counters */}
      <section className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-4">
        <SplitDistributionBar
          development={partValidation.counts.development}
          qualification={partValidation.counts.qualification}
          holdout={partValidation.counts.holdout}
          unassigned={partValidation.counts.unassigned}
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
          {(['development', 'qualification', 'holdout', 'unassigned'] as const).map(split => (
            <div
              key={split}
              className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-baseline justify-between gap-2"
            >
              <span className="text-[10px] uppercase text-[var(--patroner-ink-muted)]">{split}</span>
              <div className="text-end">
                <p className="text-lg font-semibold tabular-nums leading-none">
                  {partValidation.counts[split]}
                </p>
                <p className="text-[10px] text-[var(--patroner-ink-muted)] mt-0.5">
                  {partValidation.eligibleCounts[split]} ok
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Category × Split Visual Balance Matrix */}
      <section
        data-testid="benchmark-category-split-matrix"
        className="rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs"
      >
        <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold">Category × Split Matrix</h2>
          <button
            type="button"
            data-testid="preview-stratified-split-btn"
            onClick={handlePreviewStratified}
            className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
          >
            Preview 60/20/20
          </button>
        </div>

        {proposal && proposal.proposedChanges.length > 0 && (
          <div
            data-testid="stratified-proposal-banner"
            className="px-4 py-3 bg-[var(--patroner-status-warn-bg)] border-b border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)] flex flex-wrap items-center justify-between gap-3"
          >
            <span className="font-semibold">
              {proposal.proposedChanges.length} eligible garment(s) ready for 60/20/20 split
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={applyingProposal}
                data-testid="apply-stratified-split-btn"
                onClick={() => void handleApplyProposal()}
                className="h-8 px-3 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
              >
                {applyingProposal ? 'Applying…' : 'Apply Split'}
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
                <th className="py-2 px-4 text-start">Silhouette</th>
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
                    <div className="flex items-center gap-2.5">
                      <GarmentSilhouetteArt
                        category={row.category}
                        className="w-6 h-6 text-[var(--patroner-ink-muted)] shrink-0"
                        showGrid={false}
                      />
                      <span>{row.label}</span>
                    </div>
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
        {/* Garment Partition Assignments */}
        <section className="xl:col-span-7 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs">
          <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold inline-flex items-center gap-2">
              <Target className="w-4 h-4 text-[var(--patroner-ink-muted)]" />
              Assignments
            </h2>
            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              {activeGarments.length}
            </span>
          </div>
          {activeGarments.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-[var(--patroner-ink-muted)]">
              0 active garments
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    <th className="py-2 px-4 text-start">Garment</th>
                    <th className="py-2 px-3 text-start">Status</th>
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
                          <div className="flex items-center gap-2.5">
                            <GarmentSilhouetteArt
                              category={g.category}
                              className="w-7 h-7 text-[var(--patroner-ink-muted)] shrink-0"
                              showGrid={false}
                            />
                            <div className="min-w-0">
                              <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                                {g.id}
                              </p>
                              <button
                                type="button"
                                onClick={() => openGarmentDossier(g.id)}
                                className="font-medium hover:underline underline-offset-2 cursor-pointer text-start truncate block"
                              >
                                {g.displayName}
                              </button>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {summary.benchmarkEligible ? (
                            <span className="inline-flex items-center gap-1 text-[var(--patroner-status-ok-ink)] font-mono text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Eligible
                            </span>
                          ) : (
                            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                              Pending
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

        {/* Immutable Snapshots */}
        <section className="xl:col-span-5 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold inline-flex items-center gap-2">
              <Archive className="w-4 h-4 text-[var(--patroner-ink-muted)]" />
              Snapshots
            </h2>
            <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
              {store.snapshots.length}
            </span>
          </div>

          <form onSubmit={handleCreateSnapshot} className="space-y-2">
            <input
              type="text"
              required
              aria-label="Snapshot label"
              data-testid="snapshot-label-input"
              value={snapshotLabel}
              onChange={e => setSnapshotLabel(e.target.value)}
              placeholder="Snapshot label"
              className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
            />
            <input
              type="text"
              aria-label="Snapshot notes"
              value={snapshotNotes}
              onChange={e => setSnapshotNotes(e.target.value)}
              placeholder="Note (optional)"
              className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
            />
            <button
              type="submit"
              disabled={saving}
              data-testid="create-snapshot-btn"
              className="w-full h-9 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 cursor-pointer"
            >
              {saving ? 'Hashing…' : 'Capture SHA-256 Snapshot'}
            </button>
          </form>

          {store.snapshots.length > 0 && (
            <ul className="divide-y divide-[var(--patroner-border)] pt-2 border-t border-[var(--patroner-border)] space-y-2">
              {store.snapshots.map(snap => (
                <li key={snap.id} className="pt-2 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{snap.label}</span>
                    <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                      {snap.eligibleGarments}/{snap.totalGarments} · E1:{snap.totalEvidenceImages}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
                    {snap.manifestSha256}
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
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Baseline older snapshot"
                  value={olderSnap?.id ?? ''}
                  onChange={e => setCompareOlderId(e.target.value)}
                  className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px]"
                >
                  {store.snapshots.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.label}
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
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              {snapshotDiff && (
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[11px]">
                  <div className="p-2 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                    <p className="font-semibold">
                      {snapshotDiff.totalGarmentsDelta >= 0
                        ? `+${snapshotDiff.totalGarmentsDelta}`
                        : snapshotDiff.totalGarmentsDelta}
                    </p>
                    <p className="text-[9px] text-[var(--patroner-ink-muted)]">Garments</p>
                  </div>
                  <div className="p-2 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                    <p className="font-semibold">
                      {snapshotDiff.eligibleGarmentsDelta >= 0
                        ? `+${snapshotDiff.eligibleGarmentsDelta}`
                        : snapshotDiff.eligibleGarmentsDelta}
                    </p>
                    <p className="text-[9px] text-[var(--patroner-ink-muted)]">Eligible</p>
                  </div>
                  <div className="p-2 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                    <p className="font-semibold">
                      {snapshotDiff.evidenceImagesDelta >= 0
                        ? `+${snapshotDiff.evidenceImagesDelta}`
                        : snapshotDiff.evidenceImagesDelta}
                    </p>
                    <p className="text-[9px] text-[var(--patroner-ink-muted)]">Photos</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
