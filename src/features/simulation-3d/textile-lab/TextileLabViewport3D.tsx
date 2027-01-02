/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  buildSweptYarnsMesh,
  type YarnCenterline
} from '../../../engine/textile';

export type ExplorerColorMode = 'role' | 'strain' | 'damage' | 'twist';

export interface ExplorerContactMarker {
  readonly position: readonly [number, number, number];
  readonly normalForceN: number;
  readonly sliding: boolean;
}

export interface TextileLabViewport3DProps {
  readonly yarns: readonly YarnCenterline[];
  readonly unitCellSizeM: readonly [number, number, number];
  readonly family: 'woven' | 'knitted';
  readonly contacts: readonly ExplorerContactMarker[];
  readonly colorMode: ExplorerColorMode;
  readonly yarnStrains?: readonly Float32Array[];
  readonly yarnDamage?: readonly Float32Array[];
  readonly brokenSegmentsByYarn?: readonly Uint8Array[];
  readonly showSweptCrossSections: boolean;
  readonly showCenterlines: boolean;
  readonly showContacts: boolean;
  readonly showUnitCellBox: boolean;
  readonly showWarpOrFront: boolean;
  readonly showWeftOrBack: boolean;
  readonly radialLod: number;
}

type CameraPreset = 'iso' | 'top' | 'cross' | 'side';

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    return /swiftshader|llvmpipe|software|mesa|angle.*swiftshader/i.test(renderer);
  } catch {
    return false;
  }
}

/**
 * Evaluates a perceptually crisp scientific heatmap (slate-blue -> teal -> amber -> crimson).
 */
function sampleScientificHeatmap(tRaw: number, out: THREE.Color): void {
  const t = Math.max(0, Math.min(1, tRaw));
  if (t < 0.33) {
    const u = t / 0.33;
    out.setRGB(0.16 + 0.04 * u, 0.36 + 0.28 * u, 0.58 + 0.06 * u);
  } else if (t < 0.66) {
    const u = (t - 0.33) / 0.33;
    out.setRGB(0.20 + 0.68 * u, 0.64 + 0.08 * u, 0.64 - 0.48 * u);
  } else {
    const u = (t - 0.66) / 0.34;
    out.setRGB(0.88 - 0.08 * u, 0.72 - 0.56 * u, 0.16 + 0.04 * u);
  }
}

/**
 * Creates a procedural twist-fiber normal/stripe canvas texture so helical yarn twist
 * is visibly readable along swept yarn surfaces.
 */
function createYarnTwistTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EAE6DF';
    ctx.fillRect(0, 0, 128, 128);
    // Fine helical ply ridges along U (wrapped around circumference with twist shift)
    for (let x = 0; x < 128; x += 8) {
      const grad = ctx.createLinearGradient(x, 0, x + 8, 0);
      grad.addColorStop(0, '#CFC8BC');
      grad.addColorStop(0.5, '#F8F6F2');
      grad.addColorStop(1, '#CBC3B6');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 8, 128);
    }
    // Subtle micro-fiber axial grain
    ctx.strokeStyle = 'rgba(40,36,32,0.09)';
    ctx.lineWidth = 1;
    for (let x = 2; x < 128; x += 4) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Interactive Three.js 3D Textile Structural Explorer & Mechanical Deformation Viewport.
 * Uses on-demand rendering + WebGL fenceSync pacing so SwiftShader software-WebGL remains smooth.
 */
