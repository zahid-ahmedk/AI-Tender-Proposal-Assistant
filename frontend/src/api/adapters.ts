/**
 * Pure functions that turn backend responses into the types the screens already use (`types/tender.ts`),
 * and screen edits into backend request bodies. No network, no React: easy to unit test.
 */
import type {
  ChecklistGroup,
  ChecklistItem,
  ChecklistStatus,
  Clarification,
  ClarificationCategory,
  ClarificationStatus,
  ComplianceStatus,
  DocumentClause,
  DocumentSection,
  Milestone,
  MilestoneKind,
  ReferencedDocument,
  RequirementCategory,
  RequirementItem,
  RiskSeverity,
  SignOff,
  SourceFileInfo,
  TenderRecord,
} from '../types/tender';
import type {
  ApiBlock,
  ApiChecklistItem,
  ApiClarification,
  ApiComplianceStatus,
  ApiDeadlines,
  ApiReview,
  ApiDocument,
  ApiReferencedDocument,
  ApiRequirement,
  ApiRequirementUpdate,
  ApiTender,
} from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Backend owner ids are UUIDs. Seed team members ("tm-owner") are not, so they cannot be sent. */
export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

// ---------- status mapping (API_CONTRACT.md section 3) ----------

/** `analysisRunning` keeps "not assessed" showing as processing while a job is still working. */
export function toUiStatus(status: ApiComplianceStatus, analysisRunning = false): ComplianceStatus {
  switch (status) {
    case 'compliant':
      return 'compliant';
    case 'non_compliant':
      return 'high_risk';
    case 'not_assessed':
      return analysisRunning ? 'processing' : 'pending';
    case 'partially_compliant':
    case 'needs_human_review':
    default:
      return 'pending';
  }
}

/** The screens have four statuses, the backend five. "pending" is sent as needs_human_review. */
export function toApiStatus(status: ComplianceStatus): ApiComplianceStatus {
  switch (status) {
    case 'compliant':
      return 'compliant';
    case 'high_risk':
      return 'non_compliant';
    case 'processing':
      return 'not_assessed';
    case 'pending':
    default:
      return 'needs_human_review';
  }
}

const CATEGORIES: readonly RequirementCategory[] = ['Technical', 'Security', 'Legal', 'Commercial'];
const SEVERITIES: readonly RiskSeverity[] = ['Low', 'Medium', 'High'];

function asCategory(value: string): RequirementCategory {
  return (CATEGORIES as readonly string[]).includes(value) ? (value as RequirementCategory) : 'Technical';
}
function asSeverity(value: string): RiskSeverity {
  return (SEVERITIES as readonly string[]).includes(value) ? (value as RiskSeverity) : 'Medium';
}

// ---------- requirements ----------

export function toRequirementItem(r: ApiRequirement, analysisRunning = false): RequirementItem {
  return {
    id: r.id,
    tenderId: r.tenderId,
    clauseRef: r.clauseRef ?? r.reqCode,
    sectionId: topLevelSection(r.sectionRef),
    pageNumber: r.pageNumber,
    title: r.title,
    summary: r.summary,
    category: asCategory(r.category),
    serverStatus: r.status,
    status: toUiStatus(r.status, analysisRunning),
    riskSeverity: asSeverity(r.riskSeverity),
    riskNote: r.riskNote,
    confidence: r.confidence,
    ownerId: r.ownerId ?? '',
    draftResponse: r.draftResponse,
    responseApproved: r.responseApproved,
    statusSetByHuman: r.statusSetByHuman,
    sourceQuote: r.sourceQuote || r.source.sourceText,
    ...(r.aiAssessment
      ? {
          aiAssessment: {
            status: r.aiAssessment.status,
            rationale: r.aiAssessment.rationale ?? '',
            evidence: (r.aiAssessment.evidence ?? []).map((e) => ({
              title: e.title || e.fileName,
              fileName: e.fileName,
              pageNumber: e.pageNumber ?? null,
              sectionRef: e.sectionRef ?? null,
              quote: e.quote,
              validUntil: e.validUntil ?? null,
              expired: !!e.expired,
              expiresBeforeDeadline: !!e.expiresBeforeDeadline,
            })),
          },
        }
      : {}),
  };
}

