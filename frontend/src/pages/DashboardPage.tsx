import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DocumentTable } from "../components/DocumentTable";
import { useAuth } from "../hooks/AuthContext";
import { documentsApi } from "../services/documents-api";
import type { DocumentListResponse } from "../types/document";

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DocumentListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setData(await documentsApi.list(1, 5));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Your documents could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  return (
    <section className="page-section">
      <div className="page-heading dashboard-welcome">
        <div>
          <p className="eyebrow">Your workspace</p>
          <h1>Welcome back, {user?.name}</h1>
          <p className="page-description">
            Keep your knowledge organized and easy to find.
          </p>
        </div>
        <Link className="button button-primary heading-primary" to="/documents/new">
          <span aria-hidden="true">＋</span> Add document
        </Link>
      </div>

      {error && (
        <div className="form-alert dashboard-error" role="alert">
          <span>{error}</span>
          <button className="inline-action" onClick={() => void loadDocuments()}>
            Try again
          </button>
        </div>
      )}

      <div className="stats-grid" aria-label="Document statistics">
        <article className="stat-card">
          <span className="stat-icon stat-icon-purple" aria-hidden="true">▤</span>
          <div>
            <p>Total documents</p>
            <strong>{isLoading ? "—" : data?.stats.total ?? 0}</strong>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-blue" aria-hidden="true">◷</span>
          <div>
            <p>Processing</p>
            <strong>{isLoading ? "—" : data?.stats.Processing ?? 0}</strong>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-green" aria-hidden="true">✓</span>
          <div>
            <p>Completed</p>
            <strong>{isLoading ? "—" : data?.stats.Completed ?? 0}</strong>
          </div>
        </article>
        <article className="stat-card">
          <span className="stat-icon stat-icon-amber" aria-hidden="true">◌</span>
          <div>
            <p>Pending</p>
            <strong>{isLoading ? "—" : data?.stats.Pending ?? 0}</strong>
          </div>
        </article>
      </div>

      <section className="content-card recent-documents">
        <div className="card-heading">
          <div>
            <h2>Recent documents</h2>
            <p>Your latest additions to the knowledge hub.</p>
          </div>
          <Link className="text-link" to="/documents">View all</Link>
        </div>
        {isLoading ? (
          <p className="inline-loading" role="status">Loading your documents…</p>
        ) : error ? (
          <p className="table-empty-note">Document activity is unavailable.</p>
        ) : data?.documents.length ? (
          <DocumentTable documents={data.documents} compact />
        ) : (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">▤</span>
            <h3>Your library is ready</h3>
            <p>Create a document record to start building your knowledge hub.</p>
            <Link className="button button-primary" to="/documents/new">
              Add your first document
            </Link>
          </div>
        )}
      </section>

      <article className="profile-strip">
        <div className="avatar" aria-hidden="true">
          {user?.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <p className="profile-label">Signed in as</p>
          <strong>{user?.name}</strong>
          <span>{user?.email}</span>
        </div>
      </article>
    </section>
  );
}
