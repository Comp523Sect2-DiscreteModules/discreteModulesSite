import { useCallback, useEffect, useState } from 'react';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { isAdmin, useAuth } from './context/AuthContext.jsx';
import ModuleList from './pages/student/ModuleList.jsx';
import LecturePage from './pages/student/LecturePage.jsx';
import QuizPage from './pages/student/QuizPage.jsx';
import AdminDashboard from './pages/admin/AdminDashboard.jsx';
import ModuleEditor from './pages/admin/ModuleEditor.jsx';
import UserManagement from './pages/admin/UserManagement.jsx';

// The quiz runs in a low-distraction focus mode with its own header, so it
// doesn't show the global navbar.
function useHideNavbar() {
  const { pathname } = useLocation();
  return /^\/modules\/[^/]+\/quiz\/?$/.test(pathname);
}

// There is no login page: UNC sign-in happens before the app loads. What you
// see first depends on your role. Students land on the module list; admins
// land on their dashboard, but only when they arrive at the front door (the
// site root) rather than a deep link, and only once, so the "Modules" tab can
// still take them to the student view.
function HomeRoute({ pending, onDone }) {
  const { user } = useAuth();

  useEffect(() => {
    onDone();
  }, [onDone]);

  return pending && isAdmin(user) ? (
    <Navigate to="/admin" replace />
  ) : (
    <ModuleList />
  );
}

export default function App() {
  const hideNavbar = useHideNavbar();
  const { pathname } = useLocation();
  // App mounts once per page load, so this is "did this visit start at /".
  const [landingPending, setLandingPending] = useState(pathname === '/');
  const landingDone = useCallback(() => setLandingPending(false), []);

  return (
    <div className="min-h-screen bg-page">
      {!hideNavbar && <Navbar />}
      <Routes>
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <HomeRoute pending={landingPending} onDone={landingDone} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/modules/:moduleId"
          element={
            <ProtectedRoute>
              <LecturePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/modules/:moduleId/quiz"
          element={
            <ProtectedRoute>
              <QuizPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/admin"
          element={
            <ProtectedRoute requireAdmin>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/modules/:moduleId"
          element={
            <ProtectedRoute requireAdmin>
              <ModuleEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <ProtectedRoute requireSuperAdmin>
              <UserManagement />
            </ProtectedRoute>
          }
        />

        {/* Old /login bookmarks, typos: back to the front door. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
