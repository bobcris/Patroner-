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
import type { AvatarPoseId } from '../../../engine/simulation';
import { useProjectWorkspace } from '../../../state/ProjectWorkspaceContext';
import { useOptionalPatternProposalSummary } from '../../pattern-workspace/PatternProposalSummaryContext';
import type {
  ClothPin,
  GarmentPanelDescriptor,
  ProposalMeshProvenance,
  RendererCapabilityReport,
  RendererPort,
  SceneVisibilityFlags,
  SimulationCameraPreset,
  SimulationConfig,
  SimulationFrameOutput,
  SimulationMetrics,
  SimulationVisualizationMode
} from '../ports/simulation-ports';
import { WorkerClothSolverAdapter } from './WorkerClothSolverAdapter';

export interface SimulationRuntimeContextValue {
  readonly isRunning: boolean;
  readonly visualizationMode: SimulationVisualizationMode;
  readonly selectedFabricId: string;
  readonly selectedFabric: EnhancedFabricProperty;
  readonly fabricCatalog: readonly EnhancedFabricProperty[];
  readonly poseId: AvatarPoseId;
  readonly pins: readonly ClothPin[];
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
  readonly setVisualizationMode: (mode: SimulationVisualizationMode) => void;
  readonly setSelectedFabricId: (fabricId: string) => void;
  readonly setPoseId: (poseId: AvatarPoseId) => void;
  readonly addPin: (pin: Omit<ClothPin, 'id'>) => void;
  readonly removePin: (pinId: string) => void;
  readonly clearPins: () => void;
  readonly toggleSceneFlag: (key: 'showAvatar' | 'showGarment' | 'showPins' | 'showStudioGrid') => void;
  readonly togglePieceVisibility: (pieceId: string) => void;
  readonly enterProposalPreview: () => void;
  readonly returnToBaseline: () => void;
  readonly setBenchmarksDrawerOpen: (open: boolean) => void;
  readonly toggleBenchmarksDrawer: () => void;
  readonly setCameraPreset: (preset: SimulationCameraPreset) => void;
  readonly attachRenderer: (renderer: RendererPort | null) => void;
  readonly setRendererCapabilities: (report: RendererCapabilityReport) => void;
}

