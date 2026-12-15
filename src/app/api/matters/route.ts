import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  addStageTiming,
  createMatter,
  listMatterQueue,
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
    const intakeFor: "self" | "client" =
      body.intakeFor === "self"
        ? "self"
        : body.intakeFor === "client"
        ? "client"
        : auth.user.role === "client"
        ? "self"
        : "client";

    const rawClientName = String(body.clientName || "").trim();
    const rawClientEmail = String(body.clientEmail || "").trim();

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
    const title =
      String(body.title || "").trim() ||
      (opposingParty !== "Counterparty (Pending Scan)"
        ? `${clientName} v. ${opposingParty}`
        : `${clientName} — New Case Matter`);

    const matter: Matter = {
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

    await createMatter(matter);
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
