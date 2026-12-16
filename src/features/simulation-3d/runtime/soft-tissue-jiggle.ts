/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

/**
 * Pure-TypeScript Soft-Tissue Secondary Dynamics Engine (Bust, Hips & Lower Hips)
 * plus Procedural Anatomical Morph-Target Synthesizer.
 *
 * Uses three independent 3D damped harmonic oscillators driven by real skeletal
 * bone accelerations (chest `Spine2` for Bust, pelvis `Hips` for Hips & Lower Hips)
 * plus centrifugal yaw inertia and manual morph impulses.
 *
 * Crucially, the resulting displacements drive GPU morph targets (`dyn_breast_*`,
 * `dyn_hips_*`, `dyn_lower_hips_*`) that are evaluated identically by BOTH the
 * visual `THREE.SkinnedMesh` AND `AvatarSurfaceBVH`, guaranteeing 1:1 visual-to-collision
 * surface parity on every frame of motion.
 */

export type SoftTissueZoneId = 'bust' | 'hips' | 'lowerHips';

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
  /** Damping ratio zeta in (0..1) (lower = bouncier, 0.22..0.32 = realistic soft tissue) */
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
    omega: 18.2,
    zeta: 0.23,
    accelGainX: 0.14,
    accelGainY: 0.21,
    accelGainZ: 0.15,
    yawSwirlGain: 0.085,
    maxExcursion: 1.35,
    mmPerUnit: 20
  },
  hips: {
    omega: 15.8,
    zeta: 0.27,
    accelGainX: 0.16,
    accelGainY: 0.15,
    accelGainZ: 0.12,
    yawSwirlGain: 0.075,
    maxExcursion: 1.15,
    mmPerUnit: 22
  },
  lowerHips: {
    omega: 14.0,
    zeta: 0.24,
    accelGainX: 0.17,
    accelGainY: 0.20,
    accelGainZ: 0.18,
    yawSwirlGain: 0.09,
    maxExcursion: 1.25,
    mmPerUnit: 26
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
  /** Overall user bounce intensity multiplier (0..1.5, default 0.85) */
  readonly bounceIntensity: number;
  /** Fullness multipliers derived from active body morphs (0.5..1.6) */
  readonly bustFullness?: number;
  readonly hipsFullness?: number;
  readonly lowerHipsFullness?: number;
}

export interface SoftTissueBounceOutput {
  /** Local-frame morph weights [x, y, z] in [-maxExcursion..+maxExcursion] */
  readonly bust: readonly [number, number, number];
  readonly hips: readonly [number, number, number];
  readonly lowerHips: readonly [number, number, number];
  /** Live physical displacement magnitudes in millimeters */
  readonly bustMagnitudeMm: number;
  readonly hipsMagnitudeMm: number;
  readonly lowerHipsMagnitudeMm: number;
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
}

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
  // Inverse of unit quaternion (qx, qy, qz, qw) is (-qx, -qy, -qz, qw)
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
 * Pure deterministic 3-zone spring-damper physics solver for Bust, Hips, and Lower Hips.
 */
