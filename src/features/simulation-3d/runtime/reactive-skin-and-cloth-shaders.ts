/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import {
  FLESH_FIELD_COLS,
  FLESH_FIELD_DOMAIN_STRIDE,
  FLESH_FIELD_ROWS,
  FLESH_FIELD_TEX_HEIGHT,
  FLESH_FIELD_TEX_WIDTH
} from './flesh-wave-pde-field';
import {
  MAX_COMPRESSION_BANDS,
  MAX_HEMODYNAMIC_STIMULI,
  MAX_TEAR_WINDOWS,
  MAX_TISSUE_WELLS,
  type ReactiveBiophysicsUniformPack
} from './reactive-biophysics-engine';

/**
 * Shared GPU uniform set for the Avatar Real-Flesh Soft-Body PDE Field, Circumferential
 * Compression, Max-Relax Continuum, Tear-Hole Hernia Bulge, Per-Pixel Smooth Normal
 * Reconstruction, Pre-Integrated Subsurface Scattering & Cutaneous Hemodynamic Shader.
 * Updating `.value` in place triggers ZERO shader recompiles or per-frame allocations.
 */
export interface ReactiveSkinUniforms {
  readonly uTissueCenters: { value: THREE.Vector4[] };
  readonly uTissueParams: { value: THREE.Vector4[] };
  readonly uFlushCenters: { value: THREE.Vector4[] };
  readonly uFlushParams: { value: THREE.Vector4[] };
  readonly uCompBandAxes: { value: THREE.Vector4[] };
  readonly uCompBandSpan: { value: THREE.Vector4[] };
  readonly uCompBandParams: { value: THREE.Vector4[] };
  readonly uTearWinCenters: { value: THREE.Vector4[] };
  readonly uTearWinParams: { value: THREE.Vector4[] };
  readonly uBodyStateParams: { value: THREE.Vector4 };
  readonly uFleshFieldMap: { value: THREE.DataTexture };
  readonly uFleshLegAxes: { value: THREE.Vector4 };
  readonly uFleshTorsoAndLegY: { value: THREE.Vector4 };
  readonly uFleshTorsoYAndScale: { value: THREE.Vector4 };
  readonly uReactiveEnabled: { value: number };
  lastFleshFieldTexVersion: number;
}

export function createReactiveSkinUniforms(): ReactiveSkinUniforms {
  const uTissueCenters: THREE.Vector4[] = [];
  const uTissueParams: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
    uTissueCenters.push(new THREE.Vector4(0, 0, 0, 0.045));
    uTissueParams.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const uFlushCenters: THREE.Vector4[] = [];
  const uFlushParams: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
    uFlushCenters.push(new THREE.Vector4(0, 0, 0, 0.05));
    uFlushParams.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const uCompBandAxes: THREE.Vector4[] = [];
  const uCompBandSpan: THREE.Vector4[] = [];
  const uCompBandParams: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
    uCompBandAxes.push(new THREE.Vector4(0, 0, 0.11, 0.022));
    uCompBandSpan.push(new THREE.Vector4(0, 0, 0, 0));
    uCompBandParams.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const uTearWinCenters: THREE.Vector4[] = [];
  const uTearWinParams: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
    uTearWinCenters.push(new THREE.Vector4(0, 0, 0, 0.04));
    uTearWinParams.push(new THREE.Vector4(0, 0, 0, 0));
  }

  const initialTexBuf = new Uint16Array(FLESH_FIELD_TEX_WIDTH * FLESH_FIELD_TEX_HEIGHT * 4);
  const fleshTex = new THREE.DataTexture(
    initialTexBuf,
    FLESH_FIELD_TEX_WIDTH,
    FLESH_FIELD_TEX_HEIGHT,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  );
  fleshTex.minFilter = THREE.LinearFilter;
  fleshTex.magFilter = THREE.LinearFilter;
  fleshTex.wrapS = THREE.ClampToEdgeWrapping;
  fleshTex.wrapT = THREE.ClampToEdgeWrapping;
  fleshTex.generateMipmaps = false;
  fleshTex.colorSpace = THREE.NoColorSpace;
  fleshTex.needsUpdate = true;

  return {
    uTissueCenters: { value: uTissueCenters },
    uTissueParams: { value: uTissueParams },
    uFlushCenters: { value: uFlushCenters },
    uFlushParams: { value: uFlushParams },
    uCompBandAxes: { value: uCompBandAxes },
    uCompBandSpan: { value: uCompBandSpan },
    uCompBandParams: { value: uCompBandParams },
    uTearWinCenters: { value: uTearWinCenters },
    uTearWinParams: { value: uTearWinParams },
    uBodyStateParams: { value: new THREE.Vector4(0, 1.68, 1.0, 1.15) },
    uFleshFieldMap: { value: fleshTex },
    uFleshLegAxes: { value: new THREE.Vector4(0.092, 0.0, -0.092, 0.0) },
    uFleshTorsoAndLegY: { value: new THREE.Vector4(0.0, 0.0, 0.08, 0.94) },
    uFleshTorsoYAndScale: { value: new THREE.Vector4(0.75, 1.44, 0.020, 0.0) },
    uReactiveEnabled: { value: 1.0 },
    lastFleshFieldTexVersion: -1
  };
}

export function syncReactiveSkinUniformsFromPack(
  uniforms: ReactiveSkinUniforms,
  pack: ReactiveBiophysicsUniformPack,
  enabled: boolean
): void {
  uniforms.uReactiveEnabled.value = enabled ? 1.0 : 0.0;
  const {
    tissueCenters,
    tissueParams,
    flushCenters,
    flushParams,
    compBandAxes,
    compBandSpan,
    compBandParams,
    tearWinCenters,
    tearWinParams,
    bodyStateParams,
    fleshFieldHalfFloatData,
    fleshFieldTexVersion,
    fleshLegAxes,
    fleshTorsoAndLegY,
    fleshTorsoYAndScale
  } = pack;

  uniforms.uBodyStateParams.value.set(
    bodyStateParams[0],
    bodyStateParams[1],
    bodyStateParams[2],
    bodyStateParams[3]
  );

  uniforms.uFleshLegAxes.value.set(
    fleshLegAxes[0],
    fleshLegAxes[1],
    fleshLegAxes[2],
    fleshLegAxes[3]
  );
  uniforms.uFleshTorsoAndLegY.value.set(
    fleshTorsoAndLegY[0],
    fleshTorsoAndLegY[1],
    fleshTorsoAndLegY[2],
    fleshTorsoAndLegY[3]
  );
  uniforms.uFleshTorsoYAndScale.value.set(
    fleshTorsoYAndScale[0],
    fleshTorsoYAndScale[1],
    fleshTorsoYAndScale[2],
    fleshTorsoYAndScale[3]
  );

  if (uniforms.lastFleshFieldTexVersion !== fleshFieldTexVersion) {
    const dst = uniforms.uFleshFieldMap.value.image.data as Uint16Array;
    if (dst && dst.length === fleshFieldHalfFloatData.length) {
      dst.set(fleshFieldHalfFloatData);
      uniforms.uFleshFieldMap.value.needsUpdate = true;
    }
    uniforms.lastFleshFieldTexVersion = fleshFieldTexVersion;
  }

  for (let i = 0; i < MAX_TISSUE_WELLS; i++) {
    const i4 = i * 4;
    uniforms.uTissueCenters.value[i].set(
      tissueCenters[i4],
      tissueCenters[i4 + 1],
      tissueCenters[i4 + 2],
      tissueCenters[i4 + 3]
    );
    uniforms.uTissueParams.value[i].set(
      tissueParams[i4],
      tissueParams[i4 + 1],
      tissueParams[i4 + 2],
      tissueParams[i4 + 3]
    );
  }
  for (let i = 0; i < MAX_HEMODYNAMIC_STIMULI; i++) {
    const i4 = i * 4;
    uniforms.uFlushCenters.value[i].set(
      flushCenters[i4],
      flushCenters[i4 + 1],
      flushCenters[i4 + 2],
      flushCenters[i4 + 3]
    );
    uniforms.uFlushParams.value[i].set(
      flushParams[i4],
      flushParams[i4 + 1],
      flushParams[i4 + 2],
      flushParams[i4 + 3]
    );
  }
  for (let i = 0; i < MAX_COMPRESSION_BANDS; i++) {
    const i4 = i * 4;
    uniforms.uCompBandAxes.value[i].set(
      compBandAxes[i4],
      compBandAxes[i4 + 1],
      compBandAxes[i4 + 2],
      compBandAxes[i4 + 3]
    );
    uniforms.uCompBandSpan.value[i].set(
      compBandSpan[i4],
      compBandSpan[i4 + 1],
      compBandSpan[i4 + 2],
      compBandSpan[i4 + 3]
    );
    uniforms.uCompBandParams.value[i].set(
      compBandParams[i4],
      compBandParams[i4 + 1],
      compBandParams[i4 + 2],
      compBandParams[i4 + 3]
    );
  }
  for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
    const i4 = i * 4;
    uniforms.uTearWinCenters.value[i].set(
      tearWinCenters[i4],
      tearWinCenters[i4 + 1],
      tearWinCenters[i4 + 2],
      tearWinCenters[i4 + 3]
    );
    uniforms.uTearWinParams.value[i].set(
      tearWinParams[i4],
      tearWinParams[i4 + 1],
      tearWinParams[i4 + 2],
      tearWinParams[i4 + 3]
    );
  }
}

