/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  evaluateProfileSurfacePoint,
  rotateDirectionByBoneAnchor,
  sampleAvatarBodyProfile,
  transformPointByBoneAnchor
} from '../runtime/avatar-body-profile';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type AvatarBodyProfile,
  type AvatarBoneAnchorTransform,
  type GarmentArchetypeId,
  type SimulationConfig,
  type SimulationFrameOutput
} from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const BASE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  bust: 90,
  waist: 72,
  highHip: 90,
  lowHip: 98,
  waistToHip: 20,
  skirtLength: 60,
  acrossBack: 37
};

/**
 * Builds a realistic slender female anatomical AvatarBodyProfile (matching Aria's ~1.70m proportions)
 * with an elliptical torso (wider along X than Z) and realistic waist/hip/bust taper.
 */
function buildSyntheticSlenderProfile(scale = 1.0): AvatarBodyProfile {
  const sliceCount = 32;
  const angleCount = 36;
  const yMin = 0.08;
  const yMax = 1.48;
  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);

  for (let s = 0; s < sliceCount; s++) {
    const t = s / (sliceCount - 1);
    const y = yMin + t * (yMax - yMin);
    centerX[s] = 0;
    centerZ[s] = 0.005 * Math.sin(t * Math.PI);

    // Anatomical half-width (rx) and half-depth (rz) along height
    let rx = 0.11;
    let rz = 0.085;
    if (y > 1.32) {
      // Shoulder/collar taper
      rx = 0.155;
      rz = 0.095;
    } else if (y > 1.14) {
      // Bust
      rx = 0.142;
      rz = 0.112;
    } else if (y > 0.96) {
      // Waist (slender 64cm circumference ~ r=0.102m)
      rx = 0.108;
      rz = 0.086;
    } else if (y > 0.78) {
      // High/low hip
      rx = 0.156;
      rz = 0.114;
    } else {
      // Legs envelope
      rx = 0.125;
      rz = 0.082;
    }

    rx *= scale;
    rz *= scale;

    for (let a = 0; a < angleCount; a++) {
      const theta = (a / angleCount) * Math.PI * 2;
      const sx = Math.sin(theta);
      const cz = Math.cos(theta);
      // Exact ellipse radial distance along azimuth theta
      const r = (rx * rz) / Math.hypot(rz * sx, rx * cz);
      radii[s * angleCount + a] = r;
    }
  }

  return {
    avatarKey: `synthetic-aria-${scale.toFixed(2)}`,
    sliceCount,
    angleCount,
    yMin,
    yMax,
    radii,
    centerX,
    centerZ,
    collarY: 1.41,
    bustY: 1.24,
    waistY: 1.03,
    hipY: 0.87,
    crotchY: 0.77,
    kneeY: 0.45,
    ankleY: 0.09,
    shoulderHalfWidthM: 0.165 * scale,
    waistRadiusM: 0.098 * scale,
    hipRadiusM: 0.135 * scale,
    bustRadiusM: 0.128 * scale
  };
}

function makeConfig(overrides: Partial<SimulationConfig> = {}): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'skirt',
    silhouette: 'a-line',
    measurements: BASE_MEASUREMENTS,
    poseId: 'CANONICAL_A_POSE',
    fabric: ENHANCED_PRESET_FABRICS[0],
    pieces: [],
    gravityY: -9.81,
    substeps: 4,
    meshSource: 'baseline',
    particleDistanceMm: 20,
    physicsOverride: DEFAULT_FABRIC_PHYSICS_OVERRIDE,
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION },
    physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
    wind: DEFAULT_WIND_CONFIG,
    ...overrides
  };
}

function stepRequired(kernel: ClothSimKernel, steps = 1): SimulationFrameOutput {
  let out: SimulationFrameOutput | null = null;
  for (let i = 0; i < steps; i++) {
    out = kernel.step(1, 1 / 60);
  }
  assert.ok(out, 'Expected non-null SimulationFrameOutput');
  return out;
}

function assertAllFinite(arr: Float32Array): void {
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), `Expected finite float at index ${i}, got ${arr[i]}`);
  }
}

