import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import {
  boss,
  chunks,
  citations,
  documentFiles,
  documents,
  documentVersions,
  INGEST,
  type IngestJob,
  messages,
  type Tx,
  withUser,
} from "@app/db";
import { and, count, desc, eq, inArray, isNotNull, max, or } from "drizzle-orm";
import { type RequestHandler, Router } from "express";
import multer from "multer";
import { z } from "zod";
import { userId } from "./auth";
import { HttpError } from "./errors";

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
} as const;

// The extension picks the type and the bytes must match it. The client's Content-Type is ignored.
export function detectMime(filename: string, bytes: Buffer): string | null {
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "pdf") return bytes.subarray(0, 1024).includes("%PDF-") ? MIME.pdf : null; // header may follow junk
  if (ext === "docx") return bytes.subarray(0, 4).toString("latin1") === "PK\x03\x04" && bytes.includes("word/document.xml") ? MIME.docx : null;
  if (ext === "txt" || ext === "md") return isUtf8(bytes) && !bytes.includes(0) ? MIME[ext] : null;
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  defParamCharset: "utf8", // keep non-ASCII filenames intact
});

// Multer's own limit errors pass through (413 and friends). Anything else while reading the
// multipart stream means the client sent a broken or truncated upload.
const receiveFile: RequestHandler = (req, res, next) =>
  upload.single("file")(req, res, (err?: unknown) =>
    next(err && !(err instanceof multer.MulterError) ? new HttpError(400, "The upload was interrupted. Please try again.") : err),
  );

const uploadBody = z.object({ versionOf: z.uuid().optional() });

export const documentsRouter = Router();

documentsRouter.post("/", receiveFile, async (req, res) => {
  const body = uploadBody.safeParse(req.body ?? {});
  if (!body.success) throw new HttpError(400, "versionOf must be a document ID");
  const file = req.file;
  if (!file) throw new HttpError(400, "Attach a file to upload");
  const mimeType = detectMime(file.originalname, file.buffer);
  if (!mimeType) throw new HttpError(415, "Upload a PDF, Word (.docx), text or Markdown file");

  const uid = userId(res);
  const sha256 = createHash("sha256").update(file.buffer).digest("hex");

  const created = await withUser(uid, async (tx) => {
    // Scoped to this user by RLS, so a 409 never reveals another user's files.
    const [dup] = await tx
      .select({ documentId: documentVersions.documentId })
      .from(documentVersions)
      .where(eq(documentVersions.sha256, sha256))
      .limit(1);
    if (dup) throw new HttpError(409, "You already uploaded this file", { documentId: dup.documentId });

    const versionOf = body.data.versionOf;
    const [doc] = versionOf
      ? await tx.select().from(documents).where(eq(documents.id, versionOf)).for("update") // serialize version_no
      : await tx.insert(documents).values({ userId: uid, title: file.originalname }).returning();
    if (!doc) throw new HttpError(404, "Document not found");

    const [last] = await tx
      .select({ n: max(documentVersions.versionNo) })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, doc.id));
    const [version] = await tx
      .insert(documentVersions)
      .values({
        documentId: doc.id,
        userId: uid,
        versionNo: (last?.n ?? 0) + 1,
        filename: file.originalname,
        mimeType,
        sizeBytes: file.size,
        sha256,
        status: "queued",
      })
      .returning();
    await tx.insert(documentFiles).values({ versionId: version!.id, userId: uid, bytes: file.buffer });
    return { doc, version: version! };
  });

  // ponytail: sent after commit, so a crash between the two leaves a version stuck in 'queued'.
  // Add a startup sweep that re-enqueues queued versions if that shows up.
  const job: IngestJob = { versionId: created.version.id, userId: uid };
  await boss.send(INGEST, job);

  res.status(201).json({
    document: { id: created.doc.id, title: created.doc.title },
    version: { id: created.version.id, versionNo: created.version.versionNo, status: created.version.status },
  });
});

documentsRouter.get("/", async (_req, res) => {
  const rows = await withUser(userId(res), (tx) =>
    tx
      .selectDistinctOn([documents.id], {
        id: documents.id,
        title: documents.title,
        createdAt: documents.createdAt,
        version: {
          id: documentVersions.id,
          versionNo: documentVersions.versionNo,
          filename: documentVersions.filename,
          status: documentVersions.status,
          progress: documentVersions.progress,
          isCurrent: documentVersions.isCurrent,
          error: documentVersions.error,
        },
      })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
      .orderBy(documents.id, desc(documentVersions.versionNo)),
  );
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  res.json({ documents: rows });
});

function params<T extends z.ZodType>(schema: T, p: unknown): z.infer<T> {
  const parsed = schema.safeParse(p);
  if (!parsed.success) throw new HttpError(400, "That document link isn't valid");
  return parsed.data;
}
const docParams = z.object({ id: z.uuid() });
const fileParams = z.object({ id: z.uuid(), versionId: z.uuid() });
const chunkParams = z.object({ id: z.uuid(), chunkId: z.uuid() });

// Everything the document page shows: each version with its status, briefing and findings.
documentsRouter.get("/:id", async (req, res) => {
  const { id } = params(docParams, req.params);
  const found = await withUser(userId(res), async (tx) => {
    const [document] = await tx
      .select({ id: documents.id, title: documents.title, createdAt: documents.createdAt })
      .from(documents)
      .where(eq(documents.id, id));
    if (!document) return null;
    const versions = await tx
      .select({
        id: documentVersions.id,
        versionNo: documentVersions.versionNo,
        filename: documentVersions.filename,
        mimeType: documentVersions.mimeType,
        sizeBytes: documentVersions.sizeBytes,
        status: documentVersions.status,
        progress: documentVersions.progress,
        isCurrent: documentVersions.isCurrent,
        pageCount: documentVersions.pageCount,
        error: documentVersions.error,
        briefing: documentVersions.briefing,
        hiddenText: documentVersions.hiddenText,
        pageFlags: documentVersions.pageFlags,
        createdAt: documentVersions.createdAt,
      })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, id))
      .orderBy(desc(documentVersions.versionNo));
    return { document, versions };
  });
  if (!found) throw new HttpError(404, "Document not found");
  res.json(found);
});

