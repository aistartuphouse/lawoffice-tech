import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { isDeskStaff } from "@/lib/auth/duties";
import { resolveCaseParticipants } from "@/lib/domain/admin-users";
import {
  addAuditEvent,
  addStageTiming,
  createMatter,
  getClientProfileForUser,
  grantMatterAccess,
  listMatterQueue,
  logSecurityEvent,
  syncDerivedDeadlines,
} from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import type { Matter } from "@/lib/domain/types";
import { evaluateTriage } from "@/lib/pipeline/triage";
import { publicErrorMessage } from "@/lib/errors";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const queue = await listMatterQueue(auth.user);
  return NextResponse.json({ matters: queue });
}

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    if (isDeskStaff(auth.user)) {
      return NextResponse.json({ error: "Your account can't open cases." }, { status: 403 });
    }
    const isClient = auth.user.role === "client";
    if (isClient) {
      // A client opens cases for themself. Who that is comes from the session.
      const same = (value: unknown, ...own: Array<string | undefined>) => {
        const given = typeof value === "string" ? value.trim().toLowerCase() : "";
        return !given || own.some((o) => o?.trim().toLowerCase() === given);
      };
      if (
        body.intakeFor === "client" ||
        body.clientUserId ||
        body.participants ||
        (body.ownerUserId !== undefined && body.ownerUserId !== auth.user.id) ||
        !same(body.clientEmail, auth.user.email) ||
        !same(body.clientName, auth.user.fullName, auth.user.organization)
      ) {
        await logSecurityEvent({
          userId: auth.user.id,
          eventType: "CASE_FOR_OTHER_PERSON_DENIED",
          detail: `User ${auth.user.email} (client) tried to open a case for someone else.`,
        });
        return NextResponse.json(
          { error: "You can open a case only for yourself. To change the name on it, update your name or company in Account Settings." },
          { status: 403 }
        );
      }
      body.clientName = undefined;
      body.clientEmail = undefined;
    }
    const intakeFor: "self" | "client" =
      isClient || body.intakeFor === "self"
        ? "self"
        : body.intakeFor === "client"
        ? "client"
        : auth.user.role === "client"
        ? "self"
        : "client";

    // An attorney or staff member can open the case for a client they already
    // work with. Anyone else's id gets the same answer as one that doesn't exist.
    const clientUserId =
      typeof body.clientUserId === "string" ? body.clientUserId.trim() : "";
    const linkedClient =
      clientUserId && intakeFor === "client"
        ? await getClientProfileForUser(auth.user, clientUserId)
        : null;
    if (clientUserId && !linkedClient) {
      return NextResponse.json(
        { error: "That client isn't in your client list. Choose another client or add a new one." },
        { status: 400 }
      );
    }

    // Administrators can add anyone with an account, and choose their access.
    if (body.participants && auth.user.role !== "admin") {
      return NextResponse.json(
        { error: "Only administrators can add people while starting a case." },
        { status: 403 }
      );
    }
    const chosen = await resolveCaseParticipants(body.participants, auth.user.id);
    if ("error" in chosen) {
      return NextResponse.json({ error: chosen.error }, { status: 400 });
    }
    const clientParticipant =
      intakeFor === "client"
        ? chosen.participants.find((p) => p.user.role === "client")?.user
        : undefined;

    const rawClientName =
      String(body.clientName || "").trim() ||
      linkedClient?.fullName ||
      clientParticipant?.fullName ||
      "";
    const rawClientEmail =
      linkedClient?.email ||
      String(body.clientEmail || "").trim() ||
      clientParticipant?.email ||
      "";

    const clientName =
      intakeFor === "self"
        ? rawClientName || auth.user.organization || auth.user.fullName
        : rawClientName;

    if (!clientName) {
      return NextResponse.json(
        { error: "Client name is required." },
        { status: 400 }
      );
    }
    if (clientName.length > 160) {
      return NextResponse.json(
        { error: "Client name must be 160 characters or fewer." },
        { status: 400 }
      );
    }

    const clientEmail =
      intakeFor === "self" ? rawClientEmail || auth.user.email : rawClientEmail;
    if (clientEmail && (clientEmail.length > 254 || !EMAIL_PATTERN.test(clientEmail))) {
      return NextResponse.json(
        { error: "Please enter a valid client email address." },
        { status: 400 }
      );
    }

    const opposingParty =
      String(body.opposingParty || "").trim() || "Counterparty (Pending Scan)";
    const jurisdiction =
      String(body.jurisdiction || "").trim() || "To be determined";
    const disputeType = String(body.disputeType || "Contract Dispute").trim();
    const clientSummary = String(body.clientSummary || "").trim();

    if (!clientName) {
      return NextResponse.json(
        { error: "Client name is required." },
        { status: 400 }
      );
    }

    const opposingAliases = Array.isArray(body.opposingAliases)
      ? body.opposingAliases.map((s: unknown) => String(s).trim()).filter(Boolean)
      : String(body.opposingAliases || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

    const hardDeadlineDate = body.hardDeadlineDate
      ? String(body.hardDeadlineDate).trim()
      : undefined;
    const hardDeadlineReason = body.hardDeadlineReason
      ? String(body.hardDeadlineReason).trim()
      : undefined;

    const claimedRaw = body.claimedAmountDollars ?? body.claimedAmount;
    const claimedNum =
      claimedRaw !== undefined && claimedRaw !== null && String(claimedRaw).trim() !== ""
        ? Number.parseFloat(String(claimedRaw).replace(/[$,\s]/g, ""))
        : NaN;
    const claimedAmountCents = Number.isNaN(claimedNum)
      ? undefined
      : Math.round(claimedNum * 100);

    const triage = evaluateTriage({
      clientName,
      opposingParty,
      opposingAliases,
      jurisdiction,
      disputeType,
      hardDeadlineDate,
      hardDeadlineReason,
      clientSummary,
    });

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    // Without a chosen name, the case is named from what is known about it.
    const title = String(body.title || "").trim().slice(0, 200);

    const newMatter: Matter = {
      id,
      title,
      clientName,
      clientEmail,
      opposingParty,
      opposingAliases,
      jurisdiction,
      disputeType,
      claimedAmountCents,
      hardDeadlineDate,
      hardDeadlineReason,
      clientSummary,
      stage: triage.initialStage,
      urgency: triage.urgency,
      conflictStatus: triage.conflictStatus,
      conflictNotes: triage.conflictNotes,
      engagementAcknowledged: Boolean(body.engagementAcknowledged),
      extractionProvider: resolveEffectiveProvider(),
      ownerUserId: auth.user.id,
      isSample: false,
      createdAt: now,
      updatedAt: now,
    };

    const matter = await createMatter(newMatter);
    if (linkedClient) {
      await grantMatterAccess(matter.id, linkedClient.id, "viewer");
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "MATTER_ACCESS_GRANTED",
        targetMatterId: matter.id,
        detail: `${auth.user.email} (${auth.user.role}) opened "${matter.title}" for existing client ${linkedClient.email} and granted viewer access.`,
      });
    }
    for (const { user, accessRole } of chosen.participants) {
      await grantMatterAccess(matter.id, user.id, accessRole);
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "ADMIN_MATTER_ACCESS_GRANTED",
        targetMatterId: matter.id,
        detail: `Admin ${auth.user.email} opened "${matter.title}" and granted ${accessRole} access to ${user.email}.`,
      });
    }
    await syncDerivedDeadlines(matter, []);

    const triageDurationMs =
      typeof body.triageDurationMs === "number" ? body.triageDurationMs : 35000;
    const actor = auth.user.role === "client" ? "client" : "attorney";
    await addStageTiming(matter.id, "client_triage", triageDurationMs, actor);
    await addAuditEvent(
      matter.id,
      actor,
      "TRIAGE_SUBMITTED",
      `Intake created for client "${matter.clientName}" (${matter.stage}). Conflict status: ${matter.conflictStatus}. Urgency: ${matter.urgency}.`
    );

    if (triage.urgency === "critical_deadline" || triage.conflictStatus === "potential_conflict") {
      await addAuditEvent(
        matter.id,
        "system",
        "AUTO_ESCALATION_TRIGGERED",
        [...triage.urgencyReasons, triage.conflictNotes].filter(Boolean).join(" | ")
      );
    }

    return NextResponse.json({ matter, triage }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Unable to create the case. Please try again.",
          "matters/create"
        ),
      },
      { status: 500 }
    );
  }
}
