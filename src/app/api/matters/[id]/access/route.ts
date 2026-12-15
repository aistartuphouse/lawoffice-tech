import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import { getUserByEmail, getUserById } from "@/lib/auth/auth";
import {
  grantMatterAccess,
  listMatterAccessUsers,
  logSecurityEvent,
  revokeMatterAccess,
} from "@/lib/domain/db";

const SHARE_ROLES = new Set(["viewer", "attorney", "staff"] as const);

async function canManageMatterSharing(
  userId: string,
  userRole: string,
  matterOwnerId: string | undefined,
  matterId: string
): Promise<boolean> {
  if (userRole === "admin") return true;
  if (matterOwnerId && matterOwnerId === userId) return true;
  const members = await listMatterAccessUsers(matterId);
  return members.some(
    (m) =>
      m.userId === userId &&
      (m.accessRole === "owner" || m.accessRole === "attorney")
  );
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  return NextResponse.json({ members: await listMatterAccessUsers(id) });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const allowed = await canManageMatterSharing(
    guard.user.id,
    guard.user.role,
    guard.matter.ownerUserId,
    id
  );
  if (!allowed) {
    return NextResponse.json(
      { error: "Only the matter owner or assigned counsel can manage sharing." },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    email?: unknown;
    userId?: unknown;
    accessRole?: unknown;
  };

  const targetUser =
    typeof body.userId === "string" && body.userId.trim()
      ? await getUserById(body.userId.trim())
      : typeof body.email === "string" && body.email.trim()
      ? (await getUserByEmail(body.email.trim()))?.user ?? null
      : null;

  if (!targetUser) {
    return NextResponse.json(
      { error: "No registered account found for that email address." },
      { status: 404 }
    );
  }

  const rawRole =
    typeof body.accessRole === "string" ? body.accessRole.trim() : "viewer";
  const accessRole = SHARE_ROLES.has(rawRole as "viewer" | "attorney" | "staff")
    ? (rawRole as "viewer" | "attorney" | "staff")
    : "viewer";

  await grantMatterAccess(id, targetUser.id, accessRole);
  await logSecurityEvent({
    userId: guard.user.id,
    eventType: "MATTER_ACCESS_GRANTED",
    targetMatterId: id,
    detail: `${guard.user.email} (${guard.user.role}) granted ${accessRole} access on "${guard.matter.title}" to ${targetUser.email}.`,
  });

  return NextResponse.json({ members: await listMatterAccessUsers(id) });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const allowed = await canManageMatterSharing(
    guard.user.id,
    guard.user.role,
    guard.matter.ownerUserId,
    id
  );
  if (!allowed) {
    return NextResponse.json(
      { error: "Only the matter owner or assigned counsel can revoke access." },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { userId?: unknown };
  const targetUserId =
    typeof body.userId === "string" ? body.userId.trim() : "";
  if (!targetUserId) {
    return NextResponse.json({ error: "userId is required." }, { status: 400 });
  }
  if (guard.matter.ownerUserId === targetUserId) {
    return NextResponse.json(
      { error: "Cannot revoke access for the matter owner." },
      { status: 400 }
    );
  }

  await revokeMatterAccess(id, targetUserId);
  await logSecurityEvent({
    userId: guard.user.id,
    eventType: "MATTER_ACCESS_REVOKED",
    targetMatterId: id,
    detail: `${guard.user.email} (${guard.user.role}) revoked access on "${guard.matter.title}" from user ${targetUserId}.`,
  });

  return NextResponse.json({ members: await listMatterAccessUsers(id) });
}
