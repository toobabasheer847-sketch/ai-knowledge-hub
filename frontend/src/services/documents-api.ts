import { apiRequest, apiUpload, type UploadProgress } from "./api-client";
import type { Document, DocumentListResponse } from "../types/document";

export const documentsApi = {
  async upload(
    file: File,
    title: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (progress: UploadProgress) => void;
      onUploadComplete?: () => void;
    } = {},
  ): Promise<Document> {
    const body = new FormData();
    body.append("file", file);
    body.append("title", title);
    const result = await apiUpload<{ document: Document }>(
      "/documents/upload",
      body,
      options,
    );
    return result.document;
  },

  list(page = 1, limit = 20): Promise<DocumentListResponse> {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return apiRequest<DocumentListResponse>(`/documents?${query.toString()}`);
  },

  async get(id: string): Promise<Document> {
    const result = await apiRequest<{ document: Document }>(
      `/documents/${encodeURIComponent(id)}`,
    );
    return result.document;
  },

  async process(id: string): Promise<Document> {
    const result = await apiRequest<{ document: Document }>(
      `/documents/${encodeURIComponent(id)}/process`,
      { method: "POST" },
    );
    return result.document;
  },

  async create(title: string): Promise<Document> {
    const result = await apiRequest<{ document: Document }>("/documents", {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    return result.document;
  },

  async update(id: string, title: string): Promise<Document> {
    const result = await apiRequest<{ document: Document }>(
      `/documents/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify({ title }) },
    );
    return result.document;
  },

  delete(id: string): Promise<void> {
    return apiRequest<void>(`/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};
