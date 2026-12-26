/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript Hardware Physics Kernel for 3D Garment Trims:
 * - Multi-node XPBD/Verlet Cordon / Drawstring rope simulation with weighted metallic aglets,
 *   aerodynamic wind response, anchor inertia from live avatar motion, inextensible length
 *   constraints, garment-surface outward clearance, and twin-strand separation.
 * - Damped 2-axis physical pendulum hinge for metallic Zipper Pull-Tabs reacting to avatar stride,
 *   turns, gravity, and wind without clipping backward into the cloth surface.
 *
 * Zero DOM / Three.js dependencies so every physical invariant runs identically in browsers
 * and `node:test`.
 */

import type { WindVectorConfig } from '../ports/simulation-ports';

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CordonStepInput {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly anchorZ: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly normalZ: number;
  readonly windX: number;
  readonly windY: number;
  readonly windZ: number;
  readonly dtSec: number;
}

/**
 * Converts the studio WindVectorConfig into a live 3D world-space velocity vector (m/s)
 * for aerodynamic coupling onto hanging cordons and zipper pulls.
 */
export function computeHardwareWindVector(
  wind: WindVectorConfig | null | undefined,
  timeSec: number
): Vec3Tuple {
  if (!wind || !wind.enabled || wind.speedMps <= 0.01) {
    return { x: 0, y: 0, z: 0 };
  }
  const azRad = (wind.azimuthDeg * Math.PI) / 180;
  const elRad = ((wind.elevationDeg ?? 0) * Math.PI) / 180;
  const gustFreq = Math.max(0.1, wind.gustFrequencyHz ?? 0.6);
  const gustStrength = Math.max(0, Math.min(1, wind.gustStrength ?? 0));
  const gustMod =
    wind.mode === 'gusting' || wind.mode === 'crosswind'
      ? 1 + gustStrength * 0.65 * Math.sin(timeSec * gustFreq * Math.PI * 2)
      : 1 + gustStrength * 0.25 * Math.sin(timeSec * gustFreq * Math.PI * 2);
  const speed = Math.max(0, wind.speedMps) * gustMod;
  const cosEl = Math.cos(elRad);
  const turb = Math.max(0, wind.turbulence ?? 0.15) * speed * 0.18;
  return {
    x: Math.sin(azRad) * cosEl * speed + Math.sin(timeSec * 3.7) * turb,
    y: Math.sin(elRad) * speed + Math.cos(timeSec * 2.9) * turb * 0.5,
    z: Math.cos(azRad) * cosEl * speed + Math.cos(timeSec * 4.1) * turb
  };
}

/**
 * Multi-node inextensible Verlet/XPBD rope strand for a hanging garment Cordon / Drawstring
 * with a weighted metallic aglet cap at the distal tip.
 */
export class CordonStrandSim {
  public readonly nodeCount: number;
  public readonly totalLengthM: number;
  public readonly segmentLengthM: number;
  /** Flat world-space positions [x0, y0, z0, x1, y1, z1, ...] */
  public readonly positions: Float32Array;
  private readonly prevPositions: Float32Array;
  private readonly invMasses: Float32Array;
  private initialized = false;
  private readonly outwardStandOffM: number;

  public constructor(totalLengthM = 0.16, nodeCount = 8, outwardStandOffM = 0.0085) {
    this.nodeCount = Math.max(4, Math.min(16, Math.round(nodeCount)));
    this.totalLengthM = Math.max(0.05, Math.min(0.45, totalLengthM));
    this.segmentLengthM = this.totalLengthM / (this.nodeCount - 1);
    this.outwardStandOffM = Math.max(0.004, outwardStandOffM);
    this.positions = new Float32Array(this.nodeCount * 3);
    this.prevPositions = new Float32Array(this.nodeCount * 3);
    this.invMasses = new Float32Array(this.nodeCount);

    this.invMasses[0] = 0; // Pinned cleanly at the cloth eyelet grommet
    for (let i = 1; i < this.nodeCount; i++) {
      // Distal metallic aglet is heavier (~2.6x mass -> lower invMass) for crisp weighted hang & whip!
      this.invMasses[i] = i === this.nodeCount - 1 ? 0.38 : 1.0;
    }
  }

