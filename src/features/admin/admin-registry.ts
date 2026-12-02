/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AdminBreadcrumbItem,
  AdminModuleDefinition,
  AdminModuleId,
  AdminRouteTarget,
  DatasetAtelierEntryPointDefinition,
  DatasetAtelierSubModuleDefinition,
  DatasetAtelierSubModuleId,
  DatasetIdentityRecord,
  DatasetReadinessItem,
  EvidenceIntegrityPrinciple,
  EvidenceLevelDefinition,
  GovernanceInvariantRecord
} from './types';

export const ADMIN_BASE_PATH = '/admin';

export const DEFAULT_ADMIN_ROUTE: AdminRouteTarget = Object.freeze({
  moduleId: 'platform-overview'
});

/**
 * Dataset Atelier sub-module navigation tree.
 * Only `dataset-dashboard` is active in AD-01; all subsequent operational
 * workflows remain explicitly planned and unavailable until separately authorized.
 */
export const DATASET_ATELIER_SUBMODULES: readonly DatasetAtelierSubModuleDefinition[] = Object.freeze([
  {
    id: 'dataset-dashboard',
    label: 'Dataset Dashboard',
    shortLabel: 'Dashboard',
    path: '/admin/dataset-atelier',
    status: 'active',
    summary:
      'Active operational overview of PGQ-001 dataset identity, evidence separation principles, readiness status, and planned module entry points.'
  },
  {
    id: 'garment-registry',
    label: 'Garment Registry',
    shortLabel: 'Garments',
    path: '/admin/dataset-atelier/garment-registry',
    status: 'planned',
    summary:
      'Rights-cleared physical garment catalog, ownership provenance, SKU/garment IDs, and physical inventory metadata.',
    plannedScopeNote:
      'Garment Registry creation, editing, and persistence workflows are not implemented in AD-01. No persistent garment database exists yet.',
    futureIncrementHint: 'Planned for a subsequent authorized Dataset Atelier increment (DA-02+).'
  },
  {
    id: 'visual-capture-studio',
    label: 'Visual Capture Studio',
    shortLabel: 'Visual Capture',
    path: '/admin/dataset-atelier/visual-capture-studio',
    status: 'planned',
    summary:
      'Controlled workshop photograph intake, view-angle verification (front/back/detail), SHA-256 hashing, and EXIF/rights clearance logging.',
    plannedScopeNote:
      'Image upload, ingestion, capture verification, and media storage backends are not implemented in AD-01.',
    futureIncrementHint: 'Requires authorized media storage and evidence-ingestion implementation.'
  },
  {
    id: 'technical-pattern-vault',
    label: 'Technical Pattern Vault',
    shortLabel: 'Pattern Vault',
    path: '/admin/dataset-atelier/technical-pattern-vault',
    status: 'planned',
    summary:
      'Read-protected archive for original workshop production patterns (E3 ground truth), strictly isolated from AI reconstructions.',
    plannedScopeNote:
      'Technical pattern vault storage and DXF, PDF, AI, or SVG file parsing are not implemented in AD-01.',
    futureIncrementHint: 'Requires authorized secure vault storage and ground-truth ingestion contracts.'
  },
  {
    id: 'annotation-workspace',
    label: 'Annotation Workspace',
    shortLabel: 'Annotations',
    path: '/admin/dataset-atelier/annotation-workspace',
    status: 'planned',
    summary:
      'Structured independent human garment labeling for category, silhouette, visible construction details, closures, and visual material cues.',
    plannedScopeNote:
      'Human annotation forms, reviewer assignment, and blind dual-review workflows are not implemented in AD-01.',
    futureIncrementHint: 'Requires authorized annotation schema persistence and reviewer identity controls.'
  },
  {
    id: 'review-adjudication',
    label: 'Review & Adjudication',
    shortLabel: 'Adjudication',
    path: '/admin/dataset-atelier/review-adjudication',
    status: 'planned',
    summary:
      'Disagreement resolution between independent human reviewers and sign-off of gold-standard consensus annotations.',
    plannedScopeNote:
      'Adjudication queues, inter-annotator agreement checks, and consensus lock workflows are not implemented in AD-01.',
    futureIncrementHint: 'Requires authorized dual-review annotation records prior to adjudication.'
  },
  {
    id: 'benchmark-laboratory',
    label: 'Benchmark Laboratory',
    shortLabel: 'Benchmarks',
    path: '/admin/dataset-atelier/benchmark-laboratory',
    status: 'planned',
    summary:
      'Controlled dataset partitioning (development / qualification / holdout) and repeatable multimodal vision model evaluation.',
    plannedScopeNote:
      'Dataset partitioning UI, benchmark execution runners, model switching, and qualification scoring are not implemented in AD-01.',
    futureIncrementHint: 'Blocked until rights-cleared PGQ-001 photographs and human annotations are established.'
  }
]);

