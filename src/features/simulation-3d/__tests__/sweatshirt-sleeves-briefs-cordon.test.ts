/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { solveSkeletonCapsulesBatchPass } from '../worker/cloth-sim-step-kernels';
import { isHandOrFingerBoneName } from '../runtime/AvatarSurfaceBVH';
import { CordonStrandSim } from '../runtime/cordon-hardware-physics';
import { GARMENT_REGION } from '../worker/garment-topology-builder';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';
import type { BodyMeasurements } from '../../../types';

const STUDIO_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 168,
  neckCircumference: 36,
  acrossBack: 37,
  bust: 90,
  waist: 70,
  highHip: 88,
  lowHip: 96,
  backWaistLength: 41,
  waistToHip: 20,
  sleeveLength: 59,
  bicepsCircumference: 28,
  skirtLength: 64
};

function makeSwingingArmWalkFrame(phaseRad: number, prevPhaseRad: number): SkeletonColliderFrame {
  const swayX = Math.sin(phaseRad) * 0.016;
  const prevSwayX = Math.sin(prevPhaseRad) * 0.016;
  const bobY = Math.abs(Math.sin(phaseRad)) * 0.012;
  const prevBobY = Math.abs(Math.sin(prevPhaseRad)) * 0.012;
  const yaw = Math.sin(phaseRad) * 0.06;
  const prevYaw = Math.sin(prevPhaseRad) * 0.06;

  // Vigorous opposite-phase arm swing matching walk animation (shoulders -> elbows -> wrists)
  const leftElbowZ = Math.sin(phaseRad + Math.PI) * 0.075;
  const leftWristZ = Math.sin(phaseRad + Math.PI - 0.25) * 0.165;
  const rightElbowZ = Math.sin(phaseRad) * 0.075;
  const rightWristZ = Math.sin(phaseRad - 0.25) * 0.165;

  const leftThighZ = Math.sin(phaseRad) * 0.14;
  const rightThighZ = -leftThighZ;

  const leftArmAngle = Math.sin(phaseRad + Math.PI) * 0.28;
  const rightArmAngle = Math.sin(phaseRad) * 0.28;
  const quatX = (ang: number): [number, number, number, number] => [Math.sin(ang * 0.5), 0, 0, Math.cos(ang * 0.5)];
  const idQ: [number, number, number, number] = [0, 0, 0, 1];

  return {
    hipsDelta: [swayX, bobY, 0],
    hipsYawRad: yaw,
    waistOffsetY: bobY,
    bodyFitScale: 1.0,
    pelvisCenter: [swayX, 0.94 + bobY, 0],
    chestCenter: [swayX * 0.5, 1.24 + bobY, 0],
    chestOffsetY: bobY,
    chestFitScale: 1.0,
    chestYawRad: -yaw * 0.7,
    pelvisFrameDelta: [swayX - prevSwayX, bobY - prevBobY, 0],
    pelvisYawDelta: yaw - prevYaw,
    waistAnchor: { restPos: [0, 1.04, 0], livePos: [swayX, 1.04 + bobY, 0], restQuat: idQ, liveQuat: idQ },
    bustAnchor: { restPos: [0, 1.24, 0], livePos: [swayX * 0.5, 1.24 + bobY, 0], restQuat: idQ, liveQuat: idQ },
    leftArmAnchor: { restPos: [0.165, 1.38, 0], livePos: [swayX * 0.5 + 0.165, 1.38 + bobY, 0], restQuat: idQ, liveQuat: quatX(leftArmAngle) },
    leftForeArmAnchor: { restPos: [0.21, 1.12, 0], livePos: [swayX * 0.5 + 0.21, 1.12 + bobY, leftElbowZ], restQuat: idQ, liveQuat: quatX(leftArmAngle * 1.15) },
    rightArmAnchor: { restPos: [-0.165, 1.38, 0], livePos: [swayX * 0.5 - 0.165, 1.38 + bobY, 0], restQuat: idQ, liveQuat: quatX(rightArmAngle) },
    rightForeArmAnchor: { restPos: [-0.21, 1.12, 0], livePos: [swayX * 0.5 - 0.21, 1.12 + bobY, rightElbowZ], restQuat: idQ, liveQuat: quatX(rightArmAngle * 1.15) },
    capsules: [
      { ax: swayX, ay: 0.85 + bobY, az: 0, bx: swayX, by: 1.04 + bobY, bz: 0, radius: 0.146, radiusB: 0.106, kind: 'torso' },
      { ax: swayX, ay: 1.04 + bobY, az: 0, bx: swayX * 0.5, by: 1.31 + bobY, bz: 0, radius: 0.106, radiusB: 0.108, kind: 'torso' },
      // Left & Right Shoulder / Clavicle Bridge Capsules
      { ax: swayX * 0.5, ay: 1.375 + bobY, az: 0, bx: swayX * 0.5 + 0.165, by: 1.355 + bobY, bz: 0, radius: 0.054, radiusB: 0.050, kind: 'torso' },
      { ax: swayX * 0.5, ay: 1.375 + bobY, az: 0, bx: swayX * 0.5 - 0.165, by: 1.355 + bobY, bz: 0, radius: 0.054, radiusB: 0.050, kind: 'torso' },
      { ax: swayX * 0.5 + 0.08, ay: 0.90 + bobY, az: 0, bx: swayX * 0.5 + 0.08, by: 0.50 + bobY, bz: leftThighZ, radius: 0.082, radiusB: 0.056, kind: 'leg', side: 'left' },
      { ax: swayX * 0.5 - 0.08, ay: 0.90 + bobY, az: 0, bx: swayX * 0.5 - 0.08, by: 0.50 + bobY, bz: rightThighZ, radius: 0.082, radiusB: 0.056, kind: 'leg', side: 'right' },
      // Left Upper Arm & Forearm
      { ax: swayX * 0.5 + 0.165, ay: 1.38 + bobY, az: 0, bx: swayX * 0.5 + 0.21, by: 1.12 + bobY, bz: leftElbowZ, radius: 0.050, radiusB: 0.042, kind: 'arm', side: 'left' },
      { ax: swayX * 0.5 + 0.21, ay: 1.12 + bobY, az: leftElbowZ, bx: swayX * 0.5 + 0.235, by: 0.87 + bobY, bz: leftWristZ, radius: 0.041, radiusB: 0.032, kind: 'arm', side: 'left' },
      // Right Upper Arm & Forearm
      { ax: swayX * 0.5 - 0.165, ay: 1.38 + bobY, az: 0, bx: swayX * 0.5 - 0.21, by: 1.12 + bobY, bz: rightElbowZ, radius: 0.050, radiusB: 0.042, kind: 'arm', side: 'right' },
      { ax: swayX * 0.5 - 0.21, ay: 1.12 + bobY, az: rightElbowZ, bx: swayX * 0.5 - 0.235, by: 0.87 + bobY, bz: rightWristZ, radius: 0.041, radiusB: 0.032, kind: 'arm', side: 'right' }
    ]
  };
}

