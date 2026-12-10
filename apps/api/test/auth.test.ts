import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { authDb, boss, db, documents, startQueue, withUser } from "@app/db";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { deleteTestUsers, origin, owner, signUp } from "./helpers";

const app = createApp();

beforeAll(() => startQueue());

afterAll(async () => {
  await deleteTestUsers();
  await Promise.all([owner.end(), db.$client.end(), authDb.$client.end()]);
});

describe("health", () => {
  // The deploy waits for this commit before calling a deploy done: old containers still
  // answering would otherwise look like a successful deploy.
  it("reports the commit the image was built from, or dev outside an image", async () => {
    expect((await request(app).get("/api/health").expect(200)).body).toEqual({ ok: true, commit: "dev" });
    process.env.COMMIT = "2221815abc";
    try {
      expect((await request(app).get("/api/health").expect(200)).body).toEqual({ ok: true, commit: "2221815abc" });
    } finally {
      delete process.env.COMMIT;
    }
  });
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
    const { cookie, userId } = await signUp(app);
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
  it("logs a server error with its type only: no message, stack or body", async () => {
    let out = "";
    const sink = new Writable({
      write(chunk, _enc, done) {
        out += chunk.toString();
        done();
      },
    });
    const logged = createApp(pino(sink));
    const { cookie } = await signUp(logged);
    const secret = `clause ${randomUUID()}`;

    // Stopping the job queue makes the upload fail after the database write: a real 500 from
    // infrastructure, not a validation error. This is the last test in the file.
    await boss.stop({ graceful: false });
    await request(logged)
      .post("/api/documents")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .attach("file", Buffer.from(`%PDF-1.7 ${secret}`), `${secret}.pdf`)
      .expect(500);

    expect(out).toContain('"statusCode":500');
    expect(out).not.toContain(secret);
    expect(out).not.toContain('"stack"');
    expect(out).not.toContain('"message"');
  });
});
