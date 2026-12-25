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
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_GARMENT_CONSTRUCTION,
  type GarmentArchetypeId,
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

function makeWalkingSkeletonFrame(phaseRad: number, prevPhaseRad: number): SkeletonColliderFrame {
  const swayX = Math.sin(phaseRad) * 0.018;
  const prevSwayX = Math.sin(prevPhaseRad) * 0.018;
  const bobY = Math.abs(Math.sin(phaseRad)) * 0.014;
  const prevBobY = Math.abs(Math.sin(prevPhaseRad)) * 0.014;
  const yaw = Math.sin(phaseRad) * 0.065;
  const prevYaw = Math.sin(prevPhaseRad) * 0.065;

  const leftThighZ = Math.sin(phaseRad) * 0.14;
  const rightThighZ = -leftThighZ;
  const leftAnkleZ = Math.sin(phaseRad - 0.35) * 0.24;
  const rightAnkleZ = Math.sin(phaseRad + Math.PI - 0.35) * 0.24;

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
    capsules: [
      // Anatomical pelvis/hip flare below narrow waist (prevents snug elastic waistbands from sliding past hips, matching real anatomy!)
      {
        ax: swayX,
        ay: 0.85 + bobY,
        az: 0,
        bx: swayX,
        by: 1.04 + bobY,
        bz: 0,
        radius: 0.146,
        radiusB: 0.106,
        kind: 'torso'
      },
      {
        ax: swayX,
        ay: 1.04 + bobY,
        az: 0,
        bx: swayX * 0.5,
        by: 1.31 + bobY,
        bz: 0,
        radius: 0.106,
        radiusB: 0.108,
        kind: 'torso'
      },
      // Left & Right Shoulder / Clavicle Bridge Capsules (top of shoulder at ~1.425m matching 168cm anatomy)
      {
        ax: swayX * 0.5,
        ay: 1.37 + bobY,
        az: 0,
        bx: swayX + 0.175,
        by: 1.36 + bobY,
        bz: 0,
        radius: 0.052,
        radiusB: 0.044,
        kind: 'torso'
      },
      {
        ax: swayX * 0.5,
        ay: 1.37 + bobY,
        az: 0,
        bx: swayX - 0.175,
        by: 1.36 + bobY,
        bz: 0,
        radius: 0.052,
        radiusB: 0.044,
        kind: 'torso'
      },
      // Left Thigh + Shin
      {
        ax: swayX + 0.088,
        ay: 0.84 + bobY,
        az: 0,
        bx: swayX + 0.082,
        by: 0.49 + bobY,
        bz: leftThighZ,
        radius: 0.078,
        radiusB: 0.056,
        kind: 'leg'
      },
      {
        ax: swayX + 0.082,
        ay: 0.49 + bobY,
        az: leftThighZ,
        bx: swayX + 0.076,
        by: 0.10,
        bz: leftAnkleZ,
        radius: 0.054,
        radiusB: 0.038,
        kind: 'leg'
      },
      // Right Thigh + Shin
      {
        ax: swayX - 0.088,
        ay: 0.84 + bobY,
        az: 0,
        bx: swayX - 0.082,
        by: 0.49 + bobY,
        bz: rightThighZ,
        radius: 0.078,
        radiusB: 0.056,
        kind: 'leg'
      },
      {
        ax: swayX - 0.082,
        ay: 0.49 + bobY,
        az: rightThighZ,
        bx: swayX - 0.076,
        by: 0.10,
        bz: rightAnkleZ,
        radius: 0.054,
        radiusB: 0.038,
        kind: 'leg'
      },
      // Arms swinging counter-phase
      {
        ax: swayX + 0.18,
        ay: 1.38 + bobY,
        az: 0,
        bx: swayX + 0.23,
        by: 1.04 + bobY,
        bz: rightThighZ * 0.65,
        radius: 0.044,
        radiusB: 0.036,
        kind: 'arm'
      },
      {
        ax: swayX - 0.18,
        ay: 1.38 + bobY,
        az: 0,
        bx: swayX - 0.23,
        by: 1.04 + bobY,
        bz: leftThighZ * 0.65,
        radius: 0.044,
        radiusB: 0.036,
        kind: 'arm'
      }
    ]
  };
}

