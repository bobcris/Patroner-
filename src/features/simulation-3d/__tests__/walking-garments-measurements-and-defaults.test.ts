/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_STAGE_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type AvatarBodyProfile,
  type BodyMeasurements,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';
import {
  GARMENT_ARCHETYPE_CATALOG,
  buildTailored2DPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { SIMULATION_FABRICS } from '../../../engine/fabric/simulation-fabric-library';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { RiggedAvatarEngine } from '../runtime/RiggedAvatarEngine';

const BASE_MEASUREMENTS: BodyMeasurements = {
  height: 172,
  bust: 90,
  underbust: 76,
  waist: 70,
  highHip: 86,
  hips: 96,
  shoulder: 40,
  armLength: 60,
  upperArm: 28,
  inseam: 80,
  thigh: 55,
  calf: 35,
  neck: 35
};

const FABRIC_BY_ID = new Map(SIMULATION_FABRICS.map(f => [f.id, f]));

function makeAvatarProfile(scaleXZ = 1, scaleY = 1): AvatarBodyProfile {
  const yMin = 0;
  const yMax = 1.72 * scaleY;
  const sliceCount = 48;
  const angleCount = 36;
  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);
  for (let s = 0; s < sliceCount; s++) {
    const y = (s / (sliceCount - 1)) * yMax;
    const yn = y / scaleY;
    let rx = 0.14;
    let rz = 0.10;
    let cz = 0;
    if (yn < 0.84) {
      rx = 0.16;
      rz = 0.11;
    } else if (yn < 1.02) {
      rx = 0.175;
      rz = 0.115;
    } else if (yn < 1.24) {
      rx = 0.135;
      rz = 0.095;
    } else if (yn < 1.44) {
      rx = 0.165;
      rz = 0.115;
      cz = 0.015;
    } else {
      rx = 0.065;
      rz = 0.065;
    }
    rx *= scaleXZ;
    rz *= scaleXZ;
    cz *= scaleXZ;
    centerZ[s] = cz;
    for (let a = 0; a < angleCount; a++) {
      const th = (a / angleCount) * Math.PI * 2;
      radii[s * angleCount + a] = 1 / Math.hypot(Math.sin(th) / rx, Math.cos(th) / rz);
    }
  }
  return {
    yMin,
    yMax,
    sliceCount,
    angleCount,
    radii,
    centerX,
    centerZ,
    ankleY: 0.1 * scaleY,
    kneeY: 0.48 * scaleY,
    hipY: 0.9 * scaleY,
    waistY: 1.08 * scaleY,
    bustY: 1.28 * scaleY,
    collarY: 1.44 * scaleY,
    shoulderHalfW: 0.19 * scaleXZ,
    hipHalfW: 0.175 * scaleXZ,
    waistHalfW: 0.135 * scaleXZ,
    limbSegments: {
      leftThigh: {
        a: [0.09 * scaleXZ, 0.9 * scaleY, 0],
        b: [0.085 * scaleXZ, 0.48 * scaleY, 0],
        radiusA: 0.082 * scaleXZ,
        radiusB: 0.064 * scaleXZ
      },
      leftShin: {
        a: [0.085 * scaleXZ, 0.48 * scaleY, 0],
        b: [0.08 * scaleXZ, 0.1 * scaleY, 0],
        radiusA: 0.06 * scaleXZ,
        radiusB: 0.044 * scaleXZ
      },
      rightThigh: {
        a: [-0.09 * scaleXZ, 0.9 * scaleY, 0],
        b: [-0.085 * scaleXZ, 0.48 * scaleY, 0],
        radiusA: 0.082 * scaleXZ,
        radiusB: 0.064 * scaleXZ
      },
      rightShin: {
        a: [-0.085 * scaleXZ, 0.48 * scaleY, 0],
        b: [-0.08 * scaleXZ, 0.1 * scaleY, 0],
        radiusA: 0.06 * scaleXZ,
        radiusB: 0.044 * scaleXZ
      },
      leftArm: {
        a: [0.19 * scaleXZ, 1.38 * scaleY, 0],
        b: [0.24 * scaleXZ, 1.12 * scaleY, 0],
        radiusA: 0.052 * scaleXZ,
        radiusB: 0.042 * scaleXZ
      },
      rightArm: {
        a: [-0.19 * scaleXZ, 1.38 * scaleY, 0],
        b: [-0.24 * scaleXZ, 1.12 * scaleY, 0],
        radiusA: 0.052 * scaleXZ,
        radiusB: 0.042 * scaleXZ
      }
    }
  };
}

