/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SoftTissueJiggleEngine,
  applySoftTissueBounceToMesh,
  evaluateAnatomicalSoftTissueWeights,
  installProceduralSoftTissueMorphTargets,
  type SoftTissueMorphLandmarks
} from '../runtime/soft-tissue-jiggle';
import { AvatarSurfaceBVH } from '../runtime/AvatarSurfaceBVH';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { buildTailored2DPatternDocument } from '../runtime/pattern-2d-cad-engine';
import { EXTENDED_SIMULATION_FABRICS } from '../../../engine/fabric/simulation-fabric-library';
import type { BodyMeasurements } from '../../../types';
import type { AvatarBodyProfile, SimulationConfig } from '../ports/simulation-ports';

const BASE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 168,
  neckCircumference: 36,
  acrossBack: 37,
  shoulderLength: 12.5,
  bust: 90,
  waist: 72,
  highHip: 86,
  lowHip: 98,
  waistToHip: 20,
  backWaistLength: 41,
  frontWaistLength: 42.5,
  sleeveLength: 59,
  bicepsCircumference: 29,
  wristCircumference: 16.5,
  skirtLength: 64
};

function createSyntheticBodyProfile(scaleRadius = 1.0, yShiftM = 0): AvatarBodyProfile {
  const sliceCount = 24;
  const angleCount = 24;
  const yMin = 0.4 + yShiftM;
  const yMax = 1.5 + yShiftM;
  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);

  for (let s = 0; s < sliceCount; s++) {
    const t = s / (sliceCount - 1);
    const y = 0.4 + t * 1.1;
    // Simple hourglass radius envelope in meters
    let baseR = 0.145;
    if (y < 0.85) baseR = 0.14 + (y - 0.4) * 0.04;
    else if (y < 1.04) baseR = 0.165 - ((y - 0.85) / 0.19) * 0.045;
    else if (y < 1.24) baseR = 0.12 + ((y - 1.04) / 0.2) * 0.038;
    else baseR = 0.158 - ((y - 1.24) / 0.26) * 0.03;

    for (let a = 0; a < angleCount; a++) {
      const theta = (a / angleCount) * Math.PI * 2;
      const ellipse = 1.0 + 0.12 * Math.cos(2 * theta);
      radii[s * angleCount + a] = baseR * ellipse * scaleRadius;
    }
  }

  return {
    avatarKey: `synthetic-${scaleRadius.toFixed(2)}-${yShiftM.toFixed(2)}`,
    sliceCount,
    angleCount,
    yMin,
    yMax,
    radii,
    centerX,
    centerZ,
    collarY: 1.41 + yShiftM,
    bustY: 1.24 + yShiftM,
    waistY: 1.04 + yShiftM,
    hipY: 0.86 + yShiftM,
    crotchY: 0.78 + yShiftM,
    kneeY: 0.48 + yShiftM,
    ankleY: 0.09,
    shoulderHalfWidthM: 0.185 * scaleRadius,
    waistRadiusM: 0.12 * scaleRadius,
    hipRadiusM: 0.165 * scaleRadius,
    bustRadiusM: 0.158 * scaleRadius
  };
}

