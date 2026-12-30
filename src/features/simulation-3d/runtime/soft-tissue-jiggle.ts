/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { SoftTissueContactFeedback } from '../ports/simulation-ports';

/**
 * Pure-TypeScript Full-Body Soft-Tissue Secondary Dynamics Engine
 * (Bust, Hips, Lower Hips, Legs & Arms) plus High-Poly Analytical Normal-Delta
 * Procedural Morph-Target Synthesizer.
 *
 * Uses five independent 3D damped harmonic oscillators driven by real skeletal
 * bone accelerations (`Spine2` for Bust & Arms, `Hips` for Hips, Lower Hips & Legs)
 * plus stride heel-strike impulses, centrifugal yaw inertia, and manual impulses.
 *
 * Legs (thighs + posterior calves) and Arms (upper arms / biceps / triceps) use
 * firmer frequencies, stronger damping, and lower excursion amplitude than Bust/Hips/Lower Hips
 * for authentic anatomical muscle & soft-tissue secondary motion.
 *
 * Every procedural morph target computes smooth vertex-normal deltas directly on
 * the 4x subdivided high-poly mesh triangles so curved anatomical lighting stays
 * silky high-poly during bounce (never flat-faceted), and mirrors 1:1 onto the
 * paired `AvatarSurfaceBVH` collision proxy.
 */

export type SoftTissueZoneId = 'bust' | 'hips' | 'lowerHips' | 'legs' | 'arms';

export interface SoftTissueOscillatorState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface SoftTissueZoneConfig {
  /** Angular natural frequency omega0 in rad/s (higher = firmer tissue) */
  readonly omega: number;
  /** Damping ratio zeta in (0..1) (lower = bouncier, 0.22..0.38 = realistic soft tissue) */
  readonly zeta: number;
  /** Inertial acceleration coupling gain (maps m/s^2 bone accel -> local morph excitation) */
  readonly accelGainX: number;
  readonly accelGainY: number;
  readonly accelGainZ: number;
  /** Centrifugal / rotational yaw velocity coupling into lateral & outward sway */
  readonly yawSwirlGain: number;
  /** Maximum morph-unit excursion clamp per axis (keeps tissue strictly anatomical) */
  readonly maxExcursion: number;
  /** Peak physical displacement in millimeters at 1.0 morph unit (for telemetry) */
  readonly mmPerUnit: number;
}

export const DEFAULT_SOFT_TISSUE_ZONE_CONFIGS: Readonly<Record<SoftTissueZoneId, SoftTissueZoneConfig>> = {
  bust: {
    omega: 15.6,
    zeta: 0.17,
    accelGainX: 0.17,
    accelGainY: 0.25,
    accelGainZ: 0.18,
    yawSwirlGain: 0.105,
    maxExcursion: 1.5,
    mmPerUnit: 22
  },
  hips: {
    omega: 13.8,
    zeta: 0.19,
    accelGainX: 0.19,
    accelGainY: 0.18,
    accelGainZ: 0.15,
    yawSwirlGain: 0.095,
    maxExcursion: 1.32,
    mmPerUnit: 24
  },
  lowerHips: {
    omega: 12.6,
    zeta: 0.17,
    accelGainX: 0.21,
    accelGainY: 0.24,
    accelGainZ: 0.22,
    yawSwirlGain: 0.11,
    maxExcursion: 1.42,
    mmPerUnit: 28
  },
  // Upper thighs & posterior calves: supple jello-like soft tissue when bare, damped under tight hosiery
  legs: {
    omega: 16.4,
    zeta: 0.21,
    accelGainX: 0.135,
    accelGainY: 0.175,
    accelGainZ: 0.145,
    yawSwirlGain: 0.072,
    maxExcursion: 1.12,
    mmPerUnit: 15
  },
  // Upper arms (triceps/biceps): soft muscle-tissue secondary bounce
  arms: {
    omega: 20.5,
    zeta: 0.28,
    accelGainX: 0.085,
    accelGainY: 0.115,
    accelGainZ: 0.092,
    yawSwirlGain: 0.05,
    maxExcursion: 0.84,
    mmPerUnit: 9.5
  }
};

export interface SoftTissueBoneMotionSample {
  readonly dtSec: number;
  readonly chestPos: readonly [number, number, number];
  readonly chestQuat: readonly [number, number, number, number];
  readonly hipsPos: readonly [number, number, number];
  readonly hipsQuat: readonly [number, number, number, number];
  /** Optional left/right thigh vertical offset to capture stride heel-strike impulse */
  readonly stridePhaseImpulse?: number;
  /** Overall user bounce intensity multiplier (0..3.0, default 0.85) */
  readonly bounceIntensity: number;
  /** Fullness multipliers derived from active body morphs (0.5..1.8) */
  readonly bustFullness?: number;
  readonly hipsFullness?: number;
  readonly lowerHipsFullness?: number;
  readonly legsFullness?: number;
  readonly armsFullness?: number;
}

export interface SoftTissueBounceOutput {
  /** Local-frame morph weights [x, y, z] in [-maxExcursion..+maxExcursion] */
  readonly bust: readonly [number, number, number];
  readonly hips: readonly [number, number, number];
  readonly lowerHips: readonly [number, number, number];
  readonly legs: readonly [number, number, number];
  readonly arms: readonly [number, number, number];
  /** Live physical displacement magnitudes in millimeters */
  readonly bustMagnitudeMm: number;
  readonly hipsMagnitudeMm: number;
  readonly lowerHipsMagnitudeMm: number;
  readonly legsMagnitudeMm: number;
  readonly armsMagnitudeMm: number;
}

export interface SoftTissueMorphLandmarks {
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly hipsY: number;
  readonly waistY: number;
  readonly hipJointY: number;
  readonly kneeY: number;
  readonly bustY: number;
  readonly collarY: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly frontSign: 1 | -1;
  /** Optional limb landmarks (auto-inferred from height/torso span when omitted) */
  readonly shoulderY?: number;
  readonly elbowY?: number;
  readonly ankleY?: number;
  readonly shoulderHalfSpanX?: number;
}