/**
 * Shared GLSL snippet for C-infinity smooth anatomical compliance & bilinear 3-domain
 * Flesh-Wave PDE sampling (identical across Avatar Vertex, Avatar Fragment, and Cloth Vertex!).
 */
const SHARED_FLESH_FIELD_GLSL = `
      const float RB_TWO_PI = 6.28318530718;
      const float RB_PI = 3.14159265359;

      float rbGauss( float x, float c, float s ) {
        float d = ( x - c ) / s;
        return exp( -( d * d ) );
      }

      // Pure C-infinity smooth anatomical soft-tissue compliance (ZERO step cliffs!)
      float rbAnatomicalCompliance( float yNorm, float absX ) {
        float yn = clamp( yNorm, 0.0, 1.0 );
        float calfPad = 0.42 * rbGauss( yn, 0.215, 0.048 );
        float thighPad = 0.97 * rbGauss( yn, 0.415, 0.115 );
        float hipGlutePad = 1.0 * rbGauss( yn, 0.555, 0.090 );
        float waistPad = 0.72 * rbGauss( yn, 0.655, 0.068 );
        float bustMask = smoothstep( 0.24, 0.12, absX );
        float bustPad = 0.90 * rbGauss( yn, 0.735, 0.056 ) * bustMask;
        float armPad = 0.56 * rbGauss( yn, 0.735, 0.075 ) * smoothstep( 0.14, 0.22, absX );
        float rawPad = max( max( calfPad, thighPad ), max( max( hipGlutePad, waistPad ), max( bustPad, armPad ) ) );
        float kneeGuard = 1.0 - 0.54 * rbGauss( yn, 0.278, 0.032 );
        float ankleGuard = smoothstep( 0.10, 0.19, yn );
        float shoulderGuard = 1.0 - smoothstep( 0.76, 0.88, yn );
        return clamp( 0.16 + 0.84 * rawPad * kneeGuard * ankleGuard * shoulderGuard, 0.16, 1.0 );
      }

      // Seamless periodic-halo C1-smooth cubic-warped sampling inside one of the 3 anatomical domains
      vec4 rbSampleFleshDomain( sampler2D fieldMap, float domainIdx, float uAngle, float vNorm ) {
        float uWrap = fract( uAngle );
        // C1 Hermite fractional-texel warp eliminates piecewise-linear bilinear grid facets with 1 fetch!
        float colCoord = uWrap * ${FLESH_FIELD_COLS.toFixed(1)} - 0.5;
        float colF = fract( colCoord );
        float colSmooth = floor( colCoord ) + colF * colF * ( 3.0 - 2.0 * colF ) + 0.5;
        float rowCoord = clamp( vNorm, 0.0, 1.0 ) * ${(FLESH_FIELD_ROWS - 1).toFixed(1)};
        float rowF = fract( rowCoord );
        float rowSmooth = floor( rowCoord ) + rowF * rowF * ( 3.0 - 2.0 * rowF );
        float texU = ( domainIdx * ${FLESH_FIELD_DOMAIN_STRIDE.toFixed(1)} + 1.0 + colSmooth ) / ${FLESH_FIELD_TEX_WIDTH.toFixed(1)};
        float texV = ( 0.5 + rowSmooth ) / ${FLESH_FIELD_TEX_HEIGHT.toFixed(1)};
        return texture2D( fieldMap, vec2( texU, texV ) );
      }

      // Evaluates smooth normalized 3-domain Flesh-Wave PDE field at world point p:
      // returns vec4( inwardM, outwardM, creaseAO, warmth )
      vec4 rbSampleFleshField(
        sampler2D fieldMap,
        vec3 p,
        vec4 legAxes,
        vec4 torsoAndLegY,
        vec4 torsoYAndScale
      ) {
        if ( torsoYAndScale.w < 0.5 ) return vec4( 0.0 );
        float maxD = torsoYAndScale.z;
        float legYMin = torsoAndLegY.z;
        float legYMax = torsoAndLegY.w;
        float legSpan = max( 0.1, legYMax - legYMin );
        float torsoYMin = torsoYAndScale.x;
        float torsoYMax = torsoYAndScale.y;
        float torsoSpan = max( 0.1, torsoYMax - torsoYMin );

        float inSum = 0.0;
        float outSum = 0.0;
        float wSum = 0.0;
        float creaseSum = 0.0;
        float warmSum = 0.0;

        // Domain 0 (Left Leg) & Domain 1 (Right Leg): select by nearest live leg axis so catwalk crossover never clips!
        float rL = length( p.xz - legAxes.xy );
        float rR = length( p.xz - legAxes.zw );
        float wL = ( 1.0 - smoothstep( 0.115, 0.165, rL ) )
          * smoothstep( -0.022, 0.022, rR - rL )
          * smoothstep( legYMin, legYMin + 0.035, p.y )
          * ( 1.0 - smoothstep( legYMax - 0.065, legYMax, p.y ) );
        if ( wL > 0.0005 ) {
          float uA = ( atan( p.x - legAxes.x, p.z - legAxes.y ) + RB_PI ) / RB_TWO_PI;
          float vN = ( p.y - legYMin ) / legSpan;
          vec4 s = rbSampleFleshDomain( fieldMap, 0.0, uA, vN );
          inSum += s.r * maxD * wL;
          outSum += s.g * maxD * wL;
          wSum += wL;
          creaseSum = max( creaseSum, s.b * wL );
          warmSum = max( warmSum, s.a * wL );
        }

        float wR = ( 1.0 - smoothstep( 0.115, 0.165, rR ) )
          * smoothstep( -0.022, 0.022, rL - rR )
          * smoothstep( legYMin, legYMin + 0.035, p.y )
          * ( 1.0 - smoothstep( legYMax - 0.065, legYMax, p.y ) );
        if ( wR > 0.0005 ) {
          float uA = ( atan( p.x - legAxes.z, p.z - legAxes.w ) + RB_PI ) / RB_TWO_PI;
          float vN = ( p.y - legYMin ) / legSpan;
          vec4 s = rbSampleFleshDomain( fieldMap, 1.0, uA, vN );
          inSum += s.r * maxD * wR;
          outSum += s.g * maxD * wR;
          wSum += wR;
          creaseSum = max( creaseSum, s.b * wR );
          warmSum = max( warmSum, s.a * wR );
        }

        // Domain 2: Torso
        float rT = length( p.xz - torsoAndLegY.xy );
        float wT = ( 1.0 - smoothstep( 0.20, 0.27, abs( p.x - torsoAndLegY.x ) ) )
          * ( 1.0 - smoothstep( 0.22, 0.30, rT ) )
          * smoothstep( torsoYMin, torsoYMin + 0.055, p.y )
          * ( 1.0 - smoothstep( torsoYMax - 0.04, torsoYMax, p.y ) );
        if ( wT > 0.0005 ) {
          float uA = ( atan( p.x - torsoAndLegY.x, p.z - torsoAndLegY.y ) + RB_PI ) / RB_TWO_PI;
          float vN = ( p.y - torsoYMin ) / torsoSpan;
          vec4 s = rbSampleFleshDomain( fieldMap, 2.0, uA, vN );
          inSum += s.r * maxD * wT;
          outSum += s.g * maxD * wT;
          wSum += wT;
          creaseSum = max( creaseSum, s.b * wT );
          warmSum = max( warmSum, s.a * wT );
        }

        float normDiv = max( 1.0, wSum );
        return vec4( clamp( inSum / normDiv, 0.0, 0.019 ), clamp( outSum / normDiv, 0.0, 0.017 ), clamp( creaseSum, 0.0, 1.0 ), clamp( warmSum, 0.0, 1.0 ) );
      }
`;