function meanRadiusInYBand(positions: Float32Array, yMin: number, yMax: number): number {
  const n = positions.length / 3;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const y = positions[i * 3 + 1];
    if (y >= yMin && y <= yMax) {
      sum += Math.hypot(positions[i * 3], positions[i * 3 + 2]);
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

function minY(positions: Float32Array): number {
  let m = Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    if (positions[i] < m) m = positions[i];
  }
  return m;
}

test('sampleAvatarBodyProfile bilinearly interpolates height & azimuth with seamless 2pi wrap-around', () => {
  const profile = buildSyntheticSlenderProfile(1.0);

  // Seamless azimuth wrap at 0, 2*PI, and -2*PI
  const s0 = sampleAvatarBodyProfile(profile, profile.waistY, 0);
  const s2pi = sampleAvatarBodyProfile(profile, profile.waistY, Math.PI * 2);
  const sNeg = sampleAvatarBodyProfile(profile, profile.waistY, -Math.PI * 2);
  assert.ok(Math.abs(s0.radius - s2pi.radius) < 1e-6);
  assert.ok(Math.abs(s0.radius - sNeg.radius) < 1e-6);

  // Side (+X, theta=PI/2) must be wider than front (+Z, theta=0) on anatomical torso
  const frontWaist = sampleAvatarBodyProfile(profile, profile.waistY, 0);
  const sideWaist = sampleAvatarBodyProfile(profile, profile.waistY, Math.PI / 2);
  assert.ok(
    sideWaist.radius > frontWaist.radius + 0.015,
    `Expected side waist radius (${sideWaist.radius.toFixed(4)}) > front waist radius (${frontWaist.radius.toFixed(4)})`
  );

  // Surface point adds exact outward ease offset
  const pt0 = evaluateProfileSurfacePoint(profile, profile.waistY, 0, 0.0);
  const ptEase = evaluateProfileSurfacePoint(profile, profile.waistY, 0, 0.006);
  assert.ok(Math.abs((ptEase.z - pt0.z) - 0.006) < 1e-5);
});

test('transformPointByBoneAnchor preserves rest points at identity and rotates/translates accurately in 3D', () => {
  const identityAnchor: AvatarBoneAnchorTransform = {
    restPos: [0, 1.0, 0],
    restQuat: [0, 0, 0, 1],
    livePos: [0, 1.0, 0],
    liveQuat: [0, 0, 0, 1]
  };
  const out: [number, number, number] = [0, 0, 0];
  transformPointByBoneAnchor(0.12, 1.05, 0.09, identityAnchor, out);
  assert.ok(Math.abs(out[0] - 0.12) < 1e-6);
  assert.ok(Math.abs(out[1] - 1.05) < 1e-6);
  assert.ok(Math.abs(out[2] - 0.09) < 1e-6);

  // Rotate +90 deg around Y and shift (+0.05, +0.02, -0.03)
  const halfAngle = Math.PI / 4;
  const yaw90Anchor: AvatarBoneAnchorTransform = {
    restPos: [0, 1.0, 0],
    restQuat: [0, 0, 0, 1],
    livePos: [0.05, 1.02, -0.03],
    liveQuat: [0, Math.sin(halfAngle), 0, Math.cos(halfAngle)]
  };
  // Local offset (0, 0, 0.1) rotated +90 deg around Y -> (+0.1, 0, 0)
  transformPointByBoneAnchor(0, 1.0, 0.1, yaw90Anchor, out);
  assert.ok(Math.abs(out[0] - 0.15) < 1e-5, `Expected x=0.15, got ${out[0]}`);
  assert.ok(Math.abs(out[1] - 1.02) < 1e-5, `Expected y=1.02, got ${out[1]}`);
  assert.ok(Math.abs(out[2] - -0.03) < 1e-5, `Expected z=-0.03, got ${out[2]}`);

  const dirOut: [number, number, number] = [0, 0, 0];
  rotateDirectionByBoneAnchor(0, 0, 1, yaw90Anchor, dirOut);
  assert.ok(Math.abs(dirOut[0] - 1) < 1e-5);
  assert.ok(Math.abs(dirOut[2]) < 1e-5);
});

test('All 10 couture garment blocks draft snugly onto AvatarBodyProfile with millimeter tailoring and Fit Ease control', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const archetypes: GarmentArchetypeId[] = [
    'midi-skirt',
    'pencil-skirt',
    'knife-pleat',
    'atelier-dress',
    'cropped-top',
    'corset-peplum',
    'draped-tunic',
    'couture-cape',
    'wrap-gown',
    'ballgown'
  ];

  const hemHeights = new Map<GarmentArchetypeId, number>();
  const hemRadii = new Map<GarmentArchetypeId, number>();

  for (const archetype of archetypes) {
    const kernel = new ClothSimKernel();
    kernel.setAvatarBodyProfile(profile);
    const frame = kernel.initialize(
      makeConfig({
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype, fitEaseCm: 0 }
      }),
      []
    );
    assertAllFinite(frame.positions);
    assert.ok(frame.metrics.vertexCount > 200, `Expected substantial mesh for ${archetype}`);

    // Verify snug waist fit on waist-bearing blocks (no bloated +5cm floating halo!)
    if (archetype === 'pencil-skirt' || archetype === 'midi-skirt' || archetype === 'atelier-dress') {
      const waistR = meanRadiusInYBand(frame.positions, profile.waistY - 0.03, profile.waistY + 0.03);
      assert.ok(
        waistR > profile.waistRadiusM && waistR < profile.waistRadiusM + 0.025,
        `Expected snug millimeter waist tailoring for ${archetype} (waistR=${waistR.toFixed(4)} vs body=${profile.waistRadiusM.toFixed(4)})`
      );
    }

    const lowY = minY(frame.positions);
    hemHeights.set(archetype, lowY);
    hemRadii.set(archetype, meanRadiusInYBand(frame.positions, lowY, lowY + 0.08));

    // Step simulation to verify complete stability with dihedral bending + Rayleigh damping
    const stepped = stepRequired(kernel, 6);
    assertAllFinite(stepped.positions);
  }

  // Distinct silhouette checks for the 4 new blocks
  assert.ok(
    (hemHeights.get('cropped-top') ?? 0) > (hemHeights.get('atelier-dress') ?? 1) + 0.25,
    'Cropped top hem must sit well above full dress hem'
  );
  assert.ok(
    (hemRadii.get('ballgown') ?? 0) > (hemRadii.get('pencil-skirt') ?? 1) + 0.09,
    'Ballgown hem must flare far wider than tailored pencil skirt'
  );

  // Live Fit Ease slider (+4cm vs 0cm) expands radial fit cleanly
  const snugKernel = new ClothSimKernel();
  snugKernel.setAvatarBodyProfile(profile);
  const snugFrame = snugKernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'pencil-skirt', fitEaseCm: 0 }
    }),
    []
  );
  const relaxedKernel = new ClothSimKernel();
  relaxedKernel.setAvatarBodyProfile(profile);
  const relaxedFrame = relaxedKernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'pencil-skirt', fitEaseCm: 4 }
    }),
    []
  );
  const snugHipR = meanRadiusInYBand(snugFrame.positions, profile.hipY - 0.04, profile.hipY + 0.04);
  const relaxedHipR = meanRadiusInYBand(relaxedFrame.positions, profile.hipY - 0.04, profile.hipY + 0.04);
  assert.ok(
    relaxedHipR > snugHipR + 0.005,
    `Expected +4cm circumference Fit Ease to expand hip radius by ~6.4mm (${relaxedHipR.toFixed(4)} > ${snugHipR.toFixed(4)})`
  );
});

