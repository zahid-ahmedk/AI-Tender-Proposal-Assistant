import { ApiError, request } from './client';
import { clearToken, getToken, setToken } from './session';
import type { AuthUser, Role } from './team';

interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: AuthUser;
}

/** Signs in and remembers the token for this tab. Throws ApiError (e.g. invalid_credentials, too_many_attempts). */
export async function signIn(email: string, password: string): Promise<AuthUser> {
  const res = await request<LoginResponse>('/auth/login', { method: 'POST', body: { email, password } });
  setToken(res.accessToken);
  return res.user;
}

export function signOut(): void {
  clearToken();
}

/**
 * The user behind the stored token, or null when there is none or it no longer works.
 * A server that cannot be reached throws, so the caller can say so instead of pretending the person is signed out.
 */
export async function restoreSession(): Promise<AuthUser | null> {
  if (!getToken()) return null;
  try {
    return await request<AuthUser>('/auth/me');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearToken();
      return null;
    }
    throw error;
  }
}

export const accountApi = {
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
};

export const usersApi = {
  list: () => request<{ items: AuthUser[]; total: number }>('/users'),
  create: (body: { email: string; fullName: string; role: Role; password: string }) =>
    request<AuthUser>('/users', { method: 'POST', body }),
  update: (id: string, body: { fullName?: string; role?: Role; isActive?: boolean; password?: string }) =>
    request<AuthUser>(`/users/${id}`, { method: 'PATCH', body }),
};
