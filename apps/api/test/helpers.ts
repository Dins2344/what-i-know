import { randomUUID } from "node:crypto";
import type { Express } from "express";
import pg from "pg";
import request from "supertest";
import { expect } from "vitest";

// Owner connection: test setup and assertions only. The code under test never uses it.
export const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const origin = process.env.BETTER_AUTH_URL!;

export async function signUp(app: Express) {
  const email = `test-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/sign-up/email")
    .set("Origin", origin)
    .send({ email, password: "correct horse battery", name: "Test" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { cookie: res.headers["set-cookie"] as unknown as string[], userId: res.body.user.id as string };
}

export const deleteTestUsers = () => owner.query(`delete from "user" where email like 'test-%@example.test'`);

// A unit vector along one axis: chunks on the same axis as a query vector are nearest.
export const axis = (i: number) => Array.from({ length: 1024 }, (_, d) => (d === i ? 1 : 0));

// A ready document with one chunk per entry, each in its own version (version n+1); only entries
// with current !== false are live. Returns the chunk IDs.
export async function seed(userId: string, title: string, chunks: { content: string; vector: number[]; current?: boolean }[]) {
  const {
    rows: [doc],
  } = await owner.query(`insert into documents (user_id, title) values ($1, $2) returning id`, [userId, title]);
  const ids: string[] = [];
  for (const [n, c] of chunks.entries()) {
    const current = c.current ?? true;
    const {
      rows: [v],
    } = await owner.query(
      `insert into document_versions (document_id, user_id, version_no, filename, mime_type, size_bytes, sha256, status, is_current)
       values ($1, $2, $3, $4, 'text/plain', 1, $5, 'ready', $6) returning id`,
      [doc.id, userId, n + 1, title, randomUUID(), current],
    );
    const {
      rows: [chunk],
    } = await owner.query(
      `insert into chunks (version_id, document_id, user_id, is_current, ordinal, kind, page_start, page_end, content, spans, embedding)
       values ($1, $2, $3, $4, 0, 'text', 1, 1, $5, '[]', $6) returning id`,
      [v.id, doc.id, userId, current, c.content, JSON.stringify(c.vector)],
    );
    ids.push(chunk.id);
  }
  return ids;
}
