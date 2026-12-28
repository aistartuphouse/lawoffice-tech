import { after, NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  addStageTiming,
  claimCleanContinuation,
  claimStallRecovery,
  deleteMatter,
  getEffectiveMatterAnalysisStatus,
  getMatterWorkspaceForUser,
  logSecurityEvent,
  updateMatterFields,
} from "@/lib/domain/db";
import type { ConflictStatus, MatterStage } from "@/lib/domain/types";
import {
  recordStalledAnalysisAbort,
  startBackgroundAnalysis,
} from "@/lib/pipeline/run-pipeline";
import {
  auditActionLabel,
  isConflictStatus,
  isMatterStage,
} from "@/lib/domain/validation";

export const maxDuration = 300;

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  if (!workspace) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_VIEWED",
    detail: `Viewed workspace for matter "${guard.matter.title}".`,
    dedupeWindowMs: 5 * 60 * 1000,
  });
  return NextResponse.json({ workspace });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = await req.json();

  if (body.continueAnalysis) {
    if (!(await getMatterWorkspaceForUser(id, guard.user))) {
      return NextResponse.json({ error: "Matter not found" }, { status: 404 });
    }
    if (body.isStallRecovery) {
      const claim = await claimStallRecovery(id);
      if (claim.action === "abort_stalled") {
        await recordStalledAnalysisAbort(id);
        return NextResponse.json({
          workspace: await getMatterWorkspaceForUser(id, guard.user),
        });
      }
      if (claim.action === "resume") {
        const job = startBackgroundAnalysis(id, {
          forceRescanWorkingCopies: false,
          isContinuation: true,
          isStallRecovery: true,
        });
        after(() => job);
      }
    } else {
      const claimed = await claimCleanContinuation(id);
      if (claimed) {
        const job = startBackgroundAnalysis(id, {
          forceRescanWorkingCopies: false,
          isContinuation: true,
        });
        after(() => job);
      }
    }
    return NextResponse.json(
      { workspace: await getMatterWorkspaceForUser(id, guard.user) },
      { status: 202 }
    );
  }

  if (body.reanalyze) {
    if (!(await getMatterWorkspaceForUser(id, guard.user))) {
      return NextResponse.json({ error: "Matter not found" }, { status: 404 });
    }
    const currentJob = await getEffectiveMatterAnalysisStatus(id);
    // Ignore repeat clicks while a run is already actively executing for this case.
    if (!currentJob || currentJob.stalled) {
      const onlyDocumentIds = body.documentId ? [String(body.documentId)] : undefined;
      const scanOnly = Boolean(body.scanOnly);
      const analyzeOnly = Boolean(body.analyzeOnly);
      const forceRescanWorkingCopies =
        scanOnly || analyzeOnly || body.retryFailedOnly || onlyDocumentIds
          ? false
          : true;
      const job = startBackgroundAnalysis(id, {
        forceRescanWorkingCopies,
        onlyDocumentIds,
        scanOnly,
        analyzeOnly,
      });
      after(() => job);
    }
    return NextResponse.json(
      { workspace: await getMatterWorkspaceForUser(id, guard.user) },
      { status: 202 }
    );
  }

  if (body.details && typeof body.details === "object") {
    const details = body.details as Record<string, unknown>;
    const isCounsel = guard.user.role !== "client";
    const read = (key: string, max: number) =>
      typeof details[key] === "string" ? (details[key] as string).trim().slice(0, max) : undefined;
    const title = read("title", 200);
    const courtName = isCounsel ? read("courtName", 200) : undefined;
    const docketNumber = isCounsel ? read("docketNumber", 80) : undefined;
    if (!isCounsel && (details.courtName !== undefined || details.docketNumber !== undefined)) {
      return NextResponse.json(
        { error: "Your legal team enters the court and docket number." },
        { status: 403 }
      );
    }
    if (title !== undefined && title.length < 3) {
      return NextResponse.json(
        { error: "Give the case a name of at least 3 characters." },
        { status: 400 }
      );
    }
    const before = guard.matter;
    const saved = await updateMatterFields(id, {
      ...(title !== undefined ? { title, titleSource: "user" as const } : {}),
      ...(courtName !== undefined ? { courtName: courtName || undefined } : {}),
      ...(docketNumber !== undefined ? { docketNumber: docketNumber || undefined } : {}),
    });
    if (!saved) return NextResponse.json({ error: "Case not found" }, { status: 404 });
    const changed = (
      [
        ["name", before.title, saved.title],
        ["court", before.courtName, saved.courtName],
        ["docket number", before.docketNumber, saved.docketNumber],
      ] as const
    ).filter(([, from, to]) => from !== to);
    if (changed.length) {
      const say = changed
        .map(([what, from, to]) => `${what} from "${from ?? "none"}" to "${to ?? "none"}"`)
        .join(", ");
      await addAuditEvent(
        id,
        isCounsel ? "attorney" : "client",
        "CASE_DETAILS_UPDATED",
        `${guard.user.fullName} changed the ${say}.`
      );
      await logAdminCrossAccess({
        user: guard.user,
        matter: guard.matter,
        eventType: "ADMIN_MATTER_MODIFIED",
        detail: `Changed the ${say}.`,
      });
    }
    return NextResponse.json({
      workspace: await getMatterWorkspaceForUser(id, guard.user),
    });
  }

  // Stage transitions (accept/decline/conflict clearance) require attorney, staff, or admin authorization
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const patch: {
    stage?: MatterStage;
    conflictStatus?: ConflictStatus;
    conflictNotes?: string;
  } = {};

  if (body.stage !== undefined) {
    if (!isMatterStage(body.stage)) {
      return NextResponse.json({ error: "Invalid stage." }, { status: 400 });
    }
    patch.stage = body.stage;
  }
  if (body.conflictStatus !== undefined) {
    if (!isConflictStatus(body.conflictStatus)) {
      return NextResponse.json({ error: "Invalid conflict status." }, { status: 400 });
    }
    patch.conflictStatus = body.conflictStatus;
  }
  if (body.conflictNotes !== undefined) patch.conflictNotes = String(body.conflictNotes);

  const updatedMatter = await updateMatterFields(id, patch);
  if (!updatedMatter) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }

  if (typeof body.reviewDurationMs === "number" && body.reviewDurationMs > 0) {
    await addStageTiming(
      id,
      "attorney_review",
      body.reviewDurationMs,
      "attorney",
      body.decisionNote ? String(body.decisionNote) : undefined
    );
  }

  await addAuditEvent(
    id,
    "attorney",
    auditActionLabel(body.actionLabel, "MATTER_STATUS_UPDATED"),
    body.decisionNote
      ? String(body.decisionNote)
      : `Updated stage to "${updatedMatter.stage}" (conflict: ${updatedMatter.conflictStatus}).`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MATTER_MODIFIED",
    detail: `Updated stage to "${updatedMatter.stage}" (conflict: ${updatedMatter.conflictStatus}).`,
  });

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  return NextResponse.json({ workspace });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  if (
    guard.user.role !== "admin" &&
    guard.matter.ownerUserId !== guard.user.id
  ) {
    return NextResponse.json(
      { error: "Only the matter owner or an administrator can remove this case." },
      { status: 403 }
    );
  }

  await deleteMatter(id);
  await logSecurityEvent({
    userId: guard.user.id,
    eventType:
      guard.user.role === "admin" && guard.matter.ownerUserId !== guard.user.id
        ? "ADMIN_MATTER_DELETED"
        : "MATTER_DELETED",
    targetMatterId: id,
    detail: `User ${guard.user.email} (${guard.user.role}) removed matter "${guard.matter.title}".`,
  });

  return NextResponse.json({ ok: true });
}
