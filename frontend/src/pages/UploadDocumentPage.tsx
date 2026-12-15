import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { UploadProgress } from "../services/api-client";
import { documentsApi } from "../services/documents-api";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const SUPPORTED_EXTENSIONS = [".pdf", ".docx", ".xlsx", ".csv", ".txt"];

function getFileExtension(fileName: string): string {
  const separator = fileName.lastIndexOf(".");
  return separator < 0 ? "" : fileName.slice(separator).toLowerCase();
}

function getFileTypeLabel(fileName: string): string {
  return getFileExtension(fileName).slice(1).toUpperCase();
}

function validateDocumentFile(file: File): string | null {
  if (!SUPPORTED_EXTENSIONS.includes(getFileExtension(file.name))) {
    return "Choose a PDF, DOCX, XLSX, CSV, or TXT file.";
  }

  if (file.size === 0) {
    return "The selected document is empty.";
  }

  if (file.size > MAX_FILE_SIZE) {
    return "The document must be no larger than 10 MB.";
  }

  return null;
}

function formatFileSize(size: number): string {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(0)} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadDocumentPage() {
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const abortController = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState<UploadProgress | null>(null);

  function chooseFile(candidate: File | undefined) {
    if (!candidate) {
      return;
    }

    const validationError = validateDocumentFile(candidate);
    setError(validationError);
    if (!validationError) {
      setFile(candidate);
    } else {
      setFile(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError("Choose a supported document file to upload.");
      return;
    }
    if (!title.trim() || title.trim().length > 255) {
      setError("Enter a title between 1 and 255 characters.");
      return;
    }

    const controller = new AbortController();
    abortController.current = controller;
    setError(null);
    setProgress(null);
    setIsUploading(true);
    setIsProcessing(false);

    try {
      const document = await documentsApi.upload(file, title.trim(), {
        signal: controller.signal,
        onProgress: setProgress,
        onUploadComplete: () => setIsProcessing(true),
      });
      navigate("/documents", {
        replace: true,
        state: {
          notice: `"${document.title}" uploaded. Processing status: ${document.status}.`,
        },
      });
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "The document could not be uploaded. You can retry.",
      );
    } finally {
      abortController.current = null;
      setIsUploading(false);
      setIsProcessing(false);
    }
  }

  function cancelUpload() {
    abortController.current?.abort();
  }

  return (
    <section className="page-section">
      <Link className="back-link" to="/documents">← All documents</Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Document library</p>
          <h1>Upload a document</h1>
          <p className="page-description">
            Add a searchable document by extracting its text securely.
          </p>
        </div>
      </div>

      <form className="content-card upload-card" onSubmit={handleSubmit}>
        {error && <p className="form-alert" role="alert">{error}</p>}

        <div className="form-field">
          <label htmlFor="document-title">Document title</label>
          <input
            id="document-title"
            name="title"
            type="text"
            maxLength={255}
            autoComplete="off"
            placeholder="e.g. Product strategy"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={isUploading}
            required
          />
        </div>

        <div
          className={`upload-dropzone${isDragging ? " is-dragging" : ""}${file ? " has-file" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            ) {
              setIsDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            chooseFile(event.dataTransfer.files[0]);
          }}
        >
          <input
            ref={fileInput}
            className="visually-hidden"
            id="document-file"
            name="file"
            type="file"
            accept=".pdf,.docx,.xlsx,.csv,.txt"
            onChange={(event) => chooseFile(event.currentTarget.files?.[0])}
            disabled={isUploading}
          />
          <span className="upload-file-icon" aria-hidden="true">
            {file ? getFileTypeLabel(file.name) : "FILE"}
          </span>
          {file ? (
            <>
              <strong>{file.name}</strong>
              <span>{formatFileSize(file.size)} · Ready to upload</span>
            </>
          ) : (
            <>
              <strong>Drop your document here</strong>
              <span>or choose a file from your device</span>
            </>
          )}
          <button
            className="button button-secondary upload-choose-button"
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={isUploading}
          >
            {file ? "Choose another file" : "Choose file"}
          </button>
          <small>PDF, DOCX, XLSX, CSV, or TXT · Maximum file size 10 MB</small>
        </div>

        {isUploading && (
          <div className="upload-progress" aria-live="polite">
            <div className="upload-progress-label">
              <span>{isProcessing ? "Extracting document text…" : "Uploading document…"}</span>
              {progress && !isProcessing && <span>{progress.percentage}%</span>}
            </div>
            {progress && !isProcessing && (
              <progress max={100} value={progress.percentage}>
                {progress.percentage}%
              </progress>
            )}
          </div>
        )}

        <div className="upload-actions">
          <button
            className="button button-primary upload-submit"
            type="submit"
            disabled={isUploading || !file}
          >
            {isProcessing ? "Processing…" : isUploading ? "Uploading…" : "Upload and extract text"}
          </button>
          {isUploading && !isProcessing ? (
            <button
              className="button button-secondary"
              type="button"
              onClick={cancelUpload}
            >
              Cancel upload
            </button>
          ) : (
            <Link className="button button-secondary" to="/documents">
              Back to documents
            </Link>
          )}
        </div>
      </form>

      <p className="upload-footnote">
        Your document is kept in private local storage. Its extracted text is
        only available to your account.
      </p>
    </section>
  );
}
