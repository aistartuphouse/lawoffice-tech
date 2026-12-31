"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, PanelRightOpen, RefreshCw, Upload } from "lucide-react";
import type { DeliveredDocument } from "@/components/client/CasePanels";
import { DocumentPreviewPanel } from "@/components/client/DocumentPreviewPanel";
import { UploadTray } from "@/components/client/UploadTray";
import type { CaseCommand } from "@/lib/client/case-command";
import { currentDocuments } from "@/lib/client/case-story";
import { fromFileList } from "@/lib/client/dropped-files";
import { uploadMatterFiles, type ClientUploadItem } from "@/lib/client/upload-files";
import { finishBatch, startBatch, type UploadBatch } from "@/lib/client/upload-results";
import { useFileDrop } from "@/lib/client/use-file-drop";
import { useAnalysisSync } from "@/lib/client/use-analysis-sync";
import type { MatterWorkspace, SourceQuoteAnchor, UploadedDocument } from "@/lib/domain/types";

export const SUMMARY_ID = "case-summary";

/** Matches --cv-time in shell.css, with a little to spare. */
const FOLD_MS = 380;

/** Lets the viewer show a PDF that is made on request like any uploaded one. */
function madeDocument(matterId: string, id: string, filename: string): UploadedDocument {
  return {
    id,
    matterId,
    filename,
    mimeType: "application/pdf",
    sizeBytes: 0,
    sha256: "",
    docKind: "other",
    ingestionStatus: "parsed_ok",
    pageCount: 1,
    originalPath: "",
    storagePath: "",
    uploadedAt: "",
  };
}

interface UploadTarget {
  /** The file this is a newer version of. */
  replaces?: string;
  /** The request it answers. The server settles the request from the file itself. */
  requestKey?: string;
}

interface CasePageInput {
  workspace: MatterWorkspace;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  command?: CaseCommand | null;
  /** Prepared documents this person can open in the viewer. */
  delivered: DeliveredDocument[];
  readOnly?: boolean;
  /** Said after files were added: what happens next. */
  afterUpload: string;
  /** What to call the case in a sentence, such as "your case". */
  caseName: string;
}

