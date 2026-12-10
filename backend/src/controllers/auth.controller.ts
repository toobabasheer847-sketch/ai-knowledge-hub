import type { RequestHandler } from "express";
import { env } from "../config/env";
import { revokeToken, login, register } from "../services/auth.service";

const AUTH_COOKIE = "auth_token";
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export const registerUser: RequestHandler = async (request, response) => {
  const user = await register(request.body);
  response.status(201).json({ user });
};

export const loginUser: RequestHandler = async (request, response) => {
  const credentials = await login(request.body);
  response.cookie(AUTH_COOKIE, credentials.token, {
    ...cookieOptions,
    maxAge: SESSION_MAX_AGE,
  });
  response.json({ user: credentials.user });
};

export const getCurrentUser: RequestHandler = (request, response) => {
  response.json({ user: request.user });
};

export const logoutUser: RequestHandler = async (request, response) => {
  const token = request.cookies?.[AUTH_COOKIE];
  if (typeof token === "string") {
    await revokeToken(token);
  }
  response.clearCookie(AUTH_COOKIE, cookieOptions);
  response.status(204).end();
};