test('Exact BVH surfaceContacts push cloth outside skin plane and transfer tangential Coulomb skin friction', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'pencil-skirt' }
    }),
    []
  );

  const vertCount = init.positions.length / 3;
  // Find a free mid-skirt vertex (not pinned at waist) on the front (+Z) face
  let targetIdx = -1;
  for (let i = 0; i < vertCount; i++) {
    const y = init.positions[i * 3 + 1];
    const z = init.positions[i * 3 + 2];
    if (y > profile.hipY - 0.05 && y < profile.hipY + 0.05 && z > 0.08) {
      targetIdx = i;
      break;
    }
  }
  assert.ok(targetIdx >= 0, 'Expected to locate a free front-hip cloth vertex');

  const vx0 = init.positions[targetIdx * 3];
  const vy0 = init.positions[targetIdx * 3 + 1];
  const vz0 = init.positions[targetIdx * 3 + 2];

  // Construct a BVH surface contact plane sitting 18mm IN FRONT of the vertex (+Z normal) with +X skin motion
  const contacts = new Float32Array(vertCount * 8);
  const base = targetIdx * 8;
  contacts[base] = vx0;
  contacts[base + 1] = vy0;
  contacts[base + 2] = vz0 + 0.018; // surface penetrated 18mm outward past vertex
  contacts[base + 3] = 0; // nx
  contacts[base + 4] = 0; // ny
  contacts[base + 5] = 1; // nz (+Z outward normal)
  contacts[base + 6] = 0.012; // skin dx
  contacts[base + 7] = 0; // skin dz

  kernel.setSkeletonColliders({
    hipsDelta: [0, 0, 0],
    hipsYawRad: 0,
    capsules: [],
    surfaceContacts: contacts
  });

  const stepped = stepRequired(kernel, 2);
  assertAllFinite(stepped.positions);

  const vz1 = stepped.positions[targetIdx * 3 + 2];
  const vx1 = stepped.positions[targetIdx * 3];
  assert.ok(
    vz1 > vz0 + 0.014,
    `Expected BVH contact plane to push vertex outward along +Z (${vz1.toFixed(4)} > ${(vz0 + 0.014).toFixed(4)})`
  );
  assert.ok(
    vx1 > vx0 + 0.001,
    `Expected Coulomb skin friction to drag contacted cloth along +X skin displacement (${vx1.toFixed(4)} > ${vx0.toFixed(4)})`
  );
});

