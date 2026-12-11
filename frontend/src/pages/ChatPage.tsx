import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "react-router-dom";
import { chatApi } from "../services/chat-api";
import type { ChatConversation, ChatMessage } from "../types/chat";

const SUGGESTED_QUESTIONS = [
  "What are the key points in my documents?",
  "Summarize the main policy details.",
  "What dates or deadlines should I know about?",
];

function createId(): string {
  return globalThis.crypto.randomUUID();
}

function ChatBubble({
  message,
  onRetry,
}: {
  message: ChatMessage;
  onRetry: (messageId: string, question: string) => void;
}) {
  const isAssistant = message.role === "assistant";
  const retryQuestion = message.retryQuestion;

  return (
    <article
      className={`chat-message ${isAssistant ? "chat-message-assistant" : "chat-message-user"}`}
      aria-label={isAssistant ? "Assistant response" : "Your message"}
    >
      <div className={`chat-message-avatar ${isAssistant ? "chat-avatar-ai" : "chat-avatar-user"}`} aria-hidden="true">
        {isAssistant ? "✦" : "Y"}
      </div>
      <div className="chat-message-body">
        <div className="chat-message-heading">
          <strong>{isAssistant ? "Knowledge assistant" : "You"}</strong>
          {isAssistant && <span>AI response</span>}
        </div>
        {message.status === "loading" ? (
          <p className="chat-typing" role="status">
            <span className="button-spinner" aria-hidden="true" />
            Finding an answer in your documents…
          </p>
        ) : (
          <p
            className={`chat-message-content${message.status === "error" ? " chat-message-error" : ""}`}
            role={message.status === "error" ? "alert" : undefined}
          >
            {message.content}
          </p>
        )}
        {message.status === "error" && retryQuestion && (
          <button
            className="chat-retry-button"
            type="button"
            onClick={() => onRetry(message.id, retryQuestion)}
          >
            Try again
          </button>
        )}
        {isAssistant && message.sources && message.sources.length > 0 && (
          <section className="chat-sources" aria-label="Source documents">
            <p className="chat-sources-label">Sources</p>
            <ul>
              {message.sources.map((source) => (
                <li key={source.document_id}>
                  <Link to={`/documents/${encodeURIComponent(source.document_id)}`}>
                    <span className="chat-source-icon" aria-hidden="true">▤</span>
                    <span className="chat-source-details">
                      <strong>{source.document_title}</strong>
                      <code>ID: {source.document_id}</code>
                    </span>
                    <span className="chat-source-arrow" aria-hidden="true">↗</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}

export function ChatPage() {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingConversationIds, setPendingConversationIds] = useState<string[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const pendingRef = useRef(new Set<string>());
  const submissionLockRef = useRef(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeConversation = conversations.find(
    (conversation) => conversation.id === activeConversationId,
  );
  const isPending = pendingConversationIds.length > 0;

  useEffect(() => {
    const messageList = messageListRef.current;
    if (messageList) {
      messageList.scrollTo({ top: messageList.scrollHeight, behavior: "smooth" });
    }
  }, [activeConversation?.messages]);

  function startNewConversation() {
    const conversation: ChatConversation = {
      id: createId(),
      title: "New conversation",
      messages: [],
    };
    setConversations((current) => [conversation, ...current]);
    setActiveConversationId(conversation.id);
    setDraft("");
    setIsHistoryOpen(false);
    textareaRef.current?.focus();
  }

  function selectConversation(id: string) {
    setActiveConversationId(id);
    setDraft("");
    setIsHistoryOpen(false);
  }

  async function requestAnswer(
    conversationId: string,
    question: string,
    assistantMessageId: string,
  ) {
    if (submissionLockRef.current || pendingRef.current.has(conversationId)) {
      return;
    }

    submissionLockRef.current = true;
    pendingRef.current.add(conversationId);
    setPendingConversationIds((current) => [...current, conversationId]);
    setConversations((current) =>
      current.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) =>
          message.id === assistantMessageId
            ? {
                ...message,
                content: "",
                status: "loading",
                retryQuestion: undefined,
              }
            : message,
        ),
      })),
    );

    try {
      const result = await chatApi.ask(question);
      setConversations((current) =>
        current.map((conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.id === assistantMessageId
              ? {
                  ...message,
                  content: result.answer,
                  status: undefined,
                  sources: result.sources,
                  retryQuestion: undefined,
                }
              : message,
          ),
        })),
      );
    } catch (error) {
      setConversations((current) =>
        current.map((conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.id === assistantMessageId
              ? {
                  ...message,
                  content:
                    error instanceof Error
                      ? error.message
                      : "Your message could not be sent. Please try again.",
                  status: "error",
                  retryQuestion: question,
                }
              : message,
          ),
        })),
      );
    } finally {
      pendingRef.current.delete(conversationId);
      submissionLockRef.current = false;
      setPendingConversationIds((current) =>
        current.filter((id) => id !== conversationId),
      );
    }
  }

  function sendQuestion(questionValue: string) {
    const question = questionValue.trim();
    if (!question || submissionLockRef.current) {
      return;
    }

    const conversationId = activeConversationId ?? createId();
    const userMessage: ChatMessage = {
      id: createId(),
      role: "user",
      content: question,
    };
    const assistantMessage: ChatMessage = {
      id: createId(),
      role: "assistant",
      content: "",
      status: "loading",
    };

    if (!activeConversationId) {
      setActiveConversationId(conversationId);
    }
    setConversations((current) => {
      const existing = current.find((conversation) => conversation.id === conversationId);
      if (!existing) {
        return [
          {
            id: conversationId,
            title: question.slice(0, 48),
            messages: [userMessage, assistantMessage],
          },
          ...current,
        ];
      }
      return current.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              title: conversation.messages.length === 0
                ? question.slice(0, 48)
                : conversation.title,
              messages: [...conversation.messages, userMessage, assistantMessage],
            }
          : conversation,
      );
    });
    setDraft("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    void requestAnswer(conversationId, question, assistantMessage.id);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendQuestion(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      if (draft.trim() && !isPending) {
        sendQuestion(draft);
      }
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
    }
  }

  function handleRetry(messageId: string, question: string) {
    if (!activeConversationId || isPending) {
      return;
    }
    void requestAnswer(activeConversationId, question, messageId);
  }

  return (
    <section className="chat-page" aria-label="AI chat">
      <header className="chat-page-heading">
        <div>
          <p className="eyebrow">Knowledge assistant</p>
          <h1>Ask your documents</h1>
          <p className="page-description">
            Get grounded answers from the documents in your knowledge hub.
          </p>
        </div>
        <button
          className="button button-primary chat-new-button"
          type="button"
          onClick={startNewConversation}
        >
          <span aria-hidden="true">＋</span> New conversation
        </button>
      </header>

      <div className="chat-workspace">
        <aside className={`chat-history${isHistoryOpen ? " chat-history-open" : ""}`} aria-label="Current browser session conversations">
          <div className="chat-history-heading">
            <div>
              <h2>Conversations</h2>
              <span>Current session only</span>
            </div>
            <button
              className="chat-history-add"
              type="button"
              aria-label="Start a new conversation"
              onClick={startNewConversation}
            >
              +
            </button>
          </div>
          {conversations.length === 0 ? (
            <div className="chat-history-empty">
              <span aria-hidden="true">◷</span>
              <p>Your conversations will appear here during this session.</p>
            </div>
          ) : (
            <ul className="chat-conversation-list">
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <button
                    className={`chat-conversation-item${conversation.id === activeConversationId ? " active" : ""}`}
                    type="button"
                    aria-current={conversation.id === activeConversationId ? "page" : undefined}
                    onClick={() => selectConversation(conversation.id)}
                  >
                    <span aria-hidden="true">▱</span>
                    <span>{conversation.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="chat-history-note">
            These conversations are temporary and will not be saved.
          </p>
        </aside>

        <div className="chat-thread">
          <div className="chat-thread-topbar">
            <button
              className="chat-history-toggle"
              type="button"
              aria-expanded={isHistoryOpen}
              onClick={() => setIsHistoryOpen((open) => !open)}
            >
              {isHistoryOpen ? "Hide conversations" : "Conversations"}
            </button>
            <div className="chat-online-label">
              <span aria-hidden="true" />
              Document-grounded answers
            </div>
          </div>

          <div className="chat-message-list" ref={messageListRef} aria-live="polite">
            {activeConversation?.messages.length ? (
              activeConversation.messages.map((message) => (
                <ChatBubble
                  key={message.id}
                  message={message}
                  onRetry={handleRetry}
                />
              ))
            ) : (
              <div className="chat-welcome">
                <span className="chat-welcome-mark" aria-hidden="true">✦</span>
                <p className="eyebrow">Your documents, in conversation</p>
                <h2>What would you like to know?</h2>
                <p className="chat-welcome-copy">
                  Ask a question about your uploaded documents. Answers are based
                  on relevant content from your library.
                </p>
                <div className="chat-suggestions" aria-label="Suggested questions">
                  {SUGGESTED_QUESTIONS.map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={isPending}
                      onClick={() => sendQuestion(question)}
                    >
                      <span aria-hidden="true">↗</span>
                      {question}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form className="chat-composer" onSubmit={handleSubmit}>
            <label className="visually-hidden" htmlFor="chat-question">
              Ask a question about your documents
            </label>
            <div className="chat-composer-input">
              <textarea
                id="chat-question"
                ref={textareaRef}
                rows={1}
                maxLength={2000}
                placeholder="Ask a question about your documents…"
                value={draft}
                onChange={(event) => handleDraftChange(event.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isPending}
              />
              <button
                className="chat-send-button"
                type="submit"
                aria-label={isPending ? "Waiting for an answer" : "Send message"}
                disabled={!draft.trim() || isPending}
              >
                {isPending ? (
                  <span className="button-spinner" aria-hidden="true" />
                ) : (
                  <span aria-hidden="true">↑</span>
                )}
              </button>
            </div>
            <div className="chat-composer-footer">
              <span>Enter to send · Shift + Enter for a new line</span>
              <span>{draft.length}/2000</span>
            </div>
          </form>
        </div>
      </div>
      <p className="chat-disclaimer">
        AI responses can make mistakes. Check the cited documents for important details.
      </p>
    </section>
  );
}
