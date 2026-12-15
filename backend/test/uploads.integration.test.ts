import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { and, asc, eq } from "drizzle-orm";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { createOpenRouterEmbeddings, splitDocumentText } from "../src/services/document-chunks.service";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import {
  closeDatabaseConnection,
  db,
} from "../src/database/client";
import {
  authSessions,
  documents,
  documentChunks,
  users,
} from "../src/database/schema";

const password = "Integration-test-password-2026";
const firstEmail = `uploads-${randomUUID()}@example.test`;
const secondEmail = `uploads-${randomUUID()}@example.test`;
let server: ReturnType<typeof app.listen> | undefined;

function createPdf(content: string): Buffer {
  const lines = content.match(/.{1,70}/g) ?? [""];
  const textOperations = lines
    .map((line) => `(${line}) Tj 0 -14 Td`)
    .join(" ");
  const stream = `BT /F1 12 Tf 72 720 Td ${textOperations} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

async function postJson(
  baseUrl: string,
  route: string,
  body: unknown,
): Promise<Response> {
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function registerAndLogin(
  baseUrl: string,
  email: string,
): Promise<{ cookie: string; userId: string }> {
  const registration = await postJson(baseUrl, "/api/auth/register", {
    name: "PDF Integration User",
    email,
    password,
  });
  assert.equal(registration.status, 201);
  const login = await postJson(baseUrl, "/api/auth/login", { email, password });
  assert.equal(login.status, 200);
  const payload = (await login.json()) as { user: { id: string } };
  const setCookie = login.headers.get("set-cookie");
  assert.ok(setCookie);
  return { cookie: setCookie.split(";")[0], userId: payload.user.id };
}

function pdfForm(
  content: Buffer,
  options: {
    fileName?: string;
    mimeType?: string;
    title?: string;
    userId?: string;
  } = {},
): FormData {
  const form = new FormData();
  form.append(
    "file",
    new Blob([content], { type: options.mimeType ?? "application/pdf" }),
    options.fileName ?? "research.pdf",
  );
  form.append("title", options.title ?? "Integration PDF");
  if (options.userId) {
    form.append("user_id", options.userId);
  }
  return form;
}

async function upload(
  baseUrl: string,
  cookie: string | undefined,
  form: FormData,
): Promise<Response> {
  return fetch(`${baseUrl}/api/documents/upload`, {
    method: "POST",
    headers: cookie ? { Cookie: cookie } : undefined,
    body: form,
  });
}

test("PDF upload validates, extracts, scopes, stores, and cleans up real records", async () => {
  let firstUserId: string | undefined;
  let secondUserId: string | undefined;
  let failEmbeddingRequests = false;
  let returnInvalidEmbeddingDimensions = false;
  let embeddingCallCount = 0;
  const embeddings: EmbeddingsInterface<number[]> = {
    async embedDocuments(texts) {
      embeddingCallCount += 1;
      if (failEmbeddingRequests) {
        throw new Error("Mock OpenRouter rate limit.");
      }

      return texts.map((_, index) =>
        Array.from(
          {
            length: returnInvalidEmbeddingDimensions ? 1535 : 1536,
          },
          (_value, coordinate) =>
            coordinate === 0 ? index + 0.1 : 0.001,
        ),
      );
    },
    async embedQuery() {
      return Array.from({ length: 1536 }, () => 0.001);
    },
  };
  const app = createApp(() => embeddings);

  try {
    const configuredEmbeddings = createOpenRouterEmbeddings("test-openrouter-key");
    assert.equal(configuredEmbeddings.model, "openai/text-embedding-3-small");
    assert.equal(configuredEmbeddings.dimensions, 1536);
    assert.equal(configuredEmbeddings.batchSize, 64);

    const splitterChunks = await splitDocumentText("0123456789".repeat(250));
    assert.deepEqual(
      splitterChunks.map((chunk) => chunk.length),
      [1000, 1000, 800],
    );
    assert.equal(
      splitterChunks[0].slice(-150),
      splitterChunks[1].slice(0, 150),
    );
    assert.equal(
      splitterChunks[1].slice(-150),
      splitterChunks[2].slice(0, 150),
    );

    await mkdir(path.resolve(env.UPLOAD_DIR), { recursive: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const unauthorized = await upload(
      baseUrl,
      undefined,
      pdfForm(createPdf("Unauthenticated upload")),
    );
    assert.equal(unauthorized.status, 401);

    const owner = await registerAndLogin(baseUrl, firstEmail);
    firstUserId = owner.userId;
    const other = await registerAndLogin(baseUrl, secondEmail);
    secondUserId = other.userId;

    const wrongType = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(Buffer.from("not a PDF"), {
        fileName: "not-a-pdf.txt",
        mimeType: "text/plain",
      }),
    );
    assert.equal(wrongType.status, 400);

    const forgedType = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(Buffer.from("not a PDF"), { fileName: "forged.pdf" }),
    );
    assert.equal(forgedType.status, 400);

    const oversized = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(Buffer.alloc(10 * 1024 * 1024 + 1, 0x41)),
    );
    assert.equal(oversized.status, 413);

    const emptyFile = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(Buffer.alloc(0)),
    );
    assert.equal(emptyFile.status, 400);

    const malformedMultipart = await fetch(`${baseUrl}/api/documents/upload`, {
      method: "POST",
      headers: {
        Cookie: owner.cookie,
        "Content-Type": "multipart/form-data; boundary=unfinished",
      },
      body:
        "--unfinished\r\nContent-Disposition: form-data; name=\"file\"; filename=\"incomplete.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4",
    });
    assert.equal(malformedMultipart.status, 400);

    const extractedPdfText = "Extracted integration content. ".repeat(120);
    const validPdf = createPdf(extractedPdfText);
    const validResponse = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(validPdf, {
        fileName: "my-research.pdf",
        title: "  Uploaded research  ",
      }),
    );
    assert.equal(validResponse.status, 201);
    const validPayload = (await validResponse.json()) as {
      document: typeof documents.$inferSelect;
    };
    const uploaded = validPayload.document;
    assert.equal(uploaded.title, "Uploaded research");
    assert.equal(uploaded.fileName, "my-research.pdf");
    assert.equal(uploaded.status, "Completed");
    assert.equal(uploaded.userId, owner.userId);
    assert.match(uploaded.extractedText ?? "", /Extracted integration content/);
    assert.equal("filePath" in uploaded, false);

    const [persisted] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, uploaded.id));
    assert.equal(persisted.userId, owner.userId);
    assert.equal(persisted.status, "Completed");
    assert.ok((persisted.extractedText ?? "").length > 2000);
    assert.ok(persisted.filePath);
    assert.match(persisted.filePath, /^[0-9a-f-]+\.pdf$/i);
    const storedFile = path.resolve(env.UPLOAD_DIR, persisted.filePath);
    assert.ok(existsSync(storedFile));
    assert.deepEqual(readFileSync(storedFile), validPdf);

    const savedChunks = await db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, uploaded.id))
      .orderBy(asc(documentChunks.chunkIndex));
    const expectedChunks = await splitDocumentText(persisted.extractedText);
    assert.ok(savedChunks.length > 1);
    assert.deepEqual(
      savedChunks.map((chunk) => chunk.content),
      expectedChunks,
    );
    assert.deepEqual(
      savedChunks.map((chunk) => chunk.chunkIndex),
      savedChunks.map((_chunk, index) => index),
    );
    assert.ok(
      savedChunks.every(
        (chunk) =>
          chunk.documentId === uploaded.id &&
          chunk.userId === owner.userId &&
          chunk.embedding.length === 1536,
      ),
    );
    await assert.rejects(
      db.insert(documentChunks).values({
        documentId: uploaded.id,
        userId: other.userId,
        content: "Mismatched owner",
        embedding: savedChunks[0].embedding,
        chunkIndex: savedChunks.length,
      }),
    );

    const listedResponse = await fetch(`${baseUrl}/api/documents`, {
      headers: { Cookie: owner.cookie },
    });
    const listed = (await listedResponse.json()) as {
      documents: Array<Record<string, unknown>>;
    };
    assert.equal(listed.documents[0]?.id, uploaded.id);
    assert.equal("extractedText" in (listed.documents[0] ?? {}), false);

    const ownerDetails = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(ownerDetails.status, 200);
    const details = (await ownerDetails.json()) as {
      document: typeof documents.$inferSelect;
    };
    assert.equal(details.document.extractedText, persisted.extractedText);
    assert.equal("filePath" in details.document, false);
    assert.equal("embedding" in details.document, false);
    assert.equal("chunks" in details.document, false);

    const otherDetails = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}`,
      { headers: { Cookie: other.cookie } },
    );
    assert.equal(otherDetails.status, 404);
    const otherProcess = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: other.cookie } },
    );
    assert.equal(otherProcess.status, 404);
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(
            and(
              eq(documentChunks.documentId, uploaded.id),
              eq(documentChunks.userId, other.userId),
            ),
          )
      ).length,
      0,
    );
    const storageAccess = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/file`,
      { headers: { Cookie: other.cookie } },
    );
    assert.equal(storageAccess.status, 404);
    const directStorageAccess = await fetch(
      `${baseUrl}/uploads/${persisted.filePath}`,
      { headers: { Cookie: other.cookie } },
    );
    assert.equal(directStorageAccess.status, 404);

    const forgedOwner = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(createPdf("Cannot change owner"), { userId: other.userId }),
    );
    assert.equal(forgedOwner.status, 400);

    const callsBeforeIdempotentProcess = embeddingCallCount;
    const idempotentProcess = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: owner.cookie } },
    );
    assert.equal(idempotentProcess.status, 200);
    assert.equal(embeddingCallCount, callsBeforeIdempotentProcess);
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
      ).length,
      savedChunks.length,
    );

    const corrupted = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(Buffer.from("%PDF-1.4\nthis is not a valid PDF\n"), {
        fileName: "corrupted.pdf",
      }),
    );
    assert.equal(corrupted.status, 422);

    const emptyPdf = await upload(
      baseUrl,
      owner.cookie,
      pdfForm(createPdf("   "), { fileName: "empty-text.pdf" }),
    );
    assert.equal(emptyPdf.status, 422);

    const ownerListAfterFailures = await fetch(
      `${baseUrl}/api/documents`,
      { headers: { Cookie: owner.cookie } },
    );
    const failedRecords = (await ownerListAfterFailures.json()) as {
      documents: Array<{ id: string; status: string; fileName: string | null }>;
    };
    const failedUploads = failedRecords.documents.filter(
      (document) =>
        document.fileName === "corrupted.pdf" ||
        document.fileName === "empty-text.pdf",
    );
    assert.equal(failedUploads.length, 2);
    assert.ok(failedUploads.every((document) => document.status === "Failed"));
    const failedRows = await db
      .select({
        filePath: documents.filePath,
        extractedText: documents.extractedText,
      })
      .from(documents)
      .where(eq(documents.userId, owner.userId));
    assert.ok(
      failedRows
        .filter((document) => document.filePath !== persisted.filePath)
        .every(
          (document) =>
            document.filePath === null && document.extractedText === null,
        ),
    );

    const changedText = "Changed extracted source text. ".repeat(100);
    await db
      .update(documents)
      .set({ extractedText: changedText, status: "Failed" })
      .where(eq(documents.id, uploaded.id));
    failEmbeddingRequests = true;
    const callsBeforeFailure = embeddingCallCount;
    const failedRetry = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: owner.cookie } },
    );
    assert.equal(failedRetry.status, 502);
    assert.equal(embeddingCallCount, callsBeforeFailure + 1);
    const [failedRetryDocument] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, uploaded.id));
    assert.equal(failedRetryDocument.status, "Failed");
    assert.equal(failedRetryDocument.extractedText, changedText);
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
      ).length,
      savedChunks.length,
    );
    assert.deepEqual(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
          .orderBy(asc(documentChunks.chunkIndex))
      ).map((chunk) => chunk.content),
      savedChunks.map((chunk) => chunk.content),
    );

    failEmbeddingRequests = false;
    returnInvalidEmbeddingDimensions = true;
    const invalidDimensionsRetry = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: owner.cookie } },
    );
    assert.equal(invalidDimensionsRetry.status, 502);
    const [invalidDimensionsDocument] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, uploaded.id));
    assert.equal(invalidDimensionsDocument.status, "Failed");
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
      ).length,
      savedChunks.length,
    );

    returnInvalidEmbeddingDimensions = false;
    const retryResponse = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: owner.cookie } },
    );
    assert.equal(retryResponse.status, 200);
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
      ).length,
      (await splitDocumentText(changedText)).length,
    );
    const callsBeforeDuplicateRetry = embeddingCallCount;
    const duplicateRetry = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}/process`,
      { method: "POST", headers: { Cookie: owner.cookie } },
    );
    assert.equal(duplicateRetry.status, 200);
    assert.equal(embeddingCallCount, callsBeforeDuplicateRetry);

    const deleteResponse = await fetch(
      `${baseUrl}/api/documents/${uploaded.id}`,
      { method: "DELETE", headers: { Cookie: owner.cookie } },
    );
    assert.equal(deleteResponse.status, 204);
    assert.equal(existsSync(storedFile), false);
    assert.equal(
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.documentId, uploaded.id))
      ).length,
      0,
    );

    const remaining = await db
      .select()
      .from(documents)
      .where(eq(documents.userId, owner.userId));
    assert.ok(remaining.every((document) => document.extractedText === null));
  } finally {
    for (const userId of [firstUserId, secondUserId]) {
      if (userId) {
        const ownedDocuments = await db
          .select({ filePath: documents.filePath })
          .from(documents)
          .where(eq(documents.userId, userId));
        for (const document of ownedDocuments) {
          if (document.filePath && /^[0-9a-f-]+\.pdf$/i.test(document.filePath)) {
            try {
              await unlink(path.resolve(env.UPLOAD_DIR, document.filePath));
            } catch (error) {
              if (
                typeof error !== "object" ||
                error === null ||
                !("code" in error) ||
                error.code !== "ENOENT"
              ) {
                throw error;
              }
            }
          }
        }
        await db.delete(authSessions).where(eq(authSessions.userId, userId));
        await db.delete(users).where(eq(users.id, userId));
      }
    }

    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.closeAllConnections();
        server?.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await closeDatabaseConnection();
  }
});
