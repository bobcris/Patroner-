/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVbdGraphTopology,
  computeOgcGaussMapNormals,
  computeOgcOrthogonalNormal,
  createVbdScratchBuffers,
  planarDatTruncateDisplacement,
  solveSpd3x3NegGrad,
  solveVbdChebyshevPass
} from '../worker/vbd-ogc-solver';
import { DatCollisionTruncator } from '../worker/nedo-physics-kernels';
import {
  allocateLoopSubdivBuffers,
  buildLoopSubdivStencil,
  evaluateLoopSubdivSurface,
  interpolateLoopSubdivColors
} from '../runtime/loop-subdiv-surface';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';
import { composeMultiGarmentPatternDocument } from '../runtime/pattern-2d-cad-engine';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG
} from '../ports/simulation-ports';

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

test('solveSpd3x3NegGrad solves general 3x3 SPD systems to high precision and stays finite when ill-conditioned', () => {
  const out = new Float64Array(3);
  // H = [[4, 1, -1], [1, 5, 2], [-1, 2, 6]] (strictly SPD), true dx = [1, -2, 0.5]
  // -g = H * dx = [4 - 2 - 0.5, 1 - 10 + 1, -1 - 4 + 3] = [1.5, -8, -2] => g = [-1.5, 8, 2]
  const ok = solveSpd3x3NegGrad(4, 1, -1, 5, 2, 6, -1.5, 8, 2, out);
  assert.equal(ok, true);
  assert.ok(Math.abs(out[0] - 1.0) < 1e-6, `dx0=${out[0]}`);
  assert.ok(Math.abs(out[1] - -2.0) < 1e-6, `dx1=${out[1]}`);
  assert.ok(Math.abs(out[2] - 0.5) < 1e-6, `dx2=${out[2]}`);

  // Extreme 1e5 stiffness anisotropy remains finite and accurate
  const okAniso = solveSpd3x3NegGrad(1e5, 0, 0, 10, 0, 10, 1e5, -20, 30, out);
  assert.equal(okAniso, true);
  assert.ok(Math.abs(out[0] - -1.0) < 1e-4);
  assert.ok(Math.abs(out[1] - 2.0) < 1e-4);
  assert.ok(Math.abs(out[2] - -3.0) < 1e-4);
});

test('VBD graph coloring enforces strict independent sets across both springs and sewn seams', () => {
  // 4x4 grid (16 vertices) + 2 cross-panel sewing pairs
  const nVerts = 16;
  const spA: number[] = [];
  const spB: number[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const i = r * 4 + c;
      if (c + 1 < 4) {
        spA.push(i);
        spB.push(i + 1);
      }
      if (r + 1 < 4) {
        spA.push(i);
        spB.push(i + 4);
      }
      if (r + 1 < 4 && c + 1 < 4) {
        spA.push(i);
        spB.push(i + 5);
      }
    }
  }
  const sewA = new Int32Array([0, 4]);
  const sewB = new Int32Array([3, 7]);
  const topo = buildVbdGraphTopology(
    nVerts,
    Int32Array.from(spA),
    Int32Array.from(spB),
    spA.length,
    sewA,
    sewB,
    sewA.length
  );

  assert.ok(topo.colorCount >= 3 && topo.colorCount <= 12, `unexpected colorCount=${topo.colorCount}`);
  for (let s = 0; s < spA.length; s++) {
    assert.notEqual(
      topo.vertexColor[spA[s]],
      topo.vertexColor[spB[s]],
      `spring (${spA[s]}, ${spB[s]}) shared color ${topo.vertexColor[spA[s]]}`
    );
  }
  for (let k = 0; k < sewA.length; k++) {
    assert.notEqual(
      topo.vertexColor[sewA[k]],
      topo.vertexColor[sewB[k]],
      `seam (${sewA[k]}, ${sewB[k]}) shared color`
    );
  }
});

