/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AdjudicatedFieldDecision,
  AdjudicationRecord,
  AiSuggestionRecord,
  AnnotationFieldKey,
  AnnotationFieldObservation,
  AnnotationRecord,
  AnnotationRegionMarker,
  BenchmarkSplitName,
  CollectionRecord,
  DatasetAtelierWorkspacePayload,
  DatasetGraphNodeKind,
  DatasetSnapshotRecord,
  EvidenceImageRecord,
  EvidenceViewType,
  FieldKnowledgeState,
  GarmentDatasetCategory,
  GarmentLifecycleState,
  GarmentRecord,
  GraphCustomEdgeRecord,
  GraphLayoutPreset,
  GraphLayoutState,
  KnownMeasurementEntry,
  OwnershipBasis,
  PatternApprovalState,
  ReviewAssignmentRecord,
  ReviewerSlot,
  RightsClearanceState,
  TechnicalPatternClassification,
  TechnicalPatternFormat,
  TechnicalPatternRecord
} from '../../features/dataset-atelier/domain/types';

import { getCsrfToken, notifyAuthSessionExpired } from '../auth/client';

export class DatasetAtelierApiError extends Error {
  readonly status: number;
  readonly errorCode: string;

  constructor(message: string, status: number, errorCode = 'API_ERROR') {
    super(message);
    this.name = 'DatasetAtelierApiError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

const BASE = '/api/v1/dataset-atelier';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const csrfToken = getCsrfToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(STATE_CHANGING_METHODS.has(method) && csrfToken ? { 'X-Patroner-CSRF': csrfToken } : {})
  };
  if (init?.headers) {
    Object.assign(headers, init.headers);
  }

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Request failed (${res.status})`;
    const code =
      (payload && typeof payload.errorCode === 'string' && payload.errorCode) || 'API_ERROR';
    if (
      res.status === 401 &&
      (code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED' || code === 'ACCOUNT_DISABLED')
    ) {
      notifyAuthSessionExpired(code === 'SESSION_EXPIRED' ? 'expired' : 'unauthenticated');
    }
    throw new DatasetAtelierApiError(msg, res.status, code);
  }
  return payload as T;
}

export function fetchDatasetWorkspace(
  signal?: AbortSignal
): Promise<DatasetAtelierWorkspacePayload> {
  return requestJson<DatasetAtelierWorkspacePayload>(`${BASE}/state`, {
    method: 'GET',
    signal
  });
}

export function createCollection(input: {
  readonly name: string;
  readonly code: string;
  readonly seasonOrGroup?: string;
  readonly description?: string;
  readonly actor?: string;
}): Promise<{
  readonly ok: true;
  readonly collection: CollectionRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/collections`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function deleteCollection(collectionId: string): Promise<{
  readonly ok: true;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/collections/${encodeURIComponent(collectionId)}`, {
    method: 'DELETE'
  });
}

export interface CreateGarmentInput {
  readonly category: GarmentDatasetCategory;
  readonly subtype: string;
  readonly collectionId?: string | null;
  readonly displayName: string;
  readonly description?: string;
  readonly physicalSizeLabel?: string;
  readonly sizeLabelState?: FieldKnowledgeState;
  readonly knownMeasurements?: readonly KnownMeasurementEntry[];
  readonly ownershipBasis?: OwnershipBasis;
  readonly ownerReference?: string;
  readonly ownershipNotes?: string;
  readonly rightsClearanceState?: RightsClearanceState;
  readonly actor?: string;
}

export function createGarment(input: CreateGarmentInput): Promise<{
  readonly ok: true;
  readonly garment: GarmentRecord;
  readonly duplicateNameWarning: string | null;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function updateGarment(
  garmentId: string,
  patch: Partial<CreateGarmentInput> & { readonly changeSummary?: string }
): Promise<{
  readonly ok: true;
  readonly garment: GarmentRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
}

export function changeGarmentLifecycle(
  garmentId: string,
  input: {
    readonly lifecycleState: GarmentLifecycleState;
    readonly reason?: string;
    readonly actor?: string;
  }
): Promise<{
  readonly ok: true;
  readonly garment: GarmentRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/lifecycle`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function deleteEmptyGarment(garmentId: string): Promise<{
  readonly ok: true;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}?confirm=true`, {
    method: 'DELETE'
  });
}

export function uploadEvidenceImages(
  garmentId: string,
  params: {
    readonly files: readonly { readonly file: File; readonly viewType: EvidenceViewType }[];
    readonly sourceIdentity: string;
    readonly captureDate: string;
    readonly rightsDeclaration: RightsClearanceState;
    readonly uploadedBy?: string;
  }
): Promise<{
  readonly ok: true;
  readonly evidenceImages: readonly EvidenceImageRecord[];
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  const form = new FormData();
  form.append('viewType', params.files[0]?.viewType ?? 'front');
  form.append('sourceIdentity', params.sourceIdentity);
  form.append('captureDate', params.captureDate || 'unknown');
  form.append('rightsDeclaration', params.rightsDeclaration);
  if (params.uploadedBy) {
    form.append('uploadedBy', params.uploadedBy);
  }
  params.files.forEach((item, idx) => {
    form.append(`viewType_${idx}`, item.viewType);
    form.append('files', item.file, item.file.name);
  });

  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/evidence`, {
    method: 'POST',
    body: form
  });
}

