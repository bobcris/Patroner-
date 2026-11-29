/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C4-R1 — Manufacturing Advisory Disclosure Correction Regression Suite.
 *
 * Verifies all 13 mandatory closure remediation assertions:
 * 1. Unmodified baseline garment with automatically seeded overrides -> zero false proposal deltas
 * 2. Baseline fold-edge rules are not classified as proposal modifications
 * 3. Baseline hem-turn-up rules are not classified as proposal modifications
 * 4. Baseline seam-edge rules are not classified as proposal modifications
 * 5. Genuine user-authored distance change -> recognized as unverified WP-A4 override
 * 6. Genuine edge-role change -> recognized as unverified WP-A4 override
 * 7. Genuine join-style change -> recognized as unverified WP-A4 override
 * 8. Relevant enabled WP-A4 operation -> recognized
 * 9. Disabled or stale operations -> fail closed (never active proposal changes)
 * 10. Genuine conflict with zero distance deviation -> surfaced as conflict
 * 11. Genuine conflict + distance deviation -> coexist without collapsing into one classification
 * 12. UI distinguishes Baseline Per-Edge SA Schedule, WP-A4 Proposed SA Overrides (Unverified), and SA Rule Conflicts
 * 13. Unmodified SK-01-F and SK-02-B baseline cases produce zero false proposal-delta notices
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
  createInitialWpAEngineeringState,
  replayParametricOperations
} from '../parametric-proposal-engine';
import {
  buildDeclarativeSegmentRule,
  classifyPieceAllowanceRuleBaseline,
  evaluatePieceAllowanceRules
} from '../seam-allowance-rules';
import { buildManufacturingPreflightReport } from '../manufacturing-preflight';
import { buildManufacturingProcessAdvisoryReport } from '../manufacturing-process-advisory';
import { ManufacturingProcessAdvisoryPanel } from '../ManufacturingProcessAdvisoryPanel';
import { ProductionProposalPreflightPanel } from '../ProductionProposalPreflightPanel';
import {
  WP_A_AUTHORITY_TIER,
  type SetSegmentAllowanceRuleOp,
  type WpAEngineeringState
} from '../contracts/wp-a-shared-contracts';

function buildBaselineFixture(category: 'skirt' | 'bodice') {
  const spec: DesignSpecification = {
    id: `spec-c4-r1-${category}`,
    name: `Atelier ${category}`,
    prompt: `WP-C4-R1 regression test (${category})`,
    garmentCategory: category,
    silhouette: category === 'skirt' ? 'a-line' : 'tailored',
    fabric: UNIFIED_PRESET_FABRICS[0],
    color: { name: 'Slate', hex: '#404854' },
    easeProfile: 'classic',
    lengthCm: category === 'skirt' ? 70 : 60,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [],
    designNotes: ['WP-C4-R1 regression fixture'],
    isApproved: false,
    version: 1,
    specificationRevisionId: `spec-c4-r1-${category}-v1`
  };
  const bundle = buildAuthoritativeProductionWorkspaceBundle({
    designSpec: spec,
    measurements: STANDARD_SIZING_SYSTEM.sizes.M,
    activeSize: 'M',
    bomControls: DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
    governance: DEFAULT_PRODUCTION_WORKSPACE_GOVERNANCE
  });
  const artifact = adaptC0LegacyBundleToRenderArtifact({
    workspaceBundle: bundle,
    specificationRevisionId: spec.specificationRevisionId!,
    measurementRevisionId: 'meas-M'
  });
  const wpA = createInitialWpAEngineeringState(artifact);
  return { spec, bundle, artifact, wpA };
}

function makeSegmentRuleOp(
  opId: string,
  pieceId: string,
  rule: ReturnType<typeof buildDeclarativeSegmentRule>,
  enabled = true
): SetSegmentAllowanceRuleOp {
  return {
    opId,
    sequence: 1,
    domain: 'allowance-rule',
    kind: 'set-segment-allowance-rule',
    label: `Set SA on ${rule.segmentId}`,
    pieceId,
    dependsOnIds: [rule.segmentId],
    enabled,
    provenance: {
      createdSequence: 1,
      sourceTool: 'allowance-rule',
      authorityTier: WP_A_AUTHORITY_TIER
    },
    params: { rule }
  };
}

function applyOp(
  wpA: WpAEngineeringState,
  artifact: ReturnType<typeof buildBaselineFixture>['artifact'],
  op: SetSegmentAllowanceRuleOp
): WpAEngineeringState {
  return replayParametricOperations(artifact, [...wpA.operations, op]).wpAState!;
}

