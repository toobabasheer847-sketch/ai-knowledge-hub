import { and, asc, eq } from "drizzle-orm";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { OpenAIEmbeddings } from "@langchain/openai";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { env } from "../config/env";
import { db } from "../database/client";
import { documentChunks, documents } from "../database/schema";
import { AppError } from "../errors/app-error";

export const DOCUMENT_CHUNK_SIZE = 1000;
export const DOCUMENT_CHUNK_OVERLAP = 150;
export const EMBEDDING_MODEL = "openai/text-embedding-3-small";
export const EMBEDDING_DIMENSIONS = 1536;
const EMBEDDING_BATCH_SIZE = 64;

export function getOpenRouterAPIKey(configuredKey: string | undefined): string {
  if (!configuredKey) {
    throw new AppError(503, "OpenRouter API key is not configured.");
  }

  return configuredKey;
}

export class EmbeddingGenerationError extends Error {
  constructor(cause: unknown) {
    super("The embedding provider could not process this document.", { cause });
    this.name = "EmbeddingGenerationError";
  }
}

export type EmbeddingFactory = () => EmbeddingsInterface<number[]>;

export function createOpenRouterEmbeddings(
  configuredKey: string | undefined = env.OPENROUTER_API_KEY,
): OpenAIEmbeddings {
  return new OpenAIEmbeddings({
    apiKey: getOpenRouterAPIKey(configuredKey),
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    batchSize: EMBEDDING_BATCH_SIZE,
    configuration: {
      baseURL: env.OPENROUTER_BASE_URL,
      maxRetries: 3,
      timeout: 60_000,
    },
  });
}

export async function splitDocumentText(content: string): Promise<string[]> {
  if (!content.trim()) {
    return [];
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: DOCUMENT_CHUNK_SIZE,
    chunkOverlap: DOCUMENT_CHUNK_OVERLAP,
    lengthFunction: (value) => value.length,
  });
  return (await splitter.splitText(content)).filter((chunk) => chunk.trim().length > 0);
}

export function isValidEmbedding(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === EMBEDDING_DIMENSIONS &&
    value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
  );
}

function matchesExpectedChunks(
  existing: Array<{
    chunkIndex: number;
    content: string;
    embedding: number[];
  }>,
  expectedContent: string[],
): boolean {
  return (
    existing.length === expectedContent.length &&
    existing.every(
      (chunk, index) =>
        chunk.chunkIndex === index &&
        chunk.content === expectedContent[index] &&
        isValidEmbedding(chunk.embedding),
    )
  );
}

export async function processDocumentChunks(
  userId: string,
  documentId: string,
  embeddings: EmbeddingsInterface<number[]>,
): Promise<number> {
  const [document] = await db
    .select({ extractedText: documents.extractedText })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);

  if (!document) {
    throw new AppError(404, "Document not found.");
  }
  if (!document.extractedText?.trim()) {
    throw new AppError(422, "The document has no readable text to embed.");
  }

  const content = await splitDocumentText(document.extractedText);
  if (content.length === 0) {
    throw new AppError(422, "The document has no readable text to embed.");
  }

  const ownership = and(
    eq(documentChunks.documentId, documentId),
    eq(documentChunks.userId, userId),
  );
  const existing = await db
    .select({
      chunkIndex: documentChunks.chunkIndex,
      content: documentChunks.content,
      embedding: documentChunks.embedding,
    })
    .from(documentChunks)
    .where(ownership)
    .orderBy(asc(documentChunks.chunkIndex));

  if (matchesExpectedChunks(existing, content)) {
    return existing.length;
  }

  let vectors: number[][];
  try {
    vectors = await embeddings.embedDocuments(content);
  } catch (error) {
    throw new EmbeddingGenerationError(error);
  }

  if (
    vectors.length !== content.length ||
    !vectors.every(isValidEmbedding)
  ) {
    throw new EmbeddingGenerationError(
      new Error("Embedding response count or dimensions were invalid."),
    );
  }

  await db.transaction(async (transaction) => {
    const [ownedDocument] = await transaction
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .limit(1);
    if (!ownedDocument) {
      throw new AppError(404, "Document not found.");
    }

    await transaction.delete(documentChunks).where(ownership);
    await transaction.insert(documentChunks).values(
      content.map((chunk, chunkIndex) => ({
        documentId,
        userId,
        content: chunk,
        embedding: vectors[chunkIndex],
        chunkIndex,
      })),
    );

    const saved = await transaction
      .select({
        chunkIndex: documentChunks.chunkIndex,
        content: documentChunks.content,
        embedding: documentChunks.embedding,
      })
      .from(documentChunks)
      .where(ownership)
      .orderBy(asc(documentChunks.chunkIndex));

    if (
      !matchesExpectedChunks(saved, content) ||
      saved.length !== vectors.length
    ) {
      throw new Error("Persisted document chunks failed verification.");
    }
  });

  return content.length;
}