function measureMaxSeamGapMm(positions: Float32Array, sewingPairs: ReadonlyArray<{ a: number; b: number }>): number {
  let maxMm = 0;
  for (let i = 0; i < sewingPairs.length; i++) {
    const a = sewingPairs[i].a * 3;
    const b = sewingPairs[i].b * 3;
    const d =
      Math.hypot(
        positions[a] - positions[b],
        positions[a + 1] - positions[b + 1],
        positions[a + 2] - positions[b + 2]
      ) * 1000;
    if (d > maxMm) maxMm = d;
  }
  return maxMm;
}

test('Bralette and Boxer-Briefs stay tightly seated with closed-loop elastic hoops during active walking stride', () => {
  // 1. Bralette + Briefs under walking motion
  const braDoc = buildTailored2DPatternDocument('bralette-briefs', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const braCompiled = compilePattern2DDocumentTo3DMesh(braDoc, null, STUDIO_MEASUREMENTS, 18, false);
  assert.ok(
    braCompiled.bandHoops.some(h => h.zone === 'waist'),
    'Bralette set must compile closed-loop underbust/waist elastic hoops'
  );
  assert.ok(
    braCompiled.bandHoops.filter(h => h.zone === 'feet').length >= 2,
    'Bralette brief leg openings must compile closed-loop left & right thigh elastic hoops'
  );

  const ribKnit = getSimulationFabricById('rib-knit-2x2')!;
  const braKernel = new ClothSimKernel();
  const braInit = braKernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'bralette-briefs',
      measurements: STUDIO_MEASUREMENTS,
      fabric: ribKnit,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 18,
      pattern2DDocument: braDoc
    },
    []
  );
  const braFrontPanel = braInit.panels!.find(p => p.pieceId === 'pat-bra-f')!;
  const meanYOfPanel = (pos: Float32Array, start: number, count: number) => {
    let s = 0;
    for (let i = start; i < start + count; i++) s += pos[i * 3 + 1];
    return s / Math.max(1, count);
  };
  const braStartY = meanYOfPanel(braInit.positions, braFrontPanel.vertexStart, braFrontPanel.vertexCount);

  let lastBra = braInit;
  for (let f = 1; f <= 80; f++) {
    const phase = (f / 40) * Math.PI * 2;
    const prevPhase = ((f - 1) / 40) * Math.PI * 2;
    braKernel.setSkeletonColliders(makeWalkingSkeletonFrame(phase, prevPhase));
    lastBra = braKernel.step(1, 1 / 60)!;
    assert.ok(lastBra);
  }
  const braEndY = meanYOfPanel(lastBra.positions, braFrontPanel.vertexStart, braFrontPanel.vertexCount);
  const braShiftMm = Math.abs(braEndY - braStartY) * 1000;
  const braSeamMm = measureMaxSeamGapMm(lastBra.positions, braCompiled.sewingPairs);
  assert.ok(braShiftMm < 36, `Bralette slipped during walking: shift=${braShiftMm.toFixed(1)}mm`);
  assert.ok(braSeamMm < 2.5, `Bralette seam tore during walking: maxSeam=${braSeamMm.toFixed(2)}mm`);

  // 2. Boxer-Briefs under walking motion
  const boxerDoc = buildTailored2DPatternDocument('boxer-briefs', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const boxerCompiled = compilePattern2DDocumentTo3DMesh(boxerDoc, null, STUDIO_MEASUREMENTS, 18, false);
  const thighHoops = boxerCompiled.bandHoops.filter(h => h.zone === 'feet');
  const waistHoops = boxerCompiled.bandHoops.filter(h => h.zone === 'waist');
  assert.ok(waistHoops.length >= 2, `Boxer-briefs must compile top & bottom waistband hoops, got ${waistHoops.length}`);
  assert.ok(thighHoops.length >= 2, `Boxer-briefs must compile left & right thigh hoops, got ${thighHoops.length}`);

  const boxerKernel = new ClothSimKernel();
  const boxerInit = boxerKernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'trouser',
      silhouette: 'boxer-briefs',
      measurements: STUDIO_MEASUREMENTS,
      fabric: ribKnit,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 18,
      pattern2DDocument: boxerDoc
    },
    []
  );
  const wbPanel = boxerInit.panels!.find(p => p.pieceId === 'pat-uw-wb-f')!;
  const wbStartY = meanYOfPanel(boxerInit.positions, wbPanel.vertexStart, wbPanel.vertexCount);

  let lastBoxer = boxerInit;
  let midWalkRelWbY = 0;
  let endWalkRelWbY = 0;
  for (let f = 1; f <= 80; f++) {
    const phase = (f / 40) * Math.PI * 2;
    const prevPhase = ((f - 1) / 40) * Math.PI * 2;
    const skelFrame = makeWalkingSkeletonFrame(phase, prevPhase);
    boxerKernel.setSkeletonColliders(skelFrame);
    lastBoxer = boxerKernel.step(1, 1 / 60)!;
    assert.ok(lastBoxer);
    const relY = meanYOfPanel(lastBoxer.positions, wbPanel.vertexStart, wbPanel.vertexCount) - skelFrame.pelvisCenter![1];
    if (f === 45) midWalkRelWbY = relY;
    if (f === 80) endWalkRelWbY = relY;
  }
  const wbEndY = meanYOfPanel(lastBoxer.positions, wbPanel.vertexStart, wbPanel.vertexCount);
  const boxerSettleMm = (wbStartY - wbEndY) * 1000;
  const boxerPostSettleWalkSlipMm = Math.abs(midWalkRelWbY - endWalkRelWbY) * 1000;
  const boxerSeamMm = measureMaxSeamGapMm(lastBoxer.positions, boxerCompiled.sewingPairs);
  assert.ok(
    boxerSettleMm < 58 && boxerSettleMm > -28,
    `Boxer waistband dropped below hip shelf during walking: ${boxerSettleMm.toFixed(1)}mm`
  );
  assert.ok(
    boxerPostSettleWalkSlipMm < 12,
    `Boxer waistband kept sliding relative to pelvis while walking: drift=${boxerPostSettleWalkSlipMm.toFixed(1)}mm`
  );
  assert.ok(boxerSeamMm < 2.5, `Boxer seam tore during walking: maxSeam=${boxerSeamMm.toFixed(2)}mm`);
});

