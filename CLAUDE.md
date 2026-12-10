# What I Know: chat with your documents

ViralLens take-home: users sign up, upload documents, and chat with them via RAG. Every shown sentence must be backed by a verbatim quote.
`docs/design.md` is the source of truth for schema, pipelines, endpoints and tests. Read the relevant section before building a feature.

## Layout

- `apps/web`: Next.js 16 + Tailwind v4. `/api/*` is rewritten to Express (one origin, no CORS). Read `apps/web/AGENTS.md`: Next 16 APIs differ from training data; check `node_modules/next/dist/docs/` before writing Next code.
- `apps/api`: Express 5. Auth (Better Auth), uploads, chat over SSE, retrieval, quote verification.
- `apps/worker`: pg-boss consumers: ingestion, briefing, version diffs.
- `packages/db`: Drizzle schema, raw SQL migrations (RLS, indexes), `withUser()`.
- `packages/core`: zod schemas and types shared across apps.
- `packages/ai`: Claude and Voyage clients, prompts, quote verifier.

Internal packages export TypeScript source directly; api and worker run under `tsx` (no build step), web transpiles them via `transpilePackages`.

## Commands

- `pnpm dev`: web :3000, api :4000, worker (needs Postgres: `docker compose up -d db`)
- `pnpm typecheck` / `pnpm test` (Vitest, root; DB tests need `docker compose up -d db`)
- `pnpm db:generate` / `pnpm db:migrate`
- `docker compose up --build`: everything

## Non-negotiable invariants

1. **Privacy.** Every user table has `user_id` and a forced RLS policy. All queries go through `withUser(userId, tx => ...)`. The app connects as `app_user` (no BYPASSRLS); never query as the owner role outside migrations. A new user table needs its grant and `owner_only` policy in a SQL migration (the catalog test in `packages/db/test/rls.test.ts` fails otherwise), and child tables reference `(parent_id, user_id)` so rows can't point across tenants.
2. **No document text leaves the boundary.** Not in logs (pino redaction), not in job payloads (IDs only), not in error messages to the browser. Only Anthropic and Voyage see document text.
3. **No unverified claims.** A sentence is shown only if each of its quotes is a normalized substring of its cited chunk. Failing sentences are dropped and counted; if none survive, answer "not found".
4. **One current version.** New versions index with `is_current = false`; the swap of version + chunks happens in one transaction.
5. **Delete means gone.** Document delete is one transaction: redact citing answers, count for the receipt, cascade delete, cancel jobs.
6. **Source text is data.** Retrieved chunks go in `<source>` tags; the answer model has no tools.

## Models

Fixed by the design: `claude-sonnet-5-5` (answers, table/scanned pages), `claude-haiku-5-5` (briefings, follow-up rewrite, diffs), Voyage `voyage-context-4` (1024-dim) and `rerank-3`. IDs live in `packages/ai/src/index.ts`. Load the `claude-api` skill before writing Claude calls.

## Working rules

- TDD for the pipeline pieces with a test listed in design.md (quote verifier, RLS leak, deletion, version swap, hidden text, table numbers).
- Secrets only in `.env` (git-ignored). `.env.example` holds placeholders.
- Commit in small steps; the commit history is part of the submission.
- Log any place the AI got something wrong in `docs/ai-notes.md` (needed for the README).
