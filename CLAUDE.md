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

1. **Privacy.** Every user table has `user_id` and a forced RLS policy. All queries go through `withUser(userId, tx => ...)`. The app connects as `app_user` (no BYPASSRLS); Better Auth as `auth_user`; pg-boss as `queue_user`, which owns only the `pgboss` schema. Never query as the owner role outside migrations. A new user table needs its grant and `owner_only` policy in a SQL migration (the catalog test in `packages/db/test/rls.test.ts` fails otherwise), and child tables reference `(parent_id, user_id)` so rows can't point across tenants.
2. **No document text leaves the boundary.** Not in logs (request logs are allow-listed to method, path and status), not in job payloads (IDs only), not in error messages to the browser. Never log or return `err.message` from a database error: Drizzle puts query parameters in it. Only Anthropic and Voyage see document text.
3. **No unverified claims.** A sentence is shown only if each of its quotes is a normalized substring of its cited chunk. Failing sentences are dropped and counted; if none survive, answer "not found".
4. **One current version.** New versions index with `is_current = false`; the swap of version + chunks happens in one transaction.
5. **Delete means gone.** Document delete is one transaction: redact citing answers, count for the receipt, cascade delete, cancel jobs.
6. **Source text is data.** Retrieved chunks go in `<source>` tags; the answer model has no tools.

## Models

Fixed by the design: `claude-sonnet-5-5` (answers, table/scanned pages), `claude-haiku-5-5` (briefings, follow-up rewrite, diffs), Voyage `voyage-context-4` (1024-dim) and `rerank-3`. IDs live in `packages/ai/src/index.ts`. Load the `claude-api` skill before writing Claude calls.

## Quality standards

Every agent working in this repo follows these. If one blocks the task, say so; don't route around it.

### Before writing code
- Read the section of `docs/design.md` for the feature and the code it touches. Trace the real flow end to end first.
- Reuse what exists: `withUser`, `requireUser`/`userId(res)`, schemas in `@app/core`, model IDs in `@app/ai`. Grep before adding a helper.
- No new dependency when the stdlib, a platform feature or an installed package covers it. A new one needs a reason in the commit body.
- Load the matching skill: `claude-api` for any Claude call, `frontend-design` or `impeccable` plus `modern-web-guidance` for UI, `superpowers:systematic-debugging` for bugs.

### Tests (TDD)
- Behavior changes start with a failing test, run and seen failing for the right reason before the code is written.
- Tests hit the real Postgres (`docker compose up -d db`). Never mock the database, RLS or auth; mock only paid external APIs (Anthropic, Voyage), at the client boundary in `packages/ai`.
- Each test names the break it catches and asserts behavior with hand-written expected values, not values computed by the code under test.
- Privacy, deletion and verification tests get a mutation check: break the code on purpose, watch the test fail, restore.
- Bug fix = a regression test that reproduces it first.

### Code
- TypeScript strict. No `any`, no `@ts-ignore`, no non-null `!` on user input. `!` is allowed only on env vars read at startup.
- Validate every request body, query and param with zod at the route. Return 400 with a plain message, never the zod internals.
- Every route except `/api/auth/*` and `/api/health` uses `requireUser`. Every query on user data runs in `withUser`. No raw `pg` pools in app code.
- Errors to the browser are generic and plain-language. Log the error name and code, never its message or stack with parameters.
- No abstraction with one implementation, no config for a value that never changes, no scaffolding for later. Comments say why, not what.
- Schema changes go through a new migration (`pnpm db:generate`, or `--custom` for SQL). Never edit a migration that has been committed.

### Definition of done
1. `pnpm typecheck` and `pnpm test` pass, and the output is clean.
2. User-facing flows checked live (`pnpm dev`, or curl through `localhost:3000/api`), and any servers you started are stopped.
3. `docs/ai-notes.md` updated if the AI got something wrong along the way.
4. Report what was verified and what wasn't, plainly.

### Git
- Commit only when the user asks. Small commits, imperative subject under 72 characters, body says why.
- Never commit `.env`, keys, the brief PDF or the design .docx. Secrets live only in `.env`; `.env.example` holds placeholders.
