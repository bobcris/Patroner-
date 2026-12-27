import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOpenBoundaryRimTopology,
  buildQuotientExclusionGraph,
  buildTriangleOrientationTopology,
  createFrontierScratchBuffers,
  evalIpcBarrierStep,
  isQuotientGeodesicNeighbor,
  orderLoopVerticesByPCA,
  solveBilateralLegSeparationPass,
  solveDiscreteElasticRimPass,
  solveTriangleInversionBarrierPass,
  type BilateralLegTopology
} from '../worker/frontier-boundary-topology';
import { DatCollisionTruncator } from '../worker/nedo-physics-kernels';
import { ClothSimKernel } from '../worker/cloth-sim-kernel';
import { composeMultiGarmentPatternDocument } from '../runtime/pattern-2d-cad-engine';
import type { BodyMeasurements } from '../../../types';
import {
  DEFAULT_GARMENT_CONSTRUCTION,
  DEFAULT_PHYSICS_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type SkeletonColliderFrame
} from '../ports/simulation-ports';
import { getSimulationFabricById } from '../../../engine/fabric/simulation-fabric-library';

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

test('1. Quotient-manifold 2-ring exclusion welds cross-panel seams while preserving distant self-collision', () => {
  // Two 2x2 quad strips (panels A and B) separated by 6cm in rest space, sewn along edge (1-4) <-> (6-9)
  // Panel A vertices: 0..5 (2 cols x 3 rows -> 4 tris)
  // Panel B vertices: 6..11 (2 cols x 3 rows -> 4 tris)
  const indices = new Uint32Array([
    // Panel A
    0, 1, 3, 1, 4, 3,
    3, 4, 2, 4, 5, 2,
    // Panel B
    6, 7, 9, 7, 10, 9,
    9, 10, 8, 10, 11, 8
  ]);
  // Sew right edge of Panel A (1, 4, 5) to left edge of Panel B (6, 9, 8)
  const sewingPairs = [
    { a: 1, b: 6, strength: 98 },
    { a: 4, b: 9, strength: 98 },
    { a: 5, b: 8, strength: 98 }
  ];

  const graph = buildQuotientExclusionGraph(12, indices, sewingPairs);

  // Directly sewn vertices share the exact same quotient ID
  assert.equal(graph.vertexToQuotient[1], graph.vertexToQuotient[6]);
  assert.equal(graph.vertexToQuotient[4], graph.vertexToQuotient[9]);
  assert.equal(isQuotientGeodesicNeighbor(graph, 1, 6), true);

  // 1-ring across seam: vertex 0 (Panel A) -> seam 1/6 -> vertex 7 (Panel B) is 2 hops -> EXCLUDED!
  assert.equal(isQuotientGeodesicNeighbor(graph, 0, 7), true);
  assert.equal(isQuotientGeodesicNeighbor(graph, 3, 10), true);

  // Distant fold: add a third disconnected panel C (verts 12..14) -> MUST NOT be excluded!
  const indicesWithC = new Uint32Array([...indices, 12, 13, 14]);
  const graphC = buildQuotientExclusionGraph(15, indicesWithC, sewingPairs);
  assert.equal(isQuotientGeodesicNeighbor(graphC, 0, 12), false);
  assert.equal(isQuotientGeodesicNeighbor(graphC, 4, 14), false);

  // Verify DatCollisionTruncator skips sewn-seam VT pairs even when restPositions were 6cm apart!
  const dat = new DatCollisionTruncator();
  dat.setQuotientExclusionGraph(graph);
  const restPos = new Float32Array(12 * 3);
  const curPos = new Float32Array(12 * 3);
  const propPos = new Float32Array(12 * 3);
  const invMass = new Float32Array(12).fill(1);
  // Put Panel A at x = -0.04, Panel B at x = +0.04 in restPos (8cm apart),
  // but brought right together to 1mm gap at x = 0 in live pos (sewn seam!)
  for (let r = 0; r < 3; r++) {
    const y = 1.0 - r * 0.012;
    const aL = r === 0 ? 0 : r === 1 ? 3 : 2;
    const aR = r === 0 ? 1 : r === 1 ? 4 : 5;
    const bL = r === 0 ? 6 : r === 1 ? 9 : 8;
    const bR = r === 0 ? 7 : r === 1 ? 10 : 11;
    restPos[aL * 3] = -0.052; restPos[aL * 3 + 1] = y;
    restPos[aR * 3] = -0.040; restPos[aR * 3 + 1] = y;
    restPos[bL * 3] = 0.040; restPos[bL * 3 + 1] = y;
    restPos[bR * 3] = 0.052; restPos[bR * 3 + 1] = y;

    curPos[aL * 3] = -0.012; curPos[aL * 3 + 1] = y;
    curPos[aR * 3] = -0.0005; curPos[aR * 3 + 1] = y;
    curPos[bL * 3] = 0.0005; curPos[bL * 3 + 1] = y;
    curPos[bR * 3] = 0.012; curPos[bR * 3 + 1] = y;
  }
  propPos.set(curPos);
  dat.truncateAndSeparate(curPos, propPos, invMass, 12, indices, 0.011, 0.85, restPos, undefined, true);
  assert.equal(dat.lastActivePairCount, 0, 'Sewn-seam 2-ring VT pairs must produce 0 phantom self-collision pairs');
  assert.equal(dat.lastActiveEePairCount, 0, 'Sewn-seam 2-ring EE pairs must produce 0 phantom self-collision pairs');
});