test('New 3D couture tools (Dart Pinch-Tailor, Hemline Sculpt, Smocking Relief, and Auto-Fit) sculpt cloth cleanly', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
  });

  const baseKernel = new ClothSimKernel();
  const dartKernel = new ClothSimKernel();
  const hemLiftKernel = new ClothSimKernel();
  const hemTrainKernel = new ClothSimKernel();
  const smockKernel = new ClothSimKernel();

  for (const k of [baseKernel, dartKernel, hemLiftKernel, hemTrainKernel, smockKernel]) {
    k.setAvatarBodyProfile(profile);
    k.initialize(cfg, []);
  }

  // 1. Couture Dart / Pinch-Tailor at front waist/hip
  dartKernel.applyDartStroke({
    center: [0.04, profile.waistY - 0.06, 0.11],
    radiusM: 0.14,
    depth: 0.75,
    mirrorX: true
  });

  // 2. Interactive Hemline Sculpt: Lift (+0.16m) vs Train Drop (-0.14m)
  const initPos = baseKernel.step(0, 1 / 60)?.positions ?? new Float32Array();
  const hemY = minY(initPos);
  hemLiftKernel.applyHemSculptStroke({
    center: [0, hemY + 0.03, 0.18],
    radiusM: 0.22,
    deltaY: 0.14,
    mirrorX: true
  });
  hemTrainKernel.applyHemSculptStroke({
    center: [0, hemY + 0.03, -0.18],
    radiusM: 0.22,
    deltaY: -0.14,
    mirrorX: true
  });

  // 3. Smocking / Origami Pleat Relief (honeycomb)
  smockKernel.applySmockStroke({
    center: [0, profile.hipY, 0.14],
    radiusM: 0.18,
    pattern: 'honeycomb',
    intensity: 0.9,
    mirrorX: true
  });

  const baseFrame = stepRequired(baseKernel, 18);
  const dartFrame = stepRequired(dartKernel, 18);
  const hemLiftFrame = stepRequired(hemLiftKernel, 18);
  const hemTrainFrame = stepRequired(hemTrainKernel, 18);
  const smockFrame = stepRequired(smockKernel, 18);

  for (const f of [baseFrame, dartFrame, hemLiftFrame, hemTrainFrame, smockFrame]) {
    assertAllFinite(f.positions);
  }

  const rmsDiff = (a: Float32Array, b: Float32Array): number => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      sum += d * d;
    }
    return Math.sqrt(sum / Math.max(1, a.length));
  };

  assert.ok(rmsDiff(baseFrame.positions, dartFrame.positions) > 0.001, 'Dart stroke must visibly tailor mesh');
  assert.ok(
    minY(hemTrainFrame.positions) < minY(baseFrame.positions) - 0.02,
    `Hemline train drop must extend hem lower (${minY(hemTrainFrame.positions).toFixed(4)} < ${minY(baseFrame.positions).toFixed(4)})`
  );
  assert.ok(
    rmsDiff(baseFrame.positions, hemLiftFrame.positions) > 0.004,
    'Hemline lift must visibly shorten front hem'
  );
  assert.ok(
    rmsDiff(baseFrame.positions, smockFrame.positions) > 0.001,
    'Smocking relief stroke must visibly sculpt dihedral folds'
  );

  // 4. Auto-Fit Settle runs cleanly and returns finite frame
  const autoFitFrame = baseKernel.runAutoFitSettle(10);
  assert.ok(autoFitFrame, 'Expected non-null frame from runAutoFitSettle');
  assertAllFinite(autoFitFrame.positions);
});

test('Tapered anatomical capsules (radiusB) resolve deep penetration without 5cm clamp', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(
    makeConfig({
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    }),
    []
  );

  // Pick a mid-thigh vertex on the front-left quadrant
  const vertCount = init.positions.length / 3;
  let targetIdx = -1;
  for (let i = 0; i < vertCount; i++) {
    const x = init.positions[i * 3];
    const y = init.positions[i * 3 + 1];
    const z = init.positions[i * 3 + 2];
    if (y > 0.52 && y < 0.72 && x > 0.03 && z > 0.04) {
      targetIdx = i;
      break;
    }
  }
  assert.ok(targetIdx >= 0, 'Expected a free mid-thigh dress vertex');

  const vx = init.positions[targetIdx * 3];
  const vy = init.positions[targetIdx * 3 + 1];
  const vz = init.positions[targetIdx * 3 + 2];

  // Place a tapered leg capsule whose center is 7.5cm behind the vertex but whose tapered radius is 15cm
  // (deep penetration of >7.5cm — previously missed by any 5cm clamp!)
  const capsuleA = { x: vx, y: vy + 0.12, z: vz - 0.055 };
  const capsuleB = { x: vx, y: vy - 0.12, z: vz - 0.055 };
  const rA = 0.16;
  const rB = 0.12; // midpoint radius = 0.14m -> vertex is ~8.5cm INSIDE the capsule!

  kernel.setSkeletonColliders({
    hipsDelta: [0, 0, 0],
    hipsYawRad: 0,
    capsules: [
      {
        ax: capsuleA.x,
        ay: capsuleA.y,
        az: capsuleA.z,
        bx: capsuleB.x,
        by: capsuleB.y,
        bz: capsuleB.z,
        radius: rA,
        radiusB: rB,
        kind: 'leg'
      }
    ]
  });

  const stepped = stepRequired(kernel, 2);
  assertAllFinite(stepped.positions);

  const nx = stepped.positions[targetIdx * 3];
  const ny = stepped.positions[targetIdx * 3 + 1];
  const nz = stepped.positions[targetIdx * 3 + 2];
  // Compute exact distance from tapered capsule axis at vertex height
  const abY = capsuleB.y - capsuleA.y;
  const t = Math.max(0, Math.min(1, (ny - capsuleA.y) / abY));
  const expectedR = rA + (rB - rA) * t;
  const distToAxis = Math.hypot(nx - capsuleA.x, nz - capsuleA.z);
  assert.ok(
    distToAxis >= expectedR - 0.002,
    `Expected deeply penetrated vertex pushed outside tapered capsule (dist=${distToAxis.toFixed(4)} >= r=${expectedR.toFixed(4)})`
  );
});

