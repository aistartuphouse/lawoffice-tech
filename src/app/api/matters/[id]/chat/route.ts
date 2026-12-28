import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { withoutContent } from "@/lib/assistant/chat-files";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  clearChatMessages,
  getMatterWorkspaceForUser,
  insertChatMessage,
  listChatMessages,
} from "@/lib/domain/db";
import type { MatterChatMessage } from "@/lib/domain/types";
import { publicErrorMessage } from "@/lib/errors";
import { generateMatterChatReply } from "@/lib/pipeline/chat-bot";

export const maxDuration = 300;

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const messages = await listChatMessages(id, guard.user.id);
  return NextResponse.json({ messages: messages.map(withoutContent) });
}

export async function POST(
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

  try {
    const body = await req.json().catch(() => ({}));
    const rawMsg = typeof body.message === "string" ? body.message.trim() : "";
    if (!rawMsg) {
      return NextResponse.json(
        { error: "Please enter a message." },
        { status: 400 }
      );
    }
    const text = rawMsg.slice(0, 4000);

    const history = await listChatMessages(id, guard.user.id);
    const userMessage: MatterChatMessage = {
      id: crypto.randomUUID(),
      matterId: id,
      userId: guard.user.id,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    await insertChatMessage(userMessage);

    const reply = await generateMatterChatReply({
      workspace,
      history,
      userMessage: text,
      userRole: guard.user.role,
      userId: guard.user.id,
    });

    const assistantMessage: MatterChatMessage = {
      id: crypto.randomUUID(),
      matterId: id,
      userId: guard.user.id,
      role: "assistant",
      content: reply.content,
      citations: reply.citations.length > 0 ? reply.citations : undefined,
      attachments: reply.attachments?.length ? reply.attachments : undefined,
      createdAt: new Date().toISOString(),
    };
    await insertChatMessage(assistantMessage);

    return NextResponse.json({ userMessage, assistantMessage: withoutContent(assistantMessage) });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "Unable to answer right now. Please try again.",
          "matters/chat"
        ),
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  await clearChatMessages(id, guard.user.id);
  return NextResponse.json({ ok: true, messages: [] });
}
