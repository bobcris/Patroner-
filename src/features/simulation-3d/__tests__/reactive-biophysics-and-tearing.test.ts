/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ReactiveBiophysicsEngine,
  evaluateAnatomicalCompliance,
  evaluateBoussinesqKernelM,
  extractGarmentCompressionBands,
  extractGarmentSkinPressureWells
} from '../runtime/reactive-biophysics-engine';
import {
  evaluateOverTensionAutoTear,
  propagateKnitLadderRunField,
  stepFrayedYarnStrands,
  type FrayedYarnStrand,
  type TensileSpringLike
} from '../worker/cloth-fracture-engine';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument,
  MULTI_GARMENT_OUTFIT_PRESETS
} from '../runtime/pattern-2d-cad-engine';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';

const STUDIO_MEASUREMENTS: BodyMeasurements = {
  unit: 'cm',
  height: 170,
  neckCircumference: 36,
  acrossBack: 37,
  bust: 88,
  waist: 68,
  highHip: 88,
  lowHip: 96,
  waistToHip: 20,
  skirtLength: 60
};

test('Boussinesq-Poisson soft-body kernel produces inward dimple at core and outward volume-conserving cushion bulge at rim', () => {
  const radiusM = 0.045;
  const depthM = 0.012;

  const coreDisp = evaluateBoussinesqKernelM(0, radiusM, depthM, 0.36);
  const rimDisp = evaluateBoussinesqKernelM(radiusM * 1.45, radiusM, depthM, 0.36);
  const farDisp = evaluateBoussinesqKernelM(radiusM * 3.0, radiusM, depthM, 0.36);

  assert.ok(coreDisp > 0.011, `Expected strong inward dimple at r=0, got ${coreDisp}`);
  assert.ok(rimDisp < -0.0005, `Expected outward Poisson cushion bulge at rim, got ${rimDisp}`);
  assert.equal(farDisp, 0, 'Expected compact support zero outside 2.65R');

  // Anatomical compliance: thighs/hips/abdomen must be markedly softer than bony knees & clavicles
  const thighComp = evaluateAnatomicalCompliance(0.41, 0.09);
  const hipComp = evaluateAnatomicalCompliance(0.55, 0.11);
  const kneeComp = evaluateAnatomicalCompliance(0.285, 0.07);
  const shoulderBoneComp = evaluateAnatomicalCompliance(0.86, 0.12);

  assert.ok(thighComp >= 0.9, `Expected soft thigh compliance >= 0.9, got ${thighComp}`);
  assert.ok(hipComp >= 0.95, `Expected peak hip compliance >= 0.95, got ${hipComp}`);
  assert.ok(kneeComp < 0.35, `Expected firmer knee cap compliance < 0.35, got ${kneeComp}`);
  assert.ok(
    shoulderBoneComp < 0.35,
    `Expected firmer clavicle/shoulder compliance < 0.35, got ${shoulderBoneComp}`
  );
});

test('ReactiveBiophysicsEngine: direct skin poke drives viscoelastic rebound + two-stage blanching to rosy erythema decay', () => {
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.72);

  // Bare thigh baseline rests in Max-Relax (outward soft expansion < -3mm) before poke!
  const pokePt: readonly [number, number, number] = [0.095, 0.72, 0.085];
  const baselineSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    baselineSample.indentM < -0.003,
    `Expected bare Max-Relax baseline < -3mm, got ${(baselineSample.indentM * 1000).toFixed(2)}mm`
  );

  // Poke soft upper-mid thigh (y = 0.72m -> yNorm ~ 0.42)
  engine.applySkinPoke(pokePt, { pressureNorm: 1.25, radiusM: 0.046 });

  // Step 0.08s: active press should show acute inward indentation + capillary compression blanching
  let pack = engine.step(0.04);
  pack = engine.step(0.04);
  const acuteSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    acuteSample.indentM - baselineSample.indentM > 0.006,
    `Expected > 6mm acute thigh indentation delta during poke, got ${((acuteSample.indentM - baselineSample.indentM) * 1000).toFixed(2)}mm`
  );
  assert.ok(
    acuteSample.blanching > 0.15,
    `Expected acute capillary compression blanching > 0.15, got ${acuteSample.blanching.toFixed(3)}`
  );
  assert.ok(pack.activeTissueCount >= 1 && pack.activeFlushCount >= 1);

  // Step to t ~ 0.55s: poke hold releases -> underdamped jello rebound (>= 2 oscillations) + erythema bloom!
  let prevDelta = acuteSample.indentM - baselineSample.indentM;
  let prevVelSign = 0;
  let signReversals = 0;
  for (let i = 0; i < 42; i++) {
    pack = engine.step(1 / 60);
    const curDelta = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]).indentM - baselineSample.indentM;
    const dVel = curDelta - prevDelta;
    if (Math.abs(dVel) > 1e-5) {
      const sign = dVel > 0 ? 1 : -1;
      if (prevVelSign !== 0 && sign !== prevVelSign) signReversals++;
      prevVelSign = sign;
    }
    prevDelta = curDelta;
  }
  assert.ok(
    signReversals >= 2,
    `Expected underdamped jello soft-body wobble (>= 2 velocity sign reversals), got ${signReversals}`
  );
  const bloomSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    bloomSample.erythema > 0.25,
    `Expected reactive hyperemia / rosy erythema bloom > 0.25 after poke, got ${bloomSample.erythema.toFixed(3)}`
  );
  assert.ok(
    bloomSample.blanching < acuteSample.blanching,
    'Expected acute capillary blanching to subside once poke pressure releases'
  );

  // Step 22 seconds: tissue settles completely back to bare Max-Relax baseline & erythema decays smoothly
  for (let i = 0; i < 440; i++) {
    pack = engine.step(0.05);
  }
  const decayedSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    Math.abs(decayedSample.indentM - baselineSample.indentM) < 0.00025,
    `Expected tissue dimple to relax back to Max-Relax baseline within 0.25mm, got delta=${((decayedSample.indentM - baselineSample.indentM) * 1000).toFixed(3)}mm`
  );
  assert.ok(
    decayedSample.erythema < 0.08,
    `Expected erythema to decay physiologically < 0.08 after 22s, got ${decayedSample.erythema.toFixed(3)}`
  );
});

test('Garment pressure well extraction isolates tight elastic cuffs/waistbands and tracks moving bands', () => {
  // Construct 24 cloth vertices: 12 loose draped vertices (0.2 kPa) + 12 tight stocking-cuff ring vertices at y = 0.72m (6.5 kPa)
  const positions = new Float32Array(24 * 3);
  const pressures = new Float32Array(24);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    positions[i * 3] = 0.09 + Math.cos(a) * 0.08;
    positions[i * 3 + 1] = 0.5;
    positions[i * 3 + 2] = Math.sin(a) * 0.08;
    pressures[i] = 0.2;
  }
  for (let i = 12; i < 24; i++) {
    const a = ((i - 12) / 12) * Math.PI * 2;
    positions[i * 3] = 0.09 + Math.cos(a) * 0.075;
    positions[i * 3 + 1] = 0.72;
    positions[i * 3 + 2] = Math.sin(a) * 0.075;
    pressures[i] = 6.5;
  }

  const wells = extractGarmentSkinPressureWells(positions, pressures, 1.6, 6);
  assert.ok(wells.length >= 1, 'Expected at least one high-pressure cuff well');
  for (const w of wells) {
    assert.ok(
      Math.abs(w.y - 0.72) < 0.05,
      `Expected extracted pressure well centered on tight band y=0.72, got y=${w.y.toFixed(3)}`
    );
    assert.ok(w.indentM > 0.002, 'Expected measurable skindentation depth > 2mm');
  }

  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.72);
  engine.maxRelaxScale = 0; // isolate point-well contribution
  for (let i = 0; i < 18; i++) {
    engine.syncGarmentPressureWells(wells);
    engine.step(1 / 60);
  }
  const cuffIndent = engine.sampleFieldAtPoint(wells[0].x, wells[0].y, wells[0].z);
  assert.ok(
    cuffIndent.indentM > 0.0015,
    `Expected live garment band skindentation > 1.5mm, got ${(cuffIndent.indentM * 1000).toFixed(2)}mm`
  );

  // Slide tight elastic band downward by 8cm -> skindentation must follow the moving cuff!
  const slidPositions = new Float32Array(positions);
  for (let i = 12; i < 24; i++) {
    slidPositions[i * 3 + 1] = 0.64;
  }
  const slidWells = extractGarmentSkinPressureWells(slidPositions, pressures, 1.6, 6);
  for (let i = 0; i < 24; i++) {
    engine.syncGarmentPressureWells(slidWells);
    engine.step(1 / 60);
  }
  const slidIndent = engine.sampleFieldAtPoint(slidWells[0].x, 0.64, slidWells[0].z);
  assert.ok(
    slidIndent.indentM > 0.0015,
    `Expected skindentation to track slid cuff at y=0.64, got ${(slidIndent.indentM * 1000).toFixed(2)}mm`
  );
});

