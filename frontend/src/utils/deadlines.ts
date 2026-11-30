import type { Milestone, MilestoneKind, TenderRecord } from '../types/tender';
import { getChecklistSummary } from './documentChecklist';
import { getClarificationSummary } from './clarifications';
import { getDaysRemaining, getTenderStats } from './tenderMetrics';

export const MILESTONE_KINDS: Array<{ value: MilestoneKind; label: string }> = [
  { value: 'clarification_cutoff', label: 'Clarification cut-off' },
  { value: 'site_visit', label: 'Site visit / pre-bid meeting' },
  { value: 'bid_decision', label: 'Bid / no-bid decision' },
  { value: 'internal_review', label: 'Internal review' },
  { value: 'addendum', label: 'Addendum' },
  { value: 'custom', label: 'Other' },
];

export function milestoneKindLabel(kind: MilestoneKind): string {
  return MILESTONE_KINDS.find((k) => k.value === kind)?.label ?? 'Other';
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const MONTH_NAMES =
  '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';

function monthIndex(name: string): number {
  const lower = name.toLowerCase();
  return MONTHS.findIndex((m) => m === lower || m.startsWith(lower.slice(0, 3)));
}

function toIso(year: number, monthZero: number, day: number): string | null {
  if (year < 2000 || year > 2100 || monthZero < 0 || monthZero > 11 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, monthZero, day));
  // Rejects 31 February and similar.
  if (date.getUTCMonth() !== monthZero || date.getUTCDate() !== day) return null;
  return `${year}-${String(monthZero + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Finds every calendar date in a piece of text: 2026-12-04, 4 December 2026, December 4, 2026. */
export function extractDates(text: string): Array<{ iso: string; index: number }> {
  const found: Array<{ iso: string; index: number }> = [];

  const patterns: Array<{ regex: RegExp; read: (m: RegExpExecArray) => string | null }> = [
    {
      regex: /\b(20\d{2})-(\d{2})-(\d{2})\b/g,
      read: (m) => toIso(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
    },
    {
      regex: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_NAMES}\\.?,?\\s+(20\\d{2})\\b`, 'gi'),
      read: (m) => toIso(Number(m[3]), monthIndex(m[2]), Number(m[1])),
    },
    {
      regex: new RegExp(`\\b${MONTH_NAMES}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, 'gi'),
      read: (m) => toIso(Number(m[3]), monthIndex(m[1]), Number(m[2])),
    },
  ];

  for (const { regex, read } of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const iso = read(match);
      if (iso) found.push({ iso, index: match.index });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

const KIND_RULES: Array<{ kind: MilestoneKind; label: string; pattern: RegExp }> = [
  {
    kind: 'site_visit',
    label: 'Site visit / pre-bid meeting',
    pattern: /\b(site\s+(visit|inspection|meeting)|pre-?\s?bid\s+(meeting|conference|briefing)|tender\s+briefing)\b/i,
  },
  {
    kind: 'clarification_cutoff',
    label: 'Clarification cut-off',
    pattern: /\b(clarifications?|bidder\s+(queries|questions)|requests?\s+for\s+information|queries\s+(must|shall|should))\b/i,
  },
  {
    kind: 'addendum',
    label: 'Addendum',
    pattern: /\b(addendum|addenda)\b/i,
  },
];

function splitSentences(text: string): Array<{ text: string; start: number }> {
  const parts: Array<{ text: string; start: number }> = [];
  const regex = /[^.;!?\n]+(?:\.\d+[^.;!?\n]*)*[.;!?]?/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m[0].trim()) parts.push({ text: m[0], start: m.index });
  }
  return parts;
}

export interface DetectedMilestone extends Milestone {
  source: 'detected';
}

/**
 * Dates in the tender text that sit next to a keyword for a known milestone
 * (site visit, clarification cut-off, addendum). The submission deadline is not
 * detected here; it is already stored on the tender.
 */
export function detectMilestones(tender: TenderRecord): DetectedMilestone[] {
  const results: DetectedMilestone[] = [];
  const seen = new Set<string>();

  for (const section of tender.sections) {
    for (const clause of section.clauses) {
      for (const sentence of splitSentences(clause.paragraphText)) {
        const dates = extractDates(sentence.text);
        if (dates.length === 0) continue;
        const rule = KIND_RULES.find((r) => r.pattern.test(sentence.text));
        if (!rule) continue;
        for (const d of dates) {
          const key = `${rule.kind}|${d.iso}`;
          if (seen.has(key)) continue;
          seen.add(key);
          results.push({
            id: `ms-${rule.kind}-${d.iso}`,
            kind: rule.kind,
            label: rule.label,
            date: d.iso,
            done: false,
            source: 'detected',
            clauseRef: clause.clauseRef,
            pageNumber: clause.pageNumber,
          });
        }
      }
    }
  }
  return results.sort((a, b) => a.date.localeCompare(b.date));
}

/** Suggestions that are not already on the tender (same kind and date). */
export function pendingMilestoneSuggestions(
  tender: TenderRecord,
  dismissed: string[] = []
): DetectedMilestone[] {
  const existing = new Set((tender.milestones ?? []).map((m) => `${m.kind}|${m.date}`));
  return detectMilestones(tender).filter(
    (m) => !existing.has(`${m.kind}|${m.date}`) && !dismissed.includes(m.id)
  );
}

export type DeadlineBucket = 'overdue' | 'today' | 'this_week' | 'later' | 'done';

export const BUCKET_ORDER: DeadlineBucket[] = ['overdue', 'today', 'this_week', 'later', 'done'];

export const BUCKET_LABELS: Record<DeadlineBucket, string> = {
  overdue: 'Overdue',
  today: 'Today',
  this_week: 'Next 7 days',
  later: 'Later',
  done: 'Completed',
};

export function getBucket(date: string, done: boolean, today: string): DeadlineBucket {
  if (done) return 'done';
  const days = getDaysRemaining(date, today);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= 7) return 'this_week';
  return 'later';
}

export interface TimelineEntry {
  id: string;
  kind: MilestoneKind | 'submission';
  label: string;
  date: string;
  done: boolean;
  daysLeft: number;
  bucket: DeadlineBucket;
  milestone?: Milestone;
}

/** Milestones plus the submission deadline, soonest first. */
export function buildTimeline(tender: TenderRecord, today: string): TimelineEntry[] {
  const entries: TimelineEntry[] = (tender.milestones ?? []).map((m) => ({
    id: m.id,
    kind: m.kind,
    label: m.label,
    date: m.date,
    done: m.done,
    daysLeft: getDaysRemaining(m.date, today),
    bucket: getBucket(m.date, m.done, today),
    milestone: m,
  }));
  entries.push({
    id: `submission-${tender.id}`,
    kind: 'submission',
    label: 'Tender submission',
    date: tender.deadlineDate,
    done: false,
    daysLeft: getDaysRemaining(tender.deadlineDate, today),
    bucket: getBucket(tender.deadlineDate, false, today),
  });
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

export interface Readiness {
  daysToSubmission: number;
  documentsReady: number;
  documentsApplicable: number;
  documentsOutstanding: number;
  openClarifications: number;
  unsentClarifications: number;
  compliancePercent: number;
  highRiskCount: number;
  overdueMilestones: number;
}

export function getReadiness(tender: TenderRecord, today: string): Readiness {
  const docs = getChecklistSummary(tender.checklist ?? []);
  const clar = getClarificationSummary(tender.clarifications ?? []);
  const stats = getTenderStats(tender);
  return {
    daysToSubmission: getDaysRemaining(tender.deadlineDate, today),
    documentsReady: docs.ready,
    documentsApplicable: docs.total - docs.notApplicable,
    documentsOutstanding: docs.outstanding,
    openClarifications: clar.open,
    unsentClarifications: clar.draft,
    compliancePercent: stats.complianceScore,
    highRiskCount: stats.highRiskCount,
    overdueMilestones: (tender.milestones ?? []).filter(
      (m) => getBucket(m.date, m.done, today) === 'overdue'
    ).length,
  };
}
