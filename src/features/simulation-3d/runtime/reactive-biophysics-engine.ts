/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Coupled Neo-Hookean Jello Soft-Body, Circumferential Garment Compression,
 * Tear-Hole Hernia Release & Cutaneous Hemodynamics Engine
 *
 * Pure zero-DOM biophysical simulation kernel powering:
 * 1. Max-Relax Default <-> Max-Squeeze Continuum:
 *    - Bare unconstrained soft tissue (thighs, hips, glutes, abdomen, bust) rests in a supple,
 *      fuller Max-Relax state (+3.5..5.5 mm soft contour compliance).
 *    - Wrapped under a tight garment (thigh-high stockings, elastic briefs, bralettes), tissue
 *      transitions smoothly to the opposite extreme: deep hyperelastic circumferential squeeze.
 * 2. Continuous 360° Circumferential Compression Bands & Sleeves (up to 8 simultaneous):
 *    - Deep elastic cuff pinch groove (10..15 mm inward) right at the stocking top welt / elastic band.
 *    - Continuous negative-ease compression sleeve below the cuff (5..8.5 mm inward).
 *    - Exact incompressible volume-conserving overhanging flesh bulge (+8..13 mm outward, Poisson nu ~ 0.49)
 *      pillowing immediately above the tight rim ("garter / stocking cushion bulge") with nonlinear
 *      Neo-Hookean Kelvin-Voigt jello oscillation on load changes, walk impacts, and tear-snaps!
 * 3. Tear-Hole Hernia Release Windows (up to 4 simultaneous):
 *    - Slashing or laddering a tight stocking drops local hoop compression to zero inside the opening
 *      and lets squeezed subcutaneous tissue herniate/pillow outward (+5..9 mm) with jello rebound!
 * 4. Interactive Viscoelastic Boussinesq–Rayleigh Jello Pokes (up to 12 wells) & Two-Stage
 *    Cutaneous Hemodynamic Micro-Circulation (blanching core + vasodilatory rosy erythema halo).
 *
 * Designed so the EXACT same analytical field evaluates on BOTH:
 *  - GPU Avatar Skin Shader (`reactive-skin-and-cloth-shaders.ts`) AND
 *  - CPU Collision Surface (`AvatarSurfaceBVH.ts`) for ZERO air gap between tight cloth and squeezed flesh!
 */

import {
  AnatomicalFleshWaveField,
  evaluateSmoothAnatomicalCompliance
} from './flesh-wave-pde-field';

export const MAX_TISSUE_WELLS = 12;
export const MAX_HEMODYNAMIC_STIMULI = 16;
export const MAX_COMPRESSION_BANDS = 8;
export const MAX_TEAR_WINDOWS = 4;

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
  /** Outward Poisson volume-conserving cushion bulge ratio (0.24..0.46) */
  bulgeRatio: number;
  /** Remaining hold timer [s] before active poke transitions to free damped rebound */
  holdSec: number;
  /** Natural angular frequency [rad/s] modulated by anatomical tissue compliance */
  omega: number;
  /** Underdamped jello damping ratio zeta (0.14..0.34 for soft skin/fat/muscle) */
  zeta: number;
  /** Traveling Rayleigh surface ripple phase [rad] */
  ripplePhase: number;
  /** Age [s] for LRU eviction */
  ageSec: number;
}

export interface CompressionBandState {
  active: boolean;
  /** Stable slot tag (e.g. 'leg-left', 'leg-right', 'waist', 'underbust') */
  tag: string;
  /** Limb/torso horizontal axis center [m] */
  axisX: number;
  axisZ: number;
  /** Top elastic cuff height [m] */
  cuffY: number;
  /** Bottom extent of compression sleeve [m] */
  bottomY: number;
  /** Characteristic horizontal capture radius around limb/torso axis [m] */
  captureRadiusM: number;
  /** Vertical half-width of the tight elastic cuff pinch groove [m] */
  bandHalfWidthM: number;
  /** Live inward cuff pinch depth [m] (0..0.0165) */
  pinchDepthM: number;
  targetPinchDepthM: number;
  pinchVelMps: number;
  /** Live continuous inward sleeve compression depth below cuff [m] (0..0.010) */
  sleeveDepthM: number;
  targetSleeveDepthM: number;
  /** Live incompressible outward overhang flesh bulge above cuff [m] (0..0.0145) */
  bulgeHeightM: number;
  targetBulgeHeightM: number;
  bulgeVelMps: number;
  /** Whether this band is a full leg/limb sleeve (1) or narrow ring band (0) */
  isLimbSleeve: boolean;
  /** Underdamped Neo-Hookean jello natural frequency [rad/s] */
  omega: number;
  /** Underdamped Neo-Hookean jello damping ratio */
  zeta: number;
  /** Remaining refresh hold time [s] before smoothly releasing back to Max-Relax */
  holdSec: number;
}

export interface TearWindowState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  /** Aperture radius of the torn fabric window [m] */
  radiusM: number;
  /** Current outward flesh hernia pillowing height [m] (positive = pushes skin outward!) */
  herniaM: number;
  targetHerniaM: number;
  velMps: number;
  /** Natural jello frequency [rad/s] */
  omega: number;
  /** Underdamped jello damping ratio */
  zeta: number;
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

export interface GarmentCompressionBandInput {
  readonly tag: string;
  readonly axisX: number;
  readonly axisZ: number;
  readonly cuffY: number;
  readonly bottomY: number;
  readonly captureRadiusM: number;
  readonly bandHalfWidthM: number;
  readonly pinchDepthM: number;
  readonly sleeveDepthM: number;
  readonly bulgeHeightM: number;
  readonly isLimbSleeve: boolean;
  readonly pressureKpa: number;
}

export interface GarmentPanelHint {
  readonly name?: string;
  readonly pieceCode?: string;
  readonly garmentInstanceId?: string;
  readonly vertexStart?: number;
  readonly startVertex?: number;
  readonly vertexCount?: number;
  readonly startIndex?: number;
  readonly indexCount?: number;
  readonly fabricId?: string;
  readonly layerIndex?: number;
  /** Constitutive fabric elasticity factor [0..1] derived from stretch & elastic recovery */
  readonly fabricElasticity?: number;
}

export interface ReactiveBiophysicsUniformPack {
  /** Packed XYZ + radiusM for GPU `vec4 uTissueCenters[12]` (length 48) */
  readonly tissueCenters: Float32Array;
  /** Packed depthM, bulgeRatio, activeWeight, ripplePhase for GPU `vec4 uTissueParams[12]` (length 48) */
  readonly tissueParams: Float32Array;
  /** Packed XYZ + radiusM for GPU `vec4 uFlushCenters[16]` (length 64) */
  readonly flushCenters: Float32Array;
  /** Packed erythema, blanching, creaseShade, activeWeight for GPU `vec4 uFlushParams[16]` (length 64) */
  readonly flushParams: Float32Array;
  /** Packed axisX, axisZ, captureRadiusM, bandHalfWidthM for GPU `vec4 uCompBandAxes[8]` (length 32) */
  readonly compBandAxes: Float32Array;
  /** Packed cuffY, bottomY, isLimbSleeve, activeWeight for GPU `vec4 uCompBandSpan[8]` (length 32) */
  readonly compBandSpan: Float32Array;
  /** Packed pinchDepthM, sleeveDepthM, bulgeHeightM, jelloWave for GPU `vec4 uCompBandParams[8]` (length 32) */
  readonly compBandParams: Float32Array;
  /** Packed x, y, z, radiusM for GPU `vec4 uTearWinCenters[4]` (length 16) */
  readonly tearWinCenters: Float32Array;
  /** Packed herniaM, activeWeight, unused, unused for GPU `vec4 uTearWinParams[4]` (length 16) */
  readonly tearWinParams: Float32Array;
  /** Packed avatarMinY, avatarHeight, maxRelaxScale, compressionGain */
  readonly bodyStateParams: Float32Array;
  /** Live 198x96 RGBA packed 2D Anatomical Viscoelastic Flesh-Wave PDE texture bytes */
  readonly fleshFieldTexData: Uint8Array;
  /** High-precision 198x96 RGBA16F HalfFloat GPU texture data (zero 8-bit quantization) */
  readonly fleshFieldHalfFloatData: Uint16Array;
  readonly fleshFieldTexVersion: number;
  /** vec4(leftAxisX, leftAxisZ, rightAxisX, rightAxisZ) */
  readonly fleshLegAxes: Float32Array;
  /** vec4(torsoAxisX, torsoAxisZ, legYMin, legYMax) */
  readonly fleshTorsoAndLegY: Float32Array;
  /** vec4(torsoYMin, torsoYMax, maxDispM, activeWeight) */
  readonly fleshTorsoYAndScale: Float32Array;
  readonly activeTissueCount: number;
  readonly activeFlushCount: number;
  readonly activeBandCount: number;
  readonly activeTearWindowCount: number;
  readonly peakIndentMm: number;
  readonly peakBulgeMm: number;
  readonly peakErythema: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-7) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates C-infinity smooth anatomical soft-tissue compliance [0.16..1.0] at avatar height
 * fraction `yNorm` (`(y - minY) / height`). Zero discontinuous cliffs anywhere on the body!
 */
