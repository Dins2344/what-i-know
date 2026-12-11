# Project: layout, commands, models

## Layout

- `apps/web`: Next.js 16 + Tailwind v4. Routes: `/` landing page, `/sign-in`, `/app` the workspace. `/api/*` is rewritten to Express (one origin, no CORS). Sign-in and sign-out cross with a full page load (`crossAuth`), never the router. Read `apps/web/AGENTS.md`: Next 16 APIs differ from training data; check `node_modules/next/dist/docs/` before writing Next code.
- `apps/api`: Express 5. Auth (Better Auth), uploads, chat over SSE, retrieval, quote verification.
- `apps/worker`: pg-boss consumers: ingestion, briefing, version diffs.
- `packages/db`: Drizzle schema, raw SQL migrations (RLS, indexes), `withUser()`.
- `packages/core`: zod schemas and types shared across apps.
- `packages/ai`: Claude and Voyage clients, prompts, quote verifier.
- `eval`: generated documents, 30 questions and the runner behind `pnpm eval`; results in `eval/results.md`.
- `deploy/`, `docker-compose.prod.yml`, `.github/workflows/ci.yml`: production (Caddy HTTPS, server setup, deploy script) and CI/CD.
- `docs/design.md`: the design (source of truth). `docs/ai-notes.md`: where the AI was wrong. `docs/agents/`: these rules.

Internal packages export TypeScript source directly; api and worker run under `tsx` (no build step), web transpiles them via `transpilePackages`.

## Commands

- `pnpm dev`: web :3000, api :4000, worker (needs Postgres: `docker compose up -d db`)
- `pnpm typecheck` / `pnpm test` (Vitest, root; DB tests need `docker compose up -d db`)
- `pnpm db:generate` / `pnpm db:migrate`
- `pnpm --filter @app/web lint`
- `docker compose up --build`: everything, locally
- `pnpm eval`: live models, costs money. Ask before running it.
- Deploying is a push to `main` (see production.md). Rollback: Actions → CI/CD → Run workflow with an older commit SHA.

## Models

Fixed by the design: `claude-sonnet-5-5` (answers, table/scanned pages), `claude-haiku-5-5` (briefings, follow-up rewrite, diffs), Voyage `voyage-context-4` (1024-dim) and `rerank-3`. IDs live in `packages/ai/src/index.ts`. Load the `claude-api` skill before writing Claude calls.