export class SoftTissueJiggleEngine {
  private readonly zones: Record<SoftTissueZoneId, SoftTissueOscillatorState> = {
    bust: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    hips: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    lowerHips: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }
  };

  private hasHistory = false;
  private prevChestPos: [number, number, number] = [0, 0, 0];
  private prevChestVel: [number, number, number] = [0, 0, 0];
  private prevChestYaw = 0;

  private prevHipsPos: [number, number, number] = [0, 0, 0];
  private prevHipsVel: [number, number, number] = [0, 0, 0];
  private prevHipsYaw = 0;

  private lastOutput: SoftTissueBounceOutput = {
    bust: [0, 0, 0],
    hips: [0, 0, 0],
    lowerHips: [0, 0, 0],
    bustMagnitudeMm: 0,
    hipsMagnitudeMm: 0,
    lowerHipsMagnitudeMm: 0
  };

  public reset(): void {
    this.hasHistory = false;
    for (const key of ['bust', 'hips', 'lowerHips'] as const) {
      const s = this.zones[key];
      s.x = 0;
      s.y = 0;
      s.z = 0;
      s.vx = 0;
      s.vy = 0;
      s.vz = 0;
    }
    this.prevChestVel = [0, 0, 0];
    this.prevHipsVel = [0, 0, 0];
    this.lastOutput = {
      bust: [0, 0, 0],
      hips: [0, 0, 0],
      lowerHips: [0, 0, 0],
      bustMagnitudeMm: 0,
      hipsMagnitudeMm: 0,
      lowerHipsMagnitudeMm: 0
    };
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
    s.vx = clamp(s.vx + dvx, -16, 16);
    s.vy = clamp(s.vy + dvy, -16, 16);
    s.vz = clamp(s.vz + dvz, -16, 16);
  }

  public getLastOutput(): SoftTissueBounceOutput {
    return this.lastOutput;
  }

  public step(sample: SoftTissueBoneMotionSample): SoftTissueBounceOutput {
    const dt = clamp(sample.dtSec, 0.001, 0.05);
    const intensity = clamp(sample.bounceIntensity, 0, 1.5);
    const bustMult = clamp(sample.bustFullness ?? 1.0, 0.5, 1.6);
    const hipsMult = clamp(sample.hipsFullness ?? 1.0, 0.5, 1.6);
    const lowerHipsMult = clamp(sample.lowerHipsFullness ?? 1.0, 0.5, 1.6);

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

      // Guard against animation loop teleport discontinuities (> 12cm single-frame jump)
      const cJump = Math.hypot(cDx, cDy, cDz);
      const hJump = Math.hypot(hDx, hDy, hDz);

      if (cJump < 0.12) {
        const cvx = cDx / dt;
        const cvy = cDy / dt;
        const cvz = cDz / dt;
        const cax = clamp((cvx - this.prevChestVel[0]) / dt, -26, 26);
        const cay = clamp((cvy - this.prevChestVel[1]) / dt, -28, 28);
        const caz = clamp((cvz - this.prevChestVel[2]) / dt, -26, 26);
        // Smooth velocity slightly to suppress discrete keyframe jitter
        this.prevChestVel[0] = this.prevChestVel[0] * 0.25 + cvx * 0.75;
        this.prevChestVel[1] = this.prevChestVel[1] * 0.25 + cvy * 0.75;
        this.prevChestVel[2] = this.prevChestVel[2] * 0.25 + cvz * 0.75;

        // Inertial force is opposite to bone acceleration (-a_bone), rotated into local torso space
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

    // 4 substeps for unconditionally stable spring-damper integration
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
      const effGain = intensity * fullnessMult;
      // Softer frequency slightly for fuller tissue (heavier mass -> lower omega)
      const omega = cfg.omega / Math.sqrt(Math.max(0.7, Math.min(1.45, fullnessMult)));
      const k = omega * omega;
      const c = 2 * cfg.zeta * omega;

      // True SI conversion from bone acceleration (m/s^2) to morph units/s^2 (1 morph unit ~= 20-26mm => ~46 units/m)
      const swirlX = -yawRate * cfg.yawSwirlGain * 36 * effGain;
      const swirlZ = Math.abs(yawRate) * yawRate * cfg.yawSwirlGain * 14 * effGain;
      const driveX = accX * cfg.accelGainX * 46 * effGain + swirlX;
      const driveY = accY * cfg.accelGainY * 46 * effGain;
      const driveZ = accZ * cfg.accelGainZ * 46 * effGain + swirlZ;

      const maxE = cfg.maxExcursion * Math.max(0.25, Math.min(1.45, intensity));

      for (let step = 0; step < substeps; step++) {
        if (intensity <= 0.001) {
          // Rapidly settle back to zero when user disables bounce
          s.x *= 0.85;
          s.y *= 0.85;
          s.z *= 0.85;
          s.vx *= 0.7;
          s.vy *= 0.7;
          s.vz *= 0.7;
          continue;
        }
        const fx = -k * s.x - c * s.vx + driveX;
        const fy = -k * s.y - c * s.vy + driveY;
        const fz = -k * s.z - c * s.vz + driveZ;

        s.vx += fx * subDt;
        s.vy += fy * subDt;
        s.vz += fz * subDt;

        s.x += s.vx * subDt;
        s.y += s.vy * subDt;
        s.z += s.vz * subDt;

        // Soft anatomical boundary spring clamp (prevents clipping/distortion)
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

      // Snap tiny micro-residuals cleanly to zero at rest
      if (
        Math.abs(s.x) < 1e-4 &&
        Math.abs(s.y) < 1e-4 &&
        Math.abs(s.z) < 1e-4 &&
        Math.abs(s.vx) < 1e-3 &&
        Math.abs(s.vy) < 1e-3 &&
        Math.abs(s.vz) < 1e-3
      ) {
        s.x = 0;
        s.y = 0;
        s.z = 0;
        s.vx = 0;
        s.vy = 0;
        s.vz = 0;
      }
    };

    // Couple heel-strike stride vertical bounce cleanly into bust, hips, and especially lower hips!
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

    const b = this.zones.bust;
    const h = this.zones.hips;
    const l = this.zones.lowerHips;

    this.lastOutput = {
      bust: [b.x, b.y, b.z],
      hips: [h.x, h.y, h.z],
      lowerHips: [l.x, l.y, l.z],
      bustMagnitudeMm: Math.hypot(b.x, b.y, b.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.bust.mmPerUnit,
      hipsMagnitudeMm: Math.hypot(h.x, h.y, h.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.hips.mmPerUnit,
      lowerHipsMagnitudeMm:
        Math.hypot(l.x, l.y, l.z) * DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.lowerHips.mmPerUnit
    };
    return this.lastOutput;
  }
}

/**
 * Evaluates smooth C2 anatomical vertex weights in [0..1] for Bust, Hips, and Lower Hips
 * given a vertex in mesh-local rest space and the body's anatomical landmarks.
 */
export function evaluateAnatomicalSoftTissueWeights(
  vx: number,
  vy: number,
  vz: number,
  lm: SoftTissueMorphLandmarks
): { readonly bust: number; readonly hips: number; readonly lowerHips: number } {
  const rx = vx - lm.centerX;
  const rz = (vz - lm.centerZ) * lm.frontSign; // +rz = anterior (front), -rz = posterior (back)
  const absX = Math.abs(rx);
  const heightSpan = Math.max(1.0, lm.maxY - lm.minY);
  const s = heightSpan / 1.66; // Normalize spatial radii to avatar height scale

  // 1. Bust lobes (fallback if mesh lacks native dyn_breast_* morphs):
  //    Dual anterior pectoral/bust lobes centered around ±0.082m laterally, y = bustY, anterior rz > 0.025m
  let bustW = 0;
  if (rz > 0.015 * s) {
    const dxL = (absX - 0.082 * s) / (0.068 * s);
    const dyB = (vy - lm.bustY) / (0.072 * s);
    const frontRamp = clamp((rz - 0.015 * s) / (0.075 * s), 0, 1);
    const r2 = dxL * dxL + dyB * dyB;
    if (r2 < 2.2) {
      bustW = Math.exp(-r2 * 1.45) * frontRamp * frontRamp;
    }
  }

  // 2. Hips (iliac crest / high-to-mid lateral hip curves):
  //    Spans y around hipsY (from hipJointY + 0.01m up toward waistY - 0.02m), peaking laterally on the hips
  //    and smoothly blending across the lower belly/pelvis without pinching the waist or mid-spine!
  let hipsW = 0;
  const hipsCenterY = lm.hipsY + 0.015 * s;
  const hipsHalfH = Math.max(0.065 * s, (lm.waistY - lm.hipJointY) * 0.62);
  const dyH = (vy - hipsCenterY) / hipsHalfH;
  if (Math.abs(dyH) < 1.35) {
    const vertEnv = Math.exp(-dyH * dyH * 1.75);
    // Stronger on outer hip curves (|x| > 0.055m) and smooth wrap around pelvis perimeter
    const latBoost = clamp((absX - 0.045 * s) / (0.105 * s), 0.18, 1.0);
    const radPelvis = Math.hypot(rx, rz);
    const shellRamp = clamp((radPelvis - 0.055 * s) / (0.075 * s), 0, 1);
    hipsW = vertEnv * latBoost * shellRamp;
  }

  // 3. Lower Hips / Glutes / Trochanteric Upper-Outer Thighs:
  //    Centered around hipJointY - 0.035m (lower pelvis, full gluteal prominence, and outer lower-hip saddle),
  //    peaking strongly on the posterior glutes (rz < 0) AND lateral lower-hip curve (|x| > 0.065m),
  //    tapering cleanly to zero before mid-thigh and above high hip!
  let lowerHipsW = 0;
  const lowHipCenterY = lm.hipJointY - 0.038 * s;
  const lowHipHalfH = Math.max(0.085 * s, (lm.hipsY - lm.kneeY) * 0.28);
  const dyL = (vy - lowHipCenterY) / lowHipHalfH;
  if (Math.abs(dyL) < 1.4) {
    const vertEnv = Math.exp(-dyL * dyL * 1.55);
    // Posterior glute lobe (-rz) + lateral lower-hip saddle (absX)
    const backWeight = clamp((-rz + 0.015 * s) / (0.10 * s), 0, 1);
    const lateralSaddle = clamp((absX - 0.06 * s) / (0.095 * s), 0, 1);
    // Keep inner-thigh crease (small |x|, anterior/neutral rz) calm so legs never self-intersect while walking
    const outerFocus = Math.max(backWeight * 1.0, lateralSaddle * 0.88);
    const innerGuard = absX < 0.025 * s && rz > -0.02 * s ? 0.12 : 1.0;
    lowerHipsW = vertEnv * outerFocus * innerGuard;
  }

  return {
    bust: bustW > 0.015 ? bustW : 0,
    hips: hipsW > 0.015 ? hipsW : 0,
    lowerHips: lowerHipsW > 0.015 ? lowerHipsW : 0
  };
}

/**
 * Installs procedural GPU morph targets (`dyn_hips_x/y/z`, `dyn_lower_hips_x/y/z`, and
 * fallback `dyn_breast_x/y/z` if the GLB lacks native `dyn_breast_up`) directly onto
 * a body `THREE.SkinnedMesh` so BOTH the GPU visual shader AND `AvatarSurfaceBVH`
 * evaluate the exact same bouncing surface geometry.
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

  if (dict['dyn_hips_x'] !== undefined && dict['dyn_lower_hips_y'] !== undefined) {
    return { addedTargets: [], hasNativeBreastDyn };
  }

  const vCount = posAttr.count;
  const existingPosMorphs = (geo.morphAttributes.position as THREE.BufferAttribute[] | undefined) ?? [];
  const existingNormMorphs = geo.morphAttributes.normal as THREE.BufferAttribute[] | undefined;
  const hasNormalMorphs = Boolean(existingNormMorphs && existingNormMorphs.length > 0);
  const isRelative = existingPosMorphs.length > 0 ? Boolean(geo.morphTargetsRelative) : true;
  geo.morphTargetsRelative = isRelative;

  const scaleM = Math.max(0.65, Math.min(1.4, (landmarks.maxY - landmarks.minY) / 1.66));
  const hipsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.hips.mmPerUnit / 1000) * scaleM;
  const lowerHipsAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.lowerHips.mmPerUnit / 1000) * scaleM;
  const bustAmpM = (DEFAULT_SOFT_TISSUE_ZONE_CONFIGS.bust.mmPerUnit / 1000) * scaleM;

  const targetDefs: Array<{ readonly name: string; readonly arr: Float32Array }> = [
    { name: 'dyn_hips_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_hips_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_hips_z', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_x', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_y', arr: new Float32Array(vCount * 3) },
    { name: 'dyn_lower_hips_z', arr: new Float32Array(vCount * 3) }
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

    // Hips (X sway + subtle outward radial breath, Y vertical bounce, Z front/back)
    if (w.hips > 0) {
      const signX = vx >= landmarks.centerX ? 1 : -1;
      targetDefs[0].arr[i3] += w.hips * hipsAmpM; // X lateral shift
      targetDefs[1].arr[i3 + 1] += w.hips * hipsAmpM; // Y vertical shift
      targetDefs[1].arr[i3] += signX * w.hips * hipsAmpM * -0.18; // Volume-preserving radial squash on drop
      targetDefs[2].arr[i3 + 2] += w.hips * hipsAmpM * landmarks.frontSign; // Z anterior/posterior
    }

    // Lower Hips & Glutes (fuller vertical + posterior + lateral lower-hip bounce)
    if (w.lowerHips > 0) {
      const signX = vx >= landmarks.centerX ? 1 : -1;
      targetDefs[3].arr[i3] += w.lowerHips * lowerHipsAmpM; // X lateral bounce
      targetDefs[4].arr[i3 + 1] += w.lowerHips * lowerHipsAmpM; // Y vertical glute/lower-hip bounce
      targetDefs[4].arr[i3] += signX * w.lowerHips * lowerHipsAmpM * -0.22; // Volume-preserving lateral flare on drop
      targetDefs[4].arr[i3 + 2] += -landmarks.frontSign * w.lowerHips * lowerHipsAmpM * -0.22; // Posterior flare on drop
      targetDefs[5].arr[i3 + 2] += w.lowerHips * lowerHipsAmpM * landmarks.frontSign; // Z posterior/anterior jiggle
    }

    if (!hasNativeBreastDyn && w.bust > 0) {
      targetDefs[6].arr[i3] += w.bust * bustAmpM;
      targetDefs[7].arr[i3 + 1] += w.bust * bustAmpM;
      targetDefs[8].arr[i3 + 2] += w.bust * bustAmpM * landmarks.frontSign;
    }
  }

  const nextPosMorphs = [...existingPosMorphs];
  const nextNormMorphs = hasNormalMorphs ? [...existingNormMorphs!] : undefined;
  const addedTargets: string[] = [];

  for (const def of targetDefs) {
    const idx = nextPosMorphs.length;
    const attr = new THREE.Float32BufferAttribute(def.arr, 3);
    attr.name = def.name;
    nextPosMorphs.push(attr);
    if (nextNormMorphs) {
      // Zero normal delta (matching relative GLTF normal morph targets)
      const normAttr = new THREE.Float32BufferAttribute(new Float32Array(vCount * 3), 3);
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
 * Applies a `SoftTissueBounceOutput` onto a body mesh's `morphTargetInfluences`
 * (using native `dyn_breast_*` when present and procedural `dyn_hips_*` / `dyn_lower_hips_*`).
 * Returns true if any morph target influence changed meaningfully.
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

  // 1. Bust (prefer native MakeHuman 6-axis sculpted targets if present)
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

  // 2. Hips (procedural 3-axis relative morphs)
  const [hx, hy, hz] = bounce.hips;
  setTarget('dyn_hips_x', hx);
  setTarget('dyn_hips_y', hy);
  setTarget('dyn_hips_z', hz);

  // 3. Lower Hips & Glutes (procedural 3-axis relative morphs)
  const [lx, ly, lz] = bounce.lowerHips;
  setTarget('dyn_lower_hips_x', lx);
  setTarget('dyn_lower_hips_y', ly);
  setTarget('dyn_lower_hips_z', lz);

  return changed;
}
