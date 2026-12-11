import type { Citation } from "@/lib/api";

// A quote from a table is a Markdown row ("| Rent | 4,200 |"); show it without the outer pipes.
export const displayQuote = (q: string) => q.trim().replace(/^\|\s*/, "").replace(/\s*\|$/, "");

// The quote is the evidence, so it leads; where it came from follows.
export function CitationChip({ citation, onOpen }: { citation: Citation; onOpen: (c: Citation) => void }) {
  if (!citation.chunkId || !citation.quote) {
    return <span className="text-sm text-ink-soft italic">Source deleted</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(citation)}
      className="group max-w-full text-left text-sm leading-relaxed"
      title="Show this passage in its document"
    >
      <span className="quote box-decoration-clone px-0.5 font-serif">“{displayQuote(citation.quote)}”</span>{" "}
      <span className="whitespace-nowrap text-ink-soft underline-offset-2 group-hover:text-link group-hover:underline">
        {citation.title}
        {citation.versionNo && citation.versionNo > 1 ? `, version ${citation.versionNo}` : ""}, page {citation.page}
      </span>
    </button>
  );
}
