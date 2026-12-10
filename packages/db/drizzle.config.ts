import { defineConfig } from "drizzle-kit";

// Migrations run as the table owner (DATABASE_URL). The app itself connects as app_user / auth_user.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
