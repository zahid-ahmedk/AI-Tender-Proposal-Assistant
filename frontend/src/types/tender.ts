export type AppView =
  | 'overview'
  | 'analyzer'
  | 'matrix'
  | 'library'
  | 'team'
  | 'checklist';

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

export interface RequirementItem {
  id: string;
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
  department: 'Bid Management' | 'Legal & Contracts' | 'Security & Architecture' | 'Commercial Finance';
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
