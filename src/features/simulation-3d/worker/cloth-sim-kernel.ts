/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * NP2-W3 Phase 1 — Pure Deterministic Cloth Drape Kernel
 *
 * Zero DOM, zero React, zero Three.js dependencies.
 * Executes inside the dedicated Web Worker (`cloth-sim.worker.ts`) and can be
 * unit-tested directly under Node (`node:test`) for determinism and stability.
 */

import type { BodyMeasurements } from '../../../types';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type {
  ClothPin,
  GarmentPanelDescriptor,
  SimulationConfig,
  SimulationFrameOutput,
  SimulationMetrics
} from '../ports/simulation-ports';

interface SpringConstraint {
  readonly a: number;
  readonly b: number;
  readonly restLength: number;
  readonly compliance: number;
  readonly kind: 'structural' | 'shear' | 'bend';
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
  // Convert circumferences in cm to semi-axes in meters (ellipse approx C ≈ pi * (a+b))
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
    { y: 0.84, rx: hipRx, rz: hipRz },         // High Hip / Full Hip
    { y: 1.04, rx: waistRx, rz: waistRz },     // Natural Waist
    { y: 1.24, rx: bustRx, rz: bustRz },       // Full Bust
    { y: 1.38, rx: shoulderRx, rz: shoulderRz }, // Shoulder
    { y: 1.46, rx: 0.068, rz: 0.064 }          // Neck base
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
      // Smoothstep interpolation for natural tailoring dress-form silhouette
      const st = t * t * (3 - 2 * t);
      return {
        rx: s0.rx + (s1.rx - s0.rx) * st,
        rz: s0.rz + (s1.rz - s0.rz) * st
      };
    }
  }
  return { rx: waistRx, rz: waistRz };
}

export class ClothSimKernel {
  private config: SimulationConfig | null = null;
  private fabric: EnhancedFabricProperty | null = null;
  private positions = new Float32Array(0);
  private restPositions = new Float32Array(0);
  private prevPositions = new Float32Array(0);
  private normals = new Float32Array(0);
  private indices = new Uint32Array(0);
  private uvs = new Float32Array(0);
  private strainMap = new Float32Array(0);
  private pressureMap = new Float32Array(0);
  private easeMap = new Float32Array(0);
  private invMass = new Float32Array(0);
  private baseInvMass = new Float32Array(0);
  private springs: SpringConstraint[] = [];
  private panels: GarmentPanelDescriptor[] = [];
  private pins: ClothPin[] = [];
  private iterationCount = 0;
  private revisionId = 0;

  public initialize(config: SimulationConfig, pins: readonly ClothPin[]): SimulationFrameOutput {
    this.config = config;
    this.fabric = config.fabric;
    this.revisionId = config.revisionId;
    this.iterationCount = 0;
    this.pins = [...pins];

    this.buildGarmentMesh(config);
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();

    return this.buildFrameOutput(true, 0);
  }

  public updateFabric(fabric: EnhancedFabricProperty): void {
    this.fabric = fabric;
    if (!this.config) return;
    // Update spring compliances based on fabric tensile modulus & bias drape coefficient
    const warpMod = Math.max(150, fabric.directional.warp.tensileModulusN ?? 480);
    const stiffnessScale = Math.min(2.2, Math.max(0.45, warpMod / 480));
    const drapeCoeff = fabric.directional.bias.drapeCoefficient ?? 0.45;
    const bendScale = Math.min(2.0, Math.max(0.35, drapeCoeff / 0.45));
    this.springs = this.springs.map(s => ({
      ...s,
      compliance:
        s.kind === 'structural'
          ? 0.00018 / stiffnessScale
          : s.kind === 'shear'
            ? 0.0006 / stiffnessScale
            : 0.0028 / bendScale
    }));
  }

  public setPins(pins: readonly ClothPin[]): void {
    this.pins = [...pins];
    this.applyPins();
  }

  public reset(): SimulationFrameOutput | null {
    if (!this.config) return null;
    this.positions.set(this.restPositions);
    this.prevPositions.set(this.restPositions);
    this.iterationCount = 0;
    this.applyPins();
    this.recomputeNormals();
    this.computeFitFieldMaps();
    return this.buildFrameOutput(false, 0);
  }

