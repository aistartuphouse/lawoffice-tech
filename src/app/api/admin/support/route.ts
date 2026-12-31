import { NextResponse } from "next/server";
import { mayUseSupportDesk } from "@/lib/auth/duties";
import { requireApiUser, requireDuty } from "@/lib/auth/api-guard";
import { listSupportRequests, setSupportRequestStatus } from "@/lib/domain/account-services";
import { logSecurityEvent } from "@/lib/domain/db";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireDuty(auth.user, mayUseSupportDesk, "contact requests");
  if (roleError) return roleError;
  return NextResponse.json({ requests: await listSupportRequests() });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireDuty(auth.user, mayUseSupportDesk, "contact requests");
  if (roleError) return roleError;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = body.status === "closed" ? "closed" : body.status === "open" ? "open" : null;
  if (typeof body.id !== "string" || !status) {
    return NextResponse.json({ error: "Choose a request and a status." }, { status: 400 });
  }
  if (!(await setSupportRequestStatus(body.id, status, auth.user.id))) {
    return NextResponse.json({ error: "That request no longer exists." }, { status: 404 });
  }
  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "ADMIN_SUPPORT_UPDATED",
    detail: `User ${auth.user.email} marked a contact request ${status}.`,
    newValue: status,
  });
  return NextResponse.json({ requests: await listSupportRequests() });
}