  public resetToAnchor(
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    normalX: number,
    normalY: number,
    normalZ: number
  ): void {
    const nLen = Math.hypot(normalX, normalY, normalZ) || 1;
    const nx = normalX / nLen;
    const ny = normalY / nLen;
    const nz = normalZ / nLen;
    for (let i = 0; i < this.nodeCount; i++) {
      const s = i * this.segmentLengthM;
      // Gentle natural forward exit curve out of eyelet, then clean vertical gravity hang
      const exitOut = this.outwardStandOffM + Math.sin(Math.min(1, i / 2.5) * Math.PI * 0.5) * 0.009;
      const x = anchorX + nx * exitOut;
      const y = anchorY + ny * (this.outwardStandOffM * 0.25) - s;
      const z = anchorZ + nz * exitOut;
      const idx = i * 3;
      this.positions[idx] = x;
      this.positions[idx + 1] = y;
      this.positions[idx + 2] = z;
      this.prevPositions[idx] = x;
      this.prevPositions[idx + 1] = y;
      this.prevPositions[idx + 2] = z;
    }
    this.initialized = true;
  }

  public step(input: CordonStepInput): void {
    const dt = Math.min(0.033, Math.max(0.002, input.dtSec));
    const nLen = Math.hypot(input.normalX, input.normalY, input.normalZ) || 1;
    const nx = input.normalX / nLen;
    const ny = input.normalY / nLen;
    const nz = input.normalZ / nLen;

    const rootX = input.anchorX + nx * 0.004;
    const rootY = input.anchorY + ny * 0.004;
    const rootZ = input.anchorZ + nz * 0.004;

    if (!this.initialized) {
      this.resetToAnchor(input.anchorX, input.anchorY, input.anchorZ, nx, ny, nz);
      return;
    }

    // Teleport guard (e.g., garment switch or timeline scrub jump > 22cm)
    const jumpDist = Math.hypot(
      rootX - this.positions[0],
      rootY - this.positions[1],
      rootZ - this.positions[2]
    );
    if (jumpDist > 0.22 || !Number.isFinite(jumpDist)) {
      this.resetToAnchor(input.anchorX, input.anchorY, input.anchorZ, nx, ny, nz);
      return;
    }

    const pos = this.positions;
    const prev = this.prevPositions;
    const dtSq = dt * dt;
    // Slight air damping keeps braided cotton cords silky without chaotic jitter
    const damping = Math.pow(0.24, dt);
    const windScale = 0.68;

    // 1. Pin node 0 directly to the moving garment eyelet
    prev[0] = pos[0];
    prev[1] = pos[1];
    prev[2] = pos[2];
    pos[0] = rootX;
    pos[1] = rootY;
    pos[2] = rootZ;

    // 2. Verlet integration with gravity + aerodynamic wind drag
    for (let i = 1; i < this.nodeCount; i++) {
      const idx = i * 3;
      const cx = pos[idx];
      const cy = pos[idx + 1];
      const cz = pos[idx + 2];

      let vx = (cx - prev[idx]) * damping;
      let vy = (cy - prev[idx + 1]) * damping;
      let vz = (cz - prev[idx + 2]) * damping;

      // Clamp per-step displacement so fast turns never explode cord momentum
      const vMag = Math.hypot(vx, vy, vz);
      const maxStep = 0.045;
      if (vMag > maxStep) {
        const s = maxStep / vMag;
        vx *= s;
        vy *= s;
        vz *= s;
      }

      prev[idx] = cx;
      prev[idx + 1] = cy;
      prev[idx + 2] = cz;

      // Relative wind force scaled by cord lightness (aglet is heavier -> less blown by wind)
      const windGain = windScale * this.invMasses[i];
      const ax = input.windX * windGain;
      const ay = -9.81 + input.windY * windGain;
      const az = input.windZ * windGain;

      pos[idx] = cx + vx + ax * dtSq;
      pos[idx + 1] = cy + vy + ay * dtSq;
      pos[idx + 2] = cz + vz + az * dtSq;
    }

    // 3. XPBD/PBD Inextensible Distance + Gentle Bending + Outward Garment Surface Clearance
    const segLen = this.segmentLengthM;
    // Project outward normal strictly horizontally (pny = 0) for the garment clearance plane
    // so tilted collar/upper-chest normals NEVER push hanging cords upward or diagonally sideways!
    const hLen = Math.hypot(nx, nz);
    const pnx = hLen > 0.15 ? nx / hLen : 0;
    const pny = 0;
    const pnz = hLen > 0.15 ? nz / hLen : 1;

    const iterations = 12;
    for (let iter = 0; iter < iterations; iter++) {
      // Pin root
      pos[0] = rootX;
      pos[1] = rootY;
      pos[2] = rootZ;

      // Subtle cord stiffness right at the eyelet exit (node 1 emerges smoothly outward)
      if (this.nodeCount >= 3) {
        const idx1 = 3;
        const rx = pos[idx1] - rootX;
        const ry = pos[idx1 + 1] - rootY;
        const rz = pos[idx1 + 2] - rootZ;
        const dotOut = rx * pnx + ry * pny + rz * pnz;
        const minExitOut = 0.008;
        if (dotOut < minExitOut) {
          const push = (minExitOut - dotOut) * 0.75;
          pos[idx1] += pnx * push;
          pos[idx1 + 1] += pny * push;
          pos[idx1 + 2] += pnz * push;
        }
      }

      // Garment front surface clearance plane: keeps hanging cordons cleanly outside chest/waist fabric
      for (let i = 1; i < this.nodeCount; i++) {
        const idx = i * 3;
        const relX = pos[idx] - input.anchorX;
        const relY = pos[idx + 1] - input.anchorY;
        const relZ = pos[idx + 2] - input.anchorZ;
        const signedOut = relX * pnx + relY * pny + relZ * pnz;
        const minClear = this.outwardStandOffM;
        if (signedOut < minClear) {
          const push = minClear - signedOut;
          pos[idx] += pnx * push;
          pos[idx + 1] += pny * push;
          pos[idx + 2] += pnz * push;
        }
      }

      // Distance constraints along rope chain (runs last per iteration so every segment stays crisp & inextensible)
      for (let i = 0; i < this.nodeCount - 1; i++) {
        const a = i * 3;
        const b = (i + 1) * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) {
          pos[b + 1] = pos[a + 1] - segLen;
          continue;
        }
        const diff = (dist - segLen) / dist;
        const wA = this.invMasses[i];
        const wB = this.invMasses[i + 1];
        const wSum = wA + wB;
        if (wSum <= 0) continue;
        const corrA = (wA / wSum) * diff;
        const corrB = (wB / wSum) * diff;
        pos[a] += dx * corrA;
        pos[a + 1] += dy * corrA;
        pos[a + 2] += dz * corrA;
        pos[b] -= dx * corrB;
        pos[b + 1] -= dy * corrB;
        pos[b + 2] -= dz * corrB;
      }
    }
  }

  /**
   * Projects hanging cordon nodes smoothly outside the live 3D garment cloth surface directly
   * underneath the eyelet (e.g. chest/bust contour below a sweatshirt collar or pelvis below a
   * jogger waistband), then re-enforces inextensible segment lengths so cords drape cleanly over
   * curved fabric without ever clipping inside.
   */
  public projectOutsideClothSurface(
    clothPositions: Float32Array,
    clothNormals: Float32Array,
    normalX: number,
    normalZ: number,
    clearanceM = 0.011
  ): void {
    const nVerts = Math.floor(clothPositions.length / 3);
    if (nVerts <= 0 || !this.initialized) return;
    const hLen = Math.hypot(normalX, normalZ);
    if (hLen < 1e-4) return;
    const ox = normalX / hLen;
    const oz = normalZ / hLen;
    // Lateral right tangent in XZ plane perpendicular to (ox, oz)
    const tx = oz;
    const tz = -ox;

    const pos = this.positions;
    const anchorOut = pos[0] * ox + pos[2] * oz;
    let pushedAny = false;

    const prev = this.prevPositions;
    const stride = nVerts > 2500 ? 2 : 1;
    const nodeTargetOut = new Float32Array(this.nodeCount);
    nodeTargetOut.fill(-1e9);

    for (let i = 1; i < this.nodeCount; i++) {
      const idx = i * 3;
      const px = pos[idx];
      const py = pos[idx + 1];
      const pz = pos[idx + 2];
      const nodeLat = px * tx + pz * tz;
      const nodeOut = px * ox + pz * oz;
      let maxClothOut = -Infinity;

      for (let v = 0; v < nVerts; v += stride) {
        const vi = v * 3;
        const vy = clothPositions[vi + 1];
        if (Math.abs(vy - py) > 0.048) continue;
        const vx = clothPositions[vi];
        const vz = clothPositions[vi + 2];
        const vLat = vx * tx + vz * tz;
        if (Math.abs(vLat - nodeLat) > 0.062) continue;
        const vOut = vx * ox + vz * oz;
        // Ignore rear-of-body cloth vertices behind the eyelet hemisphere
        if (vOut < anchorOut - 0.06) continue;
        const vnx = clothNormals[vi] ?? 0;
        const vnz = clothNormals[vi + 2] ?? 0;
        if (vnx * ox + vnz * oz < 0.08) continue;
        if (vOut > maxClothOut) maxClothOut = vOut;
      }

      if (maxClothOut > -Infinity) {
        const targetOut = maxClothOut + clearanceM;
        nodeTargetOut[i] = targetOut;
        if (nodeOut < targetOut) {
          const delta = targetOut - nodeOut;
          pos[idx] += ox * delta;
          pos[idx + 2] += oz * delta;
          prev[idx] += ox * delta * 0.65;
          prev[idx + 2] += oz * delta * 0.65;
          pushedAny = true;
        }
      }
    }

    if (pushedAny) {
      const segLen = this.segmentLengthM;
      for (let iter = 0; iter < 5; iter++) {
        for (let i = 0; i < this.nodeCount - 1; i++) {
          const a = i * 3;
          const b = (i + 1) * 3;
          const dx = pos[b] - pos[a];
          const dy = pos[b + 1] - pos[a + 1];
          const dz = pos[b + 2] - pos[a + 2];
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 1e-6) continue;
          const diff = (dist - segLen) / dist;
          const wA = this.invMasses[i];
          const wB = this.invMasses[i + 1];
          const wSum = wA + wB;
          if (wSum <= 0) continue;
          const corrA = (wA / wSum) * diff;
          const corrB = (wB / wSum) * diff;
          pos[a] += dx * corrA;
          pos[a + 1] += dy * corrA;
          pos[a + 2] += dz * corrA;
          pos[b] -= dx * corrB;
          pos[b + 1] -= dy * corrB;
          pos[b + 2] -= dz * corrB;
        }
        // Re-enforce outward bust/waist surface barrier after each rope stretch pass so tips never dip inside!
        for (let i = 1; i < this.nodeCount; i++) {
          const tOut = nodeTargetOut[i];
          if (tOut <= -1e8) continue;
          const idx = i * 3;
          const curOut = pos[idx] * ox + pos[idx + 2] * oz;
          if (curOut < tOut) {
            const d = tOut - curOut;
            pos[idx] += ox * d;
            pos[idx + 2] += oz * d;
          }
        }
      }
    }
  }

  /**
   * Computes distal aglet tip direction (unit vector from second-to-last node to tip)
   * for crisp 3D metal aglet alignment.
   */
  public getTipDirection(): Vec3Tuple {
    const last = (this.nodeCount - 1) * 3;
    const prev = (this.nodeCount - 2) * 3;
    const dx = this.positions[last] - this.positions[prev];
    const dy = this.positions[last + 1] - this.positions[prev + 1];
    const dz = this.positions[last + 2] - this.positions[prev + 2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return { x: 0, y: -1, z: 0 };
    return { x: dx / len, y: dy / len, z: dz / len };
  }
}

