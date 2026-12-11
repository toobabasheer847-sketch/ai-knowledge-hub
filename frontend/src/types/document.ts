export type DocumentStatus =
  | "Pending"
  | "Processing"
  | "Completed"
  | "Failed";

export interface Document {
  id: string;
  userId: string;
  title: string;
  fileName: string | null;
  status: DocumentStatus;
  createdAt: string;
  updatedAt: string;
  extractedText?: string | null;
}

export interface DocumentStats {
  total: number;
  Pending: number;
  Processing: number;
  Completed: number;
  Failed: number;
}

export interface DocumentListResponse {
  documents: Document[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: DocumentStats;
}
