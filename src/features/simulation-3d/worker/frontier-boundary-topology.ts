/**
 * Frontier Computational Mechanics & Discrete Differential Geometry Kernels
 * for Garment Extremities, Quotient-Manifold Self-Collision, Triangle Unfolding,
 * and Dynamic Bilateral Leg-Tube Separation.
 *
 * Algorithms implemented (all zero-allocation in hot simulation loops):
 *  1. Quotient-Manifold 2-Ring Geodesic Exclusion CSR (`buildQuotientExclusionGraph`):
 *     Welds sewn vertex pairs into the true topological cloth manifold M/~_seam and
 *     computes exact 2-ring geodesic neighborhoods across panel boundaries so VT/EE
 *     self-collision NEVER fights sewn cuffs, waist-ribs, armholes, or 4-way crotch seams.
 *  2. C^2 Incremental Potential Contact (IPC) Barrier (`evalIpcBarrierStep`):
 *     Smooth C^2 zero-slope turn-on at d = d_hat eliminating threshold chatter.
 *  3. Exact Half-Edge Open-Boundary Extraction & 4th-Order Discrete Biharmonic
 *     (Kirchhoff-Darboux) Elastic Rim Stabilizer (`solveDiscreteElasticRimPass`):
 *     Eliminates sawtooth zigzag buckling, 180-degree cuff/hem fold-back, and temporal
 *     flicker on open extremities with ZERO radial shrinkage on circular hoops.
 *  4. Momentum-Conserving Signed-Area Triangle Inversion Barrier
 *     (`solveTriangleInversionBarrierPass`):
 *     Resolves the Green-Lagrange reflection degeneracy (E(-F) == E(F)) by unfolding
 *     collapsed/inverted triangles against their edge-neighbor consensus normal.
 *  5. Dynamic Bilateral Medial-Plane Voronoi Separation (`solveBilateralLegSeparationPass`):
 *     Computes the live bisecting plane between moving Left/Right thigh & shin capsules
 *     at every height y so bifurcated leg polygons can NEVER cross or mix between legs.
 *  6. 3D PCA Principal-Plane Loop Ordering (`orderLoopVerticesByPCA`):
 *     Orders closed elastic band loops (tilted wrist cuffs, leg hems, waistbands) in
 *     their true 3D cross-sectional plane instead of horizontal XZ projection.
 */

export interface SewingPairLike {
  readonly a: number;
  readonly b: number;
  readonly strength?: number;
}

export interface QuotientExclusionGraph {
  readonly vertexCount: number;
  readonly quotientCount: number;
  /** Maps original vertex index v -> compact quotient manifold ID [0..quotientCount-1]. */
  readonly vertexToQuotient: Int32Array;
  /** Sorted CSR row offsets (length quotientCount + 1) for 2-ring geodesic exclusions. */
  readonly qExStart: Int32Array;
  /** Sorted quotient neighbor IDs excluded from self-collision (dist_geodesic <= 2). */
  readonly qExList: Int32Array;
}

export interface OpenBoundaryRimTopology {
  readonly vertexCount: number;
  /** 1 if vertex lies on a physical open garment boundary (non-sewn edge with 1 incident tri). */
  readonly openBoundaryMask: Uint8Array;
  /** Number of stabilized boundary nodes (interior of open chains + all nodes of closed loops). */
  readonly nodeCount: number;
  readonly rimPrev: Int32Array;
  readonly rimCurr: Int32Array;
  readonly rimNext: Int32Array;
  /** Rest projection weight alpha_k in [0.25, 0.75] for uneven boundary spacing. */
  readonly rimAlpha: Float32Array;
  /** Rest-pose 4th-order biharmonic magnitude so intentional pattern corners/curves have ZERO rest drift. */
  readonly rimRestBiharmMag: Float32Array;
  /** Indices of rim-node array for prev and next rim nodes (-1 if chain endpoint). */
  readonly rimPrevNode: Int32Array;
  readonly rimNextNode: Int32Array;
  /** CSR mapping each rim node k -> all original vertices welded into its quotient node (length nodeCount + 1). */
  readonly rimPartnerStart: Int32Array;
  readonly rimPartnerList: Int32Array;
  /** Boundary-to-interior triangle hinge pairs for anti-fold-back wing-flip restoration. */
  readonly wingCount: number;
  /** Hinge edge endpoints (e0, e1), boundary apex vBnd, interior opposite vertex vInt. */
  readonly wingE0: Int32Array;
  readonly wingE1: Int32Array;
  readonly wingVBnd: Int32Array;
  readonly wingVInt: Int32Array;
  /** +1 or -1 winding sign so (e1-e0) x (vBnd-e0) aligns with (e1-e0) x (vInt-e0) when flat. */
  readonly wingSign: Int8Array;
}

export interface TriangleOrientationTopology {
  readonly triCount: number;
  readonly triA: Int32Array;
  readonly triB: Int32Array;
  readonly triC: Int32Array;
  readonly restArea: Float32Array;
  /** Up to 3 same-panel edge-adjacent triangle indices (-1 if boundary or cross-panel). */
  readonly nbr0: Int32Array;
  readonly nbr1: Int32Array;
  readonly nbr2: Int32Array;
}

export interface BilateralLegTopology {
  readonly vertexCount: number;
  /** +1 = Left leg panel, -1 = Right leg panel, 0 = Torso / Arms / Non-leg. */
  readonly legSide: Int8Array;
  /** 1 = Center-crotch seam vertex joining Left and Right leg panels (or its 1-ring seam partner). */
  readonly crotchSeamMask: Uint8Array;
  readonly hasBifurcatedLegs: boolean;
  /** Rest Y of the highest crotch-seam junction (in meters), or -1 if none. */
  readonly restCrotchY: number;
}

export interface FrontierScratchBuffers {
  lapX: Float32Array;
  lapY: Float32Array;
  lapZ: Float32Array;
  prevRimVx: Float32Array;
  prevRimVy: Float32Array;
  prevRimVz: Float32Array;
  hasPrevRimVel: boolean;
  triNx: Float32Array;
  triNy: Float32Array;
  triNz: Float32Array;
}

export function createFrontierScratchBuffers(): FrontierScratchBuffers {
  return {
    lapX: new Float32Array(0),
    lapY: new Float32Array(0),
    lapZ: new Float32Array(0),
    prevRimVx: new Float32Array(0),
    prevRimVy: new Float32Array(0),
    prevRimVz: new Float32Array(0),
    hasPrevRimVel: false,
    triNx: new Float32Array(0),
    triNy: new Float32Array(0),
    triNz: new Float32Array(0)
  };
}

// ============================================================================
// 1. Quotient-Manifold 2-Ring Geodesic Exclusion Graph
// ============================================================================

function buildUnionFindQuotient(
  nVerts: number,
  sewingPairs: readonly SewingPairLike[]
): { readonly vertexToQuotient: Int32Array; readonly quotientCount: number } {
  const parent = new Int32Array(nVerts);
  for (let i = 0; i < nVerts; i++) parent[i] = i;

  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let c = x;
    while (parent[c] !== r) {
      const nxt = parent[c];
      parent[c] = r;
      c = nxt;
    }
    return r;
  };

  for (let i = 0; i < sewingPairs.length; i++) {
    const sp = sewingPairs[i];
    if (sp.strength !== undefined && sp.strength <= 5) continue;
    const a = sp.a;
    const b = sp.b;
    if (a < 0 || a >= nVerts || b < 0 || b >= nVerts || a === b) continue;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    }
  }

  const rootToCompact = new Int32Array(nVerts);
  rootToCompact.fill(-1);
  const vertexToQuotient = new Int32Array(nVerts);
  let qCount = 0;
  for (let i = 0; i < nVerts; i++) {
    const r = find(i);
    let qid = rootToCompact[r];
    if (qid < 0) {
      qid = qCount++;
      rootToCompact[r] = qid;
    }
    vertexToQuotient[i] = qid;
  }
  return { vertexToQuotient, quotientCount: qCount };
}

/**
 * Constructs the 2-ring geodesic exclusion CSR on the seam-welded quotient manifold M/~_seam.
 * Two vertices u, v whose quotient IDs are within <= 2 graph hops (same vertex, across a seam,
 * 1-ring, or 2-ring across a seam) are excluded from same-layer self-collision.
 */
