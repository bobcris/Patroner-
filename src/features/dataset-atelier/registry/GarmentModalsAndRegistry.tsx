/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  Archive,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  FileCode2,
  FolderPlus,
  History,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import type {
  BenchmarkSplitName,
  FieldKnowledgeState,
  GarmentDatasetCategory,
  GarmentRecord,
  OwnershipBasis,
  RightsClearanceState
} from '../domain/types';
import {
  PGQ_001_CATEGORY_TARGETS,
  getCategoryTarget,
  summarizeGarmentEvidence
} from '../domain/rules';
import {
  changeGarmentLifecycle,
  createCollection,
  createGarment,
  deleteEmptyGarment,
  updateBenchmarkPartitions,
  updateGarment
} from '../../../services/dataset-atelier/client';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import type { DatasetAtelierSubModuleId } from '../../admin/types';

// ============================================================================
// Create Garment Modal
// ============================================================================

export const CreateGarmentModal: React.FC = () => {
  const {
    workspace,
    createGarmentModalOpen,
    setCreateGarmentModalOpen,
    applyWorkspace,
    setSelectedGarmentId,
    setSelectedNodeId,
    showNotice
  } = useDatasetAtelier();

  const [category, setCategory] = useState<GarmentDatasetCategory>('dresses');
  const [subtype, setSubtype] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [collectionId, setCollectionId] = useState<string>('');
  const [physicalSizeLabel, setPhysicalSizeLabel] = useState('');
  const [sizeLabelState, setSizeLabelState] = useState<FieldKnowledgeState>('not-recorded');
  const [ownershipBasis, setOwnershipBasis] = useState<OwnershipBasis>('workshop-owned');
  const [ownerReference, setOwnerReference] = useState('');
  const [rightsClearanceState, setRightsClearanceState] =
    useState<RightsClearanceState>('cleared-owned');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!createGarmentModalOpen || !workspace) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !subtype.trim()) {
      setFormError('Display name and garment subtype are required.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await createGarment({
        category,
        subtype: subtype.trim(),
        displayName: displayName.trim(),
        collectionId: collectionId || null,
        physicalSizeLabel: physicalSizeLabel.trim(),
        sizeLabelState: physicalSizeLabel.trim() ? 'recorded' : sizeLabelState,
        ownershipBasis,
        ownerReference: ownerReference.trim(),
        rightsClearanceState,
        description: description.trim()
      });
      applyWorkspace(res.workspace);
      setSelectedGarmentId(res.garment.id);
      setSelectedNodeId(`garment:${res.garment.id}`);
      setCreateGarmentModalOpen(false);
      setSubtype('');
      setDisplayName('');
      setDescription('');
      setPhysicalSizeLabel('');
      showNotice(
        res.duplicateNameWarning ? 'warning' : 'success',
        res.duplicateNameWarning
          ? `Registered ${res.garment.id}. Note: ${res.duplicateNameWarning}`
          : `Registered garment ${res.garment.id} (${res.garment.displayName}).`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to register garment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Register Owned Garment"
      data-testid="create-garment-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xl overflow-hidden text-start">
        <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              PGQ-001 Garment Registry
            </p>
            <h2 className="font-serif text-xl font-semibold">Register Owned Garment</h2>
          </div>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(false)}
            aria-label="Close modal"
            className="h-8 w-8 rounded-xs flex items-center justify-center text-[var(--patroner-ink-muted)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
          {formError && (
            <div className="p-2.5 rounded-xs border border-[var(--patroner-status-err-border)] bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">PGQ-001 Category *</span>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as GarmentDatasetCategory)}
                data-testid="garment-category-input"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              >
                {PGQ_001_CATEGORY_TARGETS.map(c => (
                  <option key={c.category} value={c.category}>
                    {c.label} (Target: {c.targetCount})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Subtype *</span>
              <input
                type="text"
                required
                value={subtype}
                onChange={e => setSubtype(e.target.value)}
                data-testid="garment-subtype-input"
                placeholder="e.g. Tailored A-Line Midi Dress"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="font-medium text-[var(--patroner-ink)]">Garment Display Name *</span>
            <input
              type="text"
              required
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              data-testid="garment-name-input"
              placeholder="e.g. Atelier Navy Wool Wrap Dress #1"
              className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Ownership Basis</span>
              <select
                value={ownershipBasis}
                onChange={e => setOwnershipBasis(e.target.value as OwnershipBasis)}
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              >
                <option value="workshop-owned">Workshop-owned physical garment</option>
                <option value="project-owned">Project-owned physical garment</option>
                <option value="pending-verification">Pending verification</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Rights Clearance</span>
              <select
                value={rightsClearanceState}
                onChange={e => setRightsClearanceState(e.target.value as RightsClearanceState)}
                data-testid="garment-rights-input"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              >
                <option value="cleared-owned">Cleared (Owned by project/workshop)</option>
                <option value="pending-verification">Pending verification</option>
                <option value="restricted">Restricted</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Size Label</span>
              <input
                type="text"
                value={physicalSizeLabel}
                onChange={e => setPhysicalSizeLabel(e.target.value)}
                placeholder="e.g. EU 38 or blank"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Size Knowledge</span>
              <select
                value={physicalSizeLabel.trim() ? 'recorded' : sizeLabelState}
                onChange={e => setSizeLabelState(e.target.value as FieldKnowledgeState)}
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              >
                <option value="not-recorded">Not recorded</option>
                <option value="unknown">Unknown</option>
                <option value="recorded">Recorded</option>
                <option value="not-applicable">Not applicable</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-medium text-[var(--patroner-ink)]">Collection</span>
              <select
                value={collectionId}
                onChange={e => setCollectionId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
              >
                <option value="">None</option>
                {workspace.store.collections.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="font-medium text-[var(--patroner-ink)]">
              Owner Reference / Physical Rack Tag
            </span>
            <input
              type="text"
              value={ownerReference}
              onChange={e => setOwnerReference(e.target.value)}
              placeholder="e.g. Studio Rack B · Sample Archive"
              className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
            />
          </label>

          <label className="space-y-1 block">
            <span className="font-medium text-[var(--patroner-ink)]">Physical Notes</span>
            <textarea
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Optional workshop context (do not pre-fill E2 reviewer answers here)."
              className="w-full p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)]"
            />
          </label>

          <div className="pt-2 border-t border-[var(--patroner-border)] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateGarmentModalOpen(false)}
              className="px-3 py-1.5 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="create-garment-submit-btn"
              className="px-4 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Registering…' : 'Register Garment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// Create Collection Modal
// ============================================================================

export const CreateCollectionModal: React.FC = () => {
  const {
    createCollectionModalOpen,
    setCreateCollectionModalOpen,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [seasonOrGroup, setSeasonOrGroup] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!createCollectionModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    setSubmitting(true);
    try {
      const res = await createCollection({
        name: name.trim(),
        code: code.trim(),
        seasonOrGroup: seasonOrGroup.trim(),
        description: description.trim()
      });
      applyWorkspace(res.workspace);
      setCreateCollectionModalOpen(false);
      setName('');
      setCode('');
      setSeasonOrGroup('');
      setDescription('');
      showNotice('success', `Created collection "${res.collection.name}" (${res.collection.code}).`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to create collection.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Garment Collection"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-md rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xl overflow-hidden text-start">
        <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between">
          <h2 className="font-serif text-lg font-semibold">New Garment Collection</h2>
          <button
            type="button"
            onClick={() => setCreateCollectionModalOpen(false)}
            aria-label="Close modal"
            className="h-8 w-8 rounded-xs flex items-center justify-center text-[var(--patroner-ink-muted)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs">
          <label className="space-y-1 block">
            <span className="font-medium">Collection Name *</span>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Tailored Autumn Core"
              className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-medium">Short Code *</span>
              <input
                type="text"
                required
                value={code}
                onChange={e => setCode(e.target.value)}
                placeholder="e.g. AW-TAILOR"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>
            <label className="space-y-1 block">
              <span className="font-medium">Season / Group</span>
              <input
                type="text"
                value={seasonOrGroup}
                onChange={e => setSeasonOrGroup(e.target.value)}
                placeholder="e.g. Workshop Batch 1"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>
          </div>
          <label className="space-y-1 block">
            <span className="font-medium">Notes</span>
            <textarea
              rows={2}
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full p-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
            />
          </label>
          <div className="pt-2 border-t border-[var(--patroner-border)] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateCollectionModalOpen(false)}
              className="px-3 py-1.5 rounded-xs border border-[var(--patroner-border)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
            >
              {submitting ? 'Creating…' : 'Create Collection'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// Garment Registry View
// ============================================================================

export const GarmentRegistryView: React.FC<{
  readonly onOpenSubModule: (sub: DatasetAtelierSubModuleId) => void;
}> = ({ onOpenSubModule }) => {
  const {
    workspace,
    applyWorkspace,
    setSelectedGarmentId,
    setCreateGarmentModalOpen,
    setCreateCollectionModalOpen,
    openGarmentDossier,
    showNotice
  } = useDatasetAtelier();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [rightsFilter, setRightsFilter] = useState<string>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<string>('active');
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [batchSplitTarget, setBatchSplitTarget] = useState<BenchmarkSplitName>('development');
  const [applyingBatch, setApplyingBatch] = useState(false);
  const [editingGarment, setEditingGarment] = useState<GarmentRecord | null>(null);
  const [editDraft, setEditDraft] = useState({
    displayName: '',
    subtype: '',
    physicalSizeLabel: '',
    rightsClearanceState: 'pending-verification' as RightsClearanceState,
    ownershipNotes: ''
  });
  const [confirmAction, setConfirmAction] = useState<{
    readonly garmentId: string;
    readonly mode: 'archive' | 'withdraw' | 'delete';
  } | null>(null);

  if (!workspace) return null;

  const filtered = workspace.store.garments.filter(g => {
    if (lifecycleFilter !== 'all' && g.lifecycleState !== lifecycleFilter) return false;
    if (categoryFilter !== 'all' && g.category !== categoryFilter) return false;
    if (collectionFilter !== 'all') {
      if (collectionFilter === '__none__' && g.collectionId !== null) return false;
      if (collectionFilter !== '__none__' && g.collectionId !== collectionFilter) return false;
    }
    if (rightsFilter !== 'all' && g.rightsClearanceState !== rightsFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${g.id} ${g.displayName} ${g.subtype} ${g.ownerReference}`.toLowerCase().includes(q);
  });

  const activeSelectedIds = selectedIds.filter(id => filtered.some(g => g.id === id));
  const allFilteredSelected =
    filtered.length > 0 && activeSelectedIds.length === filtered.length;

  const toggleRowSelection = (garmentId: string) => {
    setSelectedIds(prev =>
      prev.includes(garmentId) ? prev.filter(id => id !== garmentId) : [...prev, garmentId]
    );
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map(g => g.id));
    }
  };

  const handleBatchAssignSplit = async () => {
    if (activeSelectedIds.length === 0) return;
    setApplyingBatch(true);
    try {
      const nextMap: Record<string, BenchmarkSplitName> = {
        ...workspace.store.benchmarkPartitions
      };
      for (const id of activeSelectedIds) {
        nextMap[id] = batchSplitTarget;
      }
      const res = await updateBenchmarkPartitions(nextMap);
      applyWorkspace(res.workspace);
      showNotice(
        'success',
        `Assigned ${activeSelectedIds.length} garment(s) to benchmark split "${batchSplitTarget}".`
      );
      setSelectedIds([]);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Batch partition update failed.');
    } finally {
      setApplyingBatch(false);
    }
  };

  const handleExportCsv = (subset?: readonly GarmentRecord[]) => {
    const targetRows = subset && subset.length > 0 ? subset : filtered;
    const headers = [
      'id',
      'displayName',
      'category',
      'subtype',
      'lifecycleState',
      'rightsClearanceState',
      'physicalSizeLabel',
      'recordVersion',
      'e1Photos',
      'e3ApprovedPatterns',
      'benchmarkEligible'
    ];
    const escapeCell = (val: string | number | boolean) =>
      `"${String(val).replace(/"/g, '""')}"`;
    const rows = targetRows.map(g => {
      const summary = summarizeGarmentEvidence(g, workspace.store);
      return [
        g.id,
        g.displayName,
        g.category,
        g.subtype,
        g.lifecycleState,
        g.rightsClearanceState,
        g.physicalSizeLabel,
        g.recordVersion,
        summary.evidenceCount,
        workspace.store.technicalPatterns.filter(
          p => p.garmentId === g.id && p.authorityLevel === 'E3_ORIGINAL_APPROVED'
        ).length,
        summary.benchmarkEligible
      ]
        .map(escapeCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pgq-001-garment-registry-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openEditor = (g: GarmentRecord) => {
    setEditingGarment(g);
    setEditDraft({
      displayName: g.displayName,
      subtype: g.subtype,
      physicalSizeLabel: g.physicalSizeLabel,
      rightsClearanceState: g.rightsClearanceState,
      ownershipNotes: g.ownershipNotes
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGarment) return;
    try {
      const res = await updateGarment(editingGarment.id, {
        ...editDraft,
        sizeLabelState: editDraft.physicalSizeLabel.trim() ? 'recorded' : 'not-recorded',
        changeSummary: 'Edited garment metadata from Garment Registry'
      });
      applyWorkspace(res.workspace);
      setEditingGarment(null);
      showNotice('success', `Saved revision v${res.garment.recordVersion} for ${res.garment.id}.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update garment.');
    }
  };

  const executeLifecycleOrDelete = async () => {
    if (!confirmAction) return;
    try {
      if (confirmAction.mode === 'delete') {
        const res = await deleteEmptyGarment(confirmAction.garmentId);
        applyWorkspace(res.workspace);
        showNotice('info', `Removed empty garment ${confirmAction.garmentId}.`);
      } else {
        const nextState = confirmAction.mode === 'archive' ? 'archived' : 'withdrawn';
        const res = await changeGarmentLifecycle(confirmAction.garmentId, {
          lifecycleState: nextState,
          reason: `Operator selected ${nextState} in Garment Registry`
        });
        applyWorkspace(res.workspace);
        showNotice('info', `Updated ${confirmAction.garmentId} lifecycle to "${nextState}".`);
      }
      setConfirmAction(null);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Lifecycle update failed.');
      setConfirmAction(null);
    }
  };

  return (
    <div data-testid="garment-registry-view" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            PGQ-001 · Authoritative Garment Catalog
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">Garment Registry</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateCollectionModalOpen(true)}
            data-testid="registry-new-collection-btn"
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Collection
          </button>
          <button
            type="button"
            onClick={() => handleExportCsv()}
            disabled={filtered.length === 0}
            data-testid="registry-export-csv-btn"
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)] disabled:opacity-45 cursor-pointer"
          >
            Export CSV ({filtered.length})
          </button>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            data-testid="registry-new-garment-btn"
            className="h-9 px-3.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Register Garment
          </button>
        </div>
      </header>

      {/* Collections Quick Strip */}
      {workspace.store.collections.length > 0 && (
        <section
          aria-label="Dataset Collections"
          data-testid="registry-collections-strip"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          <button
            type="button"
            onClick={() => setCollectionFilter('all')}
            className={`px-3 py-1.5 rounded-xs border text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              collectionFilter === 'all'
                ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)] font-medium'
                : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] hover:text-[var(--patroner-ink)]'
            }`}
          >
            All Collections ({workspace.store.garments.filter(g => g.lifecycleState === 'active').length})
          </button>
          {workspace.store.collections.map(col => {
            const count = workspace.store.garments.filter(
              g => g.lifecycleState === 'active' && g.collectionId === col.id
            ).length;
            const active = collectionFilter === col.id;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => setCollectionFilter(active ? 'all' : col.id)}
                className={`px-3 py-1.5 rounded-xs border text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)] font-medium'
                    : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)]'
                }`}
              >
                <span>{col.name}</span>
                <span className="font-mono text-[10px] opacity-75 ms-1.5">
                  {col.code} · {count}
                </span>
              </button>
            );
          })}
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--patroner-ink-muted)]" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search ID, name, subtype, rack tag…"
            className="w-full h-9 ps-8 pe-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
          />
        </div>

        <select
          aria-label="Filter by category"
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
          aria-label="Filter by collection"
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
          aria-label="Filter by rights clearance"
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
          aria-label="Filter by lifecycle state"
          value={lifecycleFilter}
          onChange={e => setLifecycleFilter(e.target.value)}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
        >
          <option value="active">Active</option>
          <option value="archived">Archived</option>
          <option value="withdrawn">Withdrawn</option>
          <option value="all">All States</option>
        </select>
      </div>

      {/* Confirmation Banner */}
      {confirmAction && (
        <div className="p-3 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            Confirm <strong>{confirmAction.mode}</strong> for garment{' '}
            <code className="font-mono">{confirmAction.garmentId}</code>? Evidence provenance is
            protected against silent deletion.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void executeLifecycleOrDelete()}
              className="px-3 py-1 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="px-3 py-1 rounded-xs border border-[var(--patroner-status-warn-border)] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Multi-Select Batch Action Bar */}
      {activeSelectedIds.length > 0 && (
        <div
          data-testid="registry-batch-action-bar"
          className="px-4 py-2.5 rounded-xs border border-[var(--patroner-ink)] bg-[var(--patroner-surface)] flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <span className="font-mono font-medium tabular-nums">
            {activeSelectedIds.length} garment{activeSelectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Target benchmark split for selected garments"
              value={batchSplitTarget}
              onChange={e => setBatchSplitTarget(e.target.value as BenchmarkSplitName)}
              className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-xs"
            >
              <option value="development">development</option>
              <option value="qualification">qualification</option>
              <option value="holdout">holdout</option>
              <option value="unassigned">unassigned</option>
            </select>
            <button
              type="button"
              disabled={applyingBatch}
              data-testid="registry-batch-assign-split-btn"
              onClick={() => void handleBatchAssignSplit()}
              className="h-8 px-3 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer disabled:opacity-50"
            >
              {applyingBatch ? 'Assigning…' : 'Assign Split'}
            </button>
            <button
              type="button"
              onClick={() =>
                handleExportCsv(filtered.filter(g => activeSelectedIds.includes(g.id)))
              }
              className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
            >
              Export Selected CSV
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="h-8 px-2.5 rounded-xs text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Registry Table */}
      {filtered.length === 0 ? (
        <div className="p-10 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center space-y-2">
          <p className="font-serif text-lg font-semibold">No Garments Registered Yet</p>
          <p className="text-xs text-[var(--patroner-ink-muted)] max-w-md mx-auto">
            PGQ-001 starts with 0 garments so every record reflects a real project or workshop-owned
            physical garment.
          </p>
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="mt-2 px-4 py-2 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium cursor-pointer"
          >
            + Register First Garment
          </button>
        </div>
      ) : (
        <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-x-auto">
          <table className="w-full text-xs border-collapse text-start">
            <thead>
              <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                <th className="py-2.5 ps-4 pe-2 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all visible garments"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-3 text-start">Garment</th>
                <th className="py-2.5 px-3 text-start">Category</th>
                <th className="py-2.5 px-3 text-start">Rights</th>
                <th className="py-2.5 px-3 text-start">E1 / E2 / E3</th>
                <th className="py-2.5 px-3 text-start">Rev</th>
                <th className="py-2.5 px-4 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--patroner-border)]">
              {filtered.map(g => {
                const summary = summarizeGarmentEvidence(g, workspace.store);
                const cat = getCategoryTarget(g.category);
                const thumb = workspace.store.evidenceImages.find(i => i.garmentId === g.id);
                const isSelected = activeSelectedIds.includes(g.id);
                return (
                  <tr
                    key={g.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-[var(--patroner-surface-muted)]'
                        : 'hover:bg-[var(--patroner-surface-muted)]'
                    }`}
                  >
                    <td className="py-2.5 ps-4 pe-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${g.id}`}
                        checked={isSelected}
                        onChange={() => toggleRowSelection(g.id)}
                        className="cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] overflow-hidden shrink-0 flex items-center justify-center">
                          {thumb ? (
                            <img
                              src={thumb.previewUrl}
                              alt={g.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Camera className="w-4 h-4 opacity-40" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                            {g.id}
                          </p>
                          <button
                            type="button"
                            data-testid={`registry-open-dossier-${g.id}`}
                            onClick={() => openGarmentDossier(g.id)}
                            className="font-medium truncate max-w-[220px] block text-start hover:underline underline-offset-2 cursor-pointer"
                          >
                            {g.displayName}
                          </button>
                          <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate max-w-[220px]">
                            {g.subtype}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{cat.label}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                      {g.rightsClearanceState}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                      <span className="me-2">E1:{summary.evidenceCount}</span>
                      <span className="me-2">
                        E2:{summary.hasE2HumanGroundTruth ? 'OK' : summary.adjudicationStatus}
                      </span>
                      <span>E3:{summary.hasE3OriginalApprovedPattern ? 'YES' : '—'}</span>
                      {summary.benchmarkEligible && (
                        <CheckCircle2 className="w-3.5 h-3.5 inline ms-1.5 text-[var(--patroner-status-ok-ink)]" />
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">v{g.recordVersion}</td>
                    <td className="py-2.5 px-4 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openGarmentDossier(g.id)}
                          title="Open Garment Detail Dossier"
                          className="h-7 px-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          Dossier
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGarmentId(g.id);
                            onOpenSubModule('visual-capture-studio');
                          }}
                          title="Open Evidence Studio"
                          className="h-7 px-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Camera className="w-3 h-3" />
                          E1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGarmentId(g.id);
                            onOpenSubModule('annotation-workspace');
                          }}
                          title="Open Annotation Workspace"
                          className="h-7 px-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ClipboardCheck className="w-3 h-3" />
                          E2
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGarmentId(g.id);
                            onOpenSubModule('technical-pattern-vault');
                          }}
                          title="Open Technical Pattern Vault"
                          className="h-7 px-2 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-canvas)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileCode2 className="w-3 h-3" />
                          E3
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditor(g)}
                          title="Edit metadata & history"
                          className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] inline-flex items-center justify-center hover:bg-[var(--patroner-canvas)] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ garmentId: g.id, mode: 'archive' })}
                          title="Archive garment"
                          className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] inline-flex items-center justify-center hover:bg-[var(--patroner-canvas)] cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        {summary.evidenceCount === 0 &&
                          summary.patternCount === 0 &&
                          !(workspace.storageMode === 'postgresql-rls' && g.history.length > 0) && (
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ garmentId: g.id, mode: 'delete' })}
                              title="Delete empty record"
                              className="h-7 w-7 rounded-xs border border-[var(--patroner-status-err-border)] text-[var(--patroner-status-err-ink)] inline-flex items-center justify-center hover:bg-[var(--patroner-status-err-bg)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inline Metadata & Revision History Modal */}
      {editingGarment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Garment Metadata"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                  {editingGarment.id} · Revision v{editingGarment.recordVersion}
                </p>
                <h2 className="font-serif text-lg font-semibold">Edit Garment &amp; History</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingGarment(null)}
                className="h-8 w-8 rounded-xs flex items-center justify-center hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 text-xs">
              <label className="space-y-1 block">
                <span className="font-medium">Display Name</span>
                <input
                  type="text"
                  required
                  value={editDraft.displayName}
                  onChange={e => setEditDraft(d => ({ ...d, displayName: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="font-medium">Subtype</span>
                  <input
                    type="text"
                    required
                    value={editDraft.subtype}
                    onChange={e => setEditDraft(d => ({ ...d, subtype: e.target.value }))}
                    className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-medium">Size Label</span>
                  <input
                    type="text"
                    value={editDraft.physicalSizeLabel}
                    onChange={e =>
                      setEditDraft(d => ({ ...d, physicalSizeLabel: e.target.value }))
                    }
                    className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
              </div>
              <label className="space-y-1 block">
                <span className="font-medium">Rights Clearance</span>
                <select
                  value={editDraft.rightsClearanceState}
                  onChange={e =>
                    setEditDraft(d => ({
                      ...d,
                      rightsClearanceState: e.target.value as RightsClearanceState
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                >
                  <option value="cleared-owned">Cleared (Owned)</option>
                  <option value="pending-verification">Pending Verification</option>
                  <option value="restricted">Restricted</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>

              <div className="pt-2 border-t border-[var(--patroner-border)] space-y-1.5">
                <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)] flex items-center gap-1">
                  <History className="w-3 h-3" />
                  Version History ({editingGarment.history.length})
                </p>
                <ul className="max-h-28 overflow-y-auto space-y-1">
                  {editingGarment.history.map(h => (
                    <li
                      key={h.id}
                      className="text-[11px] p-1.5 rounded-xs bg-[var(--patroner-surface-muted)] flex justify-between gap-2"
                    >
                      <span>
                        <strong>v{h.version}</strong> · {h.summary}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                        {h.actor}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingGarment(null)}
                  className="px-3 py-1.5 rounded-xs border border-[var(--patroner-border)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
                >
                  Save Revision
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
