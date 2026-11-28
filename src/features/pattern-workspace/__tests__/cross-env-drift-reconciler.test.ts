/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CONCEPTS } from '../../../domain/design/curated-concepts';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS
} from '../../../engine/production';
import { adaptC0LegacyBundleToRenderArtifact } from '../contracts/c0-legacy-adapter';
import {
  createBoardHistory,
  createInitialBoardSnapshot,
  movePiecesByDeltaCm,
  commitBoardSnapshot
} from '../board-arrangement';
import {
  createEmptyProposalHistory,
  getEditableSewVerticesForPiece,
  moveContourVertex,
  commitProposalOperation
} from '../geometry-edit-proposal';
import {
  appendParametricOpToHistory,
  serializeWpAProposalPayloadV2
} from '../parametric-proposal-engine';
import { WP_A_AUTHORITY_TIER } from '../contracts/wp-a-shared-contracts';
import {
  buildCrossEnvProposalSummary,
  captureWorkspaceSourceContext,
  computeMeasurementRevisionKey,
  evaluateWorkspaceRevisionDrift,
  serializeWpBProposalPayloadV3
} from '../cross-env-drift-reconciler';
import { analyzeGradedNest } from '../grading-nest-analysis';
import { buildUnifiedAssemblyGraph } from '../unified-assembly-graph';
import { buildManufacturingPreflightReport } from '../manufacturing-preflight';
import { buildSimulationProposalDivergenceReport } from '../simulation-proposal-bridge';
import { createInitialViewportState, viewportInteractionReducer } from '../../../state/ViewportInteractionContext';

function buildBodiceEnv(size: 'M' | 'L' = 'M', dartStyle: 'waist' | 'french' = 'waist', ease: 'classic' | 'fitted' = 'classic') {
  const spec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'bodice')!;
  const measurements = { ...STANDARD_SIZING_SYSTEM.sizes[size] };
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    projectId: 'test-wpb5',
    tenantId: 'tenant-test',
    designSpec: spec,
    measurements,
    activeSize: size,
    bomControls: { ...DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS },
    governance: {
      bodiceDartStyle: dartStyle,
      sleeveEaseStrategy: ease,
      strictUncertaintyGate: true,
      requireApprovedGovernance: false,
      measurementProvenance: 'standard-chart',
      measurementApprovalState: 'unverified'
    }
  });
  const artifact = adaptC0LegacyBundleToRenderArtifact({
    workspaceBundle: bundle,
    specificationRevisionId: `${spec.id}:v${spec.version}`,
    measurementRevisionId: `meas-${size}`
  });
  return { spec, measurements, bundle, artifact };
}

