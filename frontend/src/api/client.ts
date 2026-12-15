/**
 * Thin fetch wrapper for the TenderIQ backend.
 *
 * - `VITE_API_URL` (e.g. http://localhost:8000) switches the app to API mode. Empty = mock-data mode.
 * - Every non-2xx response becomes an `ApiError` carrying the backend's error envelope.
 * - No tender text is ever logged.
 */

import { getToken, notifyUnauthorized } from './session';

export const API_BASE_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

/** True when the app should talk to the backend instead of using seed data + localStorage. */
export const API_ENABLED = API_BASE_URL.length > 0;

export interface ApiFieldError {
  field?: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiFieldError[];

  constructor(status: number, code: string, message: string, details: ApiFieldError[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Optional dev-only identity headers (the backend's DEV_AUTH_STUB). Real auth will replace these. */
function devHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const org = import.meta.env.VITE_DEV_ORG_ID;
  const user = import.meta.env.VITE_DEV_USER_ID;
  if (org) headers['X-Org-Id'] = org;
  if (user) headers['X-User-Id'] = user;
  return headers;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON body. Use `formData` for uploads. */
  body?: unknown;
  formData?: FormData;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = new URL(`${API_BASE_URL}/api${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const data = await response.json();
    const err = data?.error;
    if (err && typeof err.message === 'string') {
      return new ApiError(response.status, err.code ?? 'error', err.message, err.details ?? []);
    }
  } catch {
    /* not JSON: fall through */
  }
  return new ApiError(response.status, 'http_error', `Request failed (${response.status}).`);
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!API_ENABLED) throw new ApiError(0, 'api_disabled', 'VITE_API_URL is not set.');
  const { method = 'GET', body, formData, query, signal } = options;
  const token = getToken();
  // A login token always replaces the dev identity headers (the server ignores them then anyway).
  const headers: Record<string, string> = { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : devHeaders()) };
  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData; // the browser sets the multipart boundary itself
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), { method, headers, body: payload, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network_error', 'Cannot reach the server. Check that the backend is running.');
  }
  if (!response.ok) {
    const error = await toApiError(response);
    // Only a rejected session signs the person out. A wrong password on the login or change-password call
    // is code "invalid_credentials" and must not.
    if (error.status === 401 && error.code === 'unauthorized' && token) notifyUnauthorized();
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Plain-language message for any thrown value, safe to show in a toast. */
export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'external_llm_not_allowed') {
      return 'External AI is not enabled for this organisation. Use the local analysis model or get the client’s written approval first.';
    }
    if (error.code === 'llm_not_configured') return 'The AI model is not configured on the server.';
    if (error.code === 'forbidden') return 'Your role does not allow this action. Ask an administrator if you need access.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}
