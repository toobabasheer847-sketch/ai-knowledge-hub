import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import {
  createOpenRouterEmbeddings,
  type EmbeddingFactory,
} from "./services/document-chunks.service";
import authRouter from "./routes/auth.routes";
import { createDocumentsRouter } from "./routes/documents.routes";
import { createChatRouter } from "./routes/chat.routes";
import conversationsRouter from "./routes/conversations.routes";
import {
  createOpenRouterChatAnswer,
  type ChatAnswerFactory,
} from "./services/rag.service";
import healthRouter from "./routes/health.routes";
import { errorHandler } from "./middleware/error-handler";

export function createApp(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
  createChatAnswer: ChatAnswerFactory = createOpenRouterChatAnswer,
) {
  const app = express();

  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/documents", createDocumentsRouter(createEmbeddings));
  app.use("/api/conversations", conversationsRouter);
  app.use("/api/chat", createChatRouter(createEmbeddings, createChatAnswer));
  app.use(errorHandler);

  return app;
}

export default createApp();
