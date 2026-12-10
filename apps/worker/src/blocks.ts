import mammoth from "mammoth";
import type { Block, Part } from "./chunk";
import type { Line, ParsedPdf } from "./pdf";

// Starting values, to be tuned against the eval set.
const HEADING_SCALE = 1.15; // a line this much larger than body text is a heading
const MAX_BOLD_HEADING = 100; // a bold body-size line shorter than this, not ending in punctuation, is a heading

// vision: blocks Claude read from table and scanned page images, by page number. A table page
// without them keeps its text-layer rows; a scanned page without them is skipped.
export function pdfBlocks(pdf: ParsedPdf, vision = new Map<number, Block[]>()): Block[] {
  const textLines = pdf.pages.filter((p) => p.kind === "text").flatMap((p) => p.lines);
  const body = bodySize(textLines);
  const isHeading = (l: Line) =>
    l.size >= body * HEADING_SCALE || (l.bold && l.text.length < MAX_BOLD_HEADING && !/[.,;:]$/.test(l.text));
  // Larger type ranks higher: the biggest heading size is level 1.
  const sizes = [...new Set(textLines.filter(isHeading).map((l) => l.size))].sort((a, b) => b - a);

  const blocks: Block[] = [];
  for (const page of pdf.pages) {
    const read = vision.get(page.page);
    if (read) {
      blocks.push(...read);
      continue;
    }
    if (page.kind === "table") {
      blocks.push({ type: "table", headerRows: 1, parts: tableRows(page.lines, page.page) });
      continue;
    }
    if (page.kind === "scanned") continue;
    for (const line of page.lines) {
      const part = toPart(line, page.page);
      const last = blocks.at(-1);
      if (isHeading(line)) {
        const level = sizes.indexOf(line.size) + 1;
        // A heading that wraps: same level, straight after the previous heading line.
        if (last?.type === "heading" && last.level === level) last.parts.push(part);
        else blocks.push({ type: "heading", level, parts: [part] });
      } else if (last?.type === "text") last.parts.push(part);
      else blocks.push({ type: "text", parts: [part] });
    }
  }
  return blocks;
}

// The most common size, weighted by how much text is set in it.
function bodySize(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const l of lines) weight.set(l.size, (weight.get(l.size) ?? 0) + l.text.length);
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

// Cells placed separately come out as separate lines: a row is the lines sharing a baseline.
function tableRows(lines: Line[], page: number): Part[] {
  const rows: Line[][] = [];
  for (const l of [...lines].sort((a, b) => a.bbox[3] - b.bbox[3] || a.bbox[0] - b.bbox[0])) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.bbox[3] - l.bbox[3]) < 2) row.push(l);
    else rows.push([l]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.bbox[0] - b.bbox[0]);
    const [x0, y0, x1, y1] = row.map((l) => l.bbox).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    return { text: row.map((l) => l.text).join(" | "), page, bbox: [x0, y0, x1, y1] };
  });
}

const toPart = (l: Line, page: number): Part => ({ text: l.text, page, bbox: l.bbox });

// TXT and Markdown, which have no pages (page 1), or Markdown Claude read from one PDF page.
// Plain text gets no heading guesses.
export function textBlocks(source: string, kind: "txt" | "md", page = 1): Block[] {
  const blocks: Block[] = [];
  let open = false; // whether the last text block can take more lines
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const last = blocks.at(-1);
    const heading = kind === "md" ? /^(#{1,6})\s+(.+?)\s*#*$/.exec(line) : null;
    if (!line.trim()) {
      open = false;
    } else if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length, parts: [{ text: heading[2]!, page }] });
      open = false;
    } else if (kind === "md" && line.trimStart().startsWith("|")) {
      if (last?.type === "table" && open) last.parts.push({ text: line, page });
      else blocks.push({ type: "table", headerRows: 1, parts: [{ text: line, page }] });
      const table = blocks.at(-1)!;
      if (table.type === "table" && table.parts.length === 2 && /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?\s*$/.test(line)) {
        table.headerRows = 2; // header row plus the |---| separator
      }
      open = true;
    } else {
      if (last?.type === "text" && open) last.parts.push({ text: line, page });
      else blocks.push({ type: "text", parts: [{ text: line, page }] });
      open = true;
    }
  }
  return blocks;
}

// DOCX via mammoth's HTML, which has a small, predictable shape: h1-h6, p, ul/ol, table.
// ponytail: nested lists and tables inside tables are flattened by the non-greedy match; a real
// HTML parser is the upgrade if documents need them.
export async function docxBlocks(bytes: Buffer): Promise<Block[]> {
  const { value: html } = await mammoth.convertToHtml({ buffer: bytes });
  const blocks: Block[] = [];
  for (const [, tag, inner] of html.matchAll(/<(h[1-6]|p|ul|ol|table)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const last = blocks.at(-1);
    if (tag!.startsWith("h")) {
      blocks.push({ type: "heading", level: Number(tag![1]), parts: [{ text: plain(inner!), page: 1 }] });
    } else if (tag === "table") {
      const rows = [...inner!.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(([, tr]) =>
        [...tr!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map(([, td]) => plain(td!)).join(" | "),
      );
      blocks.push({ type: "table", headerRows: 1, parts: rows.map((text) => ({ text, page: 1 })) });
    } else {
      const items = tag === "p" ? [inner!] : [...inner!.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, li]) => li!);
      const parts = items.map((i) => ({ text: plain(i), page: 1 }));
      if (last?.type === "text") last.parts.push(...parts);
      else blocks.push({ type: "text", parts });
    }
  }
  return blocks;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (html: string) =>
  html
    .replace(/<br\s*\/?>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(parseInt(e.slice(e[1] === "x" ? 2 : 1), e[1] === "x" ? 16 : 10)) : (ENTITIES[e] ?? m),
    )
    .replace(/\s+/g, " ")
    .trim();
