import * as mupdf from "mupdf";

// Builds a PDF from raw content streams, one per page (US Letter, origin bottom-left).
// Resources: /F1 Helvetica, /F2 Helvetica-Bold, /G0 a graphics state with fill alpha 0, /Im0 an optional image.
export function makePdf(pages: string[], opts: { image?: mupdf.Image; encrypt?: boolean } = {}): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const alpha0 = doc.addObject(doc.newDictionary());
  alpha0.put("ca", 0);
  const resources = doc.addObject({
    Font: {
      F1: doc.addSimpleFont(new mupdf.Font("Helvetica")),
      F2: doc.addSimpleFont(new mupdf.Font("Helvetica-Bold")),
    },
    ExtGState: { G0: alpha0 },
    ...(opts.image ? { XObject: { Im0: doc.addImage(opts.image) } } : {}),
  });
  for (const content of pages) doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, resources, content));
  const options = opts.encrypt ? "encrypt=aes-256,user-password=secret,owner-password=secret" : "";
  // Copy out: the view points into WASM memory, which is detached when that memory grows.
  return doc.saveToBuffer(options).asUint8Array().slice();
}

// A line of normal 12 pt text at (x, y).
export const text = (x: number, y: number, s: string, font = "F1", size = 12) =>
  `q BT /${font} ${size} Tf ${x} ${y} Td (${s}) Tj ET Q\n`;

// A picture of a page: the bytes of a rendered PDF page, as a scanner would produce.
export function scanOf(pageContent: string): mupdf.Image {
  const page = mupdf.Document.openDocument(makePdf([pageContent]), "application/pdf").loadPage(0);
  return new mupdf.Image(page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceGray, false));
}
