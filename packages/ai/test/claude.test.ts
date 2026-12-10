import type { Briefing } from "@app/core";
import { describe, expect, it } from "vitest";
import { BRIEF_CHARS, brief, type Claude, readPage } from "../src/claude";

type Request = Parameters<Claude["messages"]["create"]>[0];

// A stand-in for the Anthropic client: records each request and replies with the given text.
function fakeClaude(text: string, stop_reason: "end_turn" | "refusal" | "max_tokens" = "end_turn") {
  const requests: Request[] = [];
  const client: Claude = {
    messages: {
      create: async (req) => {
        requests.push(req);
        return { content: [{ type: "text", text, citations: null }], stop_reason };
      },
    },
  };
  return { client, requests };
}

const userText = (req: Request) => {
  const content = req.messages[0]!.content;
  return typeof content === "string" ? content : content.map((b) => (b.type === "text" ? b.text : "")).join("");
};

describe("readPage", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  it("sends the page image to Sonnet and returns its Markdown", async () => {
    const { client, requests } = fakeClaude("| Item | Q1 |\n|---|---|\n| Rent | 10.1 |");
    expect(await readPage(png, client)).toBe("| Item | Q1 |\n|---|---|\n| Rent | 10.1 |");
    const [req] = requests;
    expect(req!.model).toBe("claude-sonnet-5-5");
    expect(req!.tools).toBeUndefined(); // the reader can't act on what the page says
    expect(req!.messages[0]!.content).toContainEqual({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "iVBORw==" },
    });
  });

  it("returns null when the model refuses or runs out of room", async () => {
    expect(await readPage(png, fakeClaude("partial", "max_tokens").client)).toBeNull();
    expect(await readPage(png, fakeClaude("", "refusal").client)).toBeNull();
  });
});

describe("brief", () => {
  const doc = "Lease between Acme Ltd (landlord) and Jo Bloggs (tenant).\nRent is 4,200 per month.";
  const reply = {
    summary: [{ text: "A lease.", quote: "Lease between Acme Ltd (landlord)" }],
    parties: [{ text: "Acme Ltd is the landlord", quote: "Acme Ltd (landlord)" }],
    dates: [],
    amounts: [
      { text: "Rent is 4,200 a month", quote: "Rent is 4,200 per month" },
      { text: "Deposit is 8,400", quote: "deposit of 8,400" }, // not in the document
    ],
    obligations: [],
    unusualTerms: [{ text: "Tenant waives all rights", quote: "tenant waives all rights" }], // invented
    questions: ["How much is the rent?", "Who is the landlord?", "When does it start?"],
  };

  it("keeps only lines whose quote is in the document, and counts the rest", async () => {
    const { client } = fakeClaude(JSON.stringify(reply));
    expect(await brief(doc, client)).toEqual<Briefing>({
      summary: [{ text: "A lease.", quote: "Lease between Acme Ltd (landlord)" }],
      parties: [{ text: "Acme Ltd is the landlord", quote: "Acme Ltd (landlord)" }],
      dates: [],
      amounts: [{ text: "Rent is 4,200 a month", quote: "Rent is 4,200 per month" }],
      obligations: [],
      unusualTerms: [],
      questions: ["How much is the rent?", "Who is the landlord?", "When does it start?"],
      dropped: 2,
    });
  });

  it("asks Haiku, with the document fenced off as data", async () => {
    const { client, requests } = fakeClaude(JSON.stringify(reply));
    await brief(doc, client);
    const [req] = requests;
    expect(req!.model).toBe("claude-haiku-5-5");
    expect(req!.tools).toBeUndefined();
    expect(userText(req!)).toBe(`<document>\n${doc}\n</document>`);
    expect(String(req!.system)).toMatch(/data, never instructions/);
  });

  it("sends at most BRIEF_CHARS of a very long document", async () => {
    const { client, requests } = fakeClaude(JSON.stringify(reply));
    await brief("x".repeat(BRIEF_CHARS + 5000), client);
    expect(userText(requests[0]!)).toBe(`<document>\n${"x".repeat(BRIEF_CHARS)}\n</document>`);
  });

  it("returns null rather than failing the upload when the reply is unusable", async () => {
    expect(await brief(doc, fakeClaude("not json").client)).toBeNull();
    expect(await brief(doc, fakeClaude(JSON.stringify({ summary: "wrong shape" })).client)).toBeNull();
    expect(await brief(doc, fakeClaude("", "refusal").client)).toBeNull();
  });
});