const ALL_ZONES: readonly SoftTissueZoneId[] = ['bust', 'hips', 'lowerHips', 'legs', 'arms'];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function rotateByInverseQuat(
  vx: number,
  vy: number,
  vz: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number
): readonly [number, number, number] {
  const ix = -qx;
  const iy = -qy;
  const iz = -qz;
  const iw = qw;
  const tx = 2 * (iy * vz - iz * vy);
  const ty = 2 * (iz * vx - ix * vz);
  const tz = 2 * (ix * vy - iy * vx);
  return [
    vx + iw * tx + (iy * tz - iz * ty),
    vy + iw * ty + (iz * tx - ix * tz),
    vz + iw * tz + (ix * ty - iy * tx)
  ];
}

function extractQuatYaw(qx: number, qy: number, qz: number, qw: number): number {
  const sinyCosp = 2 * (qw * qy + qx * qz);
  const cosyCosp = 1 - 2 * (qy * qy + qx * qx);
  return Math.atan2(sinyCosp, cosyCosp);
}

/**
 * Pure deterministic 5-zone spring-damper physics solver for Bust, Hips, Lower Hips, Legs & Arms.
 */
export class SoftTissueJiggleEngine {
  private readonly zones: Record<SoftTissueZoneId, SoftTissueOscillatorState> = {
    bust: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    hips: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    lowerHips: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    legs: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    arms: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }
  };

  private hasHistory = false;
  private prevChestPos: [number, number, number] = [0, 0, 0];
  private prevChestVel: [number, number, number] = [0, 0, 0];
  private prevChestYaw = 0;

  private prevHipsPos: [number, number, number] = [0, 0, 0];
  private prevHipsVel: [number, number, number] = [0, 0, 0];
  private prevHipsYaw = 0;

  private readonly garmentCompression: Record<
    SoftTissueZoneId,
    { targetZ: number; extraZeta: number; indentMm: number; compressionN: number }
  > = {
    bust: { targetZ: 0, extraZeta: 0, indentMm: 0, compressionN: 0 },
    hips: { targetZ: 0, extraZeta: 0, indentMm: 0, compressionN: 0 },
    lowerHips: { targetZ: 0, extraZeta: 0, indentMm: 0, compressionN: 0 },
    legs: { targetZ: 0, extraZeta: 0, indentMm: 0, compressionN: 0 },
    arms: { targetZ: 0, extraZeta: 0, indentMm: 0, compressionN: 0 }
  };

  private lastOutput: SoftTissueBounceOutput = {
    bust: [0, 0, 0],
    hips: [0, 0, 0],
    lowerHips: [0, 0, 0],
    legs: [0, 0, 0],
    arms: [0, 0, 0],
    bustMagnitudeMm: 0,
    hipsMagnitudeMm: 0,
    lowerHipsMagnitudeMm: 0,
    legsMagnitudeMm: 0,
    armsMagnitudeMm: 0
  };

  public reset(): void {
    this.hasHistory = false;
    for (const key of ALL_ZONES) {
      const s = this.zones[key];
      s.x = 0;
      s.y = 0;
      s.z = 0;
      s.vx = 0;
      s.vy = 0;
      s.vz = 0;
      const g = this.garmentCompression[key];
      g.targetZ = 0;
      g.extraZeta = 0;
      g.indentMm = 0;
      g.compressionN = 0;
    }
    this.prevChestVel = [0, 0, 0];
    this.prevHipsVel = [0, 0, 0];
    this.lastOutput = {
      bust: [0, 0, 0],
      hips: [0, 0, 0],
      lowerHips: [0, 0, 0],
      legs: [0, 0, 0],
      arms: [0, 0, 0],
      bustMagnitudeMm: 0,
      hipsMagnitudeMm: 0,
      lowerHipsMagnitudeMm: 0,
      legsMagnitudeMm: 0,
      armsMagnitudeMm: 0
    };
  }

  /**
   * Two-way garment-to-soft-tissue contact feedback from the live cloth solver.
   * Normal garment contact forces compress underlying tissue inward (-Z in local morph space)
   * and add physical confinement damping proportional to contact load.
   */
  public applyGarmentCompressionFeedback(feedback: SoftTissueContactFeedback | null | undefined): boolean {
    let changed = false;
    const updateZone = (zone: SoftTissueZoneId, forceN: number, indentMm: number) => {
      const cfg = DEFAULT_SOFT_TISSUE_ZONE_CONFIGS[zone];
      const g = this.garmentCompression[zone];
      const safeForce = Number.isFinite(forceN) ? Math.max(0, forceN) : 0;
      const safeIndent = Number.isFinite(indentMm) ? Math.max(0, indentMm) : 0;
      const nextTargetZ = -clamp(safeIndent / Math.max(4, cfg.mmPerUnit), 0, 0.45);
      const nextExtraZeta = clamp(safeForce * 0.04, 0, 0.55);
      const blendedZ = g.targetZ * 0.65 + nextTargetZ * 0.35;
      const blendedZeta = g.extraZeta * 0.65 + nextExtraZeta * 0.35;
      if (Math.abs(blendedZ - g.targetZ) > 1e-4 || Math.abs(blendedZeta - g.extraZeta) > 1e-4) {
        changed = true;
      }
      g.targetZ = Math.abs(blendedZ) < 1e-5 ? 0 : blendedZ;
      g.extraZeta = Math.abs(blendedZeta) < 1e-5 ? 0 : blendedZeta;
      g.indentMm = g.indentMm * 0.65 + safeIndent * 0.35;
      g.compressionN = g.compressionN * 0.65 + safeForce * 0.35;
    };

    if (!feedback) {
      for (const zone of ALL_ZONES) {
        updateZone(zone, 0, 0);
      }
      return changed;
    }

    const meanIndentMm = Number.isFinite(feedback.meanIndentationMm)
      ? Math.max(0, feedback.meanIndentationMm!)
      : 0;
    const deriveIndentMm = (forceN: number) =>
      Math.max(meanIndentMm * (forceN > 0.01 ? 0.5 : 0), Math.min(8.0, forceN * 0.35));

    updateZone('bust', feedback.bustCompressionN, deriveIndentMm(feedback.bustCompressionN));
    updateZone('hips', feedback.hipCompressionN + feedback.waistCompressionN * 0.35, deriveIndentMm(feedback.hipCompressionN));
    updateZone('lowerHips', feedback.lowerHipCompressionN, deriveIndentMm(feedback.lowerHipCompressionN));
    updateZone('legs', feedback.thighCompressionN, deriveIndentMm(feedback.thighCompressionN));
    updateZone('arms', feedback.armCompressionN, deriveIndentMm(feedback.armCompressionN));
    return changed;
  }

  public getGarmentCompressionState(): Readonly<
    Record<SoftTissueZoneId, { readonly targetZ: number; readonly extraZeta: number; readonly indentMm: number; readonly compressionN: number }>
  > {
    return this.garmentCompression;
  }

  public resetVelocityHistoryOnly(): void {
    this.hasHistory = false;
    this.prevChestVel = [0, 0, 0];
    this.prevHipsVel = [0, 0, 0];
  }

  /**
   * Injects a controlled velocity impulse into one anatomical soft-tissue zone
   * (e.g., when morph sliders change or during heel-strike / pose transitions).
   */
  public injectImpulse(zone: SoftTissueZoneId, dvx: number, dvy: number, dvz: number): void {
    const s = this.zones[zone];
    s.vx = clamp(s.vx + dvx, -24, 24);
    s.vy = clamp(s.vy + dvy, -24, 24);
    s.vz = clamp(s.vz + dvz, -24, 24);
  }

  public getLastOutput(): SoftTissueBounceOutput {
    return this.lastOutput;
  }

  public step(sample: SoftTissueBoneMotionSample): SoftTissueBounceOutput {
    const dt = clamp(sample.dtSec, 0.001, 0.05);
    const intensity = clamp(sample.bounceIntensity, 0, 3.0);
    const bustMult = clamp(sample.bustFullness ?? 1.0, 0.5, 1.8);
    const hipsMult = clamp(sample.hipsFullness ?? 1.0, 0.5, 1.8);
    const lowerHipsMult = clamp(sample.lowerHipsFullness ?? 1.0, 0.5, 1.8);
    const legsMult = clamp(sample.legsFullness ?? 1.0, 0.5, 1.8);
    const armsMult = clamp(sample.armsFullness ?? 1.0, 0.5, 1.8);

    const chestYaw = extractQuatYaw(
      sample.chestQuat[0],
      sample.chestQuat[1],
      sample.chestQuat[2],
      sample.chestQuat[3]
    );
    const hipsYaw = extractQuatYaw(
      sample.hipsQuat[0],
      sample.hipsQuat[1],
      sample.hipsQuat[2],
      sample.hipsQuat[3]
    );

    let chestAccLocal: readonly [number, number, number] = [0, 0, 0];
    let hipsAccLocal: readonly [number, number, number] = [0, 0, 0];
    let chestYawRate = 0;
    let hipsYawRate = 0;

    if (this.hasHistory && dt > 1e-4) {
      const cDx = sample.chestPos[0] - this.prevChestPos[0];
      const cDy = sample.chestPos[1] - this.prevChestPos[1];
      const cDz = sample.chestPos[2] - this.prevChestPos[2];
      const hDx = sample.hipsPos[0] - this.prevHipsPos[0];
      const hDy = sample.hipsPos[1] - this.prevHipsPos[1];
      const hDz = sample.hipsPos[2] - this.prevHipsPos[2];

      const cJump = Math.hypot(cDx, cDy, cDz);
      const hJump = Math.hypot(hDx, hDy, hDz);

      if (cJump < 0.12) {
        const cvx = cDx / dt;
        const cvy = cDy / dt;
        const cvz = cDz / dt;
        const cax = clamp((cvx - this.prevChestVel[0]) / dt, -26, 26);
        const cay = clamp((cvy - this.prevChestVel[1]) / dt, -28, 28);
        const caz = clamp((cvz - this.prevChestVel[2]) / dt, -26, 26);
        this.prevChestVel[0] = this.prevChestVel[0] * 0.25 + cvx * 0.75;
        this.prevChestVel[1] = this.prevChestVel[1] * 0.25 + cvy * 0.75;
        this.prevChestVel[2] = this.prevChestVel[2] * 0.25 + cvz * 0.75;

        const loc = rotateByInverseQuat(
          -cax,
          -cay,
          -caz,
          sample.chestQuat[0],
          sample.chestQuat[1],
          sample.chestQuat[2],
          sample.chestQuat[3]
        );
        chestAccLocal = loc;
      } else {
        this.prevChestVel = [0, 0, 0];
      }

      if (hJump < 0.12) {
        const hvx = hDx / dt;
        const hvy = hDy / dt;
        const hvz = hDz / dt;
        const hax = clamp((hvx - this.prevHipsVel[0]) / dt, -26, 26);
        const hay = clamp((hvy - this.prevHipsVel[1]) / dt, -28, 28);
        const haz = clamp((hvz - this.prevHipsVel[2]) / dt, -26, 26);
        this.prevHipsVel[0] = this.prevHipsVel[0] * 0.25 + hvx * 0.75;
        this.prevHipsVel[1] = this.prevHipsVel[1] * 0.25 + hvy * 0.75;
        this.prevHipsVel[2] = this.prevHipsVel[2] * 0.25 + hvz * 0.75;

        const loc = rotateByInverseQuat(
          -hax,
          -hay,
          -haz,
          sample.hipsQuat[0],
          sample.hipsQuat[1],
          sample.hipsQuat[2],
          sample.hipsQuat[3]
        );
        hipsAccLocal = loc;
      } else {
        this.prevHipsVel = [0, 0, 0];
      }

      let dChestYaw = chestYaw - this.prevChestYaw;
      while (dChestYaw > Math.PI) dChestYaw -= Math.PI * 2;
      while (dChestYaw < -Math.PI) dChestYaw += Math.PI * 2;
      if (Math.abs(dChestYaw) < 0.5) {
        chestYawRate = clamp(dChestYaw / dt, -8, 8);
      }

      let dHipsYaw = hipsYaw - this.prevHipsYaw;
      while (dHipsYaw > Math.PI) dHipsYaw -= Math.PI * 2;
      while (dHipsYaw < -Math.PI) dHipsYaw += Math.PI * 2;
      if (Math.abs(dHipsYaw) < 0.5) {
        hipsYawRate = clamp(dHipsYaw / dt, -8, 8);
      }
    }

    this.prevChestPos[0] = sample.chestPos[0];
    this.prevChestPos[1] = sample.chestPos[1];
    this.prevChestPos[2] = sample.chestPos[2];
    this.prevChestYaw = chestYaw;

    this.prevHipsPos[0] = sample.hipsPos[0];
    this.prevHipsPos[1] = sample.hipsPos[1];
    this.prevHipsPos[2] = sample.hipsPos[2];
    this.prevHipsYaw = hipsYaw;
    this.hasHistory = true;

    const strideImpulse = clamp(sample.stridePhaseImpulse ?? 0, -18, 18);

    const substeps = 4;
    const subDt = dt / substeps;

    const integrateZone = (
      id: SoftTissueZoneId,
      accX: number,
      accY: number,
      accZ: number,
      yawRate: number,
      fullnessMult: number
    ) => {
      const cfg = DEFAULT_SOFT_TISSUE_ZONE_CONFIGS[id];
      const s = this.zones[id];
      const comp = this.garmentCompression[id];
      const effGain = intensity * fullnessMult;
      const omega = cfg.omega / Math.sqrt(Math.max(0.7, Math.min(1.5, fullnessMult)));
      const k = omega * omega;
      // Garment contact confinement adds physical damping ratio on top of intrinsic tissue damping
      const baseZeta = cfg.zeta * (intensity > 1.4 ? Math.max(0.55, 1 - (intensity - 1.4) * 0.22) : 1.0);
      const zeta = clamp(baseZeta + comp.extraZeta, 0.12, 1.25);
      const c = 2 * zeta * omega;

      const swirlX = -yawRate * cfg.yawSwirlGain * 36 * effGain;
      const swirlZ = Math.abs(yawRate) * yawRate * cfg.yawSwirlGain * 14 * effGain;
      const driveX = accX * cfg.accelGainX * 46 * effGain + swirlX;
      const driveY = accY * cfg.accelGainY * 46 * effGain;
      const driveZ = accZ * cfg.accelGainZ * 46 * effGain + swirlZ;

      const maxE = cfg.maxExcursion * Math.max(0.45, Math.min(2.6, intensity));

      for (let step = 0; step < substeps; step++) {
        if (intensity <= 0.001) {
          s.x *= 0.85;
          s.y *= 0.85;
          s.z = s.z * 0.85 + comp.targetZ * 0.15;
          s.vx *= 0.7;
          s.vy *= 0.7;
          s.vz *= 0.7;
          continue;
        }
        // Nonlinear Neo-Hookean Kelvin-Voigt spring-damper: soft jello wobble at small amplitude,
        // progressive collagen stiffening at large excursion!
        const dz = s.z - comp.targetZ;
        const betaNH = k * 0.24;
        const fx = -k * s.x - betaNH * s.x * s.x * s.x - c * s.vx + driveX;
        const fy = -k * s.y - betaNH * s.y * s.y * s.y - c * s.vy + driveY;
        const fz = -k * dz - betaNH * dz * dz * dz - c * s.vz + driveZ;

        s.vx += fx * subDt;
        s.vy += fy * subDt;
        s.vz += fz * subDt;

        s.x += s.vx * subDt;
        s.y += s.vy * subDt;
        s.z += s.vz * subDt;

        if (s.x > maxE) {
          s.x = maxE;
          if (s.vx > 0) s.vx *= -0.25;
        } else if (s.x < -maxE) {
          s.x = -maxE;
          if (s.vx < 0) s.vx *= -0.25;
        }
        if (s.y > maxE) {
          s.y = maxE;
          if (s.vy > 0) s.vy *= -0.25;
        } else if (s.y < -maxE) {
          s.y = -maxE;
          if (s.vy < 0) s.vy *= -0.25;
        }
        if (s.z > maxE) {
          s.z = maxE;
          if (s.vz > 0) s.vz *= -0.25;
        } else if (s.z < -maxE) {
          s.z = -maxE;
          if (s.vz < 0) s.vz *= -0.25;
        }
      }

      if (
        Math.abs(s.x) < 1e-4 &&
        Math.abs(s.y) < 1e-4 &&
        Math.abs(s.z - comp.targetZ) < 1e-4 &&
        Math.abs(s.vx) < 1e-3 &&
        Math.abs(s.vy) < 1e-3 &&
        Math.abs(s.vz) < 1e-3
      ) {
        s.x = 0;
        s.y = 0;
        s.z = comp.targetZ;
        s.vx = 0;
        s.vy = 0;
        s.vz = 0;
      }
    };

    integrateZone(
      'bust',
      chestAccLocal[0],
      chestAccLocal[1] + strideImpulse * 0.55,
      chestAccLocal[2] + Math.abs(strideImpulse) * 0.22,
      chestYawRate,
      bustMult
    );
    integrateZone(
      'hips',
      hipsAccLocal[0] + strideImpulse * 0.25,
      hipsAccLocal[1] + strideImpulse * 0.42,
      hipsAccLocal[2],
      hipsYawRate,
      hipsMult
    );
    integrateZone(
      'lowerHips',
      hipsAccLocal[0] * 1.15 + strideImpulse * 0.30,
      hipsAccLocal[1] * 1.2 + strideImpulse * 0.72,
      hipsAccLocal[2] * 1.25 - Math.abs(strideImpulse) * 0.28,
      hipsYawRate * 1.15,
      lowerHipsMult
    );
    // Legs (thighs & calves): subtler impulse driven by pelvis motion + heel strike
    integrateZone(
      'legs',
      hipsAccLocal[0] * 0.62 + strideImpulse * 0.16,
      hipsAccLocal[1] * 0.65 + strideImpulse * 0.42,
      hipsAccLocal[2] * 0.60,
      hipsYawRate * 0.55,
      legsMult
    );
    // Arms (upper arms / triceps / biceps): gentlest impulse driven by upper-torso motion
    integrateZone(
      'arms',
      chestAccLocal[0] * 0.55,
      chestAccLocal[1] * 0.58 + strideImpulse * 0.24,
      chestAccLocal[2] * 0.52,
      chestYawRate * 0.55,
      armsMult
    );

    const b = this.zones.bust;
    const h = this.zones.hips;
    const l = this.zones.lowerHips;
    const lg = this.zones.legs;
    const ar = this.zones.arms;

    this.lastOutput = {
      bust: [b.x, b.y, b.z],
      hips: [h.x, h.y, h.z],
      lowerHips: [l.x, l.y, l.z],
      legs: [lg.x, lg.y, lg.z],
      arms: [ar.x, ar.y, ar.z],
      bustMagnitudeMm: Math.hypot(b.x, b.y, b.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.bust.mmPerUnit,
      hipsMagnitudeMm: Math.hypot(h.x, h.y, h.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.hips.mmPerUnit,
      lowerHipsMagnitudeMm:
        Math.hypot(l.x, l.y, l.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.lowerHips.mmPerUnit,
      legsMagnitudeMm: Math.hypot(lg.x, lg.y, lg.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.legs.mmPerUnit,
      armsMagnitudeMm: Math.hypot(ar.x, ar.y, ar.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.arms.mmPerUnit
    };
    return this.lastOutput;
  }
}

/**
 * Evaluates smooth C2 anatomical vertex weights in [0..1] for Bust, Hips, Lower Hips,
 * Legs (thighs & posterior calves), and Arms (upper arms / biceps / triceps).
 */
export function evaluateAnatomicalSoftTissueWeights(
  vx: number,
  vy: number,
  vz: number,
  lm: SoftTissueMorphLandmarks
): {
  readonly bust: number;
  readonly hips: number;
  readonly lowerHips: number;
  readonly legs: number;
  readonly arms: number;
} {
  const rx = vx - lm.centerX;
  const rz = (vz - lm.centerZ) * lm.frontSign; // +rz = anterior (front), -rz = posterior (back)
  const absX = Math.abs(rx);
  const heightSpan = Math.max(1.0, lm.maxY - lm.minY);
  const s = heightSpan / 1.66;
  const shoulderHalfX = lm.shoulderHalfSpanX ?? 0.165 * s;
  const shoulderY = lm.shoulderY ?? lm.collarY - 0.04 * s;
  const elbowY = lm.elbowY ?? lm.waistY + 0.01 * s;
  const ankleY = lm.ankleY ?? lm.minY + 0.085 * s;

  // 1. Bust lobes
  let bustW = 0;
  if (rz > 0.015 * s && absX < shoulderHalfX * 1.08) {
    const dxL = (absX - 0.082 * s) / (0.068 * s);
    const dyB = (vy - lm.bustY) / (0.072 * s);
    const frontRamp = clamp((rz - 0.015 * s) / (0.075 * s), 0, 1);
    const r2 = dxL * dxL + dyB * dyB;
    if (r2 < 2.2) {
      bustW = Math.exp(-r2 * 1.45) * frontRamp * frontRamp;
    }
  }

  // 2. Hips (iliac crest / high-to-mid lateral hip curves)
  let hipsW = 0;
  const hipsCenterY = lm.hipsY + 0.015 * s;
  const hipsHalfH = Math.max(0.065 * s, (lm.waistY - lm.hipJointY) * 0.62);
  const dyH = (vy - hipsCenterY) / hipsHalfH;
  if (Math.abs(dyH) < 1.35 && absX < shoulderHalfX * 1.45) {
    const vertEnv = Math.exp(-dyH * dyH * 1.75);
    const latBoost = clamp((absX - 0.045 * s) / (0.105 * s), 0.18, 1.0);
    const radPelvis = Math.hypot(rx, rz);
    const shellRamp = clamp((radPelvis - 0.055 * s) / (0.075 * s), 0, 1);
    hipsW = vertEnv * latBoost * shellRamp;
  }

  // 3. Lower Hips / Glutes / Trochanteric Upper-Outer Thighs
  let lowerHipsW = 0;
  const lowHipCenterY = lm.hipJointY - 0.038 * s;
  const lowHipHalfH = Math.max(0.085 * s, (lm.hipsY - lm.kneeY) * 0.28);
  const dyL = (vy - lowHipCenterY) / lowHipHalfH;
  if (Math.abs(dyL) < 1.4 && absX < shoulderHalfX * 1.55) {
    const vertEnv = Math.exp(-dyL * dyL * 1.55);
    const backWeight = clamp((-rz + 0.015 * s) / (0.10 * s), 0, 1);
    const lateralSaddle = clamp((absX - 0.06 * s) / (0.095 * s), 0, 1);
    const outerFocus = Math.max(backWeight * 1.0, lateralSaddle * 0.88);
    const innerGuard = absX < 0.025 * s && rz > -0.02 * s ? 0.12 : 1.0;
    lowerHipsW = vertEnv * outerFocus * innerGuard;
  }

  // 4. Legs (Upper-to-Mid Thighs + Fleshy Posterior Calves, keeping knees & ankles firm!)
  let legsW = 0;
  if (vy < lm.hipJointY - 0.04 * s && vy > ankleY + 0.06 * s && absX < shoulderHalfX * 1.45) {
    const thighMidY = lm.kneeY + (lm.hipJointY - lm.kneeY) * 0.56;
    const thighHalfH = Math.max(0.09 * s, (lm.hipJointY - lm.kneeY) * 0.34);
    const dyThigh = (vy - thighMidY) / thighHalfH;
    const thighEnv = Math.abs(dyThigh) < 1.35 ? Math.exp(-dyThigh * dyThigh * 1.65) : 0;

    const calfMidY = ankleY + (lm.kneeY - ankleY) * 0.64;
    const calfHalfH = Math.max(0.065 * s, (lm.kneeY - ankleY) * 0.26);
    const dyCalf = (vy - calfMidY) / calfHalfH;
    // Calves jiggle primarily on the fleshy posterior gastrocnemius (-rz)
    const calfBack = clamp((-rz + 0.01 * s) / (0.065 * s), 0.15, 1.0);
    const calfEnv = Math.abs(dyCalf) < 1.3 ? Math.exp(-dyCalf * dyCalf * 1.85) * 0.68 * calfBack : 0;

    // Suppress right across the bony knee joint and inner-thigh midline seam
    const kneeDist = Math.abs(vy - lm.kneeY) / (0.045 * s);
    const kneeGuard = clamp((kneeDist - 0.45) / 0.85, 0.08, 1.0);
    const legColGuard = clamp((absX - 0.018 * s) / (0.045 * s), 0.15, 1.0);
    legsW = Math.max(thighEnv, calfEnv) * kneeGuard * legColGuard;
  }

  // 5. Arms (Upper-Arm Bicep/Tricep Belly, cleanly isolated laterally outside the torso!)
  let armsW = 0;
  const armInnerX = shoulderHalfX * 0.92;
  if (absX > armInnerX && vy <= shoulderY + 0.04 * s && vy >= elbowY - 0.14 * s) {
    const armMidY = (shoulderY + elbowY) * 0.52;
    const armHalfH = Math.max(0.08 * s, Math.abs(shoulderY - elbowY) * 0.55);
    const dyArm = (vy - armMidY) / armHalfH;
    const armLatEnv = clamp((absX - armInnerX) / (0.055 * s), 0, 1);
    const wristTaper = clamp(1 - (absX - (armInnerX + 0.26 * s)) / (0.14 * s), 0.25, 1.0);
    const vertEnv = Math.abs(dyArm) < 1.45 ? Math.exp(-dyArm * dyArm * 1.45) : 0;
    // Slightly stronger on underside/posterior triceps than upper deltoid bone
    const tricepBias = rz < 0 ? 1.0 : 0.78;
    armsW = vertEnv * armLatEnv * wristTaper * tricepBias;
  }

  return {
    bust: bustW > 0.015 ? bustW : 0,
    hips: hipsW > 0.015 ? hipsW : 0,
    lowerHips: lowerHipsW > 0.015 ? lowerHipsW : 0,
    legs: legsW > 0.015 ? legsW : 0,
    arms: armsW > 0.015 ? armsW : 0
  };
}

/**
 * Computes exact smooth high-poly vertex-normal deltas (`deformedSmoothNormal - baseNormal`)
 * from a mesh's triangle index buffer so GPU morph deformations stay silky smooth and never
 * look flat-faceted or low-poly when skin bounces!
 */
function computeSmoothMorphNormalDelta(
  basePos: THREE.BufferAttribute,
  baseNorm: THREE.BufferAttribute,
  indexAttr: THREE.BufferAttribute | null,
  morphPosArr: Float32Array,
  isRelative: boolean
): Float32Array {
  const vCount = basePos.count;
  const out = new Float32Array(vCount * 3);
  if (!indexAttr || indexAttr.count < 3) {
    return out;
  }
  const acc = new Float32Array(vCount * 3);
  const idx = indexAttr.array;
  const triLen = indexAttr.count;

  for (let ti = 0; ti < triLen; ti += 3) {
    const a = idx[ti];
    const b = idx[ti + 1];
    const c = idx[ti + 2];
    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;

    const ax = isRelative ? basePos.getX(a) + morphPosArr[a3] : morphPosArr[a3];
    const ay = isRelative ? basePos.getY(a) + morphPosArr[a3 + 1] : morphPosArr[a3 + 1];
    const az = isRelative ? basePos.getZ(a) + morphPosArr[a3 + 2] : morphPosArr[a3 + 2];

    const bx = isRelative ? basePos.getX(b) + morphPosArr[b3] : morphPosArr[b3];
    const by = isRelative ? basePos.getY(b) + morphPosArr[b3 + 1] : morphPosArr[b3 + 1];
    const bz = isRelative ? basePos.getZ(b) + morphPosArr[b3 + 2] : morphPosArr[b3 + 2];

    const cx = isRelative ? basePos.getX(c) + morphPosArr[c3] : morphPosArr[c3];
    const cy = isRelative ? basePos.getY(c) + morphPosArr[c3 + 1] : morphPosArr[c3 + 1];
    const cz = isRelative ? basePos.getZ(c) + morphPosArr[c3 + 2] : morphPosArr[c3 + 2];

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    acc[a3] += nx;
    acc[a3 + 1] += ny;
    acc[a3 + 2] += nz;
    acc[b3] += nx;
    acc[b3 + 1] += ny;
    acc[b3 + 2] += nz;
    acc[c3] += nx;
    acc[c3 + 1] += ny;
    acc[c3 + 2] += nz;
  }

  for (let i = 0; i < vCount; i++) {
    const i3 = i * 3;
    const nx = acc[i3];
    const ny = acc[i3 + 1];
    const nz = acc[i3 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      const dnx = nx * inv;
      const dny = ny * inv;
      const dnz = nz * inv;
      if (isRelative) {
        out[i3] = dnx - baseNorm.getX(i);
        out[i3 + 1] = dny - baseNorm.getY(i);
        out[i3 + 2] = dnz - baseNorm.getZ(i);
      } else {
        out[i3] = dnx;
        out[i3 + 1] = dny;
        out[i3 + 2] = dnz;
      }
    }
  }

  return out;
}

/**
 * Installs procedural high-poly GPU morph targets (`dyn_hips_*`, `dyn_lower_hips_*`,
 * `dyn_legs_*`, `dyn_arms_*`, and fallback `dyn_breast_*`) directly onto a body `THREE.SkinnedMesh`
 * with smooth analytical vertex-normal deltas so BOTH visual shading and `AvatarSurfaceBVH`
 * evaluate the exact same silky high-poly bouncing surface geometry.
 */
export function installProceduralSoftTissueMorphTargets(
  mesh: THREE.SkinnedMesh,
  landmarks: SoftTissueMorphLandmarks
): { readonly addedTargets: readonly string[]; readonly hasNativeBreastDyn: boolean } {
  const geo = mesh.geometry;
  const posAttr = geo?.attributes?.position as THREE.BufferAttribute | undefined;
  if (!posAttr) return { addedTargets: [], hasNativeBreastDyn: false };

  const dict: Record<string, number> = mesh.morphTargetDictionary
    ? { ...mesh.morphTargetDictionary }
    : {};
  const hasNativeBreastDyn =
    dict['dyn_breast_up'] !== undefined &&
    dict['dyn_breast_down'] !== undefined &&
    dict['dyn_breast_left'] !== undefined &&
    dict['dyn_breast_right'] !== undefined;

  if (
    dict['dyn_hips_x'] !== undefined &&
    dict['dyn_lower_hips_y'] !== undefined &&
    dict['dyn_legs_y'] !== undefined &&
    dict['dyn_arms_y'] !== undefined
  ) {
    return { addedTargets: [], hasNativeBreastDyn };
  }

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const baseNormAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;

  const vCount = posAttr.count;
  const existingPosMorphs = (geo.morphAttributes.position as THREE.BufferAttribute[] | undefined) ?? [];
  const existingNormMorphs = geo.morphAttributes.normal as THREE.BufferAttribute[] | undefined;
  const isRelative = existingPosMorphs.length > 0 ? Boolean(geo.morphTargetsRelative) : true;
  geo.morphTargetsRelative = isRelative;

  // Always enable smooth morph normal attributes whenever base normals & triangle indices exist
  // (backfilling zero normal deltas for any existing non-dynamic morphs if needed so lengths match 1:1!)
  const indexAttr = geo.index as THREE.BufferAttribute | null;
  const computeNormals = Boolean(baseNormAttr && indexAttr && indexAttr.count >= 3);
  const nextPosMorphs = [...existingPosMorphs];
  let nextNormMorphs: THREE.BufferAttribute[] | undefined = existingNormMorphs
    ? [...existingNormMorphs]
    : undefined;

  if (computeNormals && !nextNormMorphs) {
    nextNormMorphs = existingPosMorphs.map(pAttr => {
      const nAttr = new THREE.Float32BufferAttribute(new Float32Array(vCount * 3), 3);
      nAttr.name = pAttr.name;
      return nAttr;
    });
  }

  // Upgrade any native dyn_breast_* morph targets with crisp high-poly smooth normal deltas too
  if (computeNormals && baseNormAttr && nextNormMorphs && hasNativeBreastDyn) {
    for (const nativeName of [
      'dyn_breast_up',
      'dyn_breast_down',
      'dyn_breast_left',
      'dyn_breast_right',
      'dyn_breast_fwd',
      'dyn_breast_back'
    ]) {
      const idx = dict[nativeName];
      if (idx !== undefined && idx >= 0 && idx < nextPosMorphs.length && idx < nextNormMorphs.length) {
        const pArr = nextPosMorphs[idx].array as Float32Array;
        const smoothN = computeSmoothMorphNormalDelta(posAttr, baseNormAttr, indexAttr, pArr, isRelative);
        const updatedN = new THREE.Float32BufferAttribute(smoothN, 3);
        updatedN.name = nativeName;
        nextNormMorphs[idx] = updatedN;
      }
    }
  }

  const scaleM = Math.max(0.65, Math.min(1.4, (landmarks.maxY - landmarks.minY) / 1.66));
  const hipsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.hips.mmPerUnit / 1000) * scaleM;
  const lowerHipsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.lowerHips.mmPerUnit / 1000) * scaleM;
  const bustAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.bust.mmPerUnit / 1000) * scaleM;
  const legsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.legs.mmPerUnit / 1000) * scaleM;
  const armsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.arms.mmPerUnit / 1000) * scaleM;

  const targetDefs: Array<{ readonly name: string; readonly arr: Float32Array }> = [
    { name: 'dyn_hips_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_hips_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_hips_z', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_z', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_legs_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_legs_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_legs_z', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_arms_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_arms_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_arms_z', arr: new Float32Array(vCount * 3) }
  ];

  if (!hasNativeBreastDyn) {
    targetDefs.push(
      { name: 'dyn_breast_x', arr: new Float32Array(vCount * 3) },
      { name: 'dyn_breast_y', arr: new Float32Array(vCount * 3) },
      { name: 'dyn_breast_z', arr: new Float32Array(vCount * 3) }
    );
  }

  for (let i = 0; i < vCount; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const i3 = i * 3;

    if (!isRelative) {
      for (let t = 0; t < targetDefs.length; t++) {
        targetDefs[t].arr[i3] = vx;
        targetDefs[t].arr[i3 + 1] = vy;
        targetDefs[t].arr[i3 + 2] = vz;
      }
    }

    const w = evaluateAnatomicalSoftTissueWeights(vx, vy, vz, landmarks);
    const signX = vx >= landmarks.centerX ? 1 : -1;

    if (w.hips > 0) {
      targetDefs[0].arr[i3] += w.hips * hipsAmpM;
      targetDefs[1].arr[i3 + 1] += w.hips * hipsAmpM;
      targetDefs[1].arr[i3] += signX * w.hips * hipsAmpM * -0.18;
      targetDefs[2].arr[i3 + 2] += w.hips * hipsAmpM * landmarks.frontSign;
    }

    if (w.lowerHips > 0) {
      targetDefs[3].arr[i3] += w.lowerHips * lowerHipsAmpM;
      targetDefs[4].arr[i3 + 1] += w.lowerHips * lowerHipsAmpM;
      targetDefs[4].arr[i3] += signX * w.lowerHips * lowerHipsAmpM * -0.22;
      targetDefs[4].arr[i3 + 2] += -landmarks.frontSign * w.lowerHips * lowerHipsAmpM * -0.22;
      targetDefs[5].arr[i3 + 2] += w.lowerHips * lowerHipsAmpM * landmarks.frontSign;
    }

    // Legs (thighs + posterior calves): subtle volume-preserving soft-tissue sway
    if (w.legs > 0) {
      targetDefs[6].arr[i3] += w.legs * legsAmpM;
      targetDefs[7].arr[i3 + 1] += w.legs * legsAmpM;
      targetDefs[7].arr[i3] += signX * w.legs * legsAmpM * -0.14;
      targetDefs[8].arr[i3 + 2] += w.legs * legsAmpM * landmarks.frontSign;
    }

    // Arms (upper arms / biceps / triceps): gentlest soft-tissue oscillation
    if (w.arms > 0) {
      targetDefs[9].arr[i3] += w.arms * armsAmpM;
      targetDefs[10].arr[i3 + 1] += w.arms * armsAmpM;
      targetDefs[11].arr[i3 + 2] += w.arms * armsAmpM * landmarks.frontSign;
    }

    if (!hasNativeBreastDyn && w.bust > 0) {
      targetDefs[12].arr[i3] += w.bust * bustAmpM;
      targetDefs[13].arr[i3 + 1] += w.bust * bustAmpM;
      targetDefs[14].arr[i3 + 2] += w.bust * bustAmpM * landmarks.frontSign;
    }
  }

  const addedTargets: string[] = [];

  for (const def of targetDefs) {
    const idx = nextPosMorphs.length;
    const attr = new THREE.Float32BufferAttribute(def.arr, 3);
    attr.name = def.name;
    nextPosMorphs.push(attr);
    if (nextNormMorphs) {
      const normArr =
        computeNormals && baseNormAttr
          ? computeSmoothMorphNormalDelta(posAttr, baseNormAttr, indexAttr, def.arr, isRelative)
          : new Float32Array(vCount * 3);
      const normAttr = new THREE.Float32BufferAttribute(normArr, 3);
      normAttr.name = def.name;
      nextNormMorphs.push(normAttr);
    }
    dict[def.name] = idx;
    addedTargets.push(def.name);
  }

  geo.morphAttributes.position = nextPosMorphs;
  if (nextNormMorphs) {
    geo.morphAttributes.normal = nextNormMorphs;
  }

  const prevInfluences = mesh.morphTargetInfluences ? [...mesh.morphTargetInfluences] : [];
  mesh.morphTargetDictionary = dict;
  const nextInfluences = new Array<number>(nextPosMorphs.length).fill(0);
  for (let i = 0; i < prevInfluences.length && i < nextInfluences.length; i++) {
    nextInfluences[i] = prevInfluences[i];
  }
  mesh.morphTargetInfluences = nextInfluences;

  return { addedTargets, hasNativeBreastDyn };
}

