import { Link } from "react-router-dom";
import type { Document } from "../types/document";

interface DocumentTableProps {
  documents: Document[];
  compact?: boolean;
  onDelete?: (document: Document) => void;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

export function DocumentTable({
  documents,
  compact = false,
  onDelete,
}: DocumentTableProps) {
  return (
    <div className="table-scroll">
      <table className="document-table">
        <thead>
          <tr>
            <th scope="col">Document</th>
            {!compact && <th scope="col">File name</th>}
            <th scope="col">Status</th>
            <th scope="col">Created</th>
            {!compact && <th scope="col">Updated</th>}
            <th scope="col"><span className="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {documents.map((document) => (
            <tr key={document.id}>
              <td>
                <Link
                  className="document-title-link"
                  to={`/documents/${document.id}`}
                >
                  {document.title}
                </Link>
                {compact && document.fileName && (
                  <span className="table-subtitle">{document.fileName}</span>
                )}
              </td>
              {!compact && (
                <td className="table-muted">{document.fileName ?? "—"}</td>
              )}
              <td>
                <span
                  className={`status-badge status-${document.status.toLowerCase()}`}
                >
                  <span className="status-dot" aria-hidden="true" />
                  {document.status}
                </span>
              </td>
              <td className="table-muted">{formatDate(document.createdAt)}</td>
              {!compact && (
                <td className="table-muted">{formatDate(document.updatedAt)}</td>
              )}
              <td>
                <div className="table-actions">
                  <Link
                    className="table-action"
                    to={`/documents/${document.id}`}
                    aria-label={`View ${document.title}`}
                  >
                    View
                  </Link>
                  <Link
                    className="table-action"
                    to={`/documents/${document.id}/edit`}
                    aria-label={`Edit ${document.title}`}
                  >
                    Edit
                  </Link>
                  {onDelete && (
                    <button
                      className="table-action table-action-danger"
                      type="button"
                      onClick={() => onDelete(document)}
                      aria-label={`Delete ${document.title}`}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
