/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Patroner 3D Couture Studio — Anisotropic XPBD Cloth, Seam Sewing & Aerodynamics Kernel
 *
 * Open-source algorithmic lineage:
 * - Extended Position-Based Dynamics (XPBD) cloth solver architecture inspired by
 *   Matthias Müller's MIT Ten-Minute-Physics XPBD & THREE-XPBD.
 * - 2D-to-3D garment panel seam topology inspired by MIT FashionCraft.
 *
 * Zero DOM, zero React, zero Three.js dependencies.
 * Executes inside the dedicated Web Worker (`cloth-sim.worker.ts`) and is 100% unit-testable
 * deterministically under Node (`node:test`).
 */

import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import {
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_WIND_CONFIG,
  type ClothPin,
  type ClothTack,
  type ExtendedAvatarPoseId,
  type FabricPhysicsOverride,
  type GarmentPanelDescriptor,
  type ParticleDistanceMm,
  type SimulationConfig,
  type SimulationFrameOutput,
  type SimulationGrabHandle,
  type SimulationMetrics,
  type SteamBrushStroke,
  type WindVectorConfig
} from '../ports/simulation-ports';

interface SpringConstraint {
  readonly a: number;
  readonly b: number;
  restLength: number;
  readonly baseRestLength: number;
  compliance: number;
  readonly kind: 'warp' | 'weft' | 'seam' | 'shear' | 'bend-warp' | 'bend-weft';
}

const PANEL_SWATCH_PALETTE = [
  '#d8d0c3',
  '#cfc6b7',
  '#c8bfb0',
  '#ddd6ca',
  '#c4bba9',
  '#d3cabd'
];

export interface AvatarProfileSample {
  readonly y: number;
  readonly rx: number;
  readonly rz: number;
}

/**
 * Computes parametric dress-form cross-section radii (meters) at height y (meters, 0 = floor).
 * Torso spans roughly y = 0.72m (pelvis/hem) to y = 1.46m (neck base).
 */
export function evaluateAvatarRadiusAtY(
  y: number,
  measurements: BodyMeasurements
): { readonly rx: number; readonly rz: number } {
  const bustCircM = Math.max(0.72, (measurements.bust || 90) / 100);
  const waistCircM = Math.max(0.56, (measurements.waist || 72) / 100);
  const hipCircM = Math.max(0.78, (measurements.lowHip || 98) / 100);

  const bustRx = (bustCircM / (2 * Math.PI)) * 1.14;
  const bustRz = (bustCircM / (2 * Math.PI)) * 0.86;
  const waistRx = (waistCircM / (2 * Math.PI)) * 1.16;
  const waistRz = (waistCircM / (2 * Math.PI)) * 0.84;
  const hipRx = (hipCircM / (2 * Math.PI)) * 1.18;
  const hipRz = (hipCircM / (2 * Math.PI)) * 0.82;
  const shoulderRx = Math.max(bustRx * 1.12, ((measurements.acrossBack || 37) / 100) * 0.52);
  const shoulderRz = bustRz * 0.68;

  const stops: AvatarProfileSample[] = [
    { y: 0.42, rx: hipRx * 0.68, rz: hipRz * 0.66 },
    { y: 0.68, rx: hipRx * 0.88, rz: hipRz * 0.86 },
    { y: 0.84, rx: hipRx, rz: hipRz },
    { y: 1.04, rx: waistRx, rz: waistRz },
    { y: 1.24, rx: bustRx, rz: bustRz },
    { y: 1.38, rx: shoulderRx, rz: shoulderRz },
    { y: 1.46, rx: 0.068, rz: 0.064 }
  ];

  if (y <= stops[0].y) return { rx: stops[0].rx, rz: stops[0].rz };
  if (y >= stops[stops.length - 1].y) {
    const last = stops[stops.length - 1];
    return { rx: last.rx, rz: last.rz };
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (y >= s0.y && y <= s1.y) {
      const t = (y - s0.y) / Math.max(1e-5, s1.y - s0.y);
      const st = t * t * (3 - 2 * t);
      return {
        rx: s0.rx + (s1.rx - s0.rx) * st,
        rz: s0.rz + (s1.rz - s0.rz) * st
      };
    }
  }
  return { rx: waistRx, rz: waistRz };
}

/**
 * Evaluates pose-dependent lateral/anterior center offset of the avatar torso/pelvis at height y.
 */
export function evaluatePoseCenterOffsetAtY(
  y: number,
  poseId: ExtendedAvatarPoseId
): { readonly cx: number; readonly cz: number; readonly zScale: number } {
  if (poseId === 'SEATED_90') {
    if (y < 0.86) {
      const t = Math.min(1, (0.86 - y) / 0.44);
      return { cx: 0, cz: t * 0.14, zScale: 1 + t * 0.24 };
    }
    return { cx: 0, cz: 0, zScale: 1 };
  }
  if (poseId === 'RUNWAY_STRIDE') {
    if (y < 0.92) {
      const t = Math.min(1, (0.92 - y) / 0.5);
      return { cx: Math.sin(t * 1.4) * 0.025, cz: t * 0.045, zScale: 1 + t * 0.14 };
    }
    return { cx: 0.008 * Math.max(0, 1.3 - y), cz: 0, zScale: 1 };
  }
  return { cx: 0, cz: 0, zScale: 1 };
}

