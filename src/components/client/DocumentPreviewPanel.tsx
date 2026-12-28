"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Highlighter,
  Loader2,
  Maximize,
  Minimize,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import type {
  DocumentPage,
  SourceQuoteAnchor,
  UploadedDocument,
} from "@/lib/domain/types";
import { usePdfDocument } from "@/components/workspace/usePdfDocument";
import { CSS_PX_PER_PT, PdfPreviewPage } from "./PdfPreviewPage";
import { useDismissableMenu } from "./useDismissableMenu";

interface DocumentPreviewPanelProps {
  matterId: string;
  documents: UploadedDocument[];
  pagesByDocument: Record<string, DocumentPage[]>;
  selectedDocId: string | null;
  selectedPage: number;
  activeAnchor: SourceQuoteAnchor | null;
  analysisRunning: boolean;
  uploading: boolean;
  onSelectDocument: (docId: string) => void;
  onPageChange: (page: number) => void;
  onUpload: () => void;
  onViewAll: () => void;
}

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300];

function hasExtension(doc: UploadedDocument, pattern: RegExp): boolean {
  return pattern.test(doc.filename);
}

export function DocumentPreviewPanel({
  matterId,
  documents,
  pagesByDocument,
  selectedDocId,
  selectedPage,
  activeAnchor,
  analysisRunning,
  uploading,
  onSelectDocument,
  onPageChange,
  onUpload,
  onViewAll,
}: DocumentPreviewPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const textMarkRef = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [pageWidthPt, setPageWidthPt] = useState<number | null>(null);
  /** Percent of actual size, or "fit" to follow the panel's width. */
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [fullscreen, setFullscreen] = useState(false);
  const [docSearch, setDocSearch] = useState("");
  const picker = useDismissableMenu();

  const doc = documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;
  const blocked =
    doc?.ingestionStatus === "corrupt_unreadable" ||
    doc?.ingestionStatus === "unsupported";
  const isPdf = Boolean(
    doc && !blocked && (hasExtension(doc, /\.pdf$/i) || doc.mimeType === "application/pdf")
  );
  const isImage = Boolean(
    doc &&
      !blocked &&
      (hasExtension(doc, /\.(png|jpe?g|webp|gif)$/i) || doc.mimeType.startsWith("image/"))
  );

  const { pdf, error: pdfError, retry } = usePdfDocument(
    matterId,
    doc && isPdf ? doc.id : null
  );

  const pages = useMemo(
    () =>
      doc
        ? [...(pagesByDocument[doc.id] || [])].sort(
            (a, b) => a.pageNumber - b.pageNumber
          )
        : [],
    [doc, pagesByDocument]
  );
  const totalPages = Math.max(
    pdf?.numPages ?? 0,
    isPdf && !pdf ? doc?.pageCount ?? 1 : 0,
    pages.length,
    1
  );
  const page = Math.min(Math.max(selectedPage || 1, 1), totalPages);
  const pageText = pages.find((p) => p.pageNumber === page);
  const anchor =
    doc && activeAnchor?.documentId === doc.id ? activeAnchor : null;
  const anchorHere = anchor?.pageNumber === page ? anchor : null;

  useEffect(() => {
    if (!stage) return;
    const measure = () => {
      const style = getComputedStyle(stage);
      setStageWidth(
        Math.floor(
          stage.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight)
        )
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);

  // A new page or document starts at its top (a highlight then scrolls to itself).
  useEffect(() => {
    stage?.scrollTo({ top: 0, left: 0 });
  }, [stage, doc?.id, page]);

  useEffect(() => {
    setPageWidthPt(null);
  }, [doc?.id]);

  useEffect(() => {
    if (!anchorHere || !stage || !textMarkRef.current) return;
    const delta =
      textMarkRef.current.getBoundingClientRect().top -
      stage.getBoundingClientRect().top;
    stage.scrollBy({ top: delta - stage.clientHeight / 3 });
  }, [anchorHere, stage]);

  useEffect(() => {
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !picker.open) setFullscreen(false);
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], input"
        )
      );
      const edge = e.shiftKey ? focusable[0] : focusable[focusable.length - 1];
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? focusable[focusable.length - 1] : focusable[0])?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [fullscreen, picker.open]);

  if (!doc) {
    return (
      <section aria-label="Documents" className="cp-viewer cp-viewer-empty">
        <FileText className="h-8 w-8" aria-hidden="true" />
        <h2>No documents yet</h2>
        <p>Upload a contract, email, invoice or notice and you can read it right here.</p>
        <button
          type="button"
          onClick={onUpload}
          disabled={uploading}
          className="lot-btn lot-btn-primary"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          {uploading ? "Uploading..." : "Upload Document"}
        </button>
      </section>
    );
  }

  // Images have no print size, so their "actual size" is one image pixel per CSS pixel.
  const naturalWidth = pageWidthPt
    ? pageWidthPt * (isPdf ? CSS_PX_PER_PT : 1)
    : null;
  const scalable = (isPdf && !pdfError) || isImage;
  const zoomPercent =
    zoom !== "fit"
      ? zoom
      : scalable && naturalWidth && stageWidth
      ? Math.max(1, Math.round((stageWidth / naturalWidth) * 100))
      : 100;
  const displayWidth =
    zoom === "fit"
      ? stageWidth || null
      : naturalWidth
      ? Math.round((naturalWidth * zoom) / 100)
      : null;
  const zoomOut = [...ZOOM_STEPS].reverse().find((z) => z < zoomPercent);
  const zoomIn = ZOOM_STEPS.find((z) => z > zoomPercent);

  const query = docSearch.trim().toLowerCase();
  const listed = query
    ? documents.filter((d) =>
        `${d.filename} ${d.relativePath ?? ""}`.toLowerCase().includes(query)
      )
    : documents;

  function renderTextPage() {
    const text = pageText?.textContent ?? "";
    if (!text.trim()) {
      return (
        <p className="cp-viewer-note">
          {doc!.ingestionStatus === "pending_ai_scan"
            ? analysisRunning
              ? "We're reading this document now. Its text will appear here shortly."
              : "This document is waiting to be read."
            : "There is no readable text on this page. Download the document to see the original."}
        </p>
      );
    }
    const inRange =
      anchorHere &&
      anchorHere.charStart >= 0 &&
      anchorHere.charEnd > anchorHere.charStart &&
      anchorHere.charEnd <= text.length;
    const meta = pageText?.emailMeta;
    const isCsv = hasExtension(doc!, /\.csv$/i);
    return (
      <article
        className="cp-paper cp-paper-text"
        data-preview-page={page}
        style={{ fontSize: `${(14 * zoomPercent) / 100}px` }}
      >
        {meta && (
          <dl>
            {(["from", "to", "date", "subject"] as const).map(
              (k) =>
                meta[k] && (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{meta[k]}</dd>
                  </div>
                )
            )}
          </dl>
        )}
        {isCsv && !inRange ? (
          <table>
            <tbody>
              {text
                .split("\n")
                .filter((line) => line.trim())
                .map((line, r) => (
                  <tr key={r}>
                    {line.split(",").map((cell, c) =>
                      r === 0 ? (
                        <th key={c} scope="col">
                          {cell}
                        </th>
                      ) : (
                        <td key={c}>{cell}</td>
                      )
                    )}
                  </tr>
                ))}
            </tbody>
          </table>
        ) : inRange ? (
          <pre>
            {text.slice(0, anchorHere.charStart)}
            <mark ref={textMarkRef} className="ja-quote-highlight">
              {text.slice(anchorHere.charStart, anchorHere.charEnd)}
            </mark>
            {text.slice(anchorHere.charEnd)}
          </pre>
        ) : (
          <pre>{text}</pre>
        )}
      </article>
    );
  }

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={`Document viewer: ${doc.filename}`}
      {...(fullscreen ? { role: "dialog", "aria-modal": true } : {})}
      className={`cp-viewer${fullscreen ? " fullscreen" : ""}`}
      data-testid="document-preview"
    >
      <div className="cp-viewer-head">
        <div ref={picker.rootRef} className="relative min-w-0">
          <button
            ref={picker.triggerRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={picker.open}
            aria-label={`${doc.filename}. Choose a document`}
            onClick={() => picker.setOpen((v) => !v)}
            className="cp-viewer-name"
          >
            <FileText className="h-[18px] w-[18px]" aria-hidden="true" />
            <span title={doc.filename}>{doc.filename}</span>
            <ChevronDown
              className={`cp-chevron${picker.open ? " open" : ""}`}
              aria-hidden="true"
            />
          </button>
          {picker.open && (
            <div className="cp-menu cp-menu-docs ja-dropdown-in">
              {documents.length > 6 && (
                <div className="cp-search">
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <input
                    type="search"
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder={`Search ${documents.length} documents`}
                    aria-label="Search documents"
                    className="lot-input has-icon"
                  />
                </div>
              )}
              <div
                role="menu"
                aria-label="Documents"
                onKeyDown={picker.onMenuKeyDown}
                className="cp-menu-scroll"
              >
                {listed.length === 0 && (
                  <p className="cp-menu-empty">No documents match that search.</p>
                )}
                {listed.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={d.id === doc.id}
                    onClick={() => {
                      picker.setOpen(false);
                      setDocSearch("");
                      onSelectDocument(d.id);
                      picker.triggerRef.current?.focus();
                    }}
                    className="cp-menu-item"
                  >
                    <span className="cp-menu-label">{d.filename}</span>
                    {d.id === doc.id && (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setFullscreen((v) => !v)}
          aria-label={fullscreen ? "Exit full screen" : "View full screen"}
          title={fullscreen ? "Exit full screen" : "Full screen"}
          className="cp-icon-btn"
        >
          {fullscreen ? (
            <Minimize className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Maximize className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      <div role="toolbar" aria-label="Document controls" className="cp-viewer-tools">
        <div>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            className="cp-icon-btn"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span aria-live="polite" aria-label={`Page ${page} of ${totalPages}`}>
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            className="cp-icon-btn"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div>
          <button
            type="button"
            disabled={!zoomOut}
            onClick={() => zoomOut && setZoom(zoomOut)}
            aria-label="Zoom out"
            className="cp-icon-btn"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span aria-label={`Zoom ${zoomPercent} percent`}>{zoomPercent}%</span>
          <button
            type="button"
            disabled={!zoomIn}
            onClick={() => zoomIn && setZoom(zoomIn)}
            aria-label="Zoom in"
            className="cp-icon-btn"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div>
          <button
            type="button"
            aria-pressed={zoom === "fit"}
            onClick={() => setZoom("fit")}
            className="cp-fit"
          >
            Fit width
          </button>
        </div>
        <div>
          <a
            href={`/api/matters/${matterId}/documents/${doc.id}?version=original`}
            download={doc.filename}
            aria-label={`Download ${doc.filename}`}
            title="Download original"
            className="cp-icon-btn"
          >
            <Download className="h-[18px] w-[18px]" aria-hidden="true" />
          </a>
        </div>
      </div>

      {anchor && (
        <div role="status" className="cp-viewer-quote">
          <Highlighter className="h-4 w-4" aria-hidden="true" />
          <p title={anchor.verbatimQuote}>
            <strong>Page {anchor.pageNumber}</strong> “{anchor.verbatimQuote}”
          </p>
          {!anchorHere && (
            <button type="button" onClick={() => onPageChange(anchor.pageNumber)}>
              Go to passage
            </button>
          )}
        </div>
      )}

      <div
        ref={setStage}
        className="cp-viewer-stage"
        tabIndex={0}
        role="region"
        aria-label="Document page"
      >
        {doc.ingestionStatus === "duplicate" && (
          <p className="cp-viewer-note">
            This is a copy of a document you already uploaded, so it is only counted once.
          </p>
        )}
        {blocked ? (
          <p className="cp-viewer-note bad">
            We couldn&rsquo;t read this file{doc.statusNote ? `: ${doc.statusNote}` : "."} Your
            original is saved and you can still download it.
          </p>
        ) : isPdf && !pdfError ? (
          pdf ? (
            <PdfPreviewPage
              pdfProxy={pdf.proxy}
              pageNumber={page}
              width={displayWidth}
              quote={anchorHere?.verbatimQuote}
              onNaturalWidth={setPageWidthPt}
            />
          ) : (
            <p role="status" className="cp-viewer-note">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading document...
            </p>
          )
        ) : isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/matters/${matterId}/documents/${doc.id}`}
            alt={doc.filename}
            onLoad={(e) => setPageWidthPt(e.currentTarget.naturalWidth)}
            className="cp-paper"
            style={{ width: displayWidth ?? "100%", maxWidth: "none" }}
          />
        ) : (
          <>
            {isPdf && pdfError && (
              <p role="alert" className="cp-viewer-note bad">
                {pdfError}
                {pageText?.textContent.trim() ? " Showing its text instead." : ""}
                <button type="button" onClick={retry}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
              </p>
            )}
            {(!isPdf || pageText?.textContent.trim()) && renderTextPage()}
          </>
        )}
      </div>

      <div className="cp-viewer-foot">
        <button type="button" onClick={onViewAll} className="cp-link">
          View All Documents ({documents.length})
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
