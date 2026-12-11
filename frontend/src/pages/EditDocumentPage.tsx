import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DocumentForm } from "../components/DocumentForm";
import { documentsApi } from "../services/documents-api";
import type { Document } from "../types/document";

export function EditDocumentPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [document, setDocument] = useState<Document | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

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

  async function updateDocument(title: string) {
    await documentsApi.update(id, title);
    navigate(`/documents/${id}`, {
      replace: true,
      state: { notice: "Document title updated." },
    });
  }

  if (isLoading) {
    return <p className="inline-loading" role="status">Loading document…</p>;
  }

  if (error || !document) {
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
      <Link className="back-link" to={`/documents/${id}`}>
        ← Document details
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Document library</p>
          <h1>Edit title</h1>
          <p className="page-description">
            Update the title for {document.title}.
          </p>
        </div>
      </div>
      <div className="content-card form-card">
        <DocumentForm
          key={document.id}
          initialTitle={document.title}
          submitLabel="Save changes"
          onSubmit={updateDocument}
          onCancel={() => navigate(`/documents/${id}`)}
        />
      </div>
    </section>
  );
}
