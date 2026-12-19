/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAKE_DURATION_PRESETS_SEC,
  BAKE_MAX_FRAMES,
  ClothBakeCache,
  clampBakeSettings,
  framesForBakeDuration
} from '../runtime/cloth-bake-cache';
import {
  composeMultiGarmentPatternDocument
} from '../runtime/pattern-2d-cad-engine';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_WIND_CONFIG,
  type EquippedGarmentLayer,
  type GarmentLayerPhysicsSpec
} from '../ports/simulation-ports';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import type { BodyMeasurements } from '../../../types';

const BASE_MEASUREMENTS: BodyMeasurements = {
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

test('Extended bake capacity supports 60s @ 60fps (3600 frames) and Loop / Ping-Pong / Once playback modes', () => {
  assert.equal(BAKE_MAX_FRAMES, 3600);
  assert.deepEqual(BAKE_DURATION_PRESETS_SEC, [3, 6, 10, 15, 30, 60]);
  assert.equal(framesForBakeDuration(60, 60), 3600);
  assert.equal(framesForBakeDuration(30, 30), 900);
  assert.equal(framesForBakeDuration(120, 30), 3600);
  assert.equal(clampBakeSettings({ frameCount: 3600, fps: 60 }).frameCount, 3600);
  assert.equal(clampBakeSettings({ frameCount: 99999, fps: 60 }).frameCount, 3600);

  const cache = new ClothBakeCache();
  cache.beginRecording({
    fps: 30,
    avatarPresetId: 'aria-real-female',
    avatarMotionClip: 'runway-walk',
    poseId: 'TAILORED_STAND'
  });

  // Record 5 synthetic frames where vertex 0 moves linearly from x=0 to x=4
  for (let f = 0; f <= 4; f++) {
    cache.appendFrame(
      new Float32Array([f, 1, 0]),
      new Float32Array([0, 0, 1]),
      f / 5,
      f * 0.5,
      1.2
    );
  }

  // Loop mode wraps past maxIdx (4): frame 5 -> 1
  const loopSample = cache.sampleAtFrameFloat(5, 'loop');
  assert.ok(loopSample);
  assert.ok(Math.abs(loopSample.positions[0] - 1) < 1e-4);

  // Ping-pong mode reverses cleanly past maxIdx (4): frame 5 -> 3, frame 6.5 -> 1.5
  const pingForward = cache.sampleAtFrameFloat(2.5, 'pingpong');
  assert.ok(pingForward);
  assert.ok(Math.abs(pingForward.positions[0] - 2.5) < 1e-4);

  const pingReverse = cache.sampleAtFrameFloat(5, 'pingpong');
  assert.ok(pingReverse);
  assert.ok(Math.abs(pingReverse.positions[0] - 3) < 1e-4);

  const pingReverseMid = cache.sampleAtFrameFloat(6.5, 'pingpong');
  assert.ok(pingReverseMid);
  assert.ok(Math.abs(pingReverseMid.positions[0] - 1.5) < 1e-4);

  // Once mode clamps at final frame (4)
  const onceSample = cache.sampleAtFrameFloat(9.2, 'once');
  assert.ok(onceSample);
  assert.equal(onceSample.frameIndex, 4);
  assert.ok(Math.abs(onceSample.positions[0] - 4) < 1e-4);
});

test('Per-garment construction overrides modify only the targeted garment layer in multi-garment composition', () => {
  const baseLayers: EquippedGarmentLayer[] = [
    {
      instanceId: 'layer-bra',
      archetypeId: 'bralette-briefs',
      label: 'Bralette & Briefs',
      layerIndex: 0,
      fabricId: 'rib-knit-2x2'
    },
    {
      instanceId: 'layer-skirt',
      archetypeId: 'midi-skirt',
      label: 'Midi Skirt',
      layerIndex: 1,
      fabricId: 'silk-chiffon'
    }
  ];

  const modifiedLayers: EquippedGarmentLayer[] = [
    baseLayers[0],
    {
      ...baseLayers[1],
      construction: {
        hemDeltaCm: 18,
        flareScale: 1.45
      }
    }
  ];

  const baseDoc = composeMultiGarmentPatternDocument(
    baseLayers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const modDoc = composeMultiGarmentPatternDocument(
    modifiedLayers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const getLayerBoundingHeight = (
    doc: typeof baseDoc,
    instanceId: string
  ): { totalHeight: number; totalWidth: number; count: number } => {
    const pieces = doc.pieces.filter(p => p.garmentInstanceId === instanceId);
    let totalHeight = 0;
    let totalWidth = 0;
    for (const p of pieces) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const pt of p.vertices) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      totalWidth += maxX - minX;
      totalHeight += maxY - minY;
    }
    return { totalHeight, totalWidth, count: pieces.length };
  };

  const baseBra = getLayerBoundingHeight(baseDoc, 'layer-bra');
  const modBra = getLayerBoundingHeight(modDoc, 'layer-bra');
  assert.ok(baseBra.count >= 2, 'Expected bralette pieces tagged with layer-bra');
  assert.ok(
    Math.abs(baseBra.totalHeight - modBra.totalHeight) < 1e-4 &&
      Math.abs(baseBra.totalWidth - modBra.totalWidth) < 1e-4,
    'Editing outer skirt construction must not change inner bralette pattern dimensions'
  );

  const baseSkirt = getLayerBoundingHeight(baseDoc, 'layer-skirt');
  const modSkirt = getLayerBoundingHeight(modDoc, 'layer-skirt');
  assert.ok(baseSkirt.count >= 2, 'Expected skirt pieces tagged with layer-skirt');
  assert.ok(
    modSkirt.totalHeight > baseSkirt.totalHeight + 20,
    `Expected +18cm hem delta to lengthen skirt pieces (base=${baseSkirt.totalHeight.toFixed(1)}, mod=${modSkirt.totalHeight.toFixed(1)})`
  );
  assert.ok(
    modSkirt.totalWidth > baseSkirt.totalWidth + 10,
    `Expected 1.45x flareScale to widen skirt pieces (base=${baseSkirt.totalWidth.toFixed(1)}, mod=${modSkirt.totalWidth.toFixed(1)})`
  );
});

test('ClothSimKernel enforces independent per-garment freeze and per-garment fabric physics', () => {
  const layers: EquippedGarmentLayer[] = [
    {
      instanceId: 'layer-bra',
      archetypeId: 'bralette-briefs',
      label: 'Bralette & Briefs',
      layerIndex: 0,
      fabricId: 'rib-knit-2x2'
    },
    {
      instanceId: 'layer-dress',
      archetypeId: 'midi-skirt',
      label: 'Midi Skirt',
      layerIndex: 1,
      fabricId: 'silk-chiffon'
    }
  ];

  const doc = composeMultiGarmentPatternDocument(
    layers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const ribKnit = getSimulationFabricById('rib-knit-2x2')!;
  const chiffon = getSimulationFabricById('silk-chiffon')!;
  const leather = getSimulationFabricById('lambskin-leather')!;

  const runWithSkirtFabric = (
    skirtFabric: typeof chiffon,
    freezeBra: boolean,
    windSpeed: number
  ) => {
    const kernel = new ClothSimKernel();
    const specs: GarmentLayerPhysicsSpec[] = [
      {
        instanceId: 'layer-bra',
        layerIndex: 0,
        fabric: ribKnit,
        frozen: freezeBra,
        visible: true
      },
      {
        instanceId: 'layer-dress',
        layerIndex: 1,
        fabric: skirtFabric,
        frozen: false,
        visible: true
      }
    ];
    const init = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'skirt',
        silhouette: 'midi-skirt',
        measurements: BASE_MEASUREMENTS,
        fabric: skirtFabric,
        pieces: [],
        meshSource: 'baseline',
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 24,
        pattern2DDocument: doc,
        garmentLayerPhysics: specs
      },
      []
    );
    kernel.setWind({
      ...DEFAULT_WIND_CONFIG,
      enabled: windSpeed > 0,
      speedMps: windSpeed,
      azimuthDeg: 90,
      turbulence: 0.15,
      mode: 'steady'
    });

    const initPos = new Float32Array(init.positions);
    let lastPos = init.positions;
    for (let f = 0; f < 45; f++) {
      const frame = kernel.step(1, 1 / 60);
      assert.ok(frame);
      lastPos = frame.positions;
    }

    const measureLayerDisp = (instanceId: string) => {
      const panels = (init.panels ?? []).filter(p => p.garmentInstanceId === instanceId);
      let maxDisp = 0;
      let meanDisp = 0;
      let cnt = 0;
      for (const panel of panels) {
        for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) {
          const dx = lastPos[v * 3] - initPos[v * 3];
          const dy = lastPos[v * 3 + 1] - initPos[v * 3 + 1];
          const dz = lastPos[v * 3 + 2] - initPos[v * 3 + 2];
          const d = Math.hypot(dx, dy, dz);
          if (d > maxDisp) maxDisp = d;
          meanDisp += d;
          cnt++;
        }
      }
      return { maxDisp, meanDisp: cnt > 0 ? meanDisp / cnt : 0, cnt };
    };

    return {
      bra: measureLayerDisp('layer-bra'),
      skirt: measureLayerDisp('layer-dress')
    };
  };

  // 1) Frozen inner layer stays pinned at 0.0000m while unfrozen outer skirt drapes under wind
  const frozenRun = runWithSkirtFabric(chiffon, true, 12);
  assert.ok(frozenRun.bra.cnt > 10 && frozenRun.skirt.cnt > 20);
  assert.ok(
    frozenRun.bra.maxDisp < 1e-5,
    `Frozen garment layer moved! maxDisp=${frozenRun.bra.maxDisp}`
  );
  assert.ok(
    frozenRun.skirt.meanDisp > 0.015,
    `Unfrozen outer skirt should drape & billow freely (meanDisp=${frozenRun.skirt.meanDisp.toFixed(4)}m)`
  );

  // 2) Switching ONLY outer skirt from silk-chiffon to heavy lambskin-leather drastically changes skirt wind deflection
  const leatherRun = runWithSkirtFabric(leather, true, 12);
  assert.ok(
    frozenRun.skirt.meanDisp > leatherRun.skirt.meanDisp * 1.25,
    `Chiffon skirt should billow noticeably more than Lambskin Leather under 12 m/s wind (chiffon=${frozenRun.skirt.meanDisp.toFixed(4)}m, leather=${leatherRun.skirt.meanDisp.toFixed(4)}m)`
  );
});

