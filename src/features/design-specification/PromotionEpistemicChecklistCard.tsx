/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WP-C2 — Pre-Promotion Epistemic Checklist Card & Specification Provenance Strip.
 *
 * Clearly separates user-authored decisions from AI-proposed / demonstration-synthesis
 * claims and baseline defaults during Creative Studio → Pattern Atelier promotion,
 * enforcing the mandatory unapproved draft guarantee (`isApproved: false`,
 * `approvalState: 'draft'`).
 */

import React from 'react';
import { AlertCircle, CheckSquare, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import type {
  DesignFieldOriginCategory,
  PromotionEpistemicChecklist
} from '../pattern-workspace/contracts/wp-c-shared-contracts';

export interface PromotionEpistemicChecklistCardProps {
  readonly checklist: PromotionEpistemicChecklist;
}

const ORIGIN_STYLE: Readonly<
  Record<DesignFieldOriginCategory, { readonly label: string; readonly badgeClass: string }>
> = {
  'user-authored': {
    label: 'User-Authored',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-300'
  },
  'user-approved': {
    label: 'User-Approved',
    badgeClass: 'bg-emerald-100 text-emerald-950 border-emerald-400'
  },
  'ai-proposed': {
    label: 'AI-Proposed (Review)',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-300'
  },
  'demonstration-synthesis': {
    label: 'Demo Synthesis (Review)',
    badgeClass: 'bg-orange-100 text-orange-950 border-orange-300'
  },
  'baseline-derived': {
    label: 'Baseline Retained',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-300'
  },
  'system-derived': {
    label: 'System-Derived',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-200'
  }
};

export const PromotionEpistemicChecklistCard: React.FC<PromotionEpistemicChecklistCardProps> = ({
  checklist
}) => {
  return (
    <div
      data-testid="promotion-epistemic-checklist"
      className="rounded-xs border border-neutral-300 bg-neutral-50/80 p-3 space-y-2.5 text-xs text-neutral-800"
    >
      {/* Header + Mandatory Unapproved Draft Guarantee */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-800">
          <CheckSquare className="w-3.5 h-3.5 text-neutral-700 shrink-0" />
          <span>Pre-Promotion Epistemic Review Checklist</span>
        </div>
        <span
          data-testid="promotion-draft-guarantee-badge"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-amber-100 border border-amber-300 font-mono text-[9.5px] font-bold text-amber-950"
        >
          <ShieldCheck className="w-3 h-3" />
          <span>UNAPPROVED DRAFT (isApproved: false)</span>
        </span>
      </div>

      {/* Origin Counts Summary */}
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-white border border-emerald-200 text-emerald-900">
          <UserCheck className="w-3 h-3" />
          User-Authored: <strong>{checklist.userAuthoredFieldCount}</strong>
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-white border border-amber-300 text-amber-950">
          <Sparkles className="w-3 h-3" />
          AI / Demo Review Required: <strong>{checklist.aiOrDemoFieldCount}</strong>
        </span>
        <span className="px-1.5 py-0.5 rounded-xs bg-white border border-neutral-200 text-neutral-700">
          Baseline Retained: <strong>{checklist.baselineRetainedFieldCount}</strong>
        </span>
        {checklist.sourceCandidateOutcome && (
          <span className="px-1.5 py-0.5 rounded-xs bg-white border border-neutral-200 text-neutral-600">
            Candidate: {checklist.sourceCandidateOutcome}
          </span>
        )}
      </div>

      {/* Per-Field Epistemic Provenance Table */}
      <div className="space-y-1">
        {checklist.items.map(item => {
          const style = ORIGIN_STYLE[item.originCategory];
          return (
            <div
              key={item.fieldKey}
              data-testid={`promotion-epistemic-item-${item.fieldKey}`}
              className={`p-2 rounded-xs border flex flex-wrap items-start justify-between gap-2 ${
                item.requiresDesignerReview
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-white border-neutral-200'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[11px] text-neutral-900">{item.label}</span>
                  <span className="font-mono text-[10px] text-neutral-700">
                    → {item.valueSummary}
                  </span>
                </div>
                <p className="text-[10px] text-neutral-600 leading-snug">{item.rationale}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1 shrink-0">
                <span
                  className={`px-1.5 py-0.25 rounded-xs border font-mono text-[9px] font-semibold ${style.badgeClass}`}
                >
                  {style.label}
                </span>
                {item.epistemicTag && (
                  <span className="px-1.5 py-0.25 rounded-xs bg-neutral-900 text-white font-mono text-[9px]">
                    {item.epistemicTag}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Explicit Excluded Categories Disclosure */}
      <div className="p-2 rounded-xs border border-neutral-200 bg-white flex items-start gap-1.5 text-[10px] text-neutral-600">
        <AlertCircle className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
        <div>
          <strong className="text-neutral-800">Excluded from direct promotion:</strong>{' '}
          {checklist.excludedCategories.join(' · ')}. Promoted specifications always enter Pattern
          Atelier as unapproved drafts requiring explicit designer review.
        </div>
      </div>
    </div>
  );
};
