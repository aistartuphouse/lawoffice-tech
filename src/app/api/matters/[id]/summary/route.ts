import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { getMatterWorkspaceForUser } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";
import { buildSummaryPdf } from "@/lib/export/summary-pdf";

/** The case summary PDF, always built from what is on file now. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  if (!workspace) return NextResponse.json({ error: "Case not found." }, { status: 404 });
  try {
    const bytes = await buildSummaryPdf(
      workspace,
      guard.user.role === "client" ? "client" : "counsel"
    );
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_PACKET_EXPORTED",
      detail: `Opened the case summary PDF for "${guard.matter.title}".`,
      dedupeWindowMs: 60_000,
    });
    const inline = new URL(req.url).searchParams.get("inline") === "1";
    const name = `${guard.matter.title.replace(/[^\w\d-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Case"}_Summary.pdf`;
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "The case summary couldn't be prepared. Please try again.",
          "matters/summary"
        ),
      },
      { status: 500 }
    );
  }
}
