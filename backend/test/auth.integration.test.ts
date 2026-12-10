import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import app from "../src/app";
import { env } from "../src/config/env";
import {
  checkDatabaseConnection,
  closeDatabaseConnection,
  db,
} from "../src/database/client";
import { authSessions, users } from "../src/database/schema";

const email = `phase2-${randomUUID()}@example.test`;
const password = "Integration-test-password-2026";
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

test("authentication APIs use real PostgreSQL users and revocable sessions", async () => {
  try {
    await checkDatabaseConnection();
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const invalidRegistration = await postJson(baseUrl, "/api/auth/register", {
      name: " ",
      email: "not-an-email",
      password: "short",
    });
    assert.equal(invalidRegistration.status, 400);

    const registration = await postJson(baseUrl, "/api/auth/register", {
      name: "Phase Two Test User",
      email: email.toUpperCase(),
      password,
    });
    assert.equal(registration.status, 201);
    const registrationBody = (await registration.json()) as {
      user: Record<string, unknown>;
    };
    assert.equal(registrationBody.user.email, email);
    assert.equal("password" in registrationBody.user, false);

    const [storedUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));
    assert.ok(storedUser);
    assert.notEqual(storedUser.password, password);
    assert.equal(await bcrypt.compare(password, storedUser.password), true);

    const duplicate = await postJson(baseUrl, "/api/auth/register", {
      name: "Another Name",
      email,
      password,
    });
    assert.equal(duplicate.status, 409);

    const invalidLogin = await postJson(baseUrl, "/api/auth/login", {
      email,
      password: "incorrect-password",
    });
    assert.equal(invalidLogin.status, 401);

    const unauthenticated = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthenticated.status, 401);

    const login = await postJson(baseUrl, "/api/auth/login", {
      email,
      password,
    });
    assert.equal(login.status, 200);
    const loginBody = (await login.json()) as {
      user: Record<string, unknown>;
      token?: string;
    };
    assert.equal(loginBody.user.email, email);
    assert.equal("password" in loginBody.user, false);
    assert.equal("token" in loginBody, false);

    const setCookie = login.headers.get("set-cookie");
    assert.ok(setCookie);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.equal(setCookie.includes("Secure"), env.NODE_ENV === "production");
    const cookie = setCookie.split(";")[0];

    const currentUser = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(currentUser.status, 200);
    const currentUserBody = (await currentUser.json()) as {
      user: Record<string, unknown>;
    };
    assert.equal(currentUserBody.user.id, storedUser.id);
    assert.equal(currentUserBody.user.name, "Phase Two Test User");
    assert.equal("password" in currentUserBody.user, false);

    const logout = await postJson(baseUrl, "/api/auth/logout", {}, cookie);
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get("set-cookie") ?? "", /Expires=/i);

    const replayAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(replayAfterLogout.status, 401);
  } finally {
    const [createdUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));
    if (createdUser) {
      await db
        .delete(authSessions)
        .where(eq(authSessions.userId, createdUser.id));
      await db.delete(users).where(eq(users.id, createdUser.id));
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
