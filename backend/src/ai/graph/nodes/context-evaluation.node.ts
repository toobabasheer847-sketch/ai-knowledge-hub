import { env } from "../../../config/env";
import {
  prepareRetrievedContext,
  type RetrievedDocumentChunk,
} from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";

export function isRetrievedContextRelevant(
  chunks: RetrievedDocumentChunk[],
): RetrievedDocumentChunk[] {
  return chunks.filter(
    (chunk) =>
      Number.isFinite(chunk.distance) &&
      (chunk.distance <= env.RAG_MAX_COSINE_DISTANCE ||
        chunk.isContextNeighbor === true),
  );
}

export function contextEvaluationNode(
  state: RagWorkflowState,
): Partial<RagWorkflowState> {
  const relevantChunks = isRetrievedContextRelevant(state.retrievedChunks);
  const hasRelevantContext = relevantChunks.length > 0;

  return {
    retrievedChunks: relevantChunks,
    evaluatedContext: hasRelevantContext
      ? prepareRetrievedContext(relevantChunks)
      : "",
    hasRelevantContext,
  };
}
