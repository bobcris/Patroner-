/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ArrowUpRight, Layers, Lock, ShieldCheck } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import {
  DATASET_ATELIER_ENTRY_POINTS,
  EVIDENCE_INTEGRITY_PRINCIPLES,
  EVIDENCE_LEVEL_DEFINITIONS,
  PGQ_001_DATASET_IDENTITY
} from './admin-registry';
import type { AdminRouteTarget } from './types';

export interface DatasetAtelierDashboardProps {
  readonly onNavigateAdmin: (target: AdminRouteTarget) => void;
}

/**
 * Dataset Atelier initial landing/dashboard view (AD-01).
 * Presents authoritative PGQ-001 metadata, truthful evidence readiness state,
 * E1/E2/E3 separation principles, and all 8 required entry-point sections.
 */
export const DatasetAtelierDashboard: React.FC<DatasetAtelierDashboardProps> = ({
  onNavigateAdmin
}) => {
  return (
    <div data-testid="dataset-atelier-dashboard" className="space-y-6 text-start">
      {/* Header & PGQ-001 Authoritative Identity */}
      <header className="pb-4 border-b border-[var(--patroner-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-[var(--patroner-ink)]">
              {PGQ_001_DATASET_IDENTITY.datasetId}
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
              Version {PGQ_001_DATASET_IDENTITY.version}
            </span>
            <span className="text-[var(--patroner-ink-muted)]" aria-hidden="true">
              ·
            </span>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
              First Active Administrative Module
            </span>
          </div>
          <Badge
            size="sm"
            variant="neutral"
            className="!bg-[var(--patroner-status-warn-bg)] !text-[var(--patroner-status-warn-ink)] !border-[var(--patroner-status-warn-border)]"
          >
            Qualification Not Established
          </Badge>
        </div>

        <div className="space-y-1 max-w-3xl">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--patroner-ink)]">
            {PGQ_001_DATASET_IDENTITY.datasetName}
          </h1>
          <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">
            {PGQ_001_DATASET_IDENTITY.purpose}
          </p>
        </div>
      </header>

      {/* Truthful Record Counters (Explicit Zeros — Zero Fabrication) */}
      <section aria-labelledby="pgq-record-counts-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="pgq-record-counts-heading"
            className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]"
          >
            PGQ-001 Current Verified Inventory
          </h2>
          <span className="text-[11px] text-[var(--patroner-ink-muted)]">
            Ownership basis: {PGQ_001_DATASET_IDENTITY.ownershipBasis}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[var(--patroner-border)] border border-[var(--patroner-border)] rounded-sm overflow-hidden">
          {[
            { label: 'Garments', value: PGQ_001_DATASET_IDENTITY.recordCounts.registeredGarments },
            { label: 'E1 Photos', value: PGQ_001_DATASET_IDENTITY.recordCounts.authorizedPhotographs },
            { label: 'E3 Patterns', value: PGQ_001_DATASET_IDENTITY.recordCounts.technicalPatternFiles },
            { label: 'E2 Reviews', value: PGQ_001_DATASET_IDENTITY.recordCounts.humanAnnotations },
            { label: 'Adjudicated', value: PGQ_001_DATASET_IDENTITY.recordCounts.adjudicatedCases },
            { label: 'Live Runs', value: PGQ_001_DATASET_IDENTITY.recordCounts.completedEvaluations }
          ].map(stat => (
            <div key={stat.label} className="p-3.5 space-y-0.5 bg-[var(--patroner-surface)]">
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">{stat.label}</p>
              <p className="font-mono tabular-nums text-lg font-semibold text-[var(--patroner-ink)]">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 1: Truthful Readiness Status + Evidence Separation (E1/E2/E3) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Readiness Checklist Table */}
        <section
          aria-labelledby="pgq-readiness-heading"
          data-testid="pgq-readiness-table"
          className="xl:col-span-7 border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center justify-between gap-2">
            <div>
              <h2
                id="pgq-readiness-heading"
                className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
              >
                PGQ-001 Qualification Readiness Status
              </h2>
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                Current factual state across all five benchmark qualification prerequisites
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse text-start">
              <thead>
                <tr className="border-b border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
                  <th scope="col" className="py-2.5 px-5 font-medium text-start">
                    Prerequisite
                  </th>
                  <th scope="col" className="py-2.5 px-4 font-medium text-start">
                    Status
                  </th>
                  <th scope="col" className="py-2.5 px-5 font-medium text-start">
                    Factual Basis
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--patroner-border)]">
                {PGQ_001_DATASET_IDENTITY.readinessChecklist.map(row => (
                  <tr key={row.id}>
                    <td className="py-3 px-5 font-medium text-[var(--patroner-ink)] whitespace-nowrap">
                      {row.criterion}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-xs border border-[var(--patroner-status-warn-border)] bg-[var(--patroner-status-warn-bg)] text-[var(--patroner-status-warn-ink)]">
                        {row.stateLabel}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-[var(--patroner-ink-muted)] leading-relaxed">
                      {row.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Evidence Levels E1 / E2 / E3 */}
        <section
          aria-labelledby="evidence-levels-heading"
          className="xl:col-span-5 border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--patroner-ink-muted)] shrink-0" aria-hidden="true" />
            <div>
              <h2
                id="evidence-levels-heading"
                className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
              >
                Evidence Separation Model (E1 / E2 / E3)
              </h2>
              <p className="text-[11px] text-[var(--patroner-ink-muted)]">
                Strict authority isolation between source evidence and AI outputs
              </p>
            </div>
          </div>

          <div className="divide-y divide-[var(--patroner-border)]">
            {EVIDENCE_LEVEL_DEFINITIONS.map(level => (
              <div key={level.code} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] text-[var(--patroner-ink)] shrink-0">
                      {level.code}
                    </span>
                    <h3 className="text-xs font-semibold text-[var(--patroner-ink)] truncate">
                      {level.title}
                    </h3>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)] shrink-0">
                    {level.currentItemCount} stored
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[var(--patroner-ink-muted)]">
                  {level.authorityBoundary}
                </p>
                <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">
                  {level.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Section 2: Evidence Integrity & Traceability Principles */}
      <section
        aria-labelledby="evidence-principles-heading"
        className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex items-center gap-2">
          <ShieldCheck
            className="w-4 h-4 text-[var(--patroner-ink-muted)] shrink-0"
            aria-hidden="true"
          />
          <div>
            <h2
              id="evidence-principles-heading"
              className="font-serif text-lg font-semibold text-[var(--patroner-ink)]"
            >
              Evidence Integrity &amp; Traceability Principles
            </h2>
            <p className="text-[11px] text-[var(--patroner-ink-muted)]">
              Mandatory architectural boundaries governing all future Dataset Atelier workflows
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 divide-[var(--patroner-border)]">
          {EVIDENCE_INTEGRITY_PRINCIPLES.map((principle, idx) => (
            <div
              key={principle.id}
              className={`p-4 space-y-1 border-b border-[var(--patroner-border)] ${
                idx % 2 === 0 ? 'md:border-e' : ''
              }`}
            >
              <h3 className="text-xs font-semibold text-[var(--patroner-ink)]">
                {principle.contrastPair}
              </h3>
              <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">
                {principle.rule}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: All 8 Required Dataset Atelier Entry-Point Sections */}
      <section aria-labelledby="dataset-entry-points-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="dataset-entry-points-heading"
              className="font-serif text-xl font-semibold text-[var(--patroner-ink)]"
            >
              Dataset Atelier Workspace Sections
            </h2>
            <p className="text-xs text-[var(--patroner-ink-muted)]">
              Eight canonical operational entry points. Sections 2–8 are registered architectural
              placeholders and remain unavailable until separately authorized.
            </p>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
            1 active · 7 not yet implemented
          </span>
        </div>

        <div
          data-testid="dataset-atelier-entry-points"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {DATASET_ATELIER_ENTRY_POINTS.map(entry => {
            const isActive = entry.status === 'active';
            return (
              <article
                key={entry.id}
                data-testid={`dataset-entry-${entry.id}`}
                className="border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
                      {String(entry.order).padStart(2, '0')}
                    </span>
                    <Badge
                      size="sm"
                      variant="neutral"
                      className={
                        isActive
                          ? '!bg-[var(--patroner-status-ok-bg)] !text-[var(--patroner-status-ok-ink)] !border-[var(--patroner-status-ok-border)]'
                          : '!bg-[var(--patroner-status-muted-bg)] !text-[var(--patroner-status-muted-ink)] !border-[var(--patroner-status-muted-border)]'
                      }
                    >
                      {isActive ? 'Active' : 'Not Implemented'}
                    </Badge>
                  </div>

                  <h3 className="font-serif text-base font-semibold text-[var(--patroner-ink)]">
                    {entry.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">
                    {entry.summary}
                  </p>
                  {entry.unavailableDetail && (
                    <p className="text-[11px] text-[var(--patroner-ink-muted)] pt-1 border-t border-[var(--patroner-border)]">
                      {entry.unavailableDetail}
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--patroner-border)] flex items-center justify-between">
                  {isActive ? (
                    <span className="text-[11px] font-mono text-[var(--patroner-status-ok-ink)]">
                      Viewing current section
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigateAdmin({
                          moduleId: 'dataset-atelier',
                          subModuleId: entry.targetSubModuleId
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--patroner-ink)] hover:opacity-75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)] rounded-xs"
                    >
                      <Lock className="w-3 h-3 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
                      <span>Inspect Unavailable Scope</span>
                      <ArrowUpRight className="w-3 h-3 rtl:-scale-x-100" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
