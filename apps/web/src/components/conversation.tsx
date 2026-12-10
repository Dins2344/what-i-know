"use client";

import { useEffect, useRef } from "react";
import type { Citation, Message, Passage } from "@/lib/api";
import { CitationChip } from "./citation";

export type Live = {
  question: string;
  step: string;
  parts: { type: "sentence" | "conflict"; text: string; citations: Citation[] }[];
  passages: Passage[] | null;
  dropped: number;
  error: string | null;
};

type Props = {
  messages: Message[];
  live: Live | null;
  hasDocuments: boolean;
  onAsk: (question: string) => void;
  onOpenCitation: (c: Citation) => void;
};

export function Conversation({ messages, live, hasDocuments, onAsk, onOpenCitation }: Props) {
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView returns a Promise in current browsers, and an effect must return
  // nothing or a cleanup function.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, live?.parts.length, live?.passages]);

  const turns = pair(messages);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-10 px-5 py-8">
          {turns.length === 0 && !live && (
            <div className="text-ink-soft">
              <h1 className="font-serif text-3xl font-semibold text-ink">Ask about your documents</h1>
              <p className="mt-3 max-w-prose">
                {hasDocuments
                  ? "Answers use only what your documents say. Each sentence shows the exact words it rests on; anything that can't be traced to a quote is left out."
                  : "Upload a document first. Once it's read, ask anything about it here."}
              </p>
            </div>
          )}
          {turns.map(([q, a]) => (
            <section key={q.id} className="flex flex-col gap-4">
              <Question text={q.content} />
              {a && <SavedAnswer message={a} onOpenCitation={onOpenCitation} />}
            </section>
          ))}
          {live && (
            <section className="flex flex-col gap-4">
              <Question text={live.question} />
              <div aria-live="polite" className="flex flex-col gap-5">
                {live.parts.map((p, i) => (
                  <Statement key={i} type={p.type} text={p.text} citations={p.citations} onOpenCitation={onOpenCitation} />
                ))}
                {live.passages && <NotFound passages={live.passages} />}
                {live.error && <p className="text-alert">{live.error}</p>}
                {!live.error && !live.passages && <p className="text-sm text-ink-soft">{live.step}</p>}
              </div>
            </section>
          )}
          <div ref={end} />
        </div>
      </div>
      <Composer disabled={!hasDocuments || (live !== null && !live.error && !live.passages && live.step !== "")} onAsk={onAsk} />
    </div>
  );
}

function Question({ text }: { text: string }) {
  return <h2 className="text-lg font-semibold leading-snug">{text}</h2>;
}

function SavedAnswer({ message, onOpenCitation }: { message: Message; onOpenCitation: (c: Citation) => void }) {
  if (message.status === "source_deleted") {
    return <p className="text-ink-soft italic">This answer was removed because a document it quoted was deleted.</p>;
  }
  if (message.status === "not_found") return <NotFound passages={null} dropped={message.dropped} />;
  return (
    <div className="flex flex-col gap-5">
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
    <div className={props.type === "conflict" ? "border-l-2 border-alert pl-4" : ""}>
      {props.type === "conflict" && <p className="text-sm font-semibold text-alert">Your documents disagree</p>}
      <p className="font-serif text-lg leading-relaxed">{props.text}</p>
      <ul className="mt-1.5 flex flex-col gap-1">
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
      <p className="font-serif text-lg">This isn&apos;t in your documents.</p>
      <Dropped count={dropped} />
      {passages && passages.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-soft">The closest passages</summary>
          <ul className="mt-2 flex flex-col gap-3">
            {passages.map((p, i) => (
              <li key={i}>
                <p className="text-ink-soft">
                  {p.title}, page {p.page}
                </p>
                <p className="line-clamp-4 font-serif">{p.text}</p>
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

function Composer({ disabled, onAsk }: { disabled: boolean; onAsk: (q: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    const q = box.current?.value.trim();
    if (!q || disabled) return;
    onAsk(q);
    if (box.current) box.current.value = "";
  };
  return (
    <form
      className="border-t border-rule bg-sheet"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="mx-auto flex max-w-2xl items-end gap-3 px-5 py-4">
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <textarea
          ref={box}
          id="question"
          rows={2}
          maxLength={2000}
          placeholder="Ask a question about your documents"
          className="field-sizing-content max-h-48 min-h-11 flex-1 resize-none rounded border border-rule px-3 py-2"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button type="submit" disabled={disabled} className="rounded bg-ink px-4 py-2.5 font-semibold text-white disabled:opacity-50">
          Ask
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
