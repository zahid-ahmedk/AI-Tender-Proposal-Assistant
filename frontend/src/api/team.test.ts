import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canEdit, canManage, initialsOf, isAdmin, ROLES, toTeamMember, toTeamMembers, type AuthUser } from './team';

const user = (over: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u1', email: 'a@example.com', fullName: 'Ada Lovelace', role: 'reviewer', isActive: true, createdAt: '2026-12-01T00:00:00', ...over,
});

test('roles: the same rules the server enforces', () => {
  const table = ROLES.map((r) => [r, canEdit(r), canManage(r), isAdmin(r)]);
  assert.deepEqual(table, [
    ['admin', true, true, true],
    ['bid_manager', true, true, false],
    ['reviewer', true, false, false],
    ['viewer', false, false, false],
  ]);
});

test('initials: first and last name, one name, extra spaces, nothing', () => {
  assert.equal(initialsOf('Ada Lovelace'), 'AL');
  assert.equal(initialsOf('  grace   brewster  murray hopper '), 'GH');
  assert.equal(initialsOf('Plato'), 'PL');
  assert.equal(initialsOf('   '), '?');
});

test('a server user becomes a team member with a readable role and no invented department', () => {
  const m = toTeamMember(user({ role: 'bid_manager' }));
  assert.deepEqual(m, { id: 'u1', name: 'Ada Lovelace', role: 'Bid Manager', initials: 'AL', email: 'a@example.com' });
  assert.equal('department' in m, false);
});

test('deactivated people stay in the list, marked, so old assignments still show a name', () => {
  assert.equal(toTeamMember(user({ isActive: false })).name, 'Ada Lovelace (inactive)');
});

test('team order: you first, then active people by name, then deactivated ones', () => {
  const people = [
    user({ id: 'z', fullName: 'Zed' }),
    user({ id: 'off', fullName: 'Aaron', isActive: false }),
    user({ id: 'me', fullName: 'Mia' }),
    user({ id: 'b', fullName: 'Bea' }),
  ];
  assert.deepEqual(toTeamMembers(people, 'me').map((m) => m.id), ['me', 'b', 'z', 'off']);
  assert.deepEqual(toTeamMembers(people).map((m) => m.id), ['b', 'me', 'z', 'off']);
  assert.deepEqual(people.map((p) => p.id), ['z', 'off', 'me', 'b']); // the input is not reordered
});
