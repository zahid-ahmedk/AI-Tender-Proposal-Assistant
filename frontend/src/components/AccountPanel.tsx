import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, UserPlus, Users } from 'lucide-react';
import { accountApi, usersApi } from '../api/auth';
import { describeApiError } from '../api/client';
import { isAdmin, ROLES, ROLE_HELP, ROLE_LABELS, type AuthUser, type Role } from '../api/team';
import { Button } from './ui/Button';

const FIELD =
  'h-9 px-2.5 bg-white border border-[#E2E8F0] rounded-[6px] text-[13px] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB] w-full';
const MIN_PASSWORD = 10;

type Notice = { tone: 'ok' | 'error'; text: string } | null;

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`text-[12.5px] ${notice.tone === 'error' ? 'text-[#BE123C]' : 'text-[#047857]'}`}>
      {notice.text}
    </p>
  );
}

function Card({ title, icon, aside, children }: { title: string; icon: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="bg-white border border-[#E2E8F0] rounded-[8px] overflow-hidden">
      <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="text-[15px] font-semibold text-[#0F172A]">{title}</h2>
        </div>
        {aside}
      </div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  );
}

function MyAccount({ user }: { user: AuthUser }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < MIN_PASSWORD) return setNotice({ tone: 'error', text: `The new password must be at least ${MIN_PASSWORD} characters.` });
    if (next !== repeat) return setNotice({ tone: 'error', text: 'The two new passwords do not match.' });
    setBusy(true);
    try {
      await accountApi.changePassword(current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      setNotice({ tone: 'ok', text: 'Password changed.' });
    } catch (error) {
      setNotice({ tone: 'error', text: describeApiError(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="My account" icon={<KeyRound className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />}>
      <div>
        <p className="text-[13px] font-semibold text-[#0F172A]">{user.fullName}</p>
        <p className="text-[12px] text-[#64748B]">
          {user.email} · {ROLE_LABELS[user.role]}
        </p>
      </div>
      <form onSubmit={submit} className="space-y-2.5" aria-label="Change password">
        <label className="block text-[12px] font-medium text-[#475569]">
          Current password
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={`${FIELD} mt-1`} />
        </label>
        <label className="block text-[12px] font-medium text-[#475569]">
          New password (at least {MIN_PASSWORD} characters)
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={`${FIELD} mt-1`} />
        </label>
        <label className="block text-[12px] font-medium text-[#475569]">
          Repeat new password
          <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={`${FIELD} mt-1`} />
        </label>
        <NoticeLine notice={notice} />
        <Button type="submit" disabled={busy || !current || !next}>
          {busy ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}

function UserRow({ user, isSelf, onChanged, onError }: { user: AuthUser; isSelf: boolean; onChanged: () => void; onError: (m: string) => void }) {
  const [settingPassword, setSettingPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (body: Parameters<typeof usersApi.update>[1], after?: () => void) => {
    setBusy(true);
    try {
      await usersApi.update(user.id, body);
      after?.();
      onChanged();
    } catch (error) {
      onError(describeApiError(error));
      onChanged(); // put the row back to what the server holds
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-[180px]">
          <p className={`text-[13px] font-semibold truncate ${user.isActive ? 'text-[#0F172A]' : 'text-[#94A3B8] line-through'}`}>
            {user.fullName}
            {isSelf && <span className="ml-1.5 text-[11px] font-medium text-[#64748B] no-underline">(you)</span>}
          </p>
          <p className="text-[12px] text-[#64748B] truncate">{user.email}</p>
        </div>
        <select
          aria-label={`Role of ${user.fullName}`}
          value={user.role}
          disabled={busy}
          onChange={(e) => void save({ role: e.target.value as Role })}
          className={`${FIELD} !w-auto min-w-[140px]`}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <label className={`inline-flex items-center gap-1.5 text-[12.5px] ${isSelf ? 'text-[#94A3B8]' : 'text-[#475569]'}`} title={isSelf ? 'You cannot deactivate your own account' : undefined}>
          <input type="checkbox" checked={user.isActive} disabled={busy || isSelf} onChange={(e) => void save({ isActive: e.target.checked })} />
          Active
        </label>
        <Button variant="secondary" size="sm" type="button" onClick={() => setSettingPassword((v) => !v)}>
          Set password
        </Button>
      </div>
      {settingPassword && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ password }, () => {
              setPassword('');
              setSettingPassword(false);
            });
          }}
        >
          <input type="password" autoComplete="new-password" aria-label={`New password for ${user.fullName}`} placeholder={`New password (at least ${MIN_PASSWORD})`} value={password} onChange={(e) => setPassword(e.target.value)} className={`${FIELD} !w-auto min-w-[240px]`} />
          <Button size="sm" type="submit" disabled={busy || password.length < MIN_PASSWORD}>
            Save password
          </Button>
        </form>
      )}
    </li>
  );
}

function UserAdmin({ currentUser, onUsersChanged }: { currentUser: AuthUser; onUsersChanged: () => void }) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [form, setForm] = useState({ fullName: '', email: '', role: 'reviewer' as Role, password: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers((await usersApi.list()).items);
    } catch (error) {
      setNotice({ tone: 'error', text: describeApiError(error) });
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = () => {
    void load();
    onUsersChanged();
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await usersApi.create({ ...form, email: form.email.trim(), fullName: form.fullName.trim() });
      setNotice({ tone: 'ok', text: `${form.fullName.trim()} can now sign in with the password you set.` });
      setForm({ fullName: '', email: '', role: 'reviewer', password: '' });
      changed();
    } catch (error) {
      setNotice({ tone: 'error', text: describeApiError(error) });
    } finally {
      setBusy(false);
    }
  };

  const canAdd = form.fullName.trim() && form.email.trim() && form.password.length >= MIN_PASSWORD;

  return (
    <Card
      title="Users"
      icon={<Users className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />}
      aside={<span className="text-[12px] text-[#64748B] tabular-nums">{users.length} accounts</span>}
    >
      <NoticeLine notice={notice} />
      {!loaded ? (
        <p className="text-[13px] text-[#64748B]">Loading users…</p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] -my-3">
          {users.map((u) => (
            <UserRow key={u.id} user={u} isSelf={u.id === currentUser.id} onChanged={changed} onError={(text) => setNotice({ tone: 'error', text })} />
          ))}
        </ul>
      )}

      <form onSubmit={add} aria-label="Add a user" className="border-t border-[#E2E8F0] pt-4 space-y-2.5">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
          <UserPlus className="w-4 h-4 text-[#2563EB]" aria-hidden="true" /> Add a user
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input aria-label="Full name" placeholder="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={FIELD} />
          <input aria-label="Email" type="email" placeholder="Work email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={FIELD} />
          <select aria-label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} className={FIELD}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <input aria-label="Temporary password" type="password" autoComplete="new-password" placeholder={`Temporary password (at least ${MIN_PASSWORD})`} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={FIELD} />
        </div>
        <p className="text-[12px] text-[#64748B]">{ROLE_HELP[form.role]} Tell them the password yourself; they can change it under My account.</p>
        <Button type="submit" disabled={busy || !canAdd}>
          {busy ? 'Adding…' : 'Add user'}
        </Button>
      </form>
    </Card>
  );
}

/** Account settings for everyone; user management for administrators. Server mode only. */
export function AccountPanel({ currentUser, onUsersChanged }: { currentUser: AuthUser; onUsersChanged: () => void }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-5">
        <MyAccount user={currentUser} />
      </div>
      {isAdmin(currentUser.role) && (
        <div className="lg:col-span-7">
          <UserAdmin currentUser={currentUser} onUsersChanged={onUsersChanged} />
        </div>
      )}
    </div>
  );
}
