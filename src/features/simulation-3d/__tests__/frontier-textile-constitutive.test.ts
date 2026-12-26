/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMembraneViscoelasticState,
  deriveTextileMicrostructureParams,
  evalCrimpYarnPotential1D,
  evalGentTrellisShearPotential,
  evaluateYarnFrameHyperelastic,
  solveMicrostructureYarnFemPass,
  stepHygroThermalMoistureField,
  type YarnFrameHyperelasticEval
} from '../worker/frontier-textile-constitutive';
import { runEvolutionaryConstitutiveDiscovery } from '../research/constitutive-discovery-lab';
import { buildTriangleFemRestData } from '../worker/nedo-physics-kernels';
import { solveDihedralBendingPass } from '../worker/cloth-sim-step-kernels';
import {
  buildFabricNativeOverride,
  resolveLiveConstitutiveMaterialSI
} from '../worker/physical-constitutive-bridge';
import {
  FABRIC_CHARACTERISTICS_DNA,
  getSimulationFabricById
} from '../../../engine/fabric/simulation-fabric-library';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { DEFAULT_PHYSICS_ENVIRONMENT } from '../ports/simulation-ports';

function getFabric(id: string) {
  const f = getSimulationFabricById(id);
  assert.ok(f, `Expected fabric "${id}" in simulation fabric library`);
  return f;
}

function makeEvalScratch(): YarnFrameHyperelasticEval {
  return {
    energyDensityJM2: 0,
    pk0x: 0,
    pk0y: 0,
    pk0z: 0,
    pk1x: 0,
    pk1y: 0,
    pk1z: 0,
    sigmaWarpNM: 0,
    sigmaWeftNM: 0,
    tauShearNM: 0,
    lambda1: 1,
    lambda2: 1,
    sinGamma: 0
  };
}

test('1. Evolutionary Constitutive Discovery Lab passes formal invariants and beats classical baselines', () => {
  const results = runEvolutionaryConstitutiveDiscovery();
  assert.ok(results.length >= 6, 'Expected evolutionary tournament to evaluate multiple constitutive families');

  for (const r of results) {
    assert.equal(r.passedAllInvariants, true, `Candidate ${r.id} must satisfy all mathematical invariants`);
    assert.ok(r.referenceZeroError < 1e-12, `Candidate ${r.id} zero-reference error too high: ${r.referenceZeroError}`);
    assert.ok(r.so3InvarianceError < 1e-11, `Candidate ${r.id} SO(3) invariance error too high: ${r.so3InvarianceError}`);
    assert.ok(
      r.gradientMaxRelError < 1e-7,
      `Candidate ${r.id} analytic vs FD 1st PK stress gradient error too high: ${r.gradientMaxRelError}`
    );
  }

  const winner = results[0];
  const stvk = results.find(r => r.family === 'stvk-baseline');
  const neo = results.find(r => r.family === 'neo-hookean-baseline');
  assert.ok(stvk && neo, 'Expected StVK and Neo-Hookean baselines in tournament');

  assert.equal(
    winner.family,
    'yarn-crimp-gent',
    `Expected microstructure yarn-crimp-gent family to win tournament, got ${winner.family}`
  );
  assert.ok(
    winner.compositeFitness > stvk.compositeFitness + 0.35,
    `Expected decisive fitness margin over StVK (${winner.compositeFitness} vs ${stvk.compositeFitness})`
  );
  assert.ok(
    winner.jCurveError < stvk.jCurveError * 0.15,
    `Expected >6x lower J-curve error than StVK (${winner.jCurveError} vs ${stvk.jCurveError})`
  );
  assert.ok(
    winner.shearLockError < stvk.shearLockError * 0.5,
    `Expected >2x lower trellis shear-locking error than StVK (${winner.shearLockError} vs ${stvk.shearLockError})`
  );
});

