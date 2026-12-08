/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BodiceDartStyle,
  BodyMeasurements,
  DesignSpecification,
  PatternPiece,
  SleeveEaseStrategy
} from '../../types';
import { draftSleeveBlock } from '../../engine/drafting/sleeve-block';
import { assembleBodiceSleeve, BodiceSleeveAssemblyResult } from '../../engine/assembly';
import { STANDARD_SIZING_SYSTEM } from '../../engine/measurements/standards';
import type {
  AuthoritativeProductionWorkspaceBundle,
  MeasurementApprovalStatus,
  MeasurementOrigin,
  MeasurementProvenanceEvidence,
  ProductionWorkspaceBomControls
} from '../../engine/production';
import { INITIAL_CONCEPTS } from '../../domain/design/curated-concepts';
import {
  buildAuthoritativeProductionWorkspaceBundle,
  DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS,
  getUnsupportedCategoryMessage
} from '../../engine/production';
import type { ProductionBomControlState } from '../production/ProductionPackagePanel';
import { analyzeGradedNest } from './grading-nest-analysis';
import { buildUnifiedAssemblyGraph } from './unified-assembly-graph';
import type { AssemblyScenarioMode } from './AssemblyInspectionPanel';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { AlertTriangle, Compass } from 'lucide-react';
import {
  SYNTHETIC_TEST_PROTOTYPE_CONFORMING,
  SYNTHETIC_TEST_PROTOTYPE_DISCREPANT
} from '../../engine/prototype/prototype-fixtures';
import { validatePhysicalFit } from '../../engine/prototype/fit-validator';
import { FitValidationReport, PhysicalPrototypeRecord } from '../../engine/prototype/prototype-types';
import { adaptC0LegacyBundleToRenderArtifact } from './contracts/c0-legacy-adapter';
import { CadCamera, clampCadZoom } from './cad-math';
import {
  PatternCadLayerVisibility,
  PatternCadViewMode,
  useOptionalPatternAtelierView
} from './PatternAtelierViewContext';
import { PatternCadCanvas } from './PatternCadCanvas';
import { PatternAtelierStatusBar } from './PatternAtelierStatusBar';
import { PatternLayersDrawer } from './PatternLayersDrawer';
import { PatternFloatingToolBar } from './PatternFloatingToolBar';
import { PatternLayerVisibilityPopover } from './PatternLayerVisibilityPopover';
import { PatternNumericHud } from './PatternNumericHud';
import type { RenderPoint2D } from './contracts/pattern-render-artifact';
import { useDevArtifactOverride } from './dev-artifact-override';
import type { CadInspectableEntity } from './entity-hit-test';
import {
  EMPTY_MEASUREMENT_SESSION,
  MeasureToolSubMode,
  MeasurementSession,
  applyMeasurementEntityClick,
  evaluateMeasurementSession,
  transitionMeasurementSessionOnToolExit
} from './precision-measurement';
import {
  DEFAULT_DIAGNOSTIC_SEVERITY_FILTER,
  resolveArtifactDiagnostics
} from './spatial-diagnostics';
import { useOptionalViewportInteraction } from '../../state/ViewportInteractionContext';

interface PatternWorkspaceProps {
  currentSpec: DesignSpecification;
  measurements: BodyMeasurements;
  activeSize: string;
  measurementProvenance?: MeasurementOrigin;
  measurementApprovalState?: MeasurementApprovalStatus;
  measurementProvenanceEvidence?: MeasurementProvenanceEvidence;
  workspaceBundle?: AuthoritativeProductionWorkspaceBundle;
  bomControls?: ProductionWorkspaceBomControls;
  onChangeBomControls?: (next: ProductionBomControlState) => void;
  bodiceDartStyle?: BodiceDartStyle;
  onChangeBodiceDartStyle?: (next: BodiceDartStyle) => void;
  sleeveEaseStrategy?: SleeveEaseStrategy;
  onChangeSleeveEaseStrategy?: (next: SleeveEaseStrategy) => void;
  strictUncertaintyGate?: boolean;
  onToggleStrictUncertaintyGate?: (next: boolean) => void;
  requireApprovedGovernance?: boolean;
  onToggleRequireApprovedGovernance?: (next: boolean) => void;
  onCommitProductionBaseline?: () => void;
  onSyncWorkingDraftSnapshot?: () => void;
  onNavigateToProduction: () => void;
  onNavigateToMeasurements: () => void;
  onUpdateSpec?: (nextSpec: DesignSpecification) => void;
  selectedPieceId?: string | null;
  onSelectPieceId?: (pieceId: string) => void;
  onSelectSeam?: (
    piece: PatternPiece,
    seam: { id: string; name: string; lengthCm: number; pairedSeamName?: string }
  ) => void;
  externalZoom?: number;
  onChangeZoom?: (nextZoom: number) => void;
  activeTool?: string;
  showGrid?: boolean;
}

import { resolvePatternAtelierShortcut } from './tool-dispatch';