// The original file, for the viewer. Browsers must not sniff or cache it: it is the user's private
// document.
documentsRouter.get("/:id/versions/:versionId/file", async (req, res) => {
  const { id, versionId } = params(fileParams, req.params);
  const [file] = await withUser(userId(res), (tx) =>
    tx
      .select({ bytes: documentFiles.bytes, mimeType: documentVersions.mimeType })
      .from(documentVersions)
      .innerJoin(documentFiles, eq(documentFiles.versionId, documentVersions.id))
      .where(and(eq(documentVersions.id, versionId), eq(documentVersions.documentId, id))),
  );
  if (!file) throw new HttpError(404, "File not found");
  res.set({ "Content-Type": file.mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  res.send(file.bytes);
});

// A cited chunk's text: the viewer shows it for files it can't render (Word) or that are gone.
documentsRouter.get("/:id/chunks/:chunkId", async (req, res) => {
  const { id, chunkId } = params(chunkParams, req.params);
  const [chunk] = await withUser(userId(res), (tx) =>
    tx
      .select({ id: chunks.id, content: chunks.content, pageStart: chunks.pageStart, pageEnd: chunks.pageEnd, kind: chunks.kind })
      .from(chunks)
      .where(and(eq(chunks.id, chunkId), eq(chunks.documentId, id))),
  );
  if (!chunk) throw new HttpError(404, "Passage not found");
  res.json({ chunk });
});

documentsRouter.delete("/:id", async (req, res) => {
  const { id } = params(docParams, req.params);
  const result = await withUser(userId(res), async (tx) => {
    const [doc] = await tx.select({ title: documents.title }).from(documents).where(eq(documents.id, id)).for("update");
    if (!doc) return null;
    const versionIds = (await tx.select({ id: documentVersions.id }).from(documentVersions).where(eq(documentVersions.documentId, id))).map(
      (v) => v.id,
    );
    const receipt = await erase(tx, doc.title, versionIds);
    await tx.delete(documents).where(eq(documents.id, id)); // versions, files, chunks and diffs cascade
    return { receipt, versionIds };
  });
  if (!result) throw new HttpError(404, "Document not found");
  for (const versionId of result.versionIds) await dropJobs({ versionId });
  res.json({ receipt: result.receipt });
});

documentsRouter.delete("/:id/versions/:versionId", async (req, res) => {
  const { id, versionId } = params(fileParams, req.params);
  const result = await withUser(userId(res), async (tx) => {
    const [doc] = await tx.select({ title: documents.title }).from(documents).where(eq(documents.id, id)).for("update");
    const [version] = await tx
      .select({ isCurrent: documentVersions.isCurrent })
      .from(documentVersions)
      .where(and(eq(documentVersions.id, versionId), eq(documentVersions.documentId, id)));
    if (!doc || !version) return null;
    if (version.isCurrent) {
      throw new HttpError(409, "This is the version answers use. Delete the whole document, or upload a newer version first.");
    }
    const receipt = await erase(tx, doc.title, [versionId]);
    await tx.delete(documentVersions).where(eq(documentVersions.id, versionId)); // files, chunks and diffs cascade
    return { receipt };
  });
  if (!result) throw new HttpError(404, "Version not found");
  await dropJobs({ versionId });
  res.json({ receipt: result.receipt });
});

const REDACTED = "This answer used a document you deleted.";

// Runs in the delete's transaction, before the rows go: answers that quoted these versions lose
// their text and quotes (an answer is only shown with its evidence), and the receipt counts what
// is about to be deleted.
async function erase(tx: Tx, title: string, versionIds: string[]) {
  const cited = await tx
    .selectDistinct({ id: citations.messageId })
    .from(citations)
    .leftJoin(chunks, eq(chunks.id, citations.chunkId))
    .where(or(inArray(citations.versionId, versionIds), inArray(chunks.versionId, versionIds)));
  const messageIds = cited.map((c) => c.id);
  if (messageIds.length) {
    await tx.update(messages).set({ content: REDACTED, status: "source_deleted", parts: null }).where(inArray(messages.id, messageIds));
    await tx.update(citations).set({ quote: null }).where(inArray(citations.messageId, messageIds));
  }
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const chunkCount = await n(tx.select({ n: count() }).from(chunks).where(inArray(chunks.versionId, versionIds)));
  return {
    title,
    versions: versionIds.length,
    files: await n(tx.select({ n: count() }).from(documentFiles).where(inArray(documentFiles.versionId, versionIds))),
    chunks: chunkCount,
    embeddings: chunkCount, // one per chunk
    briefings: await n(
      tx
        .select({ n: count() })
        .from(documentVersions)
        .where(and(inArray(documentVersions.id, versionIds), isNotNull(documentVersions.briefing))),
    ),
    answersRedacted: messageIds.length,
  };
}

// Queued ingest jobs for deleted versions (or a deleted user). The queue lives on its own
// connection, so this runs after the delete commits; a job already running finds its rows gone
// and ends.
export async function dropJobs(match: { versionId: string } | { userId: string }) {
  const jobs = await boss.findJobs<IngestJob>(INGEST, { data: match, queued: true });
  if (jobs.length) await boss.deleteJob(INGEST, jobs.map((j) => j.id));
}
