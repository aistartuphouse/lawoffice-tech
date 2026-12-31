import { after, NextResponse } from "next/server";
import { buildGuidance, listQuestions } from "@/lib/assistant/guidance";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  getAssistantState,
  saveAssistantState,
} from "@/lib/domain/account-services";
import {
  insertClientStatement,
  listInbox,
  openWorkItem,
  setWorkItemStatus,
} from "@/lib/domain/case-activity";
import {
  addAuditEvent,
  addStageTiming,
  answerClarificationQuestion,
  getMatterWorkspaceForUser,
  updateFactVerification,
} from "@/lib/domain/db";
import { resolveEffectiveProvider } from "@/lib/domain/runtime-config";
import type { UserAccount } from "@/lib/domain/types";
import { publicErrorMessage } from "@/lib/errors";
import { suggestAfterAnswer } from "@/lib/pipeline/suggestions";

/** Long enough for the suggestions to be refreshed after the reply is sent. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

async function guidanceFor(id: string, user: UserAccount) {
  const [workspace, state, inbox] = await Promise.all([
    getMatterWorkspaceForUser(id, user),
    getAssistantState(user.id, id),
    listInbox(user.id),
  ]);
  if (!workspace) return null;
  return {
    workspace,
    state,
    guidance: buildGuidance(workspace, {
      role: user.role,
      state,
      unreadMessages: inbox.find((t) => t.matterId === id)?.unread ?? 0,
    }),
  };
}

const notFound = () => NextResponse.json({ error: "Case not found." }, { status: 404 });

/** What Steve should bring up on this case, for this person. */
export async function GET(_req: Request, context: Context) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const loaded = await guidanceFor(id, guard.user);
  return loaded ? NextResponse.json({ guidance: loaded.guidance }) : notFound();
}

/** Remembers what was seen or acknowledged, a skipped question, or a pause. */
export async function PATCH(req: Request, context: Context) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const state = await getAssistantState(guard.user.id, id);

  for (const [list, field] of [
    [body.acknowledge, "acknowledged"],
    [body.read, "read"],
  ] as const) {
    if (!Array.isArray(list)) continue;
    const marked = { ...state[field] };
    for (const n of list.slice(0, 50) as Array<Record<string, unknown>>) {
      if (typeof n?.key === "string" && typeof n.signature === "string") {
        marked[n.key.slice(0, 120)] = n.signature.slice(0, 200);
      }
    }
    state[field] = marked;
  }
  if (typeof body.paused === "boolean") {
    state.paused = body.paused;
    // Coming back means the questions set aside are welcome again.
    if (!body.paused) state.skipped = [];
  }
  if (typeof body.skip === "string") {
    state.skipped = [...new Set([...(state.skipped ?? []), body.skip.slice(0, 120)])];
  }
  await saveAssistantState(guard.user.id, id, state);
  const loaded = await guidanceFor(id, guard.user);
  return loaded ? NextResponse.json({ guidance: loaded.guidance }) : notFound();
}

/** Saves a client's answer word for word, as something they said. */
export async function POST(req: Request, context: Context) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  if (guard.user.role !== "client") {
    return NextResponse.json(
      { error: "Only the client can answer these questions." },
      { status: 403 }
    );
  }
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const response = typeof body.response === "string" ? body.response.trim() : "";
    if (!response) {
      return NextResponse.json({ error: "Write your answer first." }, { status: 400 });
    }
    if (response.length > 8000) {
      return NextResponse.json(
        { error: "Answers can be up to 8,000 characters." },
        { status: 400 }
      );
    }
    const before = await guidanceFor(id, guard.user);
    if (!before) return notFound();
    const question = listQuestions(before.workspace).find((q) => q.key === body.key);
    if (!question) {
      return NextResponse.json(
        { error: "That question was already answered." },
        { status: 409 }
      );
    }

    await insertClientStatement({
      matterId: id,
      userId: guard.user.id,
      questionKey: question.key,
      question: question.question,
      response,
    });
    if (question.clarificationId) {
      const answered = await answerClarificationQuestion(id, question.clarificationId, response);
      if (answered?.relatedFactId) {
        await updateFactVerification(id, answered.relatedFactId, {
          verificationStatus: "client_claim_unverified",
          attorneyNote: `Client clarification added: ${response}`,
        });
      }
      if (typeof body.durationMs === "number" && body.durationMs > 0) {
        await addStageTiming(id, "client_clarification", body.durationMs, "client");
      }
    }
    if (question.workItemId) {
      await setWorkItemStatus(id, question.workItemId, "awaiting_attorney", guard.user.id);
    }
    await openWorkItem({
      matterId: id,
      kind: "review_client_responses",
      title: "Review what the client added",
      detail: "The client added events, corrections or answers that need checking.",
      status: "awaiting_attorney",
    });
    await addAuditEvent(
      id,
      "client",
      "CLARIFICATION_SUBMITTED",
      `Answered "${question.question}": "${response}"`
    );
    if (resolveEffectiveProvider() !== "deterministic") after(() => suggestAfterAnswer(id));
    const now = await guidanceFor(id, guard.user);
    return NextResponse.json({ workspace: now?.workspace, guidance: now?.guidance });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Your answer wasn't saved. Please try again.",
          "matters/assistant"
        ),
      },
      { status: 500 }
    );
  }
}
