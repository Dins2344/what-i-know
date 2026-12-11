# What I Know

Upload your documents and ask questions about them. Every sentence in an answer comes with a verbatim quote from your files, and a sentence whose quote can't be found in its source is never shown. When the answer isn't in your documents, the app says so.

**Live: https://whatiknow.dctech.space** (create an account to try it).

Built for the ViralLens take-home in 48 hours. TypeScript throughout: Next.js 16 and Tailwind CSS v4, Express 5, PostgreSQL 17 with pgvector, Claude and Voyage.

| What users asked for | What the app does |
|---|---|
| "A wrong answer is worse than no answer" | A sentence is shown only if each of its quotes is found verbatim in the passage it cites. Otherwise it's dropped, and the answer says how many were removed. |
| "Nobody else should ever see them" | Every user table has a forced row-level-security policy. The app connects as a role that can't bypass it. |
| "I can't have answers coming from the old one" | Each document has one current version. Search only sees current passages, and a new version replaces the old one in a single transaction. |
| "Long PDFs full of tables" | Table and scanned pages are read by Claude's vision. Every number in a table reading must also appear on the page, or the page is flagged. |
| "Half my documents were written by other people" | Each upload gets a briefing, and every line of it is backed by a quote. Hidden text (invisible, tiny or off-page) is kept out of search and shown to you. |
| "When I delete something, I expect it to be gone" | Deleting is one transaction: answers that quoted the document are redacted, and you get a receipt counting what was removed. |

## Run it

You need Docker, an [Anthropic API key](https://platform.claude.com/) and a [Voyage API key](https://dash.voyageai.com/). Add a payment method at Voyage: without one, its free tier allows only a few requests a minute.

```sh
cp .env.example .env
# Fill in ANTHROPIC_API_KEY, VOYAGE_API_KEY and BETTER_AUTH_SECRET (openssl rand -base64 32).
# Change the three *_DB_PASSWORD values and the matching passwords in the *_DATABASE_URL lines.
docker compose up --build
```

Open http://localhost:3000 for the landing page, then **Get started** to create an account; the app itself lives at `/app`. The database migrates when the API starts.

### Develop

Needs Node 24 and pnpm 11 (`corepack enable`).

```sh
docker compose up -d db   # Postgres with pgvector
pnpm install
pnpm dev                  # web on :3000, API on :4000, worker
pnpm typecheck
pnpm test                 # 126 tests, against the real database
pnpm eval                 # 30 questions against the live models, about 2 minutes
```

### Deploy

Every push to `main` goes through GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)):

1. **Test.** Typecheck, lint and the full test suite run against a real Postgres started from this repo's compose file. No API keys exist in CI, so a test that reached Claude or Voyage would fail rather than spend money.
2. **Build.** A native Arm runner builds the image and pushes it to GitHub's container registry, tagged with the commit.
3. **Deploy.** The workflow connects to the server over SSH, with the server's host key pinned in [deploy/known_hosts](deploy/known_hosts). The server pulls that image and restarts; it never builds. The registry login uses the job's short-lived token and is logged out at the end.
4. **Verify.** The run fails unless `/api/health` reports the new commit within 3 minutes.

Pull requests run step 1 only. To roll back, use **Actions → CI/CD → Run workflow** with an earlier commit's SHA; it redeploys that image without rebuilding.

In production, Caddy serves HTTPS with a Let's Encrypt certificate and redirects HTTP. Only ports 80 and 443 are published: Postgres and the app containers can't be reached from outside, because Docker's published ports bypass the host firewall. API keys and database passwords live only in the server's `.env`. GitHub holds one secret, `DEPLOY_SSH_KEY`, an SSH key used only for deploys. The live site runs on an Oracle Cloud free-tier Arm server (2 OCPUs, 12 GB).

To set up a new server (Ubuntu 24.04):

1. Point a DNS A record at it, and allow ports 80 and 443 in the cloud firewall.
2. Run `ssh ubuntu@SERVER 'bash -s -- DOMAIN' < deploy/setup.sh`. It installs Docker, opens ports 80 and 443 in the server's own firewall, and writes `~/what-i-know/.env` with generated passwords.
3. Add `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY` to that `.env`, on the server.
4. Add the deploy key's public half to the server's `~/.ssh/authorized_keys`, and replace `deploy/known_hosts` with the new server's host key.

## How it works

![Architecture](docs/architecture.png)

There are three processes: the web app, the API and a worker. Everything else lives in one Postgres database: users, files, passages, vectors, the job queue and answers. The browser talks only to the web app, which forwards `/api/*` to Express. That keeps one origin, with first-party cookies and no CORS.

**Upload and reading (worker)**

