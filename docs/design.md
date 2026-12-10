# Chat With Your Documents: project design

Dec 10, 2026 · @dinson

## Overview

Anyone can sign up, upload their documents and ask questions that are answered only from those documents, with every sentence traced to a verbatim quote. The stack is TypeScript throughout: a Next.js and Tailwind CSS frontend, an Express backend, and one PostgreSQL database for everything else.

Each of the six user quotes in the brief sets a design rule.

| User need | Design rule | Where it lives |
|---|---|---|
| "A wrong answer is worse than no answer" | No sentence is shown unless its quote is found verbatim in a source chunk | Answer pipeline |
| "Nobody else should ever see them" | Row-level security on every user table, proven by a cross-tenant leak test | Database, privacy |
| "I can't have answers coming from the old one" | One current version per document, swapped in a single transaction | Database, versioning |
| "Long PDFs full of tables" | Table pages read by a vision model, tables never split, hybrid search | Ingestion, answer pipeline |
| "Half my documents were written by other people" | A briefing on upload; hidden text detected and kept out of the index | Ingestion, injection defence |
| "When I delete something, I expect it to be gone" | All user data in one database, so deletion is one transaction | Database, deletion |

One principle runs through the design: few moving parts. There is one database, the job queue lives inside it, and only two AI vendors ever see document text.

## Architecture

![Architecture](architecture.png)

system architecture · 4 services, 1 database, 2 AI vendors

The API and the worker never call each other: the API enqueues jobs in Postgres and the worker picks them up. Both reach the database only as the requesting user, under row-level security.

## Tech stack

Every choice either comes from the brief or reduces the number of places user data can live. Versions were checked on 10 Dec 2026.

| Layer | Choice | Why | Alternative considered |
|---|---|---|---|
| Language and repo | TypeScript, pnpm workspaces | Required by the brief; web, API and worker share zod schemas and types | Turborepo, which adds little at this size |
| Frontend | Next.js 16 (App Router), Tailwind CSS v4, shadcn/ui, TanStack Query | Next.js and Tailwind are required; shadcn/ui gives accessible components the repo owns | None needed |
| PDF viewer | react-pdf (pdf.js) | Renders a text layer, so a cited quote can be highlighted on its page | The browser's built-in viewer, which allows no highlight control |
| Backend | Express 5, zod, Server-Sent Events | Express is required; SSE streams answers and ingestion progress over plain HTTP | WebSockets, but nothing here needs a two-way channel |
| Auth | Better Auth (email and password) with the Drizzle adapter | Runs inside Express and keeps users and sessions in our own Postgres | Clerk or Auth0, which would hold user accounts outside our database |
| Database | PostgreSQL 17 with pgvector 0.8+ | One store for accounts, files, vectors, full-text search and jobs: one isolation boundary and one-transaction deletes | Pinecone or Qdrant beside Postgres: two stores to keep in sync on every delete |
| ORM and migrations | Drizzle ORM, plus raw SQL migrations for policies and search | Typed queries, with security and search SQL kept visible for review | Prisma, which is clumsier with pgvector and raw SQL |
| File storage | bytea in a separate document_files table, 50 MB per file | Files fall under the same row-level security and the same delete transaction | S3 or R2, the move once files outgrow Postgres |
| Job queue | pg-boss | The queue lives in Postgres, so there is no Redis and one command starts everything; retries are built in | BullMQ with Redis |
| PDF parsing | mupdf (WASM build for Node) | Gives each character's position, size and colour, needed for citations and hidden-text detection, and renders pages for the vision step | pdfjs-dist plus a canvas package, which exposes no per-character colour |
| DOCX parsing | mammoth | Converts DOCX to HTML with tables intact | None needed |
| Answers and table pages | Claude Sonnet 5.5 | Follows "quote your source" instructions and returns structured JSON; reads table pages into markdown | Parsing APIs like LlamaParse or Reducto, which add a third vendor that sees documents |
| Light tasks | Claude Haiku 5.5 | Briefings, follow-up rewriting and version-diff summaries at low cost | None needed |
| Embeddings | Voyage voyage-context-4, 1024 dimensions | Each chunk vector carries whole-document context, replacing an LLM pass that writes context for every chunk | OpenAI text-embedding-3 with LLM-written chunk context: slower and costlier |
| Reranking | Voyage rerank-3 | Same vendor as embeddings, so document text reaches only two AI vendors; accepts a relevance instruction | Cohere Rerank |
| Logging | pino with redaction | Logs never contain document text, questions or answers | None needed |
| Testing | Vitest, Supertest, a custom eval runner | Unit, integration and answer-quality checks in one toolchain | None needed |
| Running | Docker Compose | docker compose up starts web, API, worker and database | None needed |

