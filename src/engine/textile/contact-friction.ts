/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Shared Yarn-to-Yarn Contact & Coulomb Friction Engine
 *
 * Operates identically on Woven interlacing contacts and Knitted loop-to-loop contacts.
 *
 * Features:
 * - Uniform 3D spatial hash broadphase (O(N) average cost)
 * - Exact analytical segment-segment closest-point narrowphase
 * - Elliptical cross-section effective contact radius evaluation
 * - Nonlinear transverse compression normal response F_n = k_n δ + k_n2 δ²
 * - Persistent contact state tracking with Coulomb stick-slip friction:
 *     |F_t| <= μ_s F_n  (stick)
 *     |F_t|  = μ_k F_n  (kinetic slip with return-mapping)
 * - Full contact telemetry and 3D contact-point export for Structural Explorer
 */

import type { YarnCenterline } from './yarn-geometry';
import type { YarnDynamicState } from './yarn-mechanics';

export interface ContactPointRecord {
  readonly key: string;
  readonly yarnA: number;
  readonly segA: number;
  readonly yarnB: number;
  readonly segB: number;
  readonly paramA: number;
  readonly paramB: number;
  readonly position: readonly [number, number, number];
  /** Unit normal pointing from yarn B toward yarn A */
  readonly normal: readonly [number, number, number];
  /** Penetration depth δ = R_eff - d [m] (> 0 when in contact) */
  readonly penetrationM: number;
  readonly normalForceN: number;
  readonly tangentialForceN: number;
  readonly sliding: boolean;
}

export interface ContactStepTelemetry {
  readonly candidatePairs: number;
  readonly activeContacts: number;
  readonly stickingContacts: number;
  readonly slidingContacts: number;
  readonly maxPenetrationM: number;
  readonly totalNormalForceN: number;
  readonly totalTangentialForceN: number;
  readonly contactEnergyJ: number;
  readonly frictionDissipationJ: number;
}

interface PersistentContactMemory {
  lastRelX: number;
  lastRelY: number;
  lastRelZ: number;
  tangentialDispX: number;
  tangentialDispY: number;
  tangentialDispZ: number;
  lastSeenStep: number;
}

export interface SegmentClosestResult {
  readonly s: number;
  readonly t: number;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  readonly distSq: number;
}

/**
 * Exact analytical closest points between two 3D line segments P(s) = A0 + s*(A1-A0)
 * and Q(t) = B0 + t*(B1-B0) for s, t ∈ [0, 1] (Ericson, Real-Time Collision Detection).
 */
export function closestPointsBetweenSegments(
  a0x: number,
  a0y: number,
  a0z: number,
  a1x: number,
  a1y: number,
  a1z: number,
  b0x: number,
  b0y: number,
  b0z: number,
  b1x: number,
  b1y: number,
  b1z: number
): SegmentClosestResult {
  const d1x = a1x - a0x;
  const d1y = a1y - a0y;
  const d1z = a1z - a0z;
  const d2x = b1x - b0x;
  const d2y = b1y - b0y;
  const d2z = b1z - b0z;
  const rx = a0x - b0x;
  const ry = a0y - b0y;
  const rz = a0z - b0z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const EPS = 1e-18;

  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      t = 0;
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      if (denom > EPS) {
        s = Math.max(0, Math.min(1, (b * f - c * e) / denom));
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }

  const ax = a0x + d1x * s;
  const ay = a0y + d1y * s;
  const az = a0z + d1z * s;
  const bx = b0x + d2x * t;
  const by = b0y + d2y * t;
  const bz = b0z + d2z * t;
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;

  return { s, t, ax, ay, az, bx, by, bz, distSq: dx * dx + dy * dy + dz * dz };
}

/**
 * Spatial-hash accelerated persistent contact & Coulomb friction solver.
 */
export class YarnContactFrictionSolver {
  private readonly memory = new Map<string, PersistentContactMemory>();
  private stepCounter = 0;
  public lastContacts: ContactPointRecord[] = [];
  public lastTelemetry: ContactStepTelemetry = {
    candidatePairs: 0,
    activeContacts: 0,
    stickingContacts: 0,
    slidingContacts: 0,
    maxPenetrationM: 0,
    totalNormalForceN: 0,
    totalTangentialForceN: 0,
    contactEnergyJ: 0,
    frictionDissipationJ: 0
  };

