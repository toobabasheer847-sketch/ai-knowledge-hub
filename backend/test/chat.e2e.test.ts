import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { env } from "../src/config/env";
import { createApp } from "../src/app";
import { closeDatabaseConnection, db } from "../src/database/client";
import { documents, users } from "../src/database/schema";
import { NO_RELEVANT_CONTEXT_ANSWER } from "../src/services/rag.service";

function createPdf(content: string): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${content}) Tj ET`;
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

test(
  "real OpenRouter RAG end-to-end uses an uploaded PDF and returns grounded PostgreSQL sources",
  {
    skip:
      !env.OPENROUTER_API_KEY ||
      env.OPENROUTER_API_KEY === "your-openrouter-api-key"
        ? "Configure a valid OPENROUTER_API_KEY to run live-provider tests."
        : false,
    timeout: 180_000,
  },
  async () => {
    const email = `chat-e2e-${randomUUID()}@example.test`;
    const documentTitle = `Annual Leave Policy ${randomUUID()}.pdf`;
    const policyText =
      "Annual leave policy: full-time employees receive exactly 20 paid annual leave days each calendar year. Employees must submit leave requests to their manager at least 10 business days in advance.";
    const app = createApp();
    let server: Server | undefined;

    try {
      await new Promise<void>((resolve) => {
        server = app.listen(0, resolve);
      });
      const address = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const registration = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "RAG End-to-End User",
          email,
          password: "Integration-test-password-2026",
        }),
      });
      assert.equal(registration.status, 201);

      const login = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: "Integration-test-password-2026",
        }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie");
      assert.ok(cookie);
      const authCookie = cookie.split(";")[0];

      const form = new FormData();
      form.append(
        "file",
        new Blob([createPdf(policyText)], { type: "application/pdf" }),
        "annual-leave-policy.pdf",
      );
      form.append("title", documentTitle);
      const upload = await fetch(`${baseUrl}/api/documents/upload`, {
        method: "POST",
        headers: { Cookie: authCookie },
        body: form,
      });
      const uploadText = await upload.text();
      assert.equal(upload.status, 201, uploadText);
      const uploaded = JSON.parse(uploadText) as {
        document: { id: string; title: string; status: string };
      };
      assert.equal(uploaded.document.status, "Completed");
      assert.equal(uploaded.document.title, documentTitle);

      const answerResponse = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: authCookie,
        },
        body: JSON.stringify({
          conversation_id: null,
          question: "How many paid annual leave days do full-time employees receive?",
        }),
      });
      assert.equal(answerResponse.status, 200);
      const answerPayload = (await answerResponse.json()) as {
        success: boolean;
        data: {
          conversation_id: string;
          answer: string;
          sources: Array<{ document_id: string; document_title: string }>;
        };
      };
      assert.equal(answerPayload.success, true);
      assert.match(answerPayload.data.conversation_id, /^[0-9a-f-]{36}$/i);
      assert.match(answerPayload.data.answer, /\b20\b/);
      assert.deepEqual(answerPayload.data.sources, [
        {
          document_id: uploaded.document.id,
          document_title: documentTitle,
        },
      ]);

      const unrelatedResponse = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: authCookie,
        },
        body: JSON.stringify({
          conversation_id: null,
          question: "What is the chemical formula for ozone?",
        }),
      });
      assert.equal(unrelatedResponse.status, 200);
      const unrelatedPayload = (await unrelatedResponse.json()) as {
        data: { answer: string; sources: unknown[] };
      };
      assert.equal(
        unrelatedPayload.data.answer,
        NO_RELEVANT_CONTEXT_ANSWER,
      );
      assert.deepEqual(unrelatedPayload.data.sources, []);
    } finally {
      const [testUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (testUser) {
        const ownedDocuments = await db
          .select({ filePath: documents.filePath })
          .from(documents)
          .where(eq(documents.userId, testUser.id));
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
        await db.delete(users).where(eq(users.id, testUser.id));
      }
      if (server) {
        await new Promise<void>((resolve, reject) => {
          server?.closeAllConnections();
          server?.close((error) => (error ? reject(error) : resolve()));
        });
      }
      await closeDatabaseConnection();
    }
  },
);
