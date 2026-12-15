/**
 * Where the login token lives: sessionStorage, so a page refresh keeps you signed in but closing the tab does not.
 * (It is deliberately not in localStorage, which would keep it for weeks on a shared computer.)
 * All access is guarded: storage can be unavailable (private modes, blocked cookies) and must never crash the app.
 */
const KEY = 'tenderiq_session_token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    /* the session then lasts only until the next refresh */
  }
}

export function clearToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** Called when the server says the session is no longer valid (expired token, deactivated account). */
export function onUnauthorized(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyUnauthorized(): void {
  clearToken();
  listeners.forEach((l) => l());
}
