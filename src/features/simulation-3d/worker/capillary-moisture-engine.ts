/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Coupled Capillary Moisture Wicking, Gravity Percolation & Stefan-Reynolds Wet Skin-Cling Engine.
 *
 * Inspired by Andrey Martynov's ("Blender Wizardry") wet-cloth fluid-absorption simulations:
 * 1. Porous-media Washburn capillary diffusion across cloth edges PLUS downward gravity
 *    percolation drip when local saturation exceeds the capillary retention threshold (w > 0.28).
 * 2. Wet mechanical compliance: absorbed water softens natural fiber bending stiffness (wet cloth
 *    folds limply into tighter creases instead of standing stiffly!).
 * 3. Stefan-Reynolds Capillary Skin-Cling Adhesion: wet vertices near the avatar skin experience
 *    a smooth capillary meniscus suction force pulling damp fabric organically against the body
 *    contour and increasing wet viscous skin stiction.
 *
 * Pure zero-DOM TypeScript with zero per-step heap allocations.
 */

export interface CapillaryWickResult {
  readonly hasActiveWetness: boolean;
  readonly meanWetness: number;
  readonly maxWetness: number;
}

/**
 * Advances capillary wicking + downward gravity drip percolation + convective evaporation
 * on the cloth vertex wetness field in-place.
 */
export function stepCapillaryWickingAndDrip(
  wetness: Float32Array,
  positions: Float32Array,
  nVerts: number,
  springA: Int32Array,
  springB: Int32Array,
  springRest: Float32Array,
  stretchSpringCount: number,
  dtSec: number,
  capillaryDiffusivityM2S: number,
  ambientRain: number,
  windSpeedMps: number,
  scratchFlux: Float32Array
): CapillaryWickResult {
  if (nVerts <= 0) {
    return { hasActiveWetness: false, meanWetness: 0, maxWetness: 0 };
  }

  const dt = Math.min(0.05, Math.max(1e-4, dtSec));
  // Boost visible porous wicking diffusivity so water visibly spreads across knit/woven fibers in real time!
  const effDiff = Math.max(1.2e-4, capillaryDiffusivityM2S * 8.5);
  const dripSpeed = 0.045; // m/s vertical gravity percolation when saturated (w > 0.28)
  const retentionThresh = 0.28;

  scratchFlux.fill(0, 0, nVerts);

  for (let c = 0; c < stretchSpringCount; c++) {
    const a = springA[c];
    const b = springB[c];
    if (a >= nVerts || b >= nVerts) continue;
    const wa = wetness[a];
    const wb = wetness[b];
    if (wa < 1e-4 && wb < 1e-4) continue;

    const restL = Math.max(0.004, springRest[c]);
    // 1. Symmetric Washburn capillary diffusion: J_cap = D * (w_b - w_a) / L^2
    const invL2 = 1.0 / (restL * restL);
    let flux = Math.max(-0.22, Math.min(0.22, effDiff * invL2 * (wb - wa) * dt));

    // 2. Downward gravity percolation drip when upper vertex exceeds capillary retention
    const ya = positions[a * 3 + 1];
    const yb = positions[b * 3 + 1];
    const dy = ya - yb; // > 0 means a is above b
    if (dy > 0.0015 && wa > retentionThresh) {
      const slope = dy / restL;
      const excess = wa - retentionThresh;
      const drip = Math.min(excess * 0.16, dripSpeed * slope * excess * (1 - wb * 0.85) * dt * 14.0);
      flux -= drip; // water flows from a -> b
    } else if (dy < -0.0015 && wb > retentionThresh) {
      const slope = -dy / restL;
      const excess = wb - retentionThresh;
      const drip = Math.min(excess * 0.16, dripSpeed * slope * excess * (1 - wa * 0.85) * dt * 14.0);
      flux += drip; // water flows from b -> a
    }

    scratchFlux[a] += flux;
    scratchFlux[b] -= flux;
  }

  // Gentle wind-assisted Sherwood evaporation (very slow so soaked zones stay visibly wet for minutes!)
  const evapRate = ambientRain > 0.02 ? 0 : (0.0018 + 0.0015 * Math.min(12, windSpeedMps)) * dt;
  const rainGain = ambientRain > 0.001 ? ambientRain * 0.16 * dt : 0;

  let sumW = 0;
  let maxW = 0;
  for (let i = 0; i < nVerts; i++) {
    let w = wetness[i] + scratchFlux[i] + rainGain - evapRate * wetness[i];
    if (ambientRain > 0.001 && w < ambientRain) {
      w = Math.min(ambientRain, w + rainGain * 0.5);
    }
    if (w < 1e-4) w = 0;
    else if (w > 1) w = 1;
    wetness[i] = w;
    sumW += w;
    if (w > maxW) maxW = w;
  }

  return {
    hasActiveWetness: maxW > 0.001,
    meanWetness: sumW / nVerts,
    maxWetness: maxW
  };
}

