import { describe, expect, it } from "vitest";
import { normalize, quoteFound } from "../src/verify";

describe("normalize", () => {
  it("folds the differences that copying text out of a PDF introduces", () => {
    expect(normalize("“Notice”  is 60\tdays — net")).toBe('"notice" is 60 days - net');
    expect(normalize("termi-\nnation fee")).toBe("termination fee"); // hyphen at a line break
    expect(normalize("ﬁnal ﬂat")).toBe("final flat"); // ligatures (NFKC)
    expect(normalize("it’s ‘ok’")).toBe("it's 'ok'");
  });
});

describe("quoteFound", () => {
  const chunk = "Either party may terminate\nwith 90 days’ written notice. Rent is 4,200 per month.";

  it("accepts a quote that appears in the chunk after normalizing", () => {
    expect(quoteFound("with 90 days' written notice", chunk)).toBe(true);
    expect(quoteFound("EITHER PARTY MAY TERMINATE WITH 90", chunk)).toBe(true);
  });

  it("rejects a quote that changes a number or a word", () => {
    expect(quoteFound("with 60 days' written notice", chunk)).toBe(false);
    expect(quoteFound("Rent is 4,500 per month", chunk)).toBe(false);
    expect(quoteFound("may not terminate", chunk)).toBe(false);
  });

  it("rejects quotes too short to prove anything", () => {
    expect(quoteFound("90", chunk)).toBe(false);
    expect(quoteFound("   ", chunk)).toBe(false);
  });
});
