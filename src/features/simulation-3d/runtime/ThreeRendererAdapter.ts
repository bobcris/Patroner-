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
import {
  DEFAULT_STAGE_ENVIRONMENT,
  DEFAULT_WIND_CONFIG,
  type AvatarBodyProfile,
  type AvatarDisplayStyle,
  type AvatarMorphOverride,
  type AvatarMotionClipId,
  type AvatarRigJointOverrides,
  type AvatarStudioFinishId,
  type Chalk3DStroke,
  type CinchBeltConstraint,
  type ClothPin,
  type ClothTack,
  type ClothTrimAttachment,
  type CompiledFeature3DAnchor,
  type ExtendedAvatarPoseId,
  type GarmentAppearanceOptions,
  type GarmentLayerRenderStyle,
  type GarmentPanelDescriptor,
  type MotifUvStamp,
  type PaintUvStroke,
  type RendererCapabilityReport,
  type RendererPickHit,
  type RendererPort,
  type RiggedAvatarPresetId,
  type RiggedAvatarRuntimeStatus,
  type SceneVisibilityFlags,
  type SeamUvStroke,
  type SimulationCameraPreset,
  type SimulationFrameOutput,
  type SimulationLightingPreset,
  type SimulationSettingsConfig,
  type SimulationVisualizationMode,
  type SkeletonColliderCapsule,
  type SkeletonColliderFrame,
  type StageEnvironmentConfig,
  type SurfaceTapeMeasure,
  type WindModeId,
  type WindVectorConfig
} from '../ports/simulation-ports';
import {
  evaluateAvatarRadiusAtY,
  evaluatePoseCenterOffsetAtY
} from '../worker/cloth-sim-kernel';
import {
  FABRIC_VISUAL_STYLES,
  buildGarmentFeatureUnitMesh,
  buildTrimHardwareMesh,
  createContactShadowTexture,
  createCoutureTextileMaps,
  type ProceduralTextileTextures
} from './CoutureMaterialsFactory';
import {
  LOOP_SUBDIV_MAX_BASE_TRIS,
  allocateLoopSubdivBuffers,
  buildLoopSubdivStencil,
  evaluateLoopSubdivSurface,
  interpolateLoopSubdivColors,
  type LoopSubdivBuffers,
  type LoopSubdivStencil
} from './loop-subdiv-surface';
import {
  applyCreviceAoToSubdivColors,
  buildWrinkleFieldStencil,
  evaluateWrinkleAndCreviceField,
  type WrinkleFieldStencil
} from './wrinkle-field-engine';
import {
  CORDON_STYLE_CATALOG,
  COUTURE_STITCH_STYLE_CATALOG,
  getStitchMotifLocalSegments,
  type CordonStyleId,
  type CoutureStitchStyleId,
  type StitchMotifSegLocal3D
} from './couture-craft-specs';
import { RiggedAvatarEngine } from './RiggedAvatarEngine';
import {
  createFabricTensionUniforms,
  installFabricTensionAndLadderShader,
  type FabricTensionUniforms
} from './reactive-skin-and-cloth-shaders';
import { FashionRunwayStage } from './FashionRunwayStage';
import {
  DEFAULT_SIMULATION_SETTINGS,
  computeRollingFps,
  resolveLockstepSyncState,
  shadowQualityToMapSize
} from './sim-params-math';
import {
  CordonStrandSim,
  ZipperPullPendulumSim,
  computeHardwareWindVector,
  resolveTwinCordonSeparation
} from './cordon-hardware-physics';

type BvhGeometry = THREE.BufferGeometry & { boundsTree?: MeshBVH };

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
  poseId: ExtendedAvatarPoseId,
  walkPhaseRad = 0
): BvhGeometry {
  const rings = 64;
  const cols = 72;
  const yBottom = 0.64;
  const yTop = 1.46;

  const positions = new Float32Array((rings + 1) * (cols + 1) * 3);
  const uvs = new Float32Array((rings + 1) * (cols + 1) * 2);
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const y = yTop + (yBottom - yTop) * v;
    const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
    const poseOff = evaluatePoseCenterOffsetAtY(y, poseId, walkPhaseRad);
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

const CLO_SPECTRUM_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [0.11, 0.31, 0.85], // 0.00 Blue
  [0.02, 0.71, 0.83], // 0.16 Cyan
  [0.06, 0.73, 0.51], // 0.33 Emerald
  [0.52, 0.80, 0.09], // 0.50 Lime
  [0.98, 0.80, 0.08], // 0.66 Yellow
  [0.97, 0.55, 0.07], // 0.82 Orange
  [0.86, 0.15, 0.15]  // 1.00 Crimson Red
];

function sampleClo8ColorSpectrum(tRaw: number, outColor: THREE.Color): void {
  const t = Math.min(1, Math.max(0, tRaw));
  const scaled = t * (CLO_SPECTRUM_STOPS.length - 1);
  const idx = Math.min(CLO_SPECTRUM_STOPS.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const c0 = CLO_SPECTRUM_STOPS[idx];
  const c1 = CLO_SPECTRUM_STOPS[idx + 1];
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
    sampleClo8ColorSpectrum(1 - t, outColor);
    return;
  }
  sampleClo8ColorSpectrum(t, outColor);
}

function computeFabricElasticityFactor(fabric?: EnhancedFabricProperty | null): number {
  if (!fabric) return 0.22;
  const baseByClass =
    fabric.stretch === 'high-stretch'
      ? 0.90
      : fabric.stretch === 'low-stretch'
        ? 0.42
        : fabric.stretch === 'mechanical'
          ? 0.30
          : 0.16;
  const weftStretch = fabric.directional?.weft?.stretchPercent ?? 4;
  const warpStretch = fabric.directional?.warp?.stretchPercent ?? 3;
  const meanStretch = (weftStretch + warpStretch) * 0.5;
  const stretchNorm = Math.min(1, Math.max(0, meanStretch / 52));
  const recoveryPct = fabric.directional?.weft?.elasticRecoveryPercent ?? 72;
  const recovery = Math.min(1, Math.max(0.2, recoveryPct / 100));
  const raw = baseByClass * 0.55 + stretchNorm * 0.45;
  return Math.min(1, Math.max(0.08, raw * (0.72 + 0.28 * recovery)));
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
  'fortnite-lobby': {
    // Darkened Couture Runway Hall: pitch-dark auditorium with focused theatrical center-stage spotlighting ONLY on the avatar
    bgHex: '#050507',
    plinthHex: '#141316',
    gridCenterHex: '#3A3530',
    gridLineHex: '#1D1B1A',
    hemiSky: '#8F8A84',
    hemiGround: '#080708',
    hemiIntensity: 0.08,
    // Minimal global directional fill so surrounding hall stays dark while dedicated center-stage SpotLights sculpt the avatar & fabrics
    keyColor: '#FFF2DF',
    keyIntensity: 0.14,
    keyPos: [1.55, 4.15, 2.25],
    fillColor: '#7C93B4',
    fillIntensity: 0.04,
    rimColor: '#EAD2B0',
    rimIntensity: 0.1,
    exposure: 1.02
  },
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
  },
  'golden-hour': {
    bgHex: '#2E1F27',
    plinthHex: '#43302B',
    gridCenterHex: '#D97757',
    gridLineHex: '#6E453B',
    hemiSky: '#FFD8B0',
    hemiGround: '#3A2229',
    hemiIntensity: 0.64,
    keyColor: '#FFBD7A',
    keyIntensity: 2.05,
    keyPos: [3.1, 1.9, 1.8],
    fillColor: '#9E8DC2',
    fillIntensity: 0.56,
    rimColor: '#FF8A4C',
    rimIntensity: 1.55,
    exposure: 1.12
  },
  'cyber-neon': {
    bgHex: '#0B0C1A',
    plinthHex: '#151830',
    gridCenterHex: '#E11D48',
    gridLineHex: '#1E2A5E',
    hemiSky: '#7DD3FC',
    hemiGround: '#2B103A',
    hemiIntensity: 0.48,
    keyColor: '#E0F2FE',
    keyIntensity: 1.68,
    keyPos: [2.0, 2.9, 2.2],
    fillColor: '#F472B6',
    fillIntensity: 0.92,
    rimColor: '#22D3EE',
    rimIntensity: 1.85,
    exposure: 1.15
  },
  'concrete-loft': {
    bgHex: '#D6D4CF',
    plinthHex: '#BDBBB5',
    gridCenterHex: '#8C8982',
    gridLineHex: '#B2AFA8',
    hemiSky: '#F8FAFC',
    hemiGround: '#8B8983',
    hemiIntensity: 0.82,
    keyColor: '#F5F7FA',
    keyIntensity: 1.56,
    keyPos: [-2.4, 3.5, 2.2],
    fillColor: '#E2E8F0',
    fillIntensity: 0.68,
    rimColor: '#CBD5E1',
    rimIntensity: 0.62,
    exposure: 1.04
  }
};

function kelvinToRgbColor(kelvin: number, out: THREE.Color): THREE.Color {
  const k = Math.max(2400, Math.min(9500, kelvin)) / 100;
  let r = 255;
  let g = 255;
  let b = 255;
  if (k <= 66) {
    r = 255;
    g = Math.max(0, Math.min(255, 99.4708025861 * Math.log(k) - 161.1195681661));
    b = k <= 19 ? 0 : Math.max(0, Math.min(255, 138.5177312231 * Math.log(k - 10) - 305.0447927307));
  } else {
    r = Math.max(0, Math.min(255, 329.698727446 * Math.pow(k - 60, -0.1332047592)));
    g = Math.max(0, Math.min(255, 288.1221695283 * Math.pow(k - 60, -0.0755148492)));
    b = 255;
  }
  out.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  return out;
}

