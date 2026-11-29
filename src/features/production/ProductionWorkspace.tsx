/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useRef, useState } from 'react';
import {
  ProductionNavigatorDrawer,
  ProductionSectionId
} from './ProductionNavigatorDrawer';

export interface ProductionWorkspaceProps {
  /**
   * Composes the accepted, untouched `ProductionOverview` component so
   * `ProductionPackagePanel` retains its single authoritative mount.
   */
  readonly renderProductionOverview: () => React.ReactNode;
}

export const ProductionWorkspace: React.FC<ProductionWorkspaceProps> = React.memo(
  ({ renderProductionOverview }) => {
    const [activeSection, setActiveSection] = useState<ProductionSectionId>('overview-gates');
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);

    const handleSelectSection = useCallback((section: ProductionSectionId) => {
      setActiveSection(section);
      const container = scrollContainerRef.current;
      if (!container) return;

      // Scroll cleanly to corresponding landmark within ProductionOverview without mutating it
      const selectorMap: Record<ProductionSectionId, string> = {
        'overview-gates': '[data-testid="m05-export-gate-banner"]',
        'preflight-advisory': '[data-testid="wpb3-production-preflight-panel"], [data-testid="wpc4-manufacturing-advisory-panel"]',
        'pieces-bom': 'h4',
        'export-package': '[data-testid="m05-production-package-panel"]',
        'assembly-trace': 'h3'
      };

      if (section === 'overview-gates') {
        container.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const target = container.querySelector<HTMLElement>(selectorMap[section]);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, []);

    return (
      <div
        data-testid="production-workbench"
        className="flex-1 min-w-0 min-h-0 flex relative overflow-hidden bg-[#F5F4F0]"
      >
        <ProductionNavigatorDrawer
          activeSection={activeSection}
          onSelectSection={handleSelectSection}
        />

        <div
          ref={scrollContainerRef}
          data-testid="production-workbench-scroll"
          className="flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden"
        >
          {renderProductionOverview()}
        </div>
      </div>
    );
  }
);

ProductionWorkspace.displayName = 'ProductionWorkspace';
