import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { docxBlocks, pdfBlocks, textBlocks } from "../src/blocks";
import type { Block } from "../src/chunk";
import { parsePdf } from "../src/pdf";
import { makePdf, scanOf, text } from "./fixtures";

// Compact view: [type, level or headerRows, part texts].
const shape = (blocks: Block[]) =>
  blocks.map((b) => [b.type, b.type === "heading" ? b.level : b.type === "table" ? b.headerRows : null, b.parts.map((p) => p.text)]);

async function makeDocx(body: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  const style = (id: string, name: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/></w:style>`;
  zip.file(
    "word/styles.xml",
    `<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${style("Heading1", "heading 1")}${style("Heading2", "heading 2")}</w:styles>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
const para = (s: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${s}</w:t></w:r></w:p>`;
const cell = (s: string) => `<w:tc>${para(s)}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.map(cell).join("")}</w:tr>`;

describe("pdfBlocks", () => {
  it("finds headings by size and weight, ranks them, and keeps body lines as text", () => {
    const pdf = parsePdf(
      makePdf([
        text(72, 740, "Residential Lease", "F2", 20) +
          text(72, 710, "1. Rent", "F2", 14) +
          text(72, 690, "Rent is 1,200 per month and is due on the first day.") +
          text(72, 670, "Payment method", "F2", 12) +
          text(72, 650, "Pay by bank transfer to the account in Schedule A."),
      ]),
    );
    expect(shape(pdfBlocks(pdf))).toEqual([
      ["heading", 1, ["Residential Lease"]],
      ["heading", 2, ["1. Rent"]],
      ["text", null, ["Rent is 1,200 per month and is due on the first day."]],
      ["heading", 3, ["Payment method"]],
      ["text", null, ["Pay by bank transfer to the account in Schedule A."]],
    ]);
  });

  it("joins a heading that wraps onto two lines", () => {
    const pdf = parsePdf(
      makePdf([text(72, 740, "Termination and", "F2", 18) + text(72, 720, "Renewal", "F2", 18) + text(72, 690, "Body text here.")]),
    );
    expect(shape(pdfBlocks(pdf))).toEqual([
      ["heading", 1, ["Termination and", "Renewal"]],
      ["text", null, ["Body text here."]],
    ]);
  });

  it("keeps each part's page and box", () => {
    const pdf = parsePdf(makePdf([text(72, 720, "First page."), text(72, 720, "Second page.")]));
    const parts = pdfBlocks(pdf).flatMap((b) => b.parts);
    expect(parts.map((p) => p.page)).toEqual([1, 2]);
    expect(parts[0]!.bbox).toHaveLength(4);
  });

  it("turns a table page into one table block and skips scanned pages", () => {
    const rowAt = (y: number, a: string, b: string, c: string) => text(72, y, a) + text(250, y, b) + text(400, y, c);
    const pdf = parsePdf(
      makePdf(
        [
          rowAt(720, "Item", "Q1", "Q2") + rowAt(700, "Revenue", "10.1", "11.3") + rowAt(680, "Costs", "7.2", "7.9"),
          "q 612 0 0 792 0 0 cm /Im0 Do Q",
        ],
        { image: scanOf(text(72, 720, "Signed copy")) },
      ),
    );
    const blocks = pdfBlocks(pdf);
    expect(blocks.map((b) => b.type)).toEqual(["table"]);
    expect(blocks[0]!.parts.map((p) => p.text)).toEqual(["Item | Q1 | Q2", "Revenue | 10.1 | 11.3", "Costs | 7.2 | 7.9"]);
  });
});

describe("textBlocks", () => {
  it("reads Markdown headings, paragraphs and pipe tables", () => {
    const md = [
      "# Handbook",
      "",
      "Welcome to the team.",
      "",
      "## Leave",
      "You get 25 days a year.",
      "",
      "| Type | Days |",
      "|------|------|",
      "| Annual | 25 |",
      "| Sick | 10 |",
    ].join("\n");
    expect(shape(textBlocks(md, "md"))).toEqual([
      ["heading", 1, ["Handbook"]],
      ["text", null, ["Welcome to the team."]],
      ["heading", 2, ["Leave"]],
      ["text", null, ["You get 25 days a year."]],
      ["table", 2, ["| Type | Days |", "|------|------|", "| Annual | 25 |", "| Sick | 10 |"]],
    ]);
  });

  it("reads plain text as paragraphs without guessing headings", () => {
    expect(shape(textBlocks("# not a heading\nline two\n\nsecond para\r\n", "txt"))).toEqual([
      ["text", null, ["# not a heading", "line two"]],
      ["text", null, ["second para"]],
    ]);
  });
});

describe("docxBlocks", () => {
  it("reads Word headings, paragraphs and tables", async () => {
    const docx = await makeDocx(
      para("Policy", "Heading1") +
        para("Applies to all staff &amp; contractors.") +
        para("Expenses", "Heading2") +
        `<w:tbl>${row("Item", "Limit")}${row("Hotel", "150")}${row("Meals", "40")}</w:tbl>`,
    );
    expect(shape(await docxBlocks(docx))).toEqual([
      ["heading", 1, ["Policy"]],
      ["text", null, ["Applies to all staff & contractors."]],
      ["heading", 2, ["Expenses"]],
      ["table", 1, ["Item | Limit", "Hotel | 150", "Meals | 40"]],
    ]);
  });
});