function makeWalkFrame(phase: number, scaleXZ = 1, scaleY = 1): SkeletonColliderFrame {
  const swing = Math.sin(phase) * 0.45;
  const hipX = 0.095 * scaleXZ;
  const sy = scaleY;
  const sx = scaleXZ;
  const hipY = 0.9 * sy;
  const lKneeZ = Math.sin(swing) * 0.42;
  const lKneeY = hipY - Math.cos(swing) * 0.42 * sy;
  const rKneeZ = Math.sin(-swing) * 0.42;
  const rKneeY = hipY - Math.cos(-swing) * 0.42 * sy;
  const lAnkZ = lKneeZ + Math.sin(swing - 0.35) * 0.4;
  const lAnkY = Math.max(0.08, lKneeY - Math.cos(swing - 0.35) * 0.4 * sy);
  const rAnkZ = rKneeZ + Math.sin(-swing - 0.35) * 0.4;
  const rAnkY = Math.max(0.08, rKneeY - Math.cos(-swing - 0.35) * 0.4 * sy);
  return {
    hipsDelta: [Math.sin(phase) * 0.015, Math.abs(Math.cos(phase)) * 0.015, 0],
    hipsYawRad: Math.sin(phase) * 0.07,
    pelvisCenter: [Math.sin(phase) * 0.015, hipY, 0],
    chestCenter: [-Math.sin(phase) * 0.008, 1.32 * sy, 0.01],
    capsules: [
      { ax: 0, ay: 0.86 * sy, az: 0, bx: 0, by: 1.0 * sy, bz: 0, radius: 0.155 * sx, radiusB: 0.132 * sx, kind: 'torso', side: 'center' },
      { ax: 0, ay: 0.98 * sy, az: 0, bx: 0, by: 1.18 * sy, bz: 0, radius: 0.13 * sx, radiusB: 0.145 * sx, kind: 'torso', side: 'center' },
      { ax: 0, ay: 1.16 * sy, az: 0, bx: 0, by: 1.38 * sy, bz: 0.01, radius: 0.148 * sx, radiusB: 0.155 * sx, kind: 'torso', side: 'center' },
      { ax: -0.17 * sx, ay: 1.39 * sy, az: 0, bx: 0.17 * sx, by: 1.39 * sy, bz: 0, radius: 0.062 * sx, radiusB: 0.062 * sx, kind: 'torso', side: 'center' },
      { ax: 0, ay: 1.41 * sy, az: 0, bx: 0, by: 1.52 * sy, bz: 0, radius: 0.056 * sx, radiusB: 0.054 * sx, kind: 'torso', side: 'center' },
      { ax: hipX, ay: hipY, az: 0, bx: hipX, by: lKneeY, bz: lKneeZ, radius: 0.084 * sx, radiusB: 0.064 * sx, kind: 'leg', side: 'left' },
      { ax: hipX, ay: lKneeY, az: lKneeZ, bx: hipX, by: lAnkY, bz: lAnkZ, radius: 0.06 * sx, radiusB: 0.044 * sx, kind: 'leg', side: 'left' },
      { ax: -hipX, ay: hipY, az: 0, bx: -hipX, by: rKneeY, bz: rKneeZ, radius: 0.084 * sx, radiusB: 0.064 * sx, kind: 'leg', side: 'right' },
      { ax: -hipX, ay: rKneeY, az: rKneeZ, bx: -hipX, by: rAnkY, bz: rAnkZ, radius: 0.06 * sx, radiusB: 0.044 * sx, kind: 'leg', side: 'right' },
      { ax: 0.19 * sx, ay: 1.38 * sy, az: 0, bx: 0.24 * sx, by: 1.12 * sy, bz: -swing * 0.25, radius: 0.05 * sx, radiusB: 0.042 * sx, kind: 'arm', side: 'left' },
      { ax: -0.19 * sx, ay: 1.38 * sy, az: 0, bx: -0.24 * sx, by: 1.12 * sy, bz: swing * 0.25, radius: 0.05 * sx, radiusB: 0.042 * sx, kind: 'arm', side: 'right' }
    ]
  };
}

