import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { isDeskStaff } from "@/lib/auth/duties";
import { getUserByEmail, getUserById } from "@/lib/auth/auth";
import {
  getMatter,
  grantMatterAccess,
  listMatterAccessUsers,
  logSecurityEvent,
  revokeMatterAccess,
} from "@/lib/domain/db";

const VALID_ACCESS_ROLES = new Set(["owner", "attorney", "staff", "viewer"] as const);

export async function GET(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const matterId = new URL(req.url).searchParams.get("matterId")?.trim() || "";
  if (!matterId) {
    return NextResponse.json({ error: "matterId is required." }, { status: 400 });
  }
  const matter = await getMatter(matterId);
  if (!matter) {
    return NextResponse.json({ error: "Matter not found." }, { status: 404 });
  }

  return NextResponse.json({ members: await listMatterAccessUsers(matterId) });
}

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as {
    matterId?: unknown;
    email?: unknown;
    userId?: unknown;
    accessRole?: unknown;
  };
  const matterId = typeof body.matterId === "string" ? body.matterId.trim() : "";
  const matter = matterId ? await getMatter(matterId) : null;
  if (!matter) {
    return NextResponse.json({ error: "Matter not found." }, { status: 404 });
  }

  const targetUser =
    typeof body.userId === "string" && body.userId.trim()
      ? await getUserById(body.userId.trim())
      : typeof body.email === "string" && body.email.trim()
      ? (await getUserByEmail(body.email.trim()))?.user ?? null
      : null;
  if (!targetUser) {
    return NextResponse.json({ error: "Target user not found." }, { status: 404 });
  }

  const rawAccessRole =
    typeof body.accessRole === "string" ? body.accessRole.trim() : "viewer";
  const accessRole = VALID_ACCESS_ROLES.has(
    rawAccessRole as "owner" | "attorney" | "staff" | "viewer"
  )
    ? (rawAccessRole as "owner" | "attorney" | "staff" | "viewer")
    : "viewer";

  if (isDeskStaff(targetUser)) {
    return NextResponse.json({ error: `${targetUser.fullName} works at the help or billing desk, so they can't be added to a case.` }, { status: 409 });
  }
  if (matter.ownerUserId === targetUser.id) {
    return NextResponse.json(
      { error: `${targetUser.fullName} already owns this case.` },
      { status: 409 }
    );
  }
  const members = await listMatterAccessUsers(matterId);
  if (members.some((m) => m.userId === targetUser.id && m.accessRole === accessRole)) {
    // Nothing to change, so nothing to record.
    return NextResponse.json({ members });
  }

  await grantMatterAccess(matterId, targetUser.id, accessRole);
  await logSecurityEvent({
    userId: auth.user.id,
    targetUserId: targetUser.id,
    previousValue: members.find((m) => m.userId === targetUser.id)?.accessRole ?? "none",
    newValue: accessRole,
    eventType: "ADMIN_MATTER_ACCESS_GRANTED",
    targetMatterId: matterId,
    detail: `Admin ${auth.user.email} granted ${accessRole} access on "${matter.title}" to ${targetUser.email}.`,
  });

  return NextResponse.json({ members: await listMatterAccessUsers(matterId) });
}

export async function DELETE(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as {
    matterId?: unknown;
    userId?: unknown;
  };
  const matterId = typeof body.matterId === "string" ? body.matterId.trim() : "";
  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  if (!matterId || !userId) {
    return NextResponse.json(
      { error: "matterId and userId are required." },
      { status: 400 }
    );
  }
  const matter = await getMatter(matterId);
  if (!matter) {
    return NextResponse.json({ error: "Matter not found." }, { status: 404 });
  }
  if (matter.ownerUserId === userId) {
    return NextResponse.json(
      { error: "Cannot revoke access for the matter owner." },
      { status: 400 }
    );
  }

  const before = (await listMatterAccessUsers(matterId)).find((m) => m.userId === userId);
  await revokeMatterAccess(matterId, userId);
  await logSecurityEvent({
    userId: auth.user.id,
    targetUserId: userId,
    previousValue: before?.accessRole ?? "none",
    newValue: "none",
    eventType: "ADMIN_MATTER_ACCESS_REVOKED",
    targetMatterId: matterId,
    detail: `Admin ${auth.user.email} revoked access on "${matter.title}" from user ${userId}.`,
  });

  return NextResponse.json({ members: await listMatterAccessUsers(matterId) });
}
