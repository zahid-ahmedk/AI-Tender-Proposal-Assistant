import { request } from './client';
import type {
  ApiAnalysis,
  ApiAnalysisJob,
  ApiAssessmentSummary,
  ApiEvidence,
  ApiEvidenceType,
  ApiEvidenceUpdate,
  ApiBlock,
  ApiChecklistItem,
  ApiChecklistItemUpdate,
  ApiClarification,
  ApiClarificationCreate,
  ApiClarificationUpdate,
  ApiDeadlines,
  ApiMilestone,
  ApiMilestoneCreate,
  ApiMilestoneUpdate,
  ApiReview,
  ApiDocument,
  ApiList,
  ApiReferencedDocument,
  ApiRequirement,
  ApiRequirementUpdate,
  ApiTender,
  ApiTenderCreate,
  ApiUploadResult,
} from './types';

export const tendersApi = {
  list: () => request<ApiList<ApiTender>>('/tenders', { query: { limit: 200 } }),
  get: (id: string) => request<ApiTender>(`/tenders/${id}`),
  create: (body: ApiTenderCreate) => request<ApiTender>('/tenders', { method: 'POST', body }),
  /** Soft delete on the server; its files and extracted text are wiped. 409 while an analysis or file read is running. */
  remove: (id: string) => request<void>(`/tenders/${id}`, { method: 'DELETE' }),
  update: (id: string, body: Partial<ApiTenderCreate> & { stage?: string; leadOwnerId?: string | null }) =>
    request<ApiTender>(`/tenders/${id}`, { method: 'PATCH', body }),
};

export const documentsApi = {
  list: (tenderId: string) => request<ApiList<ApiDocument>>(`/tenders/${tenderId}/documents`, { query: { limit: 100 } }),
  upload: (tenderId: string, files: File[]) => {
    const formData = new FormData();
    for (const file of files) formData.append('files', file, file.name);
    return request<{ results: ApiUploadResult[] }>(`/tenders/${tenderId}/documents`, { method: 'POST', formData });
  },
  remove: (documentId: string) => request<void>(`/documents/${documentId}`, { method: 'DELETE' }),
  /** One page of extracted blocks. Use `allBlocks` to read a whole file. */
  blocks: (tenderId: string, documentId: string, offset: number, limit = 200) =>
    request<ApiList<ApiBlock>>(`/tenders/${tenderId}/documents/${documentId}/blocks`, { query: { limit, offset } }),
};

export const analysisApi = {
  start: (tenderId: string) =>
    request<{ jobId: string; status: string; stage: string; progress: number }>(`/tenders/${tenderId}/analyze`, {
      method: 'POST',
      body: { mode: 'full' },
    }),
  job: (jobId: string) => request<ApiAnalysisJob>(`/analysis-jobs/${jobId}`),
  latest: (tenderId: string) => request<ApiAnalysis>(`/tenders/${tenderId}/analysis`),
};

export const requirementsApi = {
  list: (tenderId: string, offset = 0, limit = 200) =>
    request<ApiList<ApiRequirement>>(`/tenders/${tenderId}/requirements`, { query: { limit, offset } }),
  update: (id: string, body: ApiRequirementUpdate) => request<ApiRequirement>(`/requirements/${id}`, { method: 'PATCH', body }),
};

export const checklistApi = {
  create: (tenderId: string, body: { name: string; group: string }) =>
    request<ApiChecklistItem>(`/tenders/${tenderId}/checklist`, { method: 'POST', body }),
  update: (id: string, body: ApiChecklistItemUpdate) =>
    request<ApiChecklistItem>(`/checklist-items/${id}`, { method: 'PATCH', body }),
  /** Only items added by hand can be removed (409 otherwise). */
  remove: (id: string) => request<void>(`/checklist-items/${id}`, { method: 'DELETE' }),
  updateReference: (id: string, body: { resolved: boolean }) =>
    request<ApiReferencedDocument>(`/missing-documents/${id}`, { method: 'PATCH', body }),
};

export const workflowApi = {
  checklist: (tenderId: string) =>
    request<{ items: ApiChecklistItem[]; referencedDocuments: ApiReferencedDocument[] }>(`/tenders/${tenderId}/checklist`),
  clarifications: (tenderId: string) => request<ApiList<ApiClarification>>(`/tenders/${tenderId}/clarifications`),
  createClarification: (tenderId: string, body: ApiClarificationCreate) =>
    request<ApiClarification>(`/tenders/${tenderId}/clarifications`, { method: 'POST', body }),
  deadlines: (tenderId: string) => request<ApiDeadlines>(`/tenders/${tenderId}/deadlines`),
  reviews: (tenderId: string) => request<ApiList<ApiReview>>(`/tenders/${tenderId}/reviews`),
};

export const clarificationsApi = {
  update: (id: string, body: ApiClarificationUpdate) =>
    request<ApiClarification>(`/clarifications/${id}`, { method: 'PATCH', body }),
  /** Only drafts can be deleted (409 otherwise): a question already sent to the client is closed instead. */
  remove: (id: string) => request<void>(`/clarifications/${id}`, { method: 'DELETE' }),
};

export const deadlinesApi = {
  create: (tenderId: string, body: ApiMilestoneCreate) =>
    request<ApiMilestone>(`/tenders/${tenderId}/deadlines`, { method: 'POST', body }),
  update: (id: string, body: ApiMilestoneUpdate) => request<ApiMilestone>(`/deadlines/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => request<void>(`/deadlines/${id}`, { method: 'DELETE' }),
};

export const signOffApi = {
  create: (tenderId: string, body: { note: string; openItems: number }) =>
    request<ApiReview>(`/tenders/${tenderId}/reviews/sign-off`, { method: 'POST', body }),
  revoke: (tenderId: string) => request<void>(`/tenders/${tenderId}/reviews/sign-off`, { method: 'DELETE' }),
};

export const evidenceApi = {
  list: () => request<ApiList<ApiEvidence>>('/evidence'),
  /** One file per call. Reading the text happens in the background, so poll `list` for the status. */
  upload: (file: File, meta: { title?: string; evidenceType: ApiEvidenceType; validUntil?: string; notes?: string }) => {
    const formData = new FormData();
    formData.append('file', file, file.name);
    if (meta.title?.trim()) formData.append('title', meta.title.trim());
    formData.append('evidenceType', meta.evidenceType);
    if (meta.validUntil) formData.append('validUntil', meta.validUntil);
    if (meta.notes?.trim()) formData.append('notes', meta.notes.trim());
    return request<ApiEvidence>('/evidence', { method: 'POST', formData });
  },
  update: (id: string, body: ApiEvidenceUpdate) => request<ApiEvidence>(`/evidence/${id}`, { method: 'PATCH', body }),
  /** The stored file and its extracted text are removed. */
  remove: (id: string) => request<void>(`/evidence/${id}`, { method: 'DELETE' }),
};

export const assessmentApi = {
  start: (tenderId: string) =>
    request<{ jobId: string; status: string; stage: string; progress: number }>(`/tenders/${tenderId}/assess`, { method: 'POST' }),
  latest: (tenderId: string) => request<ApiAssessmentSummary>(`/tenders/${tenderId}/assessment`),
};
