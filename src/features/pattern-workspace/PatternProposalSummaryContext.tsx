/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B0 — Lightweight Read-Only Cross-Environment Proposal Summary Context.
 *
 * Exposes committed WP-A/WP-B proposal summary, revision drift status, and
 * read-only Payload v3 audit state to `VisualStudioShell`, `ProductionOverview`,
 * `SimulationFitPanel`, and `MeasurementWorkspace` WITHOUT subscribing those
 * consumers to high-frequency canvas camera, pointer, hover, or drag state.
 *
 * IMPORTANT GUARDRAIL:
 * - Uses non-cryptographic `summaryRevisionKey` for UI change tracking.
 * - Never exposes raw SHA-256 digests into `ContextualInspector.tsx`.
 * - Never pushes entries onto Viewport, Board, or Geometry Proposal undo stacks.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useProjectWorkspace } from '../../state/ProjectWorkspaceContext';
import {
  useOptionalPatternCommittedProposal
} from './PatternAtelierViewContext';
import type {
  CrossEnvProposalSummary,
  GradeNestStackAnchor,
  WorkspaceRevisionDriftReport,
  WorkspaceSourceContextSnapshot,
  WpBProposalPayloadV3SerializationResult
} from './contracts/wp-b-shared-contracts';
import {
  buildCrossEnvProposalSummary,
  captureWorkspaceSourceContext,
  evaluateWorkspaceRevisionDrift,
  serializeWpBProposalPayloadV3
} from './cross-env-drift-reconciler';
import { analyzeGradedNest } from './grading-nest-analysis';
import { buildUnifiedAssemblyGraph } from './unified-assembly-graph';
import { buildManufacturingPreflightReport } from './manufacturing-preflight';
import { buildSimulationProposalDivergenceReport } from './simulation-proposal-bridge';
import { adaptC0LegacyBundleToRenderArtifact } from './contracts/c0-legacy-adapter';
import { createEmptyProposalHistory } from './geometry-edit-proposal';

export interface PatternProposalSummaryContextValue {
  readonly summary: CrossEnvProposalSummary;
  readonly driftReport: WorkspaceRevisionDriftReport;
  readonly payloadV3DrawerOpen: boolean;
  readonly openPayloadV3Drawer: () => void;
  readonly closePayloadV3Drawer: () => void;
  readonly togglePayloadV3Drawer: () => void;
  /** Re-anchors the drift origin snapshot to the current workspace context (non-destructive review acknowledgement) */
  readonly acknowledgeDriftOrigin: () => void;
  /** Builds deterministic read-only Payload v3 on demand (never submitted to backend) */
  readonly buildPayloadV3Snapshot: (options?: {
    readonly stackAnchor?: GradeNestStackAnchor;
  }) => WpBProposalPayloadV3SerializationResult | null;
}

const PatternProposalSummaryContext = createContext<PatternProposalSummaryContextValue | null>(null);

