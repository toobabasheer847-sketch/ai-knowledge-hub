import { apiRequest, ApiError } from "./api-client";
import type {
  ConversationMessage,
  ConversationRecord,
} from "../types/chat";
import type { ChatSource } from "../types/chat";

export class ConversationsApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ConversationsApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "That conversation request is invalid.";
    case 401:
      return "Your session has expired. Sign in again to continue.";
    case 404:
      return "This conversation is no longer available.";
    case 500:
      return "Conversation history could not be loaded. Please try again.";
    case 503:
      return "Conversation history is temporarily unavailable.";
    default:
      return "Conversation history could not be reached. Check your connection and retry.";
  }
}

function isConversation(value: unknown): value is ConversationRecord {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.createdAt === "string"
  );
}

function isSource(value: unknown): value is ChatSource {
  return (
    isRecord(value) &&
    typeof value.document_id === "string" &&
    typeof value.document_title === "string"
  );
}

function isMessage(value: unknown): value is ConversationMessage {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.content === "string" &&
    Array.isArray(value.sources) &&
    value.sources.every(isSource) &&
    typeof value.createdAt === "string"
  );
}

async function request(path: string, options?: RequestInit): Promise<unknown> {
  try {
    const result: unknown = await apiRequest<unknown>(path, options);
    if (!isRecord(result) || result.success !== true || !("data" in result)) {
      throw new ConversationsApiError(
        "The conversation service returned an unexpected response.",
        0,
      );
    }
    return result.data;
  } catch (error) {
    if (error instanceof ConversationsApiError) {
      throw error;
    }
    if (error instanceof ApiError) {
      throw new ConversationsApiError(
        safeErrorMessage(error.status),
        error.status,
      );
    }
    throw new ConversationsApiError(
      safeErrorMessage(0),
      0,
    );
  }
}

export const conversationsApi = {
  async list(): Promise<ConversationRecord[]> {
    const data = await request("/conversations");
    if (!Array.isArray(data) || !data.every(isConversation)) {
      throw new ConversationsApiError(
        "The conversation service returned invalid history data.",
        0,
      );
    }
    return data;
  },

  async create(): Promise<ConversationRecord> {
    const data = await request("/conversations", {
      method: "POST",
    });
    if (!isConversation(data)) {
      throw new ConversationsApiError(
        "The conversation service returned an invalid conversation.",
        0,
      );
    }
    return data;
  },

  async get(id: string): Promise<ConversationRecord> {
    const data = await request(
      `/conversations/${encodeURIComponent(id)}`,
    );
    if (!isConversation(data)) {
      throw new ConversationsApiError(
        "The conversation service returned an invalid conversation.",
        0,
      );
    }
    return data;
  },

  async messages(id: string): Promise<ConversationMessage[]> {
    const data = await request(
      `/conversations/${encodeURIComponent(id)}/messages`,
    );
    if (!Array.isArray(data) || !data.every(isMessage)) {
      throw new ConversationsApiError(
        "The conversation service returned invalid message data.",
        0,
      );
    }
    return data;
  },

  async delete(id: string): Promise<void> {
    const data = await request(
      `/conversations/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (!isRecord(data) || data.deleted !== true) {
      throw new ConversationsApiError(
        "The conversation could not be deleted.",
        0,
      );
    }
  },
};
