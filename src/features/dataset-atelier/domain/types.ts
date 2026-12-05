/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Canonical Dataset Atelier Domain Contracts (PATRONER-DA-MASTER-01).
 * Shared strictly between server persistence/API and React client so business
 * rules, validation invariants, and authority boundaries never drift.
 */

export const DATASET_ATELIER_SCHEMA_VERSION = '1.0' as const;

export type GarmentDatasetCategory =
  | 'dresses'
  | 'skirts'
  | 'trousers'
  | 'jackets'
  | 'coats'
  | 'shirts-blouses'
  | 'knitwear-other';

export interface CategoryCollectionTarget {
  readonly category: GarmentDatasetCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly code: string;
  readonly targetCount: number;
}

export type FieldKnowledgeState =
  | 'recorded'
  | 'unknown'
  | 'not-recorded'
  | 'not-applicable'
  | 'not-visible'
  | 'pending-verification';

export type RightsClearanceState =
  | 'cleared-owned'
  | 'pending-verification'
  | 'restricted'
  | 'unknown'
  | 'withdrawn';

export type OwnershipBasis =
  | 'project-owned'
  | 'workshop-owned'
  | 'unknown'
  | 'pending-verification';

export type GarmentLifecycleState = 'active' | 'archived' | 'withdrawn';

export interface KnownMeasurementEntry {
  readonly key: string;
  readonly label: string;
  readonly valueCm: number | null;
  readonly state: FieldKnowledgeState;
}

export interface GarmentHistoryEntry {
  readonly id: string;
  readonly version: number;
  readonly timestamp: string;
  readonly actor: string;
  readonly action: string;
  readonly summary: string;
}

export interface CollectionRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly name: string;
  readonly code: string;
  readonly seasonOrGroup: string;
  readonly description: string;
  readonly createdAt: string;
  readonly createdBy: string;
}

export interface GarmentRecord {
  readonly id: string; // e.g. PGQ-001-DR-001
  readonly datasetId: string;
  readonly schemaVersion: typeof DATASET_ATELIER_SCHEMA_VERSION;
  readonly recordVersion: number;
  readonly category: GarmentDatasetCategory;
  readonly subtype: string;
  readonly collectionId: string | null;
  readonly displayName: string;
  readonly description: string;
  readonly physicalSizeLabel: string;
  readonly sizeLabelState: FieldKnowledgeState;
  readonly knownMeasurements: readonly KnownMeasurementEntry[];
  readonly ownershipBasis: OwnershipBasis;
  readonly ownerReference: string;
  readonly ownershipNotes: string;
  readonly rightsClearanceState: RightsClearanceState;
  readonly lifecycleState: GarmentLifecycleState;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly history: readonly GarmentHistoryEntry[];
}

// ============================================================================
// E1 — Visual Evidence
// ============================================================================

export type EvidenceViewType =
  | 'front'
  | 'back'
  | 'left-side'
  | 'right-side'
  | 'detail'
  | 'label'
  | 'construction-detail'
  | 'other';

export type EvidenceIntegrityState = 'verified' | 'digest-mismatch' | 'missing-file';

export interface EvidenceImageRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly evidenceLevel: 'E1';
  readonly revision: number;
  readonly viewType: EvidenceViewType;
  readonly originalFileName: string;
  readonly detectedMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly originalSizeBytes: number;
  readonly originalSha256: string;
  readonly previewSizeBytes: number;
  readonly previewSha256: string;
  readonly previewMetadataStripped: boolean;
  readonly sourceIdentity: string;
  readonly captureDate: string; // ISO date or 'unknown'
  readonly uploadedAt: string;
  readonly uploadedBy: string;
  readonly rightsDeclaration: RightsClearanceState;
  readonly integrityState: EvidenceIntegrityState;
  readonly qualityWarnings: readonly string[];
  readonly processingHistory: readonly string[];
  readonly malwareScanStatus?: string;
  readonly originalUrl: string;
  readonly previewUrl: string;
}

// ============================================================================
// E3 / Derived — Technical Pattern Vault
// ============================================================================

export type TechnicalPatternFormat =
  | 'pdf'
  | 'svg'
  | 'dxf'
  | 'ai'
  | 'raster-png'
  | 'raster-jpg'
  | 'raster-webp'
  | 'other';

