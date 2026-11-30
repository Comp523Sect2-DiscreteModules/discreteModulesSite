import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../api.js', () => ({ api: { getMe: vi.fn() } }));

const { api } = await import('../api.js');
const { STATUS, getModuleProgress, markStarted } =
  await import('../progress.js');
const { AuthProvider, useAuth, isAdmin, isSuperAdmin, roleLabel } =
  await import('./AuthContext.jsx');

function Probe() {
  const { user, loading, error, signOut, retry } = useAuth();
  if (loading) return <p>loading</p>;
  if (error) {
    return (
      <div>
        <p data-testid="error">{`${error.status}:${error.message}`}</p>
        <button onClick={retry}>retry</button>
      </div>
    );
  }
  return (
    <div>
      <p data-testid="who">{`${user.onyen}:${user.role}`}</p>
      <button onClick={signOut}>out</button>
    </div>
  );
}

const renderProbe = (navigate) =>
  render(
    <AuthProvider navigate={navigate}>
      <Probe />
    </AuthProvider>,
  );

beforeEach(() => {
  vi.resetAllMocks();
});

describe('AuthContext', () => {
  // FU-04
  it('asks the server who you are and exposes the answer', async () => {
    api.getMe.mockResolvedValue({ onyen: 'kristtor', role: 'super_admin' });

    renderProbe();

    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(await screen.findByTestId('who')).toHaveTextContent(
      'kristtor:super_admin',
    );
  });

  it('never keeps identity in browser storage', async () => {
    api.getMe.mockResolvedValue({ onyen: 'someone', role: 'admin' });

    renderProbe();
    await screen.findByTestId('who');

    expect(localStorage.length).toBe(0);
  });

  it('exposes the failure (with its status) when the server cannot identify you', async () => {
    api.getMe.mockRejectedValue(
      Object.assign(new Error('Authentication failed.'), { status: 401 }),
    );

    renderProbe();

    expect(await screen.findByTestId('error')).toHaveTextContent(
      '401:Authentication failed.',
    );
  });

  it('retries and recovers', async () => {
    const user = userEvent.setup();
    api.getMe
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ onyen: 'sam', role: 'student' });

    renderProbe();
    await user.click(await screen.findByText('retry'));

    expect(await screen.findByTestId('who')).toHaveTextContent('sam:student');
  });

  it('signs out through the Shibboleth logout URL', async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    api.getMe.mockResolvedValue({ onyen: 'sam', role: 'student' });

    renderProbe(navigate);
    await user.click(await screen.findByText('out'));

    expect(navigate).toHaveBeenCalledWith('/Shibboleth.sso/Logout');
  });

  it('keys saved progress by the Onyen, so shared browsers stay separate', async () => {
    api.getMe.mockResolvedValue({ onyen: 'first', role: 'student' });
    const { unmount } = renderProbe();
    await screen.findByTestId('who');
    markStarted(1);
    expect(getModuleProgress(1).status).toBe(STATUS.IN_PROGRESS);
    unmount();

    api.getMe.mockResolvedValue({ onyen: 'second', role: 'student' });
    renderProbe();
    await screen.findByTestId('who');

    expect(getModuleProgress(1).status).toBe(STATUS.NOT_STARTED);
  });

  it('throws when useAuth is used outside the provider', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    expect(() => render(<Probe />)).toThrow(
      'useAuth must be used within AuthProvider',
    );

    consoleError.mockRestore();
  });
});

describe('role helpers', () => {
  it('treats admins and super admins as admins, students as not', () => {
    expect(isAdmin({ role: 'student' })).toBe(false);
    expect(isAdmin({ role: 'admin' })).toBe(true);
    expect(isAdmin({ role: 'super_admin' })).toBe(true);
    expect(isAdmin(null)).toBe(false);
  });

  it('treats only super admins as super admins', () => {
    expect(isSuperAdmin({ role: 'admin' })).toBe(false);
    expect(isSuperAdmin({ role: 'super_admin' })).toBe(true);
  });

  it('labels each role for display', () => {
    expect(roleLabel('student')).toBe('Student');
    expect(roleLabel('admin')).toBe('Administrator');
    expect(roleLabel('super_admin')).toBe('Super admin');
  });
});
