/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  MapPin,
  Scale,
  ShieldAlert,
  UserCheck,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type {
  AdjudicatedFieldDecision,
  AnnotationConfidence,
  AnnotationFieldKey,
  AnnotationFieldObservation,
  AnnotationObservationStatus,
  AnnotationRegionMarker,
  ReviewerSlot
} from '../domain/types';
import {
  ANNOTATION_TAXONOMY,
  computeReviewComparison,
  createEmptyObservationMap
} from '../domain/rules';
import {
  saveHumanAnnotation,
  saveReviewAssignment,
  submitAdjudication
} from '../../../services/dataset-atelier/client';
import { fetchAdminUsers, type AuthUserSummary } from '../../../services/auth/client';
import { useAuthSession } from '../../../state/AuthSessionContext';
import { useDatasetAtelier } from '../DatasetAtelierContext';

// ============================================================================
// Human Annotation Workspace (Image-First + Region Markers + 20-Field Taxonomy)
// ============================================================================

export const AnnotationWorkspaceView: React.FC = () => {
  const {
    workspace,
    selectedGarment,
    selectedGarmentId,
    setSelectedGarmentId,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();
  const { user, hasRole, postgresRlsActive } = useAuthSession();

  const activeSlot: ReviewerSlot | null = hasRole('reviewer_a')
    ? 'reviewer-a'
    : hasRole('reviewer_b')
      ? 'reviewer-b'
      : null;

  const [observations, setObservations] = useState<
    Record<AnnotationFieldKey, AnnotationFieldObservation>
  >(() => createEmptyObservationMap());
  const [regionMarkers, setRegionMarkers] = useState<AnnotationRegionMarker[]>([]);
  const [reviewerComments, setReviewerComments] = useState('');
  const [activeGroup, setActiveGroup] = useState<
    'identity' | 'form' | 'components' | 'construction' | 'material'
  >('identity');
  const [requiredOnly, setRequiredOnly] = useState(false);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [pinPlacementMode, setPinPlacementMode] = useState(false);
  const [pendingPinLabel, setPendingPinLabel] = useState('Visible seam / closure');
  const [saving, setSaving] = useState(false);

  const garmentImages = useMemo(() => {
    if (!workspace || !selectedGarment) return [];
    return workspace.store.evidenceImages.filter(i => i.garmentId === selectedGarment.id);
  }, [workspace, selectedGarment]);

  const activeEvidence =
    garmentImages.find(i => i.id === selectedEvidenceId) ?? garmentImages[0] ?? null;

  const currentAssignment = useMemo(() => {
    if (!workspace || !selectedGarment) return null;
    return workspace.store.reviewAssignments.find(r => r.garmentId === selectedGarment.id) ?? null;
  }, [workspace, selectedGarment]);

  const isAssignedToActiveSlot = useMemo(() => {
    if (!activeSlot || !user || !currentAssignment) return false;
    return activeSlot === 'reviewer-a'
      ? currentAssignment.reviewerA.reviewerUserId === user.id
      : currentAssignment.reviewerB.reviewerUserId === user.id;
  }, [activeSlot, user, currentAssignment]);

  const latestSlotAnnotation = useMemo(() => {
    if (!workspace || !selectedGarment || !activeSlot) return null;
    return (
      workspace.store.annotations
        .filter(a => a.garmentId === selectedGarment.id && a.reviewerSlot === activeSlot)
        .sort((a, b) => b.revision - a.revision)[0] ?? null
    );
  }, [workspace, selectedGarment, activeSlot]);

  useEffect(() => {
    if (!selectedGarment || !workspace) return;
    if (latestSlotAnnotation) {
      setObservations({ ...createEmptyObservationMap(), ...latestSlotAnnotation.observations });
      setRegionMarkers([...latestSlotAnnotation.regionMarkers]);
      setReviewerComments(latestSlotAnnotation.reviewerComments);
    } else {
      setObservations(createEmptyObservationMap());
      setRegionMarkers([]);
      setReviewerComments('');
    }
  }, [selectedGarment, workspace, activeSlot, latestSlotAnnotation]);

  if (!workspace) return null;

  const activeGarments = workspace.store.garments.filter(g => g.lifecycleState === 'active');
  const isLocked = Boolean(latestSlotAnnotation?.locked);
  const canEditAnnotation = Boolean(activeSlot && isAssignedToActiveSlot && !isLocked);

  const updateField = (
    key: AnnotationFieldKey,
    patch: Partial<AnnotationFieldObservation>
  ) => {
    if (!canEditAnnotation) return;
    setObservations(prev => ({
      ...prev,
      [key]: { ...prev[key], ...patch }
    }));
  };

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinPlacementMode || !activeEvidence || !canEditAnnotation) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    const marker: AnnotationRegionMarker = {
      id: `pin_${Date.now().toString(36)}`,
      evidenceId: activeEvidence.id,
      xPct: Math.max(0, Math.min(100, xPct)),
      yPct: Math.max(0, Math.min(100, yPct)),
      label: pendingPinLabel.trim() || 'Observed detail'
    };
    setRegionMarkers(prev => [...prev, marker]);
    setPinPlacementMode(false);
  };

  const handlePersist = async (action: 'save-draft' | 'submit' | 'create-revision') => {
    if (!selectedGarment || !activeSlot || !isAssignedToActiveSlot) return;
    setSaving(true);
    try {
      const res = await saveHumanAnnotation(selectedGarment.id, activeSlot, {
        action,
        observations,
        regionMarkers,
        reviewerComments
      });
      applyWorkspace(res.workspace);
      showNotice(
        'success',
        action === 'submit'
          ? `Submitted & locked ${activeSlot} E2 annotation v${res.annotation.revision} for ${selectedGarment.id}.`
          : action === 'create-revision'
            ? `Created new editable revision v${res.annotation.revision} for ${activeSlot}.`
            : `Saved ${activeSlot} draft v${res.annotation.revision}.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to save annotation.');
    } finally {
      setSaving(false);
    }
  };

  const visibleFields = ANNOTATION_TAXONOMY.filter(
    f => f.group === activeGroup && (!requiredOnly || f.required)
  );
  const completedCount = Object.values(observations).filter(
    o => o.status !== 'unknown' || Boolean(o.value)
  ).length;

  return (
    <div data-testid="annotation-workspace-view" className="space-y-4 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-3.5 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            E2 Human Ground Truth · Blind Dual-Review Discipline
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">
            Human Annotation Workspace
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select garment to annotate"
            value={selectedGarmentId ?? ''}
            onChange={e => setSelectedGarmentId(e.target.value || null)}
            className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs min-w-[200px]"
          >
            {activeGarments.length === 0 ? (
              <option value="">No garments registered</option>
            ) : (
              activeGarments.map(g => (
                <option key={g.id} value={g.id}>
                  {g.id} — {g.displayName}
                </option>
              ))
            )}
          </select>

          {/* Server-Derived Authenticated Reviewer Identity Badge (no client role switching) */}
          <div
            data-testid="annotation-authenticated-slot-badge"
            className="h-9 px-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-xs font-mono inline-flex items-center gap-2"
          >
            <Lock className="w-3.5 h-3.5 text-[var(--patroner-ink-muted)]" />
            <span>
              {activeSlot
                ? `${activeSlot === 'reviewer-a' ? 'Reviewer A' : 'Reviewer B'} · ${user?.displayName ?? ''}`
                : `Non-Reviewer Role · ${user?.displayName ?? ''}`}
            </span>
          </div>
        </div>
      </header>

      {/* PF-02 Server-Enforced Blind Dual-Review Isolation Banner */}
      <div className="px-3.5 py-2.5 rounded-xs border border-[var(--patroner-status-ok-border)] bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] text-[11px] flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          <strong>Server-Enforced Blind Dual-Review Isolation:</strong> Reviewer slot and
          attribution are derived exclusively from your authenticated session. Peer drafts,
          unsubmitted peer reviews, E3 original patterns, AI suggestions, and audit logs are hidden
          server-side. (
          {postgresRlsActive
            ? 'PF-02 PostgreSQL FORCE RLS multi-tenant isolation active.'
            : 'Local development file mode; PostgreSQL FORCE RLS enforced when database URL is configured.'}
          )
        </span>
      </div>

      {selectedGarment && (!activeSlot || !isAssignedToActiveSlot) && (
        <div
          data-testid="annotation-assignment-warning"
          className="px-3.5 py-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] text-xs"
        >
          {!activeSlot
            ? 'Your authenticated account does not hold the reviewer_a or reviewer_b role. Annotation submission is restricted to assigned human reviewers.'
            : `You are not currently assigned to ${activeSlot} for ${selectedGarment.id}. Ask a Dataset Administrator to assign your account in Review & Adjudication before annotating.`}
        </div>
      )}

      {!selectedGarment ? (
        <div className="p-10 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center text-xs text-[var(--patroner-ink-muted)]">
          Register a garment and upload E1 photographs to start human annotation.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Image-First Zoomable Evidence & Region Marker Canvas */}
          <section className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">
                E1 Visual Reference ({garmentImages.length} view{garmentImages.length === 1 ? '' : 's'})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!activeEvidence || !canEditAnnotation}
                  onClick={() => setPinPlacementMode(v => !v)}
                  className={`h-7 px-2 rounded-xs border text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 ${
                    pinPlacementMode
                      ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                      : 'border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)]'
                  }`}
                >
                  <MapPin className="w-3 h-3" />
                  {pinPlacementMode ? 'Click Image to Pin' : 'Add Pin'}
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPct(z => Math.max(75, z - 25))}
                  aria-label="Zoom out"
                  className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[11px] w-10 text-center">{zoomPct}%</span>
                <button
                  type="button"
                  onClick={() => setZoomPct(z => Math.min(225, z + 25))}
                  aria-label="Zoom in"
                  className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {pinPlacementMode && (
              <div className="px-4 py-2 bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] flex items-center gap-2 text-xs">
                <span className="text-[11px] text-[var(--patroner-ink-muted)] shrink-0">
                  Pin Label:
                </span>
                <input
                  type="text"
                  value={pendingPinLabel}
                  onChange={e => setPendingPinLabel(e.target.value)}
                  className="flex-1 h-7 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
                />
              </div>
            )}

            <div className="p-4 space-y-3">
              {activeEvidence ? (
                <>
                  <div className="h-[360px] rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-canvas)] overflow-auto flex items-center justify-center">
                    <div
                      onClick={handleImageClick}
                      className={`relative inline-block ${pinPlacementMode ? 'cursor-crosshair' : ''}`}
                      style={{ width: `${zoomPct}%` }}
                    >
                      <img
                        src={activeEvidence.previewUrl}
                        alt={activeEvidence.viewType}
                        className="w-full h-auto block select-none"
                      />
                      {regionMarkers
                        .filter(m => m.evidenceId === activeEvidence.id)
                        .map((m, idx) => (
                          <span
                            key={m.id}
                            style={{ left: `${m.xPct}%`, top: `${m.yPct}%` }}
                            title={m.label}
                            className="absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-xs bg-[var(--patroner-chrome-bg)] text-[var(--patroner-chrome-ink)] border border-white text-[10px] font-mono shadow-md"
                          >
                            #{idx + 1} {m.label}
                          </span>
                        ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {garmentImages.map(img => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setSelectedEvidenceId(img.id)}
                        className={`shrink-0 w-18 rounded-xs border overflow-hidden cursor-pointer ${
                          activeEvidence.id === img.id
                            ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
                            : 'border-[var(--patroner-border)]'
                        }`}
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.viewType}
                          className="w-full h-12 object-cover"
                        />
                        <p className="px-1 py-0.5 text-[9px] font-mono uppercase truncate bg-[var(--patroner-surface-muted)]">
                          {img.viewType}
                        </p>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="h-[260px] flex flex-col items-center justify-center text-xs text-[var(--patroner-ink-muted)] gap-1.5">
                  <Camera className="w-7 h-7 opacity-40" />
                  <p>No E1 photographs uploaded for {selectedGarment.id} yet.</p>
                </div>
              )}
            </div>
          </section>

          {/* Right: Structured 20-Field Taxonomy Inspector */}
          <section className="xl:col-span-6 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-medium inline-flex items-center">
                  {user?.displayName ?? 'Authenticated Reviewer'}
                </span>
                <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                  {completedCount}/{ANNOTATION_TAXONOMY.length} recorded
                </span>
              </div>

              {isLocked ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border border-[var(--patroner-status-ok-border)] font-mono text-[10px]">
                    <Lock className="w-3 h-3" />
                    LOCKED v{latestSlotAnnotation?.revision}
                  </span>
                  <button
                    type="button"
                    disabled={saving || !activeSlot || !isAssignedToActiveSlot}
                    onClick={() => void handlePersist('create-revision')}
                    className="h-7 px-2.5 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] text-[11px] cursor-pointer disabled:opacity-45"
                  >
                    New Revision
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={saving || !canEditAnnotation}
                    data-testid="annotation-save-draft-btn"
                    onClick={() => void handlePersist('save-draft')}
                    className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer disabled:opacity-45"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving || !canEditAnnotation}
                    data-testid="annotation-submit-lock-btn"
                    onClick={() => void handlePersist('submit')}
                    className="h-8 px-3 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 cursor-pointer disabled:opacity-45"
                  >
                    Submit &amp; Lock
                  </button>
                </div>
              )}
            </div>

            {/* Taxonomy Group Tabs + Required-Only Filter */}
            <div className="px-3 pt-2.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--patroner-surface-muted)]">
              <div className="flex items-center gap-1 overflow-x-auto">
                {(
                  [
                    ['identity', 'Identity'],
                    ['form', 'Form'],
                    ['components', 'Components'],
                    ['construction', 'Construction'],
                    ['material', 'Material & Detail']
                  ] as const
                ).map(([key, label]) => {
                  const groupFields = ANNOTATION_TAXONOMY.filter(f => f.group === key);
                  const groupDone = groupFields.filter(
                    f => observations[f.key]?.status !== 'unknown' || Boolean(observations[f.key]?.value)
                  ).length;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveGroup(key)}
                      className={`px-2.5 py-1.5 text-[11px] font-medium border-b-2 whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                        activeGroup === key
                          ? 'border-[var(--patroner-ink)] text-[var(--patroner-ink)]'
                          : 'border-transparent text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)]'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="font-mono tabular-nums text-[10px] opacity-75">
                        {groupDone}/{groupFields.length}
                      </span>
                    </button>
                  );
                })}
              </div>
              <label className="pb-1.5 inline-flex items-center gap-1.5 text-[10px] font-mono text-[var(--patroner-ink-muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={requiredOnly}
                  onChange={e => setRequiredOnly(e.target.checked)}
                />
                <span>Required only</span>
              </label>
            </div>

            {/* Active Group Fields */}
            <div className="p-4 space-y-3 max-h-[430px] overflow-y-auto">
              {activeGroup === 'material' && (
                <div className="p-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] text-[11px]">
                  <strong>Visual Appearance Only:</strong> Never assert fiber composition (e.g.,
                  &ldquo;100% silk&rdquo;) purely from photographs unless a physical label view is
                  clearly observed.
                </div>
              )}

              {visibleFields.map(field => {
                const obs = observations[field.key];
                return (
                  <div
                    key={field.key}
                    className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[var(--patroner-ink)]">
                          {field.label}
                          {field.required ? ' *' : ''}
                        </span>
                        <p className="text-[10px] text-[var(--patroner-ink-muted)]">{field.hint}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`${field.label} observation status`}
                          disabled={!canEditAnnotation}
                          value={obs.status}
                          onChange={e =>
                            updateField(field.key, {
                              status: e.target.value as AnnotationObservationStatus
                            })
                          }
                          className="h-7 px-1.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[11px]"
                        >
                          <option value="observed">Observed</option>
                          <option value="inferred">Inferred</option>
                          <option value="unknown">Unknown</option>
                          <option value="not-visible">Not Visible</option>
                          <option value="not-applicable">Not Applicable</option>
                        </select>
                        <select
                          aria-label={`${field.label} confidence`}
                          disabled={!canEditAnnotation}
                          value={obs.confidence ?? ''}
                          onChange={e =>
                            updateField(field.key, {
                              confidence: (e.target.value || null) as AnnotationConfidence | null
                            })
                          }
                          className="h-7 px-1.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[11px]"
                        >
                          <option value="">Conf: —</option>
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </div>
                    </div>

                    <input
                      type="text"
                      disabled={!canEditAnnotation}
                      data-testid={`annotation-field-${field.key}`}
                      value={obs.value ?? ''}
                      onChange={e =>
                        updateField(field.key, {
                          value: e.target.value || null,
                          status:
                            e.target.value.trim() && obs.status === 'unknown'
                              ? 'observed'
                              : obs.status
                        })
                      }
                      placeholder={
                        field.suggestedValues
                          ? `e.g. ${field.suggestedValues.slice(0, 3).join(', ')}`
                          : 'Enter observed value or leave blank if unknown'
                      }
                      className="w-full h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs"
                    />

                    {field.suggestedValues && field.suggestedValues.length > 0 && canEditAnnotation && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {field.suggestedValues.slice(0, 6).map(val => {
                          const isSelected = (obs.value ?? '').toLowerCase() === val.toLowerCase();
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() =>
                                updateField(field.key, {
                                  value: val,
                                  status: obs.status === 'unknown' ? 'observed' : obs.status
                                })
                              }
                              className={`px-2 py-0.5 rounded-xs border text-[10px] cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                                  : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] hover:text-[var(--patroner-ink)]'
                              }`}
                            >
                              {val}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <label className="space-y-1 block pt-1">
                <span className="font-medium">Reviewer Summary Comments</span>
                <textarea
                  rows={2}
                  disabled={!canEditAnnotation}
                  value={reviewerComments}
                  onChange={e => setReviewerComments(e.target.value)}
                  placeholder="Optional ambiguity notes for adjudicator review…"
                  className="w-full p-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Dual Independent Review Comparison & Adjudication Workspace
// ============================================================================

export const ReviewAdjudicationView: React.FC = () => {
  const {
    workspace,
    selectedGarment,
    selectedGarmentId,
    setSelectedGarmentId,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();
  const { user, hasPermission } = useAuthSession();

  const canAssign = hasPermission('review:assign');
  const canAdjudicate = hasPermission('adjudication:resolve');

  const [directoryUsers, setDirectoryUsers] = useState<readonly AuthUserSummary[]>([]);
  const [reviewerAUserId, setReviewerAUserId] = useState('');
  const [reviewerBUserId, setReviewerBUserId] = useState('');
  const [summaryJustification, setSummaryJustification] = useState('');
  const [decisions, setDecisions] = useState<
    Partial<Record<AnnotationFieldKey, Omit<AdjudicatedFieldDecision, 'fieldKey'>>>
  >({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!canAssign) return;
    let active = true;
    fetchAdminUsers()
      .then(res => {
        if (active) setDirectoryUsers(res.users);
      })
      .catch(() => {
        // Directory lookup is optional when user lacks directory access
      });
    return () => {
      active = false;
    };
  }, [canAssign]);

  const reviewerAOptions = useMemo(
    () => directoryUsers.filter(u => u.status === 'active' && u.roles.includes('reviewer_a')),
    [directoryUsers]
  );
  const reviewerBOptions = useMemo(
    () => directoryUsers.filter(u => u.status === 'active' && u.roles.includes('reviewer_b')),
    [directoryUsers]
  );

  const assignment = useMemo(() => {
    if (!workspace || !selectedGarment) return null;
    return workspace.store.reviewAssignments.find(r => r.garmentId === selectedGarment.id) ?? null;
  }, [workspace, selectedGarment]);

  const subA = useMemo(() => {
    if (!workspace || !selectedGarment) return null;
    return (
      workspace.store.annotations
        .filter(
          a =>
            a.garmentId === selectedGarment.id &&
            a.reviewerSlot === 'reviewer-a' &&
            a.status === 'submitted'
        )
        .sort((a, b) => b.revision - a.revision)[0] ?? null
    );
  }, [workspace, selectedGarment]);

  const subB = useMemo(() => {
    if (!workspace || !selectedGarment) return null;
    return (
      workspace.store.annotations
        .filter(
          a =>
            a.garmentId === selectedGarment.id &&
            a.reviewerSlot === 'reviewer-b' &&
            a.status === 'submitted'
        )
        .sort((a, b) => b.revision - a.revision)[0] ?? null
    );
  }, [workspace, selectedGarment]);

  const existingAdj = useMemo(() => {
    if (!workspace || !selectedGarment) return null;
    return workspace.store.adjudications.find(a => a.garmentId === selectedGarment.id) ?? null;
  }, [workspace, selectedGarment]);

  useEffect(() => {
    setReviewerAUserId(assignment?.reviewerA.reviewerUserId ?? '');
    setReviewerBUserId(assignment?.reviewerB.reviewerUserId ?? '');
    if (existingAdj && existingAdj.status === 'resolved') {
      setSummaryJustification(existingAdj.summaryJustification);
    }
  }, [assignment, existingAdj]);

  const comparison = useMemo(() => {
    if (!subA || !subB) return null;
    return computeReviewComparison(subA, subB);
  }, [subA, subB]);

  if (!workspace) return null;

  const activeGarments = workspace.store.garments.filter(g => g.lifecycleState === 'active');

  const handleSaveAssignment = async () => {
    if (!selectedGarment || !canAssign) return;
    try {
      const res = await saveReviewAssignment(selectedGarment.id, {
        reviewerAUserId: reviewerAUserId || null,
        reviewerBUserId: reviewerBUserId || null
      });
      applyWorkspace(res.workspace);
      showNotice('success', `Updated Reviewer A & B assignment for ${selectedGarment.id}.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Assignment failed.');
    }
  };

  const setFieldDecision = (
    key: AnnotationFieldKey,
    source: 'reviewer-a' | 'reviewer-b' | 'synthesized' | 'marked-unknown',
    finalValue: string | null,
    finalStatus: AnnotationObservationStatus,
    justification: string
  ) => {
    setDecisions(prev => ({
      ...prev,
      [key]: { finalValue, finalStatus, resolutionSource: source, justification }
    }));
  };

  const handleLockAdjudication = async () => {
    if (!selectedGarment || !canAdjudicate) return;
    if (summaryJustification.trim().length < 3) {
      showNotice('warning', 'Provide an adjudicator rationale before locking consensus ground truth.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitAdjudication(selectedGarment.id, {
        summaryJustification: summaryJustification.trim(),
        decisions
      });
      applyWorkspace(res.workspace);
      showNotice(
        'success',
        `Locked E2 Adjudicated Ground Truth for ${selectedGarment.id} (original Reviewer A & B submissions preserved).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Adjudication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-testid="review-adjudication-view" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            Dual Independent Review · Side-by-Side Diff &amp; Consensus Sign-Off
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">
            Review &amp; Adjudication
          </h1>
        </div>
        <select
          aria-label="Select garment for adjudication"
          value={selectedGarmentId ?? ''}
          onChange={e => setSelectedGarmentId(e.target.value || null)}
          className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-xs min-w-[220px]"
        >
          {activeGarments.length === 0 ? (
            <option value="">No garments registered</option>
          ) : (
            activeGarments.map(g => (
              <option key={g.id} value={g.id}>
                {g.id} — {g.displayName}
              </option>
            ))
          )}
        </select>
      </header>

      {!selectedGarment ? (
        <div className="p-10 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center text-xs text-[var(--patroner-ink-muted)]">
          Register a garment and complete independent Reviewer A &amp; B submissions to adjudicate.
        </div>
      ) : (
        <>
          {/* Reviewer Assignment Strip (User-ID Bound, OD-04 Enforced) */}
          <section className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex flex-wrap items-end justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              {canAssign ? (
                <>
                  <label className="space-y-1">
                    <span className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)] flex items-center gap-1">
                      <UserCheck className="w-3 h-3" /> Reviewer A ({subA ? 'SUBMITTED' : 'PENDING'})
                    </span>
                    <select
                      aria-label="Assign Reviewer A user"
                      value={reviewerAUserId}
                      onChange={e => setReviewerAUserId(e.target.value)}
                      className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] min-w-[190px]"
                    >
                      <option value="">Unassigned</option>
                      {reviewerAOptions.map(u => (
                        <option key={u.id} value={u.id}>
                          {u.displayName} ({u.email})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)] flex items-center gap-1">
                      <UserCheck className="w-3 h-3" /> Reviewer B ({subB ? 'SUBMITTED' : 'PENDING'})
                    </span>
                    <select
                      aria-label="Assign Reviewer B user"
                      value={reviewerBUserId}
                      onChange={e => setReviewerBUserId(e.target.value)}
                      className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] min-w-[190px]"
                    >
                      <option value="">Unassigned</option>
                      {reviewerBOptions.map(u => (
                        <option key={u.id} value={u.id}>
                          {u.displayName} ({u.email})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSaveAssignment()}
                    className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] font-medium cursor-pointer"
                  >
                    Save Assignment
                  </button>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
                  <span>
                    Reviewer A: <strong>{assignment?.reviewerA.reviewerName || 'Unassigned'}</strong>{' '}
                    ({subA ? 'SUBMITTED' : 'PENDING'})
                  </span>
                  <span>
                    Reviewer B: <strong>{assignment?.reviewerB.reviewerName || 'Unassigned'}</strong>{' '}
                    ({subB ? 'SUBMITTED' : 'PENDING'})
                  </span>
                </div>
              )}
            </div>

            {existingAdj?.status === 'resolved' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border border-[var(--patroner-status-ok-border)] font-mono text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                E2 Ground Truth Locked by {existingAdj.adjudicatorName}
              </span>
            )}
          </section>

          {/* Side-by-Side Comparison & Adjudication Table */}
          {!comparison || !subA || !subB ? (
            <div className="p-8 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center space-y-2 text-xs">
              <Scale className="w-7 h-7 mx-auto opacity-45" />
              <p className="font-serif text-lg font-semibold">
                Awaiting Both Independent Reviewer Submissions
              </p>
              <p className="text-[var(--patroner-ink-muted)] max-w-lg mx-auto">
                Adjudication activates only after both Reviewer A ({subA ? 'Submitted' : 'Pending'})
                and Reviewer B ({subB ? 'Submitted' : 'Pending'}) lock their independent
                annotations in the Annotation Workspace.
              </p>
            </div>
          ) : (
            <section className="space-y-4">
              {/* Diff Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className="p-3 rounded-xs border border-[var(--patroner-status-ok-border)] bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)]">
                  <p className="text-[10px]">AGREED</p>
                  <p className="text-lg font-semibold">{comparison.agreedCount}</p>
                </div>
                <div className="p-3 rounded-xs border border-[var(--patroner-status-err-border)] bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)]">
                  <p className="text-[10px]">CONFLICTS</p>
                  <p className="text-lg font-semibold">{comparison.conflictCount}</p>
                </div>
                <div className="p-3 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)]">
                  <p className="text-[10px]">MISSING OBS.</p>
                  <p className="text-lg font-semibold">{comparison.missingCount}</p>
                </div>
                <div className="p-3 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)]">
                  <p className="text-[10px] text-[var(--patroner-ink-muted)]">CONFIDENCE DIFF</p>
                  <p className="text-lg font-semibold">{comparison.confidenceDiffCount}</p>
                </div>
              </div>

              <div className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-x-auto">
                <table className="w-full text-xs border-collapse text-start">
                  <thead>
                    <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                      <th className="py-2.5 px-3 text-start">Field</th>
                      <th className="py-2.5 px-3 text-start">State</th>
                      <th className="py-2.5 px-3 text-start">Reviewer A ({subA.reviewerName})</th>
                      <th className="py-2.5 px-3 text-start">Reviewer B ({subB.reviewerName})</th>
                      <th className="py-2.5 px-3 text-start">Adjudicator Resolution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--patroner-border)]">
                    {comparison.fields.map(row => {
                      const decision =
                        decisions[row.fieldKey] ?? existingAdj?.decisions[row.fieldKey];
                      const badgeCls =
                        row.outcome === 'agreed'
                          ? 'bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)]'
                          : row.outcome === 'conflict'
                            ? 'bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)]'
                            : 'bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)]';
                      return (
                        <tr key={row.fieldKey}>
                          <td className="py-2 px-3 font-medium whitespace-nowrap">{row.label}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 rounded-xs font-mono text-[10px] uppercase ${badgeCls}`}
                            >
                              {row.outcome}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <p>{row.reviewerA.value ?? '—'}</p>
                            <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                              {row.reviewerA.status}
                              {row.reviewerA.confidence ? ` · ${row.reviewerA.confidence}` : ''}
                            </p>
                          </td>
                          <td className="py-2 px-3">
                            <p>{row.reviewerB.value ?? '—'}</p>
                            <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                              {row.reviewerB.status}
                              {row.reviewerB.confidence ? ` · ${row.reviewerB.confidence}` : ''}
                            </p>
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setFieldDecision(
                                    row.fieldKey,
                                    'reviewer-a',
                                    row.reviewerA.value,
                                    row.reviewerA.status,
                                    'Accepted Reviewer A observation'
                                  )
                                }
                                className={`px-2 py-0.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                                  decision?.resolutionSource === 'reviewer-a'
                                    ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                                    : 'border-[var(--patroner-border)]'
                                }`}
                              >
                                Accept A
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setFieldDecision(
                                    row.fieldKey,
                                    'reviewer-b',
                                    row.reviewerB.value,
                                    row.reviewerB.status,
                                    'Accepted Reviewer B observation'
                                  )
                                }
                                className={`px-2 py-0.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                                  decision?.resolutionSource === 'reviewer-b'
                                    ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                                    : 'border-[var(--patroner-border)]'
                                }`}
                              >
                                Accept B
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setFieldDecision(
                                    row.fieldKey,
                                    'marked-unknown',
                                    null,
                                    'unknown',
                                    'Insufficient visual evidence; marked unknown'
                                  )
                                }
                                className={`px-2 py-0.5 rounded-xs border text-[10px] font-mono cursor-pointer ${
                                  decision?.resolutionSource === 'marked-unknown'
                                    ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                                    : 'border-[var(--patroner-border)]'
                                }`}
                              >
                                Unknown
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Consensus Sign-Off Footer */}
              <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <span className="font-medium block">Authenticated Adjudicator</span>
                    <div className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-between font-mono text-[11px]">
                      <span className="truncate">{user?.displayName ?? 'Signed-in user'}</span>
                      <span className="text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
                        OD-04 SoD
                      </span>
                    </div>
                  </div>
                  <label className="space-y-1 block md:col-span-2">
                    <span className="font-medium">Consensus Justification *</span>
                    <input
                      type="text"
                      disabled={!canAdjudicate}
                      data-testid="adjudication-justification-input"
                      value={summaryJustification}
                      onChange={e => setSummaryJustification(e.target.value)}
                      placeholder="Explain resolution of disagreements and confirm visual evidence basis…"
                      className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] disabled:opacity-50"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[var(--patroner-ink-muted)] flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    Creates separate <code className="font-mono">E2_ADJUDICATED_GROUND_TRUTH</code>{' '}
                    record without overwriting Reviewer A or B submissions (server enforces 3-person
                    SoD).
                  </p>
                  <button
                    type="button"
                    disabled={submitting || !canAdjudicate}
                    data-testid="lock-adjudication-btn"
                    onClick={() => void handleLockAdjudication()}
                    className="h-9 px-4 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 cursor-pointer disabled:opacity-45"
                  >
                    {submitting
                      ? 'Locking Consensus…'
                      : canAdjudicate
                        ? 'Sign Off & Lock E2 Consensus'
                        : 'Adjudicator Role Required'}
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