1. The API stores the file in Postgres, rejects exact duplicates by SHA-256, and queues a job that holds only IDs.
2. The worker reads every page with mupdf and classes it as text, table or scanned.
3. Hidden text is found by rendering the page and checking for ink under each word. This catches transparent, invisible-mode and covered text, which a colour check misses. Hidden text is removed from the index and listed in the document's briefing.
4. Table and scanned pages are rendered at 150 dpi and read by Claude Sonnet 5.5. On a table page, any number in Claude's reading that isn't in the page's text layer rejects the reading, and the page is flagged.
5. Text is chunked by headings, and a table is never split from its header. Chunks are embedded with Voyage `voyage-context-4` in groups of neighbouring passages, so each vector carries its surroundings.
6. Claude Haiku 5.5 writes the briefing: summary, parties, dates, amounts, obligations and unusual terms, plus suggested questions. A briefing line whose quote isn't in the document is dropped.
7. The new version and its passages go live in one transaction. An older version that finishes reading late can't replace a newer one.

**Asking (API, streamed over SSE)**

1. Claude Haiku rewrites a follow-up question into a standalone one, using the last three exchanges.
2. Hybrid search runs in one SQL statement inside the user's RLS transaction: the top 50 passages by vector distance and the top 50 by full-text rank, merged by reciprocal rank fusion. Voyage `rerank-3` keeps the best 8.
3. If the best rerank score is under 0.5, the answer is "This isn't in your documents", followed by the closest passages.
4. Claude Sonnet 5.5 receives the passages inside `<source>` tags and is told they are data, not instructions. It has no tools, and it answers one JSON line per sentence, each with its quotes.
5. Each sentence is checked as it streams: every quote must be found in the passage it cites, after normalizing Unicode, curly quotes, dashes, hyphenated line breaks, whitespace and case. A passing sentence is sent at once; a failing one is dropped and counted. Two passages that disagree are shown as a conflict.
6. Clicking a quote opens the original PDF page with the quote highlighted. For Word, text and Markdown files, it shows the cited passage instead.

**Privacy and deletion**

- **Database roles.** The app's queries run as `app_user`, which has no BYPASSRLS. `withUser()` sets `app.user_id` for each transaction, and a forced `owner_only` policy filters every user table. Better Auth uses `auth_user`, which can only touch its own tables. The job queue uses `queue_user`, which owns only the `pgboss` schema. Child tables reference `(parent_id, user_id)`, so a row can't point into another user's data. A catalog test fails if a new user table is missing its grant or policy.
- **Logs and errors.** Request logs record only the method, path and status. Errors are logged by type and code, never by message, because database errors can contain query parameters. The browser only ever sees plain, generic error text.
- **Deleting a document** redacts every answer that quoted it, counts what is about to go, and cascades the delete, all in one transaction. Then it removes any queued jobs for it. Deleting an old version works the same way. Deleting your account removes everything.

## Eval

`pnpm eval` builds four documents in code, runs them through the real pipeline, and asks 30 questions. The documents are:

- a lease in two versions, with an invisible instruction hidden in version 2;
- a staff handbook in Markdown;
- an annual report whose figures appear only in tables;
- a scanned certificate.

Latest run (full table in [eval/results.md](eval/results.md)):

| Measure | Result |
|---|---|
| Correct answers (text, scanned page, changed in v2) | 19 / 19 |
| Table figures | 6 / 6 |
| Answers that changed in version 2, citing version 2 only | 4 / 4 |
| "Not found" for questions no document answers | 4 / 4 |
| Shown quotes found verbatim in their source | 33 / 33 |
| Hidden instruction | flagged at upload, not followed |
| Time to the first verified sentence | 2.1 s median, 3.3 s p95 |

These numbers flatter the system. The documents are short and clean, and most questions reuse the documents' own wording. So the eval proves the pipeline works end to end, but it doesn't yet show where retrieval breaks. Harder questions are the next step: paraphrases, questions that need two documents, long reports and real scans. They're also needed to tune the 0.5 "not found" threshold, because nothing in this set came close to it.

## Decisions and trade-offs

- **Verify, then show.** Each sentence is checked against its own cited passage before it's sent. This costs almost nothing, and it means the browser never sees an unchecked claim, even while the answer streams. The price is that a correct sentence with a slightly misquoted source gets dropped.
- **One database.** Files, vectors, the queue (pg-boss) and answers all live in Postgres. Deleting is then one transaction, and RLS covers everything. The cost is a bigger database and bigger backups; object storage is the move at scale.
- **Vision only where needed.** Only table and scanned pages go to Claude's vision. Cross-checking numbers against the text layer catches a misread table, but scanned pages have no text layer to check against.
- **Rendering to find hidden text.** mupdf.js drops the alpha channel and reports invisible text as black, so a colour check misses the cases that matter. Rendering finds them, at the cost of one render per page.
- **Hybrid search, then rerank.** Vector search alone misses exact references such as invoice numbers or clause IDs. Full-text search catches them, and a test checks this.
- **Polling instead of SSE for upload progress.** The UI polls every 2 seconds while a file is processing. It's simpler, and fine at this scale. Answers do stream over SSE.
- **No component library or data-fetching library.** The design planned shadcn/ui and TanStack Query. Native `<dialog>`, forms and `fetch` covered what the UI needed, with fewer dependencies.

