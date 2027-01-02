/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Independent Woven Textile Structural Engine
 *
 * Generates deterministic 3D Representative Unit Cells (RUCs) for woven fabrics:
 * - Plain weave (1/1)
 * - Parameterized Twill (e.g., 2/2, 3/1, 2/1 with configurable step/shift)
 * - Parameterized Satin (e.g., 5-harness move 2, 8-harness move 3)
 *
 * Coordinate Convention (SI metres):
 * - X axis: Weft / pick direction (width Lx)
 * - Y axis: Warp / end direction (length Ly — vertical garment grainline)
 * - Z axis: Fabric thickness normal (Lz)
 *
 * Geometry guarantees:
 * - True warp/weft interlacing matrix M[weft][warp] ∈ {+1 (warp over), -1 (weft over)}
 * - Peirce/Kemp crimp-balanced vertical amplitudes h_warp + h_weft >= b_warp + b_weft
 * - Contact-point flattening & zero initial yarn-to-yarn penetration
 * - Periodic unit-cell endpoints aligned for homogenization boundary conditions
 */

import {
  computeDeterministicHash,
  type TextileDefinition,
  type WovenConstructionSpec
} from './textile-schema';
import {
  buildYarnCenterline,
  reparameterizeByArcLength,
  resampleCatmullRomCurve,
  type Vec3,
  type YarnCenterline
} from './yarn-geometry';

export interface WovenInterlacingNode {
  readonly warpIndex: number;
  readonly weftIndex: number;
  /** +1 if warp passes OVER weft (+Z), -1 if warp passes UNDER weft (-Z) */
  readonly warpOver: 1 | -1;
  readonly xM: number;
  readonly yM: number;
  /** Approximate vertex index along the warp yarn at this crossover */
  readonly warpVertexIndex: number;
  /** Approximate vertex index along the weft yarn at this crossover */
  readonly weftVertexIndex: number;
}

export interface KnittedLoopNode {
  readonly loopId: number;
  readonly courseIndex: number;
  readonly waleIndex: number;
  readonly yarnIndex: number;
  /** Needle bed side (+1 front knit face, -1 back purl face) */
  readonly faceSign: 1 | -1;
  /** Centerline vertex index range [start, end] belonging to this loop */
  readonly vertexStart: number;
  readonly vertexEnd: number;
  /** Vertex index of the loop head apex */
  readonly headVertexIndex: number;
  /** Vertex indices of left and right legs */
  readonly leftLegVertexIndex: number;
  readonly rightLegVertexIndex: number;
  /** Loop ID in the previous course that this loop interlocks through (-1 if bottom boundary) */
  readonly interlockedBelowLoopId: number;
  /** Loop ID in the next course that pulls through this loop's head (-1 if top boundary) */
  readonly interlockedAboveLoopId: number;
}

/**
 * Unified structural RUC assembly emitted by both WovenEngine and KnittedEngine.
 * Consumed by Contact/Friction, Yarn Mechanics, Homogenization, Structural Damage, and 3D Explorer.
 */
export interface TextileRucAssembly {
  readonly family: 'woven' | 'knitted';
  readonly subtype: string;
  readonly definition: TextileDefinition;
  readonly structuralHash: string;
  /** Periodic RUC dimensions [Lx (X), Ly (Y), Lz (thickness Z)] in metres */
  readonly unitCellSizeM: readonly [number, number, number];
  /** Centerlines of all yarns in the RUC */
  readonly yarns: readonly YarnCenterline[];
  /** Woven interlacing crossover table (populated for woven family) */
  readonly interlacingNodes: readonly WovenInterlacingNode[];
  /** Woven binary matrix [weft][warp] (+1 warp over, -1 weft over) */
  readonly weaveMatrix?: readonly (readonly (1 | -1)[])[];
  /** Knitted loop topology graph (populated for knitted family) */
  readonly knittedLoops: readonly KnittedLoopNode[];
  /** Calculated areal mass density [kg/m²] derived from true 3D yarn arc lengths & tex */
  readonly arealDensityKgM2: number;
  /** Effective caliper thickness [m] */
  readonly effectiveThicknessM: number;
  /** Cover factor (projected yarn coverage fraction ∈ [0.1, 1.0]) */
  readonly coverFactor: number;
  /** Mean float length (woven) or stitch length [m] (knitted) */
  readonly structuralMetric: number;
}

