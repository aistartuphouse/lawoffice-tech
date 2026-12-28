import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import {
  insertCaseMessage,
  listCaseMessages,
  markMessagesRead,
} from "@/lib/domain/case-activity";
import { addAuditEvent, listDocumentsByMatter } from "@/lib/domain/db";

type Context = { params: Promise<{ id: string }> };

/** Messages between people on the case. Steve's chat is kept separately. */
export async function GET(req: Request, context: Context) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MESSAGES_VIEWED",
    detail: `Read the messages on "${guard.matter.title}".`,
    dedupeWindowMs: 5 * 60 * 1000,
  });
  const messages = await listCaseMessages(id);
  if (new URL(req.url).searchParams.get("read") === "1") {
    await markMessagesRead(id, guard.user.id);
  }
  return NextResponse.json({ messages });
}

export async function POST(req: Request, context: Context) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const wanted = Array.isArray(body.attachmentIds)
    ? body.attachmentIds.filter((x): x is string => typeof x === "string").slice(0, 10)
    : [];
  if (!text && wanted.length === 0) {
    return NextResponse.json({ error: "Write a message first." }, { status: 400 });
  }
  if (text.length > 8000) {
    return NextResponse.json(
      { error: "Messages can be up to 8,000 characters." },
      { status: 400 }
    );
  }
  const onCase = new Set((await listDocumentsByMatter(id)).map((d) => d.id));
  if (wanted.some((docId) => !onCase.has(docId))) {
    return NextResponse.json(
      { error: "One of the attached files is no longer on this case." },
      { status: 400 }
    );
  }
  await insertCaseMessage(id, guard.user, text, wanted);
  await addAuditEvent(
    id,
    guard.user.role === "client" ? "client" : "attorney",
    "MESSAGE_SENT",
    `${guard.user.fullName} sent a message.`
  );
  await logAdminCrossAccess({
    user: guard.user,
    matter: guard.matter,
    eventType: "ADMIN_MESSAGE_SENT",
    detail: `Sent a message on "${guard.matter.title}".`,
  });
  return NextResponse.json({ messages: await listCaseMessages(id) }, { status: 201 });
}