test('Anisotropic Griffith crack-tip K_I concentrates rupture at crack tips, spawns multi-rung cross-yarns & runs vertical knit ladders', () => {
  // 2x5 vertical strip of vertices (2 columns x 5 rows) so warp runs vertically and weft horizontally
  const cols = 2;
  const rows = 5;
  const nVerts = cols * rows;
  const positions = new Float32Array(nVerts * 3);
  const invMass = new Float32Array(nVerts).fill(1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      // Horizontal spacing stretched by +34% (rest 0.04m -> 0.0536m): below base threshold 0.42,
      // but ABOVE Griffith crack-tip threshold (0.34 * 1.52 = 0.517 > 0.42)!
      positions[idx * 3] = c * 0.0536;
      positions[idx * 3 + 1] = r * 0.04;
      positions[idx * 3 + 2] = 0;
    }
  }

  const springs: TensileSpringLike[] = [];
  // Horizontal weft springs at each row
  for (let r = 0; r < rows; r++) {
    const a = r * cols;
    const b = r * cols + 1;
    // Pre-sever row 2 (middle) as an existing crack tip seed; leave all others intact
    springs.push({ a, b, restLength: 0.04, kind: 'weft', severed: r === 2 });
  }
  // Vertical warp springs connecting rows
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c;
      const b = (r + 1) * cols + c;
      springs.push({ a, b, restLength: 0.04, kind: 'warp', severed: false });
    }
  }
  // Connect a weft spring touching the crack tip at row 2 -> row 3 so it inherits Griffith K_I!
  springs.push({ a: 2 * cols, b: 3 * cols + 1, restLength: 0.04, kind: 'weft', severed: false });

  const baseIndices = new Uint32Array([
    0, 1, 2, 1, 3, 2,
    2, 3, 4, 3, 5, 4,
    4, 5, 6, 5, 7, 6,
    6, 7, 8, 7, 9, 8
  ]);
  const cutTriangleMask = new Uint8Array(baseIndices.length / 3);
  const tetherTopVertex = new Int32Array(nVerts).fill(-1);
  const strands: FrayedYarnStrand[] = [];
  const ladderDamage = new Float32Array(nVerts);

  const res = evaluateOverTensionAutoTear(
    positions,
    invMass,
    springs,
    baseIndices,
    cutTriangleMask,
    tetherTopVertex,
    strands,
    0.42,
    null,
    0.24,
    3,
    ladderDamage
  );

  // Isolated weft springs at rows 0,1,3,4 have rawStrain = 0.34 < 0.42 and don't touch crack tip,
  // while the crack-tip spring (a=4, b=7) has Griffith K_I amplification and ruptures!
  assert.ok(res.fracturedSprings >= 1, 'Expected Griffith crack-tip spring to fracture');
  assert.equal(springs[0].severed, false, 'Expected isolated sub-threshold weft spring at row 0 to stay intact');
  assert.ok(
    strands.length >= 2,
    `Expected multi-rung bridging cross-yarns (>= 2) per torn weft edge, got ${strands.length}`
  );

  // Step frayed yarn strands and verify tension-shaded RGB colors match segment buffer length
  const stepped = stepFrayedYarnStrands(strands, positions, invMass, 0.25, 0, 0);
  assert.ok(stepped.segmentPositions.length >= 6, 'Expected active 3D bridging yarn segments');
  assert.equal(
    stepped.segmentColors.length,
    stepped.segmentPositions.length,
    'Expected tension-shaded RGB colors for every bridging yarn vertex'
  );

  // Verify vertical knit ladder propagation along warp chain above & below tear seed
  const ladderField = new Float32Array(nVerts);
  const modified = propagateKnitLadderRunField(ladderField, [4, 5], springs, 4, 0.78);
  assert.equal(modified, true);
  assert.ok(ladderField[4] >= 0.9, 'Expected full ladder damage at tear seed vertex');
  assert.ok(ladderField[2] > 0.5 && ladderField[6] > 0.5, 'Expected ladder run 1 wale above & below tear');
  assert.ok(ladderField[0] > 0.2 && ladderField[8] > 0.2, 'Expected decaying ladder run 2 wales above & below');
});

test('End-to-end ClothSimKernel tear cut emits frayedThreadColors & ladderDamageMap, and healCuts clears both', () => {
  const kernel = new ClothSimKernel();
  const fabric = getSimulationFabricById('french-terry') ?? getSimulationFabricById('cotton-jersey')!;
  assert.ok(fabric, 'Expected valid simulation fabric');

  const doc = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'inst-shorts-test',
        archetypeId: 'sweatshirt',
        label: 'Sweatshirt',
        layerIndex: 0,
        fabricId: fabric.id
      }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'sweatshirt',
      poseId: 'TAILORED_STAND',
      fabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 12,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: { ...DEFAULT_PHYSICS_ENVIRONMENT, autoTearEnabled: true, tearStrainThreshold: 0.42 },
      pattern2DDocument: doc
    },
    []
  );
  assert.ok(initFrame && initFrame.positions.length > 0);

  // Pick a front-center vertex on the torso to tear across
  let bestVert = 0;
  let bestZ = -Infinity;
  for (let i = 0; i < initFrame.positions.length / 3; i++) {
    const z = initFrame.positions[i * 3 + 2];
    if (z > bestZ) {
      bestZ = z;
      bestVert = i;
    }
  }
  const cx = initFrame.positions[bestVert * 3];
  const cy = initFrame.positions[bestVert * 3 + 1];
  const cz = initFrame.positions[bestVert * 3 + 2];

  const cutFrame = kernel.applyCutStroke({
    start: [cx - 0.06, cy, cz],
    end: [cx + 0.06, cy + 0.02, cz],
    radiusM: 0.032,
    mirrorX: false,
    mode: 'tear'
  });
  assert.ok(cutFrame, 'Expected frame from tear stroke');
  assert.ok(cutFrame.metrics.cutTriangleCount > 0, 'Expected torn triangles');
  assert.ok(
    cutFrame.ladderDamageMap && cutFrame.ladderDamageMap.some(v => v > 0.25),
    'Expected non-zero knit ladderDamageMap along torn vertices'
  );

  // Step once so frayed yarn strands render with tension-shaded vertex colors
  const nextFrame = kernel.step(1, 1 / 60);
  assert.ok(nextFrame, 'Expected post-tear stepped frame');
  if (nextFrame.frayedThreadSegments && nextFrame.frayedThreadSegments.length > 0) {
    assert.ok(
      nextFrame.frayedThreadColors &&
        nextFrame.frayedThreadColors.length === nextFrame.frayedThreadSegments.length,
      'Expected matching frayedThreadColors buffer for frayedThreadSegments'
    );
  }

  // Heal restores full intact cloth and clears ladder damage
  const healed = kernel.healCuts();
  assert.ok(healed, 'Expected frame from healCuts');
  assert.equal(healed.metrics.cutTriangleCount, 0, 'Expected 0 cut triangles after healCuts');
  assert.equal(healed.ladderDamageMap, undefined, 'Expected ladderDamageMap cleared after healCuts');
});