/**
 * Central extensible registry of Patroner Administration Dashboard modules.
 * Future administrative modules register here without altering shell layout or navigation plumbing.
 */
export const ADMIN_MODULE_REGISTRY: readonly AdminModuleDefinition[] = Object.freeze([
  {
    id: 'platform-overview',
    label: 'Platform Overview',
    shortLabel: 'Overview',
    path: '/admin',
    status: 'active',
    category: 'core',
    summary:
      'Central operational status of Patroner services, registered administrative modules, Dataset Atelier summary, and immutable governance posture.'
  },
  {
    id: 'dataset-atelier',
    label: 'Dataset Atelier',
    shortLabel: 'Dataset Atelier',
    path: '/admin/dataset-atelier',
    status: 'active',
    category: 'core',
    badgeText: 'Active Module',
    summary:
      'Governance-aligned operational hub for the PGQ-001 owned garment reference dataset and future visual/pattern ground-truth workflows.',
    subModules: DATASET_ATELIER_SUBMODULES
  },
  {
    id: 'user-access',
    label: 'User & Access Management',
    shortLabel: 'Users & Access',
    path: '/admin/user-access',
    status: 'planned',
    category: 'operations',
    summary:
      'Operator accounts, role-based access control (RBAC), workspace memberships, and reviewer permissions.',
    unavailableReason:
      'Authentication and RBAC are not implemented in this application environment (authenticationImplemented: false, tenantIsolationImplemented: false).',
    plannedCapabilities: [
      'Identity provider integration and authenticated operator sessions',
      'Role-based access control separating Designers, Annotators, Adjudicators, and Platform Administrators',
      'Per-tenant workspace and dataset access boundaries'
    ]
  },
  {
    id: 'ai-system-ops',
    label: 'AI & System Operations',
    shortLabel: 'AI & System Ops',
    path: '/admin/ai-system-ops',
    status: 'planned',
    category: 'operations',
    summary:
      'Provider gateway administration, rate-limit inspection, runtime diagnostics, and capability verification controls.',
    unavailableReason:
      'Centralized AI operational controls, model switching, and runtime management consoles are not implemented in AD-01. Live read-only gateway status is visible on Platform Overview.',
    plannedCapabilities: [
      'Authorized server-side model routing and provider quota monitoring',
      'Gateway latency, timeout, and structured-output validation health inspection',
      'Controlled maintenance and circuit-breaker policies'
    ]
  },
  {
    id: 'governance-audit',
    label: 'Governance & Audit',
    shortLabel: 'Governance & Audit',
    path: '/admin/governance-audit',
    status: 'planned',
    category: 'operations',
    summary:
      'Approval gate ledger, immutable audit trail inspection, evidence provenance verification, and release readiness sign-off.',
    unavailableReason:
      'Persistent administrative audit logging and interactive gate-management workflows are not implemented in AD-01.',
    plannedCapabilities: [
      'Append-only administrative event log with operator attribution',
      'Gate Auth-2 / Auth-3 / Auth-4 and AC-09 physical validation evidence ledger',
      'Cryptographic provenance verification for datasets and approved pattern baselines'
    ]
  },
  {
    id: 'platform-config',
    label: 'Platform Configuration',
    shortLabel: 'Configuration',
    path: '/admin/platform-config',
    status: 'planned',
    category: 'operations',
    summary:
      'Environment policies, storage integration settings, security posture headers, and workspace defaults.',
    unavailableReason:
      'Runtime platform configuration editing and persistent environment settings are not implemented in AD-01.',
    plannedCapabilities: [
      'Environment-scoped storage and retention policy management',
      'Security header and upload-limit policy inspection',
      'Default workspace and localization preferences'
    ]
  }
]);

