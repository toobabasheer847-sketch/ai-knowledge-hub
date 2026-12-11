import { Link, useNavigate } from "react-router-dom";
import { DocumentForm } from "../components/DocumentForm";
import { documentsApi } from "../services/documents-api";

export function CreateDocumentPage() {
  const navigate = useNavigate();

  async function createDocument(title: string) {
    await documentsApi.create(title);
    navigate("/documents", {
      replace: true,
      state: { notice: "Document created successfully." },
    });
  }

  return (
    <section className="page-section">
      <Link className="back-link" to="/documents">← All documents</Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Document library</p>
          <h1>Add a document</h1>
          <p className="page-description">
            Create a document record to organize your knowledge.
          </p>
        </div>
      </div>
      <div className="content-card form-card">
        <DocumentForm
          submitLabel="Create document"
          onSubmit={createDocument}
          onCancel={() => navigate("/documents")}
        />
      </div>
    </section>
  );
}
