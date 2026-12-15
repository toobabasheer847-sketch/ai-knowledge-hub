import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { documentsApi } from "../services/documents-api";
import type { Document } from "../types/document";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date(value));
}

export function DocumentDetailsPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [document, setDocument] = useState<Document | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setDocument(null);
    setError(null);
    void documentsApi
      .get(id)
      .then((result) => {
        if (active) {
          setDocument(result);
          setError(null);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "The document could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function handleDelete() {
    if (
      !document ||
      !window.confirm(`Delete "${document.title}"? This action cannot be undone.`)
    ) {
      return;
    }

    setIsDeleting(true);
    setError(null);
    try {
      await documentsApi.delete(document.id);
      navigate("/documents", {
        replace: true,
        state: { notice: "Document deleted successfully." },
      });
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "The document could not be deleted.",
      );
      setIsDeleting(false);
    }
  }

  async function handleRetryProcessing() {
    setIsProcessing(true);
    setError(null);
    try {
      setDocument(await documentsApi.process(id));
    } catch (processingError) {
      setError(
        processingError instanceof Error
          ? processingError.message
          : "The document could not be processed. Please retry.",
      );
    } finally {
      setIsProcessing(false);
    }
  }

  if (isLoading) {
    return <p className="inline-loading" role="status">Loading document…</p>;
  }

  if (!document) {
    return (
      <section className="page-section">
        <Link className="back-link" to="/documents">← All documents</Link>
        <div className="content-card state-card">
          <h1>Document unavailable</h1>
          <p role="alert">{error ?? "Document not found."}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-section">
      <Link className="back-link" to="/documents">← All documents</Link>
      <div className="page-heading details-heading">
        <div>
          <p className="eyebrow">Document details</p>
          <h1>{document.title}</h1>
          <p className="page-description">
            Metadata and processing status for this document.
          </p>
        </div>
        <div className="heading-actions">
          {document.status === "Failed" && (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void handleRetryProcessing()}
              disabled={isProcessing}
            >
              {isProcessing ? "Processing…" : "Retry processing"}
            </button>
          )}
          <Link
            className="button button-secondary"
            to={`/documents/${document.id}/edit`}
          >
            Edit title
          </Link>
          <button
            className="button button-danger"
            type="button"
            onClick={() => void handleDelete()}
            disabled={isDeleting}
          >
            {isDeleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
      {error && <p className="form-alert" role="alert">{error}</p>}
      <div className="content-card details-card">
        <div className="detail-item">
          <span>Processing status</span>
          <strong>
            <span
              className={`status-badge status-${document.status.toLowerCase()}`}
            >
              <span className="status-dot" aria-hidden="true" />
              {document.status}
            </span>
          </strong>
        </div>
        <div className="detail-item">
          <span>Document ID</span>
          <code>{document.id}</code>
        </div>
        <div className="detail-item">
          <span>Original file name</span>
          <strong>{document.fileName ?? "Not uploaded"}</strong>
        </div>
        <div className="detail-item">
          <span>Created</span>
          <strong>{formatDate(document.createdAt)}</strong>
        </div>
        <div className="detail-item">
          <span>Last updated</span>
          <strong>{formatDate(document.updatedAt)}</strong>
        </div>
      </div>
      <section className="content-card extracted-text-card">
        <div className="extracted-text-heading">
          <div>
            <h2>Extracted text</h2>
            <p>Text extracted from the uploaded document.</p>
          </div>
        </div>
        {document.extractedText ? (
          <pre className="extracted-text">{document.extractedText}</pre>
        ) : document.status === "Failed" ? (
          <p className="extraction-message" role="status">
            Processing failed. Retry processing to generate the document chunks.
          </p>
        ) : document.status === "Processing" || document.status === "Pending" ? (
          <p className="extraction-message" role="status">
            Text extraction is still in progress. Refresh this page to check
            again.
          </p>
        ) : (
          <p className="extraction-message">
            No extracted text is available for this document.
          </p>
        )}
      </section>
    </section>
  );
}
