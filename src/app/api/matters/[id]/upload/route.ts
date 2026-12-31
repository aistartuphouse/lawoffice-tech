import path from "node:path";
import { after, NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getDocument,
  getMatter,
  getMatterWorkspaceForUser,
  updateDocumentDetails,
  updateMatterFields,
} from "@/lib/domain/db";
import { linkRequestUploads } from "@/lib/domain/case-activity";
import { requestedRecord, requestNamedBy, UPLOAD_WORK_KINDS } from "@/lib/client/requests";
import type { UploadedDocument, UserAccount } from "@/lib/domain/types";
import { needsUpload, resolveClientNextSteps, resolveFirmSteps } from "@/lib/pipeline/client-steps";
import {
  deleteGcsPathnames,
  isGcsStorageEnabled,
  isStagedGcsPathnameAllowed,
  promoteStagedGcsObject,
} from "@/lib/domain/storage";
import {
  ingestPreStoredFile,
  type RawUploadFile,
} from "@/lib/pipeline/ingest";
import {
  ingestMatterUploads,
  startBackgroundAnalysis,
} from "@/lib/pipeline/run-pipeline";

export const maxDuration = 300;

const IGNORED_OS_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

const MB = 1024 * 1024;

function readLimit(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name]?.trim() || "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Every file is held in memory while it is archived, so cap what one request can send. */
function uploadLimits() {
  return {
    maxFiles: readLimit("UPLOAD_MAX_FILES", 500),
    maxFileBytes: readLimit("UPLOAD_MAX_FILE_MB", 50) * MB,
    maxTotalBytes: readLimit("UPLOAD_MAX_TOTAL_MB", 300) * MB,
  };
}

function tooLarge(message: string) {
  return NextResponse.json({ error: message }, { status: 413 });
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  return NextResponse.json({
    mode: isGcsStorageEnabled() ? "gcs" : "multipart",
    vercelRuntime: process.env.VERCEL === "1",
    limits: uploadLimits(),
  });
}

interface StagedFilePayload {
  pathname: string;
  filename: string;
  relativePath?: string;
  mimeType?: string;
}

/** Checks the document a new version is meant to replace. */
async function readReplacement(id: string, value: unknown) {
  if (typeof value !== "string" || !value) return { docId: undefined };
  if (await getDocument(id, value)) return { docId: value };
  return {
    error: NextResponse.json(
      { error: "The file you are replacing is no longer on this case." },
      { status: 404 }
    ),
  };
}

/** Checks the request these files are meant to answer. */
async function readRequest(user: UserAccount, id: string, value: unknown) {
  if (typeof value !== "string" || !value) return { key: undefined };
  const open = await openRequests(id, user);
  if (open.some((r) => r.key === value)) return { key: value };
  return {
    error: NextResponse.json(
      { error: "That request is no longer open. Refresh the page and try again." },
      { status: 409 }
    ),
  };
}

async function openRequests(id: string, user: UserAccount) {
  const ws = await getMatterWorkspaceForUser(id, user);
  if (!ws) return [];
  return [
    ...(ws.workItems ?? [])
      .filter((w) => UPLOAD_WORK_KINDS.includes(w.kind) && w.status !== "completed")
      .map((w) => ({ key: `work-${w.id}`, record: requestedRecord(w).record })),
    ...resolveClientNextSteps(ws)
      .filter((s) => needsUpload(s) && !s.completed)
      .map((s) => ({ key: `step-${s.id}`, record: s.evidence?.record ?? s.title })),
  ];
}

/** Ties new files to the request they answer. Whether they settle it is worked out from the files. */
async function linkToRequest(id: string, user: UserAccount, documents: UploadedDocument[], key?: string) {
  if (key) {
    await keepSteps(id, user);
    return linkRequestUploads(id, key, documents.map((d) => d.id), user.id);
  }
  const open = await openRequests(id, user);
  for (const d of documents) {
    const match = requestNamedBy(d.filename, open);
    if (!match) continue;
    await keepSteps(id, user);
    await linkRequestUploads(id, match, [d.id], user.id);
  }
}

