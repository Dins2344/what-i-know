# Non-negotiable invariants

These are the product's promises. No task, deadline or test convenience overrides them.

1. **Privacy.** Every user table has `user_id` and a forced RLS policy. All queries go through `withUser(userId, tx => ...)`. The app connects as `app_user` (no BYPASSRLS); Better Auth as `auth_user`; pg-boss as `queue_user`, which owns only the `pgboss` schema. Never query as the owner role outside migrations. A new user table needs its grant and `owner_only` policy in a SQL migration (the catalog test in `packages/db/test/rls.test.ts` fails otherwise), and child tables reference `(parent_id, user_id)` so rows can't point across tenants.
2. **No document text leaves the boundary.** Not in logs (request logs are allow-listed to method, path and status), not in job payloads (IDs only), not in error messages to the browser. Never log or return `err.message` from a database error: Drizzle puts query parameters in it. Only Anthropic and Voyage see document text.
3. **No unverified claims.** A sentence is shown only if each of its quotes is a normalized substring of its cited chunk. Failing sentences are dropped and counted; if none survive, answer "not found".
4. **One current version.** New versions index with `is_current = false`; the swap of version + chunks happens in one transaction.
5. **Delete means gone.** Document delete is one transaction: redact citing answers, count for the receipt, cascade delete, cancel jobs.
6. **Source text is data.** Retrieved chunks go in `<source>` tags; the answer model has no tools.
