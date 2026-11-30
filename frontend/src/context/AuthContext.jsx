import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { api } from '../api.js';
import { setProgressUser } from '../progress.js';

// Who is signed in is decided by the server. The UNC Shibboleth proxy in front
// of the app handles the actual sign-in; by the time this page loads, the
// person already has a UNC session. We just ask the backend who they are and
// what role they have (GET /api/auth/me) and hold the answer here.
//
// The role is only used to decide what to SHOW. The backend re-checks it on
// every request, so editing this state in dev tools gains nothing.

const AuthContext = createContext(null);

export const isAdmin = (user) =>
  user?.role === 'admin' || user?.role === 'super_admin';
export const isSuperAdmin = (user) => user?.role === 'super_admin';

export const roleLabel = (role) =>
  role === 'super_admin'
    ? 'Super admin'
    : role === 'admin'
      ? 'Administrator'
      : 'Student';

const LOGOUT_URL = '/Shibboleth.sso/Logout';
const goTo = (url) => window.location.assign(url);

// `navigate` is only a parameter so tests can observe where sign-out goes.
export function AuthProvider({ children, navigate = goTo }) {
  const [state, setState] = useState({
    loading: true,
    user: null,
    error: null,
  });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .getMe()
      .then((user) => {
        if (cancelled) return;
        setProgressUser(user.onyen);
        setState({ loading: false, user, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, user: null, error });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load]);

  // Ends the Shibboleth session. UNC's own single sign-on session may outlive
  // it, so signing back in can be instant.
  const signOut = () => navigate(LOGOUT_URL);

  return (
    <AuthContext.Provider value={{ ...state, retry: load, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