test('2. C^2 IPC barrier vanishes smoothly at dHat and rises monotonically as d -> 0+', () => {
  const dHat = 0.006;
  const maxStep = 0.004;
  assert.equal(evalIpcBarrierStep(dHat, dHat, 0.42, maxStep), 0);
  assert.equal(evalIpcBarrierStep(dHat + 0.001, dHat, 0.42, maxStep), 0);

  // Near dHat: C^2 smooth turn-on means tiny value right below dHat (no step discontinuity!)
  const nearEdge = evalIpcBarrierStep(dHat * 0.98, dHat, 0.42, maxStep);
  assert.ok(nearEdge > 0 && nearEdge < 1e-4, `Expected smooth C^2 turn-on near dHat, got ${nearEdge}`);

  // Strictly monotonic as distance shrinks
  const pMid = evalIpcBarrierStep(dHat * 0.5, dHat, 0.42, maxStep);
  const pClose = evalIpcBarrierStep(dHat * 0.15, dHat, 0.42, maxStep);
  const pTiny = evalIpcBarrierStep(1e-6, dHat, 0.42, maxStep);
  assert.ok(pMid > nearEdge);
  assert.ok(pClose > pMid);
  assert.ok(pTiny >= pClose && pTiny <= maxStep);
});

test('3. 4th-order discrete biharmonic rim stabilizer preserves circular cuffs (zero shrinkage) while killing sawtooth & 180-deg wing flips', () => {
  // Build an open cylindrical cuff (3 rings x 16 verts: bottom rim 0..15, interior 16..31, top rim 32..47)
  const N = 16;
  const R = 0.05;
  const nVerts = N * 3;
  const restPos = new Float32Array(nVerts * 3);
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    const x = Math.cos(th) * R;
    const z = Math.sin(th) * R;
    // Bottom open rim ring (y = 0.80)
    restPos[i * 3] = x;
    restPos[i * 3 + 1] = 0.80;
    restPos[i * 3 + 2] = z;
    // Middle interior ring (y = 0.82)
    restPos[(N + i) * 3] = x;
    restPos[(N + i) * 3 + 1] = 0.82;
    restPos[(N + i) * 3 + 2] = z;
    // Top open rim ring (y = 0.84)
    restPos[(2 * N + i) * 3] = x;
    restPos[(2 * N + i) * 3 + 1] = 0.84;
    restPos[(2 * N + i) * 3 + 2] = z;
  }
  const triList: number[] = [];
  for (let i = 0; i < N; i++) {
    const nxt = (i + 1) % N;
    triList.push(i, nxt, N + i);
    triList.push(nxt, N + nxt, N + i);
    triList.push(N + i, N + nxt, 2 * N + i);
    triList.push(N + nxt, 2 * N + nxt, 2 * N + i);
  }
  const indices = new Uint32Array(triList);
  const topo = buildOpenBoundaryRimTopology(nVerts, indices, [], restPos);
  assert.equal(topo.nodeCount, N * 2, 'Both top and bottom open rings should be extracted');
  assert.ok(topo.wingCount >= N, 'Boundary-to-interior wing hinges should be extracted');

  // Test 3A: Perfect circle must experience ZERO radial shrinkage!
  const posCircle = new Float32Array(restPos);
  const prevCircle = new Float32Array(restPos);
  const invMass = new Float32Array(nVerts).fill(1);
  const scratch = createFrontierScratchBuffers();
  for (let step = 0; step < 12; step++) {
    solveDiscreteElasticRimPass(posCircle, prevCircle, invMass, topo, scratch, 0.16, 0.34, 0);
  }
  let meanR = 0;
  for (let i = 0; i < N; i++) {
    meanR += Math.hypot(posCircle[i * 3], posCircle[i * 3 + 2]);
  }
  meanR /= N;
  assert.ok(
    Math.abs(meanR - R) < 0.0002,
    `Circular cuff must NOT shrink under 4th-order biharmonic filter (expected ${R}, got ${meanR})`
  );

  // Test 3B: Alternating +-8mm sawtooth zigzag must be heavily damped while preserving mean radius!
  const posZig = new Float32Array(restPos);
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    const rPert = R + (i % 2 === 0 ? 0.008 : -0.008);
    posZig[i * 3] = Math.cos(th) * rPert;
    posZig[i * 3 + 2] = Math.sin(th) * rPert;
  }
  const prevZig = new Float32Array(posZig);
  const scratchZig = createFrontierScratchBuffers();
  for (let step = 0; step < 18; step++) {
    solveDiscreteElasticRimPass(posZig, prevZig, invMass, topo, scratchZig, 0.16, 0.34, 0);
  }
  let maxZigErr = 0;
  for (let i = 0; i < N; i++) {
    const rNow = Math.hypot(posZig[i * 3], posZig[i * 3 + 2]);
    maxZigErr = Math.max(maxZigErr, Math.abs(rNow - R));
  }
  assert.ok(maxZigErr < 0.0025, `Expected +-8mm sawtooth to decay below 2.5mm, got ${(maxZigErr * 1000).toFixed(2)}mm`);
});

