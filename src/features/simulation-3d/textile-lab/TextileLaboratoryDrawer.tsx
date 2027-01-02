/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Download,
  Eye,
  Flame,
  Layers,
  Microscope,
  Play,
  RefreshCw,
  Save,
  Shirt,
  Sliders,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  buildCalibratedMaterialProfile,
  compareMaterialProfiles,
  deriveYarnMechanicsFromFiber,
  evaluateOrthotropicConstitutive,
  FIBER_COTTON_COMBED_KNIT,
  FIBER_COTTON_ELASTANE_RIB,
  FIBER_COTTON_STAPLE,
  FIBER_POLYESTER_FILAMENT,
  generateTextileRuc,
  getGarmentAssignedFsseProfiles,
  homogenizeTextileRuc,
  inspectRestContacts,
  mapMaterialProfileToSimulationFabric,
  MaterialProfileStore,
  runRucMechanicalTest,
  simulateCyclicHysteresisCurve,
  simulateStressRelaxationCurve,
  simulateTextileStructuralDamage,
  TEXTILE_SCHEMA_VERSION,
  validateTextileDefinition,
  type CrossSectionShape,
  type FiberClass,
  type FiberMaterialSpec,
  type HomogenizationResult,
  type KnittedSubtype,
  type MaterialProfileRecord,
  type MechanicalTestMode,
  type RucMechanicalTestResult,
  type StructuralDamageSimulationResult,
  type TextileDefinition,
  type TextileFamily,
  type TextileRucAssembly,
  type WovenSubtype
} from '../../../engine/textile';
import { useSimulationRuntime } from '../runtime/SimulationRuntimeContext';
import {
  DirectionalStiffnessPolarChart,
  TextileStressStrainChart
} from './TextileLabCharts';
import {
  TextileLabViewport3D,
  type ExplorerColorMode,
  type ExplorerContactMarker
} from './TextileLabViewport3D';

type LabTabId =
  | 'construction'
  | 'explorer'
  | 'mechanical'
  | 'characterization'
  | 'garment';

const FIBER_LIBRARY: Readonly<Record<FiberClass, FiberMaterialSpec>> = {
  cotton: FIBER_COTTON_STAPLE,
  polyester: FIBER_POLYESTER_FILAMENT,
  wool: {
    fiberClass: 'wool',
    spinningType: 'staple-spun',
    fiberModulusPa: 3.1e9,
    fiberDensityKgM3: 1310,
    packingFraction: 0.54,
    interFiberFriction: 0.34,
    surfaceStaticFriction: 0.38,
    surfaceKineticFriction: 0.29,
    breakingStrain: 0.32,
    viscoelasticDamping: 0.22,
    provenance: 'literature-derived'
  },
  silk: {
    fiberClass: 'silk',
    spinningType: 'multifilament',
    fiberModulusPa: 8.6e9,
    fiberDensityKgM3: 1340,
    packingFraction: 0.78,
    interFiberFriction: 0.14,
    surfaceStaticFriction: 0.18,
    surfaceKineticFriction: 0.14,
    breakingStrain: 0.18,
    viscoelasticDamping: 0.13,
    provenance: 'literature-derived'
  },
  nylon: {
    fiberClass: 'nylon',
    spinningType: 'multifilament',
    fiberModulusPa: 4.2e9,
    fiberDensityKgM3: 1140,
    packingFraction: 0.74,
    interFiberFriction: 0.18,
    surfaceStaticFriction: 0.22,
    surfaceKineticFriction: 0.17,
    breakingStrain: 0.28,
    viscoelasticDamping: 0.15,
    provenance: 'literature-derived'
  },
  linen: {
    fiberClass: 'linen',
    spinningType: 'staple-spun',
    fiberModulusPa: 14.5e9,
    fiberDensityKgM3: 1500,
    packingFraction: 0.66,
    interFiberFriction: 0.25,
    surfaceStaticFriction: 0.30,
    surfaceKineticFriction: 0.24,
    breakingStrain: 0.032,
    viscoelasticDamping: 0.12,
    provenance: 'literature-derived'
  },
  'elastane-blend': FIBER_COTTON_ELASTANE_RIB
};

const TABS: ReadonlyArray<{
  readonly id: LabTabId;
  readonly label: string;
  readonly Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'construction', label: 'Construction Studio', Icon: Sliders },
  { id: 'explorer', label: 'Structural Explorer', Icon: Microscope },
  { id: 'mechanical', label: 'Mechanical Lab', Icon: Activity },
  { id: 'characterization', label: 'Characterization', Icon: BarChart3 },
  { id: 'garment', label: 'Garment Integration', Icon: Shirt }
];

export const TextileLaboratoryDrawer: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  if (!sim.textileLabOpen) return null;
  return <TextileLaboratoryDrawerContent />;
});

TextileLaboratoryDrawer.displayName = 'TextileLaboratoryDrawer';

