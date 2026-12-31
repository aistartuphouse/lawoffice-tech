import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  deleteTimelineEntry,
  getTimelineEntry,
  openWorkItem,
  reviewTimelineEntry,
  updateTimelineEntry,
} from "@/lib/domain/case-activity";
import { addAuditEvent, getMatterWorkspaceForUser } from "@/lib/domain/db";
import type { TimelineEntry, UserAccount } from "@/lib/domain/types";
import { readTimelineInput } from "@/lib/domain/timeline-input";

type Context = { params: Promise<{ id: string; entryId: string }> };

async function load(context: Context) {
  const { id, entryId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return { error: guard.error };
  const entry = await getTimelineEntry(id, entryId);
  if (!entry) {
    return {
      error: NextResponse.json({ error: "That entry no longer exists." }, { status: 404 }),
    };
  }
  return { id, entry, user: guard.user, matter: guard.matter };
}

/** People change what they added. Counsel can change anything on the timeline. */
const mayChange = (entry: TimelineEntry, user: UserAccount) =>
  entry.createdByUserId === user.id || user.role !== "client";

/** Shows what it says now, so nothing anyone wrote is lost. */
async function changedMeanwhile(id: string, entryId: string) {
  return NextResponse.json(
    {
      error: "Someone changed this while you had it open. Here is what it says now. Make your change again.",
      entry: await getTimelineEntry(id, entryId),
    },
    { status: 409 }
  );
}

export async function PATCH(req: Request, context: Context) {
  const loaded = await load(context);
  if (loaded.error) return loaded.error;
  const { id, entry, user, matter } = loaded;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.decision !== undefined) {
    const roleError = await requireRole(user, ["attorney", "staff", "admin"]);
    if (roleError) return roleError;
    if (body.decision !== "accepted" && body.decision !== "declined") {
      return NextResponse.json({ error: "Choose accept or decline." }, { status: 400 });
    }
    const saved = await reviewTimelineEntry(entry, {
      status: body.decision,
      reviewerId: user.id,
      note: typeof body.note === "string" ? body.note.trim().slice(0, 1000) || undefined : undefined,
    });
    if (!saved) return changedMeanwhile(id, entry.id);
    await addAuditEvent(
      id,
      "attorney",
      body.decision === "accepted" ? "TIMELINE_ENTRY_ACCEPTED" : "TIMELINE_ENTRY_DECLINED",
      `${user.fullName} ${body.decision} "${entry.title}".`
    );
    await logAdminCrossAccess({
      user,
      matter,
      eventType: "ADMIN_MATTER_MODIFIED",
      detail: `Reviewed a timeline entry on "${matter.title}".`,
    });
  } else {
    if (!mayChange(entry, user)) {
      return NextResponse.json({ error: "Only the person who added this or the legal team can change it." }, { status: 403 });
    }
    if (body.version !== undefined && Number(body.version) !== entry.version) {
      return changedMeanwhile(id, entry.id);
    }
    const input = readTimelineInput(body, entry.kind === "event");
    if ("error" in input) return NextResponse.json(input, { status: 400 });
    const counsel = user.role !== "client";
    const saved = await updateTimelineEntry(entry, input, {
      id: user.id,
      fullName: user.fullName,
      // A correction to a finding still needs a decision, whoever wrote it.
      reviewed: counsel && entry.kind === "event",
    });
    if (!saved) return changedMeanwhile(id, entry.id);
    // An edit to something already checked has to be checked again.
    if (!counsel && entry.status !== "pending_review") {
      await openWorkItem({
        matterId: id,
        kind: "review_client_responses",
        title: "Review what the client added",
        detail: "The client added events, corrections or answers that need checking.",
        status: "awaiting_attorney",
      });
    }
    await addAuditEvent(
      id,
      user.role === "client" ? "client" : "attorney",
      "TIMELINE_ENTRY_EDITED",
      `${user.fullName}${body.viaSteve === true ? ", through Steve," : ""} changed "${entry.title}"${entry.title !== input.title ? ` to "${input.title}"` : ""}.`
    );
  }
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
}

export async function DELETE(_req: Request, context: Context) {
  const loaded = await load(context);
  if (loaded.error) return loaded.error;
  const { id, entry, user } = loaded;
  if (!mayChange(entry, user) || (user.role === "client" && entry.status !== "pending_review")) {
    return NextResponse.json(
      { error: "Your legal team has already reviewed this. Ask them, or Steve, to remove it." },
      { status: 403 }
    );
  }
  await deleteTimelineEntry(id, entry.id);
  await addAuditEvent(
    id,
    user.role === "client" ? "client" : "attorney",
    "TIMELINE_ENTRY_REMOVED",
    `${user.fullName} removed "${entry.title}" (${entry.eventDate ?? "no date"}): ${entry.description || "no description"}`
  );
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
}
