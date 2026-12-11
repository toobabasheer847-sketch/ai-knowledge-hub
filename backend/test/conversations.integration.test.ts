import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { test } from "node:test";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { closeDatabaseConnection, db } from "../src/database/client";
import {
  authSessions,
  conversations,
  documents,
  documentChunks,
  messages,
  users,
} from "../src/database/schema";
import type { ChatAnswerInput } from "../src/services/rag.service";
import { EMBEDDING_DIMENSIONS } from "../src/services/document-chunks.service";

const password = "Conversation-integration-password-2026";
let server: Server | undefined;

async function postJson(
  baseUrl: string,
  route: string,
  body?: unknown,
  cookie?: string,
): Promise<Response> {
  return fetch(`${baseUrl}${route}`, {
    method: "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function registerAndLogin(
  baseUrl: string,
  email: string,
): Promise<{ cookie: string; userId: string }> {
  const registration = await postJson(baseUrl, "/api/auth/register", {
    name: "Conversation Integration User",
    email,
    password,
  });
  assert.equal(registration.status, 201);
  const login = await postJson(baseUrl, "/api/auth/login", { email, password });
  assert.equal(login.status, 200);
  const payload = (await login.json()) as { user: { id: string } };
  const cookie = login.headers.get("set-cookie");
  assert.ok(cookie);
  return { cookie: cookie.split(";")[0], userId: payload.user.id };
}

function unitVector(index: number): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  vector[index] = 1;
  return vector;
}

test("conversation APIs enforce ownership and chat persists complete turns atomically", async () => {
  const ownerEmail = `conversations-${randomUUID()}@example.test`;
  const otherEmail = `conversations-${randomUUID()}@example.test`;
  let ownerId: string | undefined;
  let otherId: string | undefined;
  let embeddingMode: "success" | "failure" = "success";
  let chatMode: "success" | "failure" = "success";
  let embeddingQueries: string[] = [];
  let answerInputs: ChatAnswerInput[] = [];

  const embeddings: EmbeddingsInterface<number[]> = {
    async embedDocuments() {
      return [];
    },
    async embedQuery(question) {
      embeddingQueries.push(question);
      if (embeddingMode === "failure") {
        throw new Error("Provider failure must not persist a turn.");
      }
      return unitVector(0);
    },
  };
  const app = createApp(
    () => embeddings,
    () => async (input) => {
      answerInputs.push(input);
      if (chatMode === "failure") {
        throw new Error("Provider failure must not persist a turn.");
      }
      return answerInputs.length === 1
        ? "The policy provides 20 leave days."
        : "Eligibility requires full-time employment.";
    },
  );

  try {
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    assert.equal(
      (await fetch(`${baseUrl}/api/conversations`)).status,
      401,
    );
    assert.equal(
      (await postJson(baseUrl, "/api/conversations")).status,
      401,
    );
    const unauthenticatedId = randomUUID();
    assert.equal(
      (await fetch(`${baseUrl}/api/conversations/${unauthenticatedId}`)).status,
      401,
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/conversations/${unauthenticatedId}/messages`,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/conversations/${unauthenticatedId}`, {
          method: "DELETE",
        })
      ).status,
      401,
    );

    const owner = await registerAndLogin(
      baseUrl,
      ownerEmail,
    );
    ownerId = owner.userId;
    const other = await registerAndLogin(
      baseUrl,
      otherEmail,
    );
    otherId = other.userId;

    const ownerCreated = await postJson(
      baseUrl,
      "/api/conversations",
      undefined,
      owner.cookie,
    );
    assert.equal(ownerCreated.status, 201);
    const ownerConversationPayload = (await ownerCreated.json()) as {
      success: boolean;
      data: { id: string; title: string; createdAt: string };
    };
    const ownerConversation = ownerConversationPayload.data;
    assert.equal(ownerConversationPayload.success, true);
    assert.match(ownerConversation.id, /^[0-9a-f-]{36}$/i);
    assert.equal(ownerConversation.title, "New conversation");
    assert.ok(Number.isFinite(Date.parse(ownerConversation.createdAt)));

    await new Promise((resolve) => setTimeout(resolve, 5));
    const secondOwnerCreated = await postJson(
      baseUrl,
      "/api/conversations",
      undefined,
      owner.cookie,
    );
    assert.equal(secondOwnerCreated.status, 201);
    const secondOwnerConversation = (
      (await secondOwnerCreated.json()) as {
        data: { id: string };
      }
    ).data;

    const otherCreated = await postJson(
      baseUrl,
      "/api/conversations",
      undefined,
      other.cookie,
    );
    assert.equal(otherCreated.status, 201);
    const otherConversation = (
      (await otherCreated.json()) as {
        data: { id: string };
      }
    ).data;

    const ownerList = await fetch(`${baseUrl}/api/conversations`, {
      headers: { Cookie: owner.cookie },
    });
    assert.equal(ownerList.status, 200);
    const listed = (await ownerList.json()) as {
      data: Array<{ id: string; title: string; createdAt: string }>;
    };
    assert.deepEqual(
      listed.data.map((item) => item.id),
      [secondOwnerConversation.id, ownerConversation.id],
    );

    const ownerDetails = await fetch(
      `${baseUrl}/api/conversations/${ownerConversation.id}`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(ownerDetails.status, 200);
    const emptyMessages = await fetch(
      `${baseUrl}/api/conversations/${ownerConversation.id}/messages`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(emptyMessages.status, 200);
    assert.deepEqual((await emptyMessages.json() as { data: unknown[] }).data, []);

    for (const route of [
      `/api/conversations/${otherConversation.id}`,
      `/api/conversations/${otherConversation.id}/messages`,
    ]) {
      const inaccessible = await fetch(`${baseUrl}${route}`, {
        headers: { Cookie: owner.cookie },
      });
      assert.equal(inaccessible.status, 404);
    }
    const invalidId = await fetch(`${baseUrl}/api/conversations/not-a-uuid`, {
      headers: { Cookie: owner.cookie },
    });
    assert.equal(invalidId.status, 400);
    const crossUserDelete = await fetch(
      `${baseUrl}/api/conversations/${otherConversation.id}`,
      { method: "DELETE", headers: { Cookie: owner.cookie } },
    );
    assert.equal(crossUserDelete.status, 404);

    const [document] = await db
      .insert(documents)
      .values({
        userId: owner.userId,
        title: "Annual Leave Policy.pdf",
        status: "Completed",
      })
      .returning({ id: documents.id, title: documents.title });
    await db.insert(documentChunks).values({
      documentId: document.id,
      userId: owner.userId,
      content: "Full-time employees receive 20 paid leave days.",
      embedding: unitVector(0),
      chunkIndex: 0,
    });

    const firstQuestion = "What is the annual leave policy?";
    const firstAnswer = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: ownerConversation.id,
        question: firstQuestion,
      },
      owner.cookie,
    );
    assert.equal(firstAnswer.status, 200);
    const firstPayload = (await firstAnswer.json()) as {
      success: boolean;
      data: {
        conversation_id: string;
        answer: string;
        sources: Array<{ document_id: string; document_title: string }>;
      };
    };
    assert.equal(firstPayload.success, true);
    assert.equal(firstPayload.data.conversation_id, ownerConversation.id);
    assert.equal(firstPayload.data.answer, "The policy provides 20 leave days.");
    assert.deepEqual(firstPayload.data.sources, [
      { document_id: document.id, document_title: document.title },
    ]);

    const secondQuestion = "Can you explain eligibility?";
    const secondAnswer = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: ownerConversation.id,
        question: secondQuestion,
      },
      owner.cookie,
    );
    assert.equal(secondAnswer.status, 200);
    assert.equal(
      ((await secondAnswer.json()) as { data: { conversation_id: string } }).data
        .conversation_id,
      ownerConversation.id,
    );
    assert.equal(answerInputs.length, 2);
    assert.deepEqual(answerInputs[1].conversationContext, [
      { role: "user", content: firstQuestion },
      { role: "assistant", content: "The policy provides 20 leave days." },
    ]);
    assert.match(embeddingQueries[1], /annual leave policy/i);
    assert.match(embeddingQueries[1], /eligibility/i);

    const loadedMessages = await fetch(
      `${baseUrl}/api/conversations/${ownerConversation.id}/messages`,
      { headers: { Cookie: owner.cookie } },
    );
    const messagePayload = (await loadedMessages.json()) as {
      data: Array<{
        id: string;
        role: string;
        content: string;
        sources: Array<{ document_id: string; document_title: string }>;
        createdAt: string;
      }>;
    };
    assert.deepEqual(
      messagePayload.data.map((message) => message.role),
      ["user", "assistant", "user", "assistant"],
    );
    assert.deepEqual(messagePayload.data.map((message) => message.content), [
      firstQuestion,
      "The policy provides 20 leave days.",
      secondQuestion,
      "Eligibility requires full-time employment.",
    ]);
    assert.deepEqual(messagePayload.data[1]?.sources, [
      { document_id: document.id, document_title: document.title },
    ]);
    assert.deepEqual(messagePayload.data[0]?.sources, []);
    assert.ok(
      messagePayload.data.every((message) =>
        Number.isFinite(Date.parse(message.createdAt)),
      ),
    );
    const [updatedConversation] = await db
      .select({ title: conversations.title })
      .from(conversations)
      .where(eq(conversations.id, ownerConversation.id));
    assert.equal(updatedConversation.title, firstQuestion);

    const beforeFailureCount = messagePayload.data.length;
    chatMode = "failure";
    const llmFailure = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: ownerConversation.id,
        question: "This answer must not be stored.",
      },
      owner.cookie,
    );
    assert.equal(llmFailure.status, 502);
    const afterLlmFailure = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, ownerConversation.id));
    assert.equal(afterLlmFailure.length, beforeFailureCount);

    chatMode = "success";
    embeddingMode = "failure";
    const beforeNewConversationCount = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.userId, owner.userId));
    const embeddingFailure = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "Do not create a partial conversation." },
      owner.cookie,
    );
    assert.equal(embeddingFailure.status, 502);
    const afterNewConversationCount = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.userId, owner.userId));
    assert.equal(afterNewConversationCount.length, beforeNewConversationCount.length);

    embeddingMode = "success";
    const autoCreatedAnswer = await postJson(
      baseUrl,
      "/api/chat",
      { conversation_id: null, question: "What does the policy say?" },
      owner.cookie,
    );
    assert.equal(autoCreatedAnswer.status, 200);
    const autoCreatedPayload = (await autoCreatedAnswer.json()) as {
      data: { conversation_id: string };
    };
    assert.match(autoCreatedPayload.data.conversation_id, /^[0-9a-f-]{36}$/i);
    assert.notEqual(autoCreatedPayload.data.conversation_id, ownerConversation.id);

    const crossUserContinue = await postJson(
      baseUrl,
      "/api/chat",
      {
        conversation_id: otherConversation.id,
        question: "Can I continue this conversation?",
      },
      owner.cookie,
    );
    assert.equal(crossUserContinue.status, 404);

    const deleteResponse = await fetch(
      `${baseUrl}/api/conversations/${ownerConversation.id}`,
      { method: "DELETE", headers: { Cookie: owner.cookie } },
    );
    assert.equal(deleteResponse.status, 200);
    assert.deepEqual(
      (await deleteResponse.json() as { data: { deleted: boolean } }).data,
      { deleted: true },
    );
    assert.equal(
      (
        await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.conversationId, ownerConversation.id))
      ).length,
      0,
    );

    const otherStillExists = await fetch(
      `${baseUrl}/api/conversations/${otherConversation.id}`,
      { headers: { Cookie: other.cookie } },
    );
    assert.equal(otherStillExists.status, 200);
  } finally {
    for (const userId of [ownerId, otherId]) {
      if (userId) {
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
