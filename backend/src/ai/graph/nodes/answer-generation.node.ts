import type { ChatAnswerFactory } from "../../../services/rag.service";
import { generateGroundedAnswer } from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";

export interface AnswerGenerationDependencies {
  createChatAnswer?: ChatAnswerFactory;
}

export function createAnswerGenerationNode(
  dependencies: AnswerGenerationDependencies = {},
) {
  return async (
    state: RagWorkflowState,
  ): Promise<Partial<RagWorkflowState>> => {
    if (!state.hasRelevantContext) {
      throw new Error("Answer generation requires relevant context.");
    }

    const answer = await generateGroundedAnswer(
      state.originalQuestion,
      state.evaluatedContext,
      dependencies.createChatAnswer,
      state.conversationContext,
    );

    return { answer, error: null };
  };
}
