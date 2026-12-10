import { describe, expect, it } from "vitest";
import { type Embedder, embedChunks, GROUP_CHARS, REQUEST_CHARS } from "../src/embed";

// A stand-in for Voyage that records each request and returns, for every chunk, a vector whose
// first number is the chunk's position in the whole call: so order can be checked end to end.
function fakeVoyage() {
  const requests: { inputs: string[][]; inputType?: string; model: string }[] = [];
  let seen = 0;
  const client: Embedder = {
    contextualizedEmbed: async (req) => {
      const inputs = req.inputs as string[][];
      requests.push({ inputs, inputType: req.inputType, model: req.model });
      return {
        results: inputs.map((group, index) => ({ index, embeddings: group.map(() => [seen++, 0]) })),
        totalTokens: 0,
      };
    },
  };
  return { client, requests };
}

describe("embedChunks", () => {
  it("returns one vector per chunk, in order, as document inputs to voyage-context-4", async () => {
    const { client, requests } = fakeVoyage();
    const vectors = await embedChunks(["a", "b", "c"], client);
    expect(vectors.map((v) => v[0])).toEqual([0, 1, 2]);
    expect(requests).toEqual([{ inputs: [["a", "b", "c"]], inputType: "document", model: "voyage-context-4" }]);
  });

  it("keeps each group within the model's context and each request within the request limit", async () => {
    const { client, requests } = fakeVoyage();
    const chunk = "x".repeat(3000);
    const texts = Array.from({ length: 200 }, () => chunk); // ~600K chars: several groups, several requests
    const vectors = await embedChunks(texts, client);

    expect(vectors.map((v) => v[0])).toEqual(texts.map((_, i) => i));
    expect(requests.length).toBeGreaterThan(1);
    for (const r of requests) {
      const groupSizes = r.inputs.map((g) => g.join("").length);
      for (const s of groupSizes) expect(s).toBeLessThanOrEqual(GROUP_CHARS);
      expect(groupSizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(REQUEST_CHARS);
    }
    expect(requests.flatMap((r) => r.inputs.flat())).toHaveLength(200);
  });

  it("returns nothing and calls nothing for no chunks", async () => {
    const { client, requests } = fakeVoyage();
    expect(await embedChunks([], client)).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("fails loudly if Voyage returns the wrong number of vectors", async () => {
    const client: Embedder = { contextualizedEmbed: async () => ({ results: [{ index: 0, embeddings: [[1]] }], totalTokens: 0 }) };
    await expect(embedChunks(["a", "b"], client)).rejects.toThrow(/expected 2 embeddings, got 1/);
  });
});
