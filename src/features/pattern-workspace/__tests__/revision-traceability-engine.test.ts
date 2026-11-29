/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DesignSpecification } from '../../../types';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
  DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
} from '../../../engine/production/production-workspace-bundle';
import { UNIFIED_PRESET_FABRICS } from '../../../domain/design/fabric-catalog-bridge';
import { adaptC0LegacyBundleToRenderArtifact } from '../contracts/c0-legacy-adapter';
import {
  createEmptyProposalHistory,
  moveContourVertex
} from '../geometry-edit-proposal';
import {
  captureWorkspaceSourceContext,
  evaluateWorkspaceRevisionDrift
} from '../cross-env-drift-reconciler';
import {
  buildDesignToProductionTraceabilityReport,
  compareRevisionSnapshots,
  queryBackwardLineage,
  queryForwardImpact
} from '../revision-traceability-engine';

function makeBodiceSpec(version = 1, fabricIdx = 0): DesignSpecification {
  return {
    id: 'spec-c3-bodice',
    name: 'Atelier Bodice',
    prompt: 'Structured bodice block',
    garmentCategory: 'bodice',
    silhouette: 'tailored',
    fabric: UNIFIED_PRESET_FABRICS[fabricIdx],
    color: { name: 'Ivory', hex: '#f4f1ea' },
    easeProfile: 'classic',
    lengthCm: 60,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [],
    designNotes: ['Traceability test'],
    isApproved: false,
    version,
    specificationRevisionId: `spec-c3-bodice-v${version}`
  };
}

