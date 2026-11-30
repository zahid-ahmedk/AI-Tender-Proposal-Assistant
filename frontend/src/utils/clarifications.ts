import type {
  Clarification,
  ClarificationCategory,
  ClarificationStatus,
  RequirementItem,
  RiskSeverity,
  TenderRecord,
} from '../types/tender';
import { escapeCsvCell, todayIso } from './tenderMetrics';

export { todayIso };

export const CLARIFICATION_STATUSES: Array<{ value: ClarificationStatus; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'answered', label: 'Answered' },
  { value: 'closed', label: 'Closed' },
];

export const CLARIFICATION_CATEGORIES: ClarificationCategory[] = [
  'Technical',
  'Commercial',
  'Legal',
  'Security',
  'General',
];

/** Next running reference for a tender: CL-001, CL-002 ... never reuses a number. */
export function nextClarificationRef(existing: Clarification[]): string {
  const highest = existing.reduce((max, c) => {
    const n = Number(/^CL-(\d+)$/.exec(c.ref)?.[1] ?? 0);
    return n > max ? n : max;
  }, 0);
  return `CL-${String(highest + 1).padStart(3, '0')}`;
}

export function createClarification(
  existing: Clarification[],
  input: {
    question: string;
    category?: ClarificationCategory;
    priority?: RiskSeverity;
    ownerId?: string;
    clauseRef?: string;
    pageNumber?: number | null;
    requirementId?: string;
  },
  today: string = todayIso()
): Clarification {
  const ref = nextClarificationRef(existing);
  return {
    id: `clar-${ref.toLowerCase()}-${Date.now().toString(36)}`,
    ref,
    question: input.question.trim(),
    category: input.category ?? 'General',
    priority: input.priority ?? 'Medium',
    status: 'draft',
    ownerId: input.ownerId ?? '',
    clauseRef: input.clauseRef,
    pageNumber: input.pageNumber,
    requirementId: input.requirementId,
    createdAt: today,
    response: '',
  };
}

/** Changes status and stamps the matching date. Moving back clears later dates. */
export function setClarificationStatus(
  clarification: Clarification,
  status: ClarificationStatus,
  today: string = todayIso()
): Clarification {
  const next: Clarification = { ...clarification, status };
  if (status === 'draft') {
    next.submittedAt = undefined;
    next.answeredAt = undefined;
  } else if (status === 'submitted') {
    next.submittedAt = clarification.submittedAt ?? today;
    next.answeredAt = undefined;
  } else {
    next.submittedAt = clarification.submittedAt ?? today;
    if (status === 'answered') next.answeredAt = clarification.answeredAt ?? today;
  }
  return next;
}

export interface ClarificationSuggestion {
  requirementId: string;
  clauseRef: string;
  pageNumber: number | null;
  category: ClarificationCategory;
  priority: RiskSeverity;
  question: string;
  reason: string;
}

const AMBIGUOUS_PATTERN =
  /\b(to be advised|to be confirmed|tbc|tba|as directed|as required by the engineer|at the discretion|unless otherwise|not specified|to be determined|subject to approval)\b/i;

/** Short, readable label for a requirement title inside a question. */
function topicOf(requirement: RequirementItem): string {
  const title = requirement.title.replace(/\s+/g, ' ').trim().replace(/[.:;,]+$/, '');
  return title.length > 110 ? `${title.slice(0, 107).trimEnd()}...` : title;
}

/** The sentence that holds the open-ended wording, shortened for use in a question. */
function openPointOf(requirement: RequirementItem): string {
  const text = `${requirement.sourceQuote} ${requirement.summary} ${requirement.title}`;
  const sentence =
    text
      .split(/(?<=[.;!?])\s+/)
      .find((part) => AMBIGUOUS_PATTERN.test(part))
      ?.replace(/\s+/g, ' ')
      .trim()
      .replace(/[.:;,]+$/, '') ?? topicOf(requirement);
  return sentence.length > 110 ? `${sentence.slice(0, 107).trimEnd()}...` : sentence;
}

/**
 * Clauses worth asking the client about: high-risk or high-severity requirements,
 * and clauses with open-ended wording. Clauses that already have a clarification are skipped.
 */
export function buildClarificationSuggestions(
  tender: TenderRecord,
  existing: Clarification[] = tender.clarifications ?? []
): ClarificationSuggestion[] {
  const asked = new Set(existing.map((c) => c.requirementId).filter(Boolean));
  const suggestions: ClarificationSuggestion[] = [];

  for (const req of tender.requirements) {
    if (asked.has(req.id)) continue;

    const highRisk = req.status === 'high_risk' || req.riskSeverity === 'High';
    const ambiguous = AMBIGUOUS_PATTERN.test(`${req.title} ${req.summary} ${req.sourceQuote}`);
    if (!highRisk && !ambiguous) continue;

    const topic = ambiguous && !highRisk ? openPointOf(req) : topicOf(req);
    const question = highRisk
      ? `Please confirm how clause ${req.clauseRef} ("${topic}") is to be applied, including any limits or exceptions.`
      : `Clause ${req.clauseRef} ("${topic}") leaves a point open. Please state the intended requirement.`;

    suggestions.push({
      requirementId: req.id,
      clauseRef: req.clauseRef,
      pageNumber: req.pageNumber,
      category: req.category,
      priority: highRisk ? (req.riskSeverity === 'Low' ? 'Medium' : req.riskSeverity) : 'Low',
      question,
      reason: highRisk
        ? req.riskNote || 'Flagged as a risk in the compliance matrix.'
        : 'Open-ended wording in the clause.',
    });
  }

  const order: Record<RiskSeverity, number> = { High: 0, Medium: 1, Low: 2 };
  return suggestions.sort((a, b) => order[a.priority] - order[b.priority]);
}

export interface ClarificationSummary {
  total: number;
  draft: number;
  submitted: number;
  answered: number;
  closed: number;
  /** Not yet closed. */
  open: number;
  /** Sent and still waiting for the client. */
  awaitingAnswer: number;
}

export function getClarificationSummary(items: Clarification[]): ClarificationSummary {
  const count = (s: ClarificationStatus) => items.filter((c) => c.status === s).length;
  const draft = count('draft');
  const submitted = count('submitted');
  const answered = count('answered');
  const closed = count('closed');
  return {
    total: items.length,
    draft,
    submitted,
    answered,
    closed,
    open: items.length - closed,
    awaitingAnswer: submitted,
  };
}

export function buildClarificationsCsv(
  tender: Pick<TenderRecord, 'refNumber' | 'title'>,
  items: Clarification[],
  ownerName: (id: string) => string
): string {
  const headers = [
    'Tender Ref',
    'Tender Name',
    'Clarification Ref',
    'Clause Ref',
    'Page',
    'Category',
    'Priority',
    'Question',
    'Status',
    'Owner',
    'Created',
    'Submitted',
    'Answered',
    'Response',
  ];
  const rows = items.map((c) =>
    [
      tender.refNumber,
      tender.title,
      c.ref,
      c.clauseRef ?? '',
      c.pageNumber ?? '',
      c.category,
      c.priority,
      c.question,
      c.status,
      ownerName(c.ownerId),
      c.createdAt,
      c.submittedAt ?? '',
      c.answeredAt ?? '',
      c.response,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}
