import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  deleteDraft,
  getDraft,
  getMatterWorkspaceForUser,
  upsertDraft,
} from "@/lib/domain/db";
import type { LegalDraft, LegalDraftSection } from "@/lib/domain/types";
import { isLegalDraftFormatStyle } from "@/lib/domain/validation";
import { isClientSelfHelpTask } from "@/lib/drafting/task-catalog";

function canAccessDraft(draft: LegalDraft, role: string): boolean {
  if (role === "attorney" || role === "staff" || role === "admin") return true;
  return draft.visibility !== "attorney_only";
}

function canMutateDraft(draft: LegalDraft, userId: string, role: string): boolean {
  if (role === "attorney" || role === "staff" || role === "admin") return true;
  return (
    draft.visibility !== "attorney_only" &&
    draft.createdByUserId === userId &&
    isClientSelfHelpTask(draft.taskType)
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; draftId: string }> }
) {
  const { id, draftId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const existing = await getDraft(id, draftId);
  if (!existing || !canAccessDraft(existing, guard.user.role)) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }
  if (!canMutateDraft(existing, guard.user.id, guard.user.role)) {
    return NextResponse.json(
      { error: "Only counsel can edit attorney-created documents." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 240)
      : existing.title;

  const formatStyle = isLegalDraftFormatStyle(body.formatStyle)
    ? body.formatStyle
    : existing.formatStyle;

  const status =
    body.status === "ready_for_submission" || body.status === "draft"
      ? body.status
      : existing.status;

  const isStaff =
    guard.user.role === "attorney" ||
    guard.user.role === "staff" ||
    guard.user.role === "admin";
  const visibility =
    isStaff && (body.visibility === "attorney_only" || body.visibility === "shared")
      ? body.visibility
      : existing.visibility;

  let sections: LegalDraftSection[] = existing.sections;
  if (Array.isArray(body.sections)) {
    const parsed = body.sections
      .map((s: unknown, idx: number): LegalDraftSection | null => {
        if (!s || typeof s !== "object") return null;
        const item = s as Record<string, unknown>;
        const heading = String(item.heading || "").trim().slice(0, 240);
        const content = String(item.body || "").trim().slice(0, 40000);
        if (!heading) return null;
        return {
          id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `sec-${idx + 1}`,
          heading,
          body: content,
        };
      })
      .filter((s: LegalDraftSection | null): s is LegalDraftSection => s !== null);
    if (parsed.length > 0) sections = parsed;
  }

  const metadata =
    body.metadata && typeof body.metadata === "object"
      ? { ...existing.metadata, ...(body.metadata as Record<string, string>) }
      : existing.metadata;

  const updated: LegalDraft = {
    ...existing,
    title,
    formatStyle,
    status,
    visibility,
    metadata,
    sections,
    updatedAt: new Date().toISOString(),
  };

  await upsertDraft(updated);
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "LEGAL_DRAFT_UPDATED",
    `${guard.user.fullName} updated draft "${updated.title}" (${updated.status}).`
  );

  return NextResponse.json({
    draft: updated,
    workspace: await getMatterWorkspaceForUser(id, guard.user),
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; draftId: string }> }
) {
  const { id, draftId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const existing = await getDraft(id, draftId);
  if (!existing || !canAccessDraft(existing, guard.user.role)) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }
  if (!canMutateDraft(existing, guard.user.id, guard.user.role)) {
    return NextResponse.json(
      { error: "Only counsel can delete attorney-created documents." },
      { status: 403 }
    );
  }

  await deleteDraft(id, draftId);
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "LEGAL_DRAFT_DELETED",
    `${guard.user.fullName} deleted draft "${existing.title}".`
  );

  return NextResponse.json({
    workspace: await getMatterWorkspaceForUser(id, guard.user),
  });
}
