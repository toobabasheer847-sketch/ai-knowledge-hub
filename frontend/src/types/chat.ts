export interface ChatSource {
  document_id: string;
  document_title: string;
}

export interface ChatResponse {
  conversation_id: null;
  answer: string;
  sources: ChatSource[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: "loading" | "error";
  sources?: ChatSource[];
  retryQuestion?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
}