export type TechnicalPatternClassification =
  | 'original-approved-production'
  | 'original-approval-not-established'
  | 'technical-reference'
  | 'ai-generated-reconstruction'
  | 'other-derived';

export type TechnicalPatternAuthorityLevel =
  | 'E3_ORIGINAL_APPROVED'
  | 'E3_UNVERIFIED_ORIGINAL'
  | 'TECHNICAL_REFERENCE'
  | 'AI_RECONSTRUCTION_NON_GROUND_TRUTH'
  | 'DERIVED_NON_GROUND_TRUTH';

export type PatternApprovalState = 'approved' | 'not-established' | 'rejected' | 'not-applicable';

export interface TechnicalPatternRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly classification: TechnicalPatternClassification;
  readonly authorityLevel: TechnicalPatternAuthorityLevel;
  readonly isE3GroundTruth: boolean;
  readonly sourceFormat: TechnicalPatternFormat;
  readonly nativePreviewSupported: boolean;
  readonly originalFileName: string;
  readonly fileSizeBytes: number;
  readonly sha256: string | null; // null if metadata-only reference without file
  readonly revision: string;
  readonly sourceAttribution: string;
  readonly approvalState: PatternApprovalState;
  readonly approvalDate: string; // ISO date or 'unknown' / 'not-applicable'
  readonly sizeRange: string;
  readonly units: 'cm' | 'mm' | 'in' | 'unknown';
  readonly seamAllowanceMetadata: string;
  readonly grainlineNotchMetadata: string;
  readonly technicalDocumentation: string;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly malwareScanStatus?: string;
  readonly fileUrl: string | null;
}

// ============================================================================
// E2 — Structured Human Annotations, Dual Independent Review & Adjudication
// ============================================================================

export type AnnotationObservationStatus =
  | 'observed'
  | 'inferred'
  | 'unknown'
  | 'not-visible'
  | 'not-applicable';

export type AnnotationConfidence = 'high' | 'medium' | 'low';

export type AnnotationFieldKey =
  | 'garmentCategory'
  | 'subtype'
  | 'silhouette'
  | 'length'
  | 'volume'
  | 'sleeveType'
  | 'neckline'
  | 'collar'
  | 'cuff'
  | 'hem'
  | 'closure'
  | 'pockets'
  | 'darts'
  | 'pleats'
  | 'panels'
  | 'seams'
  | 'visibleConstructionDetails'
  | 'materialAppearance'
  | 'surfaceTexture'
  | 'designDetails';

export interface AnnotationFieldDefinition {
  readonly key: AnnotationFieldKey;
  readonly label: string;
  readonly group: 'identity' | 'form' | 'components' | 'construction' | 'material';
  readonly required: boolean;
  readonly hint: string;
  readonly suggestedValues?: readonly string[];
}

export interface AnnotationFieldObservation {
  readonly value: string | null;
  readonly status: AnnotationObservationStatus;
  readonly confidence: AnnotationConfidence | null;
  readonly evidenceIds: readonly string[];
  readonly note: string;
}

export interface AnnotationRegionMarker {
  readonly id: string;
  readonly evidenceId: string;
  readonly xPct: number;
  readonly yPct: number;
  readonly label: string;
  readonly fieldKey?: AnnotationFieldKey;
}

export type ReviewerSlot = 'reviewer-a' | 'reviewer-b';

export interface AnnotationRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly evidenceLevel: 'E2_HUMAN_DRAFT' | 'E2_HUMAN_SUBMITTED';
  readonly reviewerSlot: ReviewerSlot;
  readonly reviewerUserId?: string | null;
  readonly reviewerName: string;
  readonly revision: number;
  readonly status: 'draft' | 'submitted';
  readonly locked: boolean;
  readonly observations: Readonly<Record<AnnotationFieldKey, AnnotationFieldObservation>>;
  readonly regionMarkers: readonly AnnotationRegionMarker[];
  readonly reviewerComments: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
}

export interface ReviewSlotAssignment {
  readonly slot: ReviewerSlot;
  readonly reviewerUserId?: string | null;
  readonly reviewerName: string;
  readonly status: 'unassigned' | 'assigned' | 'in-progress' | 'submitted';
  readonly latestAnnotationId: string | null;
  readonly submittedAnnotationId: string | null;
  readonly submittedAt: string | null;
}