export function evaluateAnatomicalCompliance(yNorm: number, absX = 0.08): number {
  return evaluateSmoothAnatomicalCompliance(yNorm, absX);
}

/**
 * Evaluates the closed-form incompressible Boussinesq–Poisson normal displacement [m]
 * for a single viscoelastic tissue well at distance `distM` from the well center,
 * optionally modulated by a subtle traveling Rayleigh jello surface ripple.
 *
 * Positive return = inward depression along `-normal`;
 * Negative return = outward volume-conserving Poisson cushion bulge along `+normal`!
 */
export function evaluateBoussinesqKernelM(
  distM: number,
  radiusM: number,
  depthM: number,
  bulgeRatio = 0.36,
  ripplePhase = 0
): number {
  if (radiusM <= 1e-5 || Math.abs(depthM) <= 1e-7) return 0;
  const u = distM / radiusM;
  if (u > 2.85) return 0;
  const u2 = u * u;
  const c = clamp(bulgeRatio * 2.45, 0.38, 1.08);
  const core = (1.0 - c * u2) * Math.exp(-u2 * 1.12);
  // Subtle traveling Rayleigh surface jello ripple outside the direct contact core
  const ripple =
    ripplePhase > 0.01 && u > 0.45
      ? Math.sin(u * 4.4 - ripplePhase) * Math.exp(-u * 1.05) * 0.14 * Math.exp(-ripplePhase * 0.12)
      : 0;
  return depthM * (core + ripple);
}

/**
 * Exact C-infinity incompressible circumferential compression band displacement [m]
 * (shared identically by CPU collision BVH and GPU skin vertex shader!).
 *
 * Returns:
 * - `dispInwardM > 0`: inward skin compression along `-normal` (deep elastic cuff pinch groove + tight sleeve)
 * - `dispInwardM < 0`: outward volume-conserving flesh overhang bulge along `+normal` above the tight rim!
 * - `squeezeCoverage` in [0..1]: how tightly this point is confined by the garment (suppresses Max-Relax swelling)
 */
export function evaluateCompressionBandAtPoint(
  x: number,
  y: number,
  z: number,
  axisX: number,
  axisZ: number,
  cuffY: number,
  bottomY: number,
  captureRadiusM: number,
  bandHalfWidthM: number,
  pinchDepthM: number,
  sleeveDepthM: number,
  bulgeHeightM: number,
  isLimbSleeve: boolean
): {
  readonly dispInwardM: number;
  readonly squeezeCoverage: number;
  readonly creaseFactor: number;
} {
  const radHoriz = Math.hypot(x - axisX, z - axisZ);
  // Clean lateral isolation so Left Thigh band NEVER bleeds onto Right Thigh!
  const latFade = 1.0 - smoothstep(captureRadiusM * 0.88, captureRadiusM * 1.48, radHoriz);
  if (latFade <= 1e-4) {
    return { dispInwardM: 0, squeezeCoverage: 0, creaseFactor: 0 };
  }

  // Also enforce smooth midline guard for limb sleeves (left axisX > 0 vs right axisX < 0)
  // without creating any hard vertical crease along the inner thigh!
  let sideGuard = 1.0;
  if (isLimbSleeve && Math.abs(axisX) > 0.03) {
    const sameSideSigned = axisX > 0 ? x : -x;
    sideGuard = smoothstep(-0.028, 0.008, sameSideSigned);
    if (sideGuard <= 1e-4) {
      return { dispInwardM: 0, squeezeCoverage: 0, creaseFactor: 0 };
    }
  }

  const dy = y - cuffY;
  const w = Math.max(0.018, bandHalfWidthM);

  // 1. Deep smooth circumferential elastic cuff pinch groove centered at dy = 0 (9..12mm inward)
  const pinchEnv = Math.exp(-((dy / w) * (dy / w)));
  const pinchDisp = pinchDepthM * pinchEnv;

  // 2. Continuous negative-ease sleeve compression below cuffY down to bottomY
  let sleeveMask = 0;
  if (sleeveDepthM > 1e-5 && cuffY - bottomY > 0.02) {
    const topRamp = smoothstep(w * 0.35, -w * 1.15, dy);
    const botRamp = smoothstep(bottomY - 0.028, bottomY + 0.048, y);
    sleeveMask = topRamp * botRamp;
  }
  const sleeveDisp = sleeveDepthM * sleeveMask;

  // 3. Incompressible volume-conserving overhanging flesh bulge ("garter / muffin-top cushion")
  //    immediately ABOVE the tight elastic cuff (dy > 0)!
  //    Broad rounded anatomical Gamma profile spanning ~4-10cm above the cuff rim!
  let bulgeDisp = 0;
  if (dy > 0 && bulgeHeightM > 1e-5) {
    const u = dy / (w * 1.85);
    if (u < 5.5) {
      // Smooth rounded Gamma(k=2)-like flesh pillow: K(0)=0, K_peak ~ 1.0 at u ~ 0.92, soft organic taper!
      const bulgeKernel = 2.55 * u * Math.exp(-u * 0.96 - 0.12 * u * u);
      bulgeDisp = bulgeHeightM * bulgeKernel;
    }
  }

  // Optional subtle lower rim cushion on narrow torso bands (waistband / underbust / briefs edge)
  if (!isLimbSleeve && y < bottomY && bulgeHeightM > 1e-5) {
    const uBot = (bottomY - y) / (w * 1.85);
    if (uBot < 4.5) {
      bulgeDisp += bulgeHeightM * 0.38 * (2.55 * uBot * Math.exp(-uBot * 1.05 - 0.12 * uBot * uBot));
    }
  }

  const mask = latFade * sideGuard;
  const dispInwardM = (pinchDisp + sleeveDisp - bulgeDisp) * mask;
  const squeezeCoverage = clamp(Math.max(pinchEnv, sleeveMask), 0, 1) * mask;

  // Soft warm dermal underside crease right at the cuff-to-bulge transition
  const creaseU = (dy - w * 0.22) / (w * 0.72);
  const creaseFactor = Math.exp(-(creaseU * creaseU)) * clamp((pinchDepthM + bulgeHeightM) / 0.018, 0, 1.0) * mask;

  return { dispInwardM, squeezeCoverage, creaseFactor };
}

/**
 * Evaluates bare unconstrained Max-Relax soft-tissue expansion [m] (negative = outward swelling).
 * Uses purely C-infinity smooth Gaussian envelopes with ZERO step cutoffs so knees, upper thighs,
 * hips, and bust transition like silky real living flesh!
 */
export function evaluateMaxRelaxDisplacementM(
  x: number,
  y: number,
  avatarMinY: number,
  avatarHeight: number,
  maxRelaxScale: number,
  squeezeCoverage: number
): number {
  if (maxRelaxScale <= 0.01) return 0;
  const yNorm = (y - avatarMinY) / Math.max(0.5, avatarHeight);
  // Smooth C-infinity vertical envelope (no stacked steep transitions at knee or upper chest!)
  const envLow = smoothstep(0.22, 0.38, yNorm);
  const envHigh = 1.0 - smoothstep(0.75, 0.88, yNorm);
  const vertEnv = envLow * envHigh;
  if (vertEnv <= 1e-4) return 0;
  const comp = evaluateAnatomicalCompliance(yNorm, Math.abs(x));
  const softWeight = smoothstep(0.28, 0.94, comp) * vertEnv;
  if (softWeight <= 1e-4) return 0;
  const unconstrained = clamp(1.0 - squeezeCoverage * 1.15, 0, 1);
  // Natural supple Max-Relax (+3.9mm at 1.0x Max-Relax, smoothly reversing under tight garments)
  return -0.0039 * maxRelaxScale * softWeight * unconstrained;
}