const DEFAULT_LOCAL_CAMERA: CadCamera = { zoom: 1.0, panX: 48, panY: 48 };
const DEFAULT_LOCAL_LAYERS: PatternCadLayerVisibility = {
  showSeamAllowance: true,
  showSewLines: true,
  showGrainline: true,
  showNotches: true,
  showDarts: true,
  showDimensions: true,
  showConstructions: true,
  showInternalLines: true,
  showSeamWalkOverlay: true,
  showAllowanceRuleBadges: true,
  showProductionAnnotations: true
};

export const PatternWorkspace: React.FC<PatternWorkspaceProps> = ({
  currentSpec,
  measurements,
  activeSize,
  measurementProvenance = 'standard-chart',
  measurementApprovalState = 'unverified',
  measurementProvenanceEvidence,
  workspaceBundle: externalBundle,
  bomControls: externalBomControls,
  bodiceDartStyle: externalBodiceDartStyle,
  onChangeBodiceDartStyle: externalOnChangeBodiceDartStyle,
  sleeveEaseStrategy: externalSleeveEaseStrategy,
  onChangeSleeveEaseStrategy: externalOnChangeSleeveEaseStrategy,
  strictUncertaintyGate: externalStrictUncertaintyGate,
  requireApprovedGovernance: externalRequireApprovedGovernance,
  onNavigateToProduction,
  onNavigateToMeasurements,
  onUpdateSpec,
  selectedPieceId: externalSelectedPieceId,
  onSelectPieceId: externalOnSelectPieceId,
  activeTool = 'select',
  showGrid = true
}) => {
  const atelierCtx = useOptionalPatternAtelierView();
  const viewportCtx = useOptionalViewportInteraction();

  // Standalone fallbacks when rendered outside App.tsx / PatternAtelierViewProvider
  const [localBodiceDartStyle, setLocalBodiceDartStyle] = useState<BodiceDartStyle>(
    currentSpec.dartStyle ?? 'waist'
  );
  const [localSleeveEaseStrategy, setLocalSleeveEaseStrategy] = useState<SleeveEaseStrategy>(
    currentSpec.sleeveEaseStrategy ?? 'classic'
  );
  const [localBomControls] = useState<ProductionBomControlState>({
    ...DEFAULT_PRODUCTION_WORKSPACE_BOM_CONTROLS
  });
  const [localCamera, setLocalCamera] = useState<CadCamera>(DEFAULT_LOCAL_CAMERA);
  const [localFitVersion, setLocalFitVersion] = useState<number>(1);
  const [localCursorCm, setLocalCursorCm] = useState<RenderPoint2D | null>(null);
  const [localCadViewMode, setLocalCadViewMode] = useState<PatternCadViewMode>('pieces');
  const [localAssemblyScenario, setLocalAssemblyScenario] =
    useState<AssemblyScenarioMode>('active-draft');
  const [localSelectedPrototypeId, setLocalSelectedPrototypeId] =
    useState<string>('PROTO-BOD-2026-M-01');
  const [localLayerVisibility, setLocalLayerVisibility] =
    useState<PatternCadLayerVisibility>(DEFAULT_LOCAL_LAYERS);
  const [localEnabledGradingSizes] = useState<Record<string, boolean>>({
    XS: true,
    S: true,
    M: true,
    L: true,
    XL: true,
    XXL: true
  });
  const [localSelectedPieceId, setLocalSelectedPieceId] = useState<string>(
    currentSpec.garmentCategory === 'bodice' ? 'piece-bodice-front' : 'piece-skirt-front'
  );
  const [localHoveredEntity, setLocalHoveredEntity] = useState<CadInspectableEntity | null>(null);
  const [localInspectedEntity, setLocalInspectedEntity] = useState<CadInspectableEntity | null>(null);
  const [localShowControlPolygon] = useState<boolean>(true);
  const [localMeasureSubMode, setLocalMeasureSubMode] = useState<MeasureToolSubMode>('auto');
  const [localMeasureHover, setLocalMeasureHover] = useState<CadInspectableEntity | null>(null);
  const [localMeasureSession, setLocalMeasureSession] = useState<MeasurementSession>(
    EMPTY_MEASUREMENT_SESSION
  );
  const [localShowDiagnosticsOverlay, setLocalShowDiagnosticsOverlay] = useState<boolean>(true);
  const [localSelectedDiagKey, setLocalSelectedDiagKey] = useState<string | null>(null);
  const [localHoveredDiagKey, setLocalHoveredDiagKey] = useState<string | null>(null);
  const devArtifactOverride = useDevArtifactOverride();

  const bodiceDartStyle = externalBodiceDartStyle ?? localBodiceDartStyle;
  const setBodiceDartStyle = externalOnChangeBodiceDartStyle ?? setLocalBodiceDartStyle;
  const sleeveEaseStrategy = externalSleeveEaseStrategy ?? localSleeveEaseStrategy;
  const setSleeveEaseStrategy = externalOnChangeSleeveEaseStrategy ?? setLocalSleeveEaseStrategy;
  const bomControls: ProductionBomControlState = externalBomControls
    ? { ...externalBomControls }
    : localBomControls;
  const requireApprovedGovernance = externalRequireApprovedGovernance ?? false;
  const strictUncertaintyGate = externalStrictUncertaintyGate ?? true;

  const standaloneCamera = atelierCtx ? undefined : localCamera;
  const setCamera = atelierCtx?.setCamera ?? setLocalCamera;
  const fitRequestVersion = atelierCtx?.fitRequestVersion ?? localFitVersion;
  const requestFitAll =
    atelierCtx?.requestFitAll ?? (() => setLocalFitVersion(v => v + 1));
  const resetCameraTo100 =
    atelierCtx?.resetCameraTo100 ?? (() => setLocalCamera(DEFAULT_LOCAL_CAMERA));
  const standaloneCursorCm = atelierCtx ? undefined : localCursorCm;
  const setCursorCm = atelierCtx?.setCursorCm ?? setLocalCursorCm;
  const cadViewMode = atelierCtx?.cadViewMode ?? localCadViewMode;
  const setCadViewMode = atelierCtx?.setCadViewMode ?? setLocalCadViewMode;
  const assemblyScenario = atelierCtx?.assemblyScenario ?? localAssemblyScenario;
  const setAssemblyScenario = atelierCtx?.setAssemblyScenario ?? setLocalAssemblyScenario;
  const selectedPrototypeId = atelierCtx?.selectedPrototypeId ?? localSelectedPrototypeId;
  const setSelectedPrototypeId = atelierCtx?.setSelectedPrototypeId ?? setLocalSelectedPrototypeId;
  const layerVisibility = atelierCtx?.layerVisibility ?? localLayerVisibility;
  const toggleLayerVisibility =
    atelierCtx?.toggleLayerVisibility ??
    ((key: keyof PatternCadLayerVisibility) =>
      setLocalLayerVisibility(prev => ({ ...prev, [key]: !prev[key] })));
  const enabledGradingSizes = atelierCtx?.enabledGradingSizes ?? localEnabledGradingSizes;
  const hoveredEntity = atelierCtx?.hoveredEntity ?? localHoveredEntity;
  const setHoveredEntity = atelierCtx?.setHoveredEntity ?? setLocalHoveredEntity;
  const inspectedEntity = atelierCtx?.inspectedEntity ?? localInspectedEntity;
  const setInspectedEntity = atelierCtx?.setInspectedEntity ?? setLocalInspectedEntity;
  const showControlPolygon = atelierCtx?.showControlPolygon ?? localShowControlPolygon;
  const measureSubMode = atelierCtx?.measureSubMode ?? localMeasureSubMode;
  const setMeasureSubMode = atelierCtx?.setMeasureSubMode ?? setLocalMeasureSubMode;
  const measurementHoverEntity = atelierCtx?.measurementHoverEntity ?? localMeasureHover;
  const setMeasurementHoverEntity = atelierCtx?.setMeasurementHoverEntity ?? setLocalMeasureHover;
  const measurementSession = atelierCtx?.measurementSession ?? localMeasureSession;
  const recordMeasurementEntityClick =
    atelierCtx?.recordMeasurementEntityClick ??
    ((entity: CadInspectableEntity) =>
      setLocalMeasureSession(prev => applyMeasurementEntityClick(prev, entity, localMeasureSubMode)));
  const clearMeasurementSession =
    atelierCtx?.clearMeasurementSession ??
    (() => {
      setLocalMeasureSession(EMPTY_MEASUREMENT_SESSION);
      setLocalMeasureHover(null);
    });
  const handleMeasurementToolTransition =
    atelierCtx?.handleMeasurementToolTransition ??
    ((nextTool: string) => {
      if (nextTool !== 'measure-preview') setLocalMeasureHover(null);
      setLocalMeasureSession(prev => transitionMeasurementSessionOnToolExit(prev, nextTool));
    });

  const selectedPieceId = externalSelectedPieceId ?? localSelectedPieceId;
  const setSelectedPieceId = (nextId: string) => {
    setLocalSelectedPieceId(nextId);
    externalOnSelectPieceId?.(nextId);
  };

  // Keyboard shortcuts for Pattern Atelier tool modes (V/H/I/M/A/W/L/N/D/S + G for Drafting Guide Note)
  useEffect(() => {
    if (!viewportCtx) return;
    const isTypingTarget = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string') return;
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'g') {
        viewportCtx.addEphemeralOverlay();
        return;
      }
      const mappedTool = resolvePatternAtelierShortcut(key);
      if (mappedTool) {
        viewportCtx.setActiveTool(mappedTool, 'pattern-atelier');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewportCtx]);

  // Clear ephemeral hover state & enforce Binding Decision 2 tool transitions
  useEffect(() => {
    if (activeTool !== 'inspect-entity' || cadViewMode !== 'pieces') {
      setHoveredEntity(null);
    }
    if (activeTool === 'measure-preview') {
      setInspectedEntity(null);
    }
    handleMeasurementToolTransition(cadViewMode === 'pieces' ? activeTool : 'view-mode-exit');
  }, [
    activeTool,
    cadViewMode,
    setHoveredEntity,
    setInspectedEntity,
    handleMeasurementToolTransition
  ]);

  // Single authoritative production workspace bundle (shared with Module 05)
  const fallbackBundle = useMemo(() => {
    if (externalBundle) return null;
    return buildAuthoritativeProductionWorkspaceBundle({
      projectId: 'project-patroner-default',
      tenantId: 'tenant-studio-local',
      designSpec: currentSpec,
      measurements,
      activeSize,
      bomControls,
      governance: {
        bodiceDartStyle,
        sleeveEaseStrategy,
        strictUncertaintyGate,
        requireApprovedGovernance,
        measurementProvenance,
        measurementApprovalState,
        measurementProvenanceEvidence
      }
    });
  }, [
    externalBundle,
    currentSpec,
    measurements,
    activeSize,
    bomControls,
    bodiceDartStyle,
    sleeveEaseStrategy,
    strictUncertaintyGate,
    requireApprovedGovernance,
    measurementProvenance,
    measurementApprovalState,
    measurementProvenanceEvidence
  ]);

  const workspaceBundle = externalBundle ?? fallbackBundle!;
  const {
    isCadSupported,
    pieces: bundlePieces,
    assemblyResult: authoritativeAssemblyResult,
    draftValidation: validationReport,
    gradedPatternSet,
    m05Package,
    liveSnapshot
  } = workspaceBundle;

  const pieces: PatternPiece[] = useMemo(() => [...bundlePieces], [bundlePieces]);

  // Read-only UX-2.3.1 render artifact bundle adapted from C0-Legacy TS output
  const c0RenderArtifact = useMemo(
    () =>
      adaptC0LegacyBundleToRenderArtifact({
        workspaceBundle,
        specificationRevisionId:
          liveSnapshot?.revisionId ?? `${currentSpec.id}-v${currentSpec.version}`,
        measurementRevisionId: `meas-${String(activeSize).toUpperCase()}`
      }),
    [workspaceBundle, liveSnapshot?.revisionId, currentSpec.id, currentSpec.version, activeSize]
  );

  const renderArtifact = import.meta.env.DEV && devArtifactOverride ? devArtifactOverride : c0RenderArtifact;

  // Reconcile UX-2.3.2 CAD board presentation state with the active immutable artifact
  const syncAtelierArtifact = atelierCtx?.syncArtifact;
  useEffect(() => {
    syncAtelierArtifact?.(renderArtifact);
  }, [syncAtelierArtifact, renderArtifact]);

  const localResolvedDiagnostics = useMemo(
    () => (atelierCtx ? null : resolveArtifactDiagnostics(renderArtifact)),
    [atelierCtx, renderArtifact]
  );
  const resolvedDiagnostics = atelierCtx?.resolvedDiagnostics ?? localResolvedDiagnostics!;
  const showDiagnosticsOverlay = atelierCtx?.showDiagnosticsOverlay ?? localShowDiagnosticsOverlay;
  const toggleDiagnosticsOverlay =
    atelierCtx?.toggleDiagnosticsOverlay ?? (() => setLocalShowDiagnosticsOverlay(prev => !prev));
  const diagnosticSeverityFilter =
    atelierCtx?.diagnosticSeverityFilter ?? DEFAULT_DIAGNOSTIC_SEVERITY_FILTER;
  const selectedDiagnosticKey = atelierCtx?.selectedDiagnosticKey ?? localSelectedDiagKey;
  const hoveredDiagnosticKey = atelierCtx?.hoveredDiagnosticKey ?? localHoveredDiagKey;
  const selectDiagnostic = atelierCtx?.selectDiagnostic ?? setLocalSelectedDiagKey;
  const setHoveredDiagnosticKey = atelierCtx?.setHoveredDiagnosticKey ?? setLocalHoveredDiagKey;

  // Synchronize external entity strip piece selection ONLY when externalSelectedPieceId changes,
  // so clearing board selection (Escape, empty canvas click, Clear) is never immediately overridden.
  const lastSyncedExternalPieceRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!atelierCtx) return;
    if (externalSelectedPieceId === lastSyncedExternalPieceRef.current) return;
    lastSyncedExternalPieceRef.current = externalSelectedPieceId;
    if (!externalSelectedPieceId) return;
    if (
      atelierCtx.boardState.placementsByPieceId[externalSelectedPieceId] &&
      !atelierCtx.boardState.selectedPieceIds.includes(externalSelectedPieceId)
    ) {
      atelierCtx.selectPiece(externalSelectedPieceId, { expandGroup: false });
    }
  }, [atelierCtx, externalSelectedPieceId]);

  // Interactive assembly diagnostic preview (diverges locally only for explicit incompatible-xs-flat toggle)
  const { assemblyResult, assemblyError } = useMemo(() => {
    let resolvedResult: BodiceSleeveAssemblyResult | undefined = authoritativeAssemblyResult;
    let resolvedError: string | undefined = undefined;
    if (
      currentSpec.garmentCategory === 'bodice' &&
      pieces.length >= 2 &&
      assemblyScenario === 'incompatible-xs-flat'
    ) {
      try {
        const targetSleeveForAssembly = draftSleeveBlock(
          STANDARD_SIZING_SYSTEM.sizes.XS,
          currentSpec,
          { strategy: 'flat' }
        ).piece;

        resolvedResult = assembleBodiceSleeve({
          bodicePieces: pieces.slice(0, 2),
          sleevePiece: targetSleeveForAssembly,
          designSpec: currentSpec,
          measurements,
          options: {
            strategy: sleeveEaseStrategy,
            strictUncertaintyGate,
            measurementProvenance,
            measurementApprovalState,
            requireApprovedGovernance
          }
        });
      } catch (err) {
        resolvedResult = undefined;
        resolvedError = err instanceof Error ? err.message : String(err);
      }
    }
    return { assemblyResult: resolvedResult, assemblyError: resolvedError };
  }, [
    authoritativeAssemblyResult,
    currentSpec,
    pieces,
    assemblyScenario,
    measurements,
    sleeveEaseStrategy,
    strictUncertaintyGate,
    measurementProvenance,
    measurementApprovalState,
    requireApprovedGovernance
  ]);

  const activePrototypeRecord: PhysicalPrototypeRecord = useMemo(() => {
    return selectedPrototypeId === 'PROTO-BOD-2026-M-01' ||
      selectedPrototypeId === 'SYNTH-PROTO-BOD-M-CONFORMING'
      ? SYNTHETIC_TEST_PROTOTYPE_CONFORMING
      : SYNTHETIC_TEST_PROTOTYPE_DISCREPANT;
  }, [selectedPrototypeId]);

  const activePrototypeReport: FitValidationReport = useMemo(() => {
    return validatePhysicalFit(activePrototypeRecord);
  }, [activePrototypeRecord]);

  const primaryBoardSelectedId = atelierCtx?.boardState.selectedPieceIds[0] ?? selectedPieceId;
  const selectedPiece = pieces.find(p => p.id === primaryBoardSelectedId) ?? pieces[0];

  const effectiveViewMode: PatternCadViewMode =
    (!isCadSupported ||
      (cadViewMode === 'fit' && currentSpec.garmentCategory !== 'bodice')) &&
    cadViewMode !== 'pieces' &&
    cadViewMode !== 'simulation'
      ? 'pieces'
      : cadViewMode;

  const gradedNestReport = useMemo(
    () =>
      analyzeGradedNest({
        garmentCategory: currentSpec.garmentCategory,
        gradedPatternSet,
        enabledSizes: enabledGradingSizes,
        stackAnchor: atelierCtx?.gradingStackAnchor ?? 'center-axis-waist',
        compareToSize: atelierCtx?.gradingCompareToSize ?? 'XL',
        sourceArtifact: renderArtifact,
        proposalState: atelierCtx?.proposalState ?? null
      }),
    [
      currentSpec.garmentCategory,
      gradedPatternSet,
      enabledGradingSizes,
      atelierCtx?.gradingStackAnchor,
      atelierCtx?.gradingCompareToSize,
      renderArtifact,
      atelierCtx?.proposalState
    ]
  );

  const focusedAssemblyNode = useMemo(() => {
    const focusedId = atelierCtx?.focusedAssemblyNodeId;
    if (!focusedId) return null;
    const graph = buildUnifiedAssemblyGraph({
      garmentCategory: currentSpec.garmentCategory,
      sourceArtifact: renderArtifact,
      assemblyResult,
      proposalState: atelierCtx?.proposalState ?? null,
      wpAState: atelierCtx?.wpAState ?? null,
      boardState: atelierCtx?.boardState ?? null,
      resolvedDiagnostics
    });
    return graph.seamNodes.find(n => n.nodeId === focusedId) ?? null;
  }, [
    atelierCtx?.focusedAssemblyNodeId,
    currentSpec.garmentCategory,
    renderArtifact,
    assemblyResult,
    atelierCtx?.proposalState,
    atelierCtx?.wpAState,
    atelierCtx?.boardState,
    resolvedDiagnostics
  ]);

  const atelierZoomByFactor = atelierCtx?.zoomByFactor;
  const handleZoomIn = useCallback(() => {
    if (atelierZoomByFactor) {
      atelierZoomByFactor(1.2);
      return;
    }
    setLocalCamera(prev => ({ ...prev, zoom: clampCadZoom(prev.zoom * 1.2) }));
  }, [atelierZoomByFactor]);

  const handleZoomOut = useCallback(() => {
    if (atelierZoomByFactor) {
      atelierZoomByFactor(1 / 1.2);
      return;
    }
    setLocalCamera(prev => ({ ...prev, zoom: clampCadZoom(prev.zoom / 1.2) }));
  }, [atelierZoomByFactor]);

  // Fail-closed screen for unsupported garment categories (e.g., trouser, dress)
  if (!isCadSupported || !m05Package) {
    return (
      <div
        data-testid="pattern-atelier-unsupported"
        className="w-full h-full flex-1 min-h-0 flex overflow-hidden bg-[#F5F4F0]"
      >
        {atelierCtx && (
          <PatternLayersDrawer
            isCadSupported={false}
            garmentCategory={currentSpec.garmentCategory}
          />
        )}
        <div className="flex-1 min-w-0 overflow-y-auto px-4 lg:px-8 py-8">
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="border-b border-neutral-300 pb-4">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[11px] uppercase tracking-widest text-neutral-500 font-mono">
                  Pattern Atelier
                </span>
                <span className="text-neutral-300">/</span>
                <Badge variant="neutral" size="sm">SPECS ONLY CATEGORY</Badge>
              </div>
              <h2 className="text-xl font-serif font-bold text-neutral-900 tracking-tight">
                Deterministic CAD Block Pending
              </h2>
            </div>

            <div className="bg-white border border-amber-300 rounded-sm p-5 shadow-2xs space-y-4">
              <div className="flex items-center gap-2 text-amber-900 font-mono text-xs uppercase font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Deterministic CAD Block Pending for "{currentSpec.garmentCategory.toUpperCase()}"
                </span>
              </div>
              <p className="text-sm text-neutral-700 leading-relaxed">
                {getUnsupportedCategoryMessage(currentSpec.garmentCategory)} Patroner refuses to
                silently substitute a skirt block for a{' '}
                <strong className="uppercase">{currentSpec.garmentCategory}</strong> specification.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {onUpdateSpec && (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onUpdateSpec(INITIAL_CONCEPTS[0])}
                      className="font-mono text-xs uppercase"
                    >
                      Load Midi Skirt Block (CAD Ready)
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onUpdateSpec(INITIAL_CONCEPTS[2])}
                      className="font-mono text-xs uppercase"
                    >
                      Load Tailored Bodice + Sleeve (CAD Ready)
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onNavigateToMeasurements}
                  icon={<Compass className="w-3.5 h-3.5" />}
                >
                  Adjust Body Measurements
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const layoutResetKey = `${currentSpec.id}:${currentSpec.garmentCategory}:${bodiceDartStyle}:${sleeveEaseStrategy}:${activeSize}:${effectiveViewMode}`;
  const selectedIds = atelierCtx?.boardState.selectedPieceIds ?? [];
  const hasGroupedInSelection = Boolean(
    atelierCtx &&
      selectedIds.some(id => Boolean(atelierCtx.boardState.placementsByPieceId[id]?.groupId))
  );
  const overlapCount = atelierCtx?.overlapAdvisories.length ?? 0;

  const selectedPlacement =
    selectedPiece && atelierCtx?.boardState.placementsByPieceId[selectedPiece.id]
      ? atelierCtx.boardState.placementsByPieceId[selectedPiece.id]
      : null;

  const isLayersDrawerOpen = viewportCtx
    ? viewportCtx.layersPanelOpen
    : Boolean(atelierCtx?.layersDrawerOpen);

  const handleToggleLayersDrawer = () => {
    if (viewportCtx) {
      viewportCtx.toggleLayersPanel();
    } else if (atelierCtx) {
      atelierCtx.setLayersDrawerOpen(!atelierCtx.layersDrawerOpen);
    }
  };

  const handleOpenSimulation3D = () => {
    if (viewportCtx) {
      viewportCtx.setEnvironment('simulation-3d');
    } else {
      setCadViewMode('simulation');
    }
  };

  return (
    <div
      data-testid="pattern-atelier-workspace"
      className="w-full h-full flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#F5F4F0]"
    >
      {/* Assembly Error Notice (fail-closed) */}
      {effectiveViewMode === 'assembly' && assemblyError && (
        <div
          role="alert"
          className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 text-[11px] text-rose-900 flex items-center gap-2 shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Assembly evaluation failed closed: {assemblyError}</span>
        </div>
      )}

      {/* Dominant Full-Bleed Center Viewport Surface */}
      {effectiveViewMode === 'simulation' ? (
        <div
          data-testid="pattern-atelier-simulation-handoff"
          className="flex-1 min-h-0 overflow-y-auto px-4 lg:px-6 py-8"
        >
          <div className="max-w-xl mx-auto border border-stone-300 bg-white p-5 space-y-3 text-xs text-stone-700">
            <div className="font-semibold uppercase tracking-wider text-[11px] text-stone-900">
              3D Simulation Environment Available Directly in Top Bar
            </div>
            <p className="leading-relaxed">
              The dedicated Three.js 3D Simulation environment runs asynchronously with full
              provenance and AC-09 fit qualification tracking.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleOpenSimulation3D}
                className="border border-stone-900 bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-stone-800 cursor-pointer"
              >
                Open 3D Simulation
              </button>
              <button
                type="button"
                onClick={() => setCadViewMode('pieces')}
                className="border border-stone-300 bg-white px-3 py-1.5 text-[11px] font-medium text-stone-800 hover:bg-stone-50 cursor-pointer"
              >
                Return to 2D Pieces
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 flex relative overflow-hidden">
            {atelierCtx && effectiveViewMode === 'pieces' && (
              <PatternLayersDrawer
                isCadSupported={isCadSupported}
                garmentCategory={currentSpec.garmentCategory}
                onSyncPrimaryPiece={setSelectedPieceId}
              />
            )}

            <div className="flex-1 min-w-0 h-full relative flex flex-col overflow-hidden">
              {/* Floating Top-Center Contextual Tool Bar */}
              <PatternFloatingToolBar
                effectiveViewMode={effectiveViewMode}
                setCadViewMode={setCadViewMode}
                isCadSupported={isCadSupported}
                garmentCategory={currentSpec.garmentCategory}
                pieceCount={pieces.length}
                activeTool={activeTool}
                onSetTool={
                  viewportCtx
                    ? tool => viewportCtx.setActiveTool(tool, 'pattern-atelier')
                    : undefined
                }
                layersDrawerOpen={isLayersDrawerOpen}
                onToggleLayersDrawer={handleToggleLayersDrawer}
                snapEnabled={atelierCtx?.snapConfig.enabled ?? true}
                snapIntervalCm={atelierCtx?.snapConfig.gridIntervalCm ?? 1}
                onToggleSnap={() =>
                  atelierCtx?.updateSnapConfig({ enabled: !atelierCtx.snapConfig.enabled })
                }
                onChangeSnapInterval={intervalCm =>
                  atelierCtx?.updateSnapConfig({ gridIntervalCm: intervalCm })
                }
                selectedPieceCount={selectedIds.length}
                hasGroupedInSelection={hasGroupedInSelection}
                onGroupSelected={atelierCtx?.groupSelectedPieces}
                onUngroupSelected={atelierCtx?.ungroupSelectedPieces}
                hasProposalEdits={Boolean(atelierCtx?.proposalState?.hasEdits)}
                isProposalStale={Boolean(
                  atelierCtx?.proposalState &&
                    atelierCtx.proposalState.reconciliationStatus !== 'aligned'
                )}
                compareOriginalGeometry={atelierCtx?.compareOriginalGeometry ?? false}
                onToggleCompareOriginal={atelierCtx?.toggleCompareOriginalGeometry}
                measureSubMode={measureSubMode}
                onChangeMeasureSubMode={setMeasureSubMode}
                bodiceDartStyle={bodiceDartStyle}
                onChangeBodiceDartStyle={setBodiceDartStyle}
                sleeveEaseStrategy={sleeveEaseStrategy}
                onChangeSleeveEaseStrategy={setSleeveEaseStrategy}
                assemblyScenario={assemblyScenario}
                onChangeAssemblyScenario={setAssemblyScenario}
                selectedPrototypeId={selectedPrototypeId}
                onChangeSelectedPrototypeId={setSelectedPrototypeId}
                overlapCount={overlapCount}
                onOpenSimulation3D={handleOpenSimulation3D}
                bodiceControlsSlot={
                  currentSpec.garmentCategory === 'bodice' ? (
                    <div className="hidden xl:inline-flex items-center gap-1 border-l border-neutral-200 pl-1.5 shrink-0">
                      <select
                        aria-label="Bodice Dart Style"
                        data-testid="bodice-dart-select"
                        value={bodiceDartStyle}
                        onChange={e => setBodiceDartStyle(e.target.value as BodiceDartStyle)}
                        className="h-6 px-1 bg-white border border-neutral-300 rounded-xs text-[10px] text-neutral-900 cursor-pointer"
                      >
                        <option value="waist">Waist Dart</option>
                        <option value="side-bust">Side Bust</option>
                        <option value="shoulder">Shoulder Dart</option>
                        <option value="french">French Dart</option>
                        <option value="waist-and-side">Waist + Side</option>
                      </select>
                      <select
                        aria-label="Sleeve Ease Strategy"
                        data-testid="sleeve-ease-select"
                        value={sleeveEaseStrategy}
                        onChange={e => setSleeveEaseStrategy(e.target.value as SleeveEaseStrategy)}
                        className="h-6 px-1 bg-white border border-neutral-300 rounded-xs text-[10px] text-neutral-900 cursor-pointer"
                      >
                        <option value="tailored">Tailored Cap</option>
                        <option value="classic">Classic Cap</option>
                        <option value="fitted">Fitted Cap</option>
                        <option value="flat">Flat Cap</option>
                      </select>
                    </div>
                  ) : undefined
                }
              />

              {/* Independent Floating Top-Right Display & Layer Visibility Popover (Shift+L) */}
              {effectiveViewMode === 'pieces' && (
                <PatternLayerVisibilityPopover
                  layerVisibility={layerVisibility}
                  toggleLayerVisibility={toggleLayerVisibility}
                  showDiagnosticsOverlay={showDiagnosticsOverlay}
                  toggleDiagnosticsOverlay={toggleDiagnosticsOverlay}
                  diagnosticCount={resolvedDiagnostics.summary.total}
                  hasBlockingDiagnostics={
                    resolvedDiagnostics.summary.bySeverity.CRITICAL_BLOCKING > 0 ||
                    resolvedDiagnostics.summary.bySeverity.ERROR > 0
                  }
                />
              )}

              {/* Floating Bottom-Left Precision Numeric Input HUD */}
              {effectiveViewMode === 'pieces' &&
                atelierCtx &&
                selectedPiece &&
                selectedPlacement && (
                  <PatternNumericHud
                    targetLabel={selectedPiece.pieceCode}
                    targetScope="board-offset"
                    xCm={selectedPlacement.offsetXCm}
                    yCm={selectedPlacement.offsetYCm}
                    onCommitCm={(nextX, nextY) =>
                      atelierCtx.setPiecePositionCm(selectedPiece.id, nextX, nextY)
                    }
                  />
                )}

              <PatternCadCanvas
                artifact={renderArtifact}
                activeSize={activeSize}
                effectiveViewMode={effectiveViewMode}
                selectedPieceId={selectedPiece?.id ?? null}
                onSelectPieceId={setSelectedPieceId}
                activeTool={activeTool}
                showGrid={showGrid}
                layerVisibility={layerVisibility}
                camera={standaloneCamera}
                onChangeCamera={setCamera}
                fitRequestVersion={fitRequestVersion}
                cursorCm={standaloneCursorCm}
                onChangeCursorCm={setCursorCm}
                assemblyResult={assemblyResult}
                gradedPatternSet={gradedPatternSet ?? undefined}
                enabledGradingSizes={enabledGradingSizes}
                activePrototypeRecord={activePrototypeRecord}
                activePrototypeReport={activePrototypeReport}
                layoutResetKey={layoutResetKey}
                boardState={atelierCtx?.boardState}
                overlapAdvisories={atelierCtx?.overlapAdvisories}
                snapConfig={atelierCtx?.snapConfig}
                activeSnapGuides={atelierCtx?.activeSnapGuides}
                onSetActiveSnapGuides={atelierCtx?.setActiveSnapGuides}
                onSelectBoardPiece={atelierCtx?.selectPiece}
                onToggleBoardPiece={atelierCtx?.toggleSelectPiece}
                onSelectMarqueeRect={atelierCtx?.selectMarqueeRect}
                onClearBoardSelection={atelierCtx?.clearPieceSelection}
                onCommitMovePieces={atelierCtx?.commitMovePieces}
                onUndoBoard={atelierCtx?.undoBoard}
                onRedoBoard={atelierCtx?.redoBoard}
                onGroupSelected={atelierCtx?.groupSelectedPieces}
                onUngroupSelected={atelierCtx?.ungroupSelectedPieces}
                hoveredEntity={hoveredEntity}
                inspectedEntity={inspectedEntity}
                showControlPolygon={showControlPolygon}
                onHoverEntity={setHoveredEntity}
                onInspectEntity={setInspectedEntity}
                measurementHoverEntity={measurementHoverEntity}
                measurementSession={measurementSession}
                measurementEvaluation={
                  atelierCtx?.measurementEvaluation ??
                  evaluateMeasurementSession(
                    measurementSession,
                    renderArtifact,
                    atelierCtx?.boardState ?? {
                      placementsByPieceId: {},
                      layerOrder: [],
                      groupsById: {},
                      groupOrder: [],
                      selectedPieceIds: [],
                      nextGroupSequence: 1
                    }
                  )
                }
                onMeasurementHoverEntity={setMeasurementHoverEntity}
                onMeasureEntityClick={recordMeasurementEntityClick}
                onClearMeasurement={clearMeasurementSession}
                resolvedDiagnostics={resolvedDiagnostics}
                showDiagnosticsOverlay={showDiagnosticsOverlay}
                diagnosticSeverityFilter={diagnosticSeverityFilter}
                selectedDiagnosticKey={selectedDiagnosticKey}
                hoveredDiagnosticKey={hoveredDiagnosticKey}
                diagnosticLocateRequest={atelierCtx?.diagnosticLocateRequest ?? null}
                onSelectDiagnostic={selectDiagnostic}
                onHoverDiagnostic={setHoveredDiagnosticKey}
                inspectionTargetArtifact={atelierCtx?.inspectionTargetArtifact ?? renderArtifact}
                proposalState={atelierCtx?.proposalState ?? null}
                proposalIntegrity={atelierCtx?.proposalIntegrity ?? null}
                compareOriginalGeometry={atelierCtx?.compareOriginalGeometry ?? false}
                contourEditSelection={atelierCtx?.contourEditSelection ?? null}
                translateAdjacentHandles={atelierCtx?.translateAdjacentHandles ?? true}
                activeContinuityMode={atelierCtx?.activeContinuityMode ?? 'c0-corner'}
                pendingApproximatePreview={atelierCtx?.pendingApproximatePreview ?? null}
                onSelectContourEditTarget={atelierCtx?.setContourEditSelection}
                onCommitMoveContourVertex={atelierCtx?.commitMoveContourVertex}
                onCommitMoveBezierHandle={atelierCtx?.commitMoveBezierHandle}
                onCancelPendingApproximatePreview={atelierCtx?.cancelPendingApproximateOperation}
                onUndoProposal={atelierCtx?.undoProposal}
                onRedoProposal={atelierCtx?.redoProposal}
                gradedNestReport={gradedNestReport}
                showGradingCardinalVectors={atelierCtx?.showGradingCardinalVectors ?? true}
                focusedAssemblyNode={focusedAssemblyNode}
                boardFocusRequest={atelierCtx?.boardFocusRequest ?? null}
              />
            </div>
          </div>

          {/* Standalone fallback status bar only when rendered outside VisualStudioShell */}
          {!viewportCtx && (
            <PatternAtelierStatusBar
              camera={standaloneCamera}
              cursorCm={standaloneCursorCm}
              yAxisDirection={renderArtifact.coordinateFrame.yAxisDirection}
              authorityTier={renderArtifact.authorityTier}
              isProductionReady={renderArtifact.isProductionReady}
              selectedPieceLabel={
                selectedPiece ? `${selectedPiece.pieceCode} · ${selectedPiece.name}` : null
              }
              selectedPieceCount={selectedIds.length}
              snapConfig={atelierCtx?.snapConfig}
              activeSnapCount={atelierCtx?.activeSnapGuides.length ?? 0}
              onZoomIn={handleZoomIn}
              onZoomOut={handleZoomOut}
              onFitAll={requestFitAll}
              onReset100={resetCameraTo100}
            />
          )}
        </>
      )}
    </div>
  );
};