export interface ReviewAssignmentRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly reviewerA: ReviewSlotAssignment;
  readonly reviewerB: ReviewSlotAssignment;
  readonly isolationPolicyNote: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type ComparisonFieldOutcome =
  | 'agreed'
  | 'conflict'
  | 'missing-observation'
  | 'confidence-diff';

export interface FieldComparisonResult {
  readonly fieldKey: AnnotationFieldKey;
  readonly label: string;
  readonly outcome: ComparisonFieldOutcome;
  readonly reviewerA: AnnotationFieldObservation;
  readonly reviewerB: AnnotationFieldObservation;
}

export interface AdjudicatedFieldDecision {
  readonly fieldKey: AnnotationFieldKey;
  readonly finalValue: string | null;
  readonly finalStatus: AnnotationObservationStatus;
  readonly resolutionSource: 'reviewer-a' | 'reviewer-b' | 'synthesized' | 'marked-unknown';
  readonly justification: string;
}

export interface AdjudicationRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly evidenceLevel: 'E2_ADJUDICATED_GROUND_TRUTH';
  readonly reviewerASubmissionId: string;
  readonly reviewerBSubmissionId: string;
  readonly status: 'open' | 'resolved';
  readonly disagreementCount: number;
  readonly adjudicatorUserId?: string | null;
  readonly adjudicatorName: string | null;
  readonly summaryJustification: string;
  readonly decisions: Readonly<Partial<Record<AnnotationFieldKey, AdjudicatedFieldDecision>>>;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

// ============================================================================
// AI Suggestions (Strictly Non-Authoritative)
// ============================================================================

export interface AiSuggestionRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly garmentId: string;
  readonly authority: 'AI_SUGGESTION_NON_AUTHORITATIVE';
  readonly sourceType: 'live-gemini-vision' | 'deterministic-health-heuristic';
  readonly modelId: string | null;
  readonly createdAt: string;
  readonly summary: string;
  readonly suggestedCategory?: GarmentDatasetCategory | null;
  readonly suggestedSubtype?: string | null;
  readonly missingViews: readonly EvidenceViewType[];
  readonly duplicateWarnings: readonly string[];
  readonly visibleDetailHints: readonly string[];
  readonly disclaimer: string;
}

// ============================================================================
// Semantic Graph & Separate Layout Persistence
// ============================================================================

export type DatasetGraphNodeKind =
  | 'dataset'
  | 'collection'
  | 'garment'
  | 'evidence-image'
  | 'annotation'
  | 'reviewer'
  | 'technical-pattern'
  | 'adjudication'
  | 'benchmark'
  | 'rights-provenance';

export type DatasetGraphEdgeKind =
  | 'dataset-contains-garment'
  | 'garment-has-evidence'
  | 'garment-has-annotation'
  | 'garment-has-original-pattern'
  | 'garment-has-ai-reconstruction'
  | 'annotation-authored-by-reviewer'
  | 'review-belongs-to-adjudication'
  | 'garment-belongs-to-collection'
  | 'evidence-derived-from-source'
  | 'garment-benchmark-eligibility';

export interface GraphCustomEdgeRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly kind: DatasetGraphEdgeKind;
  readonly sourceNodeId: string;
  readonly sourceKind: DatasetGraphNodeKind;
  readonly targetNodeId: string;
  readonly targetKind: DatasetGraphNodeKind;
  readonly label: string;
  readonly createdAt: string;
}

export type GraphLayoutPreset =
  | 'hierarchical'
  | 'garment-centered'
  | 'evidence-focused'
  | 'collection-grouped'
  | 'manual';

export interface GraphLayoutState {
  readonly datasetId: string;
  readonly layoutVersion: number;
  readonly activePreset: GraphLayoutPreset;
  readonly nodePositions: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  readonly viewport: { readonly x: number; readonly y: number; readonly zoom: number };
  readonly updatedAt: string;
}

// ============================================================================
// Benchmark Laboratory, Partitions & Snapshots
// ============================================================================

export type BenchmarkSplitName = 'unassigned' | 'development' | 'qualification' | 'holdout';

export interface DatasetSnapshotRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly datasetVersion: string;
  readonly label: string;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly totalGarments: number;
  readonly eligibleGarments: number;
  readonly totalEvidenceImages: number;
  readonly partitionSummary: Readonly<Record<BenchmarkSplitName, number>>;
  readonly manifestSha256: string;
  readonly qualificationClaimed: false;
  readonly notes: string;
}

