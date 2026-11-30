import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../api.js', () => ({ api: { getMe: vi.fn() } }));

const { api } = await import('../api.js');
const { AuthProvider } = await import('../context/AuthContext.jsx');
const { default: Navbar } = await import('./Navbar.jsx');

async function renderNavbar(me, { path = '/', navigate = vi.fn() } = {}) {
  api.getMe.mockResolvedValue(me);
  render(
    <AuthProvider navigate={navigate}>
      <MemoryRouter initialEntries={[path]}>
        <Navbar />
      </MemoryRouter>
    </AuthProvider>,
  );
  // The navbar shows the person once the server has said who they are.
  await screen.findAllByText(me.onyen);
}

beforeEach(() => {
  vi.resetAllMocks();
});

// Desktop and mobile menus both render, so the tab links are matched by name
// within the primary nav.
const tab = (name) => screen.queryAllByRole('link', { name })[0];

describe('Navbar', () => {
  it('shows the Onyen as the name, with the role', async () => {
    await renderNavbar({ onyen: 'kristtor', role: 'student' });

    expect(screen.getAllByText('kristtor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Student').length).toBeGreaterThan(0);
  });

  it('gives students no admin tabs', async () => {
    await renderNavbar({ onyen: 'sam', role: 'student' });

    expect(tab('Admin')).toBeUndefined();
    expect(tab('Users')).toBeUndefined();
  });

  it('gives admins the Admin tab but not Users', async () => {
    await renderNavbar({ onyen: 'ada', role: 'admin' });

    expect(tab('Admin')).toBeDefined();
    expect(tab('Modules')).toBeDefined();
    expect(tab('Users')).toBeUndefined();
    expect(screen.getAllByText('Administrator').length).toBeGreaterThan(0);
  });

  it('gives super admins the Users tab as well', async () => {
    await renderNavbar({ onyen: 'boss', role: 'super_admin' });

    expect(tab('Users')).toHaveAttribute('href', '/admin/users');
    expect(tab('Admin')).toBeDefined();
    expect(screen.getAllByText('Super admin').length).toBeGreaterThan(0);
  });

  it('marks only the Users tab active on the users page', async () => {
    await renderNavbar(
      { onyen: 'boss', role: 'super_admin' },
      { path: '/admin/users' },
    );

    expect(tab('Users')).toHaveAttribute('aria-current', 'page');
    expect(tab('Admin')).not.toHaveAttribute('aria-current');
    expect(tab('Modules')).not.toHaveAttribute('aria-current');
  });

  it('signs out through the Shibboleth logout', async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    await renderNavbar({ onyen: 'sam', role: 'student' }, { navigate });

    await user.click(screen.getAllByRole('button', { name: 'Sign out' })[0]);

    expect(navigate).toHaveBeenCalledWith('/Shibboleth.sso/Logout');
  });
});