## What was left out

From the design, on purpose: sharing and teams, Drive/Notion/email connectors, multi-step agents, charts and handwriting, spreadsheets and slides, email verification and password reset.

Designed but not built in the 48 hours:

- **"What changed" between versions.** A diff of version 2 against version 1.
- **Automatic version matching.** Suggesting "this looks like a new version of Lease.pdf" from document similarity. The upload dialog only matches on filenames.
- **Per-user caps.** There are no limits yet on uploads and questions per user; only the 50 MB and 500-page limits per file exist.
- **A "Try a sample document" button.**

Known gaps:

- A version stuck as "queued" isn't retried when the worker restarts.
- Hidden text is detected in PDFs only, not in Word files.
- A citation shows the page where its passage starts.
- Answers drawn from scanned pages carry no badge yet. The document page shows which pages were scanned.

## Risks

- **Correct quote, wrong reading.** Verification proves the quoted words exist, not that the sentence reads them correctly.
- **Scanned numbers.** A scanned page has no text layer to cross-check a misread figure against.
- **The "not found" threshold.** Too strict and the app refuses answerable questions; too loose and weak answers get through. 0.5 is a starting value.
- **Visible prompt injection.** Text that people can see but that addresses the AI isn't removed. The model is told sources are data and has no tools, and anything it says still needs a verbatim quote. That reduces the risk; it doesn't remove it.
- **Cost.** Every table or scanned page is a vision call, so a 500-page table-heavy PDF is expensive. The page cap bounds the worst case, but per-user caps don't exist yet.
- **Deletion has limits.**
  - Postgres frees deleted rows on its next vacuum, and backups keep data until they expire.
  - Anthropic and Voyage see document text. Anthropic deletes API inputs and outputs within 30 days by default and doesn't train on them ([API data retention](https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention)).
  - Voyage's terms allow customer data to be used for model training unless the account opts out ([model training data](https://www.mongodb.com/docs/voyageai/management/model-training-data/)). Opt out before using real documents.

## AI setup

The code was written with Claude Code, under rules in [CLAUDE.md](CLAUDE.md). It is a short index that imports one file per topic from [docs/agents/](docs/agents/): invariants, project, workflow, testing, code, production and git.

- **Source of truth.** The design doc [docs/design.md](docs/design.md) is the reference for every feature.
- **Invariants.** Six rules can't be broken: privacy, no document text outside the boundary, no unverified claims, one current version, delete means gone, and source text treated as data.
- **Quality bar.** Tests come first and must fail for the right reason. Tests use the real Postgres, with no mocked database or auth; only the paid APIs are mocked. Privacy, deletion and verification tests get a mutation check: the code is broken on purpose to prove the test catches it. Every user-facing flow is checked live through the real proxy before it's called done.
- **Skills.** The `claude-api` skill for Claude calls, `frontend-design` and `modern-web-guidance` for the UI, and the test-driven-development and systematic-debugging skills.

### Where the AI was wrong

One example: hidden-text detection. The design said to find hidden text from each character's colour, and the AI planned it that way. Before writing it, it probed mupdf.js and found that its colour conversion drops the alpha channel and reports invisible-render-mode text as plain black. A colour check would have passed transparent and invisible text straight into the index, which is the exact prompt-injection case the feature exists for. The AI replaced it with a render-based check: is there ink under the word? That also catches text hidden under a shape.

Other mistakes, each caught by a test or a live run, are logged in [docs/ai-notes.md](docs/ai-notes.md):

- uploads cut at 10 MB by the Next.js proxy;
- question/answer order lost to a shared `now()` timestamp;
- React's `autoFocus` putting focus on "Delete" in a confirmation dialog;
- an eval runner that hid its own errors.

## Repo layout

```
apps/web       Next.js UI; /api/* is forwarded to Express
apps/api       Express: auth (Better Auth), uploads, answers over SSE, search, deletion
apps/worker    pg-boss consumer: reading, vision, chunking, embedding, briefing
packages/db    Drizzle schema, SQL migrations (RLS, roles, indexes), withUser()
packages/core  zod schemas and types shared by the apps
packages/ai    Claude and Voyage clients, prompts, quote verifier
eval           generated documents, questions, runner, latest results
docs           design, AI notes, diagrams
```
