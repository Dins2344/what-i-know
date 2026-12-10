import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";

export * from "./schema";
export { migrate } from "./migrate";
export * from "./queue";

// app_user: no BYPASSRLS and not the table owner, so every row it touches passes the owner_only policy.
export const db = drizzle({ connection: process.env.APP_DATABASE_URL!, casing: "snake_case" });

// auth_user: Better Auth's tables only. Used by the auth adapter and account deletion.
export const authDb = drizzle({ connection: process.env.AUTH_DATABASE_URL!, casing: "snake_case" });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Every query that touches user data runs inside this. The setting is transaction-local, so a pooled
// connection forgets the user on commit; without it, the policies match no rows (fails closed).
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>, conn: Db = db): Promise<T> {
  return conn.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}
