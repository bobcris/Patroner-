/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DesignSpecification } from '../../../types';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import {
  BRIDGED_FABRIC_CATALOG,
  CANONICAL_SIX_FABRIC_IDS,
  getBridgedFabricById,
  UNIFIED_PRESET_FABRICS
} from '../../../domain/design/fabric-catalog-bridge';
import {
  buildEngineeringIntentChecklist,
  buildFabricEaseClaritySummary,
  buildPromotionProvenancePatch,
  buildStructuredFeatureBindings,
  isValidConstructionFeatureCategory
} from '../design-intent-bridge';
import { CONSTRUCTION_FEATURE_CATEGORIES } from '../../pattern-workspace/contracts/wp-c-shared-contracts';
import type {
  AiConceptCandidate,
  PromotionFieldSelection,
  StructuredConceptAttributes
} from '../../creative-studio/types';

function makeBaseSpec(): DesignSpecification {
  return {
    id: 'spec-c2-test',
    name: 'Baseline Tailored Bodice',
    prompt: 'Structured wool crepe bodice',
    garmentCategory: 'bodice',
    silhouette: 'tailored',
    fabric: UNIFIED_PRESET_FABRICS[0],
    color: { name: 'Obsidian', hex: '#1a1a1a' },
    easeProfile: 'classic',
    lengthCm: 62,
    dartStyle: 'waist',
    sleeveEaseStrategy: 'classic',
    constructionFeatures: [
      {
        id: 'cf-1',
        category: 'closure',
        name: 'Concealed Center-Back Zipper',
        description: '55cm invisible zip',
        patternImpact: 'Center back seam allowance 1.5cm'
      },
      {
        id: 'cf-2',
        category: 'neckline',
        name: 'Bateau Neckline Facing',
        description: '4cm all-in-one facing',
        patternImpact: 'Stay-stitch curved neckline'
      },
      {
        id: 'cf-3',
        category: 'dart',
        name: 'Contoured Waist Dart',
        description: 'Dual front waist dart shaping',
        patternImpact: 'Apex backoff 2.5cm'
      }
    ],
    designNotes: ['Initial atelier spec'],
    isApproved: true,
    approvalState: 'approved',
    version: 2,
    specificationRevisionId: 'spec-c2-test-v2'
  };
}

function makeConcept(): StructuredConceptAttributes {
  return {
    title: 'Architectural Ponte Bodice',
    creativeBrief: 'Clean-lined ponte knit bodice with jewel neckline and concealed zipper',
    garmentCategory: 'bodice',
    silhouette: 'tailored',
    fabricId: 'ponte-roma',
    colorName: 'Midnight Navy',
    colorHex: '#18243a',
    easeProfile: 'fitted',
    lengthCm: 58,
    moodKeywords: ['architectural', 'sculptural'],
    constructionNotes: ['Pre-steam ponte yardage', 'UNVERIFIED_FREEFORM_OVERLAY ignore me'],
    constructionFeatures: [
      {
        id: 'cf-p1',
        category: 'neckline',
        name: 'Jewel Neckline',
        description: 'High round jewel neck',
        patternImpact: 'Narrow bias facing'
      }
    ]
  };
}

function makeDemoCandidate(concept: StructuredConceptAttributes): AiConceptCandidate {
  return {
    id: 'cand-demo-1',
    createdAt: '2026-11-28T00:00:00Z',
    serviceAvailability: 'demonstration',
    operationOutcome: 'demonstration-result',
    analyzedReferenceImages: false,
    referencedAssetIds: ['asset-ref-01'],
    title: concept.title,
    summary: concept.creativeBrief,
    garmentCategory: concept.garmentCategory,
    silhouette: concept.silhouette,
    fabricId: concept.fabricId,
    fabricName: 'Milano Ponte di Roma Double Knit',
    colorName: concept.colorName,
    colorHex: concept.colorHex,
    easeProfile: concept.easeProfile,
    lengthCm: concept.lengthCm,
    constructionFeatures: concept.constructionFeatures,
    designNotes: ['Pre-steam ponte yardage'],
    epistemicClaims: [
      {
        field: 'fabric',
        value: 'ponte-roma',
        tag: 'DEMONSTRATION_SYNTHESIS',
        rationale: 'Local demonstration preset synthesis'
      },
      {
        field: 'silhouette',
        value: 'tailored',
        tag: 'INFERRED_CATEGORY_PRIOR',
        rationale: 'Category prior from brief'
      }
    ],
    disclaimer: 'Demonstration synthesis only.'
  };
}

