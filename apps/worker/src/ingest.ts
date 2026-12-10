import { brief, embedChunks, readPage } from "@app/ai";
import type { Briefing, PageFlag } from "@app/core";
import { chunks, documentFiles, documents, documentVersions, type IngestJob, type Tx, withUser } from "@app/db";
import { and, eq } from "drizzle-orm";
import { docxBlocks, pdfBlocks, textBlocks } from "./blocks";
import { type Block, type Chunk, chunk } from "./chunk";
import { IngestError } from "./ingest-error";
import { type HiddenSpan, type PdfPage, parsePdf, renderPages } from "./pdf";

// The paid calls, passed in so tests can replace them.
export type Deps = {
  embed: (texts: string[]) => Promise<number[][]>;
  readPage: (png: Uint8Array) => Promise<string | null>;
  brief: (document: string) => Promise<Briefing | null>;
};
const live: Deps = { embed: (texts) => embedChunks(texts), readPage: (png) => readPage(png), brief: (doc) => brief(doc) };

type Read = { blocks: Block[]; pageCount: number | null; hidden: HiddenSpan[]; flags: PageFlag[] };
type Progress = (done: number, total: number) => Promise<unknown>;

// Pages sent to Claude at once. ponytail: fixed; raise it if rate limits allow and big table-heavy
// reports are too slow.
const VISION_BATCH = 4;

// One upload becomes searchable. Everything runs as the job's owner, under RLS, so a job can only
// ever read and write that user's rows. A version goes live only after all its chunks are written.
// IngestErrors end the job with a plain reason; anything else is rethrown so pg-boss retries it.
export async function ingest({ versionId, userId }: IngestJob, deps: Deps = live): Promise<void> {
  const file = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ documentId: documentVersions.documentId, mimeType: documentVersions.mimeType, bytes: documentFiles.bytes })
      .from(documentVersions)
      .innerJoin(documentFiles, eq(documentFiles.versionId, documentVersions.id))
      .where(eq(documentVersions.id, versionId));
    if (row) await setStatus(tx, versionId, "parsing");
    return row;
  });
  if (!file) return; // deleted before the job ran (or not this user's): nothing to do

  let read: Read;
  try {
    const progress: Progress = (done, total) =>
      withUser(userId, (tx) =>
        tx.update(documentVersions).set({ progress: { step: "reading pages", pagesDone: done, pagesTotal: total } }).where(eq(documentVersions.id, versionId)),
      );
    read = await readFile(file.mimeType, file.bytes, deps, progress);
  } catch (err) {
    if (err instanceof IngestError) return fail(userId, versionId, err.message);
    throw err;
  }
  const pieces = chunk(read.blocks);
  if (pieces.length === 0) return fail(userId, versionId, "No readable text was found in this file.");

  await withUser(userId, (tx) => setStatus(tx, versionId, "embedding"));
  const [vectors, briefing] = await Promise.all([
    deps.embed(pieces.map((c) => c.content)),
    // A briefing is a nice-to-have: if it can't be written, the document still goes live.
    // ponytail: no retry for a failed briefing; a "write briefing" job is the upgrade.
    deps.brief(pieces.map((c) => c.content).join("\n\n")).catch((err: Error) => {
      console.error(`briefing failed for version ${versionId}: ${err.name}`);
      return null;
    }),
  ]);

  await withUser(userId, (tx) => goLive(tx, file.documentId, versionId, userId, pieces, vectors, read, briefing));
}

async function readFile(mimeType: string, bytes: Buffer, deps: Deps, progress: Progress): Promise<Read> {
  if (mimeType === "application/pdf") {
    const pdf = parsePdf(bytes);
    const { vision, flags } = await readImages(bytes, pdf.pages.filter((p) => p.kind !== "text"), deps, progress);
    return { blocks: pdfBlocks(pdf, vision), pageCount: pdf.pageCount, hidden: pdf.hidden, flags };
  }
  if (mimeType.includes("wordprocessingml")) {
    // ponytail: no hidden-text check for Word files yet (vanish/white runs pass through).
    const blocks = await docxBlocks(bytes).catch(() => {
      throw new IngestError("This Word file could not be read. Try saving it again or exporting it as PDF.");
    });
    return { blocks, pageCount: null, hidden: [], flags: [] };
  }
  const blocks = textBlocks(bytes.toString("utf8"), mimeType === "text/markdown" ? "md" : "txt");
  return { blocks, pageCount: null, hidden: [], flags: [] };
}