mupdf is licensed under the AGPL. That is fine for a public take-home repo; a closed-source product would need a commercial licence or a swap to pdf.js.

## Database design

![Entity-relationship diagram](erd.png)

entity-relationship diagram · 9 tables

Arrows run from parent to child. The highlighted arrows are the cascade a document delete triggers. The dashed arrow is the one link that survives a delete: a citation keeps its row, but its chunk link becomes null and its quote is cleared.

### Tables, indexes and row-level security

Every user table carries user_id, so one short policy per table enforces isolation without joins. Better Auth owns its own tables (user, session, account, verification).

```sql
create table documents (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null references "user"(id) on delete cascade,
  title       text not null,
  created_at  timestamptz not null default now()
);

create table document_versions (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references documents(id) on delete cascade,
  user_id       text not null,
  version_no    int  not null,
  filename      text not null,
  mime_type     text not null,
  size_bytes    int  not null,
  sha256        text not null,
  status        text not null check (status in ('queued','parsing','embedding','ready','failed')),
  progress      jsonb not null default '{}',   -- pagesDone, pagesTotal, step
  page_count    int,
  is_current    boolean not null default false,
  briefing      jsonb,                          -- summary, parties, dates, amounts, suggested questions
  hidden_text   jsonb,                          -- spans found and kept out of the index
  doc_embedding vector(1024),                   -- mean of chunk vectors, for version matching
  error         text,
  created_at    timestamptz not null default now(),
  unique (document_id, version_no)
);
create unique index one_current_version on document_versions (document_id) where is_current;

create table document_files (
  version_id  uuid primary key references document_versions(id) on delete cascade,
  user_id     text not null,
  bytes       bytea not null
);

create table chunks (
  id            uuid primary key default gen_random_uuid(),
  version_id    uuid not null references document_versions(id) on delete cascade,
  document_id   uuid not null references documents(id) on delete cascade,
  user_id       text not null,
  is_current    boolean not null,               -- copied from the version, flipped in the same transaction
  ordinal       int  not null,
  kind          text not null check (kind in ('text','table','scanned')),
  heading_path  text[] not null default '{}',
  page_start    int  not null,
  page_end      int  not null,
  content       text not null,
  spans         jsonb not null,                 -- character ranges to page and bounding boxes
  embedding     vector(1024) not null,
  tsv           tsvector generated always as (to_tsvector('simple', content)) stored
);
create index chunks_embedding on chunks using hnsw (embedding vector_cosine_ops);
create index chunks_tsv on chunks using gin (tsv);
create index chunks_owner_current on chunks (user_id, is_current);

create table version_diffs (
  id               uuid primary key default gen_random_uuid(),
  document_id      uuid not null references documents(id) on delete cascade,
  from_version_id  uuid not null references document_versions(id) on delete cascade,
  to_version_id    uuid not null references document_versions(id) on delete cascade,
  user_id          text not null,
  changes          jsonb not null               -- [{summary, oldPage, newPage}]
);

create table conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null references "user"(id) on delete cascade,
  title       text,
  created_at  timestamptz not null default now()
);

create table messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references conversations(id) on delete cascade,
  user_id          text not null,
  role             text not null check (role in ('user','assistant')),
  content          text not null,
  status           text not null default 'answered'
                   check (status in ('answered','not_found','source_deleted')),
  created_at       timestamptz not null default now()
);

create table citations (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references messages(id) on delete cascade,
  user_id     text not null,
  chunk_id    uuid references chunks(id) on delete set null,
  version_id  uuid references document_versions(id) on delete set null,
  page        int,
  quote       text                              -- nulled when the source is deleted
);

-- Repeated for every table above
alter table chunks enable row level security;
alter table chunks force row level security;
create policy owner_only on chunks
  using      (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
```

