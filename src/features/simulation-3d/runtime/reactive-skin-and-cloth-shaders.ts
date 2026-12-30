/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import {
  MAX_COMPRESSION_BANDS,
  MAX_HEMODYNAMIC_STIMULI,
  MAX_TEAR_WINDOWS,
  MAX_TISSUE_WELLS,
  type ReactiveBiophysicsUniformPack
} from './reactive-biophysics-engine';

/**
 * Shared GPU uniform set for the Avatar Reactive Soft-Body Tissue, Circumferential Compression,
 * Max-Relax Continuum, Tear-Hole Hernia Bulge & Cutaneous Hemodynamic Shader.
 * Updating `.value` arrays mutates uniforms in place with ZERO shader recompiles or allocations.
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
  readonly uReactiveEnabled: { value: number };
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
    uCompBandAxes.push(new THREE.Vector4(0, 0, 0.11, 0.018));
    uCompBandSpan.push(new THREE.Vector4(0, 0, 0, 0));
    uCompBandParams.push(new THREE.Vector4(0, 0, 0, 0));
  }
  const uTearWinCenters: THREE.Vector4[] = [];
  const uTearWinParams: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_TEAR_WINDOWS; i++) {
    uTearWinCenters.push(new THREE.Vector4(0, 0, 0, 0.04));
    uTearWinParams.push(new THREE.Vector4(0, 0, 0, 0));
  }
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
    uReactiveEnabled: { value: 1.0 }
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
    bodyStateParams
  } = pack;

  uniforms.uBodyStateParams.value.set(
    bodyStateParams[0],
    bodyStateParams[1],
    bodyStateParams[2],
    bodyStateParams[3]
  );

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
 * Patches an avatar `MeshPhysicalMaterial` via `onBeforeCompile` with:
 * 1. Exact world-space Max-Relax <-> Max-Squeeze soft-body continuum:
 *    - Bare soft regions relax gently outward into a natural supple contour.
 *    - Continuous 360° circumferential garment compression bands pinch deeply inward at the tight
 *      cuff, compress the covered limb sleeve, and push an incompressible volume-conserving flesh
 *      overhang cushion outward immediately above the rim with exact bent surface normals!
 *    - Tear-hole hernia windows release local sleeve compression and pillow bare flesh outward!
 *    - Interactive Neo-Hookean Boussinesq–Rayleigh jello pokes with surface ripple & normal tilt.
 * 2. Per-pixel hemodynamic skin shading + rich warm dermal fold-crease occlusion right under
 *    the overhanging stocking flesh roll + subtle hyperemic cuff warmth!
 */
