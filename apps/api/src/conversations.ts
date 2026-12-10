import { type AnswerEvent, answer, embedQuery, rerank, rewrite, type Source, type Turn } from "@app/ai";
import { citations, conversations, documents, documentVersions, messages, withUser } from "@app/db";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { userId } from "./auth";
import { HttpError } from "./errors";
import { type Candidate, search } from "./search";

// The paid calls, passed in so tests can replace them.
export type Ai = {
  rewrite: (question: string, history: Turn[]) => Promise<string>;
  embedQuery: (query: string) => Promise<number[]>;
  rerank: (query: string, documents: string[], topK: number) => Promise<{ index: number; score: number }[]>;
  answer: (question: string, sources: Source[]) => AsyncIterable<AnswerEvent>;
};
export const liveAi: Ai = {
  rewrite: (q, history) => rewrite(q, history),
  embedQuery: (q) => embedQuery(q),
  rerank: (q, docs, topK) => rerank(q, docs, topK),
  answer: (q, sources) => answer(q, sources),
};

const KEEP = 8; // sources the answer model sees
// ponytail: starting value from a handful of live scores (relevant ~0.9, unrelated ~0.35); tune
// against the eval set's unanswerable questions.
const ABSTAIN_BELOW = 0.5;
const NOT_FOUND = "This isn't in your documents.";

const id = z.object({ id: z.uuid() });
const askBody = z.object({ question: z.string().trim().min(1).max(2000) });

function conversationId(req: Request) {
  const p = id.safeParse(req.params);
  if (!p.success) throw new HttpError(400, "That conversation link isn't valid");
  return p.data.id;
}

export function conversationsRouter(ai: Ai) {
  const r = Router();

  r.get("/", async (_req, res) => {
    const rows = await withUser(userId(res), (tx) =>
      tx
        .select({ id: conversations.id, title: conversations.title, createdAt: conversations.createdAt })
        .from(conversations)
        .orderBy(desc(conversations.createdAt)),
    );
    res.json({ conversations: rows });
  });

  r.post("/", async (_req, res) => {
    const uid = userId(res);
    const [row] = await withUser(uid, (tx) =>
      tx.insert(conversations).values({ userId: uid }).returning({ id: conversations.id, title: conversations.title, createdAt: conversations.createdAt }),
    );
    res.status(201).json({ conversation: row });
  });

  r.get("/:id", async (req, res) => {
    const cid = conversationId(req);
    const found = await withUser(userId(res), async (tx) => {
      const [conversation] = await tx
        .select({ id: conversations.id, title: conversations.title, createdAt: conversations.createdAt })
        .from(conversations)
        .where(eq(conversations.id, cid));
      if (!conversation) return null;
      const msgs = await tx
        .select({
          id: messages.id,
          role: messages.role,
          content: messages.content,
          status: messages.status,
          parts: messages.parts,
          dropped: messages.dropped,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.conversationId, cid))
        .orderBy(asc(messages.createdAt));
      // Title and version come through the version row, which is gone if the document was deleted.
      const cites = await tx
        .select({
          messageId: citations.messageId,
          sentence: citations.sentence,
          chunkId: citations.chunkId,
          versionId: citations.versionId,
          documentId: documentVersions.documentId,
          title: documents.title,
          versionNo: documentVersions.versionNo,
          page: citations.page,
          quote: citations.quote,
        })
        .from(citations)
        .innerJoin(messages, eq(messages.id, citations.messageId))
        .leftJoin(documentVersions, eq(documentVersions.id, citations.versionId))
        .leftJoin(documents, eq(documents.id, documentVersions.documentId))
        .where(eq(messages.conversationId, cid));
      return {
        conversation,
        messages: msgs.map((m) => ({ ...m, citations: cites.filter((c) => c.messageId === m.id).map(({ messageId: _, ...c }) => c) })),
      };
    });
    if (!found) throw new HttpError(404, "Conversation not found");
    res.json(found);
  });

  r.delete("/:id", async (req, res) => {
    const cid = conversationId(req);
    const deleted = await withUser(userId(res), (tx) =>
      tx.delete(conversations).where(eq(conversations.id, cid)).returning({ id: conversations.id }),
    );
    if (deleted.length === 0) throw new HttpError(404, "Conversation not found");
    res.status(204).end();
  });

  r.post("/:id/messages", async (req, res) => {
    const cid = conversationId(req);
    const body = askBody.safeParse(req.body ?? {});
    if (!body.success) throw new HttpError(400, "Type a question of up to 2,000 characters");
    const uid = userId(res);
    const turns = await withUser(uid, async (tx) => {
      const [conversation] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, cid));
      if (!conversation) return null;
      const recent = await tx
        .select({ role: messages.role, content: messages.content })
        .from(messages)
        .where(eq(messages.conversationId, cid))
        .orderBy(desc(messages.createdAt))
        .limit(6);
      return recent.reverse();
    });
    if (!turns) throw new HttpError(404, "Conversation not found");

    await streamAnswer(res, ai, uid, cid, body.data.question, turns);
  });

  return r;
}

