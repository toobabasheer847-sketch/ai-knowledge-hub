import { Router } from "express";
import { createChatHandler } from "../controllers/chat.controller";
import { requireAuthentication } from "../middleware/authenticate";
import type { EmbeddingFactory } from "../services/document-chunks.service";
import type { ChatAnswerFactory } from "../services/rag.service";
import { createOpenRouterEmbeddings } from "../services/document-chunks.service";
import { createOpenRouterChatAnswer } from "../services/rag.service";

export function createChatRouter(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
  createChatAnswer: ChatAnswerFactory = createOpenRouterChatAnswer,
) {
  const chatRouter = Router();
  chatRouter.post(
    "/",
    requireAuthentication,
    createChatHandler(createEmbeddings, createChatAnswer),
  );
  return chatRouter;
}
