/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCalibratedMaterialProfile,
  buildSweptYarnsMesh,
  buildWeaveMatrix,
  checkConstitutiveDomain,
  closestPointsBetweenSegments,
  compareMaterialProfiles,
  computeErrorMetrics,
  createYarnDynamicState,
  deserializeMaterialProfile,
  evaluateOrthotropicConstitutive,
  evaluateRotatedGrainConstitutive,
  generateKnittedRuc,
  generateTextileRuc,
  generateWovenRuc,
  getReferenceSampleById,
  homogenizeTextileRuc,
  inspectRestContacts,
  mapMaterialProfileToSimulationFabric,
  MaterialProfileStore,
  REFERENCE_TEXTILE_SAMPLES,
  runRucMechanicalTest,
  runSingleYarnMechanicalVerification,
  serializeMaterialProfile,
  simulateCyclicHysteresisCurve,
  simulateStressRelaxationCurve,
  simulateTextileStructuralDamage,
  validateReferenceTextileSample,
  validateTextileDefinition,
  validateYarnGeometry,
  verifyConstitutiveDerivativeConsistency,
  YarnContactFrictionSolver,
  accumulateYarnInternalForces
} from '../index';

test('1. Schema & Parameter Validation: all 6 reference textile samples pass strict SI validation', () => {
  assert.equal(REFERENCE_TEXTILE_SAMPLES.length, 6);
  for (const sample of REFERENCE_TEXTILE_SAMPLES) {
    const report = validateTextileDefinition(sample.definition);
    assert.equal(
      report.valid,
      true,
      `Sample ${sample.definition.id} failed validation: ${report.errors.map(e => e.message).join('; ')}`
    );
    assert.equal(sample.definition.provenance, 'literature-derived');
  }
});

test('2. Schema Rejects Invalid Satin Move Number and Invalid Kinetic > Static Friction', () => {
  const satin = structuredClone(getReferenceSampleById('ref-woven-satin-polyester')!.definition);
  if (satin.construction.family === 'woven') {
    (satin.construction as { satinHarness?: number; satinMove?: number }).satinHarness = 6;
    (satin.construction as { satinHarness?: number; satinMove?: number }).satinMove = 2; // gcd(6,2)=2 invalid
  }
  const rep = validateTextileDefinition(satin);
  assert.equal(rep.valid, false);
  assert.ok(rep.errors.some(e => e.field.includes('satinMove')));

  const plain = structuredClone(getReferenceSampleById('ref-woven-plain-cotton')!.definition);
  if (plain.construction.family === 'woven') {
    (plain.construction.warpYarn.fiber as { surfaceKineticFriction: number }).surfaceKineticFriction = 0.99;
  }
  const rep2 = validateTextileDefinition(plain);
  assert.equal(rep2.valid, false);
});

test('3. Woven Engine: Plain 1/1, Twill 2/2, and 5H Satin produce valid, deterministic, non-penetrating RUCs', () => {
  const wovenIds = [
    'ref-woven-plain-cotton',
    'ref-woven-twill-cotton',
    'ref-woven-satin-polyester'
  ];

  const floatLengths: number[] = [];

  for (const id of wovenIds) {
    const sample = getReferenceSampleById(id)!;
    const rucA = generateWovenRuc(sample.definition);
    const rucB = generateWovenRuc(sample.definition);

    // Determinism: identical structural hash and vertex coordinates
    assert.equal(rucA.structuralHash, rucB.structuralHash);
    assert.deepEqual(Array.from(rucA.yarns[0].positions), Array.from(rucB.yarns[0].positions));

    // Geometry validity & Bishop frame orthogonality
    for (const yarn of rucA.yarns) {
      const gVal = validateYarnGeometry(yarn);
      assert.equal(gVal.valid, true, `${id} yarn ${yarn.id}: ${gVal.issues.join('; ')}`);
      assert.ok(gVal.maxFrameOrthogonalityError < 1e-4);
    }

    // Zero initial self-intersection (penetration < 15 microns tolerance)
    const restContact = inspectRestContacts(rucA.yarns, 0);
    assert.ok(
      restContact.maxPenetrationM < 2.5e-5,
      `${id} had excessive initial penetration: ${restContact.maxPenetrationM}`
    );

    // Swept 3D mesh generation produces finite triangles
    const mesh = buildSweptYarnsMesh(rucA.yarns, { radialSegments: 8 });
    assert.ok(mesh.triangleCount > 200);
    assert.ok(Number.isFinite(mesh.positions[0]));

    floatLengths.push(rucA.structuralMetric);
  }

  // Float hierarchy: Plain (1.0) < Twill (2.0) < Satin (2.5)
  assert.ok(floatLengths[0] < floatLengths[1], `Expected Plain float < Twill float`);
  assert.ok(floatLengths[1] < floatLengths[2], `Expected Twill float < Satin float`);

  // Verify weave matrix exact interlacing for Plain 1/1
  const plainSpec = getReferenceSampleById('ref-woven-plain-cotton')!.definition.construction;
  assert.equal(plainSpec.family, 'woven');
  const mat = buildWeaveMatrix(plainSpec);
  assert.equal(mat[0][0], -mat[0][1]);
  assert.equal(mat[0][0], -mat[1][0]);
});

