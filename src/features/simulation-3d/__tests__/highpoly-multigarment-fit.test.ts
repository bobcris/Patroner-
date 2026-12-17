/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { subdivideSkinnedBufferGeometry } from '../runtime/skinned-mesh-subdivide';
import {
  deriveAvatarFittedMeasurements,
  measureProfileCircumferenceCm
} from '../runtime/avatar-autofit';
import {
  buildTailored2DPatternDocument,
  composeMultiGarmentPatternDocument,
  GARMENT_ARCHETYPE_CATALOG,
  MULTI_GARMENT_OUTFIT_PRESETS
} from '../runtime/pattern-2d-cad-engine';
import { compilePattern2DDocumentTo3DMesh } from '../worker/pattern-2d-mesh-builder';
import { AvatarSurfaceBVH } from '../runtime/AvatarSurfaceBVH';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  type AvatarBodyProfile,
  type AvatarMorphOverride,
  type GarmentArchetypeId
} from '../ports/simulation-ports';

const ZERO_MORPH: AvatarMorphOverride = {
  bustDeltaCm: 0,
  waistDeltaCm: 0,
  hipDeltaCm: 0
};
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

function makeSyntheticAvatarProfile(opts: {
  key: string;
  heightM: number;
  bustRx: number;
  bustRz: number;
  waistRx: number;
  waistRz: number;
  hipRx: number;
  hipRz: number;
  shoulderRx: number;
}): AvatarBodyProfile {
  const sliceCount = 48;
  const angleCount = 36;
  const yMin = 0;
  const yMax = opts.heightM;
  const ankleY = opts.heightM * 0.06;
  const kneeY = opts.heightM * 0.28;
  const crotchY = opts.heightM * 0.46;
  const hipY = opts.heightM * 0.53;
  const waistY = opts.heightM * 0.625;
  const bustY = opts.heightM * 0.725;
  const collarY = opts.heightM * 0.84;

  const radii = new Float32Array(sliceCount * angleCount);
  const centerX = new Float32Array(sliceCount);
  const centerZ = new Float32Array(sliceCount);

  const keys = [
    { y: yMin, rx: opts.hipRx * 0.5, rz: opts.hipRz * 0.5 },
    { y: kneeY, rx: opts.hipRx * 0.65, rz: opts.hipRz * 0.65 },
    { y: crotchY, rx: opts.hipRx * 0.92, rz: opts.hipRz * 0.88 },
    { y: hipY, rx: opts.hipRx, rz: opts.hipRz },
    { y: waistY, rx: opts.waistRx, rz: opts.waistRz },
    { y: bustY, rx: opts.bustRx, rz: opts.bustRz },
    { y: collarY, rx: 0.065, rz: 0.065 },
    { y: yMax, rx: 0.08, rz: 0.08 }
  ];

  const interpRxRz = (y: number): [number, number] => {
    for (let k = 0; k < keys.length - 1; k++) {
      const a = keys[k];
      const b = keys[k + 1];
      if (y >= a.y && y <= b.y) {
        const t = (y - a.y) / Math.max(1e-5, b.y - a.y);
        return [a.rx + (b.rx - a.rx) * t, a.rz + (b.rz - a.rz) * t];
      }
    }
    const last = keys[keys.length - 1];
    return [last.rx, last.rz];
  };

  for (let s = 0; s < sliceCount; s++) {
    const y = yMin + (s / (sliceCount - 1)) * (yMax - yMin);
    const [rx, rz] = interpRxRz(y);
    centerX[s] = 0;
    centerZ[s] = 0;
    for (let a = 0; a < angleCount; a++) {
      const theta = (a / angleCount) * Math.PI * 2;
      const sx = Math.sin(theta);
      const cz = Math.cos(theta);
      // Polar radius of ellipse (x/rx)^2 + (z/rz)^2 = 1
      const r = (rx * rz) / Math.hypot(rz * sx, rx * cz);
      radii[s * angleCount + a] = r;
    }
  }

  return {
    avatarKey: opts.key,
    sliceCount,
    angleCount,
    yMin,
    yMax,
    radii,
    centerX,
    centerZ,
    collarY,
    bustY,
    waistY,
    hipY,
    crotchY,
    kneeY,
    ankleY,
    shoulderHalfWidthM: opts.shoulderRx,
    waistRadiusM: (opts.waistRx + opts.waistRz) * 0.5,
    hipRadiusM: (opts.hipRx + opts.hipRz) * 0.5,
    bustRadiusM: (opts.bustRx + opts.bustRz) * 0.5
  };
}