/**
 * All 8 required entry-point sections on the Dataset Atelier landing dashboard (Section 5C).
 */
export const DATASET_ATELIER_ENTRY_POINTS: readonly DatasetAtelierEntryPointDefinition[] =
  Object.freeze([
    {
      id: 'dataset-overview',
      order: 1,
      title: 'Dataset Overview',
      status: 'active',
      summary:
        'Authoritative PGQ-001 dataset identity, scope boundaries, truthful readiness state, and E1/E2/E3 separation.',
      targetSubModuleId: 'dataset-dashboard'
    },
    {
      id: 'dataset-registry',
      order: 2,
      title: 'Dataset Registry',
      status: 'planned',
      summary:
        'Versioned registry of Patroner evaluation datasets, release freezes, and manifest checksums.',
      targetSubModuleId: 'garment-registry',
      unavailableDetail:
        'Not yet implemented in AD-01. Currently tracks only the declared PGQ-001 v1.0 specification.'
    },
    {
      id: 'garment-records',
      order: 3,
      title: 'Garment Records',
      status: 'planned',
      summary:
        'Catalog of physical owned garments with construction metadata, size labels, and ownership clearance.',
      targetSubModuleId: 'garment-registry',
      unavailableDetail:
        'Not yet implemented in AD-01. 0 physical garment records are currently persisted.'
    },
    {
      id: 'visual-evidence',
      order: 4,
      title: 'Visual Evidence',
      status: 'planned',
      summary:
        'Rights-cleared workshop garment photographs (E1) with view labels and cryptographic file digests.',
      targetSubModuleId: 'visual-capture-studio',
      unavailableDetail:
        'Not yet implemented in AD-01. Image capture, upload, and storage workflows are out of scope.'
    },
    {
      id: 'technical-pattern-vault',
      order: 5,
      title: 'Technical Pattern Vault',
      status: 'planned',
      summary:
        'Original production pattern files (E3 ground truth) kept strictly separate from AI-reconstructed proposals.',
      targetSubModuleId: 'technical-pattern-vault',
      unavailableDetail:
        'Not yet implemented in AD-01. Vault storage and CAD/vector file parsing are out of scope.'
    },
    {
      id: 'human-review',
      order: 6,
      title: 'Human Review',
      status: 'planned',
      summary:
        'Independent structured fashion annotations (E2) recorded by domain reviewers without model output leakage.',
      targetSubModuleId: 'annotation-workspace',
      unavailableDetail:
        'Not yet implemented in AD-01. Annotation forms and dual-review assignments are not built.'
    },
    {
      id: 'adjudication',
      order: 7,
      title: 'Adjudication',
      status: 'planned',
      summary:
        'Resolution of reviewer disagreements into locked consensus ground truth with decision rationale.',
      targetSubModuleId: 'review-adjudication',
      unavailableDetail:
        'Not yet implemented in AD-01. Adjudication queues require completed independent reviews first.'
    },
    {
      id: 'benchmark-preparation',
      order: 8,
      title: 'Benchmark Preparation',
      status: 'planned',
      summary:
        'Verified dataset splits (development / qualification / holdout) and reproducible model evaluation runs.',
      targetSubModuleId: 'benchmark-laboratory',
      unavailableDetail:
        'Not yet implemented in AD-01. Partitioning and live benchmark execution remain blocked.'
    }
  ]);