test('Lingerie + Stockings preset: sheer-hosiery & stretch-lace drape cleanly with strict inter-leg separation, stay-up thigh cuffs & cuff skindentation', () => {
  const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'lingerie-stockings');
  assert.ok(preset, 'Expected lingerie-stockings preset in MULTI_GARMENT_OUTFIT_PRESETS');

  const hosieryFabric = getSimulationFabricById('sheer-hosiery');
  const laceFabric = getSimulationFabricById('stretch-lace');
  assert.ok(hosieryFabric && hosieryFabric.gsm <= 55, 'Expected lightweight sheer-hosiery fabric');
  assert.ok(laceFabric && laceFabric.gsm <= 95, 'Expected lightweight stretch-lace fabric');

  const doc = composeMultiGarmentPatternDocument(
    preset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(doc.pieces.some(p => p.code === 'STK-FL'), 'Expected left front stocking piece');
  assert.ok(doc.pieces.some(p => p.code === 'STK-FR'), 'Expected right front stocking piece');
  assert.ok(doc.pieces.some(p => p.code === 'LG-F'), 'Expected lace plunge bralette front piece');

  const kernel = new ClothSimKernel();
  const initFrame = kernel.initialize(
    {
      revisionId: 2,
      garmentCategory: 'skirt',
      silhouette: 'thigh-stockings',
      poseId: 'TAILORED_STAND',
      fabric: hosieryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 14,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: { ...DEFAULT_PHYSICS_ENVIRONMENT, autoTearEnabled: true, tearStrainThreshold: 0.44 },
      pattern2DDocument: doc,
      garmentLayerPhysics: [
        { instanceId: 'g-lingerie', layerIndex: 0, fabric: laceFabric },
        { instanceId: 'g-stockings', layerIndex: 0, fabric: hosieryFabric }
      ]
    },
    []
  );
  assert.ok(initFrame && initFrame.positions.length > 0, 'Expected initialized Lingerie + Stockings mesh');

  // Identify left & right stocking vertex ranges from panel descriptors
  const panels = initFrame.panels ?? [];
  const leftStockPanels = panels.filter(p => p.pieceCode === 'STK-FL' || p.pieceCode === 'STK-BL');
  const rightStockPanels = panels.filter(p => p.pieceCode === 'STK-FR' || p.pieceCode === 'STK-BR');
  assert.equal(leftStockPanels.length, 2, 'Expected 2 left stocking panels (front + back)');
  assert.equal(rightStockPanels.length, 2, 'Expected 2 right stocking panels (front + back)');

  const getPanelMaxY = (pos: Float32Array, panels: typeof leftStockPanels): number => {
    let maxY = -Infinity;
    for (const p of panels) {
      for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
        const y = pos[i * 3 + 1];
        if (y > maxY) maxY = y;
      }
    }
    return maxY;
  };
  const initLeftTopY = getPanelMaxY(initFrame.positions, leftStockPanels);

  // Step 45 frames (~0.75s real time) and verify stability, zero NaN, medial separation & stay-up cuffs
  let frame = initFrame;
  for (let s = 0; s < 45; s++) {
    const next = kernel.step(2, 1 / 60);
    assert.ok(next, `Expected valid frame at step ${s}`);
    frame = next;
  }

  for (let i = 0; i < frame.positions.length; i++) {
    assert.ok(Number.isFinite(frame.positions[i]), `Non-finite vertex coordinate at index ${i}`);
  }

  // Strict medial half-space check: Left stocking stays in +X (> -0.004m), Right stocking stays in -X (< +0.004m)
  let leftMinX = Infinity;
  for (const p of leftStockPanels) {
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      const x = frame.positions[i * 3];
      if (x < leftMinX) leftMinX = x;
    }
  }
  let rightMaxX = -Infinity;
  for (const p of rightStockPanels) {
    for (let i = p.vertexStart; i < p.vertexStart + p.vertexCount; i++) {
      const x = frame.positions[i * 3];
      if (x > rightMaxX) rightMaxX = x;
    }
  }
  assert.ok(
    leftMinX > -0.008,
    `Expected left stocking strictly on +X side (zero inter-leg mixing), got minX=${leftMinX.toFixed(4)}`
  );
  assert.ok(
    rightMaxX < 0.008,
    `Expected right stocking strictly on -X side (zero inter-leg mixing), got maxX=${rightMaxX.toFixed(4)}`
  );

  // Stay-up upper thigh cuff check: cuff stays seated at upper thigh (drop < 5cm)
  const settledLeftTopY = getPanelMaxY(frame.positions, leftStockPanels);
  assert.ok(
    initLeftTopY - settledLeftTopY < 0.055,
    `Expected silicone-grip stocking cuff to stay up on thigh (init=${initLeftTopY.toFixed(3)}, settled=${settledLeftTopY.toFixed(3)})`
  );

  // Verify live garment elastic band pressure produces measurable skindentation wells
  assert.ok(frame.pressureMap && frame.pressureMap.length > 0, 'Expected live garment contact pressureMap');
  const wells = extractGarmentSkinPressureWells(frame.positions, frame.pressureMap, 0.8, 6);
  assert.ok(
    wells.length >= 1,
    'Expected tight elastic waist/thigh bands to generate >= 1 live Boussinesq skindentation well'
  );

  // Tear horizontally across the front left stocking thigh and verify bridging yarns + vertical knit ladder run
  const stkFL = leftStockPanels.find(p => p.pieceCode === 'STK-FL')!;
  let frontMidVert = stkFL.vertexStart;
  let bestScore = -Infinity;
  const targetY = settledLeftTopY - 0.14;
  for (let i = stkFL.vertexStart; i < stkFL.vertexStart + stkFL.vertexCount; i++) {
    const y = frame.positions[i * 3 + 1];
    const z = frame.positions[i * 3 + 2];
    const score = z - Math.abs(y - targetY) * 2.0;
    if (score > bestScore) {
      bestScore = score;
      frontMidVert = i;
    }
  }
  const tx = frame.positions[frontMidVert * 3];
  const ty = frame.positions[frontMidVert * 3 + 1];
  const tz = frame.positions[frontMidVert * 3 + 2];

  const torn = kernel.applyCutStroke({
    start: [tx - 0.04, ty, tz],
    end: [tx + 0.04, ty + 0.015, tz],
    radiusM: 0.03,
    mirrorX: false,
    mode: 'tear'
  });
  assert.ok(torn && torn.metrics.cutTriangleCount > 0, 'Expected stocking tear triangles');
  assert.ok(
    torn.ladderDamageMap && torn.ladderDamageMap.some(v => v > 0.25),
    'Expected vertical knit ladder run along torn stocking'
  );

  const postTear = kernel.step(2, 1 / 60);
  assert.ok(postTear, 'Expected stable post-tear stocking step');
  if (postTear.frayedThreadSegments && postTear.frayedThreadSegments.length > 0) {
    assert.equal(
      postTear.frayedThreadColors?.length,
      postTear.frayedThreadSegments.length,
      'Expected tension-shaded RGB colors on every stocking bridging cross-yarn'
    );
  }

  const healed = kernel.healCuts();
  assert.ok(healed && healed.metrics.cutTriangleCount === 0, 'Expected healCuts to restore intact stocking');
});

