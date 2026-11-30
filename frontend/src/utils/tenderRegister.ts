import type {
  ChecklistItem,
  ReferencedDocument,
  SourceFileInfo,
  TeamMember,
  TenderRecord,
} from '../types/tender';
import { fileMatchesReference } from './documentChecklist';
import { escapeCsvCell, todayIso } from './tenderMetrics';
import { getClarificationSummary } from './clarifications';
import { getTenderStats } from './tenderMetrics';

export interface RegisterRow {
  name: string;
  kind: SourceFileInfo['kind'] | 'unknown';
  size: number | null;
  pages: number | null;
  /** Referenced documents (Appendix C ...) that this file satisfies. */
  covers: string[];
}

function kindOf(name: string): RegisterRow['kind'] {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'pdf' || ext === 'docx' || ext === 'xlsx' ? ext : 'unknown';
}

/** The uploaded files, with the referenced appendices each one covers. */
export function buildDocumentRegister(tender: TenderRecord): RegisterRow[] {
  const info: SourceFileInfo[] | undefined = tender.sourceFileInfo;
  const names = info?.map((f) => f.name) ?? tender.sourceFiles ?? [];
  const refs = tender.referencedDocuments ?? [];

  return names.map((name) => {
    const meta = info?.find((f) => f.name === name);
    return {
      name,
      kind: meta?.kind ?? kindOf(name),
      size: meta?.size ?? null,
      pages: meta?.pages ?? null,
      covers: refs.filter((r) => fileMatchesReference(r.label, name)).map((r) => r.label),
    };
  });
}

export interface MissingRow {
  id: string;
  type: 'Required document' | 'Referenced in tender';
  name: string;
  status: string;
  mandatory: boolean;
  ownerId: string;
  clauseRef?: string;
  pageNumber?: number | null;
  requirementId?: string;
  note: string;
}

const CHECKLIST_STATUS_LABEL: Record<ChecklistItem['status'], string> = {
  missing: 'Missing',
  in_progress: 'In preparation',
  ready: 'Ready',
  not_applicable: 'Not applicable',
};

/** Everything still outstanding: checklist items not ready, plus referenced documents nobody has confirmed. */
export function buildMissingRegister(tender: TenderRecord): MissingRow[] {
  const docs: MissingRow[] = (tender.checklist ?? [])
    .filter((i) => i.status === 'missing' || i.status === 'in_progress')
    .map((i) => ({
      id: i.id,
      type: 'Required document',
      name: i.name,
      status: CHECKLIST_STATUS_LABEL[i.status],
      mandatory: i.mandatory === true,
      ownerId: i.ownerId,
      clauseRef: i.evidence?.clauseRef,
      pageNumber: i.evidence?.pageNumber,
      requirementId: i.evidence?.requirementId,
      note: i.note,
    }));

  const refs: MissingRow[] = (tender.referencedDocuments ?? [])
    .filter((r: ReferencedDocument) => r.missingFromPackage && !r.resolved)
    .map((r) => ({
      id: r.id,
      type: 'Referenced in tender',
      name: r.label,
      status: 'Not in package',
      mandatory: false,
      ownerId: '',
      clauseRef: r.clauseRef,
      pageNumber: r.pageNumber,
      requirementId: r.requirementId,
      note: '',
    }));

  // Mandatory first, then by name.
  return [...docs, ...refs].sort(
    (a, b) => Number(b.mandatory) - Number(a.mandatory) || a.name.localeCompare(b.name)
  );
}

export function buildMissingRegisterCsv(
  tender: Pick<TenderRecord, 'refNumber' | 'title'>,
  rows: MissingRow[],
  ownerName: (id: string) => string
): string {
  const headers = [
    'Tender Ref',
    'Tender Name',
    'Type',
    'Document',
    'Status',
    'Mandatory',
    'Owner',
    'Clause Ref',
    'Page',
    'Note',
  ];
  const lines = rows.map((r) =>
    [
      tender.refNumber,
      tender.title,
      r.type,
      r.name,
      r.status,
      r.mandatory ? 'Yes' : 'No',
      r.ownerId ? ownerName(r.ownerId) : '',
      r.clauseRef ?? '',
      r.pageNumber ?? '',
      r.note,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.map(escapeCsvCell).join(','), ...lines].join('\n');
}

export interface Blocker {
  key: string;
  label: string;
  count: number;
}

/** Open items a reviewer should know about before releasing the bid. Only non-zero entries are returned. */
export function getSubmissionBlockers(tender: TenderRecord): Blocker[] {
  const missing = buildMissingRegister(tender);
  const stats = getTenderStats(tender);
  const clar = getClarificationSummary(tender.clarifications ?? []);

  const all: Blocker[] = [
    {
      key: 'mandatory_docs',
      label: 'Mandatory documents not ready',
      count: missing.filter((m) => m.type === 'Required document' && m.mandatory).length,
    },
    {
      key: 'other_docs',
      label: 'Other documents not ready',
      count: missing.filter((m) => m.type === 'Required document' && !m.mandatory).length,
    },
    {
      key: 'references',
      label: 'Referenced documents not in the package',
      count: missing.filter((m) => m.type === 'Referenced in tender').length,
    },
    { key: 'high_risk', label: 'High-risk clauses', count: stats.highRiskCount },
    { key: 'pending', label: 'Clauses not yet reviewed', count: stats.pendingCount },
    { key: 'unsent', label: 'Clarifications not yet sent', count: clar.draft },
    { key: 'unanswered', label: 'Clarifications awaiting an answer', count: clar.awaitingAnswer },
  ];
  return all.filter((b) => b.count > 0);
}

export function totalBlockers(blockers: Blocker[]): number {
  return blockers.reduce((sum, b) => sum + b.count, 0);
}

export function signOffTender(
  tender: TenderRecord,
  input: { reviewerId: string; note: string },
  today: string = todayIso()
): { ok: true; signOff: NonNullable<TenderRecord['signOff']> } | { ok: false; error: string } {
  if (!input.reviewerId) return { ok: false, error: 'Choose the reviewer who is signing off.' };
  const open = totalBlockers(getSubmissionBlockers(tender));
  if (open > 0 && !input.note.trim()) {
    return { ok: false, error: 'Add a note explaining why the bid is released with open items.' };
  }
  return {
    ok: true,
    signOff: {
      reviewerId: input.reviewerId,
      signedAt: today,
      note: input.note.trim(),
      openItems: open,
    },
  };
}

export function reviewerName(members: TeamMember[], id: string): string {
  return members.find((m) => m.id === id)?.name ?? 'Unknown reviewer';
}