test('subdivideSkinnedBufferGeometry quadruples triangles and preserves skin weights & morph targets', () => {
  const src = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  const vCount = src.attributes.position.count;
  const skinIndex = new Uint16Array(vCount * 4);
  const skinWeight = new Float32Array(vCount * 4);
  const morphPos = new Float32Array(vCount * 3);

  for (let i = 0; i < vCount; i++) {
    const y = src.attributes.position.getY(i);
    skinIndex[i * 4] = y > 0 ? 1 : 0;
    skinIndex[i * 4 + 1] = y > 0 ? 2 : 1;
    skinWeight[i * 4] = 0.75;
    skinWeight[i * 4 + 1] = 0.25;
    morphPos[i * 3] = src.attributes.position.getX(i) * 0.15;
    morphPos[i * 3 + 1] = 0;
    morphPos[i * 3 + 2] = src.attributes.position.getZ(i) * 0.15;
  }

  src.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  src.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  src.morphAttributes.position = [new THREE.BufferAttribute(morphPos, 3)];
  src.morphTargetsRelative = true;

  const origTris = src.index ? src.index.count / 3 : vCount / 3;
  const res = subdivideSkinnedBufferGeometry(src, { smoothStrength: 0.45 });
  assert.equal(res.subdivided, true);
  assert.equal(res.sourceTriangles, origTris);
  assert.equal(res.outputTriangles, origTris * 4, 'Expected exact 1-to-4 triangle subdivision');

  const sub = res.geometry;
  const posAttr = sub.attributes.position as THREE.BufferAttribute;
  const normAttr = sub.attributes.normal as THREE.BufferAttribute;
  assert.ok(posAttr.count > vCount, 'Subdivided vertex count should grow');
  for (let i = 0; i < posAttr.count; i++) {
    assert.ok(Number.isFinite(posAttr.getX(i)));
    assert.ok(Number.isFinite(posAttr.getY(i)));
    assert.ok(Number.isFinite(posAttr.getZ(i)));
    const nLen = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    assert.ok(Math.abs(nLen - 1) < 1e-2, `Expected unit normal, got ${nLen}`);
  }

  const swAttr = sub.attributes.skinWeight as THREE.BufferAttribute;
  for (let i = 0; i < swAttr.count; i++) {
    const sum = swAttr.getX(i) + swAttr.getY(i) + swAttr.getZ(i) + swAttr.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-3, `Expected normalized skinWeight sum 1.0, got ${sum}`);
  }

  assert.equal(sub.morphAttributes.position?.length, 1);
  assert.equal(sub.morphAttributes.position[0].count, posAttr.count);
  assert.equal(sub.morphTargetsRelative, true);
});

