import type { Briefing, PageFlag } from "@app/core";

export type VersionStatus = "queued" | "parsing" | "embedding" | "ready" | "failed";
export type Progress = { step?: string; pagesDone?: number; pagesTotal?: number };

export type DocumentSummary = {
  id: string;
  title: string;
  createdAt: string;
  version: { id: string; versionNo: number; filename: string; status: VersionStatus; progress: Progress; isCurrent: boolean; error: string | null };
};

export type HiddenSpan = { page: number; text: string; reason: "invisible" | "tiny" | "off-page" };
export type Version = {
  id: string;
  versionNo: number;
  filename: string;
  mimeType: string;
  status: VersionStatus;
  progress: Progress;
  isCurrent: boolean;
  pageCount: number | null;
  error: string | null;
  briefing: Briefing | null;
  hiddenText: HiddenSpan[] | null;
  pageFlags: PageFlag[] | null;
  createdAt: string;
};
export type DocumentDetails = { document: { id: string; title: string }; versions: Version[] };

export type Citation = {
  chunkId: string | null;
  documentId: string | null;
  versionId: string | null;
  title: string | null;
  versionNo: number | null;
  page: number | null;
  quote: string | null;
};
export type Part = { type: "sentence" | "conflict"; text: string };
export type Passage = { title: string; versionNo: number; page: number; text: string };
export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "answered" | "not_found" | "source_deleted";
  parts: Part[] | null;
  dropped: number;
  citations: (Citation & { sentence: number | null })[];
};
export type Receipt = {
  title: string;
  versions: number;
  files: number;
  chunks: number;
  embeddings: number;
  briefings: number;
  answersRedacted: number;
};

// "Deleted Lease.pdf: 2 versions, 2 files, 212 passages, 212 embeddings, 1 briefing, 3 answers redacted."
export function receiptText(r: Receipt, what = "Deleted"): string {
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  return `${what} ${r.title}: ${[
    n(r.versions, "version"),
    n(r.files, "file"),
    n(r.chunks, "passage"),
    n(r.embeddings, "embedding"),
    n(r.briefings, "briefing"),
    n(r.answersRedacted, "answer redacted", "answers redacted"),
  ].join(", ")}.`;
}

export type ConversationSummary = { id: string; title: string | null; createdAt: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

// Every call goes through the Next rewrite to Express, with the session cookie. A 401 anywhere
// means the session ended, so go to sign-in.
// Crossing the sign-in boundary is a full page load, never a router push: with cacheComponents,
// Next keeps visited pages alive but hidden, so a client-side switch would bring back the last
// account's open conversation or a sign-in form stuck on "Signing in…".
export const crossAuth = (to: "/" | "/app" | "/sign-in") => window.location.replace(to);
const toSignIn = () => crossAuth("/sign-in");

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (res.status === 401 && !path.startsWith("/auth/")) {
    toSignIn();
    throw new ApiError(401, "Sign in required");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof body.error === "string" ? body.error : "Something went wrong. Please try again.", body);
  return body as T;
}

export const postJson = <T>(path: string, body: unknown = {}) =>
  api<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export type AnswerEvent =
  | { event: "status"; data: { step: string } }
  | { event: "sentence" | "conflict"; data: { text: string; citations: Citation[] } }
  | { event: "not_found"; data: { passages: Passage[] } }
  | { event: "done"; data: { messageId: string; dropped: number } }
  | { event: "error"; data: { message: string } };

// Server-sent events over a POST, read from the response body as they arrive.
export async function* ask(conversationId: string, question: string, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (res.status === 401) toSignIn();
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, typeof body.error === "string" ? body.error : "Something went wrong. Please try again.");
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (event && data) yield { event, data: JSON.parse(data) } as AnswerEvent;
    }
  }
}
