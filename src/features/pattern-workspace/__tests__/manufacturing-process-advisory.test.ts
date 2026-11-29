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
  buildManufacturingProcessAdvisoryReport,
  VERIFIED_BOM_LOCKSTITCH_MULTIPLIER,
  VERIFIED_BOM_THREAD_WASTAGE_FACTOR
} from '../manufacturing-process-advisory';
import { WP_C_UNVERIFIED_SEW_CONTOUR_LABEL } from '../contracts/wp-c-shared-contracts';

function makeSpec(category: 'bodice' | 'skirt', fabricIdx = 0): DesignSpecification {
  return {
    id: `spec-c4-${category}`,
    name: `Atelier ${category}`,
    prompt: `Production test ${category}`,
    garmentCategory: category,
    silhouette: category === 'skirt' ? 'a-line' : 'tailored',
    fabric: UNIFIED_PRESET_FABRICS[fabricIdx],
    color: { name: 'Slate', hex: '#404854' },
    easeProfile: 'classic',
    lengthCm: category === 'skirt' ? 70 : 60,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [],
    designNotes: ['Manufacturing advisory test'],
    isApproved: false,
    version: 1,
    specificationRevisionId: `spec-c4-${category}-v1`
  };
}

describe('WP-C4 — Advisory Manufacturing Process & Workmanship Intelligence Engine', () => {
  it('organizes M05 operations into 4 stages and preserves zero cut-offset synthesis invariants', () => {
    const spec = makeSpec('bodice', 0);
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

    const report = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact
    });

    assert.equal(report.basis, 'advisory-proposal-projection');
    assert.equal(report.isProductionReady, false);
    assert.equal(report.isCertified, false);
    assert.equal(report.cutOffsetSynthesizedInTs, false);
    assert.equal(report.externalCadInteroperabilityVerified, false);
    assert.equal(report.canonicalProductionRecordsUntouched, true);
    assert.equal(report.canonicalDxfUntouched, true);
    assert.equal(report.canonicalBomUntouched, true);
    assert.equal(report.hasActiveProposalDeltas, false);

    // 4 stages in exact order
    assert.deepEqual(
      report.stages.map(s => s.stageId),
      ['prep-stay', 'sub-assembly', 'main-assembly', 'finishing']
    );
    const totalBaselineOps = report.stages.reduce(
      (sum, s) => sum + s.baselineOperations.length,
      0
    );
    assert.equal(
      totalBaselineOps,
      bundle.m05Package?.manufacturingDocs.sewingSequence.length ?? 0
    );

    // BOM advisory delta invariants & exact bom-engine.ts constants
    assert.equal(report.bomAdvisoryDelta.estimateLabel, WP_C_UNVERIFIED_SEW_CONTOUR_LABEL);
    assert.equal(report.bomAdvisoryDelta.cutOffsetSynthesizedInTs, false);
    assert.equal(report.bomAdvisoryDelta.cuttingContourAreaRecalculated, false);
    assert.equal(report.bomAdvisoryDelta.lockstitchMultiplierUsed, 2.8);
    assert.equal(report.bomAdvisoryDelta.threadWastageFactorUsed, 0.15);
    assert.equal(VERIFIED_BOM_LOCKSTITCH_MULTIPLIER, 2.8);
    assert.equal(VERIFIED_BOM_THREAD_WASTAGE_FACTOR, 0.15);
    assert.equal(report.bomAdvisoryDelta.sewPerimeterDeltaCm, 0);
    assert.equal(report.bomAdvisoryDelta.advisoryThreadDeltaMeters, 0);
    assert.ok(report.bomAdvisoryDelta.baselineTotalSewPerimeterCm > 0);
    assert.ok(report.bomAdvisoryDelta.baselineAdvisoryThreadMeters > 0);

    // Fabric workmanship advisory
    assert.equal(report.fabricWorkmanship.fabricId, 'wool-crepe');
    assert.equal(report.fabricWorkmanship.isLaboratoryCertified, false);
    assert.ok(report.fabricWorkmanship.needleRecommendation.length > 10);
    assert.ok(report.fabricWorkmanship.pressingTemperatureAdvisory.length > 10);
    assert.ok(report.fabricWorkmanship.preWashAdvisory.length > 10);

    // DEC-11 QC checkpoints projected read-only
    assert.equal(
      report.qcCheckpoints.length,
      bundle.m05Package?.manufacturingDocs.qualityCheckpoints.length ?? 0
    );
  });

  it('computes accurate sew-contour perimeter and advisory thread deltas when sew segments are edited without mutating canonical BOM', () => {
    const spec = makeSpec('skirt', 5); // ponte-roma
    const meas = STANDARD_SIZING_SYSTEM.sizes.M;
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: spec,
      measurements: meas,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const beforeBomThread = bundle.m05Package?.bom.totalThreadMetersForOrder;
    const beforeDxfContent = bundle.m05Package?.dxfExport?.artifact.dxfText;

    const artifact = adaptC0LegacyBundleToRenderArtifact({
      workspaceBundle: bundle,
      specificationRevisionId: spec.specificationRevisionId!,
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
      { x: firstSeg.p0.x + 4.0, y: firstSeg.p0.y + 3.0 }
    );
    assert.equal(moved.ok, true);
    if (!moved.ok) return;

    const report = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      proposalState: moved.state
    });

    assert.equal(report.hasActiveProposalDeltas, true);
    assert.equal(report.authorityTier, 'UNVERIFIED_VISUAL_PROPOSAL');
    assert.notEqual(report.bomAdvisoryDelta.sewPerimeterDeltaCm, 0);
    assert.notEqual(report.bomAdvisoryDelta.advisoryThreadDeltaMeters, 0);

    const editedEstimate = report.bomAdvisoryDelta.pieceEstimates.find(
      e => e.pieceId === firstPiece.pieceId
    );
    assert.ok(editedEstimate);
    assert.equal(editedEstimate!.status, 'computed');
    assert.equal(editedEstimate!.estimateLabel, WP_C_UNVERIFIED_SEW_CONTOUR_LABEL);
    assert.ok(
      editedEstimate!.sewPerimeterDeltaCm !== null &&
        Math.abs(editedEstimate!.sewPerimeterDeltaCm) > 0.05
    );

    // Verify exact formula parity with bom-engine.ts constants (2.8 * 1.15)
    const expectedBaseThread =
      ((editedEstimate!.baselineSewPerimeterCm! * editedEstimate!.unfoldedMultiplier) / 100) *
      2.8 *
      1.15;
    assert.ok(
      Math.abs(editedEstimate!.baselineThreadMetersPerGarment! - expectedBaseThread) < 0.002
    );

    // Finishing stage receives sew-contour perimeter shift delta
    assert.ok(report.operationDeltas.some(d => d.kind === 'sew-contour-perimeter-shift'));
    // Ponte-roma workmanship advice mentions ballpoint/stretch needle
    assert.equal(report.fabricWorkmanship.fabricId, 'ponte-roma');
    assert.equal(report.fabricWorkmanship.isLaboratoryCertified, false);
    assert.ok(/ballpoint|stretch/i.test(report.fabricWorkmanship.needleRecommendation));

    // Canonical BOM and DXF completely untouched
    assert.equal(bundle.m05Package?.bom.totalThreadMetersForOrder, beforeBomThread);
    assert.equal(bundle.m05Package?.dxfExport?.artifact.dxfText, beforeDxfContent);
  });
});
