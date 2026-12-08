/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Camera,
  ClipboardCheck,
  FileCode2,
  GitFork,
  Grid,
  List,
  RefreshCw,
  Scale,
  ShieldCheck,
  Target,
  X
} from 'lucide-react';
import type { DatasetAtelierSubModuleId } from '../admin/types';
import { useDatasetAtelier } from './DatasetAtelierContext';
import { DatasetGraphWorkspace } from './graph/DatasetGraphWorkspace';
import { DatasetGalleryView } from './gallery/DatasetGalleryView';
import {
  CreateCollectionModal,
  CreateGarmentModal,
  GarmentRegistryView
} from './registry/GarmentModalsAndRegistry';
import { GarmentDossierDrawer } from './registry/GarmentDossierDrawer';
import {
  TechnicalPatternVaultView,
  VisualCaptureAndEvidenceView
} from './evidence/EvidenceStudioView';
import {
  AnnotationWorkspaceView,
  ReviewAdjudicationView
} from './review/ReviewPipelineView';
import {
  BenchmarkLaboratoryView,
  DatasetOverviewAndIntegrityView
} from './overview/DatasetOverviewAndLabView';

export interface DatasetAtelierWorkspaceProps {
  readonly activeSubModuleId: DatasetAtelierSubModuleId;
  readonly onSelectSubModule: (subModuleId: DatasetAtelierSubModuleId) => void;
}

