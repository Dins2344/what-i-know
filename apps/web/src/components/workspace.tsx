"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, ask, type Citation, type ConversationSummary, type DocumentSummary, type Message, postJson } from "@/lib/api";
import { Conversation, type Live } from "./conversation";
import { Library } from "./library";
import { type Panel, SourcePanel } from "./source-panel";

const STEPS: Record<string, string> = { searching: "Searching your documents…", answering: "Writing the answer…" };

export function Workspace() {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const abort = useRef<AbortController | null>(null);
  const source = useRef<HTMLElement>(null);

  const loadDocuments = useCallback(() => api<{ documents: DocumentSummary[] }>("/documents").then((r) => setDocuments(r.documents)), []);
  const loadConversations = useCallback(
    () => api<{ conversations: ConversationSummary[] }>("/conversations").then((r) => setConversations(r.conversations)),
    [],
  );

  useEffect(() => {
    api<{ user: { id: string } } | null>("/auth/get-session").then((s) => {
      if (!s) router.replace("/sign-in");
      else {
        setSignedIn(true);
        loadDocuments();
        loadConversations();
      }
    });
  }, [loadDocuments, loadConversations, router]);

  // Poll while anything is still being read; stop once every version is ready or failed.
  const reading = documents.some((d) => d.version.status !== "ready" && d.version.status !== "failed");
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(loadDocuments, 2000);
    return () => clearInterval(t);
  }, [reading, loadDocuments]);

  async function open(conversationId: string | null) {
    abort.current?.abort();
    setLive(null);
    setActive(conversationId);
    setMessages(conversationId ? (await api<{ messages: Message[] }>(`/conversations/${conversationId}`)).messages : []);
  }

  async function onAsk(question: string) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const next: Live = { question, step: STEPS.searching!, parts: [], passages: null, dropped: 0, error: null };
    setLive(next);
    const update = (change: Partial<Live>) => setLive((l) => (l ? { ...l, ...change } : l));
    try {
      const id = active ?? (await postJson<{ conversation: { id: string } }>("/conversations")).conversation.id;
      if (!active) setActive(id);
      const parts: Live["parts"] = [];
      for await (const e of ask(id, question, controller.signal)) {
        if (e.event === "status") update({ step: STEPS[e.data.step] ?? "" });
        else if (e.event === "sentence" || e.event === "conflict") {
          parts.push({ type: e.event, ...e.data });
          update({ parts: [...parts] });
        } else if (e.event === "not_found") update({ passages: e.data.passages });
        else if (e.event === "error") update({ error: e.data.message });
        else if (e.event === "done") {
          setMessages((await api<{ messages: Message[] }>(`/conversations/${id}`)).messages);
          setLive(null);
          loadConversations();
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      update({ error: err instanceof ApiError ? err.message : "The answer was cut off. Check your connection and ask again." });
    }
  }

  async function signOut() {
    await postJson("/auth/sign-out");
    router.replace("/sign-in");
  }

  if (!signedIn) return null;

  return (
    // Narrow screens stack the three columns and scroll as one page; wide screens scroll each.
    <div className="flex flex-col lg:grid lg:h-dvh lg:grid-cols-[17rem_minmax(0,1fr)_minmax(0,34rem)]">
      <aside className="flex min-h-0 flex-col gap-8 overflow-y-auto border-b border-rule px-5 py-6 lg:border-r lg:border-b-0">
        <div className="flex items-baseline justify-between">
          <p className="font-serif text-xl font-semibold">What I Know</p>
          <button type="button" onClick={signOut} className="text-sm text-ink-soft hover:text-ink hover:underline">
            Sign out
          </button>
        </div>
        <Library
          documents={documents}
          selected={panel?.kind === "document" ? panel.documentId : null}
          onOpen={(documentId) => setPanel({ kind: "document", documentId })}
          onUploaded={loadDocuments}
        />
        <nav aria-label="Conversations" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Conversations</h2>
            <button type="button" onClick={() => open(null)} className="text-sm font-semibold text-link hover:underline">
              New
            </button>
          </div>
          <ul className="flex flex-col">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={active === c.id ? "true" : undefined}
                  className="w-full truncate border-l-2 border-transparent py-1.5 pl-3 text-left text-sm aria-[current]:border-ink aria-[current]:bg-sheet hover:bg-sheet"
                >
                  {c.title ?? "New conversation"}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main className="h-[85dvh] min-h-0 lg:h-auto">
        <Conversation
          messages={messages}
          live={live}
          hasDocuments={documents.some((d) => d.version.status === "ready" || d.version.isCurrent)}
          onAsk={onAsk}
          onOpenCitation={(citation: Citation) => {
            setPanel({ kind: "source", citation });
            // Stacked layout: the source is below the conversation, so bring it into view.
            if (!matchMedia("(min-width: 64rem)").matches) source.current?.scrollIntoView({ block: "start" });
          }}
        />
      </main>

      <aside ref={source} aria-label="Source" className="min-h-0 overflow-y-auto border-t border-rule bg-sheet px-6 py-6 lg:border-t-0 lg:border-l">
        <SourcePanel panel={panel} onAsk={onAsk} />
      </aside>
    </div>
  );
}
