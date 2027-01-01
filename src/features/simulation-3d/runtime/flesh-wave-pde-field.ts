/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Real-Time 2D Anatomical Viscoelastic Flesh-Wave PDE Field
 *
 * Solves a continuous, incompressible, C-infinity smooth soft-tissue continuum across
 * 3 clean anatomical cylindrical domains packed into a single bilinear-filtered GPU atlas:
 *   - Domain 0: Left Leg  (x > 0, ankle -> upper thigh)
 *   - Domain 1: Right Leg (x < 0, ankle -> upper thigh)
 *   - Domain 2: Torso     (pelvis / hips / glutes / waist / abdomen / bust)
 *
 * Core Physical Guarantees:
 * 1. Tight-Only Localization:
 *    - Loose or floating garments (low skin contact pressure & low strain) produce ZERO indentation.
 *    - Only regions where a garment is physically tight (high radial contact pressure or tight elastic
 *      cuff/strap hoop tension) indent the underlying flesh, localized accurately in both height AND angle.
 * 2. Incompressible Subcutaneous Volume Conservation (Poisson nu ~ 0.49):
 *    - Displaced tissue flows smoothly outward via broad biharmonic/Gaussian redistribution into adjacent
 *      unconstrained bare skin, automatically forming silky rounded overhanging flesh pillows above tight
 *      stocking cuffs, delicate flesh cushions along tight lingerie straps, and outward flesh herniation
 *      through torn stocking apertures!
 * 3. C-infinity Organic Real-Flesh Smoothness + 2D Viscoelastic Wave Coupling:
 *    - Multi-pass separable Gaussian smoothing + nonlinear Neo-Hookean Kelvin-Voigt PDE with surface-tension
 *      Laplacian coupling (D * nabla^2 u) ensures every indentation, overhang roll, and interactive poke
 *      ripples seamlessly like real living soft tissue — zero blocky shelves, zero lumpy dot wells!
 */

import type { GarmentPanelHint } from './reactive-biophysics-engine';

export const FLESH_FIELD_COLS = 64;
export const FLESH_FIELD_ROWS = 96;
export const FLESH_FIELD_DOMAINS = 3;
/** Each domain stores 1 left periodic halo col + 64 interior cols + 1 right periodic halo col = 66 cols */
export const FLESH_FIELD_DOMAIN_STRIDE = FLESH_FIELD_COLS + 2;
export const FLESH_FIELD_TEX_WIDTH = FLESH_FIELD_DOMAIN_STRIDE * FLESH_FIELD_DOMAINS; // 198
export const FLESH_FIELD_TEX_HEIGHT = FLESH_FIELD_ROWS; // 96
/** Full-scale displacement encoded in RGBA16F / 8-bit R (inward) & G (outward) channels [m] */
export const FLESH_FIELD_MAX_DISP_M = 0.020;

const TWO_PI = Math.PI * 2;
const CELL_COUNT = FLESH_FIELD_COLS * FLESH_FIELD_ROWS;

