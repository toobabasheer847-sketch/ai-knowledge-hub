import { deduplicateSources } from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";
import type { ChatResult } from "../../../services/rag.service";

export function responseNode(
  state: RagWorkflowState,
): Partial<RagWorkflowState> {
  const sources = state.hasRelevantContext
    ? deduplicateSources(state.retrievedChunks)
    : [];

  return {
    answer: state.answer,
    sources,
  };
}

export function toChatResult(state: RagWorkflowState): ChatResult {
  return {
    conversation_id: null,
    answer: state.answer,
    sources: state.sources,
  };
}
