import path from "node:path";
import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { getDocument } from "@/lib/domain/db";
import {
  isStoredPathAllowed,
  readStoredDocumentBytes,
} from "@/lib/domain/storage";

/**
 * File types that are safe to display in the browser. The type is chosen by us
 * from the file extension; the type the uploader's browser claimed is never
 * trusted, because an uploaded HTML/SVG file served inline would run script in
 * the app's origin as whoever opens it.
 */
const INLINE_SAFE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".json": "text/plain; charset=utf-8",
  ".eml": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
};

function contentDisposition(
  disposition: "inline" | "attachment",
  filename: string
): string {
  const asciiFallback =
    filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "") || "document";
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  const { id, docId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const doc = await getDocument(id, docId);
  if (!doc || (!doc.storagePath && !doc.originalPath)) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const version = url.searchParams.get("version");
  const targetPath =
    version === "original" && doc.originalPath ? doc.originalPath : doc.storagePath;

  if (!isStoredPathAllowed(targetPath, id)) {
    return NextResponse.json({ error: "Forbidden path" }, { status: 403 });
  }

  const bytes = await readStoredDocumentBytes(targetPath, id);
  if (!bytes) {
    return NextResponse.json({ error: "File missing on disk" }, { status: 404 });
  }

  const ext = path.extname(doc.filename).toLowerCase();
  const safeType = INLINE_SAFE_TYPES[ext];
  const headers: Record<string, string> = {
    "Content-Type": safeType ?? "application/octet-stream",
    "Content-Disposition": contentDisposition(
      safeType ? "inline" : "attachment",
      doc.filename
    ),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  };
  // Chrome's PDF viewer refuses to render under a sandbox policy; every other
  // type gets one as a second line of defence.
  if (ext !== ".pdf") {
    headers["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src 'self'";
  }

  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_DOCUMENT_ACCESSED",
    detail: `Accessed document "${doc.filename}" (${version === "original" ? "original" : "working copy"}).`,
    dedupeWindowMs: 60 * 1000,
  });
  return new NextResponse(new Uint8Array(bytes), { status: 200, headers });
}
