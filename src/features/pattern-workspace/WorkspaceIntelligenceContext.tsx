/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C0 — Lightweight Read-Only Workspace Intelligence Context.
 *
 * Subscribes ONLY to committed `ProjectWorkspaceContext`, `useOptionalPatternCommittedProposal`,
 * `useOptionalPatternProposalSummary`, and optional Creative Studio concept/candidate metadata.
 * NEVER subscribes to high-frequency canvas camera, pointer, hover, or drag state.
 *
 * Also hosts the lightweight cross-environment `WorkflowNavigationTarget` dispatcher so
 * Pattern Quality findings, Traceability nodes, and Manufacturing Advisory items can deep-link
 * across Creative Studio, Pattern Atelier, Production Overview, 3D Fit Simulation, and
 * Bottom Dock tabs WITHOUT adding a fourth history stack or any new router.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState
} from 'react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import { useOptionalCreativeStudio } from '../creative-studio/CreativeStudioContext';
import { useOptionalPatternCommittedProposal } from './PatternAtelierViewContext';
import { useOptionalPatternProposalSummary } from './PatternProposalSummaryContext';
import { adaptC0LegacyBundleToRenderArtifact } from './contracts/c0-legacy-adapter';
import type {
  DesignToProductionTraceabilityReport,
  FabricEaseClaritySummary,
  ManufacturingProcessAdvisoryReport,
  UnifiedPatternQualityReport,
  WorkflowCadViewMode,
  WorkflowNavigationTarget
} from './contracts/wp-c-shared-contracts';
import { buildUnifiedPatternQualityReport } from './pattern-quality-report';
import { buildFabricEaseClaritySummary } from '../design-specification/design-intent-bridge';
import { buildDesignToProductionTraceabilityReport } from './revision-traceability-engine';
import { buildManufacturingProcessAdvisoryReport } from './manufacturing-process-advisory';
import { buildUnifiedAssemblyGraph } from './unified-assembly-graph';
import { buildManufacturingPreflightReport } from './manufacturing-preflight';
import { buildSimulationProposalDivergenceReport } from './simulation-proposal-bridge';
import type {
  DockTabId,
  SimulationProductionSubView,
  StudioEnvironment
} from '../../state/ViewportInteractionContext';

export interface ResolvedWorkflowNavigationPlan {
  readonly targetId: string;
  readonly label: string;
  readonly environment: StudioEnvironment | null;
  readonly simProdSubView: SimulationProductionSubView | null;
  readonly dockTab: DockTabId | null;
  readonly cadViewMode: WorkflowCadViewMode | null;
  readonly pieceId: string | null;
  readonly pieceCode: string | null;
  readonly seamId: string | null;
  readonly segmentId: string | null;
  readonly assemblyNodeId: string | null;
}

/**
 * Pure, deterministic resolver translating a `WorkflowNavigationTarget` into concrete
 * shell navigation actions without pushing onto any undo/redo history stack.
 */
export function resolveWorkflowNavigationPlan(
  target: WorkflowNavigationTarget
): ResolvedWorkflowNavigationPlan {
  const simProdSubView = target.simProdSubView ?? null;
  // If a simulation-production sub-view is requested without explicit environment, route to simulation-production
  const environment: StudioEnvironment | null =
    target.environment ??
    (simProdSubView
      ? 'simulation-production'
      : target.cadViewMode || target.pieceId || target.seamId || target.segmentId
        ? 'pattern-atelier'
        : null);

  return {
    targetId: target.targetId,
    label: target.label,
    environment,
    simProdSubView,
    dockTab: target.dockTab ?? null,
    cadViewMode: target.cadViewMode ?? null,
    pieceId: target.pieceId ?? null,
    pieceCode: target.pieceCode ?? null,
    seamId: target.seamId ?? null,
    segmentId: target.segmentId ?? null,
    assemblyNodeId: target.assemblyNodeId ?? null
  };
}

export type WorkflowNavigationHandler = (
  plan: ResolvedWorkflowNavigationPlan,
  rawTarget: WorkflowNavigationTarget
) => void;

