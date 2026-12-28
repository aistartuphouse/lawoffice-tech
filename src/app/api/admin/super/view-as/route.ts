import { NextResponse } from "next/server";
import { getUserById } from "@/lib/auth/auth";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import {
  canUserAccessMatter,
  getMatter,
  getMatterWorkspaceForUser,
  logSecurityEvent,
} from "@/lib/domain/db";

/**
 * Shows a case the way another person sees it. This only reads: the session
 * stays the administrator's own, so nothing can be done in the other person's name.
 */
export async function POST(req: Request) {
  const auth = await requireSuperAdmin();
  if (auth.error) return auth.error;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (reason.length < 5) {
    return NextResponse.json({ error: "Say why you need this view." }, { status: 400 });
  }
  const target = typeof body.userId === "string" ? await getUserById(body.userId) : null;
  const matter = typeof body.matterId === "string" ? await getMatter(body.matterId) : null;
  if (!target || !matter || !(await canUserAccessMatter(target, matter))) {
    return NextResponse.json({ error: "That person can't open this case." }, { status: 404 });
  }
  await logSecurityEvent({
    userId: auth.user.id,
    targetUserId: target.id,
    targetMatterId: matter.id,
    eventType: "SUPER_ADMIN_VIEWED_AS",
    detail: `Admin ${auth.user.email} viewed "${matter.title}" as ${target.email} sees it. Reason: ${reason}`,
  });
  return NextResponse.json({
    workspace: await getMatterWorkspaceForUser(matter.id, target),
    viewingAs: { id: target.id, fullName: target.fullName, role: target.role },
  });
}