/**
 * Patches an avatar `MeshPhysicalMaterial` via `onBeforeCompile` with:
 * 1. Continuous 2D Viscoelastic Flesh-Wave PDE vertex displacement (bilinear GPU atlas) +
 *    C-infinity smooth Max-Relax baseline + localized Boussinesq–Rayleigh interactive pokes.
 * 2. PER-PIXEL 3D tangent-gradient normal reconstruction inside `#include <normal_fragment_maps>`:
 *    zero triangle faceting, zero Mach-band ridges — butter-smooth real living flesh curvature!
 * 3. Pre-Integrated Subsurface Scattering (SSS) wrap illumination, warm dermal rim backscatter,
 *    and soft warm translucent crease shading right inside tight stocking cuffs & straps.
 */
export function installReactiveSkinShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: ReactiveSkinUniforms
): void {
  material.customProgramCacheKey = () => 'patroner-reactive-skin-v3-flesh-pde-sss';
  material.onBeforeCompile = shader => {
    shader.uniforms.uTissueCenters = uniforms.uTissueCenters;
    shader.uniforms.uTissueParams = uniforms.uTissueParams;
    shader.uniforms.uFlushCenters = uniforms.uFlushCenters;
    shader.uniforms.uFlushParams = uniforms.uFlushParams;
    shader.uniforms.uCompBandAxes = uniforms.uCompBandAxes;
    shader.uniforms.uCompBandSpan = uniforms.uCompBandSpan;
    shader.uniforms.uCompBandParams = uniforms.uCompBandParams;
    shader.uniforms.uTearWinCenters = uniforms.uTearWinCenters;
    shader.uniforms.uTearWinParams = uniforms.uTearWinParams;
    shader.uniforms.uBodyStateParams = uniforms.uBodyStateParams;
    shader.uniforms.uFleshFieldMap = uniforms.uFleshFieldMap;
    shader.uniforms.uFleshLegAxes = uniforms.uFleshLegAxes;
    shader.uniforms.uFleshTorsoAndLegY = uniforms.uFleshTorsoAndLegY;
    shader.uniforms.uFleshTorsoYAndScale = uniforms.uFleshTorsoYAndScale;
    shader.uniforms.uReactiveEnabled = uniforms.uReactiveEnabled;
    material.userData.reactiveSkinShader = shader;

    // 1. Vertex shader declarations
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec4 uTissueCenters[${MAX_TISSUE_WELLS}];
      uniform vec4 uTissueParams[${MAX_TISSUE_WELLS}];
      uniform vec4 uCompBandAxes[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uCompBandSpan[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uCompBandParams[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uTearWinCenters[${MAX_TEAR_WINDOWS}];
      uniform vec4 uTearWinParams[${MAX_TEAR_WINDOWS}];
      uniform vec4 uBodyStateParams;
      uniform sampler2D uFleshFieldMap;
      uniform vec4 uFleshLegAxes;
      uniform vec4 uFleshTorsoAndLegY;
      uniform vec4 uFleshTorsoYAndScale;
      uniform float uReactiveEnabled;
      varying vec3 vRbWorldPos;
      varying vec3 vRbRestWorldPos;
      varying vec3 vRbRestWorldNormal;
      varying float vRbIndentDepth;
      varying float vRbCreaseShadow;
      varying float vRbBulgeTension;
      varying float vRbFieldWarmth;

      ${SHARED_FLESH_FIELD_GLSL}

      vec3 rbEvalBand( vec3 p, vec4 ax, vec4 sp, vec4 pr ) {
        float radHoriz = length( p.xz - ax.xy );
        float capR = max( 0.04, ax.z );
        float latFade = 1.0 - smoothstep( capR * 0.88, capR * 1.48, radHoriz );
        if ( latFade <= 0.0001 ) return vec3( 0.0 );

        float sideGuard = 1.0;
        if ( sp.z > 0.5 && abs( ax.x ) > 0.03 ) {
          float sameSide = ax.x > 0.0 ? p.x : -p.x;
          sideGuard = smoothstep( -0.028, 0.008, sameSide );
          if ( sideGuard <= 0.0001 ) return vec3( 0.0 );
        }

        float cuffY = sp.x;
        float botY = sp.y;
        float dy = p.y - cuffY;
        float w = max( 0.018, ax.w );
        float pinchEnv = exp( -( dy * dy ) / ( w * w ) );
        float pinchDisp = pr.x * pinchEnv;

        float sleeveMask = 0.0;
        if ( pr.y > 0.00001 && cuffY - botY > 0.02 ) {
          float topRamp = smoothstep( w * 0.35, -w * 1.15, dy );
          float botRamp = smoothstep( botY - 0.028, botY + 0.048, p.y );
          sleeveMask = topRamp * botRamp;
        }
        float sleeveDisp = pr.y * sleeveMask;

        float bulgeDisp = 0.0;
        if ( dy > 0.0 && pr.z > 0.00001 ) {
          float u = dy / ( w * 1.85 );
          if ( u < 5.5 ) {
            bulgeDisp = pr.z * ( 2.55 * u * exp( -u * 0.96 - 0.12 * u * u ) );
          }
        }
        if ( sp.z < 0.5 && p.y < botY && pr.z > 0.00001 ) {
          float uBot = ( botY - p.y ) / ( w * 1.85 );
          if ( uBot < 4.5 ) {
            bulgeDisp += pr.z * 0.38 * ( 2.55 * uBot * exp( -uBot * 1.05 - 0.12 * uBot * uBot ) );
          }
        }

        float mask = latFade * sideGuard;
        float dispIn = ( pinchDisp + sleeveDisp - bulgeDisp ) * mask;
        float cov = clamp( max( pinchEnv, sleeveMask ), 0.0, 1.0 ) * mask;
        float creaseU = ( dy - w * 0.22 ) / ( w * 0.72 );
        float creaseF = exp( -( creaseU * creaseU ) ) * clamp( ( pr.x + pr.z ) / 0.018, 0.0, 1.0 ) * mask;
        return vec3( dispIn, cov, creaseF );
      }

      vec4 rbEvalVertexContinuum( vec3 p ) {
        float tearMask = 0.0;
        float tearOut = 0.0;
        for ( int tw = 0; tw < ${MAX_TEAR_WINDOWS}; tw++ ) {
          vec4 twp = uTearWinParams[tw];
          if ( twp.y < 0.5 || twp.x <= 0.00001 ) continue;
          vec4 twc = uTearWinCenters[tw];
          float u = length( p - twc.xyz ) / max( 0.015, twc.w );
          if ( u < 2.2 ) {
            float g = exp( -u * u * 1.45 );
            float twWeight = clamp( twp.x / 0.0035, 0.0, 1.0 );
            tearMask = max( tearMask, g * twWeight );
            tearOut += twp.x * g;
          }
        }

        // Primary: smooth 2D Viscoelastic Flesh-Wave PDE Field (bilinear atlas)
        vec4 fSample = rbSampleFleshField(
          uFleshFieldMap,
          p,
          uFleshLegAxes,
          uFleshTorsoAndLegY,
          uFleshTorsoYAndScale
        );
        float fieldDisp = fSample.x - fSample.y;
        float squeezeCov = clamp( fSample.x / 0.0032, 0.0, 1.0 );
        float creaseSum = fSample.z;
        float fieldWarm = fSample.w;

        // Legacy band fallback when non-PDE callers drive bands directly
        float bandDisp = 0.0;
        if ( uFleshTorsoYAndScale.w < 0.5 ) {
          for ( int b = 0; b < ${MAX_COMPRESSION_BANDS}; b++ ) {
            vec4 sp = uCompBandSpan[b];
            if ( sp.w < 0.5 ) continue;
            vec3 res = rbEvalBand( p, uCompBandAxes[b], sp, uCompBandParams[b] );
            float effD = res.x > 0.0 ? res.x * ( 1.0 - tearMask * 0.92 ) : res.x;
            bandDisp += effD;
            squeezeCov = max( squeezeCov, res.y * ( 1.0 - tearMask * 0.85 ) );
            creaseSum = max( creaseSum, res.z * ( 1.0 - tearMask * 0.85 ) );
          }
        }

        // Smooth C-infinity bare Max-Relax baseline (ZERO step cliffs!)
        float relaxDisp = 0.0;
        float maxRelax = uBodyStateParams.z;
        if ( maxRelax > 0.01 ) {
          float yNorm = ( p.y - uBodyStateParams.x ) / max( 0.5, uBodyStateParams.y );
          float envLow = smoothstep( 0.22, 0.38, yNorm );
          float envHigh = 1.0 - smoothstep( 0.75, 0.88, yNorm );
          float vertEnv = envLow * envHigh;
          if ( vertEnv > 0.0005 ) {
            float comp = rbAnatomicalCompliance( yNorm, abs( p.x ) );
            float softW = smoothstep( 0.22, 0.96, comp ) * vertEnv;
            float unconstrained = clamp( 1.0 - squeezeCov * 1.15, 0.0, 1.0 );
            relaxDisp = -0.0022 * maxRelax * softW * unconstrained;
          }
        }

        float effTearOut = uFleshTorsoYAndScale.w > 0.5 ? tearOut * 0.35 : tearOut;
        float totalIn = fieldDisp + bandDisp + relaxDisp - effTearOut;
        float outwardBulge = max( 0.0, fSample.y ) + max( 0.0, -bandDisp ) + effTearOut;
        return vec4( totalIn, creaseSum, outwardBulge, fieldWarm );
      }
      `
    );

    // 2. Smooth vertex displacement (keep vertex normal silky un-banded; exact per-pixel normal
    //    reconstruction happens in the fragment shader!)
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 rbWorldPos4 = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        rbWorldPos4 = batchingMatrix * rbWorldPos4;
      #endif
      #ifdef USE_INSTANCING
        rbWorldPos4 = instanceMatrix * rbWorldPos4;
      #endif
      rbWorldPos4 = modelMatrix * rbWorldPos4;

      vec3 rbWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
      vec3 rbRestWorldP = rbWorldPos4.xyz;
      float rbTotalDisp = 0.0;
      float rbCoreIndent = 0.0;
      float rbCrease = 0.0;
      float rbBulge = 0.0;
      float rbWarmth = 0.0;

      if ( uReactiveEnabled > 0.5 ) {
        vec4 cont0 = rbEvalVertexContinuum( rbRestWorldP );
        rbTotalDisp += cont0.x;
        rbCrease = cont0.y;
        rbBulge = cont0.z;
        rbWarmth = cont0.w;
        if ( cont0.x > 0.0 ) {
          rbCoreIndent += cont0.x;
        }

        // Interactive Boussinesq–Rayleigh user poke wells (slots 0..5)
        float pokeGain = uFleshTorsoYAndScale.w > 0.5 ? 0.55 : 1.0;
        for ( int k = 0; k < ${MAX_TISSUE_WELLS}; k++ ) {
          vec4 tp = uTissueParams[k];
          if ( tp.z < 0.5 || abs( tp.x ) < 0.00005 ) continue;
          vec4 tc = uTissueCenters[k];
          float rad = max( 0.015, tc.w );
          vec3 diff = rbRestWorldP - tc.xyz;
          float u2 = dot( diff, diff ) / ( rad * rad );
          if ( u2 < 8.0 ) {
            float cBulge = clamp( tp.y * 2.45, 0.38, 1.08 );
            float kernel = ( 1.0 - cBulge * u2 ) * exp( -u2 * 1.12 );
            float u = sqrt( max( 0.00001, u2 ) );
            float ripple = 0.0;
            if ( tp.w > 0.01 && u > 0.45 ) {
              ripple = sin( u * 4.4 - tp.w ) * exp( -u * 1.05 ) * 0.14 * exp( -tp.w * 0.12 );
            }
            float disp = tp.x * ( kernel + ripple ) * pokeGain;
            rbTotalDisp += disp;
            if ( disp > 0.0 ) rbCoreIndent += disp;
          }
        }
      }

      rbTotalDisp = clamp( rbTotalDisp, -0.016, 0.018 );
      rbWorldPos4.xyz -= rbWorldNormal * rbTotalDisp;

      vRbRestWorldPos = rbRestWorldP;
      vRbRestWorldNormal = rbWorldNormal;
      vRbWorldPos = rbWorldPos4.xyz;
      vRbIndentDepth = clamp( rbCoreIndent, 0.0, 0.022 );
      vRbCreaseShadow = clamp( rbCrease, 0.0, 1.1 );
      vRbBulgeTension = clamp( rbBulge * 75.0, 0.0, 1.0 );
      vRbFieldWarmth = clamp( rbWarmth, 0.0, 1.0 );

      vec4 mvPosition = viewMatrix * rbWorldPos4;
      gl_Position = projectionMatrix * mvPosition;
      `
    );

    // 3. Fragment shader declarations + shared bilinear Flesh-Wave sampler for PER-PIXEL normal reconstruction!
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec4 uFlushCenters[${MAX_HEMODYNAMIC_STIMULI}];
      uniform vec4 uFlushParams[${MAX_HEMODYNAMIC_STIMULI}];
      uniform vec4 uTissueCenters[${MAX_TISSUE_WELLS}];
      uniform vec4 uTissueParams[${MAX_TISSUE_WELLS}];
      uniform sampler2D uFleshFieldMap;
      uniform vec4 uFleshLegAxes;
      uniform vec4 uFleshTorsoAndLegY;
      uniform vec4 uFleshTorsoYAndScale;
      uniform float uReactiveEnabled;
      varying vec3 vRbWorldPos;
      varying vec3 vRbRestWorldPos;
      varying vec3 vRbRestWorldNormal;
      varying float vRbIndentDepth;
      varying float vRbCreaseShadow;
      varying float vRbBulgeTension;
      varying float vRbFieldWarmth;

      ${SHARED_FLESH_FIELD_GLSL}

      // Per-pixel smooth signed displacement height [m] for sub-pixel normal reconstruction
      float rbEvalPixelDispM( vec3 p ) {
        vec4 f = rbSampleFleshField(
          uFleshFieldMap,
          p,
          uFleshLegAxes,
          uFleshTorsoAndLegY,
          uFleshTorsoYAndScale
        );
        float d = f.x - f.y;
        float pokeGain = uFleshTorsoYAndScale.w > 0.5 ? 0.55 : 1.0;
        for ( int k = 0; k < 6; k++ ) {
          vec4 tp = uTissueParams[k];
          if ( tp.z < 0.5 || abs( tp.x ) < 0.00005 ) continue;
          vec4 tc = uTissueCenters[k];
          float rad = max( 0.015, tc.w );
          vec3 diff = p - tc.xyz;
          float u2 = dot( diff, diff ) / ( rad * rad );
          if ( u2 < 6.5 ) {
            float cBulge = clamp( tp.y * 2.45, 0.38, 1.08 );
            float kernel = ( 1.0 - cBulge * u2 ) * exp( -u2 * 1.12 );
            d += tp.x * kernel * pokeGain;
          }
        }
        return d;
      }
      `
    );

    // 4. PER-PIXEL 3D Tangent-Gradient Normal Reconstruction!
    //    Replaces faceted triangle-interpolated vertex tilts with silky infinite-resolution
    //    sub-pixel organic flesh curvature!
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      if ( uReactiveEnabled > 0.5 && ( uFleshTorsoYAndScale.w > 0.5 || vRbIndentDepth > 0.0002 || vRbBulgeTension > 0.02 ) ) {
        vec3 rbNw = normalize( vRbRestWorldNormal );
        vec3 rbUpRef = abs( rbNw.y ) < 0.94 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 );
        vec3 rbTy = normalize( rbUpRef - rbNw * dot( rbUpRef, rbNw ) );
        vec3 rbTh = normalize( cross( rbTy, rbNw ) );
        float rbEps = 0.0145;
        float hUp = rbEvalPixelDispM( vRbRestWorldPos + rbTy * rbEps );
        float hDn = rbEvalPixelDispM( vRbRestWorldPos - rbTy * rbEps );
        float hRt = rbEvalPixelDispM( vRbRestWorldPos + rbTh * rbEps );
        float hLt = rbEvalPixelDispM( vRbRestWorldPos - rbTh * rbEps );
        float dHdY = clamp( ( hUp - hDn ) / ( 2.0 * rbEps ), -0.52, 0.52 );
        float dHdH = clamp( ( hRt - hLt ) / ( 2.0 * rbEps ), -0.52, 0.52 );
        // Exact first-order surface normal tilt for displaced surface P' = P - h * N
        vec3 rbTiltWorld = rbTy * ( dHdY * 0.48 ) + rbTh * ( dHdH * 0.48 );
        vec3 rbTiltView = ( viewMatrix * vec4( rbTiltWorld, 0.0 ) ).xyz;
        normal = normalize( normal + rbTiltView );
      }
      `
    );

    // 5. Hemodynamic Beer-Lambert skin flush + soft warm translucent dermal crease occlusion
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float rbErythema = 0.0;
      float rbBlanch = 0.0;
      float rbBandShadow = 0.0;
      if ( uReactiveEnabled > 0.5 ) {
        vec4 fPx = rbSampleFleshField(
          uFleshFieldMap,
          vRbRestWorldPos,
          uFleshLegAxes,
          uFleshTorsoAndLegY,
          uFleshTorsoYAndScale
        );
        for ( int k = 0; k < ${MAX_HEMODYNAMIC_STIMULI}; k++ ) {
          vec4 fp = uFlushParams[k];
          if ( fp.w < 0.5 || ( fp.x < 0.003 && fp.y < 0.003 ) ) continue;
          vec4 fc = uFlushCenters[k];
          float rad = max( 0.018, fc.w );
          vec3 d = vRbWorldPos - fc.xyz;
          float u2 = dot( d, d ) / ( rad * rad );
          if ( u2 < 6.5 ) {
            float halo = exp( -u2 * 0.82 );
            float core = exp( -u2 * 2.15 );
            rbErythema = min( 1.0, rbErythema + fp.x * halo );
            rbBlanch = min( 0.72, rbBlanch + fp.y * core );
            rbBandShadow = min( 0.45, rbBandShadow + fp.z * core * fp.x );
          }
        }
        // Subtle physiological hyperemic warmth ONLY along tight compressed rims & pokes
        float pxCrease = max( fPx.z, vRbCreaseShadow );
        float pxWarm = max( fPx.w, vRbFieldWarmth );
        float cuffWarmth = clamp( pxWarm * 0.22 + pxCrease * 0.08, 0.0, 0.16 );
        rbErythema = min( 1.0, rbErythema + cuffWarmth );
        float effEry = clamp( rbErythema, 0.0, 1.0 );

        // Stage 1: Acute capillary compression blanching
        if ( rbBlanch > 0.005 ) {
          vec3 blanched = diffuseColor.rgb * vec3( 1.045, 1.04, 1.025 ) + vec3( 0.024, 0.022, 0.020 );
          diffuseColor.rgb = mix( diffuseColor.rgb, blanched, rbBlanch * 0.34 );
        }

        // Stage 2: Linear-space Beer-Lambert oxygenated-hemoglobin vasodilatory erythema
        if ( effEry > 0.004 ) {
          vec3 absorbed = diffuseColor.rgb * vec3( 1.08, 0.62, 0.58 );
          vec3 roseFlush = mix( absorbed, vec3( 0.52, 0.14, 0.12 ), 0.20 );
          diffuseColor.rgb = mix( diffuseColor.rgb, roseFlush, clamp( effEry * 0.54, 0.0, 0.62 ) );
        }

        // Stage 3: Delicate translucent subsurface crease occlusion ONLY inside tight cuff/strap folds
        float pxIndent = max( fPx.x, vRbIndentDepth );
        float creaseAO = clamp( pxIndent * 9.5 + pxCrease * 0.12 + rbBandShadow * 0.10, 0.0, 0.17 );
        diffuseColor.rgb *= ( 1.0 - creaseAO * vec3( 0.34, 0.66, 0.80 ) );
      }
      `
    );

    // 6. Taut living-skin specular sheen on smooth compressed & overhanging flesh pillows
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if ( uReactiveEnabled > 0.5 && ( vRbIndentDepth > 0.0005 || vRbBulgeTension > 0.03 ) ) {
        float tautGloss = clamp( vRbIndentDepth * 12.0 + vRbBulgeTension * 0.18, 0.0, 0.24 );
        roughnessFactor *= ( 1.0 - tautGloss );
      }
      `
    );

    // 7. Filament-Grade Pre-Integrated Subsurface Scattering (SSS) & Epidermal Velvet Backscatter!
    //    Warms the shadow terminator on curved soft flesh (thighs, hips, overhanging rolls, bust)
    //    so skin looks genuinely translucent, plush, and living instead of chalky clay!
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      if ( uReactiveEnabled > 0.5 ) {
        float sssNdv = clamp( dot( normal, geometryViewDir ), 0.0, 1.0 );
        float sssRim = pow( 1.0 - sssNdv, 2.7 ) * 0.14;
        float dirLum = dot( reflectedLight.directDiffuse, vec3( 0.299, 0.587, 0.114 ) );
        // Soft bell curve peaking along the warm dermal shadow terminator
        float termBell = smoothstep( 0.01, 0.24, dirLum ) * ( 1.0 - smoothstep( 0.22, 0.72, dirLum ) );
        vec3 sssWarm = diffuseColor.rgb * vec3( 1.28, 0.44, 0.28 );
        reflectedLight.directDiffuse += sssWarm * ( termBell * 0.16 + vRbBulgeTension * 0.08 );
        reflectedLight.indirectDiffuse += sssWarm * sssRim;
      }
      `
    );
  };
  material.needsUpdate = true;
}

/**
 * Creates a synchronized shadow-map `MeshDepthMaterial` that runs the EXACT same soft-body
 * vertex displacement as `installReactiveSkinShader`! Prevents undisplaced shadow geometry
 * from casting polygonal low-poly self-shadow patches onto displaced thighs, hips, and waist.
 */
export function createReactiveSkinDepthMaterial(
  uniforms: ReactiveSkinUniforms
): THREE.MeshDepthMaterial {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking
  });
  depthMat.customProgramCacheKey = () => 'patroner-reactive-skin-depth-v1';
  depthMat.onBeforeCompile = shader => {
    shader.uniforms.uTissueCenters = uniforms.uTissueCenters;
    shader.uniforms.uTissueParams = uniforms.uTissueParams;
    shader.uniforms.uBodyStateParams = uniforms.uBodyStateParams;
    shader.uniforms.uFleshFieldMap = uniforms.uFleshFieldMap;
    shader.uniforms.uFleshLegAxes = uniforms.uFleshLegAxes;
    shader.uniforms.uFleshTorsoAndLegY = uniforms.uFleshTorsoAndLegY;
    shader.uniforms.uFleshTorsoYAndScale = uniforms.uFleshTorsoYAndScale;
    shader.uniforms.uReactiveEnabled = uniforms.uReactiveEnabled;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec4 uTissueCenters[${MAX_TISSUE_WELLS}];
      uniform vec4 uTissueParams[${MAX_TISSUE_WELLS}];
      uniform vec4 uBodyStateParams;
      uniform sampler2D uFleshFieldMap;
      uniform vec4 uFleshLegAxes;
      uniform vec4 uFleshTorsoAndLegY;
      uniform vec4 uFleshTorsoYAndScale;
      uniform float uReactiveEnabled;

      ${SHARED_FLESH_FIELD_GLSL}
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 rbDepthWorld4 = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        rbDepthWorld4 = batchingMatrix * rbDepthWorld4;
      #endif
      #ifdef USE_INSTANCING
        rbDepthWorld4 = instanceMatrix * rbDepthWorld4;
      #endif
      rbDepthWorld4 = modelMatrix * rbDepthWorld4;

      if ( uReactiveEnabled > 0.5 ) {
        vec3 rbDepthP = rbDepthWorld4.xyz;
        vec3 rbDepthN = normalize( mat3( modelMatrix ) * objectNormal );
        vec4 fS = rbSampleFleshField(
          uFleshFieldMap,
          rbDepthP,
          uFleshLegAxes,
          uFleshTorsoAndLegY,
          uFleshTorsoYAndScale
        );
        float dIn = fS.x - fS.y;
        float sqCov = clamp( fS.x / 0.0032, 0.0, 1.0 );
        float maxR = uBodyStateParams.z;
        if ( maxR > 0.01 ) {
          float yNorm = ( rbDepthP.y - uBodyStateParams.x ) / max( 0.5, uBodyStateParams.y );
          float vEnv = smoothstep( 0.22, 0.38, yNorm ) * ( 1.0 - smoothstep( 0.75, 0.88, yNorm ) );
          if ( vEnv > 0.0005 ) {
            float comp = rbAnatomicalCompliance( yNorm, abs( rbDepthP.x ) );
            dIn += -0.0022 * maxR * smoothstep( 0.22, 0.96, comp ) * vEnv * clamp( 1.0 - sqCov * 1.15, 0.0, 1.0 );
          }
        }
        float pokeG = uFleshTorsoYAndScale.w > 0.5 ? 0.55 : 1.0;
        for ( int k = 0; k < 6; k++ ) {
          vec4 tp = uTissueParams[k];
          if ( tp.z < 0.5 || abs( tp.x ) < 0.00005 ) continue;
          vec4 tc = uTissueCenters[k];
          float rad = max( 0.015, tc.w );
          vec3 diff = rbDepthP - tc.xyz;
          float u2 = dot( diff, diff ) / ( rad * rad );
          if ( u2 < 6.5 ) {
            float cBulge = clamp( tp.y * 2.45, 0.38, 1.08 );
            dIn += tp.x * ( 1.0 - cBulge * u2 ) * exp( -u2 * 1.12 ) * pokeG;
          }
        }
        rbDepthWorld4.xyz -= rbDepthN * clamp( dIn, -0.016, 0.018 );
      }

      vec4 mvPosition = viewMatrix * rbDepthWorld4;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  return depthMat;
}

/**
 * Shared GPU uniforms for Continuum Fabric Tension Optics, Grazing-Angle Fresnel Beer-Lambert
 * Sheer Hosiery Transmission, Anisotropic Silk Micro-Sheen & Procedural Knit Ladder-Run Shading.
 */
export interface FabricTensionUniforms {
  /** Beer-Lambert strain-sheer optical thinning sensitivity (0.15 heavy wool/denim .. 1.05 sheer hosiery) */
  readonly uTensionSheerGain: { value: number };
  /** Warm dermal skin bleed tint shown subtly through ultra-stretched yarn pores */
  readonly uSkinUnderTint: { value: THREE.Color };
  /** Master enable flag (1 = active) */
  readonly uTensionOpticsEnabled: { value: number };
}

export function createFabricTensionUniforms(): FabricTensionUniforms {
  return {
    uTensionSheerGain: { value: 0.45 },
    uSkinUnderTint: { value: new THREE.Color('#C89578') },
    uTensionOpticsEnabled: { value: 1.0 }
  };
}

/**
 * Patches a garment `MeshPhysicalMaterial` via `onBeforeCompile` to render:
 * 1. Bidirectional 1:1 Conformal GPU Cloth-Flesh Coupling sampling the EXACT same `uFleshFieldMap`
 *    bilinear PDE atlas as the avatar skin shader (zero air gap, zero poke-through, zero BVH spikes!).
 * 2. Filament-Grade Grazing-Angle Fresnel Beer-Lambert Sheer Hosiery Transmission + Subtle
 *    Anisotropic Silk Micro-Sheen along stretched leg contours.
 * 3. Continuum Beer-Lambert Strain-Sheer & Procedural Dropped-Stitch Knit Ladder Runs.
 */
export function installFabricTensionAndLadderShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: FabricTensionUniforms,
  cacheTag = 'outer',
  skinUniforms?: ReactiveSkinUniforms
): void {
  const hasSkinSync = Boolean(skinUniforms);
  material.customProgramCacheKey = () =>
    `patroner-fabric-tension-ladder-v5-flesh-pde-${hasSkinSync ? 'sync' : 'nosync'}-${cacheTag}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uTensionSheerGain = uniforms.uTensionSheerGain;
    shader.uniforms.uSkinUnderTint = uniforms.uSkinUnderTint;
    shader.uniforms.uTensionOpticsEnabled = uniforms.uTensionOpticsEnabled;
    if (skinUniforms) {
      shader.uniforms.uCompBandAxes = skinUniforms.uCompBandAxes;
      shader.uniforms.uCompBandSpan = skinUniforms.uCompBandSpan;
      shader.uniforms.uCompBandParams = skinUniforms.uCompBandParams;
      shader.uniforms.uTearWinCenters = skinUniforms.uTearWinCenters;
      shader.uniforms.uTearWinParams = skinUniforms.uTearWinParams;
      shader.uniforms.uBodyStateParams = skinUniforms.uBodyStateParams;
      shader.uniforms.uFleshFieldMap = skinUniforms.uFleshFieldMap;
      shader.uniforms.uFleshLegAxes = skinUniforms.uFleshLegAxes;
      shader.uniforms.uFleshTorsoAndLegY = skinUniforms.uFleshTorsoAndLegY;
      shader.uniforms.uFleshTorsoYAndScale = skinUniforms.uFleshTorsoYAndScale;
      shader.uniforms.uReactiveEnabled = skinUniforms.uReactiveEnabled;
    }
    material.userData.fabricTensionShader = shader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec4 aFabricTension;
      varying vec4 vFabricTension;
      varying vec2 vFabricTensionUv;
      varying vec3 vFtViewNormal;
      varying vec3 vFtViewDir;
      ${
        hasSkinSync
          ? `
      uniform vec4 uCompBandAxes[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uCompBandSpan[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uCompBandParams[${MAX_COMPRESSION_BANDS}];
      uniform vec4 uTearWinCenters[${MAX_TEAR_WINDOWS}];
      uniform vec4 uTearWinParams[${MAX_TEAR_WINDOWS}];
      uniform vec4 uBodyStateParams;
      uniform sampler2D uFleshFieldMap;
      uniform vec4 uFleshLegAxes;
      uniform vec4 uFleshTorsoAndLegY;
      uniform vec4 uFleshTorsoYAndScale;
      uniform float uReactiveEnabled;

      ${SHARED_FLESH_FIELD_GLSL}

      // Bidirectional conformal 1:1 GPU cloth-flesh coupling reading the EXACT same smooth
      // 2D Viscoelastic Flesh-Wave PDE atlas as the avatar skin shader!
      vec3 ftEvalClothSqueezeOffset( vec3 p, vec3 worldN ) {
        if ( uReactiveEnabled < 0.5 ) return vec3( 0.0 );

        vec3 totalOffset = vec3( 0.0 );
        float squeezeCov = 0.0;
        float outwardBulgeSum = 0.0;

        // 1. Primary smooth Flesh-Wave PDE conformal coupling
        vec4 fSample = rbSampleFleshField(
          uFleshFieldMap,
          p,
          uFleshLegAxes,
          uFleshTorsoAndLegY,
          uFleshTorsoYAndScale
        );
        float fieldNetIn = fSample.x - fSample.y;
        squeezeCov = clamp( fSample.x / 0.0032, 0.0, 1.0 );
        if ( fieldNetIn > 0.0001 ) {
          // Pull tight stocking / strap cloth smoothly INWARD along anatomical radial axis into the squeezed groove,
          // keeping factor strictly < 1.0 (0.88x + 0.45mm normal clearance) so cloth NEVER sinks behind deformed skin!
          vec2 axisXZ = uFleshTorsoAndLegY.xy;
          if ( p.y < uFleshTorsoAndLegY.w - 0.02 ) {
            float dL = length( p.xz - uFleshLegAxes.xy );
            float dR = length( p.xz - uFleshLegAxes.zw );
            axisXZ = dL <= dR ? uFleshLegAxes.xy : uFleshLegAxes.zw;
          }
          vec2 radVec = p.xz - axisXZ;
          float radLen = length( radVec );
          if ( radLen > 0.008 ) {
            vec2 inDir = -radVec / radLen;
            float inwardM = fieldNetIn * 0.92;
            totalOffset.x += inDir.x * inwardM;
            totalOffset.z += inDir.y * inwardM;
          } else {
            totalOffset -= worldN * ( fieldNetIn * 0.90 );
          }
          totalOffset += worldN * 0.00035;
        } else if ( fieldNetIn < -0.0001 ) {
          // Overlying cloth lifts cleanly OVER overhanging flesh cushions & tear hernias
          outwardBulgeSum += -fieldNetIn * 1.05;
        }

        // 2. Legacy band fallback (inactive when PDE field mode is active)
        float tearMask = 0.0;
        for ( int tw = 0; tw < ${MAX_TEAR_WINDOWS}; tw++ ) {
          vec4 twp = uTearWinParams[tw];
          if ( twp.y < 0.5 || twp.x <= 0.00001 ) continue;
          vec4 twc = uTearWinCenters[tw];
          float u = length( p - twc.xyz ) / max( 0.015, twc.w );
          if ( u < 2.2 ) {
            float g = exp( -u * u * 1.45 );
            float twW = clamp( twp.x / 0.0035, 0.0, 1.0 );
            tearMask = max( tearMask, g * twW );
          }
        }
        if ( uFleshTorsoYAndScale.w < 0.5 ) {
          for ( int b = 0; b < ${MAX_COMPRESSION_BANDS}; b++ ) {
            vec4 sp = uCompBandSpan[b];
            if ( sp.w < 0.5 ) continue;
            vec4 ax = uCompBandAxes[b];
            vec4 pr = uCompBandParams[b];
            vec2 radVec = p.xz - ax.xy;
            float radHoriz = length( radVec );
            float capR = max( 0.04, ax.z );
            float latFade = 1.0 - smoothstep( capR * 0.88, capR * 1.48, radHoriz );
            if ( latFade <= 0.0001 || radHoriz < 0.005 ) continue;
            float sideGuard = 1.0;
            if ( sp.z > 0.5 && abs( ax.x ) > 0.03 ) {
              float sameSide = ax.x > 0.0 ? p.x : -p.x;
              sideGuard = smoothstep( -0.028, 0.008, sameSide );
              if ( sideGuard <= 0.0001 ) continue;
            }
            float cuffY = sp.x;
            float botY = sp.y;
            float dy = p.y - cuffY;
            float w = max( 0.018, ax.w );
            float pinchEnv = exp( -( dy * dy ) / ( w * w ) );
            float sleeveMask = 0.0;
            if ( pr.y > 0.00001 && cuffY - botY > 0.02 ) {
              float topRamp = smoothstep( w * 0.35, -w * 1.15, dy );
              float botRamp = smoothstep( botY - 0.028, botY + 0.048, p.y );
              sleeveMask = topRamp * botRamp;
            }
            float bulgeDisp = 0.0;
            if ( dy > 0.0 && pr.z > 0.00001 ) {
              float u = dy / ( w * 1.85 );
              if ( u < 5.5 ) {
                bulgeDisp = pr.z * ( 2.55 * u * exp( -u * 0.96 - 0.12 * u * u ) );
              }
            }
            float mask = latFade * sideGuard;
            squeezeCov = max( squeezeCov, clamp( max( pinchEnv, sleeveMask ), 0.0, 1.0 ) * mask * ( 1.0 - tearMask * 0.85 ) );
            float netBandIn = ( pr.x * pinchEnv + pr.y * sleeveMask - bulgeDisp ) * mask;
            if ( netBandIn > 0.0 ) {
              float inwardGain = sp.z > 0.5 ? 1.0 : 0.72;
              float inwardM = netBandIn * ( 1.0 - tearMask * 0.92 ) * inwardGain;
              vec2 inDir = -radVec / radHoriz;
              totalOffset.x += inDir.x * inwardM;
              totalOffset.z += inDir.y * inwardM;
            } else if ( netBandIn < -0.0001 ) {
              outwardBulgeSum += -netBandIn;
            }
          }
        }

        // 3. Match C-infinity smooth bare Max-Relax expansion on overlying torso/hip lingerie
        float maxRelax = uBodyStateParams.z;
        float relaxOutM = 0.0;
        if ( maxRelax > 0.01 ) {
          float yNorm = ( p.y - uBodyStateParams.x ) / max( 0.5, uBodyStateParams.y );
          float envLow = smoothstep( 0.22, 0.38, yNorm );
          float envHigh = 1.0 - smoothstep( 0.75, 0.88, yNorm );
          float vertEnv = envLow * envHigh;
          if ( vertEnv > 0.0005 ) {
            float comp = rbAnatomicalCompliance( yNorm, abs( p.x ) );
            float softW = smoothstep( 0.22, 0.96, comp ) * vertEnv;
            float unconstrained = clamp( 1.0 - squeezeCov * 1.15, 0.0, 1.0 );
            relaxOutM = 0.0024 * maxRelax * softW * unconstrained;
          }
        }
        float totalOut = clamp( outwardBulgeSum + relaxOutM, 0.0, 0.016 );
        if ( totalOut > 0.0001 ) {
          totalOffset += worldN * totalOut;
        }
        return totalOffset;
      }
      `
          : ''
      }
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vFabricTension = aFabricTension;
      #ifdef USE_UV
        vFabricTensionUv = uv;
      #else
        vFabricTensionUv = position.xy * 2.5;
      #endif
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      hasSkinSync
        ? `
      vec4 ftWorldPos4 = modelMatrix * vec4( transformed, 1.0 );
      vec3 ftWorldN = normalize( mat3( modelMatrix ) * objectNormal );
      ftWorldPos4.xyz += ftEvalClothSqueezeOffset( ftWorldPos4.xyz, ftWorldN );
      vec4 mvPosition = viewMatrix * ftWorldPos4;
      gl_Position = projectionMatrix * mvPosition;
      // Subtle clip-space depth bias allows 0mm flush second-skin garments with zero z-fighting or skin bleed
      gl_Position.z -= 0.00032 * gl_Position.w;
      vFtViewNormal = normalize( normalMatrix * objectNormal );
      vFtViewDir = normalize( -mvPosition.xyz );
      `
        : `#include <project_vertex>
      gl_Position.z -= 0.00032 * gl_Position.w;
      vFtViewNormal = normalize( normalMatrix * objectNormal );
      vFtViewDir = normalize( -mvPosition.xyz );
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTensionSheerGain;
      uniform vec3 uSkinUnderTint;
      uniform float uTensionOpticsEnabled;
      varying vec4 vFabricTension;
      varying vec2 vFabricTensionUv;
      varying vec3 vFtViewNormal;
      varying vec3 vFtViewDir;
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if ( uTensionOpticsEnabled > 0.5 ) {
        float strain = vFabricTension.x;
        float ladder = clamp( vFabricTension.y, 0.0, 1.0 );
        float opticalClass = vFabricTension.z;
        float topWeltBand = clamp( vFabricTension.w, 0.0, 1.0 );

        // 0. Per-Vertex Isolated Optical Shaders (Zero Cross-Layer Leakage!):
        //    opticalClass >= 0.80 -> Sakura-Rabbit Sheer Polyamide Nylon Hosiery
        //    0.30 <= opticalClass < 0.80 -> Velvety Couture Chantilly Stretch Lace (Zero Latex Glare!)
        //    opticalClass < 0.30 -> Standard Woven / Knit Textile
        bool isNylonHosiery = ( opticalClass >= 0.80 );
        bool isStretchLace = ( opticalClass >= 0.30 && opticalClass < 0.80 );
        if ( isNylonHosiery ) {
          vec3 fn = normalize( vFtViewNormal );
          vec3 fv = normalize( vFtViewDir );
          float ndv = clamp( abs( dot( fn, fv ) ), 0.05, 1.0 );
          // Exact world-height reinforced stay-up top welt band (ONLY top ~4cm of stocking cuff!)
          float weltBand = smoothstep( 0.08, 0.88, topWeltBand );
          float effBaseAlpha = mix( 0.36, 0.80, weltBand * 0.78 );
          float baseDens = -log( max( 0.06, 1.0 - effBaseAlpha ) );
          float strainThin = clamp( 1.0 - max( 0.0, strain ) * 0.62, 0.48, 1.0 );
          // True Beer-Lambert optical path length through 30D polyamide mesh: translucent skin center -> velvety jet-black silhouette
          float opticalDepth = baseDens * strainThin / pow( ndv, 1.46 );
          float fresnelAlpha = clamp( 1.0 - exp( -opticalDepth * 0.86 ), 0.24, 0.96 );
          float rimDarken = mix( 0.08, 0.90, pow( ndv, 0.96 ) );
          // Cool subtle anisotropic filament sheen corridor down front of thigh/shin (dimmed over matte stay-up welt)
          float cylRibbon = pow( ndv, 8.0 ) * ( 1.0 - abs( fn.x ) * 0.52 ) * ( 0.024 + max( 0.0, strain ) * 0.028 );
          float silkBand = exp( -pow( ( ndv - 0.58 ) / 0.17, 2.0 ) ) * ( 0.012 + max( 0.0, strain ) * 0.014 );
          vec3 nylonSheenTint = vec3( 0.82, 0.85, 0.96 );
          // Neutralize warm brown shift on sheer black nylon over warm skin
          vec3 coolBase = diffuseColor.rgb * vec3( 0.86, 0.88, 1.04 );
          diffuseColor.rgb = coolBase * rimDarken * ( 1.0 - weltBand * 0.28 ) + nylonSheenTint * ( cylRibbon + silkBand ) * ( 1.0 - weltBand * 0.62 );
          diffuseColor.a = fresnelAlpha;
        } else if ( isStretchLace ) {
          // Authentic matte-silk Chantilly floral stretch lace: delicate bobbinet tulle pores + raised opaque floral embroidery
          vec3 fn = normalize( vFtViewNormal );
          vec3 fv = normalize( vFtViewDir );
          float ndv = clamp( abs( dot( fn, fv ) ), 0.10, 1.0 );
          // Procedural multi-scale floral Chantilly filigree + hexagonal bobbinet tulle openwork
          vec2 luv = vFabricTensionUv * 26.0;
          vec2 cellF = fract( luv ) - 0.5;
          float rCell = length( cellF );
          float angCell = atan( cellF.y, cellF.x );
          // 6-petal Chantilly floral medallion + center eyelet + delicate vine tendrils
          float petalRing = abs( rCell - ( 0.24 + 0.095 * cos( angCell * 6.0 ) ) );
          float floralThread = smoothstep( 0.075, 0.018, petalRing ) + smoothstep( 0.10, 0.03, rCell ) * 0.72;
          // Secondary diagonal scalloped lace lattice
          float scallop = smoothstep( 0.86, 0.98, abs( sin( luv.x * 3.14159 + luv.y * 3.14159 ) ) )
                        + smoothstep( 0.86, 0.98, abs( sin( luv.x * 3.14159 - luv.y * 3.14159 ) ) );
          // Fine hexagonal bobbinet tulle micro-mesh in background pores
          vec2 muv = vFabricTensionUv * 150.0;
          float tulleMesh = smoothstep( 0.68, 0.96, max( abs( sin( muv.x + muv.y * 0.58 ) ), abs( sin( muv.x - muv.y * 0.58 ) ) ) );
          float laceSolid = clamp( max( floralThread, scallop * 0.65 ), 0.0, 1.0 );
          float laceDensity = clamp( 0.34 + tulleMesh * 0.20 + laceSolid * 0.54, 0.34, 0.96 );
          float edgeBoost = pow( 1.0 - ndv, 1.9 ) * 0.22;
          // Matte velvety embroidery contrast (slightly richer thread luminance, soft silhouette depth, zero glossy glare)
          float laceRimDark = mix( 0.52, 0.98, pow( ndv, 0.68 ) );
          diffuseColor.rgb = diffuseColor.rgb * laceRimDark * ( 0.88 + laceSolid * 0.24 );
          diffuseColor.a = clamp( laceDensity + edgeBoost, 0.38, 0.96 );
        }

        // 1. Continuum Beer-Lambert yarn-pore opening under uniaxial/biaxial tension
        float taut = clamp( ( strain - 0.045 ) / 0.36, 0.0, 1.0 );
        if ( taut > 0.005 ) {
          float sheerFactor = taut * clamp( uTensionSheerGain, 0.0, 1.25 );
          if ( diffuseColor.a < 0.95 ) {
            diffuseColor.a = max( 0.22, diffuseColor.a * ( 1.0 - sheerFactor * 0.26 ) );
          } else {
            diffuseColor.rgb = mix( diffuseColor.rgb, uSkinUnderTint, clamp( sheerFactor * 0.18, 0.0, 0.28 ) );
            diffuseColor.rgb += vec3( 0.032, 0.030, 0.028 ) * taut * 0.5;
          }
        }

        // 2. Compressed accordion fold micro-occlusion
        float compress = clamp( ( -strain - 0.025 ) / 0.22, 0.0, 1.0 );
        if ( compress > 0.005 ) {
          diffuseColor.rgb *= ( 1.0 - compress * 0.14 );
        }

        // 3. Procedural dropped-stitch knit ladder-run tracks with horizontal bridging cross-rungs
        if ( ladder > 0.04 ) {
          float rungWave = 0.5 + 0.5 * sin( vFabricTensionUv.y * 440.0 );
          float rungLine = smoothstep( 0.70, 0.94, rungWave );
          float gapMix = ladder * ( 1.0 - rungLine * 0.78 );
          diffuseColor.rgb = mix( diffuseColor.rgb, uSkinUnderTint * 0.96, clamp( gapMix * 0.78, 0.0, 0.85 ) );
          diffuseColor.rgb += vec3( 0.09, 0.085, 0.08 ) * ladder * rungLine * 0.55;
          if ( diffuseColor.a < 0.99 ) {
            diffuseColor.a = max( 0.16, diffuseColor.a * ( 1.0 - gapMix * 0.58 ) );
          }
        }
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if ( uTensionOpticsEnabled > 0.5 ) {
        float tautR = clamp( ( vFabricTension.x - 0.04 ) / 0.35, 0.0, 1.0 );
        roughnessFactor *= clamp( 1.0 - tautR * 0.22, 0.66, 1.0 );
      }
      `
    );
  };
  material.needsUpdate = true;
}
