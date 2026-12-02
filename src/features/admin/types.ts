/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Administration Dashboard & Dataset Atelier Domain Contracts (AD-01).
 *
 * Strictly administrative UI/navigation metadata and truthful status contracts.
 * Never enters canonical garment hashes, measurement approvals, geometry
 * certification records, or production manifests.
 */

export type AdminModuleId =
  | 'platform-overview'
  | 'dataset-atelier'
  | 'user-access'
  | 'ai-system-ops'
  | 'governance-audit'
  | 'platform-config';

export type DatasetAtelierSubModuleId =
  | 'graph-workspace'
  | 'dataset-gallery'
  | 'garment-registry'
  | 'visual-capture-studio'
  | 'technical-pattern-vault'
  | 'annotation-workspace'
  | 'review-adjudication'
  | 'dataset-dashboard'
  | 'benchmark-laboratory';

export type AdminModuleAvailability = 'active' | 'planned';

export interface AdminRouteTarget {
  readonly moduleId: AdminModuleId;
  readonly subModuleId?: DatasetAtelierSubModuleId;
  /** Non-null only when a user navigates directly to an unrecognized /admin/* URL */
  readonly unknownPath?: string | null;
}

export interface AdminBreadcrumbItem {
  readonly id: string;
  readonly label: string;
  readonly target?: AdminRouteTarget;
  readonly isCurrent: boolean;
}

export interface DatasetAtelierSubModuleDefinition {
  readonly id: DatasetAtelierSubModuleId;
  readonly label: string;
  readonly shortLabel: string;
  readonly path: string;
  readonly status: AdminModuleAvailability;
  readonly summary: string;
  readonly plannedScopeNote?: string;
  readonly futureIncrementHint?: string;
}

export interface AdminModuleDefinition {
  readonly id: AdminModuleId;
  readonly label: string;
  readonly shortLabel: string;
  readonly path: string;
  readonly status: AdminModuleAvailability;
  readonly category: 'core' | 'operations';
  readonly summary: string;
  readonly badgeText?: string;
  readonly unavailableReason?: string;
  readonly plannedCapabilities?: readonly string[];
  readonly subModules?: readonly DatasetAtelierSubModuleDefinition[];
}

export type DatasetAtelierEntryPointId =
  | 'dataset-overview'
  | 'dataset-registry'
  | 'garment-records'
  | 'visual-evidence'
  | 'technical-pattern-vault'
  | 'human-review'
  | 'adjudication'
  | 'benchmark-preparation';

export interface DatasetAtelierEntryPointDefinition {
  readonly id: DatasetAtelierEntryPointId;
  readonly order: number;
  readonly title: string;
  readonly status: AdminModuleAvailability;
  readonly summary: string;
  readonly targetSubModuleId: DatasetAtelierSubModuleId;
  readonly unavailableDetail?: string;
}

export type DatasetReadinessState =
  | 'not-yet-established'
  | 'not-verified'
  | 'not-completed';

export interface DatasetReadinessItem {
  readonly id: string;
  readonly criterion: string;
  readonly state: DatasetReadinessState;
  readonly stateLabel: string;
  readonly detail: string;
}

export interface DatasetIdentityRecord {
  readonly datasetId: 'PGQ-001';
  readonly datasetName: 'PATRONER OWNED GARMENT BENCHMARK';
  readonly version: '1.0';
  readonly purpose: string;
  readonly ownershipBasis: string;
  readonly statusSummary: string;
  readonly recordCounts: {
    readonly registeredGarments: 0;
    readonly authorizedPhotographs: 0;
    readonly technicalPatternFiles: 0;
    readonly humanAnnotations: 0;
    readonly adjudicatedCases: 0;
    readonly completedEvaluations: 0;
  };
  readonly readinessChecklist: readonly DatasetReadinessItem[];
}

export interface EvidenceLevelDefinition {
  readonly code: 'E1' | 'E2' | 'E3';
  readonly title: string;
  readonly authorityBoundary: string;
  readonly description: string;
  readonly currentItemCount: 0;
  readonly storageStatusLabel: string;
}

export interface EvidenceIntegrityPrinciple {
  readonly id: string;
  readonly contrastPair: string;
  readonly rule: string;
}

export interface GovernanceInvariantRecord {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly category: 'gate' | 'flag' | 'architecture';
}
