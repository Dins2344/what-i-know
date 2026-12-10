import { describe, expect, it } from "vitest";
import type { Claude } from "../src/claude";
import { type Embedder, embedQuery, type Reranker, rerank } from "../src/embed";
import { rewrite } from "../src/claude";

describe("embedQuery", () => {
  it("embeds the question as a query, not a document", async () => {
    const requests: Parameters<Embedder["contextualizedEmbed"]>[0][] = [];
    const client: Embedder = {
      contextualizedEmbed: async (req) => (requests.push(req), { results: [{ index: 0, embeddings: [[0.1, 0.2]] }] }),
    };
    expect(await embedQuery("notice period?", client)).toEqual([0.1, 0.2]);
    expect(requests).toEqual([{ inputs: [["notice period?"]], model: "voyage-context-4", inputType: "query" }]);
  });
});

describe("rerank", () => {
  it("returns the top results with their scores, best first", async () => {
    const requests: Parameters<Reranker["rerank"]>[0][] = [];
    const client: Reranker = {
      rerank: async (req) => (
        requests.push(req),
        { data: [{ index: 2, relevanceScore: 0.9 }, { index: 0, relevanceScore: 0.4 }] }
      ),
    };
    expect(await rerank("q", ["a", "b", "c"], 2, client)).toEqual([
      { index: 2, score: 0.9 },
      { index: 0, score: 0.4 },
    ]);
    expect(requests).toEqual([{ query: "q", documents: ["a", "b", "c"], model: "rerank-3", topK: 2 }]);
  });
});

describe("rewrite", () => {
  function fake(text: string, stop_reason: "end_turn" | "refusal" = "end_turn") {
    const requests: Parameters<Claude["messages"]["create"]>[0][] = [];
    const client: Claude = {
      messages: { create: async (req) => (requests.push(req), { content: [{ type: "text", text, citations: null }], stop_reason }) },
    };
    return { client, requests };
  }
  const history = [
    { role: "user" as const, content: "What is the rent in the Acme lease?" },
    { role: "assistant" as const, content: "Rent is 4,200 per month." },
  ];

  it("leaves a first question alone, without a model call", async () => {
    const { client, requests } = fake("unused");
    expect(await rewrite("What is the rent?", [], client)).toBe("What is the rent?");
    expect(requests).toEqual([]);
  });

  it("turns a follow-up into a standalone question with Haiku, from the last three turns", async () => {
    const { client, requests } = fake("  When is rent due under the Acme lease?\n");
    expect(await rewrite("When is it due?", history, client)).toBe("When is rent due under the Acme lease?");
    expect(requests[0]!.model).toBe("claude-haiku-5-5");
    const long = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: `turn ${i}` }));
    await rewrite("And then?", long, client);
    const sent = JSON.stringify(requests[1]!.messages);
    expect(sent).toContain("turn 4");
    expect(sent).not.toContain("turn 3");
  });

  it("falls back to the question as asked if the rewrite fails", async () => {
    expect(await rewrite("When is it due?", history, fake("", "refusal").client)).toBe("When is it due?");
  });
});
