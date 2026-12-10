import type { AnswerEvent, Source, Turn } from "@app/ai";
import { authDb, db } from "@app/db";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Ai, createApp } from "../src/app";
import { axis, deleteTestUsers, origin, owner, seed, signUp } from "./helpers";

// Stand-ins for the paid calls; each test sets what it needs. Recorded calls let tests check what
// the route sent.
const calls = { rewrite: [] as [string, Turn[]][], embed: [] as string[], answer: [] as [string, Source[]][] };
let answerEvents: () => AsyncIterable<AnswerEvent>;
let score = 0.9;
const ai: Ai = {
  rewrite: async (q, history) => (calls.rewrite.push([q, history]), history.length ? `${q} (standalone)` : q),
  embedQuery: async (q) => (calls.embed.push(q), axis(0)),
  rerank: async (_q, docs, topK) => docs.slice(0, topK).map((_, index) => ({ index, score })),
  answer: (q, sources) => (calls.answer.push([q, sources]), answerEvents()),
};
const app = createApp(undefined, ai);

async function* events(...list: AnswerEvent[]) {
  for (const e of list) yield e;
}

let alice: Awaited<ReturnType<typeof signUp>>;
let bob: Awaited<ReturnType<typeof signUp>>;
let leaseChunk: string;

const as = (who: { cookie: string[] }) => ({
  get: (path: string) => request(app).get(path).set("Cookie", who.cookie),
  post: (path: string, body: object = {}) => request(app).post(path).set("Cookie", who.cookie).set("Origin", origin).send(body),
  del: (path: string) => request(app).delete(path).set("Cookie", who.cookie).set("Origin", origin),
});

// Reads the whole SSE response as [event, data] pairs.
async function ask(who: { cookie: string[] }, conversationId: string, question: string) {
  const res = await as(who)
    .post(`/api/conversations/${conversationId}/messages`, { question })
    .buffer(true)
    .parse((r, cb) => {
      let text = "";
      r.on("data", (c: Buffer) => (text += c.toString()));
      r.on("end", () => cb(null, text));
    });
  expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
  return (res.body as string)
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const [, name] = /^event: (.+)$/m.exec(block)!;
      const [, data] = /^data: (.+)$/m.exec(block)!;
      return [name!, JSON.parse(data!)] as [string, Record<string, unknown>];
    })
    .filter(([name]) => name !== "status");
}

const newConversation = async (who: { cookie: string[] }) => (await as(who).post("/api/conversations")).body.conversation.id as string;

beforeAll(async () => {
  alice = await signUp(app);
  bob = await signUp(app);
  const ids = await seed(alice.userId, "Lease.pdf", [{ content: "Either party may terminate with 90 days notice.", vector: axis(0) }]);
  leaseChunk = ids[0]!;
});

beforeEach(() => {
  calls.rewrite = [];
  calls.embed = [];
  calls.answer = [];
  score = 0.9;
  answerEvents = () => events();
});

afterAll(async () => {
  await deleteTestUsers();
  await Promise.all([owner.end(), db.$client.end(), authDb.$client.end()]);
});

describe("conversations", () => {
  it("creates, lists, reads and deletes a conversation, and hides it from other users", async () => {
    const res = await as(alice).post("/api/conversations");
    expect(res.status).toBe(201);
    const id = res.body.conversation.id;

    expect((await as(alice).get("/api/conversations")).body.conversations.map((c: { id: string }) => c.id)).toContain(id);
    expect((await as(bob).get("/api/conversations")).body.conversations).toEqual([]);
    expect((await as(bob).get(`/api/conversations/${id}`)).status).toBe(404);
    expect((await as(bob).del(`/api/conversations/${id}`)).status).toBe(404);

    expect((await as(alice).del(`/api/conversations/${id}`)).status).toBe(204);
    expect((await as(alice).get(`/api/conversations/${id}`)).status).toBe(404);
  });

  it("rejects an empty question, a bad ID and another user's conversation", async () => {
    const id = await newConversation(alice);
    expect((await as(alice).post(`/api/conversations/${id}/messages`, { question: "  " })).status).toBe(400);
    expect((await as(alice).post(`/api/conversations/not-a-uuid/messages`, { question: "Hi?" })).status).toBe(400);
    const res = await as(bob).post(`/api/conversations/${id}/messages`, { question: "What is the notice period?" });
    expect(res.status).toBe(404);
    expect(calls.embed).toEqual([]);
  });
});

