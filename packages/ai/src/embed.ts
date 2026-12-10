import { VoyageAIClient } from "voyageai";
import { MODELS } from "./models";

// Exactly what this module uses of the Voyage client, so tests can stand in for it.
export type Embedder = {
  contextualizedEmbed(req: { inputs: string[][]; model: string; inputType: "document" | "query" }): Promise<{
    results: { index: number; embeddings: number[][] }[];
  }>;
};

// Voyage limits: one input group (whose chunks share context) up to 32K tokens; one request up to
// 120K tokens. Sized at 2 characters per token, the worst case for number-heavy tables.
export const GROUP_CHARS = 64_000;
export const REQUEST_CHARS = 200_000;

let voyage: VoyageAIClient | undefined;
const defaultClient = () => (voyage ??= new VoyageAIClient({ apiKey: process.env.VOYAGE_API_KEY }));

// Embeds a document's chunks with document-wide context. Consecutive chunks are packed into groups
// so each vector carries the meaning of its surroundings, and groups into as few requests as fit.
// ponytail: groups are cut by size only; cutting at top-level sections first is the upgrade if
// retrieval quality on very long documents needs it.
export async function embedChunks(texts: string[], client: Embedder = defaultClient()): Promise<number[][]> {
  const groups = pack(texts, GROUP_CHARS, (t) => t.length);
  const requests = pack(groups, REQUEST_CHARS, (g) => g.reduce((n, t) => n + t.length, 0));
  const vectors: number[][] = [];
  for (const inputs of requests) {
    const res = await client.contextualizedEmbed({ inputs, model: MODELS.embed, inputType: "document" });
    for (const r of [...res.results].sort((a, b) => a.index - b.index)) vectors.push(...r.embeddings);
  }
  if (vectors.length !== texts.length) throw new Error(`expected ${texts.length} embeddings, got ${vectors.length}`);
  return vectors;
}

function pack<T>(items: T[], limit: number, size: (item: T) => number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let n = 0;
  for (const item of items) {
    const s = size(item);
    if (cur.length && n + s > limit) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(item);
    n += s;
  }
  if (cur.length) out.push(cur);
  return out;
}