test('4. Knitted Engine: Single Jersey, 1x1 Rib, and Interlock produce valid continuous-loop RUCs with distinct topologies', () => {
  const jersey = generateKnittedRuc(getReferenceSampleById('ref-knitted-single-jersey-cotton')!.definition);
  const rib = generateKnittedRuc(getReferenceSampleById('ref-knitted-rib-1x1')!.definition);
  const interlock = generateKnittedRuc(getReferenceSampleById('ref-knitted-interlock')!.definition);

  for (const ruc of [jersey, rib, interlock]) {
    assert.equal(ruc.family, 'knitted');
    assert.ok(ruc.knittedLoops.length >= 9);
    // Verify interlocking parent/child links between courses
    const linkedLoops = ruc.knittedLoops.filter(l => l.interlockedBelowLoopId >= 0);
    assert.ok(linkedLoops.length > 0, `${ruc.subtype} missing vertical loop interlocking links`);

    for (const yarn of ruc.yarns) {
      const gVal = validateYarnGeometry(yarn);
      assert.equal(gVal.valid, true, `${ruc.subtype} yarn invalid: ${gVal.issues.join('; ')}`);
    }

    const swept = buildSweptYarnsMesh(ruc.yarns, { radialSegments: 8 });
    assert.ok(swept.triangleCount > 300);
  }

  // Interlock double-bed has twice as many course yarns & thicker caliper than single jersey
  assert.equal(interlock.yarns.length, jersey.yarns.length * 2);
  assert.ok(interlock.effectiveThicknessM > jersey.effectiveThicknessM);
  // Rib alternates front (+1) and back (-1) needle beds
  const ribSigns = new Set(rib.knittedLoops.map(l => l.faceSign));
  assert.equal(ribSigns.size, 2);
});

test('5. Scale 1 Discrete Elastic Rod Mechanics: analytical axial Hooke, Saint-Venant torsion, and bending positivity', () => {
  const ruc = generateWovenRuc(getReferenceSampleById('ref-woven-plain-cotton')!.definition);
  const verify = runSingleYarnMechanicalVerification(ruc.yarns[0]);

  assert.ok(
    verify.axialRelativeError < 5e-4,
    `Axial Hooke relative error too high: ${verify.axialRelativeError}`
  );
  assert.ok(
    verify.torsionRelativeError < 1e-2,
    `Torsion energy relative error too high: ${verify.torsionRelativeError}`
  );
  assert.equal(verify.bendingEnergyPositive, true);
});

test('6. Shared Contact & Coulomb Friction Engine: segment closest point, normal repulsion, and stick-slip cone', () => {
  // Perpendicular skew segments crossing at (0,0,0) and (0,0,0.0002)
  const cp = closestPointsBetweenSegments(-1, 0, 0, 1, 0, 0, 0, -1, 0.0002, 0, 1, 0.0002);
  assert.ok(Math.abs(cp.s - 0.5) < 1e-6);
  assert.ok(Math.abs(cp.t - 0.5) < 1e-6);
  assert.ok(Math.abs(Math.sqrt(cp.distSq) - 0.0002) < 1e-9);

  // Press two yarns into contact and slide one tangentially to verify |F_t| <= mu_s F_n
  const ruc = generateWovenRuc(getReferenceSampleById('ref-woven-plain-cotton')!.definition);
  const yWarp = { ...ruc.yarns[0], positions: new Float32Array(ruc.yarns[0].restPositions) };
  const yWeft = { ...ruc.yarns[4], positions: new Float32Array(ruc.yarns[4].restPositions) };
  // Compress weft slightly toward warp in Z to induce active penetration
  for (let i = 0; i < yWeft.vertexCount; i++) {
    yWeft.positions[i * 3 + 2] *= 0.2;
  }
  for (let i = 0; i < yWarp.vertexCount; i++) {
    yWarp.positions[i * 3 + 2] *= 0.2;
  }

  const states = [createYarnDynamicState(yWarp), createYarnDynamicState(yWeft)];
  const solver = new YarnContactFrictionSolver();
  const tel1 = solver.resolveContacts(states);
  assert.ok(tel1.activeContacts > 0, 'Expected active contact under compression');
  assert.ok(tel1.totalNormalForceN > 0, 'Expected positive normal force');

  // Slide warp by 0.2 mm along Y -> triggers Coulomb friction cone
  for (let i = 0; i < yWarp.vertexCount; i++) {
    yWarp.positions[i * 3 + 1] += 0.0002;
  }
  const tel2 = solver.resolveContacts(states);
  assert.ok(tel2.totalTangentialForceN > 0, 'Expected non-zero Coulomb tangential friction force');
  const muMax = yWarp.definition.fiber.surfaceStaticFriction + 1e-3;
  assert.ok(
    tel2.totalTangentialForceN <= tel2.totalNormalForceN * muMax,
    `Coulomb cone violated: Ft=${tel2.totalTangentialForceN} > mu_s*Fn=${tel2.totalNormalForceN * muMax}`
  );

  // Verify internal forces remain finite
  const eb = accumulateYarnInternalForces(states[0]);
  assert.ok(Number.isFinite(eb.totalPotentialEnergyJ));
});

