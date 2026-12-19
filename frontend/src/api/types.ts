/** Shapes returned by the backend (docs/API_CONTRACT.md). Kept separate from `types/tender.ts`, which the screens use. */

export type ApiStage = 'extracting' | 'in_review' | 'high_risk' | 'ready_to_submit';

export type ApiComplianceStatus =
  | 'compliant'
  | 'partially_compliant'
  | 'non_compliant'
  | 'not_assessed'
  | 'needs_human_review';

export interface ApiList<T> {
  items: T[];
  total: number;
}

export interface ApiTender {
  id: string;
  refNumber: string | null;
  title: string;
  issuingAuthority: string;
  sector: string;
  contractValue: number | null;
  currency: string;
  deadlineDate: string | null;
  pageCount: number | null;
  uploadedAt: string;
  leadOwnerId: string | null;
  winProbability: number | null;
  executiveSummary: string;
  stage: ApiStage;
  submissionMethod: string | null;
  contactDetails: { name: string | null; email: string | null; phone: string | null } | null;
  counts: { documents: number; requirements: number; openChecklist: number; openClarifications: number };
}

export interface ApiTenderCreate {
  title: string;
  issuingAuthority: string;
  sector: string;
  refNumber?: string;
  contractValue?: number;
  currency?: string;
  deadlineDate?: string;
}

export interface ApiDocument {
  id: string;
  tenderId: string;
  name: string;
  kind: 'pdf' | 'docx' | 'xlsx';
  size: number;
  pages: number | null;
  processingStatus: 'uploaded' | 'extracting' | 'extracted' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  warnings: string[];
  blockCount: number;
  uploadedAt: string;
}

export interface ApiUploadResult {
  fileName: string;
  status: 'accepted' | 'rejected';
  document?: ApiDocument;
  error?: { code: string; message: string };
}

export interface ApiBlock {
  id: string;
  blockIndex: number;
  blockType: 'heading' | 'paragraph' | 'table_row' | 'sheet_row';
  pageNumber: number | null;
  sectionRef: string | null;
  sheetName: string | null;
  rowNumber: number | null;
  text: string;
  meta: { clauseRef?: string } & Record<string, unknown>;
}

export interface ApiSourceRef {
  documentId: string | null;
  fileName: string | null;
  pageNumber: number | null;
  sectionRef: string | null;
  clauseRef: string | null;
  sourceText: string;
}

export interface ApiAiEvidence {
  documentId: string;
  fileName: string;
  title: string;
  pageNumber: number | null;
  sectionRef: string | null;
  quote: string;
  validUntil: string | null;
  expired: boolean;
  expiresBeforeDeadline: boolean;
}

export interface ApiAiAssessment {
  status: ApiComplianceStatus;
  confidence: number | null;
  rationale: string;
  evidence: ApiAiEvidence[];
}

export interface ApiRequirement {
  id: string;
  reqCode: string;
  tenderId: string;
  title: string;
  summary: string;
  category: string;
  obligation: 'mandatory' | 'optional' | 'unclear';
  clauseRef: string | null;
  sectionRef: string | null;
  pageNumber: number | null;
  source: ApiSourceRef;
  sourceQuote: string;
  sourceRemoved: boolean;
  status: ApiComplianceStatus;
  riskSeverity: string;
  riskNote: string;
  confidence: number | null;
  ownerId: string | null;
  draftResponse: string;
  responseApproved: boolean;
  statusSetByHuman: boolean;
  aiAssessment?: ApiAiAssessment;
}

export interface ApiRequirementUpdate {
  status?: ApiComplianceStatus;
  comment?: string;
  riskSeverity?: string;
  riskNote?: string;
  ownerId?: string | null;
  draftResponse?: string;
  responseApproved?: boolean;
}

export interface ApiChecklistItem {
  id: string;
  catalogId: string | null;
  name: string;
  group: string;
  source: string;
  status: string;
  ownerId: string | null;
  note: string;
  mandatory: boolean | null;
  evidence: {
    clauseRef: string | null;
    pageNumber: number | null;
    quote: string | null;
    requirementId: string | null;
    mentions: number | null;
  } | null;
}

export interface ApiReferencedDocument {
  id: string;
  label: string;
  clauseRef: string | null;
  pageNumber: number | null;
  quote: string;
  requirementId: string | null;
  missingFromPackage: boolean;
  resolved: boolean;
  availability: string;
  reviewStatus: string;
}

export interface ApiChecklistItemUpdate {
  status?: string;
  ownerId?: string | null;
  note?: string;
}

export interface ApiClarification {
  id: string;
  ref: string;
  question: string;
  category: string;
  priority: string;
  status: string;
  kind: string;
  ownerId: string | null;
  clauseRef: string | null;
  pageNumber: number | null;
  requirementId: string | null;
  createdAt: string;
  submittedAt: string | null;
  answeredAt: string | null;
  response: string;
  createdByAi: boolean;
}

export interface ApiClarificationCreate {
  question: string;
  category?: string;
  priority?: string;
  clauseRef?: string;
  pageNumber?: number;
  requirementId?: string;
  ownerId?: string;
}

export interface ApiClarificationUpdate {
  question?: string;
  category?: string;
  priority?: string;
  status?: string;
  ownerId?: string | null;
  response?: string;
}

export interface ApiMilestoneCreate {
  kind: string;
  label: string;
  date: string;
}

export interface ApiMilestoneUpdate {
  label?: string;
  date?: string;
  done?: boolean;
}

export interface ApiReview {
  id: string;
  kind: 'review' | 'sign_off';
  assigneeId: string | null;
  status: string;
  note: string;
  openItems: number | null;
  createdAt: string;
}

export interface ApiMilestone {
  id: string;
  kind: string;
  label: string;
  date: string;
  done: boolean;
  source: string;
  clauseRef: string | null;
  pageNumber: number | null;
}

export interface ApiDeadlines {
  submission: { date: string; label: string } | null;
  items: ApiMilestone[];
}

export interface ApiAnalysisJob {
  id: string;
  tenderId: string;
  kind?: 'extraction' | 'assessment';
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  errorCode: string | null;
  errorMessage: string | null;
  provider: string | null;
  model: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ApiAnalysis {
  jobId: string;
  finishedAt: string;
  provider: string;
  model: string;
  metadata: { title?: string | null; refNumber?: string | null; submissionDeadline?: string | null };
  scope: { overview?: string; scopeOfWork?: string };
  stats: { requirementsSaved: number; droppedUnverified: number; droppedInvalid: number };
  warnings: string[];
}

export type ApiEvidenceType = 'certificate' | 'policy' | 'past_project' | 'financial' | 'insurance' | 'cv' | 'other';

export interface ApiEvidence {
  id: string;
  title: string;
  evidenceType: ApiEvidenceType;
  fileName: string;
  kind: 'pdf' | 'docx' | 'xlsx';
  size: number;
  pages: number | null;
  processingStatus: 'uploaded' | 'extracting' | 'extracted' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  warnings: string[];
  blockCount: number;
  validUntil: string | null;
  expired: boolean;
  notes: string;
  uploadedAt: string;
}

export interface ApiEvidenceUpdate {
  title?: string;
  evidenceType?: ApiEvidenceType;
  validUntil?: string | null;
  notes?: string;
}

export interface ApiAssessmentSummary {
  jobId: string;
  finishedAt: string;
  provider: string;
  model: string;
  evidenceDocuments: number;
  warnings: string[];
  stats: {
    assessed: number;
    noEvidenceFound: number;
    keptHumanDecision: number;
    droppedUnverified: number;
    droppedInvalid: number;
    byStatus: Record<string, number>;
  };
}
