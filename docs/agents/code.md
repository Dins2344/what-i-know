# Code standards

## TypeScript and routes

- TypeScript strict. No `any`, no `@ts-ignore`, no non-null `!` on user input. `!` is allowed only on env vars read at startup.
- Validate every request body, query and param with zod at the route. Return 400 with a plain message, never the zod internals.
- Every route except `/api/auth/*` and `/api/health` uses `requireUser`. Every query on user data runs in `withUser`. No raw `pg` pools in app code.
- Errors to the browser are generic and plain-language. Log the error name and code, never its message or stack with parameters.
- No abstraction with one implementation, no config for a value that never changes, no scaffolding for later. Comments say why, not what.

## Schema, config and packages

- Schema changes go through a new migration (`pnpm db:generate`, or `--custom` for SQL). Never edit a migration that has been committed.
- A new env var goes in `.env.example` and in the server `.env` template in `deploy/setup.sh`. If it's a secret, the user adds the real value on the server.
- A new workspace package needs a `typecheck` script, or `pnpm typecheck` silently skips it.

## Scripts

- Scripts and runners exit non-zero and print the error when they fail. Never end in `finally { process.exit(0) }`.
- Shell scripts use LF. Git on Windows doesn't record the executable bit: set it with `git update-index --chmod=+x`, and call scripts with `bash` in CI.
