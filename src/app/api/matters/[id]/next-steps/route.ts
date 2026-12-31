import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatter,
  getMatterWorkspaceForUser,
  updateMatterFields,
} from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { publicErrorMessage } from "@/lib/errors";
import { needsUpload, resolveClientNextSteps, resolveFirmSteps } from "@/lib/pipeline/client-steps";
import { refreshSuggestions } from "@/lib/pipeline/suggestions";

export const maxDuration = 300;

export async function POST(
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

  const provider = resolveEffectiveProvider();
  if (provider === "deterministic") {
    return NextResponse.json(
      {
        error:
          "Steve can't work out new steps right now because the AI service isn't available. The current list still stands.",
      },
      { status: 503 }
    );
  }

  try {
    const steps = await refreshSuggestions(id, provider);
    if (!steps) return NextResponse.json({ error: "Matter not found" }, { status: 404 });
    await addAuditEvent(
      id,
      guard.user.role === "client" ? "client" : "ai_pipeline",
      "AI_NEXT_STEPS_GENERATED",
      `AI (${provider}) generated ${steps.length} tailored next legal step(s), requested by ${guard.user.fullName}.`
    );

    return NextResponse.json({
      workspace: await getMatterWorkspaceForUser(id, guard.user),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Could not generate AI next legal steps right now. Please try again.",
          "matters/next-steps"
        ),
      },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  if (!workspace) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const stepId = typeof body.stepId === "string" ? body.stepId : "";
  const completed = Boolean(body.completed);

  if (!stepId) {
    return NextResponse.json({ error: "stepId is required." }, { status: 400 });
  }

  const currentSteps = [
    ...resolveClientNextSteps(workspace),
    ...(guard.user.role === "client" ? [] : resolveFirmSteps(workspace)),
  ];
  const found = currentSteps.some((s) => s.id === stepId);
  if (!found) {
    return NextResponse.json({ error: "Next step not found." }, { status: 404 });
  }

  const step = currentSteps.find((s) => s.id === stepId)!;
  if (guard.user.role === "client" && needsUpload(step)) {
    return NextResponse.json(
      { error: "This is done once the record is uploaded. Upload it here, or ask your legal team if you don't have it." },
      { status: 409 }
    );
  }
  // Changes the saved list itself: what is on screen has been checked and trimmed.
  const saved = (await getMatter(id))?.clientNextSteps;
  const nextSteps = (saved?.length ? saved : [...currentSteps, ...resolveFirmSteps(workspace)]).map(
    ({ uploads: _uploads, ...s }) => (s.id === stepId ? { ...s, completed } : s)
  );

  await updateMatterFields(id, { clientNextSteps: nextSteps });

  const toggled = nextSteps.find((s) => s.id === stepId);
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    completed ? "CLIENT_STEP_COMPLETED" : "CLIENT_STEP_REOPENED",
    `${guard.user.fullName} marked next legal step "${toggled?.title || stepId}" as ${
      completed ? "completed" : "open"
    }.`
  );

  return NextResponse.json({
    workspace: await getMatterWorkspaceForUser(id, guard.user),
  });
}
