/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C3 — End-to-End Design-to-Production Traceability & Revision Comparison Engine.
 *
 * Pure, deterministic, strictly read-only lineage DAG builder connecting:
 *   Creative Studio Concept / Source Assets / AI Candidate
 *     → Design Specification Revision + Body Measurement Revision
 *       → Drafted Pattern Pieces + WP-A Proposal Operations
 *         → M05 Production Sheets + BOM Line Items + Sewing Sequence Operations
 *
 * MANDATORY GOVERNANCE INVARIANTS:
 * - Strictly read-only: NEVER mutates `workspaceBundle`, M05 fingerprints,
 *   Payload v2, or Payload v3 (`sourceRecordsUntouched: true`, `payloadV2AndV3Untouched: true`).
 * - Honest missing-history handling: `compareRevisionSnapshots` explicitly marks
 *   fields as `changed`, `unchanged`, or `missing-source-evidence` (never fabricates values).
 * - Preserves literal `isProductionReady: false`, `isCertified: false`,
 *   `cutOffsetSynthesizedInTs: false`, `externalCadInteroperabilityVerified: false`.
 */

import type { BodyMeasurements, DesignSpecification } from '../../types';
import type { AuthoritativeProductionWorkspaceBundle } from '../../engine/production';
import type {
  AiConceptCandidate,
  StudioAssetMetadata,
  StructuredConceptAttributes
} from '../creative-studio/types';
import type { PatternArtifactBundle } from './contracts/pattern-render-artifact';
import type { WpAEngineeringState } from './contracts/wp-a-shared-contracts';
import type {
  WorkspaceRevisionDriftReport,
  WorkspaceSourceContextSnapshot
} from './contracts/wp-b-shared-contracts';
import {
  createWpCAuthorityPosture,
  WP_C_CONTRACTS_SCHEMA_VERSION,
  type DesignToProductionTraceabilityReport,
  type RevisionComparisonSnapshot,
  type RevisionDiffComparison,
  type RevisionDiffFieldChange,
  type StalenessRootCauseAttribution,
  type TraceabilityEdge,
  type TraceabilityNode
} from './contracts/wp-c-shared-contracts';
import type { PatternGeometryProposalState } from './geometry-edit-proposal';

export interface RevisionSnapshotPayload {
  readonly snapshot: RevisionComparisonSnapshot;
  readonly values: Readonly<Record<string, string | null | undefined>>;
}

export interface BuildTraceabilityInput {
  readonly currentSpec: DesignSpecification;
  readonly measurements: BodyMeasurements;
  readonly activeSize: string;
  readonly workspaceBundle: AuthoritativeProductionWorkspaceBundle;
  readonly sourceArtifact: PatternArtifactBundle | null;
  readonly proposalState?: PatternGeometryProposalState | null;
  readonly wpAState?: WpAEngineeringState | null;
  readonly driftReport?: WorkspaceRevisionDriftReport | null;
  readonly studioConcept?: StructuredConceptAttributes | null;
  readonly studioAssets?: readonly StudioAssetMetadata[];
  readonly selectedAiCandidate?: AiConceptCandidate | null;
}

