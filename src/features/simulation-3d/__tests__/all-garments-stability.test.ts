/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import {
  GARMENT_ARCHETYPE_CATALOG,
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  type EquippedGarmentLayer,
  type GarmentArchetypeId,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';
import {
  allocateLoopSubdivBuffers,
  buildLoopSubdivStencil,
  evaluateLoopSubdivSurface
} from '../runtime/loop-subdiv-surface';
import {
  buildWrinkleFieldStencil,
  evaluateWrinkleAndCreviceField
} from '../runtime/wrinkle-field-engine';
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

function mapCatalogCategory(cat: string): 'skirt' | 'dress' | 'bodice' {
  if (cat === 'bottoms' || cat === 'underwear') return 'skirt';
  if (cat === 'dresses' || cat === 'outerwear') return 'dress';
  return 'bodice';
}

function makeSkeletonFrame(phaseRad: number, prevPhaseRad: number, walking: boolean): SkeletonColliderFrame {
  const swayX = walking ? Math.sin(phaseRad) * 0.018 : 0;
  const prevSwayX = walking ? Math.sin(prevPhaseRad) * 0.018 : 0;
  const bobY = walking ? Math.abs(Math.sin(phaseRad)) * 0.014 : 0;
  const prevBobY = walking ? Math.abs(Math.sin(prevPhaseRad)) * 0.014 : 0;
  const yaw = walking ? Math.sin(phaseRad) * 0.065 : 0;
  const prevYaw = walking ? Math.sin(prevPhaseRad) * 0.065 : 0;

  const leftThighZ = walking ? Math.sin(phaseRad) * 0.14 : 0;
  const rightThighZ = -leftThighZ;
  const leftAnkleZ = walking ? Math.sin(phaseRad - 0.35) * 0.24 : 0;
  const rightAnkleZ = walking ? Math.sin(phaseRad + Math.PI - 0.35) * 0.24 : 0;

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
      {
        ax: swayX,
        ay: 0.85 + bobY,
        az: 0,
        bx: swayX,
        by: 1.04 + bobY,
        bz: 0,
        radius: 0.146,
        radiusB: 0.106,
        kind: 'torso',
        side: 'center'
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
        kind: 'torso',
        side: 'center'
      },
      {
        ax: swayX * 0.5,
        ay: 1.37 + bobY,
        az: 0,
        bx: swayX + 0.175,
        by: 1.36 + bobY,
        bz: 0,
        radius: 0.052,
        radiusB: 0.044,
        kind: 'torso',
        side: 'left'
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
        kind: 'torso',
        side: 'right'
      },
      {
        ax: swayX + 0.088,
        ay: 0.84 + bobY,
        az: 0,
        bx: swayX + 0.082,
        by: 0.49 + bobY,
        bz: leftThighZ,
        radius: 0.078,
        radiusB: 0.056,
        kind: 'leg',
        side: 'left'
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
        kind: 'leg',
        side: 'left'
      },
      {
        ax: swayX - 0.088,
        ay: 0.84 + bobY,
        az: 0,
        bx: swayX - 0.082,
        by: 0.49 + bobY,
        bz: rightThighZ,
        radius: 0.078,
        radiusB: 0.056,
        kind: 'leg',
        side: 'right'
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
        kind: 'leg',
        side: 'right'
      },
      {
        ax: swayX + 0.18,
        ay: 1.38 + bobY,
        az: 0,
        bx: swayX + 0.23,
        by: 1.04 + bobY,
        bz: rightThighZ * 0.65,
        radius: 0.044,
        radiusB: 0.036,
        kind: 'arm',
        side: 'left'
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
        kind: 'arm',
        side: 'right'
      }
    ]
  };
}

interface StabilityMetrics {
  readonly rmsMm: number;
  readonly rmsAccelMm: number;
  readonly oscRatio: number;
  readonly nanCount: number;
}

