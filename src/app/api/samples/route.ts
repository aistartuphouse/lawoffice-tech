import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { getMatterWorkspaceForUser } from "@/lib/domain/db";
import { createSampleMatterByKey } from "@/lib/samples/generator";

export const maxDuration = 300;

export async function POST(req: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const sampleKey = body.sampleKey === "northgate" ? "northgate" : "apex";
  const reset = Boolean(body.reset);

  // Clients can reset/load their own Apex sample; Northgate is restricted to attorney/staff
  if (sampleKey === "northgate" && auth.user.role === "client") {
    return NextResponse.json(
      { error: "Forbidden: Northgate sample is restricted to supervising counsel." },
      { status: 403 }
    );
  }

  // Non-admin users get (and can only reset) their own private copy; admins
  // can view/reset the shared firm sample.
  const matterId = await createSampleMatterByKey(
    sampleKey,
    reset,
    auth.user.role === "admin" ? undefined : auth.user.id
  );
  const workspace = await getMatterWorkspaceForUser(matterId, auth.user);
  return NextResponse.json({ matterId, workspace });
}
