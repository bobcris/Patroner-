/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { memo } from 'react';
import { Handle, Position, useViewport, type Node, type NodeProps } from '@xyflow/react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileCode2,
  FolderKanban,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
  AlertTriangle
} from 'lucide-react';
import type {
  AdjudicationRecord,
  AnnotationRecord,
  CollectionRecord,
  DatasetGraphNodeKind,
  EvidenceImageRecord,
  GarmentRecord,
  ReviewSlotAssignment,
  TechnicalPatternRecord
} from '../domain/types';
import { getCategoryTarget, type GarmentEvidenceSummary } from '../domain/rules';
import {
  EvidenceTriadRing,
  GarmentSilhouetteArt,
  RadialArcGauge,
  SplitDistributionBar
} from '../../../design-system/atelier-visuals';

export interface DatasetNodeData extends Record<string, unknown> {
  readonly nodeKind: DatasetGraphNodeKind;
  readonly datasetId?: string;
  readonly datasetName?: string;
  readonly datasetVersion?: string;
  readonly activeGarments?: number;
  readonly targetGarments?: number;
  readonly totalEvidenceImages?: number;
  readonly eligibleGarments?: number;
  readonly collection?: CollectionRecord;
  readonly collectionMemberCount?: number;
  readonly garment?: GarmentRecord;
  readonly garmentSummary?: GarmentEvidenceSummary;
  readonly primaryPhotoUrl?: string | null;
  readonly partition?: string;
  readonly evidence?: EvidenceImageRecord;
  readonly pattern?: TechnicalPatternRecord;
  readonly annotation?: AnnotationRecord;
  readonly reviewerSlot?: ReviewSlotAssignment;
  readonly reviewerGarmentId?: string;
  readonly adjudication?: AdjudicationRecord;
  readonly rightsClearedCount?: number;
  readonly totalActiveCount?: number;
  readonly partitionCounts?: Readonly<Record<string, number>>;
}

export type DatasetFlowNode = Node<DatasetNodeData>;

function useZoomLevel(): number {
  const { zoom } = useViewport();
  return zoom;
}

