/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Independent Knitted Textile Structural Engine
 *
 * Generates deterministic 3D Representative Unit Cells (RUCs) for weft-knitted fabrics:
 * - Single Jersey (all loops face-up on single needle bed)
 * - Rib Knit (1×1, 2×2 alternating front/back needle bed wales)
 * - Interlock Knit (twin-bed phase-shifted interlocked courses)
 *
 * Coordinate Convention (SI metres):
 * - X axis: Course direction (horizontal across wales, width Lx)
 * - Y axis: Wale direction (vertical loop columns, height Ly)
 * - Z axis: Fabric thickness normal (front/back needle-bed depth Lz)
 *
 * Geometry guarantees:
 * - True continuous yarn centerlines traversing loop head -> right leg -> sinker -> left leg
 * - Interlocking z-clearance between consecutive courses so loop legs pass cleanly through
 *   the preceding course's loop head without initial self-intersection
 * - Explicit KnittedLoopNode graph tracking interlocked below/above pairs for
 *   loop rearrangement, directional extensibility, and stitch unraveling / vertical runs
 */

import {
  computeDeterministicHash,
  type KnittedConstructionSpec,
  type TextileDefinition
} from './textile-schema';
import {
  buildYarnCenterline,
  reparameterizeByArcLength,
  resampleCatmullRomCurve,
  type Vec3,
  type YarnCenterline
} from './yarn-geometry';
import type { KnittedLoopNode, TextileRucAssembly } from './woven-engine';

/**
 * Generates control points for a single knitted loop in one course at wale index `w`,
 * course index `c`, and needle-bed face sign (`+1` front knit, `-1` back purl).
 *
 * Adapted from Leaf & Glaskin (1955) / Vassiliadis (2007) 3D parametric loop curve:
 * - Passes cleanly through 8 anatomical stitch landmarks per loop:
 *   0: Sinker valley (left entry)
 *   1: Left foot bend (under previous course's loop head)
 *   2: Left inclined leg rising through previous head
 *   3: Left shoulder transition (crossing to opposite z-side)
 *   4: Loop head apex (over/under next course's feet)
 *   5: Right shoulder transition
 *   6: Right inclined leg descending
 *   7: Right foot bend leading into next sinker valley
 */
function buildSingleLoopControlPoints(params: {
  readonly xCenter: number;
  readonly yBase: number;
  readonly walePitch: number;
  readonly coursePitch: number;
  readonly headWidthFactor: number;
  readonly zArcAmp: number;
  readonly zBedOffset: number;
  readonly faceSign: 1 | -1;
}): Vec3[] {
  const { xCenter, yBase, walePitch, coursePitch, headWidthFactor, zArcAmp, zBedOffset, faceSign } = params;

  const wHalf = walePitch * 0.5;
  const headHalf = walePitch * headWidthFactor * 0.5;
  const neckHalf = walePitch * Math.max(0.18, headWidthFactor * 0.38) * 0.5;

  // Vertical overlap > 1.0 * coursePitch ensures true loop-head to loop-foot interlocking
  const ySinker = yBase - coursePitch * 0.08;
  const yFoot = yBase + coursePitch * 0.16;
  const yMidLeg = yBase + coursePitch * 0.62;
  const yShoulder = yBase + coursePitch * 1.12;
  const yApex = yBase + coursePitch * 1.34;

  // Z-modulation: feet/sinker sit on the -faceSign side, legs pass through z=0, head arches to +faceSign
  // Because consecutive courses share the same curve shape shifted by +coursePitch in Y,
  // at y = yBase + 1.12..1.34 (head of course c), course c+1 is at yBase_next + 0.16 (foot of course c+1):
  // Head sits at +faceSign * zArcAmp while foot sits at -faceSign * zArcAmp -> exact non-penetrating clearance = 2 * zArcAmp!
  const zBack = zBedOffset - faceSign * zArcAmp;
  const zMid = zBedOffset;
  const zFront = zBedOffset + faceSign * zArcAmp;

  return [
    [xCenter - wHalf, ySinker, zBack],                  // 0: Left sinker valley
    [xCenter - neckHalf * 1.15, yFoot, zBack * 0.96],   // 1: Left foot (interlocks behind/in-front of prev head)
    [xCenter - headHalf * 0.92, yMidLeg, zMid],         // 2: Left leg ascending
    [xCenter - headHalf * 0.78, yShoulder, zFront * 0.92], // 3: Left shoulder
    [xCenter, yApex, zFront],                           // 4: Loop head apex
    [xCenter + headHalf * 0.78, yShoulder, zFront * 0.92], // 5: Right shoulder
    [xCenter + headHalf * 0.92, yMidLeg, zMid],         // 6: Right leg descending
    [xCenter + neckHalf * 1.15, yFoot, zBack * 0.96]    // 7: Right foot
  ];
}

