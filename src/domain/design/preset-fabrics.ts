/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FabricProperty } from '../../types';
import { UNIFIED_PRESET_FABRICS } from './fabric-catalog-bridge';

/**
 * Canonical six-fabric catalog projection derived from `ENHANCED_PRESET_FABRICS`
 * via `fabric-catalog-bridge.ts` (D-C2):
 * indices 0..4 preserve the original 5 Creative Studio fabrics verbatim,
 * index 5 appends `ponte-roma`.
 */
export const PRESET_FABRICS: FabricProperty[] = [...UNIFIED_PRESET_FABRICS];
