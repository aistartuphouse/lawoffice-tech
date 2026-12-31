import crypto from "node:crypto";
import { findPlan, getPlan, PLANS, type LegacyPlanId, type PlanId } from "./plans";

/*
 * Talks to Stripe's hosted Checkout and customer portal. Card details are
 * entered on Stripe's own pages and never reach this server.
 */

export type BillingStatus =
  | { ready: true; key: string }
  | { ready: false; reason: "not_configured" | "live_blocked" };

export function billingStatus(): BillingStatus {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return { ready: false, reason: "not_configured" };
  // Real charges need a second, deliberate switch.
  if (!/^(sk|rk)_test_/.test(key) && process.env.STRIPE_ALLOW_LIVE !== "true") {
    return { ready: false, reason: "live_blocked" };
  }
  return { ready: true, key };
}

/** Stripe's form encoding: { a: { b: 1 } } becomes a[b]=1. */
export function encodeForm(value: unknown, prefix = ""): Array<[string, string]> {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object") return [[prefix, String(value)]];
  return Object.entries(value).flatMap(([k, v]) =>
    encodeForm(v, prefix ? `${prefix}[${k}]` : k)
  );
}

async function stripe<T>(path: string, body?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
  const status = billingStatus();
  if (!status.ready) throw new Error(`Stripe is not available: ${status.reason}`);
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${status.key}`,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body ? new URLSearchParams(encodeForm(body)).toString() : undefined,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { type?: string; code?: string } };
  if (!res.ok) {
    throw new Error(
      `Stripe ${path.split("/")[0]} failed: ${res.status} ${json.error?.type ?? ""} ${json.error?.code ?? ""}`.trim()
    );
  }
  return json as T;
}

export async function createCheckout(input: {
  requestId: string;
  userId: string;
  email: string;
  customerId?: string;
  planId: PlanId;
  origin: string;
  returnPath: string;
}): Promise<{ id: string; url: string }> {
  const plan = getPlan(input.planId)!;
  const back = (state: string) =>
    `${input.origin}${input.returnPath}${input.returnPath.includes("?") ? "&" : "?"}billing=${state}`;
  const metadata = { user_id: input.userId, plan_id: plan.id, request_id: input.requestId };
  return stripe(
    "checkout/sessions",
    {
      mode: "subscription",
      client_reference_id: input.userId,
      ...(input.customerId ? { customer: input.customerId } : { customer_email: input.email }),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: plan.priceCents,
            recurring: { interval: "month" },
            product_data: { name: plan.name, metadata: { plan_id: plan.id } },
          },
        },
      ],
      metadata,
      subscription_data: { metadata },
      success_url: back("success"),
      cancel_url: back("cancelled"),
    },
    `checkout-${input.requestId}`
  );
}

/** Stripe's own page for changing plan, card and cancelling, with past invoices. */
export async function createPortal(customerId: string, returnUrl: string): Promise<{ url: string }> {
  return stripe("billing_portal/sessions", { customer: customerId, return_url: returnUrl });
}

export interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  metadata?: Record<string, string>;
  items?: { data?: Array<{ current_period_end?: number; price?: { unit_amount?: number; metadata?: Record<string, string> } }> };
}

export function getStripeSubscription(id: string): Promise<StripeSubscription> {
  return stripe(`subscriptions/${encodeURIComponent(id)}`);
}

/**
 * Which plan a subscription is for. A plan changed in Stripe's portal keeps the
 * old note on it, so the price has to agree with the note. Two plans have cost
 * the same over time, so the note comes first.
 */
export function planOf(sub: StripeSubscription): PlanId | LegacyPlanId | undefined {
  const price = sub.items?.data?.[0]?.price;
  const onPrice = findPlan(price?.metadata?.plan_id);
  if (onPrice) return onPrice.id;
  const noted = findPlan(sub.metadata?.plan_id);
  if (noted && (price?.unit_amount === undefined || noted.priceCents === price.unit_amount)) return noted.id;
  return (PLANS.find((p) => p.priceCents === price?.unit_amount) ?? noted)?.id;
}

/** Newer versions of Stripe's API moved this. */
export function invoiceSubscription(invoice: Record<string, unknown>): string | undefined {
  const parent = invoice.parent as { subscription_details?: { subscription?: unknown } } | undefined;
  const id = invoice.subscription ?? parent?.subscription_details?.subscription;
  return typeof id === "string" ? id : undefined;
}

export function periodEndOf(sub: StripeSubscription): string | undefined {
  const end = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
  return end ? new Date(end * 1000).toISOString() : undefined;
}

/** Checks that a webhook really came from Stripe, recently, and wasn't altered. */
export function verifyWebhook(
  payload: string,
  header: string | null,
  secret: string,
  now = Date.now()
): boolean {
  const parts = (header ?? "").split(",").map((p) => p.split("=", 2) as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!timestamp || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest();
  return parts
    .filter(([k]) => k === "v1")
    .some(([, sig]) => {
      const given = Buffer.from(sig ?? "", "hex");
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    });
}
