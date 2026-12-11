"use client";

import { useEffect, useRef } from "react";
import type { Citation, DocumentSummary, Message, Passage } from "@/lib/api";
import { CitationChip } from "./citation";
import { Orb } from "./orb";
import { ArrowUpRightIcon, FileIcon, PlusIcon, SendIcon, SparkleIcon } from "./icons";
import { Dots, isReading, ReadingBar } from "./reading";
import { statusText } from "./source-panel";

export type Live = {
  question: string;
  step: string;
  parts: { type: "sentence" | "conflict"; text: string; citations: Citation[] }[];
  passages: Passage[] | null;
  dropped: number;
  error: string | null;
};

type Props = {
  name: string;
  messages: Message[];
  live: Live | null;
  documents: DocumentSummary[];
  onAsk: (question: string) => void;
  onOpenDocument: (documentId: string) => void;
  onOpenCitation: (c: Citation) => void;
};

export function Conversation({ name, messages, live, documents, onAsk, onOpenDocument, onOpenCitation }: Props) {
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView returns a Promise in current browsers, and an effect must return
  // nothing or a cleanup function.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, live?.parts.length, live?.passages]);

  const hasDocuments = documents.some((d) => d.version.status === "ready" || d.version.isCurrent);
  const ready = documents.filter((d) => d.version.status === "ready").length;
  const busy = live !== null && !live.error && !live.passages && live.step !== "";
  const turns = pair(messages);
  const composer = <Composer disabled={!hasDocuments || busy} ready={ready} onAsk={onAsk} />;

  if (turns.length === 0 && !live) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-12 sm:px-8">
          <div className="flex flex-col items-center text-center">
            <span className="orb size-16 sm:size-[4.5rem]" />
            <p className="mt-6 text-xs font-semibold tracking-[0.4em] text-ink-soft uppercase sm:text-sm">Welcome back, {name.split(" ")[0]}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-[2.6rem] sm:leading-tight">
              {hasDocuments ? "What do you want to know?" : "Start with a document"}
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-pretty text-ink-soft sm:text-base">
              {hasDocuments
                ? "Answers use only what your documents say. Each sentence shows the exact words it rests on; anything that can't be traced to a quote is left out."
                : "Upload a document first. Once it's read, ask anything about it here."}
            </p>
          </div>
          <div className="mt-10">{composer}</div>
          <DocumentCards documents={documents} onOpen={onOpenDocument} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-12 px-5 pt-10 pb-6 sm:px-8">
          {turns.map(([q, a]) => (
            <section key={q.id} className="flex flex-col gap-5">
              <Question text={q.content} />
              {a && (
                <Answer>
                  <SavedAnswer message={a} onOpenCitation={onOpenCitation} />
                </Answer>
              )}
            </section>
          ))}
          {live && (
            <section className="flex flex-col gap-5">
              <div className="rise">
                <Question text={live.question} />
              </div>
              <Answer thinking={busy}>
                <div aria-live="polite" className="flex flex-col gap-6">
                  {live.parts.map((p, i) => (
                    <div key={i} className="rise">
                      <Statement type={p.type} text={p.text} citations={p.citations} onOpenCitation={onOpenCitation} />
                    </div>
                  ))}
                  {live.passages && <NotFound passages={live.passages} />}
                  {live.error && <p className="text-alert">{live.error}</p>}
                  {busy && (
                    <p key={live.step} className="rise text-sm text-ink-soft">
                      {live.step}
                    </p>
                  )}
                </div>
              </Answer>
            </section>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="px-3 pb-3 sm:px-6 sm:pb-5">
        <div className="mx-auto max-w-3xl">{composer}</div>
      </div>
    </div>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <h2 className="glass max-w-[85%] rounded-2xl rounded-br-md px-4 py-3 leading-snug font-semibold break-words">{text}</h2>
    </div>
  );
}

// The orb marks what the product says; it turns while an answer is being written.
function Answer({ thinking = false, children }: { thinking?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex gap-3.5">
      <Orb thinking={thinking} className="mt-0.5 size-7" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function SavedAnswer({ message, onOpenCitation }: { message: Message; onOpenCitation: (c: Citation) => void }) {
  if (message.status === "source_deleted") {
    return <p className="text-ink-soft italic">This answer was removed because a document it quoted was deleted.</p>;
  }
  if (message.status === "not_found") return <NotFound passages={null} dropped={message.dropped} />;
  return (
    <div className="flex flex-col gap-6">
      {(message.parts ?? []).map((p, i) => (
        <Statement
          key={i}
          type={p.type}
          text={p.text}
          citations={message.citations.filter((c) => c.sentence === i)}
          onOpenCitation={onOpenCitation}
        />
      ))}
      <Dropped count={message.dropped} />
    </div>
  );
}

function Statement(props: { type: "sentence" | "conflict"; text: string; citations: Citation[]; onOpenCitation: (c: Citation) => void }) {
  return (
    <div className={props.type === "conflict" ? "rounded-2xl border border-alert/30 bg-alert-wash p-4" : ""}>
      {props.type === "conflict" && <p className="mb-1 text-xs font-bold tracking-[0.14em] text-alert uppercase">Your documents disagree</p>}
      <p className="text-[1.0625rem] leading-relaxed">{props.text}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {props.citations.map((c, i) => (
          <li key={i}>
            <CitationChip citation={c} onOpen={props.onOpenCitation} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function NotFound({ passages, dropped = 0 }: { passages: Passage[] | null; dropped?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[1.0625rem]">This isn&apos;t in your documents.</p>
      <Dropped count={dropped} />
      {passages && passages.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-soft hover:text-ink">The closest passages</summary>
          <ul className="mt-3 flex flex-col gap-3">
            {passages.map((p, i) => (
              <li key={i} className="rounded-xl border border-rule bg-sheet p-3">
                <p className="text-xs font-semibold text-ink-soft">
                  {p.title}, page {p.page}
                </p>
                <p className="mt-1 line-clamp-4 font-serif leading-relaxed">{p.text}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Dropped({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="text-sm text-ink-soft">
      {count} {count === 1 ? "statement was" : "statements were"} removed because {count === 1 ? "its source" : "their sources"} couldn&apos;t be verified.
    </p>
  );
}

// The three most recent documents, as a way in; with none, a card that opens the file picker.
function DocumentCards({ documents, onOpen }: { documents: DocumentSummary[]; onOpen: (id: string) => void }) {
  const card = "glass group relative flex flex-col rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-white/20";
  if (documents.length === 0) {
    return (
      <button type="button" onClick={openPicker} className={`${card} mt-6 sm:flex-row sm:items-center sm:gap-4`}>
        <span className="grid size-10 flex-none place-items-center rounded-full bg-white/[0.07] text-glow">
          <PlusIcon />
        </span>
        <span className="mt-3 sm:mt-0">
          <span className="block font-bold">Upload a document</span>
          <span className="mt-1 block text-sm text-ink-soft">PDF, Word, text or Markdown, up to 50 MB. You can also drop a file on Documents.</span>
        </span>
      </button>
    );
  }
  return (
    <ul className="mt-6 grid gap-3 sm:grid-cols-3">
      {documents.slice(0, 3).map((d) => (
        <li key={d.id} className="flex">
          <button type="button" onClick={() => onOpen(d.id)} className={`${card} w-full`}>
            <span className="grid size-10 place-items-center rounded-full bg-white/[0.07] text-ink-soft group-hover:text-glow">
              <FileIcon />
            </span>
            <ArrowUpRightIcon className="absolute top-5 right-5 size-5 text-ink-soft transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink" />
            <span className="mt-5 line-clamp-2 font-bold break-words" title={d.title}>
              {d.title}
            </span>
            <span className={`mt-1 text-sm ${d.version.status === "failed" ? "text-alert" : "text-ink-soft"}`}>
              {d.version.status === "ready" ? "Open its briefing" : statusText(d.version)}
              {isReading(d.version.status) && <Dots />}
            </span>
            {isReading(d.version.status) && <ReadingBar progress={d.version.progress} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

// The file input lives in the library, which owns uploads and the new-version question.
const openPicker = () => document.getElementById("upload")?.click();

function Composer({ disabled, ready, onAsk }: { disabled: boolean; ready: number; onAsk: (q: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    const q = box.current?.value.trim();
    if (!q || disabled) return;
    onAsk(q);
    if (box.current) box.current.value = "";
  };
  return (
    <form
      className="glass rounded-[1.4rem] p-3 backdrop-blur-xl transition-[border-color,box-shadow] duration-300 has-[textarea:focus-visible]:border-glow/40 has-[textarea:focus-visible]:shadow-[0_0_0_4px_rgb(95_212_208/0.08),0_18px_40px_-22px_rgb(0_0_0/0.8)]"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex gap-3 px-2 pt-1.5">
        <SparkleIcon className="mt-1 size-5 flex-none text-glow" />
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <textarea
          ref={box}
          id="question"
          rows={1}
          maxLength={2000}
          placeholder="Ask a question about your documents"
          className="field-sizing-content max-h-[10lh] min-h-[2lh] w-full resize-none bg-transparent leading-relaxed outline-none"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={openPicker}
          aria-label="Upload a document"
          title="Upload a document"
          className="grid size-9 place-items-center rounded-full border border-rule text-ink-soft hover:border-white/20 hover:text-ink"
        >
          <PlusIcon />
        </button>
        <span className="rounded-full border border-rule px-3 py-1.5 text-xs font-semibold text-ink-soft">
          {ready === 0 ? "No documents ready" : `${ready} ${ready === 1 ? "document" : "documents"} ready`}
        </span>
        <button
          type="submit"
          disabled={disabled}
          aria-label="Ask"
          title="Ask"
          className="ml-auto grid size-9 place-items-center rounded-full bg-ink text-paper hover:bg-white disabled:opacity-40"
        >
          <SendIcon />
        </button>
      </div>
    </form>
  );
}

// Messages come back in order: each question followed by its answer.
function pair(messages: Message[]): [Message, Message | undefined][] {
  const out: [Message, Message | undefined][] = [];
  for (const m of messages) {
    if (m.role === "user") out.push([m, undefined]);
    else if (out.length) out[out.length - 1]![1] = m;
  }
  return out;
}
