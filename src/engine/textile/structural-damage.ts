/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Textile-Specific Structural Damage & Tearing Engine
 *
 * Explicitly differentiates damage topology and mechanics between textile families:
 *
 * 1. WOVEN DAMAGE MECHANICS:
 *    - Yarn axial tensile breakage when ε >= ε_break or T >= F_break
 *    - Broken yarn pullout (reduced interlacing friction & axial retraction of severed ends)
 *    - Progressive interlacing crossover failure (adjacent warp/weft stress concentration)
 *
 * 2. KNITTED DAMAGE MECHANICS:
 *    - Yarn breakage at strained loop leg or head
 *    - Loop head-to-foot disconnection
 *    - Stitch unraveling along the course & vertical wale ladder / run propagation
 *      traversing `interlockedAboveLoopId` / `interlockedBelowLoopId`!
 *
 * Emits synchronized broken-segment masks, retracted 3D yarn geometry, unraveled loop IDs,
 * and damage severity scalars for the 3D Structural Explorer.
 */

import type { TextileRucAssembly } from './woven-engine';
import { updateBishopFrames, type YarnCenterline } from './yarn-geometry';

export type DamageMode = 'woven-tear-pullout' | 'knitted-unravel-run';

export interface StructuralDamageEvent {
  readonly step: number;
  readonly kind:
    | 'yarn-rupture'
    | 'woven-pullout'
    | 'woven-interlacing-failure'
    | 'knitted-loop-disconnect'
    | 'knitted-wale-run';
  readonly yarnIndex: number;
  readonly segmentIndex: number;
  readonly loopId?: number;
  readonly description: string;
}

export interface StructuralDamageSimulationResult {
  readonly mode: DamageMode;
  readonly appliedOverloadRatio: number;
  /** Deformed/retracted yarn centerlines reflecting severed ends or unraveled loops */
  readonly damagedYarns: readonly YarnCenterline[];
  /** Per-yarn broken segment bitmasks (1 = severed, omitted from swept mesh) */
  readonly brokenSegmentsByYarn: readonly Uint8Array[];
  /** Per-yarn per-vertex damage intensity [0..1] for 3D Structural Explorer heatmap */
  readonly vertexDamageField: readonly Float32Array[];
  /** Broken interlacing crossover indices (Woven) */
  readonly failedCrossoverIndices: readonly number[];
  /** Disconnected / unraveled knitted loop IDs forming vertical ladder runs (Knitted) */
  readonly unraveledLoopIds: readonly number[];
  /** Ordered sequence of damage events */
  readonly events: readonly StructuralDamageEvent[];
  /** Fraction of load-bearing structure intact ∈ [0, 1] */
  readonly residualIntegrityRatio: number;
}

function cloneYarns(yarns: readonly YarnCenterline[]): YarnCenterline[] {
  return yarns.map(y => ({
    ...y,
    positions: new Float32Array(y.positions),
    restPositions: new Float32Array(y.restPositions),
    arcLengths: new Float32Array(y.arcLengths),
    restEdgeLengths: new Float32Array(y.restEdgeLengths),
    tangents: new Float32Array(y.tangents),
    bishopU: new Float32Array(y.bishopU),
    bishopV: new Float32Array(y.bishopV),
    twistAngles: new Float32Array(y.twistAngles),
    restTwistDiffs: new Float32Array(y.restTwistDiffs),
    radiusMajor: new Float32Array(y.radiusMajor),
    radiusMinor: new Float32Array(y.radiusMinor)
  }));
}

/**
 * Simulates physically structured damage initiation and propagation on a Woven or Knitted RUC.
 *
 * @param ruc Reference RUC assembly
 * @param overloadRatio Dimensionless load intensity relative to breaking threshold:
 *   < 1.0: intact elastic pre-damage warning
 *   1.0..1.35: localized yarn rupture + initial pullout / loop disconnect
 *   1.35..2.0: progressive woven tear/interlacing release OR knitted vertical wale ladder run
 * @param seedYarnIndex Optional target yarn index (defaults to central yarn)
 */