test('All key garments (pants, joggers, t-shirt, sweatshirt, Algerian caftan, karakou, seroual chelka) stay finite and welded during walking', () => {
  const cases: ReadonlyArray<{ arch: Exclude<GarmentArchetypeId, 'auto'>; fabricId: string }> = [
    { arch: 'tailored-pants', fabricId: 'wool-gabardine' },
    { arch: 'joggers', fabricId: 'french-terry' },
    { arch: 'crew-tshirt', fabricId: 'cotton-jersey' },
    { arch: 'sweatshirt', fabricId: 'heavy-fleece' },
    { arch: 'algerian-caftan', fabricId: 'fetla-medjboud-velvet' },
    { arch: 'algerian-karakou', fabricId: 'fetla-medjboud-velvet' },
    { arch: 'seroual-chelka', fabricId: 'kheyt-silk-satin' }
  ];

  for (const c of cases) {
    const doc = buildTailored2DPatternDocument(c.arch, STUDIO_MEASUREMENTS, {
      ...DEFAULT_GARMENT_CONSTRUCTION,
      archetype: c.arch
    });
    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, STUDIO_MEASUREMENTS, 20, false);
    const fabric = getSimulationFabricById(c.fabricId)!;
    assert.ok(fabric, `Missing fabric ${c.fabricId}`);

    const kernel = new ClothSimKernel();
    let frame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'dress',
        silhouette: c.arch,
        measurements: STUDIO_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: c.arch },
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 20,
        pattern2DDocument: doc
      },
      []
    );
    for (let f = 1; f <= 45; f++) {
      const phase = (f / 40) * Math.PI * 2;
      const prevPhase = ((f - 1) / 40) * Math.PI * 2;
      kernel.setSkeletonColliders(makeWalkingSkeletonFrame(phase, prevPhase));
      frame = kernel.step(1, 1 / 60)!;
      assert.ok(frame, `${c.arch} returned null frame`);
    }

    for (let i = 0; i < frame.positions.length; i++) {
      assert.ok(Number.isFinite(frame.positions[i]), `${c.arch} produced NaN while walking`);
    }
    const maxSeamMm = measureMaxSeamGapMm(frame.positions, compiled.sewingPairs);
    assert.ok(maxSeamMm < 3.0, `${c.arch} seam tore during walking: maxSeam=${maxSeamMm.toFixed(2)}mm`);
  }
});