test('WP-B5: Drift detection accurately identifies measurement, size, spec, dart, ease, and category changes without discarding history', () => {
  const originEnv = buildBodiceEnv('M', 'waist', 'classic');
  const originCtx = captureWorkspaceSourceContext({
    currentSpec: originEnv.spec,
    measurements: originEnv.measurements,
    activeSizeLabel: 'M',
    bodiceDartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    sourceArtifact: originEnv.artifact
  });

  // Create a contour edit + a production annotation op (annotation should NOT become stale on size/dart/ease change!)
  let history = createEmptyProposalHistory(originEnv.artifact);
  const frontPiece = originEnv.artifact.pieces[0];
  const verts = getEditableSewVerticesForPiece(frontPiece.pieceId, frontPiece.sewSegments);
  const moved = moveContourVertex(
    history.present,
    originEnv.artifact,
    frontPiece.pieceId,
    verts[0].entityRef,
    { x: verts[0].localPointCm.x + 1.0, y: verts[0].localPointCm.y }
  );
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  history = commitProposalOperation(history, moved.state, 'Move vertex');

  history = appendParametricOpToHistory(originEnv.artifact, history, {
    opId: 'op::note::1',
    sequence: 1,
    domain: 'production-annotation',
    kind: 'set-production-annotation',
    label: 'Cut Note',
    pieceId: frontPiece.pieceId,
    dependsOnIds: [],
    enabled: true,
    provenance: { createdSequence: 1, sourceTool: 'allowance-rule', authorityTier: WP_A_AUTHORITY_TIER },
    params: { cutQuantityNote: 'Cut 2 Self' }
  });
  // Pick a clean straight sew segment on backPiece (unmodified by the frontPiece vertex move) so replay succeeds cleanly
  const backPiece = originEnv.artifact.pieces[1];
  const hostSeg =
    [...backPiece.sewSegments]
      .filter(s => s.kind === 'line')
      .sort((a, b) => Math.hypot(b.p3.x - b.p0.x, b.p3.y - b.p0.y) - Math.hypot(a.p3.x - a.p0.x, a.p3.y - a.p0.y))[0] ??
    backPiece.sewSegments[0];
  const pieceCenter = {
    x:
      backPiece.sewSegments.reduce((sum, s) => sum + s.p0.x, 0) /
      Math.max(1, backPiece.sewSegments.length),
    y:
      backPiece.sewSegments.reduce((sum, s) => sum + s.p0.y, 0) /
      Math.max(1, backPiece.sewSegments.length)
  };
  history = appendParametricOpToHistory(originEnv.artifact, history, {
    opId: 'op::dart::2',
    sequence: 2,
    domain: 'dart',
    kind: 'create-dart',
    label: 'Waist Dart Proposal',
    pieceId: backPiece.pieceId,
    dependsOnIds: [`seg:${hostSeg.id}`],
    enabled: true,
    provenance: { createdSequence: 2, sourceTool: 'dart-author', authorityTier: WP_A_AUTHORITY_TIER },
    params: {
      dartId: 'dart-1',
      label: 'Waist Dart',
      hostSegmentId: hostSeg.id,
      centerParameterT: 0.5,
      intakeWidthCm: 1.5,
      pivotApexCm: pieceCenter,
      backoffCm: 1.5,
      foldDirection: 'toward-center'
    }
  });

  const historySnapshotBefore = JSON.stringify(history);

  // 1. Aligned check
  const aligned = evaluateWorkspaceRevisionDrift({
    originContext: originCtx,
    currentContext: originCtx,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    currentArtifact: originEnv.artifact
  });
  assert.equal(aligned.status, 'aligned');
  assert.equal(aligned.changedDimensions.length, 0);
  assert.equal(aligned.preservedOriginalHistory, true);
  assert.equal(aligned.silentlyRewritten, false);
  assert.equal(aligned.silentlyDiscarded, false);

  // 2. Change size (M -> L), measurement (bust +2), dart style (waist -> french), ease strategy (classic -> fitted), and spec length
  const driftedEnv = buildBodiceEnv('L', 'french', 'fitted');
  const modifiedSpec = { ...driftedEnv.spec, lengthCm: driftedEnv.spec.lengthCm + 3 };
  const modifiedMeas = { ...driftedEnv.measurements, bust: (driftedEnv.measurements.bust ?? 88) + 2 };
  const driftedCtx = captureWorkspaceSourceContext({
    currentSpec: modifiedSpec,
    measurements: modifiedMeas,
    activeSizeLabel: 'L',
    bodiceDartStyle: 'french',
    sleeveEaseStrategy: 'fitted',
    sourceArtifact: driftedEnv.artifact
  });

  const drift = evaluateWorkspaceRevisionDrift({
    originContext: originCtx,
    currentContext: driftedCtx,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    currentArtifact: driftedEnv.artifact
  });

  assert.equal(drift.status, 'source-changed-proposal-stale');
  const dims = new Set(drift.changedDimensions.map(d => d.dimension));
  assert.ok(dims.has('active-size'));
  assert.ok(dims.has('measurement'));
  assert.ok(dims.has('specification'));
  assert.ok(dims.has('dart-style'));
  assert.ok(dims.has('ease-strategy'));
  assert.ok(drift.affectedPieceIds.includes(frontPiece.pieceId));

  // Explicit dependency discrimination: dart op depends on size/measurement/dart-style/spec;
  // when ONLY dart-style changes, production-annotation stays valid-against-origin!
  const dartOnlyCtx = captureWorkspaceSourceContext({
    currentSpec: originEnv.spec,
    measurements: originEnv.measurements,
    activeSizeLabel: 'M',
    bodiceDartStyle: 'french',
    sleeveEaseStrategy: 'classic',
    sourceArtifact: originEnv.artifact
  });
  const dartOnlyDrift = evaluateWorkspaceRevisionDrift({
    originContext: originCtx,
    currentContext: dartOnlyCtx,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    currentArtifact: originEnv.artifact
  });
  const noteOpEntry = dartOnlyDrift.affectedOperations.find(o => o.opId === 'op::note::1')!;
  const dartOpEntry = dartOnlyDrift.affectedOperations.find(o => o.opId === 'op::dart::2')!;
  assert.equal(noteOpEntry.disposition, 'valid-against-origin');
  assert.equal(dartOpEntry.disposition, 'stale-derived-proposal');

  // 3. Category change (bodice -> skirt) produces blocking category-mismatch + unresolved lineage
  const skirtSpec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'skirt')!;
  const skirtBundle = buildAuthoritativeProductionWorkspaceBundle({
    projectId: 'test-wpb5-skirt',
    tenantId: 'tenant-test',
    designSpec: skirtSpec,
    measurements: originEnv.measurements,
    activeSize: 'M',
    bomControls: { ...DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS }
  });
  const skirtArtifact = adaptC0LegacyBundleToRenderArtifact({
    workspaceBundle: skirtBundle,
    specificationRevisionId: `${skirtSpec.id}:v${skirtSpec.version}`,
    measurementRevisionId: 'meas-M'
  });
  const skirtCtx = captureWorkspaceSourceContext({
    currentSpec: skirtSpec,
    measurements: originEnv.measurements,
    activeSizeLabel: 'M',
    bodiceDartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    sourceArtifact: skirtArtifact
  });
  const catDrift = evaluateWorkspaceRevisionDrift({
    originContext: originCtx,
    currentContext: skirtCtx,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    currentArtifact: skirtArtifact
  });
  assert.equal(catDrift.status, 'category-mismatch-reconciliation-required');
  assert.ok(catDrift.affectedOperations.some(o => o.disposition === 'unresolved-lineage-reference'));

  // Proposal history is NEVER silently rewritten or discarded
  assert.equal(JSON.stringify(history), historySnapshotBefore);
});