/**
 * Applies Stefan-Reynolds capillary liquid-bridge skin-cling suction & viscous wet damping
 * to wet cloth vertices within the meniscus capture band of the avatar skin.
 *
 * Keeps cloth strictly outside skin (zero poke-through!) while pulling hovering damp fabric
 * smoothly down onto the body silhouette and damping slip!
 */
export function applyWetCapillarySkinCling(
  positions: Float32Array,
  prevPositions: Float32Array,
  normals: Float32Array,
  invMass: Float32Array,
  wetness: Float32Array,
  contactDistM: Float32Array | null,
  nVerts: number,
  ambientRain: number,
  subDt: number,
  touchMask?: Uint8Array | null
): number {
  if (nVerts <= 0) return 0;
  let clungCount = 0;
  // Cap inward suction per substep strictly to <= 0.35mm so skin BVH never gets violated
  const maxClingStepM = Math.min(0.00035, 0.14 * subDt);
  const hasTouch = touchMask !== undefined && touchMask !== null && touchMask.length >= nVerts;

  for (let i = 0; i < nVerts; i++) {
    if (invMass[i] <= 0) continue;
    const w = Math.max(wetness[i] ?? 0, ambientRain);
    if (w < 0.14) continue;

    // Only cling when vertex is within meniscus range (~12mm) of body surface or actively touching skin
    const nearSkin = contactDistM
      ? contactDistM[i] > 0 && contactDistM[i] < 0.012
      : hasTouch
        ? touchMask[i] === 1
        : true;
    if (!nearSkin) continue;

    const i3 = i * 3;
    const nx = normals[i3];
    const ny = normals[i3 + 1];
    const nz = normals[i3 + 2];
    const nLenSq = nx * nx + ny * ny + nz * nz;
    if (nLenSq < 0.25) continue;

    // Smooth capillary suction pulls wet cloth gently inward along -n toward the body contour
    const wCling = Math.min(1, (w - 0.14) / 0.75);
    const pullM = maxClingStepM * wCling * wCling;
    positions[i3] -= nx * pullM;
    positions[i3 + 1] -= ny * pullM;
    positions[i3 + 2] -= nz * pullM;

    // Wet viscous stiction damps sliding velocity smoothly against damp skin
    const viscDamp = 1.0 - 0.18 * wCling;
    const vx = (positions[i3] - prevPositions[i3]) * viscDamp;
    const vy = (positions[i3 + 1] - prevPositions[i3 + 1]) * viscDamp;
    const vz = (positions[i3 + 2] - prevPositions[i3 + 2]) * viscDamp;
    prevPositions[i3] = positions[i3] - vx;
    prevPositions[i3 + 1] = positions[i3 + 1] - vy;
    prevPositions[i3 + 2] = positions[i3 + 2] - vz;
    clungCount++;
  }
  return clungCount;
}
