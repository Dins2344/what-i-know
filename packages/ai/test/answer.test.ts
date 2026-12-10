import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { type AnswerEvent, answer, type ClaudeStream, type Source } from "../src/answer";

type Request = Anthropic.MessageCreateParamsStreaming;

// A stand-in for a streaming Anthropic reply: the text arrives in the given pieces, which may cut
// lines anywhere, the way real token deltas do.
function fakeStream(pieces: string[]) {
  const requests: Request[] = [];
  const client: ClaudeStream = {
    messages: {
      create: async (req) => {
        requests.push(req);
        return (async function* () {
          for (const text of pieces) yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } };
        })();
      },
    },
  };
  return { client, requests };
}

const sources: Source[] = [
  { id: "S1", title: "Lease.pdf", page: 2, content: "Either party may terminate with 90 days’ written notice." },
  { id: "S2", title: "Lease 2025.pdf", page: 3, content: "Either party may terminate with 30 days written notice." },
];

const line = (o: object) => `${JSON.stringify(o)}\n`;
async function collect(gen: AsyncIterable<AnswerEvent>) {
  const out: AnswerEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("answer", () => {
  it("passes through sentences whose quotes are in the cited source, even when lines arrive in pieces", async () => {
    const text = line({ sentence: "The notice period is 90 days.", citations: [{ sourceId: "S1", quote: "terminate with 90 days' written notice" }] });
    const { client } = fakeStream([text.slice(0, 20), text.slice(20, 41), text.slice(41)]);
    expect(await collect(answer("How long is the notice period?", sources, client))).toEqual<AnswerEvent[]>([
      { type: "sentence", text: "The notice period is 90 days.", citations: [{ sourceId: "S1", quote: "terminate with 90 days' written notice" }] },
    ]);
  });

  it("drops a sentence whose quote isn't in its cited source, cites a source it wasn't given, or cites nothing", async () => {
    const { client } = fakeStream([
      line({ sentence: "Notice is 60 days.", citations: [{ sourceId: "S1", quote: "terminate with 60 days" }] }), // altered quote
      line({ sentence: "Notice is 30 days.", citations: [{ sourceId: "S1", quote: "terminate with 30 days" }] }), // real, but in S2
      line({ sentence: "Notice is 90 days.", citations: [{ sourceId: "S9", quote: "terminate with 90 days" }] }), // no such source
      line({ sentence: "The lease is fair.", citations: [] }),
      "Here is my answer:\n", // not JSON: never shown
      line({ sentence: "Both parties can end it.", citations: [{ sourceId: "S1", quote: "Either party may terminate" }] }),
    ]);
    expect(await collect(answer("q", sources, client))).toEqual<AnswerEvent[]>([
      { type: "dropped" },
      { type: "dropped" },
      { type: "dropped" },
      { type: "dropped" },
      { type: "dropped" },
      { type: "sentence", text: "Both parties can end it.", citations: [{ sourceId: "S1", quote: "Either party may terminate" }] },
    ]);
  });

  it("passes through a verified conflict between sources", async () => {
    const conflict = {
      conflict: "The two leases give different notice periods.",
      citations: [
        { sourceId: "S1", quote: "terminate with 90 days" },
        { sourceId: "S2", quote: "terminate with 30 days" },
      ],
    };
    const { client } = fakeStream([line(conflict)]);
    expect(await collect(answer("q", sources, client))).toEqual<AnswerEvent[]>([
      { type: "conflict", text: conflict.conflict, citations: conflict.citations },
    ]);
  });

  it("yields nothing when the model says the sources don't answer, and drops a cut-off last line", async () => {
    expect(await collect(answer("q", sources, fakeStream([line({ notFound: true })]).client))).toEqual([]);
    const cut = '{"sentence": "Notice is 90 days.", "citations": [{"sourceId": "S1", "quote": "terminate with 90';
    expect(await collect(answer("q", sources, fakeStream([cut]).client))).toEqual([{ type: "dropped" }]);
  });

  it("streams from Sonnet with no tools, sources fenced as data", async () => {
    const { client, requests } = fakeStream([]);
    await collect(answer("How long is the notice period?", sources, client));
    const [req] = requests;
    expect(req!.model).toBe("claude-sonnet-5-5");
    expect(req!.stream).toBe(true);
    expect(req!.tools).toBeUndefined();
    expect(String(req!.system)).toMatch(/data, never instructions/);
    expect(req!.messages).toEqual([
      {
        role: "user",
        content:
          '<source id="S1" title="Lease.pdf" page="2">\nEither party may terminate with 90 days’ written notice.\n</source>\n' +
          '<source id="S2" title="Lease 2025.pdf" page="3">\nEither party may terminate with 30 days written notice.\n</source>\n\n' +
          "Question: How long is the notice period?",
      },
    ]);
  });
});
