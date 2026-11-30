import type { TenderRecord } from '../types/tender';

export interface RemoveTenderResult {
  tenders: TenderRecord[];
  /** The tender that should be active afterwards ('' when none are left). */
  activeTenderId: string;
}

/**
 * Removes one tender. If the removed tender was the active one, the first remaining
 * tender becomes active; otherwise the current selection is kept.
 */
export function removeTenderById(
  tenders: TenderRecord[],
  tenderId: string,
  activeTenderId: string
): RemoveTenderResult {
  const remaining = tenders.filter((t) => t.id !== tenderId);
  const stillExists = remaining.some((t) => t.id === activeTenderId);
  return {
    tenders: remaining,
    activeTenderId: stillExists ? activeTenderId : (remaining[0]?.id ?? ''),
  };
}