const COMPARED_REVISION_FIELDS: readonly {
  readonly fieldKey: string;
  readonly label: string;
  readonly downstreamImpact: string;
  readonly impactedNodePrefixes: readonly string[];
}[] = [
  {
    fieldKey: 'garmentCategory',
    label: 'Garment Category',
    downstreamImpact: 'Replaces entire block topology, piece set, grading policy, and M05 manufacturing sheets.',
    impactedNodePrefixes: ['piece:', 'm05-sheet:', 'm05-bom:', 'm05-op:']
  },
  {
    fieldKey: 'silhouette',
    label: 'Silhouette',
    downstreamImpact: 'Alters side-seam flare/taper, hem circumference, and ease profile allocation.',
    impactedNodePrefixes: ['piece:', 'm05-sheet:']
  },
  {
    fieldKey: 'fabricId',
    label: 'Textile / Fabric',
    downstreamImpact: 'Changes directional shrinkage, stretch allowance, molding cap ease, BOM fabric line, and pressing notes.',
    impactedNodePrefixes: ['m05-bom:', 'm05-op:']
  },
  {
    fieldKey: 'easeProfile',
    label: 'Ease Profile',
    downstreamImpact: 'Adjusts circumference ease across bust, waist, and low hip on drafted blocks.',
    impactedNodePrefixes: ['piece:', 'm05-sheet:']
  },
  {
    fieldKey: 'lengthCm',
    label: 'Target Length (cm)',
    downstreamImpact: 'Modifies vertical hem length, cutting area, and main fabric yardage estimate.',
    impactedNodePrefixes: ['piece:', 'm05-bom:']
  },
  {
    fieldKey: 'activeSizeLabel',
    label: 'Active Base Size',
    downstreamImpact: 'Shifts baseline body measurements and piece dimensions across all blocks.',
    impactedNodePrefixes: ['meas:', 'piece:', 'm05-sheet:', 'm05-bom:']
  },
  {
    fieldKey: 'bodiceDartStyle',
    label: 'Bodice Dart Style',
    downstreamImpact: 'Re-routes bodice bust dart geometry and corresponding dart sewing operations.',
    impactedNodePrefixes: ['piece:', 'm05-op:']
  },
  {
    fieldKey: 'sleeveEaseStrategy',
    label: 'Sleeve Ease Strategy',
    downstreamImpact: 'Changes target sleeve cap ease and M04.3 bodice-sleeve assembly interval.',
    impactedNodePrefixes: ['piece:', 'm05-op:']
  },
  {
    fieldKey: 'proposalEditCount',
    label: 'Active WP-A / Contour Proposal Edits',
    downstreamImpact: 'Marks client-side sew contours modified while keeping original cutting contours potentially stale.',
    impactedNodePrefixes: ['wpa-op:', 'piece:', 'm05-sheet:']
  }
];

function extractSnapshotValuesFromContext(
  ctx: WorkspaceSourceContextSnapshot,
  proposalEditCount: string | null
): Readonly<Record<string, string | null>> {
  return {
    garmentCategory: ctx.garmentCategory,
    silhouette: ctx.silhouette,
    fabricId: ctx.fabricId,
    easeProfile: ctx.easeProfile,
    lengthCm: Number.isFinite(ctx.lengthCm) ? `${ctx.lengthCm} cm` : null,
    activeSizeLabel: ctx.activeSizeLabel,
    bodiceDartStyle: ctx.bodiceDartStyle,
    sleeveEaseStrategy: ctx.sleeveEaseStrategy,
    proposalEditCount
  };
}

/**
 * Deterministic revision comparison that explicitly distinguishes `changed`,
 * `unchanged`, and `missing-source-evidence` (never fabricates historical fields).
 */
export function compareRevisionSnapshots(
  fromPayload: RevisionSnapshotPayload,
  toPayload: RevisionSnapshotPayload,
  allNodeIds: readonly string[] = []
): RevisionDiffComparison {
  let changedCount = 0;
  let unchangedCount = 0;
  let missingEvidenceCount = 0;

  const fieldChanges: RevisionDiffFieldChange[] = COMPARED_REVISION_FIELDS.map(field => {
    const rawFrom = fromPayload.values[field.fieldKey];
    const rawTo = toPayload.values[field.fieldKey];
    const baselineValue = rawFrom === undefined || rawFrom === null || rawFrom === '' ? null : String(rawFrom);
    const targetValue = rawTo === undefined || rawTo === null || rawTo === '' ? null : String(rawTo);

    const affectedNodeIds = allNodeIds.filter(nid =>
      field.impactedNodePrefixes.some(prefix => nid.startsWith(prefix))
    );

    if (baselineValue === null || targetValue === null) {
      missingEvidenceCount += 1;
      return {
        fieldKey: field.fieldKey,
        label: field.label,
        availability: 'missing-source-evidence',
        baselineValue,
        targetValue,
        downstreamImpact:
          'Historical or target snapshot lacks recorded source evidence for this field; no value was fabricated.',
        affectedNodeIds
      };
    }

    if (baselineValue !== targetValue) {
      changedCount += 1;
      return {
        fieldKey: field.fieldKey,
        label: field.label,
        availability: 'changed',
        baselineValue,
        targetValue,
        downstreamImpact: field.downstreamImpact,
        affectedNodeIds
      };
    }

    unchangedCount += 1;
    return {
      fieldKey: field.fieldKey,
      label: field.label,
      availability: 'unchanged',
      baselineValue,
      targetValue,
      downstreamImpact: 'Unchanged between compared snapshots.',
      affectedNodeIds: []
    };
  });

  return {
    fromSnapshotId: fromPayload.snapshot.snapshotId,
    toSnapshotId: toPayload.snapshot.snapshotId,
    fromLabel: fromPayload.snapshot.label,
    toLabel: toPayload.snapshot.label,
    changedCount,
    unchangedCount,
    missingEvidenceCount,
    fieldChanges
  };
}

