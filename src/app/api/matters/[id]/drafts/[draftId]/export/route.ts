import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { addAuditEvent, getDraft } from "@/lib/domain/db";
import { isLegalDraftExportFormat } from "@/lib/domain/validation";
import { publicErrorMessage } from "@/lib/errors";
import {
  buildDraftDocx,
  buildDraftPdf,
  buildDraftText,
  draftFilename,
} from "@/lib/drafting/export";

export const maxDuration = 120;

const CONTENT_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
} as const;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; draftId: string }> }
) {
  const { id, draftId } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") || "pdf";
  const inline = url.searchParams.get("inline") === "1";

  if (!isLegalDraftExportFormat(format)) {
    return NextResponse.json(
      { error: 'Unsupported format. Use "pdf", "docx", or "txt".' },
      { status: 400 }
    );
  }

  const draft = await getDraft(id, draftId);
  const isStaff =
    guard.user.role === "attorney" ||
    guard.user.role === "staff" ||
    guard.user.role === "admin";
  if (!draft || (!isStaff && draft.visibility === "attorney_only")) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  }

  try {
    let payload: Buffer;
    if (format === "pdf") {
      payload = Buffer.from(await buildDraftPdf(draft));
    } else if (format === "docx") {
      payload = Buffer.from(buildDraftDocx(draft));
    } else {
      payload = Buffer.from(buildDraftText(draft), "utf8");
    }

    const filename = draftFilename(draft, format, guard.matter.title);
    await addAuditEvent(
      id,
      guard.user.role === "client" ? "client" : "attorney",
      "LEGAL_DRAFT_EXPORTED",
      `${guard.user.fullName} exported "${draft.title}" as ${format.toUpperCase()}.`
    );
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_DRAFT_EXPORTED",
      detail: `Exported draft "${draft.title}" (${format.toUpperCase()}) for matter "${guard.matter.title}".`,
    });

    return new NextResponse(new Uint8Array(payload), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPES[format],
        "Content-Disposition": `${
          inline ? "inline" : "attachment"
        }; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "The submittable export could not be generated. Please try again.",
          "matters/drafts/export"
        ),
      },
      { status: 500 }
    );
  }
}