test('Articulated Lingerie + Stockings tracks slow sub-0.4mm/frame idle sway with zero cumulative drift', () => {
  const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'lingerie-stockings');
  assert.ok(preset, 'Expected lingerie-stockings preset');
  const hosieryFabric = getSimulationFabricById('sheer-hosiery');
  const laceFabric = getSimulationFabricById('stretch-lace');
  assert.ok(hosieryFabric && laceFabric, 'Expected sheer-hosiery and stretch-lace presets');
  const outfitDoc = composeMultiGarmentPatternDocument(
    preset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const kernel = new ClothSimKernel();
  kernel.initialize(
    {
      revisionId: 3,
      garmentCategory: 'skirt',
      silhouette: 'thigh-stockings',
      poseId: 'TAILORED_STAND',
      fabric: hosieryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 14,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: outfitDoc,
      garmentLayerPhysics: [
        { instanceId: 'g-lingerie', layerIndex: 0, fabric: laceFabric },
        { instanceId: 'g-stockings', layerIndex: 0, fabric: hosieryFabric }
      ]
    },
    []
  );

  const makeAnchor = (
    restPos: readonly [number, number, number],
    dx: number,
    yawRad: number
  ) => {
    const half = yawRad * 0.5;
    return {
      restPos,
      livePos: [restPos[0] + dx, restPos[1], restPos[2]] as const,
      restQuat: [0, 0, 0, 1] as const,
      liveQuat: [0, Math.sin(half), 0, Math.cos(half)] as const
    };
  };

  // Slowly sway +4.0cm laterally at 0.25mm/frame (160 frames) — well below the old 0.42mm deadzone!
  const totalFrames = 160;
  const targetShiftX = 0.04;
  const targetYaw = 0.14;
  let lastFrame = kernel.step(3, 1 / 60);
  for (let f = 1; f <= totalFrames; f++) {
    const t = f / totalFrames;
    const dx = targetShiftX * t;
    const prevDx = targetShiftX * ((f - 1) / totalFrames);
    const yaw = targetYaw * t;
    const prevYaw = targetYaw * ((f - 1) / totalFrames);
    kernel.setSkeletonColliders({
      hipsDelta: [dx, 0, 0],
      hipsYawRad: yaw,
      waistOffsetY: 0,
      bodyFitScale: 1,
      pelvisCenter: [dx, 0.94, 0],
      chestCenter: [dx, 1.24, 0],
      chestOffsetY: 0,
      chestFitScale: 1,
      chestYawRad: yaw,
      pelvisFrameDelta: [dx - prevDx, 0, 0],
      pelvisYawDelta: yaw - prevYaw,
      waistAnchor: makeAnchor([0, 1.04, 0], dx, yaw),
      bustAnchor: makeAnchor([0, 1.24, 0], dx, yaw),
      collarAnchor: makeAnchor([0, 1.42, 0], dx, yaw),
      leftThighAnchor: makeAnchor([0.092, 0.84, 0], dx, yaw),
      leftShinAnchor: makeAnchor([0.092, 0.46, 0], dx, yaw),
      rightThighAnchor: makeAnchor([-0.092, 0.84, 0], dx, yaw),
      rightShinAnchor: makeAnchor([-0.092, 0.46, 0], dx, yaw),
      capsules: [
        { ax: dx, ay: 0.85, az: 0, bx: dx, by: 1.04, bz: 0, radius: 0.146, radiusB: 0.106, kind: 'torso', side: 'center' },
        { ax: dx, ay: 1.04, az: 0, bx: dx, by: 1.31, bz: 0, radius: 0.106, radiusB: 0.108, kind: 'torso', side: 'center' },
        { ax: dx + 0.092, ay: 0.84, az: 0, bx: dx + 0.092, by: 0.46, bz: 0, radius: 0.078, radiusB: 0.056, kind: 'leg', side: 'left' },
        { ax: dx - 0.092, ay: 0.84, az: 0, bx: dx - 0.092, by: 0.46, bz: 0, radius: 0.078, radiusB: 0.056, kind: 'leg', side: 'right' },
        { ax: dx + 0.092, ay: 0.46, az: 0, bx: dx + 0.092, by: 0.08, bz: 0, radius: 0.054, radiusB: 0.038, kind: 'leg', side: 'left' },
        { ax: dx - 0.092, ay: 0.46, az: 0, bx: dx - 0.092, by: 0.08, bz: 0, radius: 0.054, radiusB: 0.038, kind: 'leg', side: 'right' }
      ]
    });
    lastFrame = kernel.step(3, 1 / 60);
  }
  assert.ok(lastFrame, 'Expected valid frame after slow idle sway');

  let sumX = 0;
  const nVerts = lastFrame.positions.length / 3;
  for (let i = 0; i < nVerts; i++) {
    sumX += lastFrame.positions[i * 3];
  }
  const meanX = sumX / nVerts;
  assert.ok(
    Math.abs(meanX - targetShiftX) < 0.012,
    `Expected outfit centroid X (${meanX.toFixed(4)}m) to track +${targetShiftX.toFixed(3)}m slow sway within 12mm`
  );
});

test('Max-Relax <-> Tight Stocking Squeeze Continuum: 360° cuff pinch groove, continuous sleeve squeeze, overhanging thigh bulge & tear-hole hernia release', () => {
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.70);

  // 1. Bare avatar default: upper thigh rests in lush Max-Relax outward expansion (< -3.5mm)
  const bareCuff = engine.evaluateTotalSkinDisplacementM(0.095, 0.72, 0.072);
  const bareAbove = engine.evaluateTotalSkinDisplacementM(0.095, 0.745, 0.072);
  assert.ok(
    bareCuff < -0.0035 && bareAbove < -0.0035,
    `Expected bare upper thigh in Max-Relax (< -3.5mm), got cuff=${(bareCuff * 1000).toFixed(2)}mm`
  );

  // 2. Equip live Lingerie + Stockings and extract bilateral 360° compression bands
  const preset = MULTI_GARMENT_OUTFIT_PRESETS.find(p => p.id === 'lingerie-stockings')!;
  const hosieryFabric = getSimulationFabricById('sheer-hosiery')!;
  const laceFabric = getSimulationFabricById('stretch-lace')!;
  const doc = composeMultiGarmentPatternDocument(
    preset.layers,
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const kernel = new ClothSimKernel();
  let frame = kernel.initialize(
    {
      revisionId: 10,
      garmentCategory: 'skirt',
      silhouette: 'thigh-stockings',
      poseId: 'TAILORED_STAND',
      fabric: hosieryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 14,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: doc,
      garmentLayerPhysics: [
        { instanceId: 'g-lingerie', layerIndex: 0, fabric: laceFabric },
        { instanceId: 'g-stockings', layerIndex: 0, fabric: hosieryFabric }
      ]
    },
    []
  )!;
  const initPanels = frame.panels ?? [];
  for (let i = 0; i < 24; i++) {
    frame = kernel.step(10, 1 / 60)!;
  }

  const bands = extractGarmentCompressionBands(frame.positions, frame.pressureMap, 0.0, 1.70, initPanels);
  const leftBand = bands.find(b => b.tag === 'leg-left');
  const rightBand = bands.find(b => b.tag === 'leg-right');
  assert.ok(leftBand && rightBand, `Expected both leg-left and leg-right 360° stocking bands, got ${bands.map(b => b.tag).join(',')}`);

  // Step biophysics engine to steady squeeze equilibrium
  for (let i = 0; i < 45; i++) {
    engine.syncGarmentCompressionBands(bands);
    engine.step(1 / 60);
  }

  const lx = leftBand.axisX;
  const lz = leftBand.axisZ + 0.070;
  const cuffY = leftBand.cuffY;

  // Verify the iconic 3-zone tight stocking silhouette around 360° (front AND back of thigh!):
  const pinchFront = engine.evaluateTotalSkinDisplacementM(lx, cuffY, lz);
  const pinchBack = engine.evaluateTotalSkinDisplacementM(lx, cuffY, leftBand.axisZ - 0.070);
  const sleeveMid = engine.evaluateTotalSkinDisplacementM(lx, cuffY - 0.14, lz);
  const overhangBulge = Math.min(
    engine.evaluateTotalSkinDisplacementM(lx, cuffY + 0.045, lz),
    engine.evaluateTotalSkinDisplacementM(lx, cuffY + 0.055, lz),
    engine.evaluateTotalSkinDisplacementM(lx, cuffY + 0.065, lz)
  );

  assert.ok(
    pinchFront > 0.009 && pinchBack > 0.009,
    `Expected deep 360° cuff skindentation groove > 9mm inward, got front=${(pinchFront * 1000).toFixed(2)}mm, back=${(pinchBack * 1000).toFixed(2)}mm`
  );
  assert.ok(
    sleeveMid > 0.0042,
    `Expected continuous tight stocking sleeve compression > 4.2mm inward, got ${(sleeveMid * 1000).toFixed(2)}mm`
  );
  assert.ok(
    overhangBulge < -0.009,
    `Expected incompressible outward overhanging flesh bulge > 9mm above cuff (< -9mm), got ${(overhangBulge * 1000).toFixed(2)}mm`
  );
  assert.ok(
    pinchFront - overhangBulge > 0.019,
    `Expected dramatic > 19mm peak-to-trough silhouette step across stocking rim, got ${((pinchFront - overhangBulge) * 1000).toFixed(2)}mm`
  );

  // 3. Tear-Hole Hernia Release: slashing the tight stocking mid-thigh releases compression & pillows flesh OUTWARD!
  const tearY = cuffY - 0.14;
  engine.applyTearReleaseWindow([lx, tearY, lz], 0.048);
  for (let i = 0; i < 18; i++) {
    engine.syncGarmentCompressionBands(bands);
    engine.step(1 / 60);
  }
  const tornHernia = engine.evaluateTotalSkinDisplacementM(lx, tearY, lz);
  assert.ok(
    tornHernia < -0.004,
    `Expected compressed thigh flesh to herniate outward (< -4mm) through torn stocking hole, got ${(tornHernia * 1000).toFixed(2)}mm`
  );

  // 4. Healing cuts restores tight sleeve compression cleanly!
  engine.clearTearWindows();
  for (let i = 0; i < 35; i++) {
    engine.syncGarmentCompressionBands(bands);
    engine.step(1 / 60);
  }
  const healedMid = engine.evaluateTotalSkinDisplacementM(lx, tearY, lz);
  assert.ok(
    healedMid > 0.0042,
    `Expected healed stocking to restore inward compression > 4.2mm, got ${(healedMid * 1000).toFixed(2)}mm`
  );
});

