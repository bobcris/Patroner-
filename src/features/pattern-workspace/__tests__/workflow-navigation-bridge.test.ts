/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveWorkflowNavigationPlan } from '../WorkspaceIntelligenceContext';
import {
  computeCubicToChordMaxDeviation,
  computeSegmentLengthCm,
  fitLeastSquaresMergedCubic,
  measureMergedSegmentDeviation
} from '../proposal/bezier-approximation-math';
import {
  checkStationaryCuspAndFoldback,
  detectContourSelfIntersection,
  evaluateProposalIntegrity
} from '../proposal/proposal-integrity-checks';
import {
  computeCubicToChordMaxDeviation as legacyComputeCubicDev,
  createEmptyProposalHistory,
  evaluateProposalIntegrity as legacyEvaluateIntegrity
} from '../geometry-edit-proposal';
import type { RenderCurveSegment } from '../contracts/pattern-render-artifact';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
  DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
} from '../../../engine/production/production-workspace-bundle';
import { UNIFIED_PRESET_FABRICS } from '../../../domain/design/fabric-catalog-bridge';
import { adaptC0LegacyBundleToRenderArtifact } from '../contracts/c0-legacy-adapter';

describe('WP-C5 — Workflow Navigation Bridge & Extracted Proposal Module Parity', () => {
  it('resolves explicit environment, simProdSubView, dockTab, cadViewMode, and entity IDs cleanly', () => {
    const planProd = resolveWorkflowNavigationPlan({
      targetId: 'nav-1',
      label: 'Open Production',
      simProdSubView: 'production-overview',
      pieceId: 'bf-01',
      pieceCode: 'BF'
    });
    assert.equal(planProd.environment, 'simulation-production');
    assert.equal(planProd.simProdSubView, 'production-overview');
    assert.equal(planProd.pieceId, 'bf-01');
    assert.equal(planProd.pieceCode, 'BF');
    assert.equal(planProd.dockTab, null);

    const planAtelier = resolveWorkflowNavigationPlan({
      targetId: 'nav-2',
      label: 'Inspect Armhole Seam',
      cadViewMode: 'assembly',
      pieceId: 'sl-01',
      seamId: 'seam-armhole',
      assemblyNodeId: 'node-armhole'
    });
    assert.equal(planAtelier.environment, 'pattern-atelier');
    assert.equal(planAtelier.cadViewMode, 'assembly');
    assert.equal(planAtelier.seamId, 'seam-armhole');
    assert.equal(planAtelier.assemblyNodeId, 'node-armhole');

    const planDock = resolveWorkflowNavigationPlan({
      targetId: 'nav-3',
      label: 'Open Sizing & Ease',
      dockTab: 'sizing-ease'
    });
    assert.equal(planDock.environment, null);
    assert.equal(planDock.dockTab, 'sizing-ease');

    const planStudio = resolveWorkflowNavigationPlan({
      targetId: 'nav-4',
      label: 'Back to Creative Studio',
      environment: 'creative-studio'
    });
    assert.equal(planStudio.environment, 'creative-studio');
    assert.equal(planStudio.simProdSubView, null);
  });

  it('preserves exact numerical parity between extracted bezier-approximation-math and geometry-edit-proposal', () => {
    const cubic: RenderCurveSegment = {
      id: 'seg-armhole',
      kind: 'cubic-bezier',
      role: 'stitching',
      p0: { x: 0, y: 0 },
      p1: { x: 3.5, y: 9.2 },
      p2: { x: 11.4, y: 12.6 },
      p3: { x: 18.0, y: 4.0 }
    };

    const devExtracted = computeCubicToChordMaxDeviation(cubic);
    const devLegacy = legacyComputeCubicDev(cubic);
    assert.deepEqual(devExtracted, devLegacy);
    assert.ok(devExtracted.maxDeviationCm > 4.0);
    assert.ok(computeSegmentLengthCm(cubic) > 18.0);

    const segA: RenderCurveSegment = {
      id: 'a',
      kind: 'line',
      role: 'stitching',
      p0: { x: 0, y: 0 },
      p3: { x: 5, y: 1 }
    };
    const segB: RenderCurveSegment = {
      id: 'b',
      kind: 'line',
      role: 'stitching',
      p0: { x: 5, y: 1 },
      p3: { x: 10, y: 0 }
    };
    const fitted = fitLeastSquaresMergedCubic(segA, segB, 'merged-ab', 0.5);
    assert.equal(fitted.kind, 'cubic-bezier');
    const mergeDev = measureMergedSegmentDeviation(segA, segB, fitted);
    assert.ok(Number.isFinite(mergeDev.maxDeviationCm));
    assert.ok(mergeDev.maxDeviationCm < 1.0);
  });

  it('preserves exact parity between extracted proposal-integrity-checks and geometry-edit-proposal', () => {
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: {
        id: 'spec-c5-parity',
        name: 'Parity Skirt',
        prompt: 'Parity check',
        garmentCategory: 'skirt',
        silhouette: 'a-line',
        fabric: UNIFIED_PRESET_FABRICS[0],
        color: { name: 'Black', hex: '#111111' },
        easeProfile: 'classic',
        lengthCm: 70,
        constructionFeatures: [],
        designNotes: [],
        isApproved: false,
        version: 1,
        specificationRevisionId: 'spec-c5-parity-v1'
      },
      measurements: STANDARD_SIZING_SYSTEM.sizes.M,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const artifact = adaptC0LegacyBundleToRenderArtifact({
      workspaceBundle: bundle,
      specificationRevisionId: 'spec-c5-parity-v1',
      measurementRevisionId: 'meas-M'
    });
    const state = createEmptyProposalHistory(artifact).present;

    const rExtracted = evaluateProposalIntegrity(state, artifact);
    const rLegacy = legacyEvaluateIntegrity(state, artifact);
    assert.deepEqual(rExtracted, rLegacy);
    assert.equal(rExtracted.isCertified, false);
    assert.equal(rExtracted.isProductionReady, false);

    // Self-intersection & foldback checks on synthetic bowtie
    const bowtie: RenderCurveSegment[] = [
      { id: 's1', kind: 'line', role: 'stitching', p0: { x: 0, y: 0 }, p3: { x: 10, y: 10 } },
      { id: 's2', kind: 'line', role: 'stitching', p0: { x: 10, y: 10 }, p3: { x: 10, y: 0 } },
      { id: 's3', kind: 'line', role: 'stitching', p0: { x: 10, y: 0 }, p3: { x: 0, y: 10 } },
      { id: 's4', kind: 'line', role: 'stitching', p0: { x: 0, y: 10 }, p3: { x: 0, y: 0 } }
    ];
    assert.equal(detectContourSelfIntersection(bowtie), true);

    const foldback: RenderCurveSegment[] = [
      { id: 'f1', kind: 'line', role: 'stitching', p0: { x: 0, y: 0 }, p3: { x: 10, y: 0 } },
      { id: 'f2', kind: 'line', role: 'stitching', p0: { x: 10, y: 0 }, p3: { x: 0, y: 0.01 } }
    ];
    assert.equal(checkStationaryCuspAndFoldback(foldback).status, 'invalid-proposal');
  });
});