/**
 * The server only accepts "compliant" for a flagged requirement (needs human review, or non-compliant) together with a
 * comment. Everything else can be changed without one.
 */
export function statusChangeNeedsComment(item: Pick<RequirementItem, 'serverStatus'>, patch: Partial<RequirementItem>): boolean {
  return patch.status === 'compliant' && (item.serverStatus === 'non_compliant' || item.serverStatus === 'needs_human_review');
}

/** Convert a screen-side patch to a backend body. Fields the backend cannot take are dropped (reported in `skipped`). */
export function toRequirementUpdate(
  patch: Partial<RequirementItem>,
  comment?: string
): { body: ApiRequirementUpdate; skipped: string[] } {
  const body: ApiRequirementUpdate = {};
  const skipped: string[] = [];
  if (patch.status !== undefined) body.status = toApiStatus(patch.status);
  if (comment !== undefined) body.comment = comment;
  if (patch.riskSeverity !== undefined) body.riskSeverity = patch.riskSeverity;
  if (patch.riskNote !== undefined) body.riskNote = patch.riskNote;
  if (patch.draftResponse !== undefined) body.draftResponse = patch.draftResponse;
  if (patch.responseApproved !== undefined) body.responseApproved = patch.responseApproved;
  if (patch.ownerId !== undefined) {
    if (patch.ownerId === '') body.ownerId = null;
    else if (isUuid(patch.ownerId)) body.ownerId = patch.ownerId;
    else skipped.push('ownerId');
  }
  return { body, skipped };
}

// ---------- document sections (built from stored blocks) ----------

export const NO_SECTION = 'general';

/**
 * The backend names a block's section after the latest heading, so a long tender has hundreds of them
 * ("4", "4.1", "4.12" ...). The analyzer's section strip works with top-level parts only:
 * "24.5" -> "24", "Appendix F3" -> "Appendix F", "Schedule C" -> "Schedule C".
 */
export function topLevelSection(ref: string | null | undefined): string {
  const value = (ref ?? '').trim();
  if (!value) return NO_SECTION;
  const lettered = /^(appendix|schedule|annex|annexure)\s+([A-Za-z])/i.exec(value);
  if (lettered) return `${lettered[1][0].toUpperCase()}${lettered[1].slice(1).toLowerCase()} ${lettered[2].toUpperCase()}`;
  const numbered = /^(\d+)(?:[.\s)]|$)/.exec(value);
  if (numbered) return numbered[1];
  return value.length > 40 ? value.slice(0, 40) : value;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The backend does not return document sections yet, so the analyzer view's sections are built here from
 * the stored blocks. Section = the block's `sectionRef`; blocks without one go into "General".
 * A clause is linked to a requirement when it is the block the requirement's quote was found in.
 */
