import crypto from "node:crypto";
import {
  findDocumentBySha,
  insertDocumentWithPages,
} from "@/lib/domain/db";
import { storeOriginalAndWorkingCopy } from "@/lib/domain/storage";
import type {
  DocumentKind,
  DocumentPage,
  IngestionStatus,
  UploadedDocument,
} from "@/lib/domain/types";

export interface RawUploadFile {
  filename: string;
  relativePath?: string;
  mimeType: string;
  buffer: Buffer;
  uploadedByUserId?: string;
}

export interface IngestResult {
  document: UploadedDocument;
  pages: DocumentPage[];
}

export function formatPageRanges(pages: number[]): string {
  if (!pages || pages.length === 0) return "";
  const sorted = Array.from(new Set(pages.filter((n) => n >= 1))).sort((a, b) => a - b);
  if (sorted.length === 0) return "";

  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  const prefix = sorted.length === 1 ? "p." : "pp.";
  return `${prefix} ${ranges.join(", ")}`;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "document";
}

function initialDocKindFromMime(mimeType: string, filename: string): DocumentKind {
  if (/\.(png|jpe?g|webp|gif)$/i.test(filename) || mimeType.startsWith("image/")) {
    return "evidence_image";
  }
  if (/\.eml$/i.test(filename) || mimeType === "message/rfc822") {
    return "correspondence";
  }
  if (/\.csv$/i.test(filename)) {
    return "invoice_ledger";
  }
  return "other";
}

async function finalizeIngestedDocument(params: {
  matterId: string;
  filename: string;
  relativePath?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  originalPath: string;
  storagePath: string;
  uploadedByUserId?: string;
  persist: boolean;
}): Promise<IngestResult> {
  const {
    matterId,
    filename,
    relativePath,
    mimeType,
    sizeBytes,
    sha256,
    originalPath,
    storagePath,
    uploadedByUserId,
    persist,
  } = params;
  const docId = crypto.randomUUID();
  const uploadedAt = new Date().toISOString();

  if (persist) {
    const existing = await findDocumentBySha(matterId, sha256);
    if (existing) {
      const dupDoc: UploadedDocument = {
        id: docId,
        matterId,
        filename,
        relativePath,
        mimeType: mimeType || "application/octet-stream",
        sizeBytes,
        sha256,
        docKind: existing.docKind,
        ingestionStatus: "duplicate",
        statusNote: `Exact duplicate of "${existing.filename}".`,
        duplicateOfDocId: existing.id,
        pageCount: 0,
        originalPath: existing.originalPath || originalPath,
        storagePath: existing.storagePath || storagePath,
        uploadedAt,
        uploadedByUserId,
      };
      await insertDocumentWithPages(dupDoc, []);
      return { document: dupDoc, pages: [] };
    }
  }

  const ingestionStatus: IngestionStatus =
    sizeBytes === 0 ? "corrupt_unreadable" : "pending_ai_scan";
  const statusNote =
    sizeBytes === 0
      ? "This file is empty and cannot be scanned."
      : "Pending";

  const document: UploadedDocument = {
    id: docId,
    matterId,
    filename,
    relativePath,
    mimeType: mimeType || "application/octet-stream",
    sizeBytes,
    sha256,
    docKind: initialDocKindFromMime(mimeType || "", filename),
    ingestionStatus,
    statusNote,
    pageCount: 0,
    originalPath: originalPath || undefined,
    storagePath,
    uploadedAt,
    uploadedByUserId,
  };

  if (persist) {
    await insertDocumentWithPages(document, []);
  }

  return { document, pages: [] };
}

/**
 * Software-only intake step:
 * Accepts the upload, hashes bytes (SHA-256), archives the untouched original in `originals/`,
 * creates an isolated working copy in `working/`, and queues it for AI scanning and parsing.
 */
export async function ingestUploadedFile(
  matterId: string,
  file: RawUploadFile,
  persist: boolean = true
): Promise<IngestResult> {
  const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
  const storedName = `${sha256.slice(0, 12)}_${sanitizeFilename(file.filename)}`;

  let originalPath = "";
  let storagePath = "";
  if (persist) {
    const stored = await storeOriginalAndWorkingCopy({
      matterId,
      storedName,
      mimeType: file.mimeType || "application/octet-stream",
      buffer: file.buffer,
    });
    originalPath = stored.originalPath;
    storagePath = stored.storagePath;
  }

  return finalizeIngestedDocument({
    matterId,
    filename: file.filename,
    relativePath: file.relativePath,
    mimeType: file.mimeType,
    sizeBytes: file.buffer.length,
    sha256,
    originalPath,
    storagePath,
    uploadedByUserId: file.uploadedByUserId,
    persist,
  });
}

/** Records a document that has already been archived into `originals/` and `working/`. */
export async function ingestPreStoredFile(params: {
  matterId: string;
  filename: string;
  relativePath?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  originalPath: string;
  storagePath: string;
  uploadedByUserId?: string;
}): Promise<IngestResult> {
  return finalizeIngestedDocument({ ...params, persist: true });
}