test('4. Momentum-conserving signed-area triangle inversion barrier unfolds reflected triangles cleanly', () => {
  // 2x2 planar quad mesh (4 triangles sharing interior edges): flip vertex 0 across diagonal (1, 3) so tri 0 inverts!
  // Vertices: 0=(0,1,0), 1=(0.02,1,0), 2=(0.04,1,0), 3=(0,0.98,0), 4=(0.02,0.98,0), 5=(0.04,0.98,0)
  const restPos = new Float32Array([
    0.00, 1.00, 0,
    0.02, 1.00, 0,
    0.04, 1.00, 0,
    0.00, 0.98, 0,
    0.02, 0.98, 0,
    0.04, 0.98, 0
  ]);
  const indices = new Uint32Array([
    0, 3, 1, // tri 0 (shares edge 3-1 with tri 1)
    1, 3, 4, // tri 1
    1, 4, 2, // tri 2
    2, 4, 5  // tri 3
  ]);
  const topo = buildTriangleOrientationTopology(6, indices, restPos, restPos);
  const pos = new Float32Array(restPos);
  // Reflect vertex 0 across edge (3, 1) -> puts v0 at (0.02, 0.98, 0) + overshoot = (0.028, 0.972, 0)!
  pos[0] = 0.028;
  pos[1] = 0.972;
  const prev = new Float32Array(pos);
  const invMass = new Float32Array(6).fill(1);
  const scratch = createFrontierScratchBuffers();

  // Compute initial center of mass (momentum conservation check)
  let cmX0 = 0, cmY0 = 0, cmZ0 = 0;
  for (let i = 0; i < 6; i++) {
    cmX0 += pos[i * 3];
    cmY0 += pos[i * 3 + 1];
    cmZ0 += pos[i * 3 + 2];
  }

  for (let iter = 0; iter < 16; iter++) {
    solveTriangleInversionBarrierPass(pos, prev, invMass, topo, scratch, 0.25, 0.50);
  }

  // Verify tri 0 signed area (z-component of (v3-v0) x (v1-v0)) is now strictly POSITIVE!
  const e1x = pos[3 * 3] - pos[0];
  const e1y = pos[3 * 3 + 1] - pos[1];
  const e2x = pos[1 * 3] - pos[0];
  const e2y = pos[1 * 3 + 1] - pos[1];
  const signedAreaZ = 0.5 * (e1x * e2y - e1y * e2x);
  assert.ok(signedAreaZ > 0, `Reflected triangle must unfold to positive signed area, got ${signedAreaZ}`);

  // Verify exact linear momentum conservation (center of mass invariant!)
  let cmX1 = 0, cmY1 = 0, cmZ1 = 0;
  for (let i = 0; i < 6; i++) {
    cmX1 += pos[i * 3];
    cmY1 += pos[i * 3 + 1];
    cmZ1 += pos[i * 3 + 2];
  }
  assert.ok(
    Math.hypot(cmX1 - cmX0, cmY1 - cmY0, cmZ1 - cmZ0) < 1e-6,
    'Triangle inversion barrier must conserve total linear momentum exactly'
  );
});