/**
 * Authoritative PGQ-001 dataset identity and truthful zero-fabrication status.
 */
export const PGQ_001_DATASET_IDENTITY: DatasetIdentityRecord = Object.freeze({
  datasetId: 'PGQ-001',
  datasetName: 'PATRONER OWNED GARMENT BENCHMARK',
  version: '1.0',
  purpose:
    "A human-reviewed, rights-cleared reference dataset built from garments owned by the project/workshop for evaluating Patroner's garment vision capabilities.",
  ownershipBasis: 'Project / workshop-owned physical garments (rights-cleared reference program)',
  statusSummary:
    'Specification defined; operational data intake, human annotation, partitioning, and live quality qualification have not been established.',
  recordCounts: Object.freeze({
    registeredGarments: 0,
    authorizedPhotographs: 0,
    technicalPatternFiles: 0,
    humanAnnotations: 0,
    adjudicatedCases: 0,
    completedEvaluations: 0
  }),
  readinessChecklist: Object.freeze<readonly DatasetReadinessItem[]>([
    {
      id: 'authorized-photographs',
      criterion: 'Authorized garment photographs',
      state: 'not-yet-established',
      stateLabel: 'Not yet established',
      detail: '0 rights-cleared garment photographs have been ingested into PGQ-001.'
    },
    {
      id: 'independent-annotations',
      criterion: 'Independent human annotations',
      state: 'not-yet-established',
      stateLabel: 'Not yet established',
      detail: '0 independent human fashion-analysis annotations have been recorded or adjudicated.'
    },
    {
      id: 'dataset-partitioning',
      criterion: 'Dataset partitioning',
      state: 'not-verified',
      stateLabel: 'Not verified',
      detail:
        'Development, qualification, and holdout splits cannot be verified until authorized records exist.'
    },
    {
      id: 'live-model-evaluation',
      criterion: 'Live model quality evaluation',
      state: 'not-completed',
      stateLabel: 'Not completed',
      detail: 'No controlled live vision benchmark evaluation has been executed on PGQ-001.'
    },
    {
      id: 'fashion-quality-qualification',
      criterion: 'Fashion quality qualification',
      state: 'not-yet-established',
      stateLabel: 'Not established',
      detail:
        'No vision model has been qualified for production fashion understanding on this dataset.'
    }
  ])
});

/**
 * E1 / E2 / E3 evidence separation definitions for Dataset Atelier.
 */
export const EVIDENCE_LEVEL_DEFINITIONS: readonly EvidenceLevelDefinition[] = Object.freeze([
  {
    code: 'E1',
    title: 'Visual Evidence',
    authorityBoundary: 'Primary observational source · Read-only once hashed',
    description:
      'Original, rights-cleared photographs of workshop-owned garments captured across controlled views with provenance metadata.',
    currentItemCount: 0,
    storageStatusLabel: 'Intake not implemented'
  },
  {
    code: 'E2',
    title: 'Human-Reviewed Annotations',
    authorityBoundary: 'Independent human ground truth · Isolated from AI predictions',
    description:
      'Structured visual garment labels (category, silhouette, visible construction, closures, material cues) produced by human reviewers and resolved through adjudication.',
    currentItemCount: 0,
    storageStatusLabel: 'Workflow not implemented'
  },
  {
    code: 'E3',
    title: 'Technical Pattern Ground Truth',
    authorityBoundary: 'Physical workshop CAD baseline · Distinct from AI proposals',
    description:
      'Original workshop production pattern records associated with owned garments, strictly separated from AI interpretations or draft reconstructions.',
    currentItemCount: 0,
    storageStatusLabel: 'Vault not implemented'
  }
]);

