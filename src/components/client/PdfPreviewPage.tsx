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
  /** Page width on screen in CSS pixels. Null until the viewer has been measured. */
  width: number | null;
  /** Height divided by width. */
  aspect: number;
  /** The scrolling element. A page is drawn only while it is near its view. */
  stage: HTMLElement;
  /** Quote to highlight on this page, if any. */
  quote?: string;
  /** Changes each time the quote should be brought into view. */
  request: string;
  /** Called with how far down the page the quote starts, from 0 to 1. */
  onQuoteFound: (pageNumber: number, part: number) => void;
  /** Called when the exact words can't be placed, as on a scan. */
  onQuoteMissing: () => void;
}

/** The most pixels one page may use. Some phones refuse larger canvases. */
const MAX_PIXELS = 16_000_000;

/** One PDF page drawn at full screen resolution, with the cited passage marked. */
export function PdfPreviewPage({
  pdfProxy,
  pageNumber,
  width,
  aspect,
  stage,
  quote,
  request,
  onQuoteFound,
  onQuoteMissing,
}: PdfPreviewPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [error, setError] = useState(false);
  const [boxes, setBoxes] = useState<HighlightBox[]>([]);
  const onQuoteFoundRef = useRef(onQuoteFound);
  onQuoteFoundRef.current = onQuoteFound;
  const onQuoteMissingRef = useRef(onQuoteMissing);
  onQuoteMissingRef.current = onQuoteMissing;

  // One screen ahead and behind stays drawn. Pages further away give their memory back.
  useEffect(() => {
    if (!paperRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries[entries.length - 1].isIntersecting;
        setNear(visible);
        if (!visible) {
          setRendered(false);
          setError(false);
        }
      },
      { root: stage, rootMargin: "100% 0px" }
    );
    observer.observe(paperRef.current);
    return () => observer.disconnect();
  }, [stage]);

  useEffect(() => {
    if (!width || !near) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;

    async function draw() {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const page = await (pdfProxy as any).getPage(pageNumber);
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          2,
          Math.sqrt(MAX_PIXELS / (width! * width! * aspect))
        );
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
  }, [pdfProxy, pageNumber, width, aspect, near]);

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
      if (cancelled) return;
      if (!spans?.length) return onQuoteMissingRef.current();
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

    // Scanned pages have no text to match, so nothing is marked and the viewer says so.
    locate().catch(() => {
      if (!cancelled) onQuoteMissingRef.current();
    });
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, pageNumber, quote]);

  useEffect(() => {
    if (boxes.length > 0) onQuoteFoundRef.current(pageNumber, boxes[0].top / 100);
  }, [boxes, request, pageNumber]);

  return (
    <div
      ref={paperRef}
      className="cp-paper cp-paper-pdf"
      data-preview-page={pageNumber}
      style={{ width: width ?? "100%", aspectRatio: `1 / ${aspect}` }}
    >
      {near && !error && (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Page ${pageNumber}`}
          className={rendered ? "ready" : undefined}
        />
      )}
      {error ? (
        <p role="alert" className="cp-paper-loading">
          This page could not be displayed. You can still download the document.
        </p>
      ) : (
        !rendered && <span className="cp-paper-loading">Loading page {pageNumber}...</span>
      )}
      {rendered &&
        boxes.map((box, i) => (
          <mark
            key={i}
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