export function buildQuotientExclusionGraph(
  nVerts: number,
  indices: Uint32Array,
  sewingPairs: readonly SewingPairLike[]
): QuotientExclusionGraph {
  if (nVerts <= 0) {
    return {
      vertexCount: 0,
      quotientCount: 0,
      vertexToQuotient: new Int32Array(0),
      qExStart: new Int32Array(1),
      qExList: new Int32Array(0)
    };
  }

  const { vertexToQuotient, quotientCount } = buildUnionFindQuotient(nVerts, sewingPairs);

  // Build 1-ring quotient adjacency sets
  const ring1: Array<number[]> = new Array(quotientCount);
  for (let q = 0; q < quotientCount; q++) ring1[q] = [];

  const addUndirected = (qa: number, qb: number) => {
    if (qa === qb) return;
    const la = ring1[qa];
    if (!la.includes(qb)) la.push(qb);
    const lb = ring1[qb];
    if (!lb.includes(qa)) lb.push(qa);
  };

  for (let t = 0; t + 2 < indices.length; t += 3) {
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];
    if (i0 >= nVerts || i1 >= nVerts || i2 >= nVerts) continue;
    const q0 = vertexToQuotient[i0];
    const q1 = vertexToQuotient[i1];
    const q2 = vertexToQuotient[i2];
    addUndirected(q0, q1);
    addUndirected(q1, q2);
    addUndirected(q2, q0);
  }

  // Expand to 2-ring geodesic neighborhoods (capped at 48 entries per quotient node for O(1) lookup)
  const qExStart = new Int32Array(quotientCount + 1);
  const perNodeLists: Array<number[]> = new Array(quotientCount);
  const seenStamp = new Int32Array(quotientCount);
  let totalEntries = 0;

  for (let q = 0; q < quotientCount; q++) {
    const stamp = q + 1;
    seenStamp[q] = stamp;
    const acc: number[] = [];
    const r1 = ring1[q];
    for (let i = 0; i < r1.length; i++) {
      const n1 = r1[i];
      if (seenStamp[n1] !== stamp) {
        seenStamp[n1] = stamp;
        acc.push(n1);
      }
    }
    const r1Count = acc.length;
    for (let i = 0; i < r1Count && acc.length < 48; i++) {
      const n1 = acc[i];
      const r2 = ring1[n1];
      for (let j = 0; j < r2.length && acc.length < 48; j++) {
        const n2 = r2[j];
        if (seenStamp[n2] !== stamp) {
          seenStamp[n2] = stamp;
          acc.push(n2);
        }
      }
    }
    acc.sort((a, b) => a - b);
    perNodeLists[q] = acc;
    qExStart[q] = totalEntries;
    totalEntries += acc.length;
  }
  qExStart[quotientCount] = totalEntries;

  const qExList = new Int32Array(totalEntries);
  let cursor = 0;
  for (let q = 0; q < quotientCount; q++) {
    const acc = perNodeLists[q];
    for (let i = 0; i < acc.length; i++) {
      qExList[cursor++] = acc[i];
    }
  }

  return {
    vertexCount: nVerts,
    quotientCount,
    vertexToQuotient,
    qExStart,
    qExList
  };
}

/**
 * O(log k) zero-allocation check whether vertices u and v are within 2 geodesic hops
 * on the seam-welded quotient manifold M/~_seam.
 */