test('armBvh bone filter excludes hands/fingers while preserving upperarm & forearm', () => {
  assert.equal(isHandOrFingerBoneName('LeftHand'), true);
  assert.equal(isHandOrFingerBoneName('RightHand'), true);
  assert.equal(isHandOrFingerBoneName('mixamorigLeftHandThumb1'), true);
  assert.equal(isHandOrFingerBoneName('mixamorigRightHandIndex2'), true);
  assert.equal(isHandOrFingerBoneName('hand_l'), true);
  assert.equal(isHandOrFingerBoneName('finger_ring_03_r'), true);

  assert.equal(isHandOrFingerBoneName('LeftArm'), false);
  assert.equal(isHandOrFingerBoneName('LeftForeArm'), false);
  assert.equal(isHandOrFingerBoneName('RightArm'), false);
  assert.equal(isHandOrFingerBoneName('RightForeArm'), false);
  assert.equal(isHandOrFingerBoneName('upperarm_l'), false);
  assert.equal(isHandOrFingerBoneName('forearm_r'), false);
});

test('sweatshirt pattern has anatomical sloped shoulders, eased wrist cuffs, and no hood drawstring on crewneck', () => {
  const doc = buildTailored2DPatternDocument(
    'sweatshirt',
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const front = doc.pieces.find((p) => p.id === 'pat-tee-front');
  assert.ok(front, 'Sweatshirt front piece should exist');

  // Neck vertex (idx 1) at y=0, outer shoulder vertex (idx 2) should drop >= 4.0 cm anatomically
  const neckY = front.vertices[1].y;
  const shoulderY = front.vertices[2].y;
  const shoulderDrop = shoulderY - neckY;
  assert.ok(
    shoulderDrop >= 4.0 && shoulderDrop <= 5.5,
    `Sweatshirt shoulder drop should be 4.0-5.5cm for natural deltoid slope, got ${shoulderDrop.toFixed(2)}cm`
  );

  // Outer shoulder half-width should not jut out like football shoulder pads
  const shoulderHalf = Math.abs(front.vertices[2].x - front.vertices[7].x) * 0.5;
  assert.ok(
    shoulderHalf <= 19.5,
    `Sweatshirt shoulderHalf should be <= 19.5cm, got ${shoulderHalf.toFixed(2)}cm`
  );

  // Collar drawstring eyelets should be symmetrically seated below the neckline seam (localY >= 6.0cm)
  const drawstrings = (doc.features ?? []).filter((f) => f.kind === 'drawstring');
  assert.equal(drawstrings.length, 1, 'Sweatshirt should include its collar cordon pair');
  assert.ok(
    drawstrings[0].localY >= 6.0 && (drawstrings[0].localY2 ?? 0) >= 6.0,
    `Sweatshirt drawstring eyelets should sit cleanly below the collar curve (>= 6.0cm), got ${drawstrings[0].localY}cm`
  );

  // Wrist cuff bottom elastic should be eased (>= 84%) to avoid accordion flaring on French Terry
  const cuffL = doc.pieces.find((p) => p.id === 'pat-cuff-l');
  assert.ok(cuffL, 'Left wrist cuff piece should exist');
  const bottomFinish = cuffL.edgeFinishes?.[2];
  assert.ok(
    (bottomFinish?.elasticRatioPct ?? 0) >= 84,
    `Wrist cuff bottom elasticRatioPct should be >= 84%, got ${bottomFinish?.elasticRatioPct}`
  );
});

test('bralette-briefs pattern uses smooth non-scalloped leg opening contour & gentle elastic', () => {
  const doc = buildTailored2DPatternDocument(
    'bralette-briefs',
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const uwFR = doc.pieces.find((p) => p.id === 'pat-uw-fr');
  assert.ok(uwFR, 'Briefs front-right piece should exist');
  const legFinish = uwFR.edgeFinishes?.[4];
  assert.ok(
    (legFinish?.elasticRatioPct ?? 0) >= 90,
    `Brief leg opening elasticRatioPct should be >= 90% to avoid jagged skin scallops, got ${legFinish?.elasticRatioPct}`
  );
  const legCornerY = uwFR.vertices[4].y;
  const legCurveCpY = uwFR.edgeCurves[4]?.cpY ?? legCornerY;
  assert.ok(
    legCornerY - legCurveCpY <= 0.6,
    `Brief leg arch notch should be <= 0.6cm for smooth glute/thigh coverage, got ${(legCornerY - legCurveCpY).toFixed(2)}cm`
  );
});

test('coaxial LBS anti-flip sleeve capsule pass restores inverted forearm vertex to true outward side', () => {
  // Single sleeve vertex whose LBS target is on the +Z (front) side of the forearm at r = 0.045m,
  // but which has tunneled past the forearm axis to the -Z (back) side at z = -0.015m.
  const pos = new Float32Array([0.22, 1.00, -0.015]);
  const prev = new Float32Array([0.22, 1.00, 0.02]);
  const invM = new Float32Array([1.0]);
  const skinTargetPos = new Float32Array([0.22, 1.00, 0.045]);
  const vertexRegion = new Uint8Array([GARMENT_REGION.LEFT_ARM]);
  const vertexLayerOffset = new Float32Array([0]);
  const restOutDirs = new Float32Array([0, 0]); // Sleeve sentinel (0, 0)
  const restPositions = new Float32Array([0.22, 1.00, 0.045]);
  const touchMask = new Uint8Array([0]);
  const contactGrip = new Float32Array([1.0]);
  const hoopPressure = new Float32Array([0]);

  const capAx = new Float32Array([0.22]);
  const capAy = new Float32Array([1.12]);
  const capAz = new Float32Array([0.0]);
  const capAbx = new Float32Array([0.0]);
  const capAby = new Float32Array([-0.24]);
  const capAbz = new Float32Array([0.0]);
  const capInvAbLenSq = new Float32Array([1 / (0.24 * 0.24)]);
  const capRadA = new Float32Array([0.040]);
  const capRadDelta = new Float32Array([-0.008]); // radius = 0.036 at t = 0.5
  const zeros = new Float32Array([0]);
  const capMinY = new Float32Array([0.82]);
  const capMaxY = new Float32Array([1.18]);
  const capKindCode = new Uint8Array([2]); // arm
  const capSideCode = new Uint8Array([1]); // left
  const coulombScratch = { rvx: 0, rvy: 0, rvz: 0, isSticking: false };

  solveSkeletonCapsulesBatchPass(
    pos,
    prev,
    invM,
    1,
    undefined,
    false,
    0,
    true,
    true,
    vertexRegion,
    vertexLayerOffset,
    restOutDirs,
    true,
    restPositions,
    touchMask,
    true,
    contactGrip,
    hoopPressure,
    false,
    1,
    0,
    0,
    0.003,
    0.94,
    0,
    0,
    false,
    1,
    0,
    0.35,
    0.0005,
    0.0005 * 0.0005,
    1 / 180,
    false,
    capAx,
    capAy,
    capAz,
    capAbx,
    capAby,
    capAbz,
    capInvAbLenSq,
    capRadA,
    capRadDelta,
    zeros,
    zeros,
    zeros,
    capMinY,
    capMaxY,
    capKindCode,
    capSideCode,
    coulombScratch,
    skinTargetPos,
    true
  );

  // Restored vertex MUST be back on the true +Z outward side outside the forearm radius (0.036 + 0.003)!
  assert.ok(
    pos[2] > 0.039,
    `Inverted sleeve vertex should be restored cleanly to +Z outward side (> 0.039m), got z=${pos[2].toFixed(4)}m`
  );
  // Zero explosive rebound velocity injected
  assert.ok(
    Math.abs(pos[2] - prev[2]) < 1e-4,
    `Anti-flip restoration should not inject rebound velocity, got dz=${Math.abs(pos[2] - prev[2]).toFixed(5)}m`
  );
});

test('CordonStrandSim hangs straight down under gravity even with tilted collar normal and clears curved bust', () => {
  const sim = new CordonStrandSim(0.18, 9);
  const anchorX = 0.025;
  const anchorY = 1.36;
  const anchorZ = 0.085;

  // Build a curved protruding bust cloth surface below the eyelet (protrudes to z = 0.135m at y = 1.24m)
  const clothPts: number[] = [];
  const clothNrms: number[] = [];
  for (let iy = 0; iy < 12; iy++) {
    const y = 1.16 + iy * 0.02;
    const bustBump = Math.exp(-Math.pow((y - 1.25) / 0.06, 2)) * 0.05;
    for (let ix = -4; ix <= 4; ix++) {
      clothPts.push(ix * 0.02, y, 0.085 + bustBump);
      clothNrms.push(0, 0, 1);
    }
  }
  const clothPosArr = new Float32Array(clothPts);
  const clothNrmArr = new Float32Array(clothNrms);

  // Step 90 frames with a strongly tilted collar normal (nx=0.45, ny=0.58, nz=0.68)
  for (let f = 0; f < 90; f++) {
    sim.step({
      anchorX,
      anchorY,
      anchorZ,
      normalX: 0.45,
      normalY: 0.58,
      normalZ: 0.68,
      windX: 0,
      windY: 0,
      windZ: 0,
      dtSec: 1 / 60
    });
    sim.projectOutsideClothSurface(clothPosArr, clothNrmArr, 0, 1, 0.012);
  }

  const tipIdx = (sim.nodeCount - 1) * 3;
  const tipX = sim.positions[tipIdx];
  const tipY = sim.positions[tipIdx + 1];
  const midIdx = Math.floor(sim.nodeCount / 2) * 3;
  const midZ = sim.positions[midIdx + 2];

  assert.ok(
    tipY < anchorY - 0.145,
    `Drawstring should hang downward under gravity (< ${(anchorY - 0.145).toFixed(3)}m), got y=${tipY.toFixed(3)}m`
  );
  assert.ok(
    Math.abs(tipX - anchorX) < 0.025,
    `Tilted collar normal must not skew hanging cord laterally (< 2.5cm), got dx=${Math.abs(tipX - anchorX).toFixed(4)}m`
  );
  assert.ok(
    midZ > 0.135,
    `Cord draped over bust must stay cleanly outside bust contour (> 0.135m), got midZ=${midZ.toFixed(4)}m`
  );
});

test('L0 Bralette & Briefs + L1 Sweatshirt multi-layer walking simulation stays non-inverted and stable', () => {
  const ribFabric = getSimulationFabricById('rib-knit-2x2')!;
  const terryFabric = getSimulationFabricById('french-terry')!;

  const composed = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'g-bralette',
        archetypeId: 'bralette-briefs',
        label: 'Bralette & Briefs',
        layerIndex: 0,
        fabricId: ribFabric.id
      },
      {
        instanceId: 'g-sweat',
        archetypeId: 'sweatshirt',
        label: 'Sweat',
        layerIndex: 1,
        fabricId: terryFabric.id
      }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const kernel = new ClothSimKernel();
  let lastFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'sweatshirt',
      poseId: 'TAILORED_STAND',
      fabric: terryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: composed
    },
    []
  );

  // Run 40 active walking steps with vigorous arm swings
  for (let step = 0; step < 40; step++) {
    const phase = step * 0.22;
    const prevPhase = Math.max(0, (step - 1) * 0.22);
    kernel.setSkeletonColliders(makeSwingingArmWalkFrame(phase, prevPhase));
    const stepped = kernel.step(1, 1 / 30);
    assert.ok(stepped, `step ${step} returned frame`);
    lastFrame = stepped;
  }

  const pos = lastFrame.positions;
  let nanCount = 0;
  let maxAbsX = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      nanCount++;
      continue;
    }
    if (Math.abs(x) > maxAbsX) maxAbsX = Math.abs(x);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  assert.equal(nanCount, 0, 'Walking Bralette & Briefs + Sweatshirt produced NaN/Infinity vertices');
  assert.ok(
    maxAbsX < 0.48,
    `Sleeves should remain coaxially wrapped around swinging arms (< 0.48m half-span), got maxAbsX=${maxAbsX.toFixed(3)}m`
  );
  assert.ok(
    minY > 0.55 && maxY < 1.56,
    `Garment bounds should remain anatomically seated (0.55..1.56m), got [${minY.toFixed(3)}, ${maxY.toFixed(3)}]`
  );
});
