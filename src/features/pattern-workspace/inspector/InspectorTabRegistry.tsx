/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-B0 / WP-B1 / WP-B2 — Modular Pattern Atelier Inspector Mode Tab Registry.
 *
 * Extracted from `PatternAtelierInspectorPanel.tsx` (D-B4 behavior-preserving
 * hub modularization) to cleanly route specialized non-piece-editor modes:
 *  - `assembly`: M04.3 Bodice–Sleeve `AssemblyInspectionPanel` + WP-B2 `UnifiedAssemblyInspectorSection`
 *  - `grading`: WP-B1 `PatternGradingInspectorSection` (Bodice XS–XXL nest + fail-closed P1-3 Skirt disclosure)
 */

import React from 'react';
import { AssemblyInspectionPanel, type AssemblyScenarioMode } from '../AssemblyInspectionPanel';
import { UnifiedAssemblyInspectorSection } from '../UnifiedAssemblyInspectorSection';
import { PatternGradingInspectorSection } from '../PatternGradingInspectorSection';
import type { BodiceSleeveAssemblyResult } from '../../../engine/assembly';
import type { GradedPatternSet } from '../../../engine/grading';
import type {
  GradeNestStackAnchor,
  GradedNestAnalysisReport,
  UnifiedAssemblyReport,
  UnifiedAssemblySeamNode
} from '../contracts/wp-b-shared-contracts';

export interface InspectorAssemblyTabProps {
  readonly assemblyResult?: BodiceSleeveAssemblyResult;
  readonly assemblyError?: string;
  readonly assemblyScenario: AssemblyScenarioMode;
  readonly onChangeScenario: (next: AssemblyScenarioMode) => void;
  readonly requireApprovedGovernance: boolean;
  readonly onToggleRequireApprovedGovernance: (next: boolean) => void;
  readonly strictUncertaintyGate: boolean;
  readonly onToggleStrictUncertaintyGate: (next: boolean) => void;
  readonly onNavigateToMeasurements: () => void;
  readonly unifiedAssemblyReport: UnifiedAssemblyReport;
  readonly focusedAssemblyNodeId: string | null;
  readonly onFocusAssemblyNode: (node: UnifiedAssemblySeamNode | null) => void;
  readonly onSelectDiagnosticKey?: (key: string) => void;
}

export const InspectorAssemblyTab: React.FC<InspectorAssemblyTabProps> = ({
  assemblyResult,
  assemblyError,
  assemblyScenario,
  onChangeScenario,
  requireApprovedGovernance,
  onToggleRequireApprovedGovernance,
  strictUncertaintyGate,
  onToggleStrictUncertaintyGate,
  onNavigateToMeasurements,
  unifiedAssemblyReport,
  focusedAssemblyNodeId,
  onFocusAssemblyNode,
  onSelectDiagnosticKey
}) => {
  return (
    <div className="space-y-3" data-testid="inspector-atelier-assembly">
      {/* WP-B2: Unified Multi-Piece Advisory Assembly Graph (Bodice & Skirt) */}
      <UnifiedAssemblyInspectorSection
        report={unifiedAssemblyReport}
        focusedNodeId={focusedAssemblyNodeId}
        onFocusNode={onFocusAssemblyNode}
        onSelectDiagnosticKey={onSelectDiagnosticKey}
      />

      {/* Preserved M04.3 Bodice–Sleeve Interval Assembly Inspection Panel */}
      {(assemblyResult || assemblyError) && (
        <AssemblyInspectionPanel
          assemblyResult={assemblyResult}
          assemblyError={assemblyError}
          scenario={assemblyScenario}
          onChangeScenario={onChangeScenario}
          requireApprovedGovernance={requireApprovedGovernance}
          onToggleRequireApprovedGovernance={onToggleRequireApprovedGovernance}
          strictUncertaintyGate={strictUncertaintyGate}
          onToggleStrictUncertaintyGate={onToggleStrictUncertaintyGate}
          onNavigateToMeasurements={onNavigateToMeasurements}
        />
      )}
    </div>
  );
};

export interface InspectorGradingTabProps {
  readonly report: GradedNestAnalysisReport;
  readonly gradedPatternSet?: GradedPatternSet;
  readonly enabledGradingSizes: Readonly<Record<string, boolean>>;
  readonly onToggleGradingSize: (size: string) => void;
  readonly stackAnchor: GradeNestStackAnchor;
  readonly onChangeStackAnchor: (anchor: GradeNestStackAnchor) => void;
  readonly showCardinalVectors: boolean;
  readonly onToggleCardinalVectors: () => void;
  readonly compareToSize: string | null;
  readonly onChangeCompareToSize: (size: string | null) => void;
}

export const InspectorGradingTab: React.FC<InspectorGradingTabProps> = ({
  report,
  gradedPatternSet,
  enabledGradingSizes,
  onToggleGradingSize,
  stackAnchor,
  onChangeStackAnchor,
  showCardinalVectors,
  onToggleCardinalVectors,
  compareToSize,
  onChangeCompareToSize
}) => {
  return (
    <div className="space-y-4 text-xs" data-testid="inspector-atelier-grading">
      <PatternGradingInspectorSection
        report={report}
        enabledGradingSizes={enabledGradingSizes}
        onToggleGradingSize={onToggleGradingSize}
        stackAnchor={stackAnchor}
        onChangeStackAnchor={onChangeStackAnchor}
        showCardinalVectors={showCardinalVectors}
        onToggleCardinalVectors={onToggleCardinalVectors}
        compareToSize={compareToSize}
        onChangeCompareToSize={onChangeCompareToSize}
      />

      {/* Preserved M04.5 Continuity Checks for Authorized Bodice Grading */}
      {report.supported && gradedPatternSet && (
        <section className="pt-3 border-t border-neutral-200 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-semibold text-neutral-500">
              M04.5 Continuity Checks
            </h4>
            <span
              className={`font-mono text-[10px] font-semibold ${
                gradedPatternSet.integrityReport.isOverallGradingValid
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }`}
            >
              {gradedPatternSet.integrityReport.isOverallGradingValid ? 'Passed' : 'Failed'}
            </span>
          </div>
          {gradedPatternSet.integrityReport.checks.slice(0, 6).map(chk => (
            <div
              key={chk.id}
              className="py-1.5 border-b border-neutral-100 last:border-b-0 space-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-neutral-800">{chk.name}</span>
                <span
                  className={`font-mono text-[10px] font-semibold ${
                    chk.status === 'pass' ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {chk.status}
                </span>
              </div>
              <p className="text-[11px] text-neutral-600">{chk.message}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
