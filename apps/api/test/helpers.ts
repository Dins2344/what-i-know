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
