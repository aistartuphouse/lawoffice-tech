import path from "node:path";
import { after, NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getDocument,
  getMatter,
  getMatterWorkspaceForUser,
  updateDocumentDetails,
} from "@/lib/domain/db";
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

async function handleStagedGcsUpload(
  id: string,
  stagedFiles: StagedFilePayload[],
  replacesDocumentId?: string
): Promise<{ error: NextResponse } | { ingestedCount: number }> {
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
  let ingestedCount = 0;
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
      });
      if (ingestedCount === 0 && replacesDocumentId) {
        await updateDocumentDetails(id, document.id, { replacesDocumentId });
      }
      ingestedCount++;
    }
  } finally {
    await deleteGcsPathnames(cleanupPaths);
  }

  if (ingestedCount === 0) {
    return {
      error: NextResponse.json(
        { error: "No valid files attached in upload request." },
        { status: 400 }
      ),
    };
  }

  return { ingestedCount };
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
    };
    const replacement = await readReplacement(id, body.replaces);
    if (replacement.error) return replacement.error;
    const stagedFiles = Array.isArray(body.stagedFiles) ? body.stagedFiles : [];
    const skipAnalysis = Boolean(body.skipAnalysis);
    const stagedResult = await handleStagedGcsUpload(id, stagedFiles, replacement.docId);
    if ("error" in stagedResult) return stagedResult.error;

    if (!skipAnalysis) {
      const totalCount =
        typeof body.totalFiles === "number" && body.totalFiles > 0
          ? body.totalFiles
          : stagedResult.ingestedCount;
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
  if (!(await ingestMatterUploads(id, files, replacement.docId))) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }

  // Respond as soon as originals are archived; the AI scan and analysis run
  // in the background and the case page polls for progress.
  const job = startBackgroundAnalysis(id, { startedAt });
  after(() => job);

  return NextResponse.json(
    { workspace: await getMatterWorkspaceForUser(id, guard.user) },
    { status: 202 }
  );
}
