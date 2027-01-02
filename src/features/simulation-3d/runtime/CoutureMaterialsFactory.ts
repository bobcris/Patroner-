/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { EXTENDED_SIMULATION_FABRICS } from '../../../engine/fabric/simulation-fabric-library';
import type {
  TextilePrintFinishId,
  TrimHardwareKind
} from '../ports/simulation-ports';
import {
  BUTTON_THREAD_STYLE_CATALOG,
  ZIPPER_STYLE_CATALOG,
  type ButtonThreadStyleId,
  type ZipperStyleId
} from './couture-craft-specs';

export interface FabricVisualStyle {
  readonly baseHex: string;
  readonly weaveHex: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly bumpScale: number;
  readonly pattern: 'plain' | 'twill' | 'satin' | 'denim' | 'knit';
}

export const FABRIC_VISUAL_STYLES: Readonly<Record<string, FabricVisualStyle>> = Object.fromEntries(
  EXTENDED_SIMULATION_FABRICS.map(f => [f.id, f.visual])
);

export interface ProceduralTextileTextures {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
  readonly normal: THREE.CanvasTexture;
  readonly roughnessMap: THREE.CanvasTexture;
  readonly metalnessMap?: THREE.CanvasTexture;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly sheenColorHex: string;
  readonly iridescence: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly envMapIntensity: number;
  readonly bumpScale: number;
  readonly normalStrength: number;
  readonly transparent: boolean;
  readonly opacity: number;
}

type TextileArchetype =
  | 'leather'
  | 'sheer'
  | 'denim'
  | 'rib'
  | 'velvet'
  | 'tweed'
  | 'satin'
  | 'knit'
  | 'twill'
  | 'plain';

function inferTextileArchetype(style: FabricVisualStyle, fabricId?: string): TextileArchetype {
  const id = (fabricId ?? '').toLowerCase();
  if (id.includes('leather') || id.includes('suede') || id.includes('scuba') || id.includes('neoprene')) return 'leather';
  if (id.includes('chiffon') || id.includes('organza') || id.includes('tulle') || id.includes('lace') || id.includes('mesh') || id.includes('voile') || id.includes('hosiery') || id.includes('stocking') || id.includes('nylon')) return 'sheer';
  if (id.includes('denim') || id.includes('selvedge') || style.pattern === 'denim') return 'denim';
  if (id.includes('rib') || id.includes('corduroy')) return 'rib';
  if (id.includes('velvet') || id.includes('velour') || id.includes('fleece') || id.includes('cashmere')) return 'velvet';
  if (id.includes('tweed') || id.includes('boucle') || id.includes('melton') || id.includes('herringbone')) return 'tweed';
  if (id.includes('satin') || id.includes('charmeuse') || id.includes('duchesse') || id.includes('taffeta') || style.pattern === 'satin') return 'satin';
  if (id.includes('knit') || id.includes('jersey') || id.includes('lycra') || id.includes('ponte') || style.pattern === 'knit') return 'knit';
  if (id.includes('twill') || id.includes('gabardine') || id.includes('canvas') || style.pattern === 'twill') return 'twill';
  return 'plain';
}

/**
 * Converts a 512x512 grayscale height/bump canvas into a crisp tangent-space Normal Map
 * via a Sobel filter and derives a matching micro-roughness variation map.
 */
