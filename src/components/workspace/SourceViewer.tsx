"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mail,
  PanelRightClose,
  PanelRightOpen,
  Search,
  ShieldCheck,
  Table2,
} from "lucide-react";
import type {
  DocumentPage,
  SourceQuoteAnchor,
  UploadedDocument,
} from "@/lib/domain/types";
import { documentStatusLabel } from "@/lib/domain/document-status";
import { usePdfDocument } from "./usePdfDocument";

interface SourceViewerProps {
  matterId: string;
  documents: UploadedDocument[];
  pagesByDocument: Record<string, DocumentPage[]>;
  selectedDocId: string | null;
  selectedPage: number;
  activeAnchor: SourceQuoteAnchor | null;
  analysisRunning?: boolean;
  analysisPhase?: string;
  defaultShowTextLayer?: boolean;
  embeddedInAccordion?: boolean;
  onSelectDoc: (docId: string, page?: number) => void;
}

interface PdfPageCanvasProps {
  pdfProxy: unknown;
  pageNumber: number;
  readabilityStatus?: DocumentPage["readabilityStatus"];
  uncertainCount?: number;
  isActivePage: boolean;
  priorityRender: boolean;
  onRegisterEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

function PdfPageCanvas({
  pdfProxy,
  pageNumber,
  readabilityStatus,
  uncertainCount = 0,
  isActivePage,
  priorityRender,
  onRegisterEl,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shouldRender, setShouldRender] = useState(
    priorityRender || pageNumber <= 2
  );
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    onRegisterEl(pageNumber, wrapperRef.current);
    return () => onRegisterEl(pageNumber, null);
  }, [onRegisterEl, pageNumber]);

  useEffect(() => {
    if (priorityRender) setShouldRender(true);
  }, [priorityRender]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || shouldRender) return;
    if (typeof IntersectionObserver === "undefined") {
      setShouldRender(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldRender(true);
          observer.disconnect();
        }
      },
      { rootMargin: "350px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shouldRender]);

  useEffect(() => {
    let cancelled = false;
    let activeTask: { cancel?: () => void } | null = null;

    async function drawPage() {
      if (!pdfProxy || !shouldRender || !canvasRef.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdf = pdfProxy as any;
      const totalPdfPages = typeof pdf?.numPages === "number" ? pdf.numPages : 0;
      if (pageNumber < 1 || pageNumber > totalPdfPages) return;
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;
        const viewport = page.getViewport({ scale: 1.2 });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const task = page.render({ canvasContext: ctx, viewport, canvas });
        activeTask = task;
        await task.promise;
        if (!cancelled) {
          setRendered(true);
          setRenderErr(null);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err || "");
          if (!/cancel|destroyed|invalid page request/i.test(msg)) {
            console.error("[SourceViewer] PDF page failed to render:", err);
            setRenderErr("Could not display this page.");
          }
        }
      }
    }

    drawPage();
    return () => {
      cancelled = true;
      try {
        activeTask?.cancel?.();
      } catch {
        // ignore cancel errors
      }
    };
  }, [pdfProxy, pageNumber, shouldRender]);

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      className={`min-w-0 rounded-lg border p-2.5 transition ${
        isActivePage
          ? "border-[#00A8FF]/70 bg-[#081C38]/80 shadow-md"
          : "border-sky-400/15 bg-[#061329]"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <span className="rounded bg-[#02050B] px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase tracking-wider text-white">
          Page {pageNumber}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {readabilityStatus === "ocr_completed" && (
            <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono-code text-[10px] uppercase text-[#00A8FF]">
              OCR Text Extracted
            </span>
          )}
          {(readabilityStatus === "partial_artifacts" || uncertainCount > 0) && (
            <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono-code text-[10px] uppercase text-amber-200">
              {uncertainCount > 0
                ? `${uncertainCount} Blurry Line(s) — Verify`
                : "Scan Artifacts"}
            </span>
          )}
          {readabilityStatus === "unreadable" && (
            <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono-code text-[10px] uppercase text-rose-200">
              Blank / Illegible
            </span>
          )}
        </div>
      </div>

      {renderErr ? (
        <p className="py-6 text-center text-xs text-rose-300">{renderErr}</p>
      ) : (
        <div className="relative flex justify-center overflow-hidden">
          {!rendered && (
            <div className="flex h-48 w-full items-center justify-center rounded border border-sky-400/15 bg-[#02050B]/50 font-mono-code text-[11px] text-[#93A6C7]">
              Rendering page {pageNumber}...
            </div>
          )}
          <canvas
            ref={canvasRef}
            className={`h-auto max-w-full rounded border border-slate-300 bg-white shadow-md ${
              rendered ? "block" : "hidden"
            }`}
          />
        </div>
      )}
    </div>
  );
}

export function SourceViewer({
  matterId,
  documents,
  pagesByDocument,
  selectedDocId,
  selectedPage,
  activeAnchor,
  analysisRunning = false,
  analysisPhase,
  defaultShowTextLayer = true,
  embeddedInAccordion = false,
  onSelectDoc,
}: SourceViewerProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const rowElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const highlightRef = useRef<HTMLElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const [showTextLayer, setShowTextLayer] = useState(defaultShowTextLayer);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [docSearch, setDocSearch] = useState("");
  const [pageNum, setPageNum] = useState(selectedPage || 1);

  useEffect(() => {
    setShowTextLayer(defaultShowTextLayer);
  }, [defaultShowTextLayer]);

  useEffect(() => {
    function handleOutsideClick(ev: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(ev.target as Node)) {
        setPickerOpen(false);
      }
    }
    if (pickerOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
      return () => document.removeEventListener("mousedown", handleOutsideClick);
    }
  }, [pickerOpen]);

  const docIndex = useMemo(() => {
    const idx = documents.findIndex((d) => d.id === selectedDocId);
    return idx >= 0 ? idx : 0;
  }, [documents, selectedDocId]);

  const doc = documents[docIndex] || null;

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.filename.toLowerCase().includes(q) ||
        (d.relativePath || "").toLowerCase().includes(q) ||
        d.docKind.toLowerCase().includes(q)
    );
  }, [documents, docSearch]);

  const pages = useMemo(
    () =>
      doc
        ? [...(pagesByDocument[doc.id] || [])].sort(
            (a, b) => a.pageNumber - b.pageNumber
          )
        : [],
    [doc, pagesByDocument]
  );

  const isPdf =
    Boolean(doc) &&
    (doc!.filename.toLowerCase().endsWith(".pdf") ||
      doc!.mimeType === "application/pdf") &&
    doc!.ingestionStatus !== "corrupt_unreadable";

  const isImage =
    Boolean(doc) &&
    (/\.(png|jpe?g|webp|gif)$/i.test(doc!.filename) ||
      doc!.mimeType.startsWith("image/")) &&
    doc!.ingestionStatus !== "corrupt_unreadable";

  const { pdf: activePdfState, error: pdfLoadErr } = usePdfDocument(
    matterId,
    doc && isPdf ? doc.id : null
  );
  const pdfNumPages = activePdfState?.numPages || 0;
  const totalPages = Math.max(pdfNumPages, doc?.pageCount || 0, pages.length, 1);

  const registerPdfPageEl = useCallback(
    (p: number, el: HTMLDivElement | null) => {
      if (el) pageElMapRef.current.set(p, el);
      else pageElMapRef.current.delete(p);
    },
    []
  );

  const registerRowEl = useCallback(
    (p: number, el: HTMLDivElement | null) => {
      if (el) rowElMapRef.current.set(p, el);
      else rowElMapRef.current.delete(p);
    },
    []
  );

  const scrollToPage = useCallback((targetPage: number) => {
    setPageNum(targetPage);
    const el =
      rowElMapRef.current.get(targetPage) ||
      pageElMapRef.current.get(targetPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  // Jump synchronized row + highlight when an anchor or page is selected
  useEffect(() => {
    const target = selectedPage || 1;
    setPageNum(target);
    if (activeAnchor && doc && activeAnchor.documentId === doc.id) {
      setShowTextLayer(true);
    }
    const t = setTimeout(() => {
      if (activeAnchor && doc && activeAnchor.documentId === doc.id) {
        if (highlightRef.current) {
          highlightRef.current.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        } else {
          scrollToPage(activeAnchor.pageNumber);
        }
      } else if (selectedPage > 1) {
        scrollToPage(selectedPage);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [activeAnchor, doc?.id, selectedPage, scrollToPage]);

  function handleContainerScroll() {
    const container = scrollContainerRef.current;
    const map = rowElMapRef.current.size > 0 ? rowElMapRef.current : pageElMapRef.current;
    if (!container || map.size === 0) return;
    const containerTop = container.getBoundingClientRect().top;
    let closestPage = pageNum;
    let smallestDist = Infinity;
    map.forEach((el, p) => {
      const dist = Math.abs(el.getBoundingClientRect().top - containerTop - 24);
      if (dist < smallestDist) {
        smallestDist = dist;
        closestPage = p;
      }
    });
    if (closestPage !== pageNum) {
      setPageNum(closestPage);
    }
  }

  if (!doc) {
    return (
      <div className="lot-panel flex h-full min-w-0 items-center justify-center p-8 text-[13.5px] text-[#93A6C7]">
        No source documents uploaded for this matter yet.
      </div>
    );
  }

  const pageMap = new Map<number, DocumentPage>();
  for (const p of pages) pageMap.set(p.pageNumber, p);

  const hasAnchorInDoc = Boolean(activeAnchor && activeAnchor.documentId === doc.id);

  function renderPageTextContent(pObj: DocumentPage | undefined, pNum: number) {
    const rawText = pObj?.textContent || "";
    const matchOnThisPage =
      Boolean(activeAnchor) &&
      activeAnchor!.documentId === doc!.id &&
      activeAnchor!.pageNumber === pNum &&
      activeAnchor!.charStart >= 0 &&
      activeAnchor!.charEnd > activeAnchor!.charStart &&
      activeAnchor!.charEnd <= rawText.length;

    if (!rawText.trim()) {
      if (analysisRunning && doc!.ingestionStatus === "pending_ai_scan") {
        return (
          <div className="flex items-center gap-2 text-xs text-sky-200">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00A8FF]" />
            <span>AI running on this document...</span>
          </div>
        );
      }
      return (
        <p className="text-xs italic text-[#93A6C7]">
          {doc!.ingestionStatus === "pending_ai_scan"
            ? "Queued for AI scan."
            : "No legible text extracted for this page."}
        </p>
      );
    }

    if (!matchOnThisPage || !activeAnchor) {
      return (
        <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-200">
          {rawText}
        </pre>
      );
    }

    const before = rawText.slice(0, activeAnchor.charStart);
    const hit = rawText.slice(activeAnchor.charStart, activeAnchor.charEnd);
    const after = rawText.slice(activeAnchor.charEnd);
    return (
      <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-200">
        {before}
        <mark ref={highlightRef} className="ja-quote-highlight">
          {hit}
        </mark>
        {after}
      </pre>
    );
  }

  function renderTextLayerCard(pNum: number) {
    const pObj = pageMap.get(pNum);
    const isAnchoredPage = hasAnchorInDoc && activeAnchor?.pageNumber === pNum;
    const isActive = pNum === pageNum;

    return (
      <div
        data-testid={pNum === 1 ? "source-text-layer" : undefined}
        data-text-page={pNum}
        className={`min-w-0 rounded-lg border p-3 transition ${
          isAnchoredPage
            ? "border-amber-400/50 bg-amber-950/20"
            : isActive
            ? "border-[#00A8FF]/50 bg-[#081C38]/75"
            : "border-sky-400/15 bg-[#061329]"
        }`}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/10 pb-1.5">
          <span className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#00A8FF]">
            Text Layer · Page {pNum}
          </span>
          <div className="flex items-center gap-1">
            {pObj?.readabilityStatus === "ocr_completed" && (
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono-code text-[9px] uppercase text-[#00A8FF]">
                OCR
              </span>
            )}
            {(pObj?.readabilityStatus === "partial_artifacts" ||
              (pObj?.uncertainSegments && pObj.uncertainSegments.length > 0)) && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-code text-[9px] uppercase text-amber-200">
                Blurry / Verify
              </span>
            )}
            {pObj?.readabilityStatus === "unreadable" && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono-code text-[9px] uppercase text-rose-200">
                Unreadable
              </span>
            )}
          </div>
        </div>
        {pObj?.uncertainSegments && pObj.uncertainSegments.length > 0 && (
          <div className="mb-2.5 rounded border border-amber-400/35 bg-amber-950/35 p-2 text-[11px] text-amber-100">
            <p className="font-mono-code text-[10px] font-semibold uppercase text-amber-300">
              Blurry / Artifact Lines Flagged by AI
            </p>
            <ul className="mt-1 space-y-1">
              {pObj.uncertainSegments.map((seg, sIdx) => (
                <li key={sIdx} className="ja-wrap leading-snug">
                  <span className="font-medium text-white">“{seg.snippet}”</span>{" "}
                  <span className="text-amber-200/80">({seg.reason})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {renderPageTextContent(pObj, pNum)}
      </div>
    );
  }

  const currentPageObj = pageMap.get(pageNum) || pages[0];
  const nonPdfPageNums =
    pages.length > 0 ? pages.map((p) => p.pageNumber) : [1];

  return (
    <div className="lot-panel flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden text-[#F2F6FF]">
      {embeddedInAccordion ? (
        /* Slim compact control strip when embedded inside a Document Accordion row */
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(130,170,255,0.14)] bg-[#061329]/80 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {doc.originalPath && (
              <span className="lot-chip ok">
                <ShieldCheck className="h-3 w-3" />
                Original Archived
              </span>
            )}
            {doc.unreadablePages && doc.unreadablePages.length > 0 && (
              <span className="lot-chip bad">
                Blank/Illegible pp. {doc.unreadablePages.join(", ")}
              </span>
            )}
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5 font-mono-code text-slate-200">
                <button
                  type="button"
                  disabled={pageNum <= 1}
                  onClick={() => scrollToPage(Math.max(1, pageNum - 1))}
                  className="lot-btn lot-btn-sm lot-btn-ghost px-1.5 py-1"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="text-[11px]">
                  Page {pageNum} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={pageNum >= totalPages}
                  onClick={() => scrollToPage(Math.min(totalPages, pageNum + 1))}
                  className="lot-btn lot-btn-sm lot-btn-ghost px-1.5 py-1"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTextLayer((v) => !v)}
              title="Toggle side-by-side synchronized Text Layer"
              className={`lot-btn lot-btn-sm ${
                showTextLayer ? "lot-btn-primary" : "lot-btn-ghost"
              }`}
            >
              {showTextLayer ? (
                <PanelRightClose className="h-3.5 w-3.5" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" />
              )}
              <span>Text Layer</span>
            </button>

            <a
              href={`/api/matters/${matterId}/documents/${doc.id}?version=original`}
              target="_blank"
              rel="noreferrer"
              title="Download immutable archived original upload"
              className="lot-btn lot-btn-sm lot-btn-ghost"
            >
              <Download className="h-3.5 w-3.5" />
              Original
            </a>
          </div>
        </div>
      ) : (
        <>
          {/* Clean Document Switcher Toolbar (Scales cleanly from 1 to 100+ documents) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 bg-[#02050B]/85 px-3 py-2">
        <div
          ref={pickerRef}
          className="relative flex min-w-0 flex-1 items-center gap-1.5"
        >
          {documents.length > 1 && (
            <button
              type="button"
              title="Previous document"
              disabled={docIndex <= 0}
              onClick={() => onSelectDoc(documents[docIndex - 1].id, 1)}
              className="ja-btn shrink-0 rounded-md border border-sky-400/20 bg-[#081C38] p-1.5 text-[#93A6C7] hover:border-[#00A8FF] hover:text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="ja-btn flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-sky-400/25 bg-[#081C38] px-3 py-1.5 text-left text-xs hover:border-[#00A8FF]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded bg-[#02050B] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#00A8FF]">
                {docIndex + 1}/{documents.length}
              </span>
              <span className="truncate font-medium text-white">
                {doc.filename}
              </span>
            </div>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[#93A6C7] transition-transform duration-150 ${
                pickerOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {documents.length > 1 && (
            <button
              type="button"
              title="Next document"
              disabled={docIndex >= documents.length - 1}
              onClick={() => onSelectDoc(documents[docIndex + 1].id, 1)}
              className="ja-btn shrink-0 rounded-md border border-sky-400/20 bg-[#081C38] p-1.5 text-[#93A6C7] hover:border-[#00A8FF] hover:text-white disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Dropdown Searchable File List */}
          {pickerOpen && (
            <div className="ja-fade-in absolute left-0 top-full z-40 mt-1.5 w-full max-w-md rounded-xl border border-sky-400/30 bg-[#061329] p-2 shadow-2xl">
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#93A6C7]" />
                <input
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder={`Search ${documents.length} uploaded file(s)...`}
                  className="w-full rounded-lg border border-sky-400/25 bg-[#02050B] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder-[#93A6C7]/60 focus:border-[#00A8FF] focus:outline-none"
                />
              </div>
              <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                {filteredDocuments.length === 0 ? (
                  <p className="py-3 text-center text-xs text-[#93A6C7]">
                    No files match &ldquo;{docSearch}&rdquo;.
                  </p>
                ) : (
                  filteredDocuments.map((d) => {
                    const active = d.id === doc.id;
                    const bad =
                      d.ingestionStatus === "corrupt_unreadable" ||
                      d.ingestionStatus === "ocr_needed" ||
                      d.ingestionStatus === "unsupported" ||
                      d.ingestionStatus === "ai_scan_failed";
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          onSelectDoc(d.id, 1);
                          setPickerOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                          active
                            ? "bg-[#087CFF] text-white"
                            : "text-slate-200 hover:bg-[#081C38]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{d.filename}</p>
                          {d.relativePath && d.relativePath !== d.filename && (
                            <p
                              className={`truncate font-mono-code text-[10px] ${
                                active ? "text-sky-100" : "text-[#93A6C7]"
                              }`}
                            >
                              {d.relativePath}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono-code text-[9px] uppercase ${
                            active
                              ? "bg-white/20 text-white"
                              : bad
                              ? "bg-rose-500/20 text-rose-200"
                              : d.ingestionStatus === "pending_ai_scan"
                              ? "bg-sky-500/20 text-[#00A8FF]"
                              : "bg-emerald-500/20 text-emerald-300"
                          }`}
                        >
                          {d.ingestionStatus === "pending_ai_scan" && analysisRunning
                            ? "AI running"
                            : documentStatusLabel(d.ingestionStatus)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowTextLayer((v) => !v)}
            title="Toggle side-by-side synchronized Text Layer"
            className={`ja-btn inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
              showTextLayer
                ? "border-[#00A8FF] bg-[#087CFF]/20 text-[#00A8FF]"
                : "border-sky-400/25 bg-[#081C38] text-[#93A6C7] hover:text-white"
            }`}
          >
            {showTextLayer ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span>Text Layer</span>
          </button>

          <a
            href={`/api/matters/${matterId}/documents/${doc.id}?version=original`}
            target="_blank"
            rel="noreferrer"
            title="Download immutable archived original upload"
            className="ja-btn inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-[#081C38] px-2.5 py-1.5 text-[11px] font-medium text-[#93A6C7] hover:border-[#00A8FF] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Original
          </a>
        </div>
      </div>

      {/* Document metadata, archive status & jump controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 bg-[#061329] px-4 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {doc.docKind === "correspondence" ? (
            <Mail className="h-4 w-4 shrink-0 text-[#00A8FF]" />
          ) : doc.docKind === "invoice_ledger" ? (
            <Table2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : isImage ? (
            <ImageIcon className="h-4 w-4 shrink-0 text-[#00A8FF]" />
          ) : (
            <FileText className="h-4 w-4 shrink-0 text-[#93A6C7]" />
          )}
          <span className="ja-wrap min-w-0 max-w-full font-semibold text-white sm:max-w-[300px]">
            {doc.filename}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
              doc.ingestionStatus === "parsed_ok" ||
              doc.ingestionStatus === "ocr_completed"
                ? "bg-emerald-500/20 text-emerald-300"
                : doc.ingestionStatus === "pending_ai_scan"
                ? "bg-[#087CFF]/20 text-[#00A8FF]"
                : doc.ingestionStatus === "duplicate"
                ? "bg-slate-700/50 text-slate-300"
                : "bg-rose-500/20 text-rose-200"
            }`}
          >
            {doc.ingestionStatus === "pending_ai_scan" && analysisRunning
              ? "AI running"
              : documentStatusLabel(doc.ingestionStatus)}
          </span>
          {doc.originalPath && (
            <span className="hidden items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono-code text-[10px] text-emerald-300 xl:inline-flex">
              <ShieldCheck className="h-3 w-3" />
              Original Archived
            </span>
          )}
          {doc.unreadablePages && doc.unreadablePages.length > 0 && (
            <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono-code text-[10px] text-rose-200">
              Blank/Illegible pp. {doc.unreadablePages.join(", ")}
            </span>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex shrink-0 items-center gap-1.5 font-mono-code text-slate-200">
            <button
              type="button"
              disabled={pageNum <= 1}
              onClick={() => scrollToPage(Math.max(1, pageNum - 1))}
              className="rounded border border-sky-400/25 bg-[#081C38] p-1 hover:border-[#00A8FF] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span>
              Page {pageNum} / {totalPages}
            </span>
            <button
              type="button"
              disabled={pageNum >= totalPages}
              onClick={() => scrollToPage(Math.min(totalPages, pageNum + 1))}
              className="rounded border border-sky-400/25 bg-[#081C38] p-1 hover:border-[#00A8FF] disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
        </>
      )}

      {/* Active Quote Callout */}
      {hasAnchorInDoc && activeAnchor && (
        <div className="ja-wrap min-w-0 border-b border-amber-400/30 bg-amber-950/40 px-4 py-2 text-xs text-amber-100">
          <span className="font-mono-code font-semibold uppercase text-amber-300">
            Anchored Quote ({activeAnchor.matchConfidence}) · Page{" "}
            {activeAnchor.pageNumber}:
          </span>{" "}
          “{activeAnchor.verbatimQuote}”
        </div>
      )}

      {/* Single Synchronized Scroll Viewport: Every page pairs Source (left) with its Text Layer (right) */}
      <div
        ref={scrollContainerRef}
        onScroll={handleContainerScroll}
        className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto bg-[#02050B]/75 p-3.5"
      >
        {doc.ingestionStatus === "corrupt_unreadable" ||
        doc.ingestionStatus === "unsupported" ? (
          <div className="rounded-lg border border-rose-400/35 bg-rose-950/35 p-4 text-sm text-rose-100">
            <p className="font-semibold text-white">
              Unreadable / Unsupported File Flagged in Coverage Ledger
            </p>
            <p className="mt-1 text-xs text-rose-200">{doc.statusNote}</p>
          </div>
        ) : doc.ingestionStatus === "duplicate" ? (
          <div className="rounded-lg border border-sky-400/20 bg-[#061329] p-4 text-sm text-slate-200">
            <p className="font-semibold text-white">Deduplicated Record</p>
            <p className="mt-1 text-xs text-[#93A6C7]">{doc.statusNote}</p>
          </div>
        ) : null}

        {/* Continuous Synchronized Multi-Page PDF + Side-by-Side Text Layer Rows */}
        {isPdf && (
          <div className="space-y-4">
            {pdfLoadErr ? (
              <div className="rounded-lg border border-rose-400/35 bg-rose-950/35 p-4 text-xs text-rose-200">
                {pdfLoadErr}
              </div>
            ) : !activePdfState ? (
              <div className="rounded-lg border border-sky-400/20 bg-[#061329] p-6 text-center font-mono-code text-xs text-[#93A6C7]">
                Loading continuous PDF reader...
              </div>
            ) : (
              Array.from(
                { length: activePdfState.numPages },
                (_, idx) => idx + 1
              ).map((p) => (
                <div
                  key={`${doc.id}-sync-row-${p}`}
                  ref={(el) => registerRowEl(p, el)}
                  data-synchronized-row={p}
                  className={`lot-view-enter transition-all duration-300 ${
                    showTextLayer
                      ? "grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-12"
                      : "grid min-w-0 grid-cols-1"
                  }`}
                >
                  <div
                    className={
                      showTextLayer ? "min-w-0 md:col-span-7" : "min-w-0"
                    }
                  >
                    <PdfPageCanvas
                      pdfProxy={activePdfState.proxy}
                      pageNumber={p}
                      readabilityStatus={pageMap.get(p)?.readabilityStatus}
                      uncertainCount={
                        pageMap.get(p)?.uncertainSegments?.length || 0
                      }
                      isActivePage={p === pageNum}
                      priorityRender={
                        Math.abs(p - pageNum) <= 1 ||
                        (hasAnchorInDoc && activeAnchor?.pageNumber === p)
                      }
                      onRegisterEl={registerPdfPageEl}
                    />
                  </div>
                  {showTextLayer && (
                    <div className="lot-text-layer-enter min-w-0 md:col-span-5">
                      {renderTextLayerCard(p)}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Non-PDF Synchronized View (Images, EML, CSV, DOCX, TXT) */}
        {!isPdf && (
          <div
            className={
              showTextLayer
                ? "grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-12"
                : "grid min-w-0 grid-cols-1 gap-3"
            }
          >
            <div
              className={
                showTextLayer
                  ? "min-w-0 space-y-3 md:col-span-7"
                  : "min-w-0 space-y-3"
              }
            >
              {isImage && (
                <div className="rounded-lg border border-sky-400/20 bg-[#061329] p-3">
                  <p className="mb-2 font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
                    Original Image Preview (Working Copy)
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/matters/${matterId}/documents/${doc.id}`}
                    alt={doc.filename}
                    className="mx-auto max-h-[600px] max-w-full rounded border border-sky-400/20"
                  />
                </div>
              )}

              {currentPageObj?.emailMeta && (
                <div className="rounded-lg border border-sky-400/25 bg-[#081C38]/80 p-3 text-xs text-slate-200">
                  <div className="break-words">
                    <strong className="text-white">From:</strong>{" "}
                    {currentPageObj.emailMeta.from}
                  </div>
                  <div className="break-words">
                    <strong className="text-white">To:</strong>{" "}
                    {currentPageObj.emailMeta.to}
                  </div>
                  <div className="break-words">
                    <strong className="text-white">Date:</strong>{" "}
                    {currentPageObj.emailMeta.date}
                  </div>
                  <div className="break-words">
                    <strong className="text-white">Subject:</strong>{" "}
                    {currentPageObj.emailMeta.subject}
                  </div>
                </div>
              )}

              {doc.filename.toLowerCase().endsWith(".csv") &&
                currentPageObj?.textContent && (
                  <div className="overflow-x-auto rounded-lg border border-sky-400/20 bg-[#061329] p-3">
                    <p className="mb-2 font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
                      Parsed Ledger Table
                    </p>
                    <table className="w-full border-collapse text-left text-xs text-slate-200">
                      <tbody>
                        {currentPageObj.textContent
                          .split("\n")
                          .map((line, rIdx) => {
                            const cells = line.split(",");
                            const isHighlightedRow =
                              hasAnchorInDoc &&
                              activeAnchor &&
                              line
                                .toLowerCase()
                                .includes(
                                  activeAnchor.verbatimQuote
                                    .toLowerCase()
                                    .slice(0, 20)
                                );
                            return (
                              <tr
                                key={rIdx}
                                className={
                                  rIdx === 0
                                    ? "border-b border-sky-400/25 bg-[#081C38] font-semibold text-white"
                                    : isHighlightedRow
                                    ? "border-b border-amber-400/40 bg-amber-950/40 text-amber-100"
                                    : "border-b border-sky-400/10"
                                }
                              >
                                {cells.map((c, cIdx) => (
                                  <td key={cIdx} className="px-2 py-1.5">
                                    {c}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}

              {/* Plain text/DOCX fallback card when there's no image/CSV/email visual or Text Layer is collapsed */}
              {!isImage &&
                !doc.filename.toLowerCase().endsWith(".csv") &&
                (!showTextLayer || !currentPageObj?.emailMeta) && (
                  <div className="rounded-lg border border-sky-400/20 bg-[#061329] p-4">
                    <p className="mb-2 font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
                      Document Content ({doc.filename})
                    </p>
                    {renderPageTextContent(currentPageObj, 1)}
                  </div>
                )}
            </div>

            {showTextLayer && (
              <div className="min-w-0 space-y-3 md:col-span-5">
                {nonPdfPageNums.map((pNum) => (
                  <div key={`${doc.id}-nonpdf-txt-${pNum}`}>
                    {renderTextLayerCard(pNum)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
