import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimeline,
  detectMilestones,
  extractDates,
  getBucket,
  getReadiness,
  pendingMilestoneSuggestions,
} from './deadlines';
import { analyzeRfpText } from './rfpAnalyzer';
import { INITIAL_RISK_RULES } from '../data/seedData';

const tender = analyzeRfpText(
  {
    title: 'Harbour Road Upgrade',
    issuingAuthority: 'City Works Department',
    sector: 'Construction',
    contractValue: '5000000',
    deadlineDate: '2026-12-20',
    sourceFiles: ['tender.pdf'],
    rawText: [
      '1.1 A site visit will be held on 4 December 2026 at the works entrance.',
      '1.2 Clarification requests must be received by December 10, 2026 in writing.',
      '1.3 Addendum 1 was issued on 2026-11-20 and forms part of the tender.',
      '1.4 Tenders must be submitted by 20 December 2026.',
      '1.5 The Contractor shall complete the works within 18 months.',
    ].join('\n\n'),
  },
  INITIAL_RISK_RULES,
  '2026-11-29'
);

test('extractDates reads ISO, day-month and month-day forms and rejects impossible dates', () => {
  const dates = extractDates(
    'On 4th December 2026, December 10, 2026 and 2026-11-20 but not 31 February 2026.'
  ).map((d) => d.iso);
  assert.deepEqual(dates.sort(), ['2026-11-20', '2026-12-04', '2026-12-10']);
});

test('detectMilestones links dates to site visit, clarification cut-off and addendum, not submission', () => {
  const found = detectMilestones(tender);
  const byKind = Object.fromEntries(found.map((m) => [m.kind, m.date]));
  assert.equal(byKind.site_visit, '2026-12-04');
  assert.equal(byKind.clarification_cutoff, '2026-12-10');
  assert.equal(byKind.addendum, '2026-11-20');
  assert.ok(!found.some((m) => m.date === '2026-12-20'));
  assert.ok(found.every((m) => m.clauseRef));
});

test('suggestions drop dates already on the timeline or dismissed', () => {
  const all = detectMilestones(tender);
  const withOne = { ...tender, milestones: [all[0]] };
  assert.equal(pendingMilestoneSuggestions(withOne).length, all.length - 1);
  assert.equal(pendingMilestoneSuggestions(tender, [all[1].id]).length, all.length - 1);
});

test('buckets: overdue, today, next 7 days, later, done', () => {
  const today = '2026-12-01';
  assert.equal(getBucket('2026-11-30', false, today), 'overdue');
  assert.equal(getBucket('2026-12-01', false, today), 'today');
  assert.equal(getBucket('2026-12-08', false, today), 'this_week');
  assert.equal(getBucket('2026-12-09', false, today), 'later');
  assert.equal(getBucket('2026-11-01', true, today), 'done');
});

test('timeline includes the submission deadline and sorts by date', () => {
  const t = { ...tender, milestones: detectMilestones(tender) };
  const timeline = buildTimeline(t, '2026-12-01');
  assert.equal(timeline[timeline.length - 1].kind, 'submission');
  assert.equal(timeline[timeline.length - 1].daysLeft, 19);
  const dates = timeline.map((e) => e.date);
  assert.deepEqual(dates, [...dates].sort());
});

test('readiness pulls documents, clarifications and compliance together', () => {
  const r = getReadiness(tender, '2026-12-01');
  assert.equal(r.daysToSubmission, 19);
  assert.ok(r.documentsApplicable > 0);
  assert.equal(r.openClarifications, 0);
  assert.equal(r.overdueMilestones, 0);
});
