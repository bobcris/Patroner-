/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { MAX_HEMODYNAMIC_STIMULI, MAX_TISSUE_WELLS } from './reactive-biophysics-engine';

/**
 * Shared GPU uniform set for the Avatar Reactive Soft-Body Tissue & Cutaneous Hemodynamic Shader.
 * Updating `.value` arrays mutates uniforms in place with ZERO shader recompiles or allocations.
 */
export interface ReactiveSkinUniforms {
  readonly uTissueCenters: { value: THREE.Vector4[] };
  readonly uTissueParams: { value: THREE.Vector4[] };
  readonly uFlushCenters: { value: THREE.Vector4[] };
  readonly uFlushParams: { value: THREE.Vector4[] };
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
  return {
    uTissueCenters: { value: uTissueCenters },
    uTissueParams: { value: uTissueParams },
    uFlushCenters: { value: uFlushCenters },
    uFlushParams: { value: uFlushParams },
    uReactiveEnabled: { value: 1.0 }
  };
}

export function syncReactiveSkinUniformsFromPack(
  uniforms: ReactiveSkinUniforms,
  tissueCenters: Float32Array,
  tissueParams: Float32Array,
  flushCenters: Float32Array,
  flushParams: Float32Array,
  enabled: boolean
): void {
  uniforms.uReactiveEnabled.value = enabled ? 1.0 : 0.0;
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
}

/**
 * Patches an avatar `MeshPhysicalMaterial` via `onBeforeCompile` with:
 * 1. World-space incompressible Boussinesq–Poisson viscoelastic soft-body displacement
 *    (inward dimple + outward volume-conserving cushion ridge) + analytical normal tilt.
 * 2. Per-pixel two-stage hemodynamic cutaneous shading:
 *    - Acute capillary compression blanching under active pressure
 *    - Beer-Lambert oxygenated-hemoglobin vasodilatory erythema / rosy flush halo
 *    - Warm dermal crease micro-occlusion & taut stretched-skin specular response.
 */
export function installReactiveSkinShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: ReactiveSkinUniforms
): void {
  material.customProgramCacheKey = () => 'patroner-reactive-skin-v1';
  material.onBeforeCompile = shader => {
    shader.uniforms.uTissueCenters = uniforms.uTissueCenters;
    shader.uniforms.uTissueParams = uniforms.uTissueParams;
    shader.uniforms.uFlushCenters = uniforms.uFlushCenters;
    shader.uniforms.uFlushParams = uniforms.uFlushParams;
    shader.uniforms.uReactiveEnabled = uniforms.uReactiveEnabled;
    material.userData.reactiveSkinShader = shader;

    // 1. Vertex shader declarations
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec4 uTissueCenters[${MAX_TISSUE_WELLS}];
      uniform vec4 uTissueParams[${MAX_TISSUE_WELLS}];
      uniform float uReactiveEnabled;
      varying vec3 vRbWorldPos;
      varying float vRbIndentDepth;
      `
    );

    // 2. Compute Boussinesq displacement + analytical surface slope after skinning/morphs
    //    and apply directly in world space inside <project_vertex> + tilt view-space normal!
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
      vec3 rbSlopeGrad = vec3( 0.0 );

      if ( uReactiveEnabled > 0.5 ) {
        for ( int k = 0; k < ${MAX_TISSUE_WELLS}; k++ ) {
          vec4 tp = uTissueParams[k];
          if ( tp.z < 0.5 || abs( tp.x ) < 0.00005 ) continue;
          vec4 tc = uTissueCenters[k];
          float rad = max( 0.015, tc.w );
          vec3 diff = rbWorldPos4.xyz - tc.xyz;
          float distSq = dot( diff, diff );
          float u2 = distSq / ( rad * rad );
          if ( u2 < 7.0 ) {
            float cBulge = clamp( tp.y * 2.35, 0.35, 1.0 );
            float expTerm = exp( -u2 * 1.15 );
            float kernel = ( 1.0 - cBulge * u2 ) * expTerm;
            float disp = tp.x * kernel;
            rbTotalDisp += disp;
            if ( disp > 0.0 ) {
              rbCoreIndent += disp;
            }
            // Analytical tangent slope d(disp)/dr for smooth specular highlight bending inside dimples
            float dKdu2 = ( -cBulge - 1.15 * ( 1.0 - cBulge * u2 ) ) * expTerm;
            vec3 tangDiff = diff - rbWorldNormal * dot( diff, rbWorldNormal );
            rbSlopeGrad += tangDiff * ( 2.0 * tp.x * dKdu2 / ( rad * rad ) );
          }
        }
      }

      // Clamp max combined inward displacement to anatomical safety envelope
      rbTotalDisp = clamp( rbTotalDisp, -0.009, 0.019 );
      rbWorldPos4.xyz -= rbWorldNormal * rbTotalDisp;

      // Tilt view-space interpolated normal with the analytical dimple/bulge gradient
      #ifndef FLAT_SHADED
        vec3 rbTiltWorld = rbSlopeGrad * 0.85;
        vec3 rbTiltView = ( viewMatrix * vec4( rbTiltWorld, 0.0 ) ).xyz;
        vNormal = normalize( vNormal + rbTiltView );
      #endif

      vRbWorldPos = rbWorldPos4.xyz;
      vRbIndentDepth = clamp( rbCoreIndent, 0.0, 0.02 );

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
      `
    );

    // 4. Hemodynamic Beer-Lambert skin flush (blanching core + vasodilatory erythema halo + indent AO)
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
        // Subtle organic capillary mottling so erythema feels alive, never a flat airbrush circle
        float capNoise = 0.90 + 0.10 * sin( vRbWorldPos.x * 185.0 + vRbWorldPos.y * 140.0 ) * cos( vRbWorldPos.z * 165.0 - vRbWorldPos.y * 120.0 );
        float effEry = clamp( rbErythema * capNoise, 0.0, 1.0 );

        // Stage 1: Acute capillary compression blanching (subtle warm-pale lightening inside pressed core)
        if ( rbBlanch > 0.005 ) {
          vec3 blanched = diffuseColor.rgb * vec3( 1.05, 1.045, 1.03 ) + vec3( 0.028, 0.025, 0.022 );
          diffuseColor.rgb = mix( diffuseColor.rgb, blanched, rbBlanch * 0.36 );
        }

        // Stage 2: Linear-space Beer-Lambert oxygenated-hemoglobin vasodilatory erythema (works across all melanin tones!)
        if ( effEry > 0.004 ) {
          vec3 absorbed = diffuseColor.rgb * vec3( 1.14, 0.42, 0.38 );
          vec3 crimsonFlush = mix( absorbed, vec3( 0.46, 0.052, 0.052 ), 0.34 );
          diffuseColor.rgb = mix( diffuseColor.rgb, crimsonFlush, clamp( effEry * 0.80, 0.0, 0.84 ) );
        }

        // Stage 3: Warm dermal crease occlusion inside deep Boussinesq indentations / tight bands
        float creaseAO = clamp( vRbIndentDepth * 34.0 + rbBandShadow * 0.32, 0.0, 0.34 );
        diffuseColor.rgb *= ( 1.0 - creaseAO * vec3( 0.68, 0.96, 1.0 ) );
      }
      `
    );

    // 5. Subtle stretched-skin specular sheen modulation under pressure & flush
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if ( uReactiveEnabled > 0.5 && vRbIndentDepth > 0.0005 ) {
        roughnessFactor *= clamp( 1.0 - vRbIndentDepth * 16.0, 0.78, 1.0 );
      }
      `
    );
  };
  material.needsUpdate = true;
}