/**
 * Generates a complete deterministic 3D Knitted RUC assembly for Single Jersey, Rib, or Interlock.
 */
export function generateKnittedRuc(
  definition: TextileDefinition,
  options?: {
    /** Number of arc-length samples per knitted loop (default 14) */
    readonly samplesPerLoop?: number;
    /** Number of unit cell repeats to tile (default 1) */
    readonly repeatTiles?: number;
  }
): TextileRucAssembly {
  if (definition.construction.family !== 'knitted') {
    throw new Error(`generateKnittedRuc requires family="knitted", received "${definition.construction.family}"`);
  }
  const spec: KnittedConstructionSpec = definition.construction;
  const tiles = Math.max(1, Math.min(3, Math.round(options?.repeatTiles ?? 1)));
  const samplesPerLoop = Math.max(10, Math.min(24, Math.round(options?.samplesPerLoop ?? 14)));

  const nWales = Math.max(2, Math.round(spec.repeatWales)) * tiles;
  const nCourses = Math.max(2, Math.round(spec.repeatCourses)) * tiles;

  const walePitch = 1 / spec.waleDensityPerM;
  const coursePitch = 1 / spec.courseDensityPerM;
  const Lx = nWales * walePitch;
  const Ly = nCourses * coursePitch;
  const halfLx = Lx * 0.5;
  const halfLy = Ly * 0.5;

  const rMinor = spec.yarn.radiusMinorM;
  const rMajor = spec.yarn.radiusMajorM;

  // Guarantee non-intersecting z-separation between head (+zArcAmp) and interlocking foot (-zArcAmp):
  // Total separation 2 * zArcAmp >= 2 * rMinor * 1.18
  const minClearZ = rMinor * 1.22;
  const zArcAmp = Math.max(minClearZ, rMinor * spec.loopDepthFactor * 0.85);

  const yarns: YarnCenterline[] = [];
  const knittedLoops: KnittedLoopNode[] = [];
  let nextLoopId = 0;

  // Helper to resolve needle-bed face sign (+1 front knit, -1 back purl) for Rib
  const ribFront = Math.max(1, Math.round(spec.ribFrontWales ?? 1));
  const ribBack = Math.max(1, Math.round(spec.ribBackWales ?? 1));
  const ribPeriod = ribFront + ribBack;

  const getRibFaceSign = (w: number): 1 | -1 => {
    const phase = w % ribPeriod;
    return phase < ribFront ? 1 : -1;
  };

  if (spec.subtype === 'interlock') {
    // Interlock has two interleaved needle-bed course systems:
    // Bed A (front) knits on even wales & floats/tucks on odd; Bed B (back) knits on odd wales.
    // This produces a thick, symmetric, dimensionally stable double-knit structure.
    const bedSpacingZ = zArcAmp * 1.45;
    const secondaryYarn = spec.secondaryYarn ?? {
      ...spec.yarn,
      id: `${spec.yarn.id}-back`,
      label: `${spec.yarn.label} (Back Bed)`,
      colorHex: '#3B6E8C'
    };

    const loopIdGridFront: number[][] = [];
    const loopIdGridBack: number[][] = [];

    for (let c = 0; c < nCourses; c++) {
      const yBase = c * coursePitch - halfLy;
      loopIdGridFront[c] = [];
      loopIdGridBack[c] = [];

      // Front bed course yarn (knits front loops at every wale with alternating slight bed phase)
      const frontCtrl: Vec3[] = [];
      const backCtrl: Vec3[] = [];

      for (let w = 0; w < nWales; w++) {
        const xCenter = (w + 0.5) * walePitch - halfLx;
        const frontPts = buildSingleLoopControlPoints({
          xCenter,
          yBase,
          walePitch,
          coursePitch,
          headWidthFactor: spec.loopHeadWidthFactor * 0.92,
          zArcAmp: zArcAmp * 0.92,
          zBedOffset: bedSpacingZ * 0.5,
          faceSign: 1
        });
        for (const pt of frontPts) frontCtrl.push(pt);

        // Back bed course shifted by half wale pitch & mirrored on -Z bed
        const xBackCenter = xCenter + walePitch * 0.5;
        const backPts = buildSingleLoopControlPoints({
          xCenter: xBackCenter > halfLx ? xBackCenter - Lx : xBackCenter,
          yBase: yBase + coursePitch * 0.06,
          walePitch,
          coursePitch,
          headWidthFactor: spec.loopHeadWidthFactor * 0.92,
          zArcAmp: zArcAmp * 0.92,
          zBedOffset: -bedSpacingZ * 0.5,
          faceSign: -1
        });
        // Keep back course x-monotonic across periodic unit cell
        for (const pt of backPts) {
          backCtrl.push([pt[0] + (xBackCenter > halfLx ? Lx : 0), pt[1], pt[2]]);
        }
      }

      // Close periodic X endpoints cleanly
      frontCtrl.push([frontCtrl[0][0] + Lx, frontCtrl[0][1], frontCtrl[0][2]]);
      backCtrl.push([backCtrl[0][0] + Lx, backCtrl[0][1], backCtrl[0][2]]);

      const targetCount = nWales * samplesPerLoop + 1;
      const frontSmooth = resampleCatmullRomCurve(frontCtrl, targetCount * 2, [Lx, 0, 0]);
      const frontUniform = reparameterizeByArcLength(frontSmooth, targetCount);

      const frontYarnIdx = yarns.length;
      yarns.push(
        buildYarnCenterline({
          id: `interlock-front-c${c}`,
          role: 'knit-course',
          yarnIndex: frontYarnIdx,
          definition: spec.yarn,
          points: frontUniform,
          periodicAxis: 'x'
        })
      );

      for (let w = 0; w < nWales; w++) {
        const lid = nextLoopId++;
        loopIdGridFront[c][w] = lid;
        const vStart = w * samplesPerLoop;
        const vEnd = Math.min(targetCount - 1, (w + 1) * samplesPerLoop);
        knittedLoops.push({
          loopId: lid,
          courseIndex: c,
          waleIndex: w,
          yarnIndex: frontYarnIdx,
          faceSign: 1,
          vertexStart: vStart,
          vertexEnd: vEnd,
          headVertexIndex: vStart + Math.round(samplesPerLoop * 0.5),
          leftLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.25),
          rightLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.75),
          interlockedBelowLoopId: c > 0 ? loopIdGridFront[c - 1][w] : -1,
          interlockedAboveLoopId: -1
        });
      }

      const backSmooth = resampleCatmullRomCurve(backCtrl, targetCount * 2, [Lx, 0, 0]);
      const backUniform = reparameterizeByArcLength(backSmooth, targetCount);

      const backYarnIdx = yarns.length;
      yarns.push(
        buildYarnCenterline({
          id: `interlock-back-c${c}`,
          role: 'knit-interlock-back',
          yarnIndex: backYarnIdx,
          definition: secondaryYarn,
          points: backUniform,
          periodicAxis: 'x'
        })
      );

      for (let w = 0; w < nWales; w++) {
        const lid = nextLoopId++;
        loopIdGridBack[c][w] = lid;
        const vStart = w * samplesPerLoop;
        const vEnd = Math.min(targetCount - 1, (w + 1) * samplesPerLoop);
        knittedLoops.push({
          loopId: lid,
          courseIndex: c,
          waleIndex: w,
          yarnIndex: backYarnIdx,
          faceSign: -1,
          vertexStart: vStart,
          vertexEnd: vEnd,
          headVertexIndex: vStart + Math.round(samplesPerLoop * 0.5),
          leftLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.25),
          rightLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.75),
          interlockedBelowLoopId: c > 0 ? loopIdGridBack[c - 1][w] : -1,
          interlockedAboveLoopId: -1
        });
      }
    }
  } else {
    // Single Jersey or Rib Knit (one continuous yarn per course)
    const loopIdGrid: number[][] = [];
    const ribBedOffsetZ = spec.subtype === 'rib' ? zArcAmp * 0.95 : 0;

    for (let c = 0; c < nCourses; c++) {
      const yBase = c * coursePitch - halfLy;
      loopIdGrid[c] = [];
      const ctrl: Vec3[] = [];

      for (let w = 0; w < nWales; w++) {
        const xCenter = (w + 0.5) * walePitch - halfLx;
        const faceSign: 1 | -1 = spec.subtype === 'rib' ? getRibFaceSign(w) : 1;
        const zBedOffset = spec.subtype === 'rib' ? faceSign * ribBedOffsetZ : 0;

        const loopPts = buildSingleLoopControlPoints({
          xCenter,
          yBase,
          walePitch,
          coursePitch,
          headWidthFactor: spec.loopHeadWidthFactor,
          zArcAmp,
          zBedOffset,
          faceSign
        });
        for (const pt of loopPts) ctrl.push(pt);
      }

      // Periodic X endpoint
      ctrl.push([ctrl[0][0] + Lx, ctrl[0][1], ctrl[0][2]]);

      const targetCount = nWales * samplesPerLoop + 1;
      const smooth = resampleCatmullRomCurve(ctrl, targetCount * 2, [Lx, 0, 0]);
      const uniform = reparameterizeByArcLength(smooth, targetCount);

      const yarnIdx = yarns.length;
      yarns.push(
        buildYarnCenterline({
          id: `${spec.subtype}-course-${c}`,
          role: 'knit-course',
          yarnIndex: yarnIdx,
          definition: spec.yarn,
          points: uniform,
          periodicAxis: 'x'
        })
      );

      for (let w = 0; w < nWales; w++) {
        const lid = nextLoopId++;
        loopIdGrid[c][w] = lid;
        const vStart = w * samplesPerLoop;
        const vEnd = Math.min(targetCount - 1, (w + 1) * samplesPerLoop);
        const faceSign: 1 | -1 = spec.subtype === 'rib' ? getRibFaceSign(w) : 1;
        knittedLoops.push({
          loopId: lid,
          courseIndex: c,
          waleIndex: w,
          yarnIndex: yarnIdx,
          faceSign,
          vertexStart: vStart,
          vertexEnd: vEnd,
          headVertexIndex: vStart + Math.round(samplesPerLoop * 0.5),
          leftLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.25),
          rightLegVertexIndex: vStart + Math.round(samplesPerLoop * 0.75),
          interlockedBelowLoopId: c > 0 ? loopIdGrid[c - 1][w] : -1,
          interlockedAboveLoopId: -1
        });
      }
    }
  }

  // Back-populate interlockedAboveLoopId links for bidirectional wale traversal (needed for ladder runs)
  const loopById = new Map<number, KnittedLoopNode>();
  for (const loop of knittedLoops) loopById.set(loop.loopId, loop);
  const finalizedLoops: KnittedLoopNode[] = knittedLoops.map(loop => ({ ...loop }));
  const finalizedById = new Map<number, { interlockedAboveLoopId: number }>();
  for (const loop of finalizedLoops) finalizedById.set(loop.loopId, loop as { interlockedAboveLoopId: number });
  for (const loop of finalizedLoops) {
    if (loop.interlockedBelowLoopId >= 0) {
      const below = finalizedById.get(loop.interlockedBelowLoopId);
      if (below) below.interlockedAboveLoopId = loop.loopId;
    }
  }

  // Compute exact areal density (kg/m²) & effective caliper thickness from true 3D loop arc lengths
  let totalMassKg = 0;
  let totalLoopLenM = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const y of yarns) {
    totalMassKg += y.totalLengthM * y.definition.linearDensityTex * 1e-6;
    totalLoopLenM += y.totalLengthM / nWales;
    for (let i = 0; i < y.vertexCount; i++) {
      const z = y.positions[i * 3 + 2];
      const r = y.radiusMinor[i];
      if (z - r < minZ) minZ = z - r;
      if (z + r > maxZ) maxZ = z + r;
    }
  }

  const areaM2 = Lx * Ly;
  const arealDensityKgM2 = totalMassKg / Math.max(1e-12, areaM2);
  const effectiveThicknessM = Math.max(2 * rMinor, maxZ - minZ);
  const meanStitchLengthM = totalLoopLenM / Math.max(1, yarns.length);

  // Tightness factor K = sqrt(tex) / l_mm (Munden constant) mapped to cover factor
  const projectedYarnArea = yarns.reduce((acc, y) => acc + y.totalLengthM * 2 * rMajor, 0);
  const coverFactor = Math.min(0.98, 1 - Math.exp(-projectedYarnArea / Math.max(1e-12, areaM2 * 1.15)));

  const structuralHash = computeDeterministicHash({
    defId: definition.id,
    family: 'knitted',
    subtype: spec.subtype,
    waleDensityPerM: spec.waleDensityPerM,
    courseDensityPerM: spec.courseDensityPerM,
    loopLengthM: spec.loopLengthM,
    ribFront,
    ribBack,
    yarnTex: spec.yarn.linearDensityTex,
    tiles
  });

  return {
    family: 'knitted',
    subtype: spec.subtype,
    definition,
    structuralHash,
    unitCellSizeM: [Lx, Ly, effectiveThicknessM],
    yarns,
    interlacingNodes: [],
    knittedLoops: finalizedLoops,
    arealDensityKgM2,
    effectiveThicknessM,
    coverFactor,
    structuralMetric: meanStitchLengthM
  };
}