function measureWindowStability(
  kernel: ClothSimKernel,
  totalFrames: number,
  measureStart: number,
  walking: boolean
): StabilityMetrics {
  let prevPos: Float32Array | null = null;
  let prevVel: Float32Array | null = null;
  let rmsSumSq = 0;
  let rmsSamples = 0;
  let accelSumSq = 0;
  let accelSamples = 0;
  let oscCount = 0;
  let oscChecked = 0;
  let nanCount = 0;

  for (let f = 1; f <= totalFrames; f++) {
    const phase = (f / 40) * Math.PI * 2;
    const prevPhase = ((f - 1) / 40) * Math.PI * 2;
    kernel.setSkeletonColliders(makeSkeletonFrame(phase, prevPhase, walking));
    const frame = kernel.step(1, 1 / 60);
    assert.ok(frame, `Frame ${f} returned null`);
    const pos = frame.positions;
    const nVerts = Math.floor(pos.length / 3);

    for (let i = 0; i < pos.length; i++) {
      if (!Number.isFinite(pos[i])) nanCount++;
    }

    if (f >= measureStart && prevPos) {
      const curVel = new Float32Array(pos.length);
      for (let v = 0; v < nVerts; v++) {
        const i3 = v * 3;
        const dx = pos[i3] - prevPos[i3];
        const dy = pos[i3 + 1] - prevPos[i3 + 1];
        const dz = pos[i3 + 2] - prevPos[i3 + 2];
        curVel[i3] = dx;
        curVel[i3 + 1] = dy;
        curVel[i3 + 2] = dz;
        const dSq = dx * dx + dy * dy + dz * dz;
        rmsSumSq += dSq;
        rmsSamples++;

        if (prevVel) {
          const pdx = prevVel[i3];
          const pdy = prevVel[i3 + 1];
          const pdz = prevVel[i3 + 2];
          const ax = dx - pdx;
          const ay = dy - pdy;
          const az = dz - pdz;
          accelSumSq += ax * ax + ay * ay + az * az;
          accelSamples++;

          const pSq = pdx * pdx + pdy * pdy + pdz * pdz;
          // Count true back-and-forth chatter reversals above 0.45mm/frame
          if (dSq > 0.00045 * 0.00045 && pSq > 0.00045 * 0.00045) {
            const dot = dx * pdx + dy * pdy + dz * pdz;
            const cos = dot / Math.sqrt(dSq * pSq);
            if (cos < -0.55) {
              oscCount++;
            }
          }
          oscChecked++;
        }
      }
      prevVel = curVel;
    }
    prevPos = new Float32Array(pos);
  }

  return {
    rmsMm: Math.sqrt(rmsSumSq / Math.max(1, rmsSamples)) * 1000,
    rmsAccelMm: Math.sqrt(accelSumSq / Math.max(1, accelSamples)) * 1000,
    oscRatio: oscCount / Math.max(1, oscChecked),
    nanCount
  };
}

