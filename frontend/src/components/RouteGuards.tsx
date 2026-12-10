import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "../hooks/AuthContext";

function SessionLoading({ message }: { message: string }) {
  return (
    <main className="session-state" role="status">
      <span className="loading-spinner" aria-hidden="true" />
      <p>{message}</p>
    </main>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { status, error, refresh } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return <SessionLoading message="Checking your session…" />;
  }
  if (status === "error") {
    return (
      <main className="session-state">
        <p role="alert">{error}</p>
        <button className="button button-secondary" onClick={() => void refresh()}>
          Try again
        </button>
      </main>
    );
  }
  if (status !== "authenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();

  if (status === "loading") {
    return <SessionLoading message="Loading your workspace…" />;
  }
  if (status === "authenticated") {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}
