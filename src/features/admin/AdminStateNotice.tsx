/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertCircle, Clock, Inbox, Lock, RefreshCw } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

export type AdminNoticeVariant = 'loading' | 'empty' | 'error' | 'unavailable';

export interface AdminStateNoticeProps {
  readonly variant: AdminNoticeVariant;
  readonly title: string;
  readonly description: string;
  readonly statusTag?: string;
  readonly details?: readonly string[];
  readonly secondaryNote?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly compact?: boolean;
  readonly testId?: string;
}

/**
 * Consistent administrative state surface handling loading, empty, error,
 * and explicit unavailable / not-yet-implemented module states.
 * Reuses Patroner's Badge and Button primitives with theme-token contrast.
 */
export const AdminStateNotice: React.FC<AdminStateNoticeProps> = ({
  variant,
  title,
  description,
  statusTag,
  details,
  secondaryNote,
  actionLabel,
  onAction,
  compact = false,
  testId
}) => {
  const icon =
    variant === 'loading' ? (
      <Clock className="w-4 h-4 shrink-0 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
    ) : variant === 'error' ? (
      <AlertCircle
        className="w-4 h-4 shrink-0 text-[var(--patroner-status-err-ink)]"
        aria-hidden="true"
      />
    ) : variant === 'unavailable' ? (
      <Lock className="w-4 h-4 shrink-0 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
    ) : (
      <Inbox className="w-4 h-4 shrink-0 text-[var(--patroner-ink-muted)]" aria-hidden="true" />
    );

  const badgeToneClass =
    variant === 'error'
      ? '!bg-[var(--patroner-status-err-bg)] !text-[var(--patroner-status-err-ink)] !border-[var(--patroner-status-err-border)]'
      : variant === 'unavailable'
        ? '!bg-[var(--patroner-status-warn-bg)] !text-[var(--patroner-status-warn-ink)] !border-[var(--patroner-status-warn-border)]'
        : '!bg-[var(--patroner-status-muted-bg)] !text-[var(--patroner-status-muted-ink)] !border-[var(--patroner-status-muted-border)]';

  const defaultTag =
    variant === 'loading'
      ? 'Loading'
      : variant === 'error'
        ? 'Unavailable'
        : variant === 'unavailable'
          ? 'Not Implemented'
          : 'No Records';

  return (
    <section
      role={variant === 'error' ? 'alert' : variant === 'loading' ? 'status' : undefined}
      aria-live={variant === 'loading' ? 'polite' : undefined}
      data-testid={testId}
      className={`border border-[var(--patroner-border)] bg-[var(--patroner-surface)] rounded-sm text-start ${
        compact ? 'p-4' : 'p-6'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="mt-0.5">{icon}</span>
          <div className="space-y-1 min-w-0">
            <h3 className="font-serif text-lg font-semibold leading-snug text-[var(--patroner-ink)]">
              {title}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--patroner-ink-muted)] max-w-2xl">
              {description}
            </p>
          </div>
        </div>
        <Badge size="sm" variant="neutral" className={`shrink-0 ${badgeToneClass}`}>
          {statusTag ?? defaultTag}
        </Badge>
      </div>

      {variant === 'loading' && (
        <div className="mt-4 space-y-2" aria-hidden="true">
          <div className="h-3 w-2/3 rounded-xs bg-[var(--patroner-status-muted-bg)]" />
          <div className="h-3 w-1/2 rounded-xs bg-[var(--patroner-status-muted-bg)]" />
        </div>
      )}

      {details && details.length > 0 && (
        <div className="mt-4 pt-4 border-t border-[var(--patroner-border)]">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--patroner-ink-muted)] mb-2">
            Planned Scope Boundaries
          </p>
          <ul className="space-y-1.5 text-xs text-[var(--patroner-ink)]">
            {details.map(item => (
              <li key={item} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1.5 w-1 h-1 rounded-full bg-[var(--patroner-ink-muted)] shrink-0"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {secondaryNote && (
        <p className="mt-3 text-[11px] font-mono text-[var(--patroner-ink-muted)] leading-relaxed">
          {secondaryNote}
        </p>
      )}

      {actionLabel && onAction && (
        <div className="mt-4 pt-3 border-t border-[var(--patroner-border)] flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAction}
            icon={variant === 'error' ? <RefreshCw className="w-3.5 h-3.5" /> : undefined}
            className="!bg-[var(--patroner-surface-muted)] !text-[var(--patroner-ink)] !border-[var(--patroner-border)] hover:!bg-[var(--patroner-canvas)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]"
          >
            {actionLabel}
          </Button>
        </div>
      )}
    </section>
  );
};
