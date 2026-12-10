import bcrypt from "bcryptjs";
import { and, eq, gt, lte } from "drizzle-orm";
import jwt, { JsonWebTokenError, type JwtPayload } from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { env } from "../config/env";
import { db } from "../database/client";
import { authSessions, users } from "../database/schema";
import { AppError } from "../errors/app-error";

const SESSION_DURATION_SECONDS = 60 * 60 * 8;
const BCRYPT_ROUNDS = 12;

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

interface AuthCredentials {
  token: string;
  user: PublicUser;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateName(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > 100 ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new AppError(400, "Enter a name between 1 and 100 characters.");
  }

  return value.trim();
}

function validateEmail(value: unknown): string {
  if (typeof value !== "string") {
    throw new AppError(400, "Enter a valid email address.");
  }

  const email = value.trim().toLowerCase();
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    /[\u0000-\u001f\u007f]/.test(email)
  ) {
    throw new AppError(400, "Enter a valid email address.");
  }

  return email;
}

function validatePassword(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length < 8 ||
    Buffer.byteLength(value, "utf8") > 72
  ) {
    throw new AppError(400, "Password must be at least 8 characters.");
  }

  return value;
}

function readInput(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new AppError(400, "Request body must be an object.");
  }

  return value;
}

function toPublicUser(user: typeof users.$inferSelect): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  };
}

async function createCredentials(
  user: typeof users.$inferSelect,
): Promise<AuthCredentials> {
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_SECONDS * 1000);
  const token = jwt.sign(
    { sub: user.id },
    env.JWT_SECRET,
    {
      expiresIn: SESSION_DURATION_SECONDS,
      jwtid: sessionId,
    },
  );

  await db
    .delete(authSessions)
    .where(lte(authSessions.expiresAt, new Date()));
  await db.insert(authSessions).values({
    id: sessionId,
    userId: user.id,
    expiresAt,
  });

  return { token, user: toPublicUser(user) };
}

export async function register(input: unknown): Promise<PublicUser> {
  const body = readInput(input);
  const name = validateName(body.name);
  const email = validateEmail(body.email);
  const password = validatePassword(body.password);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    const [user] = await db
      .insert(users)
      .values({ name, email, password: passwordHash })
      .returning();

    return toPublicUser(user);
  } catch (error) {
    const databaseError =
      isRecord(error) && isRecord(error.cause) ? error.cause : error;
    if (
      isRecord(databaseError) &&
      databaseError.code === "23505" &&
      databaseError.constraint === "users_email_unique"
    ) {
      throw new AppError(409, "An account with this email already exists.");
    }

    throw error;
  }
}

export async function login(input: unknown): Promise<AuthCredentials> {
  const body = readInput(input);
  const email = validateEmail(body.email);
  const password = validatePassword(body.password);
  const [user] = await db.select().from(users).where(eq(users.email, email));

  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new AppError(401, "Invalid email or password.");
  }

  return createCredentials(user);
}

export async function authenticate(
  token: string,
): Promise<PublicUser | null> {
  let claims: JwtPayload;
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === "string") {
      return null;
    }
    claims = decoded;
  } catch (error) {
    if (error instanceof JsonWebTokenError) {
      return null;
    }
    throw error;
  }

  if (
    typeof claims.sub !== "string" ||
    typeof claims.jti !== "string" ||
    typeof claims.exp !== "number" ||
    claims.exp <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  const [session] = await db
    .select({ userId: authSessions.userId })
    .from(authSessions)
    .where(
      and(
        eq(authSessions.id, claims.jti),
        eq(authSessions.userId, claims.sub),
        gt(authSessions.expiresAt, new Date()),
      ),
    );

  if (!session) {
    return null;
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, session.userId));

  if (!user) {
    return null;
  }

  return toPublicUser(user);
}

export async function revokeSession(sessionId: string): Promise<void> {
  await db.delete(authSessions).where(eq(authSessions.id, sessionId));
}

export async function revokeToken(token: string): Promise<void> {
  let claims: JwtPayload;
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === "string") {
      return;
    }
    claims = decoded;
  } catch (error) {
    if (error instanceof JsonWebTokenError) {
      return;
    }
    throw error;
  }

  if (typeof claims.jti === "string") {
    await revokeSession(claims.jti);
  }
}