test('Fabric thickness, stretch, and elastic parameters produce measurable physical differentiation in live cloth simulation', () => {
  // 1. Thickness & bending rigidity differentiation: 4.5mm heavy Fetla velvet vs 0.22mm fluid silk satin on a flowing skirt/dress
  const dressDoc = buildTailored2DPatternDocument('algerian-caftan', STUDIO_MEASUREMENTS, {
    ...DEFAULT_GARMENT_CONSTRUCTION,
    archetype: 'algerian-caftan'
  });

  const runDrape = (
    fabricId: string,
    override: Partial<{
      thicknessMm: number;
      warpStretch: number;
      weftStretch: number;
      bendingStiffness: number;
      elasticRecoveryScale: number;
      shrinkagePct: number;
    }>,
    windSpeedMps = 0
  ) => {
    const kernel = new ClothSimKernel();
    const fab = getSimulationFabricById(fabricId)!;
    kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'dress',
        silhouette: 'algerian-caftan',
        measurements: STUDIO_MEASUREMENTS,
        fabric: fab,
        pieces: [],
        meshSource: 'baseline',
        construction: { ...DEFAULT_GARMENT_CONSTRUCTION, archetype: 'algerian-caftan' },
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 22,
        pattern2DDocument: dressDoc
      },
      []
    );
    kernel.updateFabric(fab, { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE, ...override });
    if (windSpeedMps > 0) {
      kernel.setWind({ enabled: true, speedMps: windSpeedMps, azimuthDeg: 0, turbulence: 0.15 });
    }
    let fr = kernel.step(1, 1 / 60)!;
    for (let s = 0; s < 48; s++) fr = kernel.step(1, 1 / 60)!;
    return fr.positions;
  };

  // Measure horizontal hem deflection & spread under gentle breeze: thick heavy velvet resists bending/wind far more than liquid silk!
  const measureLowerHemDriftZ = (pos: Float32Array) => {
    let zSum = 0;
    let cnt = 0;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] < 0.72) {
        zSum += pos[i + 2];
        cnt++;
      }
    }
    return zSum / Math.max(1, cnt);
  };
  const measureMeanY = (pos: Float32Array) => {
    let ySum = 0;
    const n = pos.length / 3;
    for (let i = 0; i < pos.length; i += 3) ySum += pos[i + 1];
    return ySum / Math.max(1, n);
  };

  const thickCalmPos = runDrape('fetla-medjboud-velvet', { thicknessMm: 4.5, bendingStiffness: 2.2 }, 0);
  const thinCalmPos = runDrape('kheyt-silk-satin', { thicknessMm: 0.22, bendingStiffness: 0.25 }, 0);
  const thickCalmZ = measureLowerHemDriftZ(thickCalmPos);
  const thinCalmZ = measureLowerHemDriftZ(thinCalmPos);
  const thickWindZ = measureLowerHemDriftZ(runDrape('fetla-medjboud-velvet', { thicknessMm: 4.5, bendingStiffness: 2.2 }, 7.5));
  const thinWindZ = measureLowerHemDriftZ(runDrape('kheyt-silk-satin', { thicknessMm: 0.22, bendingStiffness: 0.25 }, 7.5));
  const thickDeltaMm = (thickWindZ - thickCalmZ) * 1000;
  const thinDeltaMm = (thinWindZ - thinCalmZ) * 1000;

  let calmSqDiff = 0;
  let calmCnt = 0;
  for (let i = 0; i < thickCalmPos.length; i += 3) {
    if (thickCalmPos[i + 1] < 0.72 || thinCalmPos[i + 1] < 0.72) {
      const dx = thickCalmPos[i] - thinCalmPos[i];
      const dy = thickCalmPos[i + 1] - thinCalmPos[i + 1];
      const dz = thickCalmPos[i + 2] - thinCalmPos[i + 2];
      calmSqDiff += dx * dx + dy * dy + dz * dz;
      calmCnt++;
    }
  }
  const calmSilhouetteRmsMm = Math.sqrt(calmSqDiff / Math.max(1, calmCnt)) * 1000;
  assert.ok(
    calmSilhouetteRmsMm > 8.0,
    `Calm 3D hem silhouette must differ between 4.5mm Fetla velvet and 0.22mm liquid silk (RMS=${calmSilhouetteRmsMm.toFixed(1)}mm)`
  );
  assert.ok(
    thinDeltaMm > thickDeltaMm * 1.6 && thinDeltaMm - thickDeltaMm > 20,
    `Liquid silk wind billow (${thinDeltaMm.toFixed(1)}mm) must dramatically exceed heavy Fetla velvet (${thickDeltaMm.toFixed(1)}mm)`
  );

  // 2. Stretch differentiation: crisp low-stretch vs super-stretchy knit under gravity
  const rigidStretchPos = runDrape('cotton-jersey', { warpStretch: 2.6, weftStretch: 2.6 });
  const highStretchPos = runDrape('cotton-jersey', { warpStretch: 0.25, weftStretch: 0.25 });
  const rigidY = measureMeanY(rigidStretchPos);
  const stretchyY = measureMeanY(highStretchPos);
  assert.ok(
    rigidY - stretchyY > 0.004,
    `High-stretch fabric must elongate lower under gravity than crisp low-stretch (diff=${((rigidY - stretchyY) * 1000).toFixed(1)}mm)`
  );

  // 3. Elastic recovery & shrinkage differentiation on free-hanging lower skirt hem (no solid conical leg inside to distort radius!)
  const tightElasticPos = runDrape('rib-knit-2x2', { elasticRecoveryScale: 2.0, shrinkagePct: 10 }, 0);
  const relaxedElasticPos = runDrape('rib-knit-2x2', { elasticRecoveryScale: 0.2, shrinkagePct: -10 }, 0);
  const measureLowerRadius = (pos: Float32Array) => {
    let rSum = 0;
    let cnt = 0;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] < 0.72) {
        rSum += Math.hypot(pos[i], pos[i + 2]);
        cnt++;
      }
    }
    return rSum / Math.max(1, cnt);
  };
  const tightHemR = measureLowerRadius(tightElasticPos);
  const relaxedHemR = measureLowerRadius(relaxedElasticPos);
  assert.ok(
    relaxedHemR - tightHemR > 0.012,
    `Tight elastic+shrinkage hem (${(tightHemR * 1000).toFixed(1)}mm) must constrict tighter than relaxed (${(relaxedHemR * 1000).toFixed(1)}mm)`
  );
});