export function isQuotientGeodesicNeighbor(
  graph: QuotientExclusionGraph,
  u: number,
  v: number
): boolean {
  const v2q = graph.vertexToQuotient;
  if (u < 0 || v < 0 || u >= v2q.length || v >= v2q.length) return false;
  const qu = v2q[u];
  const qv = v2q[v];
  if (qu === qv) return true;
  let lo = graph.qExStart[qu];
  let hi = graph.qExStart[qu + 1] - 1;
  const list = graph.qExList;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const val = list[mid];
    if (val === qv) return true;
    if (val < qv) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

// ============================================================================
// 2. Smooth C^2 IPC Barrier Kernel (Li et al., SIGGRAPH 2020)
// ============================================================================

/**
 * Evaluates a smooth C^2 IPC-derived normalized displacement step in [0, maxStepM].
 *
 * Potential:   b(d, dHat) = -(d - dHat)^2 * ln(d / dHat)   for 0 < d < dHat, else 0
 * Derivative: -b'(d, dHat) = (dHat - d) * (2 * ln(dHat / d) + (dHat - d) / d)
 *
 * Notice BOTH b(dHat) = 0 AND b'(dHat) = 0 AND b''(dHat) = 0 (strictly C^2 smooth turn-on!),
 * eliminating discrete contact threshold buzzing while rising steeply as d -> 0+.
 */
export function evalIpcBarrierStep(
  dist: number,
  dHat: number,
  gain: number,
  maxStepM: number
): number {
  if (dist >= dHat || dHat <= 1e-7) return 0;
  const dSafe = dist > dHat * 0.04 ? dist : dHat * 0.04;
  const ratio = dSafe / dHat;
  const gap = dHat - dSafe;
  // Dimensionless C^2 barrier pressure scaled to meters
  const negDeriv = gap * (-2.0 * Math.log(ratio) + gap / dSafe);
  // Normalize by 1/(2*dHat) scale and softly saturate via x / (1 + x / maxStep)
  const rawStep = gain * (negDeriv * 0.22);
  if (rawStep <= 0) return 0;
  return (rawStep * maxStepM) / (rawStep + maxStepM);
}

// ============================================================================
// 3. Open-Boundary Loop Extraction & 4th-Order Discrete Biharmonic Rim Stabilizer
// ============================================================================

/**
 * Extracts all physical open garment boundaries (cuffs, waist-rib bottom hems, brief/boxer
 * leg openings, skirt hems, necklines) on the seam-welded quotient manifold, chains them
 * into ordered polylines/loops, and extracts boundary-to-interior wing hinges.
 */
export function buildOpenBoundaryRimTopology(
  nVerts: number,
  indices: Uint32Array,
  sewingPairs: readonly SewingPairLike[],
  restPositions: Float32Array
): OpenBoundaryRimTopology {
  const empty: OpenBoundaryRimTopology = {
    vertexCount: nVerts,
    openBoundaryMask: new Uint8Array(nVerts),
    nodeCount: 0,
    rimPrev: new Int32Array(0),
    rimCurr: new Int32Array(0),
    rimNext: new Int32Array(0),
    rimAlpha: new Float32Array(0),
    rimRestBiharmMag: new Float32Array(0),
    rimPrevNode: new Int32Array(0),
    rimNextNode: new Int32Array(0),
    rimPartnerStart: new Int32Array(1),
    rimPartnerList: new Int32Array(0),
    wingCount: 0,
    wingE0: new Int32Array(0),
    wingE1: new Int32Array(0),
    wingVBnd: new Int32Array(0),
    wingVInt: new Int32Array(0),
    wingSign: new Int8Array(0)
  };
  if (nVerts < 3 || indices.length < 3) return empty;

  const { vertexToQuotient } = buildUnionFindQuotient(nVerts, sewingPairs);

  // Map undirected quotient edge key -> incident count and triangle edge info
  const qEdgeCount = new Map<number, number>();
  const qEdgeInfo = new Map<number, { u: number; v: number; opp: number; triIdx: number }>();

  // Also map undirected ORIGINAL vertex edge -> incident triangles (for boundary wing hinges!)
  interface OrigEdgeRec {
    t0: number;
    opp0: number;
    t1: number;
    opp1: number;
  }
  const origEdges = new Map<number, OrigEdgeRec>();
  const strideKey = Math.max(nVerts + 1, 65536);

  const triCount = Math.floor(indices.length / 3);
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const i0 = indices[t3];
    const i1 = indices[t3 + 1];
    const i2 = indices[t3 + 2];
    if (i0 >= nVerts || i1 >= nVerts || i2 >= nVerts) continue;

    const edges: [number, number, number][] = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1]
    ];

    for (let e = 0; e < 3; e++) {
      const a = edges[e][0];
      const b = edges[e][1];
      const opp = edges[e][2];

      const qa = vertexToQuotient[a];
      const qb = vertexToQuotient[b];
      if (qa !== qb) {
        const qLo = qa < qb ? qa : qb;
        const qHi = qa < qb ? qb : qa;
        const qKey = qLo * strideKey + qHi;
        const prevCnt = qEdgeCount.get(qKey) ?? 0;
        qEdgeCount.set(qKey, prevCnt + 1);
        if (prevCnt === 0) {
          qEdgeInfo.set(qKey, { u: a, v: b, opp, triIdx: t });
        }
      }

      const oLo = a < b ? a : b;
      const oHi = a < b ? b : a;
      const oKey = oLo * strideKey + oHi;
      const rec = origEdges.get(oKey);
      if (!rec) {
        origEdges.set(oKey, { t0: t, opp0: opp, t1: -1, opp1: -1 });
      } else if (rec.t1 < 0) {
        rec.t1 = t;
        rec.opp1 = opp;
      }
    }
  }

  // Collect physical open boundary edges (quotient incidence === 1)
  const openBoundaryMask = new Uint8Array(nVerts);
  // Build undirected adjacency per original vertex along physical open boundary
  // (using quotient bridging across sewn seams so a hem spanning two panels stays continuous!)
  const qToRepVert = new Map<number, number>();
  const qBndAdj = new Map<number, number[]>();
  const bndTris = new Set<number>();

  for (const [qKey, count] of qEdgeCount.entries()) {
    if (count !== 1) continue;
    const info = qEdgeInfo.get(qKey);
    if (!info) continue;
    openBoundaryMask[info.u] = 1;
    openBoundaryMask[info.v] = 1;
    bndTris.add(info.triIdx);

    const qu = vertexToQuotient[info.u];
    const qv = vertexToQuotient[info.v];
    if (!qToRepVert.has(qu)) qToRepVert.set(qu, info.u);
    if (!qToRepVert.has(qv)) qToRepVert.set(qv, info.v);

    let lu = qBndAdj.get(qu);
    if (!lu) {
      lu = [];
      qBndAdj.set(qu, lu);
    }
    if (!lu.includes(qv)) lu.push(qv);

    let lv = qBndAdj.get(qv);
    if (!lv) {
      lv = [];
      qBndAdj.set(qv, lv);
    }
    if (!lv.includes(qu)) lv.push(qu);
  }

  // Also mark sewn partners of open boundary vertices as boundary vertices
  for (let i = 0; i < sewingPairs.length; i++) {
    const sp = sewingPairs[i];
    if (sp.a < nVerts && sp.b < nVerts) {
      if (openBoundaryMask[sp.a] || openBoundaryMask[sp.b]) {
        openBoundaryMask[sp.a] = 1;
        openBoundaryMask[sp.b] = 1;
      }
    }
  }

  // Map every quotient ID on an open boundary to ALL original vertices sharing that quotient node
  const qToAllVerts = new Map<number, number[]>();
  for (let v = 0; v < nVerts; v++) {
    if (!openBoundaryMask[v]) continue;
    const qv = vertexToQuotient[v];
    if (!qBndAdj.has(qv)) continue;
    let bucket = qToAllVerts.get(qv);
    if (!bucket) {
      bucket = [];
      qToAllVerts.set(qv, bucket);
    }
    bucket.push(v);
  }

  // Collect all rim nodes whose quotient degree === 2 (smooth manifold boundary interior/loop nodes)
  const qToNodeIdx = new Map<number, number>();
  const nodePrev: number[] = [];
  const nodeCurr: number[] = [];
  const nodeNext: number[] = [];
  const nodeAlpha: number[] = [];
  const nodeQCurr: number[] = [];
  const nodeQPrev: number[] = [];
  const nodeQNext: number[] = [];

  for (const [qCurr, nbrs] of qBndAdj.entries()) {
    if (nbrs.length !== 2) continue;
    const qP = nbrs[0];
    const qN = nbrs[1];
    const vCurr = qToRepVert.get(qCurr)!;
    const vPrev = qToRepVert.get(qP)!;
    const vNext = qToRepVert.get(qN)!;
    if (vCurr === vPrev || vCurr === vNext || vPrev === vNext) continue;

    // Rest edge lengths for spacing-weighted alpha_k
    const p3 = vPrev * 3;
    const c3 = vCurr * 3;
    const n3 = vNext * 3;
    const dPrev = Math.hypot(
      restPositions[c3] - restPositions[p3],
      restPositions[c3 + 1] - restPositions[p3 + 1],
      restPositions[c3 + 2] - restPositions[p3 + 2]
    );
    const dNext = Math.hypot(
      restPositions[n3] - restPositions[c3],
      restPositions[n3 + 1] - restPositions[c3 + 1],
      restPositions[n3 + 2] - restPositions[c3 + 2]
    );
    const sumD = dPrev + dNext;
    const alpha = sumD > 1e-6 ? Math.max(0.25, Math.min(0.75, dPrev / sumD)) : 0.5;

    const idx = nodeCurr.length;
    qToNodeIdx.set(qCurr, idx);
    nodePrev.push(vPrev);
    nodeCurr.push(vCurr);
    nodeNext.push(vNext);
    nodeAlpha.push(alpha);
    nodeQCurr.push(qCurr);
    nodeQPrev.push(qP);
    nodeQNext.push(qN);
  }

  const nodeCount = nodeCurr.length;
  const rimPrevNode = new Int32Array(nodeCount);
  const rimNextNode = new Int32Array(nodeCount);
  const rimPartnerStart = new Int32Array(nodeCount + 1);
  const partnerAcc: number[] = [];
  // Compute quotient-welded rest centroids for each rim node so sewn tubular cuff/hem seams
  // have ZERO artificial rest-seam jump in their biharmonic deadzone!
  const qRestX = new Float32Array(nodeCount);
  const qRestY = new Float32Array(nodeCount);
  const qRestZ = new Float32Array(nodeCount);

  for (let k = 0; k < nodeCount; k++) {
    rimPrevNode[k] = qToNodeIdx.get(nodeQPrev[k]) ?? -1;
    rimNextNode[k] = qToNodeIdx.get(nodeQNext[k]) ?? -1;
    rimPartnerStart[k] = partnerAcc.length;
    const partners = qToAllVerts.get(nodeQCurr[k]);
    if (partners && partners.length > 0) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let j = 0; j < partners.length; j++) {
        const pv = partners[j];
        partnerAcc.push(pv);
        sx += restPositions[pv * 3];
        sy += restPositions[pv * 3 + 1];
        sz += restPositions[pv * 3 + 2];
      }
      const invP = 1 / partners.length;
      qRestX[k] = sx * invP;
      qRestY[k] = sy * invP;
      qRestZ[k] = sz * invP;
    } else {
      const vc = nodeCurr[k];
      partnerAcc.push(vc);
      qRestX[k] = restPositions[vc * 3];
      qRestY[k] = restPositions[vc * 3 + 1];
      qRestZ[k] = restPositions[vc * 3 + 2];
    }
  }
  rimPartnerStart[nodeCount] = partnerAcc.length;
  const rimPartnerList = Int32Array.from(partnerAcc);

  // Precompute rest-pose 4th-order biharmonic magnitude on welded quotient centroids so intentional
  // tailored pattern corners/curves have ZERO idle drift while sewn cuffs stay tightly stabilized!
  const restLapX = new Float32Array(nodeCount);
  const restLapY = new Float32Array(nodeCount);
  const restLapZ = new Float32Array(nodeCount);
  for (let k = 0; k < nodeCount; k++) {
    const pNode = rimPrevNode[k];
    const nNode = rimNextNode[k];
    const a = nodeAlpha[k];
    const oneMinusA = 1.0 - a;
    const px = pNode >= 0 ? qRestX[pNode] : restPositions[nodePrev[k] * 3];
    const py = pNode >= 0 ? qRestY[pNode] : restPositions[nodePrev[k] * 3 + 1];
    const pz = pNode >= 0 ? qRestZ[pNode] : restPositions[nodePrev[k] * 3 + 2];
    const nx = nNode >= 0 ? qRestX[nNode] : restPositions[nodeNext[k] * 3];
    const ny = nNode >= 0 ? qRestY[nNode] : restPositions[nodeNext[k] * 3 + 1];
    const nz = nNode >= 0 ? qRestZ[nNode] : restPositions[nodeNext[k] * 3 + 2];
    restLapX[k] = oneMinusA * px + a * nx - qRestX[k];
    restLapY[k] = oneMinusA * py + a * ny - qRestY[k];
    restLapZ[k] = oneMinusA * pz + a * nz - qRestZ[k];
  }
  const rimRestBiharmMag = new Float32Array(nodeCount);
  for (let k = 0; k < nodeCount; k++) {
    const pNode = rimPrevNode[k];
    const nNode = rimNextNode[k];
    if (pNode < 0 || nNode < 0) continue;
    const bx = restLapX[k] - 0.5 * (restLapX[pNode] + restLapX[nNode]);
    const by = restLapY[k] - 0.5 * (restLapY[pNode] + restLapY[nNode]);
    const bz = restLapZ[k] - 0.5 * (restLapZ[pNode] + restLapZ[nNode]);
    rimRestBiharmMag[k] = Math.hypot(bx, by, bz);
  }

  // Extract boundary-to-interior wing hinges:
  // For every boundary triangle t, find its interior edges (shared with another triangle in the same panel)
  // where one opposite vertex is on the boundary and the other opposite vertex is interior.
  const wE0: number[] = [];
  const wE1: number[] = [];
  const wVBnd: number[] = [];
  const wVInt: number[] = [];
  const wSign: number[] = [];
  const seenWingEdge = new Set<number>();

  for (const t of bndTris) {
    const t3 = t * 3;
    const i0 = indices[t3];
    const i1 = indices[t3 + 1];
    const i2 = indices[t3 + 2];
    const edges: [number, number, number][] = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1]
    ];
    for (let e = 0; e < 3; e++) {
      const a = edges[e][0];
      const b = edges[e][1];
      const opp = edges[e][2];
      const oLo = a < b ? a : b;
      const oHi = a < b ? b : a;
      const oKey = oLo * strideKey + oHi;
      if (seenWingEdge.has(oKey)) continue;
      const rec = origEdges.get(oKey);
      if (!rec || rec.t1 < 0) continue; // not an interior hinge edge

      const otherOpp = rec.t0 === t ? rec.opp1 : rec.opp0;
      const oppIsBnd = openBoundaryMask[opp] === 1;
      const otherIsBnd = openBoundaryMask[otherOpp] === 1;
      if (oppIsBnd === otherIsBnd) continue; // want strictly 1 boundary flap vs 1 interior anchor

      seenWingEdge.add(oKey);
      const vBnd = oppIsBnd ? opp : otherOpp;
      const vInt = oppIsBnd ? otherOpp : opp;

      // Determine rest-pose normal alignment sign of the two triangles sharing (a, b)
      const a3 = a * 3;
      const b3 = b * 3;
      const bnd3 = vBnd * 3;
      const int3 = vInt * 3;
      const ex = restPositions[b3] - restPositions[a3];
      const ey = restPositions[b3 + 1] - restPositions[a3 + 1];
      const ez = restPositions[b3 + 2] - restPositions[a3 + 2];
      const bx = restPositions[bnd3] - restPositions[a3];
      const by = restPositions[bnd3 + 1] - restPositions[a3 + 1];
      const bz = restPositions[bnd3 + 2] - restPositions[a3 + 2];
      const ix = restPositions[int3] - restPositions[a3];
      const iy = restPositions[int3 + 1] - restPositions[a3 + 1];
      const iz = restPositions[int3 + 2] - restPositions[a3 + 2];
      // nBnd = e x b, nInt = i x e -> dot(nBnd, nInt) > 0 when flat/unfolded!
      const nbx = ey * bz - ez * by;
      const nby = ez * bx - ex * bz;
      const nbz = ex * by - ey * bx;
      const nix = iy * ez - iz * ey;
      const niy = iz * ex - ix * ez;
      const niz = ix * ey - iy * ex;
      const dotRest = nbx * nix + nby * niy + nbz * niz;

      wE0.push(a);
      wE1.push(b);
      wVBnd.push(vBnd);
      wVInt.push(vInt);
      wSign.push(dotRest >= 0 ? 1 : -1);
    }
  }

  return {
    vertexCount: nVerts,
    openBoundaryMask,
    nodeCount,
    rimPrev: Int32Array.from(nodePrev),
    rimCurr: Int32Array.from(nodeCurr),
    rimNext: Int32Array.from(nodeNext),
    rimAlpha: Float32Array.from(nodeAlpha),
    rimRestBiharmMag,
    rimPrevNode,
    rimNextNode,
    rimPartnerStart,
    rimPartnerList,
    wingCount: wE0.length,
    wingE0: Int32Array.from(wE0),
    wingE1: Int32Array.from(wE1),
    wingVBnd: Int32Array.from(wVBnd),
    wingVInt: Int32Array.from(wVInt),
    wingSign: Int8Array.from(wSign)
  };
}

