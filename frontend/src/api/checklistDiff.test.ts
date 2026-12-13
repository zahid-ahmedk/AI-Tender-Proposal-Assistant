import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffChecklist, diffReferences } from './checklistDiff';
import type { ChecklistItem, ReferencedDocument } from '../types/tender';

const UUID = '11111111-1111-4111-8111-111111111111';
const item = (over: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id: 'c1', name: 'Bid bond', group: 'Commercial', source: 'detected', status: 'missing', ownerId: '', note: '', ...over,
});

test('no change, no server calls', () => {
  const a = [item()];
  const d = diffChecklist(a, [item()]);
  assert.deepEqual([d.added, d.removedIds, d.updates, d.ownerNotSaved], [[], [], [], false]);
});

test('status and note changes become one patch for that item only', () => {
  const d = diffChecklist([item(), item({ id: 'c2', name: 'Other' })], [item({ status: 'ready', note: 'filed' }), item({ id: 'c2', name: 'Other' })]);
  assert.deepEqual(d.updates, [{ id: 'c1', body: { status: 'ready', note: 'filed' } }]);
});

test('owners: a real id is sent, blank clears, a demo team id stays on screen', () => {
  assert.deepEqual(diffChecklist([item()], [item({ ownerId: UUID })]).updates[0].body, { ownerId: UUID });
  assert.deepEqual(diffChecklist([item({ ownerId: UUID })], [item({ ownerId: '' })]).updates[0].body, { ownerId: null });
  const demo = diffChecklist([item()], [item({ ownerId: 'tm-owner' })]);
  assert.equal(demo.ownerNotSaved, true);
  assert.deepEqual(demo.updates, []);
});

test('added and removed items are reported', () => {
  const d = diffChecklist([item(), item({ id: 'c2', source: 'manual' })], [item(), item({ id: 'new', name: 'Extra', source: 'manual' })]);
  assert.deepEqual(d.added.map((i) => i.id), ['new']);
  assert.deepEqual(d.removedIds, ['c2']);
});

test('only toggled references are reported', () => {
  const ref = (id: string, resolved: boolean): ReferencedDocument => ({
    id, label: id, clauseRef: '', pageNumber: null, quote: '', missingFromPackage: true, resolved,
  });
  assert.deepEqual(diffReferences([ref('a', false), ref('b', true)], [ref('a', true), ref('b', true)]), [{ id: 'a', resolved: true }]);
});
