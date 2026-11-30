import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Link } from 'react-router-dom';

vi.mock('./api.js', () => ({ api: { getMe: vi.fn() } }));

// The pages have their own tests; here they are labelled stand-ins so the
// test is only about which one a person lands on.
vi.mock('./pages/student/ModuleList.jsx', () => ({
  default: () => <p>student module list</p>,
}));
vi.mock('./pages/student/LecturePage.jsx', () => ({
  default: () => (
    <div>
      <p>lecture page</p>
      <Link to="/">home</Link>
    </div>
  ),
}));
vi.mock('./pages/student/QuizPage.jsx', () => ({ default: () => <p>quiz</p> }));
vi.mock('./pages/admin/AdminDashboard.jsx', () => ({
  default: () => <p>admin dashboard</p>,
}));
vi.mock('./pages/admin/ModuleEditor.jsx', () => ({
  default: () => <p>module editor</p>,
}));
vi.mock('./pages/admin/UserManagement.jsx', () => ({
  default: () => <p>user management</p>,
}));

const { api } = await import('./api.js');
const { AuthProvider } = await import('./context/AuthContext.jsx');
const { default: App } = await import('./App.jsx');

function renderAt(path, role) {
  api.getMe.mockResolvedValue({ onyen: 'someone', role });
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </AuthProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('where each role lands', () => {
  it('sends a student straight to the module list, with no login page', async () => {
    renderAt('/', 'student');

    expect(await screen.findByText('student module list')).toBeInTheDocument();
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument();
  });

  it.each(['admin', 'super_admin'])(
    'sends a %s who arrives at the front door to the admin dashboard',
    async (role) => {
      renderAt('/', role);

      expect(await screen.findByText('admin dashboard')).toBeInTheDocument();
    },
  );

  it('lets an admin reach the student view from the Modules tab afterwards', async () => {
    const user = userEvent.setup();
    renderAt('/', 'admin');
    await screen.findByText('admin dashboard');

    await user.click(screen.getAllByRole('link', { name: 'Modules' })[0]);

    expect(await screen.findByText('student module list')).toBeInTheDocument();
  });

  it('does not redirect an admin who opened a deep link, even when they go home', async () => {
    const user = userEvent.setup();
    renderAt('/modules/4', 'admin');
    await screen.findByText('lecture page');

    await user.click(screen.getByRole('link', { name: 'home' }));

    expect(await screen.findByText('student module list')).toBeInTheDocument();
  });

  it('keeps students out of the admin and user pages', async () => {
    renderAt('/admin/users', 'student');

    expect(await screen.findByText('student module list')).toBeInTheDocument();
    expect(screen.queryByText('user management')).not.toBeInTheDocument();
  });

  it('keeps admins out of the user-management page', async () => {
    renderAt('/admin/users', 'admin');

    // Bounced to "/". They didn't arrive at the front door, so no dashboard
    // redirect: they see the student list.
    expect(await screen.findByText('student module list')).toBeInTheDocument();
    expect(screen.queryByText('user management')).not.toBeInTheDocument();
  });

  it('shows the user-management page to a super admin', async () => {
    renderAt('/admin/users', 'super_admin');

    expect(await screen.findByText('user management')).toBeInTheDocument();
  });

  it('sends the old /login address to the front door', async () => {
    renderAt('/login', 'student');

    expect(await screen.findByText('student module list')).toBeInTheDocument();
  });
});