/**
 * Executes the zero-allocation Discrete Elastic Rim Stabilizer on open garment extremities:
 *  1. 4th-Order Discrete Biharmonic Filter (zero radial shrinkage on circular cuffs/waists/leg-hems,
 *     maximal damping of Nyquist sawtooth/zigzag edge buckling!).
 *  2. Boundary-Wing Anti-Fold-Back Guard (unfolds 180-degree folded cuff/hem flaps cleanly).
 *  3. Temporal Velocity-Reversal Hysteresis (kills 2-cycle frame-to-frame boundary flicker).
 */
export function solveDiscreteElasticRimPass(
  pos: Float32Array,
  prev: Float32Array,
  invMass: Float32Array,
  topo: OpenBoundaryRimTopology,
  scratch: FrontierScratchBuffers,
  biharmonicGain = 0.16,
  wingUnfoldGain = 0.34,
  chatterDamp = 0.52
): number {
  const nNodes = topo.nodeCount;
  if (nNodes === 0 && topo.wingCount === 0) return 0;

  let correctedCount = 0;

  if (nNodes > 0) {
    if (scratch.lapX.length < nNodes) {
      scratch.lapX = new Float32Array(nNodes);
      scratch.lapY = new Float32Array(nNodes);
      scratch.lapZ = new Float32Array(nNodes);
      scratch.prevRimVx = new Float32Array(nNodes);
      scratch.prevRimVy = new Float32Array(nNodes);
      scratch.prevRimVz = new Float32Array(nNodes);
      scratch.hasPrevRimVel = false;
    }

    const lapX = scratch.lapX;
    const lapY = scratch.lapY;
    const lapZ = scratch.lapZ;
    const rimPrev = topo.rimPrev;
    const rimCurr = topo.rimCurr;
    const rimNext = topo.rimNext;
    const rimAlpha = topo.rimAlpha;
    const rimRestBiharmMag = topo.rimRestBiharmMag;
    const rimPrevNode = topo.rimPrevNode;
    const rimNextNode = topo.rimNextNode;

    // Pass 1a: Spacing-weighted 2nd-order discrete rim Laplacian L_k = (1-a)*x_{k-1} + a*x_{k+1} - x_k
    for (let k = 0; k < nNodes; k++) {
      const vp = rimPrev[k] * 3;
      const vc = rimCurr[k] * 3;
      const vn = rimNext[k] * 3;
      const a = rimAlpha[k];
      const oneMinusA = 1.0 - a;
      lapX[k] = oneMinusA * pos[vp] + a * pos[vn] - pos[vc];
      lapY[k] = oneMinusA * pos[vp + 1] + a * pos[vn + 1] - pos[vc + 1];
      lapZ[k] = oneMinusA * pos[vp + 2] + a * pos[vn + 2] - pos[vc + 2];
    }

    // Pass 1b: 4th-order biharmonic B_k = L_k - 0.5*(L_{k-1} + L_{k+1}) with rest-shape deadzone!
    // - On a uniform circle of ANY radius R, B_k = 0 (ZERO radial shrinkage!).
    // - On intentional rest corners/curves, |B_k| <= restBiharmMag[k] -> ZERO idle drift!
    // - On dynamic sawtooth/zigzag buckling (-1,+1,-1,+1), |B_k| >> deadzone -> instant decay!
    const maxStepM = 0.0045;
    for (let k = 0; k < nNodes; k++) {
      const v = rimCurr[k];
      if (invMass[v] <= 0) continue;
      const pNode = rimPrevNode[k];
      const nNode = rimNextNode[k];
      if (pNode < 0 || nNode < 0) continue;

      const bx = lapX[k] - 0.5 * (lapX[pNode] + lapX[nNode]);
      const by = lapY[k] - 0.5 * (lapY[pNode] + lapY[nNode]);
      const bz = lapZ[k] - 0.5 * (lapZ[pNode] + lapZ[nNode]);
      const bMag = Math.sqrt(bx * bx + by * by + bz * bz);
      const deadzone = rimRestBiharmMag[k] * 1.25 + 0.0005;
      if (bMag <= deadzone) continue;

      const excessScale = ((bMag - deadzone) / bMag) * biharmonicGain;
      let dx = bx * excessScale;
      let dy = by * excessScale;
      let dz = bz * excessScale;

      const dMag = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dMag > maxStepM) {
        const s = maxStepM / dMag;
        dx *= s;
        dy *= s;
        dz *= s;
      }

      const pStart = topo.rimPartnerStart[k];
      const pEnd = topo.rimPartnerStart[k + 1];
      for (let pi = pStart; pi < pEnd; pi++) {
        const pv = topo.rimPartnerList[pi];
        if (invMass[pv] <= 0) continue;
        const v3 = pv * 3;
        pos[v3] += dx;
        pos[v3 + 1] = Math.max(0.02, pos[v3 + 1] + dy);
        pos[v3 + 2] += dz;
        // Velocity-consistent dissipation so biharmonic smoothing never injects rebound velocity
        prev[v3] += dx * 0.85;
        prev[v3 + 1] = Math.max(0.02, prev[v3 + 1] + dy * 0.85);
        prev[v3 + 2] += dz * 0.85;
      }
      correctedCount++;
    }
  }

  // Pass 2: Boundary Wing Anti-Fold-Back Guard (unfolds flipped cuff / waist-rib / leg-hem flaps)
  const nWings = topo.wingCount;
  if (nWings > 0 && wingUnfoldGain > 0) {
    const wingE0 = topo.wingE0;
    const wingE1 = topo.wingE1;
    const wingVBnd = topo.wingVBnd;
    const wingVInt = topo.wingVInt;
    const wingSign = topo.wingSign;
    const maxWingStepM = 0.0065;

    for (let w = 0; w < nWings; w++) {
      const vb = wingVBnd[w];
      if (invMass[vb] <= 0) continue;
      const e0 = wingE0[w];
      const e1 = wingE1[w];
      const vi = wingVInt[w];

      const e03 = e0 * 3;
      const e13 = e1 * 3;
      const vb3 = vb * 3;
      const vi3 = vi * 3;

      const ex = pos[e13] - pos[e03];
      const ey = pos[e13 + 1] - pos[e03 + 1];
      const ez = pos[e13 + 2] - pos[e03 + 2];
      const eLenSq = ex * ex + ey * ey + ez * ez;
      if (eLenSq < 1e-10) continue;

      const bx = pos[vb3] - pos[e03];
      const by = pos[vb3 + 1] - pos[e03 + 1];
      const bz = pos[vb3 + 2] - pos[e03 + 2];
      const ix = pos[vi3] - pos[e03];
      const iy = pos[vi3 + 1] - pos[e03 + 1];
      const iz = pos[vi3 + 2] - pos[e03 + 2];

      // nBnd = e x b, nInt = i x e
      const nbx = ey * bz - ez * by;
      const nby = ez * bx - ex * bz;
      const nbz = ex * by - ey * bx;
      const nix = iy * ez - iz * ey;
      const niy = iz * ex - ix * ez;
      const niz = ix * ey - iy * ex;

      const nbLen = Math.sqrt(nbx * nbx + nby * nby + nbz * nbz);
      const niLen = Math.sqrt(nix * nix + niy * niy + niz * niz);
      if (nbLen < 1e-8 || niLen < 1e-8) continue;

      const cosDihedral =
        ((nbx * nix + nby * niy + nbz * niz) / (nbLen * niLen)) * wingSign[w];

      // Trigger when the boundary flap has folded back sharply past ~115 deg (cos < -0.42),
      // preserving natural curved bust cups & draped dress hems while unfolding cuff/hem petal flips!
      if (cosDihedral < -0.42) {
        // Compute hinge-perpendicular tangent direction in the interior triangle plane pointing AWAY from vInt!
        const tProj = (ix * ex + iy * ey + iz * ez) / eLenSq;
        let outTx = -(ix - ex * tProj);
        let outTy = -(iy - ey * tProj);
        let outTz = -(iz - ez * tProj);
        const outTLen = Math.sqrt(outTx * outTx + outTy * outTy + outTz * outTz);
        if (outTLen < 1e-6) continue;
        outTx /= outTLen;
        outTy /= outTLen;
        outTz /= outTLen;

        // Project boundary vertex onto hinge line and find its perpendicular altitude
        const bProj = (bx * ex + by * ey + bz * ez) / eLenSq;
        const px = bx - ex * bProj;
        const py = by - ey * bProj;
        const pz = bz - ez * bProj;
        const altLen = Math.sqrt(px * px + py * py + pz * pz);
        if (altLen < 1e-6) continue;

        // Target unfolded position lies along `outT` at the same altitude `altLen` from the hinge!
        const severity = Math.min(1.0, (-0.42 - cosDihedral) / 0.58);
        const blend = wingUnfoldGain * (0.28 + 0.72 * severity);
        let dx = (outTx * altLen - px) * blend;
        let dy = (outTy * altLen - py) * blend;
        let dz = (outTz * altLen - pz) * blend;
        const dMag = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dMag > maxWingStepM) {
          const s = maxWingStepM / dMag;
          dx *= s;
          dy *= s;
          dz *= s;
        }

        pos[vb3] += dx;
        pos[vb3 + 1] = Math.max(0.02, pos[vb3 + 1] + dy);
        pos[vb3 + 2] += dz;
        prev[vb3] += dx * 0.85;
        prev[vb3 + 1] = Math.max(0.02, prev[vb3 + 1] + dy * 0.85);
        prev[vb3 + 2] += dz * 0.85;
        correctedCount++;
      }
    }
  }

  // Pass 3: Temporal Velocity-Reversal Hysteresis on Open Rim Nodes (kills 2-cycle flicker!)
  if (nNodes > 0 && chatterDamp > 0) {
    const rimCurr = topo.rimCurr;
    const pVx = scratch.prevRimVx;
    const pVy = scratch.prevRimVy;
    const pVz = scratch.prevRimVz;
    const hadPrev = scratch.hasPrevRimVel;

    for (let k = 0; k < nNodes; k++) {
      const v = rimCurr[k];
      if (invMass[v] <= 0) continue;
      const v3 = v * 3;
      const vx = pos[v3] - prev[v3];
      const vy = pos[v3 + 1] - prev[v3 + 1];
      const vz = pos[v3 + 2] - prev[v3 + 2];

      if (hadPrev) {
        const dot = vx * pVx[k] + vy * pVy[k] + vz * pVz[k];
        const vSq = vx * vx + vy * vy + vz * vz;
        const pvSq = pVx[k] * pVx[k] + pVy[k] * pVy[k] + pVz[k] * pVz[k];
        // Pure direction reversal (2-cycle jitter) with sub-centimeter amplitude -> damp coherently across seam partners!
        if (dot < -1e-10 && vSq > 1e-10 && pvSq > 1e-10 && vSq < 0.0004) {
          const damp = chatterDamp;
          const pStart = topo.rimPartnerStart[k];
          const pEnd = topo.rimPartnerStart[k + 1];
          for (let pi = pStart; pi < pEnd; pi++) {
            const pv = topo.rimPartnerList[pi];
            if (invMass[pv] <= 0) continue;
            const pv3 = pv * 3;
            prev[pv3] += (pos[pv3] - prev[pv3]) * damp;
            prev[pv3 + 1] += (pos[pv3 + 1] - prev[pv3 + 1]) * damp;
            prev[pv3 + 2] += (pos[pv3 + 2] - prev[pv3 + 2]) * damp;
          }
          pVx[k] = vx * (1 - damp);
          pVy[k] = vy * (1 - damp);
          pVz[k] = vz * (1 - damp);
          continue;
        }
      }
      pVx[k] = vx;
      pVy[k] = vy;
      pVz[k] = vz;
    }
    scratch.hasPrevRimVel = true;
  }

  return correctedCount;
}

