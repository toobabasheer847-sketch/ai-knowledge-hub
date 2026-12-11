import { and, count, desc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { PDFParse } from "pdf-parse";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { db } from "../database/client";
import { env } from "../config/env";
import { documents, type DocumentStatus } from "../database/schema";
import { AppError } from "../errors/app-error";
import {
  EmbeddingGenerationError,
  processDocumentChunks,
} from "./document-chunks.service";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_OFFSET = 2_147_483_647;

export interface DocumentInput {
  title: string;
}

function toDocumentDetails(
  document: typeof documents.$inferSelect,
): DocumentDetails {
  return {
    ...toPublicDocument(document),
    extractedText: document.extractedText,
  };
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

export interface DocumentDetails extends PublicDocument {
  extractedText: string | null;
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

export function validateDocumentTitle(value: unknown): string {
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

  return { title: validateDocumentTitle(input.title) };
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

const MAX_PDF_SIZE = 10 * 1024 * 1024;
const PDF_SIGNATURE = Buffer.from("%PDF-");

class PdfContentError extends Error {}

function storedFilePath(fileName: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i.test(fileName)) {
    throw new Error("Stored document filename is invalid.");
  }

  const uploadDirectory = path.resolve(env.UPLOAD_DIR);
  const fullPath = path.resolve(uploadDirectory, fileName);
  if (path.dirname(fullPath) !== uploadDirectory) {
    throw new Error("Stored document path is invalid.");
  }

  return fullPath;
}

async function removeStoredFile(fileName: string): Promise<void> {
  try {
    await unlink(storedFilePath(fileName));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }

    throw error;
  }
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer, stopAtErrors: true });

  try {
    const result = await parser.getText();
    const extractedText = result.pages
      .map((page) => page.text.trim())
      .filter(Boolean)
      .join("\n\n");
    if (result.total < 1 || extractedText.length === 0) {
      throw new PdfContentError("The PDF contains no extractable text.");
    }

    return extractedText;
  } catch (error) {
    if (error instanceof PdfContentError) {
      throw error;
    }

    throw new PdfContentError("The PDF could not be read.");
  } finally {
    await parser.destroy();
  }
}

export async function uploadDocument(
  userId: string,
  input: unknown,
  file: Express.Multer.File | undefined,
  embeddings: EmbeddingsInterface<number[]>,
): Promise<DocumentDetails> {
  const { title } = readTitle(input);
  if (!file) {
    throw new AppError(400, "Choose a PDF file to upload.");
  }

  if (file.size === 0 || file.size > MAX_PDF_SIZE) {
    throw new AppError(400, "Choose a non-empty PDF no larger than 10 MB.");
  }

  if (!file.buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
    throw new AppError(400, "The uploaded file is not a valid PDF.");
  }

  const safeOriginalName = path
    .win32.basename(path.basename(file.originalname))
    .replace(/[\u0000-\u001f\u007f]/g, "");
  const originalFileName =
    safeOriginalName.length > 255
      ? `${safeOriginalName.slice(0, 251)}.pdf`
      : safeOriginalName;
  if (!originalFileName || path.extname(originalFileName).toLowerCase() !== ".pdf") {
    throw new AppError(400, "The uploaded file must have a .pdf extension.");
  }

  const storedFileName = `${randomUUID()}.pdf`;
  const fullFilePath = storedFilePath(storedFileName);
  const [created] = await db
    .insert(documents)
    .values({
      userId,
      title,
      fileName: originalFileName,
      status: "Processing",
    })
    .returning();

  let fileCreated = false;
  let extractedText: string | null = null;
  try {
    await mkdir(path.resolve(env.UPLOAD_DIR), { recursive: true });
    const storedFile = await open(fullFilePath, "wx");
    fileCreated = true;
    try {
      await storedFile.writeFile(file.buffer);
    } finally {
      await storedFile.close();
    }
    extractedText = await extractPdfText(file.buffer);
    const [completed] = await db
      .update(documents)
      .set({
        filePath: storedFileName,
        extractedText,
        updatedAt: sql`now()`,
      })
      .where(and(eq(documents.id, created.id), eq(documents.userId, userId)))
      .returning();

    if (!completed) {
      throw new Error("Uploaded document record was not found.");
    }

    await processDocumentChunks(userId, created.id, embeddings);
    const [processed] = await db
      .update(documents)
      .set({ status: "Completed", updatedAt: sql`now()` })
      .where(and(eq(documents.id, created.id), eq(documents.userId, userId)))
      .returning();
    if (!processed) {
      throw new AppError(404, "Document not found.");
    }

    return toDocumentDetails(processed);
  } catch (error) {
    const extractionFailed = error instanceof PdfContentError;
    await db
      .update(documents)
      .set({
        extractedText: extractionFailed ? null : extractedText,
        status: "Failed",
        filePath: fileCreated ? storedFileName : null,
        updatedAt: sql`now()`,
      })
      .where(and(eq(documents.id, created.id), eq(documents.userId, userId)));

    if (extractedText === null && fileCreated) {
      await removeStoredFile(storedFileName);
      await db
        .update(documents)
        .set({ filePath: null, updatedAt: sql`now()` })
        .where(and(eq(documents.id, created.id), eq(documents.userId, userId)));
    }

    if (error instanceof PdfContentError) {
      throw new AppError(422, error.message);
    }
    if (error instanceof EmbeddingGenerationError) {
      throw new AppError(
        502,
        "Text extraction succeeded, but embedding generation failed. Retry processing.",
      );
    }
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(500, "The document could not be processed. Please retry.");
  }
}

