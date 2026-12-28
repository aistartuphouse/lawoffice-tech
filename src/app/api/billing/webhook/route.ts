import { NextResponse } from "next/server";
import {
  getStripeSubscription,
  periodEndOf,
  planOf,
  verifyWebhook,
  type StripeSubscription,
} from "@/lib/billing/stripe";
import {
  claimBillingEvent,
  findUserByStripeCustomer,
  releaseBillingEvent,
  saveSubscription,
  updateServiceRequest,
} from "@/lib/domain/account-services";
import { getUserById } from "@/lib/auth/auth";

interface StripeEvent {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
}

async function store(sub: StripeSubscription, userId: string | null, at: number) {
  const owner = userId ?? sub.metadata?.user_id ?? (await findUserByStripeCustomer(sub.customer));
  if (!owner || !(await getUserById(owner))) return;
  await saveSubscription(
    {
      userId: owner,
      planId: planOf(sub),
      status: sub.status,
      stripeCustomerId: sub.customer,
      stripeSubscriptionId: sub.id,
      currentPeriodEnd: periodEndOf(sub),
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    },
    at
  );
}

/** Stripe reports payments and plan changes here. Only signed requests count. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const payload = await req.text();
  if (!verifyWebhook(payload, req.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }
  const event = JSON.parse(payload) as StripeEvent;
  if (!(await claimBillingEvent(event.id, event.type))) {
    return NextResponse.json({ received: true });
  }
  try {
    const object = event.data.object;
    if (event.type === "checkout.session.completed") {
      const metadata = (object.metadata ?? {}) as Record<string, string>;
      if (object.payment_status !== "unpaid" && metadata.request_id) {
        await updateServiceRequest(metadata.request_id, "paid");
      }
      if (typeof object.subscription === "string") {
        await store(
          await getStripeSubscription(object.subscription),
          (object.client_reference_id as string) || null,
          event.created
        );
      }
    } else if (event.type === "checkout.session.expired") {
      const metadata = (object.metadata ?? {}) as Record<string, string>;
      if (metadata.request_id) await updateServiceRequest(metadata.request_id, "cancelled");
    } else if (event.type.startsWith("customer.subscription.")) {
      await store(object as unknown as StripeSubscription, null, event.created);
    }
    return NextResponse.json({ received: true });
  } catch (err) {
    // Let Stripe send it again.
    await releaseBillingEvent(event.id);
    console.error("[billing/webhook]", err);
    return NextResponse.json({ error: "Not processed." }, { status: 500 });
  }
}
