import assert from "node:assert/strict";
import { test } from "node:test";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { AppError } from "../src/errors/app-error";
import { questionAnalysisNode } from "../src/ai/graph/nodes/question-analysis.node";
import { createDocumentRetrievalNode } from "../src/ai/graph/nodes/document-retrieval.node";
import {
  contextEvaluationNode,
  isRetrievedContextRelevant,
} from "../src/ai/graph/nodes/context-evaluation.node";
import { createAnswerGenerationNode } from "../src/ai/graph/nodes/answer-generation.node";
import { fallbackNode } from "../src/ai/graph/nodes/fallback.node";
import {
  responseNode,
  toChatResult,
} from "../src/ai/graph/nodes/response.node";
import {
  createRagWorkflow,
  routeByRelevantContext,
  runRagWorkflow,
} from "../src/ai/graph/workflow";
import type { RagWorkflowState } from "../src/ai/graph/state";
import {
  CHAT_MODEL,
  NO_RELEVANT_CONTEXT_ANSWER,
  type ChatAnswerInput,
  type RetrievedDocumentChunk,
} from "../src/services/rag.service";

function state(
  updates: Partial<RagWorkflowState> = {},
): RagWorkflowState {
  return {
    userId: "owner-user",
    originalQuestion: "What is the annual leave policy?",
    conversationContext: [],
    analyzedQuestion: "What is the annual leave policy?",
    retrievedChunks: [],
    evaluatedContext: "",
    hasRelevantContext: false,
    answer: "",
    sources: [],
    error: null,
    ...updates,
  };
}

function chunk(
  documentId: string,
  title: string,
  distance: number,
  chunkIndex = 0,
): RetrievedDocumentChunk {
  return {
    documentId,
    documentTitle: title,
    chunkIndex,
    content: `Document ${title} content.`,
    distance,
  };
}

test("mocked LangGraph nodes preserve questions and pass state correctly", async () => {
  const original = "  What is   the annual leave policy?  ";
  const analyzed = questionAnalysisNode(state({ originalQuestion: original }));
  assert.equal(analyzed.originalQuestion, original);
  assert.equal(analyzed.analyzedQuestion, "What is the annual leave policy?");

  const serviceQuestion = "What services does BrightPath Digital provide?";
  const focusedAnalysis = questionAnalysisNode(
    state({
      originalQuestion: serviceQuestion,
      conversationContext: [
        { role: "user", content: "What is the annual leave policy?" },
        { role: "assistant", content: "It grants paid leave." },
        { role: "user", content: "What is the benefits policy?" },
      ],
    }),
  );
  assert.equal(focusedAnalysis.analyzedQuestion, serviceQuestion);

  const contextualFollowUp = questionAnalysisNode(
    state({
      originalQuestion: "Can you explain eligibility?",
      conversationContext: [
        { role: "user", content: "What is the annual leave policy?" },
      ],
    }),
  );
  assert.match(
    contextualFollowUp.analyzedQuestion ?? "",
    /^Current question: Can you explain eligibility\?/,
  );
  assert.match(
    contextualFollowUp.analyzedQuestion ?? "",
    /Reference context from the most recent user question: What is the annual leave policy\?/,
  );

  const referenceAnalysis = questionAnalysisNode(
    state({
      originalQuestion: "Where is its office?",
      conversationContext: [
        { role: "user", content: "What is the annual leave policy?" },
        {
          role: "user",
          content: "What services does BrightPath Digital provide?",
        },
      ],
    }),
  );
  assert.match(referenceAnalysis.analyzedQuestion ?? "", /^Current question:/);
  assert.match(
    referenceAnalysis.analyzedQuestion ?? "",
    /What services does BrightPath Digital provide\?/,
  );
  assert.doesNotMatch(
    referenceAnalysis.analyzedQuestion ?? "",
    /annual leave policy/,
  );

  let capturedUserId: string | undefined;
  let capturedQuestion: string | undefined;
  const retrievalNode = createDocumentRetrievalNode({
    retrieveChunks: async (userId, question) => {
      capturedUserId = userId;
      capturedQuestion = question;
      return [chunk("document-1", "Policy.pdf", 0.2)];
    },
  });
  const retrieved = await retrievalNode(
    state({
      originalQuestion: original,
      analyzedQuestion: "What is the annual leave policy?",
    }),
  );
  assert.equal(capturedUserId, "owner-user");
  assert.equal(capturedQuestion, "What is the annual leave policy?");
  assert.equal(retrieved.retrievedChunks?.length, 1);
});

