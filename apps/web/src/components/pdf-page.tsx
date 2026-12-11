"use client";

import { normalize } from "@app/ai/verify";
import { useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";

// Must be set in the module that renders react-pdf, or its default overwrites it.
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

// One page of the original PDF with the cited quote highlighted in its text layer.
export default function PdfPage({ url, page, quote }: { url: string; page: number; quote: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [items, setItems] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const marked = useMemo(() => matchItems(items, quote), [items, quote]);

  return (
    <div ref={box} className="w-full">
      {failed ? (
        <p className="text-sm text-alert">This page couldn&apos;t be shown. The quote above is what the answer relied on.</p>
      ) : (
        <Document file={url} onLoadError={() => setFailed(true)} loading={<p className="text-sm text-ink-soft">Opening the document…</p>}>
          <Page
            pageNumber={page}
            width={width}
            renderAnnotationLayer={false}
            onGetTextSuccess={({ items: got }) => setItems(got.map((i) => ("str" in i ? i.str : "")))}
            // react-pdf inserts this as HTML, and PDF text is untrusted: escape every item.
            customTextRenderer={({ str, itemIndex }) => (marked.has(itemIndex) ? `<mark>${escape(str)}</mark>` : escape(str))}
            onRenderTextLayerSuccess={() => box.current?.querySelector("mark")?.scrollIntoView({ block: "center" })}
            className="overflow-hidden rounded-lg border border-rule"
          />
        </Document>
      )}
    </div>
  );
}

// Which text items hold the quote. Items are normalized the way the quote checker normalizes,
// joined with spaces, and every item overlapping the first match is marked.
function matchItems(items: string[], quote: string): Set<number> {
  const ranges: [start: number, end: number, index: number][] = [];
  let text = "";
  items.forEach((raw, i) => {
    const n = normalize(raw);
    if (!n) return;
    if (text) text += " ";
    ranges.push([text.length, text.length + n.length, i]);
    text += n;
  });
  // Table quotes are Markdown rows; on the page the cells are separate text items.
  const q = normalize(quote.replace(/\|/g, " "));
  const at = q ? text.indexOf(q) : -1;
  if (at < 0) return new Set();
  return new Set(ranges.filter(([a, b]) => b > at && a < at + q.length).map(([, , i]) => i));
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