export const EVIDENCE_INTEGRITY_PRINCIPLES: readonly EvidenceIntegrityPrinciple[] = Object.freeze([
  {
    id: 'evidence-vs-interpretation',
    contrastPair: 'Original Evidence vs. AI Interpretation',
    rule: 'Captured garment photographs (E1) are immutable source artifacts; AI vision outputs remain non-authoritative hypotheses and never overwrite source records.'
  },
  {
    id: 'human-vs-model',
    contrastPair: 'Human Annotations vs. Model Output',
    rule: 'Human ground-truth labels (E2) are authored independently without seeding from unverified model predictions so benchmark scoring remains uncontaminated.'
  },
  {
    id: 'original-vs-reconstructed-pattern',
    contrastPair: 'Original Production Pattern vs. AI Reconstruction',
    rule: 'Original workshop production patterns (E3) are stored and labeled separately from any AI-assisted visual or parametric pattern reconstruction.'
  },
  {
    id: 'level-separation',
    contrastPair: 'Strict E1 / E2 / E3 Separation',
    rule: 'Visual media (E1), human semantic review (E2), and technical pattern engineering truth (E3) maintain distinct authority boundaries and traceability links.'
  }
]);

/**
 * Immutable Patroner governance invariants preserved across AD-01.
 */
export const ADMIN_GOVERNANCE_INVARIANTS: readonly GovernanceInvariantRecord[] = Object.freeze([
  { id: 'm00', label: 'M00 Authoritative Core', status: 'NOT ACCEPTED', category: 'gate' },
  { id: 'auth-gates', label: 'Gate Auth-2 / Auth-3 / Auth-4', status: 'CLOSED', category: 'gate' },
  { id: 'dec-13', label: 'DEC-13 Stage 2', status: 'CLOSED', category: 'gate' },
  { id: 'p1-3', label: 'P1-3', status: 'NOT AUTHORIZED', category: 'gate' },
  { id: 'm02', label: 'M02', status: 'BLOCKED ON GATE AUTH-2', category: 'gate' },
  { id: 'ac-09', label: 'AC-09 Physical Fit Validation', status: 'PENDING', category: 'gate' },
  { id: 'm04a', label: 'M04a Multimodal Vision Pathway', status: 'ACCEPTED', category: 'gate' },
  { id: 'm04b', label: 'M04b Vision-to-Pattern Automation', status: 'BLOCKED', category: 'gate' },
  { id: 'prod-ready', label: 'isProductionReady', status: 'false', category: 'flag' },
  { id: 'certified', label: 'isCertified', status: 'false', category: 'flag' },
  {
    id: 'ext-cad',
    label: 'externalCadInteroperabilityVerified',
    status: 'false',
    category: 'flag'
  },
  {
    id: 'cut-offset',
    label: 'cutOffsetSynthesizedInTs',
    status: 'false',
    category: 'flag'
  },
  { id: 'payload-v2-v3', label: 'Payload v2 / v3', status: 'FROZEN', category: 'architecture' },
  {
    id: 'history-stacks',
    label: '3 Independent Authoring History Stacks',
    status: 'PRESERVED',
    category: 'architecture'
  },
  { id: 'opp-2a', label: 'OPP-2A', status: 'UNTOUCHED', category: 'architecture' },
  {
    id: 'wp-d',
    label: 'WP-D',
    status: 'NOT AUTHORIZED / NOT STARTED',
    category: 'architecture'
  }
]);

export function getAdminModuleById(moduleId: AdminModuleId): AdminModuleDefinition {
  return (
    ADMIN_MODULE_REGISTRY.find(m => m.id === moduleId) ?? ADMIN_MODULE_REGISTRY[0]
  );
}

export function getDatasetAtelierSubModuleById(
  subModuleId: DatasetAtelierSubModuleId
): DatasetAtelierSubModuleDefinition {
  return (
    DATASET_ATELIER_SUBMODULES.find(s => s.id === subModuleId) ??
    DATASET_ATELIER_SUBMODULES[0]
  );
}

export function getActiveAdminModules(): readonly AdminModuleDefinition[] {
  return ADMIN_MODULE_REGISTRY.filter(m => m.status === 'active');
}

export function getPlannedAdminModules(): readonly AdminModuleDefinition[] {
  return ADMIN_MODULE_REGISTRY.filter(m => m.status === 'planned');
}