test('All 26 catalog garments settle stably in TAILORED_STAND with zero NaNs and no flicker', () => {
  assert.ok(GARMENT_ARCHETYPE_CATALOG.length >= 26, `Expected >=26 catalog garments, got ${GARMENT_ARCHETYPE_CATALOG.length}`);
  const failures: string[] = [];

  for (const meta of GARMENT_ARCHETYPE_CATALOG) {
    const doc = buildTailored2DPatternDocument(meta.id, STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const fabric = getSimulationFabricById(meta.defaultFabricId) ?? getSimulationFabricById('cotton-poplin')!;
    const kernel = new ClothSimKernel();
    kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: mapCatalogCategory(meta.category),
        silhouette: meta.id,
        measurements: STUDIO_MEASUREMENTS,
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
    const stats = measureWindowStability(kernel, 78, 65, false);
    if (stats.nanCount > 0 || stats.rmsMm >= 1.65 || stats.oscRatio >= 0.04) {
      failures.push(
        `${meta.id}: nan=${stats.nanCount} rms=${stats.rmsMm.toFixed(3)}mm osc=${(stats.oscRatio * 100).toFixed(2)}%`
      );
    }
  }

  assert.equal(failures.length, 0, `Standing stability failures:\n${failures.join('\n')}`);
});

test('Articulated and bifurcated garments stay flicker-free during CATWALK_WALK stride', () => {
  const walkingIds: Exclude<GarmentArchetypeId, 'auto'>[] = [
    'boxer-briefs',
    'bralette-briefs',
    'tailored-pants',
    'selvedge-jeans',
    'joggers',
    'seroual-chelka',
    'sweatshirt',
    'crew-tshirt',
    'cropped-top',
    'atelier-dress',
    'bodysuit-base',
    'tailored-suit'
  ];
  const failures: string[] = [];

  for (const id of walkingIds) {
    const meta = GARMENT_ARCHETYPE_CATALOG.find(m => m.id === id);
    assert.ok(meta, `Missing catalog entry for ${id}`);
    const doc = buildTailored2DPatternDocument(id, STUDIO_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const fabric = getSimulationFabricById(meta.defaultFabricId) ?? getSimulationFabricById('cotton-poplin')!;
    const kernel = new ClothSimKernel();
    kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: mapCatalogCategory(meta.category),
        silhouette: id,
        measurements: STUDIO_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        poseId: 'CATWALK_WALK',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 22,
        pattern2DDocument: doc
      },
      []
    );
    const stats = measureWindowStability(kernel, 64, 48, true);
    if (stats.nanCount > 0 || stats.rmsAccelMm >= 6.0 || stats.oscRatio >= 0.03) {
      failures.push(
        `${id}: nan=${stats.nanCount} rms=${stats.rmsMm.toFixed(3)}mm accel=${stats.rmsAccelMm.toFixed(3)}mm osc=${(stats.oscRatio * 100).toFixed(2)}%`
      );
    }
  }

  assert.equal(failures.length, 0, `Walking stability failures:\n${failures.join('\n')}`);
});

test('Multi-layer outfit (L0 Boxer-Briefs + L1 Sweatshirt) remains stable standing and walking', () => {
  const layers: EquippedGarmentLayer[] = [
    {
      instanceId: 'l0-boxers',
      archetypeId: 'boxer-briefs',
      label: 'L0 Boxer-Briefs',
      layerIndex: 0,
      fabricId: 'rib-knit-2x2',
      colorHex: '#2C3E50'
    },
    {
      instanceId: 'l1-sweat',
      archetypeId: 'sweatshirt',
      label: 'L1 Sweatshirt',
      layerIndex: 1,
      fabricId: 'heavy-fleece',
      colorHex: '#D8CFC4'
    }
  ];

  const multiDoc = composeMultiGarmentPatternDocument(
    layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const fabric = getSimulationFabricById('heavy-fleece') ?? getSimulationFabricById('cotton-poplin')!;

  const standKernel = new ClothSimKernel();
  standKernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'dress',
      silhouette: 'sweatshirt',
      measurements: STUDIO_MEASUREMENTS,
      fabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 6,
      gravityY: -9.81,
      particleDistanceMm: 22,
      pattern2DDocument: multiDoc
    },
    []
  );
  const standStats = measureWindowStability(standKernel, 78, 65, false);
  assert.equal(standStats.nanCount, 0);
  assert.ok(
    standStats.rmsMm < 1.5 && standStats.oscRatio < 0.03,
    `Multi-layer standing unstable: rms=${standStats.rmsMm.toFixed(3)}mm osc=${(standStats.oscRatio * 100).toFixed(2)}%`
  );

  const walkKernel = new ClothSimKernel();
  walkKernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'dress',
      silhouette: 'sweatshirt',
      measurements: STUDIO_MEASUREMENTS,
      fabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'CATWALK_WALK',
      substeps: 6,
      gravityY: -9.81,
      particleDistanceMm: 22,
      pattern2DDocument: multiDoc
    },
    []
  );
  const walkStats = measureWindowStability(walkKernel, 64, 48, true);
  assert.equal(walkStats.nanCount, 0);
  assert.ok(
    walkStats.rmsAccelMm < 3.5 && walkStats.oscRatio < 0.03,
    `Multi-layer walking unstable: rms=${walkStats.rmsMm.toFixed(3)}mm accel=${walkStats.rmsAccelMm.toFixed(3)}mm osc=${(walkStats.oscRatio * 100).toFixed(2)}%`
  );
});

