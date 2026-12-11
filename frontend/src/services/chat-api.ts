import { apiRequest, ApiError } from "./api-client";
import type { ChatResponse, ChatSource } from "../types/chat";

export class ChatApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ChatApiError";
  }
}

function isChatSource(value: unknown): value is ChatSource {
  return (
    typeof value === "object" &&
    value !== null &&
    "document_id" in value &&
    typeof value.document_id === "string" &&
    "document_title" in value &&
    typeof value.document_title === "string"
  );
}

function isChatResponse(value: unknown): value is { success: true; data: ChatResponse } {
  if (typeof value !== "object" || value === null || !("data" in value)) {
    return false;
  }

  const data = value.data;
  return (
    "success" in value &&
    value.success === true &&
    typeof data === "object" &&
    data !== null &&
    "conversation_id" in data &&
    typeof data.conversation_id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      data.conversation_id,
    ) &&
    "answer" in data &&
    typeof data.answer === "string" &&
    "sources" in data &&
    Array.isArray(data.sources) &&
    data.sources.every(isChatSource)
  );
}

function safeErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "Please check your question and try again.";
    case 401:
      return "Your session has expired. Sign in again to continue.";
    case 429:
      return "The chat is receiving too many requests. Wait a moment and retry.";
    case 500:
      return "The chat service encountered a problem. Please try again.";
    case 502:
      return "The AI service could not complete your answer. Please retry.";
    case 503:
      return "The chat service is temporarily unavailable. Please try again later.";
    default:
      return "Your message could not be sent. Please try again.";
  }
}

export const chatApi = {
  async ask(
    conversationId: string | null,
    question: string,
  ): Promise<ChatResponse> {
    try {
      const payload: unknown = await apiRequest<unknown>("/chat", {
        method: "POST",
        body: JSON.stringify({
          conversation_id: conversationId,
          question,
        }),
      });

      if (!isChatResponse(payload)) {
        throw new ChatApiError(
          "The chat service returned an unexpected response. Please try again.",
          0,
        );
      }

      return payload.data;
    } catch (error) {
      if (error instanceof ChatApiError) {
        throw error;
      }
      if (error instanceof ApiError) {
        throw new ChatApiError(safeErrorMessage(error.status), error.status);
      }
      throw new ChatApiError(
        "The chat service could not be reached. Check your connection and retry.",
        0,
      );
    }
  },
};