test('Closed-loop syncedPositions + pelvisFrameDelta prevents poke-through and strain explosion during vigorous walking', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(
    makeConfig({
      fabric: ENHANCED_PRESET_FABRICS.find(f => f.id === 'selvedge-denim') ?? ENHANCED_PRESET_FABRICS[0],
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    }),
    []
  );

  let prevPositions = new Float32Array(init.positions);
  let lastFrame = init;

  // Simulate 16 vigorous walking frames with pelvis sway, yaw, alternating leg capsules, and closed-loop sync
  for (let f = 0; f < 16; f++) {
    const phase = (f / 16) * Math.PI * 2;
    const dx = Math.sin(phase) * 0.008;
    const dy = Math.cos(phase * 2) * 0.004;
    const dz = 0;
    const yawDelta = Math.cos(phase) * 0.015;
    const strideZ = Math.sin(phase) * 0.16;

    const synced = new Float32Array(prevPositions);
    kernel.setSkeletonColliders({
      hipsDelta: [Math.sin(phase) * 0.03, Math.cos(phase * 2) * 0.015, 0],
      hipsYawRad: Math.sin(phase) * 0.12,
      pelvisFrameDelta: [dx, dy, dz],
      pelvisYawDelta: yawDelta,
      syncedPositions: synced,
      capsules: [
        { ax: -0.075, ay: 0.88, az: 0, bx: 0.075, by: 0.88, bz: 0, radius: 0.105, radiusB: 0.105, kind: 'torso' },
        { ax: -0.08, ay: 0.82, az: 0, bx: -0.09, by: 0.45, bz: strideZ, radius: 0.095, radiusB: 0.068, kind: 'leg' },
        { ax: 0.08, ay: 0.82, az: 0, bx: 0.09, by: 0.45, bz: -strideZ, radius: 0.095, radiusB: 0.068, kind: 'leg' }
      ]
    });

    lastFrame = stepRequired(kernel, 1);
    assertAllFinite(lastFrame.positions);
    prevPositions = new Float32Array(lastFrame.positions);
  }

  assert.ok(
    lastFrame.metrics.minEaseCm >= -1.0,
    `Expected healthy walking minEaseCm >= -1.0cm, got ${lastFrame.metrics.minEaseCm.toFixed(2)}cm`
  );
  assert.ok(
    lastFrame.metrics.maxStrainPct < 120,
    `Expected bounded walking strain (<120%), got ${lastFrame.metrics.maxStrainPct.toFixed(1)}%`
  );
});

test('Modular Couture Garment Builder generates real neckline, open-back cutout, mermaid skirt, high-low hem, and side slit', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(
    makeConfig({
      construction: {
        ...DEFAULT_GARMENT_CONSTRUCTION,
        archetype: 'atelier-dress',
        modularDesign: {
          enabled: true,
          neckline: 'v-neck',
          backCut: 'open-keyhole',
          waistline: 'corset-cinch',
          skirtCut: 'mermaid',
          hemline: 'high-low',
          sideSlitRatio: 0.5
        }
      }
    }),
    []
  );

  assertAllFinite(init.positions);
  assert.ok(
    init.metrics.cutTriangleCount > 0,
    `Expected open-keyhole back + 50% side slit to carve real cloth openings (got ${init.metrics.cutTriangleCount} cut triangles)`
  );

  const stepped = stepRequired(kernel, 10);
  assertAllFinite(stepped.positions);
  assert.ok(stepped.metrics.cutTriangleCount > 0);
});

test('3D Couture Cutout Punch severs oval, diamond, keyhole, and slash apertures cleanly with bilateral symmetry', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const shapes = ['oval', 'diamond', 'keyhole', 'slash'] as const;

  for (const shape of shapes) {
    const kernel = new ClothSimKernel();
    kernel.setAvatarBodyProfile(profile);
    const init = kernel.initialize(
      makeConfig({
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
      }),
      []
    );
    assert.equal(init.metrics.cutTriangleCount, 0);

    kernel.applyCutoutStroke({
      center: [0.04, profile.waistY, 0.11],
      radiusM: 0.07,
      shape,
      mirrorX: true
    });

    const stepped = stepRequired(kernel, 4);
    assertAllFinite(stepped.positions);
    assert.ok(
      stepped.metrics.cutTriangleCount > 0,
      `Expected ${shape} cutout punch to sever triangles (got ${stepped.metrics.cutTriangleCount})`
    );
  }
});