const DEFAULT_METRICS: SimulationMetrics = {
  maxStrainPct: 0,
  avgPressureKpa: 0,
  minEaseCm: 0,
  avgEaseCm: 0,
  stepTimeMs: 0,
  iterationCount: 0,
  vertexCount: 0,
  triangleCount: 0,
  activePinCount: 0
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
  const [visualizationMode, setVisualizationModeState] =
    useState<SimulationVisualizationMode>('pbr-fabric');
  const [selectedFabricId, setSelectedFabricIdState] = useState<string>(() => {
    const matched = ENHANCED_PRESET_FABRICS.find(f => f.id === currentSpec.fabric.id);
    return matched ? matched.id : ENHANCED_PRESET_FABRICS[0].id;
  });
  const [poseId, setPoseIdState] = useState<AvatarPoseId>('CANONICAL_A_POSE');
  const [pins, setPins] = useState<readonly ClothPin[]>([]);
  const [panels, setPanels] = useState<readonly GarmentPanelDescriptor[]>([]);
  const [sceneVisibility, setSceneVisibility] = useState<SceneVisibilityFlags>({
    showAvatar: true,
    showGarment: true,
    showPins: true,
    showStudioGrid: true,
    hiddenPieceIds: new Set()
  });

  // Explicit opt-in proposal preview state (NEVER auto-enabled)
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

  const currentSpecRev = currentSpec.specificationRevisionId ?? `v${currentSpec.version}`;
  const currentMeasSig = `${measurements.bust ?? 90}-${measurements.waist}-${measurements.lowHip}-${measurements.skirtLength}`;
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

  // Keep spec fabric synced when user updates spec fabric externally
  useEffect(() => {
    const matched = ENHANCED_PRESET_FABRICS.find(f => f.id === currentSpec.fabric.id);
    if (matched) {
      setSelectedFabricIdState(matched.id);
    }
  }, [currentSpec.fabric.id]);

  // Dispose solver on unmount
  useEffect(() => {
    return () => {
      solverRef.current?.dispose();
    };
  }, []);

  // Re-initialize worker solver when baseline garment geometry, measurements, or explicit meshSource changes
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
      measurements,
      poseId,
      fabric: selectedFabric,
      pieces: workspaceBundle.pieces,
      gravityY: -9.81,
      substeps: 4,
      meshSource,
      proposalScaleDelta:
        meshSource === 'proposal-preview'
          ? 0.032 + Math.min(0.03, (proposalSummary?.summary.totalActiveOps ?? 1) * 0.006)
          : 0
    };

    const initialFrame = await solver.initialize(config, pins);
    if (activeRevisionRef.current !== revId) return;

    setLatestFrame(initialFrame);
    setMetrics(initialFrame.metrics);
    if (initialFrame.panels) {
      setPanels(initialFrame.panels);
    }

    if (rendererRef.current) {
      rendererRef.current.updateAvatarMeasurements(measurements, poseId);
      rendererRef.current.updateGarmentMesh(initialFrame, selectedFabric);
      rendererRef.current.setPins(pins);
    }
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    measurements,
    poseId,
    selectedFabric,
    workspaceBundle.pieces,
    meshSource,
    proposalSummary?.summary.totalActiveOps,
    pins
  ]);

  // Trigger init when core geometry config changes
  useEffect(() => {
    void initializeSolverForCurrentState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentSpec.garmentCategory,
    currentSpec.silhouette,
    currentMeasSig,
    poseId,
    meshSource,
    workspaceBundle.pieces.length
  ]);

  // Push fabric updates immediately to solver + renderer without losing cloth pose
  const setSelectedFabricId = useCallback(
    (fabricId: string) => {
      const next = ENHANCED_PRESET_FABRICS.find(f => f.id === fabricId);
      if (!next) return;
      setSelectedFabricIdState(next.id);
      solverRef.current?.updateFabric(next);
      if (rendererRef.current && latestFrame) {
        rendererRef.current.updateGarmentMesh(latestFrame, next);
      }
    },
    [latestFrame]
  );

  // Paced simulation loop driven via renderer.afterDraw (safe under SwiftShader & hardware GPUs)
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
        renderer.updateGarmentMesh(frame, selectedFabric);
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
    void solverRef.current?.reset().then(frame => {
      if (!frame) return;
      setLatestFrame(frame);
      setMetrics(frame.metrics);
      rendererRef.current?.updateGarmentMesh(frame, selectedFabric);
    });
  }, [selectedFabric, setIsRunning]);

  const setVisualizationMode = useCallback((mode: SimulationVisualizationMode) => {
    setVisualizationModeState(mode);
    rendererRef.current?.setVisualizationMode(mode);
  }, []);

  const setPoseId = useCallback((nextPose: AvatarPoseId) => {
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

  const toggleSceneFlag = useCallback(
    (key: 'showAvatar' | 'showGarment' | 'showPins' | 'showStudioGrid') => {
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

  const attachRenderer = useCallback(
    (renderer: RendererPort | null) => {
      rendererRef.current = renderer;
      if (renderer) {
        renderer.updateAvatarMeasurements(measurements, poseId);
        renderer.setSceneVisibility(sceneVisibility);
        renderer.setVisualizationMode(visualizationMode);
        renderer.setPins(pins);
        if (latestFrame) {
          renderer.updateGarmentMesh(latestFrame, selectedFabric);
        } else {
          void initializeSolverForCurrentState();
        }
      }
    },
    [
      measurements,
      poseId,
      sceneVisibility,
      visualizationMode,
      pins,
      latestFrame,
      selectedFabric,
      initializeSolverForCurrentState
    ]
  );

  const value = useMemo<SimulationRuntimeContextValue>(
    () => ({
      isRunning,
      visualizationMode,
      selectedFabricId,
      selectedFabric,
      fabricCatalog: ENHANCED_PRESET_FABRICS,
      poseId,
      pins,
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
      setVisualizationMode,
      setSelectedFabricId,
      setPoseId,
      addPin,
      removePin,
      clearPins,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      setBenchmarksDrawerOpen,
      toggleBenchmarksDrawer,
      setCameraPreset,
      attachRenderer,
      setRendererCapabilities: setCapabilities
    }),
    [
      isRunning,
      visualizationMode,
      selectedFabricId,
      selectedFabric,
      poseId,
      pins,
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
      setVisualizationMode,
      setSelectedFabricId,
      setPoseId,
      addPin,
      removePin,
      clearPins,
      toggleSceneFlag,
      togglePieceVisibility,
      enterProposalPreview,
      returnToBaseline,
      toggleBenchmarksDrawer,
      setCameraPreset,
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