/**
 * Applies a 5-zone `SoftTissueBounceOutput` onto a body mesh's `morphTargetInfluences`
 * (Bust, Hips, Lower Hips, Legs & Arms). Returns true if any influence changed meaningfully.
 */
export function applySoftTissueBounceToMesh(
  mesh: THREE.Mesh,
  bounce: SoftTissueBounceOutput
): boolean {
  const dict = mesh.morphTargetDictionary;
  const inf = mesh.morphTargetInfluences;
  if (!dict || !inf) return false;

  let changed = false;
  const setTarget = (name: string, val: number) => {
    const idx = dict[name];
    if (idx === undefined || idx < 0 || idx >= inf.length) return;
    if (Math.abs((inf[idx] ?? 0) - val) > 1e-4) {
      inf[idx] = val;
      changed = true;
    }
  };

  // 1. Bust
  const [bx, by, bz] = bounce.bust;
  if (dict['dyn_breast_up'] !== undefined) {
    setTarget('dyn_breast_up', Math.max(0, by));
    setTarget('dyn_breast_down', Math.max(0, -by));
    setTarget('dyn_breast_right', Math.max(0, bx));
    setTarget('dyn_breast_left', Math.max(0, -bx));
    setTarget('dyn_breast_fwd', Math.max(0, bz));
    setTarget('dyn_breast_back', Math.max(0, -bz));
  } else {
    setTarget('dyn_breast_x', bx);
    setTarget('dyn_breast_y', by);
    setTarget('dyn_breast_z', bz);
  }

  // 2. Hips
  const [hx, hy, hz] = bounce.hips;
  setTarget('dyn_hips_x', hx);
  setTarget('dyn_hips_y', hy);
  setTarget('dyn_hips_z', hz);

  // 3. Lower Hips & Glutes
  const [lx, ly, lz] = bounce.lowerHips;
  setTarget('dyn_lower_hips_x', lx);
  setTarget('dyn_lower_hips_y', ly);
  setTarget('dyn_lower_hips_z', lz);

  // 4. Legs (thighs & calves)
  const [lgx, lgy, lgz] = bounce.legs;
  setTarget('dyn_legs_x', lgx);
  setTarget('dyn_legs_y', lgy);
  setTarget('dyn_legs_z', lgz);

  // 5. Arms (upper arms / biceps / triceps)
  const [ax, ay, az] = bounce.arms;
  setTarget('dyn_arms_x', ax);
  setTarget('dyn_arms_y', ay);
  setTarget('dyn_arms_z', az);

  return changed;
}
