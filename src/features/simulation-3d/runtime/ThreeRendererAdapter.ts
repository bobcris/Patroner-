/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type {
  AvatarDisplayStyle,
  ClothPin,
  ClothTack,
  ExtendedAvatarPoseId,
  GarmentAppearanceOptions,
  GarmentPanelDescriptor,
  RendererCapabilityReport,
  RendererPickHit,
  RendererPort,
  SceneVisibilityFlags,
  SimulationCameraPreset,
  SimulationFrameOutput,
  SimulationLightingPreset,
  SimulationVisualizationMode
} from '../ports/simulation-ports';
import {
  evaluateAvatarRadiusAtY,
  evaluatePoseCenterOffsetAtY
} from '../worker/cloth-sim-kernel';

// Enable open-source three-mesh-bvh accelerated raycasting on Three.js meshes with boundsTree
type BvhGeometry = THREE.BufferGeometry & { boundsTree?: MeshBVH };

interface FabricVisualStyle {
  readonly baseHex: string;
  readonly weaveHex: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly sheen: number;
  readonly sheenRoughness: number;
  readonly bumpScale: number;
  readonly pattern: 'plain' | 'twill' | 'satin' | 'denim' | 'knit';
}

const FABRIC_VISUAL_STYLES: Readonly<Record<string, FabricVisualStyle>> = {
  'wool-crepe': {
    baseHex: '#3A3835',
    weaveHex: '#504D48',
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.72,
    bumpScale: 0.0045,
    pattern: 'plain'
  },
  'cotton-twill': {
    baseHex: '#C7B89E',
    weaveHex: '#B2A084',
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.2,
    sheenRoughness: 0.78,
    bumpScale: 0.004,
    pattern: 'twill'
  },
  'silk-charmeuse': {
    baseHex: '#7D3C4A',
    weaveHex: '#9C5262',
    roughness: 0.32,
    metalness: 0.08,
    sheen: 0.88,
    sheenRoughness: 0.28,
    bumpScale: 0.0018,
    pattern: 'satin'
  },
  'linen-heavy': {
    baseHex: '#D8CEBC',
    weaveHex: '#C0B29A',
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.14,
    sheenRoughness: 0.86,
    bumpScale: 0.006,
    pattern: 'plain'
  },
  'selvedge-denim': {
    baseHex: '#2C3D55',
    weaveHex: '#4E6584',
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.82,
    bumpScale: 0.0065,
    pattern: 'denim'
  },
  'ponte-roma': {
    baseHex: '#25282E',
    weaveHex: '#393E48',
    roughness: 0.74,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.68,
    bumpScale: 0.0042,
    pattern: 'knit'
  }
};