export function buildSections(
  blocks: ApiBlock[],
  requirements: ApiRequirement[],
  fileNames: ReadonlyMap<string, string> = new Map()
): DocumentSection[] {
  const byClauseKey = new Map<string, string>();
  for (const r of requirements) {
    if (r.clauseRef) byClauseKey.set(`${r.clauseRef}|${r.pageNumber ?? ''}`, r.id);
  }
  const quotes = requirements
    .map((r) => ({ id: r.id, q: collapse(r.sourceQuote || r.source.sourceText).slice(0, 80) }))
    .filter((q) => q.q.length >= 8);

  const sections = new Map<string, DocumentSection>();
  const pagesOf = new Map<string, Set<number>>();

  for (const b of blocks) {
    const code = topLevelSection(b.sectionRef);
    let section = sections.get(code);
    if (!section) {
      section = { id: code, code: code === NO_SECTION ? '' : code, title: code === NO_SECTION ? 'General' : `Section ${code}`, pageRange: '', clauses: [] };
      sections.set(code, section);
      pagesOf.set(code, new Set());
    }
    // Only the section's own heading names it, not the sub-headings inside it.
    if (b.blockType === 'heading' && b.sectionRef === code && section.title.startsWith('Section ')) {
      section.title = b.text.length > 90 ? `${b.text.slice(0, 87)}…` : b.text;
    }
    if (b.pageNumber !== null) pagesOf.get(code)!.add(b.pageNumber);

    const clauseRef = (typeof b.meta?.clauseRef === 'string' && b.meta.clauseRef) || b.sectionRef || '';
    const text = collapse(b.text);
    const requirementId =
      byClauseKey.get(`${clauseRef}|${b.pageNumber ?? ''}`) ?? quotes.find((q) => text.includes(q.q))?.id;
    const clause: DocumentClause = {
      id: b.id,
      clauseRef: clauseRef || (b.rowNumber !== null ? `${b.sheetName ?? 'Row'} r${b.rowNumber}` : ''),
      pageNumber: b.pageNumber,
      paragraphText: b.text,
      ...(requirementId ? { requirementId } : {}),
    };
    section.clauses.push(clause);
  }

  void fileNames; // reserved: per-file grouping once the analyzer view supports it
  for (const [code, section] of sections) {
    const pages = [...(pagesOf.get(code) ?? [])].sort((a, b) => a - b);
    section.pageRange = pages.length === 0 ? '' : pages.length === 1 ? `p. ${pages[0]}` : `pp. ${pages[0]}–${pages[pages.length - 1]}`;
  }
  return [...sections.values()];
}

// ---------- checklist, clarifications, deadlines ----------

const CHECKLIST_GROUPS: readonly ChecklistGroup[] = ['Forms & Declarations', 'Commercial', 'Technical', 'Company & Qualification'];
const CHECKLIST_STATUSES: readonly ChecklistStatus[] = ['missing', 'in_progress', 'ready', 'not_applicable'];

export function toChecklistItem(c: ApiChecklistItem): ChecklistItem {
  return {
    id: c.id,
    ...(c.catalogId ? { catalogId: c.catalogId } : {}),
    name: c.name,
    group: (CHECKLIST_GROUPS as readonly string[]).includes(c.group) ? (c.group as ChecklistGroup) : 'Company & Qualification',
    source: c.source === 'detected' || c.source === 'manual' ? c.source : 'standard',
    status: (CHECKLIST_STATUSES as readonly string[]).includes(c.status) ? (c.status as ChecklistStatus) : 'missing',
    ownerId: c.ownerId ?? '',
    note: c.note,
    ...(c.mandatory !== null ? { mandatory: c.mandatory } : {}),
    ...(c.evidence
      ? {
          evidence: {
            clauseRef: c.evidence.clauseRef ?? '',
            pageNumber: c.evidence.pageNumber,
            quote: c.evidence.quote ?? '',
            ...(c.evidence.requirementId ? { requirementId: c.evidence.requirementId } : {}),
            mentions: c.evidence.mentions ?? 1,
          },
        }
      : {}),
  };
}

export function toReferencedDocument(d: ApiReferencedDocument): ReferencedDocument {
  return {
    id: d.id,
    label: d.label,
    clauseRef: d.clauseRef ?? '',
    pageNumber: d.pageNumber,
    quote: d.quote,
    ...(d.requirementId ? { requirementId: d.requirementId } : {}),
    missingFromPackage: d.missingFromPackage,
    resolved: d.resolved,
  };
}

const CLARIFICATION_STATUSES: readonly ClarificationStatus[] = ['draft', 'submitted', 'answered', 'closed'];
const CLARIFICATION_CATEGORIES: readonly ClarificationCategory[] = ['Technical', 'Security', 'Legal', 'Commercial', 'General'];

