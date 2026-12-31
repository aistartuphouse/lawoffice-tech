import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  deleteDeadline,
  getDeadlineById,
  getMatterWorkspaceForUser,
  updateDeadline,
} from "@/lib/domain/db";
import type { MatterDeadline } from "@/lib/domain/types";
import {
  isDeadlineKind,
  isDeadlinePriority,
  isIsoDateString,
} from "@/lib/domain/validation";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; deadlineId: string }> }
) {
  const { id, deadlineId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const existing = await getDeadlineById(id, deadlineId);
  if (!existing) {
    return NextResponse.json({ error: "Deadline not found." }, { status: 404 });
  }

  const isClient = guard.user.role === "client";
  const body = await req.json().catch(() => ({}));

  if (isClient) {
    const isPersonal = existing.entryType === "client_personal";
    const isPendingSuggestion =
      existing.entryType === "client_suggestion" &&
      existing.suggestionStatus === "pending_review";
    const ownsEntry =
      !existing.createdByUserId || existing.createdByUserId === guard.user.id;

    if ((!isPersonal && !isPendingSuggestion) || !ownsEntry) {
      return NextResponse.json(
        {
          error:
            "Only your attorney can edit official case deadlines. You can suggest a new deadline or update your personal deadlines.",
        },
        { status: 403 }
      );
    }
  }

  const patch: Partial<
    Pick<
      MatterDeadline,
      | "title"
      | "dueDate"
      | "kind"
      | "priority"
      | "description"
      | "completed"
      | "entryType"
      | "suggestionStatus"
      | "attorneyResponseNote"
      | "confirmedAt"
      | "confirmedByUserId"
      | "confirmedByName"
    >
  > = {};

  if (body.title !== undefined) {
    const t = String(body.title).trim().slice(0, 200);
    if (!t) {
      return NextResponse.json({ error: "Title cannot be empty." }, { status: 400 });
    }
    patch.title = t;
  }
  if (body.dueDate !== undefined) {
    const d = String(body.dueDate).trim();
    if (!isIsoDateString(d)) {
      return NextResponse.json({ error: "Invalid dueDate (YYYY-MM-DD)." }, { status: 400 });
    }
    patch.dueDate = d;
  }
  if (body.kind !== undefined && isDeadlineKind(body.kind)) {
    patch.kind = body.kind;
  }
  if (body.priority !== undefined && isDeadlinePriority(body.priority)) {
    patch.priority = body.priority;
  }
  if (body.description !== undefined) {
    patch.description = String(body.description).trim().slice(0, 1000) || undefined;
  }
  if (body.completed !== undefined) {
    patch.completed = Boolean(body.completed);
  }

  let suggestionAuditAction: string | null = null;
  if (!isClient && (body.suggestionDecision === "approve" || body.suggestionDecision === "decline")) {
    const note =
      typeof body.attorneyResponseNote === "string"
        ? body.attorneyResponseNote.trim().slice(0, 500) || undefined
        : undefined;
    if (body.suggestionDecision === "approve") {
      patch.entryType = "official";
      patch.suggestionStatus = "approved";
      if (note !== undefined) patch.attorneyResponseNote = note;
      suggestionAuditAction = "DEADLINE_SUGGESTION_APPROVED";
    } else {
      patch.suggestionStatus = "declined";
      if (note !== undefined) patch.attorneyResponseNote = note;
      suggestionAuditAction = "DEADLINE_SUGGESTION_DECLINED";
    }
  }

  // Only the person who answers for the date can stand behind it.
  const confirming = body.confirm === true || suggestionAuditAction === "DEADLINE_SUGGESTION_APPROVED";
  const moved = patch.dueDate !== undefined && patch.dueDate !== existing.dueDate;
  if (body.confirm === true && guard.user.role !== "attorney" && guard.user.role !== "admin") {
    return NextResponse.json({ error: "An attorney confirms case dates." }, { status: 403 });
  }
  const counsel = guard.user.role === "attorney" || guard.user.role === "admin";
  if (counsel && (confirming || moved)) {
    patch.confirmedAt = new Date().toISOString();
    patch.confirmedByUserId = guard.user.id;
    patch.confirmedByName = guard.user.fullName;
    if (body.confirm === true) suggestionAuditAction = "DEADLINE_CONFIRMED";
  } else if (moved) {
    patch.confirmedAt = undefined;
    patch.confirmedByUserId = undefined;
    patch.confirmedByName = undefined;
  }

  const updated = await updateDeadline(id, deadlineId, patch);
  if (!updated) {
    return NextResponse.json({ error: "Deadline not found." }, { status: 404 });
  }

  await addAuditEvent(
    id,
    isClient ? "client" : "attorney",
    suggestionAuditAction || "DEADLINE_UPDATED",
    suggestionAuditAction === "DEADLINE_SUGGESTION_APPROVED"
      ? `${guard.user.fullName} approved client-suggested deadline "${updated.title}" (${updated.dueDate}) onto the case calendar.`
      : suggestionAuditAction === "DEADLINE_CONFIRMED"
      ? `${guard.user.fullName} confirmed the date "${updated.title}" (${updated.dueDate}).`
      : suggestionAuditAction === "DEADLINE_SUGGESTION_DECLINED"
      ? `${guard.user.fullName} decided "${updated.title}" (${updated.dueDate}) is not a case deadline.`
      : `${guard.user.fullName} updated deadline "${updated.title}" (${updated.dueDate}${
          updated.completed ? " · completed" : ""
        }).`
  );

  return NextResponse.json({
    deadline: updated,
    workspace: await getMatterWorkspaceForUser(id, guard.user),
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; deadlineId: string }> }
) {
  const { id, deadlineId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const existing = await getDeadlineById(id, deadlineId);
  if (!existing) {
    return NextResponse.json({ error: "Deadline not found." }, { status: 404 });
  }

  if (guard.user.role === "client") {
    const isClientOwned =
      (existing.entryType === "client_personal" ||
        (existing.entryType === "client_suggestion" &&
          existing.suggestionStatus === "pending_review")) &&
      (!existing.createdByUserId || existing.createdByUserId === guard.user.id);
    if (!isClientOwned) {
      return NextResponse.json(
        { error: "Only your attorney can remove official case deadlines." },
        { status: 403 }
      );
    }
  }

  const deleted = await deleteDeadline(id, deadlineId);
  if (!deleted) {
    return NextResponse.json({ error: "Deadline not found." }, { status: 404 });
  }

  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "DEADLINE_REMOVED",
    `${guard.user.fullName} removed deadline "${existing.title}" from the calendar.`
  );

  return NextResponse.json({
    workspace: await getMatterWorkspaceForUser(id, guard.user),
  });
}
