import { fileURLToPath, pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as runMigrations } from "drizzle-orm/node-postgres/migrator";

// Runs as the table owner (DATABASE_URL): the only place the app uses that role.
export async function migrate() {
  const owner = drizzle({ connection: process.env.DATABASE_URL!, casing: "snake_case" });
  try {
    await runMigrations(owner, { migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)) });
  } finally {
    await owner.$client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await migrate();
