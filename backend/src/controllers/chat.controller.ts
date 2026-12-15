import type { RequestHandler } from "express";
import type { EmbeddingFactory } from "../services/document-chunks.service";
import {
  answerQuestion,
  type ChatAnswerFactory,
  createOpenRouterChatAnswer,
} from "../services/rag.service";
import { createOpenRouterEmbeddings } from "../services/document-chunks.service";

export function createChatHandler(
  createEmbeddings: EmbeddingFactory = createOpenRouterEmbeddings,
  createChatAnswer: ChatAnswerFactory = createOpenRouterChatAnswer,
): RequestHandler {
  return async (request, response) => {
    const data = await answerQuestion(
      request.user!.id,
      request.body,
      createEmbeddings,
      createChatAnswer,
    );
    response.json({ success: true, data });
  };
}
