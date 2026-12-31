import { getUserById } from "@/lib/auth/auth";
import {
  findUserByStripeCustomer,
  getServiceTerms,
  getSubscription,
  listStripeSubscriptions,
  saveSubscription,
  setGivenLevel,
} from "@/lib/domain/account-services";
import { logSecurityEvent } from "@/lib/domain/db";
import { findPlan, termsOf } from "./plans";
import { getStripeSubscription, periodEndOf, planOf, type StripeSubscription } from "./stripe";

/** Statuses where Stripe still counts the plan as someone's. */
export const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);

/** Stores what Stripe says about a plan. Safe to run again with the same news. */
export async function storeSubscription(sub: StripeSubscription, userId: string | null, at: number): Promise<boolean> {
  const owner = userId ?? sub.metadata?.user_id ?? (await findUserByStripeCustomer(sub.customer));
  if (!owner || !(await getUserById(owner))) {
    console.error("[billing] A subscription belongs to nobody here:", sub.id);
    return false;
  }
  const current = await getSubscription(owner);
  if (current?.stripeSubscriptionId && current.stripeSubscriptionId !== sub.id && LIVE_STATUSES.has(current.status)) {
    // News about an old plan must not end the one they pay for now.
    if (!LIVE_STATUSES.has(sub.status)) return false;
    await logSecurityEvent({
      userId: owner,
      eventType: "BILLING_SECOND_SUBSCRIPTION",
      detail: `Stripe has two running plans for one account: ${current.stripeSubscriptionId} and ${sub.id}. Cancel one in Stripe.`,
    });
  }
  const planId = planOf(sub);
  const plan = findPlan(planId);
  // The words they agreed to stay with them until they choose another plan.
  const terms =
    current?.terms && current.planId === planId && current.stripeSubscriptionId === sub.id
      ? current.terms
      : ((await getServiceTerms(sub.metadata?.request_id, planId)) ?? (plan && termsOf(plan)));
  // Buying another plan replaces a level an administrator gave earlier.
  if (LIVE_STATUSES.has(sub.status) && (current?.stripeSubscriptionId !== sub.id || current.planId !== planId)) {
    await setGivenLevel(owner, null);
  }
  await saveSubscription(
    {
      userId: owner,
      planId,
      status: sub.status,
      stripeCustomerId: sub.customer,
      stripeSubscriptionId: sub.id,
      currentPeriodEnd: periodEndOf(sub),
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
      terms,
    },
    at
  );
  return true;
}

export interface Reconciliation {
  checked: number;
  changed: number;
  failed: number;
}

/** Asks Stripe about every plan on file, in case news from it was missed. */
export async function reconcileSubscriptions(userId?: string): Promise<Reconciliation> {
  const result: Reconciliation = { checked: 0, changed: 0, failed: 0 };
  for (const stored of await listStripeSubscriptions(userId)) {
    result.checked++;
    try {
      const sub = await getStripeSubscription(stored.stripeSubscriptionId!);
      await storeSubscription(sub, stored.userId, Math.floor(Date.now() / 1000));
      const next = await getSubscription(stored.userId);
      if (next?.status !== stored.status || next?.planId !== stored.planId || next?.cancelAtPeriodEnd !== stored.cancelAtPeriodEnd) {
        result.changed++;
      }
    } catch (err) {
      result.failed++;
      console.error("[billing] reconcile:", err instanceof Error ? err.message : err);
    }
  }
  return result;
}