test('5. 3D PCA principal-plane loop ordering recovers exact ring sequence on a 55-deg tilted wrist cuff', () => {
  const N = 12;
  const R = 0.04;
  const tilt = (55 * Math.PI) / 180;
  // Tilted orthonormal basis (u, v) in 3D space
  const ux = Math.cos(tilt), uy = Math.sin(tilt), uz = 0;
  const vx = 0, vy = 0, vz = 1;
  const pos = new Float32Array(N * 3);
  const shuffled: number[] = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    pos[i * 3] = 0.35 + R * (Math.cos(th) * ux + Math.sin(th) * vx);
    pos[i * 3 + 1] = 0.92 + R * (Math.cos(th) * uy + Math.sin(th) * vy);
    pos[i * 3 + 2] = 0.04 + R * (Math.cos(th) * uz + Math.sin(th) * vz);
    shuffled.push(i);
  }
  // Scramble order
  shuffled.sort((a, b) => ((a * 7) % N) - ((b * 7) % N));
  orderLoopVerticesByPCA(shuffled, pos);

  // Perimeter of ordered loop must equal exact regular 12-gon perimeter (within 1%)!
  let perim = 0;
  for (let i = 0; i < N; i++) {
    const a = shuffled[i] * 3;
    const b = shuffled[(i + 1) % N] * 3;
    perim += Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
  }
  const exactPerim = 2 * N * R * Math.sin(Math.PI / N);
  assert.ok(
    Math.abs(perim - exactPerim) / exactPerim < 0.01,
    `Tilted wrist cuff PCA loop perimeter mismatch: got ${perim.toFixed(4)}, expected ${exactPerim.toFixed(4)}`
  );
});