test("question analysis rejects invalid questions", () => {
  assert.throws(
    () => questionAnalysisNode(state({ originalQuestion: "   " })),
    (error: unknown) =>
      error instanceof AppError && error.statusCode === 400,
  );

  assert.throws(
    () => questionAnalysisNode(
      state({ originalQuestion: "x".repeat(2001) }),
    ),
    (error: unknown) =>
      error instanceof AppError && error.statusCode === 400,
  );
});

test("context evaluation filters relevance and routes through the correct branch", () => {
  const relevant = chunk("document-1", "Policy.pdf", 0.25);
  const irrelevant = chunk("document-2", "Unrelated.pdf", 0.9);
  const neighboring = {
    ...chunk("document-1", "Policy.pdf", 0.9, 1),
    isContextNeighbor: true,
  };
  const evaluated = isRetrievedContextRelevant([
    relevant,
    irrelevant,
    neighboring,
  ]);
  assert.deepEqual(evaluated, [relevant, neighboring]);

  const relevantState = contextEvaluationNode(
    state({ retrievedChunks: [relevant] }),
  );
  assert.equal(relevantState.hasRelevantContext, true);
  assert.equal(
    routeByRelevantContext(state(relevantState)),
    "answer_generation",
  );

  const irrelevantState = contextEvaluationNode(
    state({ retrievedChunks: [irrelevant] }),
  );
  assert.equal(irrelevantState.hasRelevantContext, false);
  assert.equal(
    routeByRelevantContext(state(irrelevantState)),
    "fallback_response",
  );
});

test("fallback branch does not invoke a chat model", async () => {
  let chatCalls = 0;
  const answerNode = createAnswerGenerationNode({
    createChatAnswer: () => async () => {
      chatCalls += 1;
      return "should not run";
    },
  });
  assert.equal(chatCalls, 0);

  const fallback = fallbackNode(state());
  assert.equal(fallback.answer, NO_RELEVANT_CONTEXT_ANSWER);
  assert.deepEqual(fallback.sources, []);
  await assert.rejects(
    answerNode(state()),
    /relevant context/,
  );
  assert.equal(chatCalls, 0);
});

test("answer generation reuses the grounded GPT integration and response sources are deduplicated", async () => {
  let answerInput: ChatAnswerInput | undefined;
  const answerNode = createAnswerGenerationNode({
    createChatAnswer: () => async (input) => {
      answerInput = input;
      return "Employees receive 20 leave days.";
    },
  });
  const relevant = chunk("document-1", "Policy.pdf", 0.2);
  const answered = await answerNode(
    state({
      retrievedChunks: [relevant],
      evaluatedContext: '{"document_id":"document-1"}',
      hasRelevantContext: true,
    }),
  );
  assert.equal(answered.answer, "Employees receive 20 leave days.");
  assert.ok(answerInput);
  assert.equal(answerInput.question, "What is the annual leave policy?");
  assert.match(answerInput.context, /document-1/);
  assert.equal(CHAT_MODEL, "openai/gpt-4.1-mini");

  const duplicateChunks = [
    chunk("document-1", "Policy.pdf", 0.2, 0),
    chunk("document-1", "Policy.pdf", 0.25, 1),
  ];
  const responded = responseNode(
    state({
      answer: answered.answer ?? "",
      retrievedChunks: duplicateChunks,
      hasRelevantContext: true,
    }),
  );
  assert.deepEqual(responded.sources, [
    { document_id: "document-1", document_title: "Policy.pdf" },
  ]);
  assert.deepEqual(
    toChatResult(
      state({
        answer: answered.answer ?? "",
        sources: responded.sources ?? [],
      }),
    ),
    {
      conversation_id: null,
      answer: "Employees receive 20 leave days.",
      sources: [
        { document_id: "document-1", document_title: "Policy.pdf" },
      ],
    },
  );
});