/** Saves a list that was worked out on the fly, so the request outlives the gap it came from. */
async function keepSteps(id: string, user: UserAccount) {
  const [matter, ws] = await Promise.all([getMatter(id), getMatterWorkspaceForUser(id, user)]);
  if (!matter || !ws || matter.clientNextSteps?.length) return;
  await updateMatterFields(id, {
    clientNextSteps: [...resolveClientNextSteps(ws), ...resolveFirmSteps(ws)]
      .filter(needsUpload)
      .map(({ uploads: _uploads, ...s }) => ({ ...s, completed: false })),
  });
}

async function handleStagedGcsUpload(
  id: string,
  stagedFiles: StagedFilePayload[],
  uploadedByUserId: string,
  replacesDocumentId?: string
): Promise<{ error: NextResponse } | { documents: UploadedDocument[] }> {
  if (!isGcsStorageEnabled()) {
    return {
      error: NextResponse.json(
        { error: "Direct cloud storage upload is not enabled on this server." },
        { status: 400 }
      ),
    };
  }
  const limits = uploadLimits();
  if (stagedFiles.length > limits.maxFiles) {
    return { error: tooLarge(`Upload at most ${limits.maxFiles} files at a time.`) };
  }
  if (!(await getMatter(id))) {
    return { error: NextResponse.json({ error: "Matter not found" }, { status: 404 }) };
  }

  let totalBytes = 0;
  const documents: UploadedDocument[] = [];
  const cleanupPaths: string[] = [];

  try {
    for (const item of stagedFiles) {
      if (!item || typeof item.pathname !== "string") continue;
      if (!isStagedGcsPathnameAllowed(item.pathname, id)) {
        return {
          error: NextResponse.json(
            { error: "Invalid staged file path." },
            { status: 400 }
          ),
        };
      }

      const rawRelPath = item.relativePath || item.filename || "uploaded_file";
      const baseName = path.posix.basename(rawRelPath.replace(/\\/g, "/"));
      cleanupPaths.push(item.pathname);
      if (IGNORED_OS_FILES.has(baseName.toLowerCase())) continue;

      const promoted = await promoteStagedGcsObject({
        matterId: id,
        stagedPathname: item.pathname,
        filename: baseName || "uploaded_file",
        mimeType: item.mimeType || "application/octet-stream",
      });
      if (!promoted) {
        return {
          error: NextResponse.json(
            { error: `Staged upload "${baseName}" could not be read.` },
            { status: 400 }
          ),
        };
      }
      if (promoted.sizeBytes > limits.maxFileBytes) {
        return {
          error: tooLarge(
            `"${baseName}" is larger than the ${limits.maxFileBytes / MB} MB per-file limit.`
          ),
        };
      }
      totalBytes += promoted.sizeBytes;
      if (totalBytes > limits.maxTotalBytes) {
        return {
          error: tooLarge(
            `This upload is too large. Send at most ${limits.maxTotalBytes / MB} MB at a time.`
          ),
        };
      }

      const { document } = await ingestPreStoredFile({
        matterId: id,
        filename: baseName || "uploaded_file",
        relativePath: rawRelPath.replace(/\\/g, "/"),
        mimeType: item.mimeType || "application/octet-stream",
        sizeBytes: promoted.sizeBytes,
        sha256: promoted.sha256,
        originalPath: promoted.originalPath,
        storagePath: promoted.storagePath,
        uploadedByUserId,
      });
      if (documents.length === 0 && replacesDocumentId) {
        await updateDocumentDetails(id, document.id, { replacesDocumentId });
      }
      documents.push(document);
    }
  } finally {
    await deleteGcsPathnames(cleanupPaths);
  }

  if (documents.length === 0) {
    return {
      error: NextResponse.json(
        { error: "No valid files attached in upload request." },
        { status: 400 }
      ),
    };
  }

  return { documents };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const startedAt = Date.now();
  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as {
      stagedFiles?: StagedFilePayload[];
      skipAnalysis?: boolean;
      totalFiles?: number;
      replaces?: string;
      requestKey?: string;
    };
    const replacement = await readReplacement(id, body.replaces);
    if (replacement.error) return replacement.error;
    const request = await readRequest(guard.user, id, body.requestKey);
    if (request.error) return request.error;
    const stagedFiles = Array.isArray(body.stagedFiles) ? body.stagedFiles : [];
    const skipAnalysis = Boolean(body.skipAnalysis);
    const stagedResult = await handleStagedGcsUpload(id, stagedFiles, guard.user.id, replacement.docId);
    if ("error" in stagedResult) return stagedResult.error;
    await linkToRequest(id, guard.user, stagedResult.documents, request.key);

    if (!skipAnalysis) {
      const totalCount =
        typeof body.totalFiles === "number" && body.totalFiles > 0
          ? body.totalFiles
          : stagedResult.documents.length;
      await addAuditEvent(
        id,
        "client",
        "FILES_UPLOADED",
        `Uploaded ${totalCount} file(s); originals preserved unchanged.`
      );
      const job = startBackgroundAnalysis(id, { startedAt });
      after(() => job);
    }

    return NextResponse.json(
      { workspace: await getMatterWorkspaceForUser(id, guard.user) },
      { status: skipAnalysis ? 200 : 202 }
    );
  }

  const limits = uploadLimits();
  // Reject oversized requests before reading the body into memory.
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > limits.maxTotalBytes + MB) {
    return tooLarge(
      `This upload is too large. Send at most ${limits.maxTotalBytes / MB} MB at a time.`
    );
  }

  const formData = await req.formData();
  const entries = formData.getAll("files");
  if (entries.length > limits.maxFiles) {
    return tooLarge(`Upload at most ${limits.maxFiles} files at a time.`);
  }
  let totalBytes = 0;
  for (const entry of entries) {
    if (!(entry instanceof File)) continue;
    if (entry.size > limits.maxFileBytes) {
      return tooLarge(
        `"${entry.name}" is larger than the ${limits.maxFileBytes / MB} MB per-file limit.`
      );
    }
    totalBytes += entry.size;
  }
  if (totalBytes > limits.maxTotalBytes) {
    return tooLarge(
      `This upload is too large. Send at most ${limits.maxTotalBytes / MB} MB at a time.`
    );
  }

  const relativePaths = formData.getAll("paths").map((p) => String(p || ""));
  const files: RawUploadFile[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry instanceof File) {
      const rawRelPath = relativePaths[i] || entry.name || "uploaded_file";
      const baseName = path.posix.basename(rawRelPath.replace(/\\/g, "/"));
      if (IGNORED_OS_FILES.has(baseName.toLowerCase())) continue;

      const arrayBuf = await entry.arrayBuffer();
      files.push({
        filename: baseName || "uploaded_file",
        relativePath: rawRelPath.replace(/\\/g, "/"),
        mimeType: entry.type || "application/octet-stream",
        buffer: Buffer.from(arrayBuf),
        uploadedByUserId: guard.user.id,
      });
    }
  }

  if (files.length === 0) {
    return NextResponse.json(
      { error: "No valid files attached in upload request." },
      { status: 400 }
    );
  }

  const replacement = await readReplacement(id, formData.get("replaces"));
  if (replacement.error) return replacement.error;
  const request = await readRequest(guard.user, id, formData.get("requestKey"));
  if (request.error) return request.error;
  const documents = await ingestMatterUploads(id, files, replacement.docId);
  if (!documents) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }
  await linkToRequest(id, guard.user, documents, request.key);

  // Respond as soon as originals are archived; the AI scan and analysis run
  // in the background and the case page polls for progress.
  const job = startBackgroundAnalysis(id, { startedAt });
  after(() => job);

  return NextResponse.json(
    { workspace: await getMatterWorkspaceForUser(id, guard.user) },
    { status: 202 }
  );
}