const TextileLaboratoryDrawerContent: React.FC = React.memo(() => {
  const sim = useSimulationRuntime();
  const storeRef = useRef<MaterialProfileStore | null>(null);
  if (!storeRef.current) {
    const store = new MaterialProfileStore({ persistToLocalStorage: true, seedReferences: true });
    for (const gp of getGarmentAssignedFsseProfiles()) {
      if (!store.get(gp.id)) {
        store.save(gp);
      }
    }
    storeRef.current = store;
  }

  const [profiles, setProfiles] = useState<MaterialProfileRecord[]>(() =>
    storeRef.current ? storeRef.current.list() : []
  );
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => {
    const activeFsseProfileId = sim.selectedFabric?.fsseConstitutive?.profileId;
    if (activeFsseProfileId && profiles.some(p => p.id === activeFsseProfileId)) {
      return activeFsseProfileId;
    }
    if (sim.selectedGarmentLayer?.archetypeId === 'bralette-briefs') {
      return 'garment-bralette-rib-2x2';
    }
    return profiles[0]?.id ?? 'ref-woven-plain-cotton';
  });
  const [compareProfileId, setCompareProfileId] = useState<string>(
    () => profiles[3]?.id ?? 'ref-knitted-single-jersey-cotton'
  );
  const [activeTab, setActiveTab] = useState<LabTabId>('construction');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activeProfile = useMemo(
    () => profiles.find(p => p.id === selectedProfileId) ?? profiles[0],
    [profiles, selectedProfileId]
  );

  // Editable draft definition for Construction Studio
  const [draftDef, setDraftDef] = useState<TextileDefinition>(() => activeProfile.definition);

  useEffect(() => {
    if (activeProfile) {
      setDraftDef(activeProfile.definition);
      if (compareProfileId === activeProfile.id && profiles.length > 1) {
        const contrasting =
          profiles.find(p => p.id !== activeProfile.id && p.definition.family !== activeProfile.definition.family) ??
          profiles.find(p => p.id !== activeProfile.id);
        if (contrasting) setCompareProfileId(contrasting.id);
      }
    }
  }, [activeProfile, compareProfileId, profiles]);

  // RUC Assembly & Homogenization Cache for current draft/profile
  const rucAssembly: TextileRucAssembly = useMemo(
    () => generateTextileRuc(draftDef, { repeatTiles: 1 }),
    [draftDef]
  );

  const validationReport = useMemo(() => validateTextileDefinition(draftDef), [draftDef]);

  const restContacts = useMemo(
    () => inspectRestContacts(rucAssembly.yarns, rucAssembly.yarns[0].definition.radiusMinorM * 0.6),
    [rucAssembly]
  );

  const [homogenization, setHomogenization] = useState<HomogenizationResult>(() =>
    homogenizeTextileRuc(rucAssembly, { curveSteps: 4, relaxationSteps: 4 })
  );

  const lastHomogenizedProfileKeyRef = useRef<string>(`${activeProfile.id}:${activeProfile.version}`);

  // Re-homogenize only when switching to a different profile or profile version
  useEffect(() => {
    const key = `${activeProfile.id}:${activeProfile.version}`;
    if (lastHomogenizedProfileKeyRef.current === key) return;
    lastHomogenizedProfileKeyRef.current = key;
    const ruc = generateTextileRuc(activeProfile.definition, { repeatTiles: 1 });
    setHomogenization(homogenizeTextileRuc(ruc, { curveSteps: 4, relaxationSteps: 4 }));
  }, [activeProfile]);

  // Structural Explorer Controls
  const [explorerColorMode, setExplorerColorMode] = useState<ExplorerColorMode>('role');
  const [showSwept, setShowSwept] = useState(true);
  const [showCenterlines, setShowCenterlines] = useState(false);
  const [showContacts, setShowContacts] = useState(true);
  const [showUnitCellBox, setShowUnitCellBox] = useState(true);
  const [showPrimaryYarns, setShowPrimaryYarns] = useState(true);
  const [showSecondaryYarns, setShowSecondaryYarns] = useState(true);
  const [radialLod, setRadialLod] = useState<number>(10);

  // Structural Damage Simulator state (in Structural Explorer)
  const [damageOverload, setDamageOverload] = useState<number>(0);
  const damageResult: StructuralDamageSimulationResult | null = useMemo(() => {
    if (damageOverload <= 0.05) return null;
    return simulateTextileStructuralDamage(rucAssembly, damageOverload);
  }, [rucAssembly, damageOverload]);

  // Mechanical Laboratory Interactive Test Harness state
  const [testMode, setTestMode] = useState<MechanicalTestMode>('uniaxial-axis1');
  const [testMaxStrainPct, setTestMaxStrainPct] = useState<number>(10);
  const [testSteps, setTestSteps] = useState<number>(8);
  const [testFrictionScale, setTestFrictionScale] = useState<number>(1.0);
  const [activeMechTest, setActiveMechTest] = useState<RucMechanicalTestResult | null>(null);

  useEffect(() => {
    // Clear stale test deformation when changing textile structure
    setActiveMechTest(null);
    setDamageOverload(0);
    setTestMaxStrainPct(draftDef.family === 'woven' ? 8 : 22);
  }, [draftDef.id, draftDef.family, draftDef.subtype]);

  // Characterization Out-of-Domain Probe
  const [oodProbeStrainPct, setOodProbeStrainPct] = useState<number>(6);
  const oodProbeEval = useMemo(() => {
    const eps = oodProbeStrainPct / 100;
    return evaluateOrthotropicConstitutive(homogenization.constitutive, [1 + eps, 0.02, 0, 1]);
  }, [homogenization, oodProbeStrainPct]);

  const cyclicCurve = useMemo(
    () =>
      simulateCyclicHysteresisCurve(
        homogenization.constitutive,
        'axis1',
        draftDef.family === 'woven' ? 0.06 : 0.18,
        4.0,
        18
      ),
    [homogenization, draftDef.family]
  );

  const relaxationCurve = useMemo(
    () =>
      simulateStressRelaxationCurve(
        homogenization.constitutive,
        'axis1',
        draftDef.family === 'woven' ? 0.05 : 0.12,
        10.0,
        24
      ),
    [homogenization, draftDef.family]
  );

  // Garment Integration state
  const [grainAngleDeg, setGrainAngleDeg] = useState<number>(0);
  const [targetPieceId, setTargetPieceId] = useState<string>('ALL_GARMENT');
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const mappedGarmentFabric = useMemo(
    () =>
      mapMaterialProfileToSimulationFabric(
        {
          ...activeProfile,
          definition: draftDef,
          constitutive: homogenization.constitutive,
          calibration: homogenization.calibration
        },
        { grainAngleDeg }
      ),
    [activeProfile, draftDef, homogenization, grainAngleDeg]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flashMsg = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(prev => (prev === msg ? null : prev)), 3600);
  };

  // Switch Textile Family & Subtype in Construction Studio
  const handleSwitchConstruction = (family: TextileFamily, subtype: WovenSubtype | KnittedSubtype) => {
    if (family === 'woven') {
      const s = subtype as WovenSubtype;
      const baseWarp =
        draftDef.construction.family === 'woven'
          ? draftDef.construction.warpYarn
          : deriveYarnMechanicsFromFiber({
              id: 'custom-warp',
              label: 'Warp Yarn',
              fiber: FIBER_COTTON_STAPLE,
              linearDensityTex: 26,
              aspectRatio: 0.78,
              crossSectionShape: 'elliptical',
              twistTurnsPerM: 720,
              colorHex: '#C2593F'
            });
      const baseWeft =
        draftDef.construction.family === 'woven'
          ? draftDef.construction.weftYarn
          : deriveYarnMechanicsFromFiber({
              id: 'custom-weft',
              label: 'Weft Yarn',
              fiber: FIBER_COTTON_STAPLE,
              linearDensityTex: 28,
              aspectRatio: 0.74,
              crossSectionShape: 'elliptical',
              twistTurnsPerM: 660,
              colorHex: '#D8CFC0'
            });

      const repeat = s === 'satin' ? 5 : 4;
      setDraftDef({
        ...draftDef,
        family: 'woven',
        subtype: s,
        construction: {
          family: 'woven',
          subtype: s,
          warpDensityPerM: s === 'satin' ? 3400 : 2600,
          weftDensityPerM: s === 'satin' ? 2400 : 2300,
          repeatWarp: repeat,
          repeatWeft: repeat,
          twillWarpFloat: s === 'twill' ? 2 : undefined,
          twillWeftFloat: s === 'twill' ? 2 : undefined,
          twillShift: s === 'twill' ? 1 : undefined,
          satinHarness: s === 'satin' ? 5 : undefined,
          satinMove: s === 'satin' ? 2 : undefined,
          warpCrimpRatio: s === 'satin' ? 0.035 : 0.06,
          weftCrimpRatio: 0.075,
          contactFlattening: s === 'satin' ? 0.74 : 0.80,
          warpYarn: baseWarp,
          weftYarn: baseWeft
        }
      });
    } else {
      const s = subtype as KnittedSubtype;
      const baseYarn =
        draftDef.construction.family === 'knitted'
          ? draftDef.construction.yarn
          : deriveYarnMechanicsFromFiber({
              id: 'custom-knit-yarn',
              label: 'Knitting Yarn',
              fiber: FIBER_COTTON_COMBED_KNIT,
              linearDensityTex: 22,
              aspectRatio: 0.88,
              crossSectionShape: 'circular',
              twistTurnsPerM: 520,
              colorHex: '#4F7A65'
            });

      setDraftDef({
        ...draftDef,
        family: 'knitted',
        subtype: s,
        construction: {
          family: 'knitted',
          subtype: s,
          waleDensityPerM: s === 'rib' ? 1200 : 1400,
          courseDensityPerM: 1750,
          repeatWales: s === 'rib' ? 4 : 3,
          repeatCourses: 3,
          loopLengthM: s === 'rib' ? 0.0033 : 0.0029,
          loopHeadWidthFactor: 0.65,
          loopDepthFactor: s === 'rib' ? 1.55 : 1.35,
          ribFrontWales: s === 'rib' ? 1 : undefined,
          ribBackWales: s === 'rib' ? 1 : undefined,
          yarn: baseYarn,
          secondaryYarn:
            s === 'interlock'
              ? { ...baseYarn, id: `${baseYarn.id}-back`, label: 'Back Bed Yarn', colorHex: '#7FA5BF' }
              : undefined
        }
      });
    }
  };

  // Update primary yarn fiber/tex/twist/cross-section cleanly
  const updatePrimaryYarn = (patch: {
    fiberClass?: FiberClass;
    linearDensityTex?: number;
    twistTurnsPerM?: number;
    crossSectionShape?: CrossSectionShape;
  }) => {
    const curYarn =
      draftDef.construction.family === 'woven'
        ? draftDef.construction.warpYarn
        : draftDef.construction.yarn;
    const fiber = patch.fiberClass ? FIBER_LIBRARY[patch.fiberClass] : curYarn.fiber;
    const nextYarn = deriveYarnMechanicsFromFiber({
      id: curYarn.id,
      label: curYarn.label,
      fiber,
      linearDensityTex: patch.linearDensityTex ?? curYarn.linearDensityTex,
      crossSectionShape: patch.crossSectionShape ?? curYarn.crossSectionShape,
      aspectRatio:
        (patch.crossSectionShape ?? curYarn.crossSectionShape) === 'circular'
          ? 1.0
          : (patch.crossSectionShape ?? curYarn.crossSectionShape) === 'lenticular'
            ? 0.64
            : 0.76,
      twistTurnsPerM: patch.twistTurnsPerM ?? curYarn.twistTurnsPerM,
      colorHex: curYarn.colorHex
    });

    if (draftDef.construction.family === 'woven') {
      const nextWeft = deriveYarnMechanicsFromFiber({
        id: draftDef.construction.weftYarn.id,
        label: draftDef.construction.weftYarn.label,
        fiber,
        linearDensityTex: patch.linearDensityTex
          ? Math.round(patch.linearDensityTex * 1.06)
          : draftDef.construction.weftYarn.linearDensityTex,
        crossSectionShape: patch.crossSectionShape ?? draftDef.construction.weftYarn.crossSectionShape,
        aspectRatio:
          (patch.crossSectionShape ?? draftDef.construction.weftYarn.crossSectionShape) === 'circular'
            ? 1.0
            : 0.74,
        twistTurnsPerM: patch.twistTurnsPerM
          ? Math.round(patch.twistTurnsPerM * 0.92)
          : draftDef.construction.weftYarn.twistTurnsPerM,
        colorHex: draftDef.construction.weftYarn.colorHex
      });
      setDraftDef({
        ...draftDef,
        construction: { ...draftDef.construction, warpYarn: nextYarn, weftYarn: nextWeft }
      });
    } else {
      setDraftDef({
        ...draftDef,
        construction: {
          ...draftDef.construction,
          yarn: nextYarn,
          secondaryYarn: draftDef.construction.secondaryYarn
            ? { ...nextYarn, id: `${nextYarn.id}-back`, colorHex: draftDef.construction.secondaryYarn.colorHex }
            : undefined
        }
      });
    }
  };

  const handleRecalibrateAndSave = () => {
    if (!validationReport.valid) {
      flashMsg(`Fix validation errors before calibrating.`);
      return;
    }
    const ruc = generateTextileRuc(draftDef, { repeatTiles: 1 });
    const hom = homogenizeTextileRuc(ruc, { curveSteps: 6, relaxationSteps: 6 });
    setHomogenization(hom);

    const store = storeRef.current!;
    const existing = store.get(draftDef.id);
    const saved = store.save({
      schemaVersion: TEXTILE_SCHEMA_VERSION,
      id: draftDef.id,
      version: (existing?.version ?? 0) + 1,
      createdAtIso: existing?.createdAtIso ?? new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
      definition: draftDef,
      constitutive: hom.constitutive,
      calibration: hom.calibration,
      defaultGrainAngleDeg: grainAngleDeg,
      tags: [draftDef.family, draftDef.subtype, draftDef.provenance]
    });
    setProfiles(store.list());
    setSelectedProfileId(saved.id);
    flashMsg(
      `Calibrated & saved "${saved.definition.name}" v${saved.version} in ${hom.totalHomogenizationTimeMs.toFixed(1)} ms (Mean Fit Error ${hom.calibration.meanRelativeErrorPct}%).`
    );
  };

  const handleDuplicateProfile = () => {
    const store = storeRef.current!;
    const dup = store.duplicate(selectedProfileId);
    if (dup) {
      setProfiles(store.list());
      setSelectedProfileId(dup.id);
      flashMsg(`Duplicated profile as "${dup.definition.name}".`);
    }
  };

  const handleDeleteProfile = () => {
    if (profiles.length <= 1) return;
    const store = storeRef.current!;
    store.delete(selectedProfileId);
    const remaining = store.list();
    setProfiles(remaining);
    setSelectedProfileId(remaining[0].id);
    flashMsg('Deleted material profile.');
  };

  const handleRunMechanicalTest = () => {
    const res = runRucMechanicalTest(rucAssembly, {
      mode: testMode,
      maxStrain:
        testMode === 'bending-axis1' || testMode === 'bending-axis2'
          ? testMaxStrainPct * 4
          : testMaxStrainPct / 100,
      steps: testSteps,
      relaxationSteps: 8,
      frictionScale: testFrictionScale
    });
    setActiveMechTest(res);
    flashMsg(
      `Completed ${testMode} RUC test (${res.points.length} steps, ${res.computeTimeMs.toFixed(1)} ms, peak ${res.peakStressNM.toFixed(1)} N/m).`
    );
  };

  const handleExportProfileJson = () => {
    const json = storeRef.current?.exportJson(selectedProfileId);
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProfile.id}-v${activeProfile.version}.fsse.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashMsg('Exported calibrated material profile JSON.');
  };

  const handleImportProfileJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = storeRef.current?.importJson(String(reader.result ?? ''));
      if (res?.ok && res.profile) {
        setProfiles(storeRef.current!.list());
        setSelectedProfileId(res.profile.id);
        flashMsg(`Imported "${res.profile.definition.name}" v${res.profile.version}.`);
      } else {
        flashMsg(`Import failed: ${res?.error ?? 'invalid schema'}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleApplyTo3DGarment = () => {
    sim.applyTextileLabFabric(
      mappedGarmentFabric,
      targetPieceId === 'ALL_GARMENT' ? undefined : targetPieceId
    );
    const targetLabel =
      targetPieceId === 'ALL_GARMENT'
        ? 'Active 3D Garment'
        : `Pattern Piece (${targetPieceId})`;
    const msg = `Applied "${mappedGarmentFabric.name}" to ${targetLabel}.`;
    setAppliedBanner(msg);
    flashMsg(msg);
  };

  // Resolve yarns & contacts displayed in the 3D Structural Explorer / Mechanical Lab Viewport
  const displayYarns =
    activeTab === 'mechanical' && activeMechTest
      ? activeMechTest.deformedYarns
      : activeTab === 'explorer' && damageResult
        ? damageResult.damagedYarns
        : rucAssembly.yarns;

  const displayContacts: readonly ExplorerContactMarker[] =
    activeTab === 'mechanical' && activeMechTest
      ? activeMechTest.peakContacts
      : restContacts.contacts.map(c => ({
          position: c.position,
          normalForceN: c.normalForceN,
          sliding: c.sliding
        }));

  const primaryYarn =
    draftDef.construction.family === 'woven'
      ? draftDef.construction.warpYarn
      : draftDef.construction.yarn;

  const compareProfile = profiles.find(p => p.id === compareProfileId) ?? profiles[0];
  const comparisonRows = useMemo(
    () =>
      compareMaterialProfiles(
        { ...activeProfile, definition: draftDef, constitutive: homogenization.constitutive },
        compareProfile
      ),
    [activeProfile, draftDef, homogenization, compareProfile]
  );

  return (
    <div
      data-testid="fsse-textile-lab-overlay"
      className="fixed inset-0 z-50 bg-[#EAE6DF] text-neutral-900 flex flex-col overflow-hidden"
    >
      {/* Top Precision Instrumentation Header Bar */}
      <header className="h-12 shrink-0 bg-[#17181B] text-neutral-100 border-b border-neutral-800 px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-xs bg-[#C2593F] text-white flex items-center justify-center shrink-0">
            <Microscope className="w-4 h-4" />
          </div>
          <div className="leading-tight min-w-0">
            <div className="text-[12px] font-semibold tracking-normal truncate">
              Patroner Textile Laboratory
            </div>
            <div className="text-[9.5px] font-mono text-neutral-400 uppercase tracking-wider truncate">
              Multiscale FSSE · Scale 0→3 · {draftDef.family.toUpperCase()} / {draftDef.subtype}
            </div>
          </div>
        </div>

        {/* 5 Core Workspace Mode Tabs */}
        <nav className="flex items-center gap-1" aria-label="Textile Laboratory Modules">
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`fsse-tab-${id}`}
                onClick={() => setActiveTab(id)}
                className={`h-8 px-2.5 rounded-xs text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#C2593F] text-white'
                    : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Profile Switcher & Close */}
        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Active Textile Material Profile"
            data-testid="fsse-profile-select"
            value={selectedProfileId}
            onChange={e => setSelectedProfileId(e.target.value)}
            className="h-7 max-w-[210px] bg-neutral-900 border border-neutral-700 text-neutral-100 rounded-xs px-2 text-[11px] font-mono focus:outline-none focus:border-[#C2593F]"
          >
            {profiles.map(p => (
              <option key={p.id} value={p.id}>
                {p.definition.name} (v{p.version})
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="fsse-close-btn"
            onClick={sim.toggleTextileLab}
            className="h-7 px-2.5 rounded-xs border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Return to 3D</span>
          </button>
        </div>
      </header>

      {/* Non-blocking status notice bar */}
      {statusMessage && (
        <div
          role="status"
          data-testid="fsse-status-bar"
          className="h-7 shrink-0 bg-neutral-900 text-neutral-100 border-b border-neutral-800 px-3 flex items-center justify-between text-[10.5px] font-mono"
        >
          <span>{statusMessage}</span>
          <span className="text-neutral-400">
            Hash {rucAssembly.structuralHash.slice(0, 10)} · {homogenization.calibration.maturityLabel}
          </span>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* ================================================================
            TAB 1: CONSTRUCTION STUDIO
        ================================================================ */}
        {activeTab === 'construction' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-3 p-3 overflow-hidden">
            {/* Left Parameter Engineering Console */}
            <div className="bg-white border border-neutral-300 rounded-sm flex flex-col min-h-0 overflow-hidden">
              <div className="px-3 py-2 border-b border-neutral-200 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-800">
                  Scale 0 & 1 Construction Spec
                </span>
                <span className="text-[10px] font-mono text-neutral-500">
                  {draftDef.provenance}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
                {/* Profile Name */}
                <div>
                  <label className="block text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Material Name
                  </label>
                  <input
                    type="text"
                    value={draftDef.name}
                    onChange={e => setDraftDef({ ...draftDef, name: e.target.value })}
                    className="w-full h-7 px-2 border border-neutral-300 rounded-xs text-[11px] font-medium focus:outline-none focus:border-neutral-900"
                  />
                </div>

                {/* Textile Family & Subtype */}
                <div>
                  <label className="block text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Textile Architecture
                  </label>
                  <div className="grid grid-cols-2 gap-1 mb-1.5">
                    {(['woven', 'knitted'] as const).map(fam => (
                      <button
                        key={fam}
                        type="button"
                        data-testid={`fsse-family-${fam}`}
                        onClick={() =>
                          handleSwitchConstruction(fam, fam === 'woven' ? 'plain' : 'single-jersey')
                        }
                        className={`h-7 rounded-xs border text-[11px] font-medium uppercase tracking-wide cursor-pointer ${
                          draftDef.family === fam
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                        }`}
                      >
                        {fam}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(draftDef.family === 'woven'
                      ? ([
                          ['plain', 'Plain 1/1'],
                          ['twill', 'Twill'],
                          ['satin', 'Satin']
                        ] as const)
                      : ([
                          ['single-jersey', 'Jersey'],
                          ['rib', 'Rib'],
                          ['interlock', 'Interlock']
                        ] as const)
                    ).map(([sub, label]) => (
                      <button
                        key={sub}
                        type="button"
                        data-testid={`fsse-subtype-${sub}`}
                        onClick={() => handleSwitchConstruction(draftDef.family, sub)}
                        className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                          draftDef.subtype === sub
                            ? 'bg-[#C2593F] text-white border-[#C2593F]'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scale 0 Fiber & Yarn Mechanics */}
                <div className="border-t border-neutral-200 pt-2.5 space-y-2">
                  <div className="text-[10px] font-mono uppercase text-neutral-500">
                    Yarn & Fiber Specification (SI)
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-neutral-600 mb-0.5">Fiber Class</label>
                      <select
                        value={primaryYarn.fiber.fiberClass}
                        onChange={e => updatePrimaryYarn({ fiberClass: e.target.value as FiberClass })}
                        className="w-full h-7 px-1.5 border border-neutral-300 rounded-xs text-[11px] bg-white"
                      >
                        {Object.keys(FIBER_LIBRARY).map(f => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-600 mb-0.5">Cross-Section</label>
                      <select
                        value={primaryYarn.crossSectionShape}
                        onChange={e =>
                          updatePrimaryYarn({ crossSectionShape: e.target.value as CrossSectionShape })
                        }
                        className="w-full h-7 px-1.5 border border-neutral-300 rounded-xs text-[11px] bg-white"
                      >
                        <option value="circular">Circular</option>
                        <option value="elliptical">Elliptical</option>
                        <option value="lenticular">Lenticular</option>
                      </select>
                    </div>
                  </div>

                  <RangeField
                    label="Linear Density"
                    value={primaryYarn.linearDensityTex}
                    min={10}
                    max={90}
                    step={2}
                    unit="tex"
                    onChange={val => updatePrimaryYarn({ linearDensityTex: val })}
                  />
                  <RangeField
                    label="Yarn Twist"
                    value={primaryYarn.twistTurnsPerM}
                    min={120}
                    max={1100}
                    step={20}
                    unit="tpm"
                    onChange={val => updatePrimaryYarn({ twistTurnsPerM: val })}
                  />
                </div>

                {/* Family-Specific Construction Controls */}
                {(() => {
                  const construction = draftDef.construction;
                  if (construction.family === 'woven') {
                    return (
                      <div className="border-t border-neutral-200 pt-2.5 space-y-2">
                        <div className="text-[10px] font-mono uppercase text-neutral-500">
                          Woven Interlacing Parameters
                        </div>
                        <RangeField
                          label="Warp Density"
                          value={Math.round(construction.warpDensityPerM / 100)}
                          min={12}
                          max={48}
                          step={1}
                          unit="ends/cm"
                          onChange={v =>
                            setDraftDef({
                              ...draftDef,
                              construction: { ...construction, warpDensityPerM: v * 100 }
                            })
                          }
                        />
                        <RangeField
                          label="Weft Density"
                          value={Math.round(construction.weftDensityPerM / 100)}
                          min={12}
                          max={44}
                          step={1}
                          unit="picks/cm"
                          onChange={v =>
                            setDraftDef({
                              ...draftDef,
                              construction: { ...construction, weftDensityPerM: v * 100 }
                            })
                          }
                        />
                        <RangeField
                          label="Warp Crimp"
                          value={Number((construction.warpCrimpRatio * 100).toFixed(1))}
                          min={1.5}
                          max={15}
                          step={0.5}
                          unit="%"
                          onChange={v =>
                            setDraftDef({
                              ...draftDef,
                              construction: { ...construction, warpCrimpRatio: v / 100 }
                            })
                          }
                        />
                        {construction.subtype === 'twill' && (
                          <div className="grid grid-cols-2 gap-2">
                            <RangeField
                              label="Warp Float"
                              value={construction.twillWarpFloat ?? 2}
                              min={1}
                              max={4}
                              step={1}
                              unit=""
                              onChange={v =>
                                setDraftDef({
                                  ...draftDef,
                                  construction: {
                                    ...construction,
                                    twillWarpFloat: v,
                                    repeatWarp: Math.max(4, v + (construction.twillWeftFloat ?? 2)),
                                    repeatWeft: Math.max(4, v + (construction.twillWeftFloat ?? 2))
                                  }
                                })
                              }
                            />
                            <RangeField
                              label="Weft Float"
                              value={construction.twillWeftFloat ?? 2}
                              min={1}
                              max={4}
                              step={1}
                              unit=""
                              onChange={v =>
                                setDraftDef({
                                  ...draftDef,
                                  construction: {
                                    ...construction,
                                    twillWeftFloat: v,
                                    repeatWarp: Math.max(4, (construction.twillWarpFloat ?? 2) + v),
                                    repeatWeft: Math.max(4, (construction.twillWarpFloat ?? 2) + v)
                                  }
                                })
                              }
                            />
                          </div>
                        )}
                        {construction.subtype === 'satin' && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftDef({
                                  ...draftDef,
                                  construction: {
                                    ...construction,
                                    satinHarness: 5,
                                    satinMove: 2,
                                    repeatWarp: 5,
                                    repeatWeft: 5
                                  }
                                })
                              }
                              className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                                (construction.satinHarness ?? 5) === 5
                                  ? 'bg-neutral-900 text-white border-neutral-900'
                                  : 'bg-white border-neutral-300'
                              }`}
                            >
                              5-Harness (M=2)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftDef({
                                  ...draftDef,
                                  construction: {
                                    ...construction,
                                    satinHarness: 8,
                                    satinMove: 3,
                                    repeatWarp: 8,
                                    repeatWeft: 8
                                  }
                                })
                              }
                              className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                                construction.satinHarness === 8
                                  ? 'bg-neutral-900 text-white border-neutral-900'
                                  : 'bg-white border-neutral-300'
                              }`}
                            >
                              8-Harness (M=3)
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div className="border-t border-neutral-200 pt-2.5 space-y-2">
                      <div className="text-[10px] font-mono uppercase text-neutral-500">
                        Knitted Loop Topology Parameters
                      </div>
                      <RangeField
                        label="Wale Density"
                        value={Number((construction.waleDensityPerM / 100).toFixed(1))}
                        min={8}
                        max={26}
                        step={0.5}
                        unit="wales/cm"
                        onChange={v =>
                          setDraftDef({
                            ...draftDef,
                            construction: { ...construction, waleDensityPerM: v * 100 }
                          })
                        }
                      />
                      <RangeField
                        label="Course Density"
                        value={Number((construction.courseDensityPerM / 100).toFixed(1))}
                        min={10}
                        max={32}
                        step={0.5}
                        unit="courses/cm"
                        onChange={v =>
                          setDraftDef({
                            ...draftDef,
                            construction: { ...construction, courseDensityPerM: v * 100 }
                          })
                        }
                      />
                      <RangeField
                        label="Loop Depth"
                        value={Number(construction.loopDepthFactor.toFixed(2))}
                        min={1.0}
                        max={2.2}
                        step={0.05}
                        unit="×r"
                        onChange={v =>
                          setDraftDef({
                            ...draftDef,
                            construction: { ...construction, loopDepthFactor: v }
                          })
                        }
                      />
                      {construction.subtype === 'rib' && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftDef({
                                ...draftDef,
                                construction: {
                                  ...construction,
                                  ribFrontWales: 1,
                                  ribBackWales: 1,
                                  repeatWales: 4
                                }
                              })
                            }
                            className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                              (construction.ribFrontWales ?? 1) === 1
                                ? 'bg-neutral-900 text-white border-neutral-900'
                                : 'bg-white border-neutral-300'
                            }`}
                          >
                            1×1 Rib
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftDef({
                                ...draftDef,
                                construction: {
                                  ...construction,
                                  ribFrontWales: 2,
                                  ribBackWales: 2,
                                  repeatWales: 4
                                }
                              })
                            }
                            className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                              construction.ribFrontWales === 2
                                ? 'bg-neutral-900 text-white border-neutral-900'
                                : 'bg-white border-neutral-300'
                            }`}
                          >
                            2×2 Rib
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Validation warnings/errors */}
                {(!validationReport.valid || validationReport.warnings.length > 0) && (
                  <div className="border border-amber-300 bg-amber-50 rounded-xs p-2 text-[10px] space-y-1">
                    {validationReport.errors.map((err, i) => (
                      <div key={`e-${i}`} className="text-rose-700 font-medium">
                        ERROR: {err.message}
                      </div>
                    ))}
                    {validationReport.warnings.map((w, i) => (
                      <div key={`w-${i}`} className="text-amber-900">
                        NOTE: {w.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="p-2.5 border-t border-neutral-200 bg-neutral-50 flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="fsse-calibrate-save-btn"
                  onClick={handleRecalibrateAndSave}
                  className="flex-1 h-8 px-3 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Calibrate & Save</span>
                </button>
                <button
                  type="button"
                  title="Duplicate Material Profile"
                  onClick={handleDuplicateProfile}
                  className="h-8 w-8 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete Material Profile"
                  disabled={profiles.length <= 1}
                  onClick={handleDeleteProfile}
                  className="h-8 w-8 rounded-xs border border-neutral-300 bg-white hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Right Live 3D RUC Preview + Computed Structural Telemetry */}
            <div className="flex flex-col gap-3 min-h-0">
              <div className="flex-1 min-h-[280px]">
                <TextileLabViewport3D
                  yarns={rucAssembly.yarns}
                  unitCellSizeM={rucAssembly.unitCellSizeM}
                  family={rucAssembly.family}
                  contacts={displayContacts}
                  colorMode="role"
                  showSweptCrossSections={true}
                  showCenterlines={false}
                  showContacts={true}
                  showUnitCellBox={true}
                  showWarpOrFront={true}
                  showWeftOrBack={true}
                  radialLod={10}
                />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 shrink-0">
                <MetricTile
                  label="Areal Density"
                  value={`${(rucAssembly.arealDensityKgM2 * 1000).toFixed(1)} g/m²`}
                  sub={`Thick ${(rucAssembly.effectiveThicknessM * 1000).toFixed(2)} mm`}
                />
                <MetricTile
                  label="Yarn Stiffness EA"
                  value={`${primaryYarn.axialStiffnessN.toFixed(1)} N`}
                  sub={`EI ${(primaryYarn.bendingStiffnessNm2 * 1e9).toFixed(2)} nN·m²`}
                />
                <MetricTile
                  label="Cross-Section"
                  value={`${(primaryYarn.radiusMajorM * 2000).toFixed(2)}×${(primaryYarn.radiusMinorM * 2000).toFixed(2)} mm`}
                  sub={`${primaryYarn.crossSectionShape} · ${primaryYarn.twistTurnsPerM} tpm`}
                />
                <MetricTile
                  label="RUC Topology"
                  value={`${rucAssembly.yarns.length} yarns`}
                  sub={
                    rucAssembly.family === 'woven'
                      ? `${rucAssembly.interlacingNodes.length} crossings · float ${rucAssembly.structuralMetric.toFixed(2)}`
                      : `${rucAssembly.knittedLoops.length} loops · l=${(rucAssembly.structuralMetric * 1000).toFixed(2)} mm`
                  }
                />
                <MetricTile
                  label="Cover Factor"
                  value={`${(rucAssembly.coverFactor * 100).toFixed(1)}%`}
                  sub={`Rest pen ${(restContacts.maxPenetrationM * 1e6).toFixed(1)} μm`}
                />
              </div>
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 2: STRUCTURAL EXPLORER (3D Yarns, Contacts & Structural Damage)
        ================================================================ */}
        {activeTab === 'explorer' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-3 p-3 overflow-hidden">
            <div className="bg-white border border-neutral-300 rounded-sm flex flex-col min-h-0 overflow-hidden">
              <div className="px-3 py-2 border-b border-neutral-200 text-[11px] font-semibold uppercase tracking-wider text-neutral-800 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#C2593F]" />
                <span>3D Microstructure Inspector</span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
                {/* Color Mode */}
                <div>
                  <div className="text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Field Visualization
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['role', 'Yarn Identity'],
                        ['twist', 'Twist Density'],
                        ['strain', 'Axial Strain'],
                        ['damage', 'Damage Field']
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setExplorerColorMode(mode)}
                        className={`h-7 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                          explorerColorMode === mode
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-white border-neutral-300 hover:bg-neutral-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="border-t border-neutral-200 pt-2.5 space-y-1.5">
                  <div className="text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Component Visibility
                  </div>
                  <ToggleRow
                    label="Swept 3D Cross-Sections"
                    checked={showSwept}
                    onChange={setShowSwept}
                  />
                  <ToggleRow
                    label="Parametric Centerlines r(s)"
                    checked={showCenterlines}
                    onChange={setShowCenterlines}
                  />
                  <ToggleRow
                    label={`Contact Points (${displayContacts.length})`}
                    checked={showContacts}
                    onChange={setShowContacts}
                  />
                  <ToggleRow
                    label="Periodic RUC Bounding Box"
                    checked={showUnitCellBox}
                    onChange={setShowUnitCellBox}
                  />
                  <ToggleRow
                    label={rucAssembly.family === 'woven' ? 'Warp Yarns (Y)' : 'Front Course Yarns'}
                    checked={showPrimaryYarns}
                    onChange={setShowPrimaryYarns}
                  />
                  <ToggleRow
                    label={
                      rucAssembly.family === 'woven' ? 'Weft Yarns (X)' : 'Back Interlock Yarns'
                    }
                    checked={showSecondaryYarns}
                    onChange={setShowSecondaryYarns}
                  />
                </div>

                {/* Radial LOD */}
                <div className="border-t border-neutral-200 pt-2.5">
                  <RangeField
                    label="Cross-Section LOD"
                    value={radialLod}
                    min={6}
                    max={16}
                    step={2}
                    unit="sides"
                    onChange={setRadialLod}
                  />
                </div>

                {/* Structural Damage & Tearing Simulator */}
                <div className="border-t border-neutral-200 pt-2.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-neutral-700 font-semibold">
                    <Flame className="w-3.5 h-3.5 text-[#C2593F]" />
                    <span>
                      {rucAssembly.family === 'woven'
                        ? 'Woven Tear & Pullout Sim'
                        : 'Knitted Unravel & Run Sim'}
                    </span>
                  </div>
                  <RangeField
                    label="Overload Intensity"
                    value={Number((damageOverload * 100).toFixed(0))}
                    min={0}
                    max={180}
                    step={10}
                    unit="% UTS"
                    onChange={v => {
                      const ratio = v / 100;
                      setDamageOverload(ratio);
                      if (ratio >= 0.98) setExplorerColorMode('damage');
                    }}
                  />
                  {damageResult && (
                    <div className="bg-neutral-50 border border-neutral-200 rounded-xs p-2 space-y-1 text-[10px] font-mono">
                      <div className="flex justify-between">
                        <span className="text-neutral-500">Residual Integrity</span>
                        <span className="font-semibold text-neutral-900">
                          {(damageResult.residualIntegrityRatio * 100).toFixed(0)}%
                        </span>
                      </div>
                      {rucAssembly.family === 'woven' ? (
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Released Crossovers</span>
                          <span>{damageResult.failedCrossoverIndices.length}</span>
                        </div>
                      ) : (
                        <div className="flex justify-between">
                          <span className="text-neutral-500">Unraveled Run Loops</span>
                          <span>{damageResult.unraveledLoopIds.length}</span>
                        </div>
                      )}
                      <div className="pt-1 border-t border-neutral-200 space-y-1 max-h-28 overflow-y-auto text-[9.5px] text-neutral-700">
                        {damageResult.events.map(ev => (
                          <div key={ev.step}>
                            {ev.step}. {ev.description}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="min-h-0">
              <TextileLabViewport3D
                yarns={displayYarns}
                unitCellSizeM={rucAssembly.unitCellSizeM}
                family={rucAssembly.family}
                contacts={displayContacts}
                colorMode={explorerColorMode}
                yarnStrains={activeMechTest?.peakYarnStrains}
                yarnDamage={damageResult?.vertexDamageField}
                brokenSegmentsByYarn={damageResult?.brokenSegmentsByYarn}
                showSweptCrossSections={showSwept}
                showCenterlines={showCenterlines}
                showContacts={showContacts}
                showUnitCellBox={showUnitCellBox}
                showWarpOrFront={showPrimaryYarns}
                showWeftOrBack={showSecondaryYarns}
                radialLod={radialLod}
              />
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 3: MECHANICAL LABORATORY (Interactive RUC Virtual Testing)
        ================================================================ */}
        {activeTab === 'mechanical' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-3 p-3 overflow-hidden">
            <div className="bg-white border border-neutral-300 rounded-sm flex flex-col min-h-0 overflow-hidden">
              <div className="px-3 py-2 border-b border-neutral-200 text-[11px] font-semibold uppercase tracking-wider text-neutral-800 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#C2593F]" />
                <span>Virtual Testing Rig (Scale 1 RUC)</span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Loading Protocol
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['uniaxial-axis1', draftDef.family === 'woven' ? 'Uniaxial Warp' : 'Uniaxial Course'],
                        ['uniaxial-axis2', draftDef.family === 'woven' ? 'Uniaxial Weft' : 'Uniaxial Wale'],
                        ['biaxial', 'Equibiaxial'],
                        ['shear', 'In-Plane Shear'],
                        ['bending-axis1', 'Out-of-Plane Bend'],
                        ['compression', 'Transverse Comp'],
                        ['cyclic-axis1', 'Cyclic Hysteresis']
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        data-testid={`fsse-test-mode-${id}`}
                        onClick={() => setTestMode(id)}
                        className={`h-7 px-2 rounded-xs border text-[10.5px] font-mono text-left truncate cursor-pointer ${
                          testMode === id
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-white border-neutral-300 hover:bg-neutral-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <RangeField
                  label={
                    testMode === 'bending-axis1' || testMode === 'bending-axis2'
                      ? 'Max Curvature Scale'
                      : 'Peak Applied Strain'
                  }
                  value={testMaxStrainPct}
                  min={2}
                  max={draftDef.family === 'woven' ? 20 : 40}
                  step={1}
                  unit={testMode.startsWith('bending') ? '×4 m⁻¹' : '%'}
                  onChange={setTestMaxStrainPct}
                />

                <RangeField
                  label="Load Steps (Resolution)"
                  value={testSteps}
                  min={4}
                  max={16}
                  step={2}
                  unit="steps"
                  onChange={setTestSteps}
                />

                <RangeField
                  label="Coulomb Friction Multiplier"
                  value={Number(testFrictionScale.toFixed(2))}
                  min={0.1}
                  max={2.0}
                  step={0.1}
                  unit="×μ"
                  onChange={setTestFrictionScale}
                />

                <button
                  type="button"
                  data-testid="fsse-run-mech-test-btn"
                  onClick={handleRunMechanicalTest}
                  className="w-full h-9 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Execute RUC Mechanical Test</span>
                </button>

                {activeMechTest && (
                  <div className="border-t border-neutral-200 pt-2.5 space-y-1.5 font-mono text-[10.5px] tabular-nums">
                    <div className="text-[10px] uppercase text-neutral-500">Test Telemetry</div>
                    <KvRow label="Peak Membrane Stress" value={`${activeMechTest.peakStressNM.toFixed(2)} N/m`} />
                    <KvRow label="Initial Tangent Modulus" value={`${activeMechTest.initialModulus.toFixed(1)} N/m`} />
                    <KvRow label="Active Yarn Contacts" value={`${activeMechTest.peakContacts.length}`} />
                    <KvRow
                      label="Max Yarn Axial Strain"
                      value={`${((activeMechTest.points[activeMechTest.points.length - 1]?.maxYarnStrain ?? 0) * 100).toFixed(2)}%`}
                    />
                    {activeMechTest.hysteresisRatio !== undefined && (
                      <KvRow
                        label="Hysteresis Loss"
                        value={`${(activeMechTest.hysteresisRatio * 100).toFixed(1)}%`}
                      />
                    )}
                    {activeMechTest.elasticRecoveryRatio !== undefined && (
                      <KvRow
                        label="Elastic Recovery"
                        value={`${(activeMechTest.elasticRecoveryRatio * 100).toFixed(1)}%`}
                      />
                    )}
                    <KvRow label="Solve Runtime" value={`${activeMechTest.computeTimeMs.toFixed(1)} ms`} />
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-rows-[1fr_250px] gap-3 min-h-0">
              <TextileLabViewport3D
                yarns={displayYarns}
                unitCellSizeM={rucAssembly.unitCellSizeM}
                family={rucAssembly.family}
                contacts={displayContacts}
                colorMode={activeMechTest ? 'strain' : 'role'}
                yarnStrains={activeMechTest?.peakYarnStrains}
                showSweptCrossSections={true}
                showCenterlines={false}
                showContacts={true}
                showUnitCellBox={true}
                showWarpOrFront={true}
                showWeftOrBack={true}
                radialLod={10}
              />

              <TextileStressStrainChart
                title={
                  activeMechTest
                    ? `Live RUC Mechanical Response — ${activeMechTest.mode}`
                    : `Homogenized Uniaxial Baseline (${draftDef.family === 'woven' ? 'Warp vs Weft' : 'Course vs Wale'})`
                }
                xLabel={testMode.startsWith('bending') ? 'Curvature κ (1/m)' : 'Macro Strain ε (%)'}
                yLabel={testMode.startsWith('bending') ? 'Moment M (N·m/m)' : 'Membrane Stress (N/m)'}
                primarySeries={
                  activeMechTest ? activeMechTest.points : homogenization.tests.uniaxialAxis1.points
                }
                primaryLabel={
                  activeMechTest
                    ? activeMechTest.mode
                    : draftDef.family === 'woven'
                      ? 'Warp (Y)'
                      : 'Course (X)'
                }
                unloadSeries={activeMechTest?.unloadPoints}
                secondarySeries={
                  activeMechTest ? undefined : homogenization.tests.uniaxialAxis2.points
                }
                secondaryLabel={
                  draftDef.family === 'woven' ? 'Weft (X)' : 'Wale (Y)'
                }
                showFittedOverlay={!activeMechTest}
              />
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 4: MATERIAL CHARACTERIZATION (Curves, Validation, Comparison, Export)
        ================================================================ */}
        {activeTab === 'characterization' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {/* Top Calibration & Validation KPI Bar */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
              <MetricTile
                label={draftDef.family === 'woven' ? 'Warp Modulus E₁' : 'Course Modulus E₁'}
                value={`${homogenization.constitutive.e1NM.toFixed(0)} N/m`}
                sub={`α₁=${homogenization.constitutive.alpha1NM.toExponential(1)}`}
              />
              <MetricTile
                label={draftDef.family === 'woven' ? 'Weft Modulus E₂' : 'Wale Modulus E₂'}
                value={`${homogenization.constitutive.e2NM.toFixed(0)} N/m`}
                sub={`ν₁₂=${homogenization.constitutive.nu12.toFixed(3)} · ν₂₁=${homogenization.constitutive.nu21.toFixed(3)}`}
              />
              <MetricTile
                label="Shear Modulus G₁₂"
                value={`${homogenization.constitutive.g12NM.toFixed(1)} N/m`}
                sub={`B₁=${(homogenization.constitutive.b1Nm * 1e6).toFixed(2)} μN·m`}
              />
              <MetricTile
                label="Homogenization Fit"
                value={`${homogenization.calibration.meanRelativeErrorPct}% rel`}
                sub={`RMSE ${homogenization.calibration.rmseStressNM} N/m`}
              />
              <MetricTile
                label="∂W/∂F Consistency"
                value={homogenization.calibration.derivativeConsistencyResidual.toExponential(1)}
                sub={`Recip ${homogenization.calibration.reciprocityResidual.toExponential(1)}`}
              />
              <MetricTile
                label="Maturity Status"
                value={homogenization.calibration.maturityLabel}
                sub={`Provenance: ${homogenization.calibration.provenance}`}
              />
            </div>

            {/* Scientific Curves Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <TextileStressStrainChart
                title="RUC Uniaxial vs. Homogenized W_eff"
                xLabel="Strain ε (%)"
                yLabel="Stress (N/m)"
                primarySeries={homogenization.tests.uniaxialAxis1.points}
                primaryLabel={draftDef.family === 'woven' ? 'Warp RUC' : 'Course RUC'}
                secondarySeries={homogenization.tests.uniaxialAxis2.points}
                secondaryLabel={draftDef.family === 'woven' ? 'Weft RUC' : 'Wale RUC'}
                showFittedOverlay={true}
              />

              <TextileStressStrainChart
                title="Cyclic Viscoelastic Hysteresis & Recovery"
                xLabel="Strain ε (%)"
                yLabel="Stress (N/m)"
                primarySeries={cyclicCurve.loadingPoints.map(p => ({
                  strain: p.strain,
                  stressNM: p.stressNM,
                  energyDensityJM2: 0,
                  activeContacts: 0,
                  maxYarnStrain: 0
                }))}
                primaryLabel={`Load (Rec ${(cyclicCurve.elasticRecoveryRatio * 100).toFixed(0)}%)`}
                unloadSeries={cyclicCurve.unloadingPoints.map(p => ({
                  strain: p.strain,
                  stressNM: p.stressNM,
                  energyDensityJM2: 0,
                  activeContacts: 0,
                  maxYarnStrain: 0
                }))}
                showFittedOverlay={false}
              />

              <DirectionalStiffnessPolarChart
                constitutive={homogenization.constitutive}
                family={draftDef.family}
                grainAngleDeg={grainAngleDeg}
              />
            </div>

            {/* Bottom Row: Relaxation + OOD Probe + Profile Comparison + Export/Import */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Stress Relaxation + Out-of-Domain Envelope Checker */}
              <div className="bg-white border border-neutral-300 rounded-sm p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-neutral-900">
                    Viscoelastic Relaxation & Out-of-Domain (OOD) Guard
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="fsse-export-json-btn"
                      onClick={handleExportProfileJson}
                      className="h-6 px-2 rounded-xs border border-neutral-300 hover:bg-neutral-100 text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-6 px-2 rounded-xs border border-neutral-300 hover:bg-neutral-100 text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Import JSON</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleImportProfileJson}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[10.5px] font-mono tabular-nums bg-neutral-50 border border-neutral-200 rounded-xs p-2">
                  <div>
                    <div className="text-neutral-500 text-[9.5px]">t=0s Peak Stress</div>
                    <div className="font-semibold">{relaxationCurve[0]?.stressNM.toFixed(1)} N/m</div>
                  </div>
                  <div>
                    <div className="text-neutral-500 text-[9.5px]">t=10s Relaxed</div>
                    <div className="font-semibold">
                      {relaxationCurve[relaxationCurve.length - 1]?.stressNM.toFixed(1)} N/m
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500 text-[9.5px]">Time Constant τ₁</div>
                    <div className="font-semibold">
                      {homogenization.constitutive.relaxationTimeS.toFixed(2)} s
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <RangeField
                    label="Query Constitutive Strain (OOD Guard)"
                    value={oodProbeStrainPct}
                    min={1}
                    max={45}
                    step={1}
                    unit="%"
                    onChange={setOodProbeStrainPct}
                  />
                  <div
                    className={`p-2 rounded-xs border text-[10.5px] font-mono ${
                      oodProbeEval.domainCheck.inDomain
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    <div className="font-semibold">
                      {oodProbeEval.domainCheck.inDomain
                        ? `IN-DOMAIN · S₁₁ = ${oodProbeEval.secondPiolaStressNM[0].toFixed(1)} N/m · W = ${oodProbeEval.strainEnergyJM2.toFixed(2)} J/m²`
                        : `OUT-OF-DOMAIN (${(oodProbeEval.domainCheck.maxDomainRatio * 100).toFixed(0)}% of envelope)`}
                    </div>
                    {oodProbeEval.domainCheck.warnings.map((w, i) => (
                      <div key={i} className="text-[10px] mt-0.5">
                        {w}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Side-by-Side Material Profile Comparison Table */}
              <div className="bg-white border border-neutral-300 rounded-sm p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-neutral-900">
                    Profile Mechanical Comparison
                  </span>
                  <select
                    aria-label="Compare Against Profile"
                    value={compareProfileId}
                    onChange={e => setCompareProfileId(e.target.value)}
                    className="h-6 border border-neutral-300 rounded-xs px-1.5 text-[10px] font-mono bg-white"
                  >
                    {profiles.map(p => (
                      <option key={p.id} value={p.id}>
                        vs. {p.definition.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-[10.5px] font-mono tabular-nums border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500 text-left">
                        <th className="py-1 font-medium">Property</th>
                        <th className="py-1 font-medium text-right">Active</th>
                        <th className="py-1 font-medium text-right">Compare</th>
                        <th className="py-1 font-medium text-right">Δ %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparisonRows.map(row => (
                        <tr key={row.metric} className="border-b border-neutral-100">
                          <td className="py-1 text-neutral-700 font-sans">
                            {row.metric}{' '}
                            <span className="text-[9.5px] text-neutral-400 font-mono">({row.unit})</span>
                          </td>
                          <td className="py-1 text-right font-semibold text-neutral-900">
                            {row.valueA}
                          </td>
                          <td className="py-1 text-right text-neutral-600">{row.valueB}</td>
                          <td
                            className={`py-1 text-right ${
                              row.deltaPct > 0
                                ? 'text-emerald-700'
                                : row.deltaPct < 0
                                  ? 'text-rose-700'
                                  : 'text-neutral-500'
                            }`}
                          >
                            {row.deltaPct > 0 ? `+${row.deltaPct}%` : `${row.deltaPct}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 5: GARMENT INTEGRATION (Scale 2 -> Scale 3 Patroner 3D Bridge)
        ================================================================ */}
        {activeTab === 'garment' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-3">
            <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-3">
              {/* Left Assignment & Grain Configuration */}
              <div className="bg-white border border-neutral-300 rounded-sm p-4 space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-neutral-200 pb-3">
                  <div>
                    <h2 className="text-[13px] font-semibold text-neutral-950">
                      Scale 3 — Assign Calibrated Textile to Patroner 3D Garment
                    </h2>
                    <p className="text-[11px] text-neutral-600 mt-0.5">
                      Bridges the homogenized orthotropic constitutive tensor directly into Patroner&apos;s
                      live XPBD/FEM garment solver and PBR fabric shader without altering garment geometry.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 border border-neutral-300 rounded-xs text-[10px] font-mono bg-neutral-50 shrink-0">
                    v{activeProfile.version} · {draftDef.family}
                  </span>
                </div>

                {/* Target Garment or Pattern Piece */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-neutral-500 mb-1">
                      Assignment Target
                    </label>
                    <select
                      aria-label="Target Garment or Pattern Piece"
                      data-testid="fsse-garment-target-select"
                      value={targetPieceId}
                      onChange={e => setTargetPieceId(e.target.value)}
                      className="w-full h-8 px-2 border border-neutral-300 rounded-xs text-[11px] bg-white"
                    >
                      <option value="ALL_GARMENT">Entire Active 3D Garment</option>
                      {sim.pattern2DDocument.pieces.map(piece => (
                        <option key={piece.id} value={piece.id}>
                          Pattern Piece: {piece.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase text-neutral-500 mb-1">
                      Cutting Grain Orientation (Warp / Wale Axis)
                    </label>
                    <div className="grid grid-cols-5 gap-1">
                      {[0, 30, 45, 60, 90].map(deg => (
                        <button
                          key={deg}
                          type="button"
                          data-testid={`fsse-grain-${deg}`}
                          onClick={() => setGrainAngleDeg(deg)}
                          className={`h-8 rounded-xs border text-[10.5px] font-mono cursor-pointer ${
                            grainAngleDeg === deg
                              ? 'bg-neutral-900 text-white border-neutral-900'
                              : 'bg-white border-neutral-300 hover:bg-neutral-100'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mapped Patroner 3D Solver Physical Spec Preview */}
                <div className="border border-neutral-200 rounded-xs p-3 bg-neutral-50 space-y-2">
                  <div className="text-[10px] font-mono uppercase text-neutral-500 flex items-center justify-between">
                    <span>Mapped Live 3D Cloth Solver Parameters (SI & KES-F)</span>
                    <span>{mappedGarmentFabric.characteristics.weaveStructure}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] font-mono tabular-nums">
                    <KvBox label="Areal Mass" value={`${mappedGarmentFabric.gsm} g/m²`} />
                    <KvBox label="Thickness" value={`${mappedGarmentFabric.thicknessMm} mm`} />
                    <KvBox label="Stretch Warp/Weft" value={`${mappedGarmentFabric.cloPhysics.stretchWarp} / ${mappedGarmentFabric.cloPhysics.stretchWeft}`} />
                    <KvBox label="Shear Stiffness" value={`${mappedGarmentFabric.cloPhysics.shearStiffness}`} />
                    <KvBox label="KES Bending B" value={`${mappedGarmentFabric.characteristics.kesBendingGfCm} gf·cm²/cm`} />
                    <KvBox label="KES Shear G" value={`${mappedGarmentFabric.characteristics.kesShearGfCmDeg} gf/cm·°`} />
                    <KvBox label="Elastic Recovery" value={`${Math.round(mappedGarmentFabric.cloPhysics.elasticRecovery * 100)}%`} />
                    <KvBox label="Drape Class" value={mappedGarmentFabric.characteristics.drapeClass} />
                  </div>
                </div>

                {appliedBanner && (
                  <div
                    data-testid="fsse-applied-banner"
                    className="p-2.5 rounded-xs border border-emerald-300 bg-emerald-50 text-emerald-950 text-[11px] flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                      {appliedBanner}
                    </span>
                    <button
                      type="button"
                      onClick={sim.toggleTextileLab}
                      className="h-6 px-2 rounded-xs bg-emerald-800 hover:bg-emerald-900 text-white text-[10px] font-medium cursor-pointer"
                    >
                      Inspect Live 3D Drape
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="fsse-apply-to-garment-btn"
                    onClick={handleApplyTo3DGarment}
                    className="h-9 px-4 rounded-xs bg-[#C2593F] hover:bg-[#AA4A33] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-4 h-4" />
                    <span>Apply Calibrated Textile to 3D Garment</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRecalibrateAndSave}
                    className="h-9 px-3 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Profile First</span>
                  </button>
                </div>
              </div>

              {/* Right Polar Grain Visualization & Current Garment Context */}
              <div className="space-y-3">
                <DirectionalStiffnessPolarChart
                  constitutive={homogenization.constitutive}
                  family={draftDef.family}
                  grainAngleDeg={grainAngleDeg}
                />

                <div className="bg-white border border-neutral-300 rounded-sm p-3 space-y-1.5 text-[10.5px]">
                  <div className="text-[10px] font-mono uppercase text-neutral-500">
                    Active 3D Studio Garment
                  </div>
                  <KvRow label="Current Fabric" value={sim.selectedFabric.name} />
                  <KvRow label="Current GSM" value={`${sim.selectedFabric.gsm} g/m²`} />
                  <KvRow label="Pattern Pieces" value={`${sim.pattern2DDocument.pieces.length}`} />
                  <KvRow label="Mesh Vertices" value={`${sim.metrics.vertexCount.toLocaleString()}`} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

TextileLaboratoryDrawerContent.displayName = 'TextileLaboratoryDrawerContent';

// ============================================================================
// Precision Sub-components (zero pill clutter, tabular monospace numbers)
// ============================================================================

const RangeField: React.FC<{
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
  readonly onChange: (val: number) => void;
}> = ({ label, value, min, max, step, unit, onChange }) => (
  <div>
    <div className="flex items-center justify-between text-[10.5px] mb-0.5">
      <span className="text-neutral-700">{label}</span>
      <span className="font-mono tabular-nums font-medium text-neutral-900">
        {value} {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={e => onChange(Number(e.target.value))}
      className="w-full h-1.5 accent-[#C2593F] cursor-pointer"
    />
  </div>
);

const MetricTile: React.FC<{
  readonly label: string;
  readonly value: string;
  readonly sub: string;
}> = ({ label, value, sub }) => (
  <div className="bg-white border border-neutral-300 rounded-sm px-2.5 py-2">
    <div className="text-[9.5px] font-mono uppercase tracking-wide text-neutral-500 truncate">
      {label}
    </div>
    <div className="text-[12.5px] font-mono font-semibold text-neutral-950 tabular-nums mt-0.5 truncate">
      {value}
    </div>
    <div className="text-[9.5px] font-mono text-neutral-500 truncate">{sub}</div>
  </div>
);

const ToggleRow: React.FC<{
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (v: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between cursor-pointer py-0.5">
    <span className="text-neutral-700">{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={e => onChange(e.target.checked)}
      className="w-3.5 h-3.5 accent-[#C2593F] cursor-pointer"
    />
  </label>
);

const KvRow: React.FC<{ readonly label: string; readonly value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-neutral-500 shrink-0 whitespace-nowrap">{label}</span>
    <span className="font-mono font-medium text-neutral-900 truncate">{value}</span>
  </div>
);

const KvBox: React.FC<{ readonly label: string; readonly value: string }> = ({ label, value }) => (
  <div className="bg-white border border-neutral-200 rounded-xs px-2 py-1.5">
    <div className="text-[9px] text-neutral-500 uppercase">{label}</div>
    <div className="text-[11px] font-semibold text-neutral-900 mt-0.5 truncate">{value}</div>
  </div>
);