test('2. Yarn-frame hyperelastic potential satisfies exact PK1 gradient, SO(3) objectivity, J-curve, compression relaxation, and trellis locking', () => {
  const denim = getFabric('wool-gabardine');
  const silk = getFabric('silk-duchess-satin');
  const knit = getFabric('rib-knit-2x2');

  const denimSi = resolveLiveConstitutiveMaterialSI(denim, buildFabricNativeOverride(denim));
  const silkSi = resolveLiveConstitutiveMaterialSI(silk, buildFabricNativeOverride(silk));
  const knitSi = resolveLiveConstitutiveMaterialSI(knit, buildFabricNativeOverride(knit));

  const denimMicro = deriveTextileMicrostructureParams(
    denim,
    denimSi,
    FABRIC_CHARACTERISTICS_DNA[denim.id]?.weaveStructure ?? ''
  );
  const silkMicro = deriveTextileMicrostructureParams(
    silk,
    silkSi,
    FABRIC_CHARACTERISTICS_DNA[silk.id]?.weaveStructure ?? ''
  );
  const knitMicro = deriveTextileMicrostructureParams(
    knit,
    knitSi,
    FABRIC_CHARACTERISTICS_DNA[knit.id]?.weaveStructure ?? ''
  );

  // Architecture classification & shear-locking angle ordering
  assert.equal(denimMicro.architecture, 'twill-weave');
  assert.equal(silkMicro.architecture, 'satin-weave');
  assert.equal(knitMicro.architecture, 'rib-knit');
  assert.ok(
    denimMicro.sinShearLock < silkMicro.sinShearLock && silkMicro.sinShearLock < knitMicro.sinShearLock,
    `Expected denim (${denimMicro.sinShearLock}) < silk satin (${silkMicro.sinShearLock}) < rib knit (${knitMicro.sinShearLock}) trellis locking angles`
  );

  // Exact analytical vs central-difference 1st Piola-Kirchhoff stress across general 3D deformation
  const F = [1.07, 0.14, -0.05, 0.28, 0.94, 0.08];
  const scratch = makeEvalScratch();
  const base = evaluateYarnFrameHyperelastic(F[0], F[1], F[2], F[3], F[4], F[5], denimMicro, scratch);
  const analytic = [base.pk0x, base.pk0y, base.pk0z, base.pk1x, base.pk1y, base.pk1z];

  const eps = 1e-6;
  const pPlus = makeEvalScratch();
  const pMinus = makeEvalScratch();
  for (let idx = 0; idx < 6; idx++) {
    const Fp = F.slice();
    const Fm = F.slice();
    Fp[idx] += eps;
    Fm[idx] -= eps;
    const wp = evaluateYarnFrameHyperelastic(Fp[0], Fp[1], Fp[2], Fp[3], Fp[4], Fp[5], denimMicro, pPlus).energyDensityJM2;
    const wm = evaluateYarnFrameHyperelastic(Fm[0], Fm[1], Fm[2], Fm[3], Fm[4], Fm[5], denimMicro, pMinus).energyDensityJM2;
    const fd = (wp - wm) / (2 * eps);
    const relErr = Math.abs(analytic[idx] - fd) / Math.max(1e-6, Math.abs(fd));
    assert.ok(relErr < 1e-7, `PK1 component ${idx} analytic (${analytic[idx]}) vs FD (${fd}) relErr=${relErr}`);
  }

  // Exact SO(3) objectivity under 3D rotation
  const ax = 0.73;
  const ay = -0.51;
  const cx = Math.cos(ax), sx = Math.sin(ax);
  const cy = Math.cos(ay), sy = Math.sin(ay);
  const rot = (x: number, y: number, z: number): [number, number, number] => {
    const y1 = cx * y - sx * z;
    const z1 = sx * y + cx * z;
    const x2 = cy * x + sy * z1;
    const z2 = -sy * x + cy * z1;
    return [x2, y1, z2];
  };
  const rf0 = rot(F[0], F[1], F[2]);
  const rf1 = rot(F[3], F[4], F[5]);
  const rotEval = evaluateYarnFrameHyperelastic(
    rf0[0], rf0[1], rf0[2], rf1[0], rf1[1], rf1[2],
    denimMicro,
    makeEvalScratch()
  );
  assert.ok(
    Math.abs(rotEval.energyDensityJM2 - base.energyDensityJM2) < 1e-11,
    'Energy density must be strictly SO(3) rotation invariant'
  );
  const rpk0 = rot(analytic[0], analytic[1], analytic[2]);
  const rpk1 = rot(analytic[3], analytic[4], analytic[5]);
  const pkDiff = Math.hypot(
    rotEval.pk0x - rpk0[0], rotEval.pk0y - rpk0[1], rotEval.pk0z - rpk0[2],
    rotEval.pk1x - rpk1[0], rotEval.pk1y - rpk1[1], rotEval.pk1z - rpk1[2]
  );
  assert.ok(pkDiff < 1e-10, `1st PK stress must transform objectively as P(R F) = R P(F), diff=${pkDiff}`);

  // J-curve decrimping + Pipkin-Steigmann compression softening
  const lowTens = evalCrimpYarnPotential1D(
    0.004, denimMicro.eWarpNM, denimMicro.crimpWarp, denimMicro.crimpSoftRatio,
    denimMicro.yarnLockStrain, denimMicro.yarnLockStiffMult, denimMicro.compBuckleFactor
  );
  const postDecrimp = evalCrimpYarnPotential1D(
    0.06, denimMicro.eWarpNM, denimMicro.crimpWarp, denimMicro.crimpSoftRatio,
    denimMicro.yarnLockStrain, denimMicro.yarnLockStiffMult, denimMicro.compBuckleFactor
  );
  const lockedTens = evalCrimpYarnPotential1D(
    denimMicro.yarnLockStrain + 0.04, denimMicro.eWarpNM, denimMicro.crimpWarp, denimMicro.crimpSoftRatio,
    denimMicro.yarnLockStrain, denimMicro.yarnLockStiffMult, denimMicro.compBuckleFactor
  );
  const comp10 = evalCrimpYarnPotential1D(
    -0.10, denimMicro.eWarpNM, denimMicro.crimpWarp, denimMicro.crimpSoftRatio,
    denimMicro.yarnLockStrain, denimMicro.yarnLockStiffMult, denimMicro.compBuckleFactor
  );
  const tens10 = evalCrimpYarnPotential1D(
    0.10, denimMicro.eWarpNM, denimMicro.crimpWarp, denimMicro.crimpSoftRatio,
    denimMicro.yarnLockStrain, denimMicro.yarnLockStiffMult, denimMicro.compBuckleFactor
  );
  assert.ok(lowTens.ddpsi < postDecrimp.ddpsi, 'Tangent modulus must increase during decrimping');
  assert.ok(postDecrimp.ddpsi < lockedTens.ddpsi, 'Tangent modulus must stiffen further in yarn-locking regime');
  assert.ok(
    Math.abs(comp10.dpsi) < 0.45 * Math.abs(tens10.dpsi),
    `Compression must be much softer than tension (|${comp10.dpsi}| vs |${tens10.dpsi}|)`
  );

  // Stretch-decoupled Gent trellis shear locking: pure uniaxial stretch produces zero shear stress,
  // and high shear angle locks denim far more strongly than silk satin
  const pureStretch = evaluateYarnFrameHyperelastic(1.12, 0, 0, 0, 1.0, 0, denimMicro, makeEvalScratch());
  assert.ok(Math.abs(pureStretch.tauShearNM) < 1e-12, 'Pure uniaxial stretch must produce zero spurious shear stress');
  assert.ok(
    pureStretch.sigmaWeftNM > 0,
    'Warp extension must induce positive crimp-interchange lateral tension on weft (Poisson narrowing)'
  );
  const shearDenim40 = evalGentTrellisShearPotential(0.50, denimMicro.gShearNM, denimMicro.sinShearLock, denimMicro.shearLockWeight);
  const shearDenimSmall = evalGentTrellisShearPotential(0.05, denimMicro.gShearNM, denimMicro.sinShearLock, denimMicro.shearLockWeight);
  assert.ok(
    shearDenim40.ddpsi > shearDenimSmall.ddpsi * 3.0,
    `Denim trellis shear tangent stiffness must lock sharply near sinShearLock (${shearDenim40.ddpsi} vs ${shearDenimSmall.ddpsi})`
  );
});

