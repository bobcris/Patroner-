/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PATRONER FSSE — Persistent Versioned Material Profile Repository
 *
 * Manages versioned `MaterialProfileRecord` instances using Patroner's local persistence
 * layer (`localStorage` in browser, in-memory fallback in Node/tests) with deterministic
 * JSON import/export, profile duplication, versioning, and seeded reference profiles.
 */

import { homogenizeTextileRuc } from './homogenization-engine';
import { REFERENCE_TEXTILE_SAMPLES } from './reference-datasets';
import {
  deserializeMaterialProfile,
  serializeMaterialProfile,
  TEXTILE_SCHEMA_VERSION,
  type MaterialProfileRecord,
  type TextileDefinition
} from './textile-schema';
import { generateTextileRuc } from './validation-suite';

const STORAGE_KEY = 'patroner:fsse-material-profiles:v1';

export interface ProfileComparisonRow {
  readonly metric: string;
  readonly unit: string;
  readonly valueA: number;
  readonly valueB: number;
  readonly deltaPct: number;
}

/**
 * Builds and calibrates a versioned MaterialProfileRecord from a TextileDefinition.
 */
export function buildCalibratedMaterialProfile(
  definition: TextileDefinition,
  options?: {
    readonly existingVersion?: number;
    readonly defaultGrainAngleDeg?: number;
    readonly tags?: readonly string[];
    readonly curveSteps?: number;
    readonly relaxationSteps?: number;
  }
): MaterialProfileRecord {
  const ruc = generateTextileRuc(definition);
  const hom = homogenizeTextileRuc(ruc, {
    curveSteps: options?.curveSteps ?? 6,
    relaxationSteps: options?.relaxationSteps ?? 6
  });
  const nowIso = new Date().toISOString();

  return {
    schemaVersion: TEXTILE_SCHEMA_VERSION,
    id: definition.id,
    version: (options?.existingVersion ?? 0) + 1,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    definition,
    constitutive: hom.constitutive,
    calibration: hom.calibration,
    defaultGrainAngleDeg: options?.defaultGrainAngleDeg ?? 0,
    tags: options?.tags ?? [definition.family, definition.subtype, definition.provenance]
  };
}

let cachedReferenceProfiles: MaterialProfileRecord[] | null = null;

/**
 * Lazily calibrates and caches the 6 canonical reference textile profiles.
 */
export function getSeededReferenceProfiles(): readonly MaterialProfileRecord[] {
  if (!cachedReferenceProfiles) {
    cachedReferenceProfiles = REFERENCE_TEXTILE_SAMPLES.map(sample =>
      buildCalibratedMaterialProfile(sample.definition, {
        existingVersion: 0,
        curveSteps: 4,
        relaxationSteps: 4,
        tags: ['reference', sample.definition.family, sample.definition.subtype]
      })
    );
  }
  return cachedReferenceProfiles;
}

export class MaterialProfileStore {
  private profiles = new Map<string, MaterialProfileRecord>();
  private readonly persistToLocalStorage: boolean;

  constructor(options?: { readonly persistToLocalStorage?: boolean; readonly seedReferences?: boolean }) {
    this.persistToLocalStorage = options?.persistToLocalStorage ?? (typeof window !== 'undefined');
    if (options?.seedReferences !== false) {
      for (const ref of getSeededReferenceProfiles()) {
        this.profiles.set(ref.id, ref);
      }
    }
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (!this.persistToLocalStorage || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as unknown;
      if (!Array.isArray(list)) return;
      for (const item of list) {
        const res = deserializeMaterialProfile(JSON.stringify(item));
        if (res.ok && res.profile) {
          this.profiles.set(res.profile.id, res.profile);
        }
      }
    } catch {
      // Ignore corrupt storage entries safely
    }
  }

  private saveToStorage(): void {
    if (!this.persistToLocalStorage || typeof window === 'undefined') return;
    try {
      const customOnly = Array.from(this.profiles.values());
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Quota exceeded or restricted iframe storage — retain in memory
    }
  }

