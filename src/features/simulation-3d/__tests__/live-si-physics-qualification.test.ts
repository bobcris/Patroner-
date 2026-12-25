/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { INITIAL_CONCEPTS } from '../../../domain/design/curated-concepts';
import { STANDARD_SIZING_SYSTEM } from '../../../engine/measurements/standards';
import { draftSkirtBlock } from '../../../engine/drafting/skirt-block';
import { runGarmentDrapeSimulation } from '../../../engine/simulation/cloth-solver';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  buildFabricNativeOverride,
  resolveEffectiveSurfaceParams,
  resolveLiveConstitutiveMaterialSI,
  resolveNativeCloProfile,
  STANDARD_GRAVITY_MPS2
} from '../worker/physical-constitutive-bridge';
import {
  accumulateTriangleAeroAndPressureForces,
  solveDihedralBendingPass
} from '../worker/cloth-sim-step-kernels';
import {
  buildTriangleFemRestData,
  DatCollisionTruncator,
  solveOrthotropicFemMembranePass
} from '../worker/nedo-physics-kernels';
import {
  duplicatePattern2DPiece,
  updatePattern2DPieceMeta,
  type Pattern2DDocument,
  type Pattern2DPiece
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { CLOTH_SOLVER_PRESETS, clampClothSolverParams } from '../runtime/sim-params-math';
import { SoftTissueJiggleEngine } from '../runtime/soft-tissue-jiggle';

const BASE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 170,
  bust: 90,
  waist: 72,
  highHip: 90,
  lowHip: 98,
  acrossBack: 37,
  shoulderLength: 13,
  waistToHip: 20,
  skirtLength: 60,
  neckCircumference: 36
};

const SILK_FABRIC =
  ENHANCED_PRESET_FABRICS.find(f => f.id === 'silk-charmeuse') ?? ENHANCED_PRESET_FABRICS[0];
const DENIM_FABRIC =
  ENHANCED_PRESET_FABRICS.find(f => f.id === 'cotton-denim') ?? ENHANCED_PRESET_FABRICS[0];

function makeSquarePieceDoc(
  sizeCm: number,
  grainAngleDeg = 0,
  withDart = false
): Pattern2DDocument {
  const piece: Pattern2DPiece = {
    id: 'test-swatch',
    name: 'Test Swatch',
    code: 'SW',
    fillHex: '#DDD6CE',
    boardX: 0,
    boardY: 0,
    vertices: [
      { id: 'v0', x: 0, y: 0 },
      { id: 'v1', x: sizeCm, y: 0 },
      { id: 'v2', x: sizeCm, y: sizeCm },
      { id: 'v3', x: 0, y: sizeCm }
    ],
    edgeCurves: {},
    arrangementZone: 'simple-cloth',
    layerIndex: 0,
    anchorEdgeIndices: [],
    grainAngleDeg
  };
  return {
    version: 1,
    archetypeId: 'pencil-skirt',
    pieces: [piece],
    sewingLines: [],
    features: withDart
      ? [
          {
            id: 'dart-1',
            kind: 'dart',
            label: 'Waist Dart',
            pieceId: 'test-swatch',
            localX: sizeCm * 0.5,
            localY: 2,
            localX2: sizeCm * 0.5,
            localY2: sizeCm * 0.65,
            sizeMm: 32
          }
        ]
      : []
  };
}