/**
 * Pure URL parser converting a browser pathname into an Administration route target,
 * or returning `null` if the path belongs to the standard creative/engineering workspaces.
 */
export function parseAdminPath(pathname: string): AdminRouteTarget | null {
  const cleaned = pathname.replace(/\/+$/, '') || '/';
  if (cleaned === ADMIN_BASE_PATH || cleaned === `${ADMIN_BASE_PATH}/overview`) {
    return { moduleId: 'platform-overview' };
  }
  if (!cleaned.startsWith(`${ADMIN_BASE_PATH}/`)) {
    return null;
  }

  const segments = cleaned.slice(ADMIN_BASE_PATH.length + 1).split('/').filter(Boolean);
  const first = segments[0];
  const second = segments[1];

  if (first === 'dataset-atelier') {
    if (!second || second === 'dashboard' || second === 'dataset-dashboard') {
      return { moduleId: 'dataset-atelier', subModuleId: 'dataset-dashboard' };
    }
    const matchedSub = DATASET_ATELIER_SUBMODULES.find(s => s.id === second);
    if (matchedSub) {
      return { moduleId: 'dataset-atelier', subModuleId: matchedSub.id };
    }
    return {
      moduleId: 'dataset-atelier',
      subModuleId: 'dataset-dashboard',
      unknownPath: cleaned
    };
  }

  const matchedModule = ADMIN_MODULE_REGISTRY.find(
    m => m.path === `${ADMIN_BASE_PATH}/${first}` || m.id === first
  );
  if (matchedModule) {
    return { moduleId: matchedModule.id };
  }

  return {
    moduleId: 'platform-overview',
    unknownPath: cleaned
  };
}

/**
 * Serializes an AdminRouteTarget back into its canonical browser path.
 */
export function formatAdminPath(target: AdminRouteTarget): string {
  if (target.moduleId === 'dataset-atelier') {
    const subId = target.subModuleId ?? 'dataset-dashboard';
    const sub = getDatasetAtelierSubModuleById(subId);
    return sub.path;
  }
  return getAdminModuleById(target.moduleId).path;
}

/**
 * Computes structured breadcrumbs for any Administration Dashboard route.
 */
export function buildAdminBreadcrumbs(target: AdminRouteTarget): readonly AdminBreadcrumbItem[] {
  const mod = getAdminModuleById(target.moduleId);
  const crumbs: AdminBreadcrumbItem[] = [
    {
      id: 'root-admin',
      label: 'Administration',
      target: { moduleId: 'platform-overview' },
      isCurrent: target.moduleId === 'platform-overview' && !target.unknownPath
    }
  ];

  if (target.moduleId === 'platform-overview') {
    if (target.unknownPath) {
      crumbs.push({
        id: 'unknown-route',
        label: 'Unrecognized Route',
        isCurrent: true
      });
    } else {
      crumbs.push({
        id: 'platform-overview',
        label: 'Platform Overview',
        isCurrent: true
      });
    }
    return crumbs;
  }

  if (target.moduleId === 'dataset-atelier') {
    const subId = target.subModuleId ?? 'dataset-dashboard';
    const sub = getDatasetAtelierSubModuleById(subId);
    crumbs.push({
      id: 'dataset-atelier',
      label: 'Dataset Atelier',
      target: { moduleId: 'dataset-atelier', subModuleId: 'dataset-dashboard' },
      isCurrent: subId === 'dataset-dashboard' && !target.unknownPath
    });
    if (target.unknownPath) {
      crumbs.push({
        id: 'unknown-subroute',
        label: 'Unrecognized Section',
        isCurrent: true
      });
    } else if (subId !== 'dataset-dashboard') {
      crumbs.push({
        id: sub.id,
        label: sub.label,
        isCurrent: true
      });
    }
    return crumbs;
  }

  crumbs.push({
    id: mod.id,
    label: mod.label,
    isCurrent: true
  });
  return crumbs;
}
