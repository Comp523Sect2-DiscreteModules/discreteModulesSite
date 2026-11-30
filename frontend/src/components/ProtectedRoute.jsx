import { Navigate } from 'react-router-dom';
import { isAdmin, isSuperAdmin, useAuth } from '../context/AuthContext.jsx';
import { ErrorState, PageShell, Skeleton } from './ui.jsx';

// Sign-in itself happens before the app even loads (UNC login via the
// Shibboleth proxy), so there is no "redirect to login" here. This waits for
// the server to say who you are, then checks your role. A role problem sends
// you home; being unable to identify you at all shows a message.
export default function ProtectedRoute({
  children,
  requireAdmin = false,
  requireSuperAdmin = false,
}) {
  const { user, loading, error, retry } = useAuth();

  if (loading) {
    return (
      <PageShell>
        <div role="status" aria-live="polite" className="flex flex-col gap-4">
          <span className="sr-only">Signing you in…</span>
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      </PageShell>
    );
  }

  if (error || !user) {
    const deactivated = error?.status === 403;
    return (
      <PageShell>
        <ErrorState
          title={
            deactivated
              ? 'Your account has been deactivated'
              : "We couldn't sign you in"
          }
          message={
            deactivated
              ? 'Ask a course administrator to reactivate your account.'
              : (error?.message ?? 'Please try again.')
          }
          onRetry={deactivated ? undefined : retry}
        />
      </PageShell>
    );
  }

  if (requireSuperAdmin && !isSuperAdmin(user)) {
    return <Navigate to="/" replace />;
  }
  if (requireAdmin && !isAdmin(user)) return <Navigate to="/" replace />;

  return children;
}
