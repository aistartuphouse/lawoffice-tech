import { NextResponse } from "next/server";
import { requireMatterAccess, requireRole } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatter,
  getMatterWorkspace,
  getMatterWorkspaceForUser,
  updateMatterFields,
} from "@/lib/domain/db";
import type { OpposingPartyAssessment } from "@/lib/domain/types";
import { publicErrorMessage } from "@/lib/errors";
import {
  buildMatterUpdateForOpposingParty,
  detectOpposingParty,
  isPendingOpposingParty,
} from "@/lib/pipeline/opposing-party";

export const maxDuration = 300;

/**
 * POST /api/matters/:id/opposing-party
 *   { "detect": true }                     ask AI to identify the opposing party from documents
 *   { "confirm": true }                    confirm the current opposing party
 *   { "opposingParty": "...", "opposingAliases"?: string[] }   set by hand
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  const body = (await req.json().catch(() => ({}))) as {
    detect?: unknown;
    confirm?: unknown;
    opposingParty?: unknown;
    opposingAliases?: unknown;
  };
  const actor = guard.user.role === "client" ? "client" : "attorney";

  try {
    const ws = await getMatterWorkspace(id);
    if (!ws) {
      return NextResponse.json({ error: "Matter not found" }, { status: 404 });
    }

    if (body.detect === true) {
      const askedAt = new Date().toISOString();
      const assessment = await detectOpposingParty(
        ws.matter,
        ws.documents,
        ws.pagesByDocument
      );
      if (!assessment) {
        return NextResponse.json(
          {
            error:
              "Could not identify an opposing party from the scanned files yet. Enter it manually with Edit.",
          },
          { status: 422 }
        );
      }

      const latest = (await getMatter(id))?.opposingPartyAssessment;
      if (latest?.source === "user" && latest.decidedAt > askedAt) {
        return NextResponse.json({
          workspace: await getMatterWorkspaceForUser(id, guard.user),
        });
      }

      const patch = buildMatterUpdateForOpposingParty(ws.matter, assessment);
      await updateMatterFields(id, patch);
      await addAuditEvent(
        id,
        actor === "client" ? "client" : "ai_pipeline",
        "OPPOSING_PARTY_DETECTED",
        `AI identified opposing party "${assessment.name}" (${assessment.confidence} confidence), requested by ${guard.user.fullName}.`
      );
      return NextResponse.json({
        workspace: await getMatterWorkspaceForUser(id, guard.user),
      });
    }

    if (body.confirm === true) {
      if (isPendingOpposingParty(ws.matter.opposingParty)) {
        return NextResponse.json(
          { error: "No opposing party to confirm yet. Enter or detect one first." },
          { status: 400 }
        );
      }
      const prev = ws.matter.opposingPartyAssessment;
      const confirmed: OpposingPartyAssessment = {
        name: ws.matter.opposingParty,
        aliases: ws.matter.opposingAliases,
        source: "user",
        confidence: "high",
        rationale: prev?.rationale
          ? `${prev.rationale} Confirmed by ${guard.user.fullName} (${guard.user.role}).`
          : `Confirmed by ${guard.user.fullName} (${guard.user.role}).`,
        evidence: prev?.evidence ?? [],
        provider: prev?.provider,
        decidedAt: new Date().toISOString(),
        decidedBy: guard.user.fullName,
      };
      await updateMatterFields(id, { opposingPartyAssessment: confirmed });
      await addAuditEvent(
        id,
        actor,
        "OPPOSING_PARTY_CONFIRMED",
        `${guard.user.fullName} confirmed opposing party "${ws.matter.opposingParty}".`
      );
      return NextResponse.json({
        workspace: await getMatterWorkspaceForUser(id, guard.user),
      });
    }

    if (typeof body.opposingParty === "string") {
      const name = body.opposingParty.trim().slice(0, 160);
      if (!name || isPendingOpposingParty(name)) {
        return NextResponse.json(
          { error: "Opposing party name is required." },
          { status: 400 }
        );
      }
      const aliases = Array.isArray(body.opposingAliases)
        ? body.opposingAliases.map((a) => String(a || "").trim()).filter(Boolean)
        : typeof body.opposingAliases === "string"
        ? body.opposingAliases
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean)
        : ws.matter.opposingAliases;

      const assessment: OpposingPartyAssessment = {
        name,
        aliases: Array.from(new Set(aliases)).filter(
          (a) => a.toLowerCase() !== name.toLowerCase()
        ),
        source: "user",
        confidence: "high",
        rationale: `Set by ${guard.user.fullName} (${guard.user.role}).`,
        evidence: [],
        decidedAt: new Date().toISOString(),
        decidedBy: guard.user.fullName,
      };
      const patch = buildMatterUpdateForOpposingParty(ws.matter, assessment);
      await updateMatterFields(id, patch);
      await addAuditEvent(
        id,
        actor,
        "OPPOSING_PARTY_SET",
        `${guard.user.fullName} set opposing party to "${name}".`
      );
      return NextResponse.json({
        workspace: await getMatterWorkspaceForUser(id, guard.user),
      });
    }

    return NextResponse.json(
      { error: 'Send { "detect": true }, { "confirm": true }, or { "opposingParty": "..." }.' },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Could not update the opposing party. Please try again.",
          "matters/opposing-party"
        ),
      },
      { status: 500 }
    );
  }
}
