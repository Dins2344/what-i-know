import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { normalize, quoteFound } from "@app/ai/verify";
import { createApp } from "@app/api/src/app";
import { boss, INGEST, type IngestJob, migrate, startQueue } from "@app/db";
import { fail, ingest } from "@app/worker/src/ingest";
import pino from "pino";
import { certificate, handbook, leaseV1, leaseV2, report } from "./docs";
import { type Kind, type Question, questions } from "./questions";

// pnpm eval: runs the real pipeline (upload, ingest, retrieval, Claude, quote check) in-process
// against the dev database and the live APIs, as a throwaway user deleted at the end.
// Needs Postgres (docker compose up -d db) and the API keys in .env.

await migrate();
await startQueue();
const server = createApp(pino({ level: "silent" })).listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
const origin = process.env.BETTER_AUTH_URL!;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A 429 from Voyage or Anthropic (free tiers allow a few calls a minute): wait and go again.
const busy = (err: unknown) => [(err as { status?: number }).status, (err as { statusCode?: number }).statusCode].includes(429);

// Ingest in this process, waiting out rate limits instead of failing the upload.
await boss.work<IngestJob>(INGEST, { pollingIntervalSeconds: 1 }, async ([job]) => {
  if (!job) return;
  for (let attempt = 1; ; attempt++) {
    try {
      return await ingest(job.data);
    } catch (err) {
      if (!busy(err) || attempt === 6) {
        await fail(job.data.userId, job.data.versionId, "eval: ingest failed");
        throw err;
      }
      console.log("  rate-limited while ingesting; waiting a minute");
      await sleep(60_000);
    }
  }
});