function extractUniqueEdges(indices: Uint32Array): Array<[number, number]> {
  const edges: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = Math.min(tri[k], tri[(k + 1) % 3]);
      const b = Math.max(tri[k], tri[(k + 1) % 3]);
      const key = `${a}_${b}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push([a, b]);
      }
    }
  }
  return edges;
}

function measureMaxEdge(pos: Float32Array, edges: ReadonlyArray<[number, number]>): number {
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `Vertex coordinate ${i} must be finite`);
  }
  let maxE = 0;
  for (const [a, b] of edges) {
    const d = Math.hypot(
      pos[b * 3] - pos[a * 3],
      pos[b * 3 + 1] - pos[a * 3 + 1],
      pos[b * 3 + 2] - pos[a * 3 + 2]
    );
    if (d > maxE) maxE = d;
  }
  return maxE;
}

test('default configuration starts static with zero wind and zero environment effects', () => {
  assert.equal(DEFAULT_WIND_CONFIG.enabled, false);
  assert.equal(DEFAULT_WIND_CONFIG.speedMps, 0);
  assert.equal(DEFAULT_WIND_CONFIG.turbulence, 0);
  assert.equal(DEFAULT_WIND_CONFIG.gustStrength, 0);
  assert.equal(DEFAULT_WIND_CONFIG.showGizmo, false);

  assert.equal(DEFAULT_STAGE_ENVIRONMENT.fogDensity, 0);
  assert.equal(DEFAULT_PHYSICS_ENVIRONMENT.rainWetness, 0);
  assert.equal(DEFAULT_PHYSICS_ENVIRONMENT.angularVelocityRadSec, 0);
  assert.equal(DEFAULT_GARMENT_CONSTRUCTION.internalPressureKpa, 0);

  const engine = new RiggedAvatarEngine();
  const status = engine.getStatus();
  assert.equal(status.motionPlaying, false, 'RiggedAvatarEngine must start paused until simulation is launched');
});

test('all 26 catalog garments simulate cleanly on a walking avatar without crotch or shin tearing', () => {
  const baseProf = makeAvatarProfile(1, 1);

  for (const entry of GARMENT_ARCHETYPE_CATALOG) {
    const fabric = FABRIC_BY_ID.get(entry.defaultFabricId) ?? SIMULATION_FABRICS[0];
    const doc = buildTailored2DPatternDocument(entry.id, BASE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const kernel = new ClothSimKernel();
    const initFrame = kernel.initialize(
      {
        revisionId: 1,
        garmentArchetype: entry.id,
        garmentCategory: entry.category,
        poseId: 'A_POSE',
        fabric,
        measurements: BASE_MEASUREMENTS,
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        wind: DEFAULT_WIND_CONFIG,
        physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
        pattern2DDocument: doc,
        avatarBodyProfile: baseProf
      },
      []
    );
    assert.ok(initFrame.indices && initFrame.indices.length > 0, `${entry.id} must emit mesh indices`);
    const edges = extractUniqueEdges(initFrame.indices);
    let lastFrame = initFrame;
    for (let s = 0; s < 35; s++) {
      kernel.setSkeletonColliders(makeWalkFrame(s * 0.22, 1, 1));
      const stepped = kernel.step(1, 1 / 60);
      assert.ok(stepped, `${entry.id} step ${s} returned frame`);
      lastFrame = stepped;
    }
    const maxEdgeM = measureMaxEdge(lastFrame.positions, edges);
    assert.ok(
      maxEdgeM < 0.095,
      `${entry.id} walking max edge ${(maxEdgeM * 100).toFixed(1)}cm exceeded 9.5cm safety bound`
    );
  }
});

test('extreme M -> XL -> XS body measurement morphs stay stable during live walking across garment families', () => {
  const baseProf = makeAvatarProfile(1, 1);
  const xlProf = makeAvatarProfile(1.14, 1.03);
  const xsProf = makeAvatarProfile(0.88, 0.94);
  const xlMeas: BodyMeasurements = {
    ...BASE_MEASUREMENTS,
    height: BASE_MEASUREMENTS.height + 5,
    bust: BASE_MEASUREMENTS.bust * 1.14,
    waist: BASE_MEASUREMENTS.waist * 1.14,
    hips: BASE_MEASUREMENTS.hips * 1.14,
    thigh: BASE_MEASUREMENTS.thigh * 1.14
  };
  const xsMeas: BodyMeasurements = {
    ...BASE_MEASUREMENTS,
    height: BASE_MEASUREMENTS.height - 10,
    bust: BASE_MEASUREMENTS.bust * 0.88,
    waist: BASE_MEASUREMENTS.waist * 0.88,
    hips: BASE_MEASUREMENTS.hips * 0.88,
    thigh: BASE_MEASUREMENTS.thigh * 0.88
  };

  const sampleGarments = [
    'boxer-briefs',
    'bralette-briefs',
    'joggers',
    'tailored-pants',
    'selvedge-jeans',
    'seroual-chelka',
    'midi-skirt',
    'crew-tshirt',
    'fitted-turtleneck',
    'tight-tunic',
    'sweatshirt',
    'wrap-gown',
    'algerian-caftan',
    'algerian-karakou',
    'couture-cape'
  ] as const;

  for (const arch of sampleGarments) {
    const entry = GARMENT_ARCHETYPE_CATALOG.find(g => g.id === arch)!;
    const fabric = FABRIC_BY_ID.get(entry.defaultFabricId) ?? SIMULATION_FABRICS[0];
    const doc = buildTailored2DPatternDocument(arch, BASE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const kernel = new ClothSimKernel();
    const initFrame = kernel.initialize(
      {
        revisionId: 1,
        garmentArchetype: arch,
        garmentCategory: entry.category,
        poseId: 'A_POSE',
        fabric,
        measurements: BASE_MEASUREMENTS,
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        wind: DEFAULT_WIND_CONFIG,
        physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
        pattern2DDocument: doc,
        avatarBodyProfile: baseProf
      },
      []
    );
    const edges = extractUniqueEdges(initFrame.indices!);

    let last = initFrame;
    for (let s = 0; s < 25; s++) {
      kernel.setSkeletonColliders(makeWalkFrame(s * 0.22, 1, 1));
      last = kernel.step(1, 1 / 60)!;
    }

    // Morph to XL mid-walk
    kernel.updateAvatarColliderProfile(xlProf, xlMeas);
    for (let s = 0; s < 20; s++) {
      kernel.setSkeletonColliders(makeWalkFrame((25 + s) * 0.22, 1.14, 1.03));
      last = kernel.step(1, 1 / 60)!;
    }
    const maxXl = measureMaxEdge(last.positions, edges);
    assert.ok(maxXl < 0.13, `${arch} XL morph max edge ${(maxXl * 100).toFixed(1)}cm exceeded 13cm`);

    // Morph to XS mid-walk (must not inject downward capsule velocity impulse)
    kernel.updateAvatarColliderProfile(xsProf, xsMeas);
    for (let s = 0; s < 20; s++) {
      kernel.setSkeletonColliders(makeWalkFrame((45 + s) * 0.22, 0.88, 0.94));
      last = kernel.step(1, 1 / 60)!;
    }
    const maxXs = measureMaxEdge(last.positions, edges);
    assert.ok(maxXs < 0.095, `${arch} XS morph max edge ${(maxXs * 100).toFixed(1)}cm exceeded 9.5cm`);
  }
});
