import { describe, expect, it } from "vitest";
import { type Block, chunk, MAX_CHARS } from "../src/chunk";

const part = (text: string, page = 1) => ({ text, page });
const heading = (level: number, text: string, page = 1): Block => ({ type: "heading", level, parts: [part(text, page)] });
const textBlock = (...lines: string[]): Block => ({ type: "text", parts: lines.map((l) => part(l)) });
const table = (rows: string[], headerRows = 1): Block => ({ type: "table", headerRows, parts: rows.map((r) => part(r)) });
const lines = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix} line ${String(i).padStart(3, "0")} ${"x".repeat(30)}`);

describe("chunk", () => {
  it("starts a new chunk at each heading and records the heading path", () => {
    const chunks = chunk([
      heading(1, "Lease"),
      textBlock("Rent is 1,200 per month."),
      heading(2, "Termination"),
      textBlock("Either party may end the lease with 60 days notice."),
      heading(1, "Schedule"),
      textBlock("Keys are returned on the last day."),
    ]);
    expect(chunks.map((c) => [c.headingPath, c.content])).toEqual([
      [["Lease"], "Lease\nRent is 1,200 per month."],
      [["Lease", "Termination"], "Termination\nEither party may end the lease with 60 days notice."],
      [["Schedule"], "Schedule\nKeys are returned on the last day."],
    ]);
    expect(chunks.map((c) => c.ordinal)).toEqual([0, 1, 2]);
  });

  it("splits a long section at line boundaries, keeping every line once and in order", () => {
    const all = lines(300, "Clause");
    const chunks = chunk([heading(1, "Terms"), textBlock(...all)]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(MAX_CHARS);
      expect(c.headingPath).toEqual(["Terms"]);
    }
    const out = chunks.flatMap((c) => c.content.split("\n"));
    expect(out).toEqual(["Terms", ...all]);
  });

  it("never leaves a tiny tail when it splits a section", () => {
    const all = lines(Math.ceil((MAX_CHARS * 1.25) / 45), "Clause"); // ~1.25 chunks of text
    const chunks = chunk([textBlock(...all)]);
    expect(chunks).toHaveLength(2);
    for (const c of chunks) expect(c.content.length).toBeGreaterThan(MAX_CHARS / 2.5);
  });

  it("splits one oversized line at sentence ends", () => {
    const sentence = (i: number) => `Sentence ${i} says the tenant pays for water and electricity.`;
    const huge = Array.from({ length: 150 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunk([textBlock(huge)]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(MAX_CHARS);
      expect(c.content).toMatch(/\.$/);
    }
    expect(chunks.map((c) => c.content).join(" ")).toBe(huge);
  });

  it("gives a table its own chunk, even mid-section", () => {
    const chunks = chunk([
      heading(1, "Fees"),
      textBlock("The fees are listed below."),
      table(["Item | Fee", "Late payment | 50", "Lost key | 25"]),
      textBlock("Fees are due with rent."),
    ]);
    expect(chunks.map((c) => [c.kind, c.content])).toEqual([
      ["text", "Fees\nThe fees are listed below."],
      ["table", "Item | Fee\nLate payment | 50\nLost key | 25"],
      ["text", "Fees are due with rent."],
    ]);
    expect(chunks.every((c) => c.headingPath[0] === "Fees")).toBe(true);
  });

  it("puts a heading that directly precedes a table into the table's first chunk", () => {
    const chunks = chunk([
      heading(1, "Intro"),
      textBlock("Some text."),
      heading(1, "Fees"),
      table(["Item | Fee", "Lost key | 25"]),
    ]);
    expect(chunks.map((c) => [c.kind, c.headingPath, c.content])).toEqual([
      ["text", ["Intro"], "Intro\nSome text."],
      ["table", ["Fees"], "Fees\nItem | Fee\nLost key | 25"],
    ]);
  });

  it("splits a long table by rows and repeats the header rows in every piece", () => {
    const rows = Array.from({ length: 300 }, (_, i) => `Item ${i} | ${i * 10}`);
    const chunks = chunk([table(["| Item | Fee |", "|---|---|", ...rows], 2)]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.kind).toBe("table");
      expect(c.content.startsWith("| Item | Fee |\n|---|---|\n")).toBe(true);
      expect(c.content.length).toBeLessThanOrEqual(MAX_CHARS);
    }
    const body = chunks.flatMap((c) => c.content.split("\n").slice(2));
    expect(body).toEqual(rows);
  });

  it("records the page range and spans that map content back to each source part", () => {
    const chunks = chunk([
      {
        type: "text",
        parts: [
          { text: "Payment is due on the first.", page: 3, bbox: [72, 100, 300, 114] },
          { text: "Late fees apply after five days.", page: 4, bbox: [72, 80, 320, 94] },
        ],
      },
    ]);
    const [c] = chunks;
    expect(c).toMatchObject({ pageStart: 3, pageEnd: 4 });
    expect(c!.spans.map((s) => [c!.content.slice(s.start, s.end), s.page, s.bbox])).toEqual([
      ["Payment is due on the first.", 3, [72, 100, 300, 114]],
      ["Late fees apply after five days.", 4, [72, 80, 320, 94]],
    ]);
  });

  it("drops empty parts and returns nothing for an empty document", () => {
    expect(chunk([textBlock("", "   ")])).toEqual([]);
    expect(chunk([])).toEqual([]);
  });
});