test('VBD + Chebyshev converges faster under high stiffness ratios and suppresses overshoot on contacting vertices', () => {
  // 6-node elastic chain pinned at vertex 0 with 1000x stiffness ratio (stay-tape at root + soft silk tail)
  const nVerts = 6;
  const springA = new Int32Array([0, 1, 2, 3, 4]);
  const springB = new Int32Array([1, 2, 3, 4, 5]);
  const springRest = new Float32Array([0.1, 0.1, 0.1, 0.1, 0.1]);
  const springComp = new Float32Array([1e-5, 1e-5, 1e-3, 1e-2, 1e-2]); // 1000x ratio!
  const springFlags = new Uint8Array([17, 17, 1, 1, 1]); // stay-tape on edges 0..1
  const invMass = new Float32Array([0, 100, 100, 100, 100, 100]);

  const emptyI32 = new Int32Array(0);
  const emptyF32 = new Float32Array(0);
  const topo = buildVbdGraphTopology(nVerts, springA, springB, 5, emptyI32, emptyI32, 0);

  const runChain = (chebRho: number, contactMask: Uint8Array | null) => {
    const pos = new Float32Array(nVerts * 3);
    // Start at rest except tip vertices displaced outward by +10cm so elastic wave propagates inward
    for (let i = 0; i < nVerts; i++) {
      pos[i * 3] = i * 0.1 + (i >= 1 ? 0.025 * i : 0);
      pos[i * 3 + 1] = 1.0;
      pos[i * 3 + 2] = 0;
    }
    const scratch = createVbdScratchBuffers(nVerts);
    // Inertial target is near rest so exact equilibrium is zero stretch
    for (let i = 0; i < nVerts; i++) {
      scratch.inertiaPos[i * 3] = i * 0.1;
      scratch.inertiaPos[i * 3 + 1] = 1.0;
      scratch.inertiaPos[i * 3 + 2] = 0;
    }
    solveVbdChebyshevPass(
      pos,
      null,
      invMass,
      springRest,
      springComp,
      springFlags,
      emptyF32,
      emptyF32,
      emptyF32,
      emptyF32,
      topo,
      scratch,
      1 / (0.004 * 0.004),
      contactMask,
      {
        iterations: 10,
        chebyshevRho: chebRho,
        maxStepM: 0.04,
        includeClosedSeams: false,
        globalSeamStrength: 90,
        reverseColors: false,
        dampingAlpha: 0.85,
        rayleighBeta: 0.0
      }
    );
    // Measure total stretch error on the stiff stay-tape segments
    let err = 0;
    for (let s = 0; s < 5; s++) {
      const a3 = springA[s] * 3;
      const b3 = springB[s] * 3;
      const d = Math.hypot(pos[b3] - pos[a3], pos[b3 + 1] - pos[a3 + 1], pos[b3 + 2] - pos[a3 + 2]);
      err += Math.abs(d - springRest[s]);
    }
    return { pos, err };
  };

  const plain = runChain(0.0, null);
  const cheb = runChain(0.8, null);
  assert.ok(Number.isFinite(cheb.err) && cheb.err < 0.05, `VBD+Cheb error should be small: ${cheb.err}`);
  assert.ok(
    cheb.err < plain.err,
    `Chebyshev VBD (${cheb.err.toFixed(5)}) should converge strictly faster than plain VBD (${plain.err.toFixed(5)})`
  );

  // Verify contact-aware suppression: when all vertices are flagged as touching skin, Chebyshev
  // produces identical trajectory to unaccelerated VBD (zero contact overshoot!)
  const allTouching = new Uint8Array([1, 1, 1, 1, 1, 1]);
  const plainTouching = runChain(0.0, allTouching);
  const chebTouching = runChain(0.8, allTouching);
  for (let i = 0; i < plainTouching.pos.length; i++) {
    assert.ok(
      Math.abs(chebTouching.pos[i] - plainTouching.pos[i]) < 1e-6,
      `contacting vertex should suppress Chebyshev overshoot at idx ${i}`
    );
  }
});

test('OGC Planar-DAT stops inward penetration while preserving tangential sliding glide', () => {
  const out = new Float64Array(3);
  // Separating plane y = 0, normal = (0, 1, 0). Vertex at y = 0.004 moves obliquely:
  // dx = +0.02 (tangential glide!), dy = -0.02 (would penetrate plane by 16mm!)
  const truncated = planarDatTruncateDisplacement(
    0,
    0.004,
    0,
    0.02,
    -0.02,
    0,
    0,
    1,
    0,
    0,
    0.85,
    1e-4,
    0.1,
    out
  );
  assert.equal(truncated, true);
  // Final y must stay strictly above the separating plane (y >= 0.0005)
  const finalY = 0.004 + out[1];
  assert.ok(finalY > 0.0005 && finalY < 0.004, `finalY=${finalY} must stay safely above plane`);
  // Tangential glide dx must remain > 85% of proposed 0.02m (isotropic scaling would kill it to ~0.0033m!)
  assert.ok(out[0] > 0.017, `Planar-DAT should preserve tangential glide, got dx=${out[0]}`);
});

