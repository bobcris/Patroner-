/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DatCollisionTruncator,
  buildTriangleFemRestData,
  closestPointOnTriangleBarycentric,
  computeAdaptiveGravityDeltaY,
  computeDivisionPlane,
  computeSmoothCoulombFriction,
  eeSeparator,
  evaluateTriangleNeoHookeanEnergy,
  nedoSoftClip,
  planeTruncationT,
  solveFemMembranePass,
  type SeparatorOutput,
  type SmoothCoulombResult
} from '../worker/nedo-physics-kernels';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { AvatarSurfaceBVH } from '../runtime/AvatarSurfaceBVH';
import { clampClothSolverParams, DEFAULT_CLOTH_SOLVER_PARAMS } from '../runtime/sim-params-math';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  type SimulationConfig
} from '../ports/simulation-ports';

const TEST_MEASUREMENTS: BodyMeasurements = {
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

function makeSep(): SeparatorOutput {
  return { nx: 0, ny: 1, nz: 0, dist: 0, qx: 0, qy: 0, qz: 0, baryU: 0, baryV: 0, baryW: 0 };
}

test('NeDO adaptive warm-start: resting vertices get zero downward sag while free-falling cloth gets full gravity', () => {
  const dt = 1 / 360;
  const g = -9.81;

  // Resting on skin: velY = 0, prevVelY = 0 -> dy must be 0 (no downward overshoot/bounce)
  const restingDy = computeAdaptiveGravityDeltaY(0, 0, g, dt, true);
  assert.equal(restingDy, 0);

  // Free fall: prevVelY = -1.0, velY = -1.0 - 9.81 * dt -> receives full g * dt^2
  const freeFallDy = computeAdaptiveGravityDeltaY(-1.0 + g * dt, -1.0, g, dt, true);
  assert.ok(Math.abs(freeFallDy - g * dt * dt) < 1e-10);

  // First substep without history -> falls back to full gravity
  const initialDy = computeAdaptiveGravityDeltaY(0, 0, g, dt, false);
  assert.ok(Math.abs(initialDy - g * dt * dt) < 1e-10);

  // Rising/rebounding vertex (velY > prevVelY) clamps drop to 0
  const reboundDy = computeAdaptiveGravityDeltaY(0.2, -0.1, g, dt, true);
  assert.equal(reboundDy, 0);
});

test('NeDO C^1 Neo-Hookean Triangle FEM: zero energy at rest, restores sheared/stretched triangles, and stays finite on collapsed/inverted triangles', () => {
  // Single right triangle in XY plane: (0,0,0), (0.1,0,0), (0,0.1,0)
  const rest = new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]);
  const indices = new Uint32Array([0, 1, 2]);
  const fem = buildTriangleFemRestData(rest, indices);
  assert.equal(fem.triCount, 1);
  assert.ok(Math.abs(fem.restArea[0] - 0.005) < 1e-6);

  // 1. At exact rest, Neo-Hookean energy is 0 and J = 1
  const eRest = evaluateTriangleNeoHookeanEnergy(
    0, 0, 0, 0.1, 0, 0, 0, 0.1, 0,
    fem.dm00[0], fem.dm01[0], fem.dm10[0], fem.dm11[0],
    fem.restArea[0], 10, 10
  );
  assert.ok(Math.abs(eRest.J - 1.0) < 1e-5);
  assert.ok(eRest.energy < 1e-10);

  // 2. Sheared & stretched triangle -> solveFemMembranePass lowers energy monotonically
  const deformed = new Float32Array([0, 0, 0, 0.135, 0.025, 0, 0.04, 0.125, 0]);
  const invMass = new Float32Array([0, 1, 1]);
  const eBefore = evaluateTriangleNeoHookeanEnergy(
    deformed[0], deformed[1], deformed[2],
    deformed[3], deformed[4], deformed[5],
    deformed[6], deformed[7], deformed[8],
    fem.dm00[0], fem.dm01[0], fem.dm10[0], fem.dm11[0],
    fem.restArea[0], 10, 10
  ).energy;

  for (let k = 0; k < 12; k++) {
    solveFemMembranePass(deformed, invMass, fem, 1 / (0.003 * 0.003), 1e-5, 1e-5, 0.45);
  }

  const eAfter = evaluateTriangleNeoHookeanEnergy(
    deformed[0], deformed[1], deformed[2],
    deformed[3], deformed[4], deformed[5],
    deformed[6], deformed[7], deformed[8],
    fem.dm00[0], fem.dm01[0], fem.dm10[0], fem.dm11[0],
    fem.restArea[0], 10, 10
  ).energy;
  assert.ok(eAfter < eBefore * 0.25, `Expected FEM pass to reduce membrane energy strongly (${eAfter} vs ${eBefore})`);

  // 3. Completely collapsed (zero-area, det = 0) triangle MUST stay 100% finite (C^1 linear extension!)
  const collapsed = new Float32Array([0, 0, 0, 0.05, 0, 0, 0.02, 0, 0]);
  solveFemMembranePass(collapsed, invMass, fem, 1 / (0.003 * 0.003), 1e-4, 1e-4, 0.4);
  for (let i = 0; i < collapsed.length; i++) {
    assert.ok(Number.isFinite(collapsed[i]), `Expected finite position on collapsed triangle at index ${i}`);
  }
});