/**
 * Resolves gentle mutual collision between twin hanging drawstring strands so left and right
 * cords drape side-by-side naturally without overlapping into a single line.
 */
export function resolveTwinCordonSeparation(
  strandA: CordonStrandSim,
  strandB: CordonStrandSim,
  minSeparationM = 0.0085
): void {
  const n = Math.min(strandA.nodeCount, strandB.nodeCount);
  const pA = strandA.positions;
  const pB = strandB.positions;
  for (let i = 1; i < n; i++) {
    const idx = i * 3;
    const dx = pB[idx] - pA[idx];
    const dy = pB[idx + 1] - pA[idx + 1];
    const dz = pB[idx + 2] - pA[idx + 2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 1e-6 && dist < minSeparationM) {
      const halfPush = (minSeparationM - dist) * 0.5;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      pA[idx] -= nx * halfPush;
      pA[idx + 1] -= ny * halfPush;
      pA[idx + 2] -= nz * halfPush;
      pB[idx] += nx * halfPush;
      pB[idx + 1] += ny * halfPush;
      pB[idx + 2] += nz * halfPush;
    }
  }
}

export interface ZipperPullStepInput {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly anchorZ: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly normalZ: number;
  readonly windX: number;
  readonly windY: number;
  readonly windZ: number;
  readonly dtSec: number;
}