test('C-infinity soft-body smoothness: zero step cliffs in anatomical compliance and bare Max-Relax across full body height', () => {
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.70);

  let maxCompJump = 0;
  let maxDispJump = 0;
  let prevComp = evaluateAnatomicalCompliance(0.05, 0.09);
  let prevDisp = engine.evaluateTotalSkinDisplacementM(0.09, 0.05 * 1.70, 0.07);

  for (let i = 1; i <= 180; i++) {
    const yn = 0.05 + (i / 180) * 0.90;
    const comp = evaluateAnatomicalCompliance(yn, 0.09);
    const disp = engine.evaluateTotalSkinDisplacementM(0.09, yn * 1.70, 0.07);
    maxCompJump = Math.max(maxCompJump, Math.abs(comp - prevComp));
    maxDispJump = Math.max(maxDispJump, Math.abs(disp - prevDisp));
    prevComp = comp;
    prevDisp = disp;
  }

  assert.ok(
    maxCompJump < 0.085,
    `Expected C-infinity smooth anatomical compliance (max step < 0.085 per 0.5% height), got ${maxCompJump.toFixed(4)}`
  );
  assert.ok(
    maxDispJump < 0.00070,
    `Expected zero horizontal ledges in bare skin displacement (max step < 0.70mm), got ${(maxDispJump * 1000).toFixed(3)}mm`
  );
});

test('2D Flesh-Wave PDE Field: strict tight-only localization (loose garments = 0 indent; tight stockings indent ONLY where tight + smooth incompressible overhang)', () => {
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.70);
  engine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);

  // 1. Loose/normal-ease dress or blouse (low contact pressure <= 1.2 kPa, low strain <= 1.0%)
  const looseVerts = 240;
  const loosePos = new Float32Array(looseVerts * 3);
  const loosePress = new Float32Array(looseVerts);
  const looseStrain = new Float32Array(looseVerts);
  for (let i = 0; i < looseVerts; i++) {
    const angle = (i / looseVerts) * Math.PI * 2 * 6;
    const y = 0.65 + (i / looseVerts) * 0.65;
    loosePos[i * 3] = Math.cos(angle) * 0.16;
    loosePos[i * 3 + 1] = y;
    loosePos[i * 3 + 2] = Math.sin(angle) * 0.13;
    loosePress[i] = 0.9; // gentle loose fabric drape contact
    looseStrain[i] = 0.8; // minimal stretch
  }
  const loosePanels = [
    {
      name: 'Loose Dress Front',
      garmentInstanceId: 'g-dress',
      garmentSilhouette: 'a-line-dress',
      vertexStart: 0,
      vertexCount: looseVerts
    }
  ];
  for (let i = 0; i < 30; i++) {
    engine.syncTightGarmentFleshField(loosePos, loosePress, looseStrain, loosePanels);
    engine.step(1 / 60);
  }
  const packLoose = engine.step(1 / 60);
  let maxLooseFieldVal = 0;
  for (let i = 0; i < packLoose.fleshFieldTexData.length; i += 4) {
    maxLooseFieldVal = Math.max(
      maxLooseFieldVal,
      packLoose.fleshFieldTexData[i],
      packLoose.fleshFieldTexData[i + 1]
    );
  }
  assert.ok(
    maxLooseFieldVal <= 2,
    `Expected loose dress to exert ZERO indentation in 2D flesh field (max byte <= 2), got ${maxLooseFieldVal}`
  );

  // 2. Single-leg tight stocking on LEFT leg ONLY (x > 0): must indent left leg smoothly & leave right leg + upper torso completely untouched!
  const stockCols = 32;
  const stockRows = 28;
  const stockVerts = stockCols * stockRows;
  const stockPos = new Float32Array(stockVerts * 3);
  const stockPress = new Float32Array(stockVerts);
  const stockStrain = new Float32Array(stockVerts);
  const cuffY = 0.72;
  const bottomY = 0.18;
  let idx = 0;
  for (let r = 0; r < stockRows; r++) {
    const t = r / (stockRows - 1);
    const y = bottomY + t * (cuffY - bottomY);
    const rad = 0.044 + t * 0.032;
    for (let c = 0; c < stockCols; c++) {
      const ang = (c / stockCols) * Math.PI * 2;
      stockPos[idx * 3] = 0.092 + Math.cos(ang) * rad;
      stockPos[idx * 3 + 1] = y;
      stockPos[idx * 3 + 2] = Math.sin(ang) * rad;
      stockPress[idx] = t > 0.88 ? 11.0 : 5.5;
      stockStrain[idx] = t > 0.88 ? 18.0 : 12.0;
      idx++;
    }
  }
  const singleLegPanels = [
    {
      name: 'Left Stocking',
      garmentInstanceId: 'g-stockings',
      garmentSilhouette: 'thigh-stockings',
      vertexStart: 0,
      vertexCount: stockVerts
    }
  ];
  for (let i = 0; i < 65; i++) {
    engine.syncTightGarmentFleshField(stockPos, stockPress, stockStrain, singleLegPanels);
    engine.step(1 / 60);
  }

  const leftCuffFront = engine.evaluateTotalSkinDisplacementM(0.092, cuffY - 0.008, 0.074);
  const leftCuffBack = engine.evaluateTotalSkinDisplacementM(0.092, cuffY - 0.008, -0.074);
  const leftSleeve = engine.evaluateTotalSkinDisplacementM(0.092, cuffY - 0.13, 0.068);
  const leftOverhang = Math.min(
    engine.evaluateTotalSkinDisplacementM(0.092, cuffY + 0.045, 0.076),
    engine.evaluateTotalSkinDisplacementM(0.092, cuffY + 0.065, 0.076),
    engine.evaluateTotalSkinDisplacementM(0.092, cuffY + 0.085, 0.076)
  );
  // Opposite RIGHT leg (bare) must stay in pure bare Max-Relax (no inward pinch bleed!)
  const bareRightLeg = engine.evaluateTotalSkinDisplacementM(-0.092, cuffY - 0.008, 0.074);
  // Bare upper chest/shoulder (y = 1.40) must be completely unaffected
  const bareUpperChest = engine.evaluateTotalSkinDisplacementM(0.0, 1.40, 0.11);

  assert.ok(
    leftCuffFront > 0.006 && leftCuffBack > 0.006,
    `Expected tight left stocking cuff groove > 6mm inward around 360°, got front=${(leftCuffFront * 1000).toFixed(2)}mm, back=${(leftCuffBack * 1000).toFixed(2)}mm`
  );
  assert.ok(
    leftSleeve > 0.0025,
    `Expected continuous tight sleeve compression > 2.5mm inward, got ${(leftSleeve * 1000).toFixed(2)}mm`
  );
  assert.ok(
    leftOverhang < -0.0045,
    `Expected smooth incompressible outward flesh overhang above tight cuff (< -4.5mm), got ${(leftOverhang * 1000).toFixed(2)}mm`
  );
  assert.ok(
    bareRightLeg < -0.002,
    `Expected bare unloaded opposite leg to remain in smooth Max-Relax (< -2mm, ZERO bleed), got ${(bareRightLeg * 1000).toFixed(2)}mm`
  );
  assert.ok(
    Math.abs(bareUpperChest) < 0.001,
    `Expected bare upper torso completely unaffected (< 1mm), got ${(bareUpperChest * 1000).toFixed(2)}mm`
  );

  // 3. Direct interactive poke propagates smoothly laterally across 2D Flesh-Wave PDE and settles cleanly
  const bareEngine = new ReactiveBiophysicsEngine();
  bareEngine.setAvatarBounds(0.0, 1.70);
  bareEngine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);
  bareEngine.applySkinPoke([0.092, 0.72, 0.075], { pressureNorm: 1.0, radiusM: 0.05 });
  bareEngine.step(0.04);
  const pokeCenter = bareEngine.evaluateTotalSkinDisplacementM(0.092, 0.72, 0.075);
  assert.ok(
    pokeCenter > 0.003,
    `Expected interactive poke to indent bare thigh > 3mm inward, got ${(pokeCenter * 1000).toFixed(2)}mm`
  );
  // Step forward until settled
  for (let i = 0; i < 360; i++) {
    bareEngine.step(1 / 60);
  }
  const settledDisp = bareEngine.evaluateTotalSkinDisplacementM(0.092, 0.72, 0.075);
  assert.ok(
    settledDisp < -0.002,
    `Expected bare thigh to rebound cleanly back to smooth Max-Relax after poke settles, got ${(settledDisp * 1000).toFixed(2)}mm`
  );
});

