/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C0 / D-C2 — Canonical Six-Fabric Catalog Bridge.
 *
 * Bridges `ENHANCED_PRESET_FABRICS` (single source of physical/directional/handling metadata)
 * into the `FabricProperty` interface consumed by Creative Studio, Curated Concepts,
 * Design Specification, and AI demonstration services WITHOUT creating a third catalog.
 *
 * MANDATORY PARITY INVARIANTS (D-C2):
 * - Preserves original 5 Creative Studio fabric IDs and ordering verbatim at indices 0..4:
 *     0: wool-crepe
 *     1: cotton-twill
 *     2: silk-charmeuse
 *     3: linen-heavy
 *     4: selvedge-denim
 * - Appends index 5:
 *     5: ponte-roma (Milano Ponte di Roma Double Knit)
 * - Never fabricates laboratory certification; preserves `isVerified: false`,
 *   `isIllustrativeReference: true`, `provenance`, `propertyProvenance`,
 *   `auditWarnings`, and `handlingNotes` directly from `ENHANCED_PRESET_FABRICS`.
 */

import type { FabricProperty } from '../../types';
import {
  ENHANCED_PRESET_FABRICS,
  getEnhancedFabricById
} from '../../engine/fabric/fabric-presets';
import type { EnhancedFabricProperty, FabricLookupResult } from '../../engine/fabric/fabric-types';

export const CANONICAL_SIX_FABRIC_IDS = [
  'wool-crepe',
  'cotton-twill',
  'silk-charmeuse',
  'linen-heavy',
  'selvedge-denim',
  'ponte-roma'
] as const;

export type CanonicalFabricId = (typeof CANONICAL_SIX_FABRIC_IDS)[number];

/**
 * Preserves legacy display labels for the original 5 Creative Studio entries
 * while keeping `ENHANCED_PRESET_FABRICS` as the single source of truth for all
 * physical, directional, shrinkage, stretch, molding, and handling metadata.
 */
const STUDIO_DISPLAY_METADATA_BY_ID: Readonly<
  Record<CanonicalFabricId, { readonly name: string; readonly composition: string }>
> = {
  'wool-crepe': {
    name: 'Virgin Wool Crepe',
    composition: '100% Wool (320 g/m²)'
  },
  'cotton-twill': {
    name: 'Japanese Compact Cotton Twill',
    composition: '100% Organic Combed Cotton (280 g/m²)'
  },
  'silk-charmeuse': {
    name: 'Mulberry Silk Charmeuse',
    composition: '100% Silk (19 momme, 82 g/m²)'
  },
  'linen-heavy': {
    name: 'Artisanal Belgian Linen',
    composition: '100% Flax Linen (340 g/m²)'
  },
  'selvedge-denim': {
    name: 'Raw Kuroki Selvedge Denim',
    composition: '100% Ring-Spun Cotton (13.5 oz)'
  },
  'ponte-roma': {
    name: 'Milano Ponte di Roma Double Knit',
    composition: '68% Rayon / 28% Nylon / 4% Spandex (360 g/m²)'
  }
};

export interface BridgedFabricCatalogEntry {
  readonly baseFabric: FabricProperty;
  readonly enhancedFabric: EnhancedFabricProperty;
  readonly evidenceTierLabel: string;
  readonly isLaboratoryCalibrated: boolean;
}

function projectToBaseFabricProperty(enhanced: EnhancedFabricProperty): FabricProperty {
  const display =
    enhanced.id in STUDIO_DISPLAY_METADATA_BY_ID
      ? STUDIO_DISPLAY_METADATA_BY_ID[enhanced.id as CanonicalFabricId]
      : { name: enhanced.name, composition: enhanced.composition };

  return {
    id: enhanced.id,
    name: display.name,
    composition: display.composition,
    weight: enhanced.weight,
    stretch: enhanced.stretch,
    recommendedEaseCm: {
      waist: enhanced.recommendedEaseCm.waist,
      hip: enhanced.recommendedEaseCm.hip,
      ...(enhanced.recommendedEaseCm.bust !== undefined
        ? { bust: enhanced.recommendedEaseCm.bust }
        : {})
    },
    drapeDescription: enhanced.drapeDescription
  };
}

