"use client";

import { useRef, useState } from "react";
import { ApiError, api, type DocumentSummary } from "@/lib/api";
import { statusText } from "./source-panel";

type Props = {
  documents: DocumentSummary[];
  selected: string | null;
  onOpen: (documentId: string) => void;
  onUploaded: () => void;
};

export function Library({ documents, selected, onOpen, onUploaded }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<{ file: File; match: DocumentSummary } | null>(null);
  const [message, setMessage] = useState<{ text: string; documentId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function send(file: File, versionOf?: string) {
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    if (versionOf) body.append("versionOf", versionOf);
    body.append("file", file);
    try {
      await api("/documents", { method: "POST", body });
      onUploaded();
    } catch (err) {
      const e = err instanceof ApiError ? err : null;
      setMessage({
        text: e?.message ?? "The upload didn't go through. Check your connection and try again.",
        documentId: typeof e?.body.documentId === "string" ? e.body.documentId : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  // A file named like an existing document is probably its new version: ask before guessing.
  function choose(file: File | undefined) {
    if (!file) return;
    const match = documents.find((d) => stem(d.title) !== "" && stem(d.title) === stem(file.name));
    if (match) {
      setPending({ file, match });
      dialog.current?.showModal();
      yes.current?.focus(); // React's autoFocus doesn't reach a dialog opened later
    } else {
      send(file);
    }
  }

  function onClose() {
    const choice = dialog.current?.returnValue;
    if (dialog.current) dialog.current.returnValue = "";
    if (pending && choice === "version") send(pending.file, pending.match.id);
    else if (pending && choice === "separate") send(pending.file);
    setPending(null);
  }

  return (
    <nav
      aria-label="Your documents"
      className={`flex flex-col gap-3 ${dragging ? "outline-2 outline-dashed outline-link" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        choose(e.dataTransfer.files[0]);
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Documents</h2>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="rounded border border-ink px-3 py-1 text-sm font-semibold hover:bg-ink hover:text-white disabled:opacity-60"
        >
          {busy ? "Uploading…" : "Upload"}
        </button>
        <input
          ref={input}
          type="file"
          accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      {message && (
        <p role="alert" className="text-sm text-alert">
          {message.text}
          {message.documentId && (
            <>
              {" "}
              <button type="button" className="font-semibold underline" onClick={() => message.documentId && onOpen(message.documentId)}>
                Open it
              </button>
            </>
          )}
        </p>
      )}

      {documents.length === 0 ? (
        <p className="text-sm text-ink-soft">Upload a PDF, Word, text or Markdown file (up to 50 MB), or drop it here.</p>
      ) : (
        <ul className="flex flex-col">
          {documents.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => onOpen(d.id)}
                aria-current={selected === d.id ? "true" : undefined}
                className="w-full border-l-2 border-transparent py-2 pl-3 text-left aria-[current]:border-ink aria-[current]:bg-sheet hover:bg-sheet"
              >
                <span className="block truncate text-sm font-medium" title={d.title}>
                  {d.title}
                </span>
                <span className={`block text-xs ${d.version.status === "failed" ? "text-alert" : "text-ink-soft"}`}>
                  {d.version.versionNo > 1 ? `Version ${d.version.versionNo}. ` : ""}
                  {statusText(d.version)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <dialog ref={dialog} onClose={onClose} aria-labelledby="version-title" className="m-auto max-w-md rounded border border-rule bg-sheet p-6 text-ink">
        <h1 id="version-title" className="text-lg font-semibold">
          Is this a new version of {pending?.match.title}?
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          A new version replaces the old one for answers. The old version stays in the document&apos;s history.
        </p>
        <form method="dialog" className="mt-6 flex flex-wrap justify-end gap-3">
          <button value="separate" className="rounded border border-rule px-4 py-2 text-sm font-semibold">
            No, keep it separate
          </button>
          <button ref={yes} value="version" className="rounded bg-ink px-4 py-2 text-sm font-semibold text-white">
            Yes, it&apos;s a new version
          </button>
        </form>
      </dialog>
    </nav>
  );
}

// "Lease (2).pdf", "lease_v2_final.pdf" and "Lease 2026.pdf" all reduce to "lease".
const stem = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/\b(v|ver|version|final|draft|copy|rev|revised|new|updated)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .replace(/\b(v|ver|version|final|draft|copy|rev|revised|new|updated)\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");
