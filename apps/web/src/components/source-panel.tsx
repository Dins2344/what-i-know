"use client";

import type { BriefingLine } from "@app/core";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { api, type Citation, type DocumentDetails, type Receipt, type Version } from "@/lib/api";
import { displayQuote } from "./citation";
import { Confirm } from "./confirm";
import { ArrowUpRightIcon, TrashIcon } from "./icons";
import { Dots, isReading, ReadingBar } from "./reading";
import { heading } from "./ui";

// pdf.js needs the browser.
const PdfPage = dynamic(() => import("./pdf-page"), { ssr: false, loading: () => <p className="text-sm text-ink-soft">Opening the document…</p> });

export type Panel = { kind: "document"; documentId: string } | { kind: "source"; citation: Citation } | null;

type Deleted = (receipt: Receipt, whole: boolean) => void;

export function SourcePanel({ panel, onAsk, onDeleted }: { panel: Panel; onAsk: (q: string) => void; onDeleted: Deleted }) {
  if (!panel) {
    return (
      <p className="max-w-prose text-sm text-ink-soft">
        Pick a document to see its briefing, or click a quote under an answer to see it on its page.
      </p>
    );
  }
  return panel.kind === "document" ? (
    <DocumentView key={panel.documentId} documentId={panel.documentId} onAsk={onAsk} onDeleted={onDeleted} />
  ) : (
    <SourceView key={`${panel.citation.chunkId}:${panel.citation.quote}`} citation={panel.citation} />
  );
}

function useDetails(documentId: string | null) {
  const [details, setDetails] = useState<DocumentDetails | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!documentId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await api<DocumentDetails>(`/documents/${documentId}`);
        if (stop) return;
        setDetails(d);
        // Keep the page current while a version is still being read.
        if (d.versions.some((v) => v.status !== "ready" && v.status !== "failed")) timer = setTimeout(load, 2000);
      } catch {
        if (!stop) setError("This document couldn't be loaded. It may have been deleted.");
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [documentId, reload]);
  return { details, error, refresh: () => setReload((n) => n + 1) };
}

