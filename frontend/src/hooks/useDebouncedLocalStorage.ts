import { useCallback, useEffect, useRef } from 'react';

/**
 * Saves `value` to localStorage as JSON shortly after it stops changing, instead of
 * stringifying a large workspace on every keystroke. Pending changes are written
 * immediately when the tab is hidden or closed and when the component unmounts.
 *
 * @param onResult Called after each write with false when the browser refused it (storage full or blocked).
 */
export function useDebouncedLocalStorage(
  key: string,
  value: unknown,
  onResult?: (ok: boolean) => void,
  delayMs = 400,
  enabled = true
) {
  const latest = useRef(value);
  latest.current = value;
  const dirty = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const flush = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      window.localStorage.setItem(key, JSON.stringify(latest.current));
      onResultRef.current?.(true);
    } catch {
      onResultRef.current?.(false);
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    dirty.current = true;
    const timer = window.setTimeout(flush, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, flush, enabled]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [flush]);
}