export interface BenchmarkRunRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly snapshotId: string;
  readonly modelConfigRef: string;
  readonly status: 'not-executed-insufficient-data' | 'blocked-provider-unavailable';
  readonly createdAt: string;
  readonly sampleSize: number;
  readonly honestyNote: string;
}

// ============================================================================
// Integrity Report & Audit Trail
// ============================================================================

export interface DatasetIntegrityIssue {
  readonly id: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly category:
    | 'missing-evidence'
    | 'duplicate-digest'
    | 'digest-mismatch'
    | 'missing-file'
    | 'rights-pending'
    | 'review-incomplete'
    | 'adjudication-open'
    | 'pattern-unverified'
    | 'partition-unassigned';
  readonly garmentId?: string;
  readonly entityId?: string;
  readonly message: string;
  readonly recommendedAction: string;
}

export interface DatasetIntegrityReport {
  readonly datasetId: string;
  readonly datasetVersion: string;
  readonly generatedAt: string;
  readonly verifiedFilesOnDisk: boolean;
  readonly totalGarments: number;
  readonly activeGarments: number;
  readonly targetGarments: number;
  readonly totalEvidenceImages: number;
  readonly targetMinImages: number;
  readonly targetMaxImages: number;
  readonly garmentsWithAuthorizedPhotos: number;
  readonly garmentsWithCompleteRequiredViews: number;
  readonly garmentsWithIndependentAnnotations: number;
  readonly garmentsWithOriginalApprovedPatterns: number;
  readonly garmentsRequiringAdjudication: number;
  readonly garmentsEligibleForBenchmark: number;
  readonly duplicateDigestCount: number;
  readonly brokenReferenceCount: number;
  readonly categoryProgress: ReadonlyArray<{
    readonly category: GarmentDatasetCategory;
    readonly label: string;
    readonly current: number;
    readonly target: number;
  }>;
  readonly issues: readonly DatasetIntegrityIssue[];
  readonly nextRecommendedActions: readonly string[];
  readonly exportReady: boolean;
  readonly qualificationEstablished: false;
}

export interface AuditEventRecord {
  readonly id: string;
  readonly datasetId: string;
  readonly timestamp: string;
  readonly actor: string;
  readonly eventType: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly summary: string;
}

export interface DatasetRecord {
  readonly id: 'PGQ-001';
  readonly name: 'PATRONER OWNED GARMENT BENCHMARK';
  readonly version: '1.0';
  readonly schemaVersion: typeof DATASET_ATELIER_SCHEMA_VERSION;
  readonly purpose: string;
  readonly ownershipBasis: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DatasetAtelierStoreData {
  readonly schemaVersion: typeof DATASET_ATELIER_SCHEMA_VERSION;
  readonly dataset: DatasetRecord;
  readonly collections: readonly CollectionRecord[];
  readonly garments: readonly GarmentRecord[];
  readonly evidenceImages: readonly EvidenceImageRecord[];
  readonly technicalPatterns: readonly TechnicalPatternRecord[];
  readonly reviewAssignments: readonly ReviewAssignmentRecord[];
  readonly annotations: readonly AnnotationRecord[];
  readonly adjudications: readonly AdjudicationRecord[];
  readonly aiSuggestions: readonly AiSuggestionRecord[];
  readonly customEdges: readonly GraphCustomEdgeRecord[];
  readonly benchmarkPartitions: Readonly<Record<string, BenchmarkSplitName>>; // keyed by garmentId!
  readonly snapshots: readonly DatasetSnapshotRecord[];
  readonly benchmarkRuns: readonly BenchmarkRunRecord[];
  readonly auditEvents: readonly AuditEventRecord[];
}

export interface DatasetAtelierWorkspacePayload {
  readonly ok: true;
  readonly storageMode: 'local-development-file-store' | 'postgresql-rls';
  readonly organizationId?: string;
  readonly organizationSlug?: string;
  readonly securityPosture: {
    readonly authenticationImplemented: boolean;
    readonly serverEnforcedRbac?: boolean;
    readonly tenantIsolationImplemented: boolean;
    readonly postgresRlsActive?: boolean;
    readonly secureMultiUserReviewerIsolation: boolean;
    readonly disclosure: string;
  };
  readonly store: DatasetAtelierStoreData;
  readonly graphLayout: GraphLayoutState;
  readonly integrity: DatasetIntegrityReport;
}