test('3. Simo-Hughes Prony-Maxwell membrane viscoelasticity produces positive cyclic hysteresis dissipation', () => {
  const wool = getFabric('wool-gabardine');
  const woolSi = resolveLiveConstitutiveMaterialSI(wool, buildFabricNativeOverride(wool));
  const woolMicro = deriveTextileMicrostructureParams(
    wool,
    woolSi,
    FABRIC_CHARACTERISTICS_DNA[wool.id]?.weaveStructure ?? ''
  );

  // Single unit-square right triangle in XY plane (vertices 0,1 pinned; vertex 2 driven cyclically)
  const rest = new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]);
  const indices = new Uint32Array([0, 1, 2]);
  const fem = buildTriangleFemRestData(rest, indices);
  const visco = createMembraneViscoelasticState(fem.triCount);
  const pos = new Float32Array(rest);
  const invM = new Float32Array([0, 0, 1 / 0.002]);
  const subDt = 1 / 120;
  const invSubDtSq = 1 / (subDt * subDt);

  let totalDiss = 0;
  let loadStressSum = 0;
  let unloadStressSum = 0;
  const steps = 40;
  for (let step = 0; step < steps; step++) {
    const phase = (step / steps) * Math.PI;
    const stretch = 1.0 + 0.08 * Math.sin(phase);
    pos[0] = 0; pos[1] = 0; pos[2] = 0;
    pos[3] = 0.1; pos[4] = 0; pos[5] = 0;
    pos[6] = 0; pos[7] = 0.1 * stretch; pos[8] = 0;

    const stats = solveMicrostructureYarnFemPass(
      pos,
      invM,
      fem,
      invSubDtSq,
      subDt,
      [woolMicro],
      0.5,
      null,
      null,
      visco
    );
    totalDiss += stats.totalViscoDissipationJ;
    if (step > 2 && step < steps / 2) {
      loadStressSum += visco.q1[0];
    } else if (step > steps / 2 + 2 && step < steps - 2) {
      unloadStressSum += visco.q1[0];
    }
  }

  assert.ok(totalDiss > 0, `Expected strictly positive Prony-Maxwell cyclic dissipation, got ${totalDiss}`);
  assert.ok(
    loadStressSum > unloadStressSum,
    `Loading viscoelastic overstress (${loadStressSum}) must exceed unloading overstress (${unloadStressSum}) to form a hysteresis loop`
  );
});