describe('WP-C3 — Design-to-Production Traceability & Revision Comparison Engine', () => {
  it('constructs a complete deterministic DAG from Creative Studio through M05 BOM and sewing operations', () => {
    const spec = makeBodiceSpec();
    const meas = STANDARD_SIZING_SYSTEM.sizes.M;
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: spec,
      measurements: meas,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const artifact = adaptC0LegacyBundleToRenderArtifact({
      workspaceBundle: bundle,
      specificationRevisionId: spec.specificationRevisionId!,
      measurementRevisionId: 'meas-M'
    });

    const report = buildDesignToProductionTraceabilityReport({
      currentSpec: spec,
      measurements: meas,
      activeSize: 'M',
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      studioConcept: {
        title: 'Studio Bodice Concept',
        creativeBrief: 'Minimal tailored bodice',
        garmentCategory: 'bodice',
        silhouette: 'tailored',
        fabricId: 'wool-crepe',
        colorName: 'Ivory',
        colorHex: '#f4f1ea',
        easeProfile: 'classic',
        lengthCm: 60,
        moodKeywords: ['minimal'],
        constructionNotes: [],
        constructionFeatures: []
      },
      studioAssets: [
        {
          assetId: 'asset-01',
          name: 'drape-ref.png',
          mimeType: 'image/png',
          sizeBytes: 12000,
          naturalWidth: 800,
          naturalHeight: 1000,
          localContentHash: 'studio-local-1',
          storageState: 'indexeddb-persisted',
          createdAt: '2026-11-28T00:00:00Z'
        }
      ]
    });

    assert.equal(report.isProductionReady, false);
    assert.equal(report.isCertified, false);
    assert.equal(report.cutOffsetSynthesizedInTs, false);
    assert.equal(report.externalCadInteroperabilityVerified, false);
    assert.equal(report.sourceRecordsUntouched, true);
    assert.equal(report.payloadV2AndV3Untouched, true);

    const kinds = new Set(report.nodes.map(n => n.kind));
    assert.ok(kinds.has('studio-concept'));
    assert.ok(kinds.has('source-asset'));
    assert.ok(kinds.has('spec-revision'));
    assert.ok(kinds.has('measurement-revision'));
    assert.ok(kinds.has('pattern-piece'));
    assert.ok(kinds.has('m05-production-sheet'));
    assert.ok(kinds.has('m05-bom-item'));
    assert.ok(kinds.has('m05-sewing-operation'));

    // Forward impact from studio concept reaches spec, pieces, and M05 sheets/BOM/sewing ops
    const forward = queryForwardImpact(report, 'studio:concept');
    assert.ok(forward.includes(`spec:${spec.specificationRevisionId}`));
    assert.ok(forward.some(id => id.startsWith('piece:')));
    assert.ok(forward.some(id => id.startsWith('m05-sheet:')));
    assert.ok(forward.some(id => id.startsWith('m05-bom:')));

    // Backward lineage from an M05 sheet traces back to pattern piece, spec, measurements, and studio concept
    const firstSheet = report.nodes.find(n => n.kind === 'm05-production-sheet');
    assert.ok(firstSheet);
    const backward = queryBackwardLineage(report, firstSheet!.nodeId);
    assert.ok(backward.some(id => id.startsWith('piece:')));
    assert.ok(backward.includes(`spec:${spec.specificationRevisionId}`));
    assert.ok(backward.some(id => id.startsWith('meas:')));
    assert.ok(backward.includes('studio:concept'));
    assert.ok(backward.includes('asset:asset-01'));
  });

  it('attributes staleness root causes when sew-contour proposals diverge from baseline or drift occurs', () => {
    const specV1 = makeBodiceSpec(1, 0);
    const specV2 = makeBodiceSpec(2, 5); // switched to ponte-roma
    const measM = STANDARD_SIZING_SYSTEM.sizes.M;
    const measL = STANDARD_SIZING_SYSTEM.sizes.L;

    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: specV1,
      measurements: measM,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const artifact = adaptC0LegacyBundleToRenderArtifact({
      workspaceBundle: bundle,
      specificationRevisionId: specV1.specificationRevisionId!,
      measurementRevisionId: 'meas-M'
    });

    const baseProp = createEmptyProposalHistory(artifact).present;
    const firstPiece = artifact.pieces[0];
    const firstSeg = firstPiece.sewSegments[0];
    const moved = moveContourVertex(
      baseProp,
      artifact,
      firstPiece.pieceId,
      `${firstPiece.pieceId}::sew::${firstSeg.id}::p0`,
      { x: firstSeg.p0.x + 1.2, y: firstSeg.p0.y }
    );
    assert.equal(moved.ok, true);
    if (!moved.ok) return;

    const originCtx = captureWorkspaceSourceContext({
      currentSpec: specV1,
      measurements: measM,
      activeSizeLabel: 'M',
      bodiceDartStyle: 'waist',
      sleeveEaseStrategy: 'classic',
      sourceArtifact: artifact
    });
    const currentCtx = captureWorkspaceSourceContext({
      currentSpec: specV2,
      measurements: measL,
      activeSizeLabel: 'L',
      bodiceDartStyle: 'waist',
      sleeveEaseStrategy: 'classic',
      sourceArtifact: artifact
    });
    const driftReport = evaluateWorkspaceRevisionDrift({
      originContext: originCtx,
      currentContext: currentCtx,
      proposalState: moved.state,
      wpAState: null,
      currentArtifact: artifact
    });

    const report = buildDesignToProductionTraceabilityReport({
      currentSpec: specV2,
      measurements: measL,
      activeSize: 'L',
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      proposalState: moved.state,
      driftReport
    });

    assert.ok(report.staleNodeCount >= 1);
    assert.ok(report.stalenessAttributions.length >= 2);
    assert.ok(
      report.stalenessAttributions.some(a => a.artifactNodeId === `piece:${firstPiece.pieceId}`)
    );
    assert.ok(
      report.stalenessAttributions.some(a => a.artifactLabel.includes('WP-B5 Drift'))
    );
    // Default revision diff detects fabricId & activeSizeLabel changes
    assert.ok(report.defaultComparison.changedCount >= 2);
    const fabricDiff = report.defaultComparison.fieldChanges.find(f => f.fieldKey === 'fabricId');
    assert.equal(fabricDiff?.availability, 'changed');
    assert.equal(fabricDiff?.baselineValue, 'wool-crepe');
    assert.equal(fabricDiff?.targetValue, 'ponte-roma');
  });

  it('explicitly labels missing historical snapshots as missing-source-evidence without fabricating values', () => {
    const diff = compareRevisionSnapshots(
      {
        snapshot: {
          snapshotId: 'missing-hist',
          label: 'Unavailable Prior Revision',
          kind: 'committed-baseline',
          revisionRef: 'unavailable',
          garmentCategory: 'bodice',
          available: false
        },
        values: {
          garmentCategory: 'bodice'
          // all other fields intentionally absent
        }
      },
      {
        snapshot: {
          snapshotId: 'current',
          label: 'Current',
          kind: 'current-working',
          revisionRef: 'v2',
          garmentCategory: 'bodice',
          available: true
        },
        values: {
          garmentCategory: 'bodice',
          silhouette: 'tailored',
          fabricId: 'wool-crepe',
          easeProfile: 'classic',
          lengthCm: '60 cm',
          activeSizeLabel: 'M',
          bodiceDartStyle: 'waist',
          sleeveEaseStrategy: 'classic',
          proposalEditCount: '0'
        }
      },
      ['piece:p1', 'm05-bom:b1']
    );

    assert.equal(diff.unchangedCount, 1);
    assert.equal(diff.changedCount, 0);
    assert.equal(diff.missingEvidenceCount, 8);
    const sil = diff.fieldChanges.find(f => f.fieldKey === 'silhouette');
    assert.equal(sil?.availability, 'missing-source-evidence');
    assert.equal(sil?.baselineValue, null);
    assert.equal(sil?.targetValue, 'tailored');
  });

  it('never mutates canonical workspaceBundle or M05 fingerprints during traceability construction', () => {
    const spec = makeBodiceSpec();
    const meas = STANDARD_SIZING_SYSTEM.sizes.M;
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: spec,
      measurements: meas,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const beforeM05Hash = bundle.m05Package?.canonicalContentDigest;

    buildDesignToProductionTraceabilityReport({
      currentSpec: spec,
      measurements: meas,
      activeSize: 'M',
      workspaceBundle: bundle,
      sourceArtifact: null
    });

    assert.equal(bundle.m05Package?.canonicalContentDigest, beforeM05Hash);
  });
});
