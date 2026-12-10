/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type {
  TextilePrintFinishId,
  TrimHardwareKind
} from '../ports/simulation-ports';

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

export const FABRIC_VISUAL_STYLES: Readonly<Record<string, FabricVisualStyle>> = {
  'wool-crepe': {
    baseHex: '#3A3835',
    weaveHex: '#524F49',
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.68,
    bumpScale: 0.0052,
    pattern: 'plain'
  },
  'cotton-twill': {
    baseHex: '#C7B89E',
    weaveHex: '#AD9A7C',
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.76,
    bumpScale: 0.0046,
    pattern: 'twill'
  },
  'silk-charmeuse': {
    baseHex: '#7D3C4A',
    weaveHex: '#B66A7A',
    roughness: 0.24,
    metalness: 0.10,
    sheen: 0.96,
    sheenRoughness: 0.20,
    bumpScale: 0.0014,
    pattern: 'satin'
  },
  'linen-heavy': {
    baseHex: '#D8CEBC',
    weaveHex: '#B8A88E',
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.14,
    sheenRoughness: 0.88,
    bumpScale: 0.0074,
    pattern: 'plain'
  },
  'selvedge-denim': {
    baseHex: '#273A54',
    weaveHex: '#637C9E',
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.18,
    sheenRoughness: 0.84,
    bumpScale: 0.0085,
    pattern: 'denim'
  },
  'ponte-roma': {
    baseHex: '#25282E',
    weaveHex: '#3F4550',
    roughness: 0.72,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.64,
    bumpScale: 0.0046,
    pattern: 'knit'
  }
};

export interface ProceduralTextileTextures {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly iridescence: number;
  readonly clearcoat: number;
  readonly bumpScale: number;
  readonly transparent: boolean;
  readonly opacity: number;
}

/**
 * Generates crisp 512px procedural albedo + micro-bump CanvasTextures for any
 * combination of base fabric weave and CLO3D couture print / finish shader.
 */
export function createCoutureTextileMaps(
  style: FabricVisualStyle,
  printFinish: TextilePrintFinishId,
  maxAnisotropy: number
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

  let roughness = style.roughness;
  let metalness = style.metalness;
  let sheen = style.sheen;
  let sheenRoughness = style.sheenRoughness;
  let iridescence = style.pattern === 'satin' ? 0.18 : 0;
  let clearcoat = style.pattern === 'satin' ? 0.14 : 0;
  let bumpScale = style.bumpScale;
  let transparent = false;
  let opacity = 1.0;
  let repeat = 5;

  if (ctx && bCtx) {
    // Base fill
    ctx.fillStyle = style.baseHex;
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    // Authentic CLO3D Fabric Micro-Weave Synthesis
    ctx.strokeStyle = style.weaveHex;
    bCtx.strokeStyle = '#C8C8C8';
    if (style.pattern === 'denim') {
      // 3x1 raw indigo selvedge twill with visible ecru weft slub peeks
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.44;
      bCtx.lineWidth = 3.0;
      bCtx.globalAlpha = 0.68;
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
      ctx.strokeStyle = '#DCE2EA';
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.16;
      for (let y = 0; y < size; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (style.pattern === 'twill') {
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.28;
      bCtx.lineWidth = 2.4;
      bCtx.globalAlpha = 0.56;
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
    } else if (style.pattern === 'satin') {
      // Liquid silk charmeuse micro-filament sheen streaks
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = 1.2;
      bCtx.globalAlpha = 0.18;
      bCtx.lineWidth = 1.0;
      for (let x = 0; x < size; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, 0);
        bCtx.lineTo(x, size);
        bCtx.stroke();
      }
    } else if (style.pattern === 'knit') {
      // Fine double-knit Ponte Roma vertical wales
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = 1.6;
      bCtx.globalAlpha = 0.50;
      bCtx.lineWidth = 1.8;
      for (let x = 0; x < size; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, 0);
        bCtx.lineTo(x, size);
        bCtx.stroke();
      }
      ctx.globalAlpha = 0.12;
      for (let y = 0; y < size; y += 6) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else {
      // Plain / Crepe / Organic Linen slub yarns
      const isLinen = style.bumpScale > 0.006;
      ctx.globalAlpha = isLinen ? 0.30 : 0.22;
      ctx.lineWidth = isLinen ? 1.8 : 1.4;
      bCtx.globalAlpha = isLinen ? 0.56 : 0.44;
      bCtx.lineWidth = isLinen ? 1.8 : 1.4;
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
          // Classic interlocking houndstooth motif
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
      bumpScale = 0.0055;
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
      // Deep navy wide bands
      ctx.fillStyle = 'rgba(26, 40, 68, 0.75)';
      ctx.fillRect(0, 110, size, 120);
      ctx.fillRect(110, 0, 120, size);
      // Crimson couture overcheck
      ctx.fillStyle = 'rgba(155, 36, 42, 0.82)';
      ctx.fillRect(0, 290, size, 32);
      ctx.fillRect(290, 0, 32, size);
      // Gold hairline stripe
      ctx.fillStyle = 'rgba(218, 178, 86, 0.9)';
      ctx.fillRect(0, 166, size, 8);
      ctx.fillRect(166, 0, 8, size);
      roughness = 0.84;
      bumpScale = 0.005;
    } else if (printFinish === 'velvet') {
      repeat = 4;
      // Seamless deep plum-bordeaux crushed velvet base (sheen comes from MeshPhysicalMaterial)
      ctx.fillStyle = '#581B2E';
      ctx.fillRect(0, 0, size, size);
      // Subtle seamless vertical pile fibers & micro plush variation
      for (let i = 0; i < 6000; i++) {
        const px = (i * 73) % size;
        const py = (i * 197) % size;
        const bright = (i & 1) === 0;
        ctx.fillStyle = bright ? 'rgba(130, 44, 72, 0.18)' : 'rgba(34, 8, 16, 0.2)';
        ctx.fillRect(px, py, 2, 4);
        bCtx.fillStyle = bright ? '#A8A8A8' : '#646464';
        bCtx.fillRect(px, py, 2, 3);
      }
      roughness = 0.72;
      sheen = 1.0;
      sheenRoughness = 0.22;
      bumpScale = 0.0055;
    } else if (printFinish === 'metallic-lame') {
      repeat = 6;
      // Seamless champagne-gold metallic lamé (specular highlights driven by metalness + iridescence)
      ctx.fillStyle = '#D9B872';
      ctx.fillRect(0, 0, size, size);
      // Seamless periodic metallic warp & weft lurex threads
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
      bumpScale = 0.0032;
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
      bumpScale = 0.002;
    } else if (printFinish === 'quilted-puffer') {
      repeat = 4;
      ctx.fillStyle = '#2B313B';
      ctx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#D8D8D8';
      bCtx.fillRect(0, 0, size, size);

      const step = 128;
      // Diamond quilted channels recessed into bump map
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
      // Subtle puffed specular highlight in center of each diamond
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
    }
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(repeat, repeat);
  albedo.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  albedo.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(repeat, repeat);
  bump.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  bump.needsUpdate = true;

  return {
    albedo,
    bump,
    roughness,
    metalness,
    sheen,
    sheenRoughness,
    iridescence,
    clearcoat,
    bumpScale,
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
