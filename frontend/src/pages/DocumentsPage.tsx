import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DocumentTable } from "../components/DocumentTable";
import { documentsApi } from "../services/documents-api";
import type { Document, DocumentListResponse } from "../types/document";

const PAGE_SIZE = 20;

export function DocumentsPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DocumentListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setData(await documentsApi.list(page, PAGE_SIZE));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Your documents could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  async function handleDelete(document: Document) {
    if (
      !window.confirm(`Delete "${document.title}"? This action cannot be undone.`)
    ) {
      return;
    }

    setError(null);
    try {
      await documentsApi.delete(document.id);
      setNotice("Document deleted successfully.");
      if (page > 1 && data?.documents.length === 1) {
        setPage((current) => current - 1);
      } else {
        await loadDocuments();
      }
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "The document could not be deleted.",
      );
    }
  }

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your library</p>
          <h1>Documents</h1>
          <p className="page-description">
            Manage your document records and their processing status.
          </p>
        </div>
        <Link className="button button-primary heading-primary" to="/documents/upload">
          <span aria-hidden="true">↑</span> Upload a document
        </Link>
      </div>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="form-alert dashboard-error" role="alert">
          <span>{error}</span>
          <button className="inline-action" onClick={() => void loadDocuments()}>
            Try again
          </button>
        </div>
      )}

      <section className="content-card listing-card">
        <div className="card-heading">
          <div>
            <h2>All documents</h2>
            <p>
              {data
                ? `${data.pagination.total} document${data.pagination.total === 1 ? "" : "s"}`
                : "Your document library"}
            </p>
          </div>
        </div>
        {isLoading ? (
          <p className="inline-loading" role="status">Loading documents…</p>
        ) : error ? (
          <p className="table-empty-note">Document list is unavailable.</p>
        ) : data?.documents.length ? (
          <>
            <DocumentTable
              documents={data.documents}
              onDelete={(document) => void handleDelete(document)}
            />
            {data.pagination.totalPages > 1 && (
              <div className="pagination">
                <span>
                  Page {data.pagination.page} of {data.pagination.totalPages}
                </span>
                <div>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => setPage((current) => current - 1)}
                    disabled={page <= 1 || isLoading}
                  >
                    Previous
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => setPage((current) => current + 1)}
                    disabled={page >= data.pagination.totalPages || isLoading}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">▤</span>
            <h3>No documents yet</h3>
            <p>Upload a document to extract and keep its text in your library.</p>
            <Link className="button button-primary" to="/documents/upload">
              Upload a document
            </Link>
            <Link className="text-link empty-create-link" to="/documents/new">
              Create a record without a file
            </Link>
          </div>
        )}
      </section>
    </section>
  );
}
