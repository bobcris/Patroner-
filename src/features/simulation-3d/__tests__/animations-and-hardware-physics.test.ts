/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  AVATAR_MOTION_CATALOG,
  buildRestPoseClip,
  buildProceduralNaturalStanceClip,
  buildProceduralEditorialPoseClip,
  buildProceduralHipShiftClip,
  buildProceduralShowcaseStanceClip,
  buildProceduralRunwayTurnClip,
  buildProceduralRunwayStopPoseClip,
  buildProceduralAtelierTurnClip,
  buildProceduralHandOnHipClip,
  buildProceduralOverShoulderClip,
  buildProceduralCoatDrapeStanceClip,
  buildProceduralHemSwayCheckClip,
  buildProceduralSeatedClip,
  buildProceduralArmStretchClip,
  type BoneRestFrame
} from '../runtime/avatar-rig-math';
import {
  CordonStrandSim,
  ZipperPullPendulumSim,
  computeHardwareWindVector,
  resolveTwinCordonSeparation
} from '../runtime/cordon-hardware-physics';
import {
  buildTailored2DPatternDocument,
  GARMENT_FEATURE_SPECS
} from '../runtime/pattern-2d-cad-engine';
import { DEFAULT_GARMENT_CONSTRUCTION } from '../ports/simulation-ports';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import type { BodyMeasurements } from '../../../types';

const SAMPLE_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 176,
  neckCircumference: 36,
  acrossBack: 38,
  bust: 88,
  waist: 66,
  highHip: 86,
  lowHip: 94,
  backWaistLength: 41,
  waistToHip: 20,
  sleeveLength: 60,
  bicepsCircumference: 28,
  skirtLength: 68
};

const CANONICAL_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot'
];

function makeTestRestFrames(): Map<string, BoneRestFrame> {
  const frames = new Map<string, BoneRestFrame>();
  for (const name of CANONICAL_BONES) {
    frames.set(name, {
      boneName: name,
      localRestQuat: new THREE.Quaternion(),
      parentWorldRestQuat: new THREE.Quaternion()
    });
  }
  return frames;
}

function measureClipMotionDegrees(clip: THREE.AnimationClip): {
  maxTrackAngleDeg: number;
  movingTrackCount: number;
  maxHipPositionDeltaM: number;
} {
  let maxTrackAngleDeg = 0;
  let movingTrackCount = 0;
  let maxHipPositionDeltaM = 0;
  const q0 = new THREE.Quaternion();
  const qi = new THREE.Quaternion();

  for (const track of clip.tracks) {
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      const vals = track.values;
      const count = Math.floor(vals.length / 4);
      if (count < 2) continue;
      q0.set(vals[0], vals[1], vals[2], vals[3]);
      let trackMax = 0;
      for (let i = 0; i < count; i++) {
        qi.set(vals[i * 4], vals[i * 4 + 1], vals[i * 4 + 2], vals[i * 4 + 3]);
        const len = qi.length();
        assert.ok(
          Number.isFinite(len) && Math.abs(len - 1) < 1e-3,
          `Track ${track.name} keyframe ${i} must be a finite unit quaternion (len=${len})`
        );
        const angleDeg = THREE.MathUtils.radToDeg(q0.angleTo(qi));
        if (angleDeg > trackMax) trackMax = angleDeg;
      }
      if (trackMax > 2.5) movingTrackCount += 1;
      if (trackMax > maxTrackAngleDeg) maxTrackAngleDeg = trackMax;
    } else if (track instanceof THREE.VectorKeyframeTrack) {
      const vals = track.values;
      const count = Math.floor(vals.length / 3);
      if (count < 2) continue;
      const x0 = vals[0];
      const y0 = vals[1];
      const z0 = vals[2];
      for (let i = 1; i < count; i++) {
        const d = Math.hypot(vals[i * 3] - x0, vals[i * 3 + 1] - y0, vals[i * 3 + 2] - z0);
        assert.ok(Number.isFinite(d), `Position track ${track.name} must stay finite`);
        if (d > maxHipPositionDeltaM) maxHipPositionDeltaM = d;
      }
    }
  }

  return { maxTrackAngleDeg, movingTrackCount, maxHipPositionDeltaM };
}