test('Wrinkle-field nematic principal compression direction is continuous across ±π/2 branch cut', () => {
  // 3x3 regular grid spanning [0, 0.2] x [0, 0.2] in XY with Z=0
  const nx = 4;
  const ny = 4;
  const nVerts = nx * ny;
  const restPos = new Float32Array(nVerts * 3);
  const uvs = new Float32Array(nVerts * 2);
  const normals = new Float32Array(nVerts * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      restPos[idx * 3] = (i / (nx - 1)) * 0.2;
      restPos[idx * 3 + 1] = (j / (ny - 1)) * 0.2;
      restPos[idx * 3 + 2] = 0;
      uvs[idx * 2] = i / (nx - 1);
      uvs[idx * 2 + 1] = j / (ny - 1);
      normals[idx * 3 + 2] = 1;
    }
  }
  const indicesList: number[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indicesList.push(a, b, d, a, d, c);
    }
  }
  const indices = new Uint32Array(indicesList);
  const subStencil = buildLoopSubdivStencil(nVerts, indices, uvs);
  const subBufsA = allocateLoopSubdivBuffers(subStencil);
  const subBufsB = allocateLoopSubdivBuffers(subStencil);
  const wrinkleStencil = buildWrinkleFieldStencil(restPos, indices, uvs, subStencil);

  // Compress vertically by 8% with tiny straddling shear across atan2(0, -1) branch cut
  const makeStraddlingPose = (flipSign: number) => {
    const p = new Float32Array(restPos.length);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const x0 = restPos[idx * 3];
        const y0 = restPos[idx * 3 + 1];
        const shear = (i < 2 ? -1e-6 : 1e-6) * flipSign;
        p[idx * 3] = x0 + y0 * shear;
        p[idx * 3 + 1] = y0 * 0.92;
        p[idx * 3 + 2] = 0;
      }
    }
    return p;
  };

  const posA = makeStraddlingPose(1);
  const posB = makeStraddlingPose(-1);

  evaluateLoopSubdivSurface(posA, normals, subStencil, subBufsA, 0.85, 0.22);
  evaluateWrinkleAndCreviceField(posA, wrinkleStencil, subStencil, subBufsA, {
    wavelengthM: 0.05,
    maxAmplitudeM: 0.004,
    wrinkleIntensity: 0.9,
    creviceAoStrength: 0.0
  });

  evaluateLoopSubdivSurface(posB, normals, subStencil, subBufsB, 0.85, 0.22);
  evaluateWrinkleAndCreviceField(posB, wrinkleStencil, subStencil, subBufsB, {
    wavelengthM: 0.05,
    maxAmplitudeM: 0.004,
    wrinkleIntensity: 0.9,
    creviceAoStrength: 0.0
  });

  let maxJumpMm = 0;
  for (let i = 0; i < subBufsA.positions.length; i += 3) {
    const d = Math.hypot(
      subBufsA.positions[i] - subBufsB.positions[i],
      subBufsA.positions[i + 1] - subBufsB.positions[i + 1],
      subBufsA.positions[i + 2] - subBufsB.positions[i + 2]
    ) * 1000;
    if (d > maxJumpMm) maxJumpMm = d;
  }

  assert.ok(
    maxJumpMm < 0.05,
    `Wrinkle nematic branch-cut discontinuity detected: maxJump=${maxJumpMm.toFixed(4)}mm`
  );
});
