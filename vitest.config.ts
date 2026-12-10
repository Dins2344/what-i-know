import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  test: {
    // DB tests share one Postgres; run files one at a time.
    fileParallelism: false,
  },
});