test('All 16 fashion modeling library clips exist and every procedural pose animates continuously (zero static poses)', () => {
  assert.equal(AVATAR_MOTION_CATALOG.length, 16);
  const restFrames = makeTestRestFrames();
  const boneMap = new Map<string, string>(CANONICAL_BONES.map(name => [name, `mixamorig${name}`]));

  const proceduralBuilders: Array<[string, () => THREE.AnimationClip | null]> = [
    ['t-pose', () => buildRestPoseClip(restFrames)],
    ['idle', () => buildProceduralNaturalStanceClip(boneMap, restFrames)],
    ['editorial-pose', () => buildProceduralEditorialPoseClip(boneMap, restFrames)],
    ['hip-shift', () => buildProceduralHipShiftClip(boneMap, restFrames)],
    ['showcase-stance', () => buildProceduralShowcaseStanceClip(boneMap, restFrames)],
    ['runway-turn', () => buildProceduralRunwayTurnClip(boneMap, restFrames)],
    ['runway-stop-pose', () => buildProceduralRunwayStopPoseClip(boneMap, restFrames)],
    ['atelier-turn', () => buildProceduralAtelierTurnClip(boneMap, restFrames)],
    ['hand-on-hip', () => buildProceduralHandOnHipClip(boneMap, restFrames)],
    ['over-shoulder', () => buildProceduralOverShoulderClip(boneMap, restFrames)],
    ['coat-drape-stance', () => buildProceduralCoatDrapeStanceClip(boneMap, restFrames)],
    ['hem-sway-check', () => buildProceduralHemSwayCheckClip(boneMap, restFrames)],
    ['seated', () => buildProceduralSeatedClip(boneMap, restFrames)],
    ['arm-stretch', () => buildProceduralArmStretchClip(boneMap, restFrames)]
  ];

  for (const [id, build] of proceduralBuilders) {
    const clip = build();
    assert.ok(clip, `${id} clip must build non-null AnimationClip`);
    assert.ok(clip.duration >= 4.0, `${id} clip should loop smoothly over >= 4s (got ${clip.duration})`);
    const stats = measureClipMotionDegrees(clip);
    assert.ok(
      stats.maxTrackAngleDeg >= 12,
      `${id} clip must not be static: expected max bone angle delta >= 12°, got ${stats.maxTrackAngleDeg.toFixed(1)}°`
    );
    assert.ok(
      stats.movingTrackCount >= 4,
      `${id} clip must articulate multiple joints (>= 4 moving tracks, got ${stats.movingTrackCount})`
    );
  }
});

