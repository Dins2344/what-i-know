import { boss, INGEST, type IngestJob, startQueue } from "@app/db";
import { fail, ingest } from "./ingest";

await startQueue();

// pg-boss retries a thrown job 3 times with backoff. Only the last failure marks the version failed,
// so a blip at Voyage doesn't fail an upload. Logs carry the error type only: messages from the
// database layer can contain document text.
// Two files at once, polled every second. ponytail: each worker holds whole PDFs in WASM memory;
// raise concurrency with care, or run more worker containers.
const options = { includeMetadata: true, localConcurrency: 2, pollingIntervalSeconds: 1 } as const;
await boss.work<IngestJob, void, typeof options>(INGEST, options, async ([job]) => {
  if (!job) return;
  try {
    await ingest(job.data);
  } catch (err) {
    console.error(`ingest job ${job.id} failed (attempt ${job.retryCount + 1}): ${(err as Error).name}`);
    if (job.retryCount >= job.retryLimit) {
      await fail(job.data.userId, job.data.versionId, "Something went wrong while reading this file. Try uploading it again.");
    }
    throw err;
  }
});

console.log("worker: waiting for ingest jobs");
