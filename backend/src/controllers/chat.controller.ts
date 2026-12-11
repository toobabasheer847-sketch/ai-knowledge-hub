import type { RequestHandler } from "express";
import type { EmbeddingFactory } from "../services/document-chunks.service";
import {
  answerQuestion,
  type ChatAnswerFactory,
  createOpenAIChatAnswer,
} from "../services/rag.service";
import { createOpenAIEmbeddings } from "../services/document-chunks.service";

export function createChatHandler(
  createEmbeddings: EmbeddingFactory = createOpenAIEmbeddings,
  createChatAnswer: ChatAnswerFactory = createOpenAIChatAnswer,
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