test('4. Coupled capillary wicking spreads moisture smoothly without overshooting and forced-convection wind accelerates drying', () => {
  // 1D chain of 9 vertices spaced 2 cm apart
  const nVerts = 9;
  const nEdges = nVerts - 1;
  const edgeA = new Int32Array(nEdges);
  const edgeB = new Int32Array(nEdges);
  const edgeRest = new Float32Array(nEdges);
  for (let e = 0; e < nEdges; e++) {
    edgeA[e] = e;
    edgeB[e] = e + 1;
    edgeRest[e] = 0.02;
  }

  // Localized wet drop at center vertex 4
  const wetCalm = new Float32Array(nVerts);
  const wetWindy = new Float32Array(nVerts);
  wetCalm[4] = 1.0;
  wetWindy[4] = 1.0;

  for (let s = 0; s < 60; s++) {
    stepHygroThermalMoistureField(wetCalm, nVerts, edgeA, edgeB, edgeRest, nEdges, 1 / 60, 6e-5, 0, 0, 22, 0.45);
    stepHygroThermalMoistureField(wetWindy, nVerts, edgeA, edgeB, edgeRest, nEdges, 1 / 60, 6e-5, 0, 8.0, 22, 0.45);
  }

  // Capillary wicking must have spread water symmetrically into neighbors 3 and 5
  assert.ok(wetCalm[3] > 0.05 && wetCalm[5] > 0.05, `Expected capillary wicking to neighbors, got w[3]=${wetCalm[3]}, w[5]=${wetCalm[5]}`);
  assert.ok(wetCalm[4] < 0.95, `Expected center drop to spread outward, got w[4]=${wetCalm[4]}`);
  for (let i = 0; i < nVerts; i++) {
    assert.ok(wetCalm[i] >= 0 && wetCalm[i] <= 1, 'Wetness must remain strictly bounded in [0, 1]');
  }

  const sumCalm = wetCalm.reduce((a, b) => a + b, 0);
  const sumWindy = wetWindy.reduce((a, b) => a + b, 0);
  const evapCalm = 1.0 - sumCalm;
  const evapWindy = 1.0 - sumWindy;
  assert.ok(
    evapWindy > evapCalm * 1.8,
    `Forced-convection wind (8 m/s) must evaporate moisture >1.8x faster than still air (evapWindy=${evapWindy.toFixed(4)} vs evapCalm=${evapCalm.toFixed(4)})`
  );
});

