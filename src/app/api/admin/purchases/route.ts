import { NextResponse } from "next/server";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getPlan } from "@/lib/billing/plans";
import { listServiceRequests } from "@/lib/domain/account-services";

/** Attorney services clients asked for or paid for. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;
  const requests = await listServiceRequests();
  return NextResponse.json({
    requests: requests.map((r) => ({ ...r, planName: getPlan(r.planId)?.name ?? r.planId })),
  });
}