  public list(): MaterialProfileRecord[] {
    return Array.from(this.profiles.values());
  }

  public get(id: string): MaterialProfileRecord | undefined {
    return this.profiles.get(id);
  }

  public save(profile: MaterialProfileRecord): MaterialProfileRecord {
    const existing = this.profiles.get(profile.id);
    const nextVersion = existing ? Math.max(existing.version + 1, profile.version) : Math.max(1, profile.version);
    const stored: MaterialProfileRecord = {
      ...profile,
      version: nextVersion,
      createdAtIso: existing?.createdAtIso ?? profile.createdAtIso,
      updatedAtIso: new Date().toISOString()
    };
    this.profiles.set(stored.id, stored);
    this.saveToStorage();
    return stored;
  }

  public duplicate(id: string, newName?: string): MaterialProfileRecord | null {
    const src = this.profiles.get(id);
    if (!src) return null;
    const suffix = Date.now().toString(36).slice(-4);
    const newId = `${src.id}-copy-${suffix}`;
    const name = newName ?? `${src.definition.name} (Copy)`;
    const dup: MaterialProfileRecord = {
      ...src,
      id: newId,
      version: 1,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
      definition: {
        ...src.definition,
        id: newId,
        name
      }
    };
    this.profiles.set(dup.id, dup);
    this.saveToStorage();
    return dup;
  }

  public delete(id: string): boolean {
    const deleted = this.profiles.delete(id);
    if (deleted) this.saveToStorage();
    return deleted;
  }

  public exportJson(id: string): string | null {
    const p = this.profiles.get(id);
    return p ? serializeMaterialProfile(p) : null;
  }

  public importJson(json: string): { readonly ok: boolean; readonly profile?: MaterialProfileRecord; readonly error?: string } {
    const parsed = deserializeMaterialProfile(json);
    if (!parsed.ok || !parsed.profile) {
      return { ok: false, error: parsed.error };
    }
    const saved = this.save(parsed.profile);
    return { ok: true, profile: saved };
  }
}

/**
 * Generates a structured side-by-side comparison table between two calibrated profiles.
 */
export function compareMaterialProfiles(
  a: MaterialProfileRecord,
  b: MaterialProfileRecord
): ProfileComparisonRow[] {
  const mk = (metric: string, unit: string, vA: number, vB: number): ProfileComparisonRow => ({
    metric,
    unit,
    valueA: Number(vA.toFixed(4)),
    valueB: Number(vB.toFixed(4)),
    deltaPct: Number((((vB - vA) / Math.max(1e-9, Math.abs(vA))) * 100).toFixed(1))
  });

  return [
    mk('Areal Mass', 'g/m²', a.constitutive.arealDensityKgM2 * 1000, b.constitutive.arealDensityKgM2 * 1000),
    mk('Thickness', 'mm', a.constitutive.thicknessM * 1000, b.constitutive.thicknessM * 1000),
    mk('Axis-1 Modulus (Warp/Course)', 'N/m', a.constitutive.e1NM, b.constitutive.e1NM),
    mk('Axis-2 Modulus (Weft/Wale)', 'N/m', a.constitutive.e2NM, b.constitutive.e2NM),
    mk('Shear Modulus G₁₂', 'N/m', a.constitutive.g12NM, b.constitutive.g12NM),
    mk('Bending Rigidity B₁', 'μN·m', a.constitutive.b1Nm * 1e6, b.constitutive.b1Nm * 1e6),
    mk('Bending Rigidity B₂', 'μN·m', a.constitutive.b2Nm * 1e6, b.constitutive.b2Nm * 1e6),
    mk('Poisson Ratio ν₁₂', '—', a.constitutive.nu12, b.constitutive.nu12),
    mk('Elastic Recovery', '%', a.constitutive.elasticRecoveryRatio * 100, b.constitutive.elasticRecoveryRatio * 100),
    mk('Hysteresis Loss', '%', a.constitutive.hysteresisLossRatio * 100, b.constitutive.hysteresisLossRatio * 100)
  ];
}