  public step(revisionId: number, dtSec: number): SimulationFrameOutput | null {
    if (!this.config || !this.fabric || this.positions.length === 0) return null;
    if (revisionId !== this.revisionId) return null;

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const clampedDt = Math.min(0.025, Math.max(0.004, dtSec));
    const substeps = Math.max(2, Math.min(8, this.config.substeps || 4));
    const subDt = clampedDt / substeps;
    const subDtSq = subDt * subDt;

    // Fabric-driven damping & weight modulation
    const gsmFactor = Math.min(1.35, Math.max(0.65, this.fabric.gsm / 300));
    const gravityY = (this.config.gravityY || -9.81) * (0.85 + 0.15 * gsmFactor);
    const drapeCoeff = this.fabric.directional.bias.drapeCoefficient ?? 0.45;
    const damping = Math.min(0.988, Math.max(0.945, 0.978 - (1 - drapeCoeff) * 0.014));
    const pos = this.positions;
    const prev = this.prevPositions;
    const invM = this.invMass;
    const nVerts = pos.length / 3;
    const measurements = this.config.measurements;

    for (let s = 0; s < substeps; s++) {
      // 1. Verlet integration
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

        pos[i3] = x + vx;
        pos[i3 + 1] = y + vy + gravityY * subDtSq;
        pos[i3 + 2] = z + vz;
      }

      // 2. XPBD distance constraints (structural + shear + bend)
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

      // 3. Parametric dress-form avatar collision + ease clearance
      const minClearanceM = 0.008;
      for (let i = 0; i < nVerts; i++) {
        if (invM[i] <= 0) continue;
        const i3 = i * 3;
        const x = pos[i3];
        const y = pos[i3 + 1];
        const z = pos[i3 + 2];

        const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
        const targetRx = rx + minClearanceM;
        const targetRz = rz + minClearanceM;
        const normSq = (x * x) / (targetRx * targetRx) + (z * z) / (targetRz * targetRz);
        if (normSq < 1.0 && normSq > 1e-8) {
          const scale = 1.0 / Math.sqrt(normSq);
          pos[i3] = x * scale;
          pos[i3 + 2] = z * scale;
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
    const rings = isSkirt ? 24 : 26;
    const cols = 36; // 36 circumferential columns -> 25*36 = 900 vertices (~1,728 tris)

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
    this.strainMap = new Float32Array(vCount);
    this.pressureMap = new Float32Array(vCount);
    this.easeMap = new Float32Array(vCount);
    this.baseInvMass = new Float32Array(vCount);
    this.invMass = new Float32Array(vCount);

    const fabricEaseM =
      (config.fabric.recommendedEaseCm.hip || 4.0) / (100 * 2 * Math.PI);

    for (let r = 0; r <= rings; r++) {
      const vFrac = r / rings; // 0 = top, 1 = hem
      const y = yTop + (yBottom - yTop) * vFrac;
      const avatar = evaluateAvatarRadiusAtY(y, config.measurements);

      // Add graceful tailored ease + A-line flare toward hem + optional proposal preview delta
      const flareM = isSkirt
        ? (isALine ? 0.095 : 0.042) * Math.pow(vFrac, 1.35)
        : 0.018 * vFrac;
      const easeM = 0.014 + fabricEaseM * 0.55 + flareM + proposalPerturb * (0.35 + 0.65 * vFrac);

      // Gentle hem pleat wave for authentic couture drape initialization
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

        // Anchor top waistband / shoulder seam ring so garment hangs naturally from form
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

    // Build structural, shear, and bending springs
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
        compliance: kind === 'structural' ? 0.00018 : kind === 'shear' ? 0.0006 : 0.0028,
        kind
      });
    };

    for (let r = 0; r <= rings; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const right = r * cols + ((c + 1) % cols);
        addSpring(idx, right, 'structural');

        if (r < rings) {
          const down = (r + 1) * cols + c;
          const downRight = (r + 1) * cols + ((c + 1) % cols);
          const downLeft = (r + 1) * cols + ((c - 1 + cols) % cols);
          addSpring(idx, down, 'structural');
          addSpring(idx, downRight, 'shear');
          addSpring(idx, downLeft, 'shear');
        }
        if (r + 2 <= rings) {
          addSpring(idx, (r + 2) * cols + c, 'bend');
        }
        if (c % 2 === 0) {
          addSpring(idx, r * cols + ((c + 2) % cols), 'bend');
        }
      }
    }
    this.springs = springs;
    this.updateFabric(config.fabric);