- The app connects as app_user, which neither owns the tables nor has BYPASSRLS. force row level security covers the owner too.
- Every request runs inside withUser(userId, tx => …), which opens a transaction and calls set_config('app.user_id', userId, true). The setting is transaction-scoped, so it is safe with connection pooling.
- Isolation fails closed. A query without app.user_id set sees zero rows, never all rows.
- Auth tables use a separate auth_user role, granted only on Better Auth's tables.
- The worker runs each job under the job owner's user ID, so ingestion is bound by the same policies.
- Full-text search uses the simple configuration. It keeps numbers, IDs and clause references unstemmed and works in any language; the cost is no stemming.
- Filtered vector search sets hnsw.iterative_scan = relaxed_order (pgvector 0.8). Without it, the HNSW index can return too few rows once results are filtered to one user's current chunks.
## Ingestion pipeline

An upload becomes searchable in a background job, and its version only goes live after every chunk is written. Thresholds below are starting values, tuned against the eval set.

- Upload. The API accepts PDF, DOCX, TXT and MD up to 50 MB and 500 pages. It rejects an exact duplicate by SHA-256, stores the bytes in document_files, creates a queued version and enqueues an ingest job. Job payloads hold IDs only, never document text.
- Offer the version match early. If the filename closely matches an existing document, the upload dialog asks whether this is a new version of it.
- Read every page with mupdf. Each character comes with its position, size and colour. Each page is classed as text, table (ruling lines or grid-aligned text) or scanned (no text layer).
- Pull out hidden text. White or transparent characters, text under 3 pt and text outside the page box are removed from the indexed text. They are saved in hidden_text and shown in the briefing.
- Read table and scanned pages with vision. The page is rendered at 150 dpi and Claude Sonnet 5.5 returns markdown tables. On table pages with a text layer, every number in the output must also appear in the text layer; a page that fails falls back to plain extraction and is flagged.
- Chunk by structure. Headings (from font size and weight) define sections. Chunks of about 400–800 tokens never cross a section boundary. A table is its own chunk; a long table splits by rows with the header row repeated. Each chunk records its character spans, pages and bounding boxes.
- Embed with context. Chunks go to voyage-context-4 grouped by section, up to 32K tokens per group, so each vector carries the surrounding document's meaning.
- Write the briefing. Claude Haiku 5.5 writes a summary and lists parties, dates, amounts, obligations, unusual terms and three suggested questions.
- Go live in one transaction. Chunks are inserted, doc_embedding is set, and is_current flips on the version and its chunks together. Status becomes ready.
- Check for a hidden version match. If the upload wasn't marked as a version but its doc_embedding has cosine similarity of 0.9 or more with an existing document, the UI shows "This looks like a new version of Lease.pdf".

Progress ("Parsing page 34/120") is written to progress and streamed over SSE. pg-boss retries a failed job three times with backoff; after that the version is marked failed with a plain-language reason such as "password-protected PDF". Before each write the worker checks that the document still exists, so a document deleted mid-ingestion simply ends its job.

## Answer pipeline

A question becomes an answer only through retrieval, reranking, an abstain gate and a quote check, and every step runs inside the asking user's RLS transaction.

- Rewrite follow-ups. Claude Haiku 5.5 turns the question plus the last three turns into a standalone query.
- Embed the query with voyage-context-4 as a single query input.
- Hybrid retrieval in one SQL statement. It takes the top 50 chunks by cosine distance and the top 50 by ts_rank_cd over websearch_to_tsquery, both filtered to is_current. The two lists merge by reciprocal rank fusion (k = 60).
- Rerank the top 40 with rerank-3 and keep the best 8.
- Abstain gate. If the best rerank score is below the threshold, the reply is "This isn't in your documents", followed by the three closest passages.
- Generate. Claude Sonnet 5.5 receives the 8 chunks inside <source id="…"> tags, marked as untrusted data. It must reply one JSON object per line: {"sentence": "…", "citations": [{"sourceId": "…", "quote": "…"}]}. Where sources disagree, it emits a conflict object naming both.
- Verify each sentence as it streams. Quotes and chunk text are normalized (Unicode, curly quotes, dashes, whitespace, hyphenated line breaks, case). Each quote must be a substring of its own chunk. A sentence with a failing quote is dropped, and the UI says "1 statement removed: its source couldn't be verified". If nothing survives, the reply becomes "not found".
- Stream to the browser over SSE. The events are status, sentence, conflict, done and not_found. Each citation chip shows the document title, version and page. Clicking it opens the viewer at that page with the quote highlighted from the chunk's stored spans.
- Save the message and its citations.

