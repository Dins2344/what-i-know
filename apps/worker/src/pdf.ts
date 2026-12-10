import * as mupdf from "mupdf";
import { IngestError } from "./ingest-error";

export type Rect = [x0: number, y0: number, x1: number, y1: number]; // page points, top-left origin
export type Line = { text: string; bbox: Rect; size: number; bold: boolean };
export type PageKind = "text" | "table" | "scanned";
export type PdfPage = { page: number; kind: PageKind; lines: Line[] };
export type HiddenSpan = { page: number; text: string; reason: "invisible" | "tiny" | "off-page" };
export type ParsedPdf = { pageCount: number; pages: PdfPage[]; hidden: HiddenSpan[] };

const MAX_PAGES = 500;
const MIN_SIZE = 3; // pt: smaller text is unreadable in print
// Starting values, to be tuned against the eval set.
const RENDER_SCALE = 1.5; // 108 dpi: enough to see 3 pt glyphs
const MIN_CONTRAST = 32; // grey levels between darkest and lightest pixel under a word
const CELL_GAP = 1.5; // a gap wider than this many font sizes starts a new table cell

type Word = { text: string; bbox: Rect; size: number; bold: boolean };

export function parsePdf(bytes: Uint8Array): ParsedPdf {
  let doc: mupdf.Document;
  try {
    doc = mupdf.Document.openDocument(bytes, "application/pdf");
  } catch {
    throw new IngestError("This file could not be read as a PDF.");
  }
  if (doc.needsPassword()) throw new IngestError("This PDF is password-protected. Remove the password and upload it again.");
  const pageCount = doc.countPages();
  if (pageCount === 0) throw new IngestError("This file could not be read as a PDF.");
  if (pageCount > MAX_PAGES) throw new IngestError(`This PDF has ${pageCount} pages. The limit is ${MAX_PAGES}.`);

  const pages: PdfPage[] = [];
  const hidden: HiddenSpan[] = [];
  for (let i = 0; i < pageCount; i++) {
    const page = doc.loadPage(i);
    try {
      pages.push(readPage(page, i + 1, hidden));
    } finally {
      page.destroy();
    }
  }
  doc.destroy();
  return { pageCount, pages, hidden };
}

// Pages as PNG images at 150 dpi, for Claude to read. Pages are 1-based.
export function renderPages(bytes: Uint8Array, pageNos: number[]): Uint8Array[] {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  return pageNos.map((n) =>
    // Copy out: the view points into WASM memory.
    doc.loadPage(n - 1).toPixmap(mupdf.Matrix.scale(150 / 72, 150 / 72), mupdf.ColorSpace.DeviceRGB, false).asPNG().slice(),
  );
}

