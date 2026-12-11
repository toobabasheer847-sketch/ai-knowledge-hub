import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../database/client";
import {
  conversations,
  messages,
  type MessageRole,
  type MessageSource,
} from "../database/schema";
import { AppError } from "../errors/app-error";

export const NEW_CONVERSATION_TITLE = "New conversation";
export const CONVERSATION_TITLE_MAX_LENGTH = 120;
export const CONVERSATION_CONTEXT_MESSAGE_LIMIT = 8;
export const CONVERSATION_CONTEXT_CHARACTER_LIMIT = 1200;

export interface ConversationContextMessage {
  role: MessageRole;
  content: string;
}

export function validateConversationId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new AppError(400, "Conversation ID must be a valid UUID.");
  }

  return value;
}

export function createConversationTitle(question: string): string {
  const normalized = question.trim().replace(/\s+/g, " ");
  if (!normalized) {
    return NEW_CONVERSATION_TITLE;
  }
  if (normalized.length <= CONVERSATION_TITLE_MAX_LENGTH) {
    return normalized;
  }

  const titleLimit = CONVERSATION_TITLE_MAX_LENGTH - 1;
  const lastSpace = normalized.lastIndexOf(" ", titleLimit);
  const end = lastSpace > Math.floor(titleLimit / 2) ? lastSpace : titleLimit;
  return `${normalized.slice(0, end).trimEnd()}…`;
}

export async function createUserConversation(userId: string) {
  const [conversation] = await db
    .insert(conversations)
    .values({ userId, title: NEW_CONVERSATION_TITLE })
    .returning({
      id: conversations.id,
      title: conversations.title,
      createdAt: conversations.createdAt,
    });

  return conversation;
}

export async function listUserConversations(userId: string) {
  return db
    .select({
      id: conversations.id,
      title: conversations.title,
      createdAt: conversations.createdAt,
    })
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.createdAt), desc(conversations.id));
}

export async function getUserConversation(
  userId: string,
  id: unknown,
) {
  const conversationId = validateConversationId(id);
  const [conversation] = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      createdAt: conversations.createdAt,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
    .limit(1);

  if (!conversation) {
    throw new AppError(404, "Conversation not found.");
  }
  return conversation;
}

export async function listUserConversationMessages(
  userId: string,
  id: unknown,
) {
  const conversation = await getUserConversation(userId, id);
  return db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      sources: messages.sources,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.conversationId, conversation.id))
    .orderBy(asc(messages.createdAt), asc(messages.id));
}

export async function deleteUserConversation(
  userId: string,
  id: unknown,
): Promise<void> {
  const conversationId = validateConversationId(id);
  const deleted = await db
    .delete(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
    .returning({ id: conversations.id });

  if (deleted.length === 0) {
    throw new AppError(404, "Conversation not found.");
  }
}

export async function loadConversationContext(
  userId: string,
  id: unknown,
): Promise<ConversationContextMessage[]> {
  const conversation = await getUserConversation(userId, id);
  const recentMessages = await db
    .select({
      role: messages.role,
      content: messages.content,
    })
    .from(messages)
    .where(eq(messages.conversationId, conversation.id))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(CONVERSATION_CONTEXT_MESSAGE_LIMIT);

  let remainingCharacters = CONVERSATION_CONTEXT_MESSAGE_LIMIT *
    CONVERSATION_CONTEXT_CHARACTER_LIMIT;
  return recentMessages
    .reverse()
    .map((message) => {
      const content = message.content.slice(
        0,
        Math.min(CONVERSATION_CONTEXT_CHARACTER_LIMIT, remainingCharacters),
      );
      remainingCharacters -= content.length;
      return { role: message.role, content };
    })
    .filter((message) => message.content.length > 0);
}

export async function persistChatTurn(
  userId: string,
  conversationId: string | null,
  question: string,
  answer: string,
  sources: MessageSource[],
) {
  return db.transaction(async (transaction) => {
    let activeConversationId = conversationId;
    let conversationTitle = createConversationTitle(question);

    if (activeConversationId === null) {
      const [created] = await transaction
        .insert(conversations)
        .values({ userId, title: conversationTitle })
        .returning({
          id: conversations.id,
          title: conversations.title,
          createdAt: conversations.createdAt,
        });
      activeConversationId = created.id;
      conversationTitle = created.title;
    } else {
      const [ownedConversation] = await transaction
        .select({
          id: conversations.id,
          title: conversations.title,
          createdAt: conversations.createdAt,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, activeConversationId),
            eq(conversations.userId, userId),
          ),
        )
        .limit(1);

      if (!ownedConversation) {
        throw new AppError(404, "Conversation not found.");
      }

      conversationTitle = ownedConversation.title;
      if (conversationTitle === NEW_CONVERSATION_TITLE) {
        conversationTitle = createConversationTitle(question);
        await transaction
          .update(conversations)
          .set({ title: conversationTitle })
          .where(eq(conversations.id, ownedConversation.id));
      }
    }

    const [userMessage] = await transaction
      .insert(messages)
      .values({
        conversationId: activeConversationId,
        role: "user",
        content: question,
        sources: [],
        createdAt: sql`clock_timestamp()`,
      })
      .returning({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        sources: messages.sources,
        createdAt: messages.createdAt,
      });
    const [assistantMessage] = await transaction
      .insert(messages)
      .values({
        conversationId: activeConversationId,
        role: "assistant",
        content: answer,
        sources,
        createdAt: sql`clock_timestamp()`,
      })
      .returning({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        sources: messages.sources,
        createdAt: messages.createdAt,
      });

    return {
      conversation: {
        id: activeConversationId,
        title: conversationTitle,
      },
      messages: [userMessage, assistantMessage],
    };
  });
}
