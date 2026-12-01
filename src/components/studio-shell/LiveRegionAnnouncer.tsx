/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import type { CanonicalEnvironment } from '../../state/interaction-contract';
import { useViewportInteraction } from '../../state/ViewportInteractionContext';

const ENVIRONMENT_LABELS: Readonly<Record<CanonicalEnvironment, string>> = {
  'creative-studio': 'Creative Studio',
  'pattern-atelier': 'Pattern Atelier',
  'simulation-3d': '3D Simulation',
  production: 'Production Workbench'
};

/**
 * Pure announcement formatter for polite screen-reader status notifications.
 */
export function formatWorkspaceAnnouncement(params: {
  readonly canonicalEnvironment: CanonicalEnvironment;
  readonly splitView2d3d: boolean;
  readonly activeTool: string;
  readonly customMessage?: string | null;
}): string {
  if (params.customMessage && params.customMessage.trim().length > 0) {
    return params.customMessage.trim();
  }
  const envLabel = params.splitView2d3d
    ? '2D Pattern Atelier and 3D Simulation Split View'
    : ENVIRONMENT_LABELS[params.canonicalEnvironment] ?? params.canonicalEnvironment;
  return `${envLabel} active. Selected tool: ${params.activeTool}.`;
}

export interface LiveRegionAnnouncerProps {
  readonly externalAnnouncement?: string | null;
}

/**
 * WCAG 2.2 AA polite status announcer for environment transitions, tool changes,
 * and workspace notifications without introducing visible UI chrome.
 */
export const LiveRegionAnnouncer: React.FC<LiveRegionAnnouncerProps> = ({
  externalAnnouncement = null
}) => {
  const { canonicalEnvironment, splitView2d3d, activeTool } = useViewportInteraction();
  const [message, setMessage] = useState('');
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    setMessage(
      formatWorkspaceAnnouncement({
        canonicalEnvironment,
        splitView2d3d,
        activeTool
      })
    );
  }, [canonicalEnvironment, splitView2d3d, activeTool]);

  useEffect(() => {
    if (externalAnnouncement && externalAnnouncement.trim().length > 0) {
      setMessage(externalAnnouncement.trim());
    }
  }, [externalAnnouncement]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="workspace-live-region"
      className="sr-only"
    >
      {message}
    </div>
  );
};
