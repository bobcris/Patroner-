/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export interface WorkspaceLoadingFallbackProps {
  readonly label: string;
  readonly detail?: string;
}

/**
 * Accessible, reduced-motion-safe fallback rendered while a lazy workspace chunk loads.
 */
export const WorkspaceLoadingFallback: React.FC<WorkspaceLoadingFallbackProps> = ({
  label,
  detail
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="workspace-loading-fallback"
      className="flex-1 min-w-0 min-h-0 flex items-center justify-center p-6 bg-[var(--patroner-canvas)] text-[var(--patroner-ink)]"
    >
      <div className="max-w-sm w-full rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] px-5 py-4 shadow-xs space-y-2">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-[var(--patroner-accent)] tr01-pulse-subtle shrink-0"
          />
          <span className="text-xs font-medium tracking-wide uppercase">
            Loading {label}
          </span>
        </div>
        {detail && (
          <p className="text-[11px] text-[var(--patroner-ink-muted)] leading-relaxed">
            {detail}
          </p>
        )}
      </div>
    </div>
  );
};