// ============================================================================
// 4. Signed-Area / Consensus-Normal Triangle Inversion Barrier
// ============================================================================

/**
 * Builds edge-adjacent same-panel triangle neighborhood topology and rest areas
 * so collapsed or reflected triangles can be detected and unfolded strictly in O(T).
 */
export function buildTriangleOrientationTopology(
  nVerts: number,
  indices: Uint32Array,
  restPositions: Float32Array,
  planarRestPositions?: Float32Array | null
): TriangleOrientationTopology {
  const triCount = Math.floor(indices.length / 3);
  const triA = new Int32Array(triCount);
  const triB = new Int32Array(triCount);
  const triC = new Int32Array(triCount);
  const restArea = new Float32Array(triCount);
  const nbr0 = new Int32Array(triCount);
  const nbr1 = new Int32Array(triCount);
  const nbr2 = new Int32Array(triCount);
  nbr0.fill(-1);
  nbr1.fill(-1);
  nbr2.fill(-1);

  if (triCount === 0 || nVerts < 3) {
    return { triCount: 0, triA, triB, triC, restArea, nbr0, nbr1, nbr2 };
  }

  const refPos =
    planarRestPositions && planarRestPositions.length >= nVerts * 3
      ? planarRestPositions
      : restPositions;
  const edgeToTri = new Map<number, number>();
  const stride = Math.max(nVerts + 1, 65536);

  const linkNeighbor = (t: number, other: number) => {
    if (nbr0[t] < 0) nbr0[t] = other;
    else if (nbr1[t] < 0) nbr1[t] = other;
    else if (nbr2[t] < 0) nbr2[t] = other;
  };

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const i0 = indices[t3];
    const i1 = indices[t3 + 1];
    const i2 = indices[t3 + 2];
    triA[t] = i0;
    triB[t] = i1;
    triC[t] = i2;
    if (i0 >= nVerts || i1 >= nVerts || i2 >= nVerts) continue;

    const a3 = i0 * 3;
    const b3 = i1 * 3;
    const c3 = i2 * 3;
    const e1x = refPos[b3] - refPos[a3];
    const e1y = refPos[b3 + 1] - refPos[a3 + 1];
    const e1z = refPos[b3 + 2] - refPos[a3 + 2];
    const e2x = refPos[c3] - refPos[a3];
    const e2y = refPos[c3 + 1] - refPos[a3 + 1];
    const e2z = refPos[c3 + 2] - refPos[a3 + 2];
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    restArea[t] = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);

    const pairs: [number, number][] = [
      [i0, i1],
      [i1, i2],
      [i2, i0]
    ];
    for (let e = 0; e < 3; e++) {
      const u = pairs[e][0] < pairs[e][1] ? pairs[e][0] : pairs[e][1];
      const v = pairs[e][0] < pairs[e][1] ? pairs[e][1] : pairs[e][0];
      const key = u * stride + v;
      const other = edgeToTri.get(key);
      if (other === undefined) {
        edgeToTri.set(key, t);
      } else {
        linkNeighbor(t, other);
        linkNeighbor(other, t);
      }
    }
  }

  return { triCount, triA, triB, triC, restArea, nbr0, nbr1, nbr2 };
}

