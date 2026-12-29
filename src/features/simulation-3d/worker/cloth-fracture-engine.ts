/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Real-Time Cloth Tearing, Snagging & Viscoelastic Frayed Yarn Bridge Engine.
 *
 * Inspired by Andrey Martynov's ("Blender Wizardry") viral interactive cloth tearing & snagging
 * simulations and fracture-mechanics textile modeling:
 *
 * 1. Interactive Tear / Snag Fracture:
 *    - `tear` mode rips fabric organically along a 3D drag path, severing structural/shear springs
 *      and opening ragged tears while spawning stretched viscoelastic frayed yarn strands that
 *      bridge opposing tear lips!
 *    - `snag` mode creates directional knitwear/hosiery ladders & snags along warp/wale columns
 *      with taut bridging cross-threads.
 * 2. Live Over-Tension Auto-Tear (Interactive Pull-to-Rip):
 *    - When enabled, monitors stretch springs every step. Whenever local engineering strain
 *      exceeds the fabric's tensile breaking threshold (e.g. from hard live Grab pulling),
 *      fractures the highest-stress spring and its weakest adjacent triangle, propagating an
 *      organic tear along the stress concentration with live stretched frayed yarn bridges!
 * 3. Viscoelastic Frayed Yarn Bridge Dynamics:
 *    - Bridging fibers exert realistic fibrous drag across the opening rip until their stretch
 *      ratio exceeds each yarn's stochastic rupture elongation (1.65x..2.95x), at which point
 *      individual yarns snap into swaying loose fray tails along the torn fabric rim!
 *
 * Pure zero-DOM TypeScript, deterministic PRNG, fully reversible via `healCuts()`.
 */

export type CutFractureMode = 'slash' | 'tear' | 'snag';

export interface FrayedYarnStrand {
  /** Vertex on lip A of the torn cloth */
  readonly a: number;
  /** Vertex on lip B of the torn cloth */
  readonly b: number;
  /** Initial length at moment of tear creation [m] */
  readonly restLen: number;
  /** Yarn tensile rupture ratio (e.g. 1.7..2.9 -> snaps when dist > restLen * ruptureRatio) */
  readonly ruptureRatio: number;
  /** Fiber stiffness [N/m] providing subtle fibrous drag before snapping */
  readonly stiffness: number;
  /** 0 = intact taut bridging yarn, 1 = snapped loose dangling fiber tail */
  snapped: boolean;
  /** Normalized tension in [0..1] for taut highlight shading */
  tension: number;
  /** Deterministic pseudo-random dangle offset for snapped fiber tails */
  readonly seed: number;
  /** Optional garment color tint index (base vertex a) */
  readonly sourceVertex: number;
  /** Vertical stagger offset [m] for multi-rung horizontal ladder cross-yarns */
  readonly rungOffsetY?: number;
}

export interface TensileSpringLike {
  readonly a: number;
  readonly b: number;
  readonly restLength: number;
  readonly kind: string;
  severed?: boolean;
}

export interface AutoTearStepResult {
  readonly fracturedSprings: number;
  readonly fracturedTriangles: number;
  readonly spawnedStrands: number;
  readonly fracturedVertices?: readonly number[];
}

/** Deterministic fast hash in [0, 1) so torn fiber variation is reproducible in unit tests */
export function deterministicFiberHash(a: number, b: number, salt = 0): number {
  let x = (a * 73856093) ^ (b * 19349663) ^ (salt * 83492791);
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = (x >>> 16) ^ x;
  return (x >>> 0) / 4294967296;
}

/**
 * Spawns a frayed yarn bridge strand between vertices (a, b) if not duplicated and under budget.
 * For knit snags / lenticular tears, also spawns staggered horizontal ladder cross-rungs so open
 * tears exhibit authentic bridging threads spanning across the cavity.
 */