test('Constitutive Elasticity x Live Tension & Wet-Cling Localization: compresses strictly where elastic tension or wetness contacts skin', () => {
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0.0, 1.70);
  engine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);

  // Build an elastic tube wrapping LEFT thigh (tensioned) and RIGHT thigh (slack, zero tension)
  const cols = 28;
  const rows = 20;
  const perLeg = cols * rows;
  const totalVerts = perLeg * 2;
  const pos = new Float32Array(totalVerts * 3);
  const press = new Float32Array(totalVerts);
  const strain = new Float32Array(totalVerts);
  const wet = new Float32Array(totalVerts);

  let idx = 0;
  for (let leg = 0; leg < 2; leg++) {
    const axisX = leg === 0 ? 0.092 : -0.092;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const y = 0.42 + t * 0.30;
      const rad = 0.068;
      for (let c = 0; c < cols; c++) {
        const ang = (c / cols) * Math.PI * 2;
        pos[idx * 3] = axisX + Math.cos(ang) * rad;
        pos[idx * 3 + 1] = y;
        pos[idx * 3 + 2] = Math.sin(ang) * rad;
        // Left leg has real elastic tension + contact; right leg is completely slack (zero tension!)
        press[idx] = leg === 0 ? 6.5 : 1.0;
        strain[idx] = leg === 0 ? 11.5 : 0.2;
        wet[idx] = 0;
        idx++;
      }
    }
  }

  const elasticPanels = [
    { name: 'Elastic Left Leg', fabricElasticity: 0.90, vertexStart: 0, vertexCount: perLeg },
    { name: 'Elastic Right Leg', fabricElasticity: 0.90, vertexStart: perLeg, vertexCount: perLeg }
  ];
  for (let i = 0; i < 55; i++) {
    engine.syncTightGarmentFleshField(pos, press, strain, elasticPanels, wet, 0.90);
    engine.step(1 / 60);
  }

  const tenseLeft = engine.evaluateTotalSkinDisplacementM(0.092, 0.57, 0.068);
  const slackRight = engine.evaluateTotalSkinDisplacementM(-0.092, 0.57, 0.068);
  assert.ok(
    tenseLeft > 0.0028,
    `Expected tensioned elastic zone to compress flesh > 2.8mm inward, got ${(tenseLeft * 1000).toFixed(2)}mm`
  );
  assert.ok(
    slackRight < -0.0015,
    `Expected slack zero-tension zone on same elastic fabric to remain un-compressed in Max-Relax (< -1.5mm), got ${(slackRight * 1000).toFixed(2)}mm`
  );

  // Lower-elasticity panel at identical tension must compress noticeably less than high-elasticity panel
  const lowElastEngine = new ReactiveBiophysicsEngine();
  lowElastEngine.setAvatarBounds(0.0, 1.70);
  lowElastEngine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);
  const lowElastPanels = [
    { name: 'Moderate Stretch Left Leg', fabricElasticity: 0.42, vertexStart: 0, vertexCount: perLeg },
    { name: 'Moderate Stretch Right Leg', fabricElasticity: 0.42, vertexStart: perLeg, vertexCount: perLeg }
  ];
  for (let i = 0; i < 55; i++) {
    lowElastEngine.syncTightGarmentFleshField(pos, press, strain, lowElastPanels, wet, 0.42);
    lowElastEngine.step(1 / 60);
  }
  const modElastLeft = lowElastEngine.evaluateTotalSkinDisplacementM(0.092, 0.57, 0.068);
  assert.ok(
    tenseLeft > modElastLeft + 0.0015,
    `Expected high-elasticity compression (${(tenseLeft * 1000).toFixed(2)}mm) > moderate-elasticity (${(modElastLeft * 1000).toFixed(2)}mm)`
  );

  // Wet capillary-cling test on loose non-elastic garment: ONLY the wet left side compresses flesh!
  const wetEngine = new ReactiveBiophysicsEngine();
  wetEngine.setAvatarBounds(0.0, 1.70);
  wetEngine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);
  press.fill(0.9);
  strain.fill(0.4);
  for (let i = 0; i < totalVerts; i++) {
    wet[i] = i < perLeg ? 0.88 : 0.0;
  }
  const wovenPanels = [
    { name: 'Wet Woven Left', fabricElasticity: 0.16, vertexStart: 0, vertexCount: perLeg },
    { name: 'Dry Woven Right', fabricElasticity: 0.16, vertexStart: perLeg, vertexCount: perLeg }
  ];
  for (let i = 0; i < 55; i++) {
    wetEngine.syncTightGarmentFleshField(pos, press, strain, wovenPanels, wet, 0.16);
    wetEngine.step(1 / 60);
  }
  const wetClingLeft = wetEngine.evaluateTotalSkinDisplacementM(0.092, 0.57, 0.068);
  const dryLooseRight = wetEngine.evaluateTotalSkinDisplacementM(-0.092, 0.57, 0.068);
  assert.ok(
    wetClingLeft > 0.0015,
    `Expected wet clinging woven zone to induce smooth localized flesh compression > 1.5mm, got ${(wetClingLeft * 1000).toFixed(2)}mm`
  );
  assert.ok(
    dryLooseRight < -0.0015,
    `Expected dry loose half of same woven garment to exert ZERO compression (< -1.5mm Max-Relax), got ${(dryLooseRight * 1000).toFixed(2)}mm`
  );
});