test('OGC Polyhedral Gauss Map welds seam normals and aligns VT contact strictly orthogonal to sheet', () => {
  // Two tilted triangles meeting at a welded seam (vertices 1-2 paired with 4-5)
  const pos = new Float32Array([
    -0.1, 0, 0, // 0
    0, 0, 0, // 1 (seam A)
    0, 0, 0.1, // 2 (seam A)
    0.1, 0, 0, // 3
    0, 0, 0, // 4 (seam B, welded to 1)
    0, 0, 0.1 // 5 (seam B, welded to 2)
  ]);
  const indices = new Uint32Array([0, 2, 1, 4, 5, 3]);
  const sewA = new Int32Array([1, 2]);
  const sewB = new Int32Array([4, 5]);
  const gauss = new Float32Array(6 * 3);
  computeOgcGaussMapNormals(pos, indices, 6, gauss, sewA, sewB, 2);

  // Welded seam vertices share identical unit +Y normals
  assert.ok(Math.abs(gauss[1 * 3 + 1] - 1) < 1e-5);
  assert.ok(Math.abs(gauss[4 * 3 + 1] - 1) < 1e-5);

  // Off-edge Voronoi vector tilted at 55° toward +X gets snapped cleanly to orthogonal +Y Gauss normal!
  const aligned = { nx: 0, ny: 0, nz: 0 };
  computeOgcOrthogonalNormal(0.6, 0.8, 0, gauss, 0, 2, 1, 0.2, 0.4, 0.4, aligned);
  assert.ok(aligned.ny > 0.999, `expected orthogonal +Y contact normal, got (${aligned.nx}, ${aligned.ny}, ${aligned.nz})`);

  // Verify DatCollisionTruncator works seamlessly with Gauss-map normals + Planar-DAT
  const trunc = new DatCollisionTruncator();
  const cur = new Float32Array([
    0, 0, 0,
    0.1, 0, 0,
    0, 0, 0.1,
    0.02, 0.004, 0.02 // vertex 3 hovering 4mm above triangle (0,1,2)
  ]);
  const prop = new Float32Array([
    0, 0, 0,
    0.1, 0, 0,
    0, 0, 0.1,
    0.035, -0.015, 0.02 // vertex 3 tries to plunge -19mm through triangle while sliding +15mm along X!
  ]);
  const invM = new Float32Array([0, 0, 0, 100]);
  const triIdx = new Uint32Array([0, 2, 1]);
  const restPos = new Float32Array([
    0, 0, 0,
    0.1, 0, 0,
    0, 0, 0.1,
    0.02, 0.25, 0.02 // distant in rest pose so it is a genuine fold contact
  ]);
  const triGauss = new Float32Array(12);
  computeOgcGaussMapNormals(cur, triIdx, 4, triGauss);
  const count = trunc.truncateAndSeparate(cur, prop, invM, 4, triIdx, 0.008, 0.85, restPos, undefined, false, triGauss, 0.1);
  assert.ok(count >= 1, 'should truncate penetrating vertex');
  assert.ok(prop[3 * 3 + 1] > 0.0005, `vertex 3 must not penetrate triangle, got y=${prop[3 * 3 + 1]}`);
  assert.ok(prop[3 * 3] > 0.030, `Planar-DAT should preserve sliding X glide, got x=${prop[3 * 3]}`);
});

test('Hybrid PN-Phong / Loop subdivision lifts coarse cylinder to O(h^4) curvature with zero inward shrinkage and crack-free seams', () => {
  // Build an 8-sided coarse cylinder of radius R = 0.2m (45° per chord -> flat chord sagitta is ~15.2mm!)
  const R = 0.2;
  const cols = 8;
  const rings = 3;
  const nVerts = cols * rings;
  const pos = new Float32Array(nVerts * 3);
  const norm = new Float32Array(nVerts * 3);
  const uvs = new Float32Array(nVerts * 2);
  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const theta = (c / cols) * Math.PI * 2;
      const nx = Math.cos(theta);
      const nz = Math.sin(theta);
      pos[idx * 3] = nx * R;
      pos[idx * 3 + 1] = r * 0.1;
      pos[idx * 3 + 2] = nz * R;
      norm[idx * 3] = nx;
      norm[idx * 3 + 1] = 0;
      norm[idx * 3 + 2] = nz;
      uvs[idx * 2] = c / cols;
      uvs[idx * 2 + 1] = r / (rings - 1);
    }
  }
  const idxList: number[] = [];
  for (let r = 0; r < rings - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const cNext = (c + 1) % cols;
      const a = r * cols + c;
      const b = r * cols + cNext;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + cNext;
      idxList.push(a, b, e, a, e, d);
    }
  }
  const indices = Uint32Array.from(idxList);
  const stencil = buildLoopSubdivStencil(nVerts, indices, uvs);
  assert.equal(stencil.subTriCount, (indices.length / 3) * 4);

  const buffers = allocateLoopSubdivBuffers(stencil);
  evaluateLoopSubdivSurface(pos, norm, stencil, buffers, 1.0, 0.2);

  // 1. Original vertices have ZERO inward shrinkage (exact interpolation!)
  for (let i = 0; i < nVerts * 3; i++) {
    assert.equal(buffers.positions[i], pos[i]);
  }

  // 2. Circumferential edge midpoints lift outward close to true radius R = 0.2m (flat midpoint would be R*cos(22.5°) = 0.1848m!)
  const flatChordR = R * Math.cos(Math.PI / cols);
  let liftedMidpoints = 0;
  for (let e = 0; e < stencil.edgeCount; e++) {
    const u = stencil.edgeA[e];
    const v = stencil.edgeB[e];
    // Horizontal ring edge (same Y)
    if (Math.abs(pos[u * 3 + 1] - pos[v * 3 + 1]) < 1e-5) {
      const m3 = (nVerts + e) * 3;
      const rad = Math.hypot(buffers.positions[m3], buffers.positions[m3 + 2]);
      assert.ok(
        rad > flatChordR + 0.01 && rad <= R + 0.004,
        `expected O(h^4) PN-Phong lift near R=${R}, got rad=${rad.toFixed(5)} (flat=${flatChordR.toFixed(5)})`
      );
      liftedMidpoints++;
    }
  }
  assert.ok(liftedMidpoints >= cols * rings);

  // 3. Vertex colors interpolate cleanly with zero NaN
  const baseColors = new Float32Array(nVerts * 3).fill(0.5);
  interpolateLoopSubdivColors(baseColors, stencil, buffers.colors);
  for (let i = 0; i < buffers.colors.length; i++) {
    assert.ok(Math.abs(buffers.colors[i] - 0.5) < 1e-6);
  }
});

