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
  createProposalStateFromArtifact,
  getEditableSewVerticesForPiece,
  moveContourVertex
} from '../geometry-edit-proposal';
import {
  analyzeGradedNest,
  GRADE_NEST_ANCHOR_OPTIONS,
  resolveStackAnchorLocalCm
} from '../grading-nest-analysis';
import type { GradeNestStackAnchor } from '../contracts/wp-b-shared-contracts';

function buildBodiceFixture() {
  const bodiceSpec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'bodice')!;
  const measurements = STANDARD_SIZING_SYSTEM.sizes.M;
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    projectId: 'test-wpb1',
    tenantId: 'tenant-test',
    designSpec: bodiceSpec,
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
    specificationRevisionId: `${bodiceSpec.id}:v${bodiceSpec.version}`,
    measurementRevisionId: 'meas-M'
  });
  return { bodiceSpec, measurements, bundle, artifact };
}

test('WP-B1: Bodice graded nest analyzes XS-XXL across all five stack anchors deterministically', () => {
  const { bundle, artifact } = buildBodiceFixture();
  assert.ok(bundle.gradedPatternSet, 'Bodice bundle must include authorized GradedPatternSet');

  const anchors: GradeNestStackAnchor[] = [
    'centroid',
    'center-axis-waist',
    'shoulder-neck-point',
    'armhole-pitch',
    'bounding-box-origin'
  ];
  assert.equal(GRADE_NEST_ANCHOR_OPTIONS.length, 5);

  for (const anchor of anchors) {
    const r1 = analyzeGradedNest({
      garmentCategory: 'bodice',
      gradedPatternSet: bundle.gradedPatternSet,
      stackAnchor: anchor,
      sourceArtifact: artifact
    });
    const r2 = analyzeGradedNest({
      garmentCategory: 'bodice',
      gradedPatternSet: bundle.gradedPatternSet,
      stackAnchor: anchor,
      sourceArtifact: artifact
    });

    assert.equal(r1.supported, true);
    if (!r1.supported || !r2.supported) continue;

    assert.equal(r1.category, 'bodice');
    assert.equal(r1.p13Authorized, false);
    assert.equal(r1.isCertified, false);
    assert.equal(r1.isProductionReady, false);
    assert.equal(r1.externalCadInteroperabilityVerified, false);
    assert.equal(r1.cutOffsetSynthesizedInTs, false);
    assert.equal(r1.submissionStatus, 'READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED');
    assert.deepEqual(r1.availableSizes, ['XS', 'S', 'M', 'L', 'XL', 'XXL']);
    assert.deepEqual(r1.visibleSizes, ['XS', 'S', 'M', 'L', 'XL', 'XXL']);
    assert.equal(r1.stackAnchor, anchor);
    assert.equal(r1.sizeMetrics.length, 6);
    assert.ok(r1.cardinalVectors.length > 0, `Expected cardinal vectors for anchor ${anchor}`);
    assert.deepEqual(r1, r2, `Expected deterministic repeated output for anchor ${anchor}`);

    // Verify all cardinal vectors satisfy Euclidean magnitude identity and finiteness
    for (const v of r1.cardinalVectors) {
      assert.ok(Number.isFinite(v.dxCm) && Number.isFinite(v.dyCm) && Number.isFinite(v.magnitudeCm));
      const expectedMag = Math.hypot(v.dxCm, v.dyCm);
      assert.ok(Math.abs(v.magnitudeCm - expectedMag) < 1e-3, `Vector magnitude mismatch on ${v.vectorId}`);
      assert.equal(v.fromSize, r1.baseSize);
    }

    // Verify per-size armhole & ease metrics exist
    for (const m of r1.sizeMetrics) {
      assert.ok(m.bustCm > 0 && m.waistCm > 0 && m.hipCm > 0);
      assert.ok(m.bodiceArmholeTotalCm !== null && m.bodiceArmholeTotalCm > 0);
      assert.ok(m.sleeveCapTotalCm !== null && m.sleeveCapTotalCm > 0);
      assert.ok(m.capEaseCm !== null);
      assert.ok(m.totalPieceAreaCm2 > 0);
    }
  }
});