/**
 * Extracts continuous 360° anatomical garment compression bands (left/right thigh-high stocking
 * cuffs & full compression sleeves, plus tight waistbands / underbust bands) directly from live
 * cloth vertices & `pressureMap`. Pure, deterministic, O(N) single pass.
 */
export function extractGarmentCompressionBands(
  positions: Float32Array,
  pressureMap: Float32Array,
  avatarMinY = 0,
  avatarHeight = 1.68,
  panels?: readonly GarmentPanelHint[] | null
): readonly GarmentCompressionBandInput[] {
  const nVerts = Math.floor(positions.length / 3);
  if (nVerts === 0) return [];
  const hasP = pressureMap.length >= nVerts;
  const h = Math.max(1.0, avatarHeight);

  // Determine whether stocking / hosiery panels are present so we can compute exact per-leg cuffs
  // even on initial frames before pressureMap saturates!
  const isHosieryVert = new Uint8Array(nVerts);
  let hasHosieryPanels = false;
  if (panels && panels.length > 0) {
    for (let p = 0; p < panels.length; p++) {
      const panel = panels[p];
      const name = `${panel.name ?? ''} ${panel.pieceCode ?? ''} ${panel.garmentInstanceId ?? ''} ${panel.fabricId ?? ''}`.toLowerCase();
      if (/stocking|hosiery|nylon|thigh-high|tights|\bstk-/.test(name)) {
        hasHosieryPanels = true;
        const start = Math.max(0, panel.vertexStart ?? panel.startVertex ?? 0);
        const count = Math.max(0, panel.vertexCount ?? 0);
        const end = Math.min(nVerts, start + count);
        for (let v = start; v < end; v++) {
          isHosieryVert[v] = 1;
        }
      }
    }
  }

  // Track left leg (x > 0.015) and right leg (x < -0.015) tight sleeve/stocking geometry
  interface LegAccum {
    minY: number;
    maxY: number;
    count: number;
    cuffSumX: number;
    cuffSumZ: number;
    cuffSumY: number;
    cuffWeight: number;
    cuffPeakP: number;
    sleeveSumP: number;
    sleeveCount: number;
    cuffMaxR: number;
    hasExplicitHosiery: boolean;
  }
  const makeLeg = (): LegAccum => ({
    minY: 1e9,
    maxY: -1e9,
    count: 0,
    cuffSumX: 0,
    cuffSumZ: 0,
    cuffSumY: 0,
    cuffWeight: 0,
    cuffPeakP: 0,
    sleeveSumP: 0,
    sleeveCount: 0,
    cuffMaxR: 0,
    hasExplicitHosiery: false
  });
  const leftLeg = makeLeg();
  const rightLeg = makeLeg();

  // Pass 1: find Y extents of bilateral leg tubes / hosiery
  const hipBandY = avatarMinY + h * 0.56;
  const kneeBandY = avatarMinY + h * 0.28;
  for (let i = 0; i < nVerts; i++) {
    const i3 = i * 3;
    const x = positions[i3];
    const y = positions[i3 + 1];
    const p = hasP ? pressureMap[i] : 0;
    const explicitH = isHosieryVert[i] === 1;
    // Only consider explicit hosiery OR high-pressure lower-body tight leg tubes below hip height
    if (!explicitH && !(y < hipBandY && y > avatarMinY + 0.06 && Math.abs(x) > 0.02 && p > 1.3)) {
      continue;
    }
    const leg = x >= 0 ? leftLeg : rightLeg;
    if (y < leg.minY) leg.minY = y;
    if (y > leg.maxY) leg.maxY = y;
    leg.count++;
    if (explicitH) leg.hasExplicitHosiery = true;
    if (Number.isFinite(p)) {
      leg.sleeveSumP += p;
      leg.sleeveCount++;
    }
  }

  // Pass 2: compute exact top cuff axis (axisX, axisZ), cuffY, and cuff hoop radius for each leg
  for (let i = 0; i < nVerts; i++) {
    const i3 = i * 3;
    const x = positions[i3];
    const y = positions[i3 + 1];
    const z = positions[i3 + 2];
    const explicitH = isHosieryVert[i] === 1;
    const p = hasP ? pressureMap[i] : 0;
    if (!explicitH && !(y < hipBandY && Math.abs(x) > 0.02 && p > 1.3)) continue;

    const leg = x >= 0 ? leftLeg : rightLeg;
    if (leg.count < 18) continue;
    // Top 3.8cm collar of the stocking / leg sleeve = exact silicone elastic welt cuff!
    if (y >= leg.maxY - 0.038) {
      const w = 1.0 + Math.max(0, p) * 0.35;
      leg.cuffSumX += x * w;
      leg.cuffSumZ += z * w;
      leg.cuffSumY += y * w;
      leg.cuffWeight += w;
      if (p > leg.cuffPeakP) leg.cuffPeakP = p;
    }
  }

  const bands: GarmentCompressionBandInput[] = [];

  const finalizeLegBand = (tag: string, leg: LegAccum) => {
    if (leg.count < 24 || leg.cuffWeight <= 1e-4) return;
    const spanY = leg.maxY - leg.minY;
    // Must be a genuine stocking / thigh sleeve (span >= 18cm and cuff sitting on fleshy thigh/knee)
    if (spanY < 0.18 || leg.maxY < kneeBandY || leg.maxY > hipBandY + 0.04) return;

    const axisX = leg.cuffSumX / leg.cuffWeight;
    const axisZ = leg.cuffSumZ / leg.cuffWeight;
    // Place pinch groove right at the center of the elastic top welt band (~1.2cm below absolute top edge)
    const cuffY = leg.maxY - 0.011;
    const avgP = leg.sleeveCount > 0 ? leg.sleeveSumP / leg.sleeveCount : 0;
    const effP = Math.max(leg.cuffPeakP, avgP * 1.4, leg.hasExplicitHosiery ? 6.8 : 0);

    // If not explicit hosiery, require genuine high tight-fit compression pressure
    if (!leg.hasExplicitHosiery && effP < 2.8) return;

    // Hyperelastic compression intensity: tight stockings squeeze deeply (12.5..15mm pinch groove,
    // 6.5..8.5mm continuous sleeve squeeze, +11..13.5mm incompressible overhanging thigh cushion bulge!)
    const pFactor = leg.hasExplicitHosiery
      ? clamp(0.86 + (effP - 4.0) * 0.035, 0.84, 1.18)
      : clamp((effP - 2.2) / 7.5, 0.25, 0.95);

    const pinchDepthM = clamp(0.0115 * pFactor, 0.004, 0.0148);
    const sleeveDepthM = clamp(0.0052 * pFactor, 0.002, 0.0074);
    const bulgeHeightM = clamp(0.0112 * pFactor, 0.0035, 0.0142);

    bands.push({
      tag,
      axisX,
      axisZ,
      cuffY,
      bottomY: leg.minY,
      captureRadiusM: 0.125,
      bandHalfWidthM: 0.028,
      pinchDepthM,
      sleeveDepthM,
      bulgeHeightM,
      isLimbSleeve: true,
      pressureKpa: Math.max(effP, 5.5)
    });
  };

  finalizeLegBand('leg-left', leftLeg);
  finalizeLegBand('leg-right', rightLeg);

  // Pass 3: Detect tight torso horizontal bands (briefs waistband, bralette underbust band, corset waist)
  // Bin torso vertices by 2.5cm vertical slices and find peak circumferential pressure bands!
  if (hasP) {
    const sliceH = 0.028;
    const minTorsoY = avatarMinY + h * 0.46;
    const maxTorsoY = avatarMinY + h * 0.78;
    const numSlices = Math.ceil((maxTorsoY - minTorsoY) / sliceH);
    const sCount = new Int32Array(numSlices);
    const sSumP = new Float32Array(numSlices);
    const sPeakP = new Float32Array(numSlices);
    const sSumX = new Float32Array(numSlices);
    const sSumZ = new Float32Array(numSlices);
    const sSumY = new Float32Array(numSlices);
    const sMinX = new Float32Array(numSlices).fill(1e9);
    const sMaxX = new Float32Array(numSlices).fill(-1e9);

    for (let i = 0; i < nVerts; i++) {
      if (hasHosieryPanels && isHosieryVert[i] === 1) continue;
      const p = pressureMap[i];
      // Strict tight-only threshold on torso: loose dresses/blouses (< 3.8 kPa) NEVER create fake torso bands!
      if (!Number.isFinite(p) || p < 3.8) continue;
      const i3 = i * 3;
      const y = positions[i3 + 1];
      if (y < minTorsoY || y >= maxTorsoY) continue;
      const x = positions[i3];
      const z = positions[i3 + 2];
      if (Math.abs(x) > 0.24) continue; // ignore arms
      const bi = Math.floor((y - minTorsoY) / sliceH);
      if (bi < 0 || bi >= numSlices) continue;
      sCount[bi]++;
      sSumP[bi] += p;
      if (p > sPeakP[bi]) sPeakP[bi] = p;
      sSumX[bi] += x;
      sSumZ[bi] += z;
      sSumY[bi] += y;
      if (x < sMinX[bi]) sMinX[bi] = x;
      if (x > sMaxX[bi]) sMaxX[bi] = x;
    }

    // Pick up to 2 strongest separated tight torso bands (e.g., tight briefs waistband / corset waist)
    const torsoPeaks: Array<{ bi: number; score: number }> = [];
    for (let bi = 0; bi < numSlices; bi++) {
      if (sCount[bi] >= 12 && sMaxX[bi] - sMinX[bi] > 0.14) {
        torsoPeaks.push({ bi, score: sSumP[bi] });
      }
    }
    torsoPeaks.sort((a, b) => b.score - a.score);

    const pickedTorsoY: number[] = [];
    for (let k = 0; k < torsoPeaks.length && pickedTorsoY.length < 2; k++) {
      const bi = torsoPeaks[k].bi;
      const cy = sSumY[bi] / sCount[bi];
      if (pickedTorsoY.some(py => Math.abs(py - cy) < 0.14)) continue;
      pickedTorsoY.push(cy);
      const meanP = sSumP[bi] / sCount[bi];
      const pNorm = clamp((Math.max(meanP, sPeakP[bi] * 0.72) - 3.6) / 8.5, 0.18, 1.0);
      const cx = sSumX[bi] / sCount[bi];
      const cz = sSumZ[bi] / sCount[bi];
      const halfSpan = Math.max(0.14, (sMaxX[bi] - sMinX[bi]) * 0.62);
      bands.push({
        tag: cy > avatarMinY + h * 0.64 ? 'torso-upper' : 'torso-waist',
        axisX: cx,
        axisZ: cz,
        cuffY: cy,
        bottomY: cy - 0.036,
        captureRadiusM: clamp(halfSpan, 0.14, 0.23),
        bandHalfWidthM: 0.030,
        pinchDepthM: clamp(0.0044 * pNorm, 0.0012, 0.0062),
        sleeveDepthM: clamp(0.0014 * pNorm, 0.0004, 0.0024),
        bulgeHeightM: clamp(0.0038 * pNorm, 0.0010, 0.0054),
        isLimbSleeve: false,
        pressureKpa: sPeakP[bi]
      });
    }
  }

  return bands;
}

