/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BodyMeasurements, DesignSpecification } from '../../../types';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
  DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
} from '../../../engine/production/production-workspace-bundle';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import { UNIFIED_PRESET_FABRICS } from '../../../domain/design/fabric-catalog-bridge';
import { adaptC0LegacyBundleToRenderArtifact } from '../contracts/c0-legacy-adapter';
import {
  createEmptyProposalHistory,
  moveContourVertex
} from '../geometry-edit-proposal';
import {
  buildUnifiedPatternQualityReport,
  QUALITY_DOMAIN_METADATA
} from '../pattern-quality-report';
import { WP_C_CONTRACTS_SCHEMA_VERSION } from '../contracts/wp-c-shared-contracts';

function makeSpec(category: DesignSpecification['garmentCategory']): DesignSpecification {
  return {
    id: `spec-c1-${category}`,
    name: `Atelier ${category}`,
    prompt: `Tailored ${category} test specification`,
    garmentCategory: category,
    silhouette: category === 'skirt' ? 'a-line' : 'tailored',
    fabric: UNIFIED_PRESET_FABRICS[0],
    color: { name: 'Charcoal', hex: '#262626' },
    easeProfile: 'classic',
    lengthCm: category === 'skirt' ? 72 : 60,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [],
    designNotes: ['Test spec'],
    isApproved: false,
    version: 1,
    specificationRevisionId: `spec-c1-${category}-v1`
  };
}

function makeMeasurements(): BodyMeasurements {
  return { ...STANDARD_SIZING_SYSTEM.sizes.M };
}