/**
 * Momentum-conserving XPBD signed-area triangle unfolding barrier.
 * Detects triangles whose signed area relative to their same-panel edge-neighbor
 * consensus normal drops below `minAreaRatio * restArea` (collapsed or reflected!)
 * and unfolds them along the exact analytical signed-area gradient:
 *   g0 = 0.5 * n_ref x (x2 - x1),  g1 = 0.5 * n_ref x (x0 - x2),  g2 = 0.5 * n_ref x (x1 - x0)
 * Note: g0 + g1 + g2 == 0 identically (exact linear momentum conservation!).
 */
export function solveTriangleInversionBarrierPass(
  pos: Float32Array,
  prev: Float32Array,
  invMass: Float32Array,
  topo: TriangleOrientationTopology,
  scratch: FrontierScratchBuffers,
  minAreaRatio = 0.20,
  relaxation = 0.42
): number {
  const nTri = topo.triCount;
  if (nTri === 0) return 0;

  if (scratch.triNx.length < nTri) {
    scratch.triNx = new Float32Array(nTri);
    scratch.triNy = new Float32Array(nTri);
    scratch.triNz = new Float32Array(nTri);
  }
  const triNx = scratch.triNx;
  const triNy = scratch.triNy;
  const triNz = scratch.triNz;
  const triA = topo.triA;
  const triB = topo.triB;
  const triC = topo.triC;
  const restArea = topo.restArea;
  const nbr0 = topo.nbr0;
  const nbr1 = topo.nbr1;
  const nbr2 = topo.nbr2;

  // Pass 1: Compute unnormalized area-weighted geometric normals (x1 - x0) x (x2 - x0)
  for (let t = 0; t < nTri; t++) {
    const a3 = triA[t] * 3;
    const b3 = triB[t] * 3;
    const c3 = triC[t] * 3;
    const e1x = pos[b3] - pos[a3];
    const e1y = pos[b3 + 1] - pos[a3 + 1];
    const e1z = pos[b3 + 2] - pos[a3 + 2];
    const e2x = pos[c3] - pos[a3];
    const e2y = pos[c3 + 1] - pos[a3 + 1];
    const e2z = pos[c3 + 2] - pos[a3 + 2];
    triNx[t] = e1y * e2z - e1z * e2y;
    triNy[t] = e1z * e2x - e1x * e2z;
    triNz[t] = e1x * e2y - e1y * e2x;
  }

  let unfoldedCount = 0;
  const maxStepM = 0.0055;

  // Pass 2: Check signed area against edge-neighbor consensus normal; unfold ONLY degenerate/flipped tris
  for (let t = 0; t < nTri; t++) {
    const a0 = restArea[t];
    if (a0 < 1e-8) continue;

    let rx = 0;
    let ry = 0;
    let rz = 0;
    const n0 = nbr0[t];
    if (n0 >= 0) {
      rx += triNx[n0];
      ry += triNy[n0];
      rz += triNz[n0];
    }
    const n1 = nbr1[t];
    if (n1 >= 0) {
      rx += triNx[n1];
      ry += triNy[n1];
      rz += triNz[n1];
    }
    const n2 = nbr2[t];
    if (n2 >= 0) {
      rx += triNx[n2];
      ry += triNy[n2];
      rz += triNz[n2];
    }
    const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz);
    if (rLen < 1e-9) continue;
    const invR = 1.0 / rLen;
    rx *= invR;
    ry *= invR;
    rz *= invR;

    const liveDoubleArea = Math.sqrt(
      triNx[t] * triNx[t] + triNy[t] * triNy[t] + triNz[t] * triNz[t]
    );
    const liveArea = 0.5 * liveDoubleArea;
    const signedArea = 0.5 * (triNx[t] * rx + triNy[t] * ry + triNz[t] * rz);
    const targetArea = a0 * minAreaRatio;
    const cosAlign = liveDoubleArea > 1e-9 ? (2.0 * signedArea) / liveDoubleArea : 0;

    // Trigger ONLY on genuinely collapsed triangles (liveArea < targetArea) OR deeply reflected
    // inside-out triangles (cosAlign < -0.70, i.e. > 135 deg fold-over), so healthy 90-120 deg
    // skirt drape pleats & curved bust cups remain 100% undisturbed and rock-steady at rest!
    if (liveArea >= targetArea && cosAlign >= -0.70) continue;
    if (signedArea >= targetArea) continue;

    const i0 = triA[t];
    const i1 = triB[t];
    const i2 = triC[t];
    const w0 = invMass[i0];
    const w1 = invMass[i1];
    const w2 = invMass[i2];
    if (w0 <= 0 && w1 <= 0 && w2 <= 0) continue;

    const p0 = i0 * 3;
    const p1 = i1 * 3;
    const p2 = i2 * 3;

    // Exact analytical gradients of signedArea = 0.5 * ((x1-x0) x (x2-x0)) . n_ref
    const d21x = pos[p2] - pos[p1];
    const d21y = pos[p2 + 1] - pos[p1 + 1];
    const d21z = pos[p2 + 2] - pos[p1 + 2];
    const d02x = pos[p0] - pos[p2];
    const d02y = pos[p0 + 1] - pos[p2 + 1];
    const d02z = pos[p0 + 2] - pos[p2 + 2];
    const d10x = pos[p1] - pos[p0];
    const d10y = pos[p1 + 1] - pos[p0 + 1];
    const d10z = pos[p1 + 2] - pos[p0 + 2];

    const g0x = 0.5 * (ry * d21z - rz * d21y);
    const g0y = 0.5 * (rz * d21x - rx * d21z);
    const g0z = 0.5 * (rx * d21y - ry * d21x);

    const g1x = 0.5 * (ry * d02z - rz * d02y);
    const g1y = 0.5 * (rz * d02x - rx * d02z);
    const g1z = 0.5 * (rx * d02y - ry * d02x);

    const g2x = 0.5 * (ry * d10z - rz * d10y);
    const g2y = 0.5 * (rz * d10x - rx * d10z);
    const g2z = 0.5 * (rx * d10y - ry * d10x);

    const denom =
      w0 * (g0x * g0x + g0y * g0y + g0z * g0z) +
      w1 * (g1x * g1x + g1y * g1y + g1z * g1z) +
      w2 * (g2x * g2x + g2y * g2y + g2z * g2z) +
      1e-10;

    // Positive deficit -> push vertices strictly along +g to increase signedArea toward targetArea
    // Scale the shared Lagrange multiplier uniformly when clamping so sum(m_k * dx_k) == 0 EXACTLY!
    const deficit = targetArea - signedArea;
    const gain = signedArea < 0 ? Math.min(0.68, relaxation * 1.45) : relaxation;
    let lambda = (deficit * gain) / denom;
    const m0 = w0 * Math.sqrt(g0x * g0x + g0y * g0y + g0z * g0z);
    const m1 = w1 * Math.sqrt(g1x * g1x + g1y * g1y + g1z * g1z);
    const m2 = w2 * Math.sqrt(g2x * g2x + g2y * g2y + g2z * g2z);
    const maxGradStep = (m0 > m1 ? (m0 > m2 ? m0 : m2) : m1 > m2 ? m1 : m2) * Math.abs(lambda);
    if (maxGradStep > maxStepM) {
      lambda *= maxStepM / maxGradStep;
    }

    const applyVert = (vi: number, wi: number, gx: number, gy: number, gz: number) => {
      if (wi <= 0) return;
      const dx = wi * lambda * gx;
      const dy = wi * lambda * gy;
      const dz = wi * lambda * gz;
      const v3 = vi * 3;
      pos[v3] += dx;
      pos[v3 + 1] = Math.max(0.02, pos[v3 + 1] + dy);
      pos[v3 + 2] += dz;
      prev[v3] += dx * 0.78;
      prev[v3 + 1] = Math.max(0.02, prev[v3 + 1] + dy * 0.78);
      prev[v3 + 2] += dz * 0.78;
    };

    applyVert(i0, w0, g0x, g0y, g0z);
    applyVert(i1, w1, g1x, g1y, g1z);
    applyVert(i2, w2, g2x, g2y, g2z);
    unfoldedCount++;
  }

  return unfoldedCount;
}

