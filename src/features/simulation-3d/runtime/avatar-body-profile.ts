/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure math utilities for querying `three-mesh-bvh`-scanned `AvatarBodyProfile` cross-sections
 * and transforming garment anatomical stay-anchors with exact 3D bone quaternions.
 *
 * Zero Three.js / DOM dependencies so this module runs identically in Web Workers and Node tests.
 */

import type {
  AvatarBodyProfile,
  AvatarBoneAnchorTransform
} from '../ports/simulation-ports';

const TWO_PI = Math.PI * 2;

export interface BodySliceSample {
  readonly radius: number;
  readonly cx: number;
  readonly cz: number;
}

/**
 * Bilinearly samples the avatar's exact `three-mesh-bvh`-scanned 3D surface contour
 * at any height `y` (meters) and azimuth `theta` (radians, 0 = +Z front, pi/2 = +X left).
 */
export function sampleAvatarBodyProfile(
  profile: AvatarBodyProfile,
  y: number,
  theta: number
): BodySliceSample {
  const S = profile.sliceCount;
  const A = profile.angleCount;
  if (S < 2 || A < 4) {
    return { radius: 0.12, cx: 0, cz: 0 };
  }

  const ySpan = Math.max(1e-4, profile.yMax - profile.yMin);
  const sFloat = Math.max(0, Math.min(S - 1, ((y - profile.yMin) / ySpan) * (S - 1)));
  const s0 = Math.min(S - 2, Math.floor(sFloat));
  const s1 = s0 + 1;
  const fs = sFloat - s0;

  let normTheta = theta % TWO_PI;
  if (normTheta < 0) normTheta += TWO_PI;
  const aFloat = (normTheta / TWO_PI) * A;
  const a0 = Math.floor(aFloat) % A;
  const a1 = (a0 + 1) % A;
  const fa = aFloat - Math.floor(aFloat);

  const row0 = s0 * A;
  const row1 = s1 * A;

  const r00 = profile.radii[row0 + a0];
  const r01 = profile.radii[row0 + a1];
  const r10 = profile.radii[row1 + a0];
  const r11 = profile.radii[row1 + a1];

  const r0 = r00 + (r01 - r00) * fa;
  const r1 = r10 + (r11 - r10) * fa;
  const radius = r0 + (r1 - r0) * fs;

  const cx = profile.centerX[s0] + (profile.centerX[s1] - profile.centerX[s0]) * fs;
  const cz = profile.centerZ[s0] + (profile.centerZ[s1] - profile.centerZ[s0]) * fs;

  return { radius, cx, cz };
}

/**
 * Zero-allocation variant of `sampleAvatarBodyProfile` returning only the interpolated
 * radial distance at `(y, theta)` for hot per-substep XPBD collision backstop loops.
 */
export function sampleAvatarBodyProfileRadius(
  profile: AvatarBodyProfile,
  y: number,
  theta: number
): number {
  const S = profile.sliceCount;
  const A = profile.angleCount;
  if (S < 2 || A < 4) return 0.12;

  const ySpan = profile.yMax - profile.yMin;
  const invSpan = ySpan > 1e-4 ? (S - 1) / ySpan : 0;
  let sFloat = (y - profile.yMin) * invSpan;
  if (sFloat < 0) sFloat = 0;
  else if (sFloat > S - 1) sFloat = S - 1;
  let s0 = sFloat | 0;
  if (s0 > S - 2) s0 = S - 2;
  const fs = sFloat - s0;

  let normTheta = theta % TWO_PI;
  if (normTheta < 0) normTheta += TWO_PI;
  const aFloat = (normTheta / TWO_PI) * A;
  const a0 = (aFloat | 0) % A;
  const a1 = a0 + 1 < A ? a0 + 1 : 0;
  const fa = aFloat - (aFloat | 0);

  const row0 = s0 * A;
  const row1 = row0 + A;
  const radii = profile.radii;

  const r00 = radii[row0 + a0];
  const r01 = radii[row0 + a1];
  const r10 = radii[row1 + a0];
  const r11 = radii[row1 + a1];

  const r0 = r00 + (r01 - r00) * fa;
  const r1 = r10 + (r11 - r10) * fa;
  return r0 + (r1 - r0) * fs;
}