describe('WP-C1 — Unified Pattern Quality Intelligence Engine', () => {
  it('evaluates all 8 quality domains for bodice with mandatory non-certification & no-score invariants', () => {
    const spec = makeSpec('bodice');
    const meas = makeMeasurements();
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

    const report = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: meas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: artifact
    });

    assert.equal(report.schemaVersion, WP_C_CONTRACTS_SCHEMA_VERSION);
    assert.equal(report.supported, true);
    assert.equal(report.unsupportedReason, null);
    assert.equal(report.isProductionReady, false);
    assert.equal(report.isCertified, false);
    assert.equal(report.cutOffsetSynthesizedInTs, false);
    assert.equal(report.externalCadInteroperabilityVerified, false);
    assert.equal(report.baselineBlockingPreserved, true);
    assert.equal(report.compositeReadinessScoreOmitted, true);
    assert.equal(report.hasActiveProposal, false);
    assert.equal(report.domains.length, 8);
    assert.deepEqual(
      report.domains.map(d => d.domainId),
      QUALITY_DOMAIN_METADATA.map(m => m.domainId)
    );
    assert.ok(report.findings.length > 0);
    assert.ok(report.unassessedConditions.length >= 4);
    // Ensure M04.3 ± uncertainty intervals are preserved verbatim for bodice
    assert.ok(report.preservedM043Intervals.total !== null);
    assert.ok(Number.isFinite(report.preservedM043Intervals.total!.easeCm));
    assert.ok(Number.isFinite(report.preservedM043Intervals.total!.easeUncertaintyCm));
    const m043Finding = report.findings.find(f => f.findingId === 'c1-m043-total-ease-interval');
    assert.ok(m043Finding);
    assert.ok(m043Finding!.preservedInterval);
    assert.ok(m043Finding!.measuredValue?.includes('±'));
    // Ensure no percentage readiness score appears in report
    assert.equal('readinessScore' in report, false);
    assert.equal('overallScorePct' in report, false);
  });

  it('evaluates skirt cleanly without leaking bust ease rows or bodice M04.3 intervals', () => {
    const spec = makeSpec('skirt');
    const meas = makeMeasurements();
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

    const report = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: meas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: artifact
    });

    assert.equal(report.supported, true);
    assert.equal(report.garmentCategory, 'skirt');
    assert.equal(report.preservedM043Intervals.total, null);
    assert.equal(report.findings.some(f => f.findingId === 'c1-ease-bust'), false);
    assert.equal(report.findings.some(f => f.findingId === 'c1-ease-waist'), true);
    assert.equal(report.findings.some(f => f.findingId === 'c1-ease-lowHip'), true);
    assert.equal(report.findings.some(f => f.findingId === 'c1-ease-sleeve-cap'), false);
  });

  it('preserves baseline blocking findings alongside active proposal findings and marks stale cut contours', () => {
    const spec = makeSpec('bodice');
    const meas = makeMeasurements();
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: spec,
      measurements: meas,
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: {
        ...DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE,
        requireApprovedGovernance: true
      }
    });
    const artifact = adaptC0LegacyBundleToRenderArtifact({
      workspaceBundle: bundle,
      specificationRevisionId: spec.specificationRevisionId!,
      measurementRevisionId: 'meas-M'
    });

    const baseProposal = createEmptyProposalHistory(artifact).present;
    const firstPiece = artifact.pieces[0];
    const firstSeg = firstPiece.sewSegments[0];
    const vertexRef = `${firstPiece.pieceId}::sew::${firstSeg.id}::p0`;
    const moved = moveContourVertex(
      baseProposal,
      artifact,
      firstPiece.pieceId,
      vertexRef,
      { x: firstSeg.p0.x + 1.5, y: firstSeg.p0.y + 0.5 }
    );
    assert.equal(moved.ok, true);
    if (!moved.ok) return;

    const report = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: meas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      proposalState: moved.state
    });

    assert.equal(report.hasActiveProposal, true);
    assert.equal(report.authorityTier, 'UNVERIFIED_VISUAL_PROPOSAL');
    assert.equal(report.baselineBlockingPreserved, true);
    // Export gate is blocked under requireApprovedGovernance=true with unapproved spec
    assert.ok(report.baselineSummary.blockingBaselineCount >= 1);
    assert.ok(report.findings.some(f => f.findingId === 'c1-mfg-export-gate-blocked'));
    // Stale cut contour advisory emitted on proposal track
    assert.ok(report.findings.some(f => f.findingId === 'c1-mfg-stale-cut-contours'));
    assert.ok(report.proposalSummary.totalFindings >= 1);
    // Navigation deep-links present on findings
    const staleFinding = report.findings.find(f => f.findingId === 'c1-mfg-stale-cut-contours');
    assert.equal(staleFinding?.navigationTarget?.environment, 'simulation-production');
    assert.equal(staleFinding?.navigationTarget?.simProdSubView, 'production-overview');
  });

  it('fails closed on unsupported garment categories (trouser and dress) and non-finite measurements', () => {
    for (const cat of ['trouser', 'dress'] as const) {
      const spec = makeSpec(cat);
      const meas = makeMeasurements();
      const bundle = buildAuthoritativeProductionWorkspaceBundle({
        designSpec: spec,
        measurements: meas,
        activeSize: 'M',
        bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
        governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
      });
      const report = buildUnifiedPatternQualityReport({
        currentSpec: spec,
        measurements: meas,
        sleeveEaseStrategy: 'classic',
        workspaceBundle: bundle,
        sourceArtifact: null
      });

      assert.equal(report.supported, false);
      assert.ok(report.unsupportedReason);
      assert.equal(report.isProductionReady, false);
      assert.equal(report.isCertified, false);
      assert.ok(report.baselineSummary.blockingBaselineCount >= 1);
      assert.ok(report.findings.some(f => f.findingId === `c1-unsupported-category-${cat}`));
    }

    // Non-finite measurement guard
    const spec = makeSpec('skirt');
    const badMeas: BodyMeasurements = { ...makeMeasurements(), waist: Number.NaN };
    const bundle = buildAuthoritativeProductionWorkspaceBundle({
      designSpec: spec,
      measurements: makeMeasurements(),
      activeSize: 'M',
      bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
      governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
    });
    const nanReport = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: badMeas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: null
    });
    assert.ok(nanReport.findings.some(f => f.findingId === 'c1-nonfinite-meas-waist'));
    assert.ok(nanReport.baselineSummary.blockingBaselineCount >= 1);
  });

  it('produces identical deterministic outputs across repeated calls and never mutates inputs', () => {
    const spec = makeSpec('bodice');
    const meas = makeMeasurements();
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
    const beforeSpecJson = JSON.stringify(spec);

    const r1 = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: meas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: artifact
    });
    const r2 = buildUnifiedPatternQualityReport({
      currentSpec: spec,
      measurements: meas,
      sleeveEaseStrategy: 'classic',
      workspaceBundle: bundle,
      sourceArtifact: artifact
    });

    assert.deepEqual(r1, r2);
    assert.equal(JSON.stringify(spec), beforeSpecJson);
  });
});