export function toClarification(c: ApiClarification): Clarification {
  return {
    id: c.id,
    ref: c.ref,
    question: c.question,
    category: (CLARIFICATION_CATEGORIES as readonly string[]).includes(c.category) ? (c.category as ClarificationCategory) : 'General',
    priority: asSeverity(c.priority),
    status: (CLARIFICATION_STATUSES as readonly string[]).includes(c.status) ? (c.status as ClarificationStatus) : 'draft',
    ownerId: c.ownerId ?? '',
    ...(c.clauseRef ? { clauseRef: c.clauseRef } : {}),
    ...(c.pageNumber !== null ? { pageNumber: c.pageNumber } : {}),
    ...(c.requirementId ? { requirementId: c.requirementId } : {}),
    createdAt: c.createdAt,
    ...(c.submittedAt ? { submittedAt: c.submittedAt } : {}),
    ...(c.answeredAt ? { answeredAt: c.answeredAt } : {}),
    response: c.response,
  };
}

const MILESTONE_KINDS: readonly MilestoneKind[] = ['clarification_cutoff', 'site_visit', 'bid_decision', 'internal_review', 'addendum', 'custom'];

export function toMilestones(d: ApiDeadlines): Milestone[] {
  return d.items.map((m) => ({
    id: m.id,
    kind: (MILESTONE_KINDS as readonly string[]).includes(m.kind) ? (m.kind as MilestoneKind) : 'custom',
    label: m.label,
    date: m.date,
    done: m.done,
    source: m.source === 'manual' ? 'manual' : 'detected',
    ...(m.clauseRef ? { clauseRef: m.clauseRef } : {}),
    ...(m.pageNumber !== null ? { pageNumber: m.pageNumber } : {}),
  }));
}

/**
 * Until login exists the server records sign-offs against the stub user (often no user at all), and the only
 * person on the team list is the workspace admin. Step 3 (login and users) replaces this with the real reviewer.
 */
export const STUB_REVIEWER_ID = 'tm-owner';

/** The current sign-off, if any. Only a completed sign_off record counts. */
export function toSignOff(reviews: ApiReview[]): SignOff | undefined {
  const done = reviews.filter((r) => r.kind === 'sign_off' && r.status === 'done');
  if (done.length === 0) return undefined;
  const latest = done.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
  return {
    reviewerId: latest.assigneeId ?? STUB_REVIEWER_ID,
    signedAt: latest.createdAt.slice(0, 10),
    note: latest.note,
    openItems: latest.openItems ?? 0,
  };
}

// ---------- tender ----------

export function toSourceFileInfo(d: ApiDocument): SourceFileInfo {
  return { name: d.name, kind: d.kind, size: d.size, pages: d.pages };
}

export interface TenderParts {
  tender: ApiTender;
  documents: ApiDocument[];
  requirements: ApiRequirement[];
  sections: DocumentSection[];
  checklist: ApiChecklistItem[];
  referencedDocuments: ApiReferencedDocument[];
  clarifications: ApiClarification[];
  deadlines: ApiDeadlines;
  reviews?: ApiReview[];
}

export function toTenderRecord(p: TenderParts): TenderRecord {
  const analysisRunning = p.tender.stage === 'extracting';
  const liveDocs = p.documents.filter((d) => d.processingStatus !== 'failed');
  return {
    id: p.tender.id,
    refNumber: p.tender.refNumber ?? '',
    title: p.tender.title,
    issuingAuthority: p.tender.issuingAuthority,
    sector: p.tender.sector,
    contractValue: p.tender.contractValue ?? 0,
    currency: p.tender.currency,
    deadlineDate: p.tender.deadlineDate ?? p.deadlines.submission?.date ?? '',
    pageCount: p.tender.pageCount,
    uploadedAt: p.tender.uploadedAt,
    leadOwnerId: p.tender.leadOwnerId ?? '',
    winProbability: p.tender.winProbability,
    executiveSummary: p.tender.executiveSummary,
    sections: p.sections,
    requirements: p.requirements.map((r) => toRequirementItem(r, analysisRunning)),
    sourceFiles: liveDocs.map((d) => d.name),
    sourceFileInfo: liveDocs.map(toSourceFileInfo),
    checklist: p.checklist.map(toChecklistItem),
    referencedDocuments: p.referencedDocuments.map(toReferencedDocument),
    clarifications: p.clarifications.map(toClarification),
    milestones: toMilestones(p.deadlines),
    ...(p.reviews && toSignOff(p.reviews) ? { signOff: toSignOff(p.reviews) } : {}),
  };
}
