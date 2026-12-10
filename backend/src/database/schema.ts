import {
  check,
  customType,
  index,
  pgTable,
  timestamp,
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
