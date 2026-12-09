/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { ENHANCED_PRESET_FABRICS } from '../../../engine/fabric/fabric-presets';
import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import { useProjectWorkspace } from '../../../state/ProjectWorkspaceContext';
import { useOptionalPatternProposalSummary } from '../../pattern-workspace/PatternProposalSummaryContext';
import {
  DEFAULT_AVATAR_MORPH_OVERRIDE,
  DEFAULT_FABRIC_PHYSICS_OVERRIDE,
  DEFAULT_WIND_CONFIG,
  type AvatarDisplayStyle,
  type AvatarMorphOverride,
  type ClothPin,
  type ClothTack,
  type ExtendedAvatarPoseId,
  type FabricPhysicsOverride,
  type GarmentAppearanceOptions,
  type GarmentPanelDescriptor,
  type ParticleDistanceMm,
  type ProposalMeshProvenance,
  type RendererCapabilityReport,
  type RendererPort,
  type SceneVisibilityFlags,
  type SimulationCameraPreset,
  type SimulationConfig,
  type SimulationFrameOutput,
  type SimulationGrabHandle,
  type SimulationLightingPreset,
  type SimulationMetrics,
  type SimulationStudioTool,
  type SimulationVisualizationMode,
  type SteamBrushStroke,
  type WindVectorConfig
} from '../ports/simulation-ports';
import { WorkerClothSolverAdapter } from './WorkerClothSolverAdapter';

export interface SimulationRuntimeContextValue {
  readonly isRunning: boolean;
  readonly studioTool: SimulationStudioTool;
  readonly visualizationMode: SimulationVisualizationMode;
  readonly lightingPreset: SimulationLightingPreset;
  readonly avatarStyle: AvatarDisplayStyle;
  readonly turntableEnabled: boolean;
  readonly selectedFabricId: string;
  readonly selectedFabric: EnhancedFabricProperty;
  readonly fabricCatalog: readonly EnhancedFabricProperty[];
  readonly physicsOverride: FabricPhysicsOverride;
  readonly wind: WindVectorConfig;
  readonly strengthenActive: boolean;
  readonly frozenActive: boolean;
  readonly particleDistanceMm: ParticleDistanceMm;
  readonly steamShrinkPct: number;
  readonly avatarMorph: AvatarMorphOverride;
  readonly poseId: ExtendedAvatarPoseId;
  readonly pins: readonly ClothPin[];
  readonly tacks: readonly ClothTack[];
  readonly pendingTackVertex: number | null;
  readonly panels: readonly GarmentPanelDescriptor[];
  readonly sceneVisibility: SceneVisibilityFlags;
  readonly meshSource: 'baseline' | 'proposal-preview';
  readonly hasActiveProposalInAtelier: boolean;
  readonly proposalProvenance: ProposalMeshProvenance;
  readonly benchmarksDrawerOpen: boolean;
  readonly capabilities: RendererCapabilityReport;
  readonly solverBackend: 'web-worker-xpbd' | 'async-fallback-xpbd';
  readonly metrics: SimulationMetrics;
  readonly fps: number;
  readonly latestFrame: SimulationFrameOutput | null;