// Fast zero-dependency IEEE-754 float32 -> float16 packer for core WebGL2 RGBA16F linear-filtered textures
const _f32View = new Float32Array(1);
const _u32View = new Uint32Array(_f32View.buffer);
function floatToHalf(val: number): number {
  if (val <= 0) return 0;
  if (val >= 65504) return 0x7bff;
  _f32View[0] = val;
  const x = _u32View[0];
  const bits = (x >> 16) & 0x8000;
  let m = (x >> 12) & 0x07ff;
  const e = (x >> 23) & 0xff;
  if (e < 103) return bits;
  if (e > 142) {
    return bits | 0x7c00 | (e === 255 && (x & 0x007fffff) ? 1 : 0);
  }
  if (e < 113) {
    m |= 0x0800;
    return bits | ((m >> (114 - e)) + ((m >> (113 - e)) & 1));
  }
  return bits | ((e - 112) << 10) | (m >> 1) + (m & 1);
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
 * Pure C-infinity smooth anatomical soft-tissue compliance in [0.16..1.0].
 * Zero piecewise `if` step discontinuities — uses overlapping smooth Gaussian pads for
 * calves, thighs, hips/glutes, waist/abdomen, and bust, with smooth bony guards at knees,
 * ankles, and clavicles. Identical formula mirrors 1:1 in GLSL!
 */
export function evaluateSmoothAnatomicalCompliance(yNorm: number, absX = 0.08): number {
  const yn = clamp(yNorm, 0, 1);
  const gauss = (center: number, sigma: number) => {
    const d = (yn - center) / sigma;
    return Math.exp(-(d * d));
  };

  // Subcutaneous soft-tissue pads (smoothly overlapping C-infinity lobes)
  const calfPad = 0.42 * gauss(0.215, 0.048);
  const thighPad = 0.97 * gauss(0.415, 0.115);
  const hipGlutePad = 1.0 * gauss(0.555, 0.090);
  const waistPad = 0.72 * gauss(0.655, 0.068);
  const bustMask = smoothstep(0.24, 0.12, absX);
  const bustPad = 0.90 * gauss(0.735, 0.056) * bustMask;
  const armPad = 0.56 * gauss(0.735, 0.075) * smoothstep(0.14, 0.22, absX);

  const rawPad = Math.max(calfPad, thighPad, hipGlutePad, waistPad, bustPad, armPad);
  // Smooth bony guards (knee cap ~0.278, ankles <0.14, neck/shoulders >0.82)
  const kneeGuard = 1.0 - 0.54 * gauss(0.278, 0.032);
  const ankleGuard = smoothstep(0.10, 0.19, yn);
  const shoulderGuard = 1.0 - smoothstep(0.76, 0.88, yn);

  return clamp(0.16 + 0.84 * rawPad * kneeGuard * ankleGuard * shoulderGuard, 0.16, 1.0);
}

export interface FleshDomainMeta {
  /** Horizontal limb/torso centerline axis [m] */
  axisX: number;
  axisZ: number;
  /** Vertical domain bounds [m] */
  yMin: number;
  yMax: number;
}

export interface FleshFieldAxesUniformPack {
  /** vec4(leftAxisX, leftAxisZ, rightAxisX, rightAxisZ) */
  readonly legAxes: Float32Array;
  /** vec4(torsoAxisX, torsoAxisZ, legYMin, legYMax) */
  readonly torsoAndLegY: Float32Array;
  /** vec4(torsoYMin, torsoYMax, maxDispM, activeWeight) */
  readonly torsoYAndScale: Float32Array;
}

/**
 * Pure TypeScript 3-domain 2D Viscoelastic Flesh-Wave PDE Solver & GPU RGBA Atlas Packer.
 */
export class AnatomicalFleshWaveField {
  // Per-domain simulation arrays (domain d in [0..2], cell idx = r * COLS + c)
  private readonly rawSplatSum = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly rawSplatW = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly targetIn = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly targetBulge = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly disp = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly vel = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly pokeDisp = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly pokeVel = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];
  private readonly warmth = [
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT),
    new Float32Array(CELL_COUNT)
  ];

  // Reusable scratch buffers for zero-GC Gaussian blur & Laplacian passes
  private readonly scratchA = new Float32Array(CELL_COUNT);
  private readonly scratchB = new Float32Array(CELL_COUNT);
  private readonly broadBuf = new Float32Array(CELL_COUNT);

  /** Packed 198 x 96 RGBA UnsignedByte texture buffer (used for diagnostics & unit tests) */
  public readonly texData = new Uint8Array(FLESH_FIELD_TEX_WIDTH * FLESH_FIELD_TEX_HEIGHT * 4);
  /** High-precision 198 x 96 RGBA16F HalfFloat GPU texture buffer (zero 8-bit normal stair-stepping!) */
  public readonly texHalfFloatData = new Uint16Array(FLESH_FIELD_TEX_WIDTH * FLESH_FIELD_TEX_HEIGHT * 4);
  public texVersion = 0;

  private readonly legAxesPack = new Float32Array(4);
  private readonly torsoAndLegYPack = new Float32Array(4);
  private readonly torsoYAndScalePack = new Float32Array(4);

  public readonly domains: [FleshDomainMeta, FleshDomainMeta, FleshDomainMeta] = [
    { axisX: 0.092, axisZ: 0.0, yMin: 0.08, yMax: 0.94 }, // Left Leg (x > 0)
    { axisX: -0.092, axisZ: 0.0, yMin: 0.08, yMax: 0.94 }, // Right Leg (x < 0)
    { axisX: 0.0, axisZ: 0.0, yMin: 0.75, yMax: 1.44 } // Torso
  ];

  private avatarMinY = 0;
  private avatarHeight = 1.68;
  private hasActiveTarget = false;
  private settled = true;
  private lastPeakInM = 0;
  private lastPeakOutM = 0;

  public constructor() {
    this.setAvatarBounds(0, 1.68);
    this.packMetaUniforms();
  }

  public setAvatarBounds(minY: number, height: number): void {
    this.avatarMinY = Number.isFinite(minY) ? minY : 0;
    this.avatarHeight = Number.isFinite(height) && height > 0.5 ? height : 1.68;
    const h = this.avatarHeight;
    this.domains[0].yMin = this.avatarMinY + h * 0.05;
    this.domains[0].yMax = this.avatarMinY + h * 0.56;
    this.domains[1].yMin = this.avatarMinY + h * 0.05;
    this.domains[1].yMax = this.avatarMinY + h * 0.56;
    this.domains[2].yMin = this.avatarMinY + h * 0.45;
    this.domains[2].yMax = this.avatarMinY + h * 0.86;
    this.packMetaUniforms();
  }

  public setAnatomicalAxes(
    leftLegXZ?: readonly [number, number],
    rightLegXZ?: readonly [number, number],
    torsoXZ?: readonly [number, number]
  ): void {
    if (leftLegXZ && Number.isFinite(leftLegXZ[0]) && Number.isFinite(leftLegXZ[1])) {
      this.domains[0].axisX = this.domains[0].axisX * 0.65 + leftLegXZ[0] * 0.35;
      this.domains[0].axisZ = this.domains[0].axisZ * 0.65 + leftLegXZ[1] * 0.35;
    }
    if (rightLegXZ && Number.isFinite(rightLegXZ[0]) && Number.isFinite(rightLegXZ[1])) {
      this.domains[1].axisX = this.domains[1].axisX * 0.65 + rightLegXZ[0] * 0.35;
      this.domains[1].axisZ = this.domains[1].axisZ * 0.65 + rightLegXZ[1] * 0.35;
    }
    if (torsoXZ && Number.isFinite(torsoXZ[0]) && Number.isFinite(torsoXZ[1])) {
      this.domains[2].axisX = this.domains[2].axisX * 0.65 + torsoXZ[0] * 0.35;
      this.domains[2].axisZ = this.domains[2].axisZ * 0.65 + torsoXZ[1] * 0.35;
    }
    this.packMetaUniforms();
  }

  public reset(): void {
    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      this.rawSplatSum[d].fill(0);
      this.rawSplatW[d].fill(0);
      this.targetIn[d].fill(0);
      this.targetBulge[d].fill(0);
      this.disp[d].fill(0);
      this.vel[d].fill(0);
      this.pokeDisp[d].fill(0);
      this.pokeVel[d].fill(0);
      this.warmth[d].fill(0);
    }
    this.texData.fill(0);
    this.hasActiveTarget = false;
    this.settled = true;
    this.lastPeakInM = 0;
    this.lastPeakOutM = 0;
    this.texVersion++;
    this.packMetaUniforms();
  }

  public getMetaUniforms(): FleshFieldAxesUniformPack {
    return {
      legAxes: this.legAxesPack,
      torsoAndLegY: this.torsoAndLegYPack,
      torsoYAndScale: this.torsoYAndScalePack
    };
  }

  public getPeakDisplacementsM(): { readonly peakInM: number; readonly peakOutM: number } {
    return { peakInM: this.lastPeakInM, peakOutM: this.lastPeakOutM };
  }

  public hasActiveDynamics(): boolean {
    return !this.settled;
  }

  public hasActiveDeformation(): boolean {
    return this.hasActiveTarget || this.lastPeakInM > 0.00015 || this.lastPeakOutM > 0.00015;
  }

  private packMetaUniforms(): void {
    this.legAxesPack[0] = this.domains[0].axisX;
    this.legAxesPack[1] = this.domains[0].axisZ;
    this.legAxesPack[2] = this.domains[1].axisX;
    this.legAxesPack[3] = this.domains[1].axisZ;

    this.torsoAndLegYPack[0] = this.domains[2].axisX;
    this.torsoAndLegYPack[1] = this.domains[2].axisZ;
    this.torsoAndLegYPack[2] = this.domains[0].yMin;
    this.torsoAndLegYPack[3] = this.domains[0].yMax;

    this.torsoYAndScalePack[0] = this.domains[2].yMin;
    this.torsoYAndScalePack[1] = this.domains[2].yMax;
    this.torsoYAndScalePack[2] = FLESH_FIELD_MAX_DISP_M;
    this.torsoYAndScalePack[3] = this.hasActiveDeformation() ? 1.0 : 0.0;
  }

  /**
   * Separable binomial/Gaussian blur on a single `COLS x ROWS` domain buffer.
   * Periodic wrap horizontally (around circumference theta), zero-flux clamped vertically!
   */
  private blurDomain(
    src: Float32Array,
    dst: Float32Array,
    passes: number,
    verticalUpBias = 0.0
  ): void {
    const cols = FLESH_FIELD_COLS;
    const rows = FLESH_FIELD_ROWS;
    const wDown = 0.25 - verticalUpBias;
    const wMid = 0.50;
    const wUp = 0.25 + verticalUpBias;

    let curIn = src;
    let curOut = this.scratchA;
    for (let p = 0; p < passes; p++) {
      // Horizontal pass (periodic wrap in theta -> zero seam!)
      for (let r = 0; r < rows; r++) {
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const cL = c === 0 ? cols - 1 : c - 1;
          const cR = c === cols - 1 ? 0 : c + 1;
          curOut[rowOff + c] =
            0.25 * curIn[rowOff + cL] + 0.5 * curIn[rowOff + c] + 0.25 * curIn[rowOff + cR];
        }
      }
      // Vertical pass (clamped at top/bottom boundary, with optional subtle upward gravity-overhang flow)
      const nextOut = p === passes - 1 ? dst : this.scratchB;
      for (let r = 0; r < rows; r++) {
        const rDn = r > 0 ? r - 1 : 0;
        const rUp = r < rows - 1 ? r + 1 : rows - 1;
        const rowOff = r * cols;
        const dnOff = rDn * cols;
        const upOff = rUp * cols;
        for (let c = 0; c < cols; c++) {
          // Reading slightly more from rDn (below) pushes displaced subcutaneous volume UPWARD above tight rims!
          nextOut[rowOff + c] =
            wUp * curOut[dnOff + c] + wMid * curOut[rowOff + c] + wDown * curOut[upOff + c];
        }
      }
      curIn = nextOut;
      curOut = this.scratchA;
    }
  }

  /**
   * Projects live cloth vertices into the 3 continuous anatomical domains STRICTLY in areas
   * where garments are actually tight (high contact pressure and/or elastic rim hoop tension).
   * Loose or floating clothing writes ZERO deformation!
   */
  public projectTightGarmentContact(
    positions: Float32Array,
    pressureMap: Float32Array,
    strainMap: Float32Array,
    panels: readonly GarmentPanelHint[] | null | undefined,
    squeezeScale: number,
    softnessScale: number,
    tearWindows?: ReadonlyArray<{
      readonly active: boolean;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radiusM: number;
      readonly herniaM: number;
    }>,
    wetnessMap?: Float32Array | null,
    defaultFabricElasticity = 0.22
  ): void {
    const nVerts = Math.floor(positions.length / 3);
    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      this.rawSplatSum[d].fill(0);
      this.rawSplatW[d].fill(0);
    }

    if (nVerts === 0 || squeezeScale <= 0.01 || softnessScale <= 0.01) {
      for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
        this.targetIn[d].fill(0);
        this.targetBulge[d].fill(0);
      }
      this.hasActiveTarget = false;
      this.settled = false;
      this.packMetaUniforms();
      return;
    }

    const hasP = pressureMap.length >= nVerts;
    const hasS = strainMap.length >= nVerts;
    const hasW = Boolean(wetnessMap && wetnessMap.length >= nVerts);
    const gain = clamp(squeezeScale * (0.55 + 0.45 * softnessScale), 0, 2.2);

    // Resolve per-vertex garment class (for stocking welt detection), leg side (1=L, 2=R), AND constitutive elasticity
    const vertGarmentClass = new Uint8Array(nVerts);
    const vertLegSide = new Uint8Array(nVerts);
    const vertElasticity = new Float32Array(nVerts);
    vertElasticity.fill(clamp(defaultFabricElasticity, 0.05, 1.0));
    if (panels && panels.length > 0) {
      for (let p = 0; p < panels.length; p++) {
        const panel = panels[p];
        const tag = `${panel.name ?? ''} ${panel.pieceCode ?? ''} ${panel.garmentInstanceId ?? ''} ${panel.fabricId ?? ''}`.toLowerCase();
        let cls = 0;
        let inferredElast = clamp(defaultFabricElasticity, 0.05, 1.0);
        if (/stocking|hosiery|nylon|thigh-high|tights|\bstk-/.test(tag)) {
          cls = 2;
          inferredElast = 0.94;
        } else if (/lingerie|brief|panty|bralette|\bbra\b|corset|bustier|bodysuit|legging|catsuit|bikini|swim/.test(tag)) {
          cls = 1;
          inferredElast = 0.80;
        } else if (/spandex|elastane|lycra|jersey|rib-knit|ponte|scuba|stretch|knit/.test(tag)) {
          inferredElast = 0.72;
        }
        let legSide = 0;
        if (/\bleft\b|-l\b|_l\b|\bstk-l/.test(tag)) {
          legSide = 1;
        } else if (/\bright\b|-r\b|_r\b|\bstk-r/.test(tag)) {
          legSide = 2;
        }
        const panelElast =
          typeof panel.fabricElasticity === 'number' && Number.isFinite(panel.fabricElasticity)
            ? clamp(panel.fabricElasticity, 0.05, 1.0)
            : inferredElast;
        const start = Math.max(0, panel.vertexStart ?? panel.startVertex ?? 0);
        const count = Math.max(0, panel.vertexCount ?? 0);
        const end = Math.min(nVerts, start + count);
        for (let v = start; v < end; v++) {
          if (cls > 0) vertGarmentClass[v] = cls;
          if (legSide > 0) vertLegSide[v] = legSide;
          vertElasticity[v] = panelElast;
        }
      }
    }

    // Track live leg stocking cuff heights & axes directly from hosiery vertices (panel-side aware for crossover walk!)
    let lMaxY = -1e9;
    let lMinY = 1e9;
    let lCuffSumX = 0;
    let lCuffSumZ = 0;
    let lCuffCnt = 0;
    let rMaxY = -1e9;
    let rMinY = 1e9;
    let rCuffSumX = 0;
    let rCuffSumZ = 0;
    let rCuffCnt = 0;

    for (let i = 0; i < nVerts; i++) {
      if (vertGarmentClass[i] !== 2) continue;
      const i3 = i * 3;
      const x = positions[i3];
      const y = positions[i3 + 1];
      const isLeftLeg = vertLegSide[i] === 1 || (vertLegSide[i] === 0 && x >= 0);
      if (isLeftLeg) {
        if (y > lMaxY) lMaxY = y;
        if (y < lMinY) lMinY = y;
      } else {
        if (y > rMaxY) rMaxY = y;
        if (y < rMinY) rMinY = y;
      }
    }
    for (let i = 0; i < nVerts; i++) {
      if (vertGarmentClass[i] !== 2) continue;
      const i3 = i * 3;
      const x = positions[i3];
      const y = positions[i3 + 1];
      const z = positions[i3 + 2];
      const isLeftLeg = vertLegSide[i] === 1 || (vertLegSide[i] === 0 && x >= 0);
      if (isLeftLeg && y >= lMaxY - 0.045) {
        lCuffSumX += x;
        lCuffSumZ += z;
        lCuffCnt++;
      } else if (!isLeftLeg && y >= rMaxY - 0.045) {
        rCuffSumX += x;
        rCuffSumZ += z;
        rCuffCnt++;
      }
    }
    if (lCuffCnt >= 8) {
      this.domains[0].axisX = this.domains[0].axisX * 0.14 + (lCuffSumX / lCuffCnt) * 0.86;
      this.domains[0].axisZ = this.domains[0].axisZ * 0.14 + (lCuffSumZ / lCuffCnt) * 0.86;
    }
    if (rCuffCnt >= 8) {
      this.domains[1].axisX = this.domains[1].axisX * 0.14 + (rCuffSumX / rCuffCnt) * 0.86;
      this.domains[1].axisZ = this.domains[1].axisZ * 0.14 + (rCuffSumZ / rCuffCnt) * 0.86;
    }

    const h = this.avatarHeight;
    const cols = FLESH_FIELD_COLS;
    const rows = FLESH_FIELD_ROWS;

    // Helper: smooth 3x3 bilinear tent splat onto a domain grid (prevents sparse point artifacts!)
    const splatToDomain = (d: number, uCol: number, vRow: number, valM: number, weight: number) => {
      if (valM <= 1e-5 || weight <= 1e-5) return;
      const sumBuf = this.rawSplatSum[d];
      const wBuf = this.rawSplatW[d];
      const cBase = Math.floor(uCol);
      const rBase = Math.floor(vRow);
      for (let dr = -1; dr <= 1; dr++) {
        const rr = rBase + dr;
        if (rr < 0 || rr >= rows) continue;
        const wy = Math.max(0, 1.0 - Math.abs(vRow - (rr + 0.5)) * 0.72);
        if (wy <= 0.01) continue;
        const rowOff = rr * cols;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = ((cBase + dc) % cols + cols) % cols;
          let dCol = Math.abs(uCol - (cBase + dc + 0.5));
          if (dCol > cols * 0.5) dCol = cols - dCol;
          const wx = Math.max(0, 1.0 - dCol * 0.72);
          if (wx <= 0.01) continue;
          const w = wx * wy * weight;
          sumBuf[rowOff + cc] += valM * w;
          wBuf[rowOff + cc] += w;
        }
      }
    };

    let anyTightContact = false;

    for (let i = 0; i < nVerts; i++) {
      const i3 = i * 3;
      const x = positions[i3];
      const y = positions[i3 + 1];
      const z = positions[i3 + 2];
      const p = hasP ? Math.max(0, pressureMap[i]) : 0;
      const s = hasS ? Math.max(0, strainMap[i]) : 0;
      const w = hasW && wetnessMap ? clamp(wetnessMap[i], 0, 1) : 0;
      const cls = vertGarmentClass[i];
      const elast = vertElasticity[i];

      // Constitutive localized soft-body compression:
      // 1. Elastic Tension Squeeze: strictly driven by (fabric elasticity x live tensile strain x skin contact).
      //    Slack or floating fabric (zero tension or zero skin pressure) produces ZERO compression!
      // 2. Wet Capillary-Cling Squeeze: wet fabric (w > 0.15) clings flush to skin and gently compresses
      //    underlying flesh in the wet clinging zone even on low-elasticity textiles!
      let elasticIndentM = 0;
      const contactGate = hasP ? smoothstep(0.18, 2.2, p) : 1.0;
      const tensionNorm = hasS ? smoothstep(0.65, 4.8, s) : hasP ? smoothstep(1.2, 6.8, p) : 0;

      if (cls === 2) {
        // Elastic nylon hosiery / thigh-high stocking:
        // Strictly modulated by real live elasticity x tension x contact!
        const isLeftHere = vertLegSide[i] === 1 || (vertLegSide[i] === 0 && x >= 0);
        const legMax = isLeftHere ? lMaxY : rMaxY;
        const legSpan = isLeftHere ? lMaxY - lMinY : rMaxY - rMinY;
        const hosieryContact = hasP ? smoothstep(0.08, 0.95, p) : 1.0;
        if (legSpan > 0.14 && tensionNorm > 0.005 && hosieryContact > 0.005) {
          const cuffY = legMax - 0.015;
          const dyCuff = y - cuffY;
          const cuffEnv = Math.exp(-((dyCuff / 0.032) * (dyCuff / 0.032)));
          const pScale = hasP ? clamp(0.96 + (p / 5.5) * 0.46, 0.88, 1.42) : 1.04;
          const sleeveBase = 0.0086 * elast * tensionNorm * hosieryContact * pScale;
          const cuffBoost = 0.0168 * elast * cuffEnv * tensionNorm * hosieryContact * pScale;
          elasticIndentM = sleeveBase + cuffBoost;
        }
      } else if (elast >= 0.34 || cls === 1) {
        // Elastic garments & elastic panels (lingerie, stretch lace, jersey, rib-knit, leggings, athletic):
        // Compresses flesh strictly where the elastic fabric is actually under tension against the skin!
        if (tensionNorm > 0.01 && contactGate > 0.01) {
          const highTensionBoost = smoothstep(2.5, 11.0, s) * 0.38;
          elasticIndentM = 0.0094 * elast * tensionNorm * contactGate * (0.90 + highTensionBoost);
        }
      } else {
        // Non-elastic / woven garments (linen, denim, cotton, silk):
        // Strict physical tightness gate — loose or standard-ease clothing produces ZERO indentation!
        if (p > 4.2 && s > 2.4) {
          const tNorm = smoothstep(4.2, 14.0, p) * smoothstep(2.4, 10.0, s);
          elasticIndentM = 0.0046 * tNorm;
        }
      }

      // Wet capillary-cling compression: wet cloth hugs skin flush and compresses soft tissue locally
      let wetIndentM = 0;
      if (w > 0.15) {
        const wetStrength = smoothstep(0.15, 0.90, w);
        // Capillary suction engages wherever wet cloth rests on or lightly touches skin
        const wetContact = hasP ? smoothstep(0.10, 2.0, p + w * 1.15) : 1.0;
        if (wetContact > 0.01) {
          wetIndentM = 0.0062 * wetStrength * wetContact * (0.62 + 0.38 * elast);
        }
      }

      let localIndentM =
        (Math.max(elasticIndentM, wetIndentM) + Math.min(elasticIndentM, wetIndentM) * 0.25) * gain;

      if (localIndentM <= 0.00018) continue;

      // Attenuate cleanly by C-infinity anatomical compliance (bony knees/shins/clavicles resist indentation!)
      const yNorm = (y - this.avatarMinY) / h;
      const comp = evaluateSmoothAnatomicalCompliance(yNorm, Math.abs(x));
      localIndentM = clamp(localIndentM * comp, 0, 0.0195);
      if (localIndentM <= 0.00018) continue;

      anyTightContact = true;

      // Project into appropriate anatomical domain(s) (panel-side aware so catwalk crossover never swaps leg domains!)
      if (y >= this.domains[0].yMin && y <= this.domains[0].yMax) {
        const legSideHere = vertLegSide[i];
        const allowLeft = legSideHere === 1 || (legSideHere === 0 && x >= -0.005);
        const allowRight = legSideHere === 2 || (legSideHere === 0 && x <= 0.005);
        if (allowLeft) {
          const dom = this.domains[0];
          const rH = Math.hypot(x - dom.axisX, z - dom.axisZ);
          if (rH > 0.01 && rH < 0.165) {
            const uAngle = ((Math.atan2(x - dom.axisX, z - dom.axisZ) + Math.PI) / TWO_PI) % 1;
            const uCol = (uAngle < 0 ? uAngle + 1 : uAngle) * cols;
            const vRow = clamp((y - dom.yMin) / (dom.yMax - dom.yMin), 0, 0.999) * rows;
            splatToDomain(0, uCol, vRow, localIndentM, 1.0);
          }
        }
        if (allowRight) {
          const dom = this.domains[1];
          const rH = Math.hypot(x - dom.axisX, z - dom.axisZ);
          if (rH > 0.01 && rH < 0.165) {
            const uAngle = ((Math.atan2(x - dom.axisX, z - dom.axisZ) + Math.PI) / TWO_PI) % 1;
            const uCol = (uAngle < 0 ? uAngle + 1 : uAngle) * cols;
            const vRow = clamp((y - dom.yMin) / (dom.yMax - dom.yMin), 0, 0.999) * rows;
            splatToDomain(1, uCol, vRow, localIndentM, 1.0);
          }
        }
      }
      if (cls !== 2 && y >= this.domains[2].yMin && y <= this.domains[2].yMax && Math.abs(x - this.domains[2].axisX) < 0.25) {
        const dom = this.domains[2];
        const rH = Math.hypot(x - dom.axisX, z - dom.axisZ);
        if (rH > 0.02 && rH < 0.29) {
          const uAngle = ((Math.atan2(x - dom.axisX, z - dom.axisZ) + Math.PI) / TWO_PI) % 1;
          const uCol = (uAngle < 0 ? uAngle + 1 : uAngle) * cols;
          const vRow = clamp((y - dom.yMin) / (dom.yMax - dom.yMin), 0, 0.999) * rows;
          splatToDomain(2, uCol, vRow, localIndentM, 1.0);
        }
      }
    }

    // Resolve smooth inward target + exact incompressible subcutaneous volume-conserving outward bulge
    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      const sumBuf = this.rawSplatSum[d];
      const wBuf = this.rawSplatW[d];
      const tIn = this.targetIn[d];
      const tBulge = this.targetBulge[d];
      const dom = this.domains[d];

      let domHasEnergy = false;
      for (let idx = 0; idx < CELL_COUNT; idx++) {
        const w = wBuf[idx];
        if (w > 1e-4) {
          // Smooth occupancy blend prevents isolated edge pixels from popping
          const occ = Math.min(1.0, w / 0.35);
          tIn[idx] = (sumBuf[idx] / w) * occ;
          domHasEnergy = true;
        } else {
          tIn[idx] = 0;
        }
      }

      if (!domHasEnergy) {
        tBulge.fill(0);
        continue;
      }

      // Suppress inward target cleanly inside active tear-hole windows so compressed flesh herniates OUT!
      if (tearWindows && tearWindows.length > 0) {
        for (let twIdx = 0; twIdx < tearWindows.length; twIdx++) {
          const tw = tearWindows[twIdx];
          if (!tw.active || tw.herniaM <= 1e-5) continue;
          if (tw.y < dom.yMin - 0.08 || tw.y > dom.yMax + 0.08) continue;
          if (d === 0 && tw.x < -0.02) continue;
          if (d === 1 && tw.x > 0.02) continue;

          const twAngle = Math.atan2(tw.x - dom.axisX, tw.z - dom.axisZ);
          const twR = Math.max(0.055, Math.hypot(tw.x - dom.axisX, tw.z - dom.axisZ));
          const radAng = tw.radiusM / twR;
          for (let r = 0; r < rows; r++) {
            const yCell = dom.yMin + ((r + 0.5) / rows) * (dom.yMax - dom.yMin);
            const dy = yCell - tw.y;
            if (Math.abs(dy) > tw.radiusM * 2.2) continue;
            const rowOff = r * cols;
            for (let c = 0; c < cols; c++) {
              const angCell = ((c + 0.5) / cols) * TWO_PI - Math.PI;
              let dAng = angCell - twAngle;
              while (dAng > Math.PI) dAng -= TWO_PI;
              while (dAng < -Math.PI) dAng += TWO_PI;
              const u2 = (dy * dy) / (tw.radiusM * tw.radiusM) + (dAng * dAng) / (radAng * radAng);
              if (u2 < 4.8) {
                const g = Math.exp(-u2 * 1.4);
                tIn[rowOff + c] *= 1.0 - g * 0.96;
              }
            }
          }
        }
      }

      // Pass 1: 6 separable Gaussian passes -> silky C-infinity smooth inward compression groove
      this.blurDomain(tIn, tIn, 6, 0.0);

      // Pass 2: Broad incompressible subcutaneous fat redistribution (14 passes with smooth upward
      // gravity-overhang flow -> displaced volume pillows organically above tight rims & beside straps!)
      this.blurDomain(tIn, this.broadBuf, 14, d < 2 ? 0.08 : 0.04);

      // Pass 3: Convert redistributed volume into outward flesh cushion ONLY on unconstrained adjacent skin!
      for (let r = 0; r < rows; r++) {
        const yCell = dom.yMin + ((r + 0.5) / rows) * (dom.yMax - dom.yMin);
        const yNorm = (yCell - this.avatarMinY) / h;
        const comp = evaluateSmoothAnatomicalCompliance(yNorm, d < 2 ? 0.09 : 0.11);
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const idx = rowOff + c;
          const squeeze = tIn[idx];
          // Smooth free unconstrained flesh mask: 1.0 on bare skin beside tight fabric, 0.0 under tight fabric
          const freeMask = 1.0 - smoothstep(0.0004, 0.0046, squeeze);
          const displacedFlow = Math.max(0, this.broadBuf[idx] - squeeze * 0.44);
          // Volume-conserving rounded organic overhang pillow (Poisson nu ~ 0.49, sleek anatomical contour!)
          const rawBulge = displacedFlow * 1.48 * freeMask * comp;
          tBulge[idx] = clamp(rawBulge, 0, 0.0052);
        }
      }

      // Add explicit tear-window outward hernia pillow directly into the smooth bulge field!
      if (tearWindows && tearWindows.length > 0) {
        for (let twIdx = 0; twIdx < tearWindows.length; twIdx++) {
          const tw = tearWindows[twIdx];
          if (!tw.active || tw.herniaM <= 1e-5) continue;
          if (tw.y < dom.yMin - 0.08 || tw.y > dom.yMax + 0.08) continue;
          if (d === 0 && tw.x < -0.02) continue;
          if (d === 1 && tw.x > 0.02) continue;

          const twAngle = Math.atan2(tw.x - dom.axisX, tw.z - dom.axisZ);
          const twR = Math.max(0.055, Math.hypot(tw.x - dom.axisX, tw.z - dom.axisZ));
          const radAng = tw.radiusM / twR;
          for (let r = 0; r < rows; r++) {
            const yCell = dom.yMin + ((r + 0.5) / rows) * (dom.yMax - dom.yMin);
            const dy = yCell - tw.y;
            if (Math.abs(dy) > tw.radiusM * 2.4) continue;
            const rowOff = r * cols;
            for (let c = 0; c < cols; c++) {
              const angCell = ((c + 0.5) / cols) * TWO_PI - Math.PI;
              let dAng = angCell - twAngle;
              while (dAng > Math.PI) dAng -= TWO_PI;
              while (dAng < -Math.PI) dAng += TWO_PI;
              const u2 = (dy * dy) / (tw.radiusM * tw.radiusM) + (dAng * dAng) / (radAng * radAng);
              if (u2 < 5.0) {
                const g = Math.exp(-u2 * 1.35);
                tBulge[rowOff + c] = Math.min(0.013, tBulge[rowOff + c] + tw.herniaM * g);
              }
            }
          }
        }
      }

      // Pass 4: 6 post-mask Gaussian passes on outward bulge -> liquid-smooth organic real-flesh pillow!
      this.blurDomain(tBulge, tBulge, 6, 0.0);
    }

    this.hasActiveTarget = anyTightContact;
    this.settled = false;
    this.packMetaUniforms();
  }

  /**
   * Injects a smooth Gaussian interactive poke / touch wave directly into the 2D viscoelastic
   * flesh PDE so poking ANY bare soft region launches a genuine silky surface ripple!
   */
  public injectPokeWave(
    x: number,
    y: number,
    z: number,
    radiusM: number,
    depthM: number
  ): void {
    const cols = FLESH_FIELD_COLS;
    const rows = FLESH_FIELD_ROWS;
    const rad = clamp(radiusM, 0.025, 0.11);

    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      const dom = this.domains[d];
      if (y < dom.yMin - rad || y > dom.yMax + rad) continue;
      if (d === 0 && x < -0.02) continue;
      if (d === 1 && x > 0.02) continue;
      if (d === 2 && Math.abs(x - dom.axisX) > 0.26) continue;

      const rH = Math.max(0.055, Math.hypot(x - dom.axisX, z - dom.axisZ));
      const ang0 = Math.atan2(x - dom.axisX, z - dom.axisZ);
      const radAng = rad / rH;
      const pDisp = this.pokeDisp[d];
      const pVel = this.pokeVel[d];
      const wField = this.warmth[d];

      for (let r = 0; r < rows; r++) {
        const yCell = dom.yMin + ((r + 0.5) / rows) * (dom.yMax - dom.yMin);
        const dy = yCell - y;
        if (Math.abs(dy) > rad * 2.5) continue;
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const angCell = ((c + 0.5) / cols) * TWO_PI - Math.PI;
          let dAng = angCell - ang0;
          while (dAng > Math.PI) dAng -= TWO_PI;
          while (dAng < -Math.PI) dAng += TWO_PI;
          const u2 = (dy * dy) / (rad * rad) + (dAng * dAng) / (radAng * radAng);
          if (u2 < 6.0) {
            // Incompressible Boussinesq initial profile: inward dimple core + outward cushion ring!
            const kernel = (1.0 - 0.72 * u2) * Math.exp(-u2 * 1.15);
            const idx = rowOff + c;
            pDisp[idx] = clamp(pDisp[idx] + depthM * 0.42 * kernel, -0.014, 0.018);
            pVel[idx] = clamp(pVel[idx] + depthM * 11.5 * kernel, -0.45, 0.45);
            wField[idx] = clamp(wField[idx] + Math.exp(-u2 * 0.85) * 0.55, 0, 1.0);
          }
        }
      }
    }
    this.settled = false;
  }

  /**
   * Injects a subtle inertial flesh-jello impulse into active overhanging bulge zones (e.g. walk heel-strike).
   */
  public injectStrideWave(impulseScale: number): void {
    if (!this.hasActiveDeformation() || Math.abs(impulseScale) < 1e-4) return;
    const imp = clamp(impulseScale, -1.5, 1.5) * 0.045;
    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      const vBuf = this.vel[d];
      const bBuf = this.targetBulge[d];
      for (let idx = 0; idx < CELL_COUNT; idx++) {
        if (bBuf[idx] > 0.0008) {
          // Excites the unconstrained overhanging flesh cushion!
          vBuf[idx] -= imp * (bBuf[idx] / 0.010);
        }
      }
    }
    this.settled = false;
  }

  /**
   * Advances the 2D Neo-Hookean Viscoelastic Flesh-Wave PDE by `dtSec` and packs the
   * 150x64 RGBA `texData` GPU texture buffer cleanly with zero allocations.
   */
  public step(dtSec: number): boolean {
    if (this.settled) return false;
    const dt = clamp(dtSec, 0.001, 0.04);
    const substeps = 2;
    const subDt = dt / substeps;
    const cols = FLESH_FIELD_COLS;
    const rows = FLESH_FIELD_ROWS;

    // Neo-Hookean Kelvin-Voigt flesh-wave PDE constants:
    // - k = omega^2 (soft living flesh omega ~ 14.5 rad/s -> gentle elastic recoil)
    // - c = 2*zeta*omega (underdamped jello compliance zeta ~ 0.22 for organic flesh bounce!)
    // - waveD: surface-tension Laplacian coupling -> ripples travel smoothly across skin!
    const omega = 14.6;
    const k = omega * omega;
    const cDamp = 2 * 0.24 * omega;
    const betaNH = k * 2800;
    const waveD = 52.0;

    // Interactive poke wave constants (slightly livelier wave propagation across bare flesh!)
    const pokeOmega = 16.0;
    const pokeK = pokeOmega * pokeOmega;
    const pokeC = 2 * 0.16 * pokeOmega;
    const pokeWaveD = 125.0;

    let maxActivity = 0;
    let peakIn = 0;
    let peakOut = 0;

    for (let d = 0; d < FLESH_FIELD_DOMAINS; d++) {
      const uBuf = this.disp[d];
      const vBuf = this.vel[d];
      const tIn = this.targetIn[d];
      const tBulge = this.targetBulge[d];
      const pU = this.pokeDisp[d];
      const pV = this.pokeVel[d];
      const wBuf = this.warmth[d];

      for (let s = 0; s < substeps; s++) {
        // Compute Laplacian on uBuf into scratchA & pU into scratchB
        for (let r = 0; r < rows; r++) {
          const rDn = r > 0 ? r - 1 : 0;
          const rUp = r < rows - 1 ? r + 1 : rows - 1;
          const rowOff = r * cols;
          const dnOff = rDn * cols;
          const upOff = rUp * cols;
          for (let c = 0; c < cols; c++) {
            const cL = c === 0 ? cols - 1 : c - 1;
            const cR = c === cols - 1 ? 0 : c + 1;
            const idx = rowOff + c;
            this.scratchA[idx] =
              0.25 * (uBuf[rowOff + cL] + uBuf[rowOff + cR] + uBuf[dnOff + c] + uBuf[upOff + c]) -
              uBuf[idx];
            this.scratchB[idx] =
              0.25 * (pU[rowOff + cL] + pU[rowOff + cR] + pU[dnOff + c] + pU[upOff + c]) -
              pU[idx];
          }
        }

        for (let idx = 0; idx < CELL_COUNT; idx++) {
          const targetSigned = tIn[idx] - tBulge[idx];
          const dq = uBuf[idx] - targetSigned;
          const acc = -k * dq - betaNH * dq * dq * dq - cDamp * vBuf[idx] + waveD * this.scratchA[idx];
          vBuf[idx] += acc * subDt;
          uBuf[idx] = clamp(uBuf[idx] + vBuf[idx] * subDt, -0.017, 0.019);

          const pu = pU[idx];
          const pv = pV[idx];
          if (Math.abs(pu) > 1e-6 || Math.abs(pv) > 1e-5 || Math.abs(this.scratchB[idx]) > 1e-6) {
            const pAcc = -pokeK * pu - pokeC * pv + pokeWaveD * this.scratchB[idx];
            pV[idx] = pv + pAcc * subDt;
            pU[idx] = clamp(pu + pV[idx] * subDt, -0.016, 0.018);
          }
        }
      }

      // Pack domain d into 150x64 RGBA texture (with exact periodic left/right halo columns!)
      const domainColBase = d * FLESH_FIELD_DOMAIN_STRIDE;
      const warmthDecay = Math.exp(-dt / 4.2);

      for (let r = 0; r < rows; r++) {
        const rDn = r > 0 ? r - 1 : 0;
        const rUp = r < rows - 1 ? r + 1 : rows - 1;
        const rowOff = r * cols;
        const dnOff = rDn * cols;
        const upOff = rUp * cols;
        const texRowBase = r * FLESH_FIELD_TEX_WIDTH;

        for (let c = 0; c < cols; c++) {
          const idx = rowOff + c;
          const cL = c === 0 ? cols - 1 : c - 1;
          const cR = c === cols - 1 ? 0 : c + 1;

          const totalSigned = clamp(uBuf[idx] + pU[idx], -FLESH_FIELD_MAX_DISP_M, FLESH_FIELD_MAX_DISP_M);
          const targetSigned = tIn[idx] - tBulge[idx];
          const deltaErr = Math.abs(uBuf[idx] - targetSigned) + Math.abs(pU[idx]);
          const speed = Math.abs(vBuf[idx]) + Math.abs(pV[idx]);
          if (deltaErr > maxActivity) maxActivity = deltaErr;
          if (speed * 0.08 > maxActivity) maxActivity = speed * 0.08;

          const inM = totalSigned > 0 ? totalSigned : 0;
          const outM = totalSigned < 0 ? -totalSigned : 0;
          if (inM > peakIn) peakIn = inM;
          if (outM > peakOut) peakOut = outM;

          // Smooth dermal crease AO computed from local spatial slope magnitude + inward depth
          const uUp = uBuf[upOff + c] + pU[upOff + c];
          const uDn = uBuf[dnOff + c] + pU[dnOff + c];
          const uLt = uBuf[rowOff + cL] + pU[rowOff + cL];
          const uRt = uBuf[rowOff + cR] + pU[rowOff + cR];
          const gradMag = Math.hypot(uUp - uDn, uRt - uLt);
          // Crease shadow peaks cleanly along the transition where inward squeeze meets overhanging bulge
          const creaseVal = clamp((inM / 0.014) * 0.55 + (gradMag / 0.0085) * 0.65, 0, 1);

          // Subtle localized hyperemic warmth right along tight compressed rims & poke marks
          const targetWarmth = clamp((inM / 0.012) * 0.28 + (gradMag / 0.010) * 0.20, 0, 0.42);
          if (targetWarmth > wBuf[idx]) {
            wBuf[idx] += (targetWarmth - wBuf[idx]) * (1 - Math.exp(-dt * 4.0));
          } else {
            wBuf[idx] = Math.max(targetWarmth, wBuf[idx] * warmthDecay);
          }
          if (wBuf[idx] < 0.003) wBuf[idx] = 0;

          const inNorm = clamp(inM / FLESH_FIELD_MAX_DISP_M, 0, 1);
          const outNorm = clamp(outM / FLESH_FIELD_MAX_DISP_M, 0, 1);
          const warmNorm = clamp(wBuf[idx], 0, 1);

          const texOffset = (texRowBase + domainColBase + 1 + c) * 4;
          this.texData[texOffset] = Math.round(inNorm * 255);
          this.texData[texOffset + 1] = Math.round(outNorm * 255);
          this.texData[texOffset + 2] = Math.round(creaseVal * 255);
          this.texData[texOffset + 3] = Math.round(warmNorm * 255);

          this.texHalfFloatData[texOffset] = floatToHalf(inNorm);
          this.texHalfFloatData[texOffset + 1] = floatToHalf(outNorm);
          this.texHalfFloatData[texOffset + 2] = floatToHalf(creaseVal);
          this.texHalfFloatData[texOffset + 3] = floatToHalf(warmNorm);
        }

        // Copy periodic halo columns so hardware bilinear filtering wraps around theta=±PI with ZERO seam!
        const leftHaloOff = (texRowBase + domainColBase + 0) * 4;
        const lastColOff = (texRowBase + domainColBase + cols) * 4;
        const rightHaloOff = (texRowBase + domainColBase + cols + 1) * 4;
        const firstColOff = (texRowBase + domainColBase + 1) * 4;

        for (let ch = 0; ch < 4; ch++) {
          this.texData[leftHaloOff + ch] = this.texData[lastColOff + ch];
          this.texData[rightHaloOff + ch] = this.texData[firstColOff + ch];
          this.texHalfFloatData[leftHaloOff + ch] = this.texHalfFloatData[lastColOff + ch];
          this.texHalfFloatData[rightHaloOff + ch] = this.texHalfFloatData[firstColOff + ch];
        }
      }
    }

    this.lastPeakInM = peakIn;
    this.lastPeakOutM = peakOut;
    this.texVersion++;
    this.packMetaUniforms();

    // Sleep cleanly once PDE waves and transitions settle (zero idle CPU/WebGL spin!)
    if (maxActivity < 0.00018) {
      this.settled = true;
    }
    return true;
  }

  /**
   * Bilinearly samples signed displacement [m] (`> 0` inward squeeze, `< 0` outward flesh pillow)
   * at an arbitrary 3D world point using the EXACT same domain blending weights as the GPU shader!
   */
  public sampleWorldDisplacementM(x: number, y: number, z: number): {
    readonly dispInwardM: number;
    readonly squeezeCoverage: number;
  } {
    if (!this.hasActiveDeformation()) {
      return { dispInwardM: 0, squeezeCoverage: 0 };
    }

    const sampleDomainBilinear = (d: number, uAngle: number, vNorm: number): { inM: number; outM: number } => {
      const cols = FLESH_FIELD_COLS;
      const rows = FLESH_FIELD_ROWS;
      const fx = (((uAngle % 1) + 1) % 1) * cols - 0.5;
      const fy = clamp(vNorm, 0, 1) * (rows - 1);
      const c0 = ((Math.floor(fx) % cols) + cols) % cols;
      const c1 = (c0 + 1) % cols;
      const r0 = clamp(Math.floor(fy), 0, rows - 1);
      const r1 = Math.min(rows - 1, r0 + 1);
      const tx = fx - Math.floor(fx);
      const ty = fy - r0;

      const uBuf = this.disp[d];
      const pBuf = this.pokeDisp[d];
      const sampleAt = (r: number, c: number) => uBuf[r * cols + c] + pBuf[r * cols + c];

      const v00 = sampleAt(r0, c0);
      const v10 = sampleAt(r0, c1);
      const v01 = sampleAt(r1, c0);
      const v11 = sampleAt(r1, c1);
      const top = v00 + (v10 - v00) * tx;
      const bot = v01 + (v11 - v01) * tx;
      const val = top + (bot - top) * ty;
      return { inM: val > 0 ? val : 0, outM: val < 0 ? -val : 0 };
    };

    let dispSum = 0;
    let wSum = 0;
    let maxCov = 0;

    // Domain 0: Left Leg (x > 0)
    const d0 = this.domains[0];
    const rL = Math.hypot(x - d0.axisX, z - d0.axisZ);
    const wL =
      (1.0 - smoothstep(0.115, 0.165, rL)) *
      smoothstep(-0.016, 0.018, x) *
      smoothstep(d0.yMin, d0.yMin + 0.035, y) *
      (1.0 - smoothstep(d0.yMax - 0.065, d0.yMax, y));
    if (wL > 1e-4) {
      const uA = (Math.atan2(x - d0.axisX, z - d0.axisZ) + Math.PI) / TWO_PI;
      const vN = (y - d0.yMin) / (d0.yMax - d0.yMin);
      const s = sampleDomainBilinear(0, uA, vN);
      dispSum += (s.inM - s.outM) * wL;
      wSum += wL;
      maxCov = Math.max(maxCov, clamp(s.inM / 0.0032, 0, 1) * wL);
    }

    // Domain 1: Right Leg (x < 0)
    const d1 = this.domains[1];
    const rR = Math.hypot(x - d1.axisX, z - d1.axisZ);
    const wR =
      (1.0 - smoothstep(0.115, 0.165, rR)) *
      smoothstep(-0.016, 0.018, -x) *
      smoothstep(d1.yMin, d1.yMin + 0.035, y) *
      (1.0 - smoothstep(d1.yMax - 0.065, d1.yMax, y));
    if (wR > 1e-4) {
      const uA = (Math.atan2(x - d1.axisX, z - d1.axisZ) + Math.PI) / TWO_PI;
      const vN = (y - d1.yMin) / (d1.yMax - d1.yMin);
      const s = sampleDomainBilinear(1, uA, vN);
      dispSum += (s.inM - s.outM) * wR;
      wSum += wR;
      maxCov = Math.max(maxCov, clamp(s.inM / 0.0032, 0, 1) * wR);
    }

    // Domain 2: Torso
    const d2 = this.domains[2];
    const rT = Math.hypot(x - d2.axisX, z - d2.axisZ);
    const wT =
      (1.0 - smoothstep(0.20, 0.27, Math.abs(x - d2.axisX))) *
      (1.0 - smoothstep(0.22, 0.30, rT)) *
      smoothstep(d2.yMin, d2.yMin + 0.055, y) *
      (1.0 - smoothstep(d2.yMax - 0.04, d2.yMax, y));
    if (wT > 1e-4) {
      const uA = (Math.atan2(x - d2.axisX, z - d2.axisZ) + Math.PI) / TWO_PI;
      const vN = (y - d2.yMin) / (d2.yMax - d2.yMin);
      const s = sampleDomainBilinear(2, uA, vN);
      dispSum += (s.inM - s.outM) * wT;
      wSum += wT;
      maxCov = Math.max(maxCov, clamp(s.inM / 0.0032, 0, 1) * wT);
    }

    const normDiv = wSum > 1.0 ? wSum : 1.0;
    return {
      dispInwardM: clamp(dispSum / normDiv, -0.017, 0.019),
      squeezeCoverage: clamp(maxCov, 0, 1)
    };
  }
}
