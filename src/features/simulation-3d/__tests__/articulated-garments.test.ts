import test from 'node:test';
import assert from 'node:assert/strict';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  GARMENT_REGION,
  canRegionCollideWithCapsule,
  isArticulatedArchetype
} from '../worker/garment-topology-builder';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  type AvatarBodyProfile,
  type GarmentArchetypeId,
  type SimulationConfig,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';

function buildSyntheticAvatarProfile(): AvatarBodyProfile {
  const sliceCount = 24;
  const angleCount = 36;
  const yMin = 0.08;
  const yMax = 1.46;
  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);
  for (let s = 0; s < sliceCount; s++) {
    const t = s / (sliceCount - 1);
    const y = yMin + (yMax - yMin) * t;
    const baseR = y > 1.05 ? 0.138 : y > 0.85 ? 0.148 : 0.115;
    for (let a = 0; a < angleCount; a++) {
      radii[s * angleCount + a] = baseR;
    }
  }
  return {
    avatarKey: 'test-avatar',
    yMin,
    yMax,
    sliceCount,
    angleCount,
    radii,
    centerX,
    centerZ,
    collarY: 1.42,
    bustY: 1.24,
    waistY: 1.04,
    hipY: 0.86,
    crotchY: 0.77,
    kneeY: 0.49,
    ankleY: 0.09,
    shoulderHalfWidthM: 0.175,
    bustRadiusM: 0.142,
    waistRadiusM: 0.118,
    hipRadiusM: 0.152,
    limbSegments: {
      leftThigh: { a: [0.095, 0.87, 0], b: [0.092, 0.49, 0.008], radiusA: 0.078, radiusB: 0.062 },
      leftShin: { a: [0.092, 0.49, 0.008], b: [0.088, 0.09, -0.005], radiusA: 0.06, radiusB: 0.042 },
      rightThigh: { a: [-0.095, 0.87, 0], b: [-0.092, 0.49, 0.008], radiusA: 0.078, radiusB: 0.062 },
      rightShin: { a: [-0.092, 0.49, 0.008], b: [-0.088, 0.09, -0.005], radiusA: 0.06, radiusB: 0.042 },
      leftArm: { a: [0.175, 1.38, 0], b: [0.245, 1.12, -0.01], radiusA: 0.046, radiusB: 0.039 },
      leftForeArm: { a: [0.245, 1.12, -0.01], b: [0.285, 0.86, 0.03], radiusA: 0.038, radiusB: 0.028 },
      rightArm: { a: [-0.175, 1.38, 0], b: [-0.245, 1.12, -0.01], radiusA: 0.046, radiusB: 0.039 },
      rightForeArm: { a: [-0.245, 1.12, -0.01], b: [-0.285, 0.86, 0.03], radiusA: 0.038, radiusB: 0.028 }
    }
  };
}

function makeConfig(archetype: GarmentArchetypeId): SimulationConfig {
  return {
    revisionId: 1,
    garmentCategory: 'dress',
    silhouette: 'tailored',
    poseId: 'TAILORED_STAND',
    fabric: ENHANCED_PRESET_FABRICS[0],
    measurements: {
      unit: 'cm',
      bust: 90,
      waist: 70,
      highHip: 86,
      lowHip: 96,
      waistToHip: 21,
      skirtLength: 64
    },
    meshSource: 'baseline',
    pieces: [],
    gravityY: -9.81,
    substeps: 6,
    construction: {
      ...DEFAULT_GARMENT_CONSTRUCTION,
      archetype
    },
    physicsOverride: {
      ...DEFAULT_FABRIC_PHYSICS_OVERRIDE
    }
  };
}

