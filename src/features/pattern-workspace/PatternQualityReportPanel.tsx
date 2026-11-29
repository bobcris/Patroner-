/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C1 — Unified Pattern Quality Intelligence Panel.
 *
 * Displays all 8 engineering quality domains, separates baseline blocking findings
 * from proposal conflicts without ever suppressing baseline blocks, preserves M04.3
 * ± uncertainty intervals verbatim, discloses unassessed industrial conditions,
 * and provides direct cross-environment deep-link navigation.
 *
 * Strictly advisory: zero composite percentage scores, literal
 * `isCertified: false`, `isProductionReady: false`, `cutOffsetSynthesizedInTs: false`.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Info,
  ShieldAlert
} from 'lucide-react';
import type {
  PatternQualityFinding,
  QualityDomainId,
  QualitySeverity,
  UnifiedPatternQualityReport,
  WorkflowNavigationTarget
} from './contracts/wp-c-shared-contracts';

export interface PatternQualityReportPanelProps {
  readonly report: UnifiedPatternQualityReport;
  readonly onNavigateTarget?: (target: WorkflowNavigationTarget) => void;
}

type SeverityFilter = 'ALL' | QualitySeverity;

const SEVERITY_META: Readonly<
  Record<
    QualitySeverity,
    {
      readonly label: string;
      readonly shortLabel: string;
      readonly badgeClass: string;
      readonly borderClass: string;
    }
  >
> = {
  BLOCKING_BASELINE: {
    label: 'Blocking Baseline',
    shortLabel: 'Blocking',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    borderClass: 'border-rose-200 bg-rose-50/40'
  },
  PROPOSAL_CONFLICT: {
    label: 'Proposal Conflict',
    shortLabel: 'Conflict',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    borderClass: 'border-orange-200 bg-orange-50/40'
  },
  ADVISORY_WARNING: {
    label: 'Advisory Warning',
    shortLabel: 'Warning',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    borderClass: 'border-amber-200 bg-amber-50/35'
  },
  INFO: {
    label: 'Informational',
    shortLabel: 'Info',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    borderClass: 'border-sky-200 bg-sky-50/35'
  },
  UNASSESSED: {
    label: 'Unassessed',
    shortLabel: 'Unassessed',
    badgeClass: 'bg-neutral-200 text-neutral-800 border-neutral-300',
    borderClass: 'border-neutral-200 bg-neutral-50/70'
  }
};

function SeverityIcon({ severity }: { readonly severity: QualitySeverity }) {
  switch (severity) {
    case 'BLOCKING_BASELINE':
      return <AlertOctagon className="w-3.5 h-3.5 text-rose-700 shrink-0" />;
    case 'PROPOSAL_CONFLICT':
      return <ShieldAlert className="w-3.5 h-3.5 text-orange-700 shrink-0" />;
    case 'ADVISORY_WARNING':
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />;
    case 'INFO':
      return <Info className="w-3.5 h-3.5 text-sky-700 shrink-0" />;
    case 'UNASSESSED':
      return <HelpCircle className="w-3.5 h-3.5 text-neutral-600 shrink-0" />;
  }
}

