// The quote check that decides whether a sentence may be shown. Deterministic on purpose: a quote
// either appears in its source after normalizing, or the claim is dropped.

// Shorter quotes ("90", "the") match almost anything, so they prove nothing.
const MIN_QUOTE = 8;

export function normalize(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/([a-z])-\s*\n\s*([a-z])/gi, "$1$2") // word hyphenated across a line break
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function quoteFound(quote: string, source: string): boolean {
  const q = normalize(quote);
  return q.length >= MIN_QUOTE && normalize(source).includes(q);
}
