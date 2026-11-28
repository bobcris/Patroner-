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
import { createInitialBoardSnapshot } from '../board-arrangement';
import {
  createProposalStateFromArtifact,
  getEditableSewVerticesForPiece,
  moveContourVertex
} from '../geometry-edit-proposal';
import { createInitialWpAEngineeringState } from '../parametric-proposal-engine';
import { resolveArtifactDiagnostics } from '../spatial-diagnostics';
import { buildUnifiedAssemblyGraph } from '../unified-assembly-graph';
import type { WpAEngineeringState } from '../contracts/wp-a-shared-contracts';

function buildFixture(category: 'bodice' | 'skirt') {
  const spec = INITIAL_CONCEPTS.find(c => c.garmentCategory === category)!;
  const measurements = STANDARD_SIZING_SYSTEM.sizes.M;
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    projectId: `test-wpb2-${category}`,
    tenantId: 'tenant-test',
    designSpec: spec,
    measurements,
    activeSize: 'M',
    bomControls: { ...DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS },
    governance: {
      bodiceDartStyle: 'waist',
      sleeveEaseStrategy: 'classic',
      strictUncertaintyGate: true,
      requireApprovedGovernance: false,
      measurementProvenance: 'standard-chart',
      measurementApprovalState: 'unverified'
    }
  });
  const artifact = adaptC0LegacyBundleToRenderArtifact({
    workspaceBundle: bundle,
    specificationRevisionId: `${spec.id}:v${spec.version}`,
    measurementRevisionId: 'meas-M'
  });
  const board = createInitialBoardSnapshot(artifact);
  const diagnostics = resolveArtifactDiagnostics(artifact);
  return { spec, measurements, bundle, artifact, board, diagnostics };
}

test('WP-B2: Bodice unified assembly preserves M04.3 uncertainty intervals verbatim and distinguishes numeric methods', () => {
  const { bundle, artifact, board, diagnostics } = buildFixture('bodice');
  assert.ok(bundle.assemblyResult, 'Bodice bundle must include M04.3 BodiceSleeveAssemblyResult');

  const assemblyBefore = JSON.stringify(bundle.assemblyResult);

  const report = buildUnifiedAssemblyGraph({
    garmentCategory: 'bodice',
    sourceArtifact: artifact,
    assemblyResult: bundle.assemblyResult,
    boardState: board,
    resolvedDiagnostics: diagnostics
  });

  assert.equal(report.supported, true);
  assert.equal(report.category, 'bodice');
  assert.equal(report.isCertified, false);
  assert.equal(report.isProductionReady, false);
  assert.equal(report.externalCadInteroperabilityVerified, false);
  assert.equal(report.cutOffsetSynthesizedInTs, false);

  // M04.3 preserved intervals
  assert.equal(report.m043PreservedSummary.present, true);
  assert.equal(report.m043PreservedSummary.strictUncertaintyGateActive, true);
  assert.equal(
    report.m043PreservedSummary.strictUncertaintyThresholdCm,
    bundle.assemblyResult.uncertaintyGate.maxAllowedSingleSeamUncertaintyCm
  );
  assert.ok(report.m043PreservedSummary.frontEaseInterval);
  assert.ok(report.m043PreservedSummary.backEaseInterval);
  assert.ok(report.m043PreservedSummary.totalEaseInterval);

  const frontNode = report.seamNodes.find(n => n.nodeId === 'm043::front-armhole-cap');
  const backNode = report.seamNodes.find(n => n.nodeId === 'm043::back-armhole-cap');
  assert.ok(frontNode && backNode, 'Expected M04.3 front and back nodes');
  assert.equal(frontNode.baselineMethod, 'm043-interval-bounded-arc');
  assert.ok(frontNode.m043Interval, 'Interval bounds must never be collapsed to bare scalars');
  assert.ok(frontNode.m043Interval.easeUncertaintyCm >= 0);
  assert.equal(frontNode.m043Interval.strictGateThresholdCm, 0.05);
  assert.ok(frontNode.focusPointBoardCm !== null);

  // Source assemblyResult must never be mutated
  assert.equal(JSON.stringify(bundle.assemblyResult), assemblyBefore);
});