describe("asking a question", () => {
  it("streams verified sentences with where they came from, then saves the answer", async () => {
    answerEvents = () =>
      events(
        { type: "dropped" },
        { type: "sentence", text: "The notice period is 90 days.", citations: [{ sourceId: "S1", quote: "terminate with 90 days notice" }] },
      );
    const id = await newConversation(alice);

    const stream = await ask(alice, id, "What is the notice period?");

    const citation = { chunkId: leaseChunk, title: "Lease.pdf", versionNo: 1, page: 1, quote: "terminate with 90 days notice" };
    expect(stream).toEqual([
      ["sentence", { text: "The notice period is 90 days.", citations: [expect.objectContaining(citation)] }],
      ["done", { messageId: expect.any(String), dropped: 1 }],
    ]);
    expect(calls.answer).toEqual([
      ["What is the notice period?", [{ id: "S1", title: "Lease.pdf", page: 1, content: "Either party may terminate with 90 days notice." }]],
    ]);

    const saved = (await as(alice).get(`/api/conversations/${id}`)).body;
    expect(saved.conversation.title).toBe("What is the notice period?");
    expect(saved.messages).toEqual([
      expect.objectContaining({ role: "user", content: "What is the notice period?", status: "answered" }),
      expect.objectContaining({
        role: "assistant",
        content: "The notice period is 90 days.",
        status: "answered",
        dropped: 1,
        parts: [{ type: "sentence", text: "The notice period is 90 days." }],
        citations: [expect.objectContaining({ ...citation, sentence: 0 })],
      }),
    ]);
  });

  it("says not found, with the closest passages, when nothing is relevant enough, without asking Claude", async () => {
    score = 0.1;
    const id = await newConversation(alice);

    expect(await ask(alice, id, "Who won the 1998 World Cup?")).toEqual([
      ["not_found", { passages: [{ title: "Lease.pdf", versionNo: 1, page: 1, text: "Either party may terminate with 90 days notice." }] }],
      ["done", { messageId: expect.any(String), dropped: 0 }],
    ]);
    expect(calls.answer).toEqual([]);
    const saved = (await as(alice).get(`/api/conversations/${id}`)).body;
    expect(saved.messages[1]).toMatchObject({ role: "assistant", status: "not_found", citations: [] });
  });

  it("says not found when every sentence fails its check", async () => {
    answerEvents = () => events({ type: "dropped" }, { type: "dropped" });
    const id = await newConversation(alice);
    const stream = await ask(alice, id, "What is the notice period?");
    expect(stream.map(([name]) => name)).toEqual(["not_found", "done"]);
    expect(stream[1]![1]).toMatchObject({ dropped: 2 });
  });

  it("searches with a standalone rewrite of a follow-up, built from the conversation so far", async () => {
    answerEvents = () =>
      events({ type: "sentence", text: "It is 90 days.", citations: [{ sourceId: "S1", quote: "terminate with 90 days notice" }] });
    const id = await newConversation(alice);
    await ask(alice, id, "What is the notice period?");
    await ask(alice, id, "Is that for both sides?");

    expect(calls.rewrite[1]).toEqual([
      "Is that for both sides?",
      [
        { role: "user", content: "What is the notice period?" },
        { role: "assistant", content: "It is 90 days." },
      ],
    ]);
    expect(calls.embed[1]).toBe("Is that for both sides? (standalone)");
  });

  it("ends the stream with a plain error, not the cause, when something fails mid-answer", async () => {
    answerEvents = async function* () {
      yield* [];
      throw new Error("secret document text in an error");
    };
    const id = await newConversation(alice);
    expect(await ask(alice, id, "What is the notice period?")).toEqual([
      ["error", { message: "Something went wrong. Please try again." }],
    ]);
  });

  it("asks the user to wait when a model provider is rate-limiting, instead of a generic error", async () => {
    answerEvents = async function* () {
      yield* [];
      throw Object.assign(new Error("Too Many Requests"), { statusCode: 429 }); // Voyage's shape
    };
    const id = await newConversation(alice);
    expect(await ask(alice, id, "What is the notice period?")).toEqual([
      ["error", { message: "Too many questions right now. Wait a minute and ask again." }],
    ]);
  });

  it("never searches another user's documents", async () => {
    const id = await newConversation(bob);
    score = 0.9;
    expect((await ask(bob, id, "What is the notice period?")).map(([name]) => name)).toEqual(["not_found", "done"]);
    expect(calls.answer).toEqual([]);
  });
});
