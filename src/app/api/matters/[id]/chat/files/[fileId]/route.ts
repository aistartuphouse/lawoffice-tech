import { NextResponse } from "next/server";
import { CHAT_FILE_TYPES, isLegalPaper, renderChatFile } from "@/lib/assistant/chat-files";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { listChatMessages } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";
import { contentDisposition } from "@/lib/http";

export const maxDuration = 60;

/** A file Steve made. Only the person he made it for can open it. */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; fileId: string }> }
) {
  const { id, fileId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const file = (await listChatMessages(id, guard.user.id))
    .flatMap((m) => m.attachments ?? [])
    .find((a) => a.id === fileId);
  if (!file?.format || !file.content) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
  // Papers for a court or the other side come from counsel, also ones made before that rule.
  if (guard.user.role === "client" && (file.draft || isLegalPaper(file.name, file.content))) {
    return NextResponse.json(
      { error: "Your legal team prepares this document. Steve can ask them for it." },
      { status: 403 }
    );
  }
  try {
    const bytes = await renderChatFile(file);
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_CHAT_FILE_OPENED",
      detail: `Opened "${file.name}", made by Steve for matter "${guard.matter.title}".`,
    });
    const inline = file.format === "pdf" && new URL(req.url).searchParams.get("inline") === "1";
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": CHAT_FILE_TYPES[file.format],
        "Content-Disposition": contentDisposition(inline ? "inline" : "attachment", file.name),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "The file could not be opened. Please try again.", "matters/chat/files") },
      { status: 500 }
    );
  }
}