test('Swept substep knee capsule + patella sphere pushes front skirt cleanly forward without trapping behind the knee', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(
    makeConfig({
      fabric: ENHANCED_PRESET_FABRICS.find(f => f.id === 'wool-crepe') ?? ENHANCED_PRESET_FABRICS[0],
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' }
    }),
    []
  );

  // Verify outwardDirs is emitted on topology frames with unit-length XZ vectors
  assert.ok(init.outwardDirs, 'Expected outwardDirs to be emitted on topology frame');
  const vertCount = init.positions.length / 3;
  assert.equal(init.outwardDirs.length, vertCount * 2);
  for (let i = 0; i < vertCount; i++) {
    const len = Math.hypot(init.outwardDirs[i * 2], init.outwardDirs[i * 2 + 1]);
    assert.ok(Math.abs(len - 1) < 1e-3, `Expected unit outwardDir at v=${i}, got len=${len}`);
  }

  // Frame 1: Left thigh + patella sphere starting behind front skirt (z = -0.02)
  kernel.setSkeletonColliders({
    hipsDelta: [0, 0, 0],
    hipsYawRad: 0,
    capsules: [
      { ax: -0.08, ay: 0.78, az: 0.0, bx: -0.08, by: 0.48, bz: -0.02, radius: 0.088, radiusB: 0.068, kind: 'leg' },
      { ax: -0.08, ay: 0.50, az: -0.005, bx: -0.08, by: 0.50, bz: -0.005, radius: 0.068, radiusB: 0.068, kind: 'leg' }
    ]
  });
  stepRequired(kernel, 2);

  // Frame 2: Rapid 18cm forward stride sweep across the front skirt in a single frame!
  const kneeCenterZ = 0.16;
  const kneeR = 0.068;
  kernel.setSkeletonColliders({
    hipsDelta: [0, 0, 0],
    hipsYawRad: 0,
    capsules: [
      { ax: -0.08, ay: 0.78, az: 0.02, bx: -0.08, by: 0.48, bz: kneeCenterZ, radius: 0.088, radiusB: kneeR, kind: 'leg' },
      { ax: -0.08, ay: 0.50, az: kneeCenterZ + 0.014, bx: -0.08, by: 0.50, bz: kneeCenterZ + 0.014, radius: kneeR, radiusB: kneeR, kind: 'leg' }
    ]
  });

  const afterSweep = stepRequired(kernel, 2);
  assertAllFinite(afterSweep.positions);

  // Every front-left knee-zone vertex (outwardDirZ > 0.45, x near -0.08, y near 0.46..0.58)
  // must stay strictly IN FRONT of the swept patella sphere — NEVER trapped behind it!
  let checkedKneeVerts = 0;
  for (let i = 0; i < vertCount; i++) {
    const ox = init.outwardDirs[i * 2];
    const oz = init.outwardDirs[i * 2 + 1];
    const x = afterSweep.positions[i * 3];
    const y = afterSweep.positions[i * 3 + 1];
    const z = afterSweep.positions[i * 3 + 2];
    if (oz > 0.45 && Math.abs(x - -0.08) < 0.07 && y > 0.44 && y < 0.58 && Math.abs(ox) < 0.75) {
      checkedKneeVerts++;
      const dx = x - -0.08;
      const dy = y - 0.50;
      const dz = z - (kneeCenterZ + 0.014);
      const dist = Math.hypot(dx, dy, dz);
      assert.ok(
        dist >= kneeR - 0.004 && z > kneeCenterZ - 0.015,
        `Front skirt vertex ${i} poked/trapped behind striding knee (pos=[${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}], dist=${dist.toFixed(4)} < ${kneeR})`
      );
    }
  }
  assert.ok(checkedKneeVerts >= 1, 'Expected at least 1 front-left knee-zone skirt vertex');
  assert.ok(
    afterSweep.metrics.maxStrainPct < 75,
    `Expected healthy strain after rapid knee sweep (<75%), got ${afterSweep.metrics.maxStrainPct.toFixed(1)}%`
  );
});