test('6. Dynamic bilateral medial-plane Voronoi separator keeps swinging Left/Right leg vertices strictly separated', () => {
  // Left thigh swung forward (+z = +0.10, x = +0.075), Right thigh swung backward (-z = -0.10, x = -0.075)
  const capAx = new Float32Array([0.075, -0.075]);
  const capAy = new Float32Array([0.85, 0.85]);
  const capAz = new Float32Array([0.04, -0.04]);
  const capAbx = new Float32Array([0.0, 0.0]);
  const capAby = new Float32Array([-0.40, -0.40]);
  const capAbz = new Float32Array([0.12, -0.12]);
  const capKind = new Uint8Array([1, 1]); // ClothSimKernel encoding: 1 = leg
  const capSide = new Uint8Array([1, 2]); // ClothSimKernel encoding: 1 = left, 2 = right

  const topo: BilateralLegTopology = {
    vertexCount: 2,
    legSide: new Int8Array([1, -1]),
    crotchSeamMask: new Uint8Array([0, 0]),
    hasBifurcatedLegs: true,
    restCrotchY: 0.78
  };

  // Intentionally cross Left vertex onto Right side (x = -0.03) and Right vertex onto Left side (x = +0.03)
  const pos = new Float32Array([-0.03, 0.65, 0.0, 0.03, 0.65, 0.0]);
  const prev = new Float32Array(pos);
  const invMass = new Float32Array([1, 1]);

  for (let s = 0; s < 10; s++) {
    solveBilateralLegSeparationPass(
      pos,
      prev,
      invMass,
      topo,
      0,
      0.86,
      0,
      1,
      0,
      2,
      capAx,
      capAy,
      capAz,
      capAbx,
      capAby,
      capAbz,
      capKind,
      capSide,
      0.005
    );
  }

  assert.ok(pos[0] > 0.002, `Left-leg vertex must be restored strictly to Left (+X) side, got x=${pos[0]}`);
  assert.ok(pos[3] < -0.002, `Right-leg vertex must be restored strictly to Right (-X) side, got x=${pos[3]}`);
});

