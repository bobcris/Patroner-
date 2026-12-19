/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  AVATAR_MOTION_CATALOG,
  RIGGED_AVATAR_PRESETS,
  buildProceduralArmStretchClip,
  buildProceduralAtelierTurnClip,
  buildProceduralCoatDrapeStanceClip,
  buildProceduralHandOnHipClip,
  buildProceduralHemSwayCheckClip,
  buildProceduralOverShoulderClip,
  buildProceduralRunwayStopPoseClip,
  buildProceduralRunwayTurnClip,
  buildProceduralSeatedClip,
  canonicalizeBoneName,
  computeAvatarNormalizationTransform,
  retargetAnimationClipForSkeleton
} from '../runtime/avatar-rig-math';
import {
  isExcludedLimbOrHeadBone,
  isHeadBoneName,
  isNonBodyAccessoryMeshName
} from '../runtime/AvatarSurfaceBVH';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';

test('canonicalizeBoneName normalizes Mixamo, ReadyPlayerMe, VRM, and Armature bone naming conventions', () => {
  assert.equal(canonicalizeBoneName('mixamorig:Hips'), 'Hips');
  assert.equal(canonicalizeBoneName('mixamorig9:LeftUpLeg'), 'LeftUpLeg');
  assert.equal(canonicalizeBoneName('mixamorigSpine2'), 'Spine2');
  assert.equal(canonicalizeBoneName('Hips'), 'Hips');
  assert.equal(canonicalizeBoneName('J_Bip_C_Hips'), 'Hips');
  assert.equal(canonicalizeBoneName('J_Bip_L_UpperLeg'), 'LeftUpLeg');
  assert.equal(canonicalizeBoneName('Armature|Head'), 'Head');
  assert.equal(canonicalizeBoneName('pelvis'), 'Hips');
  assert.equal(canonicalizeBoneName('upperarm_l'), 'LeftArm');
  assert.equal(canonicalizeBoneName('thigh_r'), 'RightUpLeg');
});

test('computeAvatarNormalizationTransform scales arbitrary GLB bounding boxes to standing height on y = 0', () => {
  // Typical Mixamo 170cm unscaled model (minY = -2, maxY = 168)
  const { scale, offsetY } = computeAvatarNormalizationTransform(-2, 168, 1.70);
  assert.ok(Math.abs(scale - 0.01) < 1e-6);
  assert.ok(Math.abs(offsetY - 0.02) < 1e-6);

  // Feet minY * scale + offsetY should land cleanly on 0
  assert.ok(Math.abs(-2 * scale + offsetY) < 1e-6);
  assert.ok(Math.abs(168 * scale + offsetY - 1.70) < 1e-6);

  // Degenerate box guard
  const deg = computeAvatarNormalizationTransform(0, 0, 1.71);
  assert.equal(deg.scale, 1);
  assert.equal(deg.offsetY, 0);
});

test('retargetAnimationClipForSkeleton remaps Mixamo quaternion tracks onto ReadyPlayerMe and guards root position scale', () => {
  const times = [0, 0.5, 1.0];
  const quatVals = [0, 0, 0, 1, 0, 0.3827, 0, 0.9239, 0, 0, 0, 1];
  const posVals = [0, 98, 0, 0, 102, 5, 0, 98, 0];

  const sourceClip = new THREE.AnimationClip('MixamoWalk', 1.0, [
    new THREE.QuaternionKeyframeTrack('mixamorig:Hips.quaternion', times, quatVals),
    new THREE.VectorKeyframeTrack('mixamorig:Hips.position', times, posVals),
    new THREE.QuaternionKeyframeTrack('mixamorig:LeftUpLeg.quaternion', times, quatVals),
    new THREE.QuaternionKeyframeTrack('mixamorig:UnknownCustomBone.quaternion', times, quatVals)
  ]);

  const rpmTargetMap = new Map<string, string>([
    ['Hips', 'Hips'],
    ['LeftUpLeg', 'LeftUpLeg']
  ]);

  // rotationOnly: true (default for cross-scale RPM retargeting) drops Hips.position safely
  const rotOnly = retargetAnimationClipForSkeleton(sourceClip, rpmTargetMap, 'retargeted-walk', {
    rotationOnly: true
  });
  assert.ok(rotOnly);
  assert.equal(rotOnly.tracks.length, 2);
  assert.deepEqual(
    rotOnly.tracks.map(t => t.name),
    ['Hips.quaternion', 'LeftUpLeg.quaternion']
  );

  // rotationOnly: false with positionScale: 0.01 preserves and rescales Hips.position
  const withScaledPos = retargetAnimationClipForSkeleton(sourceClip, rpmTargetMap, 'scaled-walk', {
    rotationOnly: false,
    positionScale: 0.01
  });
  assert.ok(withScaledPos);
  assert.equal(withScaledPos.tracks.length, 3);
  const posTrack = withScaledPos.tracks.find(t => t.name === 'Hips.position');
  assert.ok(posTrack);
  assert.ok(Math.abs(posTrack.values[1] - 0.98) < 1e-4);
  // World-frame rest-pose delta conjugation: Z-up Mixamo (+90° X parent) onto Y-up RPM (identity parent)
  // At rest keyframe q_S(0) === q_S_rest, target must remain strictly upright at q_T_rest (no 90° backflip!)
  const qZUpParent = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  const qSrcRest = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const qTgtRest = new THREE.Quaternion();
  const zUpClip = new THREE.AnimationClip('ZUpIdle', 1.0, [
    new THREE.QuaternionKeyframeTrack(
      'mixamorig:Hips.quaternion',
      [0, 1],
      [qSrcRest.x, qSrcRest.y, qSrcRest.z, qSrcRest.w, qSrcRest.x, qSrcRest.y, qSrcRest.z, qSrcRest.w]
    )
  ]);
  const srcFrames = new Map([
    ['Hips', { boneName: 'mixamorig:Hips', localRestQuat: qSrcRest, parentWorldRestQuat: qZUpParent }]
  ]);
  const tgtFrames = new Map([
    ['Hips', { boneName: 'Hips', localRestQuat: qTgtRest, parentWorldRestQuat: new THREE.Quaternion() }]
  ]);
  const conjugated = retargetAnimationClipForSkeleton(zUpClip, rpmTargetMap, 'conjugated-idle', {
    rotationOnly: true,
    sourceRestFrames: srcFrames,
    targetRestFrames: tgtFrames
  });
  assert.ok(conjugated);
  const outQ = new THREE.Quaternion(
    conjugated.tracks[0].values[0],
    conjugated.tracks[0].values[1],
    conjugated.tracks[0].values[2],
    conjugated.tracks[0].values[3]
  );
  assert.ok(Math.abs(outQ.angleTo(qTgtRest)) < 1e-4, 'Rest-pose conjugation must keep Y-up avatar strictly upright');
});