describe('WP-C4-R1 — Manufacturing Advisory SA Disclosure & Conflict Separation', () => {
  it('1 & 13: unmodified baseline skirt (SK-01-F, SK-02-B) and bodice with seeded WP-A state produce zero false proposal deltas', () => {
    for (const category of ['skirt', 'bodice'] as const) {
      const { spec, bundle, artifact, wpA } = buildBaselineFixture(category);

      const dxfBefore = JSON.stringify(bundle.m05Package?.dxfExport);
      const bomBefore = JSON.stringify(bundle.m05Package?.bom);
      const sheetsBefore = JSON.stringify(bundle.m05Package?.sheetSet);

      const preflight = buildManufacturingPreflightReport({
        workspaceBundle: bundle,
        sourceArtifact: artifact,
        proposalState: null,
        wpAState: wpA
      });
      const advisory = buildManufacturingProcessAdvisoryReport({
        currentSpec: spec,
        workspaceBundle: bundle,
        sourceArtifact: artifact,
        proposalState: null,
        wpAState: wpA
      });

      assert.equal(wpA.operations.length, 0);
      assert.equal(preflight.hasAnyProposalChanges, false);
      assert.equal(advisory.hasActiveProposalDeltas, false);
      assert.equal(advisory.authorityTier, 'C0_LEGACY_PROTOTYPE_ADVISORY');
      assert.equal(advisory.operationDeltas.length, 0);
      assert.equal(advisory.totalAllowanceConflictCount, 0);
      assert.equal(advisory.allowanceConflicts.length, 0);

      for (const diff of preflight.pieceDiffs) {
        assert.equal(diff.proposedDefaultAllowanceCm, null, `${diff.pieceCode} should not flag default SA`);
        assert.equal(
          diff.proposedAllowanceComparisons.length,
          0,
          `${diff.pieceCode} should have 0 false WP-A4 SA overrides`
        );
      }

      if (category === 'skirt') {
        const sk01 = advisory.allowanceDeltas.find(a => a.pieceCode === 'SK-01-F');
        const sk02 = advisory.allowanceDeltas.find(a => a.pieceCode === 'SK-02-B');
        assert.ok(sk01, 'SK-01-F allowance summary must exist');
        assert.ok(sk02, 'SK-02-B allowance summary must exist');
        assert.ok(sk01.baselineSegmentRuleCount > 0, 'SK-01-F retains baseline per-edge schedule count');
        assert.ok(sk02.baselineSegmentRuleCount > 0, 'SK-02-B retains baseline per-edge schedule count');
        assert.equal(sk01.segmentOverrideCount, 0, 'SK-01-F produces zero false overrides');
        assert.equal(sk02.segmentOverrideCount, 0, 'SK-02-B produces zero false overrides');
        assert.equal(sk01.conflictCount, 0);
        assert.equal(sk02.conflictCount, 0);
      }

      // Canonical M05 outputs untouched
      assert.equal(JSON.stringify(bundle.m05Package?.dxfExport), dxfBefore);
      assert.equal(JSON.stringify(bundle.m05Package?.bom), bomBefore);
      assert.equal(JSON.stringify(bundle.m05Package?.sheetSet), sheetsBefore);
    }
  });

  it('2, 3 & 4: baseline fold-edge, hem-turn-up, and seam-edge rules are not classified as new proposal modifications', () => {
    const { artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const seeded = wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!;

    const foldRule = Object.values(seeded.segmentRuleOverrides).find(r => r.edgeRole === 'fold-edge');
    const hemRule = Object.values(seeded.segmentRuleOverrides).find(r => r.edgeRole === 'hem-turn-up');
    const seamRule = Object.values(seeded.segmentRuleOverrides).find(r => r.edgeRole === 'seam-edge');

    assert.ok(foldRule, 'SK-01-F should have a baseline fold-edge rule');
    assert.ok(hemRule, 'SK-01-F should have a baseline hem-turn-up rule');
    assert.ok(seamRule, 'SK-01-F should have a baseline seam-edge rule');

    const foldCmp = classifyPieceAllowanceRuleBaseline(frontSkirt, foldRule);
    const hemCmp = classifyPieceAllowanceRuleBaseline(frontSkirt, hemRule);
    const seamCmp = classifyPieceAllowanceRuleBaseline(frontSkirt, seamRule);

    assert.equal(foldCmp.hasSourceSegmentBaseline, true);
    assert.equal(foldCmp.baselineDistanceCm, 0);
    assert.equal(foldCmp.isModifiedFromBaseline, false);

    assert.equal(hemCmp.hasSourceSegmentBaseline, true);
    assert.equal(hemCmp.baselineDistanceCm, hemRule.distanceCm);
    assert.equal(hemCmp.isModifiedFromBaseline, false);

    assert.equal(seamCmp.hasSourceSegmentBaseline, true);
    assert.equal(seamCmp.baselineDistanceCm, seamRule.distanceCm);
    assert.equal(seamCmp.isModifiedFromBaseline, false);
  });

  it('5 & 8: genuine user-authored distance change via enabled WP-A4 op is recognized as unverified WP-A4 override', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const hemRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'hem-turn-up')!;

    const updatedRule = buildDeclarativeSegmentRule({
      segmentId: hemRule.segmentId,
      edgeRole: 'hem-turn-up',
      distanceCm: hemRule.distanceCm + 1.5,
      joinStyle: hemRule.joinStyle
    });
    const op = makeSegmentRuleOp('op-dist-1', frontSkirt.pieceId, updatedRule, true);
    const nextWpA = applyOp(wpA, artifact, op);

    const preflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });
    const advisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });

    assert.equal(preflight.hasAnyProposalChanges, true);
    assert.equal(advisory.hasActiveProposalDeltas, true);
    const sk01Diff = preflight.pieceDiffs.find(d => d.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Diff.proposedAllowanceComparisons.length, 1);
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].segmentId, hemRule.segmentId);
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].baselineAllowanceCm, hemRule.distanceCm);
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].deltaCm, 1.5);

    const saDelta = advisory.operationDeltas.find(
      d => d.kind === 'updated-seam-allowance' && d.pieceCode === 'SK-01-F'
    );
    assert.ok(saDelta, 'WP-C4 must emit SA override delta for genuine user edit');
    assert.match(saDelta.title, /WP-A4 Proposed SA Overrides \(Unverified\)/);
  });

  it('6: genuine edge-role change (with unchanged distance) is recognized as a WP-A4 override', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const seamRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'seam-edge')!;

    const roleChangedRule = buildDeclarativeSegmentRule({
      segmentId: seamRule.segmentId,
      edgeRole: 'facing-edge',
      distanceCm: seamRule.distanceCm,
      joinStyle: seamRule.joinStyle
    });
    const nextWpA = applyOp(
      wpA,
      artifact,
      makeSegmentRuleOp('op-role-1', frontSkirt.pieceId, roleChangedRule, true)
    );

    const preflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });
    const advisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });

    assert.equal(preflight.hasAnyProposalChanges, true);
    assert.equal(advisory.hasActiveProposalDeltas, true);
    const sk01Diff = preflight.pieceDiffs.find(d => d.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Diff.proposedAllowanceComparisons.length, 1);
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].edgeRole, 'facing-edge');
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].deltaCm, 0);
    const sk01Adv = advisory.allowanceDeltas.find(a => a.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Adv.segmentOverrideCount, 1);
  });

  it('7: genuine join-style change (with unchanged distance) is recognized as a WP-A4 override', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const seamRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'seam-edge')!;

    const nextJoinStyle = seamRule.joinStyle === 'bevel' ? 'round' : 'bevel';
    const joinChangedRule = buildDeclarativeSegmentRule({
      segmentId: seamRule.segmentId,
      edgeRole: seamRule.edgeRole,
      distanceCm: seamRule.distanceCm,
      joinStyle: nextJoinStyle
    });
    const nextWpA = applyOp(
      wpA,
      artifact,
      makeSegmentRuleOp('op-join-1', frontSkirt.pieceId, joinChangedRule, true)
    );

    const preflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });
    const advisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });

    assert.equal(preflight.hasAnyProposalChanges, true);
    assert.equal(advisory.hasActiveProposalDeltas, true);
    const sk01Diff = preflight.pieceDiffs.find(d => d.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Diff.proposedAllowanceComparisons.length, 1);
    assert.equal(sk01Diff.proposedAllowanceComparisons[0].cornerJoinStyle, nextJoinStyle);
    const sk01Adv = advisory.allowanceDeltas.find(a => a.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Adv.segmentOverrideCount, 1);
  });

  it('9: disabled or stale WP-A4 operations fail closed and do not become active proposal changes', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const hemRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'hem-turn-up')!;

    // 9a. Disabled operation replayed cleanly
    const disabledOp = makeSegmentRuleOp(
      'op-disabled-sa',
      frontSkirt.pieceId,
      buildDeclarativeSegmentRule({
        segmentId: hemRule.segmentId,
        edgeRole: 'hem-turn-up',
        distanceCm: 5.0
      }),
      false
    );
    const disabledWpA = replayParametricOperations(artifact, [disabledOp]).wpAState!;
    const preflightDisabled = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: disabledWpA
    });
    const advisoryDisabled = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: disabledWpA
    });
    assert.equal(preflightDisabled.hasAnyProposalChanges, false);
    assert.equal(advisoryDisabled.hasActiveProposalDeltas, false);
    assert.equal(advisoryDisabled.operationDeltas.length, 0);

    // 9b. Stale / invalidated-upstream operation targeting a missing piece
    const staleOp = makeSegmentRuleOp(
      'op-stale-piece',
      'non-existent-piece-id',
      buildDeclarativeSegmentRule({
        segmentId: 'missing-seg',
        edgeRole: 'seam-edge',
        distanceCm: 4.0
      }),
      true
    );
    const staleWpA = replayParametricOperations(artifact, [staleOp]).wpAState!;
    assert.equal(staleWpA.replayStatuses['op-stale-piece']?.status, 'invalidated-upstream');
    const preflightStale = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: staleWpA
    });
    const advisoryStale = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: staleWpA
    });
    assert.equal(preflightStale.hasAnyProposalChanges, false);
    assert.equal(advisoryStale.hasActiveProposalDeltas, false);
  });

  it('10: genuine SA rule conflict with zero distance deviation is still surfaced as a conflict', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const hemRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'hem-turn-up')!;

    // Keep exact baseline distanceCm (deltaCm === 0) but introduce HEM_FOLD_INCONSISTENCY conflict
    const conflictedZeroDeltaRule = buildDeclarativeSegmentRule({
      segmentId: hemRule.segmentId,
      edgeRole: 'hem-turn-up',
      distanceCm: hemRule.distanceCm,
      joinStyle: hemRule.joinStyle,
      hemTurnUpCount: 2,
      hemFirstFoldCm: hemRule.distanceCm + 1.0
    });
    const nextWpA = applyOp(
      wpA,
      artifact,
      makeSegmentRuleOp('op-hem-conflict', frontSkirt.pieceId, conflictedZeroDeltaRule, true)
    );

    const preflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });
    const advisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });

    const sk01Diff = preflight.pieceDiffs.find(d => d.pieceCode === 'SK-01-F')!;
    const cmpItem = sk01Diff.proposedAllowanceComparisons.find(c => c.segmentId === hemRule.segmentId)!;
    assert.ok(cmpItem);
    assert.equal(cmpItem.deltaCm, 0);
    assert.equal(cmpItem.conflictCount, 1);

    assert.equal(advisory.totalAllowanceConflictCount, 1);
    assert.equal(advisory.allowanceConflicts[0].code, 'HEM_FOLD_INCONSISTENCY');
    assert.equal(advisory.allowanceConflicts[0].deltaCm, 0);
    const mainStage = advisory.stages.find(s => s.stageId === 'main-assembly')!;
    assert.equal(mainStage.allowanceConflicts.length, 1);
  });

  it('11: genuine conflict and distance deviation coexist without being collapsed into one classification', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const foldRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'fold-edge')!;

    // Fold edge given 1.5 cm (distance delta = +1.5 cm AND FOLD_NONZERO_ALLOWANCE conflict)
    const badFoldRule = buildDeclarativeSegmentRule({
      segmentId: foldRule.segmentId,
      edgeRole: 'fold-edge',
      distanceCm: 1.5,
      isFoldEdge: true
    });
    const nextWpA = applyOp(
      wpA,
      artifact,
      makeSegmentRuleOp('op-fold-conflict', frontSkirt.pieceId, badFoldRule, true)
    );

    const advisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: nextWpA
    });

    // Both override classification AND conflict classification coexist distinctly
    const sk01Adv = advisory.allowanceDeltas.find(a => a.pieceCode === 'SK-01-F')!;
    assert.equal(sk01Adv.segmentOverrideCount, 1);
    assert.equal(sk01Adv.conflictCount, 1);
    assert.equal(advisory.operationDeltas.filter(d => d.kind === 'updated-seam-allowance').length, 1);
    assert.equal(advisory.allowanceConflicts.length, 1);
    assert.equal(advisory.allowanceConflicts[0].code, 'FOLD_NONZERO_ALLOWANCE');
    assert.equal(advisory.allowanceConflicts[0].deltaCm, 1.5);

    // Also verify a synthetic conflict-only rule (zero baseline property diff) is NOT counted as a proposal override
    const baselineEvalWithSyntheticConflict = evaluatePieceAllowanceRules({
      piece: frontSkirt,
      activeSewSegments: frontSkirt.sewSegments,
      proposal: wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!
    });
    const conflictOnlyWpA: WpAEngineeringState = {
      ...wpA,
      pieceEngineering: {
        ...wpA.pieceEngineering,
        [frontSkirt.pieceId]: {
          ...wpA.pieceEngineering[frontSkirt.pieceId],
          allowanceEvaluation: {
            ...baselineEvalWithSyntheticConflict,
            conflicts: [
              {
                id: 'conflict::synthetic-zero-delta',
                pieceId: frontSkirt.pieceId,
                targetRef: `seg:${foldRule.segmentId}`,
                code: 'FOLD_NONZERO_ALLOWANCE',
                severity: 'error',
                message: 'Synthetic zero-delta conflict check.'
              }
            ]
          }
        }
      }
    };
    const conflictOnlyAdv = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: conflictOnlyWpA
    });
    const sk01ConflictOnly = conflictOnlyAdv.allowanceDeltas.find(a => a.pieceCode === 'SK-01-F')!;
    assert.equal(sk01ConflictOnly.segmentOverrideCount, 0, 'Conflict alone must not inflate override count');
    assert.equal(sk01ConflictOnly.conflictCount, 1, 'Conflict alone must still be surfaced');
    assert.equal(conflictOnlyAdv.totalAllowanceConflictCount, 1);
  });

  it('12: UI clearly distinguishes Baseline Per-Edge SA Schedule, WP-A4 Proposed SA Overrides (Unverified), and SA Rule Conflicts', () => {
    const { spec, bundle, artifact, wpA } = buildBaselineFixture('skirt');
    const frontSkirt = artifact.pieces.find(p => p.pieceCode === 'SK-01-F')!;
    const foldRule = Object.values(
      wpA.pieceEngineering[frontSkirt.pieceId].allowanceRules!.segmentRuleOverrides
    ).find(r => r.edgeRole === 'fold-edge')!;

    // 12a. Unmodified baseline UI renders BASELINE ALIGNED and zero conflicts/overrides
    const baselinePreflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: wpA
    });
    const baselineAdvisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: wpA
    });
    const baselineAdvHtml = renderToStaticMarkup(
      React.createElement(ManufacturingProcessAdvisoryPanel, { report: baselineAdvisory })
    );
    const baselinePreHtml = renderToStaticMarkup(
      React.createElement(ProductionProposalPreflightPanel, { report: baselinePreflight })
    );

    assert.match(baselineAdvHtml, /BASELINE ALIGNED/);
    assert.doesNotMatch(baselineAdvHtml, /PROPOSAL DELTAS DETECTED/);
    assert.match(baselineAdvHtml, /Baseline Per-Edge SA Schedule/);
    assert.match(baselineAdvHtml, /WP-A4 Proposed SA Overrides \(Unverified\)/);
    assert.match(baselineAdvHtml, /SA Rule Conflicts: 0/);
    assert.match(baselinePreHtml, /No Active Proposal Edits/);
    assert.match(baselinePreHtml, /Baseline Match/);

    // 12b. Active WP-A4 override + genuine conflict UI surfaces all 3 categories distinctly
    const conflictedWpA = applyOp(
      wpA,
      artifact,
      makeSegmentRuleOp(
        'op-ui-conflict',
        frontSkirt.pieceId,
        buildDeclarativeSegmentRule({
          segmentId: foldRule.segmentId,
          edgeRole: 'fold-edge',
          distanceCm: 1.5,
          isFoldEdge: true
        }),
        true
      )
    );
    const conflictPreflight = buildManufacturingPreflightReport({
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: conflictedWpA
    });
    const conflictAdvisory = buildManufacturingProcessAdvisoryReport({
      currentSpec: spec,
      workspaceBundle: bundle,
      sourceArtifact: artifact,
      wpAState: conflictedWpA
    });

    const conflictAdvHtml = renderToStaticMarkup(
      React.createElement(ManufacturingProcessAdvisoryPanel, { report: conflictAdvisory })
    );
    const conflictPreHtml = renderToStaticMarkup(
      React.createElement(ProductionProposalPreflightPanel, { report: conflictPreflight })
    );

    assert.match(conflictAdvHtml, /PROPOSAL DELTAS DETECTED/);
    assert.match(conflictAdvHtml, /SA Rule Conflicts: 1/);
    assert.match(conflictAdvHtml, /1 Conflicts/);
    assert.match(conflictAdvHtml, /Baseline Per-Edge SA Schedule/);
    assert.match(conflictAdvHtml, /WP-A4 Proposed SA Overrides \(Unverified\)/);
    assert.match(conflictPreHtml, /Baseline Per-Edge SA Schedule/);
    assert.match(conflictPreHtml, /WP-A4 Proposed SA Overrides \(Unverified\)/);
    assert.match(conflictPreHtml, /SA Rule Conflicts: 1/);
  });
});
