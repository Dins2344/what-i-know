# Workflow: before writing code, and when it's done

## Before writing code

- Read the section of `docs/design.md` for the feature and the code it touches. Trace the real flow end to end first.
- Reuse what exists: `withUser`, `requireUser`/`userId(res)`, schemas in `@app/core`, model IDs in `@app/ai`. Grep before adding a helper.
- No new dependency when the stdlib, a platform feature or an installed package covers it. A new one needs a reason in the commit body.
- Load the matching skill: `claude-api` for any Claude call, `frontend-design` or `impeccable` plus `modern-web-guidance` for UI, `superpowers:systematic-debugging` for bugs.

## Definition of done

1. `pnpm typecheck` and `pnpm test` pass, and the output is clean.
2. User-facing flows checked live (`pnpm dev`, or curl through `localhost:3000/api`), and any servers you started are stopped. UI changes are checked in a real browser: focus, dialogs and console errors don't show up in typecheck or tests.
3. Every command you document (README, scripts, compose files) has been run once. `docker compose up --build` was broken from scaffolding until the README was written, because nobody had run it.
4. `docs/ai-notes.md` updated if the AI got something wrong along the way.
5. Report what was verified and what wasn't, plainly.