test('Catwalk crossover stride keeps tailored pants in front of stepping thigh and sleeves coaxially leashed on swinging arms', () => {
  // 1. Verify vertexMaxDrift is active on sleeves & trouser legs, and 0 (free) on skirts/caftans
  const teeDoc = buildTailored2DPatternDocument('crew-tshirt', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const teeComp = compilePattern2DDocumentTo3DMesh(teeDoc, null, STUDIO_MEASUREMENTS, 16, false);
  const leftSl = teeComp.panels.find(p => p.pieceId === 'pat-sleeve-l')!;
  const rightSl = teeComp.panels.find(p => p.pieceId === 'pat-sleeve-r')!;
  assert.ok(leftSl && rightSl, 'Crew T-Shirt must compile both left and right sleeve panels');
  for (let i = leftSl.vertexStart; i < leftSl.vertexStart + leftSl.vertexCount; i++) {
    assert.ok(teeComp.vertexMaxDrift[i] > 0.03 && teeComp.vertexMaxDrift[i] < 0.08, 'Left sleeve must have coaxial max-drift leash');
  }
  for (let i = rightSl.vertexStart; i < rightSl.vertexStart + rightSl.vertexCount; i++) {
    assert.ok(teeComp.vertexMaxDrift[i] > 0.03 && teeComp.vertexMaxDrift[i] < 0.08, 'Right sleeve must have coaxial max-drift leash');
  }

  const skirtDoc = buildTailored2DPatternDocument('midi-skirt', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const skirtComp = compilePattern2DDocumentTo3DMesh(skirtDoc, null, STUDIO_MEASUREMENTS, 16, false);
  for (let i = 0; i < skirtComp.vertexMaxDrift.length; i++) {
    assert.equal(skirtComp.vertexMaxDrift[i], 0, 'Free-hanging skirt must keep vertexMaxDrift === 0 for unrestricted gravity/wind drape');
  }

  // 2. Simulate Tailored Pants through an aggressive catwalk crossover stride (left knee crosses x = -0.025m!)
  const pantsDoc = buildTailored2DPatternDocument('tailored-pants', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  const wool = getSimulationFabricById('wool-gabardine')!;
  const pantsKernel = new ClothSimKernel();
  const initFrame = pantsKernel.initialize(
    {
      revisionId: 2,
      garmentCategory: 'skirt',
      silhouette: 'tailored-pants',
      measurements: STUDIO_MEASUREMENTS,
      fabric: wool,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 6,
      gravityY: -9.81,
      particleDistanceMm: 16,
      pattern2DDocument: pantsDoc
    },
    []
  );
  const flPanel = initFrame.panels!.find(p => p.pieceId === 'pat-leg-fl')!;
  assert.ok(flPanel, 'Tailored pants must expose front-left leg panel');

  let lastFrame = initFrame;
  for (let f = 1; f <= 36; f++) {
    const t = f / 36;
    const baseSkel = makeWalkingSkeletonFrame(t * Math.PI * 0.5, ((f - 1) / 36) * Math.PI * 0.5);
    // Drive left thigh forward AND across the runway centerline (x = -0.025m, z = +0.18m)
    const crossoverCaps = baseSkel.capsules.map((cap, idx) =>
      idx === 4
        ? { ...cap, bx: 0.082 - t * 0.107, bz: t * 0.18, side: 'left' as const }
        : idx === 5
          ? { ...cap, ax: 0.082 - t * 0.107, az: t * 0.18, bx: 0.076 - t * 0.105, bz: t * 0.24, side: 'left' as const }
          : { ...cap, side: idx === 6 || idx === 7 ? ('right' as const) : undefined }
    );
    pantsKernel.setSkeletonColliders({ ...baseSkel, capsules: crossoverCaps });
    lastFrame = pantsKernel.step(2, 1 / 60)!;
  }

  // Verify front-left trouser vertices around knee height stay strictly IN FRONT of the crossover thigh/knee (z > +0.14m)!
  let maxFrontKneeZ = -99;
  for (let i = flPanel.vertexStart; i < flPanel.vertexStart + flPanel.vertexCount; i++) {
    const py = lastFrame.positions[i * 3 + 1];
    const pz = lastFrame.positions[i * 3 + 2];
    if (py > 0.42 && py < 0.62 && pz > maxFrontKneeZ) {
      maxFrontKneeZ = pz;
    }
  }
  assert.ok(
    maxFrontKneeZ > 0.19,
    `Front-left tailored pant knee must ride cleanly in front of crossover thigh (maxFrontKneeZ=${maxFrontKneeZ.toFixed(3)}m, expected > 0.19m)`
  );
});

test('Equipping or stacking garments (Boxers + Joggers + Sweatshirt) mid-walk LBS-aligns cleanly onto live stride without tearing', () => {
  const frenchTerry = getSimulationFabricById('french-terry')!;
  const kernel = new ClothSimKernel();
  const initialDoc = buildTailored2DPatternDocument('algerian-caftan', STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
  kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'dress',
      silhouette: 'algerian-caftan',
      measurements: STUDIO_MEASUREMENTS,
      fabric: frenchTerry,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 6,
      gravityY: -9.81,
      particleDistanceMm: 16,
      pattern2DDocument: initialDoc
    },
    []
  );

  // Simulate walking on the first garment until an active stride phase
  for (let f = 1; f <= 12; f++) {
    const skel = makeWalkingSkeletonFrame((f / 12) * Math.PI * 0.5, ((f - 1) / 12) * Math.PI * 0.5);
    kernel.setSkeletonColliders(skel);
    kernel.step(1, 1 / 60);
  }

  // Clear all garments mid-walk, then equip stacked Boxers + Joggers + Sweatshirt at an OPPOSITE stride phase!
  kernel.setPattern2DDocument({ ...initialDoc, pieces: [], sewingLines: [] }, false);
  const stackedDoc = composeMultiGarmentPatternDocument(
    [
      { instanceId: 'g-boxer', archetypeId: 'boxer-briefs', label: 'Boxers', layerIndex: 0, fabricId: 'rib-knit-2x2' },
      { instanceId: 'g-joggers', archetypeId: 'joggers', label: 'Sweats', layerIndex: 1, fabricId: 'french-terry' },
      { instanceId: 'g-sweat', archetypeId: 'sweatshirt', label: 'Sweat', layerIndex: 2, fabricId: 'french-terry' }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const built = kernel.setPattern2DDocument(stackedDoc, false, 2)!;
  assert.ok(built.positions.length > 0, 'Stacked Boxers + Joggers + Sweatshirt must compile cleanly');

  // Deliver live mid-stride skeleton (with bone anchors rotated into active walking stride)
  const stridePhase = Math.PI * 1.35;
  const liveStrideSkel = makeWalkingSkeletonFrame(stridePhase, stridePhase - 0.12);
  kernel.setSkeletonColliders(liveStrideSkel);
  kernel.runAutoFitSettle(4);

  let lastFrame = built;
  for (let f = 1; f <= 20; f++) {
    const ph = stridePhase + (f / 20) * Math.PI * 0.6;
    const prevPh = stridePhase + ((f - 1) / 20) * Math.PI * 0.6;
    kernel.setSkeletonColliders(makeWalkingSkeletonFrame(ph, prevPh));
    lastFrame = kernel.step(2, 1 / 60)!;
    assert.ok(lastFrame, 'step(newRevisionId) must NOT return null after setPattern2DDocument(doc, false, newRevisionId)');
  }

  for (let i = 0; i < lastFrame.positions.length; i++) {
    assert.ok(Number.isFinite(lastFrame.positions[i]), 'Stacked garments spawned mid-walk must stay 100% finite');
  }
  const locked = lastFrame.lockedSeamPairs ?? new Uint32Array(0);
  let maxSeamM = 0;
  for (let i = 0; i < locked.length; i += 2) {
    const a3 = locked[i] * 3;
    const b3 = locked[i + 1] * 3;
    const d = Math.hypot(
      lastFrame.positions[a3] - lastFrame.positions[b3],
      lastFrame.positions[a3 + 1] - lastFrame.positions[b3 + 1],
      lastFrame.positions[a3 + 2] - lastFrame.positions[b3 + 2]
    );
    if (d > maxSeamM) maxSeamM = d;
  }
  assert.ok(
    maxSeamM < 0.004,
    `Mid-walk stacked Boxers+Joggers+Sweatshirt seams must remain tightly welded (<4mm, got ${(maxSeamM * 1000).toFixed(2)}mm)`
  );
});