/**
 * Generates the binary interlacing weave matrix M[pick][end] ∈ {+1, -1}
 * where +1 means warp passes OVER weft and -1 means weft passes OVER warp.
 */
export function buildWeaveMatrix(spec: WovenConstructionSpec): (1 | -1)[][] {
  const nWarp = Math.max(2, Math.round(spec.repeatWarp));
  const nWeft = Math.max(2, Math.round(spec.repeatWeft));
  const matrix: (1 | -1)[][] = [];

  if (spec.subtype === 'plain') {
    for (let j = 0; j < nWeft; j++) {
      const row: (1 | -1)[] = [];
      for (let i = 0; i < nWarp; i++) {
        row.push((i + j) % 2 === 0 ? 1 : -1);
      }
      matrix.push(row);
    }
    return matrix;
  }

  if (spec.subtype === 'twill') {
    const warpFloat = Math.max(1, Math.round(spec.twillWarpFloat ?? 2));
    const weftFloat = Math.max(1, Math.round(spec.twillWeftFloat ?? 2));
    const period = warpFloat + weftFloat;
    const shift = Math.round(spec.twillShift ?? 1) || 1;
    for (let j = 0; j < nWeft; j++) {
      const row: (1 | -1)[] = [];
      for (let i = 0; i < nWarp; i++) {
        const phase = (((i - j * shift) % period) + period) % period;
        row.push(phase < warpFloat ? 1 : -1);
      }
      matrix.push(row);
    }
    return matrix;
  }

  // Parameterized Satin (warp-faced satin with harness H and move number M)
  const H = Math.max(5, Math.round(spec.satinHarness ?? 5));
  const M = Math.max(2, Math.round(spec.satinMove ?? 2));
  for (let j = 0; j < nWeft; j++) {
    const row: (1 | -1)[] = [];
    const bindingWarp = (((j * M) % H) + H) % H;
    for (let i = 0; i < nWarp; i++) {
      // Warp-faced satin: warp floats over (H - 1) picks and dips under on the binding pick
      row.push(i % H === bindingWarp ? -1 : 1);
    }
    matrix.push(row);
  }
  return matrix;
}

/**
 * Computes Peirce/Kemp crimp-balanced vertical amplitudes (hWarp, hWeft) guaranteeing
 * non-intersecting crossover separation >= (b_warp + b_weft) * flattening + clearance.
 */
function resolveWovenCrimpHeights(spec: WovenConstructionSpec): {
  readonly hWarp: number;
  readonly hWeft: number;
  readonly minSeparation: number;
} {
  const flat = Math.max(0.68, Math.min(1.0, spec.contactFlattening));
  const bWarp = spec.warpYarn.radiusMinorM * flat;
  const bWeft = spec.weftYarn.radiusMinorM * flat;
  const aMean = 0.5 * (spec.warpYarn.radiusMajorM + spec.weftYarn.radiusMajorM);
  const clearance = Math.max(0.38 * (bWarp + bWeft), 0.42 * aMean);
  const minSeparation = bWarp + bWeft + clearance;

  // Partition total vertical separation according to sqrt(crimp ratio) balance (Peirce relation h ~ sqrt(c))
  const wSqrt = Math.sqrt(Math.max(0.005, spec.warpCrimpRatio));
  const fSqrt = Math.sqrt(Math.max(0.005, spec.weftCrimpRatio));
  const sum = wSqrt + fSqrt;
  const warpFrac = Math.max(0.22, Math.min(0.78, wSqrt / sum));
  const weftFrac = 1 - warpFrac;

  return {
    hWarp: minSeparation * warpFrac,
    hWeft: minSeparation * weftFrac,
    minSeparation
  };
}

/**
 * Generates a complete deterministic 3D Woven RUC assembly.
 */
