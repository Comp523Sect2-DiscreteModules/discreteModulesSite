import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../api.js', () => ({
  api: {
    getMe: vi.fn(),
    getUsers: vi.fn(),
    addUser: vi.fn(),
    updateUser: vi.fn(),
    deleteUser: vi.fn(),
  },
}));

const { api } = await import('../../api.js');
const { AuthProvider } = await import('../../context/AuthContext.jsx');
const { default: UserManagement } = await import('./UserManagement.jsx');

const USERS = [
  {
    id: 1,
    onyen: 'kristtor',
    role: 'super_admin',
    active: true,
    last_login_at: '2026-11-30T15:00:00Z',
    role_changed_by: null,
    role_changed_at: null,
  },
  {
    id: 2,
    onyen: 'ada',
    role: 'admin',
    active: true,
    last_login_at: null,
    role_changed_by: 'kristtor',
    role_changed_at: '2026-11-30T16:00:00Z',
  },
  {
    id: 3,
    onyen: 'sam',
    role: 'student',
    active: false,
    last_login_at: '2026-11-29T12:00:00Z',
    role_changed_by: null,
    role_changed_at: null,
  },
];

async function renderPage() {
  render(
    <AuthProvider>
      <UserManagement />
    </AuthProvider>,
  );
  return screen.findByRole('table', { name: 'Users' });
}

const row = (table, onyen) => within(table).getByText(onyen).closest('tr');

beforeEach(() => {
  vi.resetAllMocks();
  api.getMe.mockResolvedValue({ onyen: 'kristtor', role: 'super_admin' });
  api.getUsers.mockResolvedValue(USERS);
  api.updateUser.mockResolvedValue({});
  api.addUser.mockResolvedValue({ id: 9, onyen: 'newperson', role: 'admin' });
});

