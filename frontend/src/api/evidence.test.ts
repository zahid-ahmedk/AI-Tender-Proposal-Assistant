import assert from 'node:assert/strict';
import test from 'node:test';
import { evidenceNeedsPolling, formatDay, hasAssessment, summariseAssessment, usableEvidenceCount } from './evidence';
import { toRequirementItem } from './adapters';
import type { ApiRequirement } from './types';

test('polling continues only while a file is still being read', () => {
  assert.equal(evidenceNeedsPolling([{ processingStatus: 'extracted' }, { processingStatus: 'failed' }]), false);
  assert.equal(evidenceNeedsPolling([{ processingStatus: 'extracted' }, { processingStatus: 'extracting' }]), true);
  assert.equal(evidenceNeedsPolling([{ processingStatus: 'uploaded' }]), true);
  assert.equal(evidenceNeedsPolling([]), false);
});

test('only readable files count as usable evidence', () => {
  assert.equal(usableEvidenceCount([
    { processingStatus: 'extracted', expired: false }, { processingStatus: 'failed', expired: false },
    { processingStatus: 'uploaded', expired: false }]), 1);
});

test('dates are shown without a time-zone shift', () => {
  assert.equal(formatDay('2027-06-30'), '30 Jun 2027');
  assert.equal(formatDay('2027-01-01T00:00:00Z'), '1 Jan 2027');
  assert.equal(formatDay(null), '');
  assert.equal(formatDay('soon'), 'soon');
});

test('the run summary reads naturally and mentions decisions that were kept', () => {
  const text = summariseAssessment({ stats: { assessed: 97, noEvidenceFound: 90, keptHumanDecision: 2, droppedUnverified: 0, droppedInvalid: 0,
    byStatus: { compliant: 3, partially_compliant: 2, needs_human_review: 92 } } });
  assert.equal(text, 'Assessed 97 requirements: 3 compliant, 2 partly covered, 92 need a person. 2 already decided by a person were left as they are.');
  assert.equal(summariseAssessment({ stats: { assessed: 1, noEvidenceFound: 0, keptHumanDecision: 0, droppedUnverified: 0, droppedInvalid: 0, byStatus: {} } }),
    'Assessed 1 requirement.');
});

test('an unassessed requirement offers no assessment details', () => {
  assert.equal(hasAssessment(undefined), false);
  assert.equal(hasAssessment({ status: 'not_assessed', rationale: '', evidence: [] }), false);
  assert.equal(hasAssessment({ status: 'needs_human_review', rationale: 'x', evidence: [] }), true);
});

const api = (extra: Partial<ApiRequirement>): ApiRequirement => ({
  id: 'r1', reqCode: 'REQ-001', tenderId: 't1', title: 'ISO 27001', summary: 's', category: 'security', obligation: 'mandatory',
  clauseRef: '4.1', sectionRef: '4', pageNumber: 3, source: { documentId: null, fileName: null, pageNumber: 3, sectionRef: null, clauseRef: null, sourceText: 'q' },
  sourceQuote: 'q', sourceRemoved: false, status: 'compliant', riskSeverity: 'Low', riskNote: '', confidence: null, ownerId: null,
  draftResponse: '', responseApproved: false, statusSetByHuman: false, ...extra });

test('the AI assessment and its evidence reach the screen model', () => {
  const item = toRequirementItem(api({ aiAssessment: { status: 'compliant', confidence: null, rationale: 'Covered.', evidence: [
    { documentId: 'd1', fileName: 'iso.pdf', title: '', pageNumber: 2, sectionRef: null, quote: 'ISO 27001', validUntil: '2027-01-01', expired: false, expiresBeforeDeadline: true }] } }));
  assert.equal(item.aiAssessment?.status, 'compliant');
  assert.deepEqual(item.aiAssessment?.evidence[0], { title: 'iso.pdf', fileName: 'iso.pdf', pageNumber: 2, sectionRef: null, quote: 'ISO 27001',
    validUntil: '2027-01-01', expired: false, expiresBeforeDeadline: true });
});

test('requirements from an older server (no aiAssessment) still convert', () => {
  assert.equal(toRequirementItem(api({})).aiAssessment, undefined);
});