export const TextileLabViewport3D: React.FC<TextileLabViewport3DProps> = React.memo(
  ({
    yarns,
    unitCellSizeM,
    family,
    contacts,
    colorMode,
    yarnStrains,
    yarnDamage,
    brokenSegmentsByYarn,
    showSweptCrossSections,
    showCenterlines,
    showContacts,
    showUnitCellBox,
    showWarpOrFront,
    showWeftOrBack,
    radialLod
  }) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [activePreset, setActivePreset] = useState<CameraPreset>('iso');
    const [meshStats, setMeshStats] = useState<{ verts: number; tris: number }>({
      verts: 0,
      tris: 0
    });

    const sceneApiRef = useRef<{
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      renderer: THREE.WebGLRenderer;
      controls: OrbitControls;
      contentGroup: THREE.Group;
      twistTexture: THREE.CanvasTexture;
      requestRender: () => void;
      setCameraPreset: (preset: CameraPreset) => void;
      scaleToScene: number;
    } | null>(null);

    // 1. Initialize Three.js WebGL context once
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;

      const width = Math.max(200, host.clientWidth || 640);
      const height = Math.max(200, host.clientHeight || 420);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
      const gl = renderer.getContext();
      const isSoft = detectSoftwareGl(gl);
      renderer.setPixelRatio(isSoft ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#F2EFE9');

      // Studio lighting: full PMREM RoomEnvironment on hardware GPUs; fast studio HemisphereLight on CPU software WebGL
      let envRT: THREE.WebGLRenderTarget | null = null;
      if (!isSoft) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();
        pmrem.dispose();
      } else {
        const hemiLight = new THREE.HemisphereLight('#FFFDF8', '#CBC4B8', 1.15);
        scene.add(hemiLight);
      }

      const keyLight = new THREE.DirectionalLight('#FFFDF8', isSoft ? 1.35 : 1.55);
      keyLight.position.set(5, 7, 8);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight('#DCE8F5', isSoft ? 0.85 : 0.72);
      fillLight.position.set(-6, -4, 5);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight('#FFE9D6', 0.5);
      rimLight.position.set(0, -6, -5);
      scene.add(rimLight);

      const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 100);
      camera.position.set(2.3, -2.5, 2.6);
      camera.up.set(0, 0, 1);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = false; // On-demand crisp interaction without idle animation drain
      controls.rotateSpeed = 0.78;
      controls.zoomSpeed = 0.9;
      controls.minDistance = 0.6;
      controls.maxDistance = 12;
      controls.target.set(0, 0, 0);

      const contentGroup = new THREE.Group();
      scene.add(contentGroup);

      // Reference scale grid on Z = -0.35 (visual workbench plane)
      const grid = new THREE.GridHelper(4.8, 12, '#BDB6AA', '#DDD7CC');
      grid.rotation.x = Math.PI / 2;
      grid.position.z = -0.45;
      scene.add(grid);

      const twistTexture = createYarnTwistTexture();

      // On-demand render coalescer + WebGL2 fenceSync pacing for SwiftShader
      let rafId: number | null = null;
      let syncPollId: number | null = null;
      let pendingFence: WebGLSync | null = null;
      let dirty = true;
      let disposed = false;

      const clearPendingFence = () => {
        if (syncPollId !== null) {
          window.clearTimeout(syncPollId);
          syncPollId = null;
        }
        if (pendingFence && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
          gl.deleteSync(pendingFence);
        }
        pendingFence = null;
      };

      const drawFrame = () => {
        rafId = null;
        if (disposed || !dirty) return;
        dirty = false;
        controls.update();
        renderer.render(scene, camera);

        if (isSoft && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
          clearPendingFence();
          pendingFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          if (!pendingFence) return;
          let attempts = 0;
          const poll = () => {
            syncPollId = null;
            if (disposed || !pendingFence) return;
            attempts += 1;
            const status = gl.clientWaitSync(pendingFence, 0, 0);
            if (
              status === gl.ALREADY_SIGNALED ||
              status === gl.CONDITION_SATISFIED ||
              status === gl.WAIT_FAILED ||
              attempts >= 12
            ) {
              clearPendingFence();
              if (dirty && rafId === null) {
                rafId = window.requestAnimationFrame(drawFrame);
              }
            } else {
              syncPollId = window.setTimeout(poll, 16);
            }
          };
          syncPollId = window.setTimeout(poll, 12);
        }
      };

      const requestRender = () => {
        if (disposed) return;
        dirty = true;
        if (pendingFence) return;
        if (rafId === null) {
          rafId = window.requestAnimationFrame(drawFrame);
        }
      };

      controls.addEventListener('change', requestRender);

      const setCameraPreset = (preset: CameraPreset) => {
        controls.target.set(0, 0, 0);
        if (preset === 'iso') {
          camera.position.set(2.2, -2.4, 2.5);
          camera.up.set(0, 0, 1);
        } else if (preset === 'top') {
          camera.position.set(0, -0.01, 3.6);
          camera.up.set(0, 1, 0);
        } else if (preset === 'cross') {
          camera.position.set(0, -3.4, 0.35);
          camera.up.set(0, 0, 1);
        } else {
          camera.position.set(3.4, 0, 0.35);
          camera.up.set(0, 0, 1);
        }
        camera.lookAt(0, 0, 0);
        controls.update();
        requestRender();
      };

      sceneApiRef.current = {
        scene,
        camera,
        renderer,
        controls,
        contentGroup,
        twistTexture,
        requestRender,
        setCameraPreset,
        scaleToScene: 1000
      };

      const resizeObs = new ResizeObserver(entries => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 10 || rect.height < 10) return;
        clearPendingFence();
        camera.aspect = rect.width / rect.height;
        camera.updateProjectionMatrix();
        renderer.setSize(rect.width, rect.height);
        requestRender();
      });
      resizeObs.observe(host);

      requestRender();

      return () => {
        disposed = true;
        resizeObs.disconnect();
        controls.removeEventListener('change', requestRender);
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        if (syncPollId !== null) window.clearTimeout(syncPollId);
        if (pendingFence && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
          gl.deleteSync(pendingFence);
        }
        disposeGroup(contentGroup);
        controls.dispose();
        twistTexture.dispose();
        envRT?.dispose();
        renderer.dispose();
        sceneApiRef.current = null;
      };
    }, []);

    // 2. Rebuild 3D yarn geometry, centerlines, contacts, and bounding box when state changes
    useEffect(() => {
      const api = sceneApiRef.current;
      if (!api) return;
      const { contentGroup, twistTexture, requestRender } = api;

      disposeGroup(contentGroup);

      const maxDim = Math.max(unitCellSizeM[0], unitCellSizeM[1], 1e-4);
      // Normalize RUC largest planar dimension to 2.2 scene units for crisp camera framing
      const scale = 2.2 / maxDim;
      api.scaleToScene = scale;

      const visibleYarns: YarnCenterline[] = [];
      const visibleOriginalIndices: number[] = [];

      yarns.forEach((y, idx) => {
        const isPrimary = y.role === 'warp' || y.role === 'knit-course';
        const isSecondary = y.role === 'weft' || y.role === 'knit-interlock-back';
        if (isPrimary && !showWarpOrFront) return;
        if (isSecondary && !showWeftOrBack) return;
        visibleYarns.push(y);
        visibleOriginalIndices.push(idx);
      });

      const tmpColor = new THREE.Color();
      let vertCount = 0;
      let triCount = 0;

      // 2a. Swept 3D Cross-Section Yarn Mesh
      if (showSweptCrossSections && visibleYarns.length > 0) {
        const filteredBroken = visibleOriginalIndices.map(origIdx => brokenSegmentsByYarn?.[origIdx]);
        const swept = buildSweptYarnsMesh(visibleYarns, {
          radialSegments: radialLod,
          axialStride: 1,
          brokenSegmentsByYarn: filteredBroken,
          showTwistHelixUv: true
        });

        // Scale positions into scene space
        const scaledPos = new Float32Array(swept.positions.length);
        for (let i = 0; i < swept.positions.length; i++) {
          scaledPos[i] = swept.positions[i] * scale;
        }

        // Compute vertex colors based on colorMode (role, strain, damage, twist)
        const colors = new Float32Array(swept.vertexCount * 3);
        let maxStrainSeen = 0.005;
        if (colorMode === 'strain' && yarnStrains) {
          for (const arr of yarnStrains) {
            for (let i = 0; i < arr.length; i++) {
              if (Math.abs(arr[i]) > maxStrainSeen) maxStrainSeen = Math.abs(arr[i]);
            }
          }
        }

        for (let v = 0; v < swept.vertexCount; v++) {
          const localYi = swept.yarnIndexMap[v];
          const origYi = visibleOriginalIndices[localYi];
          const clVert = swept.centerlineVertexMap[v];
          const yarn = visibleYarns[localYi];

          if (colorMode === 'role') {
            tmpColor.set(yarn.definition.colorHex);
          } else if (colorMode === 'strain') {
            const stArr = yarnStrains?.[origYi];
            const segIdx = stArr ? Math.min(stArr.length - 1, clVert) : 0;
            const val = stArr ? Math.abs(stArr[segIdx]) / maxStrainSeen : 0;
            sampleScientificHeatmap(val, tmpColor);
          } else if (colorMode === 'damage') {
            const dmgArr = yarnDamage?.[origYi];
            const val = dmgArr ? dmgArr[Math.min(dmgArr.length - 1, clVert)] : 0;
            if (val < 0.05) {
              tmpColor.set('#8E949E');
            } else {
              sampleScientificHeatmap(0.35 + val * 0.65, tmpColor);
            }
          } else {
            // Twist visualization: highlight helical angle intensity
            const twistNorm = Math.min(1, Math.abs(yarn.definition.twistTurnsPerM) / 1000);
            sampleScientificHeatmap(twistNorm, tmpColor);
          }

          colors[v * 3] = tmpColor.r;
          colors[v * 3 + 1] = tmpColor.g;
          colors[v * 3 + 2] = tmpColor.b;
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(scaledPos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(swept.normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(swept.uvs, 2));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.setIndex(new THREE.BufferAttribute(swept.indices, 1));

        const mat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          map: twistTexture,
          roughness: family === 'woven' ? 0.62 : 0.76,
          metalness: 0.04,
          side: THREE.DoubleSide
        });

        const mesh = new THREE.Mesh(geo, mat);
        contentGroup.add(mesh);
        vertCount = swept.vertexCount;
        triCount = swept.triangleCount;
      }

      // 2b. Continuous 3D Yarn Centerlines
      if (showCenterlines) {
        for (const yarn of visibleYarns) {
          const linePos = new Float32Array(yarn.vertexCount * 3);
          for (let i = 0; i < yarn.vertexCount * 3; i++) {
            linePos[i] = yarn.positions[i] * scale;
          }
          const lineGeo = new THREE.BufferGeometry();
          lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
          const lineMat = new THREE.LineBasicMaterial({
            color: showSweptCrossSections ? '#111827' : yarn.definition.colorHex
          });
          contentGroup.add(new THREE.Line(lineGeo, lineMat));
        }
      }

      // 2c. Instanced Yarn-to-Yarn Contact Point Markers (red = sliding, cyan = sticking)
      if (showContacts && contacts.length > 0) {
        const sphereGeo = new THREE.SphereGeometry(0.032, 10, 8);
        const sphereMat = new THREE.MeshStandardMaterial({
          roughness: 0.35,
          metalness: 0.1
        });
        const inst = new THREE.InstancedMesh(sphereGeo, sphereMat, contacts.length);
        const dummy = new THREE.Object3D();
        const stickColor = new THREE.Color('#0284C7');
        const slipColor = new THREE.Color('#DC2626');

        for (let i = 0; i < contacts.length; i++) {
          const c = contacts[i];
          dummy.position.set(
            c.position[0] * scale,
            c.position[1] * scale,
            c.position[2] * scale
          );
          const s = 0.85 + Math.min(0.9, c.normalForceN * 0.15);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          inst.setColorAt(i, c.sliding ? slipColor : stickColor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        contentGroup.add(inst);
      }

      // 2d. Periodic Representative Unit Cell (RUC) Bounding Box Wireframe
      if (showUnitCellBox) {
        const boxGeo = new THREE.BoxGeometry(
          unitCellSizeM[0] * scale,
          unitCellSizeM[1] * scale,
          Math.max(0.18, unitCellSizeM[2] * scale * 1.15)
        );
        const edgesGeo = new THREE.EdgesGeometry(boxGeo);
        boxGeo.dispose();
        const lineMat = new THREE.LineBasicMaterial({ color: '#78716C' });
        contentGroup.add(new THREE.LineSegments(edgesGeo, lineMat));
      }

      setMeshStats({ verts: vertCount, tris: triCount });
      requestRender();
    }, [
      yarns,
      unitCellSizeM,
      family,
      contacts,
      colorMode,
      yarnStrains,
      yarnDamage,
      brokenSegmentsByYarn,
      showSweptCrossSections,
      showCenterlines,
      showContacts,
      showUnitCellBox,
      showWarpOrFront,
      showWeftOrBack,
      radialLod
    ]);

    const handlePreset = (preset: CameraPreset) => {
      setActivePreset(preset);
      sceneApiRef.current?.setCameraPreset(preset);
    };

    return (
      <div className="relative w-full h-full bg-[#F2EFE9] border border-neutral-300 rounded-sm overflow-hidden select-none">
        <div
          ref={hostRef}
          data-testid="fsse-3d-viewport"
          className="w-full h-full cursor-grab active:cursor-grabbing"
        />

        {/* Top-Left Camera Preset Strip (solid background, zero backdrop-blur) */}
        <div className="absolute top-2 left-2 z-10 flex items-center gap-1 bg-white border border-neutral-300 rounded-xs p-0.5 shadow-xs">
          {(
            [
              ['iso', '3D Iso'],
              ['top', 'Plan XY'],
              ['cross', 'Section XZ'],
              ['side', 'Side YZ']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => handlePreset(id)}
              className={`h-6 px-2 rounded-xs text-[10px] font-mono cursor-pointer transition-colors ${
                activePreset === id
                  ? 'bg-neutral-900 text-white'
                  : 'text-neutral-700 hover:bg-neutral-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Bottom-Left Axis & RUC Scale Readout */}
        <div className="absolute bottom-2 left-2 z-10 bg-white border border-neutral-300 rounded-xs px-2 py-1 text-[10px] font-mono text-neutral-700 tabular-nums shadow-xs flex items-center gap-2.5">
          <span>
            RUC {(unitCellSizeM[0] * 1000).toFixed(2)} × {(unitCellSizeM[1] * 1000).toFixed(2)} ×{' '}
            {(unitCellSizeM[2] * 1000).toFixed(2)} mm
          </span>
          <span className="text-neutral-300">|</span>
          <span>
            {family === 'woven' ? 'Y: Warp · X: Weft' : 'X: Course · Y: Wale'}
          </span>
          <span className="text-neutral-300">|</span>
          <span>{meshStats.tris.toLocaleString()} tris</span>
        </div>

        {/* Bottom-Right Color Legend */}
        <div className="absolute bottom-2 right-2 z-10 bg-white border border-neutral-300 rounded-xs px-2 py-1 text-[10px] font-mono text-neutral-700 shadow-xs flex items-center gap-2">
          {colorMode === 'role' ? (
            (() => {
              const primaryHex =
                yarns.find(y => y.role === 'warp' || y.role === 'knit-course')?.definition.colorHex ??
                '#C2593F';
              const secondaryYarn = yarns.find(
                y => y.role === 'weft' || y.role === 'knit-interlock-back'
              );
              return (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="w-2.5 h-2.5 rounded-xs inline-block"
                      style={{ backgroundColor: primaryHex }}
                    />
                    {family === 'woven' ? 'Warp' : 'Front/Course'}
                  </span>
                  {secondaryYarn && (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-2.5 rounded-xs inline-block"
                        style={{ backgroundColor: secondaryYarn.definition.colorHex }}
                      />
                      {family === 'woven' ? 'Weft' : 'Back/Interlock'}
                    </span>
                  )}
                  {showContacts && (
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#0284C7] inline-block" />
                      Contact ({contacts.length})
                    </span>
                  )}
                </>
              );
            })()
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="uppercase">{colorMode}</span>
              <div
                className="w-20 h-2 rounded-xs"
                style={{
                  background:
                    'linear-gradient(90deg, #295C94 0%, #33A3A3 35%, #E0B829 70%, #CC2933 100%)'
                }}
              />
              <span>Low → High</span>
            </div>
          )}
        </div>
      </div>
    );
  }
);

TextileLabViewport3D.displayName = 'TextileLabViewport3D';

function disposeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    if (
      child instanceof THREE.Mesh ||
      child instanceof THREE.Line ||
      child instanceof THREE.LineSegments ||
      child instanceof THREE.InstancedMesh
    ) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach(m => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  }
}