  readonly togglePlayPause: () => void;
  readonly setIsRunning: (running: boolean) => void;
  readonly resetSimulation: () => void;
  readonly setStudioTool: (tool: SimulationStudioTool) => void;
  readonly setVisualizationMode: (mode: SimulationVisualizationMode) => void;
  readonly setLightingPreset: (preset: SimulationLightingPreset) => void;
  readonly setAvatarStyle: (style: AvatarDisplayStyle) => void;
  readonly toggleTurntable: () => void;
  readonly setSelectedFabricId: (fabricId: string) => void;
  readonly updatePhysicsOverride: (patch: Partial<FabricPhysicsOverride>) => void;
  readonly resetPhysicsOverride: () => void;
  readonly updateWind: (patch: Partial<WindVectorConfig>) => void;
  readonly toggleStrengthen: () => void;
  readonly toggleFrozen: () => void;
  readonly setParticleDistanceMm: (pd: ParticleDistanceMm) => void;
  readonly setSteamShrinkPct: (pct: number) => void;
  readonly updateAvatarMorph: (patch: Partial<AvatarMorphOverride>) => void;
  readonly resetAvatarMorph: () => void;
  readonly setPoseId: (poseId: ExtendedAvatarPoseId) => void;
  readonly addPin: (pin: Omit<ClothPin, 'id'>) => void;
  readonly removePin: (pinId: string) => void;
  readonly clearPins: () => void;
  readonly handleTackVertexClick: (vertexIndex: number, pieceCode?: string) => void;
  readonly removeTack: (tackId: string) => void;
  readonly clearTacks: () => void;
  readonly setGrabHandle: (handle: SimulationGrabHandle | null) => void;
  readonly applySteamStroke: (stroke: SteamBrushStroke) => void;
  readonly toggleSceneFlag: (
    key:
      | 'showAvatar'
      | 'showGarment'
      | 'showPins'
      | 'showStudioGrid'
      | 'showSeamLines'
      | 'showArrangementPoints'
  ) => void;
  readonly togglePieceVisibility: (pieceId: string) => void;
  readonly enterProposalPreview: () => void;
  readonly returnToBaseline: () => void;
  readonly setBenchmarksDrawerOpen: (open: boolean) => void;
  readonly toggleBenchmarksDrawer: () => void;
  readonly setCameraPreset: (preset: SimulationCameraPreset) => void;
  readonly captureSnapshot: () => string | null;
  readonly exportOBJ: () => string | null;
  readonly exportGLB: () => Promise<Blob | null>;
  readonly attachRenderer: (renderer: RendererPort | null) => void;
  readonly setRendererCapabilities: (report: RendererCapabilityReport) => void;
}

const DEFAULT_METRICS: SimulationMetrics = {
  maxStressKpa: 0,
  maxStrainPct: 0,
  avgPressureKpa: 0,
  minEaseCm: 0,
  avgEaseCm: 0,
  stepTimeMs: 0,
  iterationCount: 0,
  vertexCount: 0,
  triangleCount: 0,
  activePinCount: 0,
  activeTackCount: 0,
  particleDistanceMm: 20
};

const DEFAULT_CAPABILITIES: RendererCapabilityReport = {
  backend: 'webgl2',
  webGpuAttempted: false,
  webGpuAvailable: false,
  isSoftwareGl: false,
  rendererString: 'Initializing 3D Viewport'
};

const SimulationRuntimeContext = createContext<SimulationRuntimeContextValue | null>(null);

