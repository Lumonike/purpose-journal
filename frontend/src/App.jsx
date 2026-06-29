import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./hooks/useAuth";
import Navbar from "./components/Navbar";
import Login from "./pages/Login";

// Lazy-load every page that isn't the initial landing screen
const Journal       = lazy(() => import("./pages/Journal"));
const FFTS          = lazy(() => import("./pages/FFTS"));
const Settings      = lazy(() => import("./pages/Settings"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Admin         = lazy(() => import("./pages/Admin"));

function ProtectedRoute({ children, user, loading }) {
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const { user, loading, login, verify2fa, register, logout, updateTheme, updateUser } = useAuth();

  useEffect(() => {
    const theme = user?.theme ?? "dark";
    document.documentElement.setAttribute("data-theme", theme);
  }, [user?.theme]);

  function handleThemeToggle() {
    updateTheme(user?.theme === "dark" ? "light" : "dark");
  }

  return (
    <BrowserRouter>
      {user && (
        <Navbar user={user} onThemeToggle={handleThemeToggle} onLogout={logout} />
      )}

      <Suspense fallback={null}>
        <Routes>
          <Route
            path="/login"
            element={
              user && !loading ? (
                <Navigate to="/" replace />
              ) : (
                <Login onLogin={login} onVerify2fa={verify2fa} onRegister={register} />
              )
            }
          />

          <Route path="/reset-password" element={<ResetPassword />} />

          <Route
            path="/"
            element={
              <ProtectedRoute user={user} loading={loading}>
                <Journal />
              </ProtectedRoute>
            }
          />

          <Route
            path="/ffts"
            element={
              <ProtectedRoute user={user} loading={loading}>
                <FFTS />
              </ProtectedRoute>
            }
          />

          <Route
            path="/settings"
            element={
              <ProtectedRoute user={user} loading={loading}>
                <Settings
                  user={user}
                  onLogout={logout}
                  onThemeToggle={handleThemeToggle}
                  onUpdateUser={updateUser}
                />
              </ProtectedRoute>
            }
          />

          <Route path="/admin" element={<Admin />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