function createSyntheticRiggedTorso(): {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  hipsBone: THREE.Bone;
  chestBone: THREE.Bone;
  landmarks: SoftTissueMorphLandmarks;
} {
  // Build a smooth anatomical cylinder spanning Y=[0.55..1.45] with skinning + static measurement morph
  const geo = new THREE.CylinderGeometry(0.15, 0.16, 0.9, 18, 22, false);
  geo.translate(0, 1.0, 0);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nVerts = pos.count;
  const skinIndices = new Uint16Array(nVerts * 4);
  const skinWeights = new Float32Array(nVerts * 4);

  // Add a static measurement morph (`weight_max`) that expands X/Z radially by 2.5cm
  const staticMorphArr = new Float32Array(nVerts * 3);
  const staticNormArr = new Float32Array(nVerts * 3);

  for (let i = 0; i < nVerts; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const upperW = Math.max(0, Math.min(1, (y - 0.92) / 0.35));
    const lowerW = 1 - upperW;
    skinIndices[i * 4] = 0;
    skinIndices[i * 4 + 1] = 1;
    skinWeights[i * 4] = lowerW;
    skinWeights[i * 4 + 1] = upperW;

    const r = Math.hypot(x, z) || 1;
    staticMorphArr[i * 3] = (x / r) * 0.025;
    staticMorphArr[i * 3 + 1] = 0;
    staticMorphArr[i * 3 + 2] = (z / r) * 0.025;
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.morphTargetsRelative = true;
  geo.morphAttributes.position = [new THREE.BufferAttribute(staticMorphArr, 3)];
  geo.morphAttributes.normal = [new THREE.BufferAttribute(staticNormArr, 3)];

  const hipsBone = new THREE.Bone();
  hipsBone.name = 'Hips';
  hipsBone.position.set(0, 0.9, 0);
  const chestBone = new THREE.Bone();
  chestBone.name = 'Spine2';
  chestBone.position.set(0, 0.32, 0);
  hipsBone.add(chestBone);

  const skeleton = new THREE.Skeleton([hipsBone, chestBone]);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.name = 'base';
  mesh.morphTargetDictionary = { weight_max: 0 };
  mesh.morphTargetInfluences = [0];
  mesh.add(hipsBone);
  mesh.bind(skeleton);

  const root = new THREE.Group();
  root.add(mesh);

  const landmarks: SoftTissueMorphLandmarks = {
    minY: 0.55,
    maxY: 1.45,
    minZ: -0.16,
    maxZ: 0.16,
    hipsY: 0.92,
    waistY: 1.04,
    hipJointY: 0.84,
    kneeY: 0.55,
    bustY: 1.24,
    collarY: 1.42,
    centerX: 0,
    centerZ: 0,
    frontSign: 1
  };

  installProceduralSoftTissueMorphTargets(mesh, landmarks);
  root.updateMatrixWorld(true);
  return { root, mesh, hipsBone, chestBone, landmarks };
}

test('SoftTissueJiggleEngine oscillates bust, hips, and lower hips realistically and decays cleanly', () => {
  const engine = new SoftTissueJiggleEngine();
  const idQuat: readonly [number, number, number, number] = [0, 0, 0, 1];

  // Zero-intensity produces zero displacement even under strong motion
  let maxZeroMm = 0;
  for (let i = 0; i < 30; i++) {
    const t = i / 60;
    const out = engine.step({
      dtSec: 1 / 60,
      chestPos: [0.02 * Math.sin(t * 14), 1.24 + 0.03 * Math.sin(t * 18), 0],
      chestQuat: idQuat,
      hipsPos: [0.03 * Math.sin(t * 14), 0.92 + 0.035 * Math.sin(t * 18), 0],
      hipsQuat: idQuat,
      stridePhaseImpulse: 8 * Math.sin(t * 18),
      bounceIntensity: 0
    });
    maxZeroMm = Math.max(maxZeroMm, out.bustMagnitudeMm, out.hipsMagnitudeMm, out.lowerHipsMagnitudeMm);
  }
  assert.equal(maxZeroMm, 0, 'bounceIntensity=0 must keep all three soft-tissue zones completely still');

  // Dynamic gait excitation drives independent non-zero bounce on bust, hips, and lower hips
  engine.reset();
  let peakBust = 0;
  let peakHips = 0;
  let peakLowerHips = 0;
  for (let i = 0; i < 90; i++) {
    const t = i / 60;
    const swayX = 0.028 * Math.sin(t * 7.5);
    const bounceY = 0.026 * Math.abs(Math.sin(t * 7.5));
    const stride = i % 20 === 0 ? -9.5 : 0;
    const out = engine.step({
      dtSec: 1 / 60,
      chestPos: [swayX * 0.6, 1.24 + bounceY, 0],
      chestQuat: idQuat,
      hipsPos: [swayX, 0.92 + bounceY, 0],
      hipsQuat: idQuat,
      stridePhaseImpulse: stride,
      bounceIntensity: 1.0,
      bustFullness: 1.15,
      hipsFullness: 1.15,
      lowerHipsFullness: 1.2
    });
    peakBust = Math.max(peakBust, out.bustMagnitudeMm);
    peakHips = Math.max(peakHips, out.hipsMagnitudeMm);
    peakLowerHips = Math.max(peakLowerHips, out.lowerHipsMagnitudeMm);
  }

  assert.ok(peakBust >= 3.0, `Expected visible bust bounce >= 3mm during gait, got ${peakBust.toFixed(2)}mm`);
  assert.ok(peakHips >= 2.0, `Expected visible hips bounce >= 2mm during gait, got ${peakHips.toFixed(2)}mm`);
  assert.ok(
    peakLowerHips >= 3.0,
    `Expected visible lower-hips bounce >= 3mm during gait, got ${peakLowerHips.toFixed(2)}mm`
  );

  // Impulse test: produces immediate overshoot then smoothly damps to rest (< 0.4mm after 1.8s)
  engine.reset();
  engine.injectImpulse('bust', 0.4, -6.0, 2.2);
  engine.injectImpulse('hips', 2.4, -4.5, 0.8);
  engine.injectImpulse('lowerHips', 2.8, -5.5, -2.5);

  let impPeakBust = 0;
  let impPeakHips = 0;
  let impPeakLow = 0;
  let settled = engine.getLastOutput();
  for (let i = 0; i < 120; i++) {
    settled = engine.step({
      dtSec: 1 / 60,
      chestPos: [0, 1.24, 0],
      chestQuat: idQuat,
      hipsPos: [0, 0.92, 0],
      hipsQuat: idQuat,
      bounceIntensity: 1.0
    });
    impPeakBust = Math.max(impPeakBust, settled.bustMagnitudeMm);
    impPeakHips = Math.max(impPeakHips, settled.hipsMagnitudeMm);
    impPeakLow = Math.max(impPeakLow, settled.lowerHipsMagnitudeMm);
  }
  assert.ok(impPeakBust > 4.0 && impPeakHips > 2.5 && impPeakLow > 4.0, 'Impulse should excite all 3 zones');
  assert.ok(
    settled.bustMagnitudeMm < 0.5 && settled.hipsMagnitudeMm < 0.5 && settled.lowerHipsMagnitudeMm < 0.5,
    `Bounce should damp smoothly to rest after 2s, got bust=${settled.bustMagnitudeMm.toFixed(2)}, hips=${settled.hipsMagnitudeMm.toFixed(2)}, low=${settled.lowerHipsMagnitudeMm.toFixed(2)}`
  );
});

test('Anatomical soft-tissue weights isolate bust, hips, and lower hips without bleeding to waist/collar', () => {
  const lm: SoftTissueMorphLandmarks = {
    minY: 0,
    maxY: 1.66,
    minZ: -0.1,
    maxZ: 0.25,
    hipsY: 0.94,
    waistY: 1.06,
    hipJointY: 0.86,
    kneeY: 0.46,
    bustY: 1.24,
    collarY: 1.42,
    centerX: 0,
    centerZ: 0.05,
    frontSign: 1
  };
  const bustPt = evaluateAnatomicalSoftTissueWeights(0.085, 1.23, 0.19, lm);
  const hipSidePt = evaluateAnatomicalSoftTissueWeights(0.165, 0.94, 0.05, lm);
  const glutePt = evaluateAnatomicalSoftTissueWeights(0.08, 0.86, -0.07, lm);
  const collarPt = evaluateAnatomicalSoftTissueWeights(0.02, 1.41, 0.08, lm);

  assert.ok(bustPt.bust > 0.55 && bustPt.hips < 0.05 && bustPt.lowerHips < 0.05, 'Bust point isolated');
  assert.ok(hipSidePt.hips > 0.45 && hipSidePt.bust < 0.05, 'Lateral hip point isolated');
  assert.ok(glutePt.lowerHips > 0.5 && glutePt.bust < 0.05, 'Lower hip / glute point isolated');
  assert.ok(
    collarPt.bust < 0.05 && collarPt.hips < 0.05 && collarPt.lowerHips < 0.05,
    'Collar area must stay completely unaffected'
  );
});

test('AvatarSurfaceBVH maintains 1:1 vertex parity (<0.5mm) with SkinnedMesh across measurement morphs, bone scaling, and live soft-tissue bounce', () => {
  const { root, mesh, hipsBone, chestBone } = createSyntheticRiggedTorso();
  const bvh = new AvatarSurfaceBVH(root);

  const checkParity = (label: string) => {
    root.updateMatrixWorld(true);
    mesh.skeleton.update();
    bvh.updateAnimatedSurface();

    const debugGeo = bvh.getCollisionGeometry();
    const bvhPos = debugGeo.getAttribute('position') as THREE.BufferAttribute;
    const srcPos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    assert.equal(bvhPos.count, srcPos.count, `${label}: vertex count mismatch`);

    const vVisual = new THREE.Vector3();
    let maxErrM = 0;
    for (let i = 0; i < srcPos.count; i++) {
      mesh.getVertexPosition(i, vVisual);
      vVisual.applyMatrix4(mesh.matrixWorld);
      const dx = vVisual.x - bvhPos.getX(i);
      const dy = vVisual.y - bvhPos.getY(i);
      const dz = vVisual.z - bvhPos.getZ(i);
      const err = Math.hypot(dx, dy, dz);
      if (err > maxErrM) maxErrM = err;
    }
    assert.ok(
      maxErrM < 0.0005,
      `${label}: AvatarSurfaceBVH drifted ${(maxErrM * 1000).toFixed(3)}mm from visual SkinnedMesh (limit 0.5mm)`
    );
  };

  // 1. Baseline rest pose
  checkParity('baseline');

  // 2. Apply XL static measurement morph + per-bone measurement scaling AFTER BVH construction!
  mesh.morphTargetInfluences![mesh.morphTargetDictionary!['weight_max']] = 0.85;
  hipsBone.scale.set(1.18, 1.05, 1.16);
  chestBone.scale.set(1.12, 1.04, 1.14);
  hipsBone.rotation.y = 0.22;
  bvh.invalidateMorphCache();
  checkParity('morphed-XL-plus-bone-scale');

  // 3. Apply live dynamic bounce morphs WITHOUT invalidating static cache (fast per-frame sparse path)
  const engine = new SoftTissueJiggleEngine();
  engine.injectImpulse('bust', 1.2, -6.5, 2.5);
  engine.injectImpulse('hips', 3.0, -5.0, 1.0);
  engine.injectImpulse('lowerHips', 3.2, -5.8, -3.0);
  let bounce = engine.getLastOutput();
  for (let i = 0; i < 6; i++) {
    bounce = engine.step({
      dtSec: 1 / 60,
      chestPos: [0, 1.24, 0],
      chestQuat: [0, 0, 0, 1],
      hipsPos: [0, 0.92, 0],
      hipsQuat: [0, 0, 0, 1],
      bounceIntensity: 1.15
    });
  }
  assert.ok(
    bounce.bustMagnitudeMm > 1 && bounce.hipsMagnitudeMm > 1 && bounce.lowerHipsMagnitudeMm > 1,
    'Bounce impulse should produce measurable morph weights'
  );
  applySoftTissueBounceToMesh(mesh, bounce);
  checkParity('morphed-XL-plus-live-soft-tissue-bounce');

  bvh.dispose();
});

test('Updating avatar collider measurements in-place stretches fixed 2D pattern without silently re-drafting it', () => {
  const fabric =
    EXTENDED_SIMULATION_FABRICS.find(f => f.id === 'wool-gabardine') ?? EXTENDED_SIMULATION_FABRICS[0];
  const patternDoc = buildTailored2DPatternDocument('midi-skirt', BASE_MEASUREMENTS, {
    archetype: 'midi-skirt',
    hemDeltaCm: 0,
    flareScale: 1.0,
    pleatDepth: 1.0,
    internalPressureKpa: 0,
    selfCollision: true
  });

  const kernel = new ClothSimKernel();
  const config: SimulationConfig = {
    revisionId: 1,
    garmentCategory: 'skirt',
    silhouette: 'midi',
    measurements: BASE_MEASUREMENTS,
    poseId: 'CANONICAL_A_POSE',
    fabric,
    pieces: [],
    gravityY: -9.81,
    substeps: 6,
    meshSource: 'baseline',
    particleDistanceMm: 20,
    construction: {
      archetype: 'midi-skirt',
      hemDeltaCm: 0,
      flareScale: 1.0,
      pleatDepth: 1.0,
      internalPressureKpa: 0,
      selfCollision: true
    },
    pattern2DDocument: patternDoc
  };

  const baseProfile = createSyntheticBodyProfile(1.0);
  kernel.initialize(config, []);
  const draftedBase = kernel.setAvatarBodyProfile(baseProfile);
  assert.ok(draftedBase, 'Initial garment should build on baseline profile');
  const initialVertCount = draftedBase.metrics.vertexCount;

  let baseFrame = draftedBase;
  for (let i = 0; i < 20; i++) {
    baseFrame = kernel.step(1, 1 / 60) ?? baseFrame;
  }
  const basePressure = baseFrame.metrics.avgPressureKpa;
  const baseStrain = baseFrame.metrics.maxStrainPct;

  const maxYOf = (pos: Float32Array): number => {
    let m = -Infinity;
    for (let i = 1; i < pos.length; i += 3) if (pos[i] > m) m = pos[i];
    return m;
  };
  const baseMaxY = maxYOf(baseFrame.positions);

  // Now expand avatar body by +16% girth AND +4cm taller waist WITHOUT re-drafting the 2D fashion pattern!
  const xlProfile = createSyntheticBodyProfile(1.16, 0.04);
  const xlMeasurements: BodyMeasurements = {
    ...BASE_MEASUREMENTS,
    height: (BASE_MEASUREMENTS.height ?? 168) + 6,
    waist: BASE_MEASUREMENTS.waist + 12,
    highHip: BASE_MEASUREMENTS.highHip + 12,
    lowHip: BASE_MEASUREMENTS.lowHip + 14
  };
  kernel.updateAvatarColliderProfile(xlProfile, xlMeasurements);

  let xlFrame = baseFrame;
  for (let i = 0; i < 24; i++) {
    xlFrame = kernel.step(1, 1 / 60) ?? xlFrame;
  }
  const xlMaxY = maxYOf(xlFrame.positions);

  assert.equal(
    xlFrame.metrics.vertexCount,
    initialVertCount,
    'updateAvatarColliderProfile must preserve the exact 2D pattern mesh without silently re-drafting'
  );
  assert.ok(
    xlMaxY >= xlProfile.waistY - 0.005 && xlMaxY > baseMaxY + 0.015,
    `Waistband must track the taller XL waist landmark (${xlProfile.waistY.toFixed(3)}m) without dropping below the abdomen (baseMaxY=${baseMaxY.toFixed(3)}, xlMaxY=${xlMaxY.toFixed(3)})`
  );
  assert.ok(
    Number.isFinite(xlFrame.metrics.maxStrainPct) && Number.isFinite(xlFrame.metrics.avgPressureKpa),
    'Settled fit metrics must stay finite after body expansion'
  );
  assert.ok(
    xlFrame.metrics.maxStrainPct > baseStrain || xlFrame.metrics.avgPressureKpa > basePressure,
    `Expected fixed Size M pattern to show higher strain/pressure on XL collider (base strain=${baseStrain.toFixed(2)}%, pressure=${basePressure.toFixed(2)}kPa; XL strain=${xlFrame.metrics.maxStrainPct.toFixed(2)}%, pressure=${xlFrame.metrics.avgPressureKpa.toFixed(2)}kPa)`
  );
});

test('5-zone soft-tissue bounce includes lower-power legs & arms and installs smooth high-poly normal deltas', () => {
  const { mesh } = createSyntheticRiggedTorso();
  const dict = mesh.morphTargetDictionary ?? {};
  const normalMorphs = mesh.geometry.morphAttributes.normal ?? [];

  // Verify legs & arms procedural morphs exist and carry non-zero smooth normal deltas
  assert.ok(dict['dyn_hips_y'] !== undefined, 'Expected hips bounce morph');
  assert.ok(dict['dyn_lower_hips_y'] !== undefined, 'Expected lower hips bounce morph');
  assert.ok(dict['dyn_legs_y'] !== undefined, 'Expected legs bounce morph');
  assert.ok(dict['dyn_arms_y'] !== undefined, 'Expected arms bounce morph');
  assert.ok(normalMorphs.length === (mesh.geometry.morphAttributes.position?.length ?? 0));

  const bustMorphIdx = dict['dyn_breast_down'] ?? dict['dyn_breast_y'];
  assert.ok(bustMorphIdx !== undefined, 'Expected bust bounce morph');
  {
    const nAttr = normalMorphs[bustMorphIdx];
    let normEnergy = 0;
    for (let i = 0; i < nAttr.count; i++) {
      normEnergy += Math.hypot(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
    }
    assert.ok(normEnergy > 0.05, `Expected non-zero smooth normal morph delta on bust morph, got ${normEnergy}`);
  }

  // Verify legs & arms oscillate under impulse with lower amplitude than bust/hips/lowerHips
  const engine = new SoftTissueJiggleEngine();
  engine.injectImpulse('bust', 0.4, -6.0, 2.2);
  engine.injectImpulse('hips', 2.4, -4.5, 0.8);
  engine.injectImpulse('lowerHips', 2.8, -5.5, -2.5);
  engine.injectImpulse('legs', 1.2, -3.2, -0.8);
  engine.injectImpulse('arms', 1.0, -2.8, -0.6);

  let peakBust = 0;
  let peakLegs = 0;
  let peakArms = 0;
  for (let i = 0; i < 60; i++) {
    const out = engine.step({
      dtSec: 1 / 60,
      chestPos: [0, 1.24, 0],
      chestQuat: [0, 0, 0, 1],
      hipsPos: [0, 0.92, 0],
      hipsQuat: [0, 0, 0, 1],
      bounceIntensity: 1.0
    });
    peakBust = Math.max(peakBust, out.bustMagnitudeMm);
    peakLegs = Math.max(peakLegs, out.legsMagnitudeMm);
    peakArms = Math.max(peakArms, out.armsMagnitudeMm);
  }
  assert.ok(peakLegs > 0.5 && peakArms > 0.35, `Expected measurable legs (${peakLegs.toFixed(2)}mm) and arms (${peakArms.toFixed(2)}mm) bounce`);
  assert.ok(
    peakLegs < peakBust && peakArms < peakLegs,
    `Expected legs (${peakLegs.toFixed(2)}mm) and arms (${peakArms.toFixed(2)}mm) to have gentler lower-power amplitude than bust (${peakBust.toFixed(2)}mm)`
  );
});

test('Fabrics produce dramatically distinct drape physics and real Coulomb friction contrast', () => {
  const chiffon =
    EXTENDED_SIMULATION_FABRICS.find(f => f.id === 'silk-chiffon') ?? EXTENDED_SIMULATION_FABRICS[0];
  const leather =
    EXTENDED_SIMULATION_FABRICS.find(f => f.id === 'lambskin-leather') ?? EXTENDED_SIMULATION_FABRICS[0];

  const patternDoc = buildTailored2DPatternDocument('midi-skirt', BASE_MEASUREMENTS, {
    archetype: 'midi-skirt',
    hemDeltaCm: 0,
    flareScale: 1.2,
    pleatDepth: 1.0,
    internalPressureKpa: 0,
    selfCollision: false
  });
  const profile = createSyntheticBodyProfile(1.0);

  const runFabric = (fabric: typeof chiffon, friction: number, thicknessMm: number) => {
    const kernel = new ClothSimKernel();
    kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'skirt',
        silhouette: 'midi',
        measurements: BASE_MEASUREMENTS,
        poseId: 'CANONICAL_A_POSE',
        fabric,
        pieces: [],
        gravityY: -9.81,
        substeps: 6,
        meshSource: 'baseline',
        particleDistanceMm: 20,
        construction: {
          archetype: 'midi-skirt',
          hemDeltaCm: 0,
          flareScale: 1.2,
          pleatDepth: 1.0,
          internalPressureKpa: 0,
          selfCollision: false
        },
        pattern2DDocument: patternDoc,
        physicsOverride: {
          weightScale: 1.0,
          warpStretch: 1.0,
          weftStretch: 1.0,
          bendingStiffness: 1.0,
          shearStiffness: 1.0,
          damping: 1.0,
          friction,
          seamTension: 1.0,
          thicknessMm,
          collisionThicknessMm: 3.0,
          colorwayHex: null,
          printFinish: 'solid',
          topstitchHex: '#FFFFFF'
        }
      },
      []
    );
    let frame = kernel.setAvatarBodyProfile(profile)!;
    // Apply a steady breeze + gravity so soft sheer fabric billows far more than thick stiff leather
    kernel.setWind({ enabled: true, speedMps: 4.5, azimuthDeg: 90, turbulence: 0.15 });
    for (let i = 0; i < 36; i++) {
      frame = kernel.step(1, 1 / 60) ?? frame;
    }
    return frame;
  };

  const fChiffon = runFabric(chiffon, 0.3, 0.18);
  const fLeather = runFabric(leather, 0.7, 6.5);

  let rmsDiff = 0;
  const n = Math.min(fChiffon.positions.length, fLeather.positions.length) / 3;
  for (let i = 0; i < n; i++) {
    const dx = fChiffon.positions[i * 3] - fLeather.positions[i * 3];
    const dy = fChiffon.positions[i * 3 + 1] - fLeather.positions[i * 3 + 1];
    const dz = fChiffon.positions[i * 3 + 2] - fLeather.positions[i * 3 + 2];
    rmsDiff += dx * dx + dy * dy + dz * dz;
  }
  rmsDiff = Math.sqrt(rmsDiff / Math.max(1, n));
  assert.ok(
    rmsDiff > 0.015,
    `Expected Silk Chiffon (0.18mm) and thick Leather (6.5mm) to drape radically differently (RMS=${(rmsDiff * 1000).toFixed(1)}mm)`
  );

  // Verify Coulomb skin friction: 0% vs 200% produces measurable slip difference
  const fSlip = runFabric(chiffon, 0.0, 0.2);
  const fGrip = runFabric(chiffon, 2.0, 0.2);
  let fricDiff = 0;
  for (let i = 0; i < n; i++) {
    const dx = fSlip.positions[i * 3] - fGrip.positions[i * 3];
    const dy = fSlip.positions[i * 3 + 1] - fGrip.positions[i * 3 + 1];
    const dz = fSlip.positions[i * 3 + 2] - fGrip.positions[i * 3 + 2];
    fricDiff += dx * dx + dy * dy + dz * dz;
  }
  fricDiff = Math.sqrt(fricDiff / Math.max(1, n));
  assert.ok(
    fricDiff > 0.002,
    `Expected 0% vs 200% skin friction to produce distinct sliding vs grip (RMS=${(fricDiff * 1000).toFixed(2)}mm)`
  );
});

test('Bare avatar (0 garments / empty Pattern2DDocument) builds 0 vertices and steps cleanly', () => {
  const kernel = new ClothSimKernel();
  const emptyDoc = {
    version: 1,
    archetypeId: 'crew-tshirt' as const,
    pieces: [],
    sewingLines: [],
    features: [],
    internalLines: []
  };
  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'fitted',
      measurements: BASE_MEASUREMENTS,
      poseId: 'CANONICAL_A_POSE',
      fabric: EXTENDED_SIMULATION_FABRICS[0],
      pieces: [],
      gravityY: -9.81,
      substeps: 4,
      meshSource: 'baseline',
      particleDistanceMm: 16,
      pattern2DDocument: emptyDoc
    },
    []
  );
  assert.equal(initFrame.positions.length, 0);
  assert.equal(initFrame.metrics.vertexCount, 0);
  assert.equal(initFrame.metrics.triangleCount, 0);

  const stepped = kernel.step(1, 1 / 60);
  assert.ok(stepped);
  assert.equal(stepped.positions.length, 0);
  assert.equal(stepped.metrics.triangleCount, 0);
});