test('5-mode 3D aerodynamic wind creates distinct updraft lift, vortex swirl, and storm deflection', () => {
  const layers: EquippedGarmentLayer[] = [
    {
      instanceId: 'layer-skirt',
      archetypeId: 'midi-skirt',
      label: 'Midi Skirt',
      layerIndex: 0,
      fabricId: 'silk-chiffon'
    }
  ];
  const doc = composeMultiGarmentPatternDocument(
    layers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const chiffon = getSimulationFabricById('silk-chiffon')!;

  const runWindMode = (windPatch: Partial<typeof DEFAULT_WIND_CONFIG>) => {
    const kernel = new ClothSimKernel();
    const init = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: 'skirt',
        silhouette: 'midi-skirt',
        measurements: BASE_MEASUREMENTS,
        fabric: chiffon,
        pieces: [],
        meshSource: 'baseline',
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        poseId: 'TAILORED_STAND',
        substeps: 6,
        gravityY: -9.81,
        particleDistanceMm: 26,
        pattern2DDocument: doc
      },
      []
    );
    kernel.setWind({
      ...DEFAULT_WIND_CONFIG,
      ...windPatch
    });
    const initPos = new Float32Array(init.positions);
    let lastPos = init.positions;
    for (let f = 0; f < 55; f++) {
      const frame = kernel.step(1, 1 / 60);
      assert.ok(frame);
      lastPos = frame.positions;
    }

    let meanY = 0;
    let meanXZDisp = 0;
    let minY = Infinity;
    const count = lastPos.length / 3;
    for (let i = 0; i < count; i++) {
      const y = lastPos[i * 3 + 1];
      meanY += y;
      if (y < minY) minY = y;
      meanXZDisp += Math.hypot(
        lastPos[i * 3] - initPos[i * 3],
        lastPos[i * 3 + 2] - initPos[i * 3 + 2]
      );
    }
    return {
      meanY: meanY / count,
      minY,
      meanXZDisp: meanXZDisp / count
    };
  };

  const calm = runWindMode({ enabled: false, speedMps: 0, mode: 'steady' });
  const gentle = runWindMode({ enabled: true, speedMps: 4, azimuthDeg: 90, mode: 'steady' });
  const storm = runWindMode({ enabled: true, speedMps: 26, azimuthDeg: 90, mode: 'gusting', gustStrength: 0.75 });
  const updraft = runWindMode({ enabled: true, speedMps: 18, elevationDeg: 45, mode: 'updraft' });
  const vortex = runWindMode({ enabled: true, speedMps: 16, mode: 'vortex', turbulence: 0.55 });

  assert.ok(
    updraft.meanY > calm.meanY + 0.015,
    `Updraft wind must lift skirt hem higher than calm gravity (updraftY=${updraft.meanY.toFixed(4)}, calmY=${calm.meanY.toFixed(4)})`
  );
  assert.ok(
    storm.meanXZDisp > gentle.meanXZDisp * 1.4,
    `26 m/s storm gale must deflect cloth far more than 4 m/s breeze (storm=${storm.meanXZDisp.toFixed(4)}m, gentle=${gentle.meanXZDisp.toFixed(4)}m)`
  );
  assert.ok(
    vortex.meanXZDisp > calm.meanXZDisp + 0.02,
    `Vortex mode must swirl cloth laterally beyond calm rest (vortex=${vortex.meanXZDisp.toFixed(4)}m, calm=${calm.meanXZDisp.toFixed(4)}m)`
  );
});