test('CordonStrandSim preserves exact segment lengths, swings under wind/motion, and stays outside garment clearance plane', () => {
  const cord = new CordonStrandSim(0.17, 8, 0.009);
  cord.resetToAnchor(0, 1.35, 0.12, 0, 0, 1);

  // Settle under gravity
  for (let i = 0; i < 60; i++) {
    cord.step({
      anchorX: 0,
      anchorY: 1.35,
      anchorZ: 0.12,
      normalX: 0,
      normalY: 0,
      normalZ: 1,
      windX: 0,
      windY: 0,
      windZ: 0,
      dtSec: 1 / 60
    });
  }

  // Check inextensible segment lengths & outward clearance plane
  for (let i = 0; i < cord.nodeCount - 1; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    const segLen = Math.hypot(
      cord.positions[b] - cord.positions[a],
      cord.positions[b + 1] - cord.positions[a + 1],
      cord.positions[b + 2] - cord.positions[a + 2]
    );
    assert.ok(
      Math.abs(segLen - cord.segmentLengthM) < 0.002,
      `Segment ${i} should stay inextensible (got ${segLen.toFixed(4)} vs ${cord.segmentLengthM.toFixed(4)})`
    );
  }

  const tipIdx = (cord.nodeCount - 1) * 3;
  const restTipX = cord.positions[tipIdx];
  const restTipY = cord.positions[tipIdx + 1];
  assert.ok(restTipY < 1.35 - 0.15, `Aglet tip should hang downward under gravity (y=${restTipY})`);

  // Apply strong crosswind + backward wind attempting to blow cord into torso -> clearance plane must keep it outside
  const wind = computeHardwareWindVector(
    {
      enabled: true,
      mode: 'gusting',
      speedMps: 6.5,
      azimuthDeg: 90,
      elevationDeg: 0,
      turbulence: 0.25,
      gustFrequencyHz: 0.8,
      gustStrength: 0.5
    },
    0.4
  );
  assert.ok(wind.x > 4.0, 'Crosswind azimuth 90° should produce strong +X velocity');

  for (let i = 0; i < 45; i++) {
    cord.step({
      anchorX: Math.sin(i * 0.12) * 0.04,
      anchorY: 1.35,
      anchorZ: 0.12,
      normalX: 0,
      normalY: 0,
      normalZ: 1,
      windX: wind.x,
      windY: wind.y,
      windZ: -5.0, // Wind pushing backward into garment surface
      dtSec: 1 / 60
    });
  }

  const blownTipX = cord.positions[tipIdx];
  assert.ok(
    Math.abs(blownTipX - restTipX) > 0.018,
    `Cordon should visibly deflect under crosswind & avatar sway (deltaX=${(blownTipX - restTipX).toFixed(4)})`
  );
  for (let i = 1; i < cord.nodeCount; i++) {
    const z = cord.positions[i * 3 + 2];
    assert.ok(
      z >= 0.12 + 0.0085,
      `Cordon node ${i} must never clip behind outward garment clearance plane (z=${z.toFixed(4)})`
    );
  }

  // Twin cordon separation prevents left/right overlapping
  const left = new CordonStrandSim(0.16, 8, 0.009);
  const right = new CordonStrandSim(0.16, 8, 0.009);
  left.resetToAnchor(-0.001, 1.35, 0.12, 0, 0, 1);
  right.resetToAnchor(0.001, 1.35, 0.12, 0, 0, 1);
  resolveTwinCordonSeparation(left, right, 0.009);
  const sep = Math.hypot(
    right.positions[tipIdx] - left.positions[tipIdx],
    right.positions[tipIdx + 1] - left.positions[tipIdx + 1],
    right.positions[tipIdx + 2] - left.positions[tipIdx + 2]
  );
  assert.ok(sep >= 0.0088, `Twin cordons must separate cleanly (sep=${sep.toFixed(4)})`);

  // Cloth contour pushout: a protruding bust vertex at z=0.165 below collar z=0.12 pushes hanging cord cleanly outside
  const bustClothPos = new Float32Array([0.0, 1.26, 0.165]);
  const bustClothNorm = new Float32Array([0.0, 0.0, 1.0]);
  cord.resetToAnchor(0, 1.35, 0.12, 0, 0, 1);
  cord.projectOutsideClothSurface(bustClothPos, bustClothNorm, 0, 1, 0.011);
  const midNodeZ = cord.positions[4 * 3 + 2];
  assert.ok(
    midNodeZ >= 0.165,
    `Cordon hanging past protruding bust must drape cleanly in front of cloth (midNodeZ=${midNodeZ.toFixed(4)})`
  );
});

