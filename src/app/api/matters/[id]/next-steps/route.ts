import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  updateMatterFields,
} from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import { publicErrorMessage } from "@/lib/errors";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";
import { generateAiClientNextSteps } from "@/lib/pipeline/extractor";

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
          "No live AI provider is configured. Set an AI API key to generate AI-recommended next legal steps.",
      },
      { status: 400 }
    );
  }

  try {
    const completedTitles = new Set(
      (workspace.matter.clientNextSteps || [])
        .filter((s) => s.completed)
        .map((s) => s.title.toLowerCase().trim())
    );
    const aiSteps = await generateAiClientNextSteps(workspace, provider);
    const merged = aiSteps.map((s) => ({
      ...s,
      completed: completedTitles.has(s.title.toLowerCase().trim()),
    }));

    await updateMatterFields(id, { clientNextSteps: merged });
    await addAuditEvent(
      id,
      guard.user.role === "client" ? "client" : "ai_pipeline",
      "AI_NEXT_STEPS_GENERATED",
      `AI (${provider}) generated ${merged.length} tailored next legal step(s), requested by ${guard.user.fullName}.`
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

  const currentSteps = resolveClientNextSteps(workspace);
  const found = currentSteps.some((s) => s.id === stepId);
  if (!found) {
    return NextResponse.json({ error: "Next step not found." }, { status: 404 });
  }

  const nextSteps = currentSteps.map((s) =>
    s.id === stepId ? { ...s, completed } : s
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