export interface WorkspaceIntelligenceContextValue {
  readonly qualityReport: UnifiedPatternQualityReport;
  readonly traceabilityReport: DesignToProductionTraceabilityReport;
  readonly manufacturingAdvisoryReport: ManufacturingProcessAdvisoryReport;
  readonly fabricEaseClarity: FabricEaseClaritySummary;
  readonly lastNavigationTarget: WorkflowNavigationTarget | null;
  readonly navigateToWorkflowTarget: (target: WorkflowNavigationTarget) => void;
  readonly registerNavigationHandler: (handler: WorkflowNavigationHandler) => () => void;
}

const WorkspaceIntelligenceContext = createContext<WorkspaceIntelligenceContextValue | null>(null);

export const WorkspaceIntelligenceProvider: React.FC<{ children: React.ReactNode }> = ({
  children
}) => {
  const {
    currentSpec,
    measurements,
    activeSize,
    sleeveEaseStrategy,
    workspaceBundle
  } = useProjectWorkspace();

  const committed = useOptionalPatternCommittedProposal();
  const proposalSummaryCtx = useOptionalPatternProposalSummary();
  const creativeStudio = useOptionalCreativeStudio();

  const [lastNavigationTarget, setLastNavigationTarget] = useState<WorkflowNavigationTarget | null>(
    null
  );
  const handlersRef = useRef<Set<WorkflowNavigationHandler>>(new Set());

  const registerNavigationHandler = useCallback((handler: WorkflowNavigationHandler) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  const navigateToWorkflowTarget = useCallback((target: WorkflowNavigationTarget) => {
    const plan = resolveWorkflowNavigationPlan(target);
    setLastNavigationTarget(target);
    for (const handler of handlersRef.current) {
      handler(plan, target);
    }
  }, []);

  const resolvedArtifact = useMemo(() => {
    if (committed?.activeArtifact) return committed.activeArtifact;
    if (workspaceBundle.isCadSupported && workspaceBundle.pieces.length > 0) {
      return adaptC0LegacyBundleToRenderArtifact({
        workspaceBundle,
        specificationRevisionId:
          currentSpec.specificationRevisionId ?? `${currentSpec.id}:v${currentSpec.version}`,
        measurementRevisionId: `size-${activeSize}-w${measurements.waist}-h${measurements.lowHip}`
      });
    }
    return null;
  }, [
    committed?.activeArtifact,
    workspaceBundle,
    currentSpec.specificationRevisionId,
    currentSpec.id,
    currentSpec.version,
    activeSize,
    measurements.waist,
    measurements.lowHip
  ]);

  const proposalState = committed?.proposalState ?? null;
  const wpAState = committed?.wpAState ?? null;
  const proposalSummary = proposalSummaryCtx?.summary ?? null;
  const driftReport = proposalSummaryCtx?.driftReport ?? null;

  const studioConcept = creativeStudio?.document.concept ?? null;
  const studioAssets = useMemo(
    () => (creativeStudio ? Object.values(creativeStudio.document.assetsById) : []),
    [creativeStudio?.document.assetsById]
  );
  const selectedAiCandidate = useMemo(() => {
    if (!creativeStudio) return null;
    const { aiCandidates, selectedCandidateId } = creativeStudio.document;
    if (!selectedCandidateId) return aiCandidates[0] ?? null;
    return aiCandidates.find(c => c.id === selectedCandidateId) ?? aiCandidates[0] ?? null;
  }, [creativeStudio?.document.aiCandidates, creativeStudio?.document.selectedCandidateId]);

  // Share precomputed WP-B2/B3/B4 reports across WP-C1/C4 to avoid redundant work
  const precomputedAssemblyReport = useMemo(() => {
    if (!workspaceBundle.isCadSupported || !resolvedArtifact) return null;
    return buildUnifiedAssemblyGraph({
      garmentCategory: currentSpec.garmentCategory,
      sourceArtifact: resolvedArtifact,
      assemblyResult: workspaceBundle.assemblyResult,
      proposalState,
      wpAState
    });
  }, [
    workspaceBundle.isCadSupported,
    workspaceBundle.assemblyResult,
    currentSpec.garmentCategory,
    resolvedArtifact,
    proposalState,
    wpAState
  ]);

  const precomputedPreflightReport = useMemo(
    () =>
      buildManufacturingPreflightReport({
        workspaceBundle,
        sourceArtifact: resolvedArtifact,
        proposalState,
        wpAState
      }),
    [workspaceBundle, resolvedArtifact, proposalState, wpAState]
  );

  const precomputedSimulationDivergence = useMemo(
    () =>
      proposalSummary
        ? buildSimulationProposalDivergenceReport({ proposalSummary })
        : null,
    [proposalSummary]
  );

  const qualityReport = useMemo(
    () =>
      buildUnifiedPatternQualityReport({
        currentSpec,
        measurements,
        sleeveEaseStrategy,
        workspaceBundle,
        sourceArtifact: resolvedArtifact,
        proposalState,
        wpAState,
        proposalSummary,
        precomputedAssemblyReport,
        precomputedPreflightReport,
        precomputedSimulationDivergence
      }),
    [
      currentSpec,
      measurements,
      sleeveEaseStrategy,
      workspaceBundle,
      resolvedArtifact,
      proposalState,
      wpAState,
      proposalSummary,
      precomputedAssemblyReport,
      precomputedPreflightReport,
      precomputedSimulationDivergence
    ]
  );

  const fabricEaseClarity = useMemo(
    () =>
      buildFabricEaseClaritySummary({
        spec: currentSpec,
        measurements,
        sleeveEaseStrategy
      }),
    [currentSpec, measurements, sleeveEaseStrategy]
  );

  const traceabilityReport = useMemo(
    () =>
      buildDesignToProductionTraceabilityReport({
        currentSpec,
        measurements,
        activeSize,
        workspaceBundle,
        sourceArtifact: resolvedArtifact,
        proposalState,
        wpAState,
        driftReport,
        studioConcept,
        studioAssets,
        selectedAiCandidate
      }),
    [
      currentSpec,
      measurements,
      activeSize,
      workspaceBundle,
      resolvedArtifact,
      proposalState,
      wpAState,
      driftReport,
      studioConcept,
      studioAssets,
      selectedAiCandidate
    ]
  );

  const manufacturingAdvisoryReport = useMemo(
    () =>
      buildManufacturingProcessAdvisoryReport({
        currentSpec,
        workspaceBundle,
        sourceArtifact: resolvedArtifact,
        proposalState,
        wpAState,
        precomputedPreflightReport
      }),
    [
      currentSpec,
      workspaceBundle,
      resolvedArtifact,
      proposalState,
      wpAState,
      precomputedPreflightReport
    ]
  );

  const value = useMemo<WorkspaceIntelligenceContextValue>(
    () => ({
      qualityReport,
      traceabilityReport,
      manufacturingAdvisoryReport,
      fabricEaseClarity,
      lastNavigationTarget,
      navigateToWorkflowTarget,
      registerNavigationHandler
    }),
    [
      qualityReport,
      traceabilityReport,
      manufacturingAdvisoryReport,
      fabricEaseClarity,
      lastNavigationTarget,
      navigateToWorkflowTarget,
      registerNavigationHandler
    ]
  );

  return (
    <WorkspaceIntelligenceContext.Provider value={value}>
      {children}
    </WorkspaceIntelligenceContext.Provider>
  );
};

export function useOptionalWorkspaceIntelligence(): WorkspaceIntelligenceContextValue | null {
  return useContext(WorkspaceIntelligenceContext);
}

export function useWorkspaceIntelligence(): WorkspaceIntelligenceContextValue {
  const ctx = useContext(WorkspaceIntelligenceContext);
  if (!ctx) {
    throw new Error(
      'useWorkspaceIntelligence must be used inside a WorkspaceIntelligenceProvider.'
    );
  }
  return ctx;
}