/**
 * Extracts spatial high-pressure garment-to-skin contact wells (localized elastic contact hotspots)
 * directly from live cloth solver positions and `pressureMap` [kPa]. Pure, deterministic, O(N).
 */
export function extractGarmentSkinPressureWells(
  positions: Float32Array,
  pressureMap: Float32Array,
  minPressureKpa = 1.6,
  maxWells = 6
): readonly GarmentPressureWellInput[] {
  const nVerts = Math.min(Math.floor(positions.length / 3), pressureMap.length);
  if (nVerts === 0 || maxWells <= 0) return [];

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

    // Nonlinear physiological skin indentation saturation (hyperelastic collagen stiffening ~ 7.5mm)
    const excessP = Math.max(0, b.peakP - minPressureKpa);
    const indentM = 0.0074 * (1 - Math.exp(-excessP * 0.28));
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
 * Real-time coupled Neo-Hookean jello soft-body, circumferential garment compression,
 * tear-hole hernia release, and cutaneous hemodynamic state engine.
 */
export class ReactiveBiophysicsEngine {
  private readonly tissueWells: TissueWellState[] = [];
  private readonly flushStimuli: HemodynamicStimulusState[] = [];
  private readonly compressionBands: CompressionBandState[] = [];
  private readonly tearWindows: TearWindowState[] = [];
  private readonly fleshField = new AnatomicalFleshWaveField();

  private readonly packedTissueCenters = new Float32Array(MAX_TISSUE_WELLS * 4);
  private readonly packedTissueParams = new Float32Array(MAX_TISSUE_WELLS * 4);
  private readonly packedFlushCenters = new Float32Array(MAX_HEMODYNAMIC_STIMULI * 4);
  private readonly packedFlushParams = new Float32Array(MAX_HEMODYNAMIC_STIMULI * 4);
  private readonly packedCompBandAxes = new Float32Array(MAX_COMPRESSION_BANDS * 4);
  private readonly packedCompBandSpan = new Float32Array(MAX_COMPRESSION_BANDS * 4);
  private readonly packedCompBandParams = new Float32Array(MAX_COMPRESSION_BANDS * 4);
  private readonly packedTearWinCenters = new Float32Array(MAX_TEAR_WINDOWS * 4);
  private readonly packedTearWinParams = new Float32Array(MAX_TEAR_WINDOWS * 4);
  private readonly packedBodyStateParams = new Float32Array(4);

  /** Global user-tunable jello softness / compliance multiplier [0..2.0, default 1.15] */
  public tissueSoftnessScale = 1.15;
  /** Global user-tunable bare unconstrained Max-Relax volume multiplier [0..2.0, default 1.0] */
  public maxRelaxScale = 1.0;
  /** Global user-tunable tight garment compression & overhang squeeze multiplier [0..2.0, default 1.15] */
  public garmentSqueezeScale = 1.15;
  /** Global user-tunable reactive erythema / flush sensitivity [0..2.0, default 1.0] */
  public skinFlushScale = 1.0;
  /** Master enable flag */
  public enabled = true;
  /** True when live cloth is driven through the smooth 2D Flesh-Wave PDE Field (suppresses discrete band double-counting) */
  private usingFleshFieldMode = false;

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
        bulgeRatio: 0.38,
        holdSec: 0,
        omega: 16.5,
        zeta: 0.17,
        ripplePhase: 0,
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
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      this.compressionBands.push({
        active: false,
        tag: '',
        axisX: 0,
        axisZ: 0,
        cuffY: 0,
        bottomY: 0,
        captureRadiusM: 0.11,
        bandHalfWidthM: 0.018,
        pinchDepthM: 0,
        targetPinchDepthM: 0,
        pinchVelMps: 0,
        sleeveDepthM: 0,
        targetSleeveDepthM: 0,
        bulgeHeightM: 0,
        targetBulgeHeightM: 0,
        bulgeVelMps: 0,
        isLimbSleeve: false,
        omega: 15.2,
        zeta: 0.19,
        holdSec: 0
      });
    }
    for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
      this.tearWindows.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        radiusM: 0.045,
        herniaM: 0,
        targetHerniaM: 0,
        velMps: 0,
        omega: 15.5,
        zeta: 0.16,
        ageSec: 0
      });
    }
  }

  public setAvatarBounds(minY: number, height: number): void {
    this.avatarMinY = Number.isFinite(minY) ? minY : 0;
    this.avatarHeight = Number.isFinite(height) && height > 0.5 ? height : 1.68;
    this.fleshField.setAvatarBounds(this.avatarMinY, this.avatarHeight);
  }

  public setAnatomicalAxes(
    leftLegXZ?: readonly [number, number],
    rightLegXZ?: readonly [number, number],
    torsoXZ?: readonly [number, number]
  ): void {
    this.fleshField.setAnatomicalAxes(leftLegXZ, rightLegXZ, torsoXZ);
  }

  public getAvatarBounds(): { readonly minY: number; readonly height: number } {
    return { minY: this.avatarMinY, height: this.avatarHeight };
  }

  public reset(): void {
    for (const w of this.tissueWells) {
      w.active = false;
      w.depthM = 0;
      w.velMps = 0;
      w.targetDepthM = 0;
      w.holdSec = 0;
      w.ripplePhase = 0;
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
    for (const b of this.compressionBands) {
      b.active = false;
      b.tag = '';
      b.pinchDepthM = 0;
      b.targetPinchDepthM = 0;
      b.pinchVelMps = 0;
      b.sleeveDepthM = 0;
      b.targetSleeveDepthM = 0;
      b.bulgeHeightM = 0;
      b.targetBulgeHeightM = 0;
      b.bulgeVelMps = 0;
      b.holdSec = 0;
    }
    for (const tw of this.tearWindows) {
      tw.active = false;
      tw.herniaM = 0;
      tw.targetHerniaM = 0;
      tw.velMps = 0;
      tw.ageSec = 0;
    }
    this.fleshField.reset();
    this.usingFleshFieldMode = false;
    this.packedTissueCenters.fill(0);
    this.packedTissueParams.fill(0);
    this.packedFlushCenters.fill(0);
    this.packedFlushParams.fill(0);
    this.packedCompBandAxes.fill(0);
    this.packedCompBandSpan.fill(0);
    this.packedCompBandParams.fill(0);
    this.packedTearWinCenters.fill(0);
    this.packedTearWinParams.fill(0);
  }

  public clearTearWindows(): void {
    for (const tw of this.tearWindows) {
      tw.targetHerniaM = 0;
      tw.zeta = 0.68;
      tw.velMps = -0.045;
    }
  }

  /**
   * Projects live cloth contact pressure & tensile strain into the continuous 2D Viscoelastic
   * Flesh-Wave PDE Field strictly in regions where garments are physically tight!
   * Loose or floating clothing writes ZERO deformation so bare & loose regions stay silky smooth.
   */
  public syncTightGarmentFleshField(
    positions: Float32Array,
    pressureMap: Float32Array,
    strainMap: Float32Array,
    panels?: readonly GarmentPanelHint[] | null,
    wetnessMap?: Float32Array | null,
    defaultFabricElasticity = 0.22
  ): void {
    this.usingFleshFieldMode = true;
    // Clear legacy analytic bands & garment point wells so there is ZERO double-counting or dot lumpiness
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      this.compressionBands[i].active = false;
      this.compressionBands[i].pinchDepthM = 0;
      this.compressionBands[i].sleeveDepthM = 0;
      this.compressionBands[i].bulgeHeightM = 0;
    }
    for (let i = 6; i < MAX_TISSUE_WELLS; i++) {
      this.tissueWells[i].active = false;
      this.tissueWells[i].depthM = 0;
    }
    this.fleshField.projectTightGarmentContact(
      positions,
      pressureMap,
      strainMap,
      panels,
      this.garmentSqueezeScale,
      this.tissueSoftnessScale,
      this.tearWindows,
      wetnessMap,
      defaultFabricElasticity
    );
  }

  /**
   * Registers a torn fabric aperture on a tight garment (e.g., slashed thigh stocking):
   * immediately drops hoop compression inside the hole and springs compressed flesh OUTWARD
   * into an underdamped jello hernia pillow (+5..9mm)!
   */
  public applyTearReleaseWindow(
    worldPoint: readonly [number, number, number],
    radiusM = 0.042
  ): void {
    if (!this.enabled) return;
    const x = worldPoint[0];
    const y = worldPoint[1];
    const z = worldPoint[2];
    const rad = clamp(radiusM, 0.024, 0.095);

    // Find nearby existing window or oldest slot
    let slot: TearWindowState | null = null;
    let bestD2 = 0.045 * 0.045;
    for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
      const tw = this.tearWindows[i];
      if (!tw.active) continue;
      const d2 = (tw.x - x) ** 2 + (tw.y - y) ** 2 + (tw.z - z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        slot = tw;
      }
    }
    if (!slot) {
      slot = this.tearWindows[0];
      for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
        const tw = this.tearWindows[i];
        if (!tw.active) {
          slot = tw;
          break;
        }
        if (tw.ageSec > slot.ageSec) slot = tw;
      }
      slot.herniaM = 0.0012;
      slot.velMps = 0.14; // crisp outward pop velocity as tight fabric snaps open!
    } else {
      slot.velMps += 0.08;
    }

    const yNorm = (y - this.avatarMinY) / Math.max(0.5, this.avatarHeight);
    const comp = evaluateAnatomicalCompliance(yNorm, Math.abs(x));
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.radiusM = Math.max(slot.radiusM * 0.6, rad);
    slot.targetHerniaM = clamp(0.0072 * comp * this.tissueSoftnessScale, 0.0025, 0.0105);
    slot.omega = 15.8 - comp * 2.2;
    slot.zeta = 0.16; // lush jello oscillation on tear-snap!
    slot.ageSec = 0;

    // Also excite nearby compression band bulge & 2D flesh wave PDE with a snap recoil impulse!
    this.fleshField.injectPokeWave(x, y, z, rad * 1.15, -slot.targetHerniaM * 1.1);
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      if (!b.active) continue;
      const dAxis = Math.hypot(x - b.axisX, z - b.axisZ);
      if (dAxis < b.captureRadiusM * 1.4 && y >= b.bottomY - 0.05 && y <= b.cuffY + 0.08) {
        b.bulgeVelMps += 0.075;
        b.pinchVelMps -= 0.065;
      }
    }
  }

  /**
   * Injects a jello recoil impulse into all active compression-band bulges & 2D flesh-wave PDE
   * (e.g., on walk heel strike or sudden pose acceleration) so overhanging flesh visibly jiggles!
   */
  public injectBandJelloImpulse(impulseScale: number): void {
    if (!this.enabled || Math.abs(impulseScale) < 1e-4) return;
    const imp = clamp(impulseScale, -1.5, 1.5);
    this.fleshField.injectStrideWave(imp * this.tissueSoftnessScale);
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      if (!b.active) continue;
      b.bulgeVelMps += imp * 0.055 * this.tissueSoftnessScale;
      b.pinchVelMps -= imp * 0.028 * this.tissueSoftnessScale;
    }
  }

  /**
   * Synchronizes continuous 360° circumferential garment compression bands (left/right thigh-high
   * stocking cuffs & sleeves, waistbands, bralettes) with smooth Neo-Hookean jello spring transitions!
   */
  public syncGarmentCompressionBands(bands: readonly GarmentCompressionBandInput[]): void {
    this.usingFleshFieldMode = false;
    const matched = new Uint8Array(MAX_COMPRESSION_BANDS);

    for (let k = 0; k < bands.length; k++) {
      const src = bands[k];
      let slotIdx = -1;
      for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
        if (this.compressionBands[i].active && this.compressionBands[i].tag === src.tag) {
          slotIdx = i;
          break;
        }
      }
      if (slotIdx < 0) {
        for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
          if (!this.compressionBands[i].active && !matched[i]) {
            slotIdx = i;
            break;
          }
        }
      }
      if (slotIdx < 0) continue;
      matched[slotIdx] = 1;

      const slot = this.compressionBands[slotIdx];
      const yNorm = (src.cuffY - this.avatarMinY) / Math.max(0.5, this.avatarHeight);
      const comp = evaluateAnatomicalCompliance(yNorm, Math.abs(src.axisX));
      const gain = clamp(this.garmentSqueezeScale * (0.5 + 0.5 * this.tissueSoftnessScale), 0, 2.2);

      const nextPinch = clamp(src.pinchDepthM * comp * gain, 0, 0.0195);
      const nextSleeve = clamp(src.sleeveDepthM * comp * gain, 0, 0.0115);
      const nextBulge = clamp(src.bulgeHeightM * comp * gain, 0, 0.0175);

      if (!slot.active) {
        slot.tag = src.tag;
        slot.axisX = src.axisX;
        slot.axisZ = src.axisZ;
        slot.cuffY = src.cuffY;
        slot.bottomY = src.bottomY;
        slot.pinchDepthM = nextPinch * 0.45;
        slot.pinchVelMps = nextPinch * 5.2; // lively jello snap-in when stocking equips!
        slot.sleeveDepthM = nextSleeve * 0.55;
        slot.bulgeHeightM = nextBulge * 0.40;
        slot.bulgeVelMps = nextBulge * 6.0;
      } else {
        // Track moving cuff / walking leg smoothly with zero lag or chatter
        const dyCuff = src.cuffY - slot.cuffY;
        slot.axisX = slot.axisX * 0.55 + src.axisX * 0.45;
        slot.axisZ = slot.axisZ * 0.55 + src.axisZ * 0.45;
        slot.cuffY = slot.cuffY * 0.55 + src.cuffY * 0.45;
        slot.bottomY = slot.bottomY * 0.55 + src.bottomY * 0.45;
        // Pulling a stocking cuff up/down imparts a soft jello shear ripple into the overhanging flesh!
        if (Math.abs(dyCuff) > 0.0025 && Math.abs(dyCuff) < 0.06) {
          slot.bulgeVelMps += clamp(dyCuff * 2.2, -0.06, 0.06);
        }
      }

      slot.active = true;
      slot.captureRadiusM = src.captureRadiusM;
      slot.bandHalfWidthM = src.bandHalfWidthM;
      slot.targetPinchDepthM = nextPinch;
      slot.targetSleeveDepthM = nextSleeve;
      slot.targetBulgeHeightM = nextBulge;
      slot.isLimbSleeve = src.isLimbSleeve;
      slot.omega = 15.8 - comp * 2.4;
      slot.zeta = 0.21; // Lush underdamped jello compliance!
      // Persist compression band while garment remains worn (never expire while paused or on slow SW frames!)
      slot.holdSec = Infinity;
    }

    // Any unmatched active band smoothly releases back to bare Max-Relax with a soft jello rebound!
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      if (!matched[i] && this.compressionBands[i].active) {
        this.compressionBands[i].targetPinchDepthM = 0;
        this.compressionBands[i].targetSleeveDepthM = 0;
        this.compressionBands[i].targetBulgeHeightM = 0;
        this.compressionBands[i].holdSec = 0;
      }
    }
  }

  /**
   * Injects an interactive skin poke / finger press / tactile drag impulse at a 3D world point
   * on the avatar skin. Updates an existing nearby poke well if dragging continuously, or spawns
   * a fresh Neo-Hookean jello well + Rayleigh ripple + hemodynamic flush trail mark!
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
    const pressureNorm = clamp(options?.pressureNorm ?? 0.95, 0.15, 1.6);
    const radiusM = clamp(options?.radiusM ?? 0.052, 0.002, 0.095);
    const isDrag = Boolean(options?.isDragTrail);

    // Deeper, juicier Neo-Hookean jello poke indentation!
    const targetDepthM = clamp(
      0.0135 * pressureNorm * compliance * this.tissueSoftnessScale,
      0.0015,
      0.021
    );

    const interactiveSlots = 6; // Slots 0..5 for user pokes; slots 6..11 for garment point wells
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
      targetWell.depthM = targetDepthM * 0.32;
      targetWell.velMps = targetDepthM * 14.5; // crisp jello inward impact!
      targetWell.ripplePhase = 0.05;
    } else {
      targetWell.velMps += (targetDepthM - targetWell.depthM) * 11.0;
    }

    targetWell.active = true;
    targetWell.isGarmentBand = false;
    targetWell.x = isDrag ? targetWell.x * 0.35 + x * 0.65 : x;
    targetWell.y = isDrag ? targetWell.y * 0.35 + y * 0.65 : y;
    targetWell.z = isDrag ? targetWell.z * 0.35 + z * 0.65 : z;
    targetWell.radiusM = radiusM;
    targetWell.targetDepthM = targetDepthM;
    targetWell.bulgeRatio = clamp(0.36 + compliance * 0.11, 0.28, 0.46);
    targetWell.holdSec = isDrag ? 0.10 : 0.16;
    // True underdamped jello soft-body frequency & low damping on fleshy thighs/hips/bust!
    targetWell.omega = 20.5 - compliance * 5.8;
    targetWell.zeta = 0.24 - compliance * 0.095; // ~0.145 on thighs/hips = 3-4 lush jello wobbles!
    targetWell.ageSec = 0;

    // Also couple interactive poke into the 2D Flesh-Wave PDE AND any overlapping compression band bulge!
    this.fleshField.injectPokeWave(x, y, z, radiusM, targetDepthM * 0.72);
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      if (!b.active) continue;
      if (Math.hypot(x - b.axisX, z - b.axisZ) < b.captureRadiusM * 1.4 && Math.abs(y - b.cuffY) < 0.14) {
        b.bulgeVelMps += 0.085 * pressureNorm;
      }
    }

    // 2. Spawn or intensify hemodynamic erythema / blanching stimulus
    const flushSlots = 10;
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
   * Synchronizes localized garment pressure hotspots into slots 6..11 & flush slots 10..15.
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
      const targetD = clamp(src.indentM * compliance * this.tissueSoftnessScale * 0.55, 0, 0.0065);
      if (!slot.active) {
        slot.x = src.x;
        slot.y = src.y;
        slot.z = src.z;
        slot.depthM = 0;
        slot.velMps = 0;
        slot.ripplePhase = 0;
      } else {
        slot.x = slot.x * 0.6 + src.x * 0.4;
        slot.y = slot.y * 0.6 + src.y * 0.4;
        slot.z = slot.z * 0.6 + src.z * 0.4;
      }
      slot.active = true;
      slot.isGarmentBand = true;
      slot.radiusM = src.radiusM;
      slot.targetDepthM = targetD;
      slot.bulgeRatio = clamp(0.32 + compliance * 0.09, 0.22, 0.40);
      slot.holdSec = Infinity;
      slot.omega = 18.0;
      slot.zeta = 0.42;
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
      f.radiusM = src.radiusM * 0.72;
      f.activeLoad = pNorm * 0.36;
      f.targetErythema = clamp(pNorm * 0.16 * this.skinFlushScale, 0, 0.22);
      f.ageSec = 0;
    }
  }

  /**
   * Advances nonlinear Neo-Hookean jello tissue oscillators, circumferential compression bands,
   * tear-hole hernia windows, and cutaneous hemodynamics by `dtSec`, packing GPU uniform buffers
   * with zero allocations.
   */
  public step(dtSec: number): ReactiveBiophysicsUniformPack {
    const dt = clamp(dtSec, 0.001, 0.05);
    const substeps = 4;
    const subDt = dt / substeps;

    let activeTissueCount = 0;
    let peakIndentM = 0;
    let peakBulgeM = 0;

    // 1. Step localized Boussinesq–Rayleigh Neo-Hookean jello wells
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
      if (!w.isGarmentBand) {
        w.ripplePhase += dt * 16.5;
      }
      if (Number.isFinite(w.holdSec) && w.holdSec > 0) {
        w.holdSec = Math.max(0, w.holdSec - dt);
        if (w.holdSec <= 0) {
          w.targetDepthM = 0; // Release poke -> lush underdamped Neo-Hookean jello rebound!
        }
      }

      const k = w.omega * w.omega;
      const c = 2 * w.zeta * w.omega;
      // Nonlinear Neo-Hookean collagen hardening coefficient (prevents extreme over-stretch while keeping small jello wobbles juicy!)
      const betaNH = k * 3600;
      for (let s = 0; s < substeps; s++) {
        const dq = w.depthM - w.targetDepthM;
        const acc = -k * dq - betaNH * dq * dq * dq - c * w.velMps;
        w.velMps += acc * subDt;
        w.depthM += w.velMps * subDt;
        if (w.depthM > 0.022) {
          w.depthM = 0.022;
          if (w.velMps > 0) w.velMps *= -0.25;
        } else if (w.depthM < -0.011) {
          w.depthM = -0.011;
          if (w.velMps < 0) w.velMps *= -0.25;
        }
      }

      if (w.holdSec <= 0 && Math.abs(w.depthM) < 0.00008 && Math.abs(w.velMps) < 0.0008) {
        w.active = false;
        w.depthM = 0;
        w.velMps = 0;
        w.ripplePhase = 0;
        this.packedTissueParams[i4] = 0;
        this.packedTissueParams[i4 + 2] = 0;
        this.packedTissueParams[i4 + 3] = 0;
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
      this.packedTissueParams[i4 + 3] = w.isGarmentBand ? 0.0 : w.ripplePhase;
    }

    // 2. Step continuous 360° Circumferential Compression Bands (pinch groove + tight sleeve + overhang bulge!)
    let activeBandCount = 0;
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      const i4 = i * 4;
      if (!b.active || !this.enabled) {
        this.packedCompBandAxes[i4] = 0;
        this.packedCompBandAxes[i4 + 1] = 0;
        this.packedCompBandAxes[i4 + 2] = 0.11;
        this.packedCompBandAxes[i4 + 3] = 0.018;
        this.packedCompBandSpan[i4] = 0;
        this.packedCompBandSpan[i4 + 1] = 0;
        this.packedCompBandSpan[i4 + 2] = 0;
        this.packedCompBandSpan[i4 + 3] = 0;
        this.packedCompBandParams[i4] = 0;
        this.packedCompBandParams[i4 + 1] = 0;
        this.packedCompBandParams[i4 + 2] = 0;
        this.packedCompBandParams[i4 + 3] = 0;
        continue;
      }

      if (Number.isFinite(b.holdSec) && b.holdSec > 0) {
        b.holdSec = Math.max(0, b.holdSec - dt);
        if (b.holdSec <= 0) {
          b.targetPinchDepthM = 0;
          b.targetSleeveDepthM = 0;
          b.targetBulgeHeightM = 0;
        }
      }

      const k = b.omega * b.omega;
      const c = 2 * b.zeta * b.omega;
      const betaNH = k * 3200;
      const sleeveAlpha = 1 - Math.exp(-dt * 12.0);
      b.sleeveDepthM += (b.targetSleeveDepthM - b.sleeveDepthM) * sleeveAlpha;

      for (let s = 0; s < substeps; s++) {
        const dp = b.pinchDepthM - b.targetPinchDepthM;
        const ap = -k * dp - betaNH * dp * dp * dp - c * b.pinchVelMps;
        b.pinchVelMps += ap * subDt;
        b.pinchDepthM += b.pinchVelMps * subDt;
        b.pinchDepthM = clamp(b.pinchDepthM, -0.004, 0.021);

        const db = b.bulgeHeightM - b.targetBulgeHeightM;
        // Overhang bulge is unconstrained bare flesh right above the cuff -> slightly jellier (lower damping)!
        const ab = -k * 0.88 * db - betaNH * 0.8 * db * db * db - c * 0.82 * b.bulgeVelMps;
        b.bulgeVelMps += ab * subDt;
        b.bulgeHeightM += b.bulgeVelMps * subDt;
        b.bulgeHeightM = clamp(b.bulgeHeightM, -0.003, 0.019);
      }

      if (
        b.holdSec <= 0 &&
        Math.abs(b.pinchDepthM) < 0.0001 &&
        Math.abs(b.sleeveDepthM) < 0.0001 &&
        Math.abs(b.bulgeHeightM) < 0.0001 &&
        Math.abs(b.pinchVelMps) < 0.0008 &&
        Math.abs(b.bulgeVelMps) < 0.0008
      ) {
        b.active = false;
        b.tag = '';
        this.packedCompBandSpan[i4 + 3] = 0;
        this.packedCompBandParams[i4] = 0;
        this.packedCompBandParams[i4 + 1] = 0;
        this.packedCompBandParams[i4 + 2] = 0;
        continue;
      }

      activeBandCount++;
      const peakBandIn = Math.max(0, b.pinchDepthM) + Math.max(0, b.sleeveDepthM) * 0.35;
      if (peakBandIn > peakIndentM) peakIndentM = peakBandIn;
      if (b.bulgeHeightM > peakBulgeM) peakBulgeM = b.bulgeHeightM;

      this.packedCompBandAxes[i4] = b.axisX;
      this.packedCompBandAxes[i4 + 1] = b.axisZ;
      this.packedCompBandAxes[i4 + 2] = b.captureRadiusM;
      this.packedCompBandAxes[i4 + 3] = b.bandHalfWidthM;

      this.packedCompBandSpan[i4] = b.cuffY;
      this.packedCompBandSpan[i4 + 1] = b.bottomY;
      this.packedCompBandSpan[i4 + 2] = b.isLimbSleeve ? 1.0 : 0.0;
      this.packedCompBandSpan[i4 + 3] = 1.0;

      this.packedCompBandParams[i4] = b.pinchDepthM;
      this.packedCompBandParams[i4 + 1] = b.sleeveDepthM;
      this.packedCompBandParams[i4 + 2] = b.bulgeHeightM;
      this.packedCompBandParams[i4 + 3] = clamp(b.bulgeVelMps * 8.0, -1, 1);
    }

    // 3. Step Tear-Hole Hernia Release Windows (underdamped jello pop-out through ripped fabric!)
    let activeTearWindowCount = 0;
    for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
      const tw = this.tearWindows[i];
      const i4 = i * 4;
      if (!tw.active || !this.enabled) {
        this.packedTearWinCenters[i4] = 0;
        this.packedTearWinCenters[i4 + 1] = 0;
        this.packedTearWinCenters[i4 + 2] = 0;
        this.packedTearWinCenters[i4 + 3] = 0.04;
        this.packedTearWinParams[i4] = 0;
        this.packedTearWinParams[i4 + 1] = 0;
        this.packedTearWinParams[i4 + 2] = 0;
        this.packedTearWinParams[i4 + 3] = 0;
        continue;
      }

      tw.ageSec += dt;
      const k = tw.omega * tw.omega;
      const c = 2 * tw.zeta * tw.omega;
      for (let s = 0; s < substeps; s++) {
        const dh = tw.herniaM - tw.targetHerniaM;
        const acc = -k * dh - c * tw.velMps;
        tw.velMps += acc * subDt;
        tw.herniaM += tw.velMps * subDt;
        tw.herniaM = clamp(tw.herniaM, -0.002, 0.013);
      }

      if (tw.targetHerniaM <= 1e-5 && Math.abs(tw.herniaM) < 0.0001 && Math.abs(tw.velMps) < 0.0008) {
        tw.active = false;
        tw.herniaM = 0;
        tw.velMps = 0;
        this.packedTearWinParams[i4] = 0;
        this.packedTearWinParams[i4 + 1] = 0;
        continue;
      }

      activeTearWindowCount++;
      if (tw.herniaM > peakBulgeM) peakBulgeM = tw.herniaM;

      this.packedTearWinCenters[i4] = tw.x;
      this.packedTearWinCenters[i4 + 1] = tw.y;
      this.packedTearWinCenters[i4 + 2] = tw.z;
      this.packedTearWinCenters[i4 + 3] = tw.radiusM;

      this.packedTearWinParams[i4] = tw.herniaM;
      this.packedTearWinParams[i4 + 1] = 1.0;
      this.packedTearWinParams[i4 + 2] = 0;
      this.packedTearWinParams[i4 + 3] = 0;
    }

    // 4. Step Two-Stage Cutaneous Hemodynamic Micro-Circulation
    let activeFlushCount = 0;
    let peakErythema = 0;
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
      if (!f.isGarmentBand && f.ageSec > 0.16) {
        f.activeLoad *= Math.exp(-dt / 0.12);
        if (f.ageSec > 0.45) {
          f.targetErythema *= Math.exp(-dt / 1.8);
        }
      }

      const blanchTarget = clamp(f.activeLoad * 0.65, 0, 0.7);
      const tauB = blanchTarget > f.blanching ? tauBlanchRise : tauBlanchFall;
      f.blanching += (blanchTarget - f.blanching) * (1 - Math.exp(-dt / tauB));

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
        this.packedFlushParams[i4 + 3] = 0;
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

    // 5. Step the continuous 2D Anatomical Viscoelastic Flesh-Wave PDE Field
    if (this.enabled) {
      this.fleshField.step(dt);
    }
    const fieldPeaks = this.fleshField.getPeakDisplacementsM();
    if (fieldPeaks.peakInM > peakIndentM) peakIndentM = fieldPeaks.peakInM;
    if (fieldPeaks.peakOutM > peakBulgeM) peakBulgeM = fieldPeaks.peakOutM;
    const fieldMeta = this.fleshField.getMetaUniforms();

    this.packedBodyStateParams[0] = this.avatarMinY;
    this.packedBodyStateParams[1] = this.avatarHeight;
    this.packedBodyStateParams[2] = this.enabled ? this.maxRelaxScale : 0;
    this.packedBodyStateParams[3] = this.enabled ? this.garmentSqueezeScale : 0;

    return {
      tissueCenters: this.packedTissueCenters,
      tissueParams: this.packedTissueParams,
      flushCenters: this.packedFlushCenters,
      flushParams: this.packedFlushParams,
      compBandAxes: this.packedCompBandAxes,
      compBandSpan: this.packedCompBandSpan,
      compBandParams: this.packedCompBandParams,
      tearWinCenters: this.packedTearWinCenters,
      tearWinParams: this.packedTearWinParams,
      bodyStateParams: this.packedBodyStateParams,
      fleshFieldTexData: this.fleshField.texData,
      fleshFieldHalfFloatData: this.fleshField.texHalfFloatData,
      fleshFieldTexVersion: this.fleshField.texVersion,
      fleshLegAxes: fieldMeta.legAxes,
      fleshTorsoAndLegY: fieldMeta.torsoAndLegY,
      fleshTorsoYAndScale: fieldMeta.torsoYAndScale,
      activeTissueCount,
      activeFlushCount,
      activeBandCount,
      activeTearWindowCount,
      peakIndentMm: peakIndentM * 1000,
      peakBulgeMm: peakBulgeM * 1000,
      peakErythema
    };
  }

  public hasActiveDynamics(): boolean {
    if (!this.enabled) return false;
    if (this.fleshField.hasActiveDynamics()) return true;
    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      const w = this.tissueWells[i];
      if (!w.active) continue;
      if (!w.isGarmentBand) return true;
      if (Math.abs(w.depthM - w.targetDepthM) > 0.0002 || Math.abs(w.velMps) > 0.0025) {
        return true;
      }
    }
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      if (!b.active) continue;
      if (
        Math.abs(b.pinchDepthM - b.targetPinchDepthM) > 0.0002 ||
        Math.abs(b.pinchVelMps) > 0.0025 ||
        Math.abs(b.bulgeHeightM - b.targetBulgeHeightM) > 0.0002 ||
        Math.abs(b.bulgeVelMps) > 0.0025 ||
        Math.abs(b.sleeveDepthM - b.targetSleeveDepthM) > 0.0002
      ) {
        return true;
      }
    }
    for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
      const tw = this.tearWindows[i];
      if (!tw.active) continue;
      if (Math.abs(tw.herniaM - tw.targetHerniaM) > 0.0002 || Math.abs(tw.velMps) > 0.0025) {
        return true;
      }
    }
    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      const f = this.flushStimuli[i];
      if (!f.active) continue;
      if (!f.isGarmentBand) return true;
      if (Math.abs(f.erythema - f.targetErythema) > 0.01) return true;
    }
    return false;
  }

  public hasActiveCompressionBands(): boolean {
    if (!this.enabled) return false;
    if (this.fleshField.hasActiveDeformation()) return true;
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      if (this.compressionBands[i].active) return true;
    }
    return false;
  }

  /**
   * Evaluates total analytical surface inward displacement [m] at an arbitrary 3D world point
   * (IDENTICAL formula to the GPU skin vertex shader!).
   *
   * - Positive = skin recessed INWARD (tight cuff groove / tight stocking sleeve / finger poke)
   * - Negative = skin pushed OUTWARD (bare Max-Relax volume / overhang cushion bulge / tear hernia)
   *
   * Used directly by `AvatarSurfaceBVH` (`extractClothSurfaceContacts` & `projectClothOutsideSurface`)
   * so tight stockings settle directly INTO the compressed thigh groove with ZERO air gap!
   */
  public evaluateTotalSkinDisplacementM(x: number, y: number, z: number): number {
    if (!this.enabled) return 0;

    // 1. Tear-hole release factor (suppresses garment compression proportionally to active hernia opening!)
    let tearReleaseMask = 0;
    let tearHerniaOutM = 0;
    for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
      const tw = this.tearWindows[i];
      if (!tw.active || tw.herniaM <= 1e-5) continue;
      const d = Math.hypot(x - tw.x, y - tw.y, z - tw.z);
      const u = d / Math.max(0.015, tw.radiusM);
      if (u < 2.2) {
        const g = Math.exp(-u * u * 1.45);
        const twWeight = clamp(tw.herniaM / 0.0035, 0, 1);
        tearReleaseMask = Math.max(tearReleaseMask, g * twWeight);
        tearHerniaOutM += tw.herniaM * g;
      }
    }

    // 2. Continuous 360° circumferential garment compression bands (cuff pinch + sleeve + overhang bulge)
    let bandDispInM = 0;
    let squeezeCov = 0;
    for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
      const b = this.compressionBands[i];
      if (!b.active) continue;
      const res = evaluateCompressionBandAtPoint(
        x,
        y,
        z,
        b.axisX,
        b.axisZ,
        b.cuffY,
        b.bottomY,
        b.captureRadiusM,
        b.bandHalfWidthM,
        b.pinchDepthM,
        b.sleeveDepthM,
        b.bulgeHeightM,
        b.isLimbSleeve
      );
      // Inside a torn window, inward compression releases cleanly while overhang bulges remain intact!
      const effBandDisp =
        res.dispInwardM > 0 ? res.dispInwardM * (1.0 - tearReleaseMask * 0.92) : res.dispInwardM;
      bandDispInM += effBandDisp;
      squeezeCov = Math.max(squeezeCov, res.squeezeCoverage * (1.0 - tearReleaseMask * 0.85));
    }

    // 2B. Continuous 2D Viscoelastic Flesh-Wave PDE Field (smooth localized tight-only deformation!)
    const fieldSample = this.fleshField.sampleWorldDisplacementM(x, y, z);
    const fieldDispInM = fieldSample.dispInwardM;
    squeezeCov = Math.max(squeezeCov, fieldSample.squeezeCoverage * (1.0 - tearReleaseMask * 0.85));

    // 3. Bare unconstrained Max-Relax soft-tissue baseline (reverses seamlessly under tight garments!)
    const relaxDispM = evaluateMaxRelaxDisplacementM(
      x,
      y,
      this.avatarMinY,
      this.avatarHeight,
      this.maxRelaxScale,
      squeezeCov
    );

    // 4. Localized Boussinesq–Rayleigh pokes & contact hotspots
    //    (When Flesh-Wave PDE is driving pokes too, blend gently so there's zero overshoot!)
    let wellDispInM = 0;
    const pokeScale = this.usingFleshFieldMode ? 0.55 : 1.0;
    for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
      const w = this.tissueWells[i];
      if (!w.active) continue;
      const d = Math.hypot(x - w.x, y - w.y, z - w.z);
      wellDispInM +=
        evaluateBoussinesqKernelM(
          d,
          w.radiusM,
          w.depthM,
          w.bulgeRatio,
          w.isGarmentBand ? 0 : w.ripplePhase
        ) * pokeScale;
    }

    const totalTearOut = this.usingFleshFieldMode ? tearHerniaOutM * 0.35 : tearHerniaOutM;
    return clamp(bandDispInM + fieldDispInM + relaxDispM + wellDispInM - totalTearOut, -0.017, 0.022);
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
    const indentM = this.evaluateTotalSkinDisplacementM(x, y, z);

    let erythema = 0;
    let blanching = 0;
    for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
      const f = this.flushStimuli[i];
      if (!f.active) continue;
      const d = Math.hypot(x - f.x, y - f.y, z - f.z);
      const u = d / Math.max(1e-4, f.radiusM);
      if (u > 2.5) continue;
      const u2 = u * u;
      const halo = Math.exp(-u2 * 0.85);
      const core = Math.exp(-u2 * 2.1);
      erythema = Math.min(1, erythema + f.erythema * this.skinFlushScale * halo);
      blanching = Math.min(0.8, blanching + f.blanching * this.skinFlushScale * core);
    }

    return { indentM, erythema, blanching };
  }
}