  public reset(): void {
    this.memory.clear();
    this.stepCounter = 0;
    this.lastContacts = [];
  }

  /**
   * Resolves all yarn-to-yarn normal compression and Coulomb stick-slip tangential forces
   * across the given dynamic yarn states and accumulates forces directly onto `state.forces`.
   */
  public resolveContacts(
    states: readonly YarnDynamicState[],
    options?: {
      /** Optional multiplier on friction coefficients (default 1.0) */
      readonly frictionScale?: number;
      /** Detection margin beyond touching surface [m] for visualization / pre-contact (default 0) */
      readonly proximityMarginM?: number;
      /** When true, only detects contacts without applying forces */
      readonly detectOnly?: boolean;
      /** Optional yarn indices with reduced pullout friction (for woven structural damage) */
      readonly damagedYarnFrictionMultipliers?: ReadonlyMap<number, number>;
    }
  ): ContactStepTelemetry {
    this.stepCounter++;
    const frictionScale = options?.frictionScale ?? 1.0;
    const proximityMargin = options?.proximityMarginM ?? 0;
    const detectOnly = options?.detectOnly ?? false;
    const damagedMap = options?.damagedYarnFrictionMultipliers;

    // 1. Determine spatial hash cell size from max yarn major radius
    let maxRadius = 1e-4;
    for (const st of states) {
      if (st.yarn.definition.radiusMajorM > maxRadius) {
        maxRadius = st.yarn.definition.radiusMajorM;
      }
    }
    const cellSize = Math.max(2e-4, maxRadius * 3.0 + proximityMargin);
    const invCell = 1 / cellSize;

    // 2. Populate spatial hash grid with intact segment bounding boxes
    const grid = new Map<string, number[]>();
    // Pack (yarnIdx << 16) | segIdx into a single 32-bit int
    for (let yi = 0; yi < states.length; yi++) {
      const st = states[yi];
      const pos = st.yarn.positions;
      const edges = st.yarn.vertexCount - 1;
      const rPad = st.yarn.definition.radiusMajorM + proximityMargin;

      for (let seg = 0; seg < edges; seg++) {
        if (st.brokenSegments[seg]) continue;
        const i0 = seg * 3;
        const i1 = (seg + 1) * 3;
        const minX = Math.min(pos[i0], pos[i1]) - rPad;
        const maxX = Math.max(pos[i0], pos[i1]) + rPad;
        const minY = Math.min(pos[i0 + 1], pos[i1 + 1]) - rPad;
        const maxY = Math.max(pos[i0 + 1], pos[i1 + 1]) + rPad;
        const minZ = Math.min(pos[i0 + 2], pos[i1 + 2]) - rPad;
        const maxZ = Math.max(pos[i0 + 2], pos[i1 + 2]) + rPad;

        const cx0 = Math.floor(minX * invCell);
        const cx1 = Math.floor(maxX * invCell);
        const cy0 = Math.floor(minY * invCell);
        const cy1 = Math.floor(maxY * invCell);
        const cz0 = Math.floor(minZ * invCell);
        const cz1 = Math.floor(maxZ * invCell);

        const packed = (yi << 16) | seg;
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cy = cy0; cy <= cy1; cy++) {
            for (let cz = cz0; cz <= cz1; cz++) {
              const cellKey = `${cx},${cy},${cz}`;
              let bucket = grid.get(cellKey);
              if (!bucket) {
                bucket = [];
                grid.set(cellKey, bucket);
              }
              bucket.push(packed);
            }
          }
        }
      }
    }

    // 3. Narrowphase segment-segment checks with deduplication
    const visitedPairs = new Set<string>();
    const contacts: ContactPointRecord[] = [];
    let candidatePairs = 0;
    let stickingContacts = 0;
    let slidingContacts = 0;
    let maxPenetrationM = 0;
    let totalNormalForceN = 0;
    let totalTangentialForceN = 0;
    let contactEnergyJ = 0;
    let frictionDissipationJ = 0;

    for (const bucket of grid.values()) {
      const len = bucket.length;
      if (len < 2) continue;

      for (let a = 0; a < len; a++) {
        const pA = bucket[a];
        const yA = pA >>> 16;
        const sA = pA & 0xffff;

        for (let b = a + 1; b < len; b++) {
          const pB = bucket[b];
          const yB = pB >>> 16;
          const sB = pB & 0xffff;

          // Skip adjacent topological segments on the same yarn
          if (yA === yB && Math.abs(sA - sB) <= 3) continue;

          // Canonical ordered key
          const ordered =
            yA < yB || (yA === yB && sA < sB)
              ? `${yA}:${sA}|${yB}:${sB}`
              : `${yB}:${sB}|${yA}:${sA}`;
          if (visitedPairs.has(ordered)) continue;
          visitedPairs.add(ordered);
          candidatePairs++;

          const stA = states[yA];
          const stB = states[yB];
          const posA = stA.yarn.positions;
          const posB = stB.yarn.positions;

          const iA0 = sA * 3;
          const iA1 = (sA + 1) * 3;
          const iB0 = sB * 3;
          const iB1 = (sB + 1) * 3;

          const closest = closestPointsBetweenSegments(
            posA[iA0],
            posA[iA0 + 1],
            posA[iA0 + 2],
            posA[iA1],
            posA[iA1 + 1],
            posA[iA1 + 2],
            posB[iB0],
            posB[iB0 + 1],
            posB[iB0 + 2],
            posB[iB1],
            posB[iB1 + 1],
            posB[iB1 + 2]
          );

          const dist = Math.sqrt(closest.distSq);
          // Contact normal from B -> A
          let nx = 0;
          let ny = 0;
          let nz = 1;
          if (dist > 1e-12) {
            nx = (closest.ax - closest.bx) / dist;
            ny = (closest.ay - closest.by) / dist;
            nz = (closest.az - closest.bz) / dist;
          }

          // Directional effective cross-section radius accounting for elliptical flattening along Z (bishopU)
          const rA = evalEffectiveContactRadius(stA.yarn, sA, closest.s, nx, ny, nz);
          const rB = evalEffectiveContactRadius(stB.yarn, sB, closest.t, nx, ny, nz);
          const rSum = rA + rB;
          const penetration = rSum - dist;

          if (penetration <= -proximityMargin) continue;

          const actualPen = Math.max(0, penetration);
          if (actualPen > maxPenetrationM) maxPenetrationM = actualPen;

          let fn = 0;
          let ftMag = 0;
          let sliding = false;

          if (actualPen > 0) {
            // Nonlinear transverse compression stiffness derived from E_trans * meanSegmentLen
            const eTrans = 0.5 * (stA.yarn.definition.transverseModulusPa + stB.yarn.definition.transverseModulusPa);
            const segLen = 0.5 * (stA.yarn.restEdgeLengths[sA] + stB.yarn.restEdgeLengths[sB]);
            const kNormal = eTrans * segLen * 0.45;
            const normRatio = actualPen / Math.max(1e-7, rSum);
            // Nonlinear Hertz/compaction stiffening as void fraction collapses
            fn = kNormal * actualPen * (1 + 8.0 * normRatio * normRatio);
            contactEnergyJ += 0.5 * kNormal * actualPen * actualPen * (1 + 4.0 * normRatio * normRatio);
            totalNormalForceN += fn;

            // Persistent tangential displacement tracking for Coulomb stick-slip friction
            const relX = closest.ax - closest.bx;
            const relY = closest.ay - closest.by;
            const relZ = closest.az - closest.bz;

            let mem = this.memory.get(ordered);
            if (!mem) {
              mem = {
                lastRelX: relX,
                lastRelY: relY,
                lastRelZ: relZ,
                tangentialDispX: 0,
                tangentialDispY: 0,
                tangentialDispZ: 0,
                lastSeenStep: this.stepCounter
              };
              this.memory.set(ordered, mem);
            } else {
              const dRelX = relX - mem.lastRelX;
              const dRelY = relY - mem.lastRelY;
              const dRelZ = relZ - mem.lastRelZ;
              // Remove normal component so only tangential slip remains
              const dDotN = dRelX * nx + dRelY * ny + dRelZ * nz;
              mem.tangentialDispX += dRelX - dDotN * nx;
              mem.tangentialDispY += dRelY - dDotN * ny;
              mem.tangentialDispZ += dRelZ - dDotN * nz;
              // Also project existing tangential vector onto current tangent plane
              const uDotN =
                mem.tangentialDispX * nx + mem.tangentialDispY * ny + mem.tangentialDispZ * nz;
              mem.tangentialDispX -= uDotN * nx;
              mem.tangentialDispY -= uDotN * ny;
              mem.tangentialDispZ -= uDotN * nz;
              mem.lastRelX = relX;
              mem.lastRelY = relY;
              mem.lastRelZ = relZ;
              mem.lastSeenStep = this.stepCounter;
            }

            const dmgMultA = damagedMap?.get(yA) ?? 1.0;
            const dmgMultB = damagedMap?.get(yB) ?? 1.0;
            const dmgMult = Math.min(dmgMultA, dmgMultB);

            const muS =
              0.5 *
              (stA.yarn.definition.fiber.surfaceStaticFriction +
                stB.yarn.definition.fiber.surfaceStaticFriction) *
              frictionScale *
              dmgMult;
            const muK =
              0.5 *
              (stA.yarn.definition.fiber.surfaceKineticFriction +
                stB.yarn.definition.fiber.surfaceKineticFriction) *
              frictionScale *
              dmgMult;

            const kTang = kNormal * 0.55;
            const ftTrialX = -kTang * mem.tangentialDispX;
            const ftTrialY = -kTang * mem.tangentialDispY;
            const ftTrialZ = -kTang * mem.tangentialDispZ;
            const ftTrialMag = Math.hypot(ftTrialX, ftTrialY, ftTrialZ);

            let ftx = ftTrialX;
            let fty = ftTrialY;
            let ftz = ftTrialZ;

            const maxStaticF = muS * fn;
            if (ftTrialMag > maxStaticF && ftTrialMag > 1e-15) {
              // Coulomb kinetic slip with return mapping onto μ_k F_n cone
              sliding = true;
              const kineticF = muK * fn;
              const ratio = kineticF / ftTrialMag;
              ftx *= ratio;
              fty *= ratio;
              ftz *= ratio;
              const slipDist = (ftTrialMag - kineticF) / Math.max(1e-9, kTang);
              frictionDissipationJ += kineticF * slipDist;
              // Clamp stored tangential displacement to cone boundary
              mem.tangentialDispX = -ftx / Math.max(1e-9, kTang);
              mem.tangentialDispY = -fty / Math.max(1e-9, kTang);
              mem.tangentialDispZ = -ftz / Math.max(1e-9, kTang);
              ftMag = kineticF;
              slidingContacts++;
            } else {
              ftMag = ftTrialMag;
              stickingContacts++;
            }
            totalTangentialForceN += ftMag;

            if (!detectOnly) {
              const totalFx = fn * nx + ftx;
              const totalFy = fn * ny + fty;
              const totalFz = fn * nz + ftz;

              const wA0 = 1 - closest.s;
              const wA1 = closest.s;
              const wB0 = 1 - closest.t;
              const wB1 = closest.t;

              stA.forces[iA0] += totalFx * wA0;
              stA.forces[iA0 + 1] += totalFy * wA0;
              stA.forces[iA0 + 2] += totalFz * wA0;
              stA.forces[iA1] += totalFx * wA1;
              stA.forces[iA1 + 1] += totalFy * wA1;
              stA.forces[iA1 + 2] += totalFz * wA1;

              stB.forces[iB0] -= totalFx * wB0;
              stB.forces[iB0 + 1] -= totalFy * wB0;
              stB.forces[iB0 + 2] -= totalFz * wB0;
              stB.forces[iB1] -= totalFx * wB1;
              stB.forces[iB1 + 1] -= totalFy * wB1;
              stB.forces[iB1 + 2] -= totalFz * wB1;
            }
          }

          contacts.push({
            key: ordered,
            yarnA: yA,
            segA: sA,
            yarnB: yB,
            segB: sB,
            paramA: closest.s,
            paramB: closest.t,
            position: [
              0.5 * (closest.ax + closest.bx),
              0.5 * (closest.ay + closest.by),
              0.5 * (closest.az + closest.bz)
            ],
            normal: [nx, ny, nz],
            penetrationM: actualPen,
            normalForceN: fn,
            tangentialForceN: ftMag,
            sliding
          });
        }
      }
    }

    // Prune stale persistent contact entries
    if (this.stepCounter % 16 === 0) {
      for (const [k, mem] of this.memory.entries()) {
        if (this.stepCounter - mem.lastSeenStep > 4) {
          this.memory.delete(k);
        }
      }
    }

    this.lastContacts = contacts;
    this.lastTelemetry = {
      candidatePairs,
      activeContacts: contacts.length,
      stickingContacts,
      slidingContacts,
      maxPenetrationM,
      totalNormalForceN,
      totalTangentialForceN,
      contactEnergyJ,
      frictionDissipationJ
    };
    return this.lastTelemetry;
  }
}