test('WP-B5: Payload v3 embeds verbatim Payload v2 unchanged and produces byte-identical repeat serialization', () => {
  const env = buildBodiceEnv('M', 'waist', 'classic');
  const originCtx = captureWorkspaceSourceContext({
    currentSpec: env.spec,
    measurements: env.measurements,
    activeSizeLabel: 'M',
    bodiceDartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    sourceArtifact: env.artifact
  });

  let history = createEmptyProposalHistory(env.artifact);
  const frontPiece = env.artifact.pieces[0];
  history = appendParametricOpToHistory(env.artifact, history, {
    opId: 'op::note::v3',
    sequence: 1,
    domain: 'production-annotation',
    kind: 'set-production-annotation',
    label: 'V3 Test Note',
    pieceId: frontPiece.pieceId,
    dependsOnIds: [],
    enabled: true,
    provenance: { createdSequence: 1, sourceTool: 'allowance-rule', authorityTier: WP_A_AUTHORITY_TIER },
    params: { productionNotes: 'Verify grainline on press' }
  });

  // Standalone Payload v2 output MUST stay completely untouched
  const v2Direct = serializeWpAProposalPayloadV2(env.artifact, history);
  assert.equal(v2Direct.ok, true);
  if (!v2Direct.ok) return;

  const drift = evaluateWorkspaceRevisionDrift({
    originContext: originCtx,
    currentContext: originCtx,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    currentArtifact: env.artifact
  });
  const summary = buildCrossEnvProposalSummary({
    currentSpec: env.spec,
    activeSizeLabel: 'M',
    sourceArtifact: env.artifact,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null,
    driftReport: drift
  });
  const gradingNest = analyzeGradedNest({
    garmentCategory: 'bodice',
    gradedPatternSet: env.bundle.gradedPatternSet,
    sourceArtifact: env.artifact,
    proposalState: history.present
  });
  const unifiedAssembly = buildUnifiedAssemblyGraph({
    garmentCategory: 'bodice',
    sourceArtifact: env.artifact,
    assemblyResult: env.bundle.assemblyResult,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null
  });
  const manufacturingPreflight = buildManufacturingPreflightReport({
    workspaceBundle: env.bundle,
    sourceArtifact: env.artifact,
    proposalState: history.present,
    wpAState: history.present.wpAState ?? null
  });
  const simulationDivergence = buildSimulationProposalDivergenceReport({
    proposalSummary: summary
  });

  const v3Run1 = serializeWpBProposalPayloadV3({
    sourceArtifact: env.artifact,
    proposalHistory: history,
    crossEnvironmentSummary: summary,
    revisionDrift: drift,
    gradingNest,
    unifiedAssembly,
    manufacturingPreflight,
    simulationDivergence
  });
  const v3Run2 = serializeWpBProposalPayloadV3({
    sourceArtifact: env.artifact,
    proposalHistory: history,
    crossEnvironmentSummary: summary,
    revisionDrift: drift,
    gradingNest,
    unifiedAssembly,
    manufacturingPreflight,
    simulationDivergence
  });

  assert.equal(v3Run1.ok, true);
  assert.equal(v3Run2.ok, true);
  if (!v3Run1.ok || !v3Run2.ok) return;

  // Byte-identical repeatability
  assert.equal(v3Run1.json, v3Run2.json);
  assert.equal(v3Run1.payload.schemaVersion, 'patroner.pattern-edit-proposal.v3');
  assert.equal(v3Run1.payload.embeddedV2SchemaVersion, 'patroner.pattern-edit-proposal.v2');
  assert.equal(v3Run1.payload.submissionStatus, 'READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED');
  assert.equal(v3Run1.payload.isCertified, false);
  assert.equal(v3Run1.payload.isProductionReady, false);
  assert.equal(v3Run1.payload.externalCadInteroperabilityVerified, false);
  assert.equal(v3Run1.payload.cutOffsetSynthesizedInTs, false);

  // Embedded payloadV2 matches standalone v2 payload verbatim
  assert.deepEqual(v3Run1.payload.payloadV2, v2Direct.payload);

  // Verify standalone v2 still outputs byte-identically after v3 run
  const v2After = serializeWpAProposalPayloadV2(env.artifact, history);
  assert.equal(v2After.ok, true);
  if (v2After.ok) {
    assert.equal(v2After.json, v2Direct.json);
  }
});

