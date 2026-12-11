import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import app from "../src/app";
import {
  closeDatabaseConnection,
  db,
} from "../src/database/client";
import { authSessions, documents, users } from "../src/database/schema";

const password = "Integration-test-password-2026";
const firstEmail = `documents-${randomUUID()}@example.test`;
const secondEmail = `documents-${randomUUID()}@example.test`;
let server: ReturnType<typeof app.listen> | undefined;

async function postJson(
  baseUrl: string,
  path: string,
  body: unknown,
  cookie?: string,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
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
    name: "Documents Integration User",
    email,
    password,
  });
  assert.equal(registration.status, 201);
  const login = await postJson(baseUrl, "/api/auth/login", { email, password });
  assert.equal(login.status, 200);
  const payload = (await login.json()) as {
    user: { id: string };
  };
  const setCookie = login.headers.get("set-cookie");
  assert.ok(setCookie);
  return {
    cookie: setCookie.split(";")[0],
    userId: payload.user.id,
  };
}

test("document APIs enforce ownership and persist CRUD in PostgreSQL", async () => {
  let firstUserId: string | undefined;
  let secondUserId: string | undefined;

  try {
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const unauthenticatedRequests = [
      fetch(`${baseUrl}/api/documents`),
      postJson(baseUrl, "/api/documents", { title: "Not signed in" }),
      fetch(`${baseUrl}/api/documents/${randomUUID()}`),
      fetch(`${baseUrl}/api/documents/${randomUUID()}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Changed" }),
      }),
      fetch(`${baseUrl}/api/documents/${randomUUID()}`, {
        method: "DELETE",
      }),
    ];
    for (const response of await Promise.all(unauthenticatedRequests)) {
      assert.equal(response.status, 401);
    }

    const owner = await registerAndLogin(baseUrl, firstEmail);
    firstUserId = owner.userId;
    const otherUser = await registerAndLogin(baseUrl, secondEmail);
    secondUserId = otherUser.userId;

    const invalidBody = await postJson(baseUrl, "/api/documents", {
      title: " ",
      user_id: otherUser.userId,
    }, owner.cookie);
    assert.equal(invalidBody.status, 400);
    const nonObjectBody = await postJson(
      baseUrl,
      "/api/documents",
      ["Not an object"],
      owner.cookie,
    );
    assert.equal(nonObjectBody.status, 400);
    const malformedJson = await fetch(`${baseUrl}/api/documents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: owner.cookie,
      },
      body: "{",
    });
    assert.equal(malformedJson.status, 400);

    const createResponse = await postJson(
      baseUrl,
      "/api/documents",
      {
        title: "  Project notes  ",
        user_id: otherUser.userId,
        status: "Completed",
        file_name: "forged.pdf",
      },
      owner.cookie,
    );
    assert.equal(createResponse.status, 201);
    const createdPayload = (await createResponse.json()) as {
      document: typeof documents.$inferSelect;
    };
    const created = createdPayload.document;
    assert.equal(created.title, "Project notes");
    assert.equal(created.userId, owner.userId);
    assert.equal(created.status, "Pending");
    assert.equal(created.fileName, null);
    assert.equal("filePath" in created, false);
    const [storedCreated] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, created.id));
    assert.equal(storedCreated.fileName, null);
    assert.equal(storedCreated.filePath, null);

    const listResponse = await fetch(`${baseUrl}/api/documents`, {
      headers: { Cookie: owner.cookie },
    });
    assert.equal(listResponse.status, 200);
    const listPayload = (await listResponse.json()) as {
      documents: (typeof documents.$inferSelect)[];
      pagination: { total: number };
      stats: { total: number; Pending: number };
    };
    assert.deepEqual(
      listPayload.documents.map((document) => document.id),
      [created.id],
    );
    assert.equal(listPayload.pagination.total, 1);
    assert.equal(listPayload.stats.total, 1);
    assert.equal(listPayload.stats.Pending, 1);

    const otherList = await fetch(`${baseUrl}/api/documents`, {
      headers: { Cookie: otherUser.cookie },
    });
    assert.deepEqual(
      ((await otherList.json()) as { documents: unknown[] }).documents,
      [],
    );

    const detailResponse = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(detailResponse.status, 200);
    assert.equal(
      ((await detailResponse.json()) as { document: { id: string } }).document
        .id,
      created.id,
    );

    const invalidUuid = await fetch(`${baseUrl}/api/documents/not-a-uuid`, {
      headers: { Cookie: owner.cookie },
    });
    assert.equal(invalidUuid.status, 400);

    const otherGet = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      { headers: { Cookie: otherUser.cookie } },
    );
    assert.equal(otherGet.status, 404);
    const otherPut = await fetch(`${baseUrl}/api/documents/${created.id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Cookie: otherUser.cookie,
      },
      body: JSON.stringify({ title: "Forbidden" }),
    });
    assert.equal(otherPut.status, 404);
    const otherDelete = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      { method: "DELETE", headers: { Cookie: otherUser.cookie } },
    );
    assert.equal(otherDelete.status, 404);

    const [unchanged] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, created.id));
    assert.equal(unchanged?.title, "Project notes");
    assert.equal(unchanged?.userId, owner.userId);

    const invalidUpdate = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: owner.cookie,
        },
        body: JSON.stringify({ title: "" }),
      },
    );
    assert.equal(invalidUpdate.status, 400);

    await new Promise((resolve) => setTimeout(resolve, 25));
    const updateResponse = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: owner.cookie,
        },
        body: JSON.stringify({ title: "Updated project notes" }),
      },
    );
    assert.equal(updateResponse.status, 200);
    const updated = ((await updateResponse.json()) as {
      document: typeof documents.$inferSelect;
    }).document;
    assert.equal(updated.title, "Updated project notes");
    assert.equal(updated.userId, owner.userId);
    assert.ok(
      new Date(updated.updatedAt).getTime() >=
        new Date(created.updatedAt).getTime(),
      `updatedAt did not advance: created ${created.updatedAt}, updated ${updated.updatedAt}`,
    );

    for (const status of [
      "Pending",
      "Processing",
      "Completed",
      "Failed",
    ] as const) {
      const [statusDocument] = await db
        .update(documents)
        .set({ status })
        .where(eq(documents.id, created.id))
        .returning();
      assert.equal(statusDocument.status, status);
    }

    const deleteResponse = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      { method: "DELETE", headers: { Cookie: owner.cookie } },
    );
    assert.equal(deleteResponse.status, 204);
    const missingAfterDelete = await fetch(
      `${baseUrl}/api/documents/${created.id}`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(missingAfterDelete.status, 404);
  } finally {
    for (const userId of [firstUserId, secondUserId]) {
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
