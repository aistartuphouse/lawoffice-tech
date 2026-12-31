import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { mayUseBillingDesk } from "@/lib/auth/duties";
import { billingStatus } from "@/lib/billing/stripe";
import { reconcileSubscriptions } from "@/lib/billing/sync";
import { logSecurityEvent } from "@/lib/domain/db";
import { publicErrorMessage } from "@/lib/errors";

export const maxDuration = 300;

/** Checks plans against Stripe: an administrator's for everyone, anyone else's for their own. */
export async function POST() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  if (!billingStatus().ready) {
    return NextResponse.json({ error: "Payments aren't set up, so there is nothing to check." }, { status: 503 });
  }
  const { user } = auth;
  const everyone = mayUseBillingDesk(user);
  try {
    const result = await reconcileSubscriptions(everyone ? undefined : user.id);
    if (everyone) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "BILLING_RECONCILED",
        detail: `Checked ${result.checked} plans against Stripe: ${result.changed} changed, ${result.failed} could not be read.`,
      });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Stripe couldn't be reached. Please try again.", "billing/reconcile") },
      { status: 502 }
    );
  }
}