/**
 * Physical 2-axis hinged pendulum simulator for metallic Zipper Pull-Tabs.
 * Responds to live anchor acceleration (walking stride, runway turns, hip shifts),
 * gravity restoring torque, and wind while clamping swing outward so the metal pull
 * never penetrates backward through the garment cloth.
 */
export class ZipperPullPendulumSim {
  /** Outward lift angle from cloth surface (radians, >= 0.08 resting against fabric) */
  public pitchRad = 0.14;
  /** Lateral side-to-side swing angle (radians) */
  public rollRad = 0;

  private pitchVel = 0;
  private rollVel = 0;
  private prevX = 0;
  private prevY = 0;
  private prevZ = 0;
  private prevVx = 0;
  private prevVy = 0;
  private prevVz = 0;
  private historyCount = 0;

  public reset(): void {
    this.pitchRad = 0.14;
    this.rollRad = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.historyCount = 0;
  }

  public step(input: ZipperPullStepInput): { readonly pitchRad: number; readonly rollRad: number } {
    const dt = Math.min(0.033, Math.max(0.002, input.dtSec));
    const nLen = Math.hypot(input.normalX, input.normalY, input.normalZ) || 1;
    const nx = input.normalX / nLen;
    const ny = input.normalY / nLen;
    const nz = input.normalZ / nLen;

    // Right tangent vector perpendicular to cloth normal and world Up
    let rx = nz;
    let rz = -nx;
    const rLen = Math.hypot(rx, rz);
    if (rLen > 1e-4) {
      rx /= rLen;
      rz /= rLen;
    } else {
      rx = 1;
      rz = 0;
    }

    let ax = 0;
    let ay = 0;
    let az = 0;
    if (this.historyCount === 0) {
      this.prevX = input.anchorX;
      this.prevY = input.anchorY;
      this.prevZ = input.anchorZ;
      this.historyCount = 1;
    } else {
      const vx = (input.anchorX - this.prevX) / dt;
      const vy = (input.anchorY - this.prevY) / dt;
      const vz = (input.anchorZ - this.prevZ) / dt;
      this.prevX = input.anchorX;
      this.prevY = input.anchorY;
      this.prevZ = input.anchorZ;
      if (this.historyCount >= 2) {
        const rawAx = (vx - this.prevVx) / dt;
        const rawAy = (vy - this.prevVy) / dt;
        const rawAz = (vz - this.prevVz) / dt;
        // Clamp extreme impulse spikes during instant pose swaps
        const aMag = Math.hypot(rawAx, rawAy, rawAz);
        const maxAccel = 18;
        const s = aMag > maxAccel ? maxAccel / aMag : 1;
        ax = rawAx * s;
        ay = rawAy * s;
        az = rawAz * s;
      } else {
        this.historyCount = 2;
      }
      this.prevVx = vx;
      this.prevVy = vy;
      this.prevVz = vz;
    }

    // Physical pendulum length (~2.2cm metal pull tab) -> natural frequency ~ sqrt(g/L) ~ 21 rad/s
    const invLen = 36;
    const restPitch = 0.14;
    const damping = 5.4;

    // Outward inertial + wind torque on pitch (pull lifts outward when garment accelerates backward/up)
    const normalAccel = -(ax * nx + ay * ny + az * nz);
    const windOut = (input.windX * nx + input.windZ * nz) * 0.45;
    const pitchTorque =
      -(this.pitchRad - restPitch) * 28.0 -
      this.pitchVel * damping +
      (normalAccel * 0.35 + windOut) * invLen * 0.08;

    // Lateral inertial + wind torque on roll (side-to-side swing during walking/hip sway)
    const lateralAccel = -(ax * rx + az * rz);
    const windLat = (input.windX * rx + input.windZ * rz) * 0.55;
    const rollTorque =
      -this.rollRad * 26.0 -
      this.rollVel * damping +
      (lateralAccel * 0.45 + windLat) * invLen * 0.1;

    this.pitchVel += pitchTorque * dt;
    this.rollVel += rollTorque * dt;
    this.pitchRad += this.pitchVel * dt;
    this.rollRad += this.rollVel * dt;

    // Physical garment surface stop: pull tab cannot swing backward through cloth (min pitch 0.08 rad)
    if (this.pitchRad < 0.08) {
      this.pitchRad = 0.08;
      if (this.pitchVel < 0) this.pitchVel *= -0.18;
    } else if (this.pitchRad > 1.25) {
      this.pitchRad = 1.25;
      if (this.pitchVel > 0) this.pitchVel = 0;
    }

    if (this.rollRad < -0.78) {
      this.rollRad = -0.78;
      if (this.rollVel < 0) this.rollVel *= -0.2;
    } else if (this.rollRad > 0.78) {
      this.rollRad = 0.78;
      if (this.rollVel > 0) this.rollVel *= -0.2;
    }

    return { pitchRad: this.pitchRad, rollRad: this.rollRad };
  }
}
