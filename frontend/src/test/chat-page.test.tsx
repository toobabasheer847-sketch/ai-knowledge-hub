import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPage } from "../pages/ChatPage";
import { chatApi } from "../services/chat-api";
import { conversationsApi } from "../services/conversations-api";
import type {
  ChatResponse,
  ConversationMessage,
  ConversationRecord,
} from "../types/chat";
import { deferred, renderPage } from "./render";

vi.mock("../services/chat-api", () => ({
  chatApi: {
    ask: vi.fn(),
  },
}));

vi.mock("../services/conversations-api", () => ({
  conversationsApi: {
    create: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(),
    list: vi.fn(),
    messages: vi.fn(),
  },
}));

function makeConversation(id: string, title: string): ConversationRecord {
  return {
    id,
    title,
    createdAt: "2026-01-15T12:00:00.000Z",
  };
}

function makeMessage(
  id: string,
  content: string,
): ConversationMessage {
  return {
    id,
    role: "assistant",
    content,
    sources: [],
    createdAt: "2026-01-15T12:01:00.000Z",
  };
}

beforeEach(() => {
  vi.mocked(chatApi.ask).mockReset();
  vi.mocked(conversationsApi.list).mockReset().mockResolvedValue([]);
  vi.mocked(conversationsApi.create).mockReset();
  vi.mocked(conversationsApi.messages).mockReset().mockResolvedValue([]);
  vi.mocked(conversationsApi.delete).mockReset().mockResolvedValue(undefined);
});

describe("chat and conversation history", () => {
  it("loads saved conversations and renders selected messages", async () => {
    const user = userEvent.setup();
    const first = makeConversation("conversation-1", "Research history");
    const second = makeConversation("conversation-2", "Planning notes");
    const request = deferred<ConversationRecord[]>();
    vi.mocked(conversationsApi.list).mockReturnValue(request.promise);
    vi.mocked(conversationsApi.messages).mockResolvedValue([
      makeMessage("message-1", "A saved assistant answer."),
    ]);
    renderPage(<ChatPage />, "/chat");

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading conversations",
    );
    await act(async () => request.resolve([first, second]));

    await user.click(
      await screen.findByRole("button", { name: "Research history" }),
    );
    expect(await screen.findByText("A saved assistant answer.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Research history" }),
    ).toHaveAttribute("aria-current", "page");
    expect(conversationsApi.messages).toHaveBeenCalledWith(first.id);
  });

  it("shows history API errors and can retry loading history", async () => {
    const user = userEvent.setup();
    const conversation = makeConversation("conversation-1", "Recovered history");
    vi.mocked(conversationsApi.list)
      .mockRejectedValueOnce(new Error("History service unavailable."))
      .mockResolvedValueOnce([conversation]);
    renderPage(<ChatPage />, "/chat");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "History service unavailable.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("button", { name: "Recovered history" }),
    ).toBeInTheDocument();
  });

  it("creates a conversation and shows its pending state", async () => {
    const user = userEvent.setup();
    const conversation = makeConversation("conversation-new", "New research");
    const request = deferred<ConversationRecord>();
    vi.mocked(conversationsApi.create).mockReturnValue(request.promise);
    renderPage(<ChatPage />, "/chat");

    expect(
      await screen.findByText(/No conversations yet/),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "New conversation" }),
    );
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();

    await act(async () => request.resolve(conversation));
    expect(
      await screen.findByRole("button", { name: "New research" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", {
        name: "Ask a question about your documents",
      }),
    ).toBeEnabled();
  });

  it("submits a question, shows loading, and renders the answer and source", async () => {
    const user = userEvent.setup();
    const conversation = makeConversation("conversation-created", "Question");
    const response = deferred<ChatResponse>();
    vi.mocked(conversationsApi.list)
      .mockResolvedValueOnce([])
      .mockResolvedValue([conversation]);
    vi.mocked(conversationsApi.create).mockResolvedValue(conversation);
    vi.mocked(chatApi.ask).mockReturnValue(response.promise);
    renderPage(<ChatPage />, "/chat");

    await screen.findByText(/No conversations yet/);
    const question =
      screen.getByRole("textbox", {
        name: "Ask a question about your documents",
      });
    await user.type(question, "  Summarize the research.  ");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText("Finding an answer in your documents…"),
    ).toBeInTheDocument();
    expect(chatApi.ask).toHaveBeenCalledWith(
      conversation.id,
      "Summarize the research.",
    );
    await act(async () =>
      response.resolve({
        conversation_id: conversation.id,
        answer: "The research has three main findings.",
        sources: [
          { document_id: "doc-1", document_title: "Research brief" },
        ],
      }),
    );

    expect(
      await screen.findByText("The research has three main findings."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Research brief/ }),
    ).toHaveAttribute("href", "/documents/doc-1");
  });

  it("renders chat API errors and allows retry", async () => {
    const user = userEvent.setup();
    const conversation = makeConversation("conversation-1", "Existing question");
    const answer: ChatResponse = {
      conversation_id: conversation.id,
      answer: "The retry succeeded.",
      sources: [],
    };
    vi.mocked(conversationsApi.list).mockResolvedValue([conversation]);
    vi.mocked(chatApi.ask)
      .mockRejectedValueOnce(new Error("Chat service unavailable."))
      .mockResolvedValueOnce(answer);
    renderPage(<ChatPage />, "/chat");

    await user.click(
      await screen.findByRole("button", { name: "Existing question" }),
    );
    const question =
      screen.getByRole("textbox", {
        name: "Ask a question about your documents",
      });
    await user.type(question, "What changed?");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Chat service unavailable.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("The retry succeeded.")).toBeInTheDocument();
    expect(chatApi.ask).toHaveBeenCalledTimes(2);
  });
});
