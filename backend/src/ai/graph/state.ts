import { Annotation } from "@langchain/langgraph";
import type {
  ChatResult,
  RetrievedDocumentChunk,
} from "../../services/rag.service";

export interface WorkflowSource {
  document_id: string;
  document_title: string;
}

export const RagWorkflowAnnotation = Annotation.Root({
  userId: Annotation<string>,
  originalQuestion: Annotation<string>,
  analyzedQuestion: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "",
  }),
  retrievedChunks: Annotation<RetrievedDocumentChunk[]>({
    reducer: (_left, right) => right,
    default: () => [],
  }),
  evaluatedContext: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "",
  }),
  hasRelevantContext: Annotation<boolean>({
    reducer: (_left, right) => right,
    default: () => false,
  }),
  answer: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "",
  }),
  sources: Annotation<ChatResult["sources"]>({
    reducer: (_left, right) => right,
    default: () => [],
  }),
  error: Annotation<string | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
});

export type RagWorkflowState = typeof RagWorkflowAnnotation.State;
