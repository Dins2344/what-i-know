import { PgBoss } from "pg-boss";

// Job payloads carry IDs only, never document text: they sit in pgboss.job outside RLS.
export type IngestJob = { versionId: string; userId: string };
export const INGEST = "ingest";

// queue_user owns the pgboss schema and has no grants on any user table.
export const boss = new PgBoss({
  connectionString: process.env.QUEUE_DATABASE_URL!,
  schema: "pgboss",
  createSchema: false, // infra/db-init.sh creates it; queue_user has no CREATE on the database
});

// Without a listener, a connection blip emits an unhandled 'error' and kills the process.
boss.on("error", (err) => console.error(`queue error: ${err.name}`));

export async function startQueue() {
  await boss.start();
  await boss.createQueue(INGEST, { retryLimit: 3, retryBackoff: true });
}