test('WP-B1: Independent size visibility toggles filter visibleSizes and target vector comparison cleanly', () => {
  const { bundle } = buildBodiceFixture();
  const report = analyzeGradedNest({
    garmentCategory: 'bodice',
    gradedPatternSet: bundle.gradedPatternSet,
    enabledSizes: { XS: false, S: true, M: true, L: false, XL: false, XXL: false },
    stackAnchor: 'center-axis-waist'
  });

  assert.equal(report.supported, true);
  if (!report.supported) return;
  assert.deepEqual(report.visibleSizes, ['S', 'M']);
  assert.ok(report.cardinalVectors.every(v => v.fromSize === 'M' && v.toSize === 'S'));

  // Explicit compareToSize override works even when toggling
  const reportXl = analyzeGradedNest({
    garmentCategory: 'bodice',
    gradedPatternSet: bundle.gradedPatternSet,
    enabledSizes: { XS: true, S: true, M: true, L: true, XL: true, XXL: true },
    compareToSize: 'XL',
    stackAnchor: 'shoulder-neck-point'
  });
  assert.equal(reportXl.supported, true);
  if (!reportXl.supported) return;
  assert.ok(reportXl.cardinalVectors.every(v => v.fromSize === 'M' && v.toSize === 'XL'));
});

test('WP-B1: Unsupported categories (skirt, trouser, dress) fail closed and never enable P1-3', () => {
  const { bundle } = buildBodiceFixture();

  for (const cat of ['skirt', 'trouser', 'dress'] as const) {
    const report = analyzeGradedNest({
      garmentCategory: cat,
      // Even if a caller mistakenly passes a gradedPatternSet, runtime guard MUST reject non-bodice
      gradedPatternSet: bundle.gradedPatternSet,
      stackAnchor: 'centroid'
    });
    assert.equal(report.supported, false);
    assert.equal(report.p13Authorized, false);
    assert.equal(report.category, cat);
    assert.equal(report.sizeMetrics.length, 0);
    assert.equal(report.cardinalVectors.length, 0);
    assert.equal(report.isProductionReady, false);
    if (!report.supported) {
      assert.ok(report.unsupportedReason.length > 0);
      if (cat === 'skirt') {
        assert.match(report.unsupportedReason, /P1-3/i);
        assert.match(report.unsupportedReason, /NOT AUTHORIZED/i);
      }
    }
  }
});

test('WP-B1: Base-M WP-A sew-contour proposal triggers explicit divergence disclosure without mutating graded source', () => {
  const { bundle, artifact } = buildBodiceFixture();
  const gradedBefore = JSON.stringify(bundle.gradedPatternSet);

  const initialProposal = createProposalStateFromArtifact(artifact);
  const frontPiece = artifact.pieces[0];
  const verts = getEditableSewVerticesForPiece(frontPiece.pieceId, frontPiece.sewSegments);
  assert.ok(verts.length > 0);

  const moved = moveContourVertex(
    initialProposal,
    artifact,
    frontPiece.pieceId,
    verts[0].entityRef,
    { x: verts[0].localPointCm.x + 1.5, y: verts[0].localPointCm.y - 0.8 }
  );
  assert.equal(moved.ok, true);
  if (!moved.ok) return;

  const report = analyzeGradedNest({
    garmentCategory: 'bodice',
    gradedPatternSet: bundle.gradedPatternSet,
    sourceArtifact: artifact,
    proposalState: moved.state,
    stackAnchor: 'armhole-pitch'
  });

  assert.equal(report.supported, true);
  assert.equal(report.baseProposalDivergence.hasDivergence, true);
  assert.deepEqual(report.baseProposalDivergence.editedPieceIds, [frontPiece.pieceId]);
  assert.deepEqual(report.baseProposalDivergence.editedPieceCodes, [frontPiece.pieceCode]);
  assert.ok(Number.isFinite(report.baseProposalDivergence.perimeterDeltaByPieceCode[frontPiece.pieceCode]));
  assert.match(report.baseProposalDivergence.disclosureMessage, /NOT silently propagated/i);

  // Source GradedPatternSet must remain byte-identical (strict immutability)
  assert.equal(JSON.stringify(bundle.gradedPatternSet), gradedBefore);
});

test('WP-B1: resolveStackAnchorLocalCm returns distinct finite anchors across modes', () => {
  const { bundle } = buildBodiceFixture();
  const frontPiece = bundle.gradedPatternSet!.sizeResults.M.bodicePieces[0];
  const originPt = resolveStackAnchorLocalCm(frontPiece, 'bodice-front', 'bounding-box-origin');
  const centroidPt = resolveStackAnchorLocalCm(frontPiece, 'bodice-front', 'centroid');
  const waistPt = resolveStackAnchorLocalCm(frontPiece, 'bodice-front', 'center-axis-waist');
  const neckPt = resolveStackAnchorLocalCm(frontPiece, 'bodice-front', 'shoulder-neck-point');
  const pitchPt = resolveStackAnchorLocalCm(frontPiece, 'bodice-front', 'armhole-pitch');

  for (const pt of [originPt, centroidPt, waistPt, neckPt, pitchPt]) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
  }
  assert.notDeepEqual(originPt, centroidPt);
  assert.notDeepEqual(waistPt, neckPt);
  assert.notDeepEqual(neckPt, pitchPt);
});
