import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  chunks,
  citations,
  conversations,
  db,
  documentFiles,
  documents,
  documentVersions,
  messages,
  migrate,
  versionDiffs,
  withUser,
} from "../src/index";

// Owner connection: test setup only (creating users, checking catalog). The code under test uses app_user.
const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL });

const A = `test-a-${randomUUID()}`;
const B = `test-b-${randomUUID()}`;
const zeroVector = Array.from({ length: 1024 }, () => 0);

// Drizzle wraps driver errors ("Failed query: ..."); the Postgres error is the cause.
async function pgError(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    return (err.cause ?? err).message;
  }
  throw new Error("expected the query to fail");
}

async function createUser(id: string) {
  await owner.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $1, $1 || '@example.test', false, now(), now())`,
    [id],
  );
}

async function createDocument(userId: string, title = "Lease.pdf") {
  return withUser(userId, async (tx) => {
    const [doc] = await tx.insert(documents).values({ userId, title }).returning();
    return doc!;
  });
}

async function createVersion(userId: string, documentId: string, versionNo = 1, isCurrent = true) {
  return withUser(userId, async (tx) => {
    const [v] = await tx
      .insert(documentVersions)
      .values({
        documentId,
        userId,
        versionNo,
        filename: "lease.pdf",
        mimeType: "application/pdf",
        sizeBytes: 3,
        sha256: randomUUID(),
        status: "ready",
        isCurrent,
      })
      .returning();
    return v!;
  });
}

beforeAll(async () => {
  await migrate();
  await createUser(A);
  await createUser(B);
});

afterAll(async () => {
  await owner.query(`delete from "user" where id like 'test-%'`);
  await Promise.all([owner.end(), authPool.end(), db.$client.end()]);
});

describe("row-level security fails closed", () => {
  it("app_user sees no rows when app.user_id is unset", async () => {
    await createDocument(A);
    const rows = await db.select().from(documents);
    expect(rows).toEqual([]);
  });

  it("a pooled connection reused after withUser sees no rows", async () => {
    const client = new pg.Pool({ connectionString: process.env.APP_DATABASE_URL, max: 1 });
    const single = drizzle({ client, casing: "snake_case" });
    try {
      await withUser(A, (tx) => tx.select().from(documents), single);
      const rows = await single.select().from(documents);
      expect(rows).toEqual([]);
    } finally {
      await client.end();
    }
  });

  it("every public table except Better Auth's has forced RLS and a policy", async () => {
    const { rows } = await owner.query<{ relname: string; rls: boolean; forced: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
             (select count(*)::int from pg_policies p where p.tablename = c.relname and p.schemaname = 'public') as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname not in ('user', 'session', 'account', 'verification')`);
    expect(rows.map((r) => r.relname).sort()).toEqual([
      "chunks",
      "citations",
      "conversations",
      "document_files",
      "document_versions",
      "documents",
      "messages",
      "version_diffs",
    ]);
    for (const r of rows) expect(r, r.relname).toMatchObject({ rls: true, forced: true, policies: 1 });
  });
});

describe("tenant isolation", () => {
  it("user B cannot read user A's document", async () => {
    const doc = await createDocument(A);
    const asB = await withUser(B, (tx) => tx.select().from(documents).where(eq(documents.id, doc.id)));
    const asA = await withUser(A, (tx) => tx.select().from(documents).where(eq(documents.id, doc.id)));
    expect(asB).toEqual([]);
    expect(asA).toHaveLength(1);
  });

  it("user B cannot insert a row owned by user A", async () => {
    expect(await pgError(withUser(B, (tx) => tx.insert(documents).values({ userId: A, title: "planted" })))).toMatch(
      /row-level security/,
    );
  });

  it("user B cannot update or delete user A's rows", async () => {
    const doc = await createDocument(A, "original");
    await withUser(B, async (tx) => {
      await tx.update(documents).set({ title: "hijacked" }).where(eq(documents.id, doc.id));
      await tx.delete(documents).where(eq(documents.id, doc.id));
    });
    const [after] = await withUser(A, (tx) => tx.select().from(documents).where(eq(documents.id, doc.id)));
    expect(after?.title).toBe("original");
  });

  it("user B cannot attach a version to user A's document", async () => {
    const doc = await createDocument(A);
    expect(await pgError(createVersion(B, doc.id))).toMatch(/foreign key/);
  });

  it("app_user cannot read Better Auth's tables", async () => {
    expect(await pgError(db.execute(sql`select * from session`))).toMatch(/permission denied/);
  });

  it("auth_user cannot read document tables", async () => {
    await expect(authPool.query("select * from documents")).rejects.toThrow(/permission denied/);
  });
});

