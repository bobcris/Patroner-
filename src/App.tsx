/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { ProjectWorkspaceProvider, useProjectWorkspace } from './state/ProjectWorkspaceContext';
import {
  ViewportInteractionProvider,
  useViewportInteraction
} from './state/ViewportInteractionContext';
import { CreativeStudioProvider } from './features/creative-studio/CreativeStudioContext';
import { CreativeStudioWorkspace } from './features/creative-studio/CreativeStudioWorkspace';
import { VisualStudioShell } from './components/studio-shell/VisualStudioShell';
import { WorkspaceLoadingFallback } from './components/studio-shell/WorkspaceLoadingFallback';
import { PatternAtelierViewProvider } from './features/pattern-workspace/PatternAtelierViewContext';
import { PatternProposalSummaryProvider } from './features/pattern-workspace/PatternProposalSummaryContext';
import { WorkspaceIntelligenceProvider } from './features/pattern-workspace/WorkspaceIntelligenceContext';
import { SimulationRuntimeProvider } from './features/simulation-3d/runtime/SimulationRuntimeContext';

const LazyPatternWorkspace = lazy(() =>
  import('./features/pattern-workspace/PatternWorkspace').then(m => ({
    default: m.PatternWorkspace
  }))
);

const LazySimulation3DWorkspace = lazy(() =>
  import('./features/simulation-3d/Simulation3DWorkspace').then(m => ({
    default: m.Simulation3DWorkspace
  }))
);

const LazyProductionOverview = lazy(() =>
  import('./features/production/ProductionOverview').then(m => ({
    default: m.ProductionOverview
  }))
);

const LazyProductionWorkspace = lazy(() =>
  import('./features/production/ProductionWorkspace').then(m => ({
    default: m.ProductionWorkspace
  }))
);

const LazyAdminDashboardShell = lazy(() =>
  import('./features/admin/AdminDashboardShell').then(m => ({
    default: m.AdminDashboardShell
  }))
);