export async function processExistingDocument(
  userId: string,
  id: unknown,
  embeddings: EmbeddingsInterface<number[]>,
): Promise<DocumentDetails> {
  const documentId = validateDocumentId(id);
  const ownership = and(
    eq(documents.id, documentId),
    eq(documents.userId, userId),
  );
  const [existing] = await db
    .select()
    .from(documents)
    .where(ownership)
    .limit(1);

  if (!existing) {
    throw new AppError(404, "Document not found.");
  }
  if (!existing.extractedText?.trim()) {
    throw new AppError(422, "This document has no extracted text to process.");
  }
  if (existing.status === "Processing") {
    throw new AppError(409, "Document processing is already in progress.");
  }

  const [processing] = await db
    .update(documents)
    .set({ status: "Processing", updatedAt: sql`now()` })
    .where(and(ownership, eq(documents.status, existing.status)))
    .returning();
  if (!processing) {
    throw new AppError(409, "Document processing is already in progress.");
  }

  try {
    await processDocumentChunks(userId, documentId, embeddings);
    const [completed] = await db
      .update(documents)
      .set({ status: "Completed", updatedAt: sql`now()` })
      .where(ownership)
      .returning();
    if (!completed) {
      throw new AppError(404, "Document not found.");
    }
    return toDocumentDetails(completed);
  } catch (error) {
    await db
      .update(documents)
      .set({ status: "Failed", updatedAt: sql`now()` })
      .where(ownership);

    if (error instanceof EmbeddingGenerationError) {
      throw new AppError(
        502,
        "Text extraction succeeded, but embedding generation failed. Retry processing.",
      );
    }
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(500, "The document could not be processed. Please retry.");
  }
}

export async function getDocument(
  userId: string,
  id: unknown,
): Promise<DocumentDetails> {
  const documentId = validateDocumentId(id);
  const [document] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);

  if (!document) {
    throw new AppError(404, "Document not found.");
  }

  return toDocumentDetails(document);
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
  const [existing] = await db
    .select({ filePath: documents.filePath })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, "Document not found.");
  }

  if (existing.filePath) {
    await removeStoredFile(path.basename(existing.filePath));
  }

  await db
    .delete(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
}