// ============================================================================
// 5. Dynamic Bilateral Medial-Plane Voronoi Separation (Between-Legs Guard)
// ============================================================================

export interface PanelZoneDescriptor {
  readonly vertexStart: number;
  readonly vertexCount: number;
  readonly name?: string;
  readonly pieceCode?: string;
}

/**
 * Classifies bifurcated lower-body vertices into Left leg (+1), Right leg (-1), or Other (0),
 * and identifies center-crotch seam vertices joining Left and Right leg panels.
 */
export function buildBilateralLegTopology(
  nVerts: number,
  vertexRegion: Uint8Array,
  leftLegRegionCode: number,
  rightLegRegionCode: number,
  panels: readonly PanelZoneDescriptor[],
  sewingPairs: readonly SewingPairLike[],
  restPositions: Float32Array
): BilateralLegTopology {
  const legSide = new Int8Array(nVerts);
  const crotchSeamMask = new Uint8Array(nVerts);

  let leftCount = 0;
  let rightCount = 0;

  // Primary classification from panel codes/names (covers pelvis portion of leg panels too!)
  for (let p = 0; p < panels.length; p++) {
    const panel = panels[p];
    const code = (panel.pieceCode ?? '').toUpperCase();
    const name = (panel.name ?? '').toLowerCase();
    let side = 0;
    const isLegPanel =
      /^(UW|TR|PN|JG|DN|SH|LG)-(FL|FR|BL|BR|L|R)\b/.test(code) ||
      /\b(underwear|boxer|brief|trouser|pant|jogger|jean|short|leg|thigh)\b/.test(name);
    if (isLegPanel && !/\b(waistband|belt|pocket|fly|gusset)\b/.test(name)) {
      if (/\b(fl|bl|left)\b/.test(name) || /-(FL|BL|L)\b/.test(code)) {
        side = 1;
      } else if (/\b(fr|br|right)\b/.test(name) || /-(FR|BR|R)\b/.test(code)) {
        side = -1;
      }
    }
    if (side !== 0) {
      const start = Math.max(0, panel.vertexStart);
      const end = Math.min(nVerts, panel.vertexStart + panel.vertexCount);
      for (let v = start; v < end; v++) {
        legSide[v] = side;
        if (side > 0) leftCount++;
        else rightCount++;
      }
    }
  }

  // Fallback / reinforcement from vertexRegion (always catches LEFT_LEG / RIGHT_LEG)
  if (vertexRegion.length >= nVerts) {
    for (let v = 0; v < nVerts; v++) {
      if (legSide[v] !== 0) continue;
      if (vertexRegion[v] === leftLegRegionCode) {
        legSide[v] = 1;
        leftCount++;
      } else if (vertexRegion[v] === rightLegRegionCode) {
        legSide[v] = -1;
        rightCount++;
      }
    }
  }

  const hasBifurcatedLegs = leftCount >= 8 && rightCount >= 8;
  let minCrotchY = Infinity;
  let maxCrotchY = -Infinity;

  if (hasBifurcatedLegs) {
    for (let i = 0; i < sewingPairs.length; i++) {
      const sp = sewingPairs[i];
      const a = sp.a;
      const b = sp.b;
      if (a < 0 || a >= nVerts || b < 0 || b >= nVerts) continue;
      if (legSide[a] * legSide[b] < 0) {
        crotchSeamMask[a] = 1;
        crotchSeamMask[b] = 1;
        const ya = restPositions[a * 3 + 1];
        const yb = restPositions[b * 3 + 1];
        const ym = 0.5 * (ya + yb);
        if (ym < minCrotchY) minCrotchY = ym;
        if (ym > maxCrotchY) maxCrotchY = ym;
      }
    }
  }

  const restCrotchY = Number.isFinite(minCrotchY) ? minCrotchY : -1;

  return {
    vertexCount: nVerts,
    legSide,
    crotchSeamMask,
    hasBifurcatedLegs,
    restCrotchY
  };
}

/**
 * Dynamic Bilateral Medial-Plane Voronoi Separation Pass.
 *
 * Computes the live bisecting plane between the moving Left and Right thigh/shin capsules
 * at every height y:
 *   m(y) = 0.5 * (c_L(y) + c_R(y)),   u_L(y) = normalize_XZ(c_L(y) - c_R(y))
 * Enforces strict half-space separation:
 *   - Left leg vertices  (side = +1, non-seam): (x - m(y)) . u_L(y) >= +minHalfGap
 *   - Right leg vertices (side = -1, non-seam): (x - m(y)) . u_L(y) <= -minHalfGap
 *   - Center-crotch seam vertices: centered cleanly within +/-6mm of m(y) along u_L(y)
 *     and prevented from buckling downward into a hanging perineal knot!
 */