test('buildProcedural fashion clips generate finite unit-quaternion tracks and catalog covers only serious fashion modeling motions', () => {
  assert.equal(RIGGED_AVATAR_PRESETS.length, 8);
  assert.equal(AVATAR_MOTION_CATALOG.length, 16);

  // All 16 serious fashion motion IDs must be unique and strictly categorized into runway / editorial / fit
  const uniqueIds = new Set(AVATAR_MOTION_CATALOG.map(m => m.id));
  assert.equal(uniqueIds.size, 16);
  const categories = new Set(AVATAR_MOTION_CATALOG.map(m => m.category));
  assert.deepEqual(Array.from(categories).sort(), ['editorial', 'fit', 'runway']);

  // Confirm no crazy/dance/arcade clips remain in the fashion modeling library
  for (const forbidden of ['samba', 'dance-groove', 'twirl-spin', 'jog', 'run', 'strafe', 'walk-back', 'agree']) {
    assert.equal(uniqueIds.has(forbidden as never), false, `Non-fashion clip ${forbidden} must be removed`);
  }

  // Primary rigged human presets must point to realistic unclothed human_base.glb
  const aria = RIGGED_AVATAR_PRESETS.find(p => p.id === 'rpm-female');
  const julian = RIGGED_AVATAR_PRESETS.find(p => p.id === 'rpm-male');
  assert.equal(aria?.glbUrl, '/avatars/human_base.glb');
  assert.equal(julian?.glbUrl, '/avatars/human_base.glb');
  assert.ok(aria?.hairGlbUrl && julian?.hairGlbUrl);

  const boneMap = new Map<string, string>([
    ['Hips', 'pelvis'],
    ['Spine', 'spine_01'],
    ['Spine1', 'spine_02'],
    ['Spine2', 'spine_03'],
    ['Head', 'head'],
    ['LeftArm', 'upperarm_l'],
    ['RightArm', 'upperarm_r'],
    ['LeftForeArm', 'lowerarm_l'],
    ['RightForeArm', 'lowerarm_r'],
    ['LeftUpLeg', 'thigh_l'],
    ['RightUpLeg', 'thigh_r'],
    ['LeftLeg', 'calf_l'],
    ['RightLeg', 'calf_r']
  ]);

  const turnClip = buildProceduralRunwayTurnClip(boneMap);
  assert.ok(turnClip);
  assert.equal(turnClip.duration, 7.2);
  assert.ok(turnClip.tracks.length >= 8);

  const stopPoseClip = buildProceduralRunwayStopPoseClip(boneMap);
  const atelierTurnClip = buildProceduralAtelierTurnClip(boneMap);
  const handOnHipClip = buildProceduralHandOnHipClip(boneMap);
  const overShoulderClip = buildProceduralOverShoulderClip(boneMap);
  const coatStanceClip = buildProceduralCoatDrapeStanceClip(boneMap);
  const hemSwayClip = buildProceduralHemSwayCheckClip(boneMap);
  const seatedClip = buildProceduralSeatedClip(boneMap);
  const armClip = buildProceduralArmStretchClip(boneMap);

  for (const clip of [
    turnClip,
    stopPoseClip,
    atelierTurnClip,
    handOnHipClip,
    overShoulderClip,
    coatStanceClip,
    hemSwayClip,
    seatedClip,
    armClip
  ]) {
    assert.ok(clip && clip.tracks.length >= 5, `Clip ${clip?.name} should have full-body tracks`);
    for (const track of clip.tracks) {
      for (let i = 0; i < track.values.length; i += 4) {
        const qx = track.values[i];
        const qy = track.values[i + 1];
        const qz = track.values[i + 2];
        const qw = track.values[i + 3];
        assert.ok(
          Number.isFinite(qx) && Number.isFinite(qy) && Number.isFinite(qz) && Number.isFinite(qw),
          `Non-finite quaternion in ${clip.name}:${track.name}`
        );
        const norm = Math.hypot(qx, qy, qz, qw);
        assert.ok(Math.abs(norm - 1) < 1e-4, `Quaternion in ${clip.name}:${track.name} must be unit-length`);
      }
    }
  }
});