    // Map real workspace PatternPieces onto panel descriptors for picking & scene tree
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

    this.strainMap.fill(0);
    const counts = new Uint16Array(nVerts);

    // Strain from structural springs
    for (let c = 0; c < this.springs.length; c++) {
      const sp = this.springs[c];
      if (sp.kind !== 'structural') continue;
      const a3 = sp.a * 3;
      const b3 = sp.b * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const strainPct = Math.abs(dist - sp.restLength) / Math.max(1e-5, sp.restLength) * 100;
      this.strainMap[sp.a] += strainPct;
      this.strainMap[sp.b] += strainPct;
      counts[sp.a] += 1;
      counts[sp.b] += 1;
    }

    for (let i = 0; i < nVerts; i++) {
      if (counts[i] > 0) {
        this.strainMap[i] /= counts[i];
      }
      const i3 = i * 3;
      const x = pos[i3];
      const y = pos[i3 + 1];
      const z = pos[i3 + 2];
      const { rx, rz } = evaluateAvatarRadiusAtY(y, measurements);
      const rActual = Math.sqrt(x * x + z * z);
      const theta = Math.atan2(x, z);
      const rBody = Math.sqrt(
        Math.pow(Math.sin(theta) * rx, 2) + Math.pow(Math.cos(theta) * rz, 2)
      );
      const radialGapCm = (rActual - rBody) * 100;
      this.easeMap[i] = radialGapCm * 2 * Math.PI * 0.35;
      // Contact pressure estimate (kPa) when cloth approaches body closely
      const contactFactor = Math.max(0, 1 - Math.max(0, radialGapCm) / 1.4);
      this.pressureMap[i] = contactFactor * (0.45 + this.strainMap[i] * 0.28);
    }
  }

  private buildFrameOutput(includeTopology: boolean, stepTimeMs: number): SimulationFrameOutput {
    const nVerts = this.positions.length / 3;
    let maxStrain = 0;
    let sumPressure = 0;
    let minEase = Infinity;
    let sumEase = 0;

    for (let i = 0; i < nVerts; i++) {
      if (this.strainMap[i] > maxStrain) maxStrain = this.strainMap[i];
      sumPressure += this.pressureMap[i];
      if (this.easeMap[i] < minEase) minEase = this.easeMap[i];
      sumEase += this.easeMap[i];
    }

    const metrics: SimulationMetrics = {
      maxStrainPct: Number(maxStrain.toFixed(2)),
      avgPressureKpa: Number((nVerts > 0 ? sumPressure / nVerts : 0).toFixed(2)),
      minEaseCm: Number((Number.isFinite(minEase) ? minEase : 0).toFixed(2)),
      avgEaseCm: Number((nVerts > 0 ? sumEase / nVerts : 0).toFixed(2)),
      stepTimeMs: Number(stepTimeMs.toFixed(2)),
      iterationCount: this.iterationCount,
      vertexCount: nVerts,
      triangleCount: this.indices.length / 3,
      activePinCount: this.pins.length
    };

    return {
      revisionId: this.revisionId,
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: includeTopology ? new Uint32Array(this.indices) : undefined,
      uvs: includeTopology ? new Float32Array(this.uvs) : undefined,
      strainMap: new Float32Array(this.strainMap),
      pressureMap: new Float32Array(this.pressureMap),
      easeMap: new Float32Array(this.easeMap),
      panels: includeTopology ? [...this.panels] : undefined,
      metrics
    };
  }
}