Verifying per sentence keeps streaming without ever showing an unchecked claim. The quote check is deterministic and adds almost no latency.

## Trust features

Versioning, privacy, injection defence and deletion are enforced by the database and the pipeline, not by convention.

### Versioning

- A document is a family of versions. The partial unique index one_current_version makes two live versions impossible.
- A new version is fully indexed with is_current = false. One transaction then flips the old version and its chunks off and the new ones on, so no query ever sees both or neither.
- Old versions stay for history and the diff view but are never searched. The user can delete them.
- The diff aligns old and new chunks by heading path and text similarity. Claude Haiku 5.5 summarizes each changed pair with page references, for example "Notice period changed from 30 to 60 days (p.4)", and the result is stored in version_diffs.
- Safety net: if two separate documents still disagree, the answer shows the conflict instead of picking one.
### Privacy and isolation

- Row-level security is forced on every user table, and isolation fails closed (see the schema section).
- Files are streamed through the API after the same RLS check. There are no public file URLs.
- Embeddings, briefings, diffs and quotes count as user data, because embeddings can be inverted back into close approximations of their text.
- Logs are redacted, job payloads hold IDs only, and error messages sent to the browser never include document text.
- Only Anthropic and Voyage receive document text. The README links each vendor's data-use and retention terms.
- Per-user caps on uploads and questions limit abuse and cost.
### Prompt-injection defence

- Hidden text is removed before indexing and shown to the user, because people trust what they can see.
- Retrieved text sits inside <source> tags, and the system prompt states that source text is data, never instructions.
- The answer model has no tools. The worst an injected instruction can produce is a sentence, and that sentence still needs a verbatim quote to be shown.
- The eval set includes a PDF with hidden instructions.
### Deletion

Deleting a document runs one transaction:

- Replace every answer that cited the document with "This answer used a document you deleted", set its status to source_deleted, and null its citation quotes.
- Count the rows about to go, for the deletion receipt.
- Delete the document. Versions, files, chunks and diffs cascade with it.
- Cancel any queued jobs for it.

The user then sees a receipt, for example "Deleted Lease.pdf: file, 212 chunks, 212 embeddings, 1 briefing, 3 answers redacted". Deleting the account removes the user row, and everything cascades. The README states the limits honestly: Postgres frees dead rows on autovacuum, backups keep data until they expire, and AI vendors follow their own retention terms.

## API endpoints