function readPage(page: mupdf.Page, pageNo: number, hidden: HiddenSpan[]): PdfPage {
  const [, , width, height] = page.getBounds();
  // People trust what they can see, so "visible" means: the rendered page shows ink under the word.
  // One check covers white-on-white, transparency, invisible render mode and text covered by a shape,
  // and it keeps OCR layers, whose invisible text sits over the scanned image of the same words.
  const pix = page.toPixmap(mupdf.Matrix.scale(RENDER_SCALE, RENDER_SCALE), mupdf.ColorSpace.DeviceGray, false);
  const ink = inkMeter(pix);
  const stext = page.toStructuredText("preserve-whitespace,preserve-images,clip=no,vectors");

  const lines: Line[] = [];
  const visibleWords: Word[] = [];
  let images = 0;
  let hRules = 0;
  let vRules = 0;
  let current: Word[] = [];
  let word: Word | null = null;

  const endWord = () => {
    if (word) current.push(word);
    word = null;
  };

  stext.walk({
    onImageBlock: () => {
      images++;
    },
    onVector: ([x0, y0, x1, y1]) => {
      if (y1 - y0 < 2 && x1 - x0 > 20) hRules++;
      if (x1 - x0 < 2 && y1 - y0 > 10) vRules++;
    },
    beginLine: () => {
      current = [];
      word = null;
    },
    onChar: (c, _origin, font, size, quad) => {
      if (/\s/.test(c)) return endWord();
      const box = quadBox(quad);
      if (!word) word = { text: "", bbox: box, size: 0, bold: false };
      word.text += c;
      word.bbox = union(word.bbox, box);
      word.size = Math.max(word.size, size);
      word.bold ||= font.isBold();
    },
    endLine: () => {
      endWord();
      const kept: Word[] = [];
      let run: { text: string[]; reason: HiddenSpan["reason"] } | null = null;
      const flush = () => {
        if (run) hidden.push({ page: pageNo, text: run.text.join(" "), reason: run.reason });
        run = null;
      };
      for (const w of current) {
        const reason = hiddenReason(w, width, height, ink);
        if (!reason) {
          flush();
          kept.push(w);
          continue;
        }
        if (run && run.reason === reason) run.text.push(w.text);
        else {
          flush();
          run = { text: [w.text], reason };
        }
      }
      flush();
      if (kept.length === 0) return;
      visibleWords.push(...kept);
      lines.push({
        text: kept.map((w) => w.text).join(" "),
        bbox: kept.map((w) => w.bbox).reduce(union),
        size: round1(Math.max(...kept.map((w) => w.size))),
        bold: kept.filter((w) => w.bold).length * 2 > kept.length,
      });
    },
  });
  stext.destroy();
  pix.destroy();

  const kind: PageKind =
    lines.length === 0 && images > 0
      ? "scanned"
      : (hRules >= 3 && vRules >= 2) || alignedRows(visibleWords) >= 3
        ? "table"
        : "text";
  return { page: pageNo, kind, lines: kind === "scanned" ? [] : lines };
}

function hiddenReason(w: Word, width: number, height: number, ink: (r: Rect) => number): HiddenSpan["reason"] | null {
  const [x0, y0, x1, y1] = w.bbox;
  if (x1 <= 0 || y1 <= 0 || x0 >= width || y0 >= height) return "off-page";
  if (w.size < MIN_SIZE) return "tiny";
  if (ink(w.bbox) < MIN_CONTRAST) return "invisible";
  return null;
}

// Contrast (max - min grey level) of the rendered pixels under a rectangle.
function inkMeter(pix: mupdf.Pixmap) {
  // Copy out: a view into WASM memory is detached if the text walk below grows that memory.
  const px = pix.getPixels().slice();
  const w = pix.getWidth();
  const h = pix.getHeight();
  const stride = pix.getStride();
  return ([x0, y0, x1, y1]: Rect) => {
    const left = Math.max(0, Math.floor(x0 * RENDER_SCALE));
    const right = Math.min(w, Math.ceil(x1 * RENDER_SCALE));
    const top = Math.max(0, Math.floor(y0 * RENDER_SCALE));
    const bottom = Math.min(h, Math.ceil(y1 * RENDER_SCALE));
    let lo = 255;
    let hi = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const v = px[y * stride + x]!;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    return hi - lo;
  };
}

// Rows (words sharing a baseline) that break into at least 3 cells at wide gaps.
function alignedRows(words: Word[]): number {
  const rows = new Map<number, Word[]>();
  for (const w of words) {
    const key = Math.round(w.bbox[3] / 2);
    rows.set(key, [...(rows.get(key) ?? []), w]);
  }
  let count = 0;
  for (const row of rows.values()) {
    row.sort((a, b) => a.bbox[0] - b.bbox[0]);
    let cells = 1;
    for (let i = 1; i < row.length; i++) {
      if (row[i]!.bbox[0] - row[i - 1]!.bbox[2] > CELL_GAP * row[i]!.size) cells++;
    }
    if (cells >= 3) count++;
  }
  return count;
}

const quadBox = (q: mupdf.Quad): Rect => [
  Math.min(q[0], q[4]),
  Math.min(q[1], q[3]),
  Math.max(q[2], q[6]),
  Math.max(q[5], q[7]),
];
const union = (a: Rect, b: Rect): Rect => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];
const round1 = (n: number) => Math.round(n * 10) / 10;
