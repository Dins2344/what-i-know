export const MODELS = {
  answer: "claude-sonnet-5-5", // answers, table/scanned pages
  light: "claude-haiku-5-5", // briefings, follow-up rewrite, diff summaries
  embed: "voyage-context-4", // 1024 dimensions
  rerank: "rerank-3",
} as const;
