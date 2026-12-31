"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Highlighter,
  Loader2,
  Maximize2,
  Minus,
  PanelRightClose,
  Plus,
  RefreshCw,
  Search,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { EmptyArt } from "@/components/ui/Brand";
import { prefersLessMotion } from "@/lib/client/motion";
import { Leaves } from "@/components/ui/Leaves";
import type {
  DocumentPage,
  SourceQuoteAnchor,
  UploadedDocument,
} from "@/lib/domain/types";
import { usePdfDocument, usePdfPageSizes } from "@/components/workspace/usePdfDocument";
import { CSS_PX_PER_PT, PdfPreviewPage } from "./PdfPreviewPage";
import { useDismissableMenu } from "./useDismissableMenu";
import { usePageScroll } from "./usePageScroll";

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
  /** Addresses of PDFs made on request, by document id. */
  addresses?: Record<string, string>;
  /** Changes each time evidence is opened, so small screens can show it at once. */
  openRequest?: number;
  /** Shown over the page, like the File Index. The same viewer, so nothing in it resets. */
  enlarged: boolean;
  onEnlargedChange: (enlarged: boolean) => void;
  onCollapse?: () => void;
}

/** Below this width the viewer is under the text, so evidence opens over it. */
const STACKED = "(max-width: 1023px)";

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300];