export function trySpawnFrayedYarn(
  strands: FrayedYarnStrand[],
  a: number,
  b: number,
  positions: Float32Array,
  maxStrands = 480,
  isKnitSnag = false
): boolean {
  if (strands.length >= maxStrands || a === b) return false;
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  let existingCount = 0;
  for (let i = 0; i < strands.length; i++) {
    const s = strands[i];
    const slo = s.a < s.b ? s.a : s.b;
    const shi = s.a < s.b ? s.b : s.a;
    if (slo === lo && shi === hi) existingCount++;
  }
  const targetRungs = isKnitSnag ? 3 : 2;
  if (existingCount >= targetRungs) return false;

  const a3 = a * 3;
  const b3 = b * 3;
  if (a3 + 2 >= positions.length || b3 + 2 >= positions.length) return false;
  const dist = Math.hypot(
    positions[b3] - positions[a3],
    positions[b3 + 1] - positions[a3 + 1],
    positions[b3 + 2] - positions[a3 + 2]
  );

  let spawnedAny = false;
  for (let rung = existingCount; rung < targetRungs && strands.length < maxStrands; rung++) {
    const h1 = deterministicFiberHash(lo, hi, 11 + rung * 17);
    const h2 = deterministicFiberHash(lo, hi, 29 + rung * 23);
    const restLen = Math.max(0.006, dist * (0.82 + 0.28 * h1));
    // Knit snags & ladder rungs stretch further into iconic bridging threads before snapping!
    const ruptureRatio = isKnitSnag ? 2.6 + h2 * 1.65 : 1.9 + h2 * 1.35;
    const rungSpreadM = isKnitSnag ? 0.0065 : 0.0042;
    const rungOffsetY = (rung - (targetRungs - 1) * 0.5) * rungSpreadM;

    strands.push({
      a,
      b,
      restLen,
      ruptureRatio,
      stiffness: isKnitSnag ? 0.14 : 0.085,
      snapped: false,
      tension: 0.25,
      seed: h1,
      sourceVertex: a,
      rungOffsetY
    });
    spawnedAny = true;
  }
  return spawnedAny;
}

/**
 * Propagates a dropped-stitch knit ladder-run field (`0..1` per vertex) upward and downward
 * along warp/wale spring chains from newly torn vertices. Produces the realistic vertical
 * semi-sheer run trail extending above and below an open stocking/knit tear!
 */
export function propagateKnitLadderRunField(
  ladderDamage: Float32Array,
  seedVertices: readonly number[],
  springs: readonly TensileSpringLike[],
  maxRings = 7,
  ringDecay = 0.76
): boolean {
  if (ladderDamage.length === 0 || seedVertices.length === 0 || springs.length === 0) {
    return false;
  }
  const nVerts = ladderDamage.length;
  // Build lightweight warp-only adjacency for vertical wale run propagation
  const warpAdj = new Map<number, number[]>();
  for (let c = 0; c < springs.length; c++) {
    const sp = springs[c];
    if (sp.kind !== 'warp' && sp.kind !== 'bend-warp') continue;
    let la = warpAdj.get(sp.a);
    if (!la) {
      la = [];
      warpAdj.set(sp.a, la);
    }
    la.push(sp.b);
    let lb = warpAdj.get(sp.b);
    if (!lb) {
      lb = [];
      warpAdj.set(sp.b, lb);
    }
    lb.push(sp.a);
  }

  let modified = false;
  let frontier: Array<{ v: number; dmg: number }> = [];
  for (let i = 0; i < seedVertices.length; i++) {
    const v = seedVertices[i];
    if (v >= 0 && v < nVerts) {
      if (ladderDamage[v] < 1.0) {
        ladderDamage[v] = 1.0;
        modified = true;
      }
      frontier.push({ v, dmg: 1.0 });
    }
  }

  for (let ring = 0; ring < maxRings && frontier.length > 0; ring++) {
    const nextFrontier: Array<{ v: number; dmg: number }> = [];
    for (let i = 0; i < frontier.length; i++) {
      const { v, dmg } = frontier[i];
      const nextDmg = dmg * ringDecay;
      if (nextDmg < 0.06) continue;
      const neighbors = warpAdj.get(v);
      if (!neighbors) continue;
      for (let j = 0; j < neighbors.length; j++) {
        const nb = neighbors[j];
        if (nb < 0 || nb >= nVerts) continue;
        if (nextDmg > ladderDamage[nb] + 0.01) {
          ladderDamage[nb] = Math.min(1.0, nextDmg);
          nextFrontier.push({ v: nb, dmg: nextDmg });
          modified = true;
        }
      }
    }
    frontier = nextFrontier;
  }

  return modified;
}

/**
 * Evaluates live over-tension tensile fracture on stretch springs using an anisotropic
 * Griffith crack-tip stress intensity factor (K_I):
 *
 * - Intact springs adjacent to an existing crack tip receive a 1.48x stress concentration
 *   amplification so tears unzip organically into clean lenticular / spindle openings instead
 *   of scattered jagged pinholes.
 * - Safely bounds fracture rate to `maxFracturesPerStep` (default 3) so rips open smoothly
 *   across frames with multi-rung bridging cross-yarns.
 */