describe("versions", () => {
  it("a document cannot have two current versions", async () => {
    const doc = await createDocument(A);
    await createVersion(A, doc.id, 1, true);
    expect(await pgError(createVersion(A, doc.id, 2, true))).toMatch(/one_current_version/);
  });
});

describe("deletion", () => {
  it("deleting a document removes its versions, files, chunks and diffs, and unlinks citations", async () => {
    const doc = await createDocument(A);
    const v1 = await createVersion(A, doc.id, 1, false);
    const v2 = await createVersion(A, doc.id, 2, true);
    const citationId = await withUser(A, async (tx) => {
      await tx.insert(documentFiles).values({ versionId: v2.id, userId: A, bytes: Buffer.from("pdf") });
      const [chunk] = await tx
        .insert(chunks)
        .values({
          versionId: v2.id,
          documentId: doc.id,
          userId: A,
          isCurrent: true,
          ordinal: 0,
          kind: "text",
          pageStart: 1,
          pageEnd: 1,
          content: "The notice period is 60 days.",
          spans: [],
          embedding: zeroVector,
        })
        .returning();
      await tx.insert(versionDiffs).values({
        documentId: doc.id,
        fromVersionId: v1.id,
        toVersionId: v2.id,
        userId: A,
        changes: [],
      });
      const [conv] = await tx.insert(conversations).values({ userId: A }).returning();
      const [msg] = await tx
        .insert(messages)
        .values({ conversationId: conv!.id, userId: A, role: "assistant", content: "60 days." })
        .returning();
      const [cit] = await tx
        .insert(citations)
        .values({ messageId: msg!.id, userId: A, chunkId: chunk!.id, versionId: v2.id, page: 1, quote: "60 days" })
        .returning();
      return cit!.id;
    });

    await withUser(A, (tx) => tx.delete(documents).where(eq(documents.id, doc.id)));

    const { rows } = await owner.query(
      `select
         (select count(*)::int from document_versions where document_id = $1) as versions,
         (select count(*)::int from document_files where version_id = $2) as files,
         (select count(*)::int from chunks where document_id = $1) as chunks,
         (select count(*)::int from version_diffs where document_id = $1) as diffs`,
      [doc.id, v2.id],
    );
    expect(rows[0]).toEqual({ versions: 0, files: 0, chunks: 0, diffs: 0 });

    const [cit] = await withUser(A, (tx) => tx.select().from(citations).where(eq(citations.id, citationId)));
    expect(cit).toMatchObject({ chunkId: null, versionId: null });
  });

  it("deleting a user through Better Auth's role removes all their data", async () => {
    const C = `test-c-${randomUUID()}`;
    await createUser(C);
    const doc = await createDocument(C);
    await createVersion(C, doc.id);
    await withUser(C, (tx) => tx.insert(conversations).values({ userId: C }));

    await authPool.query(`delete from "user" where id = $1`, [C]);

    const { rows } = await owner.query(
      `select
         (select count(*)::int from documents where user_id = $1) as documents,
         (select count(*)::int from document_versions where user_id = $1) as versions,
         (select count(*)::int from conversations where user_id = $1) as conversations`,
      [C],
    );
    expect(rows[0]).toEqual({ documents: 0, versions: 0, conversations: 0 });
  });
});