function StatusPip({
  label,
  active,
  tone = 'ok'
}: {
  readonly label: string;
  readonly active: boolean;
  readonly tone?: 'ok' | 'warn' | 'muted';
}) {
  const cls = active
    ? tone === 'warn'
      ? 'bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] border-[var(--patroner-status-warn-border)]'
      : 'bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border-[var(--patroner-status-ok-border)]'
    : 'bg-[var(--patroner-status-muted-bg)] text-[var(--patroner-status-muted-ink)] border-[var(--patroner-status-muted-border)] opacity-65';

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold border rounded-xs leading-none ${cls}`}
    >
      {label}
    </span>
  );
}

// 1. Dataset Node (PGQ-001 Root)
export const DatasetRootNode = memo(function DatasetRootNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const zoom = useZoomLevel();
  const active = data.activeGarments ?? 0;
  const target = data.targetGarments ?? 70;

  return (
    <div
      data-testid="graph-node-dataset"
      className={`w-[248px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs transition-shadow ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <div className="px-3 py-2 border-b border-[var(--patroner-border)] bg-[var(--patroner-ink)] text-[var(--patroner-surface)] flex items-center justify-between gap-2 rounded-t-[3px]">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wide">
          <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {data.datasetId ?? 'PGQ-001'}
        </span>
        <span className="font-mono text-[10px] opacity-80">v{data.datasetVersion ?? '1.0'}</span>
      </div>
      <div className="p-3 space-y-2.5">
        <div className="flex items-center gap-3">
          <RadialArcGauge
            value={active}
            max={target}
            label=""
            sublabel={`/${target}`}
            size={56}
            strokeWidth={4}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-serif text-sm font-semibold leading-tight text-[var(--patroner-ink)]">
              {data.datasetName ?? 'PGQ-001 Atelier'}
            </p>
            {zoom >= 0.72 && (
              <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums text-[var(--patroner-ink-muted)]">
                <span>E1 {data.totalEvidenceImages ?? 0}</span>
                <span aria-hidden="true">·</span>
                <span>OK {data.eligibleGarments ?? 0}</span>
              </div>
            )}
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 2. Collection Node
export const CollectionGraphNode = memo(function CollectionGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const col = data.collection;
  if (!col) return null;
  return (
    <div
      data-testid={`graph-node-collection-${col.id}`}
      className={`w-[216px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
            <FolderKanban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Collection
          </span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] rounded-xs">
            {col.code}
          </span>
        </div>
        <p className="text-xs font-semibold truncate">{col.name}</p>
        <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)]">
          {data.collectionMemberCount ?? 0} garment(s){col.seasonOrGroup ? ` · ${col.seasonOrGroup}` : ''}
        </p>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 3. Garment Node (Visual-First Card with Adaptive Zoom Density)
export const GarmentGraphNode = memo(function GarmentGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const zoom = useZoomLevel();
  const garment = data.garment;
  const summary = data.garmentSummary;
  if (!garment || !summary) return null;

  const cat = getCategoryTarget(garment.category);
  const rightsOk = garment.rightsClearanceState === 'cleared-owned';

  return (
    <div
      data-testid={`graph-node-garment-${garment.id}`}
      className={`w-[244px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs overflow-hidden transition-shadow ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />

      {/* Visual Thumbnail / Bespoke Couture Silhouette Area */}
      <div className="relative h-[116px] bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)] flex items-center justify-center overflow-hidden">
        {data.primaryPhotoUrl ? (
          <img
            src={data.primaryPhotoUrl}
            alt={garment.displayName}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <GarmentSilhouetteArt
            category={garment.category}
            className="w-24 h-24 text-[var(--patroner-ink-muted)]"
            showGrid
          />
        )}
        <span className="absolute top-1.5 start-1.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[var(--patroner-chrome-bg)]/85 text-[var(--patroner-chrome-ink)] rounded-xs">
          {cat.shortLabel}
        </span>
        <span
          className={`absolute top-1.5 end-1.5 w-2.5 h-2.5 rounded-full border border-white/70 ${
            rightsOk ? 'bg-emerald-500' : 'bg-amber-500'
          }`}
          title={`Rights: ${garment.rightsClearanceState}`}
        />
      </div>

      {/* Compact Identity & Visual Triad Ring */}
      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[10px] text-[var(--patroner-ink-muted)] truncate">
              {garment.id}
            </p>
            <p className="text-xs font-semibold text-[var(--patroner-ink)] truncate">
              {garment.displayName}
            </p>
          </div>
          <EvidenceTriadRing
            e1={summary.hasE1Verified}
            e2={summary.hasE2HumanGroundTruth}
            e3={summary.hasE3OriginalApprovedPattern}
            e2Pending={summary.adjudicationStatus === 'open'}
            size={28}
          />
        </div>

        <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] tabular-nums text-[var(--patroner-ink-muted)]">
          <span>
            E1:{summary.evidenceCount} · E2:{summary.hasE2HumanGroundTruth ? 'OK' : '—'} · E3:
            {summary.hasE3OriginalApprovedPattern ? 'OK' : '—'}
          </span>
          {summary.benchmarkEligible ? (
            <CheckCircle2
              className="w-3.5 h-3.5 text-[var(--patroner-status-ok-ink)] shrink-0"
              aria-label="Benchmark Eligible"
            />
          ) : (
            <span>
              {data.partition && data.partition !== 'unassigned' ? data.partition : 'draft'}
            </span>
          )}
        </div>

        {zoom >= 0.85 && (
          <div className="pt-1.5 border-t border-[var(--patroner-border)] flex items-center justify-between text-[10px] text-[var(--patroner-ink-muted)]">
            <span className="truncate">{garment.subtype}</span>
            <span className="font-mono shrink-0">v{garment.recordVersion}</span>
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 4. Evidence Image Node (E1)
export const EvidenceImageGraphNode = memo(function EvidenceImageGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const img = data.evidence;
  if (!img) return null;
  const verified = img.integrityState === 'verified';

  return (
    <div
      data-testid={`graph-node-evidence-${img.id}`}
      className={`w-[186px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs overflow-hidden ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="relative h-[86px] bg-[var(--patroner-surface-muted)] border-b border-[var(--patroner-border)]">
        <img
          src={img.previewUrl}
          alt={`${img.viewType} view`}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        <span className="absolute top-1 start-1 px-1.5 py-0.5 text-[9px] font-mono uppercase bg-[var(--patroner-chrome-bg)]/85 text-[var(--patroner-chrome-ink)] rounded-xs">
          E1 · {img.viewType}
        </span>
      </div>
      <div className="px-2 py-1.5 flex items-center justify-between gap-1 text-[10px] font-mono">
        <span className="truncate text-[var(--patroner-ink-muted)]">
          {img.width}×{img.height}
        </span>
        <span
          className={
            verified
              ? 'text-[var(--patroner-status-ok-ink)] font-semibold'
              : 'text-[var(--patroner-status-err-ink)] font-semibold'
          }
        >
          {verified ? 'SHA OK' : img.integrityState}
        </span>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 5. Technical Pattern Node (Visually distinct Original E3 vs AI Reconstruction)
export const TechnicalPatternGraphNode = memo(function TechnicalPatternGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const pat = data.pattern;
  if (!pat) return null;
  const isAi = pat.classification === 'ai-generated-reconstruction';
  const isE3 = pat.isE3GroundTruth;

  return (
    <div
      data-testid={`graph-node-pattern-${pat.id}`}
      className={`w-[212px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : isAi
            ? 'border-dashed border-[var(--patroner-status-warn-border)]'
            : isE3
              ? 'border-[var(--patroner-status-ok-border)]'
              : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div
        className={`px-2.5 py-1.5 border-b text-[10px] font-mono font-semibold flex items-center justify-between gap-1 ${
          isAi
            ? 'bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)] border-[var(--patroner-status-warn-border)]'
            : isE3
              ? 'bg-[var(--patroner-status-ok-bg)] text-[var(--patroner-status-ok-ink)] border-[var(--patroner-status-ok-border)]'
              : 'bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink-muted)] border-[var(--patroner-border)]'
        }`}
      >
        <span className="flex items-center gap-1 truncate">
          {isAi ? (
            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <FileCode2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          )}
          {isAi ? 'AI RECON (NON-E3)' : isE3 ? 'E3 ORIGINAL' : 'PATTERN REF'}
        </span>
        <span className="uppercase">{pat.sourceFormat}</span>
      </div>
      <div className="p-2.5 space-y-1">
        <p className="text-xs font-medium truncate" title={pat.originalFileName}>
          {pat.originalFileName}
        </p>
        <p className="text-[10px] font-mono text-[var(--patroner-ink-muted)] truncate">
          {pat.revision} · {pat.units} · {pat.approvalState}
        </p>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 6. Annotation Node (E2 Human Review)
export const AnnotationGraphNode = memo(function AnnotationGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const ann = data.annotation;
  if (!ann) return null;
  const filledCount = Object.values(ann.observations).filter(
    o => o.status !== 'unknown' || Boolean(o.value)
  ).length;
  const totalFields = Object.keys(ann.observations).length || 20;

  return (
    <div
      data-testid={`graph-node-annotation-${ann.id}`}
      className={`w-[206px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 font-semibold">
            <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            E2 · {ann.reviewerSlot === 'reviewer-a' ? 'Reviewer A' : 'Reviewer B'}
          </span>
          <StatusPip
            label={ann.locked ? `LOCKED v${ann.revision}` : `DRAFT v${ann.revision}`}
            active={ann.locked}
            tone={ann.locked ? 'ok' : 'warn'}
          />
        </div>
        <p className="text-xs font-medium truncate">{ann.reviewerName}</p>
        <div className="flex items-center justify-between text-[10px] font-mono text-[var(--patroner-ink-muted)]">
          <span>Fields: {filledCount}/{totalFields}</span>
          <span>Pins: {ann.regionMarkers.length}</span>
        </div>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 7. Reviewer Node
export const ReviewerGraphNode = memo(function ReviewerGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const slot = data.reviewerSlot;
  if (!slot) return null;

  return (
    <div
      className={`w-[188px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="p-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-mono uppercase text-[var(--patroner-ink-muted)] flex items-center gap-1">
            <UserCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
            {slot.slot === 'reviewer-a' ? 'Reviewer A' : 'Reviewer B'}
          </p>
          <p className="text-xs font-medium truncate">{slot.reviewerName || 'Unassigned'}</p>
        </div>
        <StatusPip
          label={slot.status}
          active={slot.status === 'submitted'}
          tone={slot.status === 'in-progress' ? 'warn' : 'ok'}
        />
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 8. Adjudication Node
export const AdjudicationGraphNode = memo(function AdjudicationGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const adj = data.adjudication;
  if (!adj) return null;
  const resolved = adj.status === 'resolved';

  return (
    <div
      data-testid={`graph-node-adjudication-${adj.id}`}
      className={`w-[214px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : resolved
            ? 'border-[var(--patroner-status-ok-border)]'
            : 'border-[var(--patroner-status-warn-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Scale className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Adjudication
          </span>
          <StatusPip
            label={resolved ? 'E2 LOCKED' : 'OPEN'}
            active={resolved}
            tone={resolved ? 'ok' : 'warn'}
          />
        </div>
        <p className="text-xs text-[var(--patroner-ink-muted)]">
          {resolved
            ? `Resolved by ${adj.adjudicatorName ?? 'Adjudicator'}`
            : `${adj.disagreementCount} field difference(s)`}
        </p>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

// 9. Benchmark Node
export const BenchmarkGraphNode = memo(function BenchmarkGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const counts = data.partitionCounts ?? {};
  return (
    <div
      data-testid="graph-node-benchmark"
      className={`w-[238px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="px-3 py-2 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold">
          <Target className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Benchmark Lab
        </span>
        <span className="text-[10px] font-mono text-[var(--patroner-status-warn-ink)]">
          Not Qualified
        </span>
      </div>
      <div className="p-2.5 space-y-2 text-[10px] font-mono">
        <SplitDistributionBar
          development={counts.development ?? 0}
          qualification={counts.qualification ?? 0}
          holdout={counts.holdout ?? 0}
          unassigned={counts.unassigned ?? 0}
          compact
        />
        <div className="grid grid-cols-3 gap-1 text-center">
          <div className="p-1 bg-[var(--patroner-surface-muted)] rounded-xs">
            <p className="text-[var(--patroner-ink-muted)]">DEV</p>
            <p className="font-semibold text-[var(--patroner-ink)]">{counts.development ?? 0}</p>
          </div>
          <div className="p-1 bg-[var(--patroner-surface-muted)] rounded-xs">
            <p className="text-[var(--patroner-ink-muted)]">QUAL</p>
            <p className="font-semibold text-[var(--patroner-ink)]">{counts.qualification ?? 0}</p>
          </div>
          <div className="p-1 bg-[var(--patroner-surface-muted)] rounded-xs">
            <p className="text-[var(--patroner-ink-muted)]">HOLD</p>
            <p className="font-semibold text-[var(--patroner-ink)]">{counts.holdout ?? 0}</p>
          </div>
        </div>
        <p className="text-[var(--patroner-ink-muted)] flex items-center gap-1">
          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          Eligible: {data.eligibleGarments ?? 0}
        </p>
      </div>
    </div>
  );
});

// 10. Rights / Provenance Node
export const RightsProvenanceGraphNode = memo(function RightsProvenanceGraphNode({
  data,
  selected
}: NodeProps<DatasetFlowNode>) {
  const cleared = data.rightsClearedCount ?? 0;
  const total = data.totalActiveCount ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((cleared / total) * 100)) : 0;

  return (
    <div
      data-testid="graph-node-rights"
      className={`w-[248px] rounded-sm border bg-[var(--patroner-surface)] text-[var(--patroner-ink)] shadow-xs ${
        selected
          ? 'border-[var(--patroner-ink)] ring-2 ring-[var(--patroner-focus-ring)]'
          : 'border-[var(--patroner-border)]'
      }`}
    >
      <Handle type="target" position={Position.Left} id="in" />
      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Rights &amp; Provenance
          </span>
          <span className="tabular-nums font-semibold">
            {cleared}/{total}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] overflow-hidden">
          <div
            className="h-full bg-[var(--patroner-status-ok-ink)] transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
});

export const DATASET_GRAPH_NODE_TYPES = {
  dataset: DatasetRootNode,
  collection: CollectionGraphNode,
  garment: GarmentGraphNode,
  'evidence-image': EvidenceImageGraphNode,
  'technical-pattern': TechnicalPatternGraphNode,
  annotation: AnnotationGraphNode,
  reviewer: ReviewerGraphNode,
  adjudication: AdjudicationGraphNode,
  benchmark: BenchmarkGraphNode,
  'rights-provenance': RightsProvenanceGraphNode
};
