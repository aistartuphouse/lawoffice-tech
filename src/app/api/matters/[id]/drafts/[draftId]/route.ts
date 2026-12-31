import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  deleteDraft,
  getDraft,
  getMatterWorkspaceForUser,
  isDeliveredToClient,
  saveDraftChange,
} from "@/lib/domain/db";
import { listWorkItems, setWorkItemStatus } from "@/lib/domain/case-activity";
import type { LegalDraft, LegalDraftSection, UserAccount } from "@/lib/domain/types";
import { isLegalDraftFormatStyle } from "@/lib/domain/validation";
import { renumberFootnotes } from "@/lib/drafting/case-documents";
import { generateLegalDraft } from "@/lib/drafting/generator";
import { publicErrorMessage } from "@/lib/errors";

export const maxDuration = 300;

function canAccessDraft(draft: LegalDraft, user: UserAccount): boolean {
  return user.role !== "client" || isDeliveredToClient(draft, user.id);
}

/** Clients read what is delivered to them; only counsel writes. */
function canMutateDraft(user: UserAccount): boolean {
  return user.role !== "client";
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; draftId: string }> }
) {
  const { id, draftId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const existing = await getDraft(id, draftId);
  if (!existing || !canAccessDraft(existing, guard.user)) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }
  if (!canMutateDraft(guard.user)) {
    return NextResponse.json(
      { error: "Only counsel can edit attorney-created documents." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  if (body.status === "ready_for_submission") {
    return NextResponse.json(
      { error: "A document is approved through its review steps, after someone else verifies it." },
      { status: 409 }
    );
  }
  const version = existing.version ?? 1;
  if (body.version !== undefined && body.version !== version) {
    return NextResponse.json(
      { error: "Someone else changed this document. Open it again to see the current version." },
      { status: 409 }
    );
  }
  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 240)
      : existing.title;

  const formatStyle = isLegalDraftFormatStyle(body.formatStyle)
    ? body.formatStyle
    : existing.formatStyle;


  const visibility =
    existing.taskType !== "attorney_case_memo" &&
    (body.visibility === "attorney_only" || body.visibility === "shared")
      ? body.visibility
      : existing.visibility;

  let sections: LegalDraftSection[] = existing.sections;
  let citations = existing.citations;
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

  // Writes one section again from the record as it is now, and leaves the rest.
  if (typeof body.regenerateSectionId === "string") {
    const at = sections.findIndex((s) => s.id === body.regenerateSectionId);
    const workspace = at >= 0 ? await getMatterWorkspaceForUser(id, guard.user) : null;
    if (!workspace) {
      return NextResponse.json({ error: "That section no longer exists." }, { status: 404 });
    }
    try {
      const fresh = await generateLegalDraft({
        workspace,
        taskType: existing.taskType,
        userRole: guard.user.role,
        userId: guard.user.id,
        authorName: guard.user.fullName,
        title: existing.title,
        formatStyle: existing.formatStyle,
        metadata: existing.metadata,
        visibility: existing.visibility,
      });
      const next =
        fresh.sections.find((s) => s.heading === sections[at].heading) ?? fresh.sections[at];
      if (!next) throw new Error("The new draft has no matching section");
      const offset = citations.length;
      const merged = sections.map((s, i) =>
        i === at
          ? { ...s, body: next.body.replace(/\[(\d{1,3})\]/g, (_m, n) => `[${Number(n) + offset}]`) }
          : s
      );
      const all = [...citations, ...fresh.citations];
      const used = new Set(
        merged.flatMap((s) => [...s.body.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1])))
      );
      ({ sections, citations } = renumberFootnotes(
        merged,
        all.map((c, i) => (used.has(i + 1) ? c : null))
      ));
    } catch (err) {
      return NextResponse.json(
        {
          error: publicErrorMessage(
            err,
            "The section wasn't rewritten. Your draft is unchanged. Please try again.",
            "matters/drafts/regenerate"
          ),
        },
        { status: 500 }
      );
    }
  }

  const metadata =
    body.metadata && typeof body.metadata === "object"
      ? { ...existing.metadata, ...(body.metadata as Record<string, string>) }
      : existing.metadata;

  // Checks and approvals cover one version of the words, so any later change
  // makes a new version that starts over as a draft.
  const contentChanged =
    title !== existing.title ||
    JSON.stringify(sections) !== JSON.stringify(existing.sections) ||
    JSON.stringify(metadata) !== JSON.stringify(existing.metadata);
  if (contentChanged && existing.review?.filed) {
    return NextResponse.json(
      { error: "This version was filed or sent, so it can't change. Prepare a new document instead." },
      { status: 409 }
    );
  }
  const status: LegalDraft["status"] =
    body.status === "draft" || contentChanged ? "draft" : existing.status;
  const now = new Date().toISOString();

  const updated: LegalDraft = {
    ...existing,
    approvedByUserId: status === "draft" ? undefined : existing.approvedByUserId,
    approvedAt: status === "draft" ? undefined : existing.approvedAt,
    ...(contentChanged && {
      version: version + 1,
      lastEditedByUserId: guard.user.id,
      review: {
        preparedBy: [
          ...new Set([...(existing.review?.preparedBy ?? [existing.createdByUserId ?? ""]), guard.user.id].filter(Boolean)),
        ],
      },
    }),
    title,
    formatStyle,
    status,
    visibility,
    metadata,
    sections,
    citations,
    updatedAt: now,
  };

  if (!(await saveDraftChange(updated, { version, updatedAt: existing.updatedAt }))) {
    return NextResponse.json(
      { error: "Someone else changed this document. Open it again to see the current version." },
      { status: 409 }
    );
  }
  if (contentChanged) {
    for (const w of await listWorkItems(id)) {
      if (w.refId === draftId && w.kind === "revise_draft" && w.status !== "completed") {
        await setWorkItemStatus(id, w.id, "completed", guard.user.id);
      }
    }
  }
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "LEGAL_DRAFT_UPDATED",
    contentChanged
      ? `${guard.user.fullName} changed "${updated.title}". It is now version ${updated.version} and has to be verified again.`
      : `${guard.user.fullName} updated "${updated.title}".`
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
  if (!existing || !canAccessDraft(existing, guard.user)) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }
  if (!canMutateDraft(guard.user)) {
    return NextResponse.json(
      { error: "Only counsel can delete attorney-created documents." },
      { status: 403 }
    );
  }
  if (existing.review?.filed) {
    return NextResponse.json(
      { error: "This document was filed or sent, so it stays on the case." },
      { status: 409 }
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
