import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClarificationSuggestions,
  buildClarificationsCsv,
  createClarification,
  getClarificationSummary,
  nextClarificationRef,
  setClarificationStatus,
  todayIso,
} from './clarifications';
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
    rawText:
      '1.1 The Contractor shall pay liquidated damages of 0.5% per day for delay without limit.\n\n2.1 Completion date is to be confirmed by the Engineer.\n\n3.1 The Contractor shall supply site fencing.',
  },
  INITIAL_RISK_RULES,
  '2026-11-29'
);

test('refs run CL-001, CL-002 and never reuse a deleted number', () => {
  const a = createClarification([], { question: 'First?' }, '2026-11-29');
  const b = createClarification([a], { question: 'Second?' }, '2026-11-29');
  assert.equal(a.ref, 'CL-001');
  assert.equal(b.ref, 'CL-002');
  assert.equal(nextClarificationRef([b]), 'CL-003');
  assert.equal(a.status, 'draft');
});

test('status changes stamp and clear dates', () => {
  const c = createClarification([], { question: 'Q?' }, '2026-11-29');
  const sent = setClarificationStatus(c, 'submitted', '2026-11-30');
  assert.equal(sent.submittedAt, '2026-11-30');
  const answered = setClarificationStatus(sent, 'answered', '2026-12-02');
  assert.equal(answered.answeredAt, '2026-12-02');
  assert.equal(answered.submittedAt, '2026-11-30');
  const back = setClarificationStatus(answered, 'draft');
  assert.equal(back.submittedAt, undefined);
  assert.equal(back.answeredAt, undefined);
});

test('suggestions come from risky or open-ended clauses and skip ones already asked', () => {
  const suggestions = buildClarificationSuggestions(tender, []);
  assert.ok(suggestions.length >= 1);
  assert.ok(suggestions.every((s) => s.question.includes(s.clauseRef)));
  const first = suggestions[0];
  const asked = createClarification([], { question: 'x', requirementId: first.requirementId });
  const after = buildClarificationSuggestions(tender, [asked]);
  assert.ok(!after.some((s) => s.requirementId === first.requirementId));
});

test('summary counts by status', () => {
  const a = createClarification([], { question: 'A' });
  const b = setClarificationStatus(createClarification([a], { question: 'B' }), 'submitted');
  const c = setClarificationStatus(createClarification([a, b], { question: 'C' }), 'closed');
  const s = getClarificationSummary([a, b, c]);
  assert.deepEqual(
    [s.total, s.draft, s.submitted, s.closed, s.open, s.awaitingAnswer],
    [3, 1, 1, 1, 2, 1]
  );
});

test('CSV escapes quotes and commas', () => {
  const c = createClarification([], { question: 'Is "5%", per day, capped?', clauseRef: '4.2' });
  const csv = buildClarificationsCsv({ refNumber: 'RFP-1', title: 'T' }, [c], () => 'Unassigned');
  assert.ok(csv.includes('"Is ""5%"", per day, capped?"'));
  assert.equal(csv.split('\n').length, 2);
});

test('todayIso uses the local calendar date', () => {
  assert.equal(todayIso(new Date(2026, 11, 1, 0, 30)), '2026-12-01');
});
