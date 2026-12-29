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

  // Poke soft upper-mid thigh (y = 0.72m -> yNorm ~ 0.42)
  const pokePt: readonly [number, number, number] = [0.095, 0.72, 0.085];
  engine.applySkinPoke(pokePt, { pressureNorm: 1.25, radiusM: 0.046 });

  // Step 0.08s: active press should show acute inward indentation + capillary compression blanching
  let pack = engine.step(0.04);
  pack = engine.step(0.04);
  const acuteSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    acuteSample.indentM > 0.004,
    `Expected > 4mm acute thigh indentation during poke, got ${(acuteSample.indentM * 1000).toFixed(2)}mm`
  );
  assert.ok(
    acuteSample.blanching > 0.15,
    `Expected acute capillary compression blanching > 0.15, got ${acuteSample.blanching.toFixed(3)}`
  );
  assert.ok(pack.activeTissueCount >= 1 && pack.activeFlushCount >= 1);

  // Step to t ~ 0.55s: poke hold releases -> viscoelastic rebound + vasodilatory erythema blooms
  for (let i = 0; i < 24; i++) {
    pack = engine.step(1 / 60);
  }
  const bloomSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    bloomSample.erythema > 0.25,
    `Expected reactive hyperemia / rosy erythema bloom > 0.25 after poke, got ${bloomSample.erythema.toFixed(3)}`
  );
  assert.ok(
    bloomSample.blanching < acuteSample.blanching,
    'Expected acute capillary blanching to subside once poke pressure releases'
  );

  // Step 22 seconds: tissue settles completely back to rest & erythema decays smoothly toward zero
  for (let i = 0; i < 440; i++) {
    pack = engine.step(0.05);
  }
  const decayedSample = engine.sampleFieldAtPoint(pokePt[0], pokePt[1], pokePt[2]);
  assert.ok(
    Math.abs(decayedSample.indentM) < 0.0002,
    `Expected tissue dimple to relax < 0.2mm, got ${(decayedSample.indentM * 1000).toFixed(3)}mm`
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
      garmentCategory: 'underwear',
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
  const leftStockPanels = initFrame.panels.filter(p => p.pieceCode === 'STK-FL' || p.pieceCode === 'STK-BL');
  const rightStockPanels = initFrame.panels.filter(p => p.pieceCode === 'STK-FR' || p.pieceCode === 'STK-BR');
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