test('NeDO C^1 smooth Huber-Coulomb stick-slip friction: chatter-free static lock & continuous transition at tNorm == eps', () => {
  const out: SmoothCoulombResult = { rvx: 0, rvy: 0, rvz: 0, isSticking: false };
  const eps = 0.0005;
  const mu = 0.6;
  const normalLoad = 0.005; // maxFric = 0.003 > eps -> full static stick inside eps

  // Tiny tangential drift below eps -> completely locked (zero slip, isSticking = true)
  computeSmoothCoulombFriction(0.0002, 0, 0.0001, 0, 1, 0, normalLoad, mu, eps, out);
  assert.equal(out.isSticking, true);
  assert.ok(Math.hypot(out.rvx, out.rvz) < 1e-9);

  // High tangential speed above maxFric -> smooth Coulomb kinetic sliding (reduces speed by exact maxFric)
  computeSmoothCoulombFriction(0.01, 0, 0, 0, 1, 0, normalLoad, mu, eps, out);
  assert.equal(out.isSticking, false);
  assert.ok(Math.abs(out.rvx - (0.01 - mu * normalLoad)) < 1e-7);

  // Continuity check right across tNorm == eps when maxFric < eps
  const smallLoad = 0.0002; // maxFric = 0.00012 < eps
  const outBelow: SmoothCoulombResult = { rvx: 0, rvy: 0, rvz: 0, isSticking: false };
  const outAbove: SmoothCoulombResult = { rvx: 0, rvy: 0, rvz: 0, isSticking: false };
  computeSmoothCoulombFriction(eps - 1e-7, 0, 0, 0, 1, 0, smallLoad, mu, eps, outBelow);
  computeSmoothCoulombFriction(eps + 1e-7, 0, 0, 0, 1, 0, smallLoad, mu, eps, outAbove);
  assert.ok(Math.abs(outBelow.rvx - outAbove.rvx) < 1e-5, 'Expected C^1 continuity across eps boundary');
});

test('NeDO Divide and Truncate (DAT): prevents high-speed cloth vertex from crossing a non-adjacent triangle & reuses contact snapshot within trust region', () => {
  // Verify exact separating-plane helper math first
  const plane = computeDivisionPlane(0.0, 0.02, 0.01, 0.01, 0.05);
  assert.ok(Math.abs(plane - 0.01) < 1e-9);
  const tTrunc = planeTruncationT(0, 0.02, 0, 0, -0.05, 0, 0, 1, 0, 0.01, 0.85, 0.0001);
  assert.ok(tTrunc > 0 && tTrunc < 0.2, `Expected strict truncation factor < 0.2, got ${tTrunc}`);
  // After truncation, vertex MUST remain strictly on positive side of plane!
  const yFinal = 0.02 + tTrunc * -0.05;
  assert.ok(yFinal > 0.01, `Vertex crossed separating plane: yFinal=${yFinal}`);

  // Verify eeSeparator on two skew segments separated along Y by 0.015m
  const eeOut = makeSep();
  eeSeparator(0, 0.015, -0.1, 0, 0.015, 0.1, -0.1, 0, 0, 0.1, 0, 0, eeOut);
  assert.ok(Math.abs(eeOut.dist - 0.015) < 1e-6);
  assert.ok(Math.abs(eeOut.ny - 1.0) < 1e-6);

  // Full DatCollisionTruncator test: 2 non-adjacent sheets (indices >= 4 apart so not skipped as 2-ring)
  // Sheet A (fixed triangle at y = 0.50): verts 0, 1, 2
  // Spacer verts: 3, 4, 5 (far away)
  // Sheet B (moving triangle at y = 0.506 trying to plunge to y = 0.45): verts 6, 7, 8
  const currentPos = new Float32Array([
    -0.1, 0.50, -0.1,
    0.1, 0.50, -0.1,
    0.0, 0.50, 0.1,
    5, 5, 5,
    5.1, 5, 5,
    5, 5.1, 5,
    0.0, 0.506, 0.0,
    0.05, 0.506, 0.0,
    0.0, 0.506, 0.05
  ]);
  const proposedPos = new Float32Array(currentPos);
  // Propose aggressive downward tunnel through Sheet A (0.506 -> 0.44)!
  proposedPos[6 * 3 + 1] = 0.44;
  proposedPos[7 * 3 + 1] = 0.44;
  proposedPos[8 * 3 + 1] = 0.44;

  const invMass = new Float32Array([0, 0, 0, 0, 0, 0, 1, 1, 1]);
  const indices = new Uint32Array([0, 1, 2, 6, 7, 8]);

  const dat = new DatCollisionTruncator();
  const truncated = dat.truncateAndSeparate(currentPos, proposedPos, invMass, 9, indices, 0.008, 0.85);
  assert.ok(truncated >= 1, 'Expected DAT to truncate plunging vertex');
  assert.ok(proposedPos[6 * 3 + 1] > 0.50, `Expected DAT to block tunneling below y=0.50, got ${proposedPos[6 * 3 + 1]}`);
  assert.equal(dat.lastRefreshCount, 1);

  // Second call with tiny motion (< refreshRadius) MUST reuse broad-phase snapshot without rebuilding!
  const proposedTiny = new Float32Array(currentPos);
  proposedTiny[6 * 3 + 1] = 0.5055;
  dat.truncateAndSeparate(currentPos, proposedTiny, invMass, 9, indices, 0.008, 0.85);
  assert.equal(dat.lastRefreshCount, 1, 'Expected DAT to reuse broad-phase snapshot within radial trust region');
});