export function classifyFabricEvidenceTier(enhanced: EnhancedFabricProperty): {
  readonly label: string;
  readonly isLaboratoryCalibrated: boolean;
} {
  if (enhanced.provenance === 'laboratory-tested' && enhanced.isVerified) {
    return {
      label: `Laboratory-Tested (${enhanced.testStandard ?? 'Standard Verified'})`,
      isLaboratoryCalibrated: true
    };
  }
  if (enhanced.provenance === 'supplier-declared') {
    return {
      label: enhanced.isVerified
        ? 'Supplier-Declared (Verified Mill Spec)'
        : 'Supplier-Declared (Unverified)',
      isLaboratoryCalibrated: false
    };
  }
  if (enhanced.provenance === 'user-entered') {
    return {
      label: 'User-Entered Atelier Measurement (Unverified)',
      isLaboratoryCalibrated: false
    };
  }
  return {
    label: 'Illustrative Reference Prior (Unverified — Not Lab-Calibrated)',
    isLaboratoryCalibrated: false
  };
}

/**
 * Deterministic ordered bridge of all six canonical fabrics derived from `ENHANCED_PRESET_FABRICS`.
 */
export const BRIDGED_FABRIC_CATALOG: readonly BridgedFabricCatalogEntry[] = Object.freeze(
  CANONICAL_SIX_FABRIC_IDS.map(id => {
    const lookup = getEnhancedFabricById(id);
    if (lookup.status !== 'found') {
      throw new Error(
        `Fabric catalog bridge invariant violation: expected "${id}" in ENHANCED_PRESET_FABRICS.`
      );
    }
    const enhancedFabric = lookup.fabric;
    const tier = classifyFabricEvidenceTier(enhancedFabric);
    return Object.freeze({
      baseFabric: Object.freeze(projectToBaseFabricProperty(enhancedFabric)),
      enhancedFabric,
      evidenceTierLabel: tier.label,
      isLaboratoryCalibrated: tier.isLaboratoryCalibrated
    });
  })
);

/**
 * Unified 6-entry `FabricProperty[]` projection (indices 0..4 preserved verbatim, index 5 = `ponte-roma`).
 */
export const UNIFIED_PRESET_FABRICS: readonly FabricProperty[] = Object.freeze(
  BRIDGED_FABRIC_CATALOG.map(entry => entry.baseFabric)
);

/**
 * Resolves a bridged entry by fabric ID (fail-closed: returns null for unknown IDs, never silently substitutes wool-crepe).
 */
export function getBridgedFabricById(fabricId?: string | null): BridgedFabricCatalogEntry | null {
  if (!fabricId || fabricId.trim() === '') return null;
  const trimmed = fabricId.trim();
  const direct = BRIDGED_FABRIC_CATALOG.find(e => e.baseFabric.id === trimmed);
  if (direct) return direct;

  const fallbackLookup: FabricLookupResult = getEnhancedFabricById(trimmed);
  if (fallbackLookup.status !== 'found') return null;
  const tier = classifyFabricEvidenceTier(fallbackLookup.fabric);
  return {
    baseFabric: projectToBaseFabricProperty(fallbackLookup.fabric),
    enhancedFabric: fallbackLookup.fabric,
    evidenceTierLabel: tier.label,
    isLaboratoryCalibrated: tier.isLaboratoryCalibrated
  };
}

/**
 * Returns the canonical `EnhancedFabricProperty` list count parity check helper.
 */
export function getAllEnhancedPresetFabrics(): readonly EnhancedFabricProperty[] {
  return ENHANCED_PRESET_FABRICS;
}
