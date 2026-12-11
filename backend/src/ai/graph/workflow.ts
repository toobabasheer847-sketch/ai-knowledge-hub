import { END, START, StateGraph } from "@langchain/langgraph";
import type { EmbeddingFactory } from "../../services/document-chunks.service";
import type {
  ChatAnswerFactory,
  ChatResult,
} from "../../services/rag.service";
import type { ConversationContextMessage } from "../../services/conversations.service";
import { RagWorkflowAnnotation, type RagWorkflowState } from "./state";
import { questionAnalysisNode } from "./nodes/question-analysis.node";
import {
  createDocumentRetrievalNode,
  type DocumentRetrievalDependencies,
} from "./nodes/document-retrieval.node";
import { contextEvaluationNode } from "./nodes/context-evaluation.node";
import {
  createAnswerGenerationNode,
  type AnswerGenerationDependencies,
} from "./nodes/answer-generation.node";
import { fallbackNode } from "./nodes/fallback.node";
import { responseNode, toChatResult } from "./nodes/response.node";

export interface RagWorkflowDependencies
  extends DocumentRetrievalDependencies,
    AnswerGenerationDependencies {
  createEmbeddings?: EmbeddingFactory;
  createChatAnswer?: ChatAnswerFactory;
  retrieveChunks?: DocumentRetrievalDependencies["retrieveChunks"];
}

export type RagRoute = "answer_generation" | "fallback_response";

export function routeByRelevantContext(
  state: RagWorkflowState,
): RagRoute {
  return state.hasRelevantContext
    ? "answer_generation"
    : "fallback_response";
}

export function createRagWorkflow(
  dependencies: RagWorkflowDependencies = {},
) {
  const graph = new StateGraph(RagWorkflowAnnotation)
    .addNode("question_analysis", questionAnalysisNode)
    .addNode(
      "document_retrieval",
      createDocumentRetrievalNode({
        createEmbeddings: dependencies.createEmbeddings,
        retrieveChunks: dependencies.retrieveChunks,
      }),
    )
    .addNode("context_evaluation", contextEvaluationNode)
    .addNode(
      "answer_generation",
      createAnswerGenerationNode({
        createChatAnswer: dependencies.createChatAnswer,
      }),
    )
    .addNode("fallback_response", fallbackNode)
    .addNode("response", responseNode)
    .addEdge(START, "question_analysis")
    .addEdge("question_analysis", "document_retrieval")
    .addEdge("document_retrieval", "context_evaluation")
    .addConditionalEdges(
      "context_evaluation",
      routeByRelevantContext,
      {
        answer_generation: "answer_generation",
        fallback_response: "fallback_response",
      },
    )
    .addEdge("answer_generation", "response")
    .addEdge("fallback_response", "response")
    .addEdge("response", END);

  return graph.compile();
}

export async function runRagWorkflow(
  userId: string,
  originalQuestion: string,
  dependencies: RagWorkflowDependencies = {},
  conversationContext: ConversationContextMessage[] = [],
): Promise<ChatResult> {
  if (!userId) {
    throw new Error("An authenticated user ID is required.");
  }

  const workflow = createRagWorkflow(dependencies);
  const finalState = await workflow.invoke({
    userId,
    originalQuestion,
    conversationContext,
  });

  return toChatResult(finalState);
}