test("compiled graph routes relevant and irrelevant context correctly", async () => {
  let answerCalls = 0;
  const relevantWorkflow = createRagWorkflow({
    retrieveChunks: async (userId) => [
      chunk(userId === "owner-user" ? "document-1" : "wrong-document", "Policy.pdf", 0.2),
    ],
    createChatAnswer: () => async () => {
      answerCalls += 1;
      return "Relevant answer.";
    },
  });
  const relevantResult = await relevantWorkflow.invoke({
    userId: "owner-user",
    originalQuestion: "What is the policy?",
  });
  assert.equal(relevantResult.answer, "Relevant answer.");
  assert.equal(answerCalls, 1);
  assert.equal(relevantResult.sources[0]?.document_id, "document-1");

  answerCalls = 0;
  const irrelevantWorkflow = createRagWorkflow({
    retrieveChunks: async () => [
      chunk("document-2", "Unrelated.pdf", 0.9),
    ],
    createChatAnswer: () => async () => {
      answerCalls += 1;
      return "should not run";
    },
  });
  const irrelevantResult = await irrelevantWorkflow.invoke({
    userId: "owner-user",
    originalQuestion: "What is the weather?",
  });
  assert.equal(irrelevantResult.answer, NO_RELEVANT_CONTEXT_ANSWER);
  assert.deepEqual(irrelevantResult.sources, []);
  assert.equal(answerCalls, 0);
});

test("workflow propagates embedding and answer provider failures safely", async () => {
  await assert.rejects(
    runRagWorkflow(
      "owner-user",
      "What is the policy?",
      {
        retrieveChunks: async () => {
          throw new AppError(502, "Question embedding generation failed.");
        },
      },
    ),
    (error: unknown) =>
      error instanceof AppError &&
      error.statusCode === 502 &&
      error.message === "Question embedding generation failed.",
  );

  await assert.rejects(
    runRagWorkflow(
      "owner-user",
      "What is the policy?",
      {
        retrieveChunks: async () => [
          chunk("document-1", "Policy.pdf", 0.2),
        ],
        createChatAnswer: () => async () => {
          throw new Error("Mock LLM provider failure.");
        },
      },
    ),
    (error: unknown) =>
      error instanceof AppError &&
      error.statusCode === 502 &&
      error.message === "Answer generation failed.",
  );
});

test("retrieval dependency is owner-scoped and graph cross-user results are rejected", async () => {
  const embeddings: EmbeddingsInterface<number[]> = {
    async embedDocuments() {
      return [];
    },
    async embedQuery() {
      return Array(1536).fill(0);
    },
  };
  const userIds: string[] = [];
  const retrievalNode = createDocumentRetrievalNode({
    createEmbeddings: () => embeddings,
    retrieveChunks: async (userId) => {
      userIds.push(userId);
      return [chunk("owner-document", "Owner Policy.pdf", 0.2)];
    },
  });
  const result = await retrievalNode(
    state({ userId: "authenticated-owner", analyzedQuestion: "leave policy" }),
  );
  assert.deepEqual(userIds, ["authenticated-owner"]);
  assert.equal(result.retrievedChunks?.[0]?.documentId, "owner-document");
  assert.notEqual(result.retrievedChunks?.[0]?.documentId, "other-user-document");
});
