/** Pure helpers for the evidence library and the compliance assessment. No network or browser APIs. */
import type { ApiAssessmentSummary, ApiEvidence, ApiEvidenceType } from './types';
import type { AiAssessmentInfo } from '../types/tender';

export const EVIDENCE_TYPES: ApiEvidenceType[] = ['certificate', 'policy', 'past_project', 'financial', 'insurance', 'cv', 'other'];

export const EVIDENCE_TYPE_LABELS: Record<ApiEvidenceType, string> = {
  certificate: 'Certificate',
  policy: 'Policy',
  past_project: 'Past project',
  financial: 'Financial',
  insurance: 'Insurance',
  cv: 'CV',
  other: 'Other',
};

/** True while any file is still being read, so the list should be refreshed again soon. */
export function evidenceNeedsPolling(items: Pick<ApiEvidence, 'processingStatus'>[]): boolean {
  return items.some((i) => i.processingStatus === 'uploaded' || i.processingStatus === 'extracting');
}

/** Documents the assessment can actually use. */
export function usableEvidenceCount(items: Pick<ApiEvidence, 'processingStatus' | 'expired'>[]): number {
  return items.filter((i) => i.processingStatus === 'extracted').length;
}

/** "30 Jun 2027" from "2027-06-30", without any time-zone shift. */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

export const AI_STATUS_LABELS: Record<AiAssessmentInfo['status'], string> = {
  compliant: 'Evidence found',
  partially_compliant: 'Partly covered',
  non_compliant: 'Evidence contradicts',
  needs_human_review: 'Needs a person',
  not_assessed: 'Not assessed',
};

/** Whether to offer the "details" toggle: only once an assessment has actually run for this requirement. */
export function hasAssessment(a: AiAssessmentInfo | undefined): a is AiAssessmentInfo {
  return !!a && a.status !== 'not_assessed';
}

/** One sentence for the toast after a run, e.g. "Assessed 97 requirements: 3 compliant, 2 partly covered, 92 need a person." */
export function summariseAssessment(s: Pick<ApiAssessmentSummary, 'stats'>): string {
  const by = s.stats.byStatus ?? {};
  const parts: string[] = [];
  const add = (n: number | undefined, text: string) => {
    if (n) parts.push(`${n} ${text}`);
  };
  add(by.compliant, 'compliant');
  add(by.partially_compliant, 'partly covered');
  add(by.non_compliant, 'contradicted');
  add(by.needs_human_review, 'need a person');
  const noun = s.stats.assessed === 1 ? 'requirement' : 'requirements';
  const kept = s.stats.keptHumanDecision ? ` ${s.stats.keptHumanDecision} already decided by a person were left as they are.` : '';
  return `Assessed ${s.stats.assessed} ${noun}${parts.length ? `: ${parts.join(', ')}` : ''}.${kept}`;
}