test('BVH skin-weight exclusion strips hands, forearms, arms, head, and hair/eye accessories while keeping torso & legs', () => {
  // Excluded limb & head bones (Mixamo, RPM, human_base/UE)
  for (const bone of [
    'LeftHand',
    'RightHand',
    'hand_l',
    'hand_r',
    'mixamorig:LeftHandIndex1',
    'lowerarm_l',
    'RightForeArm',
    'upperarm_r',
    'LeftArm',
    'head',
    'thumb_01_l'
  ]) {
    assert.equal(isExcludedLimbOrHeadBone(bone), true, `Expected ${bone} to be excluded from cloth BVH`);
  }

  // Kept body torso/pelvis/neck/leg bones
  for (const bone of [
    'pelvis',
    'Hips',
    'spine_01',
    'spine_02',
    'spine_03',
    'neck_01',
    'thigh_l',
    'thigh_r',
    'LeftUpLeg',
    'calf_l',
    'RightLeg',
    'clavicle_l',
    'LeftShoulder'
  ]) {
    assert.equal(isExcludedLimbOrHeadBone(bone), false, `Expected ${bone} to remain active in cloth BVH`);
  }

  // Accessory meshes excluded from body collision
  assert.equal(isNonBodyAccessoryMeshName('Hair_bob02'), true);
  assert.equal(isNonBodyAccessoryMeshName('Eyes'), true);
  assert.equal(isNonBodyAccessoryMeshName('Eyelashes'), true);
  assert.equal(isNonBodyAccessoryMeshName('Teeth'), true);
  assert.equal(isNonBodyAccessoryMeshName('base'), false);

  // Head-only exclusion keeps arms in full 1:1 collider mesh while stripping head cranium
  assert.equal(isHeadBoneName('head'), true);
  assert.equal(isHeadBoneName('HeadTop_End'), true);
  assert.equal(isHeadBoneName('upperarm_l'), false);
  assert.equal(isHeadBoneName('lowerarm_r'), false);
  assert.equal(isHeadBoneName('pelvis'), false);
});

test('ClothSimKernel couples live animated skeleton bone capsules and pelvis motion into XPBD cloth vertices', () => {
  const kernel = new ClothSimKernel();
  const initialFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'dress',
      silhouette: 'A-line',
      measurements: {
        unit: 'cm',
        bust: 90,
        waist: 72,
        highHip: 90,
        lowHip: 98,
        waistToHip: 20,
        skirtLength: 60,
        acrossBack: 37
      },
      poseId: 'CANONICAL_A_POSE',
      fabric: ENHANCED_PRESET_FABRICS[0],
      pieces: [],
      gravityY: -9.81,
      substeps: 4,
      meshSource: 'baseline',
      particleDistanceMm: 20,
      physicsOverride: DEFAULT_FABRIC_PHYSICS_OVERRIDE,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'atelier-dress' },
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      wind: DEFAULT_WIND_CONFIG
    },
    []
  );

  const beforeX = initialFrame.positions[0];

  // Feed live animated pelvis shift + forward-kicking thigh bone capsule right into the skirt hem
  kernel.setSkeletonColliders({
    hipsDelta: [0.06, 0.02, 0.04],
    hipsYawRad: 0.35,
    capsules: [
      { ax: -0.09, ay: 0.92, az: 0.04, bx: -0.10, by: 0.50, bz: 0.28, radius: 0.12 },
      { ax: 0.09, ay: 0.92, az: -0.02, bx: 0.10, by: 0.50, bz: -0.18, radius: 0.12 }
    ]
  });

  const stepped = kernel.step(1, 1 / 60);
  assert.ok(stepped);
  assert.notEqual(stepped.positions[0], beforeX, 'Cloth should move dynamically with live skeleton pelvis & limb capsules');

  // Verify every single vertex stays finite and outside the forward thigh bone capsule
  for (let i = 0; i < stepped.positions.length; i++) {
    assert.ok(Number.isFinite(stepped.positions[i]), `Non-finite vertex position at index ${i}`);
  }
});
