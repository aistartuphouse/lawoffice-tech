"use client";

import { useCallback, useEffect, useState } from "react";

export interface LoadedPdf {
  docId: string;
  proxy: unknown;
  numPages: number;
}

/** Loads one stored PDF with pdf.js. Pass null when there is no PDF to show. */
export function usePdfDocument(matterId: string, docId: string | null) {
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
        const url = `/api/matters/${matterId}/documents/${docId}`;
        loadingTask = pdfjs.getDocument({ url });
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
  }, [matterId, docId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { pdf: pdf && pdf.docId === docId ? pdf : null, error, retry };
}
