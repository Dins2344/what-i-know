import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { authDb, db, documents, withUser } from "@app/db";
import pg from "pg";
import pino from "pino";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";

const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const origin = process.env.BETTER_AUTH_URL!;
const app = createApp();

async function signUp(email = `test-${randomUUID()}@example.test`) {
  const res = await request(app)
    .post("/api/auth/sign-up/email")
    .set("Origin", origin)
    .send({ email, password: "correct horse battery", name: "Test" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { cookie: res.headers["set-cookie"] as unknown as string[], userId: res.body.user.id as string };
}

afterAll(async () => {
  await owner.query(`delete from "user" where email like 'test-%@example.test'`);
  await Promise.all([owner.end(), db.$client.end(), authDb.$client.end()]);
});

describe("sessions", () => {
  it("rejects a protected route without a session", async () => {
    await request(app).delete("/api/account").expect(401);
  });

  it("rejects a protected route with a forged session cookie", async () => {
    await request(app).delete("/api/account").set("Cookie", "better-auth.session_token=forged").expect(401);
  });
});

describe("DELETE /api/account", () => {
  it("removes the user, their sessions and all their data", async () => {
    const { cookie, userId } = await signUp();
    await withUser(userId, (tx) => tx.insert(documents).values({ userId, title: "Lease.pdf" }));

    await request(app).delete("/api/account").set("Cookie", cookie).set("Origin", origin).expect(204);

    const { rows } = await owner.query(
      `select (select count(*)::int from "user" where id = $1) as users,
              (select count(*)::int from session where user_id = $1) as sessions,
              (select count(*)::int from documents where user_id = $1) as documents`,
      [userId],
    );
    expect(rows[0]).toEqual({ users: 0, sessions: 0, documents: 0 });
    await request(app).delete("/api/account").set("Cookie", cookie).expect(401);
  });
});

describe("request logging", () => {
  it("never writes cookies or request bodies to the log", async () => {
    let out = "";
    const sink = new Writable({
      write(chunk, _enc, done) {
        out += chunk.toString();
        done();
      },
    });
    const logged = createApp(pino(sink));
    const secretBody = `confidential clause ${randomUUID()}`;

    await request(logged)
      .post("/api/auth/sign-in/email")
      .set("Origin", origin)
      .set("Cookie", "better-auth.session_token=cookie-secret-value")
      .send({ email: "nobody@example.test", password: secretBody });

    expect(out).toContain("/api/auth/sign-in/email");
    expect(out).not.toContain("cookie-secret-value");
    expect(out).not.toContain(secretBody);
  });
});