/**
 * Traverses directed traceability edges forward from `startNodeId` (BFS) and returns
 * all reachable downstream impacted node IDs (excluding `startNodeId` itself).
 */
export function queryForwardImpact(
  report: Pick<DesignToProductionTraceabilityReport, 'edges'>,
  startNodeId: string
): readonly string[] {
  const adjacency = new Map<string, string[]>();
  for (const edge of report.edges) {
    const list = adjacency.get(edge.fromNodeId) ?? [];
    list.push(edge.toNodeId);
    adjacency.set(edge.fromNodeId, list);
  }

  const visited = new Set<string>([startNodeId]);
  const result: string[] = [];
  const queue: string[] = [startNodeId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adjacency.get(curr) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        result.push(next);
        queue.push(next);
      }
    }
  }

  return result;
}

/**
 * Traverses directed traceability edges backward from `targetNodeId` (BFS) and returns
 * all upstream ancestor lineage node IDs (excluding `targetNodeId` itself).
 */
export function queryBackwardLineage(
  report: Pick<DesignToProductionTraceabilityReport, 'edges'>,
  targetNodeId: string
): readonly string[] {
  const reverseAdj = new Map<string, string[]>();
  for (const edge of report.edges) {
    const list = reverseAdj.get(edge.toNodeId) ?? [];
    list.push(edge.fromNodeId);
    reverseAdj.set(edge.toNodeId, list);
  }

  const visited = new Set<string>([targetNodeId]);
  const result: string[] = [];
  const queue: string[] = [targetNodeId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const parents = reverseAdj.get(curr) ?? [];
    for (const prev of parents) {
      if (!visited.has(prev)) {
        visited.add(prev);
        result.push(prev);
        queue.push(prev);
      }
    }
  }

  return result;
}

/**
 * Builds the deterministic, strictly read-only WP-C3 End-to-End Traceability Report.
 */