function makeWalkSkeletonFrame(phaseRad: number): SkeletonColliderFrame {
  const swing = Math.sin(phaseRad) * 0.28;
  const halfSwing = swing * 0.5;
  const sinH = Math.sin(halfSwing);
  const cosH = Math.cos(halfSwing);
  const sinNeg = Math.sin(-halfSwing);
  const cosNeg = Math.cos(-halfSwing);
  const idQ: readonly [number, number, number, number] = [0, 0, 0, 1];
  const bounceY = Math.abs(Math.sin(phaseRad)) * 0.018;

  return {
    hipsDelta: [0, bounceY, 0],
    hipsYawRad: Math.sin(phaseRad) * 0.06,
    pelvisCenter: [0, 0.9 + bounceY, 0],
    chestCenter: [0, 1.24 + bounceY, 0],
    waistAnchor: {
      restPos: [0, 0.9, 0],
      restQuat: idQ,
      livePos: [0, 0.9 + bounceY, 0],
      liveQuat: idQ
    },
    bustAnchor: {
      restPos: [0, 1.24, 0],
      restQuat: idQ,
      livePos: [0, 1.24 + bounceY, 0],
      liveQuat: idQ
    },
    leftThighAnchor: {
      restPos: [0.095, 0.87, 0],
      restQuat: idQ,
      livePos: [0.095, 0.87 + bounceY, 0],
      liveQuat: [sinH, 0, 0, cosH]
    },
    leftShinAnchor: {
      restPos: [0.092, 0.49, 0.008],
      restQuat: idQ,
      livePos: [0.092, 0.49 + bounceY, 0.008 + Math.sin(phaseRad) * 0.11],
      liveQuat: [sinH * 0.6, 0, 0, cosH]
    },
    rightThighAnchor: {
      restPos: [-0.095, 0.87, 0],
      restQuat: idQ,
      livePos: [-0.095, 0.87 + bounceY, 0],
      liveQuat: [sinNeg, 0, 0, cosNeg]
    },
    rightShinAnchor: {
      restPos: [-0.092, 0.49, 0.008],
      restQuat: idQ,
      livePos: [-0.092, 0.49 + bounceY, 0.008 - Math.sin(phaseRad) * 0.11],
      liveQuat: [sinNeg * 0.6, 0, 0, cosNeg]
    },
    leftArmAnchor: {
      restPos: [0.175, 1.38, 0],
      restQuat: idQ,
      livePos: [0.175, 1.38 + bounceY, 0],
      liveQuat: [sinNeg * 0.5, 0, 0, cosNeg]
    },
    leftForeArmAnchor: {
      restPos: [0.245, 1.12, -0.01],
      restQuat: idQ,
      livePos: [0.245, 1.12 + bounceY, -0.01 - Math.sin(phaseRad) * 0.05],
      liveQuat: [sinNeg * 0.5, 0, 0, cosNeg]
    },
    rightArmAnchor: {
      restPos: [-0.175, 1.38, 0],
      restQuat: idQ,
      livePos: [-0.175, 1.38 + bounceY, 0],
      liveQuat: [sinH * 0.5, 0, 0, cosH]
    },
    rightForeArmAnchor: {
      restPos: [-0.245, 1.12, -0.01],
      restQuat: idQ,
      livePos: [-0.245, 1.12 + bounceY, -0.01 + Math.sin(phaseRad) * 0.05],
      liveQuat: [sinH * 0.5, 0, 0, cosH]
    },
    capsules: [
      { ax: 0.095, ay: 0.87, az: 0, bx: 0.092, by: 0.49, bz: Math.sin(phaseRad) * 0.11, radius: 0.078, radiusB: 0.062, kind: 'leg', side: 'left' },
      { ax: -0.095, ay: 0.87, az: 0, bx: -0.092, by: 0.49, bz: -Math.sin(phaseRad) * 0.11, radius: 0.078, radiusB: 0.062, kind: 'leg', side: 'right' },
      { ax: 0.175, ay: 1.38, az: 0, bx: 0.245, by: 1.12, bz: -Math.sin(phaseRad) * 0.05, radius: 0.046, radiusB: 0.039, kind: 'arm', side: 'left' },
      { ax: -0.175, ay: 1.38, az: 0, bx: -0.245, by: 1.12, bz: Math.sin(phaseRad) * 0.05, radius: 0.046, radiusB: 0.039, kind: 'arm', side: 'right' }
    ]
  };
}

