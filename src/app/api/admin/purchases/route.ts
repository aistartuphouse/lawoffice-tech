import { NextResponse } from "next/server";
import { mayUseBillingDesk } from "@/lib/auth/duties";
import { requireApiUser, requireDuty } from "@/lib/auth/api-guard";
import { findPlan } from "@/lib/billing/plans";
import { listServiceRequests } from "@/lib/domain/account-services";

/** Attorney services clients asked for or paid for. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireDuty(auth.user, mayUseBillingDesk, "payments");
  if (roleError) return roleError;
  const requests = await listServiceRequests();
  return NextResponse.json({
    requests: requests.map((r) => ({ ...r, planName: r.terms?.name ?? findPlan(r.planId)?.name ?? r.planId })),
  });
}
