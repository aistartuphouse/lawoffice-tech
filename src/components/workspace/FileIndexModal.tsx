"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FileSearch,
  FolderCheck,
  FolderUp,
  Loader2,
  Search,
  X,
} from "lucide-react";
import type {
  DocumentPage,
  UploadedDocument,
} from "@/lib/domain/types";
import { documentStatusLabel } from "@/lib/domain/document-status";

interface FileIndexModalProps {
  open: boolean;
  matterId: string;
  documents: UploadedDocument[];
  pagesByDocument: Record<string, DocumentPage[]>;
  analysisRunning: boolean;
  uploading: boolean;
  busyAction: string | null;
  showRetryScanButtons?: boolean;
  onClose: () => void;
  onUploadFiles: (files: FileList | null) => Promise<void>;
  onInspectDocument: (docId: string, page: number) => void;
  onRetryScanDoc?: (docId: string) => void;
}

export function FileIndexModal({
  open,
  matterId,
  documents,
  pagesByDocument,
  analysisRunning,
  uploading,
  busyAction,
  showRetryScanButtons = true,
  onClose,
  onUploadFiles,
  onInspectDocument,
  onRetryScanDoc,
}: FileIndexModalProps) {
  const [query, setQuery] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredDocuments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.filename.toLowerCase().includes(q) ||
        (d.relativePath || "").toLowerCase().includes(q) ||
        documentStatusLabel(d.ingestionStatus).toLowerCase().includes(q)
    );
  }, [query, documents]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="File Index"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ja-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="ja-modal-in flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-sky-400/30 bg-[#061329] text-[#F2F6FF] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-sky-400/20 bg-[#081C38] px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <FolderCheck className="h-4 w-4 text-[#00A8FF]" />
              File Index ({documents.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-[#93A6C7]">
              Originals stay untouched. Inspect any file or upload additional evidence below.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file index"
            className="ja-btn rounded-lg border border-sky-400/25 bg-[#061329] p-1.5 text-[#93A6C7] hover:border-[#00A8FF] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 space-y-2.5 border-b border-sky-400/20 bg-[#061329] p-4">
          <input
            ref={inputRef}
            type="file"
            multiple
            onChange={(e) => {
              void onUploadFiles(e.target.files).finally(() => {
                if (inputRef.current) inputRef.current.value = "";
              });
            }}
            className="hidden"
          />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void onUploadFiles(e.dataTransfer.files);
            }}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed p-3.5 transition-colors ${
              dragOver
                ? "border-[#00A8FF] bg-[#087CFF]/15"
                : "border-sky-400/35 bg-[#02050B]/70"
            }`}
          >
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-white">Upload Additional Files</p>
              <p className="mt-0.5 text-[11px] text-[#93A6C7]">
                Drag &amp; drop PDFs, images, emails, CSVs, or Word docs here, or click to browse.
              </p>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="ja-btn inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#087CFF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderUp className="h-3.5 w-3.5" />
              )}
              {uploading ? "Uploading..." : "Add Files"}
            </button>
          </div>

          {documents.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#93A6C7]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Filter ${documents.length} uploaded files by name or status...`}
                className="w-full rounded-lg border border-sky-400/20 bg-[#02050B]/80 py-2 pl-8 pr-3 text-xs text-white placeholder-[#93A6C7]/60 focus:border-[#00A8FF] focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-[#02050B]/55 p-4">
          {filteredDocuments.length === 0 ? (
            <div className="rounded-lg border border-sky-400/20 bg-[#061329] p-6 text-center text-xs text-[#93A6C7]">
              {documents.length === 0
                ? "No files uploaded yet. Use the upload box above to add case records."
                : "No uploaded files match that filter."}
            </div>
          ) : (
            filteredDocuments.map((d) => {
              const blurryPageNums = (pagesByDocument[d.id] || [])
                .filter(
                  (p) =>
                    p.readabilityStatus === "partial_artifacts" ||
                    (p.uncertainSegments && p.uncertainSegments.length > 0)
                )
                .map((p) => p.pageNumber);

              return (
                <div
                  key={d.id}
                  className="min-w-0 rounded-lg border border-sky-400/20 bg-[#061329]/90 p-3 text-xs ja-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="ja-wrap font-semibold text-white">
                        {d.filename}
                      </p>
                      {d.relativePath && d.relativePath !== d.filename && (
                        <p className="ja-wrap mt-0.5 font-mono-code text-[10px] text-[#00A8FF]">
                          {d.relativePath}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px] font-semibold uppercase ${
                          d.ingestionStatus === "parsed_ok" ||
                          d.ingestionStatus === "ocr_completed"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : d.ingestionStatus === "pending_ai_scan" &&
                              analysisRunning
                            ? "bg-[#087CFF]/20 text-[#00A8FF]"
                            : d.ingestionStatus === "pending_ai_scan"
                            ? "bg-amber-500/20 text-amber-200"
                            : d.ingestionStatus === "duplicate"
                            ? "bg-slate-700/50 text-slate-300"
                            : "bg-rose-500/20 text-rose-200"
                        }`}
                      >
                        {d.ingestionStatus === "pending_ai_scan" &&
                        analysisRunning ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            AI running
                          </>
                        ) : (
                          documentStatusLabel(d.ingestionStatus)
                        )}
                      </span>
                      <span className="rounded bg-[#081C38] px-1.5 py-0.5 font-mono-code text-[10px] text-[#93A6C7]">
                        {d.pageCount} pg
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-code text-[10px] text-[#93A6C7]">
                    <span>{d.docKind}</span>
                    <span>·</span>
                    <span>{(d.sizeBytes / 1024).toFixed(1)} KB</span>
                    {d.originalPath && (
                      <>
                        <span>·</span>
                        <span>Original archived</span>
                      </>
                    )}
                  </div>

                  {d.unreadablePages && d.unreadablePages.length > 0 && (
                    <p className="ja-wrap mt-1 font-mono-code text-[10px] text-rose-300">
                      Blank / illegible page(s): {d.unreadablePages.join(", ")}
                    </p>
                  )}
                  {blurryPageNums.length > 0 && (
                    <p className="ja-wrap mt-1 font-mono-code text-[10px] text-amber-300">
                      Blurry / artifact line(s) flagged on pp.{" "}
                      {blurryPageNums.join(", ")} (verify against Original)
                    </p>
                  )}
                  {d.statusNote && (
                    <p className="ja-wrap mt-1 text-[11px] text-slate-300">
                      {d.statusNote}
                    </p>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-sky-400/10 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onInspectDocument(
                          d.id,
                          d.unreadablePages && d.unreadablePages.length > 0
                            ? d.unreadablePages[0]
                            : 1
                        );
                        onClose();
                      }}
                      className="ja-btn rounded border border-sky-400/25 bg-[#081C38] px-2.5 py-1 text-[11px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                    >
                      Inspect
                    </button>
                    {showRetryScanButtons &&
                      onRetryScanDoc &&
                      (d.ingestionStatus === "pending_ai_scan" ||
                        d.ingestionStatus === "ai_scan_failed") &&
                      !analysisRunning && (
                        <button
                          type="button"
                          disabled={busyAction === `scan-doc-${d.id}`}
                          onClick={() => onRetryScanDoc(d.id)}
                          className="ja-btn inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-950/50 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-900/60 disabled:opacity-50"
                        >
                          <FileSearch className="h-3 w-3" />
                          {d.ingestionStatus === "ai_scan_failed"
                            ? "Retry Scan"
                            : "Scan File"}
                        </button>
                      )}
                    {d.originalPath && (
                      <a
                        href={`/api/matters/${matterId}/documents/${d.id}?version=original`}
                        target="_blank"
                        rel="noreferrer"
                        className="ja-btn rounded border border-sky-400/20 bg-[#02050B] px-2.5 py-1 text-[11px] text-[#93A6C7] hover:border-sky-400/40 hover:text-white"
                      >
                        Original
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