export function installReactiveSkinShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: ReactiveSkinUniforms
): void {
  material.customProgramCacheKey = () => 'patroner-reactive-skin-v2-jello-squeeze';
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
    shader.uniforms.uReactiveEnabled = uniforms.uReactiveEnabled;
    material.userData.reactiveSkinShader = shader;

    // 1. Vertex shader declarations + shared GLSL helper matching CPU ReactiveBiophysicsEngine 1:1!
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
      uniform float uReactiveEnabled;
      varying vec3 vRbWorldPos;
      varying float vRbIndentDepth;
      varying float vRbCreaseShadow;
      varying float vRbBulgeTension;

      float rbAnatomicalCompliance( float yNorm, float absX ) {
        float yn = clamp( yNorm, 0.0, 1.0 );
        if ( yn < 0.21 ) return 0.22;
        if ( yn < 0.265 ) return 0.56;
        if ( yn < 0.315 ) {
          float t = abs( yn - 0.29 ) / 0.025;
          return 0.28 + 0.32 * clamp( t, 0.0, 1.0 );
        }
        if ( yn < 0.49 ) return 0.96;
        if ( yn < 0.63 ) return 1.0;
        if ( yn < 0.70 ) return 0.86;
        if ( yn < 0.80 ) return absX > 0.16 ? 0.68 : 0.94;
        return 0.24;
      }

      // Evaluates exact 360-degree compression band displacement (x = dispInwardM, y = squeezeCov, z = creaseFactor)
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
            float bulgeKernel = 2.55 * u * exp( -u * 0.96 - 0.12 * u * u );
            bulgeDisp = pr.z * bulgeKernel;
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

      // Evaluates combined bands + tear hernia + Max-Relax baseline (x = dispInwardM, y = creaseFactor, z = outwardBulgeM)
      vec3 rbEvalContinuum( vec3 p ) {
        float tearMask = 0.0;
        float tearOut = 0.0;
        for ( int tw = 0; tw < ${MAX_TEAR_WINDOWS}; tw++ ) {
          vec4 twp = uTearWinParams[tw];
          if ( twp.y < 0.5 || twp.x <= 0.00001 ) continue;
          vec4 twc = uTearWinCenters[tw];
          float d = length( p - twc.xyz );
          float u = d / max( 0.015, twc.w );
          if ( u < 2.2 ) {
            float g = exp( -u * u * 1.45 );
            float twWeight = clamp( twp.x / 0.0035, 0.0, 1.0 );
            tearMask = max( tearMask, g * twWeight );
            tearOut += twp.x * g;
          }
        }

        float bandDisp = 0.0;
        float squeezeCov = 0.0;
        float creaseSum = 0.0;
        for ( int b = 0; b < ${MAX_COMPRESSION_BANDS}; b++ ) {
          vec4 sp = uCompBandSpan[b];
          if ( sp.w < 0.5 ) continue;
          vec3 res = rbEvalBand( p, uCompBandAxes[b], sp, uCompBandParams[b] );
          float effD = res.x > 0.0 ? res.x * ( 1.0 - tearMask * 0.92 ) : res.x;
          bandDisp += effD;
          squeezeCov = max( squeezeCov, res.y * ( 1.0 - tearMask * 0.85 ) );
          creaseSum = max( creaseSum, res.z * ( 1.0 - tearMask * 0.85 ) );
        }

        // Bare Max-Relax soft-tissue expansion (reverses smoothly under tight garment coverage!)
        float relaxDisp = 0.0;
        float maxRelax = uBodyStateParams.z;
        if ( maxRelax > 0.01 ) {
          float yNorm = ( p.y - uBodyStateParams.x ) / max( 0.5, uBodyStateParams.y );
          if ( yNorm >= 0.31 && yNorm <= 0.80 ) {
            float comp = rbAnatomicalCompliance( yNorm, abs( p.x ) );
            float softW = smoothstep( 0.45, 0.96, comp );
            float unconstrained = clamp( 1.0 - squeezeCov * 1.15, 0.0, 1.0 );
            relaxDisp = -0.0046 * maxRelax * softW * unconstrained;
          }
        }

        float totalIn = bandDisp + relaxDisp - tearOut;
        float outwardBulge = max( 0.0, -bandDisp ) + tearOut;
        return vec3( totalIn, creaseSum, outwardBulge );
      }
      `
    );

    // 2. Apply exact continuum + Boussinesq–Rayleigh displacement AND analytical normal tilt in <project_vertex>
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
      float rbTotalDisp = 0.0;
      float rbCoreIndent = 0.0;
      float rbCrease = 0.0;
      float rbBulge = 0.0;
      vec3 rbSlopeGrad = vec3( 0.0 );

      if ( uReactiveEnabled > 0.5 ) {
        // A. Continuous 360-degree compression bands + Max-Relax baseline + Tear-hole hernia!
        vec3 cont0 = rbEvalContinuum( rbWorldPos4.xyz );
        rbTotalDisp += cont0.x;
        rbCrease = cont0.y;
        rbBulge = cont0.z;
        if ( cont0.x > 0.0 ) {
          rbCoreIndent += cont0.x;
        }
        // Analytical vertical finite-difference slope d(disp)/dy for dramatic sculpted overhang roll lighting!
        float epsY = 0.003;
        float contUp = rbEvalContinuum( rbWorldPos4.xyz + vec3( 0.0, epsY, 0.0 ) ).x;
        float contDn = rbEvalContinuum( rbWorldPos4.xyz - vec3( 0.0, epsY, 0.0 ) ).x;
        float dDispDy = ( contUp - contDn ) / ( 2.0 * epsY );
        // Project vertical tangent onto skin surface for soft rounded overhang roll lighting!
        vec3 upTang = vec3( 0.0, 1.0, 0.0 ) - rbWorldNormal * rbWorldNormal.y;
        rbSlopeGrad += upTang * clamp( dDispDy * 0.52, -0.45, 0.45 );

        // B. Localized Boussinesq–Rayleigh Neo-Hookean jello pokes & contact hotspots
        for ( int k = 0; k < ${MAX_TISSUE_WELLS}; k++ ) {
          vec4 tp = uTissueParams[k];
          if ( tp.z < 0.5 || abs( tp.x ) < 0.00005 ) continue;
          vec4 tc = uTissueCenters[k];
          float rad = max( 0.015, tc.w );
          vec3 diff = rbWorldPos4.xyz - tc.xyz;
          float distSq = dot( diff, diff );
          float u2 = distSq / ( rad * rad );
          if ( u2 < 8.0 ) {
            float cBulge = clamp( tp.y * 2.45, 0.38, 1.08 );
            float expTerm = exp( -u2 * 1.12 );
            float kernel = ( 1.0 - cBulge * u2 ) * expTerm;
            float u = sqrt( max( 0.00001, u2 ) );
            float ripple = 0.0;
            if ( tp.w > 0.01 && u > 0.45 ) {
              ripple = sin( u * 4.4 - tp.w ) * exp( -u * 1.05 ) * 0.14 * exp( -tp.w * 0.12 );
            }
            float disp = tp.x * ( kernel + ripple );
            rbTotalDisp += disp;
            if ( disp > 0.0 ) {
              rbCoreIndent += disp;
            }
            float dKdu2 = ( -cBulge - 1.12 * ( 1.0 - cBulge * u2 ) ) * expTerm;
            vec3 tangDiff = diff - rbWorldNormal * dot( diff, rbWorldNormal );
            rbSlopeGrad += tangDiff * ( 2.0 * tp.x * dKdu2 / ( rad * rad ) );
          }
        }
      }

      // Clamp max combined displacement within smooth anatomical envelope [-16mm outward .. +18mm inward]
      rbTotalDisp = clamp( rbTotalDisp, -0.016, 0.018 );
      rbWorldPos4.xyz -= rbWorldNormal * rbTotalDisp;

      // Tilt view-space interpolated normal with the exact analytical bulge & groove gradient
      #ifndef FLAT_SHADED
        vec3 rbTiltWorld = rbSlopeGrad * 0.92;
        vec3 rbTiltView = ( viewMatrix * vec4( rbTiltWorld, 0.0 ) ).xyz;
        vNormal = normalize( vNormal + rbTiltView );
      #endif

      vRbWorldPos = rbWorldPos4.xyz;
      vRbIndentDepth = clamp( rbCoreIndent, 0.0, 0.024 );
      vRbCreaseShadow = clamp( rbCrease, 0.0, 1.2 );
      vRbBulgeTension = clamp( rbBulge * 75.0, 0.0, 1.0 );

      vec4 mvPosition = viewMatrix * rbWorldPos4;
      gl_Position = projectionMatrix * mvPosition;
      `
    );

    // 3. Fragment shader declarations
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec4 uFlushCenters[${MAX_HEMODYNAMIC_STIMULI}];
      uniform vec4 uFlushParams[${MAX_HEMODYNAMIC_STIMULI}];
      uniform float uReactiveEnabled;
      varying vec3 vRbWorldPos;
      varying float vRbIndentDepth;
      varying float vRbCreaseShadow;
      varying float vRbBulgeTension;
      `
    );

    // 4. Hemodynamic Beer-Lambert skin flush + rich dermal underside crease AO + subtle cuff rim warmth
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float rbErythema = 0.0;
      float rbBlanch = 0.0;
      float rbBandShadow = 0.0;
      if ( uReactiveEnabled > 0.5 ) {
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
        // Subtle physiological vasodilatory warmth along deep pinched cuff rim transition
        float cuffWarmth = clamp( vRbCreaseShadow * 0.24, 0.0, 0.26 );
        rbErythema = min( 1.0, rbErythema + cuffWarmth );

        float capNoise = 0.90 + 0.10 * sin( vRbWorldPos.x * 185.0 + vRbWorldPos.y * 140.0 ) * cos( vRbWorldPos.z * 165.0 - vRbWorldPos.y * 120.0 );
        float effEry = clamp( rbErythema * capNoise, 0.0, 1.0 );

        // Stage 1: Acute capillary compression blanching
        if ( rbBlanch > 0.005 ) {
          vec3 blanched = diffuseColor.rgb * vec3( 1.05, 1.045, 1.03 ) + vec3( 0.028, 0.025, 0.022 );
          diffuseColor.rgb = mix( diffuseColor.rgb, blanched, rbBlanch * 0.36 );
        }

        // Stage 2: Linear-space Beer-Lambert oxygenated-hemoglobin vasodilatory erythema
        if ( effEry > 0.004 ) {
          vec3 absorbed = diffuseColor.rgb * vec3( 1.14, 0.46, 0.42 );
          vec3 crimsonFlush = mix( absorbed, vec3( 0.46, 0.056, 0.056 ), 0.30 );
          diffuseColor.rgb = mix( diffuseColor.rgb, crimsonFlush, clamp( effEry * 0.76, 0.0, 0.82 ) );
        }

        // Stage 3: Soft warm subsurface crease occlusion directly inside the pinched stocking cuff
        // & underside of the overhanging flesh roll
        float creaseAO = clamp( vRbIndentDepth * 18.0 + vRbCreaseShadow * 0.26 + rbBandShadow * 0.20, 0.0, 0.36 );
        diffuseColor.rgb *= ( 1.0 - creaseAO * vec3( 0.52, 0.82, 0.94 ) );
      }
      `
    );

    // 5. Taut stretched-skin specular gloss on compressed & bulging cushion flesh!
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if ( uReactiveEnabled > 0.5 && ( vRbIndentDepth > 0.0005 || vRbBulgeTension > 0.04 ) ) {
        float tautGloss = clamp( vRbIndentDepth * 14.0 + vRbBulgeTension * 0.16, 0.0, 0.24 );
        roughnessFactor *= ( 1.0 - tautGloss );
      }
      `
    );
  };
  material.needsUpdate = true;
}

/**
 * Shared GPU uniforms for Continuum Fabric Tension Optics, Grazing-Angle Fresnel Beer-Lambert
 * Sheer Hosiery Transmission & Procedural Knit Ladder-Run Shading.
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
 * 1. Grazing-Angle Fresnel Beer-Lambert Sheer Hosiery Optics:
 *    - Facing the camera (|N.V| ~ 1): thin nylon weave transmits warm underlying sculpted skin.
 *    - Grazing leg silhouettes (|N.V| -> 0): longer optical path through yarns darkens into a
 *      silky opaque obsidian/tinted rim, giving real 20D-40D sheer stocking depth!
 * 2. Continuum Beer-Lambert Strain-Sheer & Anisotropic Tensile Sheen (`aFabricTension.x` = strain)
 * 3. Procedural Dropped-Stitch Knit Ladder Runs (`aFabricTension.y` = ladder damage in [0..1])
 *    with crisp horizontal bridging cross-rungs!
 */
export function installFabricTensionAndLadderShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: FabricTensionUniforms,
  cacheTag = 'outer',
  skinUniforms?: ReactiveSkinUniforms
): void {
  const hasSkinSync = Boolean(skinUniforms);
  material.customProgramCacheKey = () =>
    `patroner-fabric-tension-ladder-v3-conformal-${hasSkinSync ? 'sync' : 'nosync'}-${cacheTag}`;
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
      shader.uniforms.uReactiveEnabled = skinUniforms.uReactiveEnabled;
    }
    material.userData.fabricTensionShader = shader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aFabricTension;
      varying vec2 vFabricTension;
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
      uniform float uReactiveEnabled;

      float ftAnatomicalCompliance( float yNorm, float absX ) {
        float yn = clamp( yNorm, 0.0, 1.0 );
        if ( yn < 0.21 ) return 0.22;
        if ( yn < 0.265 ) return 0.56;
        if ( yn < 0.315 ) {
          float t = abs( yn - 0.29 ) / 0.025;
          return 0.28 + 0.32 * clamp( t, 0.0, 1.0 );
        }
        if ( yn < 0.49 ) return 0.96;
        if ( yn < 0.63 ) return 1.0;
        if ( yn < 0.70 ) return 0.86;
        if ( yn < 0.80 ) return absX > 0.16 ? 0.68 : 0.94;
        return 0.24;
      }

      // Bidirectional conformal 1:1 GPU cloth-flesh coupling:
      // 1. Inside tight stocking cuffs & compression sleeves: pulls cloth radially INWARD into the pinched
      //    skin groove with ZERO air gap & ZERO BVH explosions!
      // 2. Over Max-Relax bare torso/pelvis/bust or overhanging flesh rolls: lifts overlying cloth (e.g. briefs/bralette)
      //    smoothly OUTWARD by the exact skin expansion so skin NEVER pokes through snug lingerie!
      vec3 ftEvalClothSqueezeOffset( vec3 p, vec3 worldN ) {
        if ( uReactiveEnabled < 0.5 ) return vec3( 0.0 );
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
        vec3 totalOffset = vec3( 0.0 );
        float squeezeCov = 0.0;
        float outwardBulgeSum = 0.0;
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
            // Pull tight stocking/cuff cloth cleanly inward into the pinched thigh groove (zero air gap!)
            float inwardGain = sp.z > 0.5 ? 1.02 : 0.72;
            float inwardM = netBandIn * ( 1.0 - tearMask * 0.92 ) * inwardGain;
            vec2 inDir = -radVec / radHoriz;
            totalOffset.x += inDir.x * inwardM;
            totalOffset.z += inDir.y * inwardM;
          } else if ( netBandIn < -0.0001 ) {
            // Overlying garment (e.g. lace briefs above stocking bulge) rides smoothly OVER the outward flesh cushion
            outwardBulgeSum += -netBandIn;
          }
        }
        // Match bare Max-Relax outward expansion on overlying torso/hip lingerie so belly/pelvis skin never pokes through!
        float maxRelax = uBodyStateParams.z;
        float relaxOutM = 0.0;
        if ( maxRelax > 0.01 ) {
          float yNorm = ( p.y - uBodyStateParams.x ) / max( 0.5, uBodyStateParams.y );
          if ( yNorm >= 0.31 && yNorm <= 0.80 ) {
            float comp = ftAnatomicalCompliance( yNorm, abs( p.x ) );
            float softW = smoothstep( 0.45, 0.96, comp );
            float unconstrained = clamp( 1.0 - squeezeCov * 1.15, 0.0, 1.0 );
            relaxOutM = 0.0048 * maxRelax * softW * unconstrained;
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
      vFtViewNormal = normalize( normalMatrix * objectNormal );
      vFtViewDir = normalize( -mvPosition.xyz );
      `
        : `#include <project_vertex>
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
      varying vec2 vFabricTension;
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

        // 0. Grazing-Angle Fresnel Beer-Lambert Sheer Hosiery Transmission!
        //    Head-on facing thigh/calf lets real warm sculpted skin shine naturally through alpha;
        //    grazing leg silhouette darkens cleanly into a silky opaque obsidian/noir rim!
        if ( diffuseColor.a < 0.95 && uTensionSheerGain > 0.72 ) {
          float ndv = clamp( abs( dot( normalize( vFtViewNormal ), normalize( vFtViewDir ) ) ), 0.12, 1.0 );
          // Optical path length through sheer knit layer ~ 1 / ndv^(0.82)
          float baseDens = -log( max( 0.08, 1.0 - clamp( diffuseColor.a, 0.18, 0.92 ) ) );
          float strainThin = clamp( 1.0 - max( 0.0, strain ) * 0.52, 0.58, 1.0 );
          float opticalDepth = baseDens * strainThin / pow( ndv, 0.82 );
          float fresnelAlpha = clamp( 1.0 - exp( -opticalDepth * 0.62 ), 0.38, 0.95 );
          // Deepen grazing obsidian rim cleanly without washing out black yarn into muddy brown
          float rimDarken = mix( 0.48, 1.0, ndv );
          diffuseColor.rgb *= rimDarken;
          diffuseColor.a = fresnelAlpha;
        }

        // 1. Continuum Beer-Lambert yarn-pore opening under uniaxial/biaxial tension
        float taut = clamp( ( strain - 0.045 ) / 0.36, 0.0, 1.0 );
        if ( taut > 0.005 ) {
          float sheerFactor = taut * clamp( uTensionSheerGain, 0.0, 1.25 );
          if ( diffuseColor.a < 0.95 ) {
            // Transparent sheer knit already reveals real underlying skin -> thin alpha cleanly without muddy tint wash!
            diffuseColor.a = max( 0.28, diffuseColor.a * ( 1.0 - sheerFactor * 0.26 ) );
          } else {
            // Opaque stretch knits subtly lighten pores under extreme stretch
            diffuseColor.rgb = mix( diffuseColor.rgb, uSkinUnderTint, clamp( sheerFactor * 0.18, 0.0, 0.28 ) );
            diffuseColor.rgb += vec3( 0.032, 0.030, 0.028 ) * taut * 0.5;
          }
        }

        // 2. Compressed accordion fold micro-occlusion (e.g. pushed-down cuff / gathered waist)
        float compress = clamp( ( -strain - 0.025 ) / 0.22, 0.0, 1.0 );
        if ( compress > 0.005 ) {
          diffuseColor.rgb *= ( 1.0 - compress * 0.14 );
        }

        // 3. Procedural dropped-stitch knit ladder-run tracks with horizontal bridging cross-rungs!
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
        roughnessFactor *= clamp( 1.0 - tautR * 0.18, 0.72, 1.0 );
      }
      `
    );
  };
  material.needsUpdate = true;
}
