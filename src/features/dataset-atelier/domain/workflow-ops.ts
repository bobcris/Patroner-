/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AdjudicatedFieldDecision,
  AnnotationFieldKey,
  DatasetAtelierStoreData,
  DatasetGraphNodeKind,
  FieldComparisonResult,
  TechnicalPatternRecord
} from './types';
import { computeReviewComparison } from './rules';

// ============================================================================
// 1. E2 Review Queue Triage (Truthful Pipeline Stage Classification)
// ============================================================================

export type ReviewQueueStage =
  | 'needs-assignment'
  | 'awaiting-reviews'
  | 'ready-to-adjudicate'
  | 'adjudicated';

export interface ReviewQueueItem {
  readonly garmentId: string;
  readonly displayName: string;
  readonly category: string;
  readonly stage: ReviewQueueStage;
  readonly reviewerAAssigned: boolean;
  readonly reviewerBAssigned: boolean;
  readonly reviewerASubmitted: boolean;
  readonly reviewerBSubmitted: boolean;
  readonly conflictCount: number;
  readonly agreedCount: number;
  readonly adjudicatorName: string | null;
  readonly nextStepLabel: string;
}

export interface ReviewQueueSummary {
  readonly items: readonly ReviewQueueItem[];
  readonly counts: Readonly<Record<ReviewQueueStage, number>>;
  readonly totalActive: number;
}

/**
 * Classifies every active garment into its exact E2 review & adjudication stage
 * strictly from persisted assignments, submitted annotations, and adjudications.
 */
export function computeReviewQueue(store: DatasetAtelierStoreData): ReviewQueueSummary {
  const activeGarments = store.garments.filter(g => g.lifecycleState === 'active');
  const counts: Record<ReviewQueueStage, number> = {
    'needs-assignment': 0,
    'awaiting-reviews': 0,
    'ready-to-adjudicate': 0,
    adjudicated: 0
  };

  const items: ReviewQueueItem[] = activeGarments.map(garment => {
    const assignment =
      store.reviewAssignments.find(r => r.garmentId === garment.id) ?? null;
    const subA =
      store.annotations
        .filter(
          a =>
            a.garmentId === garment.id &&
            a.reviewerSlot === 'reviewer-a' &&
            a.status === 'submitted'
        )
        .sort((a, b) => b.revision - a.revision)[0] ?? null;
    const subB =
      store.annotations
        .filter(
          a =>
            a.garmentId === garment.id &&
            a.reviewerSlot === 'reviewer-b' &&
            a.status === 'submitted'
        )
        .sort((a, b) => b.revision - a.revision)[0] ?? null;
    const adj =
      store.adjudications.find(a => a.garmentId === garment.id) ?? null;

    const reviewerAAssigned = Boolean(
      assignment?.reviewerA.reviewerUserId ||
        (assignment && assignment.reviewerA.status !== 'unassigned')
    );
    const reviewerBAssigned = Boolean(
      assignment?.reviewerB.reviewerUserId ||
        (assignment && assignment.reviewerB.status !== 'unassigned')
    );

    const diff = subA && subB ? computeReviewComparison(subA, subB) : null;
    const conflictCount = diff?.conflictCount ?? 0;
    const agreedCount = diff?.agreedCount ?? 0;

    let stage: ReviewQueueStage;
    let nextStepLabel: string;

    if (adj?.status === 'resolved') {
      stage = 'adjudicated';
      nextStepLabel = `Locked by ${adj.adjudicatorName ?? 'Adjudicator'}`;
    } else if (subA && subB) {
      stage = 'ready-to-adjudicate';
      nextStepLabel =
        conflictCount > 0
          ? `Resolve ${conflictCount} conflict${conflictCount === 1 ? '' : 's'}`
          : 'Confirm consensus & lock';
    } else if (!reviewerAAssigned || !reviewerBAssigned) {
      stage = 'needs-assignment';
      nextStepLabel = !reviewerAAssigned && !reviewerBAssigned
        ? 'Assign Reviewer A & B'
        : !reviewerAAssigned
          ? 'Assign Reviewer A'
          : 'Assign Reviewer B';
    } else {
      stage = 'awaiting-reviews';
      nextStepLabel =
        !subA && !subB
          ? 'Awaiting Reviewer A & B'
          : !subA
            ? 'Awaiting Reviewer A'
            : 'Awaiting Reviewer B';
    }

    counts[stage] += 1;

    return {
      garmentId: garment.id,
      displayName: garment.displayName,
      category: garment.category,
      stage,
      reviewerAAssigned,
      reviewerBAssigned,
      reviewerASubmitted: Boolean(subA),
      reviewerBSubmitted: Boolean(subB),
      conflictCount,
      agreedCount,
      adjudicatorName: adj?.status === 'resolved' ? adj.adjudicatorName : null,
      nextStepLabel
    };
  });

  // Prioritize ready-to-adjudicate -> awaiting-reviews -> needs-assignment -> adjudicated
  const stageRank: Record<ReviewQueueStage, number> = {
    'ready-to-adjudicate': 0,
    'awaiting-reviews': 1,
    'needs-assignment': 2,
    adjudicated: 3
  };
  items.sort((a, b) => stageRank[a.stage] - stageRank[b.stage] || a.garmentId.localeCompare(b.garmentId));

  return {
    items,
    counts,
    totalActive: activeGarments.length
  };
}

