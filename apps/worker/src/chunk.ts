import type { Rect } from "./pdf";

// What every reader (PDF, DOCX, TXT, MD) produces. A part is one source line or paragraph,
// with where it sits, so a cited quote can be highlighted on its page.
export type Part = { text: string; page: number; bbox?: Rect };
export type Block =
  | { type: "heading"; level: number; parts: Part[] }
  | { type: "text"; parts: Part[] }
  | { type: "table"; headerRows: number; parts: Part[] };

export type Span = { start: number; end: number; page: number; bbox?: Rect };
export type Chunk = {
  ordinal: number;
  kind: "text" | "table";
  headingPath: string[];
  pageStart: number;
  pageEnd: number;
  content: string;
  spans: Span[];
};

// ponytail: ~4 characters per English token, so 800 tokens. A real tokenizer only matters if
// chunks start hitting the embedding model's input limit, which is far above this.
export const MAX_CHARS = 3200;

// Chunks never cross a heading. Long sections split at part boundaries into roughly equal pieces;
// a table is always its own chunk and a long one splits by rows with its header repeated.
export function chunk(blocks: Block[]): Chunk[] {
  const out: Omit<Chunk, "ordinal">[] = [];
  const path: { level: number; text: string }[] = [];
  let pending: Part[] = [];
  let pendingHasBody = false;

  const flush = () => {
    for (const group of balance(pending)) out.push(make("text", path, group));
    pending = [];
    pendingHasBody = false;
  };

  for (const block of blocks) {
    const parts = block.parts
      .map((p) => ({ ...p, text: p.text.trim() }))
      .filter((p) => p.text)
      .flatMap((p) => (p.text.length > MAX_CHARS ? splitLong(p) : [p]));
    if (parts.length === 0) continue;

    if (block.type === "heading") {
      if (pendingHasBody) flush(); // consecutive headings stay together with the body that follows
      while (path.length && path.at(-1)!.level >= block.level) path.pop();
      path.push({ level: block.level, text: parts.map((p) => p.text).join(" ") });
      pending.push(...parts);
    } else if (block.type === "text") {
      pending.push(...parts);
      pendingHasBody = true;
    } else {
      if (pendingHasBody) flush();
      const header = parts.slice(0, block.headerRows);
      const lead = pending; // headings right before a table become its first lines
      pending = [];
      pendingHasBody = false;
      byRows(parts.slice(block.headerRows), size(header) + size(lead)).forEach((rows, i) =>
        out.push(make("table", path, [...(i === 0 ? lead : []), ...header, ...rows])),
      );
    }
  }
  if (pending.length) flush();
  return out.map((c, ordinal) => ({ ordinal, ...c }));
}

const size = (parts: Part[]) => parts.reduce((n, p) => n + p.text.length + 1, 0);

// Splits parts into the fewest groups under MAX_CHARS, cutting near equal sizes so no tail is tiny.
function balance(parts: Part[]): Part[][] {
  const total = size(parts);
  if (total <= MAX_CHARS) return [parts];
  const target = total / Math.ceil(total / MAX_CHARS);
  const groups: Part[][] = [];
  let cur: Part[] = [];
  let n = 0;
  for (const p of parts) {
    if (cur.length && (n >= target || n + p.text.length + 1 > MAX_CHARS)) {
      groups.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(p);
    n += p.text.length + 1;
  }
  if (cur.length) groups.push(cur);
  return groups;
}

function byRows(rows: Part[], reserved: number): Part[][] {
  const groups: Part[][] = [];
  let cur: Part[] = [];
  let n = reserved;
  for (const row of rows) {
    if (cur.length && n + row.text.length + 1 > MAX_CHARS) {
      groups.push(cur);
      cur = [];
      n = reserved;
    }
    cur.push(row);
    n += row.text.length + 1;
  }
  groups.push(cur);
  return groups;
}

// One part too long for a chunk (a paragraph-sized line in a TXT file): cut at sentence ends,
// then at spaces, then anywhere. Every piece keeps the part's page and box.
function splitLong(p: Part): Part[] {
  const units = (p.text.match(/[^.!?]+(?:[.!?]+|$)\s*/g) ?? [p.text]).flatMap((s) =>
    s.length <= MAX_CHARS ? [s] : (s.match(/\S+\s*/g) ?? []).flatMap((w) => w.match(new RegExp(`.{1,${MAX_CHARS}}`, "gs")) ?? []),
  );
  const pieces: Part[] = [];
  let cur = "";
  for (const u of units) {
    if (cur && (cur + u).trimEnd().length > MAX_CHARS) {
      pieces.push({ ...p, text: cur.trim() });
      cur = "";
    }
    cur += u;
  }
  if (cur.trim()) pieces.push({ ...p, text: cur.trim() });
  return pieces;
}

function make(kind: Chunk["kind"], path: { text: string }[], parts: Part[]): Omit<Chunk, "ordinal"> {
  const spans: Span[] = [];
  let content = "";
  for (const p of parts) {
    if (content) content += "\n";
    spans.push({ start: content.length, end: content.length + p.text.length, page: p.page, ...(p.bbox ? { bbox: p.bbox } : {}) });
    content += p.text;
  }
  const pages = parts.map((p) => p.page);
  return {
    kind,
    headingPath: path.map((h) => h.text),
    pageStart: Math.min(...pages),
    pageEnd: Math.max(...pages),
    content,
    spans,
  };
}