test('WP-B5: Measurement revision key is deterministic and three independent history stacks remain isolated', () => {
  const m1 = STANDARD_SIZING_SYSTEM.sizes.M;
  const m2 = { ...m1, bust: (m1.bust ?? 88) + 1 };
  assert.equal(computeMeasurementRevisionKey(m1), computeMeasurementRevisionKey({ ...m1 }));
  assert.notEqual(computeMeasurementRevisionKey(m1), computeMeasurementRevisionKey(m2));

  // Verify Board, Proposal, and Viewport history stacks are completely independent
  const env = buildBodiceEnv('M');
  const board0 = createBoardHistory(createInitialBoardSnapshot(env.artifact));
  const prop0 = createEmptyProposalHistory(env.artifact);
  const vp0 = createInitialViewportState({ initialEnvironment: 'pattern-atelier' });

  const movedBoardSnap = movePiecesByDeltaCm(board0.present, [env.artifact.pieces[0].pieceId], 5, 3);
  const board1 = commitBoardSnapshot(board0, movedBoardSnap, 'Move piece');
  const vp1 = viewportInteractionReducer(vp0, { type: 'UPDATE_CAMERA', patch: { zoom: 1.4 } });

  const summary = buildCrossEnvProposalSummary({
    currentSpec: env.spec,
    activeSizeLabel: 'M',
    sourceArtifact: env.artifact,
    proposalState: prop0.present,
    wpAState: prop0.present.wpAState ?? null,
    driftReport: evaluateWorkspaceRevisionDrift({
      originContext: captureWorkspaceSourceContext({
        currentSpec: env.spec,
        measurements: env.measurements,
        activeSizeLabel: 'M',
        bodiceDartStyle: 'waist',
        sleeveEaseStrategy: 'classic',
        sourceArtifact: env.artifact
      }),
      currentContext: captureWorkspaceSourceContext({
        currentSpec: env.spec,
        measurements: env.measurements,
        activeSizeLabel: 'M',
        bodiceDartStyle: 'waist',
        sleeveEaseStrategy: 'classic',
        sourceArtifact: env.artifact
      }),
      proposalState: prop0.present,
      wpAState: prop0.present.wpAState ?? null,
      currentArtifact: env.artifact
    })
  });

  // Computing summary/drift never pushes onto any of the three history stacks
  assert.equal(board1.past.length, 1);
  assert.equal(prop0.past.length, 0);
  assert.equal(vp1.historyPast.length, 1);
  assert.equal(summary.hasActiveProposal, false);
});
