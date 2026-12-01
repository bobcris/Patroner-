/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  EaseProfile,
  GarmentCategory,
  GarmentConstructionFeature,
  Silhouette
} from '../../types';

/**
 * UX-2.2 Creative Studio Domain Types
 *
 * ARCHITECTURAL BOUNDARY:
 * Every layer, board, asset, and AI candidate defined in this module is strictly
 * NON_AUTHORITATIVE_VISUAL_LAYER creative exploration state.
 * None of these structures may mutate authoritative engineering fingerprints,
 * measurement approval hashes, certification records, or production readiness flags.
 */

export const CREATIVE_STUDIO_SCHEMA_VERSION = 1 as const;
export const MAX_STUDIO_HISTORY_ENTRIES = 50;
export const MIN_LAYER_DIMENSION = 24;
export const MAX_LAYER_DIMENSION = 8000;
export const MIN_CROP_FRACTION = 0.05;

export type CreativeLayerAuthorityTag = 'NON_AUTHORITATIVE_VISUAL_LAYER';

export type StudioLayerType =
  | 'reference-image'
  | 'moodboard-card'
  | 'color-palette'
  | 'fabric-swatch'
  | 'garment-silhouette-card'
  | 'freehand-sketch'
  | 'annotation-note'
  | 'group';

