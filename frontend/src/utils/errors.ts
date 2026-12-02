/**
 * True when a lazy page failed to download (offline, flaky network, or a stale tab after a new
 * deploy removed the old file). React caches a failed lazy import, so re-rendering can never
 * recover from this: the page has to be reloaded.
 */
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /dynamically imported module|importing a module script failed|loading chunk|loading css chunk|unable to preload|failed to fetch/i.test(
    text
  );
}
