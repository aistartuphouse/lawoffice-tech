"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  FileText,
  FolderPlus,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type {
  DocumentPage,
  SourceQuoteAnchor,
  UploadedDocument,
} from "@/lib/domain/types";
import { documentStatusLabel } from "@/lib/domain/document-status";
import { SourceViewer } from "./SourceViewer";

interface DocumentsVaultViewProps {
  matterId: string;
  documents: UploadedDocument[];
  pagesByDocument: Record<string, DocumentPage[]>;
  selectedDocId: string | null;
  selectedPage: number;
  activeAnchor: SourceQuoteAnchor | null;
  viewerOpen: boolean;
  analysisRunning: boolean;
  analysisPhase?: string;
  defaultShowTextLayer: boolean;
  compactMode?: boolean;
  showRetryScanButtons?: boolean;
  busyAction?: string | null;
  onOpenViewer: (docId: string, page?: number) => void;
  onCloseViewer: () => void;
  onSelectDoc: (docId: string, page?: number) => void;
  onOpenUploadModal: () => void;
  onRetryScanDoc?: (docId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function docExt(filename: string): string {
  const parts = filename.split(".");
  return parts.length > 1
    ? parts[parts.length - 1].slice(0, 4).toUpperCase()
    : "FILE";
}

export function DocumentsVaultView({
  matterId,
  documents,
  pagesByDocument,
  selectedDocId,
  selectedPage,
  activeAnchor,
  viewerOpen,
  analysisRunning,
  analysisPhase,
  defaultShowTextLayer,
  compactMode = false,
  showRetryScanButtons = false,
  busyAction,
  onOpenViewer,
  onCloseViewer,
  onSelectDoc,
  onOpenUploadModal,
  onRetryScanDoc,
}: DocumentsVaultViewProps) {
  const expandedRef = useRef<HTMLDivElement>(null);

  // Keep the closing document mounted long enough for the CSS accordion collapse animation to finish
  const [renderedDocId, setRenderedDocId] = useState<string | null>(
    viewerOpen ? selectedDocId : null
  );

  useEffect(() => {
    if (viewerOpen && selectedDocId) {
      setRenderedDocId(selectedDocId);
      return;
    }
    if (!viewerOpen && renderedDocId) {
      const timer = window.setTimeout(() => {
        setRenderedDocId(null);
      }, 340);
      return () => window.clearTimeout(timer);
    }
  }, [viewerOpen, selectedDocId, renderedDocId]);

  // Scroll the newly expanded document gently into view when opened
  useEffect(() => {
    if (viewerOpen && selectedDocId && expandedRef.current) {
      const timer = window.setTimeout(() => {
        expandedRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [viewerOpen, selectedDocId]);

  if (documents.length === 0) {
    return (
      <div className="lot-empty-card">
        <FileText className="mx-auto mb-3 h-7 w-7 text-[#5F7398]" />
        <div className="big">No documents uploaded yet</div>
        <p>
          Upload contracts, emails, invoices, or folders to inspect original
          pages and extracted text right here.
        </p>
        <button
          type="button"
          onClick={onOpenUploadModal}
          className="lot-btn lot-btn-primary mt-5"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          Upload Files
        </button>
      </div>
    );
  }

  return (
    <div className={compactMode ? "space-y-1.5" : "space-y-3"}>
      {documents.map((doc) => {
        const isExpanded = viewerOpen && selectedDocId === doc.id;
        const shouldMountViewer = isExpanded || renderedDocId === doc.id;
        const statusText = documentStatusLabel(doc.ingestionStatus);
        const chipTone =
          doc.ingestionStatus === "parsed_ok" ||
          doc.ingestionStatus === "ocr_completed"
            ? "ok"
            : doc.ingestionStatus === "pending_ai_scan"
            ? "ai"
            : doc.ingestionStatus === "duplicate"
            ? ""
            : "warn";
        const canRetry =
          showRetryScanButtons &&
          onRetryScanDoc &&
          (doc.ingestionStatus === "pending_ai_scan" ||
            doc.ingestionStatus === "ai_scan_failed" ||
            doc.ingestionStatus === "corrupt_unreadable" ||
            doc.ingestionStatus === "ocr_needed");
        const isRetrying = busyAction === `scan-doc-${doc.id}`;

        return (
          <div
            key={doc.id}
            ref={isExpanded ? expandedRef : undefined}
            className={`lot-panel overflow-hidden transition-all duration-300${
              isExpanded ? " border-[rgba(0,168,255,0.42)] shadow-lg" : ""
            }`}
          >
            {/* Document Accordion Row */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={isExpanded}
              onClick={() => {
                if (isExpanded) {
                  onCloseViewer();
                } else {
                  onOpenViewer(doc.id, 1);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (isExpanded) {
                    onCloseViewer();
                  } else {
                    onOpenViewer(doc.id, 1);
                  }
                }
              }}
              className={`flex flex-wrap items-center justify-between transition-colors duration-200 cursor-pointer ${
                compactMode ? "gap-2.5 px-3.5 py-2.5" : "gap-4 px-5 py-4"
              } ${
                isExpanded
                  ? "bg-[#081C38]/55 border-b border-[rgba(130,170,255,0.16)]"
                  : "hover:bg-[#081C38]/35"
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <span className="lot-mono flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgba(130,170,255,0.2)] bg-[#02050B] text-[10px] font-medium tracking-wider text-[#00A8FF] transition-transform duration-200">
                  {docExt(doc.filename)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14.5px] font-medium text-[#F2F6FF]">
                    {doc.filename}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#93A6C7]">
                    <span>
                      {doc.pageCount || 1} page
                      {(doc.pageCount || 1) === 1 ? "" : "s"}
                    </span>
                    <span>{formatBytes(doc.sizeBytes)}</span>
                    {doc.relativePath && doc.relativePath !== doc.filename && (
                      <span className="truncate text-[#5F7398]">
                        {doc.relativePath}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div
                className="flex flex-wrap items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <span className={`lot-chip ${chipTone}`}>
                  {doc.ingestionStatus === "pending_ai_scan" &&
                    analysisRunning && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                  {statusText}
                </span>

                {canRetry && (
                  <button
                    type="button"
                    disabled={isRetrying || analysisRunning}
                    onClick={() => onRetryScanDoc(doc.id)}
                    className="lot-btn lot-btn-sm lot-btn-ghost"
                    title="Scan this file with AI"
                  >
                    <RefreshCw
                      className={`h-3 w-3${isRetrying ? " animate-spin" : ""}`}
                    />
                    Scan
                  </button>
                )}

                <a
                  href={`/api/matters/${matterId}/documents/${doc.id}?download=1`}
                  className="lot-btn lot-btn-sm lot-btn-ghost px-2.5"
                  title="Download original file"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    if (isExpanded) {
                      onCloseViewer();
                    } else {
                      onOpenViewer(doc.id, 1);
                    }
                  }}
                  className={`lot-btn lot-btn-sm ${
                    isExpanded ? "lot-btn-ghost" : "lot-btn-primary"
                  }`}
                >
                  <span>{isExpanded ? "Close" : "Open"}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-300 ${
                      isExpanded ? "rotate-180" : "rotate-0"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Smoothly Animated Open & Close Accordion Viewer */}
            <div className={`lot-accordion${isExpanded ? " open" : ""}`}>
              <div className="lot-accordion-inner">
                {shouldMountViewer && (
                  <div className="h-[640px] min-w-0 bg-[#02050B]/55 p-3">
                    <SourceViewer
                      embeddedInAccordion
                      matterId={matterId}
                      documents={documents}
                      pagesByDocument={pagesByDocument}
                      selectedDocId={doc.id}
                      selectedPage={selectedPage}
                      activeAnchor={activeAnchor}
                      analysisRunning={analysisRunning}
                      analysisPhase={analysisPhase}
                      defaultShowTextLayer={defaultShowTextLayer}
                      onSelectDoc={onSelectDoc}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
