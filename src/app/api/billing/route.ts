import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { billingStatus } from "@/lib/billing/stripe";
import { getSubscription, listServiceRequests } from "@/lib/domain/account-services";

/** The signed-in person's plan and past requests. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const [subscription, requests] = await Promise.all([
    getSubscription(auth.user.id),
    listServiceRequests(auth.user.id),
  ]);
  return NextResponse.json({
    checkoutReady: billingStatus().ready,
    subscription: subscription && {
      planId: subscription.planId,
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canManage: Boolean(subscription.stripeCustomerId) && billingStatus().ready,
    },
    requests: requests.map(({ id, planId, priceCents, status, createdAt }) => ({
      id,
      planId,
      priceCents,
      status,
      createdAt,
    })),
  });
}
