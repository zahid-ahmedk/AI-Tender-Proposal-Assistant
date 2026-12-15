import type { TeamMember } from '../types/tender';

/** Pure helpers for roles and the team list. No network, no browser APIs, so they are easy to test. */

export type Role = 'admin' | 'bid_manager' | 'reviewer' | 'viewer';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export const ROLES: Role[] = ['admin', 'bid_manager', 'reviewer', 'viewer'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  bid_manager: 'Bid Manager',
  reviewer: 'Reviewer',
  viewer: 'Viewer',
};

export const ROLE_HELP: Record<Role, string> = {
  admin: 'Everything, including managing users.',
  bid_manager: 'Creates and deletes tenders, uploads documents, runs analysis and signs off.',
  reviewer: 'Edits requirements, the checklist, clarifications and deadlines.',
  viewer: 'Read only.',
};

/** Same rules as the server (which enforces them): the screen only uses these to hide what would be refused. */
export const canEdit = (role: Role): boolean => role !== 'viewer';
export const canManage = (role: Role): boolean => role === 'admin' || role === 'bid_manager';
export const isAdmin = (role: Role): boolean => role === 'admin';

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toUpperCase();
}

export function toTeamMember(user: AuthUser): TeamMember {
  return {
    id: user.id,
    name: user.isActive ? user.fullName : `${user.fullName} (inactive)`,
    role: ROLE_LABELS[user.role] ?? user.role,
    initials: initialsOf(user.fullName),
    email: user.email,
  };
}

/**
 * The team as the screens use it. The signed-in person comes first (new items are assigned to the first member, and
 * that should be you), then active people by name, then deactivated people, who stay so old assignments still show a name.
 */
export function toTeamMembers(users: AuthUser[], currentUserId?: string): TeamMember[] {
  const rank = (u: AuthUser) => (u.id === currentUserId ? 0 : u.isActive ? 1 : 2);
  return [...users]
    .sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName))
    .map(toTeamMember);
}