function meshGridForParticleDistance(
  isSkirt: boolean,
  pd: ParticleDistanceMm
): { readonly rings: number; readonly cols: number } {
  if (pd === 8) {
    return { rings: isSkirt ? 42 : 44, cols: 64 };
  }
  if (pd === 12) {
    return { rings: isSkirt ? 32 : 34, cols: 48 };
  }
  // 20mm baseline preserves exact NP2-W3 default topology (24x36 / 26x36)
  return { rings: isSkirt ? 24 : 26, cols: 36 };
}

export class ClothSimKernel {
  private config: SimulationConfig | null = null;
  private fabric: EnhancedFabricProperty | null = null;
  private physicsOverride: FabricPhysicsOverride = { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE };
  private wind: WindVectorConfig = { ...DEFAULT_WIND_CONFIG };
  private strengthenActive = false;
  private frozenActive = false;
  private particleDistanceMm: ParticleDistanceMm = 20;

  private positions = new Float32Array(0);
  private restPositions = new Float32Array(0);
  private prevPositions = new Float32Array(0);
  private normals = new Float32Array(0);
  private indices = new Uint32Array(0);
  private seamEdges = new Uint32Array(0);
  private uvs = new Float32Array(0);
  private stressMap = new Float32Array(0);
  private strainMap = new Float32Array(0);
  private pressureMap = new Float32Array(0);
  private easeMap = new Float32Array(0);
  private invMass = new Float32Array(0);
  private baseInvMass = new Float32Array(0);
  private springs: SpringConstraint[] = [];
  private panels: GarmentPanelDescriptor[] = [];
  private pins: ClothPin[] = [];
  private tacks: ClothTack[] = [];
  private grabHandle: SimulationGrabHandle | null = null;
  private gridCols = 36;
  private gridRings = 24;
  private simTimeSec = 0;
  private iterationCount = 0;
  private revisionId = 0;

  public initialize(config: SimulationConfig, pins: readonly ClothPin[]): SimulationFrameOutput {
    this.config = config;
    this.fabric = config.fabric;
    this.physicsOverride = config.physicsOverride
      ? { ...config.physicsOverride }
      : { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE };
    this.wind = config.wind ? { ...config.wind } : { ...DEFAULT_WIND_CONFIG };
    this.strengthenActive = Boolean(config.strengthenActive);
    this.frozenActive = Boolean(config.frozenActive);
    this.particleDistanceMm = config.particleDistanceMm ?? 20;
    this.revisionId = config.revisionId;
    this.iterationCount = 0;
    this.simTimeSec = 0;
    this.pins = [...pins];
    this.grabHandle = null;

    this.buildGarmentMesh(config);
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();

    return this.buildFrameOutput(true, 0);
  }

  public updateFabric(fabric: EnhancedFabricProperty, override?: FabricPhysicsOverride): void {
    this.fabric = fabric;
    if (override) {
      this.physicsOverride = { ...override };
    }
    this.recomputeSpringCompliances();
  }

  public setStrengthen(active: boolean): void {
    this.strengthenActive = active;
    this.recomputeSpringCompliances();
  }

  public setFrozen(active: boolean): void {
    this.frozenActive = active;
  }

  public setWind(wind: WindVectorConfig): void {
    this.wind = { ...wind };
  }

  public setPins(pins: readonly ClothPin[]): void {
    this.pins = [...pins];
    this.applyPins();
  }

  public setTacks(tacks: readonly ClothTack[]): void {
    this.tacks = [...tacks];
  }

  public setGrabHandle(handle: SimulationGrabHandle | null): void {
    this.grabHandle = handle;
  }

