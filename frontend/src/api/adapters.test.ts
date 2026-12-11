import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSections,
  isUuid,
  toApiStatus,
  toRequirementItem,
  toRequirementUpdate,
  toUiStatus,
} from './adapters';
import type { ApiBlock, ApiRequirement } from './types';

const req = (over: Partial<ApiRequirement> = {}): ApiRequirement => ({
  id: 'r1', reqCode: 'REQ-001', tenderId: 't1', title: 'Insurance', summary: 's', category: 'Legal',
  obligation: 'mandatory', clauseRef: '4.2', sectionRef: '4', pageNumber: 7,
  source: { documentId: 'd1', fileName: 'RFP.pdf', pageNumber: 7, sectionRef: '4', clauseRef: '4.2', sourceText: 'The Contractor shall hold insurance' },
  sourceQuote: 'The Contractor shall hold insurance', sourceRemoved: false, status: 'not_assessed',
  riskSeverity: 'High', riskNote: '', confidence: null, ownerId: null, draftResponse: '', responseApproved: false,
  statusSetByHuman: false, ...over,
});

const block = (over: Partial<ApiBlock> = {}): ApiBlock => ({
  id: 'b1', blockIndex: 0, blockType: 'paragraph', pageNumber: 7, sectionRef: '4', sheetName: null, rowNumber: null,
  text: '4.2 The Contractor shall hold insurance of 5M.', meta: { clauseRef: '4.2' }, ...over,
});

test('status mapping follows the contract table', () => {
  assert.equal(toUiStatus('compliant'), 'compliant');
  assert.equal(toUiStatus('non_compliant'), 'high_risk');
  assert.equal(toUiStatus('partially_compliant'), 'pending');
  assert.equal(toUiStatus('needs_human_review'), 'pending');
  assert.equal(toUiStatus('not_assessed'), 'pending');
  assert.equal(toUiStatus('not_assessed', true), 'processing');
  assert.equal(toApiStatus('pending'), 'needs_human_review');
  assert.equal(toApiStatus('high_risk'), 'non_compliant');
});

test('requirement keeps page and source quote, never invents confidence', () => {
  const r = toRequirementItem(req());
  assert.equal(r.pageNumber, 7);
  assert.equal(r.confidence, null);
  assert.equal(r.ownerId, '');
  assert.equal(r.sourceQuote, 'The Contractor shall hold insurance');
  assert.equal(toRequirementItem(req({ pageNumber: null })).pageNumber, null);
});

test('unknown category and severity fall back instead of breaking the screen', () => {
  const r = toRequirementItem(req({ category: 'General', riskSeverity: 'weird' }));
  assert.equal(r.category, 'Technical');
  assert.equal(r.riskSeverity, 'Medium');
});

test('requirement update: non-UUID owners are skipped, UUID owners are sent', () => {
  const a = toRequirementUpdate({ ownerId: 'tm-owner' });
  assert.deepEqual(a.body, {});
  assert.deepEqual(a.skipped, ['ownerId']);
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(isUuid(id), true);
  assert.equal(toRequirementUpdate({ ownerId: id }).body.ownerId, id);
  assert.equal(toRequirementUpdate({ ownerId: '' }).body.ownerId, null);
});

test('requirement update maps status and passes the comment through', () => {
  const { body } = toRequirementUpdate({ status: 'compliant', draftResponse: 'x' }, 'checked certificate');
  assert.equal(body.status, 'compliant');
  assert.equal(body.comment, 'checked certificate');
  assert.equal(body.draftResponse, 'x');
});

test('sections group blocks by section and link the clause the quote came from', () => {
  const sections = buildSections(
    [
      block({ id: 'h', blockType: 'heading', text: 'Insurance', meta: {} }),
      block(),
      block({ id: 'b2', sectionRef: null, pageNumber: null, text: 'Loose paragraph', meta: {} }),
    ],
    [req()]
  );
  assert.equal(sections.length, 2);
  const s4 = sections.find((s) => s.id === '4')!;
  assert.equal(s4.title, 'Insurance');
  assert.equal(s4.pageRange, 'p. 7');
  assert.equal(s4.clauses.find((c) => c.id === 'b1')?.requirementId, 'r1');
  assert.equal(sections.find((s) => s.id === 'general')!.title, 'General');
});