export const PatternProposalSummaryProvider: React.FC<{ children: React.ReactNode }> = ({
  children
}) => {
  const {
    currentSpec,
    measurements,
    activeSize,
    bodiceDartStyle,
    sleeveEaseStrategy,
    workspaceBundle
  } = useProjectWorkspace();

  const committed = useOptionalPatternCommittedProposal();
  const [payloadV3DrawerOpen, setPayloadV3DrawerOpen] = useState(false);

  const activeArtifact = committed?.activeArtifact ?? null;
  const proposalHistory = committed?.proposalHistory ?? null;
  const proposalState = committed?.proposalState ?? null;
  const wpAState = committed?.wpAState ?? null;

  const currentContext: WorkspaceSourceContextSnapshot = useMemo(
    () =>
      captureWorkspaceSourceContext({
        currentSpec,
        measurements,
        activeSizeLabel: activeSize,
        bodiceDartStyle,
        sleeveEaseStrategy,
        sourceArtifact: activeArtifact
      }),
    [currentSpec, measurements, activeSize, bodiceDartStyle, sleeveEaseStrategy, activeArtifact]
  );

  const hasProposalActivity = Boolean(
    proposalState?.hasEdits ||
      (wpAState &&
        (wpAState.operations.some(o => o.enabled) ||
          Object.values(wpAState.seamCorrespondences).some(p => p.origin === 'user-proposal') ||
          Object.keys(wpAState.constructions).length > 0 ||
          Object.values(wpAState.pieceEngineering).some(
            eng =>
              eng.proposedNotches.some(n => n.origin === 'proposal-authored') ||
              eng.proposedDrillHoles.some(d => d.origin === 'proposal-authored') ||
              eng.proposedDarts.some(d => d.origin === 'proposal-authored')
          )))
  );

  // Capture origin context when first proposal edit/operation begins; reset when proposal clears
  const originContextRef = useRef<WorkspaceSourceContextSnapshot>(currentContext);
  const [originVersion, setOriginVersion] = useState(0);

  useEffect(() => {
    if (!hasProposalActivity) {
      originContextRef.current = currentContext;
    }
  }, [hasProposalActivity, currentContext]);

  const acknowledgeDriftOrigin = useCallback(() => {
    originContextRef.current = currentContext;
    setOriginVersion(v => v + 1);
  }, [currentContext]);

  const originContext = useMemo(
    () => (hasProposalActivity ? originContextRef.current : currentContext),
    // originVersion intentionally triggers recomputation when user acknowledges drift
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasProposalActivity, currentContext, originVersion]
  );

  const driftReport = useMemo(
    () =>
      evaluateWorkspaceRevisionDrift({
        originContext,
        currentContext,
        proposalState,
        wpAState,
        currentArtifact: activeArtifact
      }),
    [originContext, currentContext, proposalState, wpAState, activeArtifact]
  );

  const summary = useMemo(
    () =>
      buildCrossEnvProposalSummary({
        currentSpec,
        activeSizeLabel: activeSize,
        sourceArtifact: activeArtifact,
        proposalState,
        wpAState,
        driftReport
      }),
    [currentSpec, activeSize, activeArtifact, proposalState, wpAState, driftReport]
  );

  const openPayloadV3Drawer = useCallback(() => setPayloadV3DrawerOpen(true), []);
  const closePayloadV3Drawer = useCallback(() => setPayloadV3DrawerOpen(false), []);
  const togglePayloadV3Drawer = useCallback(() => setPayloadV3DrawerOpen(prev => !prev), []);

  const buildPayloadV3Snapshot = useCallback(
    (options?: { readonly stackAnchor?: GradeNestStackAnchor }): WpBProposalPayloadV3SerializationResult | null => {
      const resolvedArtifact =
        activeArtifact ??
        (workspaceBundle.isCadSupported && workspaceBundle.pieces.length > 0
          ? adaptC0LegacyBundleToRenderArtifact({
              workspaceBundle,
              specificationRevisionId: `${currentSpec.id}:v${currentSpec.version}`,
              measurementRevisionId: currentContext.measurementRevisionKey
            })
          : null);
      if (!resolvedArtifact) return null;
      const resolvedHistory = proposalHistory ?? createEmptyProposalHistory(resolvedArtifact);

      const gradingNest = analyzeGradedNest({
        garmentCategory: currentSpec.garmentCategory,
        gradedPatternSet: workspaceBundle.gradedPatternSet,
        stackAnchor: options?.stackAnchor ?? 'center-axis-waist',
        sourceArtifact: resolvedArtifact,
        proposalState
      });

      const unifiedAssembly = buildUnifiedAssemblyGraph({
        garmentCategory: currentSpec.garmentCategory,
        sourceArtifact: resolvedArtifact,
        assemblyResult: workspaceBundle.assemblyResult,
        proposalState,
        wpAState
      });

      const manufacturingPreflight = buildManufacturingPreflightReport({
        workspaceBundle,
        sourceArtifact: resolvedArtifact,
        proposalState,
        wpAState
      });

      const simulationDivergence = buildSimulationProposalDivergenceReport({
        proposalSummary: summary
      });

      return serializeWpBProposalPayloadV3({
        sourceArtifact: resolvedArtifact,
        proposalHistory: resolvedHistory,
        crossEnvironmentSummary: summary,
        revisionDrift: driftReport,
        gradingNest,
        unifiedAssembly,
        manufacturingPreflight,
        simulationDivergence
      });
    },
    [
      activeArtifact,
      proposalHistory,
      currentSpec.id,
      currentSpec.version,
      currentSpec.garmentCategory,
      currentContext.measurementRevisionKey,
      workspaceBundle,
      proposalState,
      wpAState,
      summary,
      driftReport
    ]
  );

  const value = useMemo<PatternProposalSummaryContextValue>(
    () => ({
      summary,
      driftReport,
      payloadV3DrawerOpen,
      openPayloadV3Drawer,
      closePayloadV3Drawer,
      togglePayloadV3Drawer,
      acknowledgeDriftOrigin,
      buildPayloadV3Snapshot
    }),
    [
      summary,
      driftReport,
      payloadV3DrawerOpen,
      openPayloadV3Drawer,
      closePayloadV3Drawer,
      togglePayloadV3Drawer,
      acknowledgeDriftOrigin,
      buildPayloadV3Snapshot
    ]
  );

  return (
    <PatternProposalSummaryContext.Provider value={value}>
      {children}
    </PatternProposalSummaryContext.Provider>
  );
};

export function useOptionalPatternProposalSummary(): PatternProposalSummaryContextValue | null {
  return useContext(PatternProposalSummaryContext);
}

export function usePatternProposalSummary(): PatternProposalSummaryContextValue {
  const ctx = useContext(PatternProposalSummaryContext);
  if (!ctx) {
    throw new Error('usePatternProposalSummary must be used inside a PatternProposalSummaryProvider.');
  }
  return ctx;
}
