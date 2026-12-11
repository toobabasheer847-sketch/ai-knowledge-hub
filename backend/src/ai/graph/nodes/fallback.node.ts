import { NO_RELEVANT_CONTEXT_ANSWER } from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";

export function fallbackNode(
  _state: RagWorkflowState,
): Partial<RagWorkflowState> {
  return {
    answer: NO_RELEVANT_CONTEXT_ANSWER,
    sources: [],
    error: null,
  };
}