function synthesizeNormalAndRoughnessCanvases(
  bumpCanvas: HTMLCanvasElement,
  strength: number,
  baseRoughness: number
): { readonly normalCanvas: HTMLCanvasElement; readonly roughCanvas: HTMLCanvasElement } {
  const w = bumpCanvas.width;
  const h = bumpCanvas.height;
  const bCtx = bumpCanvas.getContext('2d');
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = w;
  normalCanvas.height = h;
  const nCtx = normalCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d');

  if (!bCtx || !nCtx || !rCtx) {
    return { normalCanvas, roughCanvas };
  }

  const src = bCtx.getImageData(0, 0, w, h).data;
  const normImg = nCtx.createImageData(w, h);
  const nd = normImg.data;
  const roughImg = rCtx.createImageData(w, h);
  const rd = roughImg.data;

  const sample = (x: number, y: number): number => {
    const wx = (x + w) % w;
    const wy = (y + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const c = sample(x, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const o = (y * w + x) * 4;
      nd[o] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nd[o + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nd[o + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nd[o + 3] = 255;

      // Recessed thread valleys have higher roughness; raised yarn crowns catch subtle studio specular
      const microRough = Math.max(0.12, Math.min(0.98, baseRoughness + (0.5 - c) * 0.34));
      const rv = Math.round(microRough * 255);
      rd[o] = rv;
      rd[o + 1] = rv;
      rd[o + 2] = rv;
      rd[o + 3] = 255;
    }
  }

  nCtx.putImageData(normImg, 0, 0);
  rCtx.putImageData(roughImg, 0, 0);
  return { normalCanvas, roughCanvas };
}

/**
 * Generates crisp 512px procedural Albedo + Tangent-Space Normal + Roughness + Micro-Bump CanvasTextures
 * for any combination of fabric archetype and CLO3D couture print / finish shader.
 */
export function createCoutureTextileMaps(
  style: FabricVisualStyle,
  printFinish: TextilePrintFinishId,
  maxAnisotropy: number,
  fabricId?: string
): ProceduralTextileTextures {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  let metalCanvas: HTMLCanvasElement | null = null;
  let mCtx: CanvasRenderingContext2D | null = null;

  const archetype = inferTextileArchetype(style, fabricId);

  const idLower = (fabricId ?? '').toLowerCase();
  let roughness = style.roughness;
  let metalness = style.metalness;
  let sheen = Math.max(0.16, style.sheen);
  let sheenRoughness = style.sheenRoughness;
  let sheenColorHex = '#FFFFFF';
  let iridescence = archetype === 'satin' || archetype === 'sheer' ? 0.34 : 0;
  let clearcoat = archetype === 'satin' ? 0.38 : archetype === 'leather' ? 0.72 : 0;
  let clearcoatRoughness = archetype === 'satin' ? 0.18 : 0.22;
  let envMapIntensity = 1.05;
  let bumpScale = Math.max(0.0045, style.bumpScale * 1.45);
  let normalStrength = 2.8;
  let transparent = false;
  let opacity = 1.0;
  let repeat = 5;

  if (ctx && bCtx) {
    // Base fill
    ctx.fillStyle = style.baseHex;
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    // Authentic CLO3D Fabric Micro-Structure Synthesis (high-contrast relief so every textile is unmistakable!)
    ctx.strokeStyle = style.weaveHex;
    bCtx.strokeStyle = '#DCDCDC';

    if (archetype === 'leather') {
      const isSuede = idLower.includes('suede');
      const isNeoprene = idLower.includes('neoprene') || idLower.includes('scuba');
      repeat = isNeoprene ? 8 : 6;
      if (isSuede) {
        roughness = 0.94;
        clearcoat = 0.0;
        clearcoatRoughness = 0.85;
        sheen = 0.92;
        sheenRoughness = 0.68;
        sheenColorHex = '#EDE1D0';
        envMapIntensity = 0.72;
        normalStrength = 4.2;
        bumpScale = 0.0085;
      } else if (isNeoprene) {
        roughness = 0.34;
        clearcoat = 0.52;
        clearcoatRoughness = 0.26;
        sheen = 0.35;
        sheenRoughness = 0.34;
        envMapIntensity = 1.45;
        normalStrength = 1.8;
        bumpScale = 0.0045;
      } else {
        // Full-grain glossy lambskin/calfskin leather
        roughness = 0.24;
        clearcoat = 0.85;
        clearcoatRoughness = 0.16;
        sheen = 0.38;
        sheenRoughness = 0.24;
        sheenColorHex = '#F0ECE6';
        envMapIntensity = 1.75;
        normalStrength = 5.0;
        bumpScale = 0.013;
      }
      // Full-grain pebbled leather cells with recessed pore channels
      const cells = isNeoprene ? 48 : 34;
      const cellSz = size / cells;
      for (let gy = 0; gy < cells; gy++) {
        for (let gx = 0; gx < cells; gx++) {
          const hash = ((gx * 73856093) ^ (gy * 19349663)) & 255;
          const jx = ((hash % 13) / 13 - 0.5) * cellSz * 0.45;
          const jy = (((hash >> 3) % 13) / 13 - 0.5) * cellSz * 0.45;
          const cx = (gx + 0.5) * cellSz + jx;
          const cy = (gy + 0.5) * cellSz + jy;
          const r = cellSz * (0.42 + (hash % 7) * 0.03);
          const rg = bCtx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
          rg.addColorStop(0, isNeoprene ? '#B0B0B0' : '#F4F4F4');
          rg.addColorStop(0.72, '#9A9A9A');
          rg.addColorStop(1, isNeoprene ? '#626262' : '#242424');
          bCtx.fillStyle = rg;
          bCtx.beginPath();
          bCtx.arc(cx, cy, r, 0, Math.PI * 2);
          bCtx.fill();

          ctx.fillStyle = hash % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.11)';
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (archetype === 'sheer') {
      const isHosiery = idLower.includes('hosiery') || idLower.includes('stocking') || idLower.includes('nylon');
      const isLace = idLower.includes('lace');
      repeat = isHosiery ? 22 : isLace ? 7 : 8;
      if (isHosiery) {
        // Photorealistic 40-denier polyamide/elastane sheer nylon hosiery (silky matte-satin micro-filament sheen, ZERO vinyl plastic glare!)
        iridescence = 0.0;
        clearcoat = 0.0;
        clearcoatRoughness = 0.88;
        roughness = 0.72;
        sheen = 0.48;
        sheenRoughness = 0.56;
        sheenColorHex = '#2A2834';
        envMapIntensity = 0.18;
      } else if (isLace) {
        // Velvety matte-silk Chantilly stretch lace (ZERO vinyl/latex clearcoat glare!)
        iridescence = 0.0;
        clearcoat = 0.0;
        clearcoatRoughness = 0.85;
        roughness = 0.84;
        sheen = 0.28;
        sheenRoughness = 0.68;
        sheenColorHex = '#443E4E';
        envMapIntensity = 0.26;
      } else {
        roughness = 0.26;
        sheen = 1.0;
        sheenRoughness = 0.18;
        sheenColorHex = '#FFFDF9';
        iridescence = 0.48;
        clearcoat = 0.22;
        clearcoatRoughness = 0.24;
        envMapIntensity = 1.45;
      }
      transparent = true;
      opacity = isHosiery
        ? 0.54
        : isLace
          ? 0.86
          : idLower.includes('tulle') || idLower.includes('mesh')
            ? 0.48
            : idLower.includes('chiffon') || idLower.includes('voile')
              ? 0.64
              : 0.72;
      normalStrength = isHosiery ? 0.12 : isLace ? 2.1 : 1.8;

      if (isHosiery) {
        // Ultra-fine 20-denier circular-knit polyamide micro-filaments (silky smooth at mid-distance, crisp micro-knit close up)
        ctx.strokeStyle = style.weaveHex;
        bCtx.strokeStyle = '#D4D4D4';
        ctx.globalAlpha = 0.13;
        ctx.lineWidth = 0.65;
        bCtx.globalAlpha = 0.22;
        bCtx.lineWidth = 0.7;
        for (let p = 0; p < size; p += 3) {
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p, size);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(p, 0);
          bCtx.lineTo(p, size);
          bCtx.stroke();
        }
        ctx.globalAlpha = 0.07;
        bCtx.globalAlpha = 0.11;
        for (let p = 0; p < size; p += 4) {
          ctx.beginPath();
          ctx.moveTo(0, p);
          ctx.lineTo(size, p);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(0, p);
          bCtx.lineTo(size, p);
          bCtx.stroke();
        }
      } else if (isLace) {
        // Procedural Chantilly bobbinet tulle ground + delicate floral medallion lace relief
        ctx.strokeStyle = style.weaveHex;
        bCtx.strokeStyle = '#DCDCDC';
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1.0;
        bCtx.globalAlpha = 0.48;
        bCtx.lineWidth = 1.1;
        for (let p = -size; p < size * 2; p += 10) {
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p + size, size);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(p, size);
          ctx.lineTo(p + size, 0);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(p, 0);
          bCtx.lineTo(p + size, size);
          bCtx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(p, size);
          bCtx.lineTo(p + size, 0);
          bCtx.stroke();
        }
        const cell = 64;
        for (let cy = cell * 0.5; cy < size; cy += cell) {
          for (let cx = cell * 0.5; cx < size; cx += cell) {
            for (let petal = 0; petal < 6; petal++) {
              const a = (petal / 6) * Math.PI * 2;
              const px = cx + Math.cos(a) * 14;
              const py = cy + Math.sin(a) * 14;
              ctx.globalAlpha = 0.56;
              ctx.lineWidth = 2.0;
              ctx.beginPath();
              ctx.arc(px, py, 8, 0, Math.PI * 2);
              ctx.stroke();
              bCtx.globalAlpha = 0.82;
              bCtx.lineWidth = 2.4;
              bCtx.beginPath();
              bCtx.arc(px, py, 8, 0, Math.PI * 2);
              bCtx.stroke();
            }
          }
        }
      } else {
        // Open crisp gauze filament weave
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1.2;
        bCtx.globalAlpha = 0.68;
        bCtx.lineWidth = 1.3;
        for (let p = 0; p < size; p += 6) {
          ctx.beginPath();
          ctx.moveTo(p, 0);
          ctx.lineTo(p, size);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, p);
          ctx.lineTo(size, p);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(p, 0);
          bCtx.lineTo(p, size);
          bCtx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(0, p);
          bCtx.lineTo(size, p);
          bCtx.stroke();
        }
      }
    } else if (archetype === 'denim') {
      repeat = 7.5;
      roughness = 0.90;
      clearcoat = 0;
      sheen = 0.18;
      sheenRoughness = 0.84;
      sheenColorHex = '#A8C3E4';
      envMapIntensity = 0.68;
      normalStrength = 5.2;
      bumpScale = 0.012;

      // High-value modulated slate-indigo base so multiplying by material.color yields authentic deep raw indigo
      ctx.fillStyle = '#7991B4';
      ctx.fillRect(0, 0, size, size);

      // 1. Authentic ring-spun indigo warp yarn slub variations (organic vertical dye depth streaks)
      let seed = 1337;
      const rand = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let x = 0; x < size; x += 2) {
        const slub = rand();
        if (slub > 0.56) {
          ctx.fillStyle = slub > 0.84 ? 'rgba(28, 44, 70, 0.48)' : 'rgba(176, 198, 224, 0.34)';
          const y0 = Math.floor(rand() * size);
          const h0 = 36 + Math.floor(rand() * 145);
          ctx.fillRect(x, y0, 2.0, h0);
          if (y0 + h0 > size) {
            ctx.fillRect(x, 0, 2.0, (y0 + h0) - size);
          }
          bCtx.fillStyle = slub > 0.84 ? '#C8C8C8' : '#969696';
          bCtx.fillRect(x, y0, 2.0, h0);
        }
      }

      // 2. Crisp 3x1 Right-Hand Diagonal Twill Wales (steep ~54° shuttle-loom ridge + carved valley)
      const twillStep = 6;
      for (let i = -size * 2; i < size * 2; i += twillStep) {
        // Deep indigo warp float ridge (3 picks wide)
        ctx.strokeStyle = 'rgba(28, 46, 74, 0.64)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(i, size);
        ctx.lineTo(i + size * 0.72, 0);
        ctx.stroke();

        // Rope-dyed indigo highlight crest along twill edge
        ctx.strokeStyle = 'rgba(196, 214, 236, 0.42)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(i + 1.8, size);
        ctx.lineTo(i + 1.8 + size * 0.72, 0);
        ctx.stroke();

        // High-contrast twill ridge vs recessed valley in bump/normal heightmap
        bCtx.strokeStyle = '#E6E6E6';
        bCtx.lineWidth = 2.8;
        bCtx.beginPath();
        bCtx.moveTo(i, size);
        bCtx.lineTo(i + size * 0.72, 0);
        bCtx.stroke();

        bCtx.strokeStyle = '#323232';
        bCtx.lineWidth = 1.6;
        bCtx.beginPath();
        bCtx.moveTo(i + 3.0, size);
        bCtx.lineTo(i + 3.0 + size * 0.72, 0);
        bCtx.stroke();
      }

      // 3. Unbleached ecru cotton weft peeks (1-in-4 staggered diagonal micro-flecks in twill valleys)
      ctx.fillStyle = '#F7F1E5';
      for (let y = 0; y < size; y += 4) {
        const phase = (y * 3) % 12;
        for (let x = phase; x < size; x += 12) {
          const jitter = rand();
          if (jitter < 0.18) continue;
          ctx.globalAlpha = 0.34 + jitter * 0.38;
          ctx.fillRect(x, y, 1.9, 1.35);
        }
      }

      // 4. Subtle cotton twill micro-grain
      for (let k = 0; k < 2400; k++) {
        const gx = rand() * size;
        const gy = rand() * size;
        ctx.globalAlpha = 0.08 + rand() * 0.09;
        ctx.fillStyle = rand() > 0.5 ? '#2B446B' : '#C8DCF2';
        ctx.fillRect(gx, gy, 1.3, 1.3);
      }
      ctx.globalAlpha = 1.0;
      bCtx.globalAlpha = 1.0;
    } else if (archetype === 'rib') {
      repeat = 7;
      roughness = 0.82;
      sheen = 0.42;
      normalStrength = 4.6;
      bumpScale = 0.012;
      // Deep 2x2 vertical rib-knit channels
      for (let x = 0; x < size; x += 12) {
        ctx.fillStyle = 'rgba(255,255,255,0.11)';
        ctx.fillRect(x, 0, 5, size);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + 6, 0, 5, size);

        bCtx.fillStyle = '#E6E6E6';
        bCtx.fillRect(x, 0, 5, size);
        bCtx.fillStyle = '#2C2C2C';
        bCtx.fillRect(x + 6, 0, 5, size);
      }
      ctx.strokeStyle = style.weaveHex;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.2;
      for (let y = 0; y < size; y += 5) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (archetype === 'velvet') {
      repeat = 5;
      roughness = 0.82;
      clearcoat = 0;
      sheen = 1.0;
      sheenRoughness = 0.36;
      sheenColorHex = '#F7DCE4';
      envMapIntensity = 0.92;
      normalStrength = 3.0;
      bumpScale = 0.0085;
      // Directional crushed pile micro-fibers with luminous grazing rim
      for (let i = 0; i < 10000; i++) {
        const px = (i * 73) % size;
        const py = (i * 197) % size;
        const bright = (i & 1) === 0;
        ctx.fillStyle = bright ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.17)';
        ctx.fillRect(px, py, 2, 5);
        bCtx.fillStyle = bright ? '#CECECE' : '#464646';
        bCtx.fillRect(px, py, 2, 4);
      }
    } else if (archetype === 'tweed') {
      repeat = 5;
      roughness = 0.94;
      clearcoat = 0;
      sheen = 0.28;
      sheenRoughness = 0.85;
      envMapIntensity = 0.72;
      normalStrength = 5.2;
      bumpScale = 0.015;
      // Multi-tone chunky wool tweed basketweave with nubby boucle slubs
      const step = 10;
      for (let p = 0; p < size; p += step) {
        const alt = ((p / step) & 1) === 0;
        ctx.strokeStyle = alt ? style.weaveHex : 'rgba(240, 230, 212, 0.46)';
        ctx.lineWidth = alt ? 3.5 : 2.5;
        ctx.globalAlpha = 0.58;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();

        bCtx.strokeStyle = alt ? '#F2F2F2' : '#303030';
        bCtx.lineWidth = 3.4;
        bCtx.globalAlpha = 0.92;
        bCtx.beginPath();
        bCtx.moveTo(p, 0);
        bCtx.lineTo(p, size);
        bCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, p);
        bCtx.lineTo(size, p);
        bCtx.stroke();
      }
    } else if (archetype === 'twill') {
      repeat = 6;
      roughness = 0.78;
      envMapIntensity = 0.88;
      normalStrength = 3.8;
      bumpScale = 0.0095;
      ctx.lineWidth = 2.8;
      ctx.globalAlpha = 0.42;
      bCtx.lineWidth = 3.0;
      bCtx.globalAlpha = 0.78;
      for (let i = -size; i < size * 2; i += 7) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i + size, size);
        bCtx.stroke();
      }
    } else if (archetype === 'satin') {
      repeat = 6;
      roughness = Math.min(0.18, style.roughness);
      sheen = 1.0;
      sheenRoughness = 0.14;
      sheenColorHex = '#FFFDF7';
      clearcoat = 0.55;
      clearcoatRoughness = 0.16;
      iridescence = 0.44;
      envMapIntensity = 1.85;
      normalStrength = 1.3;
      // Liquid silk charmeuse micro-filament sheen streaks
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.4;
      bCtx.globalAlpha = 0.34;
      bCtx.lineWidth = 1.2;
      for (let x = 0; x < size; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, 0);
        bCtx.lineTo(x, size);
        bCtx.stroke();
      }
    } else if (archetype === 'knit') {
      const isLycra = idLower.includes('lycra') || idLower.includes('spandex');
      repeat = 7;
      roughness = isLycra ? 0.30 : 0.80;
      clearcoat = isLycra ? 0.38 : 0;
      clearcoatRoughness = 0.24;
      sheen = isLycra ? 0.65 : 0.34;
      envMapIntensity = isLycra ? 1.48 : 0.86;
      normalStrength = isLycra ? 2.2 : 3.6;
      bumpScale = isLycra ? 0.0055 : 0.009;
      // Interlocking jersey/ponte/lycra V-wales
      ctx.globalAlpha = isLycra ? 0.24 : 0.38;
      ctx.lineWidth = 1.8;
      bCtx.globalAlpha = isLycra ? 0.45 : 0.72;
      bCtx.lineWidth = 2.0;
      for (let x = 0; x < size; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, 0);
        bCtx.lineTo(x, size);
        bCtx.stroke();
      }
      ctx.globalAlpha = 0.20;
      bCtx.globalAlpha = 0.44;
      for (let y = 0; y < size; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, y);
        bCtx.lineTo(size, y);
        bCtx.stroke();
      }
    } else {
      // Plain / Crepe / Organic Linen slub yarns with pronounced over-under texture
      const isLinen = style.bumpScale > 0.0055 || (fabricId ?? '').includes('linen');
      normalStrength = isLinen ? 3.8 : 2.8;
      bumpScale = isLinen ? 0.0095 : 0.0065;
      ctx.globalAlpha = isLinen ? 0.38 : 0.28;
      ctx.lineWidth = isLinen ? 2.0 : 1.5;
      bCtx.globalAlpha = isLinen ? 0.72 : 0.58;
      bCtx.lineWidth = isLinen ? 2.0 : 1.5;
      const step = isLinen ? 8 : 6;
      for (let p = 0; p < size; p += step) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(p, 0);
        bCtx.lineTo(p, size);
        bCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, p);
        bCtx.lineTo(size, p);
        bCtx.stroke();
      }
    }
    ctx.globalAlpha = 1.0;
    bCtx.globalAlpha = 1.0;

    // Couture Print & Finish Overlays
    if (printFinish === 'houndstooth') {
      repeat = 6;
      const cell = 64;
      ctx.fillStyle = '#F2ECE1';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#1D1B1A';
      for (let y = 0; y < size; y += cell) {
        for (let x = 0; x < size; x += cell) {
          const half = cell / 2;
          ctx.fillRect(x, y, half, half);
          ctx.beginPath();
          ctx.moveTo(x + half, y);
          ctx.lineTo(x + cell, y);
          ctx.lineTo(x + half, y + half);
          ctx.closePath();
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(x, y + half);
          ctx.lineTo(x + half, y + half);
          ctx.lineTo(x, y + cell);
          ctx.closePath();
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(x + half, y + half);
          ctx.lineTo(x + cell, y + half);
          ctx.lineTo(x + cell, y + cell);
          ctx.closePath();
          ctx.fill();
        }
      }
      roughness = 0.82;
      bumpScale = 0.0065;
    } else if (printFinish === 'pinstripe') {
      repeat = 5;
      ctx.fillStyle = '#1C222D';
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = '#E5E0D5';
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.82;
      for (let x = 16; x < size; x += 36) {
        ctx.setLineDash([7, 3]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1.0;
      roughness = 0.78;
      sheen = 0.28;
    } else if (printFinish === 'tartan') {
      repeat = 4;
      ctx.fillStyle = '#1F3A32';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(26, 40, 68, 0.75)';
      ctx.fillRect(0, 110, size, 120);
      ctx.fillRect(110, 0, 120, size);
      ctx.fillStyle = 'rgba(155, 36, 42, 0.82)';
      ctx.fillRect(0, 290, size, 32);
      ctx.fillRect(290, 0, 32, size);
      ctx.fillStyle = 'rgba(218, 178, 86, 0.9)';
      ctx.fillRect(0, 166, size, 8);
      ctx.fillRect(166, 0, 8, size);
      roughness = 0.84;
      bumpScale = 0.006;
    } else if (printFinish === 'velvet') {
      repeat = 4;
      ctx.fillStyle = '#581B2E';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 6000; i++) {
        const px = (i * 73) % size;
        const py = (i * 197) % size;
        const bright = (i & 1) === 0;
        ctx.fillStyle = bright ? 'rgba(130, 44, 72, 0.18)' : 'rgba(34, 8, 16, 0.2)';
        ctx.fillRect(px, py, 2, 4);
        bCtx.fillStyle = bright ? '#B4B4B4' : '#585858';
        bCtx.fillRect(px, py, 2, 3);
      }
      roughness = 0.72;
      sheen = 1.0;
      sheenRoughness = 0.22;
      bumpScale = 0.0065;
    } else if (printFinish === 'metallic-lame') {
      repeat = 6;
      ctx.fillStyle = '#D9B872';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < size; i += 4) {
        const phase = Math.sin((i / size) * Math.PI * 16);
        ctx.strokeStyle = phase > 0 ? 'rgba(255, 244, 214, 0.32)' : 'rgba(148, 112, 46, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, size);
        ctx.stroke();

        bCtx.strokeStyle = phase > 0 ? '#BEBEBE' : '#585858';
        bCtx.lineWidth = 1.2;
        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i, size);
        bCtx.stroke();
      }
      for (let y = 0; y < size; y += 8) {
        ctx.strokeStyle = 'rgba(255, 240, 200, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      roughness = 0.24;
      metalness = 0.84;
      sheen = 0.65;
      sheenRoughness = 0.18;
      iridescence = 0.58;
      clearcoat = 0.34;
      bumpScale = 0.0038;
    } else if (printFinish === 'silk-organza') {
      repeat = 6;
      ctx.fillStyle = '#ECE6DC';
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      for (let p = 0; p < size; p += 5) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
      roughness = 0.34;
      sheen = 0.92;
      sheenRoughness = 0.25;
      iridescence = 0.42;
      transparent = true;
      opacity = 0.62;
      bumpScale = 0.0025;
    } else if (printFinish === 'quilted-puffer') {
      repeat = 4;
      ctx.fillStyle = '#2B313B';
      ctx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#D8D8D8';
      bCtx.fillRect(0, 0, size, size);

      const step = 128;
      ctx.strokeStyle = 'rgba(15, 18, 24, 0.72)';
      ctx.lineWidth = 4;
      bCtx.strokeStyle = '#202020';
      bCtx.lineWidth = 14;
      for (let i = -size; i <= size * 2; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(i, size);
        ctx.lineTo(i + size, 0);
        ctx.stroke();

        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i + size, size);
        bCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(i, size);
        bCtx.lineTo(i + size, 0);
        bCtx.stroke();
      }
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const rg = bCtx.createRadialGradient(x + step / 2, y + step / 2, 4, x + step / 2, y + step / 2, step * 0.45);
          rg.addColorStop(0, '#FFFFFF');
          rg.addColorStop(1, '#707070');
          bCtx.fillStyle = rg;
          bCtx.beginPath();
          bCtx.arc(x + step / 2, y + step / 2, step * 0.36, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
      roughness = 0.38;
      metalness = 0.12;
      sheen = 0.55;
      clearcoat = 0.28;
      bumpScale = 0.015;
      normalStrength = 4.2;
    }

    // Authentic Algerian Haute Couture Embroidery & Brocade PBR Synthesis
    // Automatically triggers on `fetla-medjboud-velvet` / `brocade-silk-damask` OR when user selects the printFinish tile!
    const useAlgerianFetla =
      printFinish === 'algerian-fetla' ||
      (printFinish === 'solid' && idLower.includes('fetla'));
    const useRoyalBrocade =
      printFinish === 'royal-brocade' ||
      (printFinish === 'solid' && idLower.includes('brocade'));

    if (useAlgerianFetla) {
      repeat = 1.8;
      metalCanvas = document.createElement('canvas');
      metalCanvas.width = size;
      metalCanvas.height = size;
      mCtx = metalCanvas.getContext('2d');

      // Deep plush royal Qatifa velvet ground (deep emerald if default/fetla, otherwise respect selected textile's base hue!)
      const velvetBase = printFinish === 'algerian-fetla' && !idLower.includes('qatifa') && !idLower.includes('velvet')
        ? '#072219'
        : idLower.includes('fetla')
          ? '#072219'
          : style.baseHex;
      ctx.fillStyle = velvetBase;
      ctx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#565656';
      bCtx.fillRect(0, 0, size, size);
      if (mCtx) {
        mCtx.fillStyle = '#050505'; // Matte velvet base = 0.02 metalness
        mCtx.fillRect(0, 0, size, size);
      }

      // Plush directional velvet pile grain
      for (let i = 0; i < 4200; i++) {
        const px = (i * 89) % size;
        const py = (i * 193) % size;
        const hi = (i & 1) === 0;
        ctx.fillStyle = hi ? 'rgba(255, 245, 220, 0.045)' : 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(px, py, 2, 4);
        bCtx.fillStyle = hi ? '#6C6C6C' : '#444444';
        bCtx.fillRect(px, py, 2, 3);
      }

      // Helper to stroke simultaneously onto Albedo (24k Gold), Bump (raised couched thread), and Metalness (0.94 gold)
      const strokeGold = (
        drawPath: (c: CanvasRenderingContext2D) => void,
        width: number,
        albedoColor = '#E7C46A',
        bumpVal = '#F2F2F2',
        metalVal = '#EEEEE0'
      ) => {
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 14, 4, 0.58)';
        ctx.lineWidth = width + 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        drawPath(ctx);
        ctx.stroke();

        ctx.strokeStyle = albedoColor;
        ctx.lineWidth = width;
        ctx.beginPath();
        drawPath(ctx);
        ctx.stroke();

        // Fine bright highlight along crown of twisted Fetla gold cord
        ctx.strokeStyle = '#FFF0B8';
        ctx.lineWidth = Math.max(1.0, width * 0.34);
        ctx.beginPath();
        drawPath(ctx);
        ctx.stroke();
        ctx.restore();

        bCtx.save();
        bCtx.strokeStyle = bumpVal;
        bCtx.lineWidth = width + 1.5;
        bCtx.lineCap = 'round';
        bCtx.lineJoin = 'round';
        bCtx.beginPath();
        drawPath(bCtx);
        bCtx.stroke();
        bCtx.restore();

        if (mCtx) {
          mCtx.save();
          mCtx.strokeStyle = metalVal;
          mCtx.lineWidth = width + 1.0;
          mCtx.lineCap = 'round';
          mCtx.lineJoin = 'round';
          mCtx.beginPath();
          drawPath(mCtx);
          mCtx.stroke();
          mCtx.restore();
        }
      };

      const fillGoldLeaf = (
        cx: number,
        cy: number,
        rx: number,
        ry: number,
        angle: number,
        col = '#DFB654'
      ) => {
        const drawOn = (c: CanvasRenderingContext2D, fill: string) => {
          c.save();
          c.translate(cx, cy);
          c.rotate(angle);
          c.fillStyle = fill;
          c.beginPath();
          c.moveTo(0, -ry);
          c.bezierCurveTo(rx * 1.15, -ry * 0.45, rx * 1.15, ry * 0.45, 0, ry);
          c.bezierCurveTo(-rx * 1.15, ry * 0.45, -rx * 1.15, -ry * 0.45, 0, -ry);
          c.closePath();
          c.fill();
          c.restore();
        };
        drawOn(ctx, col);
        drawOn(bCtx, '#ECECEC');
        if (mCtx) drawOn(mCtx, '#EAEAEA');
        // Central gold rib highlight
        strokeGold(c => {
          c.moveTo(cx - Math.sin(angle) * ry * 0.65, cy + Math.cos(angle) * ry * 0.65);
          c.lineTo(cx + Math.sin(angle) * ry * 0.65, cy - Math.cos(angle) * ry * 0.65);
        }, 1.4, '#FFF2C2', '#FFFFFF', '#FFFFFF');
      };

      // 1. Vertical Sfifa braided gold couture bands (seamless tile at x=22 and x=490)
      for (const sx of [22, size - 22]) {
        strokeGold(c => {
          c.moveTo(sx - 6, 0);
          c.lineTo(sx - 6, size);
          c.moveTo(sx + 6, 0);
          c.lineTo(sx + 6, size);
        }, 2.4, '#D9AF4E');
        // Zig-zag braided Sfifa chevron weave inside the band
        strokeGold(c => {
          for (let y = 0; y < size; y += 16) {
            c.moveTo(sx - 5, y);
            c.lineTo(sx + 5, y + 8);
            c.lineTo(sx - 5, y + 16);
          }
        }, 2.0, '#F1D07A');
      }

      // 2. Seamless Maghrebi Ogee Vine Lattice (classic Fetla / Medjboud scrollwork)
      strokeGold(c => {
        for (let row = 0; row < 2; row++) {
          const y0 = row * 256;
          c.moveTo(256, y0);
          c.bezierCurveTo(148, y0 + 54, 96, y0 + 96, 96, y0 + 128);
          c.bezierCurveTo(96, y0 + 160, 148, y0 + 202, 256, y0 + 256);
          c.moveTo(256, y0);
          c.bezierCurveTo(364, y0 + 54, 416, y0 + 96, 416, y0 + 128);
          c.bezierCurveTo(416, y0 + 160, 364, y0 + 202, 256, y0 + 256);
        }
      }, 4.2, '#E5BD5C');

      // Secondary inner delicate arabesque curls
      strokeGold(c => {
        for (const cy of [128, 384]) {
          // Symmetrical S-scroll tendrils flanking each central floral medallion
          for (const dir of [-1, 1]) {
            c.moveTo(256 + dir * 24, cy - 64);
            c.bezierCurveTo(256 + dir * 92, cy - 82, 256 + dir * 116, cy - 22, 256 + dir * 74, cy - 6);
            c.bezierCurveTo(256 + dir * 48, cy + 4, 256 + dir * 56, cy - 28, 256 + dir * 72, cy - 24);

            c.moveTo(256 + dir * 24, cy + 64);
            c.bezierCurveTo(256 + dir * 92, cy + 82, 256 + dir * 116, cy + 22, 256 + dir * 74, cy + 6);
            c.bezierCurveTo(256 + dir * 48, cy - 4, 256 + dir * 56, cy + 28, 256 + dir * 72, cy + 24);
          }
        }
      }, 2.8, '#ECC96E');

      // 3. Central 8-Petal Algerian Floral Medallions + Paisley Leaves (Chajara motifs)
      const medallions: ReadonlyArray<readonly [number, number, number]> = [
        [256, 128, 1.0],
        [256, 384, 1.0],
        [96, 256, 0.72],
        [416, 256, 0.72],
        [96, 0, 0.72],
        [416, 0, 0.72],
        [96, 512, 0.72],
        [416, 512, 0.72]
      ];
      for (const [mx, my, sc] of medallions) {
        for (let p = 0; p < 8; p++) {
          const ang = (p / 8) * Math.PI * 2;
          const dist = 26 * sc;
          fillGoldLeaf(
            mx + Math.sin(ang) * dist,
            my - Math.cos(ang) * dist,
            9.5 * sc,
            19.5 * sc,
            ang,
            p % 2 === 0 ? '#E4BC5A' : '#CFA241'
          );
        }
        // Raised gold Medjboud central rosette boss
        ctx.fillStyle = '#F7DA84';
        ctx.beginPath();
        ctx.arc(mx, my, 10.5 * sc, 0, Math.PI * 2);
        ctx.fill();
        bCtx.fillStyle = '#FFFFFF';
        bCtx.beginPath();
        bCtx.arc(mx, my, 11 * sc, 0, Math.PI * 2);
        bCtx.fill();
        if (mCtx) {
          mCtx.fillStyle = '#FFFFFF';
          mCtx.beginPath();
          mCtx.arc(mx, my, 11 * sc, 0, Math.PI * 2);
          mCtx.fill();
        }
        strokeGold(c => {
          c.arc(mx, my, 14.5 * sc, 0, Math.PI * 2);
        }, 1.8 * sc, '#FCE39B');
      }

      // 4. Fine couched gold bead-dots along the ogee curves
      for (let i = 0; i < 36; i++) {
        const t = i / 36;
        const by = t * size;
        const bxOff = 48 + Math.sin(t * Math.PI * 4) * 34;
        for (const bx of [256 - bxOff, 256 + bxOff]) {
          ctx.fillStyle = '#F7DC88';
          ctx.beginPath();
          ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
          ctx.fill();
          bCtx.fillStyle = '#F0F0F0';
          bCtx.beginPath();
          bCtx.arc(bx, by, 2.6, 0, Math.PI * 2);
          bCtx.fill();
          if (mCtx) {
            mCtx.fillStyle = '#F4F4F4';
            mCtx.beginPath();
            mCtx.arc(bx, by, 2.6, 0, Math.PI * 2);
            mCtx.fill();
          }
        }
      }

      roughness = 0.78;
      metalness = 0.94; // Modulated per-pixel by metalnessMap: 0.02 on deep plush velvet, 0.94 on 24k gold thread!
      sheen = 0.56;
      sheenRoughness = 0.54;
      sheenColorHex = '#1B664C';
      clearcoat = 0.0;
      clearcoatRoughness = 0.5;
      envMapIntensity = 1.25;
      bumpScale = 0.015;
      normalStrength = 4.6;
    } else if (useRoyalBrocade) {
      repeat = 4;
      metalCanvas = document.createElement('canvas');
      metalCanvas.width = size;
      metalCanvas.height = size;
      mCtx = metalCanvas.getContext('2d');

      const silkBase = printFinish === 'royal-brocade' && !idLower.includes('brocade')
        ? '#1A344B'
        : style.baseHex;
      ctx.fillStyle = silkBase;
      ctx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#6C6C6C';
      bCtx.fillRect(0, 0, size, size);
      if (mCtx) {
        mCtx.fillStyle = '#101010';
        mCtx.fillRect(0, 0, size, size);
      }

      // Fine lustrous silk warp striae
      ctx.strokeStyle = 'rgba(255, 244, 212, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < size; x += 3) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }

      // Woven gold damask diamond-ogee lattice + Moroccan/Algerian geometric star medallions
      const drawDamaskDiamond = (cx: number, cy: number, r: number) => {
        const strokeAll = (lw: number, col: string, bCol: string, mCol: string) => {
          const path = (c: CanvasRenderingContext2D) => {
            c.beginPath();
            c.moveTo(cx, cy - r);
            c.quadraticCurveTo(cx + r * 0.52, cy - r * 0.52, cx + r, cy);
            c.quadraticCurveTo(cx + r * 0.52, cy + r * 0.52, cx, cy + r);
            c.quadraticCurveTo(cx - r * 0.52, cy + r * 0.52, cx - r, cy);
            c.quadraticCurveTo(cx - r * 0.52, cy - r * 0.52, cx, cy - r);
            c.closePath();
            c.stroke();
          };
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          path(ctx);
          bCtx.strokeStyle = bCol;
          bCtx.lineWidth = lw + 1;
          path(bCtx);
          if (mCtx) {
            mCtx.strokeStyle = mCol;
            mCtx.lineWidth = lw + 0.5;
            path(mCtx);
          }
        };
        strokeAll(3.2, '#DFBE6F', '#DCDCDC', '#A8A8A8');
        strokeAll(1.4, '#F8E3A3', '#F4F4F4', '#D4D4D4');

        // 8-point Khatam geometric star rosette inside each damask cell
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          const x1 = cx + Math.cos(ang) * r * 0.44;
          const y1 = cy + Math.sin(ang) * r * 0.44;
          const drawPetal = (c: CanvasRenderingContext2D, fill: string) => {
            c.save();
            c.translate(x1, y1);
            c.rotate(ang);
            c.fillStyle = fill;
            c.beginPath();
            c.ellipse(0, 0, r * 0.22, r * 0.085, 0, 0, Math.PI * 2);
            c.fill();
            c.restore();
          };
          drawPetal(ctx, k % 2 === 0 ? '#D9B55F' : '#C69D48');
          drawPetal(bCtx, '#D8D8D8');
          if (mCtx) drawPetal(mCtx, '#9A9A9A');
        }
        ctx.fillStyle = '#F2D686';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2);
        ctx.fill();
        bCtx.fillStyle = '#EFEFEF';
        bCtx.beginPath();
        bCtx.arc(cx, cy, r * 0.15, 0, Math.PI * 2);
        bCtx.fill();
        if (mCtx) {
          mCtx.fillStyle = '#C8C8C8';
          mCtx.beginPath();
          mCtx.arc(cx, cy, r * 0.15, 0, Math.PI * 2);
          mCtx.fill();
        }
      };

      const step = 128;
      for (let gy = 0; gy <= size; gy += step) {
        for (let gx = 0; gx <= size; gx += step) {
          drawDamaskDiamond(gx, gy, 56);
          drawDamaskDiamond(gx + step * 0.5, gy + step * 0.5, 56);
        }
      }

      roughness = 0.44;
      metalness = 0.72;
      sheen = 0.88;
      sheenRoughness = 0.24;
      sheenColorHex = '#F2D791';
      iridescence = 0.36;
      clearcoat = 0.38;
      clearcoatRoughness = 0.22;
      envMapIntensity = 1.32;
      bumpScale = 0.0095;
      normalStrength = 3.8;
    } else if (printFinish === 'solid' && idLower.includes('qatifa')) {
      sheen = 1.0;
      sheenRoughness = 0.20;
      sheenColorHex = '#D26E8A';
      envMapIntensity = 1.18;
      bumpScale = 0.0085;
      normalStrength = 3.4;
    } else if (printFinish === 'solid' && idLower.includes('kheyt-silk-satin')) {
      roughness = 0.22;
      sheen = 0.96;
      sheenRoughness = 0.18;
      sheenColorHex = '#FFF7E4';
      iridescence = 0.40;
      clearcoat = 0.48;
      clearcoatRoughness = 0.16;
      envMapIntensity = 1.28;
    }
  }

  const { normalCanvas, roughCanvas } = synthesizeNormalAndRoughnessCanvases(
    bumpCanvas,
    normalStrength,
    roughness
  );

  // If metalCanvas exists (gold Fetla embroidery or Brocade), sharpen glossy metallic roughness on gold threads
  // so 24k gold gleams sharply against lush matte Qatifa velvet!
  if (metalCanvas) {
    const rCtx = roughCanvas.getContext('2d');
    const mRead = metalCanvas.getContext('2d');
    if (rCtx && mRead) {
      const rImg = rCtx.getImageData(0, 0, size, size);
      const mData = mRead.getImageData(0, 0, size, size).data;
      const rd = rImg.data;
      for (let p = 0; p < rd.length; p += 4) {
        const met = mData[p] / 255;
        if (met > 0.25) {
          // Gold threads get crisp specular roughness (~0.20..0.30) while velvet stays matte (~0.78)
          const goldRough = Math.round((0.19 + (1 - met) * 0.22) * 255);
          const blend = Math.min(1, (met - 0.2) * 1.4);
          const v = Math.round(rd[p] * (1 - blend) + goldRough * blend);
          rd[p] = v;
          rd[p + 1] = v;
          rd[p + 2] = v;
        }
      }
      rCtx.putImageData(rImg, 0, 0);
    }
  }

  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(repeat, repeat);
  albedo.anisotropy = aniso;
  albedo.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(repeat, repeat);
  bump.anisotropy = aniso;
  bump.needsUpdate = true;

  const normal = new THREE.CanvasTexture(normalCanvas);
  normal.colorSpace = THREE.NoColorSpace;
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(repeat, repeat);
  normal.anisotropy = aniso;
  normal.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.anisotropy = aniso;
  roughnessMap.needsUpdate = true;

  let metalnessMap: THREE.CanvasTexture | undefined;
  if (metalCanvas) {
    metalnessMap = new THREE.CanvasTexture(metalCanvas);
    metalnessMap.colorSpace = THREE.NoColorSpace;
    metalnessMap.wrapS = THREE.RepeatWrapping;
    metalnessMap.wrapT = THREE.RepeatWrapping;
    metalnessMap.repeat.set(repeat, repeat);
    metalnessMap.anisotropy = aniso;
    metalnessMap.needsUpdate = true;
  }

  return {
    albedo,
    bump,
    normal,
    roughnessMap,
    metalnessMap,
    roughness,
    metalness,
    sheen,
    sheenRoughness,
    sheenColorHex,
    iridescence,
    clearcoat,
    clearcoatRoughness,
    envMapIntensity,
    bumpScale,
    normalStrength: Math.min(1.85, Math.max(0.45, normalStrength * 0.36)),
    transparent,
    opacity
  };
}

