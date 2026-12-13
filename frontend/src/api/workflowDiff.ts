import type { Clarification, Milestone } from '../types/tender';
import type { ApiClarificationCreate, ApiClarificationUpdate, ApiMilestoneCreate, ApiMilestoneUpdate } from './types';
import { isUuid } from './adapters';

/**
 * What changed between two versions of a tender's clarifications or milestones, expressed as server calls.
 * No network here. Items whose id is not a UUID were created on screen and are not on the server yet.
 */

export interface ClarificationChanges {
  added: Array<{ localId: string; body: ApiClarificationCreate }>;
  removedIds: string[];
  updates: Array<{ id: string; body: ApiClarificationUpdate }>;
  /** An owner was set to someone the server does not know (not a UUID), so it stays on screen only. */
  ownerNotSaved: boolean;
}

export function diffClarifications(before: Clarification[], after: Clarification[]): ClarificationChanges {
  const old = new Map(before.map((c) => [c.id, c]));
  const kept = new Set(after.map((c) => c.id));
  const changes: ClarificationChanges = { added: [], removedIds: [], updates: [], ownerNotSaved: false };

  for (const c of before) {
    if (!kept.has(c.id) && isUuid(c.id)) changes.removedIds.push(c.id);
  }
  for (const c of after) {
    const prev = old.get(c.id);
    if (!prev) {
      const body: ApiClarificationCreate = { question: c.question, category: c.category, priority: c.priority };
      if (c.clauseRef) body.clauseRef = c.clauseRef;
      if (c.pageNumber) body.pageNumber = c.pageNumber;
      if (c.requirementId && isUuid(c.requirementId)) body.requirementId = c.requirementId;
      if (c.ownerId) {
        if (isUuid(c.ownerId)) body.ownerId = c.ownerId;
        else changes.ownerNotSaved = true;
      }
      changes.added.push({ localId: c.id, body });
      continue;
    }
    if (!isUuid(c.id)) continue;
    const body: ApiClarificationUpdate = {};
    if (c.question !== prev.question) body.question = c.question;
    if (c.category !== prev.category) body.category = c.category;
    if (c.priority !== prev.priority) body.priority = c.priority;
    if (c.status !== prev.status) body.status = c.status;
    if (c.response !== prev.response) body.response = c.response;
    if (c.ownerId !== prev.ownerId) {
      if (c.ownerId === '') body.ownerId = null;
      else if (isUuid(c.ownerId)) body.ownerId = c.ownerId;
      else changes.ownerNotSaved = true;
    }
    if (Object.keys(body).length > 0) changes.updates.push({ id: c.id, body });
  }
  return changes;
}

export interface MilestoneChanges {
  added: Array<{ localId: string; body: ApiMilestoneCreate }>;
  removedIds: string[];
  updates: Array<{ id: string; body: ApiMilestoneUpdate }>;
}

export function diffMilestones(before: Milestone[], after: Milestone[]): MilestoneChanges {
  const old = new Map(before.map((m) => [m.id, m]));
  const kept = new Set(after.map((m) => m.id));
  const changes: MilestoneChanges = { added: [], removedIds: [], updates: [] };

  for (const m of before) {
    if (!kept.has(m.id) && isUuid(m.id)) changes.removedIds.push(m.id);
  }
  for (const m of after) {
    const prev = old.get(m.id);
    if (!prev) {
      changes.added.push({ localId: m.id, body: { kind: m.kind, label: m.label, date: m.date } });
      continue;
    }
    if (!isUuid(m.id)) continue;
    const body: ApiMilestoneUpdate = {};
    if (m.label !== prev.label) body.label = m.label;
    if (m.date !== prev.date) body.date = m.date;
    if (m.done !== prev.done) body.done = m.done;
    if (Object.keys(body).length > 0) changes.updates.push({ id: m.id, body });
  }
  return changes;
}