test('1. Single-ownership surface params eliminate quadratic friction/damping/buckling squaring', () => {
  const silkProf = resolveNativeCloProfile(SILK_FABRIC);
  const silkOverride = buildFabricNativeOverride(SILK_FABRIC);
  const silkEff = resolveEffectiveSurfaceParams(
    silkProf,
    silkOverride,
    DEFAULT_PHYSICS_ENVIRONMENT,
    false,
    1.0
  );

  assert.ok(
    Math.abs(silkEff.effectiveFriction - silkOverride.friction) < 1e-4,
    `Expected single-applied friction ${silkOverride.friction}, got ${silkEff.effectiveFriction}`
  );
  assert.ok(
    Math.abs(silkEff.effectiveInternalDamp - silkOverride.damping) < 1e-4,
    `Expected single-applied damping ${silkOverride.damping}, got ${silkEff.effectiveInternalDamp}`
  );
  assert.ok(
    Math.abs(silkEff.bucklingRatio - (silkOverride.bucklingRatio ?? 0.5)) < 1e-4,
    `Expected single-applied buckling ${silkOverride.bucklingRatio}, got ${silkEff.bucklingRatio}`
  );

  const denimProf = resolveNativeCloProfile(DENIM_FABRIC);
  const denimOverride = buildFabricNativeOverride(DENIM_FABRIC);
  const denimEff = resolveEffectiveSurfaceParams(
    denimProf,
    denimOverride,
    DEFAULT_PHYSICS_ENVIRONMENT,
    false,
    1.0
  );
  assert.ok(
    denimEff.effectiveFriction > silkEff.effectiveFriction,
    `Denim friction (${denimEff.effectiveFriction}) should exceed silk friction (${silkEff.effectiveFriction})`
  );
});

test('2. Live ClothSimKernel conserves exact planar 2D Voronoi mass and universal free-fall gravity', () => {
  const doc = makeSquarePieceDoc(50); // 0.5m x 0.5m = 0.25 m^2

  const runFreeFall = (fabric: typeof SILK_FABRIC, rainWetness: number) => {
    const kernel = new ClothSimKernel();
    const initFrame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'skirt',
        silhouette: 'a-line',
        poseId: 'CANONICAL_A_POSE',
        substeps: 8,
        pieces: [],
        meshSource: 'baseline',
        measurements: BASE_MEASUREMENTS,
        fabric,
        pattern2DDocument: doc,
        particleDistanceMm: 20,
        gravityY: -STANDARD_GRAVITY_MPS2,
        solverParams: clampClothSolverParams({
          ...CLOTH_SOLVER_PRESETS.engineering.params,
          gravityY: -STANDARD_GRAVITY_MPS2,
          airDrag: 0,
          datCollision: false,
          femMembrane: false,
          substeps: 8,
          constraintIterations: 4
        }),
        physicsOverride: {
          ...buildFabricNativeOverride(fabric),
          damping: 0
        },
        physicsEnv: {
          ...DEFAULT_PHYSICS_ENVIRONMENT,
          rainWetness
        },
        wind: {
          ...DEFAULT_WIND_CONFIG,
          enabled: false,
          speedMps: 0
        }
      },
      []
    );

    const meanY = (pos: Float32Array) => {
      let s = 0;
      const n = pos.length / 3;
      for (let i = 0; i < n; i++) s += pos[i * 3 + 1];
      return s / Math.max(1, n);
    };
    const y0 = meanY(initFrame.positions);
    let lastFrame = initFrame;
    for (let f = 0; f < 10; f++) {
      const stepped = kernel.step(1, 1 / 60);
      if (stepped) lastFrame = stepped;
    }
    const y1 = meanY(lastFrame.positions);
    return {
      totalMassKg: initFrame.metrics.totalMassKg ?? 0,
      dropM: y0 - y1
    };
  };

  const silkRes = runFreeFall(SILK_FABRIC, 0);
  const denimRes = runFreeFall(DENIM_FABRIC, 0);
  const wetSilkRes = runFreeFall(SILK_FABRIC, 0.9);

  // Exact planar 2D mass: 0.25 m^2 * gsm / 1000
  const expectedSilkMassKg = 0.25 * (SILK_FABRIC.gsm / 1000);
  const expectedDenimMassKg = 0.25 * (DENIM_FABRIC.gsm / 1000);
  assert.ok(
    Math.abs(silkRes.totalMassKg - expectedSilkMassKg) / expectedSilkMassKg < 0.08,
    `Silk mass ${silkRes.totalMassKg.toFixed(4)}kg should match 2D planar area*gsm ${expectedSilkMassKg.toFixed(4)}kg`
  );
  assert.ok(
    Math.abs(denimRes.totalMassKg - expectedDenimMassKg) / expectedDenimMassKg < 0.08,
    `Denim mass ${denimRes.totalMassKg.toFixed(4)}kg should match 2D planar area*gsm ${expectedDenimMassKg.toFixed(4)}kg`
  );

  // Universal gravity (Galileo test): silk, heavy denim, and wet silk drop identically in vacuum!
  assert.ok(silkRes.dropM > 0.05, `Cloth must fall under gravity (dropped ${silkRes.dropM.toFixed(4)}m)`);
  assert.ok(
    Math.abs(silkRes.dropM - denimRes.dropM) < 0.015,
    `Gravity must be universal: silk drop ${silkRes.dropM.toFixed(4)}m vs denim drop ${denimRes.dropM.toFixed(4)}m`
  );
  assert.ok(
    Math.abs(silkRes.dropM - wetSilkRes.dropM) < 0.015,
    `Wetness must increase mass, not gravity: dry ${silkRes.dropM.toFixed(4)}m vs wet ${wetSilkRes.dropM.toFixed(4)}m`
  );
});