const ConnectedVisualWorkspace: React.FC = () => {
  const {
    currentSpec,
    conceptHistory,
    updateSpec,
    referenceImage,
    setReferenceImage,
    studioDraftBrief,
    updateStudioDraftBrief,
    activeSize,
    measurements,
    measurementProvenance,
    measurementApprovalState,
    measurementProvenanceEvidence,
    bomControls,
    setBomControls,
    bodiceDartStyle,
    setBodiceDartStyle,
    sleeveEaseStrategy,
    setSleeveEaseStrategy,
    strictUncertaintyGate,
    setStrictUncertaintyGate,
    requireApprovedGovernance,
    setRequireApprovedGovernance,
    workspaceBundle,
    commitProductionBaseline,
    syncWorkingDraftSnapshot
  } = useProjectWorkspace();

  const {
    activeTool,
    setEnvironment,
    openDockTab,
    selectedPieceId,
    selectEntity,
    camera,
    updateCamera
  } = useViewportInteraction();

  const renderProductionOverview = () => (
    <Suspense
      fallback={
        <WorkspaceLoadingFallback
          label="Production Overview"
          detail="Preparing manufacturing preflight, BOM, and release gate checks."
        />
      }
    >
      <LazyProductionOverview
        currentSpec={currentSpec}
        measurements={measurements}
        activeSize={activeSize}
        measurementProvenance={measurementProvenance}
        measurementApprovalState={measurementApprovalState}
        measurementProvenanceEvidence={measurementProvenanceEvidence}
        workspaceBundle={workspaceBundle}
        bomControls={bomControls}
        onChangeBomControls={setBomControls}
        onCommitProductionBaseline={commitProductionBaseline}
        onSyncWorkingDraftSnapshot={syncWorkingDraftSnapshot}
        onNavigateToCAD={() => setEnvironment('pattern-atelier')}
      />
    </Suspense>
  );

  return (
    <VisualStudioShell
      renderCreativeStudio={() => (
        <CreativeStudioWorkspace
          currentSpec={currentSpec}
          onUpdateSpec={updateSpec}
          referenceImage={referenceImage}
          onChangeReferenceImage={asset => {
            setReferenceImage(asset);
            if (asset) {
              selectEntity({
                kind: 'reference-image',
                id: `ref:${asset.name}`,
                label: asset.name,
                name: asset.name,
                sizeBytes: asset.sizeBytes
              });
            }
          }}
          draftBrief={studioDraftBrief}
          onUpdateDraftBrief={updateStudioDraftBrief}
          conceptHistory={conceptHistory}
        />
      )}
      renderPatternAtelier={() => (
        <Suspense
          fallback={
            <WorkspaceLoadingFallback
              label="Pattern Atelier"
              detail="Loading 2D parametric CAD canvas, snapping, and diagnostics."
            />
          }
        >
          <LazyPatternWorkspace
            currentSpec={currentSpec}
            measurements={measurements}
            activeSize={activeSize}
            measurementProvenance={measurementProvenance}
            measurementApprovalState={measurementApprovalState}
            measurementProvenanceEvidence={measurementProvenanceEvidence}
            workspaceBundle={workspaceBundle}
            bomControls={bomControls}
            onChangeBomControls={setBomControls}
            bodiceDartStyle={bodiceDartStyle}
            onChangeBodiceDartStyle={setBodiceDartStyle}
            sleeveEaseStrategy={sleeveEaseStrategy}
            onChangeSleeveEaseStrategy={setSleeveEaseStrategy}
            strictUncertaintyGate={strictUncertaintyGate}
            onToggleStrictUncertaintyGate={setStrictUncertaintyGate}
            requireApprovedGovernance={requireApprovedGovernance}
            onToggleRequireApprovedGovernance={setRequireApprovedGovernance}
            onCommitProductionBaseline={commitProductionBaseline}
            onSyncWorkingDraftSnapshot={syncWorkingDraftSnapshot}
            onNavigateToProduction={() => setEnvironment('production')}
            onNavigateToMeasurements={() => openDockTab('sizing-ease')}
            onUpdateSpec={updateSpec}
            selectedPieceId={selectedPieceId}
            onSelectPieceId={pieceId => {
              const found = workspaceBundle.pieces.find(p => p.id === pieceId);
              if (found) {
                selectEntity({
                  kind: 'pattern-piece',
                  id: found.id,
                  pieceId: found.id,
                  pieceCode: found.pieceCode,
                  label: found.name
                });
              }
            }}
            onSelectSeam={(piece, seam) => {
              selectEntity({
                kind: 'seam',
                id: `${piece.id}:${seam.id}`,
                pieceId: piece.id,
                seamId: seam.id,
                label: `${piece.name} · ${seam.name}`,
                lengthCm: seam.lengthCm,
                pairedSeamName: seam.pairedSeamName
              });
            }}
            externalZoom={camera.zoom}
            onChangeZoom={nextZoom =>
              updateCamera({ zoom: nextZoom }, `Set zoom ${Math.round(nextZoom * 100)}%`)
            }
            activeTool={activeTool}
            showGrid={camera.showGrid}
          />
        </Suspense>
      )}
      renderSimulation3D={({ compactSplitMode }) => (
        <Suspense
          fallback={
            <WorkspaceLoadingFallback
              label="3D Simulation"
              detail="Initializing Three.js viewport and asynchronous cloth worker."
            />
          }
        >
          <LazySimulation3DWorkspace compactSplitMode={compactSplitMode} />
        </Suspense>
      )}
      renderProductionWorkbench={() => (
        <Suspense
          fallback={
            <WorkspaceLoadingFallback
              label="Production Workbench"
              detail="Loading production navigator, tech pack, and export gate controls."
            />
          }
        >
          <LazyProductionWorkspace renderProductionOverview={renderProductionOverview} />
        </Suspense>
      )}
      renderProductionOverview={renderProductionOverview}
      renderAdminDashboard={({ onAnnounce }) => (
        <Suspense
          fallback={
            <WorkspaceLoadingFallback
              label="Administration Dashboard"
              detail="Loading Patroner Central Administration and Dataset Atelier module registry."
            />
          }
        >
          <LazyAdminDashboardShell onAnnounce={onAnnounce} />
        </Suspense>
      )}
    />
  );
};

export default function App() {
  return (
    <ProjectWorkspaceProvider>
      <CreativeStudioProvider>
        <PatternAtelierViewProvider>
          <PatternProposalSummaryProvider>
            <WorkspaceIntelligenceProvider>
              <SimulationRuntimeProvider>
                <ViewportInteractionProvider>
                  <ConnectedVisualWorkspace />
                </ViewportInteractionProvider>
              </SimulationRuntimeProvider>
            </WorkspaceIntelligenceProvider>
          </PatternProposalSummaryProvider>
        </PatternAtelierViewProvider>
      </CreativeStudioProvider>
    </ProjectWorkspaceProvider>
  );
}
