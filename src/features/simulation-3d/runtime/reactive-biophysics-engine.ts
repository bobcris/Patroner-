/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Reactive Soft-Body Tissue & Cutaneous Hemodynamics Engine
 *
 * Pure zero-DOM biophysical simulation kernel powering:
 * 1. Spatial Viscoelastic Boussinesq–Poisson Tissue Deformation Wells (up to 12 simultaneous):
 *    - Interactive direct skin pokes / drags (thighs, abdomen, hips, bust, arms) AND
 *    - Live garment elastic-band / tight-fit skin indentation ("skindentation") extracted from
 *      cloth solver normal contact pressures (`pressureMap`).
 *    - Each well integrates an underdamped Kelvin-Voigt viscoelastic oscillator (`depth`, `vel`)
 *      driving an incompressible volume-conserving Mexican-hat kernel (Poisson ratio nu ~ 0.48):
 *      inward normal depression at r < R paired with a subtle outward cushion bulge at R < r < 1.9R.
 * 2. Two-Stage Cutaneous Hemodynamic Micro-Circulation Model (up to 16 simultaneous stimuli):
 *    - Stage 1 (Capillary Compression Blanching): acute normal pressure (> 2.2 kPa) locally
 *      blanches dermal capillaries at the compressed core.
 *    - Stage 2 (Reactive Hyperemia / Vasodilatory Erythema): shear friction, acute poke release,
 *      and sustained elastic garment bands trigger nitric-oxide-mediated vasodilation, blooming
 *      a warm rosy hemoglobin flush that rises smoothly (tau_rise ~ 0.16s) and decays over
 *      physiological capillary recovery (tau_decay ~ 6.5s).
 *
 * Designed for zero-allocation GPU uniform streaming into `MeshPhysicalMaterial.onBeforeCompile`
 * (`uTissueCenters[12]`, `uTissueParams[12]`, `uFlushCenters[16]`, `uFlushParams[16]`).
 */

export const MAX_TISSUE_WELLS = 12;
export const MAX_HEMODYNAMIC_STIMULI = 16;

export interface TissueWellState {
  active: boolean;
  /** True for garment-band pressure wells refreshed every cloth frame; false for transient user pokes */
  isGarmentBand: boolean;
  x: number;
  y: number;
  z: number;
  /** Characteristic Gaussian/Boussinesq radius [m] */
  radiusM: number;
  /** Current signed inward indentation depth [m] (positive = pressed inward along -normal) */
  depthM: number;
  /** Current viscoelastic depth velocity [m/s] */
  velMps: number;
  /** Target equilibrium indentation depth [m] while contact/poke is actively held */
  targetDepthM: number;
  /** Outward Poisson volume-conserving cushion bulge ratio (0.18..0.42) */
  bulgeRatio: number;
  /** Remaining hold timer [s] before active poke transitions to free damped rebound */
  holdSec: number;
  /** Natural angular frequency [rad/s] modulated by anatomical tissue compliance */
  omega: number;
  /** Damping ratio zeta (0.22..0.45 for soft skin/fat/muscle) */
  zeta: number;
  /** Age [s] for LRU eviction */
  ageSec: number;
}

export interface HemodynamicStimulusState {
  active: boolean;
  isGarmentBand: boolean;
  x: number;
  y: number;
  z: number;
  radiusM: number;
  /** Instantaneous capillary compression blanching in [0..1] */
  blanching: number;
  /** Vasodilatory reactive hyperemia / rosy erythema intensity in [0..1] */
  erythema: number;
  /** Target erythema drive from active pressure/friction */
  targetErythema: number;
  /** Active pressure load normalized [0..1] (drives acute blanching while held) */
  activeLoad: number;
  /** Age [s] */
  ageSec: number;
}

export interface GarmentPressureWellInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radiusM: number;
  readonly pressureKpa: number;
  readonly indentM: number;
}