export function evaluateOverTensionAutoTear(
  positions: Float32Array,
  invMass: Float32Array,
  springs: readonly TensileSpringLike[],
  baseIndices: Uint32Array,
  cutTriangleMask: Uint8Array,
  tetherTopVertex: Int32Array,
  strands: FrayedYarnStrand[],
  tearStrainThreshold = 0.42,
  focusCenter?: readonly [number, number, number] | null,
  focusRadiusM = 0.24,
  maxFracturesPerStep = 3,
  ladderDamage?: Float32Array | null
): AutoTearStepResult {
  const nSprings = springs.length;
  if (nSprings === 0 || baseIndices.length === 0) {
    return { fracturedSprings: 0, fracturedTriangles: 0, spawnedStrands: 0 };
  }

  const threshold = Math.max(0.18, Math.min(1.6, tearStrainThreshold));
  const useFocus = Boolean(focusCenter);
  const fcx = focusCenter ? focusCenter[0] : 0;
  const fcy = focusCenter ? focusCenter[1] : 0;
  const fcz = focusCenter ? focusCenter[2] : 0;
  const fRadSq = focusRadiusM * focusRadiusM;

  // Identify existing crack-tip vertices for Griffith K_I stress concentration
  const crackTipVerts = new Set<number>();
  for (let c = 0; c < nSprings; c++) {
    const sp = springs[c];
    if (sp.severed && (sp.kind === 'warp' || sp.kind === 'weft' || sp.kind === 'shear')) {
      crackTipVerts.add(sp.a);
      crackTipVerts.add(sp.b);
    }
  }

  // Find up to `maxFracturesPerStep` highest effective-strain intact stretch springs above threshold
  const candIndices: number[] = [];
  const candStrains: number[] = [];

  for (let c = 0; c < nSprings; c++) {
    const sp = springs[c];
    if (sp.severed) continue;
    if (sp.kind !== 'warp' && sp.kind !== 'weft' && sp.kind !== 'shear') continue;
    if (sp.restLength < 1e-4) continue;
    const a = sp.a;
    const b = sp.b;
    if (invMass[a] <= 0 && invMass[b] <= 0) continue;

    const a3 = a * 3;
    const b3 = b * 3;
    const dx = positions[b3] - positions[a3];
    const dy = positions[b3 + 1] - positions[a3 + 1];
    const dz = positions[b3 + 2] - positions[a3 + 2];
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const rawStrain = (dist - sp.restLength) / sp.restLength;

    // Griffith crack-tip stress intensity amplification (K_I): cracks prefer extending along tips!
    const touchesTip = crackTipVerts.has(a) || crackTipVerts.has(b);
    const kFactor = touchesTip ? (sp.kind === 'weft' ? 1.52 : 1.38) : 1.0;
    const effStrain = rawStrain * kFactor;
    if (effStrain <= threshold) continue;

    if (useFocus) {
      const mx = 0.5 * (positions[a3] + positions[b3]) - fcx;
      const my = 0.5 * (positions[a3 + 1] + positions[b3 + 1]) - fcy;
      const mz = 0.5 * (positions[a3 + 2] + positions[b3 + 2]) - fcz;
      if (mx * mx + my * my + mz * mz > fRadSq) continue;
    }

    // Keep top `maxFracturesPerStep` candidates sorted descending by effective strain
    let insertAt = candStrains.length;
    for (let k = 0; k < candStrains.length; k++) {
      if (effStrain > candStrains[k]) {
        insertAt = k;
        break;
      }
    }
    if (insertAt < maxFracturesPerStep) {
      candIndices.splice(insertAt, 0, c);
      candStrains.splice(insertAt, 0, effStrain);
      if (candIndices.length > maxFracturesPerStep) {
        candIndices.pop();
        candStrains.pop();
      }
    }
  }

  if (candIndices.length === 0) {
    return { fracturedSprings: 0, fracturedTriangles: 0, spawnedStrands: 0 };
  }

  const severedEdgeKeys = new Set<number>();
  const fracturedVertSet = new Set<number>();
  const stride = Math.max(65536, Math.floor(positions.length / 3) + 1);
  let fracturedSprings = 0;
  let spawnedStrands = 0;

  for (let i = 0; i < candIndices.length; i++) {
    const sp = springs[candIndices[i]];
    sp.severed = true;
    fracturedSprings++;
    fracturedVertSet.add(sp.a);
    fracturedVertSet.add(sp.b);
    if (sp.kind === 'warp' && sp.b < tetherTopVertex.length) {
      tetherTopVertex[sp.b] = -1;
    }
    const lo = sp.a < sp.b ? sp.a : sp.b;
    const hi = sp.a < sp.b ? sp.b : sp.a;
    severedEdgeKeys.add(lo * stride + hi);

    // Spawn multi-rung horizontal bridging yarns across the opening tear
    const isWeftLadder = sp.kind === 'weft' || sp.kind === 'shear';
    if (trySpawnFrayedYarn(strands, sp.a, sp.b, positions, 480, isWeftLadder)) {
      spawnedStrands++;
    }
  }

  // Open any intact triangle whose edge just ruptured so the tear splits visually right away!
  const totalTris = Math.floor(baseIndices.length / 3);
  let fracturedTriangles = 0;
  for (let t = 0; t < totalTris; t++) {
    if (cutTriangleMask[t]) continue;
    const t3 = t * 3;
    const a = baseIndices[t3];
    const b = baseIndices[t3 + 1];
    const c = baseIndices[t3 + 2];
    const kAB = (a < b ? a : b) * stride + (a < b ? b : a);
    const kBC = (b < c ? b : c) * stride + (b < c ? c : b);
    const kCA = (c < a ? c : a) * stride + (c < a ? a : c);
    if (severedEdgeKeys.has(kAB) || severedEdgeKeys.has(kBC) || severedEdgeKeys.has(kCA)) {
      cutTriangleMask[t] = 1;
      fracturedTriangles++;
    }
  }

  const fracturedVertices = Array.from(fracturedVertSet);
  if (ladderDamage && fracturedVertices.length > 0) {
    propagateKnitLadderRunField(ladderDamage, fracturedVertices, springs, 7, 0.76);
  }

  return { fracturedSprings, fracturedTriangles, spawnedStrands, fracturedVertices };
}

