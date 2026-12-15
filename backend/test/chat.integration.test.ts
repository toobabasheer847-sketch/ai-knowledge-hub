import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { db, closeDatabaseConnection } from "../src/database/client";
import {
  authSessions,
  documents,
  documentChunks,
  users,
} from "../src/database/schema";
import {
  CHAT_MODEL,
  CHAT_QUESTION_MAX_LENGTH,
  createOpenRouterChatModel,
  NO_RELEVANT_CONTEXT_ANSWER,
  RAG_TOP_K,
  type ChatAnswerInput,
} from "../src/services/rag.service";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  createOpenRouterEmbeddings,
  getOpenRouterAPIKey,
} from "../src/services/document-chunks.service";
import { AppError } from "../src/errors/app-error";

test("missing OpenRouter credentials produce a safe service-unavailable error", () => {
  assert.throws(
    () => getOpenRouterAPIKey(undefined),
    (error: unknown) =>
      error instanceof AppError &&
      error.statusCode === 503 &&
      error.message === "OpenRouter API key is not configured.",
  );
});

test("OpenRouter LangChain factories initialize the configured models and endpoint", () => {
  const testKey = "test-openrouter-key";
  const embeddings = createOpenRouterEmbeddings(testKey);
  const chatModel = createOpenRouterChatModel(testKey);
  const embeddingClientConfig = Object.getOwnPropertyDescriptor(
    embeddings,
    "clientConfig",
  )?.value;

  assert.ok(
    typeof embeddingClientConfig === "object" &&
      embeddingClientConfig !== null,
  );
  assert.equal(Reflect.get(embeddingClientConfig, "apiKey"), testKey);
  assert.equal(
    Reflect.get(embeddingClientConfig, "baseURL"),
    env.OPENROUTER_BASE_URL,
  );
  assert.equal(Reflect.has(embeddingClientConfig, "timeout"), false);
  assert.equal(Reflect.has(embeddingClientConfig, "maxRetries"), false);
  assert.equal(embeddings.model, "openai/text-embedding-3-small");
  assert.equal(embeddings.dimensions, 1536);
  assert.equal(embeddings.timeout, 60_000);
  assert.equal(Reflect.get(embeddings.caller, "maxRetries"), 3);
  assert.equal(chatModel.apiKey, testKey);
  assert.equal(chatModel.model, "openai/gpt-4.1-mini");
  assert.equal(chatModel.clientConfig.apiKey, testKey);
  assert.equal(chatModel.clientConfig.baseURL, env.OPENROUTER_BASE_URL);
  assert.equal(env.OPENROUTER_BASE_URL, "https://openrouter.ai/api/v1");
});

const password = "Integration-test-password-2026";
let server: Server | undefined;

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
    name: "RAG Integration User",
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

function unitVector(coordinate: number): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  vector[coordinate] = 1;
  return vector;
}

