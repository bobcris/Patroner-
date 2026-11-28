/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
import { createInitialWpAEngineeringState } from '../parametric-proposal-engine';
import { buildManufacturingPreflightReport } from '../manufacturing-preflight';
import { WP_A_AUTHORITY_TIER, type WpAEngineeringState } from '../contracts/wp-a-shared-contracts';

function buildBodiceFixture() {
  const spec = INITIAL_CONCEPTS.find(c => c.garmentCategory === 'bodice')!;
  const measurements = STANDARD_SIZING_SYSTEM.sizes.M;
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    projectId: 'test-wpb3',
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
  return { spec, measurements, bundle, artifact };
}

test('WP-B3: Baseline pre-flight compares M05 metadata without mutating canonical DXF, BOM, or production sheets', () => {
  const { bundle, artifact } = buildBodiceFixture();

  const dxfBefore = JSON.stringify(bundle.m05Package?.dxfExport);
  const bomBefore = JSON.stringify(bundle.m05Package?.bom);
  const sheetsBefore = JSON.stringify(bundle.m05Package?.sheetSet);

  const report = buildManufacturingPreflightReport({
    workspaceBundle: bundle,
    sourceArtifact: artifact
  });

  assert.equal(report.cutOffsetSynthesizedInTs, false);
  assert.equal(report.canonicalDxfUntouched, true);
  assert.equal(report.canonicalBomUntouched, true);
  assert.equal(report.canonicalProductionSheetsUntouched, true);
  assert.equal(report.isCertified, false);
  assert.equal(report.isProductionReady, false);
  assert.equal(report.externalCadInteroperabilityVerified, false);
  assert.equal(report.submissionStatus, 'READ_ONLY_LOCAL_PROPOSAL_NOT_SUBMITTED');
  assert.equal(report.hasAnyProposalChanges, false);
  assert.equal(report.staleCutPieceCount, 0);
  assert.equal(report.pieceDiffs.length, artifact.pieces.length);
  assert.ok(report.notCalculatedDisclosures.length >= 3);

  // Byte-for-byte immutability check on M05 canonical outputs
  assert.equal(JSON.stringify(bundle.m05Package?.dxfExport), dxfBefore);
  assert.equal(JSON.stringify(bundle.m05Package?.bom), bomBefore);
  assert.equal(JSON.stringify(bundle.m05Package?.sheetSet), sheetsBefore);
});