function createProceduralTextileMaps(style: FabricVisualStyle): {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
} {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (ctx && bCtx) {
    ctx.fillStyle = style.baseHex;
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    ctx.strokeStyle = style.weaveHex;
    bCtx.strokeStyle = '#C8C8C8';

    if (style.pattern === 'twill' || style.pattern === 'denim') {
      ctx.lineWidth = style.pattern === 'denim' ? 2.2 : 1.5;
      ctx.globalAlpha = style.pattern === 'denim' ? 0.38 : 0.28;
      bCtx.lineWidth = 2;
      bCtx.globalAlpha = 0.55;
      for (let i = -size; i < size * 2; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();

        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i + size, size);
        bCtx.stroke();
      }
      ctx.globalAlpha = 0.14;
      for (let y = 0; y < size; y += 4) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (style.pattern === 'satin') {
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = 1;
      bCtx.globalAlpha = 0.25;
      bCtx.lineWidth = 1;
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
    } else if (style.pattern === 'knit') {
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 1.3;
      bCtx.globalAlpha = 0.45;
      bCtx.lineWidth = 1.4;
      for (let y = 0; y < size; y += 8) {
        for (let x = 0; x < size; x += 6) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 3, y + 6);
          ctx.lineTo(x + 6, y);
          ctx.stroke();
          bCtx.beginPath();
          bCtx.moveTo(x, y);
          bCtx.lineTo(x + 3, y + 6);
          bCtx.lineTo(x + 6, y);
          bCtx.stroke();
        }
      }
    } else {
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      bCtx.globalAlpha = 0.42;
      bCtx.lineWidth = 1;
      for (let p = 0; p < size; p += 5) {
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
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(5, 5);
  albedo.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(5, 5);
  bump.needsUpdate = true;

  return { albedo, bump };
}

function createDressFormLinenTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#DDD5C5';
    ctx.fillRect(0, 0, w, h);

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

    // Couture black twill style tape lines (CF, CB, Side Seams, Bust, Waist, Hip)
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = '#2B2926';
    ctx.lineWidth = 2.5;
    for (const xFrac of [0.0, 0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(xFrac * w, 0);
      ctx.lineTo(xFrac * w, h);
      ctx.stroke();
    }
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

function buildDressFormTorsoGeometry(
  measurements: BodyMeasurements,
  poseId: ExtendedAvatarPoseId
): BvhGeometry {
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
    const poseOff = evaluatePoseCenterOffsetAtY(y, poseId);
    const baseTuck = v > 0.94 ? 1 - ((v - 0.94) / 0.06) * 0.12 : 1;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const theta = u * Math.PI * 2;
      const idx = r * (cols + 1) + c;
      positions[idx * 3] = poseOff.cx + Math.sin(theta) * rx * baseTuck;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = poseOff.cz + Math.cos(theta) * rz * poseOff.zScale * baseTuck;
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

  const geo = new THREE.BufferGeometry() as BvhGeometry;
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.boundsTree = new MeshBVH(geo);
  return geo;
}

/**
 * Authentic CLO3D 8-Stop Diagnostic Fit Map Spectrum:
 * Blue (#1D4ED8) -> Cyan (#06B6D4) -> Teal (#10B981) -> Lime (#84CC16)
 * -> Yellow (#FACC15) -> Amber (#F59E0B) -> Orange (#F97316) -> Crimson (#DC2626)
 */
const CLO_SPECTRUM_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [0.11, 0.31, 0.85], // 0.00 Blue (Relaxed / 0 kPa / 100%)
  [0.02, 0.71, 0.83], // 0.16 Cyan
  [0.06, 0.73, 0.51], // 0.33 Emerald
  [0.52, 0.80, 0.09], // 0.50 Lime
  [0.98, 0.80, 0.08], // 0.66 Yellow
  [0.97, 0.55, 0.07], // 0.82 Orange
  [0.86, 0.15, 0.15]  // 1.00 Crimson Red (Max Stress/Strain/Pressure)
];

function sampleClo8ColorSpectrum(tRaw: number, outColor: THREE.Color): void {
  const t = Math.min(1, Math.max(0, tRaw));
  const scaled = t * (CLO_SPECTRUM_STOPS.length - 1);
  const idx = Math.min(CLO_SPECTRUM_STOPS.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const c0 = CLO_SPECTRUM_STOPS[idx];
  const c1 = CLO_SPECTRUM_STOPS[idx + 1];
  // Convert sRGB palette stops into linear working color space so heatmaps stay vivid under ACESFilmic
  outColor.setRGB(
    c0[0] + (c1[0] - c0[0]) * frac,
    c0[1] + (c1[1] - c0[1]) * frac,
    c0[2] + (c1[2] - c0[2]) * frac,
    THREE.SRGBColorSpace
  );
}

function heatmapColorForNormalized(
  tRaw: number,
  palette: 'stress' | 'strain' | 'pressure' | 'ease',
  outColor: THREE.Color
): void {
  const t = Math.min(1, Math.max(0, tRaw));
  if (palette === 'ease') {
    // CLO3D Fit Map (Tightness): Low ease -> Red ("Can't Wear"), Mid -> Green ("Wearable"), High -> Cyan-Blue
    sampleClo8ColorSpectrum(1 - t, outColor);
    return;
  }
  sampleClo8ColorSpectrum(t, outColor);
}

interface LightingConfig {
  readonly bgHex: string;
  readonly plinthHex: string;
  readonly gridCenterHex: string;
  readonly gridLineHex: string;
  readonly hemiSky: string;
  readonly hemiGround: string;
  readonly hemiIntensity: number;
  readonly keyColor: string;
  readonly keyIntensity: number;
  readonly keyPos: readonly [number, number, number];
  readonly fillColor: string;
  readonly fillIntensity: number;
  readonly rimColor: string;
  readonly rimIntensity: number;
  readonly exposure: number;
}

const LIGHTING_PRESETS: Readonly<Record<SimulationLightingPreset, LightingConfig>> = {
  'atelier-daylight': {
    bgHex: '#EAE6DE',
    plinthHex: '#DCD6CA',
    gridCenterHex: '#B8B0A0',
    gridLineHex: '#CFC8BA',
    hemiSky: '#FBF9F5',
    hemiGround: '#B5ADA0',
    hemiIntensity: 0.78,
    keyColor: '#FFFBF4',
    keyIntensity: 1.48,
    keyPos: [2.2, 3.4, 2.4],
    fillColor: '#DFE9F5',
    fillIntensity: 0.64,
    rimColor: '#FFF1DC',
    rimIntensity: 0.56,
    exposure: 1.04
  },
  'runway-spot': {
    bgHex: '#1C1B1A',
    plinthHex: '#282624',
    gridCenterHex: '#4A4640',
    gridLineHex: '#33302C',
    hemiSky: '#D6D2CA',
    hemiGround: '#1E1D1B',
    hemiIntensity: 0.42,
    keyColor: '#FFF7E8',
    keyIntensity: 2.25,
    keyPos: [0.8, 3.8, 1.8],
    fillColor: '#B8C4D8',
    fillIntensity: 0.35,
    rimColor: '#F5D5A8',
    rimIntensity: 1.15,
    exposure: 1.1
  },
  'dramatic-rim': {
    bgHex: '#111318',
    plinthHex: '#1B1E26',
    gridCenterHex: '#383F52',
    gridLineHex: '#242936',
    hemiSky: '#8AA4D6',
    hemiGround: '#101218',
    hemiIntensity: 0.35,
    keyColor: '#FFE8CC',
    keyIntensity: 1.5,
    keyPos: [2.6, 2.6, 1.4],
    fillColor: '#6E95D6',
    fillIntensity: 0.68,
    rimColor: '#FFB870',
    rimIntensity: 1.75,
    exposure: 1.12
  },
  'dark-cyclorama': {
    bgHex: '#25272C',
    plinthHex: '#32353C',
    gridCenterHex: '#505560',
    gridLineHex: '#3A3E47',
    hemiSky: '#F0F2F7',
    hemiGround: '#24262B',
    hemiIntensity: 0.62,
    keyColor: '#FFFFFF',
    keyIntensity: 1.65,
    keyPos: [1.8, 3.2, 2.5],
    fillColor: '#D4E0F2',
    fillIntensity: 0.58,
    rimColor: '#E5EDF8',
    rimIntensity: 0.85,
    exposure: 1.06
  }
};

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

  private hemiLight: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private plinthMesh: THREE.Mesh | null = null;
  private studioGrid: THREE.GridHelper | null = null;

  private avatarGroup: THREE.Group | null = null;
  private avatarTorsoMesh: THREE.Mesh | null = null;
  private arrangementGroup: THREE.Group | null = null;
  private dressFormLinenTex: THREE.CanvasTexture | null = null;
  private lastMeasurements: BodyMeasurements | null = null;
  private lastPoseId: ExtendedAvatarPoseId = 'CANONICAL_A_POSE';
  private avatarStyle: AvatarDisplayStyle = 'linen-form';

  private garmentMesh: THREE.Mesh | null = null;
  private garmentGeo: BvhGeometry | null = null;
  private garmentMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentThickMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentMonochromeMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentTranslucentMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentHeatmapMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentWireMaterial: THREE.MeshBasicMaterial | null = null;
  private fabricTextureCache = new Map<
    string,
    { readonly albedo: THREE.CanvasTexture; readonly bump: THREE.CanvasTexture }
  >();
  private activeFabricId = '';
  private appearance: GarmentAppearanceOptions = {
    colorwayHex: null,
    strengthenActive: false,
    frozenActive: false,
    thicknessMm: 1.4
  };

  private seamLines: THREE.LineSegments | null = null;
  private seamGeo: THREE.BufferGeometry | null = null;
  private seamMat: THREE.LineBasicMaterial | null = null;
  private seamEdgeIndices: Uint32Array | null = null;

  private tackLines: THREE.LineSegments | null = null;
  private tackGeo: THREE.BufferGeometry | null = null;
  private tackMat: THREE.LineBasicMaterial | null = null;
  private activeTacks: readonly ClothTack[] = [];

  private pinsGroup: THREE.Group | null = null;
  private pinHeadGeo: THREE.SphereGeometry | null = null;
  private pinShaftGeo: THREE.CylinderGeometry | null = null;
  private pinHeadMat: THREE.MeshStandardMaterial | null = null;
  private pinShaftMat: THREE.MeshStandardMaterial | null = null;

  private raycaster = new THREE.Raycaster();
  private tmpColor = new THREE.Color();
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpPlane = new THREE.Plane();
  private tmpNdc = new THREE.Vector2();

  private lastFrame: SimulationFrameOutput | null = null;
  private panels: readonly GarmentPanelDescriptor[] = [];
  private visualizationMode: SimulationVisualizationMode = 'pbr-fabric';
  private lightingPreset: SimulationLightingPreset = 'atelier-daylight';
  private turntableEnabled = false;
  private selectedPieceId: string | null = null;
  private visibility: SceneVisibilityFlags = {
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    showSeamLines: true,
    showArrangementPoints: false,
    hiddenPieceIds: new Set()
  };

  private rafId: number | null = null;
  private renderScheduled = false;
  private afterDrawQueue: Array<() => void> = [];
  private disposed = false;

  public async mount(container: HTMLElement): Promise<RendererCapabilityReport> {
    this.container = container;
    this.disposed = false;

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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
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

    // Clear container safely before attaching WebGL canvas (no innerHTML)
    container.replaceChildren(renderer.domElement);
    this.renderer = renderer;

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

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 30);
    camera.position.set(1.16, 1.14, 2.38);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.94, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.65;
    controls.maxDistance = 4.2;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.autoRotateSpeed = 1.8;
    controls.addEventListener('change', () => this.requestRender());
    controls.update();
    this.controls = controls;

    // Three-point haute couture studio lighting rig
    const hemiLight = new THREE.HemisphereLight('#FBF9F5', '#B5ADA0', 0.78);
    this.hemiLight = hemiLight;
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFFBF4', 1.48);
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
    this.keyLight = keyLight;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#DFE9F5', 0.64);
    fillLight.position.set(-2.4, 2.0, 1.5);
    this.fillLight = fillLight;
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFF1DC', 0.56);
    rimLight.position.set(0.2, 2.2, -2.6);
    this.rimLight = rimLight;
    scene.add(rimLight);

    // Studio Plinth + Floor Grid
    const plinthGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.04, 56);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#DCD6CA',
      roughness: 0.88,
      metalness: 0.04
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.02;
    plinth.receiveShadow = !isSoftwareGl;
    plinth.name = 'studio-plinth';
    this.plinthMesh = plinth;
    scene.add(plinth);

    this.rebuildStudioGrid('#B8B0A0', '#CFC8BA');

    // Default dress form + arrangement points
    const defaultMeas: BodyMeasurements = {
      unit: 'cm',
      bust: 90,
      waist: 72,
      highHip: 90,
      lowHip: 98,
      waistToHip: 20,
      skirtLength: 60,
      acrossBack: 37
    };
    this.lastMeasurements = defaultMeas;
    this.buildAvatarGroup(defaultMeas, this.lastPoseId, this.avatarStyle);

    // Garment Mesh & CLO3D Surface Materials
    this.garmentGeo = new THREE.BufferGeometry() as BvhGeometry;
    this.garmentMaterial = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.35,
      sheenRoughness: 0.7,
      bumpScale: 0.004,
      side: THREE.DoubleSide
    });
    this.garmentThickMaterial = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.76,
      metalness: 0.02,
      sheen: 0.45,
      sheenRoughness: 0.58,
      clearcoat: 0.12,
      clearcoatRoughness: 0.65,
      bumpScale: 0.0075,
      side: THREE.DoubleSide
    });
    this.garmentMonochromeMaterial = new THREE.MeshStandardMaterial({
      color: '#E5E0D6',
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    this.garmentTranslucentMaterial = new THREE.MeshPhysicalMaterial({
      color: '#F4F0E8',
      roughness: 0.42,
      metalness: 0.0,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.garmentHeatmapMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.35,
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
    // Hook three-mesh-bvh accelerated raycast
    garmentMesh.raycast = acceleratedRaycast;
    this.garmentMesh = garmentMesh;
    scene.add(garmentMesh);

    // 3D Couture Sewing Seam Lines
    this.seamGeo = new THREE.BufferGeometry();
    this.seamMat = new THREE.LineBasicMaterial({
      color: '#C8A054',
      transparent: true,
      opacity: 0.78
    });
    this.seamLines = new THREE.LineSegments(this.seamGeo, this.seamMat);
    this.seamLines.name = 'garment-seam-lines';
    this.seamLines.visible = this.visibility.showSeamLines;
    scene.add(this.seamLines);

    // 3D Tack / Basting Stitch Lines
    this.tackGeo = new THREE.BufferGeometry();
    this.tackMat = new THREE.LineBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.95
    });
    this.tackLines = new THREE.LineSegments(this.tackGeo, this.tackMat);
    this.tackLines.name = 'garment-tack-lines';
    scene.add(this.tackLines);

    // Couture Cloth Pins Group
    this.pinsGroup = new THREE.Group();
    this.pinsGroup.name = 'cloth-pins-group';
    this.pinHeadGeo = new THREE.SphereGeometry(0.011, 12, 12);
    this.pinShaftGeo = new THREE.CylinderGeometry(0.0016, 0.0012, 0.044, 8);
    this.pinHeadMat = new THREE.MeshStandardMaterial({
      color: '#C2593F',
      roughness: 0.25,
      metalness: 0.22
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
        ? 'WebGPU adapter detected; running synchronized Three.js WebGL2 + three-mesh-bvh cloth pipeline'
        : 'WebGPU unavailable in browser runtime; active on Three.js WebGL2 + three-mesh-bvh pipeline'
    };

    this.applyLightingPreset(this.lightingPreset);
    this.requestRender();
    return this.capabilities;
  }

  private rebuildStudioGrid(centerHex: string, lineHex: string): void {
    if (!this.scene) return;
    if (this.studioGrid) {
      this.scene.remove(this.studioGrid);
      this.studioGrid.geometry.dispose();
      if (Array.isArray(this.studioGrid.material)) {
        this.studioGrid.material.forEach(m => m.dispose());
      } else {
        this.studioGrid.material.dispose();
      }
    }
    const grid = new THREE.GridHelper(3.4, 17, centerHex, lineHex);
    grid.position.y = 0.001;
    grid.visible = this.visibility.showStudioGrid;
    this.studioGrid = grid;
    this.scene.add(grid);
  }

  private buildAvatarGroup(
    measurements: BodyMeasurements,
    poseId: ExtendedAvatarPoseId,
    avatarStyle: AvatarDisplayStyle
  ): void {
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
    if (this.arrangementGroup) {
      this.scene.remove(this.arrangementGroup);
      this.arrangementGroup.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
          ((obj as THREE.Mesh).material as THREE.Material).dispose();
        }
      });
      this.arrangementGroup = null;
    }

    const group = new THREE.Group();
    group.name = 'tailoring-dress-form';

    if (!this.dressFormLinenTex) {
      this.dressFormLinenTex = createDressFormLinenTexture();
    }

    const torsoGeo = buildDressFormTorsoGeometry(measurements, poseId);
    let torsoMat: THREE.Material;
    if (avatarStyle === 'studio-mannequin') {
      torsoMat = new THREE.MeshPhysicalMaterial({
        color: '#EAE5DC',
        roughness: 0.42,
        metalness: 0.02,
        clearcoat: 0.18,
        clearcoatRoughness: 0.4,
        side: THREE.DoubleSide
      });
    } else if (avatarStyle === 'xray-glass') {
      torsoMat = new THREE.MeshPhysicalMaterial({
        color: '#9CC7E8',
        roughness: 0.25,
        metalness: 0.0,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide
      });
    } else if (avatarStyle === 'wireframe') {
      torsoMat = new THREE.MeshBasicMaterial({
        color: '#6B7280',
        wireframe: true
      });
    } else {
      torsoMat = new THREE.MeshStandardMaterial({
        map: this.dressFormLinenTex,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide
      });
    }

    const torsoMesh = new THREE.Mesh(torsoGeo, torsoMat);
    torsoMesh.name = 'dress-form-torso';
    torsoMesh.receiveShadow = !this.capabilities.isSoftwareGl;
    torsoMesh.castShadow = !this.capabilities.isSoftwareGl;
    torsoMesh.raycast = acceleratedRaycast;
    this.avatarTorsoMesh = torsoMesh;
    group.add(torsoMesh);

    // Sculpted articulated wooden/linen shoulder caps & pose arms for Studio Mannequin / Pose feedback
    const shoulderY = 1.36;
    const { rx: shRx } = evaluateAvatarRadiusAtY(shoulderY, measurements);
    const armMat =
      avatarStyle === 'xray-glass'
        ? new THREE.MeshPhysicalMaterial({
            color: '#9CC7E8',
            transparent: true,
            opacity: 0.28,
            roughness: 0.3
          })
        : avatarStyle === 'wireframe'
          ? new THREE.MeshBasicMaterial({ color: '#6B7280', wireframe: true })
          : new THREE.MeshStandardMaterial({
              color: avatarStyle === 'studio-mannequin' ? '#E4DFD5' : '#C9BFA9',
              roughness: 0.72,
              metalness: 0.02
            });

    const armPitchL =
      poseId === 'ARM_FORWARD_45' ? -0.75 : poseId === 'RUNWAY_STRIDE' ? -0.22 : 0.05;
    const armPitchR =
      poseId === 'ARM_FORWARD_45' ? -0.75 : poseId === 'RUNWAY_STRIDE' ? 0.26 : 0.05;
    const armSplay = poseId === 'CANONICAL_A_POSE' ? 0.28 : poseId === 'TAILORED_STAND' ? 0.14 : 0.18;

    for (const side of [-1, 1] as const) {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(side * (shRx + 0.012), shoulderY, 0);
      shoulderPivot.rotation.z = side * armSplay;
      shoulderPivot.rotation.x = side < 0 ? armPitchL : armPitchR;

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 16, 14), armMat);
      shoulderPivot.add(cap);

      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.26, 14), armMat);
      upperArm.position.y = -0.14;
      shoulderPivot.add(upperArm);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), armMat);
      elbow.position.y = -0.27;
      shoulderPivot.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.23, 12), armMat);
      forearm.position.y = -0.38;
      forearm.rotation.x = poseId === 'SEATED_90' ? -0.75 : -0.18;
      forearm.position.z = poseId === 'SEATED_90' ? 0.07 : 0.02;
      shoulderPivot.add(forearm);

      group.add(shoulderPivot);
    }

    // Bottom walnut base cap of torso
    const walnutMat = new THREE.MeshStandardMaterial({
      color: '#3D2B1F',
      roughness: 0.45,
      metalness: 0.08
    });
    const baseCap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 24), walnutMat);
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

    // CLO3D-style Blue Arrangement Points Overlay around bust, waist, hip & hem rings
    const arrGroup = new THREE.Group();
    arrGroup.name = 'clo-arrangement-points';
    const dotGeo = new THREE.SphereGeometry(0.011, 10, 10);
    const dotMat = new THREE.MeshBasicMaterial({ color: '#0EA5E9' });
    const ringMat = new THREE.LineBasicMaterial({
      color: '#38BDF8',
      transparent: true,
      opacity: 0.45
    });

    for (const yLevel of [1.24, 1.04, 0.84, 0.66]) {
      const { rx, rz } = evaluateAvatarRadiusAtY(yLevel, measurements);
      const pad = 0.055;
      const ringPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 32; i++) {
        const theta = (i / 32) * Math.PI * 2;
        ringPts.push(new THREE.Vector3(Math.sin(theta) * (rx + pad), yLevel, Math.cos(theta) * (rz + pad)));
      }
      const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
      arrGroup.add(new THREE.Line(ringGeo, ringMat));

      for (let k = 0; k < 8; k++) {
        const theta = (k / 8) * Math.PI * 2;
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(Math.sin(theta) * (rx + pad), yLevel, Math.cos(theta) * (rz + pad));
        arrGroup.add(dot);
      }
    }
    arrGroup.visible = this.visibility.showArrangementPoints;
    this.arrangementGroup = arrGroup;
    this.scene.add(arrGroup);
  }

  public updateAvatarMeasurements(
    measurements: BodyMeasurements,
    poseId: ExtendedAvatarPoseId,
    avatarStyle?: AvatarDisplayStyle
  ): void {
    if (this.disposed || !this.scene) return;
    this.lastMeasurements = measurements;
    this.lastPoseId = poseId;
    if (avatarStyle) {
      this.avatarStyle = avatarStyle;
    }
    this.buildAvatarGroup(measurements, poseId, this.avatarStyle);
    this.requestRender();
  }

  public updateGarmentMesh(
    frame: SimulationFrameOutput,
    fabric: EnhancedFabricProperty,
    appearance?: GarmentAppearanceOptions
  ): void {
    if (this.disposed || !this.garmentGeo || !this.garmentMesh || !this.garmentMaterial) return;
    this.lastFrame = frame;
    if (appearance) {
      this.appearance = appearance;
    }
    if (frame.panels) {
      this.panels = frame.panels;
    }
    if (frame.seamEdges) {
      this.seamEdgeIndices = frame.seamEdges;
    }

    let topologyChanged = false;
    const posAttr = this.garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.array.length !== frame.positions.length) {
      topologyChanged = true;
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

    // Build or refit open-source three-mesh-bvh tree for high-speed raycasting
    if (this.garmentGeo.index) {
      if (topologyChanged || !this.garmentGeo.boundsTree) {
        this.garmentGeo.boundsTree = new MeshBVH(this.garmentGeo);
      } else {
        this.garmentGeo.boundsTree.refit();
      }
    }

    // Update PBR weave + bump maps if fabric changed
    if (this.activeFabricId !== fabric.id) {
      this.activeFabricId = fabric.id;
      const style = FABRIC_VISUAL_STYLES[fabric.id] ?? FABRIC_VISUAL_STYLES['wool-crepe'];
      let maps = this.fabricTextureCache.get(fabric.id);
      if (!maps) {
        maps = createProceduralTextileMaps(style);
        this.fabricTextureCache.set(fabric.id, maps);
      }
      for (const mat of [this.garmentMaterial, this.garmentThickMaterial]) {
        if (!mat) continue;
        mat.map = maps.albedo;
        mat.bumpMap = maps.bump;
        mat.bumpScale = mat === this.garmentThickMaterial ? style.bumpScale * 1.65 : style.bumpScale;
        mat.roughness = style.roughness;
        mat.metalness = style.metalness;
        mat.sheen = style.sheen;
        mat.sheenRoughness = style.sheenRoughness;
        mat.needsUpdate = true;
      }
    }

    this.updateSeamLinesGeometry(frame.positions);
    this.updateTackLinesGeometry(frame.positions);
    this.applyGarmentVisualizationAndColors();
    this.requestRender();
  }

  private updateSeamLinesGeometry(positions: Float32Array): void {
    if (!this.seamGeo || !this.seamEdgeIndices || this.seamEdgeIndices.length === 0) return;
    const edgeVertCount = this.seamEdgeIndices.length;
    let attr = this.seamGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== edgeVertCount) {
      attr = new THREE.BufferAttribute(new Float32Array(edgeVertCount * 3), 3);
      this.seamGeo.setAttribute('position', attr);
    }
    const out = attr.array as Float32Array;
    for (let i = 0; i < edgeVertCount; i++) {
      const vIdx = this.seamEdgeIndices[i] * 3;
      // Offset 1.2mm radially outward so stitch line never z-fights cloth
      const x = positions[vIdx];
      const y = positions[vIdx + 1];
      const z = positions[vIdx + 2];
      const r = Math.hypot(x, z) || 1;
      out[i * 3] = x + (x / r) * 0.0014;
      out[i * 3 + 1] = y;
      out[i * 3 + 2] = z + (z / r) * 0.0014;
    }
    attr.needsUpdate = true;
  }

  private updateTackLinesGeometry(positions: Float32Array): void {
    if (!this.tackGeo || !this.tackLines) return;
    const nVerts = positions.length / 3;
    const count = this.activeTacks.length;
    this.tackLines.visible = count > 0;
    if (count === 0) return;

    const coords = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const tack = this.activeTacks[i];
      const a = Math.min(nVerts - 1, Math.max(0, tack.vertexA)) * 3;
      const b = Math.min(nVerts - 1, Math.max(0, tack.vertexB)) * 3;
      coords[i * 6] = positions[a];
      coords[i * 6 + 1] = positions[a + 1];
      coords[i * 6 + 2] = positions[a + 2];
      coords[i * 6 + 3] = positions[b];
      coords[i * 6 + 4] = positions[b + 1];
      coords[i * 6 + 5] = positions[b + 2];
    }
    this.tackGeo.setAttribute('position', new THREE.BufferAttribute(coords, 3));
    this.tackGeo.computeBoundingSphere();
  }

  private applyGarmentVisualizationAndColors(): void {
    if (!this.garmentMesh || !this.garmentGeo || !this.lastFrame) return;

    if (this.visualizationMode === 'wireframe') {
      this.garmentMesh.material = this.garmentWireMaterial!;
      return;
    }

    if (this.visualizationMode === 'monochrome') {
      this.garmentMesh.material = this.garmentMonochromeMaterial!;
      return;
    }

    if (this.visualizationMode === 'translucent') {
      this.garmentMesh.material = this.garmentTranslucentMaterial!;
      return;
    }

    if (this.visualizationMode === 'pbr-fabric' || this.visualizationMode === 'thick-surface') {
      const mat =
        this.visualizationMode === 'thick-surface'
          ? this.garmentThickMaterial!
          : this.garmentMaterial!;
      this.garmentMesh.material = mat;

      // Apply CLO3D Strengthen (amber), Freeze (ice blue), or Colorway tint
      if (this.appearance.frozenActive) {
        mat.color.set('#A5C8E4');
        mat.emissive.set('#1E3A5F');
        mat.emissiveIntensity = 0.22;
      } else if (this.appearance.strengthenActive) {
        mat.color.set('#F5AE52');
        mat.emissive.set('#B45309');
        mat.emissiveIntensity = 0.25;
      } else if (this.appearance.colorwayHex) {
        mat.color.set(this.appearance.colorwayHex);
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      } else {
        mat.color.set(this.selectedPieceId ? '#F8F4EC' : '#FFFFFF');
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      }
      return;
    }

    // CLO3D 8-Color Diagnostic Fit Maps (stress / strain / pressure / ease)
    const vCount = this.lastFrame.positions.length / 3;
    let colorAttr = this.garmentGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colorAttr || colorAttr.count !== vCount) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(vCount * 3), 3);
      this.garmentGeo.setAttribute('color', colorAttr);
    }
    const arr = colorAttr.array as Float32Array;
    const tmp = this.tmpColor;

    for (let i = 0; i < vCount; i++) {
      if (this.visualizationMode === 'stress') {
        heatmapColorForNormalized(this.lastFrame.stressMap[i] / 65.0, 'stress', tmp);
      } else if (this.visualizationMode === 'strain') {
        heatmapColorForNormalized(this.lastFrame.strainMap[i] / 6.0, 'strain', tmp);
      } else if (this.visualizationMode === 'pressure') {
        heatmapColorForNormalized(this.lastFrame.pressureMap[i] / 2.2, 'pressure', tmp);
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

  private applyLightingPreset(preset: SimulationLightingPreset): void {
    const cfg = LIGHTING_PRESETS[preset];
    if (!cfg || !this.scene || !this.renderer) return;
    this.scene.background = new THREE.Color(cfg.bgHex);
    this.renderer.toneMappingExposure = cfg.exposure;

    if (this.hemiLight) {
      this.hemiLight.color.set(cfg.hemiSky);
      this.hemiLight.groundColor.set(cfg.hemiGround);
      this.hemiLight.intensity = cfg.hemiIntensity;
    }
    if (this.keyLight) {
      this.keyLight.color.set(cfg.keyColor);
      this.keyLight.intensity = cfg.keyIntensity;
      this.keyLight.position.set(cfg.keyPos[0], cfg.keyPos[1], cfg.keyPos[2]);
    }
    if (this.fillLight) {
      this.fillLight.color.set(cfg.fillColor);
      this.fillLight.intensity = cfg.fillIntensity;
    }
    if (this.rimLight) {
      this.rimLight.color.set(cfg.rimColor);
      this.rimLight.intensity = cfg.rimIntensity;
    }
    if (this.plinthMesh) {
      (this.plinthMesh.material as THREE.MeshStandardMaterial).color.set(cfg.plinthHex);
    }
    if (this.garmentWireMaterial) {
      this.garmentWireMaterial.color.set(preset === 'atelier-daylight' ? '#1C1917' : '#E7E5E4');
    }
    this.rebuildStudioGrid(cfg.gridCenterHex, cfg.gridLineHex);
  }

  public setLightingPreset(preset: SimulationLightingPreset): void {
    this.lightingPreset = preset;
    this.applyLightingPreset(preset);
    this.requestRender();
  }

  public setTurntableEnabled(enabled: boolean): void {
    this.turntableEnabled = enabled;
    if (this.controls) {
      this.controls.autoRotate = enabled;
    }
    if (enabled) {
      this.requestRender();
    }
  }

  public setOrbitEnabled(enabled: boolean): void {
    if (this.controls) {
      this.controls.enabled = enabled;
    }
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

  public setTacks(tacks: readonly ClothTack[], positions?: Float32Array): void {
    this.activeTacks = tacks;
    const pos = positions ?? this.lastFrame?.positions;
    if (pos) {
      this.updateTackLinesGeometry(pos);
    }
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
    if (this.seamLines) this.seamLines.visible = flags.showSeamLines && flags.showGarment;
    if (this.arrangementGroup) this.arrangementGroup.visible = flags.showArrangementPoints;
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
      case 'hem':
        this.camera.position.set(0.75, 0.62, 1.05);
        target.set(0, 0.56, 0);
        break;
      case 'three-quarter':
      default:
        this.camera.position.set(1.16, 1.14, 2.38);
        target.set(0, 0.94, 0);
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

    this.tmpNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    this.raycaster.firstHitOnly = true;

    // 1. Check garment mesh first via BVH-accelerated raycast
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

  public projectClientToDragPlane(
    clientX: number,
    clientY: number,
    anchorWorld: readonly [number, number, number]
  ): readonly [number, number, number] | null {
    if (!this.renderer || !this.camera) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.tmpNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);

    // Build camera-facing drag plane passing through anchorWorld
    this.camera.getWorldDirection(this.tmpVecA);
    this.tmpVecB.set(anchorWorld[0], anchorWorld[1], anchorWorld[2]);
    this.tmpPlane.setFromNormalAndCoplanarPoint(this.tmpVecA, this.tmpVecB);

    const out = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.tmpPlane, out);
    if (!hit) return null;
    return [out.x, out.y, out.z];
  }

  public captureSnapshotDataUrl(): string | null {
    if (!this.renderer || !this.scene || !this.camera) return null;
    this.controls?.update();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  public exportGarmentOBJ(): string | null {
    if (!this.lastFrame) return null;
    const pos = this.lastFrame.positions;
    const norm = this.lastFrame.normals;
    const idx = this.garmentGeo?.index?.array;
    if (!idx) return null;

    const lines: string[] = [
      '# Patroner 3D Couture Studio — Garment Mesh Export (.obj)',
      `# Vertices: ${pos.length / 3}  Triangles: ${idx.length / 3}`,
      'o Patroner_Garment'
    ];
    for (let i = 0; i < pos.length; i += 3) {
      lines.push(`v ${pos[i].toFixed(5)} ${pos[i + 1].toFixed(5)} ${pos[i + 2].toFixed(5)}`);
    }
    for (let i = 0; i < norm.length; i += 3) {
      lines.push(`vn ${norm[i].toFixed(5)} ${norm[i + 1].toFixed(5)} ${norm[i + 2].toFixed(5)}`);
    }
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] + 1;
      const b = idx[i + 1] + 1;
      const c = idx[i + 2] + 1;
      lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
    }
    return lines.join('\n');
  }

  public exportGarmentGLB(): Promise<Blob | null> {
    if (!this.garmentMesh) return Promise.resolve(null);
    const exporter = new GLTFExporter();
    return new Promise(resolve => {
      exporter.parse(
        this.garmentMesh!,
        result => {
          if (result instanceof ArrayBuffer) {
            resolve(new Blob([result], { type: 'model/gltf-binary' }));
          } else {
            resolve(new Blob([JSON.stringify(result)], { type: 'application/json' }));
          }
        },
        () => resolve(null),
        { binary: true }
      );
    });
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
      if (this.turntableEnabled && !this.disposed) {
        this.requestRender();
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
    this.turntableEnabled = false;
    this.afterDrawQueue.length = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.controls?.dispose();
    this.controls = null;

    this.garmentGeo?.dispose();
    this.garmentMaterial?.dispose();
    this.garmentThickMaterial?.dispose();
    this.garmentMonochromeMaterial?.dispose();
    this.garmentTranslucentMaterial?.dispose();
    this.garmentHeatmapMaterial?.dispose();
    this.garmentWireMaterial?.dispose();
    this.seamGeo?.dispose();
    this.seamMat?.dispose();
    this.tackGeo?.dispose();
    this.tackMat?.dispose();
    this.pinHeadGeo?.dispose();
    this.pinShaftGeo?.dispose();
    this.pinHeadMat?.dispose();
    this.pinShaftMat?.dispose();
    this.dressFormLinenTex?.dispose();

    for (const maps of this.fabricTextureCache.values()) {
      maps.albedo.dispose();
      maps.bump.dispose();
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
