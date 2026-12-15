import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { and, asc, eq } from "drizzle-orm";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import ExcelJS from "exceljs";
import JSZip from "jszip";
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
  cookie?: string,
): Promise<Response> {
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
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

function documentForm(
  content: Buffer,
  fileName: string,
  options: { mimeType?: string; title?: string } = {},
): FormData {
  const form = new FormData();
  form.append(
    "file",
    new Blob([content], { type: options.mimeType ?? "application/octet-stream" }),
    fileName,
  );
  form.append("title", options.title ?? fileName);
  return form;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function createDocx(content: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  archive.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  archive.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${escapeXml(content)}</w:t></w:r></w:p><w:sectPr/></w:body>
</w:document>`,
  );
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

async function createXlsx(includeRows = true): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  if (includeRows) {
    const regionalSales = workbook.addWorksheet("Regional Sales");
    regionalSales.addRows([
      ["Region", "Revenue", "Notes"],
      ["North", 125, "XLSX_RAG_MARKER"],
      ["South", null, ""],
    ]);
    const reference = workbook.addWorksheet("Reference");
    reference.addRows([
      ["Key", "Value"],
      ["Owner", "Integration test"],
    ]);
    workbook.addWorksheet("Empty Sheet");
  } else {
    workbook.addWorksheet("Empty Sheet");
  }
  const content = await workbook.xlsx.writeBuffer();
  return Buffer.from(content);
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
  const formatEmbeddingCoordinates: Record<string, number> = {
    DOCX_RAG_MARKER: 1,
    XLSX_RAG_MARKER: 2,
    CSV_RAG_MARKER: 3,
    TXT_RAG_MARKER: 4,
  };
  const unitVector = (coordinate: number) => {
    const vector = Array.from({ length: 1536 }, () => 0);
    vector[coordinate] = 1;
    return vector;
  };
  const embeddings: EmbeddingsInterface<number[]> = {
    async embedDocuments(texts) {
      embeddingCallCount += 1;
      if (failEmbeddingRequests) {
        throw new Error("Mock OpenRouter rate limit.");
      }

      return texts.map((text, index) => {
        if (returnInvalidEmbeddingDimensions) {
          return Array.from({ length: 1535 }, () => 0);
        }
        const marker = Object.keys(formatEmbeddingCoordinates).find((value) =>
          text.includes(value),
        );
        return unitVector(
          marker ? formatEmbeddingCoordinates[marker] : index === 0 ? 0 : 5,
        );
      });
    },
    async embedQuery(question) {
      const marker = Object.keys(formatEmbeddingCoordinates).find((value) =>
        question.includes(value),
      );
      return unitVector(
        marker ? formatEmbeddingCoordinates[marker] : 0,
      );
    },
  };
  const app = createApp(
    () => embeddings,
    () => async () => "Retrieved answer from the uploaded document.",
  );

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

    const unsupportedLegacyWord = await upload(
      baseUrl,
      owner.cookie,
      documentForm(Buffer.from("Legacy Word format"), "legacy.doc"),
    );
    assert.equal(unsupportedLegacyWord.status, 400);
    const unsupportedLegacyExcel = await upload(
      baseUrl,
      owner.cookie,
      documentForm(Buffer.from("Legacy Excel format"), "legacy.xls"),
    );
    assert.equal(unsupportedLegacyExcel.status, 400);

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

    const formatFixtures = [
      {
        fileName: "quarterly-notes.docx",
        buffer: await createDocx(
          "DOCX_RAG_MARKER — DOCX text extraction fixture.",
        ),
        expectedText: "DOCX_RAG_MARKER",
        ragQuestion: "Find DOCX_RAG_MARKER",
        mimeType: "application/octet-stream",
      },
      {
        fileName: "regional-sales.xlsx",
        buffer: await createXlsx(),
        expectedText: "Sheet: Regional Sales",
        ragQuestion: "Find XLSX_RAG_MARKER",
        mimeType: "text/plain",
      },
      {
        fileName: "regional-sales.csv",
        buffer: Buffer.from(
          "Region,Revenue,Notes\nNorth,125,CSV_RAG_MARKER\nSouth,,",
          "utf8",
        ),
        expectedText: "Headers: \"Region\" | \"Revenue\" | \"Notes\"",
        ragQuestion: "Find CSV_RAG_MARKER",
        mimeType: "application/octet-stream",
      },
      {
        fileName: "meeting-notes.txt",
        buffer: Buffer.from("TXT_RAG_MARKER — résumé notes.", "utf8"),
        expectedText: "TXT_RAG_MARKER — résumé",
        ragQuestion: "Find TXT_RAG_MARKER",
        mimeType: "application/pdf",
      },
    ];
    const uploadedFormats: Array<{
      id: string;
      title: string;
      fileName: string;
      extractedText: string;
    }> = [];
    for (const fixture of formatFixtures) {
      const formatResponse = await upload(
        baseUrl,
        owner.cookie,
        documentForm(fixture.buffer, fixture.fileName, {
          mimeType: fixture.mimeType,
        }),
      );
      const formatResponseText = await formatResponse.text();
      assert.equal(formatResponse.status, 201, formatResponseText);
      const formatPayload = JSON.parse(formatResponseText) as {
        document: typeof documents.$inferSelect;
      };
      const formatDocument = formatPayload.document;
      assert.equal(formatDocument.fileName, fixture.fileName);
      assert.equal(formatDocument.status, "Completed");
      const extractedText = formatDocument.extractedText;
      assert.ok(extractedText);
      assert.ok(extractedText.includes(fixture.expectedText));
      uploadedFormats.push({
        id: formatDocument.id,
        title: formatDocument.title,
        fileName: fixture.fileName,
        extractedText,
      });

      const [storedFormat] = await db
        .select({ filePath: documents.filePath })
        .from(documents)
        .where(eq(documents.id, formatDocument.id));
      assert.ok(storedFormat.filePath);
      assert.match(
        storedFormat.filePath,
        new RegExp(`^[0-9a-f-]+\\.${fixture.fileName.split(".").pop()}$`, "i"),
      );
      const formatChunks = await db
        .select()
        .from(documentChunks)
        .where(eq(documentChunks.documentId, formatDocument.id))
        .orderBy(asc(documentChunks.chunkIndex));
      assert.deepEqual(
        formatChunks.map((chunk) => chunk.content),
        await splitDocumentText(formatDocument.extractedText),
      );
      assert.ok(
        formatChunks.every(
          (chunk) =>
            chunk.userId === owner.userId && chunk.embedding.length === 1536,
        ),
      );
    }

    const traversalNameUpload = await upload(
      baseUrl,
      owner.cookie,
      documentForm(
        Buffer.from("Safe stored filename.", "utf8"),
        "..\\..\\outside.txt",
      ),
    );
    assert.equal(traversalNameUpload.status, 201);
    const traversalPayload = (await traversalNameUpload.json()) as {
      document: typeof documents.$inferSelect;
    };
    assert.equal(traversalPayload.document.fileName, "outside.txt");
    const [traversalStoredDocument] = await db
      .select({ filePath: documents.filePath })
      .from(documents)
      .where(eq(documents.id, traversalPayload.document.id));
    assert.match(
      traversalStoredDocument.filePath ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.txt$/i,
    );
    uploadedFormats.push({
      id: traversalPayload.document.id,
      title: traversalPayload.document.title,
      fileName: "outside.txt",
      extractedText: traversalPayload.document.extractedText ?? "",
    });

    const workbookText = uploadedFormats.find((doc) =>
      doc.fileName.endsWith(".xlsx"),
    )?.extractedText ?? "";
    assert.match(workbookText, /Sheet: Reference/);
    assert.match(workbookText, /Sheet: Empty Sheet\nNo populated rows\./);
    assert.match(workbookText, /Headers: "Region" \| "Revenue" \| "Notes"/);
    assert.match(workbookText, /Row 3:.*"South".*\(empty\)/);
    const csvText = uploadedFormats.find((doc) =>
      doc.fileName.endsWith(".csv"),
    )?.extractedText ?? "";
    assert.match(csvText, /Row 3:.*"South".*\(empty\)/);

    for (const fixture of formatFixtures) {
      const uploadedFormat = uploadedFormats.find(
        (doc) => doc.fileName === fixture.fileName,
      );
      assert.ok(uploadedFormat);
      const ragResponse = await postJson(
        baseUrl,
        "/api/chat",
        { conversation_id: null, question: fixture.ragQuestion },
        owner.cookie,
      );
      assert.equal(ragResponse.status, 200);
      const ragPayload = (await ragResponse.json()) as {
        data: {
          answer: string;
          sources: Array<{ document_id: string; document_title: string }>;
        };
      };
      assert.equal(
        ragPayload.data.answer,
        "Retrieved answer from the uploaded document.",
      );
      assert.deepEqual(ragPayload.data.sources, [
        {
          document_id: uploadedFormat.id,
          document_title: uploadedFormat.title,
        },
      ]);
    }

    const otherFormatDetails = await fetch(
      `${baseUrl}/api/documents/${uploadedFormats[0].id}`,
      { headers: { Cookie: other.cookie } },
    );
    assert.equal(otherFormatDetails.status, 404);
    const otherFormatProcess = await fetch(
      `${baseUrl}/api/documents/${uploadedFormats[0].id}/process`,
      { method: "POST", headers: { Cookie: other.cookie } },
    );
    assert.equal(otherFormatProcess.status, 404);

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
    const listedPdf = listed.documents.find(
      (document) => document.id === uploaded.id,
    );
    assert.ok(listedPdf);
    assert.equal("extractedText" in listedPdf, false);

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
    const emptyTextFile = await upload(
      baseUrl,
      owner.cookie,
      documentForm(Buffer.alloc(0), "empty.txt"),
    );
    assert.equal(emptyTextFile.status, 400);

    const corruptedDocx = await upload(
      baseUrl,
      owner.cookie,
      documentForm(
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff]),
        "corrupted.docx",
      ),
    );
    assert.equal(corruptedDocx.status, 422);

    const invalidUtf8Text = await upload(
      baseUrl,
      owner.cookie,
      documentForm(Buffer.from([0xff, 0xfe, 0x00]), "invalid-encoding.txt"),
    );
    assert.equal(invalidUtf8Text.status, 422);

    const malformedCsv = await upload(
      baseUrl,
      owner.cookie,
      documentForm(
        Buffer.from('Column,Value\n"unfinished', "utf8"),
        "malformed.csv",
      ),
    );
    assert.equal(malformedCsv.status, 422);

    const emptyWorkbook = await upload(
      baseUrl,
      owner.cookie,
      documentForm(await createXlsx(false), "empty.xlsx"),
    );
    assert.equal(emptyWorkbook.status, 422);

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
    const expectedFailedFileNames = [
      "corrupted.pdf",
      "empty-text.pdf",
      "corrupted.docx",
      "invalid-encoding.txt",
      "malformed.csv",
      "empty.xlsx",
    ];
    const failedUploads = failedRecords.documents.filter(
      (document) => expectedFailedFileNames.includes(document.fileName ?? ""),
    );
    assert.equal(failedUploads.length, expectedFailedFileNames.length);
    assert.ok(failedUploads.every((document) => document.status === "Failed"));
    const failedRows = await db
      .select({
        filePath: documents.filePath,
        extractedText: documents.extractedText,
        fileName: documents.fileName,
      })
      .from(documents)
      .where(eq(documents.userId, owner.userId));
    assert.ok(
      failedRows
        .filter((document) =>
          expectedFailedFileNames.includes(document.fileName ?? ""),
        )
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

    for (const formatDocument of uploadedFormats) {
      const [storedFormat] = await db
        .select({ filePath: documents.filePath })
        .from(documents)
        .where(eq(documents.id, formatDocument.id));
      assert.ok(storedFormat.filePath);
      const storedFormatFile = path.resolve(
        env.UPLOAD_DIR,
        storedFormat.filePath,
      );
      const formatDeleteResponse = await fetch(
        `${baseUrl}/api/documents/${formatDocument.id}`,
        { method: "DELETE", headers: { Cookie: owner.cookie } },
      );
      assert.equal(formatDeleteResponse.status, 204);
      assert.equal(existsSync(storedFormatFile), false);
      assert.equal(
        (
          await db
            .select()
            .from(documentChunks)
            .where(eq(documentChunks.documentId, formatDocument.id))
        ).length,
        0,
      );
    }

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
          if (
            document.filePath &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:pdf|docx|xlsx|csv|txt)$/i.test(
              document.filePath,
            )
          ) {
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