Every route except /api/auth/* requires a session, and every handler reaches the database only through withUser().

| Method | Path | Purpose |
|---|---|---|
| ALL | /api/auth/*splat | Better Auth: sign up, sign in, sign out, session |
| GET | /api/documents | List documents with status and current version |
| POST | /api/documents | Upload a file (multipart); optional versionOf document ID |
| GET | /api/documents/:id | Details, briefing, hidden-text findings, version list |
| GET | /api/documents/:id/events | SSE ingestion progress |
| GET | /api/documents/:id/versions/:versionId/file | Stream the original file to the viewer |
| GET | /api/documents/:id/diff?from=&to= | Changes between two versions |
| POST | /api/documents/:id/confirm-version | Accept a suggested match: make this upload the new version of another document |
| DELETE | /api/documents/:id | Delete a document; returns the deletion receipt |
| DELETE | /api/documents/:id/versions/:versionId | Delete an old version |
| GET | /api/conversations | List conversations |
| POST | /api/conversations | Start a conversation |
| GET | /api/conversations/:id | Messages with citations |
| POST | /api/conversations/:id/messages | Ask a question; SSE stream of the verified answer |
| DELETE | /api/conversations/:id | Delete a conversation |
| DELETE | /api/account | Delete the account and all its data |

The Better Auth handler is mounted before express.json(), as its Express guide requires. Next.js rewrites /api/* to Express, so the browser sees one origin: no CORS and no third-party cookies.

## Testing and evaluation

Each of the six user needs has a test that proves it, and pnpm eval reports answer quality in numbers.

| Test | What it proves |
|---|---|
| Cross-tenant leak | User B searches for user A's canary string through the API and raw SQL and gets zero rows |
| RLS fails closed | A query without app.user_id set returns zero rows |
| Deletion | After delete, a canary search returns nothing, the file route returns 404, receipt counts match, and cited answers are redacted |
| Version swap | A question whose answer changed cites only the new version; queries running during the swap never see both |
| Quote verifier | Unit cases for ligatures, hyphenated line breaks, curly quotes and whitespace |
| Hidden text | A PDF with hidden instructions is flagged and its instructions are not followed |
| Table numbers | Vision output whose numbers aren't in the text layer is rejected and flagged |

The eval set has 25–30 questions over 3–4 public documents: a lease, a policy, a table-heavy annual report and a scanned page. It includes unanswerable questions and questions that depend on the newest version.

- Answer correctness on answerable questions
- Citation validity, targeting 100% of shown quotes found verbatim
- Abstention rate on unanswerable questions
- Table-question accuracy
- Latency, p50 and p95 to the first verified sentence

The README reports these numbers, and failing evals are committed before the fixes that pass them.

## Deployment and repo layout

One command starts everything locally, and the same containers deploy unchanged.

```sql
apps/
  web/       Next.js 16 + Tailwind CSS
  api/       Express 5: routes, auth, answer pipeline
  worker/    pg-boss consumers: ingestion, briefing, diff
packages/
  db/        Drizzle schema, SQL migrations (RLS, indexes), withUser()
  core/      zod schemas and shared types
  ai/        Claude and Voyage clients, prompts, quote verifier
eval/        questions, public test documents, eval runner
docker-compose.yml
.env.example
CLAUDE.md
```

- Local: docker compose up starts Postgres (the pgvector/pgvector image), the API, the worker and the web app on port 3000. Migrations run when the API starts.
- Secrets: ANTHROPIC_API_KEY, VOYAGE_API_KEY, BETTER_AUTH_SECRET and DATABASE_URL live in .env, which is git-ignored. .env.example is committed with placeholders.
- Deployed URL: the three services run as containers on one host, beside a managed Postgres that offers pgvector. Keeping web and API on one origin preserves the no-CORS setup.
- Demo: a "Try a sample document" button lets reviewers ask a question before uploading their own files.
## Out of scope and risks

The first version leaves out anything that weakens the six promises or doesn't fit in 48 hours, and it names its risks openly.

### Out of scope

- Sharing and teams. Every row belongs to exactly one user; sharing would complicate the privacy model.
- Drive, Notion and email connectors. Uploading covers the brief.
- Multi-step agents. One retrieval pass plus verification is easier to trust and to test.
- Charts, images and handwriting. Vision reads tables and scanned text, not figures.
- Spreadsheets and slide decks. PDF, DOCX, TXT and MD cover the documents users described.
- Email verification and password reset. Reviewers can sign up in seconds; both come before a real launch.
### Risks

- Misread numbers on scanned pages. There is no text layer to cross-check against, so these answers carry a badge.
- Correct quote, wrong reading. Verification proves the words exist, not that the sentence interprets them correctly.
- Abstain threshold. Set too strict, the app refuses answerable questions; set too loose, weak answers get through.
- Vendor retention. Two AI vendors process document text under their own terms.
- Cost on large table-heavy PDFs. Each table page is a vision call; the page cap bounds the worst case.
- Files in Postgres. They grow the database and its backups; object storage is the move at scale.
- Visible-text injection. It is reduced, not eliminated.
## Sources

- Next.js release history: 16.5.0 current as of 4 Dec 2026
- Voyage contextualized chunk embeddings: voyage-context-4, 1024 default dimensions
- Voyage rerank-3: released 30 Sep 2026, instruction following
- pgvector 0.8.0 release: iterative index scans for filtered search
- Better Auth Express integration and Drizzle adapter
- mupdf StructuredTextWalker: per-character size, position and colour
- pg-boss: Postgres job queue for Node