/**
 * Evaluates a world-space point (x, y, z) on the scanned avatar's exact body contour
 * plus an optional outward radial ease offset `easeM` (meters).
 */
export function evaluateProfileSurfacePoint(
  profile: AvatarBodyProfile,
  y: number,
  theta: number,
  easeM: number
): { readonly x: number; readonly y: number; readonly z: number } {
  const sample = sampleAvatarBodyProfile(profile, y, theta);
  const r = Math.max(0.035, sample.radius + easeM);
  return {
    x: sample.cx + Math.sin(theta) * r,
    y,
    z: sample.cz + Math.cos(theta) * r
  };
}

/**
 * Transforms a rest-pose garment anchor point `(rx, ry, rz)` by a bone's exact 3D rigid-body
 * delta transform (`qDelta = qLive * conj(qRest)`, `pLive = livePos + qDelta * (pRest - restPos)`).
 * Preserves full 3D pitch, yaw, and roll so waistbands, bustlines, and collars remain locked
 * flush to the avatar's moving torso without drift or distortion.
 */
export function transformPointByBoneAnchor(
  rx: number,
  ry: number,
  rz: number,
  anchor: AvatarBoneAnchorTransform,
  out: [number, number, number]
): void {
  const [rqx, rqy, rqz, rqw] = anchor.restQuat;
  const [lqx, lqy, lqz, lqw] = anchor.liveQuat;

  // qDelta = qLive * conj(qRest)
  const irx = -rqx;
  const iry = -rqy;
  const irz = -rqz;
  const irw = rqw;

  const dqx = lqw * irx + lqx * irw + lqy * irz - lqz * iry;
  const dqy = lqw * iry - lqx * irz + lqy * irw + lqz * irx;
  const dqz = lqw * irz + lqx * iry - lqy * irx + lqz * irw;
  const dqw = lqw * irw - lqx * irx - lqy * iry - lqz * irz;

  const px = rx - anchor.restPos[0];
  const py = ry - anchor.restPos[1];
  const pz = rz - anchor.restPos[2];

  // v' = v + 2 * q.xyz x (q.xyz x v + q.w * v)
  const tx = 2 * (dqy * pz - dqz * py);
  const ty = 2 * (dqz * px - dqx * pz);
  const tz = 2 * (dqx * py - dqy * px);

  out[0] = anchor.livePos[0] + px + dqw * tx + (dqy * tz - dqz * ty);
  out[1] = anchor.livePos[1] + py + dqw * ty + (dqz * tx - dqx * tz);
  out[2] = anchor.livePos[2] + pz + dqw * tz + (dqx * ty - dqy * tx);
}

/**
 * Rotates a unit direction vector `(vx, vy, vz)` by a bone's exact 3D rigid-body delta quaternion.
 */
export function rotateDirectionByBoneAnchor(
  vx: number,
  vy: number,
  vz: number,
  anchor: AvatarBoneAnchorTransform,
  out: [number, number, number]
): void {
  const [rqx, rqy, rqz, rqw] = anchor.restQuat;
  const [lqx, lqy, lqz, lqw] = anchor.liveQuat;

  const irx = -rqx;
  const iry = -rqy;
  const irz = -rqz;
  const irw = rqw;

  const dqx = lqw * irx + lqx * irw + lqy * irz - lqz * iry;
  const dqy = lqw * iry - lqx * irz + lqy * irw + lqz * irx;
  const dqz = lqw * irz + lqx * iry - lqy * irx + lqz * irw;
  const dqw = lqw * irw - lqx * irx - lqy * iry - lqz * irz;

  const tx = 2 * (dqy * vz - dqz * vy);
  const ty = 2 * (dqz * vx - dqx * vz);
  const tz = 2 * (dqx * vy - dqy * vx);

  out[0] = vx + dqw * tx + (dqy * tz - dqz * ty);
  out[1] = vy + dqw * ty + (dqz * tx - dqx * tz);
  out[2] = vz + dqw * tz + (dqx * ty - dqy * tx);
}
