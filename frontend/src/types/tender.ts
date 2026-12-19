export type AppView =
  | 'overview'
  | 'analyzer'
  | 'matrix'
  | 'library'
  | 'team'
  | 'checklist'
  | 'clarifications'
  | 'deadlines'
  | 'register'
  | 'evidence';

export type ComplianceStatus =
  | 'compliant'
  | 'pending'
  | 'high_risk'
  | 'processing';

export type RequirementCategory =
  | 'Technical'
  | 'Security'
  | 'Legal'
  | 'Commercial';

export type RiskSeverity = 'Low' | 'Medium' | 'High';

export type TenderStage =
  | 'In Review'
  | 'High Risk'
  | 'Ready to Submit'
  | 'Extracting';

export interface DocumentClause {
  id: string;
  clauseRef: string;
  /** Real page from the source PDF; null when the source has no pages (DOCX/XLSX). */
  pageNumber: number | null;
  paragraphText: string;
  requirementId?: string;
}

export interface DocumentSection {
  id: string;
  code: string;
  title: string;
  pageRange: string;
  clauses: DocumentClause[];
}

/** A passage of the company's own evidence that the AI cited for a requirement. */
export interface AiEvidenceItem {
  title: string;
  fileName: string;
  pageNumber: number | null;
  sectionRef: string | null;
  quote: string;
  validUntil: string | null;
  expired: boolean;
  expiresBeforeDeadline: boolean;
}

/** The AI's read-only suggestion (API mode). The status the team works with is `status`, not this. */
export interface AiAssessmentInfo {
  status: 'compliant' | 'partially_compliant' | 'non_compliant' | 'not_assessed' | 'needs_human_review';
  rationale: string;
  evidence: AiEvidenceItem[];
}

export interface RequirementItem {
  id: string;
  /** Backend status exactly as the server holds it (API mode only). The four screen statuses are a simplification of it. */
  serverStatus?: string;
  tenderId: string;
  clauseRef: string;
  sectionId: string;
  pageNumber: number | null;
  title: string;
  summary: string;
  category: RequirementCategory;
  status: ComplianceStatus;
  riskSeverity: RiskSeverity;
  riskNote: string;
  /** Model confidence 0-100. null = not scored (no model has assessed this yet). */
  confidence: number | null;
  ownerId: string;
  draftResponse: string;
  responseApproved: boolean;
  /** True once a person has set the status. Automated rescans must never overwrite it. */
  statusSetByHuman?: boolean;
  sourceQuote: string;
  aiAssessment?: AiAssessmentInfo;
}

export type ChecklistStatus = 'missing' | 'in_progress' | 'ready' | 'not_applicable';

export type ChecklistGroup =
  | 'Forms & Declarations'
  | 'Commercial'
  | 'Technical'
  | 'Company & Qualification';

export interface ChecklistEvidence {
  clauseRef: string;
  pageNumber: number | null;
  /** Short excerpt around the match. */
  quote: string;
  /** Requirement created from the clause, so the UI can jump to it. */
  requirementId?: string;
  /** Number of clauses that mention this document. */
  mentions: number;
}

/** One document the bid package needs. */
export interface ChecklistItem {
  id: string;
  /** Stable id of the built-in catalogue entry; absent for manual items. */
  catalogId?: string;
  name: string;
  group: ChecklistGroup;
  /** detected = found in the tender text; standard = usual for construction bids, not found in text; manual = added by a person. */
  source: 'detected' | 'standard' | 'manual';
  status: ChecklistStatus;
  ownerId: string;
  /** Free text, e.g. where the prepared document is kept. No files are stored. */
  note: string;
  evidence?: ChecklistEvidence;
  /** True when the tender wording makes this document compulsory ("shall submit", "must include", "disqualified"). Absent when the text does not say. */
  mandatory?: boolean;
}

/** An appendix/schedule/addendum the tender refers to. */
export interface ReferencedDocument {
  id: string;
  /** Display label, e.g. "Appendix C". */
  label: string;
  clauseRef: string;
  pageNumber: number | null;
  quote: string;
  requirementId?: string;
  /** True when no uploaded file name or heading matches the reference. */
  missingFromPackage: boolean;
  /** A person confirmed they have it (or it is not needed). */
  resolved: boolean;
}

export type ClarificationStatus = 'draft' | 'submitted' | 'answered' | 'closed';