test('All 5 articulated garments build valid multi-part meshes with distinct legs/sleeves and zero NaN', () => {
  const profile = buildSyntheticAvatarProfile();
  const archetypes = [
    'tailored-pants',
    'joggers',
    'crew-tshirt',
    'sweatshirt',
    'tailored-suit'
  ] as const;

  for (const arch of archetypes) {
    assert.equal(isArticulatedArchetype(arch), true);
    const kernel = new ClothSimKernel();
    kernel.setAvatarBodyProfile(profile);
    const frame = kernel.initialize(makeConfig(arch), []);
    assert.ok(frame.positions.length > 300, `Expected non-trivial mesh for ${arch}`);
    assert.ok(frame.indices && frame.indices.length > 300, `Expected triangles for ${arch}`);
    for (let i = 0; i < frame.positions.length; i++) {
      assert.ok(Number.isFinite(frame.positions[i]), `Non-finite vertex in ${arch}`);
    }

    // Verify pants/joggers/suit cover both left (+X) and right (-X) legs below hipY
    if (arch === 'tailored-pants' || arch === 'joggers' || arch === 'tailored-suit') {
      let leftLegVerts = 0;
      let rightLegVerts = 0;
      for (let i = 0; i < frame.positions.length; i += 3) {
        if (frame.positions[i + 1] < 0.65) {
          if (frame.positions[i] > 0.015) leftLegVerts++;
          if (frame.positions[i] < -0.015) rightLegVerts++;
        }
      }
      assert.ok(leftLegVerts > 40, `Expected left leg tube vertices in ${arch}`);
      assert.ok(rightLegVerts > 40, `Expected right leg tube vertices in ${arch}`);
    }

    // Verify tee/sweatshirt/suit include lateral sleeves extending past torso shoulders
    if (arch === 'crew-tshirt' || arch === 'sweatshirt' || arch === 'tailored-suit') {
      let leftSleeveVerts = 0;
      let rightSleeveVerts = 0;
      for (let i = 0; i < frame.positions.length; i += 3) {
        if (frame.positions[i + 1] > 0.82 && frame.positions[i + 1] < 1.44) {
          if (frame.positions[i] > 0.2) leftSleeveVerts++;
          if (frame.positions[i] < -0.2) rightSleeveVerts++;
        }
      }
      assert.ok(leftSleeveVerts > 20, `Expected left sleeve vertices in ${arch}`);
      assert.ok(rightSleeveVerts > 20, `Expected right sleeve vertices in ${arch}`);
    }
  }
});

test('Anatomical side-masked collision strictly isolates opposing legs, sleeves, and torso', () => {
  // Left leg tube collides ONLY with left leg (side=1) and torso (kind=0), NEVER right leg (side=2) or arms (kind=2)
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.LEFT_LEG, 1, 1), true);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.LEFT_LEG, 1, 2), false);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.LEFT_LEG, 2, 1), false);

  // Right sleeve collides ONLY with right arm (kind=2, side=2), NEVER left arm, torso, or legs
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.RIGHT_ARM, 2, 2), true);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.RIGHT_ARM, 2, 1), false);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.RIGHT_ARM, 0, 0), false);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.RIGHT_ARM, 1, 2), false);

  // Torso collides with torso & legs, NEVER arms
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.TORSO, 0, 0), true);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.TORSO, 2, 1), false);
  assert.equal(canRegionCollideWithCapsule(GARMENT_REGION.TORSO, 2, 2), false);
});

