// zod schemas and types shared by web, api and worker.
import { z } from "zod";

// A briefing line: a plain statement and the verbatim passage that backs it. Lines whose quote
// isn't found in the document are dropped before the briefing is stored.
const line = z.object({ text: z.string(), quote: z.string() });

export const briefingOutput = z.object({
  summary: z.array(line),
  parties: z.array(line),
  dates: z.array(line),
  amounts: z.array(line),
  obligations: z.array(line),
  unusualTerms: z.array(line),
  questions: z.array(z.string()),
});
export type BriefingLine = z.infer<typeof line>;
export type Briefing = z.infer<typeof briefingOutput> & { dropped: number };

// Pages Claude read from an image. "scanned": text has no text layer to check against, so answers
// from it carry a badge. "table-unverified": Claude's table had a number the page doesn't, so the
// plain text layer was kept. "unreadable": nothing could be read from the page.
export type PageFlag = { page: number; issue: "scanned" | "table-unverified" | "unreadable" };
