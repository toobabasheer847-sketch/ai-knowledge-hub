import { AppError } from "../../../errors/app-error";
import {
  CHAT_QUESTION_MAX_LENGTH,
  parseChatRequest,
} from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";

export function questionAnalysisNode(
  state: RagWorkflowState,
): Partial<RagWorkflowState> {
  const originalQuestion =
    typeof state.originalQuestion === "string"
      ? state.originalQuestion
      : "";

  parseChatRequest({
    conversation_id: null,
    question: originalQuestion,
  });

  const analyzedQuestion = originalQuestion
    .trim()
    .replace(/\s+/g, " ");

  if (analyzedQuestion.length > CHAT_QUESTION_MAX_LENGTH) {
    throw new AppError(
      400,
      `Question must contain 1 to ${CHAT_QUESTION_MAX_LENGTH} characters.`,
    );
  }

  const priorUserQuestions = state.conversationContext
    .filter((message) => message.role === "user")
    .slice(-3)
    .map((message) => message.content.trim())
    .filter(Boolean);
  const retrievalQuestion = priorUserQuestions.length > 0
    ? `Earlier user questions for retrieval context: ${priorUserQuestions.join(" ")}\nCurrent question: ${analyzedQuestion}`
    : analyzedQuestion;

  return {
    originalQuestion,
    analyzedQuestion: retrievalQuestion,
    error: null,
  };
}
