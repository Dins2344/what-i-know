import { embedChunks } from "@app/ai";
import { chunks, documentFiles, documents, documentVersions, type IngestJob, type Tx, withUser } from "@app/db";
import { and, eq } from "drizzle-orm";
import { docxBlocks, pdfBlocks, textBlocks } from "./blocks";
import { type Block, type Chunk, chunk } from "./chunk";
import { IngestError } from "./ingest-error";
import { type HiddenSpan, parsePdf } from "./pdf";

export type Embed = (texts: string[]) => Promise<number[][]>;
type Read = { blocks: Block[]; pageCount: number | null; hidden: HiddenSpan[] };

// One upload becomes searchable. Everything runs as the job's owner, under RLS, so a job can only
// ever read and write that user's rows. A version goes live only after all its chunks are written.
// IngestErrors end the job with a plain reason; anything else is rethrown so pg-boss retries it.
export async function ingest({ versionId, userId }: IngestJob, embed: Embed = embedChunks): Promise<void> {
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
    read = await readFile(file.mimeType, file.bytes);
  } catch (err) {
    if (err instanceof IngestError) return fail(userId, versionId, err.message);
    throw err;
  }
  const pieces = chunk(read.blocks);
  if (pieces.length === 0) return fail(userId, versionId, "No readable text was found in this file.");

  await withUser(userId, (tx) => setStatus(tx, versionId, "embedding"));
  const vectors = await embed(pieces.map((c) => c.content));

  await withUser(userId, (tx) => goLive(tx, file.documentId, versionId, userId, pieces, vectors, read));
}

async function readFile(mimeType: string, bytes: Buffer): Promise<Read> {
  if (mimeType === "application/pdf") {
    const pdf = parsePdf(bytes);
    return { blocks: pdfBlocks(pdf), pageCount: pdf.pageCount, hidden: pdf.hidden };
  }
  if (mimeType.includes("wordprocessingml")) {
    // ponytail: no hidden-text check for Word files yet (vanish/white runs pass through).
    const blocks = await docxBlocks(bytes).catch(() => {
      throw new IngestError("This Word file could not be read. Try saving it again or exporting it as PDF.");
    });
    return { blocks, pageCount: null, hidden: [] };
  }
  return { blocks: textBlocks(bytes.toString("utf8"), mimeType === "text/markdown" ? "md" : "txt"), pageCount: null, hidden: [] };
}

async function goLive(
  tx: Tx,
  documentId: string,
  versionId: string,
  userId: string,
  pieces: Chunk[],
  vectors: number[][],
  read: Read,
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
  const rows = pieces.map((c, i) => ({
    versionId,
    documentId,
    userId,
    isCurrent: live,
    ordinal: c.ordinal,
    kind: c.kind,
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