test('7. End-to-end L0 Boxers + L1 Sweat under 12mm mesh + 11mm Self-Collision: zero crotch mix, zero NaN, smooth extremities', () => {
  const ribFabric = getSimulationFabricById('rib-knit-2x2')!;
  const terryFabric = getSimulationFabricById('french-terry')!;
  const outfitDoc = composeMultiGarmentPatternDocument(
    [
      {
        instanceId: 'g-boxers',
        archetypeId: 'boxer-briefs',
        label: 'Boxers',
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
  kernel.setSolverParams({
    substeps: 6,
    constraintIterations: 3,
    timeScale: 1.0,
    gravityY: -9.81,
    airDrag: 1.0,
    stretchStiffness: 1.0,
    selfCollisionOffsetMm: 11.0,
    datCollision: true,
    edgeEdgeCollision: true
  });
  let lastFrame: ReturnType<ClothSimKernel['step']> = kernel.initialize(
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
      pattern2DDocument: outfitDoc
    },
    []
  );

  // Step 20 frames static + 30 frames walking with live swinging thigh capsules!
  for (let f = 0; f < 20; f++) {
    lastFrame = kernel.step(1, 1 / 60);
  }

  const makeWalkSkel = (phase: number, prevPhase: number): SkeletonColliderFrame => {
    const swayX = Math.sin(phase) * 0.015;
    const prevSwayX = Math.sin(prevPhase) * 0.015;
    const bobY = Math.abs(Math.sin(phase)) * 0.010;
    const prevBobY = Math.abs(Math.sin(prevPhase)) * 0.010;
    const yaw = Math.sin(phase) * 0.05;
    const prevYaw = Math.sin(prevPhase) * 0.05;
    const leftThighZ = Math.sin(phase) * 0.14;
    const rightThighZ = -leftThighZ;
    const leftElbowZ = Math.sin(phase + Math.PI) * 0.07;
    const leftWristZ = Math.sin(phase + Math.PI - 0.25) * 0.15;
    const rightElbowZ = Math.sin(phase) * 0.07;
    const rightWristZ = Math.sin(phase - 0.25) * 0.15;
    const idQ: [number, number, number, number] = [0, 0, 0, 1];
    return {
      hipsDelta: [swayX, bobY, 0],
      hipsYawRad: yaw,
      waistOffsetY: bobY,
      bodyFitScale: 1.0,
      pelvisCenter: [swayX, 0.90 + bobY, 0],
      chestCenter: [swayX * 0.5, 1.24 + bobY, 0],
      chestOffsetY: bobY,
      chestFitScale: 1.0,
      chestYawRad: -yaw * 0.7,
      pelvisFrameDelta: [swayX - prevSwayX, bobY - prevBobY, 0],
      pelvisYawDelta: yaw - prevYaw,
      waistAnchor: { restPos: [0, 1.04, 0], livePos: [swayX, 1.04 + bobY, 0], restQuat: idQ, liveQuat: idQ },
      bustAnchor: { restPos: [0, 1.24, 0], livePos: [swayX * 0.5, 1.24 + bobY, 0], restQuat: idQ, liveQuat: idQ },
      capsules: [
        { ax: swayX, ay: 0.85 + bobY, az: 0, bx: swayX, by: 1.04 + bobY, bz: 0, radius: 0.146, radiusB: 0.106, kind: 'torso' },
        { ax: swayX, ay: 1.04 + bobY, az: 0, bx: swayX * 0.5, by: 1.31 + bobY, bz: 0, radius: 0.106, radiusB: 0.108, kind: 'torso' },
        { ax: swayX * 0.5 + 0.08, ay: 0.88 + bobY, az: 0, bx: swayX * 0.5 + 0.08, by: 0.48 + bobY, bz: leftThighZ, radius: 0.082, radiusB: 0.058, kind: 'leg', side: 'left' },
        { ax: swayX * 0.5 - 0.08, ay: 0.88 + bobY, az: 0, bx: swayX * 0.5 - 0.08, by: 0.48 + bobY, bz: rightThighZ, radius: 0.082, radiusB: 0.058, kind: 'leg', side: 'right' },
        { ax: swayX * 0.5 + 0.165, ay: 1.38 + bobY, az: 0, bx: swayX * 0.5 + 0.21, by: 1.12 + bobY, bz: leftElbowZ, radius: 0.050, radiusB: 0.042, kind: 'arm', side: 'left' },
        { ax: swayX * 0.5 + 0.21, ay: 1.12 + bobY, az: leftElbowZ, bx: swayX * 0.5 + 0.235, by: 0.87 + bobY, bz: leftWristZ, radius: 0.041, radiusB: 0.032, kind: 'arm', side: 'left' },
        { ax: swayX * 0.5 - 0.165, ay: 1.38 + bobY, az: 0, bx: swayX * 0.5 - 0.21, by: 1.12 + bobY, bz: rightElbowZ, radius: 0.050, radiusB: 0.042, kind: 'arm', side: 'right' },
        { ax: swayX * 0.5 - 0.21, ay: 1.12 + bobY, az: rightElbowZ, bx: swayX * 0.5 - 0.235, by: 0.87 + bobY, bz: rightWristZ, radius: 0.041, radiusB: 0.032, kind: 'arm', side: 'right' }
      ]
    };
  };

  for (let f = 0; f < 30; f++) {
    const phase = (f / 30) * Math.PI * 2;
    const prevPhase = ((f - 1) / 30) * Math.PI * 2;
    kernel.setSkeletonColliders(makeWalkSkel(phase, prevPhase));
    lastFrame = kernel.step(1, 1 / 60);
  }

  assert.ok(lastFrame !== null, 'Simulation must produce valid frames');
  const pos = lastFrame!.positions;
  for (let i = 0; i < pos.length; i++) {
    assert.ok(Number.isFinite(pos[i]), `Position coordinate ${i} must be finite`);
  }

  // Verify Left-leg and Right-leg inner-thigh boxer panels stay strictly separated below crotch saddle!
  const panels = lastFrame!.panels ?? [];
  let crossOverCount = 0;
  for (const p of panels) {
    const code = (p.pieceCode ?? '').toUpperCase();
    const isLeftLeg = code === 'UW-FL' || code === 'UW-BL';
    const isRightLeg = code === 'UW-FR' || code === 'UW-BR';
    if (!isLeftLeg && !isRightLeg) continue;
    for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) {
      const vx = pos[v * 3];
      const vy = pos[v * 3 + 1];
      if (vy < 0.72) {
        if (isLeftLeg && vx < -0.012) crossOverCount++;
        if (isRightLeg && vx > 0.012) crossOverCount++;
      }
    }
  }
  assert.equal(
    crossOverCount,
    0,
    `Expected ZERO cross-leg inner-thigh polygon penetrations during walking, found ${crossOverCount}`
  );
});
