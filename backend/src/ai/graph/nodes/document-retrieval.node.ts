import type { EmbeddingFactory } from "../../../services/document-chunks.service";
import {
  retrieveUserDocumentChunks,
  type RetrievedDocumentChunk,
} from "../../../services/rag.service";
import type { RagWorkflowState } from "../state";

export interface DocumentRetrievalDependencies {
  createEmbeddings?: EmbeddingFactory;
  retrieveChunks?: (
    userId: string,
    question: string,
    createEmbeddings: EmbeddingFactory,
  ) => Promise<RetrievedDocumentChunk[]>;
}

export function createDocumentRetrievalNode(
  dependencies: DocumentRetrievalDependencies = {},
) {
  return async (
    state: RagWorkflowState,
  ): Promise<Partial<RagWorkflowState>> => {
    const retrieve =
      dependencies.retrieveChunks ?? retrieveUserDocumentChunks;
    const chunks = await retrieve(
      state.userId,
      state.analyzedQuestion,
      dependencies.createEmbeddings as EmbeddingFactory,
    );

    return {
      retrievedChunks: chunks,
      error: null,
    };
  };
}