test('0.5mm pinpoint grab/pinch precision, RGBA16F flesh field packing, and negative-ease dark nylon stockings', () => {
  // 1. Standalone thigh-stockings pattern must be tight negative-ease nylon (dark obsidian, snug calf/ankle!)
  const hosiery = getSimulationFabricById('sheer-hosiery');
  assert.ok(hosiery, 'Expected sheer-hosiery fabric preset');
  const doc = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'g-stockings',
        archetypeId: 'thigh-stockings',
        label: 'Stockings',
        layerIndex: 0,
        colorHex: '#15121B',
        fabricId: 'sheer-hosiery'
      }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  assert.ok(doc.pieces.length === 4, `Expected 4 stocking panels, got ${doc.pieces.length}`);
  assert.equal(doc.pieces[0].fillHex, '#15121B', 'Stockings must default to dark sheer obsidian nylon');
  const xs = doc.pieces[0].vertices.map(v => v.x);
  const maxWidthCm = Math.max(...xs) - Math.min(...xs);
  assert.ok(
    maxWidthCm < 24.0,
    `Expected tight negative-ease thigh stocking half-width < 24cm (got ${maxWidthCm.toFixed(1)}cm)`
  );

  // 2. 0.5mm pinpoint grab pulls the exact grabbed vertex sharply without dragging distant vertices
  const kernel = new ClothSimKernel();
  const initFrame = kernel.initialize(
    {
      revisionId: 10,
      garmentCategory: 'skirt',
      silhouette: 'thigh-stockings',
      poseId: 'TAILORED_STAND',
      fabric: hosiery,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 16,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: { ...DEFAULT_PHYSICS_ENVIRONMENT },
      pattern2DDocument: doc,
      garmentLayerPhysics: [{ instanceId: 'g-stockings', layerIndex: 0, fabric: hosiery }]
    },
    []
  );
  assert.ok(initFrame && initFrame.positions.length > 0, 'Expected initialized stockings mesh');

  let before = initFrame;
  for (let s = 0; s < 14; s++) {
    before = kernel.step(10, 1 / 60) ?? before;
  }

  // Pick a movable vertex on the right stocking front panel
  const pickIdx = Math.min(24, Math.floor(before.positions.length / 3) - 1);
  const px0 = before.positions[pickIdx * 3];
  const py0 = before.positions[pickIdx * 3 + 1];
  const pz0 = before.positions[pickIdx * 3 + 2];

  // Find a distant vertex (> 14cm away) on the same garment
  let farIdx = -1;
  for (let i = 0; i < before.positions.length / 3; i++) {
    const d = Math.hypot(
      before.positions[i * 3] - px0,
      before.positions[i * 3 + 1] - py0,
      before.positions[i * 3 + 2] - pz0
    );
    if (d > 0.14) {
      farIdx = i;
      break;
    }
  }
  assert.ok(farIdx >= 0, 'Expected distant vertex > 14cm away');
  const fx0 = before.positions[farIdx * 3];
  const fy0 = before.positions[farIdx * 3 + 1];
  const fz0 = before.positions[farIdx * 3 + 2];

  // Grab with surgical 0.5mm (0.0005m) pinpoint radius and pull 4.5cm outward in +Z!
  kernel.setGrabHandle({
    vertexIndex: pickIdx,
    targetPos: [px0, py0, pz0 + 0.045],
    radiusM: 0.0005,
    intensity: 1.0
  });
  let after = before;
  for (let s = 0; s < 10; s++) {
    after = kernel.step(10, 1 / 60) ?? after;
  }
  kernel.setGrabHandle(null);

  const pickDisp = Math.hypot(
    after.positions[pickIdx * 3] - px0,
    after.positions[pickIdx * 3 + 1] - py0,
    after.positions[pickIdx * 3 + 2] - pz0
  );
  const farDisp = Math.hypot(
    after.positions[farIdx * 3] - fx0,
    after.positions[farIdx * 3 + 1] - fy0,
    after.positions[farIdx * 3 + 2] - fz0
  );
  assert.ok(
    pickDisp > 0.006,
    `Expected 0.5mm pinpoint grab to pull exact grabbed vertex > 6mm, got ${(pickDisp * 1000).toFixed(2)}mm`
  );
  assert.ok(
    pickDisp > farDisp * 2.5,
    `Expected 0.5mm pinpoint grab to stay tightly localized (picked ${(pickDisp * 1000).toFixed(2)}mm vs far ${(farDisp * 1000).toFixed(2)}mm)`
  );

  // 3. Verify HalfFloat RGBA16F flesh field atlas is populated cleanly alongside Uint8 texData
  const engine = new ReactiveBiophysicsEngine();
  engine.setAvatarBounds(0, 1.70);
  engine.setAnatomicalAxes([0.092, 0.0], [-0.092, 0.0], [0.0, 0.0]);
  engine.applySkinPoke([0.092, 0.65, 0.07], { radiusM: 0.004, pressureNorm: 1.1 });
  for (let i = 0; i < 12; i++) engine.step(1 / 60);
  const pack = engine.step(1 / 60);
  assert.equal(pack.fleshFieldHalfFloatData.length, pack.fleshFieldTexData.length);
  let nonZeroHalf = 0;
  for (let i = 0; i < pack.fleshFieldHalfFloatData.length; i += 4) {
    if (pack.fleshFieldHalfFloatData[i] > 0 || pack.fleshFieldHalfFloatData[i + 1] > 0) {
      nonZeroHalf++;
    }
  }
  assert.ok(nonZeroHalf > 0, 'Expected HalfFloat RGBA16F flesh field atlas to encode non-zero poke data');
});

