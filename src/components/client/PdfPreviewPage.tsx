"use client";

import React, { useEffect, useRef, useState } from "react";
import { findQuoteSpans } from "@/lib/client/quote-spans";

/** pdf.js measures pages in points (72 per inch); CSS uses 96 per inch. */
export const CSS_PX_PER_PT = 96 / 72;

interface HighlightBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PdfPreviewPageProps {
  pdfProxy: unknown;
  pageNumber: number;
  /** Page width on screen in CSS pixels. Null until the natural size is known. */
  width: number | null;
  /** Quote to highlight on this page, if any. */
  quote?: string;
  onNaturalWidth: (widthPt: number) => void;
}

/** One PDF page drawn at full screen resolution, with the cited passage marked. */
export function PdfPreviewPage({
  pdfProxy,
  pageNumber,
  width,
  quote,
  onNaturalWidth,
}: PdfPreviewPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const firstBoxRef = useRef<HTMLElement>(null);
  const [aspect, setAspect] = useState(792 / 612);
  const [rendered, setRendered] = useState(false);
  const [error, setError] = useState(false);
  const [boxes, setBoxes] = useState<HighlightBox[]>([]);
  const onNaturalWidthRef = useRef(onNaturalWidth);
  onNaturalWidthRef.current = onNaturalWidth;

  useEffect(() => {
    let cancelled = false;
    setRendered(false);
    setError(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (pdfProxy as any)
      .getPage(pageNumber)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then((page: any) => {
        if (cancelled) return;
        const view = page.getViewport({ scale: 1 });
        setAspect(view.height / view.width);
        onNaturalWidthRef.current(view.width);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, pageNumber]);

  useEffect(() => {
    if (!width) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;

    async function draw() {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const page = await (pdfProxy as any).getPage(pageNumber);
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: (width! * ratio) / natural.width,
        });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        task = page.render({
          canvasContext: canvas.getContext("2d")!,
          viewport,
          canvas,
        });
        await task!.promise;
        if (!cancelled) setRendered(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? "");
        if (!cancelled && !/cancel|destroyed/i.test(msg)) {
          console.error("[DocumentPreview] page failed to render:", err);
          setError(true);
        }
      }
    }

    // Wait out bursts of resize events instead of redrawing on each one.
    const timer = window.setTimeout(() => void draw(), 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      task?.cancel();
    };
  }, [pdfProxy, pageNumber, width]);

  useEffect(() => {
    let cancelled = false;
    setBoxes([]);
    if (!quote) return;

    async function locate() {
      const pdfjs = await import("pdfjs-dist");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const page = await (pdfProxy as any).getPage(pageNumber);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const items = (content.items as any[]).filter(
        (i) => typeof i.str === "string"
      );
      const spans = findQuoteSpans(
        items.map((i) => i.str),
        quote!
      );
      if (cancelled || !spans) return;
      setBoxes(
        spans.map((span) => {
          const item = items[span.item];
          const t = pdfjs.Util.transform(view.transform, item.transform);
          const height = Math.hypot(t[2], t[3]);
          const perChar = item.width / Math.max(item.str.length, 1);
          return {
            left: ((t[4] + perChar * span.start - 2) / view.width) * 100,
            top: ((t[5] - height * 0.95) / view.height) * 100,
            width: ((perChar * (span.end - span.start) + 4) / view.width) * 100,
            height: ((height * 1.3) / view.height) * 100,
          };
        })
      );
    }

    // Scanned pages have no text to match; the quote still shows above the page.
    locate().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, pageNumber, quote]);

  useEffect(() => {
    if (!rendered || boxes.length === 0) return;
    const scroller = firstBoxRef.current?.closest<HTMLElement>(".cp-viewer-stage");
    if (!scroller || !firstBoxRef.current) return;
    // Scroll only the viewer: scrollIntoView would also move the page behind it.
    const delta =
      firstBoxRef.current.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top;
    scroller.scrollBy({ top: delta - scroller.clientHeight / 3 });
  }, [rendered, boxes]);

  if (error) {
    return (
      <p role="alert" className="cp-viewer-note bad">
        This page could not be displayed. You can still download the document.
      </p>
    );
  }

  return (
    <div
      className="cp-paper cp-paper-pdf"
      data-preview-page={pageNumber}
      style={{ width: width ?? "100%", aspectRatio: `1 / ${aspect}` }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Page ${pageNumber}`}
        className={rendered ? "ready" : undefined}
      />
      {!rendered && <span className="cp-paper-loading">Loading page {pageNumber}...</span>}
      {rendered &&
        boxes.map((box, i) => (
          <mark
            key={i}
            ref={i === 0 ? firstBoxRef : undefined}
            className="cp-pdf-highlight"
            style={{
              left: `${box.left}%`,
              top: `${box.top}%`,
              width: `${box.width}%`,
              height: `${box.height}%`,
            }}
          />
        ))}
    </div>
  );
}