// Claude reads table and scanned pages from their images. A table reading is used only if every
// number in it is also in the page's text layer, so a misread figure can't enter the index; else
// the text-layer rows stay. Scanned pages have nothing to check against and are flagged.
async function readImages(bytes: Uint8Array, pages: PdfPage[], deps: Deps, progress: Progress) {
  const vision = new Map<number, Block[]>();
  const flags: PageFlag[] = [];
  for (let i = 0; i < pages.length; i += VISION_BATCH) {
    const batch = pages.slice(i, i + VISION_BATCH);
    const replies = await Promise.all(renderPages(bytes, batch.map((p) => p.page)).map((png) => deps.readPage(png)));
    batch.forEach(({ page, kind, lines }, j) => {
      const md = replies[j];
      if (kind === "scanned") {
        if (md) vision.set(page, textBlocks(md, "md", page));
        flags.push({ page, issue: md ? "scanned" : "unreadable" });
      } else {
        const layer = new Set(lines.flatMap((l) => numbers(l.text)));
        if (md && numbers(md).every((n) => layer.has(n))) vision.set(page, textBlocks(md, "md", page));
        else flags.push({ page, issue: "table-unverified" });
      }
    });
    await progress(i + batch.length, pages.length);
  }
  return { vision, flags };
}

// "4,200" and "4200" are the same figure.
const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ""));

async function goLive(
  tx: Tx,
  documentId: string,
  versionId: string,
  userId: string,
  pieces: Chunk[],
  vectors: number[][],
  read: Read,
  briefing: Briefing | null,
) {
  // Lock the document so two versions finishing together go live one after the other.
  const [doc] = await tx.select({ id: documents.id }).from(documents).where(eq(documents.id, documentId)).for("update");
  const [self] = await tx
    .select({ versionNo: documentVersions.versionNo })
    .from(documentVersions)
    .where(eq(documentVersions.id, versionId));
  if (!doc || !self) return; // deleted while we were reading it

  // Only the newest version may be current: an older one finishing late (a retry) stays in history.
  const [current] = await tx
    .select({ versionNo: documentVersions.versionNo })
    .from(documentVersions)
    .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.isCurrent, true)));
  const live = !current || current.versionNo < self.versionNo;

  if (live) {
    await tx
      .update(chunks)
      .set({ isCurrent: false })
      .where(and(eq(chunks.documentId, documentId), eq(chunks.isCurrent, true)));
    await tx
      .update(documentVersions)
      .set({ isCurrent: false })
      .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.isCurrent, true)));
  }
  await tx.delete(chunks).where(eq(chunks.versionId, versionId)); // a retried job starts clean
  // Text Claude read from a scanned page carries a badge in answers: nothing could check it.
  const scanned = new Set(read.flags.filter((f) => f.issue === "scanned").map((f) => f.page));
  const rows = pieces.map((c, i) => ({
    versionId,
    documentId,
    userId,
    isCurrent: live,
    ordinal: c.ordinal,
    kind: c.spans.some((s) => scanned.has(s.page)) ? ("scanned" as const) : c.kind,
    headingPath: c.headingPath,
    pageStart: c.pageStart,
    pageEnd: c.pageEnd,
    content: c.content,
    spans: c.spans,
    embedding: vectors[i]!,
  }));
  for (let i = 0; i < rows.length; i += 100) await tx.insert(chunks).values(rows.slice(i, i + 100));

  await tx
    .update(documentVersions)
    .set({
      status: "ready",
      isCurrent: live,
      pageCount: read.pageCount,
      hiddenText: read.hidden,
      pageFlags: read.flags,
      briefing,
      docEmbedding: mean(vectors),
      progress: { step: "done" },
      error: null,
    })
    .where(eq(documentVersions.id, versionId));
}

const setStatus = (tx: Tx, versionId: string, step: "parsing" | "embedding") =>
  tx.update(documentVersions).set({ status: step, progress: { step }, error: null }).where(eq(documentVersions.id, versionId));

export const fail = (userId: string, versionId: string, message: string) =>
  withUser(userId, (tx) =>
    tx
      .update(documentVersions)
      .set({ status: "failed", error: message, progress: { step: "failed" } })
      .where(eq(documentVersions.id, versionId)),
  ).then(() => undefined);

// The document's overall direction, used to spot an upload that is really a new version.
function mean(vectors: number[][]): number[] {
  const out = new Array<number>(vectors[0]!.length).fill(0);
  for (const v of vectors) for (let d = 0; d < v.length; d++) out[d]! += v[d]! / vectors.length;
  return out;
}