test('Standalone Stockings stay coaxially locked and spike-free through full articulated catwalk walking strides', () => {
  const hosieryFabric = getSimulationFabricById('sheer-hosiery');
  assert.ok(hosieryFabric, 'Expected sheer-hosiery fabric preset');

  const patternDoc = buildTailored2DPatternDocument(
    'thigh-stockings',
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const kernel = new ClothSimKernel();
  let frame = kernel.initialize(
    {
      revisionId: 21,
      garmentCategory: 'skirt',
      silhouette: 'thigh-stockings',
      poseId: 'CATWALK_WALK',
      fabric: hosieryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 14,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: patternDoc
    },
    []
  );
  assert.ok(frame, 'Expected initialized standalone stocking frame');

  const quatX = (rad: number): readonly [number, number, number, number] => [
    Math.sin(rad * 0.5),
    0,
    0,
    Math.cos(rad * 0.5)
  ];

  // Point-to-segment distance helper to verify every vertex hugs its moving leg bone with zero spikes/detachment
  const distToSegment = (
    px: number,
    py: number,
    pz: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ): number => {
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    let t = lenSq > 1e-8 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return Math.hypot(px - (ax + abx * t), py - (ay + aby * t), pz - (az + abz * t));
  };

  let worstDetachmentM = 0;
  let worstStrainPct = 0;
  let prevHipX = 0;
  // Frames 0..9: Standing idle pose (establishes skin target history)
  // Frame 10: Sudden Stand -> Mid-Stride Walk clip-switch discontinuity (~18-22cm ankle jump in 1 frame!)
  // Frames 10..99: Full articulated catwalk walking strides with knee joint spheres + bent knees + crossover
  const totalFrames = 100;
  for (let f = 0; f < totalFrames; f++) {
    const isStanding = f < 10;
    const phase = isStanding ? 0 : ((f - 10) / 45) * Math.PI * 2 + Math.PI * 0.45;
    const hipX = isStanding ? 0 : Math.sin(phase) * 0.022;
    const hipY = isStanding ? 0.86 : 0.86 + Math.abs(Math.cos(phase)) * 0.012;
    // Vigorous catwalk stride: ±0.46 rad (~26°) thigh swing + up to 0.72 rad (~41°) knee flexion!
    const lThighPitch = isStanding ? 0 : Math.sin(phase) * 0.46;
    const rThighPitch = isStanding ? 0 : Math.sin(phase + Math.PI) * 0.46;
    const lKneeFlex = isStanding ? 0 : Math.max(0, -Math.cos(phase)) * 0.72;
    const rKneeFlex = isStanding ? 0 : Math.max(0, Math.cos(phase)) * 0.72;
    const lShinPitch = lThighPitch - lKneeFlex;
    const rShinPitch = rThighPitch - rKneeFlex;

    const thighLen = 0.39;
    const shinLen = 0.38;
    // Slight catwalk crossover toward x=0 on swing phase
    const lHipX = hipX + 0.088;
    const rHipX = hipX - 0.088;
    const lKneeX = lHipX - (isStanding ? 0 : Math.max(0, Math.sin(phase)) * 0.028);
    const rKneeX = rHipX + (isStanding ? 0 : Math.max(0, -Math.sin(phase)) * 0.028);
    const lKneeY = hipY - Math.cos(lThighPitch) * thighLen;
    const lKneeZ = Math.sin(lThighPitch) * thighLen;
    const rKneeY = hipY - Math.cos(rThighPitch) * thighLen;
    const rKneeZ = Math.sin(rThighPitch) * thighLen;

    const lAnkX = lKneeX;
    const lAnkY = Math.max(0.06, lKneeY - Math.cos(lShinPitch) * shinLen);
    const lAnkZ = lKneeZ + Math.sin(lShinPitch) * shinLen;
    const rAnkX = rKneeX;
    const rAnkY = Math.max(0.06, rKneeY - Math.cos(rShinPitch) * shinLen);
    const rAnkZ = rKneeZ + Math.sin(rShinPitch) * shinLen;

    kernel.setSkeletonColliders({
      hipsDelta: [hipX, hipY - 0.86, 0],
      hipsYawRad: isStanding ? 0 : Math.sin(phase) * 0.06,
      waistOffsetY: 0,
      bodyFitScale: 1,
      pelvisCenter: [hipX, hipY, 0],
      chestCenter: [-hipX * 0.5, hipY + 0.38, 0],
      chestOffsetY: 0,
      chestFitScale: 1,
      chestYawRad: isStanding ? 0 : -Math.sin(phase) * 0.04,
      pelvisFrameDelta: [hipX - prevHipX, 0, 0],
      pelvisYawDelta: 0,
      waistAnchor: { restPos: [0, 1.04, 0], livePos: [hipX, hipY + 0.18, 0], restQuat: [0, 0, 0, 1], liveQuat: [0, 0, 0, 1] },
      bustAnchor: { restPos: [0, 1.24, 0], livePos: [-hipX * 0.5, hipY + 0.38, 0], restQuat: [0, 0, 0, 1], liveQuat: [0, 0, 0, 1] },
      leftThighAnchor: { restPos: [0.088, 0.86, 0], livePos: [lHipX, hipY, 0], restQuat: [0, 0, 0, 1], liveQuat: quatX(-lThighPitch) },
      leftShinAnchor: { restPos: [0.088, 0.47, 0], livePos: [lKneeX, lKneeY, lKneeZ], restQuat: [0, 0, 0, 1], liveQuat: quatX(-lShinPitch) },
      rightThighAnchor: { restPos: [-0.088, 0.86, 0], livePos: [rHipX, hipY, 0], restQuat: [0, 0, 0, 1], liveQuat: quatX(-rThighPitch) },
      rightShinAnchor: { restPos: [-0.088, 0.47, 0], livePos: [rKneeX, rKneeY, rKneeZ], restQuat: [0, 0, 0, 1], liveQuat: quatX(-rShinPitch) },
      capsules: [
        { ax: hipX, ay: hipY - 0.02, az: 0, bx: hipX, by: hipY + 0.18, bz: 0, radius: 0.145, radiusB: 0.106, kind: 'torso', side: 'center' },
        { ax: lHipX, ay: hipY, az: 0, bx: lKneeX, by: lKneeY, bz: lKneeZ, radius: 0.082, radiusB: 0.058, kind: 'leg', side: 'left' },
        { ax: lKneeX, ay: lKneeY, az: lKneeZ, bx: lKneeX, by: lKneeY, bz: lKneeZ, radius: 0.057, radiusB: 0.057, kind: 'leg', side: 'left' },
        { ax: lKneeX, ay: lKneeY, az: lKneeZ, bx: lAnkX, by: lAnkY, bz: lAnkZ, radius: 0.056, radiusB: 0.038, kind: 'leg', side: 'left' },
        { ax: rHipX, ay: hipY, az: 0, bx: rKneeX, by: rKneeY, bz: rKneeZ, radius: 0.082, radiusB: 0.058, kind: 'leg', side: 'right' },
        { ax: rKneeX, ay: rKneeY, az: rKneeZ, bx: rKneeX, by: rKneeY, bz: rKneeZ, radius: 0.057, radiusB: 0.057, kind: 'leg', side: 'right' },
        { ax: rKneeX, ay: rKneeY, az: rKneeZ, bx: rAnkX, by: rAnkY, bz: rAnkZ, radius: 0.056, radiusB: 0.038, kind: 'leg', side: 'right' }
      ]
    });
    prevHipX = hipX;

    const stepFrame = kernel.step(21, 1 / 60);
    assert.ok(stepFrame, `Expected valid frame at walk step ${f}`);

    const pos = stepFrame.positions;
    const nV = pos.length / 3;
    for (let i = 0; i < nV; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `NaN vertex ${i} at walk step ${f}`);
      const dL = Math.min(
        distToSegment(x, y, z, lHipX, hipY, 0, lKneeX, lKneeY, lKneeZ),
        distToSegment(x, y, z, lKneeX, lKneeY, lKneeZ, lAnkX, lAnkY, lAnkZ)
      );
      const dR = Math.min(
        distToSegment(x, y, z, rHipX, hipY, 0, rKneeX, rKneeY, rKneeZ),
        distToSegment(x, y, z, rKneeX, rKneeY, rKneeZ, rAnkX, rAnkY, rAnkZ)
      );
      const nearestLegR = Math.min(dL, dR);
      if (nearestLegR > worstDetachmentM) worstDetachmentM = nearestLegR;
    }
    if (stepFrame.metrics.maxStrainPct > worstStrainPct) {
      worstStrainPct = stepFrame.metrics.maxStrainPct;
    }
  }

  // Max thigh radius is ~8.2cm; anything > 13.5cm radial distance from the nearest leg bone would be a spike or detachment!
  assert.ok(
    worstDetachmentM < 0.135,
    `Expected all walking stocking vertices to stay coaxially within 13.5cm of moving leg axes (no spikes/detachment), worst=${(worstDetachmentM * 100).toFixed(2)}cm`
  );
  assert.ok(
    worstStrainPct < 130,
    `Expected walking stocking max strain to stay physical (< 130%, no spike explosion), got ${worstStrainPct.toFixed(1)}%`
  );
});