/**
 * Generates a soft radial procedural contact shadow texture for grounded studio presentation.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(18, 16, 14, 0.52)');
    grad.addColorStop(0.55, 'rgba(18, 16, 14, 0.22)');
    grad.addColorStop(1, 'rgba(18, 16, 14, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds composite multi-part 3D couture hardware trim meshes that ride live on cloth vertices.
 */
export function buildTrimHardwareMesh(kind: TrimHardwareKind, scale = 1): THREE.Group {
  const group = new THREE.Group();
  const s = Math.max(0.6, Math.min(1.8, scale));

  if (kind === 'brass-button') {
    const brassMat = new THREE.MeshPhysicalMaterial({
      color: '#D4A853',
      roughness: 0.22,
      metalness: 0.88,
      clearcoat: 0.3
    });
    const darkHoleMat = new THREE.MeshStandardMaterial({
      color: '#2B2216',
      roughness: 0.85,
      metalness: 0.1
    });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.013 * s, 0.013 * s, 0.004 * s, 20), brassMat);
    disc.rotation.x = Math.PI / 2;
    group.add(disc);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0115 * s, 0.0018 * s, 10, 20), brassMat);
    rim.position.z = 0.0018 * s;
    group.add(rim);

    const holeGeo = new THREE.CylinderGeometry(0.0014 * s, 0.0014 * s, 0.0048 * s, 8);
    for (const [hx, hy] of [
      [-0.0032, -0.0032],
      [0.0032, -0.0032],
      [-0.0032, 0.0032],
      [0.0032, 0.0032]
    ]) {
      const hole = new THREE.Mesh(holeGeo, darkHoleMat);
      hole.rotation.x = Math.PI / 2;
      hole.position.set(hx * s, hy * s, 0.0005 * s);
      group.add(hole);
    }
    return group;
  }

  if (kind === 'pearl-stud') {
    const bezelMat = new THREE.MeshPhysicalMaterial({
      color: '#D9B66B',
      roughness: 0.25,
      metalness: 0.86
    });
    const pearlMat = new THREE.MeshPhysicalMaterial({
      color: '#FBF7F0',
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      iridescence: 0.65
    });
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0095 * s, 0.002 * s, 10, 18), bezelMat);
    group.add(bezel);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.009 * s, 16, 12), pearlMat);
    dome.position.z = 0.0035 * s;
    group.add(dome);
    return group;
  }

  if (kind === 'zipper-pull') {
    const gunmetalMat = new THREE.MeshPhysicalMaterial({
      color: '#474B54',
      roughness: 0.26,
      metalness: 0.9
    });
    const slider = new THREE.Mesh(new THREE.BoxGeometry(0.01 * s, 0.016 * s, 0.006 * s), gunmetalMat);
    slider.position.z = 0.003 * s;
    group.add(slider);
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.007 * s, 0.024 * s, 0.0025 * s), gunmetalMat);
    tab.position.set(0, -0.017 * s, 0.006 * s);
    tab.rotation.x = -0.18;
    group.add(tab);
    return group;
  }

  // 'tailor-clasp'
  const silverMat = new THREE.MeshPhysicalMaterial({
    color: '#D8DDE6',
    roughness: 0.18,
    metalness: 0.92
  });
  const ringL = new THREE.Mesh(new THREE.TorusGeometry(0.008 * s, 0.0018 * s, 10, 16), silverMat);
  ringL.position.set(-0.013 * s, 0, 0.003 * s);
  group.add(ringL);
  const ringR = new THREE.Mesh(new THREE.TorusGeometry(0.008 * s, 0.0018 * s, 10, 16), silverMat);
  ringR.position.set(0.013 * s, 0, 0.003 * s);
  group.add(ringR);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.0024 * s, 0.0024 * s, 0.028 * s, 12), silverMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0, 0.005 * s);
  group.add(bar);
  return group;
}