/**
 * Steps viscoelastic frayed yarn bridge strands:
 * - Intact strands gently pull opposing tear lips with realistic fibrous resistance until
 *   they elongate beyond `restLen * ruptureRatio`, then snap dramatically!
 * - Builds compact 3D line-segment positions (`[ax,ay,az, bx,by,bz, ...]`) AND tension-shaded
 *   RGB vertex colors (`segmentColors`) for WebGL rendering of BOTH taut stretched bridge fibers
 *   (bright luminous tension sheen) AND short swaying broken fray tails!
 */
export function stepFrayedYarnStrands(
  strands: FrayedYarnStrand[],
  positions: Float32Array,
  invMass: Float32Array,
  simTimeSec: number,
  windX: number,
  windZ: number
): {
  readonly segmentPositions: Float32Array;
  readonly segmentColors: Float32Array;
  readonly intactCount: number;
  readonly snappedCount: number;
} {
  if (strands.length === 0) {
    return {
      segmentPositions: new Float32Array(0),
      segmentColors: new Float32Array(0),
      intactCount: 0,
      snappedCount: 0
    };
  }

  const nVerts = Math.floor(positions.length / 3);
  // Each intact strand emits 2 micro-segments (3-point subtle gravity catenary sag),
  // each snapped strand emits 1 dangling frayed fiber tail at lip A and 1 at lip B (2 segments total!)
  const segPos = new Float32Array(strands.length * 12);
  const segCol = new Float32Array(strands.length * 12);
  let writeIdx = 0;
  let intactCount = 0;
  let snappedCount = 0;

  for (let i = 0; i < strands.length; i++) {
    const s = strands[i];
    if (s.a >= nVerts || s.b >= nVerts) continue;
    const a3 = s.a * 3;
    const b3 = s.b * 3;
    const rungOffY = s.rungOffsetY ?? 0;
    const ax = positions[a3];
    const ay = positions[a3 + 1] + rungOffY;
    const az = positions[a3 + 2];
    const bx = positions[b3];
    const by = positions[b3 + 1] + rungOffY;
    const bz = positions[b3 + 2];

    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (!s.snapped) {
      const stretchRatio = dist / Math.max(0.004, s.restLen);
      if (stretchRatio > s.ruptureRatio || dist > 0.16) {
        s.snapped = true;
        s.tension = 0;
      } else {
        // Gentle viscoelastic fibrous resistance across the opening tear
        if (stretchRatio > 1.05 && dist > 1e-5) {
          const wA = invMass[s.a];
          const wB = invMass[s.b];
          const wSum = wA + wB;
          if (wSum > 0) {
            const corr = Math.min(0.0022, (dist - s.restLen) * s.stiffness) / dist;
            const fa = corr * (wA / wSum);
            const fb = corr * (wB / wSum);
            positions[a3] += dx * fa;
            positions[a3 + 1] += dy * fa;
            positions[a3 + 2] += dz * fa;
            positions[b3] -= dx * fb;
            positions[b3 + 1] -= dy * fb;
            positions[b3 + 2] -= dz * fb;
          }
        }
        s.tension = Math.max(0, Math.min(1, (stretchRatio - 0.95) / Math.max(0.25, s.ruptureRatio - 0.95)));
        // Midpoint with tiny natural catenary droop when slack, razor-taut when near rupture!
        const slack = Math.max(0, 1 - s.tension);
        const sagY = -0.0032 * slack;
        const flutter = Math.sin(simTimeSec * 9.0 + s.seed * 18.0) * 0.001 * slack;
        const mx = 0.5 * (ax + bx) + flutter;
        const my = 0.5 * (ay + by) + sagY;
        const mz = 0.5 * (az + bz) + flutter * 0.6;

        // Taut strained cross-yarns catch bright silky highlight; slack yarns are softly shaded
        const bright = 0.72 + 0.28 * s.tension;
        const cr = Math.min(1, bright * 1.02);
        const cg = Math.min(1, bright * 0.99);
        const cb = Math.min(1, bright * 0.95);

        // Seg 1: A -> M
        segCol[writeIdx] = cr;
        segPos[writeIdx++] = ax;
        segCol[writeIdx] = cg;
        segPos[writeIdx++] = ay;
        segCol[writeIdx] = cb;
        segPos[writeIdx++] = az;
        segCol[writeIdx] = Math.min(1, cr + 0.08 * s.tension);
        segPos[writeIdx++] = mx;
        segCol[writeIdx] = Math.min(1, cg + 0.08 * s.tension);
        segPos[writeIdx++] = my;
        segCol[writeIdx] = Math.min(1, cb + 0.08 * s.tension);
        segPos[writeIdx++] = mz;
        // Seg 2: M -> B
        segCol[writeIdx] = Math.min(1, cr + 0.08 * s.tension);
        segPos[writeIdx++] = mx;
        segCol[writeIdx] = Math.min(1, cg + 0.08 * s.tension);
        segPos[writeIdx++] = my;
        segCol[writeIdx] = Math.min(1, cb + 0.08 * s.tension);
        segPos[writeIdx++] = mz;
        segCol[writeIdx] = cr;
        segPos[writeIdx++] = bx;
        segCol[writeIdx] = cg;
        segPos[writeIdx++] = by;
        segCol[writeIdx] = cb;
        segPos[writeIdx++] = bz;
        intactCount++;
        continue;
      }
    }

    // Snapped yarn: render two short loose dangling fray tails swaying under gravity & wind!
    const tailLen = Math.min(0.016, Math.max(0.007, s.restLen * 0.45));
    const swayX = Math.sin(simTimeSec * 6.5 + s.seed * 24.0) * 0.0022 + windX * 0.0008;
    const swayZ = Math.cos(simTimeSec * 5.8 + s.seed * 19.0) * 0.0022 + windZ * 0.0008;
    const invD = dist > 1e-5 ? 1 / dist : 0;
    const dirX = dx * invD;
    const dirZ = dz * invD;
    const frayShade = 0.62;

    // Loose tail on lip A
    segCol[writeIdx] = frayShade;
    segPos[writeIdx++] = ax;
    segCol[writeIdx] = frayShade * 0.97;
    segPos[writeIdx++] = ay;
    segCol[writeIdx] = frayShade * 0.94;
    segPos[writeIdx++] = az;
    segCol[writeIdx] = frayShade * 0.85;
    segPos[writeIdx++] = ax + dirX * tailLen * 0.35 + swayX;
    segCol[writeIdx] = frayShade * 0.82;
    segPos[writeIdx++] = ay - tailLen * 0.88;
    segCol[writeIdx] = frayShade * 0.8;
    segPos[writeIdx++] = az + dirZ * tailLen * 0.35 + swayZ;
    // Loose tail on lip B
    segCol[writeIdx] = frayShade;
    segPos[writeIdx++] = bx;
    segCol[writeIdx] = frayShade * 0.97;
    segPos[writeIdx++] = by;
    segCol[writeIdx] = frayShade * 0.94;
    segPos[writeIdx++] = bz;
    segCol[writeIdx] = frayShade * 0.85;
    segPos[writeIdx++] = bx - dirX * tailLen * 0.35 - swayX * 0.7;
    segCol[writeIdx] = frayShade * 0.82;
    segPos[writeIdx++] = by - tailLen * 0.85;
    segCol[writeIdx] = frayShade * 0.8;
    segPos[writeIdx++] = bz - dirZ * tailLen * 0.35 + swayZ * 0.7;
    snappedCount++;
  }

  return {
    segmentPositions: writeIdx === segPos.length ? segPos : segPos.subarray(0, writeIdx),
    segmentColors: writeIdx === segCol.length ? segCol : segCol.subarray(0, writeIdx),
    intactCount,
    snappedCount
  };
}