test('5. Upgraded dihedral bending conserves exact linear & angular momentum with 2HB hysteresis and hydrophilic wet plasticization', () => {
  // Two triangles sharing hinge edge (0, 1) with wings 2 and 3 folded to 45 deg
  const makeFoldedHinge = () =>
    new Float32Array([
      0, 0, 0,
      0, 0.05, 0,
      -0.04, 0.025, 0.02,
      0.04, 0.025, 0.02
    ]);

  const invM = new Float32Array([1 / 0.003, 1 / 0.0025, 1 / 0.004, 1 / 0.0035]);
  const dP1 = new Int32Array([0]);
  const dP2 = new Int32Array([1]);
  const dP3 = new Int32Array([2]);
  const dP4 = new Int32Array([3]);
  const dRest = new Float32Array([0]);
  const dComp = new Float32Array([120]);
  const dWarp = new Uint8Array([1]);
  const touch = new Uint8Array(4);
  const dHyst = new Float32Array([0.32]);
  const dHystShift = new Float32Array([0]);
  const dWetPlasCotton = new Float32Array([0.52]);
  const dWetPlasPoly = new Float32Array([0.08]);
  const wetVerts = new Float32Array([1, 1, 1, 1]);
  const subDt = 1 / 240;
  const invSubDtSq = 1 / (subDt * subDt);

  // Check exact linear & angular momentum conservation with all upgrades active
  const pos = makeFoldedHinge();
  const before = new Float32Array(pos);
  solveDihedralBendingPass(
    pos, invM, dP1, dP2, dP3, dP4, dRest, dComp, dWarp, 1,
    0.2, 0.2, 0.28, 0.45, invSubDtSq, false, touch,
    undefined, undefined, undefined, subDt, false,
    dHyst, dHystShift, dWetPlasCotton, wetVerts, 1.0
  );

  let px = 0, py = 0, pz = 0;
  let lx = 0, ly = 0, lz = 0;
  for (let i = 0; i < 4; i++) {
    const m = 1 / invM[i];
    const i3 = i * 3;
    const dx = pos[i3] - before[i3];
    const dy = pos[i3 + 1] - before[i3 + 1];
    const dz = pos[i3 + 2] - before[i3 + 2];
    px += m * dx;
    py += m * dy;
    pz += m * dz;
    lx += m * (before[i3 + 1] * dz - before[i3 + 2] * dy);
    ly += m * (before[i3 + 2] * dx - before[i3] * dz);
    lz += m * (before[i3] * dy - before[i3 + 1] * dx);
  }
  assert.ok(Math.hypot(px, py, pz) < 1e-6, `Linear momentum must be conserved, residual=${Math.hypot(px, py, pz)}`);
  assert.ok(Math.hypot(lx, ly, lz) < 1e-6, `Angular momentum must be conserved, residual=${Math.hypot(lx, ly, lz)}`);
  assert.ok(Math.abs(dHystShift[0]) > 1e-4, `Prandtl-Ishlinskii hysteresis slip must engage on fold, shift=${dHystShift[0]}`);

  // Compare wet cotton vs wet polyester restoring displacement (wet cotton must be significantly softer!)
  const posCottonWet = makeFoldedHinge();
  const posPolyWet = makeFoldedHinge();
  solveDihedralBendingPass(
    posCottonWet, invM, dP1, dP2, dP3, dP4, new Float32Array([0]), dComp, dWarp, 1,
    0.2, 0.2, 0.8, 0.5, invSubDtSq, false, touch,
    undefined, undefined, undefined, subDt, false,
    undefined, undefined, dWetPlasCotton, wetVerts, 1.0
  );
  solveDihedralBendingPass(
    posPolyWet, invM, dP1, dP2, dP3, dP4, new Float32Array([0]), dComp, dWarp, 1,
    0.2, 0.2, 0.8, 0.5, invSubDtSq, false, touch,
    undefined, undefined, undefined, subDt, false,
    undefined, undefined, dWetPlasPoly, wetVerts, 1.0
  );
  const cottonRestoreZ = Math.abs(posCottonWet[8] - before[8]);
  const polyRestoreZ = Math.abs(posPolyWet[8] - before[8]);
  assert.ok(
    cottonRestoreZ < polyRestoreZ * 0.85,
    `Wet hydrophilic cotton must soften bending more than hydrophobic polyester (cotton=${cottonRestoreZ.toFixed(6)} vs poly=${polyRestoreZ.toFixed(6)})`
  );
});

