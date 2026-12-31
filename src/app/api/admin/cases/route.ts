import { NextResponse } from "next/server";
import { requireApiUser, requireDuty, requireRole } from "@/lib/auth/api-guard";
import { getUserById } from "@/lib/auth/auth";
import { mayUseSupportDesk } from "@/lib/auth/duties";
import { listAssignable, listCaseTeams, replaceAttorney, setCaseSupport } from "@/lib/domain/case-desk";
import { addAuditEvent, getMatter, listMatterAccessUsers, logSecurityEvent } from "@/lib/domain/db";

/** Who is on which case. Administrators see all, support staff the ones assigned to them. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const { user } = auth;
  const denied = await requireDuty(user, mayUseSupportDesk, "the case directory");
  if (denied) return denied;
  const admin = user.role === "admin";
  const [cases, people] = await Promise.all([
    listCaseTeams(admin ? undefined : user.id),
    admin ? listAssignable() : undefined,
  ]);
  return NextResponse.json({ cases, people });
}

/** Changes the attorney or the support person on a case. */
export async function PATCH(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const matter = typeof body.matterId === "string" ? await getMatter(body.matterId) : null;
  if (!matter) return NextResponse.json({ error: "Case not found." }, { status: 404 });
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
  const record = async (what: string, targetUserId: string | undefined, previousValue: string, newValue: string) => {
    await logSecurityEvent({
      userId: auth.user.id,
      targetUserId,
      targetMatterId: matter.id,
      eventType: "ADMIN_CASE_REASSIGNED",
      detail: `Admin ${auth.user.email} changed the ${what} on "${matter.title}".`,
      previousValue,
      newValue,
    });
    await addAuditEvent(matter.id, "system", "CASE_REASSIGNED", `The ${what} on this case changed from ${previousValue} to ${newValue}.`);
  };

  if (body.supportUserId !== undefined) {
    const before = (await listCaseTeams()).find((c) => c.id === matter.id)?.support;
    const to = typeof body.supportUserId === "string" && body.supportUserId ? await getUserById(body.supportUserId) : null;
    if (body.supportUserId && (!to?.isActive || to.role !== "staff" || to.staffDuty !== "support")) {
      return bad("Choose an active support staff member.");
    }
    if (before?.id !== to?.id) {
      await setCaseSupport(matter.id, to?.id ?? null);
      await record("support person", to?.id, before?.fullName ?? "nobody", to?.fullName ?? "nobody");
    }
  } else if (typeof body.attorneyId === "string") {
    const to = await getUserById(body.attorneyId);
    if (!to?.isActive || to.role !== "attorney") return bad("Choose an active attorney.");
    const fromId = typeof body.fromAttorneyId === "string" && body.fromAttorneyId ? body.fromAttorneyId : null;
    const from = fromId ? await getUserById(fromId) : null;
    const members = await listMatterAccessUsers(matter.id);
    if (fromId && matter.ownerUserId !== fromId && !members.some((m) => m.userId === fromId)) {
      return bad("That attorney is no longer on this case. Refresh the list.", 409);
    }
    if (from && from.role !== "attorney") return bad("Only an attorney can be replaced here.");
    if (from?.id === to.id) return bad("That attorney is already on this case.");
    await replaceAttorney(matter.id, fromId, to.id);
    await record("attorney", to.id, from?.fullName ?? "nobody", to.fullName);
  } else return bad("Choose who to put on this case.");
  return NextResponse.json({ cases: await listCaseTeams(), people: await listAssignable() });
}
