import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "../pages/DocumentsPage";
import { UploadDocumentPage } from "../pages/UploadDocumentPage";
import { documentsApi } from "../services/documents-api";
import type {
  Document,
  DocumentListResponse,
  DocumentStatus,
} from "../types/document";
import { deferred, renderPage } from "./render";

vi.mock("../services/documents-api", () => ({
  documentsApi: {
    create: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(),
    list: vi.fn(),
    process: vi.fn(),
    update: vi.fn(),
    upload: vi.fn(),
  },
}));

function makeDocument(
  title: string,
  status: DocumentStatus,
  id = title.toLowerCase().replace(/\s+/g, "-"),
): Document {
  return {
    id,
    userId: "user-1",
    title,
    fileName: `${id}.pdf`,
    status,
    createdAt: "2026-01-15T12:00:00.000Z",
    updatedAt: "2026-01-16T12:00:00.000Z",
  };
}

function makeList(documents: Document[]): DocumentListResponse {
  return {
    documents,
    pagination: {
      page: 1,
      limit: 20,
      total: documents.length,
      totalPages: 1,
    },
    stats: {
      total: documents.length,
      Pending: documents.filter((document) => document.status === "Pending").length,
      Processing: documents.filter((document) => document.status === "Processing").length,
      Completed: documents.filter((document) => document.status === "Completed").length,
      Failed: documents.filter((document) => document.status === "Failed").length,
    },
  };
}

beforeEach(() => {
  vi.mocked(documentsApi.list).mockReset();
  vi.mocked(documentsApi.upload).mockReset();
});

describe("document library", () => {
  it("shows loading state, documents, and their statuses", async () => {
    const request = deferred<DocumentListResponse>();
    vi.mocked(documentsApi.list).mockReturnValue(request.promise);
    renderPage(<DocumentsPage />, "/documents");

    expect(screen.getByRole("status")).toHaveTextContent("Loading documents");
    await act(async () =>
      request.resolve(
        makeList([
          makeDocument("Draft proposal", "Pending"),
          makeDocument("Quarterly report", "Processing"),
          makeDocument("Research notes", "Completed"),
          makeDocument("Failed import", "Failed"),
        ]),
      ),
    );

    expect(await screen.findByText("Draft proposal")).toBeInTheDocument();
    expect(screen.getByText("Quarterly report")).toBeInTheDocument();
    expect(screen.getByText("Research notes")).toBeInTheDocument();
    expect(screen.getByText("Failed import")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Processing")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("shows an API error and retries the document request", async () => {
    const user = userEvent.setup();
    vi.mocked(documentsApi.list)
      .mockRejectedValueOnce(new Error("Document service unavailable."))
      .mockResolvedValueOnce(makeList([makeDocument("Retry result", "Completed")]));
    renderPage(<DocumentsPage />, "/documents");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Document service unavailable.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Retry result")).toBeInTheDocument();
    expect(documentsApi.list).toHaveBeenCalledTimes(2);
  });
});

describe("document upload", () => {
  it.each(["pdf", "docx", "xlsx", "csv", "txt"])(
    "accepts the .%s format",
    async (extension) => {
      const user = userEvent.setup();
      const { container } = renderPage(
        <UploadDocumentPage />,
        "/documents/upload",
      );
      const input = container.querySelector<HTMLInputElement>("#document-file");
      if (!input) {
        throw new Error("Document file input was not rendered.");
      }

      const file = new File(["sample content"], `sample.${extension}`);
      await user.upload(input, file);

      expect(screen.getByText(file.name)).toBeInTheDocument();
      expect(input).toHaveAttribute("accept", ".pdf,.docx,.xlsx,.csv,.txt");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("rejects unsupported, empty, and oversized files", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { container } = renderPage(
      <UploadDocumentPage />,
      "/documents/upload",
    );
    const input = container.querySelector<HTMLInputElement>("#document-file");
    if (!input) {
      throw new Error("Document file input was not rendered.");
    }

    await user.upload(input, new File(["content"], "notes.exe"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose a PDF, DOCX, XLSX, CSV, or TXT file.",
    );

    await user.upload(input, new File([], "empty.pdf"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The selected document is empty.",
    );

    const oversizedFile = new File(
      [new Uint8Array(10 * 1024 * 1024 + 1)],
      "oversized.pdf",
    );
    await user.upload(input, oversizedFile);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The document must be no larger than 10 MB.",
    );
    expect(documentsApi.upload).not.toHaveBeenCalled();
  });

  it("shows upload progress state and navigates after success", async () => {
    const user = userEvent.setup();
    const request = deferred<Document>();
    const document = makeDocument("Annual plan", "Completed", "annual-plan");
    vi.mocked(documentsApi.upload).mockReturnValue(request.promise);
    const { container } = renderPage(
      <UploadDocumentPage />,
      "/documents/upload",
      [{ path: "/documents", element: <p>Documents destination</p> }],
    );
    const input = container.querySelector<HTMLInputElement>("#document-file");
    if (!input) {
      throw new Error("Document file input was not rendered.");
    }

    const file = new File(["plan"], "annual-plan.csv");
    await user.upload(input, file);
    await user.type(screen.getByLabelText("Document title"), "Annual plan");
    await user.click(
      screen.getByRole("button", { name: "Upload and extract text" }),
    );

    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    await act(async () => request.resolve(document));

    expect(await screen.findByText("Documents destination")).toBeInTheDocument();
    expect(screen.getByTestId("route-state")).toHaveTextContent("/documents");
    expect(screen.getByTestId("route-state")).toHaveTextContent("Annual plan");
    expect(documentsApi.upload).toHaveBeenCalledWith(
      file,
      "Annual plan",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("renders upload API errors", async () => {
    const user = userEvent.setup();
    vi.mocked(documentsApi.upload).mockRejectedValue(
      new Error("Upload service unavailable."),
    );
    const { container } = renderPage(
      <UploadDocumentPage />,
      "/documents/upload",
    );
    const input = container.querySelector<HTMLInputElement>("#document-file");
    if (!input) {
      throw new Error("Document file input was not rendered.");
    }

    await user.upload(input, new File(["content"], "notes.txt"));
    await user.type(screen.getByLabelText("Document title"), "Meeting notes");
    await user.click(
      screen.getByRole("button", { name: "Upload and extract text" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Upload service unavailable.",
    );
    expect(screen.getByRole("button", { name: "Upload and extract text" })).toBeEnabled();
  });
});