export const SimulationRuntimeProvider: React.FC<{ readonly children: React.ReactNode }> = ({
  children
}) => {
  const { currentSpec, measurements, workspaceBundle } = useProjectWorkspace();
  const proposalSummary = useOptionalPatternProposalSummary();

  const solverRef = useRef<WorkerClothSolverAdapter | null>(null);
  if (!solverRef.current) {
    solverRef.current = new WorkerClothSolverAdapter();
  }

  const rendererRef = useRef<RendererPort | null>(null);
  const revisionCounterRef = useRef(1);
  const activeRevisionRef = useRef(1);
  const stepInFlightRef = useRef(false);
  const isRunningRef = useRef(false);
  const lastStepTimestampRef = useRef<number>(0);
  const frameSamplesRef = useRef<number[]>([]);

  const [isRunning, setIsRunningState] = useState(false);
  const [studioTool, setStudioToolState] = useState<SimulationStudioTool>('select');
  const [visualizationMode, setVisualizationModeState] =
    useState<SimulationVisualizationMode>('pbr-fabric');
  const [lightingPreset, setLightingPresetState] =
    useState<SimulationLightingPreset>('atelier-daylight');
  const [avatarStyle, setAvatarStyleState] = useState<AvatarDisplayStyle>('linen-form');
  const [turntableEnabled, setTurntableEnabled] = useState(false);

  const [selectedFabricId, setSelectedFabricIdState] = useState<string>(() => {
    const matched = ENHANCED_PRESET_FABRICS.find(f => f.id === currentSpec.fabric.id);
    return matched ? matched.id : ENHANCED_PRESET_FABRICS[0].id;
  });
  const [physicsOverride, setPhysicsOverride] = useState<FabricPhysicsOverride>({
    ...DEFAULT_FABRIC_PHYSICS_OVERRIDE
  });
  const [wind, setWind] = useState<WindVectorConfig>({ ...DEFAULT_WIND_CONFIG });
  const [strengthenActive, setStrengthenActive] = useState(false);
  const [frozenActive, setFrozenActive] = useState(false);
  const [particleDistanceMm, setParticleDistanceMm] = useState<ParticleDistanceMm>(12);
  const [steamShrinkPct, setSteamShrinkPct] = useState<number>(2);
  const [avatarMorph, setAvatarMorph] = useState<AvatarMorphOverride>({
    ...DEFAULT_AVATAR_MORPH_OVERRIDE
  });

  const [poseId, setPoseIdState] = useState<ExtendedAvatarPoseId>('CANONICAL_A_POSE');
  const [pins, setPins] = useState<readonly ClothPin[]>([]);
  const [tacks, setTacks] = useState<readonly ClothTack[]>([]);
  const [pendingTackVertex, setPendingTackVertex] = useState<number | null>(null);
  const [panels, setPanels] = useState<readonly GarmentPanelDescriptor[]>([]);
  const [sceneVisibility, setSceneVisibility] = useState<SceneVisibilityFlags>({
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    showSeamLines: true,
    showArrangementPoints: false,
    hiddenPieceIds: new Set()
  });

  const [meshSource, setMeshSource] = useState<'baseline' | 'proposal-preview'>('baseline');
  const [previewSnapshotOrigin, setPreviewSnapshotOrigin] = useState<{
    specRev: string;
    measSig: string;
    proposalKey: string;
  } | null>(null);

  const [benchmarksDrawerOpen, setBenchmarksDrawerOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<RendererCapabilityReport>(DEFAULT_CAPABILITIES);
  const [metrics, setMetrics] = useState<SimulationMetrics>(DEFAULT_METRICS);
  const [fps, setFps] = useState(0);
  const [latestFrame, setLatestFrame] = useState<SimulationFrameOutput | null>(null);

  const selectedFabric = useMemo<EnhancedFabricProperty>(() => {
    return (
      ENHANCED_PRESET_FABRICS.find(f => f.id === selectedFabricId) ?? ENHANCED_PRESET_FABRICS[0]
    );
  }, [selectedFabricId]);

  const effectiveMeasurements = useMemo(
    () => ({
      ...measurements,
      bust: Math.max(76, (measurements.bust || 90) + avatarMorph.bustDeltaCm),
      waist: Math.max(58, (measurements.waist || 72) + avatarMorph.waistDeltaCm),
      lowHip: Math.max(82, (measurements.lowHip || 98) + avatarMorph.hipDeltaCm)
    }),
    [measurements, avatarMorph]
  );

  const appearance = useMemo<GarmentAppearanceOptions>(
    () => ({
      colorwayHex: physicsOverride.colorwayHex,
      strengthenActive,
      frozenActive,
      thicknessMm: physicsOverride.thicknessMm
    }),
    [physicsOverride.colorwayHex, physicsOverride.thicknessMm, strengthenActive, frozenActive]
  );
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;

  const currentSpecRev = currentSpec.specificationRevisionId ?? `v${currentSpec.version}`;
  const currentMeasSig = `${effectiveMeasurements.bust}-${effectiveMeasurements.waist}-${effectiveMeasurements.lowHip}-${effectiveMeasurements.skirtLength}`;
  const currentProposalKey = proposalSummary?.summary
    ? `${proposalSummary.summary.totalActiveOps}:${proposalSummary.summary.editedPieceCodes.join(',')}`
    : 'none';
  const hasActiveProposalInAtelier = Boolean(proposalSummary?.summary.hasActiveProposal);

  const proposalProvenance = useMemo<ProposalMeshProvenance>(() => {
    const staleReasons: string[] = [];
    if (meshSource === 'proposal-preview' && previewSnapshotOrigin) {
      if (previewSnapshotOrigin.specRev !== currentSpecRev) {
        staleReasons.push(`Design spec updated (${previewSnapshotOrigin.specRev} -> ${currentSpecRev})`);
      }
      if (previewSnapshotOrigin.measSig !== currentMeasSig) {
        staleReasons.push('Body measurements changed since preview capture');
      }
      if (previewSnapshotOrigin.proposalKey !== currentProposalKey) {
        staleReasons.push('Pattern Atelier proposal operations changed');
      }
    }
    return {
      meshSource,
      originSpecRevision: previewSnapshotOrigin?.specRev ?? currentSpecRev,
      originMeasurementRevision: previewSnapshotOrigin?.measSig ?? currentMeasSig,
      proposalSummaryKey: meshSource === 'proposal-preview' ? currentProposalKey : undefined,
      editedPieceCount: proposalSummary?.summary.editedPieceCodes.length ?? 0,
      isStale: staleReasons.length > 0,
      staleReasons,
      isCertified: false,
      isProductionReady: false,
      ac09Status: 'PENDING'
    };
  }, [
    meshSource,
    previewSnapshotOrigin,
    currentSpecRev,
    currentMeasSig,
    currentProposalKey,
    proposalSummary?.summary.editedPieceCodes.length
  ]);

  useEffect(() => {
    const matched = ENHANCED_PRESET_FABRICS.find(f => f.id === currentSpec.fabric.id);
    if (matched) {
      setSelectedFabricIdState(matched.id);
    }
  }, [currentSpec.fabric.id]);

  useEffect(() => {
    return () => {
      solverRef.current?.dispose();
    };
  }, []);

  const initializeSolverForCurrentState = useCallback(async () => {
    const solver = solverRef.current;
    if (!solver) return;
    const revId = ++revisionCounterRef.current;
    activeRevisionRef.current = revId;
    stepInFlightRef.current = false;

    const config: SimulationConfig = {
      revisionId: revId,
      garmentCategory: currentSpec.garmentCategory,
      silhouette: currentSpec.silhouette,
      measurements: effectiveMeasurements,
      poseId,
      fabric: selectedFabric,
      pieces: workspaceBundle.pieces,
      gravityY: -9.81,
      substeps: particleDistanceMm === 8 ? 6 : 4,
      meshSource,
      proposalScaleDelta:
        meshSource === 'proposal-preview'
          ? 0.032 + Math.min(0.03, (proposalSummary?.summary.totalActiveOps ?? 1) * 0.006)
          : 0,
      particleDistanceMm,
      physicsOverride,
      wind,
      strengthenActive,
      frozenActive
    };

    const initialFrame = await solver.initialize(config, pins);
    if (activeRevisionRef.current !== revId) return;

    solver.setTacks(tacks);
    setLatestFrame(initialFrame);
    setMetrics(initialFrame.metrics);
    if (initialFrame.panels) {
      setPanels(initialFrame.panels);
    }

    if (rendererRef.current) {
      rendererRef.current.updateAvatarMeasurements(effectiveMeasurements, poseId, avatarStyle);
      rendererRef.current.updateGarmentMesh(initialFrame, selectedFabric, appearanceRef.current);
      rendererRef.current.setPins(pins);
      rendererRef.current.setTacks(tacks, initialFrame.positions);
    }
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    effectiveMeasurements,
    poseId,
    selectedFabric,
    workspaceBundle.pieces,
    meshSource,
    proposalSummary?.summary.totalActiveOps,
    particleDistanceMm,
    physicsOverride,
    wind,
    strengthenActive,
    frozenActive,
    pins,
    tacks,
    avatarStyle
  ]);

  useEffect(() => {
    void initializeSolverForCurrentState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    currentMeasSig,
    poseId,
    meshSource,
    particleDistanceMm,
    workspaceBundle.pieces.length
  ]);

  const setSelectedFabricId = useCallback(
    (fabricId: string) => {
      const next = ENHANCED_PRESET_FABRICS.find(f => f.id === fabricId);
      if (!next) return;
      setSelectedFabricIdState(next.id);
      // Reset colorway tint when switching physical textile swatch so native weave shows
      const nextOv: FabricPhysicsOverride = { ...physicsOverride, colorwayHex: null };
      setPhysicsOverride(nextOv);
      solverRef.current?.updateFabric(next, nextOv);
      if (rendererRef.current && latestFrame) {
        rendererRef.current.updateGarmentMesh(latestFrame, next, {
          ...appearanceRef.current,
          colorwayHex: null
        });
      }
    },
    [latestFrame, physicsOverride]
  );

  const updatePhysicsOverride = useCallback(
    (patch: Partial<FabricPhysicsOverride>) => {
      setPhysicsOverride(prev => {
        const next = { ...prev, ...patch };
        solverRef.current?.updateFabric(selectedFabric, next);
        if (rendererRef.current && latestFrame) {
          rendererRef.current.updateGarmentMesh(latestFrame, selectedFabric, {
            ...appearanceRef.current,
            colorwayHex: next.colorwayHex,
            thicknessMm: next.thicknessMm
          });
        }
        return next;
      });
    },
    [selectedFabric, latestFrame]
  );

  const resetPhysicsOverride = useCallback(() => {
    const fresh = { ...DEFAULT_FABRIC_PHYSICS_OVERRIDE };
    setPhysicsOverride(fresh);
    solverRef.current?.updateFabric(selectedFabric, fresh);
    if (rendererRef.current && latestFrame) {
      rendererRef.current.updateGarmentMesh(latestFrame, selectedFabric, {
        ...appearanceRef.current,
        colorwayHex: null,
        thicknessMm: fresh.thicknessMm
      });
    }
  }, [selectedFabric, latestFrame]);

  const scheduleNextStep = useCallback(() => {
    if (!isRunningRef.current || stepInFlightRef.current) return;
    const solver = solverRef.current;
    if (!solver) return;

    const revId = activeRevisionRef.current;
    stepInFlightRef.current = true;
    const now = performance.now();
    const dtSec =
      lastStepTimestampRef.current > 0
        ? Math.min(0.024, Math.max(0.008, (now - lastStepTimestampRef.current) / 1000))
        : 1 / 60;
    lastStepTimestampRef.current = now;

    void solver.step(revId, dtSec).then(frame => {
      stepInFlightRef.current = false;
      if (!frame || activeRevisionRef.current !== revId) return;

      const tDone = performance.now();
      frameSamplesRef.current.push(tDone);
      while (frameSamplesRef.current.length > 0 && tDone - frameSamplesRef.current[0] > 1000) {
        frameSamplesRef.current.shift();
      }
      setFps(frameSamplesRef.current.length);
      setLatestFrame(frame);
      setMetrics(frame.metrics);

      const renderer = rendererRef.current;
      if (renderer) {
        renderer.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
        if (isRunningRef.current) {
          renderer.afterDraw(() => {
            scheduleNextStep();
          });
        }
      } else if (isRunningRef.current) {
        window.requestAnimationFrame(() => scheduleNextStep());
      }
    });
  }, [selectedFabric]);

  const setIsRunning = useCallback(
    (running: boolean) => {
      isRunningRef.current = running;
      setIsRunningState(running);
      if (running) {
        lastStepTimestampRef.current = performance.now();
        scheduleNextStep();
      } else {
        setFps(0);
      }
    },
    [scheduleNextStep]
  );

  const togglePlayPause = useCallback(() => {
    setIsRunning(!isRunningRef.current);
  }, [setIsRunning]);

  const resetSimulation = useCallback(() => {
    setIsRunning(false);
    setPendingTackVertex(null);
    void solverRef.current?.reset().then(frame => {
      if (!frame) return;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
    });
  }, [selectedFabric, setIsRunning]);

  const setStudioTool = useCallback((tool: SimulationStudioTool) => {
    setStudioToolState(tool);
    if (tool !== 'tack') {
      setPendingTackVertex(null);
    }
    if (tool !== 'grab') {
      solverRef.current?.setGrabHandle(null);
      rendererRef.current?.setOrbitEnabled(true);
    }
  }, []);

  const setVisualizationMode = useCallback((mode: SimulationVisualizationMode) => {
    setVisualizationModeState(mode);
    rendererRef.current?.setVisualizationMode(mode);
  }, []);

  const setLightingPreset = useCallback((preset: SimulationLightingPreset) => {
    setLightingPresetState(preset);
    rendererRef.current?.setLightingPreset(preset);
  }, []);

  const setAvatarStyle = useCallback(
    (style: AvatarDisplayStyle) => {
      setAvatarStyleState(style);
      rendererRef.current?.updateAvatarMeasurements(effectiveMeasurements, poseId, style);
    },
    [effectiveMeasurements, poseId]
  );

  const toggleTurntable = useCallback(() => {
    setTurntableEnabled(prev => {
      const next = !prev;
      rendererRef.current?.setTurntableEnabled(next);
      return next;
    });
  }, []);

  const updateWind = useCallback((patch: Partial<WindVectorConfig>) => {
    setWind(prev => {
      const next = { ...prev, ...patch };
      solverRef.current?.setWind(next);
      return next;
    });
  }, []);

  const toggleStrengthen = useCallback(() => {
    setStrengthenActive(prev => {
      const next = !prev;
      solverRef.current?.setStrengthen(next);
      if (rendererRef.current && latestFrame) {
        rendererRef.current.updateGarmentMesh(latestFrame, selectedFabric, {
          ...appearanceRef.current,
          strengthenActive: next
        });
      }
      return next;
    });
  }, [latestFrame, selectedFabric]);

  const toggleFrozen = useCallback(() => {
    setFrozenActive(prev => {
      const next = !prev;
      solverRef.current?.setFrozen(next);
      if (rendererRef.current && latestFrame) {
        rendererRef.current.updateGarmentMesh(latestFrame, selectedFabric, {
          ...appearanceRef.current,
          frozenActive: next
        });
      }
      return next;
    });
  }, [latestFrame, selectedFabric]);

  const updateAvatarMorph = useCallback((patch: Partial<AvatarMorphOverride>) => {
    setAvatarMorph(prev => ({ ...prev, ...patch }));
  }, []);

  const resetAvatarMorph = useCallback(() => {
    setAvatarMorph({ ...DEFAULT_AVATAR_MORPH_OVERRIDE });
  }, []);

  const setPoseId = useCallback((nextPose: ExtendedAvatarPoseId) => {
    setPoseIdState(nextPose);
  }, []);

  const addPin = useCallback((pinInput: Omit<ClothPin, 'id'>) => {
    setPins(prev => {
      const nextPin: ClothPin = {
        ...pinInput,
        id: `pin-${Date.now().toString(36)}-${prev.length + 1}`
      };
      const next = [...prev, nextPin];
      solverRef.current?.setPins(next);
      rendererRef.current?.setPins(next);
      setMetrics(m => ({ ...m, activePinCount: next.length }));
      return next;
    });
  }, []);

  const removePin = useCallback((pinId: string) => {
    setPins(prev => {
      const next = prev.filter(p => p.id !== pinId);
      solverRef.current?.setPins(next);
      rendererRef.current?.setPins(next);
      setMetrics(m => ({ ...m, activePinCount: next.length }));
      return next;
    });
  }, []);

  const clearPins = useCallback(() => {
    setPins([]);
    solverRef.current?.setPins([]);
    rendererRef.current?.setPins([]);
    setMetrics(m => ({ ...m, activePinCount: 0 }));
  }, []);

  const handleTackVertexClick = useCallback(
    (vertexIndex: number, pieceCode?: string) => {
      if (pendingTackVertex === null) {
        setPendingTackVertex(vertexIndex);
        return;
      }
      if (pendingTackVertex === vertexIndex) {
        setPendingTackVertex(null);
        return;
      }
      const vertexA = pendingTackVertex;
      setPendingTackVertex(null);
      setTacks(prev => {
        const nextTack: ClothTack = {
          id: `tack-${Date.now().toString(36)}-${prev.length + 1}`,
          vertexA,
          vertexB: vertexIndex,
          restLength: 0.008,
          label: `Tack #${prev.length + 1} (${pieceCode ?? 'G'})`
        };
        const next = [...prev, nextTack];
        solverRef.current?.setTacks(next);
        rendererRef.current?.setTacks(next, latestFrame?.positions);
        setMetrics(m => ({ ...m, activeTackCount: next.length }));
        return next;
      });
      // Auto-start simulation so the user sees the tack stitch draw the fabric together live!
      if (!isRunningRef.current) {
        setIsRunning(true);
      }
    },
    [pendingTackVertex, latestFrame?.positions, setIsRunning]
  );

  const removeTack = useCallback(
    (tackId: string) => {
      setTacks(prev => {
        const next = prev.filter(t => t.id !== tackId);
        solverRef.current?.setTacks(next);
        rendererRef.current?.setTacks(next, latestFrame?.positions);
        setMetrics(m => ({ ...m, activeTackCount: next.length }));
        return next;
      });
    },
    [latestFrame?.positions]
  );

  const clearTacks = useCallback(() => {
    setPendingTackVertex(null);
    setTacks([]);
    solverRef.current?.setTacks([]);
    rendererRef.current?.setTacks([]);
    setMetrics(m => ({ ...m, activeTackCount: 0 }));
  }, []);

  const setGrabHandle = useCallback((handle: SimulationGrabHandle | null) => {
    solverRef.current?.setGrabHandle(handle);
    if (handle && !isRunningRef.current) {
      setIsRunning(true);
    }
  }, [setIsRunning]);

  const applySteamStroke = useCallback(
    (stroke: SteamBrushStroke) => {
      solverRef.current?.applySteamStroke(stroke);
      if (!isRunningRef.current) {
        // Trigger a single step so the steamed/ironed mesh updates immediately even when paused
        void solverRef.current?.step(activeRevisionRef.current, 1 / 60).then(frame => {
          if (!frame) return;
          setLatestFrame(frame);
          setMetrics(frame.metrics);
          rendererRef.current?.updateGarmentMesh(frame, selectedFabric, appearanceRef.current);
        });
      }
    },
    [selectedFabric]
  );

  const toggleSceneFlag = useCallback(
    (
      key:
        | 'showAvatar'
        | 'showGarment'
        | 'showPins'
        | 'showStudioGrid'
        | 'showSeamLines'
        | 'showArrangementPoints'
    ) => {
      setSceneVisibility(prev => {
        const next: SceneVisibilityFlags = {
          ...prev,
          [key]: !prev[key]
        };
        rendererRef.current?.setSceneVisibility(next);
        return next;
      });
    },
    []
  );

  const togglePieceVisibility = useCallback((pieceId: string) => {
    setSceneVisibility(prev => {
      const nextHidden = new Set(prev.hiddenPieceIds);
      if (nextHidden.has(pieceId)) {
        nextHidden.delete(pieceId);
      } else {
        nextHidden.add(pieceId);
      }
      const next: SceneVisibilityFlags = {
        ...prev,
        hiddenPieceIds: nextHidden
      };
      rendererRef.current?.setSceneVisibility(next);
      return next;
    });
  }, []);

  const enterProposalPreview = useCallback(() => {
    setPreviewSnapshotOrigin({
      specRev: currentSpecRev,
      measSig: currentMeasSig,
      proposalKey: currentProposalKey
    });
    setMeshSource('proposal-preview');
  }, [currentSpecRev, currentMeasSig, currentProposalKey]);

  const returnToBaseline = useCallback(() => {
    setPreviewSnapshotOrigin(null);
    setMeshSource('baseline');
  }, []);

  const toggleBenchmarksDrawer = useCallback(() => {
    setBenchmarksDrawerOpen(prev => !prev);
  }, []);

  const setCameraPreset = useCallback((preset: SimulationCameraPreset) => {
    rendererRef.current?.setCameraPreset(preset);
  }, []);

  const captureSnapshot = useCallback(() => {
    return rendererRef.current?.captureSnapshotDataUrl() ?? null;
  }, []);

  const exportOBJ = useCallback(() => {
    return rendererRef.current?.exportGarmentOBJ() ?? null;
  }, []);

  const exportGLB = useCallback(() => {
    return rendererRef.current?.exportGarmentGLB() ?? Promise.resolve(null);
  }, []);

  const attachRenderer = useCallback(
    (renderer: RendererPort | null) => {
      rendererRef.current = renderer;
      if (renderer) {
        renderer.updateAvatarMeasurements(effectiveMeasurements, poseId, avatarStyle);
        renderer.setSceneVisibility(sceneVisibility);
        renderer.setVisualizationMode(visualizationMode);
        renderer.setLightingPreset(lightingPreset);
        renderer.setTurntableEnabled(turntableEnabled);
        renderer.setPins(pins);
        renderer.setTacks(tacks, latestFrame?.positions);
        if (latestFrame) {
          renderer.updateGarmentMesh(latestFrame, selectedFabric, appearanceRef.current);
        } else {
          void initializeSolverForCurrentState();
        }
      }
    },
    [
      effectiveMeasurements,
      poseId,
      avatarStyle,
      sceneVisibility,
      visualizationMode,
      lightingPreset,
      turntableEnabled,
      pins,
      tacks,
      latestFrame,
      selectedFabric,
      initializeSolverForCurrentState
    ]
  );

  const value = useMemo<SimulationRuntimeContextValue>(
    () => ({
      isRunning,
      studioTool,
      visualizationMode,
      lightingPreset,
      avatarStyle,
      turntableEnabled,
      selectedFabricId,
      selectedFabric,
      fabricCatalog: ENHANCED_PRESET_FABRICS,
      physicsOverride,
      wind,
      strengthenActive,
      frozenActive,
      particleDistanceMm,
      steamShrinkPct,
      avatarMorph,
      poseId,
      pins,
      tacks,
      pendingTackVertex,
      panels,
      sceneVisibility,
      meshSource,
      hasActiveProposalInAtelier,
      proposalProvenance,
      benchmarksDrawerOpen,
      capabilities,
      solverBackend: solverRef.current?.solverBackend ?? 'async-fallback-xpbd',
      metrics,
      fps,
      latestFrame,
      togglePlayPause,
      setIsRunning,
      resetSimulation,
      setStudioTool,
      setVisualizationMode,
      setLightingPreset,
      setAvatarStyle,
      toggleTurntable,
      setSelectedFabricId,
      updatePhysicsOverride,
      resetPhysicsOverride,
      updateWind,
      toggleStrengthen,
      toggleFrozen,
      setParticleDistanceMm,
      setSteamShrinkPct,
      updateAvatarMorph,
      resetAvatarMorph,
      setPoseId,
      addPin,
      removePin,
      clearPins,
      handleTackVertexClick,
      removeTack,
      clearTacks,
      setGrabHandle,
      applySteamStroke,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      setBenchmarksDrawerOpen,
      toggleBenchmarksDrawer,
      setCameraPreset,
      captureSnapshot,
      exportOBJ,
      exportGLB,
      attachRenderer,
      setRendererCapabilities: setCapabilities
    }),
    [
      isRunning,
      studioTool,
      visualizationMode,
      lightingPreset,
      avatarStyle,
      turntableEnabled,
      selectedFabricId,
      selectedFabric,
      physicsOverride,
      wind,
      strengthenActive,
      frozenActive,
      particleDistanceMm,
      steamShrinkPct,
      avatarMorph,
      poseId,
      pins,
      tacks,
      pendingTackVertex,
      panels,
      sceneVisibility,
      meshSource,
      hasActiveProposalInAtelier,
      proposalProvenance,
      benchmarksDrawerOpen,
      capabilities,
      metrics,
      fps,
      latestFrame,
      togglePlayPause,
      setIsRunning,
      resetSimulation,
      setStudioTool,
      setVisualizationMode,
      setLightingPreset,
      setAvatarStyle,
      toggleTurntable,
      setSelectedFabricId,
      updatePhysicsOverride,
      resetPhysicsOverride,
      updateWind,
      toggleStrengthen,
      toggleFrozen,
      updateAvatarMorph,
      resetAvatarMorph,
      setPoseId,
      addPin,
      removePin,
      clearPins,
      handleTackVertexClick,
      removeTack,
      clearTacks,
      setGrabHandle,
      applySteamStroke,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      toggleBenchmarksDrawer,
      setCameraPreset,
      captureSnapshot,
      exportOBJ,
      exportGLB,
      attachRenderer
    ]
  );

  return (
    <SimulationRuntimeContext.Provider value={value}>
      {children}
    </SimulationRuntimeContext.Provider>
  );
};

export function useSimulationRuntime(): SimulationRuntimeContextValue {
  const ctx = useContext(SimulationRuntimeContext);
  if (!ctx) {
    throw new Error('useSimulationRuntime must be used inside SimulationRuntimeProvider');
  }
  return ctx;
}

export function useOptionalSimulationRuntime(): SimulationRuntimeContextValue | null {
  return useContext(SimulationRuntimeContext);
}
