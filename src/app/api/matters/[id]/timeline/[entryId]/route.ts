import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  deleteTimelineEntry,
  getTimelineEntry,
  reviewTimelineEntry,
  updateTimelineEntry,
} from "@/lib/domain/case-activity";
import { addAuditEvent, getMatterWorkspaceForUser } from "@/lib/domain/db";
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
    await reviewTimelineEntry(entry, {
      status: body.decision,
      reviewerId: user.id,
      note: typeof body.note === "string" ? body.note.trim().slice(0, 1000) || undefined : undefined,
    });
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
    if (entry.createdByUserId !== user.id || entry.status !== "pending_review") {
      return NextResponse.json(
        { error: "Only the person who added this can change it, and only before it is reviewed." },
        { status: 403 }
      );
    }
    const input = readTimelineInput(body, entry.kind === "event");
    if ("error" in input) return NextResponse.json(input, { status: 400 });
    await updateTimelineEntry(entry, input);
    await addAuditEvent(
      id,
      user.role === "client" ? "client" : "attorney",
      "TIMELINE_ENTRY_EDITED",
      `${user.fullName} changed "${entry.title}"${entry.title !== input.title ? ` to "${input.title}"` : ""}.`
    );
  }
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, user) });
}

export async function DELETE(_req: Request, context: Context) {
  const loaded = await load(context);
  if (loaded.error) return loaded.error;
  const { id, entry, user } = loaded;
  if (entry.createdByUserId !== user.id || entry.status !== "pending_review") {
    return NextResponse.json(
      { error: "Only the person who added this can remove it, and only before it is reviewed." },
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
