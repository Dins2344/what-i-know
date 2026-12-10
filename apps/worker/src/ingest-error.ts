// A failure the user can act on. Its message is shown as the version's error, so it must be plain
// language and must never contain document text.
export class IngestError extends Error {
  override name = "IngestError";
}