  /**
   * CLO3D-style Steam / Iron Brush:
   * Locally shrinks or eases spring rest lengths inside brush radius and relaxes crease curvature.
   */
  public applySteamStroke(stroke: SteamBrushStroke): void {
    const nVerts = this.positions.length / 3;
    if (nVerts === 0) return;

    const cx = stroke.center[0];
    const cy = stroke.center[1];
    const cz = stroke.center[2];
    const r = Math.max(0.03, stroke.radiusM);
    const rSq = r * r;
    const shrinkDelta = Math.max(-0.08, Math.min(0.08, stroke.shrinkageDelta));
    const smooth = Math.max(0, Math.min(0.65, stroke.smoothStrength));

    // 1. Adjust rest lengths of local structural/shear springs (shrinkage or steam easing)
    if (Math.abs(shrinkDelta) > 1e-5) {
      for (let c = 0; c < this.springs.length; c++) {
        const sp = this.springs[c];
        const a3 = sp.a * 3;
        const b3 = sp.b * 3;
        const mx = (this.positions[a3] + this.positions[b3]) * 0.5 - cx;
        const my = (this.positions[a3 + 1] + this.positions[b3 + 1]) * 0.5 - cy;
        const mz = (this.positions[a3 + 2] + this.positions[b3 + 2]) * 0.5 - cz;
        const dSq = mx * mx + my * my + mz * mz;
        if (dSq < rSq) {
          const w = 1 - Math.sqrt(dSq) / r;
          const factor = 1 + shrinkDelta * w;
          const nextRest = sp.restLength * factor;
          // Clamp within 75%..135% of base pattern length so mesh stays physically valid
          sp.restLength = Math.max(
            sp.baseRestLength * 0.75,
            Math.min(sp.baseRestLength * 1.35, nextRest)
          );
        }
      }
    }

    // 2. Local Laplacian crease-ironing pass (relaxes sharp wrinkles under the steam head)
    if (smooth > 1e-4) {
      const cols = this.gridCols;
      const rings = this.gridRings;
      const snapshot = new Float32Array(this.positions);
      for (let ring = 1; ring < rings; ring++) {
        for (let col = 0; col < cols; col++) {
          const idx = ring * cols + col;
          if (this.invMass[idx] <= 0) continue;
          const i3 = idx * 3;
          const dx = snapshot[i3] - cx;
          const dy = snapshot[i3 + 1] - cy;
          const dz = snapshot[i3 + 2] - cz;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq >= rSq) continue;

          const w = (1 - Math.sqrt(dSq) / r) * smooth;
          const left = (ring * cols + ((col - 1 + cols) % cols)) * 3;
          const right = (ring * cols + ((col + 1) % cols)) * 3;
          const up = ((ring - 1) * cols + col) * 3;
          const down = ((ring + 1) * cols + col) * 3;

          const avgX = (snapshot[left] + snapshot[right] + snapshot[up] + snapshot[down]) * 0.25;
          const avgY =
            (snapshot[left + 1] + snapshot[right + 1] + snapshot[up + 1] + snapshot[down + 1]) * 0.25;
          const avgZ =
            (snapshot[left + 2] + snapshot[right + 2] + snapshot[up + 2] + snapshot[down + 2]) * 0.25;

          this.positions[i3] += (avgX - snapshot[i3]) * w;
          this.positions[i3 + 1] += (avgY - snapshot[i3 + 1]) * w;
          this.positions[i3 + 2] += (avgZ - snapshot[i3 + 2]) * w;
          this.prevPositions[i3] = this.positions[i3];
          this.prevPositions[i3 + 1] = this.positions[i3 + 1];
          this.prevPositions[i3 + 2] = this.positions[i3 + 2];
        }
      }
    }