describe('UserManagement', () => {
  it('lists everyone with role and last sign-in, without a status column', async () => {
    const table = await renderPage();

    expect(await within(table).findByText('ada')).toBeInTheDocument();
    const ada = row(table, 'ada');
    expect(within(ada).getByLabelText('Role for ada')).toHaveValue('admin');
    expect(within(ada).getByText('Never')).toBeInTheDocument();
    expect(within(ada).getByText(/Role set by kristtor/)).toBeInTheDocument();
    expect(
      within(table).queryByRole('columnheader', { name: 'Status' }),
    ).not.toBeInTheDocument();
    expect(within(table).queryByText('Deactivated')).not.toBeInTheDocument();
  });

  it('filters the list to just students, admins or super admins', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');
    const filters = screen.getByRole('group', { name: 'Filter users by role' });

    await user.click(
      within(filters).getByRole('button', { name: /^Students/ }),
    );
    expect(within(table).getByText('sam')).toBeInTheDocument();
    expect(within(table).queryByText('ada')).not.toBeInTheDocument();
    expect(within(table).queryByText('kristtor')).not.toBeInTheDocument();

    await user.click(within(filters).getByRole('button', { name: /^Admins/ }));
    expect(within(table).getByText('ada')).toBeInTheDocument();
    expect(within(table).queryByText('sam')).not.toBeInTheDocument();

    await user.click(
      within(filters).getByRole('button', { name: /^Super admins/ }),
    );
    expect(within(table).getByText('kristtor')).toBeInTheDocument();
    expect(within(table).queryByText('ada')).not.toBeInTheDocument();

    await user.click(
      within(filters).getByRole('button', { name: /^Everyone/ }),
    );
    expect(within(table).getByText('sam')).toBeInTheDocument();
    expect(within(table).getByText('ada')).toBeInTheDocument();
  });

  it('shows a skeleton, then the list', async () => {
    api.getUsers.mockReturnValue(new Promise(() => {}));

    const table = await renderPage();

    expect(within(table).queryByText('ada')).not.toBeInTheDocument();
  });

  it('marks you and will not let you change your own account', async () => {
    const table = await renderPage();
    await within(table).findByText('ada');
    const me = row(table, 'kristtor');

    expect(within(me).getByText('You')).toBeInTheDocument();
    expect(within(me).getByLabelText('Role for kristtor')).toBeDisabled();
    expect(
      within(me).getByRole('button', { name: 'Deactivate kristtor' }),
    ).toBeDisabled();
    expect(
      within(me).getByRole('button', { name: 'Delete kristtor' }),
    ).toBeDisabled();
  });

  it('deletes only after confirming, then drops them from the list', async () => {
    const user = userEvent.setup();
    api.deleteUser.mockResolvedValue(null);
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.click(
      within(row(table, 'ada')).getByRole('button', { name: 'Delete ada' }),
    );
    expect(api.deleteUser).not.toHaveBeenCalled();
    expect(screen.getByText(/It does not block them/)).toBeVisible();

    api.getUsers.mockResolvedValue(USERS.filter((u) => u.onyen !== 'ada'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(api.deleteUser).toHaveBeenCalledWith(2);
    expect(await screen.findByText('Deleted ada.')).toBeVisible();
    expect(within(table).queryByText('ada')).not.toBeInTheDocument();
  });

  it('warns that deleting a deactivated account lifts the block', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('sam');

    await user.click(
      within(row(table, 'sam')).getByRole('button', { name: 'Delete sam' }),
    );

    expect(screen.getByText(/lifts their block/)).toBeVisible();
  });

  it('changes a role only after confirming', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.selectOptions(
      within(row(table, 'sam')).getByLabelText('Role for sam'),
      'admin',
    );
    expect(api.updateUser).not.toHaveBeenCalled();
    expect(screen.getByText('Change sam to Administrator?')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Change role' }));

    expect(api.updateUser).toHaveBeenCalledWith(3, { role: 'admin' });
    expect(await screen.findByText('sam is now Administrator.')).toBeVisible();
    expect(api.getUsers).toHaveBeenCalledTimes(2); // reloaded after the change
  });

  it('cancelling the confirmation changes nothing', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.selectOptions(
      within(row(table, 'ada')).getByLabelText('Role for ada'),
      'student',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(api.updateUser).not.toHaveBeenCalled();
    expect(
      within(row(table, 'ada')).getByLabelText('Role for ada'),
    ).toHaveValue('admin');
  });

  it('warns before granting super admin', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.selectOptions(
      within(row(table, 'ada')).getByLabelText('Role for ada'),
      'super_admin',
    );

    expect(screen.getByText(/manage everyone’s roles/)).toBeVisible();
  });

  it('shows the server’s reason when a change is refused, and keeps the dialog open', async () => {
    const user = userEvent.setup();
    api.updateUser.mockRejectedValue(
      new Error('There must be at least one active super admin.'),
    );
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.click(
      within(row(table, 'ada')).getByRole('button', { name: 'Deactivate ada' }),
    );
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));

    expect(
      await screen.findByText('There must be at least one active super admin.'),
    ).toBeVisible();
  });

  it('deactivates after confirming, and reactivates in one click', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');

    await user.click(
      within(row(table, 'ada')).getByRole('button', { name: 'Deactivate ada' }),
    );
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(api.updateUser).toHaveBeenCalledWith(2, { active: false });

    await user.click(
      within(row(table, 'sam')).getByRole('button', { name: 'Reactivate sam' }),
    );
    expect(api.updateUser).toHaveBeenLastCalledWith(3, { active: true });
  });

  it('adds a user by Onyen with a role', async () => {
    const user = userEvent.setup();
    const table = await renderPage();
    await within(table).findByText('ada');
    const form = screen.getByRole('form', { name: 'Add a user' });

    expect(
      within(form).getByRole('button', { name: /Add user/ }),
    ).toBeDisabled();
    await user.type(within(form).getByLabelText('Onyen'), 'newperson');
    await user.selectOptions(within(form).getByLabelText('Role'), 'admin');
    await user.click(within(form).getByRole('button', { name: /Add user/ }));

    expect(api.addUser).toHaveBeenCalledWith({
      onyen: 'newperson',
      role: 'admin',
    });
    expect(
      await screen.findByText('Added newperson as Administrator.'),
    ).toBeVisible();
    expect(within(form).getByLabelText('Onyen')).toHaveValue('');
  });

  it('shows the server error when adding fails', async () => {
    const user = userEvent.setup();
    api.addUser.mockRejectedValue(
      new Error('ada already has an account. Change their role from the list.'),
    );
    const table = await renderPage();
    await within(table).findByText('ada');
    const form = screen.getByRole('form', { name: 'Add a user' });

    await user.type(within(form).getByLabelText('Onyen'), 'ada');
    await user.click(within(form).getByRole('button', { name: /Add user/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ada already has an account',
    );
  });

  it('shows an error with a retry when the list cannot be loaded', async () => {
    const user = userEvent.setup();
    api.getUsers.mockRejectedValueOnce(new Error('boom'));
    await renderPage();

    expect(
      await screen.findByText("Couldn't update the user list"),
    ).toBeVisible();

    api.getUsers.mockResolvedValue(USERS);
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('ada')).toBeVisible();
  });
});