export function buildDesignToProductionTraceabilityReport(
  input: BuildTraceabilityInput
): DesignToProductionTraceabilityReport {
  const {
    currentSpec,
    measurements,
    activeSize,
    workspaceBundle,
    sourceArtifact,
    proposalState,
    wpAState,
    driftReport,
    studioConcept,
    studioAssets = [],
    selectedAiCandidate
  } = input;

  const nodes: TraceabilityNode[] = [];
  const edges: TraceabilityEdge[] = [];
  const stalenessAttributions: StalenessRootCauseAttribution[] = [];

  const specRevisionId = currentSpec.specificationRevisionId ?? `${currentSpec.id}:v${currentSpec.version}`;
  const specNodeId = `spec:${specRevisionId}`;
  const measKey = `size-${activeSize}-w${measurements.waist}-h${measurements.lowHip}`;
  const measNodeId = `meas:${measKey}`;

  const addEdge = (
    fromNodeId: string,
    toNodeId: string,
    relation: TraceabilityEdge['relation'],
    label: string
  ) => {
    edges.push({
      edgeId: `edge:${fromNodeId}->${toNodeId}:${relation}`,
      fromNodeId,
      toNodeId,
      relation,
      label
    });
  };

  // 1. Creative Studio Concept, Assets & AI Candidate nodes
  const conceptNodeId = studioConcept ? 'studio:concept' : null;
  if (studioConcept && conceptNodeId) {
    nodes.push({
      nodeId: conceptNodeId,
      kind: 'studio-concept',
      label: studioConcept.title || 'Creative Studio Concept',
      subtitle: `${studioConcept.garmentCategory} • ${studioConcept.silhouette} • ${studioConcept.easeProfile}`,
      status: 'current',
      authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
      navigationTarget: {
        targetId: 'nav-trace-studio',
        label: 'Open Creative Studio',
        environment: 'creative-studio'
      }
    });

    for (const asset of studioAssets.slice(0, 6)) {
      const assetNodeId = `asset:${asset.assetId}`;
      nodes.push({
        nodeId: assetNodeId,
        kind: 'source-asset',
        label: asset.name,
        subtitle: `${asset.naturalWidth}×${asset.naturalHeight}px • ${asset.storageState}`,
        status: asset.storageState === 'purged' ? 'missing-evidence' : 'current',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        navigationTarget: {
          targetId: `nav-trace-${assetNodeId}`,
          label: 'View in Creative Studio',
          environment: 'creative-studio'
        }
      });
      addEdge(assetNodeId, conceptNodeId, 'inspires', 'Reference Asset');
    }

    if (selectedAiCandidate) {
      const aiNodeId = `ai:${selectedAiCandidate.id}`;
      nodes.push({
        nodeId: aiNodeId,
        kind: 'ai-candidate',
        label: `AI Candidate: ${selectedAiCandidate.title}`,
        subtitle: `${selectedAiCandidate.operationOutcome} • ${selectedAiCandidate.epistemicClaims.length} epistemic claims`,
        status: 'advisory-proposal',
        authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
        navigationTarget: {
          targetId: 'nav-trace-ai-candidate',
          label: 'Inspect AI Candidate',
          environment: 'creative-studio'
        }
      });
      addEdge(aiNodeId, conceptNodeId, 'proposes', 'Proposes Concept');
    }

    addEdge(conceptNodeId, specNodeId, 'promotes-to', 'Promotes Unapproved Draft');
  }

  // 2. Design Specification Revision & Body Measurement Revision nodes
  nodes.push({
    nodeId: specNodeId,
    kind: 'spec-revision',
    label: `${currentSpec.name} (v${currentSpec.version})`,
    subtitle: `${currentSpec.garmentCategory} • ${currentSpec.silhouette} • ${currentSpec.fabric.name} • ${currentSpec.isApproved ? 'approved' : 'draft'}`,
    status: workspaceBundle.isCadSupported ? 'current' : 'blocked',
    authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
    revisionRef: specRevisionId,
    navigationTarget: {
      targetId: 'nav-trace-spec',
      label: 'Open Design Specification',
      dockTab: 'tech-spec'
    }
  });

  nodes.push({
    nodeId: measNodeId,
    kind: 'measurement-revision',
    label: `Body Measurements (Size ${activeSize})`,
    subtitle: `Bust ${measurements.bust ?? 'n/a'} / Waist ${measurements.waist} / Hip ${measurements.lowHip} cm`,
    status: 'current',
    authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
    revisionRef: measKey,
    navigationTarget: {
      targetId: 'nav-trace-meas',
      label: 'Open Body Measurements',
      dockTab: 'sizing-ease'
    }
  });

  // 3. Pattern Pieces & WP-A Proposal Operations
  const isProposalDrifted = Boolean(driftReport && driftReport.status !== 'aligned');
  const pieceNodeIdByPieceId = new Map<string, string>();
  const pieceCodeById = new Map<string, string>();

  const pieceSources =
    sourceArtifact && sourceArtifact.pieces.length > 0
      ? sourceArtifact.pieces.map(p => ({
          pieceId: p.pieceId,
          pieceCode: p.pieceCode,
          name: p.name
        }))
      : workspaceBundle.pieces.map(p => ({
          pieceId: p.id,
          pieceCode: p.pieceCode,
          name: p.name
        }));

  for (const piece of pieceSources) {
    const pieceNodeId = `piece:${piece.pieceId}`;
    pieceNodeIdByPieceId.set(piece.pieceId, pieceNodeId);
    pieceCodeById.set(piece.pieceId, piece.pieceCode);

    const pieceProp = proposalState?.pieceProposals[piece.pieceId];
    const isStaleCut = Boolean(pieceProp?.cutContourPotentiallyStale);
    const isModified = Boolean(pieceProp?.modifiedFromOriginal);

    nodes.push({
      nodeId: pieceNodeId,
      kind: 'pattern-piece',
      label: `[${piece.pieceCode}] ${piece.name}`,
      subtitle: isStaleCut
        ? 'Sew contour proposed • Original cut contour potentially stale'
        : isModified
          ? 'Sew contour proposed (unverified)'
          : 'C0-Legacy baseline drafted block',
      status: isStaleCut ? 'stale' : isModified ? 'advisory-proposal' : 'current',
      authorityTier: isModified ? 'UNVERIFIED_VISUAL_PROPOSAL' : 'C0_LEGACY_PROTOTYPE_ADVISORY',
      pieceId: piece.pieceId,
      pieceCode: piece.pieceCode,
      navigationTarget: {
        targetId: `nav-trace-${pieceNodeId}`,
        label: `Inspect ${piece.pieceCode}`,
        environment: 'pattern-atelier',
        cadViewMode: 'pieces',
        pieceId: piece.pieceId,
        pieceCode: piece.pieceCode
      }
    });

    addEdge(specNodeId, pieceNodeId, 'governs-draft', 'Governs Block');
    addEdge(measNodeId, pieceNodeId, 'sizes-draft', 'Sizes Block');

    if (isStaleCut) {
      const pieceOps = (wpAState?.operations ?? []).filter(
        op => op.enabled && op.pieceId === piece.pieceId
      );
      const upstreamCauseIds =
        pieceOps.length > 0 ? pieceOps.map(op => `wpa-op:${op.opId}`) : [pieceNodeId];
      stalenessAttributions.push({
        artifactNodeId: pieceNodeId,
        artifactLabel: `[${piece.pieceCode}] ${piece.name} Cutting Contour`,
        reason:
          'Client sew-contour geometry proposal modified sewSegments while original C0-Legacy cutSegments remain immutable (cutOffsetSynthesizedInTs: false).',
        upstreamCauseNodeIds: upstreamCauseIds,
        upstreamCauseSummary:
          pieceOps.length > 0
            ? `${pieceOps.length} enabled WP-A operation(s) on ${piece.pieceCode}`
            : `Local contour anchor/handle proposal edits (${pieceProp?.operationsAppliedCount ?? 1} op(s)) on ${piece.pieceCode}`,
        recommendedAction:
          'Review Manufacturing Pre-Flight & Process Advisory or submit proposal to Python M02e for certified offset regeneration.',
        navigationTarget: {
          targetId: `nav-stale-${piece.pieceId}`,
          label: `Inspect ${piece.pieceCode} in Atelier`,
          environment: 'pattern-atelier',
          pieceId: piece.pieceId,
          pieceCode: piece.pieceCode
        }
      });
    }
  }

  // WP-A Operations
  const enabledOps = (wpAState?.operations ?? []).filter(op => op.enabled);
  for (const op of enabledOps) {
    const opNodeId = `wpa-op:${op.opId}`;
    const replay = wpAState?.replayStatuses[op.opId];
    const isInvalid = replay?.status === 'invalidated-upstream' || replay?.status === 'failed' || replay?.status === 'cycle-rejected';
    nodes.push({
      nodeId: opNodeId,
      kind: 'wp-a-operation',
      label: `#${op.sequence} ${op.kind}`,
      subtitle: `${op.domain} • ${replay?.status ?? 'applied'}${isProposalDrifted ? ' • workspace drifted' : ''}`,
      status: isInvalid || isProposalDrifted ? 'stale' : 'advisory-proposal',
      authorityTier: 'UNVERIFIED_VISUAL_PROPOSAL',
      ...(op.pieceId ? { pieceId: op.pieceId, pieceCode: pieceCodeById.get(op.pieceId) } : {}),
      navigationTarget: {
        targetId: `nav-trace-${opNodeId}`,
        label: 'Inspect in Pattern Atelier',
        environment: 'pattern-atelier',
        ...(op.pieceId ? { pieceId: op.pieceId, pieceCode: pieceCodeById.get(op.pieceId) } : {})
      }
    });

    const targetPieceNodeId = op.pieceId ? pieceNodeIdByPieceId.get(op.pieceId) : undefined;
    if (targetPieceNodeId) {
      addEdge(targetPieceNodeId, opNodeId, 'modifies-proposal', 'Proposal Overlay');
    } else {
      addEdge(specNodeId, opNodeId, 'modifies-proposal', 'Board Proposal');
    }
  }

  // Drift staleness attribution (WP-B5)
  if (driftReport && driftReport.status !== 'aligned') {
    const upstreamCauses: string[] = [];
    for (const dim of driftReport.changedDimensions) {
      if (dim.dimension === 'measurement' || dim.dimension === 'active-size') {
        if (!upstreamCauses.includes(measNodeId)) upstreamCauses.push(measNodeId);
      } else {
        if (!upstreamCauses.includes(specNodeId)) upstreamCauses.push(specNodeId);
      }
    }
    stalenessAttributions.push({
      artifactNodeId: enabledOps[0] ? `wpa-op:${enabledOps[0].opId}` : specNodeId,
      artifactLabel: 'Active Pattern Proposal Stack (WP-B5 Drift)',
      reason: driftReport.summaryMessage,
      upstreamCauseNodeIds: upstreamCauses.length > 0 ? upstreamCauses : [specNodeId],
      upstreamCauseSummary: driftReport.changedDimensions
        .map(d => `${d.label}: ${d.originValue} → ${d.currentValue}`)
        .join('; '),
      recommendedAction:
        'Review affected operations in Pattern Atelier or acknowledge updated baseline context.',
      navigationTarget: {
        targetId: 'nav-stale-drift',
        label: 'Reconcile in Pattern Atelier',
        environment: 'pattern-atelier'
      }
    });
  }

  // 4. M05 Production Sheets, BOM Line Items & Sewing Sequence Operations (Strictly Read-Only)
  const m05 = workspaceBundle.m05Package;
  if (m05) {
    const sheets =
      m05.sheetSet?.sheetsBySize[m05.activeSize] ??
      m05.sheetSet?.sheetsBySize[m05.baseSize] ??
      Object.values(m05.sheetSet?.sheetsBySize ?? {})[0] ??
      [];
    for (const sheet of sheets) {
      const sheetNodeId = `m05-sheet:${sheet.pieceId}`;
      const pieceProp = proposalState?.pieceProposals[sheet.pieceId];
      const staleByProposal = Boolean(pieceProp?.modifiedFromOriginal || pieceProp?.cutContourPotentiallyStale);
      nodes.push({
        nodeId: sheetNodeId,
        kind: 'm05-production-sheet',
        label: `M05 Sheet [${sheet.pieceCode}]`,
        subtitle: `${sheet.pieceName} • Cut ${sheet.cutSemantics.physicalPanelCountPerGarment} / garment`,
        status: staleByProposal ? 'stale' : 'current',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        pieceId: sheet.pieceId,
        pieceCode: sheet.pieceCode,
        navigationTarget: {
          targetId: `nav-trace-${sheetNodeId}`,
          label: 'Open Production Overview',
          environment: 'simulation-production',
          simProdSubView: 'production-overview',
          pieceId: sheet.pieceId,
          pieceCode: sheet.pieceCode
        }
      });

      const pieceNodeId = pieceNodeIdByPieceId.get(sheet.pieceId);
      if (pieceNodeId) {
        addEdge(pieceNodeId, sheetNodeId, 'documents-sheet', 'M05 Production Sheet');
      } else {
        addEdge(specNodeId, sheetNodeId, 'documents-sheet', 'M05 Production Sheet');
      }

      if (staleByProposal) {
        stalenessAttributions.push({
          artifactNodeId: sheetNodeId,
          artifactLabel: `M05 Production Sheet [${sheet.pieceCode}]`,
          reason:
            'Canonical M05 production sheet remains bound to C0-Legacy baseline while unverified Pattern Atelier proposals exist.',
          upstreamCauseNodeIds: pieceNodeId ? [pieceNodeId] : [specNodeId],
          upstreamCauseSummary: `Unverified sew-contour proposal on ${sheet.pieceCode}`,
          recommendedAction: 'Inspect Manufacturing Process Advisory for non-authoritative sew-contour deltas.',
          navigationTarget: {
            targetId: `nav-stale-sheet-${sheet.pieceId}`,
            label: 'Inspect Process Advisory',
            environment: 'simulation-production',
            simProdSubView: 'production-overview'
          }
        });
      }
    }

    for (const item of m05.bom.lineItems) {
      const bomNodeId = `m05-bom:${item.itemId}`;
      const touchesEditedPiece = item.traceablePieceIds.some(
        pid => Boolean(proposalState?.pieceProposals[pid]?.modifiedFromOriginal)
      );
      nodes.push({
        nodeId: bomNodeId,
        kind: 'm05-bom-item',
        label: `BOM: ${item.materialName}`,
        subtitle: `${item.totalQuantityPerGarment.toFixed(2)} ${item.unit}/garment • ${item.basis}`,
        status: touchesEditedPiece ? 'stale' : 'current',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        navigationTarget: {
          targetId: `nav-trace-${bomNodeId}`,
          label: 'Inspect BOM in Production',
          environment: 'simulation-production',
          simProdSubView: 'production-overview'
        }
      });

      let linked = false;
      for (const pid of item.traceablePieceIds) {
        const pieceNodeId = pieceNodeIdByPieceId.get(pid);
        if (pieceNodeId) {
          addEdge(pieceNodeId, bomNodeId, 'drives-bom', 'BOM Consumption');
          linked = true;
        }
      }
      if (!linked) {
        addEdge(specNodeId, bomNodeId, 'drives-bom', 'Spec BOM Item');
      }
    }

    for (const seqOp of m05.manufacturingDocs.sewingSequence) {
      const seqNodeId = `m05-op:${seqOp.operationCode}`;
      const touchesEditedPiece = seqOp.traceablePieceIds.some(
        pid => Boolean(proposalState?.pieceProposals[pid]?.modifiedFromOriginal)
      );
      nodes.push({
        nodeId: seqNodeId,
        kind: 'm05-sewing-operation',
        label: `${seqOp.operationCode}: ${seqOp.title}`,
        subtitle: `${seqOp.stitchClassIso4915} • SA ${seqOp.seamAllowanceCm} cm`,
        status: touchesEditedPiece ? 'stale' : 'current',
        authorityTier: 'C0_LEGACY_PROTOTYPE_ADVISORY',
        navigationTarget: {
          targetId: `nav-trace-${seqNodeId}`,
          label: 'Inspect Process Advisory',
          environment: 'simulation-production',
          simProdSubView: 'production-overview'
        }
      });

      let linked = false;
      for (const pid of seqOp.traceablePieceIds) {
        const pieceNodeId = pieceNodeIdByPieceId.get(pid);
        if (pieceNodeId) {
          addEdge(pieceNodeId, seqNodeId, 'sequences-sewing', 'Sewing Operation');
          linked = true;
        }
      }
      if (!linked) {
        addEdge(specNodeId, seqNodeId, 'sequences-sewing', 'Garment Operation');
      }
    }
  }

  // 5. Revision Comparison Snapshots (Honest — marks missing historical evidence explicitly)
  const activeProposalOpCount =
    enabledOps.length +
    Object.values(proposalState?.pieceProposals ?? {}).reduce(
      (sum, p) => sum + (p.modifiedFromOriginal ? Math.max(1, p.operationsAppliedCount) : 0),
      0
    );

  const currentSnapshot: RevisionSnapshotPayload = {
    snapshot: {
      snapshotId: 'current-working',
      label: `Current Workspace (${specRevisionId}, Size ${activeSize})`,
      kind: 'current-working',
      revisionRef: specRevisionId,
      garmentCategory: currentSpec.garmentCategory,
      available: true
    },
    values: driftReport
      ? extractSnapshotValuesFromContext(driftReport.currentContext, String(activeProposalOpCount))
      : {
          garmentCategory: currentSpec.garmentCategory,
          silhouette: currentSpec.silhouette,
          fabricId: currentSpec.fabric.id,
          easeProfile: currentSpec.easeProfile,
          lengthCm: `${currentSpec.lengthCm} cm`,
          activeSizeLabel: activeSize,
          bodiceDartStyle: currentSpec.dartStyle ?? 'waist',
          sleeveEaseStrategy: currentSpec.sleeveEaseStrategy ?? 'classic',
          proposalEditCount: String(activeProposalOpCount)
        }
  };

  const baselineSnapshot: RevisionSnapshotPayload = driftReport
    ? {
        snapshot: {
          snapshotId: 'committed-baseline',
          label: `Proposal Origin Baseline (${driftReport.originContext.specificationVersion}, Size ${driftReport.originContext.activeSizeLabel})`,
          kind: 'committed-baseline',
          revisionRef: driftReport.originContext.specificationVersion,
          garmentCategory: driftReport.originContext.garmentCategory,
          available: true
        },
        values: extractSnapshotValuesFromContext(driftReport.originContext, '0')
      }
    : {
        snapshot: {
          snapshotId: 'committed-baseline',
          label: currentSpec.parentRevisionId
            ? `Parent Spec Revision (${currentSpec.parentRevisionId})`
            : 'Prior Committed Revision (No Historical Snapshot Stored)',
          kind: 'committed-baseline',
          revisionRef: currentSpec.parentRevisionId ?? 'unavailable',
          garmentCategory: currentSpec.garmentCategory,
          available: false
        },
        // Explicitly empty so compareRevisionSnapshots emits missing-source-evidence rather than fabricating history
        values: {}
      };

  const conceptSnapshot: RevisionSnapshotPayload | null = studioConcept
    ? {
        snapshot: {
          snapshotId: 'concept-history',
          label: `Creative Studio Concept ("${studioConcept.title}")`,
          kind: 'concept-history',
          revisionRef: 'studio-concept',
          garmentCategory: studioConcept.garmentCategory,
          available: true
        },
        values: {
          garmentCategory: studioConcept.garmentCategory,
          silhouette: studioConcept.silhouette,
          fabricId: studioConcept.fabricId,
          easeProfile: studioConcept.easeProfile,
          lengthCm: Number.isFinite(studioConcept.lengthCm) ? `${studioConcept.lengthCm} cm` : null,
          // Studio concepts intentionally exclude body measurements, dart style, and CAD edits
          activeSizeLabel: null,
          bodiceDartStyle: null,
          sleeveEaseStrategy: null,
          proposalEditCount: null
        }
      }
    : null;

  const availableSnapshots: RevisionComparisonSnapshot[] = [
    ...(conceptSnapshot ? [conceptSnapshot.snapshot] : []),
    baselineSnapshot.snapshot,
    currentSnapshot.snapshot
  ];

  const allNodeIds = nodes.map(n => n.nodeId);
  const defaultComparison = compareRevisionSnapshots(
    baselineSnapshot,
    currentSnapshot,
    allNodeIds
  );

  const staleNodeCount = nodes.filter(n => n.status === 'stale').length;

  return {
    ...createWpCAuthorityPosture(
      activeProposalOpCount > 0 ? 'UNVERIFIED_VISUAL_PROPOSAL' : 'C0_LEGACY_PROTOTYPE_ADVISORY',
      'End-to-end Design-to-Production traceability is strictly read-only. Source specifications, M05 production records, and Payload v2/v3 are never mutated.'
    ),
    schemaVersion: WP_C_CONTRACTS_SCHEMA_VERSION,
    nodes,
    edges,
    availableSnapshots,
    defaultComparison,
    stalenessAttributions,
    staleNodeCount,
    sourceRecordsUntouched: true,
    payloadV2AndV3Untouched: true
  };
}
