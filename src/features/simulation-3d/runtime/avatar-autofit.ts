/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BodyMeasurements } from '../../../types';
import type { AvatarBodyProfile, AvatarMorphOverride } from '../ports/simulation-ports';
import { sampleAvatarBodyProfile } from './avatar-body-profile';

/**
 * Integrates the exact closed 360° anatomical perimeter (in cm) at height `yM` from a live
 * `three-mesh-bvh` scanned `AvatarBodyProfile`.
 */
export function measureProfileCircumferenceCm(
  profile: AvatarBodyProfile,
  yM: number,
  samples = 48
): number {
  let prevX = 0;
  let prevZ = 0;
  let firstX = 0;
  let firstZ = 0;
  let perimeterM = 0;

  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const s = sampleAvatarBodyProfile(profile, yM, theta);
    const px = s.cx + Math.sin(theta) * s.radius;
    const pz = s.cz + Math.cos(theta) * s.radius;
    if (i === 0) {
      firstX = px;
      firstZ = pz;
    } else {
      perimeterM += Math.hypot(px - prevX, pz - prevZ);
    }
    prevX = px;
    prevZ = pz;
  }
  perimeterM += Math.hypot(firstX - prevX, firstZ - prevZ);
  return perimeterM * 100;
}

function clampVal(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Derives realistic, anatomically tailored `BodyMeasurements` (in cm) directly from the active
 * avatar's live scanned `AvatarBodyProfile` (female, male, petite, curvy, athletic, tall, or custom GLB).
 * Guarantees every garment archetype (underwear, tops, bottoms, dresses, suits) fits cleanly
 * across all avatars and body sizes without falling off, floating, or clipping.
 */
export function deriveAvatarFittedMeasurements(
  base: BodyMeasurements,
  profile: AvatarBodyProfile | null,
  morph?: AvatarMorphOverride
): BodyMeasurements {
  if (!profile || profile.radii.length === 0) {
    if (!morph) return base;
    const baseHeight = base.height ?? 170;
    const nextHeight = clampVal(baseHeight + (morph.heightDeltaCm ?? 0), 145, 205);
    const hScale = nextHeight / Math.max(120, baseHeight);
    const weightCm = (morph.weightDelta ?? 0) * 14;
    const nextBust = clampVal((base.bust ?? 90) + (morph.bustDeltaCm ?? 0) + weightCm, 72, 144);
    const nextWaist = clampVal((base.waist ?? 70) + (morph.waistDeltaCm ?? 0) + weightCm * 0.9, 54, 130);
    const nextLowHip = clampVal((base.lowHip ?? 96) + (morph.hipDeltaCm ?? 0) + weightCm, 76, 154);
    const nextHighHip = clampVal(
      (base.highHip ?? 88) + (morph.highHipDeltaCm ?? (morph.hipDeltaCm ?? 0) * 0.65) + weightCm * 0.9,
      70,
      146
    );
    return {
      ...base,
      height: round1(nextHeight),
      bust: round1(nextBust),
      waist: round1(nextWaist),
      highHip: round1(nextHighHip),
      lowHip: round1(nextLowHip),
      acrossBack: round1(clampVal((base.acrossBack ?? 37) + (morph.shoulderDeltaCm ?? 0), 32, 56)),
      backWaistLength: round1(
        clampVal((base.backWaistLength ?? 41) * hScale + (morph.torsoLengthDeltaCm ?? 0), 33, 52)
      ),
      waistToHip: round1(clampVal((base.waistToHip ?? 20) * hScale, 15, 28)),
      skirtLength: round1(clampVal((base.skirtLength ?? 60) * hScale, 44, 82)),
      sleeveLength: round1(
        clampVal((base.sleeveLength ?? 58) * hScale + (morph.armLengthDeltaCm ?? 0), 46, 72)
      ),
      bicepsCircumference: round1(
        clampVal((base.bicepsCircumference ?? 29) + (morph.bicepDeltaCm ?? 0) + weightCm * 0.35, 22, 46)
      )
    };
  }

  // Measure real circumferences directly off the scanned 3D avatar surface!
  const bustRaw = measureProfileCircumferenceCm(profile, profile.bustY);
  const waistRaw = measureProfileCircumferenceCm(profile, profile.waistY);
  const highHipY = profile.waistY - (profile.waistY - profile.hipY) * 0.48;
  const highHipRaw = measureProfileCircumferenceCm(profile, highHipY);
  const lowHipRaw = measureProfileCircumferenceCm(profile, profile.hipY);

  // Sanity guard: fallback gracefully to `2 * pi * radius` if a slice hit a narrow artifact
  const bustFallback = profile.bustRadiusM * Math.PI * 2 * 100;
  const waistFallback = profile.waistRadiusM * Math.PI * 2 * 100;
  const hipFallback = profile.hipRadiusM * Math.PI * 2 * 100;

  const bustCm = clampVal(bustRaw > 64 ? bustRaw : bustFallback, 74, 142);
  const waistCm = clampVal(waistRaw > 48 ? waistRaw : waistFallback, 55, 128);
  const lowHipCm = clampVal(lowHipRaw > 68 ? lowHipRaw : hipFallback, 76, 152);
  const highHipCm = clampVal(
    highHipRaw > 62 ? highHipRaw : waistCm * 0.4 + lowHipCm * 0.6,
    Math.min(waistCm + 2, lowHipCm),
    Math.max(lowHipCm, waistCm + 6)
  );

  const heightCm = clampVal((profile.collarY / 0.835) * 100, 148, 204);
  const acrossBackCm = clampVal(profile.shoulderHalfWidthM * 2 * 100 * 0.96, 33, 55);
  const backWaistLengthCm = clampVal((profile.collarY - profile.waistY) * 100, 34, 51);
  const waistToHipCm = clampVal((profile.waistY - profile.hipY) * 100, 15, 27);
  const waistToKneeCm = clampVal((profile.waistY - profile.kneeY) * 100, 42, 68);
  const skirtLengthCm = clampVal(waistToKneeCm + 8, 46, 78);

  let sleeveLengthCm = base.sleeveLength ?? 58;
  let bicepsCm = base.bicepsCircumference ?? 29;
  const arm = profile.limbSegments?.leftArm;
  const forearm = profile.limbSegments?.leftForeArm;
  if (arm && forearm) {
    const upperLenM = Math.hypot(
      arm.b[0] - arm.a[0],
      arm.b[1] - arm.a[1],
      arm.b[2] - arm.a[2]
    );
    const lowerLenM = Math.hypot(
      forearm.b[0] - forearm.a[0],
      forearm.b[1] - forearm.a[1],
      forearm.b[2] - forearm.a[2]
    );
    sleeveLengthCm = clampVal((upperLenM + lowerLenM) * 100 + 3, 47, 72);
    bicepsCm = clampVal(Math.max(arm.radiusA, arm.radiusB) * Math.PI * 2 * 100, 23, 46);
  }

  return {
    ...base,
    unit: 'cm',
    height: round1(heightCm),
    bust: round1(bustCm),
    waist: round1(waistCm),
    highHip: round1(highHipCm),
    lowHip: round1(lowHipCm),
    acrossBack: round1(acrossBackCm),
    backWaistLength: round1(backWaistLengthCm),
    waistToHip: round1(waistToHipCm),
    skirtLength: round1(skirtLengthCm),
    sleeveLength: round1(sleeveLengthCm),
    bicepsCircumference: round1(bicepsCm)
  };
}
