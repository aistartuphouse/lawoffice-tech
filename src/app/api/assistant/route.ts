import { NextResponse } from "next/server";
import { answerGeneralQuestion } from "@/lib/assistant/concierge";
import { buildGuidance, type SteveNotice } from "@/lib/assistant/guidance";
import { consumeAuthRateLimit, getCurrentUser } from "@/lib/auth/auth";
import { getAssistantState, listSupportRequests } from "@/lib/domain/account-services";
import { listInbox } from "@/lib/domain/case-activity";
import { getMatterWorkspaceForUser } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";

const MAX_CASES = 12;

/** What Steve should bring up on a dashboard, across the person's own cases. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ notices: [] });

  const inbox = await listInbox(user.id);
  const perCase = await Promise.all(
    inbox.slice(0, MAX_CASES).map(async (thread) => {
      const [workspace, state] = await Promise.all([
        getMatterWorkspaceForUser(thread.matterId, user),
        getAssistantState(user.id, thread.matterId),
      ]);
      return workspace
        ? buildGuidance(workspace, { role: user.role, state, unreadMessages: thread.unread })
            .notices
        : [];
    })
  );
  const rank = { urgent: 0, important: 1, standard: 2 };
  const notices: SteveNotice[] = perCase
    .flat()
    .sort((a, b) => rank[a.level] - rank[b.level])
    .slice(0, 12);
  const openSupport =
    user.role === "admin"
      ? (await listSupportRequests()).filter((r) => r.status === "open").length
      : 0;
  return NextResponse.json({ notices, openSupport });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const rate = await consumeAuthRateLimit(req, "assistant", user ? 120 : 30, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "That's a lot of questions at once. Please try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 1500) : "";
    if (!message) {
      return NextResponse.json({ error: "Write a question first." }, { status: 400 });
    }
    return NextResponse.json({ reply: await answerGeneralQuestion(user, message) });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "I couldn't answer that. Please try again.", "assistant") },
      { status: 500 }
    );
  }
}
