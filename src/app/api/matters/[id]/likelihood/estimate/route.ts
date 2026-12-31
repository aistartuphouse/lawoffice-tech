import { NextResponse } from "next/server";
import { estimateLikelihood } from "@/lib/assistant/likelihood-estimate";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import { publicErrorMessage } from "@/lib/errors";

export const maxDuration = 300;

/** Steve's estimate for this case. Worked out once, then kept until the evidence changes. */
export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;
  try {
    const estimate = await estimateLikelihood(id);
    if (!estimate) return NextResponse.json({ error: "Case not found." }, { status: 404 });
    const { state, percent } = estimate;
    return NextResponse.json({ state, percent }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Steve couldn't estimate this just now.", "matters/likelihood") },
      { status: 503 }
    );
  }
}
