/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import atelierOverviewBanner from '../assets/images/atelier_overview_banner_1796817263332.jpg';
import atelierCaptureStudio from '../assets/images/atelier_capture_studio_1796817264258.jpg';
import atelierPatternTable from '../assets/images/atelier_pattern_table_1796817285792.jpg';
import atelierDrapeReview from '../assets/images/atelier_drape_review_1796817267301.jpg';

export const ATELIER_MEDIA = {
  overviewBanner: {
    src: atelierOverviewBanner,
    alt: 'Parisian couture pattern-making table with toile muslin blocks and tailor shears'
  },
  captureStudio: {
    src: atelierCaptureStudio,
    alt: 'Minimalist limestone fashion studio with draped linen tailor dress form'
  },
  patternTable: {
    src: atelierPatternTable,
    alt: 'Technical couture paper pattern blocks arranged with curved ruler and pattern weights'
  },
  drapeReview: {
    src: atelierDrapeReview,
    alt: 'Macro view of bespoke tailored wool lapel with hand-basted silk tacking stitches'
  }
} as const;
