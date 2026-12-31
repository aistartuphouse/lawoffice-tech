import { NextResponse } from "next/server";
import { billingStatus, getStripeSubscription, invoiceSubscription, verifyWebhook, type StripeSubscription } from "@/lib/billing/stripe";
import { storeSubscription } from "@/lib/billing/sync";
import {
  findUserByStripeCustomer,
  recordBillingEvent,
  savePaymentStatus,
  updateServiceRequest,
  wasBillingEventHandled,
} from "@/lib/domain/account-services";

interface StripeEvent {
  id: string;
  type: string;
  created: number;
  livemode?: boolean;
  data: { object: Record<string, unknown> };
}

const text = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Stripe can send news late, so ask for the plan as it is now when we can. */
async function latest(sub: StripeSubscription): Promise<StripeSubscription> {
  return billingStatus().ready ? getStripeSubscription(sub.id) : sub;
}

async function handle(event: StripeEvent) {
  const object = event.data.object;
  const requestId = (object.metadata as Record<string, string> | undefined)?.request_id;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      if (typeof object.subscription === "string") {
        await storeSubscription(
          await getStripeSubscription(object.subscription),
          text(object.client_reference_id) ?? null,
          event.created
        );
      }
      if (requestId && object.payment_status !== "unpaid") await updateServiceRequest(requestId, "paid");
      return;
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      if (requestId) await updateServiceRequest(requestId, "cancelled");
      return;
    case "invoice.payment_failed":
    case "invoice.payment_action_required":
    case "invoice.paid": {
      const customer = text(object.customer);
      const userId = customer ? await findUserByStripeCustomer(customer) : null;
      const id = invoiceSubscription(object);
      if (id && billingStatus().ready) await storeSubscription(await getStripeSubscription(id), userId, event.created);
      if (userId) {
        await savePaymentStatus(
          userId,
          event.type === "invoice.paid" ? "paid" : event.type === "invoice.payment_failed" ? "failed" : "action_required",
          event.created
        );
      }
      return;
    }
    default:
      if (event.type.startsWith("customer.subscription.")) {
        const sub = object as unknown as StripeSubscription;
        // A deleted plan is final, and Stripe may no longer return it.
        await storeSubscription(event.type.endsWith(".deleted") ? sub : await latest(sub), null, event.created);
      }
  }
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
  if (event.livemode && process.env.STRIPE_ALLOW_LIVE !== "true") {
    console.error("[billing/webhook] Ignored a live event while only test payments are allowed:", event.type);
    return NextResponse.json({ received: true, ignored: "live" });
  }
  if (await wasBillingEventHandled(event.id)) return NextResponse.json({ received: true });
  try {
    // Every step can safely run twice, so the event counts as handled only once
    // all of it worked. A crash halfway leaves it for Stripe to send again.
    await handle(event);
    await recordBillingEvent(event.id, event.type);
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[billing/webhook]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Not processed." }, { status: 500 });
  }
}