/**
 * Evaluates directional contact radius of an elliptical yarn cross-section along normal n.
 * Uses bishopU (minor axis b, fabric-normal) and bishopV (major axis a, in-plane).
 */
function evalEffectiveContactRadius(
  yarn: YarnCenterline,
  seg: number,
  param: number,
  nx: number,
  ny: number,
  nz: number
): number {
  const a = yarn.radiusMajor[seg] * (1 - param) + yarn.radiusMajor[seg + 1] * param;
  const b = yarn.radiusMinor[seg] * (1 - param) + yarn.radiusMinor[seg + 1] * param;
  const ux = yarn.bishopU[seg * 3];
  const uy = yarn.bishopU[seg * 3 + 1];
  const uz = yarn.bishopU[seg * 3 + 2];
  const vx = yarn.bishopV[seg * 3];
  const vy = yarn.bishopV[seg * 3 + 1];
  const vz = yarn.bishopV[seg * 3 + 2];

  const cU = Math.abs(nx * ux + ny * uy + nz * uz);
  const cV = Math.abs(nx * vx + ny * vy + nz * vz);
  const norm = Math.hypot(cU, cV);
  if (norm < 1e-6) return 0.5 * (a + b);
  const nu = cU / norm;
  const nv = cV / norm;
  // Support function of ellipse with semi-axes (b along U, a along V): sqrt((b*nu)^2 + (a*nv)^2)
  return Math.sqrt(b * b * nu * nu + a * a * nv * nv);
}