test('Touching cloth vertices stay thin (~2.5mm) and stick to moving 3D avatar skin without sliding down', () => {
  const profile = buildSyntheticAvatarProfile();
  const kernel = new ClothSimKernel();
  kernel.setAvatarBodyProfile(profile);
  const init = kernel.initialize(makeConfig('crew-tshirt'), []);
  const nVerts = init.positions.length / 3;

  // Pick a free front-chest vertex
  let targetIdx = -1;
  for (let i = 0; i < nVerts; i++) {
    const y = init.positions[i * 3 + 1];
    const z = init.positions[i * 3 + 2];
    if (y > 1.12 && y < 1.24 && z > 0.1) {
      targetIdx = i;
      break;
    }
  }
  assert.ok(targetIdx >= 0, 'Expected a free front-chest vertex');

  const x0 = init.positions[targetIdx * 3];
  const y0 = init.positions[targetIdx * 3 + 1];
  const z0 = init.positions[targetIdx * 3 + 2];

  // Build stride-9 surface contacts across all front-chest vertices touching skin with 3D motion (+X, +Y, 0)
  const contacts = new Float32Array(nVerts * 9);
  for (let i = 0; i < nVerts; i++) {
    const z = init.positions[i * 3 + 2];
    if (z > 0.05) {
      const o = i * 9;
      contacts[o] = init.positions[i * 3];
      contacts[o + 1] = init.positions[i * 3 + 1];
      contacts[o + 2] = z; // touching right at skin plane
      contacts[o + 3] = 0;
      contacts[o + 4] = 0;
      contacts[o + 5] = 1; // +Z outward normal
      contacts[o + 6] = 0.008; // +8mm X skin motion
      contacts[o + 7] = 0.006; // +6mm Y upward skin motion
      contacts[o + 8] = 0;
    }
  }

  kernel.setSkeletonColliders({
    hipsDelta: [0, 0, 0],
    hipsYawRad: 0,
    capsules: [],
    surfaceContacts: contacts
  });

  const stepped = kernel.step(1, 1 / 60);
  assert.ok(stepped, 'Expected valid stepped frame');
  const x1 = stepped.positions[targetIdx * 3];
  const y1 = stepped.positions[targetIdx * 3 + 1];
  const z1 = stepped.positions[targetIdx * 3 + 2];

  // Thin clearance: should sit ~2.5mm off skin, NOT bloated 10mm+ away!
  const normalGapMm = (z1 - z0) * 1000;
  assert.ok(
    normalGapMm >= 1.5 && normalGapMm <= 5.5,
    `Expected thin skin offset (~2.5mm), got ${normalGapMm.toFixed(2)}mm`
  );
  // Sticking in X & Y: should follow upward & lateral skin motion rather than dropping under gravity!
  assert.ok(x1 > x0 + 0.004, `Expected touching vertex to stick laterally to skin (+X): ${x1} vs ${x0}`);
  assert.ok(y1 > y0 + 0.002, `Expected touching vertex to stick vertically to moving skin (+Y): ${y1} vs ${y0}`);
});

test('Articulated garments stay finite and stable across 25 animated walk frames', () => {
  const profile = buildSyntheticAvatarProfile();
  for (const arch of ['tailored-pants', 'sweatshirt', 'tailored-suit'] as const) {
    const kernel = new ClothSimKernel();
    kernel.setAvatarBodyProfile(profile);
    kernel.initialize(makeConfig(arch), []);
    let lastFrame = null;
    for (let step = 0; step < 25; step++) {
      kernel.setSkeletonColliders(makeWalkSkeletonFrame(step * 0.22));
      lastFrame = kernel.step(1, 1 / 60);
      assert.ok(lastFrame, `Expected valid frame at step ${step} for ${arch}`);
    }
    assert.ok(lastFrame);
    for (let i = 0; i < lastFrame.positions.length; i++) {
      assert.ok(Number.isFinite(lastFrame.positions[i]), `Non-finite position after walk in ${arch}`);
    }
    assert.ok(lastFrame.metrics.maxStrainPct < 200, `Excessive strain in ${arch}: ${lastFrame.metrics.maxStrainPct}`);
  }
});