function cameraLensMmToVerticalFov(lensMm: number): number {
  if (lensMm <= 26) return 50;
  if (lensMm <= 40) return 38;
  if (lensMm <= 62) return 28;
  return 20;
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

  private hemiLight: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private stageSpotTarget: THREE.Object3D | null = null;
  private stageKeySpot: THREE.SpotLight | null = null;
  private stageRimSpot: THREE.SpotLight | null = null;
  private stageFillSpot: THREE.SpotLight | null = null;
  private plinthMesh: THREE.Mesh | null = null;
  private contactShadowMesh: THREE.Mesh | null = null;
  private contactShadowTex: THREE.CanvasTexture | null = null;
  private studioGrid: THREE.GridHelper | null = null;
  private fashionRunwayStage: FashionRunwayStage | null = null;

  private avatarGroup: THREE.Group | null = null;
  private avatarTorsoMesh: THREE.Mesh | null = null;
  private leftShoulderPivot: THREE.Group | null = null;
  private rightShoulderPivot: THREE.Group | null = null;
  private arrangementGroup: THREE.Group | null = null;
  private collisionDebugGroup: THREE.Group | null = null;
  private collisionBvhSolidMesh: THREE.Mesh | null = null;
  private collisionBvhWireMesh: THREE.Mesh | null = null;
  private collisionBvhGeoRef: THREE.BufferGeometry | null = null;
  private collisionDressFormGroup: THREE.Group | null = null;
  private collisionCapsulesGroup: THREE.Group | null = null;
  private collisionBvhSolidMat: THREE.MeshBasicMaterial | null = null;
  private collisionBvhWireMat: THREE.MeshBasicMaterial | null = null;
  private collisionCoreCapMat: THREE.MeshBasicMaterial | null = null;
  private collisionArmCapMat: THREE.MeshBasicMaterial | null = null;
  private dressFormLinenTex: THREE.CanvasTexture | null = null;
  private lastMeasurements: BodyMeasurements | null = null;
  private lastPoseId: ExtendedAvatarPoseId = 'CANONICAL_A_POSE';
  private avatarStyle: AvatarDisplayStyle = 'linen-form';
  private riggedAvatar = new RiggedAvatarEngine();
  private activeRiggedPreset: RiggedAvatarPresetId = 'rpm-female';
  private avatarMotionPlaying = false;
  private avatarMotionTimeCb: ((normalizedTime: number) => void) | null = null;
  private avatarAnimTimer: number | null = null;
  private lastAvatarTickMs = 0;
  private lastAvatarTimeReportMs = 0;
  private simLockstepActive = false;

  private garmentMesh: THREE.Mesh | null = null;
  private garmentBackfaceMesh: THREE.Mesh | null = null;
  private garmentGeo: BvhGeometry | null = null;
  private garmentSubdivGeo: THREE.BufferGeometry | null = null;
  private loopSubdivStencil: LoopSubdivStencil | null = null;
  private loopSubdivBuffers: LoopSubdivBuffers | null = null;
  private subdivNeedsEval = false;
  private innerShellWasSubdiv = false;
  private subdivVertThickScratch = new Float32Array(0);
  private garmentBvhDirty = false;
  private vertexColorsDryWhite = false;
  private cachedVertexLayers: Float32Array | null = null;
  private cachedVertexLayersSig = '';
  private cachedConformalWeights: Float32Array | null = null;
  private cachedConformalSig = '';
  private cachedActiveFabric: EnhancedFabricProperty | null = null;
  private cachedLockedSeamPairs: Uint32Array | null = null;
  private cachedConformalIndices: Uint32Array | null = null;
  private garmentInnerShellMesh: THREE.Mesh | null = null;
  private garmentInnerShellGeo: THREE.BufferGeometry | null = null;
  private garmentInnerShellMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentEdgeRimMesh: THREE.Mesh | null = null;
  private garmentEdgeRimGeo: THREE.BufferGeometry | null = null;
  private garmentEdgeRimMaterial: THREE.MeshStandardMaterial | null = null;
  private cachedBoundaryEdges: Uint32Array | null = null;
  private garmentMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentBackfaceMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentThickMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentMonochromeMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentTranslucentMaterial: THREE.MeshPhysicalMaterial | null = null;
  private garmentHeatmapMaterial: THREE.MeshStandardMaterial | null = null;
  private garmentWireMaterial: THREE.MeshBasicMaterial | null = null;
  private fabricTextureCache = new Map<string, ProceduralTextileTextures>();
  private activeMaterialCacheKey = '';
  private garmentLayerStyles: Readonly<Record<string, GarmentLayerRenderStyle>> = {};
  private garmentLayerMaterials = new Map<
    string,
    {
      outer: THREE.MeshPhysicalMaterial;
      inner: THREE.MeshPhysicalMaterial;
      sig: string;
      isSheer: boolean;
    }
  >();
  private garmentGroupsSig = '';
  private garmentVisualsDirty = true;
  private lastAppearanceSig = '';
  private appearance: GarmentAppearanceOptions = {
    colorwayHex: null,
    printFinish: 'solid',
    topstitchHex: '#C8A054',
    strengthenActive: false,
    frozenActive: false,
    thicknessMm: 0.6,
    arrangedExploded: false
  };

  private seamLines: THREE.LineSegments | null = null;
  private seamGeo: THREE.BufferGeometry | null = null;
  private seamMat: THREE.LineDashedMaterial | null = null;
  private seamEdgeIndices: Uint32Array | null = null;

  private sewingThreadLines: THREE.LineSegments | null = null;
  private sewingThreadGeo: THREE.BufferGeometry | null = null;
  private sewingThreadMat: THREE.LineBasicMaterial | null = null;
  private sewingThreadEdgeIndices: Uint32Array | null = null;

  private tackLines: THREE.LineSegments | null = null;
  private tackGeo: THREE.BufferGeometry | null = null;
  private tackMat: THREE.LineBasicMaterial | null = null;
  private activeTacks: readonly ClothTack[] = [];

  private frayedThreadLines: THREE.LineSegments | null = null;
  private frayedThreadGeo: THREE.BufferGeometry | null = null;
  private frayedThreadMat: THREE.LineBasicMaterial | null = null;

  private readonly fabricTensionUniforms: FabricTensionUniforms = createFabricTensionUniforms();
  private cachedLadderDamageMap: Float32Array | null = null;
  private cachedWetnessMap: Float32Array | null = null;
  private baseFabricTensionBuf = new Float32Array(0);
  private subdivFabricTensionBuf = new Float32Array(0);
  private renderStabilizedPosBuf = new Float32Array(0);
  private renderPrevRawPosBuf = new Float32Array(0);
  private renderStabilizedNormBuf = new Float32Array(0);

  private wrinkleFieldStencil: WrinkleFieldStencil | null = null;
  private subdivBaseColorsScratch = new Float32Array(0);
  private lastWetGlossLevel = 0;

  private pinsGroup: THREE.Group | null = null;
  private pinHeadGeo: THREE.SphereGeometry | null = null;
  private pinShaftGeo: THREE.CylinderGeometry | null = null;
  private pinHeadMat: THREE.MeshStandardMaterial | null = null;
  private pinShaftMat: THREE.MeshStandardMaterial | null = null;

  private trimsGroup: THREE.Group | null = null;
  private activeTrims: readonly ClothTrimAttachment[] = [];

  private featureGroup: THREE.Group | null = null;
  private activeFeatureAnchors: readonly CompiledFeature3DAnchor[] = [];
  private activeFeatureUnits: Array<{
    readonly vertexIndex: number;
    readonly partnerVertexIndex?: number;
    readonly tangentPrevIdx?: number;
    readonly tangentNextIdx?: number;
    readonly obj: THREE.Object3D;
    readonly pullPivot?: THREE.Object3D;
    readonly pullSim?: ZipperPullPendulumSim;
  }> = [];
  private activeFeatureLines: Array<{
    readonly vertexIndices: readonly number[];
    readonly line: THREE.Line | THREE.LineSegments;
    readonly posArr: Float32Array;
    readonly isDashed: boolean;
    readonly motifSegments?: readonly StitchMotifSegLocal3D[];
    readonly motifWidthM?: number;
    readonly repeatsPerSpan?: number;
  }> = [];
  private activeCordonPairs: Array<{
    readonly strands: Array<{
      readonly vertexIndex: number;
      readonly eyeletObj: THREE.Object3D;
      readonly agletObj: THREE.Object3D;
      readonly segMeshes: THREE.Mesh[];
      readonly sim: CordonStrandSim;
      readonly flatAspect: number;
    }>;
  }> = [];
  private lastHardwarePhysicsMs = 0;
  private hardwareWindTimeSec = 0;
  private readonly tmpVecD = new THREE.Vector3();
  private readonly tmpVecE = new THREE.Vector3();
  private readonly tmpYAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpNegYAxis = new THREE.Vector3(0, -1, 0);
  private transformGizmoGroup: THREE.Group | null = null;
  private gizmoMoveGroup: THREE.Group | null = null;
  private gizmoScaleGroup: THREE.Group | null = null;
  private gizmoRotateGroup: THREE.Group | null = null;

  private tapeGroup: THREE.Group | null = null;
  private activeTapeMeasures: readonly SurfaceTapeMeasure[] = [];

  private chalkGroup: THREE.Group | null = null;
  private activeChalkStrokes: readonly Chalk3DStroke[] = [];

  private cinchGroup: THREE.Group | null = null;
  private activeCinchBelts: readonly CinchBeltConstraint[] = [];

  private cutPreviewLine: THREE.Line | null = null;
  private cutPreviewGeo: THREE.BufferGeometry | null = null;
  private cutPreviewMat: THREE.LineBasicMaterial | null = null;

  // Live 1024x1024 3D UV Textile Painting Compositor
  private paintCanvas: HTMLCanvasElement | null = null;
  private baseBakedCanvas: HTMLCanvasElement | null = null;
  private compositeCanvas: HTMLCanvasElement | null = null;
  private compositeTex: THREE.CanvasTexture | null = null;
  private hasPaintStrokes = false;
  private activeFabricMaps: ProceduralTextileTextures | null = null;
  private customStampImage: HTMLImageElement | null = null;

  private brushRing: THREE.LineLoop | null = null;
  private brushRingMat: THREE.LineBasicMaterial | null = null;

  private windGroup: THREE.Group | null = null;
  private windConfig: WindVectorConfig = { ...DEFAULT_WIND_CONFIG };
  private lastWindGizmoMode: WindModeId = 'steady';
  private windLineMat: THREE.LineBasicMaterial | null = null;
  private windConeMat: THREE.MeshBasicMaterial | null = null;

  private raycaster = new THREE.Raycaster();
  private tmpColor = new THREE.Color();
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpVecC = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpZAxis = new THREE.Vector3(0, 0, 1);
  private tmpPlane = new THREE.Plane();
  private tmpNdc = new THREE.Vector2();

  private lastFrame: SimulationFrameOutput | null = null;
  private cachedStressMap: Float32Array | null = null;
  private cachedStrainMap: Float32Array | null = null;
  private cachedPressureMap: Float32Array | null = null;
  private cachedEaseMap: Float32Array | null = null;
  private renderSettings: SimulationSettingsConfig = { ...DEFAULT_SIMULATION_SETTINGS };
  private viewportWidth = 800;
  private viewportHeight = 600;
  private panels: readonly GarmentPanelDescriptor[] = [];
  private visualizationMode: SimulationVisualizationMode = 'pbr-fabric';
  private lightingPreset: SimulationLightingPreset = 'fortnite-lobby';
  private stageEnv: StageEnvironmentConfig = { ...DEFAULT_STAGE_ENVIRONMENT };
  private lastCameraLensMm: number = DEFAULT_STAGE_ENVIRONMENT.cameraLensMm;
  private turntableEnabled = false;
  private selectedPieceId: string | null = null;
  private visibility: SceneVisibilityFlags = {
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    showSeamLines: true,
    showArrangementPoints: false,
    showCollisionMesh: false,
    hiddenPieceIds: new Set()
  };

  private rafId: number | null = null;
  private renderScheduled = false;
  private afterDrawQueue: Array<() => void> = [];
  private renderFpsCb: ((fps: number, frameMs: number) => void) | null = null;
  private renderFrameTimestamps: number[] = [];
  private lastFpsReportMs = 0;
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

    // Detect CPU software WebGL (SwiftShader/llvmpipe) upfront so we skip 4x MSAA only on software-GL
    let preDetectedSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (probeGl) {
        const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
        const probeStr = dbg
          ? String(probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '')
          : String(probeGl.getParameter(probeGl.RENDERER) ?? '');
        preDetectedSoftwareGl = /swiftshader|llvmpipe|mesa|software/i.test(probeStr);
        probeGl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      preDetectedSoftwareGl = false;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !preDetectedSoftwareGl,
        alpha: false,
        preserveDrawingBuffer: false,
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
    const isSoftwareGl =
      preDetectedSoftwareGl || /swiftshader|llvmpipe|mesa|software/i.test(rendererString);

    renderer.setPixelRatio(
      isSoftwareGl ? 0.75 : Math.min(window.devicePixelRatio || 1, this.renderSettings.pixelRatioCap)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    const initShadowSize = isSoftwareGl ? 0 : shadowQualityToMapSize(this.renderSettings.shadowQuality);
    renderer.shadowMap.enabled = initShadowSize > 0;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const width = Math.max(320, container.clientWidth || 800);
    const height = Math.max(240, container.clientHeight || 600);
    this.viewportWidth = width;
    this.viewportHeight = height;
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
    scene.fog = new THREE.Fog('#EAE6DE', 7.5, 18.0);
    this.scene = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    this.pmremGenerator = pmrem;
    this.envRT = envRT;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 30);
    camera.position.set(1.24, 1.08, 2.98);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.88, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.65;
    controls.maxDistance = 4.6;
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
      keyLight.castShadow = initShadowSize > 0;
      const mapDim = Math.max(512, initShadowSize || 1024);
      keyLight.shadow.mapSize.set(mapDim, mapDim);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 9;
      const d = 1.6;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.022;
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

    // Dedicated theatrical center-stage Fresnel SpotLights (tight cone illuminating ONLY the avatar & center catwalk pool!)
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, 1.02, 0);
    scene.add(spotTarget);
    this.stageSpotTarget = spotTarget;

    const stageKeySpot = new THREE.SpotLight('#FFF3E0', 0, 10.8, 0.42, 0.64, 1.55);
    stageKeySpot.position.set(1.38, 4.25, 2.22);
    stageKeySpot.target = spotTarget;
    if (!isSoftwareGl) {
      stageKeySpot.castShadow = initShadowSize > 0;
      const mapDim = Math.max(512, initShadowSize || 1024);
      stageKeySpot.shadow.mapSize.set(mapDim, mapDim);
      stageKeySpot.shadow.camera.near = 0.8;
      stageKeySpot.shadow.camera.far = 9.5;
      stageKeySpot.shadow.bias = -0.0004;
      stageKeySpot.shadow.normalBias = 0.022;
    }
    this.stageKeySpot = stageKeySpot;
    scene.add(stageKeySpot);

    const stageRimSpot = new THREE.SpotLight('#E8EFFF', 0, 10.2, 0.44, 0.68, 1.55);
    stageRimSpot.position.set(-1.25, 3.65, -2.25);
    stageRimSpot.target = spotTarget;
    this.stageRimSpot = stageRimSpot;
    scene.add(stageRimSpot);

    const stageFillSpot = new THREE.SpotLight('#B2C6E4', 0, 9.2, 0.42, 0.72, 1.65);
    stageFillSpot.position.set(-1.72, 2.38, 2.02);
    stageFillSpot.target = spotTarget;
    this.stageFillSpot = stageFillSpot;
    scene.add(stageFillSpot);

    // Studio Plinth + Grounded Radial Contact Shadow + Floor Grid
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

    this.contactShadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 40),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.7
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.003;
    shadowPlane.name = 'studio-contact-shadow';
    this.contactShadowMesh = shadowPlane;
    scene.add(shadowPlane);

    this.rebuildStudioGrid('#B8B0A0', '#CFC8BA');

    // Paris Haute Couture Fashion Runway Stage (active hero stage for the primary runway preset)
    this.fashionRunwayStage = new FashionRunwayStage(isSoftwareGl);
    this.fashionRunwayStage.setVisible(this.lightingPreset === 'fortnite-lobby');
    scene.add(this.fashionRunwayStage.group);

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
    this.buildAvatarGroup(defaultMeas, this.lastPoseId, this.avatarStyle, 0);
    scene.add(this.riggedAvatar.getGroup());
    this.syncAvatarVisibility();

    // Garment Mesh & CLO3D Surface Materials
    this.garmentGeo = new THREE.BufferGeometry() as BvhGeometry;
    this.garmentMaterial = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.35,
      sheenRoughness: 0.7,
      bumpScale: 0.004,
      polygonOffset: true,
      polygonOffsetFactor: -2.4,
      polygonOffsetUnits: -4.0,
      side: THREE.FrontSide
    });
    installFabricTensionAndLadderShader(
      this.garmentMaterial,
      this.fabricTensionUniforms,
      'std',
      this.riggedAvatar.getReactiveSkinUniforms()
    );
    // Fallback interior lining material (warm lit, never dark/blackface)
    this.garmentBackfaceMaterial = new THREE.MeshStandardMaterial({
      color: '#EAE5DD',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      emissive: '#181614',
      emissiveIntensity: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 4,
      side: THREE.BackSide
    });
    this.garmentThickMaterial = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.02,
      sheen: 0.48,
      sheenRoughness: 0.56,
      clearcoat: 0.14,
      clearcoatRoughness: 0.62,
      bumpScale: 0.0075,
      polygonOffset: true,
      polygonOffsetFactor: -2.4,
      polygonOffsetUnits: -4.0,
      side: THREE.FrontSide
    });
    installFabricTensionAndLadderShader(
      this.garmentThickMaterial,
      this.fabricTensionUniforms,
      'thick',
      this.riggedAvatar.getReactiveSkinUniforms()
    );
    this.garmentMonochromeMaterial = new THREE.MeshStandardMaterial({
      color: '#E5E0D6',
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.FrontSide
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
    garmentMesh.frustumCulled = false;
    garmentMesh.renderOrder = 2;
    garmentMesh.raycast = acceleratedRaycast;
    this.garmentMesh = garmentMesh;
    scene.add(garmentMesh);

    const garmentBackfaceMesh = new THREE.Mesh(this.garmentGeo, this.garmentBackfaceMaterial);
    garmentBackfaceMesh.name = 'garment-cloth-backface-mesh';
    garmentBackfaceMesh.castShadow = false;
    garmentBackfaceMesh.receiveShadow = !isSoftwareGl;
    garmentBackfaceMesh.visible = false;
    garmentBackfaceMesh.frustumCulled = false;
    this.garmentBackfaceMesh = garmentBackfaceMesh;
    scene.add(garmentBackfaceMesh);

    // True Reversed-Winding FrontSide Inner Fabric Shell (100% eliminates fold blackface + drives visible 3D thickness!)
    this.garmentInnerShellGeo = new THREE.BufferGeometry();
    this.garmentInnerShellMaterial = new THREE.MeshPhysicalMaterial({
      color: '#F0ECE6',
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      sheen: 0.32,
      sheenRoughness: 0.72,
      emissive: '#141312',
      emissiveIntensity: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 6,
      envMapIntensity: 0.95,
      side: THREE.FrontSide
    });
    const innerShell = new THREE.Mesh(this.garmentInnerShellGeo, this.garmentInnerShellMaterial);
    innerShell.name = 'garment-thick-inner-shell';
    innerShell.castShadow = false;
    innerShell.receiveShadow = !isSoftwareGl;
    innerShell.frustumCulled = false;
    innerShell.renderOrder = 1;
    innerShell.visible = false;
    this.garmentInnerShellMesh = innerShell;
    scene.add(innerShell);

    // Solid 3D Boundary Edge Rim Wall bridging outer & inner cloth shells along open hems/cuffs/necklines!
    this.garmentEdgeRimGeo = new THREE.BufferGeometry();
    this.garmentEdgeRimMaterial = new THREE.MeshStandardMaterial({
      color: '#EBE6DE',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.02,
      emissive: '#121110',
      emissiveIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
      side: THREE.DoubleSide
    });
    const edgeRim = new THREE.Mesh(this.garmentEdgeRimGeo, this.garmentEdgeRimMaterial);
    edgeRim.name = 'garment-thick-edge-rim';
    edgeRim.castShadow = false;
    edgeRim.receiveShadow = !isSoftwareGl;
    edgeRim.frustumCulled = false;
    edgeRim.renderOrder = 2;
    edgeRim.visible = false;
    this.garmentEdgeRimMesh = edgeRim;
    scene.add(edgeRim);

    // 3D Couture Dashed Topstitching Seam Lines
    this.seamGeo = new THREE.BufferGeometry();
    this.seamMat = new THREE.LineDashedMaterial({
      color: '#C8A054',
      dashSize: 0.011,
      gapSize: 0.005,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.seamLines = new THREE.LineSegments(this.seamGeo, this.seamMat);
    this.seamLines.name = 'garment-seam-lines';
    this.seamLines.renderOrder = 3;
    this.seamLines.visible = this.visibility.showSeamLines;
    scene.add(this.seamLines);

    // CLO3D Glowing Virtual Sewing Threads (connect separated 3D panels during Arrange & Live Sew!)
    this.sewingThreadGeo = new THREE.BufferGeometry();
    this.sewingThreadMat = new THREE.LineBasicMaterial({
      color: '#0EA5E9',
      transparent: true,
      opacity: 0.92
    });
    this.sewingThreadLines = new THREE.LineSegments(this.sewingThreadGeo, this.sewingThreadMat);
    this.sewingThreadLines.name = 'garment-sewing-threads';
    this.sewingThreadLines.visible = false;
    scene.add(this.sewingThreadLines);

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

    // Viscoelastic Frayed Yarn Bridges & Snapped Tear Tails (tension-shaded vertex colors)
    this.frayedThreadGeo = new THREE.BufferGeometry();
    this.frayedThreadMat = new THREE.LineBasicMaterial({
      color: '#FFFFFF',
      vertexColors: true,
      transparent: true,
      opacity: 0.94
    });
    this.frayedThreadLines = new THREE.LineSegments(this.frayedThreadGeo, this.frayedThreadMat);
    this.frayedThreadLines.name = 'garment-frayed-yarns';
    this.frayedThreadLines.renderOrder = 4;
    this.frayedThreadLines.frustumCulled = false;
    this.frayedThreadLines.visible = false;
    scene.add(this.frayedThreadLines);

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

    // 3D Couture Hardware Trims Group
    this.trimsGroup = new THREE.Group();
    this.trimsGroup.name = 'cloth-trims-group';
    scene.add(this.trimsGroup);

    // 2D-Authored 3D Garment Features Group (Zippers, Buttons, Snaps, Belt Loops)
    this.featureGroup = new THREE.Group();
    this.featureGroup.name = 'cloth-garment-features-group';
    scene.add(this.featureGroup);

    // 3D Tailor Tape Measure Group
    this.tapeGroup = new THREE.Group();
    this.tapeGroup.name = 'cloth-tape-measures-group';
    scene.add(this.tapeGroup);

    // 3D Tailor Chalk Style-Lines Group
    this.chalkGroup = new THREE.Group();
    this.chalkGroup.name = 'cloth-chalk-strokes-group';
    scene.add(this.chalkGroup);

    // 3D Cinch / Corset Lasso Belts Group
    this.cinchGroup = new THREE.Group();
    this.cinchGroup.name = 'cloth-cinch-belts-group';
    scene.add(this.cinchGroup);

    // 3D Scissor Laser Cut Preview Line
    this.cutPreviewGeo = new THREE.BufferGeometry();
    this.cutPreviewMat = new THREE.LineBasicMaterial({
      color: '#EF4444',
      transparent: true,
      opacity: 0.95
    });
    this.cutPreviewLine = new THREE.Line(this.cutPreviewGeo, this.cutPreviewMat);
    this.cutPreviewLine.name = 'scissor-cut-preview-line';
    this.cutPreviewLine.visible = false;
    scene.add(this.cutPreviewLine);

    // Initialize 1024x1024 Live 3D UV Paint Compositor Canvases
    const pSize = 1024;
    this.paintCanvas = document.createElement('canvas');
    this.paintCanvas.width = pSize;
    this.paintCanvas.height = pSize;
    this.baseBakedCanvas = document.createElement('canvas');
    this.baseBakedCanvas.width = pSize;
    this.baseBakedCanvas.height = pSize;
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = pSize;
    this.compositeCanvas.height = pSize;
    this.compositeTex = new THREE.CanvasTexture(this.compositeCanvas);
    this.compositeTex.colorSpace = THREE.SRGBColorSpace;
    this.compositeTex.wrapS = THREE.ClampToEdgeWrapping;
    this.compositeTex.wrapT = THREE.ClampToEdgeWrapping;
    this.compositeTex.anisotropy = Math.min(8, Math.max(1, renderer.capabilities.getMaxAnisotropy()));

    // 3D Brush Halo Preview Ring (for Steam, Elastic, Fold, Cut, Paint, Ruffle, Puff, Wet, Blower tools)
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    this.brushRingMat = new THREE.LineBasicMaterial({ color: '#C2593F' });
    this.brushRing = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ringPts), this.brushRingMat);
    this.brushRing.visible = false;
    this.brushRing.name = 'clo-brush-preview-ring';
    scene.add(this.brushRing);

    // Build crisp 3-axis 3D Move / Scale / Rotate Transform Gizmo for 3D panel editing
    this.transformGizmoGroup = new THREE.Group();
    this.transformGizmoGroup.name = 'clo-transform-3d-gizmo';
    this.transformGizmoGroup.visible = false;
    this.transformGizmoGroup.renderOrder = 10;

    const axisSpecs: ReadonlyArray<{
      readonly dir: THREE.Vector3;
      readonly color: string;
      readonly rotAxis: THREE.Euler;
    }> = [
      { dir: new THREE.Vector3(1, 0, 0), color: '#EF4444', rotAxis: new THREE.Euler(0, 0, -Math.PI / 2) },
      { dir: new THREE.Vector3(0, 1, 0), color: '#22C55E', rotAxis: new THREE.Euler(0, 0, 0) },
      { dir: new THREE.Vector3(0, 0, 1), color: '#3B82F6', rotAxis: new THREE.Euler(Math.PI / 2, 0, 0) }
    ];

    const gizmoLen = 0.22;
    this.gizmoMoveGroup = new THREE.Group();
    this.gizmoScaleGroup = new THREE.Group();
    this.gizmoRotateGroup = new THREE.Group();

    for (const ax of axisSpecs) {
      const mat = new THREE.MeshBasicMaterial({ color: ax.color, depthTest: false, transparent: true, opacity: 0.92 });
      const lineMat = new THREE.LineBasicMaterial({ color: ax.color, depthTest: false, transparent: true, opacity: 0.95 });

      // Move shaft + arrow cone
      const mLineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        ax.dir.clone().multiplyScalar(gizmoLen)
      ]);
      this.gizmoMoveGroup.add(new THREE.Line(mLineGeo, lineMat));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.044, 12), mat);
      cone.position.copy(ax.dir).multiplyScalar(gizmoLen);
      cone.rotation.copy(ax.rotAxis);
      this.gizmoMoveGroup.add(cone);

      // Scale shaft + cube cap
      const sLineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        ax.dir.clone().multiplyScalar(gizmoLen)
      ]);
      this.gizmoScaleGroup.add(new THREE.Line(sLineGeo, lineMat.clone()));
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.026), mat.clone());
      box.position.copy(ax.dir).multiplyScalar(gizmoLen);
      this.gizmoScaleGroup.add(box);

      // Rotate ring
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.0055, 8, 48), mat.clone());
      if (ax.dir.x > 0.5) torus.rotation.y = Math.PI / 2;
      else if (ax.dir.y > 0.5) torus.rotation.x = Math.PI / 2;
      this.gizmoRotateGroup.add(torus);
    }

    const centerDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#F59E0B', depthTest: false })
    );
    this.transformGizmoGroup.add(centerDot);
    this.transformGizmoGroup.add(this.gizmoMoveGroup);
    this.transformGizmoGroup.add(this.gizmoScaleGroup);
    this.transformGizmoGroup.add(this.gizmoRotateGroup);
    scene.add(this.transformGizmoGroup);

    // 3D Aerodynamic Wind Streamlines Group
    this.windGroup = new THREE.Group();
    this.windGroup.name = 'studio-wind-streamlines';
    this.windGroup.visible = false;
    this.buildWindStreamlines();
    scene.add(this.windGroup);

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

  private buildWindStreamlines(mode: WindModeId = 'steady'): void {
    if (!this.windGroup) return;
    while (this.windGroup.children.length > 0) {
      const ch = this.windGroup.children[0];
      this.windGroup.remove(ch);
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
    }
    this.lastWindGizmoMode = mode;

    if (!this.windLineMat) {
      this.windLineMat = new THREE.LineBasicMaterial({
        color: '#10B981',
        transparent: true,
        opacity: 0.68
      });
    }
    if (!this.windConeMat) {
      this.windConeMat = new THREE.MeshBasicMaterial({
        color: '#10B981',
        transparent: true,
        opacity: 0.84
      });
    }
    const lineMat = this.windLineMat;
    const coneMat = this.windConeMat;

    if (mode === 'updraft') {
      const coneGeo = new THREE.ConeGeometry(0.018, 0.058, 8);
      for (let lane = 0; lane < 6; lane++) {
        const ang = (lane / 6) * Math.PI * 2;
        const rad = 0.42 + (lane % 2) * 0.14;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 18; i++) {
          const t = i / 18;
          const y = 0.12 + t * 1.48;
          const swirl = ang + t * 0.9;
          const rCur = rad * (1 + t * 0.15);
          pts.push(new THREE.Vector3(Math.cos(swirl) * rCur, y, Math.sin(swirl) * rCur));
        }
        this.windGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
        const tip = pts[pts.length - 1];
        const arrow = new THREE.Mesh(coneGeo.clone(), coneMat);
        arrow.position.copy(tip);
        this.windGroup.add(arrow);
      }
      coneGeo.dispose();
      return;
    }

    if (mode === 'vortex') {
      const coneGeo = new THREE.ConeGeometry(0.016, 0.052, 8);
      for (let ring = 0; ring < 3; ring++) {
        const baseY = 0.42 + ring * 0.42;
        const baseR = 0.56 - ring * 0.04;
        const pts: THREE.Vector3[] = [];
        const segs = 40;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const a = t * Math.PI * 1.75 + ring * 1.1;
          pts.push(new THREE.Vector3(Math.cos(a) * baseR, baseY + t * 0.16, Math.sin(a) * baseR));
        }
        this.windGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        const dir = last.clone().sub(prev).normalize();
        const arrow = new THREE.Mesh(coneGeo.clone(), coneMat);
        arrow.position.copy(last);
        arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        this.windGroup.add(arrow);
      }
      coneGeo.dispose();
      return;
    }

    const coneGeo = new THREE.ConeGeometry(0.016, 0.055, 8);
    coneGeo.rotateX(Math.PI / 2);
    const waveAmp = mode === 'gusting' ? 0.045 : mode === 'crosswind' ? 0.036 : 0.02;
    const lanes: ReadonlyArray<readonly [number, number]> = [
      [-0.44, 0.68],
      [0.44, 0.86],
      [-0.36, 1.16],
      [0.38, 0.52],
      [0.0, 1.34]
    ];
    for (const [xOff, yOff] of lanes) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        const z = -0.78 + t * 1.48;
        const wave = Math.sin(t * Math.PI * (mode === 'gusting' ? 3 : 2) + xOff * 4) * waveAmp;
        pts.push(new THREE.Vector3(xOff + wave, yOff + wave * 0.4, z));
      }
      this.windGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
      const arrow = new THREE.Mesh(coneGeo.clone(), coneMat);
      arrow.position.set(xOff, yOff, 0.72);
      this.windGroup.add(arrow);
    }
    coneGeo.dispose();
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
    avatarStyle: AvatarDisplayStyle,
    walkPhaseRad = 0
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

    const torsoGeo = buildDressFormTorsoGeometry(measurements, poseId, walkPhaseRad);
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

    const walkSwing = poseId === 'CATWALK_WALK' ? Math.sin(walkPhaseRad) * 0.42 : 0;
    const armPitchL =
      poseId === 'ARM_FORWARD_45'
        ? -0.75
        : poseId === 'RUNWAY_STRIDE'
          ? -0.22
          : poseId === 'CATWALK_WALK'
            ? walkSwing
            : 0.05;
    const armPitchR =
      poseId === 'ARM_FORWARD_45'
        ? -0.75
        : poseId === 'RUNWAY_STRIDE'
          ? 0.26
          : poseId === 'CATWALK_WALK'
            ? -walkSwing
            : 0.05;
    const armSplay = poseId === 'CANONICAL_A_POSE' ? 0.28 : poseId === 'TAILORED_STAND' ? 0.14 : 0.18;

    this.leftShoulderPivot = null;
    this.rightShoulderPivot = null;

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

      if (side < 0) this.leftShoulderPivot = shoulderPivot;
      else this.rightShoulderPivot = shoulderPivot;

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

    const useRigged =
      this.activeRiggedPreset !== 'dress-form' && this.riggedAvatar.isActiveRiggedAvatar();
    group.visible = this.visibility.showAvatar && !useRigged;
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
    avatarStyle?: AvatarDisplayStyle,
    walkPhaseRad = 0
  ): void {
    if (this.disposed || !this.scene) return;
    const styleChanged = Boolean(avatarStyle && avatarStyle !== this.avatarStyle);
    const measChanged =
      !this.lastMeasurements ||
      this.lastMeasurements.height !== measurements.height ||
      this.lastMeasurements.bust !== measurements.bust ||
      this.lastMeasurements.waist !== measurements.waist ||
      this.lastMeasurements.highHip !== measurements.highHip ||
      this.lastMeasurements.lowHip !== measurements.lowHip ||
      this.lastMeasurements.neckCircumference !== measurements.neckCircumference ||
      this.lastMeasurements.acrossBack !== measurements.acrossBack ||
      this.lastMeasurements.bicepsCircumference !== measurements.bicepsCircumference ||
      this.lastMeasurements.sleeveLength !== measurements.sleeveLength;
    const poseChanged = poseId !== this.lastPoseId;

    this.lastMeasurements = measurements;
    this.lastPoseId = poseId;
    if (avatarStyle) {
      this.avatarStyle = avatarStyle;
    }

    // Fast path during Catwalk Walk animation: articulate shoulders & subtle hip sway without reallocating geometry
    if (!styleChanged && !measChanged && !poseChanged && poseId === 'CATWALK_WALK' && this.avatarGroup) {
      const swing = Math.sin(walkPhaseRad) * 0.44;
      if (this.leftShoulderPivot) this.leftShoulderPivot.rotation.x = swing;
      if (this.rightShoulderPivot) this.rightShoulderPivot.rotation.x = -swing;
      this.avatarGroup.rotation.y = Math.sin(walkPhaseRad) * 0.08;
      this.avatarGroup.position.x = Math.sin(walkPhaseRad) * 0.018;
      this.requestRender();
      return;
    }

    this.buildAvatarGroup(measurements, poseId, this.avatarStyle, walkPhaseRad);
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay();
    }
    this.requestRender();
  }

  public updateGarmentMesh(
    frame: SimulationFrameOutput,
    fabric: EnhancedFabricProperty,
    appearance?: GarmentAppearanceOptions
  ): void {
    if (this.disposed || !this.garmentGeo || !this.garmentMesh || !this.garmentMaterial) return;
    this.lastFrame = frame;
    this.cachedActiveFabric = fabric;
    if (frame.lockedSeamPairs) {
      this.cachedLockedSeamPairs = frame.lockedSeamPairs;
    }
    if (frame.softTissueFeedback !== undefined) {
      this.riggedAvatar.applyGarmentCompressionFeedback(frame.softTissueFeedback);
    }
    if (frame.indices) {
      this.cachedConformalIndices = frame.indices;
    }
    if (frame.positions.length === 0) {
      this.cachedConformalWeights = null;
      this.cachedConformalSig = '';
      this.cachedConformalIndices = null;
    }
    if (frame.panels) {
      this.panels = frame.panels;
      this.garmentVisualsDirty = true;
    }
    if (frame.stressMap.length > 0) {
      this.cachedStressMap = frame.stressMap;
      this.cachedStrainMap = frame.strainMap;
      this.cachedPressureMap = frame.pressureMap;
      this.cachedEaseMap = frame.easeMap;
    }
    if (frame.wetnessMap && frame.wetnessMap.length > 0) {
      this.cachedWetnessMap = frame.wetnessMap;
    }
    if (frame.positions.length > 0) {
      const vertCount = frame.positions.length / 3;
      const effectivePressure =
        frame.pressureMap.length === vertCount
          ? frame.pressureMap
          : this.cachedPressureMap && this.cachedPressureMap.length === vertCount
            ? this.cachedPressureMap
            : frame.pressureMap;
      const effectiveStrain =
        frame.strainMap.length === vertCount
          ? frame.strainMap
          : this.cachedStrainMap && this.cachedStrainMap.length === vertCount
            ? this.cachedStrainMap
            : frame.strainMap;
      const effectiveWetness =
        frame.wetnessMap && frame.wetnessMap.length === vertCount
          ? frame.wetnessMap
          : this.cachedWetnessMap && this.cachedWetnessMap.length === vertCount
            ? this.cachedWetnessMap
            : null;
      const defaultElasticity = computeFabricElasticityFactor(fabric);
      const enrichedPanels = this.panels.map(p => {
        const gKey = p.materialKey ?? p.garmentInstanceId;
        const layerStyle =
          (gKey ? this.garmentLayerStyles[gKey] : undefined) ??
          (p.garmentInstanceId ? this.garmentLayerStyles[p.garmentInstanceId] : undefined);
        const panelFab = layerStyle?.fabric ?? fabric;
        return {
          ...p,
          fabricId: layerStyle?.fabric?.id ?? fabric.id,
          fabricElasticity: computeFabricElasticityFactor(panelFab)
        };
      });
      this.riggedAvatar.syncGarmentSkinPressure(
        frame.positions,
        effectivePressure,
        enrichedPanels,
        effectiveStrain,
        effectiveWetness,
        defaultElasticity
      );
    } else {
      this.cachedWetnessMap = null;
      this.riggedAvatar.syncGarmentSkinPressure(
        new Float32Array(0),
        new Float32Array(0),
        [],
        new Float32Array(0),
        null,
        0.22
      );
    }
    if (frame.ladderDamageMap && frame.ladderDamageMap.length > 0) {
      this.cachedLadderDamageMap = frame.ladderDamageMap;
    } else if (frame.metrics.cutTriangleCount === 0 && this.cachedLadderDamageMap !== null) {
      this.cachedLadderDamageMap = null;
      this.riggedAvatar.clearTearWindows();
    }
    if (appearance) {
      const nextAppSig = `${appearance.colorwayHex ?? ''}|${appearance.printFinish}|${appearance.topstitchHex ?? ''}|${appearance.strengthenActive ? 1 : 0}|${appearance.frozenActive ? 1 : 0}|${appearance.thicknessMm}|${appearance.arrangedExploded ? 1 : 0}`;
      if (nextAppSig !== this.lastAppearanceSig) {
        this.lastAppearanceSig = nextAppSig;
        this.garmentVisualsDirty = true;
      }
      this.appearance = appearance;
    }
    if (frame.seamEdges) {
      this.seamEdgeIndices = frame.seamEdges;
    }
    if (frame.sewingThreadEdges !== undefined) {
      this.sewingThreadEdgeIndices = frame.sewingThreadEdges;
    }

    if (frame.positions.length === 0) {
      // Bare avatar (0 garments worn): dispose & swap GPU geometry (purging Three.js wireframeAttributes cache!)
      this.garmentMesh.visible = false;
      this.cachedLadderDamageMap = null;
      const oldBareGeo = this.garmentGeo;
      const freshBareGeo = new THREE.BufferGeometry() as BvhGeometry;
      freshBareGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
      freshBareGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
      freshBareGeo.setIndex(null);
      freshBareGeo.boundsTree = undefined;
      this.garmentGeo = freshBareGeo;
      this.garmentMesh.geometry = freshBareGeo;
      if (this.garmentBackfaceMesh) this.garmentBackfaceMesh.geometry = freshBareGeo;
      this.garmentGroupsSig = '';
      oldBareGeo.dispose();
      this.disposeSubdivSurface();
      this.cachedBoundaryEdges = new Uint32Array(0);
      this.panels = [];
      this.seamEdgeIndices = new Uint32Array(0);
      this.sewingThreadEdgeIndices = new Uint32Array(0);
      if (this.garmentBackfaceMesh) this.garmentBackfaceMesh.visible = false;
      if (this.garmentInnerShellMesh) {
        this.garmentInnerShellMesh.visible = false;
        if (this.garmentInnerShellGeo) {
          this.garmentInnerShellGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
          this.garmentInnerShellGeo.setIndex(null);
        }
      }
      if (this.garmentEdgeRimMesh) {
        this.garmentEdgeRimMesh.visible = false;
        if (this.garmentEdgeRimGeo) {
          this.garmentEdgeRimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
          this.garmentEdgeRimGeo.setIndex(null);
        }
      }
      if (this.seamLines) this.seamLines.visible = false;
      if (this.sewingThreadLines) this.sewingThreadLines.visible = false;
      if (this.tackLines) this.tackLines.visible = false;
      if (this.trimsGroup) this.trimsGroup.visible = false;
      if (this.cinchGroup) this.cinchGroup.visible = false;
      if (this.pinsGroup) this.pinsGroup.visible = false;
      this.rebuildGarmentFeatureHardware([]);
      this.requestRender();
      return;
    }
    if (this.trimsGroup) this.trimsGroup.visible = true;
    if (this.cinchGroup) this.cinchGroup.visible = true;
    if (this.pinsGroup) this.pinsGroup.visible = this.visibility.showPins;

    this.garmentMesh.visible = this.visibility.showGarment;

    let topologyChanged = false;
    const posAttr = this.garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    const idxChangedOnSameVerts =
      Boolean(frame.indices) &&
      (!this.garmentGeo.index || this.garmentGeo.index.array.length !== frame.indices!.length);
    let displayPositions = frame.positions;
    let displayNormals = frame.normals;
    if (!posAttr || posAttr.array.length !== frame.positions.length || idxChangedOnSameVerts) {
      topologyChanged = true;
      this.renderStabilizedPosBuf = new Float32Array(frame.positions);
      this.renderPrevRawPosBuf = new Float32Array(frame.positions);
      this.renderStabilizedNormBuf = new Float32Array(frame.normals);
      displayPositions = this.renderStabilizedPosBuf;
      displayNormals = this.renderStabilizedNormBuf;
      // Swap to a fresh BufferGeometry and dispose the old one so Three.js WebGLGeometries
      // immediately purges its cached wireframeAttributes index buffer (prevents Mesh-mode
      // out-of-bounds vertex spikes to world origin (0,0,0) when switching garments!).
      const prevGeo = this.garmentGeo;
      const nextGeo = new THREE.BufferGeometry() as BvhGeometry;
      nextGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(displayPositions), 3));
      nextGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(displayNormals), 3));
      if (frame.uvs) {
        nextGeo.setAttribute('uv', new THREE.BufferAttribute(frame.uvs, 2));
      } else if (prevGeo.getAttribute('uv') && prevGeo.getAttribute('uv').count === frame.positions.length / 3) {
        nextGeo.setAttribute('uv', prevGeo.getAttribute('uv'));
      }
      if (frame.indices) {
        nextGeo.setIndex(new THREE.BufferAttribute(frame.indices, 1));
      } else if (prevGeo.index && prevGeo.index.count > 0 && posAttr && posAttr.array.length === frame.positions.length) {
        nextGeo.setIndex(prevGeo.index);
      }
      this.garmentGeo = nextGeo;
      this.garmentMesh.geometry = nextGeo;
      if (this.garmentBackfaceMesh) this.garmentBackfaceMesh.geometry = nextGeo;
      this.garmentGroupsSig = '';
      prevGeo.dispose();
    } else {
      // Zero-flicker oscillation-aware stabilizer on static avatar:
      // detects sign-reversing high-tension BVH/XPBD chatter up to 3.2mm and damps it rock-solid
      // while passing unidirectional drape, grab, or tear motion through 1:1 with zero lag!
      const avatarMoving = this.riggedAvatar.getStatus().motionPlaying;
      if (
        !avatarMoving &&
        this.renderStabilizedPosBuf.length === frame.positions.length &&
        this.renderStabilizedNormBuf.length === frame.normals.length
      ) {
        if (this.renderPrevRawPosBuf.length !== frame.positions.length) {
          this.renderPrevRawPosBuf = new Float32Array(frame.positions);
        }
        const sPos = this.renderStabilizedPosBuf;
        const pRaw = this.renderPrevRawPosBuf;
        const sNorm = this.renderStabilizedNormBuf;
        const srcPos = frame.positions;
        const srcNorm = frame.normals;
        const deadbandSq = 0.00018 * 0.00018;
        const microJitterSq = 0.00125 * 0.00125;
        const oscJitterSq = 0.0034 * 0.0034;
        const conformalWeights =
          this.cachedConformalWeights && this.cachedConformalWeights.length === srcPos.length / 3
            ? this.cachedConformalWeights
            : null;
        for (let i = 0; i < srcPos.length; i += 3) {
          const sx = srcPos[i];
          const sy = srcPos[i + 1];
          const sz = srcPos[i + 2];
          if (conformalWeights && conformalWeights[i / 3] >= 0.5) {
            sPos[i] = sx;
            sPos[i + 1] = sy;
            sPos[i + 2] = sz;
            pRaw[i] = sx;
            pRaw[i + 1] = sy;
            pRaw[i + 2] = sz;
            sNorm[i] = srcNorm[i];
            sNorm[i + 1] = srcNorm[i + 1];
            sNorm[i + 2] = srcNorm[i + 2];
            continue;
          }
          const dx = sx - sPos[i];
          const dy = sy - sPos[i + 1];
          const dz = sz - sPos[i + 2];
          const dSq = dx * dx + dy * dy + dz * dz;
          // Check whether raw solver motion reversed direction since previous frame (tension ping-pong!)
          const rx = sx - pRaw[i];
          const ry = sy - pRaw[i + 1];
          const rz = sz - pRaw[i + 2];
          const px = pRaw[i] - sPos[i];
          const py = pRaw[i + 1] - sPos[i + 1];
          const pz = pRaw[i + 2] - sPos[i + 2];
          const isReversing = rx * px + ry * py + rz * pz < 0;
          pRaw[i] = sx;
          pRaw[i + 1] = sy;
          pRaw[i + 2] = sz;

          if (dSq < deadbandSq) {
            // Hold completely rock-steady inside 0.18mm deadband (zero resting shimmer)
          } else if (dSq < microJitterSq) {
            const blend = isReversing ? 0.10 : 0.22;
            sPos[i] += dx * blend;
            sPos[i + 1] += dy * blend;
            sPos[i + 2] += dz * blend;
          } else if (isReversing && dSq < oscJitterSq) {
            // High-tension oscillating chatter (e.g. crotch/underbust/hip under 200%+ strain)
            sPos[i] += dx * 0.14;
            sPos[i + 1] += dy * 0.14;
            sPos[i + 2] += dz * 0.14;
          } else {
            // Smooth unidirectional drape/grab/tear passes through cleanly
            const blend = dSq < oscJitterSq ? 0.65 : 1.0;
            sPos[i] += dx * blend;
            sPos[i + 1] += dy * blend;
            sPos[i + 2] += dz * blend;
          }

          const nx = srcNorm[i];
          const ny = srcNorm[i + 1];
          const nz = srcNorm[i + 2];
          const onx = sNorm[i];
          const ony = sNorm[i + 1];
          const onz = sNorm[i + 2];
          const ndot = nx * onx + ny * ony + nz * onz;
          if (ndot > 0.9992) {
            // Hold specular normal completely steady inside resting noise
          } else if (ndot > 0.965) {
            const nBlend = isReversing ? 0.14 : 0.28;
            const bx = onx + (nx - onx) * nBlend;
            const by = ony + (ny - ony) * nBlend;
            const bz = onz + (nz - onz) * nBlend;
            const bLen = Math.hypot(bx, by, bz) || 1;
            sNorm[i] = bx / bLen;
            sNorm[i + 1] = by / bLen;
            sNorm[i + 2] = bz / bLen;
          } else {
            sNorm[i] = nx;
            sNorm[i + 1] = ny;
            sNorm[i + 2] = nz;
          }
        }
        displayPositions = sPos;
        displayNormals = sNorm;
      } else {
        if (this.renderStabilizedPosBuf.length !== frame.positions.length) {
          this.renderStabilizedPosBuf = new Float32Array(frame.positions);
          this.renderPrevRawPosBuf = new Float32Array(frame.positions);
          this.renderStabilizedNormBuf = new Float32Array(frame.normals);
        } else {
          this.renderStabilizedPosBuf.set(frame.positions);
          this.renderPrevRawPosBuf.set(frame.positions);
          this.renderStabilizedNormBuf.set(frame.normals);
        }
        displayPositions = frame.positions;
        displayNormals = frame.normals;
      }
      (posAttr.array as Float32Array).set(displayPositions);
      posAttr.needsUpdate = true;
      const normAttr = this.garmentGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
      if (normAttr && normAttr.array.length === displayNormals.length) {
        (normAttr.array as Float32Array).set(displayNormals);
        normAttr.needsUpdate = true;
      }
      if (frame.indices && this.garmentGeo.index) {
        const curIdx = this.garmentGeo.index.array as Uint32Array;
        let windingChanged = false;
        for (let k = 0; k < frame.indices.length; k++) {
          if (curIdx[k] !== frame.indices[k]) {
            windingChanged = true;
            break;
          }
        }
        if (windingChanged) {
          const prevGeo = this.garmentGeo;
          const nextGeo = new THREE.BufferGeometry() as BvhGeometry;
          nextGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(displayPositions), 3));
          nextGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(displayNormals), 3));
          const oldUv = prevGeo.getAttribute('uv');
          if (frame.uvs) {
            nextGeo.setAttribute('uv', new THREE.BufferAttribute(frame.uvs, 2));
          } else if (oldUv) {
            nextGeo.setAttribute('uv', oldUv);
          }
          nextGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(frame.indices), 1));
          this.garmentGeo = nextGeo;
          this.garmentMesh.geometry = nextGeo;
          if (this.garmentBackfaceMesh) this.garmentBackfaceMesh.geometry = nextGeo;
          this.garmentGroupsSig = '';
          prevGeo.dispose();
          topologyChanged = true;
        }
      }
    }
    if (topologyChanged) {
      this.garmentGeo.computeBoundingSphere();
      this.vertexColorsDryWhite = false;
      this.cachedBoundaryEdges = this.extractOpenBoundaryEdges(this.garmentGeo.index);
      this.rebuildSubdivSurfaceFromBaseGeo();
    }

    // Evaluate real-time Quotient-Continuous PN-Phong / Loop Subdivision surface (< 0.8ms)
    // whenever rendering smooth couture modes (keeps exact physics triangulation for Mesh wireframe!)
    if (this.isSubdivRenderActive()) {
      this.evaluateAndUploadSubdivSurface(displayPositions, displayNormals);
      if (this.garmentMesh.geometry !== this.garmentSubdivGeo) {
        this.garmentMesh.geometry = this.garmentSubdivGeo!;
      }
    } else {
      this.subdivNeedsEval = this.garmentSubdivGeo !== null;
      if (this.garmentMesh.geometry !== this.garmentGeo) {
        this.garmentMesh.geometry = this.garmentGeo;
      }
    }

    // Build garment BVH on topology change using an indirect index buffer so `garmentGeo.index`
    // is NEVER shuffled in-place — keeping panel-contiguous draw groups 100% aligned with
    // `garmentSubdivGeo` / `garmentInnerShellGeo` and minimizing WebGL draw calls!
    if (this.garmentGeo.index) {
      if (topologyChanged || !this.garmentGeo.boundsTree) {
        this.garmentGeo.boundsTree = new MeshBVH(this.garmentGeo, { indirect: true });
        this.garmentBvhDirty = false;
      } else {
        this.garmentBvhDirty = true;
      }
    }

    // Update PBR weave + tangent-space normalMap + roughnessMap + print/finish maps if fabric or printFinish changed
    const cacheKey = `${fabric.id}::${this.appearance.printFinish}`;
    if (this.activeMaterialCacheKey !== cacheKey) {
      this.activeMaterialCacheKey = cacheKey;
      const style = FABRIC_VISUAL_STYLES[fabric.id] ?? FABRIC_VISUAL_STYLES['wool-crepe'];
      let maps = this.fabricTextureCache.get(cacheKey);
      if (!maps) {
        const maxAniso = this.renderer?.capabilities.getMaxAnisotropy() ?? 4;
        maps = createCoutureTextileMaps(style, this.appearance.printFinish, maxAniso, fabric.id);
        this.fabricTextureCache.set(cacheKey, maps);
      }
      this.activeFabricMaps = maps;
      this.bakeBaseTextileIntoComposite(maps);
      const activeAlbedo = this.hasPaintStrokes && this.compositeTex ? this.compositeTex : maps.albedo;
      const isFastMatte = this.renderSettings.renderQuality === 'fast-matte';
      for (const mat of [this.garmentMaterial, this.garmentThickMaterial, this.garmentInnerShellMaterial]) {
        if (!mat) continue;
        const isInner = mat === this.garmentInnerShellMaterial;
        mat.map = activeAlbedo;
        mat.normalMap = maps.normal;
        const nScale =
          mat === this.garmentThickMaterial
            ? maps.normalStrength * 1.35
            : isInner
              ? maps.normalStrength * 0.72
              : maps.normalStrength;
        mat.normalScale.set(nScale, nScale);
        mat.roughnessMap = maps.roughnessMap;
        mat.bumpMap = isFastMatte || isInner ? null : maps.bump;
        mat.bumpScale =
          isFastMatte || isInner
            ? 0
            : mat === this.garmentThickMaterial
              ? maps.bumpScale * 1.65
              : maps.bumpScale;
        mat.roughness = isInner ? Math.min(0.95, maps.roughness + 0.10) : maps.roughness;
        const useMetalMap = !isInner && !isFastMatte && Boolean(maps.metalnessMap);
        mat.metalnessMap = useMetalMap ? maps.metalnessMap! : null;
        mat.metalness = useMetalMap
          ? maps.metalness
          : isInner
            ? maps.metalness * 0.25
            : isFastMatte
              ? maps.metalness * 0.4
              : maps.metalness;
        mat.sheen = isInner ? Math.min(0.55, maps.sheen * 0.75) : isFastMatte ? Math.min(0.75, maps.sheen) : maps.sheen;
        mat.sheenRoughness = maps.sheenRoughness;
        mat.sheenColor.set(maps.sheenColorHex);
        mat.iridescence = isFastMatte || isInner ? 0 : maps.iridescence;
        mat.clearcoat = isInner
          ? maps.clearcoat * 0.35
          : isFastMatte
            ? maps.clearcoat * 0.7
            : mat === this.garmentThickMaterial
              ? Math.max(0.14, maps.clearcoat)
              : maps.clearcoat;
        mat.clearcoatRoughness = maps.clearcoatRoughness;
        mat.envMapIntensity = isInner
          ? Math.max(0.82, maps.envMapIntensity * 0.78)
          : isFastMatte
            ? Math.max(0.75, maps.envMapIntensity * 0.8)
            : maps.envMapIntensity;
        const isSheer = maps.transparent && maps.opacity < 0.92;
        mat.transparent = maps.transparent;
        mat.opacity = isInner && maps.transparent ? Math.max(0.28, maps.opacity * 0.62) : maps.opacity;
        // For sheer/translucent fabrics (Chiffon, Organza, Voile, Power Mesh), render a single crisp DoubleSide shell
        // and hide the inner offset shell so overlapping transparent layers never z-fight or turn blotchy!
        if (!isInner) {
          mat.side = isSheer ? THREE.DoubleSide : THREE.FrontSide;
        }
        mat.depthWrite = isInner ? !maps.transparent : !isSheer;
        mat.needsUpdate = true;
      }
      if (this.garmentEdgeRimMaterial) {
        this.garmentEdgeRimMaterial.map = activeAlbedo;
        this.garmentEdgeRimMaterial.roughness = Math.min(0.92, maps.roughness + 0.06);
        this.garmentEdgeRimMaterial.metalness = maps.metalness * 0.7;
        this.garmentEdgeRimMaterial.transparent = maps.transparent;
        this.garmentEdgeRimMaterial.opacity = Math.min(1, maps.opacity + 0.14);
        this.garmentEdgeRimMaterial.depthWrite = true;
        this.garmentEdgeRimMaterial.needsUpdate = true;
      }
      if (this.garmentBackfaceMaterial) {
        this.garmentBackfaceMaterial.map = activeAlbedo;
        this.garmentBackfaceMaterial.roughness = Math.min(0.94, maps.roughness + 0.08);
        this.garmentBackfaceMaterial.transparent = maps.transparent;
        this.garmentBackfaceMaterial.opacity = maps.opacity;
        this.garmentBackfaceMaterial.needsUpdate = true;
      }
      this.garmentVisualsDirty = true;
    }

    // Apply vertex colors & per-garment material groups only when state/topology/heatmap/wetness changed!
    const isHeatmapMode =
      this.visualizationMode === 'stress' ||
      this.visualizationMode === 'strain' ||
      this.visualizationMode === 'pressure' ||
      this.visualizationMode === 'ease';
    let hasWetFrame = false;
    if (frame.wetnessMap && frame.wetnessMap.length > 0) {
      const wm = frame.wetnessMap;
      for (let i = 0; i < wm.length; i++) {
        if (wm[i] > 0.001) {
          hasWetFrame = true;
          break;
        }
      }
    }
    const needsVisualsUpdate =
      this.garmentVisualsDirty ||
      topologyChanged ||
      isHeatmapMode ||
      hasWetFrame ||
      (!this.vertexColorsDryWhite && this.visualizationMode === 'pbr-fabric' && Object.keys(this.garmentLayerStyles).length > 0);
    if (needsVisualsUpdate) {
      this.applyGarmentVisualizationAndColors();
      this.garmentVisualsDirty = false;
    }
    // Continuum fabric tension optics (Beer-Lambert pore sheer + nylon Fresnel sheen + knit ladder-run field)
    this.fabricTensionUniforms.uTensionOpticsEnabled.value = isHeatmapMode ? 0.0 : 1.0;
    const fabKey = `${fabric.id} ${fabric.name}`.toLowerCase();
    let hasHosieryLayerStyle = /hosiery|stocking|nylon/.test(fabKey);
    let hasSheerLayerStyle = false;
    for (const k in this.garmentLayerStyles) {
      const lFab = this.garmentLayerStyles[k]?.fabric;
      if (lFab) {
        const lKey = `${lFab.id} ${lFab.name}`.toLowerCase();
        if (/hosiery|stocking|nylon/.test(lKey)) {
          hasHosieryLayerStyle = true;
          hasSheerLayerStyle = true;
          break;
        }
        if (/sheer|lace|mesh|chiffon|organza|tulle/.test(lKey)) {
          hasSheerLayerStyle = true;
        }
      }
    }
    const isSheerTextile =
      hasSheerLayerStyle ||
      Boolean(this.activeFabricMaps?.transparent) ||
      /mesh|sheer|chiffon|organza|voile|lace|tulle|stocking|hosiery|nylon/.test(fabKey);
    const isOpaqueRibOrKnit =
      !isSheerTextile && /rib|knit|jersey|interlock|ponte|spandex|elastane|lycra/.test(fabKey);
    const isHeavyStructured =
      !isSheerTextile && /denim|leather|canvas|tweed|wool-coat|heavy|felt|velvet/.test(fabKey);
    this.fabricTensionUniforms.uTensionSheerGain.value = hasHosieryLayerStyle
      ? 1.12
      : isSheerTextile
        ? 0.94
        : isOpaqueRibOrKnit
          ? 0.18
          : isHeavyStructured
            ? 0.24
            : 0.42;
    this.updateFabricTensionAttributes(frame, fabric);

    // Update true reversed-winding inner fabric shell + 3D open-edge rim thickness wall!
    this.updateThickInnerShell(frame, topologyChanged, needsVisualsUpdate);

    // Rebuild 2D-authored 3D garment hardware (Zippers, Buttons, Snaps, Belt Loops) whenever topology updates
    if (frame.featureAnchors !== undefined) {
      this.rebuildGarmentFeatureHardware(frame.featureAnchors);
    } else if (topologyChanged && this.activeFeatureAnchors.length > 0) {
      this.rebuildGarmentFeatureHardware([]);
    }

    // Update topstitch color
    if (this.seamMat && this.appearance.topstitchHex) {
      this.seamMat.color.set(this.appearance.topstitchHex);
    }

    // Animate Catwalk Walk articulation if active
    if (this.lastPoseId === 'CATWALK_WALK' && this.lastMeasurements) {
      this.updateAvatarMeasurements(
        this.lastMeasurements,
        this.lastPoseId,
        this.avatarStyle,
        frame.metrics.walkPhaseRad
      );
    }

    this.updateSeamLinesGeometry(frame.positions, frame.normals);
    this.updateSewingThreadGeometry(frame.positions, frame.metrics.sewingClosurePct);
    this.updateTackLinesGeometry(frame.positions);
    this.updateFrayedThreadGeometry(frame.frayedThreadSegments, frame.frayedThreadColors);
    this.updateTrimPositions(frame.positions, frame.normals);
    this.updateGarmentFeatureHardwarePositions(frame.positions, frame.normals);
    this.updateTapeMeasureGeometry(frame.positions);
    this.updateChalkStrokesGeometry(frame.positions);
    this.requestRender();
  }

  private updateFabricTensionAttributes(frame: SimulationFrameOutput, fallbackFabric: EnhancedFabricProperty): void {
    if (!this.garmentGeo) return;
    const baseVertCount = Math.floor(frame.positions.length / 3);
    if (baseVertCount <= 0) return;
    const neededBaseLen = baseVertCount * 4;
    const freshTensionBuf = this.baseFabricTensionBuf.length !== neededBaseLen;
    if (freshTensionBuf) {
      this.baseFabricTensionBuf = new Float32Array(neededBaseLen);
    }
    const baseBuf = this.baseFabricTensionBuf;
    const strainSrc = this.cachedStrainMap;
    const ladderSrc = this.cachedLadderDamageMap;
    const hasStrain = Boolean(strainSrc && strainSrc.length >= baseVertCount);
    const hasLadder = Boolean(ladderSrc && ladderSrc.length >= baseVertCount);
    const pos = frame.positions;

    // Classify each vertex's optical textile class (1.0 = sheer nylon hosiery, 0.5 = stretch Chantilly lace, 0.0 = woven/knit)
    // and compute exact world-height top welt band ONLY on top ~4.4cm of stocking panels!
    const fallbackKey = `${fallbackFabric.id} ${fallbackFabric.name}`.toLowerCase();
    const defaultClass = /hosiery|stocking|nylon/.test(fallbackKey)
      ? 1.0
      : /lace/.test(fallbackKey)
        ? 0.5
        : 0.0;

    for (let i = 0; i < baseVertCount; i++) {
      const i4 = i * 4;
      const strainTarget = hasStrain ? Math.min(0.65, Math.max(-0.25, strainSrc![i] * 0.01)) : 0;
      const ladderVal = hasLadder ? Math.min(1, Math.max(0, ladderSrc![i])) : 0;
      baseBuf[i4] = freshTensionBuf ? strainTarget : baseBuf[i4] + (strainTarget - baseBuf[i4]) * 0.24;
      baseBuf[i4 + 1] = ladderVal;
      baseBuf[i4 + 2] = defaultClass;
      baseBuf[i4 + 3] = 0;
    }

    if (this.panels.length > 0) {
      for (let pIdx = 0; pIdx < this.panels.length; pIdx++) {
        const panel = this.panels[pIdx];
        const start = Math.max(0, panel.vertexStart);
        const end = Math.min(baseVertCount, start + Math.max(0, panel.vertexCount));
        if (end <= start) continue;
        const gKey = panel.materialKey ?? panel.garmentInstanceId;
        const layerStyle =
          (gKey ? this.garmentLayerStyles[gKey] : undefined) ??
          (panel.garmentInstanceId ? this.garmentLayerStyles[panel.garmentInstanceId] : undefined);
        const pFab = layerStyle?.fabric ?? fallbackFabric;
        const pFabKey = `${pFab.id} ${pFab.name}`.toLowerCase();
        const isHosieryPanel = /hosiery|stocking|nylon/.test(pFabKey);
        const isLacePanel = !isHosieryPanel && /lace/.test(pFabKey);
        const optClass = isHosieryPanel ? 1.0 : isLacePanel ? 0.5 : 0.0;

        let panelMaxY = -1e9;
        if (isHosieryPanel) {
          for (let v = start; v < end; v++) {
            const y = pos[v * 3 + 1];
            if (y > panelMaxY) panelMaxY = y;
          }
        }
        for (let v = start; v < end; v++) {
          const v4 = v * 4;
          baseBuf[v4 + 2] = optClass;
          if (isHosieryPanel) {
            const dyFromTop = panelMaxY - pos[v * 3 + 1];
            // Exact top 4.2cm reinforced stay-up thigh welt band (0.0 below 4.4cm -> 1.0 at top 1.4cm)
            const t = Math.max(0, Math.min(1, (0.044 - dyFromTop) / 0.030));
            baseBuf[v4 + 3] = t * t * (3 - 2 * t);
          } else {
            baseBuf[v4 + 3] = 0;
          }
        }
      }
    } else if (defaultClass >= 0.8) {
      let maxY = -1e9;
      for (let i = 0; i < baseVertCount; i++) {
        const y = pos[i * 3 + 1];
        if (y > maxY) maxY = y;
      }
      for (let i = 0; i < baseVertCount; i++) {
        const dyFromTop = maxY - pos[i * 3 + 1];
        const t = Math.max(0, Math.min(1, (0.044 - dyFromTop) / 0.030));
        baseBuf[i * 4 + 3] = t * t * (3 - 2 * t);
      }
    }

    let baseAttr = this.garmentGeo.getAttribute('aFabricTension') as THREE.BufferAttribute | undefined;
    if (!baseAttr || baseAttr.count !== baseVertCount || baseAttr.itemSize !== 4) {
      baseAttr = new THREE.BufferAttribute(new Float32Array(baseBuf), 4);
      this.garmentGeo.setAttribute('aFabricTension', baseAttr);
    } else {
      (baseAttr.array as Float32Array).set(baseBuf);
      baseAttr.needsUpdate = true;
    }

    if (this.garmentSubdivGeo && this.loopSubdivStencil) {
      const stencil = this.loopSubdivStencil;
      const subVerts = stencil.subVertCount;
      const neededSubLen = subVerts * 4;
      if (this.subdivFabricTensionBuf.length !== neededSubLen) {
        this.subdivFabricTensionBuf = new Float32Array(neededSubLen);
      }
      const subBuf = this.subdivFabricTensionBuf;
      const evenCount = Math.min(baseVertCount, stencil.baseVertCount);
      for (let i = 0; i < evenCount; i++) {
        const i4 = i * 4;
        subBuf[i4] = baseBuf[i4];
        subBuf[i4 + 1] = baseBuf[i4 + 1];
        subBuf[i4 + 2] = baseBuf[i4 + 2];
        subBuf[i4 + 3] = baseBuf[i4 + 3];
      }
      const edgeA = stencil.edgeA;
      const edgeB = stencil.edgeB;
      const edgeCount = stencil.edgeCount;
      for (let e = 0; e < edgeCount; e++) {
        const a4 = edgeA[e] * 4;
        const b4 = edgeB[e] * 4;
        const dst4 = (stencil.baseVertCount + e) * 4;
        subBuf[dst4] = (baseBuf[a4] + baseBuf[b4]) * 0.5;
        subBuf[dst4 + 1] = (baseBuf[a4 + 1] + baseBuf[b4 + 1]) * 0.5;
        subBuf[dst4 + 2] = (baseBuf[a4 + 2] + baseBuf[b4 + 2]) * 0.5;
        subBuf[dst4 + 3] = (baseBuf[a4 + 3] + baseBuf[b4 + 3]) * 0.5;
      }
      let subAttr = this.garmentSubdivGeo.getAttribute('aFabricTension') as THREE.BufferAttribute | undefined;
      if (!subAttr || subAttr.count !== subVerts || subAttr.itemSize !== 4) {
        subAttr = new THREE.BufferAttribute(new Float32Array(subBuf), 4);
        this.garmentSubdivGeo.setAttribute('aFabricTension', subAttr);
      } else {
        (subAttr.array as Float32Array).set(subBuf);
        subAttr.needsUpdate = true;
      }
    }
  }

  private updateFrayedThreadGeometry(segments?: Float32Array, colors?: Float32Array): void {
    if (!this.frayedThreadGeo || !this.frayedThreadLines) return;
    if (!segments || segments.length < 6 || !this.visibility.showGarment) {
      this.frayedThreadLines.visible = false;
      return;
    }
    const vertCount = Math.floor(segments.length / 3);
    let posAttr = this.frayedThreadGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count !== vertCount) {
      posAttr = new THREE.BufferAttribute(new Float32Array(segments), 3);
      this.frayedThreadGeo.setAttribute('position', posAttr);
    } else {
      (posAttr.array as Float32Array).set(segments);
      posAttr.needsUpdate = true;
    }
    let colAttr = this.frayedThreadGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    const hasMatchingColors = Boolean(colors && colors.length === segments.length);
    if (!colAttr || colAttr.count !== vertCount) {
      const colData = hasMatchingColors
        ? new Float32Array(colors!)
        : new Float32Array(vertCount * 3).fill(0.88);
      colAttr = new THREE.BufferAttribute(colData, 3);
      this.frayedThreadGeo.setAttribute('color', colAttr);
    } else if (hasMatchingColors) {
      (colAttr.array as Float32Array).set(colors!);
      colAttr.needsUpdate = true;
    } else {
      (colAttr.array as Float32Array).fill(0.88);
      colAttr.needsUpdate = true;
    }
    this.frayedThreadLines.visible = true;
  }

  /**
   * Zero-allocation baked cache playback upload: updates cloth vertex & normal GPU buffers in-place
   * and synchronizes the rigged avatar or dress-form walk pose to the exact baked timestamp.
   */
  public applyBakedClothFrame(
    positions: Float32Array,
    normals: Float32Array,
    avatarNormTime: number,
    walkPhaseRad: number
  ): void {
    if (this.disposed || !this.garmentGeo) return;
    const posAttr = this.garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.array.length !== positions.length) return;

    (posAttr.array as Float32Array).set(positions);
    posAttr.needsUpdate = true;

    const normAttr = this.garmentGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (normAttr && normAttr.array.length === normals.length) {
      (normAttr.array as Float32Array).set(normals);
      normAttr.needsUpdate = true;
    }
    this.garmentBvhDirty = true;

    if (this.isSubdivRenderActive()) {
      this.evaluateAndUploadSubdivSurface(positions, normals);
      if (this.garmentMesh && this.garmentMesh.geometry !== this.garmentSubdivGeo) {
        this.garmentMesh.geometry = this.garmentSubdivGeo!;
      }
    } else {
      this.subdivNeedsEval = this.garmentSubdivGeo !== null;
    }

    if (this.lastFrame) {
      this.updateThickInnerShell(
        {
          ...this.lastFrame,
          positions,
          normals
        },
        false
      );
    }

    if (this.riggedAvatar.isActiveRiggedAvatar()) {
      this.riggedAvatar.scrubNormalizedTime(avatarNormTime);
    } else if (this.lastPoseId === 'CATWALK_WALK' && this.lastMeasurements) {
      this.updateAvatarMeasurements(
        this.lastMeasurements,
        this.lastPoseId,
        this.avatarStyle,
        walkPhaseRad
      );
    }

    this.updateSeamLinesGeometry(positions, normals);
    this.updateTackLinesGeometry(positions);
    this.updateTrimPositions(positions, normals);
    this.updateGarmentFeatureHardwarePositions(positions, normals);
    this.updateTapeMeasureGeometry(positions);
    this.updateChalkStrokesGeometry(positions);
    this.requestRender();
  }

  /**
   * Extracts open boundary half-edges `(u, v)` belonging to exactly one triangle
   * so we can extrude real 3D fabric cross-section thickness walls along every hem,
   * neckline, cuff, lapel, and open cut edge!
   */
  private extractOpenBoundaryEdges(indexAttr: THREE.BufferAttribute | null): Uint32Array {
    if (!indexAttr || indexAttr.count < 3) return new Uint32Array(0);
    const idx = indexAttr.array;
    const triLen = indexAttr.count;
    const edgeCounts = new Map<number, number>();
    const edgeDirs: number[] = [];
    const stride = 65536;

    for (let t = 0; t < triLen; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      const pairs: readonly [number, number][] = [
        [a, b],
        [b, c],
        [c, a]
      ];
      for (let p = 0; p < 3; p++) {
        const u = pairs[p][0];
        const v = pairs[p][1];
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const key = lo * stride + hi;
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
      }
    }

    for (let t = 0; t < triLen; t += 3) {
      const a = idx[t];
      const b = idx[t + 1];
      const c = idx[t + 2];
      const pairs: readonly [number, number][] = [
        [a, b],
        [b, c],
        [c, a]
      ];
      for (let p = 0; p < 3; p++) {
        const u = pairs[p][0];
        const v = pairs[p][1];
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const key = lo * stride + hi;
        if (edgeCounts.get(key) === 1) {
          edgeDirs.push(u, v);
        }
      }
    }

    return new Uint32Array(edgeDirs);
  }

  private updateThickInnerShell(
    frame: SimulationFrameOutput,
    topologyChanged = false,
    colorsUpdated = true
  ): void {
    if (!this.garmentInnerShellMesh || !this.garmentInnerShellGeo || !this.garmentGeo) return;
    const hasCloth = frame.positions.length > 0;
    let hasLayerStyles = false;
    for (const _ in this.garmentLayerStyles) {
      hasLayerStyles = true;
      break;
    }
    const isSheerTransparent =
      !hasLayerStyles &&
      Boolean(this.activeFabricMaps?.transparent && this.activeFabricMaps.opacity < 0.92);
    const showSolidShell =
      hasCloth &&
      this.visibility.showGarment &&
      !isSheerTransparent &&
      (this.visualizationMode === 'pbr-fabric' ||
        this.visualizationMode === 'thick-surface' ||
        this.visualizationMode === 'monochrome');

    this.garmentInnerShellMesh.visible = showSolidShell;
    if (this.garmentBackfaceMesh) {
      this.garmentBackfaceMesh.visible = false;
    }
    if (!showSolidShell) {
      if (this.garmentEdgeRimMesh) this.garmentEdgeRimMesh.visible = false;
      return;
    }

    // Physical 3D fabric thickness offset (true mm -> meters, per-garment aware when multiple garments are worn!)
    const rawMm = Math.max(0.1, this.appearance.thicknessMm);
    const isThickMode = this.visualizationMode === 'thick-surface';
    const visualScale = isThickMode ? 1.45 : 0.65;
    // Cap PBR inner-shell offset <= 0.65mm so tight garments never poke inner shell into avatar skin or z-fight 3mm folds!
    const defaultThickOffsetM = isThickMode
      ? Math.max(0.0014, rawMm * 0.001 * visualScale)
      : Math.min(0.00065, Math.max(0.0003, rawMm * 0.001 * visualScale));
    const useSubdiv = this.isSubdivRenderActive();
    const stencil = useSubdiv ? this.loopSubdivStencil! : null;
    const subBufs = useSubdiv ? this.loopSubdivBuffers! : null;
    const pSrc = useSubdiv && subBufs ? subBufs.positions : frame.positions;
    const nSrc = useSubdiv && subBufs ? subBufs.normals : frame.normals;
    const nVerts = pSrc.length / 3;
    const nBaseVerts = frame.positions.length / 3;
    const activeOuterGeo = useSubdiv && this.garmentSubdivGeo ? this.garmentSubdivGeo : this.garmentGeo;

    let posAttr = this.garmentInnerShellGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    let normAttr = this.garmentInnerShellGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const modeChanged = this.innerShellWasSubdiv !== useSubdiv;
    this.innerShellWasSubdiv = useSubdiv;
    const needsRebuild = !posAttr || posAttr.count !== nVerts || topologyChanged || modeChanged;

    if (!posAttr || posAttr.count !== nVerts) {
      posAttr = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3);
      this.garmentInnerShellGeo.setAttribute('position', posAttr);
    }
    if (!normAttr || normAttr.count !== nVerts) {
      normAttr = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3);
      this.garmentInnerShellGeo.setAttribute('normal', normAttr);
    }

    // Mirror UVs and vertex colors from active outer garment mesh so inner shell looks like real lit fabric!
    const outerUv = activeOuterGeo.getAttribute('uv');
    if (outerUv && (needsRebuild || this.garmentInnerShellGeo.getAttribute('uv') !== outerUv)) {
      this.garmentInnerShellGeo.setAttribute('uv', outerUv);
    }
    const outerCol = activeOuterGeo.getAttribute('color');
    if (outerCol && (needsRebuild || this.garmentInnerShellGeo.getAttribute('color') !== outerCol)) {
      this.garmentInnerShellGeo.setAttribute('color', outerCol);
    }

    // Reverse triangle winding (a, b, c) -> (a, c, b) so FrontSide faces cleanly inward with zero blackface!
    if (needsRebuild && activeOuterGeo.index) {
      if (useSubdiv && stencil) {
        this.garmentInnerShellGeo.setIndex(new THREE.BufferAttribute(stencil.subReversedIndices, 1));
      } else {
        const srcIdx = activeOuterGeo.index.array;
        const revIdx = new Uint32Array(srcIdx.length);
        for (let t = 0; t < srcIdx.length; t += 3) {
          revIdx[t] = srcIdx[t];
          revIdx[t + 1] = srcIdx[t + 2];
          revIdx[t + 2] = srcIdx[t + 1];
        }
        this.garmentInnerShellGeo.setIndex(new THREE.BufferAttribute(revIdx, 1));
      }
    }

    const posOut = posAttr.array as Float32Array;
    const normOut = normAttr.array as Float32Array;
    const panels = this.panels;
    if (hasLayerStyles && panels.length > 0) {
      if (this.subdivVertThickScratch.length < nBaseVerts) {
        this.subdivVertThickScratch = new Float32Array(nBaseVerts);
      }
      const baseThick = this.subdivVertThickScratch;
      baseThick.fill(defaultThickOffsetM, 0, nBaseVerts);
      for (let p = 0; p < panels.length; p++) {
        const panel = panels[p];
        const gId = panel.garmentInstanceId;
        const st = gId ? this.garmentLayerStyles[gId] : undefined;
        const pThickM = st
          ? isThickMode
            ? Math.max(0.0014, Math.max(0.1, st.thicknessMm) * 0.001 * visualScale)
            : Math.min(0.00065, Math.max(0.0003, Math.max(0.1, st.thicknessMm) * 0.001 * visualScale))
          : defaultThickOffsetM;
        const start = Math.max(0, panel.vertexStart);
        const end = Math.min(nBaseVerts, panel.vertexStart + panel.vertexCount);
        baseThick.fill(pThickM, start, end);
      }
      for (let i = 0; i < nBaseVerts; i++) {
        const i3 = i * 3;
        const tM = baseThick[i];
        const nx = nSrc[i3], ny = nSrc[i3 + 1], nz = nSrc[i3 + 2];
        posOut[i3] = pSrc[i3] - nx * tM;
        posOut[i3 + 1] = pSrc[i3 + 1] - ny * tM;
        posOut[i3 + 2] = pSrc[i3 + 2] - nz * tM;
        normOut[i3] = -nx;
        normOut[i3 + 1] = -ny;
        normOut[i3 + 2] = -nz;
      }
      if (useSubdiv && stencil) {
        const edgeA = stencil.edgeA;
        const nEdges = stencil.edgeCount;
        for (let e = 0; e < nEdges; e++) {
          const vIdx = nBaseVerts + e;
          const i3 = vIdx * 3;
          const tM = baseThick[edgeA[e]];
          const nx = nSrc[i3], ny = nSrc[i3 + 1], nz = nSrc[i3 + 2];
          posOut[i3] = pSrc[i3] - nx * tM;
          posOut[i3 + 1] = pSrc[i3 + 1] - ny * tM;
          posOut[i3 + 2] = pSrc[i3 + 2] - nz * tM;
          normOut[i3] = -nx;
          normOut[i3 + 1] = -ny;
          normOut[i3 + 2] = -nz;
        }
      }
    } else {
      for (let i = 0; i < nVerts; i++) {
        const i3 = i * 3;
        const nx = nSrc[i3];
        const ny = nSrc[i3 + 1];
        const nz = nSrc[i3 + 2];
        posOut[i3] = pSrc[i3] - nx * defaultThickOffsetM;
        posOut[i3 + 1] = pSrc[i3 + 1] - ny * defaultThickOffsetM;
        posOut[i3 + 2] = pSrc[i3 + 2] - nz * defaultThickOffsetM;
        // Negate vertex normal directly so inner FrontSide shell receives crisp physically-correct lighting!
        normOut[i3] = -nx;
        normOut[i3 + 1] = -ny;
        normOut[i3 + 2] = -nz;
      }
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;

    // Build 3D Boundary Rim Walls along every open hem/cuff/collar/slit so fabric thickness is unmistakably visible!
    if (this.garmentEdgeRimMesh && this.garmentEdgeRimGeo) {
      const bEdges = useSubdiv && stencil ? stencil.subBoundaryEdges : this.cachedBoundaryEdges;
      const edgeCount = bEdges ? bEdges.length / 2 : 0;
      let hasHiddenOrSheerLayer = false;
      if (hasLayerStyles) {
        for (const k in this.garmentLayerStyles) {
          const st = this.garmentLayerStyles[k];
          if (!st.visible) {
            hasHiddenOrSheerLayer = true;
            break;
          }
          const entry = this.garmentLayerMaterials.get(st.instanceId);
          if (entry?.isSheer) {
            hasHiddenOrSheerLayer = true;
            break;
          }
        }
      }
      const showRim =
        edgeCount > 0 &&
        !hasHiddenOrSheerLayer &&
        (rawMm >= 0.45 || this.visualizationMode === 'thick-surface') &&
        this.visualizationMode !== 'monochrome';
      this.garmentEdgeRimMesh.visible = showRim;

      if (showRim && bEdges) {
        const quadVerts = edgeCount * 4;
        let rPos = this.garmentEdgeRimGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
        let rNorm = this.garmentEdgeRimGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
        let rUv = this.garmentEdgeRimGeo.getAttribute('uv') as THREE.BufferAttribute | undefined;
        let rCol = this.garmentEdgeRimGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
        const rimCreated = !rPos || rPos.count !== quadVerts;

        if (rimCreated) {
          rPos = new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3);
          rNorm = new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3);
          rUv = new THREE.BufferAttribute(new Float32Array(quadVerts * 2), 2);
          rCol = new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3);
          const rIdx = new Uint32Array(edgeCount * 6);
          for (let e = 0; e < edgeCount; e++) {
            const v0 = e * 4;
            const t0 = e * 6;
            rIdx[t0] = v0;
            rIdx[t0 + 1] = v0 + 1;
            rIdx[t0 + 2] = v0 + 2;
            rIdx[t0 + 3] = v0;
            rIdx[t0 + 4] = v0 + 2;
            rIdx[t0 + 5] = v0 + 3;
          }
          this.garmentEdgeRimGeo.setAttribute('position', rPos);
          this.garmentEdgeRimGeo.setAttribute('normal', rNorm);
          this.garmentEdgeRimGeo.setAttribute('uv', rUv);
          this.garmentEdgeRimGeo.setAttribute('color', rCol);
          this.garmentEdgeRimGeo.setIndex(new THREE.BufferAttribute(rIdx, 1));
        }

        const rp = rPos!.array as Float32Array;
        const rn = rNorm!.array as Float32Array;
        const updateRimUv = rimCreated || topologyChanged;
        const updateRimCol = rimCreated || topologyChanged || colorsUpdated;
        const ru = updateRimUv ? (rUv!.array as Float32Array) : null;
        const rc = updateRimCol ? (rCol!.array as Float32Array) : null;
        const srcUvArr = updateRimUv && outerUv ? (outerUv.array as Float32Array) : null;
        const srcColArr = updateRimCol && outerCol ? (outerCol.array as Float32Array) : null;

        for (let e = 0; e < edgeCount; e++) {
          const u = bEdges[e * 2];
          const v = bEdges[e * 2 + 1];
          const u3 = u * 3;
          const v3 = v * 3;
          const baseV = e * 4;
          const p0 = baseV * 3;

          // Quad corners: 0=outerU, 1=outerV, 2=innerV, 3=innerU
          const oux = pSrc[u3];
          const ouy = pSrc[u3 + 1];
          const ouz = pSrc[u3 + 2];
          const ovx = pSrc[v3];
          const ovy = pSrc[v3 + 1];
          const ovz = pSrc[v3 + 2];
          const iux = posOut[u3];
          const iuy = posOut[u3 + 1];
          const iuz = posOut[u3 + 2];
          const ivx = posOut[v3];
          const ivy = posOut[v3 + 1];
          const ivz = posOut[v3 + 2];

          rp[p0] = oux;
          rp[p0 + 1] = ouy;
          rp[p0 + 2] = ouz;
          rp[p0 + 3] = ovx;
          rp[p0 + 4] = ovy;
          rp[p0 + 5] = ovz;
          rp[p0 + 6] = ivx;
          rp[p0 + 7] = ivy;
          rp[p0 + 8] = ivz;
          rp[p0 + 9] = iux;
          rp[p0 + 10] = iuy;
          rp[p0 + 11] = iuz;

          // Outward rim edge normal = cross(edgeVec, inwardThicknessVec)
          const ex = ovx - oux;
          const ey = ovy - ouy;
          const ez = ovz - ouz;
          const tx = iux - oux;
          const ty = iuy - ouy;
          const tz = iuz - ouz;
          let rnx = ey * tz - ez * ty;
          let rny = ez * tx - ex * tz;
          let rnz = ex * ty - ey * tx;
          const rLenSq = rnx * rnx + rny * rny + rnz * rnz;
          if (rLenSq > 1e-16) {
            const invLen = 1 / Math.sqrt(rLenSq);
            rnx *= invLen;
            rny *= invLen;
            rnz *= invLen;
          } else {
            rnx = nSrc[u3];
            rny = nSrc[u3 + 1];
            rnz = nSrc[u3 + 2];
          }
          rn[p0] = rnx;
          rn[p0 + 1] = rny;
          rn[p0 + 2] = rnz;
          rn[p0 + 3] = rnx;
          rn[p0 + 4] = rny;
          rn[p0 + 5] = rnz;
          rn[p0 + 6] = rnx;
          rn[p0 + 7] = rny;
          rn[p0 + 8] = rnz;
          rn[p0 + 9] = rnx;
          rn[p0 + 10] = rny;
          rn[p0 + 11] = rnz;

          if (ru && srcUvArr) {
            const uvBase = baseV * 2;
            const uu = srcUvArr[u * 2] ?? 0;
            const uv = srcUvArr[u * 2 + 1] ?? 0;
            const vu = srcUvArr[v * 2] ?? 0;
            const vv = srcUvArr[v * 2 + 1] ?? 0;
            ru[uvBase] = uu;
            ru[uvBase + 1] = uv;
            ru[uvBase + 2] = vu;
            ru[uvBase + 3] = vv;
            ru[uvBase + 4] = vu;
            ru[uvBase + 5] = vv;
            ru[uvBase + 6] = uu;
            ru[uvBase + 7] = uv;
          }
          if (rc) {
            if (hasLayerStyles && panels.length > 0) {
              // In multi-garment mode outerCol is white so per-garment materials tint the cloth;
              // tint each boundary edge rim directly from its owning garment layer color!
              const baseU = useSubdiv && stencil && u >= nBaseVerts ? stencil.edgeA[u - nBaseVerts] : u;
              const baseVIdx = useSubdiv && stencil && v >= nBaseVerts ? stencil.edgeA[v - nBaseVerts] : v;
              let r0 = 0.25, g0 = 0.25, b0 = 0.25;
              let r1 = 0.25, g1 = 0.25, b1 = 0.25;
              for (let pi = 0; pi < panels.length; pi++) {
                const pan = panels[pi];
                const ps = pan.vertexStart;
                const pe = ps + pan.vertexCount;
                if (baseU >= ps && baseU < pe) {
                  const gKey = pan.materialKey ?? pan.garmentInstanceId;
                  const st = gKey ? this.garmentLayerStyles[gKey] : undefined;
                  if (st?.colorwayHex) {
                    this.tmpColor.set(st.colorwayHex);
                    r0 = this.tmpColor.r * 0.88;
                    g0 = this.tmpColor.g * 0.88;
                    b0 = this.tmpColor.b * 0.88;
                  }
                  break;
                }
              }
              for (let pi = 0; pi < panels.length; pi++) {
                const pan = panels[pi];
                const ps = pan.vertexStart;
                const pe = ps + pan.vertexCount;
                if (baseVIdx >= ps && baseVIdx < pe) {
                  const gKey = pan.materialKey ?? pan.garmentInstanceId;
                  const st = gKey ? this.garmentLayerStyles[gKey] : undefined;
                  if (st?.colorwayHex) {
                    this.tmpColor.set(st.colorwayHex);
                    r1 = this.tmpColor.r * 0.88;
                    g1 = this.tmpColor.g * 0.88;
                    b1 = this.tmpColor.b * 0.88;
                  }
                  break;
                }
              }
              rc[p0] = r0;
              rc[p0 + 1] = g0;
              rc[p0 + 2] = b0;
              rc[p0 + 3] = r1;
              rc[p0 + 4] = g1;
              rc[p0 + 5] = b1;
              rc[p0 + 6] = r1;
              rc[p0 + 7] = g1;
              rc[p0 + 8] = b1;
              rc[p0 + 9] = r0;
              rc[p0 + 10] = g0;
              rc[p0 + 11] = b0;
            } else if (srcColArr) {
              const r0 = srcColArr[u3] ?? 1;
              const g0 = srcColArr[u3 + 1] ?? 1;
              const b0 = srcColArr[u3 + 2] ?? 1;
              const r1 = srcColArr[v3] ?? 1;
              const g1 = srcColArr[v3 + 1] ?? 1;
              const b1 = srcColArr[v3 + 2] ?? 1;
              rc[p0] = r0;
              rc[p0 + 1] = g0;
              rc[p0 + 2] = b0;
              rc[p0 + 3] = r1;
              rc[p0 + 4] = g1;
              rc[p0 + 5] = b1;
              rc[p0 + 6] = r1;
              rc[p0 + 7] = g1;
              rc[p0 + 8] = b1;
              rc[p0 + 9] = r0;
              rc[p0 + 10] = g0;
              rc[p0 + 11] = b0;
            } else {
              for (let k = 0; k < 12; k++) rc[p0 + k] = 1;
            }
          }
        }
        rPos!.needsUpdate = true;
        rNorm!.needsUpdate = true;
        if (updateRimUv) rUv!.needsUpdate = true;
        if (updateRimCol) rCol!.needsUpdate = true;
      }
    }
  }

  private updateSeamLinesGeometry(positions: Float32Array, normals?: Float32Array): void {
    if (
      !this.visibility.showSeamLines ||
      !this.visibility.showGarment ||
      !this.seamGeo ||
      !this.seamLines ||
      !this.seamEdgeIndices ||
      this.seamEdgeIndices.length === 0
    ) {
      return;
    }
    const edgeVertCount = this.seamEdgeIndices.length;
    const nVerts = positions.length / 3;
    const hasNormals = Boolean(normals && normals.length >= positions.length);
    let attr = this.seamGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    let needsDistances = false;
    if (!attr || attr.count !== edgeVertCount) {
      attr = new THREE.BufferAttribute(new Float32Array(edgeVertCount * 3), 3);
      this.seamGeo.setAttribute('position', attr);
      needsDistances = true;
    }
    const out = attr.array as Float32Array;
    for (let i = 0; i < edgeVertCount; i++) {
      const idx = Math.min(nVerts - 1, this.seamEdgeIndices[i]);
      const vIdx = idx * 3;
      const x = positions[vIdx];
      const y = positions[vIdx + 1];
      const z = positions[vIdx + 2];
      if (hasNormals && normals) {
        const nx = normals[vIdx];
        const ny = normals[vIdx + 1];
        const nz = normals[vIdx + 2];
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > 1e-5) {
          const s = 0.0009 / nLen;
          out[i * 3] = x + nx * s;
          out[i * 3 + 1] = y + ny * s;
          out[i * 3 + 2] = z + nz * s;
          continue;
        }
      }
      const r = Math.hypot(x, z) || 1;
      out[i * 3] = x + (x / r) * 0.0009;
      out[i * 3 + 1] = y;
      out[i * 3 + 2] = z + (z / r) * 0.0009;
    }
    attr.needsUpdate = true;
    if (needsDistances) {
      this.seamLines.computeLineDistances();
    }
  }

  private updateSewingThreadGeometry(positions: Float32Array, closurePct: number): void {
    if (!this.sewingThreadGeo || !this.sewingThreadLines) return;
    const edges = this.sewingThreadEdgeIndices;
    if (!edges || edges.length === 0 || closurePct >= 99) {
      this.sewingThreadLines.visible = false;
      return;
    }
    const nVerts = positions.length / 3;
    const edgeCount = edges.length;
    let attr = this.sewingThreadGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== edgeCount) {
      attr = new THREE.BufferAttribute(new Float32Array(edgeCount * 3), 3);
      this.sewingThreadGeo.setAttribute('position', attr);
    }
    const out = attr.array as Float32Array;
    for (let i = 0; i < edgeCount; i++) {
      const idx = Math.min(nVerts - 1, edges[i]) * 3;
      out[i * 3] = positions[idx];
      out[i * 3 + 1] = positions[idx + 1];
      out[i * 3 + 2] = positions[idx + 2];
    }
    attr.needsUpdate = true;
    this.sewingThreadGeo.computeBoundingSphere();
    this.sewingThreadLines.visible = this.visibility.showGarment;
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

  private updateTrimPositions(positions: Float32Array, normals: Float32Array): void {
    if (!this.trimsGroup) return;
    const nVerts = positions.length / 3;
    for (let i = 0; i < this.activeTrims.length; i++) {
      const trim = this.activeTrims[i];
      const meshGroup = this.trimsGroup.children[i];
      if (!meshGroup) continue;
      const vIdx = Math.min(nVerts - 1, Math.max(0, trim.vertexIndex)) * 3;
      const nx = normals[vIdx];
      const ny = normals[vIdx + 1];
      const nz = normals[vIdx + 2];
      this.tmpVecC.set(nx, ny, nz).normalize();
      meshGroup.position.set(
        positions[vIdx] + this.tmpVecC.x * 0.003,
        positions[vIdx + 1] + this.tmpVecC.y * 0.003,
        positions[vIdx + 2] + this.tmpVecC.z * 0.003
      );
      this.tmpQuat.setFromUnitVectors(this.tmpZAxis, this.tmpVecC);
      meshGroup.quaternion.copy(this.tmpQuat);
    }
  }

  private rebuildGarmentFeatureHardware(anchors: readonly CompiledFeature3DAnchor[]): void {
    this.activeFeatureAnchors = anchors;
    this.activeFeatureUnits = [];
    this.activeFeatureLines = [];
    this.activeCordonPairs = [];
    if (!this.featureGroup) return;
    while (this.featureGroup.children.length > 0) {
      const child = this.featureGroup.children[0];
      child.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach(mat => mat.dispose());
          else m.material?.dispose();
        } else if ((obj as THREE.Line).isLine) {
          const l = obj as THREE.Line;
          l.geometry?.dispose();
          if (Array.isArray(l.material)) l.material.forEach(mat => mat.dispose());
          else l.material?.dispose();
        }
      });
      this.featureGroup.remove(child);
    }

    for (const anchor of anchors) {
      if (anchor.kind === 'zipper') {
        const verts = anchor.vertexIndices;
        const partner = anchor.partnerVertexIndices;
        if (verts.length === 0) continue;
        const sliderIdx = Math.min(verts.length - 1, Math.max(0, Math.round(anchor.openRatio * (verts.length - 1))));
        const secondSliderIdx = anchor.dualSliders
          ? Math.max(0, Math.min(verts.length - 1, Math.round((1 - anchor.openRatio * 0.35) * (verts.length - 1))))
          : -1;

        if (partner && partner.length === verts.length) {
          // Split-edge zipper: smooth half-teeth along BOTH parted edges + hinged slider at the V-junction midpoint!
          const addHalfTeeth = (chain: readonly number[]) => {
            for (let i = 0; i < chain.length; i++) {
              const unit = buildGarmentFeatureUnitMesh(
                'zipper-tooth-half',
                anchor.finish,
                anchor.colorHex,
                anchor.sizeMm,
                {
                  subStyle: anchor.subStyle,
                  secondaryColorHex: anchor.secondaryColorHex
                }
              );
              this.featureGroup!.add(unit);
              this.activeFeatureUnits.push({
                vertexIndex: chain[i],
                tangentPrevIdx: chain[Math.max(0, i - 1)],
                tangentNextIdx: chain[Math.min(chain.length - 1, i + 1)],
                obj: unit
              });
            }
          };
          addHalfTeeth(verts);
          addHalfTeeth(partner);

          const sliderIndices = [sliderIdx];
          if (secondSliderIdx >= 0 && secondSliderIdx !== sliderIdx) sliderIndices.push(secondSliderIdx);
          for (const sIdx of sliderIndices) {
            const sliderObj = buildGarmentFeatureUnitMesh(
              'zipper-slider',
              anchor.finish,
              anchor.colorHex,
              anchor.sizeMm,
              {
                subStyle: anchor.subStyle,
                secondaryColorHex: anchor.secondaryColorHex
              }
            );
            this.featureGroup.add(sliderObj);
            const pullPivot = sliderObj.userData.pullPivot as THREE.Object3D | undefined;
            this.activeFeatureUnits.push({
              vertexIndex: verts[sIdx],
              partnerVertexIndex: partner[sIdx],
              tangentPrevIdx: verts[Math.max(0, sIdx - 1)],
              tangentNextIdx: verts[Math.min(verts.length - 1, sIdx + 1)],
              obj: sliderObj,
              ...(pullPivot ? { pullPivot, pullSim: new ZipperPullPendulumSim() } : {})
            });
          }
        } else {
          for (let i = 0; i < verts.length; i++) {
            const isSlider = i === sliderIdx || (secondSliderIdx >= 0 && i === secondSliderIdx && secondSliderIdx !== sliderIdx);
            const unit = buildGarmentFeatureUnitMesh(
              isSlider ? 'zipper-slider' : 'zipper-tooth',
              anchor.finish,
              anchor.colorHex,
              anchor.sizeMm,
              {
                subStyle: anchor.subStyle,
                secondaryColorHex: anchor.secondaryColorHex
              }
            );
            this.featureGroup.add(unit);
            const pullPivot = isSlider ? (unit.userData.pullPivot as THREE.Object3D | undefined) : undefined;
            this.activeFeatureUnits.push({
              vertexIndex: verts[i],
              tangentPrevIdx: verts[Math.max(0, i - 1)],
              tangentNextIdx: verts[Math.min(verts.length - 1, i + 1)],
              obj: unit,
              ...(pullPivot ? { pullPivot, pullSim: new ZipperPullPendulumSim() } : {})
            });
          }
        }
        // Render placket topstitching along zipper edge(s)
        const stitchChains = partner && partner.length >= 2 ? [verts, partner] : [verts];
        for (const chain of stitchChains) {
          if (chain.length < 2) continue;
          const motifSegs = getStitchMotifLocalSegments('single');
          const repeatsPerSpan = 3;
          const totalSegs = (chain.length - 1) * repeatsPerSpan * motifSegs.length;
          const posArr = new Float32Array(totalSegs * 2 * 3);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
          const mat = new THREE.LineBasicMaterial({
            color: anchor.secondaryColorHex || '#2E2B28',
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
          });
          const segObj = new THREE.LineSegments(geo, mat);
          segObj.renderOrder = 4;
          this.featureGroup.add(segObj);
          this.activeFeatureLines.push({
            vertexIndices: chain,
            line: segObj,
            posArr,
            isDashed: false,
            motifSegments: motifSegs,
            motifWidthM: Math.max(0.005, (anchor.widthMm ?? 12) / 2000),
            repeatsPerSpan
          });
        }
      } else if (anchor.kind === 'drawstring') {
        const verts = anchor.vertexIndices;
        if (verts.length === 0) continue;
        const cordStyleId = (anchor.subStyle as CordonStyleId | undefined) ?? 'round-braided';
        const cordSpec = CORDON_STYLE_CATALOG[cordStyleId] ?? CORDON_STYLE_CATALOG['round-braided'];
        const cordLenM = Math.max(0.08, Math.min(0.32, (anchor.sizeMm || 160) / 1000));
        const cordRadM = Math.max(0.0016, Math.min(0.006, ((anchor.thicknessMm ?? cordSpec.radiusMm) / 1000)));
        const nodeCount = 8;
        const cordMat = new THREE.MeshStandardMaterial({
          color: anchor.colorHex || cordSpec.defaultColorHex,
          roughness: cordSpec.roughness,
          metalness: cordSpec.metalness
        });
        const strands: Array<{
          readonly vertexIndex: number;
          readonly eyeletObj: THREE.Object3D;
          readonly agletObj: THREE.Object3D;
          readonly segMeshes: THREE.Mesh[];
          readonly sim: CordonStrandSim;
          readonly flatAspect: number;
        }> = [];
        for (let sIdx = 0; sIdx < Math.min(2, verts.length); sIdx++) {
          const vIdx = verts[sIdx];
          const eyeletObj = buildGarmentFeatureUnitMesh(
            'cordon-eyelet',
            anchor.finish || 'silver',
            anchor.colorHex,
            12
          );
          const agletObj = buildGarmentFeatureUnitMesh(
            'cordon-aglet',
            anchor.finish || 'silver',
            anchor.colorHex,
            12
          );
          this.featureGroup.add(eyeletObj);
          this.featureGroup.add(agletObj);
          const segMeshes: THREE.Mesh[] = [];
          for (let seg = 0; seg < nodeCount - 1; seg++) {
            const segGeo = new THREE.CylinderGeometry(cordRadM, cordRadM, 1.0, 8, 1, false);
            const segMesh = new THREE.Mesh(segGeo, cordMat.clone());
            segMesh.castShadow = true;
            segMesh.receiveShadow = true;
            this.featureGroup.add(segMesh);
            segMeshes.push(segMesh);
          }
          strands.push({
            vertexIndex: vIdx,
            eyeletObj,
            agletObj,
            segMeshes,
            sim: new CordonStrandSim(cordLenM, nodeCount, 0.011),
            flatAspect: cordSpec.flatAspect
          });
        }
        cordMat.dispose();
        if (strands.length > 0) {
          this.activeCordonPairs.push({ strands });
        }
      } else if (anchor.kind === 'button-row') {
        for (const vIdx of anchor.vertexIndices) {
          const unit = buildGarmentFeatureUnitMesh('button', anchor.finish, anchor.colorHex, anchor.sizeMm, {
            subStyle: anchor.subStyle,
            secondaryColorHex: anchor.secondaryColorHex,
            shankMm: anchor.shankMm,
            buttonHoles: anchor.buttonHoles
          });
          this.featureGroup.add(unit);
          this.activeFeatureUnits.push({ vertexIndex: vIdx, obj: unit });
        }
        if (anchor.partnerVertexIndices && anchor.partnerVertexIndices.length > 0) {
          for (const pvIdx of anchor.partnerVertexIndices) {
            const holeUnit = buildGarmentFeatureUnitMesh('buttonhole', anchor.finish, anchor.colorHex, anchor.sizeMm, {
              secondaryColorHex: anchor.secondaryColorHex
            });
            this.featureGroup.add(holeUnit);
            this.activeFeatureUnits.push({ vertexIndex: pvIdx, obj: holeUnit });
          }
        }
      } else if (anchor.kind === 'snap-rivet') {
        for (const vIdx of anchor.vertexIndices) {
          const unit = buildGarmentFeatureUnitMesh('snap', anchor.finish, anchor.colorHex, anchor.sizeMm);
          this.featureGroup.add(unit);
          this.activeFeatureUnits.push({ vertexIndex: vIdx, obj: unit });
        }
      } else if (anchor.kind === 'belt-loop') {
        for (const vIdx of anchor.vertexIndices) {
          const unit = buildGarmentFeatureUnitMesh('belt-loop', anchor.finish, anchor.colorHex, anchor.sizeMm);
          this.featureGroup.add(unit);
          this.activeFeatureUnits.push({ vertexIndex: vIdx, obj: unit });
        }
      } else if (anchor.kind === 'fold-line') {
        const verts = anchor.vertexIndices;
        if (verts.length < 2) continue;
        const posArr = new Float32Array(verts.length * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
        const mat = new THREE.LineDashedMaterial({
          color: anchor.colorHex || '#F59E0B',
          dashSize: 0.014,
          gapSize: 0.008,
          transparent: true,
          opacity: 0.95
        });
        const line = new THREE.Line(geo, mat);
        line.renderOrder = 4;
        this.featureGroup.add(line);
        this.activeFeatureLines.push({ vertexIndices: verts, line, posArr, isDashed: true });
      } else if (anchor.kind === 'stitch-line' || anchor.kind === 'edge-finish-line') {
        const verts = anchor.vertexIndices;
        if (verts.length < 2) continue;
        const rawStyle = (anchor.finish || anchor.subStyle || 'single') as CoutureStitchStyleId;
        const stSpec = COUTURE_STITCH_STYLE_CATALOG[rawStyle] ?? COUTURE_STITCH_STYLE_CATALOG.single;
        const motifSegs = getStitchMotifLocalSegments(stSpec.id);
        const pitchMm = Math.max(2.0, Math.min(10.0, anchor.stitchLengthMm ?? anchor.sizeMm ?? stSpec.defaultPitchMm));
        const repeatsPerSpan = Math.max(1, Math.min(8, Math.round(14 / pitchMm)));
        const totalSegs = (verts.length - 1) * repeatsPerSpan * motifSegs.length;
        const posArr = new Float32Array(totalSegs * 2 * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
        const mat = new THREE.LineBasicMaterial({
          color: anchor.colorHex || stSpec.defaultColorHex,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2
        });
        const segObj = new THREE.LineSegments(geo, mat);
        segObj.renderOrder = 5;
        this.featureGroup.add(segObj);
        this.activeFeatureLines.push({
          vertexIndices: verts,
          line: segObj,
          posArr,
          isDashed: false,
          motifSegments: motifSegs,
          motifWidthM: Math.max(0.0014, ((anchor.widthMm ?? stSpec.defaultWidthMm) / 1000) * 0.72),
          repeatsPerSpan
        });

        // For Hong Kong bound / bias-binding / serged-folded-facing edge finishes, add a contrasting edge binding track!
        if (
          anchor.kind === 'edge-finish-line' &&
          (anchor.subStyle === 'hong-kong-bound' ||
            anchor.subStyle === 'bias-binding' ||
            anchor.subStyle === 'serged-folded-facing')
        ) {
          const bindSegs = getStitchMotifLocalSegments('piping');
          const bindRepeats = 2;
          const bindPosArr = new Float32Array((verts.length - 1) * bindRepeats * bindSegs.length * 2 * 3);
          const bindGeo = new THREE.BufferGeometry();
          bindGeo.setAttribute('position', new THREE.BufferAttribute(bindPosArr, 3));
          const bindMat = new THREE.LineBasicMaterial({
            color: anchor.secondaryColorHex || '#0F766E',
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
          });
          const bindObj = new THREE.LineSegments(bindGeo, bindMat);
          bindObj.renderOrder = 4;
          this.featureGroup.add(bindObj);
          this.activeFeatureLines.push({
            vertexIndices: verts,
            line: bindObj,
            posArr: bindPosArr,
            isDashed: false,
            motifSegments: bindSegs,
            motifWidthM: Math.max(0.008, ((anchor.widthMm ?? 12) / 1000)),
            repeatsPerSpan: bindRepeats
          });
        }
      }
    }
  }

  private updateGarmentFeatureHardwarePositions(positions: Float32Array, normals: Float32Array): void {
    if (!this.featureGroup) return;
    const nVerts = positions.length / 3;
    if (nVerts <= 0) return;

    const nowMs = performance.now();
    const dtSec =
      this.lastHardwarePhysicsMs > 0
        ? Math.min(0.033, Math.max(0.004, (nowMs - this.lastHardwarePhysicsMs) / 1000))
        : 1 / 60;
    this.lastHardwarePhysicsMs = nowMs;
    this.hardwareWindTimeSec += dtSec;
    const windVec = computeHardwareWindVector(this.windConfig, this.hardwareWindTimeSec);

    const basisMat = new THREE.Matrix4();
    const tangentVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();

    for (let i = 0; i < this.activeFeatureUnits.length; i++) {
      const unit = this.activeFeatureUnits[i];
      const vIdx = Math.min(nVerts - 1, Math.max(0, unit.vertexIndex)) * 3;
      let ax = positions[vIdx];
      let ay = positions[vIdx + 1];
      let az = positions[vIdx + 2];
      this.tmpVecC.set(normals[vIdx], normals[vIdx + 1], normals[vIdx + 2]);

      if (unit.partnerVertexIndex !== undefined) {
        const pIdx = Math.min(nVerts - 1, Math.max(0, unit.partnerVertexIndex)) * 3;
        ax = (ax + positions[pIdx]) * 0.5;
        ay = (ay + positions[pIdx + 1]) * 0.5;
        az = (az + positions[pIdx + 2]) * 0.5;
        this.tmpVecC.x += normals[pIdx];
        this.tmpVecC.y += normals[pIdx + 1];
        this.tmpVecC.z += normals[pIdx + 2];
      }

      if (this.tmpVecC.lengthSq() < 1e-6) {
        this.tmpVecC.set(0, 0, 1);
      } else {
        this.tmpVecC.normalize();
      }
      let normalLiftM = 0.0024;
      if (this.panels.length > 1) {
        let maxLayer = 0;
        let unitLayer = 0;
        for (let pi = 0; pi < this.panels.length; pi++) {
          const pan = this.panels[pi];
          const li = Math.max(0, pan.layerIndex ?? 0);
          if (li > maxLayer) maxLayer = li;
          if (unit.vertexIndex >= pan.vertexStart && unit.vertexIndex < pan.vertexStart + pan.vertexCount) {
            unitLayer = li;
          }
        }
        if (unitLayer < maxLayer) {
          normalLiftM = 0.001;
        }
      }
      unit.obj.position.set(
        ax + this.tmpVecC.x * normalLiftM,
        ay + this.tmpVecC.y * normalLiftM,
        az + this.tmpVecC.z * normalLiftM
      );

      if (
        unit.tangentPrevIdx !== undefined &&
        unit.tangentNextIdx !== undefined &&
        unit.tangentPrevIdx !== unit.tangentNextIdx
      ) {
        const prevI = Math.min(nVerts - 1, Math.max(0, unit.tangentPrevIdx)) * 3;
        const nextI = Math.min(nVerts - 1, Math.max(0, unit.tangentNextIdx)) * 3;
        // Seam runs top -> bottom, so local +Y points upward along seam (prev - next)
        tangentVec.set(
          positions[prevI] - positions[nextI],
          positions[prevI + 1] - positions[nextI + 1],
          positions[prevI + 2] - positions[nextI + 2]
        );
        // Project tangent perpendicular to outward normal
        tangentVec.addScaledVector(this.tmpVecC, -tangentVec.dot(this.tmpVecC));
        if (tangentVec.lengthSq() > 1e-7) {
          tangentVec.normalize();
          rightVec.crossVectors(tangentVec, this.tmpVecC).normalize();
          basisMat.makeBasis(rightVec, tangentVec, this.tmpVecC);
          unit.obj.quaternion.setFromRotationMatrix(basisMat);
        } else {
          this.tmpQuat.setFromUnitVectors(this.tmpZAxis, this.tmpVecC);
          unit.obj.quaternion.copy(this.tmpQuat);
        }
      } else {
        this.tmpQuat.setFromUnitVectors(this.tmpZAxis, this.tmpVecC);
        unit.obj.quaternion.copy(this.tmpQuat);
      }

      // Step physical pendulum swing on zipper pull-tab pivot!
      if (unit.pullPivot && unit.pullSim) {
        const swing = unit.pullSim.step({
          anchorX: ax,
          anchorY: ay,
          anchorZ: az,
          normalX: this.tmpVecC.x,
          normalY: this.tmpVecC.y,
          normalZ: this.tmpVecC.z,
          windX: windVec.x,
          windY: windVec.y,
          windZ: windVec.z,
          dtSec
        });
        unit.pullPivot.rotation.set(-swing.pitchRad, 0, swing.rollRad);
      }
    }

    // Step live multi-node Verlet rope physics for every Cordon / Drawstring pair (eyelet + braided cord + weighted metal aglet!)
    for (let p = 0; p < this.activeCordonPairs.length; p++) {
      const pair = this.activeCordonPairs[p];
      // Compute a shared symmetric horizontal facing normal across paired eyelets so twin
      // drawstrings drape smoothly in parallel under gravity rather than skewing diagonally!
      let sumNx = 0;
      let sumNz = 0;
      for (let s = 0; s < pair.strands.length; s++) {
        const vIdxS = Math.min(nVerts - 1, Math.max(0, pair.strands[s].vertexIndex)) * 3;
        sumNx += normals[vIdxS] || 0;
        sumNz += normals[vIdxS + 2] || 0;
      }
      const pairHLen = Math.hypot(sumNx, sumNz);
      const pairNx = pairHLen > 1e-4 ? sumNx / pairHLen : 0;
      const pairNz = pairHLen > 1e-4 ? sumNz / pairHLen : 1;

      for (let s = 0; s < pair.strands.length; s++) {
        const st = pair.strands[s];
        const vIdx = Math.min(nVerts - 1, Math.max(0, st.vertexIndex)) * 3;
        this.tmpVecC.set(normals[vIdx], normals[vIdx + 1], normals[vIdx + 2]);
        if (this.tmpVecC.lengthSq() < 1e-6) {
          this.tmpVecC.set(pairNx, 0, pairNz);
        } else {
          this.tmpVecC.normalize();
        }
        const ax = positions[vIdx];
        const ay = positions[vIdx + 1];
        const az = positions[vIdx + 2];

        st.eyeletObj.position.set(
          ax + this.tmpVecC.x * 0.0028,
          ay + this.tmpVecC.y * 0.0028,
          az + this.tmpVecC.z * 0.0028
        );
        this.tmpQuat.setFromUnitVectors(this.tmpZAxis, this.tmpVecC);
        st.eyeletObj.quaternion.copy(this.tmpQuat);

        st.sim.step({
          anchorX: ax,
          anchorY: ay,
          anchorZ: az,
          normalX: pairNx,
          normalY: 0,
          normalZ: pairNz,
          windX: windVec.x,
          windY: windVec.y,
          windZ: windVec.z,
          dtSec
        });
        st.sim.projectOutsideClothSurface(positions, normals, pairNx, pairNz, 0.012);
      }

      if (pair.strands.length >= 2) {
        resolveTwinCordonSeparation(pair.strands[0].sim, pair.strands[1].sim, 0.009);
      }

      for (let s = 0; s < pair.strands.length; s++) {
        const st = pair.strands[s];
        const pts = st.sim.positions;
        const nNodes = st.sim.nodeCount;
        for (let k = 0; k < st.segMeshes.length && k < nNodes - 1; k++) {
          const i0 = k * 3;
          const i1 = (k + 1) * 3;
          const p0x = pts[i0];
          const p0y = pts[i0 + 1];
          const p0z = pts[i0 + 2];
          const p1x = pts[i1];
          const p1y = pts[i1 + 1];
          const p1z = pts[i1 + 2];
          this.tmpVecD.set(p1x - p0x, p1y - p0y, p1z - p0z);
          const segLen = this.tmpVecD.length();
          const mesh = st.segMeshes[k];
          mesh.position.set((p0x + p1x) * 0.5, (p0y + p1y) * 0.5, (p0z + p1z) * 0.5);
          const flatX = st.flatAspect > 1.05 ? st.flatAspect : 1;
          const flatZ = st.flatAspect > 1.05 ? 0.42 : 1;
          mesh.scale.set(flatX, Math.max(0.002, segLen * 1.06), flatZ);
          if (segLen > 1e-5) {
            this.tmpVecD.divideScalar(segLen);
            this.tmpQuat.setFromUnitVectors(this.tmpYAxis, this.tmpVecD);
            mesh.quaternion.copy(this.tmpQuat);
          }
        }
        const tipIdx = (nNodes - 1) * 3;
        st.agletObj.position.set(pts[tipIdx], pts[tipIdx + 1], pts[tipIdx + 2]);
        const tipDir = st.sim.getTipDirection();
        this.tmpVecE.set(tipDir.x, tipDir.y, tipDir.z).normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpNegYAxis, this.tmpVecE);
        st.agletObj.quaternion.copy(this.tmpQuat);
      }
    }

    for (let i = 0; i < this.activeFeatureLines.length; i++) {
      const entry = this.activeFeatureLines[i];
      const verts = entry.vertexIndices;
      const arr = entry.posArr;
      if (entry.motifSegments && entry.motifSegments.length > 0 && verts.length >= 2) {
        // Transform 3D procedural stitch motif segments into each deforming cloth span's (tangent, bitangent, normal) frame!
        const motif = entry.motifSegments;
        const repeats = entry.repeatsPerSpan ?? 4;
        const widthM = entry.motifWidthM ?? 0.008;
        let outPtr = 0;
        for (let k = 0; k + 1 < verts.length; k++) {
          const iA = Math.min(nVerts - 1, Math.max(0, verts[k])) * 3;
          const iB = Math.min(nVerts - 1, Math.max(0, verts[k + 1])) * 3;
          const ax = positions[iA];
          const ay = positions[iA + 1];
          const az = positions[iA + 2];
          const bx = positions[iB];
          const by = positions[iB + 1];
          const bz = positions[iB + 2];
          const tx = bx - ax;
          const ty = by - ay;
          const tz = bz - az;
          const tLen = Math.hypot(tx, ty, tz) || 1e-5;
          const ux = tx / tLen;
          const uy = ty / tLen;
          const uz = tz / tLen;

          let nx = (normals[iA] ?? 0) + (normals[iB] ?? 0);
          let ny = (normals[iA + 1] ?? 0) + (normals[iB + 1] ?? 0);
          let nz = (normals[iA + 2] ?? 1) + (normals[iB + 2] ?? 1);
          const nLen = Math.hypot(nx, ny, nz) || 1;
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;

          // Bitangent = normal x tangent (lies across the cloth surface perpendicular to the stitch track)
          let btx = ny * uz - nz * uy;
          let bty = nz * ux - nx * uz;
          let btz = nx * uy - ny * ux;
          const btLen = Math.hypot(btx, bty, btz) || 1;
          btx /= btLen;
          bty /= btLen;
          btz /= btLen;

          for (let r = 0; r < repeats; r++) {
            const baseU = r / repeats;
            const spanU = 1 / repeats;
            for (let m = 0; m < motif.length; m++) {
              if (outPtr + 6 > arr.length) break;
              const seg = motif[m];
              const f0 = baseU + seg.u0 * spanU;
              const f1 = baseU + seg.u1 * spanU;
              const o0 = seg.v0 * widthM;
              const o1 = seg.v1 * widthM;
              const l0 = Math.max(0.0022, seg.lift0Mm / 1000);
              const l1 = Math.max(0.0022, seg.lift1Mm / 1000);

              arr[outPtr++] = ax + tx * f0 + btx * o0 + nx * l0;
              arr[outPtr++] = ay + ty * f0 + bty * o0 + ny * l0;
              arr[outPtr++] = az + tz * f0 + btz * o0 + nz * l0;

              arr[outPtr++] = ax + tx * f1 + btx * o1 + nx * l1;
              arr[outPtr++] = ay + ty * f1 + bty * o1 + ny * l1;
              arr[outPtr++] = az + tz * f1 + btz * o1 + nz * l1;
            }
          }
        }
      } else {
        for (let k = 0; k < verts.length; k++) {
          const vIdx = Math.min(nVerts - 1, Math.max(0, verts[k])) * 3;
          const nx = normals[vIdx] ?? 0;
          const ny = normals[vIdx + 1] ?? 0;
          const nz = normals[vIdx + 2] ?? 1;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          arr[k * 3] = positions[vIdx] + (nx / nLen) * 0.0035;
          arr[k * 3 + 1] = positions[vIdx + 1] + (ny / nLen) * 0.0035;
          arr[k * 3 + 2] = positions[vIdx + 2] + (nz / nLen) * 0.0035;
        }
      }
      const posAttr = entry.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
      entry.line.geometry.computeBoundingSphere();
      if (entry.isDashed && 'computeLineDistances' in entry.line) {
        entry.line.computeLineDistances();
      }
    }
  }

  private updateTapeMeasureGeometry(positions: Float32Array): void {
    if (!this.tapeGroup) return;
    if (this.activeTapeMeasures.length === 0 && this.tapeGroup.children.length === 0) return;
    while (this.tapeGroup.children.length > 0) {
      const child = this.tapeGroup.children[0];
      this.tapeGroup.remove(child);
      if ((child as THREE.Line).geometry) (child as THREE.Line).geometry.dispose();
    }
    if (this.activeTapeMeasures.length === 0) return;

    const nVerts = positions.length / 3;
    const tapeMat = new THREE.LineBasicMaterial({ color: '#FACC15' });
    const beadGeo = new THREE.SphereGeometry(0.0085, 10, 10);
    const beadMat = new THREE.MeshBasicMaterial({ color: '#EAB308' });

    for (const m of this.activeTapeMeasures) {
      const a3 = Math.min(nVerts - 1, Math.max(0, m.vertexA)) * 3;
      const b3 = Math.min(nVerts - 1, Math.max(0, m.vertexB)) * 3;
      const ax = positions[a3];
      const ay = positions[a3 + 1];
      const az = positions[a3 + 2];
      const bx = positions[b3];
      const by = positions[b3 + 1];
      const bz = positions[b3 + 2];

      const rA = Math.hypot(ax, az) + 0.005;
      const rB = Math.hypot(bx, bz) + 0.005;
      const thA = Math.atan2(ax, az);
      let dTh = Math.atan2(bx, bz) - thA;
      while (dTh > Math.PI) dTh -= Math.PI * 2;
      while (dTh < -Math.PI) dTh += Math.PI * 2;

      const pts: THREE.Vector3[] = [];
      const steps = 18;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const th = thA + dTh * t;
        const r = rA + (rB - rA) * t + Math.sin(t * Math.PI) * 0.004;
        const y = ay + (by - ay) * t;
        pts.push(new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), tapeMat);
      this.tapeGroup.add(line);

      const beadA = new THREE.Mesh(beadGeo, beadMat);
      beadA.position.copy(pts[0]);
      this.tapeGroup.add(beadA);

      const beadB = new THREE.Mesh(beadGeo, beadMat);
      beadB.position.copy(pts[pts.length - 1]);
      this.tapeGroup.add(beadB);
    }
  }

  private applyGarmentVisualizationAndColors(): void {
    if (!this.garmentMesh || !this.garmentGeo || !this.lastFrame) return;
    const hasCloth = this.lastFrame.positions.length > 0;

    if (!hasCloth) {
      this.garmentMesh.visible = false;
      if (this.garmentInnerShellMesh) this.garmentInnerShellMesh.visible = false;
      if (this.garmentEdgeRimMesh) this.garmentEdgeRimMesh.visible = false;
      if (this.garmentBackfaceMesh) this.garmentBackfaceMesh.visible = false;
      return;
    }

    const showSolidShell =
      this.visibility.showGarment &&
      (this.visualizationMode === 'pbr-fabric' ||
        this.visualizationMode === 'thick-surface' ||
        this.visualizationMode === 'monochrome');

    if (this.garmentInnerShellMesh) {
      this.garmentInnerShellMesh.visible = showSolidShell;
      this.garmentInnerShellMesh.material =
        this.visualizationMode === 'monochrome'
          ? this.garmentMonochromeMaterial!
          : this.garmentInnerShellMaterial!;
    }
    if (this.garmentEdgeRimMesh) {
      this.garmentEdgeRimMesh.visible =
        this.visibility.showGarment &&
        (this.visualizationMode === 'pbr-fabric' || this.visualizationMode === 'thick-surface') &&
        (this.appearance.thicknessMm >= 0.45 || this.visualizationMode === 'thick-surface');
    }
    if (this.garmentBackfaceMesh) {
      this.garmentBackfaceMesh.visible = false;
    }

    if (this.visualizationMode === 'wireframe') {
      this.garmentGeo.clearGroups();
      this.garmentSubdivGeo?.clearGroups();
      this.garmentInnerShellGeo?.clearGroups();
      this.garmentGroupsSig = '';
      this.garmentMesh.geometry = this.garmentGeo;
      this.garmentMesh.material = this.garmentWireMaterial!;
      return;
    }

    if (this.isSubdivRenderActive()) {
      if (this.subdivNeedsEval && this.lastFrame) {
        this.evaluateAndUploadSubdivSurface(this.lastFrame.positions, this.lastFrame.normals);
      }
      if (this.garmentMesh.geometry !== this.garmentSubdivGeo) {
        this.garmentMesh.geometry = this.garmentSubdivGeo!;
      }
    } else if (this.garmentMesh.geometry !== this.garmentGeo) {
      this.garmentMesh.geometry = this.garmentGeo;
    }

    if (this.visualizationMode === 'monochrome') {
      this.garmentGeo.clearGroups();
      this.garmentSubdivGeo?.clearGroups();
      this.garmentInnerShellGeo?.clearGroups();
      this.garmentGroupsSig = '';
      this.garmentMesh.material = this.garmentMonochromeMaterial!;
      return;
    }

    if (this.visualizationMode === 'translucent') {
      this.garmentGeo.clearGroups();
      this.garmentSubdivGeo?.clearGroups();
      this.garmentInnerShellGeo?.clearGroups();
      this.garmentGroupsSig = '';
      this.garmentMesh.material = this.garmentTranslucentMaterial!;
      return;
    }

    if (this.visualizationMode === 'pbr-fabric' || this.visualizationMode === 'thick-surface') {
      const thickMode = this.visualizationMode === 'thick-surface';
      const mat = thickMode ? this.garmentThickMaterial! : this.garmentMaterial!;
      const panels = this.panels;
      const styleKeys = Object.keys(this.garmentLayerStyles);
      const usePerGarmentMaterials =
        styleKeys.length > 0 &&
        Boolean(this.garmentGeo.index) &&
        panels.some(p => Boolean(p.garmentInstanceId && this.garmentLayerStyles[p.garmentInstanceId]));

      // Update per-vertex wetness darkening; skip VBO rewrite/upload when cloth is already dry white
      const vCount = this.lastFrame.positions.length / 3;
      let colorAttr = this.garmentGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
      let recreated = false;
      if (!colorAttr || colorAttr.count !== vCount) {
        colorAttr = new THREE.BufferAttribute(new Float32Array(vCount * 3), 3);
        this.garmentGeo.setAttribute('color', colorAttr);
        recreated = true;
        this.vertexColorsDryWhite = false;
      }
      const wetMap = this.lastFrame.wetnessMap;
      let hasWet = false;
      let wetSum = 0;
      if (wetMap) {
        const lim = Math.min(vCount, wetMap.length);
        for (let i = 0; i < lim; i++) {
          const wv = wetMap[i];
          if (wv > 0.001) {
            hasWet = true;
            wetSum += wv;
          }
        }
      }
      const meanWet = hasWet && vCount > 0 ? wetSum / vCount : 0;
      this.applyWetGlossModulation(meanWet);

      if (usePerGarmentMaterials) {
        if (hasWet || recreated || !this.vertexColorsDryWhite) {
          const arr = colorAttr.array as Float32Array;
          arr.fill(1);
          if (hasWet && wetMap) {
            for (let i = 0; i < vCount; i++) {
              const w = wetMap[i] ?? 0;
              if (w > 0.001) {
                const shade = 1 - w * 0.5;
                const blueTint = 1 - w * 0.41;
                arr[i * 3] *= shade;
                arr[i * 3 + 1] *= shade;
                arr[i * 3 + 2] *= blueTint;
              }
            }
            this.vertexColorsDryWhite = false;
          } else {
            this.vertexColorsDryWhite = true;
          }
          colorAttr.needsUpdate = true;
        }
        this.syncSubdivVertexColors();
        this.rebuildCachedVertexLayers(vCount, panels, this.lastFrame.positions);
        this.applyPerGarmentMultiMaterials(panels, thickMode);
        return;
      }

      this.garmentGeo.clearGroups();
      this.garmentSubdivGeo?.clearGroups();
      this.garmentInnerShellGeo?.clearGroups();
      this.garmentGroupsSig = '';
      this.garmentMesh.material = mat;

      this.rebuildCachedVertexLayers(vCount, panels, this.lastFrame.positions);

      let hasMultiGarmentColors = false;
      let maxLayerIdx = 0;
      if (panels.length > 1) {
        let firstGarmentKey: string | null = null;
        for (let p = 0; p < panels.length; p++) {
          const li = panels[p].layerIndex ?? 0;
          if (li > maxLayerIdx) maxLayerIdx = li;
          const gKey = panels[p].garmentInstanceId ?? `L${li}`;
          if (firstGarmentKey === null) {
            firstGarmentKey = gKey;
          } else if (gKey !== firstGarmentKey) {
            hasMultiGarmentColors = true;
          }
        }
      }

      if (hasWet || hasMultiGarmentColors || recreated || !this.vertexColorsDryWhite) {
        const arr = colorAttr.array as Float32Array;
        if (!hasWet && !hasMultiGarmentColors) {
          arr.fill(1);
          this.vertexColorsDryWhite = true;
        } else {
          arr.fill(1);
          if (hasMultiGarmentColors) {
            const pCol = this.tmpColor;
            for (let p = 0; p < panels.length; p++) {
              const panel = panels[p];
              const li = panel.layerIndex ?? 0;
              if (li >= maxLayerIdx) {
                pCol.set(this.appearance.colorwayHex || '#FFFFFF');
              } else {
                pCol.set(panel.colorHex || '#FFFFFF');
              }
              const start = Math.max(0, panel.vertexStart);
              const end = Math.min(vCount, panel.vertexStart + panel.vertexCount);
              for (let i = start; i < end; i++) {
                arr[i * 3] = pCol.r;
                arr[i * 3 + 1] = pCol.g;
                arr[i * 3 + 2] = pCol.b;
              }
            }
          }
          if (hasWet && wetMap) {
            for (let i = 0; i < vCount; i++) {
              const w = wetMap[i] ?? 0;
              if (w > 0.001) {
                const shade = 1 - w * 0.5;
                const blueTint = 1 - w * 0.41;
                arr[i * 3] *= shade;
                arr[i * 3 + 1] *= shade;
                arr[i * 3 + 2] *= blueTint;
              }
            }
          }
          this.vertexColorsDryWhite = false;
        }
        colorAttr.needsUpdate = true;
      }

      const tintMat = (target: THREE.MeshPhysicalMaterial | null) => {
        if (!target) return;
        const isInner = target === this.garmentInnerShellMaterial;
        if (this.appearance.frozenActive) {
          target.color.set('#A5C8E4');
          target.emissive.set('#1E3A5F');
          target.emissiveIntensity = 0.22;
        } else if (this.appearance.strengthenActive) {
          target.color.set('#F5AE52');
          target.emissive.set('#B45309');
          target.emissiveIntensity = 0.25;
        } else if (hasMultiGarmentColors) {
          target.color.set(isInner ? '#F0ECE6' : '#FFFFFF');
          target.emissive.set(isInner ? '#141312' : '#000000');
          target.emissiveIntensity = isInner ? 0.08 : 0;
        } else if (this.appearance.colorwayHex) {
          target.color.set(this.appearance.colorwayHex);
          target.emissive.set(isInner ? '#141312' : '#000000');
          target.emissiveIntensity = isInner ? 0.08 : 0;
        } else {
          target.color.set(isInner ? '#F0ECE6' : this.selectedPieceId ? '#F8F4EC' : '#FFFFFF');
          target.emissive.set(isInner ? '#141312' : '#000000');
          target.emissiveIntensity = isInner ? 0.08 : 0;
        }
      };

      tintMat(mat);
      tintMat(this.garmentInnerShellMaterial);
      if (this.garmentEdgeRimMaterial) {
        this.garmentEdgeRimMaterial.color.set(
          !hasMultiGarmentColors && this.appearance.colorwayHex
            ? this.appearance.colorwayHex
            : '#EBE6DE'
        );
      }
      this.syncSubdivVertexColors();
      return;
    }

    this.garmentGeo.clearGroups();
    this.garmentSubdivGeo?.clearGroups();
    this.garmentInnerShellGeo?.clearGroups();
    this.garmentGroupsSig = '';

    // CLO3D 8-Color Diagnostic Fit Maps (stress / strain / pressure / ease)
    const vCount = this.lastFrame.positions.length / 3;
    let colorAttr = this.garmentGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colorAttr || colorAttr.count !== vCount) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(vCount * 3), 3);
      this.garmentGeo.setAttribute('color', colorAttr);
    }
    const arr = colorAttr.array as Float32Array;
    const tmp = this.tmpColor;

    const stressSrc = this.lastFrame.stressMap.length === vCount ? this.lastFrame.stressMap : this.cachedStressMap;
    const strainSrc = this.lastFrame.strainMap.length === vCount ? this.lastFrame.strainMap : this.cachedStrainMap;
    const pressSrc = this.lastFrame.pressureMap.length === vCount ? this.lastFrame.pressureMap : this.cachedPressureMap;
    const easeSrc = this.lastFrame.easeMap.length === vCount ? this.lastFrame.easeMap : this.cachedEaseMap;

    for (let i = 0; i < vCount; i++) {
      if (this.visualizationMode === 'stress') {
        heatmapColorForNormalized((stressSrc ? stressSrc[i] : 0) / 65.0, 'stress', tmp);
      } else if (this.visualizationMode === 'strain') {
        heatmapColorForNormalized((strainSrc ? strainSrc[i] : 0) / 6.0, 'strain', tmp);
      } else if (this.visualizationMode === 'pressure') {
        heatmapColorForNormalized((pressSrc ? pressSrc[i] : 0) / 2.2, 'pressure', tmp);
      } else {
        heatmapColorForNormalized(((easeSrc ? easeSrc[i] : 0) + 1.0) / 14.0, 'ease', tmp);
      }
      arr[i * 3] = tmp.r;
      arr[i * 3 + 1] = tmp.g;
      arr[i * 3 + 2] = tmp.b;
    }
    colorAttr.needsUpdate = true;
    this.vertexColorsDryWhite = false;
    this.syncSubdivVertexColors();
    this.garmentMesh.material = this.garmentHeatmapMaterial!;
  }

  private isSubdivRenderActive(): boolean {
    return (
      this.garmentSubdivGeo !== null &&
      this.loopSubdivStencil !== null &&
      this.loopSubdivBuffers !== null &&
      this.visualizationMode !== 'wireframe'
    );
  }

  private applyWetGlossModulation(meanWet: number): void {
    const clamped = Math.max(0, Math.min(1, meanWet));
    if (Math.abs(clamped - this.lastWetGlossLevel) < 0.015) return;
    this.lastWetGlossLevel = clamped;
    const baseMaps = this.activeFabricMaps;
    const applyToMat = (mat: THREE.MeshPhysicalMaterial | null, baseRough: number, baseCoat: number) => {
      if (!mat) return;
      mat.roughness = Math.max(0.32, baseRough * (1 - clamped * 0.32));
      mat.clearcoat = Math.min(0.42, baseCoat + clamped * 0.34);
      mat.clearcoatRoughness = Math.max(0.22, 0.42 - clamped * 0.18);
    };
    if (baseMaps) {
      applyToMat(this.garmentMaterial, baseMaps.roughness, baseMaps.clearcoat);
      applyToMat(this.garmentThickMaterial, baseMaps.roughness, Math.max(0.14, baseMaps.clearcoat));
    }
    for (const entry of this.garmentLayerMaterials.values()) {
      applyToMat(entry.outer, 0.72, 0.05);
    }
  }

  private isCreviceAoModeActive(): boolean {
    return (
      this.visualizationMode === 'pbr-fabric' ||
      this.visualizationMode === 'thick-surface' ||
      this.visualizationMode === 'monochrome'
    );
  }

  private disposeSubdivSurface(): void {
    if (this.garmentSubdivGeo) {
      if (this.garmentMesh && this.garmentMesh.geometry === this.garmentSubdivGeo && this.garmentGeo) {
        this.garmentMesh.geometry = this.garmentGeo;
      }
      this.garmentSubdivGeo.dispose();
      this.garmentSubdivGeo = null;
    }
    this.loopSubdivStencil = null;
    this.loopSubdivBuffers = null;
    this.wrinkleFieldStencil = null;
    this.subdivBaseColorsScratch = new Float32Array(0);
    this.subdivNeedsEval = false;
  }

  private rebuildSubdivSurfaceFromBaseGeo(): void {
    this.disposeSubdivSurface();
    if (!this.garmentGeo || !this.garmentGeo.index) return;
    const posAttr = this.garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count < 3) return;
    const idxArr = this.garmentGeo.index.array as Uint32Array;
    const baseTriCount = Math.floor(idxArr.length / 3);
    if (baseTriCount <= 0 || baseTriCount > LOOP_SUBDIV_MAX_BASE_TRIS) return;

    const uvAttr = this.garmentGeo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const stencil = buildLoopSubdivStencil(
      posAttr.count,
      idxArr,
      uvAttr ? (uvAttr.array as Float32Array) : null
    );
    if (stencil.subVertCount <= 0) return;

    const buffers = allocateLoopSubdivBuffers(stencil);
    const subGeo = new THREE.BufferGeometry();
    subGeo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
    subGeo.setAttribute('normal', new THREE.BufferAttribute(buffers.normals, 3));
    subGeo.setAttribute('uv', new THREE.BufferAttribute(stencil.subUvs, 2));
    subGeo.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
    subGeo.setAttribute('aFabricTension', new THREE.BufferAttribute(new Float32Array(stencil.subVertCount * 4), 4));
    subGeo.setIndex(new THREE.BufferAttribute(stencil.subIndices, 1));

    this.loopSubdivStencil = stencil;
    this.loopSubdivBuffers = buffers;
    this.garmentSubdivGeo = subGeo;
    this.wrinkleFieldStencil = buildWrinkleFieldStencil(
      posAttr.array as Float32Array,
      idxArr,
      uvAttr ? (uvAttr.array as Float32Array) : null,
      stencil
    );
    this.subdivBaseColorsScratch = new Float32Array(stencil.subVertCount * 3);
    this.subdivBaseColorsScratch.fill(1.0);
    this.subdivNeedsEval = true;
  }

  private evaluateAndUploadSubdivSurface(basePositions: Float32Array, baseNormals: Float32Array): void {
    if (!this.garmentSubdivGeo || !this.loopSubdivStencil || !this.loopSubdivBuffers) return;
    const baseVertCount = Math.floor(basePositions.length / 3);
    const cw =
      this.cachedConformalWeights && this.cachedConformalWeights.length === baseVertCount
        ? this.cachedConformalWeights
        : null;
    let conformalCount = 0;
    if (cw) {
      for (let i = 0; i < baseVertCount; i++) {
        if (cw[i] >= 0.5) conformalCount++;
      }
    }
    const allConformal = cw !== null && conformalCount === baseVertCount && baseVertCount > 0;
    const anyConformal = conformalCount > 0;

    // Second-skin elastomeric garments use gentle, flush PN-Phong curvature (zero outward ballooning)
    // while loose woven garments keep fuller PN-Phong drape curvature.
    evaluateLoopSubdivSurface(
      basePositions,
      baseNormals,
      this.loopSubdivStencil,
      this.loopSubdivBuffers,
      allConformal ? 0.65 : 0.88,
      allConformal ? 0.12 : 0.22
    );

    if (this.wrinkleFieldStencil) {
      if (allConformal) {
        // Tight stretch nylon / elastane stockings & lingerie are under biaxial tension on skin —
        // NEVER apply Pipkin-Steigmann woven-cloth compression wrinkle ribs (causes 4.5cm plastic ripples).
        if (this.subdivBaseColorsScratch.length === this.loopSubdivBuffers.colors.length) {
          this.loopSubdivBuffers.colors.set(this.subdivBaseColorsScratch);
          const subColorAttr = this.garmentSubdivGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
          if (subColorAttr) subColorAttr.needsUpdate = true;
        }
      } else {
        let savedConformalPos: Float32Array | null = null;
        let savedConformalNorm: Float32Array | null = null;
        if (anyConformal && cw) {
          savedConformalPos = new Float32Array(this.loopSubdivBuffers.positions);
          savedConformalNorm = new Float32Array(this.loopSubdivBuffers.normals);
        }
        const wavelengthM = Math.max(0.042, Math.min(0.068, 0.044 + this.appearance.thicknessMm * 0.012));
        evaluateWrinkleAndCreviceField(
          basePositions,
          this.wrinkleFieldStencil,
          this.loopSubdivStencil,
          this.loopSubdivBuffers,
          {
            wrinkleIntensity: 0.9,
            wavelengthM,
            creviceAoStrength: this.isCreviceAoModeActive() ? 0.9 : 0.0
          }
        );
        if (anyConformal && cw && savedConformalPos && savedConformalNorm) {
          // Restore smooth flush positions/normals on conformally skin-bound sub-vertices in mixed outfits
          const posBuf = this.loopSubdivBuffers.positions;
          const normBuf = this.loopSubdivBuffers.normals;
          const aoBuf = this.wrinkleFieldStencil.subCreviceAo;
          for (let v = 0; v < baseVertCount; v++) {
            if (cw[v] >= 0.5) {
              const i3 = v * 3;
              posBuf[i3] = savedConformalPos[i3];
              posBuf[i3 + 1] = savedConformalPos[i3 + 1];
              posBuf[i3 + 2] = savedConformalPos[i3 + 2];
              normBuf[i3] = savedConformalNorm[i3];
              normBuf[i3 + 1] = savedConformalNorm[i3 + 1];
              normBuf[i3 + 2] = savedConformalNorm[i3 + 2];
              if (v < aoBuf.length) aoBuf[v] = 0;
            }
          }
          const edgeCount = this.loopSubdivStencil.edgeCount;
          const edgeA = this.loopSubdivStencil.edgeA;
          const edgeB = this.loopSubdivStencil.edgeB;
          for (let e = 0; e < edgeCount; e++) {
            const a = edgeA[e];
            const b = edgeB[e];
            if ((a < baseVertCount && cw[a] >= 0.5) || (b < baseVertCount && cw[b] >= 0.5)) {
              const sv = baseVertCount + e;
              const i3 = sv * 3;
              posBuf[i3] = savedConformalPos[i3];
              posBuf[i3 + 1] = savedConformalPos[i3 + 1];
              posBuf[i3 + 2] = savedConformalPos[i3 + 2];
              normBuf[i3] = savedConformalNorm[i3];
              normBuf[i3 + 1] = savedConformalNorm[i3 + 1];
              normBuf[i3 + 2] = savedConformalNorm[i3 + 2];
              if (sv < aoBuf.length) aoBuf[sv] = 0;
            }
          }
        }
        if (this.isCreviceAoModeActive() && this.subdivBaseColorsScratch.length === this.loopSubdivBuffers.colors.length) {
          applyCreviceAoToSubdivColors(
            this.subdivBaseColorsScratch,
            this.wrinkleFieldStencil.subCreviceAo,
            this.loopSubdivBuffers.colors
          );
          const subColorAttr = this.garmentSubdivGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
          if (subColorAttr) subColorAttr.needsUpdate = true;
        }
      }
    }
    const subPosAttr = this.garmentSubdivGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    const subNormAttr = this.garmentSubdivGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (subPosAttr) subPosAttr.needsUpdate = true;
    if (subNormAttr) subNormAttr.needsUpdate = true;
    this.subdivNeedsEval = false;
  }

  private syncSubdivVertexColors(): void {
    if (!this.garmentGeo || !this.garmentSubdivGeo || !this.loopSubdivStencil || !this.loopSubdivBuffers) return;
    const baseColorAttr = this.garmentGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!baseColorAttr) return;
    if (this.subdivBaseColorsScratch.length !== this.loopSubdivBuffers.colors.length) {
      this.subdivBaseColorsScratch = new Float32Array(this.loopSubdivBuffers.colors.length);
    }
    interpolateLoopSubdivColors(
      baseColorAttr.array as Float32Array,
      this.loopSubdivStencil,
      this.subdivBaseColorsScratch
    );
    if (this.isCreviceAoModeActive() && this.wrinkleFieldStencil) {
      applyCreviceAoToSubdivColors(
        this.subdivBaseColorsScratch,
        this.wrinkleFieldStencil.subCreviceAo,
        this.loopSubdivBuffers.colors
      );
    } else {
      this.loopSubdivBuffers.colors.set(this.subdivBaseColorsScratch);
    }
    const subColorAttr = this.garmentSubdivGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (subColorAttr) subColorAttr.needsUpdate = true;
  }

  public setVisualizationMode(mode: SimulationVisualizationMode): void {
    this.visualizationMode = mode;
    this.garmentVisualsDirty = true;
    this.applyGarmentVisualizationAndColors();
    this.garmentVisualsDirty = false;
    if (this.lastFrame) {
      this.updateThickInnerShell(this.lastFrame, false, true);
    }
    this.requestRender();
  }

  private getOrBuildLayerMaterialEntry(
    instanceId: string,
    style: GarmentLayerRenderStyle,
    thickMode: boolean
  ): {
    outer: THREE.MeshPhysicalMaterial;
    inner: THREE.MeshPhysicalMaterial;
    sig: string;
    isSheer: boolean;
  } {
    const isFastMatte = this.renderSettings.renderQuality === 'fast-matte';
    const effColor = style.frozen
      ? '#A5C8E4'
      : this.appearance.strengthenActive
        ? '#F5AE52'
        : style.colorwayHex || '#FFFFFF';
    const effOpacityScale = Math.max(0.18, Math.min(1, style.opacityScale ?? 1));
    const sig = `${style.fabric.id}|${style.printFinish}|${effColor}|${style.frozen ? 1 : 0}|${this.appearance.strengthenActive ? 1 : 0}|${effOpacityScale.toFixed(2)}|${thickMode ? 1 : 0}|${isFastMatte ? 1 : 0}`;
    const existing = this.garmentLayerMaterials.get(instanceId);
    if (existing && existing.sig === sig) {
      return existing;
    }

    const outer =
      existing?.outer ??
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.8,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -2.4,
        polygonOffsetUnits: -4.0,
        side: THREE.FrontSide
      });
    if (!existing?.outer) {
      installFabricTensionAndLadderShader(
        outer,
        this.fabricTensionUniforms,
        'layer',
        this.riggedAvatar.getReactiveSkinUniforms()
      );
    }
    const inner =
      existing?.inner ??
      new THREE.MeshPhysicalMaterial({
        color: '#F0ECE6',
        vertexColors: true,
        roughness: 0.88,
        metalness: 0,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 6
      });

    const texKey = `${style.fabric.id}::${style.printFinish}`;
    let maps = this.fabricTextureCache.get(texKey);
    if (!maps) {
      const visStyle = FABRIC_VISUAL_STYLES[style.fabric.id] ?? FABRIC_VISUAL_STYLES['wool-crepe'];
      const maxAniso = this.renderer?.capabilities.getMaxAnisotropy() ?? 4;
      maps = createCoutureTextileMaps(visStyle, style.printFinish, maxAniso, style.fabric.id);
      this.fabricTextureCache.set(texKey, maps);
    }

    const effOpacity = Math.max(0.18, Math.min(1, maps.opacity * effOpacityScale));
    const isSheer = maps.transparent || effOpacity < 0.94;

    const applyTo = (m: THREE.MeshPhysicalMaterial, isInner: boolean) => {
      m.map = maps!.albedo;
      m.normalMap = maps!.normal;
      const nScale = isInner
        ? maps!.normalStrength * 0.72
        : thickMode
          ? maps!.normalStrength * 1.35
          : maps!.normalStrength;
      m.normalScale.set(nScale, nScale);
      m.roughnessMap = maps!.roughnessMap;
      m.bumpMap = isFastMatte || isInner ? null : maps!.bump;
      m.bumpScale =
        isFastMatte || isInner ? 0 : thickMode ? maps!.bumpScale * 1.65 : maps!.bumpScale;
      m.roughness = isInner ? Math.min(0.95, maps!.roughness + 0.1) : maps!.roughness;
      const useMetalMap = !isInner && !isFastMatte && Boolean(maps!.metalnessMap);
      m.metalnessMap = useMetalMap ? maps!.metalnessMap! : null;
      m.metalness = useMetalMap
        ? maps!.metalness
        : isInner
          ? maps!.metalness * 0.25
          : isFastMatte
            ? maps!.metalness * 0.4
            : maps!.metalness;
      m.sheen = isInner
        ? Math.min(0.55, maps!.sheen * 0.75)
        : isFastMatte
          ? Math.min(0.75, maps!.sheen)
          : maps!.sheen;
      m.sheenRoughness = maps!.sheenRoughness;
      m.sheenColor.set(maps!.sheenColorHex);
      m.iridescence = isFastMatte || isInner ? 0 : maps!.iridescence;
      m.clearcoat = isInner
        ? maps!.clearcoat * 0.35
        : isFastMatte
          ? maps!.clearcoat * 0.7
          : thickMode
            ? Math.max(0.14, maps!.clearcoat)
            : maps!.clearcoat;
      m.clearcoatRoughness = maps!.clearcoatRoughness;
      m.envMapIntensity = isInner
        ? Math.max(0.82, maps!.envMapIntensity * 0.78)
        : isFastMatte
          ? Math.max(0.75, maps!.envMapIntensity * 0.8)
          : maps!.envMapIntensity;
      m.transparent = isSheer;
      m.opacity = isInner ? Math.max(0.28, effOpacity * 0.62) : effOpacity;
      m.side = !isInner && isSheer ? THREE.DoubleSide : THREE.FrontSide;
      m.depthWrite = !isSheer;
      m.color.set(effColor);
      if (style.frozen) {
        m.emissive.set('#1E3A5F');
        m.emissiveIntensity = 0.24;
      } else if (this.appearance.strengthenActive) {
        m.emissive.set('#B45309');
        m.emissiveIntensity = 0.25;
      } else {
        m.emissive.set(isInner ? '#141312' : '#000000');
        m.emissiveIntensity = isInner ? 0.08 : 0;
      }
      m.needsUpdate = true;
    };

    applyTo(outer, false);
    applyTo(inner, true);

    const entry = { outer, inner, sig, isSheer };
    this.garmentLayerMaterials.set(instanceId, entry);
    return entry;
  }

  private applyPerGarmentMultiMaterials(
    panels: readonly GarmentPanelDescriptor[],
    thickMode: boolean
  ): void {
    if (!this.garmentGeo || !this.garmentMesh || !this.garmentGeo.index) return;
    const idxArr = this.garmentGeo.index.array;
    const triCount = Math.floor(idxArr.length / 3);
    if (triCount === 0) return;

    // Build ordered unique garment layer list and per-garment material entries
    const outerMats: THREE.MeshPhysicalMaterial[] = [];
    const innerMats: THREE.MeshPhysicalMaterial[] = [];
    const instanceToMatIdx = new Map<string, number>();
    const instanceHidden = new Set<string>();
    const instanceSheer = new Set<string>();
    const sigParts: string[] = [String(idxArr.length), thickMode ? 'T' : 'P'];

    for (let p = 0; p < panels.length; p++) {
      const gId = panels[p].materialKey ?? panels[p].garmentInstanceId ?? '__default';
      if (instanceToMatIdx.has(gId)) continue;
      const st = this.garmentLayerStyles[gId] ?? (panels[p].garmentInstanceId ? this.garmentLayerStyles[panels[p].garmentInstanceId!] : undefined);
      if (st) {
        const entry = this.getOrBuildLayerMaterialEntry(gId, st, thickMode);
        instanceToMatIdx.set(gId, outerMats.length);
        outerMats.push(entry.outer);
        innerMats.push(entry.inner);
        if (!st.visible) instanceHidden.add(gId);
        if (entry.isSheer) instanceSheer.add(gId);
        sigParts.push(`${gId}:${st.visible ? 1 : 0}:${entry.isSheer ? 1 : 0}`);
      } else {
        instanceToMatIdx.set(gId, outerMats.length);
        outerMats.push(thickMode ? this.garmentThickMaterial! : this.garmentMaterial!);
        innerMats.push(this.garmentInnerShellMaterial!);
        sigParts.push(`${gId}:1:0`);
      }
    }

    this.garmentMesh.material = outerMats;
    if (this.garmentInnerShellMesh) {
      this.garmentInnerShellMesh.material = innerMats;
    }

    const useSubdivGroups = this.isSubdivRenderActive();
    const innerIndexMult = useSubdivGroups ? 12 : 3;
    const nextGroupSig = `${useSubdivGroups ? 'S4' : 'S1'}|${sigParts.join(';')}|${panels.map(p => `${p.vertexStart}:${p.vertexCount}:${p.materialKey ?? p.garmentInstanceId ?? ''}`).join(',')}`;
    if (nextGroupSig === this.garmentGroupsSig && this.garmentGeo.groups.length > 0) {
      if (this.garmentInnerShellMesh) {
        this.garmentInnerShellMesh.visible =
          this.visibility.showGarment && (this.garmentInnerShellGeo?.groups.length ?? 0) > 0;
      }
      return;
    }
    this.garmentGroupsSig = nextGroupSig;

    // Map each vertex to its panel's materialKey / garmentInstanceId
    const nVerts = this.lastFrame ? this.lastFrame.positions.length / 3 : 0;
    const vertMatIdx = new Int16Array(nVerts);
    const vertSkipInner = new Uint8Array(nVerts);
    vertMatIdx.fill(-1);
    for (let p = 0; p < panels.length; p++) {
      const panel = panels[p];
      const gId = panel.materialKey ?? panel.garmentInstanceId ?? '__default';
      const isHidden = instanceHidden.has(gId) || this.visibility.hiddenPieceIds.has(panel.pieceId);
      const mIdx = isHidden ? -1 : (instanceToMatIdx.get(gId) ?? 0);
      const start = Math.max(0, panel.vertexStart);
      const end = Math.min(nVerts, panel.vertexStart + panel.vertexCount);
      const isConformalPanel =
        Boolean(this.cachedConformalWeights && start < this.cachedConformalWeights.length && this.cachedConformalWeights[start] >= 0.5);
      const skipInner = isHidden || instanceSheer.has(gId) || isConformalPanel ? 1 : 0;
      vertMatIdx.fill(mIdx, start, end);
      vertSkipInner.fill(skipInner, start, end);
    }

    this.garmentGeo.clearGroups();
    this.garmentSubdivGeo?.clearGroups();
    this.garmentInnerShellGeo?.clearGroups();

    // Emit contiguous draw groups for outer mesh (exact 4x index multiplier on subdivided surface!)
    let runStart = 0;
    let runMat = -2;
    for (let t = 0; t < triCount; t++) {
      const v0 = idxArr[t * 3];
      const mIdx = v0 < nVerts ? vertMatIdx[v0] : -1;
      if (mIdx !== runMat) {
        if (runMat >= 0 && t > runStart) {
          this.garmentGeo.addGroup(runStart * 3, (t - runStart) * 3, runMat);
          this.garmentSubdivGeo?.addGroup(runStart * 12, (t - runStart) * 12, runMat);
        }
        runStart = t;
        runMat = mIdx;
      }
    }
    if (runMat >= 0 && triCount > runStart) {
      this.garmentGeo.addGroup(runStart * 3, (triCount - runStart) * 3, runMat);
      this.garmentSubdivGeo?.addGroup(runStart * 12, (triCount - runStart) * 12, runMat);
    }

    // Emit contiguous draw groups for opaque inner shell (skipping hidden & sheer layers)
    let innerGroups = 0;
    if (this.garmentInnerShellGeo) {
      let iStart = 0;
      let iMat = -2;
      for (let t = 0; t < triCount; t++) {
        const v0 = idxArr[t * 3];
        const mIdx = v0 < nVerts && vertSkipInner[v0] === 0 ? vertMatIdx[v0] : -1;
        if (mIdx !== iMat) {
          if (iMat >= 0 && t > iStart) {
            this.garmentInnerShellGeo.addGroup(iStart * innerIndexMult, (t - iStart) * innerIndexMult, iMat);
            innerGroups += 1;
          }
          iStart = t;
          iMat = mIdx;
        }
      }
      if (iMat >= 0 && triCount > iStart) {
        this.garmentInnerShellGeo.addGroup(iStart * innerIndexMult, (triCount - iStart) * innerIndexMult, iMat);
        innerGroups += 1;
      }
    }
    if (this.garmentInnerShellMesh) {
      this.garmentInnerShellMesh.visible = this.visibility.showGarment && innerGroups > 0;
    }
  }

  public setGarmentLayerStyles(styles: Readonly<Record<string, GarmentLayerRenderStyle>>): void {
    this.garmentLayerStyles = styles;
    this.cachedConformalSig = '';
    this.garmentGroupsSig = '';
    this.garmentVisualsDirty = true;
    this.applyGarmentVisualizationAndColors();
    this.garmentVisualsDirty = false;
    if (this.lastFrame) {
      if (this.cachedActiveFabric) {
        this.updateFabricTensionAttributes(this.lastFrame, this.cachedActiveFabric);
      }
      this.updateThickInnerShell(this.lastFrame, false, true);
    }
    this.requestRender();
  }

  private applyLightingPreset(preset: SimulationLightingPreset): void {
    const cfg = LIGHTING_PRESETS[preset];
    if (!cfg || !this.scene || !this.renderer) return;
    const env = this.stageEnv;
    const isParisRunway = preset === 'fortnite-lobby';
    this.scene.background = new THREE.Color(cfg.bgHex);

    const fogBaseHex = isParisRunway ? '#050507' : cfg.bgHex;
    if (env.fogDensity > 0.01) {
      this.scene.fog = new THREE.FogExp2(fogBaseHex, env.fogDensity * (isParisRunway ? 0.145 : 0.14));
    } else {
      this.scene.fog = isParisRunway
        ? new THREE.Fog('#050507', 3.8, 10.8)
        : new THREE.Fog(cfg.bgHex, 7.5, 18.0);
    }

    // Keep global IBL reflections subtle on the darkened runway so surrounding hall stays genuinely dark
    if ('environmentIntensity' in this.scene) {
      (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = isParisRunway
        ? 0.22
        : preset === 'dark-cyclorama' || preset === 'runway-spot'
          ? 0.36
          : 0.92;
    }

    this.renderer.toneMappingExposure = Math.max(0.45, Math.min(2.2, cfg.exposure * env.exposureScale));

    if (this.hemiLight) {
      this.hemiLight.color.set(cfg.hemiSky);
      this.hemiLight.groundColor.set(cfg.hemiGround);
      this.hemiLight.intensity = cfg.hemiIntensity * env.ambientFillScale;
    }
    const baseKey = new THREE.Color(cfg.keyColor);
    const tempTint = kelvinToRgbColor(env.keyTempKelvin, this.tmpColor);
    baseKey.lerp(tempTint, Math.abs(env.keyTempKelvin - 5600) < 120 ? 0.0 : 0.65);
    const azRad = (env.keyAzimuthDeg * Math.PI) / 180;
    const baseRadius = Math.hypot(cfg.keyPos[0], cfg.keyPos[2]);

    const shadowsEnabled = shadowQualityToMapSize(this.renderSettings.shadowQuality) > 0;
    if (this.keyLight) {
      this.keyLight.color.copy(baseKey);
      this.keyLight.intensity = cfg.keyIntensity * env.keyIntensityScale;
      this.keyLight.position.set(
        Math.sin(azRad) * baseRadius,
        cfg.keyPos[1],
        Math.cos(azRad) * baseRadius
      );
      if (!this.capabilities.isSoftwareGl) {
        this.keyLight.castShadow = !isParisRunway && shadowsEnabled;
      }
    }
    if (this.fillLight) {
      this.fillLight.color.set(cfg.fillColor);
      this.fillLight.intensity = cfg.fillIntensity * env.ambientFillScale;
    }
    if (this.rimLight) {
      this.rimLight.color.set(cfg.rimColor);
      this.rimLight.intensity = cfg.rimIntensity * (0.55 + env.ambientFillScale * 0.45);
    }
    const useFocusedCenterSpots = isParisRunway;
    if (this.stageKeySpot) {
      this.stageKeySpot.color.copy(baseKey);
      // Physically-based candela intensity calibrated for ~4.1m distance (decay=1.55) so avatar & center catwalk pool pop crisply!
      this.stageKeySpot.intensity = useFocusedCenterSpots ? 30.0 * env.keyIntensityScale : 0;
      const spotR = 2.6;
      this.stageKeySpot.position.set(Math.sin(azRad) * spotR, 4.25, Math.cos(azRad) * spotR);
      if (!this.capabilities.isSoftwareGl) {
        this.stageKeySpot.castShadow = useFocusedCenterSpots && shadowsEnabled;
      }
    }
    if (this.stageRimSpot) {
      this.stageRimSpot.color.set('#EBF1FF');
      this.stageRimSpot.intensity = useFocusedCenterSpots
        ? 15.5 * (0.62 + env.ambientFillScale * 0.38)
        : 0;
    }
    if (this.stageFillSpot) {
      this.stageFillSpot.color.set('#B0C4E0');
      this.stageFillSpot.intensity = useFocusedCenterSpots ? 7.6 * env.ambientFillScale : 0;
    }
    if (this.plinthMesh) {
      this.plinthMesh.visible = !isParisRunway;
      const pMat = this.plinthMesh.material as THREE.MeshStandardMaterial;
      pMat.color.set(cfg.plinthHex);
      if (env.floorFinish === 'mirror') {
        pMat.roughness = 0.1;
        pMat.metalness = 0.58;
      } else if (env.floorFinish === 'satin') {
        pMat.roughness = 0.42;
        pMat.metalness = 0.18;
      } else {
        pMat.roughness = 0.9;
        pMat.metalness = 0.04;
      }
      pMat.needsUpdate = true;
    }
    if (this.fashionRunwayStage) {
      this.fashionRunwayStage.setVisible(isParisRunway);
      this.fashionRunwayStage.setFloorFinish(env.floorFinish);
    }
    if (this.contactShadowMesh) {
      const cMat = this.contactShadowMesh.material as THREE.MeshBasicMaterial;
      cMat.opacity = isParisRunway
        ? env.floorFinish === 'mirror'
          ? 0.48
          : 0.68
        : env.floorFinish === 'mirror'
          ? 0.42
          : 0.7;
    }
    if (this.garmentWireMaterial) {
      const lightBg = preset === 'atelier-daylight' || preset === 'concrete-loft';
      this.garmentWireMaterial.color.set(lightBg ? '#1C1917' : '#E7E5E4');
    }
    if (this.controls) {
      this.controls.autoRotateSpeed = env.turntableSpeed;
    }
    if (this.camera && env.cameraLensMm !== this.lastCameraLensMm) {
      const prevFov = cameraLensMmToVerticalFov(this.lastCameraLensMm);
      const nextFov = cameraLensMmToVerticalFov(env.cameraLensMm);
      this.lastCameraLensMm = env.cameraLensMm;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
      if (this.controls) {
        // Auto-compensate dolly distance when changing lens focal length so avatar stays framed like a real cinema camera!
        const ratio = Math.tan((prevFov * Math.PI) / 360) / Math.tan((nextFov * Math.PI) / 360);
        const offset = this.camera.position.clone().sub(this.controls.target);
        const newLen = Math.max(0.75, Math.min(5.2, offset.length() * ratio));
        offset.setLength(newLen);
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();
      }
    }
    this.rebuildStudioGrid(cfg.gridCenterHex, cfg.gridLineHex);
    if (this.studioGrid) {
      this.studioGrid.visible = !isParisRunway && this.visibility.showStudioGrid;
    }
  }

  public setLightingPreset(preset: SimulationLightingPreset): void {
    this.lightingPreset = preset;
    this.applyLightingPreset(preset);
    this.requestRender();
  }

  public setStageEnvironment(env: StageEnvironmentConfig): void {
    this.stageEnv = { ...env };
    this.applyLightingPreset(this.lightingPreset);
    this.requestRender();
  }

  public setTurntableEnabled(enabled: boolean): void {
    this.turntableEnabled = enabled;
    if (this.controls) {
      this.controls.autoRotate = enabled;
      this.controls.autoRotateSpeed = this.stageEnv.turntableSpeed;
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

  public setWindVisual(wind: WindVectorConfig): void {
    this.windConfig = { ...wind };
    const mode: WindModeId = wind.mode ?? 'steady';
    if (mode !== this.lastWindGizmoMode) {
      this.buildWindStreamlines(mode);
    }
    if (this.windGroup) {
      const show = wind.showGizmo !== false && wind.enabled && wind.speedMps > 0.05;
      this.windGroup.visible = show;
      if (mode === 'updraft' || mode === 'vortex') {
        this.windGroup.rotation.set(0, (wind.azimuthDeg * Math.PI) / 180, 0);
      } else {
        const elRad = -((wind.elevationDeg ?? 0) * Math.PI) / 180;
        this.windGroup.rotation.order = 'YXZ';
        this.windGroup.rotation.set(elRad, (wind.azimuthDeg * Math.PI) / 180, 0);
      }
    }
    // Speed-coded aerodynamic color: emerald breeze -> cyan fan -> amber gust -> crimson gale
    const colorHex =
      wind.speedMps >= 22
        ? '#F43F5E'
        : wind.speedMps >= 14
          ? '#F59E0B'
          : wind.speedMps >= 6
            ? '#38BDF8'
            : '#10B981';
    if (this.windLineMat) {
      this.windLineMat.color.set(colorHex);
      this.windLineMat.opacity = Math.min(0.9, 0.42 + (wind.speedMps / 35) * 0.48);
    }
    if (this.windConeMat) {
      this.windConeMat.color.set(colorHex);
    }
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

  public setTrims(
    trims: readonly ClothTrimAttachment[],
    positions?: Float32Array,
    normals?: Float32Array
  ): void {
    this.activeTrims = trims;
    if (!this.trimsGroup) return;
    while (this.trimsGroup.children.length > 0) {
      this.trimsGroup.remove(this.trimsGroup.children[0]);
    }
    for (const trim of trims) {
      this.trimsGroup.add(buildTrimHardwareMesh(trim.kind, trim.scale));
    }
    const pos = positions ?? this.lastFrame?.positions;
    const norm = normals ?? this.lastFrame?.normals;
    if (pos && norm) {
      this.updateTrimPositions(pos, norm);
    }
    this.requestRender();
  }

  public setTapeMeasures(measures: readonly SurfaceTapeMeasure[], positions?: Float32Array): void {
    this.activeTapeMeasures = measures;
    const pos = positions ?? this.lastFrame?.positions;
    if (pos) {
      this.updateTapeMeasureGeometry(pos);
    }
    this.requestRender();
  }

  private updateChalkStrokesGeometry(positions: Float32Array): void {
    if (!this.chalkGroup) return;
    if (this.activeChalkStrokes.length === 0 && this.chalkGroup.children.length === 0) return;
    while (this.chalkGroup.children.length > 0) {
      const child = this.chalkGroup.children[0] as THREE.Line;
      child.geometry?.dispose();
      if (child.material && !Array.isArray(child.material)) child.material.dispose();
      this.chalkGroup.remove(child);
    }
    if (this.activeChalkStrokes.length === 0) return;
    const nVerts = positions.length / 3;
    for (const stroke of this.activeChalkStrokes) {
      if (stroke.vertexIndices.length < 2) continue;
      const pts: THREE.Vector3[] = [];
      for (const idx of stroke.vertexIndices) {
        const clamped = Math.min(nVerts - 1, Math.max(0, idx)) * 3;
        const x = positions[clamped];
        const y = positions[clamped + 1];
        const z = positions[clamped + 2];
        const r = Math.hypot(x, z) || 1;
        pts.push(new THREE.Vector3(x + (x / r) * 0.004, y, z + (z / r) * 0.004));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: stroke.colorHex })
      );
      this.chalkGroup.add(line);
    }
  }

  public setChalkStrokes(strokes: readonly Chalk3DStroke[], positions?: Float32Array): void {
    this.activeChalkStrokes = strokes;
    const pos = positions ?? this.lastFrame?.positions;
    if (pos) {
      this.updateChalkStrokesGeometry(pos);
    }
    this.requestRender();
  }

  public setCinchBelts(belts: readonly CinchBeltConstraint[], measurements?: BodyMeasurements): void {
    this.activeCinchBelts = belts;
    if (!this.cinchGroup) return;
    while (this.cinchGroup.children.length > 0) {
      const child = this.cinchGroup.children[0] as THREE.Mesh;
      child.geometry?.dispose();
      if (child.material && !Array.isArray(child.material)) child.material.dispose();
      this.cinchGroup.remove(child);
    }
    const meas = measurements ?? this.lastMeasurements;
    if (!meas) return;
    for (const belt of this.activeCinchBelts) {
      const { rx, rz } = evaluateAvatarRadiusAtY(belt.yLevel, meas);
      const scale = Math.max(0.85, Math.min(1.25, belt.radiusScale));
      const pts: THREE.Vector3[] = [];
      const segs = 48;
      for (let i = 0; i <= segs; i++) {
        const th = (i / segs) * Math.PI * 2;
        pts.push(
          new THREE.Vector3(
            Math.sin(th) * (rx + 0.015) * scale,
            belt.yLevel,
            Math.cos(th) * (rz + 0.015) * scale
          )
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.0055, 10, true);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: belt.colorHex,
        roughness: 0.28,
        metalness: 0.65
      });
      this.cinchGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    }
    this.requestRender();
  }

  public setCutPreviewLine(
    start: readonly [number, number, number] | null,
    end?: readonly [number, number, number] | null
  ): void {
    if (!this.cutPreviewLine || !this.cutPreviewGeo) return;
    if (!start || !end) {
      this.cutPreviewLine.visible = false;
      this.requestRender();
      return;
    }
    const pts = [
      new THREE.Vector3(start[0], start[1], start[2]),
      new THREE.Vector3(end[0], end[1], end[2])
    ];
    this.cutPreviewGeo.setFromPoints(pts);
    this.cutPreviewLine.visible = true;
    this.requestRender();
  }

  private bakeBaseTextileIntoComposite(maps: ProceduralTextileTextures): void {
    if (!this.baseBakedCanvas || !this.compositeCanvas || !this.paintCanvas || !this.compositeTex) return;
    const size = this.baseBakedCanvas.width;
    const bCtx = this.baseBakedCanvas.getContext('2d');
    const srcImg = maps.albedo.image as HTMLCanvasElement | undefined;
    if (bCtx && srcImg) {
      const repX = Math.max(1, Math.round(maps.albedo.repeat.x));
      const repY = Math.max(1, Math.round(maps.albedo.repeat.y));
      const tileW = size / repX;
      const tileH = size / repY;
      bCtx.clearRect(0, 0, size, size);
      for (let ty = 0; ty < repY; ty++) {
        for (let tx = 0; tx < repX; tx++) {
          bCtx.drawImage(srcImg, tx * tileW, ty * tileH, tileW, tileH);
        }
      }
    }
    this.refreshCompositeTexture();
  }

  private refreshCompositeTexture(): void {
    if (!this.baseBakedCanvas || !this.compositeCanvas || !this.paintCanvas || !this.compositeTex) return;
    const cCtx = this.compositeCanvas.getContext('2d');
    if (!cCtx) return;
    cCtx.clearRect(0, 0, this.compositeCanvas.width, this.compositeCanvas.height);
    cCtx.drawImage(this.baseBakedCanvas, 0, 0);
    cCtx.drawImage(this.paintCanvas, 0, 0);
    this.compositeTex.needsUpdate = true;

    const targetMap = this.hasPaintStrokes
      ? this.compositeTex
      : (this.activeFabricMaps?.albedo ?? this.compositeTex);
    for (const mat of [this.garmentMaterial, this.garmentThickMaterial]) {
      if (!mat) continue;
      if (mat.map !== targetMap) {
        mat.map = targetMap;
        mat.needsUpdate = true;
      }
    }
  }

  public applyPaintUvStroke(stroke: PaintUvStroke): void {
    if (!this.paintCanvas) return;
    const ctx = this.paintCanvas.getContext('2d');
    if (!ctx) return;

    const size = this.paintCanvas.width;
    const u = Math.max(0, Math.min(1, stroke.uv[0]));
    const v = Math.max(0, Math.min(1, stroke.uv[1]));
    const px = u * size;
    const py = (1 - v) * size;
    const radius = Math.max(4, Math.min(120, stroke.radiusPx));

    ctx.save();
    if (stroke.mode === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      ctx.beginPath();
      ctx.arc(px, py, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
    } else if (stroke.mode === 'splatter') {
      // Avant-garde McQueen runway spray paint splatter droplets
      const seed = Math.floor(px * 13 + py * 37);
      ctx.fillStyle = stroke.colorHex;
      for (let i = 0; i < 20; i++) {
        const a = ((seed + i * 97) % 360) * (Math.PI / 180);
        const d = (((seed * 7 + i * 53) % 100) / 100) * radius * 2.1;
        const dr = Math.max(2, (((seed + i * 29) % 100) / 100) * (radius * 0.38));
        ctx.globalAlpha = Math.min(1, stroke.opacity * (0.55 + ((i * 17) % 45) / 100));
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * d, py + Math.sin(a) * d, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (stroke.mode === 'gold-foil') {
      // Luminous metallic gold leaf embroidery stroke with shimmering highlights
      const drawFoilDot = (x: number, y: number) => {
        const rg = ctx.createRadialGradient(x, y, radius * 0.1, x, y, radius);
        rg.addColorStop(0, '#FFF4CC');
        rg.addColorStop(0.5, '#E2BA5A');
        rg.addColorStop(1, 'rgba(176, 128, 38, 0)');
        ctx.fillStyle = rg;
        ctx.globalAlpha = stroke.opacity;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      };
      drawFoilDot(px, py);
      if (stroke.prevUv) {
        const prevX = Math.max(0, Math.min(1, stroke.prevUv[0])) * size;
        const prevY = (1 - Math.max(0, Math.min(1, stroke.prevUv[1]))) * size;
        const steps = Math.min(16, Math.max(2, Math.ceil(Math.hypot(px - prevX, py - prevY) / (radius * 0.35))));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          drawFoilDot(prevX + (px - prevX) * t, prevY + (py - prevY) * t);
        }
      }
    } else {
      // Smooth couture ink / textile dye stroke (zero dark halo rings)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = stroke.opacity;
      ctx.strokeStyle = stroke.colorHex;
      ctx.fillStyle = stroke.colorHex;
      ctx.shadowColor = stroke.colorHex;
      ctx.shadowBlur = Math.max(2, radius * 0.28);
      if (stroke.prevUv) {
        const prevX = Math.max(0, Math.min(1, stroke.prevUv[0])) * size;
        const prevY = (1 - Math.max(0, Math.min(1, stroke.prevUv[1]))) * size;
        if (Math.hypot(px - prevX, py - prevY) < size * 0.35) {
          ctx.lineWidth = radius * 1.45;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(px, py);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, radius * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.arc(px, py, radius * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    this.hasPaintStrokes = true;
    this.refreshCompositeTexture();
    this.requestRender();
  }

  public clearPaintLayer(): void {
    if (!this.paintCanvas) return;
    const ctx = this.paintCanvas.getContext('2d');
    ctx?.clearRect(0, 0, this.paintCanvas.width, this.paintCanvas.height);
    this.hasPaintStrokes = false;
    this.refreshCompositeTexture();
    this.requestRender();
  }

  public applySeamUvStroke(stroke: SeamUvStroke): void {
    if (!this.paintCanvas) return;
    const ctx = this.paintCanvas.getContext('2d');
    if (!ctx) return;

    const size = this.paintCanvas.width;
    const x1 = Math.max(0, Math.min(1, stroke.uv[0])) * size;
    const y1 = (1 - Math.max(0, Math.min(1, stroke.uv[1]))) * size;
    const x0 = stroke.prevUv ? Math.max(0, Math.min(1, stroke.prevUv[0])) * size : x1;
    const y0 = stroke.prevUv ? (1 - Math.max(0, Math.min(1, stroke.prevUv[1]))) * size : y1;
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    if (stroke.prevUv && segLen > size * 0.35) return; // avoid seam-wrap streaks

    const w = Math.max(2, Math.min(24, stroke.widthPx));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.style === 'gold-piping') {
      // 3D dimensional couture cord / metallic piping (shadow + body + bright specular edge)
      ctx.strokeStyle = 'rgba(28, 22, 14, 0.55)';
      ctx.lineWidth = w * 1.65;
      ctx.beginPath();
      ctx.moveTo(x0 + 1.5, y0 + 2);
      ctx.lineTo(x1 + 1.5, y1 + 2);
      ctx.stroke();

      ctx.strokeStyle = stroke.colorHex || '#D4AF37';
      ctx.lineWidth = w * 1.15;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 220, 0.85)';
      ctx.lineWidth = Math.max(1.2, w * 0.34);
      ctx.beginPath();
      ctx.moveTo(x0 - 0.8, y0 - 0.8);
      ctx.lineTo(x1 - 0.8, y1 - 0.8);
      ctx.stroke();
    } else if (stroke.style === 'double-seam') {
      // Twin-needle flat-felled denim / tailoring topstitch
      const angle = segLen > 0.5 ? Math.atan2(y1 - y0, x1 - x0) : 0;
      const nx = -Math.sin(angle) * (w * 0.72);
      const ny = Math.cos(angle) * (w * 0.72);
      ctx.setLineDash([Math.max(6, w * 1.6), Math.max(4, w * 1.1)]);
      ctx.strokeStyle = stroke.colorHex || '#E6C267';
      ctx.lineWidth = Math.max(1.8, w * 0.42);
      ctx.beginPath();
      ctx.moveTo(x0 + nx, y0 + ny);
      ctx.lineTo(x1 + nx, y1 + ny);
      ctx.moveTo(x0 - nx, y0 - ny);
      ctx.lineTo(x1 - nx, y1 - ny);
      ctx.stroke();
    } else if (stroke.style === 'embroidery') {
      // Couture cross-stitch & scalloped botanical embroidery along stroke
      const steps = Math.max(1, Math.ceil(segLen / Math.max(6, w * 1.5)));
      const angle = segLen > 0.5 ? Math.atan2(y1 - y0, x1 - x0) : 0;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const arm = Math.max(4, w * 0.95);
      ctx.strokeStyle = stroke.colorHex || '#C8A054';
      ctx.lineWidth = Math.max(1.8, w * 0.36);
      for (let s = 0; s <= steps; s++) {
        const t = steps > 0 ? s / steps : 0;
        const cx = x0 + (x1 - x0) * t;
        const cy = y0 + (y1 - y0) * t;
        // X-stitch rotated with seam tangent
        ctx.beginPath();
        ctx.moveTo(cx + (-cosA - sinA) * arm, cy + (-sinA + cosA) * arm);
        ctx.lineTo(cx + (cosA + sinA) * arm, cy + (sinA - cosA) * arm);
        ctx.moveTo(cx + (-cosA + sinA) * arm, cy + (-sinA - cosA) * arm);
        ctx.lineTo(cx + (cosA - sinA) * arm, cy + (sinA + cosA) * arm);
        ctx.stroke();
      }
    } else {
      // Crisp single-needle contrast couture topstitching
      ctx.setLineDash([Math.max(7, w * 1.9), Math.max(4, w * 1.15)]);
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.35)';
      ctx.lineWidth = Math.max(2.2, w * 0.65);
      ctx.beginPath();
      ctx.moveTo(x0 + 1, y0 + 1.2);
      ctx.lineTo(x1 + 1, y1 + 1.2);
      ctx.stroke();

      ctx.strokeStyle = stroke.colorHex || '#F5EFE2';
      ctx.lineWidth = Math.max(1.8, w * 0.52);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();

    this.hasPaintStrokes = true;
    this.refreshCompositeTexture();
    this.requestRender();
  }

  public setCustomStampDataUrl(dataUrl: string | null): void {
    if (!dataUrl) {
      this.customStampImage = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.customStampImage = img;
    };
    img.src = dataUrl;
  }

  public applyMotifUvStamp(stamp: MotifUvStamp): void {
    if (!this.paintCanvas) return;
    const ctx = this.paintCanvas.getContext('2d');
    if (!ctx) return;

    const size = this.paintCanvas.width;
    const px = Math.max(0, Math.min(1, stamp.uv[0])) * size;
    const py = (1 - Math.max(0, Math.min(1, stamp.uv[1]))) * size;
    const r = Math.max(18, Math.min(260, stamp.sizePx));
    const rad = (stamp.rotationDeg * Math.PI) / 180;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rad);
    ctx.strokeStyle = stamp.colorHex;
    ctx.fillStyle = stamp.colorHex;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stamp.motif === 'custom-image' && this.customStampImage) {
      const img = this.customStampImage;
      const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1;
      const drawW = aspect >= 1 ? r * 2 : r * 2 * aspect;
      const drawH = aspect >= 1 ? (r * 2) / aspect : r * 2;
      ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    } else if (stamp.motif === 'atelier-crest') {
      // Haute-couture diamond crest with laurel arc and monogram needle
      ctx.lineWidth = Math.max(2.5, r * 0.055);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.92);
      ctx.lineTo(r * 0.68, 0);
      ctx.lineTo(0, r * 0.92);
      ctx.lineTo(-r * 0.68, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.lineWidth = Math.max(1.5, r * 0.03);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(r * 0.52, 0);
      ctx.lineTo(0, r * 0.72);
      ctx.lineTo(-r * 0.52, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.48);
      ctx.lineTo(0, r * 0.48);
      ctx.moveTo(-r * 0.34, 0);
      ctx.lineTo(r * 0.34, 0);
      ctx.stroke();
    } else if (stamp.motif === 'botanical-rose') {
      // Sculptural couture botanical bloom with layered petals & stem leaves
      ctx.lineWidth = Math.max(2, r * 0.045);
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.42, r * 0.24, r * 0.44, 0, 0, Math.PI * 2);
        ctx.globalAlpha = 0.24;
        ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else if (stamp.motif === 'art-deco-fan') {
      // Architectural 1920s Art-Deco sunburst fan
      ctx.lineWidth = Math.max(2, r * 0.042);
      for (let i = -4; i <= 4; i++) {
        const a = -Math.PI * 0.5 + (i / 4) * (Math.PI * 0.44);
        ctx.beginPath();
        ctx.moveTo(0, r * 0.42);
        ctx.lineTo(Math.cos(a) * r * 0.95, r * 0.42 + Math.sin(a) * r * 0.95);
        ctx.stroke();
      }
      for (const frac of [0.35, 0.65, 0.95]) {
        ctx.beginPath();
        ctx.arc(0, r * 0.42, r * frac, -Math.PI * 0.94, -Math.PI * 0.06);
        ctx.stroke();
      }
    } else if (stamp.motif === 'starburst') {
      // 8-point runway celestial starburst
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 - Math.PI * 0.5;
        const radLen = i % 2 === 0 ? r * 0.96 : r * 0.28;
        const x = Math.cos(a) * radLen;
        const y = Math.sin(a) * radLen;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.globalAlpha = 0.88;
      ctx.fill();
    } else {
      // 'baroque-scroll' symmetrical damask flourish
      ctx.lineWidth = Math.max(2.4, r * 0.055);
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.65);
        ctx.bezierCurveTo(
          sgn * r * 0.9,
          r * 0.5,
          sgn * r * 0.95,
          -r * 0.45,
          sgn * r * 0.35,
          -r * 0.62
        );
        ctx.bezierCurveTo(
          sgn * r * 0.08,
          -r * 0.7,
          sgn * r * 0.14,
          -r * 0.18,
          sgn * r * 0.42,
          -r * 0.24
        );
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, -r * 0.74, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    this.hasPaintStrokes = true;
    this.refreshCompositeTexture();
    this.requestRender();
  }

  public exportPaintTextureDataUrl(): string | null {
    if (!this.compositeCanvas) return null;
    this.refreshCompositeTexture();
    return this.compositeCanvas.toDataURL('image/png');
  }

  public setBrushPreview(
    point: readonly [number, number, number] | null,
    radiusM = 0.1,
    colorHex = '#C2593F'
  ): void {
    if (!this.brushRing || !this.brushRingMat) return;
    if (!point) {
      this.brushRing.visible = false;
      this.requestRender();
      return;
    }
    this.brushRingMat.color.set(colorHex);
    this.brushRing.position.set(point[0], point[1], point[2]);
    this.brushRing.scale.set(radiusM, radiusM, radiusM);
    // Orient ring tangent to radial surface outward vector
    this.tmpVecC.set(point[0], 0.08, point[2]).normalize();
    this.brushRing.position.addScaledVector(this.tmpVecC, 0.008);
    this.tmpQuat.setFromUnitVectors(this.tmpZAxis, this.tmpVecC);
    this.brushRing.quaternion.copy(this.tmpQuat);
    this.brushRing.visible = true;
    this.requestRender();
  }

  public setTransformGizmo3D(
    mode: 'off' | 'move' | 'scale' | 'rotate',
    anchorWorld: readonly [number, number, number] | null
  ): void {
    if (!this.transformGizmoGroup) return;
    if (mode === 'off' || !anchorWorld) {
      this.transformGizmoGroup.visible = false;
      this.requestRender();
      return;
    }
    this.transformGizmoGroup.position.set(anchorWorld[0], anchorWorld[1], anchorWorld[2]);
    if (this.gizmoMoveGroup) this.gizmoMoveGroup.visible = mode === 'move';
    if (this.gizmoScaleGroup) this.gizmoScaleGroup.visible = mode === 'scale';
    if (this.gizmoRotateGroup) this.gizmoRotateGroup.visible = mode === 'rotate';
    this.transformGizmoGroup.visible = true;
    this.requestRender();
  }

  public setSelectedPieceId(pieceId: string | null): void {
    this.selectedPieceId = pieceId;
    this.garmentVisualsDirty = true;
    this.applyGarmentVisualizationAndColors();
    this.garmentVisualsDirty = false;
    this.requestRender();
  }

  private syncAvatarVisibility(): void {
    const useRigged =
      this.activeRiggedPreset !== 'dress-form' && this.riggedAvatar.isActiveRiggedAvatar();
    if (this.avatarGroup) {
      this.avatarGroup.visible = this.visibility.showAvatar && !useRigged;
    }
    this.riggedAvatar.setVisible(this.visibility.showAvatar && useRigged);
  }

  public setSceneVisibility(flags: SceneVisibilityFlags): void {
    this.visibility = flags;
    this.garmentVisualsDirty = true;
    this.syncAvatarVisibility();
    const hasCloth = Boolean(this.lastFrame && this.lastFrame.positions.length > 0);
    const showCloth = flags.showGarment && hasCloth;
    if (this.garmentMesh) this.garmentMesh.visible = showCloth;
    if (this.garmentBackfaceMesh) {
      this.garmentBackfaceMesh.visible = false;
    }
    const isSheerTransparent = Boolean(
      this.activeFabricMaps?.transparent && this.activeFabricMaps.opacity < 0.92
    );
    const showSolidShell =
      showCloth &&
      !isSheerTransparent &&
      (this.visualizationMode === 'pbr-fabric' ||
        this.visualizationMode === 'thick-surface' ||
        this.visualizationMode === 'monochrome');
    if (this.garmentInnerShellMesh) {
      this.garmentInnerShellMesh.visible = showSolidShell;
    }
    if (this.garmentEdgeRimMesh) {
      this.garmentEdgeRimMesh.visible =
        showCloth &&
        !isSheerTransparent &&
        (this.visualizationMode === 'pbr-fabric' || this.visualizationMode === 'thick-surface') &&
        (this.appearance.thicknessMm >= 0.45 || this.visualizationMode === 'thick-surface');
    }
    if (this.pinsGroup) this.pinsGroup.visible = flags.showPins && hasCloth;
    if (this.studioGrid) this.studioGrid.visible = flags.showStudioGrid;
    if (this.seamLines) {
      this.seamLines.visible = flags.showSeamLines && showCloth;
      if (this.seamLines.visible && this.lastFrame) {
        this.updateSeamLinesGeometry(this.lastFrame.positions, this.lastFrame.normals);
      }
    }
    if (this.arrangementGroup) this.arrangementGroup.visible = flags.showArrangementPoints;
    this.syncCollisionMeshOverlay();
    this.requestRender();
  }

  private clearCollisionOwnedChildren(group: THREE.Group | null): void {
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children[group.children.length - 1];
      group.remove(child);
      child.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry && mesh.geometry !== this.collisionBvhGeoRef) {
          mesh.geometry.dispose();
        }
      });
    }
  }

  private buildDressFormCollisionGeometry(measurements: BodyMeasurements): THREE.BufferGeometry {
    const rings = 34;
    const segs = 32;
    const yMin = 0.08;
    const yMax = 1.445;
    const positions = new Float32Array((rings + 1) * (segs + 1) * 3);
    const indices: number[] = [];
    for (let r = 0; r <= rings; r++) {
      const y = yMin + ((yMax - yMin) * r) / rings;
      const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const idx = (r * (segs + 1) + s) * 3;
        positions[idx] = Math.sin(theta) * rx;
        positions[idx + 1] = y;
        positions[idx + 2] = Math.cos(theta) * rz;
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * (segs + 1) + s;
        const b = a + 1;
        const c = (r + 1) * (segs + 1) + s;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private syncCollisionMeshOverlay(liveCapsules?: readonly SkeletonColliderCapsule[]): void {
    if (this.disposed || !this.scene) return;
    if (!this.visibility.showCollisionMesh) {
      if (this.collisionDebugGroup) {
        this.collisionDebugGroup.visible = false;
      }
      return;
    }

    if (!this.collisionDebugGroup) {
      this.collisionDebugGroup = new THREE.Group();
      this.collisionDebugGroup.name = 'avatar-collision-mesh-overlay';
      this.collisionDebugGroup.renderOrder = 18;
      this.collisionBvhSolidMat = new THREE.MeshBasicMaterial({
        color: '#06B6D4',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      });
      this.collisionBvhWireMat = new THREE.MeshBasicMaterial({
        color: '#22D3EE',
        wireframe: true,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4
      });
      this.collisionCoreCapMat = new THREE.MeshBasicMaterial({
        color: '#F59E0B',
        wireframe: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      });
      this.collisionArmCapMat = new THREE.MeshBasicMaterial({
        color: '#A855F7',
        wireframe: true,
        transparent: true,
        opacity: 0.75,
        depthWrite: false
      });
      this.collisionDressFormGroup = new THREE.Group();
      this.collisionCapsulesGroup = new THREE.Group();
      this.collisionDebugGroup.add(this.collisionDressFormGroup);
      this.collisionDebugGroup.add(this.collisionCapsulesGroup);
      this.scene.add(this.collisionDebugGroup);
    }

    this.collisionDebugGroup.visible = true;

    const useRigged =
      this.activeRiggedPreset !== 'dress-form' && this.riggedAvatar.isActiveRiggedAvatar();
    const bvhGeo = useRigged ? this.riggedAvatar.getCollisionSurfaceGeometry() : null;

    // 1. Exact Live AvatarSurfaceBVH Triangle Mesh (shared BufferGeometry — zero copy, 1:1 with solver!)
    if (bvhGeo && this.collisionBvhSolidMat && this.collisionBvhWireMat) {
      if (this.collisionBvhGeoRef !== bvhGeo) {
        if (this.collisionBvhSolidMesh) {
          this.collisionDebugGroup.remove(this.collisionBvhSolidMesh);
          this.collisionBvhSolidMesh = null;
        }
        if (this.collisionBvhWireMesh) {
          this.collisionDebugGroup.remove(this.collisionBvhWireMesh);
          this.collisionBvhWireMesh = null;
        }
        this.collisionBvhGeoRef = bvhGeo;
        this.collisionBvhSolidMesh = new THREE.Mesh(bvhGeo, this.collisionBvhSolidMat);
        this.collisionBvhSolidMesh.frustumCulled = false;
        this.collisionBvhSolidMesh.renderOrder = 18;
        this.collisionBvhWireMesh = new THREE.Mesh(bvhGeo, this.collisionBvhWireMat);
        this.collisionBvhWireMesh.frustumCulled = false;
        this.collisionBvhWireMesh.renderOrder = 19;
        this.collisionDebugGroup.add(this.collisionBvhSolidMesh);
        this.collisionDebugGroup.add(this.collisionBvhWireMesh);
      }
      if (this.collisionBvhSolidMesh) this.collisionBvhSolidMesh.visible = true;
      if (this.collisionBvhWireMesh) this.collisionBvhWireMesh.visible = true;
      if (this.collisionDressFormGroup) this.collisionDressFormGroup.visible = false;
    } else {
      if (this.collisionBvhSolidMesh) this.collisionBvhSolidMesh.visible = false;
      if (this.collisionBvhWireMesh) this.collisionBvhWireMesh.visible = false;
      // Parametric Dress Form exact collision surface
      if (this.collisionDressFormGroup && this.collisionBvhSolidMat && this.collisionBvhWireMat) {
        this.clearCollisionOwnedChildren(this.collisionDressFormGroup);
        const meas = this.lastMeasurements ?? {
          bust: 90,
          waist: 72,
          lowHip: 96,
          highHip: 86,
          shoulderWidth: 39,
          height: 168
        };
        const dfGeo = this.buildDressFormCollisionGeometry(meas as BodyMeasurements);
        const dfSolid = new THREE.Mesh(dfGeo, this.collisionBvhSolidMat);
        const dfWire = new THREE.Mesh(dfGeo, this.collisionBvhWireMat);
        this.collisionDressFormGroup.add(dfSolid);
        this.collisionDressFormGroup.add(dfWire);
        this.collisionDressFormGroup.visible = true;
      }
    }

    // 2. When exact 1:1 Avatar Surface BVH mesh is active, show ONLY the honest 1:1 avatar mesh collider
    //    (hide coarse capsule wireframes; only display fallback capsules if no BVH mesh exists!)
    if (this.collisionCapsulesGroup && this.collisionCoreCapMat && this.collisionArmCapMat) {
      this.clearCollisionOwnedChildren(this.collisionCapsulesGroup);
      const capsules =
        useRigged && !bvhGeo
          ? (liveCapsules ?? this.riggedAvatar.getLastSkeletonCapsules())
          : [];
      const upVec = new THREE.Vector3(0, 1, 0);
      const segVec = new THREE.Vector3();
      const midVec = new THREE.Vector3();
      const qAlign = new THREE.Quaternion();

      for (let c = 0; c < capsules.length; c++) {
        const cap = capsules[c];
        const rA = Math.max(0.008, cap.radius);
        const rB = Math.max(0.008, cap.radiusB ?? cap.radius);
        const mat = cap.kind === 'arm' ? this.collisionArmCapMat : this.collisionCoreCapMat;
        segVec.set(cap.bx - cap.ax, cap.by - cap.ay, cap.bz - cap.az);
        const len = segVec.length();

        if (len < 0.004) {
          const sph = new THREE.Mesh(new THREE.SphereGeometry(rA, 12, 8), mat);
          sph.position.set(cap.ax, cap.ay, cap.az);
          this.collisionCapsulesGroup.add(sph);
        } else {
          // Tapered frustum + endcap spheres matching exact capsule SDF
          const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rB, rA, len, 12, 1, true), mat);
          midVec.set((cap.ax + cap.bx) * 0.5, (cap.ay + cap.by) * 0.5, (cap.az + cap.bz) * 0.5);
          cyl.position.copy(midVec);
          qAlign.setFromUnitVectors(upVec, segVec.clone().normalize());
          cyl.quaternion.copy(qAlign);
          this.collisionCapsulesGroup.add(cyl);

          const capA = new THREE.Mesh(new THREE.SphereGeometry(rA, 10, 6), mat);
          capA.position.set(cap.ax, cap.ay, cap.az);
          this.collisionCapsulesGroup.add(capA);

          const capB = new THREE.Mesh(new THREE.SphereGeometry(rB, 10, 6), mat);
          capB.position.set(cap.bx, cap.by, cap.bz);
          this.collisionCapsulesGroup.add(capB);
        }
      }
      this.collisionCapsulesGroup.visible = capsules.length > 0;
    }
  }

  public async setRiggedAvatarPreset(
    presetId: RiggedAvatarPresetId
  ): Promise<RiggedAvatarRuntimeStatus> {
    this.activeRiggedPreset = presetId;
    const status = await this.riggedAvatar.loadPreset(presetId);
    if (this.disposed) return status;
    this.syncAvatarVisibility();
    this.syncCollisionMeshOverlay();
    this.lastAvatarTickMs = performance.now();
    this.requestRender();
    return status;
  }

  public async loadCustomRiggedAvatar(
    blobUrl: string,
    label: string
  ): Promise<RiggedAvatarRuntimeStatus> {
    this.activeRiggedPreset = 'custom-glb';
    const status = await this.riggedAvatar.loadCustomUrl(blobUrl, label);
    if (this.disposed) return status;
    this.syncAvatarVisibility();
    this.syncCollisionMeshOverlay();
    this.lastAvatarTickMs = performance.now();
    this.requestRender();
    return status;
  }

  public setAvatarMotionClip(clipId: AvatarMotionClipId): void {
    this.riggedAvatar.setMotionClip(clipId);
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay();
    }
    this.lastAvatarTickMs = performance.now();
    this.requestRender();
  }

  public setAvatarMotionPlaying(playing: boolean): void {
    this.avatarMotionPlaying = playing;
    this.riggedAvatar.setMotionPlaying(playing);
    this.lastAvatarTickMs = performance.now();
    if (playing) {
      this.requestRender();
    } else if (this.avatarAnimTimer !== null) {
      window.clearTimeout(this.avatarAnimTimer);
      this.avatarAnimTimer = null;
    }
  }

  public setAvatarMotionSpeed(speed: number): void {
    this.riggedAvatar.setMotionSpeed(speed);
    this.requestRender();
  }

  public scrubAvatarMotion(normalizedTime: number): void {
    this.riggedAvatar.scrubNormalizedTime(normalizedTime);
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay();
    }
    this.requestRender();
  }

  public setShowSkeleton(show: boolean): void {
    this.riggedAvatar.setShowSkeleton(show);
    this.requestRender();
  }

  public setAvatarStudioFinish(finish: AvatarStudioFinishId): void {
    this.riggedAvatar.setStudioFinish(finish);
    this.requestRender();
  }

  public setAvatarJointOverrides(joints: AvatarRigJointOverrides): void {
    this.riggedAvatar.setJointOverrides(joints);
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay();
    }
    this.requestRender();
  }

  public setAvatarMorphOverride(morph: AvatarMorphOverride): void {
    this.riggedAvatar.setBodyMorphOverride(morph);
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay();
    }
    this.lastAvatarTickMs = performance.now();
    this.requestRender();
  }

  public setAvatarSoftTissueBounce(intensity: number): void {
    this.riggedAvatar.setSoftTissueBounceIntensity(intensity);
    this.requestRender();
  }

  public triggerAvatarBounceTest(): void {
    this.riggedAvatar.triggerSoftTissueBounceImpulse(1.15);
    this.lastAvatarTickMs = performance.now();
    this.requestRender();
  }

  public getAvatarSoftTissueMetrics(): {
    readonly bustMagnitudeMm: number;
    readonly hipsMagnitudeMm: number;
    readonly lowerHipsMagnitudeMm: number;
  } {
    const m = this.riggedAvatar.getSoftTissueMetrics();
    return {
      bustMagnitudeMm: m.bustMagnitudeMm,
      hipsMagnitudeMm: m.hipsMagnitudeMm,
      lowerHipsMagnitudeMm: m.lowerHipsMagnitudeMm
    };
  }

  private syncBounceTelemetryAttributes(): void {
    if (!this.container) return;
    const m = this.riggedAvatar.getSoftTissueMetrics();
    this.container.setAttribute('data-bust-bounce-mm', m.bustMagnitudeMm.toFixed(2));
    this.container.setAttribute('data-hips-bounce-mm', m.hipsMagnitudeMm.toFixed(2));
    this.container.setAttribute('data-lower-hips-bounce-mm', m.lowerHipsMagnitudeMm.toFixed(2));
    this.container.setAttribute('data-legs-bounce-mm', m.legsMagnitudeMm.toFixed(2));
    this.container.setAttribute('data-arms-bounce-mm', m.armsMagnitudeMm.toFixed(2));
  }

  public setAvatarMotionTimeCallback(cb: ((normalizedTime: number) => void) | null): void {
    this.avatarMotionTimeCb = cb;
  }

  public setSimLockstepActive(active: boolean): void {
    this.simLockstepActive = active;
    if (active) {
      if (this.avatarAnimTimer !== null) {
        window.clearTimeout(this.avatarAnimTimer);
        this.avatarAnimTimer = null;
      }
    } else {
      this.lastAvatarTickMs = performance.now();
      if (this.riggedAvatar.isActiveRiggedAvatar() && this.avatarMotionPlaying) {
        this.requestRender();
      }
    }
  }

  public advanceAvatarForSimStep(dtSec: number): number {
    if (this.disposed || !this.riggedAvatar.isActiveRiggedAvatar()) return 0;
    const now = performance.now();
    this.lastAvatarTickMs = now;
    const hasBounce = this.riggedAvatar.hasActiveSoftTissueBounce();
    const normT = this.riggedAvatar.update(this.avatarMotionPlaying || hasBounce ? dtSec : 0);
    this.syncBounceTelemetryAttributes();
    if (this.avatarMotionTimeCb && now - this.lastAvatarTimeReportMs >= 160) {
      this.lastAvatarTimeReportMs = now;
      this.avatarMotionTimeCb(normT);
    }
    return normT;
  }

  public getAvatarMotionNormTime(): number {
    if (this.disposed || !this.riggedAvatar.isActiveRiggedAvatar()) return 0;
    return this.riggedAvatar.update(0);
  }

  /**
   * Direct interactive soft-body poke & reactive cutaneous flush impulse on exposed avatar skin.
   */
  public applySkinPoke(
    worldPoint: readonly [number, number, number],
    options?: {
      readonly pressureNorm?: number;
      readonly radiusM?: number;
      readonly isDragTrail?: boolean;
    }
  ): void {
    if (this.disposed) return;
    this.riggedAvatar.applySkinPoke(worldPoint, options);
    this.requestRender();
  }

  public applyTearReleaseWindow(
    worldPoint: readonly [number, number, number],
    radiusM = 0.044
  ): void {
    if (this.disposed) return;
    this.riggedAvatar.applyTearReleaseWindow(worldPoint, radiusM);
    this.requestRender();
  }

  public clearTearWindows(): void {
    if (this.disposed) return;
    this.riggedAvatar.clearTearWindows();
    this.requestRender();
  }

  public setReactiveSkinConfig(cfg: {
    readonly enabled?: boolean;
    readonly tissueSoftnessScale?: number;
    readonly maxRelaxScale?: number;
    readonly garmentSqueezeScale?: number;
    readonly skinFlushScale?: number;
  }): void {
    if (this.disposed) return;
    this.riggedAvatar.setReactiveSkinConfig(cfg);
    this.requestRender();
  }

  public clearReactiveSkinMarks(): void {
    if (this.disposed) return;
    this.riggedAvatar.clearReactiveSkinMarks();
    this.requestRender();
  }

  private rebuildCachedConformalWeights(vCount: number): {
    readonly weights: Float32Array;
    readonly bindingKey: string;
  } | null {
    if (vCount <= 0 || this.panels.length === 0 || this.appearance.arrangedExploded) {
      this.cachedConformalWeights = null;
      this.cachedConformalSig = '';
      return null;
    }
    const defaultFab = this.cachedActiveFabric;
    let sigParts = `${vCount}|`;
    let anyElast = false;
    const panelFlags: boolean[] = new Array(this.panels.length);
    for (let p = 0; p < this.panels.length; p++) {
      const panel = this.panels[p];
      const gKey = panel.materialKey ?? panel.garmentInstanceId;
      const layerStyle =
        (gKey ? this.garmentLayerStyles[gKey] : undefined) ??
        (panel.garmentInstanceId ? this.garmentLayerStyles[panel.garmentInstanceId] : undefined);
      const panelFab = layerStyle?.fabric ?? defaultFab;
      const fabId = panelFab?.id ?? '';
      const code = panel.pieceCode ?? '';
      const name = panel.name ?? '';
      const isSecondSkinPanel =
        /^STK-|^LNG-|^UW-|^LG-|^BR-|^BRA-|^BX-|^BDY-|^SBRA-/i.test(code) ||
        /\b(stocking|hosiery|lingerie|underwear|panty|brief|bralette|bodysuit|sports\s*bra|boxer)\b/i.test(name);
      const isElastomericFab =
        fabId === 'sheer-hosiery' ||
        fabId === 'power-lycra' ||
        fabId === 'stretch-lace' ||
        fabId === 'power-mesh-elastic' ||
        (panelFab ? computeFabricElasticityFactor(panelFab) >= 0.48 : false);
      const active = isSecondSkinPanel && isElastomericFab;
      panelFlags[p] = active;
      if (active) anyElast = true;
      sigParts += `${panel.vertexStart}-${panel.vertexCount}-${active ? 1 : 0},`;
    }
    if (!anyElast) {
      this.cachedConformalWeights = null;
      this.cachedConformalSig = '';
      return null;
    }
    if (
      sigParts === this.cachedConformalSig &&
      this.cachedConformalWeights &&
      this.cachedConformalWeights.length === vCount
    ) {
      return { weights: this.cachedConformalWeights, bindingKey: sigParts };
    }
    this.cachedConformalSig = sigParts;
    if (!this.cachedConformalWeights || this.cachedConformalWeights.length !== vCount) {
      this.cachedConformalWeights = new Float32Array(vCount);
    } else {
      this.cachedConformalWeights.fill(0);
    }
    for (let p = 0; p < this.panels.length; p++) {
      if (!panelFlags[p]) continue;
      const panel = this.panels[p];
      const start = Math.max(0, panel.vertexStart);
      const end = Math.min(vCount, panel.vertexStart + panel.vertexCount);
      if (end > start) {
        this.cachedConformalWeights.fill(1.0, start, end);
      }
    }
    return { weights: this.cachedConformalWeights, bindingKey: sigParts };
  }

  public primeConformalContext(
    panels?: readonly GarmentPanelDescriptor[] | null,
    fabric?: EnhancedFabricProperty | null,
    indices?: Uint32Array | null,
    lockedSeamPairs?: Uint32Array | null,
    layerStyles?: Record<string, GarmentLayerRenderStyle> | null
  ): void {
    if (panels && panels.length > 0) {
      this.panels = panels;
    }
    if (fabric) {
      this.cachedActiveFabric = fabric;
    }
    if (indices !== undefined) {
      this.cachedConformalIndices = indices;
    }
    if (lockedSeamPairs !== undefined) {
      this.cachedLockedSeamPairs = lockedSeamPairs;
    }
    if (layerStyles) {
      this.garmentLayerStyles = { ...layerStyles };
    }
    this.cachedConformalSig = '';
  }

  public getSkeletonColliderFrame(
    clothPositions?: Float32Array | null,
    outwardDirs?: Float32Array | null,
    skipSurfaceContacts = false
  ): SkeletonColliderFrame | null {
    const vCount = clothPositions ? Math.floor(clothPositions.length / 3) : 0;
    const conformalSpec = vCount > 0 ? this.rebuildCachedConformalWeights(vCount) : null;
    const triIndices =
      this.cachedConformalIndices ??
      (this.garmentGeo?.index?.array instanceof Uint32Array ? this.garmentGeo.index.array : null);
    const skel = this.riggedAvatar.extractSkeletonColliders(
      clothPositions,
      outwardDirs,
      skipSurfaceContacts,
      this.cachedVertexLayers,
      conformalSpec
        ? {
            weights: conformalSpec.weights,
            bindingKey: conformalSpec.bindingKey,
            indices: triIndices,
            lockedSeamPairs: this.cachedLockedSeamPairs
          }
        : null
    );
    // Keep floating Arrangement Points locked to the live walking avatar pelvis & yaw
    if (skel && this.arrangementGroup) {
      if (skel.pelvisCenter) {
        this.arrangementGroup.position.set(skel.pelvisCenter[0], 0, skel.pelvisCenter[2]);
      }
      this.arrangementGroup.rotation.y = skel.hipsYawRad;
    }
    if (this.visibility.showCollisionMesh) {
      this.syncCollisionMeshOverlay(skel?.capsules);
    }
    return skel;
  }

  public getAvatarBodyProfile(): AvatarBodyProfile | null {
    return this.riggedAvatar.getBodyProfile();
  }

  public projectClothOutsideAvatarSurface(
    positions: Float32Array,
    clearanceM = 0.0006,
    indices?: Uint32Array | null,
    outwardDirs?: Float32Array | null,
    fastMode = false,
    lockedSeamPairs?: Uint32Array | null,
    panels?: readonly GarmentPanelDescriptor[] | null
  ): number {
    const vCount = positions.length / 3;
    if (lockedSeamPairs) {
      this.cachedLockedSeamPairs = lockedSeamPairs;
    }
    if (panels && panels.length > 0 && vCount > 0) {
      if (this.panels.length === 0) {
        this.panels = panels;
        this.cachedConformalSig = '';
      }
      this.rebuildCachedVertexLayers(vCount, panels, positions);
    }
    const conformalSpec = vCount > 0 ? this.rebuildCachedConformalWeights(vCount) : null;
    const triIndices =
      indices ??
      (this.garmentGeo?.index?.array instanceof Uint32Array
        ? this.garmentGeo.index.array
        : null);
    return this.riggedAvatar.projectClothOutsideSurface(
      positions,
      clearanceM,
      triIndices,
      outwardDirs,
      fastMode,
      lockedSeamPairs,
      this.cachedVertexLayers,
      conformalSpec?.weights ?? null
    );
  }

  /**
   * Computes true per-vertex overlapping lower-layer rank for AvatarSurfaceBVH clearance:
   * - Single-garment outfits always receive 0mm artificial layer shell (even if layerIndex > 0).
   * - Sleeve/cuff panels ONLY stack over lower garments that also have sleeves (e.g. Karakou L2
   *   over sleeveless Bralette L0 + Chelka L1 gets 0mm arm air-gap so velvet sleeves never rip!).
   * - Torso/leg panels count only lower layers whose vertical Y-band actually overlaps each vertex.
   */
  private rebuildCachedVertexLayers(
    vCount: number,
    panels: readonly GarmentPanelDescriptor[],
    positions?: Float32Array | null
  ): void {
    const layerSig = `${vCount}:${panels.map(p => `${p.vertexStart}-${p.vertexCount}-${p.layerIndex ?? 0}-${p.pieceCode ?? ''}`).join(',')}`;
    if (layerSig === this.cachedVertexLayersSig && this.cachedVertexLayers && this.cachedVertexLayers.length === vCount) {
      return;
    }
    this.cachedVertexLayersSig = layerSig;
    if (!this.cachedVertexLayers || this.cachedVertexLayers.length !== vCount) {
      this.cachedVertexLayers = new Float32Array(vCount);
    } else {
      this.cachedVertexLayers.fill(0);
    }

    const distinctLayers = new Set<number>();
    for (let p = 0; p < panels.length; p++) {
      distinctLayers.add(Math.max(0, panels[p].layerIndex ?? 0));
    }
    if (distinctLayers.size <= 1) return;

    const hasPos = Boolean(positions && positions.length >= vCount * 3);
    const panelMeta = panels.map(panel => {
      const li = Math.max(0, panel.layerIndex ?? 0);
      const start = Math.max(0, panel.vertexStart);
      const end = Math.min(vCount, panel.vertexStart + panel.vertexCount);
      const code = panel.pieceCode ?? '';
      const name = panel.name ?? '';
      const isSleeve =
        /\b(sleeve|cuff)\b/i.test(name) ||
        /^SL-|^CUFF-/i.test(code);
      let minY = Infinity;
      let maxY = -Infinity;
      if (hasPos && end > start) {
        for (let i = start; i < end; i++) {
          const y = positions![i * 3 + 1];
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      if (!Number.isFinite(minY)) {
        minY = 0;
        maxY = 2.0;
      }
      return { li, start, end, isSleeve, minY, maxY };
    });

    for (let p = 0; p < panelMeta.length; p++) {
      const cur = panelMeta[p];
      if (cur.li === 0 || cur.end <= cur.start) continue;

      if (cur.isSleeve) {
        const lowerSleeveLayers = new Set<number>();
        for (let q = 0; q < panelMeta.length; q++) {
          const other = panelMeta[q];
          if (other.li < cur.li && other.isSleeve) {
            lowerSleeveLayers.add(other.li);
          }
        }
        const sleeveRank = Math.min(1, lowerSleeveLayers.size) * 0.65;
        if (sleeveRank > 0) {
          this.cachedVertexLayers.fill(sleeveRank, cur.start, cur.end);
        }
        continue;
      }

      // Collect non-sleeve lower panels that could vertically overlap this panel
      const lowerBodyPanels = panelMeta.filter(
        other => other.li < cur.li && !other.isSleeve && other.maxY >= cur.minY - 0.03 && other.minY <= cur.maxY + 0.03
      );
      if (lowerBodyPanels.length === 0) continue;

      if (!hasPos) {
        const lowerLayerIds = new Set<number>();
        for (let q = 0; q < lowerBodyPanels.length; q++) lowerLayerIds.add(lowerBodyPanels[q].li);
        this.cachedVertexLayers.fill(Math.min(1.5, lowerLayerIds.size), cur.start, cur.end);
        continue;
      }

      const topPlateauM = 0.045;
      const featherM = 0.085;
      const layerWeights = new Map<number, number>();
      for (let i = cur.start; i < cur.end; i++) {
        const y = positions![i * 3 + 1];
        layerWeights.clear();
        for (let q = 0; q < lowerBodyPanels.length; q++) {
          const other = lowerBodyPanels[q];
          if (y < other.minY - featherM || y > other.maxY + topPlateauM + featherM) continue;
          // Smooth C^1 feather ramp above a 4.5cm gravity-settle plateau prevents both
          // a sharp lumbar step-cliff AND waistband poke-through after outer tops drape downward.
          let topW = 1.0;
          if (y > other.maxY + topPlateauM) {
            const t = Math.max(0, Math.min(1, (other.maxY + topPlateauM + featherM - y) / featherM));
            topW = t * t * (3 - 2 * t);
          }
          let botW = 1.0;
          if (y < other.minY + 0.005) {
            const t = Math.max(0, Math.min(1, (y - (other.minY - featherM)) / (featherM + 0.005)));
            botW = t * t * (3 - 2 * t);
          }
          const w = topW < botW ? topW : botW;
          if (w > 1e-3) {
            const prevW = layerWeights.get(other.li) ?? 0;
            if (w > prevW) layerWeights.set(other.li, w);
          }
        }
        let overlapSum = 0;
        for (const w of layerWeights.values()) {
          overlapSum += w;
        }
        if (overlapSum > 0) {
          this.cachedVertexLayers[i] = Math.min(1.5, overlapSum);
        }
      }
    }
  }

  public applyRenderSettings(settings: SimulationSettingsConfig): void {
    this.renderSettings = { ...settings };
    if (this.disposed || !this.renderer) return;

    const isSw = this.capabilities.isSoftwareGl;
    const targetDpr = isSw ? 0.75 : Math.min(window.devicePixelRatio || 1, settings.pixelRatioCap);
    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);

    const shadowSize = isSw ? 0 : shadowQualityToMapSize(settings.shadowQuality);
    const shadowsOn = shadowSize > 0;
    this.renderer.shadowMap.enabled = shadowsOn;
    if (this.plinthMesh) {
      this.plinthMesh.receiveShadow = shadowsOn;
    }
    if (this.keyLight) {
      this.keyLight.castShadow = shadowsOn;
      if (
        shadowsOn &&
        (this.keyLight.shadow.mapSize.x !== shadowSize ||
          this.keyLight.shadow.mapSize.y !== shadowSize)
      ) {
        this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
        if (this.keyLight.shadow.map) {
          this.keyLight.shadow.map.dispose();
          this.keyLight.shadow.map = null;
        }
      }
      this.keyLight.shadow.needsUpdate = true;
    }
    this.renderer.shadowMap.needsUpdate = true;

    const isFastMatte = settings.renderQuality === 'fast-matte';
    if (this.scene) {
      this.scene.environment = isFastMatte ? null : (this.envRT?.texture ?? null);
    }
    const maps = this.activeFabricMaps;
    for (const mat of [this.garmentMaterial, this.garmentThickMaterial]) {
      if (!mat) continue;
      if (maps) {
        mat.normalMap = maps.normal;
        const nScale = mat === this.garmentThickMaterial ? maps.normalStrength * 1.35 : maps.normalStrength;
        mat.normalScale.set(nScale, nScale);
        mat.roughnessMap = maps.roughnessMap;
        mat.bumpMap = isFastMatte ? null : maps.bump;
        mat.bumpScale = isFastMatte
          ? 0
          : mat === this.garmentThickMaterial
            ? maps.bumpScale * 1.65
            : maps.bumpScale;
        mat.roughness = maps.roughness;
        mat.metalness = isFastMatte ? maps.metalness * 0.5 : maps.metalness;
        mat.sheen = isFastMatte ? Math.min(0.65, maps.sheen) : maps.sheen;
        mat.iridescence = isFastMatte ? 0 : maps.iridescence;
        mat.clearcoat = isFastMatte
          ? maps.clearcoat * 0.65
          : mat === this.garmentThickMaterial
            ? Math.max(0.14, maps.clearcoat)
            : maps.clearcoat;
      }
      mat.envMapIntensity = isFastMatte ? 0.65 : 1.05;
      mat.needsUpdate = true;
    }
    this.requestRender();
  }

  public setCameraPreset(preset: SimulationCameraPreset): void {
    if (!this.camera || !this.controls) return;
    const target = new THREE.Vector3(0, 0.88, 0);
    switch (preset) {
      case 'front':
        this.camera.position.set(0, 1.02, 2.95);
        break;
      case 'back':
        this.camera.position.set(0, 1.02, -2.95);
        break;
      case 'left':
        this.camera.position.set(-2.95, 1.02, 0);
        break;
      case 'right':
        this.camera.position.set(2.95, 1.02, 0);
        break;
      case 'top':
        this.camera.position.set(0, 2.95, 0.50);
        target.set(0, 0.92, 0);
        break;
      case 'hem':
        this.camera.position.set(0.75, 0.62, 1.15);
        target.set(0, 0.56, 0);
        break;
      case 'three-quarter':
      default:
        this.camera.position.set(1.24, 1.08, 2.98);
        target.set(0, 0.88, 0);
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

    if (this.garmentMesh && this.garmentMesh.visible && this.garmentGeo) {
      if (this.garmentBvhDirty && this.garmentGeo.boundsTree) {
        this.garmentGeo.boundsTree.refit();
        this.garmentBvhDirty = false;
      }
      // Always raycast against the exact physics BVH mesh so faceIndex and vertexIndex match ClothSimKernel!
      const activeRenderGeo = this.garmentMesh.geometry;
      this.garmentMesh.geometry = this.garmentGeo;
      let hits: THREE.Intersection[];
      try {
        hits = this.raycaster.intersectObject(this.garmentMesh, false);
      } finally {
        this.garmentMesh.geometry = activeRenderGeo;
      }
      if (hits.length > 0) {
        const hit = hits[0];
        const faceIndex = hit.faceIndex ?? 0;
        const panel =
          this.panels.find(
            p => faceIndex >= p.triangleStart && faceIndex < p.triangleStart + p.triangleCount
          ) ?? this.panels[0];
        const vertexIndex = hit.face?.a ?? 0;
        let pickNormal: readonly [number, number, number] | undefined;
        if (hit.face?.normal && this.garmentMesh) {
          const n = hit.face.normal.clone().transformDirection(this.garmentMesh.matrixWorld).normalize();
          pickNormal = [n.x, n.y, n.z];
        }
        return {
          hitType: 'garment-panel',
          pieceId: panel?.pieceId ?? 'panel-1',
          pieceCode: panel?.pieceCode ?? 'P1',
          panelName: panel?.name ?? 'Garment Panel',
          vertexIndex,
          uv: hit.uv ? [hit.uv.x, hit.uv.y] : undefined,
          worldPoint: [hit.point.x, hit.point.y, hit.point.z],
          normal: pickNormal
        };
      }
    }

    if (this.riggedAvatar.isActiveRiggedAvatar() && this.visibility.showAvatar) {
      const hits = this.raycaster.intersectObject(this.riggedAvatar.getGroup(), true);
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

      const riggedActive = this.riggedAvatar.isActiveRiggedAvatar();
      const nowTick = performance.now();
      const rawElapsedMs = this.lastAvatarTickMs > 0 ? nowTick - this.lastAvatarTickMs : 16.67;
      const lockstep = resolveLockstepSyncState({
        simLockstepActive: this.simLockstepActive,
        riggedAvatarActive: riggedActive,
        avatarMotionPlaying: this.avatarMotionPlaying,
        turntableEnabled: this.turntableEnabled,
        rawElapsedMs
      });

      const hasBounceLoop = riggedActive && this.riggedAvatar.hasActiveSoftTissueBounce();
      if (lockstep.rendererAdvancesAvatar || (!this.simLockstepActive && hasBounceLoop)) {
        this.lastAvatarTickMs = nowTick;
        const stepDt = Math.min(0.05, Math.max(0.008, rawElapsedMs / 1000));
        const normT = this.riggedAvatar.update(
          this.avatarMotionPlaying || hasBounceLoop ? stepDt : 0
        );
        this.syncBounceTelemetryAttributes();
        if (this.visibility.showCollisionMesh) {
          // Keep the 1:1 BVH collision surface wireframe glued to live motion & bounce even while cloth sim is paused
          this.riggedAvatar.extractSkeletonColliders(null, null, true);
          this.syncCollisionMeshOverlay();
        }
        if (this.avatarMotionTimeCb && nowTick - this.lastAvatarTimeReportMs >= 160) {
          this.lastAvatarTimeReportMs = nowTick;
          this.avatarMotionTimeCb(normT);
        }
      }

      if (this.fashionRunwayStage && this.lightingPreset === 'fortnite-lobby') {
        const stageDt = Math.min(0.05, Math.max(0.008, rawElapsedMs / 1000));
        this.fashionRunwayStage.update(stageDt);
      }

      this.controls?.update();
      this.renderer.render(this.scene, this.camera);
      const nowRender = performance.now();
      this.renderFrameTimestamps.push(nowRender);
      while (
        this.renderFrameTimestamps.length > 0 &&
        nowRender - this.renderFrameTimestamps[0] > 1000
      ) {
        this.renderFrameTimestamps.shift();
      }
      if (this.renderFpsCb && nowRender - this.lastFpsReportMs >= 250) {
        this.lastFpsReportMs = nowRender;
        const stats = computeRollingFps(this.renderFrameTimestamps, nowRender, 1000);
        this.renderFpsCb(stats.fps, stats.avgFrameMs);
      }
      const callbacks = this.afterDrawQueue.splice(0, this.afterDrawQueue.length);
      if (callbacks.length > 0) {
        if (this.capabilities.isSoftwareGl) {
          window.setTimeout(() => {
            if (this.disposed) return;
            for (const cb of callbacks) {
              cb();
            }
          }, 95);
        } else {
          for (const cb of callbacks) {
            cb();
          }
        }
      }

      const needsContinuousRender =
        this.turntableEnabled ||
        lockstep.rendererNeedsAvatarLoop ||
        (!this.simLockstepActive && riggedActive && this.riggedAvatar.hasActiveSoftTissueBounce());
      if (needsContinuousRender && !this.disposed) {
        if (this.capabilities.isSoftwareGl) {
          if (this.avatarAnimTimer !== null) {
            window.clearTimeout(this.avatarAnimTimer);
          }
          const softGlDelayMs =
            this.turntableEnabled || lockstep.rendererNeedsAvatarLoop ? 95 : 165;
          this.avatarAnimTimer = window.setTimeout(() => {
            this.avatarAnimTimer = null;
            if (!this.disposed) {
              this.requestRender();
            }
          }, softGlDelayMs);
        } else {
          this.requestRender();
        }
      }
    });
  }

  public setRenderFpsCallback(cb: ((fps: number, frameMs: number) => void) | null): void {
    this.renderFpsCb = cb;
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
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.requestRender();
  }

  public dispose(): void {
    this.disposed = true;
    this.simLockstepActive = false;
    this.turntableEnabled = false;
    this.avatarMotionPlaying = false;
    this.avatarMotionTimeCb = null;
    this.renderFpsCb = null;
    this.renderFrameTimestamps.length = 0;
    this.afterDrawQueue.length = 0;
    if (this.avatarAnimTimer !== null) {
      window.clearTimeout(this.avatarAnimTimer);
      this.avatarAnimTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.collisionDebugGroup) {
      this.clearCollisionOwnedChildren(this.collisionDressFormGroup);
      this.clearCollisionOwnedChildren(this.collisionCapsulesGroup);
      this.scene?.remove(this.collisionDebugGroup);
      this.collisionDebugGroup = null;
      this.collisionBvhSolidMesh = null;
      this.collisionBvhWireMesh = null;
      this.collisionBvhGeoRef = null;
      this.collisionDressFormGroup = null;
      this.collisionCapsulesGroup = null;
    }
    this.collisionBvhSolidMat?.dispose();
    this.collisionBvhWireMat?.dispose();
    this.collisionCoreCapMat?.dispose();
    this.collisionArmCapMat?.dispose();
    this.riggedAvatar.dispose();
    this.fashionRunwayStage?.dispose();
    this.fashionRunwayStage = null;
    this.controls?.dispose();
    this.controls = null;

    this.disposeSubdivSurface();
    this.garmentGeo?.dispose();
    this.garmentInnerShellGeo?.dispose();
    this.garmentInnerShellMaterial?.dispose();
    this.garmentEdgeRimGeo?.dispose();
    this.garmentEdgeRimMaterial?.dispose();
    this.garmentMaterial?.dispose();
    this.garmentBackfaceMaterial?.dispose();
    this.garmentThickMaterial?.dispose();
    this.garmentMonochromeMaterial?.dispose();
    this.garmentTranslucentMaterial?.dispose();
    this.garmentHeatmapMaterial?.dispose();
    this.garmentWireMaterial?.dispose();
    this.seamGeo?.dispose();
    this.seamMat?.dispose();
    this.sewingThreadGeo?.dispose();
    this.sewingThreadMat?.dispose();
    this.tackGeo?.dispose();
    this.tackMat?.dispose();
    this.frayedThreadGeo?.dispose();
    this.frayedThreadMat?.dispose();
    this.pinHeadGeo?.dispose();
    this.pinShaftGeo?.dispose();
    this.pinHeadMat?.dispose();
    this.pinShaftMat?.dispose();
    this.brushRingMat?.dispose();
    this.cutPreviewGeo?.dispose();
    this.cutPreviewMat?.dispose();
    this.compositeTex?.dispose();
    this.dressFormLinenTex?.dispose();
    this.contactShadowTex?.dispose();

    for (const entry of this.garmentLayerMaterials.values()) {
      entry.outer.dispose();
      entry.inner.dispose();
    }
    this.garmentLayerMaterials.clear();
    this.windLineMat?.dispose();
    this.windConeMat?.dispose();

    for (const maps of this.fabricTextureCache.values()) {
      maps.albedo.dispose();
      maps.bump.dispose();
      maps.normal.dispose();
      maps.roughnessMap.dispose();
    }
    this.fabricTextureCache.clear();

    for (const fl of this.activeFeatureLines) {
      fl.line.geometry.dispose();
      (fl.line.material as THREE.Material).dispose();
    }
    this.activeFeatureLines.length = 0;
    this.transformGizmoGroup = null;
    this.gizmoMoveGroup = null;
    this.gizmoScaleGroup = null;
    this.gizmoRotateGroup = null;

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
