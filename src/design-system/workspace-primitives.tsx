/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';

export type SemanticTone = 'ok' | 'warn' | 'err' | 'muted';

export interface WorkspaceHeaderProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly description?: string;
  readonly actions?: React.ReactNode;
  readonly testId?: string;
}

/**
 * Standardized editorial workspace page header (Atelier Precision).
 */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  eyebrow,
  title,
  description,
  actions,
  testId
}) => (
  <header
    data-testid={testId}
    className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--patroner-border)]"
  >
    <div className="space-y-1 max-w-2xl min-w-0">
      <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)]">
        {eyebrow}
      </p>
      <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--patroner-ink)] leading-tight">
        {title}
      </h1>
      {description && (
        <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)]">{description}</p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </header>
);

export interface MetricStripItem {
  readonly id: string;
  readonly label: string;
  readonly value: string | number;
  readonly detail?: string;
  readonly tone?: SemanticTone;
  readonly testId?: string;
}

/**
 * Single-elevation 1px hairline metric strip with tabular numerals.
 */
export const MetricStrip: React.FC<{
  readonly items: readonly MetricStripItem[];
  readonly columns?: 3 | 4;
  readonly ariaLabel?: string;
}> = ({ items, columns = 4, ariaLabel }) => {
  const gridCols =
    columns === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';
  return (
    <div
      aria-label={ariaLabel}
      className={`grid ${gridCols} gap-px bg-[var(--patroner-border)] border border-[var(--patroner-border)] rounded-sm overflow-hidden`}
    >
      {items.map(item => {
        const valueToneClass =
          item.tone === 'ok'
            ? 'text-[var(--patroner-status-ok-ink)]'
            : item.tone === 'warn'
              ? 'text-[var(--patroner-status-warn-ink)]'
              : item.tone === 'err'
                ? 'text-[var(--patroner-status-err-ink)]'
                : 'text-[var(--patroner-ink)]';
        return (
          <div key={item.id} className="p-4 space-y-1 bg-[var(--patroner-surface)] min-w-0">
            <p className="text-[11px] text-[var(--patroner-ink-muted)] truncate">{item.label}</p>
            <p
              data-testid={item.testId}
              className={`font-mono tabular-nums text-lg font-semibold truncate ${valueToneClass}`}
              title={String(item.value)}
            >
              {item.value}
            </p>
            {item.detail && (
              <p
                className="text-[11px] text-[var(--patroner-ink-muted)] truncate"
                title={item.detail}
              >
                {item.detail}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

export interface SurfacePanelProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly headingId?: string;
  readonly headerRight?: React.ReactNode;
  readonly children: React.ReactNode;
  readonly noPadding?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

/**
 * Flat 1px architectural surface panel with optional right-aligned status or action.
 */
export const SurfacePanel: React.FC<SurfacePanelProps> = ({
  title,
  subtitle,
  headingId,
  headerRight,
  children,
  noPadding = false,
  className = '',
  testId
}) => (
  <section
    aria-labelledby={headingId}
    data-testid={testId}
    className={`border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm overflow-hidden ${className}`}
  >
    <div className="px-5 py-3.5 border-b border-[var(--patroner-border)] flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h2
          id={headingId}
          className="font-serif text-lg font-semibold text-[var(--patroner-ink)] leading-snug"
        >
          {title}
        </h2>
        {subtitle && (
          <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">{subtitle}</p>
        )}
      </div>
      {headerRight && <div className="flex items-center gap-2 shrink-0">{headerRight}</div>}
    </div>
    <div className={noPadding ? '' : 'p-[var(--patroner-panel-p,1.25rem)]'}>{children}</div>
  </section>
);

/**
 * Zero-pill semantic status indicator combining icon + concise monospace label.
 */
export const StatusText: React.FC<{
  readonly tone: SemanticTone;
  readonly label: string;
  readonly testId?: string;
}> = ({ tone, label, testId }) => {
  const toneClass =
    tone === 'ok'
      ? 'text-[var(--patroner-status-ok-ink)]'
      : tone === 'warn'
        ? 'text-[var(--patroner-status-warn-ink)]'
        : tone === 'err'
          ? 'text-[var(--patroner-status-err-ink)]'
          : 'text-[var(--patroner-ink-muted)]';

  const Icon =
    tone === 'ok'
      ? CheckCircle2
      : tone === 'warn'
        ? AlertTriangle
        : tone === 'err'
          ? XCircle
          : Info;

  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium whitespace-nowrap ${toneClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

/**
 * Zero-pill inline metadata separator using `·` delimiters.
 */
export const MetaInline: React.FC<{
  readonly items: readonly (string | null | undefined | false)[];
  readonly className?: string;
}> = ({ items, className = '' }) => {
  const visible = items.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  if (visible.length === 0) return null;
  return (
    <span className={`font-mono text-[11px] text-[var(--patroner-ink-muted)] ${className}`}>
      {visible.join(' · ')}
    </span>
  );
};
