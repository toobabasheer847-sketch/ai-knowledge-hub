import { Router } from "express";
import { createChatHandler } from "../controllers/chat.controller";
import { requireAuthentication } from "../middleware/authenticate";
import type { EmbeddingFactory } from "../services/document-chunks.service";
import type { ChatAnswerFactory } from "../services/rag.service";
import { createOpenAIEmbeddings } from "../services/document-chunks.service";
import { createOpenAIChatAnswer } from "../services/rag.service";

export function createChatRouter(
  createEmbeddings: EmbeddingFactory = createOpenAIEmbeddings,
  createChatAnswer: ChatAnswerFactory = createOpenAIChatAnswer,
) {
  const chatRouter = Router();
  chatRouter.post(
    "/",
    requireAuthentication,
    createChatHandler(createEmbeddings, createChatAnswer),
  );
  return chatRouter;
}