const ALL_SELECTED: PromotionFieldSelection = {
  includeTitle: true,
  includePrompt: true,
  includeCategoryAndSilhouette: true,
  includeFabric: true,
  includeColor: true,
  includeEaseProfile: true,
  includeTargetLength: true,
  includeConstructionFeatures: true,
  includeDesignNotes: true
};

describe('WP-C2 — Unified 6-Fabric Catalog Bridge (D-C2)', () => {
  it('preserves original 5 fabric IDs in exact order 0..4 and appends ponte-roma at index 5', () => {
    assert.equal(UNIFIED_PRESET_FABRICS.length, 6);
    assert.equal(BRIDGED_FABRIC_CATALOG.length, 6);
    assert.deepEqual(
      UNIFIED_PRESET_FABRICS.map(f => f.id),
      [...CANONICAL_SIX_FABRIC_IDS]
    );
    assert.equal(UNIFIED_PRESET_FABRICS[0].id, 'wool-crepe');
    assert.equal(UNIFIED_PRESET_FABRICS[1].id, 'cotton-twill');
    assert.equal(UNIFIED_PRESET_FABRICS[2].id, 'silk-charmeuse');
    assert.equal(UNIFIED_PRESET_FABRICS[3].id, 'linen-heavy');
    assert.equal(UNIFIED_PRESET_FABRICS[4].id, 'selvedge-denim');
    assert.equal(UNIFIED_PRESET_FABRICS[5].id, 'ponte-roma');
    assert.equal(UNIFIED_PRESET_FABRICS.length, ENHANCED_PRESET_FABRICS.length);
  });

  it('fails closed for unknown fabric IDs and never fabricates laboratory calibration', () => {
    assert.equal(getBridgedFabricById('nonexistent-fabric'), null);
    assert.equal(getBridgedFabricById(''), null);
    assert.equal(getBridgedFabricById(undefined), null);

    for (const id of CANONICAL_SIX_FABRIC_IDS) {
      const entry = getBridgedFabricById(id);
      assert.ok(entry);
      assert.equal(entry!.isLaboratoryCalibrated, false);
      assert.equal(entry!.enhancedFabric.isVerified, false);
      assert.ok(entry!.evidenceTierLabel.toLowerCase().includes('unverified'));
    }
  });
});

describe('WP-C2 — Structured 7-Category Construction Feature Bindings', () => {
  it('supports all 7 canonical categories and maps conservatively to real piece codes', () => {
    assert.equal(CONSTRUCTION_FEATURE_CATEGORIES.length, 7);
    for (const cat of ['closure', 'waistband', 'pocket', 'hem', 'dart', 'vent', 'neckline'] as const) {
      assert.equal(isValidConstructionFeatureCategory(cat), true);
    }
    assert.equal(isValidConstructionFeatureCategory('made-up-category'), false);

    const spec = makeBaseSpec();
    const mockPieces = [
      { id: 'bf', pieceCode: 'BF-01', name: 'Bodice Front', seams: [{ id: 's1', name: 'Neckline' }] },
      { id: 'bb', pieceCode: 'BB-02', name: 'Bodice Back', seams: [{ id: 's2', name: 'Center Back' }] },
      { id: 'sl', pieceCode: 'SL-03', name: 'One-Piece Sleeve', seams: [{ id: 's3', name: 'Hem' }] }
    ] as unknown as Parameters<typeof buildStructuredFeatureBindings>[1];

    const bindings = buildStructuredFeatureBindings(spec, mockPieces);
    assert.equal(bindings.length, 3);
    assert.equal(bindings[0].category, 'closure');
    assert.ok(bindings[0].targetPieceCodes.includes('BB-02'));
    assert.ok(bindings[0].seamRoles.includes('center-back'));
    assert.equal(bindings[1].category, 'neckline');
    assert.ok(bindings[1].targetPieceCodes.includes('BF-01'));
    assert.equal(bindings[2].category, 'dart');
    assert.ok(bindings[2].advisoryEngineeringNote.length > 10);
  });
});

