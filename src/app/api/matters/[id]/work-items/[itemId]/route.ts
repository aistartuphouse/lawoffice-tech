import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  CLIENT_WORK_KINDS,
  WORK_STATUSES,
  listWorkItems,
  markStatementsReviewed,
  setWorkItemStatus,
} from "@/lib/domain/case-activity";
import { UPLOAD_WORK_KINDS } from "@/lib/client/requests";
import { addAuditEvent, getDraft, getMatterWorkspaceForUser } from "@/lib/domain/db";

/** Moves a request or review along. Clients answer through Steve or an upload. */
export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  const { id, itemId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = WORK_STATUSES.find((s) => s === body.status);
  if (!status) {
    return NextResponse.json({ error: "Choose a valid status." }, { status: 400 });
  }
  const item = (await listWorkItems(id)).find((w) => w.id === itemId);
  if (!item) {
    return NextResponse.json({ error: "That request no longer exists." }, { status: 404 });
  }
  // A client can hand back what they were asked for. Counsel decides the rest.
  const handingBack =
    guard.user.role === "client" &&
    status === "awaiting_attorney" &&
    item.status !== "completed" &&
    CLIENT_WORK_KINDS.includes(item.kind);
  if (handingBack && UPLOAD_WORK_KINDS.includes(item.kind)) {
    return NextResponse.json(
      { error: "This is done once the file is uploaded. Upload it here, or write to your legal team if you don't have it." },
      { status: 409 }
    );
  }
  if (!handingBack) {
    const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
    if (roleError) return roleError;
  }
  // Reviewing a document is done by approving it, not by ticking a box.
  if (status === "completed" && item.refType === "draft" && item.refId) {
    const draft = await getDraft(id, item.refId);
    if (draft && draft.status !== "ready_for_submission") {
      return NextResponse.json(
        { error: `Approve "${draft.title}" to complete this review.` },
        { status: 409 }
      );
    }
  }
  await setWorkItemStatus(id, itemId, status, guard.user.id);
  if (status === "completed" && item.kind === "review_client_responses") {
    await markStatementsReviewed(id);
  }
  await addAuditEvent(
    id,
    handingBack ? "client" : "attorney",
    status === "completed" ? "REVIEW_COMPLETED" : "REQUEST_STATUS_CHANGED",
    `${guard.user.fullName} set "${item.title}" to ${status.replace(/_/g, " ")}.`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Updated a request on "${guard.matter.title}".`,
  });
  return NextResponse.json({ workspace: await getMatterWorkspaceForUser(id, guard.user) });
}
