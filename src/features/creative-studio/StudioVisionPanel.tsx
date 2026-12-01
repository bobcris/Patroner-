/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  ImagePlus,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X
} from 'lucide-react';
import {
  VISION_UPLOAD_LIMITS,
  deriveVisionApprovalSummary,
  validateVisionUploadFiles
} from '../../services/ai/fashion-service';
import { useCreativeStudio } from './CreativeStudioContext';
import type {
  ReferenceImageLayer,
  VisionEpistemicClass,
  VisionFinding,
  VisionFindingReviewDecision,
  VisionViewRef
} from './types';

interface SelectedVisionItem {
  id: string;
  file: File;
  previewUrl: string;
  viewHint: VisionViewRef;
  sourceLabel: 'local-upload' | 'board-reference';
}

const VIEW_HINT_OPTIONS: ReadonlyArray<{ value: VisionViewRef; label: string }> = [
  { value: 'unknown', label: 'View: Auto' },
  { value: 'front', label: 'Front' },
  { value: 'back', label: 'Back' },
  { value: 'side', label: 'Side' },
  { value: 'detail', label: 'Detail' }
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function epistemicBadgeStyle(status: VisionEpistemicClass): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'observed':
      return {
        label: 'Observed',
        className: 'bg-emerald-100 text-emerald-900 border-emerald-300'
      };
    case 'inferred':
      return {
        label: 'Inferred',
        className: 'bg-amber-100 text-amber-900 border-amber-300'
      };
    case 'unknown':
      return {
        label: 'Unknown',
        className: 'bg-neutral-200 text-neutral-800 border-neutral-300'
      };
  }
}

interface FindingRowProps {
  finding: VisionFinding;
  decision: VisionFindingReviewDecision;
  onDecide: (decision: VisionFindingReviewDecision) => void;
}