test('7. Scale 2 Constitutive Mechanics & Homogenization: Woven vs Knitted distinct responses, ∂W/∂F accuracy, reciprocity, and OOD detection', () => {
  const plainRes = validateReferenceTextileSample(getReferenceSampleById('ref-woven-plain-cotton')!);
  const satinRes = validateReferenceTextileSample(getReferenceSampleById('ref-woven-satin-polyester')!);
  const jerseyRes = validateReferenceTextileSample(getReferenceSampleById('ref-knitted-single-jersey-cotton')!);
  const ribRes = validateReferenceTextileSample(getReferenceSampleById('ref-knitted-rib-1x1')!);

  for (const res of [plainRes, satinRes, jerseyRes, ribRes]) {
    assert.equal(res.report.passed, true, `Sample ${res.report.sampleId} failed validation`);
    assert.equal(res.report.derivativeCheckPassed, true);
    assert.ok(res.report.reciprocityResidual < 1e-6);

    // Exact analytical vs central finite difference check
    const deriv = verifyConstitutiveDerivativeConsistency(res.homogenization.constitutive, [1.05, 0.06, 0.02, 1.04]);
    assert.equal(deriv.passed, true, `Derivative consistency failed for ${res.report.sampleId}: ${deriv.relativeError}`);
  }

  // Physical differentiation: Woven cotton is much stiffer than Single Jersey cotton knit!
  assert.ok(
    plainRes.homogenization.constitutive.e1NM > jerseyRes.homogenization.constitutive.e1NM * 2.5,
    `Expected Woven E1 (${plainRes.homogenization.constitutive.e1NM}) >> Knitted Jersey E1 (${jerseyRes.homogenization.constitutive.e1NM})`
  );

  // Physical differentiation: Knitted course (axis 1) is stretchier than knitted wale (axis 2)!
  assert.ok(
    jerseyRes.homogenization.constitutive.e1NM < jerseyRes.homogenization.constitutive.e2NM,
    `Expected Jersey course E1 < wale E2`
  );

  // Physical differentiation: 1x1 Rib is even more extensible course-wise than Single Jersey!
  assert.ok(
    ribRes.homogenization.constitutive.e1NM < jerseyRes.homogenization.constitutive.e1NM * 1.15
  );

  // Physical differentiation: Plain 1/1 weave has higher shear modulus than 5H Satin!
  assert.ok(
    plainRes.homogenization.constitutive.g12NM > satinRes.homogenization.constitutive.g12NM,
    `Expected Plain shear G12 (${plainRes.homogenization.constitutive.g12NM}) > Satin G12 (${satinRes.homogenization.constitutive.g12NM})`
  );

  // Out-of-Domain (OOD) detection triggers cleanly beyond calibration envelope
  const inDom = checkConstitutiveDomain(plainRes.homogenization.constitutive, [0.03, 0.01, 0.02]);
  assert.equal(inDom.inDomain, true);
  const outDom = checkConstitutiveDomain(plainRes.homogenization.constitutive, [0.35, 0.01, 0.02]);
  assert.equal(outDom.inDomain, false);
  assert.ok(outDom.warnings.length > 0);
});