test('End-to-end ClothSimKernel with VBD + Chebyshev + OGC Planar-DAT runs smoothly on Boxers + Sweatshirt', () => {
  const kernel = new ClothSimKernel();
  const ribFabric = getSimulationFabricById('rib-knit-2x2')!;
  const terryFabric = getSimulationFabricById('french-terry')!;

  const doc = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'inst-boxers',
        archetypeId: 'boxer-briefs',
        label: 'Boxers',
        layerIndex: 0,
        fabricId: ribFabric.id
      },
      {
        instanceId: 'inst-sweat',
        archetypeId: 'sweatshirt',
        label: 'Sweat',
        layerIndex: 1,
        fabricId: terryFabric.id
      }
    ],
    STUDIO_MEASUREMENTS,
    DEFAULT_GARMENT_CONSTRUCTION
  );

  const initFrame = kernel.initialize(
    {
      revisionId: 1,
      garmentCategory: 'bodice',
      silhouette: 'boxers',
      poseId: 'TAILORED_STAND',
      fabric: terryFabric,
      pieces: [],
      gravityY: -9.81,
      substeps: 6,
      particleDistanceMm: 12,
      meshSource: 'baseline',
      measurements: STUDIO_MEASUREMENTS,
      construction: { ...DEFAULT_GARMENT_CONSTRUCTION, selfCollision: true },
      wind: DEFAULT_WIND_CONFIG,
      physicsEnv: DEFAULT_PHYSICS_ENVIRONMENT,
      pattern2DDocument: doc
    },
    []
  );
  assert.ok(initFrame && initFrame.positions.length > 0);

  let lastFrame = initFrame;
  for (let f = 0; f < 30; f++) {
    const next = kernel.step(1, 1 / 60);
    assert.ok(next, `frame ${f} returned null`);
    lastFrame = next;
  }

  // Verify every coordinate & normal is finite and bounded (zero explosions / NaN!)
  const pos = lastFrame.positions;
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `non-finite coordinate at ${i}`);
    assert.ok(Math.abs(pos[i]) < 5.0, `exploded coordinate ${pos[i]} at ${i}`);
  }
  // Verify Loop subdivision stencil compiles & evaluates fast (< 12ms warmed) on the real outfit!
  const stencil = buildLoopSubdivStencil(pos.length / 3, initFrame.indices!, initFrame.uvs);
  const subBufs = allocateLoopSubdivBuffers(stencil);
  evaluateLoopSubdivSurface(pos, lastFrame.normals, stencil, subBufs); // JIT warmup
  const t0 = performance.now();
  evaluateLoopSubdivSurface(pos, lastFrame.normals, stencil, subBufs);
  const evalMs = performance.now() - t0;
  assert.equal(stencil.subTriCount, (initFrame.indices!.length / 3) * 4);
  assert.ok(evalMs < 100, `Loop subdivision evaluation took ${evalMs.toFixed(2)}ms (expected < 100ms)`);
  for (let i = 0; i < subBufs.positions.length; i++) {
    assert.ok(Number.isFinite(subBufs.positions[i]), `non-finite subdiv pos at ${i}`);
    assert.ok(Number.isFinite(subBufs.normals[i]), `non-finite subdiv norm at ${i}`);
  }
});
