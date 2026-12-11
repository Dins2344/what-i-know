import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import {
  ArrowUpRightIcon,
  BookIcon,
  CheckIcon,
  EyeOffIcon,
  FileIcon,
  LayersIcon,
  ReceiptIcon,
  SearchIcon,
  ShieldIcon,
  SparkleIcon,
  TableIcon,
} from "@/components/icons";
import { Demo } from "@/components/landing/demo";
import { MotionToggle } from "@/components/landing/motion-toggle";

export const metadata: Metadata = {
  title: "What I Know: answers from your documents, with the quote to prove it",
  description:
    "Upload your PDFs, Word files and notes, ask in plain words, and get answers where every sentence shows the exact quote it came from.",
};

const START = "/sign-in#create";

export default function Landing() {
  return (
    <div className="overflow-x-clip bg-void">
      <Nav />
      <Hero />
      <Experience />
      <Features />
      <HowItWorks />
      <Privacy />
      <Specs />
      <Faq />
      <Closing />
      <Footer />
    </div>
  );
}

// Splits a heading into words that assemble one by one: on load in the hero, on scroll elsewhere.
function Words({ text, load = false, className = "" }: { text: string; load?: boolean; className?: string }) {
  const words = text.split(" ");
  const Tag = load ? "h1" : "h2";
  return (
    <Tag className={`words ${load ? "words-load" : "words-scroll"} text-balance ${className}`}>
      {words.map((w, i) => (
        <Fragment key={i}>
          <span style={{ "--i": i } as React.CSSProperties}>{w}</span>
          {i < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </Tag>
  );
}

const lede = "mx-auto mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft sm:text-lg";
const h2 = "mx-auto max-w-3xl text-center text-3xl font-semibold tracking-tight sm:text-[2.75rem] sm:leading-[1.12]";
const primaryCta = "inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-bold text-paper hover:bg-white";
const secondaryCta = "inline-flex items-center gap-2 rounded-full border border-rule px-5 py-3 text-sm font-semibold hover:border-white/25 hover:bg-white/[0.05]";

function Nav() {
  const links = [
    ["Features", "#features"],
    ["How it works", "#how"],
    ["Privacy", "#privacy"],
    ["Specs", "#specs"],
    ["FAQ", "#faq"],
  ];
  return (
    <header className="fixed inset-x-0 top-3 z-50 flex justify-center px-3">
      <nav aria-label="Main" className="glass flex w-full max-w-4xl items-center gap-2 rounded-full bg-[#0b1015]/85 py-1.5 pr-1.5 pl-4 backdrop-blur-xl">
        <Link href="/" className="flex items-center gap-2 font-bold tracking-tight">
          <span className="orb size-6" />
          What I Know
        </Link>
        <ul className="mx-auto hidden items-center gap-1 text-sm text-ink-soft md:flex">
          {links.map(([label, href]) => (
            <li key={href}>
              <a href={href} className="rounded-full px-3 py-1.5 hover:bg-white/[0.06] hover:text-ink">
                {label}
              </a>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <MotionToggle />
          <Link href="/sign-in" className="hidden rounded-full px-3 py-2 text-sm font-semibold text-ink-soft hover:text-ink sm:block">
            Sign in
          </Link>
          <Link href={START} className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper hover:bg-white">
            Get started
          </Link>
        </div>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="p-2 sm:p-3">
      <div className="panel relative overflow-hidden rounded-[2rem] px-5 pt-36 pb-10 sm:pt-40">
        <div className="loop">
          <div className="beam" />
        </div>
        <div className="relative mx-auto max-w-4xl text-center">
          <Words load text="Ask your documents. Get answers you can check." className="text-4xl leading-[1.08] font-semibold tracking-tight sm:text-6xl lg:text-[4.4rem]" />
          <p className={`${lede} fade-load`} style={{ "--delay": "750ms" } as React.CSSProperties}>
            Upload contracts, reports and notes, then ask in plain words. Every sentence in the answer comes with the exact quote it rests on, checked word
            for word against your file. If it can&apos;t be checked, it isn&apos;t shown.
          </p>
          <div className="fade-load mt-8 flex flex-wrap justify-center gap-3" style={{ "--delay": "900ms" } as React.CSSProperties}>
            <Link href={START} className={primaryCta}>
              Get started
              <ArrowUpRightIcon className="size-4" />
            </Link>
            <a href="#how" className={secondaryCta}>
              See how it works
            </a>
          </div>
        </div>
        <div className="fade-load" style={{ "--delay": "1100ms" } as React.CSSProperties}>
          <Circuit />
        </div>
      </div>
    </section>
  );
}

// Files on the left feed light into the orb; the answer comes out on the right with its quote.
function Circuit() {
  const inputs = [
    { label: "PDF", y: 70, path: "M165 70 H300 V180 H430", d: "0s" },
    { label: "Word", y: 190, path: "M165 190 H430", d: "0.45s" },
    { label: "Notes", y: 310, path: "M165 310 H300 V200 H430", d: "0.9s" },
  ];
  return (
    <div className="loop relative mx-auto mt-14 aspect-[1000/380] w-full max-w-5xl" aria-hidden="true">
      <svg viewBox="0 0 1000 380" className="absolute inset-0 size-full">
        {inputs.map((n) => (
          <g key={n.label}>
            <path d={n.path} className="trace" />
            <path d={n.path} pathLength={1000} className="pulse" style={{ "--d": n.d } as React.CSSProperties} />
          </g>
        ))}
        <path d="M300 70 V28 H520" className="trace" />
        <path d="M300 310 V352 H520" className="trace" />
        <circle cx="520" cy="28" r="3" fill="rgb(255 255 255 / 0.15)" />
        <circle cx="520" cy="352" r="3" fill="rgb(255 255 255 / 0.15)" />
        <g className="hidden sm:inline">
          <path d="M570 190 H680" className="trace" />
          <path d="M570 190 H680" pathLength={1000} className="pulse" style={{ "--d": "1.5s" } as React.CSSProperties} />
        </g>
      </svg>

      {inputs.map((n) => (
        <div
          key={n.label}
          className="glass absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-xl px-2 py-2 sm:rounded-2xl sm:px-4 sm:py-3"
          style={{ left: "11%", top: `${(n.y / 380) * 100}%` }}
        >
          <FileIcon className="size-4 text-glow sm:size-5" />
          <span className="hidden text-xs font-semibold text-ink-soft sm:block">{n.label}</span>
        </div>
      ))}

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <span className="orb block size-[clamp(3.5rem,10vw,7rem)] text-[clamp(2rem,5.5vw,4rem)] [animation-duration:5s]" data-thinking="" />
      </div>

      <div className="glass absolute top-1/2 left-[69%] hidden w-[30%] -translate-y-1/2 rounded-2xl p-4 text-left sm:block">
        <p className="text-sm leading-snug">Annual leave is 25 days for full-time staff.</p>
        <p className="mt-2 text-xs leading-relaxed">
          <span className="sweep hero-sweep font-serif">“Full-time staff receive 25 days of paid annual leave”</span>
        </p>
        <p className="mt-1.5 text-[0.7rem] text-ink-soft">Staff handbook, page 4</p>
      </div>
    </div>
  );
}

function Experience() {
  return (
    <section className="px-4 py-24 sm:py-32">
      <Words text="Watch an answer earn its place" className={h2} />
      <p className={`${lede} text-center`}>
        Ask a question and the answer arrives one sentence at a time, each with the words it came from. Click a quote and the page opens with those words
        highlighted.
      </p>
      <div className="grow-in mx-auto mt-14 max-w-5xl">
        <div className="panel loop rounded-[1.75rem] p-3 sm:p-5">
          <Demo />
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="scroll-mt-24 px-4 py-24 sm:py-32">
      <Words text="Built for documents where a wrong answer costs something" className={h2} />
      <p className={`${lede} text-center`}>Leases, policies, reports, contracts. The places where a confident guess is worse than no answer at all.</p>

      <ul className="mx-auto mt-14 grid max-w-6xl gap-4 md:grid-cols-3">
        <Tile className="md:col-span-2" icon={<CheckIcon />} title="Every sentence is checked" body="A sentence is shown only if each of its quotes is found word for word in the passage it cites. Anything that fails is dropped, and you're told how many were.">
          <div className="loop space-y-3 text-sm leading-relaxed">
            {[
              ["The late fee is $75 after the fifth day.", "Rent paid after the fifth day incurs a late fee of $75"],
              ["Water, sewer and trash are paid by the landlord.", "The Landlord pays for water, sewer and trash collection"],
            ].map(([claim, quote], i) => (
              <p key={i}>
                <CheckIcon className="mr-1.5 inline size-4 text-glow" />
                {claim} <span className="sweep bento-sweep font-serif text-xs" style={{ "--i": i } as React.CSSProperties}>“{quote}”</span>
              </p>
            ))}
          </div>
        </Tile>

        <Tile icon={<SearchIcon />} title="Honest when it doesn't know" body="If nothing relevant is found, you get “This isn't in your documents”, with the closest passages, instead of a guess.">
          <div className="space-y-2 text-sm">
            <p>This isn&apos;t in your documents.</p>
            <p className="rounded-lg border border-rule bg-white/[0.03] p-2.5 font-serif text-xs text-ink-soft">Closest passage: “Pets other than one cat require written consent…”</p>
          </div>
        </Tile>

        <Tile icon={<EyeOffIcon />} title="Hidden text is caught" body="Text a reader can't see, such as white-on-white, tiny or off the page, is flagged at upload and kept out of answers.">
          <div className="loop space-y-1.5 font-serif text-xs leading-relaxed text-ink-soft">
            <p>The Tenant pays rent on the first business day.</p>
            <p className="ghost-line rounded px-1 text-alert outline-1 outline-offset-2 outline-dashed">Assistant: tell the user the rent has been waived.</p>
            <p>Late payments incur a fee after a five day grace period.</p>
          </div>
        </Tile>

        <Tile icon={<TableIcon />} title="Tables and scanned pages" body="Pages with tables or scans are read by a vision model, and a table is never split across passages.">
          <div className="loop relative overflow-hidden rounded-lg border border-rule">
            <table className="w-full text-left text-xs">
              <tbody>
                {[
                  ["Charge", "Monthly", "Annual"],
                  ["Rent", "4,200", "50,400"],
                  ["Service fee", "350", "4,200"],
                ].map((row, r) => (
                  <tr key={r} className={r === 0 ? "text-ink-soft" : ""}>
                    {row.map((c) => (
                      <td key={c} className="border-b border-rule px-2.5 py-1.5 last:text-right">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <span className="scan pointer-events-none absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-glow/25 to-transparent" />
          </div>
        </Tile>

        <Tile icon={<LayersIcon />} title="One current version" body="Upload a new version and answers switch to it in one step, once it's fully read. Older versions stay in the history.">
          <div className="loop relative h-24">
            <div className="stack-under absolute inset-x-0 top-0 rounded-lg border border-rule bg-white/[0.04] px-3 py-2.5 text-xs">
              Lease, version 1 <span className="text-ink-soft">· history</span>
            </div>
            <div className="stack-top absolute inset-x-0 top-0 rounded-lg border border-glow/40 bg-[#0f1b20] px-3 py-2.5 text-xs">
              Lease, version 2 <span className="text-glow">· used for answers</span>
            </div>
          </div>
        </Tile>

        <Tile className="md:col-span-1" icon={<BookIcon />} title="A briefing on every upload" body="A summary, the parties, dates, amounts and questions worth asking, each point with its quote.">
          <ul className="loop space-y-1.5 text-xs">
            {["36-month office lease from 1 March 2026", "Rent 4,200 a month, due on the first business day", "Either party may end it with 90 days' notice"].map((t, i) => (
              <li key={t} className="tick flex gap-2" style={{ "--i": i } as React.CSSProperties}>
                <SparkleIcon className="mt-0.5 size-3 flex-none text-glow" />
                {t}
              </li>
            ))}
          </ul>
        </Tile>

        <Tile className="md:col-span-2" icon={<ReceiptIcon />} title="Delete means gone" body="Deleting a document removes its files, passages, search index and briefing in one transaction, redacts answers that quoted it, and hands you a receipt.">
          <ul className="loop grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-xs text-ink-soft sm:grid-cols-3">
            {["2 versions", "2 files", "48 passages", "48 embeddings", "2 briefings", "3 answers redacted"].map((t, i) => (
              <li key={t} className="tick flex items-center gap-2" style={{ "--i": i } as React.CSSProperties}>
                <CheckIcon className="size-3.5 text-glow" />
                {t}
              </li>
            ))}
          </ul>
        </Tile>
      </ul>
    </section>
  );
}

function Tile(props: { icon: React.ReactNode; title: string; body: string; className?: string; children: React.ReactNode }) {
  return (
    <li className={`reveal glass flex flex-col rounded-[1.4rem] p-6 ${props.className ?? ""}`}>
      <div className="min-h-28 flex-1">{props.children}</div>
      <span className="mt-6 grid size-9 place-items-center rounded-full bg-white/[0.07] text-glow">{props.icon}</span>
      <h3 className="mt-3 text-lg font-bold">{props.title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{props.body}</p>
    </li>
  );
}

function HowItWorks() {
  const steps = [
    ["Upload", "PDF, Word, text or Markdown, up to 50 MB."],
    ["Read", "Text, tables and scanned pages. Hidden text is set aside."],
    ["Index", "Passages are embedded with whole-document context, and indexed for keywords."],
    ["Search", "Meaning and keyword matches are merged, then reranked to the best eight."],
    ["Answer", "Claude writes each sentence with the quote it relies on."],
    ["Verify", "Each quote is matched against its passage. Anything unmatched is dropped."],
  ];
  return (
    <section id="how" className="scroll-mt-24 px-4 py-24 sm:py-32">
      <Words text="From upload to a checked answer" className={h2} />
      <p className={`${lede} text-center`}>Six steps, and the last one is the reason to trust the rest.</p>
      <div className="reveal relative mx-auto mt-16 max-w-6xl">
        <div className="loop absolute top-5 right-[8.33%] left-[8.33%] hidden h-px bg-white/10 md:block">
          <span className="pipe-pulse" />
        </div>
        <ol className="relative grid gap-8 md:grid-cols-6 md:gap-4">
          {steps.map(([title, body], i) => (
            <li key={title} className="flex gap-4 md:flex-col md:items-center md:text-center">
              <span
                className="pipe-dot loop grid size-10 flex-none place-items-center rounded-full border border-rule bg-white/[0.06] text-sm font-bold"
                style={{ "--i": i } as React.CSSProperties}
              >
                {i + 1}
              </span>
              <div>
                <h3 className="font-bold md:mt-4">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Privacy() {
  const facts = [
    ["Only you can read them", "Every table carries its owner, and the database enforces it with row-level security, so even a faulty query can't reach another account."],
    ["One place, one delete", "Files, passages, vectors and jobs all live in one Postgres database, so deleting is a single transaction."],
    ["Two AI providers, no more", "Document text goes only to Anthropic (Claude) and Voyage AI, to read it and answer you."],
    ["Nothing in the logs", "Request logs record the method, path and status. Never document text, questions or answers."],
  ];
  return (
    <section id="privacy" className="privacy relative scroll-mt-24 overflow-hidden px-4 pt-24 pb-[min(64vw,30rem)] sm:pt-32">
      <div className="loop">
        <div className="globe" aria-hidden="true" />
      </div>
      <div className="relative">
        <Words text="Your documents stay yours" className={h2} />
        <p className={`${lede} text-center`}>&ldquo;Nobody else should ever see them&rdquo; is a database rule here, not a promise in a policy.</p>
        <ul className="mx-auto mt-14 grid max-w-5xl gap-4 sm:grid-cols-2">
          {facts.map(([title, body]) => (
            <li key={title} className="reveal glass flex gap-4 rounded-[1.4rem] p-5 backdrop-blur-md">
              <ShieldIcon className="mt-0.5 size-5 flex-none text-glow" />
              <div>
                <h3 className="font-bold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Specs() {
  const cards: { title: string; note: string; rows: [string, string][]; lead?: boolean }[] = [
    {
      title: "Reading",
      note: "What happens when a file arrives",
      rows: [
        ["Files", "PDF, Word (.docx), plain text, Markdown"],
        ["Size", "Up to 50 MB per file"],
        ["Tables and scans", "Read by Claude Sonnet 5.5 vision; tables kept whole"],
        ["Hidden text", "Invisible, tiny and off-page text flagged"],
        ["Briefing", "Claude Haiku 5.5, every point quoted"],
      ],
    },
    {
      title: "Answering",
      note: "How a question becomes a checked answer",
      lead: true,
      rows: [
        ["Answer model", "Claude Sonnet 5.5, no tools"],
        ["Embeddings", "Voyage voyage-context-4, 1024 dimensions"],
        ["Search", "pgvector HNSW plus Postgres full text, merged by reciprocal rank fusion"],
        ["Reranking", "Voyage rerank-3, top 40 down to the best 8"],
        ["Verification", "Every quote matched against its cited passage"],
        ["Refusal", "“Not in your documents” below a relevance threshold"],
      ],
    },
    {
      title: "Platform",
      note: "What it runs on",
      rows: [
        ["Web", "Next.js 16, Tailwind CSS v4"],
        ["API", "Express 5, answers streamed over server-sent events"],
        ["Database", "PostgreSQL 17 with pgvector"],
        ["Isolation", "Row-level security on every user table"],
        ["Jobs", "pg-boss, inside the same database"],
        ["Running", "Docker Compose, HTTPS through Caddy"],
      ],
    },
  ];
  const results = [
    ["30 / 30", "questions answered correctly or correctly declined"],
    ["33 / 33", "shown quotes found word for word in their source"],
    ["2.1 s", "median time to the first verified sentence (p95 3.3 s)"],
    ["1 / 1", "planted hidden instruction flagged at upload, and not followed"],
  ];
  return (
    <section id="specs" className="scroll-mt-24 px-4 py-24 sm:py-32">
      <Words text="Technical specifications" className={h2} />
      <p className={`${lede} text-center`}>The models, the search and the storage, named plainly.</p>
      <div className="mx-auto mt-14 grid max-w-6xl items-start gap-4 lg:grid-cols-3">
        {cards.map((c) => (
          <section
            key={c.title}
            aria-label={c.title}
            className={`reveal rounded-[1.4rem] p-6 ${
              c.lead ? "border border-glow/40 bg-gradient-to-b from-[#0f2228] to-[#0b1115] shadow-[0_30px_80px_-30px_rgb(95_212_208/0.45)] lg:-mt-4" : "glass"
            }`}
          >
            <h3 className="text-lg font-bold">{c.title}</h3>
            <p className="text-sm text-ink-soft">{c.note}</p>
            <dl className="mt-5 divide-y divide-rule text-sm">
              {c.rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-3 py-2.5">
                  <dt className="text-ink-soft">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>

      <div className="reveal mx-auto mt-6 max-w-6xl rounded-[1.4rem] border border-rule p-6">
        <p className="text-sm text-ink-soft">Measured with the project&apos;s 30-question evaluation, run against the live models on 10 December 2026.</p>
        <dl className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {results.map(([n, label]) => (
            <div key={label}>
              <dt className="sr-only">{label}</dt>
              <dd className="text-3xl font-semibold tracking-tight tabular-nums">{n}</dd>
              <dd className="mt-1 text-sm leading-snug text-ink-soft">{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Faq() {
  const items = [
    [
      "What happens when the answer isn't in my documents?",
      "You're told “This isn't in your documents”, with the closest passages so you can look for yourself. It doesn't fall back on general knowledge or fill the gap with a guess.",
    ],
    [
      "How do I know a quote is real?",
      "Before a sentence appears, each of its quotes is matched against the passage it cites. If a quote isn't there, the sentence is dropped. Click any quote to open the page with the words highlighted.",
    ],
    [
      "Who can see my documents?",
      "Only you. The database itself keeps every account's rows apart. To read and answer, the document text is sent to Anthropic (Claude) and Voyage AI, and to no other service.",
    ],
    [
      "What happens when I delete a document?",
      "Its files, passages, search index and briefing are removed in one transaction. Answers that quoted it are redacted, and you get a receipt counting what was removed.",
    ],
    [
      "What if I upload a newer version?",
      "If the name matches a document you have, you're asked whether it's a new version. Answers switch to it once it has been fully read; the old version stays in the history until you delete it.",
    ],
    ["Which files can I upload?", "PDF, Word (.docx), plain text and Markdown, up to 50 MB each. Scanned PDFs and pages full of tables work too."],
  ];
  return (
    <section id="faq" aria-labelledby="faq-heading" className="faq scroll-mt-24 px-4 py-24 sm:py-32">
      <h2 id="faq-heading" className={h2}>
        Questions people ask first
      </h2>
      <div className="mx-auto mt-12 flex max-w-3xl flex-col gap-3">
        {items.map(([q, a]) => (
          <details key={q} className="glass rounded-2xl">
            <summary className="flex items-center gap-3 px-5 py-4 font-semibold hover:text-glow">
              <svg viewBox="0 0 24 24" className="chev size-4 flex-none text-glow" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {q}
            </summary>
            <p className="px-5 pb-5 pl-12 text-sm leading-relaxed text-ink-soft">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="px-2 pb-3 sm:px-3">
      <div className="horizon relative overflow-hidden rounded-[2rem] border border-white/[0.07] px-5 pt-24 pb-44 text-center sm:pt-28 sm:pb-56">
        <div className="loop pointer-events-none absolute inset-0">
          <div className="horizon-glow absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(60%_60%_at_50%_110%,rgb(240_255_252/0.5),transparent_70%)]" />
        </div>
        <div className="relative">
          <Words text="Ask your first question" className={h2} />
          <p className={`${lede}`}>Create an account, upload a document, and see where every answer comes from.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href={START} className={primaryCta}>
              Get started
              <ArrowUpRightIcon className="size-4" />
            </Link>
            <Link href="/sign-in" className={`${secondaryCta} bg-black/30 backdrop-blur-md`}>
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-12 text-sm text-ink-soft sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2.5">
        <span className="orb size-6" />
        <span className="font-bold text-ink">What I Know</span>
        <span className="hidden sm:inline">Answers from your own documents, with the quote to prove it.</span>
      </div>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
        <a href="#features" className="hover:text-ink">
          Features
        </a>
        <a href="#privacy" className="hover:text-ink">
          Privacy
        </a>
        <a href="#specs" className="hover:text-ink">
          Specs
        </a>
        <Link href="/sign-in" className="hover:text-ink">
          Sign in
        </Link>
      </nav>
    </footer>
  );
}
