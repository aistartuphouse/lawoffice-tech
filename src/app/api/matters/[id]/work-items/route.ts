import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  ATTORNEY_WORK_KINDS,
  CLIENT_WORK_KINDS,
  openWorkItem,
} from "@/lib/domain/case-activity";
import { addAuditEvent, getMatterWorkspaceForUser } from "@/lib/domain/db";
import type { WorkItemKind } from "@/lib/domain/types";
import { isIsoDateString } from "@/lib/domain/validation";

/** Counsel asks the client for something, or adds a review of their own. */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind = [...CLIENT_WORK_KINDS, ...ATTORNEY_WORK_KINDS].find((k) => k === body.kind) as
    | WorkItemKind
    | undefined;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 400) : "";
  if (!kind || !title) {
    return NextResponse.json(
      { error: "Choose what kind of request this is and say what you need." },
      { status: 400 }
    );
  }
  if (body.dueDate && !isIsoDateString(body.dueDate)) {
    return NextResponse.json({ error: "Choose a valid due date." }, { status: 400 });
  }
  const forClient = CLIENT_WORK_KINDS.includes(kind);
  const item = await openWorkItem({
    matterId: id,
    kind,
    title,
    detail: typeof body.detail === "string" ? body.detail.trim().slice(0, 4000) : "",
    status: forClient ? "awaiting_client" : "awaiting_attorney",
    dueDate: body.dueDate ? String(body.dueDate) : undefined,
    createdByUserId: guard.user.id,
  });
  await addAuditEvent(
    id,
    "attorney",
    forClient ? "CLIENT_REQUEST_OPENED" : "REVIEW_OPENED",
    `${guard.user.fullName} opened "${title}".`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Opened a request on "${guard.matter.title}".`,
  });
  return NextResponse.json(
    { item, workspace: await getMatterWorkspaceForUser(id, guard.user) },
    { status: 201 }
  );
}