export function updateEvidenceMetadata(
  evidenceId: string,
  patch: {
    readonly viewType?: EvidenceViewType;
    readonly rightsDeclaration?: RightsClearanceState;
    readonly sourceIdentity?: string;
    readonly captureDate?: string;
    readonly actor?: string;
  }
): Promise<{
  readonly ok: true;
  readonly evidence: EvidenceImageRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/evidence/${encodeURIComponent(evidenceId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
}

export function registerTechnicalPattern(
  garmentId: string,
  params: {
    readonly file?: File | null;
    readonly classification: TechnicalPatternClassification;
    readonly sourceFormat: TechnicalPatternFormat;
    readonly originalFileName: string;
    readonly revision: string;
    readonly sourceAttribution: string;
    readonly approvalState: PatternApprovalState;
    readonly approvalDate: string;
    readonly sizeRange: string;
    readonly units: 'cm' | 'mm' | 'in' | 'unknown';
    readonly seamAllowanceMetadata: string;
    readonly grainlineNotchMetadata: string;
    readonly technicalDocumentation: string;
    readonly actor?: string;
  }
): Promise<{
  readonly ok: true;
  readonly pattern: TechnicalPatternRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  if (params.file) {
    const form = new FormData();
    form.append('classification', params.classification);
    form.append('sourceFormat', params.sourceFormat);
    form.append('originalFileName', params.originalFileName || params.file.name);
    form.append('revision', params.revision);
    form.append('sourceAttribution', params.sourceAttribution);
    form.append('approvalState', params.approvalState);
    form.append('approvalDate', params.approvalDate);
    form.append('sizeRange', params.sizeRange);
    form.append('units', params.units);
    form.append('seamAllowanceMetadata', params.seamAllowanceMetadata);
    form.append('grainlineNotchMetadata', params.grainlineNotchMetadata);
    form.append('technicalDocumentation', params.technicalDocumentation);
    if (params.actor) form.append('actor', params.actor);
    form.append('file', params.file, params.file.name);
    return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/patterns`, {
      method: 'POST',
      body: form
    });
  }

  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/patterns`, {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export function saveReviewAssignment(
  garmentId: string,
  input: {
    readonly reviewerAUserId: string | null;
    readonly reviewerBUserId: string | null;
  }
): Promise<{
  readonly ok: true;
  readonly assignment: ReviewAssignmentRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/review-assignment`, {
    method: 'PUT',
    body: JSON.stringify(input)
  });
}

export function saveHumanAnnotation(
  garmentId: string,
  slot: ReviewerSlot,
  input: {
    readonly reviewerName?: string;
    readonly action: 'save-draft' | 'submit' | 'create-revision';
    readonly observations: Readonly<Record<AnnotationFieldKey, AnnotationFieldObservation>>;
    readonly regionMarkers: readonly AnnotationRegionMarker[];
    readonly reviewerComments: string;
  }
): Promise<{
  readonly ok: true;
  readonly annotation: AnnotationRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/annotations/${slot}`, {
    method: 'PUT',
    body: JSON.stringify(input)
  });
}

export function submitAdjudication(
  garmentId: string,
  input: {
    readonly adjudicatorName?: string;
    readonly summaryJustification: string;
    readonly decisions: Readonly<Partial<Record<AnnotationFieldKey, Omit<AdjudicatedFieldDecision, 'fieldKey'>>>>;
  }
): Promise<{
  readonly ok: true;
  readonly adjudication: AdjudicationRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/adjudication`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function saveGraphLayout(input: {
  readonly activePreset: GraphLayoutPreset;
  readonly nodePositions: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  readonly viewport: { readonly x: number; readonly y: number; readonly zoom: number };
}): Promise<{ readonly ok: true; readonly graphLayout: GraphLayoutState }> {
  return requestJson(`${BASE}/graph-layout`, {
    method: 'PUT',
    body: JSON.stringify(input)
  });
}

export function createGraphEdge(input: {
  readonly sourceNodeId: string;
  readonly sourceKind: DatasetGraphNodeKind;
  readonly targetNodeId: string;
  readonly targetKind: DatasetGraphNodeKind;
  readonly targetIsAiReconstruction?: boolean;
  readonly actor?: string;
}): Promise<{
  readonly ok: true;
  readonly edge: GraphCustomEdgeRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/graph-edges`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function deleteGraphEdge(edgeId: string): Promise<{
  readonly ok: true;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/graph-edges/${encodeURIComponent(edgeId)}`, {
    method: 'DELETE'
  });
}

export function updateBenchmarkPartitions(
  partitions: Readonly<Record<string, BenchmarkSplitName>>,
  actor?: string
): Promise<{
  readonly ok: true;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/benchmark/partitions`, {
    method: 'PUT',
    body: JSON.stringify({ partitions, actor })
  });
}

export function createDatasetSnapshot(input: {
  readonly label: string;
  readonly notes?: string;
  readonly actor?: string;
}): Promise<{
  readonly ok: true;
  readonly snapshot: DatasetSnapshotRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/benchmark/snapshots`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export function verifyDatasetDiskIntegrity(): Promise<{
  readonly ok: true;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/integrity/verify`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export function requestGarmentAiSuggestion(garmentId: string): Promise<{
  readonly ok: true;
  readonly suggestion: AiSuggestionRecord;
  readonly workspace: DatasetAtelierWorkspacePayload;
}> {
  return requestJson(`${BASE}/garments/${encodeURIComponent(garmentId)}/ai-suggestions`, {
    method: 'POST',
    body: JSON.stringify({})
  });
}

export function getExportManifestUrl(): string {
  return `${BASE}/export`;
}
