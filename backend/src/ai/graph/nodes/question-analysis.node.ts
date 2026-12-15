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

  const priorUserQuestion = state.conversationContext
    .filter((message) => message.role === "user")
    .map((message) => message.content.trim())
    .filter(Boolean)
    .at(-1);
  const needsConversationReference =
    /\b(?:it|its|they|them|their|this|that|these|those|there)\b/i.test(
      analyzedQuestion,
    ) ||
    /^(?:can|could|would)\s+you\s+(?:explain|clarify|elaborate)\b/i.test(
      analyzedQuestion,
    ) ||
    /^(?:what|how)\s+about\b/i.test(analyzedQuestion);
  const retrievalQuestion = priorUserQuestion && needsConversationReference
    ? `Current question: ${analyzedQuestion}\nReference context from the most recent user question: ${priorUserQuestion}`
    : analyzedQuestion;

  return {
    originalQuestion,
    analyzedQuestion: retrievalQuestion,
    error: null,
  };
}
