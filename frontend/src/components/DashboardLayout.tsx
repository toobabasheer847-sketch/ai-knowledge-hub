import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/AuthContext";

function readNotice(state: unknown): string | null {
  if (
    typeof state === "object" &&
    state !== null &&
    "notice" in state &&
    typeof state.notice === "string"
  ) {
    return state.notice;
  }

  return null;
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = readNotice(location.state);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    if (notice) {
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: null,
      });
    }
  }, [location.pathname, location.search, navigate, notice]);

  async function handleLogout() {
    let logoutNotice: string | null = null;
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      logoutNotice =
        "Your browser session ended, but the server could not confirm logout.";
    } finally {
      navigate("/login", {
        replace: true,
        state: logoutNotice ? { notice: logoutNotice } : undefined,
      });
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <Link className="brand sidebar-brand" to="/dashboard">
          <span className="brand-mark" aria-hidden="true">K</span>
          <span>Knowledge Hub</span>
        </Link>
        <p className="sidebar-label">Workspace</p>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `sidebar-link${isActive ? " active" : ""}`
            }
            end
          >
            <span aria-hidden="true">⌂</span> Overview
          </NavLink>
          <NavLink
            to="/documents"
            className={({ isActive }) =>
              `sidebar-link${isActive ? " active" : ""}`
            }
          >
            <span aria-hidden="true">▤</span> Documents
          </NavLink>
        </nav>
        <div className="sidebar-account">
          <div className="avatar sidebar-avatar" aria-hidden="true">
            {user?.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="sidebar-user">
            <strong>{user?.name}</strong>
            <span>{user?.email}</span>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-topbar">
          <span className="topbar-workspace">Personal workspace</span>
          <button
            className="button button-secondary logout-button"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? "Signing out…" : "Sign out"}
          </button>
        </header>
        <main className="page-content">
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