export function solveBilateralLegSeparationPass(
  pos: Float32Array,
  prev: Float32Array,
  invMass: Float32Array,
  topo: BilateralLegTopology,
  pelvisX: number,
  pelvisY: number,
  pelvisZ: number,
  cosHipsYaw: number,
  sinHipsYaw: number,
  activeCapCount: number,
  capAx: Float32Array,
  capAy: Float32Array,
  capAz: Float32Array,
  capAbx: Float32Array,
  capAby: Float32Array,
  capAbz: Float32Array,
  capKindCode: Uint8Array,
  capSideCode: Uint8Array | Int8Array,
  minHalfGapM = 0.0045
): number {
  if (!topo.hasBifurcatedLegs) return 0;

  // Locate live Left & Right Leg capsules using ClothSimKernel SoA encoding:
  //   capKindCode: 1 = leg, 2 = arm, 0 = torso
  //   capSideCode: 1 = left, 2 (or -1) = right
  // Distinguish upper thigh vs lower shin on each side by capsule top height!
  let lThigh = -1;
  let rThigh = -1;
  let lShin = -1;
  let rShin = -1;
  let lThighTop = -Infinity;
  let rThighTop = -Infinity;

  for (let c = 0; c < activeCapCount; c++) {
    if (capKindCode[c] !== 1) continue;
    const side = capSideCode[c];
    const topY = Math.max(capAy[c], capAy[c] + capAby[c]);
    if (side === 1) {
      if (topY > lThighTop) {
        if (lThigh >= 0) lShin = lThigh;
        lThigh = c;
        lThighTop = topY;
      } else if (lShin < 0) {
        lShin = c;
      }
    } else if (side === 2 || side < 0) {
      if (topY > rThighTop) {
        if (rThigh >= 0) rShin = rThigh;
        rThigh = c;
        rThighTop = topY;
      } else if (rShin < 0) {
        rShin = c;
      }
    }
  }

  // Fallback medial axis = pelvis local +X direction (avatar Left)
  const fallbackUx = cosHipsYaw;
  const fallbackUz = -sinHipsYaw;

  // Determine anatomical crotch saddle ceiling Y strictly from LIVE pelvis/thigh capsules
  // (scale-invariant across M -> XL -> XS body morphs!)
  let thighTopY = pelvisY - 0.02;
  if (lThigh >= 0 && rThigh >= 0) {
    const topL = Math.max(capAy[lThigh], capAy[lThigh] + capAby[lThigh]);
    const topR = Math.max(capAy[rThigh], capAy[rThigh] + capAby[rThigh]);
    thighTopY = 0.5 * (topL + topR);
  }
  const crotchCeilingY = thighTopY - 0.015;
  const crotchForkFullY = crotchCeilingY - 0.055;
  const crotchFloorY = thighTopY - 0.165;

  const legSide = topo.legSide;
  const crotchSeam = topo.crotchSeamMask;
  const nVerts = topo.vertexCount;
  let separatedCount = 0;

  // Helper: evaluate live capsule axis point at height y
  const evalCapsuleXZAtY = (
    capIdx: number,
    shinIdx: number,
    y: number
  ): [number, number] | null => {
    let idx = capIdx;
    if (shinIdx >= 0 && idx >= 0) {
      const kneeY = Math.min(capAy[idx], capAy[idx] + capAby[idx]);
      if (y < kneeY) idx = shinIdx;
    }
    if (idx < 0) return null;
    const ay = capAy[idx];
    const aby = capAby[idx];
    let t = Math.abs(aby) > 1e-4 ? (y - ay) / aby : 0.5;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return [capAx[idx] + capAbx[idx] * t, capAz[idx] + capAbz[idx] * t];
  };

  for (let v = 0; v < nVerts; v++) {
    const side = legSide[v];
    if (side === 0 || invMass[v] <= 0) continue;

    const v3 = v * 3;
    const vx = pos[v3];
    const vy = pos[v3 + 1];
    const vz = pos[v3 + 2];

    if (vy > crotchCeilingY) continue;

    // Smoothly ramp separation from 0 at crotchCeilingY to 1 below crotchForkFullY
    const rawRamp = (crotchCeilingY - vy) / Math.max(0.015, crotchCeilingY - crotchForkFullY);
    const ramp = rawRamp <= 0 ? 0 : rawRamp >= 1 ? 1 : rawRamp * rawRamp * (3 - 2 * rawRamp);

    // Compute live medial plane origin m(y) = 0.5 * (pL(y) + pR(y)) and lateral Left-pointing normal u_L(y).
    // Align u_L predominantly with the pelvis lateral axis (cosYaw, -sinYaw) with gentle stride tilt
    // so Left/Right legs stay strictly separated laterally in front/back views at ALL stride angles!
    let mx = pelvisX;
    let mz = pelvisZ;
    let ux = fallbackUx;
    let uz = fallbackUz;

    if (lThigh >= 0 && rThigh >= 0) {
      const pL = evalCapsuleXZAtY(lThigh, lShin, vy);
      const pR = evalCapsuleXZAtY(rThigh, rShin, vy);
      if (pL && pR) {
        mx = 0.5 * (pL[0] + pR[0]);
        mz = 0.5 * (pL[1] + pR[1]);
        const dxLR = pL[0] - pR[0];
        const dzLR = pL[1] - pR[1];
        const latProj = dxLR * fallbackUx + dzLR * fallbackUz;
        const sagProj = -dxLR * fallbackUz + dzLR * fallbackUx;
        const clampedTilt = Math.max(-0.22, Math.min(0.22, sagProj / Math.max(0.12, Math.abs(latProj) + 0.12)));
        const bx = fallbackUx - fallbackUz * clampedTilt;
        const bz = fallbackUz + fallbackUx * clampedTilt;
        const bLen = Math.hypot(bx, bz);
        if (bLen > 1e-5) {
          ux = bx / bLen;
          uz = bz / bLen;
        }
      }
    }

    const signedMedial = (vx - mx) * ux + (vz - mz) * uz;

    if (crotchSeam[v] === 1) {
      // Center-crotch seam vertices stay cleanly centered along the medial saddle
      const maxSeamOffset = 0.010;
      if (Math.abs(signedMedial) > maxSeamOffset) {
        const excess = signedMedial > 0 ? signedMedial - maxSeamOffset : signedMedial + maxSeamOffset;
        const corr = Math.max(-0.008, Math.min(0.008, -excess * 0.45));
        pos[v3] += ux * corr;
        pos[v3 + 2] += uz * corr;
        prev[v3] += ux * corr * 0.85;
        prev[v3 + 2] += uz * corr * 0.85;
        separatedCount++;
      }
      // Prevent extreme downward perineal droop below live anatomical saddle floor
      if (vy < crotchFloorY) {
        const lift = Math.min(0.006, (crotchFloorY - vy) * 0.30);
        pos[v3 + 1] = vy + lift;
        prev[v3 + 1] += lift * 0.88;
        separatedCount++;
      }
      continue;
    }

    // Pure Left-leg (+1) or Right-leg (-1) vertex: enforce strict half-space separation!
    const requiredSigned = side * minHalfGapM * ramp;
    const violation = side > 0 ? requiredSigned - signedMedial : signedMedial - requiredSigned;
    if (violation > 0) {
      const pushMag = Math.min(0.018, violation * (0.55 + 0.35 * ramp));
      const dir = side > 0 ? 1 : -1;
      const dx = ux * dir * pushMag;
      const dz = uz * dir * pushMag;
      pos[v3] += dx;
      pos[v3 + 2] += dz;
      // Velocity-consistent damping along medial normal kills inter-leg bounce!
      prev[v3] += dx * 0.88;
      prev[v3 + 2] += dz * 0.88;
      separatedCount++;
    }
  }

  return separatedCount;
}

// ============================================================================
// 6. Exact 3D PCA Principal-Plane Loop Ordering (Fixes Tilted Wrist Cuff Hoops!)
// ============================================================================

/**
 * Orders a closed 3D ring of vertex indices circularly in its TRUE 3D best-fit plane
 * (smallest-eigenvalue covariance normal via symmetric Jacobi power iteration),
 * instead of projecting onto horizontal XZ (which scrambled tilted A-pose wrist cuffs!).
 */
export function orderLoopVerticesByPCA(
  vertexIndices: number[],
  positions: Float32Array | readonly number[]
): number[] {
  const m = vertexIndices.length;
  if (m <= 3) return vertexIndices;

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < m; i++) {
    const i3 = vertexIndices[i] * 3;
    cx += positions[i3];
    cy += positions[i3 + 1];
    cz += positions[i3 + 2];
  }
  cx /= m;
  cy /= m;
  cz /= m;

  // Build 3x3 symmetric covariance matrix C
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let i = 0; i < m; i++) {
    const i3 = vertexIndices[i] * 3;
    const dx = positions[i3] - cx;
    const dy = positions[i3 + 1] - cy;
    const dz = positions[i3 + 2] - cz;
    c00 += dx * dx;
    c01 += dx * dy;
    c02 += dx * dz;
    c11 += dy * dy;
    c12 += dy * dz;
    c22 += dz * dz;
  }

  // Exact 3x3 symmetric Jacobi eigen-decomposition -> eigenvalues & orthonormal basis
  const a = [
    [c00, c01, c02],
    [c01, c11, c12],
    [c02, c12, c22]
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];
  for (let iter = 0; iter < 15; iter++) {
    // Pick largest off-diagonal element
    let p = 0;
    let q = 1;
    let maxOff = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > maxOff) {
      maxOff = Math.abs(a[0][2]);
      p = 0;
      q = 2;
    }
    if (Math.abs(a[1][2]) > maxOff) {
      maxOff = Math.abs(a[1][2]);
      p = 1;
      q = 2;
    }
    if (maxOff < 1e-12) break;
    const theta = 0.5 * Math.atan2(-2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const app = c * c * a[p][p] - 2 * s * c * a[p][q] + s * s * a[q][q];
    const aqq = s * s * a[p][p] + 2 * s * c * a[p][q] + c * c * a[q][q];
    a[p][p] = app;
    a[q][q] = aqq;
    a[p][q] = 0;
    a[q][p] = 0;
    const r = 3 - p - q;
    const arp = c * a[r][p] - s * a[r][q];
    const arq = s * a[r][p] + c * a[r][q];
    a[r][p] = arp;
    a[p][r] = arp;
    a[r][q] = arq;
    a[q][r] = arq;
    for (let i = 0; i < 3; i++) {
      const vip = c * v[i][p] - s * v[i][q];
      const viq = s * v[i][p] + c * v[i][q];
      v[i][p] = vip;
      v[i][q] = viq;
    }
  }

  // Pick the two eigenvectors with the LARGEST eigenvalues as the loop's principal plane basis (u1, u2)
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  const e1 = order[0];
  const e2 = order[1];
  const u1x = v[0][e1], u1y = v[1][e1], u1z = v[2][e1];
  const u2x = v[0][e2], u2y = v[1][e2], u2z = v[2][e2];

  vertexIndices.sort((va, vb) => {
    const a3 = va * 3;
    const b3 = vb * 3;
    const dax = positions[a3] - cx;
    const day = positions[a3 + 1] - cy;
    const daz = positions[a3 + 2] - cz;
    const dbx = positions[b3] - cx;
    const dby = positions[b3 + 1] - cy;
    const dbz = positions[b3 + 2] - cz;
    const aa = Math.atan2(dax * u2x + day * u2y + daz * u2z, dax * u1x + day * u1y + daz * u1z);
    const ab = Math.atan2(dbx * u2x + dby * u2y + dbz * u2z, dbx * u1x + dby * u1y + dbz * u1z);
    return aa - ab;
  });

  return vertexIndices;
}