/**
 * Convenience helper to inspect rest-state yarn proximity/penetration on a static RUC.
 */
export function inspectRestContacts(
  yarns: readonly YarnCenterline[],
  proximityMarginM = 0
): {
  readonly contacts: readonly ContactPointRecord[];
  readonly maxPenetrationM: number;
  readonly activeContacts: number;
} {
  // Build lightweight read-only states
  const states: YarnDynamicState[] = yarns.map(yarn => ({
    yarn,
    velocities: new Float32Array(yarn.vertexCount * 3),
    forces: new Float32Array(yarn.vertexCount * 3),
    masses: new Float32Array(yarn.vertexCount),
    invMasses: new Float32Array(yarn.vertexCount),
    axialStrains: new Float32Array(yarn.vertexCount - 1),
    axialForces: new Float32Array(yarn.vertexCount - 1),
    restKappaBinormal: new Float32Array(yarn.vertexCount * 3),
    curvatures: new Float32Array(yarn.vertexCount),
    brokenSegments: new Uint8Array(yarn.vertexCount - 1),
    twistVelocities: new Float32Array(yarn.vertexCount - 1),
    twistTorques: new Float32Array(yarn.vertexCount - 1)
  }));

  const solver = new YarnContactFrictionSolver();
  const telemetry = solver.resolveContacts(states, {
    detectOnly: true,
    proximityMarginM
  });

  return {
    contacts: solver.lastContacts,
    maxPenetrationM: telemetry.maxPenetrationM,
    activeContacts: telemetry.activeContacts
  };
}