export function simulateTextileStructuralDamage(
  ruc: TextileRucAssembly,
  overloadRatio: number,
  seedYarnIndex?: number
): StructuralDamageSimulationResult {
  const yarns = cloneYarns(ruc.yarns);
  const brokenSegmentsByYarn = yarns.map(y => new Uint8Array(Math.max(1, y.vertexCount - 1)));
  const vertexDamageField = yarns.map(y => new Float32Array(y.vertexCount));
  const failedCrossoverIndices: number[] = [];
  const unraveledLoopIds: number[] = [];
  const events: StructuralDamageEvent[] = [];

  const ratio = Math.max(0, Math.min(2.5, overloadRatio));
  const isWoven = ruc.family === 'woven';

  if (ratio < 0.98) {
    // Sub-threshold localized stress concentration without structural rupture
    const centerY = seedYarnIndex ?? Math.floor(yarns.length * 0.5);
    const target = yarns[Math.min(yarns.length - 1, Math.max(0, centerY))];
    if (target) {
      const mid = Math.floor(target.vertexCount * 0.5);
      for (let i = Math.max(0, mid - 3); i <= Math.min(target.vertexCount - 1, mid + 3); i++) {
        vertexDamageField[target.yarnIndex][i] = Math.max(0, (ratio - 0.5) * 0.8);
      }
    }
    return {
      mode: isWoven ? 'woven-tear-pullout' : 'knitted-unravel-run',
      appliedOverloadRatio: ratio,
      damagedYarns: yarns,
      brokenSegmentsByYarn,
      vertexDamageField,
      failedCrossoverIndices,
      unraveledLoopIds,
      events,
      residualIntegrityRatio: 1.0
    };
  }

  if (isWoven) {
    // WOVEN STRUCTURAL DAMAGE:
    // 1. Sever central warp yarn(s) at mid-span crossover
    // 2. Retract broken yarn ends outward (snap-back & pullout friction slip)
    // 3. Release adjacent interlacing crossovers & propagate tear to neighboring warp yarns at high overload
    const warpYarns = yarns.filter(y => y.role === 'warp');
    const centerWarpIdx =
      seedYarnIndex !== undefined && seedYarnIndex < warpYarns.length
        ? seedYarnIndex
        : Math.floor(warpYarns.length * 0.5);

    const tearCount =
      ratio >= 1.65 ? Math.min(warpYarns.length, 3) : ratio >= 1.25 ? Math.min(warpYarns.length, 2) : 1;

    const brokenWarpIndices = new Set<number>();
    for (let k = 0; k < tearCount; k++) {
      const offset = k === 0 ? 0 : k % 2 === 1 ? Math.ceil(k / 2) : -Math.ceil(k / 2);
      const wIdx = Math.max(0, Math.min(warpYarns.length - 1, centerWarpIdx + offset));
      brokenWarpIndices.add(wIdx);
    }

    const rucLy = ruc.unitCellSizeM[1];
    let stepNum = 1;

    for (const wIdx of brokenWarpIndices) {
      const yarn = warpYarns[wIdx];
      const yGlobal = yarn.yarnIndex;
      const midSeg = Math.floor((yarn.vertexCount - 1) * 0.5);

      // Sever 2 adjacent segments at the fracture plane so broken gap is unmistakably visible
      brokenSegmentsByYarn[yGlobal][midSeg] = 1;
      if (midSeg + 1 < brokenSegmentsByYarn[yGlobal].length) {
        brokenSegmentsByYarn[yGlobal][midSeg + 1] = 1;
      }

      events.push({
        step: stepNum++,
        kind: 'yarn-rupture',
        yarnIndex: yGlobal,
        segmentIndex: midSeg,
        description: `Warp yarn #${wIdx + 1} ruptured at segment ${midSeg} under ${(ratio * 100).toFixed(0)}% breaking load.`
      });

      // Pullout retraction of severed ends modulated by yarn surface kinetic friction (lower friction = deeper pullout)
      const muK = Math.max(0.08, yarn.definition.fiber.surfaceKineticFriction);
      const pulloutDisp = Math.min(rucLy * 0.14, (0.045 * rucLy * (ratio - 0.7)) / Math.sqrt(muK));

      for (let i = 0; i < yarn.vertexCount; i++) {
        const distFromBreak = Math.abs(i - midSeg);
        const decay = Math.exp(-distFromBreak / 5.5);
        vertexDamageField[yGlobal][i] = Math.min(1, decay * 1.1);

        // Retract left half downward (-Y) and right half upward (+Y), curling slightly out-of-plane (+Z)
        const dirY = i <= midSeg ? -1 : 1;
        yarn.positions[i * 3 + 1] += dirY * pulloutDisp * decay;
        yarn.positions[i * 3 + 2] += yarn.definition.radiusMinorM * 1.4 * decay * (i <= midSeg ? 1 : -1);
      }

      events.push({
        step: stepNum++,
        kind: 'woven-pullout',
        yarnIndex: yGlobal,
        segmentIndex: midSeg,
        description: `Severed warp #${wIdx + 1} retracted ${(pulloutDisp * 1000).toFixed(2)} mm against μ_k=${muK.toFixed(2)} interlacing friction.`
      });

      // Mark interlacing crossovers along the broken warp near mid-span as released
      ruc.interlacingNodes.forEach((node, nIdx) => {
        if (node.warpIndex === wIdx && Math.abs(node.warpVertexIndex - midSeg) <= 6) {
          failedCrossoverIndices.push(nIdx);
        }
      });

      updateBishopFrames(yarn);
    }

    if (failedCrossoverIndices.length > 0) {
      events.push({
        step: stepNum++,
        kind: 'woven-interlacing-failure',
        yarnIndex: centerWarpIdx,
        segmentIndex: 0,
        description: `${failedCrossoverIndices.length} warp/weft interlacing contact crossovers released around tear opening.`
      });
    }

    const residualIntegrityRatio = Math.max(0.1, 1 - brokenWarpIndices.size / Math.max(1, warpYarns.length));

    return {
      mode: 'woven-tear-pullout',
      appliedOverloadRatio: ratio,
      damagedYarns: yarns,
      brokenSegmentsByYarn,
      vertexDamageField,
      failedCrossoverIndices,
      unraveledLoopIds: [],
      events,
      residualIntegrityRatio
    };
  }

  // KNITTED STRUCTURAL DAMAGE:
  // 1. Rupture yarn at a loop leg in the central course/wale
  // 2. Disconnect that loop head from the interlocking loop above/below
  // 3. Propagate vertical wale ladder / run along the wale column by unwinding loop arches into horizontal ladder bars!
  const loops = ruc.knittedLoops;
  const loopById = new Map(loops.map(l => [l.loopId, l]));
  const midLoop = loops[Math.floor(loops.length * 0.5)];
  let stepNum = 1;

  if (midLoop) {
    const seedYarn = yarns[midLoop.yarnIndex];
    const breakSeg = Math.min(seedYarn.vertexCount - 2, Math.max(0, midLoop.leftLegVertexIndex));
    brokenSegmentsByYarn[midLoop.yarnIndex][breakSeg] = 1;

    events.push({
      step: stepNum++,
      kind: 'yarn-rupture',
      yarnIndex: midLoop.yarnIndex,
      segmentIndex: breakSeg,
      loopId: midLoop.loopId,
      description: `Course ${midLoop.courseIndex + 1}, Wale ${midLoop.waleIndex + 1} yarn ruptured at loop leg.`
    });

    // Traverse vertical wale chain upward & downward to propagate ladder/run
    const maxRunDepth =
      ratio >= 1.55 ? 6 : ratio >= 1.2 ? 3 : 1;

    const visited = new Set<number>([midLoop.loopId]);
    const queue: Array<{ readonly id: number; readonly depth: number }> = [{ id: midLoop.loopId, depth: 0 }];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const node = loopById.get(cur.id);
      if (!node) continue;
      unraveledLoopIds.push(node.loopId);

      // Unravel the loop geometrically: flatten its arched loop head downward into a taut horizontal ladder bar!
      const y = yarns[node.yarnIndex];
      const v0 = node.vertexStart;
      const v1 = node.vertexEnd;
      const p0x = y.positions[v0 * 3];
      const p0y = y.positions[v0 * 3 + 1];
      const p0z = y.positions[v0 * 3 + 2];
      const p1x = y.positions[v1 * 3];
      const p1y = y.positions[v1 * 3 + 1];
      const p1z = y.positions[v1 * 3 + 2];

      // Interlock resists runs more strongly than single jersey due to double-bed interlocking
      const runUnwindFactor =
        ruc.subtype === 'interlock' ? 0.45 : ruc.subtype === 'rib' ? 0.72 : 0.92;
      const severity = Math.max(0.25, 1 - cur.depth * 0.14) * runUnwindFactor;

      for (let v = v0; v <= v1; v++) {
        const frac = (v - v0) / Math.max(1, v1 - v0);
        const lineX = p0x + (p1x - p0x) * frac;
        const lineY = p0y + (p1y - p0y) * frac;
        const lineZ = p0z + (p1z - p0z) * frac;
        // Blend loop centerline toward straight horizontal ladder thread
        y.positions[v * 3] = y.positions[v * 3] * (1 - severity) + lineX * severity;
        y.positions[v * 3 + 1] = y.positions[v * 3 + 1] * (1 - severity) + lineY * severity;
        y.positions[v * 3 + 2] = y.positions[v * 3 + 2] * (1 - severity) + lineZ * severity;
        vertexDamageField[node.yarnIndex][v] = Math.min(1, 0.45 + severity * 0.65);
      }

      updateBishopFrames(y);

      if (cur.depth === 0) {
        events.push({
          step: stepNum++,
          kind: 'knitted-loop-disconnect',
          yarnIndex: node.yarnIndex,
          segmentIndex: node.headVertexIndex,
          loopId: node.loopId,
          description: `Loop #${node.loopId} disconnected from adjacent interlocking wale stitches.`
        });
      } else {
        events.push({
          step: stepNum++,
          kind: 'knitted-wale-run',
          yarnIndex: node.yarnIndex,
          segmentIndex: node.headVertexIndex,
          loopId: node.loopId,
          description: `Vertical ladder run propagated to Course ${node.courseIndex + 1}, Wale ${node.waleIndex + 1} (unwind ${(severity * 100).toFixed(0)}%).`
        });
      }

      if (cur.depth < maxRunDepth) {
        if (node.interlockedAboveLoopId >= 0 && !visited.has(node.interlockedAboveLoopId)) {
          visited.add(node.interlockedAboveLoopId);
          queue.push({ id: node.interlockedAboveLoopId, depth: cur.depth + 1 });
        }
        if (node.interlockedBelowLoopId >= 0 && !visited.has(node.interlockedBelowLoopId)) {
          visited.add(node.interlockedBelowLoopId);
          queue.push({ id: node.interlockedBelowLoopId, depth: cur.depth + 1 });
        }
      }
    }
  }

  const residualIntegrityRatio = Math.max(
    0.15,
    1 - unraveledLoopIds.length / Math.max(1, loops.length)
  );

  return {
    mode: 'knitted-unravel-run',
    appliedOverloadRatio: ratio,
    damagedYarns: yarns,
    brokenSegmentsByYarn,
    vertexDamageField,
    failedCrossoverIndices: [],
    unraveledLoopIds,
    events,
    residualIntegrityRatio
  };
}
