import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffClarifications, diffMilestones } from './workflowDiff';
import { STUB_REVIEWER_ID, toSignOff } from './adapters';
import type { Clarification, Milestone } from '../types/tender';
import type { ApiReview } from './types';

const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';
const clar = (over: Partial<Clarification> = {}): Clarification => ({
  id: UUID, ref: 'CL-001', question: 'Which form?', category: 'Legal', priority: 'Medium', status: 'draft', ownerId: '',
  createdAt: '2026-12-01', response: '', ...over,
});
const ms = (over: Partial<Milestone> = {}): Milestone => ({
  id: UUID, kind: 'site_visit', label: 'Site visit', date: '2027-02-10', done: false, source: 'manual', ...over,
});

test('clarifications: no change means no calls', () => {
  const d = diffClarifications([clar()], [clar()]);
  assert.deepEqual([d.added, d.removedIds, d.updates, d.ownerNotSaved], [[], [], [], false]);
});

test('clarifications: status and response travel together in one patch', () => {
  const d = diffClarifications([clar({ status: 'submitted' })], [clar({ status: 'answered', response: 'Use form 7', answeredAt: '2026-12-02' })]);
  assert.deepEqual(d.updates, [{ id: UUID, body: { status: 'answered', response: 'Use form 7' } }]);
});

test('clarifications: a new one carries its source clause, a removed one is deleted', () => {
  const added = clar({ id: 'clar-cl-002-x', ref: 'CL-002', question: 'Why?', clauseRef: '4.2', pageNumber: 9, requirementId: UUID2 });
  const d = diffClarifications([clar()], [added]);
  assert.deepEqual(d.removedIds, [UUID]);
  assert.equal(d.added[0].localId, 'clar-cl-002-x');
  assert.deepEqual(d.added[0].body, { question: 'Why?', category: 'Legal', priority: 'Medium', clauseRef: '4.2', pageNumber: 9, requirementId: UUID2 });
});

test('clarifications: items that only exist on screen are never sent as updates or deletes', () => {
  const local = clar({ id: 'clar-cl-009-x' });
  const d = diffClarifications([local], [clar({ id: 'clar-cl-009-x', question: 'changed' })]);
  assert.deepEqual(d.updates, []);
  assert.deepEqual(diffClarifications([local], []).removedIds, []);
});

test('clarifications: owner rules match the checklist', () => {
  assert.deepEqual(diffClarifications([clar()], [clar({ ownerId: UUID2 })]).updates[0].body, { ownerId: UUID2 });
  assert.deepEqual(diffClarifications([clar({ ownerId: UUID2 })], [clar({ ownerId: '' })]).updates[0].body, { ownerId: null });
  const demo = diffClarifications([clar()], [clar({ ownerId: 'tm-owner' })]);
  assert.equal(demo.ownerNotSaved, true);
  assert.deepEqual(demo.updates, []);
});

test('milestones: tick, move and rename become one patch each', () => {
  const d = diffMilestones([ms()], [ms({ done: true, date: '2027-02-12', label: 'Visit' })]);
  assert.deepEqual(d.updates, [{ id: UUID, body: { label: 'Visit', date: '2027-02-12', done: true } }]);
});

test('milestones: add and remove', () => {
  const d = diffMilestones([ms()], [ms({ id: 'ms-abc', kind: 'custom', label: 'Board approval', date: '2027-03-01' })]);
  assert.deepEqual(d.removedIds, [UUID]);
  assert.deepEqual(d.added, [{ localId: 'ms-abc', body: { kind: 'custom', label: 'Board approval', date: '2027-03-01' } }]);
});

const review = (over: Partial<ApiReview> = {}): ApiReview => ({
  id: 'r1', kind: 'sign_off', assigneeId: null, status: 'done', note: 'ok', openItems: 2, createdAt: '2026-12-13T16:11:22Z', ...over,
});

test('sign-off: read back from the server record', () => {
  assert.deepEqual(toSignOff([review()]), { reviewerId: STUB_REVIEWER_ID, signedAt: '2026-12-13', note: 'ok', openItems: 2 });
  assert.equal(toSignOff([review({ assigneeId: UUID })])!.reviewerId, UUID);
});

test('sign-off: only a completed sign_off record counts', () => {
  assert.equal(toSignOff([]), undefined);
  assert.equal(toSignOff([review({ kind: 'review' })]), undefined);
  assert.equal(toSignOff([review({ status: 'open' })]), undefined);
  assert.equal(toSignOff([review({ id: 'old', createdAt: '2026-12-01T00:00:00Z', note: 'old' }), review()])!.note, 'ok');
});
