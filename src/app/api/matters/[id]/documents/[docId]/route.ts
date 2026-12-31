import path from "node:path";
import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getDocument,
  getMatterWorkspaceForUser,
  listRemovedDocuments,
  setDocumentRemoved,
  updateDocumentDetails,
} from "@/lib/domain/db";
import {
  isStoredPathAllowed,
  readStoredDocumentBytes,
} from "@/lib/domain/storage";
import { contentDisposition } from "@/lib/http";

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

/** Corrects the explanation of a file. The file and its history stay as they are. */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  const { id, docId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.restore === true) {
    // Counsel can bring back anything. A client can undo their own deletion.
    const file = (await listRemovedDocuments(id)).find((f) => f.id === docId);
    if (!file || (guard.user.role === "client" && file.removedByUserId !== guard.user.id)) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }
    await setDocumentRemoved(id, docId, null);
    await addAuditEvent(
      id,
      guard.user.role === "client" ? "client" : "attorney",
      "DOCUMENT_RESTORED",
      `${guard.user.fullName} put "${file.filename}" back on the case.`
    );
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_MATTER_MODIFIED",
      detail: `Restored a file on "${guard.matter.title}".`,
    });
    return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
  }
  const doc = await getDocument(id, docId);
  if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (typeof body.description !== "string") {
    return NextResponse.json({ error: "Write a description first." }, { status: 400 });
  }
  const description = body.description.trim();
  if (description.length > 1000) {
    return NextResponse.json(
      { error: "Keep the description under 1,000 characters." },
      { status: 400 }
    );
  }
  await updateDocumentDetails(id, docId, { description });
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "DOCUMENT_DESCRIPTION_CHANGED",
    `${guard.user.fullName}${body.viaSteve === true ? ", through Steve," : ""} changed the description of "${doc.filename}" from "${doc.description ?? "none"}" to "${description || "none"}".`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Changed a file description on "${guard.matter.title}".`,
  });
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
}

/**
 * Takes a file off the case once the person has confirmed it. Findings that
 * rested on it lose their source and any request it answered opens again.
 */
export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; docId: string }> }
) {
  const { id, docId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const doc = await getDocument(id, docId);
  if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const { user, matter } = guard;
  if (user.role === "client" && doc.uploadedByUserId !== user.id) {
    return NextResponse.json(
      { error: "You can delete only files you uploaded. Ask your legal team to remove this one." },
      { status: 403 }
    );
  }
  const body = (await req.json().catch(() => ({}))) as { confirm?: unknown; viaSteve?: unknown };
  if (body.confirm !== true) {
    return NextResponse.json({ error: `Confirm that you want to delete "${doc.filename}".` }, { status: 409 });
  }
  if (!(await setDocumentRemoved(id, docId, user.id))) {
    return NextResponse.json({ error: "That file was already deleted." }, { status: 409 });
  }
  await addAuditEvent(
    id,
    user.role === "client" ? "client" : "attorney",
    "DOCUMENT_REMOVED",
    `${user.fullName}${body.viaSteve === true ? ", through Steve," : ""} deleted "${doc.filename}" from the case. The original is kept and the legal team can restore it.`
  );
  await logAdminCrossAccess({
    user,
    matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Deleted a file from "${matter.title}".`,
  });
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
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