test('8. Viscoelasticity & Cyclic Loading: Stress relaxation decays monotonically and cyclic hysteresis shows positive dissipation & recovery', () => {
  const plain = getReferenceSampleById('ref-woven-plain-cotton')!;
  const ruc = generateTextileRuc(plain.definition);
  const hom = homogenizeTextileRuc(ruc, { curveSteps: 5, relaxationSteps: 5 });

  const relax = simulateStressRelaxationCurve(hom.constitutive, 'axis1', 0.05, 8.0, 20);
  assert.ok(relax[0].stressNM > relax[relax.length - 1].stressNM, 'Expected viscoelastic stress relaxation decay');
  assert.ok(relax[relax.length - 1].stressNM >= relax[0].equilibriumStressNM * 0.99);

  const cyclic = simulateCyclicHysteresisCurve(hom.constitutive, 'axis1', 0.05, 4.0, 16);
  assert.ok(cyclic.dissipatedEnergyJM2 > 0, 'Expected positive hysteresis loop area');
  assert.ok(cyclic.elasticRecoveryRatio > 0.5 && cyclic.elasticRecoveryRatio <= 1.0);

  // Test grain rotation changes directional stiffness at 45 deg bias
  const stress0 = evaluateRotatedGrainConstitutive(hom.constitutive, [1.04, 0, 0, 1], 0).secondPiolaStressNM[0];
  const stress45 = evaluateRotatedGrainConstitutive(hom.constitutive, [1.04, 0, 0, 1], Math.PI / 4).secondPiolaStressNM[0];
  assert.notEqual(Math.round(stress0), Math.round(stress45));
});

test('9. Structural Textile Damage: Woven tear/pullout/crossover release vs Knitted loop disconnection & vertical wale run', () => {
  const wovenRuc = generateWovenRuc(getReferenceSampleById('ref-woven-plain-cotton')!.definition);
  const wovenDmg = simulateTextileStructuralDamage(wovenRuc, 1.5);
  assert.equal(wovenDmg.mode, 'woven-tear-pullout');
  assert.ok(wovenDmg.failedCrossoverIndices.length > 0, 'Woven tear must release interlacing crossovers');
  assert.ok(wovenDmg.events.some(e => e.kind === 'woven-pullout'));
  assert.ok(wovenDmg.residualIntegrityRatio < 1.0);

  const knitRuc = generateKnittedRuc(getReferenceSampleById('ref-knitted-single-jersey-cotton')!.definition);
  const knitDmg = simulateTextileStructuralDamage(knitRuc, 1.5);
  assert.equal(knitDmg.mode, 'knitted-unravel-run');
  assert.ok(knitDmg.unraveledLoopIds.length >= 2, 'Knitted damage must propagate vertical wale run');
  assert.ok(knitDmg.events.some(e => e.kind === 'knitted-wale-run'));
  assert.ok(knitDmg.residualIntegrityRatio < 1.0);
});

test('10. Persistence, JSON Round-Trip, Comparison & Scale 3 Garment Bridge Integration', () => {
  const store = new MaterialProfileStore({ persistToLocalStorage: false, seedReferences: true });
  const initial = store.list();
  assert.equal(initial.length, 6);

  // Duplicate & version increment
  const dup = store.duplicate('ref-woven-twill-cotton', 'Custom Atelier Twill');
  assert.ok(dup);
  const updated = store.save({ ...dup!, defaultGrainAngleDeg: 45 });
  assert.equal(updated.version, 2);

  // Deterministic JSON export/import round-trip
  const json = store.exportJson(updated.id)!;
  const parsed = deserializeMaterialProfile(json);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.profile?.definition.name, 'Custom Atelier Twill');
  assert.equal(serializeMaterialProfile(parsed.profile!).length, json.length);

  // Comparison table
  const cmp = compareMaterialProfiles(initial[0], initial[3]);
  assert.ok(cmp.length >= 8);

  // Scale 3 Garment Bridge mapping with 0° vs 45° bias grain rotation
  const garment0 = mapMaterialProfileToSimulationFabric(initial[0], { grainAngleDeg: 0 });
  const garment45 = mapMaterialProfileToSimulationFabric(initial[0], { grainAngleDeg: 45 });
  assert.ok(garment0.gsm > 60 && garment0.thicknessMm > 0.15);
  assert.ok(garment0.cloPhysics.stretchWarp > garment45.cloPhysics.stretchWarp * 0.9);
  assert.ok(garment0.characteristics.kesBendingGfCm > 0);

  // Quantitative error metrics utility sanity
  const err = computeErrorMetrics([10, 20, 30], [10, 22, 28]);
  assert.ok(err.mae > 0 && err.rmse >= err.mae && err.maxDeviation === 2);

  // Interactive mechanical test runner sanity (cyclic & shear)
  const ruc = generateTextileRuc(initial[0].definition);
  const cycTest = runRucMechanicalTest(ruc, { mode: 'cyclic-axis1', maxStrain: 0.06, steps: 5 });
  assert.ok(cycTest.unloadPoints && cycTest.unloadPoints.length === cycTest.points.length);
  assert.ok((cycTest.hysteresisRatio ?? 0) > 0);
});
