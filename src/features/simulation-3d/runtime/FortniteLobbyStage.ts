/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

/**
 * Procedural Fortnite-style Character Lobby / Locker Showcase Stage.
 *
 * Strictly styles ONLY the stage environment (vibrant twilight-indigo -> electric-cyan sky dome,
 * glowing holographic character pedestal, sleek metallic lobby deck, flanking locker light-pylons,
 * and floating ambient light motes) while keeping realistic avatars and realistic couture fabrics
 * lit with clean, neutral-warm hero key lighting.
 */
export class FortniteLobbyStage {
  public readonly group: THREE.Group;
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly motesMesh: THREE.InstancedMesh | null = null;
  private readonly moteSeeds: Array<{
    readonly radius: number;
    readonly baseAngle: number;
    readonly baseY: number;
    readonly speed: number;
    readonly scale: number;
    readonly phase: number;
  }> = [];
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly pulseRingMat: THREE.MeshStandardMaterial | null = null;
  private elapsedSec = 0;

  constructor(isSoftwareGl = false) {
    this.group = new THREE.Group();
    this.group.name = 'fortnite-lobby-stage';

    // 1. Vibrant Twilight-Indigo -> Electric-Cyan Fortnite Lobby Sky Dome
    const skyTex = this.createLobbySkyTexture();
    this.textures.push(skyTex);
    const skyGeo = new THREE.SphereGeometry(22, isSoftwareGl ? 22 : 40, isSoftwareGl ? 14 : 28);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    this.geometries.push(skyGeo);
    this.materials.push(skyMat);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.name = 'lobby-sky-dome';
    skyDome.renderOrder = -2;
    this.group.add(skyDome);

    // 2. Hero Holographic Character Pedestal (Composite 9-Part Group, top flush at y = 0.000)
    const pedestal = new THREE.Group();
    pedestal.name = 'lobby-hero-pedestal';

    // 2a. Outer octagonal beveled metallic plinth base
    const baseOuterGeo = new THREE.CylinderGeometry(1.02, 1.18, 0.13, 8);
    const baseMetalMat = new THREE.MeshStandardMaterial({
      color: '#19253B',
      roughness: 0.36,
      metalness: 0.68
    });
    this.geometries.push(baseOuterGeo);
    this.materials.push(baseMetalMat);
    const baseOuter = new THREE.Mesh(baseOuterGeo, baseMetalMat);
    baseOuter.position.y = -0.085;
    baseOuter.rotation.y = Math.PI / 8;
    baseOuter.receiveShadow = !isSoftwareGl;
    pedestal.add(baseOuter);

    // 2b. Mid alloy riser cylinder
    const midRiserGeo = new THREE.CylinderGeometry(0.84, 0.94, 0.055, 48);
    const midAlloyMat = new THREE.MeshStandardMaterial({
      color: '#223352',
      roughness: 0.3,
      metalness: 0.72
    });
    this.geometries.push(midRiserGeo);
    this.materials.push(midAlloyMat);
    const midRiser = new THREE.Mesh(midRiserGeo, midAlloyMat);
    midRiser.position.y = -0.032;
    midRiser.receiveShadow = !isSoftwareGl;
    pedestal.add(midRiser);

    // 2c. Top holographic character pad deck (flush at y = 0)
    const padTex = this.createHologramPadTexture();
    this.textures.push(padTex);
    const topDeckGeo = new THREE.CylinderGeometry(0.79, 0.81, 0.012, 56);
    const topDeckMat = new THREE.MeshStandardMaterial({
      map: padTex,
      emissiveMap: padTex,
      emissive: new THREE.Color('#289DF8'),
      emissiveIntensity: 0.58,
      roughness: 0.28,
      metalness: 0.45
    });
    this.geometries.push(topDeckGeo);
    this.materials.push(topDeckMat);
    const topDeck = new THREE.Mesh(topDeckGeo, topDeckMat);
    topDeck.position.y = -0.006;
    topDeck.receiveShadow = !isSoftwareGl;
    pedestal.add(topDeck);

    // 2d. Glowing electric-cyan primary pedestal energy ring
    const primaryRingGeo = new THREE.TorusGeometry(0.81, 0.015, 12, 64);
    const primaryRingMat = new THREE.MeshStandardMaterial({
      color: '#7DD3FC',
      emissive: new THREE.Color('#38BDF8'),
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.2
    });
    this.pulseRingMat = primaryRingMat;
    this.geometries.push(primaryRingGeo);
    this.materials.push(primaryRingMat);
    const primaryRing = new THREE.Mesh(primaryRingGeo, primaryRingMat);
    primaryRing.rotation.x = Math.PI / 2;
    primaryRing.position.y = -0.004;
    pedestal.add(primaryRing);

    // 2e. Secondary outer neon-cobalt accent ring
    const outerRingGeo = new THREE.TorusGeometry(1.0, 0.011, 10, 64);
    const outerRingMat = new THREE.MeshStandardMaterial({
      color: '#93C5FD',
      emissive: new THREE.Color('#3B82F6'),
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.3
    });
    this.geometries.push(outerRingGeo);
    this.materials.push(outerRingMat);
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = -0.052;
    pedestal.add(outerRing);

    // 2f. 4 tactical angled metallic lock-clamps around the base perimeter
    const clampGeo = new THREE.BoxGeometry(0.16, 0.075, 0.22);
    const clampStripGeo = new THREE.BoxGeometry(0.11, 0.014, 0.025);
    const clampMat = new THREE.MeshStandardMaterial({
      color: '#2B3E60',
      roughness: 0.34,
      metalness: 0.78
    });
    this.geometries.push(clampGeo, clampStripGeo);
    this.materials.push(clampMat);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const clampGroup = new THREE.Group();
      clampGroup.position.set(Math.sin(ang) * 0.96, -0.068, Math.cos(ang) * 0.96);
      clampGroup.rotation.y = ang;

      const body = new THREE.Mesh(clampGeo, clampMat);
      body.rotation.x = 0.22;
      clampGroup.add(body);

      const strip = new THREE.Mesh(clampStripGeo, primaryRingMat);
      strip.position.set(0, 0.036, 0.085);
      clampGroup.add(strip);

      pedestal.add(clampGroup);
    }