test('WP-B2: WP-A1 seam correspondence pairs and sew-contour edits produce distinct proposal deltas without re-anchoring original diagnostics', () => {
  const { bundle, artifact, board, diagnostics } = buildFixture('bodice');
  const frontPiece = artifact.pieces[0];
  const backPiece = artifact.pieces[1];

  const baseProposal = createProposalStateFromArtifact(artifact);
  const verts = getEditableSewVerticesForPiece(frontPiece.pieceId, frontPiece.sewSegments);
  const moved = moveContourVertex(
    baseProposal,
    artifact,
    frontPiece.pieceId,
    verts[0].entityRef,
    { x: verts[0].localPointCm.x + 1.2, y: verts[0].localPointCm.y + 0.5 }
  );
  assert.equal(moved.ok, true);
  if (!moved.ok) return;

  const baseWpA = createInitialWpAEngineeringState(artifact);
  const wpAWithPair: WpAEngineeringState = {
    ...baseWpA,
    seamCorrespondences: {
      'pair-side-1': {
        id: 'pair-side-1',
        label: 'Front ↔ Back Side Seam Proposal',
        sideA: {
          pieceId: frontPiece.pieceId,
          segmentIds: [frontPiece.sewSegments[0].id],
          direction: 1
        },
        sideB: {
          pieceId: backPiece.pieceId,
          segmentIds: [backPiece.sewSegments[0].id],
          direction: 1
        },
        targetEaseCm: 0,
        origin: 'user-proposal',
        matchedNotchPairs: []
      }
    }
  };

  const report = buildUnifiedAssemblyGraph({
    garmentCategory: 'bodice',
    sourceArtifact: artifact,
    assemblyResult: bundle.assemblyResult,
    proposalState: moved.state,
    wpAState: wpAWithPair,
    boardState: board,
    resolvedDiagnostics: diagnostics
  });

  const wpA1Node = report.seamNodes.find(n => n.nodeId === 'wpa1::pair-side-1');
  assert.ok(wpA1Node, 'Expected WP-A1 seam correspondence node');
  assert.equal(wpA1Node.source, 'wp-a1-seam-pair');
  assert.equal(wpA1Node.baselineMethod, 'wp-a1-cubic-arc-estimate');
  assert.equal(wpA1Node.proposalMethod, 'wp-a1-cubic-arc-estimate');
  assert.ok(wpA1Node.baselineLengthACm !== null && wpA1Node.proposalLengthACm !== null);
  assert.notEqual(wpA1Node.baselineLengthACm, wpA1Node.proposalLengthACm);
  assert.ok(wpA1Node.proposalImpactDeltaCm !== null && Math.abs(wpA1Node.proposalImpactDeltaCm) > 0.01);

  // Original spatial diagnostic count stays strictly anchored to original artifact (D3)
  assert.equal(report.originalDiagnosticsAnchoredCount, diagnostics.summary.total);
});

test('WP-B2: Stale WP-A1 seam correspondence references fail closed cleanly', () => {
  const { bundle, artifact, board } = buildFixture('bodice');
  const baseWpA = createInitialWpAEngineeringState(artifact);
  const staleWpA: WpAEngineeringState = {
    ...baseWpA,
    seamCorrespondences: {
      'pair-stale': {
        id: 'pair-stale',
        label: 'Broken Lineage Pair',
        sideA: {
          pieceId: artifact.pieces[0].pieceId,
          segmentIds: ['nonexistent-seg-999'],
          direction: 1
        },
        sideB: {
          pieceId: artifact.pieces[1].pieceId,
          segmentIds: [artifact.pieces[1].sewSegments[0].id],
          direction: 1
        },
        targetEaseCm: 0,
        origin: 'user-proposal',
        matchedNotchPairs: []
      }
    }
  };

  const report = buildUnifiedAssemblyGraph({
    garmentCategory: 'bodice',
    sourceArtifact: artifact,
    assemblyResult: bundle.assemblyResult,
    wpAState: staleWpA,
    boardState: board
  });

  const staleNode = report.seamNodes.find(n => n.nodeId === 'wpa1::pair-stale');
  assert.ok(staleNode);
  assert.equal(staleNode.status, 'unresolved-or-stale');
  assert.equal(staleNode.proposalDeltaCm, null);
  assert.ok(report.unresolvedOrStaleCount >= 1);
});

test('WP-B2: Skirt assembly graph resolves side-seam relationships cleanly without M04.3 bodice-sleeve data', () => {
  const { bundle, artifact, board, diagnostics } = buildFixture('skirt');
  const report = buildUnifiedAssemblyGraph({
    garmentCategory: 'skirt',
    sourceArtifact: artifact,
    assemblyResult: bundle.assemblyResult,
    boardState: board,
    resolvedDiagnostics: diagnostics
  });

  assert.equal(report.supported, true);
  assert.equal(report.category, 'skirt');
  assert.equal(report.m043PreservedSummary.present, false);
  assert.ok(report.seamNodes.length >= 1, 'Expected at least one paired skirt side-seam node');
  const sideNode = report.seamNodes.find(n => n.label.toLowerCase().includes('side'));
  assert.ok(sideNode, 'Expected skirt side seam node');
  assert.ok(sideNode.baselineLengthACm !== null && sideNode.baselineLengthACm > 0);
  assert.ok(sideNode.baselineLengthBCm !== null && sideNode.baselineLengthBCm > 0);
  assert.ok(sideNode.focusPointBoardCm !== null);
});

test('WP-B2: Unsupported categories (trouser/dress) fail closed with empty graph', () => {
  const report = buildUnifiedAssemblyGraph({
    garmentCategory: 'trouser',
    sourceArtifact: null
  });
  assert.equal(report.supported, false);
  assert.equal(report.seamNodes.length, 0);
  assert.equal(report.isProductionReady, false);
});