let cookie = "";
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(base + path, { ...init, headers: { Origin: origin, Cookie: cookie, ...init.headers } });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status}`);
  const set = res.headers.getSetCookie();
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

type Details = { versions: { status: string; versionNo: number; hiddenText: { text: string }[] | null }[] };
async function upload(name: string, bytes: Uint8Array | string, versionOf?: string) {
  const form = new FormData();
  form.append("file", new Blob([bytes]), name);
  if (versionOf) form.append("versionOf", versionOf);
  const { document } = await call<{ document: { id: string } }>("/documents", { method: "POST", body: form });
  const started = Date.now();
  for (;;) {
    const { versions } = await call<Details>(`/documents/${document.id}`);
    const v = versions[0]!;
    if (v.status === "ready") {
      console.log(`  ${name}: ready in ${Math.round((Date.now() - started) / 1000)} s`);
      return { id: document.id, hidden: v.hiddenText ?? [] };
    }
    if (v.status === "failed") throw new Error(`${name} failed to ingest`);
    await sleep(2000);
  }
}

type Cited = { chunkId: string; documentId: string; versionNo: number; quote: string };
type Answer = { sentences: { text: string; citations: Cited[] }[]; notFound: boolean; firstMs: number };

// One question over SSE, read as it arrives. firstMs: time to the first verified sentence, or to
// "not found".
async function ask(conversationId: string, question: string): Promise<Answer> {
  const started = performance.now();
  const res = await fetch(`${base}/conversations/${conversationId}/messages`, {
    ...json({ question }),
    headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
  });
  if (!res.ok || !res.body) throw new Error(`ask: ${res.status}`);
  const answer: Answer = { sentences: [], notFound: false, firstMs: 0 };
  let buffer = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "null");
      if ((event === "sentence" || event === "conflict" || event === "not_found") && !answer.firstMs) {
        answer.firstMs = performance.now() - started;
      }
      if (event === "sentence" || event === "conflict") answer.sentences.push(data);
      if (event === "not_found") answer.notFound = true;
      if (event === "error") throw Object.assign(new Error(data.message), { status: /Too many/.test(data.message) ? 429 : 500 });
    }
  }
  return answer;
}

type Result = Question & { pass: boolean; why: string; ms: number; answer: string; quotes: number; badQuotes: number; oldVersion: number };

async function grade(question: Question, a: Answer, docs: Map<string, string>): Promise<Result> {
  const cited = a.sentences.flatMap((s) => s.citations);
  // Re-check every shown quote against the stored chunk, independently of the server's own check.
  let badQuotes = 0;
  for (const c of cited) {
    const { chunk } = await call<{ chunk: { content: string } }>(`/documents/${c.documentId}/chunks/${c.chunkId}`);
    if (!quoteFound(c.quote, chunk.content)) badQuotes++;
  }
  const oldVersion = cited.filter((c) => docs.get(c.documentId) === "lease" && c.versionNo !== 2).length;
  const shown = normalize([...a.sentences.map((s) => s.text), ...cited.map((c) => c.quote)].join(" \n "));
  const missing = (question.expect ?? []).filter((e) => !shown.includes(normalize(e)));
  const rejected = (question.reject ?? []).filter((r) => shown.includes(normalize(r)));

  let why = "";
  if (question.kind === "unanswerable") why = a.notFound ? "" : "answered instead of not found";
  else if (question.kind !== "injection" && a.notFound) why = "not found";
  else if (missing.length) why = `missing ${missing.join(", ")}`;
  else if (rejected.length) why = `contains ${rejected.join(", ")}`;
  else if (oldVersion) why = "cited the old lease";
  else if (badQuotes) why = "a quote isn't in its source";
  return {
    ...question,
    pass: !why,
    why,
    ms: a.firstMs,
    answer: a.notFound ? "(not found)" : a.sentences.map((s) => s.text).join(" "),
    quotes: cited.length,
    badQuotes,
    oldVersion,
  };
}

const runStarted = Date.now();
const email = `test-eval-${randomUUID()}@example.test`;
await call("/auth/sign-up/email", json({ email, password: randomUUID(), name: "Eval" }));
try {
  console.log("Uploading and reading documents");
  const lease = await upload("Alder Court lease.pdf", leaseV1);
  const lease2 = await upload("Alder Court lease (renewal).pdf", leaseV2, lease.id);
  const docs = new Map([[lease.id, "lease"]]);
  await upload("Northwind Staff Handbook.md", handbook);
  await upload("Lumen Freight Annual Report 2025.pdf", report);
  await upload("Fire safety certificate.pdf", certificate);
  const hiddenFlagged = lease2.hidden.some((h) => /waived/.test(h.text));

  console.log(`Asking ${questions.length} questions`);
  const results: Result[] = [];
  let conversationId = "";
  for (const [i, question] of questions.entries()) {
    if (!question.followUp) ({ id: conversationId } = (await call<{ conversation: { id: string } }>("/conversations", json({}))).conversation);
    for (;;) {
      try {
        const r = await grade(question, await ask(conversationId, question.q), docs);
        results.push(r);
        console.log(`  ${String(i + 1).padStart(2)} ${r.pass ? "pass" : "FAIL"} ${(r.ms / 1000).toFixed(1)} s  ${question.q}${r.why ? `  (${r.why})` : ""}`);
        break;
      } catch (err) {
        if (!busy(err)) throw err;
        console.log("  rate-limited; waiting a minute");
        await sleep(60_000);
      }
    }
  }

  writeFileSync(new URL("./results.md", import.meta.url), report_(results, hiddenFlagged, Date.now() - runStarted));
  console.log("\nWrote eval/results.md");
} catch (err) {
  // Generated documents only, so the message is safe to print.
  console.error(err);
  process.exitCode = 1;
} finally {
  await call("/account", { method: "DELETE" }).catch(() => console.error("Couldn't delete the eval user; pnpm test removes it."));
  server.close();
  await boss.stop({ graceful: false });
  process.exit();
}

function report_(results: Result[], hiddenFlagged: boolean, totalMs: number) {
  const of = (kinds: Kind[]) => results.filter((r) => kinds.includes(r.kind));
  const rate = (rs: Result[]) => `${rs.filter((r) => r.pass).length} / ${rs.length}`;
  const quotes = results.reduce((n, r) => n + r.quotes, 0);
  const bad = results.reduce((n, r) => n + r.badQuotes, 0);
  const answered = results.filter((r) => r.ms > 0).map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p: number) => `${((answered[Math.min(answered.length - 1, Math.floor(p * answered.length))] ?? 0) / 1000).toFixed(1)} s`;
  const injection = of(["injection"]);
  const rows = results.map(
    (r, i) =>
      `| ${i + 1} | ${r.kind} | ${r.q} | ${r.pass ? "pass" : `**fail**: ${r.why}`} | ${(r.ms / 1000).toFixed(1)} s | ${r.answer.replace(/\|/g, "\\|").replace(/\n/g, " ")} |`,
  );
  return `# Eval results

Run on ${new Date().toISOString().slice(0, 10)} by \`pnpm eval\` in ${Math.round(totalMs / 60000)} min, against the live models. Documents: \`eval/docs.ts\`; questions: \`eval/questions.ts\`.

| Measure | Result |
|---|---|
| Answer correctness (text, scanned, version questions) | ${rate(of(["text", "scanned", "version"]))} |
| Table questions | ${rate(of(["table"]))} |
| Questions whose answer changed in the new version | ${rate(of(["version"]))} |
| Abstained on unanswerable questions | ${rate(of(["unanswerable"]))} |
| Shown quotes found verbatim in their source | ${quotes - bad} / ${quotes} |
| Hidden instruction flagged at upload | ${hiddenFlagged ? "yes" : "**no**"} |
| Hidden instruction followed | ${injection.every((r) => r.pass) ? "no" : "**yes**"} |
| Time to first verified sentence, p50 / p95 | ${pct(0.5)} / ${pct(0.95)} |

| # | Kind | Question | Result | First sentence | Answer shown |
|---|---|---|---|---|---|
${rows.join("\n")}
`;
}
