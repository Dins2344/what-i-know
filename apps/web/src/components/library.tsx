"use client";

import { useRef, useState } from "react";
import { ApiError, api, type DocumentSummary } from "@/lib/api";
import { FileIcon, PlusIcon } from "./icons";
import { Dots, isReading, ReadingBar } from "./reading";
import { label, primary, secondary } from "./ui";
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
  // The file being sent, shown in the list until the server has it.
  const [uploading, setUploading] = useState<string | null>(null);
  const busy = uploading !== null;
  const [dragging, setDragging] = useState(false);

  async function send(file: File, versionOf?: string) {
    setUploading(file.name);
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
      setUploading(null);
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
      className={`-mx-1 flex flex-col gap-2 rounded-xl px-1 ${dragging ? "outline-2 outline-glow outline-dashed" : ""}`}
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
      <div className="flex items-center justify-between gap-2">
        <h2 className={label}>Documents</h2>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-full border border-rule px-2.5 py-1 text-xs font-semibold text-ink-soft hover:border-white/20 hover:text-ink disabled:opacity-60"
        >
          <PlusIcon className="size-3.5" />
          {busy ? "Uploading…" : "Upload"}
        </button>
        {/* The composer's + button opens this same input, by id. */}
        <input
          ref={input}
          id="upload"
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
        <p role="alert" className="px-3 text-sm text-alert">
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

      {documents.length === 0 && !uploading ? (
        <p className="px-3 text-sm leading-relaxed text-ink-soft">Upload a PDF, Word, text or Markdown file (up to 50 MB), or drop it here.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {uploading && (
            <li className="flex items-start gap-2.5 rounded-lg px-3 py-2">
              <FileIcon className="mt-0.5 size-4 flex-none animate-pulse text-glow" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{uploading}</span>
                <span className="block text-xs text-ink-soft">
                  Uploading
                  <Dots />
                </span>
                <ReadingBar />
              </span>
            </li>
          )}
          {documents.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => onOpen(d.id)}
                aria-current={selected === d.id ? "true" : undefined}
                className="group flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-white/[0.05] aria-[current]:bg-white/[0.07]"
              >
                <FileIcon
                  className={`mt-0.5 size-4 flex-none group-hover:text-glow group-aria-[current]:text-glow ${
                    isReading(d.version.status) ? "animate-pulse text-glow" : "text-ink-soft"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" title={d.title}>
                    {d.title}
                  </span>
                  <span className={`block text-xs ${d.version.status === "failed" ? "text-alert" : "text-ink-soft"}`}>
                    {d.version.versionNo > 1 ? `Version ${d.version.versionNo}. ` : ""}
                    {statusText(d.version)}
                    {isReading(d.version.status) && <Dots />}
                  </span>
                  {isReading(d.version.status) && <ReadingBar progress={d.version.progress} />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <dialog ref={dialog} onClose={onClose} aria-labelledby="version-title" className="m-auto max-w-md rounded-2xl border border-rule p-6">
        <h1 id="version-title" className="text-lg font-bold">
          Is this a new version of {pending?.match.title}?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          A new version replaces the old one for answers. The old version stays in the document&apos;s history.
        </p>
        <form method="dialog" className="mt-6 flex flex-wrap justify-end gap-3">
          <button value="separate" className={secondary}>
            No, keep it separate
          </button>
          <button ref={yes} value="version" className={primary}>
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