function DocumentView({ documentId, onAsk, onDeleted }: { documentId: string; onAsk: (q: string) => void; onDeleted: Deleted }) {
  const { details, error, refresh } = useDetails(documentId);
  const [failure, setFailure] = useState("");
  const remove = async (path: string, whole: boolean) => {
    setFailure("");
    try {
      const { receipt } = await api<{ receipt: Receipt }>(path, { method: "DELETE" });
      onDeleted(receipt, whole);
      if (!whole) refresh();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "The delete didn't go through. Try again.");
    }
  };
  if (error) return <p className="text-sm text-alert">{error}</p>;
  if (!details) return <p className="text-sm text-ink-soft">Loading…</p>;
  const latest = details.versions[0];
  const briefing = latest?.briefing;

  return (
    <article className="flex flex-col gap-6">
      <header>
        <h2 className="pr-10 text-2xl leading-tight font-bold tracking-tight break-words">{details.document.title}</h2>
        {latest && (
          <p className="mt-1 text-sm text-ink-soft">
            {versionLine(latest)}
            {isReading(latest.status) && <Dots />}
          </p>
        )}
        {latest && isReading(latest.status) && (
          <span className="block max-w-xs">
            <ReadingBar progress={latest.progress} />
          </span>
        )}
        <Confirm
          trigger={
            <>
              <TrashIcon className="size-3.5" />
              Delete document
            </>
          }
          title={`Delete ${details.document.title}?`}
          body="This removes every version, the original files, the search index and the briefing. Answers that quoted it are redacted. It can't be undone."
          action="Delete document"
          onConfirm={() => remove(`/documents/${documentId}`, true)}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-alert/40 px-3 py-1.5 text-xs font-semibold text-alert hover:bg-alert-wash"
        />
        {failure && (
          <p role="alert" className="mt-2 text-sm text-alert">
            {failure}
          </p>
        )}
      </header>

      {latest?.hiddenText && latest.hiddenText.length > 0 && (
        <section className="rounded-2xl border border-alert/30 bg-alert-wash p-4">
          <h3 className="font-semibold text-alert">Hidden text found</h3>
          <p className="mt-1 text-sm">
            This file contains text a reader can&apos;t see. It was kept out of answers. Check whether the author meant it to be there.
          </p>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {latest.hiddenText.map((h, i) => (
              <li key={i}>
                <span className="text-ink-soft">
                  Page {h.page}, {h.reason === "invisible" ? "invisible" : h.reason === "tiny" ? "too small to read" : "outside the page"}:
                </span>{" "}
                <q className="font-serif">{h.text}</q>
              </li>
            ))}
          </ul>
        </section>
      )}

      {latest?.pageFlags && latest.pageFlags.length > 0 && (
        <section>
          <h3 className={heading}>Pages read from images</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-ink-soft">
            {latest.pageFlags.map((f) => (
              <li key={f.page}>
                Page {f.page}:{" "}
                {f.issue === "scanned"
                  ? "scanned, so answers from it can't be checked against a text layer."
                  : f.issue === "table-unverified"
                    ? "a table that couldn't be read reliably, so its plain text was used."
                    : "nothing could be read."}
              </li>
            ))}
          </ul>
        </section>
      )}

      {briefing ? (
        <>
          <BriefingList title="In short" lines={briefing.summary} />
          <BriefingList title="Who is involved" lines={briefing.parties} />
          <BriefingList title="Dates" lines={briefing.dates} />
          <BriefingList title="Amounts" lines={briefing.amounts} />
          <BriefingList title="Obligations" lines={briefing.obligations} />
          <BriefingList title="Worth a closer look" lines={briefing.unusualTerms} />
          {briefing.dropped > 0 && (
            <p className="text-sm text-ink-soft">
              {briefing.dropped} briefing {briefing.dropped === 1 ? "point was" : "points were"} left out because the quote couldn&apos;t be found in the document.
            </p>
          )}
          {briefing.questions.length > 0 && (
            <section>
              <h3 className={heading}>Questions to ask</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {briefing.questions.map((q) => (
                  <li key={q}>
                    <button
                      type="button"
                      onClick={() => onAsk(q)}
                      className="group flex w-full items-start justify-between gap-3 rounded-xl border border-rule bg-sheet px-3.5 py-2.5 text-left text-sm hover:border-white/20 hover:bg-white/[0.07]"
                    >
                      {q}
                      <ArrowUpRightIcon className="mt-0.5 size-4 flex-none text-ink-soft group-hover:text-glow" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        latest?.status === "ready" && <p className="text-sm text-ink-soft">No briefing could be written for this document.</p>
      )}

      {details.versions.length > 1 && (
        <section>
          <h3 className={heading}>Versions</h3>
          <ol className="mt-2 flex flex-col gap-1 text-sm">
            {details.versions.map((v) => (
              <li key={v.id}>
                Version {v.versionNo}: {v.filename}
                <span className="text-ink-soft">{v.isCurrent ? " (used for answers)" : ` (${statusText(v)})`}</span>
                {!v.isCurrent && (
                  <>
                    {" "}
                    <Confirm
                      trigger="Delete"
                      triggerLabel={`Delete version ${v.versionNo}`}
                      title={`Delete version ${v.versionNo} of ${details.document.title}?`}
                      body="This removes the file and its passages from search. Answers that quoted this version are redacted. It can't be undone."
                      action="Delete version"
                      onConfirm={() => remove(`/documents/${documentId}/versions/${v.id}`, false)}
                      className="text-alert hover:underline"
                    />
                  </>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}

function BriefingList({ title, lines }: { title: string; lines: BriefingLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section>
      <h3 className={heading}>{title}</h3>
      <ul className="mt-2 flex flex-col gap-3">
        {lines.map((l, i) => (
          <li key={i} className="leading-relaxed">
            {l.text}
            <span className="mt-0.5 block text-sm">
              <span className="quote box-decoration-clone px-0.5 font-serif">“{l.quote}”</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SourceView({ citation }: { citation: Citation }) {
  const { details, error } = useDetails(citation.documentId);
  const version = details?.versions.find((v) => v.id === citation.versionId);
  const [chunk, setChunk] = useState<string | null>(null);
  const isPdf = version?.mimeType === "application/pdf";

  useEffect(() => {
    if (!version || isPdf || !citation.chunkId) return;
    api<{ chunk: { content: string } }>(`/documents/${citation.documentId}/chunks/${citation.chunkId}`)
      .then((r) => setChunk(r.chunk.content))
      .catch(() => setChunk(null));
  }, [version, isPdf, citation.documentId, citation.chunkId]);

  return (
    <article className="flex flex-col gap-4">
      <header>
        <h2 className="pr-10 text-xl font-bold tracking-tight break-words">{citation.title}</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {citation.versionNo ? `Version ${citation.versionNo}, ` : ""}page {citation.page}
          {version && !version.isCurrent ? ". A newer version of this document has since been uploaded." : ""}
        </p>
        <p className="mt-3 text-sm">
          <span className="quote box-decoration-clone px-0.5 font-serif">“{displayQuote(citation.quote ?? "")}”</span>
        </p>
      </header>
      {error && <p className="text-sm text-alert">{error}</p>}
      {version && isPdf && citation.page && (
        <PdfPage url={`/api/documents/${citation.documentId}/versions/${citation.versionId}/file`} page={citation.page} quote={citation.quote ?? ""} />
      )}
      {version && !isPdf && chunk !== null && (
        <p className="rounded-2xl border border-rule bg-sheet p-4 font-serif leading-relaxed whitespace-pre-wrap">
          <Highlighted text={chunk} quote={citation.quote ?? ""} />
        </p>
      )}
    </article>
  );
}

// Marks the quote in plain text: a case-insensitive match is enough here, since the server
// already checked the quote against this passage.
function Highlighted({ text, quote }: { text: string; quote: string }) {
  const at = quote ? text.toLowerCase().indexOf(quote.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + quote.length)}</mark>
      {text.slice(at + quote.length)}
    </>
  );
}

export function statusText(v: Pick<Version, "status" | "progress" | "error">): string {
  switch (v.status) {
    case "queued":
      return "Waiting to be read";
    case "parsing":
      return v.progress.pagesTotal ? `Reading pages, ${v.progress.pagesDone ?? 0} of ${v.progress.pagesTotal}` : "Reading the file";
    case "embedding":
      return "Indexing for search";
    case "ready":
      return "Ready";
    case "failed":
      return v.error ?? "Couldn't be read";
  }
}

const versionLine = (v: Version) =>
  [
    v.versionNo > 1 ? `Version ${v.versionNo}` : null,
    v.pageCount ? `${v.pageCount} ${v.pageCount === 1 ? "page" : "pages"}` : null,
    v.status === "ready" ? null : statusText(v),
  ]
    .filter(Boolean)
    .join(", ") || "Ready";