/**
 * Builds high-craft 3D hardware units for 2D-authored Pattern2DGarmentFeature anchors:
 * - Interlocking metallic zipper teeth + hinged swinging zipper pull slider (`userData.pullPivot`)
 * - Sculpted 4-hole couture buttons with beveled rim & cross-stitched thread
 * - Metallic snaps/rivets, fabric belt loops, cordon metal eyelets, and tapered metallic aglet tips.
 */
export interface GarmentFeatureUnitMeshOptions {
  readonly subStyle?: string;
  readonly secondaryColorHex?: string;
  readonly shankMm?: number;
  readonly buttonHoles?: 2 | 4;
}

export function buildGarmentFeatureUnitMesh(
  unitKind:
    | 'zipper-tooth'
    | 'zipper-tooth-half'
    | 'zipper-slider'
    | 'button'
    | 'buttonhole'
    | 'snap'
    | 'belt-loop'
    | 'cordon-eyelet'
    | 'cordon-aglet',
  finish: string,
  colorHex: string,
  sizeMm: number,
  options?: GarmentFeatureUnitMeshOptions
): THREE.Group {
  const group = new THREE.Group();
  const s = Math.max(0.5, Math.min(2.2, sizeMm / 12));
  const finishColor =
    finish === 'brass'
      ? '#D6A94F'
      : finish === 'silver'
        ? '#DDE3EC'
        : finish === 'gunmetal'
          ? '#4A515D'
          : finish === 'pearl'
            ? '#FAF6EE'
            : finish === 'horn'
              ? '#4A3628'
              : colorHex || '#27292E';
  const isMetal = finish === 'brass' || finish === 'silver' || finish === 'gunmetal';
  const mat = new THREE.MeshPhysicalMaterial({
    color: finishColor,
    roughness: isMetal ? 0.22 : finish === 'pearl' ? 0.16 : 0.56,
    metalness: isMetal ? 0.88 : 0.08,
    clearcoat: finish === 'pearl' || finish === 'horn' ? 0.85 : 0.28
  });

  if (unitKind === 'zipper-tooth-half') {
    const zStyle =
      options?.subStyle && options.subStyle in ZIPPER_STYLE_CATALOG
        ? ZIPPER_STYLE_CATALOG[options.subStyle as ZipperStyleId]
        : ZIPPER_STYLE_CATALOG['metal-exposed'];
    const halfTapeW = (zStyle.tapeWidthMm / 1000) * 0.52 * Math.max(0.8, Math.min(1.3, s));
    const tapeMat = new THREE.MeshStandardMaterial({
      color: options?.secondaryColorHex || '#1E2025',
      roughness: 0.88,
      metalness: 0.02
    });
    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(halfTapeW, 0.0085 * s, zStyle.showExposedTeeth ? 0.0012 * s : 0.0008 * s),
      tapeMat
    );
    tape.position.z = 0.0007 * s;
    group.add(tape);

    if (zStyle.showExposedTeeth) {
      const ts = s * zStyle.toothScale;
      const toothMat =
        zStyle.id === 'chunky-vislon'
          ? new THREE.MeshPhysicalMaterial({
              color: finish === 'matte' ? colorHex || '#23262D' : finishColor,
              roughness: 0.34,
              metalness: isMetal ? 0.35 : 0.05,
              clearcoat: 0.6
            })
          : mat;
      const tooth = new THREE.Mesh(
        new THREE.BoxGeometry(0.0042 * ts, 0.0031 * ts, 0.0026 * ts),
        toothMat
      );
      tooth.position.set(0, 0, 0.0021 * s);
      group.add(tooth);
    }
    return group;
  }

  if (unitKind === 'buttonhole') {
    // Stitched tailored welt buttonhole slit seated flush on the partner placket edge
    const holeW = 0.014 * s;
    const holeH = 0.0034 * s;
    const stitchMat = new THREE.MeshStandardMaterial({
      color: options?.secondaryColorHex || '#EFE8DC',
      roughness: 0.82,
      metalness: 0.02
    });
    const slitMat = new THREE.MeshStandardMaterial({
      color: '#141518',
      roughness: 0.96,
      metalness: 0.0
    });
    const topLip = new THREE.Mesh(new THREE.BoxGeometry(holeW, holeH * 0.38, 0.0012 * s), stitchMat);
    topLip.position.set(0, holeH * 0.42, 0.0012 * s);
    group.add(topLip);
    const botLip = new THREE.Mesh(new THREE.BoxGeometry(holeW, holeH * 0.38, 0.0012 * s), stitchMat);
    botLip.position.set(0, -holeH * 0.42, 0.0012 * s);
    group.add(botLip);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(holeW * 0.84, holeH * 0.36, 0.0009 * s), slitMat);
    slit.position.set(0, 0, 0.0010 * s);
    group.add(slit);
    return group;
  }

  if (unitKind === 'zipper-tooth') {
    const zStyle =
      options?.subStyle && options.subStyle in ZIPPER_STYLE_CATALOG
        ? ZIPPER_STYLE_CATALOG[options.subStyle as ZipperStyleId]
        : ZIPPER_STYLE_CATALOG['metal-exposed'];
    const tapeW = (zStyle.tapeWidthMm / 1000) * Math.max(0.85, Math.min(1.4, s));
    const tapeMat = new THREE.MeshStandardMaterial({
      color: options?.secondaryColorHex || '#1E2025',
      roughness: 0.88,
      metalness: 0.02
    });
    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(tapeW, 0.0084 * s, zStyle.showExposedTeeth ? 0.0014 * s : 0.0009 * s),
      tapeMat
    );
    tape.position.z = 0.0008 * s;
    group.add(tape);

    if (zStyle.showExposedTeeth) {
      const ts = s * zStyle.toothScale;
      const toothMat =
        zStyle.id === 'chunky-vislon'
          ? new THREE.MeshPhysicalMaterial({
              color: finish === 'matte' ? colorHex || '#23262D' : finishColor,
              roughness: 0.34,
              metalness: isMetal ? 0.35 : 0.05,
              clearcoat: 0.6
            })
          : mat;
      const toothL = new THREE.Mesh(
        new THREE.BoxGeometry(0.0046 * ts, 0.0033 * ts, 0.0029 * ts),
        toothMat
      );
      toothL.position.set(-0.0022 * ts, 0.0016 * ts, 0.0023 * s);
      group.add(toothL);

      const toothR = new THREE.Mesh(
        new THREE.BoxGeometry(0.0046 * ts, 0.0033 * ts, 0.0029 * ts),
        toothMat
      );
      toothR.position.set(0.0022 * ts, -0.0016 * ts, 0.0023 * s);
      group.add(toothR);
    } else {
      // Invisible / concealed dressmaker zipper: recessed hair-thin seam shadow line
      const seamCrack = new THREE.Mesh(
        new THREE.BoxGeometry(0.0012 * s, 0.0085 * s, 0.0011 * s),
        new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.94, metalness: 0.02 })
      );
      seamCrack.position.z = 0.0014 * s;
      group.add(seamCrack);
    }
    return group;
  }

  if (unitKind === 'zipper-slider') {
    const zStyle =
      options?.subStyle && options.subStyle in ZIPPER_STYLE_CATALOG
        ? ZIPPER_STYLE_CATALOG[options.subStyle as ZipperStyleId]
        : ZIPPER_STYLE_CATALOG['metal-exposed'];
    const ss = s * (zStyle.id === 'invisible' ? 0.68 : zStyle.id === 'chunky-vislon' ? 1.24 : 1.0);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.0115 * ss, 0.0165 * ss, 0.0062 * ss), mat);
    body.position.z = 0.004 * ss;
    group.add(body);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.0034 * ss, 0.0034 * ss, 0.006 * ss, 12), mat);
    crown.rotation.z = Math.PI / 2;
    crown.position.set(0, -0.002 * ss, 0.0074 * ss);
    group.add(crown);

    // Hinged pivot group driven live each frame by ZipperPullPendulumSim!
    const pullPivot = new THREE.Group();
    pullPivot.name = 'zipper-pull-pivot';
    pullPivot.position.set(0, -0.002 * ss, 0.0076 * ss);

    const pullW = zStyle.id === 'invisible' ? 0.0048 * ss : 0.0074 * ss;
    const pullH = zStyle.id === 'invisible' ? 0.026 * ss : 0.024 * ss;
    const pull = new THREE.Mesh(new THREE.BoxGeometry(pullW, pullH, 0.0024 * ss), mat);
    pull.position.set(0, -pullH * 0.54, 0);
    pullPivot.add(pull);

    const tipLoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.0032 * ss, 0.0011 * ss, 8, 14),
      mat
    );
    tipLoop.position.set(0, -pullH * 1.02, 0);
    pullPivot.add(tipLoop);

    group.add(pullPivot);
    group.userData.pullPivot = pullPivot;
    return group;
  }

  if (unitKind === 'belt-loop') {
    const loopMat = new THREE.MeshStandardMaterial({
      color: colorHex || '#27292E',
      roughness: 0.78,
      metalness: 0.04
    });
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.0115 * s, 0.042 * s, 0.0046 * s), loopMat);
    strap.position.z = 0.0036 * s;
    group.add(strap);
    return group;
  }

  if (unitKind === 'snap') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0065 * s, 0.0072 * s, 0.0036 * s, 16), mat);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.0022 * s;
    group.add(cap);
    const dimple = new THREE.Mesh(new THREE.TorusGeometry(0.0048 * s, 0.0009 * s, 8, 16), mat);
    dimple.position.z = 0.0039 * s;
    group.add(dimple);
    return group;
  }

  if (unitKind === 'cordon-eyelet') {
    // Metallic grommet eyelet seated flush on sweatshirt neckline or jogger waistband
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0052, 0.0017, 10, 18), mat);
    ring.position.z = 0.0022;
    group.add(ring);
    const holeMat = new THREE.MeshStandardMaterial({ color: '#111318', roughness: 0.95, metalness: 0.0 });
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 14), holeMat);
    hole.position.z = 0.0014;
    group.add(hole);
    return group;
  }

  if (unitKind === 'cordon-aglet') {
    // Tapered metallic aglet cap crimped onto the hanging drawstring tip (aligned along -Y)
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0030, 0.0025, 0.019, 12), mat);
    cap.position.y = -0.0095;
    group.add(cap);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 10, 8), mat);
    tip.position.y = -0.019;
    group.add(tip);
    return group;
  }

  // Sculpted Couture Button with wrapped thread shank, 2 or 4 holes & authentic 4 Button Thread Styles
  const shankM = Math.max(0, Math.min(0.006, (options?.shankMm ?? 2.0) / 1000));
  const threadMat = new THREE.MeshStandardMaterial({
    color: options?.secondaryColorHex || '#D8D2C5',
    roughness: 0.85,
    metalness: 0.0
  });

  if (shankM > 0.0004) {
    const shank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0018 * s, 0.0022 * s, shankM, 10),
      threadMat
    );
    shank.rotation.x = Math.PI / 2;
    shank.position.z = shankM * 0.5;
    group.add(shank);
  }

  const baseZ = shankM;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.0088 * s, 0.0092 * s, 0.0034 * s, 20), mat);
  disc.rotation.x = Math.PI / 2;
  disc.position.z = baseZ + 0.0022 * s;
  group.add(disc);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0078 * s, 0.0013 * s, 8, 20), mat);
  rim.position.z = baseZ + 0.0036 * s;
  group.add(rim);

  const holeMat = new THREE.MeshStandardMaterial({ color: '#151517', roughness: 0.9, metalness: 0.0 });
  const holeGeo = new THREE.CircleGeometry(0.0011 * s, 8);
  const holeOff = 0.0025 * s;
  const holes = options?.buttonHoles === 2 ? 2 : 4;
  const holeCoords: ReadonlyArray<readonly [number, number]> =
    holes === 2
      ? [
          [-holeOff, 0],
          [holeOff, 0]
        ]
      : [
          [-holeOff, holeOff],
          [holeOff, holeOff],
          [-holeOff, -holeOff],
          [holeOff, -holeOff]
        ];
  for (const [hx, hy] of holeCoords) {
    const h = new THREE.Mesh(holeGeo, holeMat);
    h.position.set(hx, hy, baseZ + 0.00405 * s);
    group.add(h);
  }

  // Render exact button thread stitch pattern (x-cross, parallel, square-box, crowfoot)
  const radiusScale = 0.0088 * s;
  const threadStyleId: ButtonThreadStyleId =
    options?.subStyle && options.subStyle in BUTTON_THREAD_STYLE_CATALOG
      ? (options.subStyle as ButtonThreadStyleId)
      : 'x-cross';
  const bars: ReadonlyArray<readonly [number, number, number, number]> =
    holes === 2
      ? [[-0.28, 0, 0.28, 0]]
      : BUTTON_THREAD_STYLE_CATALOG[threadStyleId].threadBars;

  bars.forEach(([x0, y0, x1, y1], barIdx) => {
    const px0 = x0 * radiusScale;
    const py0 = y0 * radiusScale;
    const px1 = x1 * radiusScale;
    const py1 = y1 * radiusScale;
    const dx = px1 - px0;
    const dy = py1 - py0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.00105 * s, 0.00095 * s),
      threadMat
    );
    bar.position.set((px0 + px1) * 0.5, (py0 + py1) * 0.5, baseZ + (0.0042 + barIdx * 0.00014) * s);
    bar.rotation.z = Math.atan2(dy, dx);
    group.add(bar);
  });

  return group;
}