describe('WP-C2 — Epistemic Promotion Checklist & Provenance Patch', () => {
  it('keeps promoted drafts unapproved and never upgrades AI/demonstration claims to user-approved', () => {
    const spec = makeBaseSpec();
    const concept = makeConcept();
    const candidate = makeDemoCandidate(concept);

    const checklist = buildEngineeringIntentChecklist({
      currentSpec: spec,
      concept,
      selection: ALL_SELECTED,
      sourceCandidate: candidate,
      referencedAssetIds: ['asset-ref-02']
    });

    assert.equal(checklist.resultingIsApproved, false);
    assert.equal(checklist.resultingApprovalState, 'draft');
    assert.equal(checklist.isProductionReady, false);
    assert.equal(checklist.isCertified, false);
    assert.equal(checklist.sourceCandidateId, 'cand-demo-1');
    assert.deepEqual(checklist.referencedAssetIds, ['asset-ref-02', 'asset-ref-01']);
    assert.ok(checklist.aiOrDemoFieldCount >= 5);
    assert.ok(checklist.excludedCategories.length >= 4);

    const fabricItem = checklist.items.find(i => i.fieldKey === 'fabric');
    assert.ok(fabricItem);
    assert.equal(fabricItem!.originCategory, 'demonstration-synthesis');
    assert.equal(fabricItem!.mappedSpecFieldProvenance, 'ai-proposed');
    assert.equal(fabricItem!.epistemicTag, 'DEMONSTRATION_SYNTHESIS');
    assert.equal(fabricItem!.requiresDesignerReview, true);

    const patch = buildPromotionProvenancePatch({
      currentSpec: spec,
      concept,
      selection: ALL_SELECTED,
      sourceCandidate: candidate
    });

    for (const [k, v] of Object.entries(patch)) {
      assert.notEqual(v, 'user-approved', `Field "${k}" must never be auto-upgraded to user-approved`);
    }
    assert.equal(patch.fabric, 'ai-proposed');
    assert.equal(patch.garmentCategory, 'ai-proposed');
    assert.equal(patch.silhouette, 'ai-proposed');
  });

  it('distinguishes user-authored edits from AI candidate values', () => {
    const spec = makeBaseSpec();
    const concept = { ...makeConcept(), title: 'My Custom Hand-Edited Title', lengthCm: 65 };
    const candidate = makeDemoCandidate(makeConcept());

    const checklist = buildEngineeringIntentChecklist({
      currentSpec: spec,
      concept,
      selection: ALL_SELECTED,
      sourceCandidate: candidate
    });

    const titleItem = checklist.items.find(i => i.fieldKey === 'name');
    const lengthItem = checklist.items.find(i => i.fieldKey === 'lengthCm');
    assert.equal(titleItem?.originCategory, 'user-authored');
    assert.equal(titleItem?.mappedSpecFieldProvenance, 'explicit-value');
    assert.equal(lengthItem?.originCategory, 'user-authored');
    assert.equal(lengthItem?.mappedSpecFieldProvenance, 'explicit-value');
  });
});

describe('WP-C2 — Fabric Mechanics & Fabric-Adapted Ease Clarity Summary', () => {
  it('computes bodice ease clarity for ponte-roma and wool-crepe with honest illustrative-prior disclosure', () => {
    const ponteSpec: DesignSpecification = {
      ...makeBaseSpec(),
      fabric: UNIFIED_PRESET_FABRICS[5] // ponte-roma
    };
    const summary = buildFabricEaseClaritySummary({
      spec: ponteSpec,
      measurements: STANDARD_SIZING_SYSTEM.sizes.M,
      sleeveEaseStrategy: 'classic'
    });

    assert.equal(summary.fabricId, 'ponte-roma');
    assert.equal(summary.isProductionReady, false);
    assert.equal(summary.isCertified, false);
    assert.equal(summary.isLaboratoryCalibrated, false);
    assert.equal(summary.isIllustrativeReference, true);
    assert.ok(summary.gsm > 0);
    assert.ok(summary.thicknessMm > 0);
    assert.ok(summary.weftStretchPct > 0);
    assert.equal(summary.dimensions.length, 3); // bust, waist, lowHip for bodice
    assert.ok(summary.sleeveCapEase !== null);
    assert.ok(summary.sleeveCapEase!.isCalculationAvailable);
    assert.ok(summary.handlingNotes.length > 0);
    assert.ok(summary.auditWarnings.length > 0);
  });

  it('restricts skirt ease clarity strictly to waist and lowHip without sleeve cap ease', () => {
    const skirtSpec: DesignSpecification = {
      ...makeBaseSpec(),
      garmentCategory: 'skirt',
      silhouette: 'a-line'
    };
    const summary = buildFabricEaseClaritySummary({
      spec: skirtSpec,
      measurements: STANDARD_SIZING_SYSTEM.sizes.M
    });

    assert.deepEqual(
      summary.dimensions.map(d => d.dimension),
      ['waist', 'lowHip']
    );
    assert.equal(summary.sleeveCapEase, null);
  });
});
