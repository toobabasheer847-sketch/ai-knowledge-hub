import type { RequestHandler } from "express";
import { authenticate as authenticateToken } from "../services/auth.service";

export const requireAuthentication: RequestHandler = async (
  request,
  response,
  next,
) => {
  const token = request.cookies?.auth_token;
  if (typeof token !== "string") {
    response.status(401).json({ error: "Authentication required." });
    return;
  }

  const user = await authenticateToken(token);
  if (!user) {
    response.status(401).json({ error: "Authentication required." });
    return;
  }

  request.user = {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
  next();
};
