import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/AuthContext";

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    let logoutNotice: string | undefined;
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
    <main className="dashboard-page">
      <header className="dashboard-header">
        <a className="brand dashboard-brand" href="/dashboard">
          <span className="brand-mark" aria-hidden="true">K</span>
          <span>Knowledge Hub</span>
        </a>
        <button
          className="button button-secondary logout-button"
          onClick={() => void handleLogout()}
          disabled={isLoggingOut}
        >
          {isLoggingOut ? "Signing out…" : "Sign out"}
        </button>
      </header>
      <section className="dashboard-content">
        <p className="eyebrow">Your workspace</p>
        <h1>Welcome, {user?.name}</h1>
        <p className="dashboard-intro">
          You’re signed in and ready to make the most of your knowledge.
        </p>
        <article className="profile-card">
          <div className="avatar" aria-hidden="true">
            {user?.name.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <p className="profile-label">Signed in as</p>
            <h2>{user?.name}</h2>
            <p className="profile-email">{user?.email}</p>
          </div>
        </article>
      </section>
    </main>
  );
}