/** True when the passage's place in the page's text is known and still fits it. */
function canMark(anchor: SourceQuoteAnchor, text = ""): boolean {
  return (
    anchor.charStart >= 0 && anchor.charEnd > anchor.charStart && anchor.charEnd <= text.length
  );
}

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
  addresses,
  openRequest = 0,
  enlarged,
  onEnlargedChange,
  onCollapse,
}: DocumentPreviewPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const textMarkRef = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [imageWidth, setImageWidth] = useState<number | null>(null);
  /** Counts the times someone asked to go back to the cited passage. */
  const [passageRequest, setPassageRequest] = useState(0);
  /** Percent of actual size, or "fit" to follow the panel's width. */
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [docSearch, setDocSearch] = useState("");
  /** The words of a file, or the file itself. */
  const [view, setView] = useState<"text" | "original">("text");
  /** What is being typed into the page box, until it is a real page. */
  const [originalFor, setOriginalFor] = useState<string | null>(null);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  /** Keeps the viewer's place in the page while it is shown over it. */
  const [heldHeight, setHeldHeight] = useState<number>();
  /** Where the reader was when they opened a source, so they can go back to it. */
  const [cameFrom, setCameFrom] = useState<{ el: Element | null; y: number } | null>(null);
  /** Whether the words of a passage were found on its PDF page. */
  const [placed, setPlaced] = useState<{ anchor: SourceQuoteAnchor | null; ok: boolean }>();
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

  const address = doc ? addresses?.[doc.id] : undefined;
  const { pdf, error: pdfError, retry } = usePdfDocument(
    matterId,
    // Fetched once the original is asked for, then kept.
    doc && isPdf && (address || originalFor === doc.id) ? doc.id : null,
    address
  );
  const sizes = usePdfPageSizes(pdf);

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
  const textOf = (n: number) => pages.find((p) => p.pageNumber === n);
  const hasText = pages.some((p) => p.textContent.trim());
  const anchor =
    doc && activeAnchor?.documentId === doc.id ? activeAnchor : null;
  // A PDF made on request has no saved words. Other files, such as email, are only words here.
  const hasViews = !address && (isPdf || isImage);
  const textOnly = hasViews && view === "text";
  const scanned = !address && Boolean(doc?.ocrPages?.length || (isImage && hasText));
  const request = `${openRequest}.${passageRequest}`;
  const showPassage = usePageScroll({
    stage,
    docId: doc?.id,
    page,
    request,
    layout: [stageWidth, zoom, textOnly, totalPages, sizes?.map((s) => s.height / s.width).join()].join("|"),
    onPageChange,
  });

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

  useEffect(() => {
    setImageWidth(null);
    setPageDraft(null);
  }, [doc?.id]);

  // Reading starts with the words. A citation is there to be checked, so it opens the original.
  const cited = Boolean(activeAnchor && activeAnchor.documentId === doc?.id);
  useLayoutEffect(() => {
    setView(cited ? "original" : "text");
    // Each time a file or a source is opened, not when someone switches the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, openRequest]);
  useLayoutEffect(() => {
    if (view === "original" && doc) setOriginalFor(doc.id);
  }, [view, doc?.id]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!openRequest || !panel) return;
    const from = document.activeElement;
    // Following one source after another still leads back to the first place.
    if (!panel.contains(from)) {
      setCameFrom({ el: from === document.body ? null : from, y: window.scrollY });
    }
    if (window.matchMedia(STACKED).matches) {
      enlarge(from as HTMLElement | null);
    } else {
      const box = panel.getBoundingClientRect();
      // Opened from further down the case, such as the timeline.
      if (box.bottom < 200 || box.top > window.innerHeight - 200) {
        panel.scrollIntoView({ block: "center", behavior: prefersLessMotion() ? "instant" : "smooth" });
      }
    }
    panel.focus({ preventScroll: true });
  }, [openRequest]);

  function enlarge(returnTo: HTMLElement | null) {
    returnFocusRef.current = returnTo;
    setHeldHeight(panelRef.current?.offsetHeight);
    onEnlargedChange(true);
  }

  function goBack() {
    const { el, y } = cameFrom!;
    setCameFrom(null);
    returnFocusRef.current = null;
    onEnlargedChange(false);
    const behavior = prefersLessMotion() ? "instant" : "smooth";
    if (el instanceof HTMLElement && el.isConnected) {
      el.focus({ preventScroll: true });
      const box = el.getBoundingClientRect();
      if (box.top < 90 || box.bottom > window.innerHeight - 20) {
        el.scrollIntoView({ block: "center", behavior });
      }
    } else {
      window.scrollTo({ top: y, behavior });
    }
  }

  // Closing brings people back to the exact line they came from.
  useEffect(() => {
    if (enlarged || !returnFocusRef.current) return;
    returnFocusRef.current.focus({ preventScroll: true });
    returnFocusRef.current = null;
  }, [enlarged]);

  useEffect(() => {
    const mark = textMarkRef.current;
    const paper = mark?.closest<HTMLElement>("[data-preview-page]");
    if (!anchor || !mark || !paper) return;
    const box = paper.getBoundingClientRect();
    showPassage(anchor.pageNumber, (mark.getBoundingClientRect().top - box.top) / box.height);
  }, [anchor, request, textOnly, showPassage]);

  useEffect(() => {
    if (!enlarged) return;
    const { overflow, paddingRight } = document.body.style;
    // The page keeps its width when its scrollbar goes, so nothing behind moves.
    const bar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (bar > 0) document.body.style.paddingRight = `${bar}px`;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !picker.open) onEnlargedChange(false);
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], input, [tabindex='0']"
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
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enlarged, picker.open]);

  if (!doc) {
    return (
      <section aria-label="Documents" className="cp-viewer cp-viewer-empty">
        <EmptyArt name="documents" />
        <h2>Your case documents will appear here.</h2>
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
          {uploading ? "Uploading…" : "Upload Document"}
        </button>
      </section>
    );
  }

  const goToPage = (typed: string) => {
    const next = Number.parseInt(typed, 10);
    if (next >= 1 && next <= totalPages) onPageChange(next);
    setPageDraft(null);
  };

  // Images have no print size, so their "actual size" is one image pixel per CSS pixel.
  const naturalWidth = isPdf ? (sizes ? sizes[0].width * CSS_PX_PER_PT : null) : imageWidth;
  const scalable = (isPdf && !pdfError) || isImage;
  const zoomPercent =
    zoom !== "fit"
      ? zoom
      : scalable && naturalWidth && stageWidth
      ? Math.max(1, Math.round((stageWidth / naturalWidth) * 100))
      : 100;
  const widthOf = (natural: number | null) =>
    zoom === "fit" ? stageWidth || null : natural ? Math.round((natural * zoom) / 100) : null;
  // Undefined while a PDF is still being searched. A picture has no words to match,
  // and words that can't be found are never guessed at.
  const highlighted = !anchor
    ? undefined
    : isPdf && !pdfError && !textOnly
      ? placed?.anchor === anchor
        ? placed.ok
        : undefined
      : (!isImage || textOnly) && !blocked && canMark(anchor, textOf(anchor.pageNumber)?.textContent);
  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1);
  const zoomOut = [...ZOOM_STEPS].reverse().find((z) => z < zoomPercent);
  const zoomIn = ZOOM_STEPS.find((z) => z > zoomPercent);

  const query = docSearch.trim().toLowerCase();
  const listed = query
    ? documents.filter((d) =>
        `${d.filename} ${d.relativePath ?? ""}`.toLowerCase().includes(query)
      )
    : documents;

  function renderText() {
    if (hasText) return pageNumbers.map(renderTextPage);
    return (
      <p className="cp-viewer-note">
        {doc!.ingestionStatus === "pending_ai_scan"
          ? analysisRunning
            ? "We're reading this document now. Its text will appear here shortly."
            : "This document is waiting to be read."
          : hasViews
            ? "There is no readable text in this file."
            : "There is no readable text in this document. Download it to see the original."}
        {hasViews && (
          <button type="button" onClick={() => setView("original")}>
            Show original
          </button>
        )}
      </p>
    );
  }

  function renderTextPage(n: number) {
    const pageText = textOf(n);
    const text = pageText?.textContent ?? "";
    if (!text.trim()) {
      return (
        <p key={n} data-preview-page={n} className="cp-viewer-note">
          There is no readable text on page {n}. {hasViews ? "Show the original" : "Download the document"} to see it.
        </p>
      );
    }
    const anchorHere = anchor?.pageNumber === n ? anchor : null;
    const inRange = anchorHere && canMark(anchorHere, text);
    const meta = pageText?.emailMeta;
    const isCsv = hasExtension(doc!, /\.csv$/i);
    return (
      <article
        key={n}
        className="cp-paper cp-paper-text"
        data-preview-page={n}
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
    <div className="cp-viewer-place" style={enlarged ? { height: heldHeight } : undefined}>
    {enlarged && <div className="cp-viewer-back" aria-hidden="true" onMouseDown={() => onEnlargedChange(false)} />}
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={`Document viewer: ${doc.filename}`}
      {...(enlarged ? { role: "dialog", "aria-modal": true } : {})}
      className={`cp-viewer${enlarged ? " fullscreen" : ""}`}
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
              <Leaves like="menu" />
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
                  <p className="cp-menu-empty">We couldn&rsquo;t find anything matching that search.</p>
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
        <div className="cp-viewer-size">
          <button
            type="button"
            onClick={(e) => (enlarged ? onEnlargedChange(false) : enlarge(e.currentTarget))}
            className="cp-viewer-act"
          >
            {enlarged ? <X className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
            {enlarged ? "Close" : "Enlarge"}
          </button>
          {onCollapse && !enlarged && (
            <button
              type="button"
              aria-expanded="true"
              onClick={onCollapse}
              title="Collapse the document viewer"
              className="cp-viewer-act cp-viewer-collapse"
            >
              <PanelRightClose className="h-4 w-4" aria-hidden="true" />
              Collapse
            </button>
          )}
        </div>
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
          <label className="cp-page-box">
            <span className="sr-only">Page number</span>
            <input
              inputMode="numeric"
              value={pageDraft ?? String(page)}
              onChange={(e) => setPageDraft(e.target.value.replace(/\D/g, "").slice(0, 5))}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => goToPage(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") goToPage(e.currentTarget.value);
              }}
            />
            <span aria-hidden="true">/</span>
            <span>
              <span className="sr-only">of </span>
              {totalPages}
            </span>
          </label>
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
          <span>
            <span className="sr-only">Zoom </span>
            {zoomPercent}%
          </span>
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
          {hasViews && (
            <button
              type="button"
              onClick={() => setView(textOnly ? "original" : "text")}
              title={
                textOnly
                  ? "Show the file as it was uploaded"
                  : scanned
                    ? "Show the words we read from this scan"
                    : "Show the words in this file"
              }
              className="cp-fit"
            >
              {textOnly ? "Show original" : "Text layer"}
            </button>
          )}
        </div>
        <div>
          <a
            href={
              address
                ? address.replace(/[?&]inline=1/, "")
                : `/api/matters/${matterId}/documents/${doc.id}?version=original`
            }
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
            <strong>{highlighted ? `Highlighted on page ${anchor.pageNumber}` : `Page ${anchor.pageNumber}`}</strong>{" "}
            “{anchor.verbatimQuote}”
            {highlighted === false && (
              <small>We can only point to the page. The exact place on it isn&rsquo;t marked.</small>
            )}
          </p>
          {anchor.pageNumber !== page && (
            <button
              type="button"
              onClick={() => {
                onPageChange(anchor.pageNumber);
                setPassageRequest((v) => v + 1);
              }}
            >
              Go to passage
            </button>
          )}
          {cameFrom && (
            <button type="button" onClick={goBack} title="Go back to where you were reading">
              <Undo2 aria-hidden="true" />
              Back
            </button>
          )}
        </div>
      )}

      <div
        ref={setStage}
        className="cp-viewer-stage"
        tabIndex={0}
        role="region"
        aria-label="Document pages"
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
        ) : textOnly ? (
          renderText()
        ) : isPdf && !pdfError ? (
          pdf && sizes && stage ? (
            sizes.map((size, i) => (
              <PdfPreviewPage
                key={`${doc.id}-${i}`}
                pdfProxy={pdf.proxy}
                pageNumber={i + 1}
                width={widthOf(size.width * CSS_PX_PER_PT)}
                aspect={size.height / size.width}
                stage={stage}
                quote={anchor?.pageNumber === i + 1 ? anchor.verbatimQuote : undefined}
                request={request}
                onQuoteFound={(n, part) => {
                  setPlaced((was) => (was?.anchor === anchor && was.ok ? was : { anchor, ok: true }));
                  showPassage(n, part);
                }}
                onQuoteMissing={() => setPlaced({ anchor, ok: false })}
              />
            ))
          ) : (
            <p role="status" className="cp-viewer-note">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Opening your document…
            </p>
          )
        ) : isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/matters/${matterId}/documents/${doc.id}`}
            alt={doc.filename}
            onLoad={(e) => setImageWidth(e.currentTarget.naturalWidth)}
            className="cp-paper"
            style={{ width: widthOf(imageWidth) ?? "100%", maxWidth: "none" }}
          />
        ) : (
          <>
            {isPdf && pdfError && (
              <p role="alert" className="cp-viewer-note bad">
                {pdfError}
                {hasText ? " Showing its text instead." : ""}
                <button type="button" onClick={retry}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
              </p>
            )}
            {(!isPdf || hasText) && renderText()}
          </>
        )}
      </div>
    </section>
    </div>
  );
}