export const PatternQualityReportPanel: React.FC<PatternQualityReportPanelProps> = ({
  report,
  onNavigateTarget
}) => {
  const [selectedDomainId, setSelectedDomainId] = useState<QualityDomainId | 'ALL'>('ALL');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');

  const severityCounts = useMemo(() => {
    const counts: Record<QualitySeverity, number> = {
      BLOCKING_BASELINE: 0,
      PROPOSAL_CONFLICT: 0,
      ADVISORY_WARNING: 0,
      INFO: 0,
      UNASSESSED: 0
    };
    for (const f of report.findings) {
      counts[f.severity] += 1;
    }
    return counts;
  }, [report.findings]);

  const filteredFindings = useMemo<readonly PatternQualityFinding[]>(() => {
    return report.findings.filter(f => {
      if (selectedDomainId !== 'ALL' && f.domainId !== selectedDomainId) return false;
      if (severityFilter !== 'ALL' && f.severity !== severityFilter) return false;
      return true;
    });
  }, [report.findings, selectedDomainId, severityFilter]);

  const hasM043Intervals = Boolean(
    report.preservedM043Intervals.front ||
      report.preservedM043Intervals.back ||
      report.preservedM043Intervals.total
  );

  return (
    <div
      data-testid="pattern-quality-report-panel"
      className="space-y-3 text-xs text-neutral-800"
    >
      {/* Mandatory Non-Certification & No-Composite-Score Governance Header */}
      <div
        data-testid="quality-governance-banner"
        className="p-2.5 rounded-xs border border-amber-300 bg-amber-50/80 space-y-1.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-950">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>Unified Pattern Quality Report · Advisory Only (No Composite Score)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
            <span className="px-1.5 py-0.5 rounded-xs bg-white border border-amber-300 text-amber-950">
              isCertified: false
            </span>
            <span className="px-1.5 py-0.5 rounded-xs bg-white border border-amber-300 text-amber-950">
              isProductionReady: false
            </span>
            <span className="px-1.5 py-0.5 rounded-xs bg-white border border-amber-300 text-amber-950">
              cutOffsetSynthesizedInTs: false
            </span>
          </div>
        </div>
        <p className="text-[10.5px] text-amber-900 leading-snug">{report.disclosureText}</p>
      </div>

      {/* Baseline vs Proposal Comparison Track Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <div
          data-testid="quality-track-baseline"
          className="p-2.5 rounded-xs border border-neutral-200 bg-white space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-neutral-600">
              Baseline Track (C0-Legacy)
            </span>
            <span className="font-mono text-[9.5px] text-neutral-500">
              {report.garmentCategory.toUpperCase()}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
            <span className="text-rose-800 font-semibold">
              {report.baselineSummary.blockingBaselineCount} Blocking
            </span>
            <span className="text-neutral-300">·</span>
            <span className="text-amber-800">
              {report.baselineSummary.advisoryWarningCount} Warning
            </span>
            <span className="text-neutral-300">·</span>
            <span className="text-neutral-600">{report.baselineSummary.infoCount} Info</span>
          </div>
          <div className="text-[10px] text-neutral-500">
            Baseline blocking findings remain visible regardless of active proposal edits.
          </div>
        </div>

        <div
          data-testid="quality-track-proposal"
          className="p-2.5 rounded-xs border border-neutral-200 bg-white space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-neutral-600">
              Proposal Track (WP-A / Sew Only)
            </span>
            <span
              className={`font-mono text-[9.5px] px-1.5 py-0.25 rounded-xs border ${
                report.hasActiveProposal
                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  : 'bg-neutral-100 text-neutral-600 border-neutral-200'
              }`}
            >
              {report.hasActiveProposal ? 'ACTIVE PROPOSAL' : 'NO ACTIVE EDITS'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
            <span className="text-orange-800 font-semibold">
              {report.proposalSummary.proposalConflictCount} Conflict
            </span>
            <span className="text-neutral-300">·</span>
            <span className="text-amber-800">
              {report.proposalSummary.advisoryWarningCount} Warning
            </span>
            <span className="text-neutral-300">·</span>
            <span className="text-neutral-600">{report.proposalSummary.infoCount} Info</span>
          </div>
          <div className="text-[10px] text-neutral-500">
            Local sew-contour proposals are unverified until Python M01–M03 submission.
          </div>
        </div>

        {/* Preserved M04.3 ± Uncertainty Interval Card */}
        <div
          data-testid="quality-m043-intervals"
          className="p-2.5 rounded-xs border border-neutral-200 bg-white space-y-1 sm:col-span-2 lg:col-span-1"
        >
          <div className="font-mono text-[10px] uppercase tracking-wider font-semibold text-neutral-600">
            Preserved M04.3 ± Intervals
          </div>
          {hasM043Intervals ? (
            <div className="space-y-0.5 font-mono text-[10px] text-neutral-800">
              {report.preservedM043Intervals.total && (
                <div>
                  Total Cap Ease:{' '}
                  <strong>
                    {report.preservedM043Intervals.total.easeCm.toFixed(2)} ±{' '}
                    {report.preservedM043Intervals.total.easeUncertaintyCm.toFixed(3)} cm
                  </strong>
                </div>
              )}
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[9.5px] text-neutral-600">
                {report.preservedM043Intervals.front && (
                  <span>
                    Front: {report.preservedM043Intervals.front.easeCm.toFixed(2)} ±{' '}
                    {report.preservedM043Intervals.front.easeUncertaintyCm.toFixed(3)} cm
                  </span>
                )}
                {report.preservedM043Intervals.back && (
                  <span>
                    Back: {report.preservedM043Intervals.back.easeCm.toFixed(2)} ±{' '}
                    {report.preservedM043Intervals.back.easeUncertaintyCm.toFixed(3)} cm
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="text-[10px] text-neutral-500 leading-snug">
              Not applicable to active {report.garmentCategory} block (M04.3 bodice-sleeve interval
              applies to bodice+sleeve assemblies).
            </div>
          )}
        </div>
      </div>

      {!report.supported && report.unsupportedReason && (
        <div
          data-testid="quality-unsupported-notice"
          className="p-2.5 rounded-xs border border-rose-200 bg-rose-50 text-[11px] text-rose-900"
        >
          <strong>Category Boundary:</strong> {report.unsupportedReason}
        </div>
      )}

      {/* 8-Domain Summary Grid */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
            8 Engineering Quality Domains (Click to Filter)
          </span>
          {selectedDomainId !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedDomainId('ALL')}
              className="text-[10px] font-mono text-indigo-700 hover:underline cursor-pointer"
            >
              Show All Domains
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {report.domains.map(domain => {
            const isActive = selectedDomainId === domain.domainId;
            const hasBlocking = domain.blockingBaselineCount > 0;
            const hasConflict = domain.proposalConflictCount > 0;
            const hasWarning = domain.advisoryWarningCount > 0;

            return (
              <button
                key={domain.domainId}
                type="button"
                data-testid={`quality-domain-card-${domain.domainId}`}
                aria-pressed={isActive}
                onClick={() =>
                  setSelectedDomainId(prev => (prev === domain.domainId ? 'ALL' : domain.domainId))
                }
                className={`text-left p-2 rounded-xs border transition-colors cursor-pointer space-y-1 ${
                  isActive
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : hasBlocking
                      ? 'bg-rose-50/60 border-rose-200 hover:border-rose-400'
                      : hasConflict
                        ? 'bg-orange-50/60 border-orange-200 hover:border-orange-400'
                        : hasWarning
                          ? 'bg-amber-50/50 border-amber-200 hover:border-amber-400'
                          : 'bg-white border-neutral-200 hover:border-neutral-400'
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="text-[10.5px] font-semibold leading-tight">{domain.label}</span>
                  <span
                    className={`font-mono text-[9.5px] px-1 rounded-xs shrink-0 ${
                      isActive
                        ? 'bg-white/15 text-white'
                        : 'bg-neutral-100 text-neutral-700 border border-neutral-200'
                    }`}
                  >
                    {domain.totalFindings}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 font-mono text-[9px]">
                  {domain.blockingBaselineCount > 0 && (
                    <span
                      className={
                        isActive ? 'text-rose-200 font-semibold' : 'text-rose-800 font-semibold'
                      }
                    >
                      {domain.blockingBaselineCount} BLK
                    </span>
                  )}
                  {domain.proposalConflictCount > 0 && (
                    <span
                      className={
                        isActive ? 'text-orange-200 font-semibold' : 'text-orange-800 font-semibold'
                      }
                    >
                      {domain.proposalConflictCount} CNF
                    </span>
                  )}
                  {domain.advisoryWarningCount > 0 && (
                    <span className={isActive ? 'text-amber-200' : 'text-amber-800'}>
                      {domain.advisoryWarningCount} WRN
                    </span>
                  )}
                  {domain.unassessedCount > 0 && (
                    <span className={isActive ? 'text-neutral-300' : 'text-neutral-600'}>
                      {domain.unassessedCount} UNA
                    </span>
                  )}
                  {domain.totalFindings === 0 && (
                    <span
                      className={`inline-flex items-center gap-0.5 ${
                        isActive ? 'text-emerald-200' : 'text-emerald-700'
                      }`}
                    >
                      <CheckCircle2 className="w-2.5 h-2.5" /> Clean
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Severity Filter Controls */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Quality finding severity filters"
      >
        {(
          [
            { key: 'ALL', label: `All (${report.findings.length})` },
            {
              key: 'BLOCKING_BASELINE',
              label: `Blocking (${severityCounts.BLOCKING_BASELINE})`
            },
            {
              key: 'PROPOSAL_CONFLICT',
              label: `Proposal Conflict (${severityCounts.PROPOSAL_CONFLICT})`
            },
            {
              key: 'ADVISORY_WARNING',
              label: `Warning (${severityCounts.ADVISORY_WARNING})`
            },
            { key: 'INFO', label: `Info (${severityCounts.INFO})` },
            { key: 'UNASSESSED', label: `Unassessed (${severityCounts.UNASSESSED})` }
          ] as const
        ).map(btn => {
          const active = severityFilter === btn.key;
          return (
            <button
              key={btn.key}
              type="button"
              data-testid={`quality-severity-filter-${btn.key}`}
              aria-pressed={active}
              onClick={() => setSeverityFilter(btn.key)}
              className={`px-2 py-1 rounded-xs border font-mono text-[10px] cursor-pointer transition-colors ${
                active
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
              }`}
            >
              {btn.label}
            </button>
          );
        })}
      </div>

      {/* Findings List */}
      <div className="space-y-1.5" data-testid="quality-findings-list">
        {filteredFindings.length === 0 ? (
          <div className="p-3 rounded-xs border border-neutral-200 bg-neutral-50 text-[11px] text-neutral-600">
            No findings match the current domain and severity filter.
          </div>
        ) : (
          filteredFindings.map(finding => {
            const meta = SEVERITY_META[finding.severity];
            return (
              <div
                key={finding.findingId}
                data-testid={`quality-finding-${finding.findingId}`}
                className={`p-2.5 rounded-xs border space-y-1.5 ${meta.borderClass}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0 flex-1">
                    <SeverityIcon severity={finding.severity} />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`px-1.5 py-0.25 rounded-xs border font-mono text-[9px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.shortLabel.toUpperCase()}
                        </span>
                        <span className="px-1.5 py-0.25 rounded-xs bg-white/80 border border-neutral-200 font-mono text-[9px] text-neutral-700">
                          {finding.track}
                        </span>
                        {finding.pieceCode && (
                          <span className="px-1.5 py-0.25 rounded-xs bg-neutral-900 text-white font-mono text-[9px]">
                            {finding.pieceCode}
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-[11.5px] text-neutral-900 leading-snug">
                        {finding.title}
                      </div>
                    </div>
                  </div>

                  {finding.navigationTarget && onNavigateTarget && (
                    <button
                      type="button"
                      data-testid={`quality-finding-nav-${finding.findingId}`}
                      onClick={() => onNavigateTarget(finding.navigationTarget!)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xs border border-neutral-300 bg-white hover:bg-neutral-100 font-mono text-[9.5px] font-semibold text-neutral-800 shrink-0 cursor-pointer transition-colors"
                    >
                      <span>{finding.navigationTarget.label}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <p className="text-[10.5px] text-neutral-700 leading-snug">{finding.explanation}</p>

                {(finding.measuredValue ||
                  finding.expectedValue ||
                  finding.preservedInterval) && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-neutral-700 bg-white/75 border border-neutral-200/80 rounded-xs px-2 py-1">
                    {finding.measuredValue && (
                      <span>
                        Measured: <strong className="text-neutral-900">{finding.measuredValue}</strong>
                      </span>
                    )}
                    {finding.expectedValue && (
                      <span>
                        Expected: <strong className="text-neutral-900">{finding.expectedValue}</strong>
                      </span>
                    )}
                    {finding.preservedInterval && (
                      <span>
                        M04.3 Interval:{' '}
                        <strong className="text-neutral-900">
                          {finding.preservedInterval.easeCm.toFixed(2)} ±{' '}
                          {finding.preservedInterval.easeUncertaintyCm.toFixed(3)} cm
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[9.5px] font-mono text-neutral-500">
                  <span>
                    Source: {finding.sourceEngine} · Check: {finding.sourceCheckId}
                  </span>
                  <span>{finding.authorityTier}</span>
                </div>

                {finding.suggestedAction && (
                  <div className="text-[10px] text-neutral-700 border-t border-neutral-200/70 pt-1">
                    <strong className="text-neutral-900">Next step:</strong> {finding.suggestedAction}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Explicit Unassessed Industrial Conditions Disclosure */}
      <div
        data-testid="quality-unassessed-section"
        className="p-2.5 rounded-xs border border-neutral-200 bg-neutral-50 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-700">
            Unassessed Industrial Conditions ({report.unassessedConditions.length})
          </span>
          <span className="font-mono text-[9.5px] text-neutral-500">
            Explicitly Disclosed · Never Assumed Passing
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {report.unassessedConditions.map(cond => (
            <div
              key={cond.id}
              className="p-2 rounded-xs border border-neutral-200 bg-white space-y-0.5"
            >
              <div className="flex items-center justify-between gap-1 font-mono text-[9.5px] font-semibold text-neutral-800">
                <span>{cond.name}</span>
                <span className="text-[8.5px] text-neutral-500">{cond.milestonePrerequisite}</span>
              </div>
              <p className="text-[10px] text-neutral-600 leading-snug">{cond.reason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
