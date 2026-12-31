import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { accountLevel, findPlan, planAccess } from "@/lib/billing/plans";
import { billingStatus } from "@/lib/billing/stripe";
import { getGivenLevel, getSubscription, listServiceRequests } from "@/lib/domain/account-services";

/** The signed-in person's plan and past requests. */
export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const [subscription, given, requests] = await Promise.all([
    getSubscription(auth.user.id),
    getGivenLevel(auth.user.id),
    listServiceRequests(auth.user.id),
  ]);
  return NextResponse.json({
    checkoutReady: billingStatus().ready,
    /** Set when an administrator put this account on a level. */
    given: given && accountLevel(subscription, given),
    subscription: subscription && {
      planId: subscription.planId,
      terms: planAccess(subscription).terms,
      active: planAccess(subscription).active,
      paymentStatus: subscription.paymentStatus,
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canManage: Boolean(subscription.stripeCustomerId) && billingStatus().ready,
    },
    requests: requests.map(({ id, planId, priceCents, status, createdAt, terms }) => ({
      id,
      planId,
      name: terms?.name ?? findPlan(planId)?.name ?? "Service",
      priceCents,
      status,
      createdAt,
    })),
  });
}