// ============================================================================
// 2. Bulk Adjudication Helper (Agreed Fields Only — Never Overwrites Conflicts)
// ============================================================================

export function buildAcceptAllAgreedDecisions(
  fields: readonly FieldComparisonResult[],
  existing: Partial<Record<AnnotationFieldKey, Omit<AdjudicatedFieldDecision, 'fieldKey'>>>
): {
  readonly nextDecisions: Partial<Record<AnnotationFieldKey, Omit<AdjudicatedFieldDecision, 'fieldKey'>>>;
  readonly acceptedCount: number;
} {
  const nextDecisions: Partial<
    Record<AnnotationFieldKey, Omit<AdjudicatedFieldDecision, 'fieldKey'>>
  > = { ...existing };
  let acceptedCount = 0;

  for (const row of fields) {
    if (row.outcome !== 'agreed') continue;
    nextDecisions[row.fieldKey] = {
      finalValue: row.reviewerA.value,
      finalStatus: row.reviewerA.status,
      resolutionSource: 'reviewer-a',
      justification: 'Unanimous agreement between Reviewer A and Reviewer B'
    };
    acceptedCount += 1;
  }

  return { nextDecisions, acceptedCount };
}

// ============================================================================
// 3. Semantic Graph Layer Filtering
// ============================================================================

export type GraphLayerFilterKey =
  | 'collections'
  | 'e1-evidence'
  | 'e2-reviews'
  | 'e3-patterns'
  | 'adjudication'
  | 'governance';

export type GraphLayerFilterState = Readonly<Record<GraphLayerFilterKey, boolean>>;

export const DEFAULT_GRAPH_LAYER_FILTERS: GraphLayerFilterState = {
  collections: true,
  'e1-evidence': true,
  'e2-reviews': true,
  'e3-patterns': true,
  adjudication: true,
  governance: true
};

export function isNodeKindVisibleForLayers(
  kind: DatasetGraphNodeKind | string | undefined,
  layers: GraphLayerFilterState
): boolean {
  switch (kind) {
    case 'dataset':
    case 'garment':
      return true;
    case 'collection':
      return layers.collections;
    case 'evidence-image':
      return layers['e1-evidence'];
    case 'annotation':
    case 'reviewer':
      return layers['e2-reviews'];
    case 'technical-pattern':
      return layers['e3-patterns'];
    case 'adjudication':
      return layers.adjudication;
    case 'benchmark':
    case 'rights-provenance':
      return layers.governance;
    default:
      return true;
  }
}

export function computeGraphVisibilityFilter<
  N extends { readonly id: string; readonly type?: string },
  E extends { readonly id: string; readonly source: string; readonly target: string }
>(
  nodes: readonly N[],
  edges: readonly E[],
  layers: GraphLayerFilterState
): { readonly visibleNodes: readonly N[]; readonly visibleEdges: readonly E[] } {
  const visibleNodes = nodes.filter(n => isNodeKindVisibleForLayers(n.type, layers));
  const visibleIds = new Set(visibleNodes.map(n => n.id));
  const visibleEdges = edges.filter(
    e => visibleIds.has(e.source) && visibleIds.has(e.target)
  );
  return { visibleNodes, visibleEdges };
}

// ============================================================================
// 4. Technical Pattern Vault Summary (Strict Authority Separation)
// ============================================================================

export interface PatternVaultSummary {
  readonly totalCount: number;
  readonly e3OriginalApprovedCount: number;
  readonly aiReconstructionCount: number;
  readonly otherDerivedCount: number;
  readonly shaVerifiedFileCount: number;
  readonly metadataOnlyCount: number;
  readonly formatCounts: Readonly<Record<string, number>>;
}

export function computePatternVaultSummary(
  patterns: readonly TechnicalPatternRecord[]
): PatternVaultSummary {
  let e3OriginalApprovedCount = 0;
  let aiReconstructionCount = 0;
  let otherDerivedCount = 0;
  let shaVerifiedFileCount = 0;
  let metadataOnlyCount = 0;
  const formatCounts: Record<string, number> = {};

  for (const pat of patterns) {
    if (pat.isE3GroundTruth) {
      e3OriginalApprovedCount += 1;
    } else if (pat.classification === 'ai-generated-reconstruction') {
      aiReconstructionCount += 1;
    } else {
      otherDerivedCount += 1;
    }

    if (pat.sha256) {
      shaVerifiedFileCount += 1;
    } else {
      metadataOnlyCount += 1;
    }

    formatCounts[pat.sourceFormat] = (formatCounts[pat.sourceFormat] ?? 0) + 1;
  }

  return {
    totalCount: patterns.length,
    e3OriginalApprovedCount,
    aiReconstructionCount,
    otherDerivedCount,
    shaVerifiedFileCount,
    metadataOnlyCount,
    formatCounts
  };
}