/** The files, viewer, uploads and notices that every view of a case shares. */
export function useCasePage({
  workspace,
  onWorkspaceUpdated,
  command,
  delivered,
  readOnly = false,
  afterUpload,
  caseName,
}: CasePageInput) {
  const { matter, documents, pagesByDocument } = workspace;
  /** The request a file is for, from the id a notice or the timeline carries. */
  const requestKeyOf = (refId?: string) =>
    refId && `${workspace.workItems?.some((w) => w.id === refId) ? "work" : "step"}-${refId}`;
  const { running, apply } = useAnalysisSync(workspace, onWorkspaceUpdated);
  const files = useMemo(() => currentDocuments(workspace), [workspace]);
  const [docId, setDocId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [anchor, setAnchor] = useState<SourceQuoteAnchor | null>(null);
  const [openRequest, setOpenRequest] = useState(0);
  const [enlarged, setEnlarged] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  /** The viewer's width while it folds, so its pages slide away instead of being redrawn. */
  const [heldWidth, setHeldWidth] = useState<number | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [batch, setBatch] = useState<UploadBatch | null>(null);
  const uploading = batch !== null && batch.phase !== "done";
  const [problem, setProblem] = useState<{ text: string; retry: () => void } | null>(null);
  const [timelineFocus, setTimelineFocus] = useState<{ refId?: string; smooth?: boolean } | null>(
    null
  );
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<UploadTarget>({});

  const viewerDocs = useMemo(() => {
    // An older version opened from a citation stays readable, but isn't listed.
    const cited = documents.find((d) => d.id === docId && !files.includes(d));
    return [
      ...files,
      ...(cited ? [cited] : []),
      ...delivered.map((d) => madeDocument(matter.id, d.id, `${d.title}.pdf`)),
      ...(files.length ? [madeDocument(matter.id, SUMMARY_ID, "Case Summary.pdf")] : []),
    ];
  }, [files, documents, docId, delivered, matter.id]);
  const addresses = useMemo(
    () => ({
      [SUMMARY_ID]: `/api/matters/${matter.id}/summary?inline=1&v=${encodeURIComponent(matter.updatedAt)}`,
      ...Object.fromEntries(
        delivered.map((d) => [
          d.id,
          `/api/matters/${matter.id}/drafts/${d.id.slice(6)}/export?format=pdf&inline=1`,
        ])
      ),
    }),
    [delivered, matter.id, matter.updatedAt]
  );

  // Good news leaves by itself. Anything worth reading twice waits to be closed.
  useEffect(() => {
    if (batch?.phase !== "done" || batch.files.some((f) => f.state !== "added")) return;
    const timer = setTimeout(() => setBatch(null), 12_000);
    return () => clearTimeout(timer);
  }, [batch]);

  useEffect(() => {
    if (collapsed || heldWidth === null) return;
    const timer = setTimeout(() => setHeldWidth(null), FOLD_MS);
    return () => clearTimeout(timer);
  }, [collapsed, heldWidth]);

  function collapse(next: boolean) {
    const column = columnRef.current;
    if (next && column) setHeldWidth(column.clientWidth);
    setCollapsed(next);
    requestAnimationFrame(() =>
      column
        ?.querySelector<HTMLElement>(next ? ".cv-show" : ".cp-viewer-collapse")
        ?.focus({ preventScroll: true })
    );
  }

  const openDocument = useCallback((id: string, next: SourceQuoteAnchor | null = null) => {
    setFilesOpen(false);
    setDocId(id);
    setPage(next?.pageNumber ?? 1);
    setAnchor(next);
    setCollapsed(false);
    setOpenRequest((n) => n + 1);
  }, []);
  const inspect = useCallback(
    (a: SourceQuoteAnchor) => openDocument(a.documentId, a),
    [openDocument]
  );

  function chooseFiles(forWhat: UploadTarget = {}) {
    uploadFor.current = forWhat;
    uploadRef.current?.click();
  }

  useEffect(() => {
    if (!command) return;
    if (command.kind === "evidence") inspect(command.anchor);
    else if (command.kind === "document") openDocument(command.docId);
    else if (command.kind === "timeline") setTimelineFocus({ refId: command.refId });
    else if (command.kind === "upload" && !readOnly) chooseFiles({ requestKey: requestKeyOf(command.refId) });
    // Runs once for each request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.id]);

  async function upload(chosen: ClientUploadItem[], target: UploadTarget) {
    if (chosen.length === 0) return;
    const names = chosen.map((c) => ({ name: c.file.name, relativePath: c.relativePath }));
    setBatch(startBatch(names.map((n) => n.name)));
    setProblem(null);
    const retry = () => void upload(chosen, target);
    const failure =
      chosen.length === 1
        ? "We couldn't upload your document. Please try again."
        : "We couldn't upload your documents. Please try again.";
    try {
      const res = await uploadMatterFiles(
        matter.id,
        chosen,
        undefined,
        target.replaces,
        (step) =>
          setBatch((b) =>
            b && {
              ...b,
              phase: step.phase,
              files: b.files.map((f, i) => ({
                ...f,
                state:
                  step.phase === "saving" || i < step.index
                    ? "sent"
                    : i === step.index
                      ? "sending"
                      : "waiting",
              })),
            }
          ),
        target.requestKey
      );
      const data = (await res.json().catch(() => ({}))) as {
        workspace?: MatterWorkspace;
        error?: string;
      };
      if (!res.ok) {
        setProblem({ text: res.status < 500 && data.error ? data.error : failure, retry });
        setBatch(null);
      } else {
        if (data.workspace) apply(data.workspace);
        setBatch(
          data.workspace ? finishBatch(names, documents, data.workspace.documents) : null
        );
      }
    } catch {
      setProblem({ text: failure, retry });
      setBatch(null);
    }
  }

  const drop = useFileDrop((items) => void upload(items, {}), readOnly || uploading);

  const unread = files.filter((d) =>
    ["pending_ai_scan", "ai_scan_failed"].includes(d.ingestionStatus)
  ).length;

  const messages = (
    <>
      <input
        ref={uploadRef}
        type="file"
        multiple
        aria-label="Upload documents"
        data-testid="case-upload-input"
        onChange={(e) => {
          const target = uploadFor.current;
          const chosen = fromFileList(e.target.files);
          e.target.value = "";
          void upload(target.replaces ? chosen.slice(0, 1) : chosen, target);
        }}
        className="hidden"
      />
      {problem && (
        <div role="alert" className="cp-notice bad">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>{problem.text}</span>
          <button type="button" onClick={problem.retry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </button>
        </div>
      )}
      {batch && (
        <UploadTray
          batch={batch}
          caseName={caseName}
          after={afterUpload}
          onOpenFiles={() => setFilesOpen(true)}
          onClose={() => setBatch(null)}
        />
      )}
      {drop.over && (
        <div className="cw-drop" aria-hidden="true">
          <p>
            <Upload />
            Drop to add to {caseName}
          </p>
        </div>
      )}
    </>
  );

  const viewer = (
    <div ref={columnRef} className="cw-right">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => collapse(false)}
        title="Show the document viewer"
        className="cv-show"
      >
        <PanelRightOpen aria-hidden="true" />
        <span>Show document</span>
      </button>
      <div className={`cv-fold${heldWidth === null ? "" : " held"}`} inert={collapsed}>
        <div style={{ width: heldWidth ?? undefined }}>
          <DocumentPreviewPanel
            matterId={matter.id}
            documents={viewerDocs}
            pagesByDocument={pagesByDocument}
            selectedDocId={docId}
            selectedPage={page}
            activeAnchor={anchor}
            analysisRunning={running}
            uploading={uploading}
            addresses={addresses}
            openRequest={openRequest}
            enlarged={enlarged}
            onEnlargedChange={setEnlarged}
            onSelectDocument={(id) => {
              setDocId(id);
              setPage(1);
              setAnchor(null);
            }}
            onPageChange={setPage}
            onUpload={() => chooseFiles()}
            onCollapse={() => collapse(true)}
          />
        </div>
      </div>
    </div>
  );

  return {
    running,
    apply,
    files,
    unread,
    anchor,
    /** Added to the page's class, to give the viewer more room or none. */
    layout: collapsed ? " cw-closed" : "",
    filesOpen,
    setFilesOpen,
    uploading,
    /** Documents from the upload that just finished. */
    justAdded: batch?.addedIds,
    /** Lets files be dropped anywhere on the case. */
    dropArea: { ...drop.handlers, "data-drop": drop.over || undefined },
    setProblem,
    timelineFocus,
    timelineFocused: () => setTimelineFocus(null),
    showOnTimeline: (refId: string) => setTimelineFocus({ refId, smooth: true }),
    openDocument,
    inspect,
    chooseFiles,
    messages,
    viewer,
  };
}