type Cited = {
  chunkId: string;
  documentId: string;
  versionId: string;
  title: string;
  versionNo: number;
  page: number;
  quote: string;
};

// Server-sent events: status, sentence, conflict, not_found, done, or error. Only sentences that
// passed the quote check are ever written, so nothing unverified reaches the browser.
async function streamAnswer(res: Response, ai: Ai, uid: string, cid: string, question: string, history: Turn[]) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let gone = false;
  res.on("close", () => (gone = !res.writableFinished));

  try {
    send("status", { step: "searching" });
    const query = await ai.rewrite(question, history);
    const vector = await ai.embedQuery(query);
    const found = await withUser(uid, (tx) => search(tx, { text: query, vector }));
    const ranked = found.length ? await ai.rerank(query, found.map((c) => c.content), KEEP) : [];
    const top = ranked.flatMap((r) => found[r.index] ?? []);

    const parts: { type: "sentence" | "conflict"; text: string }[] = [];
    const cited: (Cited & { sentence: number })[] = [];
    let dropped = 0;
    if (top.length && ranked[0]!.score >= ABSTAIN_BELOW) {
      send("status", { step: "answering" });
      const bySource = new Map(top.map((c, i) => [`S${i + 1}`, c]));
      const sources = top.map((c, i) => ({ id: `S${i + 1}`, title: c.title, page: c.page, content: c.content }));
      for await (const e of ai.answer(query, sources)) {
        if (gone) break;
        if (e.type === "dropped") {
          dropped++;
          continue;
        }
        const cs = e.citations.flatMap((c) => {
          const chunk = bySource.get(c.sourceId);
          return chunk ? [toCited(chunk, c.quote)] : [];
        });
        send(e.type, { text: e.text, citations: cs });
        parts.push({ type: e.type, text: e.text });
        cited.push(...cs.map((c) => ({ ...c, sentence: parts.length - 1 })));
      }
    }
    if (parts.length === 0) {
      send("not_found", {
        passages: top.slice(0, 3).map((c) => ({ title: c.title, versionNo: c.versionNo, page: c.page, text: c.content })),
      });
    }

    // clock_timestamp, not now(): now() is fixed for the transaction, which would give the question
    // and its answer the same time and no reliable order.
    const messageId = await withUser(uid, async (tx) => {
      await tx.insert(messages).values({ conversationId: cid, userId: uid, role: "user", content: question, createdAt: sql`clock_timestamp()` });
      const [m] = await tx
        .insert(messages)
        .values({
          conversationId: cid,
          userId: uid,
          role: "assistant",
          content: parts.length ? parts.map((p) => p.text).join(" ") : NOT_FOUND,
          status: parts.length ? "answered" : "not_found",
          parts,
          dropped,
          createdAt: sql`clock_timestamp()`,
        })
        .returning({ id: messages.id });
      if (cited.length) {
        await tx.insert(citations).values(
          cited.map((c) => ({ messageId: m!.id, userId: uid, chunkId: c.chunkId, versionId: c.versionId, page: c.page, quote: c.quote, sentence: c.sentence })),
        );
      }
      await tx
        .update(conversations)
        .set({ title: question.slice(0, 80) })
        .where(and(eq(conversations.id, cid), isNull(conversations.title)));
      return m!.id;
    });
    send("done", { messageId, dropped });
  } catch (err) {
    res.err = err as Error; // logged by type, code and status only
    // Anthropic's errors carry status, Voyage's statusCode.
    const { status, statusCode } = err as { status?: number; statusCode?: number };
    const busy = status === 429 || statusCode === 429;
    send("error", { message: busy ? "Too many questions right now. Wait a minute and ask again." : "Something went wrong. Please try again." });
  }
  res.end();
}

const toCited = (c: Candidate, quote: string): Cited => ({
  chunkId: c.id,
  documentId: c.documentId,
  versionId: c.versionId,
  title: c.title,
  versionNo: c.versionNo,
  page: c.page,
  quote,
});