test('ZipperPullPendulumSim responds to avatar motion & wind while clamping outward from cloth', () => {
  const pull = new ZipperPullPendulumSim();
  // Simulate brisk walking stride oscillation with outward gust + backward wind clamp check
  let maxRoll = 0;
  let maxPitch = 0;
  for (let i = 0; i < 80; i++) {
    const t = i / 60;
    const out = pull.step({
      anchorX: Math.sin(t * 7.5) * 0.035,
      anchorY: 0.92 + Math.abs(Math.sin(t * 7.5)) * 0.02,
      anchorZ: 0.12 + Math.cos(t * 5.2) * 0.03,
      normalX: 0,
      normalY: 0,
      normalZ: 1,
      windX: 2.2,
      windY: 0,
      windZ: i < 40 ? 2.5 : -3.5,
      dtSec: 1 / 60
    });
    assert.ok(out.pitchRad >= 0.08, `Zipper pull must never clip backward into cloth (pitch=${out.pitchRad})`);
    if (Math.abs(out.rollRad) > maxRoll) maxRoll = Math.abs(out.rollRad);
    if (out.pitchRad > maxPitch) maxPitch = out.pitchRad;
  }
  assert.ok(maxRoll > 0.035, `Zipper pull should swing laterally during stride (maxRoll=${maxRoll.toFixed(3)})`);
  assert.ok(maxPitch > 0.16, `Zipper pull should lift slightly during outward acceleration/breeze (maxPitch=${maxPitch.toFixed(3)})`);
});

test('Tailored hardware (buttons, zippers, cordons) compiles and simulates stably on boxers, sweatshirt, joggers, tailored-pants, and selvedge-jeans', () => {
  assert.ok(GARMENT_FEATURE_SPECS.drawstring, 'drawstring spec must exist in GARMENT_FEATURE_SPECS');

  const cases: Array<{
    garment: 'boxer-briefs' | 'sweatshirt' | 'joggers' | 'tailored-pants' | 'selvedge-jeans';
    fabricId: string;
    expectedKinds: string[];
  }> = [
    { garment: 'boxer-briefs', fabricId: 'cotton-jersey', expectedKinds: ['button-row'] },
    { garment: 'sweatshirt', fabricId: 'french-terry', expectedKinds: ['drawstring'] },
    { garment: 'joggers', fabricId: 'french-terry', expectedKinds: ['drawstring'] },
    { garment: 'tailored-pants', fabricId: 'wool-gabardine', expectedKinds: ['button-row', 'zipper', 'belt-loop'] },
    { garment: 'selvedge-jeans', fabricId: 'stretch-denim', expectedKinds: ['button-row', 'zipper', 'snap-rivet', 'belt-loop'] }
  ];

  for (const c of cases) {
    const doc = buildTailored2DPatternDocument(c.garment, SAMPLE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const mesh = compilePattern2DDocumentTo3DMesh(doc, null, SAMPLE_MEASUREMENTS, 22, false);

    const compiledKinds = new Set((mesh.featureAnchors ?? []).map(a => a.kind));
    for (const kind of c.expectedKinds) {
      assert.ok(
        compiledKinds.has(kind as never),
        `${c.garment} should compile 3D feature anchors for '${kind}', got [${Array.from(compiledKinds).join(', ')}]`
      );
    }

    // Verify cloth physics kernel steps cleanly with zero NaN/explosion
    const fabric = getSimulationFabricById(c.fabricId)!;
    assert.ok(fabric, `Fabric '${c.fabricId}' must exist`);
    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'bodice',
        silhouette: c.garment,
        measurements: SAMPLE_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 22,
        pattern2DDocument: doc
      },
      []
    );
    for (let step = 0; step < 30; step++) {
      const next = kernel.step(1, 1 / 60);
      if (next) frame = next;
    }
    const pos = frame.positions;
    let maxY = -Infinity;
    for (let i = 0; i < pos.length; i++) {
      assert.ok(Number.isFinite(pos[i]), `${c.garment} cloth vertex ${i} became non-finite`);
      if (i % 3 === 1 && pos[i] > maxY) maxY = pos[i];
    }
    assert.ok(maxY > 0.3 && maxY < 2.2, `${c.garment} cloth stayed in realistic world bounds (maxY=${maxY.toFixed(2)})`);
  }
});