export interface ReactiveBiophysicsUniformPack {
  /** Packed XYZ + radiusM for GPU `vec4 uTissueCenters[12]` (length 48) */
  readonly tissueCenters: Float32Array;
  /** Packed depthM, bulgeRatio, activeWeight, unused for GPU `vec4 uTissueParams[12]` (length 48) */
  readonly tissueParams: Float32Array;
  /** Packed XYZ + radiusM for GPU `vec4 uFlushCenters[16]` (length 64) */
  readonly flushCenters: Float32Array;
  /** Packed erythema, blanching, creaseShade, unused for GPU `vec4 uFlushParams[16]` (length 64) */
  readonly flushParams: Float32Array;
  readonly activeTissueCount: number;
  readonly activeFlushCount: number;
  readonly peakIndentMm: number;
  readonly peakErythema: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Evaluates anatomical soft-tissue compliance [0.22..1.0] at avatar height fraction `yNorm`
 * (`(y - minY) / height`). Thighs, hips, glutes, abdomen, and bust are highly compliant soft
 * tissue; knees, shins, clavicles, wrists, and skull are firmer bony regions.
 */
export function evaluateAnatomicalCompliance(yNorm: number, absX = 0.08): number {
  const yn = clamp(yNorm, 0, 1);
  // Bony feet / ankles / shins
  if (yn < 0.24) return 0.24;
  // Bony knee cap band (~0.26..0.32)
  if (yn < 0.32) {
    const t = Math.abs(yn - 0.285) / 0.035;
    return 0.28 + 0.32 * clamp(t, 0, 1);
  }
  // Fleshy upper-mid thighs (~0.32..0.48) — very soft compliant tissue!
  if (yn < 0.48) return 0.94;
  // Hips, glutes, lower abdomen (~0.48..0.63) — peak compliance!
  if (yn < 0.63) return 1.0;
  // Waist / upper abdomen (~0.63..0.70)
  if (yn < 0.70) return 0.86;
  // Bust / chest & upper arms (~0.70..0.80)
  if (yn < 0.80) return absX > 0.16 ? 0.68 : 0.92;
  // Shoulders / clavicle / neck / head (> 0.80) — firm skeletal regions
  return 0.26;
}

/**
 * Evaluates the closed-form incompressible Boussinesq–Poisson normal displacement [m]
 * for a single viscoelastic tissue well at distance `distM` from the well center.
 *
 * Positive return = inward depression along `-normal`;
 * Negative return = outward volume-conserving Poisson cushion bulge along `+normal`!
 *
 * Kernel: K(u) = (1 - bulgeRatio * u^2) * exp(-u^2), where u = distM / radiusM.
 * In 2D polar coordinates, integral_0^inf u * (1 - u^2) * exp(-u^2) du = 0 (exact volume conservation!).
 */
export function evaluateBoussinesqKernelM(
  distM: number,
  radiusM: number,
  depthM: number,
  bulgeRatio = 0.34
): number {
  if (radiusM <= 1e-5 || Math.abs(depthM) <= 1e-7) return 0;
  const u = distM / radiusM;
  if (u > 2.65) return 0;
  const u2 = u * u;
  // Scaled Mexican-hat profile: inward core at u < 1/sqrt(c), outward cushion ring outside!
  const c = clamp(bulgeRatio * 2.35, 0.35, 1.0);
  return depthM * (1.0 - c * u2) * Math.exp(-u2 * 1.15);
}

/**
 * Extracts spatial high-pressure garment-to-skin contact wells (e.g. tight elastic waistbands,
 * bralette underbands, shorts hems, stocking cuffs) directly from live cloth solver positions
 * and `pressureMap` [kPa]. Pure, deterministic, allocation-light, O(N) single pass.
 */
export function extractGarmentSkinPressureWells(
  positions: Float32Array,
  pressureMap: Float32Array,
  minPressureKpa = 1.6,
  maxWells = 6
): readonly GarmentPressureWellInput[] {
  const nVerts = Math.min(Math.floor(positions.length / 3), pressureMap.length);
  if (nVerts === 0 || maxWells <= 0) return [];

  // Spatial quantization into anatomical 7cm horizontal/vertical buckets to isolate distinct
  // elastic bands & high-pressure zones without double-counting adjacent vertices.
  interface Bucket {
    sumX: number;
    sumY: number;
    sumZ: number;
    sumW: number;
    peakP: number;
    count: number;
  }
  const buckets = new Map<number, Bucket>();
  const invCell = 1 / 0.085;

  for (let i = 0; i < nVerts; i++) {
    const p = pressureMap[i];
    if (!Number.isFinite(p) || p < minPressureKpa) continue;
    const i3 = i * 3;
    const x = positions[i3];
    const y = positions[i3 + 1];
    const z = positions[i3 + 2];
    const gx = Math.round(x * invCell) + 64;
    const gy = Math.round(y * invCell) + 64;
    const gz = Math.round(z * invCell) + 64;
    const key = ((gy & 0xff) << 16) | ((gx & 0xff) << 8) | (gz & 0xff);
    let b = buckets.get(key);
    const w = p - minPressureKpa + 0.4;
    if (!b) {
      b = { sumX: x * w, sumY: y * w, sumZ: z * w, sumW: w, peakP: p, count: 1 };
      buckets.set(key, b);
    } else {
      b.sumX += x * w;
      b.sumY += y * w;
      b.sumZ += z * w;
      b.sumW += w;
      if (p > b.peakP) b.peakP = p;
      b.count++;
    }
  }

  if (buckets.size === 0) return [];

  const ranked = Array.from(buckets.values()).sort((a, b) => b.sumW - a.sumW);
  const selected: GarmentPressureWellInput[] = [];
  const minSepSq = 0.068 * 0.068;

  for (let i = 0; i < ranked.length && selected.length < maxWells; i++) {
    const b = ranked[i];
    if (b.sumW <= 1e-5) continue;
    const cx = b.sumX / b.sumW;
    const cy = b.sumY / b.sumW;
    const cz = b.sumZ / b.sumW;

    let tooClose = false;
    for (let j = 0; j < selected.length; j++) {
      const s = selected[j];
      const dx = cx - s.x;
      const dy = cy - s.y;
      const dz = cz - s.z;
      if (dx * dx + dy * dy + dz * dz < minSepSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Nonlinear physiological skin indentation saturation (hyperelastic collagen stiffening ~ 6.5mm max)
    const excessP = Math.max(0, b.peakP - minPressureKpa);
    const indentM = 0.0062 * (1 - Math.exp(-excessP * 0.24));
    const radiusM = clamp(0.036 + Math.min(b.count, 16) * 0.0014, 0.034, 0.062);
    selected.push({
      x: cx,
      y: cy,
      z: cz,
      radiusM,
      pressureKpa: b.peakP,
      indentM
    });
  }

  return selected;
}

/**
 * Real-time coupled spatial soft-body tissue & cutaneous hemodynamic state engine.
 */
export class ReactiveBiophysicsEngine {
  private readonly tissueWells: TissueWellState[] = [];
  private readonly flushStimuli: HemodynamicStimulusState[] = [];

  private readonly packedTissueCenters = new Float32Array(MAX_TISSUE_WELLS * 4);
  private readonly packedTissueParams = new Float32Array(MAX_TISSUE_WELLS * 4);
  private readonly packedFlushCenters = new Float32Array(MAX_HEMODYNAMIC_STIMULI * 4);
  private readonly packedFlushParams = new Float32Array(MAX_HEMODYNAMIC_STIMULI * 4);

  /** Global user-tunable softness / compliance multiplier [0..2.0, default 1.0] */
  public tissueSoftnessScale = 1.0;
  /** Global user-tunable reactive erythema / flush sensitivity [0..2.0, default 1.0] */
  public skinFlushScale = 1.0;
  /** Master enable flag */
  public enabled = true;

  private avatarMinY = 0;
  private avatarHeight = 1.68;

  constructor() {
    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      this.tissueWells.push({
        active: false,
        isGarmentBand: false,
        x: 0,
        y: 0,
        z: 0,
        radiusM: 0.045,
        depthM: 0,
        velMps: 0,
        targetDepthM: 0,
        bulgeRatio: 0.34,
        holdSec: 0,
        omega: 21,
        zeta: 0.27,
        ageSec: 0
      });
    }
    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      this.flushStimuli.push({
        active: false,
        isGarmentBand: false,
        x: 0,
        y: 0,
        z: 0,
        radiusM: 0.05,
        blanching: 0,
        erythema: 0,
        targetErythema: 0,
        activeLoad: 0,
        ageSec: 0
      });
    }
  }

  public setAvatarBounds(minY: number, height: number): void {
    this.avatarMinY = Number.isFinite(minY) ? minY : 0;
    this.avatarHeight = Number.isFinite(height) && height > 0.5 ? height : 1.68;
  }

  public reset(): void {
    for (const w of this.tissueWells) {
      w.active = false;
      w.depthM = 0;
      w.velMps = 0;
      w.targetDepthM = 0;
      w.holdSec = 0;
      w.ageSec = 0;
    }
    for (const f of this.flushStimuli) {
      f.active = false;
      f.blanching = 0;
      f.erythema = 0;
      f.targetErythema = 0;
      f.activeLoad = 0;
      f.ageSec = 0;
    }
    this.packedTissueCenters.fill(0);
    this.packedTissueParams.fill(0);
    this.packedFlushCenters.fill(0);
    this.packedFlushParams.fill(0);
  }

  /**
   * Injects an interactive skin poke / finger press / tactile drag impulse at a 3D world point
   * on the avatar skin. Updates an existing nearby poke well if dragging continuously, or spawns
   * a fresh viscoelastic well + hemodynamic flush trail mark!
   */
  public applySkinPoke(
    worldPoint: readonly [number, number, number],
    options?: {
      readonly pressureNorm?: number; // 0.2..1.5 (default 0.9)
      readonly radiusM?: number; // 0.028..0.085 (default 0.048)
      readonly isDragTrail?: boolean;
      readonly flushStrength?: number; // 0..1.5
    }
  ): void {
    if (!this.enabled) return;
    const x = worldPoint[0];
    const y = worldPoint[1];
    const z = worldPoint[2];
    const yNorm = (y - this.avatarMinY) / Math.max(0.5, this.avatarHeight);
    const compliance = evaluateAnatomicalCompliance(yNorm, Math.abs(x));
    const pressureNorm = clamp(options?.pressureNorm ?? 0.9, 0.15, 1.6);
    const radiusM = clamp(options?.radiusM ?? 0.048, 0.024, 0.095);
    const isDrag = Boolean(options?.isDragTrail);

    // Target indentation scales with pressure, anatomical compliance, and user softness
    const targetDepthM = clamp(
      0.0115 * pressureNorm * compliance * this.tissueSoftnessScale,
      0.001,
      0.018
    );

    // 1. Update nearest active interactive tissue well (within 3.8cm) or allocate one
    const interactiveSlots = 6; // Slots 0..5 for user pokes; slots 6..11 for garment bands
    let targetWell: TissueWellState | null = null;
    let bestDistSq = 0.042 * 0.042;
    for (let i = 0; i < interactiveSlots; i++) {
      const w = this.tissueWells[i];
      if (!w.active) continue;
      const dx = w.x - x;
      const dy = w.y - y;
      const dz = w.z - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        targetWell = w;
      }
    }
    if (!targetWell) {
      // Pick first inactive slot, or oldest slot among 0..5
      targetWell = this.tissueWells[0];
      for (let i = 0; i < interactiveSlots; i++) {
        const w = this.tissueWells[i];
        if (!w.active) {
          targetWell = w;
          break;
        }
        if (w.ageSec > targetWell.ageSec) {
          targetWell = w;
        }
      }
      targetWell.depthM = targetDepthM * 0.28;
      targetWell.velMps = targetDepthM * 12.0; // crisp initial inward poke velocity
    } else {
      targetWell.velMps += (targetDepthM - targetWell.depthM) * 9.5;
    }

    targetWell.active = true;
    targetWell.isGarmentBand = false;
    targetWell.x = isDrag ? targetWell.x * 0.35 + x * 0.65 : x;
    targetWell.y = isDrag ? targetWell.y * 0.35 + y * 0.65 : y;
    targetWell.z = isDrag ? targetWell.z * 0.35 + z * 0.65 : z;
    targetWell.radiusM = radiusM;
    targetWell.targetDepthM = targetDepthM;
    targetWell.bulgeRatio = clamp(0.32 + compliance * 0.10, 0.24, 0.42);
    targetWell.holdSec = isDrag ? 0.11 : 0.18;
    // Softer flesh (thigh/abdomen/bust) oscillates slightly lower frequency & bouncier than bony tissue
    targetWell.omega = 25.0 - compliance * 6.8;
    targetWell.zeta = 0.34 - compliance * 0.10;
    targetWell.ageSec = 0;

    // 2. Spawn or intensify hemodynamic erythema / blanching stimulus
    const flushSlots = 10; // Slots 0..9 for interactive poke trails; slots 10..15 for garment bands
    let targetFlush: HemodynamicStimulusState | null = null;
    let bestFlushD2 = 0.032 * 0.032;
    for (let i = 0; i < flushSlots; i++) {
      const f = this.flushStimuli[i];
      if (!f.active) continue;
      const dx = f.x - x;
      const dy = f.y - y;
      const dz = f.z - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestFlushD2) {
        bestFlushD2 = d2;
        targetFlush = f;
      }
    }
    if (!targetFlush) {
      targetFlush = this.flushStimuli[0];
      for (let i = 0; i < flushSlots; i++) {
        const f = this.flushStimuli[i];
        if (!f.active) {
          targetFlush = f;
          break;
        }
        if (f.ageSec > targetFlush.ageSec) {
          targetFlush = f;
        }
      }
      targetFlush.blanching = 0;
      targetFlush.erythema = 0.08;
    }
    const flushGain = clamp((options?.flushStrength ?? 1.0) * this.skinFlushScale, 0, 2.0);
    targetFlush.active = true;
    targetFlush.isGarmentBand = false;
    targetFlush.x = x;
    targetFlush.y = y;
    targetFlush.z = z;
    targetFlush.radiusM = radiusM * 1.18;
    targetFlush.activeLoad = clamp(pressureNorm * 0.9, 0, 1);
    targetFlush.targetErythema = clamp(
      Math.max(targetFlush.targetErythema, (0.58 + 0.34 * pressureNorm) * flushGain),
      0,
      1.0
    );
    targetFlush.ageSec = 0;
  }

  /**
   * Synchronizes continuous garment elastic-band pressure wells (extracted from `pressureMap`)
   * into the dedicated garment-band tissue & hemodynamic slots (slots 6..11 and 10..15).
   * Moving a cuff or waistband smoothly moves the skin indentation & pressure mark with it!
   */
  public syncGarmentPressureWells(wells: readonly GarmentPressureWellInput[]): void {
    const tissueStart = 6;
    const tissueCount = MAX_TISSUE_WELLS - tissueStart;
    const flushStart = 10;
    const flushCount = MAX_HEMODYNAMIC_STIMULI - flushStart;

    for (let k = 0; k < tissueCount; k++) {
      const slot = this.tissueWells[tissueStart + k];
      const src = wells[k];
      if (!src || !this.enabled || this.tissueSoftnessScale <= 0.01) {
        slot.targetDepthM = 0;
        slot.holdSec = 0;
        continue;
      }
      const yNorm = (src.y - this.avatarMinY) / Math.max(0.5, this.avatarHeight);
      const compliance = evaluateAnatomicalCompliance(yNorm, Math.abs(src.x));
      const targetD = clamp(src.indentM * compliance * this.tissueSoftnessScale, 0, 0.0085);
      if (!slot.active) {
        slot.x = src.x;
        slot.y = src.y;
        slot.z = src.z;
        slot.depthM = 0;
        slot.velMps = 0;
      } else {
        slot.x = slot.x * 0.6 + src.x * 0.4;
        slot.y = slot.y * 0.6 + src.y * 0.4;
        slot.z = slot.z * 0.6 + src.z * 0.4;
      }
      slot.active = true;
      slot.isGarmentBand = true;
      slot.radiusM = src.radiusM;
      slot.targetDepthM = targetD;
      slot.bulgeRatio = clamp(0.30 + compliance * 0.09, 0.22, 0.40);
      slot.holdSec = 0.22;
      slot.omega = 19.0;
      slot.zeta = 0.48; // Well-damped continuous band indentation (zero chatter!)
      slot.ageSec = 0;
    }

    for (let k = 0; k < flushCount; k++) {
      const f = this.flushStimuli[flushStart + k];
      const src = wells[k];
      if (!src || !this.enabled || this.skinFlushScale <= 0.01 || src.pressureKpa < 3.4) {
        f.activeLoad = 0;
        f.targetErythema = 0;
        continue;
      }
      const pNorm = clamp((src.pressureKpa - 3.2) / 9.0, 0, 1);
      if (!f.active) {
        f.x = src.x;
        f.y = src.y;
        f.z = src.z;
        f.blanching = 0;
        f.erythema = 0;
      } else {
        f.x = f.x * 0.65 + src.x * 0.35;
        f.y = f.y * 0.65 + src.y * 0.35;
        f.z = f.z * 0.65 + src.z * 0.35;
      }
      f.active = true;
      f.isGarmentBand = true;
      // Keep passive garment-cuff erythema subtle and tightly localized to the elastic band edge
      // so standing skin remains natural while active user pokes produce dramatic localized rosy flushes.
      f.radiusM = src.radiusM * 0.72;
      f.activeLoad = pNorm * 0.36;
      f.targetErythema = clamp(pNorm * 0.16 * this.skinFlushScale, 0, 0.22);
      f.ageSec = 0;
    }
  }

  /**
   * Advances both the viscoelastic Boussinesq tissue oscillators AND the two-stage cutaneous
   * hemodynamic ODE by `dtSec`, packing fresh GPU uniform buffers with zero allocations.
   */
  public step(dtSec: number): ReactiveBiophysicsUniformPack {
    const dt = clamp(dtSec, 0.001, 0.05);
    const substeps = 4;
    const subDt = dt / substeps;

    let activeTissueCount = 0;
    let peakIndentM = 0;

    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      const w = this.tissueWells[i];
      const i4 = i * 4;
      if (!w.active || !this.enabled) {
        this.packedTissueCenters[i4] = 0;
        this.packedTissueCenters[i4 + 1] = 0;
        this.packedTissueCenters[i4 + 2] = 0;
        this.packedTissueCenters[i4 + 3] = 0.045;
        this.packedTissueParams[i4] = 0;
        this.packedTissueParams[i4 + 1] = 0;
        this.packedTissueParams[i4 + 2] = 0;
        this.packedTissueParams[i4 + 3] = 0;
        continue;
      }

      w.ageSec += dt;
      if (w.holdSec > 0) {
        w.holdSec = Math.max(0, w.holdSec - dt);
        if (w.holdSec <= 0) {
          w.targetDepthM = 0; // Release poke -> underdamped viscoelastic rebound!
        }
      }

      const k = w.omega * w.omega;
      const c = 2 * w.zeta * w.omega;
      for (let s = 0; s < substeps; s++) {
        const acc = -k * (w.depthM - w.targetDepthM) - c * w.velMps;
        w.velMps += acc * subDt;
        w.depthM += w.velMps * subDt;
        // Clamp physical excursion within anatomical bounds [-0.008m rebound .. +0.020m indent]
        if (w.depthM > 0.02) {
          w.depthM = 0.02;
          if (w.velMps > 0) w.velMps *= -0.2;
        } else if (w.depthM < -0.008) {
          w.depthM = -0.008;
          if (w.velMps < 0) w.velMps *= -0.2;
        }
      }

      if (w.holdSec <= 0 && Math.abs(w.depthM) < 0.00008 && Math.abs(w.velMps) < 0.0008) {
        w.active = false;
        w.depthM = 0;
        w.velMps = 0;
        this.packedTissueParams[i4] = 0;
        this.packedTissueParams[i4 + 2] = 0;
        continue;
      }

      activeTissueCount++;
      if (w.depthM > peakIndentM) peakIndentM = w.depthM;

      this.packedTissueCenters[i4] = w.x;
      this.packedTissueCenters[i4 + 1] = w.y;
      this.packedTissueCenters[i4 + 2] = w.z;
      this.packedTissueCenters[i4 + 3] = w.radiusM;

      this.packedTissueParams[i4] = w.depthM;
      this.packedTissueParams[i4 + 1] = w.bulgeRatio;
      this.packedTissueParams[i4 + 2] = 1.0;
      this.packedTissueParams[i4 + 3] = w.isGarmentBand ? 1.0 : 0.0;
    }

    let activeFlushCount = 0;
    let peakErythema = 0;

    // Physiological time constants (seconds)
    const tauBlanchRise = 0.07;
    const tauBlanchFall = 0.24;
    const tauErythemaRise = 0.16;
    const tauErythemaDecay = 6.2;

    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      const f = this.flushStimuli[i];
      const i4 = i * 4;
      if (!f.active || !this.enabled) {
        this.packedFlushCenters[i4] = 0;
        this.packedFlushCenters[i4 + 1] = 0;
        this.packedFlushCenters[i4 + 2] = 0;
        this.packedFlushCenters[i4 + 3] = 0.05;
        this.packedFlushParams[i4] = 0;
        this.packedFlushParams[i4 + 1] = 0;
        this.packedFlushParams[i4 + 2] = 0;
        this.packedFlushParams[i4 + 3] = 0;
        continue;
      }

      f.ageSec += dt;

      // Active poke pressure decays shortly after cursor lifts (unless garment band refreshes it)
      if (!f.isGarmentBand && f.ageSec > 0.16) {
        f.activeLoad *= Math.exp(-dt / 0.12);
        if (f.ageSec > 0.45) {
          f.targetErythema *= Math.exp(-dt / 1.8);
        }
      }

      // Stage 1: Acute capillary compression blanching
      const blanchTarget = clamp(f.activeLoad * 0.65, 0, 0.7);
      const tauB = blanchTarget > f.blanching ? tauBlanchRise : tauBlanchFall;
      f.blanching += (blanchTarget - f.blanching) * (1 - Math.exp(-dt / tauB));

      // Stage 2: Reactive hyperemia / vasodilatory erythema
      // Releasing acute blanching gives a subtle reactive blood-inflow boost!
      const reboundHyperemia = Math.max(0, f.blanching - blanchTarget) * 0.35;
      const effTargetE = clamp(f.targetErythema + reboundHyperemia, 0, 1.0);
      if (effTargetE > f.erythema) {
        f.erythema += (effTargetE - f.erythema) * (1 - Math.exp(-dt / tauErythemaRise));
      } else {
        f.erythema *= Math.exp(-dt / tauErythemaDecay);
      }

      if (f.erythema < 0.004 && f.blanching < 0.004 && f.activeLoad < 0.01) {
        f.active = false;
        f.erythema = 0;
        f.blanching = 0;
        this.packedFlushParams[i4] = 0;
        this.packedFlushParams[i4 + 1] = 0;
        this.packedFlushParams[i4 + 2] = 0;
        continue;
      }

      activeFlushCount++;
      if (f.erythema > peakErythema) peakErythema = f.erythema;

      this.packedFlushCenters[i4] = f.x;
      this.packedFlushCenters[i4 + 1] = f.y;
      this.packedFlushCenters[i4 + 2] = f.z;
      this.packedFlushCenters[i4 + 3] = f.radiusM;

      this.packedFlushParams[i4] = clamp(f.erythema * this.skinFlushScale, 0, 1.0);
      this.packedFlushParams[i4 + 1] = clamp(f.blanching * this.skinFlushScale, 0, 0.75);
      this.packedFlushParams[i4 + 2] = f.isGarmentBand ? 0.85 : 0.45;
      this.packedFlushParams[i4 + 3] = 1.0;
    }

    return {
      tissueCenters: this.packedTissueCenters,
      tissueParams: this.packedTissueParams,
      flushCenters: this.packedFlushCenters,
      flushParams: this.packedFlushParams,
      activeTissueCount,
      activeFlushCount,
      peakIndentMm: peakIndentM * 1000,
      peakErythema
    };
  }

  public hasActiveDynamics(): boolean {
    if (!this.enabled) return false;
    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      if (this.tissueWells[i].active) return true;
    }
    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      if (this.flushStimuli[i].active) return true;
    }
    return false;
  }

  /**
   * Evaluates total analytical surface displacement [m] and hemodynamic state at an arbitrary 3D
   * world point — useful for CPU-side BVH / telemetry checks and deterministic unit tests!
   */
  public sampleFieldAtPoint(x: number, y: number, z: number): {
    readonly indentM: number;
    readonly erythema: number;
    readonly blanching: number;
  } {
    let indentM = 0;
    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      const w = this.tissueWells[i];
      if (!w.active) continue;
      const d = Math.hypot(x - w.x, y - w.y, z - w.z);
      indentM += evaluateBoussinesqKernelM(d, w.radiusM, w.depthM, w.bulgeRatio);
    }

    let erythema = 0;
    let blanching = 0;
    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      const f = this.flushStimuli[i];
      if (!f.active) continue;
      const d = Math.hypot(x - f.x, y - f.y, z - f.z);
      const u = d / Math.max(1e-4, f.radiusM);
      if (u > 2.5) continue;
      const u2 = u * u;
      // Erythema has a slightly wider warm vasodilatory halo; blanching is concentrated at the core
      const halo = Math.exp(-u2 * 0.85);
      const core = Math.exp(-u2 * 2.1);
      erythema = Math.min(1, erythema + f.erythema * this.skinFlushScale * halo);
      blanching = Math.min(0.8, blanching + f.blanching * this.skinFlushScale * core);
    }

    return { indentM, erythema, blanching };
  }
}