export type ClarificationCategory = RequirementCategory | 'General';

/** A question to the client (a pre-tender clarification, "PTC"). */
export interface Clarification {
  id: string;
  /** Running number inside the tender, e.g. "CL-003". */
  ref: string;
  question: string;
  category: ClarificationCategory;
  priority: RiskSeverity;
  status: ClarificationStatus;
  ownerId: string;
  clauseRef?: string;
  pageNumber?: number | null;
  requirementId?: string;
  createdAt: string; // ISO date
  submittedAt?: string;
  answeredAt?: string;
  /** The client's answer. */
  response: string;
}

export type MilestoneKind =
  | 'clarification_cutoff'
  | 'site_visit'
  | 'bid_decision'
  | 'internal_review'
  | 'addendum'
  | 'custom';

/** A dated step on the way to submission. The submission deadline itself is TenderRecord.deadlineDate. */
export interface Milestone {
  id: string;
  kind: MilestoneKind;
  label: string;
  date: string; // ISO YYYY-MM-DD
  done: boolean;
  source: 'detected' | 'manual';
  clauseRef?: string;
  pageNumber?: number | null;
}

/** One uploaded file of the tender package. */
export interface SourceFileInfo {
  name: string;
  kind: 'pdf' | 'docx' | 'xlsx';
  size: number;
  /** null for DOCX/XLSX, which have no fixed pages. */
  pages: number | null;
}

/** Final human review before the bid is released. */
export interface SignOff {
  reviewerId: string;
  signedAt: string; // ISO date
  /** Required when the tender was signed off with open items. */
  note: string;
  openItems: number;
}

export interface TenderRecord {
  id: string;
  refNumber: string;
  title: string;
  issuingAuthority: string;
  sector: string;
  contractValue: number;
  currency: string;
  deadlineDate: string; // ISO YYYY-MM-DD
  pageCount: number | null;
  uploadedAt: string;
  leadOwnerId: string;
  /** null = not estimated. Never invent a value. */
  winProbability: number | null;
  executiveSummary: string;
  sections: DocumentSection[];
  requirements: RequirementItem[];
  /** Names of the files in the uploaded package. Absent on tenders saved before this was tracked. */
  sourceFiles?: string[];
  /** Absent on tenders saved before the checklist existed. */
  checklist?: ChecklistItem[];
  referencedDocuments?: ReferencedDocument[];
  /** Absent on tenders saved before clarifications existed. */
  clarifications?: Clarification[];
  /** Absent on tenders saved before deadline tracking existed. */
  milestones?: Milestone[];
  /** Absent on tenders saved before the document register existed. */
  sourceFileInfo?: SourceFileInfo[];
  signOff?: SignOff;
}

export interface AnswerLibraryEntry {
  id: string;
  title: string;
  category: RequirementCategory;
  tags: string[];
  body: string;
  ownerId: string;
  lastVerified: string;
  usageCount: number;
}

export interface RiskDetectionRule {
  id: string;
  name: string;
  category: RequirementCategory;
  severity: RiskSeverity;
  keywords: string[];
  guidance: string;
  enabled: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  /** Only the demo team has departments; people from the server do not. */
  department?: 'Bid Management' | 'Legal & Contracts' | 'Security & Architecture' | 'Commercial Finance';
  initials: string;
  email: string;
}

/** One extracted paragraph/row with its real source location. */
export interface SourceBlock {
  text: string;
  page: number | null;
}

export interface UploadRfpInput {
  title: string;
  issuingAuthority: string;
  sector: string;
  contractValue: string;
  deadlineDate: string;
  /** Names of the uploaded PDF/DOCX/XLSX files that make up the tender package. */
  sourceFiles: string[];
  /** Type, size and pages of each uploaded file, for the document register. */
  sourceFileInfo?: SourceFileInfo[];
  /** The original uploaded files. Sent to the backend when API mode is on. */
  files?: File[];
  /** Text extracted from all source files, clauses separated by blank lines. */
  rawText: string;
  /** Page-aware blocks from the parser. Preferred over rawText when present. */
  blocks?: SourceBlock[];
  /** Total pages when every source file reports a page count. */
  pageCount?: number | null;
}

export interface FormValidationResult<T extends string = string> {
  valid: boolean;
  errors: Partial<Record<T, string>>;
}