test('NeDO AvatarSurfaceBVH temporal face-hint tightening & barycentric skin velocity match exact closest point', () => {
  // Build a simple cylinder mesh representing a torso/limb
  const geo = new THREE.CylinderGeometry(0.12, 0.12, 0.6, 16, 4);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.position.set(0, 1.0, 0);
  mesh.updateMatrixWorld(true);

  const bvh = new AvatarSurfaceBVH(mesh);
  const clothPos = new Float32Array([
    0.135, 1.0, 0.0,
    -0.135, 1.05, 0.02,
    0.0, 0.95, 0.138
  ]);

  // First query populates prevContactFaces cache; second query uses tightened face-hint search radius!
  const contacts1 = bvh.extractClothSurfaceContacts(clothPos, 0.085);
  const contacts2 = bvh.extractClothSurfaceContacts(clothPos, 0.085);

  for (let i = 0; i < 3; i++) {
    const o = i * 9;
    const nLen1 = Math.hypot(contacts1[o + 3], contacts1[o + 4], contacts1[o + 5]);
    const nLen2 = Math.hypot(contacts2[o + 3], contacts2[o + 4], contacts2[o + 5]);
    assert.ok(nLen1 > 0.95, 'Expected valid contact normal on first BVH pass');
    assert.ok(nLen2 > 0.95, 'Expected valid contact normal on face-hint tightened pass');
    assert.ok(Math.abs(contacts1[o] - contacts2[o]) < 1e-5, 'Face-hint tightened query must be lossless');
    assert.ok(Math.abs(contacts1[o + 1] - contacts2[o + 1]) < 1e-5);
    assert.ok(Math.abs(contacts1[o + 2] - contacts2[o + 2]) < 1e-5);
  }

  // Verify barycentric helper weights sum strictly to 1 and lie in [0, 1]
  const sep = makeSep();
  closestPointOnTriangleBarycentric(0.03, 0.02, 0.05, 0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, sep);
  assert.ok(Math.abs(sep.baryU + sep.baryV + sep.baryW - 1.0) < 1e-6);
  assert.ok(sep.baryU >= 0 && sep.baryV >= 0 && sep.baryW >= 0);
  assert.ok(Math.abs(sep.dist - 0.05) < 1e-6);

  bvh.dispose();
  geo.dispose();
});

test('NeDO integrated ClothSimKernel: stable drape across Dress, Pants, and multi-layer Suit with FEM + Adaptive Init + DAT enabled', () => {
  const fabric = ENHANCED_PRESET_FABRICS[0];
  const solverParams = clampClothSolverParams({
    ...DEFAULT_CLOTH_SOLVER_PARAMS,
    adaptiveInit: true,
    femMembrane: true,
    datCollision: true
  });
  assert.equal(solverParams.adaptiveInit, true);
  assert.equal(solverParams.femMembrane, true);
  assert.equal(solverParams.datCollision, true);
  assert.ok(Math.abs(nedoSoftClip(100, 10) - 10) < 1e-6);

  for (const archetype of ['midi-skirt', 'tailored-pants', 'tailored-suit'] as const) {
    const kernel = new ClothSimKernel();
    const config: SimulationConfig = {
      revisionId: 1,
      garmentCategory: archetype === 'midi-skirt' ? 'skirt' : 'dress',
      silhouette: 'Minimalist tailored',
      measurements: TEST_MEASUREMENTS,
      poseId: 'CATWALK_WALK',
      fabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      meshSource: 'baseline',
      particleDistanceMm: 20,
      physicsOverride: { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE },
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype, selfCollision: true },
      solverParams
    };
    kernel.initialize(config, []);

    let lastOut = kernel.step(1, 1 / 60);
    for (let f = 0; f < 14; f++) {
      lastOut = kernel.step(1, 1 / 60);
    }
    assert.ok(lastOut, `Expected valid frame output for ${archetype}`);
    for (let i = 0; i < lastOut.positions.length; i++) {
      assert.ok(Number.isFinite(lastOut.positions[i]), `NaN/Inf detected in ${archetype} at ${i}`);
    }
    assert.ok(lastOut.metrics.maxStrainPct < 220, `Excessive strain in ${archetype}: ${lastOut.metrics.maxStrainPct}%`);
  }
});
