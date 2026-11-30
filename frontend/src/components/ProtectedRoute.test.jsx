import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('../api.js', () => ({ api: { getMe: vi.fn() } }));

const { api } = await import('../api.js');
const { AuthProvider } = await import('../context/AuthContext.jsx');
const { default: ProtectedRoute } = await import('./ProtectedRoute.jsx');

function renderAt(path) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<p>student home</p>} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute requireAdmin>
                <p>admin page</p>
              </ProtectedRoute>
            }
          />
          <Route
            path="/users"
            element={
              <ProtectedRoute requireSuperAdmin>
                <p>users page</p>
              </ProtectedRoute>
            }
          />
          <Route
            path="/modules"
            element={
              <ProtectedRoute>
                <p>modules page</p>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

const signedInAs = (role) =>
  api.getMe.mockResolvedValue({ onyen: 'someone', role });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('ProtectedRoute', () => {
  // FU-05
  it('shows a loading state, not the page, while the server is asked who you are', () => {
    api.getMe.mockReturnValue(new Promise(() => {}));

    renderAt('/modules');

    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    expect(screen.queryByText('modules page')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when you cannot be identified', async () => {
    api.getMe.mockRejectedValue(
      Object.assign(new Error('Authentication failed.'), { status: 401 }),
    );

    renderAt('/modules');

    expect(
      await screen.findByText("We couldn't sign you in"),
    ).toBeInTheDocument();
    expect(screen.getByText('Authentication failed.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('modules page')).not.toBeInTheDocument();
  });

  it('explains a deactivated account, with no retry', async () => {
    api.getMe.mockRejectedValue(
      Object.assign(new Error('This account has been deactivated.'), {
        status: 403,
      }),
    );

    renderAt('/modules');

    expect(
      await screen.findByText('Your account has been deactivated'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('renders a normal protected route for a student', async () => {
    signedInAs('student');

    renderAt('/modules');

    expect(await screen.findByText('modules page')).toBeInTheDocument();
  });

  it('redirects a student away from an admin route to /', async () => {
    signedInAs('student');

    renderAt('/admin');

    expect(await screen.findByText('student home')).toBeInTheDocument();
    expect(screen.queryByText('admin page')).not.toBeInTheDocument();
  });

  it.each(['admin', 'super_admin'])(
    'renders an admin route for a %s',
    async (role) => {
      signedInAs(role);

      renderAt('/admin');

      expect(await screen.findByText('admin page')).toBeInTheDocument();
    },
  );

  it.each(['student', 'admin'])(
    'redirects a %s away from a super-admin route to /',
    async (role) => {
      signedInAs(role);

      renderAt('/users');

      expect(await screen.findByText('student home')).toBeInTheDocument();
      expect(screen.queryByText('users page')).not.toBeInTheDocument();
    },
  );

  it('renders a super-admin route for a super admin', async () => {
    signedInAs('super_admin');

    renderAt('/users');

    expect(await screen.findByText('users page')).toBeInTheDocument();
  });
});
