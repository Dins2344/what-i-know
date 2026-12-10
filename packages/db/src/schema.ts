// Table definitions. RLS policies and grants are raw SQL in ../migrations (see the *_rls migration).
// Every user table carries user_id. Child tables reference (parent_id, user_id), so a row can never
// point at another user's parent: foreign-key checks bypass RLS, the composite key does not.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

// ---- Better Auth (core schema, v1.7). Accessed only by the auth_user role. ----

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ipAddress: text(),
    userAgent: text(),
    userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.identifier)],
);

// ---- App tables. Accessed only by app_user, under forced RLS. ----

export const documents = pgTable(
  "documents",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.id, t.userId)],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid().primaryKey().defaultRandom(),
    documentId: uuid().notNull(),
    userId: text().notNull(),
    versionNo: integer().notNull(),
    filename: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    status: text({ enum: ["queued", "parsing", "embedding", "ready", "failed"] }).notNull(),
    progress: jsonb().notNull().default({}), // pagesDone, pagesTotal, step
    pageCount: integer(),
    isCurrent: boolean().notNull().default(false),
    briefing: jsonb(), // summary, parties, dates, amounts, suggested questions
    hiddenText: jsonb(), // spans found and kept out of the index
    pageFlags: jsonb(), // pages read by vision: scanned, table not verified, unreadable
    docEmbedding: vector({ dimensions: 1024 }), // mean of chunk vectors, for version matching
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "versions_document_fk", columns: [t.documentId, t.userId], foreignColumns: [documents.id, documents.userId] }).onDelete(
      "cascade",
    ),
    unique().on(t.id, t.userId),
    unique().on(t.documentId, t.versionNo),
    uniqueIndex("one_current_version").on(t.documentId).where(sql`${t.isCurrent}`),
    check("document_versions_status_check", sql`${t.status} in ('queued','parsing','embedding','ready','failed')`),
  ],
);

export const documentFiles = pgTable(
  "document_files",
  {
    versionId: uuid().primaryKey(),
    userId: text().notNull(),
    bytes: bytea().notNull(),
  },
  (t) => [
    foreignKey({ name: "files_version_fk",
      columns: [t.versionId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.userId],
    }).onDelete("cascade"),
  ],
);

export const chunks = pgTable(
  "chunks",
  {
    id: uuid().primaryKey().defaultRandom(),
    versionId: uuid().notNull(),
    documentId: uuid().notNull(),
    userId: text().notNull(),
    isCurrent: boolean().notNull(), // copied from the version, flipped in the same transaction
    ordinal: integer().notNull(),
    kind: text({ enum: ["text", "table", "scanned"] }).notNull(),
    headingPath: text().array().notNull().default(sql`'{}'`),
    pageStart: integer().notNull(),
    pageEnd: integer().notNull(),
    content: text().notNull(),
    spans: jsonb().notNull(), // character ranges to page and bounding boxes
    embedding: vector({ dimensions: 1024 }).notNull(),
    tsv: tsvector().generatedAlwaysAs(sql`to_tsvector('simple', content)`),
  },
  (t) => [
    foreignKey({ name: "chunks_version_fk",
      columns: [t.versionId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.userId],
    }).onDelete("cascade"),
    foreignKey({ name: "chunks_document_fk", columns: [t.documentId, t.userId], foreignColumns: [documents.id, documents.userId] }).onDelete(
      "cascade",
    ),
    check("chunks_kind_check", sql`${t.kind} in ('text','table','scanned')`),
    index("chunks_embedding").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv").using("gin", t.tsv),
    index("chunks_owner_current").on(t.userId, t.isCurrent),
  ],
);

export const versionDiffs = pgTable(
  "version_diffs",
  {
    id: uuid().primaryKey().defaultRandom(),
    documentId: uuid().notNull(),
    fromVersionId: uuid().notNull(),
    toVersionId: uuid().notNull(),
    userId: text().notNull(),
    changes: jsonb().notNull(), // [{summary, oldPage, newPage}]
  },
  (t) => [
    foreignKey({ name: "diffs_document_fk", columns: [t.documentId, t.userId], foreignColumns: [documents.id, documents.userId] }).onDelete(
      "cascade",
    ),
    foreignKey({ name: "diffs_from_version_fk",
      columns: [t.fromVersionId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.userId],
    }).onDelete("cascade"),
    foreignKey({ name: "diffs_to_version_fk",
      columns: [t.toVersionId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.userId],
    }).onDelete("cascade"),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.id, t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid().notNull(),
    userId: text().notNull(),
    role: text({ enum: ["user", "assistant"] }).notNull(),
    content: text().notNull(),
    status: text({ enum: ["answered", "not_found", "source_deleted"] })
      .notNull()
      .default("answered"),
    // Assistant messages: the verified sentences and conflicts as streamed, and how many were dropped.
    parts: jsonb(),
    dropped: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ name: "messages_conversation_fk",
      columns: [t.conversationId, t.userId],
      foreignColumns: [conversations.id, conversations.userId],
    }).onDelete("cascade"),
    unique().on(t.id, t.userId),
    check("messages_role_check", sql`${t.role} in ('user','assistant')`),
    check("messages_status_check", sql`${t.status} in ('answered','not_found','source_deleted')`),
  ],
);

export const citations = pgTable(
  "citations",
  {
    id: uuid().primaryKey().defaultRandom(),
    messageId: uuid().notNull(),
    userId: text().notNull(),
    // Survive a document delete: the link goes null and the delete transaction clears the quote.
    chunkId: uuid().references(() => chunks.id, { onDelete: "set null" }),
    versionId: uuid().references(() => documentVersions.id, { onDelete: "set null" }),
    page: integer(),
    quote: text(),
    sentence: integer(), // index into the message's parts
  },
  (t) => [
    foreignKey({ name: "citations_message_fk", columns: [t.messageId, t.userId], foreignColumns: [messages.id, messages.userId] }).onDelete(
      "cascade",
    ),
  ],
);
