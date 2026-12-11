import {
  check,
  customType,
  foreignKey,
  integer,
  index,
  jsonb,
  pgTable,
  timestamp,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    email: varchar("email", { length: 254 }).notNull(),
    password: varchar("password", { length: 255 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    check("users_name_not_empty", sql`length(trim(${table.name})) > 0`),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => [
    index("auth_sessions_user_id_idx").on(table.userId),
    index("auth_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export type DocumentStatus =
  | "Pending"
  | "Processing"
  | "Completed"
  | "Failed";

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    fileName: varchar("file_name", { length: 255 }),
    filePath: varchar("file_path", { length: 1024 }),
    extractedText: text("extracted_text"),
    status: varchar("status", { length: 20 })
      .$type<DocumentStatus>()
      .notNull()
      .default("Pending"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("documents_id_user_id_unique").on(table.id, table.userId),
    index("documents_user_id_idx").on(table.userId),
    index("documents_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    check("documents_title_not_empty", sql`length(trim(${table.title})) > 0`),
    check(
      "documents_status_valid",
      sql`${table.status} IN ('Pending', 'Processing', 'Completed', 'Failed')`,
    ),
  ],
);

export const vector1536 = customType<{
  data: number[];
  driverData: string;
}>({
  dataType: () => "vector(1536)",
  toDriver: (value) => {
    if (value.length !== 1536) {
      throw new Error("Expected an embedding with exactly 1536 dimensions.");
    }

    return `[${value.join(",")}]`;
  },
  fromDriver: (value) => value.slice(1, -1).split(",").map(Number),
});

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    embedding: vector1536("embedding").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.documentId, table.userId],
      foreignColumns: [documents.id, documents.userId],
      name: "document_chunks_document_user_id_fk",
    }).onDelete("cascade"),
    index("document_chunks_document_id_idx").on(table.documentId),
    index("document_chunks_user_id_idx").on(table.userId),
    uniqueIndex("document_chunks_document_chunk_index_unique").on(
      table.documentId,
      table.chunkIndex,
    ),
    index("document_chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
    check("document_chunks_chunk_index_nonnegative", sql`${table.chunkIndex} >= 0`),
  ],
);

export type MessageRole = "user" | "assistant";

export interface MessageSource {
  document_id: string;
  document_title: string;
}

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("conversations_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    check(
      "conversations_title_not_empty",
      sql`length(trim(${table.title})) > 0`,
    ),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).$type<MessageRole>().notNull(),
    content: text("content").notNull(),
    sources: jsonb("sources")
      .$type<MessageSource[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("messages_conversation_id_created_at_idx").on(
      table.conversationId,
      table.createdAt,
    ),
    check(
      "messages_role_valid",
      sql`${table.role} IN ('user', 'assistant')`,
    ),
  ],
);
