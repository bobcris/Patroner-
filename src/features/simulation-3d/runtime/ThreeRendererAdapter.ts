/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { AvatarPoseId } from '../../../engine/simulation';
import type {
  ClothPin,
  GarmentPanelDescriptor,
  RendererCapabilityReport,
  RendererPickHit,
  RendererPort,
  SceneVisibilityFlags,
  SimulationCameraPreset,
  SimulationFrameOutput,
  SimulationVisualizationMode
} from '../ports/simulation-ports';
import { evaluateAvatarRadiusAtY } from '../worker/cloth-sim-kernel';

interface FabricVisualStyle {
  readonly baseHex: string;
  readonly weaveHex: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly pattern: 'plain' | 'twill' | 'satin' | 'denim' | 'knit';
}

const FABRIC_VISUAL_STYLES: Readonly<Record<string, FabricVisualStyle>> = {
  'wool-crepe': {
    baseHex: '#3A3835',
    weaveHex: '#4E4B47',
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.72,
    pattern: 'plain'
  },
  'cotton-twill': {
    baseHex: '#C7B89E',
    weaveHex: '#B6A58A',
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.18,
    sheenRoughness: 0.8,
    pattern: 'twill'
  },
  'silk-charmeuse': {
    baseHex: '#7D3C4A',
    weaveHex: '#944D5D',
    roughness: 0.36,
    metalness: 0.06,
    sheen: 0.82,
    sheenRoughness: 0.32,
    pattern: 'satin'
  },
  'linen-heavy': {
    baseHex: '#D8CEBC',
    weaveHex: '#C3B6A0',
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.12,
    sheenRoughness: 0.88,
    pattern: 'plain'
  },
  'selvedge-denim': {
    baseHex: '#2C3D55',
    weaveHex: '#4A5F7A',
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.2,
    sheenRoughness: 0.82,
    pattern: 'denim'
  },
  'ponte-roma': {
    baseHex: '#25282E',
    weaveHex: '#353A44',
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.7,
    pattern: 'knit'
  }
};

function createProceduralTextileTexture(style: FabricVisualStyle): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = style.baseHex;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = style.weaveHex;
    if (style.pattern === 'twill' || style.pattern === 'denim') {
      ctx.lineWidth = style.pattern === 'denim' ? 2 : 1.5;
      ctx.globalAlpha = style.pattern === 'denim' ? 0.36 : 0.28;
      for (let i = -size; i < size * 2; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.12;
      for (let y = 0; y < size; y += 4) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (style.pattern === 'satin') {
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 1;
      for (let x = 0; x < size; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
    } else if (style.pattern === 'knit') {
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.2;
      for (let y = 0; y < size; y += 8) {
        for (let x = 0; x < size; x += 6) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 3, y + 6);
          ctx.lineTo(x + 6, y);
          ctx.stroke();
        }
      }
    } else {
      // Plain weave (crepe / linen)
      ctx.globalAlpha = 0.22;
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
    }
    ctx.globalAlpha = 1.0;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.needsUpdate = true;
  return texture;
}

function createDressFormLinenTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Authentic tailoring ecru linen canvas
    ctx.fillStyle = '#DDD5C5';
    ctx.fillRect(0, 0, w, h);

    // Subtle woven linen slub
    ctx.strokeStyle = '#CFC5B1';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < w; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
    }
    for (let j = 0; j < h; j += 4) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(w, j);
      ctx.stroke();
    }

    // Couture black twill style tape lines (center front/back, princess seams, bust, waist, hip)
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = '#2B2926';
    ctx.lineWidth = 2.5;
    // Vertical seam guides (CF, CB, Side Seams)
    for (const xFrac of [0.0, 0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(xFrac * w, 0);
      ctx.lineTo(xFrac * w, h);
      ctx.stroke();
    }
    // Horizontal landmark tapes (bust, waist, hip)
    ctx.lineWidth = 3;
    for (const yFrac of [0.23, 0.44, 0.65]) {
      ctx.beginPath();
      ctx.moveTo(0, yFrac * h);
      ctx.lineTo(w, yFrac * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function buildDressFormTorsoGeometry(measurements: BodyMeasurements): THREE.BufferGeometry {
  const rings = 40;
  const cols = 48;
  const yBottom = 0.64;
  const yTop = 1.46;

  const positions = new Float32Array((rings + 1) * (cols + 1) * 3);
  const uvs = new Float32Array((rings + 1) * (cols + 1) * 2);
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const y = yTop + (yBottom - yTop) * v;
    const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
    // Smoothly tuck bottom base edge of dress form
    const baseTuck = v > 0.94 ? 1 - ((v - 0.94) / 0.06) * 0.12 : 1;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const theta = u * Math.PI * 2;
      const idx = r * (cols + 1) + c;
      positions[idx * 3] = Math.sin(theta) * rx * baseTuck;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = Math.cos(theta) * rz * baseTuck;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - v;
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = (r + 1) * (cols + 1) + c;
      const e = d + 1;
      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function heatmapColorForNormalized(
  tRaw: number,
  palette: 'strain' | 'pressure' | 'ease',
  outColor: THREE.Color
): void {
  const t = Math.min(1, Math.max(0, tRaw));
  if (palette === 'ease') {
    // Low ease (tight) = crimson, balanced = emerald, generous = slate blue
    if (t < 0.35) {
      outColor.setRGB(0.86 - t * 1.1, 0.22 + t * 1.5, 0.22 + t * 0.3);
    } else if (t < 0.7) {
      const k = (t - 0.35) / 0.35;
      outColor.setRGB(0.47 - k * 0.28, 0.74 - k * 0.06, 0.32 + k * 0.22);
    } else {
      const k = (t - 0.7) / 0.3;
      outColor.setRGB(0.19 + k * 0.08, 0.68 - k * 0.24, 0.54 + k * 0.34);
    }
    return;
  }

  if (palette === 'pressure') {
    // Cool slate-teal -> warm amber -> crimson
    if (t < 0.5) {
      const k = t * 2;
      outColor.setRGB(0.2 + k * 0.72, 0.48 + k * 0.26, 0.68 - k * 0.44);
    } else {
      const k = (t - 0.5) * 2;
      outColor.setRGB(0.92 - k * 0.08, 0.74 - k * 0.54, 0.24 - k * 0.08);
    }
    return;
  }

  // Strain: calm cobalt -> sage -> amber -> coral red
  if (t < 0.33) {
    const k = t / 0.33;
    outColor.setRGB(0.24 + k * 0.14, 0.45 + k * 0.28, 0.72 - k * 0.24);
  } else if (t < 0.66) {
    const k = (t - 0.33) / 0.33;
    outColor.setRGB(0.38 + k * 0.54, 0.73 - k * 0.06, 0.48 - k * 0.3);
  } else {
    const k = (t - 0.66) / 0.34;
    outColor.setRGB(0.92 - k * 0.08, 0.67 - k * 0.47, 0.18 - k * 0.02);
  }
}

export class ThreeRendererAdapter implements RendererPort {
  public capabilities: RendererCapabilityReport = {
    backend: 'fallback-unavailable',
    webGpuAttempted: false,
    webGpuAvailable: false,
    isSoftwareGl: false,
    rendererString: 'uninitialized'
  };

  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private avatarGroup: THREE.Group | null = null;
  private avatarTorsoMesh: THREE.Mesh | null = null;
  private dressFormLinenTex: THREE.CanvasTexture | null = null;

  private garmentMesh: THREE.Mesh | null = null;
  private garmentGeo: THREE.BufferGeometry | null = null;
  private garmentMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentHeatmapMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentWireMaterial: THREE.MeshBasicMaterial | null = null;
  private fabricTextureCache = new Map<string, THREE.CanvasTexture>();
  private activeFabricId = '';

  private pinsGroup: THREE.Group | null = null;
  private pinHeadGeo: THREE.SphereGeometry | null = null;
  private pinShaftGeo: THREE.CylinderGeometry | null = null;
  private pinHeadMat: THREE.MeshStandardMaterial | null = null;
  private pinShaftMat: THREE.MeshStandardMaterial | null = null;

  private studioGrid: THREE.GridHelper | null = null;
  private raycaster = new THREE.Raycaster();
  private lastFrame: SimulationFrameOutput | null = null;
  private panels: readonly GarmentPanelDescriptor[] = [];
  private visualizationMode: SimulationVisualizationMode = 'pbr-fabric';
  private selectedPieceId: string | null = null;
  private visibility: SceneVisibilityFlags = {
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    hiddenPieceIds: new Set()
  };

  private rafId: number | null = null;
  private renderScheduled = false;
  private afterDrawQueue: Array<() => void> = [];
  private disposed = false;

  public async mount(container: HTMLElement): Promise<RendererCapabilityReport> {
    this.container = container;
    this.disposed = false;

    // 1. Probe WebGPU capability honestly (NP-2 D-NP2-3 detection + deterministic WebGL2 fallback)
    let webGpuAttempted = false;
    let webGpuAvailable = false;
    try {
      const navWithGpu = navigator as Navigator & {
        gpu?: { requestAdapter?: () => Promise<unknown | null> };
      };
      if (navWithGpu?.gpu?.requestAdapter) {
        webGpuAttempted = true;
        const adapter = await navWithGpu.gpu.requestAdapter();
        webGpuAvailable = Boolean(adapter);
      }
    } catch {
      webGpuAvailable = false;
    }

    if (this.disposed) {
      return this.capabilities;
    }

    // 2. Mount reliable WebGL2 renderer (with automatic software-GL detection & guardrails)
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
    } catch (err) {
      this.capabilities = {
        backend: 'fallback-unavailable',
        webGpuAttempted,
        webGpuAvailable,
        isSoftwareGl: false,
        rendererString: 'WebGL2 unavailable',
        fallbackReason: err instanceof Error ? err.message : 'Unable to create WebGL2 context'
      };
      return this.capabilities;
    }

    const gl = renderer.getContext();
    let rendererString = 'WebGL2';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererString = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? 'WebGL2');
      }
    } catch {
      rendererString = 'WebGL2';
    }
    const isSoftwareGl = /swiftshader|llvmpipe|mesa|software/i.test(rendererString);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const width = Math.max(320, container.clientWidth || 800);
    const height = Math.max(240, container.clientHeight || 600);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('data-testid', 'sim3d-webgl-canvas');

    // Clear container safely before attaching WebGL canvas
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // 3. Scene, Camera, Environment IBL, Atelier Lighting Rig
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EAE6DE');
    this.scene = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    this.pmremGenerator = pmrem;
    this.envRT = envRT;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 30);
    camera.position.set(1.06, 1.18, 2.08);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.90, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.72;
    controls.maxDistance = 4.2;
    controls.minPolarAngle = 0.18;
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.addEventListener('change', () => this.requestRender());
    controls.update();
    this.controls = controls;

    // Three-point fashion studio lighting
    const hemiLight = new THREE.HemisphereLight('#F9F7F2', '#B5ADA0', 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFBF4', 1.45);
    keyLight.position.set(2.2, 3.4, 2.4);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 9;
      const d = 1.6;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#DFE9F5', 0.62);
    fillLight.position.set(-2.4, 2.0, 1.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFF1DC', 0.55);
    rimLight.position.set(0.2, 2.2, -2.6);
    scene.add(rimLight);

    // 4. Studio Plinth + Subtle Floor Grid
    const plinthGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.04, 48);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#DCD6CA',
      roughness: 0.9,
      metalness: 0.02
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.02;
    plinth.receiveShadow = !isSoftwareGl;
    plinth.name = 'studio-plinth';
    scene.add(plinth);

    const grid = new THREE.GridHelper(3.4, 17, '#B8B0A0', '#CFC8BA');
    grid.position.y = 0.001;
    grid.visible = this.visibility.showStudioGrid;
    this.studioGrid = grid;
    scene.add(grid);

    // 5. Composite Tailoring Dress-Form Group
    this.buildAvatarGroup({
      unit: 'cm',
      bust: 90,
      waist: 72,
      highHip: 90,
      lowHip: 98,
      waistToHip: 20,
      skirtLength: 60,
      acrossBack: 37
    });

    // 6. Garment Mesh & Materials
    this.garmentGeo = new THREE.BufferGeometry();
    this.garmentMaterial = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.3,
      sheenRoughness: 0.72,
      side: THREE.DoubleSide
    });
    this.garmentHeatmapMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    this.garmentWireMaterial = new THREE.MeshBasicMaterial({
      color: '#1C1917',
      wireframe: true
    });

    const garmentMesh = new THREE.Mesh(this.garmentGeo, this.garmentMaterial);
    garmentMesh.name = 'garment-cloth-mesh';
    garmentMesh.castShadow = !isSoftwareGl;
    garmentMesh.receiveShadow = !isSoftwareGl;
    garmentMesh.visible = this.visibility.showGarment;
    this.garmentMesh = garmentMesh;
    scene.add(garmentMesh);

    // 7. Couture Cloth Pins Group
    this.pinsGroup = new THREE.Group();
    this.pinsGroup.name = 'cloth-pins-group';
    this.pinHeadGeo = new THREE.SphereGeometry(0.011, 12, 12);
    this.pinShaftGeo = new THREE.CylinderGeometry(0.0016, 0.0012, 0.042, 8);
    this.pinHeadMat = new THREE.MeshStandardMaterial({
      color: '#C2593F',
      roughness: 0.25,
      metalness: 0.2
    });
    this.pinShaftMat = new THREE.MeshStandardMaterial({
      color: '#D6D3CD',
      roughness: 0.22,
      metalness: 0.85
    });
    scene.add(this.pinsGroup);

    this.capabilities = {
      backend: 'webgl2',
      webGpuAttempted,
      webGpuAvailable,
      isSoftwareGl,
      rendererString,
      fallbackReason: webGpuAvailable
        ? 'WebGPU adapter detected; running synchronized Three.js WebGL2 cloth pipeline for deterministic cross-browser parity'
        : 'WebGPU unavailable in browser runtime; automatically active on Three.js WebGL2 fallback'
    };

    this.requestRender();
    return this.capabilities;
  }

  private buildAvatarGroup(measurements: BodyMeasurements): void {
    if (!this.scene) return;
    if (this.avatarGroup) {
      this.scene.remove(this.avatarGroup);
      this.avatarGroup.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach(mat => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
    }

    const group = new THREE.Group();
    group.name = 'tailoring-dress-form';

    if (!this.dressFormLinenTex) {
      this.dressFormLinenTex = createDressFormLinenTexture();
    }

    // Sculpted Linen Torso
    const torsoGeo = buildDressFormTorsoGeometry(measurements);
    const torsoMat = new THREE.MeshStandardMaterial({
      map: this.dressFormLinenTex,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide
    });
    const torsoMesh = new THREE.Mesh(torsoGeo, torsoMat);
    torsoMesh.name = 'dress-form-torso';
    torsoMesh.receiveShadow = !this.capabilities.isSoftwareGl;
    torsoMesh.castShadow = !this.capabilities.isSoftwareGl;
    this.avatarTorsoMesh = torsoMesh;
    group.add(torsoMesh);

    // Bottom walnut base cap of torso
    const baseCapGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.02, 24);
    const walnutMat = new THREE.MeshStandardMaterial({
      color: '#3D2B1F',
      roughness: 0.45,
      metalness: 0.08
    });
    const baseCap = new THREE.Mesh(baseCapGeo, walnutMat);
    baseCap.position.y = 0.64;
    group.add(baseCap);

    // Brushed brass neck collar + turned walnut finial
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#B89B5E',
      roughness: 0.34,
      metalness: 0.78
    });
    const neckCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.072, 0.032, 28), brassMat);
    neckCollar.position.y = 1.472;
    group.add(neckCollar);

    const finialStem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.048, 0.05, 24), walnutMat);
    finialStem.position.y = 1.51;
    group.add(finialStem);

    const finialCap = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 16), walnutMat);
    finialCap.position.y = 1.545;
    group.add(finialCap);

    // Steel center stand pole + weighted tripod legs
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#2B2B2E',
      roughness: 0.42,
      metalness: 0.72
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.64, 16), steelMat);
    pole.position.y = 0.32;
    group.add(pole);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.055, 20), steelMat);
    hub.position.y = 0.08;
    group.add(hub);

    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.02, 0.24), steelMat);
      leg.position.set(Math.sin(angle) * 0.11, 0.042, Math.cos(angle) * 0.11);
      leg.rotation.y = angle;
      leg.rotation.x = 0.22;
      group.add(leg);
    }

    group.visible = this.visibility.showAvatar;
    this.avatarGroup = group;
    this.scene.add(group);
  }

  public updateAvatarMeasurements(measurements: BodyMeasurements, _poseId: AvatarPoseId): void {
    if (this.disposed || !this.scene) return;
    this.buildAvatarGroup(measurements);
    this.requestRender();
  }

  public updateGarmentMesh(frame: SimulationFrameOutput, fabric: EnhancedFabricProperty): void {
    if (this.disposed || !this.garmentGeo || !this.garmentMesh || !this.garmentMaterial) return;
    this.lastFrame = frame;
    if (frame.panels) {
      this.panels = frame.panels;
    }

    const posAttr = this.garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.array.length !== frame.positions.length) {
      this.garmentGeo.setAttribute('position', new THREE.BufferAttribute(frame.positions, 3));
      this.garmentGeo.setAttribute('normal', new THREE.BufferAttribute(frame.normals, 3));
      if (frame.uvs) {
        this.garmentGeo.setAttribute('uv', new THREE.BufferAttribute(frame.uvs, 2));
      }
      if (frame.indices) {
        this.garmentGeo.setIndex(new THREE.BufferAttribute(frame.indices, 1));
      }
    } else {
      (posAttr.array as Float32Array).set(frame.positions);
      posAttr.needsUpdate = true;
      const normAttr = this.garmentGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
      if (normAttr && normAttr.array.length === frame.normals.length) {
        (normAttr.array as Float32Array).set(frame.normals);
        normAttr.needsUpdate = true;
      }
    }
    this.garmentGeo.computeBoundingSphere();

    // Update PBR fabric texture if fabric changed
    if (this.activeFabricId !== fabric.id) {
      this.activeFabricId = fabric.id;
      const style = FABRIC_VISUAL_STYLES[fabric.id] ?? FABRIC_VISUAL_STYLES['wool-crepe'];
      let tex = this.fabricTextureCache.get(fabric.id);
      if (!tex) {
        tex = createProceduralTextileTexture(style);
        this.fabricTextureCache.set(fabric.id, tex);
      }
      this.garmentMaterial.map = tex;
      this.garmentMaterial.roughness = style.roughness;
      this.garmentMaterial.metalness = style.metalness;
      this.garmentMaterial.sheen = style.sheen;
      this.garmentMaterial.sheenRoughness = style.sheenRoughness;
      this.garmentMaterial.needsUpdate = true;
    }

    this.applyGarmentVisualizationAndColors();
    this.requestRender();
  }

  private applyGarmentVisualizationAndColors(): void {
    if (!this.garmentMesh || !this.garmentGeo || !this.lastFrame) return;

    if (this.visualizationMode === 'wireframe') {
      this.garmentMesh.material = this.garmentWireMaterial!;
      return;
    }

    if (this.visualizationMode === 'pbr-fabric') {
      this.garmentMesh.material = this.garmentMaterial!;
      // Subtle tint when a specific piece is selected
      this.garmentMaterial!.color.set(this.selectedPieceId ? '#F8F4EC' : '#FFFFFF');
      return;
    }

    // Heatmap vertex colors (strain / pressure / ease)
    const vCount = this.lastFrame.positions.length / 3;
    let colorAttr = this.garmentGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colorAttr || colorAttr.count !== vCount) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(vCount * 3), 3);
      this.garmentGeo.setAttribute('color', colorAttr);
    }
    const arr = colorAttr.array as Float32Array;
    const tmp = new THREE.Color();

    for (let i = 0; i < vCount; i++) {
      if (this.visualizationMode === 'strain') {
        heatmapColorForNormalized(this.lastFrame.strainMap[i] / 6.0, 'strain', tmp);
      } else if (this.visualizationMode === 'pressure') {
        heatmapColorForNormalized(this.lastFrame.pressureMap[i] / 1.8, 'pressure', tmp);
      } else {
        heatmapColorForNormalized((this.lastFrame.easeMap[i] + 1.0) / 14.0, 'ease', tmp);
      }
      arr[i * 3] = tmp.r;
      arr[i * 3 + 1] = tmp.g;
      arr[i * 3 + 2] = tmp.b;
    }
    colorAttr.needsUpdate = true;
    this.garmentMesh.material = this.garmentHeatmapMaterial!;
  }

  public setVisualizationMode(mode: SimulationVisualizationMode): void {
    this.visualizationMode = mode;
    this.applyGarmentVisualizationAndColors();
    this.requestRender();
  }

  public setPins(pins: readonly ClothPin[]): void {
    if (!this.pinsGroup || !this.pinHeadGeo || !this.pinShaftGeo || !this.pinHeadMat || !this.pinShaftMat) {
      return;
    }
    while (this.pinsGroup.children.length > 0) {
      this.pinsGroup.remove(this.pinsGroup.children[0]);
    }

    for (const pin of pins) {
      const marker = new THREE.Group();
      marker.position.set(pin.position[0], pin.position[1], pin.position[2]);

      // Orient pin outward radially from vertical torso axis
      const radialDir = new THREE.Vector3(pin.position[0], 0.12, pin.position[2]).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      marker.quaternion.setFromUnitVectors(up, radialDir);

      const shaft = new THREE.Mesh(this.pinShaftGeo, this.pinShaftMat);
      shaft.position.y = 0.018;
      marker.add(shaft);

      const head = new THREE.Mesh(this.pinHeadGeo, this.pinHeadMat);
      head.position.y = 0.04;
      marker.add(head);

      this.pinsGroup.add(marker);
    }
    this.pinsGroup.visible = this.visibility.showPins;
    this.requestRender();
  }

  public setSelectedPieceId(pieceId: string | null): void {
    this.selectedPieceId = pieceId;
    this.applyGarmentVisualizationAndColors();
    this.requestRender();
  }

  public setSceneVisibility(flags: SceneVisibilityFlags): void {
    this.visibility = flags;
    if (this.avatarGroup) this.avatarGroup.visible = flags.showAvatar;
    if (this.garmentMesh) this.garmentMesh.visible = flags.showGarment;
    if (this.pinsGroup) this.pinsGroup.visible = flags.showPins;
    if (this.studioGrid) this.studioGrid.visible = flags.showStudioGrid;
    this.requestRender();
  }

  public setCameraPreset(preset: SimulationCameraPreset): void {
    if (!this.camera || !this.controls) return;
    const target = new THREE.Vector3(0, 0.90, 0);
    switch (preset) {
      case 'front':
        this.camera.position.set(0, 1.02, 2.35);
        break;
      case 'back':
        this.camera.position.set(0, 1.02, -2.35);
        break;
      case 'left':
        this.camera.position.set(-2.35, 1.02, 0);
        break;
      case 'right':
        this.camera.position.set(2.35, 1.02, 0);
        break;
      case 'top':
        this.camera.position.set(0, 2.75, 0.50);
        target.set(0, 0.95, 0);
        break;
      case 'three-quarter':
      default:
        this.camera.position.set(1.06, 1.18, 2.08);
        break;
    }
    this.controls.target.copy(target);
    this.controls.update();
    this.requestRender();
  }

  public pickAtClientPoint(clientX: number, clientY: number): RendererPickHit | null {
    if (!this.renderer || !this.camera || !this.scene) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // 1. Check garment mesh first
    if (this.garmentMesh && this.garmentMesh.visible) {
      const hits = this.raycaster.intersectObject(this.garmentMesh, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const faceIndex = hit.faceIndex ?? 0;
        const panel =
          this.panels.find(
            p => faceIndex >= p.triangleStart && faceIndex < p.triangleStart + p.triangleCount
          ) ?? this.panels[0];
        const vertexIndex = hit.face?.a ?? 0;
        return {
          hitType: 'garment-panel',
          pieceId: panel?.pieceId ?? 'panel-1',
          pieceCode: panel?.pieceCode ?? 'P1',
          panelName: panel?.name ?? 'Garment Panel',
          vertexIndex,
          worldPoint: [hit.point.x, hit.point.y, hit.point.z]
        };
      }
    }

    // 2. Fallback to dress-form torso anatomical zone
    if (this.avatarTorsoMesh && this.avatarGroup?.visible) {
      const hits = this.raycaster.intersectObject(this.avatarTorsoMesh, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const y = hit.point.y;
        const zone =
          y >= 1.32
            ? { id: 'shoulder', label: 'Shoulder & Neckline Zone' }
            : y >= 1.15
              ? { id: 'bust', label: 'Bust Circumference Zone' }
              : y >= 0.96
                ? { id: 'waist', label: 'Natural Waist Zone' }
                : { id: 'hip', label: 'Hip & Pelvis Zone' };
        return {
          hitType: 'avatar-zone',
          zoneId: zone.id,
          zoneLabel: zone.label,
          worldPoint: [hit.point.x, hit.point.y, hit.point.z]
        };
      }
    }

    return null;
  }

  public requestRender(): void {
    if (this.disposed || this.renderScheduled) return;
    this.renderScheduled = true;
    this.rafId = window.requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.rafId = null;
      if (this.disposed || !this.renderer || !this.scene || !this.camera) return;
      this.controls?.update();
      this.renderer.render(this.scene, this.camera);
      const callbacks = this.afterDrawQueue.splice(0, this.afterDrawQueue.length);
      for (const cb of callbacks) {
        cb();
      }
    });
  }

  public afterDraw(callback: () => void): void {
    if (this.disposed) return;
    this.afterDrawQueue.push(callback);
    this.requestRender();
  }

  public resize(width: number, height: number): void {
    if (this.disposed || !this.renderer || !this.camera) return;
    const w = Math.max(160, Math.floor(width));
    const h = Math.max(160, Math.floor(height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.requestRender();
  }

  public dispose(): void {
    this.disposed = true;
    this.afterDrawQueue.length = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.controls?.dispose();
    this.controls = null;

    this.garmentGeo?.dispose();
    this.garmentMaterial?.dispose();
    this.garmentHeatmapMaterial?.dispose();
    this.garmentWireMaterial?.dispose();
    this.pinHeadGeo?.dispose();
    this.pinShaftGeo?.dispose();
    this.pinHeadMat?.dispose();
    this.pinShaftMat?.dispose();
    this.dressFormLinenTex?.dispose();
    for (const tex of this.fabricTextureCache.values()) {
      tex.dispose();
    }
    this.fabricTextureCache.clear();

    if (this.scene) {
      this.scene.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach(m => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
    }

    this.envRT?.dispose();
    this.pmremGenerator?.dispose();
    this.renderer?.dispose();
    if (this.container && this.renderer?.domElement && this.container.contains(this.renderer.domElement)) {
      this.container.removeChild(this.renderer.domElement);
    }

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.container = null;
  }
}
