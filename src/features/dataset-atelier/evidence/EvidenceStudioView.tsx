/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileCode2,
  GitBranch,
  Maximize2,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type {
  EvidenceViewType,
  PatternApprovalState,
  RightsClearanceState,
  TechnicalPatternClassification,
  TechnicalPatternFormat
} from '../domain/types';
import {
  ALL_EVIDENCE_VIEWS,
  REQUIRED_EVIDENCE_VIEWS,
  summarizeGarmentEvidence
} from '../domain/rules';
import { computePatternVaultSummary } from '../domain/workflow-ops';
import {
  registerTechnicalPattern,
  requestGarmentAiSuggestion,
  updateEvidenceMetadata,
  uploadEvidenceImages
} from '../../../services/dataset-atelier/client';
import { useDatasetAtelier } from '../DatasetAtelierContext';
import { ATELIER_MEDIA } from '../../../design-system/atelier-media';
import { StudioVisualBanner } from '../../../design-system/atelier-visuals';

// ============================================================================
// Visual Capture Studio + Zoomable E1 Image Inspector + Evidence Lineage
// ============================================================================

export const VisualCaptureAndEvidenceView: React.FC = () => {
  const {
    workspace,
    selectedGarment,
    selectedGarmentId,
    setSelectedGarmentId,
    setCreateGarmentModalOpen,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();

  const [stagedFiles, setStagedFiles] = useState<
    Array<{ readonly file: File; readonly previewUrl: string; readonly viewType: EvidenceViewType }>
  >([]);
  const [sourceIdentity, setSourceIdentity] = useState('Patroner Workshop Studio');
  const [captureDate, setCaptureDate] = useState('unknown');
  const [rightsDeclaration, setRightsDeclaration] =
    useState<RightsClearanceState>('cleared-owned');
  const [uploading, setUploading] = useState(false);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const garmentImages = useMemo(() => {
    if (!workspace || !selectedGarment) return [];
    return workspace.store.evidenceImages.filter(i => i.garmentId === selectedGarment.id);
  }, [workspace, selectedGarment]);

  const activeEvidence =
    garmentImages.find(i => i.id === selectedEvidenceId) ?? garmentImages[0] ?? null;
  const activeEvidenceIdx = activeEvidence
    ? garmentImages.findIndex(i => i.id === activeEvidence.id)
    : -1;

  useEffect(() => {
    if (!lightboxOpen || garmentImages.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string') return;
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      } else if (e.key === 'ArrowRight' && garmentImages.length > 1) {
        const nextIdx = (activeEvidenceIdx + 1) % garmentImages.length;
        setSelectedEvidenceId(garmentImages[nextIdx].id);
        setZoomPct(100);
      } else if (e.key === 'ArrowLeft' && garmentImages.length > 1) {
        const prevIdx = (activeEvidenceIdx - 1 + garmentImages.length) % garmentImages.length;
        setSelectedEvidenceId(garmentImages[prevIdx].id);
        setZoomPct(100);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, garmentImages, activeEvidenceIdx]);

  if (!workspace) return null;

  const activeGarments = workspace.store.garments.filter(g => g.lifecycleState === 'active');
  const summary = selectedGarment ? summarizeGarmentEvidence(selectedGarment, workspace.store) : null;
  const latestSuggestion = selectedGarment
    ? workspace.store.aiSuggestions.find(s => s.garmentId === selectedGarment.id) ?? null
    : null;

  const handleFileSelect = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const defaultViews: EvidenceViewType[] = ['front', 'back', 'detail', 'left-side', 'right-side'];
    const existingViews = new Set(garmentImages.map(i => i.viewType));
    const missingOrder = defaultViews.filter(v => !existingViews.has(v));

    const next = Array.from(fileList)
      .slice(0, 5)
      .map((file, idx) => ({
        file,
        previewUrl: URL.createObjectURL(file),
        viewType: missingOrder[idx] ?? 'detail'
      }));
    setStagedFiles(prev => [...prev, ...next].slice(0, 5));
  };

  const handleUpload = async () => {
    if (!selectedGarment || stagedFiles.length === 0) return;
    setUploading(true);
    try {
      const res = await uploadEvidenceImages(selectedGarment.id, {
        files: stagedFiles.map(s => ({ file: s.file, viewType: s.viewType })),
        sourceIdentity: sourceIdentity.trim() || 'Workshop capture',
        captureDate: captureDate.trim() || 'unknown',
        rightsDeclaration
      });
      stagedFiles.forEach(s => URL.revokeObjectURL(s.previewUrl));
      setStagedFiles([]);
      applyWorkspace(res.workspace);
      if (res.evidenceImages[0]) {
        setSelectedEvidenceId(res.evidenceImages[0].id);
      }
      showNotice(
        'success',
        `Ingested ${res.evidenceImages.length} verified E1 photograph(s) for ${selectedGarment.id}.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Evidence upload rejected.');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateView = async (evidenceId: string, viewType: EvidenceViewType) => {
    try {
      const res = await updateEvidenceMetadata(evidenceId, { viewType });
      applyWorkspace(res.workspace);
      showNotice('info', `Updated view label to "${viewType}" (original binary preserved).`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update metadata.');
    }
  };

  const handleRequestHealthCheck = async () => {
    if (!selectedGarment) return;
    setCheckingHealth(true);
    try {
      const res = await requestGarmentAiSuggestion(selectedGarment.id);
      applyWorkspace(res.workspace);
      showNotice('info', 'Generated non-authoritative completeness guidance.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Guidance request failed.');
    } finally {
      setCheckingHealth(false);
    }
  };

  return (
    <div data-testid="visual-capture-studio-view" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            E1 Visual Evidence · Original Preservation &amp; EXIF-Stripped Previews
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">
            Visual Capture &amp; Evidence Studio
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Active garment for visual capture"
            data-testid="capture-garment-select"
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
          <button
            type="button"
            onClick={() => setCreateGarmentModalOpen(true)}
            className="h-9 px-3 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>
      </header>

      {!selectedGarment || !summary ? (
        <StudioVisualBanner
          imageSrc={ATELIER_MEDIA.captureStudio.src}
          imageAlt={ATELIER_MEDIA.captureStudio.alt}
          kicker="E1 Studio · Front · Back · Detail"
          title="Visual Capture Studio"
          actionLabel="+ Register Garment"
          onAction={() => setCreateGarmentModalOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Column: Capture Dropzone & Required-View Progress */}
          <section className="xl:col-span-5 space-y-4">
            {/* Required Views Strip */}
            <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Required Benchmark Views</span>
                <span className="font-mono text-[11px] text-[var(--patroner-ink-muted)]">
                  {REQUIRED_EVIDENCE_VIEWS.length - summary.missingRequiredViews.length} /{' '}
                  {REQUIRED_EVIDENCE_VIEWS.length} complete
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {REQUIRED_EVIDENCE_VIEWS.map(view => {
                  const matchedImg = garmentImages.find(i => i.viewType === view) ?? null;
                  const present = Boolean(matchedImg);
                  return (
                    <button
                      key={view}
                      type="button"
                      disabled={!matchedImg}
                      onClick={() => {
                        if (matchedImg) {
                          setSelectedEvidenceId(matchedImg.id);
                          setZoomPct(100);
                        }
                      }}
                      title={
                        matchedImg
                          ? `Inspect captured ${view} view`
                          : `Upload a ${view} photograph to satisfy PGQ-001`
                      }
                      className={`p-2 rounded-xs border font-mono text-[11px] flex items-center justify-between transition-colors ${
                        present
                          ? 'bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border-[var(--patroner-status-ok-border)] cursor-pointer hover:opacity-90'
                          : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] cursor-default'
                      }`}
                    >
                      <span className="uppercase">{view}</span>
                      {present ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span>—</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drag-and-drop Upload Card */}
            <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3.5 text-xs">
              <label
                data-testid="evidence-upload-dropzone"
                className="block p-6 rounded-xs border-2 border-dashed border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] hover:border-[var(--patroner-ink)] text-center cursor-pointer transition-colors"
              >
                <Upload className="w-6 h-6 mx-auto mb-1.5 text-[var(--patroner-ink-muted)]" />
                <p className="font-medium text-[var(--patroner-ink)]">
                  Drop or Select Garment Photographs (JPEG / PNG / WebP)
                </p>
                <p className="text-[11px] text-[var(--patroner-ink-muted)] mt-0.5">
                  Magic-byte verified · Original preserved intact · Preview EXIF stripped · Max 8 MiB
                </p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  data-testid="evidence-file-input"
                  onChange={e => handleFileSelect(e.target.files)}
                  className="sr-only"
                />
              </label>

              {stagedFiles.length > 0 && (
                <div className="space-y-2">
                  <p className="font-mono text-[10px] uppercase text-[var(--patroner-ink-muted)]">
                    Staged for Ingestion ({stagedFiles.length})
                  </p>
                  {stagedFiles.map((item, idx) => (
                    <div
                      key={`${item.file.name}-${idx}`}
                      className="p-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center gap-2.5"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="w-12 h-12 object-cover rounded-xs border border-[var(--patroner-border)]"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="truncate font-medium">{item.file.name}</p>
                        <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
                          {(item.file.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                      <select
                        aria-label={`View angle for ${item.file.name}`}
                        value={item.viewType}
                        onChange={e =>
                          setStagedFiles(prev =>
                            prev.map((s, i) =>
                              i === idx
                                ? { ...s, viewType: e.target.value as EvidenceViewType }
                                : s
                            )
                          )
                        }
                        className="h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[11px]"
                      >
                        {ALL_EVIDENCE_VIEWS.map(v => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1 block">
                  <span className="text-[11px] font-medium">Source Identity</span>
                  <input
                    type="text"
                    value={sourceIdentity}
                    onChange={e => setSourceIdentity(e.target.value)}
                    className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] font-medium">Capture Date (or unknown)</span>
                  <input
                    type="text"
                    value={captureDate}
                    onChange={e => setCaptureDate(e.target.value)}
                    placeholder="YYYY-MM-DD or unknown"
                    className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[11px] font-medium">Rights Declaration</span>
                <select
                  value={rightsDeclaration}
                  onChange={e => setRightsDeclaration(e.target.value as RightsClearanceState)}
                  className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                >
                  <option value="cleared-owned">Cleared — Owned Workshop Photograph</option>
                  <option value="pending-verification">Pending Verification</option>
                  <option value="restricted">Restricted</option>
                  <option value="unknown">Unknown</option>
                </select>
              </label>

              <button
                type="button"
                disabled={stagedFiles.length === 0 || uploading}
                data-testid="upload-evidence-submit-btn"
                onClick={() => void handleUpload()}
                className="w-full h-9 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                {uploading
                  ? 'Verifying & Storing Originals…'
                  : `Ingest ${stagedFiles.length || ''} E1 Photograph(s)`}
              </button>
            </div>

            {/* Non-Authoritative Dataset Health Assistant */}
            <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Dataset Health Assistant
                </span>
                <button
                  type="button"
                  disabled={checkingHealth}
                  onClick={() => void handleRequestHealthCheck()}
                  className="px-2.5 py-1 rounded-xs border border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)] text-[11px] cursor-pointer"
                >
                  {checkingHealth ? 'Checking…' : 'Check Completeness'}
                </button>
              </div>
              {latestSuggestion ? (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-mono uppercase text-[var(--patroner-status-warn-ink)]">
                    AI Suggestion — Non-Authoritative
                  </p>
                  <p>{latestSuggestion.summary}</p>
                  {latestSuggestion.visibleDetailHints.map(hint => (
                    <p key={hint} className="text-[11px] text-[var(--patroner-ink-muted)]">
                      • {hint}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                  Run a non-authoritative completeness check for missing views and resolution
                  warnings. Never alters E1/E2/E3 truth.
                </p>
              )}
            </div>
          </section>

          {/* Right Column: Zoomable Image Inspector & Evidence Lineage */}
          <section className="xl:col-span-7 space-y-4">
            <div className="rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  Zoomable E1 Image Inspector ({garmentImages.length} captured)
                </span>
                {activeEvidence && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setZoomPct(z => Math.max(50, z - 25))}
                      aria-label="Zoom out"
                      className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-[11px] w-11 text-center">{zoomPct}%</span>
                    <button
                      type="button"
                      onClick={() => setZoomPct(z => Math.min(250, z + 25))}
                      aria-label="Zoom in"
                      className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      data-testid="evidence-open-lightbox-btn"
                      aria-label="Open full-screen inspection lightbox"
                      title="Open full-screen lightbox"
                      className="h-7 w-7 rounded-xs border border-[var(--patroner-border)] flex items-center justify-center hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href={activeEvidence.originalUrl}
                      className="h-7 px-2 rounded-xs border border-[var(--patroner-border)] inline-flex items-center gap-1 text-[11px] hover:bg-[var(--patroner-surface-muted)]"
                    >
                      <Download className="w-3 h-3" />
                      Original
                    </a>
                  </div>
                )}
              </div>

              {/* Full-Screen Keyboard-Navigable Inspection Lightbox */}
              {lightboxOpen && activeEvidence && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="E1 Photograph Full-Resolution Lightbox"
                  data-testid="evidence-lightbox-modal"
                  className="fixed inset-0 z-50 bg-black/85 text-white flex flex-col"
                  onClick={e => {
                    if (e.target === e.currentTarget) setLightboxOpen(false);
                  }}
                >
                  <div className="px-5 py-3 border-b border-white/15 flex items-center justify-between gap-4 text-xs">
                    <div className="font-mono flex flex-wrap items-center gap-3">
                      <span className="uppercase font-semibold">{activeEvidence.viewType}</span>
                      <span className="opacity-70">{activeEvidence.originalFileName}</span>
                      <span className="opacity-70">
                        {activeEvidence.width}×{activeEvidence.height}px
                      </span>
                      <span className="opacity-60 hidden sm:inline">
                        SHA-256: {activeEvidence.originalSha256.slice(0, 16)}…
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setZoomPct(z => (z === 100 ? 175 : 100))}
                        className="h-8 px-2.5 rounded-xs border border-white/25 hover:bg-white/10 font-mono text-[11px] cursor-pointer"
                      >
                        {zoomPct}%
                      </button>
                      <button
                        type="button"
                        onClick={() => setLightboxOpen(false)}
                        aria-label="Close lightbox"
                        className="h-8 w-8 rounded-xs border border-white/25 hover:bg-white/10 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-6">
                    {garmentImages.length > 1 && (
                      <button
                        type="button"
                        aria-label="Previous E1 photograph"
                        onClick={() => {
                          const prevIdx =
                            (activeEvidenceIdx - 1 + garmentImages.length) % garmentImages.length;
                          setSelectedEvidenceId(garmentImages[prevIdx].id);
                          setZoomPct(100);
                        }}
                        className="fixed start-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-xs bg-black/60 border border-white/25 flex items-center justify-center hover:bg-black/80 cursor-pointer"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                    )}
                    <img
                      src={activeEvidence.previewUrl}
                      alt={activeEvidence.originalFileName}
                      style={{
                        width: zoomPct === 100 ? 'auto' : `${zoomPct}%`,
                        maxHeight: zoomPct === 100 ? '100%' : 'none',
                        maxWidth: zoomPct === 100 ? '100%' : 'none'
                      }}
                      className="object-contain"
                    />
                    {garmentImages.length > 1 && (
                      <button
                        type="button"
                        aria-label="Next E1 photograph"
                        onClick={() => {
                          const nextIdx = (activeEvidenceIdx + 1) % garmentImages.length;
                          setSelectedEvidenceId(garmentImages[nextIdx].id);
                          setZoomPct(100);
                        }}
                        className="fixed end-4 top-1/2 -translate-y-1/2 h-10 w-10 rounded-xs bg-black/60 border border-white/25 flex items-center justify-center hover:bg-black/80 cursor-pointer"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeEvidence ? (
                <div className="p-4 space-y-4">
                  {/* Zoom Viewport */}
                  <div className="h-[320px] rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-canvas)] overflow-auto flex items-center justify-center">
                    <img
                      src={activeEvidence.previewUrl}
                      alt={activeEvidence.originalFileName}
                      style={{
                        width: `${zoomPct}%`,
                        maxWidth: zoomPct <= 100 ? '100%' : 'none'
                      }}
                      className="object-contain transition-all"
                    />
                  </div>

                  {/* Filmstrip Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {garmentImages.map(img => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => {
                          setSelectedEvidenceId(img.id);
                          setZoomPct(100);
                        }}
                        className={`shrink-0 w-20 rounded-xs border overflow-hidden text-start cursor-pointer ${
                          activeEvidence.id === img.id
                            ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
                            : 'border-[var(--patroner-border)]'
                        }`}
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.viewType}
                          className="w-full h-14 object-cover"
                        />
                        <p className="px-1 py-0.5 text-[9px] font-mono uppercase truncate bg-[var(--patroner-surface-muted)]">
                          {img.viewType}
                        </p>
                      </button>
                    ))}
                  </div>

                  {/* Provenance & Metadata Details */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2 border-t border-[var(--patroner-border)]">
                    <dl className="space-y-1">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--patroner-ink-muted)]">File</dt>
                        <dd className="font-mono truncate">{activeEvidence.originalFileName}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--patroner-ink-muted)]">Dimensions</dt>
                        <dd className="font-mono">
                          {activeEvidence.width}×{activeEvidence.height}px
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--patroner-ink-muted)]">Integrity</dt>
                        <dd className="font-mono font-semibold text-[var(--patroner-status-ok-ink)]">
                          {activeEvidence.integrityState}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2 items-center">
                        <dt className="text-[var(--patroner-ink-muted)]">View Label</dt>
                        <dd>
                          <select
                            aria-label="Edit evidence view label"
                            value={activeEvidence.viewType}
                            onChange={e =>
                              void handleUpdateView(
                                activeEvidence.id,
                                e.target.value as EvidenceViewType
                              )
                            }
                            className="h-7 px-1.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px]"
                          >
                            {ALL_EVIDENCE_VIEWS.map(v => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </dd>
                      </div>
                    </dl>
                    <div className="space-y-1">
                      <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
                        Original SHA-256 Digest
                      </p>
                      <p className="font-mono text-[10px] break-all p-1.5 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                        {activeEvidence.originalSha256}
                      </p>
                      {activeEvidence.qualityWarnings.length > 0 && (
                        <div className="p-2 rounded-xs bg-[var(--patroner-status-warn-bg)] border border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)] text-[11px]">
                          {activeEvidence.qualityWarnings.map(w => (
                            <p key={w}>{w}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-[var(--patroner-ink-muted)]">
                  Upload Front, Back, and Detail photographs for {selectedGarment.id} to inspect
                  them here.
                </div>
              )}
            </div>

            {/* Evidence Lineage Panel */}
            <div className="p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-2.5 text-xs">
              <p className="font-semibold inline-flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5" />
                Evidence Lineage for {selectedGarment.id}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
                  <p className="text-[10px] text-[var(--patroner-ink-muted)]">E1 PHOTOS</p>
                  <p className="font-semibold">{summary.evidenceCount} verified</p>
                </div>
                <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
                  <p className="text-[10px] text-[var(--patroner-ink-muted)]">E2 REVIEWS</p>
                  <p className="font-semibold">
                    A:{summary.reviewerASubmitted ? 'OK' : '—'} · B:
                    {summary.reviewerBSubmitted ? 'OK' : '—'}
                  </p>
                </div>
                <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
                  <p className="text-[10px] text-[var(--patroner-ink-muted)]">ADJUDICATION</p>
                  <p className="font-semibold uppercase">{summary.adjudicationStatus}</p>
                </div>
                <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]">
                  <p className="text-[10px] text-[var(--patroner-ink-muted)]">E3 PATTERNS</p>
                  <p className="font-semibold">
                    {summary.hasE3OriginalApprovedPattern ? 'Original E3' : `${summary.patternCount} ref`}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Technical Pattern Vault (Strict E3 vs AI Reconstruction Separation)
// ============================================================================

export const TechnicalPatternVaultView: React.FC = () => {
  const {
    workspace,
    selectedGarment,
    selectedGarmentId,
    setSelectedGarmentId,
    openGarmentDossier,
    applyWorkspace,
    showNotice
  } = useDatasetAtelier();

  const [classification, setClassification] = useState<TechnicalPatternClassification>(
    'original-approved-production'
  );
  const [sourceFormat, setSourceFormat] = useState<TechnicalPatternFormat>('pdf');
  const [file, setFile] = useState<File | null>(null);
  const [originalFileName, setOriginalFileName] = useState('');
  const [revision, setRevision] = useState('v1.0');
  const [sourceAttribution, setSourceAttribution] = useState('Patroner Workshop CAD Archive');
  const [approvalState, setApprovalState] = useState<PatternApprovalState>('approved');
  const [approvalDate, setApprovalDate] = useState('unknown');
  const [sizeRange, setSizeRange] = useState('EU 34–44');
  const [units, setUnits] = useState<'cm' | 'mm' | 'in' | 'unknown'>('cm');
  const [seamAllowanceMetadata, setSeamAllowanceMetadata] = useState('1.0 cm standard, 3.0 cm hem');
  const [grainlineNotchMetadata, setGrainlineNotchMetadata] = useState('CF straight grain, balance notches marked');
  const [technicalDocumentation, setTechnicalDocumentation] = useState('');
  const [authorityFilter, setAuthorityFilter] = useState<
    'all' | 'e3-ground-truth' | 'ai-reconstruction' | 'other-derived'
  >('all');
  const [patternQuery, setPatternQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!workspace) return null;

  const activeGarments = workspace.store.garments.filter(g => g.lifecycleState === 'active');
  const patterns = selectedGarment
    ? workspace.store.technicalPatterns.filter(p => p.garmentId === selectedGarment.id)
    : [];
  const vaultSummary = computePatternVaultSummary(patterns);
  const normalizedPatternQuery = patternQuery.trim().toLowerCase();
  const filteredPatterns = patterns.filter(pat => {
    if (authorityFilter === 'e3-ground-truth' && !pat.isE3GroundTruth) return false;
    if (
      authorityFilter === 'ai-reconstruction' &&
      pat.classification !== 'ai-generated-reconstruction'
    ) {
      return false;
    }
    if (
      authorityFilter === 'other-derived' &&
      (pat.isE3GroundTruth || pat.classification === 'ai-generated-reconstruction')
    ) {
      return false;
    }
    if (!normalizedPatternQuery) return true;
    return `${pat.originalFileName} ${pat.revision} ${pat.sourceFormat} ${pat.sourceAttribution} ${pat.sizeRange}`
      .toLowerCase()
      .includes(normalizedPatternQuery);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGarment) return;
    const resolvedName = originalFileName.trim() || file?.name || '';
    if (!resolvedName) {
      showNotice('warning', 'Provide a pattern file or reference filename.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await registerTechnicalPattern(selectedGarment.id, {
        file,
        classification,
        sourceFormat,
        originalFileName: resolvedName,
        revision,
        sourceAttribution,
        approvalState:
          classification === 'ai-generated-reconstruction' ? 'not-applicable' : approvalState,
        approvalDate,
        sizeRange,
        units,
        seamAllowanceMetadata,
        grainlineNotchMetadata,
        technicalDocumentation
      });
      applyWorkspace(res.workspace);
      setFile(null);
      setOriginalFileName('');
      setTechnicalDocumentation('');
      showNotice(
        'success',
        `Registered pattern "${res.pattern.originalFileName}" [${res.pattern.authorityLevel}].`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Pattern registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-testid="technical-pattern-vault-view" className="space-y-5 text-start">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--patroner-border)]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            E3 Ground Truth Vault · Strictly Isolated from AI Reconstructions
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold">
            Technical Pattern Vault
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select garment for Pattern Vault"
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
          {selectedGarment && (
            <button
              type="button"
              data-testid="pattern-vault-open-dossier-btn"
              onClick={() => openGarmentDossier(selectedGarment.id)}
              className="h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Dossier
            </button>
          )}
        </div>
      </header>

      {/* Authority & Integrity Summary Strip */}
      <div
        data-testid="pattern-vault-summary-strip"
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--patroner-border)] border border-[var(--patroner-border)] rounded-sm overflow-hidden text-xs"
      >
        <div className="p-3 bg-[var(--patroner-surface)]">
          <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
            E3 Original Approved
          </p>
          <p className="font-mono text-lg font-semibold tabular-nums text-[var(--patroner-status-ok-ink)]">
            {vaultSummary.e3OriginalApprovedCount}
          </p>
        </div>
        <div className="p-3 bg-[var(--patroner-surface)]">
          <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
            AI Recon (Isolated)
          </p>
          <p className="font-mono text-lg font-semibold tabular-nums text-[var(--patroner-status-warn-ink)]">
            {vaultSummary.aiReconstructionCount}
          </p>
        </div>
        <div className="p-3 bg-[var(--patroner-surface)]">
          <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
            SHA-256 Verified Files
          </p>
          <p className="font-mono text-lg font-semibold tabular-nums">
            {vaultSummary.shaVerifiedFileCount}
          </p>
        </div>
        <div className="p-3 bg-[var(--patroner-surface)]">
          <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)]">
            Metadata-Only Refs
          </p>
          <p className="font-mono text-lg font-semibold tabular-nums text-[var(--patroner-ink-muted)]">
            {vaultSummary.metadataOnlyCount}
          </p>
        </div>
      </div>

      {!selectedGarment ? (
        <StudioVisualBanner
          imageSrc={ATELIER_MEDIA.patternTable.src}
          imageAlt={ATELIER_MEDIA.patternTable.alt}
          kicker="E3 Original Ground Truth · AI Recon Isolated"
          title="Technical Pattern Vault"
          compact
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Registration Form */}
          <form
            onSubmit={handleSubmit}
            className="xl:col-span-5 p-4 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] space-y-3 text-xs"
          >
            <h2 className="font-serif text-lg font-semibold">Register Pattern Reference</h2>

            <label className="space-y-1 block">
              <span className="font-medium">Mandatory Classification *</span>
              <select
                data-testid="pattern-classification-select"
                value={classification}
                onChange={e =>
                  setClassification(e.target.value as TechnicalPatternClassification)
                }
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              >
                <option value="original-approved-production">
                  1. Original Approved Production Pattern (E3 Ground Truth)
                </option>
                <option value="original-approval-not-established">
                  2. Original Pattern — Approval Not Established
                </option>
                <option value="technical-reference">3. Technical Reference</option>
                <option value="ai-generated-reconstruction">
                  4. AI-Generated Reconstruction (NOT E3 Ground Truth)
                </option>
                <option value="other-derived">5. Other Derived Pattern</option>
              </select>
            </label>

            {classification === 'ai-generated-reconstruction' && (
              <div className="p-2.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This artifact will be labeled <strong>AI_RECONSTRUCTION_NON_GROUND_TRUTH</strong>{' '}
                  and can never be promoted to E3 ground truth.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="font-medium">Source Format</span>
                <select
                  value={sourceFormat}
                  onChange={e => setSourceFormat(e.target.value as TechnicalPatternFormat)}
                  className="w-full h-9 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                >
                  <option value="pdf">PDF (Attachment)</option>
                  <option value="dxf">DXF (Attachment)</option>
                  <option value="svg">SVG (Attachment — No Inline)</option>
                  <option value="ai">Adobe Illustrator (AI)</option>
                  <option value="raster-png">Raster PNG (Safe Preview)</option>
                  <option value="raster-jpg">Raster JPEG (Safe Preview)</option>
                  <option value="raster-webp">Raster WebP (Safe Preview)</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="font-medium">Revision</span>
                <input
                  type="text"
                  value={revision}
                  onChange={e => setRevision(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="font-medium">Reference File Name *</span>
              <input
                type="text"
                data-testid="pattern-filename-input"
                value={originalFileName}
                onChange={e => setOriginalFileName(e.target.value)}
                placeholder="e.g. PGQ-001-DR-001-block-v1.pdf"
                className="w-full h-9 px-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="font-medium">Attach File (Optional, Max 15 MiB)</span>
              <input
                type="file"
                onChange={e => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  if (f) {
                    if (!originalFileName) setOriginalFileName(f.name);
                    const ext = f.name.split('.').pop()?.toLowerCase();
                    if (ext === 'pdf') setSourceFormat('pdf');
                    else if (ext === 'dxf') setSourceFormat('dxf');
                    else if (ext === 'svg') setSourceFormat('svg');
                    else if (ext === 'ai') setSourceFormat('ai');
                    else if (ext === 'png') setSourceFormat('raster-png');
                    else if (ext === 'jpg' || ext === 'jpeg') setSourceFormat('raster-jpg');
                    else if (ext === 'webp') setSourceFormat('raster-webp');
                  }
                }}
                className="w-full text-[11px]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="font-medium">Size Range</span>
                <input
                  type="text"
                  value={sizeRange}
                  onChange={e => setSizeRange(e.target.value)}
                  className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
              <label className="space-y-1 block">
                <span className="font-medium">Units</span>
                <select
                  value={units}
                  onChange={e => setUnits(e.target.value as 'cm' | 'mm' | 'in' | 'unknown')}
                  className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                >
                  <option value="cm">cm</option>
                  <option value="mm">mm</option>
                  <option value="in">in</option>
                  <option value="unknown">unknown</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1 block">
                <span className="font-medium">Approval State</span>
                <select
                  disabled={classification === 'ai-generated-reconstruction'}
                  value={
                    classification === 'ai-generated-reconstruction'
                      ? 'not-applicable'
                      : approvalState
                  }
                  onChange={e => setApprovalState(e.target.value as PatternApprovalState)}
                  className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                >
                  <option value="approved">Approved</option>
                  <option value="not-established">Not Established</option>
                  <option value="rejected">Rejected</option>
                  <option value="not-applicable">Not Applicable</option>
                </select>
              </label>
              <label className="space-y-1 block">
                <span className="font-medium">Approval Date</span>
                <input
                  type="text"
                  value={approvalDate}
                  onChange={e => setApprovalDate(e.target.value)}
                  placeholder="YYYY-MM-DD or unknown"
                  className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="font-medium">Source Attribution</span>
              <input
                type="text"
                value={sourceAttribution}
                onChange={e => setSourceAttribution(e.target.value)}
                className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="font-medium">Seam Allowance / Grainline &amp; Notches</span>
              <input
                type="text"
                value={seamAllowanceMetadata}
                onChange={e => setSeamAllowanceMetadata(e.target.value)}
                className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] mb-1.5"
              />
              <input
                type="text"
                value={grainlineNotchMetadata}
                onChange={e => setGrainlineNotchMetadata(e.target.value)}
                className="w-full h-8 px-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)]"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              data-testid="pattern-register-submit-btn"
              className="w-full h-9 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium hover:opacity-90 cursor-pointer"
            >
              {submitting ? 'Registering…' : 'Register Pattern in Vault'}
            </button>
          </form>

          {/* Vault Records List */}
          <section className="xl:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                {(
                  [
                    ['all', `All (${patterns.length})`],
                    ['e3-ground-truth', `E3 Ground Truth (${vaultSummary.e3OriginalApprovedCount})`],
                    ['ai-reconstruction', `AI Reconstructions (${vaultSummary.aiReconstructionCount})`],
                    ['other-derived', `Other / Unverified (${vaultSummary.otherDerivedCount})`]
                  ] as const
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setAuthorityFilter(tabId)}
                    className={`px-2.5 py-1 rounded-xs border cursor-pointer transition-colors ${
                      authorityFilter === tabId
                        ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)] border-[var(--patroner-ink)]'
                        : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)] hover:text-[var(--patroner-ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute start-2 top-1/2 -translate-y-1/2 text-[var(--patroner-ink-muted)] pointer-events-none" />
                <input
                  type="search"
                  data-testid="pattern-vault-search-input"
                  value={patternQuery}
                  onChange={e => setPatternQuery(e.target.value)}
                  placeholder="Filter filename, rev, format…"
                  className="h-8 w-44 ps-7 pe-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[11px]"
                />
              </div>
            </div>
            <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              externalCadInteroperabilityVerified: false · isCertified: false
            </p>

            {filteredPatterns.length === 0 ? (
              <div className="p-10 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-center space-y-1.5 text-xs">
                <FileCode2 className="w-7 h-7 mx-auto opacity-45" />
                <p className="font-serif text-lg font-semibold">
                  {patterns.length === 0 ? 'No Patterns Archived Yet' : 'No Patterns Match Filter'}
                </p>
                <p className="text-[var(--patroner-ink-muted)]">
                  {patterns.length === 0
                    ? `0 technical pattern records are linked to ${selectedGarment.id}.`
                    : 'Switch authority tabs above to inspect other pattern records.'}
                </p>
              </div>
            ) : (
              filteredPatterns.map(pat => {
                const isAi = pat.classification === 'ai-generated-reconstruction';
                return (
                  <article
                    key={pat.id}
                    data-testid={`pattern-card-${pat.id}`}
                    className={`rounded-sm border bg-[var(--patroner-surface)] overflow-hidden text-xs ${
                      isAi
                        ? 'border-dashed border-[var(--patroner-status-warn-border)]'
                        : pat.isE3GroundTruth
                          ? 'border-[var(--patroner-status-ok-border)]'
                          : 'border-[var(--patroner-border)]'
                    }`}
                  >
                    <div
                      className={`px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] ${
                        isAi
                          ? 'bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] border-[var(--patroner-status-warn-border)]'
                          : pat.isE3GroundTruth
                            ? 'bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border-[var(--patroner-status-ok-border)]'
                            : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)]'
                      }`}
                    >
                      <span className="font-semibold">{pat.authorityLevel}</span>
                      <span className="uppercase">
                        {pat.sourceFormat} · {pat.revision}
                      </span>
                    </div>
                    <div className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">{pat.originalFileName}</h3>
                          <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                            {pat.sourceAttribution} · Sizes: {pat.sizeRange} ({pat.units})
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {pat.sha256 && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(pat.sha256!);
                                showNotice('info', `Copied SHA-256 digest for ${pat.originalFileName}.`);
                              }}
                              className="h-8 px-2.5 rounded-xs border border-[var(--patroner-border)] inline-flex items-center gap-1 text-[11px] hover:bg-[var(--patroner-surface-muted)] cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              SHA-256
                            </button>
                          )}
                          {pat.fileUrl && (
                            <a
                              href={pat.fileUrl}
                              className="h-8 px-3 rounded-xs border border-[var(--patroner-border)] inline-flex items-center gap-1.5 hover:bg-[var(--patroner-surface-muted)]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download File
                            </a>
                          )}
                        </div>
                      </div>

                      {pat.nativePreviewSupported && pat.fileUrl ? (
                        <img
                          src={pat.fileUrl}
                          alt={pat.originalFileName}
                          className="max-h-56 object-contain rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-canvas)]"
                        />
                      ) : (
                        <p className="text-[11px] font-mono text-[var(--patroner-ink-muted)] p-2 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)]">
                          Native CAD/vector preview not rendered inline for security ({pat.sourceFormat.toUpperCase()}).{' '}
                          {pat.sha256 ? `SHA-256: ${pat.sha256.slice(0, 16)}…` : 'Metadata-only reference.'}
                        </p>
                      )}

                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <dt className="text-[var(--patroner-ink-muted)]">Seam Allowance</dt>
                          <dd>{pat.seamAllowanceMetadata}</dd>
                        </div>
                        <div>
                          <dt className="text-[var(--patroner-ink-muted)]">Grainline &amp; Notches</dt>
                          <dd>{pat.grainlineNotchMetadata}</dd>
                        </div>
                      </dl>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </div>
      )}
    </div>
  );
};