    this.recomputeNormals();
    this.computeFitFieldMaps();
  }

  public reset(): SimulationFrameOutput | null {
    if (!this.config) return null;
    this.positions.set(this.restPositions);
    this.prevPositions.set(this.restPositions);
    for (let c = 0; c < this.springs.length; c++) {
      this.springs[c].restLength = this.springs[c].baseRestLength;
    }
    this.iterationCount = 0;
    this.simTimeSec = 0;
    this.grabHandle = null;
    this.applyPins();
    this.recomputeSpringCompliances();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(false, 0);
  }

  private recomputeSpringCompliances(): void {
    if (!this.fabric) return;
    const ov = this.physicsOverride;
    const warpMod = Math.max(150, this.fabric.directional.warp.tensileModulusN ?? 480);
    const weftMod = Math.max(120, this.fabric.directional.weft.tensileModulusN ?? warpMod * 0.88);

    const warpScale = Math.min(3.5, Math.max(0.3, (warpMod / 480) * ov.warpStretch));
    const weftScale = Math.min(3.5, Math.max(0.3, (weftMod / 480) * ov.weftStretch));
    const shearScale = Math.min(3.5, Math.max(0.3, ((warpScale + weftScale) * 0.5) * ov.shearStiffness));
    const drapeCoeff = this.fabric.directional.bias.drapeCoefficient ?? 0.45;
    const bendScale = Math.min(4.0, Math.max(0.25, (drapeCoeff / 0.45) * ov.bendingStiffness));

    // CLO3D Strengthen multiplies bending + structural stiffness for crisp flat draping
    const strengthenMult = this.strengthenActive ? 4.5 : 1.0;

    // Woven textile warp/weft constraints are near-inextensible; shear/bending stay supple for folds
    for (let i = 0; i < this.springs.length; i++) {
      const sp = this.springs[i];
      if (sp.kind === 'warp') {
        sp.compliance = 0.0000045 / (warpScale * strengthenMult);
      } else if (sp.kind === 'weft') {
        sp.compliance = 0.0000055 / (weftScale * strengthenMult);
      } else if (sp.kind === 'seam') {
        sp.compliance = 0.0000035 / (warpScale * strengthenMult);
        sp.restLength = sp.baseRestLength * Math.max(0.72, Math.min(1.18, ov.seamTension));
      } else if (sp.kind === 'shear') {
        sp.compliance = 0.00014 / (shearScale * strengthenMult);
      } else if (sp.kind === 'bend-warp') {
        sp.compliance = 0.0018 / (bendScale * strengthenMult);
      } else {
        sp.compliance = 0.0022 / (bendScale * strengthenMult);
      }
    }
  }

  public step(revisionId: number, dtSec: number): SimulationFrameOutput | null {
    if (!this.config || !this.fabric || this.positions.length === 0) return null;
    if (revisionId !== this.revisionId) return null;

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.frozenActive) {
      this.recomputeNormals();
      this.computeFitFieldMaps();
      return this.buildFrameOutput(false, 0);
    }

    const clampedDt = Math.min(0.025, Math.max(0.004, dtSec));
    const substeps = Math.max(2, Math.min(10, this.config.substeps || 4));
    const subDt = clampedDt / substeps;
    const subDtSq = subDt * subDt;
    const constraintIterations = this.particleDistanceMm <= 12 ? 3 : 2;
    this.simTimeSec += clampedDt;

    const ov = this.physicsOverride;
    const effectiveGsm = this.fabric.gsm * ov.weightScale;
    const gsmFactor = Math.min(1.6, Math.max(0.55, effectiveGsm / 300));
    const gravityY = (this.config.gravityY || -9.81) * (0.85 + 0.15 * gsmFactor);
    const drapeCoeff = this.fabric.directional.bias.drapeCoefficient ?? 0.45;
    const baseDamp = 0.978 - (1 - drapeCoeff) * 0.014;
    const damping = Math.min(
      0.992,
      Math.max(0.92, baseDamp - (ov.damping - 1.0) * 0.035 - (this.strengthenActive ? 0.012 : 0))
    );
    const frictionRetain = Math.max(0.15, Math.min(0.95, 1 - ov.friction * 0.65));

    // Precompute aerodynamic wind vector
    let windX = 0;
    let windZ = 0;
    let windActive = false;
    if (this.wind.enabled && this.wind.speedMps > 0.05) {
      windActive = true;
      const rad = (this.wind.azimuthDeg * Math.PI) / 180;
      const gust =
        1 +
        this.wind.turbulence *
          (0.55 * Math.sin(this.simTimeSec * 2.8) + 0.45 * Math.cos(this.simTimeSec * 4.9));
      const mag = this.wind.speedMps * Math.max(0.2, gust);
      windX = Math.sin(rad) * mag;
      windZ = Math.cos(rad) * mag;
    }

    const pos = this.positions;
    const prev = this.prevPositions;
    const norm = this.normals;
    const invM = this.invMass;
    const nVerts = pos.length / 3;
    const measurements = this.config.measurements;
    const poseId = this.config.poseId;
    const grab = this.grabHandle;

    for (let s = 0; s < substeps; s++) {
      // 1. Verlet integration + gravity + aerodynamic wind force
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const x = pos[i3];
        const y = pos[i3 + 1];
        const z = pos[i3 + 2];

        const vx = (x - prev[i3]) * damping;
        const vy = (y - prev[i3 + 1]) * damping;
        const vz = (z - prev[i3 + 2]) * damping;

        prev[i3] = x;
        prev[i3 + 1] = y;
        prev[i3 + 2] = z;

        let ax = 0;
        let ay = gravityY;
        let az = 0;

        if (windActive) {
          const nx = norm[i3];
          const ny = norm[i3 + 1];
          const nz = norm[i3 + 2];
          const dot = windX * nx + windZ * nz;
          const aeroScale = 0.42 / Math.max(0.45, gsmFactor);
          ax += (windX * 0.28 + nx * dot * 0.72) * aeroScale;
          ay += ny * dot * 0.35 * aeroScale;
          az += (windZ * 0.28 + nz * dot * 0.72) * aeroScale;
        }

        pos[i3] = x + vx + ax * subDtSq;
        pos[i3 + 1] = y + vy + ay * subDtSq;
        pos[i3 + 2] = z + vz + az * subDtSq;
      }

      // 1b. Live CLO3D Grab & Pull soft radial coupling
      if (grab && grab.vertexIndex >= 0 && grab.vertexIndex < nVerts) {
        const g3 = grab.vertexIndex * 3;
        const gx = pos[g3];
        const gy = pos[g3 + 1];
        const gz = pos[g3 + 2];
        const dxTarget = grab.targetPos[0] - gx;
        const dyTarget = grab.targetPos[1] - gy;
        const dzTarget = grab.targetPos[2] - gz;
        const rad = Math.max(0.05, grab.radiusM);
        const invTwoRadSq = 1 / (2 * rad * rad);

        for (let i = 0; i < nVerts; i++) {
          if (invM[i] <= 0) continue;
          const i3 = i * 3;
          const rx = pos[i3] - gx;
          const ry = pos[i3 + 1] - gy;
          const rz = pos[i3 + 2] - gz;
          const distSq = rx * rx + ry * ry + rz * rz;
          if (distSq > rad * rad * 4) continue;
          const weight = Math.exp(-distSq * invTwoRadSq) * 0.42;
          pos[i3] += dxTarget * weight;
          pos[i3 + 1] += dyTarget * weight;
          pos[i3 + 2] += dzTarget * weight;
        }
      }

      // 2. Multi-iteration Anisotropic XPBD Gauss-Seidel projection (prevents rubber-band sag!)
      for (let iter = 0; iter < constraintIterations; iter++) {
        for (let c = 0; c < this.springs.length; c++) {
          const sp = this.springs[c];
          const wa = invM[sp.a];
          const wb = invM[sp.b];
          const wSum = wa + wb;
          if (wSum <= 0) continue;

          const a3 = sp.a * 3;
          const b3 = sp.b * 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 1e-6) continue;

          const diff = dist - sp.restLength;
          const alpha = sp.compliance / Math.max(1e-7, subDtSq);
          const lambda = diff / (wSum + alpha);
          const invDist = 1 / dist;

          const cx = dx * invDist * lambda;
          const cy = dy * invDist * lambda;
          const cz = dz * invDist * lambda;

          if (wa > 0) {
            pos[a3] += cx * wa;
            pos[a3 + 1] += cy * wa;
            pos[a3 + 2] += cz * wa;
          }
          if (wb > 0) {
            pos[b3] -= cx * wb;
            pos[b3 + 1] -= cy * wb;
            pos[b3 + 2] -= cz * wb;
          }
        }
      }

      // 2a. Long-range inextensible warp tether pass (Müller Ten-Minute-Physics XPBD anti-sag)
      // Guarantees woven cloth never rubber-band stretches past realistic textile yield (~3.5%)
      const maxWarpStretchRatio =
        this.strengthenActive ? 1.015 : 1.0 + Math.min(0.06, 0.028 / Math.max(0.4, ov.warpStretch));
      const cols = this.gridCols;
      const rings = this.gridRings;
      for (let c = 0; c < cols; c++) {
        const top3 = c * 3;
        const tx = pos[top3];
        const ty = pos[top3 + 1];
        const tz = pos[top3 + 2];
        const rtx = this.restPositions[top3];
        const rty = this.restPositions[top3 + 1];
        const rtz = this.restPositions[top3 + 2];
        for (let r = 1; r <= rings; r++) {
          const idx = r * cols + c;
          if (invM[idx] <= 0) continue;
          const i3 = idx * 3;
          const restDrop = Math.hypot(
            this.restPositions[i3] - rtx,
            this.restPositions[i3 + 1] - rty,
            this.restPositions[i3 + 2] - rtz
          );
          const maxDist = restDrop * maxWarpStretchRatio;
          const dx = pos[i3] - tx;
          const dy = pos[i3 + 1] - ty;
          const dz = pos[i3 + 2] - tz;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > maxDist && dist > 1e-6) {
            const scale = maxDist / dist;
            pos[i3] = tx + dx * scale;
            pos[i3 + 1] = ty + dy * scale;
            pos[i3 + 2] = tz + dz * scale;
          }
        }
      }

      // 2b. CLO3D Tack / Basting stitch constraints (pulls two cloth vertices cleanly together)
      for (let t = 0; t < this.tacks.length; t++) {
        const tack = this.tacks[t];
        if (
          tack.vertexA < 0 ||
          tack.vertexA >= nVerts ||
          tack.vertexB < 0 ||
          tack.vertexB >= nVerts
        ) {
          continue;
        }
        const wa = invM[tack.vertexA];
        const wb = invM[tack.vertexB];
        const wSum = wa + wb;
        if (wSum <= 0) continue;

        const a3 = tack.vertexA * 3;
        const b3 = tack.vertexB * 3;
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist <= tack.restLength || dist < 1e-6) continue;

        const diff = dist - tack.restLength;
        const alpha = 0.00025 / Math.max(1e-7, subDtSq);
        const lambda = diff / (wSum + alpha);
        const invDist = 1 / dist;
        const cx = dx * invDist * lambda;
        const cy = dy * invDist * lambda;
        const cz = dz * invDist * lambda;

        if (wa > 0) {
          pos[a3] += cx * wa;
          pos[a3 + 1] += cy * wa;
          pos[a3 + 2] += cz * wa;
        }
        if (wb > 0) {
          pos[b3] -= cx * wb;
          pos[b3 + 1] -= cy * wb;
          pos[b3 + 2] -= cz * wb;
        }
      }

      // 3. Pose-aware parametric dress-form avatar collision + fabric friction
      const minClearanceM = 0.008 + (ov.thicknessMm - 1.4) * 0.0012;
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const x = pos[i3];
        const y = pos[i3 + 1];
        const z = pos[i3 + 2];

        // Floor plane collision
        if (y < 0.02) {
          pos[i3 + 1] = 0.02;
        }

        const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
        const poseOff = evaluatePoseCenterOffsetAtY(y, poseId);
        const lx = x - poseOff.cx;
        const lz = z - poseOff.cz;
        const targetRx = rx + minClearanceM;
        const targetRz = rz * poseOff.zScale + minClearanceM;
        const normSq = (lx * lx) / (targetRx * targetRx) + (lz * lz) / (targetRz * targetRz);
        if (normSq < 1.0 && normSq > 1e-8) {
          const scale = 1.0 / Math.sqrt(normSq);
          const nx = poseOff.cx + lx * scale;
          const nz = poseOff.cz + lz * scale;
          pos[i3] = nx;
          pos[i3 + 2] = nz;
          // Tangential friction damping on body contact
          prev[i3] = nx - (nx - prev[i3]) * frictionRetain;
          prev[i3 + 1] = pos[i3 + 1] - (pos[i3 + 1] - prev[i3 + 1]) * frictionRetain;
          prev[i3 + 2] = nz - (nz - prev[i3 + 2]) * frictionRetain;
        }
      }

      // 4. Enforce user cloth pins strictly
      for (let p = 0; p < this.pins.length; p++) {
        const pin = this.pins[p];
        if (pin.vertexIndex >= 0 && pin.vertexIndex < nVerts) {
          const i3 = pin.vertexIndex * 3;
          pos[i3] = pin.position[0];
          pos[i3 + 1] = pin.position[1];
          pos[i3 + 2] = pin.position[2];
        }
      }
    }

    this.iterationCount += 1;
    this.recomputeNormals();
    this.computeFitFieldMaps();

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return this.buildFrameOutput(false, t1 - t0);
  }

  private buildGarmentMesh(config: SimulationConfig): void {
    const isSkirt = config.garmentCategory === 'skirt';
    const { rings, cols } = meshGridForParticleDistance(isSkirt, this.particleDistanceMm);
    this.gridRings = rings;
    this.gridCols = cols;

    const yTop = isSkirt ? 1.04 : 1.38;
    const skirtLenM = Math.min(0.72, Math.max(0.38, (config.measurements.skirtLength || 60) / 100));
    const yBottom = isSkirt ? Math.max(0.34, yTop - skirtLenM) : 0.88;

    const isALine =
      config.silhouette.toLowerCase().includes('a-line') ||
      config.silhouette.toLowerCase().includes('flare');
    const proposalPerturb =
      config.meshSource === 'proposal-preview' ? (config.proposalScaleDelta ?? 0.045) : 0;

    const vCount = (rings + 1) * cols;
    this.positions = new Float32Array(vCount * 3);
    this.restPositions = new Float32Array(vCount * 3);
    this.prevPositions = new Float32Array(vCount * 3);
    this.normals = new Float32Array(vCount * 3);
    this.uvs = new Float32Array(vCount * 2);
    this.stressMap = new Float32Array(vCount);
    this.strainMap = new Float32Array(vCount);
    this.pressureMap = new Float32Array(vCount);
    this.easeMap = new Float32Array(vCount);
    this.baseInvMass = new Float32Array(vCount);
    this.invMass = new Float32Array(vCount);

    const fabricEaseM = (config.fabric.recommendedEaseCm.hip || 4.0) / (100 * 2 * Math.PI);

    for (let r = 0; r <= rings; r++) {
      const vFrac = r / rings;
      const y = yTop + (yBottom - yTop) * vFrac;
      const avatar = evaluateAvatarRadiusAtY(y, config.measurements);

      const flareM = isSkirt
        ? (isALine ? 0.095 : 0.042) * Math.pow(vFrac, 1.35)
        : 0.018 * vFrac;
      const easeM = 0.014 + fabricEaseM * 0.55 + flareM + proposalPerturb * (0.35 + 0.65 * vFrac);

      for (let c = 0; c < cols; c++) {
        const uFrac = c / cols;
        const theta = uFrac * Math.PI * 2;
        const pleatWave =
          isSkirt && vFrac > 0.25
            ? Math.sin(theta * 6) * 0.008 * Math.pow(vFrac, 1.5)
            : Math.sin(theta * 4) * 0.003 * vFrac;

        const rx = avatar.rx + easeM + pleatWave;
        const rz = avatar.rz + easeM + pleatWave;

        const x = Math.sin(theta) * rx;
        const z = Math.cos(theta) * rz;

        const idx = r * cols + c;
        const i3 = idx * 3;
        this.positions[i3] = x;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = z;

        this.restPositions[i3] = x;
        this.restPositions[i3 + 1] = y;
        this.restPositions[i3 + 2] = z;

        this.prevPositions[i3] = x;
        this.prevPositions[i3 + 1] = y;
        this.prevPositions[i3 + 2] = z;

        this.uvs[idx * 2] = uFrac * 2.0;
        this.uvs[idx * 2 + 1] = 1 - vFrac;

        this.baseInvMass[idx] = r === 0 ? 0 : 1.0;
      }
    }

    // Build triangles (wrapped cylinder topology)
    const triIndices: number[] = [];
    for (let r = 0; r < rings; r++) {
      for (let c = 0; c < cols; c++) {
        const cNext = (c + 1) % cols;
        const a = r * cols + c;
        const b = r * cols + cNext;
        const d = (r + 1) * cols + c;
        const e = (r + 1) * cols + cNext;
        triIndices.push(a, d, b);
        triIndices.push(b, d, e);
      }
    }
    this.indices = new Uint32Array(triIndices);

    // Identify 3D panel seam columns (Center Front, Left Side, Center Back, Right Side)
    const seamCols = new Set<number>([
      0,
      Math.floor(cols * 0.25),
      Math.floor(cols * 0.5),
      Math.floor(cols * 0.75)
    ]);
    const seamEdgeList: number[] = [];

    // Build anisotropic warp, weft, seam, shear, and bending springs
    const springs: SpringConstraint[] = [];
    const addSpring = (a: number, b: number, kind: SpringConstraint['kind']) => {
      const a3 = a * 3;
      const b3 = b * 3;
      const dx = this.restPositions[b3] - this.restPositions[a3];
      const dy = this.restPositions[b3 + 1] - this.restPositions[a3 + 1];
      const dz = this.restPositions[b3 + 2] - this.restPositions[a3 + 2];
      const restLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
      springs.push({
        a,
        b,
        restLength,
        baseRestLength: restLength,
        compliance: 0.00018,
        kind
      });
    };

    for (let r = 0; r <= rings; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const right = r * cols + ((c + 1) % cols);
        const isWaistOrHem = r === 0 || r === rings;
        addSpring(idx, right, isWaistOrHem ? 'seam' : 'weft');
        if (isWaistOrHem) {
          seamEdgeList.push(idx, right);
        }

        if (r < rings) {
          const down = (r + 1) * cols + c;
          const downRight = (r + 1) * cols + ((c + 1) % cols);
          const downLeft = (r + 1) * cols + ((c - 1 + cols) % cols);
          const isVerticalSeam = seamCols.has(c);
          addSpring(idx, down, isVerticalSeam ? 'seam' : 'warp');
          if (isVerticalSeam) {
            seamEdgeList.push(idx, down);
          }
          addSpring(idx, downRight, 'shear');
          addSpring(idx, downLeft, 'shear');
        }
        if (r + 2 <= rings) {
          addSpring(idx, (r + 2) * cols + c, 'bend-warp');
        }
        if (c % 2 === 0) {
          addSpring(idx, r * cols + ((c + 2) % cols), 'bend-weft');
        }
      }
    }
    this.springs = springs;
    this.seamEdges = new Uint32Array(seamEdgeList);
    this.recomputeSpringCompliances();

    // Map real workspace PatternPieces onto panel descriptors
    const activePieces = config.pieces.length > 0 ? config.pieces : [];
    const panelCount = Math.max(1, Math.min(activePieces.length || 2, 4));
    const trisTotal = this.indices.length / 3;
    const trisPerPanel = Math.floor(trisTotal / panelCount);
    const vertsPerPanel = Math.floor(vCount / panelCount);
    const descriptors: GarmentPanelDescriptor[] = [];

    for (let p = 0; p < panelCount; p++) {
      const piece = activePieces[p];
      descriptors.push({
        pieceId: piece?.id ?? `panel-${p + 1}`,
        pieceCode: piece?.pieceCode ?? `P${p + 1}`,
        name: piece?.name ?? (p === 0 ? 'Front Panel' : 'Back Panel'),
        vertexStart: p * vertsPerPanel,
        vertexCount: p === panelCount - 1 ? vCount - p * vertsPerPanel : vertsPerPanel,
        triangleStart: p * trisPerPanel,
        triangleCount: p === panelCount - 1 ? trisTotal - p * trisPerPanel : trisPerPanel,
        colorHex: PANEL_SWATCH_PALETTE[p % PANEL_SWATCH_PALETTE.length]
      });
    }
    this.panels = descriptors;
  }

  private applyPins(): void {
    this.invMass.set(this.baseInvMass);
    const nVerts = this.positions.length / 3;
    for (const pin of this.pins) {
      if (pin.vertexIndex >= 0 && pin.vertexIndex < nVerts) {
        this.invMass[pin.vertexIndex] = 0;
        const i3 = pin.vertexIndex * 3;
        this.positions[i3] = pin.position[0];
        this.positions[i3 + 1] = pin.position[1];
        this.positions[i3 + 2] = pin.position[2];
        this.prevPositions[i3] = pin.position[0];
        this.prevPositions[i3 + 1] = pin.position[1];
        this.prevPositions[i3 + 2] = pin.position[2];
      }
    }
  }

  private recomputeNormals(): void {
    const pos = this.positions;
    const norm = this.normals;
    const idx = this.indices;
    norm.fill(0);

    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const c = idx[i + 2] * 3;

      const abx = pos[b] - pos[a];
      const aby = pos[b + 1] - pos[a + 1];
      const abz = pos[b + 2] - pos[a + 2];

      const acx = pos[c] - pos[a];
      const acy = pos[c + 1] - pos[a + 1];
      const acz = pos[c + 2] - pos[a + 2];

      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      norm[a] += nx;
      norm[a + 1] += ny;
      norm[a + 2] += nz;
      norm[b] += nx;
      norm[b + 1] += ny;
      norm[b + 2] += nz;
      norm[c] += nx;
      norm[c + 1] += ny;
      norm[c + 2] += nz;
    }

    for (let i = 0; i < norm.length; i += 3) {
      const len = Math.sqrt(
        norm[i] * norm[i] + norm[i + 1] * norm[i + 1] + norm[i + 2] * norm[i + 2]
      );
      if (len > 1e-6) {
        const inv = 1 / len;
        norm[i] *= inv;
        norm[i + 1] *= inv;
        norm[i + 2] *= inv;
      } else {
        norm[i + 1] = 1;
      }
    }
  }

  private computeFitFieldMaps(): void {
    if (!this.config || !this.fabric) return;
    const pos = this.positions;
    const nVerts = pos.length / 3;
    const measurements = this.config.measurements;
    const poseId = this.config.poseId;
    const warpMod = Math.max(150, this.fabric.directional.warp.tensileModulusN ?? 480);
    const weftMod = Math.max(120, this.fabric.directional.weft.tensileModulusN ?? warpMod * 0.88);
    const thicknessM = Math.max(0.0004, this.physicsOverride.thicknessMm * 0.001);

    this.strainMap.fill(0);
    this.stressMap.fill(0);
    const counts = new Uint16Array(nVerts);

    // Anisotropic strain (%) and internal tensile stress (kPa) from warp/weft/seam springs
    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.kind !== 'warp' && sp.kind !== 'weft' && sp.kind !== 'seam') continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const strainRatio = Math.abs(dist - sp.baseRestLength) / Math.max(1e-5, sp.baseRestLength);
      const strainPct = strainRatio * 100;
      const modulus = sp.kind === 'weft' ? weftMod : warpMod;
      // CLO3D Stress Map scale (0..100 kPa): internal tensile stress per unit cross-section area
      const stressKpa = Math.min(100, (strainRatio * modulus) / (thicknessM * 320));

      this.strainMap[sp.a] += strainPct;
      this.strainMap[sp.b] += strainPct;
      this.stressMap[sp.a] += stressKpa;
      this.stressMap[sp.b] += stressKpa;
      counts[sp.a] += 1;
      counts[sp.b] += 1;
    }

    for (let i = 0; i < nVerts; i++) {
      if (counts[i] > 0) {
        this.strainMap[i] /= counts[i];
        this.stressMap[i] /= counts[i];
      }
      const i3 = i * 3;
      const x = pos[i3];
      const y = pos[i3 + 1];
      const z = pos[i3 + 2];
      const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
      const poseOff = evaluatePoseCenterOffsetAtY(y, poseId);
      const lx = x - poseOff.cx;
      const lz = z - poseOff.cz;
      const rActual = Math.sqrt(lx * lx + lz * lz);
      const theta = Math.atan2(lx, lz);
      const rBody = Math.sqrt(
        Math.pow(Math.sin(theta) * rx, 2) + Math.pow(Math.cos(theta) * rz * poseOff.zScale, 2)
      );
      const radialGapCm = (rActual - rBody) * 100;
      this.easeMap[i] = radialGapCm * 2 * Math.PI * 0.35;
      const contactFactor = Math.max(0, 1 - Math.max(0, radialGapCm) / 1.4);
      this.pressureMap[i] = contactFactor * (0.45 + this.strainMap[i] * 0.28 + this.stressMap[i] * 0.025);
    }
  }

  private buildFrameOutput(includeTopology: boolean, stepTimeMs: number): SimulationFrameOutput {
    const nVerts = this.positions.length / 3;
    let maxStress = 0;
    let maxStrain = 0;
    let sumPressure = 0;
    let minEase = Infinity;
    let sumEase = 0;

    for (let i = 0; i < nVerts; i++) {
      if (this.stressMap[i] > maxStress) maxStress = this.stressMap[i];
      if (this.strainMap[i] > maxStrain) maxStrain = this.strainMap[i];
      sumPressure += this.pressureMap[i];
      if (this.easeMap[i] < minEase) minEase = this.easeMap[i];
      sumEase += this.easeMap[i];
    }

    const metrics: SimulationMetrics = {
      maxStressKpa: Number(maxStress.toFixed(1)),
      maxStrainPct: Number(maxStrain.toFixed(2)),
      avgPressureKpa: Number((nVerts > 0 ? sumPressure / nVerts : 0).toFixed(2)),
      minEaseCm: Number((Number.isFinite(minEase) ? minEase : 0).toFixed(2)),
      avgEaseCm: Number((nVerts > 0 ? sumEase / nVerts : 0).toFixed(2)),
      stepTimeMs: Number(stepTimeMs.toFixed(2)),
      iterationCount: this.iterationCount,
      vertexCount: nVerts,
      triangleCount: this.indices.length / 3,
      activePinCount: this.pins.length,
      activeTackCount: this.tacks.length,
      particleDistanceMm: this.particleDistanceMm
    };

    return {
      revisionId: this.revisionId,
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: includeTopology ? new Uint32Array(this.indices) : undefined,
      uvs: includeTopology ? new Float32Array(this.uvs) : undefined,
      seamEdges: includeTopology ? new Uint32Array(this.seamEdges) : undefined,
      stressMap: new Float32Array(this.stressMap),
      strainMap: new Float32Array(this.strainMap),
      pressureMap: new Float32Array(this.pressureMap),
      easeMap: new Float32Array(this.easeMap),
      panels: includeTopology ? [...this.panels] : undefined,
      metrics
    };
  }
}
