import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import { getMatterWorkspaceForUser } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";
import { caseArtifact } from "@/lib/export/artifacts";
import { buildSummaryPdf } from "@/lib/export/summary-pdf";

/** The case summary PDF. Kept until the case changes, then made again. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  if (!workspace) return NextResponse.json({ error: "Case not found." }, { status: 404 });
  try {
    const audience = guard.user.role === "client" ? "client" : "counsel";
    const { bytes, state } = await caseArtifact({
      ws: workspace,
      kind: "summary_pdf",
      audience,
      contentType: "application/pdf",
      make: async () => ({ bytes: await buildSummaryPdf(workspace, audience), keep: true }),
    });
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_PACKET_EXPORTED",
      detail: `Opened the case summary PDF for "${guard.matter.title}".`,
      dedupeWindowMs: 60_000,
    });
    const inline = new URL(req.url).searchParams.get("inline") === "1";
    const name = `${guard.matter.title.replace(/[^\w\d-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "Case"}_Summary.pdf`;
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
        "Cache-Control": "no-store",
        "X-Case-Summary": state,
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
