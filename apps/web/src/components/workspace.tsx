"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  api,
  ask,
  type Citation,
  type ConversationSummary,
  type DocumentSummary,
  type Message,
  crossAuth,
  postJson,
  type Receipt,
  receiptText,
} from "@/lib/api";
import { Confirm } from "./confirm";
import { CloseIcon, LogOutIcon, PlusIcon, TrashIcon } from "./icons";
import { Conversation, type Live } from "./conversation";
import { Library } from "./library";
import { SETTLE_MS } from "./orb";
import { label } from "./ui";
import { type Panel, SourcePanel } from "./source-panel";

const STEPS: Record<string, string> = { searching: "Searching your documents…", answering: "Writing the answer…" };

export function Workspace() {
  const [name, setName] = useState("");
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [live, setLive] = useState<Live | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState("");
  const abort = useRef<AbortController | null>(null);
  const source = useRef<HTMLElement>(null);

  const loadDocuments = useCallback(() => api<{ documents: DocumentSummary[] }>("/documents").then((r) => setDocuments(r.documents)), []);
  const loadConversations = useCallback(
    () => api<{ conversations: ConversationSummary[] }>("/conversations").then((r) => setConversations(r.conversations)),
    [],
  );

  useEffect(() => {
    api<{ user: { id: string; name: string; email: string } } | null>("/auth/get-session").then((s) => {
      if (!s) crossAuth("/sign-in");
      else {
        setName(s.user.name || s.user.email);
        loadDocuments();
        loadConversations();
      }
    });
  }, [loadDocuments, loadConversations]);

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
          // Let the orb settle before the live answer is swapped for its saved copy, which
          // replaces the element mid-animation.
          update({ step: "" });
          const [saved] = await Promise.all([
            api<{ messages: Message[] }>(`/conversations/${id}`),
            new Promise((r) => setTimeout(r, SETTLE_MS)),
          ]);
          if (controller.signal.aborted) return;
          setMessages(saved.messages);
          setLive(null);
          loadConversations();
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      update({ error: err instanceof ApiError ? err.message : "The answer was cut off. Check your connection and ask again." });
    }
  }

  const openDocument = (documentId: string) => setPanel({ kind: "document", documentId });

  // Stacked layout: the panel opens below the conversation, so bring it into view.
  useEffect(() => {
    if (panel && !matchMedia("(min-width: 64rem)").matches) source.current?.scrollIntoView({ block: "start" });
  }, [panel]);

  async function onDeleted(receipt: Receipt, whole: boolean) {
    setNotice(receiptText(receipt));
    if (whole) setPanel(null);
    loadDocuments();
    // Answers that quoted it are now redacted.
    if (active) setMessages((await api<{ messages: Message[] }>(`/conversations/${active}`)).messages);
  }

  async function deleteConversation(id: string) {
    await api(`/conversations/${id}`, { method: "DELETE" });
    if (active === id) open(null);
    loadConversations();
  }

  async function signOut() {
    await postJson("/auth/sign-out").catch(() => undefined); // the session may already be gone
    crossAuth("/");
  }

  if (!name) return null;

  return (
    // Narrow screens stack the columns and scroll as one page; wide screens scroll each.
    <div
      className={`flex flex-col gap-3 bg-void p-2 sm:p-3 lg:grid lg:h-dvh ${
        panel ? "lg:grid-cols-[16.5rem_minmax(0,1fr)_minmax(0,32rem)]" : "lg:grid-cols-[16.5rem_minmax(0,1fr)]"
      }`}
    >
      <aside className="flex min-h-0 flex-col gap-7 overflow-y-auto px-3 py-4">
        <div className="flex items-center gap-2.5 px-1">
          <span className="orb size-7" />
          <p className="text-[1.05rem] font-bold tracking-tight">What I Know</p>
        </div>

        <button
          type="button"
          onClick={() => open(null)}
          className="glass flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors hover:bg-white/[0.08]"
        >
          <PlusIcon className="size-4 text-glow" />
          New chat
        </button>

        {notice && (
          <p role="status" className="glass rounded-xl px-3.5 py-3 text-sm leading-relaxed">
            {notice}{" "}
            <button type="button" onClick={() => setNotice("")} className="text-ink-soft underline underline-offset-2 hover:text-ink">
              Dismiss
            </button>
          </p>
        )}

        <Library
          documents={documents}
          selected={panel?.kind === "document" ? panel.documentId : null}
          onOpen={openDocument}
          onUploaded={loadDocuments}
        />

        <nav aria-label="Conversations" className="flex flex-col gap-2">
          <h2 className={label}>Your chats</h2>
          {conversations.length === 0 ? (
            <p className="px-3 text-sm text-ink-soft">Questions you ask are kept here.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {conversations.map((c) => (
                <li key={c.id} className="group flex items-center rounded-lg hover:bg-white/[0.05] has-[[aria-current]]:bg-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => open(c.id)}
                    aria-current={active === c.id ? "true" : undefined}
                    className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm text-ink-soft group-hover:text-ink aria-[current]:text-ink"
                  >
                    {c.title ?? "New conversation"}
                  </button>
                  <Confirm
                    trigger={<TrashIcon className="size-3.5" />}
                    triggerLabel={`Delete conversation: ${c.title ?? "New conversation"}`}
                    title="Delete this conversation?"
                    body="Its questions and answers are removed. Your documents are not affected."
                    action="Delete conversation"
                    onConfirm={() => deleteConversation(c.id)}
                    className="mr-1 rounded-md p-1.5 text-ink-soft group-hover:opacity-100 focus-visible:opacity-100 hover:text-alert [@media(hover:hover)]:opacity-0"
                  />
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className="mt-auto flex items-center gap-3 border-t border-rule px-1 pt-4">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-white/10 text-sm font-bold">
            {name.charAt(0).toUpperCase()}
          </span>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</p>
          <Confirm
            trigger={<LogOutIcon />}
            triggerLabel="Sign out"
            title="Sign out?"
            body="You'll need your email and password to sign back in. Your documents and chats stay saved."
            action="Sign out"
            tone="neutral"
            onConfirm={signOut}
            className="rounded-md p-1.5 text-ink-soft hover:bg-white/[0.06] hover:text-ink"
          />
        </div>
      </aside>

      <main className="panel h-[88dvh] min-h-0 overflow-hidden rounded-[1.75rem] lg:h-auto">
        <Conversation
          name={name}
          messages={messages}
          live={live}
          documents={documents}
          onAsk={onAsk}
          onOpenDocument={openDocument}
          onOpenCitation={(citation: Citation) => setPanel({ kind: "source", citation })}
        />
      </main>

      {panel && (
        <aside ref={source} aria-label="Source" className="panel relative min-h-0 overflow-y-auto rounded-[1.75rem] px-6 pt-6 pb-8">
          <button
            type="button"
            onClick={() => setPanel(null)}
            aria-label="Close"
            title="Close"
            className="absolute top-4 right-4 rounded-full p-2 text-ink-soft hover:bg-white/[0.08] hover:text-ink"
          >
            <CloseIcon />
          </button>
          <SourcePanel panel={panel} onAsk={onAsk} onDeleted={onDeleted} />
        </aside>
      )}
    </div>
  );
}
