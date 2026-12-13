import type { ChecklistItem, ReferencedDocument } from '../types/tender';
import type { ApiChecklistItemUpdate } from './types';
import { isUuid } from './adapters';

export interface ChecklistChanges {
  /** Items that exist on the screen but not before: added by hand. */
  added: ChecklistItem[];
  /** Items that disappeared from the screen. */
  removedIds: string[];
  /** Per-item server patches. */
  updates: Array<{ id: string; body: ApiChecklistItemUpdate }>;
  /** True when an owner was changed to someone the server does not know (not a UUID), so it stays on screen only. */
  ownerNotSaved: boolean;
}

/** What changed between two versions of a tender's checklist, expressed as server calls. No network here. */
export function diffChecklist(before: ChecklistItem[], after: ChecklistItem[]): ChecklistChanges {
  const old = new Map(before.map((i) => [i.id, i]));
  const kept = new Set(after.map((i) => i.id));
  const changes: ChecklistChanges = {
    added: after.filter((i) => !old.has(i.id)),
    removedIds: before.filter((i) => !kept.has(i.id)).map((i) => i.id),
    updates: [],
    ownerNotSaved: false,
  };
  for (const item of after) {
    const prev = old.get(item.id);
    if (!prev) continue;
    const body: ApiChecklistItemUpdate = {};
    if (item.status !== prev.status) body.status = item.status;
    if (item.note !== prev.note) body.note = item.note;
    if (item.ownerId !== prev.ownerId) {
      if (item.ownerId === '') body.ownerId = null;
      else if (isUuid(item.ownerId)) body.ownerId = item.ownerId;
      else changes.ownerNotSaved = true;
    }
    if (Object.keys(body).length > 0) changes.updates.push({ id: item.id, body });
  }
  return changes;
}

/** Referenced documents whose "resolved" flag was toggled. */
export function diffReferences(before: ReferencedDocument[], after: ReferencedDocument[]): Array<{ id: string; resolved: boolean }> {
  const old = new Map(before.map((r) => [r.id, r]));
  return after.flatMap((r) => (old.has(r.id) && old.get(r.id)!.resolved !== r.resolved ? [{ id: r.id, resolved: r.resolved }] : []));
}
