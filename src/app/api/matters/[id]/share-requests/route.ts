import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import { getUserByEmail, getUserById, isEmail, normalizeEmail } from "@/lib/auth/auth";
import { addAuditEvent, grantMatterAccess, listMatterAccessUsers, logSecurityEvent } from "@/lib/domain/db";
import {
  canManageSharing,
  closeShareRequest,
  insertShareRequest,
  listShareRequests,
  reopenShareRequest,
} from "@/lib/domain/share-requests";
import type { Matter, ShareRequest, UserAccount } from "@/lib/domain/types";

const MAX_WAITING = 5;
const problem = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Only an active attorney account can be given access this way. */
async function attorneyFor(email: string): Promise<UserAccount | null> {
  const user = (await getUserByEmail(email))?.user;
  return user?.isActive && user.role === "attorney" ? user : null;
}

/**
 * Clients see their own requests, and never whether an address has an account.
 * People who manage the case see what is waiting and who it would let in.
 */
async function requestsFor(user: UserAccount, matter: Matter) {
  const all = await listShareRequests(matter.id);
  if (user.role === "client") {
    const members = new Set(
      (await listMatterAccessUsers(matter.id)).map((m) => normalizeEmail(m.email))
    );
    return all
      .filter((r) => r.requestedByUserId === user.id)
      .map((r) => ({ ...r, ended: r.status === "approved" && !members.has(r.attorneyEmail) }));
  }
  return Promise.all(
    all
      .filter((r) => r.status === "pending")
      .map(async (r) => ({ ...r, attorneyName: (await attorneyFor(r.attorneyEmail))?.fullName }))
  );
}

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  if (guard.user.role !== "client" && !(await canManageSharing(guard.user, guard.matter))) {
    return NextResponse.json({ requests: [] });
  }
  return NextResponse.json({ requests: await requestsFor(guard.user, guard.matter) });
}

/** A client asks for an attorney to be let in. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const { user, matter } = guard;
  const roleError = await requireRole(user, ["client"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as { email?: unknown; note?: unknown };
  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
  if (!isEmail(email)) return problem("Enter the attorney's full email address.", 400);
  if (email === normalizeEmail(user.email)) {
    return problem("That is your own email address. Enter the attorney's.", 400);
  }

  const owner = matter.ownerUserId ? await getUserById(matter.ownerUserId) : null;
  const onCase = [...(await listMatterAccessUsers(id)), ...(owner ? [owner] : [])];
  if (onCase.some((m) => normalizeEmail(m.email) === email)) {
    return problem("This person can already open this case.", 409);
  }

  const waiting = (await listShareRequests(id)).filter((r) => r.status === "pending");
  if (waiting.some((r) => r.attorneyEmail === email)) {
    return problem("There is already a request for this attorney. Your legal team is checking it.", 409);
  }
  if (waiting.length >= MAX_WAITING) {
    return problem("Your legal team still has several requests to check. Please wait for an answer first.", 409);
  }

  await insertShareRequest({ matterId: id, requestedByUserId: user.id, attorneyEmail: email, note });
  await addAuditEvent(id, "client", "SHARE_REQUESTED", `${user.fullName} asked to share the case with ${email}.`);
  await logSecurityEvent({
    userId: user.id,
    eventType: "MATTER_SHARE_REQUESTED",
    targetMatterId: id,
    detail: `${user.email} asked to share "${matter.title}" with ${email}.`,
  });
  return NextResponse.json({ requests: await requestsFor(user, matter) }, { status: 201 });
}

/** The client takes a request back, or someone who manages the case decides. */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const { user, matter } = guard;

  const body = (await req.json().catch(() => ({}))) as { requestId?: unknown; decision?: unknown };
  const request = (await listShareRequests(id)).find((r) => r.id === body.requestId);
  const mine = user.role === "client";
  if (!request || (mine && request.requestedByUserId !== user.id)) {
    return problem("That request no longer exists.", 404);
  }

  const { decision } = body;
  const allowed = mine
    ? decision === "cancelled"
    : (decision === "approved" || decision === "declined") && (await canManageSharing(user, matter));
  if (!allowed) return problem("You can't make this decision.", 403);

  const failed = await decide(request, decision as "approved" | "declined" | "cancelled", user, matter);
  if (failed) return failed;
  return NextResponse.json({
    requests: await requestsFor(user, matter),
    ...(mine ? {} : { members: await listMatterAccessUsers(id) }),
  });
}

async function decide(
  request: ShareRequest,
  decision: "approved" | "declined" | "cancelled",
  user: UserAccount,
  matter: Matter
): Promise<NextResponse | null> {
  const attorney = decision === "approved" ? await attorneyFor(request.attorneyEmail) : null;
  if (decision === "approved" && !attorney) {
    return problem(
      "There is no active attorney account with this email address. They need one before you can approve this.",
      409
    );
  }
  if (!(await closeShareRequest(request.id, decision, user.id))) {
    return problem("This request was already answered.", 409);
  }
  if (attorney) {
    try {
      const already = (await listMatterAccessUsers(matter.id)).some((m) => m.userId === attorney.id);
      if (!already && matter.ownerUserId !== attorney.id) {
        await grantMatterAccess(matter.id, attorney.id, "attorney");
      }
    } catch (err) {
      await reopenShareRequest(request.id);
      throw err;
    }
  }
  const did = { approved: "approved", declined: "declined", cancelled: "took back" }[decision];
  await addAuditEvent(
    matter.id,
    user.role === "client" ? "client" : "attorney",
    `SHARE_REQUEST_${decision.toUpperCase()}`,
    `${user.fullName} ${did} the request to share the case with ${request.attorneyEmail}.`
  );
  await logSecurityEvent({
    userId: user.id,
    eventType: attorney ? "MATTER_ACCESS_GRANTED" : "MATTER_SHARE_REQUEST_CLOSED",
    targetMatterId: matter.id,
    detail: `${user.email} (${user.role}) ${did} the request from ${request.requestedByName} to share "${matter.title}" with ${request.attorneyEmail}.`,
  });
  return null;
}