test('3. Orthotropic FEM + grainline rotation propagate material directionality', () => {
  const doc0 = makeSquarePieceDoc(36, 0);
  const doc90 = makeSquarePieceDoc(36, 90);
  const mesh0 = compilePattern2DDocumentTo3DMesh(doc0, null, BASE_MEASUREMENTS, 20, false);
  const mesh90 = compilePattern2DDocumentTo3DMesh(doc90, null, BASE_MEASUREMENTS, 20, false);

  assert.ok(Math.abs(mesh0.vertexGrainRad[0] - 0) < 1e-6);
  assert.ok(Math.abs(mesh90.vertexGrainRad[0] - Math.PI / 2) < 1e-5);

  const warpCount0 = mesh0.springs.filter(s => s.kind === 'warp').length;
  const weftCount0 = mesh0.springs.filter(s => s.kind === 'weft').length;
  const warpCount90 = mesh90.springs.filter(s => s.kind === 'warp').length;
  const weftCount90 = mesh90.springs.filter(s => s.kind === 'weft').length;
  assert.equal(warpCount0, weftCount90, '90 deg grainline rotation should swap warp and weft spring counts');
  assert.equal(weftCount0, warpCount90, '90 deg grainline rotation should swap weft and warp spring counts');

  const restPos = new Float32Array([
    0, 0, 0,
    0.1, 0, 0,
    0.1, 0.1, 0,
    0, 0.1, 0
  ]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const restData = buildTriangleFemRestData(restPos, indices);
  const invMass = new Float32Array([0, 0, 250, 250]);
  const femLambda = new Float32Array(2 * 3);

  const posWarpStiff = new Float32Array([
    0, 0, 0,
    0.1, 0, 0,
    0.1, 0.115, 0,
    0, 0.115, 0
  ]);
  const posWarpSoft = new Float32Array(posWarpStiff);

  solveOrthotropicFemMembranePass(
    posWarpStiff,
    invMass,
    restData,
    240 * 240,
    [{ c11NM: 1800, c22NM: 180, c12NM: 45, c66NM: 90, compBuckleFactor: 0.3 }],
    0.8,
    null,
    femLambda
  );
  femLambda.fill(0);
  solveOrthotropicFemMembranePass(
    posWarpSoft,
    invMass,
    restData,
    240 * 240,
    [{ c11NM: 180, c22NM: 1800, c12NM: 45, c66NM: 90, compBuckleFactor: 0.3 }],
    0.8,
    null,
    femLambda
  );

  assert.ok(
    Math.abs(posWarpStiff[7] - posWarpSoft[7]) > 1e-4,
    `Orthotropic FEM must differentiate warp vs weft stiffness (Y1=${posWarpStiff[7].toFixed(5)}m vs Y2=${posWarpSoft[7].toFixed(5)}m)`
  );
});

test('4. Discrete-shell dihedral bending conserves linear momentum and retains viscoplastic crease memory', () => {
  const positions = new Float32Array([
    0, 0, 0,
    0, 0.1, 0,
    -0.08, 0.05, 0.05,
    0.08, 0.05, 0.05
  ]);
  const invMass = new Float32Array([1000, 1000, 1000, 1000]);
  const dP1 = new Int32Array([0]);
  const dP2 = new Int32Array([1]);
  const dP3 = new Int32Array([2]);
  const dP4 = new Int32Array([3]);
  const dRest = new Float32Array([0]);
  const dComp = new Float32Array([1.0 / 0.002]);
  const dWarp = new Uint8Array([1]);
  const touchMask = new Uint8Array(4);
  const dLambda = new Float32Array([0]);
  const dCrease = new Float32Array([0.35]); // crease memory coeff = 0.35

  const comBefore = [0, 0, 0];
  for (let i = 0; i < 4; i++) {
    comBefore[0] += positions[i * 3] / 4;
    comBefore[1] += positions[i * 3 + 1] / 4;
    comBefore[2] += positions[i * 3 + 2] / 4;
  }

  solveDihedralBendingPass(
    positions,
    invMass,
    dP1,
    dP2,
    dP3,
    dP4,
    dRest,
    dComp,
    dWarp,
    1,
    1.0,
    1.0,
    0.45,
    0.35,
    240 * 240,
    false,
    touchMask,
    undefined,
    dLambda,
    dCrease,
    1 / 240
  );

  const comAfter = [0, 0, 0];
  for (let i = 0; i < 4; i++) {
    comAfter[0] += positions[i * 3] / 4;
    comAfter[1] += positions[i * 3 + 1] / 4;
    comAfter[2] += positions[i * 3 + 2] / 4;
  }

  assert.ok(
    Math.hypot(comAfter[0] - comBefore[0], comAfter[1] - comBefore[1], comAfter[2] - comBefore[2]) < 1e-5,
    'Discrete-shell dihedral bending must conserve linear momentum (zero COM drift)'
  );
  assert.ok(
    Math.abs(dRest[0]) > 1e-5,
    `Viscoplastic crease memory should shift rest fold angle plastically (got ${dRest[0]})`
  );
});

test('5. Relative-velocity aerodynamics vanishes when cloth matches wind and internal pressure scales with area', () => {
  // Single flat triangle in XY plane, area = 0.5 * 0.2 * 0.2 = 0.02 m^2, normal = +Z
  const positions = new Float32Array([
    0, 0, 0,
    0.2, 0, 0,
    0, 0.2, 0
  ]);
  const wind = [3.0, 0.0, 4.0];
  const dt = 1 / 60;
  const prevPositions = new Float32Array([
    -wind[0] * dt, -wind[1] * dt, -wind[2] * dt,
    0.2 - wind[0] * dt, -wind[1] * dt, -wind[2] * dt,
    -wind[0] * dt, 0.2 - wind[1] * dt, -wind[2] * dt
  ]);
  const indices = new Uint32Array([0, 1, 2]);
  const forces = new Float32Array(9);
  const emptyFloat = new Float32Array(0);

  accumulateTriangleAeroAndPressureForces(
    positions,
    prevPositions,
    indices,
    3,
    dt,
    forces,
    true,
    0,
    wind[0],
    wind[1],
    wind[2],
    Math.hypot(wind[0], wind[1], wind[2]),
    0,
    0,
    1.0,
    0.0,
    emptyFloat,
    0,
    emptyFloat,
    emptyFloat
  );

  let maxF = 0;
  for (let i = 0; i < 9; i++) maxF = Math.max(maxF, Math.abs(forces[i]));
  assert.ok(maxF < 1e-5, `Aerodynamic force must vanish when v_cloth === v_wind (got ${maxF})`);

  // Apply 100 Pa internal pressure with zero wind and stationary cloth: F_total_z = 100 Pa * 0.02 m^2 = 2.0 N
  accumulateTriangleAeroAndPressureForces(
    positions,
    positions,
    indices,
    3,
    dt,
    forces,
    false,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    emptyFloat,
    100,
    emptyFloat,
    emptyFloat
  );
  const totalFz = forces[2] + forces[5] + forces[8];
  assert.ok(
    Math.abs(totalFz - 2.0) < 1e-4,
    `Triangle-integrated pressure force should equal p * A = 2.0 N (got ${totalFz.toFixed(5)} N)`
  );
});

test('6. Live Edge-Edge (eeSeparator) separates crossing cloth edges with zero truncation', () => {
  // Edge (0,1) at z=0, edge (3,4) starts at z=0.002 and proposes crossing through to z=-0.004
  const currentPos = new Float32Array([
    0.0, 0.0, 0.0,
    0.1, 0.0, 0.0,
    0.05, 0.08, 0.0,
    0.05, -0.05, 0.002,
    0.05, 0.05, 0.002,
    0.15, 0.0, 0.002
  ]);
  const proposedPos = new Float32Array([
    0.0, 0.0, 0.0,
    0.1, 0.0, 0.0,
    0.05, 0.08, 0.0,
    0.05, -0.05, -0.004,
    0.05, 0.05, -0.004,
    0.15, 0.0, -0.004
  ]);
  const invMass = new Float32Array([1000, 1000, 1000, 1000, 1000, 1000]);
  const indices = new Uint32Array([0, 1, 2, 3, 4, 5]);
  const dat = new DatCollisionTruncator();

  const truncated = dat.truncateAndSeparate(
    currentPos,
    proposedPos,
    invMass,
    6,
    indices,
    0.01,
    0.85,
    undefined,
    undefined,
    true
  );
  assert.ok(truncated > 0, `Expected Edge-Edge DAT truncation > 0 (got ${truncated})`);
  assert.ok(dat.lastActiveEePairCount > 0, `Expected active EE pairs > 0 (got ${dat.lastActiveEePairCount})`);
  assert.equal(dat.lastTruncatedPairCount, 0, 'Expected zero truncated collision pairs');
  const avgZ01 = (proposedPos[2] + proposedPos[5]) * 0.5;
  const avgZ34 = (proposedPos[11] + proposedPos[14]) * 0.5;
  assert.ok(
    avgZ34 > avgZ01,
    `Edge-Edge DAT must prevent edge (3,4) from tunneling past edge (0,1) (z34=${avgZ34.toFixed(5)} vs z01=${avgZ01.toFixed(5)})`
  );
});

test('7. Two-way soft-tissue feedback, full 18-zone mirroring, 2D->3D dart seams, and offline bending energy', () => {
  // 7a. Two-way soft-tissue compression feedback
  const bareEngine = new SoftTissueJiggleEngine();
  const compressedEngine = new SoftTissueJiggleEngine();
  compressedEngine.applyGarmentCompressionFeedback({
    bustCompressionN: 12,
    waistCompressionN: 8,
    hipCompressionN: 10,
    lowerHipCompressionN: 8,
    thighCompressionN: 4,
    armCompressionN: 2,
    totalContactN: 44,
    meanIndentationMm: 4.5
  });
  bareEngine.injectImpulse('bust', 0, -6.0, 0);
  compressedEngine.injectImpulse('bust', 0, -6.0, 0);
  let barePeakY = 0;
  let compPeakY = 0;
  let finalCompZ = 0;
  for (let i = 0; i < 30; i++) {
    const sample = {
      dtSec: 1 / 60,
      chestPos: [0, 1.3, 0] as const,
      chestQuat: [0, 0, 0, 1] as const,
      hipsPos: [0, 0.95, 0] as const,
      hipsQuat: [0, 0, 0, 1] as const,
      bounceIntensity: 1.0
    };
    const bOut = bareEngine.step(sample);
    const cOut = compressedEngine.step(sample);
    barePeakY = Math.max(barePeakY, Math.abs(bOut.bust[1]));
    compPeakY = Math.max(compPeakY, Math.abs(cOut.bust[1]));
    finalCompZ = cOut.bust[2];
  }
  assert.ok(
    compPeakY < barePeakY,
    `Garment compression must damp bust bounce (${compPeakY.toFixed(4)} < ${barePeakY.toFixed(4)})`
  );
  assert.ok(
    finalCompZ < -0.01,
    `Garment compression must shift soft-tissue equilibrium inward (-Z, got ${finalCompZ.toFixed(4)})`
  );

  // 7b. Full 18-zone mirroring parity + grainAngleDeg sign flip
  const zonesToVerify: ReadonlyArray<readonly [Pattern2DPiece['arrangementZone'], Pattern2DPiece['arrangementZone']]> = [
    ['bodice-back-left', 'bodice-back-right'],
    ['leg-back-left', 'leg-back-right'],
    ['jacket-front-left', 'jacket-front-right'],
    ['cuff-left', 'cuff-right'],
    ['ankle-left', 'ankle-right'],
    ['cape-front-left', 'cape-front-right']
  ];
  for (const [leftZone, rightZone] of zonesToVerify) {
    let doc = makeSquarePieceDoc(20, 45);
    doc = updatePattern2DPieceMeta(doc, 'test-swatch', { arrangementZone: leftZone });
    const mirrored = duplicatePattern2DPiece(doc, 'test-swatch', true);
    assert.ok(mirrored, `Mirroring ${leftZone} must succeed`);
    const copy = mirrored.doc.pieces.find(p => p.id === mirrored.pieceId)!;
    assert.equal(copy.arrangementZone, rightZone, `${leftZone} must mirror to ${rightZone}`);
    assert.equal(copy.grainAngleDeg, -45, 'Mirroring must negate grainAngleDeg');
  }

  // 7c. 2D authored dart compiles into real 3D dart-leg sewing pairs
  const dartDoc = makeSquarePieceDoc(36, 0, true);
  const dartMesh = compilePattern2DDocumentTo3DMesh(dartDoc, null, BASE_MEASUREMENTS, 16, false);
  const dartPairs = dartMesh.sewingPairs.filter(p => p.sewingId === 'dart-1');
  assert.ok(dartPairs.length >= 2, `Authored 2D dart must compile into >=2 3D sewing pairs (got ${dartPairs.length})`);

  // 7d. Offline cloth-solver.ts bendingEnergyJ is computed from real dihedral curvature (not constant!)
  const skirtSpec = INITIAL_CONCEPTS[0];
  const mSizes = STANDARD_SIZING_SYSTEM.sizes.M;
  const skirtPieces = draftSkirtBlock(mSizes, skirtSpec);
  const offlineRes = runGarmentDrapeSimulation({
    pieces: skirtPieces,
    designSpec: skirtSpec,
    measurements: mSizes
  });
  assert.ok(offlineRes.energyHistory.length >= 2);
  const firstBend = offlineRes.energyHistory[0].bendingEnergyJ;
  const lastBend = offlineRes.energyHistory[offlineRes.energyHistory.length - 1].bendingEnergyJ;
  assert.ok(firstBend >= 0 && lastBend >= 0, 'Bending energy must be non-negative');
  assert.notEqual(
    firstBend,
    lastBend,
    `Offline bendingEnergyJ must evolve with mesh curvature rather than stay constant (${firstBend} vs ${lastBend})`
  );

  // 7e. Constitutive bridge accurately preserves evidence tier distinction
  const matSi = resolveLiveConstitutiveMaterialSI(DENIM_FABRIC, buildFabricNativeOverride(DENIM_FABRIC), 1.0);
  assert.ok(matSi.evidenceTier === 'TIER_1_LAB' || matSi.evidenceTier === 'TIER_3_PRIOR');
  assert.ok(matSi.eWarpNM > 0 && matSi.bWarpNm > 0);
});