const VisionFindingRow: React.FC<FindingRowProps> = ({ finding, decision, onDecide }) => {
  const badge = epistemicBadgeStyle(finding.epistemicStatus);
  const confidenceText =
    finding.epistemicStatus === 'unknown' || finding.confidence === null
      ? 'No confidence (unknown)'
      : `${Math.round(finding.confidence * 100)}% (uncalibrated)`;

  return (
    <div
      data-testid={`vision-finding-${finding.id}`}
      data-epistemic={finding.epistemicStatus}
      data-decision={decision}
      className={`p-2.5 rounded-xs border space-y-1.5 transition-colors bg-[var(--patroner-surface)] ${
        decision === 'accepted'
          ? 'border-emerald-600 ring-1 ring-emerald-500/30'
          : decision === 'rejected'
            ? 'border-rose-500/70 opacity-75'
            : 'border-[var(--patroner-border)]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid={`vision-epistemic-badge-${finding.id}`}
              className={`px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide border rounded-xs ${badge.className}`}
            >
              {badge.label}
            </span>
            {finding.epistemicAdjustedByServer && (
              <span
                title="Downgraded by server epistemic policy"
                className="px-1.5 py-0.5 text-[10px] font-medium border border-amber-400 bg-amber-50 text-amber-900 rounded-xs"
              >
                Policy Adjusted
              </span>
            )}
            <span className="font-mono text-[10px] text-[var(--patroner-ink-muted)]">
              {confidenceText}
            </span>
          </div>
          <p className="text-xs font-semibold text-[var(--patroner-ink)] leading-snug">
            {finding.label}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid={`vision-accept-${finding.id}`}
            aria-pressed={decision === 'accepted'}
            aria-label={`Accept finding: ${finding.label}`}
            onClick={() => onDecide(decision === 'accepted' ? 'pending' : 'accepted')}
            className={`px-1.5 py-1 rounded-xs text-[10px] font-medium border inline-flex items-center gap-0.5 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 ${
              decision === 'accepted'
                ? 'bg-emerald-700 text-white border-emerald-800'
                : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)]'
            }`}
          >
            <Check className="w-2.5 h-2.5" />
            Accept
          </button>
          <button
            type="button"
            data-testid={`vision-reject-${finding.id}`}
            aria-pressed={decision === 'rejected'}
            aria-label={`Reject finding: ${finding.label}`}
            onClick={() => onDecide(decision === 'rejected' ? 'pending' : 'rejected')}
            className={`px-1.5 py-1 rounded-xs text-[10px] font-medium border inline-flex items-center gap-0.5 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 ${
              decision === 'rejected'
                ? 'bg-rose-700 text-white border-rose-800'
                : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink)] border-[var(--patroner-border)] hover:bg-[var(--patroner-surface-muted)]'
            }`}
          >
            <X className="w-2.5 h-2.5" />
            Reject
          </button>
        </div>
      </div>

      <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
        {finding.description}
      </p>

      {finding.uncertaintyNote && (
        <p className="text-[10px] text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-xs px-2 py-1 leading-snug">
          Uncertainty: {finding.uncertaintyNote}
        </p>
      )}
    </div>
  );
};

export const StudioVisionPanel: React.FC = () => {
  const {
    document: studioDoc,
    serverCapabilities,
    isCheckingCapabilities,
    refreshServerCapabilities,
    visionAnalyses,
    activeVisionAnalysisId,
    visionReviewByAnalysisId,
    isAnalyzingVision,
    lastVisionResult,
    visionStatusAnnouncement,
    analyzeGarmentImages,
    cancelVisionAnalysis,
    selectVisionAnalysis,
    setVisionFindingDecision,
    setAllVisionFindingsDecision,
    getBoardReferenceImageFiles,
    applyApprovedVisionFindingsToConcept
  } = useCreativeStudio();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedItems, setSelectedItems] = useState<SelectedVisionItem[]>([]);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [designerNote, setDesignerNote] = useState<string>('');
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  // Revoke object URLs on unmount
  const itemsRef = useRef(selectedItems);
  itemsRef.current = selectedItems;
  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  const boardRefLayers = useMemo(
    () =>
      Object.values(studioDoc.layersById).filter(
        (l): l is ReferenceImageLayer => l.type === 'reference-image' && !l.missingAssetReason
      ),
    [studioDoc.layersById]
  );

  const activeAnalysis = useMemo(() => {
    if (!activeVisionAnalysisId) return visionAnalyses[0] ?? null;
    return visionAnalyses.find(a => a.analysisId === activeVisionAnalysisId) ?? visionAnalyses[0] ?? null;
  }, [visionAnalyses, activeVisionAnalysisId]);

  const activeDecisions = activeAnalysis
    ? visionReviewByAnalysisId[activeAnalysis.analysisId] ?? {}
    : {};

  const approvalSummary = useMemo(
    () => (activeAnalysis ? deriveVisionApprovalSummary(activeAnalysis, activeDecisions) : null),
    [activeAnalysis, activeDecisions]
  );

  const addFilesToSelection = (
    incoming: readonly File[],
    sourceLabel: 'local-upload' | 'board-reference'
  ) => {
    setAppliedBanner(null);
    const remainingSlots = Math.max(0, VISION_UPLOAD_LIMITS.maxImagesPerRequest - selectedItems.length);
    if (remainingSlots === 0) {
      setUploadErrors([
        `Maximum ${VISION_UPLOAD_LIMITS.maxImagesPerRequest} garment images selected. Remove an image to add another.`
      ]);
      return;
    }

    const validation = validateVisionUploadFiles(incoming);
    const errors = [...validation.errors];

    const filesToAdd = validation.acceptedFiles.slice(0, remainingSlots);
    if (validation.acceptedFiles.length > remainingSlots) {
      errors.push(
        `Only ${remainingSlots} additional slot${remainingSlots === 1 ? '' : 's'} available (max ${VISION_UPLOAD_LIMITS.maxImagesPerRequest} images per request).`
      );
    }

    setUploadErrors(errors);

    if (filesToAdd.length > 0) {
      const nextItems: SelectedVisionItem[] = filesToAdd.map((file, idx) => ({
        id: `vis-sel-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl:
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(file)
            : '',
        viewHint: 'unknown',
        sourceLabel
      }));
      setSelectedItems(prev => [...prev, ...nextItems]);
    }
  };

  const removeSelectedItem = (id: string) => {
    setSelectedItems(prev => {
      const target = prev.find(i => i.id === id);
      if (target && target.previewUrl && typeof URL !== 'undefined') {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter(i => i.id !== id);
    });
    setUploadErrors([]);
  };

  const updateItemViewHint = (id: string, viewHint: VisionViewRef) => {
    setSelectedItems(prev => prev.map(item => (item.id === id ? { ...item, viewHint } : item)));
  };

  const handleImportBoardReference = async (assetId: string) => {
    const files = await getBoardReferenceImageFiles([assetId]);
    if (files.length === 0) {
      setUploadErrors(['Could not load the selected board image binary data from local studio storage.']);
      return;
    }
    addFilesToSelection(files, 'board-reference');
  };

  const handleAnalyze = async () => {
    setAppliedBanner(null);
    const files = selectedItems.map(i => i.file);
    const preflight = validateVisionUploadFiles(files);
    if (!preflight.valid) {
      setUploadErrors(preflight.errors);
      return;
    }
    setUploadErrors([]);
    await analyzeGarmentImages(files, {
      designerNote: designerNote.trim() || undefined,
      garmentCategoryHint: studioDoc.concept.garmentCategory,
      viewHints: selectedItems.map(i => i.viewHint)
    });
  };

  const visionCap = serverCapabilities?.vision;
  const visionStatusLabel = visionCap?.availabilityStatus ?? (serverCapabilities ? 'UNCONFIGURED' : 'CHECKING');

  return (
    <div data-testid="studio-vision-panel" className="space-y-3.5 text-start">
      {/* Screen-reader polite status region */}
      <div role="status" aria-live="polite" className="sr-only" data-testid="vision-live-announcement">
        {visionStatusAnnouncement}
      </div>

      {/* 1. Separate Multimodal Vision Capability Status */}
      <div
        data-testid="vision-capability-status-panel"
        className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-[var(--patroner-ink)] inline-flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 shrink-0" />
            M04a Garment Vision
          </span>
          <span
            data-testid="vision-capability-status-code"
            className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-xs border ${
              visionStatusLabel === 'VERIFIED'
                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                : visionStatusLabel === 'CONFIGURED_UNVERIFIED'
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-rose-100 text-rose-900 border-rose-300'
            }`}
          >
            {visionStatusLabel}
          </span>
        </div>

        <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
          {visionCap?.availabilityReason ??
            'Checking server multimodal vision capability. Live visual interpretation requires server-side Gemini configuration.'}
        </p>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--patroner-border)] text-[10px] text-[var(--patroner-ink-muted)]">
          <span className="font-mono truncate">
            {visionCap?.activeModel
              ? `${visionCap.activeModel} · Max 4 imgs · 8 MB`
              : 'JPEG / PNG / WebP · Max 4 · 8 MB'}
          </span>
          <button
            type="button"
            data-testid="vision-refresh-capabilities-btn"
            onClick={() => void refreshServerCapabilities(false)}
            disabled={isCheckingCapabilities}
            className="inline-flex items-center gap-1 text-[var(--patroner-ink)] hover:underline font-medium cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw
              className={`w-3 h-3 ${isCheckingCapabilities ? 'animate-spin motion-reduce:animate-none' : ''}`}
            />
            {isCheckingCapabilities ? 'Checking...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* 2. Image Selection & Upload */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="vision-image-upload-input"
            className="text-[11px] font-semibold text-[var(--patroner-ink)]"
          >
            Garment Reference Images ({selectedItems.length}/{VISION_UPLOAD_LIMITS.maxImagesPerRequest})
          </label>
          {selectedItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                for (const item of selectedItems) {
                  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                }
                setSelectedItems([]);
                setUploadErrors([]);
              }}
              className="text-[10px] text-[var(--patroner-ink-muted)] hover:text-rose-700 cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          id="vision-image-upload-input"
          data-testid="vision-file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={e => {
            if (e.target.files && e.target.files.length > 0) {
              addFilesToSelection(Array.from(e.target.files), 'local-upload');
            }
            e.target.value = '';
          }}
          className="sr-only"
        />

        <button
          type="button"
          data-testid="vision-select-images-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={isAnalyzingVision || selectedItems.length >= VISION_UPLOAD_LIMITS.maxImagesPerRequest}
          className="w-full px-3 py-2.5 border border-dashed border-[var(--patroner-border)] hover:border-neutral-500 rounded-xs bg-[var(--patroner-surface-muted)]/60 text-xs text-[var(--patroner-ink)] flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          <ImagePlus className="w-4 h-4 text-[var(--patroner-ink-muted)]" />
          <span className="font-medium">Upload JPEG, PNG, or WebP Garment Photo(s)</span>
          <span className="text-[10px] text-[var(--patroner-ink-muted)]">
            Up to 4 images · Max 8 MB each · Max 4096px / 16 MP · EXIF stripped on server
          </span>
        </button>

        {/* Quick-pick from active Creative Studio Board Reference Images */}
        {boardRefLayers.length > 0 && (
          <div className="space-y-1">
            <p className="text-[10px] font-medium text-[var(--patroner-ink-muted)]">
              Or pick from current Studio Board:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {boardRefLayers.slice(0, 6).map(layer => (
                <button
                  key={layer.id}
                  type="button"
                  data-testid={`vision-pick-board-ref-${layer.assetId}`}
                  disabled={
                    isAnalyzingVision ||
                    selectedItems.length >= VISION_UPLOAD_LIMITS.maxImagesPerRequest
                  }
                  onClick={() => void handleImportBoardReference(layer.assetId)}
                  className="px-2 py-1 text-[10px] rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] truncate max-w-[160px] cursor-pointer disabled:opacity-50"
                >
                  + {layer.assetName}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Selected image previews */}
        {selectedItems.length > 0 && (
          <ul
            data-testid="vision-selected-images-list"
            className="space-y-1.5"
            aria-label="Selected garment images for vision analysis"
          >
            {selectedItems.map(item => (
              <li
                key={item.id}
                data-testid="vision-selected-image-item"
                className="p-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center gap-2"
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={`Selected garment reference: ${item.file.name}`}
                    className="w-10 h-10 object-cover rounded-xs border border-[var(--patroner-border)] shrink-0 bg-neutral-100"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xs border border-[var(--patroner-border)] shrink-0 bg-neutral-100 flex items-center justify-center text-[10px]">
                    IMG
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[11px] font-medium text-[var(--patroner-ink)] truncate">
                    {item.file.name}
                  </p>
                  <div className="flex items-center gap-2 text-[10px] text-[var(--patroner-ink-muted)]">
                    <span className="font-mono">{formatBytes(item.file.size)}</span>
                    <select
                      aria-label={`View hint for ${item.file.name}`}
                      value={item.viewHint}
                      onChange={e => updateItemViewHint(item.id, e.target.value as VisionViewRef)}
                      disabled={isAnalyzingVision}
                      className="px-1.5 py-0.5 text-[10px] border border-[var(--patroner-border)] rounded-xs bg-[var(--patroner-surface)] text-[var(--patroner-ink)]"
                    >
                      {VIEW_HINT_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${item.file.name}`}
                  onClick={() => removeSelectedItem(item.id)}
                  disabled={isAnalyzingVision}
                  className="p-1 text-[var(--patroner-ink-muted)] hover:text-rose-700 rounded-xs cursor-pointer disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Client upload preflight error alert */}
        {uploadErrors.length > 0 && (
          <div
            role="alert"
            data-testid="vision-upload-error-alert"
            className="p-2.5 rounded-xs border border-rose-300 bg-rose-50 text-rose-900 text-[11px] flex items-start gap-2"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-700" />
            <div className="space-y-0.5 min-w-0">
              <p className="font-semibold">Upload rejected</p>
              {uploadErrors.map((err, idx) => (
                <p key={idx} className="leading-snug">
                  {err}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 3. Optional Designer Context Note */}
      <div className="space-y-1">
        <label
          htmlFor="vision-designer-note"
          className="text-[11px] font-medium text-[var(--patroner-ink-muted)] block"
        >
          Optional Designer Context Note (untrusted hint only)
        </label>
        <textarea
          id="vision-designer-note"
          data-testid="vision-designer-note-input"
          rows={2}
          maxLength={1000}
          value={designerNote}
          onChange={e => setDesignerNote(e.target.value)}
          disabled={isAnalyzingVision}
          placeholder="e.g., Focus on sleeve shape, visible seam lines, and collar structure..."
          className="w-full px-2.5 py-1.5 text-xs border border-[var(--patroner-border)] rounded-xs bg-[var(--patroner-surface)] text-[var(--patroner-ink)] resize-y"
        />
      </div>

      {/* 4. Analyze & Cancel Actions */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="vision-analyze-btn"
          onClick={() => void handleAnalyze()}
          disabled={isAnalyzingVision || selectedItems.length === 0}
          className="flex-1 px-3 py-2 text-xs font-medium bg-neutral-900 hover:bg-neutral-800 text-white rounded-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
        >
          {isAnalyzingVision ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
              Analyzing Garment Image(s)...
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" />
              Analyze Garment Image{selectedItems.length > 1 ? 's' : ''}
            </>
          )}
        </button>

        {isAnalyzingVision && (
          <button
            type="button"
            data-testid="vision-cancel-btn"
            onClick={cancelVisionAnalysis}
            className="px-2.5 py-2 text-xs font-medium border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-900 rounded-xs cursor-pointer shrink-0"
          >
            Cancel
          </button>
        )}
      </div>

      {/* 5. Explicit Operation Outcome Disclosure Banner */}
      {lastVisionResult && (
        <div
          role={lastVisionResult.operationOutcome === 'failed-operation' ? 'alert' : 'status'}
          data-testid="vision-operation-outcome-banner"
          className={`p-2.5 rounded-xs border text-[11px] flex items-start gap-2 ${
            lastVisionResult.operationOutcome === 'failed-operation'
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          {lastVisionResult.operationOutcome === 'failed-operation' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-700" />
          ) : (
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
          )}
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold">
              Outcome: {lastVisionResult.operationOutcome}
              {lastVisionResult.failureCategory ? ` (${lastVisionResult.failureCategory})` : ''} ·
              Images analyzed: {lastVisionResult.analyzedReferenceImages ? 'Yes' : 'No'}
            </p>
            <p className="leading-snug">
              {lastVisionResult.errorMessage ?? lastVisionResult.statusNote}
            </p>
          </div>
        </div>
      )}

      {/* 6. Structured GarmentVisionAnalysis Review Surface */}
      {activeAnalysis && approvalSummary && (
        <div
          data-testid="vision-analysis-review-card"
          className="space-y-3 pt-2 border-t border-[var(--patroner-border)]"
        >
          {/* History switcher if >1 analysis in session */}
          {visionAnalyses.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {visionAnalyses.map((item, idx) => (
                <button
                  key={item.analysisId}
                  type="button"
                  onClick={() => selectVisionAnalysis(item.analysisId)}
                  className={`px-2 py-0.5 text-[10px] rounded-xs border shrink-0 cursor-pointer ${
                    item.analysisId === activeAnalysis.analysisId
                      ? 'bg-neutral-900 text-white border-neutral-900'
                      : 'bg-[var(--patroner-surface)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)]'
                  }`}
                >
                  Run #{visionAnalyses.length - idx}
                </button>
              ))}
            </div>
          )}

          {/* Review Summary Header */}
          <div className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--patroner-ink)]">
                Visual Findings Review
              </span>
              <span
                data-testid="vision-approval-state-badge"
                className="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-xs border border-amber-300 bg-amber-100 text-amber-900"
              >
                {approvalSummary.state}
              </span>
            </div>

            <p className="text-[10px] text-[var(--patroner-ink-muted)] leading-snug">
              Server approval boundary: <span className="font-mono">{activeAnalysis.approvalState}</span> ·{' '}
              Accepted: {approvalSummary.acceptedCount} · Rejected: {approvalSummary.rejectedCount} ·
              Pending: {approvalSummary.pendingCount}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="vision-accept-observed-btn"
                onClick={() =>
                  setAllVisionFindingsDecision(activeAnalysis.analysisId, 'accepted', 'observed')
                }
                className="px-2 py-1 text-[10px] font-medium rounded-xs border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 cursor-pointer"
              >
                Accept All Observed
              </button>
              <button
                type="button"
                data-testid="vision-reject-all-btn"
                onClick={() => setAllVisionFindingsDecision(activeAnalysis.analysisId, 'rejected')}
                className="px-2 py-1 text-[10px] font-medium rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] hover:bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] cursor-pointer"
              >
                Reject All
              </button>
            </div>

            {/* Source Image Provenance Summary */}
            <div className="pt-1.5 border-t border-[var(--patroner-border)] space-y-1">
              <p className="text-[10px] font-medium text-[var(--patroner-ink-muted)]">
                Analyzed Source Images ({activeAnalysis.sourceImages.length}):
              </p>
              <div className="flex flex-wrap gap-1">
                {activeAnalysis.sourceImages.map(src => (
                  <span
                    key={src.imageId}
                    className="px-1.5 py-0.5 text-[10px] font-mono rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)]"
                  >
                    {src.fileName} ({src.width}×{src.height}
                    {src.metadataStripped ? ' · EXIF stripped' : ''})
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Section A: Garment Classification */}
          <section aria-label="Garment Classification" className="space-y-1.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Garment Classification · Views: {activeAnalysis.garmentClassification.viewCoverage.join(', ')}
            </h4>
            <VisionFindingRow
              finding={activeAnalysis.garmentClassification.category}
              decision={activeDecisions[activeAnalysis.garmentClassification.category.id] ?? 'pending'}
              onDecide={d =>
                setVisionFindingDecision(
                  activeAnalysis.analysisId,
                  activeAnalysis.garmentClassification.category.id,
                  d
                )
              }
            />
            <VisionFindingRow
              finding={activeAnalysis.garmentClassification.probableSubtype}
              decision={
                activeDecisions[activeAnalysis.garmentClassification.probableSubtype.id] ?? 'pending'
              }
              onDecide={d =>
                setVisionFindingDecision(
                  activeAnalysis.analysisId,
                  activeAnalysis.garmentClassification.probableSubtype.id,
                  d
                )
              }
            />
          </section>

          {/* Section B: Visual Observations */}
          <section aria-label="Visual Observations" className="space-y-1.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Silhouette, Proportions &amp; Visual Observations
            </h4>
            {(
              [
                activeAnalysis.visualObservations.silhouette,
                activeAnalysis.visualObservations.proportions,
                activeAnalysis.visualObservations.necklineAndCollar,
                activeAnalysis.visualObservations.sleeves,
                activeAnalysis.visualObservations.garmentLength
              ] as const
            ).map(finding => (
              <VisionFindingRow
                key={finding.id}
                finding={finding}
                decision={activeDecisions[finding.id] ?? 'pending'}
                onDecide={d => setVisionFindingDecision(activeAnalysis.analysisId, finding.id, d)}
              />
            ))}
          </section>

          {/* Section C: Construction Interpretation */}
          <section aria-label="Construction Interpretation" className="space-y-1.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Construction Interpretation
            </h4>
            <p className="text-[10px] text-[var(--patroner-ink-muted)] bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] rounded-xs px-2 py-1.5 leading-snug">
              {activeAnalysis.constructionInterpretation.hiddenConstructionNote}
            </p>
            {[
              ...activeAnalysis.constructionInterpretation.visibleSeams,
              ...activeAnalysis.constructionInterpretation.closuresAndFastenings,
              ...activeAnalysis.constructionInterpretation.pockets,
              ...activeAnalysis.constructionInterpretation.decorativeElements
            ].map(finding => (
              <VisionFindingRow
                key={finding.id}
                finding={finding}
                decision={activeDecisions[finding.id] ?? 'pending'}
                onDecide={d => setVisionFindingDecision(activeAnalysis.analysisId, finding.id, d)}
              />
            ))}
          </section>

          {/* Section D: Materials Appearance */}
          <section aria-label="Materials Appearance" className="space-y-1.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              Materials Appearance (Visual Only)
            </h4>
            <p
              data-testid="vision-composition-disclosure"
              className="text-[10px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xs px-2 py-1.5 leading-snug"
            >
              {activeAnalysis.materialsAppearance.compositionDisclosure}
            </p>
            {(
              [
                activeAnalysis.materialsAppearance.visibleTexture,
                activeAnalysis.materialsAppearance.drapeImpression,
                activeAnalysis.materialsAppearance.sheenAndWeightImpression
              ] as const
            ).map(finding => (
              <VisionFindingRow
                key={finding.id}
                finding={finding}
                decision={activeDecisions[finding.id] ?? 'pending'}
                onDecide={d => setVisionFindingDecision(activeAnalysis.analysisId, finding.id, d)}
              />
            ))}
          </section>

          {/* Section E: Color & Pattern */}
          <section aria-label="Color and Pattern" className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                Color &amp; Pattern
              </h4>
              {activeAnalysis.colorAndPattern.suggestedColorHex && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[var(--patroner-ink)]">
                  <span
                    className="w-3.5 h-3.5 rounded-xs border border-[var(--patroner-border)]"
                    style={{ backgroundColor: activeAnalysis.colorAndPattern.suggestedColorHex }}
                  />
                  {activeAnalysis.colorAndPattern.suggestedColorHex}
                </span>
              )}
            </div>
            {[
              activeAnalysis.colorAndPattern.primaryColor,
              ...activeAnalysis.colorAndPattern.secondaryColors,
              activeAnalysis.colorAndPattern.patternAndSurface
            ].map(finding => (
              <VisionFindingRow
                key={finding.id}
                finding={finding}
                decision={activeDecisions[finding.id] ?? 'pending'}
                onDecide={d => setVisionFindingDecision(activeAnalysis.analysisId, finding.id, d)}
              />
            ))}
          </section>

          {/* Section F: Additional Design Features */}
          {activeAnalysis.designFeatures.length > 0 && (
            <section aria-label="Design Features" className="space-y-1.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                Notable Design Features
              </h4>
              {activeAnalysis.designFeatures.map(finding => (
                <VisionFindingRow
                  key={finding.id}
                  finding={finding}
                  decision={activeDecisions[finding.id] ?? 'pending'}
                  onDecide={d => setVisionFindingDecision(activeAnalysis.analysisId, finding.id, d)}
                />
              ))}
            </section>
          )}

          {/* Section G: Uncertainties & Limitations Disclosure */}
          <section
            aria-label="Uncertainties and Limitations"
            data-testid="vision-limitations-section"
            className="p-2.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] space-y-2"
          >
            <h4 className="text-[11px] font-semibold text-[var(--patroner-ink)] inline-flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              Uncertainties &amp; Governance Limitations
            </h4>
            {activeAnalysis.uncertainties.length > 0 && (
              <ul className="space-y-1 text-[10px] text-[var(--patroner-ink)]">
                {activeAnalysis.uncertainties.map(u => (
                  <li key={u.id} className="leading-snug">
                    <span className="font-semibold">{u.area}:</span> {u.reason}{' '}
                    <span className="text-[var(--patroner-ink-muted)]">({u.missingInformation})</span>
                  </li>
                ))}
              </ul>
            )}
            <ul className="space-y-1 text-[10px] text-[var(--patroner-ink-muted)] list-disc ps-4">
              {activeAnalysis.limitations.map((lim, idx) => (
                <li key={idx} className="leading-snug">
                  {lim}
                </li>
              ))}
            </ul>
          </section>

          {/* Section H: Provenance Metadata */}
          <div
            data-testid="vision-provenance-box"
            className="p-2 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] font-mono text-[10px] text-[var(--patroner-ink-muted)] space-y-0.5"
          >
            <p className="truncate">
              Model: {activeAnalysis.provenance.model} · {activeAnalysis.provenance.latencyMs}ms
            </p>
            <p className="truncate">
              Schema: {activeAnalysis.provenance.schemaVersion} · Prompt:{' '}
              {activeAnalysis.provenance.promptVersion}
            </p>
            <p className="truncate">
              Op: {activeAnalysis.provenance.operationId} · Req: {activeAnalysis.provenance.requestId}
            </p>
          </div>

          {/* Section I: Explicit Apply Accepted Findings to Studio Brief (Non-Authoritative) */}
          <div className="space-y-1.5 pt-1">
            <button
              type="button"
              data-testid="vision-apply-accepted-btn"
              disabled={approvalSummary.acceptedCount === 0}
              onClick={() => {
                const res = applyApprovedVisionFindingsToConcept(activeAnalysis.analysisId);
                if (res.appliedCount > 0) {
                  setAppliedBanner(
                    `Copied ${res.appliedCount} accepted finding${res.appliedCount === 1 ? '' : 's'} into your Creative Studio draft brief. Active Pattern Atelier spec remains untouched.`
                  );
                }
              }}
              className="w-full px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              Apply Accepted Findings to Studio Brief ({approvalSummary.acceptedCount})
            </button>
            <p className="text-[10px] text-[var(--patroner-ink-muted)] text-center leading-snug">
              Updates your non-authoritative Creative Studio brief only. Never modifies your active Pattern Atelier specification automatically.
            </p>
            {appliedBanner && (
              <div
                role="status"
                data-testid="vision-applied-banner"
                className="p-2 rounded-xs border border-emerald-300 bg-emerald-50 text-emerald-950 text-[10px] leading-snug"
              >
                {appliedBanner}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