/**
 * Shared GPU uniforms for Continuum Fabric Tension Optics & Procedural Knit Ladder-Run Shading.
 */
export interface FabricTensionUniforms {
  /** Beer-Lambert strain-sheer optical thinning sensitivity (0.15 heavy wool/denim .. 1.0 sheer knit/hosiery) */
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
 * 1. Continuum Beer-Lambert Strain-Sheer & Anisotropic Tensile Sheen (`aFabricTension.x` = strain)
 *    - Stretched knit/sheer zones widen inter-yarn pores (skin glow-through + taut yarn sheen)
 *    - Compressed/bunched accordion folds subtly darken crease valleys.
 * 2. Procedural Dropped-Stitch Knit Ladder Runs (`aFabricTension.y` = ladder damage in [0..1])
 *    - Renders semi-sheer vertical knit ladder runs with crisp horizontal weft cross-rungs
 *      extending above and below torn cloth tips!
 */
export function installFabricTensionAndLadderShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: FabricTensionUniforms,
  cacheTag = 'outer'
): void {
  material.customProgramCacheKey = () => `patroner-fabric-tension-ladder-v1-${cacheTag}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uTensionSheerGain = uniforms.uTensionSheerGain;
    shader.uniforms.uSkinUnderTint = uniforms.uSkinUnderTint;
    shader.uniforms.uTensionOpticsEnabled = uniforms.uTensionOpticsEnabled;
    material.userData.fabricTensionShader = shader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aFabricTension;
      varying vec2 vFabricTension;
      varying vec2 vFabricTensionUv;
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

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTensionSheerGain;
      uniform vec3 uSkinUnderTint;
      uniform float uTensionOpticsEnabled;
      varying vec2 vFabricTension;
      varying vec2 vFabricTensionUv;
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if ( uTensionOpticsEnabled > 0.5 ) {
        float strain = vFabricTension.x;
        float ladder = clamp( vFabricTension.y, 0.0, 1.0 );

        // 1. Continuum Beer-Lambert yarn-pore opening under uniaxial/biaxial tension
        float taut = clamp( ( strain - 0.035 ) / 0.34, 0.0, 1.0 );
        if ( taut > 0.005 ) {
          float sheerFactor = taut * clamp( uTensionSheerGain, 0.0, 1.25 );
          // Inter-yarn gap exposes warm dermal scatter underneath + stretched yarn luster
          diffuseColor.rgb = mix( diffuseColor.rgb, uSkinUnderTint, clamp( sheerFactor * 0.38, 0.0, 0.52 ) );
          diffuseColor.rgb += vec3( 0.055, 0.052, 0.048 ) * taut * 0.65;
          if ( diffuseColor.a < 0.99 ) {
            diffuseColor.a = max( 0.22, diffuseColor.a * ( 1.0 - sheerFactor * 0.36 ) );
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
          // Between horizontal rungs, dropped stitches reveal underlying skin tone / sheer gap!
          float gapMix = ladder * ( 1.0 - rungLine * 0.78 );
          diffuseColor.rgb = mix( diffuseColor.rgb, uSkinUnderTint * 0.96, clamp( gapMix * 0.78, 0.0, 0.85 ) );
          // Highlight the taut horizontal ladder rungs
          diffuseColor.rgb += vec3( 0.09, 0.085, 0.08 ) * ladder * rungLine * 0.55;
          if ( diffuseColor.a < 0.99 ) {
            diffuseColor.a = max( 0.18, diffuseColor.a * ( 1.0 - gapMix * 0.55 ) );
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