const MODE_TABS: readonly {
  readonly id: DatasetAtelierSubModuleId;
  readonly label: string;
  readonly icon: React.ReactNode;
}[] = [
  { id: 'graph-workspace', label: 'Graph', icon: <GitFork className="w-3.5 h-3.5" /> },
  { id: 'dataset-gallery', label: 'Gallery', icon: <Grid className="w-3.5 h-3.5" /> },
  { id: 'garment-registry', label: 'Registry', icon: <List className="w-3.5 h-3.5" /> },
  { id: 'visual-capture-studio', label: 'Evidence', icon: <Camera className="w-3.5 h-3.5" /> },
  { id: 'technical-pattern-vault', label: 'Patterns', icon: <FileCode2 className="w-3.5 h-3.5" /> },
  { id: 'annotation-workspace', label: 'Annotate', icon: <ClipboardCheck className="w-3.5 h-3.5" /> },
  { id: 'review-adjudication', label: 'Adjudicate', icon: <Scale className="w-3.5 h-3.5" /> },
  { id: 'dataset-dashboard', label: 'Integrity', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  { id: 'benchmark-laboratory', label: 'Benchmark Lab', icon: <Target className="w-3.5 h-3.5" /> }
];

export const DatasetAtelierWorkspace: React.FC<DatasetAtelierWorkspaceProps> = ({
  activeSubModuleId,
  onSelectSubModule
}) => {
  const { workspace, loading, error, notice, clearNotice, refresh } = useDatasetAtelier();
  const activeTabRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    activeTabRef.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeSubModuleId]);

  const isGraphMode = activeSubModuleId === 'graph-workspace';

  return (
    <div
      data-testid="dataset-atelier-workspace"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--patroner-canvas)] text-[var(--patroner-ink)]"
    >
      {/* Compact Visual-First Workspace Mode Switcher Strip */}
      <div
        role="tablist"
        aria-label="Dataset Atelier Views"
        className="px-2.5 xl:px-3 py-1.5 border-b border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex items-center justify-between gap-2 overflow-x-auto shrink-0"
      >
        <div className="flex items-center gap-0.5 xl:gap-1 min-w-0">
          {MODE_TABS.map(tab => {
            const active = activeSubModuleId === tab.id;
            return (
              <button
                key={tab.id}
                ref={active ? activeTabRef : undefined}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`atelier-tab-${tab.id}`}
                onClick={() => onSelectSubModule(tab.id)}
                className={`h-8 px-2 xl:px-2.5 rounded-xs text-[11px] xl:text-xs font-medium inline-flex items-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] ${
                  active
                    ? 'bg-[var(--patroner-ink)] text-[var(--patroner-surface)]'
                    : 'text-[var(--patroner-ink-muted)] hover:text-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {workspace && (
          <div className="hidden xl:flex items-center gap-2 font-mono text-[10px] text-[var(--patroner-ink-muted)] shrink-0">
            <span>
              PGQ-001: {workspace.integrity.activeGarments}/{workspace.integrity.targetGarments}
            </span>
            <span>·</span>
            <span>E1: {workspace.integrity.totalEvidenceImages}</span>
            <span>·</span>
            <span>Eligible: {workspace.integrity.garmentsEligibleForBenchmark}</span>
          </div>
        )}
      </div>

      {/* Live Feedback Notice Banner */}
      {notice && (
        <div
          role="status"
          data-testid="dataset-atelier-notice"
          className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 shrink-0 ${
            notice.tone === 'error'
              ? 'bg-[var(--patroner-status-err-bg)] border-[var(--patroner-status-err-border)] text-[var(--patroner-status-err-ink)]'
              : notice.tone === 'warning'
                ? 'bg-[var(--patroner-status-warn-bg)] border-[var(--patroner-status-warn-border)] text-[var(--patroner-status-warn-ink)]'
                : notice.tone === 'success'
                  ? 'bg-[var(--patroner-status-ok-bg)] border-[var(--patroner-status-ok-border)] text-[var(--patroner-status-ok-ink)]'
                  : 'bg-[var(--patroner-surface-muted)] border-[var(--patroner-border)] text-[var(--patroner-ink)]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss notification"
            className="p-0.5 rounded-xs hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {loading && !workspace ? (
        <div className="flex-1 flex items-center justify-center p-8 text-xs text-[var(--patroner-ink-muted)] gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Loading PGQ-001 Dataset Atelier workspace…</span>
        </div>
      ) : error && !workspace ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md p-5 rounded-sm border border-[var(--patroner-status-err-border)] bg-[var(--patroner-status-err-bg)] text-[var(--patroner-status-err-ink)] space-y-2 text-xs text-start">
            <p className="font-semibold">Unable to Load Dataset Atelier</p>
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="px-3 py-1.5 rounded-xs bg-[var(--patroner-ink)] text-[var(--patroner-surface)] font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      ) : isGraphMode ? (
        <DatasetGraphWorkspace onOpenSubModule={onSelectSubModule} />
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 lg:px-7 lg:py-6">
          <div className="max-w-7xl mx-auto">
            {activeSubModuleId === 'dataset-gallery' && (
              <DatasetGalleryView onOpenSubModule={onSelectSubModule} />
            )}
            {activeSubModuleId === 'garment-registry' && (
              <GarmentRegistryView onOpenSubModule={onSelectSubModule} />
            )}
            {activeSubModuleId === 'visual-capture-studio' && (
              <VisualCaptureAndEvidenceView />
            )}
            {activeSubModuleId === 'technical-pattern-vault' && (
              <TechnicalPatternVaultView />
            )}
            {activeSubModuleId === 'annotation-workspace' && (
              <AnnotationWorkspaceView />
            )}
            {activeSubModuleId === 'review-adjudication' && (
              <ReviewAdjudicationView />
            )}
            {activeSubModuleId === 'dataset-dashboard' && (
              <DatasetOverviewAndIntegrityView onOpenSubModule={onSelectSubModule} />
            )}
            {activeSubModuleId === 'benchmark-laboratory' && (
              <BenchmarkLaboratoryView />
            )}
          </div>
        </div>
      )}

      {/* Global Dataset Atelier Creation Modals & Garment Dossier Drawer */}
      <CreateGarmentModal />
      <CreateCollectionModal />
      <GarmentDossierDrawer onOpenSubModule={onSelectSubModule} />
    </div>
  );
};
