import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { insertTimelineEntry, openWorkItem } from "@/lib/domain/case-activity";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  listFactsByMatter,
} from "@/lib/domain/db";
import { readTimelineInput } from "@/lib/domain/timeline-input";

/** Adds an event, or proposes a correction to one (with targetFactId). */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const targetFactId =
    typeof body.targetFactId === "string" && body.targetFactId ? body.targetFactId : undefined;
  const input = readTimelineInput(body, !targetFactId);
  if ("error" in input) return NextResponse.json(input, { status: 400 });

  if (targetFactId) {
    const fact = (await listFactsByMatter(id)).find((f) => f.id === targetFactId);
    if (!fact || (guard.user.role === "client" && fact.verificationStatus === "attorney_rejected")) {
      return NextResponse.json(
        { error: "That event is no longer on the timeline. Refresh and try again." },
        { status: 404 }
      );
    }
  }

  const byClient = guard.user.role === "client";
  const entryId = await insertTimelineEntry({
    matterId: id,
    kind: targetFactId ? "correction" : "event",
    targetFactId,
    ...input,
    // What a client adds shows at once, marked unverified, until counsel checks it.
    status: byClient || targetFactId ? "pending_review" : "accepted",
    createdByUserId: guard.user.id,
  });
  if (byClient) {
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
    byClient ? "client" : "attorney",
    targetFactId ? "TIMELINE_CORRECTION_PROPOSED" : "TIMELINE_EVENT_ADDED",
    `${guard.user.fullName}${body.viaSteve === true ? ", through Steve," : ""} ${targetFactId ? "proposed a correction to" : "added"} "${input.title}".`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Changed the timeline of "${guard.matter.title}".`,
  });
  return NextResponse.json(
    { entryId, workspace: await getMatterWorkspaceForUser(id, guard.user) },
    { status: 201 }
  );
}