test("PostgreSQL RAG integration with mocked providers enforces owner-scoped top-five retrieval and safe fallbacks", async () => {
  const ownerEmail = `chat-${randomUUID()}@example.test`;
  const otherEmail = `chat-${randomUUID()}@example.test`;
  let ownerId: string | undefined;
  let otherId: string | undefined;
  let embeddingMode:
    | "relevant"
    | "unrelated"
    | "services"
    | "location"
    | "fail"
    | "invalid" = "relevant";
  let embeddingCalls = 0;
  let lastEmbeddedQuestion: string | undefined;
  let answerMode: "success" | "context" | "fail" = "success";
  let answerCalls = 0;
  let lastAnswerInput: ChatAnswerInput | undefined;

  const embeddings: EmbeddingsInterface<number[]> = {
    async embedDocuments() {
      throw new Error("Document embedding should not be called by chat.");
    },
    async embedQuery(question) {
      embeddingCalls += 1;
      lastEmbeddedQuestion = question;
      if (embeddingMode === "fail") {
        throw new Error("Mock embedding provider failure.");
      }
      if (embeddingMode === "invalid") {
        return [1, 0];
      }
      if (embeddingMode === "services") {
        return unitVector(4);
      }
      if (embeddingMode === "location") {
        return unitVector(7);
      }
      return unitVector(embeddingMode === "relevant" ? 0 : 2);
    },
  };
  const createAnswer = () =>
    async (input: ChatAnswerInput): Promise<string> => {
      answerCalls += 1;
      lastAnswerInput = input;
      if (answerMode === "fail") {
        throw new Error("Mock LLM provider failure.");
      }
      if (answerMode === "context") {
        const context = JSON.parse(input.context) as Array<{ content: string }>;
        return context.map((chunk) => chunk.content).join("\n");
      }
      return "Supported answer from the uploaded policies.";
    };
  const app = createApp(() => embeddings, createAnswer);

  try {
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const unauthenticated = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the policy?" },
    );
    assert.equal(unauthenticated.status, 401);

    const owner = await registerAndLogin(baseUrl, ownerEmail);
    ownerId = owner.userId;
    const other = await registerAndLogin(baseUrl, otherEmail);
    otherId = other.userId;

    const noDocuments = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the policy?" },
      other.cookie,
    );
    assert.equal(noDocuments.status, 200);
    const noDocumentsPayload = (await noDocuments.json()) as {
      success: boolean;
      data: {
        conversation_id: string;
        answer: string;
        sources: unknown[];
      };
    };
    assert.equal(noDocumentsPayload.success, true);
    assert.match(noDocumentsPayload.data.conversation_id, /^[0-9a-f-]{36}$/i);
    assert.equal(noDocumentsPayload.data.answer, NO_RELEVANT_CONTEXT_ANSWER);
    assert.deepEqual(noDocumentsPayload.data.sources, []);
    assert.equal(embeddingCalls, 0);
    assert.equal(answerCalls, 0);

    const [policyA, policyB, pendingPolicy] = await db
      .insert(documents)
      .values([
        {
          userId: owner.userId,
          title: "Annual Leave Policy.pdf",
          status: "Completed",
          extractedText: "Owner policy content.",
        },
        {
          userId: owner.userId,
          title: "Benefits Guide.pdf",
          status: "Completed",
          extractedText: "Owner benefits content.",
        },
        {
          userId: owner.userId,
          title: "Still Processing.pdf",
          status: "Processing",
          extractedText: "Not available yet.",
        },
      ])
      .returning({ id: documents.id, title: documents.title });
    const [otherDocument] = await db
      .insert(documents)
      .values({
        userId: other.userId,
        title: "Private Other-User Policy.pdf",
        status: "Completed",
        extractedText: "Private content.",
      })
      .returning({ id: documents.id, title: documents.title });
    const [brightPathDocument] = await db
      .insert(documents)
      .values({
        userId: owner.userId,
        title: "BrightPath Digital.pdf",
        status: "Completed",
        extractedText:
          "BrightPath Digital provides Web Application Development, Workflow Automation, Data Reporting, and is located in Lahore, Pakistan.",
      })
      .returning({ id: documents.id, title: documents.title });

    const matchingChunks = [
      ...[0, 1, 2].map((chunkIndex) => ({
        documentId: policyA.id,
        userId: owner.userId,
        content: `POLICY_A_CHUNK_${chunkIndex}`,
        embedding: unitVector(0),
        chunkIndex,
      })),
      ...[0, 1, 2].map((chunkIndex) => ({
        documentId: policyB.id,
        userId: owner.userId,
        content: `POLICY_B_CHUNK_${chunkIndex}`,
        embedding: unitVector(0),
        chunkIndex,
      })),
      {
        documentId: policyA.id,
        userId: owner.userId,
        content: "IRRELEVANT_OWNER_CHUNK",
        embedding: unitVector(1),
        chunkIndex: 10,
      },
      {
        documentId: pendingPolicy.id,
        userId: owner.userId,
        content: "PROCESSING_DOCUMENT_CHUNK",
        embedding: unitVector(0),
        chunkIndex: 0,
      },
      {
        documentId: otherDocument.id,
        userId: other.userId,
        content: "PRIVATE_OTHER_USER_CHUNK",
        embedding: unitVector(0),
        chunkIndex: 0,
      },
      {
        documentId: brightPathDocument.id,
        userId: owner.userId,
        content: "BrightPath Digital provides Web Application Development.",
        embedding: unitVector(5),
        chunkIndex: 0,
      },
      {
        documentId: brightPathDocument.id,
        userId: owner.userId,
        content: "BrightPath Digital provides Workflow Automation.",
        embedding: unitVector(4),
        chunkIndex: 1,
      },
      {
        documentId: brightPathDocument.id,
        userId: owner.userId,
        content: "BrightPath Digital provides Data Reporting.",
        embedding: unitVector(5),
        chunkIndex: 2,
      },
      {
        documentId: brightPathDocument.id,
        userId: owner.userId,
        content: "UNRELATED_NEIGHBOR_CHUNK",
        embedding: unitVector(6),
        chunkIndex: 3,
      },
      {
        documentId: brightPathDocument.id,
        userId: owner.userId,
        content: "BrightPath Digital office location: Lahore, Pakistan.",
        embedding: unitVector(7),
        chunkIndex: 5,
      },
    ];
    await db.insert(documentChunks).values(matchingChunks);

    assert.equal(EMBEDDING_MODEL, "openai/text-embedding-3-small");
    assert.equal(CHAT_MODEL, "openai/gpt-4.1-mini");
    assert.equal(RAG_TOP_K, 5);

    const validResponse = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What does the leave policy say?" },
      owner.cookie,
    );
    assert.equal(validResponse.status, 200);
    const validPayload = (await validResponse.json()) as {
      success: boolean;
      data: {
        conversation_id: string;
        answer: string;
        sources: Array<{ document_id: string; document_title: string }>;
      };
    };
    assert.equal(validPayload.success, true);
    assert.match(validPayload.data.conversation_id ?? "", /^[0-9a-f-]{36}$/i);
    assert.equal(
      validPayload.data.answer,
      "Supported answer from the uploaded policies.",
    );
    assert.deepEqual(
      validPayload.data.sources.map((source) => source.document_id).sort(),
      [policyA.id, policyB.id].sort(),
    );
    assert.deepEqual(
      validPayload.data.sources.map((source) => source.document_title).sort(),
      [policyA.title, policyB.title].sort(),
    );
    assert.equal(embeddingCalls, 1);
    assert.equal(lastEmbeddedQuestion, "What does the leave policy say?");
    assert.equal(answerCalls, 1);
    assert.ok(lastAnswerInput);
    const context = JSON.parse(lastAnswerInput.context) as Array<{
      document_id: string;
      document_title: string;
      chunk_index: number;
      content: string;
      is_context_neighbor: boolean;
    }>;
    assert.ok(context.length >= RAG_TOP_K);
    assert.equal(
      context.filter((chunk) => !chunk.is_context_neighbor).length,
      RAG_TOP_K,
    );
    assert.ok(context.every((chunk) => chunk.document_id !== otherDocument.id));
    assert.ok(context.every((chunk) => chunk.document_id !== pendingPolicy.id));
    assert.ok(context.every((chunk) => chunk.content !== "IRRELEVANT_OWNER_CHUNK"));
    assert.ok(context.every((chunk) => chunk.content !== "PRIVATE_OTHER_USER_CHUNK"));
    assert.ok(context.every((chunk) => chunk.chunk_index >= 0));
    assert.ok(
      context.every((chunk) =>
        [policyA.id, policyB.id].includes(chunk.document_id),
      ),
    );

    embeddingMode = "unrelated";
    const unrelated = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the unrelated topic?" },
      owner.cookie,
    );
    assert.equal(unrelated.status, 200);
    const unrelatedPayload = (await unrelated.json()) as {
      data: { answer: string; sources: unknown[] };
    };
    assert.equal(unrelatedPayload.data.answer, NO_RELEVANT_CONTEXT_ANSWER);
    assert.deepEqual(unrelatedPayload.data.sources, []);
    assert.equal(answerCalls, 1);

    embeddingMode = "services";
    answerMode = "context";
    const servicesResponse = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: null,
        question: "What services does BrightPath Digital provide?",
      },
      owner.cookie,
    );
    assert.equal(servicesResponse.status, 200);
    const servicesPayload = (await servicesResponse.json()) as {
      data: {
        answer: string;
        sources: Array<{ document_id: string; document_title: string }>;
      };
    };
    for (const service of [
      "Web Application Development",
      "Workflow Automation",
      "Data Reporting",
    ]) {
      assert.match(servicesPayload.data.answer, new RegExp(service));
    }
    assert.deepEqual(servicesPayload.data.sources, [
      {
        document_id: brightPathDocument.id,
        document_title: brightPathDocument.title,
      },
    ]);
    assert.ok(lastAnswerInput);
    const serviceContext = JSON.parse(lastAnswerInput.context) as Array<{
      chunk_index: number;
      content: string;
      is_context_neighbor: boolean;
    }>;
    assert.deepEqual(
      serviceContext.map((chunk) => chunk.chunk_index),
      [0, 1, 2],
    );
    assert.ok(serviceContext.some((chunk) => chunk.is_context_neighbor));
    assert.ok(
      serviceContext.every(
        (chunk) => chunk.content !== "UNRELATED_NEIGHBOR_CHUNK",
      ),
    );
    assert.equal(
      lastEmbeddedQuestion,
      "What services does BrightPath Digital provide?",
    );

    embeddingMode = "location";
    const locationResponse = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: null,
        question: "What is BrightPath Digital's office location?",
      },
      owner.cookie,
    );
    assert.equal(locationResponse.status, 200);
    const locationPayload = (await locationResponse.json()) as {
      data: {
        answer: string;
        sources: Array<{ document_id: string; document_title: string }>;
      };
    };
    assert.match(locationPayload.data.answer, /Lahore, Pakistan/);
    assert.deepEqual(locationPayload.data.sources, [
      {
        document_id: brightPathDocument.id,
        document_title: brightPathDocument.title,
      },
    ]);

    const answerCallsBeforeMissingFact = answerCalls;
    embeddingMode = "unrelated";
    const missingBudgetResponse = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: null,
        question: "What is BrightPath Digital's annual marketing budget?",
      },
      owner.cookie,
    );
    assert.equal(missingBudgetResponse.status, 200);
    const missingBudgetPayload = (await missingBudgetResponse.json()) as {
      data: { answer: string; sources: unknown[] };
    };
    assert.equal(
      missingBudgetPayload.data.answer,
      NO_RELEVANT_CONTEXT_ANSWER,
    );
    assert.deepEqual(missingBudgetPayload.data.sources, []);
    assert.equal(answerCalls, answerCallsBeforeMissingFact);

    answerMode = "success";
    embeddingMode = "relevant";

    const validationCases: Array<{ body: unknown; status: number }> = [
      { body: { conversation_id: null, question: "" }, status: 400 },
      { body: { conversation_id: null, question: "  " }, status: 400 },
      { body: { conversation_id: null, question: "x".repeat(CHAT_QUESTION_MAX_LENGTH + 1) }, status: 400 },
      { body: { question: "missing conversation ID" }, status: 400 },
      { body: { conversation_id: "not-supported", question: "question" }, status: 400 },
    ];
    for (const validationCase of validationCases) {
      const invalid = await postJson(
        baseUrl,
        "/api/chat",
        validationCase.body,
        owner.cookie,
      );
      assert.equal(invalid.status, validationCase.status);
    }

    embeddingMode = "fail";
    const embeddingFailure = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the leave policy?" },
      owner.cookie,
    );
    assert.equal(embeddingFailure.status, 502);
    assert.match(
      ((await embeddingFailure.json()) as { error: string }).error,
      /embedding/i,
    );

    embeddingMode = "invalid";
    const invalidEmbedding = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the leave policy?" },
      owner.cookie,
    );
    assert.equal(invalidEmbedding.status, 502);

    embeddingMode = "relevant";
    answerMode = "fail";
    const answerFailure = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What is the leave policy?" },
      owner.cookie,
    );
    assert.equal(answerFailure.status, 502);
    assert.match(
      ((await answerFailure.json()) as { error: string }).error,
      /answer/i,
    );
  } finally {
    for (const userId of [ownerId, otherId]) {
      if (userId) {
        await db.delete(authSessions).where(eq(authSessions.userId, userId));
        await db.delete(users).where(eq(users.id, userId));
      }
    }
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await closeDatabaseConnection();
  }
});
