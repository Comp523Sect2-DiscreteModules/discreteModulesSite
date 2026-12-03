import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import { PlusIcon } from '../../components/Icons.jsx';
import { ErrorState, PageShell, Skeleton } from '../../components/ui.jsx';
import { roleLabel, useAuth } from '../../context/AuthContext.jsx';

const ROLES = ['student', 'admin', 'super_admin'];

const FILTERS = [
  { value: 'all', label: 'Everyone' },
  { value: 'student', label: 'Students' },
  { value: 'admin', label: 'Admins' },
  { value: 'super_admin', label: 'Super admins' },
];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Never';

// Super-admin-only page: who has an account, what role they hold, and who is
// switched off. Everyone who signs in with an Onyen starts as a student; this
// is how someone becomes an admin. The backend enforces all of it; the page
// only makes it convenient (and confirms anything hard to undo by accident).
export default function UserManagement() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  // The change awaiting confirmation: { user, patch, title, body, label }.
  // A null patch means delete.
  const [change, setChange] = useState(null);
  const [roleFilter, setRoleFilter] = useState('all');
  const visibleUsers = (users ?? []).filter(
    (u) => roleFilter === 'all' || u.role === roleFilter,
  );

  const [onyen, setOnyen] = useState('');
  const [role, setRole] = useState('student');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);
  const [notice, setNotice] = useState('');

  function refresh() {
    return api
      .getUsers()
      .then((list) => {
        setUsers(list);
        setError(null);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleAdd(event) {
    event.preventDefault();
    setAdding(true);
    setAddError(null);
    setNotice('');
    try {
      const added = await api.addUser({ onyen, role });
      setNotice(`Added ${added.onyen} as ${roleLabel(added.role)}.`);
      setOnyen('');
      setRole('student');
      await refresh();
    } catch (err) {
      setAddError(err.message);
    } finally {
      setAdding(false);
    }
  }

  function askRoleChange(target, newRole) {
    if (newRole === target.role) return;
    setChange({
      user: target,
      patch: { role: newRole },
      title: `Change ${target.onyen} to ${roleLabel(newRole)}?`,
      label: 'Change role',
      body:
        newRole === 'super_admin'
          ? 'Super admins can manage everyone’s roles, including yours. Only grant this to people you trust.'
          : `They will be ${roleLabel(newRole)} from their next click.`,
    });
  }

  function askDeactivate(target) {
    setChange({
      user: target,
      patch: { active: false },
      title: `Deactivate ${target.onyen}?`,
      label: 'Deactivate',
      body: 'They will be blocked from the site until you reactivate them. Their account and history are kept.',
    });
  }

  function askDelete(target) {
    setChange({
      user: target,
      patch: null,
      title: `Delete ${target.onyen}?`,
      label: 'Delete',
      body: target.active
        ? 'This removes their account for good. It does not block them: if they sign in again, they get a new student account. To keep them out, deactivate them instead.'
        : 'This removes their account for good and lifts their block: if they sign in again, they get a new, active student account. To keep them out, leave them deactivated.',
    });
  }

  async function reactivate(target) {
    setNotice('');
    try {
      await api.updateUser(target.id, { active: true });
      setNotice(`Reactivated ${target.onyen}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function applyChange() {
    const { user, patch } = change;
    if (!patch) {
      await api.deleteUser(user.id);
      setNotice(`Deleted ${user.onyen}.`);
    } else {
      await api.updateUser(user.id, patch);
      setNotice(
        patch.role
          ? `${user.onyen} is now ${roleLabel(patch.role)}.`
          : `Deactivated ${user.onyen}.`,
      );
    }
    await refresh();
  }

  return (
    <PageShell>
      <header className="mb-6 flex max-w-[680px] flex-col gap-1.5">
        <span className="eyebrow text-primary-ink">Super admin</span>
        <h1 className="font-serif text-h1 sm:text-[34px] sm:leading-[1.2]">
          Users
        </h1>
        <p className="text-muted">
          Everyone who signs in with their Onyen starts as a student. Add
          someone here to make them an admin before they have ever visited, or
          change an existing role. Changes apply on that person’s next click.
        </p>
      </header>

      <form
        onSubmit={handleAdd}
        aria-label="Add a user"
        className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label htmlFor="add-onyen" className="label">
            Onyen
          </label>
          <input
            id="add-onyen"
            value={onyen}
            onChange={(e) => setOnyen(e.target.value)}
            placeholder="e.g. kristtor"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="input h-11"
          />
        </div>
        <div className="sm:w-52">
          <label htmlFor="add-role" className="label">
            Role
          </label>
          <select
            id="add-role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="input h-11"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={adding || !onyen.trim()}
          className="btn btn-primary"
        >
          <PlusIcon className="h-[18px] w-[18px]" />
          {adding ? 'Adding…' : 'Add user'}
        </button>
      </form>

      <div role="status" aria-live="polite" className="mb-4 min-h-[1.5rem]">
        {addError && (
          <p role="alert" className="text-sm font-semibold text-danger-ink">
            {addError}
          </p>
        )}
        {notice && (
          <p className="text-sm font-semibold text-success-ink">{notice}</p>
        )}
      </div>

      {error && (
        <div className="mb-4">
          <ErrorState
            title="Couldn't update the user list"
            message={error}
            onRetry={() => {
              setError(null);
              refresh();
            }}
          />
        </div>
      )}

      <div
        role="group"
        aria-label="Filter users by role"
        className="mb-3 flex flex-wrap gap-2"
      >
        {FILTERS.map((f) => {
          const selected = roleFilter === f.value;
          const count = users
            ? f.value === 'all'
              ? users.length
              : users.filter((u) => u.role === f.value).length
            : null;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={selected}
              onClick={() => setRoleFilter(f.value)}
              className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
            >
              {f.label}
              {count !== null && ` (${count})`}
            </button>
          );
        })}
      </div>

      <div className="card overflow-x-auto">
        <table aria-label="Users" className="w-full min-w-[600px] text-left">
          <thead>
            <tr className="text-meta uppercase tracking-wide text-muted">
              <th scope="col" className="px-5 py-3 font-semibold">
                Onyen
              </th>
              <th scope="col" className="px-5 py-3 font-semibold">
                Role
              </th>
              <th scope="col" className="px-5 py-3 font-semibold">
                Last sign-in
              </th>
              <th scope="col" className="px-5 py-3 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!users &&
              !error &&
              [0, 1, 2].map((i) => (
                <tr key={i} className="border-t border-line" aria-hidden="true">
                  {[0, 1, 2, 3].map((c) => (
                    <td key={c} className="px-5 py-4">
                      <Skeleton className="h-4 w-24" />
                    </td>
                  ))}
                </tr>
              ))}

            {users && visibleUsers.length === 0 && (
              <tr className="border-t border-line">
                <td colSpan={4} className="px-5 py-6 text-center text-muted">
                  No{' '}
                  {roleFilter === 'all'
                    ? 'users'
                    : FILTERS.find(
                        (f) => f.value === roleFilter,
                      ).label.toLowerCase()}{' '}
                  yet.
                </td>
              </tr>
            )}

            {visibleUsers.map((u) => {
              const isMe = u.onyen === me?.onyen;
              return (
                <tr key={u.id} className="border-t border-line">
                  <th
                    scope="row"
                    className="px-5 py-3.5 text-[15px] font-semibold text-ink"
                  >
                    <span className="font-mono">{u.onyen}</span>
                    {isMe && (
                      <span className="ml-2 rounded-sm bg-primary-soft px-1.5 py-0.5 text-xs font-semibold text-primary-ink">
                        You
                      </span>
                    )}
                    {u.role_changed_by && (
                      <span className="mt-0.5 block text-meta font-normal text-muted">
                        Role set by {u.role_changed_by},{' '}
                        {formatDate(u.role_changed_at)}
                      </span>
                    )}
                  </th>
                  <td className="px-5 py-3.5">
                    <select
                      aria-label={`Role for ${u.onyen}`}
                      value={u.role}
                      disabled={isMe}
                      onChange={(e) => askRoleChange(u, e.target.value)}
                      className="input h-9 w-auto py-0 pr-8 text-sm"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-sm text-muted">
                    {formatDate(u.last_login_at)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-right">
                    {u.active ? (
                      <button
                        type="button"
                        disabled={isMe}
                        onClick={() => askDeactivate(u)}
                        aria-label={`Deactivate ${u.onyen}`}
                        className="btn btn-sm btn-danger-ghost"
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => reactivate(u)}
                        aria-label={`Reactivate ${u.onyen}`}
                        className="btn btn-sm btn-secondary"
                      >
                        Reactivate
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isMe}
                      onClick={() => askDelete(u)}
                      aria-label={`Delete ${u.onyen}`}
                      className="btn btn-sm btn-danger-ghost ml-2"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {change && (
        <ConfirmDialog
          title={change.title}
          confirmLabel={change.label}
          onConfirm={applyChange}
          onClose={() => setChange(null)}
        >
          <p>{change.body}</p>
        </ConfirmDialog>
      )}
    </PageShell>
  );
}