export interface LayerTransform {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees normalized to [-180, 180) */
  rotationDeg: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Normalized non-destructive crop rectangle relative to original image [0..1].
 * Original asset Blob is never mutated.
 */
export interface NormalizedCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaletteSwatch {
  id: string;
  name: string;
  hex: string;
  role: 'primary' | 'secondary' | 'accent' | 'lining' | 'trim';
}

export interface SketchPoint {
  x: number;
  y: number;
}

export interface SketchStroke {
  id: string;
  points: readonly SketchPoint[];
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
}

export interface BaseStudioLayer {
  id: string;
  type: StudioLayerType;
  name: string;
  /** Single authoritative hierarchy link (C1). null = root canvas layer. */
  parentId: string | null;
  /** Deterministic sibling ordering within the same parentId (0..n-1). */
  order: number;
  visible: boolean;
  locked: boolean;
  opacity: number;
  transform: LayerTransform;
  collectionId: string;
  authorityTag: CreativeLayerAuthorityTag;
  isDemonstrationContent?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReferenceImageLayer extends BaseStudioLayer {
  type: 'reference-image';
  assetId: string;
  assetName: string;
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  sizeBytes: number;
  crop: NormalizedCropRect;
  caption?: string;
  tags: string[];
  missingAssetReason?: 'permanently-purged' | 'session-only-expired' | 'storage-unavailable';
}

export interface MoodboardCardLayer extends BaseStudioLayer {
  type: 'moodboard-card';
  title: string;
  subtitle: string;
  notes: string;
  accentHex: string;
  tags: string[];
}

export interface ColorPaletteLayer extends BaseStudioLayer {
  type: 'color-palette';
  title: string;
  swatches: PaletteSwatch[];
}

export interface FabricSwatchLayer extends BaseStudioLayer {
  type: 'fabric-swatch';
  fabricId: string;
  fabricName: string;
  composition: string;
  weightLabel: string;
  drapeNote: string;
  swatchHex: string;
}

export interface GarmentSilhouetteCardLayer extends BaseStudioLayer {
  type: 'garment-silhouette-card';
  title: string;
  garmentCategory: GarmentCategory;
  silhouette: Silhouette;
  easeProfile: EaseProfile;
  lengthCm: number;
  colorHex: string;
  colorName: string;
  fabricName: string;
  isUnverifiedConceptVisual: true;
}

export interface FreehandSketchLayer extends BaseStudioLayer {
  type: 'freehand-sketch';
  strokes: SketchStroke[];
  verificationStatus: 'UNVERIFIED_FREEFORM_OVERLAY';
}

export interface AnnotationNoteLayer extends BaseStudioLayer {
  type: 'annotation-note';
  text: string;
  tone: 'neutral' | 'atelier' | 'caution';
  verificationStatus: 'UNVERIFIED_FREEFORM_OVERLAY';
}

export interface GroupLayer extends BaseStudioLayer {
  type: 'group';
  collapsed: boolean;
}

export type StudioLayer =
  | ReferenceImageLayer
  | MoodboardCardLayer
  | ColorPaletteLayer
  | FabricSwatchLayer
  | GarmentSilhouetteCardLayer
  | FreehandSketchLayer
  | AnnotationNoteLayer
  | GroupLayer;

export interface StudioCollection {
  id: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface StudioTrashItem {
  id: string;
  deletedAt: string;
  /** Top-level deleted layer plus any descendants captured together */
  layers: StudioLayer[];
  originalParentId: string | null;
  originalOrder: number;
}

export interface StudioAssetMetadata {
  assetId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  naturalWidth: number;
  naturalHeight: number;
  /**
   * Local studio deduplication/integrity hash ONLY (C5).
   * Explicitly prefixed and isolated from engineering/specification/approval fingerprints.
   */
  localContentHash: string;
  storageState: 'indexeddb-persisted' | 'memory-session-only' | 'purged';
  createdAt: string;
}

export interface StructuredConceptAttributes {
  title: string;
  creativeBrief: string;
  garmentCategory: GarmentCategory;
  silhouette: Silhouette;
  fabricId: string;
  colorName: string;
  colorHex: string;
  easeProfile: EaseProfile;
  lengthCm: number;
  moodKeywords: string[];
  constructionNotes: string[];
  constructionFeatures: GarmentConstructionFeature[];
}

/**
 * C2 — Strictly separated AI Service Availability vs Operation Outcome contracts.
 */
export type AiServiceAvailability =
  | 'demonstration'
  | 'configured-ready'
  | 'configured-error';

export type AiOperationOutcome =
  | 'demonstration-result'
  | 'successful-ai-result'
  | 'failed-operation';

export type AiProviderAvailabilityStatus =
  | 'AVAILABLE'
  | 'CONFIGURED_UNAVAILABLE'
  | 'UNCONFIGURED'
  | 'AUTHENTICATION_FAILURE'
  | 'RATE_LIMITED'
  | 'PROVIDER_FAILURE'
  | 'TEMPORARILY_DEGRADED'
  | 'DISABLED'
  | 'DEMONSTRATION_ONLY'
  | 'UNAUTHORIZED'
  | 'SERVER_UNAVAILABLE';

export type AiFailureCategory =
  | 'unconfigured'
  | 'disabled'
  | 'server-unavailable'
  | 'auth-failure'
  | 'unauthorized'
  | 'rate-limited'
  | 'timeout'
  | 'provider-failure'
  | 'validation-error'
  | 'unsupported-model'
  | 'cancelled';

export interface AiExecutionProvenance {
  providerId: string;
  model: string;
  promptVersion: string;
  promptHash: string;
  executedAt: string;
  latencyMs: number;
  requestId: string;
}

export type VisionEpistemicClass = 'observed' | 'inferred' | 'unknown';

export type VisionViewRef = 'front' | 'back' | 'side' | 'detail' | 'multiple' | 'unknown';

export type VisionFindingCategory =
  | 'garment-classification'
  | 'silhouette'
  | 'proportions'
  | 'neckline-collar'
  | 'sleeves'
  | 'length'
  | 'seams'
  | 'closures'
  | 'pockets'
  | 'decorative'
  | 'material-appearance'
  | 'color-pattern'
  | 'design-feature'
  | 'view-coverage';

export type VisionCapabilityStatus =
  | 'UNCONFIGURED'
  | 'CONFIGURED_UNVERIFIED'
  | 'VERIFIED'
  | 'TEMPORARILY_UNAVAILABLE'
  | 'UNSUPPORTED_MODEL'
  | 'DISABLED'
  | 'AUTHENTICATION_FAILURE'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'PROVIDER_FAILURE'
  | 'SERVER_UNAVAILABLE';

export interface VisionFinding {
  id: string;
  category: VisionFindingCategory;
  label: string;
  description: string;
  epistemicStatus: VisionEpistemicClass;
  confidence: number | null;
  confidenceIsCalibrated: false;
  uncertaintyNote: string | null;
  imageRef: string | null;
  viewRef: VisionViewRef | null;
  epistemicAdjustedByServer?: boolean;
}

export interface VisionSourceImageProvenance {
  imageId: string;
  fileName: string;
  detectedFormat: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  pixelCount: number;
  sizeBytes: number;
  sha256: string;
  metadataStripped: boolean;
  viewHint: VisionViewRef | null;
}

export interface VisionOperationProvenance {
  operationId: string;
  requestId: string;
  providerId: string;
  model: string;
  promptVersion: string;
  schemaVersion: 'patroner-garment-vision-v1';
  promptHash: string;
  executedAt: string;
  latencyMs: number;
}

export interface VisionGovernanceInvariants {
  m00Status: 'NOT_ACCEPTED';
  isProductionReady: false;
  isCertified: false;
  externalCadInteroperabilityVerified: false;
  cutOffsetSynthesizedInTs: false;
  requiresHumanDesignerApproval: true;
  authorityBoundary: 'NON_AUTHORITATIVE_VISUAL_INTERPRETATION';
  multimodalVisionActive: true;
  physicalFitValidated: false;
  bodyMeasurementsGenerated: false;
  exactFiberCompositionVerified: false;
  m04bStatus: 'BLOCKED';
}

export interface GarmentVisionAnalysis {
  schemaVersion: 'patroner-garment-vision-v1';
  analysisId: string;
  status: 'completed';
  createdAt: string;
  sourceImages: VisionSourceImageProvenance[];
  garmentClassification: {
    category: VisionFinding;
    probableSubtype: VisionFinding;
    viewCoverage: VisionViewRef[];
  };
  visualObservations: {
    silhouette: VisionFinding;
    proportions: VisionFinding;
    necklineAndCollar: VisionFinding;
    sleeves: VisionFinding;
    garmentLength: VisionFinding;
  };
  constructionInterpretation: {
    visibleSeams: VisionFinding[];
    closuresAndFastenings: VisionFinding[];
    pockets: VisionFinding[];
    decorativeElements: VisionFinding[];
    hiddenConstructionNote: string;
  };
  materialsAppearance: {
    visibleTexture: VisionFinding;
    drapeImpression: VisionFinding;
    sheenAndWeightImpression: VisionFinding;
    compositionDisclosure: string;
  };
  colorAndPattern: {
    primaryColor: VisionFinding;
    secondaryColors: VisionFinding[];
    patternAndSurface: VisionFinding;
    suggestedColorHex: string | null;
  };
  designFeatures: VisionFinding[];
  uncertainties: Array<{
    id: string;
    area: string;
    reason: string;
    missingInformation: string;
  }>;
  limitations: string[];
  provenance: VisionOperationProvenance;
  approvalState: 'pending-review';
  governance: VisionGovernanceInvariants;
}

export type VisionFindingReviewDecision = 'pending' | 'accepted' | 'rejected';

export type VisionApprovalSummaryState =
  | 'pending-review'
  | 'partially-reviewed'
  | 'approved-findings'
  | 'rejected-findings';

export interface AiVisionCapabilitiesSummary {
  endpointImplemented: boolean;
  modelSupportsVision: boolean;
  supported: boolean;
  availabilityStatus: VisionCapabilityStatus;
  availabilityReason: string;
  verifiedByVisionOperation: boolean;
  lastVerifiedAt: string | null;
  activeModel: string | null;
  limits: {
    maxFileBytes: number;
    maxWidthPx: number;
    maxHeightPx: number;
    maxTotalPixels: number;
    maxImagesPerRequest: number;
    acceptedMimeTypes: string[];
  };
}

export interface AiCapabilitiesSummary {
  reachable: boolean;
  apiVersion: string;
  providerStatus: AiProviderAvailabilityStatus;
  configured: boolean;
  liveVerified: boolean;
  availabilityReason: string;
  activeModel: string | null;
  supportedModels: string[];
  supportedOperations: string[];
  multimodalVisionSupported: boolean;
  demonstrationModeAvailable: boolean;
  limitations: string[];
  lastCheckedAt: string | null;
  checkedLocallyAt: string;
  vision?: AiVisionCapabilitiesSummary;
  errorMessage?: string;
}

export type AiEpistemicTag =
  | 'DEMONSTRATION_SYNTHESIS'
  | 'OBSERVED_VISIBLE'
  | 'INFERRED_CATEGORY_PRIOR'
  | 'AMBIGUOUS_REQUIRES_CONFIRMATION';

export interface AiEpistemicClaim {
  field: string;
  value: string;
  tag: AiEpistemicTag;
  rationale: string;
}

export interface AiConceptCandidate {
  id: string;
  createdAt: string;
  serviceAvailability: AiServiceAvailability;
  operationOutcome: AiOperationOutcome;
  analyzedReferenceImages: boolean;
  referencedAssetIds: string[];
  title: string;
  summary: string;
  garmentCategory: GarmentCategory;
  silhouette: Silhouette;
  fabricId: string;
  fabricName: string;
  colorName: string;
  colorHex: string;
  easeProfile: EaseProfile;
  lengthCm: number;
  constructionFeatures: GarmentConstructionFeature[];
  designNotes: string[];
  epistemicClaims: AiEpistemicClaim[];
  disclaimer: string;
  provenance?: AiExecutionProvenance;
  failureReason?: string;
  appliedToBoardAt?: string;
}

export interface StudioCanvasCamera {
  zoom: number;
  panX: number;
  panY: number;
}

export type StudioGridMode = 'dots' | 'grid' | 'off';

/**
 * Snapshot stored inside undo/redo stacks (C4).
 * Contains metadata and immutable assetId references ONLY — never binary image Blobs or dataUrls.
 */
export interface CreativeStudioDocumentSnapshot {
  layersById: Record<string, StudioLayer>;
  collections: StudioCollection[];
  activeCollectionId: string;
  concept: StructuredConceptAttributes;
  trash: StudioTrashItem[];
}

export interface StudioHistoryEntry {
  id: string;
  actionLabel: string;
  timestamp: string;
  snapshot: CreativeStudioDocumentSnapshot;
}

export interface CreativeStudioDocument {
  schemaVersion: typeof CREATIVE_STUDIO_SCHEMA_VERSION;
  projectId: string;
  updatedAt: string;
  hasInitializedBoard: boolean;
  isDemonstrationBoardLoaded: boolean;
  layersById: Record<string, StudioLayer>;
  collections: StudioCollection[];
  activeCollectionId: string;
  assetsById: Record<string, StudioAssetMetadata>;
  /**
   * Asset IDs whose binary Blobs have been permanently purged (C4).
   * Persisted outside undoable snapshots so Undo never pretends purged binary data still exists.
   */
  purgedAssetIds: string[];
  trash: StudioTrashItem[];
  concept: StructuredConceptAttributes;
  aiCandidates: AiConceptCandidate[];
  selectedCandidateId: string | null;
  camera: StudioCanvasCamera;
  nextSequence: number;
}

export interface CreativeStudioState {
  document: CreativeStudioDocument;
  historyPast: StudioHistoryEntry[];
  historyFuture: StudioHistoryEntry[];
}

export interface HierarchyValidationResult {
  valid: boolean;
  errors: string[];
}

export interface DerivedLayerTreeNode {
  layer: StudioLayer;
  depth: number;
  children: DerivedLayerTreeNode[];
}

export type AlignmentAxis =
  | 'align-left'
  | 'align-center-x'
  | 'align-right'
  | 'align-top'
  | 'align-center-y'
  | 'align-bottom'
  | 'distribute-horizontal'
  | 'distribute-vertical';

export interface PromotionFieldSelection {
  includeTitle: boolean;
  includePrompt: boolean;
  includeCategoryAndSilhouette: boolean;
  includeFabric: boolean;
  includeColor: boolean;
  includeEaseProfile: boolean;
  includeTargetLength: boolean;
  includeConstructionFeatures: boolean;
  includeDesignNotes: boolean;
}

export type StudioPersistenceMode = 'indexeddb' | 'memory-session-only';

export type StudioAutosaveStatus =
  | 'idle'
  | 'saving'
  | 'saved-indexeddb'
  | 'session-only-memory'
  | 'save-error';