    // 2g. Translucent rising holographic pad edge aura (soft cyan rim veil around feet)
    const auraTex = this.createHologramAuraTexture();
    this.textures.push(auraTex);
    const auraGeo = new THREE.CylinderGeometry(0.835, 0.835, 0.34, 48, 1, true);
    const auraMat = new THREE.MeshBasicMaterial({
      map: auraTex,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.geometries.push(auraGeo);
    this.materials.push(auraMat);
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.position.y = 0.165;
    pedestal.add(auraMesh);

    // 2h. Grounded soft contact shadow under avatar feet on the holographic pad
    const shadowTex = this.createContactShadowTexture();
    this.textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(0.88, 0.88);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false
    });
    this.geometries.push(shadowGeo);
    this.materials.push(shadowMat);
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.0015;
    pedestal.add(shadowDisc);

    this.group.add(pedestal);

    // 3. Sweeping Lobby Deck Floor (y = -0.15, well below pedestal)
    const floorTex = this.createLobbyDeckTexture();
    this.textures.push(floorTex);
    const floorGeo = new THREE.CircleGeometry(15.5, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.44,
      metalness: 0.34
    });
    this.geometries.push(floorGeo);
    this.materials.push(floorMat);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.15;
    floorMesh.receiveShadow = !isSoftwareGl;
    floorMesh.name = 'lobby-deck-floor';
    this.group.add(floorMesh);

    // 4. Cohesive Symmetrical Fortnite Locker Bay Arena (curved rear energy wall + low tactical perimeter blocks, pushed far back r = 4.6..5.4m so 360° orbit is 100% clear)
    const deckRimGeo = new THREE.TorusGeometry(4.65, 0.032, 10, 80);
    const deckRimMat = new THREE.MeshStandardMaterial({
      color: '#7DD3FC',
      emissive: new THREE.Color('#38BDF8'),
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.25
    });
    this.geometries.push(deckRimGeo);
    this.materials.push(deckRimMat);
    const deckRim = new THREE.Mesh(deckRimGeo, deckRimMat);
    deckRim.rotation.x = Math.PI / 2;
    deckRim.position.y = -0.135;
    this.group.add(deckRim);

    // 4b. Wide curved translucent holographic locker backdrop curtain behind the hero
    const holoWallTex = this.createLockerBackdropWallTexture();
    this.textures.push(holoWallTex);
    const holoWallGeo = new THREE.CylinderGeometry(
      5.2,
      5.2,
      3.4,
      isSoftwareGl ? 20 : 48,
      1,
      true,
      Math.PI * 0.62,
      Math.PI * 0.76
    );
    const holoWallMat = new THREE.MeshBasicMaterial({
      map: holoWallTex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.geometries.push(holoWallGeo);
    this.materials.push(holoWallMat);
    const holoWall = new THREE.Mesh(holoWallGeo, holoWallMat);
    holoWall.position.y = 1.52;
    this.group.add(holoWall);

    // 4c. Low-profile angled perimeter tech-fins evenly spaced around the back arc (symmetrical framing from both Front and 3/4 views)
    const finBodyGeo = new THREE.BoxGeometry(0.42, 0.56, 0.22);
    const finStripGeo = new THREE.BoxGeometry(0.32, 0.035, 0.03);
    const finMat = new THREE.MeshStandardMaterial({
      color: '#17294C',
      roughness: 0.36,
      metalness: 0.68
    });
    const finGlowMat = new THREE.MeshStandardMaterial({
      color: '#BAE6FD',
      emissive: new THREE.Color('#38BDF8'),
      emissiveIntensity: 1.75,
      roughness: 0.2,
      metalness: 0.15
    });
    this.geometries.push(finBodyGeo, finStripGeo);
    this.materials.push(finMat, finGlowMat);

    const finAngles = [-2.55, -2.05, -1.09, -0.59, 0.55, 2.59];
    for (const ang of finAngles) {
      const fin = new THREE.Group();
      const r = 4.55;
      fin.position.set(Math.cos(ang) * r, -0.15, Math.sin(ang) * r);
      fin.lookAt(0, -0.15, 0);

      const block = new THREE.Mesh(finBodyGeo, finMat);
      block.position.y = 0.24;
      block.rotation.x = -0.22;
      fin.add(block);

      const strip = new THREE.Mesh(finStripGeo, finGlowMat);
      strip.position.set(0, 0.44, 0.105);
      strip.rotation.x = -0.22;
      fin.add(strip);

      this.group.add(fin);
    }

    // 5. Floating Ambient Cyan/Sky-White Light Motes (InstancedMesh, zero per-frame allocations)
    const moteCount = isSoftwareGl ? 24 : 48;
    const moteGeo = new THREE.OctahedronGeometry(0.022, 0);
    const moteMat = new THREE.MeshBasicMaterial({
      color: '#BAE6FD',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.geometries.push(moteGeo);
    this.materials.push(moteMat);
    const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    motes.name = 'lobby-ambient-motes';
    motes.frustumCulled = false;

    for (let i = 0; i < moteCount; i++) {
      // Deterministic golden-ratio distribution outside the hero silhouette radius
      const frac = (i + 0.5) / moteCount;
      const radius = 1.65 + (frac * 3.4);
      const baseAngle = i * 2.399963229728653;
      const baseY = 0.22 + ((i * 0.6180339887) % 1) * 2.65;
      const speed = 0.08 + ((i % 7) * 0.022);
      const scale = 0.55 + ((i % 5) * 0.24);
      const phase = i * 1.13;
      this.moteSeeds.push({ radius, baseAngle, baseY, speed, scale, phase });
    }
    this.motesMesh = motes;
    this.updateMotes(0);
    motes.computeBoundingSphere();
    this.group.add(motes);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public update(dtSec: number): void {
    if (!this.group.visible) return;
    this.elapsedSec += Math.min(0.1, Math.max(0, dtSec));
    if (this.moteSeeds.length > 24) {
      this.updateMotes(this.elapsedSec);
    }
    if (this.pulseRingMat) {
      this.pulseRingMat.emissiveIntensity = 1.95 + Math.sin(this.elapsedSec * 2.2) * 0.28;
    }
  }

  private updateMotes(t: number): void {
    if (!this.motesMesh) return;
    for (let i = 0; i < this.moteSeeds.length; i++) {
      const s = this.moteSeeds[i];
      const ang = s.baseAngle + t * s.speed;
      const y = s.baseY + Math.sin(t * 0.9 + s.phase) * 0.14;
      this.tmpPos.set(Math.cos(ang) * s.radius, y, Math.sin(ang) * s.radius);
      this.tmpQuat.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        t * 0.8 + s.phase
      );
      const pulse = s.scale * (0.85 + 0.2 * Math.sin(t * 1.8 + s.phase));
      this.tmpScale.set(pulse, pulse * 1.35, pulse);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.motesMesh.setMatrixAt(i, this.tmpMatrix);
    }
    this.motesMesh.instanceMatrix.needsUpdate = true;
  }

  private createLobbySkyTexture(): THREE.CanvasTexture {
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Iconic Fortnite Locker royal-indigo -> electric cobalt -> glowing sky-cyan horizon
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0.0, '#07143A');
      skyGrad.addColorStop(0.24, '#0D296B');
      skyGrad.addColorStop(0.45, '#1550B8');
      skyGrad.addColorStop(0.54, '#2E8CF0');
      skyGrad.addColorStop(0.60, '#58C4FA');
      skyGrad.addColorStop(0.66, '#1E57B5');
      skyGrad.addColorStop(0.78, '#0E2964');
      skyGrad.addColorStop(1.0, '#071230');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // Luminous center-back radial energy glow behind the hero pedestal (u ≈ 0.75 faces -Z)
      const glowX = w * 0.75;
      const glowY = h * 0.54;
      const radGlow = ctx.createRadialGradient(glowX, glowY, 16, glowX, glowY, 290);
      radGlow.addColorStop(0.0, 'rgba(147, 232, 255, 0.65)');
      radGlow.addColorStop(0.35, 'rgba(56, 189, 248, 0.34)');
      radGlow.addColorStop(0.72, 'rgba(37, 99, 235, 0.12)');
      radGlow.addColorStop(1.0, 'rgba(14, 41, 100, 0.0)');
      ctx.fillStyle = radGlow;
      ctx.fillRect(0, 0, w, h);

      // Subtle angled atmospheric light shafts
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 9; i++) {
        const sx = (i / 9) * w + 42;
        const beamGrad = ctx.createLinearGradient(sx, h * 0.12, sx + 90, h * 0.62);
        beamGrad.addColorStop(0, 'rgba(125, 211, 252, 0.0)');
        beamGrad.addColorStop(0.55, 'rgba(125, 211, 252, 0.08)');
        beamGrad.addColorStop(1, 'rgba(186, 230, 253, 0.0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(sx, h * 0.1);
        ctx.lineTo(sx + 48, h * 0.1);
        ctx.lineTo(sx + 145, h * 0.64);
        ctx.lineTo(sx + 80, h * 0.64);
        ctx.closePath();
        ctx.fill();
      }

      // Soft stylized horizon cloud bands
      for (let c = 0; c < 18; c++) {
        const cx = ((c * 137) % w);
        const cy = h * 0.44 + ((c * 29) % 52);
        const rx = 56 + (c % 4) * 34;
        const ry = 10 + (c % 3) * 6;
        const cGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
        cGrad.addColorStop(0, 'rgba(196, 238, 255, 0.16)');
        cGrad.addColorStop(0.6, 'rgba(96, 165, 250, 0.07)');
        cGrad.addColorStop(1, 'rgba(59, 130, 246, 0.0)');
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Subtle distant geometric mountain/island ridge silhouette at the horizon line
      ctx.fillStyle = 'rgba(11, 31, 82, 0.46)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.60);
      const ridgePts = [
        [0.0, 0.59], [0.08, 0.565], [0.16, 0.585], [0.25, 0.55], [0.34, 0.58],
        [0.44, 0.56], [0.54, 0.585], [0.64, 0.562], [0.74, 0.578], [0.84, 0.552],
        [0.93, 0.575], [1.0, 0.59]
      ];
      for (const [rx, ry] of ridgePts) {
        ctx.lineTo(rx * w, ry * h);
      }
      ctx.lineTo(w, h * 0.68);
      ctx.lineTo(0, h * 0.68);
      ctx.closePath();
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  private createHologramPadTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const cx = size / 2;
      const cy = size / 2;

      const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, size * 0.5);
      bg.addColorStop(0.0, '#1C4B8F');
      bg.addColorStop(0.55, '#132B54');
      bg.addColorStop(0.88, '#0D1C38');
      bg.addColorStop(1.0, '#09142A');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      // Subtle holographic hex/grid micro-pattern
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      for (let g = 0; g < size; g += 24) {
        ctx.beginPath();
        ctx.moveTo(g, 0);
        ctx.lineTo(g, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, g);
        ctx.lineTo(size, g);
        ctx.stroke();
      }

      // Concentric glowing projection rings
      const rings: ReadonlyArray<readonly [number, number, string]> = [
        [232, 4, 'rgba(56, 189, 248, 0.85)'],
        [204, 2, 'rgba(125, 211, 252, 0.45)'],
        [156, 2.5, 'rgba(56, 189, 248, 0.62)'],
        [104, 1.5, 'rgba(186, 230, 253, 0.32)'],
        [52, 1.5, 'rgba(125, 211, 252, 0.4)']
      ];
      for (const [r, lw, col] of rings) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Radial degree tick marks
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const inner = i % 3 === 0 ? 196 : 210;
        const outer = 224;
        ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createHologramAuraTexture(): THREE.CanvasTexture {
    const w = 256;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0.0, 'rgba(56, 189, 248, 0.85)');
      grad.addColorStop(0.28, 'rgba(56, 189, 248, 0.28)');
      grad.addColorStop(0.7, 'rgba(96, 165, 250, 0.06)');
      grad.addColorStop(1.0, 'rgba(96, 165, 250, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical hologram scanlines
      ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
      for (let x = 0; x < w; x += 8) {
        ctx.fillRect(x, h * 0.35, 2, h * 0.65);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  private createLobbyDeckTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const cx = size / 2;
      const cy = size / 2;
      const base = ctx.createRadialGradient(cx, cy, 18, cx, cy, size * 0.5);
      base.addColorStop(0.0, '#1B3A75');
      base.addColorStop(0.26, '#142C5E');
      base.addColorStop(0.62, '#0F224A');
      base.addColorStop(1.0, '#0C1C3E');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);

      // Sleek radial metallic floor rings & locker deck accent lanes
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = 2;
      for (const r of [64, 118, 178, 232]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.16)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
        ctx.lineTo(cx + Math.cos(a) * 246, cy + Math.sin(a) * 246);
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const cx = size / 2;
      const cy = size / 2;
      const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.46);
      grad.addColorStop(0.0, 'rgba(5, 11, 26, 0.72)');
      grad.addColorStop(0.45, 'rgba(7, 16, 38, 0.36)');
      grad.addColorStop(0.8, 'rgba(7, 16, 38, 0.08)');
      grad.addColorStop(1.0, 'rgba(7, 16, 38, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createLockerBackdropWallTexture(): THREE.CanvasTexture {
    const w = 1024;
    const h = 384;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Soft translucent vertical energy fade (strongest near horizon floor, fading smoothly into sky)
      const bg = ctx.createLinearGradient(0, h, 0, 0);
      bg.addColorStop(0.0, 'rgba(56, 189, 248, 0.38)');
      bg.addColorStop(0.18, 'rgba(56, 189, 248, 0.16)');
      bg.addColorStop(0.55, 'rgba(96, 165, 250, 0.06)');
      bg.addColorStop(1.0, 'rgba(96, 165, 250, 0.0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle futuristic angled chevron accents & holographic bay grid lines
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
      ctx.lineWidth = 1.5;
      for (let x = 0; x <= w; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x, h * 0.25);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
      for (let y = h * 0.35; y < h; y += 44) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Crisp luminous horizontal base strip
      const rim = ctx.createLinearGradient(0, h - 18, 0, h);
      rim.addColorStop(0, 'rgba(186, 230, 253, 0.0)');
      rim.addColorStop(1, 'rgba(186, 230, 253, 0.72)');
      ctx.fillStyle = rim;
      ctx.fillRect(0, h - 18, w, 18);

      // Feather left and right outer edges cleanly to 0 alpha so curved cylinder has no hard seams
      ctx.globalCompositeOperation = 'destination-in';
      const edgeMask = ctx.createLinearGradient(0, 0, w, 0);
      edgeMask.addColorStop(0.0, 'rgba(255,255,255,0)');
      edgeMask.addColorStop(0.14, 'rgba(255,255,255,1)');
      edgeMask.addColorStop(0.86, 'rgba(255,255,255,1)');
      edgeMask.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.fillStyle = edgeMask;
      ctx.fillRect(0, 0, w, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public dispose(): void {
    for (const tex of this.textures) tex.dispose();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.textures.length = 0;
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
