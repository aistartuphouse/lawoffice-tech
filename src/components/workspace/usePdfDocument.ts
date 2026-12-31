"use client";

import { useCallback, useEffect, useState } from "react";

export interface LoadedPdf {
  docId: string;
  proxy: unknown;
  numPages: number;
}

export interface PageSize {
  width: number;
  height: number;
}

/**
 * The size of every page in points. The first page stands in for the rest until
 * they are measured, so a long document can be laid out straight away.
 */
export function usePdfPageSizes(pdf: LoadedPdf | null): PageSize[] | null {
  const [sizes, setSizes] = useState<{ pdf: LoadedPdf; list: PageSize[] } | null>(null);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const proxy = pdf.proxy as any;
    const measure = async (n: number): Promise<PageSize> => {
      const { width, height } = (await proxy.getPage(n)).getViewport({ scale: 1 });
      return { width, height };
    };
    const usual: PageSize = { width: 612, height: 792 };

    async function measureAll() {
      const first = await measure(1).catch(() => usual);
      if (cancelled) return;
      setSizes({ pdf: pdf!, list: Array.from({ length: pdf!.numPages }, () => first) });
      const list = [first];
      while (list.length < pdf!.numPages && !cancelled) {
        const from = list.length + 1;
        const count = Math.min(40, pdf!.numPages - list.length);
        list.push(
          ...(await Promise.all(
            Array.from({ length: count }, (_, i) => measure(from + i).catch(() => first))
          ))
        );
      }
      if (!cancelled && list.some((s) => s.width !== first.width || s.height !== first.height)) {
        setSizes({ pdf: pdf!, list });
      }
    }

    void measureAll();
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  return sizes && sizes.pdf === pdf ? sizes.list : null;
}

/**
 * Loads one PDF with pdf.js. Pass null when there is no PDF to show, and an
 * address for PDFs that are made on request, such as the case summary.
 */
export function usePdfDocument(
  matterId: string,
  docId: string | null,
  address?: string
) {
  const [pdf, setPdf] = useState<LoadedPdf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let loadedDoc: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let loadingTask: any = null;

    setPdf(null);
    setError(null);

    async function loadPdf() {
      if (!docId) return;
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const url = address ?? `/api/matters/${matterId}/documents/${docId}`;
        // Scans, embedded color and some fonts need these. Without them a page is
        // drawn with parts missing, and no error. Copied from pdf.js on install.
        const files = new URL("/pdfjs/", window.location.origin).href;
        loadingTask = pdfjs.getDocument({
          url,
          wasmUrl: `${files}wasm/`,
          cMapUrl: `${files}cmaps/`,
          standardFontDataUrl: `${files}standard_fonts/`,
          iccUrl: `${files}iccs/`,
        });
        const proxy = await loadingTask.promise;
        if (cancelled) {
          await proxy.cleanup();
          await loadingTask.destroy();
          return;
        }
        loadedDoc = proxy;
        setPdf({ docId, proxy, numPages: proxy.numPages });
      } catch (err) {
        if (!cancelled) {
          console.error("[SourceViewer] PDF preview failed to load:", err);
          setError("Could not load a preview of this document.");
        }
      }
    }

    void loadPdf();
    return () => {
      cancelled = true;
      setPdf(null);
      try {
        loadedDoc?.cleanup?.();
        loadingTask?.destroy?.();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [matterId, docId, address, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { pdf: pdf && pdf.docId === docId ? pdf : null, error, retry };
}