test('WP-B3: WP-A4 declarative SA rules, notches, drills, internal lines, annotations, and sew-contour staleness are accurately compared', () => {
  const { bundle, artifact } = buildBodiceFixture();
  const dxfBefore = JSON.stringify(bundle.m05Package?.dxfExport);
  const frontPiece = artifact.pieces[0];

  // Apply a sew-contour vertex move so cutContourPotentiallyStale becomes true
  const baseProp = createProposalStateFromArtifact(artifact);
  const verts = getEditableSewVerticesForPiece(frontPiece.pieceId, frontPiece.sewSegments);
  const moved = moveContourVertex(
    baseProp,
    artifact,
    frontPiece.pieceId,
    verts[0].entityRef,
    { x: verts[0].localPointCm.x + 1.0, y: verts[0].localPointCm.y }
  );
  assert.equal(moved.ok, true);
  if (!moved.ok) return;

  const baseWpA = createInitialWpAEngineeringState(artifact);
  const seg0 = frontPiece.sewSegments[0];
  const wpA: WpAEngineeringState = {
    ...baseWpA,
    constructions: {
      'int-1': {
        id: 'int-1',
        pieceId: frontPiece.pieceId,
        kind: 'internal-line',
        role: 'stitch-guide',
        label: 'Topstitch Guide',
        visible: true,
        locked: false,
        layerId: 'internal-lines',
        isCuttingGeometry: false,
        segments: [
          {
            id: 'int-seg-1',
            kind: 'line',
            role: 'stitching',
            p0: { x: 2, y: 2 },
            p3: { x: 8, y: 2 }
          }
        ]
      }
    },
    pieceEngineering: {
      ...baseWpA.pieceEngineering,
      [frontPiece.pieceId]: {
        pieceId: frontPiece.pieceId,
        proposedNotches: [
          {
            id: 'n-prop-1',
            pieceId: frontPiece.pieceId,
            segmentId: seg0.id,
            baseSegmentIds: [seg0.id],
            position: { x: seg0.p0.x, y: seg0.p0.y },
            normalVector: { x: 0, y: 1 },
            notchType: 'single',
            label: 'Match Notch',
            targetArcLengthCm: 4.5,
            parameterT: 0.5,
            reconciliationStatus: 'resolved',
            origin: 'proposal-authored'
          }
        ],
        proposedDrillHoles: [
          {
            id: 'd-prop-1',
            pieceId: frontPiece.pieceId,
            position: { x: 10, y: 12 },
            radiusCm: 0.2,
            label: 'Dart Apex',
            reconciliationStatus: 'resolved',
            origin: 'proposal-authored'
          }
        ],
        proposedDarts: [],
        dartConservation: null,
        allowanceRules: {
          pieceId: frontPiece.pieceId,
          defaultAllowanceCm: 2.0,
          segmentRuleOverrides: {
            [seg0.id]: {
              segmentId: seg0.id,
              baseSegmentIds: [seg0.id],
              edgeRole: 'hem',
              distanceCm: 3.5,
              directionSign: 1,
              joinStyle: 'miter',
              miterLimit: 2.0,
              isFoldEdge: false,
              cutGeometryRegeneratedInClient: false
            }
          },
          vertexCornerOverrides: {
            v0: {
              pieceId: frontPiece.pieceId,
              vertexRef: 'v0',
              joinStyle: 'bevel',
              miterLimit: 2.0
            }
          },
          cutQuantityNote: 'Cut 1 Pair Self',
          onFoldDeclared: false,
          fabricNote: 'Medium weight wool twill',
          interfacingNote: 'Fusible tricot at facing',
          productionNotes: 'Press seams open'
        },
        allowanceEvaluation: {
          authorityTier: WP_A_AUTHORITY_TIER,
          isCertified: false,
          isProductionReady: false,
          externalCadInteroperabilityVerified: false,
          pieceId: frontPiece.pieceId,
          defaultAllowanceCm: 2.0,
          resolvedRulesBySegmentId: {},
          cornerOverridesByVertexRef: {},
          conflicts: [],
          hasStaleReferences: false,
          cutGeometryRegeneratedInClient: false,
          sourceCutSegmentsPreservedUnchanged: true
        }
      }
    }
  };

  const report = buildManufacturingPreflightReport({
    workspaceBundle: bundle,
    sourceArtifact: artifact,
    proposalState: moved.state,
    wpAState: wpA
  });

  assert.equal(report.hasAnyProposalChanges, true);
  assert.equal(report.staleCutPieceCount, 1);

  const frontDiff = report.pieceDiffs.find(d => d.pieceId === frontPiece.pieceId)!;
  assert.equal(frontDiff.sewContourEdited, true);
  assert.equal(frontDiff.cutContourPotentiallyStale, true);
  assert.equal(frontDiff.proposedDefaultAllowanceCm, 2.0);
  assert.equal(frontDiff.proposedAllowanceComparisons.length, 1);
  assert.equal(frontDiff.proposedAllowanceComparisons[0].proposedAllowanceCm, 3.5);
  assert.equal(frontDiff.proposedAllowanceComparisons[0].cornerJoinStyle, 'miter');
  assert.equal(frontDiff.cornerOverrideCount, 1);
  assert.equal(frontDiff.proposedNotchCount, 1);
  assert.equal(frontDiff.proposedDrillCount, 1);
  assert.equal(frontDiff.internalLineCount, 1);
  assert.equal(frontDiff.proposedAnnotationSummary.cutQuantityNote, 'Cut 1 Pair Self');
  assert.equal(frontDiff.proposedAnnotationSummary.fabricNote, 'Medium weight wool twill');
  assert.ok(frontDiff.unresolvedNotes.some(n => /potentially stale/i.test(n)));

  // Export gate blockers preserved honestly (unverified standard-chart measurements block export)
  assert.equal(report.exportGatePermitted, bundle.exportValidation.isExportPermitted);
  if (!report.exportGatePermitted) {
    assert.ok(report.exportGateRejectionCode);
    assert.ok(report.exportGateBlockingReasons.length > 0);
  }

  // Canonical DXF strictly untouched
  assert.equal(JSON.stringify(bundle.m05Package?.dxfExport), dxfBefore);
});

test('WP-B3: Static structural guarantee — manufacturing-preflight.ts contains zero offset-synthesis calls', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/features/pattern-workspace/manufacturing-preflight.ts'),
    'utf-8'
  );
  assert.equal(/offsetContour|generateCuttingContour|computeOffsetPolyline|synthesizeCut/.test(src), false);
});