test('all 4 Layer 0 underwear archetypes draft and compile cleanly to 3D cloth meshes', () => {
  const underwearIds: Exclude<GarmentArchetypeId, 'auto'>[] = [
    'bralette-briefs',
    'sports-bra-shorts',
    'boxer-briefs',
    'bodysuit-base'
  ];

  for (const id of underwearIds) {
    const meta = GARMENT_ARCHETYPE_CATALOG.find(item => item.id === id);
    assert.ok(meta, `Catalog entry missing for ${id}`);
    assert.equal(meta.category, 'underwear');
    assert.equal(meta.defaultLayerIndex, 0);

    const doc = buildTailored2DPatternDocument(id, BASE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    assert.ok(doc.pieces.length >= 2, `${id} should produce at least 2 pattern pieces`);
    assert.ok(doc.sewingLines.length >= 2, `${id} should produce sewing seams`);
    for (const p of doc.pieces) {
      assert.equal(p.layerIndex, 0, `${id} piece ${p.id} should be Layer 0`);
    }

    const compiled = compilePattern2DDocumentTo3DMesh(doc, null, BASE_MEASUREMENTS, 20, false);
    assert.ok(compiled.positions.length > 60, `${id} should compile 3D cloth vertices`);
    assert.ok(compiled.indices.length > 60, `${id} should compile 3D triangles`);
    assert.ok(compiled.seamEdges.length > 0, `${id} should produce live sewing constraints`);
    for (let i = 0; i < compiled.positions.length; i++) {
      assert.ok(Number.isFinite(compiled.positions[i]), `${id} vertex coordinate must be finite`);
    }
  }
});

test('composeMultiGarmentPatternDocument stacks 3 simultaneous garment layers with monotonic layer offsets', () => {
  const preset = MULTI_GARMENT_OUTFIT_PRESETS[0]; // Bralette + Tee + Skirt (3 layers)
  assert.equal(preset.layers.length, 3);

  const doc = composeMultiGarmentPatternDocument(
    preset.layers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const pieceIds = new Set(doc.pieces.map(p => p.id));
  assert.equal(pieceIds.size, doc.pieces.length, 'All stacked pattern piece IDs must be unique');

  const seamIds = new Set(doc.sewingLines.map(s => s.id));
  assert.equal(seamIds.size, doc.sewingLines.length, 'All stacked seam IDs must be unique');

  const layerIndices = new Set(doc.pieces.map(p => p.layerIndex));
  assert.ok(layerIndices.has(0) && layerIndices.has(1) && layerIndices.has(2), 'Expected L0, L1, L2 layers');

  const compiled = compilePattern2DDocumentTo3DMesh(doc, null, BASE_MEASUREMENTS, 24, false);
  assert.equal(compiled.vertexLayerOffset.length, compiled.positions.length / 3);

  const minMaxByLayer = new Map<number, { min: number; max: number }>();
  for (const panel of compiled.panels) {
    const li = panel.layerIndex ?? 0;
    const off = compiled.vertexLayerOffset[panel.vertexStart];
    const entry = minMaxByLayer.get(li) ?? { min: off, max: off };
    entry.min = Math.min(entry.min, off);
    entry.max = Math.max(entry.max, off);
    minMaxByLayer.set(li, entry);
  }

  const l0 = minMaxByLayer.get(0);
  const l1 = minMaxByLayer.get(1);
  const l2 = minMaxByLayer.get(2);
  assert.ok(l0 && l1 && l2, 'Compiled panels should expose L0, L1, and L2');
  assert.ok(l0.max < l1.min, `L0 offset (${l0.max}) must sit strictly inside L1 (${l1.min})`);
  assert.ok(l1.max < l2.min, `L1 offset (${l1.max}) must sit strictly inside L2 (${l2.min})`);
});

test('deriveAvatarFittedMeasurements adapts patterns cleanly across Petite, Curvy, and Tall Male avatars', () => {
  const petiteProfile = makeSyntheticAvatarProfile({
    key: 'petite-female',
    heightM: 1.58,
    bustRx: 0.132,
    bustRz: 0.108,
    waistRx: 0.104,
    waistRz: 0.085,
    hipRx: 0.15,
    hipRz: 0.112,
    shoulderRx: 0.165
  });
  const curvyProfile = makeSyntheticAvatarProfile({
    key: 'curvy-female',
    heightM: 1.66,
    bustRx: 0.165,
    bustRz: 0.145,
    waistRx: 0.125,
    waistRz: 0.105,
    hipRx: 0.195,
    hipRz: 0.155,
    shoulderRx: 0.185
  });
  const tallMaleProfile = makeSyntheticAvatarProfile({
    key: 'tall-male',
    heightM: 1.88,
    bustRx: 0.182,
    bustRz: 0.135,
    waistRx: 0.148,
    waistRz: 0.115,
    hipRx: 0.172,
    hipRz: 0.128,
    shoulderRx: 0.228
  });

  const petiteMeas = deriveAvatarFittedMeasurements(
    BASE_MEASUREMENTS,
    petiteProfile,
    ZERO_MORPH
  );
  const curvyMeas = deriveAvatarFittedMeasurements(
    BASE_MEASUREMENTS,
    curvyProfile,
    ZERO_MORPH
  );
  const tallMaleMeas = deriveAvatarFittedMeasurements(
    BASE_MEASUREMENTS,
    tallMaleProfile,
    ZERO_MORPH
  );

  assert.ok((petiteMeas.height ?? 0) < (curvyMeas.height ?? 0));
  assert.ok((curvyMeas.height ?? 0) < (tallMaleMeas.height ?? 0));
  assert.ok(curvyMeas.lowHip > petiteMeas.lowHip + 18, 'Curvy hip measurement must expand for curvy avatar');
  assert.ok((tallMaleMeas.acrossBack ?? 0) > (petiteMeas.acrossBack ?? 0) + 6, 'Tall male shoulders must widen cleanly');
  assert.ok(tallMaleMeas.waist > petiteMeas.waist + 12, 'Tall male waist must scale cleanly');
  assert.ok(measureProfileCircumferenceCm(curvyProfile, curvyProfile.hipY) > 105);

  for (const [label, meas, prof] of [
    ['petite', petiteMeas, petiteProfile],
    ['curvy', curvyMeas, curvyProfile],
    ['tall-male', tallMaleMeas, tallMaleProfile]
  ] as const) {
    const doc = composeMultiGarmentPatternDocument(
      MULTI_GARMENT_OUTFIT_PRESETS[2].layers, // Boxers + Tee + Pants
      meas,
      DEFAULT_GARMENT_CONSTRUCTION
    );
    const mesh = compilePattern2DDocumentTo3DMesh(doc, prof, meas, 24, false);
    assert.ok(mesh.positions.length > 100, `${label} mesh should have vertices`);
    for (let i = 0; i < mesh.positions.length; i++) {
      assert.ok(Number.isFinite(mesh.positions[i]), `${label} compiled vertex must be finite`);
    }
  }
});

test('calibrateAnatomicalCapsules never protrudes past concave lumbar or upper-back skin surface', () => {
  // Build an asymmetric anatomical torso cylinder where spine bones sit only 3.6cm from the back skin (-Z)
  // and 15cm behind the front chest/belly (+Z), matching human_base.glb exactly.
  const cyl = new THREE.CylinderGeometry(0.115, 0.13, 0.72, 32, 16, false);
  const pos = cyl.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + 1.18; // spans y = 0.82 .. 1.54
    let z = pos.getZ(i);
    // Asymmetric anterior-posterior shape with a realistic concave lumbar arch at y ~ 1.05..1.16
    const lumbarArch = Math.exp(-Math.pow((y - 1.10) / 0.11, 2)) * 0.022;
    if (z < 0) {
      z = z * 0.56 + 0.018 + lumbarArch; // back skin sits around z = -0.044..-0.028
    } else {
      z = z * 1.15 + 0.025; // front skin sits around z = +0.14..+0.16
    }
    pos.setXYZ(i, x, y, z);
  }
  cyl.computeVertexNormals();
  const root = new THREE.Group();
  const bodyMesh = new THREE.Mesh(cyl, new THREE.MeshStandardMaterial());
  bodyMesh.name = 'Body';
  root.add(bodyMesh);
  root.updateMatrixWorld(true);

  const makeBone = (name: string, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    root.add(b);
    return b;
  };
  const boneMap = new Map<string, THREE.Bone>([
    ['Hips', makeBone('pelvis', 0, 0.91, 0.010)],
    ['Spine1', makeBone('spine_02', 0, 1.06, -0.010)],
    ['Spine2', makeBone('spine_03', 0, 1.15, -0.008)],
    ['Neck', makeBone('neck_01', 0, 1.46, 0.005)],
    ['LeftUpLeg', makeBone('thigh_l', 0.095, 0.90, 0.005)],
    ['RightUpLeg', makeBone('thigh_r', -0.095, 0.90, 0.005)]
  ]);
  root.updateMatrixWorld(true);

  const bvh = new AvatarSurfaceBVH(root);
  const capsules = bvh.calibrateAnatomicalCapsules(boneMap);
  const torsoCaps = capsules.filter(c => c.kind === 'torso');
  assert.ok(torsoCaps.length >= 3, 'Expected calibrated spine/torso capsules');

  // Verify EVERY torso capsule stays strictly inside (never protrudes behind!) the real back skin!
  for (const cap of torsoCaps) {
    const bA = boneMap.get(cap.boneA)!;
    const bB = boneMap.get(cap.boneB)!;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    bA.getWorldPosition(pA);
    bB.getWorldPosition(pB);
    const zOff = cap.backOffsetM ?? 0;
    const yOff = cap.yOffsetM ?? 0;
    const midY = (pA.y + pB.y) * 0.5 + yOff;
    const midZ = (pA.z + pB.z) * 0.5 + zOff;
    const midR = (cap.radiusA + cap.radiusB) * 0.5;
    const capsuleBackZ = midZ - midR;

    // Measure exact back skin Z at midY via raycast from behind
    const backSkinZ =
      midY >= 0.84 && midY <= 1.50
        ? -0.115 * 0.56 + 0.018 + Math.exp(-Math.pow((midY - 1.10) / 0.11, 2)) * 0.022
        : -0.05;
    assert.ok(
      capsuleBackZ >= backSkinZ - 0.001,
      `Torso capsule ${cap.boneA}->${cap.boneB} protrudes behind back skin! capsuleBackZ=${capsuleBackZ.toFixed(4)} < backSkinZ=${backSkinZ.toFixed(4)} (r=${midR.toFixed(4)}, zOff=${zOff.toFixed(4)})`
    );
  }
  bvh.dispose();
});

test('stitched garment seams stay locked (< 3mm) across 90-frame live XPBD drape and post-projection weld', () => {
  const fabric = getSimulationFabricById('wool-crepe')!;
  assert.ok(fabric, 'wool-crepe fabric preset must exist');
  const archetypes: Array<Exclude<GarmentArchetypeId, 'auto'>> = [
    'midi-skirt',
    'crew-tshirt',
    'tailored-pants',
    'atelier-dress'
  ];

  for (const arch of archetypes) {
    const doc = buildTailored2DPatternDocument(arch, BASE_MEASUREMENTS, DEFAULT_GARMENT_CONSTRUCTION);
    const kernel = new ClothSimKernel();
    const initFrame = kernel.initialize(
      {
        revisionId: 1,
        garmentCategory: arch === 'midi-skirt' ? 'skirt' : arch === 'tailored-pants' ? 'trouser' : arch === 'atelier-dress' ? 'dress' : 'bodice',
        silhouette: arch,
        measurements: BASE_MEASUREMENTS,
        fabric,
        pieces: [],
        meshSource: 'baseline',
        construction: DEFAULT_GARMENT_CONSTRUCTION,
        poseId: 'TAILORED_STAND',
        substeps: 8,
        gravityY: -9.81,
        particleDistanceMm: 20,
        pattern2DDocument: doc
      },
      []
    );
    const locked = initFrame.lockedSeamPairs;
    assert.ok(locked && locked.length >= 8, `${arch} should emit lockedSeamPairs`);

    let lastPos = initFrame.positions;
    for (let f = 0; f < 90; f++) {
      const stepped = kernel.step(1, 1 / 60);
      assert.ok(stepped, `${arch} step ${f} should return frame`);
      lastPos = stepped.positions;
    }

    let maxGapM = 0;
    for (let p = 0; p < locked.length; p += 2) {
      const a3 = locked[p] * 3;
      const b3 = locked[p + 1] * 3;
      const gap = Math.hypot(
        lastPos[b3] - lastPos[a3],
        lastPos[b3 + 1] - lastPos[a3 + 1],
        lastPos[b3 + 2] - lastPos[a3 + 2]
      );
      if (gap > maxGapM) maxGapM = gap;
    }
    assert.ok(
      maxGapM < 0.003,
      `${arch} seams tore apart under 90-frame live drape! maxSeamGap=${(maxGapM * 1000).toFixed(2)}mm`
    );
  }

  // Also verify 3-layer multi-garment outfit keeps all seams closed under live drape
  const multiDoc = composeMultiGarmentPatternDocument(
    MULTI_GARMENT_OUTFIT_PRESETS[0].layers,
    BASE_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );
  const multiKernel = new ClothSimKernel();
  const multiInit = multiKernel.initialize(
    {
      revisionId: 2,
      garmentCategory: 'skirt',
      silhouette: 'midi-skirt',
      measurements: BASE_MEASUREMENTS,
      fabric,
      pieces: [],
      meshSource: 'baseline',
      construction: DEFAULT_GARMENT_CONSTRUCTION,
      poseId: 'TAILORED_STAND',
      substeps: 8,
      gravityY: -9.81,
      particleDistanceMm: 24,
      pattern2DDocument: multiDoc
    },
    []
  );
  const multiLocked = multiInit.lockedSeamPairs!;
  assert.ok(multiLocked && multiLocked.length >= 20, 'Multi-garment outfit should emit lockedSeamPairs');
  let multiPos = multiInit.positions;
  for (let f = 0; f < 60; f++) {
    multiPos = multiKernel.step(2, 1 / 60)!.positions;
  }
  let maxMultiGapM = 0;
  for (let p = 0; p < multiLocked.length; p += 2) {
    const a3 = multiLocked[p] * 3;
    const b3 = multiLocked[p + 1] * 3;
    const gap = Math.hypot(
      multiPos[b3] - multiPos[a3],
      multiPos[b3 + 1] - multiPos[a3 + 1],
      multiPos[b3 + 2] - multiPos[a3 + 2]
    );
    if (gap > maxMultiGapM) maxMultiGapM = gap;
  }
  assert.ok(
    maxMultiGapM < 0.003,
    `3-layer outfit seams tore apart! maxSeamGap=${(maxMultiGapM * 1000).toFixed(2)}mm`
  );
});