export function generateWovenRuc(
  definition: TextileDefinition,
  options?: {
    /** Number of centerline samples per yarn crossing pitch (default 8) */
    readonly samplesPerCrossing?: number;
    /** Number of unit cell repeats to tile for visualization/testing (default 1) */
    readonly repeatTiles?: number;
  }
): TextileRucAssembly {
  if (definition.construction.family !== 'woven') {
    throw new Error(`generateWovenRuc requires family="woven", received "${definition.construction.family}"`);
  }
  const spec = definition.construction;
  const tiles = Math.max(1, Math.min(3, Math.round(options?.repeatTiles ?? 1)));
  const samplesPerCrossing = Math.max(5, Math.min(16, Math.round(options?.samplesPerCrossing ?? 8)));

  const baseMatrix = buildWeaveMatrix(spec);
  const baseWeft = baseMatrix.length;
  const baseWarp = baseMatrix[0].length;
  const nWeft = baseWeft * tiles;
  const nWarp = baseWarp * tiles;

  // Expand tiled weave matrix
  const matrix: (1 | -1)[][] = [];
  for (let j = 0; j < nWeft; j++) {
    const row: (1 | -1)[] = [];
    for (let i = 0; i < nWarp; i++) {
      row.push(baseMatrix[j % baseWeft][i % baseWarp]);
    }
    matrix.push(row);
  }

  const warpPitch = 1 / spec.warpDensityPerM; // Spacing along X between adjacent warp yarns
  const weftPitch = 1 / spec.weftDensityPerM; // Spacing along Y between adjacent weft yarns
  const Lx = nWarp * warpPitch;
  const Ly = nWeft * weftPitch;

  const { hWarp, hWeft } = resolveWovenCrimpHeights(spec);
  const flat = Math.max(0.68, Math.min(1.0, spec.contactFlattening));
  const yarns: YarnCenterline[] = [];
  const interlacingNodes: WovenInterlacingNode[] = [];

  const halfLx = Lx * 0.5;
  const halfLy = Ly * 0.5;

  // Build Warp Yarns (running along Y at fixed X_i)
  const warpTargetSamples = nWeft * samplesPerCrossing + 1;
  for (let i = 0; i < nWarp; i++) {
    const x = (i + 0.5) * warpPitch - halfLx;
    const ctrl: Vec3[] = [];

    // Sample control points at each weft crossing + periodic closure at y = +halfLy
    for (let j = 0; j <= nWeft; j++) {
      const y = j * weftPitch - halfLy;
      const signCurr = matrix[j % nWeft][i];
      const signPrev = matrix[(j - 1 + nWeft) % nWeft][i];
      // Mid-point between crossings transitions smoothly; exact crossing is at (j + 0.5)*weftPitch
      const zMid = signCurr === signPrev ? signCurr * hWarp : 0;
      ctrl.push([x, y, zMid]);

      if (j < nWeft) {
        const yCross = (j + 0.5) * weftPitch - halfLy;
        ctrl.push([x, yCross, signCurr * hWarp]);
      }
    }

    const smooth = resampleCatmullRomCurve(ctrl, warpTargetSamples * 2, [0, Ly, 0]);
    const uniform = reparameterizeByArcLength(smooth, warpTargetSamples);

    // Flattening profile peaks at interlacing crossings where sign changes
    const flatProfile = new Float32Array(uniform.length);
    for (let k = 0; k < uniform.length; k++) {
      const yPos = uniform[k][1] + halfLy;
      const phase = ((yPos / weftPitch) - 0.5) * Math.PI;
      const contactWeight = Math.pow(Math.cos(phase), 4);
      flatProfile[k] = 1 - (1 - flat) * contactWeight;
    }

    yarns.push(
      buildYarnCenterline({
        id: `warp-${i}`,
        role: 'warp',
        yarnIndex: yarns.length,
        definition: spec.warpYarn,
        points: uniform,
        periodicAxis: 'y',
        flatteningProfile: flatProfile
      })
    );
  }

  // Build Weft Yarns (running along X at fixed Y_j)
  const weftTargetSamples = nWarp * samplesPerCrossing + 1;
  for (let j = 0; j < nWeft; j++) {
    const y = (j + 0.5) * weftPitch - halfLy;
    const ctrl: Vec3[] = [];

    for (let i = 0; i <= nWarp; i++) {
      const x = i * warpPitch - halfLx;
      // Weft Z is opposite of warp over/under sign: when warpOver = +1, weft is at -hWeft
      const signCurr = -matrix[j][i % nWarp];
      const signPrev = -matrix[j][(i - 1 + nWarp) % nWarp];
      const zMid = signCurr === signPrev ? signCurr * hWeft : 0;
      ctrl.push([x, y, zMid]);

      if (i < nWarp) {
        const xCross = (i + 0.5) * warpPitch - halfLx;
        ctrl.push([xCross, y, signCurr * hWeft]);
      }
    }

    const smooth = resampleCatmullRomCurve(ctrl, weftTargetSamples * 2, [Lx, 0, 0]);
    const uniform = reparameterizeByArcLength(smooth, weftTargetSamples);

    const flatProfile = new Float32Array(uniform.length);
    for (let k = 0; k < uniform.length; k++) {
      const xPos = uniform[k][0] + halfLx;
      const phase = ((xPos / warpPitch) - 0.5) * Math.PI;
      const contactWeight = Math.pow(Math.cos(phase), 4);
      flatProfile[k] = 1 - (1 - flat) * contactWeight;
    }

    yarns.push(
      buildYarnCenterline({
        id: `weft-${j}`,
        role: 'weft',
        yarnIndex: yarns.length,
        definition: spec.weftYarn,
        points: uniform,
        periodicAxis: 'x',
        flatteningProfile: flatProfile
      })
    );
  }

  // Record explicit interlacing crossover topology
  for (let j = 0; j < nWeft; j++) {
    for (let i = 0; i < nWarp; i++) {
      const warpVertexIndex = Math.min(
        warpTargetSamples - 1,
        Math.round(((j + 0.5) / nWeft) * (warpTargetSamples - 1))
      );
      const weftVertexIndex = Math.min(
        weftTargetSamples - 1,
        Math.round(((i + 0.5) / nWarp) * (weftTargetSamples - 1))
      );
      interlacingNodes.push({
        warpIndex: i,
        weftIndex: j,
        warpOver: matrix[j][i],
        xM: (i + 0.5) * warpPitch - halfLx,
        yM: (j + 0.5) * weftPitch - halfLy,
        warpVertexIndex,
        weftVertexIndex
      });
    }
  }

  // Exact physics-derived areal density (kg/m²) from true 3D yarn lengths * linear density
  let totalMassKg = 0;
  for (const y of yarns) {
    totalMassKg += y.totalLengthM * y.definition.linearDensityTex * 1e-6;
  }
  const areaM2 = Lx * Ly;
  const arealDensityKgM2 = totalMassKg / Math.max(1e-12, areaM2);

  // Caliper thickness = max_z - min_z including yarn minor radii
  const effectiveThicknessM =
    2 * Math.max(hWarp + spec.warpYarn.radiusMinorM * flat, hWeft + spec.weftYarn.radiusMinorM * flat);

  // Peirce cover factor: C = C_warp + C_weft - C_warp * C_weft
  const cWarp = Math.min(1, (2 * spec.warpYarn.radiusMajorM) / warpPitch);
  const cWeft = Math.min(1, (2 * spec.weftYarn.radiusMajorM) / weftPitch);
  const coverFactor = Math.min(1, cWarp + cWeft - cWarp * cWeft);

  // Mean float length (key predictor of shear pliability and bending softness)
  let transitions = 0;
  for (let j = 0; j < baseWeft; j++) {
    for (let i = 0; i < baseWarp; i++) {
      if (baseMatrix[j][i] !== baseMatrix[j][(i + 1) % baseWarp]) transitions++;
      if (baseMatrix[j][i] !== baseMatrix[(j + 1) % baseWeft][i]) transitions++;
    }
  }
  const meanFloatLength = (2 * baseWarp * baseWeft) / Math.max(1, transitions);

  const structuralHash = computeDeterministicHash({
    defId: definition.id,
    family: 'woven',
    subtype: spec.subtype,
    matrix: baseMatrix,
    warpDensityPerM: spec.warpDensityPerM,
    weftDensityPerM: spec.weftDensityPerM,
    warpTex: spec.warpYarn.linearDensityTex,
    weftTex: spec.weftYarn.linearDensityTex,
    tiles
  });

  return {
    family: 'woven',
    subtype: spec.subtype,
    definition,
    structuralHash,
    unitCellSizeM: [Lx, Ly, effectiveThicknessM],
    yarns,
    interlacingNodes,
    weaveMatrix: matrix,
    knittedLoops: [],
    arealDensityKgM2,
    effectiveThicknessM,
    coverFactor,
    structuralMetric: meanFloatLength
  };
}
