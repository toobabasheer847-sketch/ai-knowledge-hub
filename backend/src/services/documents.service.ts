import { and, count, desc, eq, sql } from "drizzle-orm";
import { db } from "../database/client";
import { documents, type DocumentStatus } from "../database/schema";
import { AppError } from "../errors/app-error";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_OFFSET = 2_147_483_647;

export interface DocumentInput {
  title: string;
}

export interface PublicDocument {
  id: string;
  userId: string;
  title: string;
  fileName: string | null;
  status: DocumentStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentList {
  documents: PublicDocument[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: Record<DocumentStatus | "total", number>;
}

function toPublicDocument(
  document: typeof documents.$inferSelect,
): PublicDocument {
  return {
    id: document.id,
    userId: document.userId,
    title: document.title,
    fileName: document.fileName,
    status: document.status,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateTitle(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > 255 ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new AppError(400, "Enter a title between 1 and 255 characters.");
  }

  return value.trim();
}

function readTitle(input: unknown): DocumentInput {
  if (!isRecord(input)) {
    throw new AppError(400, "Request body must be an object.");
  }

  return { title: validateTitle(input.title) };
}

function parsePage(value: unknown, fallback: number, maximum: number): number {
  if (value === undefined) {
    return fallback;
  }

  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > maximum
  ) {
    throw new AppError(400, "Invalid pagination parameters.");
  }

  return Number(value);
}

function validateDocumentId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new AppError(400, "Document ID must be a valid UUID.");
  }

  return value;
}

export async function listDocuments(
  userId: string,
  query: Record<string, unknown>,
): Promise<DocumentList> {
  const limit = parsePage(query.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const page = parsePage(
    query.page,
    DEFAULT_PAGE,
    Math.floor(MAX_OFFSET / limit) + 1,
  );
  const offset = (page - 1) * limit;
  const ownership = eq(documents.userId, userId);

  const [results, totalRows, statusRows] = await Promise.all([
    db
      .select()
      .from(documents)
      .where(ownership)
      .orderBy(desc(documents.createdAt), desc(documents.id))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(documents).where(ownership),
    db
      .select({ status: documents.status, total: count() })
      .from(documents)
      .where(ownership)
      .groupBy(documents.status),
  ]);
  const total = totalRows[0]?.total ?? 0;
  const stats: DocumentList["stats"] = {
    total,
    Pending: 0,
    Processing: 0,
    Completed: 0,
    Failed: 0,
  };

  for (const row of statusRows) {
    stats[row.status] = row.total;
  }

  return {
    documents: results.map(toPublicDocument),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats,
  };
}

export async function createDocument(
  userId: string,
  input: unknown,
): Promise<PublicDocument> {
  const { title } = readTitle(input);
  const [document] = await db
    .insert(documents)
    .values({ userId, title })
    .returning();

  return toPublicDocument(document);
}

export async function getDocument(
  userId: string,
  id: unknown,
): Promise<PublicDocument> {
  const documentId = validateDocumentId(id);
  const [document] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);

  if (!document) {
    throw new AppError(404, "Document not found.");
  }

  return toPublicDocument(document);
}

export async function updateDocument(
  userId: string,
  id: unknown,
  input: unknown,
): Promise<PublicDocument> {
  const documentId = validateDocumentId(id);
  const { title } = readTitle(input);
  const [document] = await db
    .update(documents)
    .set({ title, updatedAt: sql`now()` })
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .returning();

  if (!document) {
    throw new AppError(404, "Document not found.");
  }

  return toPublicDocument(document);
}

export async function deleteDocument(
  userId: string,
  id: unknown,
): Promise<void> {
  const documentId = validateDocumentId(id);
  const [document] = await db
    .delete(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .returning({ id: documents.id });

  if (!document) {
    throw new AppError(404, "Document not found.");
  }
}