test('6. Live ClothSimKernel runs stably with frontier microstructure continuum, hysteresis, and moisture PDE across distinct fabrics', () => {
  const fabrics = [
    getFabric('wool-gabardine'),
    getFabric('silk-duchess-satin'),
    getFabric('rib-knit-2x2')
  ];

  const baseMeasurements = {
    unit: 'cm' as const,
    bust: 88,
    waist: 70,
    highHip: 88,
    hip: 96,
    lowHip: 94,
    waistToHip: 20,
    skirtLength: 62,
    height: 170,
    shoulderWidth: 40,
    armLength: 58,
    inseam: 78
  };

  const finalMinY: Record<string, number> = {};
  for (const fab of fabrics) {
    const kernel = new ClothSimKernel();
    kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'skirt',
        silhouette: 'a-line',
        poseId: 'TAILORED_STAND',
        gravityY: -9.81,
        substeps: 8,
        pieces: [],
        meshSource: 'baseline',
        particleDistanceMm: 22,
        measurements: baseMeasurements,
        fabric: fab
      },
      []
    );

    let lastOut = kernel.step(1, 1 / 60);
    for (let f = 0; f < 30; f++) {
      lastOut = kernel.step(1, 1 / 60);
    }

    assert.ok(lastOut && lastOut.positions.length > 0, `Expected non-empty cloth mesh for ${fab.id}`);
    let minY = Infinity;
    for (let i = 0; i < lastOut.positions.length; i += 3) {
      const x = lastOut.positions[i];
      const y = lastOut.positions[i + 1];
      const z = lastOut.positions[i + 2];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `Non-finite vertex in ${fab.id}`);
      if (y < minY) minY = y;
    }
    finalMinY[fab.id] = minY;
  }

  // Test wet drape + capillary moisture coupling on cotton poplin
  const cotton = getFabric('cotton-poplin');
  const wetKernel = new ClothSimKernel();
  wetKernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'skirt',
      silhouette: 'a-line',
      poseId: 'TAILORED_STAND',
      gravityY: -9.81,
      substeps: 8,
      pieces: [],
      meshSource: 'baseline',
      particleDistanceMm: 22,
      measurements: baseMeasurements,
      fabric: cotton
    },
    []
  );
  wetKernel.setPhysicsEnvironment({ ...DEFAULT_PHYSICS_ENVIRONMENT, rainWetness: 0.85 });
  let wetOut = wetKernel.step(1, 1 / 60);
  for (let f = 0; f < 25; f++) {
    wetOut = wetKernel.step(1, 1 / 60);
  }
  assert.ok(wetOut && wetOut.wetnessMap && wetOut.wetnessMap.length > 0, 'Expected active wetnessMap when rainWetness > 0');
  const maxWet = Math.max(...Array.from(wetOut.wetnessMap));
  assert.ok(maxWet > 0.5, `Expected garment to absorb ambient rain wetness, maxWet=${maxWet}`);
  for (let i = 0; i < wetOut.positions.length; i++) {
    assert.ok(Number.isFinite(wetOut.positions[i]), 'Expected finite positions under wet hygro-mechanical drape');
  }
});