test('CLO3D fabric profiles produce measurably distinct Silk Charmeuse, Selvedge Denim, and Ponte Roma mechanics', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const silk = ENHANCED_PRESET_FABRICS.find(f => f.id === 'silk-charmeuse')!;
  const denim = ENHANCED_PRESET_FABRICS.find(f => f.id === 'selvedge-denim')!;
  const ponte = ENHANCED_PRESET_FABRICS.find(f => f.id === 'ponte-roma')!;
  assert.ok(silk && denim && ponte, 'Expected silk-charmeuse, selvedge-denim, and ponte-roma presets');

  const runFabricTest = (fabric: typeof silk) => {
    const k = new ClothSimKernel();
    k.setAvatarBodyProfile(profile);
    const init = k.initialize(
      makeConfig({
        fabric,
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' },
        wind: { ...DEFAULT_WIND_CONFIG, enabled: true, speedMps: 4.5, azimuthDeg: 65, turbulence: 0.25 }
      }),
      []
    );
    // Apply identical interactive grab-pull on lower front skirt
    const vertCount = init.positions.length / 3;
    let grabIdx = -1;
    for (let i = 0; i < vertCount; i++) {
      if (init.positions[i * 3 + 1] < profile.hipY - 0.18 && init.positions[i * 3 + 2] > 0.1) {
        grabIdx = i;
        break;
      }
    }
    assert.ok(grabIdx >= 0);
    const gx = init.positions[grabIdx * 3];
    const gy = init.positions[grabIdx * 3 + 1];
    const gz = init.positions[grabIdx * 3 + 2];
    k.setGrabHandle({ vertexIndex: grabIdx, targetPos: [gx + 0.14, gy + 0.04, gz + 0.18], radiusM: 0.16 });
    const f1 = stepRequired(k, 14);
    k.setGrabHandle(null);
    const f2 = stepRequired(k, 10);
    assertAllFinite(f2.positions);
    return { init, duringGrab: f1, settled: f2, grabIdx };
  };

  const silkRes = runFabricTest(silk);
  const denimRes = runFabricTest(denim);
  const ponteRes = runFabricTest(ponte);

  const rmsDiff = (a: Float32Array, b: Float32Array): number => {
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i];
      s += d * d;
    }
    return Math.sqrt(s / Math.max(1, a.length));
  };

  // Silk vs Denim must drape and billow measurably differently under wind + grab
  const silkVsDenim = rmsDiff(silkRes.settled.positions, denimRes.settled.positions);
  assert.ok(
    silkVsDenim > 0.004,
    `Expected Silk Charmeuse vs Selvedge Denim to exhibit distinct drape (rms=${silkVsDenim.toFixed(5)})`
  );
  // Ponte knit vs rigid Denim must respond differently to grab tension
  const ponteVsDenim = rmsDiff(ponteRes.duringGrab.positions, denimRes.duringGrab.positions);
  assert.ok(
    ponteVsDenim > 0.002,
    `Expected Ponte Roma vs Selvedge Denim to exhibit distinct grab stretch (rms=${ponteVsDenim.toFixed(5)})`
  );
});

test('Upper-body garments (Tunic & Dress) have anatomical under-armscye dip with ZERO floating shoulder collar and low strain', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  for (const archetype of ['draped-tunic', 'atelier-dress'] as const) {
    const kernel = new ClothSimKernel();
    kernel.setAvatarBodyProfile(profile);
    const init = kernel.initialize(
      makeConfig({
        fabric: ENHANCED_PRESET_FABRICS.find(f => f.id === 'wool-crepe') ?? ENHANCED_PRESET_FABRICS[0],
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype }
      }),
      []
    );

    // Check top edge lateral vertices (under armpits, |ox| > 0.9) vs front/back centerline (|oz| > 0.9)
    assert.ok(init.outwardDirs);
    const n = init.positions.length / 3;
    let maxLateralTopY = -Infinity;
    let maxCenterTopY = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = init.positions[i * 3 + 1];
      const ox = Math.abs(init.outwardDirs[i * 2]);
      const oz = Math.abs(init.outwardDirs[i * 2 + 1]);
      if (ox > 0.92 && y > maxLateralTopY) maxLateralTopY = y;
      if (oz > 0.92 && y > maxCenterTopY) maxCenterTopY = y;
    }

    // Lateral under-arm top edge must dip cleanly BELOW the front/back neckline and BELOW shoulder balls (bustY + 0.025)
    assert.ok(
      maxLateralTopY < maxCenterTopY - 0.015,
      `Expected ${archetype} under-arm lateral edge (${maxLateralTopY.toFixed(3)}) to dip cleanly below center neckline (${maxCenterTopY.toFixed(3)})`
    );
    assert.ok(
      maxLateralTopY < profile.bustY + 0.025,
      `Expected ${archetype} lateral armscye (${maxLateralTopY.toFixed(3)}) well below shoulder sockets (bustY+0.025=${(profile.bustY + 0.025).toFixed(3)})`
    );

    const settled = kernel.runAutoFitSettle(8);
    assert.ok(settled);
    assertAllFinite(settled.positions);
    assert.ok(
      settled.metrics.maxStrainPct < 45,
      `Expected healthy settled strain (<45%) for ${archetype}, got ${settled.metrics.maxStrainPct.toFixed(1)}%`
    );
  }
});

