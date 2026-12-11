import { apiRequest } from "./api-client";
import type { Document, DocumentListResponse } from "../types/document";

export const documentsApi = {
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