test('Interactive 3D Garment Sculpting tools (Push/Lift Out, Smooth/Unfold, Pinch/Tuck) fix folds and displace cloth cleanly', () => {
  const profile = buildSyntheticSlenderProfile(1.0);
  const cfg = makeConfig({
    construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'midi-skirt' }
  });

  const baseKernel = new ClothSimKernel();
  const pushOutKernel = new ClothSimKernel();
  const pushInKernel = new ClothSimKernel();
  const pinchKernel = new ClothSimKernel();
  let initFrame!: SimulationFrameOutput;
  for (const k of [baseKernel, pushOutKernel, pushInKernel, pinchKernel]) {
    k.setAvatarBodyProfile(profile);
    initFrame = k.initialize(cfg, []);
  }
  // Locate a front-center mid-skirt vertex (+Z)
  const n = initFrame.positions.length / 3;
  let targetIdx = -1;
  for (let i = 0; i < n; i++) {
    const x = initFrame.positions[i * 3];
    const y = initFrame.positions[i * 3 + 1];
    const z = initFrame.positions[i * 3 + 2];
    if (Math.abs(x) < 0.03 && y > 0.62 && y < 0.78 && z > 0.1) {
      targetIdx = i;
      break;
    }
  }
  assert.ok(targetIdx >= 0, 'Expected front-center mid-skirt vertex');
  const cx = initFrame.positions[targetIdx * 3];
  const cy = initFrame.positions[targetIdx * 3 + 1];
  const cz = initFrame.positions[targetIdx * 3 + 2];

  // 1. Push / Lift Out (+Z outward normal) moves cloth measurably further out than baseline
  pushOutKernel.applyPushBrushStroke({
    center: [cx, cy, cz],
    normal: [0, 0, 1],
    radiusM: 0.12,
    strengthM: 0.032,
    mirrorX: false
  });
  pushInKernel.applyPushBrushStroke({
    center: [cx, cy, cz],
    normal: [0, 0, 1],
    radiusM: 0.12,
    strengthM: -0.032,
    mirrorX: false
  });

  const outFrame = stepRequired(pushOutKernel, 1);
  const inFrame = stepRequired(pushInKernel, 1);
  const baseFrame = stepRequired(baseKernel, 1);
  assertAllFinite(outFrame.positions);
  assertAllFinite(inFrame.positions);

  const zBase = baseFrame.positions[targetIdx * 3 + 2];
  const zOut = outFrame.positions[targetIdx * 3 + 2];
  const zIn = inFrame.positions[targetIdx * 3 + 2];
  assert.ok(
    zOut > zBase + 0.008,
    `Expected Lift Out brush to move cloth outward along +Z (${zOut.toFixed(4)} > ${(zBase + 0.008).toFixed(4)})`
  );
  assert.ok(
    zIn < zOut - 0.012,
    `Expected Push In brush to stay inward relative to Lift Out (${zIn.toFixed(4)} < ${(zOut - 0.012).toFixed(4)})`
  );

  // 2. Smooth / Unfold relaxes a sharp push peak back toward smooth surface
  const zBeforeSmooth = outFrame.positions[targetIdx * 3 + 2];
  pushOutKernel.applySmoothUnfoldStroke({
    center: [cx, cy, zBeforeSmooth],
    radiusM: 0.15,
    strength: 0.9,
    liftOutM: 0,
    mirrorX: false
  });
  const afterSmooth = stepRequired(pushOutKernel, 1);
  assertAllFinite(afterSmooth.positions);
  assert.ok(
    afterSmooth.positions[targetIdx * 3 + 2] < zBeforeSmooth - 0.002,
    `Expected Smooth/Unfold to relax sharp displacement peak (${afterSmooth.positions[targetIdx * 3 + 2].toFixed(4)} < ${zBeforeSmooth.toFixed(4)})`
  );

  // 3. Pinch / Tuck draws surrounding vertices toward stroke center
  pinchKernel.applyPinchFoldStroke({
    center: [cx, cy, cz],
    radiusM: 0.14,
    strength: 0.5,
    mirrorX: false
  });
  const afterPinch = stepRequired(pinchKernel, 1);
  assertAllFinite(afterPinch.positions);
  let maxLocalDisp = 0;
  for (let i = 0; i < afterPinch.positions.length; i += 3) {
    const disp = Math.hypot(
      afterPinch.positions[i] - baseFrame.positions[i],
      afterPinch.positions[i + 1] - baseFrame.positions[i + 1],
      afterPinch.positions[i + 2] - baseFrame.positions[i + 2]
    );
    if (disp > maxLocalDisp) maxLocalDisp = disp;
  }
  assert.ok(maxLocalDisp > 0.001, `Expected Pinch/Tuck stroke to deform local cloth >1mm (got ${(maxLocalDisp * 1000).toFixed(2)}mm)`);
});



